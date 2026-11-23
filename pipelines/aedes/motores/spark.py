"""Motor opcional em PySpark: chuva por hexágono e dia (IDW), gravada em Parquet e no Postgres.

Usa as mesmas regras da API: estações automáticas, dias OK, sem alerta de viés, ao menos
5 estações na rede, até 4 estações mais próximas em 20 km e peso 1/distância².
"""
from __future__ import annotations

import os
import threading

from ..comum import BUCKET, ingestao
from .contrato import Escopo, execucao_exclusiva, limpar_carga, publicar
from .progresso import Progresso

MIN_ESTACOES = 5
K = 4
RAIO_M = 20000
DIST_MIN_M = 50


def sessao(nome: str = "aedes-chuva"):
    from pyspark.sql import SparkSession
    construtor = (SparkSession.builder.appName(nome)
            .master(os.environ.get("SPARK_MASTER", "local[4]"))
            .config("spark.driver.memory", os.environ.get("SPARK_DRIVER_MEMORY", "3g"))
            .config("spark.sql.shuffle.partitions", os.environ.get("SPARK_SHUFFLE_PARTITIONS", "8"))
            .config("spark.sql.session.timeZone", "UTC")
            .config("spark.ui.enabled", "false")
            .config("spark.ui.showConsoleProgress", "false")
            .config("spark.hadoop.fs.s3a.endpoint", os.environ.get("S3_ENDPOINT", "http://rustfs:9000"))
            .config("spark.hadoop.fs.s3a.access.key", os.environ["S3_ACCESS_KEY"])
            .config("spark.hadoop.fs.s3a.secret.key", os.environ["S3_SECRET_KEY"])
            .config("spark.hadoop.fs.s3a.path.style.access", "true")
            .config("spark.hadoop.fs.s3a.connection.ssl.enabled", "false")
            .config("spark.hadoop.fs.s3a.endpoint.region", "us-east-1")
            .config("spark.hadoop.fs.s3a.committer.name", "magic"))
    eventos = os.environ.get("SPARK_EVENTOS_DIR")
    if eventos and os.access(eventos, os.W_OK):  # Alimenta o histórico mostrado na Administração.
        construtor = (construtor.config("spark.eventLog.enabled", "true")
                      .config("spark.eventLog.dir", f"file:{eventos}")
                      .config("spark.eventLog.compress", "true"))
    return construtor.getOrCreate()


def _jdbc() -> tuple[str, dict]:
    url = f"jdbc:postgresql://{os.environ.get('POSTGRES_HOST', 'db')}:{os.environ.get('POSTGRES_PORT', '5432')}/{os.environ['POSTGRES_DB']}"
    return url, {"user": os.environ["POSTGRES_USER"], "password": os.environ["POSTGRES_PASSWORD"], "driver": "org.postgresql.Driver"}


def ler_entradas(spark, escopo: Escopo = Escopo()):
    url, props = _jdbc()
    leituras = spark.read.jdbc(url, f"""(SELECT r.municipio_ibge, q.codigo, q.data, q.chuva_aprovada_mm AS chuva
        FROM silver.chuva_estacao_qc q JOIN gold.estacao_qc e USING (codigo) JOIN ref.estacao t USING (codigo)
        JOIN ref.rede_chuva r USING (codigo)
        WHERE q.flag_qc = 'OK' AND NOT e.alerta_vies AND t.tipo <> 'convencional'
          AND r.municipio_ibge IN ({escopo.sql_lista})) x""", properties=props)
    distancias = spark.read.jdbc(url, f"""(SELECT g.celula_id, g.codigo, g.dist_m, c.municipio_ibge FROM ref.grade_estacao g
        JOIN ref.grade_chuva c ON c.id = g.celula_id WHERE g.dist_m <= {RAIO_M} AND c.municipio_ibge IN ({escopo.sql_lista})) y""", properties=props)
    return leituras, distancias


