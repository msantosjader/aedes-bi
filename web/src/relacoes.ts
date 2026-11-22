// Associação entre contexto e ovos. Tudo aqui descreve, e nada aqui prova causa.
export type Ponto = { numero: number; x: number | null; y: number | null };
export type Associacao = { r: number; inf: number; sup: number; n: number } | null;

const media = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

function postos(v: number[]) {
  const o = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]), p = new Array<number>(v.length);
  for (let i = 0; i < o.length;) {
    let j = i;
    while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++;
    for (let k = i; k <= j; k++) p[o[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return p;
}

function pearson(a: number[], b: number[]) {
  const ma = media(a), mb = media(b);
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? n / Math.sqrt(da * db) : null;
}

/** Spearman com intervalo de 95% pela transformação de Fisher. */
export function spearman(x: number[], y: number[]): Associacao {
  if (x.length < 12 || x.length !== y.length) return null;
  const r = pearson(postos(x), postos(y));
  if (r === null) return null;
  const c = Math.min(Math.max(r, -0.999999), 0.999999), z = Math.atanh(c), e = 1.96 * Math.sqrt(1.06 / (x.length - 3));
  return { r, inf: Math.tanh(z - e), sup: Math.tanh(z + e), n: x.length };
}

/** Tira a sazonalidade: compara cada ciclo com a média do mesmo número de ciclo nos outros anos. */
export function semSazonalidade(p: Ponto[]) {
  const validos = p.filter((v): v is { numero: number; x: number; y: number } => v.x !== null && v.y !== null);
  const grupos = new Map<number, typeof validos>();
  for (const v of validos) grupos.set(v.numero, [...(grupos.get(v.numero) ?? []), v]);
  const saida: { x: number; y: number }[] = [];
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    const mx = media(g.map((v) => v.x)), my = media(g.map((v) => v.y));
    for (const v of g) saida.push({ x: v.x - mx, y: v.y - my });
  }
  return saida;
}

export const temSinal = (a: Associacao) => !!a && (a.inf > 0 || a.sup < 0);
export const forca = (r: number) => (Math.abs(r) < 0.2 ? "muito fraca" : Math.abs(r) < 0.4 ? "fraca" : Math.abs(r) < 0.6 ? "moderada" : "forte");

export function tituloRelacao(territorio: string, indicador: string, contexto: string, janelas: { nome: string; a: Associacao }[]) {
  const validas = janelas.filter((j) => j.a);
  if (!validas.length) return `${territorio} ainda não tem ciclos suficientes para comparar ${contexto} e ${indicador}.`;
  const sinais = validas.filter((j) => temSinal(j.a)).sort((x, y) => Math.abs(y.a!.r) - Math.abs(x.a!.r));
  if (!sinais.length) return `Em ${territorio}, nenhuma janela de ${contexto} mostrou associação clara com o ${indicador}.`;
  const m = sinais[0], r = m.a!.r;
  return `Em ${territorio}, ${contexto} ${m.nome.toLowerCase()} tem a associação mais clara com o ${indicador}: ${forca(r)} e ${r > 0 ? "positiva" : "negativa"} (r = ${r.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`;
}

export type CicloContexto = { ciclo: number; ano: number; id: number; valor: number | null };
export type SinalContexto = { janela: string; r: number; valor: number; normal: number; diferenca: number; texto: string };

/** Compara o ciclo com o mesmo número de ciclo nos outros anos. Descreve o histórico e não prevê. */
export function sinalContexto(tema: "chuva" | "temperatura", janela: string, r: number, serie: CicloContexto[], cicloId: number): SinalContexto | null {
  const atual = serie.find((c) => c.id === cicloId);
  if (!atual || atual.valor === null) return null;
  const outros = serie.filter((c) => c.ciclo === atual.ciclo && c.ano !== atual.ano && c.valor !== null).map((c) => c.valor as number);
  if (!outros.length) return null;
  const normal = media(outros), diferenca = tema === "chuva" ? (normal ? ((atual.valor - normal) * 100) / normal : 0) : atual.valor - normal;
  const perto = tema === "chuva" ? Math.abs(diferenca) < 15 : Math.abs(diferenca) < 0.3;
  const f = (v: number, c: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
  const nome = tema === "chuva" ? "Chuva" : "Temperatura", v = tema === "chuva" ? `${f(atual.valor, 0)} mm` : `${f(atual.valor, 1)} °C`, n = tema === "chuva" ? `${f(normal, 0)} mm` : `${f(normal, 1)} °C`;
  const desvio = tema === "chuva" ? `${f(Math.abs(diferenca), 0)}%` : `${f(Math.abs(diferenca), 1)} °C`;
  const posicao = perto ? `perto do esperado (${n})` : `${desvio} ${diferenca > 0 ? "acima" : "abaixo"} do esperado (${n})`;
  const leitura = perto ? "Sem sinal de contexto neste ciclo." : (diferenca > 0) === (r > 0) ? "Em ciclos anteriores, essa condição acompanhou IDO mais alto." : "Em ciclos anteriores, essa condição acompanhou IDO mais baixo.";
  return { janela, r, valor: atual.valor, normal, diferenca, texto: `${nome} ${janela}: ${v}, ${posicao}. ${leitura}` };
}
