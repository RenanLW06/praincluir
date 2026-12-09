import { useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import { SeloCuidado } from "./CuidadosCrianca.tsx";
import { api, ErroApi, lerSessao, textoDoErro } from "./api.ts";
import { codigoTurma, dataValida, formatarData, hojeISO, nomeDoDia, nomeDoHorario } from "./calendario.ts";
import { aplicarNaTela, enfileirar, enviarFila, pendentesDe } from "./filaOffline.ts";
import type { ResultadoEnvio } from "./filaOffline.ts";
import { codigoVLido } from "./codigoV.ts";
import { Iniciais } from "./FormCrianca.tsx";
import { agruparPorMes, aulaVizinha, COR_SITUACAO, dataSugerida, diasComAula, ROTULO_SITUACAO } from "./presencaCrianca.ts";
import { Aviso, Modal } from "./ui.tsx";
import type { AulaDaCrianca, Crianca, PresencasDaCrianca, Situacao, TurmaDaCrianca } from "./tipos.ts";

const DIAS_CURTOS: Record<number, string> = { 1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo" };
const ESPERA_BUSCA_MS = 300;

const BOTOES: { valor: Situacao; rotulo: string; ativo: string }[] = [
  { valor: "presente", rotulo: "Presente", ativo: "border-green-600 bg-green-600 text-white" },
  { valor: "atrasado", rotulo: "Atrasado", ativo: "border-amber-500 bg-amber-500 text-white" },
  { valor: "ausente", rotulo: "Faltou", ativo: "border-red-600 bg-red-600 text-white" },
  { valor: "ausente_justificada", rotulo: "Justificada", ativo: "border-blue-600 bg-blue-600 text-white" },
];

function rotuloTurma(t: TurmaDaCrianca): string {
  return `${DIAS_CURTOS[t.dia_semana] ?? t.letra} · ${codigoTurma(t.letra, t.horario)} · ${t.sala}`;
}

// ---------------------------------------------------------------- leitura do crachá pela câmera
interface DetectorDeCodigo {
  detect(fonte: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type ConstrutorDetector = new (opcoes: { formats: string[] }) => DetectorDeCodigo;

function construtorDetector(): ConstrutorDetector | null {
  return (window as unknown as { BarcodeDetector?: ConstrutorDetector }).BarcodeDetector ?? null;
}

/** A câmera lê QR sozinha no Chrome/Edge do Android e do computador; nos outros, use um leitor USB ou digite o código. */
function cameraDisponivel(): boolean {
  return construtorDetector() !== null && !!navigator.mediaDevices?.getUserMedia;
}

function LeitorCamera({ aoLer, aoFechar }: { aoLer: (codigo: string) => void; aoFechar: () => void }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [lidoInvalido, setLidoInvalido] = useState<string | null>(null);
  const aoLerRef = useRef(aoLer);
  useEffect(() => {
    aoLerRef.current = aoLer;
  }, [aoLer]);

  useEffect(() => {
    let fluxo: MediaStream | null = null;
    let relogio = 0;
    let ativo = true;
    const Detector = construtorDetector();
    if (!Detector) return;
    const detector = new Detector({ formats: ["qr_code", "code_128", "code_39"] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(async (f) => {
        if (!ativo) return f.getTracks().forEach((t) => t.stop());
        fluxo = f;
        if (!video.current) return;
        video.current.srcObject = f;
        await video.current.play();
        const procurar = async () => {
          if (!ativo || !video.current) return;
          try {
            for (const achado of await detector.detect(video.current)) {
              const codigo = codigoVLido(achado.rawValue);
              if (codigo) return aoLerRef.current(codigo);
              setLidoInvalido(achado.rawValue);
            }
          } catch {
            // quadro ainda não pronto: tenta no próximo
          }
          relogio = window.setTimeout(() => void procurar(), 250);
        };
        void procurar();
      })
      .catch(() => setErro("Não deu para abrir a câmera. Permita o uso da câmera para este site (o endereço precisa ser https)."));
    return () => {
      ativo = false;
      window.clearTimeout(relogio);
      fluxo?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <Modal titulo="Ler crachá" subtitulo="Aponte a câmera para o QR do crachá." aoFechar={aoFechar}>
      {erro ? (
        <Aviso tipo="erro">{erro}</Aviso>
      ) : (
        <div className="relative overflow-hidden rounded-xl bg-black">
          <video ref={video} muted playsInline className="aspect-video w-full object-cover" />
          <div className="pointer-events-none absolute inset-0 m-auto h-1/2 w-1/2 max-w-56 rounded-xl border-4 border-white/80" aria-hidden="true" />
        </div>
      )}
      {lidoInvalido && <p className="text-sm text-stone-600">Li “{lidoInvalido}”, mas não é um Código V.</p>}
    </Modal>
  );
}

// ---------------------------------------------------------------- busca
function BuscaCrianca({ aoEscolher, campoRef }: { aoEscolher: (c: Crianca) => void; campoRef: RefObject<HTMLInputElement | null> }) {
  const [texto, setTexto] = useState("");
  const [resultados, setResultados] = useState<Crianca[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [lendo, setLendo] = useState(false);
  const pedido = useRef(0);

  useEffect(() => {
    const termo = texto.trim();
    pedido.current += 1;
    const numero = pedido.current;
    if (termo.length < 2) {
      setResultados(null);
      setBuscando(false);
      return;
    }
    setBuscando(true);
    const espera = setTimeout(() => {
      api
        .criancas({ busca: termo, comSalas: true })
        .then((pagina) => {
          if (numero === pedido.current) {
            setResultados(pagina.results);
            setErro(null);
          }
        })
        .catch((e: unknown) => {
          if (numero === pedido.current) setErro(textoDoErro(e));
        })
        .finally(() => {
          if (numero === pedido.current) setBuscando(false);
        });
    }, ESPERA_BUSCA_MS);
    return () => clearTimeout(espera);
  }, [texto]);

  function escolher(c: Crianca) {
    setTexto("");
    setResultados(null);
    aoEscolher(c);
  }

  /** Código V exato (crachá lido por leitor, câmera ou digitado + Enter): abre a criança direto. */
  async function abrirPeloCodigo(codigo: string) {
    pedido.current += 1; // descarta a busca por texto que estiver no meio do caminho
    setBuscando(true);
    try {
      const pagina = await api.criancas({ busca: codigo, comSalas: true });
      const exata = pagina.results.find((c) => c.codigo_v.toUpperCase() === codigo);
      if (exata) escolher(exata);
      else {
        setTexto(codigo);
        setResultados(pagina.results);
      }
      setErro(null);
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setBuscando(false);
    }
  }

  return (
    <div className="relative">
      <label htmlFor="busca-crianca" className="sr-only">Buscar criança</label>
      <div className="flex items-center gap-2 rounded-2xl border border-stone-300 bg-white px-4 shadow-sm focus-within:border-marca-600 focus-within:ring-2 focus-within:ring-marca-200">
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-stone-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          id="busca-crianca"
          ref={campoRef}
          type="search"
          value={texto}
          autoFocus
          autoComplete="off"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            // Enter só escolhe com Código V exato ou quando a busca achou uma criança só (evita marcar a criança errada).
            if (e.key === "Enter") {
              const codigo = codigoVLido(texto);
              if (codigo) void abrirPeloCodigo(codigo);
              else if (resultados && resultados.length === 1) escolher(resultados[0]);
            }
            if (e.key === "Escape") setTexto("");
          }}
          placeholder="Digite o nome ou o Código V (ou passe o crachá no leitor)..."
          className="min-w-0 flex-1 bg-transparent py-3.5 text-base focus:outline-none"
        />
        {buscando && <span className="text-xs text-stone-400">buscando...</span>}
        {cameraDisponivel() && (
          <button
            type="button"
            onClick={() => setLendo(true)}
            title="Ler o QR do crachá com a câmera"
            className="-mr-2 shrink-0 rounded-xl px-3 py-2 text-sm font-semibold text-marca-700 hover:bg-marca-50"
          >
            📷 <span className="hidden sm:inline">Ler crachá</span>
          </button>
        )}
      </div>
      {lendo && (
        <LeitorCamera
          aoFechar={() => {
            setLendo(false);
            campoRef.current?.focus();
          }}
          aoLer={(codigo) => {
            setLendo(false);
            void abrirPeloCodigo(codigo);
          }}
        />
      )}
      {erro && <p className="mt-2 text-sm text-red-700">{erro}</p>}
      {resultados && (
        <ul
          role="listbox"
          aria-label="Crianças encontradas"
          className="absolute left-0 right-0 z-30 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-borda bg-white p-1.5 shadow-lg"
        >
          {resultados.length === 0 ? (
            <li className="px-3 py-3 text-sm text-stone-500">Nenhuma criança encontrada com “{texto.trim()}”.</li>
          ) : (
            <>
              {resultados.length > 1 && (
                <li className="px-3 pb-1 pt-1.5 text-xs text-stone-400">{resultados.length} crianças: clique na certa ou continue digitando.</li>
              )}
              {resultados.map((c) => (
              <li key={c.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  onClick={() => escolher(c)}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-marca-50"
                >
                  <Iniciais nome={c.nome} foto={c.foto} tamanho="h-9 w-9" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-stone-800">{c.nome}</span>
                    <SeloCuidado texto={c.observacoes_importantes} />
                    <span className="block text-xs text-stone-500">
                      Código V: {c.codigo_v}
                      {c.idade !== null && ` · ${c.idade} anos`}
                    </span>
                    {c.salas && (
                      <span className={`block truncate text-xs ${c.salas.length ? "text-laranja-700" : "text-stone-400"}`}>
                        {c.salas.length ? c.salas.join("  |  ") : "Sem sala"}
                      </span>
                    )}
                  </span>
                  {!c.ativo && <span className="rounded-full bg-stone-200 px-2 py-0.5 text-xs text-stone-600">desligada</span>}
                </button>
              </li>
              ))}
            </>
          )}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- uma aula do dia
function CartaoAula({ aula, salvando, aoMarcar }: {
  aula: AulaDaCrianca;
  salvando: boolean;
  aoMarcar: (situacao: Situacao, justificativa?: string) => void;
}) {
  const [justificando, setJustificando] = useState(aula.situacao === "ausente_justificada");
  const [motivo, setMotivo] = useState(aula.justificativa ?? "");

  return (
    <li className="rounded-2xl border border-borda bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-lg font-extrabold text-stone-900">{aula.sala}</p>
          <p className="text-sm text-stone-500">Turma {codigoTurma(aula.letra, aula.horario)} · {nomeDoHorario(aula.horario)}</p>
        </div>
        <div className="flex items-center gap-2">
          {aula.realocada && (
            <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-700">Realocada neste dia</span>
          )}
          {aula.situacao ? (
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${COR_SITUACAO[aula.situacao]}`}>
              {ROTULO_SITUACAO[aula.situacao]}
            </span>
          ) : (
            <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-500">Sem registro</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={`Presença em ${aula.sala}`}>
        {BOTOES.map((b) => {
          const ativo = justificando ? b.valor === "ausente_justificada" : aula.situacao === b.valor;
          return (
            <button
              key={b.valor}
              type="button"
              disabled={salvando}
              aria-pressed={ativo}
              onClick={() => {
                if (b.valor === "ausente_justificada") {
                  setJustificando(true);
                } else {
                  setJustificando(false);
                  aoMarcar(b.valor);
                }
              }}
              className={`rounded-xl border px-2 py-2.5 text-sm font-semibold transition disabled:opacity-60 ${
                ativo ? b.ativo : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
              }`}
            >
              {b.rotulo}
            </button>
          );
        })}
      </div>

      {justificando && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start">
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            disabled={salvando}
            rows={2}
            placeholder="Motivo da falta (obrigatório)"
            aria-label={`Motivo da falta em ${aula.sala}`}
            className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
          />
          <button
            type="button"
            disabled={salvando || !motivo.trim() || (aula.situacao === "ausente_justificada" && motivo.trim() === aula.justificativa)}
            onClick={() => aoMarcar("ausente_justificada", motivo.trim())}
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Salvar justificativa
          </button>
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------- tela
const SINCRONIZAR_A_CADA_MS = 30_000;

/** Marcações guardadas sem internet: envia sozinho quando a conexão volta (e a cada 30 s). */
function useFilaOffline() {
  const usuario = lerSessao()?.usuario.id ?? null;
  const [pendentes, setPendentes] = useState(() => (usuario === null ? 0 : pendentesDe(localStorage, usuario).length));
  const [ultimoEnvio, setUltimoEnvio] = useState<ResultadoEnvio | null>(null);
  const enviando = useRef(false);

  const sincronizar = useRef(async () => {
    if (usuario === null || enviando.current || pendentesDe(localStorage, usuario).length === 0) return;
    enviando.current = true;
    try {
      const r = await enviarFila(localStorage, usuario, (p) =>
        api.marcarPresenca(p.crianca, { data: p.data, turma: p.turma, situacao: p.situacao, justificativa: p.justificativa }));
      setPendentes(r.restantes);
      if (r.enviadas || r.recusadas.length) setUltimoEnvio(r);
    } finally {
      enviando.current = false;
    }
  });

  useEffect(() => {
    const tentar = () => void sincronizar.current();
    tentar();
    window.addEventListener("online", tentar);
    const relogio = window.setInterval(tentar, SINCRONIZAR_A_CADA_MS);
    return () => {
      window.removeEventListener("online", tentar);
      window.clearInterval(relogio);
    };
  }, []);

  function guardar(item: Omit<Parameters<typeof enfileirar>[1], "usuario" | "marcada_em">): boolean {
    if (usuario === null) return false;
    enfileirar(localStorage, { ...item, usuario, marcada_em: new Date().toISOString() });
    setPendentes(pendentesDe(localStorage, usuario).length);
    return true;
  }

  return { pendentes, ultimoEnvio, limparUltimoEnvio: () => setUltimoEnvio(null), guardar, enviarAgora: () => void sincronizar.current() };
}

function AvisoFila({ fila }: { fila: ReturnType<typeof useFilaOffline> }) {
  const { pendentes, ultimoEnvio } = fila;
  return (
    <>
      {pendentes > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amarelo-200 bg-amarelo-50 px-4 py-3 text-sm text-amarelo-700">
          <span className="text-lg" aria-hidden="true">📶</span>
          <span className="min-w-0 flex-1">
            <strong>{pendentes} {pendentes === 1 ? "presença guardada" : "presenças guardadas"} neste aparelho</strong>, esperando a internet voltar.
            O envio é automático; não feche esta aba nem saia do sistema até sumir este aviso.
            Sem internet também não dá para procurar crianças novas: só marcar quem já está aberto na tela.
          </span>
          <button type="button" onClick={fila.enviarAgora} className="rounded-xl border border-amarelo-200 bg-white px-3 py-1.5 font-semibold hover:bg-amarelo-100">
            Tentar enviar agora
          </button>
        </div>
      )}
      {ultimoEnvio && (ultimoEnvio.enviadas > 0 || ultimoEnvio.recusadas.length > 0) && (
        <Aviso tipo={ultimoEnvio.recusadas.length ? "erro" : "ok"} aoFechar={fila.limparUltimoEnvio}>
          {ultimoEnvio.enviadas > 0 && `Internet de volta: ${ultimoEnvio.enviadas} ${ultimoEnvio.enviadas === 1 ? "presença enviada" : "presenças enviadas"}. `}
          {ultimoEnvio.recusadas.map((r) => (
            <span key={`${r.item.crianca}-${r.item.data}-${r.item.turma ?? "todas"}`} className="block">
              Não deu para salvar {r.item.nome} em {formatarData(r.item.data)}: {r.motivo} Marque de novo.
            </span>
          ))}
        </Aviso>
      )}
    </>
  );
}

export default function PresencaPorCrianca() {
  const fila = useFilaOffline();
  const [criancaId, setCriancaId] = useState<number | null>(null);
  const [foto, setFoto] = useState<string | null>(null);
  const [dados, setDados] = useState<PresencasDaCrianca | null>(null);
  const [data, setData] = useState<string | null>(null);
  const [ano, setAno] = useState<number>(new Date().getFullYear());
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const pedido = useRef(0);
  const campoBusca = useRef<HTMLInputElement | null>(null);

  function carregar(id: number, dia: string, anoHistorico: number) {
    pedido.current += 1;
    const numero = pedido.current;
    setCarregando(true);
    setErro(null);
    api
      .presencasDaCrianca(id, dia, anoHistorico)
      .then((resposta) => {
        if (numero === pedido.current) setDados(resposta);
      })
      .catch((e: unknown) => {
        if (numero === pedido.current) setErro(textoDoErro(e));
      })
      .finally(() => {
        if (numero === pedido.current) setCarregando(false);
      });
  }

  function escolherCrianca(c: Crianca) {
    setAviso(null);
    setCriancaId(c.id);
    setFoto(c.foto);
    setDados(null);
    setData(null);
    const hoje = hojeISO();
    const anoAtual = Number(hoje.slice(0, 4));
    setAno(anoAtual);
    // Primeiro carrega hoje para saber os dias de aula; depois pula para a aula mais recente.
    pedido.current += 1;
    const numero = pedido.current;
    setCarregando(true);
    setErro(null);
    api
      .presencasDaCrianca(c.id, hoje, anoAtual)
      .then((resposta) => {
        if (numero !== pedido.current) return;
        const inicio = resposta.turmas.map((t) => t.data_inicio).sort()[0];
        const sugerida = dataSugerida(diasComAula(resposta.turmas), hoje, inicio);
        setData(sugerida);
        if (sugerida === hoje) {
          setDados(resposta);
          setCarregando(false);
        } else {
          carregar(c.id, sugerida, anoAtual);
        }
      })
      .catch((e: unknown) => {
        if (numero === pedido.current) {
          setErro(textoDoErro(e));
          setCarregando(false);
        }
      });
  }

  function irPara(nova: string) {
    if (criancaId === null || !dataValida(nova)) return;
    setAviso(null);
    setData(nova);
    carregar(criancaId, nova, ano);
  }

  function trocarAno(novo: number) {
    if (criancaId === null || data === null) return;
    setAno(novo);
    carregar(criancaId, data, novo);
  }

  /** Marca uma aula (ou, sem aula, todas as do dia) e volta o cursor para a busca: na entrada, é só
   * digitar o próximo nome. */
  async function marcar(aula: AulaDaCrianca | null, situacao: Situacao, justificativa?: string) {
    if (criancaId === null || data === null || dados === null) return;
    setSalvando(true);
    setErro(null);
    setAviso(null);
    try {
      const resposta = await api.marcarPresenca(
        criancaId, { data, turma: aula?.turma, situacao, justificativa: justificativa ?? null }, ano);
      setDados(resposta);
      const onde = aula ? `em ${aula.sala}` : resposta.aulas.map((a) => a.sala).join(" e ");
      setAviso(`${resposta.crianca.nome}: ${ROTULO_SITUACAO[situacao].toLowerCase()} ${aula ? onde : `em ${onde}`} (${formatarData(data)}).`);
      campoBusca.current?.focus();
    } catch (e) {
      // Sem internet: guarda no aparelho e mostra como marcada; envia quando a conexão voltar.
      const guardada = e instanceof ErroApi && e.status === 0 && fila.guardar({
        crianca: criancaId, nome: dados.crianca.nome, data, turma: aula?.turma, situacao, justificativa: justificativa ?? null,
      });
      if (guardada) {
        setDados({ ...dados, aulas: aplicarNaTela(dados.aulas, aula?.turma, situacao, justificativa ?? null) });
        setAviso(`Sem internet: ${dados.crianca.nome} ficou ${ROTULO_SITUACAO[situacao].toLowerCase()} (${formatarData(data)}) guardado neste aparelho. Envia sozinho quando a conexão voltar.`);
        campoBusca.current?.focus();
      } else {
        setErro(textoDoErro(e));
      }
    } finally {
      setSalvando(false);
    }
  }

  const dias = useMemo(() => diasComAula(dados?.turmas ?? []), [dados]);
  const meses = useMemo(() => agruparPorMes(dados?.historico ?? []), [dados]);
  const r = dados?.resumo;

  return (
    <div className="space-y-4">
      <AvisoFila fila={fila} />
      <BuscaCrianca aoEscolher={escolherCrianca} campoRef={campoBusca} />

      {erro && <Aviso tipo="erro" aoFechar={() => setErro(null)}>{erro}</Aviso>}
      {aviso && <Aviso tipo="ok" aoFechar={() => setAviso(null)}>{aviso}</Aviso>}

      {criancaId === null && (
        <section className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <p className="text-lg font-extrabold">Procure uma criança</p>
          <p className="max-w-md text-stone-500">
            Digite o nome ou o Código V (se só uma criança aparecer, Enter já escolhe). Aparecem as salas dela e as aulas do dia: um clique em
            “Presente em todas as aulas” e o cursor já volta para a busca, pronto para a próxima criança.
          </p>
        </section>
      )}

      {criancaId !== null && !dados && carregando && <p className="text-stone-500">Carregando...</p>}

      {dados && data && (
        <>
          {/* Criança e salas */}
          <section className="rounded-2xl border border-borda bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-center gap-4">
              <Iniciais nome={dados.crianca.nome} foto={foto} tamanho="h-14 w-14" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-2xl font-extrabold">{dados.crianca.nome}</h2>
                <p className="text-sm text-stone-500">
                  Código V: {dados.crianca.codigo_v}
                  {!dados.crianca.ativo && <span className="ml-2 rounded-full bg-stone-200 px-2 py-0.5 text-xs text-stone-600">desligada</span>}
                </p>
              </div>
            </div>
            {dados.crianca.observacoes_importantes && (
              <p role="note" className="mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-3 py-2 font-semibold text-red-900">
                <span className="mr-1 text-xs font-extrabold uppercase tracking-wide text-red-700">⚠ Observações importantes:</span>
                {dados.crianca.observacoes_importantes}
              </p>
            )}
            <div className="mt-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-stone-500">Salas</p>
              {dados.turmas.length === 0 ? (
                <p className="text-sm text-stone-500">Sem matrícula ativa em nenhuma sala.</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {dados.turmas.map((t) => (
                    <li key={t.turma} className="rounded-xl border border-laranja-200 bg-laranja-50 px-3 py-1.5 text-sm">
                      <span className="font-bold text-laranja-700">{DIAS_CURTOS[t.dia_semana]}</span>
                      <span className="text-stone-600"> · {codigoTurma(t.letra, t.horario)} · </span>
                      <span className="font-semibold text-stone-800">{t.sala}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <div className="grid gap-4 xl:grid-cols-[1fr_24rem]">
            {/* Aulas do dia */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-borda bg-white p-3 shadow-sm">
                <button
                  type="button"
                  onClick={() => irPara(aulaVizinha(dias, data, -1))}
                  aria-label="Aula anterior"
                  title="Aula anterior"
                  className="rounded-xl border border-stone-300 px-3 py-2 text-lg leading-none hover:bg-stone-100"
                >
                  ‹
                </button>
                <input
                  type="date"
                  value={data}
                  onChange={(e) => irPara(e.target.value)}
                  aria-label="Data"
                  className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-2 text-base focus:border-marca-600 focus:outline-none focus:ring-2 focus:ring-marca-200"
                />
                <button
                  type="button"
                  onClick={() => irPara(aulaVizinha(dias, data, 1))}
                  aria-label="Próxima aula"
                  title="Próxima aula"
                  className="rounded-xl border border-stone-300 px-3 py-2 text-lg leading-none hover:bg-stone-100"
                >
                  ›
                </button>
                <button
                  type="button"
                  onClick={() => irPara(hojeISO())}
                  className="rounded-xl border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100"
                >
                  Hoje
                </button>
                <p className="w-full px-1 text-sm text-stone-500 first-letter:uppercase">
                  {nomeDoDia(data)}, {formatarData(data)}
                  {carregando && " · carregando..."}
                </p>
              </div>

              {dados.aulas.length === 0 ? (
                <p className="rounded-2xl border border-borda bg-white px-4 py-6 text-center text-stone-600 shadow-sm">
                  {dados.turmas.length === 0
                    ? "A criança não está matriculada em nenhuma sala."
                    : "A criança não tem aula neste dia. Use ‹ › para ir à aula anterior ou à próxima."}
                </p>
              ) : (
                <>
                  {dados.aulas.some((a) => a.situacao !== "presente") && (
                    <button
                      type="button"
                      disabled={salvando}
                      onClick={() => void marcar(null, "presente")}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-green-600 px-4 py-4 text-lg font-extrabold text-white shadow-sm transition hover:bg-green-700 disabled:opacity-60"
                    >
                      ✓ Presente em todas as aulas {data === hojeISO() ? "de hoje" : "deste dia"}
                      <span className="text-sm font-semibold text-white/80">({dados.aulas.map((a) => codigoTurma(a.letra, a.horario)).join(" e ")})</span>
                    </button>
                  )}
                  <ul className="space-y-3">
                  {dados.aulas.map((aula) => (
                    <CartaoAula
                      key={`${aula.turma}-${data}-${aula.situacao ?? ""}-${aula.justificativa ?? ""}`}
                      aula={aula}
                      salvando={salvando}
                      aoMarcar={(situacao, justificativa) => void marcar(aula, situacao, justificativa)}
                    />
                  ))}
                  </ul>
                </>
              )}
            </section>

            {/* Frequência e histórico */}
            <section className="rounded-2xl border border-borda bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="font-extrabold">Frequência</h3>
                <div className="flex items-center rounded-xl border border-borda" aria-label="Ano do histórico">
                  <button type="button" onClick={() => trocarAno(ano - 1)} aria-label="Ano anterior" className="px-2.5 py-1 hover:bg-stone-100">‹</button>
                  <span className="min-w-12 text-center text-sm font-bold">{ano}</span>
                  <button type="button" onClick={() => trocarAno(ano + 1)} aria-label="Próximo ano" className="px-2.5 py-1 hover:bg-stone-100">›</button>
                </div>
              </div>

              {r && (
                <div className="mb-4 grid grid-cols-5 gap-1.5 text-center">
                  <div className="rounded-xl bg-marca-50 p-2">
                    <p className="text-xl font-extrabold text-marca-700">{r.frequencia === null ? "–" : `${r.frequencia}%`}</p>
                    <p className="text-[11px] text-stone-600">frequência</p>
                  </div>
                  <div className="rounded-xl bg-green-50 p-2">
                    <p className="text-xl font-extrabold text-green-700">{r.presente}</p>
                    <p className="text-[11px] text-stone-600">presenças</p>
                  </div>
                  <div className="rounded-xl bg-amber-50 p-2">
                    <p className="text-xl font-extrabold text-amber-700">{r.atrasado}</p>
                    <p className="text-[11px] text-stone-600">atrasos</p>
                  </div>
                  <div className="rounded-xl bg-red-50 p-2">
                    <p className="text-xl font-extrabold text-red-700">{r.ausente}</p>
                    <p className="text-[11px] text-stone-600">faltas</p>
                  </div>
                  <div className="rounded-xl bg-blue-50 p-2">
                    <p className="text-xl font-extrabold text-blue-700">{r.ausente_justificada}</p>
                    <p className="text-[11px] text-stone-600">justificadas</p>
                  </div>
                </div>
              )}

              {meses.length === 0 ? (
                <p className="py-4 text-center text-sm text-stone-500">Nenhuma presença registrada em {ano}.</p>
              ) : (
                <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                  {meses.map((m) => (
                    <div key={m.mes}>
                      <p className="sticky top-0 bg-white py-1 text-xs font-bold uppercase tracking-wide text-stone-500">{m.mes}</p>
                      <ul className="space-y-1">
                        {m.registros.map((reg) => (
                          <li key={reg.id}>
                            <button
                              type="button"
                              onClick={() => irPara(reg.data)}
                              title={reg.justificativa ?? `Registrado por ${reg.registrado_por}`}
                              className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-stone-50 ${reg.data === data ? "bg-stone-50 ring-1 ring-borda" : ""}`}
                            >
                              <span className="w-12 shrink-0 font-semibold text-stone-700">{formatarData(reg.data).slice(0, 5)}</span>
                              <span className="min-w-0 flex-1 truncate text-stone-600">{rotuloTurma(reg)}</span>
                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${COR_SITUACAO[reg.situacao]}`}>
                                {ROTULO_SITUACAO[reg.situacao]}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
