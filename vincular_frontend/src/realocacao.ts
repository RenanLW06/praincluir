import { diaDaSemanaISO, somarDias } from "./calendario.ts";
import type { DiaTurma, Turma } from "./tipos.ts";

/** Próxima data (a partir de hoje, inclusive) em que a turma tem aula. */
export function proximaAulaDaTurma(turma: Pick<Turma, "letra">, dias: DiaTurma[], hojeISO: string): string {
  const dia = dias.find((d) => d.letra === turma.letra)?.dia_semana;
  if (!dia) return hojeISO;
  let data = hojeISO;
  for (let i = 0; i < 7 && diaDaSemanaISO(data) !== dia; i++) data = somarDias(data, 1);
  return data;
}

/**
 * Para onde dá para levar as crianças: turmas do mesmo dia (outra turma), primeiro as do mesmo
 * horário e, entre elas, as com mais vagas.
 */
export function destinosPossiveis(turmas: Turma[], origem: Turma): Turma[] {
  const vagas = (t: Turma) => t.capacidade - (t.ocupadas ?? 0);
  return turmas
    .filter((t) => t.id !== origem.id && t.letra === origem.letra && t.ano === origem.ano)
    .sort((a, b) =>
      Number(b.horario === origem.horario) - Number(a.horario === origem.horario) ||
      vagas(b) - vagas(a) ||
      a.sala_nome.localeCompare(b.sala_nome, "pt-BR"));
}
