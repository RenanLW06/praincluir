import assert from "node:assert/strict";
import { test } from "node:test";

import { caminhoQr, codigoVLido } from "./codigoV.ts";

test("reconhece o Código V lido pelo leitor ou digitado", () => {
  assert.equal(codigoVLido("V0736"), "V0736");
  assert.equal(codigoVLido(" v 0736\n"), "V0736");
  assert.equal(codigoVLido("VINCULAR:V0736"), "V0736");
  assert.equal(codigoVLido("Maria"), null);
  assert.equal(codigoVLido("0736"), null);
  assert.equal(codigoVLido("Vitória"), null);
});

test("QR do código é um quadrado de módulos", () => {
  const { lado, d } = caminhoQr("V0736");
  assert.equal(lado, 21); // versão 1
  assert.ok(d.startsWith("M0 0h1v1h-1z")); // canto do padrão de posição é escuro
  assert.ok((d.match(/M/g) ?? []).length > 100);
});
