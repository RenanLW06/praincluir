import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api, carregarFoto, ErroApi, textoDoErro } from "./api.ts";
import { hojeISO } from "./calendario.ts";
import {
  acrescentarObservacao, camposAlterados, errosDosCampos, formDe, formVazio, montarMultipart,
  SUGESTOES_IMPORTANTES, validarForm,
} from "./criancaForm.ts";
import type { CampoForm, ErrosForm, FormCrianca as Form } from "./criancaForm.ts";
import type { Crianca } from "./tipos.ts";

export const CAMPO_CSS =
  "mt-1 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-base focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200 disabled:bg-stone-100 disabled:text-stone-500";

const TAMANHO_MAXIMO_FOTO = 5 * 1024 * 1024;

interface CampoProps {
  rotulo: string;
  erro?: string;
  dica?: string;
  obrigatorio?: boolean;
  children: ReactNode;
}

function Campo({ rotulo, erro, dica, obrigatorio, children }: CampoProps) {
  return (
    <label className="block text-sm font-medium text-stone-700">
      {rotulo}
      {obrigatorio && <span className="text-red-600"> *</span>}
      {children}
      {erro ? (
        <span className="mt-1 block text-xs font-normal text-red-600">{erro}</span>
      ) : (
        dica && <span className="mt-1 block text-xs font-normal text-stone-500">{dica}</span>
      )}
    </label>
  );
}

/** Baixa a foto protegida (com login) e devolve um endereço que o <img> consegue mostrar. */
function useFoto(foto: string | null): string | null {
  const [carregada, setCarregada] = useState<{ de: string; url: string } | null>(null);
  useEffect(() => {
    if (!foto) return;
    let ativo = true;
    carregarFoto(foto)
      .then((url) => {
        if (ativo) setCarregada({ de: foto, url });
      })
      .catch(() => undefined); // sem foto: mostra as iniciais
    return () => {
      ativo = false;
    };
  }, [foto]);
  return foto && carregada?.de === foto ? carregada.url : null;
}

export function Iniciais({ nome, foto, tamanho = "h-10 w-10" }: { nome: string; foto: string | null; tamanho?: string }) {
  const url = useFoto(foto);
  if (url) {
    return <img src={url} alt="" className={`${tamanho} shrink-0 rounded-full object-cover border border-borda`} />;
  }
  const letras = nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
  // Cor fixa por nome, alternando entre vermelho, laranja e amarelo.
  const cores = ["bg-marca-100 text-marca-700", "bg-laranja-100 text-laranja-700", "bg-amarelo-100 text-amarelo-700"];
  const cor = cores[[...nome].reduce((soma, c) => soma + c.charCodeAt(0), 0) % cores.length];
  return (
    <span className={`${tamanho} flex shrink-0 items-center justify-center rounded-full text-sm font-bold ${cor}`}>
      {letras || "?"}
    </span>
  );
}

interface Props {
  /** Criança a editar; `null` para um cadastro novo. */
  crianca: Crianca | null;
  aoFechar: () => void;
  aoSalvar: (crianca: Crianca, nova: boolean) => void;
}

