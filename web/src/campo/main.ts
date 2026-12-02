// App de campo sem framework: carrega rápido em 3G e funciona sem internet.
import { NOME_EDL, svgEdl, TIPOS_EDL } from "../categoriasEdl";
import type { DadosMapa, PontoMapa } from "./mapa";
import { AJUDA_CAMPO } from "../ajudaCampo";

type Hist = { ano: number; ciclo: number; ovos: number | null; situacao: string; recuperada: boolean; examinada: boolean; lida_em?: string | null; motivo?: string | null };
const NOME_OCORRENCIA: Record<string, string> = { fechado: "fechado", recusado: "recusado", desocupado: "desocupado", ovt_extraviada: "OVT extraviada", palheta_extraviada: "palheta extraviada", ovt_seca: "OVT seca", recuperada: "recuperada" };
/** Ocorrências nos últimos 6 ciclos, com a mesma regra da aba Ocorrências. 3 ou mais tornam a OVT reincidente. */
function ocorrencias(p: { historico: Hist[] }) {
  const por: Record<string, number> = {};
  for (const h of p.historico.slice(0, 6)) {
    if (h.examinada) continue;
    const tipo = h.recuperada ? "recuperada" : h.situacao === "sem_acesso" ? h.motivo ?? "" : ["ovt_extraviada", "palheta_extraviada", "ovt_seca"].includes(h.situacao) ? h.situacao : "";
    if (tipo) por[tipo] = (por[tipo] ?? 0) + 1;
  }
  const total = Object.values(por).reduce((s, n) => s + n, 0);
  return { total, reincidente: total >= 3, texto: Object.entries(por).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${NOME_OCORRENCIA[k] ?? k}`).join(", ") };
}
type Palheta = { na_rota?: boolean | null; id: number; codigo: string; ds: string; bairro: string; bairro_id: number; ordem: number; quarteirao: string | null; logradouro: string | null; numero: string | null; tipo_imovel: string | null; lat: number; lon: number; confianca: string | null; situacao: string | null; historico: Hist[]; ciclo_origem?: number; ano_origem?: number };
type Edl = { id: number; codigo?: string; bairro?: string; categoria: string; tipo_local: string | null; quantidade: number | null; endereco: string | null; numero: string | null; lat: number | null; lon: number | null; ultima_visita: string | null; agua: string | null; tela_trocada: boolean | null; ultimo_resultado: string | null; ds?: string; bairro_id?: number | null };
type Rota = { v: 2; ciclo: { id: number; ano: number; numero: number; coleta: string }; bairro: number; contorno: any; palhetas: Palheta[]; edls?: Edl[]; recuperar?: Palheta[]; baixada: string; pessoa?: number; manual?: boolean; filtroDs?: string; filtroBairro?: number };
type Evento = { id: string; palheta_id?: number; edl_ponto_id?: number; tipo: "visita" | "edl_visita"; ocorrido_em: string; dados: Record<string, unknown>; estado?: "fila" | "erro"; motivo?: string; codigo?: string };
type Bairro = { id: number; nome: string; ds: string; armadilhas: number; na_rota?: number };

const SIT: [string, string][] = [["visitado", "Visitado"], ["fechado", "Fechado"], ["recusado", "Recusado"], ["ovt_seca", "OVT seca"], ["ovt_extraviada", "OVT extraviada"], ["palheta_extraviada", "Palheta extraviada"]];
const NOME: Record<string, string> = { ...Object.fromEntries(SIT), recuperada: "Recuperada", sem_acesso: "Sem acesso", lida: "Contada" };
const legendaTipos = `<p class="leg tipos">${TIPOS_EDL.map((t) => `<span>${svgEdl(t)}${t.nome}</span>`).join("")}</p>`;
const RES_EDL: [string, string][] = [["realizada", "Realizada"], ["fechado", "Fechado"], ["recusado", "Recusado"], ["nao_localizada", "Não localizada"]];
const CAT = NOME_EDL;
const LOTE = 20, ESPERA = 15000, VALIDADE_DIAS = 45;
const $ = (s: string) => document.querySelector(s) as HTMLElement;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const iso = (d = new Date()) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const br = (s: string) => s.slice(0, 10).split("-").reverse().join("/");
const uuid = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));
const mascara = (s: string) => { const d = s.replace(/\D/g, "").slice(0, 8); return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/"); };
function lerData(s: string) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (!m) return null;
  const x = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return x.getUTCDate() === +m[1] && x.getUTCMonth() === +m[2] - 1 ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
/** Data sempre em dd/mm/aaaa, com o calendário do aparelho no botão ao lado. */
const campoData = (rotulo: string) => `<label for="data">${esc(rotulo)}</label><div class="data-br"><input id="data" type="text" inputmode="numeric" maxlength="10" placeholder="dd/mm/aaaa" autocomplete="off" value="${br(iso())}"><button type="button" id="data-abrir" aria-label="Abrir calendário"><svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.5" d="M2 3.5h12v10.5H2zM2 7h12M5 1.5v3M11 1.5v3"/></svg></button><input id="data-nativa" type="date" tabindex="-1" aria-hidden="true" max="${iso()}" value="${iso()}"></div>`;
function ligarData() {
  const texto = $("#data") as HTMLInputElement, nativa = $("#data-nativa") as HTMLInputElement;
  texto.oninput = () => { texto.value = mascara(texto.value); const d = lerData(texto.value); if (d) nativa.value = d; };
  nativa.onchange = () => { if (nativa.value) texto.value = br(nativa.value); };
  $("#data-abrir").onclick = () => { try { nativa.showPicker(); } catch { nativa.focus(); } };
  return () => lerData(texto.value);
}
function metros(a: [number, number], b: [number, number]) {
  const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r), y = (b[0] - a[0]) * r;
  return Math.round(Math.hypot(x, y) * 6371000);
}

const abrirBanco = new Promise<IDBDatabase>((ok, falha) => {
  const r = indexedDB.open("aedes-campo", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("fila", { keyPath: "id" }); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => falha(r.error);
});
async function banco<T>(loja: string, modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  const db = await abrirBanco;
  return new Promise((ok, falha) => {
    const t = db.transaction(loja, modo), r = f(t.objectStore(loja));
    t.oncomplete = () => ok((r ? r.result : undefined) as T);
    t.onerror = t.onabort = () => falha(t.error);
  });
}
const lerRota = () => banco<Rota | undefined>("kv", "readonly", (s) => s.get("rota"));
const gravarRota = (r: Rota) => banco("kv", "readwrite", (s) => s.put(r, "rota"));
const apagarRota = () => banco("kv", "readwrite", (s) => s.delete("rota"));
const lerFila = () => banco<Evento[]>("fila", "readonly", (s) => s.getAll());
const gravarEvento = (e: Evento) => banco("fila", "readwrite", (s) => s.put(e));
const tirarEvento = (id: string) => banco("fila", "readwrite", (s) => s.delete(id));

let rota: Rota | undefined, fila: Evento[] = [], tela: "rota" | "mapa" | "edls" | "envio" | "ajuda" = "rota", enviando = false, avisoEnvio = "", bairros: Bairro[] = [], cicloAberto: Rota["ciclo"] | null = null, minhaPos: [number, number] | null = null, avisoGps = "", vista: { x: number; y: number; z: number } = { x: 0, y: 0, z: 1 }, baixando = false;
let incluirEdls = false;
/** Só o que falta: esconde da lista o que já tem registro no ciclo. Recuperação pendente continua aparecendo. */
let soFalta = (() => { try { return localStorage.getItem("aedes.campo.sofalta") === "1"; } catch { return false; } })();
let estadoRota: "carregando" | "pronto" | "sem_ciclo" | "sem_sinal" | "falha" | "sem_login" | "sem_perfil" = "carregando";
let rotuloPosicao = "Posição", pessoaAtual = 0, ehAgente = false;

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ESPERA);
  try {
    // O cabeçalho faz o servidor tratar esta sessão como Agente.
    const r = await fetch(url, { ...init, headers: { ...(init?.headers as Record<string, string>), "X-Aedes-App": "campo" }, signal: c.signal, cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } finally { clearTimeout(t); }
}

const ultimo = (id: number) => fila.filter((e) => e.palheta_id === id).sort((a, b) => a.ocorrido_em.localeCompare(b.ocorrido_em)).pop();
function estado(p: Palheta) {
  const e = ultimo(p.id);
  if (e) return { sit: String(e.dados.situacao), classe: "salvo", texto: e.estado === "erro" ? "Com erro" : "Falta enviar" };
  return p.situacao ? { sit: p.situacao, classe: "env", texto: "Enviado" } : { sit: "", classe: "", texto: "A visitar" };
}
const endereco = (p: Palheta) => `${p.logradouro ?? "Sem logradouro"}${p.numero ? `, ${p.numero}` : ""}`;

const acharPalheta = (id: number) => rota?.palhetas.find((x) => x.id === id) ?? rota?.recuperar?.find((x) => x.id === id);
function pintarTema() {
  const escuro = document.documentElement.dataset.tema === "escuro", b = $("#tema");
  b.textContent = escuro ? "☀" : "☾";
  b.setAttribute("aria-label", `Ativar modo ${escuro ? "claro" : "escuro"}`);
}
const dataHora = (s: string) => new Date(s).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).replace(",", "");
function pintarRede() {
  const n = fila.length;
  $("#rede").textContent = enviando ? "Enviando…" : !navigator.onLine ? `Sem internet${n ? ` · ${n} no aparelho` : ""}` : n ? `${n} a enviar` : rota ? `Atualizado em ${dataHora(rota.baixada)}` : "Sem rota no aparelho";
}
function pintarNav() {
  $("nav").innerHTML = ([["rota", "Rota"], ["mapa", "Mapa"], ["edls", "EDLs"], ["envio", `Envio${fila.length ? ` (${fila.length})` : ""}`], ["ajuda", "Ajuda"]] as const).map(([k, n]) => `<button data-t="${k}" ${tela === k ? 'aria-current="page"' : ""}>${esc(n)}</button>`).join("");
}
const rotaInteira = () => rota?.bairro === 0;
/** Até 999 m em metros; a partir daí em km, com uma casa decimal. */
const distancia = (m: number) => { const r = Math.round(m); return r < 1000 ? `${r} m` : `${(r / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`; };
const filtroAtivo = () => rotaInteira() && !!(rota?.filtroDs || rota?.filtroBairro);
const noFiltro = (x: { ds?: string; bairro_id?: number | null }) => !rotaInteira() || ((!rota!.filtroDs || x.ds === rota!.filtroDs) && (!rota!.filtroBairro || x.bairro_id === rota!.filtroBairro));
const ovtsVistas = () => (rota?.palhetas ?? []).filter(noFiltro);
const edlsVistas = () => (rota?.edls ?? []).filter(noFiltro);
const chaveVista = () => `${rota?.bairro}:${rota?.filtroDs ?? ""}:${rota?.filtroBairro ?? 0}`;
/** Sem sinal, os filtros saem da própria rota guardada. */
function bairrosDaRota(): Bairro[] {
  if (bairros.length) return bairros;
  if (!rotaInteira()) return [];
  const m = new Map<number, Bairro>();
  for (const p of rota!.palhetas) { const b = m.get(p.bairro_id); if (b) { b.armadilhas++; b.na_rota = (b.na_rota ?? 0) + 1; } else m.set(p.bairro_id, { id: p.bairro_id, nome: p.bairro, ds: p.ds, armadilhas: 1, na_rota: 1 }); }
  return [...m.values()].sort((a, b) => a.ds.localeCompare(b.ds) || a.nome.localeCompare(b.nome, "pt-BR"));
}
const temMinhaRota = () => rotaInteira() || (ehAgente && bairros.some((b) => b.na_rota));
const anteriorDe = (p: Palheta) => rota?.recuperar?.find((a) => a.codigo === p.codigo && estado(a).sit !== "recuperada");
/** A armadilha decide a ficha: palheta não recolhida abre a Ficha de Recuperação. */
function abrirPalheta(p: Palheta) { formulario(anteriorDe(p) ?? p); }
function item(p: Palheta) {
  const ant = anteriorDe(p), selo = ant ? `Recuperar ciclo ${ant.ciclo_origem}` : ["fechado", "recusado"].includes(estado(p).sit) ? "Pode recuperar" : ehAgente && !p.na_rota ? "Fora da sua rota" : "";
  const e = estado(p), u = p.historico[0], d = minhaPos ? distancia(metros(minhaPos, [p.lat, p.lon])) : "", oc = ocorrencias(p);
  return `<button class="item ${e.classe}${d ? " com-dist" : ""}" data-p="${p.id}" data-busca="${esc([p.codigo, endereco(p), p.bairro].join(" "))}"><b>${p.ordem}. ${esc(p.codigo)}${selo ? ` <em class="selo-rec">${selo}</em>` : ""}${oc.reincidente ? ` <em class="selo-reinc" title="${esc(oc.texto)} nos últimos 6 ciclos">Reincidente</em>` : ""}</b>${d ? `<span class="dist">${d}</span>` : ""}<span class="est">${esc(e.sit ? NOME[e.sit] ?? e.sit : e.texto)}</span><small>${rotaInteira() && minhaPos ? `${esc(p.bairro)} · ` : ""}${esc(endereco(p))}${p.quarteirao ? ` · QT ${esc(p.quarteirao)}` : ""}<br>Último: ${u ? `${u.ovos === null ? esc(NOME[u.situacao] ?? u.situacao) : `${u.ovos} ovos`} (ciclo ${u.ciclo})` : "sem histórico"}</small></button>`;
}
const diasDesde = (s: string) => Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 86400000));
const pendenteEdl = (id: number) => fila.filter((e) => e.edl_ponto_id === id).sort((a, b) => a.ocorrido_em.localeCompare(b.ocorrido_em)).pop();
function ultimaEdl(x: Edl) {
  const f = fila.filter((e) => e.edl_ponto_id === x.id && e.dados.resultado === "realizada").map((e) => e.ocorrido_em).sort().pop();
  return f && (!x.ultima_visita || f > x.ultima_visita) ? f : x.ultima_visita;
}
const textoVisita = (s: string | null) => { if (!s) return "Sem visita registrada"; const d = diasDesde(s); return `Última visita: ${br(iso(new Date(s)))}, ${d === 0 ? "hoje" : d === 1 ? "há 1 dia" : `há ${d} dias`}`; };
function itemEdl(x: Edl) {
  const u = ultimaEdl(x), p = pendenteEdl(x.id), dist = minhaPos && x.lat !== null ? distancia(metros(minhaPos, [x.lat, x.lon!])) : "";
  return `<button class="item ${p ? "salvo" : u ? "env" : ""}${dist ? " com-dist" : ""}" data-e="${x.id}" data-busca="${esc([x.codigo, x.endereco, x.numero, x.bairro, CAT[x.categoria], x.tipo_local].join(" "))}"><b>${esc(x.endereco ?? "Sem endereço")}${x.numero ? `, ${esc(x.numero)}` : ""}</b>${dist ? `<span class="dist">${dist}</span>` : ""}<span class="est">${p ? "Falta enviar" : `${x.quantidade ?? 0} EDLs`}</span><small class="tipo-edl">${(() => { const t = TIPOS_EDL.find((y) => y.chave === x.categoria); return t ? svgEdl(t) : ""; })()} ${esc(CAT[x.categoria] ?? x.categoria)}<br><span class="${u ? "" : "sem-visita"}">${esc(textoVisita(u))}</span></small></button>`;
}
function formEdl(x: Edl) {
  fecharGl();
  let res = "realizada", agua = "", tela_ = "";
  const grupo = (id: string, ops: [string, string][], v: string) => `<div role="group" aria-label="${id}" class="ops" data-g="${id}">${ops.map(([k, n]) => `<button type="button" data-v="${k}" aria-pressed="${k === v}">${esc(n)}</button>`).join("")}</div>`;
  const pos = x.lat !== null ? `<br>${rotuloPosicao}: ${x.lat.toFixed(6)}, ${x.lon!.toFixed(6)}` : "<br>Sem posição no cadastro";
  $("#tela").innerHTML = `<h1>${esc(CAT[x.categoria] ?? x.categoria)}</h1><p class="sub">${esc(x.endereco ?? "Sem endereço")}${x.numero ? `, ${esc(x.numero)}` : ""}<br>${x.quantidade ?? 0} EDLs no local${pos}<br><b>${esc(textoVisita(ultimaEdl(x)))}</b></p>${x.lat !== null ? `<a class="sec lnk" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lon}">Abrir no mapa do celular</a>` : ""}<form id="f" novalidate>${campoData("Data da visita")}<label>Resultado</label>${grupo("Resultado", RES_EDL, res)}<div id="det"><label for="qtd">Quantidade de EDLs</label><div class="passo"><button type="button" id="qtd-menos" aria-label="Diminuir quantidade">−</button><input id="qtd" type="number" inputmode="numeric" min="0" max="999" step="1" value="${x.quantidade ?? 0}"><button type="button" id="qtd-mais" aria-label="Aumentar quantidade">+</button></div><p class="sub" id="qtd-nota" hidden></p><label>Nível da água</label>${grupo("Água", [["ok", "Ok"], ["baixa", "Baixa"], ["seca", "Seca"]], agua)}<label>Tela com larvicida</label>${grupo("Tela", [["sim", "Trocada"], ["nao", "Mantida"]], tela_)}</div><label>Observação<input id="obs" maxlength="200" autocomplete="off"></label><p class="err" id="msg" role="alert"></p><button class="pri">Salvar no aparelho</button><button type="button" class="sec" id="voltar">Voltar</button></form>`;
  scrollTo(0, 0);
  const lerCampoData = ligarData(), qtd = $("#qtd") as HTMLInputElement, qtdInicial = x.quantidade ?? 0;
  const notaQtd = () => { const n = Number(qtd.value), nota = $("#qtd-nota"); nota.hidden = n === qtdInicial; nota.textContent = `Antes: ${qtdInicial}. A mudança será registrada nesta visita.`; };
  const passo = (d: number) => { qtd.value = String(Math.min(999, Math.max(0, (Math.trunc(Number(qtd.value)) || 0) + d))); notaQtd(); };
  $("#qtd-menos").onclick = () => passo(-1); $("#qtd-mais").onclick = () => passo(1); qtd.oninput = notaQtd;
  $("#tela").querySelectorAll<HTMLElement>("[data-g]").forEach((g) => g.querySelectorAll<HTMLButtonElement>("[data-v]").forEach((b) => { b.onclick = () => {
    const nome = g.dataset.g, novo = nome !== "Resultado" && b.getAttribute("aria-pressed") === "true" ? "" : b.dataset.v!;
    if (nome === "Resultado") { res = novo; $("#det").hidden = res !== "realizada"; } else if (nome === "Água") agua = novo; else tela_ = novo;
    g.querySelectorAll("[data-v]").forEach((y) => y.setAttribute("aria-pressed", String((y as HTMLElement).dataset.v === novo)));
  }; }));
  $("#voltar").onclick = pintar;
  ($("#f") as HTMLFormElement).onsubmit = async (ev) => {
    ev.preventDefault();
    const d = lerCampoData(), obs = ($("#obs") as HTMLInputElement).value.trim(), q = Number(qtd.value);
    if (!d) { $("#msg").textContent = "Informe uma data válida em dd/mm/aaaa."; return; }
    if (res === "realizada" && (qtd.value.trim() === "" || !Number.isInteger(q) || q < 0 || q > 999)) { $("#msg").textContent = "Informe uma quantidade de 0 a 999."; return; }
    if (d > iso()) { $("#msg").textContent = "A data não pode ser futura."; return; }
    const dados: Record<string, unknown> = { resultado: res, ...(obs ? { observacao: obs } : {}) };
    if (res === "realizada") { if (agua) dados.agua = agua; if (tela_) dados.tela_trocada = tela_ === "sim"; if (q !== qtdInicial) dados.quantidade = q; }
    const e: Evento = { id: uuid(), edl_ponto_id: x.id, tipo: "edl_visita", ocorrido_em: d === iso() ? new Date().toISOString() : `${d}T12:00:00-03:00`, codigo: `EDL · ${x.endereco ?? x.id}`, dados, estado: "fila" };
    await gravarEvento(e);
    if (dados.quantidade !== undefined && rota) { x.quantidade = q; await gravarRota(rota); }
    fila = await lerFila(); pintar(); sincronizar();
  };
}
const dataCurta = (s: string) => { const [a, m, d] = s.slice(0, 10).split("-"); return `${d}/${m}/${a.slice(2)}`; };
function blocoHistorico(p: Palheta) {
  if (!p.historico.length) return '<p class="sub">Sem contagens anteriores.</p>';
  const l = [...p.historico].reverse(), max = Math.max(1, ...l.map((h) => Number(h.ovos ?? 0)));
  const desc = l.map((h) => `ciclo ${h.ciclo} de ${h.ano}${h.lida_em ? `, contada em ${br(h.lida_em)}` : ""}: ${h.ovos ?? "sem contagem"}${h.recuperada ? ", recuperada" : ""}`).join("; ");
  const grafico = `<div class="hist-graf" role="img" aria-label="Ovos por contagem. ${esc(desc)}">${l.map((h) => `<div class="${h.recuperada ? "rec" : ""}" title="Ciclo ${h.ciclo}/${h.ano}"><b>${h.ovos ?? "—"}</b><span><i style="height:${h.ovos === null || h.ovos === undefined ? 0 : Math.max(2, (Number(h.ovos) * 100) / max)}%"></i></span><small>${h.lida_em ? dataCurta(h.lida_em) : `Ciclo ${h.ciclo}/${String(h.ano).slice(2)}`}</small><em>${h.recuperada ? "Recup." : ""}</em></div>`).join("")}</div><p class="leg hist-leg"><span><i></i>Contada</span><span><i class="rec"></i>Recuperada, fora dos índices</span></p>`;
  return `<details class="hist-box"><summary>Últimas contagens (${l.length})</summary><div>${grafico}</div></details>`;
}
let filtrosAbertos = (() => { try { return localStorage.getItem("aedes.campo.filtros") === "1"; } catch { return false; } })();
function resumoTerritorio() {
  if (rotaInteira()) {
    const b = rota!.filtroBairro ? bairrosDaRota().find((x) => x.id === rota!.filtroBairro)?.nome : "";
    return b || rota!.filtroDs || "Toda a rota";
  }
  return rota?.palhetas[0]?.bairro ?? "Bairro";
}
/** Recolhe os filtros para a lista aparecer primeiro. A busca fica sempre fora. */
const caixaFiltros = (conteudo: string, resumo: string) => !conteudo.includes("<select") && !conteudo.includes("rota-edls") ? conteudo
  : `<details class="filtros-box" id="filtros-box" ${filtrosAbertos ? "open" : ""}><summary><span><b>Filtros</b><small>${esc(resumo)}</small></span></summary><div>${conteudo}</div></details>`;
