// Monta a mensagem da Visão Geral: conclusão, ressalvas e ação. Descreve os dados e não afirma causa.
export type Prioridade = { id: number; nome: string; distrito: string; distrito_id: number; situacao: "sustentada" | "atencao"; ido: number; media_6: number; acima_media_pct: number; variacao_pct: number | null; examinadas: number };
export type ResumoVigilancia = {
  ciclo: { id: number; ano: number; numero: number; instalacao: string; coleta: string; versao: number };
  ciclos: { id: number; ano: number; numero: number }[];
  ultimo_ciclo: number;
  dificuldades: { nome: string; distrito: string; sem_acesso: number; extraviadas: number; palhetas: number }[];
  municipio: { ido: number | null; ido_anterior: number | null; ido_ano_anterior: number | null; variacao_pct: number | null; variacao_ano_pct: number | null; ipo: number | null; idv: number | null; cobertura: number; palhetas: number; examinadas: number; positivas: number; ovos: number; recuperadas: number; recuperadas_com_contagem: number; sem_acesso: number; extraviadas: number; sem_informacao: number };
  cobertura_anterior: number | null;
  serie: { id: number; ano: number; ciclo: number; ido: number | null; examinadas: number }[];
  contagem: { bairros: number; sustentada: number; atencao: number; amostra_baixa: number; sem_armadilha: number };
  prioridades: Prioridade[];
  distritos: { id: number; nome: string; situacao: string; ido: number | null; variacao_pct: number | null; acima_media_pct: number | null; cobertura: number; examinadas: number }[];
  contexto: { chuva_mm: number | null; tmed_c: number | null; horas_agua_dia: number | null; janela_dias: number | null; com_abastecimento: number } | null;
};

const LIMITE = 15;
const n1 = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const inteiro = (v: number) => v.toLocaleString("pt-BR");
const dataBR = (s: string) => s.slice(0, 10).split("-").reverse().join("/");
const lista = (x: string[]) => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} e ${x[x.length - 1]}`);
const bairros = (n: number) => `${inteiro(n)} ${n === 1 ? "bairro" : "bairros"}`;

/** Os primeiros ciclos não têm os 6 anteriores, e isso não significa que estejam sem alta. */
const semHistorico = (r: ResumoVigilancia) => r.contagem.bairros > 0 && r.contagem.amostra_baixa === r.contagem.bairros;

export function titulo(r: ResumoVigilancia) {
  const { ano, numero } = r.ciclo, p = r.municipio.variacao_pct, s = r.contagem.sustentada;
  const quando = `no ciclo ${numero} de ${ano}`;
  if (r.municipio.ido === null) return `O ciclo ${numero} de ${ano} não tem palhetas examinadas.`;
  const parte = p === null ? `O IDO foi de ${n1(r.municipio.ido)} ${quando}`
    : p >= LIMITE ? `O IDO subiu ${n1(p)}% ${quando}`
    : p <= -LIMITE ? `O IDO caiu ${n1(-p)}% ${quando}`
    : `O IDO ficou próximo do ciclo anterior ${quando}`;
  if (semHistorico(r)) return `${parte}, ainda sem histórico para classificar os bairros.`;
  if (!s) return `${parte}, sem bairro acima da própria média há 2 ciclos.`;
  const verbo = s === 1 ? "está" : "estão";
  return `${parte}, ${p !== null && p <= -LIMITE ? "mas" : "e"} ${bairros(s)} ${verbo} acima da própria média há 2 ciclos.`;
}

export function subtitulo(r: ResumoVigilancia) {
  const sust = r.prioridades.filter((x) => x.situacao === "sustentada"), at = r.contagem.atencao;
  if (semHistorico(r)) return "A comparação por bairro começa quando há 6 ciclos anteriores.";
  if (sust.length) {
    const nomes = sust.length > 4 ? `${lista(sust.slice(0, 3).map((x) => x.nome))} e outros ${sust.length - 3}` : lista(sust.map((x) => x.nome));
    return `${nomes} ${sust.length === 1 ? "é a prioridade" : "são a prioridade"} de inspeção neste ciclo.${at ? ` Outros ${bairros(at)} subiram neste ciclo e pedem acompanhamento.` : ""}`;
  }
  return at ? `${bairros(at)} ${at === 1 ? "ficou" : "ficaram"} acima do próprio padrão neste ciclo e ${at === 1 ? "pede" : "pedem"} acompanhamento.` : "Nenhum bairro ficou acima do próprio padrão neste ciclo.";
}

export function ressalvas(r: ResumoVigilancia, hoje: string) {
  const m = r.municipio, saida: string[] = [];
  const fora = m.palhetas - m.examinadas;
  if (fora) {
    const partes = [[m.recuperadas, "recuperadas"], [m.sem_acesso, "sem acesso"], [m.extraviadas, "extraviadas"], [m.sem_informacao, "sem informação"]]
      .filter(([v]) => Number(v) > 0).map(([v, t]) => `${inteiro(Number(v))} ${t}`);
    saida.push(`${inteiro(fora)} de ${inteiro(m.palhetas)} palhetas ficaram fora do cálculo: ${lista(partes)}.`);
  }
  if (r.cobertura_anterior !== null && Number(r.cobertura_anterior) - Number(m.cobertura) >= 3) saida.push(`A cobertura caiu de ${n1(Number(r.cobertura_anterior))}% para ${n1(Number(m.cobertura))}%. Parte da queda do IDO pode refletir quais armadilhas foram contadas.`);
  if (r.contagem.amostra_baixa) saida.push(`${bairros(r.contagem.amostra_baixa)} ${r.contagem.amostra_baixa === 1 ? "não foi classificado" : "não foram classificados"}, por ter menos de 10 palhetas ou histórico curto.`);
  if (r.contagem.sem_armadilha) saida.push(`${bairros(r.contagem.sem_armadilha)} não ${r.contagem.sem_armadilha === 1 ? "tem" : "têm"} ovitrampa. Ausência de dado não significa ausência de mosquito.`);
  const dias = Math.round((Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${r.ciclo.coleta.slice(0, 10)}T00:00:00Z`)) / 86400000);
  if (r.ciclo.id === r.ultimo_ciclo && dias > 45) saida.push(`Este é o último ciclo com contagens. A coleta prevista foi em ${dataBR(r.ciclo.coleta)}, há ${inteiro(dias)} dias.`);
  return saida;
}

