"""Publicação do calendário Compesa nos motores Postgres e PySpark."""
from __future__ import annotations

from datetime import date, datetime, time, timedelta
from decimal import Decimal, ROUND_HALF_UP

from ..comum import conectar, hoje
from .contrato import Escopo, execucao_exclusiva
from .progresso import Progresso

ETAPA = "abastecimento_gold"
COLUNAS = ("area_id, data, horas_agua, manutencao, natureza, status, situacao, ultimo_dia, ultimo_horas")
FASES = ["Ler calendário", "Consolidar áreas e dias", "Validar e publicar"]
MICROSEGUNDOS_HORA = 3_600_000_000


def _data(v: date | str) -> date:
    return date.fromisoformat(v) if isinstance(v, str) else v


def _timestamp(v) -> datetime | None:
    if v is None:
        return None
    if isinstance(v, str):
        return datetime.fromisoformat(v)
    try:
        import pandas as pd
        if pd.isna(v):
            return None
        if isinstance(v, pd.Timestamp):
            return v.to_pydatetime()
    except (ImportError, TypeError, ValueError):
        pass
    return v


def _micros(delta: timedelta) -> int:
    return (delta.days * 86400 + delta.seconds) * 1_000_000 + delta.microseconds


def _uniao_micros(intervalos, inicio: datetime, fim: datetime) -> int:
    cortados = sorted((max(a, inicio), min(b, fim)) for a, b in intervalos if b > inicio and a < fim)
    total = 0
    atual_ini = atual_fim = None
    for a, b in cortados:
        if b <= a:
            continue
        if atual_fim is None or a > atual_fim:
            if atual_ini is not None:
                total += _micros(atual_fim - atual_ini)
            atual_ini, atual_fim = a, b
        elif b > atual_fim:
            atual_fim = b
    if atual_ini is not None:
        total += _micros(atual_fim - atual_ini)
    return total


def _arredondar_horas(micros: int, casas: int, divisor: int = 1) -> float:
    valor = Decimal(micros) / Decimal(MICROSEGUNDOS_HORA * divisor)
    return float(valor.quantize(Decimal(1).scaleb(-casas), rounding=ROUND_HALF_UP))


def transformar_area(pdf, inicio: date, fim: date, data_hoje: date):
    """Transforma as linhas de entrada de uma área no mesmo contrato da função SQL."""
    import pandas as pd

    area_id = municipio = None
    eventos, capturas, meses_publicados = [], [], set()
    for r in pdf.itertuples(index=False):
        if r.tipo_linha == "area":
            area_id, municipio = r.area_id, r.municipio_ibge
        elif r.tipo_linha == "evento":
            a, b = _timestamp(r.inicio), _timestamp(r.fim)
            if a is not None and b is not None:
                colapso = 0 if r.colapso is None or pd.isna(r.colapso) else int(r.colapso)
                natureza = None if r.natureza is None or pd.isna(r.natureza) else r.natureza
                eventos.append((r.tipo, a, b, colapso, natureza))
        elif r.tipo_linha == "captura":
            a, b = _timestamp(r.inicio), _timestamp(r.fim)
            if a is not None and b is not None:
                capturas.append((a, b))
        elif r.tipo_linha == "mes" and bool(r.mes_publicado):
            valor_mes = r.inicio.date() if isinstance(r.inicio, datetime) else r.inicio
            meses_publicados.add(date.fromisoformat(valor_mes[:10]) if isinstance(valor_mes, str) else valor_mes)
    if area_id is None:
        return pd.DataFrame(columns=["area_id", "data", "horas_agua", "manutencao", "natureza", "status", "situacao", "ultimo_dia", "ultimo_horas"])

    periodos = [(a, b) for tipo, a, b, colapso, _ in eventos if tipo == "periodo" and colapso == 0]
    extensao_ini = min((a for a, _ in periodos), default=None)
    extensao_fim = max((b for _, b in periodos), default=None)
    regime_micros = 0
    if extensao_fim is not None:
        regime_micros = _uniao_micros(periodos, extensao_fim - timedelta(days=28), extensao_fim)
    regime = _arredondar_horas(regime_micros, 1, 28) if extensao_fim is not None else None

    saida = []
    dia = inicio
    while dia <= fim:
        dia_ini = datetime.combine(dia, time.min)
        dia_fim = dia_ini + timedelta(days=1)
        coberto = any(a <= dia_ini and b >= dia_fim for a, b in capturas)
        horas_micros = _uniao_micros(periodos, dia_ini, dia_fim)
        tem_periodo = horas_micros > 0
        mes_publicado = date(dia.year, dia.month, 1) in meses_publicados
        conhecido = coberto and (mes_publicado or tem_periodo)
        nao_publicado = coberto and not (mes_publicado or tem_periodo)
        servicos = [(a, b, natureza) for tipo, a, b, _, natureza in eventos
                    if tipo == "servico" and b > dia_ini and a < dia_fim and b > a]
        naturezas = sorted({n for _, _, n in servicos if n is not None})
        natureza = "; ".join(naturezas) or None
        manutencao = bool(servicos)
        horas = _arredondar_horas(horas_micros, 3) if conhecido else None
        if not conhecido:
            status = "desconhecido"
        elif dia > data_hoje:
            status = "previsto"
        elif dia >= data_hoje - timedelta(days=45):
            status = "provisorio"
        else:
            status = "consolidado"
        if conhecido and not tem_periodo:
            situacao = "sem_periodo"
        elif conhecido:
            situacao = "publicado"
        elif nao_publicado:
            situacao = "nao_publicado"
        else:
            situacao = "sem_dados"
        ultimo_dia = None
        ultimo_horas = None
        if nao_publicado and extensao_fim is not None and dia_ini > extensao_fim:
            ultimo_dia = extensao_fim.date()
            ultimo_horas = regime
        saida.append((area_id, dia, horas, manutencao, natureza, status, situacao, ultimo_dia, ultimo_horas))
        dia += timedelta(days=1)
    return pd.DataFrame(saida, columns=["area_id", "data", "horas_agua", "manutencao", "natureza", "status", "situacao", "ultimo_dia", "ultimo_horas"])


