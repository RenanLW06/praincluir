import { useRef, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { ROTULOS_CAMPOS, valorLegivel } from "./criancaForm.ts";
import Icone from "./Icones.tsx";
import type { NomeIconeExtra } from "./Icones.tsx";
import { Cabecalho } from "./Layout.tsx";
import type { AcaoImportacao, ResultadoImportacao } from "./tipos.ts";

const TAMANHO_MAXIMO = 5 * 1024 * 1024;

const COLUNAS: { nome: string; descricao: string; obrigatoria: boolean }[] = [
  { nome: "NOME", descricao: "Nome completo da criança", obrigatoria: true },
  { nome: "RM", descricao: "Opcional: código RM da escola", obrigatoria: false },
  { nome: "CÓDIGO VINCULAR", descricao: "Opcional: em branco, o sistema gera (V0001, V0002...)", obrigatoria: false },
  { nome: "DATA NASC.", descricao: "dd/mm/aaaa ou data do Excel; inválida fica em branco", obrigatoria: false },
  { nome: "RESPONSÁVEL", descricao: "Nome do responsável", obrigatoria: false },
  { nome: "TELEFONE", descricao: "Um ou mais telefones (ex.: 988888888/ 997777777)", obrigatoria: false },
];

const ABAS: { acao: AcaoImportacao; rotulo: string }[] = [
  { acao: "nova", rotulo: "Novas" },
  { acao: "atualizada", rotulo: "Atualizadas" },
  { acao: "sem_alteracao", rotulo: "Sem alteração" },
];

const ETAPAS = ["Escolha a planilha", "Confira as mudanças", "Confirme a importação"];

/** `atual`: índice da etapa em andamento (0, 1 ou 2); 3 = todas concluídas. */
function Passos({ atual }: { atual: number }) {
  return (
    <ol className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
      {ETAPAS.map((rotulo, i) => {
        const feito = i < atual;
        const ativo = i === atual;
        return (
          <li
            key={rotulo}
            aria-current={ativo ? "step" : undefined}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
              feito
                ? "border-amarelo-200 bg-amarelo-50 text-amarelo-700"
                : ativo
                  ? "border-marca-200 bg-marca-50 font-semibold text-marca-700"
                  : "border-borda bg-white text-stone-400"
            }`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                feito ? "bg-amarelo-400 text-white" : ativo ? "bg-marca-600 text-white" : "bg-stone-100 text-stone-500"
              }`}
            >
              {feito ? "✓" : i + 1}
            </span>
            <span className="truncate">{rotulo}</span>
          </li>
        );
      })}
    </ol>
  );
}

interface NumeroProps {
  valor: number;
  rotulo: string;
  cor: string; // classes do ícone (fundo + texto)
  icone: NomeIconeExtra;
  ativo?: boolean;
  aoClicar?: () => void;
}

