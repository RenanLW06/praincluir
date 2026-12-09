import { useCallback, useEffect, useMemo, useState } from "react";

import { codigoTurma } from "./calendario.ts";
import { api, textoDoErro } from "./api.ts";
import DiarioSala from "./DiarioSala.tsx";
import Icone from "./Icones.tsx";
import { Cabecalho } from "./Layout.tsx";
import { Aviso } from "./ui.tsx";
import {
  chaveCelula, COLUNAS_GRADE, FILTROS_SITUACAO, filtrarSalas, gradeDaSala, linhasDaGrade, nivelOcupacao, porcentagem,
  resumoDaSala, rotuloFaixaIdade,
} from "./salas.ts";
import type { FiltroSituacao } from "./salas.ts";
import type { DiaTurma, Sala, Turma, UsuarioResumo } from "./tipos.ts";

import FormSala from "./SalasFormSala.tsx";
import PainelTurma from "./SalasPainelTurma.tsx";
import RealocarDia from "./RealocarDia.tsx";
import { CAMPO_FILTRO, COR_OCUPACAO, Legenda } from "./SalasUi.tsx";
import VisaoGeral from "./SalasVisaoGeral.tsx";

const CAPACIDADE_PADRAO = 6;

// ---------------------------------------------------------------- tela
type Visao = "geral" | "sala";
const CHAVE_VISAO = "salas.visao";

function visaoSalva(): Visao {
  try {
    return localStorage.getItem(CHAVE_VISAO) === "sala" ? "sala" : "geral";
  } catch {
    return "geral";
  }
}


