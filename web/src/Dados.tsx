import { useEffect, useState } from "preact/hooks";
import { api, enviar, num } from "./api";
import { AjudaLink } from "./Dica";

const exibir = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

export default function Dados() {
  const [tabelas, setTabelas] = useState<any[]>([]);
  const [tab, setTab] = useState<any>(null);
  const [res, setRes] = useState<any>(null);
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [ordem, setOrdem] = useState<{ c: string; d: "asc" | "desc" } | null>(null);
  const [form, setForm] = useState<{ modo: "criar" | "editar"; linha: any; valores: Record<string, string | null> } | null>(null);
  const [erro, setErro] = useState("");
  const [recarga, setRecarga] = useState(0);

  useEffect(() => { api<any[]>("/api/v1/dados/tabelas").then((l) => { setTabelas(l); setTab(l.find((t) => t.tabela === "estacao") ?? l[0]); }).catch((e) => setErro(e.message)); }, []);
  useEffect(() => { const t = setTimeout(() => { setTermo(busca); setPagina(1); }, 300); return () => clearTimeout(t); }, [busca]);
  useEffect(() => {
    if (!tab) return;
    let vivo = true;
    const q = new URLSearchParams({ pagina: String(pagina), tamanho: "50" });
    if (termo) q.set("busca", termo);
    if (ordem) { q.set("ordem", ordem.c); q.set("dir", ordem.d); }
    api(`/api/v1/dados/${tab.schema}/${tab.tabela}?${q}`).then((r) => { if (vivo) { setRes(r); setErro(""); } }).catch((e) => vivo && setErro(e.message));
    return () => { vivo = false; };
  }, [tab, pagina, termo, ordem, recarga]);

  const pode = (a: string) => (res?.permissoes ?? "").split(",").includes(a);
  const colunas: any[] = res?.colunas ?? [];
  const pkDe = (l: any) => Object.fromEntries(colunas.filter((c) => c.pk).map((c) => [c.nome, l[c.nome]]));
  const url = () => `/api/v1/dados/${tab.schema}/${tab.tabela}`;
  const abrir = (modo: "criar" | "editar", linha: any = {}) =>
    setForm({ modo, linha, valores: Object.fromEntries(colunas.filter((c) => c.editavel).map((c) => [c.nome, linha[c.nome] === null || linha[c.nome] === undefined ? (modo === "editar" ? null : "") : exibir(linha[c.nome])])) });

  async function salvar(e: Event) {
    e.preventDefault(); setErro("");
    if (!form) return;
    try {
      if (form.modo === "criar") {
        const valores = Object.fromEntries(Object.entries(form.valores).filter(([, v]) => v !== "" && v !== null));
        await enviar(url(), "POST", { valores });
      } else {
        const valores = Object.fromEntries(colunas.filter((c) => c.editavel && !c.pk && (form.valores[c.nome] ?? null) !== (form.linha[c.nome] == null ? null : exibir(form.linha[c.nome])))
          .map((c) => [c.nome, form.valores[c.nome] === "" && c.nulo ? null : form.valores[c.nome]]));
        if (Object.keys(valores).length) await enviar(url(), "PATCH", { pk: pkDe(form.linha), valores });
      }
      setForm(null); setRecarga((n) => n + 1);
    } catch (x: any) { setErro(x.message); }
  }
  async function excluir(l: any) {
    const chave = Object.values(pkDe(l)).join(" / ");
    if (!confirm(`Excluir o registro "${chave}" de ${tab.schema}.${tab.tabela}? Esta ação não pode ser desfeita.`)) return;
    try { await enviar(url(), "DELETE", { pk: pkDe(l) }); setRecarga((n) => n + 1); } catch (x: any) { setErro(x.message); }
  }

  const grupos = ["ref", "silver", "gold", "ops"].map((s) => [s, tabelas.filter((t) => t.schema === s)] as const);
  const totalPag = res?.total != null ? Math.max(1, Math.ceil(res.total / res.tamanho)) : null;
  const acoes = pode("editar") || pode("excluir");

  return (
    <div class="pagina com-lista">
      <aside class="cartao lista-lateral">
        <label class="so-celular">Tabela
          <select value={tab ? `${tab.schema}.${tab.tabela}` : ""} onChange={(e) => { setTab(tabelas.find((t) => `${t.schema}.${t.tabela}` === (e.target as HTMLSelectElement).value)); setPagina(1); setOrdem(null); }}>
            {tabelas.map((t) => <option key={t.schema + t.tabela}>{t.schema}.{t.tabela}</option>)}
          </select>
        </label>
        <div class="so-desktop">{grupos.map(([s, l]) => <div key={s}><h3>{s}</h3>{l.map((t) => (
          <button key={t.tabela} class={t === tab ? "ativo" : ""} onClick={() => { setTab(t); setPagina(1); setOrdem(null); setBusca(""); }}>
            <span>{t.tabela}{t.permissoes ? " ✎" : ""}</span>{!t.visao && <small>{num(t.estimativa, 0)}</small>}
          </button>))}</div>)}</div>
      </aside>
      <section class="cartao tabela-cartao">
        <div class="cab">
          <div><h1>{tab ? `${tab.schema}.${tab.tabela}` : "Dados"}<AjudaLink /></h1><small>{res?.total != null ? `${num(res.total, 0)} registros` : ""}{res && !res.permissoes ? " · somente leitura" : ""}</small></div>
          <div class="acoes">
            <input type="search" placeholder="Buscar…" aria-label="Buscar" value={busca} onInput={(e) => setBusca((e.target as HTMLInputElement).value)} />
            {pode("criar") && <button class="primario" onClick={() => abrir("criar")}>Novo</button>}
          </div>
        </div>
        {erro && <p class="alerta" role="alert">{erro}</p>}
        <div class="rolavel grande"><table>
          <thead><tr>{acoes && <th />}{colunas.map((c) => <th key={c.nome}><button class="th" title={c.tipo} onClick={() => { setOrdem((o) => o?.c === c.nome && o?.d === "asc" ? { c: c.nome, d: "desc" } : { c: c.nome, d: "asc" }); setPagina(1); }}>{c.nome}{c.pk ? " 🔑" : ""}{ordem?.c === c.nome ? (ordem?.d === "asc" ? " ↑" : " ↓") : ""}</button></th>)}</tr></thead>
          <tbody>{(res?.linhas ?? []).map((l: any, i: number) => <tr key={i}>
            {acoes && <td class="acoes-linha">{pode("editar") && <button aria-label="Editar" onClick={() => abrir("editar", l)}>✎</button>}{pode("excluir") && <button aria-label="Excluir" onClick={() => excluir(l)}>🗑</button>}</td>}
            {colunas.map((c) => { const t = exibir(l[c.nome]); return <td key={c.nome} title={t.length > 40 ? t.slice(0, 500) : undefined}>{t.length > 60 ? t.slice(0, 60) + "…" : t || <span class="nulo">null</span>}</td>; })}
          </tr>)}</tbody>
        </table>{res && !res.linhas.length && <p class="vazio">Nenhum registro.</p>}</div>
        <div class="paginacao">
          <button disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>Anterior</button>
          <span>Página {pagina}{totalPag ? ` de ${num(totalPag, 0)}` : ""}</span>
          <button disabled={totalPag ? pagina >= totalPag : (res?.linhas?.length ?? 0) < 50} onClick={() => setPagina((p) => p + 1)}>Próxima</button>
        </div>
      </section>
      {form && <div class="modal" role="dialog" aria-modal="true" aria-label={form.modo === "criar" ? "Novo registro" : "Editar registro"}>
        <form class="cartao" onSubmit={salvar}>
          <h2>{form.modo === "criar" ? "Novo registro" : "Editar registro"}</h2>
          <div class="campos">{colunas.filter((c) => c.editavel).map((c) => (
            <label key={c.nome}>{c.nome} <small>{c.tipo}{c.nulo ? "" : " · obrigatório"}</small>
              <input value={form.valores[c.nome] ?? ""} disabled={form.modo === "editar" && c.pk} required={!c.nulo && form.modo === "criar"}
                onInput={(e) => setForm({ ...form, valores: { ...form.valores, [c.nome]: (e.target as HTMLInputElement).value } })} />
            </label>))}</div>
          {erro && <p class="alerta" role="alert">{erro}</p>}
          <div class="acoes fim"><button type="button" onClick={() => { setForm(null); setErro(""); }}>Cancelar</button><button class="primario">Salvar</button></div>
        </form>
      </div>}
    </div>
  );
}
