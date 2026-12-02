import { useEffect, useState } from "react";

import { paginaDoHash } from "./menu.ts";
import type { Pagina } from "./menu.ts";
import type { Perfil } from "./tipos.ts";

/** Página atual guardada no endereço (#/presenca), para o botão "voltar" e o F5 funcionarem. */
export function usePagina(perfil: Perfil): [Pagina, (pagina: Pagina) => void] {
  const [pagina, setPagina] = useState<Pagina>(() => paginaDoHash(window.location.hash, perfil));

  useEffect(() => {
    const aoMudar = () => setPagina(paginaDoHash(window.location.hash, perfil));
    window.addEventListener("hashchange", aoMudar);
    return () => window.removeEventListener("hashchange", aoMudar);
  }, [perfil]);

  function ir(destino: Pagina) {
    window.location.hash = `/${destino}`;
  }

  return [pagina, ir];
}
