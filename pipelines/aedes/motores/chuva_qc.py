"""Etapa de QC da chuva nos dois motores.

A regra fica em qc_chuva.aplicar. O motor local a executa rede por rede e o PySpark
distribui as mesmas redes entre os núcleos, então os dois produzem o mesmo resultado.
Cada rede é um município. O QC sempre recalcula o histórico porque o zero falso depende do mês.
"""
from __future__ import annotations

from datetime import timedelta

import pandas as pd

from ..comum import BUCKET, conectar, hoje
from ..qc_chuva import aplicar
from .contrato import Escopo, execucao_exclusiva
from .progresso import Progresso

ETAPA = "chuva_qc"
FLAGS = ("OK", "FALTANTE_APAC", "MES_AUSENTE", "FORA_OPERACAO", "PICO_ESPURIO", "ZERO_FALSO", "ESTACAO_EXCLUIDA")
COL_DIA = ["codigo", "data", "flag_qc", "chuva_bruta_mm", "chuva_aprovada_mm", "provisorio"]
COL_ESTACAO = ["codigo", "dias_ok", "dias_operacao", "pct_aprovado", "razao_rede", "alerta_vies"]
ESQUEMA_SPARK = ("tipo string, municipio_ibge string, codigo string, data date, flag_qc string, chuva_bruta_mm double, "
                 "chuva_aprovada_mm double, provisorio boolean, dias_ok int, dias_operacao int, pct_aprovado double, "
                 "razao_rede double, alerta_vies boolean")
FASES_LOCAL = ["Ler dados", "Calcular QC", "Validar e publicar"]
FASES_SPARK = ["Iniciar PySpark", "Ler dados", "Calcular QC por rede", "Gravar Parquet", "Carregar no banco", "Validar e publicar"]


def _limites() -> tuple[pd.Timestamp, pd.Timestamp]:
    # O dia corrente ainda está incompleto na APAC.
    return pd.Timestamp(hoje() - timedelta(days=1)), pd.Timestamp(hoje().replace(day=1))


def calcular_rede(d: pd.DataFrame, fim: pd.Timestamp, mes_atual: pd.Timestamp) -> tuple[pd.DataFrame, pd.DataFrame]:
    # A rede pode incluir vizinhas como referência, mas só as estações do município são publicadas.
    proprias = set(d.loc[d["proprio"].astype(bool), "codigo"]) if "proprio" in d.columns else set(d["codigo"])
    d = d[["codigo", "data", "chuva_mm"]].assign(data=lambda x: pd.to_datetime(x["data"]),
                                                 chuva_mm=lambda x: pd.to_numeric(x["chuva_mm"], errors="coerce"))
    d = d[d["data"] <= fim]
    if d.empty:
        return pd.DataFrame(columns=COL_DIA), pd.DataFrame(columns=COL_ESTACAO)
    bruto, flags, resumo = aplicar(d, fim)
    dia = pd.DataFrame({"flag_qc": flags.stack(future_stack=True), "chuva_bruta_mm": bruto.stack(future_stack=True)}).reset_index()
    dia["chuva_aprovada_mm"] = dia["chuva_bruta_mm"].where(dia["flag_qc"] == "OK")
    dia["provisorio"] = dia["data"] >= mes_atual
    estacao = resumo.rename(columns={"pct": "pct_aprovado", "razao": "razao_rede", "alerta": "alerta_vies"})
    return dia.loc[dia["codigo"].isin(proprias), COL_DIA], estacao.loc[estacao["codigo"].isin(proprias), COL_ESTACAO]


def _atualizar_redes(c, escopo: Escopo) -> None:
    for municipio in escopo.municipios:
        c.execute("SELECT ref.atualizar_rede_chuva(%s)", (municipio,))


def _nulo(v):
    return None if pd.isna(v) else v


def _carregar(dia: pd.DataFrame, estacao: pd.DataFrame) -> None:
    with conectar() as c, c.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(748201)")
        cur.execute("TRUNCATE silver.chuva_estacao_qc_carga, gold.estacao_qc_carga")
        with cur.copy("COPY silver.chuva_estacao_qc_carga (codigo, data, flag_qc, chuva_bruta_mm, chuva_aprovada_mm, provisorio) FROM STDIN") as cp:
            for r in dia.itertuples(index=False):
                cp.write_row((r.codigo, r.data.date(), r.flag_qc, _nulo(r.chuva_bruta_mm), _nulo(r.chuva_aprovada_mm), bool(r.provisorio)))
        with cur.copy("COPY gold.estacao_qc_carga (codigo, dias_ok, dias_operacao, pct_aprovado, razao_rede, alerta_vies) FROM STDIN") as cp:
            for r in estacao.itertuples(index=False):
                cp.write_row((r.codigo, int(r.dias_ok), int(r.dias_operacao), _nulo(r.pct_aprovado), _nulo(r.razao_rede), bool(r.alerta_vies)))


