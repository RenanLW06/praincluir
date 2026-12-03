import assert from "node:assert/strict";
import { test } from "node:test";

import { menuDoPerfil, paginaDoHash, paginaInicial } from "./menu.ts";

test("administrador começa na visão geral; monitor, nas crianças", () => {
  assert.equal(paginaInicial("administrador"), "visao");
  assert.equal(paginaInicial("monitor"), "criancas");
});

test("monitor não vê itens só do administrador", () => {
  const ids = menuDoPerfil("monitor").map((i) => i.id);
  assert.deepEqual(ids, ["criancas", "diario"]); // presença é só do administrador
  assert.equal(menuDoPerfil("administrador").length, 9);
});

test("hash válido abre a página; inválido, indisponível ou proibido volta ao início", () => {
  assert.equal(paginaDoHash("#/presenca", "administrador"), "presenca");
  assert.equal(paginaDoHash("#/presenca", "monitor"), "criancas"); // monitor não registra presença
  assert.equal(paginaDoHash("#/diario", "monitor"), "diario"); // monitor escreve o diário das salas dele
  assert.equal(paginaDoHash("#/visao", "monitor"), "criancas"); // proibida para monitor
  assert.equal(paginaDoHash("#/criancas", "administrador"), "criancas"); // módulo agora disponível
  assert.equal(paginaDoHash("#/importacao", "administrador"), "importacao");
  assert.equal(paginaDoHash("#/importacao", "monitor"), "criancas"); // só administrador importa
  assert.equal(paginaDoHash("#/salas", "administrador"), "salas");
  assert.equal(paginaDoHash("#/salas", "monitor"), "criancas");
  assert.equal(paginaDoHash("#/monitores", "administrador"), "monitores");
  assert.equal(paginaDoHash("#/monitores", "monitor"), "criancas"); // só administrador gerencia acessos
  assert.equal(paginaDoHash("#/relatorios", "administrador"), "relatorios");
  assert.equal(paginaDoHash("#/relatorios", "monitor"), "criancas"); // painel é da coordenação
  assert.equal(paginaDoHash("#/historico", "administrador"), "historico");
  assert.equal(paginaDoHash("#/historico", "monitor"), "criancas");
  assert.equal(paginaDoHash("#/qualquer", "monitor"), "criancas");
  assert.equal(paginaDoHash("", "administrador"), "visao");
});
