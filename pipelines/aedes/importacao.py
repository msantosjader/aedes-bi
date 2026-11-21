"""Execução das importações históricas criadas pelo web app."""
from __future__ import annotations

from datetime import date, timedelta

from . import apac, compesa, infodengue, motores, openmeteo, referencias
from .comum import conectar, hoje


class Cancelada(Exception):
    pass


def _anos(ini: date, fim: date):
    for y in range(ini.year, fim.year + 1):
        yield max(ini, date(y, 1, 1)), min(fim, date(y, 12, 31))


def planejar(fontes: list[str], ini: date, fim: date, abrangencia: str = "municipio") -> list[tuple]:
    etapas = []
    if "chuvas" in fontes:
        etapas += [("chuvas", f"Chuva APAC {a.year}", a, b) for a, b in _anos(ini, fim)]
        etapas += [("chuvas", "QC da chuva", ini, fim), ("chuvas", "Superfície de chuva", ini, fim)]
    if "clima" in fontes:
        ontem = hoje() - timedelta(days=1)
        if ini <= min(fim, ontem):
            etapas += [("clima", f"Clima Open-Meteo {a.year}", a, b) for a, b in _anos(ini, min(fim, ontem))]
        etapas.append(("clima", "Previsão de 16 dias", hoje(), hoje() + timedelta(days=15)))
    if "compesa" in fontes:
        etapas.append(("compesa", "Áreas de abastecimento", ini, fim))
        # A margem evita tratar como "sem calendário" um dia de rodízio entre dois períodos na borda da janela.
        limite = hoje() + timedelta(days=21)
        fim_c = limite if fim >= hoje() else min(fim + timedelta(days=14), limite)
        etapas += [("compesa", f"Calendário Compesa {a.year}", a, b) for a, b in _anos(ini - timedelta(days=14), fim_c)]
        etapas += [("compesa", f"Relatório mensal Compesa {a.year}", a, b) for a, b in _anos(ini, fim)]
    if "infodengue" in fontes:
        if abrangencia == "uf":
            etapas.append(("infodengue", "Municípios de Pernambuco", ini, fim))
        rotulo = "InfoDengue PE" if abrangencia == "uf" else "InfoDengue"
        etapas += [("infodengue", f"{rotulo}: {d}", ini, fim) for d in infodengue.DOENCAS]
    return etapas


def _evento(iid: int, etapa_id: int | None, msg: str, nivel: str = "info") -> None:
    with conectar() as c:
        c.execute("INSERT INTO ops.importacao_evento (importacao_id, etapa_id, nivel, mensagem) VALUES (%s,%s,%s,%s)",
                  (iid, etapa_id, nivel, msg))


def _status(iid: int) -> str:
    with conectar() as c:
        return c.execute("SELECT status FROM ops.importacao WHERE id=%s", (iid,)).fetchone()[0]


def _rodar(fonte: str, desc: str, a: date, b: date, prog, municipio: str, abrangencia: str) -> dict:
    if fonte == "chuvas" and desc == "QC da chuva":
        return motores.executar_etapa("chuva_qc", municipio=municipio)
    if fonte == "chuvas" and desc == "Superfície de chuva":
        return motores.executar_etapa("chuva_superficie", municipio=municipio)
    if fonte == "chuvas":
        r = apac.coletar_diario(a, b, municipio)
        return {"linhas": r["linhas"], "gravadas": r["gravadas"]}
    if fonte == "clima":
        coleta = openmeteo.coletar_previsao() if desc.startswith("Previsão") else openmeteo.coletar_observado(a, b)
        return openmeteo.publicar_clima(coleta)
    if fonte == "compesa":
        if desc.startswith("Relatório"):
            return compesa.coletar_relatorio(a, b, prog)
        return compesa.atualizar_areas(prog) if desc.startswith("Áreas") else compesa.coletar_calendario(a, b, prog)
    if fonte == "infodengue":
        if desc == "Municípios de Pernambuco":
            return referencias.atualizar_municipios("26")
        alvo = referencias.municipios_uf("PE") if abrangencia == "uf" else [municipio]
        return infodengue.coletar_e_publicar(desc.split(": ")[1], a, b, alvo, prog)
    raise ValueError(f"fonte desconhecida: {fonte}")


