import { render } from "preact";
import { lazy, Suspense } from "preact/compat";
import { useEffect, useRef, useState } from "preact/hooks";
import { carregarSessao, escolherPerfil, pode, sair, type Sessao } from "./acesso";
import { api, inicioSemana, type MetaAnalise } from "./api";
import { definirDia } from "./estado";
import LinhaTempo from "./LinhaTempo";
import Dica from "./Dica";
import { EscolherPerfil, Login } from "./Login";
import SeletorTerritorio from "./SeletorTerritorio";
import { consultaTerritorio, useMunicipios, useTerritorio, type FonteCobertura } from "./territorio";
import { alternarTema, useTema } from "./tema";
import "./style.css";

const Mapa = lazy(() => import("./Mapa"));
const Clima = lazy(() => import("./Clima"));
const VisaoGeral = lazy(() => import("./VisaoGeral"));
const Ovitrampas = lazy(() => import("./Ovitrampas"));
const Operacao = lazy(() => import("./Operacao"));
const Edls = lazy(() => import("./Edls"));
const Arboviroses = lazy(() => import("./Arboviroses"));
const Administracao = lazy(() => import("./Administracao"));
const Importar = lazy(() => import("./Importar"));
const Dados = lazy(() => import("./Dados"));
const Arquivos = lazy(() => import("./Arquivos"));
const Processamento = lazy(() => import("./Processamento"));
const Qualidade = lazy(() => import("./Qualidade"));
const Acessos = lazy(() => import("./Acessos"));
const Auditoria = lazy(() => import("./Auditoria"));
const Prefect = lazy(() => import("./FerramentaSistema").then((m) => ({ default: m.Prefect })));
const PySpark = lazy(() => import("./FerramentaSistema").then((m) => ({ default: m.PySpark })));
const Pessoas = lazy(() => import("./Pessoas"));
const CadastroPontos = lazy(() => import("./CadastroPontos"));
const OperacaoDemo = lazy(() => import("./OperacaoDemo"));
const Ajuda = lazy(() => import("./Ajuda"));

const ANALISE = [["visao", "Início"], ["ovitrampas", "Ovitrampas"], ["edls", "EDLs"], ["clima", "Clima e água"], ["infodengue", "InfoDengue"]] as const;
const PAINEIS = ANALISE.slice(1);
const GRUPOS_MENU = [["Vigilância", PAINEIS.slice(0, 2)], ["Contexto", PAINEIS.slice(2)]] as const;
const ABAS_CLIMA = [["clima", "Resumo"], ["chuva", "Chuva"], ["temperatura", "Temperatura"], ["abastecimento", "Abastecimento"]] as const;
const ADMIN = [["importar", "Importar", Importar], ["arquivos", "Arquivos", Arquivos], ["dados", "Dados", Dados], ["qualidade", "Qualidade", Qualidade], ["processamento", "Processamento", Processamento], ["prefect", "Prefect", Prefect], ["pyspark", "PySpark", PySpark], ["acessos", "Acessos", Acessos], ["auditoria", "Auditoria", Auditoria]] as const;
const CADASTROS = [["pessoas", "Pessoas"], ["cadastro-ovt", "Ovitrampas"], ["cadastro-edl", "EDLs"]] as const;
const TRABALHO = [["painel", "Painel do ciclo"], ["ciclos", "Ciclos"], ["rotas", "Rotas"], ["historico", "Histórico"], ["digitar", "Digitar fichas"], ["apoio", "Recebimento"], ["recebimento", "Recebimento"], ["laboratorio", "Laboratório"], ["conferencia", "Conferência"], ["pendencias", "Pendências"], ["manutencao", "Manutenção de EDLs"]] as const;
const SECOES_PAINEL = ["painel", "pendencias", "rotas", "ciclos", "historico"];
const SECOES_RECEBIMENTO = ["apoio", "recebimento"];
const SECOES_LAB = ["laboratorio", "conferencia"];
const VALIDAS: string[] = [...ANALISE.map((a) => a[0]), "chuva", "temperatura", "abastecimento", ...TRABALHO.map((a) => a[0]), "administracao", ...ADMIN.map((a) => a[0]), ...CADASTROS.map((a) => a[0]), "cadastro", "ajuda"];
const lerAba = () => {
  const [pedido, secao] = location.hash.slice(1).split("/");
  if (pedido === "cadastro-pontos") return secao === "edl" ? "cadastro-edl" : "cadastro-ovt";
  // Endereços antigos continuam abrindo a tela que absorveu cada página.
  const h = pedido === "arboviroses" ? "infodengue" : pedido === "operacao" ? "historico" : pedido === "relacoes" ? "visao" : pedido;
  return VALIDAS.includes(h) ? h : "";
};

