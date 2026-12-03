import Icone from "./Icones.tsx";
import type { NomeIconeExtra } from "./Icones.tsx";

/** Peças visuais compartilhadas pelas telas de importação. */

const ETAPAS = ["Escolha a planilha", "Confira as mudanças", "Confirme a importação"];

/** `atual`: índice da etapa em andamento (0, 1 ou 2); 3 = todas concluídas. */
export function Passos({ atual }: { atual: number }) {
  return (
    <ol className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
      {ETAPAS.map((rotulo, i) => {
        const feito = i < atual;
        const ativo = i === atual;
        return (
          <li
            key={rotulo}
            aria-current={ativo ? "step" : undefined}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
              feito
                ? "border-amarelo-200 bg-amarelo-50 text-amarelo-700"
                : ativo
                  ? "border-marca-200 bg-marca-50 font-semibold text-marca-700"
                  : "border-borda bg-white text-stone-400"
            }`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                feito ? "bg-amarelo-400 text-white" : ativo ? "bg-marca-600 text-white" : "bg-stone-100 text-stone-500"
              }`}
            >
              {feito ? "✓" : i + 1}
            </span>
            <span className="truncate">{rotulo}</span>
          </li>
        );
      })}
    </ol>
  );
}

interface NumeroProps {
  valor: number;
  rotulo: string;
  cor: string; // classes do ícone (fundo + texto)
  icone: NomeIconeExtra;
  ativo?: boolean;
  aoClicar?: () => void;
}

export function Numero({ valor, rotulo, cor, icone, ativo, aoClicar }: NumeroProps) {
  const conteudo = (
    <>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${cor}`}>
        <Icone nome={icone} className="h-5 w-5" />
      </span>
      <span>
        <span className="block text-2xl font-extrabold leading-none">{valor}</span>
        <span className="text-sm text-stone-500">{rotulo}</span>
      </span>
    </>
  );
  const base = "flex items-center gap-3 rounded-2xl border bg-white p-4 text-left shadow-sm";
  return aoClicar ? (
    <button
      type="button"
      onClick={aoClicar}
      aria-pressed={ativo}
      className={`${base} transition hover:-translate-y-0.5 hover:shadow-md ${
        ativo ? "border-marca-600 ring-2 ring-marca-100" : "border-borda"
      }`}
    >
      {conteudo}
    </button>
  ) : (
    <div className={`${base} border-borda`}>{conteudo}</div>
  );
}