function ligarFiltros(m: HTMLElement) {
  const caixa = m.querySelector<HTMLDetailsElement>("#filtros-box");
  caixa?.addEventListener("toggle", () => {
    filtrosAbertos = caixa.open;
    try { localStorage.setItem("aedes.campo.filtros", filtrosAbertos ? "1" : "0"); } catch { /* Sem armazenamento, vale só nesta tela. */ }
  });
}
function seletorBairro() {
  const atual = rota?.bairro ?? "";
  if (temMinhaRota()) {
    const lista = bairrosDaRota(), minhas = lista.filter((b) => b.na_rota), fd = rotaInteira() ? rota!.filtroDs ?? "" : "", fb = rotaInteira() ? rota!.filtroBairro ?? 0 : rota?.bairro ?? 0;
    const distritos = [...new Set(minhas.map((b) => b.ds))], total = minhas.reduce((n, b) => n + (b.na_rota ?? 0), 0), soma = (ds: string) => minhas.filter((b) => b.ds === ds).reduce((n, b) => n + (b.na_rota ?? 0), 0);
    const doDs = (b: Bairro) => !fd || b.ds === fd, meus = minhas.filter(doDs), outros = lista.filter((b) => !b.na_rota && doDs(b));
    const op = (b: Bairro, nome: string, n: number) => `<option value="${b.id}" ${b.id === fb ? "selected" : ""}>${esc(nome)} (${n})</option>`;
    return `<div class="filtros-rota"><label>Distrito<select id="f-ds"><option value="">Toda a rota (${total})</option>${distritos.map((d) => `<option value="${esc(d)}" ${d === fd ? "selected" : ""}>${esc(d)} (${soma(d)})</option>`).join("")}</select></label><label>Bairro<select id="bairro"><option value="">Todos</option>${meus.length ? `<optgroup label="Minha rota">${meus.map((b) => op(b, b.nome, b.na_rota ?? 0)).join("")}</optgroup>` : ""}${outros.length ? `<optgroup label="Fora da minha rota">${outros.map((b) => op(b, `${b.ds} · ${b.nome}`, b.armadilhas)).join("")}</optgroup>` : ""}</select></label></div>`;
  }
  if (!bairros.length) return rota ? `<p class="sub">${esc(rota.palhetas[0]?.bairro)} · ${esc(rota.palhetas[0]?.ds)}</p>` : "";
  const opcao = (b: Bairro) => `<option value="${b.id}" ${b.id === atual ? "selected" : ""}>${esc(b.ds)} · ${esc(b.nome)} (${b.armadilhas})</option>`;
  return `<label>Bairro da rota<select id="bairro"><option value="">Escolher</option>${bairros.map(opcao).join("")}</select></label>`;
}
function mapaSvg(lista: Palheta[]) {
  const edls = edlsVistas().filter((x) => x.lat !== null);
  const pts: [number, number][] = [...lista.map((p) => [p.lon, p.lat] as [number, number]), ...edls.map((x) => [x.lon!, x.lat!] as [number, number])];
  const anel = (g: any): number[][][] => !g ? [] : g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : [];
  const aneis = anel(filtroAtivo() ? null : rota?.contorno);
  const todos = [...pts, ...aneis.flat() as [number, number][]];
  const xs = todos.map((p) => p[0]), ys = todos.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const cos = Math.cos(((y0 + y1) / 2) * Math.PI / 180), L = 360, A = 420, f = Math.min((L - 30) / Math.max((x1 - x0) * cos, 1e-6), (A - 30) / Math.max(y1 - y0, 1e-6));
  const px = (lon: number) => (L - (x1 - x0) * cos * f) / 2 + (lon - x0) * cos * f, py = (lat: number) => (A - (y1 - y0) * f) / 2 + (y1 - lat) * f;
  const w = L / vista.z, h = A / vista.z, r = 1 / Math.sqrt(vista.z);
  const eu = minhaPos ? `<circle cx="${px(minhaPos[1]).toFixed(1)}" cy="${py(minhaPos[0]).toFixed(1)}" r="${9 * r}" class="eu"/>` : "";
  return `<div class="mapa-box"><svg id="mapa" viewBox="${vista.x} ${vista.y} ${w} ${h}" role="img" aria-label="${rotaInteira() ? "Mapa das armadilhas da rota" : "Mapa das armadilhas do bairro"}">${aneis.map((a) => `<path class="limite" vector-effect="non-scaling-stroke" d="M${a.map((c) => `${px(c[0]).toFixed(1)} ${py(c[1]).toFixed(1)}`).join("L")}Z"/>`).join("")}${lista.map((p) => { const e = estado(p); return `<g data-p="${p.id}" class="pt ${e.classe}"><circle cx="${px(p.lon).toFixed(1)}" cy="${py(p.lat).toFixed(1)}" r="${15 * r}" fill="transparent"/><circle class="m" cx="${px(p.lon).toFixed(1)}" cy="${py(p.lat).toFixed(1)}" r="${6 * r}"/></g>`; }).join("")}${edls.map((x) => { const c = px(x.lon!), l = py(x.lat!), s = 7 * r; const t = TIPOS_EDL.find((y) => y.chave === x.categoria) ?? TIPOS_EDL[3]; return `<g data-e="${x.id}" class="pe"><circle cx="${c.toFixed(1)}" cy="${l.toFixed(1)}" r="${15 * r}" fill="transparent"/><path transform="translate(${(c - s).toFixed(1)} ${(l - s).toFixed(1)}) scale(${(2 * s / 24).toFixed(3)})" fill="${t.cor}" stroke="${pendenteEdl(x.id) ? "#c96a00" : ultimaEdl(x) ? "#0d8a65" : "#05234b"}" stroke-width="2.4" d="${t.caminho}"/></g>`; }).join("")}${eu}</svg><div class="zoom"><button data-z="1.6" aria-label="Aproximar">+</button><button data-z="0.625" aria-label="Afastar">−</button><button data-z="0" aria-label="Ver bairro inteiro">⛶</button></div></div><p class="leg"><span><i class="a"></i>A visitar</span><span><i class="s"></i>Falta enviar</span><span><i class="e"></i>Enviado</span><span><i class="v"></i>Você</span></p>${legendaTipos}`;
}
const buscas = { rota: "", edls: "" };
const normalizarBusca = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const campoBusca = `<label for="buscar-ponto">Buscar ponto<input type="search" id="buscar-ponto" placeholder="Código, endereço ou bairro" autocomplete="off"></label><p id="resultado-busca" class="sub" role="status" hidden></p>`;

