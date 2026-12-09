import { mensagemDeErro } from "./erros.ts";
import type {
  ConsultaRealocacao,
  Crianca, DiaTurma, GrupoDuplicadas, ResultadoConciliacao, ResultadoDesligarEmLote, ResultadoJuncao, Matricula, Pagina, RegistroAuditoria, ResultadoImportacao, ResultadoMatriculas,
  PaginaDiario, PresencasDaCrianca, RegistroCrianca, ResumoOperacao, TipoRegistro, Sala, Sessao, Situacao, Turma, UsuarioResumo, Acesso, DadosAcesso,
} from "./tipos.ts";
import type { BuscaAtiva, Relatorio } from "./relatorios.ts";

// Em desenvolvimento, "/api" é repassado ao Django pelo Vite (veja vite.config.ts).
// Em produção, defina VITE_API_URL com o endereço completo da API.
const BASE: string = import.meta.env.VITE_API_URL ?? "/api";

// A sessão fica em sessionStorage: some quando a aba/janela é fechada.
// É mais seguro para computadores compartilhados, pois há dados de crianças.
const CHAVE_SESSAO = "vincular.sessao";

export function lerSessao(): Sessao | null {
  try {
    const bruto = sessionStorage.getItem(CHAVE_SESSAO);
    return bruto ? (JSON.parse(bruto) as Sessao) : null;
  } catch {
    return null;
  }
}

function salvarSessao(sessao: Sessao): void {
  sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
}

function limparSessao(): void {
  sessionStorage.removeItem(CHAVE_SESSAO);
}

let aoExpirar: (() => void) | null = null;

/** Registra o que fazer quando o servidor disser que a sessão não vale mais. */
export function aoSessaoExpirar(acao: (() => void) | null): void {
  aoExpirar = acao;
}

export class ErroApi extends Error {
  status: number;
  /** Corpo da resposta de erro (ex.: erros por campo do Django REST Framework). */
  dados: unknown;

  constructor(mensagem: string, status: number, dados: unknown = null) {
    super(mensagem);
    this.name = "ErroApi";
    this.status = status;
    this.dados = dados;
  }
}

export function textoDoErro(erro: unknown): string {
  return erro instanceof ErroApi ? erro.message : "Algo deu errado. Tente novamente.";
}

interface Opcoes {
  metodo?: "GET" | "POST" | "PATCH" | "DELETE";
  /** Objeto (vai como JSON) ou FormData (vai como multipart, ex.: foto e planilha). */
  corpo?: unknown;
  autenticada?: boolean;
}

