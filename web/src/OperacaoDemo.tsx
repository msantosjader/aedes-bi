import { useEffect, useRef, useState } from "preact/hooks";
import { dataBR, num } from "./api";

type Ciclo = { id: number; ano: number; numero: number; instalacao: string; coleta: string; status: "historico" | "planejado" | "aberto" | "fechado" | "descartado"; versao: number; observacao: string | null; aberto_em: string | null; fechado_em: string | null; vig_ciclo_id: number | null; palhetas: number; visitadas: number; lidas: number; completas: number; conflitos: number; devolvidas: number; resultado: { examinadas: number; positivas: number; ovos: number; ipo: number | null; ido: number | null; idv: number | null } | null };
type Palheta = { id: number; codigo: string; ds: string; bairro: string; ordem: number; quarteirao: string | null; logradouro: string | null; numero: string | null; tipo_imovel: string | null; situacao: string | null; ovos: number | null; devolucao: string | null; conflito: boolean; completa: boolean; endereco_novo: string | null };
export type TelaOperacao = "ciclos" | "laboratorio" | "conferencia" | "pendencias" | "manutencao";

export const SITUACAO: Record<string, string> = { visitado: "Visitado", fechado: "Fechado", recusado: "Recusado", ovt_seca: "OVT seca", ovt_extraviada: "OVT extraviada", palheta_extraviada: "Palheta extraviada", recuperada: "Palheta recuperada" };
const id = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));

async function chamar<T>(url: string, corpo?: unknown): Promise<T> {
  const r = await fetch(`/api/v1/demo${url}`, corpo === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? "Não foi possível concluir.");
  return j;
}
const enviar = (eventos: { palheta_id: number; tipo: string; dados: Record<string, unknown> }[]) =>
  chamar<{ resultados: { status: string; motivo?: string }[] }>("/eventos", { eventos: eventos.map((e) => ({ ...e, id: id(), ocorrido_em: new Date().toISOString() })) }).then((r) => {
    const falha = r.resultados.find((x) => x.status === "rejeitado" || x.status === "erro");
    if (falha) throw new Error(falha.motivo ?? "Registro não aceito.");
  });