const CAP_TELA: Record<string, string[]> = { painel: ["operacao_ver"], ciclos: ["ciclos"], historico: ["operacao_ver", "ciclos", "paineis"], rotas: ["rotas", "rotas_ver"], digitar: ["digitar"], apoio: ["apoio"], recebimento: ["laboratorio"], laboratorio: ["laboratorio", "conferencia", "conferencia_ver"], conferencia: ["conferencia", "conferencia_ver"], pendencias: ["pendencias", "pendencias_ver"], manutencao: ["edl", "edl_ver"], administracao: ["sistema_ver"], cadastro: ["pessoas", "sistema_real"], pessoas: ["pessoas"], acessos: ["sistema_real"], auditoria: ["sistema_real"], prefect: ["sistema_real"], pyspark: ["sistema_real"], "cadastro-ovt": ["sistema_real"], "cadastro-edl": ["sistema_real"], importar: ["sistema_ver"], dados: ["sistema_real"], arquivos: ["sistema_real"], processamento: ["sistema_ver"], qualidade: ["sistema_ver"] };
const podeTela = (k: string) => k === "ajuda" || pode(...(CAP_TELA[k] ?? ["paineis"]));
// Cada perfil começa na própria tarefa. Quem analisa começa no Início.
const INICIO_PERFIL: Record<string, string[]> = { supervisor: ["painel"], apoio: ["digitar", "apoio"], laboratorio: ["recebimento", "laboratorio"], agente: ["painel"] };
const primeiraTela = (perfil?: string) => [...(INICIO_PERFIL[perfil ?? ""] ?? []), ...VALIDAS].find(podeTela) ?? "visao";

function BotaoTema() {
  const tema = useTema();
  const proximo = tema === "escuro" ? "claro" : "escuro";
  return (
    <button class="botao-tema" aria-label={`Ativar modo ${proximo}`} title={`Ativar modo ${proximo}`} onClick={alternarTema}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        {tema === "escuro" ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></> : <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />}
      </svg>
    </button>
  );
}

const ICONES: Record<string, string> = {
  relacoes: "M5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6.5 15.5l4-2.5M13.5 11l4-3.5",
  painel: "M4 20V10M10 20V4M16 20v-7M21 20H3",
  cadastro: "M9 5H5v16h14V5h-4M9 3h6v4H9zM8 12h8M8 16h8",
  recebimento: "M4 8l8-5 8 5v10l-8 4-8-4zM4 8l8 4 8-4M12 12v10",
  manutencao: "M12 3l9 9-9 9-9-9zM12 8v4l3 2",
  rotas: "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7",
  digitar: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4M13 20h7",
  ciclos: "M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5",
  laboratorio: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 15h8",
  conferencia: "M9 11l2 2 4-4M6 3h12v18H6z",
  pendencias: "M12 8v5M12 16.5v.5M10.3 4L3 17a2 2 0 0 0 1.7 3h14.6a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z",
  administracao: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  visao: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  ovitrampas: "M7 9h10l-1 11H8zM5 9h14M10 9V6a2 2 0 0 1 4 0v3M10 14h4",
  operacao: "M4 6h10M18 6h2M4 12h3M11 12h9M4 18h12M20 18h0M14 4v4M7 10v4M16 16v4",
  edls: "M12 3l9 9-9 9-9-9zM12 8v8M8 12h8",
  chuva: "M7 16a4 4 0 0 1 .5-8 5.5 5.5 0 0 1 10.6 1.5A3.5 3.5 0 0 1 17 16M9 19l-1 2M13 18l-1 3M17 19l-1 2",
  clima: "M7 16a4 4 0 0 1 .5-8 5.5 5.5 0 0 1 10.6 1.5A3.5 3.5 0 0 1 17 16M9 19l-1 2M13 18l-1 3M17 19l-1 2",
  temperatura: "M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z",
  abastecimento: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  infodengue: "M3 12h4l3-8 4 16 3-8h4",
  importar: "M12 4v11M7 10l5 5 5-5M4 20h16",
  dados: "M4 5h16v14H4zM4 10h16M10 10v9",
  arquivos: "M3 7h6l2 2h10v10H3z",
  processamento: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  pessoas: "M16 20v-2a4 4 0 0 0-8 0v2M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M20 20v-1a3 3 0 0 0-3-3M4 20v-1a3 3 0 0 1 3-3",
  ajuda: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 17v.01",
  qualidade: "M12 3l8 3v6c0 4.5-3.2 7.5-8 9-4.8-1.5-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5",
};
const CHAVE_MENU = "aedes.menu";

