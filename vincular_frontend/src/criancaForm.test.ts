import assert from "node:assert/strict";
import { test } from "node:test";

import {
  acrescentarObservacao, camposAlterados, errosDosCampos, formDe, formVazio, montarMultipart, validarForm, valorLegivel,
} from "./criancaForm.ts";
import type { Crianca } from "./tipos.ts";

const HOJE = "2026-12-02";

const MARIA: Crianca = {
  id: 1, nome: "Maria", data_nascimento: "2016-05-20", idade: 10, codigo_v: "V1",
  responsavel: "Ana", telefone: "88999999999", codigo_rm: null, foto: null, distrito: "Centro", ativo: true,
};

test("formulário vazio aponta os obrigatórios", () => {
  const erros = validarForm(formVazio(), HOJE);
  assert.deepEqual(
    Object.keys(erros).sort(),
    ["data_nascimento", "nome", "responsavel", "telefone"],
  );
});

test("na edição só o nome é obrigatório (crianças importadas podem estar incompletas)", () => {
  const importada: Crianca = {
    ...MARIA, data_nascimento: null, idade: null, responsavel: null, telefone: "988",
  };
  const form = formDe(importada);
  assert.deepEqual(validarForm(form, HOJE, true), {});
  assert.deepEqual(Object.keys(validarForm({ ...form, nome: " " }, HOJE, true)), ["nome"]);
});

test("na edição, apagar um campo opcional envia null", () => {
  assert.deepEqual(camposAlterados({ ...formDe(MARIA), telefone: " ", data_nascimento: "" }, MARIA), {
    data_nascimento: null, telefone: null,
  });
});

test("nascimento no futuro e telefone curto são recusados", () => {
  const form = { ...formDe(MARIA), data_nascimento: "2027-01-01", telefone: "123" };
  const erros = validarForm(form, HOJE);
  assert.match(erros.data_nascimento ?? "", /futuro/);
  assert.match(erros.telefone ?? "", /DDD/);
});

test("cadastro válido não tem erros", () => {
  assert.deepEqual(validarForm(formDe(MARIA), HOJE), {});
});

test("na edição, só vai o que mudou e o Código V nunca é enviado", () => {
  const form = { ...formDe(MARIA), nome: "  Maria Souza ", codigo_v: "OUTRO", distrito: "" };
  assert.deepEqual(camposAlterados(form, MARIA), { nome: "Maria Souza", distrito: null });
});

test("na edição sem mudanças nada é enviado", () => {
  assert.deepEqual(camposAlterados(formDe(MARIA), MARIA), {});
});

test("desligar a criança envia ativo=false", () => {
  assert.deepEqual(camposAlterados({ ...formDe(MARIA), ativo: false }, MARIA), { ativo: false });
});

test("na criação vai tudo, com opcionais vazios como null", () => {
  const form = { ...formDe(MARIA), codigo_rm: " ", distrito: "" };
  assert.deepEqual(camposAlterados(form, null), {
    nome: "Maria", data_nascimento: "2016-05-20", codigo_v: "V1", responsavel: "Ana",
    telefone: "88999999999", codigo_rm: null, distrito: null, ativo: true,
    gosta: null, nao_gosta: null, observacao: null, observacoes_importantes: null,
  });
});

test("na criação sem Código V, o campo não é enviado (o sistema gera)", () => {
  const campos = camposAlterados({ ...formDe(MARIA), codigo_v: "  " }, null);
  assert.equal("codigo_v" in campos, false);
  assert.equal(campos.nome, "Maria");
});

test("multipart: null vira texto vazio e foto nula remove a foto", () => {
  const corpo = montarMultipart({ distrito: null, ativo: false }, null);
  assert.equal(corpo.get("distrito"), "");
  assert.equal(corpo.get("ativo"), "false");
  assert.equal(corpo.get("foto"), "");
  assert.equal(montarMultipart({}, undefined).has("foto"), false);
});

test("erros do servidor são separados por campo", () => {
  const erros = errosDosCampos({
    codigo_v: ["Já existe uma criança com este Código V."],
    non_field_errors: ["Problema geral."],
  });
  assert.equal(erros.codigo_v, "Já existe uma criança com este Código V.");
  assert.equal(erros.geral, "Problema geral.");
  assert.deepEqual(errosDosCampos({ detail: "Turma lotada." }), { geral: "Turma lotada." });
  assert.deepEqual(errosDosCampos(null), {});
});

test("valores legíveis", () => {
  assert.equal(valorLegivel("data_nascimento", "2016-05-20"), "20/05/2016");
  assert.equal(valorLegivel("distrito", null), "—");
  assert.equal(valorLegivel("nome", "Ana"), "Ana");
});

test("acrescentarObservacao junta com ponto e vírgula e não repete", () => {
  assert.equal(acrescentarObservacao("", "TEA"), "TEA");
  assert.equal(acrescentarObservacao("TEA", "TDAH"), "TEA; TDAH");
  assert.equal(acrescentarObservacao("TEA; tdah", "TDAH"), "TEA; tdah");
  assert.equal(acrescentarObservacao("TEA\nAsma", "Epilepsia"), "TEA; Asma; Epilepsia");
});

test("perguntas da matrícula vão no cadastro e vazias viram null", () => {
  const form = { ...formVazio(), nome: "Ana", gosta: " Desenhar ", observacoes_importantes: "" };
  const campos = camposAlterados(form, null);
  assert.equal(campos.gosta, "Desenhar");
  assert.equal(campos.observacoes_importantes, null);
});
