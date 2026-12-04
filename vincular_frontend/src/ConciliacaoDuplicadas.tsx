import { useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { Aviso } from "./ui.tsx";
import type { ResultadoConciliacao } from "./tipos.ts";

/** Aplica a planilha de conciliação com a lista oficial: envia, mostra a prévia e confirma. */
export default function ConciliacaoDuplicadas({ aoVoltar, aoAplicar }: { aoVoltar: () => void; aoAplicar: (mensagem: string) => void }) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<ResultadoConciliacao | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(confirmar: boolean, escolhido = arquivo) {
    if (!escolhido) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await api.aplicarConciliacao(escolhido, confirmar);
      if (confirmar) {
        aoAplicar(`Conciliação aplicada: ${r.juntar} junção(ões) e ${r.diferentes} par(es) marcados como crianças diferentes.`);
      } else {
        setPrevia(r);
      }
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-3">
      <button type="button" onClick={aoVoltar} className="text-sm font-semibold text-marca-700 hover:underline">
        ‹ Voltar para a lista
      </button>
      <p className="text-sm text-stone-600">
        Envie a planilha de conciliação com a lista oficial (abas “Corrigidos”, “Casos especiais” e “Pendências”).
        Os grupos corrigidos são juntados e recebem os dados oficiais; os gêmeos são marcados como crianças diferentes;
        as pendências não são alteradas. Nada é gravado antes de você confirmar.
      </p>
      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      <label className="block cursor-pointer rounded-xl border-2 border-dashed border-borda bg-stone-50 px-4 py-6 text-center text-sm hover:bg-stone-100">
        <input
          type="file"
          accept=".xlsx"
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
          <div className="grid grid-cols-3 gap-2 text-center text-sm">
            <div className="rounded-xl bg-green-50 p-3"><b className="block text-2xl text-green-800">{previa.juntar}</b>a juntar</div>
            <div className="rounded-xl bg-marca-50 p-3"><b className="block text-2xl text-marca-700">{previa.diferentes}</b>crianças diferentes</div>
            <div className="rounded-xl bg-stone-100 p-3"><b className="block text-2xl text-stone-600">{previa.pendencias}</b>pendências (sem mudança)</div>
          </div>
          {previa.avisos.length > 0 && (
            <section className="rounded-xl border border-amarelo-200">
              <h3 className="border-b border-amarelo-200 bg-amarelo-50 px-4 py-2 text-sm font-bold text-amarelo-700">
                Avisos ({previa.avisos.length})
              </h3>
              <ul className="divide-y divide-stone-100 text-sm">
                {previa.avisos.map((a, i) => (
                  <li key={i} className="px-4 py-2"><span className="text-stone-400">Grupo {a.grupo} · </span>{a.texto}</li>
                ))}
              </ul>
            </section>
          )}
          <section className="rounded-xl border border-borda">
            <h3 className="border-b border-borda px-4 py-2 text-sm font-bold text-stone-700">O que será feito ({previa.acoes.length})</h3>
            <ul className="max-h-80 divide-y divide-stone-100 overflow-y-auto text-sm">
              {previa.acoes.map((a, i) => (
                <li key={i} className="px-4 py-2"><span className="text-stone-400">Grupo {a.grupo} · </span>{a.texto}</li>
              ))}
            </ul>
          </section>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={ocupado || previa.acoes.length === 0}
              onClick={() => {
                if (window.confirm(`Aplicar a conciliação? ${previa.juntar} junção(ões) e ${previa.diferentes} par(es) de crianças diferentes. Tudo fica no histórico de auditoria.`)) void enviar(true);
              }}
              className="rounded-xl bg-green-700 px-5 py-2.5 font-bold text-white hover:bg-green-800 disabled:opacity-50"
            >
              {ocupado ? "Aplicando..." : "Aplicar no sistema"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
