import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { pessoaAtualId } from "./acesso";
import { agoraBR, enviar, mascaraData, momentoISO, novoId, type NovoEvento, type PessoaOperacao } from "./operacaoApi";
import type { PalhetaFase } from "./PainelCiclo";
import Dica from "./Dica";

export type PalhetaFicha = PalhetaFase & { agente_rota_id?: number | null; ordem: number; quarteirao: string | null; ciclo_origem?: number; ano_origem?: number };
type Valor = { data?: string; opcao: string; end: string };

const NORMAL: [string, string][] = [["visitado", "Visitado"], ["fechado", "Fechado"], ["recusado", "Recusado"], ["ovt_seca", "OVT seca"], ["ovt_extraviada", "OVT extraviada"], ["palheta_extraviada", "Palheta extraviada"]];
const RECUPERACAO: [string, string][] = [["substituir", "Substituída, sem contagem"], ["contar", "Enviar para contagem"]];
const eRecuperacao = (o: string) => o === "contar" || o === "substituir";
const quando = (d: string) => { const a = agoraBR(); return momentoISO(d, d === a.data ? a.hora : "12:00"); };

/** Digitação da ficha em papel. Usa a regra do app de campo para reconhecer a recuperação. */
export default function DigitarFichas({ lista, pendentes, pessoas, ciclo, onMudou, setErro }: { lista: PalhetaFicha[]; pendentes: PalhetaFicha[]; pessoas: PessoaOperacao[]; ciclo: { numero: number; ano: number }; onMudou: () => void; setErro: (s: string) => void }) {
  const hoje = agoraBR().data;
  const [bairro, setBairro] = useState(""), [linhas, setLinhas] = useState<Record<number, Valor>>({}), [agenteId, setAgenteId] = useState(""), [supervisorId, setSupervisorId] = useState(""), [dataVisita, setDataVisita] = useState(hoje);
  const [msg, setMsg] = useState(""), [salvando, setSalvando] = useState(false), [busca, setBusca] = useState(""), [avisoBusca, setAvisoBusca] = useState(""), [destaque, setDestaque] = useState<number | null>(null);
  const ids = useRef(new Map<string, string>());
  const agentes = pessoas.filter((p) => p.perfil === "agente"), agente = agentes.find((p) => String(p.id) === agenteId), supervisores = pessoas.filter((p) => p.perfil === "supervisor"), supervisor = supervisores.find((p) => String(p.id) === supervisorId);
  useEffect(() => { const eu = pessoas.find((p) => p.perfil === "agente" && p.id === pessoaAtualId()); if (eu) setAgenteId((v) => v || String(eu.id)); }, [pessoas]);
  const anteriores = useMemo(() => new Map(pendentes.map((p) => [p.codigo, p])), [pendentes]);
  const bairros = useMemo(() => [...new Map(lista.map((p) => [p.bairro, p.ds])).entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR", { numeric: true }) || a[0].localeCompare(b[0], "pt-BR")), [lista]);
  const ficha = useMemo(() => lista.filter((p) => p.bairro === bairro).sort((a, b) => a.ordem - b.ordem), [lista, bairro]);
  const recuperavel = (p: PalhetaFicha) => anteriores.has(p.codigo) || ["fechado", "recusado", "recuperada"].includes(p.situacao ?? "");
  const inicial = (p: PalhetaFicha) => (p.situacao === "recuperada" ? (p.fase === "substituida" ? "substituir" : "contar") : NORMAL.some(([k]) => k === p.situacao) ? p.situacao! : "");
  const valor = (p: PalhetaFicha): Valor => linhas[p.id] ?? { opcao: inicial(p), end: "" };
  const mudar = (p: PalhetaFicha, m: Partial<Valor>) => { setMsg(""); setLinhas((l) => ({ ...l, [p.id]: { ...(l[p.id] ?? { opcao: inicial(p), end: "" }), ...m } })); };
  const alterada = (p: PalhetaFicha) => { const v = valor(p); return !!v.opcao && (v.opcao !== inicial(p) || v.end.trim() !== ""); };
  const sujas = ficha.filter(alterada), preenchidas = ficha.filter((p) => valor(p).opcao).length, aRecuperar = ficha.filter((p) => anteriores.has(p.codigo)).length;
  const trocar = (f: () => void) => { if (!sujas.length || confirm("Há linhas não salvas nesta ficha. Descartar?")) { setLinhas({}); setMsg(""); setErro(""); f(); } };
  const enter = (e: KeyboardEvent, col: string, i: number) => { if (e.key === "Enter") { e.preventDefault(); (document.getElementById(`dg-${col}-${i + 1}`) as HTMLElement | null)?.focus(); } };
  const idDe = (p: PalhetaFicha, parte: string) => { const k = `${p.id}:${parte}`; if (!ids.current.has(k)) ids.current.set(k, novoId()); return ids.current.get(k)!; };

  useEffect(() => {
    if (destaque === null) return;
    const l = document.getElementById(`dg-linha-${destaque}`);
    if (!l) return;
    l.scrollIntoView({ block: "center" });
    l.querySelector<HTMLSelectElement>("select")?.focus();
  }, [destaque, bairro]);

  // Sugere o agente com mais OVTs do bairro na rota.
  const agenteDaRota = (b: string) => { const n = new Map<number, number>(); for (const p of lista) if (p.bairro === b && p.agente_rota_id) n.set(p.agente_rota_id, (n.get(p.agente_rota_id) ?? 0) + 1); const m = [...n.entries()].sort((x, y) => y[1] - x[1])[0]?.[0]; return agentes.some((a) => a.id === m) ? m : undefined; };
  // Outra ficha pode ser de outro agente, então a autoria não é herdada.
  const novaFicha = (b: string) => { setBairro(b); setAgenteId(String(agentes.find((p) => p.id === pessoaAtualId())?.id ?? agenteDaRota(b) ?? "")); setSupervisorId(""); };

  const irPara = (texto: string) => {
    const q = texto.trim().toUpperCase();
    setAvisoBusca("");
    if (!q) return;
    const achadas = lista.filter((p) => p.codigo.toUpperCase().includes(q)), p = lista.find((x) => x.codigo.toUpperCase() === q) ?? (achadas.length === 1 ? achadas[0] : undefined);
    if (!p) { setAvisoBusca(achadas.length ? `${achadas.length} OVTs encontradas. Digite mais do código.` : "OVT não encontrada neste ciclo."); return; }
    if (p.bairro === bairro) setDestaque(p.id);
    else trocar(() => { novaFicha(p.bairro); setDestaque(p.id); });
  };

  const salvar = async (e: Event) => {
    e.preventDefault(); setErro(""); setMsg("");
    if (!agente) { setErro("Selecione o agente da ficha."); return; }
    const lote: NovoEvento[] = [];
    for (const p of sujas) {
      const v = valor(p), data = v.data ?? dataVisita, ocorrido = quando(data), end = v.end.trim(), rec = eRecuperacao(v.opcao), alvo = rec ? anteriores.get(p.codigo) ?? p : p;
      if (!ocorrido) { setErro(`${p.codigo}: data inválida ou no futuro.`); return; }
      const dados = { situacao: rec ? "recuperada" : v.opcao, origem: "ficha_papel", agente_id: agente.id, agente: agente.nome, ...(agente.matricula ? { matricula: agente.matricula } : {}), ...(supervisor ? { supervisor_id: supervisor.id, supervisor: supervisor.nome, ...(supervisor.matricula ? { supervisor_matricula: supervisor.matricula } : {}) } : {}), ...(rec ? { contar: v.opcao === "contar" } : {}), ...(end ? { endereco_novo: end } : {}) };
      lote.push({ id: idDe(alvo, `${v.opcao}:${data}:${agente.id}:${supervisor?.id ?? ""}:${end}`), palheta_id: alvo.id, tipo: "visita", ocorrido_em: ocorrido, dados });
    }
    if (!lote.length) return;
    setSalvando(true);
    try { await enviar(lote); ids.current.clear(); setLinhas({}); setMsg(`${lote.length} ${lote.length === 1 ? "linha salva" : "linhas salvas"}.`); }
    catch (x) { setErro(`${(x as Error).message} As linhas enviadas ficaram salvas. Pode salvar de novo sem duplicar.`); }
    finally { setSalvando(false); onMudou(); }
  };

  return <form class="cartao dg" onSubmit={salvar}>
    <div class="op-cab"><div><h2>{bairro ? `Ficha de ${bairro}: ${preenchidas} de ${ficha.length} preenchidas` : `Escolha a ficha do ciclo ${ciclo.numero} de ${ciclo.ano}`}</h2><small>{aRecuperar ? `${aRecuperar} ${aRecuperar === 1 ? "OVT tem palheta" : "OVTs têm palheta"} do ciclo anterior a recuperar. ` : ""}Enter desce na coluna. A contagem de ovos é feita no Laboratório</small></div>
      <div class="dg-salvar"><span role="status">{msg}</span><button type="submit" class="primario" disabled={!sujas.length || salvando}>{salvando ? "Salvando…" : `Salvar ficha${sujas.length ? ` (${sujas.length})` : ""}`}</button></div></div>
    <div class="op-campos">
      <label>Buscar OVT<input class="dg-busca" list="dg-codigos" placeholder="Código" autoComplete="off" value={busca} onInput={(e) => { const t = (e.target as HTMLInputElement).value; setBusca(t); setAvisoBusca(""); if (lista.some((p) => p.codigo.toUpperCase() === t.trim().toUpperCase())) irPara(t); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); irPara(busca); } }} /><datalist id="dg-codigos">{lista.map((p) => <option key={p.id} value={p.codigo} />)}</datalist></label>
      <label>Bairro<select value={bairro} onChange={(e) => { const c = e.target as HTMLSelectElement, v = c.value; c.value = bairro; trocar(() => { novaFicha(v); setDestaque(null); }); }}><option value="">Escolher</option>{bairros.map(([b, d]) => <option key={b} value={b}>{d} · {b}</option>)}</select></label>
    </div>
    {avisoBusca && <p class="dg-aviso" role="status">{avisoBusca}</p>}
    {!bairros.length ? <p class="vazio">Nenhuma palheta neste ciclo.</p> : !bairro ? <p class="vazio">Escolha o bairro ou busque uma OVT pelo código.</p> :
    <>
    <fieldset class="op-campos dg-ficha"><legend>Dados da ficha de {bairro}</legend>
      <label>Agente<select required value={agenteId} onChange={(e) => setAgenteId((e.target as HTMLSelectElement).value)}><option value="">Selecionar</option>{agentes.map((a) => <option key={a.id} value={a.id}>{a.nome}{a.matricula ? ` · ${a.matricula}` : ""}</option>)}</select></label>
      <label>Supervisor (opcional)<select value={supervisorId} onChange={(e) => setSupervisorId((e.target as HTMLSelectElement).value)}><option value="">Não informado</option>{supervisores.map((a) => <option key={a.id} value={a.id}>{a.nome}{a.matricula ? ` · ${a.matricula}` : ""}</option>)}</select></label>
      <label>Data da visita<input class="dg-data" inputMode="numeric" maxLength={10} placeholder="dd/mm/aaaa" value={dataVisita} onInput={(e) => setDataVisita(mascaraData((e.target as HTMLInputElement).value))} /></label>
    </fieldset>
    <div class="rolavel op-edls" tabIndex={0} role="region" aria-label={`Ficha de ${bairro}`}><table><caption class="sr-only">Linhas da ficha de {bairro}</caption><thead><tr><th scope="col" class="n">Nº</th><th scope="col">Armadilha</th><th scope="col">Local</th><th scope="col">Ficha</th><th scope="col">Data</th><th scope="col">Situação<Dica termo="situacao_ficha" /></th><th scope="col">Novo endereço</th></tr></thead>
      <tbody>{ficha.map((p, i) => { const v = valor(p), ant = anteriores.get(p.codigo), rec = recuperavel(p), diverge = !eRecuperacao(v.opcao) && !!p.situacao && p.situacao !== "recuperada" && !!v.opcao && v.opcao !== p.situacao; return <tr key={p.id} id={`dg-linha-${p.id}`} class={`${alterada(p) ? "dg-suja " : ""}${destaque === p.id ? "dg-achada" : ""}`}>
        <td class="n">{p.ordem}</td><th scope="row">{p.codigo}</th>
        <td><small>{p.logradouro ?? "—"}{p.quarteirao ? ` · QT ${p.quarteirao}` : ""}</small></td>
        <td>{ant ? <span class="dg-selo rec">Recuperar ciclo {ant.ciclo_origem}</span> : rec ? <span class="dg-selo rec">Pode recuperar</span> : <span class="dg-selo">Normal</span>}</td>
        <td><input id={`dg-data-${i}`} class="dg-data" aria-label={`Data de ${p.codigo}`} inputMode="numeric" maxLength={10} value={v.data ?? dataVisita} onInput={(e) => mudar(p, { data: mascaraData((e.target as HTMLInputElement).value) })} onKeyDown={(e) => enter(e, "data", i)} /></td>
        <td><select id={`dg-sit-${i}`} class="dg-situacao" aria-label={`Situação de ${p.codigo}`} value={v.opcao} onChange={(e) => mudar(p, { opcao: (e.target as HTMLSelectElement).value })} onKeyDown={(e) => enter(e, "sit", i)}><option value="">Selecionar</option>{rec ? <><optgroup label={ant ? `Recuperação do ciclo ${ant.ciclo_origem}` : "Recuperação"}>{RECUPERACAO.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</optgroup><optgroup label="Não é recuperação">{NORMAL.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</optgroup></> : NORMAL.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>{diverge && <small class="op-atipico">Difere do registro: vai para Pendências</small>}{p.conflito && <small class="op-atipico">Em conflito</small>}</td>
        <td><input id={`dg-end-${i}`} aria-label={`Novo endereço de ${p.codigo}`} maxLength={120} value={v.end} onInput={(e) => mudar(p, { end: (e.target as HTMLInputElement).value })} onKeyDown={(e) => enter(e, "end", i)} /></td>
      </tr>; })}</tbody></table></div>
    </>}
  </form>;
}
