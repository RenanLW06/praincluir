import assert from "node:assert/strict";
import { test } from "node:test";

import {
  agrupamentoSugerido,
  faixaDeCalor,
  indicesDeRotulo,
  marcasDoEixo,
  periodoDoPreset,
  rotuloPeriodo,
  rotuloPeriodoLongo,
  SITUACOES_GRAFICO,
  variacao,
} from "./relatorios.ts";

test("presets terminam hoje", () => {
  assert.deepEqual(periodoDoPreset("7d", "2026-12-03"), { de: "2026-11-27", ate: "2026-12-03" });
  assert.deepEqual(periodoDoPreset("30d", "2026-12-03"), { de: "2026-11-04", ate: "2026-12-03" });
  assert.deepEqual(periodoDoPreset("mes", "2026-12-03"), { de: "2026-12-01", ate: "2026-12-03" });
  assert.deepEqual(periodoDoPreset("ano", "2026-12-03"), { de: "2026-01-01", ate: "2026-12-03" });
});

test("agrupamento sugerido pelo tamanho do período", () => {
  assert.equal(agrupamentoSugerido("2026-11-04", "2026-12-03"), "dia");
  assert.equal(agrupamentoSugerido("2026-09-01", "2026-12-03"), "semana");
  assert.equal(agrupamentoSugerido("2026-01-01", "2026-12-03"), "mes");
});

test("rótulos de período", () => {
  assert.equal(rotuloPeriodo("2026-12-03", "dia"), "03/12");
  assert.equal(rotuloPeriodo("2026-12-01", "mes"), "dez/26");
  assert.equal(rotuloPeriodoLongo("2026-11-30", "semana"), "Semana de 30/11 a 06/12");
  assert.equal(rotuloPeriodoLongo("2026-12-03", "dia"), "Qui, 03/12/2026");
});

test("marcas do eixo são redondas e cobrem o máximo", () => {
  assert.deepEqual(marcasDoEixo(37), [0, 10, 20, 30, 40]);
  assert.deepEqual(marcasDoEixo(3), [0, 1, 2, 3]);
  assert.deepEqual(marcasDoEixo(0), [0, 1]);
  const m = marcasDoEixo(812);
  assert.ok(m[m.length - 1] >= 812 && m.length <= 6);
});

test("variação em pontos e em porcentagem", () => {
  assert.equal(variacao(82.5, 80, "pp"), 2.5);
  assert.equal(variacao(120, 100, "pct"), 20);
  assert.equal(variacao(5, 0, "pct"), null);
  assert.equal(variacao(null, 80, "pp"), null);
});

test("faixas do mapa de calor", () => {
  assert.equal(faixaDeCalor(null), null);
  assert.equal(faixaDeCalor(55), 1);
  assert.equal(faixaDeCalor(70), 3);
  assert.equal(faixaDeCalor(100), 5);
});

test("rótulos do eixo X não encavalam e incluem as pontas", () => {
  assert.deepEqual(indicesDeRotulo(5, 500), [0, 1, 2, 3, 4]);
  const i = indicesDeRotulo(60, 440);
  assert.equal(i[0], 0);
  assert.equal(i[i.length - 1], 59);
  assert.ok(i.length <= 10);
});

test("ordem das situações é fixa: presente, atrasado, justificada, falta", () => {
  assert.deepEqual(SITUACOES_GRAFICO.map((s) => s.chave), ["presente", "atrasado", "ausente_justificada", "ausente"]);
});

test("telefone com DDD e link do WhatsApp", async () => {
  const { telefoneComDDD, telefoneParaLigar, linkWhatsApp, mensagemBuscaAtiva } = await import("./relatorios.ts");
  assert.equal(telefoneComDDD("(85) 98888-7777 / 3333-4444"), "85988887777");
  assert.equal(telefoneComDDD("988887777/ 85 3333-4444"), "8533334444"); // o primeiro não tem DDD
  assert.equal(telefoneComDDD("+55 85 98888-7777"), "85988887777");
  assert.equal(telefoneComDDD("98888-7777"), null);
  assert.equal(telefoneComDDD("985202965/992334774", "88"), "88985202965"); // sem DDD: usa o da cidade
  assert.equal(telefoneComDDD("085 98888-7777"), "85988887777");
  assert.equal(telefoneParaLigar("985202965/992334774"), "985202965");
  assert.equal(telefoneParaLigar("(85) 98888-7777"), "+5585988887777");
  assert.equal(telefoneParaLigar("sem"), null);
  assert.equal(linkWhatsApp(null, "oi"), null);
  assert.equal(linkWhatsApp("85 98888-7777", "oi tudo"), "https://wa.me/5585988887777?text=oi%20tudo");
  assert.match(mensagemBuscaAtiva("MARIA DA SILVA", "JOAO PEDRO"), /^Olá, Maria! .*falta de Joao/);
});
