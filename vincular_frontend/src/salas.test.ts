import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COLUNAS_GRADE, chaveCelula, filtrarSalas, gradeDaSala, linhasDaGrade, nivelOcupacao, porcentagem, resumoDaSala,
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

test("a grade tem duas colunas: 1º e 2º horário", () => {
  assert.deepEqual(COLUNAS_GRADE.map((c) => [c.horario, c.rotulo, c.horas]), [
    ["D1", "1º horário", "13:30–15h"],
    ["D2", "2º horário", "15:30–17h"],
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

test("filtro das salas: busca sem acento por nome ou monitor, situação e inativas", () => {
  const salas = [
    { id: 1, nome: "Música Keyliane", ativa: true, profissional: 7, profissional_nome: "Joana" },
    { id: 2, nome: "Judô", ativa: true, profissional: null, profissional_nome: null },
    { id: 3, nome: "Dança", ativa: false, profissional: 8, profissional_nome: "Rita" },
  ];
  const turmas = [turma(1, 1, "A", "D1", 6), turma(2, 1, "B", "D1", 2), turma(3, 2, "A", "D2", 1)];
  const ids = (f: Partial<Parameters<typeof filtrarSalas>[2]>) =>
    filtrarSalas(salas, turmas, { busca: "", situacao: "todas", inativas: false, ...f }).map((s) => s.id);
  assert.deepEqual(ids({}), [1, 2]);
  assert.deepEqual(ids({ inativas: true }), [1, 2, 3]);
  assert.deepEqual(ids({ busca: "musica" }), [1]);
  assert.deepEqual(ids({ busca: "JOANA" }), [1]);
  assert.deepEqual(ids({ situacao: "lotadas" }), [1]);
  assert.deepEqual(ids({ situacao: "com_vagas" }), [1, 2]);
  assert.deepEqual(ids({ situacao: "sem_monitor" }), [2]);
  assert.deepEqual(ids({ situacao: "sem_turmas", inativas: true }), [3]);
});

test("faixa de idade da turma e se a criança encaixa", async () => {
  const { encaixeNaFaixa, resumoIdades, rotuloFaixaIdade } = await import("./salas.ts");
  assert.equal(rotuloFaixaIdade(6, 10), "6–10 anos");
  assert.equal(rotuloFaixaIdade(8, 8), "8 anos");
  assert.equal(rotuloFaixaIdade(null, null), null);
  assert.equal(encaixeNaFaixa(7, 6, 8), "dentro");
  assert.equal(encaixeNaFaixa(9, 6, 8), "perto");
  assert.equal(encaixeNaFaixa(12, 6, 8), "fora");
  assert.equal(encaixeNaFaixa(null, 6, 8), null);
  assert.equal(encaixeNaFaixa(7, null, null), null);
  assert.deepEqual(resumoIdades([6, 9, null, 8]), { min: 6, max: 9, media: 7.7, semData: 1 });
  assert.deepEqual(resumoIdades([null]), { min: null, max: null, media: null, semData: 1 });
});
