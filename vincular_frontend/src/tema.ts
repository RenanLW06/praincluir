import { useCallback, useEffect, useState } from "react";

export type Tema = "claro" | "escuro";

export const CHAVE_TEMA = "vincular-tema";

/** Escolha salva vence; sem escolha, segue o sistema (Windows/celular). */
export function temaInicial(salvo: string | null, sistemaEscuro: boolean): Tema {
  if (salvo === "claro" || salvo === "escuro") return salvo;
  return sistemaEscuro ? "escuro" : "claro";
}

function lerSalvo(): string | null {
  try {
    return localStorage.getItem(CHAVE_TEMA);
  } catch {
    return null;
  }
}

function sistemaEscuro(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

export function aplicarTema(tema: Tema): void {
  document.documentElement.classList.toggle("escuro", tema === "escuro");
}

/** Tema atual e a troca (salva no navegador). */
export function useTema(): [Tema, () => void] {
  const [tema, setTema] = useState<Tema>(() => temaInicial(lerSalvo(), sistemaEscuro()));

  useEffect(() => {
    aplicarTema(tema);
  }, [tema]);

  // Sem escolha salva, acompanha a mudança do sistema na hora.
  useEffect(() => {
    const midia = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!midia) return;
    const mudar = (e: MediaQueryListEvent) => {
      if (!lerSalvo()) setTema(e.matches ? "escuro" : "claro");
    };
    midia.addEventListener("change", mudar);
    return () => midia.removeEventListener("change", mudar);
  }, []);

  const alternar = useCallback(() => {
    setTema((atual) => {
      const novo: Tema = atual === "escuro" ? "claro" : "escuro";
      try {
        localStorage.setItem(CHAVE_TEMA, novo);
      } catch {
        // navegador sem armazenamento: vale só nesta aba
      }
      return novo;
    });
  }, []);

  return [tema, alternar];
}
