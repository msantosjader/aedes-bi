import { useState } from "preact/hooks";
import { entrarComCodigo, entrarComToken, escolherPerfil, pedirAcesso, type Sessao } from "./acesso";

const DESCRICAO: Record<string, string> = {
  administrador: "Vê todas as áreas, inclusive a administração.",
  gestor: "Abre e fecha ciclos, confere leituras e define prazos.",
  analista: "Acompanha painéis, ocorrências e andamento, sem alterar a operação.",
  supervisor: "Acompanha o campo e resolve pendências.",
  laboratorio: "Recebe palhetas e registra as contagens.",
  agente: "Usa o app de campo para registrar visitas.",
  consulta: "Vê os painéis agregados.",
};

const Marca = () => <div class="login-marca"><img src="/logo-simbolo.png" alt="" width="34" height="43" /><strong>Aedes <span>BI</span></strong></div>;

/** Entrada por link ou código enviado ao e-mail institucional. */
export function Login({ onEntrou }: { onEntrou: () => void }) {
  const token = new URLSearchParams(location.search).get("token");
  const [email, setEmail] = useState(""), [codigo, setCodigo] = useState(""), [enviado, setEnviado] = useState(false), [erro, setErro] = useState(""), [ocupado, setOcupado] = useState(false), [usarEmail, setUsarEmail] = useState(false);
  const agir = async (f: () => Promise<void>) => { setErro(""); setOcupado(true); try { await f(); } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); } };
  const entrou = () => { history.replaceState(null, "", location.pathname === "/entrar" ? "/" : location.pathname + location.search.replace(/[?&]token=[^&]*/, "")); onEntrou(); };
  if (token && !usarEmail) return <main class="login"><section class="login-cartao"><Marca /><h1>Confirmar entrada</h1><p>Clique para entrar no Aedes BI neste aparelho.</p>{erro && <p class="alerta" role="alert">{erro}</p>}<button type="button" class="primario" disabled={ocupado} onClick={() => agir(async () => { await entrarComToken(token); entrou(); })}>{ocupado ? "Entrando…" : "Entrar"}</button>{erro && <button type="button" onClick={() => { history.replaceState(null, "", "/"); setUsarEmail(true); setErro(""); }}>Pedir novo acesso</button>}</section></main>;
  return <main class="login"><section class="login-cartao"><Marca />
    {!enviado ? <form onSubmit={(e) => { e.preventDefault(); agir(async () => { await pedirAcesso(email); setEnviado(true); }); }}>
      <span class="login-selo">Demonstração</span><h1>Entrar no Aedes BI</h1><p>Acesso válido para emails da Cesar School. Você receberá um link e um código para entrar.</p>
      <label>Email da Cesar School<input type="email" autoComplete="email" inputMode="email" required placeholder="nome@cesar.school" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} /></label>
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
  const [erro, setErro] = useState(""), [ocupado, setOcupado] = useState(false);
  const escolher = async (id: string) => { setErro(""); setOcupado(true); try { await escolherPerfil(id); onEscolheu(id); } catch (e) { setErro((e as Error).message); setOcupado(false); } };
  return <main class="login"><section class="login-cartao largo"><Marca /><h1>Escolha um perfil</h1><p>Demonstração. Você pode trocar a qualquer momento no menu lateral.</p>
    {erro && <p class="alerta" role="alert">{erro}</p>}
    <div class="login-perfis">{s.perfis.map((p) => <button type="button" key={p.id} class={p.id === s.perfil ? "ativo" : ""} aria-pressed={p.id === s.perfil} disabled={ocupado} onClick={() => escolher(p.id)}><b>{p.nome}</b><small>{DESCRICAO[p.id]}</small></button>)}</div>
    <small class="login-email">Conectado como {s.email}</small>
  </section></main>;
}
