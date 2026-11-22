import assert from "node:assert/strict";
import { tituloProximidade, janelasDoCiclo, tituloJanelas, tituloLeituras, avisoCoberturaDistrito, avisosEdl, etapaMaisLenta, pendenciasOperacao, subtituloEdl, tituloEdl, ressalvas, subtitulo, subtituloOperacao, titulo, tituloCalor, tituloOperacao, tituloRanking } from "../src/narrativa.ts";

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
const u = (nome, valor, n = 20) => ({ id: nome, nome, valor, n });
assert.equal(tituloRanking("ido", "IDO", "ciclo 12", [u("Monteiro", 499.5), u("Pequeno", 900, 4), u("Torre", 100)], 189.7, "bairro"), "Monteiro tem o maior IDO do ciclo 12: 499,5, contra 189,7 em Recife.");
assert.equal(tituloRanking("cobertura", "Cobertura", "ciclo 12", [u("A", 95), u("B", 70)], 88, "bairro"), "B tem a menor cobertura do ciclo 12: 70,0%, contra 88,0% em Recife.");
assert.match(tituloRanking("ipo", "IPO", "ciclo 12", [u("A", 100), u("B", 100), u("C", 90)], 97, "bairro"), /2 de 3 unidades têm IPO de 100%/);
assert.match(tituloRanking("ido", "IDO", "ciclo 12", [u("A", 100, 3)], 90, "bairro"), /Nenhum bairro tem amostra suficiente/);
const q = [160, 240, 340, 540];
assert.equal(tituloCalor("ido", "IDO", q, [{ nome: "A", valores: [400, 350, 100], n: [10, 10, 10] }, { nome: "B", valores: [900, 100, null], n: [2, 10, null] }], ), "A teve IDO de 340 ou mais em 2 de 3 ciclos.");
assert.match(tituloCalor("ido", "IDO", q, [{ nome: "A", valores: [10], n: [10] }]), /Nenhum bairro chegou/);
assert.match(tituloCalor("ido", "IDO", q, [{ nome: "A", valores: [400], n: [10] }, { nome: "B", valores: [400], n: [10] }]), /A e B empatam com 1 ciclo/);
assert.equal(tituloCalor("cobertura", "Cobertura", [70, 80, 90, 97], [{ nome: "A", valores: [60, 95], n: [5, 5] }]), "A ficou abaixo de 80% de cobertura em 1 de 2 ciclos.");
assert.equal(tituloCalor("ipo", "IPO", [70, 80, 90, 97], [{ nome: "A", valores: [85, 100], n: [5, 5] }]), "A ficou abaixo de 90% de IPO em 1 de 2 ciclos.");
assert.equal(avisoCoberturaDistrito("DS IV", 4, 12), "Só 4 dos 12 bairros do DS IV têm leitura neste ciclo. O valor do distrito representa apenas esses bairros.");
assert.equal(avisoCoberturaDistrito("DS I", 11, 11), null);
assert.match(avisoCoberturaDistrito("DS X", 0, 3), /Nenhum dos 3/);
assert.equal(tituloLeituras([{ ano: 2026, ciclo: 1, palhetas: 100, examinadas: 90 }, { ano: 2026, ciclo: 2, palhetas: 100, examinadas: 80 }]), "O ciclo 2 de 2026 teve a maior perda de amostra: 20,0% das palhetas ficaram fora do cálculo.");
{ const j = janelasDoCiclo("2026-06-25", "2026-07-13"); assert.deepEqual(j.map((x) => [x.de, x.ate, x.dias]), [["2026-05-28", "2026-06-10", 14], ["2026-06-11", "2026-06-24", 14], ["2026-06-25", "2026-07-13", 19]]); }
assert.equal(tituloJanelas("Recife", 85.4, 99), "Recife teve 85 mm de chuva nos 14 dias antes da instalação e 99 mm durante a exposição.");
assert.match(tituloJanelas("Recife", null, 99), /não tem chuva completa/);
assert.equal(tituloProximidade(12, 2026, 200, 180.4, 150), "No ciclo 12 de 2026, a mediana foi de 180 ovos até 200 m de uma EDL e 150 além disso.");
assert.match(tituloProximidade(1, 2026, 200, 10, 10), /foi igual/);
assert.match(tituloProximidade(1, 2026, 200, null, 10), /não tem ovitrampas/);
{ const { spearman, semSazonalidade, tituloRelacao, temSinal } = await import("../src/relacoes.ts");
  const x = Array.from({ length: 20 }, (_, i) => i), a = spearman(x, x.map((v) => v * 2)), b = spearman(x, x.map((v) => -v));
  assert.ok(Math.abs(a.r - 1) < 1e-9 && temSinal(a)); assert.ok(Math.abs(b.r + 1) < 1e-9); assert.equal(spearman([1, 2], [1, 2]), null);
  const s = semSazonalidade([{ numero: 1, x: 10, y: 100 }, { numero: 1, x: 20, y: 200 }, { numero: 2, x: 5, y: 7 }, { numero: 3, x: null, y: 1 }]);
  assert.deepEqual(s, [{ x: -5, y: -50 }, { x: 5, y: 50 }]);
  assert.match(tituloRelacao("Recife", "IDO", "chuva", [{ nome: "14 dias antes", a: { r: 0.05, inf: -0.2, sup: 0.3, n: 40 } }]), /nenhuma janela/);
  assert.match(tituloRelacao("Recife", "IDO", "chuva", [{ nome: "14 dias antes", a: { r: 0.45, inf: 0.2, sup: 0.65, n: 40 } }]), /moderada e positiva/);
  assert.match(tituloRelacao("Recife", "IDO", "chuva", [{ nome: "x", a: null }]), /ainda não tem/);
  const { sinalContexto } = await import("../src/relacoes.ts");
  const ser = [{ id: 1, ano: 2024, ciclo: 5, valor: 100 }, { id: 2, ano: 2025, ciclo: 5, valor: 100 }, { id: 3, ano: 2026, ciclo: 5, valor: 150 }];
  assert.match(sinalContexto("chuva", "nos 14 dias antes", 0.48, ser, 3).texto, /50% acima do esperado.*IDO mais alto/);
  assert.match(sinalContexto("chuva", "nos 14 dias antes", 0.48, ser.map((c) => ({ ...c, valor: 100 })), 3).texto, /perto do esperado.*Sem sinal/);
  assert.equal(sinalContexto("chuva", "x", 0.48, [ser[2]], 3), null); }