const isoDe = (s: string) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); if (!m) return null; const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])); return d.getUTCDate() === +m[1] && d.getUTCMonth() === +m[2] - 1 ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const mascara = (s: string) => { const d = s.replace(/\D/g, "").slice(0, 8); return d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
const iso = (s: string) => { const d = new Date(s); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const NOME_STATUS: Record<Ciclo["status"], string> = { historico: "Importado", planejado: "Planejado", aberto: "Aberto", fechado: "Fechado", descartado: "Cancelado" };
async function metodo(url: string, method: "PUT" | "DELETE", corpo?: unknown) {
  const r = await fetch(`/api/v1/demo${url}`, { method, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? "Não foi possível concluir.");
}

function CadastroLote({ agir, ciclos }: { agir: (f: () => Promise<unknown>) => void; ciclos: Ciclo[] }) {
  const anoPadrao = Math.max(new Date().getFullYear(), ...ciclos.map((c) => c.ano));
  const [ano, setAno] = useState(String(anoPadrao + 1)), [inicio, setInicio] = useState("1"), [texto, setTexto] = useState("");
  const datas = texto.split(/[\s,;]+/).filter(Boolean);
  return <details class="cartao op-lote"><summary>Cadastrar vários ciclos</summary>
    <form onSubmit={(e) => { e.preventDefault(); agir(() => chamar("/ciclos/lote", { ano: Number(ano), inicio: Number(inicio), datas }).then(() => setTexto(""))); }}>
      <p class="sub">Cole as datas do calendário, uma por ciclo, em dd/mm/aaaa. Cada data é o início planejado de um ciclo e o fim do anterior. O último fica com 14 dias, e você pode editar.</p>
      <div class="op-lote-campos"><label>Ano<input inputMode="numeric" value={ano} onInput={(e) => setAno((e.target as HTMLInputElement).value)} /></label><label>Nº do primeiro ciclo<input inputMode="numeric" value={inicio} onInput={(e) => setInicio((e.target as HTMLInputElement).value)} /></label></div>
      <label>Datas<textarea rows={6} placeholder={"14/01/2027\n28/01/2027\n11/02/2027"} value={texto} onInput={(e) => setTexto((e.target as HTMLTextAreaElement).value)} /></label>
      <button type="submit" class="primario" disabled={!datas.length}>Cadastrar {datas.length || ""} ciclos</button>
    </form></details>;
}

function DialogoCiclo({ c, sugestao, onFechar, agir }: { c: Ciclo | null; sugestao: { ano: number; numero: number; inicio: string }; onFechar: () => void; agir: (f: () => Promise<unknown>, ok?: () => void, erro?: (m: string) => void) => void }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [ano, setAno] = useState(String(c?.ano ?? sugestao.ano)), [numero, setNumero] = useState(String(c?.numero ?? sugestao.numero));
  const [ini, setIni] = useState(c ? dataBR(c.instalacao) : sugestao.inicio), [fim, setFim] = useState(c ? dataBR(c.coleta) : "");
  const [msg, setMsg] = useState("");
  const oficial = !!c?.vig_ciclo_id;
  useEffect(() => { caixa.current?.showModal(); }, []);
  const salvar = (e: Event) => {
    e.preventDefault();
    const a = isoDe(ini), b = isoDe(fim);
    if (!a || !b) { setMsg("Informe as datas em dd/mm/aaaa."); return; }
    if (b <= a) { setMsg("O fim planejado deve ser depois do início."); return; }
    const corpo = { ano: Number(ano), numero: Number(numero), instalacao: a, coleta: b };
    agir(() => (c ? metodo(`/ciclos/${c.id}`, "PUT", corpo) : chamar("/ciclos", corpo)), () => caixa.current?.close(), setMsg);
  };
  return <dialog ref={caixa} class="op-dialogo" aria-labelledby="titulo-ciclo" onClose={onFechar}><form onSubmit={salvar}>
    <header><h2 id="titulo-ciclo">{c ? `Editar ciclo ${c.numero} de ${c.ano}` : "Novo ciclo"}</h2><button type="button" aria-label="Fechar" onClick={() => caixa.current?.close()}>×</button></header>
    <div class="op-dialogo-campos">
      <label>Ano<input inputMode="numeric" required disabled={oficial} value={ano} onInput={(e) => setAno((e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 4))} /></label>
      <label>Nº do ciclo<input inputMode="numeric" required disabled={oficial} value={numero} onInput={(e) => setNumero((e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 2))} /></label>
      <label>Início planejado<input inputMode="numeric" placeholder="dd/mm/aaaa" required value={ini} onInput={(e) => setIni(mascara((e.target as HTMLInputElement).value))} /></label>
      <label>Fim planejado<input inputMode="numeric" placeholder="dd/mm/aaaa" required value={fim} onInput={(e) => setFim(mascara((e.target as HTMLInputElement).value))} /></label>
    </div>
    {oficial && <p class="sub">Ano e número vêm do calendário oficial e não mudam.</p>}
    <p class="sub">O fim de um ciclo pode ser o mesmo dia do início do seguinte. Datas sobrepostas não são aceitas.</p>
    {msg && <p class="alerta" role="alert">{msg}</p>}
    <div class="op-botoes"><button type="submit" class="primario">{c ? "Salvar" : "Criar ciclo"}</button><button type="button" onClick={() => caixa.current?.close()}>Cancelar</button></div>
  </form></dialog>;
}

function LinhaCiclo({ c, temAberto, agir, onEditar }: { c: Ciclo; temAberto: boolean; agir: (f: () => Promise<unknown>) => void; onEditar: (c: Ciclo) => void }) {
  const [motivo, setMotivo] = useState("");
  return <tr class={c.status === "aberto" ? "op-aberto" : ""}><td><b>{c.numero}</b></td><td>{dataBR(c.instalacao)}</td><td>{dataBR(c.coleta)}</td><td>{c.aberto_em ? dataBR(iso(c.aberto_em)) : "—"}</td><td>{c.fechado_em ? dataBR(iso(c.fechado_em)) : "—"}</td>
    <td><span class={`op-status ${c.status}`}>{NOME_STATUS[c.status]}</span>{c.versao > 1 ? <small> v{c.versao}</small> : null}{c.observacao && <small class="op-obs" title={c.observacao}>{c.observacao}</small>}</td>
    <td class="n">{c.resultado ? num(c.resultado.examinadas, 0) : "—"}</td><td class="n">{c.resultado ? `${num(c.resultado.ipo)}%` : "—"}</td><td class="n">{c.resultado ? num(c.resultado.ido) : "—"}</td><td class="n">{c.resultado ? num(c.resultado.idv) : "—"}</td>
    <td><div class="op-acoes">
      {(c.status === "planejado" || c.status === "aberto") && <button type="button" onClick={() => onEditar(c)}>Editar</button>}
      {c.status === "planejado" && <button type="button" disabled={temAberto} title={temAberto ? "Feche ou cancele o ciclo aberto primeiro" : undefined} onClick={() => agir(() => chamar(`/ciclos/${c.id}/abrir`, {}))}>Abrir</button>}
      {c.status === "planejado" && <button type="button" onClick={() => { if (confirm(`Excluir o ciclo ${c.numero} de ${c.ano}?`)) agir(() => metodo(`/ciclos/${c.id}`, "DELETE")); }}>Excluir</button>}
      {c.status === "fechado" && <form class="op-linha" onSubmit={(e) => { e.preventDefault(); agir(() => chamar(`/ciclos/${c.id}/reabrir`, { motivo })); }}><input aria-label={`Motivo para reabrir o ciclo ${c.numero}`} placeholder="Motivo" required value={motivo} onInput={(e) => setMotivo((e.target as HTMLInputElement).value)} /><button type="submit" disabled={temAberto}>Reabrir</button></form>}
    </div></td></tr>;
}

function Ciclos({ ciclos, onMudou, setErro }: { ciclos: Ciclo[]; onMudou: () => void; setErro: (s: string) => void }) {
  const [motivo, setMotivo] = useState("");
  const aberto = ciclos.find((c) => c.status === "aberto");
  const anos = [...new Set(ciclos.map((c) => c.ano))].sort((a, b) => b - a);
  const [ano, setAno] = useState(aberto?.ano ?? anos[0]);
  const anoAtivo = anos.includes(ano) ? ano : anos[0];
  const lista = ciclos.filter((c) => c.ano === anoAtivo).sort((a, b) => a.numero - b.numero);
  const [dialogo, setDialogo] = useState<{ c: Ciclo | null } | null>(null);
  const agir = (f: () => Promise<unknown>, ok?: () => void, falha?: (m: string) => void) => { Promise.resolve().then(f).then(() => { setErro(""); setMotivo(""); ok?.(); onMudou(); }).catch((e) => (falha ? falha(e.message) : setErro(e.message))); };
  const ultimo = lista[lista.length - 1];
  const sugestao = { ano: anoAtivo ?? new Date().getFullYear(), numero: (ultimo?.numero ?? 0) + 1, inicio: ultimo ? dataBR(ultimo.coleta) : "" };
  const faltam = aberto ? aberto.palhetas - aberto.completas : 0;
  return <>
    {aberto ? <section class="cartao op-acao"><div><h2>Ciclo {aberto.numero} de {aberto.ano} aberto</h2><small>Início planejado em {dataBR(aberto.instalacao)}, fim planejado em {dataBR(aberto.coleta)}{aberto.aberto_em ? `. Aberto em ${dataBR(iso(aberto.aberto_em))}` : ""}. Versão {aberto.versao}</small></div>
      <div class="op-etapas">{[["Visitadas", aberto.visitadas], ["Lidas", aberto.lidas], ["Completas", aberto.completas]].map(([n, v]) => <div key={n as string}><span>{n}</span><b>{num(v as number, 0)} de {num(aberto.palhetas, 0)}</b><i><u style={{ width: `${((v as number) * 100) / Math.max(aberto.palhetas, 1)}%` }} /></i></div>)}</div>
      <div class="op-botoes"><a class="botao" href="/campo">Abrir app de campo</a><a class="botao" href="#laboratorio">Laboratório</a>
        {!faltam && <button type="button" class="primario" onClick={() => agir(() => chamar(`/ciclos/${aberto.id}/fechar`, {}))}>Fechar e processar</button>}</div>
      <form class="op-encerrar" onSubmit={(e) => e.preventDefault()}>
        {faltam > 0 && <p class="sub">Faltam {num(faltam, 0)} palhetas{aberto.conflitos ? `, ${aberto.conflitos} em conflito` : ""}. Se fechar assim, elas ficam fora dos índices.</p>}
        <input aria-label="Motivo para fechar com pendências ou cancelar" placeholder={aberto.visitadas || aberto.lidas ? "Motivo (obrigatório para fechar com pendências ou cancelar)" : "Motivo (obrigatório para fechar com pendências)"} value={motivo} onInput={(e) => setMotivo((e.target as HTMLInputElement).value)} />
        <div class="op-botoes">{faltam > 0 && <button type="button" disabled={!motivo.trim()} onClick={() => { if (confirm(`Fechar o ciclo ${aberto.numero} com ${faltam} palhetas pendentes?`)) agir(() => chamar(`/ciclos/${aberto.id}/fechar`, { com_pendencias: true, motivo })); }}>Fechar com pendências</button>}
          <button type="button" onClick={() => { if (confirm(`Cancelar a abertura do ciclo ${aberto.numero}?`)) agir(() => chamar(`/ciclos/${aberto.id}/cancelar`, { motivo })); }}>Cancelar abertura</button></div>
      </form></section> : <section class="cartao op-acao"><h2>Nenhum ciclo aberto</h2><small>Escolha um ciclo planejado no calendário abaixo e clique em Abrir.</small></section>}
    <section class="cartao"><div class="op-cab"><div><h2>Calendário de {anoAtivo}</h2><small>{lista.filter((c) => c.status === "historico").length} importados das planilhas, {lista.filter((c) => c.status === "planejado").length} planejados, {lista.filter((c) => c.status === "fechado").length} fechados. Editar aqui não altera o calendário oficial já importado</small></div><div class="op-cal-acoes">{anos.length > 1 && <label class="op-filtro">Ano <select value={anoAtivo} onChange={(e) => setAno(Number((e.target as HTMLSelectElement).value))}>{anos.map((a) => <option key={a}>{a}</option>)}</select></label>}<button type="button" class="primario" onClick={() => setDialogo({ c: null })}>Novo ciclo</button></div></div>
      {!lista.length ? <p class="vazio">Nenhum ciclo cadastrado.</p> : <div class="rolavel" tabIndex={0} role="region" aria-label="Calendário de ciclos"><table><caption class="sr-only">Calendário de ciclos de {anoAtivo}</caption><thead><tr><th scope="col">Ciclo</th><th scope="col">Início planejado</th><th scope="col">Fim planejado</th><th scope="col">Aberto em</th><th scope="col">Fechado em</th><th scope="col">Situação</th><th scope="col" class="n">Examinadas</th><th scope="col" class="n">IPO</th><th scope="col" class="n">IDO</th><th scope="col" class="n">IDV</th><th scope="col">Ações</th></tr></thead>
      <tbody>{lista.map((c) => <LinhaCiclo key={c.id} c={c} temAberto={!!aberto} agir={agir} onEditar={(x) => setDialogo({ c: x })} />)}</tbody></table></div>}</section>
    <CadastroLote agir={agir} ciclos={ciclos} />
    {dialogo && <DialogoCiclo key={dialogo.c?.id ?? "novo"} c={dialogo.c} sugestao={sugestao} agir={agir} onFechar={() => setDialogo(null)} />}
  </>;
}

function Laboratorio({ lista, atipico, onMudou, setErro }: { lista: Palheta[]; atipico: number; onMudou: () => void; setErro: (s: string) => void }) {
  const [valores, setValores] = useState<Record<number, string>>({});
  const alvo = lista.filter((p) => p.situacao === "visitado");
  const novos = alvo.filter((p) => valores[p.id] !== undefined && valores[p.id] !== "" && Number(valores[p.id]) !== p.ovos);
  const invalido = novos.some((p) => !/^\d+$/.test(valores[p.id]));
  const salvar = (e: Event) => { e.preventDefault(); enviar(novos.map((p) => ({ palheta_id: p.id, tipo: "leitura", dados: { ovos: Number(valores[p.id]) } }))).then(() => { setValores({}); setErro(""); onMudou(); }).catch((x) => setErro(x.message)); };
  const proximo = (e: KeyboardEvent, i: number) => { if (e.key === "Enter") { e.preventDefault(); (document.getElementById(`ovos-${i + 1}`) as HTMLInputElement | null)?.focus(); } };
  if (!alvo.length) return <section class="cartao"><p class="vazio">Nenhuma palheta visitada chegou ao laboratório.</p></section>;
  return <form class="cartao" onSubmit={salvar}><div class="op-cab"><div><h2>{alvo.filter((p) => p.ovos === null || p.devolucao).length} palhetas aguardam contagem</h2><small>Digite e tecle Enter para ir à próxima. Valor a partir de {num(atipico, 0)} ovos (1% mais altos do histórico) recebe alerta, mas pode ser salvo</small></div><button type="submit" class="primario" disabled={!novos.length || invalido}>Salvar {novos.length || ""} contagens</button></div>
    <div class="rolavel" tabIndex={0} role="region" aria-label="Contagem"><table><caption class="sr-only">Contagem de ovos por palheta</caption><thead><tr><th scope="col">Armadilha</th><th scope="col">Bairro</th><th scope="col">Situação</th><th scope="col" class="n">Ovos</th></tr></thead><tbody>{alvo.map((p, i) => { const v = valores[p.id] ?? (p.ovos === null ? "" : String(p.ovos)); return <tr key={p.id}><td><b>{p.codigo}</b></td><td>{p.bairro}</td><td>{p.devolucao ? <span class="op-selo alerta">Devolvida: {p.devolucao}</span> : p.ovos === null ? "Aguardando" : "Lida"}</td><td class="n"><input id={`ovos-${i}`} class="op-ovos" inputMode="numeric" aria-label={`Ovos de ${p.codigo}`} value={v} onInput={(e) => { const x = (e.target as HTMLInputElement).value; setValores((a) => ({ ...a, [p.id]: x })); }} onKeyDown={(e) => proximo(e, i)} />{Number(v) >= atipico && <small class="op-atipico">valor atípico</small>}</td></tr>; })}</tbody></table></div></form>;
}

function Conferencia({ lista, atipico, onMudou, setErro }: { lista: Palheta[]; atipico: number; onMudou: () => void; setErro: (s: string) => void }) {
  const [motivos, setMotivos] = useState<Record<number, string>>({});
  const lidas = lista.filter((p) => p.ovos !== null && !p.devolucao).sort((a, b) => Number(b.ovos! >= atipico) - Number(a.ovos! >= atipico) || b.ovos! - a.ovos!);
  const alertas = lidas.filter((p) => p.ovos! >= atipico).length;
  if (!lidas.length) return <section class="cartao"><p class="vazio">Nenhuma leitura para conferir.</p></section>;
  return <section class="cartao"><h2>{alertas ? `${alertas} ${alertas === 1 ? "leitura atípica pede" : "leituras atípicas pedem"} conferência` : `${lidas.length} leituras sem alerta`}</h2><small>Maiores valores primeiro. Devolver exige motivo e volta a palheta para o laboratório</small>
    <div class="rolavel" tabIndex={0} role="region" aria-label="Conferência"><table><caption class="sr-only">Leituras para conferência</caption><thead><tr><th scope="col">Armadilha</th><th scope="col">Bairro</th><th scope="col" class="n">Ovos</th><th scope="col">Devolver</th></tr></thead><tbody>{lidas.map((p) => <tr key={p.id}><td><b>{p.codigo}</b></td><td>{p.bairro}</td><td class="n">{num(p.ovos, 0)}{p.ovos! >= atipico && <small class="op-atipico">atípico</small>}</td><td><form class="op-linha" onSubmit={(e) => { e.preventDefault(); enviar([{ palheta_id: p.id, tipo: "devolucao", dados: { motivo: motivos[p.id] } }]).then(() => { setErro(""); onMudou(); }).catch((x) => setErro(x.message)); }}><input required aria-label={`Motivo para devolver ${p.codigo}`} placeholder="Motivo" value={motivos[p.id] ?? ""} onInput={(e) => { const x = (e.target as HTMLInputElement).value; setMotivos((a) => ({ ...a, [p.id]: x })); }} /><button type="submit">Devolver</button></form></td></tr>)}</tbody></table></div></section>;
}

function Pendencias({ lista, onMudou, setErro }: { lista: Palheta[]; onMudou: () => void; setErro: (s: string) => void }) {
  const conflitos = lista.filter((p) => p.conflito), enderecos = lista.filter((p) => p.endereco_novo), faltam = lista.filter((p) => !p.situacao);
  const resolver = (p: Palheta, situacao: string) => enviar([{ palheta_id: p.id, tipo: "visita", dados: { situacao, resolucao: true } }]).then(() => { setErro(""); onMudou(); }).catch((x) => setErro(x.message));
  return <>
    <section class="cartao"><h2>{conflitos.length ? `${conflitos.length} palhetas têm registros divergentes` : "Nenhum conflito de registro"}</h2><small>Nada é sobrescrito. A decisão entra como novo registro</small>
      {conflitos.map((p) => <div class="op-conflito" key={p.id}><b>{p.codigo}</b><span>{p.bairro}</span><label>Situação correta <select value="" onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) resolver(p, v); }}><option value="">Escolher</option>{Object.entries(SITUACAO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label></div>)}</section>
    <section class="cartao"><h2>{enderecos.length} alterações de endereço informadas</h2>{enderecos.map((p) => <p class="op-conflito" key={p.id}><b>{p.codigo}</b><span>{p.logradouro}, {p.numero} → {p.endereco_novo}</span></p>)}</section>
    <section class="cartao"><h2>{faltam.length} palhetas sem visita</h2>{faltam.length > 0 && <p class="sub">{faltam.slice(0, 12).map((p) => p.codigo).join(", ")}{faltam.length > 12 ? ` e mais ${faltam.length - 12}` : ""}</p>}</section>
  </>;
}

const CAB_FICHA = <div class="ficha-org"><b>Prefeitura do Recife</b><span>Secretaria de Saúde</span><span>Secretaria Executiva de Vigilância à Saúde</span><span>Programa de Saúde Ambiental</span></div>;

/** O cadastro costuma trazer o número junto do logradouro. Separa só para exibir na ficha. */
const separarEndereco = (p: Palheta) => { if (p.numero) return [p.logradouro, p.numero]; const m = /^(.*?),\s*(S\/N|\d+[A-Za-z-]*)\s*$/i.exec(p.logradouro ?? ""); return m ? [m[1], m[2]] : [p.logradouro, ""]; };

/** Mesma estrutura da Ficha OVT e da Ficha de Recuperação da GEVACZ. */
function Fichas({ ciclo, lista, bairro, tipo }: { ciclo: Ciclo; lista: Palheta[]; bairro: string; tipo: "ovt" | "recuperacao" }) {
  const l = lista.filter((p) => p.bairro === bairro);
  if (!l.length) return null;
  if (tipo === "recuperacao") return <div class="fichas"><section class="ficha"><header>{CAB_FICHA}<div class="ficha-id"><span>DS: <b>{l[0].ds}</b></span><span>Bairro: <b>{bairro}</b></span></div></header>
    <h3>Ficha de Recuperação do Monitoramento do <i>Aedes spp.</i> por Ovitrampas</h3>
    <table><caption class="sr-only">Ficha de recuperação de {bairro}</caption><thead><tr>{["Nº de ordem", "Data do recolhimento", "Identificador da armadilha", "Ciclo", "QT", "Logradouro", "Nº do imóvel", "Tipo do imóvel", "Visitado", "Nº ovos de Aedes"].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{Array.from({ length: 9 }, (_, i) => <tr key={i}><td>{i + 1}</td>{Array.from({ length: 9 }, (_, k) => <td key={k} />)}</tr>)}<tr><td colSpan={9} class="dir">Total</td><td /></tr></tbody></table>
    <table class="rodape"><tbody><tr><th scope="row">Matrícula</th><td /><th scope="row">Supervisor</th><td /><th scope="row">Data da leitura</th><td>___/___</td><th scope="row">Laboratorista</th><td /></tr></tbody></table><p class="centro"><b>Identificador = letras e números</b></p></section></div>;
  return <div class="fichas"><section class="ficha"><header>{CAB_FICHA}<div class="ficha-id"><b>Ciclo {String(ciclo.numero).padStart(2, "0")}</b><span>Bairro: <b>{bairro} - {l[0].ds}</b></span><span>Supervisor: ______________ Mat.: _________ <b>{ciclo.ano}</b></span></div></header>
    <h3>Ficha de Monitoramento do <i>Aedes spp.</i> por Ovitrampas</h3>
    <table><caption class="sr-only">Ficha de {bairro}</caption><thead><tr>{["Nº de ordem", "Data da visita", "Identif. da armadilha", "QT", "Logradouro", "Número do imóvel", "Tipo do imóvel", "Visitado", "Fechado", "Recusado", "Observações", "Ciclo recuperado", "Nº de ovos de Aedes"].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
      <tbody>{l.map((p) => <tr key={p.id}><td>{p.ordem}</td><td /><td><b>{p.codigo}</b></td><td>{p.quarteirao}</td><td>{separarEndereco(p)[0]}</td><td>{separarEndereco(p)[1]}</td><td>{p.tipo_imovel}</td><td /><td /><td /><td /><td /><td /></tr>)}<tr><td colSpan={12} class="dir">Total</td><td /></tr></tbody></table>
    <table class="alteracoes"><caption>Alterações de Endereços</caption><tbody>{[1, 2, 3, 4].map((i) => <tr key={i}><td>{i}</td>{Array.from({ length: 12 }, (_, k) => <td key={k} />)}</tr>)}</tbody></table>
    <table class="rodape"><tbody><tr><th scope="row">DS</th><td>{l[0].ds}</td><th scope="row">Matrícula</th><td /><th scope="row">Nome do agente</th><td /><th scope="row">Data da leitura</th><td>___/___</td><th scope="row">Laboratorista</th><td /></tr></tbody></table>
    <p class="centro">Observações: 1-OVT seca · 2-OVT extraviada · 3-Palheta extraviada · 4-Palheta recuperada</p></section></div>;
}

type LocalEdl = { id: number; categoria: string; tipo_local: string | null; bairro: string | null; ds: string; quantidade: number | null; endereco: string | null; numero: string | null; lat: number | null; lon: number | null; ultima_visita: string | null; agua: string | null; tela_trocada: boolean | null; ultima_tentativa: string | null; ultimo_resultado: string | null };
const CATEGORIA: Record<string, string> = { ponto_estrategico: "Ponto Estratégico", outros_equipamentos: "Outros Equipamentos", unidade_saude_apoio: "Unidade de Saúde", demais_unidades_saude: "Unidade de Saúde" };
const RESULTADO: Record<string, string> = { realizada: "Realizada", fechado: "Fechado", recusado: "Recusado", nao_localizada: "Não localizada" };
const AGUA: Record<string, string> = { ok: "Água ok", baixa: "Água baixa", seca: "Seca" };
const diasDesde = (s: string) => Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 86400000));

type Coluna = "local" | "bairro" | "ds" | "tipo" | "edls" | "visita";
const dsNum = (s: string) => ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"].indexOf(s.replace("DS ", ""));

/** Mostra um único local sem sair da lista. O mapa só é carregado quando pedido. */
function MapaLocal({ x, onFechar }: { x: LocalEdl; onFechar: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null), alvo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    caixa.current?.showModal();
    let m: any, vivo = true;
    Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]).then(([g]) => {
      if (!vivo || !alvo.current) return;
      const ml = (g as any).default ?? g;
      m = new ml.Map({ container: alvo.current, style: "https://tiles.openfreemap.org/styles/positron", center: [Number(x.lon), Number(x.lat)], zoom: 16.5, attributionControl: { compact: true } });
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      new ml.Marker({ color: "#d9701f" }).setLngLat([Number(x.lon), Number(x.lat)]).addTo(m);
    });
    return () => { vivo = false; m?.remove(); };
  }, []);
  return <dialog ref={caixa} class="op-mapa-dialogo" aria-label={`Mapa de ${x.endereco ?? "local"}`} onClose={onFechar}>
    <header><div><b>{x.endereco ?? "Sem endereço"}{x.numero ? `, ${x.numero}` : ""}</b><small>{x.bairro} · {x.ds} · {CATEGORIA[x.categoria] ?? x.categoria} · {num(x.quantidade, 0)} EDLs</small></div><button type="button" aria-label="Fechar mapa" onClick={() => caixa.current?.close()}>×</button></header>
    <div ref={alvo} class="op-mapa-corpo" />
  </dialog>;
}