function ligarBusca(m: HTMLElement, lista: keyof typeof buscas, cursor: number | null) {
  ligarFiltros(m);
  const campo = m.querySelector<HTMLInputElement>("#buscar-ponto")!;
  const aviso = m.querySelector<HTMLElement>("#resultado-busca")!;
  const pontos = [...m.querySelectorAll<HTMLElement>("[data-busca]")].map((el) => ({
    el, texto: normalizarBusca(el.dataset.busca ?? ""),
  }));
  campo.value = buscas[lista];
  const filtrar = () => {
    buscas[lista] = campo.value;
    const termos = normalizarBusca(campo.value).trim().split(/\s+/).filter(Boolean);
    let total = 0;
    for (const { el, texto } of pontos) {
      el.hidden = !termos.every((t) => texto.includes(t));
      if (!el.hidden) total++;
    }
    m.querySelectorAll<HTMLElement>(".sec-t").forEach((el) => { el.hidden = termos.length > 0; });
    aviso.hidden = !termos.length;
    aviso.textContent = total ? `${total} ${total === 1 ? "ponto encontrado" : "pontos encontrados"}` : "Nenhum ponto encontrado.";
  };
  campo.addEventListener("input", filtrar);
  filtrar();
  if (cursor !== null) {
    campo.focus({ preventScroll: true });
    campo.setSelectionRange(cursor, cursor);
  }
}

