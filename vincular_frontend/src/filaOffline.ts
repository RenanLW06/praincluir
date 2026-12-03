// Presenças marcadas sem internet: ficam guardadas no aparelho (localStorage) e são enviadas,
// na ordem em que foram marcadas, assim que a conexão voltar. Sem React, para poder testar.
import type { AulaDaCrianca, Situacao } from "./tipos.ts";

export const CHAVE_FILA = "vincular.presencasPendentes";

export interface PresencaPendente {
  usuario: number; // quem marcou: só essa pessoa envia (a auditoria fica no nome certo)
  crianca: number;
  nome: string;
  data: string;
  turma?: number; // sem turma: todas as aulas do dia
  situacao: Situacao;
  justificativa: string | null;
  marcada_em: string;
}

export interface Armazenamento {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
}

export function lerFila(armazenamento: Armazenamento): PresencaPendente[] {
  try {
    const bruto = armazenamento.getItem(CHAVE_FILA);
    const fila: unknown = bruto ? JSON.parse(bruto) : [];
    return Array.isArray(fila) ? (fila as PresencaPendente[]) : [];
  } catch {
    return [];
  }
}

function gravar(armazenamento: Armazenamento, fila: PresencaPendente[]): void {
  armazenamento.setItem(CHAVE_FILA, JSON.stringify(fila));
}

const mesmaMarcacao = (a: PresencaPendente, b: PresencaPendente) =>
  a.usuario === b.usuario && a.crianca === b.crianca && a.data === b.data && a.turma === b.turma;

/** Guarda uma marcação. Remarcar a mesma aula substitui a anterior (vale a última). */
export function enfileirar(armazenamento: Armazenamento, item: PresencaPendente): PresencaPendente[] {
  const fila = lerFila(armazenamento).filter((p) => !mesmaMarcacao(p, item));
  // "Todas as aulas do dia" passa por cima do que estava guardado para aquele dia.
  const restante = item.turma === undefined
    ? fila.filter((p) => !(p.usuario === item.usuario && p.crianca === item.crianca && p.data === item.data))
    : fila;
  restante.push(item);
  gravar(armazenamento, restante);
  return restante;
}

export function pendentesDe(armazenamento: Armazenamento, usuario: number): PresencaPendente[] {
  return lerFila(armazenamento).filter((p) => p.usuario === usuario);
}

export interface ResultadoEnvio {
  enviadas: number;
  recusadas: { item: PresencaPendente; motivo: string }[];
  restantes: number;
}

/**
 * Envia as marcações de `usuario`, uma por vez, na ordem. Se a rede cair de novo (status 0) ou a
 * sessão acabar (401), para e deixa o resto para depois. Se o servidor recusar uma (ex.: matrícula
 * encerrada), ela sai da fila e volta em `recusadas` para avisar quem marcou.
 */
export async function enviarFila(
  armazenamento: Armazenamento,
  usuario: number,
  enviar: (p: PresencaPendente) => Promise<unknown>,
): Promise<ResultadoEnvio> {
  const resultado: ResultadoEnvio = { enviadas: 0, recusadas: [], restantes: 0 };
  for (const item of pendentesDe(armazenamento, usuario)) {
    try {
      await enviar(item);
      resultado.enviadas += 1;
    } catch (e) {
      const status = (e as { status?: number }).status ?? 0;
      if (status === 0 || status === 401) break;
      resultado.recusadas.push({ item, motivo: e instanceof Error ? e.message : String(e) });
    }
    // Relê a fila a cada passo: pode ter chegado marcação nova enquanto enviava.
    gravar(armazenamento, lerFila(armazenamento).filter((p) => !(mesmaMarcacao(p, item) && p.marcada_em === item.marcada_em)));
  }
  resultado.restantes = pendentesDe(armazenamento, usuario).length;
  return resultado;
}

/** Mostra na tela a marcação guardada, como se já tivesse ido (as aulas do dia, com a situação nova). */
export function aplicarNaTela(aulas: AulaDaCrianca[], turma: number | undefined, situacao: Situacao, justificativa: string | null): AulaDaCrianca[] {
  return aulas.map((a) => (turma === undefined || a.turma === turma
    ? { ...a, situacao, justificativa: situacao === "ausente_justificada" ? justificativa : null }
    : a));
}
