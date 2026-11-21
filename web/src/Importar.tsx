import { useEffect, useState } from "preact/hooks";
import { api, dataBR, dataHora, enviar, num } from "./api";
import CampoData from "./CampoData";
import ProgressoMotor from "./ProgressoMotor";
import SeletorTerritorio from "./SeletorTerritorio";
import { atualizarMunicipios, idsTerritorio, RECIFE, useMunicipios, type Territorio } from "./territorio";

const FONTES = [
  ["chuvas", "Chuvas", "Estações da APAC"],
  ["clima", "Clima", "Open-Meteo. O histórico entra em fila"],
  ["compesa", "Compesa", "Calendário de abastecimento"],
  ["infodengue", "InfoDengue", "Dengue, chikungunya e zika"],
] as const;
const ROTULO: Record<string, string> = { na_fila: "Na fila", rodando: "Rodando", concluida: "Concluída", concluida_com_erros: "Concluída com erros", falha: "Falha", cancelando: "Cancelando", cancelada: "Cancelada", pendente: "Pendente", sucesso: "Concluída", ignorada: "Ignorada" };
const ATIVOS = ["na_fila", "rodando", "cancelando"];
const hojeLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export default function Importar() {
  const hoje = hojeLocal();
  const municipios = useMunicipios();
  const [territorio, setTerritorio] = useState<Territorio>({ modo: "recife" });
  const [fontes, setFontes] = useState<string[]>(["chuvas", "clima", "compesa", "infodengue"]);
  const [ini, setIni] = useState("2020-01-01");
  const [fim, setFim] = useState(hoje);
  const [lista, setLista] = useState<any[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [det, setDet] = useState<any>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [fila, setFila] = useState<any>(null);

  const carregar = () => api<any[]>("/api/v1/importacoes").then((l) => { setLista(l); setSel((s) => s ?? l[0]?.id ?? null); }).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);
  const carregarFila = () => api("/api/v1/fila-clima").then(setFila).catch(() => {});
  useEffect(() => { carregarFila(); const t = setInterval(carregarFila, 5000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!sel) return;
    let vivo = true, t = 0;
    const ciclo = async () => {
      try {
        const d = await api(`/api/v1/importacoes/${sel}`);
        if (!vivo) return;
        setDet(d);
        if (ATIVOS.includes(d.status)) t = window.setTimeout(ciclo, 1500); else { atualizarMunicipios(); carregar(); }
      } catch (e: any) { if (vivo) setErro(e.message); }
    };
    ciclo();
    return () => { vivo = false; clearTimeout(t); };
  }, [sel]);

  async function iniciar(e: Event) {
    e.preventDefault(); setErro(""); setEnviando(true);
    try {
      const r = await enviar("/api/v1/importacoes", "POST", { ...(territorio.modo === "pe" ? { uf: "PE" } : { municipios: idsTerritorio(territorio, municipios) }), fontes, data_inicial: ini, data_final: fim });
      await carregar(); setSel(r.id);
    } catch (x: any) { setErro(x.message); } finally { setEnviando(false); }
  }
  async function acao(tipo: "cancelar" | "retomar") {
    setErro("");
    try { await enviar(`/api/v1/importacoes/${sel}/${tipo}`, "POST"); const id = sel; setSel(null); await carregar(); setSel(id); }
    catch (x: any) { setErro(x.message); }
  }

  const etapas: any[] = det?.lista ?? [];
  const feitas = etapas.filter((x) => ["sucesso", "falha", "ignorada"].includes(x.status)).length;
  const pct = etapas.length ? Math.round((feitas / etapas.length) * 100) : 0;
  const avisos = [
    fontes.includes("infodengue") && ini >= "2024-03-01" ? "Zika não tem dados de Recife após a semana 7 de 2024." : null,
    territorio.modo === "pe" ? "Pernambuco inteiro é uma carga longa. Comece por um período curto." : null,
    fontes.includes("clima") ? "O histórico de clima entra em fila e roda depois da atualização diária, dentro do limite da Open-Meteo." : null,
    territorio.modo !== "recife" && fontes.includes("clima") ? "Fora de Recife, o clima usa um ponto do modelo por município." : null,
    territorio.modo !== "recife" && fontes.includes("chuvas") ? "Um município com menos de 5 estações automáticas usa as vizinhas já importadas a até 20 km. Sem rede suficiente, o painel usa o modelo." : null,
    fontes.includes("compesa") ? "Serviços da Compesa só existem para a janela recente. Novembro de 2023 não tem calendário." : null,
    fontes.includes("chuvas") && ini < "2024-02-01" && idsTerritorio(territorio, municipios).includes(RECIFE) ? "Antes de 02/2024, a chuva de Recife vem de só 3 estações." : null,
  ].filter(Boolean);

  return (
    <div class="pagina duas">
      <form class="cartao" onSubmit={iniciar}>
        <h1>Importar dados históricos</h1>
        <div class="campo-rotulo"><span>Território</span><SeletorTerritorio valor={territorio} onChange={setTerritorio} municipios={municipios} rotulo="Território da importação" /></div>
        <fieldset><legend>Fontes</legend>
          {FONTES.map(([k, n, d]) => (
            <label class="check" key={k}>
              <input type="checkbox" checked={fontes.includes(k)} onChange={(e) => setFontes((f) => (e.target as HTMLInputElement).checked ? [...f, k] : f.filter((x) => x !== k))} />
              <span><b>{n}</b><small>{d}</small></span>
            </label>
          ))}
        </fieldset>
        <div class="datas">
          <div class="campo-rotulo"><span>Data inicial</span><CampoData rotulo="Data inicial" valor={ini} max={fim} onChange={setIni} /></div>
          <div class="campo-rotulo"><span>Data final</span><CampoData rotulo="Data final" valor={fim} min={ini} max={hoje} onChange={setFim} /></div>
        </div>
        {avisos.length > 0 && <ul class="avisos">{avisos.map((a) => <li key={a!}>{a}</li>)}</ul>}
        {erro && <p class="alerta" role="alert">{erro}</p>}
        <button class="primario" disabled={enviando || !fontes.length}>{enviando ? "Iniciando…" : "Iniciar importação"}</button>
      </form>

      <section class="cartao">
        {!det ? <p class="vazio">Nenhuma importação selecionada.</p> : <>
          <div class="cab">
            <div><h2>Importação #{det.id}</h2><small title={det.municipios?.join(", ")}>{det.municipio} · {dataBR(det.data_inicial)} a {dataBR(det.data_final)}</small></div>
            <span class={`estado ${det.status}`}>{ROTULO[det.status]}</span>
          </div>
          <div class="progresso" role="progressbar" aria-label="Progresso da importação" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>
          <p class="sub">{feitas} de {etapas.length} etapas · {num(det.gravadas, 0)} linhas novas ou alteradas</p>
          <div class="acoes">
            {["na_fila", "rodando"].includes(det.status) && <button onClick={() => acao("cancelar")}>Cancelar</button>}
            {["falha", "concluida_com_erros", "cancelada"].includes(det.status) && <button onClick={() => acao("retomar")}>Tentar novamente</button>}
          </div>
          <div class="rolavel" tabIndex={0} role="region" aria-label="Etapas da importação"><table><thead><tr><th>Etapa</th><th>Status</th><th class="n">Lidas</th><th class="n">Novas</th></tr></thead>
            <tbody>{etapas.map((x) => <tr key={x.id} title={x.mensagem ?? ""}><td>{x.descricao}{x.mensagem && <small class={x.status === "sucesso" ? "aviso-linha" : "erro-linha"}>{x.mensagem}</small>}</td><td><span class={`estado ${x.status}`}>{ROTULO[x.status]}</span></td><td class="n">{num(x.linhas_lidas, 0)}</td><td class="n">{num(x.linhas_gravadas, 0)}</td></tr>)}</tbody>
          </table></div>
          {det.motor_atual && <ProgressoMotor exec={det.motor_atual} />}
          <details><summary>Log da importação</summary><ul class="log">{det.eventos?.map((v: any) => <li key={v.id} class={v.nivel}><time>{dataHora(v.criado_em)}</time> {v.mensagem}</li>)}</ul></details>
        </>}
        {fila && (fila.pendentes > 0 || fila.falhas > 0) && <section class="fila-clima" aria-label="Fila do histórico de clima">
          <div class="cab"><h3>Fila do histórico de clima</h3><span class="estado rodando">{fila.pendentes > 0 ? (fila.diaria_hoje ? "Processando" : "Aguardando a diária") : "Com falhas"}</span></div>
          <div class="progresso" role="progressbar" aria-label="Progresso da fila" aria-valuenow={Math.round(100 * fila.concluidos / Math.max(1, fila.concluidos + fila.pendentes))} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${100 * fila.concluidos / Math.max(1, fila.concluidos + fila.pendentes)}%` }} /></div>
          <p class="sub">{num(fila.concluidos, 0)} blocos prontos · {num(fila.pendentes, 0)} na fila{fila.falhas ? ` · ${num(fila.falhas, 0)} com falha` : ""} · cerca de {num(fila.chamadas_pendentes, 0)} chamadas, {num(fila.dias_estimados, 0)} {Number(fila.dias_estimados) === 1 ? "dia" : "dias"}</p>
          <p class="sub">Hoje: {num(fila.consumo_hoje, 0)} de {num(fila.limite_dia, 0)} chamadas. A atualização diária usa cerca de {num(fila.recorrente_dia, 0)}.</p>
          {fila.aviso && <p class="sub">{fila.aviso}</p>}
          {fila.pendentes > 0 && <div class="acoes"><button onClick={async () => { if (confirm("Cancelar os blocos que ainda estão na fila?")) { await enviar("/api/v1/fila-clima/cancelar", "POST"); carregarFila(); } }}>Cancelar fila</button></div>}
        </section>}
        {lista.length > 0 && <details open><summary>Histórico</summary>
          <ul class="historico">{lista.map((i) => <li key={i.id}><button class={i.id === sel ? "ativo" : ""} onClick={() => setSel(i.id)}><span>#{i.id} · {i.municipio} · {dataBR(i.data_inicial)} a {dataBR(i.data_final)}</span><span class={`estado ${i.status}`}>{ROTULO[i.status]}</span></button></li>)}</ul>
        </details>}
      </section>
    </div>
  );
}
