import { useState } from "preact/hooks";
import { entrarComCodigo, entrarComToken, escolherPerfil, pedirAcesso, type Sessao } from "./acesso";

const DESCRICAO: Record<string, string> = {
  administrador: "Vê todas as áreas, inclusive a administração.",
  gestor: "Abre e fecha ciclos, confere contagens e define prazos.",
  analista: "Acompanha toda a cidade e digita as fichas em papel.",
  supervisor: "Acompanha o campo e resolve pendências.",
  apoio: "Digita fichas e recebe palhetas no ponto de apoio.",
  laboratorio: "Recebe palhetas e registra as contagens.",
  agente: "Usa o app de campo para registrar visitas.",
  consulta: "Vê os painéis agregados.",
};

const Marca = () => <div class="login-marca"><img src="/logo-simbolo.png" alt="" width="34" height="43" /><strong>Aedes <span>BI</span></strong></div>;

/** Entrada por link ou código enviado ao e-mail institucional. */
export function Login({ onEntrou }: { onEntrou: () => void }) {
  const token = new URLSearchParams(location.search).get("token");
  const [email, setEmail] = useState(""), [codigo, setCodigo] = useState(""), [enviado, setEnviado] = useState(false), [erro, setErro] = useState(""), [ocupado, setOcupado] = useState(false), [usarEmail, setUsarEmail] = useState(false), [aguardando, setAguardando] = useState(false);
  const agir = async (f: () => Promise<void>) => { setErro(""); setOcupado(true); try { await f(); } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); } };
  const entrou = () => { history.replaceState(null, "", location.pathname === "/entrar" ? "/" : location.pathname + location.search.replace(/[?&]token=[^&]*/, "")); onEntrou(); };
  if (token && !usarEmail) return <main class="login"><section class="login-cartao"><Marca /><h1>Confirmar entrada</h1><p>Clique para entrar no Aedes BI neste aparelho.</p>{erro && <p class="alerta" role="alert">{erro}</p>}<button type="button" class="primario" disabled={ocupado} onClick={() => agir(async () => { await entrarComToken(token); entrou(); })}>{ocupado ? "Entrando…" : "Entrar"}</button>{erro && <button type="button" onClick={() => { history.replaceState(null, "", "/"); setUsarEmail(true); setErro(""); }}>Pedir novo acesso</button>}</section></main>;
  if (aguardando) return <main class="login"><section class="login-cartao"><Marca /><form onSubmit={(e) => e.preventDefault()}><h1>Pedido enviado</h1><p>O acesso de <b>{email}</b> aguarda aprovação. Você receberá um email quando for liberado.</p><button type="button" onClick={() => { setAguardando(false); setErro(""); }}>Usar outro email</button></form></section></main>;
  return <main class="login"><section class="login-cartao"><Marca />
    {!enviado ? <form onSubmit={(e) => { e.preventDefault(); agir(async () => { const r = await pedirAcesso(email); if (r.aguardando) setAguardando(true); else setEnviado(true); }); }}>
      <span class="login-selo">Demonstração</span><h1>Entrar no Aedes BI</h1><p>Você receberá um link e um código para entrar.</p>
      <label>Email<input type="email" autoComplete="email" inputMode="email" required placeholder="nome@cesar.school" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} /></label>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <button type="submit" class="primario" disabled={ocupado}>{ocupado ? "Enviando…" : "Receber link de acesso"}</button>
    </form> : <form onSubmit={(e) => { e.preventDefault(); agir(async () => { await entrarComCodigo(email, codigo); entrou(); }); }}>
      <h1>Confira seu email</h1><p>Enviamos o acesso para <b>{email}</b>. Abra o link ou digite o código. Ele vale por 15 minutos.</p>
      <label>Código de 6 dígitos<input class="login-codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required value={codigo} onInput={(e) => setCodigo((e.target as HTMLInputElement).value.replace(/\D/g, ""))} /></label>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <button type="submit" class="primario" disabled={ocupado || codigo.length !== 6}>{ocupado ? "Entrando…" : "Entrar"}</button>
      <button type="button" onClick={() => { setEnviado(false); setCodigo(""); setErro(""); }}>Usar outro email</button>
    </form>}
  </section></main>;
}

/** Na demonstração, a pessoa escolhe como quer ver o sistema. */
export function EscolherPerfil({ s, onEscolheu }: { s: Sessao; onEscolheu: (perfil: string) => void }) {
  const [erro, setErro] = useState(""), [ocupado, setOcupado] = useState(false), [perfil, setPerfil] = useState<string | null>(null);
  const salvar = async (id: string, pessoa?: number) => { setErro(""); setOcupado(true); try { await escolherPerfil(id, pessoa); onEscolheu(id); } catch (e) { setErro((e as Error).message); setOcupado(false); } };
  const clicar = (id: string) => { if (s.personas.filter((p) => p.perfil === id).length > 1) setPerfil(id); else salvar(id); };
  const pessoas = s.personas.filter((p) => p.perfil === perfil), nome = s.perfis.find((p) => p.id === perfil)?.nome;
  return <main class="login"><section class="login-cartao largo"><Marca />{perfil ? <><h1>Atuar como qual {nome}?</h1><p>Você vê o sistema como essa pessoa de exemplo.</p></> : <><h1>Escolha um perfil</h1><p>Demonstração. Você pode trocar a qualquer momento no menu lateral.</p></>}
    {erro && <p class="alerta" role="alert">{erro}</p>}
    {perfil ? <><div class="login-perfis">{pessoas.map((p) => <button type="button" key={p.id} class={p.id === s.pessoa?.id ? "ativo" : ""} aria-pressed={p.id === s.pessoa?.id} disabled={ocupado} onClick={() => salvar(perfil, p.id)}><b>{p.nome}</b></button>)}</div><button type="button" onClick={() => setPerfil(null)}>Voltar aos perfis</button></>
    : <div class="login-perfis">{s.perfis.map((p) => <button type="button" key={p.id} class={p.id === s.perfil ? "ativo" : ""} aria-pressed={p.id === s.perfil} disabled={ocupado} onClick={() => clicar(p.id)}><b>{p.nome}</b><small>{DESCRICAO[p.id]}</small></button>)}</div>}
    <small class="login-email">Conectado como {s.email}</small>
  </section></main>;
}
