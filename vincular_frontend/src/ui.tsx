import { useEffect } from "react";
import type { ReactNode } from "react";

// Peças de interface usadas por várias telas.
export function Aviso({ tipo, children, aoFechar }: { tipo: "erro" | "ok"; children: ReactNode; aoFechar?: () => void }) {
  const cor = tipo === "erro"
    ? "bg-red-50 text-red-700 ring-red-200"
    : "bg-green-50 text-green-800 ring-green-200";
  return (
    <div role={tipo === "erro" ? "alert" : "status"} className={`flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-sm ring-1 ${cor}`}>
      <span>{children}</span>
      {aoFechar && (
        <button type="button" onClick={aoFechar} aria-label="Fechar aviso" className="leading-none opacity-60 hover:opacity-100">
          ×
        </button>
      )}
    </div>
  );
}

export function Modal({ titulo, subtitulo, aoFechar, children, rodape, largo = false }: {
  titulo: string;
  /** Mais largo, para comparar coisas lado a lado. */
  largo?: boolean;
  subtitulo?: string;
  aoFechar: () => void;
  children: ReactNode;
  rodape?: ReactNode;
}) {
  useEffect(() => {
    const teclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") aoFechar();
    };
    window.addEventListener("keydown", teclar);
    return () => window.removeEventListener("keydown", teclar);
  }, [aoFechar]);

  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center bg-stone-900/40 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) aoFechar();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className={`flex max-h-[95vh] w-full ${largo ? "max-w-5xl" : "max-w-2xl"} flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-borda px-5 py-4">
          <div>
            <h2 className="text-lg font-extrabold text-stone-900">{titulo}</h2>
            {subtitulo && <p className="text-sm text-stone-500">{subtitulo}</p>}
          </div>
          <button
            type="button"
            onClick={aoFechar}
            aria-label="Fechar"
            className="rounded-xl px-3 py-1.5 text-xl leading-none text-stone-500 hover:bg-stone-100"
          >
            ×
          </button>
        </header>
        <div className="space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        {rodape && <footer className="flex justify-end gap-2 border-t border-borda px-5 py-3">{rodape}</footer>}
      </section>
    </div>
  );
}
