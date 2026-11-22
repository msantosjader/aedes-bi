// Guarda o app de campo. A API não passa por aqui, porque os registros têm fila própria.
const CACHE = "aedes-campo-v1";

async function guardarApp() {
  const r = await fetch("/campo.html", { cache: "no-store" });
  if (!r.ok) throw new Error("app indisponível");
  const html = await r.clone().text();
  const urls = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  const c = await caches.open(CACHE);
  await Promise.all([...new Set(urls)].map((u) => c.add(u)));
  await c.put("/campo.html", r);
}

self.addEventListener("install", (e) => e.waitUntil(guardarApp().then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    // Abre do aparelho na hora, mesmo com sinal ruim, e atualiza em segundo plano.
    e.respondWith(caches.match("/campo.html").then((x) => { e.waitUntil(guardarApp().catch(() => {})); return x || fetch(e.request); }));
    return;
  }
  e.respondWith(caches.match(e.request).then((x) => x || fetch(e.request)));
});
