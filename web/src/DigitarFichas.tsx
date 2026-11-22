import { useMemo, useRef, useState } from "preact/hooks";
import { pode } from "./acesso";
import { agoraBR, enviar, mascaraData, momentoISO, novoId, type NovoEvento } from "./operacaoApi";
import type { PalhetaFase } from "./PainelCiclo";

export type PalhetaFicha = PalhetaFase & { ordem: number; quarteirao: string | null; ciclo_origem?: number; ano_origem?: number };
type Valor = { data?: string; letra: string; ovos: string; end: string };
type TipoFicha = "ovt" | "recuperacao";

const OVT: Record<string, [string, string]> = { V: ["visitado", "Visitado"], F: ["fechado", "Fechado"], R: ["recusado", "Recusado"], S: ["ovt_seca", "OVT seca"], E: ["ovt_extraviada", "OVT extraviada"], P: ["palheta_extraviada", "Palheta extraviada"] };
const REC: Record<string, [string, string]> = { C: ["recuperada", "Recuperada, para contagem"], T: ["recuperada", "Substituída, sem contagem"] };
const ordemData = (s: string) => s.split("/").reverse().join("-");
const quando = (d: string) => { const a = agoraBR(); return momentoISO(d, d === a.data ? a.hora : "12:00"); };

