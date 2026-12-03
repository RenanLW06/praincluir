import coracao from "./assets/coracao.png";

/** Marca do sistema: o coração do logo, num quadrado branco. */
export default function Logo({ className = "h-11 w-11" }: { className?: string }) {
  return (
    <div className={`flex shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-sm ${className}`} aria-hidden="true">
      <img src={coracao} alt="" className="h-full w-full object-contain" />
    </div>
  );
}