type Contadores = { pendencias: number; conferencia: number; acessos: number };
/** Números do menu: o que pede ação agora. Falha de rede só esconde o contador. */
function useContadores(temDemo: boolean, aba: string): Contadores {
  const [c, setC] = useState<Contadores>({ pendencias: 0, conferencia: 0, acessos: 0 });
  useEffect(() => {
    let vivo = true;
    const carregar = async () => {
      const ler = <T,>(url: string) => fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);
      const [estado, rec, acessos] = await Promise.all([
        temDemo && pode("pendencias", "pendencias_ver", "conferencia", "conferencia_ver") ? ler<{ ciclos: { status: string; conflitos: number; enderecos?: number; atipicas_sem_conferir: number }[] }>("/api/v1/demo/estado") : null,
        temDemo && pode("pendencias", "pendencias_ver") ? ler<{ pendentes: unknown[] }>("/api/v1/demo/recuperacoes") : null,
        pode("sistema_real") ? ler<{ situacao: string }[]>("/api/v1/acessos") : null,
      ]);
      if (!vivo) return;
      const aberto = estado?.ciclos.find((x) => x.status === "aberto");
      setC({
        pendencias: pode("pendencias", "pendencias_ver") ? (aberto?.conflitos ?? 0) + (aberto?.enderecos ?? 0) + (rec?.pendentes.length ?? 0) : 0,
        conferencia: pode("conferencia", "conferencia_ver") ? aberto?.atipicas_sem_conferir ?? 0 : 0,
        acessos: acessos?.filter((x) => x.situacao === "pendente").length ?? 0,
      });
    };
    carregar();
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 60000);
    return () => { vivo = false; clearInterval(t); };
  }, [temDemo, aba]);
  return c;
}
const Icone = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d={d} /></svg>;

