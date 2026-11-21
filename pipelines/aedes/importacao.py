"""Execução das importações históricas criadas pelo web app."""
from __future__ import annotations

from datetime import date, timedelta

from . import compesa, fila_apac, fila_clima, fila_compesa, fila_infodengue, infodengue, motores, openmeteo, referencias
from .comum import conectar, hoje

FONTE_REGISTRO = {"chuvas": "apac", "clima": "openmeteo", "compesa": "compesa", "infodengue": "infodengue"}


class Cancelada(Exception):
    pass


class FalhaParcial(Exception):
    """A etapa terminou para parte dos municípios. A retomada processa só os que faltam."""

    def __init__(self, pendentes: list[str], total: int):
        super().__init__(f"{len(pendentes)} de {total} municípios falharam")
        self.pendentes = pendentes


def _anos(ini: date, fim: date):
    for y in range(ini.year, fim.year + 1):
        yield max(ini, date(y, 1, 1)), min(fim, date(y, 12, 31))


def planejar(fontes: list[str], ini: date, fim: date, abrangencia: str = "municipio") -> list[tuple]:
    etapas = []
    if abrangencia == "uf":
        etapas.append((fontes[0], "Municípios de Pernambuco", ini, fim))
    if "chuvas" in fontes:
        etapas += [("chuvas", f"Chuva APAC {a.year}", a, b) for a, b in reversed(list(_anos(ini, fim)))]
    if "clima" in fontes:
        ontem = hoje() - timedelta(days=1)
        if ini <= min(fim, ontem):
            etapas += [("clima", f"Clima Open-Meteo {a.year}", a, b) for a, b in reversed(list(_anos(ini, min(fim, ontem))))]
        etapas.append(("clima", "Previsão de 16 dias", hoje(), hoje() + timedelta(days=15)))
    if "compesa" in fontes:
        etapas.append(("compesa", "Áreas de abastecimento", ini, fim))
        # A margem evita tratar como "sem calendário" um dia de rodízio entre dois períodos na borda da janela.
        limite = hoje() + timedelta(days=21)
        fim_c = limite if fim >= hoje() else min(fim + timedelta(days=14), limite)
        etapas += [("compesa", f"Calendário Compesa {a.year}", a, b) for a, b in reversed(list(_anos(ini - timedelta(days=14), fim_c)))]
        etapas += [("compesa", f"Relatório mensal Compesa {a.year}", a, b) for a, b in reversed(list(_anos(ini, fim)))]
    if "infodengue" in fontes:
        etapas += [("infodengue", f"InfoDengue: {d} {a.year}", a, b)
                   for a, b in reversed(list(_anos(ini, fim))) for d in infodengue.DOENCAS]
    return etapas


def municipios_da_importacao(iid: int, abrangencia: str, municipio: str) -> tuple[str, ...]:
    if abrangencia == "uf":
        return tuple(referencias.municipios_uf("PE"))
    with conectar() as c:
        linhas = c.execute("SELECT municipio_ibge FROM ops.importacao_municipio WHERE importacao_id=%s ORDER BY 1", (iid,)).fetchall()
    return tuple(l[0] for l in linhas) or (municipio,)


def _evento(iid: int, etapa_id: int | None, msg: str, nivel: str = "info") -> None:
    with conectar() as c:
        c.execute("INSERT INTO ops.importacao_evento (importacao_id, etapa_id, nivel, mensagem) VALUES (%s,%s,%s,%s)",
                  (iid, etapa_id, nivel, msg))


def _status(iid: int) -> str:
    with conectar() as c:
        return c.execute("SELECT status FROM ops.importacao WHERE id=%s", (iid,)).fetchone()[0]


