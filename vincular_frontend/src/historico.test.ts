import assert from "node:assert/strict";
import { test } from "node:test";

import {
  agruparPorDia, diaEHora, diferencas, formatarValor, intervaloDoPeriodo, parametrosDoFiltro, rotuloDoDia,
} from "./historico.ts";
import type { FiltroHistorico } from "./historico.ts";
import type { RegistroAuditoria } from "./tipos.ts";

function reg(acao: RegistroAuditoria["acao"], antes: Record<string, unknown> | null, depois: Record<string, unknown> | null): RegistroAuditoria {
  return { id: 1, usuario_id: 1, data_hora: "2026-12-02T15:00:00Z", tabela: "crianca", registro_id: 5, acao, valores_antes: antes, valores_depois: depois };
}

const VAZIO: FiltroHistorico = { tipo: null, acao: null, usuario: null, crianca: null, de: "", ate: "", pagina: 1 };

test("período pronto vira intervalo inclusive", () => {
  assert.deepEqual(intervaloDoPeriodo("hoje", "2026-12-02"), { de: "2026-12-02", ate: "2026-12-02" });
  assert.deepEqual(intervaloDoPeriodo("7d", "2026-12-02"), { de: "2026-11-26", ate: "2026-12-02" });
  assert.deepEqual(intervaloDoPeriodo("tudo", "2026-12-02"), { de: "", ate: "" });
});

test("parâmetros da consulta", () => {
  assert.equal(parametrosDoFiltro(VAZIO), "page_size=30");
  const p = new URLSearchParams(parametrosDoFiltro({ ...VAZIO, tipo: "matriculas", acao: "DELETE", usuario: 3, crianca: 9, de: "2026-12-01", ate: "2026-12-02", pagina: 2 }));
  assert.equal(p.get("tabela__in"), "matricula,realocacao");
  assert.equal(p.get("acao"), "DELETE");
  assert.equal(p.get("usuario_id"), "3");
  assert.equal(p.get("crianca"), "9");
  assert.equal(p.get("de"), "2026-12-01");
  assert.equal(p.get("page"), "2");
});

test("dia e hora no fuso de Fortaleza (UTC-3)", () => {
  assert.deepEqual(diaEHora("2026-12-02T02:30:00Z"), { dia: "2026-12-01", hora: "23:30" });
  assert.deepEqual(diaEHora("2026-12-02T15:05:00Z"), { dia: "2026-12-02", hora: "12:05" });
});

test("rótulo e agrupamento por dia", () => {
  assert.equal(rotuloDoDia("2026-12-02", "2026-12-02"), "Hoje");
  assert.equal(rotuloDoDia("2026-12-01", "2026-12-02"), "Ontem");
  assert.equal(rotuloDoDia("2026-11-27", "2026-12-02"), "Sexta-feira, 27/11/2026");
  const grupos = agruparPorDia([
    { data_hora: "2026-12-02T15:00:00Z" }, { data_hora: "2026-12-02T12:00:00Z" }, { data_hora: "2026-12-01T12:00:00Z" },
  ], "2026-12-02");
  assert.deepEqual(grupos.map((g) => [g.rotulo, g.itens.length]), [["Hoje", 2], ["Ontem", 1]]);
});

test("alteração mostra só os campos que mudaram, sem campos técnicos", () => {
  const d = diferencas(reg("UPDATE",
    { id: 5, nome: "Ana", telefone: "1", atualizado_em: "x", ativo: true },
    { id: 5, nome: "Ana", telefone: "2", atualizado_em: "y", ativo: false }));
  assert.deepEqual(d, [
    { campo: "telefone", rotulo: "Telefone", antes: "1", depois: "2" },
    { campo: "ativo", rotulo: "Ativo", antes: "Sim", depois: "Não" },
  ]);
});

test("inclusão e exclusão mostram os valores preenchidos", () => {
  const inclusao = diferencas(reg("INSERT", null, { id: 1, nome: "Ana", codigo_rm: null, data_nascimento: "2016-03-04" }));
  assert.deepEqual(inclusao.map((x) => [x.rotulo, x.antes, x.depois]), [["Nome", null, "Ana"], ["Nascimento", null, "04/03/2016"]]);
  const exclusao = diferencas(reg("DELETE", { situacao: "ausente" }, null));
  assert.deepEqual(exclusao.map((x) => [x.rotulo, x.antes, x.depois]), [["Situação", "Ausente", null]]);
});

test("valores legíveis", () => {
  assert.equal(formatarValor("crianca_id", 4, { crianca_nome: "Bia" }), "Bia");
  assert.equal(formatarValor("profissional_id", 2, { usuarios: { 2: "Júlia" } }), "Júlia");
  assert.equal(formatarValor("turma_id", 7), "#7");
  assert.equal(formatarValor("tempo", 2), "2º horário");
  assert.equal(formatarValor("horario", "D1"), "1º horário");
  assert.equal(formatarValor("foto", "criancas/abc.png"), "abc.png");
  assert.equal(formatarValor("codigo_rm", null), "—");
});
