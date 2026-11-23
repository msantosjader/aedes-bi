import { useEffect, useState } from "preact/hooks";
import { api, dataHora, enviar } from "./api";
import { AjudaLink } from "./Dica";

type Solicitacao = {
  id: number; email: string; situacao: "pendente" | "aprovada" | "recusada"; pedidos: number;
  ultimo_pedido_em: string; decidida_em: string | null; decidida_por: string | null;
  aviso_enviado_em: string | null; ultimo_acesso: string | null;
};

const ROTULO = { pendente: "Pendente", aprovada: "Aprovado", recusada: "Recusado" };

/** Aprovação temporária de quem pede para entrar na demonstração. */
export default function Acessos() {
  const [lista, setLista] = useState<Solicitacao[] | null>(null), [erro, setErro] = useState(""), [mensagem, setMensagem] = useState(""), [ocupado, setOcupado] = useState<number | null>(null);
  const carregar = () => api<Solicitacao[]>("/api/v1/acessos").then(setLista).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);
  const agir = async (s: Solicitacao, f: () => Promise<any>, texto: (r: any) => string) => {
    setErro(""); setMensagem(""); setOcupado(s.id);
    try { setMensagem(texto(await f())); await carregar(); } catch (e) { setErro((e as Error).message); } finally { setOcupado(null); }
  };
  const avisoTexto = (s: Solicitacao, r: any) => r.avisado ? `${s.email} foi avisado por email.` : `O acesso de ${s.email} está aprovado, mas o aviso não foi enviado. Use Reenviar aviso.`;
  const aprovar = (s: Solicitacao) => agir(s, () => enviar(`/api/v1/acessos/${s.id}`, "PUT", { situacao: "aprovada" }), (r) => avisoTexto(s, r));
  const recusar = (s: Solicitacao) => agir(s, () => enviar(`/api/v1/acessos/${s.id}`, "PUT", { situacao: "recusada" }), () => s.situacao === "aprovada" ? `O acesso de ${s.email} foi revogado.` : `O pedido de ${s.email} foi recusado.`);
  const reenviar = (s: Solicitacao) => agir(s, () => enviar(`/api/v1/acessos/${s.id}/aviso`, "POST"), (r) => avisoTexto(s, r));
  const pendentes = lista?.filter((s) => s.situacao === "pendente").length ?? 0;
  return (
    <div class="pagina acessos">
      <header><h1>Acessos<AjudaLink /></h1>
        <p class="sub">{lista ? pendentes ? `${pendentes} ${pendentes === 1 ? "pedido aguarda" : "pedidos aguardam"} aprovação` : "Nenhum pedido aguardando aprovação" : "Carregando…"}</p>
      </header>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <p class="acessos-msg" role="status">{mensagem}</p>
      <section class="cartao">
        <div class="rolavel" tabIndex={0} role="region" aria-label="Pedidos de acesso"><table><caption class="sr-only">Pedidos de acesso</caption>
          <thead><tr><th scope="col">Email</th><th scope="col">Situação</th><th scope="col" class="opc">Último pedido</th><th scope="col" class="opc">Decisão</th><th scope="col" class="opc">Aviso</th><th scope="col" class="opc">Último acesso</th><th scope="col">Ações</th></tr></thead>
          <tbody>
            {lista && !lista.length && <tr><td colSpan={7} class="vazio">Ninguém pediu acesso ainda.</td></tr>}
            {lista?.map((s) => <tr key={s.id}>
              <td>{s.email}</td>
              <td><b>{ROTULO[s.situacao]}</b></td>
              <td class="opc">{dataHora(s.ultimo_pedido_em)}{s.pedidos > 1 ? ` (${s.pedidos} pedidos)` : ""}</td>
              <td class="opc">{s.decidida_em ? dataHora(s.decidida_em) : "—"}</td>
              <td class="opc">{s.situacao !== "aprovada" ? "—" : s.aviso_enviado_em ? dataHora(s.aviso_enviado_em) : "Não enviado"}</td>
              <td class="opc">{dataHora(s.ultimo_acesso)}</td>
              <td><div class="acessos-acoes">
                {s.situacao !== "aprovada" && <button type="button" class="primario" disabled={ocupado !== null} aria-label={`Aprovar ${s.email}`} onClick={() => aprovar(s)}>Aprovar</button>}
                {s.situacao === "pendente" && <button type="button" disabled={ocupado !== null} aria-label={`Recusar ${s.email}`} onClick={() => recusar(s)}>Recusar</button>}
                {s.situacao === "aprovada" && <button type="button" disabled={ocupado !== null} aria-label={`Reenviar aviso para ${s.email}`} onClick={() => reenviar(s)}>Reenviar aviso</button>}
                {s.situacao === "aprovada" && <button type="button" disabled={ocupado !== null} aria-label={`Revogar ${s.email}`} onClick={() => recusar(s)}>Revogar</button>}
              </div></td>
            </tr>)}
          </tbody>
        </table></div>
      </section>
    </div>
  );
}