def publicar_qc(escopo: Escopo) -> dict:
    municipios = list(escopo.municipios)
    with conectar() as c:
        c.execute("SELECT pg_advisory_xact_lock(748201)")
        n, duplicadas, flag_invalida, aprovada_invalida, fora = c.execute("""
            SELECT count(*), count(*) - count(DISTINCT (codigo, data)),
              count(*) FILTER (WHERE NOT flag_qc = ANY(%s)),
              count(*) FILTER (WHERE (flag_qc = 'OK') <> (chuva_aprovada_mm IS NOT NULL)
                                  OR (flag_qc = 'OK' AND chuva_aprovada_mm IS DISTINCT FROM chuva_bruta_mm)),
              count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM ref.estacao e WHERE e.codigo = q.codigo AND e.municipio_ibge = ANY(%s)))
            FROM silver.chuva_estacao_qc_carga q""", (list(FLAGS), municipios)).fetchone()
        sem_resumo = c.execute("""SELECT count(*) FROM (SELECT DISTINCT codigo FROM silver.chuva_estacao_qc_carga) q
                                  WHERE NOT EXISTS (SELECT 1 FROM gold.estacao_qc_carga e WHERE e.codigo = q.codigo)""").fetchone()[0]
        faltando = c.execute("""SELECT count(DISTINCT v.codigo) FROM silver.v_chuva_estacao_dia v JOIN ref.estacao e USING (codigo)
                                WHERE e.municipio_ibge = ANY(%s) AND v.data < %s
                                  AND NOT EXISTS (SELECT 1 FROM gold.estacao_qc_carga x WHERE x.codigo = v.codigo)""",
                             (municipios, hoje())).fetchone()[0]
        atual = c.execute("""SELECT count(*) FROM silver.chuva_estacao_qc q JOIN ref.estacao e USING (codigo)
                             WHERE e.municipio_ibge = ANY(%s)""", (municipios,)).fetchone()[0]
        if not n or duplicadas or flag_invalida or aprovada_invalida or fora or sem_resumo or faltando:
            raise ValueError(f"QC rejeitado: linhas={n}, duplicadas={duplicadas}, flags inválidas={flag_invalida}, "
                             f"aprovação inconsistente={aprovada_invalida}, fora do escopo={fora}, "
                             f"sem resumo={sem_resumo}, estações faltando={faltando}")
        if n < 0.9 * atual:
            raise ValueError(f"QC rejeitado: {n} linhas contra {atual} publicadas")
        contagem = dict(c.execute("SELECT flag_qc, count(*)::int FROM silver.chuva_estacao_qc_carga GROUP BY 1").fetchall())
        alertas = [l[0] for l in c.execute("SELECT codigo FROM gold.estacao_qc_carga WHERE alerta_vies ORDER BY 1").fetchall()]
        for municipio in municipios:
            c.execute("SELECT ref.atualizar_grade_chuva(%s)", (municipio,))
        for tabela in ("silver.chuva_estacao_qc", "gold.estacao_qc"):
            c.execute(f"""DELETE FROM {tabela} q USING ref.estacao e
                          WHERE e.codigo = q.codigo AND e.municipio_ibge = ANY(%s)""", (municipios,))
        c.execute("""INSERT INTO silver.chuva_estacao_qc (codigo, data, flag_qc, chuva_bruta_mm, chuva_aprovada_mm, provisorio)
                     SELECT codigo, data, flag_qc, chuva_bruta_mm, chuva_aprovada_mm, provisorio FROM silver.chuva_estacao_qc_carga""")
        c.execute("""INSERT INTO gold.estacao_qc (codigo, dias_ok, dias_operacao, pct_aprovado, razao_rede, alerta_vies)
                     SELECT codigo, dias_ok, dias_operacao, pct_aprovado, razao_rede, alerta_vies FROM gold.estacao_qc_carga""")
        c.execute("TRUNCATE silver.chuva_estacao_qc_carga, gold.estacao_qc_carga")
    return {"linhas": n, "gravadas": n, "flags": contagem, "alerta_vies": alertas}


def executar_postgres(escopo: Escopo = Escopo(), solicitado: str | None = None, mensagem: str | None = None) -> dict:
    with execucao_exclusiva():
        prog = Progresso("postgres", FASES_LOCAL, solicitado, mensagem, ETAPA, escopo.rotulo)
        try:
            fim, mes_atual = _limites()
            with conectar() as c:
                _atualizar_redes(c, escopo)
                d = pd.DataFrame(c.execute("""SELECT r.municipio_ibge, v.codigo, v.data, v.chuva_mm, e.municipio_ibge = r.municipio_ibge
                                              FROM ref.rede_chuva r JOIN ref.estacao e USING (codigo)
                                              JOIN silver.v_chuva_estacao_dia v USING (codigo)
                                              WHERE r.municipio_ibge = ANY(%s)""", (list(escopo.municipios),)).fetchall(),
                                 columns=["municipio_ibge", "codigo", "data", "chuva_mm", "proprio"])
            if d.empty:
                prog.concluir(0)
                return {"linhas": 0, "gravadas": 0}
            prog.fase("Calcular QC")
            partes = [calcular_rede(g, fim, mes_atual) for _, g in d.groupby("municipio_ibge")]
            if not any(not p[0].empty for p in partes):
                prog.concluir(0)
                return {"linhas": 0, "gravadas": 0}
            dia = pd.concat([p[0] for p in partes if not p[0].empty], ignore_index=True)
            estacao = pd.concat([p[1] for p in partes if not p[1].empty], ignore_index=True)
            prog.fase("Validar e publicar")
            _carregar(dia, estacao)
            r = publicar_qc(escopo)
            return {**r, "segundos": prog.concluir(r["linhas"])}
        except Exception as e:
            prog.falhar(e)
            raise