const fluxo = (o = {}) => ({ palhetas: 100, examinadas: 90, lidas: 90, coletas: 90, apoio: 95, laboratorio: 95, leitura: 90, digitacao: 90, envio: 100, sem_acesso: 5, extraviadas: 3, recuperadas: 2, sem_informacao: 0, fora_de_ordem: 0, d_coleta_apoio: 2, d_apoio_laboratorio: 6, d_laboratorio_leitura: 5, d_leitura_digitacao: 2, d_digitacao_envio: 4, d_coleta_leitura: 13, d_coleta_envio: 18, p90_coleta_envio: 23, p90_coleta_leitura: 20, ...o });
const op = (o = {}) => ({ ciclo: { id: 60, ano: 2026, numero: 12 }, ciclos: [], municipio: fluxo(), distritos: [{ id: 1, nome: "DS IV", v: fluxo({ d_coleta_envio: 23, examinadas: 80 }) }, { id: 2, nome: "DS VII", v: fluxo({ d_coleta_envio: 23 }) }, { id: 3, nome: "DS I", v: fluxo({ d_coleta_envio: 18, examinadas: 97 }) }], serie: [], sem_dados: [], ...o });
assert.equal(tituloOperacao(op()), "Apoio até o laboratório é o maior gargalo do ciclo 12 de 2026: mediana de 6 dias em um fluxo de 18 dias.");
assert.equal(subtituloOperacao(op()), "DS IV e DS VII foram os mais lentos, com 23 dias, contra 18 dias no mais rápido. DS IV teve a maior perda: 20,0% das palhetas.");
assert.match(tituloOperacao(op({ municipio: fluxo({ d_coleta_envio: null }) })), /fluxo de 13 dias/);
assert.match(tituloOperacao(op({ ciclo: { id: 1, ano: 2024, numero: 1 }, municipio: fluxo({ d_coleta_envio: null, d_coleta_leitura: null }) })), /não tem datas de fluxo/);
assert.equal(etapaMaisLenta(fluxo({ d_apoio_laboratorio: 5 })), null);
assert.ok(!/gargalo/.test(tituloOperacao(op({ municipio: fluxo({ d_apoio_laboratorio: 5 }) }))));
assert.match(pendenciasOperacao(op({ sem_dados: [{ id: 61, ano: 2026, numero: 13 }, { id: 68, ano: 2026, numero: 20 }] }))[0], /2 ciclos já passaram.*do ciclo 13 ao 20/);
assert.match(pendenciasOperacao(op({ municipio: fluxo({ envio: 0 }) }))[0], /falta de registro/);
const edl = (o = {}) => ({ raio: 200, pontos: 379, edls: 1430, sem_posicao: 12, baixa_confianca: 21, area_km2: 218, ovt: 2871, ovt_perto: 867, bairros: 94, bairros_sem_edl: 7, manutencao: { sem_registro: 379, em_dia: 0, atrasada: 0 }, categorias: [], distritos: [{ nome: "DS I", densidade: 15.79 }, { nome: "DS VII", densidade: 1.57 }], ciclo: { ano: 2026, numero: 12 }, prioridades: [{ nome: "A", pontos: 0, ovt: 18, ovt_perto: 2 }, { nome: "B", pontos: 2, ovt: 10, ovt_perto: 8 }], ...o });
assert.equal(tituloEdl(edl()), "Recife tem 1.430 EDLs em 379 pontos, mas a densidade vai de 15,8 por km² no DS I a 1,6 no DS VII.");
assert.equal(subtituloEdl(edl()), "30,2% das ovitrampas estão a até 200 m de um ponto de EDL. Entre os bairros prioritários, A tem a menor proximidade: 2 de 18 ovitrampas.");
assert.match(subtituloEdl(edl({ raio: 350 })), /a até 350 m/);
assert.match(avisosEdl(edl())[0], /Nenhuma visita de manutenção/);
assert.match(avisosEdl(edl())[1], /12 pontos não têm posição/);
console.log("narrativa ok");
