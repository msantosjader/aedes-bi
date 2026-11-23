import { useEffect, useRef, useState } from "preact/hooks";
import { api, dataHora, enviar, num } from "./api";
import ProgressoMotor, { nomeEtapa, nomeMotor } from "./ProgressoMotor";
import Dica, { AjudaLink } from "./Dica";

const TOTAL_BLOCOS = 16, NUCLEOS = 4;
const MEDICOES = [["402 mil (hoje)", "9,0 s", "3,9 s", "Postgres"], ["2 milhões", "35,0 s", "21,2 s", "Postgres"], ["4 milhões", "40,6 s", "41,9 s", "Empate"], ["8 milhões", "77,4 s", "85,5 s", "PySpark"]];

function Simulacao() {
  const [passo, setPasso] = useState(-1);
  const timer = useRef<number>();
  const parar = () => clearInterval(timer.current);
  useEffect(() => parar, []);
  const iniciar = () => {
    parar();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setPasso(TOTAL_BLOCOS + NUCLEOS); return; }
    setPasso(0);
    timer.current = window.setInterval(() => setPasso((p) => {
      if (p >= TOTAL_BLOCOS + NUCLEOS) { parar(); return p; }
      return p + 1;
    }), 420);
  };
  const concluidos = Math.max(0, Math.min(TOTAL_BLOCOS, passo - NUCLEOS + 1));
  const emAndamento = passo < 0 ? [] : Array.from({ length: NUCLEOS }, (_, i) => concluidos + i).filter((i) => i < TOTAL_BLOCOS);
  const fim = concluidos >= TOTAL_BLOCOS;
  const texto = passo < 0 ? "Clique em Ver funcionando." : fim ? "Pronto: os resultados foram reunidos em uma única tabela." : `${concluidos} de ${TOTAL_BLOCOS} partes prontas. Quatro núcleos trabalham ao mesmo tempo.`;
  return (
    <div class="simulacao">
      <div class="sim-colunas">
        <div><h3>1. Dividir</h3><p>Os dados são quebrados em partes menores.</p>
          <div class="sim-blocos">{Array.from({ length: TOTAL_BLOCOS }, (_, i) => <b key={i} class={i < concluidos ? "ok" : emAndamento.includes(i) ? "ativo" : ""} />)}</div>
        </div>
        <div><h3>2. Processar em paralelo</h3><p>Cada núcleo calcula uma parte.</p>
          <ul class="sim-nucleos">{Array.from({ length: NUCLEOS }, (_, i) => <li key={i}><span>Núcleo {i + 1}</span><b class={emAndamento[i] !== undefined ? "ativo" : ""}>{emAndamento[i] !== undefined ? `parte ${emAndamento[i] + 1}` : "livre"}</b></li>)}</ul>
        </div>
        <div><h3>3. Juntar</h3><p>Os resultados voltam para uma tabela.</p>
          <div class={`sim-tabela${fim ? " pronta" : ""}`}><strong>{concluidos}/{TOTAL_BLOCOS}</strong><span>partes</span></div>
        </div>
      </div>
      <div class="sim-rodape"><button class="primario" onClick={iniciar}>{passo < 0 ? "▶ Ver funcionando" : "↻ Repetir"}</button><span role="status">{texto}</span></div>
    </div>
  );
}

