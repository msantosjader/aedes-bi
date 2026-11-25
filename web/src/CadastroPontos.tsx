import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, dataBR, enviar, num } from "./api";
import { TIPOS_EDL } from "./categoriasEdl";
import { AjudaLink } from "./Dica";
import { separarNumero } from "./endereco";

type Tipo = "ovt" | "edl";
type Ponto = {
  id: number;
  codigo: string;
  bairro_id: number | null;
  bairro: string | null;
  distrito: string;
  endereco: string;
  numero: string;
  tipo_imovel: string;
  lat: number | null;
  lon: number | null;
  ativa: boolean;
  instalacao: string;
  precisao: string;
  ativacao: string;
  inativacao: string;
  categoria?: string;
  nome?: string;
  quantidade?: number | null;
  revisao: string;
};
type Resposta = { pontos: Ponto[]; bairros: { id: number; nome: string; distrito: string }[]; hoje: string };
type Form = Omit<Ponto, "bairro" | "distrito" | "lat" | "lon" | "quantidade" | "bairro_id" | "precisao"> & {
  bairro_id: string;
  lat: string;
  lon: string;
  quantidade: string;
  corrigirEndereco: boolean;
  enderecoOriginal: string;
  mudanca: string;
  motivo: string;
};

const NOVO: Form = {
  id: 0, codigo: "", bairro_id: "", endereco: "", numero: "", tipo_imovel: "",
  lat: "", lon: "", ativa: true, instalacao: "", ativacao: "", inativacao: "",
  categoria: "", nome: "", quantidade: "", revisao: "", corrigirEndereco: false, enderecoOriginal: "", mudanca: "", motivo: "",
};
const ROTULO = { ovt: "Ovitrampas", edl: "EDLs" };
// Até aqui, mexer no ponto é ajuste de precisão. Acima disso, é preciso dizer se mudou de lugar ou se o cadastro estava errado.
const LIMIAR_MUDANCA_M = 50;
const CENTRO_RECIFE: [number, number] = [-34.92, -8.05];
const arred = (v: number) => Math.round(v * 1e6) / 1e6;
const fmtCoord = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 5, maximumFractionDigits: 5 });
const textoDistancia = (m: number) => (m < 1000 ? `${num(Math.round(m), 0)} m` : `${num(m / 1000, 1)} km`);
function distanciaM(a: [number, number], b: [number, number]) {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
function limites(f: any): [[number, number], [number, number]] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const ver = (x: any) => { if (typeof x[0] === "number") { a = Math.min(a, x[0]); b = Math.min(b, x[1]); c = Math.max(c, x[0]); d = Math.max(d, x[1]); } else x.forEach(ver); };
  ver(f.geometry.coordinates);
  return [[a, b], [c, d]];
}

