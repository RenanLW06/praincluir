import { useEffect, useRef, useState } from "react";

import { api, TAMANHO_PAGINA_CRIANCAS, textoDoErro } from "./api.ts";
import type { FiltroCriancas } from "./api.ts";
import { formatarDataBR } from "./criancaForm.ts";
import FormCrianca, { CAMPO_CSS, Iniciais } from "./FormCrianca.tsx";
import { Cabecalho } from "./Layout.tsx";
import type { Crianca, Pagina, Perfil } from "./tipos.ts";

type Edicao = { crianca: Crianca | null } | null;

function Situacao({ ativo }: { ativo: boolean }) {
  return ativo ? (
    <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">Ativa</span>
  ) : (
    <span className="rounded-full bg-stone-200 px-2 py-0.5 text-xs font-medium text-stone-700">Desligada</span>
  );
}

export default function TelaCriancas({ perfil }: { perfil: Perfil }) {
  // Monitor só consulta (e vê apenas as crianças das suas turmas, sem telefone).
  const administrador = perfil === "administrador";
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [ativo, setAtivo] = useState<FiltroCriancas["ativo"]>("true");
  const [semTurma, setSemTurma] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<Pagina<Crianca> | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [edicao, setEdicao] = useState<Edicao>(null);
  const [exportando, setExportando] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const pedido = useRef(0);

  // Espera a pessoa parar de digitar antes de buscar.
  useEffect(() => {
    const espera = setTimeout(() => {
      setBuscaAplicada(busca);
      setPagina(1);
    }, 350);
    return () => clearTimeout(espera);
  }, [busca]);

  useEffect(() => {
    pedido.current += 1;
    const numero = pedido.current;
    setCarregando(true);
    setErro(null);
    api
      .criancas({ busca: buscaAplicada, ativo, semTurma, pagina })
      .then((resposta) => {
        if (numero === pedido.current) setDados(resposta);
      })
      .catch((e: unknown) => {
        if (numero !== pedido.current) return;
        // Página que deixou de existir (ex.: depois de desligar alguém): volta para a primeira.
        if (pagina > 1) setPagina(1);
        else setErro(textoDoErro(e));
      })
      .finally(() => {
        if (numero === pedido.current) setCarregando(false);
      });
  }, [buscaAplicada, ativo, semTurma, pagina, recarga]);

  function filtrar(acao: () => void) {
    acao();
    setPagina(1);
  }

  async function exportar() {
    setExportando(true);
    setErro(null);
    try {
      await api.exportarCriancas(ativo === "true");
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setExportando(false);
    }
  }

  function aoSalvar(crianca: Crianca, nova: boolean) {
    setEdicao(null);
    setAviso(nova ? `${crianca.nome} foi cadastrada.` : `Dados de ${crianca.nome} atualizados.`);
    setRecarga((n) => n + 1);
  }

  const total = dados?.count ?? 0;
  const inicio = total === 0 ? 0 : (pagina - 1) * TAMANHO_PAGINA_CRIANCAS + 1;
  const fim = Math.min(pagina * TAMANHO_PAGINA_CRIANCAS, total);
  const lista = dados?.results ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Cabecalho
          eyebrow="Cadastros"
          titulo="Crianças"
          subtitulo={
            administrador
              ? "Consulte, cadastre e edite os dados das crianças atendidas."
              : "Crianças das suas turmas."
          }
        />
        {administrador && (
        <div className="mb-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void exportar()}
            disabled={exportando}
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            {exportando ? "Gerando..." : "Exportar planilha"}
          </button>
          <button
            type="button"
            onClick={() => {
              setAviso(null);
              setEdicao({ crianca: null });
            }}
            className="rounded-xl bg-marca-600 px-3 py-2 text-sm font-semibold text-white hover:bg-marca-700"
          >
            + Nova criança
          </button>
        </div>
        )}
      </div>

      <section className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm border border-borda sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <label className="block text-sm font-medium text-stone-700">
          Buscar
          <input
            type="search"
            className={CAMPO_CSS}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome, Código V, Código RM ou responsável"
          />
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Situação
          <select
            className={CAMPO_CSS}
            value={ativo}
            onChange={(e) => filtrar(() => setAtivo(e.target.value as FiltroCriancas["ativo"]))}
          >
            <option value="true">Ativas</option>
            <option value="false">Desligadas</option>
            <option value="">Todas</option>
          </select>
        </label>
        {administrador && (
        <label className="flex items-center gap-2 pb-2.5 text-sm font-medium text-stone-700">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={semTurma}
            onChange={(e) => filtrar(() => setSemTurma(e.target.checked))}
          />
          Só sem turma
        </label>
        )}
      </section>

      {erro && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {erro}
        </p>
      )}
      {aviso && (
        <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-green-800 ring-1 ring-green-200">
          {aviso}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl bg-white shadow-sm border border-borda">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3 text-sm text-stone-600">
          <span>
            {carregando && !dados
              ? "Carregando..."
              : total === 0
                ? "Nenhuma criança encontrada."
                : `${inicio}–${fim} de ${total}`}
          </span>
          {carregando && dados && <span className="text-xs text-stone-400">Atualizando...</span>}
        </div>

        {lista.length > 0 && (
          <ul className="divide-y divide-stone-100">
            {lista.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={!administrador}
                  onClick={() => {
                    setAviso(null);
                    setEdicao({ crianca: c });
                  }}
                  className="grid disabled:cursor-default disabled:hover:bg-transparent w-full grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3 text-left hover:bg-stone-50 focus:bg-marca-50 focus:outline-none sm:grid-cols-[auto_2fr_2fr_1fr_auto]"
                >
                  <Iniciais nome={c.nome} foto={c.foto} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-stone-900">{c.nome}</span>
                    <span className="block text-xs text-stone-500">
                      Código V {c.codigo_v} · {c.idade} anos ({formatarDataBR(c.data_nascimento)})
                    </span>
                  </span>
                  <span className="hidden min-w-0 text-sm sm:block">
                    <span className="block truncate text-stone-700">{c.responsavel}</span>
                    {c.telefone && <span className="block text-xs text-stone-500">{c.telefone}</span>}
                  </span>
                  <span className="hidden truncate text-sm text-stone-600 sm:block">{c.distrito ?? "—"}</span>
                  <span className="flex items-center gap-3">
                    <Situacao ativo={c.ativo} />
                    {administrador && <span className="hidden text-sm font-medium text-marca-700 sm:inline">Editar</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {total > TAMANHO_PAGINA_CRIANCAS && (
          <div className="flex items-center justify-between gap-2 border-t border-stone-200 px-4 py-3">
            <button
              type="button"
              disabled={!dados?.previous || carregando}
              onClick={() => setPagina((p) => p - 1)}
              className="rounded-xl border border-stone-300 px-3 py-1.5 text-sm font-medium hover:bg-stone-100 disabled:opacity-50"
            >
              ‹ Anterior
            </button>
            <span className="text-sm text-stone-600">
              Página {pagina} de {Math.ceil(total / TAMANHO_PAGINA_CRIANCAS)}
            </span>
            <button
              type="button"
              disabled={!dados?.next || carregando}
              onClick={() => setPagina((p) => p + 1)}
              className="rounded-xl border border-stone-300 px-3 py-1.5 text-sm font-medium hover:bg-stone-100 disabled:opacity-50"
            >
              Próxima ›
            </button>
          </div>
        )}
      </section>

      {edicao && (
        <FormCrianca crianca={edicao.crianca} aoFechar={() => setEdicao(null)} aoSalvar={aoSalvar} />
      )}
    </div>
  );
}
