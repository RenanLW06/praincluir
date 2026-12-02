import type { NomeIcone } from "./menu.ts";

const TRACOS: Record<NomeIcone | "seta" | "contagem", string> = {
  painel: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  crianca: "M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20c0-3.6 3-6 7-6s7 2.4 7 6",
  salas: "M4 4h16v16H4zM4 9.5h16M4 14.5h16M9.5 4v16M14.5 4v16",
  presenca: "M5 12.5l4.5 4.5L19 7.5",
  monitores: "M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 20c0-3.2 2.7-5 6-5s6 1.8 6 5M10.5 15l1.5 2.5 1.5-2.5",
  importacao: "M12 16V5M7.5 9.5L12 5l4.5 4.5M5 19h14",
  historico: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 7.5V12l3 2",
  seta: "M6 9l6 6 6-6",
  contagem: "M5 12.5l4.5 4.5L19 7.5",
};

export default function Icone({ nome, className = "h-5 w-5" }: { nome: NomeIcone | "seta"; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      <path d={TRACOS[nome]} />
    </svg>
  );
}
