// Termo da busca da Comunidade: não pode quebrar o filtro do PostgREST nem virar curinga. Rodar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { searchTerm, likeLiteral } from "../../lib/search.ts";

test("tira o que muda a sintaxe do filtro ou vira curinga", () => {
  assert.equal(searchTerm("óleo, tela (grande)"), "óleo tela grande");
  assert.equal(searchTerm("100%*"), "100");
  assert.equal(searchTerm(`a"b'c\\d`), "a b c d");
});
test("mantém ponto e @ (handles como @ponci.art)", () => assert.equal(searchTerm("@ponci.art"), "@ponci.art"));
test("junta espaços, corta no limite e aceita vazio", () => {
  assert.equal(searchTerm("  são   paulo  "), "são paulo");
  assert.equal(searchTerm("x".repeat(80)).length, 60);
  assert.equal(searchTerm(undefined), "");
});

test("mantém _ dos @ e o escapa como texto no LIKE", () => {
  assert.equal(searchTerm("@ana_silva"), "@ana_silva");
  assert.equal(likeLiteral("ana_silva"), "ana\\_silva");
  assert.equal(likeLiteral("a\\b%"), "a\\\\b\\%");
});
