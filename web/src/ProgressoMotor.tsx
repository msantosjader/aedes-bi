import { num } from "./api";

const etapasPython = new Set(["chuva_qc", "infodengue_gold"]);
const nomesEtapa: Record<string, string> = {
  abastecimento_gold: "Horas diárias da Compesa",
  chuva_qc: "QC da chuva",
  clima_gold: "Clima diário",
  infodengue_gold: "Consolidado do InfoDengue",
  ovitrampas_gold: "Indicadores de ovitrampas",
};

export const nomeMotor = (m: string, etapa = "") => (m === "spark" ? "PySpark" : etapasPython.has(etapa) ? "Python" : "Postgres");
export const nomeEtapa = (e = "") => nomesEtapa[e] ?? "Superfície de chuva";

export default function ProgressoMotor({ exec }: { exec: any }) {
  if (!exec) return null;
  const n = exec.fases.length;
  const feitas = exec.status === "sucesso" ? n : exec.fase_indice;
  const parcial = exec.status === "rodando" && exec.tarefas_total ? exec.tarefas_ok / exec.tarefas_total : 0;
  const pct = Math.round(((feitas + parcial) / n) * 100);
  const blocos = Math.min(exec.tarefas_total, 64);
  const prontos = exec.tarefas_total ? Math.round((exec.tarefas_ok / exec.tarefas_total) * blocos) : 0;
  return (
    <section class="prog-motor" aria-label={`Progresso de ${nomeEtapa(exec.etapa)} com ${nomeMotor(exec.motor, exec.etapa)}`}>
      <div class="cab">
        <strong>{nomeEtapa(exec.etapa)} com {nomeMotor(exec.motor, exec.etapa)}</strong>
        <span class={`estado ${exec.status}`}>{exec.status === "rodando" ? "Rodando" : exec.status === "sucesso" ? "Concluído" : "Falha"}</span>
      </div>
      {exec.motor !== exec.motor_solicitado && <p class="avisos-linha">PySpark indisponível. O processamento continuou em {nomeMotor("postgres", exec.etapa)}{exec.mensagem ? `: ${exec.mensagem}` : ""}.</p>}
      <div class="progresso" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso total"><div style={{ width: `${pct}%` }} /></div>
      <ol class="fases">
        {exec.fases.map((f: string, i: number) => {
          const estado = exec.status === "sucesso" || i < exec.fase_indice ? "feita" : i === exec.fase_indice ? (exec.status === "falha" ? "erro" : "atual") : "";
          return <li key={f} class={estado}><i aria-hidden="true">{estado === "feita" ? "✓" : estado === "erro" ? "✕" : i + 1}</i><span>{f}</span></li>;
        })}
      </ol>
      {exec.status === "rodando" && exec.tarefas_total > 0 && <div class="tarefas-vivo">
        <small>{num(exec.tarefas_ok, 0)} de {num(exec.tarefas_total, 0)} tarefas paralelas</small>
        <div class="grade-tarefas" aria-hidden="true">{Array.from({ length: blocos }, (_, i) => <b key={i} class={i < prontos ? "ok" : ""} />)}</div>
      </div>}
      {exec.status === "sucesso" && <p class="sub">{num(exec.linhas, 0)} linhas em {num(exec.segundos)} s</p>}
      {exec.status === "falha" && <p class="alerta" role="alert">{exec.mensagem}</p>}
    </section>
  );
}
