import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, dataBR, enviar, num } from "./api";
import { TIPOS_EDL } from "./categoriasEdl";
import { AjudaLink } from "./Dica";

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
  mudanca: string;
  motivo: string;
};

const NOVO: Form = {
  id: 0, codigo: "", bairro_id: "", endereco: "", numero: "", tipo_imovel: "",
  lat: "", lon: "", ativa: true, instalacao: "", ativacao: "", inativacao: "",
  categoria: "", nome: "", quantidade: "", revisao: "", corrigirEndereco: false, mudanca: "", motivo: "",
};
const ROTULO = { ovt: "Ovitrampas", edl: "EDLs" };
const dataCampo = (valor: string) => valor ? dataBR(valor) : "";
const formatarData = (valor: string) => valor.replace(/\D/g, "").slice(0, 8).replace(/^(\d{2})(\d)/, "$1/$2").replace(/^(\d{2}\/\d{2})(\d)/, "$1/$2");
const dataISO = (valor: string) => valor.split("/").reverse().join("-");
const normalizar = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const normalizarEndereco = (s: string) => normalizar(s.trim().replace(/\s+/g, " "));
const substituiu = (antes: string, depois: string) =>
  antes.trim() !== "" && depois.trim() !== "" && normalizarEndereco(antes) !== normalizarEndereco(depois);

function mudouLocal(antes: Ponto, depois: Form) {
  const mudouCoordenadas = antes.lat !== null && antes.lon !== null && depois.lat !== "" && depois.lon !== "" &&
    (antes.lat !== Number(depois.lat) || antes.lon !== Number(depois.lon));
  return mudouCoordenadas || substituiu(antes.endereco, depois.endereco) || substituiu(antes.numero, depois.numero) ||
    (antes.bairro_id !== null && depois.bairro_id !== "" && antes.bairro_id !== Number(depois.bairro_id));
}

function gerenciar(p: Ponto): Form {
  const { id, codigo, bairro_id, endereco, numero, tipo_imovel, lat, lon, ativa, instalacao,
    ativacao, inativacao, categoria, nome, quantidade, revisao } = p;
  return { ...NOVO, id, codigo, endereco, numero, tipo_imovel, ativa, instalacao: dataCampo(instalacao), ativacao: dataCampo(ativacao), inativacao: dataCampo(inativacao), categoria, nome, revisao,
    bairro_id: bairro_id?.toString() ?? "", lat: lat?.toString() ?? "", lon: lon?.toString() ?? "", quantidade: quantidade?.toString() ?? "" };
}

function Cadastro({ tipo }: { tipo: Tipo }) {
  const [dados, setDados] = useState<Resposta>();
  const [recarregar, setRecarregar] = useState(0);
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState("");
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

  const lista = useMemo(() => {
    const chave = normalizar(busca.trim());
    return (dados?.pontos ?? []).filter((p) => (!situacao || p.ativa === (situacao === "ativa")) &&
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
    const { id, corrigirEndereco: _corrigirEndereco, mudanca, ...f } = form;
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
    (e: Event) => campo(k, (e.currentTarget as HTMLInputElement).value);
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
        <fieldset disabled={salvando} class="cadastro-campos">
          <label>Código<input value={form.codigo} onInput={texto("codigo")} readOnly={!!form.id} required maxLength={edl ? 80 : 7}
            pattern={edl ? undefined : "[A-Za-z]{3}[0-9]{4}"} placeholder={edl ? "Ex. EDL-DS1-001" : "Ex. ABC1234"} /></label>
          <label>Bairro<select value={form.bairro_id} required={!form.id || !!original?.bairro_id}
            onChange={(e) => campo("bairro_id", e.currentTarget.value)}>
            <option value="">Selecione</option>{dados.bairros.map((b) => <option key={b.id} value={b.id}>{b.nome} · {b.distrito}</option>)}
          </select></label>
          <label>Endereço<input value={form.endereco} onInput={texto("endereco")} maxLength={240} /></label>
          <label>Número<input value={form.numero} onInput={texto("numero")} maxLength={40} /></label>
          <label>Latitude<input type="number" step="any" min={-90} max={90} value={form.lat} onInput={(e) => campo("lat", e.currentTarget.value)} /></label>
          <label>Longitude<input type="number" step="any" min={-180} max={180} value={form.lon} onInput={(e) => campo("lon", e.currentTarget.value)} /></label>
          {edl ? <>
            <label>Nome do local<input value={form.nome} onInput={texto("nome")} maxLength={240} /></label>
            <label>Categoria<select required value={form.categoria} onChange={(e) => campo("categoria", e.currentTarget.value)}>
              <option value="">Selecione</option>{TIPOS_EDL.map((t) => <option key={t.chave} value={t.chave}>{t.nome}</option>)}
            </select></label>
            <label>Quantidade de equipamentos<input type="number" min={0} max={1000000} step={1} value={form.quantidade}
              onInput={(e) => campo("quantidade", e.currentTarget.value)} /><small>Deixe em branco se a quantidade for desconhecida.</small></label>
          </> : <label>Tipo de imóvel<input value={form.tipo_imovel} onInput={texto("tipo_imovel")} maxLength={120} /></label>}
          <label>Situação<select value={form.ativa ? "ativa" : "inativa"} onChange={(e) => {
            const ativa = e.currentTarget.value === "ativa";
            setForm((f) => f && { ...f, ativa, inativacao: ativa ? "" : dataCampo(dados.hoje), ativacao: ativa && f.id ? dataCampo(dados.hoje) : f.ativacao });
          }}><option value="ativa">Ativo</option><option value="inativa">Inativo</option></select></label>
          <label>Data de ativação{data("ativacao")}<small>Dia em que o ponto começou a operar.</small></label>
          {!form.ativa && <label>Data de inativação{data("inativacao", !form.id || !!original?.ativa)}</label>}
          {!!form.id && <label>Motivo da alteração<input value={form.motivo} onInput={texto("motivo")} required maxLength={500} /></label>}
          {enderecoMudou && <div class="cadastro-mudanca">
            <label class="check"><input type="checkbox" checked={form.corrigirEndereco}
              onChange={(e) => campo("corrigirEndereco", e.currentTarget.checked)} />Corrigir o endereço já registrado</label>
            {mover ? <>
              <label>Data da mudança{data("mudanca", true)}</label>
              <small>Os registros anteriores à mudança ficam no local antigo.</small>
            </> : <small>A correção passa a valer também para os registros anteriores nesse local.</small>}
          </div>}
          {!mover && <details class="cadastro-instalacao"><summary>Data de instalação (opcional)</summary>
            <label>Data de instalação{data("instalacao")}<small>Dia em que o equipamento foi colocado no local.</small>
              {original?.precisao === "ciclo" && <small>O cadastro atual usa a data do ciclo.</small>}</label>
          </details>}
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
            <option value="">Todas</option><option value="ativa">Ativos</option><option value="inativa">Inativos</option>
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
