import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api, textoDoErro } from "./api.ts";
import { hojeISO } from "./calendario.ts";
import { formatarDataBR } from "./criancaForm.ts";
import DiarioSala from "./DiarioSala.tsx";
import { CAMPO_CSS, Iniciais } from "./FormCrianca.tsx";
import Icone from "./Icones.tsx";
import { Cabecalho } from "./Layout.tsx";
import { Aviso, Modal } from "./ui.tsx";
import {
  chaveCelula, COLUNAS_GRADE, FILTROS_SITUACAO, filtrarSalas, gradeDaSala, linhasDaGrade, nivelOcupacao, porcentagem,
  resumoDaSala,
} from "./salas.ts";
import type { FiltroSituacao, Ocupacao } from "./salas.ts";
import type { Crianca, DiaTurma, Matricula, Sala, Turma, UsuarioResumo } from "./tipos.ts";

const CAPACIDADE_PADRAO = 6;

const COR_OCUPACAO: Record<Ocupacao, { barra: string; texto: string; fundo: string }> = {
  vazia: { barra: "bg-stone-300", texto: "text-stone-500", fundo: "border-borda bg-white" },
  livre: { barra: "bg-amarelo-400", texto: "text-amarelo-700", fundo: "border-amarelo-200 bg-amarelo-50" },
  quase: { barra: "bg-laranja", texto: "text-laranja-700", fundo: "border-laranja-200 bg-laranja-50" },
  lotada: { barra: "bg-marca-600", texto: "text-marca-700", fundo: "border-marca-200 bg-marca-50" },
};

