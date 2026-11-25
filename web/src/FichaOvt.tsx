import { useEffect, useMemo, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";

type CicloOvt = { id: number; ano: number; ciclo: number; data_coleta: string | null; estado: string; ovos: number | null; examinada: boolean; positiva: boolean; recuperada: boolean; media_bairro: number | null };
type Ficha = { codigo: string; ativa: boolean; endereco: string | null; numero: string | null; quarteirao: string | null; bairro: string; distrito: string; ciclos: CicloOvt[] };

const ESTADO: Record<string, string> = {
  lida: "Contada", recuperada_com_contagem: "Recuperada, com contagem", recuperada_sem_contagem: "Recuperada, sem contagem",
  sem_acesso: "Sem acesso", extraviada: "Extraviada", sem_informacao: "Sem informação", sem_palheta: "Sem palheta",
};
const JANELA = 12;
const fx = (v: number | string | null) => (v === null ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 }));
const temContagem = (c: CicloOvt) => c.ovos !== null;
const nomeCiclo = (c: CicloOvt) => `${c.ciclo}/${String(c.ano).slice(2)}`;
const textoCiclo = (c: CicloOvt) => `Ciclo ${c.ciclo} de ${c.ano}: ${temContagem(c) ? `${num(c.ovos, 0)} ovos` : ESTADO[c.estado] ?? c.estado}${c.recuperada && temContagem(c) ? ", recuperada" : ""}${c.media_bairro !== null ? `. Média do bairro: ${fx(c.media_bairro)}` : ""}`;

let codigos: Promise<string[]> | null = null;
const carregarCodigos = () => (codigos ??= api<any>("/geo/ovitrampas.json").then((g) => g.features.map((f: any) => String(f.properties.id)).sort()).catch((e) => { codigos = null; throw e; }));

/** Busca uma OVT pelo código, sem precisar achá-la no mapa. */
export function BuscaOvt({ onEscolher }: { onEscolher: (codigo: string) => void }) {
  const [texto, setTexto] = useState(""), [lista, setLista] = useState<string[]>([]), [aviso, setAviso] = useState("");
  const carregar = () => { if (!lista.length) carregarCodigos().then(setLista).catch(() => setAviso("Não foi possível carregar os códigos.")); };
  const escolher = (v: string) => {
    const c = v.trim().toUpperCase();
    if (lista.includes(c)) { setAviso(""); setTexto(""); onEscolher(c); return true; }
    return false;
  };
  return <form class="ovt-busca" onSubmit={(e) => { e.preventDefault(); if (texto.trim() && !escolher(texto)) setAviso("OVT não encontrada."); }}>
    <label>Buscar OVT<input type="search" list="ovt-codigos" placeholder="Código, como MGR5012" autoComplete="off" maxLength={7} value={texto} onFocus={carregar}
      onInput={(e) => { const v = (e.target as HTMLInputElement).value.toUpperCase(); setTexto(v); setAviso(""); escolher(v); }} /></label>
    <datalist id="ovt-codigos">{texto.length >= 2 && lista.filter((c) => c.startsWith(texto)).slice(0, 30).map((c) => <option key={c} value={c} />)}</datalist>
    {aviso && <small role="status">{aviso}</small>}
  </form>;
}