/** Conclusão do mapa de calor: quem ficou mais vezes nas duas classes mais críticas. */
export function tituloCalor(ind: "ido" | "idv" | "ipo" | "cobertura", nomeInd: string, quebras: readonly number[], linhas: { nome: string; valores: (number | null)[]; n: (number | null)[] }[]) {
  // No IPO saturado, a exceção é ficar abaixo de 90%. Na cobertura, o problema é ficar baixa.
  const pior = ind === "cobertura" || ind === "ipo";
  const limite = ind === "cobertura" ? quebras[1] : quebras[2];
  const medida = ind === "ipo" ? "de IPO" : "de cobertura";
  const s = ind === "ipo" || ind === "cobertura" ? "%" : "";
  const conta = linhas.map((l) => ({ nome: l.nome, total: l.valores.filter((v, i) => v !== null && Number(l.n[i] ?? 0) >= 3).length,
    c: l.valores.filter((v, i) => v !== null && Number(l.n[i] ?? 0) >= 3 && (pior ? Number(v) < limite : Number(v) >= limite)).length }));
  const lider = conta.filter((x) => x.total > 0).sort((a, b) => b.c - a.c || a.nome.localeCompare(b.nome))[0];
  if (!lider || !lider.c) return `Nenhum bairro ${pior ? `ficou abaixo de ${inteiro(limite)}%` : `chegou a ${nomeInd} de ${inteiro(limite)}${s}`} no período.`;
  const empate = conta.filter((x) => x.total > 0 && x.c === lider.c);
  if (empate.length > 1) {
    const quem = empate.length > 3 ? `${empate.length} bairros` : lista(empate.map((x) => x.nome));
    return `${quem} empatam com ${lider.c} ${lider.c === 1 ? "ciclo" : "ciclos"} ${pior ? `abaixo de ${inteiro(limite)}% ${medida}` : `com ${nomeInd} de ${inteiro(limite)}${s} ou mais`}.`;
  }
  return `${lider.nome} ${pior ? `ficou abaixo de ${inteiro(limite)}% ${medida}` : `teve ${nomeInd} de ${inteiro(limite)}${s} ou mais`} em ${lider.c} de ${lider.total} ciclos.`;
}

