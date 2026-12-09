import type { Crianca } from "./tipos.ts";

/** Campos editáveis do cadastro, todos como texto (como ficam nos inputs). */
export interface FormCrianca {
  nome: string;
  data_nascimento: string; // AAAA-MM-DD
  codigo_v: string;
  responsavel: string;
  telefone: string;
  codigo_rm: string;
  distrito: string;
  gosta: string;
  nao_gosta: string;
  observacao: string;
  observacoes_importantes: string;
  ativo: boolean;
}

export type CampoForm = keyof FormCrianca;
export type ErrosForm = Partial<Record<CampoForm | "foto" | "geral", string>>;

export const ROTULOS_CAMPOS: Record<string, string> = {
  nome: "Nome",
  data_nascimento: "Data de nascimento",
  codigo_v: "Código V",
  responsavel: "Responsável",
  telefone: "Telefone",
  codigo_rm: "Código RM",
  distrito: "Distrito",
  gosta: "O que a criança gosta",
  nao_gosta: "O que a criança não gosta",
  observacao: "Observação sobre a criança",
  observacoes_importantes: "Observações importantes",
  ativo: "Situação",
  foto: "Foto",
};

// O Código V não é obrigatório: em branco, o sistema gera o próximo (V0001, V0002...).
// No cadastro manual pedimos os dados principais; na edição só o nome, porque crianças
// vindas da importação podem estar incompletas.
export const OBRIGATORIOS_CADASTRO: CampoForm[] = ["nome", "data_nascimento", "responsavel", "telefone"];
export const OBRIGATORIOS_EDICAO: CampoForm[] = ["nome"];
// Perguntas da matrícula e observações importantes (saúde): opcionais, texto livre.
export const CAMPOS_SOBRE: CampoForm[] = ["gosta", "nao_gosta", "observacao", "observacoes_importantes"];
const OPCIONAIS: CampoForm[] = ["data_nascimento", "responsavel", "telefone", "codigo_rm", "distrito", ...CAMPOS_SOBRE];
const TEXTOS: CampoForm[] = [
  "nome", "data_nascimento", "codigo_v", "responsavel", "telefone", "codigo_rm", "distrito", ...CAMPOS_SOBRE,
];

/** Atalhos para as observações importantes (o administrador pode escrever outras). */
export const SUGESTOES_IMPORTANTES = [
  "TEA", "TDAH", "Hipersensível a som", "Alergia a amendoim", "Epilepsia", "Asma", "Diabetes",
  "Toma medicação", "Não pode correr", "Restrição alimentar",
];

/** Acrescenta uma observação à lista (separada por "; "), sem repetir. */
export function acrescentarObservacao(atual: string, nova: string): string {
  const itens = atual.split(/\s*[;\n]\s*/).map((i) => i.trim()).filter(Boolean);
  if (itens.some((i) => i.toLowerCase() === nova.toLowerCase())) return atual;
  return [...itens, nova].join("; ");
}

export function formVazio(): FormCrianca {
  return {
    nome: "", data_nascimento: "", codigo_v: "", responsavel: "",
    telefone: "", codigo_rm: "", distrito: "",
    gosta: "", nao_gosta: "", observacao: "", observacoes_importantes: "", ativo: true,
  };
}

export function formDe(c: Crianca): FormCrianca {
  return {
    nome: c.nome,
    data_nascimento: c.data_nascimento ?? "",
    codigo_v: c.codigo_v,
    responsavel: c.responsavel ?? "",
    telefone: c.telefone ?? "",
    codigo_rm: c.codigo_rm ?? "",
    distrito: c.distrito ?? "",
    gosta: c.gosta ?? "",
    nao_gosta: c.nao_gosta ?? "",
    observacao: c.observacao ?? "",
    observacoes_importantes: c.observacoes_importantes ?? "",
    ativo: c.ativo,
  };
}

/** Confere o formulário antes de enviar. `hoje` em AAAA-MM-DD. */
export function validarForm(form: FormCrianca, hoje: string, editando = false): ErrosForm {
  const erros: ErrosForm = {};
  for (const campo of editando ? OBRIGATORIOS_EDICAO : OBRIGATORIOS_CADASTRO) {
    if (String(form[campo]).trim() === "") erros[campo] = "Campo obrigatório.";
  }
  const data = form.data_nascimento;
  if (data && !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    erros.data_nascimento = "Data inválida.";
  } else if (data && data > hoje) {
    erros.data_nascimento = "A data de nascimento não pode estar no futuro.";
  }
  const digitos = form.telefone.replace(/\D/g, "");
  // Na edição não barra telefones curtos que vieram da planilha.
  if (!editando && form.telefone.trim() !== "" && digitos.length < 8) {
    erros.telefone = "Informe um telefone com DDD.";
  }
  return erros;
}

function normalizar(campo: CampoForm, valor: string): string | null {
  const limpo = valor.trim();
  return OPCIONAIS.includes(campo) && limpo === "" ? null : limpo;
}

/**
 * O que deve ser enviado à API. Na criação (`original` nulo), tudo;
 * na edição, só o que mudou — o Código V nunca é reenviado.
 */
export function camposAlterados(form: FormCrianca, original: Crianca | null): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  const base = original ? formDe(original) : null;
  for (const campo of TEXTOS) {
    if (base && campo === "codigo_v") continue;
    const valor = normalizar(campo, form[campo] as string);
    if (campo === "codigo_v" && valor === "") continue; // vazio: o sistema gera
    if (!base || valor !== normalizar(campo, base[campo] as string)) saida[campo] = valor;
  }
  if (!base || form.ativo !== base.ativo) saida.ativo = form.ativo;
  return saida;
}

/**
 * Monta o corpo multipart (necessário para a foto). `foto`: um arquivo novo,
 * `null` para remover a atual, ou `undefined` para não mexer.
 */
export function montarMultipart(campos: Record<string, unknown>, foto: File | null | undefined): FormData {
  const corpo = new FormData();
  for (const [campo, valor] of Object.entries(campos)) {
    corpo.append(campo, valor === null ? "" : String(valor));
  }
  if (foto === null) corpo.append("foto", "");
  else if (foto) corpo.append("foto", foto);
  return corpo;
}

/** Separa os erros que o Django REST Framework devolve por campo. */
export function errosDosCampos(corpo: unknown): ErrosForm {
  const erros: ErrosForm = {};
  if (corpo === null || typeof corpo !== "object" || Array.isArray(corpo)) return erros;
  const conhecidos = new Set<string>([...TEXTOS, "ativo", "foto"]);
  const gerais: string[] = [];
  for (const [chave, valor] of Object.entries(corpo as Record<string, unknown>)) {
    const texto = (Array.isArray(valor) ? valor : [valor]).filter((v) => typeof v === "string").join(" ");
    if (!texto) continue;
    if (conhecidos.has(chave)) erros[chave as CampoForm | "foto"] = texto;
    else gerais.push(texto);
  }
  if (gerais.length > 0) erros.geral = gerais.join(" ");
  return erros;
}

export function formatarDataBR(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso ?? "");
}

/** Valor de um campo para mostrar (datas em dd/mm/aaaa; vazio vira travessão). */
export function valorLegivel(campo: string, valor: string | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return "—";
  return campo === "data_nascimento" ? formatarDataBR(valor) : valor;
}
