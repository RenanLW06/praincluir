import type { Acesso, Perfil, Sala } from "./tipos.ts";

export type FiltroPerfil = "todos" | Perfil;

export const SENHA_MINIMA = 8; // igual ao MinimumLengthValidator do Django

function semAcento(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Filtra por perfil, situação e busca (nome, login ou sala), ignorando acentos. */
export function filtrarAcessos(
  lista: Acesso[],
  filtro: { perfil: FiltroPerfil; inativos: boolean; busca: string },
): Acesso[] {
  const termo = semAcento(filtro.busca.trim());
  return lista.filter((a) => {
    if (filtro.perfil !== "todos" && a.perfil !== filtro.perfil) return false;
    if (!filtro.inativos && !a.ativo) return false;
    if (!termo) return true;
    return [a.nome, a.login, ...a.salas_nomes].some((t) => semAcento(t).includes(termo));
  });
}

/** Salas ativas que ninguém atende: nelas nenhum monitor consegue fazer a chamada. */
export function salasSemMonitor(salas: Sala[]): Sala[] {
  return salas.filter((s) => s.ativa && s.profissional === null);
}

/** Salas escolhidas que hoje pertencem a outro monitor (serão transferidas ao salvar). */
export function transferencias(escolhidas: number[], salas: Sala[], usuarioId: number | null): Sala[] {
  return salas.filter(
    (s) => escolhidas.includes(s.id) && s.profissional !== null && s.profissional !== usuarioId,
  );
}

/** Confere o formulário antes de enviar; devolve a primeira mensagem de erro ou null. */
export function validarAcesso(dados: { nome: string; login: string; senha: string; novo: boolean }): string | null {
  if (!dados.nome.trim()) return "Informe o nome.";
  if (!dados.login.trim()) return "Informe o login.";
  if (/\s/.test(dados.login.trim())) return "O login não pode ter espaços.";
  if (dados.novo && !dados.senha) return "Defina uma senha.";
  if (dados.senha && dados.senha.length < SENHA_MINIMA) {
    return `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`;
  }
  return null;
}

/** Sugere um login a partir do nome: "Ana Maria Souza" → "ana.souza". */
export function sugerirLogin(nome: string): string {
  const partes = semAcento(nome).replace(/[^a-z\s]/g, "").split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "";
  return partes.length === 1 ? partes[0] : `${partes[0]}.${partes[partes.length - 1]}`;
}

/** "hoje às 14:05", "ontem", "há 5 dias", "12/03/2026" ou "Nunca entrou". */
export function textoUltimoAcesso(iso: string | null, agora: Date = new Date()): string {
  if (!iso) return "Nunca entrou";
  const data = new Date(iso);
  const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dias = Math.round((dia(agora) - dia(data)) / 86_400_000);
  if (dias <= 0) {
    const hora = `${String(data.getHours()).padStart(2, "0")}:${String(data.getMinutes()).padStart(2, "0")}`;
    return `hoje às ${hora}`;
  }
  if (dias === 1) return "ontem";
  if (dias < 30) return `há ${dias} dias`;
  return data.toLocaleDateString("pt-BR");
}