/** Bairro sem leitura não entra na média do distrito, então o recorte precisa ficar visível. */
export function avisoCoberturaDistrito(nome: string, comLeitura: number, total: number) {
  if (!total || comLeitura >= total) return null;
  return comLeitura ? `Só ${inteiro(comLeitura)} dos ${inteiro(total)} bairros do ${nome} têm contagem neste ciclo. O valor do distrito representa apenas esses bairros.` : `Nenhum dos ${inteiro(total)} bairros do ${nome} tem contagem neste ciclo.`;
}

export type UnidadeOvt = { id: string; nome: string; valor: number | null; n: number };

/** Conclusão do ranking. Só unidades com 10 ou mais palhetas podem ser destacadas. */
export function tituloRanking(ind: "ido" | "idv" | "ipo" | "cobertura", nomeInd: string, ciclo: string, unidades: UnidadeOvt[], recife: number | null, tipo: string) {
  const s = ind === "ipo" || ind === "cobertura" ? "%" : "";
  const validas = unidades.filter((u) => u.valor !== null && u.n >= 10);
  if (!validas.length) return `Nenhum ${tipo} tem amostra suficiente para comparar o ${nomeInd} no ${ciclo}.`;
  if (ind === "ipo") {
    const cheias = validas.filter((u) => Number(u.valor) >= 100).length;
    if (cheias > validas.length / 2) return `${inteiro(cheias)} de ${inteiro(validas.length)} unidades têm IPO de 100% no ${ciclo}, por isso ele distingue pouco os territórios.`;
  }
  const menor = ind === "cobertura";
  const lider = [...validas].sort((a, b) => (menor ? Number(a.valor) - Number(b.valor) : Number(b.valor) - Number(a.valor)))[0];
  const comparacao = recife === null ? "" : `, contra ${n1(recife)}${s} em Recife`;
  return `${lider.nome} tem ${menor ? "a menor cobertura" : `o maior ${nomeInd}`} do ${ciclo}: ${n1(Number(lider.valor))}${s}${comparacao}.`;
}

export type FluxoOvt = { palhetas: number; examinadas: number; lidas: number; coletas: number; apoio: number; laboratorio: number; leitura: number; digitacao: number; envio: number; sem_acesso: number; extraviadas: number; recuperadas: number; sem_informacao: number; fora_de_ordem: number; d_coleta_apoio: number | null; d_apoio_laboratorio: number | null; d_laboratorio_leitura: number | null; d_leitura_digitacao: number | null; d_digitacao_envio: number | null; d_coleta_leitura: number | null; d_coleta_envio: number | null; p90_coleta_envio: number | null; p90_coleta_leitura: number | null };
export type ResumoOperacao = {
  ciclo: { id: number; ano: number; numero: number; instalacao: string; coleta: string; versao: number };
  ciclos: { id: number; ano: number; numero: number }[];
  municipio: FluxoOvt;
  distritos: { id: number; nome: string; v: FluxoOvt }[];
  serie: { ciclo_id: number; ano: number; ciclo: number; d_coleta_leitura: number | null; d_coleta_envio: number | null; n: number }[];
  sem_dados: { id: number; ano: number; numero: number; coleta: string }[];
};
export const ETAPAS = [
  ["d_coleta_apoio", "Coleta até o apoio"], ["d_apoio_laboratorio", "Apoio até o laboratório"], ["d_laboratorio_leitura", "Laboratório até a contagem"],
  ["d_leitura_digitacao", "Contagem até a digitação"], ["d_digitacao_envio", "Digitação até o envio ao distrito"],
] as const;

