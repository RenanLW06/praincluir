import { useCallback, useEffect, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { hojeISO } from "./calendario.ts";
import { formatarDataBR } from "./criancaForm.ts";
import { CAMPO_CSS, Iniciais } from "./FormCrianca.tsx";
import Icone from "./Icones.tsx";
import { Aviso, Modal } from "./ui.tsx";
import { COLUNAS_GRADE, nivelOcupacao, porcentagem } from "./salas.ts";
import type { Crianca, Matricula, Turma } from "./tipos.ts";

import { COR_OCUPACAO } from "./SalasUi.tsx";

// ---------------------------------------------------------------- turma (matrículas)
export default function PainelTurma({ turma, dia, aoFechar, aoMudar }: {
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
