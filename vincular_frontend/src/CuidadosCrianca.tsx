import type { Crianca } from "./tipos.ts";

/** Selo pequeno de alerta (saúde e cuidados) para listas: o texto inteiro aparece ao passar o mouse. */
export function SeloCuidado({ texto, className = "" }: { texto: string | null | undefined; className?: string }) {
  if (!texto?.trim()) return null;
  return (
    <span
      title={`Observações importantes: ${texto}`}
      className={`inline-flex max-w-full items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800 ring-1 ring-red-200 ${className}`}
    >
      <span aria-hidden="true">⚠</span>
      <span className="truncate">{texto}</span>
    </span>
  );
}

/** Quadro de destaque no topo da ficha: observações importantes e o que a criança gosta / não gosta. */
export function QuadroCuidados({ crianca }: { crianca: Crianca }) {
  const importantes = crianca.observacoes_importantes?.trim();
  const sobre = [
    { rotulo: "Gosta de", texto: crianca.gosta },
    { rotulo: "Não gosta de", texto: crianca.nao_gosta },
    { rotulo: "Observação", texto: crianca.observacao },
  ].filter((i) => i.texto?.trim());
  if (!importantes && sobre.length === 0) return null;
  return (
    <div className="space-y-3">
      {importantes && (
        <div role="note" className="rounded-2xl border-2 border-red-300 bg-red-50 px-4 py-3">
          <p className="text-xs font-extrabold uppercase tracking-wide text-red-700">⚠ Observações importantes</p>
          <p className="mt-1 whitespace-pre-line text-base font-semibold text-red-900">{importantes}</p>
        </div>
      )}
      {sobre.length > 0 && (
        <dl className="grid gap-2 sm:grid-cols-3">
          {sobre.map((i) => (
            <div key={i.rotulo} className="rounded-xl border border-borda bg-stone-50 px-3 py-2 text-sm">
              <dt className="text-xs font-bold uppercase tracking-wide text-stone-500">{i.rotulo}</dt>
              <dd className="mt-0.5 whitespace-pre-line text-stone-900">{i.texto}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
