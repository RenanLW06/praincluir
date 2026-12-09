export type Perfil = "administrador" | "monitor";

export interface Usuario {
  id: number;
  nome: string;
  perfil: Perfil;
}

export interface Sessao {
  token: string;
  usuario: Usuario;
}

export interface DiaTurma {
  letra: string;
  dia_semana: number; // ISO: 1 = segunda ... 7 = domingo
}

export interface Turma {
  id: number;
  sala: number;
  sala_nome: string;
  letra: string;
  horario: "D1" | "D2"; // D1 = 1º horário (13:30–15h), D2 = 2º (15:30–17h); na tela: letra + número (A1, C2)
  capacidade: number;
  ano: number;
  ocupadas?: number;
  codigo?: string; // A1, C2...
  idade_min?: number | null; // faixa de idade de quem está matriculado hoje
  idade_max?: number | null;
}

export type Situacao = "presente" | "atrasado" | "ausente" | "ausente_justificada";

export interface Pagina<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

/** Uma criança dentro de um grupo de possíveis duplicadas. */
export interface CriancaDuplicada {
  id: number;
  nome: string;
  codigo_v: string;
  data_nascimento: string | null;
  responsavel: string | null;
  telefone: string | null;
  criado_em: string;
  distrito: string | null;
  codigo_rm: string | null;
  salas: string[];
  presencas: number;
  registros: number;
}

export interface GrupoDuplicadas {
  nome: string;
  confianca: "alta" | "conferir";
  nome_diferente: boolean; // achada pelo nascimento igual e nome quase igual (Sousa/Souza)
  sugerida: number;
  criancas: CriancaDuplicada[];
}

export interface ResultadoDesligarEmLote {
  criancas: { codigo_v: string; nome: string; salas: string[] }[];
  ja_desligadas: string[];
  nao_encontrados: string[];
  aplicado: boolean;
}

export interface ResultadoConciliacao {
  acoes: { grupo: number | string; tipo: "juntar" | "diferentes"; texto: string }[];
  avisos: { grupo: number | string; texto: string }[];
  pendencias: number;
  juntar: number;
  diferentes: number;
  aplicado: boolean;
}

export interface ResultadoJuncao {
  manter: number;
  duplicada: number;
  codigo_v_desligado: string;
  matriculas: number;
  matriculas_encerradas: number;
  presencas: number;
  presencas_repetidas: number;
  realocacoes: number;
  registros: number;
  campos_completados: string[];
}

export interface RegistroAuditoria {
  id: number;
  usuario_id: number | null;
  data_hora: string;
  tabela: string;
  registro_id: number | null;
  acao: "INSERT" | "UPDATE" | "DELETE";
  valores_antes: Record<string, unknown> | null;
  valores_depois: Record<string, unknown> | null;
  // Nomes resolvidos pelo backend (podem faltar em respostas antigas).
  usuario_nome?: string | null;
  crianca_id?: number | null;
  crianca_nome?: string | null;
  sala_nome?: string | null;
}

export interface ResumoOperacao {
  criancas: number;
  salas: number;
  turmas: number;
  presencasHoje: number;
}

export interface Crianca {
  id: number;
  nome: string;
  data_nascimento: string | null; // AAAA-MM-DD (pode faltar em crianças importadas)
  idade: number | null;
  codigo_v: string;
  responsavel: string | null;
  telefone?: string | null; // só chega para o administrador
  codigo_rm: string | null;
  foto: string | null; // URL
  distrito: string | null;
  ativo: boolean;
  gosta?: string | null; // perguntas da matrícula
  nao_gosta?: string | null;
  observacao?: string | null;
  observacoes_importantes?: string | null; // saúde e cuidados: TEA, alergias...
  so_hoje?: boolean; // monitor: não é das salas dele, só está realocada com ele hoje
  salas?: string[]; // só com ?com_salas=1: "Quarta · C1 · Judô"
  criado_em?: string;
  atualizado_em?: string;
}

export type AcaoImportacao = "nova" | "atualizada" | "sem_alteracao";

export interface LinhaImportacao {
  linha: number | string;
  codigo_v: string | null; // null: o sistema vai gerar ao confirmar
  nome: string;
  acao: AcaoImportacao;
  aviso?: string; // ex.: possível criança repetida
  alteracoes: Record<string, { antes: string | null; depois: string | null }>;
  inativa?: boolean;
}

