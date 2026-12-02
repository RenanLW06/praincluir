import { useState } from "react";
import type { FormEvent } from "react";

import { textoDoErro } from "./api.ts";
import { useAuth } from "./AuthContext.tsx";
import { BotaoTema } from "./Layout.tsx";

const CAMPO =
  "mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-base focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200";

export default function Login() {
  const { entrar } = useAuth();
  const [login, setLogin] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      await entrar(login.trim(), senha);
    } catch (e) {
      setErro(textoDoErro(e));
      setEnviando(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-fundo">
      <header className="bg-marca-600 text-white">
        <div className="flex items-center gap-3 px-4 py-3 md:px-6">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-2xl font-bold text-marca-600"
            aria-hidden="true"
          >
            ✳
          </div>
          <div className="leading-tight">
            <p className="text-sm font-extrabold uppercase tracking-wide md:text-lg">Plataforma de gestão</p>
            <p className="text-xs text-white/80 md:text-sm">Crianças e Salas</p>
          </div>
          <div className="ml-auto">
            <BotaoTema />
          </div>
        </div>
      </header>

      <div className="flex flex-1 items-center justify-center p-4">
        <form
          onSubmit={enviar}
          className="w-full max-w-sm space-y-4 rounded-2xl border border-borda bg-white p-6 shadow-sm"
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-marca-600">Acesso</p>
            <h1 className="mt-1 text-2xl font-extrabold text-stone-900">Entre com o seu login</h1>
            <p className="mt-1 text-sm text-stone-500">Use o login e a senha fornecidos pela coordenação.</p>
          </div>

          <label className="block text-sm font-medium text-stone-700">
            Login
            <input
              className={CAMPO}
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              required
            />
          </label>

          <label className="block text-sm font-medium text-stone-700">
            Senha
            <input
              type="password"
              className={CAMPO}
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>

          {erro && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              {erro}
            </p>
          )}

          <button
            type="submit"
            disabled={enviando}
            className="w-full rounded-xl bg-marca-600 px-4 py-3 text-base font-bold text-white hover:bg-marca-700 disabled:opacity-60"
          >
            {enviando ? "Entrando..." : "Entrar"}
          </button>
        </form>
      </div>
    </div>
  );
}
