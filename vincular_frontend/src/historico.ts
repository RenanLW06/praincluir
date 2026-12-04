import { formatarData, NOMES_DIAS, paraISO, somarDias } from "./calendario.ts";
import type { RegistroAuditoria } from "./tipos.ts";

// ---------------------------------------------------------------- filtros
export interface TipoHistorico {
  id: string;
  rotulo: string;
  tabelas: string[];
}

export const TIPOS: TipoHistorico[] = [
  { id: "criancas", rotulo: "Cadastro de crianças", tabelas: ["crianca"] },
  { id: "frequencia", rotulo: "Frequência", tabelas: ["presenca"] },
  { id: "matriculas", rotulo: "Matrículas", tabelas: ["matricula", "realocacao"] },
  { id: "estrutura", rotulo: "Salas e turmas", tabelas: ["sala", "turma"] },
  { id: "acessos", rotulo: "Acessos", tabelas: ["usuario"] },
  { id: "ocorrencias", rotulo: "Registros das crianças", tabelas: ["ocorrencia"] },
  { id: "diario", rotulo: "Diário das salas", tabelas: ["diario_sala"] },
];

export type Acao = RegistroAuditoria["acao"];

export const ACOES: { id: Acao; rotulo: string }[] = [
  { id: "INSERT", rotulo: "Inclusões" },
  { id: "UPDATE", rotulo: "Alterações" },
  { id: "DELETE", rotulo: "Exclusões" },
];

export type Periodo = "hoje" | "7d" | "30d" | "tudo" | "personalizado";

/** Intervalo (AAAA-MM-DD, inclusive) de um período pronto. "tudo" = sem limite. */
export function intervaloDoPeriodo(periodo: Exclude<Periodo, "personalizado">, hoje: string): { de: string; ate: string } {
  switch (periodo) {
    case "hoje": return { de: hoje, ate: hoje };
    case "7d": return { de: somarDias(hoje, -6), ate: hoje };
    case "30d": return { de: somarDias(hoje, -29), ate: hoje };
    default: return { de: "", ate: "" };
  }
}

export interface FiltroHistorico {
  tipo: string | null; // id de TIPOS
  acao: Acao | null;
  usuario: number | null;
  crianca: number | null;
  de: string;
  ate: string;
  pagina: number;
}

/** Monta a query string de /api/auditoria/. */
export function parametrosDoFiltro(f: FiltroHistorico, tamanho = 30): string {
  const p = new URLSearchParams({ page_size: String(tamanho) });
  const tipo = TIPOS.find((t) => t.id === f.tipo);
  if (tipo) p.set("tabela__in", tipo.tabelas.join(","));
  if (f.acao) p.set("acao", f.acao);
  if (f.usuario !== null) p.set("usuario_id", String(f.usuario));
  if (f.crianca !== null) p.set("crianca", String(f.crianca));
  if (f.de) p.set("de", f.de);
  if (f.ate) p.set("ate", f.ate);
  if (f.pagina > 1) p.set("page", String(f.pagina));
  return p.toString();
}

// ---------------------------------------------------------------- agrupamento por dia
const FUSO = "America/Fortaleza";

/** Dia (AAAA-MM-DD) e hora (HH:MM) no horário de Fortaleza. */
export function diaEHora(iso: string): { dia: string; hora: string } {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(iso));
  const p = (t: string) => partes.find((x) => x.type === t)?.value ?? "";
  return { dia: `${p("year")}-${p("month")}-${p("day")}`, hora: `${p("hour").replace("24", "00")}:${p("minute")}` };
}

export function rotuloDoDia(dia: string, hoje: string): string {
  if (dia === hoje) return "Hoje";
  if (dia === somarDias(hoje, -1)) return "Ontem";
  const [a, m, d] = dia.split("-").map(Number);
  const semana = NOMES_DIAS[((new Date(a, m - 1, d).getDay() + 6) % 7) + 1];
  return `${semana[0].toUpperCase()}${semana.slice(1)}, ${formatarData(dia)}`;
}

export function agruparPorDia<T extends { data_hora: string }>(itens: T[], hoje: string): { dia: string; rotulo: string; itens: T[] }[] {
  const grupos: { dia: string; rotulo: string; itens: T[] }[] = [];
  for (const item of itens) {
    const { dia } = diaEHora(item.data_hora);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.dia === dia) ultimo.itens.push(item);
    else grupos.push({ dia, rotulo: rotuloDoDia(dia, hoje), itens: [item] });
  }
  return grupos;
}

