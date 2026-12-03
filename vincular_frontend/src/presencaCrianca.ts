import { diaDaSemanaISO, somarDias } from "./calendario.ts";
import type { RegistroPresenca, Situacao } from "./tipos.ts";

/** Dias (ISO, 1 = segunda) em que a criança tem aula. */
export function diasComAula(turmas: { dia_semana: number }[]): Set<number> {
  return new Set(turmas.map((t) => t.dia_semana));
}

/** A data mais útil para abrir: hoje, se tem aula; senão, a última aula antes de hoje
 * (ou a próxima, se a matrícula mais antiga ainda não tinha começado naquela data). */
export function dataSugerida(dias: Set<number>, hoje: string, inicio?: string): string {
  if (dias.size === 0 || dias.has(diaDaSemanaISO(hoje))) return hoje;
  const anterior = aulaVizinha(dias, hoje, -1);
  return inicio && anterior < inicio ? aulaVizinha(dias, hoje, 1) : anterior;
}

/** Próxima (passo 1) ou anterior (passo -1) data em que a criança tem aula. */
export function aulaVizinha(dias: Set<number>, data: string, passo: 1 | -1): string {
  if (dias.size === 0) return somarDias(data, passo);
  let atual = data;
  for (let i = 0; i < 7; i += 1) {
    atual = somarDias(atual, passo);
    if (dias.has(diaDaSemanaISO(atual))) return atual;
  }
  return atual;
}

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** Agrupa o histórico (já em ordem de data decrescente) por mês: "dezembro de 2026". */
export function agruparPorMes(historico: RegistroPresenca[]): { mes: string; registros: RegistroPresenca[] }[] {
  const grupos: { mes: string; registros: RegistroPresenca[] }[] = [];
  for (const r of historico) {
    const [ano, mes] = r.data.split("-").map(Number);
    const rotulo = `${MESES[mes - 1]} de ${ano}`;
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.mes === rotulo) ultimo.registros.push(r);
    else grupos.push({ mes: rotulo, registros: [r] });
  }
  return grupos;
}

export const COR_SITUACAO: Record<Situacao, string> = {
  presente: "bg-green-100 text-green-800",
  atrasado: "bg-amber-100 text-amber-800",
  ausente: "bg-red-100 text-red-700",
  ausente_justificada: "bg-blue-100 text-blue-800",
};

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  presente: "Presente",
  atrasado: "Atrasado",
  ausente: "Faltou",
  ausente_justificada: "Falta justificada",
};
