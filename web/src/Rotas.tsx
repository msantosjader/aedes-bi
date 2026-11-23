import { useEffect, useMemo, useState } from "preact/hooks";
import { pode } from "./acesso";
import { api, enviar, num } from "./api";
import Dica from "./Dica";

type Ovt = { id: number; codigo: string; ds: string; bairro: string; ordem: number; quarteirao: string | null; logradouro: string | null; numero: string | null; agente_id: number | null; agente_fixo: number | null; substituto_id: number | null };
type Agente = { id: number; nome: string; matricula: string | null };
type Dados = { ciclo: { id: number; numero: number; ano: number } | null; agentes: Agente[]; distritos_editaveis: string[]; limitado: boolean; ovts: Ovt[] };

/** Atribui OVTs aos agentes por distrito, bairro ou armadilha. */
export default function Rotas() {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(""), [msg, setMsg] = useState(""), [modo, setModo] = useState<"fixa" | "ciclo">("fixa"), [busca, setBusca] = useState(""), [agenteFiltro, setAgenteFiltro] = useState("");
  const [abertos, setAbertos] = useState<Set<string>>(new Set()), [marcadas, setMarcadas] = useState<Set<number>>(new Set()), [lote, setLote] = useState(""), [salvando, setSalvando] = useState(false);
  const carregar = () => api<Dados>("/api/v1/demo/rotas").then((x) => { setD(x); setErro(""); }).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);
  const valorDe = (o: Ovt) => (modo === "ciclo" ? o.agente_id : o.agente_fixo);
  const visiveis = useMemo(() => { const q = busca.trim().toUpperCase(); return (d?.ovts ?? []).filter((o) => (!q || o.codigo.toUpperCase().includes(q) || o.bairro.toUpperCase().includes(q)) && (agenteFiltro === "" || (agenteFiltro === "sem" ? !valorDe(o) : valorDe(o) === Number(agenteFiltro)))); }, [d, busca, agenteFiltro, modo]);
  const arvore = useMemo(() => { const m = new Map<string, Map<string, Ovt[]>>(); for (const o of visiveis) { if (!m.has(o.ds)) m.set(o.ds, new Map()); const b = m.get(o.ds)!; b.set(o.bairro, [...(b.get(o.bairro) ?? []), o]); } return [...m.entries()]; }, [visiveis]);
  if (!d) return <section class="cartao">{erro ? <p class="alerta" role="alert">{erro}</p> : <p class="vazio" role="status">Carregando as rotas…</p>}</section>;
  const podeEditar = pode("rotas"), editavelDs = (ds: string) => podeEditar && (!d.limitado || d.distritos_editaveis.includes(ds));
  const nome = (id: number | null) => d.agentes.find((a) => a.id === id)?.nome ?? "Agente inativo";
  const semAgente = d.ovts.filter((o) => !valorDe(o)).length;
  const carga = d.agentes.map((a) => ({ ...a, n: d.ovts.filter((o) => valorDe(o) === a.id).length })).sort((x, y) => y.n - x.n);
  const filtrarAgente = (v: string) => { setAgenteFiltro(v); setMarcadas(new Set()); };
  const alternar = (k: string) => setAbertos((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const marcar = (l: Ovt[], v: boolean) => setMarcadas((s) => { const n = new Set(s); l.forEach((o) => (v ? n.add(o.id) : n.delete(o.id))); return n; });
  const aplicar = async (l: Ovt[], valor: string) => {
    if (!l.length || salvando) return;
    const agente = valor === "" ? null : Number(valor), trocam = l.filter((o) => valorDe(o) && valorDe(o) !== agente).length;
    if (l.length > 1 && trocam && !confirm(`${num(trocam, 0)} de ${num(l.length, 0)} OVTs já têm outro agente. Alterar?`)) return;
    setSalvando(true); setErro(""); setMsg("");
    try { await enviar("/api/v1/demo/rotas", "PUT", { armadilhas: l.map((o) => o.id), agente_id: agente, substituicao: modo === "ciclo" }); setMsg(`${num(l.length, 0)} ${l.length === 1 ? "OVT atualizada" : "OVTs atualizadas"}.`); setMarcadas(new Set()); setLote(""); await carregar(); }
    catch (x) { setErro((x as Error).message); } finally { setSalvando(false); }
  };
  const Seletor = ({ l, rotulo, ativo }: { l: Ovt[]; rotulo: string; ativo: boolean }) => {
    const ids = new Set(l.map(valorDe)), varios = ids.size > 1, v = varios ? "varios" : String([...ids][0] ?? "");
    return <select aria-label={`Agente de ${rotulo}`} disabled={!ativo || salvando} value={v} onChange={(e) => { const c = e.target as HTMLSelectElement, n = c.value; c.value = v; if (n !== "varios") aplicar(l, n); }}>{varios && <option value="varios" disabled>Vários: {ids.size} {ids.has(null) ? "situações" : "agentes"}</option>}<option value="">{modo === "ciclo" ? "Sem agente" : "Sem agente"}</option>{d.agentes.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}</select>;
  };
  const marcadasL = d.ovts.filter((o) => marcadas.has(o.id));
  return <>
    <section class="cartao rt-topo">
      <div class="op-cab"><div><h2>{num(d.ovts.length, 0)} OVTs · {semAgente ? `${num(semAgente, 0)} sem agente` : "todas com agente"}</h2><small>{modo === "fixa" ? "A rota fixa vale até ser alterada." : d.ciclo ? `A substituição vale só no ciclo ${d.ciclo.numero} de ${d.ciclo.ano}.` : "Abra um ciclo para registrar substituições."}{d.limitado ? ` Você altera só ${d.distritos_editaveis.join(", ") || "seu distrito"}.` : ""}</small></div>
        <div class="rt-modos"><Dica termo="rota" /><div class="janelas pequena" role="group" aria-label="Tipo de atribuição"><button type="button" class={modo === "fixa" ? "ativo" : ""} aria-pressed={modo === "fixa"} onClick={() => { setModo("fixa"); setMarcadas(new Set()); }}>Rota fixa</button><button type="button" class={modo === "ciclo" ? "ativo" : ""} aria-pressed={modo === "ciclo"} disabled={!d.ciclo} onClick={() => { setModo("ciclo"); setMarcadas(new Set()); }}>Substituição neste ciclo</button></div></div></div>
      <ul class="rt-carga" aria-label="Filtrar pela carga de cada agente">{carga.map((a) => <li key={a.id}><button type="button" class={agenteFiltro === String(a.id) ? "ativo" : ""} aria-pressed={agenteFiltro === String(a.id)} onClick={() => filtrarAgente(agenteFiltro === String(a.id) ? "" : String(a.id))}><b>{a.nome}</b><span>{num(a.n, 0)} OVTs</span></button></li>)}<li><button type="button" class={agenteFiltro === "sem" ? "ativo" : ""} aria-pressed={agenteFiltro === "sem"} onClick={() => filtrarAgente(agenteFiltro === "sem" ? "" : "sem")}><b>Sem agente</b><span>{num(semAgente, 0)} OVTs</span></button></li></ul>
      <div class="op-campos"><label>Buscar OVT ou bairro<input class="rt-busca" autoComplete="off" placeholder="Código ou bairro" value={busca} onInput={(e) => setBusca((e.target as HTMLInputElement).value)} /></label><label>Agente<select class="rt-filtro" value={agenteFiltro} onChange={(e) => filtrarAgente((e.target as HTMLSelectElement).value)}><option value="">Todos</option><option value="sem">Sem agente ({num(semAgente, 0)})</option>{carga.map((a) => <option key={a.id} value={a.id}>{a.nome} ({num(a.n, 0)})</option>)}</select></label>
        {podeEditar && marcadasL.length > 0 && <div class="rt-lote"><b>{num(marcadasL.length, 0)} marcadas</b><select aria-label="Agente das OVTs marcadas" value={lote} onChange={(e) => setLote((e.target as HTMLSelectElement).value)}><option value="">Sem agente</option>{d.agentes.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}</select><button type="button" class="primario" disabled={salvando} onClick={() => aplicar(marcadasL, lote)}>Atribuir</button><button type="button" onClick={() => setMarcadas(new Set())}>Limpar</button></div>}
        <span class="rt-msg" role="status">{msg}</span></div>
      {erro && <p class="alerta" role="alert">{erro}</p>}
    </section>
    <section class="cartao rt-lista" aria-label="Rotas por território">
      {!arvore.length ? <p class="vazio">Nenhuma OVT com esses filtros.</p> : arvore.map(([ds, bairros]) => { const doDs = [...bairros.values()].flat(), kd = `d:${ds}`, ed = editavelDs(ds), abertoDs = abertos.has(kd) || !!busca.trim() || !!agenteFiltro; return <div class="rt-ds" key={ds}>
        <div class="rt-linha rt-n1"><button type="button" class="rt-abrir" aria-expanded={abertoDs} onClick={() => alternar(kd)}><i aria-hidden="true">{abertoDs ? "▾" : "▸"}</i><b>{ds}</b><small>{num(doDs.length, 0)} OVTs · {bairros.size} {bairros.size === 1 ? "bairro" : "bairros"}</small></button><Seletor l={doDs} rotulo={ds} ativo={ed} /></div>
        {abertoDs && [...bairros.entries()].map(([b, l]) => { const kb = `b:${b}`, abertoB = abertos.has(kb); return <div key={b}>
          <div class="rt-linha rt-n2">{ed && <input type="checkbox" aria-label={`Marcar OVTs de ${b}`} checked={l.every((o) => marcadas.has(o.id))} onChange={(e) => marcar(l, (e.target as HTMLInputElement).checked)} />}<button type="button" class="rt-abrir" aria-expanded={abertoB} onClick={() => alternar(kb)}><i aria-hidden="true">{abertoB ? "▾" : "▸"}</i><span>{b}</span><small>{num(l.length, 0)} OVTs</small></button><Seletor l={l} rotulo={b} ativo={ed} /></div>
          {abertoB && l.map((o) => <div class="rt-linha rt-n3" key={o.id}>{ed && <input type="checkbox" aria-label={`Marcar ${o.codigo}`} checked={marcadas.has(o.id)} onChange={(e) => marcar([o], (e.target as HTMLInputElement).checked)} />}<span class="rt-ovt"><b>{o.codigo}</b><small>{o.logradouro ?? "—"}{o.numero ? `, ${o.numero}` : ""}{o.quarteirao ? ` · QT ${o.quarteirao}` : ""}</small>{o.substituto_id && <small class="rt-sub">Substituto neste ciclo: {nome(o.substituto_id)}{o.agente_fixo ? ` · Fixo: ${nome(o.agente_fixo)}` : ""}</small>}</span><Seletor l={[o]} rotulo={o.codigo} ativo={ed} /></div>)}
        </div>; })}
      </div>; })}
    </section>
  </>;
}
