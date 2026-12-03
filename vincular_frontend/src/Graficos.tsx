// Gráficos do painel de relatórios, feitos à mão em SVG/HTML (sem biblioteca).
// Regras: um só eixo, ordem fixa das situações, 2px de respiro entre fatias,
// pontas arredondadas de 4px, texto sempre na cor de texto (nunca na cor da série).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import {
  DIAS_CURTOS,
  FAIXAS_CALOR,
  SITUACOES_GRAFICO,
  faixaDeCalor,
  indicesDeRotulo,
  marcasDoEixo,
  numero,
  pct,
  rotuloPeriodo,
  rotuloPeriodoLongo,
} from "./relatorios.ts";
import type { Agrupar, Contagens } from "./relatorios.ts";

const GAP = 2;

/* ------------------------------------------------------------------ infraestrutura */

/** Largura atual de um elemento (acompanha o redimensionamento). */
export function useLargura<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setLargura(el.clientWidth);
    const obs = new ResizeObserver(([e]) => setLargura(Math.floor(e.contentRect.width)));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return [ref, largura];
}

interface EstadoDica {
  x: number;
  y: number;
  conteudo: ReactNode;
}

/** Dica flutuante presa ao cartão do gráfico. */
export function useDica() {
  const area = useRef<HTMLDivElement>(null);
  const [dica, setDica] = useState<EstadoDica | null>(null);
  const mostrar = useCallback((e: { clientX: number; clientY: number }, conteudo: ReactNode) => {
    const r = area.current?.getBoundingClientRect();
    if (!r) return;
    setDica({ x: e.clientX - r.left, y: e.clientY - r.top, conteudo });
  }, []);
  const esconder = useCallback(() => setDica(null), []);
  return { area, dica, mostrar, esconder };
}

export function Dica({ dica, largura }: { dica: EstadoDica | null; largura: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tam, setTam] = useState({ w: 200, h: 120, alturaArea: 0 });
  useEffect(() => {
    const el = ref.current;
    if (el) setTam({ w: el.offsetWidth, h: el.offsetHeight, alturaArea: el.parentElement?.clientHeight ?? 0 });
  }, [dica?.conteudo]);
  if (!dica) return null;
  const w = tam.w;
  // Abaixo do cursor; se passar do fim do gráfico, sobe.
  const topo = tam.alturaArea && dica.y - 12 + tam.h > tam.alturaArea ? Math.max(0, tam.alturaArea - tam.h) : Math.max(0, dica.y - 12);
  // À direita do cursor; se não couber, à esquerda.
  const esquerda = dica.x + 16 + w > largura ? Math.max(0, dica.x - 16 - w) : dica.x + 16;
  return (
    <div
      ref={ref}
      role="tooltip"
      className="pointer-events-none absolute z-20 min-w-44 rounded-xl border border-borda bg-white px-3 py-2 text-sm shadow-lg"
      style={{ left: esquerda, top: topo }}
    >
      {dica.conteudo}
    </div>
  );
}

export function Amostra({ cor, className = "h-2.5 w-2.5" }: { cor: string; className?: string }) {
  return <span aria-hidden="true" className={`inline-block shrink-0 rounded-sm ${className}`} style={{ background: cor }} />;
}

