import { useEffect, useMemo, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { useAuth } from "./AuthContext.tsx";
import DiarioSala from "./DiarioSala.tsx";
import { Cabecalho } from "./Layout.tsx";
import { Aviso } from "./ui.tsx";
import type { Sala } from "./tipos.ts";

const CHAVE_SALA = "diario.sala";

/** Diário das salas: o monitor escreve como foi o dia nas salas dele; o administrador vê todas. */
export default function TelaDiario() {
  const { sessao } = useAuth();
  const eu = sessao?.usuario;
  const [salas, setSalas] = useState<Sala[] | null>(null);
  const [salaId, setSalaId] = useState<number | null>(() => Number(localStorage.getItem(CHAVE_SALA)) || null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    api
      .salas()
      .then(setSalas)
      .catch((e: unknown) => setErro(textoDoErro(e)));
  }, []);

  // Monitor: só as salas dele. Administrador: todas as ativas.
  const minhas = useMemo(
    () => (salas ?? []).filter((s) => s.ativa && (eu?.perfil === "administrador" || s.profissional === eu?.id)),
    [salas, eu],
  );
  const sala = minhas.find((s) => s.id === salaId) ?? minhas[0] ?? null;

  function escolher(id: number) {
    setSalaId(id);
    try {
      localStorage.setItem(CHAVE_SALA, String(id));
    } catch {
      // sem localStorage: só não lembra a escolha
    }
  }

  return (
    <div className="space-y-4">
      <Cabecalho
        eyebrow="Acompanhamento"
        titulo="Diário das salas"
        subtitulo="Registre como foi cada dia na sala: atividades, como a turma respondeu e o que planejar."
      />
      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}

      {salas === null ? (
        <p className="text-stone-500">Carregando salas...</p>
      ) : minhas.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center text-stone-500">
          {eu?.perfil === "administrador"
            ? "Nenhuma sala ativa."
            : "Você ainda não tem sala. Peça à coordenação para ligar você a uma sala."}
        </section>
      ) : (
        <>
          {minhas.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="sala-diario" className="text-sm font-semibold text-stone-700">Sala</label>
              <select
                id="sala-diario"
                value={sala?.id ?? ""}
                onChange={(e) => escolher(Number(e.target.value))}
                className="min-w-64 rounded-xl border border-stone-300 bg-white px-3 py-2 text-base focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200"
              >
                {minhas.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nome}
                    {s.profissional_nome && eu?.perfil === "administrador" ? ` · ${s.profissional_nome}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
          {sala && <DiarioSala key={sala.id} sala={sala} />}
        </>
      )}
    </div>
  );
}
