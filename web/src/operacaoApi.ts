export const novoId = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));

export async function chamar<T>(url: string, corpo?: unknown): Promise<T> {
  const r = await fetch(`/api/v1/demo${url}`, corpo === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  if (r.status === 401) location.reload();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? "Não foi possível concluir.");
  return j;
}

export type PessoaOperacao = { id: number; nome: string; matricula: string | null; perfil: string; distritos: number[] };
export type NovoEvento = { id?: string; palheta_id?: number; edl_ponto_id?: number; tipo: string; dados: Record<string, unknown>; ocorrido_em?: string };

/** Envia em lotes. Cada evento tem identificador próprio, então repetir não duplica. */
export async function enviar(eventos: NovoEvento[]) {
  for (let i = 0; i < eventos.length; i += 150) {
    const lote = eventos.slice(i, i + 150).map((e) => ({ ...e, id: e.id ?? novoId(), ocorrido_em: e.ocorrido_em ?? new Date().toISOString() }));
    const r = await chamar<{ resultados: { status: string; motivo?: string }[] }>("/eventos", { eventos: lote });
    const falha = r.resultados.find((x) => x.status === "rejeitado" || x.status === "erro");
    if (falha) throw new Error(falha.motivo ?? "Registro não aceito.");
  }
}

export const mascaraData = (s: string) => { const d = s.replace(/\D/g, "").slice(0, 8); return d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
export const mascaraHora = (s: string) => { const d = s.replace(/\D/g, "").slice(0, 4); return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d; };
export function agoraBR() {
  const p = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Recife", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const v = (t: string) => p.find((x) => x.type === t)!.value;
  return { data: `${v("day")}/${v("month")}/${v("year")}`, hora: `${v("hour")}:${v("minute")}` };
}
/** Data e hora de Recife em ISO. Recusa data inválida ou no futuro. */
export function momentoISO(data: string, hora: string) {
  const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data), h = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hora);
  if (!d || !h) return null;
  const x = new Date(Date.UTC(+d[3], +d[2] - 1, +d[1]));
  if (x.getUTCDate() !== +d[1] || x.getUTCMonth() !== +d[2] - 1) return null;
  const iso = `${d[3]}-${d[2]}-${d[1]}T${h[1]}:${h[2]}:00-03:00`;
  return Date.parse(iso) > Date.now() + 60000 ? null : iso;
}
export const dataHoraBR = (s: string | null) => s ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Recife", dateStyle: "short", timeStyle: "short" }).format(new Date(s)).replace(/\/(\d{2}),/, "/20$1,").replace(",", " às") : "—";