def executar_spark(escopo: Escopo = Escopo(), solicitado: str | None = None, mensagem: str | None = None) -> dict:
    import threading

    from pyspark.sql import functions as F

    from .spark import _acompanhar, _jdbc, gravar_parquet, sessao

    with execucao_exclusiva():
        prog = Progresso("spark", FASES_SPARK, solicitado, mensagem, ETAPA, escopo.rotulo)
        spark, parar, monitor = None, threading.Event(), None
        try:
            fim, mes_atual = _limites()

            def por_rede(g: pd.DataFrame) -> pd.DataFrame:
                dia, estacao = calcular_rede(g, fim, mes_atual)
                municipio = g["municipio_ibge"].iloc[0]
                a = dia.assign(tipo="dia", data=pd.to_datetime(dia["data"]).dt.date)
                b = estacao.assign(tipo="estacao")
                saida = pd.concat([a, b], ignore_index=True).assign(municipio_ibge=municipio)
                campos = [x.split()[0] for x in ESQUEMA_SPARK.split(", ")]
                saida = saida.reindex(columns=campos)
                for coluna in ("dias_ok", "dias_operacao"):
                    saida[coluna] = pd.to_numeric(saida[coluna]).astype("Int32")
                for coluna in ("provisorio", "alerta_vies"):
                    saida[coluna] = saida[coluna].astype("boolean")
                for coluna in ("chuva_bruta_mm", "chuva_aprovada_mm", "pct_aprovado", "razao_rede"):
                    saida[coluna] = pd.to_numeric(saida[coluna]).astype("float64")
                saida["data"] = saida["data"].astype(object).where(saida["data"].notna(), None)
                saida["flag_qc"] = saida["flag_qc"].astype(object).where(saida["flag_qc"].notna(), None)
                return saida

            spark = sessao("aedes-qc-chuva")
            monitor = threading.Thread(target=_acompanhar, args=(spark, prog, parar), daemon=True)
            monitor.start()
            prog.fase("Ler dados")
            url, props = _jdbc()
            with conectar() as c:
                _atualizar_redes(c, escopo)
            entrada = spark.read.jdbc(url, f"""(SELECT r.municipio_ibge, v.codigo, v.data, v.chuva_mm::double precision AS chuva_mm,
                  e.municipio_ibge = r.municipio_ibge AS proprio
                FROM ref.rede_chuva r JOIN ref.estacao e USING (codigo)
                JOIN silver.v_chuva_estacao_dia v USING (codigo)
                WHERE r.municipio_ibge IN ({escopo.sql_lista})) x""", properties=props).cache()
            if not entrada.count():
                prog.concluir(0)
                return {"linhas": 0, "gravadas": 0}
            prog.fase("Calcular QC por rede")
            r = entrada.groupBy("municipio_ibge").applyInPandas(por_rede, ESQUEMA_SPARK).cache()
            if not r.filter(F.col("tipo") == "dia").count():
                prog.concluir(0)
                return {"linhas": 0, "gravadas": 0}
            dia = r.filter(F.col("tipo") == "dia")
            estacao = r.filter(F.col("tipo") == "estacao")
            prog.fase("Gravar Parquet")
            destino = f"s3a://{BUCKET}/silver/chuva_estacao_qc"
            gravar_parquet(dia.select("municipio_ibge", *COL_DIA), destino, escopo)
            prog.fase("Carregar no banco")
            with conectar() as c:
                c.execute("SELECT pg_advisory_xact_lock(748201)")
                c.execute("TRUNCATE silver.chuva_estacao_qc_carga, gold.estacao_qc_carga")
            dia.select(*COL_DIA).write.mode("append").option("batchsize", 20000).jdbc(url, "silver.chuva_estacao_qc_carga", properties=props)
            estacao.select(*COL_ESTACAO).write.mode("append").jdbc(url, "gold.estacao_qc_carga", properties=props)
            prog.fase("Validar e publicar")
            saida = publicar_qc(escopo)
            return {**saida, "segundos": prog.concluir(saida["linhas"]), "parquet": destino}
        except Exception as e:
            prog.falhar(e)
            raise
        finally:
            parar.set()
            if monitor:
                monitor.join(timeout=2)
            if spark:
                spark.stop()