const dias = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${v === 1 ? "dia" : "dias"}`;

export function etapaMaisLenta(m: FluxoOvt) {
  const validas = ETAPAS.map(([k, nome]) => ({ k, nome, v: m[k] })).filter((x): x is { k: typeof ETAPAS[number][0]; nome: typeof ETAPAS[number][1]; v: number } => x.v !== null);
  if (!validas.length) return null;
  const maior = Math.max(...validas.map((x) => x.v));
  const lideres = validas.filter((x) => x.v === maior);
  return lideres.length === 1 ? lideres[0] : null;
}

export function tituloOperacao(r: ResumoOperacao) {
  const m = r.municipio, c = `ciclo ${r.ciclo.numero} de ${r.ciclo.ano}`;
  if (m.d_coleta_leitura === null && m.d_coleta_envio === null) return `O ${c} não tem datas de fluxo. Elas só são registradas a partir de 2026.`;
  const fluxoTotal = (m.d_coleta_envio ?? m.d_coleta_leitura) as number;
  const e = etapaMaisLenta(m);
  if (e) return `${e.nome} é o maior gargalo do ${c}: mediana de ${dias(e.v)} em um fluxo de ${dias(fluxoTotal)}.`;
  return `O ${c} levou ${dias(fluxoTotal)} da coleta ${m.d_coleta_envio !== null ? "ao envio ao distrito" : "à contagem"}, em mediana.`;
}

export function subtituloOperacao(r: ResumoOperacao) {
  const campo = r.municipio.d_coleta_envio !== null ? "d_coleta_envio" : "d_coleta_leitura";
  const com = r.distritos.filter((d) => d.v[campo] !== null);
  const perdaDe = (v: FluxoOvt) => (v.palhetas ? ((v.palhetas - v.examinadas) * 100) / v.palhetas : 0);
  const partes: string[] = [];
  if (com.length > 1) {
    const maior = Math.max(...com.map((d) => Number(d.v[campo]))), menor = Math.min(...com.map((d) => Number(d.v[campo])));
    if (maior > menor) partes.push(`${lista(com.filter((d) => Number(d.v[campo]) === maior).map((d) => d.nome))} ${com.filter((d) => Number(d.v[campo]) === maior).length > 1 ? "foram os mais lentos" : "foi o mais lento"}, com ${dias(maior)}, contra ${dias(menor)} no mais rápido.`);
  }
  if (r.distritos.length) {
    const pior = [...r.distritos].sort((a, b) => perdaDe(b.v) - perdaDe(a.v))[0];
    partes.push(`${pior.nome} teve a maior perda: ${n1(perdaDe(pior.v))}% das palhetas.`);
  }
  return partes.join(" ");
}

export function pendenciasOperacao(r: ResumoOperacao) {
  const m = r.municipio, saida: string[] = [];
  if (r.sem_dados.length) {
    const a = r.sem_dados[0], b = r.sem_dados[r.sem_dados.length - 1];
    saida.push(r.sem_dados.length === 1 ? `O ciclo ${a.numero} de ${a.ano} já passou da coleta prevista e não tem contagens no sistema.` : `${r.sem_dados.length} ciclos já passaram da coleta prevista e não têm contagens no sistema: do ciclo ${a.numero} ao ${b.numero} de ${b.ano}.`);
  }
  if (m.envio === 0 && m.leitura > 0) saida.push("Este ciclo não tem data de envio ao distrito. Isso indica falta de registro, e não que o envio não ocorreu.");
  if (m.fora_de_ordem) saida.push(`${inteiro(m.fora_de_ordem)} palhetas têm datas fora de ordem e ficam fora do intervalo afetado.`);
  return saida;
}

const somarDias = (s: string, n: number) => new Date(Date.parse(`${s.slice(0, 10)}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Três janelas fixas, contadas da instalação. Elas são definidas antes de olhar o resultado. */
export function janelasDoCiclo(instalacao: string, coleta: string) {
  const i = instalacao.slice(0, 10), c = coleta.slice(0, 10);
  const dias = Math.round((Date.parse(`${c}T00:00:00Z`) - Date.parse(`${i}T00:00:00Z`)) / 86400000) + 1;
  return [
    { chave: "anterior", nome: "15 a 28 dias antes", de: somarDias(i, -28), ate: somarDias(i, -15), dias: 14 },
    { chave: "recente", nome: "14 dias antes", de: somarDias(i, -14), ate: somarDias(i, -1), dias: 14 },
    { chave: "exposicao", nome: "Exposição", de: i, ate: c, dias },
  ];
}

export function tituloJanelas(nome: string, recente: number | null, exposicao: number | null) {
  if (recente === null || exposicao === null) return `${nome} não tem chuva completa nas janelas deste ciclo.`;
  return `${nome} teve ${inteiro(Math.round(recente))} mm de chuva nos 14 dias antes da instalação e ${inteiro(Math.round(exposicao))} mm durante a exposição.`;
}

