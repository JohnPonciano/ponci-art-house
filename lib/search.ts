/* Termo de busca seguro para o filtro `or(...ilike...)` do PostgREST: tira os caracteres que mudam a
   sintaxe do filtro (vírgula, parênteses, aspas), junta espaços e limita o tamanho. O `_` fica: é válido
   nos @ (ex.: @ana_silva). Sem imports: roda em `node --test`. */
export function searchTerm(q?: string | null, max = 60): string {
  return (q || "").replace(/[%,()*\\"']/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}
/** Escapa os curingas do LIKE (`_` e `%`) para que valham como texto: `ana_silva` não casa com `ana-silva`. */
export const likeLiteral = (t: string) => t.replace(/[\\%_]/g, (m) => "\\" + m);