/** Não há prazo obrigatório: o painel só mostra há quanto tempo cada local foi visitado. */
function VisitasEdl({ setErro }: { setErro: (s: string) => void }) {
  const [l, setL] = useState<LocalEdl[] | null>(null);
  const [ds, setDs] = useState("");
  const [ordem, setOrdem] = useState<{ c: Coluna; asc: boolean }>({ c: "visita", asc: true });
  const [noMapa, setNoMapa] = useState<LocalEdl | null>(null);
  useEffect(() => { let vivo = true; chamar<LocalEdl[]>("/edls").then((x) => { if (vivo) setL(x); }).catch((e) => setErro(e.message)); return () => { vivo = false; }; }, []);
  if (!l) return <p class="vazio" role="status">Carregando…</p>;
  const filtrada = ds ? l.filter((x) => x.ds === ds) : l, sem = filtrada.filter((x) => !x.ultima_visita).length;
  const antiga = filtrada.filter((x) => x.ultima_visita).sort((a, b) => a.ultima_visita!.localeCompare(b.ultima_visita!))[0];
  const texto = (a?: string | null) => (a ?? "").localeCompare.bind(a ?? "");
  const comparar = (a: LocalEdl, b: LocalEdl) => {
    switch (ordem.c) {
      case "local": return texto(a.endereco)(b.endereco ?? "", "pt-BR", { numeric: true });
      case "bairro": return texto(a.bairro)(b.bairro ?? "", "pt-BR");
      case "ds": return dsNum(a.ds) - dsNum(b.ds);
      case "tipo": return texto(CATEGORIA[a.categoria])(CATEGORIA[b.categoria] ?? "", "pt-BR");
      case "edls": return Number(a.quantidade ?? 0) - Number(b.quantidade ?? 0);
      default: return (a.ultima_visita ?? "").localeCompare(b.ultima_visita ?? "");
    }
  };
  const lista = [...filtrada].sort((a, b) => (ordem.asc ? 1 : -1) * comparar(a, b) || dsNum(a.ds) - dsNum(b.ds) || (a.bairro ?? "").localeCompare(b.bairro ?? "", "pt-BR") || a.id - b.id);
  const Cab = ({ c, n, cl }: { c: Coluna; n: string; cl?: string }) => <th scope="col" class={cl} aria-sort={ordem.c === c ? (ordem.asc ? "ascending" : "descending") : "none"}><button type="button" class="op-ordenar" onClick={() => setOrdem((o) => (o.c === c ? { c, asc: !o.asc } : { c, asc: true }))}>{n}<span aria-hidden="true">{ordem.c === c ? (ordem.asc ? " ↑" : " ↓") : " ↕"}</span></button></th>;
  return <section class="cartao"><div class="op-cab"><div><h2>{sem ? `${num(sem, 0)} de ${num(filtrada.length, 0)} locais ainda não têm visita registrada` : `Todos os ${num(filtrada.length, 0)} locais têm visita registrada`}</h2><small>{antiga ? `A visita mais antiga foi há ${num(diasDesde(antiga.ultima_visita!), 0)} dias. ` : ""}Clique nos títulos para ordenar. Não há prazo obrigatório</small></div>
    <label class="op-filtro">Distrito <select value={ds} onChange={(e) => setDs((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{[...new Set(l.map((x) => x.ds))].sort((a, b) => dsNum(a) - dsNum(b)).map((d) => <option key={d}>{d}</option>)}</select></label></div>
    <div class="rolavel op-edls" tabIndex={0} role="region" aria-label="Locais de EDL"><table><caption class="sr-only">Última visita por local de EDL</caption><thead><tr><Cab c="local" n="Local" /><Cab c="bairro" n="Bairro" /><Cab c="ds" n="DS" /><Cab c="tipo" n="Tipo" /><Cab c="edls" n="EDLs" cl="n" /><Cab c="visita" n="Última visita" /><th scope="col">Registro</th><th scope="col">Mapa</th></tr></thead>
      <tbody>{lista.map((x) => <tr key={x.id}><td>{x.endereco ?? "Sem endereço"}{x.numero ? `, ${x.numero}` : ""}</td><td>{x.bairro ?? "—"}</td><td>{x.ds}</td><td>{CATEGORIA[x.categoria] ?? x.categoria}</td><td class="n">{num(x.quantidade, 0)}</td><td>{x.ultima_visita ? <><b>{dataBR(x.ultima_visita)}</b> <small>há {num(diasDesde(x.ultima_visita), 0)} dias</small></> : <span class="op-selo alerta">Sem visita registrada</span>}</td><td>{x.ultimo_resultado && x.ultimo_resultado !== "realizada" ? `Última tentativa: ${RESULTADO[x.ultimo_resultado]}` : [x.agua && AGUA[x.agua], x.tela_trocada === true ? "Tela trocada" : x.tela_trocada === false ? "Tela mantida" : ""].filter(Boolean).join(" · ") || "—"}</td><td>{x.lat === null ? <small>Sem posição</small> : <button type="button" class="op-ver" aria-label={`Ver ${x.endereco ?? "local"} no mapa`} onClick={() => setNoMapa(x)}>Ver</button>}</td></tr>)}</tbody></table></div>
    {noMapa && <MapaLocal key={noMapa.id} x={noMapa} onFechar={() => setNoMapa(null)} />}</section>;
}

const TITULOS: Record<TelaOperacao, string> = { ciclos: "Ciclos", laboratorio: "Laboratório", conferencia: "Conferência", pendencias: "Pendências", manutencao: "Visitas às EDLs" };

/** Telas de trabalho da demonstração. Usam dados fictícios e não alimentam os painéis. */
export default function OperacaoDemo({ tela }: { tela: TelaOperacao }) {
  const [estado, setEstado] = useState<{ atipico: number; ciclos: Ciclo[] } | null>(null);
  const [lista, setLista] = useState<Palheta[]>([]);
  const [erro, setErro] = useState("");
  const [versao, setVersao] = useState(0);
  const [bairroFicha, setBairroFicha] = useState("");
  const [tipoFicha, setTipoFicha] = useState<"ovt" | "recuperacao">("ovt");
  const mudou = () => setVersao((v) => v + 1);
  useEffect(() => {
    let vivo = true;
    chamar<{ atipico: number; ciclos: Ciclo[] }>("/estado").then(async (e) => {
      const c = e.ciclos.find((x) => x.status === "aberto");
      const p = c ? await chamar<Palheta[]>(`/ciclos/${c.id}/palhetas`) : [];
      if (vivo) { setEstado(e); setLista(p); }
    }).catch((x) => { if (vivo) setErro(x.message); });
    return () => { vivo = false; };
  }, [versao, tela]);
  const cicloAberto = estado?.ciclos.find((c) => c.status === "aberto"), aberto = !!cicloAberto;
  return <div class="pagina vigilancia operacao-demo">
    <header><p class="vig-sobre">Operação do ciclo</p><h1>{TITULOS[tela]}</h1></header>
    <p class="op-demo-aviso" role="note"><b>Uso local, sem login.</b> Mostra endereços reais. Os registros ficam à parte e não alteram o cadastro, os indicadores oficiais nem os painéis.</p>
    {erro && <p class="alerta" role="alert">{erro}</p>}
    {!estado ? <p class="vazio" role="status">Carregando…</p> : tela === "manutencao" ? <VisitasEdl setErro={setErro} /> : tela === "ciclos" ? <Ciclos ciclos={estado.ciclos} onMudou={mudou} setErro={setErro} /> : !aberto ? <section class="cartao"><p class="vazio">Nenhum ciclo aberto. <a href="#ciclos">Abrir um ciclo</a></p></section> : tela === "laboratorio" ? <Laboratorio lista={lista} atipico={estado.atipico} onMudou={mudou} setErro={setErro} /> : tela === "conferencia" ? <Conferencia lista={lista} atipico={estado.atipico} onMudou={mudou} setErro={setErro} /> : <Pendencias lista={lista} onMudou={mudou} setErro={setErro} />}
    {tela === "ciclos" && cicloAberto && lista.length > 0 && <section class="cartao op-ficha-escolha"><label>Bairro da ficha <select value={bairroFicha} onChange={(e) => setBairroFicha((e.target as HTMLSelectElement).value)}><option value="">Escolher</option>{[...new Set(lista.map((p) => p.bairro))].sort((a, b) => a.localeCompare(b, "pt-BR")).map((b) => <option key={b}>{b}</option>)}</select></label><label>Ficha <select value={tipoFicha} onChange={(e) => setTipoFicha((e.target as HTMLSelectElement).value as "ovt" | "recuperacao")}><option value="ovt">Ficha OVT</option><option value="recuperacao">Ficha de Recuperação</option></select></label><button type="button" class="botao" disabled={!bairroFicha} onClick={() => print()}>Imprimir</button></section>}
    {tela === "ciclos" && cicloAberto && <Fichas ciclo={cicloAberto} lista={lista} bairro={bairroFicha} tipo={tipoFicha} />}
  </div>;
}
