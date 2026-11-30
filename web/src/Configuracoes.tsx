import { useState } from "preact/hooks";
import { alternarVisao, sessao } from "./acesso";
import { AjudaLink } from "./Dica";

const VISOES = [
  ["administrador", "Administrador", "Todas as áreas, com administração do sistema e endereços reais."],
  ["gestor", "Gestor", "O mesmo que as outras contas veem: sem administração, sem cadastros e com endereços ocultos."],
] as const;

/** Preferências da conta administradora. A troca vale só para esta sessão. */
export default function Configuracoes() {
  const s = sessao()!;
  const [erro, setErro] = useState(""), [ocupado, setOcupado] = useState(false);
  const trocar = async (v: "administrador" | "gestor") => {
    setErro(""); setOcupado(true);
    try { await alternarVisao(v); location.reload(); } catch (e) { setErro((e as Error).message); setOcupado(false); }
  };
  return <div class="pagina visao">
    <header class="visao-topo"><div><h1>Configurações<AjudaLink /></h1><p class="sub">Preferências da sua conta.</p></div></header>
    <section class="cartao config-visao" aria-labelledby="config-visao"><h2 id="config-visao">Visão do sistema</h2><small>Escolha como ver o sistema. Vale até você trocar de novo ou sair.</small>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <div class="login-perfis">{VISOES.map(([id, nome, texto]) => <button type="button" key={id} class={s.perfil === id ? "ativo" : ""} aria-pressed={s.perfil === id} disabled={ocupado} onClick={() => { if (s.perfil !== id) trocar(id); }}><b>{nome}{s.perfil === id ? " (atual)" : ""}</b><small>{texto}</small></button>)}</div>
    </section>
  </div>;
}
