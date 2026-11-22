// Guarda o app e o mapa já visto. A API não passa por aqui, porque os registros têm fila própria.
const CACHE = "aedes-campo-v2", MAPA = "aedes-campo-mapa", LIMITE_MAPA = 500;

async function guardarApp(avisar = false) {
  const r = await fetch("/campo.html", { cache: "no-store" });
  if (!r.ok) throw new Error("app indisponível");
  const html = await r.clone().text();
  const c = await caches.open(CACHE), antes = await c.match("/campo.html");
  const mudou = !!antes && (await antes.text()) !== html;
  const urls = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  await Promise.all([...new Set(urls)].map((u) => c.add(u)));
  await c.put("/campo.html", r);
  if (mudou && avisar) (await self.clients.matchAll()).forEach((x) => x.postMessage("nova-versao"));
}
async function doMapa(req) {
  const c = await caches.open(MAPA), salvo = await c.match(req);
  const rede = fetch(req).then(async (r) => {
    if (r.ok) {
      await c.put(req, r.clone());
      const k = await c.keys();
      if (k.length > LIMITE_MAPA) await Promise.all(k.slice(0, k.length - LIMITE_MAPA).map((x) => c.delete(x)));
    }
    return r;
  });
  if (salvo) { rede.catch(() => {}); return salvo; }
  return rede;
}
async function doApp(req) {
  const c = await caches.open(CACHE), salvo = await c.match(req);
  if (salvo) return salvo;
  const r = await fetch(req);
  if (r.ok && new URL(req.url).pathname.startsWith("/assets/")) await c.put(req, r.clone());
  return r;
}

self.addEventListener("install", (e) => e.waitUntil(guardarApp().then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE && x !== MAPA).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (u.hostname === "tiles.openfreemap.org") { e.respondWith(doMapa(e.request)); return; }
  if (u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    // Abre do aparelho na hora, mesmo com sinal ruim, e atualiza em segundo plano.
    e.respondWith(caches.match("/campo.html").then((x) => { e.waitUntil(guardarApp(true).catch(() => {})); return x || fetch(e.request); }));
    return;
  }
  e.respondWith(doApp(e.request));
});
