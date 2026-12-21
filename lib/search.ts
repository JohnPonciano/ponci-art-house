/* Termo de busca seguro para o filtro `or(...ilike...)` do PostgREST: tira os caracteres que mudam a
   sintaxe do filtro ou viram curinga, junta espaços e limita o tamanho. Sem imports: roda em `node --test`. */
export function searchTerm(q?: string | null, max = 60): string {
  return (q || "").replace(/[%_,()*\\"']/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}
