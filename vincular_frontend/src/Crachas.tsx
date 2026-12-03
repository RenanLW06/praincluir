import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { api, textoDoErro } from "./api.ts";
import { caminhoQr } from "./codigoV.ts";
import { Iniciais } from "./FormCrianca.tsx";
import Logo from "./Logo.tsx";
import { imprimirNoTemaClaro } from "./relatorios.ts";
import { Aviso, Modal } from "./ui.tsx";
import type { Crianca, Sala } from "./tipos.ts";

/** QR do Código V, desenhado em SVG (lido pela câmera ou por leitor na tela de presença). */
export function QrCodigo({ codigo, className = "h-24 w-24" }: { codigo: string; className?: string }) {
  const { lado, d } = caminhoQr(codigo);
  const margem = 2;
  return (
    <svg viewBox={`${-margem} ${-margem} ${lado + 2 * margem} ${lado + 2 * margem}`} className={className} role="img" aria-label={`QR do código ${codigo}`} shapeRendering="crispEdges">
      <rect x={-margem} y={-margem} width={lado + 2 * margem} height={lado + 2 * margem} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

function Cracha({ c }: { c: Crianca }) {
  return (
    // tamanho de cartão (85 x 54 mm): cabem 8 por folha A4.
    <li className="flex h-[54mm] w-[85mm] break-inside-avoid flex-col overflow-hidden rounded-xl border-2 border-stone-300 bg-white text-stone-900">
      <div className="flex items-center gap-2 bg-marca-600 px-3 py-1.5 text-white">
        <Logo className="h-6 w-6" />
        <span className="text-xs font-bold uppercase tracking-wide">Vincular</span>
      </div>
      <div className="flex min-h-0 flex-1 items-center gap-3 px-3 py-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Iniciais nome={c.nome} foto={c.foto} tamanho="h-12 w-12" />
          <p className="line-clamp-2 text-sm font-extrabold leading-tight">{c.nome}</p>
          <p className="text-lg font-extrabold tabular-nums tracking-wider">{c.codigo_v}</p>
          {c.salas && c.salas.length > 0 && <p className="line-clamp-2 text-[10px] leading-tight text-stone-600">{c.salas.join(" | ")}</p>}
        </div>
        <QrCodigo codigo={c.codigo_v} className="h-[30mm] w-[30mm] shrink-0" />
      </div>
    </li>
  );
}

/** Crachás com QR do Código V, uma sala por vez, prontos para imprimir e recortar. */
export default function Crachas({ aoFechar }: { aoFechar: () => void }) {
  const [salas, setSalas] = useState<Sala[]>([]);
  const [salaId, setSalaId] = useState<number | null>(null);
  const [criancas, setCriancas] = useState<Crianca[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    api.salas().then((s) => setSalas(s.filter((x) => x.ativa))).catch((e: unknown) => setErro(textoDoErro(e)));
  }, []);

  useEffect(() => {
    if (salaId === null) return;
    let valido = true;
    setCriancas(null);
    api
      .criancasDaSala(salaId)
      .then((c) => valido && setCriancas(c))
      .catch((e: unknown) => valido && setErro(textoDoErro(e)));
    return () => {
      valido = false;
    };
  }, [salaId]);

  const nomeSala = salas.find((s) => s.id === salaId)?.nome;

  return createPortal(
    <div className="so-imprimir">
      <Modal
        largo
        titulo={nomeSala ? `Crachás · ${nomeSala}` : "Crachás com QR"}
        subtitulo="O QR tem o Código V: na tela de presença, é só ler com a câmera ou com um leitor de código para abrir a criança."
        aoFechar={aoFechar}
        rodape={
          <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
            {criancas && <span className="mr-auto text-sm text-stone-500">{criancas.length} crachás · 8 por folha A4</span>}
            <button
              type="button"
              disabled={!criancas?.length}
              onClick={imprimirNoTemaClaro}
              className="rounded-xl bg-marca-600 px-4 py-2 text-sm font-bold text-white hover:bg-marca-700 disabled:opacity-50"
            >
              🖨 Imprimir crachás
            </button>
          </div>
        }
      >
        {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
        <label className="block max-w-sm print:hidden">
          <span className="mb-1 block text-sm font-semibold text-stone-700">Sala</span>
          <select
            value={salaId ?? ""}
            onChange={(e) => setSalaId(e.target.value ? Number(e.target.value) : null)}
            className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
          >
            <option value="">Escolha a sala...</option>
            {salas.map((s) => (
              <option key={s.id} value={s.id}>{s.nome}</option>
            ))}
          </select>
        </label>
        {salaId === null ? null : criancas === null ? (
          <p className="py-6 text-center text-stone-500">Carregando...</p>
        ) : criancas.length === 0 ? (
          <p className="py-6 text-center text-stone-500">Nenhuma criança ativa nesta sala.</p>
        ) : (
          <ul className="flex flex-wrap justify-center gap-3 print:gap-[3mm]">
            {criancas.map((c) => <Cracha key={c.id} c={c} />)}
          </ul>
        )}
      </Modal>
    </div>,
    document.body,
  );
}