export interface ResultadoImportacao {
  aplicado: boolean;
  novas: number;
  atualizadas: number;
  sem_alteracao: number;
  /** Linhas que ficaram de fora (sem nome ou Código V repetido); o resto é importado. */
  ignoradas: { linha: number | string; motivo: string }[];
  linhas: LinhaImportacao[];
  avisos?: number;
  /** Linhas sem Código V com nome e nascimento iguais aos de alguém. */
  semelhantes?: number;
  mensagem: string;
}

export interface Sala {
  id: number;
  nome: string;
  profissional: number | null; // monitor responsável
  profissional_nome: string | null;
  ativa: boolean;
}

export interface Matricula {
  id: number;
  crianca: number;
  crianca_nome: string;
  crianca_codigo_v: string;
  crianca_nascimento: string | null;
  crianca_idade: number | null;
  turma: number;
  data_inicio: string;
  data_fim: string | null;
}

export interface UsuarioResumo {
  id: number;
  nome: string;
  login: string;
  perfil: Perfil;
  ativo: boolean;
}

/** Acesso ao sistema (tela de Monitores). */
export interface Acesso extends UsuarioResumo {
  criado_em: string;
  ultimo_acesso: string | null;
  salas: number[]; // salas pelas quais o monitor é responsável
  salas_nomes: string[];
}

export interface DadosAcesso {
  nome: string;
  login: string;
  perfil: Perfil;
  ativo: boolean;
  salas: number[];
  password?: string;
}

/** Resposta da importação das planilhas dos dias (matrículas nas salas e turmas). */
export interface ResultadoMatriculas {
  aplicado: boolean;
  ano: number;
  inicio: string; // AAAA-MM-DD
  arquivos: {
    arquivo: string;
    letra: string;
    dia: string;
    salas: number;
    linhas: number;
    abas_ignoradas: { aba: string; motivo: string }[];
  }[];
  salas: { nome: string; nova: boolean; variantes: string[]; criancas: number }[];
  matriculas_novas: number;
  matriculas_desfeitas: { crianca: string; codigo_v: string; turma: string; onde: string }[];
  ja_existiam: number;
  criancas: number;
  turmas_novas: number;
  salas_novas: number;
  criancas_novas: { nome: string; codigo_v: string | null; onde: string | null }[];
  avisos: { onde: string; crianca: string; mensagem: string }[];
  ignoradas: { onde: string; motivo: string }[];
  mensagem: string;
}

/** Turma resumida na visão de presença da criança. */
export interface TurmaDaCrianca {
  turma: number;
  sala: string;
  letra: string;
  dia_semana: number; // 1 = segunda ... 7 = domingo
  horario: "D1" | "D2";
  ano: number;
}

export interface AulaDaCrianca extends TurmaDaCrianca {
  realocada: boolean;
  situacao: Situacao | null;
  justificativa: string | null;
}

export interface RegistroPresenca extends TurmaDaCrianca {
  id: number;
  data: string;
  situacao: Situacao;
  justificativa: string | null;
  registrado_por: string;
}

export interface PresencasDaCrianca {
  crianca: { id: number; nome: string; codigo_v: string; ativo: boolean; observacoes_importantes?: string | null };
  data: string;
  ano: number;
  turmas: (TurmaDaCrianca & { data_inicio: string })[];
  aulas: AulaDaCrianca[];
  historico: RegistroPresenca[];
  resumo: { aulas: number; presente: number; atrasado: number; ausente: number; ausente_justificada: number; frequencia: number | null };
  com_historico?: boolean; // false: criança só realocada para o monitor hoje
}

export interface Realocacao {
  id: number;
  crianca: number;
  crianca_nome: string;
  turma_origem: number;
  origem_nome: string;
  turma_destino: number;
  destino_nome: string;
  data: string;
}

export interface ConsultaRealocacao {
  data: string;
  na_chamada: { crianca: number; nome: string; codigo_v: string; realocada: boolean }[];
  realocadas: Realocacao[];
}

/** Registro da criança: ocorrido ou evolução (tabela `ocorrencia`). */
export type TipoRegistro = "evolucao" | "ocorrido";

export interface RegistroCrianca {
  id: number;
  crianca: number;
  tipo: TipoRegistro;
  data: string; // AAAA-MM-DD, dia do fato
  texto: string;
  autor: number;
  autor_nome: string;
  criado_em: string;
  atualizado_em: string;
}

/** Página do diário de uma sala (uma por dia). */
export interface PaginaDiario {
  id: number;
  sala: number;
  sala_nome: string;
  data: string;
  texto: string;
  autor: number;
  autor_nome: string;
  atualizado_por: number;
  atualizado_por_nome: string;
  criado_em: string;
  atualizado_em: string;
}
