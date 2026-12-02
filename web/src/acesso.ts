export type Sessao = { distritos_limitados: string[] | null; pessoa: { id: number; nome: string } | null; usuario_id: number; nome: string; email: string; perfil: string; capacidades: string[]; admin_real: boolean; alterna_visao: boolean; visitante: boolean; painel_so_leitura?: boolean; mascarado: boolean; sem_login: boolean };

let atual: Sessao | null = null;

export const sessao = () => atual;

/** A tela só esconde o que o perfil não usa. A permissão de verdade é conferida no servidor. */
export const pessoaAtualId = () => atual?.pessoa?.id ?? atual?.usuario_id;
export const nomeAtual = () => atual?.pessoa?.nome ?? atual?.nome;

export const pode = (...c: string[]) => !!atual && c.some((x) => atual!.capacidades.includes(x));

export async function carregarSessao(): Promise<Sessao | null> {
  const r = await fetch("/api/v1/auth/sessao", { cache: "no-store" });
  if (r.status === 401) { atual = null; return null; }
  if (!r.ok) throw new Error("Não foi possível verificar o acesso.");
  atual = await r.json();
  return atual;
}

async function enviarAcesso(url: string, method: string, corpo?: unknown) {
  const r = await fetch(`/api/v1/auth/${url}`, { method, headers: { "Content-Type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    throw new Error(j?.erro ?? "Não foi possível concluir.");
  }
  return r.json().catch(() => ({}));
}

export const pedirAcesso = (email: string) => enviarAcesso("pedir", "POST", { email });
export const entrarComToken = (token: string) => enviarAcesso("entrar", "POST", { token });
export const entrarComCodigo = (email: string, codigo: string) => enviarAcesso("entrar", "POST", { email, codigo });
/** Só a conta administradora alterna, e o servidor confere. */
export const alternarVisao = (visao: "administrador" | "gestor") => enviarAcesso("perfil", "PUT", { visao });
export type Visitante = { ativo: boolean; ate?: string };
export const estadoVisitante = async (): Promise<Visitante> => { const r = await fetch("/api/v1/auth/visitante", { cache: "no-store" }); if (!r.ok) throw new Error("Não foi possível verificar o modo de demonstração."); return r.json(); };
export const entrarComoVisitante = () => enviarAcesso("visitante", "POST");
/** Só a conta administradora, e o servidor confere. */
export const definirVisitante = (ativo: boolean): Promise<Visitante> => enviarAcesso("visitante", "PUT", { ativo });
export const sair = () => enviarAcesso("sair", "POST");
