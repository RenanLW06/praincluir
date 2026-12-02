import { useEffect, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { descreverAtividade } from "./atividade.ts";
import type { Atividade } from "./atividade.ts";
import { hojeISO } from "./calendario.ts";
import Icone from "./Icones.tsx";
import { Cabecalho } from "./Layout.tsx";
import { MENU } from "./menu.ts";
import type { NomeIcone, Pagina } from "./menu.ts";
import type { ResumoOperacao } from "./tipos.ts";

const ATALHOS: Pagina[] = ["criancas", "presenca", "salas", "importacao"];

interface CartaoProps {
  rotulo: string;
  valor: number | null;
  icone: NomeIcone;
}

function Cartao({ rotulo, valor, icone }: CartaoProps) {
  return (
    <div className="rounded-2xl border border-borda bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <p className="text-stone-500">{rotulo}</p>
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-marca-50 text-marca-600">
          <Icone nome={icone} className="h-6 w-6" />
        </span>
      </div>
      <p className="mt-3 text-2xl font-extrabold">{valor === null ? "–" : valor}</p>
      <p className="text-stone-500">Visão da operação</p>
    </div>
  );
}

export default function Dashboard({ aoNavegar }: { aoNavegar: (pagina: Pagina) => void }) {
  const [resumo, setResumo] = useState<ResumoOperacao | null>(null);
  const [atividades, setAtividades] = useState<Atividade[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;

    api
      .resumo(hojeISO())
      .then((dados) => {
        if (!cancelado) setResumo(dados);
      })
      .catch((e: unknown) => {
        if (!cancelado) setErro(textoDoErro(e));
      });

    Promise.all([api.atividadeRecente(), api.nomesUsuarios(), api.nomesCriancas()])
      .then(([registros, usuarios, criancas]) => {
        if (!cancelado) setAtividades(registros.map((r) => descreverAtividade(r, { usuarios, criancas })));
      })
      .catch((e: unknown) => {
        if (!cancelado) {
          setAtividades([]);
          setErro(textoDoErro(e));
        }
      });

    return () => {
      cancelado = true;
    };
  }, []);

  return (
    <div>
      <Cabecalho
        eyebrow="Painel administrativo"
        titulo="Visão geral"
        subtitulo="Acompanhe os principais indicadores e ações da operação."
      />

      {erro && (
        <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {erro}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Cartao rotulo="Total de crianças" valor={resumo?.criancas ?? null} icone="crianca" />
        <Cartao rotulo="Salas ativas" valor={resumo?.salas ?? null} icone="salas" />
        <Cartao rotulo="Turmas" valor={resumo?.turmas ?? null} icone="historico" />
        <Cartao rotulo="Presenças hoje" valor={resumo?.presencasHoje ?? null} icone="presenca" />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-5">
        <section className="rounded-2xl border border-borda bg-white p-6 shadow-sm lg:col-span-3">
          <h2 className="text-xl font-extrabold">Acesso rápido</h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ATALHOS.map((id) => {
              const item = MENU.find((m) => m.id === id);
              if (!item) return null;
              const conteudo = (
                <>
                  <span className="flex items-center gap-2 text-base font-bold">
                    <Icone nome={item.icone} className="h-5 w-5" />
                    {item.rotulo}
                    {!item.disponivel && (
                      <span className="ml-auto shrink-0 whitespace-nowrap rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-500">
                        Em breve
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-stone-500">{item.descricao}</span>
                </>
              );
              return item.disponivel ? (
                <button
                  key={id}
                  type="button"
                  onClick={() => aoNavegar(id)}
                  className="rounded-xl border border-borda p-4 text-left hover:border-marca-200 hover:bg-marca-50"
                >
                  {conteudo}
                </button>
              ) : (
                <div key={id} className="rounded-xl border border-borda p-4 text-stone-400">
                  {conteudo}
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-borda bg-white p-6 shadow-sm lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold">Atividade recente</h2>
            <button type="button" onClick={() => aoNavegar("historico")} className="shrink-0 whitespace-nowrap text-sm font-semibold text-marca-600 hover:underline">
              Ver tudo →
            </button>
          </div>
          {atividades === null && <p className="mt-4 text-stone-500">Carregando...</p>}
          {atividades !== null && atividades.length === 0 && (
            <p className="mt-4 text-stone-500">Nenhuma atividade registrada ainda.</p>
          )}
          {atividades !== null && atividades.length > 0 && (
            <ol className="mt-4 space-y-5 border-l-2 border-marca-100 pl-5">
              {atividades.map((a) => (
                <li key={a.id} className="relative">
                  <span className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full bg-laranja" aria-hidden="true" />
                  <p className="font-bold">{a.titulo}</p>
                  {a.detalhe && <p className="text-stone-500">{a.detalhe}</p>}
                  <p className="text-sm text-stone-500">
                    {a.quando} · {a.por}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
