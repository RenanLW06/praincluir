import assert from "node:assert/strict";
import { test } from "node:test";

import { descreverAtividade, formatarDataHora } from "./atividade.ts";
import type { RegistroAuditoria } from "./tipos.ts";

const NOMES = { criancas: { 2: "Criança demonstrativa 02" }, usuarios: { 1: "Administrador" } };

function registro(parcial: Partial<RegistroAuditoria>): RegistroAuditoria {
  return {
    id: 1, usuario_id: 1, data_hora: "2026-11-06T09:47:08-03:00", tabela: "presenca",
    registro_id: 9, acao: "INSERT", valores_antes: null, valores_depois: null, ...parcial,
  };
}

test("data e hora no fuso de Fortaleza", () => {
  assert.equal(formatarDataHora("2026-11-06T09:47:08-03:00"), "06/11/2026, 09:47:08");
  assert.equal(formatarDataHora("2026-11-06T12:47:08Z"), "06/11/2026, 09:47:08");
});

test("frequência atualizada mostra criança, data e situação", () => {
  const a = descreverAtividade(registro({
    acao: "UPDATE",
    valores_antes: { crianca_id: 2, data: "2026-11-06", situacao: "presente", justificativa: null },
    valores_depois: { crianca_id: 2, data: "2026-11-06", situacao: "ausente", justificativa: null },
  }), NOMES);
  assert.equal(a.titulo, "Frequência atualizada");
  assert.equal(a.detalhe, "Criança demonstrativa 02 · 06/11/2026 · Ausente");
  assert.equal(a.por, "Administrador");
  assert.equal(a.quando, "06/11/2026, 09:47:08");
});

test("mudança de justificativa vira 'Justificativa atualizada'", () => {
  const a = descreverAtividade(registro({
    acao: "UPDATE",
    valores_antes: { crianca_id: 2, data: "2026-11-06", situacao: "ausente_justificada", justificativa: "Gripe" },
    valores_depois: { crianca_id: 2, data: "2026-11-06", situacao: "ausente_justificada", justificativa: "Consulta" },
  }), NOMES);
  assert.equal(a.titulo, "Justificativa atualizada");
});

test("usuário editado mostra o login; usuário desconhecido vira 'Sistema'", () => {
  const a = descreverAtividade(registro({
    tabela: "usuario", acao: "UPDATE", usuario_id: null,
    valores_antes: { login: "maria", nome: "Maria" }, valores_depois: { login: "maria", nome: "Maria S." },
  }), NOMES);
  assert.equal(a.titulo, "Usuário editado");
  assert.equal(a.detalhe, "maria");
  assert.equal(a.por, "Sistema");
});

test("criança cadastrada, desligada e matrícula encerrada", () => {
  const nova = descreverAtividade(registro({
    tabela: "crianca", registro_id: 2, acao: "INSERT", valores_depois: { nome: "Ana", ativo: true },
  }), NOMES);
  assert.equal(nova.titulo, "Criança cadastrada");
  assert.equal(nova.detalhe, "Criança demonstrativa 02"); // nome conhecido tem prioridade

  const desligada = descreverAtividade(registro({
    tabela: "crianca", registro_id: 2, acao: "UPDATE",
    valores_antes: { ativo: true }, valores_depois: { ativo: false },
  }), NOMES);
  assert.equal(desligada.titulo, "Criança desligada");

  const encerrada = descreverAtividade(registro({
    tabela: "matricula", acao: "UPDATE",
    valores_antes: { crianca_id: 2, data_fim: null }, valores_depois: { crianca_id: 2, data_fim: "2026-12-01" },
  }), NOMES);
  assert.equal(encerrada.titulo, "Matrícula encerrada");
});

test("criança sem nome conhecido e tabela desconhecida não quebram", () => {
  const a = descreverAtividade(registro({ valores_depois: { crianca_id: 77, data: "2026-11-06", situacao: "presente" } }), NOMES);
  assert.match(a.detalhe, /Criança #77/);
  const b = descreverAtividade(registro({ tabela: "outra", acao: "DELETE" }), NOMES);
  assert.equal(b.titulo, "outra (DELETE)");
});

test("registros da criança e diário da sala no histórico", () => {
  const evolucao = descreverAtividade(registro({
    tabela: "ocorrencia", valores_depois: { crianca_id: 2, tipo: "evolucao", data: "2026-11-06", texto: "x" },
  }), NOMES);
  assert.equal(evolucao.titulo, "Evolução registrada");
  assert.equal(evolucao.detalhe, "Criança demonstrativa 02");
  const ocorrido = descreverAtividade(registro({
    tabela: "ocorrencia", acao: "UPDATE",
    valores_antes: { crianca_id: 2, tipo: "ocorrido", texto: "a" }, valores_depois: { crianca_id: 2, tipo: "ocorrido", texto: "b" },
  }), NOMES);
  assert.equal(ocorrido.titulo, "Ocorrido editado");
  const diario = descreverAtividade(registro({
    tabela: "diario_sala", sala_nome: "Judô", valores_depois: { sala_id: 3, data: "2026-11-06", texto: "x" },
  }), NOMES);
  assert.equal(diario.titulo, "Diário da sala escrito");
  assert.equal(diario.detalhe, "Judô · 06/11/2026");
});

test("usa o nome que a API de auditoria já resolveu (criança além das 500 primeiras)", () => {
  const a = descreverAtividade({
    id: 9, usuario_id: 4, data_hora: "2026-12-03T10:00:00-03:00", tabela: "presenca", registro_id: 50, acao: "INSERT",
    valores_antes: null, valores_depois: { crianca_id: 1234, situacao: "atrasado", data: "2026-12-03" },
    crianca_id: 1234, crianca_nome: "Maria da Silva", usuario_nome: "Coordenação",
  });
  assert.match(a.titulo + a.detalhe, /Maria da Silva/);
  assert.equal(a.por, "Coordenação");
});
