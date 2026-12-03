import { useCallback, useEffect, useRef, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { useAuth } from "./AuthContext.tsx";
import { hojeISO, nomeDoDia, somarDias } from "./calendario.ts";
import { formatarDataBR } from "./criancaForm.ts";
import { Aviso } from "./ui.tsx";
import type { PaginaDiario } from "./tipos.ts";

/** Diário de uma sala: uma página por dia, com a lista dos dias já escritos. */
export default function DiarioSala({ sala, empilhado = false }: { sala: { id: number; nome: string }; empilhado?: boolean }) {
  const { sessao } = useAuth();
  const administrador = sessao?.usuario.perfil === "administrador";
  const hoje = hojeISO();
  const [data, setData] = useState(hoje);
  const [doDia, setDoDia] = useState<PaginaDiario | null | undefined>(undefined); // undefined = carregando
  const [texto, setTexto] = useState("");
  const [editando, setEditando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [dias, setDias] = useState<PaginaDiario[] | null>(null);
  const [total, setTotal] = useState(0);
  const [paginaLista, setPaginaLista] = useState(1);
  const [temMais, setTemMais] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const pedido = useRef(0);

  const carregarLista = useCallback(
    async (pagina: number) => {
      try {
        const resposta = await api.diarioDaSala(sala.id, pagina);
        setDias((atual) => (pagina === 1 ? resposta.results : [...(atual ?? []), ...resposta.results]));
        setTotal(resposta.count);
        setTemMais(resposta.next !== null);
        setPaginaLista(pagina);
      } catch (e) {
        setErro(textoDoErro(e));
      }
    },
    [sala.id],
  );

  useEffect(() => {
    setDias(null);
    void carregarLista(1);
  }, [carregarLista]);

  // Página do dia escolhido.
  useEffect(() => {
    pedido.current += 1;
    const numero = pedido.current;
    setDoDia(undefined);
    setEditando(false);
    api
      .diarioDoDia(sala.id, data)
      .then((p) => {
        if (numero !== pedido.current) return;
        setDoDia(p);
        setTexto(p?.texto ?? "");
      })
      .catch((e: unknown) => {
        if (numero === pedido.current) setErro(textoDoErro(e));
      });
  }, [sala.id, data]);

  function irPara(nova: string) {
    if (!nova || nova > hoje) return;
    setAviso(null);
    setData(nova);
  }

  async function salvar() {
    setSalvando(true);
    setErro(null);
    setAviso(null);
    try {
      const salva = await api.salvarDiario(doDia ? doDia.id : null, doDia ? { texto } : { sala: sala.id, data, texto });
      setDoDia(salva);
      setTexto(salva.texto);
      setEditando(false);
      setAviso(`Diário de ${formatarDataBR(data)} salvo.`);
      await carregarLista(1);
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!doDia || !window.confirm(`Excluir a página de ${formatarDataBR(doDia.data)} do diário? Ela continua no histórico de auditoria.`)) return;
    try {
      await api.excluirDiario(doDia.id);
      setDoDia(null);
      setTexto("");
      setAviso("Página excluída.");
      await carregarLista(1);
    } catch (e) {
      setErro(textoDoErro(e));
    }
  }

  const escrevendo = doDia === null || editando;

  return (
    <div className={`grid gap-4 ${empilhado ? "" : "xl:grid-cols-[1fr_22rem]"}`}>
      <section className="space-y-3">
        {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
        {aviso && <Aviso tipo="ok" aoFechar={() => setAviso(null)}>{aviso}</Aviso>}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => irPara(somarDias(data, -1))} aria-label="Dia anterior" className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-lg leading-none hover:bg-stone-100">‹</button>
          <input
            type="date"
            value={data}
            max={hoje}
            onChange={(e) => irPara(e.target.value)}
            aria-label="Dia do diário"
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-base focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200"
          />
          <button
            type="button"
            disabled={data >= hoje}
            onClick={() => irPara(somarDias(data, 1))}
            aria-label="Dia seguinte"
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-lg leading-none hover:bg-stone-100 disabled:opacity-30"
          >
            ›
          </button>
          {data !== hoje && (
            <button type="button" onClick={() => irPara(hoje)} className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium hover:bg-stone-100">
              Hoje
            </button>
          )}
        </div>

        <article className="rounded-2xl border border-amarelo-200 bg-amarelo-50/50 p-5 shadow-sm">
          <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-amarelo-200 pb-2">
            <h3 className="text-xl font-extrabold text-stone-900 first-letter:uppercase">
              {nomeDoDia(data)}, {formatarDataBR(data)}
            </h3>
            <span className="text-sm text-stone-500">{sala.nome}</span>
          </header>

          {doDia === undefined ? (
            <p className="text-stone-500">Carregando...</p>
          ) : escrevendo ? (
            <div className="space-y-3">
              <textarea
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                rows={9}
                autoFocus={editando}
                placeholder="Como foi o dia na sala? Atividades feitas, como a turma respondeu, conquistas, dificuldades, o que planejar para a próxima aula..."
                aria-label="Texto do diário"
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-base leading-relaxed focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200"
              />
              <div className="flex justify-end gap-2">
                {editando && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditando(false);
                      setTexto(doDia?.texto ?? "");
                    }}
                    className="rounded-xl border border-borda bg-white px-4 py-2 text-sm font-semibold hover:bg-stone-100"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="button"
                  disabled={salvando || !texto.trim() || texto.trim() === doDia?.texto}
                  onClick={() => void salvar()}
                  className="rounded-xl bg-marca-600 px-4 py-2 text-sm font-bold text-white hover:bg-marca-700 disabled:opacity-50"
                >
                  {salvando ? "Salvando..." : "Salvar no diário"}
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="whitespace-pre-wrap leading-relaxed text-stone-800">{doDia.texto}</p>
              <footer className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
                <span>
                  Escrito por {doDia.autor_nome}
                  {doDia.atualizado_por !== doDia.autor || doDia.atualizado_em.slice(0, 16) !== doDia.criado_em.slice(0, 16)
                    ? ` · editado por ${doDia.atualizado_por_nome}`
                    : ""}
                </span>
                <span className="flex gap-1">
                  <button type="button" onClick={() => setEditando(true)} className="rounded-lg px-2 py-1 font-semibold text-marca-600 hover:bg-marca-50">
                    Editar
                  </button>
                  {administrador && (
                    <button type="button" onClick={() => void excluir()} className="rounded-lg px-2 py-1 font-semibold text-stone-500 hover:bg-stone-100">
                      Excluir
                    </button>
                  )}
                </span>
              </footer>
            </>
          )}
        </article>
      </section>

      <aside className="rounded-2xl border border-borda bg-white p-4 shadow-sm">
        <h3 className="mb-2 font-extrabold">
          Dias registrados {dias && <span className="font-normal text-stone-500">({total})</span>}
        </h3>
        {dias === null ? (
          <p className="text-sm text-stone-500">Carregando...</p>
        ) : dias.length === 0 ? (
          <p className="py-4 text-center text-sm text-stone-500">Nenhum dia escrito ainda.</p>
        ) : (
          <ul className={`space-y-1.5 overflow-y-auto pr-1 ${empilhado ? "max-h-72" : "max-h-[32rem]"}`}>
            {dias.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => irPara(d.data)}
                  className={`w-full rounded-xl px-3 py-2 text-left hover:bg-amarelo-50 ${d.data === data ? "bg-amarelo-50 ring-1 ring-amarelo-200" : ""}`}
                >
                  <span className="block text-sm font-bold text-stone-800 first-letter:uppercase">
                    {nomeDoDia(d.data)}, {formatarDataBR(d.data)}
                  </span>
                  <span className="line-clamp-2 block text-xs text-stone-500">{d.texto}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {temMais && (
          <button type="button" onClick={() => void carregarLista(paginaLista + 1)} className="mt-2 w-full rounded-xl border border-borda py-2 text-sm font-semibold hover:bg-stone-50">
            Carregar mais
          </button>
        )}
      </aside>
    </div>
  );
}
