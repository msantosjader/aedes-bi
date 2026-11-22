// Audita as telas com axe-core. Uso: node scripts/auditar-acessibilidade.mjs [URL]. Só navega e bloqueia qualquer gravação.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const axe = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const base = (process.argv[2] ?? "http://localhost:8080").replace(/\/$/, "");
const telas = ["visao", "ovitrampas", "ocorrencias", "edls", "operacao", "clima", "chuva", "temperatura", "abastecimento", "infodengue", "relacoes", "painel", "ciclos", "recebimento", "laboratorio", "conferencia", "pendencias", "manutencao", "administracao", "importar", "dados", "arquivos", "processamento", "qualidade", "campo"];
const navegador = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const achados = new Map();
let falhas = 0, analisadas = 0;
for (const tema of ["claro", "escuro"]) for (const [nome, largura, altura] of [["desktop", 1440, 900], ["celular", 390, 844]]) {
  const contexto = await navegador.newContext({ viewport: { width: largura, height: altura }, serviceWorkers: "block", colorScheme: tema === "escuro" ? "dark" : "light" });
  await contexto.addInitScript((t) => { try { localStorage.setItem("aedes.tema", t); } catch { /* opcional */ } }, tema);
  await contexto.route("**/api/**", (r) => (r.request().method() === "GET" ? r.continue() : r.abort()));
  const p = await contexto.newPage();
  for (const tela of telas) {
    try {
      await p.goto("about:blank");
      await p.goto(tela === "campo" ? `${base}/campo` : `${base}/#${tela === "ocorrencias" ? "ovitrampas" : tela}`, { waitUntil: "domcontentloaded" });
      await p.waitForTimeout(1800);
      if (tela === "ocorrencias") { await p.click('.ovt-visoes button:has-text("Ocorrências")'); await p.waitForSelector(".oc-tipos"); await p.waitForTimeout(900); }
      await p.evaluate(axe);
      const r = await p.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }));
      analisadas++;
      for (const v of r.violations) {
        const a = achados.get(v.id) ?? { impacto: v.impact, ajuda: v.help, telas: new Set(), nos: 0, exemplos: new Set() };
        a.telas.add(tela); a.nos += v.nodes.length;
        for (const n of v.nodes.slice(0, 2)) if (a.exemplos.size < 6) a.exemplos.add(`${tela}/${tema}/${nome}: ${n.target.join(" ")} ${n.any?.[0]?.data?.contrastRatio ? `(${n.any[0].data.fgColor} em ${n.any[0].data.bgColor}, ${n.any[0].data.contrastRatio})` : ""}`);
        achados.set(v.id, a);
      }
    } catch (e) { falhas++; console.log(`falha em ${tela} (${tema}, ${nome}): ${e.message.split("\n")[0]}`); }
  }
  await contexto.close();
}
await navegador.close();
const ordem = { critical: 0, serious: 1, moderate: 2, minor: 3 };
const lista = [...achados.entries()].sort((a, b) => ordem[a[1].impacto] - ordem[b[1].impacto]);
for (const [id, a] of lista) { console.log(`${a.impacto} ${id}: ${a.ajuda} (${a.nos} ocorrências, ${a.telas.size} telas: ${[...a.telas].join(", ")})`); for (const x of a.exemplos) console.log(`  ${x}`); }
console.log(`${analisadas} análises, ${falhas} falhas. ${lista.length ? `${lista.length} regras com problema` : "Nenhum problema automático encontrado"}`);
process.exit(lista.length || falhas ? 1 : 0);
