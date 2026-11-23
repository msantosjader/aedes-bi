import { useEffect, useRef, useState } from "preact/hooks";
import { api, enviar } from "./api";
import Dica, { AjudaLink } from "./Dica";

type Pessoa = { id: number; nome: string | null; matricula: string | null; email: string | null; perfil: string; distritos: number[]; ativo: boolean; ficticio: boolean; ultimo_acesso: string | null };
type Dados = { pessoas: Pessoa[]; distritos: { id: number; nome: string }[]; eu: number; admin_real: boolean };
type Form = { id: number | null; nome: string; matricula: string; email: string; perfil: string; distritos: number[]; ativo: boolean };

const PERFIS: [string, string][] = [["administrador", "Administrador"], ["gestor", "Gestor"], ["analista", "Analista"], ["supervisor", "Supervisor"], ["apoio", "Apoio"], ["laboratorio", "Laboratório"], ["agente", "Agente"], ["consulta", "Consulta"]];
const NOME = Object.fromEntries(PERFIS);
const comDistrito = (p: string) => p === "supervisor";
type Coluna = "nome" | "matricula" | "email" | "perfil" | "distritos" | "situacao";
const COLUNAS: [Coluna, string][] = [["nome", "Nome"], ["matricula", "Matrícula"], ["email", "Email"], ["perfil", "Perfil"], ["distritos", "Distritos"], ["situacao", "Situação"]];
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function DialogoPessoa({ f, d, onFechar, onSalvo }: { f: Form; d: Dados; onFechar: () => void; onSalvo: () => void }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const [v, setV] = useState(f), [erro, setErro] = useState(""), [salvando, setSalvando] = useState(false);
  useEffect(() => { caixa.current?.showModal(); }, []);
  const eAdmin = f.perfil === "administrador", euMesmo = f.id === d.eu;
  const opcoes = eAdmin ? PERFIS.filter(([k]) => k === "administrador") : PERFIS.filter(([k]) => k !== "administrador");
  const salvar = async (e: Event) => {
    e.preventDefault(); setErro(""); setSalvando(true);
    const corpo = { nome: v.nome, matricula: v.matricula, email: v.email, perfil: v.perfil, distritos: comDistrito(v.perfil) ? v.distritos : [], ativo: v.ativo };
    try { await (v.id ? enviar(`/api/v1/pessoas/${v.id}`, "PUT", corpo) : enviar("/api/v1/pessoas", "POST", corpo)); onSalvo(); caixa.current?.close(); }
    catch (x) { setErro((x as Error).message); } finally { setSalvando(false); }
  };
  return <dialog ref={caixa} class="op-dialogo" aria-labelledby="pessoa-t" onClose={onFechar}><form onSubmit={salvar}>
    <header><h2 id="pessoa-t">{v.id ? "Editar pessoa" : "Nova pessoa"}</h2><button type="button" aria-label="Fechar" onClick={() => caixa.current?.close()}>×</button></header>
    <div class="op-dialogo-campos">
      <label class="largo">Nome<input required maxLength={120} value={v.nome} onInput={(e) => setV({ ...v, nome: (e.target as HTMLInputElement).value })} /></label>
      <label>Matrícula<input inputMode="numeric" maxLength={10} value={v.matricula} onInput={(e) => setV({ ...v, matricula: (e.target as HTMLInputElement).value.replace(/\D/g, "") })} /></label>
      <label>Perfil<select value={v.perfil} disabled={eAdmin || euMesmo} onChange={(e) => setV({ ...v, perfil: (e.target as HTMLSelectElement).value })}>{opcoes.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <label class="largo">Email<input type="email" placeholder="nome@cesar.school" disabled={eAdmin} value={v.email} onInput={(e) => setV({ ...v, email: (e.target as HTMLInputElement).value })} /></label>
    </div>
    {comDistrito(v.perfil) && <fieldset class="pe-ds"><legend>Distritos<Dica termo="distritos" /></legend>{d.distritos.map((x) => <label key={x.id}><input type="checkbox" checked={v.distritos.includes(x.id)} onChange={() => setV({ ...v, distritos: v.distritos.includes(x.id) ? v.distritos.filter((y) => y !== x.id) : [...v.distritos, x.id] })} />{x.nome}</label>)}</fieldset>}
    {v.perfil === "agente" && <p class="sub">Os distritos do agente vêm da rota, em Painel &gt; Rotas.</p>}
    <label class="pe-ativo"><input type="checkbox" checked={v.ativo} disabled={eAdmin || euMesmo} onChange={(e) => setV({ ...v, ativo: (e.target as HTMLInputElement).checked })} />Ativo</label>
    {erro && <p class="alerta" role="alert">{erro}</p>}
    <div class="op-botoes"><button type="submit" class="primario" disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button><button type="button" onClick={() => caixa.current?.close()}>Cancelar</button></div>
  </form></dialog>;
}

/** Cadastro de quem participa da operação. */
export default function Pessoas() {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(""), [filtro, setFiltro] = useState(""), [form, setForm] = useState<Form | null>(null), [busca, setBusca] = useState(""), [distrito, setDistrito] = useState(""), [situacao, setSituacao] = useState(""), [ordem, setOrdem] = useState<{ c: Coluna; asc: boolean }>({ c: "perfil", asc: true });
  const carregar = () => api<Dados>("/api/v1/pessoas").then((x) => { setD(x); setErro(""); }).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);
  if (!d) return <div class="pagina visao">{erro ? <p class="alerta" role="alert">{erro}</p> : <p class="vazio" role="status">Carregando…</p>}</div>;
  const nomeDs = (ids: number[]) => ids.map((i) => d.distritos.find((x) => x.id === i)?.nome).filter(Boolean).join(", ") || "—";
  const termo = semAcento(busca.trim());
  const valor = (p: Pessoa, c: Coluna): string | number | null => c === "nome" ? p.nome ?? p.email : c === "matricula" ? p.matricula : c === "email" ? p.email : c === "perfil" ? PERFIS.findIndex(([k]) => k === p.perfil) : c === "distritos" ? (p.distritos.length ? nomeDs(p.distritos) : null) : p.ativo ? 0 : 1;
  const comparar = (a: Pessoa, b: Pessoa) => { const x = valor(a, ordem.c), y = valor(b, ordem.c); const nomes = String(a.nome ?? a.email).localeCompare(String(b.nome ?? b.email), "pt-BR", { numeric: true }); if (x === null || y === null) return x === y ? nomes : x === null ? 1 : -1; const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "pt-BR", { numeric: true }); return (ordem.asc ? r : -r) || nomes; };
  const lista = d.pessoas.filter((p) => (!filtro || p.perfil === filtro) && (!distrito || p.distritos.includes(Number(distrito))) && (!situacao || (situacao === "ativo") === p.ativo) && (!termo || semAcento(`${p.nome ?? ""} ${p.matricula ?? ""} ${p.email ?? ""}`).includes(termo))).sort(comparar);
  const filtrando = !!(busca || filtro || distrito || situacao);
  const pode = (p: Pessoa) => d.admin_real || p.perfil !== "administrador";
  return <div class="pagina vigilancia"><header class="vig-topo"><div><h1>Pessoas<AjudaLink /></h1><p class="vig-sub">Cadastro usado nos seletores de agente, técnico e responsável.</p></div><button type="button" class="primario pe-novo" onClick={() => setForm({ id: null, nome: "", matricula: "", email: "", perfil: "agente", distritos: [], ativo: true })}>Nova pessoa</button></header>
    {erro && <p class="alerta" role="alert">{erro}</p>}
    <section class="cartao pe-cartao"><h2>{filtrando ? `${lista.length} de ${d.pessoas.length} pessoas` : `${lista.length} ${lista.length === 1 ? "pessoa" : "pessoas"}`}</h2><div class="op-campos pe-filtros"><label>Buscar<input class="pe-busca" type="search" placeholder="Nome, matrícula ou email" value={busca} onInput={(e) => setBusca((e.target as HTMLInputElement).value)} /></label><label>Perfil<select value={filtro} onChange={(e) => setFiltro((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{PERFIS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label><label>Distrito<select value={distrito} onChange={(e) => setDistrito((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{d.distritos.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label><label>Situação<select value={situacao} onChange={(e) => setSituacao((e.target as HTMLSelectElement).value)}><option value="">Todas</option><option value="ativo">Ativo</option><option value="inativo">Inativo</option></select></label>{filtrando && <button type="button" onClick={() => { setBusca(""); setFiltro(""); setDistrito(""); setSituacao(""); }}>Limpar filtros</button>}</div>
      <div class="rolavel pe-tabela" tabIndex={0} role="region" aria-label="Pessoas cadastradas"><table><caption class="sr-only">Pessoas cadastradas</caption><thead><tr>{COLUNAS.map(([c, n]) => <th scope="col" key={c} aria-sort={ordem.c === c ? (ordem.asc ? "ascending" : "descending") : "none"}><button type="button" class="op-ordenar" onClick={() => setOrdem((o) => (o.c === c ? { c, asc: !o.asc } : { c, asc: true }))}>{n}<span aria-hidden="true">{ordem.c === c ? (ordem.asc ? " ↑" : " ↓") : " ↕"}</span></button></th>)}<th scope="col"><span class="sr-only">Ações</span></th></tr></thead>
        <tbody>{!lista.length && <tr><td colSpan={7} class="vazio">Nenhuma pessoa com esses filtros.</td></tr>}{lista.map((p) => <tr key={p.id} class={p.ativo ? "" : "pe-inativa"}><th scope="row">{p.nome ?? p.email}{p.ficticio && <small class="pe-exemplo">exemplo</small>}</th><td>{p.matricula ?? "—"}</td><td>{p.email ?? "—"}</td><td>{NOME[p.perfil]}</td><td>{nomeDs(p.distritos)}{p.perfil === "agente" && p.distritos.length > 0 && <small class="pe-rota">pela rota</small>}</td><td>{p.ativo ? "Ativo" : "Inativo"}</td><td>{pode(p) && <button type="button" aria-label={`Editar ${p.nome ?? p.email}`} onClick={() => setForm({ id: p.id, nome: p.nome ?? "", matricula: p.matricula ?? "", email: p.email ?? "", perfil: p.perfil, distritos: p.distritos, ativo: p.ativo })}>Editar</button>}</td></tr>)}</tbody></table></div></section>
    {form && <DialogoPessoa key={form.id ?? "nova"} f={form} d={d} onFechar={() => setForm(null)} onSalvo={carregar} />}
  </div>;
}
