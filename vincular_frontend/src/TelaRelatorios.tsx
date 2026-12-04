import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { api, textoDoErro } from "./api.ts";
import { hojeISO } from "./calendario.ts";
import { formatarDataBR } from "./criancaForm.ts";
import {
  Barras100,
  BarraComposicao,
  ColunasEmpilhadas,
  Legenda,
  LinhaTaxa,
  MapaCalor,
  TabelaContagens,
  Amostra,
} from "./Graficos.tsx";
import Icone from "./Icones.tsx";
import { Cabecalho } from "./Layout.tsx";
import {
  DIAS_CURTOS,
  imprimirNoTemaClaro,
  linkWhatsApp,
  mensagemBuscaAtiva,
  telefoneParaLigar,
  PRESETS,
  SITUACOES_GRAFICO,
  agrupamentoSugerido,
  diasNoIntervalo,
  numero,
  pct,
  periodoDoPreset,
  rotuloPeriodoLongo,
  variacao,
} from "./relatorios.ts";
import type { Agrupar, BuscaAtiva, ChaveSituacao, Horario, Preset, Relatorio } from "./relatorios.ts";
import { Aviso } from "./ui.tsx";

const HORARIOS: { valor: Horario; rotulo: string }[] = [
  { valor: "", rotulo: "Todos" },
  { valor: "D1", rotulo: "1º horário" },
  { valor: "D2", rotulo: "2º horário" },
];
const AGRUPAMENTOS: { valor: Agrupar; rotulo: string }[] = [
  { valor: "dia", rotulo: "Dia" },
  { valor: "semana", rotulo: "Semana" },
  { valor: "mes", rotulo: "Mês" },
];
const NOME_HORARIO: Record<string, string> = { D1: "1º horário (13:30–15h)", D2: "2º horário (15:30–17h)" };

/* ------------------------------------------------------------------ peças de interface */

function Segmentado<T extends string>({ rotulo, opcoes, valor, aoMudar }: {
  rotulo: string;
  opcoes: { valor: T; rotulo: string }[];
  valor: T;
  aoMudar: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="flex flex-wrap rounded-xl bg-stone-100 p-1 text-sm">
      {opcoes.map((o) => (
        <button
          key={o.valor}
          type="button"
          role="radio"
          aria-checked={valor === o.valor}
          onClick={() => aoMudar(o.valor)}
          className={`min-h-8 rounded-lg px-3 py-1 font-semibold transition ${
            valor === o.valor ? "bg-white text-marca-700 shadow-sm" : "text-stone-600 hover:text-stone-900"
          }`}
        >
          {o.rotulo}
        </button>
      ))}
    </div>
  );
}

function Rotulo({ children }: { children: ReactNode }) {
  return <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-stone-500">{children}</span>;
}

/** Cartão de gráfico com alternância para a tabela. */
function Painel({ titulo, subtitulo, children, tabela, acoes, className = "" }: {
  titulo: string;
  subtitulo?: string;
  children: ReactNode;
  tabela?: ReactNode;
  acoes?: ReactNode;
  className?: string;
}) {
  const [verTabela, setVerTabela] = useState(false);
  return (
    <section className={`rounded-2xl border border-borda bg-white p-5 shadow-sm ${className}`}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-stone-900">{titulo}</h2>
          {subtitulo && <p className="text-sm text-stone-500">{subtitulo}</p>}
        </div>
        <div className="flex items-center gap-2">
          {acoes}
          {tabela && (
            <button
              type="button"
              onClick={() => setVerTabela((v) => !v)}
              className="print:hidden rounded-lg border border-borda px-2.5 py-1 text-xs font-semibold text-stone-600 hover:bg-stone-50"
            >
              {verTabela ? "Ver gráfico" : "Ver tabela"}
            </button>
          )}
        </div>
      </header>
      {verTabela ? tabela : children}
    </section>
  );
}

function Variacao({ valor, unidade, menorEhMelhor = false }: { valor: number | null; unidade: "p.p." | "%"; menorEhMelhor?: boolean }) {
  if (valor === null) return <span className="text-stone-500">sem comparação</span>;
  if (valor === 0) return <span className="text-stone-500">= igual ao período anterior</span>;
  const bom = menorEhMelhor ? valor < 0 : valor > 0;
  return (
    <span className={`font-semibold ${bom ? "text-green-700" : "text-red-700"}`}>
      {valor > 0 ? "▲" : "▼"} {Math.abs(valor).toLocaleString("pt-BR")} {unidade}
      <span className="font-normal text-stone-500"> vs anterior</span>
    </span>
  );
}

