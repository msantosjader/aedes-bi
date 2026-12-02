import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { entrarComCodigo, entrarComoVisitante, entrarComToken, estadoVisitante, pedirAcesso } from "./acesso";

const Marca = () => <div class="login-marca"><img src="/logo-simbolo.png" alt="" width="34" height="43" /><strong>Aedes <span>BI</span></strong></div>;

/** Moldura das telas de entrada: apresentação à esquerda, cartão à direita. O mapa é só decorativo. */
export function LoginMoldura({ children }: { children: ComponentChildren }) {
  return <main class="login">
    <section class="login-intro">
      <Marca />
      <h1>Vigilância do Aedes em <em>Recife</em>, ciclo a ciclo.</h1>
      <p>Ovitrampas, clima, abastecimento de água e casos notificados num só lugar, para decidir onde agir primeiro.</p>
      <ul class="login-fontes" aria-label="Fontes de dados"><li><i style={{ background: "#055cb8" }} />Ovitrampas</li><li><i style={{ background: "#059141" }} />EDLs</li><li><i style={{ background: "#0587ff" }} />Clima e água</li><li><i style={{ background: "#ffc20e" }} />InfoDengue</li></ul>
    </section>
    <div class="login-lado">{children}</div>
    <p class="login-rodape">Projeto acadêmico · CESAR School · dados da GEVACZ/Recife</p>
  </main>;
}

/** Entrada por link ou código enviado ao e-mail institucional. */
export function Login({ onEntrou }: { onEntrou: () => void }) {
  const token = new URLSearchParams(location.search).get("token");
  const [email, setEmail] = useState(""), [codigo, setCodigo] = useState(""), [enviado, setEnviado] = useState(false), [erro, setErro] = useState(""), [ocupado, setOcupado] = useState(false), [usarEmail, setUsarEmail] = useState(false), [aguardando, setAguardando] = useState(false);
  const [visitante, setVisitante] = useState(false);
  // O app de campo não aceita visitante, então o botão não aparece no caminho dele.
  const paraCampo = new URLSearchParams(location.search).get("voltar") === "/campo";
  useEffect(() => { if (!paraCampo) estadoVisitante().then((x) => setVisitante(x.ativo)).catch(() => setVisitante(false)); }, []);
  const agir = async (f: () => Promise<void>) => { setErro(""); setOcupado(true); try { await f(); } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); } };
  const entrou = () => { history.replaceState(null, "", location.pathname === "/entrar" ? "/" : location.pathname + location.search.replace(/[?&]token=[^&]*/, "")); onEntrou(); };
  if (token && !usarEmail) return <LoginMoldura><section class="login-cartao"><h1>Confirmar entrada</h1><p>Clique para entrar no Aedes BI neste aparelho.</p>{erro && <p class="alerta" role="alert">{erro}</p>}<button type="button" class="primario" disabled={ocupado} onClick={() => agir(async () => { await entrarComToken(token); entrou(); })}>{ocupado ? "Entrando…" : "Entrar"}</button>{erro && <button type="button" onClick={() => { history.replaceState(null, "", "/"); setUsarEmail(true); setErro(""); }}>Pedir novo acesso</button>}</section></LoginMoldura>;
  if (aguardando) return <LoginMoldura><section class="login-cartao"><form onSubmit={(e) => e.preventDefault()}><h1>Pedido enviado</h1><p>O acesso de <b>{email}</b> aguarda aprovação. Você receberá um email quando for liberado.</p><button type="button" onClick={() => { setAguardando(false); setErro(""); }}>Usar outro email</button></form></section></LoginMoldura>;
  return <LoginMoldura><section class="login-cartao">
    {!enviado ? <form onSubmit={(e) => { e.preventDefault(); agir(async () => { const r = await pedirAcesso(email); if (r.aguardando) setAguardando(true); else setEnviado(true); }); }}>
      <h1>Entrar</h1><p>Enviamos um link e um código para o seu email.</p>
      <label>Email institucional<input type="email" autoComplete="email" inputMode="email" required placeholder="nome@cesar.school" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} /></label>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <button type="submit" class="primario" disabled={ocupado}>{ocupado ? "Enviando…" : "Receber link de acesso"}</button>
      {visitante && <><p class="login-ou"><span>ou</span></p><button type="button" disabled={ocupado} onClick={() => agir(async () => { await entrarComoVisitante(); onEntrou(); })}>Acessar como visitante</button><small class="login-nota">Só visualização, sem login. Disponível durante a demonstração.</small></>}
    </form> : <form onSubmit={(e) => { e.preventDefault(); agir(async () => { await entrarComCodigo(email, codigo); entrou(); }); }}>
      <h1>Confira seu email</h1><p>Enviamos o acesso para <b>{email}</b>. Abra o link ou digite o código. Ele vale por 15 minutos.</p>
      <label>Código de 6 dígitos<input class="login-codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required value={codigo} onInput={(e) => setCodigo((e.target as HTMLInputElement).value.replace(/\D/g, ""))} /></label>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <button type="submit" class="primario" disabled={ocupado || codigo.length !== 6}>{ocupado ? "Entrando…" : "Entrar"}</button>
      <button type="button" onClick={() => { setEnviado(false); setCodigo(""); setErro(""); }}>Usar outro email</button>
    </form>}
  </section></LoginMoldura>;
}