/** Histórico completo de uma armadilha. Falta de leitura nunca aparece como zero. */
export default function FichaOvt({ codigo, cicloId, rotuloVoltar, onFechar }: { codigo: string; cicloId: number; rotuloVoltar: string; onFechar: () => void }) {
  const [f, setF] = useState<Ficha | null>(null), [erro, setErro] = useState(""), [dica, setDica] = useState<{ x: number; y: number; texto: string } | null>(null);
  useEffect(() => {
    let vivo = true; setF(null); setErro("");
    api<Ficha>(`/api/v1/ovitrampas/ponto/${encodeURIComponent(codigo)}`).then((x) => { if (vivo) setF(x); }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, [codigo]);
  const r = useMemo(() => {
    if (!f) return null;
    // A janela termina no ciclo em análise. O histórico completo fica na tabela recolhida.
    const pos = f.ciclos.findIndex((c) => c.id === cicloId), fim = pos >= 0 ? pos + 1 : f.ciclos.length, ultimos = f.ciclos.slice(Math.max(0, fim - JANELA), fim);
    const lidas = ultimos.filter((c) => c.examinada), soma = lidas.reduce((n, c) => n + Number(c.ovos ?? 0), 0), comparaveis = lidas.filter((c) => c.media_bairro !== null);
    const cont = (e: string) => ultimos.filter((c) => c.estado === e).length;
    return { ultimos, lidas: lidas.length, positivas: lidas.filter((c) => c.positiva).length, media: lidas.length ? soma / lidas.length : null, ultima: [...lidas].pop() ?? null,
      comparaveis: comparaveis.length, acima: comparaveis.filter((c) => Number(c.ovos) > Number(c.media_bairro)).length,
      maximo: Math.max(1, ...ultimos.map((c) => Math.max(Number(c.ovos ?? 0), Number(c.media_bairro ?? 0)))) * 1.18,
      recuperadas: cont("recuperada_com_contagem") + cont("recuperada_sem_contagem"), semAcesso: cont("sem_acesso"), extraviadas: cont("extraviada") };
  }, [f, cicloId]);
  const cab = <header><button type="button" class="ficha-voltar" onClick={onFechar}><span aria-hidden="true">‹</span> Voltar para {rotuloVoltar}</button></header>;
  if (erro) return <section class="cartao ficha-ovt">{cab}<p class="alerta" role="alert">{erro}</p></section>;
  if (!f || !r) return <section class="cartao ficha-ovt">{cab}<p class="vazio" role="status">Carregando {codigo}…</p></section>;
  const endereco = [f.endereco, f.numero].filter(Boolean).join(", ");
  const descricao = r.ultimos.map(textoCiclo).join(". ");
  const mover = (e: PointerEvent) => { const c = (e.target as HTMLElement).closest?.("[data-dica]") as HTMLElement | null; setDica(c ? { x: e.clientX, y: e.clientY, texto: c.dataset.dica! } : null); };
  return <section class="cartao ficha-ovt" aria-label={`Histórico da ovitrampa ${f.codigo}`}>
    {cab}
    <div class="ficha-titulo"><h2>{f.codigo}</h2><span>{f.bairro} · {f.distrito}</span></div>
    {(endereco || f.quarteirao) && <small>{endereco}{endereco && f.quarteirao ? " · " : ""}{f.quarteirao ? `QT ${f.quarteirao}` : ""}</small>}
    {!f.ativa && <p class="aviso-cobertura">Esta OVT está inativa no cadastro.</p>}
    <dl class="ficha-resumo">
      <div><dt>Média por contagem</dt><dd>{r.media === null ? "—" : `${fx(r.media)} ovos`}</dd></div>
      <div><dt>Positiva</dt><dd>{r.positivas} de {r.lidas} contagens</dd></div>
      <div><dt>Última contagem</dt><dd>{r.ultima ? `${num(r.ultima.ovos, 0)} ovos (${nomeCiclo(r.ultima)})` : "—"}</dd></div>
      <div><dt>Acima do bairro</dt><dd>{r.comparaveis ? `${r.acima} de ${r.comparaveis} ciclos` : "—"}</dd></div>
    </dl>
    <h3>Ovos nos últimos {r.ultimos.length} ciclos</h3>
    <div class="ficha-barras" role="img" aria-label={`Ovos de ${f.codigo} por ciclo. ${descricao}`} onPointerMove={mover} onPointerLeave={() => setDica(null)}>
      {r.ultimos.map((c, i) => <div key={c.id} class={`${c.id === cicloId ? "atual " : ""}${r.ultimos[i - 1] && r.ultimos[i - 1].ano !== c.ano ? "novo-ano" : ""}`} data-dica={textoCiclo(c)}>
        {temContagem(c) ? <u class={c.recuperada ? "rec" : Number(c.ovos) === 0 ? "zero" : ""} style={{ height: Number(c.ovos) === 0 ? undefined : `${Math.max(2, (Number(c.ovos) * 100) / r.maximo)}%` }} /> : <b />}
        {temContagem(c) && <small style={{ bottom: `calc(${(Number(c.ovos) * 100) / r.maximo}% + 2px)` }}>{num(c.ovos, 0)}</small>}
        {c.media_bairro !== null && <em style={{ bottom: `${(Number(c.media_bairro) * 100) / r.maximo}%` }} />}
      </div>)}
    </div>
    <div class="ficha-numeros" aria-hidden="true">{r.ultimos.map((c) => <span key={c.id}>{c.ciclo}</span>)}</div>
    <div class="ficha-anos" aria-hidden="true">{[...new Set(r.ultimos.map((c) => c.ano))].map((a) => <span key={a} style={{ flexGrow: r.ultimos.filter((c) => c.ano === a).length }}>{a}</span>)}</div>
    <ul class="ficha-legenda"><li><i class="lida" />Contada</li><li><i class="rec" />Recuperada</li><li><i class="sem" />Sem contagem</li><li><i class="media" />Média do bairro</li></ul>
    {(r.recuperadas + r.semAcesso + r.extraviadas > 0) && <small>{[r.recuperadas ? `${r.recuperadas} ${r.recuperadas === 1 ? "recuperada" : "recuperadas"}` : "", r.semAcesso ? `${r.semAcesso} sem acesso` : "", r.extraviadas ? `${r.extraviadas} ${r.extraviadas === 1 ? "extraviada" : "extraviadas"}` : ""].filter(Boolean).join(" · ")}. Recuperadas ficam fora da média.</small>}
    <details class="tabela-alt"><summary>Ver todos os {f.ciclos.length} ciclos</summary><div class="rolavel" tabIndex={0} role="region" aria-label={`Ciclos de ${f.codigo}`}><table><caption class="sr-only">Histórico de {f.codigo} por ciclo</caption>
      <thead><tr><th scope="col">Ciclo</th><th scope="col">Coleta</th><th scope="col">Situação</th><th scope="col" class="n">Ovos</th><th scope="col" class="n">Bairro</th></tr></thead>
      <tbody>{[...f.ciclos].reverse().map((c) => <tr key={c.id} class={c.id === cicloId ? "selecionado" : ""}><td>{nomeCiclo(c)}</td><td>{c.data_coleta ? dataBR(c.data_coleta) : "—"}</td><td>{ESTADO[c.estado] ?? c.estado}</td><td class="n">{temContagem(c) ? num(c.ovos, 0) : "—"}</td><td class="n">{fx(c.media_bairro)}</td></tr>)}</tbody>
    </table></div></details>
    {dica && <div class="dica-calor" role="status" style={{ left: `${Math.max(8, Math.min(dica.x + 12, innerWidth - 300))}px`, top: `${dica.y + 14}px` }}>{dica.texto}</div>}
  </section>;
}
