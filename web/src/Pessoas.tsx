import { useEffect, useRef, useState } from "preact/hooks";
import { api, enviar } from "./api";

type Pessoa = { id: number; nome: string | null; matricula: string | null; email: string | null; perfil: string; distritos: number[]; ativo: boolean; ficticio: boolean; ultimo_acesso: string | null };
type Dados = { pessoas: Pessoa[]; distritos: { id: number; nome: string }[]; eu: number; admin_real: boolean };
type Form = { id: number | null; nome: string; matricula: string; email: string; perfil: string; distritos: number[]; ativo: boolean };

const PERFIS: [string, string][] = [["administrador", "Administrador"], ["gestor", "Gestor"], ["analista", "Analista"], ["supervisor", "Supervisor"], ["apoio", "Apoio"], ["laboratorio", "Laboratório"], ["agente", "Agente"], ["consulta", "Consulta"]];
const NOME = Object.fromEntries(PERFIS);
const comDistrito = (p: string) => p === "supervisor" || p === "agente";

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
    {comDistrito(v.perfil) && <fieldset class="pe-ds"><legend>Distritos</legend>{d.distritos.map((x) => <label key={x.id}><input type="checkbox" checked={v.distritos.includes(x.id)} onChange={() => setV({ ...v, distritos: v.distritos.includes(x.id) ? v.distritos.filter((y) => y !== x.id) : [...v.distritos, x.id] })} />{x.nome}</label>)}</fieldset>}
    <label class="pe-ativo"><input type="checkbox" checked={v.ativo} disabled={eAdmin || euMesmo} onChange={(e) => setV({ ...v, ativo: (e.target as HTMLInputElement).checked })} />Ativo</label>
    {erro && <p class="alerta" role="alert">{erro}</p>}
    <div class="op-botoes"><button type="submit" class="primario" disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button><button type="button" onClick={() => caixa.current?.close()}>Cancelar</button></div>
  </form></dialog>;
}

/** Cadastro de quem participa da operação. */
export default function Pessoas() {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(""), [filtro, setFiltro] = useState(""), [form, setForm] = useState<Form | null>(null);
  const carregar = () => api<Dados>("/api/v1/pessoas").then((x) => { setD(x); setErro(""); }).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);
  if (!d) return <div class="pagina visao">{erro ? <p class="alerta" role="alert">{erro}</p> : <p class="vazio" role="status">Carregando…</p>}</div>;
  const nomeDs = (ids: number[]) => ids.map((i) => d.distritos.find((x) => x.id === i)?.nome).filter(Boolean).join(", ") || "—";
  const lista = d.pessoas.filter((p) => !filtro || p.perfil === filtro);
  const pode = (p: Pessoa) => d.admin_real || p.perfil !== "administrador";
  return <div class="pagina vigilancia"><header class="vig-topo"><div><h1>Pessoas</h1><p class="vig-sub">Cadastro usado nos seletores de agente, técnico e responsável.</p></div><button type="button" class="primario pe-novo" onClick={() => setForm({ id: null, nome: "", matricula: "", email: "", perfil: "agente", distritos: [], ativo: true })}>Nova pessoa</button></header>
    {erro && <p class="alerta" role="alert">{erro}</p>}
    <section class="cartao"><div class="op-cab"><h2>{lista.length} {lista.length === 1 ? "pessoa" : "pessoas"}</h2><label class="op-filtro">Perfil<select value={filtro} onChange={(e) => setFiltro((e.target as HTMLSelectElement).value)}><option value="">Todos</option>{PERFIS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label></div>
      <div class="rolavel" tabIndex={0} role="region" aria-label="Pessoas cadastradas"><table><caption class="sr-only">Pessoas cadastradas</caption><thead><tr><th scope="col">Nome</th><th scope="col">Matrícula</th><th scope="col">Email</th><th scope="col">Perfil</th><th scope="col">Distritos</th><th scope="col">Situação</th><th scope="col"><span class="sr-only">Ações</span></th></tr></thead>
        <tbody>{lista.map((p) => <tr key={p.id} class={p.ativo ? "" : "pe-inativa"}><th scope="row">{p.nome ?? p.email}{p.ficticio && <small class="pe-exemplo">exemplo</small>}</th><td>{p.matricula ?? "—"}</td><td>{p.email ?? "—"}</td><td>{NOME[p.perfil]}</td><td>{nomeDs(p.distritos)}</td><td>{p.ativo ? "Ativo" : "Inativo"}</td><td>{pode(p) && <button type="button" aria-label={`Editar ${p.nome ?? p.email}`} onClick={() => setForm({ id: p.id, nome: p.nome ?? "", matricula: p.matricula ?? "", email: p.email ?? "", perfil: p.perfil, distritos: p.distritos, ativo: p.ativo })}>Editar</button>}</td></tr>)}</tbody></table></div></section>
    {form && <DialogoPessoa key={form.id ?? "nova"} f={form} d={d} onFechar={() => setForm(null)} onSalvo={carregar} />}
  </div>;
}