// ---------------------------------------------------------------- sala (cadastro)
function FormSala({ sala, monitores, aoFechar, aoSalvar }: {
  sala: Sala | null;
  monitores: UsuarioResumo[];
  aoFechar: () => void;
  aoSalvar: (sala: Sala) => void;
}) {
  const [nome, setNome] = useState(sala?.nome ?? "");
  const [profissional, setProfissional] = useState<number | null>(sala?.profissional ?? null);
  const [ativa, setAtiva] = useState(sala?.ativa ?? true);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  // O monitor atual pode já estar inativo; mantém na lista para não sumir da tela.
  const opcoes = useMemo(() => {
    const lista = [...monitores];
    if (sala?.profissional && !lista.some((m) => m.id === sala.profissional)) {
      lista.push({ id: sala.profissional, nome: `${sala.profissional_nome ?? "?"} (inativo)`, login: "", perfil: "monitor", ativo: false });
    }
    return lista;
  }, [monitores, sala]);

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!nome.trim()) {
      setErro("Informe o nome da sala.");
      return;
    }
    if (sala && sala.ativa && !ativa &&
      !window.confirm("Desativar a sala? Ela some das listas, mas as turmas e o histórico continuam guardados.")) {
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      aoSalvar(await api.salvarSala(sala?.id ?? null, { nome: nome.trim(), profissional, ativa }));
    } catch (e) {
      setErro(textoDoErro(e));
      setSalvando(false);
    }
  }

  return (
    <Modal titulo={sala ? "Editar sala" : "Nova sala"} subtitulo="A sala reúne as turmas de uma atividade." aoFechar={aoFechar}>
      <form id="form-sala" onSubmit={(e) => void salvar(e)} className="space-y-4">
        <label className="block text-sm font-medium text-stone-700">
          Nome da sala <span className="text-red-600">*</span>
          <input
            className={CAMPO_CSS}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Artesania Iara"
            maxLength={150}
            autoFocus
          />
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Monitor responsável
          <select
            className={CAMPO_CSS}
            value={profissional ?? ""}
            onChange={(e) => setProfissional(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Sem monitor</option>
            {opcoes.map((m) => (
              <option key={m.id} value={m.id}>{m.nome}</option>
            ))}
          </select>
          <span className="mt-1 block text-xs font-normal text-stone-500">
            O monitor vê as crianças das turmas desta sala.
          </span>
        </label>
        {sala && (
          <div className="flex flex-wrap gap-2">
            {[{ valor: true, rotulo: "Ativa" }, { valor: false, rotulo: "Inativa" }].map((o) => (
              <button
                key={o.rotulo}
                type="button"
                aria-pressed={ativa === o.valor}
                onClick={() => setAtiva(o.valor)}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold ${
                  ativa === o.valor
                    ? o.valor ? "border-green-600 bg-green-600 text-white" : "border-stone-600 bg-stone-600 text-white"
                    : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                }`}
              >
                {o.rotulo}
              </button>
            ))}
          </div>
        )}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <div className="flex justify-end gap-2 border-t border-borda pt-4">
          <button type="button" onClick={aoFechar} className="rounded-xl border border-stone-300 px-4 py-2 font-medium text-stone-700 hover:bg-stone-100">
            Cancelar
          </button>
          <button type="submit" disabled={salvando} className="rounded-xl bg-marca-600 px-4 py-2 font-bold text-white hover:bg-marca-700 disabled:opacity-50">
            {salvando ? "Salvando..." : sala ? "Salvar" : "Criar sala"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- turma (matrículas)
function PainelTurma({ turma, dia, aoFechar, aoMudar }: {
  turma: Turma;
  dia: string;
  aoFechar: () => void;
  aoMudar: () => void; // recarrega a grade (ocupação)
}) {
  const [matriculas, setMatriculas] = useState<Matricula[] | null>(null);
  const [capacidade, setCapacidade] = useState(String(turma.capacidade));
  const [busca, setBusca] = useState("");
  const [resultados, setResultados] = useState<Crianca[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const hoje = hojeISO();
  const coluna = COLUNAS_GRADE.find((c) => c.horario === turma.horario);

  const carregar = useCallback(async () => {
    try {
      setMatriculas(await api.matriculasDaTurma(turma.id));
    } catch (e) {
      setErro(textoDoErro(e));
    }
  }, [turma.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Busca de crianças para matricular (espera parar de digitar).
  useEffect(() => {
    const termo = busca.trim();
    if (termo.length < 2) {
      setResultados([]);
      return;
    }
    let cancelado = false;
    const espera = setTimeout(() => {
      setBuscando(true);
      api
        .criancas({ busca: termo, ativo: "true" })
        .then((p) => {
          if (!cancelado) setResultados(p.results.slice(0, 8));
        })
        .catch((e: unknown) => {
          if (!cancelado) setErro(textoDoErro(e));
        })
        .finally(() => {
          if (!cancelado) setBuscando(false);
        });
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [busca]);

  async function executar(acao: () => Promise<unknown>, sucesso: string) {
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      await acao();
      setAviso(sucesso);
      await carregar();
      aoMudar();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const ativas = matriculas ?? [];
  const jaMatriculadas = new Set(ativas.map((m) => m.crianca));
  const ocupadas = ativas.length;
  const nivel = nivelOcupacao(ocupadas, turma.capacidade);

  function sair(m: Matricula) {
    // Feita hoje por engano: desfaz. Senão, encerra hoje (a criança sai das listas de presença depois de hoje).
    if (m.data_inicio >= hoje) {
      if (!window.confirm(`Desfazer a matrícula de ${m.crianca_nome}, feita hoje?`)) return;
      void executar(() => api.removerMatricula(m.id), `Matrícula de ${m.crianca_nome} desfeita.`);
    } else {
      if (!window.confirm(`Encerrar a matrícula de ${m.crianca_nome} hoje? O histórico continua guardado.`)) return;
      void executar(() => api.encerrarMatricula(m.id, hoje), `Matrícula de ${m.crianca_nome} encerrada.`);
    }
  }

  function salvarCapacidade() {
    const valor = Number(capacidade);
    if (!Number.isInteger(valor) || valor < 1) {
      setErro("A capacidade deve ser um número inteiro maior que zero.");
      return;
    }
    void executar(() => api.alterarCapacidade(turma.id, valor), "Capacidade atualizada.");
  }

  function excluir() {
    if (!window.confirm("Excluir esta turma? Só é possível se ela nunca teve matrículas nem presenças.")) return;
    setOcupado(true);
    setErro(null);
    api
      .excluirTurma(turma.id)
      .then(() => {
        aoMudar();
        aoFechar();
      })
      .catch((e: unknown) => {
        setErro(textoDoErro(e));
        setOcupado(false);
      });
  }

  return (
    <Modal
      titulo={`${turma.sala_nome} · ${dia}`}
      subtitulo={`${coluna?.rotulo ?? turma.horario} (${coluna?.horas ?? ""}) · turma ${turma.letra} · ${turma.ano}`}
      aoFechar={aoFechar}
    >
      <div className={`rounded-2xl border p-4 ${COR_OCUPACAO[nivel].fundo}`}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className={`text-3xl font-extrabold ${COR_OCUPACAO[nivel].texto}`}>
              {ocupadas}<span className="text-lg text-stone-400">/{turma.capacidade}</span>
            </p>
            <p className="text-sm text-stone-600">
              {nivel === "lotada" ? "Turma lotada" : `${turma.capacidade - ocupadas} vaga(s) livre(s)`}
            </p>
          </div>
          <div className="flex items-end gap-2">
            <label className="text-xs font-medium text-stone-600">
              Capacidade
              <input
                type="number"
                min={1}
                max={99}
                value={capacidade}
                onChange={(e) => setCapacidade(e.target.value)}
                className="mt-1 block w-20 rounded-xl border border-stone-300 bg-white px-3 py-2 text-base"
              />
            </label>
            <button
              type="button"
              onClick={salvarCapacidade}
              disabled={ocupado || Number(capacidade) === turma.capacidade}
              className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-stone-100 disabled:opacity-40"
            >
              Salvar
            </button>
          </div>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white">
          <div className={`h-full ${COR_OCUPACAO[nivel].barra}`} style={{ width: `${porcentagem(ocupadas, turma.capacidade)}%` }} />
        </div>
      </div>

      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      {aviso && <Aviso tipo="ok" aoFechar={() => setAviso(null)}>{aviso}</Aviso>}

      <section>
        <h3 className="mb-2 font-extrabold">Crianças matriculadas</h3>
        {matriculas === null ? (
          <p className="text-sm text-stone-500">Carregando...</p>
        ) : ativas.length === 0 ? (
          <p className="rounded-xl border border-dashed border-stone-300 px-4 py-5 text-center text-sm text-stone-500">
            Nenhuma criança matriculada ainda. Use a busca abaixo.
          </p>
        ) : (
          <ul className="divide-y divide-stone-100 rounded-xl border border-borda">
            {ativas.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-3 py-2.5">
                <Iniciais nome={m.crianca_nome} foto={null} tamanho="h-9 w-9" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{m.crianca_nome}</span>
                  <span className="text-xs text-stone-500">
                    Código V {m.crianca_codigo_v} · desde {formatarDataBR(m.data_inicio)}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => sair(m)}
                  className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-marca-600 hover:bg-marca-50 disabled:opacity-40"
                >
                  {m.data_inicio >= hoje ? "Desfazer" : "Encerrar"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-laranja-200 bg-laranja-50/60 p-4">
        <h3 className="flex items-center gap-2 font-extrabold">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-laranja-100 text-laranja-600">+</span>
          Matricular criança
        </h3>
        <label className="relative mt-2 block">
          <span className="sr-only">Buscar criança para matricular</span>
          <span className="pointer-events-none absolute left-3.5 top-1/2 mt-0.5 -translate-y-1/2 text-stone-400">
            <Icone nome="crianca" />
          </span>
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Digite o nome ou o Código V..."
            className={`${CAMPO_CSS} pl-11`}
          />
        </label>
        {buscando && <p className="mt-2 text-xs text-stone-500">Buscando...</p>}
        {!buscando && busca.trim().length >= 2 && resultados.length === 0 && (
          <p className="mt-2 text-sm text-stone-500">Nenhuma criança ativa encontrada.</p>
        )}
        {resultados.length > 0 && (
          <ul className="mt-2 divide-y divide-stone-100 overflow-hidden rounded-xl border border-borda bg-white">
            {resultados.map((c) => {
              const ja = jaMatriculadas.has(c.id);
              return (
                <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                  <Iniciais nome={c.nome} foto={c.foto} tamanho="h-8 w-8" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.nome}</span>
                    <span className="text-xs text-stone-500">Código V {c.codigo_v}
                      {c.idade !== null && ` · ${c.idade} anos`}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={ja || ocupado}
                    onClick={() =>
                      void executar(() => api.matricular(c.id, turma.id), `${c.nome} matriculada nesta turma.`)
                    }
                    className="rounded-lg bg-marca-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-marca-700 disabled:bg-stone-200 disabled:text-stone-500"
                  >
                    {ja ? "Já está" : "Matricular"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2 text-xs text-stone-500">
          Regras: até {turma.capacidade} por turma; cada criança faz as atividades num só dia, no máximo uma
          em D1 (1º tempo) e uma em D2 (2º tempo). O sistema avisa se algo não encaixar.
        </p>
      </section>

      {ocupadas === 0 && matriculas !== null && (
        <button type="button" onClick={excluir} disabled={ocupado} className="text-sm font-medium text-stone-500 underline hover:text-marca-600">
          Excluir esta turma
        </button>
      )}
    </Modal>
  );
}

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

// Campos da barra de filtros (sem a margem e a largura fixa do CAMPO_CSS dos formulários).
const CAMPO_FILTRO =
  "rounded-xl border border-stone-300 bg-white px-3 py-2 text-base focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200";

const LEGENDA: [Ocupacao, string][] = [["vazia", "Sem crianças"], ["livre", "Com vagas"], ["quase", "Última vaga"], ["lotada", "Lotada"]];

function Legenda({ dica }: { dica: string }) {
  return (
    <div className="flex flex-wrap gap-3 text-xs text-stone-600">
      {LEGENDA.map(([n, rotulo]) => (
        <span key={n} className="flex items-center gap-1.5">
          <span className={`h-2.5 w-2.5 rounded-full ${COR_OCUPACAO[n].barra}`} />
          {rotulo}
        </span>
      ))}
      <span className="text-stone-400">· {dica}</span>
    </div>
  );
}

// ---------------------------------------------------------------- visão geral: todas as salas numa tabela
function VisaoGeral({ salas, turmas, linhas, criando, aoAbrirTurma, aoAbrirSala, aoCriar }: {
  salas: Sala[];
  turmas: Turma[];
  linhas: { letra: string; dia: string }[];
  criando: string | null;
  aoAbrirTurma: (id: number) => void;
  aoAbrirSala: (id: number) => void;
  aoCriar: (sala: Sala, letra: string, horario: "D1" | "D2") => void;
}) {
  const grades = useMemo(() => {
    const mapa = new Map<number, Map<string, Turma>>();
    for (const s of salas) mapa.set(s.id, gradeDaSala(turmas, s.id));
    return mapa;
  }, [salas, turmas]);

  return (
    <section className="rounded-2xl border border-borda bg-white shadow-sm">
      <div className="max-h-[calc(100vh-15rem)] overflow-auto rounded-2xl">
        <table className="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th rowSpan={2} className="sticky left-0 top-0 z-30 min-w-52 border-b border-borda bg-stone-50 px-3 py-2 text-left font-semibold text-stone-700">
                Sala
              </th>
              {linhas.map((l) => (
                <th key={l.letra} colSpan={2} className="sticky top-0 z-20 border-b border-l border-borda bg-stone-50 px-2 pt-2 text-center font-semibold text-stone-700">
                  {l.dia} <span className="font-normal text-stone-400">({l.letra})</span>
                </th>
              ))}
            </tr>
            <tr>
              {linhas.map((l) =>
                COLUNAS_GRADE.map((c) => (
                  <th
                    key={`${l.letra}-${c.horario}`}
                    title={`${c.rotulo} (${c.horas})`}
                    className={`sticky top-9 z-20 border-b border-borda bg-stone-50 px-1 pb-1.5 text-center text-xs font-medium text-stone-500 ${c.horario === "D1" ? "border-l" : ""}`}
                  >
                    {c.horario}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {salas.map((s) => {
              const grade = grades.get(s.id) ?? new Map<string, Turma>();
              const r = resumoDaSala(turmas, s.id);
              return (
                <tr key={s.id} className="group">
                  <th scope="row" className="sticky left-0 z-10 border-b border-borda bg-white px-3 py-1.5 text-left font-normal group-hover:bg-stone-50">
                    <button type="button" onClick={() => aoAbrirSala(s.id)} className="block max-w-56 text-left" title="Abrir a grade desta sala">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-bold text-stone-800 hover:text-marca-600 hover:underline">{s.nome}</span>
                        {!s.ativa && <span className="rounded-full bg-stone-200 px-1.5 text-[10px] text-stone-600">inativa</span>}
                      </span>
                      <span className="block truncate text-xs text-stone-500">
                        {s.profissional_nome ?? <span className="text-laranja-700">Sem monitor</span>} · {r.ocupadas}/{r.capacidade}
                      </span>
                    </button>
                  </th>
                  {linhas.map((l) =>
                    COLUNAS_GRADE.map((c) => {
                      const chave = chaveCelula(l.letra, c.horario);
                      const t = grade.get(chave);
                      const borda = `border-b border-borda px-1 py-1 group-hover:bg-stone-50 ${c.horario === "D1" ? "border-l" : ""}`;
                      if (!t) {
                        const criandoAqui = criando === `${s.id}-${chave}`;
                        return (
                          <td key={chave} className={borda}>
                            <button
                              type="button"
                              disabled={criando !== null}
                              onClick={() => aoCriar(s, l.letra, c.horario)}
                              aria-label={`Criar turma: ${s.nome}, ${l.dia}, ${c.rotulo}`}
                              title="Criar turma"
                              className="flex h-9 w-full min-w-11 items-center justify-center rounded-lg text-stone-300 transition hover:bg-laranja-50 hover:text-laranja-700"
                            >
                              {criandoAqui ? "…" : <span className="opacity-0 group-hover:opacity-100">+</span>}
                            </button>
                          </td>
                        );
                      }
                      const ocupadas = t.ocupadas ?? 0;
                      const nivel = nivelOcupacao(ocupadas, t.capacidade);
                      return (
                        <td key={chave} className={borda}>
                          <button
                            type="button"
                            onClick={() => aoAbrirTurma(t.id)}
                            aria-label={`Turma ${s.nome}, ${l.dia}, ${c.rotulo}: ${ocupadas} de ${t.capacidade}`}
                            title={`${s.nome} · ${l.dia} · ${c.rotulo}: ${ocupadas} de ${t.capacidade}`}
                            className={`flex h-9 w-full min-w-11 items-center justify-center rounded-lg border text-sm font-bold transition hover:-translate-y-0.5 hover:shadow ${COR_OCUPACAO[nivel].fundo} ${COR_OCUPACAO[nivel].texto}`}
                          >
                            {ocupadas}
                            <span className="text-[10px] font-semibold text-stone-400">/{t.capacidade}</span>
                          </button>
                        </td>
                      );
                    }),
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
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
                              if (!t) {
                                return (
                                  <td key={chave}>
                                    <button
                                      type="button"
                                      disabled={criando !== null}
                                      onClick={() => void criarTurma(sala, l.letra, c.horario)}
                                      className="flex h-16 w-full items-center justify-center rounded-xl border-2 border-dashed border-stone-200 text-stone-400 transition hover:border-laranja hover:bg-laranja-50 hover:text-laranja-700"
                                      aria-label={`Criar turma: ${l.dia}, ${c.rotulo}`}
                                    >
                                      {criando === `${sala.id}-${chave}` ? "Criando..." : "+ Criar"}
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
                                    aria-label={`Turma ${l.dia}, ${c.rotulo}: ${ocupadas} de ${t.capacidade}`}
                                  >
                                    <span className={`text-lg font-extrabold leading-none ${COR_OCUPACAO[nivel].texto}`}>
                                      {ocupadas}<span className="text-xs font-semibold text-stone-400">/{t.capacidade}</span>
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
        />
      )}
    </div>
  );
}