def _rodar(iid: int, eid: int, fonte: str, desc: str, a: date, b: date, prog, municipios: tuple[str, ...], pendentes: list[str] | None) -> dict:
    if desc == "Municípios de Pernambuco":
        return referencias.atualizar_municipios("26")
    if fonte == "chuvas" and desc == "QC da chuva":
        return motores.executar_etapa("chuva_qc", municipios=municipios)
    if fonte == "chuvas" and desc == "Superfície de chuva":
        return motores.executar_etapa("chuva_superficie", municipios=municipios)
    if fonte == "chuvas":
        return fila_apac.enfileirar(iid, eid, a, b, municipios)
    if fonte == "clima":
        if not desc.startswith("Previsão"):
            return fila_clima.enfileirar(iid, eid, a, b, municipios)
        return openmeteo.publicar_clima(openmeteo.coletar_previsao(municipios), municipios)
    if fonte == "compesa":
        if desc.startswith("Relatório"):
            return fila_compesa.enfileirar(iid, eid, a, b, municipios, 'relatorio')
        if desc.startswith("Áreas"):
            with fila_compesa.exclusao_diaria():
                return compesa.atualizar_areas(prog, municipios)
        return fila_compesa.enfileirar(iid, eid, a, b, municipios, 'calendario')
    if fonte == "infodengue":
        alvo = list(pendentes or municipios)
        return fila_infodengue.enfileirar(iid, eid, a, b, alvo, desc.split(": ")[1].split()[0])
    raise ValueError(f"fonte desconhecida: {fonte}")


def _aviso_sem_estacao(sem: list[str] | None) -> str | None:
    if not sem:
        return None
    with conectar() as c:
        nomes = [r[0] for r in c.execute("SELECT nome FROM ref.municipio WHERE ibge = ANY(%s) ORDER BY 1", (sem,))]
    return f"sem estações APAC: {', '.join(nomes[:8])}{'…' if len(nomes) > 8 else ''}"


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
        etapas = c.execute("""SELECT id, fonte, descricao, bloco_ini, bloco_fim, municipios_pendentes FROM ops.importacao_etapa
                              WHERE importacao_id=%s AND status IN ('pendente', 'rodando', 'falha', 'cancelada') ORDER BY ordem""", (iid,)).fetchall()
    _evento(iid, None, f"Importação iniciada: {len(etapas)} etapa(s) a executar")
    cancelou = False
    for eid, fonte, desc, a, b, pendentes in etapas:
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
            r = _rodar(iid, eid, fonte, desc, a, b, prog, municipios_da_importacao(iid, abrangencia, municipio), pendentes)
            with conectar() as c:
                c.execute("""UPDATE ops.importacao_etapa SET status='sucesso', linhas_lidas=%s, linhas_gravadas=%s, municipios_pendentes=NULL,
                               mensagem=%s, finalizado_em=now() WHERE id=%s""", (r.get("linhas", 0), r.get("gravadas", 0), r.get("aviso"), eid))
            if r.get("fila"):
                _evento(iid, eid, f"{desc}: {r['aviso']}")
            else:
                nivel = "aviso" if not r.get("linhas") else "info"
                sufixo = " (a fonte não tem dados neste período)" if not r.get("linhas") else ""
                _evento(iid, eid, f"{desc}: {r.get('linhas', 0)} lidas, {r.get('gravadas', 0)} novas ou alteradas{sufixo}", nivel)
        except FalhaParcial as e:
            with conectar() as c:
                c.execute("""UPDATE ops.importacao_etapa SET status='falha', mensagem=%s, municipios_pendentes=%s,
                               finalizado_em=now() WHERE id=%s""", (str(e), e.pendentes, eid))
            _evento(iid, eid, f"{desc}: {e}. Use Tentar novamente para processar só esses municípios.", "erro")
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
        falhas = {r[0] for r in c.execute("SELECT DISTINCT fonte FROM ops.importacao_etapa WHERE importacao_id=%s AND status <> 'sucesso'", (iid,))}
    if not cancelou:
        alvo = municipios_da_importacao(iid, abrangencia, municipio)
        for fonte in set(fontes) - falhas:
            referencias.ativar_fonte(FONTE_REGISTRO[fonte], alvo)
    _evento(iid, None, f"Importação finalizada: {final}", "erro" if final == "falha" else "info")
    if not cancelou and "clima" in fontes:
        fila_clima.disparar()
    if not cancelou and "chuvas" in fontes:
        fila_apac.disparar()
    if not cancelou and "compesa" in fontes:
        fila_compesa.disparar()
    if not cancelou and "infodengue" in fontes:
        fila_infodengue.disparar()
    return {"importacao": iid, "status": final}
