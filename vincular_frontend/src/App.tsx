import { useEffect, useState } from "react";

import { useAuth } from "./AuthContext.tsx";
import Login from "./Login.tsx";
import TelaChamada from "./TelaChamada.tsx";
import TelaCriancas from "./TelaCriancas.tsx";
import TelaImportacao from "./TelaImportacao.tsx";

type Tela = "chamada" | "criancas" | "importar";

const TELAS: { id: Tela; rotulo: string; soAdmin: boolean }[] = [
  { id: "chamada", rotulo: "Chamada", soAdmin: false },
  { id: "criancas", rotulo: "Crianças", soAdmin: true },
  { id: "importar", rotulo: "Importar planilha", soAdmin: true },
];

// A tela atual fica no endereço (#/criancas), para o "voltar" do navegador e o F5 funcionarem.
function telaDoEndereco(): Tela {
  const nome = window.location.hash.replace(/^#\/?/, "");
  return TELAS.some((t) => t.id === nome) ? (nome as Tela) : "chamada";
}

export default function App() {
  const { sessao, sair } = useAuth();
  const [tela, setTela] = useState<Tela>(telaDoEndereco);

  useEffect(() => {
    const aoMudar = () => setTela(telaDoEndereco());
    window.addEventListener("hashchange", aoMudar);
    return () => window.removeEventListener("hashchange", aoMudar);
  }, []);

  if (!sessao) return <Login />;

  const admin = sessao.usuario.perfil === "administrador";
  const disponiveis = TELAS.filter((t) => admin || !t.soAdmin);
  const atual = disponiveis.some((t) => t.id === tela) ? tela : "chamada";
  const largura = atual === "chamada" ? "max-w-3xl" : "max-w-5xl";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <span className="text-lg font-bold text-blue-700">Vincular</span>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-right text-slate-600">
              {sessao.usuario.nome}
              <span className="block text-xs text-slate-400">{admin ? "Administrador" : "Monitor"}</span>
            </span>
            <button
              onClick={() => void sair()}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
            >
              Sair
            </button>
          </div>
        </div>
        {disponiveis.length > 1 && (
          <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-2" aria-label="Seções">
            {disponiveis.map((t) => (
              <a
                key={t.id}
                href={`#/${t.id}`}
                aria-current={atual === t.id ? "page" : undefined}
                className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                  atual === t.id
                    ? "border-blue-600 text-blue-700"
                    : "border-transparent text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.rotulo}
              </a>
            ))}
          </nav>
        )}
      </header>
      <main className={`mx-auto ${largura} px-4 py-5`}>
        {atual === "chamada" && <TelaChamada />}
        {atual === "criancas" && <TelaCriancas />}
        {atual === "importar" && <TelaImportacao />}
      </main>
    </div>
  );
}
