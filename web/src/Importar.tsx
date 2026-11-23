import { useEffect, useState } from "preact/hooks";
import { api, dataBR, dataHora, enviar, num } from "./api";
import CampoData from "./CampoData";
import ProgressoMotor from "./ProgressoMotor";
import SeletorTerritorio from "./SeletorTerritorio";
import { atualizarMunicipios, idsTerritorio, RECIFE, useMunicipios, type Territorio } from "./territorio";
import { AjudaLink } from "./Dica";

const FONTES = [
  ["chuvas", "Chuvas", "Estações da APAC. Histórico em fila"],
  ["clima", "Clima", "Open-Meteo. O histórico entra em fila"],
  ["compesa", "Compesa", "Calendário de abastecimento. Histórico em fila"],
  ["infodengue", "InfoDengue", "Dengue, chikungunya e zika. Histórico em fila"],
] as const;
const NOMES_FILA: Record<string, string> = { apac: "APAC", openmeteo: "Open-Meteo", compesa: "Compesa", infodengue: "InfoDengue" };
const ROTULO: Record<string, string> = { na_fila: "Na fila", rodando: "Rodando", concluida: "Concluída", concluida_com_erros: "Concluída com erros", falha: "Falha", cancelando: "Cancelando", cancelada: "Cancelada", pendente: "Pendente", sucesso: "Concluída", ignorada: "Ignorada" };
const ATIVOS = ["na_fila", "rodando", "cancelando"];
const filaAtiva = (x: any) => Number(x?.fila?.pendentes ?? 0) + Number(x?.fila?.rodando ?? 0) > 0;
const encerrada = (s: string) => ["concluida", "concluida_com_erros", "sucesso"].includes(s);

// A importação termina ao enfileirar. Enquanto a fila não acabar, os dados ainda não chegaram.
function situacao(x: any): { classe: string; rotulo: string } {
  if (encerrada(x.status) && filaAtiva(x)) return Number(x.fila.rodando) ? { classe: "rodando", rotulo: "Processando fila" } : { classe: "na_fila", rotulo: "Na fila" };
  if (encerrada(x.status) && Number(x.fila?.falhas)) return { classe: "concluida_com_erros", rotulo: "Fila com falhas" };
  if (encerrada(x.status) && Number(x.fila?.cancelados)) return { classe: "concluida_com_erros", rotulo: "Fila cancelada" };
  return { classe: x.status, rotulo: ROTULO[x.status] };
}

function Estado({ item }: { item: any }) {
  const s = situacao(item);
  return <span class={`estado ${s.classe}`}>{s.rotulo}</span>;
}

const hojeLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const NOME_BLOCO: Record<string, string> = { concluido: "Concluído", pendente: "Na fila", rodando: "Em execução", falha: "Falha", cancelado: "Cancelado" };

