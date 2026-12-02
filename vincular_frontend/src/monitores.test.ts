import assert from "node:assert/strict";
import { test } from "node:test";

import {
  filtrarAcessos, salasSemMonitor, sugerirLogin, textoUltimoAcesso, transferencias, validarAcesso,
} from "./monitores.ts";
import type { Acesso, Sala } from "./tipos.ts";

function acesso(id: number, nome: string, extra: Partial<Acesso> = {}): Acesso {
  return {
    id, nome, login: nome.toLowerCase(), perfil: "monitor", ativo: true,
    criado_em: "2026-01-01T00:00:00Z", ultimo_acesso: null, salas: [], salas_nomes: [], ...extra,
  };
}

function sala(id: number, profissional: number | null, ativa = true): Sala {
  return { id, nome: `Sala ${id}`, profissional, profissional_nome: profissional ? `M${profissional}` : null, ativa };
}

test("filtra por perfil, inativos e busca sem acento (inclui nome da sala)", () => {
  const lista = [
    acesso(1, "Júlia", { salas_nomes: ["Artesania Iara"] }),
    acesso(2, "Bruno", { ativo: false }),
    acesso(3, "Coordenação", { perfil: "administrador" }),
  ];
  assert.deepEqual(filtrarAcessos(lista, { perfil: "todos", inativos: false, busca: "" }).map((a) => a.id), [1, 3]);
  assert.deepEqual(filtrarAcessos(lista, { perfil: "monitor", inativos: true, busca: "" }).map((a) => a.id), [1, 2]);
  assert.deepEqual(filtrarAcessos(lista, { perfil: "todos", inativos: true, busca: "julia" }).map((a) => a.id), [1]);
  assert.deepEqual(filtrarAcessos(lista, { perfil: "todos", inativos: true, busca: "iara" }).map((a) => a.id), [1]);
  assert.deepEqual(filtrarAcessos(lista, { perfil: "todos", inativos: true, busca: "coordenacao" }).map((a) => a.id), [3]);
});

test("salas sem monitor ignoram as inativas", () => {
  assert.deepEqual(salasSemMonitor([sala(1, null), sala(2, 5), sala(3, null, false)]).map((s) => s.id), [1]);
});

test("transferências são só as salas de outro monitor", () => {
  const salas = [sala(1, null), sala(2, 7), sala(3, 9)];
  assert.deepEqual(transferencias([1, 2, 3], salas, 7).map((s) => s.id), [3]);
  assert.deepEqual(transferencias([2], salas, null).map((s) => s.id), [2]);
});

test("validação do formulário", () => {
  const base = { nome: "Ana", login: "ana", senha: "senha-forte", novo: true };
  assert.equal(validarAcesso(base), null);
  assert.equal(validarAcesso({ ...base, nome: " " }), "Informe o nome.");
  assert.equal(validarAcesso({ ...base, login: "ana maria" }), "O login não pode ter espaços.");
  assert.equal(validarAcesso({ ...base, senha: "" }), "Defina uma senha.");
  assert.equal(validarAcesso({ ...base, senha: "", novo: false }), null); // edição sem trocar a senha
  assert.match(validarAcesso({ ...base, senha: "123" }) ?? "", /8 caracteres/);
});

test("sugere login a partir do nome", () => {
  assert.equal(sugerirLogin("Ana Maria Souza"), "ana.souza");
  assert.equal(sugerirLogin("  João "), "joao");
  assert.equal(sugerirLogin(""), "");
});

test("texto do último acesso", () => {
  const agora = new Date(2026, 11, 2, 18, 0);
  assert.equal(textoUltimoAcesso(null, agora), "Nunca entrou");
  assert.equal(textoUltimoAcesso(new Date(2026, 11, 2, 9, 5).toISOString(), agora), "hoje às 09:05");
  assert.equal(textoUltimoAcesso(new Date(2026, 11, 1, 9, 5).toISOString(), agora), "ontem");
  assert.equal(textoUltimoAcesso(new Date(2026, 10, 27).toISOString(), agora), "há 5 dias");
  assert.equal(textoUltimoAcesso(new Date(2026, 0, 15).toISOString(), agora), "15/01/2026");
});
