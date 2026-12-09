import assert from "node:assert/strict";
import { test } from "node:test";

import { destinosPossiveis, proximaAulaDaTurma } from "./realocacao.ts";
import type { DiaTurma, Turma } from "./tipos.ts";

const DIAS: DiaTurma[] = ["A", "B", "C", "D", "E"].map((letra, i) => ({ letra, dia_semana: i + 1 }));

function turma(id: number, sala: string, letra: string, horario: "D1" | "D2", ocupadas = 0): Turma {
  return { id, sala: id, sala_nome: sala, letra, horario, capacidade: 6, ano: 2026, ocupadas };
}

test("proximaAulaDaTurma: hoje se for o dia, senão o próximo", () => {
  // 2026-12-09 é quarta (C).
  assert.equal(proximaAulaDaTurma({ letra: "C" }, DIAS, "2026-12-09"), "2026-12-09");
  assert.equal(proximaAulaDaTurma({ letra: "D" }, DIAS, "2026-12-09"), "2026-12-10");
  assert.equal(proximaAulaDaTurma({ letra: "A" }, DIAS, "2026-12-09"), "2026-12-14");
});

test("destinosPossiveis: mesmo dia, mesmo horário primeiro, mais vagas antes", () => {
  const origem = turma(1, "Judô", "C", "D1");
  const lista = [
    origem,
    turma(2, "Arte", "C", "D1", 5),
    turma(3, "Música", "C", "D1", 2),
    turma(4, "Dança", "C", "D2", 0),
    turma(5, "Xadrez", "D", "D1", 0),
  ];
  assert.deepEqual(destinosPossiveis(lista, origem).map((t) => t.sala_nome), ["Música", "Arte", "Dança"]);
});