/** Marca a posição por clique ou arrastando o marcador. A posição registrada aparece em cinza. */
function MapaPonto({ lat, lon, antes, bairroId, onMarcar }: { lat: number | null; lon: number | null; antes: [number, number] | null; bairroId: string; onMarcar: (lat: number, lon: number) => void }) {
  const alvo = useRef<HTMLDivElement>(null), mapa = useRef<any>(null), marca = useRef<any>(null), lib = useRef<any>(null), aviso = useRef(onMarcar);
  aviso.current = onMarcar;
  const [pronto, setPronto] = useState(false);
  useEffect(() => {
    let vivo = true;
    Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]).then(([g]) => {
      if (!vivo || !alvo.current) return;
      const L = (g as any).default ?? g; lib.current = L;
      const inicio = lat !== null && lon !== null ? [lon, lat] : antes ? [antes[1], antes[0]] : CENTRO_RECIFE;
      const m = new L.Map({ container: alvo.current, style: "https://tiles.openfreemap.org/styles/positron", center: inicio, zoom: lat !== null || antes ? 16.5 : 11.5, attributionControl: { compact: true } });
      mapa.current = m;
      m.addControl(new L.NavigationControl({ showCompass: false }), "top-right");
      m.on("click", (e: any) => aviso.current(arred(e.lngLat.lat), arred(e.lngLat.lng)));
      m.on("load", () => {
        if (antes) { const el = document.createElement("div"); el.className = "cad-marca-antes"; el.title = "Posição registrada"; new L.Marker({ element: el }).setLngLat([antes[1], antes[0]]).addTo(m); }
        setPronto(true);
      });
    });
    return () => { vivo = false; mapa.current?.remove(); mapa.current = null; };
  }, []);
  useEffect(() => {
    const m = mapa.current, L = lib.current;
    if (!pronto || !m) return;
    if (lat === null || lon === null) { marca.current?.remove(); marca.current = null; return; }
    if (!marca.current) {
      marca.current = new L.Marker({ draggable: true, color: "#d9701f" }).setLngLat([lon, lat]).addTo(m);
      marca.current.on("dragend", () => { const p = marca.current.getLngLat(); aviso.current(arred(p.lat), arred(p.lng)); });
    } else marca.current.setLngLat([lon, lat]);
    if (!m.getBounds().contains([lon, lat])) m.easeTo({ center: [lon, lat], duration: 350 });
  }, [pronto, lat, lon]);
  useEffect(() => {
    if (!pronto || lat !== null || antes || !bairroId) return;
    let vivo = true;
    api<any>("/geo/bairros.json").then((g) => { const f = g.features.find((x: any) => String(x.id) === bairroId); if (vivo && f && mapa.current) mapa.current.fitBounds(limites(f), { padding: 24, maxZoom: 16, duration: 350 }); }).catch(() => {});
    return () => { vivo = false; };
  }, [pronto, bairroId, lat === null]);
  return <div ref={alvo} class="cad-mapa" role="application" aria-label="Mapa da posição. Clique para marcar ou arraste o marcador laranja." />;
}
const dataCampo = (valor: string) => valor ? dataBR(valor) : "";
const formatarData = (valor: string) => valor.replace(/\D/g, "").slice(0, 8).replace(/^(\d{2})(\d)/, "$1/$2").replace(/^(\d{2}\/\d{2})(\d)/, "$1/$2");
const dataISO = (valor: string) => valor.split("/").reverse().join("-");
const normalizar = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const normalizarEndereco = (s: string) => normalizar(s.trim().replace(/\s+/g, " "));
const substituiu = (antes: string, depois: string) =>
  antes.trim() !== "" && depois.trim() !== "" && normalizarEndereco(antes) !== normalizarEndereco(depois);

function mudouLocal(antes: Ponto, depois: Form) {
  // Separar o número do texto não é mudança de endereço.
  const [rua, numero] = !antes.numero && separarNumero(antes.endereco) || [antes.endereco, antes.numero];
  const mudouCoordenadas = antes.lat !== null && antes.lon !== null && depois.lat !== "" && depois.lon !== "" &&
    distanciaM([antes.lat, antes.lon], [Number(depois.lat), Number(depois.lon)]) >= LIMIAR_MUDANCA_M;
  return mudouCoordenadas || substituiu(rua, depois.endereco) || substituiu(numero, depois.numero) ||
    (antes.bairro_id !== null && depois.bairro_id !== "" && antes.bairro_id !== Number(depois.bairro_id));
}

function gerenciar(p: Ponto): Form {
  const { id, codigo, bairro_id, endereco, numero, tipo_imovel, lat, lon, ativa, instalacao,
    ativacao, inativacao, categoria, nome, quantidade, revisao } = p;
  const separado = !numero ? separarNumero(endereco) : null;
  return { ...NOVO, id, codigo, endereco: separado?.[0] ?? endereco, numero: separado?.[1] ?? numero, enderecoOriginal: separado ? endereco : "", tipo_imovel, ativa, instalacao: dataCampo(instalacao), ativacao: dataCampo(ativacao), inativacao: dataCampo(inativacao), categoria, nome, revisao,
    bairro_id: bairro_id?.toString() ?? "", lat: lat?.toString() ?? "", lon: lon?.toString() ?? "", quantidade: quantidade?.toString() ?? "" };
}