function pintar() {
  pintarRede(); pintarNav();
  const m = $("#tela");
  const foco = document.activeElement;
  const cursor = foco instanceof HTMLInputElement && foco.id === "buscar-ponto" ? foco.selectionStart : null;
  if (tela === "mapa" && rota && gl && document.querySelector("#mapa-gl")) {
    gl.atualizar(dadosMapa(), glBairro !== chaveVista());
    glBairro = chaveVista();
    $("#mapa-t").textContent = `Ciclo ${rota.ciclo.numero}: ${ovtsVistas().filter((p) => estado(p).sit).length} de ${ovtsVistas().length}`;
    return;
  }
  fecharGl();
  if (tela === "ajuda") {
    // A lista não é refeita em segundo plano, para não fechar o que a pessoa abriu.
    if (!m.querySelector("#ajuda-lista")) m.innerHTML = `<h1>Ajuda</h1><p class="sub">Funciona também sem internet.</p><div id="ajuda-lista">${AJUDA_CAMPO.map((a) => `<details class="ajuda-campo"><summary>${esc(a.titulo)}</summary><ol>${a.passos.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></details>`).join("")}</div>`;
    return;
  }
  if (tela === "envio") {
    m.innerHTML = `<h1>Envio</h1><p class="sub">${fila.length ? `${fila.length} registros guardados neste aparelho. Eles são enviados sozinhos quando houver sinal.` : "Nenhum registro aguardando envio."}</p>${avisoEnvio ? `<p class="err" role="alert">${esc(avisoEnvio)}</p>` : ""}${fila.map((e) => `<div class="item salvo"><b>${esc(e.codigo ?? e.palheta_id)}</b><span class="est">${e.estado === "erro" ? "Erro" : "Salvo"}</span><small>${esc(e.tipo === "edl_visita" ? `Visita ${RES_EDL.find((r) => r[0] === e.dados.resultado)?.[1] ?? ""}` : NOME[String(e.dados.situacao)])} · ${br(iso(new Date(e.ocorrido_em)))}${e.motivo ? ` · ${esc(e.motivo)}` : ""}</small></div>`).join("")}<button class="pri" id="enviar" ${!fila.length || enviando ? "disabled" : ""}>Enviar agora</button><button class="sec" id="atualizar">Atualizar rota</button>`;
    return;
  }
  if (!rota) { m.innerHTML = `<p class="demo">Uso restrito. Contém endereços.</p><h1>Sem rota no aparelho</h1>${telaSemRota()}`; return; }
  const feitas = ovtsVistas().filter((p) => estado(p).sit).length;
  const ordenar = (l: Palheta[]) => minhaPos ? [...l].sort((a, b) => metros(minhaPos!, [a.lat, a.lon]) - metros(minhaPos!, [b.lat, b.lon])) : l;
  const gps = `<button class="sec" id="gps">${minhaPos ? "Atualizar minha localização" : "Usar minha localização"}</button>${avisoGps ? `<p class="err" role="alert">${esc(avisoGps)}</p>` : ""}`;
  if (tela === "edls") {
    const l = [...edlsVistas()].sort((a, b) => (ultimaEdl(a) ?? "").localeCompare(ultimaEdl(b) ?? ""));
    const sem = l.filter((x) => !ultimaEdl(x)).length;
    m.innerHTML = `<h1>EDLs: ${l.length} locais</h1><p class="sub">${sem ? `${sem} sem visita registrada. ` : ""}Há mais tempo sem visita primeiro.</p>${caixaFiltros(seletorBairro(), resumoTerritorio())}${campoBusca}${l.map(itemEdl).join("") || `<p class="sub">Nenhuma EDL ${rotaInteira() ? "na sua rota" : "neste bairro"}.</p>`}`;
    ligarBusca(m, "edls", cursor);
    return;
  }
  if (tela === "mapa") { m.innerHTML = `<h1 id="mapa-t">Ciclo ${rota.ciclo.numero}: ${feitas} de ${ovtsVistas().length}</h1>${seletorBairro()}<div class="camadas" role="group" aria-label="Camadas do mapa"><label><input type="checkbox" id="ver-ovt" ${ver.ovt ? "checked" : ""}>Ovitrampas</label><label><input type="checkbox" id="ver-edl" ${ver.edl ? "checked" : ""}>EDLs</label></div><div id="mapa-slot"><div class="gl-box"><div id="mapa-gl"></div><p id="mapa-msg" role="status">Carregando o mapa…</p></div><p class="leg"><span><i class="a"></i>A visitar</span><span><i class="s"></i>Falta enviar</span><span><i class="e"></i>Enviado</span><span><i class="v"></i>Você</span></p>${legendaTipos}</div>${gps}`; montarGl(); return; }
  const falta = (p: Palheta) => !estado(p).sit || !!anteriorDe(p), feitasAqui = ovtsVistas().length - ovtsVistas().filter(falta).length;
  const lista = ordenar((ehAgente ? [...ovtsVistas()].sort((a, b) => Number(!a.na_rota) - Number(!b.na_rota)) : ovtsVistas()).filter((p) => !soFalta || falta(p))), aRecuperar = lista.filter((p) => anteriorDe(p) || ["fechado", "recusado"].includes(estado(p).sit)).length;
  const edls = edlsVistas();
  const itens = incluirEdls && minhaPos ? [
    ...lista.map((p) => ({ distancia: metros(minhaPos!, [p.lat, p.lon]), html: item(p) })),
    ...edls.map((x) => ({ distancia: x.lat !== null && x.lon !== null ? metros(minhaPos!, [x.lat, x.lon]) : Infinity, html: itemEdl(x) })),
  ].sort((a, b) => a.distancia - b.distancia).map((x) => x.html).join("") : (rotaInteira() && !minhaPos ? lista.map((p, i) => `${p.bairro !== lista[i - 1]?.bairro ? `<h2 class="sec-t">${esc(p.bairro)} (${lista.filter((x) => x.bairro === p.bairro).length})</h2>` : ""}${item(p)}`).join("") : lista.map(item).join("")) + (incluirEdls ? `<h2 class="sec-t">EDLs (${edls.length})</h2>${edls.map(itemEdl).join("") || `<p class="sub">Nenhuma EDL ${rotaInteira() ? "na sua rota" : "neste bairro"}.</p>`}` : "");
  m.innerHTML = `<h1>Ciclo ${rota.ciclo.numero}: ${feitas} de ${ovtsVistas().length}</h1><p class="sub">${minhaPos ? "Locais mais próximos primeiro; os sem posição ficam ao final." : incluirEdls ? "Ovitrampas na ordem da ficha; EDLs ao final. Use a localização para ordenar por distância." : "Toque na armadilha para registrar."}${aRecuperar ? ` ${aRecuperar} com recuperação.` : ""}</p>${caixaFiltros(`<label class="rota-edls"><span><b>Exibir EDLs na rota</b><small>Incluir ${edls.length} locais ${rotaInteira() ? "dos bairros da rota" : "deste bairro"}</small></span><input type="checkbox" role="switch" id="rota-edls" ${incluirEdls ? "checked" : ""}></label>${seletorBairro()}`, `${resumoTerritorio()} · ${incluirEdls ? "com EDLs" : "sem EDLs"}`)}<label class="rota-edls"><span><b>Só o que falta</b><small>${soFalta ? `${feitasAqui} já registradas ocultas` : `Ocultar as ${feitasAqui} já registradas`}</small></span><input type="checkbox" role="switch" id="so-falta" ${soFalta ? "checked" : ""}></label>${campoBusca}${gps}${itens || (soFalta ? '<p class="sub">Tudo registrado por aqui.</p>' : "")}`;
  ligarBusca(m, "rota", cursor);
}
let gl: Awaited<ReturnType<typeof import("./mapa").criarMapa>> | null = null, glBairro = "", glAbrindo = false, ver = { ovt: true, edl: true };
function dadosMapa(): DadosMapa {
  const ovt: PontoMapa[] = ovtsVistas().map((p) => ({ tipo: "ovt", id: p.id, lat: p.lat, lon: p.lon, rotulo: p.codigo, estado: estado(p).classe as PontoMapa["estado"] }));
  const edl: PontoMapa[] = edlsVistas().filter((x) => x.lat !== null).map((x) => ({ tipo: "edl", id: x.id, lat: x.lat!, lon: x.lon!, rotulo: `${x.quantidade ?? 0} EDLs`, categoria: x.categoria, estado: pendenteEdl(x.id) ? "salvo" : ultimaEdl(x) ? "env" : "" }));
  return { contorno: filtroAtivo() ? null : rota?.contorno, pontos: [...ovt, ...edl], eu: minhaPos };
}
function fecharGl() { gl?.destruir(); gl = null; glBairro = ""; }
function abrirPonto(tipo: "ovt" | "edl", id: number) {
  if (tipo === "edl") { const x = rota?.edls?.find((y) => y.id === id); if (x) formEdl(x); }
  else { const p = acharPalheta(id); if (p) abrirPalheta(p); }
}
function usarSvg() {
  const s = document.querySelector("#mapa-slot");
  if (!s || !rota) return;
  s.innerHTML = `<p class="demo">Sem internet: mapa simplificado, sem as ruas.</p>${mapaSvg(ovtsVistas())}`;
  ligarMapa();
}
async function montarGl() {
  const el = document.querySelector("#mapa-gl") as HTMLElement | null;
  if (!el || glAbrindo) return;
  if (!navigator.onLine && !(await caches.has?.("aedes-campo-mapa").catch(() => false))) { usarSvg(); return; }
  glAbrindo = true;
  try {
    const { criarMapa } = await import("./mapa");
    const novo = await criarMapa(el, dadosMapa(), abrirPonto);
    if (tela !== "mapa" || !document.body.contains(el)) novo.destruir();
    else { gl = novo; glBairro = chaveVista(); gl.filtrar(ver); document.querySelector("#mapa-msg")?.remove(); }
  } catch { usarSvg(); } finally { glAbrindo = false; }
}
function ligarMapa() {
  const s = $("#mapa") as unknown as SVGSVGElement;
  let ini: { x: number; y: number; vx: number; vy: number } | null = null, moveu = false;
  s.onpointerdown = (e) => { ini = { x: e.clientX, y: e.clientY, vx: vista.x, vy: vista.y }; moveu = false; };
  s.onpointermove = (e) => {
    if (!ini) return;
    const dx = e.clientX - ini.x, dy = e.clientY - ini.y;
    if (Math.hypot(dx, dy) > 6) moveu = true;
    if (!moveu) return;
    const k = 360 / vista.z / s.getBoundingClientRect().width;
    vista.x = ini.vx - dx * k; vista.y = ini.vy - dy * k;
    s.setAttribute("viewBox", `${vista.x} ${vista.y} ${360 / vista.z} ${420 / vista.z}`);
  };
  s.onpointerup = (e) => {
    ini = null;
    if (moveu) return;
    const g = (document.elementFromPoint(e.clientX, e.clientY) as Element | null)?.closest("[data-p],[data-e]") as Element | null;
    const x = g?.hasAttribute("data-e") ? rota?.edls?.find((y) => y.id === Number(g.getAttribute("data-e"))) : null;
    if (x) { formEdl(x); return; }
    const p = g ? acharPalheta(Number(g.getAttribute("data-p"))) : undefined;
    if (p) abrirPalheta(p);
  };
}
function zoom(f: number) {
  if (!f) vista = { x: 0, y: 0, z: 1 };
  else { const cx = vista.x + 180 / vista.z, cy = vista.y + 210 / vista.z, z = Math.max(1, Math.min(14, vista.z * f)); vista = { x: cx - 180 / z, y: cy - 210 / z, z }; }
  pintar();
}
function pedirGps() {
  if (!navigator.geolocation) { avisoGps = "Este aparelho não informa a localização."; pintar(); return; }
  avisoGps = "";
  navigator.geolocation.getCurrentPosition((p) => { minhaPos = [p.coords.latitude, p.coords.longitude]; pintar(); gl?.irPara(minhaPos); }, () => { avisoGps = "Não foi possível obter a localização. Confira a permissão e o GPS."; pintar(); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}
function formulario(p: Palheta, soVisita = false) {
  fecharGl();
  const atual = estado(p).sit, recuperar = !soVisita && (!!p.ciclo_origem || ["fechado", "recusado", "recuperada"].includes(atual));
  const doCiclo = p.ciclo_origem ? rota?.palhetas.find((x) => x.codigo === p.codigo) : p;
  let sit = recuperar ? "recuperada" : atual, contar = false;
  const dist = minhaPos ? `<br>A ${distancia(metros(minhaPos, [p.lat, p.lon]))} de você` : "";
  const hist = blocoHistorico(p), oc = ocorrencias(p);
  const avisoReinc = oc.reincidente ? `<p class="aviso-reinc"><b>Reincidente:</b> ${esc(oc.texto)} nos últimos 6 ciclos. Se puder, tente outro horário ou combine o acesso com o morador.</p>` : "";
  $("#tela").innerHTML = `${recuperar ? '<p class="ficha-rec">Ficha de Recuperação</p>' : ""}<h1>${esc(p.codigo)}</h1>${avisoReinc}${ehAgente && !p.na_rota && !p.ciclo_origem ? '<p class="demo">Esta OVT está fora da sua rota. O registro continua permitido.</p>' : ""}${p.ciclo_origem ? `<p class="demo">Palheta do ciclo ${p.ciclo_origem} de ${p.ano_origem}, não recolhida. Fica fora dos índices.</p>` : ""}<p class="sub">${esc(endereco(p))}${p.quarteirao ? ` · QT ${esc(p.quarteirao)}` : ""}${p.tipo_imovel ? ` · Tipo ${esc(p.tipo_imovel)}` : ""}<br>${esc(p.bairro)} · ${esc(p.ds)}<br>${rotuloPosicao}: ${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}${p.confianca === "baixa" ? " (posição a conferir)" : ""}${dist}</p><a class="sec lnk" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}">Abrir no mapa do celular</a>${hist}<form id="f" novalidate>${campoData(recuperar ? "Data do recolhimento" : "Data da visita")}${recuperar ? `<p><b>Palheta recuperada</b></p><div role="group" aria-label="Destino da palheta" class="ops"><button type="button" data-c="0" aria-pressed="true">Substituída, sem contagem</button><button type="button" data-c="1" aria-pressed="false">Enviar para contagem</button></div><p class="sub">Recomendado: substituir. A contagem é opcional e fica fora dos índices.</p>` : `<div role="group" aria-label="Situação" class="ops">${SIT.map(([k, n]) => `<button type="button" data-s="${k}" aria-pressed="${k === sit}">${esc(n)}</button>`).join("")}</div>`}<label>Novo endereço (se mudou)<input id="end" maxlength="120" autocomplete="off"></label><label>Observação<input id="obs-visita" maxlength="200" autocomplete="off" placeholder="Algo para o supervisor ou o laboratório saber"></label><p class="err" id="msg" role="alert"></p><button class="pri">Salvar no aparelho</button>${recuperar && doCiclo ? '<button type="button" class="sec" id="so-visita">Não é recuperação: registrar visita</button>' : ""}<button type="button" class="sec" id="voltar">Voltar</button></form>`;
  scrollTo(0, 0);
  const soV = document.querySelector("#so-visita") as HTMLButtonElement | null;
  if (soV && doCiclo) soV.onclick = () => formulario(doCiclo, true);
  const lerCampoData = ligarData();
  $("#tela").querySelectorAll<HTMLButtonElement>("[data-s]").forEach((b) => { b.onclick = () => { sit = b.dataset.s!; $("#tela").querySelectorAll("[data-s]").forEach((x) => x.setAttribute("aria-pressed", String((x as HTMLElement).dataset.s === sit))); }; });
  $("#tela").querySelectorAll<HTMLButtonElement>("[data-c]").forEach((b) => { b.onclick = () => { contar = b.dataset.c === "1"; $("#tela").querySelectorAll("[data-c]").forEach((x) => x.setAttribute("aria-pressed", String(((x as HTMLElement).dataset.c === "1") === contar))); }; });
  $("#voltar").onclick = pintar;
  ($("#f") as HTMLFormElement).onsubmit = async (ev) => {
    ev.preventDefault();
    if (!sit) { $("#msg").textContent = "Escolha a situação."; return; }
    const d = lerCampoData(), end = ($("#end") as HTMLInputElement).value.trim(), obs = ($("#obs-visita") as HTMLInputElement).value.trim();
    if (!d) { $("#msg").textContent = "Informe uma data válida em dd/mm/aaaa."; return; }
    if (d > iso()) { $("#msg").textContent = "A data não pode ser futura."; return; }
    const ocorrido = d === iso() ? new Date().toISOString() : `${d}T12:00:00-03:00`;
    const e: Evento = { id: uuid(), palheta_id: p.id, tipo: "visita", ocorrido_em: ocorrido, codigo: p.codigo, dados: { situacao: sit, ...(sit === "recuperada" ? { contar } : {}), ...(end ? { endereco_novo: end } : {}), ...(obs ? { observacao: obs } : {}) }, estado: "fila" };
    await gravarEvento(e); // Só confirma depois de estar gravado no aparelho.
    fila = await lerFila(); pintar(); sincronizar();
  };
}

async function baixarBairro(c: Rota["ciclo"], bairro: number, escolhida?: boolean) {
  baixando = true; if (!$("#f")) pintar();
  try {
    const r = await pedir<{ contorno: any; palhetas: Palheta[]; edls: Edl[]; recuperar: Palheta[] }>(`/api/v1/demo/ciclos/${c.id}/rota${bairro ? `/${bairro}` : ""}`);
    const manual = bairro !== 0 && (escolhida ?? (rota?.bairro === bairro && !!rota?.manual));
    const manter = bairro === 0 && rota?.bairro === 0, filtroDs = manter && r.palhetas.some((p) => p.ds === rota!.filtroDs) ? rota!.filtroDs : undefined, filtroBairro = manter && r.palhetas.some((p) => p.bairro_id === rota!.filtroBairro) ? rota!.filtroBairro : undefined;
    rota = { v: 2, manual, filtroDs, filtroBairro, ciclo: c, bairro, contorno: r.contorno, palhetas: r.palhetas, edls: r.edls, recuperar: r.recuperar, baixada: new Date().toISOString(), pessoa: pessoaAtual };
    await gravarRota(rota);
    vista = { x: 0, y: 0, z: 1 };
  } catch { avisoEnvio = "Não foi possível baixar a rota. Tente quando houver sinal."; } finally { baixando = false; }
}
function telaSemRota() {
  const botao = (t: string) => `<button class="sec" id="atualizar">${t}</button>`;
  if (estadoRota === "carregando") return '<p class="sub" role="status">Buscando o ciclo aberto…</p>';
  if (estadoRota === "sem_login") return '<p class="sub">Entre com seu e-mail @cesar.school para baixar a rota.</p><a class="pri lnk" href="/?voltar=/campo">Entrar</a>';
  if (estadoRota === "sem_perfil") return '<p class="sub">Esta conta não tem acesso ao app de campo.</p>';
  if (estadoRota === "sem_sinal") return `<p class="sub" role="status">Sem internet. A rota será buscada quando o sinal voltar.</p>${botao("Tentar agora")}`;
  if (estadoRota === "falha") return `<p class="err" role="alert">Não foi possível falar com o servidor. Tentando de novo automaticamente.</p>${botao("Tentar agora")}`;
  if (estadoRota === "sem_ciclo") return `<p class="sub">Nenhum ciclo aberto no momento.</p>${botao("Verificar novamente")}`;
  if (!bairros.length) return `<p class="sub">O ciclo ${cicloAberto?.numero} de ${cicloAberto?.ano} não tem bairros disponíveis.</p>${botao("Verificar novamente")}`;
  return `<p class="sub">Ciclo ${cicloAberto?.numero} de ${cicloAberto?.ano}. Escolha o bairro enquanto há sinal. Depois a rota funciona sem internet.</p>${seletorBairro()}${baixando ? '<p class="sub" role="status">Baixando…</p>' : ""}`;
}
async function baixarRota() {
  const repintar = () => { if (!rota && !$("#f")) pintar(); };
  if (!navigator.onLine) { estadoRota = "sem_sinal"; repintar(); return; }
  if (!rota && estadoRota !== "pronto") { estadoRota = "carregando"; repintar(); }
  try {
    const e = await pedir<{ ciclos: { id: number; ano: number; numero: number; coleta: string; status: string }[] }>("/api/v1/demo/estado");
    const c = e.ciclos.find((x) => x.status === "aberto") ?? null;
    cicloAberto = c;
    if (!c) { bairros = []; estadoRota = "sem_ciclo"; if (rota && !fila.length) { await apagarRota(); rota = undefined; } if (!$("#f")) pintar(); return; }
    bairros = await pedir<Bairro[]>(`/api/v1/demo/ciclos/${c.id}/bairros`);
    // O agente abre na rota inteira, a menos que tenha escolhido um bairro.
    const alvo = ehAgente && bairros.some((b) => b.na_rota) && !rota?.manual ? 0 : rota && bairros.some((b) => b.id === rota!.bairro) ? rota.bairro : null;
    if (alvo !== null && (!rota || rota.ciclo.id === c.id || !fila.length)) await baixarBairro(c, alvo);
    else if (rota && !fila.length) { await apagarRota(); rota = undefined; }
    estadoRota = "pronto";
    if (!$("#f")) pintar();
  } catch (e) { const m = (e as Error).message; estadoRota = m === "401" ? "sem_login" : m === "403" ? "sem_perfil" : navigator.onLine ? "falha" : "sem_sinal"; repintar(); } // Com rota guardada, o trabalho continua.
}

async function sincronizar() {
  if (enviando || !navigator.onLine) { pintarRede(); return; }
  enviando = true; avisoEnvio = ""; pintarRede();
  let houveEnvio = false;
  try {
    for (;;) {
      fila = await lerFila();
      const lote = fila.filter((e) => e.estado !== "erro").sort((a, b) => a.ocorrido_em.localeCompare(b.ocorrido_em)).slice(0, LOTE);
      if (!lote.length) break;
      const r = await pedir<{ resultados: { id: string; status: string; motivo?: string }[] }>("/api/v1/demo/eventos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventos: lote.map(({ estado: _e, motivo: _m, codigo: _c, ...x }) => x) }) });
      for (const x of r.resultados) {
        // Só sai do aparelho o que o servidor confirmou.
        if (x.status === "gravado" || x.status === "duplicado") { await tirarEvento(x.id); houveEnvio = true; }
        else if (x.status === "rejeitado") { const e = lote.find((y) => y.id === x.id); if (e) await gravarEvento({ ...e, estado: "erro", motivo: x.motivo }); }
        else throw new Error("falha temporária");
      }
    }
  } catch (e) { const m = (e as Error).message; avisoEnvio = m === "401" ? "Sua sessão expirou. Os registros continuam salvos. Entre novamente para enviar." : m === "403" ? "Esta conta não envia registros de campo. Os registros continuam salvos." : navigator.onLine ? "O sinal oscilou. Os registros continuam salvos e o envio será repetido." : ""; }
  enviando = false;
  fila = await lerFila();
  if (houveEnvio) await baixarRota();
  if ($("#f") === null) pintar(); else pintarRede();
}

document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest("button");
  if (!a) return;
  if (a.dataset.t) { tela = a.dataset.t as typeof tela; pintar(); }
  else if (a.dataset.z) zoom(Number(a.dataset.z));
  else if (a.dataset.e) { const x = rota?.edls?.find((y) => y.id === Number(a.dataset.e)); if (x) formEdl(x); }
  else if (a.dataset.p) { const p = acharPalheta(Number(a.dataset.p)); if (p) abrirPalheta(p); }
  else if (a.id === "tema") { const t = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro"; document.documentElement.dataset.tema = t; try { localStorage.setItem("aedes.tema", t); } catch { /* preferência opcional */ } pintarTema(); }
  else if (a.id === "enviar") sincronizar();
  else if (a.id === "gps") pedirGps();
  else if (a.id === "atualizar") baixarRota().then(pintar);
});
document.addEventListener("change", async (e) => {
  const t = e.target as HTMLSelectElement;
  if (t.id === "so-falta") { soFalta = (t as unknown as HTMLInputElement).checked; try { localStorage.setItem("aedes.campo.sofalta", soFalta ? "1" : "0"); } catch { /* vale só nesta tela */ } pintar(); return; }
  if (t.id === "rota-edls") { incluirEdls = (t as unknown as HTMLInputElement).checked; pintar(); return; }
  if (t.id === "ver-ovt" || t.id === "ver-edl") { ver = { ...ver, [t.id.slice(4)]: (t as unknown as HTMLInputElement).checked }; gl?.filtrar(ver); return; }
  if (t.id === "f-ds") {
    if (!rotaInteira() && cicloAberto) await baixarBairro(cicloAberto, 0, false);
    if (rotaInteira()) { rota!.filtroDs = t.value || undefined; rota!.filtroBairro = undefined; vista = { x: 0, y: 0, z: 1 }; await gravarRota(rota!); }
    pintar(); return;
  }
  if (t.id === "bairro" && temMinhaRota()) {
    const id = Number(t.value), meu = !id || bairrosDaRota().some((b) => b.id === id && b.na_rota);
    if (!meu && cicloAberto) await baixarBairro(cicloAberto, id, true);
    else if (meu) {
      if (!rotaInteira() && cicloAberto) await baixarBairro(cicloAberto, 0, false);
      if (rotaInteira()) { rota!.filtroBairro = id || undefined; vista = { x: 0, y: 0, z: 1 }; await gravarRota(rota!); }
    }
    pintar(); return;
  }
  if (t.id === "bairro" && t.value && cicloAberto) { await baixarBairro(cicloAberto, Number(t.value), true); pintar(); }
});
addEventListener("online", () => { sincronizar(); baixarRota(); });
addEventListener("offline", () => { pintarRede(); if (!rota) baixarRota(); });
document.addEventListener("visibilitychange", () => { if (document.hidden) return; sincronizar(); if (!rota && estadoRota !== "pronto") baixarRota(); });
setInterval(sincronizar, 30000);
setInterval(() => { if (!rota && estadoRota === "falha" && !document.hidden) baixarRota(); }, 15000);
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/campo-sw.js", { scope: "/campo" }).catch(() => {});
  // Versão nova só recarrega fora de um formulário, para não perder o que está sendo digitado.
  let novaVersao = false;
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data === "nova-versao") { novaVersao = true; if (!document.querySelector("#f")) location.reload(); } });
  document.addEventListener("click", () => setTimeout(() => { if (novaVersao && !document.querySelector("#f")) location.reload(); }, 0));
}

