import { useEffect, useMemo, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { formatarDataBR } from "./criancaForm.ts";
import ConciliacaoDuplicadas from "./ConciliacaoDuplicadas.tsx";
import { Aviso, Modal } from "./ui.tsx";
import type { CriancaDuplicada, GrupoDuplicadas } from "./tipos.ts";

const POR_PAGINA = 10;

function plural(n: number, um: string, varios: string) {
  return `${n} ${n === 1 ? um : varios}`;
}

function Ficha({ c, escolhida, aoEscolher, nomeGrupo }: {
  c: CriancaDuplicada;
  escolhida: boolean;
  aoEscolher: () => void;
  nomeGrupo: string;
}) {
  return (
    <label
      className={`block cursor-pointer rounded-xl border p-3 text-sm transition ${
        escolhida ? "border-green-600 bg-green-50 ring-1 ring-green-600" : "border-borda bg-white hover:bg-stone-50"
      }`}
    >
      <span className="mb-1 flex items-center gap-2">
        <input type="radio" name={`manter-${nomeGrupo}`} checked={escolhida} onChange={aoEscolher} className="accent-green-700" />
        <span className="font-bold text-stone-900">Código V {c.codigo_v}</span>
        {escolhida ? (
          <span className="ml-auto rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800">fica</span>
        ) : (
          <span className="ml-auto rounded-full bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-600">será desligada</span>
        )}
      </span>
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-0.5 text-stone-700">
        <dt className="text-stone-500">Nascimento</dt>
        <dd>{c.data_nascimento ? formatarDataBR(c.data_nascimento) : "—"}</dd>
        <dt className="text-stone-500">Responsável</dt>
        <dd className="truncate" title={c.responsavel ?? ""}>{c.responsavel ?? "—"}</dd>
        <dt className="text-stone-500">Telefone</dt>
        <dd>{c.telefone ?? "—"}</dd>
        <dt className="text-stone-500">Distrito</dt>
        <dd>{c.distrito ?? "—"}</dd>
        <dt className="text-stone-500">Salas</dt>
        <dd>{c.salas.length ? c.salas.join(" | ") : <span className="text-stone-400">nenhuma</span>}</dd>
        <dt className="text-stone-500">Histórico</dt>
        <dd>{plural(c.presencas, "presença", "presenças")} · {plural(c.registros, "registro", "registros")}</dd>
      </dl>
    </label>
  );
}

function CartaoGrupo({ grupo, aoResolver }: { grupo: GrupoDuplicadas; aoResolver: (mensagem: string) => void }) {
  const [manter, setManter] = useState(grupo.sugerida);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ficando = grupo.criancas.find((c) => c.id === manter)!;
  const saindo = grupo.criancas.filter((c) => c.id !== manter);

  async function juntar() {
    const codigos = saindo.map((c) => c.codigo_v).join(", ");
    if (!window.confirm(
      `Juntar em ${ficando.codigo_v}? As matrículas, presenças e registros de ${codigos} passam para ${ficando.codigo_v}, ` +
      `os dados que faltarem são completados e ${codigos} ${saindo.length === 1 ? "é desligada" : "são desligadas"}. ` +
      "Tudo fica no histórico de auditoria.",
    )) return;
    setSalvando(true);
    setErro(null);
    try {
      let presencas = 0;
      let matriculas = 0;
      for (const c of saindo) {
        const r = await api.juntarCriancas(manter, c.id);
        presencas += r.presencas;
        matriculas += r.matriculas;
      }
      aoResolver(`${grupo.nome}: juntada em ${ficando.codigo_v} (${plural(matriculas, "matrícula", "matrículas")} e ${plural(presencas, "presença", "presenças")} levadas).`);
    } catch (e) {
      setErro(textoDoErro(e));
      setSalvando(false);
    }
  }

  async function diferentes() {
    setSalvando(true);
    setErro(null);
    try {
      const ids = grupo.criancas.map((c) => c.id);
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) await api.marcarComoDiferentes(ids[i], ids[j]);
      aoResolver(`${grupo.nome}: marcadas como pessoas diferentes.`);
    } catch (e) {
      setErro(textoDoErro(e));
      setSalvando(false);
    }
  }

  return (
    <article className="rounded-2xl border border-borda bg-stone-50/60 p-4">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="font-extrabold text-stone-900">{grupo.nome}</h3>
        {grupo.nome_diferente && (
          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-800">nome escrito diferente, mesmo nascimento</span>
        )}
        {grupo.confianca === "alta" ? (
          <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800">mesmos dados: quase certo que é a mesma criança</span>
        ) : (
          <span className="rounded-full bg-amarelo-100 px-2 py-0.5 text-xs font-bold text-amarelo-700">⚠ nascimento ou responsável diferente: confira</span>
        )}
      </header>
      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      <div className={`grid gap-3 ${grupo.criancas.length > 2 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
        {grupo.criancas.map((c) => (
          <Ficha key={c.id} c={c} escolhida={c.id === manter} aoEscolher={() => setManter(c.id)} nomeGrupo={String(grupo.sugerida)} />
        ))}
      </div>
      <footer className="mt-3 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          disabled={salvando}
          onClick={() => void diferentes()}
          className="rounded-xl border border-borda bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
        >
          São pessoas diferentes
        </button>
        <button
          type="button"
          disabled={salvando}
          onClick={() => void juntar()}
          className="rounded-xl bg-green-700 px-4 py-2 text-sm font-bold text-white hover:bg-green-800 disabled:opacity-50"
        >
          {salvando ? "Juntando..." : `Juntar em ${ficando.codigo_v}`}
        </button>
      </footer>
    </article>
  );
}

/** Crianças cadastradas mais de uma vez: compara lado a lado e junta (ou marca como pessoas diferentes). */
export default function JuntarDuplicadas({ aoFechar, aoMudar }: { aoFechar: () => void; aoMudar: () => void }) {
  const [grupos, setGrupos] = useState<GrupoDuplicadas[] | null>(null);
  const [filtro, setFiltro] = useState<"" | "alta" | "conferir">("");
  const [pagina, setPagina] = useState(1);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [baixando, setBaixando] = useState(false);
  const [conciliando, setConciliando] = useState(false);

  function carregar() {
    setGrupos(null);
    api.duplicadas().then(setGrupos).catch((e: unknown) => setErro(textoDoErro(e)));
  }

  async function baixar() {
    setBaixando(true);
    try {
      await api.baixarDuplicadas();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setBaixando(false);
    }
  }

  useEffect(carregar, []);

  const visiveis = useMemo(() => (grupos ?? []).filter((g) => !filtro || g.confianca === filtro), [grupos, filtro]);
  const paginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  const pagAtual = Math.min(pagina, paginas);
  const daPagina = visiveis.slice((pagAtual - 1) * POR_PAGINA, pagAtual * POR_PAGINA);
  const contar = (c: "alta" | "conferir") => (grupos ?? []).filter((g) => g.confianca === c).length;

  function resolvido(grupo: GrupoDuplicadas, mensagem: string) {
    setGrupos((atual) => (atual ?? []).filter((g) => g !== grupo));
    setAviso(mensagem);
    aoMudar();
  }

  return (
    <Modal
      largo
      titulo="Possíveis crianças duplicadas"
      subtitulo="Crianças ativas com o mesmo nome (ou nome quase igual e mesmo nascimento). Já vem marcado o cadastro da primeira importação: ele fica com o nome e o Código V, e as salas e o histórico do outro passam para ele."
      aoFechar={aoFechar}
    >
      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      {aviso && <Aviso tipo="ok" aoFechar={() => setAviso(null)}>{aviso}</Aviso>}
      {conciliando ? (
        <ConciliacaoDuplicadas
          aoVoltar={() => setConciliando(false)}
          aoAplicar={(mensagem) => {
            setConciliando(false);
            setAviso(mensagem);
            setPagina(1);
            carregar();
            aoMudar();
          }}
        />
      ) : grupos === null ? (
        <p className="py-10 text-center text-stone-500">Procurando...</p>
      ) : grupos.length === 0 ? (
        <p className="py-10 text-center text-stone-600">Nenhuma duplicada encontrada. 🎉</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="radiogroup" aria-label="Filtrar" className="flex flex-wrap rounded-xl bg-stone-100 p-1 text-sm">
            {([["", `Todas (${grupos.length})`], ["alta", `Quase certas (${contar("alta")})`], ["conferir", `Para conferir (${contar("conferir")})`]] as const).map(([v, r]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={filtro === v}
                onClick={() => {
                  setFiltro(v);
                  setPagina(1);
                }}
                className={`rounded-lg px-3 py-1 font-semibold ${filtro === v ? "bg-white text-marca-700 shadow-sm" : "text-stone-600"}`}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setConciliando(true)}
            title="Aplicar a planilha de conciliação com a lista oficial"
            className="rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-sm font-bold text-green-800 hover:bg-green-100"
          >
            ⬆ Aplicar conciliação
          </button>
          <button
            type="button"
            onClick={() => void baixar()}
            disabled={baixando}
            title="Uma linha por cadastro, agrupadas, com a sugestão de qual fica"
            className="rounded-xl border border-amarelo-200 bg-amarelo-50 px-4 py-2 text-sm font-bold text-amarelo-700 hover:bg-amarelo-100 disabled:opacity-50"
          >
            ⬇ {baixando ? "Gerando..." : "Exportar planilha"}
          </button>
          </div>
          </div>
          <div className="space-y-3">
            {daPagina.map((g) => (
              <CartaoGrupo key={g.criancas.map((c) => c.id).join("-")} grupo={g} aoResolver={(m) => resolvido(g, m)} />
            ))}
          </div>
          {paginas > 1 && (
            <nav className="flex items-center justify-center gap-3 text-sm">
              <button type="button" disabled={pagAtual <= 1} onClick={() => setPagina(pagAtual - 1)} className="rounded-lg border border-borda px-3 py-1.5 font-semibold disabled:opacity-40">
                ‹ Anterior
              </button>
              <span className="text-stone-600">Página {pagAtual} de {paginas}</span>
              <button type="button" disabled={pagAtual >= paginas} onClick={() => setPagina(pagAtual + 1)} className="rounded-lg border border-borda px-3 py-1.5 font-semibold disabled:opacity-40">
                Próxima ›
              </button>
            </nav>
          )}
        </>
      )}
    </Modal>
  );
}
