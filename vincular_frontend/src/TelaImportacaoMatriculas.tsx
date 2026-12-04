import { useRef, useState } from "react";

import { api, textoDoErro } from "./api.ts";
import { formatarDataBR } from "./criancaForm.ts";
import Icone from "./Icones.tsx";
import { Numero, Passos } from "./ImportacaoComum.tsx";
import type { ResultadoMatriculas } from "./tipos.ts";

const TAMANHO_MAXIMO = 15 * 1024 * 1024;
const MAXIMO_ARQUIVOS = 10;

const REGRAS = [
  "Uma planilha por dia da semana. Pode enviar as 5 de uma vez.",
  "Cada aba é uma sala; o bloco D1 é o 1º horário (13:30–15h) e o D2 é o 2º (15:30–17h). No sistema, a turma vira A1, A2... (letra do dia + horário).",
  "Cada sala + dia + horário vira uma turma. A criança pode ter uma atividade no 1º e outra no 2º horário do mesmo dia.",
  "Abas “Sem grupo”, de frequência e sem crianças são ignoradas.",
  "Quem não está no cadastro é cadastrado (sem Código V, o sistema gera).",
  "Sem limite de vagas: entra como está na planilha. O que foge das regras aparece nos avisos.",
  "Reimportar as mesmas planilhas não duplica matrículas.",
];

