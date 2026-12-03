// Regras puras do painel de relatórios (sem React), para poder testar.
import { diaDaSemanaISO, paraISO, somarDias } from "./calendario.ts";

export type Agrupar = "dia" | "semana" | "mes";
export type Horario = "" | "D1" | "D2";
export type Preset = "7d" | "30d" | "mes" | "90d" | "ano" | "personalizado";
export type ChaveSituacao = "presente" | "atrasado" | "ausente_justificada" | "ausente";

export interface Contagens {
  presente: number;
  atrasado: number;
  ausente_justificada: number;
  ausente: number;
  registros: number;
  contadas: number;
  taxa: number | null;
}

export interface Relatorio {
  filtro: { de: string; ate: string; sala: number | null; horario: string | null; agrupar: Agrupar };
  anterior: Contagens & { de: string; ate: string };
  totais: Contagens & {
    dias_com_aula: number;
    media_por_dia: number | null;
    criancas_atendidas: number;
    criancas_matriculadas: number;
  };
  serie: (Contagens & { periodo: string })[];
  por_sala: (Contagens & { sala: number; nome: string })[];
  por_horario: (Contagens & { horario: string })[];
  por_dia_semana: (Contagens & { dia_semana: number })[];
  mapa_calor: (Contagens & { sala: number; dia_semana: number })[];
  criancas: (Contagens & { crianca: number; nome: string; codigo_v: string })[];
  criancas_em_risco: number;
  limite_risco: number;
  salas: { id: number; nome: string }[];
}

/** Ordem fixa de empilhamento e de legenda: nunca muda com o filtro. */
export const SITUACOES_GRAFICO: { chave: ChaveSituacao; rotulo: string; cor: string }[] = [
  { chave: "presente", rotulo: "Presentes", cor: "var(--serie-presente)" },
  { chave: "atrasado", rotulo: "Atrasados", cor: "var(--serie-atrasado)" },
  { chave: "ausente_justificada", rotulo: "Justificadas", cor: "var(--serie-justificada)" },
  { chave: "ausente", rotulo: "Faltas", cor: "var(--serie-ausente)" },
];

export const PRESETS: { valor: Preset; rotulo: string }[] = [
  { valor: "7d", rotulo: "7 dias" },
  { valor: "30d", rotulo: "30 dias" },
  { valor: "mes", rotulo: "Este mês" },
  { valor: "90d", rotulo: "3 meses" },
  { valor: "ano", rotulo: "Este ano" },
  { valor: "personalizado", rotulo: "Personalizado" },
];

export const DIAS_CURTOS: Record<number, string> = { 1: "Seg", 2: "Ter", 3: "Qua", 4: "Qui", 5: "Sex", 6: "Sáb", 7: "Dom" };
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Intervalo [de, ate] de um preset, terminando hoje. */
export function periodoDoPreset(preset: Exclude<Preset, "personalizado">, hoje: string): { de: string; ate: string } {
  const [a, m] = hoje.split("-").map(Number);
  switch (preset) {
    case "7d":
      return { de: somarDias(hoje, -6), ate: hoje };
    case "30d":
      return { de: somarDias(hoje, -29), ate: hoje };
    case "90d":
      return { de: somarDias(hoje, -89), ate: hoje };
    case "mes":
      return { de: paraISO(new Date(a, m - 1, 1)), ate: hoje };
    case "ano":
      return { de: `${a}-01-01`, ate: hoje };
  }
}

export function diasNoIntervalo(de: string, ate: string): number {
  const [a1, m1, d1] = de.split("-").map(Number);
  const [a2, m2, d2] = ate.split("-").map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000) + 1;
}

/** Agrupamento que deixa o gráfico legível: dia até ~6 semanas, semana até ~7 meses, depois mês. */
export function agrupamentoSugerido(de: string, ate: string): Agrupar {
  const dias = diasNoIntervalo(de, ate);
  if (dias <= 45) return "dia";
  if (dias <= 210) return "semana";
  return "mes";
}

function dm(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** Rótulo curto do eixo. */
export function rotuloPeriodo(periodo: string, agrupar: Agrupar): string {
  if (agrupar === "mes") return `${MESES[Number(periodo.slice(5, 7)) - 1]}/${periodo.slice(2, 4)}`;
  return dm(periodo);
}

/** Rótulo completo, para a dica e a tabela. */
export function rotuloPeriodoLongo(periodo: string, agrupar: Agrupar): string {
  if (agrupar === "mes") return `${MESES[Number(periodo.slice(5, 7)) - 1]} de ${periodo.slice(0, 4)}`;
  if (agrupar === "semana") return `Semana de ${dm(periodo)} a ${dm(somarDias(periodo, 6))}`;
  return `${DIAS_CURTOS[diaDaSemanaISO(periodo)]}, ${dm(periodo)}/${periodo.slice(0, 4)}`;
}

/** Marcas "redondas" do eixo Y, de 0 até cobrir o máximo. */
export function marcasDoEixo(maximo: number, quantas = 4): number[] {
  if (maximo <= 0) return [0, 1];
  const bruto = maximo / quantas;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((f) => f * potencia).find((p) => p >= bruto) ?? 10 * potencia;
  const passoInteiro = Math.max(1, Math.round(passo)); // contagens são inteiras
  const marcas: number[] = [];
  for (let v = 0; v < maximo + passoInteiro; v += passoInteiro) {
    marcas.push(v);
    if (v >= maximo) break;
  }
  return marcas;
}

/** Variação em pontos percentuais (taxa) ou em % (contagens). */
export function variacao(atual: number | null, anterior: number | null, tipo: "pp" | "pct"): number | null {
  if (atual === null || anterior === null) return null;
  if (tipo === "pp") return Math.round((atual - anterior) * 10) / 10;
  if (anterior === 0) return null;
  return Math.round(((atual - anterior) / anterior) * 1000) / 10;
}

export function pct(valor: number | null, casas = 1): string {
  if (valor === null) return "–";
  return `${valor.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
}

export function numero(valor: number | null): string {
  return valor === null ? "–" : valor.toLocaleString("pt-BR");
}

/** Passo do mapa de calor (1 a 5) para uma taxa; null = sem aula. */
export const FAIXAS_CALOR = [60, 70, 80, 90]; // limites entre os 5 passos
export function faixaDeCalor(taxa: number | null): number | null {
  if (taxa === null) return null;
  return FAIXAS_CALOR.filter((l) => taxa >= l).length + 1;
}

/** Mostra só alguns rótulos no eixo X para não encavalar (sempre o primeiro e o último). */
export function indicesDeRotulo(total: number, larguraDisponivel: number, larguraRotulo = 44): number[] {
  if (total <= 0) return [];
  const cabem = Math.max(2, Math.floor(larguraDisponivel / larguraRotulo));
  if (total <= cabem) return Array.from({ length: total }, (_, i) => i);
  const passo = Math.ceil((total - 1) / (cabem - 1));
  const indices: number[] = [];
  for (let i = 0; i < total; i += passo) indices.push(i);
  if (indices[indices.length - 1] !== total - 1) {
    if (total - 1 - indices[indices.length - 1] < passo / 2) indices.pop();
    indices.push(total - 1);
  }
  return indices;
}
