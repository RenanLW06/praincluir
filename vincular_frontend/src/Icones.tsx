import type { NomeIcone } from "./menu.ts";

export type NomeIconeExtra = NomeIcone | "seta" | "alerta" | "lapis" | "download" | "sol" | "lua";

const TRACOS: Record<NomeIconeExtra | "contagem", string> = {
  painel: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  crianca: "M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20c0-3.6 3-6 7-6s7 2.4 7 6",
  salas: "M4 4h16v16H4zM4 9.5h16M4 14.5h16M9.5 4v16M14.5 4v16",
  presenca: "M5 12.5l4.5 4.5L19 7.5",
  relatorios: "M4 20h16M7 16v-4M11.5 16V8M16 16v-6M20 4l-5 4-3.5-2L4 10",
  diario: "M6 4h11a1 1 0 0 1 1 1v15H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1zM5 18a2 2 0 0 1 2-2h11M9 8h6M9 11.5h4",
  monitores: "M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 20c0-3.2 2.7-5 6-5s6 1.8 6 5M10.5 15l1.5 2.5 1.5-2.5",
  importacao: "M12 16V5M7.5 9.5L12 5l4.5 4.5M5 19h14",
  historico: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 7.5V12l3 2",
  seta: "M6 9l6 6 6-6",
  alerta: "M12 4l9 16H3zM12 10v4M12 17.5v.01",
  lapis: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  download: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14",
  sol: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4",
  lua: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
  contagem: "M5 12.5l4.5 4.5L19 7.5",
};

export default function Icone({ nome, className = "h-5 w-5" }: { nome: NomeIconeExtra; className?: string }) {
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
