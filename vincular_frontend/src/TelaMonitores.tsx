import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";

import { api, textoDoErro } from "./api.ts";
import { CAMPO_CSS, Iniciais } from "./FormCrianca.tsx";
import Icone from "./Icones.tsx";
import type { NomeIconeExtra } from "./Icones.tsx";
import { Cabecalho } from "./Layout.tsx";
import {
  filtrarAcessos, salasSemMonitor, SENHA_MINIMA, sugerirLogin, textoUltimoAcesso, transferencias, validarAcesso,
} from "./monitores.ts";
import type { FiltroPerfil } from "./monitores.ts";
import type { Acesso, Perfil, Sala } from "./tipos.ts";
import { Aviso, Modal } from "./ui.tsx";

// ---------------------------------------------------------------- formulário
function FormAcesso({ acesso, salas, euId, aoFechar, aoSalvar }: {
  acesso: Acesso | null;
  salas: Sala[];
  euId: number;
  aoFechar: () => void;
  aoSalvar: (salvo: Acesso) => void;
}) {
  const novo = acesso === null;
  const eu = acesso?.id === euId;
  const [nome, setNome] = useState(acesso?.nome ?? "");
  const [login, setLogin] = useState(acesso?.login ?? "");
  const [loginEditado, setLoginEditado] = useState(!novo);
  const [perfil, setPerfil] = useState<Perfil>(acesso?.perfil ?? "monitor");
  const [ativo, setAtivo] = useState(acesso?.ativo ?? true);
  const [senha, setSenha] = useState("");
  const [verSenha, setVerSenha] = useState(false);
  const [escolhidas, setEscolhidas] = useState<number[]>(acesso?.salas ?? []);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const podeTerSalas = perfil === "monitor" && ativo;
  // Salas inativas só aparecem se já forem deste monitor.
  const opcoes = salas.filter((s) => s.ativa || escolhidas.includes(s.id));
  const vaoMudar = transferencias(escolhidas, salas, acesso?.id ?? null);

  function alternarSala(id: number) {
    setEscolhidas((atual) => (atual.includes(id) ? atual.filter((s) => s !== id) : [...atual, id]));
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const problema = validarAcesso({ nome, login, senha, novo });
    if (problema) {
      setErro(problema);
      return;
    }
    const saindo = (acesso?.salas.length ?? 0) > 0 && !podeTerSalas;
    if (acesso?.ativo && !ativo && !window.confirm(
      `Desativar o acesso de ${acesso.nome}? A pessoa não consegue mais entrar` +
      (saindo ? " e as salas dela ficam sem monitor." : "."),
    )) {
      return;
    }
    if (vaoMudar.length > 0 && podeTerSalas && !window.confirm(
      `Estas salas vão sair do monitor atual: ${vaoMudar.map((s) => `${s.nome} (${s.profissional_nome})`).join(", ")}. Continuar?`,
    )) {
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      const corpo = {
        nome: nome.trim(), login: login.trim(), perfil, ativo,
        salas: podeTerSalas ? escolhidas : [],
        ...(senha ? { password: senha } : {}),
      };
      aoSalvar(await api.salvarAcesso(acesso?.id ?? null, corpo));
    } catch (e) {
      setErro(textoDoErro(e));
      setSalvando(false);
    }
  }

  return (
    <Modal
      titulo={novo ? "Novo acesso" : `Editar ${acesso.nome}`}
      subtitulo={novo ? "Crie o login e escolha as salas que a pessoa vai atender." : `Login: ${acesso.login}`}
      aoFechar={aoFechar}
    >
      <form onSubmit={(e) => void salvar(e)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-stone-700">
            Nome <span className="text-red-600">*</span>
            <input
              className={CAMPO_CSS}
              value={nome}
              onChange={(e) => {
                setNome(e.target.value);
                if (!loginEditado) setLogin(sugerirLogin(e.target.value));
              }}
              placeholder="Ex.: Ana Souza"
              maxLength={255}
              autoFocus
            />
          </label>
          <label className="block text-sm font-medium text-stone-700">
            Login <span className="text-red-600">*</span>
            <input
              className={CAMPO_CSS}
              value={login}
              onChange={(e) => {
                setLogin(e.target.value);
                setLoginEditado(true);
              }}
              placeholder="ana.souza"
              maxLength={150}
              autoComplete="off"
            />
          </label>
        </div>

        <fieldset>
          <legend className="text-sm font-medium text-stone-700">Perfil</legend>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            {([
              { valor: "monitor", titulo: "Monitor", texto: "Vê as crianças das salas dele (a presença é feita pelo administrador)." },
              { valor: "administrador", titulo: "Administrador", texto: "Acesso completo: cadastros, salas, importação." },
            ] as const).map((o) => (
              <button
                key={o.valor}
                type="button"
                aria-pressed={perfil === o.valor}
                disabled={eu && o.valor !== "administrador"}
                onClick={() => setPerfil(o.valor)}
                className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  perfil === o.valor ? "border-marca-600 bg-marca-50 ring-2 ring-marca-100" : "border-stone-300 bg-white hover:bg-stone-50"
                }`}
              >
                <span className="block font-bold">{o.titulo}</span>
                <span className="block text-xs text-stone-500">{o.texto}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-sm font-medium text-stone-700">
            Salas que atende {podeTerSalas && <span className="font-normal text-stone-500">({escolhidas.length} escolhida(s))</span>}
          </legend>
          {!podeTerSalas ? (
            <p className="mt-1 rounded-xl bg-stone-100 px-3 py-2 text-sm text-stone-600">
              {perfil !== "monitor"
                ? "Administradores veem todas as salas; não precisam ser direcionados."
                : "Acesso inativo não atende salas."}
            </p>
          ) : opcoes.length === 0 ? (
            <p className="mt-1 rounded-xl bg-stone-100 px-3 py-2 text-sm text-stone-600">
              Nenhuma sala cadastrada ainda. Crie as salas em “Salas e turmas”.
            </p>
          ) : (
            <ul className="mt-1 grid gap-2 sm:grid-cols-2">
              {opcoes.map((s) => {
                const marcada = escolhidas.includes(s.id);
                const deOutro = s.profissional !== null && s.profissional !== acesso?.id;
                return (
                  <li key={s.id}>
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                        marcada ? "border-laranja bg-laranja-50" : "border-stone-300 bg-white hover:bg-stone-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={marcada}
                        onChange={() => alternarSala(s.id)}
                        className="mt-1 h-4 w-4 accent-marca-600"
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{s.nome}</span>
                        <span className={`block text-xs ${deOutro ? (marcada ? "font-semibold text-laranja-700" : "text-stone-500") : "text-stone-500"}`}>
                          {deOutro
                            ? marcada ? `Sai de ${s.profissional_nome}` : `Hoje com ${s.profissional_nome}`
                            : s.profissional === null ? "Sem monitor" : "Já é desta pessoa"}
                          {!s.ativa && " · sala inativa"}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>

        <label className="block text-sm font-medium text-stone-700">
          {novo ? <>Senha <span className="text-red-600">*</span></> : "Nova senha"}
          <span className="relative block">
            <input
              className={`${CAMPO_CSS} pr-20`}
              type={verSenha ? "text" : "password"}
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              placeholder={novo ? `Mínimo ${SENHA_MINIMA} caracteres` : "Deixe em branco para manter a atual"}
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setVerSenha(!verSenha)}
              className="absolute right-2 top-1/2 mt-0.5 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-semibold text-stone-600 hover:bg-stone-100"
            >
              {verSenha ? "Ocultar" : "Mostrar"}
            </button>
          </span>
          {!novo && senha && (
            <span className="mt-1 block text-xs font-normal text-stone-500">
              Ao trocar a senha, a pessoa precisa entrar de novo em todos os aparelhos.
            </span>
          )}
        </label>

        {!novo && (
          <div className="flex flex-wrap items-center gap-2">
            {[{ valor: true, rotulo: "Ativo" }, { valor: false, rotulo: "Inativo" }].map((o) => (
              <button
                key={o.rotulo}
                type="button"
                aria-pressed={ativo === o.valor}
                disabled={eu && !o.valor}
                onClick={() => setAtivo(o.valor)}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                  ativo === o.valor
                    ? o.valor ? "border-green-600 bg-green-600 text-white" : "border-stone-600 bg-stone-600 text-white"
                    : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                }`}
              >
                {o.rotulo}
              </button>
            ))}
            {eu && <span className="text-xs text-stone-500">Este é o seu acesso.</span>}
          </div>
        )}

        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <div className="flex justify-end gap-2 border-t border-borda pt-4">
          <button type="button" onClick={aoFechar} className="rounded-xl border border-stone-300 px-4 py-2 font-medium text-stone-700 hover:bg-stone-100">
            Cancelar
          </button>
          <button type="submit" disabled={salvando} className="rounded-xl bg-marca-600 px-4 py-2 font-bold text-white hover:bg-marca-700 disabled:opacity-50">
            {salvando ? "Salvando..." : novo ? "Criar acesso" : "Salvar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- tela
function Contador({ rotulo, valor, icone, cor, ativo, aoClicar }: {
  rotulo: string;
  valor: number | null;
  icone: NomeIconeExtra;
  cor: string;
  ativo: boolean;
  aoClicar: () => void;
}) {
  return (
    <button
      type="button"
      onClick={aoClicar}
      aria-pressed={ativo}
      className={`flex items-center gap-3 rounded-2xl border bg-white p-3 text-left shadow-sm transition sm:p-4 hover:-translate-y-0.5 hover:shadow-md ${
        ativo ? "border-marca-600 ring-2 ring-marca-100" : "border-borda"
      }`}
    >
      <span className={`hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl sm:flex ${cor}`}>
        <Icone nome={icone} className="h-6 w-6" />
      </span>
      <span>
        <span className="block text-2xl font-extrabold leading-none">{valor ?? "–"}</span>
        <span className="text-xs text-stone-500 sm:text-sm">{rotulo}</span>
      </span>
    </button>
  );
}

function SalasSemMonitor({ salas, monitores, aoDirecionar }: {
  salas: Sala[];
  monitores: Acesso[];
  aoDirecionar: (sala: Sala, monitorId: number) => Promise<void>;
}) {
  const [ocupada, setOcupada] = useState<number | null>(null);
  if (salas.length === 0) return null;
  return (
    <section className="rounded-2xl border border-amarelo-200 bg-amarelo-50 p-4">
      <h2 className="flex items-center gap-2 font-extrabold text-amarelo-700">
        <Icone nome="alerta" /> {salas.length === 1 ? "1 sala sem monitor" : `${salas.length} salas sem monitor`}
      </h2>
      <p className="mb-3 text-sm text-stone-600">Nenhum monitor vê as crianças destas salas. Direcione um monitor:</p>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {salas.map((s) => (
          <li key={s.id} className="flex items-center gap-2 rounded-xl border border-borda bg-white p-2 pl-3">
            <span className="min-w-0 flex-1 truncate font-semibold">{s.nome}</span>
            <select
              aria-label={`Monitor da sala ${s.nome}`}
              disabled={ocupada === s.id || monitores.length === 0}
              value=""
              onChange={(e) => {
                const id = Number(e.target.value);
                if (!id) return;
                setOcupada(s.id);
                void aoDirecionar(s, id).finally(() => setOcupada(null));
              }}
              className="w-40 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm focus:border-marca-600 focus:outline-none"
            >
              <option value="">{ocupada === s.id ? "Salvando..." : monitores.length ? "Escolher..." : "Sem monitores"}</option>
              {monitores.map((m) => (
                <option key={m.id} value={m.id}>{m.nome}</option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function TelaMonitores({ euId }: { euId: number }) {
  const [acessos, setAcessos] = useState<Acesso[] | null>(null);
  const [salas, setSalas] = useState<Sala[]>([]);
  const [perfil, setPerfil] = useState<FiltroPerfil>("monitor");
  const [inativos, setInativos] = useState(false);
  const [soSemSala, setSoSemSala] = useState(false);
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<{ acesso: Acesso | null } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function carregar() {
    const [lista, listaSalas] = await Promise.all([api.acessos(), api.salas()]);
    setAcessos(lista);
    setSalas(listaSalas);
  }

  useEffect(() => {
    carregar().catch((e: unknown) => setErro(textoDoErro(e)));
  }, []);

  const lista = useMemo(() => acessos ?? [], [acessos]);
  const visiveis = useMemo(() => {
    const filtrados = filtrarAcessos(lista, { perfil, inativos, busca });
    return soSemSala ? filtrados.filter((a) => a.perfil === "monitor" && a.ativo && a.salas.length === 0) : filtrados;
  }, [lista, perfil, inativos, busca, soSemSala]);
  const monitoresAtivos = lista.filter((a) => a.perfil === "monitor" && a.ativo);
  const semSala = monitoresAtivos.filter((a) => a.salas.length === 0).length;
  const orfas = salasSemMonitor(salas);

  async function aoSalvar(salvo: Acesso) {
    const novo = editando?.acesso === null;
    setEditando(null);
    setAviso(novo
      ? `Acesso de ${salvo.nome} criado. Login: ${salvo.login}.`
      : `${salvo.nome} atualizado${salvo.salas.length ? `: ${salvo.salas_nomes.join(", ")}` : ""}.`);
    // Recarrega tudo: salas podem ter mudado de dono.
    await carregar().catch((e: unknown) => setErro(textoDoErro(e)));
  }

  async function direcionar(sala: Sala, monitorId: number) {
    setErro(null);
    try {
      await api.salvarSala(sala.id, { profissional: monitorId });
      const monitor = lista.find((a) => a.id === monitorId);
      setAviso(`${sala.nome} agora é atendida por ${monitor?.nome ?? "o monitor"}.`);
      await carregar();
    } catch (e) {
      setErro(textoDoErro(e));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Cabecalho eyebrow="Equipe" titulo="Monitores" subtitulo="Crie acessos e direcione cada monitor às salas que ele atende." />
        <button
          type="button"
          onClick={() => {
            setAviso(null);
            setEditando({ acesso: null });
          }}
          className="mb-6 inline-flex items-center gap-2 rounded-xl bg-marca-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-marca-700"
        >
          <span className="text-lg leading-none">+</span> Novo acesso
        </button>
      </div>

      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      {aviso && <Aviso tipo="ok" aoFechar={() => setAviso(null)}>{aviso}</Aviso>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Contador rotulo="Monitores ativos" valor={acessos && monitoresAtivos.length} icone="monitores" cor="bg-marca-50 text-marca-600"
          ativo={perfil === "monitor" && !inativos && !soSemSala} aoClicar={() => { setPerfil("monitor"); setInativos(false); setSoSemSala(false); }} />
        <Contador rotulo="Monitores sem sala" valor={acessos && semSala} icone="alerta" cor="bg-laranja-50 text-laranja-700"
          ativo={soSemSala} aoClicar={() => { setPerfil("monitor"); setSoSemSala(!soSemSala); }} />
        <Contador rotulo="Salas sem monitor" valor={acessos && orfas.length} icone="salas" cor="bg-amarelo-100 text-amarelo-700"
          ativo={false} aoClicar={() => document.getElementById("salas-sem-monitor")?.scrollIntoView({ behavior: "smooth" })} />
        <Contador rotulo="Administradores" valor={acessos && lista.filter((a) => a.perfil === "administrador" && a.ativo).length}
          icone="painel" cor="bg-stone-100 text-stone-600"
          ativo={perfil === "administrador"} aoClicar={() => { setPerfil("administrador"); setSoSemSala(false); }} />
      </div>

      <div id="salas-sem-monitor">
        <SalasSemMonitor salas={orfas} monitores={monitoresAtivos} aoDirecionar={direcionar} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nome, login ou sala..."
          className="min-w-56 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200"
        />
        <div className="flex rounded-xl border border-borda bg-white p-1 shadow-sm">
          {([["monitor", "Monitores"], ["administrador", "Admins"], ["todos", "Todos"]] as const).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={perfil === valor}
              onClick={() => {
                setPerfil(valor);
                setSoSemSala(false);
              }}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${perfil === valor ? "bg-marca-600 text-white" : "text-stone-600 hover:bg-stone-100"}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={inativos}
          onClick={() => setInativos(!inativos)}
          className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${inativos ? "border-stone-600 bg-stone-600 text-white" : "border-stone-300 bg-white text-stone-600 hover:bg-stone-100"}`}
        >
          Mostrar inativos
        </button>
      </div>

      {acessos === null ? (
        <p className="text-stone-500">Carregando...</p>
      ) : visiveis.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-marca-50 text-marca-600">
            <Icone nome="monitores" className="h-7 w-7" />
          </span>
          <p className="text-lg font-extrabold">{busca ? "Ninguém encontrado" : "Nenhum acesso aqui"}</p>
          <p className="text-stone-500">{busca ? "Tente outro nome ou limpe a busca." : "Crie o primeiro acesso de monitor."}</p>
        </section>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visiveis.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => {
                  setAviso(null);
                  setEditando({ acesso: a });
                }}
                className={`group flex h-full w-full flex-col gap-3 rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-marca-200 hover:shadow-md ${
                  a.ativo ? "border-borda" : "border-dashed border-stone-300 opacity-70"
                }`}
              >
                <span className="flex items-start gap-3">
                  <Iniciais nome={a.nome} foto={null} tamanho="h-12 w-12" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-lg font-bold">{a.nome}</span>
                      {a.id === euId && <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600">você</span>}
                    </span>
                    <span className="block truncate text-sm text-stone-500">@{a.login}</span>
                  </span>
                  <Icone nome="lapis" className="h-5 w-5 text-stone-300 transition group-hover:text-marca-600" />
                </span>

                <span className="flex flex-wrap gap-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    a.perfil === "administrador" ? "bg-marca-100 text-marca-700" : "bg-amarelo-100 text-amarelo-700"
                  }`}>
                    {a.perfil === "administrador" ? "Administrador" : "Monitor"}
                  </span>
                  {!a.ativo && <span className="rounded-full bg-stone-200 px-2 py-0.5 text-xs font-semibold text-stone-700">Inativo</span>}
                </span>

                {a.perfil === "monitor" && a.ativo && (
                  a.salas_nomes.length > 0 ? (
                    <span className="flex flex-wrap gap-1.5">
                      {a.salas_nomes.map((n) => (
                        <span key={n} className="inline-flex items-center gap-1 rounded-lg bg-laranja-50 px-2 py-1 text-xs font-semibold text-laranja-700">
                          <Icone nome="salas" className="h-3.5 w-3.5" /> {n}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-laranja-700">
                      <Icone nome="alerta" className="h-4 w-4" /> Sem sala: clique para direcionar
                    </span>
                  )
                )}

                <span className="mt-auto text-xs text-stone-500">Último acesso: {textoUltimoAcesso(a.ultimo_acesso)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {editando && (
        <FormAcesso
          acesso={editando.acesso}
          salas={salas}
          euId={euId}
          aoFechar={() => setEditando(null)}
          aoSalvar={(s) => void aoSalvar(s)}
        />
      )}
    </div>
  );
}
