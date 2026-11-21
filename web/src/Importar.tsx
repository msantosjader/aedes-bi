import { useEffect, useState } from "preact/hooks";
import { api, dataBR, dataHora, enviar, num } from "./api";
import CampoData from "./CampoData";
import ProgressoMotor from "./ProgressoMotor";

const FONTES = [
  ["chuvas", "Chuvas", "APAC, estações de Recife"],
  ["clima", "Clima", "Open-Meteo, observado e previsão"],
  ["compesa", "Compesa", "Calendário de abastecimento"],
  ["infodengue", "InfoDengue", "Dengue, chikungunya e zika"],
] as const;
const ROTULO: Record<string, string> = { na_fila: "Na fila", rodando: "Rodando", concluida: "Concluída", concluida_com_erros: "Concluída com erros", falha: "Falha", cancelando: "Cancelando", cancelada: "Cancelada", pendente: "Pendente", sucesso: "Concluída", ignorada: "Ignorada" };
const ATIVOS = ["na_fila", "rodando", "cancelando"];
const hojeLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export default function Importar() {
  const hoje = hojeLocal();
  const [municipios, setMunicipios] = useState<any[]>([]);
  const [municipio, setMunicipio] = useState("2611606");
  const [fontes, setFontes] = useState<string[]>(["chuvas", "clima", "compesa", "infodengue"]);
  const [ini, setIni] = useState("2020-01-01");
  const [fim, setFim] = useState(hoje);
  const [todoEstado, setTodoEstado] = useState(false);
  const [lista, setLista] = useState<any[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [det, setDet] = useState<any>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const carregar = () => api<any[]>("/api/v1/importacoes").then((l) => { setLista(l); setSel((s) => s ?? l[0]?.id ?? null); }).catch((e) => setErro(e.message));
  useEffect(() => { api("/api/v1/municipios").then(setMunicipios).catch((e) => setErro(e.message)); carregar(); }, []);
  useEffect(() => {
    if (!sel) return;
    let vivo = true, t = 0;
    const ciclo = async () => {
      try {
        const d = await api(`/api/v1/importacoes/${sel}`);
        if (!vivo) return;
        setDet(d);
        if (ATIVOS.includes(d.status)) t = window.setTimeout(ciclo, 1500); else carregar();
      } catch (e: any) { if (vivo) setErro(e.message); }
    };
    ciclo();
    return () => { vivo = false; clearTimeout(t); };
  }, [sel]);

  async function iniciar(e: Event) {
    e.preventDefault(); setErro(""); setEnviando(true);
    try {
      const r = await enviar("/api/v1/importacoes", "POST", { municipio, fontes, data_inicial: ini, data_final: fim, abrangencia: todoEstado && fontes.includes("infodengue") ? "uf" : "municipio" });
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
    fontes.includes("infodengue") && ini < "2024-03-01" ? null : fontes.includes("infodengue") ? "Zika não tem dados de Recife após a semana 7 de 2024." : null,
    fontes.includes("compesa") ? "Serviços da Compesa só existem para a janela recente. Novembro de 2023 não tem calendário." : null,
    fontes.includes("chuvas") && ini < "2024-02-01" ? "Antes de 02/2024, a chuva de Recife vem de só 3 estações." : null,
  ].filter(Boolean);

  return (
    <div class="pagina duas">
      <form class="cartao" onSubmit={iniciar}>
        <h1>Importar dados históricos</h1>
        <label>Município
          <select value={municipio} onChange={(e) => setMunicipio((e.target as HTMLSelectElement).value)}>
            {municipios.map((m) => <option key={m.ibge} value={m.ibge}>{m.nome} ({m.uf})</option>)}
          </select>
        </label>
        <fieldset><legend>Fontes</legend>
          {FONTES.map(([k, n, d]) => (
            <label class="check" key={k}>
              <input type="checkbox" checked={fontes.includes(k)} onChange={(e) => setFontes((f) => (e.target as HTMLInputElement).checked ? [...f, k] : f.filter((x) => x !== k))} />
              <span><b>{n}</b><small>{d}</small></span>
            </label>
          ))}
          {fontes.includes("infodengue") && <label class="check sub-opcao"><input type="checkbox" checked={todoEstado} onChange={(e) => setTodoEstado((e.target as HTMLInputElement).checked)} /><span><b>InfoDengue em todo Pernambuco</b><small>185 municípios, para o mapa de Arboviroses</small></span></label>}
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
            <div><h2>Importação #{det.id}</h2><small>{det.municipio} · {dataBR(det.data_inicial)} a {dataBR(det.data_final)}</small></div>
            <span class={`estado ${det.status}`}>{ROTULO[det.status]}</span>
          </div>
          <div class="progresso" role="progressbar" aria-label="Progresso da importação" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>
          <p class="sub">{feitas} de {etapas.length} etapas · {num(det.gravadas, 0)} linhas novas ou alteradas</p>
          <div class="acoes">
            {["na_fila", "rodando"].includes(det.status) && <button onClick={() => acao("cancelar")}>Cancelar</button>}
            {["falha", "concluida_com_erros", "cancelada"].includes(det.status) && <button onClick={() => acao("retomar")}>Tentar novamente</button>}
          </div>
          <div class="rolavel"><table><thead><tr><th>Etapa</th><th>Status</th><th class="n">Lidas</th><th class="n">Novas</th></tr></thead>
            <tbody>{etapas.map((x) => <tr key={x.id} title={x.mensagem ?? ""}><td>{x.descricao}{x.mensagem && <small class="erro-linha">{x.mensagem}</small>}</td><td><span class={`estado ${x.status}`}>{ROTULO[x.status]}</span></td><td class="n">{num(x.linhas_lidas, 0)}</td><td class="n">{num(x.linhas_gravadas, 0)}</td></tr>)}</tbody>
          </table></div>
          {det.motor_atual && <ProgressoMotor exec={det.motor_atual} />}
          <details><summary>Log da importação</summary><ul class="log">{det.eventos?.map((v: any) => <li key={v.id} class={v.nivel}><time>{dataHora(v.criado_em)}</time> {v.mensagem}</li>)}</ul></details>
        </>}
        {lista.length > 0 && <details open><summary>Histórico</summary>
          <ul class="historico">{lista.map((i) => <li key={i.id}><button class={i.id === sel ? "ativo" : ""} onClick={() => setSel(i.id)}><span>#{i.id} · {dataBR(i.data_inicial)} a {dataBR(i.data_final)}</span><span class={`estado ${i.status}`}>{ROTULO[i.status]}</span></button></li>)}</ul>
        </details>}
      </section>
    </div>
  );
}
