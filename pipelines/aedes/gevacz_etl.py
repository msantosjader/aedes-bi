"""ETL da GEVACZ: do object storage às tabelas finais.

Por padrão executa um ensaio completo dentro de uma transação desfeita ao final.
A carga real exige a autorização explícita definida em `AUTORIZACAO_CARGA`.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from collections import defaultdict
from dataclasses import asdict, dataclass, replace
from datetime import date

from psycopg.types.json import Jsonb

from .ciclos import carregar as carregar_ciclos, ler_calendario
from .comum import conectar
from .gevacz_cadastro import Posicao, _bairros_oficiais, resolver_posicoes
from .gevacz_leitores import Fonte, LinhaGeorreferenciamento, LinhaLarga, LinhaLonga, PontoShapefile
from .gevacz_normaliza import normalizar_bairro, normalizar_codigo, texto_chave
from .gevacz_simulacao import (Registro, _distritos_oficiais, em_ordem, planejar, preparar_registros, registros_largos,
                               registros_longos)
from .pessoas import Pessoa, consolidar, separar
from .procedencia import VERSAO_REGRAS, processamento

AUTORIZACAO_CARGA = "AUTORIZO-CARGA-GEVACZ"
RECIFE = "2611606"
AUTOR = "etl-gevacz"


@dataclass(frozen=True)
class Decisao:
    entidade: str
    chave: str
    campo: str
    valor: object


@dataclass
class Plano:
    registros: list[Registro]
    posicoes: dict[str, Posicao]
    georreferenciamento: dict[str, LinhaGeorreferenciamento]
    longas: dict[tuple[str, int], LinhaLonga]
    cadastro: dict[str, LinhaLonga]
    originais: dict[str, object]
    id_por_linha: dict[tuple[str, str, int], str]
    agentes: list[Pessoa]
    tecnicos: list[Pessoa]
    linhas_stg: list[tuple[str, str, int, dict]]
    pendencias: list[dict]
    relatorio: dict


def chave_palheta(r: Registro) -> str:
    return f"{r.codigo}/{r.ano}/{r.ciclo}"


def aplicar_decisoes(registros: list[Registro], posicoes: dict[str, Posicao], decisoes: list[Decisao]) -> tuple[list[Registro], dict[str, Posicao]]:
    """Reaplica decisões humanas sobre o resultado das regras, sem alterar a fonte."""
    por_palheta = defaultdict(dict)
    posicoes = dict(posicoes)
    for d in decisoes:
        if d.entidade == "palheta" and d.campo in ("n_ovos", "data_coleta"):
            por_palheta[d.chave][d.campo] = d.valor
        elif d.entidade == "armadilha" and d.campo == "posicao":
            atual = posicoes.get(d.chave)
            if atual is None:
                raise ValueError(f"Decisão para armadilha desconhecida: {d.chave}")
            posicoes[d.chave] = replace(atual, lat=float(d.valor["lat"]), lon=float(d.valor["lon"]), fonte="app", confianca="alta",
                                        regras=atual.regras + ("decisao_manual",))
        else:
            raise ValueError(f"Decisão não suportada: {d.entidade}.{d.campo}")
    saida = []
    for r in registros:
        decisao = por_palheta.get(chave_palheta(r))
        if decisao:
            if "n_ovos" in decisao:
                n = int(decisao["n_ovos"])
                r = replace(r, status=replace(r.status, situacao="lida", resultado="realizada", n_ovos=n, examinada=not r.status.recuperada, positiva=n > 0 and not r.status.recuperada,
                                              destino="aceito", motivo=None, regras=r.status.regras + ("decisao_manual",)))
            if "data_coleta" in decisao:
                valor = date.fromisoformat(str(decisao["data_coleta"]))
                r = replace(r, data=replace(r.data, valor=valor, sugerida=valor, classe="aceita", confianca="alta",
                                            regras=r.data.regras + ("decisao_manual",)))
        saida.append(r)
    return saida, posicoes


def filtrar_pendencias(pendencias: list[dict], decisoes: list[Decisao]) -> list[dict]:
    decididos = {(d.chave, d.campo) for d in decisoes if d.entidade == "palheta"}
    saida = []
    for p in pendencias:
        chave = f"{p['codigo']}/{p['ano']}/{p['ciclo']}"
        campo = "data_coleta" if p["tipo"] == "data_fora_do_ciclo" else "n_ovos"
        if (chave, campo) not in decididos:
            saida.append(p)
    return saida


def destino_registro(r: Registro) -> tuple[str, str | None]:
    if r.data.classe == "revisar":
        return "pendencia", "data_fora_do_ciclo"
    if r.status.destino == "pendencia":
        return "pendencia", r.status.motivo or "status"
    if r.status.destino == "aceito_alerta":
        return "aceito_alerta", r.status.motivo or "alerta"
    if r.data.classe in ("alerta", "recuperacao_tardia", "estimada"):
        return "aceito_alerta", f"data_{r.data.classe}"
    if r.alertas:
        return "aceito_alerta", ",".join(r.alertas)
    return "aceito", None


def periodos(registros: list[Registro], instalacoes: dict[tuple[int, int], date]) -> list[tuple[str, str, date, date | None]]:
    """Períodos contínuos por armadilha e pessoa, com fim na instalação do ciclo seguinte de outro agente."""
    por_armadilha: dict[str, list[Registro]] = defaultdict(list)
    for r in registros:
        por_armadilha[r.codigo].append(r)
    saida = []
    for codigo, itens in por_armadilha.items():
        atual, inicio = None, None
        for r in sorted(itens, key=lambda x: (x.ano, x.ciclo)):
            pessoa = separar(r.agente)
            if pessoa is None:
                continue
            chave = pessoa.texto_original if atual is None else (atual if _mesma_pessoa(atual, pessoa.texto_original) else pessoa.texto_original)
            if atual is None:
                atual, inicio = chave, instalacoes[(r.ano, r.ciclo)]
            elif chave != atual:
                data = instalacoes[(r.ano, r.ciclo)]
                saida.append((codigo, atual, inicio, data))
                atual, inicio = chave, data
        if atual is not None:
            saida.append((codigo, atual, inicio, None))
    return saida


def _mesma_pessoa(a: str, b: str) -> bool:
    pa, pb = separar(a), separar(b)
    return bool(pa and pb and (pa.matricula or pa.nome_normalizado) == (pb.matricula or pb.nome_normalizado))


def montar_plano(largas: list[LinhaLarga], longas: list[LinhaLonga], geo: list[LinhaGeorreferenciamento], pontos: list[PontoShapefile],
                 bairros: dict, distritos: dict[str, str], referencias: dict, decisoes: list[Decisao]) -> Plano:
    relatorio, pendencias = planejar(largas, longas, geo, pontos, bairros, distritos, referencias)
    brutos = registros_largos(largas, referencias) + registros_longos(longas, referencias)
    registros, _, _ = preparar_registros(brutos, referencias)
    posicoes, _ = resolver_posicoes(geo, pontos, bairros)
    registros, posicoes = aplicar_decisoes(registros, posicoes, decisoes)

    originais, id_por_linha = {}, {}
    for linha in list(largas) + list(longas) + list(geo):
        codigo = normalizar_codigo(linha.id_original)
        if codigo:
            originais[codigo.chave] = codigo
            id_por_linha[(linha.arquivo, linha.aba, linha.linha)] = linha.id_original
    mapa_geo = {normalizar_codigo(l.id_original).codigo: l for l in geo if normalizar_codigo(l.id_original)}
    mapa_longas = {(l.arquivo, l.linha): l for l in longas}
    cadastro = {}
    for linha in sorted(longas, key=lambda x: x.ciclo):
        codigo = normalizar_codigo(linha.id_original)
        if codigo:
            cadastro[codigo.codigo] = linha
    ordenados = em_ordem(registros)
    agentes = consolidar(r.agente for r in ordenados if r.agente)
    tecnicos = consolidar(r.tecnico for r in ordenados if r.tecnico)
    linhas_stg = ([(l.arquivo, l.aba, l.linha, asdict(l)) for l in largas] + [(l.arquivo, l.aba, l.linha, asdict(l)) for l in longas]
                  + [(l.arquivo, l.aba, l.linha, asdict(l)) for l in geo] + [(p.arquivo, "", p.indice, asdict(p)) for p in pontos])
    return Plano(registros, posicoes, mapa_geo, mapa_longas, cadastro, originais, id_por_linha, agentes, tecnicos, linhas_stg,
                 filtrar_pendencias(pendencias, decisoes), relatorio)


def _copiar(cur, tabela: str, colunas: tuple[str, ...], linhas) -> None:
    with cur.copy(f"COPY {tabela} ({', '.join(colunas)}) FROM STDIN") as copia:
        for linha in linhas:
            copia.write_row(linha)


def _gravar_pessoas(cur, plano: Plano) -> dict[str, int]:
    cur.execute("CREATE TEMP TABLE t_pessoa (matricula text, nome text, nome_normalizado text) ON COMMIT DROP")
    pessoas = {(p.matricula, p.nome_normalizado): p for p in plano.agentes + plano.tecnicos}
    _copiar(cur, "t_pessoa", ("matricula", "nome", "nome_normalizado"), ((p.matricula, p.nome, p.nome_normalizado) for p in pessoas.values()))
    cur.execute("""INSERT INTO org.pessoa (matricula, nome, nome_normalizado) SELECT matricula, nome, nome_normalizado FROM t_pessoa
                   WHERE matricula IS NOT NULL ON CONFLICT (matricula) DO NOTHING""")
    cur.execute("""INSERT INTO org.pessoa (nome, nome_normalizado) SELECT nome, nome_normalizado FROM t_pessoa
                   WHERE matricula IS NULL ON CONFLICT (nome_normalizado) WHERE matricula IS NULL DO NOTHING""")
    por_matricula, por_nome = {}, {}
    for pid, matricula, nome in cur.execute("SELECT id, matricula, nome_normalizado FROM org.pessoa").fetchall():
        if matricula:
            por_matricula[matricula] = pid
        else:
            por_nome[nome] = pid
    texto_para_id, aliases = {}, []
    for fonte, grupo in (("planilha_agente", plano.agentes), ("planilha_tecnico", plano.tecnicos)):
        for p in grupo:
            pid = por_matricula[p.matricula] if p.matricula else por_nome[p.nome_normalizado]
            for a in p.aliases:
                texto_para_id[a.texto_original] = pid
                aliases.append((pid, fonte, a.texto_original, a.nome_normalizado, a.matricula_original, a.status, a.motivo))
    cur.execute("""CREATE TEMP TABLE t_alias (pessoa_id int, fonte text, texto_original text, nome_normalizado text,
                   matricula_original text, status text, motivo text) ON COMMIT DROP""")
    _copiar(cur, "t_alias", ("pessoa_id", "fonte", "texto_original", "nome_normalizado", "matricula_original", "status", "motivo"), aliases)
    cur.execute("""INSERT INTO org.pessoa_alias (pessoa_id, fonte, texto_original, nome_normalizado, matricula_original, status, motivo)
                   SELECT pessoa_id, fonte, texto_original, nome_normalizado, matricula_original, status, motivo FROM t_alias
                   ON CONFLICT (fonte, texto_original) DO NOTHING""")
    return texto_para_id


def _gravar_cadastro(cur, plano: Plano) -> dict[str, int]:
    bairros = {texto_chave(n): (i, d) for i, n, d in cur.execute(
        "SELECT id, nome, distrito_id FROM ref.bairro WHERE municipio_ibge=%s", (RECIFE,)).fetchall()}
    micro = {}
    for linha in plano.cadastro.values():
        if linha.microarea:
            micro[(bairros[normalizar_bairro(linha.bairro)][0], linha.microarea)] = True
    cur.executemany("INSERT INTO ref.microarea (bairro_id, nome) VALUES (%s, %s) ON CONFLICT DO NOTHING", list(micro))
    ids_micro = {(b, n): i for i, b, n in cur.execute("SELECT id, bairro_id, nome FROM ref.microarea").fetchall()}
    cur.execute("""CREATE TEMP TABLE t_armadilha (codigo text, distrito_id int, bairro_id int, microarea_id int) ON COMMIT DROP""")
    linhas = []
    for codigo, linha in plano.cadastro.items():
        bairro_id, distrito_id = bairros[normalizar_bairro(linha.bairro)]
        linhas.append((codigo, distrito_id, bairro_id, ids_micro.get((bairro_id, linha.microarea))))
    _copiar(cur, "t_armadilha", ("codigo", "distrito_id", "bairro_id", "microarea_id"), linhas)
    cur.execute("""INSERT INTO vig.armadilha (municipio_ibge, codigo, distrito_id, bairro_id, microarea_id)
                   SELECT %s, codigo, distrito_id, bairro_id, microarea_id FROM t_armadilha
                   ON CONFLICT (codigo) DO UPDATE SET distrito_id=EXCLUDED.distrito_id, bairro_id=EXCLUDED.bairro_id,
                     microarea_id=EXCLUDED.microarea_id, atualizado_em=now()
                   WHERE (vig.armadilha.distrito_id, vig.armadilha.bairro_id, vig.armadilha.microarea_id)
                         IS DISTINCT FROM (EXCLUDED.distrito_id, EXCLUDED.bairro_id, EXCLUDED.microarea_id)""", (RECIFE,))
    ids = dict(cur.execute("SELECT codigo, id FROM vig.armadilha").fetchall())
    cur.executemany("""INSERT INTO vig.armadilha_codigo (codigo_original, armadilha_id, regra, confirmado)
                       VALUES (%s, %s, %s, true) ON CONFLICT (codigo_original) DO NOTHING""",
                    [(c.chave, ids[c.codigo], c.regra_cadastro) for c in plano.originais.values()])
    instaladas = {a for (a,) in cur.execute("SELECT armadilha_id FROM vig.armadilha_instalacao WHERE fim IS NULL").fetchall()}
    for codigo, posicao in plano.posicoes.items():
        if ids[codigo] in instaladas:
            continue
        geo = plano.georreferenciamento[codigo]
        cad = plano.cadastro[codigo]
        bairro_id = bairros[normalizar_bairro(cad.bairro)][0]
        dados = {"endereco": geo.endereco or None, "bairro_id": bairro_id, "microarea_id": ids_micro.get((bairro_id, cad.microarea)),
                 "quarteirao": cad.quarteirao or None, "lat": posicao.lat, "lon": posicao.lon}
        procedencia = {"origem": posicao.origem, "regras": list(posicao.regras)}
        local = cur.execute("SELECT vig.criar_local(%s, 'ovitrampa', %s, %s, %s, %s, %s)",
                            (RECIFE, Jsonb(dados), posicao.fonte, posicao.confianca, Jsonb(procedencia), AUTOR)).fetchone()[0]
        cur.execute("""INSERT INTO vig.armadilha_instalacao (armadilha_id, local_id, precisao_data, autor)
                       VALUES (%s, %s, 'desconhecida', %s)""", (ids[codigo], local, AUTOR))
    return ids


def _gravar_responsaveis(cur, plano: Plano, armadilhas: dict[str, int], pessoas: dict[str, int], instalacoes: dict) -> None:
    linhas = []
    for codigo, texto_agente, inicio, fim in periodos(plano.registros, instalacoes):
        registro = separar(texto_agente)
        if registro and registro.texto_original in pessoas:
            linhas.append((armadilhas[codigo], pessoas[registro.texto_original], inicio, fim, "ciclo", json.dumps({"origem": AUTOR})))
    cur.execute("DELETE FROM vig.armadilha_responsavel WHERE procedencia->>'origem' = %s", (AUTOR,))
    _copiar(cur, "vig.armadilha_responsavel", ("armadilha_id", "pessoa_id", "inicio", "fim", "precisao_data", "procedencia"), linhas)


def _gravar_palhetas(cur, plano: Plano, armadilhas: dict[str, int], ciclos: dict, pessoas: dict[str, int]) -> dict[tuple[str, int, int], int]:
    cur.execute("""CREATE TEMP TABLE t_palheta (armadilha_id int, ciclo_id int, situacao text, recuperada boolean,
                   entrega_apoio_em date, entrega_laboratorio_em date, envio_ds_em date, procedencia jsonb) ON COMMIT DROP""")
    linhas = []
    for r in plano.registros:
        longa = plano.longas.get((r.arquivo, r.linha))
        origem = json.dumps({"arquivo": r.arquivo, "aba": r.aba, "linha": r.linha}, ensure_ascii=False)
        linhas.append((armadilhas[r.codigo], ciclos[(r.ano, r.ciclo)][0], r.status.situacao, r.status.recuperada,
                       longa.entrega_apoio if longa else None, longa.entrega_laboratorio if longa else None,
                       longa.envio_ds if longa else None, origem))
    _copiar(cur, "t_palheta", ("armadilha_id", "ciclo_id", "situacao", "recuperada", "entrega_apoio_em", "entrega_laboratorio_em", "envio_ds_em", "procedencia"), linhas)
    cur.execute("""
        INSERT INTO vig.palheta (armadilha_id, ciclo_id, instalacao_id, situacao, recuperada, entrega_apoio_em,
                                 entrega_laboratorio_em, envio_ds_em, procedencia)
        SELECT t.armadilha_id, t.ciclo_id, i.id, t.situacao, t.recuperada, t.entrega_apoio_em, t.entrega_laboratorio_em, t.envio_ds_em, t.procedencia
        FROM t_palheta t
        JOIN vig.ciclo c ON c.id = t.ciclo_id
        JOIN vig.armadilha_instalacao i ON i.armadilha_id = t.armadilha_id AND daterange(i.inicio, i.fim, '[)') @> c.coleta_prevista
        ON CONFLICT (armadilha_id, ciclo_id) DO UPDATE SET situacao=EXCLUDED.situacao, recuperada=EXCLUDED.recuperada,
          entrega_apoio_em=EXCLUDED.entrega_apoio_em, entrega_laboratorio_em=EXCLUDED.entrega_laboratorio_em,
          envio_ds_em=EXCLUDED.envio_ds_em, procedencia=EXCLUDED.procedencia, atualizado_em=now()
        WHERE (vig.palheta.situacao, vig.palheta.recuperada, vig.palheta.entrega_apoio_em, vig.palheta.entrega_laboratorio_em,
               vig.palheta.envio_ds_em, vig.palheta.procedencia)
              IS DISTINCT FROM (EXCLUDED.situacao, EXCLUDED.recuperada, EXCLUDED.entrega_apoio_em, EXCLUDED.entrega_laboratorio_em,
                                EXCLUDED.envio_ds_em, EXCLUDED.procedencia)""")
    por_ids = {(a, c): i for i, a, c in cur.execute("SELECT id, armadilha_id, ciclo_id FROM vig.palheta").fetchall()}
    palhetas = {(r.codigo, r.ano, r.ciclo): por_ids[(armadilhas[r.codigo], ciclos[(r.ano, r.ciclo)][0])] for r in plano.registros}

    cur.execute("""CREATE TEMP TABLE t_visita (palheta_id bigint, tipo text, data date, data_original text, regra_data text,
                   confianca_data text, agente_id int, resultado text, procedencia jsonb) ON COMMIT DROP""")
    visitas, leituras = [], []
    for r in plano.registros:
        pid = palhetas[(r.codigo, r.ano, r.ciclo)]
        agente = separar(r.agente) if r.agente else None
        agente_id = pessoas.get(agente.texto_original) if agente else None
        original = str(r.data.original) if r.data.original else r.data.texto_original
        confianca = r.data.confianca if r.data.valor else "nenhuma"
        visitas.append((pid, r.status.tipo_visita, r.data.valor, original, ",".join(r.data.regras) or None, confianca, agente_id,
                        r.status.resultado, json.dumps({"linha": r.linha, "aba": r.aba}, ensure_ascii=False)))
        if r.status.n_ovos is not None:
            longa = plano.longas.get((r.arquivo, r.linha))
            tecnico = separar(r.tecnico) if r.tecnico else None
            leituras.append((pid, r.status.n_ovos, pessoas.get(tecnico.texto_original) if tecnico else None,
                             longa.leitura if longa else None, longa.digitacao if longa else None,
                             json.dumps({"arquivo": r.arquivo, "aba": r.aba, "linha": r.linha, "valor_original": r.status.ovos_original}, ensure_ascii=False)))
    _copiar(cur, "t_visita", ("palheta_id", "tipo", "data", "data_original", "regra_data", "confianca_data", "agente_id", "resultado", "procedencia"), visitas)
    cur.execute("""
        INSERT INTO vig.visita (palheta_id, tipo, sequencia, data, data_original, regra_data, confianca_data, agente_id, resultado, procedencia)
        SELECT palheta_id, tipo, 1, data, data_original, regra_data, confianca_data, agente_id, resultado, procedencia FROM t_visita
        ON CONFLICT (palheta_id, tipo, sequencia) DO UPDATE SET data=EXCLUDED.data, data_original=EXCLUDED.data_original,
          regra_data=EXCLUDED.regra_data, confianca_data=EXCLUDED.confianca_data, agente_id=EXCLUDED.agente_id,
          resultado=EXCLUDED.resultado, procedencia=EXCLUDED.procedencia
        WHERE (vig.visita.data, vig.visita.data_original, vig.visita.regra_data, vig.visita.confianca_data, vig.visita.agente_id, vig.visita.resultado)
              IS DISTINCT FROM (EXCLUDED.data, EXCLUDED.data_original, EXCLUDED.regra_data, EXCLUDED.confianca_data, EXCLUDED.agente_id, EXCLUDED.resultado)""")
    cur.execute("""CREATE TEMP TABLE t_leitura (palheta_id bigint, n_ovos int, tecnico_id int, lida_em date, digitada_em date, procedencia jsonb) ON COMMIT DROP""")
    _copiar(cur, "t_leitura", ("palheta_id", "n_ovos", "tecnico_id", "lida_em", "digitada_em", "procedencia"), leituras)
    cur.execute("""INSERT INTO vig.leitura (palheta_id, versao, n_ovos, tecnico_id, lida_em, digitada_em, tipo_alteracao, procedencia)
                   SELECT t.palheta_id, 1, t.n_ovos, t.tecnico_id, t.lida_em, t.digitada_em, 'inicial', t.procedencia FROM t_leitura t
                   WHERE NOT EXISTS (SELECT 1 FROM vig.leitura l WHERE l.palheta_id = t.palheta_id)""")
    # Só a fonte corrige leitura gerada pelo ETL. Correção feita por pessoa nunca é sobrescrita.
    alteradas = cur.execute("""SELECT t.palheta_id, t.n_ovos FROM t_leitura t JOIN vig.leitura l ON l.palheta_id = t.palheta_id AND l.vigente
                               WHERE l.n_ovos <> t.n_ovos AND (l.autor IS NULL OR l.autor = %s)""", (AUTOR,)).fetchall()
    for palheta_id, n_ovos in alteradas:
        cur.execute("SELECT vig.corrigir_leitura(%s, %s, 'Valor alterado na fonte', %s)", (palheta_id, n_ovos, AUTOR))
    return palhetas


def _gravar_procedencia(cur, plano: Plano, processamento_id: int, palhetas: dict, armadilhas: dict[str, int]) -> None:
    arquivos = dict(cur.execute("SELECT caminho_original, id FROM stg.gevacz_arquivo").fetchall())
    cur.execute("CREATE TEMP TABLE t_linha (arquivo_id int, aba text, linha int, dados jsonb) ON COMMIT DROP")
    _copiar(cur, "t_linha", ("arquivo_id", "aba", "linha", "dados"),
            ((arquivos[a], aba, n, json.dumps(d, ensure_ascii=False, default=str)) for a, aba, n, d in plano.linhas_stg))
    cur.execute("""INSERT INTO stg.gevacz_linha (arquivo_id, aba, linha, dados) SELECT DISTINCT ON (arquivo_id, aba, linha) arquivo_id, aba, linha, dados
                   FROM t_linha ON CONFLICT (arquivo_id, aba, linha) DO NOTHING""")
    ids_linha = {(a, b, c): i for i, a, b, c in cur.execute("SELECT id, arquivo_id, aba, linha FROM stg.gevacz_linha").fetchall()}
    destinos, correcoes = [], []
    for r in plano.registros:
        linha_id = ids_linha[(arquivos[r.arquivo], r.aba, r.linha)]
        chave = chave_palheta(r)
        destino, motivo = destino_registro(r)
        destinos.append((processamento_id, linha_id, "palheta", chave, palhetas[(r.codigo, r.ano, r.ciclo)], destino, motivo))
        original = str(r.data.original) if r.data.original else r.data.texto_original
        for regra in r.data.regras:
            correcoes.append((processamento_id, linha_id, "palheta", chave, f"data_coleta:{regra}", "data", original,
                              str(r.data.valor) if r.data.valor else None, regra, 1, r.data.confianca))
        for regra in r.status.regras:
            if regra != "status_planilha":
                correcoes.append((processamento_id, linha_id, "palheta", chave, f"status:{regra}", "ovos/observacao", r.status.ovos_original,
                                  None if r.status.n_ovos is None else str(r.status.n_ovos), regra, 1, "media"))
        bruto = plano.id_por_linha.get((r.arquivo, r.aba, r.linha))
        codigo = normalizar_codigo(bruto) if bruto else None
        if codigo and codigo.chave != codigo.codigo:
            correcoes.append((processamento_id, linha_id, "palheta", chave, "codigo", "ID", bruto, codigo.codigo, codigo.regra, 1, "alta"))
    for codigo, posicao in plano.posicoes.items():
        geo = plano.georreferenciamento[codigo]
        linha_id = ids_linha[(arquivos[geo.arquivo], geo.aba, geo.linha)]
        destino = "aceito" if posicao.confianca == "alta" else "aceito_alerta"
        destinos.append((processamento_id, linha_id, "armadilha", codigo, armadilhas[codigo], destino, None if destino == "aceito" else f"posicao_{posicao.fonte}"))
        for regra in posicao.regras:
            correcoes.append((processamento_id, linha_id, "armadilha", codigo, f"posicao:{regra}", "LATITUDE/LONGITUDE",
                              f"{geo.latitude};{geo.longitude}", f"{posicao.lat};{posicao.lon}", regra, 1, posicao.confianca))
    _copiar(cur, "stg.destino_registro", ("processamento_id", "linha_id", "entidade", "chave", "entidade_id", "destino", "motivo"), destinos)
    _copiar(cur, "stg.correcao", ("processamento_id", "linha_id", "entidade", "chave", "campo", "coluna_origem", "valor_original", "valor_final",
                                  "regra_codigo", "regra_versao", "confianca"), correcoes)
    for p in plano.pendencias:
        linha_id = ids_linha.get((arquivos[p["arquivo"]], p["aba"], p["linha"]))
        cur.execute("""INSERT INTO stg.pendencia (entidade, chave, tipo, detalhe, linha_id, primeiro_processamento_id, ultimo_processamento_id)
                       VALUES ('palheta', %s, %s, %s, %s, %s, %s)
                       ON CONFLICT (entidade, chave, tipo) DO UPDATE SET ultimo_processamento_id = EXCLUDED.ultimo_processamento_id""",
                    (f"{p['codigo']}/{p['ano']}/{p['ciclo']}", p["tipo"], p["detalhe"], linha_id, processamento_id, processamento_id))


def contar(cur) -> dict:
    tabelas = ("ref.microarea", "org.pessoa", "org.pessoa_alias", "vig.armadilha", "vig.armadilha_codigo", "vig.local", "vig.local_versao",
               "vig.armadilha_instalacao", "vig.armadilha_responsavel", "vig.palheta", "vig.visita", "vig.leitura", "stg.gevacz_linha", "stg.pendencia")
    return {t: cur.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in tabelas}


def gravar(conexao, plano: Plano, processamento_id: int, com_procedencia: bool = True) -> dict:
    """Grava o plano na transação recebida. Quem chama decide entre confirmar e desfazer."""
    with conexao.cursor() as cur:
        for tabela in ("t_pessoa", "t_alias", "t_armadilha", "t_palheta", "t_visita", "t_leitura", "t_linha"):
            cur.execute(f"DROP TABLE IF EXISTS {tabela}")
        pessoas = _gravar_pessoas(cur, plano)
        armadilhas = _gravar_cadastro(cur, plano)
        ciclos = {(a, n): (i, inst) for i, a, n, inst in cur.execute(
            "SELECT id, ano, numero, instalacao_prevista FROM vig.ciclo WHERE municipio_ibge=%s", (RECIFE,)).fetchall()}
        _gravar_responsaveis(cur, plano, armadilhas, pessoas, {k: v[1] for k, v in ciclos.items()})
        palhetas = _gravar_palhetas(cur, plano, armadilhas, ciclos, pessoas)
        if com_procedencia:
            _gravar_procedencia(cur, plano, processamento_id, palhetas, armadilhas)
        n_leituras = sum(r.status.n_ovos is not None for r in plano.registros)
        totais = contar(cur)
        esperado = {"vig.armadilha": len(plano.cadastro), "vig.palheta": len(plano.registros), "vig.visita": len(plano.registros),
                    "vig.leitura": n_leituras, "vig.local": len(plano.posicoes)}
        erros = {k: (totais[k], v) for k, v in esperado.items() if totais[k] < v}
        if erros:
            raise ValueError(f"Totais abaixo do esperado: {erros}")
        return totais


def ler_decisoes(conexao) -> list[Decisao]:
    return [Decisao(e, c, f, v) for e, c, f, v in conexao.execute(
        "SELECT entidade, chave, campo, valor FROM stg.decisao_manual WHERE revogada_em IS NULL ORDER BY id").fetchall()]


def assinatura(catalogo, decisoes: list[Decisao]) -> str:
    """Mesmos arquivos, regras e decisões produzem a mesma assinatura."""
    conteudo = {"arquivos": sorted((c, o) for c, o, _, _ in catalogo), "regras": VERSAO_REGRAS,
                "decisoes": sorted((d.entidade, d.chave, d.campo, json.dumps(d.valor, sort_keys=True)) for d in decisoes)}
    return hashlib.sha256(json.dumps(conteudo, ensure_ascii=False).encode()).hexdigest()


def executar(modo: str = "simulacao", autorizacao: str | None = None) -> dict:
    """Em simulação grava e desfaz tudo. Em carga, confirma somente com autorização e plano aprovado."""
    if modo not in ("simulacao", "carga"):
        raise ValueError("Modo deve ser simulacao ou carga")
    if modo == "carga" and autorizacao != AUTORIZACAO_CARGA:
        raise PermissionError("A carga real exige autorização explícita")
    carregar_ciclos()
    fonte = Fonte()
    referencias = {(c.ano, c.numero): c.coleta for c in ler_calendario()}
    with conectar() as c:
        decisoes = ler_decisoes(c)
        assinatura_atual = assinatura(fonte.catalogo, decisoes)
        ja_carregado = c.execute("""SELECT id FROM vig.processamento WHERE fluxo='gevacz-etl' AND modo='carga' AND status='sucesso'
                                    AND insumos->>'assinatura' = %s ORDER BY id DESC LIMIT 1""", (assinatura_atual,)).fetchone()
    if modo == "carga" and ja_carregado:
        return {"status": "sem_mudancas", "processamento_anterior": ja_carregado[0]}
    plano = montar_plano(fonte.planilhas_largas(), fonte.planilha_longa(), fonte.georreferenciamento(), fonte.shapefiles_ovitrampas(),
                         _bairros_oficiais(), _distritos_oficiais(), referencias, decisoes)
    if not plano.relatorio["apto_para_carga"]:
        falhas = [k for k, v in plano.relatorio["verificacoes"].items() if not v["ok"]]
        raise ValueError(f"Plano reprovado nas verificações: {falhas}")
    with processamento("gevacz-etl", modo, insumos={"assinatura": assinatura_atual, "decisoes": len(decisoes)}) as p:
        conexao = conectar()
        try:
            antes = contar(conexao.cursor())
            depois = gravar(conexao, plano, p.id)
            if modo == "simulacao":
                repetido = gravar(conexao, plano, p.id, com_procedencia=False)
                if repetido != depois:
                    raise ValueError("A segunda gravação alterou os totais")
                conexao.rollback()
                final = contar(conexao.cursor())
                conexao.rollback()
                if final != antes:
                    raise ValueError("O ensaio deixou dados nas tabelas")
            else:
                conexao.commit()
        except Exception:
            conexao.rollback()
            raise
        finally:
            conexao.close()
        p.totais.update({"tabelas": depois, "pendencias_novas": len(plano.pendencias), "destinos": plano.relatorio["destinos"]})
    return {"status": "ensaio_desfeito" if modo == "simulacao" else "carregado", "processamento": p.id, "tabelas": depois,
            "gravado_nas_tabelas": modo == "carga", "destinos": plano.relatorio["destinos"], "pendencias": len(plano.pendencias)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--modo", choices=("simulacao", "carga"), default="simulacao")
    parser.add_argument("--autorizacao")
    args = parser.parse_args()
    print(json.dumps(executar(args.modo, args.autorizacao), ensure_ascii=False, indent=2, default=str))
