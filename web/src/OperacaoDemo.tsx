import { useEffect, useRef, useState } from "preact/hooks";
import { nomeAtual, pessoaAtualId, pode, sessao } from "./acesso";
import { api, dataBR, enviar as enviarApi, num } from "./api";
import { agoraBR, chamar, dataHoraBR, enviar, mascaraData, mascaraHora, momentoISO, novoId, type PessoaOperacao } from "./operacaoApi";
import DigitarFichas from "./DigitarFichas";
import PainelCiclo, { type PalhetaFase } from "./PainelCiclo";
import Rotas from "./Rotas";
import { NOME_EDL } from "./categoriasEdl";
import { SimboloEdl } from "./LegendaEdl";
import Dica, { AjudaLink } from "./Dica";
import BarraProgresso from "./BarraProgresso";
import ExportarPlanilha from "./ExportarPlanilha";
import { lazy, Suspense } from "preact/compat";

const Fluxo = lazy(() => import("./Operacao"));

/** Ciclos encerrados, do mais recente ao mais antigo, e a análise de tempo e perdas. */
function Historico({ ciclos }: { ciclos: Ciclo[] }) {
  const encerrados = ciclos.filter((c) => (c.status === "fechado" || c.status === "historico") && c.resultado).sort((a, b) => b.ano - a.ano || b.numero - a.numero);
  const [todos, setTodos] = useState(false);
  const linhas = todos ? encerrados : encerrados.slice(0, 12);
  const pct = (v: number, t: number) => (t ? (v * 100) / t : 0);
  return <>
    {pode("exportar_planilha") && <ExportarPlanilha />}
    <section class="cartao"><div class="op-cab"><div><h2>{num(encerrados.length, 0)} ciclos encerrados</h2><small>Contadas são as palhetas examinadas. Sem contagem reúne fechado, recusado, seca, extravio e recuperadas, que ficam fora dos índices</small></div></div>
      {!encerrados.length ? <p class="vazio">Nenhum ciclo encerrado ainda.</p> : <div class="rolavel" tabIndex={0} role="region" aria-label="Ciclos encerrados"><table class="hist-ciclos"><caption class="sr-only">Resultado dos ciclos encerrados</caption>
        <thead><tr><th scope="col">Ciclo</th><th scope="col">Coleta</th><th scope="col" class="n">Palhetas</th><th scope="col">Contadas</th><th scope="col" class="n">Sem contagem</th><th scope="col" class="n">IPO</th><th scope="col" class="n">IDO</th><th scope="col">Origem</th></tr></thead>
        <tbody>{linhas.map((c) => { const r = c.resultado!, cont = pct(r.examinadas, r.palhetas ?? c.palhetas); return <tr key={c.id}>
          <th scope="row">{c.numero}/{c.ano}</th><td>{dataBR(c.coleta)}</td><td class="n">{num(r.palhetas ?? c.palhetas, 0)}</td>
          <td><span class="hist-barra"><i style={{ width: `${cont}%` }} /></span>{num(r.examinadas, 0)} <small>{num(cont, 1)}%</small></td>
          <td class="n">{num(100 - cont, 1)}%</td><td class="n">{r.ipo === null ? "—" : `${num(r.ipo, 1)}%`}</td><td class="n">{r.ido === null ? "—" : num(r.ido, 1)}</td>
          <td>{c.status === "historico" ? "Planilha GEVACZ" : "Sistema"}</td></tr>; })}</tbody></table></div>}
      {encerrados.length > 12 && <button type="button" class="botao" onClick={() => setTodos((x) => !x)}>{todos ? "Mostrar só os 12 mais recentes" : `Mostrar todos os ${num(encerrados.length, 0)}`}</button>}
    </section>
    <h2 class="hist-secao">Tempo e perdas por ciclo</h2>
    <Suspense fallback={<p class="vazio">Carregando…</p>}><Fluxo embutido /></Suspense>
  </>;
}

type Ciclo = { id: number; ano: number; numero: number; instalacao: string; coleta: string; status: "historico" | "planejado" | "aberto" | "fechado" | "descartado"; versao: number; observacao: string | null; aberto_em: string | null; fechado_em: string | null; vig_ciclo_id: number | null; palhetas: number; visitadas: number; lidas: number; completas: number; conflitos: number; devolvidas: number; atipicas_sem_conferir: number; resultado: { palhetas?: number; examinadas: number; positivas: number; ovos: number; ipo: number | null; ido: number | null; idv: number | null } | null };
type Palheta = { id: number; codigo: string; ds: string; bairro: string; ordem: number; quarteirao: string | null; logradouro: string | null; numero: string | null; tipo_imovel: string | null; situacao: string | null; ovos: number | null; devolucao: string | null; conflito: boolean; completa: boolean; endereco_novo: string | null; endereco_resolvido?: boolean; ciclo_origem?: number; ano_origem?: number; conferida_em?: string | null; conferida_por?: string | null } & PalhetaFase;
export type TelaOperacao = "painel" | "rotas" | "digitar" | "apoio" | "recebimento" | "ciclos" | "historico" | "laboratorio" | "conferencia" | "pendencias" | "manutencao";

