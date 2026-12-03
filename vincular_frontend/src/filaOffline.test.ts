import assert from "node:assert/strict";
import { test } from "node:test";

import { aplicarNaTela, enfileirar, enviarFila, lerFila, pendentesDe } from "./filaOffline.ts";
import type { Armazenamento, PresencaPendente } from "./filaOffline.ts";
import type { AulaDaCrianca } from "./tipos.ts";

function memoria(): Armazenamento {
  const dados = new Map<string, string>();
  return { getItem: (c) => dados.get(c) ?? null, setItem: (c, v) => void dados.set(c, v) };
}

function item(extra: Partial<PresencaPendente> = {}): PresencaPendente {
  return { usuario: 1, crianca: 10, nome: "Ana", data: "2026-12-03", situacao: "presente", justificativa: null, marcada_em: "t", ...extra };
}

test("remarcar a mesma aula substitui; 'todas' passa por cima do dia", () => {
  const a = memoria();
  enfileirar(a, item({ turma: 5, situacao: "ausente" }));
  enfileirar(a, item({ turma: 5, situacao: "atrasado" }));
  enfileirar(a, item({ turma: 6 }));
  assert.deepEqual(lerFila(a).map((p) => [p.turma, p.situacao]), [[5, "atrasado"], [6, "presente"]]);
  enfileirar(a, item({ situacao: "presente" }));
  assert.equal(lerFila(a).length, 1);
  enfileirar(a, item({ crianca: 11 }));
  enfileirar(a, item({ usuario: 2 }));
  assert.equal(pendentesDe(a, 1).length, 2);
});

test("envia na ordem, para quando a rede cai e tira as recusadas", async () => {
  const a = memoria();
  enfileirar(a, item({ crianca: 1, marcada_em: "1" }));
  enfileirar(a, item({ crianca: 2, marcada_em: "2" }));
  enfileirar(a, item({ crianca: 3, marcada_em: "3" }));
  enfileirar(a, item({ crianca: 4, marcada_em: "4", usuario: 2 }));
  const enviadas: number[] = [];
  const r = await enviarFila(a, 1, async (p) => {
    if (p.crianca === 2) throw Object.assign(new Error("Matrícula encerrada."), { status: 400 });
    if (p.crianca === 3) throw Object.assign(new Error("sem rede"), { status: 0 });
    enviadas.push(p.crianca);
  });
  assert.deepEqual(enviadas, [1]);
  assert.equal(r.enviadas, 1);
  assert.deepEqual(r.recusadas.map((x) => [x.item.crianca, x.motivo]), [[2, "Matrícula encerrada."]]);
  assert.equal(r.restantes, 1);
  assert.deepEqual(lerFila(a).map((p) => p.crianca), [3, 4]); // a do outro usuário fica

  const r2 = await enviarFila(a, 1, async () => undefined);
  assert.equal(r2.enviadas, 1);
  assert.deepEqual(lerFila(a).map((p) => p.crianca), [4]);
});

test("aplica a marcação na tela", () => {
  const aulas = [{ turma: 1, situacao: null, justificativa: null }, { turma: 2, situacao: "ausente", justificativa: null }] as AulaDaCrianca[];
  assert.deepEqual(aplicarNaTela(aulas, undefined, "presente", null).map((x) => x.situacao), ["presente", "presente"]);
  const j = aplicarNaTela(aulas, 2, "ausente_justificada", "médico");
  assert.deepEqual(j.map((x) => [x.situacao, x.justificativa]), [[null, null], ["ausente_justificada", "médico"]]);
});