export default function FormCrianca({ crianca, aoFechar, aoSalvar }: Props) {
  const [form, setForm] = useState<Form>(() => (crianca ? formDe(crianca) : formVazio()));
  // undefined = não mexer; null = remover; File = trocar
  const [foto, setFoto] = useState<File | null | undefined>(undefined);
  const [erros, setErros] = useState<ErrosForm>({});
  const [salvando, setSalvando] = useState(false);
  const entradaFoto = useRef<HTMLInputElement>(null);
  const editando = crianca !== null;

  const previaFoto = useMemo(() => (foto ? URL.createObjectURL(foto) : null), [foto]);
  useEffect(() => () => {
    if (previaFoto) URL.revokeObjectURL(previaFoto);
  }, [previaFoto]);
  const fotoAtual = foto === undefined ? (crianca?.foto ?? null) : previaFoto;

  const alteracoes = camposAlterados(form, crianca);
  const mudou = Object.keys(alteracoes).length > 0 || foto !== undefined;

  // Fecha com Esc (pedindo confirmação se houver mudanças).
  useEffect(() => {
    const teclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") fechar();
    };
    window.addEventListener("keydown", teclar);
    return () => window.removeEventListener("keydown", teclar);
  });

  function fechar() {
    if (salvando) return;
    if (mudou && !window.confirm("As alterações não foram salvas. Deseja descartá-las?")) return;
    aoFechar();
  }

  function alterar<C extends CampoForm>(campo: C, valor: Form[C]) {
    setForm((atual) => ({ ...atual, [campo]: valor }));
    setErros((atual) => ({ ...atual, [campo]: undefined, geral: undefined }));
  }

  function escolherFoto(arquivo: File | undefined) {
    if (!arquivo) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(arquivo.type)) {
      setErros((e) => ({ ...e, foto: "Escolha uma foto em JPG, PNG ou WEBP." }));
    } else if (arquivo.size > TAMANHO_MAXIMO_FOTO) {
      setErros((e) => ({ ...e, foto: "A foto deve ter no máximo 5 MB." }));
    } else {
      setErros((e) => ({ ...e, foto: undefined }));
      setFoto(arquivo);
    }
    if (entradaFoto.current) entradaFoto.current.value = "";
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const problemas = validarForm(form, hojeISO(), editando);
    if (Object.keys(problemas).length > 0) {
      setErros(problemas);
      return;
    }
    if (!mudou) {
      aoFechar();
      return;
    }
    if (
      editando && crianca.ativo && !form.ativo &&
      !window.confirm(
        `Desligar ${crianca.nome}? Ela deixa de aparecer na presença. ` +
          "O histórico é mantido e ela pode ser reativada depois.",
      )
    ) {
      return;
    }
    setSalvando(true);
    setErros({});
    try {
      const corpo = foto === undefined ? alteracoes : montarMultipart(alteracoes, foto);
      const salva = await api.salvarCrianca(crianca?.id ?? null, corpo);
      aoSalvar(salva, !editando);
    } catch (e) {
      const porCampo = e instanceof ErroApi ? errosDosCampos(e.dados) : {};
      setErros(Object.keys(porCampo).length > 0 ? porCampo : { geral: textoDoErro(e) });
      setSalvando(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-20 flex items-end justify-center bg-stone-900/40 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) fechar();
      }}
    >
      <form
        onSubmit={salvar}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-form-crianca"
        className="flex max-h-[95vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <div>
            <h2 id="titulo-form-crianca" className="text-lg font-bold text-stone-900">
              {editando ? "Editar criança" : "Nova criança"}
            </h2>
            {editando && <p className="text-xs text-stone-500">Código V: {crianca.codigo_v}</p>}
          </div>
          <button
            type="button"
            onClick={fechar}
            aria-label="Fechar"
            className="rounded-xl px-3 py-1.5 text-xl leading-none text-stone-500 hover:bg-stone-100"
          >
            ×
          </button>
        </header>

        <div className="space-y-5 overflow-y-auto px-5 py-4">
          <div className="flex items-center gap-4">
            <Iniciais nome={form.nome} foto={fotoAtual} tamanho="h-20 w-20" />
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => entradaFoto.current?.click()}
                  disabled={salvando}
                  className="rounded-xl border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  {fotoAtual ? "Trocar foto" : "Adicionar foto"}
                </button>
                {fotoAtual && (
                  <button
                    type="button"
                    onClick={() => setFoto(crianca?.foto ? null : undefined)}
                    disabled={salvando}
                    className="rounded-xl border border-stone-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
                  >
                    Remover foto
                  </button>
                )}
                {foto !== undefined && crianca?.foto && (
                  <button
                    type="button"
                    onClick={() => setFoto(undefined)}
                    className="rounded-xl px-3 py-1.5 text-sm text-stone-500 underline"
                  >
                    Desfazer
                  </button>
                )}
              </div>
              {erros.foto ? (
                <p className="text-xs text-red-600">{erros.foto}</p>
              ) : (
                <p className="text-xs text-stone-500">JPG ou PNG, até 5 MB.</p>
              )}
              <input
                ref={entradaFoto}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => escolherFoto(e.target.files?.[0])}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Campo rotulo="Nome completo" erro={erros.nome} obrigatorio>
                <input
                  className={CAMPO_CSS}
                  value={form.nome}
                  onChange={(e) => alterar("nome", e.target.value)}
                  autoFocus={!editando}
                />
              </Campo>
            </div>
            <Campo rotulo="Data de nascimento" erro={erros.data_nascimento} obrigatorio={!editando}>
              <input
                type="date"
                className={CAMPO_CSS}
                value={form.data_nascimento}
                max={hojeISO()}
                onChange={(e) => alterar("data_nascimento", e.target.value)}
              />
            </Campo>
            <Campo
              rotulo="Código V"
              erro={erros.codigo_v}
              dica={
                editando
                  ? "Permanente: não pode ser alterado."
                  : "Deixe em branco: o sistema gera o próximo código ao salvar. Só preencha se a criança já tiver um."
              }
            >
              <input
                className={CAMPO_CSS}
                value={form.codigo_v}
                disabled={editando}
                placeholder={editando ? undefined : "Gerado automaticamente"}
                onChange={(e) => alterar("codigo_v", e.target.value)}
              />
            </Campo>
            <Campo rotulo="Responsável" erro={erros.responsavel} obrigatorio={!editando}>
              <input
                className={CAMPO_CSS}
                value={form.responsavel}
                onChange={(e) => alterar("responsavel", e.target.value)}
              />
            </Campo>
            <Campo rotulo="Telefone" erro={erros.telefone} obrigatorio={!editando}>
              <input
                type="tel"
                inputMode="tel"
                className={CAMPO_CSS}
                value={form.telefone}
                placeholder="(88) 99999-9999"
                onChange={(e) => alterar("telefone", e.target.value)}
              />
            </Campo>
            <Campo rotulo="Código RM" erro={erros.codigo_rm}>
              <input
                className={CAMPO_CSS}
                value={form.codigo_rm}
                onChange={(e) => alterar("codigo_rm", e.target.value)}
              />
            </Campo>
            <Campo rotulo="Distrito" erro={erros.distrito}>
              <input
                className={CAMPO_CSS}
                value={form.distrito}
                onChange={(e) => alterar("distrito", e.target.value)}
              />
            </Campo>
          </div>

          <fieldset className="rounded-xl border-2 border-red-200 bg-red-50/40 p-4">
            <legend className="px-1 text-sm font-bold text-red-800">⚠ Observações importantes</legend>
            <p className="mb-2 text-xs text-stone-600">
              Saúde e cuidados que todos precisam saber rápido (TEA, TDAH, alergias, sensibilidade a som...).
              Aparece em destaque na ficha, nas listas e na presença.
            </p>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {SUGESTOES_IMPORTANTES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => alterar("observacoes_importantes", acrescentarObservacao(form.observacoes_importantes, s))}
                  className="rounded-full border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-100"
                >
                  + {s}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              aria-label="Observações importantes"
              className={CAMPO_CSS}
              value={form.observacoes_importantes}
              placeholder="Ex.: TEA; hipersensível a som; alergia a amendoim"
              onChange={(e) => alterar("observacoes_importantes", e.target.value)}
            />
            {erros.observacoes_importantes && <p className="mt-1 text-xs text-red-600">{erros.observacoes_importantes}</p>}
          </fieldset>

          <fieldset className="rounded-xl border border-stone-200 p-4">
            <legend className="px-1 text-sm font-bold text-stone-700">Sobre a criança</legend>
            <p className="mb-3 text-xs text-stone-500">
              Pergunte ao responsável na hora da matrícula. Não são obrigatórias, mas ajudam muito o monitor.
            </p>
            <div className="space-y-3">
              <Campo rotulo="O que a criança gosta?" erro={erros.gosta}>
                <textarea rows={2} className={CAMPO_CSS} value={form.gosta} onChange={(e) => alterar("gosta", e.target.value)} />
              </Campo>
              <Campo rotulo="O que a criança não gosta?" erro={erros.nao_gosta}>
                <textarea rows={2} className={CAMPO_CSS} value={form.nao_gosta} onChange={(e) => alterar("nao_gosta", e.target.value)} />
              </Campo>
              <Campo rotulo="Alguma observação específica sobre ela?" erro={erros.observacao}>
                <textarea rows={2} className={CAMPO_CSS} value={form.observacao} onChange={(e) => alterar("observacao", e.target.value)} />
              </Campo>
            </div>
          </fieldset>

          {editando && (
            <fieldset className="rounded-xl border border-stone-200 p-4">
              <legend className="px-1 text-sm font-medium text-stone-700">Situação</legend>
              <div className="flex flex-wrap gap-2">
                {[
                  { valor: true, rotulo: "Ativa", ativo: "border-green-600 bg-green-600 text-white" },
                  { valor: false, rotulo: "Desligada", ativo: "border-stone-600 bg-stone-600 text-white" },
                ].map((opcao) => (
                  <button
                    key={opcao.rotulo}
                    type="button"
                    aria-pressed={form.ativo === opcao.valor}
                    onClick={() => alterar("ativo", opcao.valor)}
                    className={`rounded-xl border px-4 py-2 text-sm font-semibold ${
                      form.ativo === opcao.valor
                        ? opcao.ativo
                        : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                    }`}
                  >
                    {opcao.rotulo}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-stone-500">
                Criança desligada não aparece na presença. Nada é apagado: o histórico continua guardado.
              </p>
            </fieldset>
          )}

          {erros.geral && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
              {erros.geral}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-stone-200 px-5 py-3">
          <button
            type="button"
            onClick={fechar}
            disabled={salvando}
            className="rounded-xl border border-stone-300 px-4 py-2 font-medium text-stone-700 hover:bg-stone-100"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={salvando || (editando && !mudou)}
            className="rounded-xl bg-marca-600 px-4 py-2 font-semibold text-white hover:bg-marca-700 disabled:opacity-50"
          >
            {salvando ? "Salvando..." : editando ? "Salvar alterações" : "Cadastrar"}
          </button>
        </footer>
      </form>
    </div>
  );
}
