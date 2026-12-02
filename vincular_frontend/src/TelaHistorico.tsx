import { useEffect, useMemo, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { descreverAtividade } from "./atividade.ts";
import type { NomesConhecidos } from "./atividade.ts";
import Icone from "./Icones.tsx";
import { Cabecalho } from "./Layout.tsx";
import {
  ACOES, agruparPorDia, diaEHora, diferencas, hojeEmFortaleza, intervaloDoPeriodo, parametrosDoFiltro, TIPOS,
} from "./historico.ts";
import type { Acao, FiltroHistorico, Periodo } from "./historico.ts";
import type { Acesso, Crianca, RegistroAuditoria } from "./tipos.ts";
import { Aviso } from "./ui.tsx";

const COR_ACAO: Record<Acao, { ponto: string; selo: string; rotulo: string }> = {
  INSERT: { ponto: "bg-green-500", selo: "bg-green-100 text-green-800", rotulo: "Inclusão" },
  UPDATE: { ponto: "bg-laranja", selo: "bg-laranja-50 text-laranja-700", rotulo: "Alteração" },
  DELETE: { ponto: "bg-marca-600", selo: "bg-marca-100 text-marca-700", rotulo: "Exclusão" },
};

const PERIODOS: { id: Periodo; rotulo: string }[] = [
  { id: "hoje", rotulo: "Hoje" },
  { id: "7d", rotulo: "7 dias" },
  { id: "30d", rotulo: "30 dias" },
  { id: "tudo", rotulo: "Tudo" },
  { id: "personalizado", rotulo: "Escolher datas" },
];

function Pilula({ ativo, aoClicar, children }: { ativo: boolean; aoClicar: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      onClick={aoClicar}
      className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
        ativo ? "border-marca-600 bg-marca-600 text-white" : "border-stone-300 bg-white text-stone-600 hover:bg-stone-100"
      }`}
    >
      {children}
    </button>
  );
}

/** Busca de criança para filtrar o histórico. */
function EscolherCrianca({ escolhida, aoEscolher }: {
  escolhida: { id: number; nome: string } | null;
  aoEscolher: (c: { id: number; nome: string } | null) => void;
}) {
  const [busca, setBusca] = useState("");
  const [opcoes, setOpcoes] = useState<Crianca[]>([]);

  useEffect(() => {
    const termo = busca.trim();
    if (termo.length < 2) {
      setOpcoes([]);
      return;
    }
    let vigente = true;
    const espera = window.setTimeout(() => {
      api.criancas({ busca: termo, ativo: "" })
        .then((p) => vigente && setOpcoes(p.results.slice(0, 8)))
        .catch(() => vigente && setOpcoes([]));
    }, 250);
    return () => {
      vigente = false;
      window.clearTimeout(espera);
    };
  }, [busca]);

  if (escolhida) {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-amarelo-100 py-1.5 pl-3 pr-1.5 text-sm font-semibold text-amarelo-700">
        <Icone nome="crianca" className="h-4 w-4" /> {escolhida.nome}
        <button type="button" onClick={() => aoEscolher(null)} aria-label="Tirar filtro de criança" className="rounded-full px-1.5 leading-none hover:bg-amarelo-200">×</button>
      </span>
    );
  }
  return (
    <div className="relative">
      <input
        type="search"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder="Filtrar por criança (nome ou Código V)"
        aria-label="Filtrar por criança"
        className="w-72 max-w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200"
      />
      {opcoes.length > 0 && (
        <ul className="absolute z-20 mt-1 w-72 overflow-hidden rounded-xl border border-borda bg-white shadow-lg">
          {opcoes.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => {
                  aoEscolher({ id: c.id, nome: c.nome });
                  setBusca("");
                }}
                className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-marca-50"
              >
                <span className="truncate">{c.nome}</span>
                <span className="shrink-0 text-stone-500">{c.codigo_v}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Registro({ reg, usuarios, aberto, aoAlternar, aoFiltrarCrianca, aoFiltrarUsuario }: {
  reg: RegistroAuditoria;
  usuarios: Record<number, string>;
  aberto: boolean;
  aoAlternar: () => void;
  aoFiltrarCrianca: (c: { id: number; nome: string }) => void;
  aoFiltrarUsuario: (id: number) => void;
}) {
  const nomes: NomesConhecidos = {
    criancas: reg.crianca_id && reg.crianca_nome ? { [reg.crianca_id]: reg.crianca_nome } : {},
    usuarios: reg.usuario_id && reg.usuario_nome ? { ...usuarios, [reg.usuario_id]: reg.usuario_nome } : usuarios,
  };
  const atividade = descreverAtividade(reg, nomes);
  const detalhe = reg.tabela === "turma" && reg.sala_nome ? `${reg.sala_nome} · ${atividade.detalhe}` : atividade.detalhe;
  const cor = COR_ACAO[reg.acao];
  const mudancas = aberto ? diferencas(reg, { crianca_nome: reg.crianca_nome, sala_nome: reg.sala_nome, usuarios }) : [];

  return (
    <li className="relative pl-7">
      <span className={`absolute left-0 top-4 h-3 w-3 rounded-full ring-4 ring-fundo ${cor.ponto}`} aria-hidden="true" />
      <div className={`rounded-2xl border bg-white shadow-sm transition ${aberto ? "border-marca-200 ring-2 ring-marca-100" : "border-borda hover:shadow-md"}`}>
        <button type="button" onClick={aoAlternar} aria-expanded={aberto} className="flex w-full items-start gap-3 p-3 text-left sm:p-4">
          <span className="w-12 shrink-0 pt-0.5 text-sm font-semibold tabular-nums text-stone-500">{diaEHora(reg.data_hora).hora}</span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-bold">{atividade.titulo}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cor.selo}`}>{cor.rotulo}</span>
            </span>
            {detalhe && <span className="block truncate text-sm text-stone-600">{detalhe}</span>}
            <span className="block text-xs text-stone-500">por {atividade.por}</span>
          </span>
          <Icone nome="seta" className={`mt-1 h-5 w-5 text-stone-400 transition ${aberto ? "rotate-180" : ""}`} />
        </button>

        {aberto && (
          <div className="space-y-3 border-t border-borda px-3 pb-4 pt-3 sm:px-4">
            {mudancas.length === 0 ? (
              <p className="text-sm text-stone-500">Nenhum campo visível mudou.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-stone-500">
                      <th className="py-1 pr-3 font-semibold">Campo</th>
                      {reg.acao !== "INSERT" && <th className="py-1 pr-3 font-semibold">Antes</th>}
                      {reg.acao !== "DELETE" && <th className="py-1 font-semibold">{reg.acao === "UPDATE" ? "Depois" : "Valor"}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {mudancas.map((m) => (
                      <tr key={m.campo} className="border-t border-borda align-top">
                        <td className="py-1.5 pr-3 font-medium text-stone-700">{m.rotulo}</td>
                        {m.antes !== null && (
                          <td className={`py-1.5 pr-3 ${reg.acao === "UPDATE" ? "text-marca-700 line-through decoration-marca-300" : ""}`}>{m.antes}</td>
                        )}
                        {m.depois !== null && (
                          <td className={`py-1.5 ${reg.acao === "UPDATE" ? "font-semibold text-green-800" : ""}`}>{m.depois}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap gap-2 text-sm">
              {reg.crianca_id && reg.crianca_nome && (
                <button type="button" onClick={() => aoFiltrarCrianca({ id: reg.crianca_id!, nome: reg.crianca_nome! })}
                  className="rounded-xl border border-stone-300 px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-100">
                  Ver tudo de {reg.crianca_nome}
                </button>
              )}
              {reg.usuario_id && (
                <button type="button" onClick={() => aoFiltrarUsuario(reg.usuario_id!)}
                  className="rounded-xl border border-stone-300 px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-100">
                  Ver tudo de {atividade.por}
                </button>
              )}
              <span className="self-center text-xs text-stone-400">Registro #{reg.id}</span>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

export default function TelaHistorico() {
  const hoje = useMemo(() => hojeEmFortaleza(), []);
  const [periodo, setPeriodo] = useState<Periodo>("7d");
  const [datas, setDatas] = useState(intervaloDoPeriodo("7d", hoje));
  const [tipo, setTipo] = useState<string | null>(null);
  const [acao, setAcao] = useState<Acao | null>(null);
  const [usuario, setUsuario] = useState<number | null>(null);
  const [crianca, setCrianca] = useState<{ id: number; nome: string } | null>(null);
  const [acessos, setAcessos] = useState<Acesso[]>([]);
  const [registros, setRegistros] = useState<RegistroAuditoria[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [temMais, setTemMais] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [aberto, setAberto] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    api.acessos().then(setAcessos).catch(() => setAcessos([]));
  }, []);

  const usuarios = useMemo(() => Object.fromEntries(acessos.map((a) => [a.id, a.nome])) as Record<number, string>, [acessos]);
  const filtro: FiltroHistorico = { tipo, acao, usuario, crianca: crianca?.id ?? null, de: datas.de, ate: datas.ate, pagina };
  const consulta = parametrosDoFiltro(filtro);

  useEffect(() => {
    let vigente = true;
    setCarregando(true);
    setErro(null);
    api.historico(consulta)
      .then((p) => {
        if (!vigente) return;
        setRegistros((atual) => (pagina > 1 && atual ? [...atual, ...p.results] : p.results));
        setTotal(p.count);
        setTemMais(p.next !== null);
      })
      .catch((e: unknown) => vigente && setErro(textoDoErro(e)))
      .finally(() => vigente && setCarregando(false));
    return () => {
      vigente = false;
    };
  }, [consulta, pagina]);

  /** Qualquer mudança de filtro volta para a primeira página. */
  function mudar(acaoDoFiltro: () => void) {
    acaoDoFiltro();
    setPagina(1);
    setAberto(null);
  }

  const grupos = useMemo(() => agruparPorDia(registros ?? [], hoje), [registros, hoje]);
  const filtrosAtivos = Number(tipo !== null) + Number(acao !== null) + Number(usuario !== null) + Number(crianca !== null);

  return (
    <div className="space-y-4">
      <Cabecalho eyebrow="Transparência" titulo="Histórico e auditoria" subtitulo="Tudo o que foi incluído, alterado ou excluído, por quem e quando." />

      <section className="space-y-3 rounded-2xl border border-borda bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm font-semibold text-stone-500">Período</span>
          {PERIODOS.map((p) => (
            <Pilula key={p.id} ativo={periodo === p.id} aoClicar={() => mudar(() => {
              setPeriodo(p.id);
              if (p.id !== "personalizado") setDatas(intervaloDoPeriodo(p.id, hoje));
            })}>
              {p.rotulo}
            </Pilula>
          ))}
          {periodo === "personalizado" && (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              <input type="date" value={datas.de} max={datas.ate || hoje} aria-label="Data inicial"
                onChange={(e) => mudar(() => setDatas({ ...datas, de: e.target.value }))}
                className="rounded-xl border border-stone-300 bg-white px-2 py-1.5" />
              até
              <input type="date" value={datas.ate} min={datas.de} max={hoje} aria-label="Data final"
                onChange={(e) => mudar(() => setDatas({ ...datas, ate: e.target.value }))}
                className="rounded-xl border border-stone-300 bg-white px-2 py-1.5" />
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm font-semibold text-stone-500">Assunto</span>
          <Pilula ativo={tipo === null} aoClicar={() => mudar(() => setTipo(null))}>Tudo</Pilula>
          {TIPOS.map((t) => (
            <Pilula key={t.id} ativo={tipo === t.id} aoClicar={() => mudar(() => setTipo(tipo === t.id ? null : t.id))}>{t.rotulo}</Pilula>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm font-semibold text-stone-500">Ação</span>
          {ACOES.map((a) => (
            <Pilula key={a.id} ativo={acao === a.id} aoClicar={() => mudar(() => setAcao(acao === a.id ? null : a.id))}>
              <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${COR_ACAO[a.id].ponto}`} />{a.rotulo}
            </Pilula>
          ))}
          <select
            value={usuario ?? ""}
            onChange={(e) => mudar(() => setUsuario(e.target.value ? Number(e.target.value) : null))}
            aria-label="Quem fez"
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-marca-600 focus:outline-none"
          >
            <option value="">Qualquer pessoa</option>
            {acessos.map((a) => <option key={a.id} value={a.id}>{a.nome}{a.ativo ? "" : " (inativo)"}</option>)}
          </select>
          <EscolherCrianca escolhida={crianca} aoEscolher={(c) => mudar(() => setCrianca(c))} />
          {filtrosAtivos > 0 && (
            <button type="button" onClick={() => mudar(() => { setTipo(null); setAcao(null); setUsuario(null); setCrianca(null); })}
              className="text-sm font-semibold text-marca-600 hover:underline">
              Limpar filtros ({filtrosAtivos})
            </button>
          )}
        </div>
      </section>

      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}

      {registros === null ? (
        <p className="text-stone-500">Carregando histórico...</p>
      ) : registros.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amarelo-100 text-amarelo-700">
            <Icone nome="historico" className="h-7 w-7" />
          </span>
          <p className="text-lg font-extrabold">Nada registrado aqui</p>
          <p className="text-stone-500">Mude o período ou tire algum filtro.</p>
        </section>
      ) : (
        <>
          <p className="text-sm text-stone-500" aria-live="polite">
            {total === 1 ? "1 registro" : `${total.toLocaleString("pt-BR")} registros`}
            {carregando && " · atualizando..."}
          </p>
          <div className="space-y-6">
            {grupos.map((g) => (
              <section key={g.dia}>
                <h2 className="sticky top-0 z-10 mb-2 inline-block rounded-full bg-fundo/90 px-3 py-1 text-sm font-extrabold text-stone-700 backdrop-blur">
                  {g.rotulo} <span className="font-semibold text-stone-400">· {g.itens.length}</span>
                </h2>
                <ol className="relative space-y-2 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-0.5 before:bg-borda">
                  {g.itens.map((r) => (
                    <Registro
                      key={r.id}
                      reg={r}
                      usuarios={usuarios}
                      aberto={aberto === r.id}
                      aoAlternar={() => setAberto(aberto === r.id ? null : r.id)}
                      aoFiltrarCrianca={(c) => mudar(() => setCrianca(c))}
                      aoFiltrarUsuario={(id) => mudar(() => setUsuario(id))}
                    />
                  ))}
                </ol>
              </section>
            ))}
          </div>
          {temMais && (
            <div className="flex justify-center">
              <button type="button" disabled={carregando} onClick={() => setPagina(pagina + 1)}
                className="rounded-xl border border-stone-300 bg-white px-5 py-2.5 font-semibold text-stone-700 shadow-sm hover:bg-stone-100 disabled:opacity-50">
                {carregando ? "Carregando..." : `Carregar mais (${registros.length} de ${total})`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
