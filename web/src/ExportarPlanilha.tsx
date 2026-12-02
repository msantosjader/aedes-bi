import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "./api";

type CicloExportavel = { ano: number; ciclo: number; fonte: "oficial" | "app" };

/** Baixa as palhetas no modelo da planilha de digitação da GEVACZ, por ano ou por ciclo. */
export default function ExportarPlanilha() {
  const [ciclos, setCiclos] = useState<CicloExportavel[] | null>(null), [erro, setErro] = useState("");
  const [ano, setAno] = useState(0), [ciclo, setCiclo] = useState(0);
  useEffect(() => { api<CicloExportavel[]>("/api/v1/exportar/ciclos").then((l) => { setCiclos(l); if (l.length) setAno(l[0].ano); }).catch(() => setErro("Não foi possível listar os ciclos.")); }, []);
  const anos = useMemo(() => [...new Set((ciclos ?? []).map((c) => c.ano))], [ciclos]);
  const doAno = (ciclos ?? []).filter((c) => c.ano === ano);
  const href = `/api/v1/exportar/ovitrampas.xlsx?ano=${ano}${ciclo ? `&ciclo=${ciclo}` : ""}`;
  return <section class="cartao exportar-planilha"><div class="op-cab"><div><h2>Exportar planilha</h2><small>Mesmo modelo da planilha de digitação da GEVACZ: uma linha por palheta e ciclo. Inclui o ciclo em andamento no app.</small></div></div>
    {erro ? <p class="alerta" role="alert">{erro}</p> : !ciclos ? <p class="vazio" role="status">Carregando…</p> : !ciclos.length ? <p class="vazio">Não há palhetas para exportar.</p> :
      <div class="exportar-linha">
        <label>Ano<select value={ano} onChange={(e) => { setAno(Number((e.target as HTMLSelectElement).value)); setCiclo(0); }}>{anos.map((a) => <option key={a} value={a}>{a}</option>)}</select></label>
        <label>Ciclo<select value={ciclo} onChange={(e) => setCiclo(Number((e.target as HTMLSelectElement).value))}><option value={0}>Todos</option>{doAno.map((c) => <option key={c.ciclo} value={c.ciclo}>{c.ciclo}{c.fonte === "app" ? " (app)" : ""}</option>)}</select></label>
        <a class="botao primario" href={href} download>Baixar Excel</a>
      </div>}
  </section>;
}
