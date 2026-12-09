import { useEffect, useRef, useState } from "react";

import { api, TAMANHO_PAGINA_CRIANCAS, textoDoErro } from "./api.ts";
import type { FiltroCriancas } from "./api.ts";
import { codigoTurma, hojeISO, nomeDoDia, nomeDoHorario } from "./calendario.ts";
import { formatarDataBR } from "./criancaForm.ts";
import JuntarDuplicadas from "./JuntarDuplicadas.tsx";
import Crachas from "./Crachas.tsx";
import { SeloCuidado } from "./CuidadosCrianca.tsx";
import FichaCrianca from "./FichaCrianca.tsx";
import DesligarEmLote from "./DesligarEmLote.tsx";
import FormCrianca, { CAMPO_CSS, Iniciais } from "./FormCrianca.tsx";
import Icone from "./Icones.tsx";
import type { NomeIconeExtra } from "./Icones.tsx";
import { Cabecalho } from "./Layout.tsx";
import RegistrosCrianca from "./RegistrosCrianca.tsx";
import type { Crianca, Pagina, Perfil, Turma } from "./tipos.ts";
import { turmasDeHoje } from "./turmaDoMomento.ts";

type Edicao = { crianca: Crianca | null } | null;
type Contagens = { ativas: number; desligadas: number; todas: number };

interface CartaoFiltroProps {
  rotulo: string;
  valor: number | null;
  icone: NomeIconeExtra;
  cor: string;
  ativo: boolean;
  aoClicar: () => void;
}

/** Cartão de resumo que também funciona como filtro. */
function CartaoFiltro({ rotulo, valor, icone, cor, ativo, aoClicar }: CartaoFiltroProps) {
  return (
    <button
      type="button"
      onClick={aoClicar}
      aria-pressed={ativo}
      className={`flex items-center gap-3 rounded-2xl border bg-white p-3 text-left shadow-sm transition sm:p-4 hover:-translate-y-0.5 hover:shadow-md ${
        ativo ? "border-marca-600 ring-2 ring-marca-100" : "border-borda"
      }`}
    >
      <span className={`hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl sm:flex ${cor}`}>
        <Icone nome={icone} className="h-6 w-6" />
      </span>
      <span>
        <span className="block text-2xl font-extrabold leading-none">{valor ?? "–"}</span>
        <span className="text-xs text-stone-500 sm:text-sm">{rotulo}</span>
      </span>
    </button>
  );
}

function Situacao({ ativo }: { ativo: boolean }) {
  return ativo ? (
    <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">Ativa</span>
  ) : (
    <span className="rounded-full bg-stone-200 px-2 py-0.5 text-xs font-medium text-stone-700">Desligada</span>
  );
}