function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function tamanho(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function agruparPorMotivo(itens: { aba: string; motivo: string }[]): [string, string[]][] {
  const grupos = new Map<string, string[]>();
  for (const { aba, motivo } of itens) grupos.set(motivo, [...(grupos.get(motivo) ?? []), aba]);
  return [...grupos.entries()];
}

function Secao({ titulo, total, cor = "border-borda", children }: {
  titulo: string; total?: number; cor?: string; children: React.ReactNode;
}) {
  return (
    <section className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${cor}`}>
      <h2 className="border-b border-borda px-4 py-3 font-extrabold">
        {titulo}
        {total !== undefined && <span className="ml-1 font-semibold text-stone-400">({total})</span>}
      </h2>
      {children}
    </section>
  );
}

export default function ImportacaoMatriculas() {
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [ano, setAno] = useState(new Date().getFullYear());
  const [inicio, setInicio] = useState(hojeISO());
  const [previa, setPrevia] = useState<ResultadoMatriculas | null>(null);
  const [concluido, setConcluido] = useState<ResultadoMatriculas | null>(null);
  const [ocupado, setOcupado] = useState<"conferindo" | "importando" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  function adicionar(lista: FileList | null | undefined) {
    if (!lista) return;
    setPrevia(null);
    setConcluido(null);
    setErro(null);
    const novos = Array.from(lista);
    const invalido = novos.find((a) => !/\.xlsx$/i.test(a.name));
    if (invalido) {
      setErro(`“${invalido.name}” não é .xlsx. Se estiver em .xls, salve como .xlsx no Excel.`);
      return;
    }
    const grande = novos.find((a) => a.size > TAMANHO_MAXIMO);
    if (grande) {
      setErro(`“${grande.name}” é maior que 15 MB.`);
      return;
    }
    setArquivos((atuais) => {
      const nomes = new Set(novos.map((a) => a.name));
      const juntos = [...atuais.filter((a) => !nomes.has(a.name)), ...novos];
      if (juntos.length > MAXIMO_ARQUIVOS) setErro(`Envie no máximo ${MAXIMO_ARQUIVOS} planilhas de uma vez.`);
      return juntos.slice(0, MAXIMO_ARQUIVOS).sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));
    });
    if (entrada.current) entrada.current.value = "";
  }

  function remover(nome: string) {
    setPrevia(null);
    setArquivos((atuais) => atuais.filter((a) => a.name !== nome));
  }

  function recomecar() {
    setArquivos([]);
    setPrevia(null);
    setConcluido(null);
    setErro(null);
  }

  async function enviar(confirmar: boolean) {
    setOcupado(confirmar ? "importando" : "conferindo");
    setErro(null);
    try {
      const resultado = await api.importarMatriculas(arquivos, ano, inicio, confirmar);
      if (confirmar) {
        setConcluido(resultado);
        setPrevia(null);
      } else {
        setPrevia(resultado);
      }
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(null);
    }
  }

  function confirmar() {
    if (!previa) return;
    const partes = [`Matricular ${previa.criancas} criança(s) nas salas e turmas de ${previa.ano}?`];
    if (previa.criancas_novas.length > 0) partes.push(`${previa.criancas_novas.length} criança(s) serão cadastradas.`);
    if (previa.salas_novas > 0) partes.push(`${previa.salas_novas} sala(s) serão criadas.`);
    if (previa.matriculas_desfeitas.length > 0)
      partes.push(`${previa.matriculas_desfeitas.length} matrícula(s) feitas pelo Código V errado serão desfeitas.`);
    if (window.confirm(partes.join(" "))) void enviar(true);
  }

  const nadaAGravar = previa !== null && previa.matriculas_novas === 0 && previa.matriculas_desfeitas.length === 0;

  if (concluido) {
    return (
      <section className="flex flex-col items-center gap-4 rounded-2xl border border-borda bg-white p-8 text-center shadow-sm">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-amarelo-100 text-amarelo-700">
          <Icone nome="presenca" className="h-8 w-8" />
        </span>
        <div role="status">
          <p className="text-2xl font-extrabold">Matrículas gravadas!</p>
          <p className="mt-1 text-stone-600">
            <strong className="text-laranja-600">{concluido.criancas}</strong> criança(s) em{" "}
            <strong className="text-amarelo-700">{concluido.salas.length}</strong> sala(s), a partir de{" "}
            {formatarDataBR(concluido.inicio)}. {concluido.salas_novas} sala(s) e {concluido.turmas_novas} turma(s)
            criadas.
          </p>
          <p className="mt-1 text-sm text-stone-500">Confira em Salas e turmas, escolhendo o ano {concluido.ano}.</p>
        </div>
        {concluido.criancas_novas.length > 0 && (
          <div className="w-full max-w-xl text-left">
            <p className="mb-2 text-sm font-semibold text-stone-700">
              Crianças cadastradas agora ({concluido.criancas_novas.length})
            </p>
            <ul className="max-h-64 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-borda">
              {concluido.criancas_novas.map((c) => (
                <li key={`${c.codigo_v}-${c.nome}`} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                  <span className="truncate">{c.nome}</span>
                  <span className="shrink-0 rounded-full bg-laranja-50 px-2.5 py-0.5 font-mono text-xs font-bold text-laranja-700 ring-1 ring-laranja-200">
                    {c.codigo_v}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button
          type="button"
          onClick={recomecar}
          className="rounded-xl bg-marca-600 px-5 py-3 font-bold text-white hover:bg-marca-700"
        >
          Importar outras planilhas
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <Passos atual={previa && !nadaAGravar ? 2 : previa ? 1 : 0} />

      <div className="grid gap-4 lg:grid-cols-5">
        <section className="rounded-2xl border border-borda bg-white p-5 shadow-sm lg:col-span-2">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amarelo-100 text-amarelo-700">
              <Icone nome="salas" className="h-5 w-5" />
            </span>
            Como funciona
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-stone-600">
            {REGRAS.map((regra) => (
              <li key={regra} className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-laranja-600" />
                {regra}
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-4 rounded-2xl border border-borda bg-white p-5 shadow-sm lg:col-span-3">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setArrastando(true);
            }}
            onDragLeave={() => setArrastando(false)}
            onDrop={(e) => {
              e.preventDefault();
              setArrastando(false);
              if (ocupado === null) adicionar(e.dataTransfer.files);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${
              arrastando ? "border-laranja bg-laranja-50" : "border-stone-300 hover:border-laranja hover:bg-laranja-50/60"
            }`}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-laranja-100 text-laranja-600">
              <Icone nome="importacao" className="h-6 w-6" />
            </span>
            <span className="font-bold text-stone-900">Arraste as planilhas dos dias aqui</span>
            <span className="text-sm text-stone-500">ou clique para escolher (.xlsx, até 15 MB cada)</span>
            <input
              ref={entrada}
              type="file"
              multiple
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => adicionar(e.target.files)}
              disabled={ocupado !== null}
              className="sr-only"
            />
          </label>

          {arquivos.length > 0 && (
            <ul className="divide-y divide-stone-100 rounded-xl border border-borda" aria-label="Planilhas escolhidas">
              {arquivos.map((a) => (
                <li key={a.name} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <Icone nome="historico" className="h-4 w-4 shrink-0 text-laranja-600" />
                  <span className="min-w-0 flex-1 truncate">{a.name}</span>
                  <span className="shrink-0 text-xs text-stone-500">{tamanho(a.size)}</span>
                  <button
                    type="button"
                    onClick={() => remover(a.name)}
                    disabled={ocupado !== null}
                    aria-label={`Remover ${a.name}`}
                    className="rounded-lg px-2 py-1 text-xs font-semibold text-marca-700 hover:bg-marca-50"
                  >
                    Remover
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium text-stone-700">
              Ano das turmas
              <input
                type="number"
                min={2000}
                max={2100}
                value={ano}
                onChange={(e) => {
                  setAno(Number(e.target.value));
                  setPrevia(null);
                }}
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-stone-700">
              Matrículas valem a partir de
              <input
                type="date"
                value={inicio}
                onChange={(e) => {
                  setInicio(e.target.value);
                  setPrevia(null);
                }}
                className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => void enviar(false)}
            disabled={arquivos.length === 0 || !inicio || ocupado !== null}
            className="rounded-xl bg-marca-600 px-4 py-3 font-bold text-white hover:bg-marca-700 disabled:opacity-40"
          >
            {ocupado === "conferindo"
              ? "Lendo as planilhas... (pode levar alguns segundos)"
              : previa
                ? "Conferir de novo"
                : `Conferir ${arquivos.length || ""} planilha(s)`}
          </button>
          <p className="text-center text-xs text-stone-500">
            Conferir não grava nada: primeiro você vê as salas, as crianças e os avisos, e depois confirma.
          </p>
        </section>
      </div>

      {erro && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {erro}
        </p>
      )}

      {previa && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Numero valor={previa.criancas} rotulo="crianças nas salas" icone="crianca" cor="bg-laranja-100 text-laranja-700" />
            <Numero valor={previa.salas.length} rotulo={`salas (${previa.salas_novas} novas)`} icone="salas" cor="bg-amarelo-100 text-amarelo-700" />
            <Numero valor={previa.criancas_novas.length} rotulo="a cadastrar" icone="crianca" cor="bg-marca-50 text-marca-700" />
            <Numero valor={previa.ja_existiam} rotulo="já matriculadas" icone="presenca" cor="bg-stone-100 text-stone-500" />
            <Numero
              valor={previa.avisos.length + previa.ignoradas.length}
              rotulo="avisos"
              icone="alerta"
              cor={previa.avisos.length + previa.ignoradas.length > 0 ? "bg-amarelo-400 text-white" : "bg-stone-100 text-stone-400"}
            />
          </div>

          <Secao titulo="Planilhas lidas" total={previa.arquivos.length}>
            <ul className="divide-y divide-stone-100">
              {previa.arquivos.map((a) => (
                <li key={a.arquivo} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="rounded-full bg-marca-50 px-2 py-0.5 text-xs font-bold text-marca-700 ring-1 ring-marca-200">
                      {a.letra}
                    </span>
                    <span className="font-semibold">{a.dia}</span>
                    <span className="text-stone-500">
                      {a.salas} sala(s) · {a.linhas} linha(s) · {a.arquivo}
                    </span>
                  </div>
                  {agruparPorMotivo(a.abas_ignoradas).map(([motivo, abas]) => (
                    <p key={motivo} className="mt-1 text-xs text-stone-500">
                      <span className="font-semibold">Ignoradas, {motivo}:</span> {abas.join(", ")}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </Secao>

          <Secao titulo="Salas" total={previa.salas.length}>
            <ul className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
              {previa.salas.map((s) => (
                <li
                  key={s.nome}
                  title={`Abas: ${s.variantes.join(", ")}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-borda px-3 py-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{s.nome}</span>
                    {s.variantes.length > 1 && (
                      <span className="block truncate text-xs text-stone-500">junta: {s.variantes.join(" · ")}</span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {s.nova && (
                      <span className="rounded-full bg-laranja-50 px-2 py-0.5 text-xs font-medium text-laranja-700 ring-1 ring-laranja-200">
                        nova
                      </span>
                    )}
                    <span className="text-xs text-stone-500">{s.criancas} crianças</span>
                  </span>
                </li>
              ))}
            </ul>
          </Secao>

          {(previa.avisos.length > 0 || previa.ignoradas.length > 0) && (
            <Secao titulo="Avisos para conferir" total={previa.avisos.length + previa.ignoradas.length} cor="border-amarelo-200">
              <p className="border-b border-amarelo-200 bg-amarelo-50 px-4 py-2 text-sm text-amarelo-700">
                Nada disso impede a importação. As linhas marcadas como <strong>fica de fora</strong> não serão
                matriculadas; o resto entra como está na planilha.
              </p>
              <ul className="max-h-96 divide-y divide-stone-100 overflow-y-auto">
                {previa.ignoradas.map((i) => (
                  <li key={`i-${i.onde}`} className="px-4 py-2 text-sm">
                    <span className="mr-2 rounded-full bg-marca-50 px-2 py-0.5 text-xs font-bold text-marca-700 ring-1 ring-marca-200">
                      fica de fora
                    </span>
                    <span className="text-xs text-stone-500">{i.onde}</span>
                    <p className="mt-0.5 text-stone-700">{i.motivo}</p>
                  </li>
                ))}
                {previa.avisos.map((a, n) => (
                  <li key={`a-${n}`} className="px-4 py-2 text-sm">
                    <span className="font-semibold">{a.crianca}</span>{" "}
                    <span className="text-xs text-stone-500">{a.onde}</span>
                    <p className="mt-0.5 text-stone-700">{a.mensagem}</p>
                  </li>
                ))}
              </ul>
            </Secao>
          )}

          {previa.matriculas_desfeitas.length > 0 && (
            <Secao titulo="Matrículas que serão desfeitas" total={previa.matriculas_desfeitas.length}>
              <p className="border-b border-borda px-4 py-2 text-sm text-stone-600">
                A planilha tem o Código V destas crianças na linha de outra criança. Uma importação anterior
                matriculou a criança errada; a matrícula sai e a criança certa entra no lugar.
              </p>
              <ul className="max-h-72 divide-y divide-stone-100 overflow-y-auto">
                {previa.matriculas_desfeitas.map((m) => (
                  <li key={`${m.codigo_v}-${m.turma}`} className="flex flex-wrap items-baseline gap-x-2 px-4 py-2 text-sm">
                    <span className="font-medium">{m.crianca}</span>
                    <span className="text-xs text-stone-500">Código V {m.codigo_v} · sai de {m.turma}</span>
                    <span className="text-xs text-stone-400">{m.onde}</span>
                  </li>
                ))}
              </ul>
            </Secao>
          )}

          {previa.criancas_novas.length > 0 && (
            <Secao titulo="Crianças que não estão no cadastro" total={previa.criancas_novas.length}>
              <p className="border-b border-borda px-4 py-2 text-sm text-stone-600">
                Serão cadastradas com os dados da planilha (nome, nascimento, mãe e WhatsApp).
              </p>
              <ul className="max-h-72 divide-y divide-stone-100 overflow-y-auto">
                {previa.criancas_novas.map((c) => (
                  <li key={`${c.codigo_v}-${c.nome}`} className="flex flex-wrap items-baseline gap-x-2 px-4 py-2 text-sm">
                    <span className="font-medium">{c.nome}</span>
                    {c.codigo_v ? (
                      <span className="text-xs text-stone-500">Código V {c.codigo_v}</span>
                    ) : (
                      <span className="rounded-full bg-laranja-50 px-2 py-0.5 text-xs font-medium text-laranja-700 ring-1 ring-laranja-200">
                        Código V será gerado
                      </span>
                    )}
                    {c.onde && <span className="text-xs text-stone-400">{c.onde}</span>}
                  </li>
                ))}
              </ul>
            </Secao>
          )}

          <div className="sticky bottom-3 flex flex-col gap-2 rounded-2xl border border-borda bg-white/95 px-4 py-3 shadow-md backdrop-blur sm:flex-row sm:items-center sm:justify-end">
            <p className="text-sm text-stone-500 sm:mr-auto">
              Turmas de {previa.ano}, a partir de {formatarDataBR(previa.inicio)} · {previa.matriculas_novas} matrícula(s)
              {previa.matriculas_desfeitas.length > 0 && ` · ${previa.matriculas_desfeitas.length} desfeita(s)`}
            </p>
            <button
              type="button"
              onClick={recomecar}
              disabled={ocupado !== null}
              className="rounded-xl border border-stone-300 px-4 py-2.5 font-medium text-stone-700 hover:bg-stone-100"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmar}
              disabled={nadaAGravar || ocupado !== null}
              className="rounded-xl bg-marca-600 px-5 py-2.5 font-bold text-white hover:bg-marca-700 disabled:opacity-40"
            >
              {ocupado === "importando"
                ? "Gravando... (pode levar alguns segundos)"
                : nadaAGravar
                  ? "Tudo já está matriculado"
                  : `Confirmar matrículas (${previa.criancas} crianças)`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
