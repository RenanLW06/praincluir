import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import Icone from "./Icones.tsx";
import { menuDoPerfil } from "./menu.ts";
import type { ItemMenu, Pagina } from "./menu.ts";
import { useTema } from "./tema.ts";
import type { Usuario } from "./tipos.ts";

/** Botão sol/lua do cabeçalho: alterna entre tema claro e escuro. */
export function BotaoTema() {
  const [tema, alternar] = useTema();
  const escuro = tema === "escuro";
  return (
    <button
      type="button"
      onClick={alternar}
      aria-pressed={escuro}
      aria-label={escuro ? "Usar tema claro" : "Usar tema escuro"}
      title={escuro ? "Tema claro" : "Tema escuro"}
      className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/30 text-white transition hover:bg-white/10"
    >
      <Icone nome={escuro ? "sol" : "lua"} />
    </button>
  );
}

function MenuUsuario({ usuario, aoSair }: { usuario: Usuario; aoSair: () => void }) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!aberto) return;
    const fora = (evento: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(evento.target as Node)) setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);

  const sigla = usuario.perfil === "administrador" ? "ADM" : "Monitor";

  return (
    <div className="relative" ref={caixa}>
      <button
        type="button"
        onClick={() => setAberto(!aberto)}
        aria-haspopup="menu"
        aria-expanded={aberto}
        className="flex items-center gap-2 rounded-xl border border-white/30 px-3 py-2 text-sm font-medium hover:bg-white/10 md:px-4 md:text-base"
      >
        <span className="max-w-[6.5rem] truncate md:max-w-48">
          {usuario.nome}
          <span className="hidden md:inline"> ({sigla})</span>
        </span>
        <Icone nome="seta" className="h-4 w-4" />
      </button>
      {aberto && (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-2 w-48 overflow-hidden rounded-xl border border-borda bg-white text-stone-800 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={aoSair}
            className="w-full px-4 py-3 text-left text-sm font-medium hover:bg-stone-100"
          >
            Sair
          </button>
        </div>
      )}
    </div>
  );
}

function ItemDoMenu({ item, ativo, aoEscolher }: { item: ItemMenu; ativo: boolean; aoEscolher: () => void }) {
  const base = "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-base";
  if (!item.disponivel) {
    return (
      <button type="button" disabled className={`${base} cursor-not-allowed text-stone-400`}>
        <Icone nome={item.icone} />
        <span className="flex-1 whitespace-nowrap">{item.rotulo}</span>
        <span className="shrink-0 whitespace-nowrap rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-500">Em breve</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={aoEscolher}
      aria-current={ativo ? "page" : undefined}
      className={`${base} ${ativo ? "bg-marca-100 font-semibold text-marca-600" : "font-medium text-stone-700 hover:bg-stone-100"}`}
    >
      <Icone nome={item.icone} />
      {item.rotulo}
    </button>
  );
}

interface LayoutProps {
  usuario: Usuario;
  pagina: Pagina;
  aoNavegar: (pagina: Pagina) => void;
  aoSair: () => void;
  children: ReactNode;
}

export default function Layout({ usuario, pagina, aoNavegar, aoSair, children }: LayoutProps) {
  const itens = menuDoPerfil(usuario.perfil);
  const administrador = usuario.perfil === "administrador";

  return (
    <div className="flex min-h-screen flex-col bg-fundo text-stone-900">
      <header className="bg-marca-600 text-white">
        <div className="flex items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-2xl font-bold text-marca-600"
              aria-hidden="true"
            >
              ✳
            </div>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[11px] font-extrabold uppercase md:text-lg md:tracking-wide">Plataforma de gestão</p>
              <p className="truncate text-xs text-white/80 md:text-sm">Crianças e Salas</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 md:gap-4">
            <span className="hidden text-sm text-white/90 md:inline">
              {administrador ? "Acesso geral à operação" : "Acesso às minhas turmas"}
            </span>
            <BotaoTema />
            <MenuUsuario usuario={usuario} aoSair={aoSair} />
          </div>
        </div>
      </header>

      <nav
        aria-label="Menu principal"
        className="flex gap-2 overflow-x-auto border-b border-borda bg-white px-3 py-2 lg:hidden"
      >
        {itens
          .filter((i) => i.disponivel)
          .map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => aoNavegar(item.id)}
              aria-current={pagina === item.id ? "page" : undefined}
              className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm ${
                pagina === item.id ? "bg-marca-100 font-semibold text-marca-600" : "text-stone-600"
              }`}
            >
              <Icone nome={item.icone} className="h-4 w-4" />
              {item.rotulo}
            </button>
          ))}
      </nav>

      <div className="flex flex-1">
        <aside className="hidden w-80 shrink-0 border-r border-borda bg-white p-5 lg:block">
          <p className="mb-4 px-2 text-xs font-bold uppercase tracking-widest text-stone-500">Menu principal</p>
          <nav aria-label="Menu lateral" className="space-y-1">
            {itens.map((item) => (
              <ItemDoMenu key={item.id} item={item} ativo={pagina === item.id} aoEscolher={() => aoNavegar(item.id)} />
            ))}
          </nav>
        </aside>
        <main className="min-w-0 flex-1 px-4 py-6 md:px-10 md:py-8">
          <div className="mx-auto max-w-5xl">{children}</div>
        </main>
      </div>
    </div>
  );
}

interface CabecalhoProps {
  eyebrow: string;
  titulo: string;
  subtitulo?: string;
}

export function Cabecalho({ eyebrow, titulo, subtitulo }: CabecalhoProps) {
  return (
    <div className="mb-6">
      <p className="text-xs font-bold uppercase tracking-widest text-marca-600">{eyebrow}</p>
      <h1 className="mt-1 text-3xl font-extrabold text-stone-900 md:text-4xl">{titulo}</h1>
      {subtitulo && <p className="mt-2 text-base text-stone-500 md:text-lg">{subtitulo}</p>}
    </div>
  );
}
