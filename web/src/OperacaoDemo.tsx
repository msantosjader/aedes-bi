import { useEffect, useState } from "preact/hooks";
import { dataBR, num } from "./api";

type Ciclo = { id: number; ano: number; numero: number; instalacao: string; coleta: string; status: "aberto" | "fechado" | "descartado"; versao: number; palhetas: number; visitadas: number; lidas: number; completas: number; conflitos: number; devolvidas: number; resultado: { examinadas: number; positivas: number; ovos: number; ipo: number | null; ido: number | null; idv: number | null } | null };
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

function Ciclos({ ciclos, onMudou, setErro }: { ciclos: Ciclo[]; onMudou: () => void; setErro: (s: string) => void }) {
  const [motivo, setMotivo] = useState("");
  const aberto = ciclos.find((c) => c.status === "aberto");
  const agir = (f: () => Promise<unknown>) => f().then(() => { setErro(""); setMotivo(""); onMudou(); }).catch((e) => setErro(e.message));
  return <>
    <section class="cartao op-acao">
      {aberto ? <><div><h2>Ciclo {aberto.numero} de {aberto.ano} aberto</h2><small>Instalação em {dataBR(aberto.instalacao)}, coleta prevista em {dataBR(aberto.coleta)}. Versão {aberto.versao}</small></div>
        <div class="op-etapas">{[["Visitadas", aberto.visitadas], ["Lidas", aberto.lidas], ["Completas", aberto.completas]].map(([n, v]) => <div key={n as string}><span>{n}</span><b>{num(v as number, 0)} de {num(aberto.palhetas, 0)}</b><i><u style={{ width: `${((v as number) * 100) / Math.max(aberto.palhetas, 1)}%` }} /></i></div>)}</div>
        <div class="op-botoes"><a class="botao" href="/campo">Abrir app de campo</a><a class="botao" href="#laboratorio">Laboratório</a><button type="button" class="primario" disabled={aberto.completas < aberto.palhetas} onClick={() => agir(() => chamar(`/ciclos/${aberto.id}/fechar`, {}))}>Fechar e processar</button></div>
        {aberto.completas < aberto.palhetas && <p class="sub">Faltam {num(aberto.palhetas - aberto.completas, 0)} palhetas para fechar{aberto.conflitos ? `, com ${aberto.conflitos} em conflito` : ""}.</p>}</>
        : <><div><h2>Nenhum ciclo aberto</h2><small>Abre o próximo ciclo do calendário oficial, com todas as armadilhas ativas do cadastro.</small></div><button type="button" class="primario" onClick={() => agir(() => chamar("/ciclos", {}))}>Abrir novo ciclo</button></>}
    </section>
    <section class="cartao"><h2>Ciclos</h2>{!ciclos.length ? <p class="vazio">Nenhum ciclo criado.</p> : <div class="rolavel" tabIndex={0} role="region" aria-label="Ciclos"><table><caption class="sr-only">Ciclos da demonstração</caption><thead><tr><th scope="col">Ciclo</th><th scope="col">Situação</th><th scope="col" class="n">Versão</th><th scope="col" class="n">Examinadas</th><th scope="col" class="n">IPO</th><th scope="col" class="n">IDO</th><th scope="col" class="n">IDV</th><th scope="col">Ação</th></tr></thead>
      <tbody>{ciclos.map((c) => <tr key={c.id}><td>{c.numero}/{c.ano}</td><td>{c.status === "aberto" ? "Aberto" : c.status === "fechado" ? "Fechado" : "Teste descartado"}</td><td class="n">{c.versao}</td><td class="n">{c.resultado ? `${num(c.resultado.examinadas, 0)} de ${num(c.palhetas, 0)}` : "—"}</td><td class="n">{c.resultado ? `${num(c.resultado.ipo)}%` : "—"}</td><td class="n">{c.resultado ? num(c.resultado.ido) : "—"}</td><td class="n">{c.resultado ? num(c.resultado.idv) : "—"}</td>
        <td>{c.status === "fechado" && !aberto && <form class="op-linha" onSubmit={(e) => { e.preventDefault(); agir(() => chamar(`/ciclos/${c.id}/reabrir`, { motivo })); }}><input aria-label={`Motivo para reabrir o ciclo ${c.numero}`} placeholder="Motivo" required value={motivo} onInput={(e) => setMotivo((e.target as HTMLInputElement).value)} /><button type="submit">Reabrir</button></form>}</td></tr>)}</tbody></table></div>}</section>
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

/** Mesma estrutura da Ficha OVT, para o campo seguir em papel quando preciso. */
function Fichas({ ciclo, lista, bairro }: { ciclo: Ciclo; lista: Palheta[]; bairro: string }) {
  const bairros = [bairro].filter(Boolean);
  return <div class="fichas">{bairros.map((b) => { const l = lista.filter((p) => p.bairro === b); return <section class="ficha" key={b}>
    <header><div><b>Ficha de Monitoramento do Aedes spp. por Ovitrampas</b><small>Prefeitura do Recife · Programa de Saúde Ambiental</small></div><div><b>Ciclo {String(ciclo.numero).padStart(2, "0")} · {ciclo.ano}</b><small>{b} · {l[0].ds}</small></div></header>
    <table><caption class="sr-only">Ficha de {b}</caption><thead><tr>{["Nº", "Data da visita", "Armadilha", "QT", "Logradouro", "Nº imóvel", "Tipo", "Vis.", "Fech.", "Rec.", "Obs.", "Ciclo rec.", "Ovos"].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
      <tbody>{l.map((p) => <tr key={p.id}><td>{p.ordem}</td><td /><td><b>{p.codigo}</b></td><td>{p.quarteirao}</td><td>{p.logradouro}</td><td>{p.numero}</td><td>{p.tipo_imovel}</td><td /><td /><td /><td /><td /><td /></tr>)}</tbody></table>
    <p>Observações: 1-OVT seca · 2-OVT extraviada · 3-Palheta extraviada · 4-Palheta recuperada</p>
    <p class="assina"><span>Matrícula: ____________</span><span>Agente: ______________________</span><span>Data da leitura: ___/___</span><span>Laboratorista: ______________</span></p>
  </section>; })}</div>;
}

type LocalEdl = { id: number; categoria: string; tipo_local: string | null; bairro: string | null; ds: string; quantidade: number | null; endereco: string | null; numero: string | null; ultima_visita: string | null; agua: string | null; tela_trocada: boolean | null; ultima_tentativa: string | null; ultimo_resultado: string | null };
const CATEGORIA: Record<string, string> = { ponto_estrategico: "Ponto Estratégico", outros_equipamentos: "Outros Equipamentos", unidade_saude_apoio: "Unidade de Saúde (PA)", demais_unidades_saude: "Demais Unidades de Saúde" };
const RESULTADO: Record<string, string> = { realizada: "Realizada", fechado: "Fechado", recusado: "Recusado", nao_localizada: "Não localizada" };
const AGUA: Record<string, string> = { ok: "Água ok", baixa: "Água baixa", seca: "Seca" };
const diasDesde = (s: string) => Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 86400000));