function Numero({ valor, rotulo, cor, icone, ativo, aoClicar }: NumeroProps) {
  const conteudo = (
    <>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${cor}`}>
        <Icone nome={icone} className="h-5 w-5" />
      </span>
      <span>
        <span className="block text-2xl font-extrabold leading-none">{valor}</span>
        <span className="text-sm text-stone-500">{rotulo}</span>
      </span>
    </>
  );
  const base = "flex items-center gap-3 rounded-2xl border bg-white p-4 text-left shadow-sm";
  return aoClicar ? (
    <button
      type="button"
      onClick={aoClicar}
      aria-pressed={ativo}
      className={`${base} transition hover:-translate-y-0.5 hover:shadow-md ${
        ativo ? "border-marca-600 ring-2 ring-marca-100" : "border-borda"
      }`}
    >
      {conteudo}
    </button>
  ) : (
    <div className={`${base} border-borda`}>{conteudo}</div>
  );
}

export default function TelaImportacao() {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<ResultadoImportacao | null>(null);
  const [concluido, setConcluido] = useState<ResultadoImportacao | null>(null);
  const [aba, setAba] = useState<AcaoImportacao>("nova");
  const [ocupado, setOcupado] = useState<"conferindo" | "importando" | "baixando" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  function escolher(novo: File | undefined) {
    setPrevia(null);
    setConcluido(null);
    setErro(null);
    if (!novo) {
      setArquivo(null);
      return;
    }
    if (!/\.(xlsx|csv)$/i.test(novo.name)) {
      setErro("Envie uma planilha .xlsx (Excel) ou .csv. Se estiver em .xls, salve como .xlsx.");
      setArquivo(null);
    } else if (novo.size > TAMANHO_MAXIMO) {
      setErro("O arquivo é maior que 5 MB.");
      setArquivo(null);
    } else {
      setArquivo(novo);
    }
  }

  function recomecar() {
    setArquivo(null);
    setPrevia(null);
    setConcluido(null);
    setErro(null);
    if (entrada.current) entrada.current.value = "";
  }

  async function conferir() {
    if (!arquivo) return;
    setOcupado("conferindo");
    setErro(null);
    try {
      const resultado = await api.importarCriancas(arquivo, false);
      setPrevia(resultado);
      setAba(resultado.novas > 0 ? "nova" : resultado.atualizadas > 0 ? "atualizada" : "sem_alteracao");
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(null);
    }
  }

  async function confirmar() {
    if (!arquivo || !previa) return;
    const total = previa.novas + previa.atualizadas;
    const deFora = previa.ignoradas.length > 0 ? ` ${previa.ignoradas.length} linha(s) ficam de fora.` : "";
    if (!window.confirm(`Gravar ${total} criança(s) no cadastro?${deFora} Esta ação não pode ser desfeita pela importação.`)) {
      return;
    }
    setOcupado("importando");
    setErro(null);
    try {
      const resultado = await api.importarCriancas(arquivo, true);
      if (resultado.aplicado) {
        setConcluido(resultado);
        setPrevia(null);
      } else {
        // Algo mudou entre a conferência e a confirmação: mostra a situação atual.
        setPrevia(resultado);
        setErro(resultado.mensagem);
      }
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(null);
    }
  }

  async function baixarModelo() {
    setOcupado("baixando");
    setErro(null);
    try {
      await api.baixarModeloImportacao();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(null);
    }
  }

  const linhasAba = previa?.linhas.filter((l) => l.acao === aba) ?? [];
  const inativas = previa?.linhas.filter((l) => l.inativa && l.acao !== "sem_alteracao").length ?? 0;
  const ignoradas = previa?.ignoradas ?? [];
  const nadaAGravar = previa !== null && previa.novas + previa.atualizadas === 0;

  return (
    <div className="space-y-4">
      <Cabecalho
        eyebrow="Cadastros"
        titulo="Importação"
        subtitulo="Envie a planilha de crianças (Excel .xlsx ou .csv), confira o que vai mudar e confirme."
      />

      <Passos atual={concluido ? 3 : previa && !nadaAGravar ? 2 : previa ? 1 : 0} />

      {concluido ? (
        <section className="flex flex-col items-center gap-4 rounded-2xl border border-borda bg-white p-8 text-center shadow-sm">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-amarelo-100 text-amarelo-700">
            <Icone nome="presenca" className="h-8 w-8" />
          </span>
          <div role="status">
            <p className="text-2xl font-extrabold">Importação concluída!</p>
            <p className="mt-1 text-stone-600">
              <strong className="text-laranja-600">{concluido.novas}</strong> criança(s) cadastrada(s) e{" "}
              <strong className="text-amarelo-700">{concluido.atualizadas}</strong> atualizada(s).{" "}
              {concluido.sem_alteracao} linha(s) já estavam iguais.
              {concluido.ignoradas.length > 0 && ` ${concluido.ignoradas.length} linha(s) ficaram de fora.`}
            </p>
          </div>
          {concluido.linhas.some((l) => l.acao === "nova") && (
            <div className="w-full max-w-xl text-left">
              <p className="mb-2 text-sm font-semibold text-stone-700">Códigos V das crianças cadastradas</p>
              <ul className="max-h-64 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-borda">
                {concluido.linhas
                  .filter((l) => l.acao === "nova")
                  .map((l) => (
                    <li key={l.linha} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                      <span className="truncate">{l.nome}</span>
                      <span className="shrink-0 rounded-full bg-laranja-50 px-2.5 py-0.5 font-mono text-xs font-bold text-laranja-700 ring-1 ring-laranja-200">
                        {l.codigo_v}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
          <button
            type="button"
            onClick={recomecar}
            className="rounded-xl bg-marca-600 px-5 py-3 font-bold text-white hover:bg-marca-700"
          >
            Importar outra planilha
          </button>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-5">
          <section className="rounded-2xl border border-borda bg-white p-5 shadow-sm lg:col-span-2">
            <h2 className="flex items-center gap-2 text-lg font-extrabold">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amarelo-100 text-amarelo-700">
                <Icone nome="historico" className="h-5 w-5" />
              </span>
              Como montar a planilha
            </h2>
            <p className="mt-3 text-sm text-stone-600">
              Use o formato da lista oficial: cabeçalho com as colunas abaixo, em qualquer ordem. Colunas como Nº,
              TURMA, IDADE e as de presença por mês são ignoradas. Todas as abas são lidas, e o nome da aba
              (D1, D2...) vira o <strong>distrito</strong> da criança.
              Com <strong>Código V</strong> que já existe, a criança é <strong>atualizada</strong>; sem Código V, ela
              é <strong>cadastrada</strong> e o sistema gera o código. Só o nome é obrigatório: o que faltar fica em branco, e células vazias não apagam dados já cadastrados.
            </p>
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {COLUNAS.map((c) => (
                <li
                  key={c.nome}
                  title={c.descricao}
                  className={`rounded-full px-2.5 py-1 font-mono text-xs ${
                    c.obrigatoria ? "bg-marca-50 text-marca-700 ring-1 ring-marca-200" : "bg-stone-100 text-stone-600"
                  }`}
                >
                  {c.nome}
                  {c.obrigatoria && " *"}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-stone-500">
              * única obrigatória. Em .csv, o separador pode ser ponto e vírgula (Excel em português) ou vírgula.
            </p>
            <button
              type="button"
              onClick={() => void baixarModelo()}
              disabled={ocupado !== null}
              className="mt-4 w-full rounded-xl border border-amarelo-200 bg-amarelo-50 px-4 py-2.5 text-sm font-bold text-amarelo-700 hover:bg-amarelo-100 disabled:opacity-50"
            >
              {ocupado === "baixando" ? "Baixando..." : "Baixar planilha-modelo"}
            </button>
          </section>

          <section className="flex flex-col gap-4 rounded-2xl border border-borda bg-white p-5 shadow-sm lg:col-span-3">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setArrastando(true);
              }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => {
                e.preventDefault();
                setArrastando(false);
                if (ocupado === null) escolher(e.dataTransfer.files[0]);
              }}
              className={`flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition ${
                arrastando
                  ? "border-laranja bg-laranja-50"
                  : arquivo
                    ? "border-laranja-200 bg-laranja-50/60"
                    : "border-stone-300 hover:border-laranja hover:bg-laranja-50/60"
              }`}
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-laranja-100 text-laranja-600">
                <Icone nome="importacao" className="h-7 w-7" />
              </span>
              {arquivo ? (
                <>
                  <span className="font-bold text-stone-900">{arquivo.name}</span>
                  <span className="text-sm text-stone-500">
                    {arquivo.size < 1024 ? `${arquivo.size} bytes` : `${Math.round(arquivo.size / 1024)} KB`} · clique para trocar
                  </span>
                </>
              ) : (
                <>
                  <span className="font-bold text-stone-900">Arraste a planilha aqui</span>
                  <span className="text-sm text-stone-500">ou clique para escolher (.xlsx ou .csv, até 5 MB)</span>
                </>
              )}
              <input
                ref={entrada}
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                onChange={(e) => escolher(e.target.files?.[0])}
                disabled={ocupado !== null}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={() => void conferir()}
              disabled={!arquivo || ocupado !== null}
              className="rounded-xl bg-marca-600 px-4 py-3 font-bold text-white hover:bg-marca-700 disabled:opacity-40"
            >
              {ocupado === "conferindo" ? "Conferindo..." : previa ? "Conferir de novo" : "Conferir planilha"}
            </button>
            <p className="text-center text-xs text-stone-500">
              Conferir não grava nada: primeiro você vê o que vai mudar e depois confirma.
            </p>
          </section>
        </div>
      )}

      {erro && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {erro}
        </p>
      )}

      {previa && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Numero
              valor={previa.novas}
              rotulo="novas"
              icone="crianca"
              cor="bg-laranja-100 text-laranja-600"
              ativo={aba === "nova"}
              aoClicar={() => setAba("nova")}
            />
            <Numero
              valor={previa.atualizadas}
              rotulo="atualizadas"
              icone="historico"
              cor="bg-amarelo-100 text-amarelo-700"
              ativo={aba === "atualizada"}
              aoClicar={() => setAba("atualizada")}
            />
            <Numero
              valor={previa.sem_alteracao}
              rotulo="sem alteração"
              icone="presenca"
              cor="bg-stone-100 text-stone-500"
              ativo={aba === "sem_alteracao"}
              aoClicar={() => setAba("sem_alteracao")}
            />
            <Numero
              valor={ignoradas.length}
              rotulo="ignoradas"
              icone="alerta"
              cor={ignoradas.length > 0 ? "bg-amarelo-400 text-white" : "bg-stone-100 text-stone-400"}
            />
          </div>

          {(previa.semelhantes ?? 0) > 0 && (
            <p className="flex gap-2 rounded-xl bg-amarelo-50 px-4 py-3 text-sm text-amarelo-700 ring-1 ring-amarelo-200">
              <Icone nome="alerta" className="mt-0.5 h-4 w-4" />
              <span>
                <strong>{previa.semelhantes} linha(s) sem Código V parecem ser de crianças que já existem</strong> (mesmo
                nome e nascimento, ou mesmo nome quando falta a data). Veja na lista de novas. Se forem as mesmas, preencha o Código V na planilha para
                atualizar em vez de cadastrar de novo.
              </span>
            </p>
          )}

          {ignoradas.length > 0 && (
            <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-amarelo-200">
              <p className="border-b border-amarelo-200 bg-amarelo-50 px-4 py-3 text-sm text-amarelo-700">
                <strong>{ignoradas.length} linha(s) vão ficar de fora</strong> porque não dá para cadastrá-las. O
                resto da planilha é importado normalmente.
              </p>
              <table className="min-w-full text-left text-sm">
                <thead className="bg-stone-50 text-xs uppercase text-stone-500">
                  <tr>
                    <th className="px-4 py-2">Linha</th>
                    <th className="px-4 py-2">Motivo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {ignoradas.map((e) => (
                    <tr key={e.linha}>
                      <td className="whitespace-nowrap px-4 py-2 font-mono">{e.linha}</td>
                      <td className="px-4 py-2 text-stone-700">{e.motivo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {previa.linhas.length > 0 && (
            <section className="overflow-hidden rounded-2xl bg-white shadow-sm border border-borda">
              <div className="flex items-center justify-between border-b border-borda px-4 py-3">
                <h2 className="font-extrabold">
                  {ABAS.find((a) => a.acao === aba)?.rotulo} ({linhasAba.length})
                </h2>
                <span className="text-xs text-stone-500">Clique nos cartões acima para trocar a lista</span>
              </div>
              {linhasAba.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-stone-500">Nenhuma linha nesta categoria.</p>
              ) : (
                <ul className="max-h-[28rem] divide-y divide-stone-100 overflow-y-auto">
                  {linhasAba.map((l) => (
                    <li key={l.linha} className="px-4 py-3 text-sm">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-mono text-xs text-stone-400">linha {l.linha}</span>
                        <span className="font-medium text-stone-900">{l.nome}</span>
                        {l.codigo_v ? (
                          <span className="text-xs text-stone-500">Código V {l.codigo_v}</span>
                        ) : (
                          <span className="rounded-full bg-laranja-50 px-2 py-0.5 text-xs font-medium text-laranja-700 ring-1 ring-laranja-200">
                            Código V será gerado
                          </span>
                        )}
                        {l.inativa && (
                          <span className="rounded-full bg-stone-200 px-2 py-0.5 text-xs text-stone-700">
                            desligada
                          </span>
                        )}
                      </div>
                      {l.aviso && (
                        <p className="mt-1.5 flex gap-1.5 rounded-lg bg-amarelo-50 px-2.5 py-1.5 text-xs text-amarelo-700 ring-1 ring-amarelo-200">
                          <Icone nome="alerta" className="mt-px h-3.5 w-3.5" />
                          {l.aviso}
                        </p>
                      )}
                      {Object.keys(l.alteracoes).length > 0 && (
                        <dl className="mt-1 grid gap-x-3 gap-y-0.5 text-xs sm:grid-cols-[auto_1fr]">
                          {Object.entries(l.alteracoes).map(([campo, { antes, depois }]) => (
                            <div key={campo} className="contents">
                              <dt className="text-stone-500">{ROTULOS_CAMPOS[campo] ?? campo}</dt>
                              <dd>
                                <span className="text-stone-500 line-through">{valorLegivel(campo, antes)}</span>
                                {" → "}
                                <span className="font-semibold text-laranja-600">{valorLegivel(campo, depois)}</span>
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {inativas > 0 && (
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
              {inativas} criança(s) desta planilha estão <strong>desligadas</strong>. A importação atualiza os
              dados, mas não as reativa — para isso, use a tela Crianças.
            </p>
          )}

          <div className="sticky bottom-3 flex flex-col gap-2 rounded-2xl border border-borda bg-white/95 px-4 py-3 shadow-md backdrop-blur sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={recomecar}
              disabled={ocupado !== null}
              className="rounded-xl border border-stone-300 px-4 py-2.5 font-medium text-stone-700 hover:bg-stone-100"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void confirmar()}
              disabled={nadaAGravar || ocupado !== null}
              className="rounded-xl bg-marca-600 px-5 py-2.5 font-bold text-white hover:bg-marca-700 disabled:opacity-40"
            >
              {ocupado === "importando"
                ? "Gravando..."
                : nadaAGravar
                    ? "Nada para gravar"
                    : `Confirmar importação (${previa.novas + previa.atualizadas})`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