async function enviar(caminho: string, opcoes: Opcoes, accept: string): Promise<Response> {
  const { metodo = "GET", corpo, autenticada = true } = opcoes;
  const cabecalhos: Record<string, string> = { Accept: accept };
  const multipart = corpo instanceof FormData;
  // No multipart, o navegador define o Content-Type com o "boundary" sozinho.
  if (corpo !== undefined && !multipart) cabecalhos["Content-Type"] = "application/json";
  const sessao = lerSessao();
  if (autenticada && sessao) cabecalhos["Authorization"] = `Token ${sessao.token}`;

  let resposta: Response;
  try {
    resposta = await fetch(`${BASE}${caminho}`, {
      method: metodo,
      headers: cabecalhos,
      body: corpo === undefined ? undefined : multipart ? corpo : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroApi("Não foi possível falar com o servidor. Confira se a API está ligada.", 0);
  }

  if (resposta.status === 401 && autenticada) {
    limparSessao();
    aoExpirar?.();
    throw new ErroApi("Sua sessão expirou. Entre novamente.", 401);
  }
  return resposta;
}

async function lerErro(resposta: Response): Promise<ErroApi> {
  let dados: unknown = null;
  try {
    dados = JSON.parse(await resposta.text());
  } catch {
    dados = null;
  }
  return new ErroApi(mensagemDeErro(dados, `Erro ${resposta.status} no servidor.`), resposta.status, dados);
}

async function requisicao<T>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  const resposta = await enviar(caminho, opcoes, "application/json");
  if (!resposta.ok) throw await lerErro(resposta);
  const texto = await resposta.text();
  let dados: unknown = null;
  if (texto) {
    try {
      dados = JSON.parse(texto);
    } catch {
      dados = null;
    }
  }
  return dados as T;
}

async function contar(caminho: string): Promise<number> {
  const pagina = await requisicao<Pagina<unknown>>(caminho);
  return pagina.count;
}

async function nomesPorId(caminho: string): Promise<Record<number, string>> {
  const pagina = await requisicao<Pagina<{ id: number; nome: string }>>(caminho);
  const nomes: Record<number, string> = {};
  for (const item of pagina.results) nomes[item.id] = item.nome;
  return nomes;
}

/** Baixa um arquivo da API (com o token) e oferece para salvar no computador. */
async function baixar(caminho: string, nomePadrao: string): Promise<void> {
  const resposta = await enviar(caminho, {}, "*/*");
  if (!resposta.ok) throw await lerErro(resposta);
  const disposicao = resposta.headers.get("Content-Disposition") ?? "";
  const nome = /filename="([^"]+)"/.exec(disposicao)?.[1] ?? nomePadrao;
  const url = URL.createObjectURL(await resposta.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Fotos das crianças: a API só entrega com login, então baixamos com o token e
// guardamos um endereço local (blob:) por foto, enquanto a página estiver aberta.
const fotosBaixadas = new Map<string, Promise<string>>();

/** Endereço exibível de uma foto protegida ("/api/criancas/1/foto/?v=..."). */
export function carregarFoto(url: string): Promise<string> {
  if (url.startsWith("blob:") || url.startsWith("data:")) return Promise.resolve(url);
  const caminho = url.replace(/^\/api(?=\/)/, "");
  let pendente = fotosBaixadas.get(caminho);
  if (!pendente) {
    // Só "image/*" o DRF recusa com 406 (não tem "renderizador" de imagem): aceita qualquer tipo.
    pendente = enviar(caminho, {}, "image/*, */*;q=0.8").then(async (resposta) => {
      if (!resposta.ok) throw await lerErro(resposta);
      return URL.createObjectURL(await resposta.blob());
    });
    pendente.catch(() => fotosBaixadas.delete(caminho)); // tenta de novo na próxima vez
    fotosBaixadas.set(caminho, pendente);
  }
  return pendente;
}

export interface FiltroCriancas {
  busca?: string;
  ativo?: "" | "true" | "false";
  semTurma?: boolean;
  distrito?: string; // "sem" = sem distrito no cadastro
  turma?: number; // só as matriculadas nessa turma
  turmas?: number[]; // ou em qualquer uma destas (com as realocadas para elas hoje)
  comSalas?: boolean; // traz as salas de cada criança (campo `salas`)
  pagina?: number;
}

export const TAMANHO_PAGINA_CRIANCAS = 50;

function parametrosCriancas(filtro: FiltroCriancas): URLSearchParams {
  const params = new URLSearchParams();
  if (filtro.busca?.trim()) params.set("search", filtro.busca.trim());
  if (filtro.ativo) params.set("ativo", filtro.ativo);
  if (filtro.semTurma) params.set("sem_turma", "1");
  if (filtro.distrito) params.set("distrito", filtro.distrito);
  if (filtro.turma) params.set("turma", String(filtro.turma));
  else if (filtro.turmas?.length) params.set("turma", filtro.turmas.join(","));
  if (filtro.comSalas) params.set("com_salas", "1");
  return params;
}

export const api = {
  async entrar(login: string, senha: string): Promise<Sessao> {
    const sessao = await requisicao<Sessao>("/auth/login/", {
      metodo: "POST",
      corpo: { login, senha },
      autenticada: false,
    });
    salvarSessao(sessao);
    return sessao;
  },

  async sair(): Promise<void> {
    try {
      await requisicao<null>("/auth/logout/", { metodo: "POST" });
    } catch {
      // mesmo que o servidor não responda, a sessão local é encerrada
    }
    limparSessao();
  },

  diasTurma(): Promise<DiaTurma[]> {
    return requisicao<DiaTurma[]>("/dias-turma/");
  },

  async turmas(): Promise<Turma[]> {
    const pagina = await requisicao<Pagina<Turma>>("/turmas/?page_size=500");
    return pagina.results;
  },

  presencasDaCrianca(criancaId: number, data: string, ano?: number): Promise<PresencasDaCrianca> {
    const params = new URLSearchParams({ data });
    if (ano) params.set("ano", String(ano));
    return requisicao<PresencasDaCrianca>(`/criancas/${criancaId}/presencas/?${params.toString()}`);
  },

  marcarPresenca(
    criancaId: number,
    marcacao: { data: string; turma?: number; situacao: Situacao; justificativa?: string | null }, // sem turma: todas as aulas do dia
    ano?: number,
  ): Promise<PresencasDaCrianca> {
    const sufixo = ano ? `?ano=${ano}` : "";
    return requisicao<PresencasDaCrianca>(`/criancas/${criancaId}/presencas/${sufixo}`, { metodo: "POST", corpo: marcacao });
  },

  criancas(filtro: FiltroCriancas = {}): Promise<Pagina<Crianca>> {
    const params = parametrosCriancas(filtro);
    params.set("page_size", String(TAMANHO_PAGINA_CRIANCAS));
    if (filtro.pagina && filtro.pagina > 1) params.set("page", String(filtro.pagina));
    return requisicao<Pagina<Crianca>>(`/criancas/?${params.toString()}`);
  },

  /** Quantas crianças atendem ao filtro (sem trazer a lista). */
  async contarCriancas(filtro: FiltroCriancas = {}): Promise<number> {
    const params = parametrosCriancas(filtro);
    params.set("page_size", "1");
    return contar(`/criancas/?${params.toString()}`);
  },

  /** Crianças ativas que estão hoje numa sala (com as salas de cada uma), para os crachás. */
  async criancasDaSala(salaId: number): Promise<Crianca[]> {
    const pagina = await requisicao<Pagina<Crianca>>(`/criancas/?sala=${salaId}&ativo=true&com_salas=1&ordering=nome&page_size=500`);
    return pagina.results;
  },

  crianca(id: number): Promise<Crianca> {
    return requisicao<Crianca>(`/criancas/${id}/`);
  },

  /** Cria (sem id) ou altera (com id). Use FormData quando houver foto. */
  salvarCrianca(id: number | null, corpo: Record<string, unknown> | FormData): Promise<Crianca> {
    return id === null
      ? requisicao<Crianca>("/criancas/", { metodo: "POST", corpo })
      : requisicao<Crianca>(`/criancas/${id}/`, { metodo: "PATCH", corpo });
  },

  importarCriancas(arquivo: File, confirmar: boolean): Promise<ResultadoImportacao> {
    const corpo = new FormData();
    corpo.append("arquivo", arquivo);
    const sufixo = confirmar ? "?confirmar=1" : "";
    return requisicao<ResultadoImportacao>(`/importacao/criancas/${sufixo}`, { metodo: "POST", corpo });
  },

  importarMatriculas(arquivos: File[], ano: number, inicio: string, confirmar: boolean): Promise<ResultadoMatriculas> {
    const corpo = new FormData();
    for (const arquivo of arquivos) corpo.append("arquivos", arquivo);
    corpo.append("ano", String(ano));
    corpo.append("inicio", inicio);
    const sufixo = confirmar ? "?confirmar=1" : "";
    return requisicao<ResultadoMatriculas>(`/importacao/matriculas/${sufixo}`, { metodo: "POST", corpo });
  },

  baixarModeloImportacao(): Promise<void> {
    return baixar("/importacao/criancas/modelo/", "modelo_importacao_criancas.xlsx");
  },

  /** As crianças do filtro da tela em planilha (uma aba com todas e uma por distrito). */
  exportarCriancas(filtro: FiltroCriancas): Promise<void> {
    return baixar(`/criancas/exportar/?${parametrosCriancas(filtro).toString()}`, "criancas.xlsx");
  },

  /** Planilha com a coluna "Código V": prévia (ou desliga, com confirmar). */
  desligarEmLote(arquivo: File, confirmar: boolean): Promise<ResultadoDesligarEmLote> {
    const corpo = new FormData();
    corpo.append("arquivo", arquivo);
    const sufixo = confirmar ? "?confirmar=1" : "";
    return requisicao<ResultadoDesligarEmLote>(`/criancas/desligar-em-lote/${sufixo}`, { metodo: "POST", corpo });
  },

  distritosDasCriancas(): Promise<{ valor: string; nome: string }[]> {
    return requisicao<{ valor: string; nome: string }[]>("/criancas/distritos/");
  },

  // ------------------------------------------------ visão geral (painel)
  async resumo(hoje: string): Promise<ResumoOperacao> {
    const [criancas, salas, turmas, presencasHoje] = await Promise.all([
      contar("/criancas/?ativo=true&page_size=1"),
      contar("/salas/?ativa=true&page_size=1"),
      contar("/turmas/?page_size=1"),
      // Presentes no dia: presente, atrasado e falta justificada contam.
      contar(`/presencas/?data=${hoje}&situacao__in=presente,atrasado,ausente_justificada&page_size=1`),
    ]);
    return { criancas, salas, turmas, presencasHoje };
  },

  async atividadeRecente(): Promise<RegistroAuditoria[]> {
    const pagina = await requisicao<Pagina<RegistroAuditoria>>("/auditoria/?page_size=8");
    return pagina.results;
  },

  /** Página do histórico; `consulta` vem de parametrosDoFiltro (historico.ts). */
  historico(consulta: string): Promise<Pagina<RegistroAuditoria>> {
    return requisicao<Pagina<RegistroAuditoria>>(`/auditoria/?${consulta}`);
  },

  nomesUsuarios(): Promise<Record<number, string>> {
    return nomesPorId("/usuarios/?page_size=500");
  },

  // ------------------------------------------------ salas, turmas e matrículas
  async salas(): Promise<Sala[]> {
    const pagina = await requisicao<Pagina<Sala>>("/salas/?page_size=500&ordering=nome");
    return pagina.results;
  },

  salvarSala(id: number | null, corpo: Partial<Pick<Sala, "nome" | "profissional" | "ativa">>): Promise<Sala> {
    return id === null
      ? requisicao<Sala>("/salas/", { metodo: "POST", corpo })
      : requisicao<Sala>(`/salas/${id}/`, { metodo: "PATCH", corpo });
  },

  async monitores(): Promise<UsuarioResumo[]> {
    const pagina = await requisicao<Pagina<UsuarioResumo>>("/usuarios/?perfil=monitor&ativo=true&page_size=500");
    return pagina.results;
  },

  async acessos(): Promise<Acesso[]> {
    const pagina = await requisicao<Pagina<Acesso>>("/usuarios/?page_size=500");
    return pagina.results;
  },

  salvarAcesso(id: number | null, corpo: Partial<DadosAcesso>): Promise<Acesso> {
    return id === null
      ? requisicao<Acesso>("/usuarios/", { metodo: "POST", corpo })
      : requisicao<Acesso>(`/usuarios/${id}/`, { metodo: "PATCH", corpo });
  },

  async turmasDoAno(ano: number): Promise<Turma[]> {
    const pagina = await requisicao<Pagina<Turma>>(`/turmas/?ano=${ano}&page_size=500`);
    return pagina.results;
  },

  criarTurma(dados: Pick<Turma, "sala" | "letra" | "horario" | "ano" | "capacidade">): Promise<Turma> {
    return requisicao<Turma>("/turmas/", { metodo: "POST", corpo: dados });
  },

  alterarCapacidade(turmaId: number, capacidade: number): Promise<Turma> {
    return requisicao<Turma>(`/turmas/${turmaId}/`, { metodo: "PATCH", corpo: { capacidade } });
  },

  // ------------------------------------------------ registros da criança e diário das salas
  registrosDaCrianca(criancaId: number, tipo: TipoRegistro | "" = "", pagina = 1): Promise<Pagina<RegistroCrianca>> {
    const params = new URLSearchParams({ crianca: String(criancaId), page_size: "20", page: String(pagina) });
    if (tipo) params.set("tipo", tipo);
    return requisicao<Pagina<RegistroCrianca>>(`/ocorrencias/?${params.toString()}`);
  },

  salvarRegistro(id: number | null, corpo: Partial<Pick<RegistroCrianca, "crianca" | "tipo" | "data" | "texto">>): Promise<RegistroCrianca> {
    return id === null
      ? requisicao<RegistroCrianca>("/ocorrencias/", { metodo: "POST", corpo })
      : requisicao<RegistroCrianca>(`/ocorrencias/${id}/`, { metodo: "PATCH", corpo });
  },

  excluirRegistro(id: number): Promise<null> {
    return requisicao<null>(`/ocorrencias/${id}/`, { metodo: "DELETE" });
  },

  diarioDaSala(salaId: number, pagina = 1): Promise<Pagina<PaginaDiario>> {
    return requisicao<Pagina<PaginaDiario>>(`/diarios/?sala=${salaId}&page_size=20&page=${pagina}`);
  },

  async diarioDoDia(salaId: number, data: string): Promise<PaginaDiario | null> {
    const pagina = await requisicao<Pagina<PaginaDiario>>(`/diarios/?sala=${salaId}&data=${data}`);
    return pagina.results[0] ?? null;
  },

  salvarDiario(id: number | null, corpo: Partial<Pick<PaginaDiario, "sala" | "data" | "texto">>): Promise<PaginaDiario> {
    return id === null
      ? requisicao<PaginaDiario>("/diarios/", { metodo: "POST", corpo })
      : requisicao<PaginaDiario>(`/diarios/${id}/`, { metodo: "PATCH", corpo });
  },

  excluirDiario(id: number): Promise<null> {
    return requisicao<null>(`/diarios/${id}/`, { metodo: "DELETE" });
  },

  async duplicadas(): Promise<GrupoDuplicadas[]> {
    return (await requisicao<{ count: number; results: GrupoDuplicadas[] }>("/criancas/duplicadas/")).results;
  },

  /** As possíveis duplicadas em planilha (uma linha por cadastro, com a sugestão de qual fica). */
  baixarDuplicadas(): Promise<void> {
    return baixar("/criancas/duplicadas/excel/", "possiveis_duplicadas.xlsx");
  },

  /** Planilha de conciliação com a lista oficial: prévia (ou aplica, com confirmar). */
  aplicarConciliacao(arquivo: File, confirmar: boolean): Promise<ResultadoConciliacao> {
    const corpo = new FormData();
    corpo.append("arquivo", arquivo);
    const sufixo = confirmar ? "?confirmar=1" : "";
    return requisicao<ResultadoConciliacao>(`/criancas/duplicadas/conciliacao/${sufixo}`, { metodo: "POST", corpo });
  },

  juntarCriancas(manter: number, duplicada: number): Promise<ResultadoJuncao> {
    return requisicao<ResultadoJuncao>(`/criancas/${manter}/juntar/`, { metodo: "POST", corpo: { duplicada } });
  },

  marcarComoDiferentes(a: number, b: number): Promise<null> {
    return requisicao<null>(`/criancas/${a}/diferentes/`, { metodo: "POST", corpo: { outra: b } });
  },

  relatorioPresencas(f: { de: string; ate: string; sala: number | null; horario: string; agrupar: string; distrito: string }): Promise<Relatorio> {
    const q = new URLSearchParams({ de: f.de, ate: f.ate, agrupar: f.agrupar });
    if (f.sala) q.set("sala", String(f.sala));
    if (f.horario) q.set("horario", f.horario);
    if (f.distrito) q.set("distrito", f.distrito);
    return requisicao<Relatorio>(`/relatorios/presencas/?${q}`);
  },

  /** O painel com os mesmos filtros, em Excel (uma aba por visão + a busca ativa). */
  baixarRelatorioExcel(f: { de: string; ate: string; sala: number | null; horario: string; agrupar: string; distrito: string; minimo: number }): Promise<void> {
    const q = new URLSearchParams({ de: f.de, ate: f.ate, agrupar: f.agrupar, minimo: String(f.minimo) });
    if (f.sala) q.set("sala", String(f.sala));
    if (f.horario) q.set("horario", f.horario);
    if (f.distrito) q.set("distrito", f.distrito);
    return baixar(`/relatorios/presencas/excel/?${q}`, `relatorio_presencas_${f.de}_${f.ate}.xlsx`);
  },

  /** Crianças com `minimo` ou mais faltas seguidas sem justificativa (nas aulas mais recentes). */
  buscaAtiva(f: { sala: number | null; horario: string; distrito: string; minimo: number }): Promise<BuscaAtiva> {
    const q = new URLSearchParams({ minimo: String(f.minimo) });
    if (f.sala) q.set("sala", String(f.sala));
    if (f.horario) q.set("horario", f.horario);
    if (f.distrito) q.set("distrito", f.distrito);
    return requisicao<BuscaAtiva>(`/relatorios/busca-ativa/?${q}`);
  },

  excluirTurma(turmaId: number): Promise<null> {
    return requisicao<null>(`/turmas/${turmaId}/`, { metodo: "DELETE" });
  },

  async matriculasDaTurma(turmaId: number): Promise<Matricula[]> {
    const pagina = await requisicao<Pagina<Matricula>>(`/matriculas/?turma=${turmaId}&ativa=1&page_size=500`);
    return pagina.results;
  },

  matricular(crianca: number, turma: number): Promise<Matricula> {
    return requisicao<Matricula>("/matriculas/", { metodo: "POST", corpo: { crianca, turma } });
  },

  encerrarMatricula(id: number, dataFim: string): Promise<Matricula> {
    return requisicao<Matricula>(`/matriculas/${id}/`, { metodo: "PATCH", corpo: { data_fim: dataFim } });
  },

  // ------------------------------------------------ realocação de um dia
  /** Quem está na chamada da turma no dia e quem já saiu dela realocado. */
  consultaRealocacao(turmaOrigem: number, data: string): Promise<ConsultaRealocacao> {
    return requisicao<ConsultaRealocacao>(`/realocacoes/rapida/?turma_origem=${turmaOrigem}&data=${data}`);
  },

  /** Leva as crianças (todas, se `criancas` vier vazio) para outra turma só nesse dia. */
  realocarNoDia(turmaOrigem: number, turmaDestino: number, data: string, criancas?: number[]): Promise<{ realocadas: string[]; voltaram: string[] }> {
    return requisicao("/realocacoes/rapida/", {
      metodo: "POST",
      corpo: { turma_origem: turmaOrigem, turma_destino: turmaDestino, data, ...(criancas ? { criancas } : {}) },
    });
  },

  desfazerRealocacao(id: number): Promise<null> {
    return requisicao<null>(`/realocacoes/${id}/`, { metodo: "DELETE" });
  },

  /** Só para desfazer uma matrícula feita por engano (sem presenças registradas). */
  removerMatricula(id: number): Promise<null> {
    return requisicao<null>(`/matriculas/${id}/`, { metodo: "DELETE" });
  },
};
