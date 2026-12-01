import { useEffect, useState } from "preact/hooks";
import { api, dataHora, num } from "./api";
import CampoData from "./CampoData";
import { AjudaLink } from "./Dica";

type Item = { id: number; criado_em: string; acao: string; perfil: string | null; email: string | null; detalhe: Record<string, any> };
type Resposta = { total: number; pagina: number; por_pagina: number; itens: Item[] };

const GRUPOS = [["", "Todos"], ["falhas", "Falhas e bloqueios"], ["sensiveis", "Dados sensíveis"], ["alteracoes", "Alterações"], ["acessos", "Acessos"]];
const ACOES: Record<string, string> = {
  login: "Entrou", logout: "Saiu", troca_perfil: "Trocou de perfil", acesso_aprovada: "Aprovou acesso", acesso_recusada: "Recusou ou revogou acesso", visitante_ligado: "Ligou o modo de demonstração", visitante_desligado: "Desligou o modo de demonstração", visitante_entrou: "Visitante entrou",
  login_recusado: "Login recusado", acesso_negado: "Acesso negado", dados_consulta: "Consultou tabela", arquivo_visto: "Abriu prévia de arquivo",
  arquivo_baixado: "Baixou arquivo", exportacao: "Exportou dados", enderecos_reais: "Viu endereços reais", cadastro_consulta: "Consultou cadastro",
  ferramenta_aberta: "Abriu ferramenta", dados_criado: "Criou registro", dados_alterado: "Alterou registro", dados_excluido: "Excluiu registro",
  cadastro_alterado: "Alterou cadastro", prefect_acao: "Ação no Prefect", pessoa_criada: "Criou pessoa", pessoa_alterada: "Alterou pessoa",
};
const MOTIVOS: Record<string, string> = {
  dominio_nao_permitido: "Email fora do domínio", limite_tentativas: "Muitas tentativas", codigo_invalido: "Link ou código inválido",
  acesso_nao_aprovado: "Acesso não aprovado", acesso_recusado: "Acesso recusado",
};

function resumo(i: Item) {
  const d = i.detalhe ?? {};
  if (i.acao === "login_recusado") return [MOTIVOS[d.motivo] ?? d.motivo, d.email].filter(Boolean).join(" · ");
  if (i.acao === "troca_perfil") return `${d.anterior || "sem perfil"} → ${i.perfil ?? "—"}`;
  if (i.acao === "exportacao") return `${d.tipo}, ${num(d.linhas, 0)} linhas`;
  if (i.acao === "pessoa_criada" || i.acao === "pessoa_alterada") return `Pessoa ${d.pessoa}`;
  return d.email ?? d.tabela ?? d.arquivo ?? d.ferramenta ?? [d.metodo, d.rota].filter(Boolean).join(" ") ?? "—";
}

/** Registro de segurança: quem entrou, o que foi bloqueado, o que saiu do sistema e o que mudou. */
export default function Auditoria() {
  const [grupo, setGrupo] = useState(""), [email, setEmail] = useState(""), [de, setDe] = useState(""), [ate, setAte] = useState(""), [pagina, setPagina] = useState(1), [limpezas, setLimpezas] = useState(0);
  const [res, setRes] = useState<Resposta | null>(null), [erro, setErro] = useState("");
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => {
      const q = new URLSearchParams({ pagina: String(pagina) });
      if (grupo) q.set("grupo", grupo);
      if (email.trim()) q.set("email", email.trim());
      if (de) q.set("de", de);
      if (ate) q.set("ate", ate);
      setErro("");
      api<Resposta>(`/api/v1/auditoria?${q}`).then((r) => { if (vivo) setRes(r); }).catch((e) => { if (vivo) setErro(e.message); });
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [grupo, email, de, ate, pagina]);
  const filtrar = (f: (v: string) => void) => (e: Event) => { f((e.target as HTMLInputElement).value); setPagina(1); };
  const limpar = () => { setGrupo(""); setEmail(""); setDe(""); setAte(""); setPagina(1); setLimpezas((n) => n + 1); };
  const paginas = res ? Math.max(1, Math.ceil(res.total / res.por_pagina)) : 1;
  return (
    <div class="pagina auditoria">
      <header><h1>Auditoria<AjudaLink /></h1>
        <p class="sub">{res ? `${num(res.total, 0)} ${res.total === 1 ? "registro" : "registros"} · guardados por 180 dias` : "Carregando…"}</p>
      </header>
      <section class="cartao auditoria-filtros">
        <label>Tipo<select value={grupo} onChange={filtrar(setGrupo)}>{GRUPOS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <label>Email<input type="search" placeholder="Buscar por email" value={email} onInput={filtrar(setEmail)} /></label>
        <div class="campo-rotulo"><span>De</span><CampoData key={`de-${limpezas}`} rotulo="Data inicial" valor={de} max={ate || undefined} onChange={(v) => { setDe(v); setPagina(1); }} /></div>
        <div class="campo-rotulo"><span>Até</span><CampoData key={`ate-${limpezas}`} rotulo="Data final" valor={ate} min={de || undefined} onChange={(v) => { setAte(v); setPagina(1); }} /></div>
        {(grupo || email || de || ate) && <button type="button" class="auditoria-limpar" onClick={limpar}>Limpar filtros</button>}
      </section>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <section class="cartao">
        <div class="rolavel" tabIndex={0} role="region" aria-label="Registros de auditoria"><table><caption class="sr-only">Registros de auditoria</caption>
          <thead><tr><th scope="col">Data</th><th scope="col">Usuário</th><th scope="col" class="opc">Perfil</th><th scope="col">Ação</th><th scope="col">Detalhe</th></tr></thead>
          <tbody>
            {res && !res.itens.length && <tr><td colSpan={5} class="vazio">Nenhum registro com esses filtros.</td></tr>}
            {res?.itens.map((i) => <tr key={i.id}>
              <td>{dataHora(i.criado_em)}</td><td class="quebra">{i.email ?? "Não identificado"}</td><td class="opc">{i.perfil ?? "—"}</td>
              <td><b>{ACOES[i.acao] ?? i.acao}</b></td><td class="quebra">{resumo(i) || "—"}</td>
            </tr>)}
          </tbody>
        </table></div>
        {paginas > 1 && <nav class="auditoria-paginas" aria-label="Páginas da auditoria">
          <button type="button" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</button>
          <span>Página {num(pagina, 0)} de {num(paginas, 0)}</span>
          <button type="button" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>Próxima</button>
        </nav>}
      </section>
    </div>
  );
}
