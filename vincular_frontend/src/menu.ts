import type { Perfil } from "./tipos.ts";

export type Pagina =
  | "visao"
  | "criancas"
  | "salas"
  | "presenca"
  | "relatorios"
  | "diario"
  | "monitores"
  | "importacao"
  | "historico";

export type NomeIcone =
  | "painel"
  | "crianca"
  | "salas"
  | "presenca"
  | "relatorios"
  | "diario"
  | "monitores"
  | "importacao"
  | "historico";

export interface ItemMenu {
  id: Pagina;
  rotulo: string;
  icone: NomeIcone;
  descricao: string;
  disponivel: boolean; // false = ainda não construída ("Em breve")
  perfis: Perfil[];
}

export const MENU: ItemMenu[] = [
  { id: "visao", rotulo: "Visão geral", icone: "painel", descricao: "Indicadores e atividade recente", disponivel: true, perfis: ["administrador"] },
  { id: "criancas", rotulo: "Crianças", icone: "crianca", descricao: "Consultar e editar cadastros", disponivel: true, perfis: ["administrador", "monitor"] },
  { id: "salas", rotulo: "Salas e turmas", icone: "salas", descricao: "Salas, turmas e matrículas", disponivel: true, perfis: ["administrador"] },
  { id: "presenca", rotulo: "Presença", icone: "presenca", descricao: "Registrar frequência e faltas", disponivel: true, perfis: ["administrador"] },
  { id: "relatorios", rotulo: "Relatórios", icone: "relatorios", descricao: "Painel de presenças por período, sala e horário", disponivel: true, perfis: ["administrador"] },
  { id: "diario", rotulo: "Diário das salas", icone: "diario", descricao: "Como foi o dia em cada sala", disponivel: true, perfis: ["administrador", "monitor"] },
  { id: "monitores", rotulo: "Monitores", icone: "monitores", descricao: "Acessos e salas de cada monitor", disponivel: true, perfis: ["administrador"] },
  { id: "importacao", rotulo: "Importação", icone: "importacao", descricao: "Enviar planilhas Excel ou CSV", disponivel: true, perfis: ["administrador"] },
  { id: "historico", rotulo: "Histórico e auditoria", icone: "historico", descricao: "Quem alterou o quê", disponivel: true, perfis: ["administrador"] },
];

export function menuDoPerfil(perfil: Perfil): ItemMenu[] {
  return MENU.filter((item) => item.perfis.includes(perfil));
}

export function paginaInicial(perfil: Perfil): Pagina {
  return perfil === "administrador" ? "visao" : "criancas";
}

/** Converte "#/criancas" em uma página que o perfil possa abrir; senão, a página inicial. */
export function paginaDoHash(hash: string, perfil: Perfil): Pagina {
  const id = hash.replace(/^#\/?/, "");
  const item = menuDoPerfil(perfil).find((i) => i.id === id);
  return item && item.disponivel ? item.id : paginaInicial(perfil);
}
