import { useCallback, useEffect, useMemo, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { codigoTurma, formatarData, hojeISO, nomeDoDia, nomeDoHorario, turmasDoDia } from "./calendario.ts";
import { CAMPO_CSS } from "./FormCrianca.tsx";
import { destinosPossiveis, proximaAulaDaTurma } from "./realocacao.ts";
import { Aviso, Modal } from "./ui.tsx";
import type { ConsultaRealocacao, DiaTurma, Sala, Turma } from "./tipos.ts";

/**
 * Realocação de um dia: o monitor faltou (ou a sala não pode ser usada) e as crianças já estão
 * aqui. Escolhe a turma de onde saem, quem vai (todas por padrão) e para qual turma. Vale só
 * nesse dia: no seguinte cada criança volta a aparecer na sala dela, sem precisar desfazer.
 */
export default function RealocarDia({ turmas, dias, salas, origemInicial, aoFechar, aoMudar }: {
  turmas: Turma[];
  dias: DiaTurma[];
  salas: Sala[];
  origemInicial?: Turma;
  aoFechar: () => void;
  aoMudar?: () => void;
}) {
  const hoje = hojeISO();
  const [data, setData] = useState(() => (origemInicial ? proximaAulaDaTurma(origemInicial, dias, hoje) : hoje));
  const [origemId, setOrigemId] = useState<number | null>(origemInicial?.id ?? null);
  const [consulta, setConsulta] = useState<ConsultaRealocacao | null>(null);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [destinoId, setDestinoId] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const monitorDa = useMemo(() => new Map(salas.map((s) => [s.id, s.profissional_nome])), [salas]);
  const doDia = useMemo(() => turmasDoDia(turmas, dias, data), [turmas, dias, data]);
  const origem = doDia.find((t) => t.id === origemId) ?? null;
  const destinos = origem ? destinosPossiveis(turmas, origem) : [];
  const destino = destinos.find((t) => t.id === destinoId) ?? null;

  const carregar = useCallback(async () => {
    if (origemId === null) return;
    try {
      const dados = await api.consultaRealocacao(origemId, data);
      setConsulta(dados);
      setMarcadas(new Set(dados.na_chamada.map((c) => c.crianca)));
    } catch (e) {
      setConsulta(null);
      setErro(textoDoErro(e));
    }
  }, [origemId, data]);

  useEffect(() => {
    setConsulta(null);
    void carregar();
  }, [carregar]);

  function nomeTurma(t: Turma) {
    const monitor = monitorDa.get(t.sala);
    return `${t.sala_nome} · ${codigoTurma(t.letra, t.horario)}${monitor ? ` · ${monitor}` : ""}`;
  }

  function alternar(id: number) {
    setMarcadas((atual) => {
      const nova = new Set(atual);
      if (nova.has(id)) nova.delete(id);
      else nova.add(id);
      return nova;
    });
  }

  async function realocar() {
    if (!origem || !destino || !consulta || marcadas.size === 0) return;
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      const todas = marcadas.size === consulta.na_chamada.length;
      const r = await api.realocarNoDia(origem.id, destino.id, data, todas ? undefined : [...marcadas]);
      const partes = [`${r.realocadas.length} criança(s) vão para ${nomeTurma(destino)} em ${formatarData(data)}.`];
      if (r.voltaram.length) partes.push(`${r.voltaram.join(", ")} voltou(aram) para a própria sala.`);
      setAviso(`${partes.join(" ")} No dia seguinte todas voltam para a sala delas.`);
      setDestinoId(null);
      await carregar();
      aoMudar?.();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  async function desfazer(id: number, nome: string) {
    setOcupado(true);
    setErro(null);
    try {
      await api.desfazerRealocacao(id);
      setAviso(`${nome} voltou para a sala dela.`);
      await carregar();
      aoMudar?.();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const porHorario = (["D1", "D2"] as const).map((h) => ({ h, lista: doDia.filter((t) => t.horario === h) }));

  return (
    <Modal
      titulo="Realocar por um dia"
      subtitulo="O monitor faltou ou a sala não pode ser usada? Leve as crianças para outra turma só neste dia."
      aoFechar={aoFechar}
      rodape={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={aoFechar} className="rounded-xl border border-borda bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100">
            Fechar
          </button>
          <button
            type="button"
            disabled={ocupado || !destino || marcadas.size === 0}
            onClick={() => void realocar()}
            className="rounded-xl bg-marca-600 px-4 py-2 text-sm font-bold text-white hover:bg-marca-700 disabled:opacity-40"
          >
            {ocupado ? "Realocando..." : `⇄ Realocar ${marcadas.size} criança(s) só em ${formatarData(data)}`}
          </button>
        </div>
      }
    >
      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      {aviso && <Aviso tipo="ok" aoFechar={() => setAviso(null)}>{aviso}</Aviso>}

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium text-stone-700">
          Dia
          <input
            type="date"
            value={data}
            min={hoje}
            onChange={(e) => {
              setData(e.target.value);
              setOrigemId(null);
              setDestinoId(null);
            }}
            className={`${CAMPO_CSS} w-auto`}
          />
        </label>
        <p className="pb-2 text-sm text-stone-500">
          {data === hoje ? "Hoje" : nomeDoDia(data)}: {doDia.length} turma(s) com aula.
        </p>
      </div>

      <section>
        <h3 className="mb-2 font-extrabold">1. De qual turma as crianças saem?</h3>
        {doDia.length === 0 ? (
          <p className="text-sm text-stone-500">Nenhuma turma tem aula neste dia.</p>
        ) : (
          <div className="space-y-2">
            {porHorario.filter((g) => g.lista.length > 0).map((g) => (
              <div key={g.h}>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-stone-500">{nomeDoHorario(g.h)}</p>
                <div className="flex flex-wrap gap-2">
                  {g.lista.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={t.id === origemId}
                      onClick={() => {
                        setOrigemId(t.id);
                        setDestinoId(null);
                      }}
                      className={`rounded-xl border px-3 py-1.5 text-sm font-semibold ${
                        t.id === origemId ? "border-marca-600 bg-marca-600 text-white" : "border-borda bg-white text-stone-700 hover:bg-stone-100"
                      }`}
                    >
                      {nomeTurma(t)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {origem && (
        <section>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-extrabold">2. Quem vai?</h3>
            {consulta && consulta.na_chamada.length > 0 && (
              <div className="flex gap-2 text-sm">
                <button type="button" className="font-semibold text-marca-600 hover:underline" onClick={() => setMarcadas(new Set(consulta.na_chamada.map((c) => c.crianca)))}>
                  Todas
                </button>
                <button type="button" className="font-semibold text-stone-500 hover:underline" onClick={() => setMarcadas(new Set())}>
                  Nenhuma
                </button>
              </div>
            )}
          </div>
          {!consulta ? (
            <p className="text-sm text-stone-500">Carregando...</p>
          ) : consulta.na_chamada.length === 0 ? (
            <p className="text-sm text-stone-500">Ninguém nesta turma neste dia.</p>
          ) : (
            <ul className="grid gap-1 sm:grid-cols-2">
              {consulta.na_chamada.map((c) => (
                <li key={c.crianca}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-stone-50">
                    <input type="checkbox" checked={marcadas.has(c.crianca)} onChange={() => alternar(c.crianca)} className="h-4 w-4 accent-marca-600" />
                    <span className="min-w-0 flex-1 truncate">{c.nome}</span>
                    {c.realocada && <span className="rounded-full bg-amarelo-100 px-2 py-0.5 text-xs text-amarelo-700">já realocada</span>}
                  </label>
                </li>
              ))}
            </ul>
          )}

          {consulta && consulta.realocadas.length > 0 && (
            <div className="mt-3 rounded-xl border border-amarelo-200 bg-amarelo-50 p-3">
              <p className="mb-1 text-sm font-bold text-stone-700">Já saíram desta turma em {formatarData(data)}:</p>
              <ul className="space-y-1 text-sm">
                {consulta.realocadas.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1">{r.crianca_nome} <span className="text-stone-500">→ {r.destino_nome}</span></span>
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => void desfazer(r.id, r.crianca_nome)}
                      className="rounded-lg px-2 py-1 text-xs font-semibold text-marca-600 hover:bg-marca-50 disabled:opacity-40"
                    >
                      Desfazer
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {origem && (
        <section>
          <h3 className="mb-2 font-extrabold">3. Para qual turma?</h3>
          {destinos.length === 0 ? (
            <p className="text-sm text-stone-500">Não há outra turma neste dia.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {destinos.map((t) => {
                const vagas = t.capacidade - (t.ocupadas ?? 0);
                const escolhida = t.id === destinoId;
                return (
                  <li key={t.id}>
                    <button
                      type="button"
                      aria-pressed={escolhida}
                      onClick={() => setDestinoId(t.id)}
                      className={`w-full rounded-xl border px-3 py-2 text-left text-sm ${
                        escolhida ? "border-marca-600 bg-marca-50 ring-2 ring-marca-200" : "border-borda bg-white hover:bg-stone-50"
                      }`}
                    >
                      <span className="block font-semibold text-stone-900">{nomeTurma(t)}</span>
                      <span className="text-xs text-stone-500">
                        {nomeDoHorario(t.horario)} · {t.ocupadas ?? 0}/{t.capacidade} matriculadas
                        {vagas > 0 ? ` · ${vagas} vaga(s)` : " · lotada (realocação pode passar do limite)"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-xs text-stone-500">
            Vale só para {formatarData(data)}. O monitor da turma de destino vê as crianças e as observações
            importantes delas, mas não o histórico. Depois desse dia cada criança volta para a sala dela sozinha.
          </p>
        </section>
      )}
    </Modal>
  );
}
