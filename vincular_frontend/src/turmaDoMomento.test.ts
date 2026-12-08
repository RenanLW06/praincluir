import assert from "node:assert/strict";
import test from "node:test";

import { turmasDeHoje } from "./turmaDoMomento.ts";
import type { DiaTurma, Turma } from "./tipos.ts";

const dias = [{ letra: "A", dia_semana: 1 }, { letra: "B", dia_semana: 2 }] as DiaTurma[];
const turma = (id: number, letra: string, horario: string) => ({ id, letra, horario, sala_nome: "Judô" }) as Turma;
const turmas = [turma(1, "A", "D1"), turma(2, "A", "D2"), turma(3, "B", "D2")];
const SEGUNDA = "2026-12-07";
const as = (h: number, m: number) => new Date(2026, 11, 7, h, m);

test("abre a turma do horário de agora", () => {
  assert.equal(turmasDeHoje(turmas, dias, SEGUNDA, as(13, 40)).escolhida?.id, 1);
  assert.equal(turmasDeHoje(turmas, dias, SEGUNDA, as(15, 14)).escolhida?.id, 1);
  assert.equal(turmasDeHoje(turmas, dias, SEGUNDA, as(15, 15)).escolhida?.id, 2);
  assert.equal(turmasDeHoje(turmas, dias, SEGUNDA, as(9, 0)).escolhida?.id, 1); // de manhã: a primeira do dia
  assert.deepEqual(turmasDeHoje(turmas, dias, SEGUNDA, as(13, 40)).hoje.map((t) => t.id), [1, 2]);
});

test("só um horário no dia: abre ele, seja qual for a hora", () => {
  assert.equal(turmasDeHoje(turmas, dias, "2026-12-08", as(13, 40)).escolhida?.id, 3);
});

test("dia sem turma", () => {
  assert.deepEqual(turmasDeHoje(turmas, dias, "2026-12-12", as(13, 40)), { hoje: [], escolhida: null });
});
