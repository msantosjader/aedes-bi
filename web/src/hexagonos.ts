import { api } from "./api";

let nomes: Record<string, string> = {};
let carga: Promise<void> | null = null;

/** Carrega uma vez os nomes da malha, que é fixa. Se falhar, o código continua identificando o hexágono. */
export function carregarNomesHexagono() {
  carga ??= api<Record<string, string>>("/api/v1/hexagonos/nomes").then((n) => { nomes = n; }).catch(() => { carga = null; });
  return carga;
}

export const nomeHexagono = (id: string | number) => nomes[String(id)] ?? `Hexágono ${id}`;