function Cadastro({ tipo }: { tipo: Tipo }) {
  const [dados, setDados] = useState<Resposta>();
  const [recarregar, setRecarregar] = useState(0);
  // Pendências abrem o cadastro já filtrado pela OVT: #cadastro-ovt/CODIGO.
  const pedido = decodeURIComponent(location.hash.split("/")[1] ?? "");
  const [busca, setBusca] = useState(pedido === "sem-posicao" ? "" : pedido);
  const [situacao, setSituacao] = useState(pedido === "sem-posicao" ? "sem_posicao" : "");
  const [form, setForm] = useState<Form | null>(null);
  const [erro, setErro] = useState("");
  const [erroSalvar, setErroSalvar] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [salvando, setSalvando] = useState(false);
  const caixa = useRef<HTMLDialogElement>(null);
  const recurso = `/api/v1/cadastro-pontos/${tipo}`;
  const edl = tipo === "edl";

  useEffect(() => {
    let atual = true;
    api<Resposta>(recurso).then((r) => { if (atual) setDados(r); })
      .catch((e) => { if (atual) setErro(e.message); });
    return () => { atual = false; };
  }, [recurso, recarregar]);
  const idForm = form?.id;
  useEffect(() => {
    if (idForm !== undefined && caixa.current && !caixa.current.open) caixa.current.showModal();
  }, [idForm]);
  const original = dados?.pontos.find((p) => p.id === idForm);
  const enderecoMudou = !!(form && original && mudouLocal(original, form));
  const mover = !!(enderecoMudou && !form?.corrigirEndereco);
  const coordAtual: [number, number] | null = form && form.lat !== "" && form.lon !== "" && Number.isFinite(Number(form.lat)) && Number.isFinite(Number(form.lon)) ? [Number(form.lat), Number(form.lon)] : null;
  const coordOriginal: [number, number] | null = original && original.lat !== null && original.lon !== null ? [original.lat, original.lon] : null;
  const deslocamento = coordAtual && coordOriginal ? distanciaM(coordOriginal, coordAtual) : 0;
  const ajusteFino = !enderecoMudou && deslocamento > 0.5 && deslocamento < LIMIAR_MUDANCA_M;
  const [erroGps, setErroGps] = useState("");
  // Sugestão de rua do OpenStreetMap: só para ponto novo ou movido além do limiar, e nunca aplicada sozinha.
  const chaveSugestao = coordAtual && (!coordOriginal || deslocamento >= LIMIAR_MUDANCA_M) ? `${coordAtual[0].toFixed(5)},${coordAtual[1].toFixed(5)}` : "";
  const [sugestao, setSugestao] = useState<{ chave: string; logradouro?: string; bairro?: string; erro?: boolean } | null>(null);
  const numeroRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!chaveSugestao) { setSugestao(null); return; }
    let vivo = true;
    const [lat, lon] = chaveSugestao.split(",");
    const t = setTimeout(() => api<{ logradouro: string; bairro: string }>(`/api/v1/cadastro-pontos/endereco-sugerido?lat=${lat}&lon=${lon}`)
      .then((s) => { if (vivo) setSugestao({ chave: chaveSugestao, ...s }); })
      .catch(() => { if (vivo) setSugestao({ chave: chaveSugestao, erro: true }); }), 700);
    return () => { vivo = false; clearTimeout(t); };
  }, [chaveSugestao]);
  const sugestaoAtual = sugestao?.chave === chaveSugestao ? sugestao : null;
  const usarLocalizacao = () => {
    setErroGps("");
    if (!navigator.geolocation) { setErroGps("Este navegador não informa a localização."); return; }
    navigator.geolocation.getCurrentPosition((p) => setForm((f) => f && { ...f, lat: String(arred(p.coords.latitude)), lon: String(arred(p.coords.longitude)) }),
      () => setErroGps("Não foi possível obter a localização. Marque no mapa."), { enableHighAccuracy: true, timeout: 15000 });
  };
  const definirAtiva = (ativa: boolean) => setForm((f) => f && f.ativa !== ativa ? { ...f, ativa, inativacao: ativa ? "" : dataCampo(dados?.hoje ?? ""), ativacao: ativa && f.id ? dataCampo(dados?.hoje ?? "") : f.ativacao } : f);

  const lista = useMemo(() => {
    const chave = normalizar(busca.trim());
    return (dados?.pontos ?? []).filter((p) => (!situacao || (situacao === "sem_posicao" ? p.lat === null || p.lon === null : p.ativa === (situacao === "ativa"))) &&
      normalizar([p.codigo, p.nome, p.endereco, p.bairro, p.distrito].join(" ")).includes(chave));
  }, [dados, busca, situacao]);

  const abrir = (f: Form) => { setErroSalvar(""); setMensagem(""); setForm(f); };
  function campo<K extends keyof Form>(k: K, v: Form[K]) {
    setForm((f) => f ? { ...f, [k]: v } : f);
  }
  async function salvar(e: Event) {
    e.preventDefault();
    if (!form || salvando) return;
    setErroSalvar("");
    setSalvando(true);
    const { id, corrigirEndereco: _corrigirEndereco, enderecoOriginal: _enderecoOriginal, mudanca, ...f } = form;
    try {
      const p: Ponto = await enviar(id ? `${recurso}/${id}` : recurso, id ? "PUT" : "POST", {
        ...f, bairro_id: Number(f.bairro_id), lat: f.lat === "" ? null : Number(f.lat),
        lon: f.lon === "" ? null : Number(f.lon), quantidade: f.quantidade === "" ? null : Number(f.quantidade),
        mover, instalacao: dataISO(mover ? mudanca : f.instalacao),
        ativacao: dataISO(f.ativacao), inativacao: dataISO(f.inativacao),
      });
      caixa.current?.close();
      setMensagem(`${p.codigo} salvo. Situação: ${p.ativa ? "ativo" : "inativo"}.`);
      setDados((r) => r && { ...r, pontos: [...r.pontos.filter((x) => x.id !== p.id), p].sort((a, b) => a.codigo.localeCompare(b.codigo)) });
    } catch (e) {
      setErroSalvar((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  const texto = (k: "codigo" | "endereco" | "numero" | "tipo_imovel" | "nome" | "motivo") =>
    (e: Event) => campo(k, (e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value);
  const data = (k: "instalacao" | "ativacao" | "inativacao" | "mudanca", obrigatoria = false) =>
    form && <input type="text" inputMode="numeric" placeholder="dd/mm/aaaa" title="Use dd/mm/aaaa"
      pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" maxLength={10} value={form[k]} required={obrigatoria} onInput={(e) => {
        const valor = formatarData(e.currentTarget.value);
        e.currentTarget.value = valor;
        campo(k, valor);
      }} />;

  return <>
    {mensagem && <p class="sub" role="status">{mensagem}</p>}
    {erro && <p class="alerta" role="alert">{erro}</p>}
    {!dados && (erro ? <button type="button" onClick={() => { setErro(""); setRecarregar((n) => n + 1); }}>Tentar novamente</button> : <p role="status">Carregando o cadastro…</p>)}
    {dados && <>
      {form && <dialog ref={caixa} class="op-dialogo cadastro-dialogo" aria-labelledby="cadastro-titulo"
        onClose={() => setForm(null)} onCancel={(e) => { if (salvando) e.preventDefault(); }}>
      <form class="cadastro-form" onSubmit={salvar}>
        <header><h2 id="cadastro-titulo">{form.id ? `Editar ${form.codigo}` : edl ? "Novo ponto de EDL" : "Nova ovitrampa"}</h2>
          <button type="button" aria-label="Fechar" disabled={salvando} onClick={() => caixa.current?.close()}>×</button></header>
        <fieldset disabled={salvando} class="cad-campos">
          <section class="cad-secao" aria-labelledby="cad-ident"><h3 id="cad-ident">Identificação</h3>
            <div class="cad-grade">
              <label>Código<input value={form.codigo} onInput={texto("codigo")} readOnly={!!form.id} required maxLength={edl ? 80 : 7}
                pattern={edl ? undefined : "[A-Za-z]{3}[0-9]{4}"} placeholder={edl ? "Ex. EDL-DS1-001" : "Ex. ABC1234"} /></label>
              <label>Bairro<select value={form.bairro_id} required={!form.id || !!original?.bairro_id}
                onChange={(e) => campo("bairro_id", e.currentTarget.value)}>
                <option value="">Selecione</option>{dados.bairros.map((b) => <option key={b.id} value={b.id}>{b.nome} · {b.distrito}</option>)}
              </select></label>
              {edl ? <>
                <label>Nome do local<input value={form.nome} onInput={texto("nome")} maxLength={240} /></label>
                <label>Categoria<select required value={form.categoria} onChange={(e) => campo("categoria", e.currentTarget.value)}>
                  <option value="">Selecione</option>{TIPOS_EDL.map((t) => <option key={t.chave} value={t.chave}>{t.nome}</option>)}
                </select></label>
                <label>Equipamentos<input type="number" min={0} max={1000000} step={1} value={form.quantidade}
                  onInput={(e) => campo("quantidade", e.currentTarget.value)} /><small>Em branco se for desconhecida.</small></label>
              </> : <label>Tipo de imóvel<input value={form.tipo_imovel} onInput={texto("tipo_imovel")} maxLength={120} placeholder="Ex. residência" /></label>}
            </div>
          </section>
          <section class="cad-secao" aria-labelledby="cad-local"><h3 id="cad-local">Localização</h3>
            <div class="cad-local">
              <div class="cad-local-campos">
                <div class="cad-grade estreita">
                  <label class="largo">Endereço<input value={form.endereco} onInput={texto("endereco")} maxLength={240} placeholder="Rua, avenida ou travessa" /></label>
                  <label>Número<input ref={numeroRef} value={form.numero} onInput={texto("numero")} maxLength={40} /></label>
                </div>
                {form.enderecoOriginal && <p class="cad-info cad-separado">Número separado do texto original <q>{form.enderecoOriginal}</q>. Confira antes de salvar.
                  <button type="button" class="link" onClick={() => setForm((f) => f && { ...f, endereco: f.enderecoOriginal, numero: "", enderecoOriginal: "" })}>Desfazer</button></p>}
                {chaveSugestao && <div class="cad-sugestao" role="status">
                  {!sugestaoAtual ? <span>Buscando a rua desta posição…</span>
                    : sugestaoAtual.erro ? <span>Não foi possível consultar o OpenStreetMap.</span>
                    : !sugestaoAtual.logradouro ? <span>O OpenStreetMap não tem rua para esta posição.</span>
                    : normalizarEndereco(sugestaoAtual.logradouro) === normalizarEndereco(form.endereco) ? <span>Rua confere com o mapa: <b>{sugestaoAtual.logradouro}</b></span>
                    : <><span>Rua nesta posição: <b>{sugestaoAtual.logradouro}</b>{sugestaoAtual.bairro ? ` · ${sugestaoAtual.bairro}` : ""}</span>
                      <button type="button" onClick={() => { setForm((f) => f && { ...f, endereco: sugestaoAtual.logradouro!, numero: "", enderecoOriginal: "" }); setTimeout(() => numeroRef.current?.focus(), 0); }}>Usar este endereço</button>
                      <small>A rua mais próxima pode ser a dos fundos do imóvel. Confira e informe o número.</small></>}
                </div>}
                <p class="cad-coord">{coordAtual ? <>Posição: <b>{fmtCoord(coordAtual[0])}, {fmtCoord(coordAtual[1])}</b></> : "Sem posição. Clique no mapa para marcar."}
                  {deslocamento > 0 && <><br />{textoDistancia(deslocamento)} da posição registrada</>}</p>
                <div class="cad-coord-acoes">
                  <button type="button" onClick={usarLocalizacao}>Usar minha localização</button>
                  {coordAtual && original?.lat !== null && original?.lat !== undefined && deslocamento > 0 && <button type="button" onClick={() => setForm((f) => f && { ...f, lat: String(original.lat), lon: String(original.lon) })}>Voltar à posição registrada</button>}
                </div>
                {erroGps && <small class="cad-erro" role="alert">{erroGps}</small>}
                <details class="cad-manual"><summary>Digitar coordenadas</summary><div class="cad-grade estreita">
                  <label>Latitude<input type="number" step="any" min={-90} max={90} value={form.lat} onInput={(e) => campo("lat", e.currentTarget.value)} /></label>
                  <label>Longitude<input type="number" step="any" min={-180} max={180} value={form.lon} onInput={(e) => campo("lon", e.currentTarget.value)} /></label>
                </div></details>
                <small>Ao marcar uma posição nova, ela é consultada no OpenStreetMap para sugerir a rua. Nada muda sem você escolher.</small>
              </div>
              <MapaPonto lat={coordAtual?.[0] ?? null} lon={coordAtual?.[1] ?? null} antes={coordOriginal} bairroId={form.bairro_id}
                onMarcar={(lat, lon) => setForm((f) => f && { ...f, lat: String(lat), lon: String(lon) })} />
            </div>
            {ajusteFino && <p class="cad-info" role="status">Ajuste de {textoDistancia(deslocamento)}: vale como correção da posição, sem mudar de local.</p>}
            {enderecoMudou && <div class="cadastro-mudanca" role="radiogroup" aria-label="O que aconteceu com o local">
              <p><b>{deslocamento >= LIMIAR_MUDANCA_M ? `${edl ? "O ponto foi movido" : "A armadilha foi movida"} ${textoDistancia(deslocamento)}.` : "O endereço mudou."}</b> As análises usam a posição de cada ciclo. O que aconteceu?</p>
              <label class="check"><input type="radio" name="tipo-mudanca" checked={!form.corrigirEndereco} onChange={() => campo("corrigirEndereco", false)} />{edl ? "O ponto mudou de lugar" : "A armadilha mudou de lugar"}</label>
              {mover && <label class="cad-data-mudanca">Data da mudança{data("mudanca", true)}<small>Os ciclos anteriores continuam no local antigo.</small></label>}
              <label class="check"><input type="radio" name="tipo-mudanca" checked={form.corrigirEndereco} onChange={() => campo("corrigirEndereco", true)} />O cadastro estava errado: corrigir</label>
              {!mover && <small>A correção vale também para os ciclos anteriores.</small>}
            </div>}
          </section>
          <section class="cad-secao" aria-labelledby="cad-situacao"><h3 id="cad-situacao">Situação</h3>
            <div class="cad-situacao" role="radiogroup" aria-labelledby="cad-situacao">
              <button type="button" role="radio" aria-checked={form.ativa} class="op" onClick={() => definirAtiva(true)}>Em operação</button>
              <button type="button" role="radio" aria-checked={!form.ativa} class="ina" onClick={() => definirAtiva(false)}>Inativa</button>
            </div>
            <div class="cad-grade">
              <label>Data de ativação{data("ativacao")}<small>Dia em que começou a operar.</small></label>
              {!form.ativa && <label>Data de inativação{data("inativacao", !form.id || !!original?.ativa)}<small>O histórico continua guardado.</small></label>}
              {!mover && <label>Data de instalação (opcional){data("instalacao")}<small>Dia em que foi colocada no local.{original?.precisao === "ciclo" ? " Hoje usa a data do ciclo." : ""}</small></label>}
            </div>
          </section>
          {!!form.id && <section class="cad-secao" aria-labelledby="cad-motivo"><h3 id="cad-motivo">Registro da alteração</h3>
            <label>Motivo<textarea rows={2} value={form.motivo} onInput={texto("motivo")} required maxLength={500} placeholder="Ex. morador pediu a retirada" /></label>
          </section>}
        </fieldset>
        {erroSalvar && <p class="alerta" role="alert">{erroSalvar}</p>}
        <div class="op-botoes"><button type="submit" class="primario" disabled={salvando}>{salvando ? "Salvando…" : "Salvar"}</button>
          <button type="button" disabled={salvando} onClick={() => caixa.current?.close()}>Cancelar</button>
          {erroSalvar && <button type="button" disabled={salvando} onClick={() => { caixa.current?.close(); setErro(""); setRecarregar((n) => n + 1); }}>Recarregar lista</button>}
        </div>
      </form></dialog>}
      <section class="cartao cadastro-lista" aria-label={`Lista de ${ROTULO[tipo]}`}>
        <div class="op-campos cadastro-filtros">
          <label>Buscar<input type="search" placeholder="Código, endereço ou bairro" value={busca} onInput={(e) => { setBusca(e.currentTarget.value); }} /></label>
          <label>Situação<select value={situacao} onChange={(e) => { setSituacao(e.currentTarget.value); }}>
            <option value="">Todas</option><option value="ativa">Ativos</option><option value="inativa">Inativos</option><option value="sem_posicao">Sem posição</option>
          </select></label>
          <button type="button" disabled={salvando} onClick={() => abrir(NOVO)}>{edl ? "Novo ponto de EDL" : "Nova ovitrampa"}</button>
        </div>
        <div class="rolavel cadastro-tabela" tabIndex={0} role="region" aria-label={`Cadastro de ${ROTULO[tipo]}`}>
          <table>
            <thead><tr><th scope="col">Código</th><th scope="col">Endereço</th><th scope="col">Bairro</th>
              {edl && <th scope="col" class="n">Equipamentos</th>}<th scope="col">Ativação</th>
              <th scope="col">Situação</th><th scope="col">Ações</th></tr></thead>
            <tbody>{lista.map((p) => <tr key={p.id} class={p.ativa ? "" : "pe-inativa"}>
              <th scope="row">{p.codigo}</th><td class="quebra">{[p.nome, p.endereco, p.numero].filter(Boolean).join(", ") || "—"}</td>
              <td>{p.bairro ?? "—"} <small>{p.distrito}</small></td>
              {edl && <td class="n">{num(p.quantidade, 0)}</td>}<td>{dataBR(p.ativacao)}</td>
              <td>{p.ativa ? "Ativo" : p.inativacao ? `Inativo · ${dataBR(p.inativacao)}` : "Inativo"}</td>
              <td class="cadastro-acoes"><button type="button" disabled={salvando} aria-label={`Editar ${p.codigo}`} onClick={() => abrir(gerenciar(p))}>Editar</button>
                <button type="button" disabled={salvando} aria-label={`${p.ativa ? "Inativar" : "Reativar"} ${p.codigo}`}
                  onClick={() => abrir({ ...gerenciar(p), ativa: !p.ativa, inativacao: p.ativa ? dataCampo(dados.hoje) : "", ativacao: p.ativa ? p.ativacao : dataCampo(dados.hoje) })}>{p.ativa ? "Inativar" : "Reativar"}</button></td>
            </tr>)}</tbody>
          </table>
        </div>
        {!lista.length && <p class="vazio">Nenhum ponto com esses filtros.</p>}
        {!!lista.length && <small role="status">{num(lista.length, 0)} registros</small>}
      </section>
    </>}
  </>;
}

export default function CadastroPontos({ tipo }: { tipo: Tipo }) {
  return <div class="pagina vigilancia cadastro-pontos">
    <header class="vig-topo"><div><p class="vig-sobre">Recife</p><h1>{ROTULO[tipo]}<AjudaLink /></h1></div></header>
    <Cadastro key={tipo} tipo={tipo} />
  </div>;
}