type Agente = { id: number; nome: string };
const nomeAgente = (a: Agente) => a.nome.replace(" Exemplo", "");
/** O envio usa o agente da sessão, então a troca espera a fila esvaziar e exige internet. */
async function abrirAgentes(lista: Agente[]) {
  const d = $("#agentes") as HTMLDialogElement;
  fila = await lerFila();
  const trava = fila.length ? `Envie os ${fila.length} registros guardados antes de trocar de agente.` : enviando ? "Aguarde o envio terminar." : !navigator.onLine ? "A troca de agente precisa de internet." : "";
  d.innerHTML = `<h2 id="agentes-t">Atuar como qual agente?</h2><p class="sub" id="agentes-msg" role="status">${esc(trava || "Pessoas de exemplo da demonstração.")}</p>${lista.map((a) => `<button type="button" data-a="${a.id}" aria-pressed="${a.id === pessoaAtual}" ${trava ? "disabled" : ""}>${esc(nomeAgente(a))}</button>`).join("")}<button type="button" data-fechar>Fechar</button>`;
  (d.querySelector("[data-fechar]") as HTMLElement).onclick = () => d.close();
  d.querySelectorAll<HTMLButtonElement>("[data-a]").forEach((b) => { b.onclick = async () => {
    if (Number(b.dataset.a) === pessoaAtual) { d.close(); return; }
    // Uma ficha aberta seria perdida e ficaria com o agente errado.
    if (document.querySelector("#f") && !confirm("Há uma ficha aberta e não salva. Trocar mesmo assim?")) return;
    d.querySelectorAll<HTMLButtonElement>("[data-a]").forEach((x) => { x.disabled = true; });
    try { await trocarAgente(Number(b.dataset.a)); location.reload(); }
    catch { $("#agentes-msg").textContent = "Não foi possível trocar. Tente novamente."; d.querySelectorAll<HTMLButtonElement>("[data-a]").forEach((x) => { x.disabled = false; }); }
  }; });
  d.showModal();
}
async function trocarAgente(id: number) {
  const r = await fetch("/api/v1/auth/perfil", { method: "PUT", headers: { "Content-Type": "application/json", "X-Aedes-App": "campo" }, body: JSON.stringify({ agente_id: id }) });
  if (!r.ok) throw new Error(String(r.status));
}