function App({ s }: { s: Sessao }) {
  const [abaPedida, setAba] = useState(lerAba);
  const [temDemo, setTemDemo] = useState(false);
  useEffect(() => { fetch("/api/v1/demo/estado").then((r) => setTemDemo(r.ok)).catch(() => setTemDemo(false)); }, []);
  const telaPainel = SECOES_PAINEL.find(podeTela);
  const telaCadastro = CADASTROS.find(([k]) => podeTela(k))?.[0];
  const telaRecebimento = SECOES_RECEBIMENTO.find(podeTela);
  const telaLab = SECOES_LAB.find(podeTela);
  const destino = abaPedida === "cadastro" ? telaCadastro : abaPedida === "painel" ? telaPainel :
    abaPedida === "laboratorio" && !pode("laboratorio") && pode("conferencia", "conferencia_ver") ? "conferencia" : abaPedida;
  const contadores = useContadores(temDemo, abaPedida);
  const aba = destino && podeTela(destino) ? destino : primeiraTela(s.perfil);
  const [meta, setMeta] = useState<MetaAnalise | null>(null);
  const [erroMeta, setErroMeta] = useState("");
  const [recolhido, setRecolhido] = useState(() => { try { return localStorage.getItem(CHAVE_MENU) === "recolhido"; } catch { return false; } });
  const [gaveta, setGaveta] = useState(false);
  const abrir = useRef<HTMLButtonElement>(null);
  const fechar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const f = () => { setAba(lerAba()); setGaveta(false); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  useEffect(() => {
    if (!gaveta) return;
    fechar.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { setGaveta(false); abrir.current?.focus(); } };
    addEventListener("keydown", tecla);
    return () => removeEventListener("keydown", tecla);
  }, [gaveta]);
  const alternar = () => setRecolhido((r) => {
    try { localStorage.setItem(CHAVE_MENU, r ? "expandido" : "recolhido"); } catch { /* preferência opcional */ }
    return !r;
  });
  const secaoAdmin = ADMIN.find((a) => a[0] === aba);
  const secaoCadastro = CADASTROS.find((a) => a[0] === aba);
  const mostrarOperacao = temDemo && (TRABALHO.some(([k]) => podeTela(k)) || pode("campo"));
  const emClima = ABAS_CLIMA.some(([k]) => k === aba);
  const emPainel = PAINEIS.some((a) => a[0] === aba) || emClima;
  const comLinhaTempo = emPainel && aba !== "ovitrampas" && aba !== "edls";
  const infodengue = aba === "infodengue";
  const compesa = aba === "abastecimento";
  const [territorio, setTerritorio] = useTerritorio();
  const municipios = useMunicipios();
  const consulta = consultaTerritorio(territorio);
  const cobertura: Record<string, FonteCobertura> = { clima: "clima", chuva: "chuvas", temperatura: "clima", abastecimento: "compesa", infodengue: "infodengue" };
  useEffect(() => {
    if (!comLinhaTempo) return;
    let vivo = true;
    api<MetaAnalise>(`/api/v1/meta?${consulta}`).then((dados) => {
      if (!vivo) return;
      setMeta(dados);
      setErroMeta("");
      definirDia((dia) => dia || dados.hoje);
    }).catch((e) => { if (vivo) setErroMeta(e.message); });
    return () => { vivo = false; };
  }, [comLinhaTempo, consulta]);
  const semanaAtiva = meta && (meta.infodengue_ultima_semana ?? inicioSemana(meta.hoje));
  const max = infodengue ? semanaAtiva : meta?.max;
  const min = infodengue ? meta?.infodengue_inicio ?? semanaAtiva : meta?.min;
  const atual = aba === "ajuda" ? "Ajuda" : aba === "administracao" ? "Administração" : secaoCadastro ? "Cadastro" : emClima ? "Clima e água" : SECOES_PAINEL.includes(aba) ? "Painel do ciclo" : SECOES_LAB.includes(aba) ? "Laboratório" : [...ANALISE, ...TRABALHO, ...ADMIN].find((a) => a[0] === aba)?.[1] ?? "Início";
  const item = (k: string, n: string, classe = "", ativo = k === aba, href = k, contador = 0, icone = k) => (
    <a key={k} href={`#${href}`} class={`${classe}${ativo ? " ativa" : ""}`} title={recolhido ? (contador ? `${n} (${contador})` : n) : undefined} aria-current={ativo ? "page" : undefined}>
      <Icone d={ICONES[icone]} /><span class="rotulo">{n}</span>{contador > 0 && <span class="menu-contador" aria-label={`${contador} ${contador === 1 ? "pendente" : "pendentes"}`}>{contador}</span>}
    </a>
  );
  const Tela = secaoAdmin?.[2] as any;
  return (
    <div class={`app${recolhido ? " recolhido" : ""}${gaveta ? " gaveta" : ""}`}>
      <aside class="lateral" aria-label="Menu principal">
        <div class="lateral-topo">
          <a class="marca" href="#visao" aria-label="Aedes BI, início"><img src="/logo-simbolo.png" alt="" width="30" height="38" /><strong class="rotulo">Aedes <span>BI</span></strong></a>
          <button ref={fechar} class="lateral-fechar" aria-label="Fechar menu" onClick={() => { setGaveta(false); abrir.current?.focus(); }}><Icone d="M6 6l12 12M18 6L6 18" /></button>
        </div>
        <nav class="lateral-itens" aria-label="Análises">
          {podeTela("visao") && item("visao", "Início")}
          {mostrarOperacao && <div class="menu-secao" role="group" aria-label="Operação"><p class="lateral-secao rotulo">Operação</p>
            {telaPainel && item("painel", "Painel do ciclo", "", SECOES_PAINEL.includes(aba), telaPainel, contadores.pendencias)}
            {podeTela("digitar") && item("digitar", "Digitar fichas")}
            {telaRecebimento && item("recebimento", "Recebimento", "", SECOES_RECEBIMENTO.includes(aba), telaRecebimento)}
            {telaLab && item("laboratorio", "Laboratório", "", SECOES_LAB.includes(aba), telaLab, contadores.conferencia)}
            {podeTela("manutencao") && item("manutencao", "Manutenção de EDLs")}
            {pode("campo") && <a href="/campo" title={recolhido ? "App de campo" : undefined}><Icone d="M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 18h2" /><span class="rotulo">App de campo</span></a>}
          </div>}
          {GRUPOS_MENU.map(([nome, itens]) => { const visiveis = itens.filter(([k]) => podeTela(k)); return visiveis.length ? <div class="menu-secao" role="group" aria-label={nome} key={nome}><p class="lateral-secao rotulo">{nome}</p>{visiveis.map(([k, n]) => item(k, n, "", k === "clima" ? emClima : k === aba))}</div> : null; })}
        </nav>
        <nav class="lateral-admin" aria-label="Cadastro, administração e ajuda">{telaCadastro && item("cadastro", "Cadastro", "", !!secaoCadastro)}{podeTela("administracao") && item("administracao", "Administração", "", aba === "administracao" || !!secaoAdmin, "administracao", contadores.acessos)}{item("ajuda", "Ajuda")}</nav>
        {!s.sem_login && <div class="lateral-perfil"><label>Perfil · demonstração<select value={s.perfil} onChange={async (e) => { try { await escolherPerfil((e.target as HTMLSelectElement).value); location.reload(); } catch { location.reload(); } }}>{s.perfis.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>{s.personas.some((p) => p.perfil === s.perfil) && <label><span class="lateral-rotulo">Atuando como<Dica termo="atuando" /></span><select aria-label="Atuando como" value={s.pessoa?.id ?? ""} onChange={async (e) => { try { await escolherPerfil(s.perfil, Number((e.target as HTMLSelectElement).value)); } finally { location.reload(); } }}>{s.personas.filter((p) => p.perfil === s.perfil).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>}<div><small title={s.email}>{s.email}</small><button type="button" onClick={async () => { try { await sair(); } finally { location.assign("/"); } }}>Sair</button></div></div>}
        <div class="lateral-base">
          <BotaoTema />
          <span class="lateral-espaco" />
          <button class="lateral-alternar" aria-expanded={!recolhido} aria-label={recolhido ? "Expandir menu" : "Recolher menu"} title={recolhido ? "Expandir menu" : "Recolher menu"} onClick={alternar}><Icone d={recolhido ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} /></button>
        </div>
      </aside>
      {gaveta && <button class="lateral-fundo" aria-label="Fechar menu" tabIndex={-1} onClick={() => setGaveta(false)} />}
      <div class="principal">
        <header class="barra-celular">
          <button ref={abrir} class="menu-botao" aria-label="Abrir menu" aria-expanded={gaveta} onClick={() => setGaveta(true)}><Icone d="M4 7h16M4 12h16M4 17h16" /></button>
          <img src="/logo-simbolo.png" alt="" width="24" height="30" />
          <strong>{atual}</strong>
        </header>
        <main class={`conteudo${comLinhaTempo && meta ? " com-linha-tempo" : ""}`} tabIndex={0} aria-label="Conteúdo da aba">
          {secaoAdmin && <nav class="admin-abas" aria-label="Seções da Administração">
            <a class="admin-voltar" href="#administracao"><span aria-hidden="true">‹</span> Administração</a>
            {ADMIN.filter(([k]) => podeTela(k)).map(([k, n]) => <a key={k} href={`#${k}`} class={k === aba ? "ativa" : ""} aria-current={k === aba ? "page" : undefined}>{n}</a>)}
          </nav>}
          {secaoCadastro && <nav class="admin-abas" aria-label="Cadastro">
            {CADASTROS.filter(([k]) => podeTela(k)).map(([k, n]) => <a key={k} href={`#${k}`} class={k === aba ? "ativa" : ""} aria-current={k === aba ? "page" : undefined}>{n}</a>)}
          </nav>}
          {comLinhaTempo && meta && min && max && <LinhaTempo min={min} hoje={infodengue ? max : meta.hoje} max={max}
            passo={infodengue ? 7 : 1} provisorioDesde={infodengue ? meta.infodengue_consolidacao_desde ?? undefined : undefined}
            previsaoDesde={infodengue || compesa ? null : meta.previsao_desde}
            pendencias={compesa ? meta.compesa_pendencias : undefined}
            rotulos={infodengue ? { consolidado: "semanas anteriores", provisorio: "em consolidação" } : compesa ? null : undefined}
            antes={<SeletorTerritorio valor={territorio} onChange={setTerritorio} municipios={municipios} cobertura={cobertura[aba]} />} />}
          {comLinhaTempo && !meta && erroMeta && <p class="alerta" role="alert">{erroMeta}</p>}
          <Suspense fallback={<p class="vazio">Carregando…</p>}>
            {secaoCadastro ? aba === "pessoas" ? <Pessoas /> : <CadastroPontos tipo={aba === "cadastro-edl" ? "edl" : "ovt"} /> :
            aba === "ajuda" ? <Ajuda /> : emClima ? <div class="clima-shell"><nav class="clima-abas" aria-label="Seções de clima">{ABAS_CLIMA.map(([k, n]) => <a key={k} href={`#${k}`} aria-current={aba === k ? "page" : undefined} class={aba === k ? "ativa" : ""}>{n}</a>)}</nav>{aba === "clima" ? <Clima /> : <Mapa key={aba} camada={aba as "chuva" | "temperatura" | "abastecimento"} meta={meta} />}</div> : aba === "visao" ? <VisaoGeral /> : aba === "ovitrampas" ? <Ovitrampas /> : aba === "historico" && !temDemo ? <Operacao /> : aba === "edls" ? <Edls /> : TRABALHO.some((t) => t[0] === aba) ? (temDemo ? <OperacaoDemo tela={aba as any} /> : <p class="vazio">A operação está desligada. Ela só funciona no modo de demonstração local.</p>) : aba === "administracao" ? <Administracao /> : aba === "infodengue" ? <Arboviroses meta={meta} /> : <fieldset class="op-leitura" disabled={!pode("sistema_real")}>{!pode("sistema_real") && <p class="op-so-leitura" role="note">Somente visualização nesta demonstração.</p>}<Tela /></fieldset>}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function Raiz() {
  const [estado, setEstado] = useState<"carregando" | "login" | "perfil" | "app" | "erro">("carregando");
  const [s, setS] = useState<Sessao | null>(null);
  const carregar = async () => {
    try {
      const atual = await carregarSessao();
      setS(atual);
      const q = new URLSearchParams(location.search);
      if (!atual) { setEstado("login"); return; }
      if (!atual.perfil || q.has("perfil")) { setEstado("perfil"); return; }
      if (q.get("voltar") === "/campo" || (!pode("paineis") && pode("campo") && matchMedia("(max-width: 860px)").matches)) { location.replace("/campo"); return; }
      if (location.pathname === "/entrar") history.replaceState(null, "", "/");
      setEstado("app");
    } catch { setEstado("erro"); }
  };
  useEffect(() => { carregar(); }, []);
  if (estado === "carregando") return <p class="vazio" role="status">Carregando…</p>;
  if (estado === "erro") return <main class="login"><section class="login-cartao"><p class="alerta" role="alert">Não foi possível verificar o acesso.</p><button type="button" onClick={carregar}>Tentar novamente</button></section></main>;
  if (estado === "login") return <Login onEntrou={carregar} />;
  if (estado === "perfil") return <EscolherPerfil s={s!} onEscolheu={() => location.replace(new URLSearchParams(location.search).get("voltar") === "/campo" ? "/campo" : "/")} />;
  return <App s={s!} />;
}

render(<Raiz />, document.getElementById("app")!);
