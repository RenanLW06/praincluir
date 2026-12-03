import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COLUNAS_GRADE, chaveCelula, gradeDaSala, linhasDaGrade, nivelOcupacao, porcentagem, resumoDaSala,
} from "./salas.ts";
import type { Turma } from "./tipos.ts";

function turma(id: number, sala: number, letra: string, horario: "D1" | "D2", ocupadas = 0): Turma {
  return { id, sala, sala_nome: `Sala ${sala}`, letra, horario, capacidade: 6, ano: 2026, ocupadas };
}

test("linhas seguem a ordem da semana, com o nome do dia", () => {
  const linhas = linhasDaGrade([
    { letra: "C", dia_semana: 3 }, { letra: "A", dia_semana: 1 }, { letra: "B", dia_semana: 2 },
  ]);
  assert.deepEqual(linhas, [
    { letra: "A", dia: "Segunda" }, { letra: "B", dia: "Terça" }, { letra: "C", dia: "Quarta" },
  ]);
});

test("a grade só traz as turmas da sala escolhida", () => {
  const turmas = [turma(1, 10, "A", "D1"), turma(2, 10, "B", "D2"), turma(3, 20, "A", "D1")];
  const grade = gradeDaSala(turmas, 10);
  assert.equal(grade.size, 2);
  assert.equal(grade.get(chaveCelula("A", "D1"))?.id, 1);
  assert.equal(grade.get(chaveCelula("B", "D2"))?.id, 2);
  assert.equal(grade.has(chaveCelula("A", "D2")), false);
});

test("resumo soma turmas, vagas ocupadas e capacidade", () => {
  const turmas = [turma(1, 10, "A", "D1", 4), turma(2, 10, "B", "D1", 6), turma(3, 20, "A", "D1", 2)];
  assert.deepEqual(resumoDaSala(turmas, 10), { turmas: 2, ocupadas: 10, capacidade: 12 });
  assert.deepEqual(resumoDaSala(turmas, 99), { turmas: 0, ocupadas: 0, capacidade: 0 });
});

test("a grade tem duas colunas: D1 é o 1º tempo e D2 o 2º", () => {
  assert.deepEqual(COLUNAS_GRADE.map((c) => [c.horario, c.rotulo, c.horas]), [
    ["D1", "D1 · 1º tempo", "13:30–15:30"],
    ["D2", "D2 · 2º tempo", "15:30–17:30"],
  ]);
});

test("nível de ocupação", () => {
  assert.equal(nivelOcupacao(0, 6), "vazia");
  assert.equal(nivelOcupacao(3, 6), "livre");
  assert.equal(nivelOcupacao(5, 6), "quase");
  assert.equal(nivelOcupacao(6, 6), "lotada");
  assert.equal(nivelOcupacao(7, 6), "lotada"); // realocação pode passar do limite
  assert.equal(porcentagem(3, 6), 50);
  assert.equal(porcentagem(9, 6), 100);
  assert.equal(porcentagem(1, 0), 0);
});