/** Não há prazo obrigatório: o painel só mostra há quanto tempo cada local foi visitado. */
function VisitasEdl({ setErro }: { setErro: (s: string) => void }) {
  const [l, setL] = useState<LocalEdl[] | null>(null);
  const [ds, setDs] = useState("");
  useEffect(() => { let vivo = true; chamar<LocalEdl[]>("/edls").then((x) => { if (vivo) setL(x); }).catch((e) => setErro(e.message)); return () => { vivo = false; }; }, []);
  if (!l) return <p class="vazio" role="status">Carregando…</p>;
  const lista = ds ? l.filter((x) => x.ds === ds) : l, sem = lista.filter((x) => !x.ultima_visita).length;
  const antiga = lista.find((x) => x.ultima_visita);
  return <section class="cartao"><div class="op-cab"><div><h2>{sem ? `${num(sem, 0)} de ${num(lista.length, 0)} locais ainda não têm visita registrada` : `Todos os ${num(lista.length, 0)} locais têm visita registrada`}</h2><small>{antiga ? `A visita mais antiga foi há ${num(diasDesde(antiga.ultima_visita!), 0)} dias. ` : ""}Locais há mais tempo sem visita aparecem primeiro. Não há prazo obrigatório</small></div>
    <label class="op-filtro">Distrito <select value={ds} onChange={(e) => setDs((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{[...new Set(l.map((x) => x.ds))].sort().map((d) => <option key={d}>{d}</option>)}</select></label></div>
    <div class="rolavel op-edls" tabIndex={0} role="region" aria-label="Locais de EDL"><table><caption class="sr-only">Última visita por local de EDL</caption><thead><tr><th scope="col">Local</th><th scope="col">Bairro</th><th scope="col">Tipo</th><th scope="col" class="n">EDLs</th><th scope="col">Última visita</th><th scope="col">Registro</th></tr></thead>
      <tbody>{lista.map((x) => <tr key={x.id}><td>{x.endereco ?? "Sem endereço"}{x.numero ? `, ${x.numero}` : ""}</td><td>{x.bairro ?? "—"} <small>{x.ds}</small></td><td>{CATEGORIA[x.categoria] ?? x.categoria}</td><td class="n">{num(x.quantidade, 0)}</td><td>{x.ultima_visita ? <><b>{dataBR(x.ultima_visita)}</b> <small>há {num(diasDesde(x.ultima_visita), 0)} dias</small></> : <span class="op-selo alerta">Sem visita registrada</span>}</td><td>{x.ultimo_resultado && x.ultimo_resultado !== "realizada" ? `Última tentativa: ${RESULTADO[x.ultimo_resultado]}` : [x.agua && AGUA[x.agua], x.tela_trocada === true ? "Tela trocada" : x.tela_trocada === false ? "Tela mantida" : ""].filter(Boolean).join(" · ") || "—"}</td></tr>)}</tbody></table></div></section>;
}

const TITULOS: Record<TelaOperacao, string> = { ciclos: "Ciclos", laboratorio: "Laboratório", conferencia: "Conferência", pendencias: "Pendências", manutencao: "Visitas às EDLs" };

/** Telas de trabalho da demonstração. Usam dados fictícios e não alimentam os painéis. */
export default function OperacaoDemo({ tela }: { tela: TelaOperacao }) {
  const [estado, setEstado] = useState<{ atipico: number; ciclos: Ciclo[] } | null>(null);
  const [lista, setLista] = useState<Palheta[]>([]);
  const [erro, setErro] = useState("");
  const [versao, setVersao] = useState(0);
  const [bairroFicha, setBairroFicha] = useState("");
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
    {tela === "ciclos" && cicloAberto && lista.length > 0 && <section class="cartao op-ficha-escolha"><label>Bairro da ficha <select value={bairroFicha} onChange={(e) => setBairroFicha((e.target as HTMLSelectElement).value)}><option value="">Escolher</option>{[...new Set(lista.map((p) => p.bairro))].sort((a, b) => a.localeCompare(b, "pt-BR")).map((b) => <option key={b}>{b}</option>)}</select></label><button type="button" class="botao" disabled={!bairroFicha} onClick={() => print()}>Imprimir ficha</button></section>}
    {tela === "ciclos" && cicloAberto && <Fichas ciclo={cicloAberto} lista={lista} bairro={bairroFicha} />}
  </div>;
}
