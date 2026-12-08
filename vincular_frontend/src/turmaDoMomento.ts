import { turmasDoDia } from "./calendario.ts";
import type { DiaTurma, Turma } from "./tipos.ts";

// O 1º horário vai até 15h e o 2º começa 15:30: a partir de 15:15 a tela já mostra o 2º.
const VIRADA_DO_HORARIO = 15 * 60 + 15;

/** As turmas de hoje e qual delas abrir primeiro (a do horário de agora). */
export function turmasDeHoje(turmas: Turma[], dias: DiaTurma[], dataISO: string, agora: Date): {
  hoje: Turma[];
  escolhida: Turma | null;
} {
  const hoje = turmasDoDia(turmas, dias, dataISO);
  if (hoje.length === 0) return { hoje, escolhida: null };
  const minutos = agora.getHours() * 60 + agora.getMinutes();
  const horario = minutos < VIRADA_DO_HORARIO ? "D1" : "D2";
  const escolhida = hoje.find((t) => t.horario === horario) ?? (horario === "D1" ? hoje[0] : hoje[hoje.length - 1]);
  return { hoje, escolhida };
}