export default function TelaSalas() {
  const [ano, setAno] = useState(new Date().getFullYear());
  const [salas, setSalas] = useState<Sala[] | null>(null);
  const [turmas, setTurmas] = useState<Turma[]>([]);
  const [dias, setDias] = useState<DiaTurma[]>([]);
  const [monitores, setMonitores] = useState<UsuarioResumo[]>([]);
  const [mostrarInativas, setMostrarInativas] = useState(false);
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState<FiltroSituacao>("todas");
  const [visao, setVisao] = useState<Visao>(visaoSalva);
  const [abaSala, setAbaSala] = useState<"grade" | "diario">("grade");
  const [salaId, setSalaId] = useState<number | null>(null);
  const [editandoSala, setEditandoSala] = useState<{ sala: Sala | null } | null>(null);
  const [turmaAberta, setTurmaAberta] = useState<number | null>(null);
  const [realocando, setRealocando] = useState<{ origem?: Turma } | null>(null);
  const [criando, setCriando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregarTurmas = useCallback(async () => {
    try {
      setTurmas(await api.turmasDoAno(ano));
    } catch (e) {
      setErro(textoDoErro(e));
    }
  }, [ano]);

  useEffect(() => {
    Promise.all([api.salas(), api.diasTurma(), api.monitores()])
      .then(([listaSalas, listaDias, listaMonitores]) => {
        setSalas(listaSalas);
        setDias(listaDias);
        setMonitores(listaMonitores);
      })
      .catch((e: unknown) => setErro(textoDoErro(e)));
  }, []);

  useEffect(() => {
    void carregarTurmas();
  }, [carregarTurmas]);

  function mudarVisao(nova: Visao) {
    setVisao(nova);
    try {
      localStorage.setItem(CHAVE_VISAO, nova);
    } catch {
      // sem localStorage: só não lembra a escolha
    }
  }

  const visiveis = useMemo(
    () => filtrarSalas(salas ?? [], turmas, { busca, situacao, inativas: mostrarInativas }),
    [salas, turmas, busca, situacao, mostrarInativas],
  );
  // Mantém uma sala escolhida entre as que aparecem.
  useEffect(() => {
    if (visiveis.length === 0) setSalaId(null);
    else if (salaId === null || !visiveis.some((s) => s.id === salaId)) setSalaId(visiveis[0].id);
  }, [visiveis, salaId]);

  const sala = visiveis.find((s) => s.id === salaId) ?? null;
  const posicao = sala ? visiveis.indexOf(sala) : -1;
  const grade = useMemo(() => (sala ? gradeDaSala(turmas, sala.id) : new Map<string, Turma>()), [turmas, sala]);
  const linhas = useMemo(() => linhasDaGrade(dias), [dias]);
  const turma = turmas.find((t) => t.id === turmaAberta) ?? null;
  const diaDaTurma = turma ? (linhas.find((l) => l.letra === turma.letra)?.dia ?? turma.letra) : "";
  const filtrando = busca.trim() !== "" || situacao !== "todas";

  async function criarTurma(alvo: Sala, letra: string, horario: "D1" | "D2") {
    setCriando(`${alvo.id}-${chaveCelula(letra, horario)}`);
    setErro(null);
    try {
      const nova = await api.criarTurma({ sala: alvo.id, letra, horario, ano, capacidade: CAPACIDADE_PADRAO });
      await carregarTurmas();
      setTurmaAberta(nova.id); // já abre para matricular
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setCriando(null);
    }
  }

  function abrirSala(id: number) {
    setSalaId(id);
    mudarVisao("sala");
  }

  function aoSalvarSala(salva: Sala) {
    setSalas((atual) => {
      const lista = atual ?? [];
      const existe = lista.some((s) => s.id === salva.id);
      const nova = existe ? lista.map((s) => (s.id === salva.id ? salva : s)) : [...lista, salva];
      return nova.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    });
    setAviso(editandoSala?.sala ? `Sala ${salva.nome} atualizada.` : `Sala ${salva.nome} criada. Agora monte as turmas na grade.`);
    setEditandoSala(null);
    setBusca("");
    setSituacao("todas");
    abrirSala(salva.id);
  }

  const abaCss = (ativa: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-semibold transition ${ativa ? "bg-white text-marca-700 shadow-sm" : "text-stone-600 hover:text-stone-900"}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Cabecalho eyebrow="Organização" titulo="Salas e turmas" subtitulo="Monte a grade semanal de cada sala e matricule as crianças." />
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-xl border border-borda bg-white shadow-sm" aria-label="Ano">
            <button type="button" onClick={() => setAno(ano - 1)} aria-label="Ano anterior" className="px-3 py-2 text-lg hover:bg-stone-100">‹</button>
            <span className="min-w-14 text-center font-bold">{ano}</span>
            <button type="button" onClick={() => setAno(ano + 1)} aria-label="Próximo ano" className="px-3 py-2 text-lg hover:bg-stone-100">›</button>
          </div>
          <button
            type="button"
            onClick={() => setRealocando({})}
            title="O monitor faltou? Leve as crianças para outra turma só por um dia."
            className="inline-flex items-center gap-2 rounded-xl border border-borda bg-white px-4 py-2.5 text-sm font-bold text-stone-700 shadow-sm hover:bg-stone-100"
          >
            ⇄ Realocar por um dia
          </button>
          <button
            type="button"
            onClick={() => {
              setAviso(null);
              setEditandoSala({ sala: null });
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-marca-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-marca-700"
          >
            <span className="text-lg leading-none">+</span> Nova sala
          </button>
        </div>
      </div>

      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      {aviso && <Aviso tipo="ok" aoFechar={() => setAviso(null)}>{aviso}</Aviso>}

      {salas === null ? (
        <p className="text-stone-500">Carregando salas...</p>
      ) : salas.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amarelo-100 text-amarelo-700">
            <Icone nome="salas" className="h-7 w-7" />
          </span>
          <p className="text-lg font-extrabold">Nenhuma sala cadastrada</p>
          <p className="text-stone-500">Crie a primeira sala para montar as turmas.</p>
          <button type="button" onClick={() => setEditandoSala({ sala: null })} className="rounded-xl bg-marca-600 px-4 py-2.5 font-bold text-white hover:bg-marca-700">
            + Nova sala
          </button>
        </section>
      ) : (
        <>
          {/* Barra de busca, filtros e visão */}
          <div className="flex flex-col gap-3 rounded-2xl border border-borda bg-white p-3 shadow-sm lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <input
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar sala ou monitor..."
                aria-label="Buscar sala ou monitor"
                className={`${CAMPO_FILTRO} w-full`}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
              <select
                value={situacao}
                onChange={(e) => setSituacao(e.target.value as FiltroSituacao)}
                aria-label="Filtrar salas"
                className={`${CAMPO_FILTRO} flex-1 sm:flex-none`}
              >
                {FILTROS_SITUACAO.map((f) => (
                  <option key={f.valor} value={f.valor}>{f.rotulo}</option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-sm text-stone-600">
                <input type="checkbox" checked={mostrarInativas} onChange={(e) => setMostrarInativas(e.target.checked)} />
                Inativas
              </label>
              <div role="tablist" aria-label="Visão" className="flex rounded-xl bg-stone-100 p-1">
                <button type="button" role="tab" aria-selected={visao === "geral"} onClick={() => mudarVisao("geral")} className={abaCss(visao === "geral")}>
                  Visão geral
                </button>
                <button type="button" role="tab" aria-selected={visao === "sala"} onClick={() => mudarVisao("sala")} className={abaCss(visao === "sala")}>
                  Por sala
                </button>
              </div>
            </div>
          </div>

          <p className="-mt-1 px-1 text-sm text-stone-500">
            {visiveis.length === salas.length ? `${salas.length} salas` : `${visiveis.length} de ${salas.length} salas`}
            {filtrando && (
              <button
                type="button"
                onClick={() => {
                  setBusca("");
                  setSituacao("todas");
                }}
                className="ml-2 font-semibold text-marca-600 hover:underline"
              >
                Limpar filtros
              </button>
            )}
          </p>

          {visiveis.length === 0 ? (
            <section className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-stone-500">
              Nenhuma sala encontrada com esses filtros.
            </section>
          ) : visao === "geral" ? (
            <>
              <VisaoGeral
                salas={visiveis}
                turmas={turmas}
                linhas={linhas}
                criando={criando}
                aoAbrirTurma={setTurmaAberta}
                aoAbrirSala={abrirSala}
                aoCriar={(s, letra, horario) => void criarTurma(s, letra, horario)}
              />
              <Legenda dica="Clique num número para ver e matricular; no nome da sala para abrir a grade; em “+” para criar uma turma." />
            </>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
              {/* Celular: escolhe a sala numa lista suspensa. */}
              <select
                value={salaId ?? ""}
                onChange={(e) => setSalaId(Number(e.target.value))}
                aria-label="Escolher sala"
                className={`${CAMPO_FILTRO} w-full lg:hidden`}
              >
                {visiveis.map((s) => {
                  const r = resumoDaSala(turmas, s.id);
                  return (
                    <option key={s.id} value={s.id}>
                      {s.nome} · {r.ocupadas}/{r.capacidade}
                    </option>
                  );
                })}
              </select>

              {/* Computador: lista compacta que rola sozinha, ao lado da grade. */}
              <aside className="hidden lg:block">
                <ul className="sticky top-4 max-h-[calc(100vh-14rem)] space-y-1 overflow-y-auto rounded-2xl border border-borda bg-white p-1.5 shadow-sm">
                  {visiveis.map((s) => {
                    const r = resumoDaSala(turmas, s.id);
                    const ativo = s.id === salaId;
                    const nivel = r.turmas === 0 ? "vazia" : nivelOcupacao(r.ocupadas, r.capacidade);
                    return (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => setSalaId(s.id)}
                          aria-pressed={ativo}
                          className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                            ativo ? "bg-marca-50 ring-1 ring-marca-200" : "hover:bg-stone-50"
                          }`}
                        >
                          <span className={`h-2 w-2 shrink-0 rounded-full ${COR_OCUPACAO[nivel].barra}`} />
                          <span className="min-w-0 flex-1">
                            <span className={`block truncate text-sm font-semibold ${ativo ? "text-marca-700" : "text-stone-800"}`}>
                              {s.nome}
                              {!s.ativa && <span className="ml-1 text-xs font-normal text-stone-400">(inativa)</span>}
                            </span>
                            <span className="block truncate text-xs text-stone-500">{s.profissional_nome ?? "Sem monitor"}</span>
                          </span>
                          <span className="shrink-0 text-xs font-semibold text-stone-500">
                            {r.ocupadas}/{r.capacidade}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </aside>

              {sala && (
                <section className="min-w-0 rounded-2xl border border-borda bg-white p-4 shadow-sm sm:p-5">
                  <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-2xl font-extrabold">{sala.nome}</h2>
                      <p className="text-sm text-stone-500">
                        {sala.profissional_nome ? `Monitor: ${sala.profissional_nome}` : "Sem monitor: nenhum monitor vê as crianças destas turmas ainda."}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center rounded-xl border border-borda">
                        <button
                          type="button"
                          disabled={posicao <= 0}
                          onClick={() => setSalaId(visiveis[posicao - 1].id)}
                          aria-label="Sala anterior"
                          className="px-3 py-2 text-lg leading-none hover:bg-stone-100 disabled:opacity-30"
                        >
                          ‹
                        </button>
                        <span className="px-1 text-xs text-stone-500">{posicao + 1}/{visiveis.length}</span>
                        <button
                          type="button"
                          disabled={posicao >= visiveis.length - 1}
                          onClick={() => setSalaId(visiveis[posicao + 1].id)}
                          aria-label="Próxima sala"
                          className="px-3 py-2 text-lg leading-none hover:bg-stone-100 disabled:opacity-30"
                        >
                          ›
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAviso(null);
                          setEditandoSala({ sala });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-borda px-3 py-2 text-sm font-semibold text-marca-600 hover:bg-marca-50"
                      >
                        <Icone nome="lapis" className="h-4 w-4" /> Editar sala
                      </button>
                    </div>
                  </div>

                  <div role="tablist" aria-label="O que ver da sala" className="mb-4 inline-flex rounded-xl bg-stone-100 p-1">
                    <button type="button" role="tab" aria-selected={abaSala === "grade"} onClick={() => setAbaSala("grade")} className={abaCss(abaSala === "grade")}>
                      Grade e turmas
                    </button>
                    <button type="button" role="tab" aria-selected={abaSala === "diario"} onClick={() => setAbaSala("diario")} className={abaCss(abaSala === "diario")}>
                      Diário da sala
                    </button>
                  </div>

                  {abaSala === "diario" ? (
                    <DiarioSala key={sala.id} sala={sala} empilhado />
                  ) : (
                  <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[420px] border-separate border-spacing-1.5 text-sm">
                      <thead>
                        <tr>
                          <th className="w-24" />
                          {COLUNAS_GRADE.map((c) => (
                            <th key={c.rotulo} className="rounded-xl bg-stone-50 px-2 py-2 text-left font-semibold text-stone-700">
                              {c.rotulo}
                              <span className="block text-xs font-normal text-stone-500">{c.horas}</span>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {linhas.map((l) => (
                          <tr key={l.letra}>
                            <th scope="row" className="rounded-xl bg-stone-50 px-2 py-2 text-left font-semibold text-stone-700">
                              {l.dia}
                              <span className="block text-xs font-normal text-stone-500">turma {l.letra}</span>
                            </th>
                            {COLUNAS_GRADE.map((c) => {
                              const chave = chaveCelula(l.letra, c.horario);
                              const t = grade.get(chave);
                              const codigo = codigoTurma(l.letra, c.horario);
                              if (!t) {
                                return (
                                  <td key={chave}>
                                    <button
                                      type="button"
                                      disabled={criando !== null}
                                      onClick={() => void criarTurma(sala, l.letra, c.horario)}
                                      className="flex h-16 w-full items-center justify-center rounded-xl border-2 border-dashed border-stone-200 text-stone-400 transition hover:border-laranja hover:bg-laranja-50 hover:text-laranja-700"
                                      aria-label={`Criar turma ${codigo}: ${l.dia}, ${c.rotulo}`}
                                    >
                                      {criando === `${sala.id}-${chave}` ? "Criando..." : `+ Criar ${codigo}`}
                                    </button>
                                  </td>
                                );
                              }
                              const ocupadas = t.ocupadas ?? 0;
                              const nivel = nivelOcupacao(ocupadas, t.capacidade);
                              return (
                                <td key={chave}>
                                  <button
                                    type="button"
                                    onClick={() => setTurmaAberta(t.id)}
                                    className={`flex h-16 w-full flex-col justify-between rounded-xl border px-3 py-2 text-left transition hover:-translate-y-0.5 hover:shadow-md ${COR_OCUPACAO[nivel].fundo}`}
                                    aria-label={`Turma ${codigo}, ${l.dia}, ${c.rotulo}: ${ocupadas} de ${t.capacidade}${t.idade_min != null ? `, idades ${rotuloFaixaIdade(t.idade_min, t.idade_max)}` : ""}`}
                                  >
                                    <span className="flex items-baseline justify-between gap-2">
                                      <span className={`text-lg font-extrabold leading-none ${COR_OCUPACAO[nivel].texto}`}>
                                        {ocupadas}<span className="text-xs font-semibold text-stone-400">/{t.capacidade}</span>
                                      </span>
                                      <span className="truncate text-xs font-semibold text-stone-600" title="Idades das crianças matriculadas">
                                        <span className="text-stone-400">{codigo}</span>
                                        {rotuloFaixaIdade(t.idade_min, t.idade_max) && ` · ${rotuloFaixaIdade(t.idade_min, t.idade_max)}`}
                                      </span>
                                    </span>
                                    <span className="h-1.5 w-full overflow-hidden rounded-full bg-white">
                                      <span className={`block h-full ${COR_OCUPACAO[nivel].barra}`} style={{ width: `${porcentagem(ocupadas, t.capacidade)}%` }} />
                                    </span>
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-3">
                    <Legenda dica="Clique numa turma para ver e matricular crianças; em “+ Criar” para abrir uma turma." />
                  </div>
                  </>
                  )}
                </section>
              )}
            </div>
          )}
        </>
      )}

      {editandoSala && (
        <FormSala sala={editandoSala.sala} monitores={monitores} aoFechar={() => setEditandoSala(null)} aoSalvar={aoSalvarSala} />
      )}
      {turma && (
        <PainelTurma
          key={turma.id}
          turma={turma}
          dia={diaDaTurma}
          aoFechar={() => setTurmaAberta(null)}
          aoMudar={() => void carregarTurmas()}
          aoRealocar={() => {
            setTurmaAberta(null);
            setRealocando({ origem: turma });
          }}
        />
      )}
      {realocando && (
        <RealocarDia
          turmas={turmas}
          dias={dias}
          salas={salas ?? []}
          origemInicial={realocando.origem}
          aoFechar={() => setRealocando(null)}
        />
      )}
    </div>
  );
}