function Indicador({ rotulo, valor, cor, rodape }: { rotulo: string; valor: string; cor?: string; rodape: ReactNode }) {
  return (
    <div className="rounded-2xl border border-borda bg-white p-4 shadow-sm">
      <p className="flex items-center gap-1.5 text-sm font-medium text-stone-600">
        {cor && <Amostra cor={cor} className="h-3 w-3" />}
        {rotulo}
      </p>
      <p className="mt-1 text-3xl font-extrabold tabular-nums text-stone-900">{valor}</p>
      <p className="mt-1 text-xs">{rodape}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ tela */

export default function TelaRelatorios() {
  const hoje = hojeISO();
  const [preset, setPreset] = useState<Preset>("30d");
  const [intervalo, setIntervalo] = useState(() => periodoDoPreset("30d", hoje));
  const [sala, setSala] = useState<number | null>(null);
  const [horario, setHorario] = useState<Horario>("");
  const [distrito, setDistrito] = useState("");
  const [agrupar, setAgrupar] = useState<Agrupar>("dia");
  const [dados, setDados] = useState<Relatorio | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [minimo, setMinimo] = useState(3);
  const [baixando, setBaixando] = useState(false);
  const pedido = useRef(0);

  const intervaloValido = intervalo.de && intervalo.ate && intervalo.de <= intervalo.ate && diasNoIntervalo(intervalo.de, intervalo.ate) <= 731;

  useEffect(() => {
    if (!intervaloValido) return;
    pedido.current += 1;
    const numeroPedido = pedido.current;
    setCarregando(true);
    api
      .relatorioPresencas({ ...intervalo, sala, horario, agrupar, distrito })
      .then((r) => {
        if (numeroPedido !== pedido.current) return;
        setDados(r);
        setErro(null);
      })
      .catch((e: unknown) => {
        if (numeroPedido === pedido.current) setErro(textoDoErro(e));
      })
      .finally(() => {
        if (numeroPedido === pedido.current) setCarregando(false);
      });
  }, [intervalo, sala, horario, agrupar, distrito, intervaloValido]);

  function escolherPreset(p: Preset) {
    setPreset(p);
    if (p === "personalizado") return;
    const novo = periodoDoPreset(p, hoje);
    setIntervalo(novo);
    setAgrupar(agrupamentoSugerido(novo.de, novo.ate));
  }

  function mudarData(campo: "de" | "ate", valor: string) {
    const novo = { ...intervalo, [campo]: valor };
    setIntervalo(novo);
    if (novo.de && novo.ate && novo.de <= novo.ate) setAgrupar(agrupamentoSugerido(novo.de, novo.ate));
  }

  const alternarSala = (id: number) => setSala((atual) => (atual === id ? null : id));
  const nomeSala = dados?.salas.find((s) => s.id === sala)?.nome;
  const nomeDistrito = dados?.distritos.find((d) => d.valor === distrito)?.nome ?? distrito;

  async function baixarExcel() {
    setBaixando(true);
    try {
      await api.baixarRelatorioExcel({ ...intervalo, sala, horario, agrupar, distrito, minimo });
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setBaixando(false);
    }
  }

  const botao = "inline-flex items-center gap-2 rounded-xl border border-borda bg-white px-4 py-2 text-sm font-semibold text-stone-700 shadow-sm hover:bg-stone-50 disabled:opacity-50";

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-4">
        <Cabecalho
          eyebrow="Relatórios"
          titulo="Painel de presenças"
          subtitulo="Frequência das crianças por dia, semana e mês — no geral, por sala e por horário."
        />
        <div className="mb-6 flex gap-2 print:hidden">
          <button type="button" className={botao} disabled={!dados || !intervaloValido || baixando} onClick={() => void baixarExcel()}>
            ⬇ {baixando ? "Gerando..." : "Baixar Excel"}
          </button>
          <button type="button" className={botao} disabled={!dados} onClick={imprimirNoTemaClaro}>
            🖨 Imprimir / PDF
          </button>
        </div>
      </div>

      {/* No papel, os filtros viram uma linha de texto */}
      {dados && (
        <p className="mb-4 hidden text-sm text-stone-700 print:block">
          <strong>Período:</strong> {formatarDataBR(dados.filtro.de)} a {formatarDataBR(dados.filtro.ate)} ·{" "}
          <strong>Sala:</strong> {nomeSala ?? "Todas"} · <strong>Horário:</strong> {horario ? NOME_HORARIO[horario] : "Todos"} ·{" "}
          <strong>Distrito:</strong> {distrito ? nomeDistrito : "Todos"} ·{" "}
          <strong>Gerado em:</strong> {new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
        </p>
      )}

      {/* Filtros: uma linha só, acima de tudo */}
      <div className="print:hidden sticky top-0 z-30 -mx-1 mb-6 rounded-2xl border border-borda bg-white/95 p-4 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <div>
            <Rotulo>Período</Rotulo>
            <Segmentado rotulo="Período" opcoes={PRESETS} valor={preset} aoMudar={escolherPreset} />
          </div>
          {preset === "personalizado" && (
            <div className="flex items-end gap-2">
              <label>
                <Rotulo>De</Rotulo>
                <input type="date" value={intervalo.de} max={intervalo.ate || hoje} onChange={(e) => mudarData("de", e.target.value)}
                  className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm" />
              </label>
              <label>
                <Rotulo>Até</Rotulo>
                <input type="date" value={intervalo.ate} min={intervalo.de} max={hoje} onChange={(e) => mudarData("ate", e.target.value)}
                  className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm" />
              </label>
            </div>
          )}
          <label className="min-w-48">
            <Rotulo>Sala</Rotulo>
            <select
              value={sala ?? ""}
              onChange={(e) => setSala(e.target.value ? Number(e.target.value) : null)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">Todas as salas</option>
              {dados?.salas.map((s) => (
                <option key={s.id} value={s.id}>{s.nome}</option>
              ))}
            </select>
          </label>
          <label className="min-w-36">
            <Rotulo>Distrito</Rotulo>
            <select
              value={distrito}
              onChange={(e) => setDistrito(e.target.value)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">Todos</option>
              {dados?.distritos.map((d) => (
                <option key={d.valor} value={d.valor}>{d.nome}</option>
              ))}
            </select>
          </label>
          <div>
            <Rotulo>Horário</Rotulo>
            <Segmentado rotulo="Horário" opcoes={HORARIOS} valor={horario} aoMudar={setHorario} />
          </div>
          <div>
            <Rotulo>Agrupar por</Rotulo>
            <Segmentado rotulo="Agrupar por" opcoes={AGRUPAMENTOS} valor={agrupar} aoMudar={setAgrupar} />
          </div>
        </div>
        {(sala || horario || distrito) && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-stone-500">Filtrando:</span>
            {sala && (
              <button type="button" onClick={() => setSala(null)} className="rounded-full bg-marca-50 px-3 py-0.5 font-semibold text-marca-700 ring-1 ring-marca-200 hover:bg-marca-100">
                {nomeSala ?? "Sala"} ✕
              </button>
            )}
            {horario && (
              <button type="button" onClick={() => setHorario("")} className="rounded-full bg-marca-50 px-3 py-0.5 font-semibold text-marca-700 ring-1 ring-marca-200 hover:bg-marca-100">
                {NOME_HORARIO[horario]} ✕
              </button>
            )}
            {distrito && (
              <button type="button" onClick={() => setDistrito("")} className="rounded-full bg-marca-50 px-3 py-0.5 font-semibold text-marca-700 ring-1 ring-marca-200 hover:bg-marca-100">
                Distrito: {nomeDistrito} ✕
              </button>
            )}
          </div>
        )}
        {!intervaloValido && <p className="mt-2 text-sm text-red-700">Escolha um período válido (no máximo 2 anos).</p>}
      </div>

      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}

      {!dados ? (
        <p className="py-16 text-center text-stone-500">Carregando o painel...</p>
      ) : (
        <div className={`space-y-6 transition-opacity ${carregando ? "opacity-60" : ""}`} aria-busy={carregando}>
          <Conteudo
            dados={dados}
            aoEscolherSala={alternarSala}
            salaAtiva={sala}
            aoEscolherHorario={(h) => setHorario((a) => (a === h ? "" : h))}
            distritoAtivo={distrito}
            aoEscolherDistrito={(d) => setDistrito((a) => (a === d ? "" : d))}
          />
        </div>
      )}

      <SecaoBuscaAtiva
        sala={sala}
        horario={horario}
        distrito={distrito}
        onde={[nomeSala, horario ? NOME_HORARIO[horario] : null, distrito ? `distrito ${nomeDistrito}` : null].filter(Boolean).join(" · ")}
        minimo={minimo}
        aoMudarMinimo={setMinimo}
      />
    </div>
  );
}

function Conteudo({ dados, salaAtiva, aoEscolherSala, aoEscolherHorario, distritoAtivo, aoEscolherDistrito }: {
  dados: Relatorio;
  salaAtiva: number | null;
  aoEscolherSala: (id: number) => void;
  aoEscolherHorario: (h: Horario) => void;
  distritoAtivo: string;
  aoEscolherDistrito: (d: string) => void;
}) {
  const { totais, anterior, filtro } = dados;
  const agrupar = filtro.agrupar;
  const periodoTexto = `${formatarDataBR(filtro.de)} a ${formatarDataBR(filtro.ate)}`;
  const anteriorTexto = `${formatarDataBR(anterior.de)} a ${formatarDataBR(anterior.ate)}`;

  const salasOrdenadas = useMemo(() => [...dados.por_sala].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")), [dados.por_sala]);

  if (totais.registros === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-16 text-center">
        <Icone nome="relatorios" className="mx-auto mb-3 h-10 w-10 text-stone-400" />
        <p className="text-lg font-bold text-stone-800">Nenhuma presença registrada de {periodoTexto}.</p>
        <p className="mt-1 text-stone-500">Mude o período ou os filtros acima. As presenças aparecem aqui assim que forem marcadas na entrada.</p>
      </div>
    );
  }

  const indicadores: { chave: ChaveSituacao; menorEhMelhor: boolean }[] = [
    { chave: "presente", menorEhMelhor: false },
    { chave: "atrasado", menorEhMelhor: true },
    { chave: "ausente_justificada", menorEhMelhor: true },
    { chave: "ausente", menorEhMelhor: true },
  ];

  return (
    <>
      {/* Número principal + composição */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,2fr)]">
        <section className="rounded-2xl border border-borda bg-white p-6 shadow-sm">
          <p className="text-sm font-bold uppercase tracking-wide text-stone-500">Taxa de presença</p>
          <p className="mt-1 text-[56px] font-extrabold leading-none tabular-nums text-stone-900">{pct(totais.taxa)}</p>
          <p className="mt-2 text-sm">
            <Variacao valor={variacao(totais.taxa, anterior.taxa, "pp")} unidade="p.p." />
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {periodoTexto} · comparado a {anteriorTexto} ({pct(anterior.taxa)})
          </p>
          <div className="mt-5">
            <BarraComposicao c={totais} alta />
            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              {SITUACOES_GRAFICO.map((s) => (
                <li key={s.chave} className="flex items-center gap-1.5 text-stone-600">
                  <Amostra cor={s.cor} className="h-3 w-3" />
                  {s.rotulo}
                  <span className="ml-auto font-semibold tabular-nums text-stone-900">
                    {totais.registros ? Math.round((100 * totais[s.chave]) / totais.registros) : 0}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-4 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">
            <strong className="text-stone-800">{numero(totais.contadas)}</strong> de {numero(totais.registros)} registros contam como presença:
            presentes, atrasados e faltas justificadas.
          </p>
        </section>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          {indicadores.map(({ chave, menorEhMelhor }) => {
            const s = SITUACOES_GRAFICO.find((x) => x.chave === chave)!;
            return (
              <Indicador
                key={chave}
                rotulo={s.rotulo}
                cor={s.cor}
                valor={numero(totais[chave])}
                rodape={<Variacao valor={variacao(totais[chave], anterior[chave], "pct")} unidade="%" menorEhMelhor={menorEhMelhor} />}
              />
            );
          })}
          <Indicador
            rotulo="Crianças atendidas"
            valor={numero(totais.criancas_atendidas)}
            rodape={<span className="text-stone-500">de {numero(totais.criancas_matriculadas)} matriculadas hoje</span>}
          />
          <Indicador
            rotulo="Média por dia de aula"
            valor={totais.media_por_dia === null ? "–" : totais.media_por_dia.toLocaleString("pt-BR")}
            rodape={<span className="text-stone-500">presenças contadas · {numero(totais.dias_com_aula)} dias com aula</span>}
          />
        </div>
      </div>

      {dados.criancas_em_risco > 0 && (
        <a href="#criancas-atencao" className="flex items-center gap-3 rounded-2xl border border-amarelo-200 bg-amarelo-50 px-4 py-3 text-sm text-stone-800 hover:bg-amarelo-100">
          <Icone nome="alerta" className="h-5 w-5 text-amarelo-700" />
          <span>
            <strong>{dados.criancas_em_risco} {dados.criancas_em_risco === 1 ? "criança está" : "crianças estão"}</strong> com frequência abaixo de {dados.limite_risco}% neste período.
          </span>
          <span className="ml-auto font-semibold text-marca-700">Ver lista ↓</span>
        </a>
      )}

      {/* Ao longo do tempo */}
      <Painel
        titulo={`Presenças por ${agrupar === "dia" ? "dia" : agrupar === "semana" ? "semana" : "mês"}`}
        subtitulo="Registros de cada período, empilhados por situação"
        acoes={<Legenda className="hidden md:flex" />}
        tabela={
          <TabelaContagens titulo="Período" linhas={dados.serie.map((p) => ({ chave: p.periodo, rotulo: rotuloPeriodoLongo(p.periodo, agrupar), c: p }))} />
        }
      >
        <Legenda className="mb-2 md:hidden" />
        <ColunasEmpilhadas serie={dados.serie} agrupar={agrupar} />
      </Painel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Painel
          titulo="Taxa de presença ao longo do tempo"
          subtitulo="Presentes + atrasados + justificadas, sobre o total de registros"
          tabela={
            <TabelaContagens titulo="Período" linhas={dados.serie.map((p) => ({ chave: p.periodo, rotulo: rotuloPeriodoLongo(p.periodo, agrupar), c: p }))} />
          }
        >
          <LinhaTaxa serie={dados.serie} agrupar={agrupar} limite={dados.limite_risco} />
        </Painel>

        <Painel
          titulo="Por horário"
          subtitulo="Clique para filtrar"
          tabela={<TabelaContagens titulo="Horário" linhas={dados.por_horario.map((h) => ({ chave: h.horario, rotulo: NOME_HORARIO[h.horario] ?? h.horario, c: h }))} />}
        >
          <div className="space-y-4">
            {dados.por_horario.map((h) => (
              <button
                key={h.horario}
                type="button"
                onClick={() => aoEscolherHorario(h.horario as Horario)}
                className="block w-full rounded-xl border border-borda p-3 text-left hover:bg-stone-50"
              >
                <div className="mb-2 flex items-baseline justify-between">
                  <span className="font-bold text-stone-800">{NOME_HORARIO[h.horario] ?? h.horario}</span>
                  <span className="text-2xl font-extrabold tabular-nums text-stone-900">{pct(h.taxa, 0)}</span>
                </div>
                <BarraComposicao c={h} />
                <p className="mt-2 text-xs text-stone-500">
                  {numero(h.registros)} registros · {numero(h.ausente)} faltas · {numero(h.atrasado)} atrasos
                </p>
              </button>
            ))}
          </div>
        </Painel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Painel
          titulo="Ranking por sala"
          subtitulo="Da maior para a menor taxa de presença · clique para filtrar"
          acoes={<Legenda className="hidden xl:flex" />}
          tabela={<TabelaContagens titulo="Sala" linhas={dados.por_sala.map((s) => ({ chave: s.sala, rotulo: s.nome, c: s }))} />}
        >
          <div className="max-h-[26rem] overflow-y-auto pr-1">
            <Barras100
              linhas={dados.por_sala.map((s) => ({ chave: s.sala, rotulo: s.nome, detalhe: `${numero(s.registros)} registros`, c: s }))}
              aoEscolher={(id) => aoEscolherSala(Number(id))}
              ativo={salaAtiva}
              limite={dados.limite_risco}
            />
          </div>
        </Painel>

        <Painel
          titulo="Sala × dia da semana"
          subtitulo="Taxa de presença em cada combinação"
          tabela={
            <TabelaContagens
              titulo="Sala · dia"
              linhas={dados.mapa_calor
                .map((c) => ({ chave: `${c.sala}-${c.dia_semana}`, rotulo: `${dados.por_sala.find((s) => s.sala === c.sala)?.nome ?? c.sala} · ${DIAS_CURTOS[c.dia_semana]}`, c }))
                .sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR"))}
            />
          }
        >
          <div className="max-h-[26rem] overflow-y-auto pr-1">
            <MapaCalor salas={salasOrdenadas} celulas={dados.mapa_calor} aoEscolher={aoEscolherSala} />
          </div>
        </Painel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
      <Painel
        titulo="Por distrito"
        subtitulo="Distrito do cadastro da criança · clique para filtrar"
        acoes={<Legenda className="hidden xl:flex" />}
        tabela={
          <TabelaContagens
            titulo="Distrito"
            linhas={dados.por_distrito.map((d) => ({ chave: d.distrito, rotulo: `${d.nome} (${numero(d.criancas)} crianças)`, c: d }))}
          />
        }
      >
        {dados.por_distrito.length === 0 ? (
          <p className="py-6 text-center text-stone-500">Sem registros.</p>
        ) : (
          <Barras100
            linhas={dados.por_distrito.map((d) => ({
              chave: d.distrito,
              rotulo: d.nome,
              detalhe: `${numero(d.criancas)} ${d.criancas === 1 ? "criança" : "crianças"} · ${numero(d.registros)} registros`,
              c: d,
            }))}
            aoEscolher={(chave) => aoEscolherDistrito(String(chave))}
            ativo={distritoAtivo || null}
            limite={dados.limite_risco}
          />
        )}
      </Painel>

      <Painel
        titulo="Por dia da semana"
        subtitulo="Em que dias as crianças mais faltam"
        tabela={<TabelaContagens titulo="Dia" linhas={dados.por_dia_semana.map((d) => ({ chave: d.dia_semana, rotulo: DIAS_CURTOS[d.dia_semana], c: d }))} />}
        acoes={<Legenda className="hidden md:flex" />}
      >
        <Barras100
          linhas={dados.por_dia_semana.map((d) => ({ chave: d.dia_semana, rotulo: DIAS_CURTOS[d.dia_semana], detalhe: `${numero(d.registros)} registros`, c: d }))}
          limite={dados.limite_risco}
        />
      </Painel>
      </div>

      <TabelaCriancas dados={dados} />
    </>
  );
}

function TabelaCriancas({ dados }: { dados: Relatorio }) {
  const limite = dados.limite_risco;
  return (
    <section id="criancas-atencao" className="scroll-mt-40 rounded-2xl border border-borda bg-white p-5 shadow-sm">
      <header className="mb-4">
        <h2 className="text-lg font-extrabold text-stone-900">Crianças que mais faltaram</h2>
        <p className="text-sm text-stone-500">
          As 20 com mais faltas no período. ⚠ marca quem está abaixo de {limite}% de frequência (com pelo menos 3 aulas).
        </p>
      </header>
      {dados.criancas.length === 0 ? (
        <p className="py-6 text-center text-stone-500">Ninguém faltou neste período.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-xs uppercase tracking-wide text-stone-500">
              <tr className="border-b border-borda">
                <th className="px-2 py-2 text-left font-semibold">Criança</th>
                {SITUACOES_GRAFICO.map((s) => (
                  <th key={s.chave} className="px-2 py-2 text-right font-semibold">{s.rotulo}</th>
                ))}
                <th className="w-48 px-2 py-2 text-left font-semibold">Frequência</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {dados.criancas.map((c) => {
                const atencao = c.registros >= 3 && c.taxa !== null && c.taxa < limite;
                return (
                  <tr key={c.crianca} className="hover:bg-stone-50">
                    <td className="px-2 py-2">
                      <span className="font-semibold text-stone-900">{c.nome}</span>
                      <span className="ml-2 text-xs text-stone-500">{c.codigo_v}</span>
                    </td>
                    {SITUACOES_GRAFICO.map((s) => (
                      <td key={s.chave} className={`px-2 py-2 text-right ${s.chave === "ausente" ? "font-bold text-stone-900" : "text-stone-700"}`}>
                        {numero(c[s.chave])}
                      </td>
                    ))}
                    <td className="px-2 py-2">
                      <div className="flex items-center gap-2">
                        <div className="w-24"><BarraComposicao c={c} /></div>
                        <span className="font-bold text-stone-900">{pct(c.taxa, 0)}</span>
                        {atencao && <span className="whitespace-nowrap rounded-full bg-amarelo-100 px-2 py-0.5 text-xs font-bold text-amarelo-700">⚠ atenção</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Quem faltou várias aulas seguidas, sem justificativa: para a coordenação ligar antes que a criança abandone. */
function SecaoBuscaAtiva({ sala, horario, distrito, onde, minimo, aoMudarMinimo }: {
  sala: number | null;
  horario: Horario;
  distrito: string;
  onde: string;
  minimo: number;
  aoMudarMinimo: (n: number) => void;
}) {
  const [busca, setBusca] = useState<BuscaAtiva | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let valido = true;
    api
      .buscaAtiva({ sala, horario, distrito, minimo })
      .then((b) => {
        if (!valido) return;
        setBusca(b);
        setErro(null);
      })
      .catch((e: unknown) => valido && setErro(textoDoErro(e)));
    return () => {
      valido = false;
    };
  }, [sala, horario, distrito, minimo]);


  return (
    <section id="busca-ativa" className="mt-6 scroll-mt-40 rounded-2xl border border-borda bg-white p-5 shadow-sm">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-stone-900">
            Busca ativa {busca && <span className="ml-1 rounded-full bg-red-50 px-2.5 py-0.5 text-sm font-bold text-red-800 ring-1 ring-red-200">{busca.total}</span>}
          </h2>
          <p className="text-sm text-stone-500">
            Crianças que faltaram às últimas {minimo} aulas ou mais, sem justificativa{onde ? ` (${onde})` : ""}. Vale ligar para a família.
            Não depende do período escolhido acima: olha sempre as aulas mais recentes.
          </p>
        </div>
        <div className="print:hidden">
          <Segmentado
            rotulo="Faltas seguidas"
            opcoes={[3, 4, 5].map((n) => ({ valor: String(n), rotulo: `${n}+ faltas` }))}
            valor={String(minimo)}
            aoMudar={(v) => aoMudarMinimo(Number(v))}
          />
        </div>
      </header>
      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      {!busca ? (
        <p className="py-6 text-center text-stone-500">Carregando...</p>
      ) : busca.criancas.length === 0 ? (
        <p className="py-6 text-center text-stone-500">Nenhuma criança com {minimo} ou mais faltas seguidas. 🎉</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wide text-stone-500">
              <tr className="border-b border-borda">
                <th className="px-2 py-2 text-left font-semibold">Criança</th>
                <th className="px-2 py-2 text-right font-semibold">Faltas seguidas</th>
                <th className="px-2 py-2 text-left font-semibold">Desde</th>
                <th className="px-2 py-2 text-left font-semibold">Última presença</th>
                <th className="px-2 py-2 text-left font-semibold">Responsável</th>
                <th className="px-2 py-2 text-left font-semibold">Contato</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {busca.criancas.map((c) => {
                const discar = telefoneParaLigar(c.telefone);
                const whatsapp = linkWhatsApp(c.telefone, mensagemBuscaAtiva(c.responsavel, c.nome));
                return (
                  <tr key={c.crianca} className="align-top hover:bg-stone-50">
                    <td className="px-2 py-2">
                      <span className="font-semibold text-stone-900">{c.nome}</span>
                      <span className="ml-2 text-xs text-stone-500">{c.codigo_v}</span>
                      {c.salas.length > 0 && <span className="block text-xs text-stone-500">{c.salas.join(" | ")}</span>}
                    </td>
                    <td className="px-2 py-2 text-right text-base font-extrabold tabular-nums text-red-800">{c.faltas_seguidas}</td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">{formatarDataBR(c.desde)}</td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">{c.ultima_presenca ? formatarDataBR(c.ultima_presenca) : <span className="text-stone-400">nenhuma</span>}</td>
                    <td className="px-2 py-2">{c.responsavel ?? <span className="text-stone-400">—</span>}</td>
                    <td className="px-2 py-2">
                      <span className="block whitespace-nowrap tabular-nums">{c.telefone ?? <span className="text-stone-400">sem telefone</span>}</span>
                      {discar && (
                        <span className="mt-1 flex gap-1.5 print:hidden">
                          <a href={`tel:${discar}`} className="rounded-lg border border-borda px-2 py-0.5 text-xs font-semibold text-stone-700 hover:bg-stone-100">📞 Ligar</a>
                          {whatsapp && (
                            <a href={whatsapp} target="_blank" rel="noreferrer" className="rounded-lg border border-green-300 bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-800 hover:bg-green-100">
                              WhatsApp
                            </a>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
