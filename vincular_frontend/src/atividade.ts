import { formatarData } from "./calendario.ts";
import type { RegistroAuditoria } from "./tipos.ts";

export interface Atividade {
  id: number;
  titulo: string;
  detalhe: string;
  quando: string;
  por: string;
}

export interface NomesConhecidos {
  criancas: Record<number, string>;
  usuarios: Record<number, string>;
}

const SITUACAO: Record<string, string> = {
  presente: "Presente",
  ausente: "Ausente",
  ausente_justificada: "Ausente justificada",
  atrasado: "Atrasado",
};

type Valores = Record<string, unknown>;

function texto(valor: unknown): string {
  return typeof valor === "string" || typeof valor === "number" ? String(valor) : "";
}

export function formatarDataHora(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return iso;
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Fortaleza",
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hour12: false,
  }).formatToParts(data);
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? "";
  return `${p("day")}/${p("month")}/${p("year")}, ${p("hour")}:${p("minute")}:${p("second")}`;
}

function dataCurta(valor: unknown): string {
  const t = texto(valor);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? formatarData(t) : t;
}

/** Transforma um registro de auditoria em uma frase para a "Atividade recente". */
export function descreverAtividade(reg: RegistroAuditoria, nomes: NomesConhecidos = { criancas: {}, usuarios: {} }): Atividade {
  const antes: Valores = reg.valores_antes ?? {};
  const depois: Valores = reg.valores_depois ?? {};
  const base: Valores = reg.valores_depois ?? reg.valores_antes ?? {};
  const inclusao = reg.acao === "INSERT";
  const exclusao = reg.acao === "DELETE";

  const idCrianca = reg.tabela === "crianca" ? reg.registro_id : Number(base["crianca_id"]);
  const nomeCrianca =
    (idCrianca !== null && nomes.criancas[idCrianca]) || reg.crianca_nome || texto(base["nome"]) || `Criança #${String(idCrianca)}`;

  let titulo = `${reg.tabela} (${reg.acao})`;
  let detalhe = "";

  switch (reg.tabela) {
    case "crianca":
      detalhe = nomeCrianca;
      if (inclusao) titulo = "Criança cadastrada";
      else if (exclusao) titulo = "Criança removida";
      else if (antes["ativo"] !== depois["ativo"]) titulo = depois["ativo"] ? "Criança reativada" : "Criança desligada";
      else titulo = "Cadastro atualizado";
      break;
    case "presenca": {
      const situacao = SITUACAO[texto(base["situacao"])] ?? texto(base["situacao"]);
      detalhe = `${nomeCrianca} · ${dataCurta(base["data"])} · ${situacao}`;
      if (inclusao) titulo = "Frequência registrada";
      else if (exclusao) titulo = "Frequência removida";
      else if (depois["situacao"] === "ausente_justificada" && antes["justificativa"] !== depois["justificativa"]) {
        titulo = "Justificativa atualizada";
      } else titulo = "Frequência atualizada";
      break;
    }
    case "matricula":
      detalhe = nomeCrianca;
      if (inclusao) titulo = "Matrícula criada";
      else if (exclusao) titulo = "Matrícula removida";
      else if (depois["data_fim"] && !antes["data_fim"]) titulo = "Matrícula encerrada";
      else titulo = "Matrícula atualizada";
      break;
    case "realocacao":
      titulo = exclusao ? "Realocação desfeita" : "Realocação registrada";
      detalhe = `${nomeCrianca} · ${dataCurta(base["data"])}`;
      break;
    case "ocorrencia": {
      const [tipo, o] = base["tipo"] === "evolucao" ? ["Evolução", "a"] : ["Ocorrido", "o"];
      titulo = `${tipo} ${exclusao ? "removid" : inclusao ? "registrad" : "editad"}${o}`;
      detalhe = nomeCrianca;
      break;
    }
    case "diario_sala":
      titulo = exclusao ? "Página do diário removida" : inclusao ? "Diário da sala escrito" : "Diário da sala editado";
      detalhe = `${texto(reg.sala_nome ?? "") || "Sala"} · ${dataCurta(base["data"])}`;
      break;
    case "usuario":
      titulo = inclusao ? "Usuário criado" : exclusao ? "Usuário removido" : "Usuário editado";
      detalhe = texto(base["login"]) || texto(base["nome"]);
      break;
    case "sala":
      titulo = inclusao ? "Sala criada" : exclusao ? "Sala removida" : "Sala atualizada";
      detalhe = texto(base["nome"]);
      break;
    case "turma":
      titulo = inclusao ? "Turma criada" : exclusao ? "Turma removida" : "Turma atualizada";
      detalhe = `Turma ${texto(base["letra"])} · ${texto(base["horario"])}`;
      break;
  }

  return {
    id: reg.id,
    titulo,
    detalhe,
    quando: formatarDataHora(reg.data_hora),
    por: (reg.usuario_id !== null && nomes.usuarios[reg.usuario_id]) || reg.usuario_nome || "Sistema",
  };
}