/** Mostra o que já foi coletado, bloco a bloco. Só busca os dados quando o usuário abre. */
function BlocosFila({ fonte, versao }: { fonte: string; versao: string }) {
  const [aberto, setAberto] = useState(false), [l, setL] = useState<any[] | null>(null), [falhou, setFalhou] = useState(false);
  useEffect(() => { if (!aberto) return; let vivo = true; fetch(`/api/v1/filas/${fonte}/blocos`).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((x) => { if (vivo) { setL(x); setFalhou(false); } }).catch(() => { if (vivo) setFalhou(true); }); return () => { vivo = false; }; }, [aberto, fonte, versao]);
  return <details class="blocos-fila" onToggle={(e) => setAberto((e.target as HTMLDetailsElement).open)}><summary>Ver o que já foi processado</summary>
    {falhou ? <p class="alerta" role="alert">Não foi possível carregar os blocos.</p> : !l ? <p class="sub" role="status">Carregando…</p> : <div class="rolavel" tabIndex={0} role="region" aria-label={`Blocos de ${fonte}`}><table><caption class="sr-only">Blocos da fila</caption><thead><tr><th scope="col">Etapa</th><th scope="col">Período</th><th scope="col">Situação</th><th scope="col" class="n">Linhas</th><th scope="col">Concluído em</th></tr></thead><tbody>{l.map((b) => <tr key={b.id} title={b.mensagem ?? ""}><td>{b.etapa}{Number(b.areas) ? <small class="aviso-linha">{num(b.areas, 0)} áreas</small> : null}</td><td>{dataBR(b.inicio)} a {dataBR(b.fim)}</td><td>{NOME_BLOCO[b.status] ?? b.status}</td><td class="n">{b.status === "concluido" ? num(b.linhas, 0) : "—"}</td><td>{b.finalizado_em ? dataHora(b.finalizado_em) : "—"}</td></tr>)}</tbody></table></div>}
  </details>;
}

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
  const [filas, setFilas] = useState<any[]>([]);
  const [filaClima, setFilaClima] = useState<any>(null);

  const carregar = () => api<any[]>("/api/v1/importacoes").then((l) => { setLista(l); setSel((s) => s ?? l[0]?.id ?? null); }).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);
  const carregarFila = () => { api<any[]>("/api/v1/filas").then(setFilas).catch((e) => setErro(e.message)); api("/api/v1/fila-clima").then(setFilaClima).catch(() => {}); };
  useEffect(() => { carregarFila(); const t = setInterval(carregarFila, 5000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!sel) return;
    let vivo = true, t = 0;
    const ciclo = async () => {
      try {
        const d = await api(`/api/v1/importacoes/${sel}`);
        if (!vivo) return;
        setDet(d);
        if (ATIVOS.includes(d.status)) t = window.setTimeout(ciclo, 1500);
        else if (filaAtiva(d)) { carregar(); t = window.setTimeout(ciclo, 5000); }
        else { atualizarMunicipios(); carregar(); }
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
  const lotes = Number(det?.fila?.total ?? 0);
  const lotesFeitos = Number(det?.fila?.concluidos ?? 0);
  const pct = lotes ? Math.round((lotesFeitos / lotes) * 100) : etapas.length ? Math.round((feitas / etapas.length) * 100) : 0;
  const avisos = [
    fontes.includes("infodengue") && ini >= "2024-03-01" ? "Zika não tem dados de Recife após a semana 7 de 2024." : null,
    territorio.modo === "pe" ? "Pernambuco inteiro é uma carga longa. Comece por um período curto." : null,
    fontes.length ? "O histórico entra em fila, do período mais recente para o mais antigo, após a atualização diária de cada fonte." : null,
    territorio.modo !== "recife" && fontes.includes("clima") ? "Fora de Recife, o clima usa um ponto do modelo por município." : null,
    territorio.modo !== "recife" && fontes.includes("chuvas") ? "Um município com menos de 5 estações automáticas usa as vizinhas já importadas a até 20 km. Sem rede suficiente, o painel usa o modelo." : null,
    fontes.includes("compesa") ? "Serviços da Compesa só existem para a janela recente. Novembro de 2023 não tem calendário." : null,
    fontes.includes("chuvas") && ini < "2024-02-01" && idsTerritorio(territorio, municipios).includes(RECIFE) ? "Antes de 02/2024, a chuva de Recife vem de só 3 estações." : null,
  ].filter(Boolean);

  return (
    <div class="pagina duas">
      <form class="cartao" onSubmit={iniciar}>
        <h1>Importar dados históricos<AjudaLink /></h1>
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
            <Estado item={det} />
          </div>
          <div class="progresso" role="progressbar" aria-label="Progresso da importação" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>
          <p class="sub">{lotes ? `${num(lotesFeitos, 0)} de ${num(lotes, 0)} lotes processados · ${num(det.fila.linhas, 0)} linhas coletadas` : `${feitas} de ${etapas.length} etapas · ${num(det.gravadas, 0)} linhas novas ou alteradas`}</p>
          {filaAtiva(det) && <p class="sub" role="status">Importação registrada. Os dados entram nos painéis quando a fila concluir cada etapa. Acompanhe o ritmo em “Histórico” de cada fonte, logo abaixo.</p>}
          <div class="acoes">
            {["na_fila", "rodando"].includes(det.status) && <button onClick={() => acao("cancelar")}>Cancelar</button>}
            {["falha", "concluida_com_erros", "cancelada"].includes(det.status) && <button onClick={() => acao("retomar")}>Tentar novamente</button>}
          </div>
          <div class="rolavel" tabIndex={0} role="region" aria-label="Etapas da importação"><table><thead><tr><th>Etapa</th><th>Status</th><th class="n">Coletadas</th><th class="n">Novas</th></tr></thead>
            <tbody>{etapas.map((x) => <tr key={x.id} title={x.mensagem ?? ""}><td>{x.descricao}{Number(x.fila?.total) ? <small class="aviso-linha">{num(x.fila.concluidos, 0)} de {num(x.fila.total, 0)} lotes</small> : x.mensagem && <small class={x.status === "sucesso" ? "aviso-linha" : "erro-linha"}>{x.mensagem}</small>}</td><td><Estado item={x} /></td><td class="n">{num(Number(x.fila?.total) ? x.fila.linhas : x.linhas_lidas, 0)}</td><td class="n" title={Number(x.fila?.total) ? "A fila conta as linhas coletadas. A publicação pode inserir ou só confirmar dados que já existiam." : undefined}>{Number(x.fila?.total) ? "—" : num(x.linhas_gravadas, 0)}</td></tr>)}</tbody>
          </table></div>
          {det.motor_atual && <ProgressoMotor exec={det.motor_atual} />}
          <details><summary>Log da importação</summary><ul class="log">{det.eventos?.map((v: any) => <li key={v.id} class={v.nivel}><time>{dataHora(v.criado_em)}</time> {v.mensagem}</li>)}</ul></details>
        </>}
        {filas.map((f) => {
          const total = Number(f.concluidos) + Number(f.pendentes) + Number(f.rodando) + Number(f.falhas);
          const progresso = total ? Math.round(100 * Number(f.concluidos) / total) : 0;
          const ativo = Number(f.pendentes) + Number(f.rodando);
          const status = f.pausa ? "Pausada" : f.rodando ? "Processando" : f.pendentes ? (f.diaria_hoje ? "Aguardando próxima rodada" : "Aguardando a diária") : f.falhas ? "Com falhas" : "Sem pendências";
          const agir = async (acao: "cancelar" | "retomar") => {
            if (acao === "cancelar" && !confirm(`Cancelar os blocos pendentes de ${NOMES_FILA[f.fonte]}? O bloco em execução termina.`)) return;
            setErro("");
            try { await enviar(`/api/v1/filas/${f.fonte}/${acao}`, "POST"); carregarFila(); }
            catch (e: any) { setErro(e.message); }
          };
          return <section class="fila-clima" aria-label={`Fila do histórico ${NOMES_FILA[f.fonte]}`} key={f.fonte}>
            <div class="cab"><h3>Histórico · {NOMES_FILA[f.fonte]}</h3><span class="estado rodando">{status}</span></div>
            {total > 0 && <div class="progresso" role="progressbar" aria-label={`Progresso ${NOMES_FILA[f.fonte]}`} aria-valuenow={progresso} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${progresso}%` }} /></div>}
            <p class="sub">{num(f.concluidos, 0)} concluídos · {num(f.pendentes, 0)} pendentes{f.rodando ? ` · ${num(f.rodando, 0)} em execução` : ""}{f.falhas ? ` · ${num(f.falhas, 0)} com falha` : ""}{f.cancelados ? ` · ${num(f.cancelados, 0)} cancelados` : ""} · {num(f.feitos_hoje, 0)} concluídos hoje</p>
            {f.fonte === "openmeteo" && filaClima ? <p class="sub">Hoje: {num(filaClima.consumo_hoje, 0)} de {num(filaClima.limite_dia, 0)} chamadas · cerca de {num(filaClima.chamadas_pendentes, 0)} chamadas pendentes e {num(filaClima.dias_estimados, 0)} dias estimados.</p>
              : ativo > 0 && <p class="sub">Até {num(f.por_rodada, 0)} {Number(f.por_rodada) === 1 ? "bloco" : "blocos"} por hora · pelo menos {Math.ceil(ativo / Number(f.por_rodada))} horas de processamento, após a diária.</p>}
            {f.pausa && <p class="alerta" role="alert">A Compesa recusou uma consulta e a fila parou para evitar bloqueio. Confira o acesso antes de retomar. Motivo: {f.pausa}</p>}
            {f.fonte === "compesa" && ativo > 0 && <p class="sub">Os dados coletados entram no painel quando todos os blocos da mesma etapa terminarem.</p>}
            {f.aviso && <p class="sub">{f.aviso}</p>}
            {total > 0 && <BlocosFila fonte={f.fonte} versao={`${f.concluidos}-${f.pendentes}-${f.rodando}-${f.falhas}`} />}
            <div class="acoes">{f.pendentes > 0 && <button onClick={() => agir("cancelar")}>Cancelar pendentes</button>}{(f.pausa || f.falhas > 0 || f.cancelados > 0) && <button onClick={() => agir("retomar")}>{f.pausa ? "Retomar" : "Tentar novamente"}</button>}</div>
          </section>;
        })}
        {lista.length > 0 && <details open><summary>Histórico</summary>
          <ul class="historico">{lista.map((i) => <li key={i.id}><button class={i.id === sel ? "ativo" : ""} onClick={() => setSel(i.id)}><span>#{i.id} · {i.municipio} · {dataBR(i.data_inicial)} a {dataBR(i.data_final)}</span><Estado item={i} /></button></li>)}</ul>
        </details>}
      </section>
    </div>
  );
}
