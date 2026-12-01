import { useEffect, useState } from "preact/hooks";
import { alternarVisao, definirVisitante, estadoVisitante, sessao, type Visitante } from "./acesso";
import { AjudaLink } from "./Dica";

const VISOES = [
  ["administrador", "Administrador", "Todas as áreas, com administração do sistema e endereços reais."],
  ["gestor", "Gestor", "O mesmo que as outras contas veem: sem administração, sem cadastros e com endereços ocultos."],
] as const;

/** Liga o botão de visitante na tela de login. O servidor desliga sozinho no prazo. */
function ModoDemonstracao() {
  const [v, setV] = useState<Visitante | null>(null), [erro, setErro] = useState(""), [ocupado, setOcupado] = useState(false);
  useEffect(() => { let vivo = true; estadoVisitante().then((x) => { if (vivo) setV(x); }).catch((e) => { if (vivo) setErro(e.message); }); return () => { vivo = false; }; }, []);
  const mudar = async (ativo: boolean) => { setErro(""); setOcupado(true); try { setV(await definirVisitante(ativo)); } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); } };
  const prazo = v?.ate ? new Date(v.ate).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  return <section class="cartao config-visao" aria-labelledby="config-demo"><h2 id="config-demo">Modo de demonstração</h2>
    <small>Mostra o botão “Acessar como visitante” na tela de login. O visitante entra sem login e vê os painéis e a operação, só para leitura. Nomes de rua aparecem; número do imóvel, posição exata e nomes de pessoas, não. Cadastro, app de campo, dados, acessos e auditoria ficam fechados.</small>
    {erro && <p class="alerta" role="alert">{erro}</p>}
    {v && <div class="config-demo"><p role="status"><b>{v.ativo ? "Ligado" : "Desligado"}</b>{v.ativo ? prazo && ` · desliga sozinho em ${prazo}` : " · ao ligar, vale por 8 horas"}</p>
      <button type="button" class={v.ativo ? "" : "primario"} disabled={ocupado} onClick={() => mudar(!v.ativo)}>{v.ativo ? "Desligar agora" : "Ligar"}</button></div>}
    {v?.ativo && <small>Ao desligar, quem entrou como visitante perde o acesso na hora.</small>}
  </section>;
}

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
    {s.admin_real && <ModoDemonstracao />}
  </div>;
}
