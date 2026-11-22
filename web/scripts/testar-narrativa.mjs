import assert from "node:assert/strict";
import { ressalvas, subtitulo, titulo } from "../src/narrativa.ts";

const base = () => ({
  ciclo: { id: 60, ano: 2026, numero: 12, instalacao: "2026-06-25", coleta: "2026-07-13", versao: 1 }, ciclos: [], ultimo_ciclo: 60,
  municipio: { ido: 189.7, ido_anterior: 223.48, ido_ano_anterior: 261.16, variacao_pct: -15.1, variacao_ano_pct: -27.4, ipo: 97.7, idv: 185, cobertura: 88, palhetas: 2871, examinadas: 2527, recuperadas: 157, recuperadas_com_contagem: 0, sem_acesso: 156, extraviadas: 31, sem_informacao: 0 },
  cobertura_anterior: 92.89, serie: [], contagem: { bairros: 86, sustentada: 3, atencao: 12, amostra_baixa: 26, sem_armadilha: 8 },
  prioridades: ["Cajueiro", "Fundão", "Encruzilhada"].map((nome, id) => ({ id, nome, situacao: "sustentada" })), distritos: [], contexto: null,
});
const com = (f) => { const r = base(); f(r); return r; };

assert.equal(titulo(base()), "O IDO caiu 15,1% no ciclo 12 de 2026, mas 3 bairros seguem em elevação sustentada.");
assert.equal(titulo(com((r) => { r.municipio.variacao_pct = 20; })), "O IDO subiu 20,0% no ciclo 12 de 2026, e 3 bairros seguem em elevação sustentada.");
assert.equal(titulo(com((r) => { r.municipio.variacao_pct = 4; r.contagem.sustentada = 0; })), "O IDO ficou próximo do ciclo anterior no ciclo 12 de 2026, sem bairro em elevação sustentada.");
assert.equal(titulo(com((r) => { r.contagem.sustentada = 1; })), "O IDO caiu 15,1% no ciclo 12 de 2026, mas 1 bairro segue em elevação sustentada.");
assert.match(titulo(com((r) => { r.municipio.variacao_pct = null; })), /^O IDO foi de 189,7/);
assert.match(titulo(com((r) => { r.municipio.ido = null; })), /não tem palhetas/);
assert.equal(subtitulo(base()), "Cajueiro, Fundão e Encruzilhada são a prioridade de inspeção neste ciclo. Outros 12 bairros subiram neste ciclo e pedem acompanhamento.");
assert.equal(subtitulo(com((r) => { r.prioridades = []; r.contagem.sustentada = 0; r.contagem.atencao = 1; })), "1 bairro ficou acima do próprio padrão neste ciclo e pede acompanhamento.");
assert.equal(subtitulo(com((r) => { r.prioridades = []; r.contagem.atencao = 0; })), "Nenhum bairro ficou acima do próprio padrão neste ciclo.");
const inicio = com((r) => { r.prioridades = []; r.contagem = { bairros: 86, sustentada: 0, atencao: 0, amostra_baixa: 86, sem_armadilha: 8 }; r.municipio.variacao_pct = null; });
assert.match(titulo(inicio), /ainda sem histórico para classificar/);
assert.equal(subtitulo(inicio), "A comparação por bairro começa quando há 6 ciclos anteriores.");
const av = ressalvas(base(), "2026-11-22");
assert.ok(av[0].startsWith("344 de 2.871 palhetas"));
assert.ok(av.some((x) => x.includes("cobertura caiu de 92,9% para 88,0%")));
assert.ok(av.some((x) => x.includes("8 bairros não têm ovitrampa")));
assert.ok(av.some((x) => x.includes("há 132 dias")));
assert.ok(!ressalvas(com((r) => { r.ultimo_ciclo = 61; }), "2026-11-22").some((x) => x.includes("último ciclo")));
for (const t of [titulo(base()), subtitulo(base()), ...av]) assert.ok(!/ porque | causou | devido a /.test(t), t);
console.log("narrativa ok");
