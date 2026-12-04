import { useMemo } from "react";

import { codigoTurma } from "./calendario.ts";
import { chaveCelula, COLUNAS_GRADE, gradeDaSala, nivelOcupacao, resumoDaSala, rotuloFaixaIdade } from "./salas.ts";
import type { Sala, Turma } from "./tipos.ts";

import { COR_OCUPACAO } from "./SalasUi.tsx";

export default function VisaoGeral({ salas, turmas, linhas, criando, aoAbrirTurma, aoAbrirSala, aoCriar }: {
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
                    {codigoTurma(l.letra, c.horario)}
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
                            title={`${s.nome} · ${codigoTurma(l.letra, c.horario)} (${l.dia}, ${c.rotulo}): ${ocupadas} de ${t.capacidade}${t.idade_min != null ? ` · ${rotuloFaixaIdade(t.idade_min, t.idade_max)}` : ""}`}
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
