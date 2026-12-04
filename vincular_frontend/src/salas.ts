import type { DiaTurma, Turma } from "./tipos.ts";

/** As duas colunas da grade: o 1º horário (D1) e o 2º (D2) do dia. */
export const COLUNAS_GRADE: { horario: "D1" | "D2"; rotulo: string; horas: string }[] = [
  { horario: "D1", rotulo: "1º horário", horas: "13:30–15h" },
  { horario: "D2", rotulo: "2º horário", horas: "15:30–17h" },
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

export function chaveCelula(letra: string, horario: string): string {
  return `${letra}-${horario}`;
}

/** Turmas de uma sala indexadas pela célula da grade (letra + horário). */
export function gradeDaSala(turmas: Turma[], salaId: number): Map<string, Turma> {
  const grade = new Map<string, Turma>();
  for (const t of turmas) {
    if (t.sala === salaId) grade.set(chaveCelula(t.letra, t.horario), t);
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

// ---------------------------------------------------------------- busca e filtros das salas

export type FiltroSituacao = "todas" | "com_vagas" | "lotadas" | "sem_turmas" | "sem_monitor";

export const FILTROS_SITUACAO: { valor: FiltroSituacao; rotulo: string }[] = [
  { valor: "todas", rotulo: "Todas" },
  { valor: "com_vagas", rotulo: "Com vagas" },
  { valor: "lotadas", rotulo: "Com turma lotada" },
  { valor: "sem_turmas", rotulo: "Sem turmas" },
  { valor: "sem_monitor", rotulo: "Sem monitor" },
];

function semAcento(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Filtra as salas pela busca (nome ou monitor, sem acento), situação e se mostra as inativas. */
export function filtrarSalas<S extends { id: number; nome: string; ativa: boolean; profissional: number | null; profissional_nome?: string | null }>(
  salas: S[],
  turmas: Turma[],
  filtro: { busca: string; situacao: FiltroSituacao; inativas: boolean },
): S[] {
  const termo = semAcento(filtro.busca.trim());
  return salas.filter((s) => {
    if (!filtro.inativas && !s.ativa) return false;
    if (termo && ![s.nome, s.profissional_nome ?? ""].some((t) => semAcento(t).includes(termo))) return false;
    const daSala = turmas.filter((t) => t.sala === s.id);
    switch (filtro.situacao) {
      case "com_vagas":
        return daSala.some((t) => (t.ocupadas ?? 0) < t.capacidade);
      case "lotadas":
        return daSala.some((t) => (t.ocupadas ?? 0) >= t.capacidade);
      case "sem_turmas":
        return daSala.length === 0;
      case "sem_monitor":
        return s.profissional === null;
      default:
        return true;
    }
  });
}

/** "6–10 anos", "8 anos" ou null (turma vazia ou sem datas de nascimento). */
export function rotuloFaixaIdade(min: number | null | undefined, max: number | null | undefined): string | null {
  if (min == null || max == null) return null;
  return min === max ? `${min} ${min === 1 ? "ano" : "anos"}` : `${min}–${max} anos`;
}

export type Encaixe = "dentro" | "perto" | "fora";

/**
 * Se uma criança combina com a faixa de idade da turma: dentro da faixa, a 1 ano dela ("perto") ou fora.
 * null quando não dá para saber (sem data de nascimento ou turma sem idades).
 */
export function encaixeNaFaixa(idade: number | null, min: number | null | undefined, max: number | null | undefined): Encaixe | null {
  if (idade === null || min == null || max == null) return null;
  if (idade >= min && idade <= max) return "dentro";
  return idade >= min - 1 && idade <= max + 1 ? "perto" : "fora";
}

/** Idades de uma lista (ignora quem não tem data): mínimo, máximo, média e quantas sem data. */
export function resumoIdades(idades: (number | null)[]): { min: number | null; max: number | null; media: number | null; semData: number } {
  const validas = idades.filter((i): i is number => i !== null);
  if (validas.length === 0) return { min: null, max: null, media: null, semData: idades.length };
  return {
    min: Math.min(...validas),
    max: Math.max(...validas),
    media: Math.round((10 * validas.reduce((a, b) => a + b, 0)) / validas.length) / 10,
    semData: idades.length - validas.length,
  };
}
