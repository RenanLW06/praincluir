import { useState } from "react";

import { Cabecalho } from "./Layout.tsx";
import PresencaPorCrianca from "./PresencaPorCrianca.tsx";
import TelaChamada from "./TelaChamada.tsx";

type Aba = "crianca" | "turma";
const CHAVE_ABA = "presenca.aba";

function abaSalva(): Aba {
  try {
    return localStorage.getItem(CHAVE_ABA) === "turma" ? "turma" : "crianca";
  } catch {
    return "crianca";
  }
}

export default function TelaPresenca() {
  const [aba, setAba] = useState<Aba>(abaSalva);

  function mudar(nova: Aba) {
    setAba(nova);
    try {
      localStorage.setItem(CHAVE_ABA, nova);
    } catch {
      // sem localStorage: só não lembra a escolha
    }
  }

  const css = (ativa: boolean) =>
    `rounded-lg px-4 py-2 text-sm font-semibold transition ${ativa ? "bg-white text-marca-700 shadow-sm" : "text-stone-600 hover:text-stone-900"}`;

  return (
    <div className="space-y-4">
      <Cabecalho
        eyebrow="Frequência"
        titulo="Presença"
        subtitulo="Procure a criança para ver as salas dela e marcar a presença, ou faça a chamada da turma inteira."
      />
      <div role="tablist" aria-label="Como registrar" className="inline-flex rounded-xl bg-stone-100 p-1">
        <button type="button" role="tab" aria-selected={aba === "crianca"} onClick={() => mudar("crianca")} className={css(aba === "crianca")}>
          Por criança
        </button>
        <button type="button" role="tab" aria-selected={aba === "turma"} onClick={() => mudar("turma")} className={css(aba === "turma")}>
          Chamada da turma
        </button>
      </div>
      {aba === "crianca" ? <PresencaPorCrianca /> : <TelaChamada />}
    </div>
  );
}
