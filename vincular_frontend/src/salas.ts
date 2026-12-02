import type { DiaTurma, Turma } from "./tipos.ts";

/** As quatro colunas da grade: cada horário (D1/D2) tem dois tempos de 1h. */
export const COLUNAS_GRADE: { horario: "D1" | "D2"; tempo: 1 | 2; rotulo: string; horas: string }[] = [
  { horario: "D1", tempo: 1, rotulo: "D1 · 1º tempo", horas: "13:30–14:30" },
  { horario: "D1", tempo: 2, rotulo: "D1 · 2º tempo", horas: "14:30–15:30" },
  { horario: "D2", tempo: 1, rotulo: "D2 · 1º tempo", horas: "15:30–16:30" },
  { horario: "D2", tempo: 2, rotulo: "D2 · 2º tempo", horas: "16:30–17:30" },
];

const NOMES_CURTOS: Record<number, string> = {
  1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo",
};

/** Linhas da grade: uma por letra (A = segunda...), na ordem da semana. */
export function linhasDaGrade(dias: DiaTurma[]): { letra: string; dia: string }[] {
  return [...dias]
    .sort((a, b) => a.dia_semana - b.dia_semana)
    .map((d) => ({ letra: d.letra, dia: NOMES_CURTOS[d.dia_semana] ?? d.letra }));
}

export function chaveCelula(letra: string, horario: string, tempo: number): string {
  return `${letra}-${horario}-${tempo}`;
}

/** Turmas de uma sala indexadas pela célula da grade (letra + horário + tempo). */
export function gradeDaSala(turmas: Turma[], salaId: number): Map<string, Turma> {
  const grade = new Map<string, Turma>();
  for (const t of turmas) {
    if (t.sala === salaId) grade.set(chaveCelula(t.letra, t.horario, t.tempo), t);
  }
  return grade;
}

export interface ResumoSala {
  turmas: number;
  ocupadas: number;
  capacidade: number;
}

export function resumoDaSala(turmas: Turma[], salaId: number): ResumoSala {
  const daSala = turmas.filter((t) => t.sala === salaId);
  return {
    turmas: daSala.length,
    ocupadas: daSala.reduce((soma, t) => soma + (t.ocupadas ?? 0), 0),
    capacidade: daSala.reduce((soma, t) => soma + t.capacidade, 0),
  };
}

export type Ocupacao = "vazia" | "livre" | "quase" | "lotada";

/** Lotada no limite; "quase" quando sobra 1 vaga (ou menos de 20%). */
export function nivelOcupacao(ocupadas: number, capacidade: number): Ocupacao {
  if (ocupadas >= capacidade) return "lotada";
  if (ocupadas === 0) return "vazia";
  const livres = capacidade - ocupadas;
  return livres <= 1 || livres / capacidade < 0.2 ? "quase" : "livre";
}

export function porcentagem(ocupadas: number, capacidade: number): number {
  if (capacidade <= 0) return 0;
  return Math.min(100, Math.round((ocupadas / capacidade) * 100));
}
