import { useRef, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { ROTULOS_CAMPOS, valorLegivel } from "./criancaForm.ts";
import { Cabecalho } from "./Layout.tsx";
import type { AcaoImportacao, ResultadoImportacao } from "./tipos.ts";

const TAMANHO_MAXIMO = 5 * 1024 * 1024;

const COLUNAS: { nome: string; descricao: string; obrigatoria: boolean }[] = [
  { nome: "nome", descricao: "Nome completo da criança", obrigatoria: true },
  { nome: "data_nascimento", descricao: "dd/mm/aaaa ou data do Excel", obrigatoria: true },
  { nome: "codigo_v", descricao: "Chave: identifica a criança", obrigatoria: true },
  { nome: "responsavel", descricao: "Nome do responsável", obrigatoria: true },
  { nome: "telefone", descricao: "Telefone para contato", obrigatoria: true },
  { nome: "codigo_rm", descricao: "Opcional", obrigatoria: false },
  { nome: "distrito", descricao: "Opcional", obrigatoria: false },
];

const ABAS: { acao: AcaoImportacao; rotulo: string }[] = [
  { acao: "nova", rotulo: "Novas" },
  { acao: "atualizada", rotulo: "Atualizadas" },
  { acao: "sem_alteracao", rotulo: "Sem alteração" },
];

function Numero({ valor, rotulo, cor }: { valor: number; rotulo: string; cor: string }) {
  return (
    <div className="rounded-xl bg-white px-4 py-3 shadow-sm border border-borda">
      <p className={`text-2xl font-bold ${cor}`}>{valor}</p>
      <p className="text-sm text-stone-600">{rotulo}</p>
    </div>
  );
}

export default function TelaImportacao() {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<ResultadoImportacao | null>(null);
  const [concluido, setConcluido] = useState<ResultadoImportacao | null>(null);
  const [aba, setAba] = useState<AcaoImportacao>("nova");
  const [ocupado, setOcupado] = useState<"conferindo" | "importando" | "baixando" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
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
    if (!window.confirm(`Gravar ${total} criança(s) no cadastro? Esta ação não pode ser desfeita pela importação.`)) {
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
  const temErros = (previa?.erros.length ?? 0) > 0;
  const nadaAGravar = previa !== null && previa.novas + previa.atualizadas === 0;

  return (
    <div className="space-y-4">
      <Cabecalho
        eyebrow="Cadastros"
        titulo="Importação"
        subtitulo="Envie a planilha de crianças (Excel .xlsx ou .csv), confira o que vai mudar e confirme."
      />

      {concluido ? (
        <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm border border-borda">
          <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-green-800 ring-1 ring-green-200">
            <strong>Importação concluída.</strong> {concluido.novas} criança(s) cadastrada(s) e{" "}
            {concluido.atualizadas} atualizada(s). {concluido.sem_alteracao} linha(s) já estavam iguais.
          </p>
          <button
            type="button"
            onClick={recomecar}
            className="rounded-xl bg-marca-600 px-4 py-2 font-semibold text-white hover:bg-marca-700"
          >
            Importar outra planilha
          </button>
        </section>
      ) : (
        <section className="space-y-4 rounded-2xl bg-white p-5 shadow-sm border border-borda">
          <div className="space-y-2 text-sm text-stone-700">
            <p>
              A planilha precisa ter uma linha de cabeçalho com as colunas abaixo (acentos e variações como
              “Código V” ou “Nome do responsável” são aceitos). O <strong>Código V</strong> identifica a criança:
              se já existir, os dados são <strong>atualizados</strong>; se não, ela é <strong>cadastrada</strong>.
              Células vazias não apagam o que já está no cadastro. Em <strong>.csv</strong>, o separador pode ser
              ponto e vírgula (padrão do Excel em português) ou vírgula.
            </p>
            <div className="overflow-x-auto">
              <table className="text-left text-xs">
                <tbody className="divide-y divide-stone-100">
                  {COLUNAS.map((c) => (
                    <tr key={c.nome}>
                      <td className="py-1 pr-4 font-mono text-stone-900">
                        {c.nome}
                        {c.obrigatoria && <span className="text-red-600"> *</span>}
                      </td>
                      <td className="py-1 text-stone-600">{c.descricao}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              onClick={() => void baixarModelo()}
              disabled={ocupado !== null}
              className="text-sm font-medium text-marca-700 underline hover:text-marca-700 disabled:opacity-50"
            >
              {ocupado === "baixando" ? "Baixando..." : "Baixar planilha-modelo"}
            </button>
          </div>

          <div className="flex flex-col gap-3 border-t border-stone-200 pt-4 sm:flex-row sm:items-center">
            <input
              ref={entrada}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              onChange={(e) => escolher(e.target.files?.[0])}
              disabled={ocupado !== null}
              className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-xl file:border file:border-stone-300 file:bg-white file:px-3 file:py-2 file:font-medium file:text-stone-700 hover:file:bg-stone-100"
            />
            <button
              type="button"
              onClick={() => void conferir()}
              disabled={!arquivo || ocupado !== null}
              className="rounded-xl bg-marca-600 px-4 py-2 font-semibold text-white hover:bg-marca-700 disabled:opacity-50"
            >
              {ocupado === "conferindo" ? "Conferindo..." : previa ? "Conferir de novo" : "Conferir planilha"}
            </button>
          </div>
          <p className="text-xs text-stone-500">
            Conferir não grava nada: primeiro você vê o que vai mudar e depois confirma.
          </p>
        </section>
      )}

      {erro && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {erro}
        </p>
      )}

      {previa && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Numero valor={previa.novas} rotulo="novas" cor="text-marca-700" />
            <Numero valor={previa.atualizadas} rotulo="atualizadas" cor="text-amber-600" />
            <Numero valor={previa.sem_alteracao} rotulo="sem alteração" cor="text-stone-600" />
            <Numero valor={previa.erros.length} rotulo="com erro" cor={temErros ? "text-red-700" : "text-stone-400"} />
          </div>

          {temErros && (
            <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-red-200">
              <p className="border-b border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800">
                <strong>Nada será gravado enquanto houver erros.</strong> Corrija as linhas abaixo na planilha,
                salve e confira de novo.
              </p>
              <table className="min-w-full text-left text-sm">
                <thead className="bg-stone-50 text-xs uppercase text-stone-500">
                  <tr>
                    <th className="px-4 py-2">Linha</th>
                    <th className="px-4 py-2">Problema</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {previa.erros.map((e) => (
                    <tr key={e.linha}>
                      <td className="px-4 py-2 font-mono">{e.linha}</td>
                      <td className="px-4 py-2 text-red-700">{e.erro}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {previa.linhas.length > 0 && (
            <section className="overflow-hidden rounded-2xl bg-white shadow-sm border border-borda">
              <div className="flex gap-1 overflow-x-auto border-b border-stone-200 px-2 pt-2" role="tablist">
                {ABAS.map((a) => {
                  const qtd = previa.linhas.filter((l) => l.acao === a.acao).length;
                  return (
                    <button
                      key={a.acao}
                      type="button"
                      role="tab"
                      aria-selected={aba === a.acao}
                      onClick={() => setAba(a.acao)}
                      className={`whitespace-nowrap rounded-t-lg px-3 py-2 text-sm font-medium ${
                        aba === a.acao ? "bg-marca-50 text-marca-700" : "text-stone-600 hover:bg-stone-50"
                      }`}
                    >
                      {a.rotulo} ({qtd})
                    </button>
                  );
                })}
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
                        <span className="text-xs text-stone-500">Código V {l.codigo_v}</span>
                        {l.inativa && (
                          <span className="rounded-full bg-stone-200 px-2 py-0.5 text-xs text-stone-700">
                            desligada
                          </span>
                        )}
                      </div>
                      {Object.keys(l.alteracoes).length > 0 && (
                        <dl className="mt-1 grid gap-x-3 gap-y-0.5 text-xs sm:grid-cols-[auto_1fr]">
                          {Object.entries(l.alteracoes).map(([campo, { antes, depois }]) => (
                            <div key={campo} className="contents">
                              <dt className="text-stone-500">{ROTULOS_CAMPOS[campo] ?? campo}</dt>
                              <dd>
                                <span className="text-stone-500 line-through">{valorLegivel(campo, antes)}</span>
                                {" → "}
                                <span className="font-medium text-amber-700">{valorLegivel(campo, depois)}</span>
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
              disabled={temErros || nadaAGravar || ocupado !== null}
              className="rounded-xl bg-green-600 px-4 py-2.5 font-semibold text-white hover:bg-green-700 disabled:opacity-50"
            >
              {ocupado === "importando"
                ? "Gravando..."
                : temErros
                  ? "Corrija os erros para importar"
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