/** Diferença entre perto e longe é descritiva. As EDLs podem estar onde já havia mais ovos. */
export function tituloProximidade(ciclo: number, ano: number, raio: number, perto: number | null, longe: number | null) {
  if (perto === null || longe === null) return `O ciclo ${ciclo} de ${ano} não tem ovitrampas nos dois grupos para comparar.`;
  const r = `${inteiro(raio)} m`;
  if (Math.round(perto) === Math.round(longe)) return `No ciclo ${ciclo} de ${ano}, a mediana foi igual perto e longe das EDLs: ${inteiro(Math.round(perto))} ovos, com raio de ${r}.`;
  return `No ciclo ${ciclo} de ${ano}, a mediana foi de ${inteiro(Math.round(perto))} ovos até ${r} de uma EDL e ${inteiro(Math.round(longe))} além disso.`;
}

export type LeituraCiclo = { ano: number; ciclo: number; ciclo_id: number; palhetas: number; examinadas: number; recuperadas: number; sem_acesso: number; extraviadas: number; sem_informacao: number };

/** Palheta fora do cálculo é perda de amostra, e não queda de infestação. */
export function tituloLeituras(s: LeituraCiclo[]) {
  if (!s.length) return "Sem palhetas para comparar.";
  const pct = (x: LeituraCiclo) => ((x.palhetas - x.examinadas) * 100) / x.palhetas;
  const pior = s.reduce((a, b) => (pct(b) > pct(a) ? b : a));
  return `O ciclo ${pior.ciclo} de ${pior.ano} teve a maior perda de amostra: ${n1(pct(pior))}% das palhetas ficaram fora do cálculo.`;
}

export type ResumoEdl = {
  raio: number; pontos: number; edls: number; sem_posicao: number; baixa_confianca: number; area_km2: number; ovt: number; ovt_perto: number; bairros: number; bairros_sem_edl: number;
  manutencao: { prazo_dias: number | null; sem_registro: number; com_registro: number; em_dia: number | null; atrasada: number | null };
  categorias: { categoria: string; pontos: number; edls: number }[];
  distritos: { id: number; nome: string; area_km2: number; pontos: number; edls: number; sem_posicao: number; densidade: number; ovt: number; ovt_perto: number }[];
  ciclo: { ano: number; numero: number };
  prioridades: { id: number; nome: string; distrito: string; situacao: "sustentada" | "atencao"; ido: number; acima_media_pct: number; pontos: number; edls: number; ovt: number; ovt_perto: number }[];
};

export function tituloEdl(r: ResumoEdl) {
  const d = [...r.distritos].sort((a, b) => Number(b.densidade) - Number(a.densidade));
  const base = `Recife tem ${inteiro(r.edls)} EDLs em ${inteiro(r.pontos)} pontos`;
  if (d.length < 2) return `${base}.`;
  const a = d[0], z = d[d.length - 1];
  return `${base}, mas a densidade vai de ${n1(Number(a.densidade))} por km² no ${a.nome} a ${n1(Number(z.densidade))} no ${z.nome}.`;
}

export function subtituloEdl(r: ResumoEdl) {
  const perto = r.ovt ? (r.ovt_perto * 100) / r.ovt : 0;
  const a = `${n1(perto)}% das ovitrampas estão a até ${inteiro(r.raio)} m de um ponto de EDL.`;
  const pri = r.prioridades.filter((p) => Number(p.ovt) > 0);
  if (!pri.length) return a;
  const pior = [...pri].sort((x, y) => Number(x.ovt_perto) / Number(x.ovt) - Number(y.ovt_perto) / Number(y.ovt))[0];
  return `${a} Entre os bairros prioritários, ${pior.nome} tem a menor proximidade: ${inteiro(Number(pior.ovt_perto))} de ${inteiro(Number(pior.ovt))} ovitrampas.`;
}

export function avisosEdl(r: ResumoEdl) {
  const saida: string[] = [];
  if (r.manutencao.sem_registro === r.pontos) saida.push("Nenhuma visita de manutenção foi registrada nos dados oficiais. O painel ainda não pode dizer quando cada local foi visitado.");
  if (r.sem_posicao) saida.push(`${inteiro(r.sem_posicao)} pontos não têm posição e ficam fora do mapa e da distância às ovitrampas. Corrija no Cadastro.`);
  return saida;
}
