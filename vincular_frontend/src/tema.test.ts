import assert from "node:assert/strict";
import { test } from "node:test";

import { temaInicial } from "./tema.ts";

test("escolha salva vence o sistema", () => {
  assert.equal(temaInicial("claro", true), "claro");
  assert.equal(temaInicial("escuro", false), "escuro");
});

test("sem escolha (ou valor estranho), segue o sistema", () => {
  assert.equal(temaInicial(null, true), "escuro");
  assert.equal(temaInicial(null, false), "claro");
  assert.equal(temaInicial("azul", true), "escuro");
});