// ---------------------------------------------------------------- o que mudou
const ROTULOS: Record<string, string> = {
  nome: "Nome",
  data_nascimento: "Nascimento",
  codigo_v: "Código V",
  codigo_rm: "Código RM",
  responsavel: "Responsável",
  telefone: "Telefone",
  distrito: "Distrito",
  foto: "Foto",
  ativo: "Ativo",
  ativa: "Ativa",
  login: "Login",
  perfil: "Perfil",
  profissional_id: "Monitor",
  sala_id: "Sala",
  turma_id: "Turma",
  turma_origem_id: "Turma de origem",
  turma_destino_id: "Turma de destino",
  crianca_id: "Criança",
  letra: "Turma (dia)",
  horario: "Horário",
  tempo: "Tempo",
  capacidade: "Capacidade",
  ano: "Ano",
  data_inicio: "Início",
  data_fim: "Fim",
  data: "Data",
  situacao: "Situação",
  justificativa: "Justificativa",
  texto: "Texto",
  categoria: "Categoria",
  registrado_por_id: "Registrado por",
  realizada_por_id: "Realizada por",
  autor_id: "Autor",
};

// Campos técnicos que só atrapalham a leitura.
const OCULTOS = new Set(["id", "criado_em", "atualizado_em", "registrado_em", "criada_em", "password", "last_login"]);

const VALORES: Record<string, Record<string, string>> = {
  situacao: { presente: "Presente", atrasado: "Atrasado", ausente: "Ausente", ausente_justificada: "Ausente justificada" },
  perfil: { administrador: "Administrador", monitor: "Monitor" },
  tempo: { 1: "1º horário", 2: "2º horário" },
  horario: { D1: "1º horário", D2: "2º horário" },
};

export interface Diferenca {
  campo: string;
  rotulo: string;
  antes: string | null; // null = não existia (inclusão)
  depois: string | null; // null = deixou de existir (exclusão)
}

export interface NomesDoRegistro {
  crianca_nome?: string | null;
  sala_nome?: string | null;
  usuarios?: Record<number, string>;
}

export function formatarValor(campo: string, valor: unknown, nomes: NomesDoRegistro = {}): string {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (typeof valor === "boolean") return valor ? "Sim" : "Não";
  const texto = String(valor);
  if (VALORES[campo]?.[texto]) return VALORES[campo][texto];
  if (campo === "crianca_id" && nomes.crianca_nome) return nomes.crianca_nome;
  if (campo === "sala_id" && nomes.sala_nome) return nomes.sala_nome;
  if (/(_por_id|^autor_id|^profissional_id)$/.test(campo)) return nomes.usuarios?.[Number(valor)] ?? `#${texto}`;
  if (campo.endsWith("_id")) return `#${texto}`;
  if (campo === "foto") return texto.split("/").pop() ?? texto;
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return formatarData(texto);
  if (typeof valor === "object") return JSON.stringify(valor);
  return texto;
}

/** Campos que mudaram (alteração), ou todos os preenchidos (inclusão/exclusão). */
export function diferencas(reg: RegistroAuditoria, nomes: NomesDoRegistro = {}): Diferenca[] {
  const antes = reg.valores_antes ?? {};
  const depois = reg.valores_depois ?? {};
  const campos = [...new Set([...Object.keys(antes), ...Object.keys(depois)])].filter((c) => !OCULTOS.has(c));
  const saida: Diferenca[] = [];
  for (const campo of campos) {
    const a = antes[campo];
    const d = depois[campo];
    if (reg.acao === "UPDATE" && JSON.stringify(a) === JSON.stringify(d)) continue;
    if (reg.acao !== "UPDATE" && (a ?? d) === null) continue; // inclusão/exclusão: só o que tinha valor
    saida.push({
      campo,
      rotulo: ROTULOS[campo] ?? campo,
      antes: reg.acao === "INSERT" ? null : formatarValor(campo, a, nomes),
      depois: reg.acao === "DELETE" ? null : formatarValor(campo, d, nomes),
    });
  }
  const ordem = Object.keys(ROTULOS);
  const posicao = (c: string) => (ordem.includes(c) ? ordem.indexOf(c) : ordem.length);
  return saida.sort((x, y) => posicao(x.campo) - posicao(y.campo));
}

export function hojeEmFortaleza(agora: Date = new Date()): string {
  return diaEHora(agora.toISOString()).dia || paraISO(agora);
}
