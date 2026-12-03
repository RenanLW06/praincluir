import coracao from "./assets/coracao.png";

/** Marca do sistema: o coração do logo, sem fundo. */
export default function Logo({ className = "h-11 w-11" }: { className?: string }) {
  return <img src={coracao} alt="" aria-hidden="true" className={`shrink-0 object-contain ${className}`} />;
}