/** Conteúdo padrão da dica: as quatro situações + taxa. */
export function DicaContagens({ titulo, c }: { titulo: string; c: Contagens }) {
  return (
    <div>
      <p className="mb-1 font-bold text-stone-900">{titulo}</p>
      <table className="w-full tabular-nums">
        <tbody>
          {[...SITUACOES_GRAFICO].reverse().map((s) => (
            <tr key={s.chave}>
              <td className="py-0.5 pr-3 text-stone-600">
                <span className="inline-flex items-center gap-1.5">
                  <Amostra cor={s.cor} /> {s.rotulo}
                </span>
              </td>
              <td className="text-right font-semibold text-stone-900">{numero(c[s.chave])}</td>
            </tr>
          ))}
          <tr className="border-t border-borda">
            <td className="pt-1 pr-3 text-stone-600">Taxa de presença</td>
            <td className="pt-1 text-right font-bold text-stone-900">{pct(c.taxa)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function Legenda({ className = "" }: { className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-600 ${className}`} aria-label="Legenda">
      {SITUACOES_GRAFICO.map((s) => (
        <li key={s.chave} className="inline-flex items-center gap-1.5">
          <Amostra cor={s.cor} className="h-3 w-3" /> {s.rotulo}
        </li>
      ))}
    </ul>
  );
}

/** Retângulo com só as pontas de cima (ou da direita) arredondadas. */
function caminhoPonta(x: number, y: number, w: number, h: number, r: number, direcao: "cima" | "direita"): string {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (direcao === "cima") {
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

/* ------------------------------------------------------------------ colunas empilhadas no tempo */

type Ponto = Contagens & { periodo: string };

export function ColunasEmpilhadas({ serie, agrupar }: { serie: Ponto[]; agrupar: Agrupar }) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  const { area, dica, mostrar, esconder } = useDica();
  const [ativo, setAtivo] = useState<number | null>(null);
  const altura = 260;
  const m = { t: 10, r: 8, b: 26, l: 40 };
  const pw = Math.max(0, largura - m.l - m.r);
  const ph = altura - m.t - m.b;
  const marcas = marcasDoEixo(Math.max(0, ...serie.map((p) => p.registros)));
  const topo = marcas[marcas.length - 1] || 1;
  const banda = serie.length ? pw / serie.length : 0;
  const barra = Math.max(2, Math.min(24, banda * 0.66));
  const y = (v: number) => m.t + ph - (v / topo) * ph;
  const rotulos = new Set(indicesDeRotulo(serie.length, pw, agrupar === "mes" ? 52 : 46));

  return (
    <div ref={area} className="relative" onMouseLeave={() => { esconder(); setAtivo(null); }}>
      <div ref={ref}>
        {largura > 0 && (
          <svg width={largura} height={altura} role="img" aria-label="Presenças por período, empilhadas por situação">
            {marcas.map((v) => (
              <g key={v}>
                <line x1={m.l} x2={largura - m.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--grafico-eixo)" : "var(--grafico-grade)"} strokeWidth={1} />
                <text x={m.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="fill-stone-500 text-[11px] tabular-nums">
                  {numero(v)}
                </text>
              </g>
            ))}
            {serie.map((p, i) => {
              const cx = m.l + banda * i + banda / 2;
              const x = cx - barra / 2;
              let base = y(0);
              const visiveis = SITUACOES_GRAFICO.filter((s) => p[s.chave] > 0);
              return (
                <g key={p.periodo}>
                  {ativo === i && <rect x={m.l + banda * i} y={m.t} width={banda} height={ph} className="fill-stone-100" />}
                  {visiveis.map((s, k) => {
                    const h = (p[s.chave] / topo) * ph;
                    const altoFatia = k === 0 ? h : h - GAP; // respiro de 2px entre as fatias
                    const yTopo = base - h;
                    base = yTopo;
                    if (altoFatia <= 0.5) return null;
                    const ultimo = k === visiveis.length - 1;
                    return ultimo ? (
                      <path key={s.chave} d={caminhoPonta(x, yTopo, barra, altoFatia, 4, "cima")} fill={s.cor} />
                    ) : (
                      <rect key={s.chave} x={x} y={yTopo} width={barra} height={altoFatia} fill={s.cor} />
                    );
                  })}
                  {rotulos.has(i) && (
                    <text x={cx} y={altura - 8} textAnchor="middle" className="fill-stone-500 text-[11px]">
                      {rotuloPeriodo(p.periodo, agrupar)}
                    </text>
                  )}
                  {/* Área de toque maior que a barra */}
                  <rect
                    x={m.l + banda * i}
                    y={m.t}
                    width={Math.max(banda, 1)}
                    height={ph}
                    fill="transparent"
                    onMouseMove={(e) => {
                      setAtivo(i);
                      mostrar(e, <DicaContagens titulo={rotuloPeriodoLongo(p.periodo, agrupar)} c={p} />);
                    }}
                  />
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <Dica dica={dica} largura={largura} />
    </div>
  );
}

/* ------------------------------------------------------------------ linha da taxa de presença */

export function LinhaTaxa({ serie, agrupar, limite }: { serie: Ponto[]; agrupar: Agrupar; limite: number }) {
  const [ref, largura] = useLargura<HTMLDivElement>();
  const { area, dica, mostrar, esconder } = useDica();
  const [ativo, setAtivo] = useState<number | null>(null);
  const altura = 220;
  const m = { t: 14, r: 44, b: 26, l: 40 };
  const pw = Math.max(0, largura - m.l - m.r);
  const ph = altura - m.t - m.b;
  const n = serie.length;
  const x = (i: number) => m.l + (n <= 1 ? pw / 2 : (i / (n - 1)) * pw);
  const y = (v: number) => m.t + ph - (v / 100) * ph;
  const rotulos = new Set(indicesDeRotulo(n, pw, agrupar === "mes" ? 52 : 46));

  // Trechos contínuos (períodos sem aula quebram a linha).
  const trechos: { i: number; v: number }[][] = [];
  let atual: { i: number; v: number }[] = [];
  serie.forEach((p, i) => {
    if (p.taxa === null) {
      if (atual.length) trechos.push(atual);
      atual = [];
    } else atual.push({ i, v: p.taxa });
  });
  if (atual.length) trechos.push(atual);
  const ultimo = [...serie.keys()].reverse().find((i) => serie[i].taxa !== null);

  function aoMover(e: React.MouseEvent<SVGRectElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - r.left) / Math.max(1, r.width);
    const i = Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1))));
    setAtivo(i);
    mostrar(e, <DicaContagens titulo={rotuloPeriodoLongo(serie[i].periodo, agrupar)} c={serie[i]} />);
  }

  return (
    <div ref={area} className="relative" onMouseLeave={() => { esconder(); setAtivo(null); }}>
      <div ref={ref}>
        {largura > 0 && (
          <svg width={largura} height={altura} role="img" aria-label="Taxa de presença por período">
            {[0, 25, 50, 75, 100].map((v) => (
              <g key={v}>
                <line x1={m.l} x2={largura - m.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? "var(--grafico-eixo)" : "var(--grafico-grade)"} />
                <text x={m.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="fill-stone-500 text-[11px] tabular-nums">{v}%</text>
              </g>
            ))}
            {/* Limite de atenção */}
            <line x1={m.l} x2={largura - m.r} y1={y(limite)} y2={y(limite)} stroke="var(--grafico-eixo)" strokeDasharray="4 4" />
            <text x={m.l + 4} y={y(limite) - 5} className="fill-stone-500 text-[11px]">limite de atenção ({limite}%)</text>

            {trechos.map((t) => (
              <g key={t[0].i}>
                <path
                  d={`M${x(t[0].i)},${y(0)}${t.map((p) => `L${x(p.i)},${y(p.v)}`).join("")}L${x(t[t.length - 1].i)},${y(0)}Z`}
                  fill="var(--serie-presente)"
                  opacity={0.1}
                />
                <path
                  d={t.map((p, k) => `${k ? "L" : "M"}${x(p.i)},${y(p.v)}`).join("")}
                  fill="none"
                  stroke="var(--serie-presente)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {t.length === 1 && <circle cx={x(t[0].i)} cy={y(t[0].v)} r={3} fill="var(--serie-presente)" />}
              </g>
            ))}
            {serie.map((p, i) =>
              rotulos.has(i) ? (
                <text key={p.periodo} x={x(i)} y={altura - 8} textAnchor="middle" className="fill-stone-500 text-[11px]">
                  {rotuloPeriodo(p.periodo, agrupar)}
                </text>
              ) : null,
            )}
            {/* Rótulo direto só no último ponto */}
            {ultimo !== undefined && ativo === null && (
              <text x={x(ultimo) + 8} y={y(serie[ultimo].taxa ?? 0)} dy="0.32em" className="fill-stone-800 text-[12px] font-bold tabular-nums">
                {Math.round(serie[ultimo].taxa ?? 0)}%
              </text>
            )}
            {ativo !== null && (
              <g pointerEvents="none">
                <line x1={x(ativo)} x2={x(ativo)} y1={m.t} y2={y(0)} stroke="var(--grafico-eixo)" />
                {serie[ativo].taxa !== null && (
                  <circle cx={x(ativo)} cy={y(serie[ativo].taxa ?? 0)} r={5} fill="var(--serie-presente)" stroke="var(--color-superficie)" strokeWidth={2} />
                )}
              </g>
            )}
            <rect x={m.l} y={m.t} width={pw} height={ph} fill="transparent" onMouseMove={aoMover} />
          </svg>
        )}
      </div>
      <Dica dica={dica} largura={largura} />
    </div>
  );
}

/* ------------------------------------------------------------------ barra segmentada (composição) */

export function BarraComposicao({ c, alta = false }: { c: Contagens; alta?: boolean }) {
  const total = c.registros || 1;
  const visiveis = SITUACOES_GRAFICO.filter((s) => c[s.chave] > 0);
  return (
    <div className={`flex w-full overflow-hidden rounded-[4px] ${alta ? "h-7" : "h-4"}`} style={{ gap: GAP }}>
      {c.registros === 0 ? (
        <div className="h-full w-full bg-stone-100" />
      ) : (
        visiveis.map((s) => (
          <div key={s.chave} className="h-full min-w-[3px]" style={{ background: s.cor, flexGrow: c[s.chave] / total, flexBasis: 0 }} />
        ))
      )}
    </div>
  );
}

/** Linhas com barra 100% empilhada + taxa (salas, horários, dias da semana). */
export function Barras100({ linhas, aoEscolher, ativo, limite }: {
  linhas: { chave: string | number; rotulo: string; detalhe?: string; c: Contagens }[];
  aoEscolher?: (chave: string | number) => void;
  ativo?: string | number | null;
  limite?: number;
}) {
  const { area, dica, mostrar, esconder } = useDica();
  const [ref, largura] = useLargura<HTMLDivElement>();
  return (
    <div ref={area} className="relative" onMouseLeave={esconder}>
      <div ref={ref}>
        <ul className="space-y-0.5">
          {linhas.map((l) => {
            const abaixo = limite !== undefined && l.c.taxa !== null && l.c.taxa < limite;
            const conteudo = (
              <>
                <span className="min-w-0 truncate text-left text-sm font-medium text-stone-800" title={l.rotulo}>
                  {l.rotulo}
                  {l.detalhe && <span className="block text-xs font-normal text-stone-500">{l.detalhe}</span>}
                </span>
                <BarraComposicao c={l.c} />
                <span className="flex items-center justify-end gap-1 text-right text-sm font-bold tabular-nums text-stone-900">
                  {abaixo && <span className="text-xs" title="Abaixo do limite de atenção" aria-label="abaixo do limite">⚠</span>}
                  {pct(l.c.taxa, 0)}
                </span>
              </>
            );
            const classe = `grid w-full grid-cols-[minmax(0,9.5rem)_1fr_3.5rem] items-center gap-3 rounded-lg px-2 py-1.5 sm:grid-cols-[minmax(0,10rem)_1fr_3.75rem] ${
              ativo === l.chave ? "bg-marca-50 ring-1 ring-marca-200" : "hover:bg-stone-50"
            }`;
            const eventos = {
              onMouseMove: (e: React.MouseEvent) => mostrar(e, <DicaContagens titulo={l.rotulo} c={l.c} />),
            };
            return (
              <li key={l.chave}>
                {aoEscolher ? (
                  <button type="button" className={classe} onClick={() => aoEscolher(l.chave)} {...eventos} aria-pressed={ativo === l.chave}>
                    {conteudo}
                  </button>
                ) : (
                  <div className={classe} {...eventos}>{conteudo}</div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <Dica dica={dica} largura={largura} />
    </div>
  );
}

/* ------------------------------------------------------------------ mapa de calor sala × dia */

export function MapaCalor({ salas, celulas, aoEscolher }: {
  salas: { sala: number; nome: string }[];
  celulas: (Contagens & { sala: number; dia_semana: number })[];
  aoEscolher?: (sala: number) => void;
}) {
  const { area, dica, mostrar, esconder } = useDica();
  const [ref, largura] = useLargura<HTMLDivElement>();
  const dias = [...new Set([1, 2, 3, 4, 5, ...celulas.map((c) => c.dia_semana)])].sort();
  const porChave = new Map(celulas.map((c) => [`${c.sala}-${c.dia_semana}`, c]));
  return (
    <div ref={area} className="relative" onMouseLeave={esconder}>
      <div ref={ref} className="overflow-x-auto">
        <table className="w-full border-separate text-sm" style={{ borderSpacing: GAP }}>
          <thead>
            <tr>
              <th className="sr-only">Sala</th>
              {dias.map((d) => (
                <th key={d} className="pb-1 text-center text-xs font-semibold text-stone-500">{DIAS_CURTOS[d]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {salas.map((s) => (
              <tr key={s.sala}>
                <th scope="row" className="max-w-[11rem] truncate pr-2 text-left font-medium text-stone-800">
                  {aoEscolher ? (
                    <button type="button" onClick={() => aoEscolher(s.sala)} className="max-w-full truncate hover:underline" title={s.nome}>
                      {s.nome}
                    </button>
                  ) : (
                    s.nome
                  )}
                </th>
                {dias.map((d) => {
                  const c = porChave.get(`${s.sala}-${d}`);
                  const faixa = faixaDeCalor(c?.taxa ?? null);
                  return (
                    <td
                      key={d}
                      className={`h-9 min-w-12 rounded-[4px] text-center text-xs font-bold tabular-nums ${faixa ? "" : "bg-stone-50 text-stone-400"}`}
                      style={faixa ? { background: `var(--seq-${faixa})`, color: `var(--seq-t-${faixa})` } : undefined}
                      onMouseMove={(e) =>
                        mostrar(e, c ? <DicaContagens titulo={`${s.nome} · ${DIAS_CURTOS[d]}`} c={c} /> : <p>{s.nome} · {DIAS_CURTOS[d]}: sem aula registrada</p>)
                      }
                    >
                      {c?.taxa != null ? `${Math.round(c.taxa)}%` : "–"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-stone-600" aria-label="Escala de cores">
        <span>Taxa de presença:</span>
        {[1, 2, 3, 4, 5].map((f) => (
          <span key={f} className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-5 rounded-sm" style={{ background: `var(--seq-${f})` }} />
            {f === 1 ? `< ${FAIXAS_CALOR[0]}%` : f === 5 ? `≥ ${FAIXAS_CALOR[3]}%` : `${FAIXAS_CALOR[f - 2]}–${FAIXAS_CALOR[f - 1]}%`}
          </span>
        ))}
      </div>
      <Dica dica={dica} largura={largura} />
    </div>
  );
}

/* ------------------------------------------------------------------ tabela-gêmea de cada gráfico */

export function TabelaContagens({ titulo, linhas }: { titulo: string; linhas: { chave: string | number; rotulo: string; c: Contagens }[] }) {
  return (
    <div className="max-h-80 overflow-auto rounded-xl border border-borda">
      <table className="w-full text-sm tabular-nums">
        <thead className="sticky top-0 bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">{titulo}</th>
            {SITUACOES_GRAFICO.map((s) => (
              <th key={s.chave} className="px-3 py-2 text-right font-semibold">{s.rotulo}</th>
            ))}
            <th className="px-3 py-2 text-right font-semibold">Registros</th>
            <th className="px-3 py-2 text-right font-semibold">Taxa</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borda">
          {linhas.map((l) => (
            <tr key={l.chave}>
              <td className="px-3 py-1.5 text-stone-800">{l.rotulo}</td>
              {SITUACOES_GRAFICO.map((s) => (
                <td key={s.chave} className="px-3 py-1.5 text-right text-stone-700">{numero(l.c[s.chave])}</td>
              ))}
              <td className="px-3 py-1.5 text-right text-stone-700">{numero(l.c.registros)}</td>
              <td className="px-3 py-1.5 text-right font-bold text-stone-900">{pct(l.c.taxa)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
