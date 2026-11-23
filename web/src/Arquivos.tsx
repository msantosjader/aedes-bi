import { useEffect, useState } from "preact/hooks";
import { api, bytes, dataHora } from "./api";
import { AjudaLink } from "./Dica";

export default function Arquivos() {
  const [prefixo, setPrefixo] = useState("");
  const [res, setRes] = useState<any>(null);
  const [previa, setPrevia] = useState<any>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let vivo = true;
    setCarregando(true); setPrevia(null);
    api(`/api/v1/objetos?prefixo=${encodeURIComponent(prefixo)}`).then((r) => { if (vivo) { setRes(r); setErro(""); } }).catch((e) => vivo && setErro(e.message)).finally(() => vivo && setCarregando(false));
    return () => { vivo = false; };
  }, [prefixo]);

  async function ver(chave: string) {
    setErro("");
    try {
      const p = await api(`/api/v1/objetos/previa?chave=${encodeURIComponent(chave)}`);
      if (p.texto) { try { if (!p.cortado) p.texto = JSON.stringify(JSON.parse(p.texto), null, 2).slice(0, 65536); } catch { /* não é JSON */ } }
      setPrevia(p);
    } catch (e: any) { setErro(e.message); }
  }

  const partes = prefixo.split("/").filter(Boolean);
  return (
    <div class="pagina duas">
      <section class="cartao">
        <div class="cab"><div><h1>Arquivos no RustFS<AjudaLink /></h1><small>Respostas originais das fontes · somente leitura</small></div></div>
        <nav class="trilha" aria-label="Caminho">
          <button onClick={() => setPrefixo("")}>aedes-lake</button>
          {partes.map((p, i) => <span key={i}> / <button onClick={() => setPrefixo(partes.slice(0, i + 1).join("/") + "/")}>{p}</button></span>)}
        </nav>
        {erro && <p class="alerta" role="alert">{erro}</p>}
        {carregando && !res ? <p class="vazio">Carregando…</p> : <div class="rolavel grande"><table>
          <thead><tr><th>Nome</th><th class="n">Tamanho</th><th>Modificado</th><th /></tr></thead>
          <tbody>
            {res?.pastas.map((p: string) => <tr key={p}><td colSpan={4}><button class="link" onClick={() => setPrefixo(p)}>📁 {p.slice(prefixo.length)}</button></td></tr>)}
            {res?.objetos.map((o: any) => <tr key={o.chave} class={previa?.chave === o.chave ? "sel" : ""}>
              <td class="quebra"><button class="link" onClick={() => ver(o.chave)}>{o.nome}</button></td><td class="n">{bytes(o.bytes)}</td><td>{dataHora(o.modificado)}</td>
              <td><a class="botao" href={`/api/v1/objetos/baixar?chave=${encodeURIComponent(o.chave)}`} aria-label={`Baixar ${o.nome}`}>↓</a></td>
            </tr>)}
          </tbody>
        </table>{res && !res.pastas.length && !res.objetos.length && <p class="vazio">Pasta vazia.</p>}</div>}
        {res?.truncado && <p class="sub">Mostrando os 1.000 primeiros objetos.</p>}
      </section>
      <section class="cartao previa">
        {!previa ? <p class="vazio">Selecione um arquivo para ver a prévia.</p> : <>
          <h2 class="quebra">{previa.chave.split("/").pop()}</h2>
          <p class="sub">{bytes(previa.bytes)} comprimido{previa.cortado ? " · prévia dos primeiros 64 KB" : ""}</p>
          {previa.binario ? <p class="vazio">Arquivo binário (xlsx). Use o botão de download.</p> : <pre tabIndex={0}>{previa.texto}</pre>}
        </>}
      </section>
    </div>
  );
}
