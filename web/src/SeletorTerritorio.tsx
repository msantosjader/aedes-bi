import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { RECIFE, rotuloTerritorio, type FonteCobertura, type MunicipioInfo, type Territorio } from "./territorio";

type Props = { valor: Territorio; onChange: (t: Territorio) => void; municipios: MunicipioInfo[]; cobertura?: FonteCobertura; rotulo?: string };

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Escolha de Recife, um ou vários municípios, ou Pernambuco inteiro. */
export default function SeletorTerritorio({ valor, onChange, municipios, cobertura, rotulo = "Território" }: Props) {
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const [aberto, setAberto] = useState(false);
  const [escolhendo, setEscolhendo] = useState(false);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: Event) => { if (!raiz.current?.contains(e.target as Node)) setAberto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setAberto(false); botao.current?.focus(); } };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla, true);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", tecla, true); };
  }, [aberto]);

  const abrir = () => {
    setEscolhendo(valor.modo === "municipios");
    setMarcados(valor.modo === "municipios" ? valor.ids : [RECIFE]);
    setBusca("");
    setAberto((a) => !a);
  };
  const aplicar = (t: Territorio) => { onChange(t); setAberto(false); botao.current?.focus(); };
  const filtrados = useMemo(() => {
    const termo = semAcento(busca.trim());
    return termo ? municipios.filter((m) => semAcento(m.nome).includes(termo)) : municipios;
  }, [busca, municipios]);
  const alternar = (id: string) => setMarcados((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));

  return (
    <div class="territorio" ref={raiz}>
      <button ref={botao} type="button" class="territorio-botao" aria-haspopup="dialog" aria-expanded={aberto} aria-label={`${rotulo}: ${rotuloTerritorio(valor, municipios)}`} onClick={abrir}>
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="9" r="2.4" /></svg>
        <span>{rotuloTerritorio(valor, municipios)}</span><i aria-hidden="true">▾</i>
      </button>
      {aberto && <div class="territorio-painel" role="dialog" aria-label={`Escolher ${rotulo.toLowerCase()}`}>
        <div class="territorio-modos" role="group" aria-label="Abrangência">
          <button type="button" aria-pressed={valor.modo === "recife" && !escolhendo} class={valor.modo === "recife" && !escolhendo ? "ativo" : ""} onClick={() => aplicar({ modo: "recife" })}>Recife</button>
          <button type="button" aria-pressed={escolhendo} class={escolhendo ? "ativo" : ""} onClick={() => setEscolhendo(true)}>Municípios</button>
          <button type="button" aria-pressed={valor.modo === "pe" && !escolhendo} class={valor.modo === "pe" && !escolhendo ? "ativo" : ""} onClick={() => aplicar({ modo: "pe" })}>Pernambuco</button>
        </div>
        {escolhendo && <>
          <input type="search" value={busca} placeholder="Buscar município" aria-label="Buscar município" onInput={(e) => setBusca((e.target as HTMLInputElement).value)} />
          <ul class="territorio-lista">
            {filtrados.map((m) => <li key={m.ibge}><label>
              <input type="checkbox" checked={marcados.includes(m.ibge)} onChange={() => alternar(m.ibge)} />
              <span>{m.nome}</span>
              {m.ibge === RECIFE ? <small>destaque</small> : cobertura && !m[cobertura] ? <small>sem dados</small> : null}
            </label></li>)}
            {!filtrados.length && <li class="vazio">Nenhum município encontrado.</li>}
          </ul>
          <div class="territorio-acoes">
            <small>{marcados.length} {marcados.length === 1 ? "selecionado" : "selecionados"}</small>
            <button type="button" onClick={() => setMarcados([])}>Limpar</button>
            <button type="button" class="primario" disabled={!marcados.length} onClick={() => aplicar({ modo: "municipios", ids: marcados })}>Aplicar</button>
          </div>
        </>}
      </div>}
    </div>
  );
}
