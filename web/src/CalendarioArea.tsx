import { useEffect, useState } from "preact/hooks";
import { api, dataBR, num } from "./api";

const SEMANA = [["Do", "Domingo"], ["Se", "Segunda"], ["Te", "Terça"], ["Qa", "Quarta"], ["Qi", "Quinta"], ["Sx", "Sexta"], ["Sa", "Sábado"]];
const LEGENDA = [["total", "24 h"], ["parcial", "Parcial"], ["sem", "Sem água"], ["man", "Manutenção"], ["pend", "Não publicado"]];

function classe(l?: any) {
  if (l?.horas == null) return "pend";
  if (l.manutencao) return "man";
  return l.horas === 0 ? "sem" : l.horas >= 23.9 ? "total" : "parcial";
}

function descricao(l?: any) {
  if (l?.horas == null) return "calendário não publicado";
  const base = l.horas === 0 ? "sem água" : `${num(l.horas)} h com água`;
  return l.manutencao ? `${base}, manutenção${l.natureza ? ` (${l.natureza})` : ""}` : base;
}

/** Reproduz o calendário mensal da Compesa para a área, com as horas de cada dia. */
export default function CalendarioArea({ areaId, dia }: { areaId: string; dia: string }) {
  const mes = dia.slice(0, 7);
  const [ano, m] = mes.split("-").map(Number);
  const total = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  const chave = `${areaId}/${mes}`;
  const [resultado, setResultado] = useState<{ chave: string; linhas: Record<string, any> } | null>(null);
  const linhas = resultado?.chave === chave ? resultado.linhas : undefined;

  useEffect(() => {
    let vivo = true;
    api<any>(`/api/v1/serie/area/${encodeURIComponent(areaId)}?de=${mes}-01&ate=${mes}-${String(total).padStart(2, "0")}`)
      .then((r) => vivo && setResultado({ chave, linhas: Object.fromEntries(r.linhas.map((l: any) => [l.data, l])) })).catch(() => {});
    return () => { vivo = false; };
  }, [areaId, mes]);

  const inicio = new Date(Date.UTC(ano, m - 1, 1)).getUTCDay();
  const celulas: (number | null)[] = [...Array(inicio).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
  while (celulas.length % 7) celulas.push(null);
  const semanas = Array.from({ length: celulas.length / 7 }, (_, i) => celulas.slice(i * 7, i * 7 + 7));
  const titulo = new Date(Date.UTC(ano, m - 1, 1)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).replace(" de ", " ");

  return (
    <div class="cal-area">
      <table>
        <caption>{titulo[0].toUpperCase() + titulo.slice(1)}</caption>
        <thead><tr>{SEMANA.map(([c, n]) => <th key={c} scope="col"><abbr title={n}>{c}</abbr></th>)}</tr></thead>
        <tbody>{semanas.map((s, i) => <tr key={i}>{s.map((d, j) => {
          if (d === null) return <td key={j} />;
          const data = `${mes}-${String(d).padStart(2, "0")}`, l = linhas?.[data];
          return <td key={j} class={`cal-${classe(l)}${data === dia ? " cal-hoje" : ""}`} title={`${dataBR(data)}: ${descricao(l)}`} aria-current={data === dia ? "date" : undefined}>
            <b>{d}</b><small>{l?.horas == null ? "—" : `${num(l.horas, 0)}h`}</small>
          </td>;
        })}</tr>)}</tbody>
      </table>
      <ul>{LEGENDA.map(([c, n]) => <li key={c}><i class={`cal-${c}`} />{n}</li>)}</ul>
    </div>
  );
}
