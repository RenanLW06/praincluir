import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { api, textoDoErro } from "./api.ts";
import { codigoTurma, hojeISO } from "./calendario.ts";
import { formatarDataBR } from "./criancaForm.ts";
import { imprimirNoTemaClaro } from "./relatorios.ts";
import { QuadroCuidados } from "./CuidadosCrianca.tsx";
import { Iniciais } from "./FormCrianca.tsx";
import { COR_SITUACAO, ROTULO_SITUACAO } from "./presencaCrianca.ts";
import { Aviso, Modal } from "./ui.tsx";
import type { Crianca, PresencasDaCrianca, RegistroCrianca } from "./tipos.ts";

const DIAS: Record<number, string> = { 1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo" };
const ULTIMAS_PRESENCAS = 12;
const ULTIMOS_REGISTROS = 5;

function Dado({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-stone-500">{rotulo}</dt>
      <dd className="min-w-0 break-words text-stone-900">{children ?? "—"}</dd>
    </>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="break-inside-avoid">
      <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-stone-500">{titulo}</h3>
      {children}
    </section>
  );
}

/** Ficha da criança: tudo num lugar só (dados, salas, frequência, presenças e registros), pronta para imprimir. */
export default function FichaCrianca({ crianca, administrador, aoFechar, aoEditar, aoVerRegistros }: {
  crianca: Crianca;
  administrador: boolean;
  aoFechar: () => void;
  aoEditar: () => void;
  aoVerRegistros: () => void;
}) {
  const hoje = hojeISO();
  const ano = Number(hoje.slice(0, 4));
  const [presencas, setPresencas] = useState<PresencasDaCrianca | null>(null);
  const [registros, setRegistros] = useState<{ total: number; lista: RegistroCrianca[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  // Criança só realocada para o monitor hoje: ele vê os cuidados, não o histórico dela.
  const soHoje = !administrador && crianca.so_hoje === true;

  useEffect(() => {
    if (soHoje) return;
    let valido = true;
    api
      .presencasDaCrianca(crianca.id, hoje, ano)
      .then((p) => valido && setPresencas(p))
      .catch((e: unknown) => valido && setErro(textoDoErro(e)));
    api
      .registrosDaCrianca(crianca.id)
      .then((r) => valido && setRegistros({ total: r.count, lista: r.results.slice(0, ULTIMOS_REGISTROS) }))
      .catch((e: unknown) => valido && setErro(textoDoErro(e)));
    return () => {
      valido = false;
    };
  }, [crianca.id, hoje, ano, soHoje]);

  const resumo = presencas?.resumo;
  const ultimas = [...(presencas?.historico ?? [])].sort((a, b) => b.data.localeCompare(a.data)).slice(0, ULTIMAS_PRESENCAS);
  const botao = "rounded-xl border border-borda bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100";

  // Fica direto no <body> para a impressão poder esconder o resto da página.
  return createPortal(
    <div className="so-imprimir">
      <Modal
        titulo={crianca.nome}
        subtitulo={`Código V ${crianca.codigo_v}${crianca.ativo ? "" : " · desligada"}${soHoje ? " · realocada para a sua sala só hoje" : ""}`}
        aoFechar={aoFechar}
        rodape={
          <div className="flex flex-wrap justify-end gap-2 print:hidden">
            <button type="button" className={botao} onClick={imprimirNoTemaClaro}>🖨 Imprimir</button>
            <button type="button" className={botao} onClick={aoVerRegistros}>Registros</button>
            {administrador && (
              <button type="button" onClick={aoEditar} className="rounded-xl bg-marca-600 px-4 py-2 text-sm font-bold text-white hover:bg-marca-700">
                Editar cadastro
              </button>
            )}
          </div>
        }
      >
        {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}

        <div className="flex flex-col gap-4 sm:flex-row">
          <Iniciais nome={crianca.nome} foto={crianca.foto} tamanho="h-24 w-24 text-2xl" />
          <dl className="grid flex-1 grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
            <Dado rotulo="Nascimento">
              {crianca.data_nascimento ? `${formatarDataBR(crianca.data_nascimento)} (${crianca.idade} anos)` : null}
            </Dado>
            <Dado rotulo="Responsável">{crianca.responsavel}</Dado>
            {administrador && <Dado rotulo="Telefone">{crianca.telefone}</Dado>}
            <Dado rotulo="Distrito">{crianca.distrito}</Dado>
            <Dado rotulo="Código RM">{crianca.codigo_rm}</Dado>
            <Dado rotulo="Situação">{crianca.ativo ? "Ativa" : "Desligada"}</Dado>
          </dl>
        </div>

        <QuadroCuidados crianca={crianca} />

        {soHoje ? (
          <p className="rounded-xl border border-amarelo-200 bg-amarelo-50 px-4 py-3 text-sm text-stone-700">
            Esta criança está com você <strong>só hoje</strong> (realocada de outra sala). O histórico dela
            (frequência e registros) fica com o monitor da sala dela. Amanhã ela volta para a sala de sempre.
          </p>
        ) : (
        <>

        <Bloco titulo={`Salas em ${ano}`}>
          {!presencas ? (
            <p className="text-sm text-stone-500">Carregando...</p>
          ) : presencas.turmas.length === 0 ? (
            <p className="text-sm text-stone-500">Não está em nenhuma sala.</p>
          ) : (
            <ul className="flex flex-wrap gap-2 text-sm">
              {presencas.turmas.map((t) => (
                <li key={t.turma} className="rounded-xl border border-borda bg-stone-50 px-3 py-1.5">
                  <span className="font-semibold text-stone-900">{t.sala}</span>
                  <span className="text-stone-600"> · {DIAS[t.dia_semana]} · {codigoTurma(t.letra, t.horario)}</span>
                  <span className="block text-xs text-stone-500">desde {formatarDataBR(t.data_inicio)}</span>
                </li>
              ))}
            </ul>
          )}
        </Bloco>

        <Bloco titulo={`Frequência em ${ano}`}>
          {!resumo ? (
            <p className="text-sm text-stone-500">Carregando...</p>
          ) : resumo.aulas === 0 ? (
            <p className="text-sm text-stone-500">Nenhuma presença registrada este ano.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <p className="text-4xl font-extrabold tabular-nums text-stone-900">
                {resumo.frequencia === null ? "–" : `${Math.round(resumo.frequencia)}%`}
              </p>
              <ul className="flex flex-wrap gap-2 text-sm">
                {(["presente", "atrasado", "ausente_justificada", "ausente"] as const).map((s) => (
                  <li key={s} className={`rounded-full px-2.5 py-0.5 font-semibold ${COR_SITUACAO[s]}`}>
                    {ROTULO_SITUACAO[s]}: {resumo[s]}
                  </li>
                ))}
              </ul>
              <p className="w-full text-xs text-stone-500">{resumo.aulas} aulas registradas. Atrasos e faltas justificadas contam como presença.</p>
            </div>
          )}
        </Bloco>

        <Bloco titulo="Últimas presenças">
          {!presencas ? (
            <p className="text-sm text-stone-500">Carregando...</p>
          ) : ultimas.length === 0 ? (
            <p className="text-sm text-stone-500">Nenhuma ainda.</p>
          ) : (
            <ul className="divide-y divide-borda rounded-xl border border-borda text-sm">
              {ultimas.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
                  <span className="w-24 tabular-nums text-stone-700">{formatarDataBR(r.data)}</span>
                  <span className="min-w-0 flex-1 truncate text-stone-600">{r.sala} · {codigoTurma(r.letra, r.horario)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${COR_SITUACAO[r.situacao]}`}>{ROTULO_SITUACAO[r.situacao]}</span>
                  {r.justificativa && <span className="w-full text-xs text-stone-500">{r.justificativa}</span>}
                </li>
              ))}
            </ul>
          )}
        </Bloco>

        <Bloco titulo={registros ? `Registros recentes (${registros.total} no total)` : "Registros recentes"}>
          {!registros ? (
            <p className="text-sm text-stone-500">Carregando...</p>
          ) : registros.lista.length === 0 ? (
            <p className="text-sm text-stone-500">Nenhum ocorrido ou evolução registrado.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {registros.lista.map((r) => (
                <li key={r.id} className="rounded-xl border border-borda px-3 py-2">
                  <p className="text-xs text-stone-500">
                    <span className={`mr-2 rounded-full px-2 py-0.5 font-semibold ${r.tipo === "ocorrido" ? "bg-laranja-100 text-laranja-700" : "bg-green-100 text-green-800"}`}>
                      {r.tipo === "ocorrido" ? "Ocorrido" : "Evolução"}
                    </span>
                    {formatarDataBR(r.data)} · {r.autor_nome}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-stone-800">{r.texto}</p>
                </li>
              ))}
            </ul>
          )}
        </Bloco>
        </>
        )}
      </Modal>
    </div>,
    document.body,
  );
}