export const SITUACAO: Record<string, string> = { visitado: "Visitado", fechado: "Fechado", recusado: "Recusado", ovt_seca: "OVT seca", ovt_extraviada: "OVT extraviada", palheta_extraviada: "Palheta extraviada", recuperada: "Palheta recuperada" };
const isoDe = (s: string) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); if (!m) return null; const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])); return d.getUTCDate() === +m[1] && d.getUTCMonth() === +m[2] - 1 ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const mascara = (s: string) => { const d = s.replace(/\D/g, "").slice(0, 8); return d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
const iso = (s: string) => { const d = new Date(s); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const NOME_STATUS: Record<Ciclo["status"], string> = { historico: "Importado", planejado: "Planejado", aberto: "Aberto", fechado: "Fechado", descartado: "Cancelado" };
async function metodo(url: string, method: "PUT" | "DELETE", corpo?: unknown) {
  const r = await fetch(`/api/v1/demo${url}`, { method, headers: { "Content-Type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? "Não foi possível concluir.");
}

function DialogoLote({ agir, ciclos, onFechar }: { agir: (f: () => Promise<unknown>, ok?: () => void, erro?: (m: string) => void) => void; ciclos: Ciclo[]; onFechar: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const anoPadrao = Math.max(new Date().getFullYear(), ...ciclos.map((c) => c.ano));
  const [ano, setAno] = useState(String(anoPadrao + 1)), [inicio, setInicio] = useState("1"), [texto, setTexto] = useState(""), [msg, setMsg] = useState("");
  useEffect(() => { caixa.current?.showModal(); }, []);
  const datas = texto.split(/[\s,;]+/).filter(Boolean);
  const salvar = (e: Event) => { e.preventDefault(); agir(() => chamar("/ciclos/lote", { ano: Number(ano), inicio: Number(inicio), datas }), () => caixa.current?.close(), setMsg); };
  return <dialog ref={caixa} class="op-dialogo" aria-labelledby="titulo-lote" onClose={onFechar}><form onSubmit={salvar}>
    <header><h2 id="titulo-lote">Cadastrar vários ciclos</h2><button type="button" aria-label="Fechar" onClick={() => caixa.current?.close()}>×</button></header>
    <p class="sub">Cole uma data por ciclo. Cada data é o início de um ciclo e o fim do anterior. O último fica com 14 dias, e pode ser editado depois.</p>
    <div class="op-dialogo-campos"><label>Ano<input inputMode="numeric" required value={ano} onInput={(e) => setAno((e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 4))} /></label><label>Nº do primeiro ciclo<input inputMode="numeric" required value={inicio} onInput={(e) => setInicio((e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 2))} /></label>
      <label class="largo">Datas (dd/mm/aaaa)<textarea rows={8} placeholder={"14/01/2027\n28/01/2027\n11/02/2027"} value={texto} onInput={(e) => setTexto((e.target as HTMLTextAreaElement).value)} /></label></div>
    {datas.length > 0 && <p class="sub">Serão criados os ciclos {inicio} a {Number(inicio) + datas.length - 1} de {ano}.</p>}
    {msg && <p class="alerta" role="alert">{msg}</p>}
    <div class="op-botoes"><button type="submit" class="primario" disabled={!datas.length}>Cadastrar {datas.length || ""} ciclos</button><button type="button" onClick={() => caixa.current?.close()}>Cancelar</button></div>
  </form></dialog>;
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

function Ciclos({ ciclos, palhetas, onMudou, setErro, onImprimir }: { ciclos: Ciclo[]; palhetas: Palheta[]; onMudou: () => void; setErro: (s: string) => void; onImprimir: () => void }) {
  useEffect(() => { if (location.hash === "#ciclos/encerrar") document.getElementById("encerrar")?.scrollIntoView({ block: "center" }); }, []);
  const [motivo, setMotivo] = useState("");
  const aberto = ciclos.find((c) => c.status === "aberto");
  const anos = [...new Set(ciclos.map((c) => c.ano))].sort((a, b) => b - a);
  const [ano, setAno] = useState(aberto?.ano ?? anos[0]);
  const anoAtivo = anos.includes(ano) ? ano : anos[0];
  const lista = ciclos.filter((c) => c.ano === anoAtivo).sort((a, b) => a.numero - b.numero);
  const [dialogo, setDialogo] = useState<{ c: Ciclo | null } | null>(null);
  const [lote, setLote] = useState(false);
  const agir = (f: () => Promise<unknown>, ok?: () => void, falha?: (m: string) => void) => { Promise.resolve().then(f).then(() => { setErro(""); setMotivo(""); ok?.(); onMudou(); }).catch((e) => (falha ? falha(e.message) : setErro(e.message))); };
  const ultimo = lista[lista.length - 1];
  const sugestao = { ano: anoAtivo ?? new Date().getFullYear(), numero: (ultimo?.numero ?? 0) + 1, inicio: ultimo ? dataBR(ultimo.coleta) : "" };
  const faltam = aberto ? aberto.palhetas - aberto.completas : 0, semConferir = aberto?.atipicas_sem_conferir ?? 0;
  return <>
    {aberto ? <section class="cartao op-acao"><div><h2>Ciclo {aberto.numero} de {aberto.ano} aberto</h2><small>Início planejado em {dataBR(aberto.instalacao)}, fim planejado em {dataBR(aberto.coleta)}{aberto.aberto_em ? `. Aberto em ${dataBR(iso(aberto.aberto_em))}` : ""}. Versão {aberto.versao}</small></div>
      <BarraProgresso lista={palhetas} compacta />
      <div class="op-botoes"><a class="botao" href="/campo">Abrir app de campo</a><a class="botao" href="#painel">Ver andamento</a><button type="button" class="botao" onClick={onImprimir}>Imprimir fichas</button>
      </div>
      <form class="op-encerrar" id="encerrar" onSubmit={(e) => e.preventDefault()}>
        <h3>Encerrar o ciclo {aberto.numero}</h3>
        <small>Ao fechar, as contagens entram na base oficial: indicadores, mapas, histórico do app de campo e planilha exportada. Se precisar reabrir, o que mudar entra como correção, sem apagar o anterior. Antes, confira:</small>
        <ul class="op-checklist">
          <li class={faltam ? "falta" : "ok"}><i aria-hidden="true">{faltam ? "!" : "✓"}</i>{faltam ? <>Faltam <b>{num(faltam, 0)}</b> de {num(aberto.palhetas, 0)} palhetas{aberto.conflitos ? `, ${aberto.conflitos} em conflito` : ""}. Se fechar assim, elas ficam fora dos índices. <a href="#painel">Ver andamento</a></> : "Todas as palhetas têm registro completo"}</li>
          <li class={semConferir ? "falta" : "ok"}><i aria-hidden="true">{semConferir ? "!" : "✓"}</i>{semConferir ? <><b>{num(semConferir, 0)}</b> {semConferir === 1 ? "contagem atípica não foi conferida" : "contagens atípicas não foram conferidas"}. <a href="#conferencia">Ir para Conferência</a></> : "Contagens atípicas conferidas"}</li>
        </ul>
        {!faltam && !semConferir && <div class="op-botoes"><button type="button" class="primario" onClick={() => agir(() => chamar(`/ciclos/${aberto.id}/fechar`, {}))}>Fechar e processar o ciclo</button></div>}
        <input aria-label="Motivo para fechar com pendências ou cancelar" placeholder={aberto.visitadas || aberto.lidas ? "Motivo (obrigatório para fechar com pendências ou cancelar)" : "Motivo (obrigatório para fechar com pendências)"} value={motivo} onInput={(e) => setMotivo((e.target as HTMLInputElement).value)} />
        <div class="op-botoes">{(faltam > 0 || semConferir > 0) && <button type="button" disabled={!motivo.trim()} onClick={() => { if (confirm(`Fechar o ciclo ${aberto.numero} com ${faltam} palhetas pendentes e ${semConferir} contagens atípicas sem conferência?`)) agir(() => chamar(`/ciclos/${aberto.id}/fechar`, { com_pendencias: true, motivo })); }}>Fechar com pendências</button>}
          <button type="button" onClick={() => { if (confirm(`Cancelar a abertura do ciclo ${aberto.numero}?`)) agir(() => chamar(`/ciclos/${aberto.id}/cancelar`, { motivo })); }}>Cancelar abertura</button></div>
      </form></section> : <section class="cartao op-acao"><h2>Nenhum ciclo aberto</h2><small>Escolha um ciclo planejado no calendário abaixo e clique em Abrir.</small></section>}
    <section class="cartao"><div class="op-cab"><div><h2>Calendário de {anoAtivo}<Dica termo="ciclo" /></h2><small>{lista.filter((c) => c.status === "historico").length} importados das planilhas, {lista.filter((c) => c.status === "planejado").length} planejados, {lista.filter((c) => c.status === "fechado").length} fechados. Editar aqui não altera o calendário oficial já importado</small></div><div class="op-cal-acoes">{anos.length > 1 && <label class="op-filtro">Ano <select value={anoAtivo} onChange={(e) => setAno(Number((e.target as HTMLSelectElement).value))}>{anos.map((a) => <option key={a}>{a}</option>)}</select></label>}<button type="button" class="botao" onClick={() => setLote(true)}>Cadastrar vários</button><button type="button" class="primario" onClick={() => setDialogo({ c: null })}>Novo ciclo</button></div></div>
      {!lista.length ? <p class="vazio">Nenhum ciclo cadastrado.</p> : <div class="rolavel" tabIndex={0} role="region" aria-label="Calendário de ciclos"><table><caption class="sr-only">Calendário de ciclos de {anoAtivo}</caption><thead><tr><th scope="col">Ciclo</th><th scope="col">Início planejado</th><th scope="col">Fim planejado</th><th scope="col">Aberto em</th><th scope="col">Fechado em</th><th scope="col">Situação</th><th scope="col" class="n">Contadas</th><th scope="col" class="n">IPO</th><th scope="col" class="n">IDO</th><th scope="col" class="n">IDV</th><th scope="col">Ações</th></tr></thead>
      <tbody>{lista.map((c) => <LinhaCiclo key={c.id} c={c} temAberto={!!aberto} agir={agir} onEditar={(x) => setDialogo({ c: x })} />)}</tbody></table></div>}</section>
    {lote && <DialogoLote agir={agir} ciclos={ciclos} onFechar={() => setLote(false)} />}
    {dialogo && <DialogoCiclo key={dialogo.c?.id ?? "novo"} c={dialogo.c} sugestao={sugestao} agir={agir} onFechar={() => setDialogo(null)} />}
  </>;
}

function Momento({ data, hora, setData, setHora }: { data: string; hora: string; setData: (s: string) => void; setHora: (s: string) => void }) {
  return <><label>Data<input class="op-data" inputMode="numeric" placeholder="dd/mm/aaaa" value={data} onInput={(e) => setData(mascaraData((e.target as HTMLInputElement).value))} /></label><label>Hora<input class="op-hora" inputMode="numeric" placeholder="hh:mm" value={hora} onInput={(e) => setHora(mascaraHora((e.target as HTMLInputElement).value))} /></label></>;
}

/** Registra em lote a chegada ao ponto de apoio e ao laboratório. */
function Recebimento({ etapa, lista, pessoas, onMudou, setErro }: { etapa: "apoio" | "laboratorio"; lista: Palheta[]; pessoas: PessoaOperacao[]; onMudou: () => void; setErro: (s: string) => void }) {
  const a = agoraBR();
  const [bairro, setBairro] = useState(""), [resp, setResp] = useState(""), [outra, setOutra] = useState(false), [data, setData] = useState(a.data), [hora, setHora] = useState(a.hora), [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const visitadas = lista.filter((p) => p.situacao === "visitado" || p.fase === "recuperada");
  const falta = visitadas.filter((p) => (etapa === "apoio" ? !p.apoio_em : !p.laboratorio_em) && (!bairro || p.bairro === bairro));
  const bairros = [...new Set(visitadas.map((p) => p.bairro))].sort((x, y) => x.localeCompare(y, "pt-BR"));
  const alternar = (id: number) => setMarcadas((m) => { const n = new Set(m); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const salvar = (e: Event) => { e.preventDefault(); const quando = momentoISO(data, hora); if (!quando) { setErro("Informe data e hora válidas, sem estar no futuro."); return; } const quem = pessoas.find((y) => String(y.id) === resp); if (outra && !quem) { setErro("Selecione quem recebeu as palhetas."); return; } enviar(falta.filter((p) => marcadas.has(p.id)).map((p) => ({ palheta_id: p.id, tipo: "etapa", ocorrido_em: quando, dados: { etapa, ...(outra && quem ? { responsavel: quem.nome, responsavel_id: quem.id } : {}) } }))).then(() => { setMarcadas(new Set()); setErro(""); onMudou(); }).catch((x) => setErro(x.message)); };
  const qtd = falta.filter((p) => marcadas.has(p.id)).length;
  return <form class="cartao" onSubmit={salvar}><div class="op-cab"><div><h2>{num(falta.length, 0)} palhetas a receber {etapa === "apoio" ? "no ponto de apoio" : "no laboratório"}</h2><small>Marque as palhetas que chegaram {etapa === "apoio" ? "ao ponto de apoio" : "ao laboratório"}</small></div><button type="submit" class="primario" disabled={!qtd}>Registrar {qtd || ""} chegadas</button></div>
    <div class="op-campos"><label>Bairro<select value={bairro} onChange={(e) => setBairro((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{bairros.map((b) => <option key={b}>{b}</option>)}</select></label><Momento data={data} hora={hora} setData={setData} setHora={setHora} /><div class="rc-resp"><span>Recebido por</span>{outra ? <span class="rc-quem"><select aria-label="Quem recebeu" value={resp} onChange={(e) => setResp((e.target as HTMLSelectElement).value)}><option value="">Selecionar</option>{pessoas.filter((x) => (etapa === "apoio" ? ["gestor", "analista", "supervisor", "apoio"] : ["gestor", "analista", "supervisor", "laboratorio"]).includes(x.perfil)).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select><button type="button" class="rc-link" onClick={() => { setOutra(false); setResp(""); }}>Usar meu nome</button></span> : <span class="rc-quem"><b>{nomeAtual() ?? "Você"}</b><button type="button" class="rc-link" onClick={() => setOutra(true)}>Recebido por outra pessoa</button></span>}</div></div>
    {falta.length > 0 && <><label class="op-todas"><input type="checkbox" checked={qtd === falta.length} onChange={(e) => setMarcadas((e.target as HTMLInputElement).checked ? new Set(falta.map((p) => p.id)) : new Set())} />Marcar todas</label><div class="rolavel op-lista-check" tabIndex={0} role="region" aria-label="Palhetas a receber">{falta.map((p) => <label key={p.id}><input type="checkbox" checked={marcadas.has(p.id)} onChange={() => alternar(p.id)} /><b>{p.codigo}</b><span>{p.bairro} · {p.ds}{p.ciclo_origem ? ` · recuperada do ciclo ${p.ciclo_origem}` : ""}</span></label>)}</div></>}
  </form>;
}

function Laboratorio({ lista, pessoas, atipico, onMudou, setErro }: { lista: Palheta[]; pessoas: PessoaOperacao[]; atipico: number; onMudou: () => void; setErro: (s: string) => void }) {
  const a = agoraBR();
  useEffect(() => { const eu = pessoas.find((x) => x.perfil === "laboratorio" && x.id === pessoaAtualId()); if (eu) setTecnico((t) => t || eu.nome); }, [pessoas]);
  const [valores, setValores] = useState<Record<number, string>>({}), [tecnico, setTecnico] = useState(""), [data, setData] = useState(a.data), [hora, setHora] = useState(a.hora), [bairro, setBairro] = useState(""), [modo, setModo] = useState<"aguardando" | "recontar">("aguardando"), [codigo, setCodigo] = useState("");
  const noLab = lista.filter((p) => (p.situacao === "visitado" || p.fase === "recuperada") && (p.laboratorio_em || p.ovos !== null));
  const pendente = (p: Palheta) => p.ovos === null || !!p.devolucao;
  const bairros = [...new Set(noLab.map((p) => p.bairro))].sort((x, y) => x.localeCompare(y, "pt-BR"));
  const candidatas = noLab.filter((p) => (!bairro || p.bairro === bairro) && (modo === "aguardando" ? pendente(p) : !pendente(p) && p.contagens < 3));
  const termo = codigo.trim().toUpperCase(), alvo = termo ? candidatas.filter((p) => p.codigo.toUpperCase().includes(termo)) : candidatas;
  const novos = candidatas.filter((p) => (valores[p.id] ?? "") !== "");
  const invalido = novos.some((p) => !/^\d+$/.test(valores[p.id]));
  const salvar = (e: Event) => { e.preventDefault(); const quando = momentoISO(data, hora); if (!tecnico.trim()) { setErro("Informe o técnico que contou."); return; } if (!quando) { setErro("Informe data e hora válidas, sem estar no futuro."); return; } enviar(novos.map((p) => ({ palheta_id: p.id, tipo: "leitura", ocorrido_em: quando, dados: { ovos: Number(valores[p.id]), tecnico: tecnico.trim(), contagem: p.contagens + 1 } }))).then(() => { setValores({}); setErro(""); onMudou(); }).catch((x) => setErro(x.message)); };
  const proximo = (e: KeyboardEvent, i: number) => { if (e.key === "Enter") { e.preventDefault(); (document.getElementById(`ovos-${i + 1}`) as HTMLInputElement | null)?.focus(); } };
  return <form class="cartao" onSubmit={salvar}><div class="op-cab"><div><h2>{num(noLab.filter(pendente).length, 0)} palhetas aguardam contagem</h2><small>Enter vai para a próxima. A última contagem é a que vale, e as anteriores ficam no histórico. A partir de {num(atipico, 0)} ovos aparece alerta</small></div><button type="submit" class="primario" disabled={!novos.length || invalido}>Salvar {novos.length || ""} contagens</button></div>
    <div class="janelas pequena cf-vistas" role="group" aria-label="Palhetas da contagem">{([["aguardando", "Aguardando contagem", noLab.filter((p) => (!bairro || p.bairro === bairro) && pendente(p)).length], ["recontar", "Recontar (2ª ou 3ª)", noLab.filter((p) => (!bairro || p.bairro === bairro) && !pendente(p) && p.contagens < 3).length]] as const).map(([k, n, q]) => <button type="button" key={k} class={modo === k ? "ativo" : ""} aria-pressed={modo === k} onClick={() => { if (modo !== k) { setModo(k); setValores({}); } }}>{n} ({num(q, 0)})</button>)}</div>
    <div class="op-campos"><label>Buscar código<input class="lab-busca" placeholder="Código da OVT" autoComplete="off" value={codigo} onInput={(e) => setCodigo((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (document.getElementById("ovos-0") as HTMLInputElement | null)?.focus(); } }} /></label><label>Bairro<select value={bairro} onChange={(e) => setBairro((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{bairros.map((b) => <option key={b}>{b}</option>)}</select></label><label>Técnico<select required value={tecnico} onChange={(e) => setTecnico((e.target as HTMLSelectElement).value)}><option value="">Selecionar</option>{pessoas.filter((x) => x.perfil === "laboratorio").map((x) => <option key={x.id} value={x.nome}>{x.nome}</option>)}</select></label><Momento data={data} hora={hora} setData={setData} setHora={setHora} /></div>
    {!alvo.length ? <p class="vazio">{termo ? "Nenhuma palheta com esse código nesta lista." : modo === "aguardando" ? "Nenhuma palheta no laboratório aguardando. Registre a chegada em Recebimento." : "Nenhuma palheta disponível para recontagem."}</p> :
    <div class="rolavel op-edls" tabIndex={0} role="region" aria-label="Contagem"><table><caption class="sr-only">Contagem de ovos por palheta</caption><thead><tr><th scope="col">Armadilha</th><th scope="col">Bairro</th><th scope="col">Situação</th><th scope="col" class="n">Atual</th><th scope="col">Contagem</th><th scope="col" class="n">Ovos</th></tr></thead><tbody>{alvo.map((p, i) => { const v = valores[p.id] ?? ""; return <tr key={p.id}><td><b>{p.codigo}</b></td><td>{p.bairro}</td><td>{p.devolucao ? <span class="op-selo alerta">Devolvida: {p.devolucao}</span> : p.ovos === null ? "Aguardando" : "Lida"}{p.situacao === "recuperada" && <small class="op-obs">Recuperada{p.ciclo_origem ? ` do ciclo ${p.ciclo_origem}` : ""}, fora dos índices</small>}</td><td class="n">{p.ovos === null ? "—" : num(p.ovos, 0)}</td><td>{p.contagens + 1}ª</td><td class="n"><input id={`ovos-${i}`} class="op-ovos" inputMode="numeric" aria-label={`Ovos de ${p.codigo}, ${p.contagens + 1}ª contagem`} value={v} onInput={(e) => { const x = (e.target as HTMLInputElement).value; setValores((o) => ({ ...o, [p.id]: x })); }} onKeyDown={(e) => proximo(e, i)} />{v !== "" && Number(v) >= atipico && <small class="op-atipico">valor atípico</small>}</td></tr>; })}</tbody></table></div>}
  </form>;
}

function Conferencia({ lista, atipico, onMudou, setErro }: { lista: Palheta[]; atipico: number; onMudou: () => void; setErro: (s: string) => void }) {
  const [motivos, setMotivos] = useState<Record<number, string>>({}), [vista, setVista] = useState<"pendentes" | "conferidas">("pendentes"), [ocupado, setOcupado] = useState(false);
  const lidas = lista.filter((p) => p.ovos !== null && !p.devolucao).sort((a, b) => Number(b.ovos! >= atipico) - Number(a.ovos! >= atipico) || b.ovos! - a.ovos!);
  const pendentes = lidas.filter((p) => !p.conferida_em), conferidas = lidas.filter((p) => p.conferida_em), alertas = pendentes.filter((p) => p.ovos! >= atipico).length, semAlerta = pendentes.filter((p) => p.ovos! < atipico);
  const conferir = (l: Palheta[]) => { setOcupado(true); enviar(l.map((p) => ({ palheta_id: p.id, tipo: "conferencia", dados: {} }))).then(() => { setErro(""); onMudou(); }).catch((x) => setErro(x.message)).finally(() => setOcupado(false)); };
  if (!lidas.length) return <section class="cartao"><p class="vazio">Nenhuma contagem para conferir.</p></section>;
  const linhas = vista === "pendentes" ? pendentes : conferidas;
  return <section class="cartao"><div class="op-cab"><div><h2>{!pendentes.length ? "Todas as contagens foram conferidas" : alertas ? `${alertas} ${alertas === 1 ? "contagem atípica pede" : "contagens atípicas pedem"} conferência` : `${pendentes.length} ${pendentes.length === 1 ? "contagem aguarda" : "contagens aguardam"} conferência`}<Dica termo="atipica" /></h2><small>Maiores valores primeiro. Devolver exige motivo e volta a palheta para o laboratório</small></div>{semAlerta.length > 0 && <button type="button" class="primario" disabled={ocupado} onClick={() => conferir(semAlerta)}>Conferir {semAlerta.length} sem alerta</button>}</div>
    <div class="janelas pequena cf-vistas" role="group" aria-label="Contagens"><button type="button" class={vista === "pendentes" ? "ativo" : ""} aria-pressed={vista === "pendentes"} onClick={() => setVista("pendentes")}>A conferir ({pendentes.length})</button><button type="button" class={vista === "conferidas" ? "ativo" : ""} aria-pressed={vista === "conferidas"} onClick={() => setVista("conferidas")}>Conferidas ({conferidas.length})</button></div>
    {!linhas.length ? <p class="vazio">{vista === "pendentes" ? "Nenhuma contagem a conferir." : "Nenhuma contagem conferida ainda."}</p> : <div class="rolavel" tabIndex={0} role="region" aria-label="Conferência"><table><caption class="sr-only">Leituras para conferência</caption><thead><tr><th scope="col">Armadilha</th><th scope="col">Bairro</th><th scope="col" class="n">Ovos</th><th scope="col">{vista === "pendentes" ? "Conferir" : "Conferida por"}</th><th scope="col">Devolver</th></tr></thead><tbody>{linhas.map((p) => <tr key={p.id}><td><b>{p.codigo}</b></td><td>{p.bairro}</td><td class="n">{num(p.ovos, 0)}{p.ovos! >= atipico && <small class="op-atipico">atípico</small>}</td><td>{vista === "pendentes" ? <button type="button" class="cf-ok" disabled={ocupado} aria-label={`Marcar ${p.codigo} como conferida`} onClick={() => conferir([p])}>Conferido</button> : <small>{p.conferida_por} · {dataHoraBR(p.conferida_em!)}</small>}</td><td><form class="op-linha" onSubmit={(e) => { e.preventDefault(); enviar([{ palheta_id: p.id, tipo: "devolucao", dados: { motivo: motivos[p.id] } }]).then(() => { setErro(""); onMudou(); }).catch((x) => setErro(x.message)); }}><input required aria-label={`Motivo para devolver ${p.codigo}`} placeholder="Motivo" value={motivos[p.id] ?? ""} onInput={(e) => { const x = (e.target as HTMLInputElement).value; setMotivos((a) => ({ ...a, [p.id]: x })); }} /><button type="submit">Devolver</button></form></td></tr>)}</tbody></table></div>}</section>;
}
function Pendencias({ lista, anteriores, onMudou, setErro }: { lista: Palheta[]; anteriores: Palheta[]; onMudou: () => void; setErro: (s: string) => void }) {
  const conflitos = lista.filter((p) => p.conflito), enderecos = lista.filter((p) => p.endereco_novo && !p.endereco_resolvido);
  const resolver = (p: Palheta, situacao: string) => enviar([{ palheta_id: p.id, tipo: "visita", dados: { situacao, resolucao: true } }]).then(() => { setErro(""); onMudou(); }).catch((x) => setErro(x.message));
  const decidirEndereco = (p: Palheta, decisao: "atualizado" | "descartado") => enviar([{ palheta_id: p.id, tipo: "endereco", dados: { decisao, endereco_informado: p.endereco_novo } }]).then(() => { setErro(""); onMudou(); }).catch((x) => setErro(x.message));
  return <>
    <p class="sub op-pend-intro">Aqui ficam só os registros que pedem uma decisão. As palhetas ainda sem visita aparecem no Andamento.</p>
    <section class="cartao"><h2>{conflitos.length ? `${conflitos.length} palhetas têm registros divergentes` : "Nenhum conflito de registro"}<Dica termo="conflito" /></h2><small>Nada é sobrescrito. A decisão entra como novo registro</small>
      {conflitos.map((p) => <div class="op-conflito" key={p.id}><b>{p.codigo}</b><span>{p.bairro}</span><label>Situação correta <select value="" onChange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) resolver(p, v); }}><option value="">Escolher</option>{Object.entries(SITUACAO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label></div>)}</section>
    {anteriores.length > 0 && <section class="cartao"><h2>{num(anteriores.length, 0)} palhetas do ciclo {anteriores[0].ciclo_origem} podem ser recuperadas</h2><small>O agente vê a armadilha marcada na Rota do app. O resgate volta para o ciclo de origem e fica fora dos índices</small><p class="sub">{anteriores.slice(0, 12).map((p) => p.codigo).join(", ")}{anteriores.length > 12 ? ` e mais ${num(anteriores.length - 12, 0)}` : ""}</p></section>}
    <section class="cartao"><h2>{enderecos.length ? `${enderecos.length} ${enderecos.length === 1 ? "mudança de endereço a conferir" : "mudanças de endereço a conferir"}` : "Nenhuma mudança de endereço a conferir"}</h2><small>Confira e atualize o cadastro da OVT, ou descarte se a informação não procede. A decisão fica registrada</small>
      {enderecos.map((p) => <div class="op-conflito op-endereco" key={p.id}><b>{p.codigo}</b><span>{p.logradouro}{p.numero ? `, ${p.numero}` : ""} → <i>{p.endereco_novo}</i></span>
        <span class="op-acoes"><a class="botao" href={`#cadastro-ovt/${encodeURIComponent(p.codigo)}`}>Abrir no cadastro</a><button type="button" onClick={() => decidirEndereco(p, "atualizado")}>Cadastro atualizado</button><button type="button" onClick={() => { if (confirm(`Descartar a mudança de endereço informada para ${p.codigo}?`)) decidirEndereco(p, "descartado"); }}>Descartar</button></span></div>)}</section>
  </>;
}

const CAB_FICHA = <div class="ficha-org"><b>Prefeitura do Recife</b><span>Secretaria de Saúde</span><span>Secretaria Executiva de Vigilância à Saúde</span><span>Programa de Saúde Ambiental</span></div>;

/** O cadastro costuma trazer o número junto do logradouro. Separa só para exibir na ficha. */
const separarEndereco = (p: Palheta) => { if (p.numero) return [p.logradouro, p.numero]; const m = /^(.*?),\s*(S\/N|\d+[A-Za-z-]*)\s*$/i.exec(p.logradouro ?? ""); return m ? [m[1], m[2]] : [p.logradouro, ""]; };

/** Mesma estrutura da Ficha OVT e da Ficha de Recuperação da GEVACZ. */
function Fichas({ ciclo, lista, bairro, tipo }: { ciclo: Ciclo; lista: Palheta[]; bairro: string; tipo: "ovt" | "recuperacao" }) {
  const l = lista.filter((p) => p.bairro === bairro);
  if (!l.length) return null;
  if (tipo === "recuperacao") return <div class="fichas"><section class="ficha"><header>{CAB_FICHA}<div class="ficha-id"><span>Distrito Sanitário: <b>{l[0].ds}</b></span><span>Bairro: <b>{bairro}</b></span></div></header>
    <h3>Ficha de Recuperação do Monitoramento do <i>Aedes spp.</i> por Ovitrampas</h3>
    <table><caption class="sr-only">Ficha de recuperação de {bairro}</caption><thead><tr>{["Nº de ordem", "Data do recolhimento", "Identificador da armadilha", "Ciclo", "QT", "Logradouro", "Nº do imóvel", "Tipo do imóvel", "Visitado", "Nº ovos de Aedes"].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{Array.from({ length: 9 }, (_, i) => <tr key={i}><td>{i + 1}</td>{Array.from({ length: 9 }, (_, k) => <td key={k} />)}</tr>)}<tr><td colSpan={9} class="dir">Total</td><td /></tr></tbody></table>
    <table class="rodape"><tbody><tr><th scope="row">Matrícula</th><td /><th scope="row">Supervisor</th><td /><th scope="row">Data da contagem</th><td>___/___</td><th scope="row">Laboratorista</th><td /></tr></tbody></table><p class="centro"><b>Identificador = letras e números</b></p></section></div>;
  return <div class="fichas"><section class="ficha"><header>{CAB_FICHA}<div class="ficha-id"><b>Ciclo {String(ciclo.numero).padStart(2, "0")}</b><span>Bairro: <b>{bairro} - {l[0].ds}</b></span><span>Supervisor: ______________ Mat.: _________ <b>{ciclo.ano}</b></span></div></header>
    <h3>Ficha de Monitoramento do <i>Aedes spp.</i> por Ovitrampas</h3>
    <table><caption class="sr-only">Ficha de {bairro}</caption><thead><tr>{["Nº de ordem", "Data da visita", "Identif. da armadilha", "QT", "Logradouro", "Número do imóvel", "Tipo do imóvel", "Visitado", "Fechado", "Recusado", "Observações", "Ciclo recuperado", "Nº de ovos de Aedes"].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
      <tbody>{l.map((p) => <tr key={p.id}><td>{p.ordem}</td><td /><td><b>{p.codigo}</b></td><td>{p.quarteirao}</td><td>{separarEndereco(p)[0]}</td><td>{separarEndereco(p)[1]}</td><td>{p.tipo_imovel}</td><td /><td /><td /><td /><td /><td /></tr>)}<tr><td colSpan={12} class="dir">Total</td><td /></tr></tbody></table>
    <table class="alteracoes"><caption>Alterações de Endereços</caption><tbody>{[1, 2, 3, 4].map((i) => <tr key={i}><td>{i}</td>{Array.from({ length: 12 }, (_, k) => <td key={k} />)}</tr>)}</tbody></table>
    <table class="rodape"><tbody><tr><th scope="row">Distrito Sanitário</th><td>{l[0].ds}</td><th scope="row">Matrícula</th><td /><th scope="row">Nome do agente</th><td /><th scope="row">Data da contagem</th><td>___/___</td><th scope="row">Laboratorista</th><td /></tr></tbody></table>
    <p class="centro">Observações: 1-OVT seca · 2-OVT extraviada · 3-Palheta extraviada · 4-Palheta recuperada</p></section></div>;
}

type LocalEdl = { id: number; categoria: string; tipo_local: string | null; bairro: string | null; ds: string; quantidade: number | null; endereco: string | null; numero: string | null; lat: number | null; lon: number | null; ultima_visita: string | null; agua: string | null; tela_trocada: boolean | null; ultima_tentativa: string | null; ultimo_resultado: string | null };
const CATEGORIA = NOME_EDL;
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

/** Prazo opcional: 0 significa sem prazo, e nenhum local é classificado como atrasado. */
function PrazoEdl({ prazo, onSalvo, setErro }: { prazo: number | null; onSalvo: (p: number | null) => void; setErro: (s: string) => void }) {
  const [dias, setDias] = useState(String(prazo ?? 0)), [msg, setMsg] = useState(""), [salvando, setSalvando] = useState(false);
  useEffect(() => { setDias(String(prazo ?? 0)); }, [prazo]);
  const n = Number(dias), valido = dias.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 365, mudou = n !== (prazo ?? 0);
  const salvar = async (e: Event) => {
    e.preventDefault(); if (!valido || !mudou || salvando) return;
    setMsg(""); setErro(""); setSalvando(true);
    try { await enviarApi("/api/v1/configuracoes/edl-prazo", "PUT", { prazo_dias: n || null }); onSalvo(n || null); setMsg("Salvo."); }
    catch (x) { setErro((x as Error).message); } finally { setSalvando(false); }
  };
  return <form class="prazo-edl" onSubmit={salvar}>
    <label for="prazo-edl-dias">Prazo de manutenção</label>
    <input id="prazo-edl-dias" type="number" min={0} max={365} step={1} value={dias} onInput={(e) => { setDias((e.target as HTMLInputElement).value); setMsg(""); }} />
    <span>dias · 0 = sem prazo</span><Dica termo="prazo_edl" />
    {mudou && valido && <button type="submit" class="primario" disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button>}
    {!valido && <span role="alert">Use de 0 a 365.</span>}
    <span role="status">{msg}</span>
  </form>;
}

/** O prazo é opcional: desligado, o painel só mostra há quanto tempo cada local foi visitado. */
function DialogoEdl({ x, pessoas, onFechar, onSalvo }: { x: LocalEdl; pessoas: PessoaOperacao[]; onFechar: () => void; onSalvo: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null), id = useRef(novoId()), inicial = x.quantidade ?? 0, hoje = agoraBR().data;
  const [agenteId, setAgenteId] = useState(() => String(pessoas.find((p) => p.perfil === "agente" && p.id === pessoaAtualId())?.id ?? "")), [data, setData] = useState(hoje), [res, setRes] = useState("realizada"), [qtd, setQtd] = useState(String(inicial)), [agua, setAgua] = useState(""), [tela, setTela] = useState(""), [obs, setObs] = useState(""), [msg, setMsg] = useState(""), [salvando, setSalvando] = useState(false);
  useEffect(() => { caixa.current?.showModal(); }, []);
  const agentes = pessoas.filter((p) => p.perfil === "agente"), n = Number(qtd);
  const passo = (d: number) => setQtd(String(Math.min(999, Math.max(0, (Math.trunc(n) || 0) + d))));
  const salvar = async (e: Event) => {
    e.preventDefault(); setMsg("");
    const agente = agentes.find((p) => String(p.id) === agenteId), a = agoraBR(), quando = momentoISO(data, data === a.data ? a.hora : "12:00");
    if (!agente) { setMsg("Selecione o agente."); return; }
    if (!quando) { setMsg("Informe uma data válida, sem estar no futuro."); return; }
    if (res === "realizada" && (qtd.trim() === "" || !Number.isInteger(n) || n < 0 || n > 999)) { setMsg("Informe uma quantidade de 0 a 999."); return; }
    const dados: Record<string, unknown> = { resultado: res, origem: "ficha_papel", agente_id: agente.id, agente: agente.nome, ...(obs.trim() ? { observacao: obs.trim() } : {}) };
    if (res === "realizada") { if (agua) dados.agua = agua; if (tela) dados.tela_trocada = tela === "sim"; if (n !== inicial) dados.quantidade = n; }
    setSalvando(true);
    try { await enviar([{ id: id.current, edl_ponto_id: x.id, tipo: "edl_visita", ocorrido_em: quando, dados }]); onSalvo(); caixa.current?.close(); }
    catch (f) { setMsg((f as Error).message); } finally { setSalvando(false); }
  };
  return <dialog ref={caixa} class="op-dialogo" aria-labelledby="edl-ficha-t" onClose={onFechar}><form onSubmit={salvar}>
    <header><h2 id="edl-ficha-t">Ficha da EDL</h2><button type="button" aria-label="Fechar" onClick={() => caixa.current?.close()}>×</button></header>
    <p class="sub">{CATEGORIA[x.categoria] ?? x.categoria} · {x.endereco ?? "Sem endereço"}{x.numero ? `, ${x.numero}` : ""} · {x.bairro ?? "—"} · {x.ds}</p>
    <div class="op-dialogo-campos">
      <label>Agente<select required value={agenteId} onChange={(e) => setAgenteId((e.target as HTMLSelectElement).value)}><option value="">Selecionar</option>{agentes.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}</select></label>
      <label>Data da visita<input inputMode="numeric" maxLength={10} placeholder="dd/mm/aaaa" value={data} onInput={(e) => setData(mascaraData((e.target as HTMLInputElement).value))} /></label>
      <label class="largo">Resultado<select value={res} onChange={(e) => setRes((e.target as HTMLSelectElement).value)}>{Object.entries(RESULTADO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {res === "realizada" && <><div class="largo edl-qtd"><span id="edl-qtd-t">Quantidade de EDLs</span><div role="group" aria-labelledby="edl-qtd-t"><button type="button" aria-label="Diminuir quantidade" onClick={() => passo(-1)}>−</button><input aria-label="Quantidade de EDLs" inputMode="numeric" maxLength={3} value={qtd} onInput={(e) => setQtd((e.target as HTMLInputElement).value.replace(/\D/g, ""))} /><button type="button" aria-label="Aumentar quantidade" onClick={() => passo(1)}>+</button></div>{n !== inicial && <small>Antes: {inicial}</small>}</div>
      <label>Nível da água<select value={agua} onChange={(e) => setAgua((e.target as HTMLSelectElement).value)}><option value="">Não informado</option><option value="ok">Ok</option><option value="baixa">Baixa</option><option value="seca">Seca</option></select></label>
      <label>Tela com larvicida<select value={tela} onChange={(e) => setTela((e.target as HTMLSelectElement).value)}><option value="">Não informado</option><option value="sim">Trocada</option><option value="nao">Mantida</option></select></label></>}
      <label class="largo">Observação<input maxLength={200} value={obs} onInput={(e) => setObs((e.target as HTMLInputElement).value)} /></label>
    </div>
    {msg && <p class="alerta" role="alert">{msg}</p>}
    <div class="op-botoes"><button type="submit" class="primario" disabled={salvando}>{salvando ? "Salvando…" : "Salvar ficha"}</button><button type="button" onClick={() => caixa.current?.close()}>Cancelar</button></div>
  </form></dialog>;
}

function VisitasEdl({ pessoas, setErro }: { pessoas: PessoaOperacao[]; setErro: (s: string) => void }) {
  const [l, setL] = useState<LocalEdl[] | null>(null);
  const [ds, setDs] = useState("");
  const [ordem, setOrdem] = useState<{ c: Coluna; asc: boolean }>({ c: "visita", asc: true });
  const [noMapa, setNoMapa] = useState<LocalEdl | null>(null), [ficha, setFicha] = useState<LocalEdl | null>(null), [versaoEdl, setVersaoEdl] = useState(0);
  const [prazo, setPrazo] = useState<number | null>(null);
  useEffect(() => { let vivo = true; api<{ edl_prazo_dias: number | null }>("/api/v1/configuracoes").then((x) => { if (vivo) setPrazo(x.edl_prazo_dias); }).catch(() => { if (vivo) setPrazo(null); }); return () => { vivo = false; }; }, []);
  useEffect(() => { let vivo = true; chamar<LocalEdl[]>("/edls").then((x) => { if (vivo) setL(x); }).catch((e) => setErro(e.message)); return () => { vivo = false; }; }, [versaoEdl]);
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
  return <>{pode("config") && <PrazoEdl prazo={prazo} onSalvo={setPrazo} setErro={setErro} />}<section class="cartao"><div class="op-cab"><div><h2>{sem ? `${num(sem, 0)} de ${num(filtrada.length, 0)} locais ainda não têm visita registrada` : `Todos os ${num(filtrada.length, 0)} locais têm visita registrada`}</h2><small>{antiga ? `A visita mais antiga foi há ${num(diasDesde(antiga.ultima_visita!), 0)} dias. ` : ""}Clique nos títulos para ordenar</small></div>
    <label class="op-filtro">Distrito <select value={ds} onChange={(e) => setDs((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{[...new Set(l.map((x) => x.ds))].sort((a, b) => dsNum(a) - dsNum(b)).map((d) => <option key={d}>{d}</option>)}</select></label></div>
    <div class="rolavel op-edls" tabIndex={0} role="region" aria-label="Locais de EDL"><table><caption class="sr-only">Última visita por local de EDL</caption><thead><tr><Cab c="local" n="Local" /><Cab c="bairro" n="Bairro" /><Cab c="ds" n="Distrito Sanitário" /><Cab c="tipo" n="Tipo" /><Cab c="edls" n="EDLs" cl="n" /><Cab c="visita" n="Última visita" /><th scope="col">Registro</th><th scope="col">Mapa</th>{pode("digitar") && <th scope="col">Ficha</th>}</tr></thead>
      <tbody>{lista.map((x) => <tr key={x.id}><td>{x.endereco ?? "Sem endereço"}{x.numero ? `, ${x.numero}` : ""}</td><td>{x.bairro ?? "—"}</td><td>{x.ds}</td><td class="op-tipo"><SimboloEdl chave={x.categoria} /> {CATEGORIA[x.categoria] ?? x.categoria}</td><td class="n">{num(x.quantidade, 0)}</td><td>{x.ultima_visita ? <><b>{dataBR(x.ultima_visita)}</b> <small>há {num(diasDesde(x.ultima_visita), 0)} dias</small>{prazo !== null && diasDesde(x.ultima_visita) > prazo && <> <span class="op-selo alerta">Acima do prazo</span></>}</> : <span class="op-selo alerta">Sem visita registrada</span>}</td><td>{x.ultimo_resultado && x.ultimo_resultado !== "realizada" ? `Última tentativa: ${RESULTADO[x.ultimo_resultado]}` : [x.agua && AGUA[x.agua], x.tela_trocada === true ? "Tela trocada" : x.tela_trocada === false ? "Tela mantida" : ""].filter(Boolean).join(" · ") || "—"}</td><td>{x.lat === null ? <small>Sem posição</small> : <button type="button" class="op-ver" aria-label={`Ver ${x.endereco ?? "local"} no mapa`} onClick={() => setNoMapa(x)}>Ver</button>}</td>{pode("digitar") && <td><button type="button" class="op-ver" aria-label={`Digitar ficha de ${x.endereco ?? "local"}`} onClick={() => setFicha(x)}>Digitar</button></td>}</tr>)}</tbody></table></div>
    {noMapa && <MapaLocal key={noMapa.id} x={noMapa} onFechar={() => setNoMapa(null)} />}{ficha && <DialogoEdl key={ficha.id} x={ficha} pessoas={pessoas} onFechar={() => setFicha(null)} onSalvo={() => setVersaoEdl((v) => v + 1)} />}</section></>;
}

function DialogoFichas({ lista, onFechar, onImprimir }: { lista: Palheta[]; onFechar: () => void; onImprimir: (bairros: string[], tipo: "ovt" | "recuperacao") => void }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [tipo, setTipo] = useState<"ovt" | "recuperacao">("ovt"), [ds, setDs] = useState(""), [bairro, setBairro] = useState("");
  useEffect(() => { caixa.current?.showModal(); }, []);
  const ordemDs = (s: string) => ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"].indexOf(s.replace("DS ", ""));
  const dss = [...new Set(lista.map((p) => p.ds))].sort((a, b) => ordemDs(a) - ordemDs(b));
  const bairros = [...new Set(lista.filter((p) => !ds || p.ds === ds).map((p) => p.bairro))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const escolhidos = bairro ? [bairro] : bairros;
  const qtd = lista.filter((p) => escolhidos.includes(p.bairro)).length;
  return <dialog ref={caixa} class="op-dialogo" aria-labelledby="titulo-fichas" onClose={onFechar}><form onSubmit={(e) => { e.preventDefault(); caixa.current?.close(); onImprimir(escolhidos, tipo); }}>
    <header><h2 id="titulo-fichas">Imprimir fichas</h2><button type="button" aria-label="Fechar" onClick={() => caixa.current?.close()}>×</button></header>
    <div class="op-dialogo-campos"><label class="largo">Ficha<select value={tipo} onChange={(e) => setTipo((e.target as HTMLSelectElement).value as any)}><option value="ovt">Ficha OVT</option><option value="recuperacao">Ficha de Recuperação</option></select></label>
      <label>Distrito<select value={ds} onChange={(e) => { setDs((e.target as HTMLSelectElement).value); setBairro(""); }}><option value="">Todos</option>{dss.map((d) => <option key={d}>{d}</option>)}</select></label>
      <label>Bairro<select value={bairro} onChange={(e) => setBairro((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{bairros.map((b) => <option key={b}>{b}</option>)}</select></label></div>
    <p class="sub">{escolhidos.length === 1 ? escolhidos[0] : `${num(escolhidos.length, 0)} bairros`}{tipo === "ovt" ? `, ${num(qtd, 0)} armadilhas` : ", uma ficha em branco por bairro"}.</p>
    <div class="op-botoes"><button type="submit" class="primario">Imprimir</button><button type="button" onClick={() => caixa.current?.close()}>Cancelar</button></div>
  </form></dialog>;
}

const TITULOS: Record<TelaOperacao, string> = { painel: "Painel do ciclo", rotas: "Painel do ciclo", historico: "Painel do ciclo", digitar: "Digitar fichas", apoio: "Recebimento", recebimento: "Recebimento", ciclos: "Painel do ciclo", laboratorio: "Laboratório", conferencia: "Laboratório", pendencias: "Painel do ciclo", manutencao: "Manutenção de EDLs" };

/** Telas de trabalho da demonstração. Usam dados fictícios e não alimentam os painéis. */
const INTERVALO_PAINEL = 30000;
const ABAS_PAINEL: [TelaOperacao, string, string[]][] = [["painel", "Andamento", ["operacao_ver"]], ["pendencias", "Pendências", ["pendencias", "pendencias_ver"]], ["rotas", "Rotas", ["rotas", "rotas_ver"]], ["ciclos", "Ciclos", ["ciclos"]], ["historico", "Histórico", ["operacao_ver", "ciclos", "paineis"]]];
const ABAS_RECEBIMENTO: [TelaOperacao, string, string[]][] = [["apoio", "Ponto de apoio", ["apoio"]], ["recebimento", "Laboratório", ["laboratorio"]]];
const ABAS_LAB: [TelaOperacao, string, string[]][] = [["laboratorio", "Contagem", ["laboratorio"]], ["conferencia", "Conferência", ["conferencia", "conferencia_ver"]]];

export default function OperacaoDemo({ tela }: { tela: TelaOperacao }) {
  const [estado, setEstado] = useState<{ atipico: number; ciclos: Ciclo[] } | null>(null);
  const [lista, setLista] = useState<Palheta[]>([]);
  const [rec, setRec] = useState<{ pendentes: Palheta[]; recuperadas: Palheta[] }>({ pendentes: [], recuperadas: [] });
  const [erro, setErro] = useState("");
  const [versao, setVersao] = useState(0);
  const [dialogoFicha, setDialogoFicha] = useState(false);
  const [pessoas, setPessoas] = useState<PessoaOperacao[]>([]);
  useEffect(() => { if (!pode("digitar", "laboratorio")) return; let vivo = true; chamar<PessoaOperacao[]>("/pessoas").then((x) => { if (vivo) setPessoas(x); }).catch(() => { if (vivo) setPessoas([]); }); return () => { vivo = false; }; }, [tela]);
  const [impressao, setImpressao] = useState<{ bairros: string[]; tipo: "ovt" | "recuperacao" } | null>(null);
  const mudou = () => setVersao((v) => v + 1);
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null), [semConexao, setSemConexao] = useState(false), [buscando, setBuscando] = useState(false);
  const pedido = useRef(0);
  const carregar = async (automatico: boolean) => {
    const n = ++pedido.current;
    setBuscando(true);
    try {
      const e = await chamar<{ atipico: number; ciclos: Ciclo[] }>("/estado");
      const c = e.ciclos.find((x) => x.status === "aberto");
      const [p, r] = await Promise.all([c ? chamar<Palheta[]>(`/ciclos/${c.id}/palhetas`) : Promise.resolve([] as Palheta[]), chamar<{ pendentes: Palheta[]; recuperadas: Palheta[] }>("/recuperacoes")]);
      if (n !== pedido.current) return;
      setEstado(e); setRec(r); setAtualizadoEm(new Date()); setSemConexao(false);
      setLista((atual) => (JSON.stringify(atual) === JSON.stringify(p) ? atual : p)); // Sem mudança, o mapa não é redesenhado.
    } catch (x) {
      if (n !== pedido.current) return;
      setSemConexao(true);
      if (!automatico) setErro((x as Error).message);
    } finally {
      if (n === pedido.current) setBuscando(false);
    }
  };
  useEffect(() => { carregar(false); return () => { pedido.current++; }; }, [versao, tela]);
  useEffect(() => {
    if (tela !== "painel") return;
    const atualizar = () => { if (!document.hidden) carregar(true); };
    const t = setInterval(atualizar, INTERVALO_PAINEL);
    document.addEventListener("visibilitychange", atualizar);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", atualizar); };
  }, [tela]);
  const cicloAberto = estado?.ciclos.find((c) => c.status === "aberto"), aberto = !!cicloAberto;
  const abasArea = [ABAS_LAB, ABAS_RECEBIMENTO, ABAS_PAINEL].find((l) => l.some((a) => a[0] === tela && pode(...a[2])) && l.filter((a) => pode(...a[2])).length > 1) ?? null;
  const conflitos = lista.filter((p) => p.conflito).length, qtdPendencias = conflitos + rec.pendentes.length + lista.filter((p) => p.endereco_novo && !p.endereco_resolvido).length;
  const visitante = !!sessao()?.visitante;
  // Andamento, rotas e histórico seguem com filtros; o servidor recusa qualquer gravação do visitante.
  const soLeitura = (visitante && !["painel", "rotas", "historico"].includes(tela)) || (tela === "conferencia" && !pode("conferencia")) || (tela === "pendencias" && !pode("pendencias"));
  return <div class="pagina vigilancia operacao-demo">
    <header><p class="vig-sobre">Operação do ciclo</p><h1>{TITULOS[tela]}<AjudaLink /></h1></header>
    {abasArea && <nav class="clima-abas lab-abas" aria-label="Etapas da área">{abasArea.filter(([, , c]) => pode(...c)).map(([k, n]) => <a key={k} href={`#${k}`} class={tela === k ? "ativa" : ""} aria-current={tela === k ? "page" : undefined}>{n}{k === "pendencias" && qtdPendencias ? ` (${num(qtdPendencias, 0)})` : ""}</a>)}</nav>}
    {sessao()?.distritos_limitados && <p class="op-distrito" role="status">Você está vendo só <b>{sessao()!.distritos_limitados!.join(", ") || "nenhum distrito"}</b>.</p>}
    <p class="op-demo-aviso" role="note">{visitante ? <><b>Visitante.</b> Só visualização, com número do imóvel oculto e posição aproximada.</> : sessao()?.painel_so_leitura ? <><b>Demonstração.</b> Navegue e clique à vontade: o painel não grava nada. Só o app de campo registra, em tempo real. Número do imóvel oculto e posição aproximada.</> : sessao()?.mascarado ? <><b>Conta administradora, visão de Gestor.</b> Grava de verdade. Número do imóvel oculto e posição aproximada.</> : sessao()?.sem_login ? <><b>Uso local, sem login.</b> Mostra endereços reais. Encerrar um ciclo publica as contagens nos indicadores oficiais.</> : <><b>Conta administradora.</b> Mostra endereços reais. Encerrar um ciclo publica as contagens nos indicadores oficiais.</>}</p>
    {erro && <p class="alerta" role="alert">{erro}</p>}
    {tela === "painel" && conflitos > 0 && pode("pendencias", "pendencias_ver") && <p class="op-alerta" role="status"><i aria-hidden="true">!</i><span>{num(conflitos, 0)} {conflitos === 1 ? "palheta tem registros divergentes" : "palhetas têm registros divergentes"}. <a href="#pendencias">Ver pendências</a></span></p>}
    {tela === "painel" && cicloAberto && atualizadoEm && <div class="op-atualizacao"><span class={semConexao ? "falha" : ""} role={semConexao ? "alert" : undefined}>{semConexao ? `Sem conexão. Mostrando os dados de ${atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.` : `Atualizado às ${atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} · atualiza a cada 30 segundos`}</span><button type="button" disabled={buscando} onClick={() => carregar(false)}>{buscando ? "Atualizando…" : "Atualizar agora"}</button>{pode("ciclos") && !visitante && <a class="botao op-encerrar-botao" href="#ciclos/encerrar">Encerrar ciclo {cicloAberto.numero}</a>}</div>}
    <fieldset class="op-leitura" disabled={soLeitura}>{soLeitura && <p class="op-so-leitura" role="note">{visitante ? "Visitante: esta tela está só para visualização." : "Seu perfil pode ver esta tela, mas não alterar."}</p>}
    {!estado ? <p class="vazio" role="status">Carregando…</p> : tela === "rotas" ? <Rotas /> : tela === "digitar" ? (cicloAberto ? <DigitarFichas lista={lista} pendentes={rec.pendentes} pessoas={pessoas} ciclo={cicloAberto} onMudou={mudou} setErro={setErro} /> : <p class="vazio">Abra um ciclo para digitar as fichas.</p>) : tela === "manutencao" ? <VisitasEdl pessoas={pessoas} setErro={setErro} /> : tela === "painel" ? (cicloAberto ? <PainelCiclo atualizacao={atualizadoEm?.getTime() ?? 0} lista={lista} titulo={`Ciclo ${cicloAberto.numero} de ${cicloAberto.ano}`} /> : <section class="cartao"><p class="vazio">Nenhum ciclo aberto. <a href="#ciclos">Abrir um ciclo</a></p></section>) : (tela === "recebimento" || tela === "apoio") ? (aberto ? <Recebimento key={tela} etapa={tela === "apoio" ? "apoio" : "laboratorio"} pessoas={pessoas} lista={[...lista, ...rec.recuperadas]} onMudou={mudou} setErro={setErro} /> : <section class="cartao"><p class="vazio">Nenhum ciclo aberto. <a href="#ciclos">Abrir um ciclo</a></p></section>) : tela === "historico" ? <Historico ciclos={estado.ciclos} /> : tela === "ciclos" ? <Ciclos ciclos={estado.ciclos} palhetas={lista} onMudou={mudou} setErro={setErro} onImprimir={() => setDialogoFicha(true)} /> : !aberto ? <section class="cartao"><p class="vazio">Nenhum ciclo aberto. <a href="#ciclos">Abrir um ciclo</a></p></section> : tela === "laboratorio" ? <Laboratorio pessoas={pessoas} lista={[...lista, ...rec.recuperadas]} atipico={estado.atipico} onMudou={mudou} setErro={setErro} /> : tela === "conferencia" ? <Conferencia lista={lista} atipico={estado.atipico} onMudou={mudou} setErro={setErro} /> : <Pendencias lista={lista} anteriores={rec.pendentes} onMudou={mudou} setErro={setErro} />}
    </fieldset>
    {tela === "ciclos" && cicloAberto && dialogoFicha && <DialogoFichas lista={lista} onFechar={() => setDialogoFicha(false)} onImprimir={(b, x) => { setImpressao({ bairros: b, tipo: x }); setTimeout(() => print(), 60); }} />}
    {tela === "ciclos" && cicloAberto && impressao?.bairros.map((b) => <Fichas key={b} ciclo={cicloAberto} lista={lista} bairro={b} tipo={impressao.tipo} />)}
  </div>;
}
