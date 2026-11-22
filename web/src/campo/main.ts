// App de campo sem framework: carrega rápido em 3G e funciona sem internet.
type Palheta = { id: number; codigo: string; ds: string; bairro: string; ordem: number; quarteirao: number; logradouro: string; numero: string; tipo_imovel: string; situacao: string | null };
type Rota = { ciclo: { id: number; ano: number; numero: number; coleta: string }; palhetas: Palheta[]; baixada: string };
type Evento = { id: string; palheta_id: number; tipo: "visita"; ocorrido_em: string; dados: Record<string, unknown>; estado?: "fila" | "erro"; motivo?: string };

const SIT: [string, string][] = [["visitado", "Visitado"], ["fechado", "Fechado"], ["recusado", "Recusado"], ["ovt_seca", "OVT seca"], ["ovt_extraviada", "OVT extraviada"], ["palheta_extraviada", "Palheta extraviada"]];
const NOME: Record<string, string> = { ...Object.fromEntries(SIT), recuperada: "Recuperada" };
const LOTE = 20, ESPERA = 15000, VALIDADE_DIAS = 45;
const $ = (s: string) => document.querySelector(s) as HTMLElement;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hoje = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const uuid = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));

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

let rota: Rota | undefined, fila: Evento[] = [], tela: "rota" | "recuperar" | "envio" = "rota", bairro = "", enviando = false, avisoEnvio = "";

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ESPERA);
  try {
    const r = await fetch(url, { ...init, signal: c.signal, cache: "no-store" });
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

function pintarRede() {
  const n = fila.length;
  $("#rede").textContent = enviando ? "Enviando…" : !navigator.onLine ? `Sem internet${n ? ` · ${n} no aparelho` : ""}` : n ? `${n} a enviar` : "Tudo enviado";
}
function pintarNav() {
  $("nav").innerHTML = ([["rota", "Minha rota"], ["recuperar", "Recuperação"], ["envio", `Envio${fila.length ? ` (${fila.length})` : ""}`]] as const).map(([k, n]) => `<button data-t="${k}" ${tela === k ? 'aria-current="page"' : ""}>${esc(n)}</button>`).join("");
}
function item(p: Palheta) {
  const e = estado(p);
  return `<button class="item ${e.classe}" data-p="${p.id}"><b>${p.ordem}. ${esc(p.codigo)}</b><span class="est">${esc(e.sit ? NOME[e.sit] ?? e.sit : e.texto)}</span><small>${esc(p.logradouro)}, ${esc(p.numero)} · QT ${esc(p.quarteirao)} · ${e.sit ? esc(e.texto) : ""}</small></button>`;
}
function pintar() {
  pintarRede(); pintarNav();
  const m = $("#tela");
  if (tela === "envio") {
    m.innerHTML = `<h1>Envio</h1><p class="sub">${fila.length ? `${fila.length} registros guardados neste aparelho. Eles são enviados sozinhos quando houver sinal.` : "Nenhum registro aguardando envio."}</p>${avisoEnvio ? `<p class="err" role="alert">${esc(avisoEnvio)}</p>` : ""}${fila.map((e) => { const p = rota?.palhetas.find((x) => x.id === e.palheta_id); return `<div class="item salvo"><b>${esc(p?.codigo ?? e.palheta_id)}</b><span class="est">${e.estado === "erro" ? "Erro" : "Salvo"}</span><small>${esc(NOME[String(e.dados.situacao)])}${e.motivo ? ` · ${esc(e.motivo)}` : ""}</small></div>`; }).join("")}<button class="pri" id="enviar" ${!fila.length || enviando ? "disabled" : ""}>Enviar agora</button><button class="sec" id="atualizar">Baixar rota de novo</button>`;
    return;
  }
  if (!rota) { m.innerHTML = `<p class="demo">Demonstração com dados fictícios.</p><h1>Sem rota no aparelho</h1><p class="sub">Conecte-se uma vez, com um ciclo aberto, para baixar a rota. Depois ela funciona sem internet.</p><button class="pri" id="atualizar">Baixar rota</button>`; return; }
  const bairros = [...new Set(rota.palhetas.map((p) => p.bairro))];
  if (!bairros.includes(bairro)) bairro = bairros[0];
  const doBairro = rota.palhetas.filter((p) => p.bairro === bairro);
  const lista = tela === "recuperar" ? doBairro.filter((p) => ["fechado", "recusado", "recuperada"].includes(estado(p).sit)) : doBairro;
  const feitas = doBairro.filter((p) => estado(p).sit).length;
  m.innerHTML = `<p class="demo">Demonstração com dados fictícios.</p><h1>${tela === "rota" ? `Ciclo ${rota.ciclo.numero}: ${feitas} de ${doBairro.length}` : "Recuperação"}</h1><p class="sub">${tela === "rota" ? "Toque na armadilha para registrar." : "Palhetas que não foram recolhidas com as demais."}</p><label>Bairro<select id="bairro">${bairros.map((b) => `<option ${b === bairro ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>${lista.map(item).join("") || '<p class="sub">Nada a recuperar neste bairro.</p>'}`;
}
function formulario(p: Palheta) {
  const recuperar = tela === "recuperar", atual = estado(p).sit;
  let sit = recuperar ? "recuperada" : atual;
  $("#tela").innerHTML = `<h1>${esc(p.codigo)}</h1><p class="sub">${esc(p.logradouro)}, ${esc(p.numero)} · QT ${esc(p.quarteirao)} · Tipo ${esc(p.tipo_imovel)}<br>${esc(p.bairro)} · ${esc(p.ds)}</p><form id="f"><label>${recuperar ? "Data do recolhimento" : "Data da visita"}<input type="date" id="data" required max="${hoje()}" value="${hoje()}"></label>${recuperar ? "<p><b>Palheta recuperada</b></p>" : `<div role="group" aria-label="Situação" class="ops">${SIT.map(([k, n]) => `<button type="button" data-s="${k}" aria-pressed="${k === sit}">${esc(n)}</button>`).join("")}</div>`}<label>Novo endereço (se mudou)<input id="end" maxlength="120" autocomplete="off"></label><p class="err" id="msg" role="alert"></p><button class="pri">Salvar no aparelho</button><button type="button" class="sec" id="voltar">Voltar</button></form>`;
  $("#tela").querySelectorAll<HTMLButtonElement>("[data-s]").forEach((b) => { b.onclick = () => { sit = b.dataset.s!; $("#tela").querySelectorAll("[data-s]").forEach((x) => x.setAttribute("aria-pressed", String((x as HTMLElement).dataset.s === sit))); }; });
  $("#voltar").onclick = pintar;
  ($("#f") as HTMLFormElement).onsubmit = async (ev) => {
    ev.preventDefault();
    if (!sit) { $("#msg").textContent = "Escolha a situação."; return; }
    const d = ($("#data") as HTMLInputElement).value, end = ($("#end") as HTMLInputElement).value.trim();
    if (!d || d > hoje()) { $("#msg").textContent = "A data não pode ser futura."; return; }
    const ocorrido = d === hoje() ? new Date().toISOString() : `${d}T12:00:00-03:00`;
    const e: Evento = { id: uuid(), palheta_id: p.id, tipo: "visita", ocorrido_em: ocorrido, dados: { situacao: sit, ...(end ? { endereco_novo: end } : {}) }, estado: "fila" };
    await gravarEvento(e); // Só confirma depois de estar gravado no aparelho.
    fila = await lerFila(); pintar(); sincronizar();
  };
}

async function baixarRota() {
  if (!navigator.onLine) return;
  try {
    const e = await pedir<{ ciclos: { id: number; ano: number; numero: number; coleta: string; status: string }[] }>("/api/v1/demo/estado");
    const c = e.ciclos.find((x) => x.status === "aberto");
    if (!c) { if (rota && !fila.length) { await apagarRota(); rota = undefined; } pintar(); return; }
    const palhetas = await pedir<Palheta[]>(`/api/v1/demo/ciclos/${c.id}/palhetas`);
    rota = { ciclo: c, palhetas, baixada: new Date().toISOString() };
    await gravarRota(rota);
    if ($("#f") === null) pintar();
  } catch { /* Sem sinal: continua com a rota guardada. */ }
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
      const r = await pedir<{ resultados: { id: string; status: string; motivo?: string }[] }>("/api/v1/demo/eventos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventos: lote.map(({ estado: _e, motivo: _m, ...x }) => x) }) });
      for (const x of r.resultados) {
        // Só sai do aparelho o que o servidor confirmou.
        if (x.status === "gravado" || x.status === "duplicado") { await tirarEvento(x.id); houveEnvio = true; }
        else if (x.status === "rejeitado") { const e = lote.find((y) => y.id === x.id); if (e) await gravarEvento({ ...e, estado: "erro", motivo: x.motivo }); }
        else throw new Error("falha temporária");
      }
    }
  } catch { avisoEnvio = navigator.onLine ? "O sinal oscilou. Os registros continuam salvos e o envio será repetido." : ""; }
  enviando = false;
  fila = await lerFila();
  if (houveEnvio) await baixarRota();
  if ($("#f") === null) pintar(); else pintarRede();
}

document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest("button");
  if (!a) return;
  if (a.dataset.t) { tela = a.dataset.t as typeof tela; pintar(); }
  else if (a.dataset.p) { const p = rota?.palhetas.find((x) => x.id === Number(a.dataset.p)); if (p) formulario(p); }
  else if (a.id === "enviar") sincronizar();
  else if (a.id === "atualizar") baixarRota().then(pintar);
});
document.addEventListener("change", (e) => { const t = e.target as HTMLSelectElement; if (t.id === "bairro") { bairro = t.value; pintar(); } });
addEventListener("online", () => { sincronizar(); baixarRota(); });
addEventListener("offline", pintarRede);
document.addEventListener("visibilitychange", () => { if (!document.hidden) sincronizar(); });
setInterval(sincronizar, 30000);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/campo-sw.js", { scope: "/campo" }).catch(() => {});

(async () => {
  [rota, fila] = await Promise.all([lerRota(), lerFila()]);
  // A rota tem endereços, por isso expira. Registro pendente impede apagar.
  if (rota && !fila.length && Date.parse(rota.ciclo.coleta) + VALIDADE_DIAS * 86400000 < Date.now()) { await apagarRota(); rota = undefined; }
  pintar();
  navigator.storage?.persist?.();
  await baixarRota();
  sincronizar();
})();