/** Digitação da ficha em papel, na mesma ordem da ficha impressa. */
export default function DigitarFichas({ lista, pendentes, ciclo, onMudou, setErro }: { lista: PalhetaFicha[]; pendentes: PalhetaFicha[]; ciclo: { numero: number; ano: number }; onMudou: () => void; setErro: (s: string) => void }) {
  const hoje = agoraBR().data, comOvos = pode("digitar_ovos");
  const [tipo, setTipo] = useState<TipoFicha>("ovt"), [bairro, setBairro] = useState(""), [linhas, setLinhas] = useState<Record<number, Valor>>({});
  const [agente, setAgente] = useState(""), [matricula, setMatricula] = useState(""), [dataVisita, setDataVisita] = useState(hoje), [tecnico, setTecnico] = useState(""), [dataLeitura, setDataLeitura] = useState(hoje);
  const [msg, setMsg] = useState(""), [salvando, setSalvando] = useState(false);
  const ids = useRef(new Map<string, string>());
  const base = tipo === "ovt" ? lista : pendentes, opcoes = tipo === "ovt" ? OVT : REC;
  const bairros = useMemo(() => [...new Map(base.map((p) => [p.bairro, p.ds])).entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR", { numeric: true }) || a[0].localeCompare(b[0], "pt-BR")), [base]);
  const ficha = useMemo(() => base.filter((p) => p.bairro === bairro).sort((a, b) => a.ordem - b.ordem), [base, bairro]);
  const letraDe = (p: PalhetaFicha) => (tipo === "ovt" ? Object.keys(OVT).find((k) => OVT[k][0] === p.situacao) ?? "" : "");
  const valor = (p: PalhetaFicha): Valor => linhas[p.id] ?? { letra: letraDe(p), ovos: "", end: "" };
  const mudar = (id: number, p: PalhetaFicha, m: Partial<Valor>) => { setMsg(""); setLinhas((l) => ({ ...l, [id]: { ...(l[id] ?? { letra: letraDe(p), ovos: "", end: "" }), ...m } })); };
  const alterada = (p: PalhetaFicha) => { const v = valor(p); return !!v.letra && (v.letra !== letraDe(p) || (v.ovos !== "" && p.ovos === null) || v.end.trim() !== ""); };
  const aceitaOvos = (v: Valor) => (tipo === "ovt" ? !v.letra || v.letra === "V" : v.letra === "C");
  const sujas = ficha.filter(alterada), preenchidas = ficha.filter((p) => valor(p).letra).length;
  const trocar = (f: () => void) => { if (!sujas.length || confirm("Há linhas não salvas nesta ficha. Descartar?")) { setLinhas({}); setMsg(""); setErro(""); f(); } };
  const foco = (col: string, i: number) => (document.getElementById(`dg-${col}-${i}`) as HTMLInputElement | null)?.focus();
  const enter = (e: KeyboardEvent, col: string, i: number) => { if (e.key === "Enter") { e.preventDefault(); foco(col, i + 1); } };
  const idDe = (p: PalhetaFicha, parte: string) => { const k = `${p.id}:${parte}`; if (!ids.current.has(k)) ids.current.set(k, novoId()); return ids.current.get(k)!; };

  function eventos(p: PalhetaFicha): NovoEvento[] | string {
    const v = valor(p), data = v.data ?? dataVisita, visita = quando(data);
    if (!visita) return "data da visita inválida ou no futuro";
    if (v.ovos !== "" && !/^\d+$/.test(v.ovos)) return "número de ovos inválido";
    const rec = tipo === "recuperacao", situacao = opcoes[v.letra][0], end = v.end.trim(), saida: NovoEvento[] = [];
    const papel = { origem: "ficha_papel", ...(agente.trim() ? { agente: agente.trim() } : {}), ...(matricula.trim() ? { matricula: matricula.trim() } : {}) };
    if (rec || situacao !== p.situacao || end) {
      const dados = { situacao, ...papel, ...(rec ? { contar: v.letra === "C" } : {}), ...(end ? { endereco_novo: end } : {}) };
      saida.push({ id: idDe(p, `visita:${v.letra}:${data}:${end}`), palheta_id: p.id, tipo: "visita", ocorrido_em: visita, dados });
    }
    if (comOvos && p.ovos === null && v.ovos !== "" && aceitaOvos(v)) {
      const leitura = quando(dataLeitura);
      if (!tecnico.trim()) return "informe o laboratorista";
      if (!leitura) return "data da leitura inválida ou no futuro";
      if (ordemData(dataLeitura) < ordemData(data)) return "a leitura não pode ser anterior à visita";
      if (!p.apoio_em) saida.push({ id: idDe(p, "apoio"), palheta_id: p.id, tipo: "etapa", ocorrido_em: leitura, dados: { etapa: "apoio", origem: "ficha_papel" } });
      if (!p.laboratorio_em) saida.push({ id: idDe(p, "laboratorio"), palheta_id: p.id, tipo: "etapa", ocorrido_em: leitura, dados: { etapa: "laboratorio", origem: "ficha_papel" } });
      saida.push({ id: idDe(p, `leitura:${v.ovos}`), palheta_id: p.id, tipo: "leitura", ocorrido_em: leitura, dados: { ovos: Number(v.ovos), tecnico: tecnico.trim(), contagem: p.contagens + 1, origem: "ficha_papel" } });
    }
    return saida;
  }

  const salvar = async (e: Event) => {
    e.preventDefault(); setErro(""); setMsg("");
    const lote: NovoEvento[] = [];
    for (const p of sujas) {
      const r = eventos(p);
      if (typeof r === "string") { setErro(`${p.codigo}: ${r}.`); return; }
      lote.push(...r);
    }
    if (!lote.length) return;
    setSalvando(true);
    try { await enviar(lote); ids.current.clear(); setLinhas({}); setMsg(`${sujas.length} ${sujas.length === 1 ? "linha salva" : "linhas salvas"}.`); }
    catch (x) { setErro(`${(x as Error).message} As linhas enviadas ficaram salvas. Pode salvar de novo sem duplicar.`); }
    finally { setSalvando(false); onMudou(); }
  };

  return <form class="cartao dg" onSubmit={salvar}>
    <div class="op-cab"><div><h2>{bairro ? `Ficha de ${bairro}: ${preenchidas} de ${ficha.length} preenchidas` : `Escolha a ficha do ciclo ${ciclo.numero} de ${ciclo.ano}`}</h2><small>Enter desce na coluna. Na situação, digite a letra: {Object.entries(opcoes).map(([k, o]) => `${k} ${o[1]}`).join(" · ")}</small></div>
      <div class="dg-salvar"><span role="status">{msg}</span><button type="submit" class="primario" disabled={!sujas.length || salvando}>{salvando ? "Salvando…" : `Salvar ficha${sujas.length ? ` (${sujas.length})` : ""}`}</button></div></div>
    <div class="op-campos">
      <label>Ficha<select value={tipo} onChange={(e) => { const v = (e.target as HTMLSelectElement).value as TipoFicha; const a = tipo; (e.target as HTMLSelectElement).value = a; trocar(() => { setTipo(v); setBairro(""); }); }}><option value="ovt">Ficha OVT</option><option value="recuperacao">Ficha de Recuperação</option></select></label>
      <label>Bairro<select value={bairro} onChange={(e) => { const v = (e.target as HTMLSelectElement).value, a = bairro; (e.target as HTMLSelectElement).value = a; trocar(() => setBairro(v)); }}><option value="">Escolher</option>{bairros.map(([b, d]) => <option key={b} value={b}>{d} · {b}</option>)}</select></label>
      <label>Agente<input maxLength={120} value={agente} onInput={(e) => setAgente((e.target as HTMLInputElement).value)} /></label>
      <label>Matrícula<input class="dg-curto" maxLength={30} value={matricula} onInput={(e) => setMatricula((e.target as HTMLInputElement).value)} /></label>
      <label>{tipo === "ovt" ? "Data da visita" : "Data do recolhimento"}<input class="dg-data" inputMode="numeric" maxLength={10} placeholder="dd/mm/aaaa" value={dataVisita} onInput={(e) => setDataVisita(mascaraData((e.target as HTMLInputElement).value))} /></label>
      {comOvos && <label>Laboratorista<input maxLength={120} value={tecnico} onInput={(e) => setTecnico((e.target as HTMLInputElement).value)} /></label>}
      {comOvos && <label>Data da leitura<input class="dg-data" inputMode="numeric" maxLength={10} placeholder="dd/mm/aaaa" value={dataLeitura} onInput={(e) => setDataLeitura(mascaraData((e.target as HTMLInputElement).value))} /></label>}
    </div>
    {!bairros.length ? <p class="vazio">{tipo === "ovt" ? "Nenhuma palheta neste ciclo." : "Nenhuma palheta aguardando recuperação."}</p> : !bairro ? <p class="vazio">Escolha o bairro da ficha em papel.</p> :
    <div class="rolavel op-edls" tabIndex={0} role="region" aria-label={`Ficha de ${bairro}`}><table><caption class="sr-only">Linhas da ficha de {bairro}</caption><thead><tr><th scope="col" class="n">Nº</th><th scope="col">Armadilha</th><th scope="col">Local</th><th scope="col">Data</th><th scope="col">Situação</th>{comOvos && <th scope="col" class="n">Ovos</th>}<th scope="col">Novo endereço</th></tr></thead>
      <tbody>{ficha.map((p, i) => { const v = valor(p), diverge = tipo === "ovt" && !!p.situacao && !!v.letra && OVT[v.letra]?.[0] !== p.situacao; return <tr key={p.id} class={alterada(p) ? "dg-suja" : ""}>
        <td class="n">{p.ordem}</td><th scope="row">{p.codigo}{p.ciclo_origem ? <small> ciclo {p.ciclo_origem}/{p.ano_origem}</small> : null}</th>
        <td><small>{p.logradouro ?? "—"}{p.quarteirao ? ` · QT ${p.quarteirao}` : ""}</small></td>
        <td><input id={`dg-data-${i}`} class="dg-data" aria-label={`Data de ${p.codigo}`} inputMode="numeric" maxLength={10} value={v.data ?? dataVisita} onInput={(e) => mudar(p.id, p, { data: mascaraData((e.target as HTMLInputElement).value) })} onKeyDown={(e) => enter(e, "data", i)} /></td>
        <td><span class="dg-sit"><input id={`dg-sit-${i}`} aria-label={`Situação de ${p.codigo}: ${opcoes[v.letra]?.[1] ?? "não preenchida"}`} autoComplete="off" maxLength={2} value={v.letra} onInput={(e) => { const c = (e.target as HTMLInputElement).value.toUpperCase().slice(-1), l = opcoes[c] ? c : ""; (e.target as HTMLInputElement).value = l; mudar(p.id, p, { letra: l, ...(l && !aceitaOvos({ ...v, letra: l }) ? { ovos: "" } : {}) }); if (l) { if (comOvos && p.ovos === null && aceitaOvos({ ...v, letra: l })) foco("ovos", i); else foco("sit", i + 1); } }} onKeyDown={(e) => enter(e, "sit", i)} /><small>{opcoes[v.letra]?.[1] ?? ""}</small></span>{diverge && <small class="op-atipico">Difere do registro: vai para Pendências</small>}{p.conflito && <small class="op-atipico">Em conflito</small>}</td>
        {comOvos && <td class="n">{p.ovos !== null ? <b title="Para mudar, use Recontar no Laboratório">{p.ovos}</b> : <input id={`dg-ovos-${i}`} class="dg-ovos" aria-label={`Ovos de ${p.codigo}`} inputMode="numeric" maxLength={6} disabled={!aceitaOvos(v)} value={v.ovos} onInput={(e) => { const o = (e.target as HTMLInputElement).value.replace(/\D/g, ""); (e.target as HTMLInputElement).value = o; mudar(p.id, p, { ovos: o, ...(o && !v.letra && tipo === "ovt" ? { letra: "V" } : {}) }); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); foco("sit", i + 1); } }} />}</td>}
        <td><input id={`dg-end-${i}`} aria-label={`Novo endereço de ${p.codigo}`} maxLength={120} value={v.end} onInput={(e) => mudar(p.id, p, { end: (e.target as HTMLInputElement).value })} onKeyDown={(e) => enter(e, "end", i)} /></td>
      </tr>; })}</tbody></table></div>}
  </form>;
}