def executar(iid: int, flow_run_id: str | None = None) -> dict:
    if _status(iid) == "cancelada":
        return {"importacao": iid, "status": "cancelada"}
    with conectar() as c:
        fontes, ini, fim, municipio, abrangencia = c.execute("SELECT fontes, data_inicial, data_final, municipio_ibge, abrangencia FROM ops.importacao WHERE id=%s", (iid,)).fetchone()
        if not c.execute("SELECT 1 FROM ops.importacao_etapa WHERE importacao_id=%s LIMIT 1", (iid,)).fetchone():
            for o, (f, d, a, b) in enumerate(planejar(fontes, ini, fim, abrangencia), 1):
                c.execute("""INSERT INTO ops.importacao_etapa (importacao_id, ordem, fonte, descricao, bloco_ini, bloco_fim)
                             VALUES (%s,%s,%s,%s,%s,%s)""", (iid, o, f, d, a, b))
        c.execute("""UPDATE ops.importacao SET status='rodando', erro=NULL, finalizado_em=NULL,
                       iniciado_em=COALESCE(iniciado_em, now()), prefect_flow_run_id=COALESCE(%s::uuid, prefect_flow_run_id)
                     WHERE id=%s AND status <> 'cancelando'""", (flow_run_id, iid))
        etapas = c.execute("""SELECT id, fonte, descricao, bloco_ini, bloco_fim FROM ops.importacao_etapa
                              WHERE importacao_id=%s AND status IN ('pendente', 'rodando', 'falha', 'cancelada') ORDER BY ordem""", (iid,)).fetchall()
    _evento(iid, None, f"Importação iniciada: {len(etapas)} etapa(s) a executar")
    cancelou = False
    for eid, fonte, desc, a, b in etapas:
        if _status(iid) == "cancelando":
            cancelou = True
            break
        with conectar() as c:
            c.execute("""UPDATE ops.importacao_etapa SET status='rodando', tentativas=tentativas+1, mensagem=NULL,
                           linhas_lidas=0, linhas_gravadas=0, iniciado_em=now(), finalizado_em=NULL WHERE id=%s""", (eid,))
        _evento(iid, eid, f"{desc}: iniciada")

        def prog(n: int) -> None:
            with conectar() as c:
                c.execute("UPDATE ops.importacao_etapa SET linhas_lidas=%s WHERE id=%s", (n, eid))
                st = c.execute("SELECT status FROM ops.importacao WHERE id=%s", (iid,)).fetchone()[0]
            if st == "cancelando":
                raise Cancelada()

        try:
            r = _rodar(fonte, desc, a, b, prog, municipio, abrangencia)
            with conectar() as c:
                c.execute("""UPDATE ops.importacao_etapa SET status='sucesso', linhas_lidas=%s, linhas_gravadas=%s,
                               finalizado_em=now() WHERE id=%s""", (r.get("linhas", 0), r.get("gravadas", 0), eid))
            nivel = "aviso" if not r.get("linhas") else "info"
            sufixo = " (a fonte não tem dados neste período)" if not r.get("linhas") else ""
            _evento(iid, eid, f"{desc}: {r.get('linhas', 0)} lidas, {r.get('gravadas', 0)} novas ou alteradas{sufixo}", nivel)
        except Cancelada:
            with conectar() as c:
                c.execute("UPDATE ops.importacao_etapa SET status='cancelada', finalizado_em=now() WHERE id=%s", (eid,))
            cancelou = True
            break
        except Exception as e:
            with conectar() as c:
                c.execute("UPDATE ops.importacao_etapa SET status='falha', mensagem=%s, finalizado_em=now() WHERE id=%s",
                          (str(e)[:1000], eid))
            _evento(iid, eid, f"{desc}: falhou ({str(e)[:300]})", "erro")
    with conectar() as c:
        if cancelou:
            c.execute("UPDATE ops.importacao_etapa SET status='cancelada' WHERE importacao_id=%s AND status='pendente'", (iid,))
            final = "cancelada"
        else:
            ok, ruim = c.execute("""SELECT count(*) FILTER (WHERE status='sucesso'), count(*) FILTER (WHERE status='falha')
                                    FROM ops.importacao_etapa WHERE importacao_id=%s""", (iid,)).fetchone()
            final = "concluida" if not ruim else "concluida_com_erros" if ok else "falha"
        c.execute("UPDATE ops.importacao SET status=%s, finalizado_em=now() WHERE id=%s", (final, iid))
    _evento(iid, None, f"Importação finalizada: {final}", "erro" if final == "falha" else "info")
    return {"importacao": iid, "status": final}