export default function Processamento() {
  const [d, setD] = useState<any>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const carregar = () => api("/api/v1/processamento").then((x) => { setD(x); setErro(""); return x; }).catch((e) => { setErro(e.message); return null; });

  useEffect(() => {
    let vivo = true, t = 0;
    const ciclo = async () => { const x = await carregar(); if (vivo) t = window.setTimeout(ciclo, x?.atual ? 900 : 4000); };
    ciclo();
    return () => { vivo = false; clearTimeout(t); };
  }, []);

  const ligado = d?.motor === "spark";
  const alternar = async () => {
    setEnviando(true); setErro("");
    try { await enviar("/api/v1/processamento/motor", "PUT", { motor: ligado ? "postgres" : "spark" }); await carregar(); }
    catch (e: any) { setErro(e.message); } finally { setEnviando(false); }
  };
  const processar = async () => {
    setEnviando(true); setErro("");
    try { await enviar("/api/v1/processamento/executar", "POST"); await carregar(); }
    catch (e: any) { setErro(e.message); } finally { setEnviando(false); }
  };
  const exec = d?.atual ?? d?.execucoes?.[0];
  const motorVisual = d?.atual?.motor ?? d?.motor ?? "postgres";

  return (
    <div class="pagina processamento">
      <section class="cartao interruptor">
        <div>
          <h1>Usar PySpark<AjudaLink /></h1>
          <p class="sub">{ligado ? "Ligado. QC e superfície da chuva, abastecimento, clima e InfoDengue usam PySpark." : "Desligado. QC usa Python e as demais etapas usam Postgres, a opção mais rápida para o volume atual."}</p>
          {ligado && d && !d.spark_online && <p class="avisos-linha">O serviço do PySpark está parado. Enquanto isso, o sistema continua em Postgres. Para ligar: <code>docker compose --profile spark up -d worker-spark</code></p>}
        </div>
        <div class="controles">
          <button class={`switch${ligado ? " on" : ""}`} role="switch" aria-checked={ligado} aria-label="Usar PySpark" disabled={!d || enviando} onClick={alternar}><i /><span>{ligado ? "Ligado" : "Desligado"}</span></button>
          <span class={`estado ${d?.spark_online ? "sucesso" : ""}`}>Serviço {d?.spark_online ? "disponível" : "parado"}</span>
          <button disabled={!d || enviando || !!d?.atual} onClick={processar}>{d?.atual ? "Processando…" : "Processar agora"}</button>
        </div>
      </section>
      {erro && <p class="alerta" role="alert">{erro}</p>}

      <section class="cartao">
        <h2>Como os dados chegam ao mapa</h2>
        <ol class="fluxo" aria-label={`Fluxo dos dados usando ${nomeMotor(motorVisual)}`}>
          <li><b>Fontes</b><small>APAC, Open-Meteo, Compesa, InfoDengue</small></li>
          <li><b>Bronze</b><small>Resposta original no RustFS</small></li>
          <li><b>Silver</b><small>Dados limpos e QC</small></li>
          <li class="motores"><b>Motor de cálculo</b>
            <span class={motorVisual === "postgres" ? "ativo" : ""}>Postgres{motorVisual === "postgres" ? " ●" : ""}</span>
            <span class={motorVisual === "spark" ? "ativo" : ""}>PySpark{motorVisual === "spark" ? " ●" : ""}</span>
          </li>
          <li><b>Validação</b><small>Bloqueia carga inválida</small></li>
          <li><b>Gold</b><small>Tabela final</small></li>
          <li><b>Painel</b><small>Mapa e gráficos</small></li>
        </ol>
        <p class="sub">O motor só muda como o cálculo é feito. O resultado e o painel continuam iguais: os motores geraram as mesmas 402.203 linhas na validação da superfície de chuva.</p>
      </section>

      <section class="cartao">
        <h2>O que este interruptor muda</h2>
        <p class="sub">O interruptor vale para o controle de qualidade (QC), a superfície de chuva, as horas diárias da Compesa, o consolidado do InfoDengue e o clima diário. Os resultados sempre voltam ao Postgres, de onde o painel lê.</p>
        <div class="rolavel" tabIndex={0} role="region" aria-label="Tecnologia usada em cada etapa"><table><caption class="sr-only">Tecnologia usada em cada etapa</caption>
          <thead><tr><th scope="col">Etapa</th><th scope="col">Quem executa</th><th scope="col">Muda com o interruptor?</th></tr></thead>
          <tbody>
            <tr><td>Coleta de APAC, Compesa, Open-Meteo e InfoDengue</td><td>Python + Prefect</td><td>Não</td></tr>
            <tr><td><b>Controle de qualidade (QC) da chuva</b> <Dica termo="qc" /></td><td><b>{nomeMotor(motorVisual, "chuva_qc")}</b></td><td><b>Sim</b></td></tr>
            <tr><td><b>Superfície de chuva (401 hexágonos de 500 m por dia)</b></td><td><b>{nomeMotor(motorVisual)}</b></td><td><b>Sim</b></td></tr>
            <tr><td>Horas diárias de abastecimento</td><td><b>{nomeMotor(motorVisual, "abastecimento_gold")}</b></td><td><b>Sim</b></td></tr>
            <tr><td>Clima diário</td><td>{nomeMotor(motorVisual, "clima_gold")}</td><td>Sim</td></tr>
            <tr><td>Consolidado do InfoDengue</td><td>{nomeMotor(motorVisual, "infodengue_gold")}</td><td>Sim</td></tr>
            <tr><td>Indicadores e contexto de ovitrampas</td><td>Postgres</td><td>Não</td></tr>
            <tr><td>Leitura do mapa e dos gráficos</td><td>Postgres + API</td><td>Não</td></tr>
          </tbody></table></div>
      </section>

      <div class="duas-iguais">
        <section class="cartao">
          <h2>O que o PySpark faz</h2>
          <p class="sub">Em vez de fazer uma conta enorme de uma vez, ele divide o trabalho entre vários núcleos ou computadores.</p>
          <Simulacao />
        </section>
        <section class="cartao">
          <h2>Progresso do último processamento</h2>
          {exec ? <ProgressoMotor exec={exec} /> : <p class="vazio">Nenhum processamento registrado. Clique em Processar agora.</p>}
          {d?.execucoes?.length > 0 && <details><summary>Histórico</summary>
            <div class="rolavel" tabIndex={0} role="region" aria-label="Execuções recentes"><table><thead><tr><th>Quando</th><th>Etapa</th><th>Motor</th><th>Status</th><th class="n">Linhas</th><th class="n">Tempo</th></tr></thead>
              <tbody>{d.execucoes.map((x: any) => <tr key={x.id}><td>{dataHora(x.iniciado_em)}</td><td>{nomeEtapa(x.etapa)}</td><td>{nomeMotor(x.motor, x.etapa)}</td><td>{x.status}</td><td class="n">{num(x.linhas, 0)}</td><td class="n">{x.segundos != null ? `${num(x.segundos)} s` : "—"}</td></tr>)}</tbody></table></div>
          </details>}
        </section>
      </div>

      <section class="cartao">
        <h2>Quando vale ligar?</h2>
        <p class="sub">Hoje, deixe desligado. O PySpark passa a compensar por volta de 4 milhões de linhas, como ao incluir vários municípios.</p>
        <div class="rolavel" tabIndex={0} role="region" aria-label="Tempo de processamento por volume"><table><caption class="sr-only">Tempo de processamento por volume</caption>
          <thead><tr><th scope="col">Linhas processadas</th><th scope="col" class="n">PySpark</th><th scope="col" class="n">Postgres</th><th scope="col">Mais rápido</th></tr></thead>
          <tbody>{MEDICOES.map((m) => <tr key={m[0]}><td>{m[0]}</td><td class="n">{m[1]}</td><td class="n">{m[2]}</td><td>{m[3]}</td></tr>)}</tbody></table></div>
      </section>
    </div>
  );
}