(async () => {
  [rota, fila] = await Promise.all([lerRota(), lerFila()]);
  if (rota && rota.v !== 2) { await apagarRota(); rota = undefined; } // Rota de teste de versões anteriores.
  // A rota tem endereços, por isso expira depois do último download. Registro pendente impede apagar.
  if (rota && !fila.length && Date.parse(rota.baixada) + VALIDADE_DIAS * 86400000 < Date.now()) { await apagarRota(); rota = undefined; }
  pintarTema(); pintar();
  navigator.storage?.persist?.();
  try {
    const x = await pedir<{ mascarado: boolean; sem_login: boolean; perfil: string; agentes: Agente[]; pessoa: Agente | null }>("/api/v1/auth/sessao");
    rotuloPosicao = x.mascarado ? "Posição aproximada" : "Local exato"; pessoaAtual = x.pessoa?.id ?? 0; ehAgente = x.perfil === "agente" && !!x.pessoa;
    if (!x.sem_login && x.agentes.length) {
      const l = $("#perfil"), nome = x.pessoa ? nomeAgente(x.pessoa) : "Escolher agente";
      l.hidden = false; l.textContent = nome; l.setAttribute("aria-label", `Agente: ${nome}. Trocar`); l.onclick = () => abrirAgentes(x.agentes);
    }
    // Outra pessoa da demonstração não herda a rota guardada, salvo se houver registro a enviar.
    if (rota && (rota.pessoa ?? 0) !== pessoaAtual && !fila.length) { await apagarRota(); rota = undefined; pintar(); }
  } catch { /* Sem sinal: continua com a rota guardada. */ }
  await baixarRota();
  sincronizar();
})();
