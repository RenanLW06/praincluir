// Peças visuais compartilhadas pelas telas de salas (cores de ocupação, legenda, filtro).
import type { Ocupacao } from "./salas.ts";

export const COR_OCUPACAO: Record<Ocupacao, { barra: string; texto: string; fundo: string }> = {
  vazia: { barra: "bg-stone-300", texto: "text-stone-500", fundo: "border-borda bg-white" },
  livre: { barra: "bg-amarelo-400", texto: "text-amarelo-700", fundo: "border-amarelo-200 bg-amarelo-50" },
  quase: { barra: "bg-laranja", texto: "text-laranja-700", fundo: "border-laranja-200 bg-laranja-50" },
  lotada: { barra: "bg-marca-600", texto: "text-marca-700", fundo: "border-marca-200 bg-marca-50" },
};

export const CAMPO_FILTRO =
  "rounded-xl border border-stone-300 bg-white px-3 py-2 text-base focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200";

const LEGENDA: [Ocupacao, string][] = [["vazia", "Sem crianças"], ["livre", "Com vagas"], ["quase", "Última vaga"], ["lotada", "Lotada"]];

export function Legenda({ dica }: { dica: string }) {
  return (
    <div className="flex flex-wrap gap-3 text-xs text-stone-600">
      {LEGENDA.map(([n, rotulo]) => (
        <span key={n} className="flex items-center gap-1.5">
          <span className={`h-2.5 w-2.5 rounded-full ${COR_OCUPACAO[n].barra}`} />
          {rotulo}
        </span>
      ))}
      <span className="text-stone-400">· {dica}</span>
    </div>
  );
}

