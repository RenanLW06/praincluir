import assert from "node:assert/strict";
import { test } from "node:test";

import { menuDoPerfil, paginaDoHash, paginaInicial } from "./menu.ts";

test("administrador começa na visão geral; monitor, na presença", () => {
  assert.equal(paginaInicial("administrador"), "visao");
  assert.equal(paginaInicial("monitor"), "presenca");
});

test("monitor não vê itens só do administrador", () => {
  const ids = menuDoPerfil("monitor").map((i) => i.id);
  assert.deepEqual(ids, ["criancas", "presenca"]);
  assert.equal(menuDoPerfil("administrador").length, 7);
});

test("hash válido abre a página; inválido, indisponível ou proibido volta ao início", () => {
  assert.equal(paginaDoHash("#/presenca", "administrador"), "presenca");
  assert.equal(paginaDoHash("#/visao", "monitor"), "presenca"); // proibida para monitor
  assert.equal(paginaDoHash("#/criancas", "administrador"), "criancas"); // módulo agora disponível
  assert.equal(paginaDoHash("#/importacao", "administrador"), "importacao");
  assert.equal(paginaDoHash("#/importacao", "monitor"), "presenca"); // só administrador importa
  assert.equal(paginaDoHash("#/salas", "administrador"), "salas");
  assert.equal(paginaDoHash("#/salas", "monitor"), "presenca");
  assert.equal(paginaDoHash("#/monitores", "administrador"), "monitores");
  assert.equal(paginaDoHash("#/monitores", "monitor"), "presenca"); // só administrador gerencia acessos
  assert.equal(paginaDoHash("#/historico", "administrador"), "historico");
  assert.equal(paginaDoHash("#/historico", "monitor"), "presenca");
  assert.equal(paginaDoHash("#/qualquer", "monitor"), "presenca");
  assert.equal(paginaDoHash("", "administrador"), "visao");
});
