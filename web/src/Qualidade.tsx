import { useEffect, useState } from "preact/hooks";
import { api, dataHora, num } from "./api";
import { AjudaLink } from "./Dica";

const DIMENSOES: [string, string, string][] = [
  ["atualidade", "Atualidade", "As fontes foram coletadas dentro do prazo?"],
  ["validade", "Validade", "Os valores estão em faixas possíveis?"],
  ["completude", "Completude", "As tabelas finais estão inteiras?"],
  ["consistencia", "Consistência", "As fontes e os processos concordam entre si?"],
];
const ESTADO: Record<string, [string, string]> = { ok: ["✓ OK", "sucesso"], alerta: ["! Alerta", "concluida_com_erros"], falha: ["✕ Falha", "falha"] };
const FONTES: Record<string, string> = {
  apac_api: "APAC: leituras de 24 h", apac_xlsx: "APAC: histórico diário", compesa_areas: "Compesa: áreas", compesa_calendario: "Compesa: calendário",
  compesa_relatorio: "Compesa: relatório mensal", gold_chuva: "Superfície de chuva (Postgres)", spark_chuva: "Superfície de chuva (PySpark)", ibge_municipios: "IBGE: municípios",
  infodengue: "InfoDengue", openmeteo_obs: "Open-Meteo: observado", openmeteo_previsao: "Open-Meteo: previsão",
};

export default function Qualidade() {
  const [regras, setRegras] = useState<any[] | null>(null);
  const [fontes, setFontes] = useState<any[]>([]);
  const [erro, setErro] = useState("");
  useEffect(() => {
    Promise.all([api<any[]>("/api/v1/qualidade"), api<any>("/api/v1/meta")]).then(([q, m]) => { setRegras(q); setFontes(m.fontes); }).catch((e) => setErro(e.message));
  }, []);
  const ok = regras?.filter((r) => r.status === "ok").length ?? 0;
  const valor = (r: any) => (r.valor == null ? "—" : r.dimensao === "atualidade" ? `${num(r.valor)} h` : num(r.valor, 0));
  return (
    <div class="pagina qualidade">
      <header><h1>Qualidade dos dados<AjudaLink /></h1>
        <p class="sub">{regras ? `${ok} de ${regras.length} verificações ok${regras[0] ? ` · última execução em ${dataHora(regras[0].executado_em)}` : ""}` : "Carregando…"}</p>
      </header>
      {erro && <p class="alerta" role="alert">{erro}</p>}
      <div class="qualidade-grade">
        {DIMENSOES.map(([id, nome, pergunta]) => (
          <section class="cartao" key={id}>
            <h2>{nome}</h2><p class="sub">{pergunta}</p>
            <div class="rolavel" tabIndex={0} role="region" aria-label={`Verificações de ${nome}`}><table><caption class="sr-only">Verificações de {nome}</caption>
              <thead><tr><th scope="col">Verificação</th><th scope="col" class="n">Valor</th><th scope="col" class="n">Limite</th><th scope="col">Status</th></tr></thead>
              <tbody>{regras?.filter((r) => r.dimensao === id).map((r) => <tr key={r.regra}><td class="quebra">{r.detalhe}</td><td class="n">{valor(r)}</td><td class="n">{r.limite}</td><td><span class={`estado ${ESTADO[r.status][1]}`}>{ESTADO[r.status][0]}</span></td></tr>)}</tbody>
            </table></div>
          </section>
        ))}
      </div>
      <section class="cartao"><h2>Atualização das fontes</h2>
        <div class="rolavel" tabIndex={0} role="region" aria-label="Última coleta de cada fonte"><table><caption class="sr-only">Última coleta de cada fonte</caption>
          <thead><tr><th scope="col">Fonte</th><th scope="col">Última coleta com sucesso</th><th scope="col">Dado mais recente</th><th scope="col">Última falha</th></tr></thead>
          <tbody>{fontes.map((f) => <tr key={f.fonte}><td>{FONTES[f.fonte] ?? f.fonte}</td><td>{dataHora(f.ultimo_sucesso)}</td><td>{f.ultimo_dado ? f.ultimo_dado.slice(0, 10).split("-").reverse().join("/") : "—"}</td><td>{dataHora(f.ultima_falha)}</td></tr>)}</tbody>
        </table></div>
      </section>
    </div>
  );
}