def executar_postgres(escopo: Escopo, inicio: date, fim: date, areas: list[str] | tuple[str, ...],
                      solicitado: str | None = None, mensagem: str | None = None) -> dict:
    inicio, fim = _data(inicio), _data(fim)
    with execucao_exclusiva():
        prog = Progresso("postgres", FASES, solicitado, mensagem, ETAPA, escopo.rotulo)
        try:
            prog.fase("Consolidar áreas e dias")
            with conectar() as c:
                n = c.execute("SELECT gold.atualizar_abastecimento(%s, %s, %s)", (inicio, fim, list(areas))).fetchone()[0]
            return {"linhas": n, "gravadas": n, "segundos": prog.concluir(n)}
        except Exception as e:
            prog.falhar(e)
            raise


def _publicar_spark(df, url: str, props: dict, areas: list[str], inicio: date, fim: date) -> int:
    from ..comum import conectar

    with conectar() as c:
        c.execute("SELECT pg_advisory_xact_lock(748201)")
        c.execute("TRUNCATE gold.abastecimento_area_dia_carga")
    df.selectExpr(*COLUNAS.split(", ")).write.mode("append").option("batchsize", 20000).jdbc(
        url, "gold.abastecimento_area_dia_carga", properties=props)
    esperado = len(areas) * ((fim - inicio).days + 1)
    with conectar() as c, c.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(748201)")
        total, duplicadas, fora = cur.execute("""
            SELECT count(*), count(*) - count(DISTINCT (area_id, data)),
                   count(*) FILTER (WHERE area_id <> ALL(%s) OR data NOT BETWEEN %s AND %s)
            FROM gold.abastecimento_area_dia_carga
            """, (areas, inicio, fim)).fetchone()
        if total != esperado or duplicadas or fora:
            raise ValueError(f"Carga Spark da Compesa rejeitada: esperadas={esperado}, linhas={total}, duplicadas={duplicadas}, fora do escopo={fora}")
        cur.execute("DELETE FROM gold.abastecimento_area_dia WHERE area_id = ANY(%s) AND data BETWEEN %s AND %s",
                    (areas, inicio, fim))
        cur.execute(f"INSERT INTO gold.abastecimento_area_dia ({COLUNAS}) SELECT {COLUNAS} FROM gold.abastecimento_area_dia_carga")
        cur.execute("TRUNCATE gold.abastecimento_area_dia_carga")
    return total