export default function TelaCriancas({ perfil }: { perfil: Perfil }) {
  // Monitor não edita o cadastro (e vê apenas as crianças das suas turmas, sem telefone),
  // mas escreve os registros (ocorridos e evoluções) delas.
  const administrador = perfil === "administrador";
  const [registrosDe, setRegistrosDe] = useState<Crianca | null>(null);
  const [fichaDe, setFichaDe] = useState<Crianca | null>(null);
  const [vendoCrachas, setVendoCrachas] = useState(false);
  const [desligandoEmLote, setDesligandoEmLote] = useState(false);
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [ativo, setAtivo] = useState<FiltroCriancas["ativo"]>("true");
  const [semTurma, setSemTurma] = useState(false);
  const [distrito, setDistrito] = useState("");
  // Monitor: abre na turma do horário de agora; "todas" mostra todas as crianças das suas turmas.
  const [turmasHoje, setTurmasHoje] = useState<Turma[]>([]);
  const [turmaAgora, setTurmaAgora] = useState<number | null>(null);
  const [aba, setAba] = useState<number | "todas" | null>(administrador ? "todas" : null);
  const turma = typeof aba === "number" ? aba : undefined;
  const [distritos, setDistritos] = useState<{ valor: string; nome: string }[]>([]);
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<Pagina<Crianca> | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [edicao, setEdicao] = useState<Edicao>(null);
  const [exportando, setExportando] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [contagens, setContagens] = useState<Contagens | null>(null);
  const pedido = useRef(0);
  const [pendencias, setPendencias] = useState<{ semSala: number; duplicadas: number } | null>(null);
  const [vendoDuplicadas, setVendoDuplicadas] = useState(false);

  useEffect(() => {
    if (administrador) return;
    let cancelado = false;
    Promise.all([api.turmas(), api.diasTurma()])
      .then(([turmas, dias]) => {
        if (cancelado) return;
        const { hoje, escolhida } = turmasDeHoje(turmas, dias, hojeISO(), new Date());
        setTurmasHoje(hoje);
        setTurmaAgora(escolhida?.id ?? null);
        setAba(escolhida?.id ?? "todas");
      })
      .catch(() => {
        if (!cancelado) setAba("todas");
      });
    return () => {
      cancelado = true;
    };
  }, [administrador]);

  useEffect(() => {
    if (!administrador) return;
    api.distritosDasCriancas().then(setDistritos).catch(() => undefined);
  }, [administrador, recarga]);

  // Pendências do cadastro (só administrador): crianças ativas sem sala e possíveis duplicadas.
  useEffect(() => {
    if (!administrador) return;
    let cancelado = false;
    Promise.all([api.contarCriancas({ ativo: "true", semTurma: true }), api.duplicadas()])
      .then(([semSala, grupos]) => {
        if (!cancelado) setPendencias({ semSala, duplicadas: grupos.length });
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, [administrador, recarga]);

  // Números dos cartões (respeitam a busca e o "sem turma").
  useEffect(() => {
    if (aba === null) return;
    let cancelado = false;
    const base = { busca: buscaAplicada, semTurma, distrito, turma };
    Promise.all([
      api.contarCriancas({ ...base, ativo: "true" }),
      api.contarCriancas({ ...base, ativo: "false" }),
    ])
      .then(([ativas, desligadas]) => {
        if (!cancelado) setContagens({ ativas, desligadas, todas: ativas + desligadas });
      })
      .catch(() => {
        if (!cancelado) setContagens(null);
      });
    return () => {
      cancelado = true;
    };
  }, [buscaAplicada, semTurma, distrito, turma, aba, recarga]);

  // Espera a pessoa parar de digitar antes de buscar.
  useEffect(() => {
    const espera = setTimeout(() => {
      setBuscaAplicada(busca);
      setPagina(1);
    }, 350);
    return () => clearTimeout(espera);
  }, [busca]);

  useEffect(() => {
    if (aba === null) return; // monitor: espera saber a turma do horário
    pedido.current += 1;
    const numero = pedido.current;
    setCarregando(true);
    setErro(null);
    api
      .criancas({ busca: buscaAplicada, ativo, semTurma, distrito, turma, pagina })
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
  }, [buscaAplicada, ativo, semTurma, distrito, turma, aba, pagina, recarga]);

  function filtrar(acao: () => void) {
    acao();
    setPagina(1);
  }

  async function exportar() {
    setExportando(true);
    setErro(null);
    try {
      await api.exportarCriancas({ busca: buscaAplicada, ativo, semTurma, distrito });
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setExportando(false);
    }
  }

  function aoSalvar(crianca: Crianca, nova: boolean) {
    setEdicao(null);
    setAviso(
      nova
        ? `${crianca.nome} foi cadastrada com o Código V ${crianca.codigo_v}.`
        : `Dados de ${crianca.nome} atualizados.`,
    );
    setRecarga((n) => n + 1);
  }

  const nomeDistrito = distritos.find((d) => d.valor === distrito)?.nome ?? distrito;
  const descricaoDoFiltro = [semTurma && "sem turma", distrito && nomeDistrito].filter(Boolean).join(" · ");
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
            title="Exporta as crianças do filtro atual (busca, ativas/desligadas, só sem turma e distrito), com uma aba por distrito"
            className="inline-flex items-center gap-2 rounded-xl border border-amarelo-200 bg-amarelo-50 px-4 py-2.5 text-sm font-bold text-amarelo-700 hover:bg-amarelo-100 disabled:opacity-50"
          >
            <Icone nome="download" className="h-4 w-4" />
            {exportando ? "Gerando..." : `Exportar ${descricaoDoFiltro || "planilha"}`}
          </button>
          <button
            type="button"
            onClick={() => setDesligandoEmLote(true)}
            title="Desligar várias crianças de uma vez por uma planilha com a coluna Código V"
            className="inline-flex items-center gap-2 rounded-xl border border-borda bg-white px-4 py-2.5 text-sm font-bold text-stone-700 hover:bg-stone-50"
          >
            ⊘ Desligar em lote
          </button>
          <button
            type="button"
            onClick={() => setVendoCrachas(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-borda bg-white px-4 py-2.5 text-sm font-bold text-stone-700 hover:bg-stone-50"
          >
            ▦ Crachás com QR
          </button>
          <button
            type="button"
            onClick={() => {
              setAviso(null);
              setEdicao({ crianca: null });
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-marca-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-marca-700"
          >
            <span className="text-lg leading-none">+</span> Nova criança
          </button>
        </div>
        )}
      </div>

      {!administrador && aba !== null && (
        <nav aria-label="Turmas" className="flex flex-wrap items-center gap-2">
          {turmasHoje.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={aba === t.id}
              onClick={() => filtrar(() => setAba(t.id))}
              className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                aba === t.id ? "border-marca-600 bg-marca-600 text-white" : "border-borda bg-white text-stone-700 hover:bg-stone-50"
              }`}
            >
              {codigoTurma(t.letra, t.horario)} · {nomeDoHorario(t.horario)} · {t.sala_nome}
              {t.id === turmaAgora && (
                <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${aba === t.id ? "bg-white/20" : "bg-marca-50 text-marca-700"}`}>agora</span>
              )}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={aba === "todas"}
            onClick={() => filtrar(() => setAba("todas"))}
            className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
              aba === "todas" ? "border-marca-600 bg-marca-600 text-white" : "border-borda bg-white text-stone-700 hover:bg-stone-50"
            }`}
          >
            Todas as minhas crianças
          </button>
          {turmasHoje.length === 0 && (
            <span className="text-sm text-stone-500">Hoje ({nomeDoDia(hojeISO())}) você não tem turma.</span>
          )}
        </nav>
      )}

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <CartaoFiltro
          rotulo="Crianças ativas"
          valor={contagens?.ativas ?? null}
          icone="crianca"
          cor="bg-marca-50 text-marca-600"
          ativo={ativo === "true"}
          aoClicar={() => filtrar(() => setAtivo("true"))}
        />
        <CartaoFiltro
          rotulo="Desligadas"
          valor={contagens?.desligadas ?? null}
          icone="historico"
          cor="bg-amarelo-100 text-amarelo-700"
          ativo={ativo === "false"}
          aoClicar={() => filtrar(() => setAtivo("false"))}
        />
        <CartaoFiltro
          rotulo="Todas"
          valor={contagens?.todas ?? null}
          icone="painel"
          cor="bg-laranja-100 text-laranja-600"
          ativo={ativo === ""}
          aoClicar={() => filtrar(() => setAtivo(""))}
        />
      </div>

      {pendencias && (pendencias.semSala > 0 || pendencias.duplicadas > 0) && (
        <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-amarelo-200 bg-amarelo-50 px-4 py-3 text-sm">
          <span className="flex items-center gap-1.5 font-bold text-stone-800">
            <Icone nome="alerta" className="h-4 w-4 text-amarelo-700" /> Pendências do cadastro:
          </span>
          {pendencias.duplicadas > 0 && (
            <button
              type="button"
              onClick={() => setVendoDuplicadas(true)}
              className="rounded-full border border-amarelo-200 bg-white px-3 py-1 font-semibold text-stone-800 hover:bg-amarelo-100"
            >
              {pendencias.duplicadas} possíveis duplicadas →
            </button>
          )}
          {pendencias.semSala > 0 && (
            <button
              type="button"
              onClick={() => filtrar(() => {
                setSemTurma(true);
                setAtivo("true");
              })}
              className="rounded-full border border-amarelo-200 bg-white px-3 py-1 font-semibold text-stone-800 hover:bg-amarelo-100"
            >
              {pendencias.semSala} ativas sem sala →
            </button>
          )}
        </section>
      )}

      <section className="flex flex-col gap-3 rounded-2xl border border-borda bg-white p-4 shadow-sm sm:flex-row sm:items-center">
        <label className="relative block min-w-0 flex-1">
          <span className="sr-only">Buscar criança</span>
          <span className="pointer-events-none absolute left-3.5 top-1/2 mt-0.5 -translate-y-1/2 text-stone-400">
            <Icone nome="crianca" />
          </span>
          <input
            type="search"
            className={`${CAMPO_CSS} pl-11`}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome, Código V, Código RM ou responsável..."
          />
        </label>
        {administrador && (
          <button
            type="button"
            aria-pressed={semTurma}
            onClick={() => filtrar(() => setSemTurma(!semTurma))}
            className={`mt-1 shrink-0 rounded-full border px-4 py-2.5 text-sm font-semibold transition ${
              semTurma
                ? "border-laranja bg-laranja text-white"
                : "border-borda bg-white text-stone-600 hover:border-laranja-200 hover:bg-laranja-50"
            }`}
          >
            {semTurma ? "✓ " : ""}Só sem turma
          </button>
        )}
        {administrador && distritos.length > 0 && (
          <label className="mt-1 shrink-0">
            <span className="sr-only">Distrito</span>
            <select
              value={distrito}
              onChange={(e) => {
                const valor = e.target.value;
                filtrar(() => setDistrito(valor));
              }}
              className={`rounded-full border px-4 py-2.5 text-sm font-semibold ${
                distrito ? "border-marca-700 bg-marca-50 text-marca-700" : "border-borda bg-white text-stone-600"
              }`}
            >
              <option value="">Todos os distritos</option>
              {distritos.map((d) => (
                <option key={d.valor} value={d.valor}>{d.nome}</option>
              ))}
            </select>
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
              <li key={c.id} className="flex items-stretch">
                <button
                  type="button"
                  onClick={() => {
                    setAviso(null);
                    setFichaDe(c);
                  }}
                  title="Ver a ficha da criança"
                  className="group grid min-w-0 flex-1 grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3 text-left hover:bg-amarelo-50/70 focus:bg-amarelo-50 focus:outline-none sm:grid-cols-[auto_2fr_2fr_1fr_auto]"
                >
                  <Iniciais nome={c.nome} foto={c.foto} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-stone-900">{c.nome}</span>
                    {(c.so_hoje || c.observacoes_importantes) && (
                      <span className="my-0.5 flex min-w-0 flex-wrap gap-1">
                        {c.so_hoje && (
                          <span title="Realocada para a sua sala só hoje" className="rounded-full bg-amarelo-100 px-2 py-0.5 text-xs font-bold text-amarelo-700">
                            ⇄ só hoje
                          </span>
                        )}
                        <SeloCuidado texto={c.observacoes_importantes} />
                      </span>
                    )}
                    <span className="block text-xs text-stone-500">
                      Código V {c.codigo_v}
                      {c.idade !== null && c.data_nascimento
                        ? ` · ${c.idade} anos (${formatarDataBR(c.data_nascimento)})`
                        : " · sem data de nascimento"}
                    </span>
                  </span>
                  <span className="hidden min-w-0 text-sm sm:block">
                    <span className="block truncate text-stone-700">{c.responsavel ?? "—"}</span>
                    {c.telefone && <span className="block text-xs text-stone-500">{c.telefone}</span>}
                  </span>
                  <span className="hidden truncate text-sm text-stone-600 sm:block">{c.distrito ?? "—"}</span>
                  <span className="flex items-center gap-3">
                    <Situacao ativo={c.ativo} />
                    <span className="hidden items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-marca-600 group-hover:bg-marca-50 sm:inline-flex">
                      Ficha ›
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setRegistrosDe(c)}
                  aria-label={`Registros de ${c.nome}`}
                  title="Ocorridos e evoluções"
                  className="flex shrink-0 items-center gap-1.5 border-l border-stone-100 px-3 text-sm font-semibold text-laranja-700 hover:bg-laranja-50 sm:px-4"
                >
                  <Icone nome="diario" className="h-4 w-4" />
                  <span className="hidden sm:inline">Registros</span>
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
      {vendoCrachas && <Crachas aoFechar={() => setVendoCrachas(false)} />}
      {desligandoEmLote && (
        <DesligarEmLote
          aoFechar={() => setDesligandoEmLote(false)}
          aoAplicar={(mensagem) => {
            setDesligandoEmLote(false);
            setAviso(mensagem);
            setRecarga((n) => n + 1);
          }}
        />
      )}
      {fichaDe && (
        <FichaCrianca
          crianca={fichaDe}
          administrador={administrador}
          aoFechar={() => setFichaDe(null)}
          aoEditar={() => {
            setFichaDe(null);
            setEdicao({ crianca: fichaDe });
          }}
          aoVerRegistros={() => {
            setFichaDe(null);
            setRegistrosDe(fichaDe);
          }}
        />
      )}
      {registrosDe && <RegistrosCrianca crianca={registrosDe} aoFechar={() => setRegistrosDe(null)} />}
      {vendoDuplicadas && (
        <JuntarDuplicadas aoFechar={() => setVendoDuplicadas(false)} aoMudar={() => setRecarga((n) => n + 1)} />
      )}
    </div>
  );
}
