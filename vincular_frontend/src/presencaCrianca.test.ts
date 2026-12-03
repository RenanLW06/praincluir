import assert from "node:assert/strict";
import { test } from "node:test";

import { agruparPorMes, aulaVizinha, dataSugerida, diasComAula } from "./presencaCrianca.ts";
import type { RegistroPresenca } from "./tipos.ts";

// 2026-12-07 é segunda; 2026-12-09, quarta.
const SEG_QUA = diasComAula([{ dia_semana: 1 }, { dia_semana: 3 }]);

test("data sugerida: hoje se tem aula, senão a última aula", () => {
  assert.equal(dataSugerida(SEG_QUA, "2026-12-09"), "2026-12-09");
  assert.equal(dataSugerida(SEG_QUA, "2026-12-11"), "2026-12-09"); // sexta -> quarta
  assert.equal(dataSugerida(SEG_QUA, "2026-12-08"), "2026-12-07"); // terça -> segunda
  assert.equal(dataSugerida(new Set(), "2026-12-12"), "2026-12-12");
  // Matrícula começou depois da última aula: vai para a próxima.
  assert.equal(dataSugerida(SEG_QUA, "2026-12-11", "2026-12-10"), "2026-12-14");
});

test("aula vizinha pula para o próximo dia com aula", () => {
  assert.equal(aulaVizinha(SEG_QUA, "2026-12-07", 1), "2026-12-09");
  assert.equal(aulaVizinha(SEG_QUA, "2026-12-09", 1), "2026-12-14");
  assert.equal(aulaVizinha(SEG_QUA, "2026-12-07", -1), "2026-12-02");
  assert.equal(aulaVizinha(new Set(), "2026-12-07", -1), "2026-12-06");
});

test("histórico agrupado por mês, na ordem recebida", () => {
  const r = (id: number, data: string) =>
    ({ id, data, turma: 1, sala: "S", letra: "A", dia_semana: 1, horario: "D1", ano: 2026, situacao: "presente", justificativa: null, registrado_por: "X" }) as RegistroPresenca;
  const grupos = agruparPorMes([r(1, "2026-12-07"), r(2, "2026-12-02"), r(3, "2026-11-30")]);
  assert.deepEqual(grupos.map((g) => [g.mes, g.registros.map((x) => x.id)]), [
    ["dezembro de 2026", [1, 2]],
    ["novembro de 2026", [3]],
  ]);
});
