import { useEffect, useMemo, useState } from "preact/hooks";
import { pode } from "./acesso";
import { ARTIGOS, GRUPOS, artigoDaTela, type Artigo } from "./ajudaConteudo";
import { TERMOS, type Termo } from "./ajudaTermos";

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const textoArtigo = (a: Artigo) => semAcento([a.titulo, a.resumo, a.grupo, ...(a.passos ?? []), ...(a.notas ?? [])].join(" "));
const paraMim = (a: Artigo) => !a.caps || pode(...a.caps);
const lerAlvo = () => decodeURIComponent(location.hash.slice(1).split("/")[1] ?? "");

/** Manual por tarefa, com glossário. Mostra primeiro o que serve ao perfil atual. */
export default function Ajuda() {
  const [alvo, setAlvo] = useState(lerAlvo), [busca, setBusca] = useState(""), [todos, setTodos] = useState(() => { const a = artigoDaTela(lerAlvo()); return !!a && !paraMim(a); });
  const artigoAlvo = artigoDaTela(alvo);
  useEffect(() => {
    const f = () => { const x = lerAlvo(), a = artigoDaTela(x); setAlvo(x); setBusca(""); if (a && !paraMim(a)) setTodos(true); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  useEffect(() => {
    if (!artigoAlvo) return;
    const e = document.getElementById(`ajuda-${artigoAlvo.id}`) as HTMLDetailsElement | null;
    if (e) { e.open = true; e.scrollIntoView({ block: "start" }); e.querySelector("summary")?.focus({ preventScroll: true }); }
  }, [artigoAlvo?.id, todos]);
  const q = semAcento(busca.trim());
  const artigos = useMemo(() => ARTIGOS.filter((a) => (todos || paraMim(a)) && (!q || textoArtigo(a).includes(q))), [todos, q]);
  const termos = (Object.entries(TERMOS) as [string, Termo][]).filter(([, t]) => !q || semAcento(`${t.nome} ${t.texto}`).includes(q)).sort((a, b) => a[1].nome.localeCompare(b[1].nome, "pt-BR"));
  const voltar = alvo && artigoAlvo?.telas.includes(alvo) ? alvo : "";
  return <div class="pagina ajuda">
    <header class="vig-topo"><div><h1>Ajuda</h1><p class="vig-sub">Como usar o Aedes BI, por tarefa, e o significado de cada termo.</p></div>{voltar && <a class="botao" href={`#${voltar}`}>‹ Voltar para {artigoAlvo!.titulo.replace(/^.*: /, "")}</a>}</header>
    <section class="cartao ajuda-busca">
      <label>Buscar na ajuda<input type="search" placeholder="Ex.: rota, recuperada, IDO" value={busca} onInput={(e) => setBusca((e.target as HTMLInputElement).value)} /></label>
      <div class="janelas pequena" role="group" aria-label="Conteúdo exibido"><button type="button" class={!todos ? "ativo" : ""} aria-pressed={!todos} onClick={() => setTodos(false)}>Para o meu perfil</button><button type="button" class={todos ? "ativo" : ""} aria-pressed={todos} onClick={() => setTodos(true)}>Tudo</button></div>
      <p class="sr-only" role="status">{artigos.length} guias e {termos.length} termos encontrados</p>
    </section>
    {GRUPOS.map((g) => { const l = artigos.filter((a) => a.grupo === g); return l.length ? <section class="cartao ajuda-grupo" key={g}><h2>{g}</h2>{l.map((a) => <details id={`ajuda-${a.id}`} key={a.id} open={!!q && l.length <= 3}>
      <summary><b>{a.titulo}</b>{a.resumo !== g && a.resumo !== "App de campo" && <small>{a.resumo}</small>}</summary>
      {a.passos && <ol>{a.passos.map((p) => <li key={p}>{p}</li>)}</ol>}
      {a.notas && <ul class="ajuda-notas">{a.notas.map((n) => <li key={n}>{n}</li>)}</ul>}
      {a.telas[0] && <a class="ajuda-ir" href={`#${a.telas[0]}`}>Ir para a tela</a>}
    </details>)}</section> : null; })}
    {termos.length > 0 && <section class="cartao ajuda-grupo"><h2>Glossário</h2><dl class="ajuda-termos">{termos.map(([k, t]) => <div key={k}><dt>{t.nome}</dt><dd>{t.texto}</dd></div>)}</dl></section>}
    {!artigos.length && !termos.length && <p class="vazio" role="status">Nada encontrado para “{busca}”.</p>}
  </div>;
}
