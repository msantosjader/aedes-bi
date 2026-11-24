/**
 * Separa o número do texto livre da planilha, como "RUA TINHORÃO, 160" ou "Rua: Mearim n° 55".
 * Sem número claro no fim, ou se sobrar só uma palavra como "TRAVESSA 5", não separa (D36).
 */
export function separarNumero(endereco: string): [string, string] | null {
  const s = endereco.trim().replace(/\s+/g, " ");
  const limpar = (rua: string) => rua.replace(/[\s,.:;-]+$/, "").trim();
  const sn = s.match(/^(.*?)[\s,.;-]*\b(?:s\s*\/\s*n|s\.\s*n)\.?$/i);
  const m = sn ? null : s.match(/^(.*?)(?:\s*,\s*|\s+-\s*|\s+)(?:[nN][º°oO]?\.?\s*|[nN][uúUÚ][mM][eE][rR][oO]\s*)?(\d+(?:\s*-?\s*[A-Za-z])?)$/);
  const rua = limpar((sn ?? m)?.[1] ?? "");
  if (rua.split(" ").length < 2) return null;
  return [rua, sn ? "s/n" : m![2].replace(/\s+/g, "")];
}
