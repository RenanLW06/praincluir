import { useMemo, useState } from "react";
import type { FormEvent } from "react";

import { api, textoDoErro } from "./api.ts";
import { CAMPO_CSS } from "./FormCrianca.tsx";
import { Aviso, Modal } from "./ui.tsx";
import type { Sala, UsuarioResumo } from "./tipos.ts";


// ---------------------------------------------------------------- sala (cadastro)
export default function FormSala({ sala, monitores, aoFechar, aoSalvar }: {
  sala: Sala | null;
  monitores: UsuarioResumo[];
  aoFechar: () => void;
  aoSalvar: (sala: Sala) => void;
}) {
  const [nome, setNome] = useState(sala?.nome ?? "");
  const [profissional, setProfissional] = useState<number | null>(sala?.profissional ?? null);
  const [ativa, setAtiva] = useState(sala?.ativa ?? true);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  // O monitor atual pode já estar inativo; mantém na lista para não sumir da tela.
  const opcoes = useMemo(() => {
    const lista = [...monitores];
    if (sala?.profissional && !lista.some((m) => m.id === sala.profissional)) {
      lista.push({ id: sala.profissional, nome: `${sala.profissional_nome ?? "?"} (inativo)`, login: "", perfil: "monitor", ativo: false });
    }
    return lista;
  }, [monitores, sala]);

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!nome.trim()) {
      setErro("Informe o nome da sala.");
      return;
    }
    if (sala && sala.ativa && !ativa &&
      !window.confirm("Desativar a sala? Ela some das listas, mas as turmas e o histórico continuam guardados.")) {
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      aoSalvar(await api.salvarSala(sala?.id ?? null, { nome: nome.trim(), profissional, ativa }));
    } catch (e) {
      setErro(textoDoErro(e));
      setSalvando(false);
    }
  }

  return (
    <Modal titulo={sala ? "Editar sala" : "Nova sala"} subtitulo="A sala reúne as turmas de uma atividade." aoFechar={aoFechar}>
      <form id="form-sala" onSubmit={(e) => void salvar(e)} className="space-y-4">
        <label className="block text-sm font-medium text-stone-700">
          Nome da sala <span className="text-red-600">*</span>
          <input
            className={CAMPO_CSS}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Artesania Iara"
            maxLength={150}
            autoFocus
          />
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Monitor responsável
          <select
            className={CAMPO_CSS}
            value={profissional ?? ""}
            onChange={(e) => setProfissional(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Sem monitor</option>
            {opcoes.map((m) => (
              <option key={m.id} value={m.id}>{m.nome}</option>
            ))}
          </select>
          <span className="mt-1 block text-xs font-normal text-stone-500">
            O monitor vê as crianças das turmas desta sala.
          </span>
        </label>
        {sala && (
          <div className="flex flex-wrap gap-2">
            {[{ valor: true, rotulo: "Ativa" }, { valor: false, rotulo: "Inativa" }].map((o) => (
              <button
                key={o.rotulo}
                type="button"
                aria-pressed={ativa === o.valor}
                onClick={() => setAtiva(o.valor)}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold ${
                  ativa === o.valor
                    ? o.valor ? "border-green-600 bg-green-600 text-white" : "border-stone-600 bg-stone-600 text-white"
                    : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                }`}
              >
                {o.rotulo}
              </button>
            ))}
          </div>
        )}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <div className="flex justify-end gap-2 border-t border-borda pt-4">
          <button type="button" onClick={aoFechar} className="rounded-xl border border-stone-300 px-4 py-2 font-medium text-stone-700 hover:bg-stone-100">
            Cancelar
          </button>
          <button type="submit" disabled={salvando} className="rounded-xl bg-marca-600 px-4 py-2 font-bold text-white hover:bg-marca-700 disabled:opacity-50">
            {salvando ? "Salvando..." : sala ? "Salvar" : "Criar sala"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
