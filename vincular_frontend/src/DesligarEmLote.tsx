import { useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { Aviso, Modal } from "./ui.tsx";
import type { ResultadoDesligarEmLote } from "./tipos.ts";

/** Desliga várias crianças de uma vez a partir de uma planilha com a coluna "Código V". */
export default function DesligarEmLote({ aoFechar, aoAplicar }: { aoFechar: () => void; aoAplicar: (mensagem: string) => void }) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<ResultadoDesligarEmLote | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(confirmar: boolean, escolhido = arquivo) {
    if (!escolhido) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await api.desligarEmLote(escolhido, confirmar);
      if (confirmar) aoAplicar(`${r.criancas.length} criança(s) desligada(s). Elas saem das chamadas e podem ser reativadas.`);
      else setPrevia(r);
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const n = previa?.criancas.length ?? 0;
  return (
    <Modal
      titulo="Desligar em lote"
      subtitulo="Envie uma planilha com a coluna “Código V”. Desligar não apaga nada: a criança sai das chamadas e pode ser reativada depois."
      aoFechar={aoFechar}
      rodape={previa && (
        <button
          type="button"
          disabled={ocupado || n === 0}
          onClick={() => {
            if (window.confirm(`Desligar ${n} criança(s)? Elas saem das chamadas. Tudo fica no histórico de auditoria.`)) void enviar(true);
          }}
          className="rounded-xl bg-marca-700 px-5 py-2.5 font-bold text-white hover:bg-marca-600 disabled:opacity-50"
        >
          {ocupado ? "Desligando..." : `Desligar ${n} criança(s)`}
        </button>
      )}
    >
      <div className="space-y-3">
        {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
        <label className="block cursor-pointer rounded-xl border-2 border-dashed border-borda bg-stone-50 px-4 py-6 text-center text-sm hover:bg-stone-100">
          <input
            type="file"
            accept=".xlsx,.csv"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setArquivo(f);
              setPrevia(null);
              if (f) void enviar(false, f);
            }}
          />
          <span className="font-semibold text-stone-700">{arquivo ? arquivo.name : "Escolher planilha (.xlsx)"}</span>
          {ocupado && !previa && <span className="block text-stone-500">Lendo...</span>}
        </label>
        {previa && (
          <>
            {(previa.nao_encontrados.length > 0 || previa.ja_desligadas.length > 0) && (
              <Aviso tipo="erro">
                {previa.nao_encontrados.length > 0 && <>Não estão no cadastro: {previa.nao_encontrados.join(", ")}. </>}
                {previa.ja_desligadas.length > 0 && <>Já estavam desligadas: {previa.ja_desligadas.join(", ")}.</>}
              </Aviso>
            )}
            <section className="rounded-xl border border-borda">
              <h3 className="border-b border-borda px-4 py-2 text-sm font-bold text-stone-700">Serão desligadas ({n})</h3>
              <ul className="max-h-96 divide-y divide-stone-100 overflow-y-auto text-sm">
                {previa.criancas.map((c) => (
                  <li key={c.codigo_v} className="flex flex-wrap items-baseline gap-x-2 px-4 py-2">
                    <span className="font-medium">{c.nome}</span>
                    <span className="text-xs text-stone-500">Código V {c.codigo_v}</span>
                    <span className="text-xs text-stone-400">{c.salas.length ? c.salas.join(" | ") : "sem sala"}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </Modal>
  );
}
