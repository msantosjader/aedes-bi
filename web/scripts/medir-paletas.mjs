// Mede as paletas em contraste, daltonismo e escala de cinza. Sai com erro se alguma regra falhar.
import { PALETAS as P } from "../src/paletas.ts";

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gama = (c) => { const x = Math.min(1, Math.max(0, c)); return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055; };
const linear = (h) => rgb(h).map(lin);
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const contraste = (a, b) => { const [x, y] = [lum(linear(a)), lum(linear(b))].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
// Machado, Oliveira e Fernandes (2009), severidade 1,0.
const CVD = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const simula = (h, t) => CVD[t].map((l) => { const c = linear(h); return Math.min(1, Math.max(0, l[0] * c[0] + l[1] * c[1] + l[2] * c[2])); });
const dE = (a, b) => 100 * Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));
const visoes = { normal: linear, protan: (h) => simula(h, "protan"), deutan: (h) => simula(h, "deutan"), tritan: (h) => simula(h, "tritan") };

let falhas = 0;
const regra = (nome, ok, valor) => { if (!ok) falhas++; console.log(`${ok ? "ok   " : "FALHA"} ${nome}: ${valor}`); };
const f = (x) => x.toFixed(2);

function adjacentes(nome, cores, minimo) {
  for (const [v, m] of Object.entries(visoes)) {
    const d = cores.slice(1).map((c, i) => dE(m(cores[i]), m(c)));
    regra(`${nome}, vizinhas em ${v} (ΔE >= ${minimo})`, Math.min(...d) >= minimo, d.map(f).join(" "));
  }
}

adjacentes("InfoDengue", P.infodengue.cores, 8);
adjacentes("Abastecimento", P.abastecimento.cores, 8);

for (const nome of ["ido", "idv", "ipo", "cobertura", "edl"]) {
  const seq = P[nome].cores, R = nome.toUpperCase();
  regra(`${R}, quebras crescentes e 5 classes`, seq.length === 5 && P[nome].quebras.every((q, i, a) => !i || q > a[i - 1]), P[nome].quebras.join(" "));
  adjacentes(R, seq, 8);
  for (const [v, m] of Object.entries(visoes)) {
    const l = seq.map((c) => oklab(m(c))[0]);
    regra(`${R}, claridade sempre cai em ${v}`, l.every((x, i) => !i || x < l[i - 1]), l.map(f).join(" "));
  }
  const cinza = seq.map((c) => lum(linear(c)));
  const passos = cinza.slice(1).map((x, i) => (cinza[i] + 0.05) / (x + 0.05));
  regra(`${R}, passos em cinza (razão >= 1,3)`, Math.min(...passos) >= 1.3, passos.map(f).join(" "));
  regra(`${R}, classe mais alta contra o mapa (>= 3:1)`, contraste(seq[4], P.superficies.mapa) >= 3, f(contraste(seq[4], P.superficies.mapa)));
  regra(`Contorno contra a classe mais clara de ${R} (>= 3:1)`, contraste(P.contorno, seq[0]) >= 3, f(contraste(P.contorno, seq[0])));
  for (const [v, m] of Object.entries(visoes)) {
    const d = Math.min(...seq.map((c) => dE(m(P.semDado), m(c))));
    regra(`Sem dado separado de ${R} em ${v} (ΔE >= 6, com hachura)`, d >= 6, f(d));
  }
}

const div = P.variacao.cores;
adjacentes("Variação", div, 8);
const [a, b] = [oklab(linear(div[2]))[1], oklab(linear(div[2]))[2]];
regra("Variação, centro neutro (croma <= 0,02)", Math.hypot(a, b) <= 0.02, f(Math.hypot(a, b)));
for (const [i, j] of [[0, 4], [1, 3]]) {
  const dl = Math.abs(oklab(linear(div[i]))[0] - oklab(linear(div[j]))[0]);
  regra(`Variação, braços com claridade parecida (${i}/${j} <= 0,10)`, dl <= 0.1, f(dl));
  for (const v of ["protan", "deutan", "tritan"]) {
    const d = dE(visoes[v](div[i]), visoes[v](div[j]));
    regra(`Variação, braços opostos em ${v} (ΔE >= 15)`, d >= 15, f(d));
  }
}
console.log("info  Em cinza, alta e queda têm claridade parecida por definição. Sinal e seta são obrigatórios.");

for (const [tema, t] of Object.entries(P.textos)) for (const fundo of ["fundo", "superficie"]) for (const texto of ["texto", "texto2"]) {
  const c = contraste(t[texto], t[fundo]);
  regra(`Texto ${texto} em ${fundo}, tema ${tema} (>= 4,5:1)`, c >= 4.5, f(c));
}
console.log(falhas ? `\n${falhas} regra(s) falharam` : "\nTodas as regras passaram");
process.exit(falhas ? 1 : 0);
