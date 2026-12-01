import { useEffect, useMemo, useState } from "preact/hooks";
import { pode } from "./acesso";
import { api, num } from "./api";
import { useCicloAbertoDemo } from "./BarraCiclo";
import FaixaCicloAberto from "./FaixaCicloAberto";
import { pedirGuiaIndicadores, useRaioProximidade, useVisual } from "./estado";
import Preparo from "./Preparo";
import Kpi from "./Kpi";
import { ressalvas, subtitulo, titulo, type Prioridade, type ResumoEdl, type ResumoVigilancia } from "./narrativa";
import MapaOvt, { SITUACAO } from "./MapaOvt";
import { formatarVariacao } from "./visual";
import Dica, { AjudaLink } from "./Dica";

const fx = (v: number | string | null) => (v === null ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

/** Início: como vai o ciclo aberto, onde agir segundo o último ciclo publicado e o que preparar. */
export default function VisaoGeral() {
  const [r, setR] = useState<ResumoVigilancia | null>(null);
  const [erro, setErro] = useState("");
  const [foco, setFoco] = useState<Prioridade | null>(null);
  const cicloAbertoDemo = useCicloAbertoDemo();
  const [manutencao, setManutencao] = useState<ResumoEdl["manutencao"] | null>(null);
  const [raioAcao] = useRaioProximidade();
  const { setVisual, setDistrito } = useVisual();
  useEffect(() => { api<ResumoEdl>("/api/v1/edl/resumo").then((x) => setManutencao(x.manutencao)).catch(() => setManutencao(null)); }, []);
  useEffect(() => {
    let vivo = true;
    api<ResumoVigilancia>("/api/v1/vigilancia/resumo").then((x) => { if (vivo) { setR(x); setErro(""); setFoco(null); } }).catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
  }, []); // O Início mostra sempre o último ciclo publicado.
  const hoje = useMemo(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), []);
  if (erro && !r) return <div class="pagina vigilancia"><p class="alerta" role="alert">{erro}</p></div>;
  if (!r) return <div class="pagina vigilancia"><p class="vazio" role="status">Carregando a situação do ciclo…</p></div>;
  const m = r.municipio;
  const serie = r.serie.slice(-12).map((p) => (p.ido === null ? null : Number(p.ido)));
  const focar = (p: Prioridade) => { setVisual("distritos"); setDistrito({ id: p.distrito_id, nome: p.distrito }); setFoco(p); };
  const avisos = ressalvas(r, hoje);
  return (
    <div class="pagina vigilancia inicio">
      <FaixaCicloAberto />
      <section class="inicio-bloco" aria-labelledby="inicio-publicado">
        <header class="vig-topo">
          <div>
            <p class="vig-sobre" id="inicio-publicado">Último ciclo publicado · ciclo {r.ciclo.numero} de {r.ciclo.ano}</p>
            <h1 aria-live="polite">{titulo(r)}<AjudaLink /></h1>
            <p class="vig-sub">{subtitulo(r)}</p>
          </div>
          <a class="inicio-mais" href="#ovitrampas">Ver em Ovitrampas →</a>
        </header>
        {erro && <p class="alerta" role="alert">{erro}</p>}
      <div class="kpi-grade tres">
        <Kpi dica="ido" principal rotulo={`IDO do ciclo ${r.ciclo.numero} de ${r.ciclo.ano}`} valor={m.ido === null ? null : Number(m.ido)} anterior={m.ido_anterior === null ? null : Number(m.ido_anterior)} comparacao="contra o ciclo anterior" subirE="pior" nota={m.variacao_ano_pct === null ? `Sem ciclo ${r.ciclo.numero} de ${r.ciclo.ano - 1} para comparar` : `${Number(m.variacao_ano_pct) > 0 ? "▲" : Number(m.variacao_ano_pct) < 0 ? "▼" : "="} ${formatarVariacao(Number(m.variacao_ano_pct))} contra o ciclo ${r.ciclo.numero} de ${r.ciclo.ano - 1}`} />
        <Kpi dica="elevacao" rotulo="Bairros acima da média há 2 ciclos" valor={r.contagem.sustentada} casas={0} unidade={`de ${r.contagem.bairros - r.contagem.amostra_baixa} avaliados`} aviso={r.contagem.atencao ? `+ ${r.contagem.atencao} com alta neste ciclo` : undefined} />
        <Kpi dica="cobertura" rotulo="Cobertura do ciclo" valor={Number(m.cobertura)} unidade="%" anterior={r.cobertura_anterior === null ? null : Number(r.cobertura_anterior)} comparacao="contra o ciclo anterior" subirE="melhor" emPontos={3} n={m.palhetas} nome_n="palhetas previstas" />
      </div>
        <a class="vig-guia-link" href="#ovitrampas" onClick={pedirGuiaIndicadores}>O que significam IDO e Cobertura →</a>
      <div class="vig-corpo">
        <MapaOvt cicloId={r.ciclo.id} raioAcao={raioAcao} titulo={`Onde o IDO está mais alto · ciclo ${r.ciclo.numero} de ${r.ciclo.ano}`} foco={foco} onLimparFoco={() => setFoco(null)} />
        <section class="cartao vig-prioridades" aria-label="Bairros prioritários">
          <h2>{r.prioridades.length ? "Onde agir primeiro" : "Nenhum bairro exige prioridade"}</h2>
          <small>IDO do ciclo comparado à média dos 6 ciclos anteriores do próprio bairro. Entra quem fica 25% ou mais acima dessa média<Dica termo="elevacao" /></small>
          {r.prioridades.length > 0 && <ol>{r.prioridades.map((p) => <li key={p.id} class={`${p.situacao}${foco?.id === p.id ? " selecionado" : ""}`}><button type="button" onClick={() => focar(p)} aria-label={`${p.nome}, ${p.distrito}. ${SITUACAO[p.situacao]}. IDO ${num(p.ido)}, média dos 6 ciclos anteriores ${num(p.media_6, 0)}, ${formatarVariacao(Number(p.acima_media_pct), 0)}. Mostrar no mapa.`}>
            <span class="nome"><b>{p.nome}</b><small>{p.distrito} · {num(p.examinadas, 0)} palhetas</small></span>
            <span class="selo-situacao"><i aria-hidden="true">{p.situacao === "sustentada" ? "▲▲" : "▲"}</i> {SITUACAO[p.situacao]}</span>
            <span class="numero"><b><small>IDO </small>{num(p.ido, 0)}</b><small>média {num(p.media_6, 0)} · {formatarVariacao(Number(p.acima_media_pct), 0)}</small></span>
          </button></li>)}</ol>}
        </section>
      </div>
        <details class="cartao inicio-limites"><summary>Próximos passos e limites desta análise</summary><div class="vig-duas iguais"><div><h3>O que fazer com isso</h3><ul class="vig-lista"><li><b>Agir:</b> inspecionar os bairros prioritários e intensificar as ações em raio de 200 m (Nota Técnica nº 3/2025, item 4.29).</li><li><b>Acompanhar:</b> o bairro sai da prioridade quando o IDO volta a menos de 25% acima da própria média recente.</li></ul></div><div><h3>Antes de concluir</h3><ul class="vig-lista">{avisos.map((a) => <li key={a}>{a}</li>)}<li>Palhetas recuperadas ficam fora do cálculo, por isso o IDO pode diferir dos resumos da GEVACZ.</li></ul></div></div></details>
      </section>
      <section class="inicio-bloco" aria-label="Preparar a equipe">
        <h2 class="inicio-titulo">Preparar a equipe</h2>
        <Preparo />
        <section class="cartao preparo-operacao"><h2>Pontos de atenção do último ciclo</h2><div class="preparo-operacao-grade"><div><h3>Contagens do ciclo {r.ciclo.numero} de {r.ciclo.ano}</h3>{r.dificuldades?.length ? <><p>Mais registros de sem acesso ou extravio:</p><ul>{r.dificuldades.map((d) => <li key={d.nome}><b>{d.nome}</b> · {d.distrito}: {num(d.sem_acesso, 0)} sem acesso, {num(d.extraviadas, 0)} extraviadas <small>de {num(d.palhetas, 0)} palhetas</small></li>)}</ul><small>Ordenado pela quantidade; não inclui recuperadas ou registros sem informação.</small></> : <p>Não há registros de sem acesso ou extravio neste ciclo.</p>}<a href="#historico">Ver histórico dos ciclos →</a></div><div><h3>Manutenção EDL</h3>{manutencao ? <><p>{manutencao.prazo_dias !== null && <><b>{num(manutencao.atrasada ?? 0, 0)}</b> acima do prazo de {manutencao.prazo_dias} dias · </>}<b>{num(manutencao.com_registro, 0)}</b> com visita registrada · <b>{num(manutencao.sem_registro, 0)}</b> sem registro.</p><small>Dados oficiais disponíveis; sem registro não significa que a visita não ocorreu.</small></> : <p>Dados de manutenção indisponíveis.</p>}<a href="#edls">Ver painel de EDLs →</a>{cicloAbertoDemo && pode("edl", "edl_ver") && <> · <a href="#manutencao">Manutenção de EDLs →</a></>}</div></div></section>
      </section>
      <p class="fonte">Fonte: planilhas da GEVACZ · ciclo na versão {r.ciclo.versao} · IPO {fx(m.ipo)}% · IDV {fx(m.idv)}.</p>
    </div>
  );
}
