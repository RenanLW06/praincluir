import { useCallback, useEffect, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { useAuth } from "./AuthContext.tsx";
import { hojeISO, nomeDoDia } from "./calendario.ts";
import { formatarDataBR } from "./criancaForm.ts";
import { Aviso, Modal } from "./ui.tsx";
import type { RegistroCrianca, TipoRegistro } from "./tipos.ts";

export const TIPOS_REGISTRO: { valor: TipoRegistro; rotulo: string; dica: string; cor: string; ativo: string }[] = [
  {
    valor: "evolucao", rotulo: "Evolução", dica: "O que a criança aprendeu, conquistou ou como está se desenvolvendo",
    cor: "bg-green-100 text-green-800", ativo: "border-green-600 bg-green-600 text-white",
  },
  {
    valor: "ocorrido", rotulo: "Ocorrido", dica: "Algo que aconteceu: comportamento, briga, machucado, recado da família...",
    cor: "bg-laranja-100 text-laranja-700", ativo: "border-laranja bg-laranja text-white",
  },
];

const CAMPO = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-base focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200";

function rotuloTipo(tipo: TipoRegistro) {
  return TIPOS_REGISTRO.find((t) => t.valor === tipo) ?? TIPOS_REGISTRO[0];
}

/** Formulário de um registro (novo ou edição). */
function FormRegistro({ inicial, salvando, aoSalvar, aoCancelar }: {
  inicial: { tipo: TipoRegistro; data: string; texto: string };
  salvando: boolean;
  aoSalvar: (dados: { tipo: TipoRegistro; data: string; texto: string }) => void;
  aoCancelar?: () => void;
}) {
  const [tipo, setTipo] = useState(inicial.tipo);
  const [data, setData] = useState(inicial.data);
  const [texto, setTexto] = useState(inicial.texto);
  const tipoAtual = rotuloTipo(tipo);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (texto.trim()) aoSalvar({ tipo, data, texto: texto.trim() });
      }}
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Tipo de registro" className="grid flex-1 grid-cols-2 gap-2">
          {TIPOS_REGISTRO.map((t) => (
            <button
              key={t.valor}
              type="button"
              role="radio"
              aria-checked={tipo === t.valor}
              onClick={() => setTipo(t.valor)}
              className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                tipo === t.valor ? t.ativo : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
              }`}
            >
              {t.rotulo}
            </button>
          ))}
        </div>
        <input
          type="date"
          value={data}
          max={hojeISO()}
          onChange={(e) => setData(e.target.value)}
          aria-label="Data do registro"
          className="rounded-xl border border-stone-300 px-3 py-2 text-base focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200"
        />
      </div>
      <textarea
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={4}
        placeholder={tipoAtual.dica}
        aria-label="Texto do registro"
        className={CAMPO}
      />
      <div className="flex justify-end gap-2">
        {aoCancelar && (
          <button type="button" onClick={aoCancelar} className="rounded-xl border border-borda px-4 py-2 text-sm font-semibold hover:bg-stone-100">
            Cancelar
          </button>
        )}
        <button
          type="submit"
          disabled={salvando || !texto.trim() || !data}
          className="rounded-xl bg-marca-600 px-4 py-2 text-sm font-bold text-white hover:bg-marca-700 disabled:opacity-50"
        >
          {salvando ? "Salvando..." : aoCancelar ? "Salvar alteração" : "Registrar"}
        </button>
      </div>
    </form>
  );
}

/** Registros da criança (ocorridos e evoluções): monitor e administrador escrevem. */
export default function RegistrosCrianca({ crianca, aoFechar }: {
  crianca: { id: number; nome: string; so_hoje?: boolean };
  aoFechar: () => void;
}) {
  const { sessao } = useAuth();
  const eu = sessao?.usuario;
  const administrador = eu?.perfil === "administrador";
  const [filtro, setFiltro] = useState<TipoRegistro | "">("");
  const [registros, setRegistros] = useState<RegistroCrianca[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [temMais, setTemMais] = useState(false);
  const [editando, setEditando] = useState<number | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [novoKey, setNovoKey] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(
    async (paginaPedida: number) => {
      try {
        const resposta = await api.registrosDaCrianca(crianca.id, filtro, paginaPedida);
        setRegistros((atual) => (paginaPedida === 1 ? resposta.results : [...(atual ?? []), ...resposta.results]));
        setTotal(resposta.count);
        setTemMais(resposta.next !== null);
        setPagina(paginaPedida);
      } catch (e) {
        setErro(textoDoErro(e));
      }
    },
    [crianca.id, filtro],
  );

  useEffect(() => {
    void carregar(1);
  }, [carregar]);

  async function salvar(id: number | null, dados: { tipo: TipoRegistro; data: string; texto: string }) {
    setSalvando(true);
    setErro(null);
    setAviso(null);
    try {
      await api.salvarRegistro(id, id === null ? { crianca: crianca.id, ...dados } : dados);
      setAviso(id === null ? (dados.tipo === "evolucao" ? "Evolução registrada." : "Ocorrido registrado.") : "Registro atualizado.");
      setEditando(null);
      setNovoKey((k) => k + 1); // limpa o formulário de novo registro
      await carregar(1);
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setSalvando(false);
    }
  }

  async function excluir(r: RegistroCrianca) {
    if (!window.confirm(`Excluir este registro de ${formatarDataBR(r.data)}? Ele continua no histórico de auditoria.`)) return;
    try {
      await api.excluirRegistro(r.id);
      setAviso("Registro excluído.");
      await carregar(1);
    } catch (e) {
      setErro(textoDoErro(e));
    }
  }

  return (
    <Modal titulo={`Registros de ${crianca.nome}`} subtitulo="Ocorridos e evoluções, escritos por monitores e pela coordenação." aoFechar={aoFechar}>
      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      {aviso && <Aviso tipo="ok" aoFechar={() => setAviso(null)}>{aviso}</Aviso>}
      {crianca.so_hoje && (
        <p className="rounded-xl border border-amarelo-200 bg-amarelo-50 px-4 py-3 text-sm text-stone-700">
          Criança realocada para a sua sala só hoje: você pode registrar o que aconteceu hoje, mas o histórico
          dela fica com o monitor da sala dela. Aqui aparecem só os registros que você escreveu.
        </p>
      )}

      <section className="rounded-2xl border border-laranja-200 bg-laranja-50/60 p-4">
        <h3 className="mb-3 font-bold text-stone-800">Novo registro</h3>
        <FormRegistro
          key={novoKey}
          inicial={{ tipo: "evolucao", data: hojeISO(), texto: "" }}
          salvando={salvando}
          aoSalvar={(dados) => void salvar(null, dados)}
        />
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-stone-800">
            Linha do tempo {registros && <span className="font-normal text-stone-500">({total})</span>}
          </h3>
          <div role="tablist" aria-label="Filtrar registros" className="flex rounded-xl bg-stone-100 p-1 text-sm">
            {([["", "Todos"], ["evolucao", "Evoluções"], ["ocorrido", "Ocorridos"]] as [TipoRegistro | "", string][]).map(([v, r]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={filtro === v}
                onClick={() => setFiltro(v)}
                className={`rounded-lg px-3 py-1 font-semibold ${filtro === v ? "bg-white text-marca-700 shadow-sm" : "text-stone-600"}`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {registros === null ? (
          <p className="text-sm text-stone-500">Carregando...</p>
        ) : registros.length === 0 ? (
          <p className="rounded-xl border border-dashed border-stone-300 px-4 py-6 text-center text-sm text-stone-500">
            Nenhum registro ainda. Escreva o primeiro acima.
          </p>
        ) : (
          <ol className="relative space-y-3 border-l-2 border-stone-200 pl-4">
            {registros.map((r) => {
              const t = rotuloTipo(r.tipo);
              const podeEditar = administrador || r.autor === eu?.id;
              return (
                <li key={r.id} className="relative">
                  <span className={`absolute -left-[1.4rem] top-3 h-3 w-3 rounded-full ring-4 ring-white ${r.tipo === "evolucao" ? "bg-green-600" : "bg-laranja"}`} />
                  {editando === r.id ? (
                    <div className="rounded-2xl border border-borda bg-white p-3">
                      <FormRegistro
                        inicial={{ tipo: r.tipo, data: r.data, texto: r.texto }}
                        salvando={salvando}
                        aoSalvar={(dados) => void salvar(r.id, dados)}
                        aoCancelar={() => setEditando(null)}
                      />
                    </div>
                  ) : (
                    <article className="rounded-2xl border border-borda bg-white p-3">
                      <header className="mb-1 flex flex-wrap items-center gap-2 text-sm">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${t.cor}`}>{t.rotulo}</span>
                        <span className="font-semibold text-stone-800 first-letter:uppercase">
                          {nomeDoDia(r.data)}, {formatarDataBR(r.data)}
                        </span>
                        <span className="text-stone-500">· {r.autor_nome}</span>
                        <span className="ml-auto flex gap-1">
                          {podeEditar && (
                            <button type="button" onClick={() => setEditando(r.id)} className="rounded-lg px-2 py-0.5 text-xs font-semibold text-marca-600 hover:bg-marca-50">
                              Editar
                            </button>
                          )}
                          {administrador && (
                            <button type="button" onClick={() => void excluir(r)} className="rounded-lg px-2 py-0.5 text-xs font-semibold text-stone-500 hover:bg-stone-100">
                              Excluir
                            </button>
                          )}
                        </span>
                      </header>
                      <p className="whitespace-pre-wrap text-stone-700">{r.texto}</p>
                    </article>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {temMais && (
          <button type="button" onClick={() => void carregar(pagina + 1)} className="mt-3 w-full rounded-xl border border-borda py-2 text-sm font-semibold hover:bg-stone-50">
            Carregar mais antigos
          </button>
        )}
      </section>
    </Modal>
  );
}