def interpolar(leituras, distancias):
    from pyspark.sql import Window
    from pyspark.sql import functions as F
    rede = ["municipio_ibge"] if "municipio_ibge" in leituras.columns and "municipio_ibge" in distancias.columns else []
    dias = leituras.groupBy(*rede, "data").count().filter(F.col("count") >= MIN_ESTACOES).select(*rede, "data")
    validas = leituras.join(dias, [*rede, "data"])
    ordem = Window.partitionBy("celula_id", "data").orderBy("dist_m", "codigo")
    proximas = (validas.join(distancias, [*rede, "codigo"])
                .withColumn("rn", F.row_number().over(ordem)).filter(F.col("rn") <= K)
                .withColumn("peso", 1 / F.pow(F.greatest(F.col("dist_m"), F.lit(float(DIST_MIN_M))), 2)))
    chaves = ["celula_id", "data", *rede]
    return (proximas.groupBy(*chaves).agg(
        F.round(F.sum(F.col("chuva") * F.col("peso")) / F.sum("peso"), 3).alias("chuva_mm"),
        F.count("*").cast("int").alias("n_estacoes"),
        F.round(F.avg("dist_m") / 1000, 3).alias("dist_media_km")))


FASES = ["Iniciar PySpark", "Ler dados", "Dividir e calcular em paralelo", "Gravar Parquet", "Carregar no banco", "Validar e publicar"]


def gravar_parquet(df, destino: str, escopo: Escopo) -> None:
    """Regrava só os municípios do escopo, cada um em sua pasta e particionado por ano."""
    from pyspark.sql import functions as F
    for municipio in escopo.municipios:
        (df.filter(F.col("municipio_ibge") == municipio).drop("municipio_ibge").withColumn("ano", F.year("data"))
         .repartition("ano").write.mode("overwrite").partitionBy("ano").option("compression", "zstd")
         .parquet(f"{destino}/municipio_ibge={municipio}"))


def _acompanhar(spark, prog: Progresso, parar: threading.Event) -> None:
    """Publica quantas tarefas do estágio atual já terminaram."""
    rastreador = spark.sparkContext.statusTracker()
    ultimo = None
    while not parar.wait(0.6):
        try:
            infos = [rastreador.getStageInfo(i) for i in rastreador.getActiveStageIds()]
            infos = [i for i in infos if i]
            if infos:
                atual = (sum(i.numCompletedTasks for i in infos), sum(i.numTasks for i in infos))
                if atual != ultimo:
                    prog.tarefas(*atual)
                    ultimo = atual
        except Exception:
            return


def executar(escopo: Escopo = Escopo(), solicitado: str | None = None, mensagem: str | None = None) -> dict:
    with execucao_exclusiva():
        return _executar(escopo, solicitado, mensagem)


def _executar(escopo: Escopo, solicitado: str | None, mensagem: str | None) -> dict:
    prog = Progresso("spark", FASES, solicitado, mensagem, "chuva_superficie", escopo.rotulo)
    spark, parar, monitor = None, threading.Event(), None
    try:
        from pyspark.sql import functions as F
        with ingestao("spark_chuva", "spark-chuva") as ing:
            spark = sessao()
            monitor = threading.Thread(target=_acompanhar, args=(spark, prog, parar), daemon=True)
            monitor.start()
            prog.fase("Ler dados")
            leituras, distancias = ler_entradas(spark, escopo)
            leituras, distancias = leituras.cache(), distancias.cache()
            leituras.count(), distancias.count()
            prog.fase("Dividir e calcular em paralelo")
            r = interpolar(leituras, distancias).cache()
            ing.lidas = r.count()
            prog.fase("Gravar Parquet")
            destino = f"s3a://{BUCKET}/gold/chuva_celula_dia_municipio"
            gravar_parquet(r, destino, escopo)
            prog.fase("Carregar no banco")
            url, props = _jdbc()
            limpar_carga()
            (r.select("celula_id", "data", "chuva_mm", "n_estacoes", "dist_media_km").write.mode("append").option("batchsize", 20000)
             .option("reWriteBatchedInserts", "true").jdbc(url, "gold.chuva_celula_dia_carga", properties=props))
            prog.fase("Validar e publicar")
            n = publicar(escopo)
            ing.gravadas = n
            ing.ultimo_dado = r.agg(F.max("data")).first()[0]
            return {"linhas": n, "segundos": prog.concluir(n), "parquet": destino}
    except Exception as e:
        prog.falhar(e)
        raise
    finally:
        parar.set()
        if monitor:
            monitor.join(timeout=2)
        if spark:
            spark.stop()