def executar_spark(escopo: Escopo, inicio: date, fim: date, areas: list[str] | tuple[str, ...],
                   solicitado: str | None = None, mensagem: str | None = None) -> dict:
    from pyspark.sql import functions as F, types as T

    from .spark import _jdbc, sessao

    inicio, fim = _data(inicio), _data(fim)
    areas = sorted(set(areas))
    if not areas:
        return {"linhas": 0, "gravadas": 0}
    with execucao_exclusiva():
        prog = Progresso("spark", FASES, solicitado, mensagem, ETAPA, escopo.rotulo)
        spark = None
        try:
            spark = sessao("aedes-abastecimento")
            url, props = _jdbc()
            municipios = escopo.sql_lista
            area_todas = spark.read.jdbc(url, f"(SELECT area_id, municipio_ibge FROM ref.area_abastecimento WHERE municipio_ibge IN ({municipios})) a", properties=props)
            area_saida = area_todas.filter(F.col("area_id").isin(areas))
            if area_saida.count() != len(areas):
                raise ValueError("Escopo contém áreas Compesa fora dos municípios informados")
            area_todas.createOrReplaceTempView("areas_compesa")
            eventos = spark.read.jdbc(url, f"""(SELECT e.area_id, a.municipio_ibge, e.tipo, e.inicio::text AS inicio,
                                                  e.fim::text AS fim, e.colapso, e.natureza
                FROM silver.v_abastecimento_evento e JOIN ref.area_abastecimento a USING (area_id)
                WHERE a.municipio_ibge IN ({municipios})) e""", properties=props)
            capturas = spark.read.jdbc(url, f"""(SELECT c.area_id, c.janela_ini::text AS janela_ini,
                                                   c.janela_fim::text AS janela_fim
                FROM silver.abastecimento_captura c JOIN ref.area_abastecimento a USING (area_id)
                WHERE a.municipio_ibge IN ({municipios})) c""", properties=props)
            prog.fase("Consolidar áreas e dias")
            eventos.createOrReplaceTempView("eventos_compesa")
            meses = spark.sql("""
                WITH quant AS (
                  SELECT municipio_ibge, trunc(to_date(inicio), 'month') mes, count(DISTINCT area_id) n
                  FROM eventos_compesa WHERE tipo='periodo' AND colapso=0 GROUP BY municipio_ibge, trunc(to_date(inicio), 'month')
                ), total AS (SELECT municipio_ibge, count(*) n FROM areas_compesa GROUP BY municipio_ibge)
                SELECT q.municipio_ibge, q.mes FROM quant q JOIN total t USING (municipio_ibge)
                WHERE 2 * q.n >= t.n
            """)

            schema = T.StructType([
                T.StructField("area_id", T.StringType()), T.StructField("municipio_ibge", T.StringType()),
                T.StructField("tipo_linha", T.StringType()), T.StructField("inicio", T.StringType()),
                T.StructField("fim", T.StringType()), T.StructField("tipo", T.StringType()),
                T.StructField("colapso", T.IntegerType()), T.StructField("natureza", T.StringType()),
                T.StructField("mes_publicado", T.BooleanType()),
            ])
            base = area_saida.select("area_id", "municipio_ibge").withColumn("tipo_linha", F.lit("area"))
            base = base.withColumn("inicio", F.lit(None).cast("string")).withColumn("fim", F.lit(None).cast("string"))
            base = base.withColumn("tipo", F.lit(None).cast("string")).withColumn("colapso", F.lit(None).cast("int"))
            base = base.withColumn("natureza", F.lit(None).cast("string")).withColumn("mes_publicado", F.lit(None).cast("boolean"))
            ev = eventos.join(area_saida.select("area_id"), "area_id").select(
                "area_id", "municipio_ibge", F.lit("evento").alias("tipo_linha"), "inicio", "fim", "tipo", "colapso", "natureza",
                F.lit(None).cast("boolean").alias("mes_publicado"))
            cap = capturas.join(area_saida.select("area_id"), "area_id").select(
                "area_id", F.lit(None).cast("string").alias("municipio_ibge"), F.lit("captura").alias("tipo_linha"),
                F.col("janela_ini").alias("inicio"), F.col("janela_fim").alias("fim"), F.lit(None).cast("string").alias("tipo"),
                F.lit(None).cast("int").alias("colapso"), F.lit(None).cast("string").alias("natureza"),
                F.lit(None).cast("boolean").alias("mes_publicado"))
            mes = meses.join(area_saida.select("area_id", "municipio_ibge"), "municipio_ibge").select(
                "area_id", "municipio_ibge", F.lit("mes").alias("tipo_linha"), F.col("mes").cast("string").alias("inicio"),
                F.lit(None).cast("string").alias("fim"), F.lit(None).cast("string").alias("tipo"), F.lit(None).cast("int").alias("colapso"),
                F.lit(None).cast("string").alias("natureza"), F.lit(True).alias("mes_publicado"))
            entradas = base.select(*schema.fieldNames()).unionByName(ev.select(*schema.fieldNames())).unionByName(
                cap.select(*schema.fieldNames())).unionByName(mes.select(*schema.fieldNames()))
            saida_schema = T.StructType([
                T.StructField("area_id", T.StringType(), False), T.StructField("data", T.DateType(), False),
                T.StructField("horas_agua", T.DoubleType()), T.StructField("manutencao", T.BooleanType(), False),
                T.StructField("natureza", T.StringType()), T.StructField("status", T.StringType(), False),
                T.StructField("situacao", T.StringType(), False), T.StructField("ultimo_dia", T.DateType()),
                T.StructField("ultimo_horas", T.DoubleType()),
            ])
            hoje_local = hoje()
            saida = entradas.groupBy("area_id").applyInPandas(
                lambda pdf: transformar_area(pdf, inicio, fim, hoje_local), schema=saida_schema)
            prog.fase("Validar e publicar")
            n = _publicar_spark(saida, url, props, areas, inicio, fim)
            return {"linhas": n, "gravadas": n, "segundos": prog.concluir(n)}
        except Exception as e:
            prog.falhar(e)
            raise
        finally:
            if spark is not None:
                spark.stop()
