"""Leitura das planilhas oficiais de cada dia (uma aba por sala, blocos D1/D2).

Formato esperado (o das planilhas "Oficial - SEGUNDA-FEIRA - A"):
- linha 1: título da aba, ex.: "ARTESANIA IARA - SEGUNDA - FEIRA (A)";
- uma linha de cabeçalho por bloco, começando por "D1 13h30 as 15h30" ou "D2 ...",
  seguida das crianças (Nº, RM VINCULAR = Código V, NOME, DATA NASC, IDADE, MAE, WHATSAPP);
- o resto (presenças por data, quadro "PRESENÇAS") é ignorado.

Sem dependência do Django: só lê e organiza; quem grava é a view.
"""
import io
import re
import unicodedata

from openpyxl import load_workbook

from .planilhas import ErroPlanilha, _data, _normalizar, _texto

LETRAS = "ABCDE"
DIAS_SEMANA = {"SEGUNDA": "A", "TERCA": "B", "QUARTA": "C", "QUINTA": "D", "SEXTA": "E"}
NOME_DO_DIA = {"A": "Segunda-feira", "B": "Terça-feira", "C": "Quarta-feira", "D": "Quinta-feira", "E": "Sexta-feira"}

# Cabeçalho de bloco: "D1 13h30 as 15h30", "D2 ..." ou só "13h30 as 15h30" / "15h30 as 17h30".
BLOCO = re.compile(r"^\s*(?:D\s*([12])\b|(13|15)\s*[h:]\s*30)", re.IGNORECASE)
HORA_DO_BLOCO = {"13": "D1", "15": "D2"}
COLUNAS = {
    "rm_vincular": "codigo_v", "codigo_vincular": "codigo_v", "codigo_v": "codigo_v", "cod_v": "codigo_v",
    "nome": "nome", "nome_da_crianca": "nome",
    "data_nasc": "data_nascimento", "data_nascimento": "data_nascimento", "data_de_nascimento": "data_nascimento",
    "mae": "responsavel", "responsavel": "responsavel", "responsaveis": "responsavel",
    "whatsapp": "telefone", "telefone": "telefone", "contato": "telefone",
}
# Se o cabeçalho do bloco não for reconhecido, usa as posições da planilha oficial (B, C, D, F, G).
POSICOES_PADRAO = {1: "codigo_v", 2: "nome", 3: "data_nascimento", 5: "responsavel", 6: "telefone"}
MAX_COLUNAS = 8
LINHAS_ATE_O_PRIMEIRO_BLOCO = 15
VAZIAS_PARA_PARAR = 30
PALAVRAS_SEM_PESO = {"em", "de", "da", "do", "das", "dos", "e"}


def _sem_acento(texto):
    return unicodedata.normalize("NFKD", str(texto)).encode("ascii", "ignore").decode()


def letra_do_texto(texto):
    """Acha o dia (A–E) em "... (A)" ou no nome do dia da semana."""
    if not texto:
        return None
    texto = str(texto)
    achado = re.search(r"\(\s*([A-E])\s*\)", texto)
    if achado:
        return achado.group(1)
    simples = _sem_acento(texto).upper()
    for palavra, letra in DIAS_SEMANA.items():
        if re.search(rf"\b{palavra}\b", simples):
            return letra
    return None


def _letra_do_arquivo(nome):
    simples = _sem_acento(nome or "").upper()
    for palavra, letra in DIAS_SEMANA.items():
        if palavra in simples:
            return letra
    achado = re.search(r"-\s*([A-E])\s*[_\s]", simples)
    return achado.group(1) if achado else None


def _limpar_nome(nome):
    """Tira observações entre parênteses: "MAYRA (Não possui laudo)" -> "MAYRA"."""
    if not nome:
        return None
    return " ".join(re.sub(r"\([^)]*\)", " ", nome).split()) or " ".join(nome.split())


def _cabecalho_do_bloco(valores):
    mapa = {}
    for indice, titulo in enumerate(valores):
        if indice == 0 or titulo is None:
            continue
        campo = COLUNAS.get(_normalizar(titulo))
        if campo and campo not in mapa.values():
            mapa[indice] = campo
    return mapa if "nome" in mapa.values() else dict(POSICOES_PADRAO)


def _ler_aba(aba):
    """Retorna (titulo, [linhas]) ou (titulo, None) se a aba não tem blocos D1/D2."""
    titulo, horario, mapa, vazias = None, None, None, 0
    linhas = []
    for numero, valores in enumerate(aba.iter_rows(max_col=MAX_COLUNAS, values_only=True), start=1):
        valores = tuple(valores) + (None,) * (MAX_COLUNAS - len(valores))
        primeira = valores[0]
        if numero == 1:
            titulo = _texto(primeira)
        if isinstance(primeira, str) and primeira.strip().upper().startswith("PRESEN"):
            break
        bloco = BLOCO.match(primeira) if isinstance(primeira, str) else None
        if bloco:
            horario = "D" + bloco.group(1) if bloco.group(1) else HORA_DO_BLOCO[bloco.group(2)]
            mapa = _cabecalho_do_bloco(valores)
            vazias = 0
            continue
        if horario is None:
            if numero > LINHAS_ATE_O_PRIMEIRO_BLOCO:
                return titulo, None
            continue
        registro = {campo: valores[indice] for indice, campo in mapa.items()}
        codigo = _texto(registro.get("codigo_v"))
        nome = _texto(registro.get("nome"))
        if not codigo and not nome:
            vazias += 1
            if vazias >= VAZIAS_PARA_PARAR:
                break
            continue
        vazias = 0
        try:
            nascimento = _data(registro.get("data_nascimento"))
        except ValueError:
            nascimento = None
        linhas.append({
            "linha": numero,
            "horario": horario,
            "codigo_v": codigo.upper() if codigo else None,
            "nome": _limpar_nome(nome),
            "data_nascimento": nascimento,
            "responsavel": " ".join(_texto(registro.get("responsavel")).split())
            if _texto(registro.get("responsavel")) else None,
            "telefone": _texto(registro.get("telefone")),
        })
    return titulo, (linhas if horario is not None else None)


def ler_planilha_do_dia(conteudo, nome_arquivo=""):
    """Lê um .xlsx de um dia. Retorna:
    {"arquivo", "letra", "abas": [{"aba", "titulo", "letra", "linhas"}], "ignoradas": [{"aba", "motivo"}]}
    """
    if not conteudo.startswith(b"PK"):
        raise ErroPlanilha(f"{nome_arquivo}: envie a planilha em .xlsx.")
    try:
        pasta = load_workbook(io.BytesIO(conteudo), read_only=True, data_only=True)
    except Exception as exc:
        raise ErroPlanilha(f"{nome_arquivo}: não foi possível ler o arquivo.") from exc

    abas, ignoradas = [], []
    for aba in pasta.worksheets:
        if aba.sheet_state != "visible":
            continue
        nome_aba = aba.title.strip()
        if "SEM GRUPO" in _sem_acento(nome_aba).upper():
            ignoradas.append({"aba": nome_aba, "motivo": "abas Sem grupo"})
            continue
        titulo, linhas = _ler_aba(aba)
        if titulo and "SEM GRUPO" in _sem_acento(titulo).upper():
            ignoradas.append({"aba": nome_aba, "motivo": "abas Sem grupo"})
            continue
        if linhas is None:
            ignoradas.append({"aba": nome_aba, "motivo": "não são salas (sem blocos D1/D2)"})
            continue
        if not linhas:
            ignoradas.append({"aba": nome_aba, "motivo": "sem crianças"})
            continue
        abas.append({"aba": nome_aba, "titulo": titulo, "letra": letra_do_texto(titulo), "linhas": linhas})
    pasta.close()

    # O dia do arquivo é o que mais aparece nos títulos; sem nenhum, vem do nome do arquivo.
    contagem = {}
    for aba in abas:
        if aba["letra"]:
            contagem[aba["letra"]] = contagem.get(aba["letra"], 0) + 1
    letra = max(contagem, key=contagem.get) if contagem else _letra_do_arquivo(nome_arquivo)
    if letra is None:
        raise ErroPlanilha(
            f"{nome_arquivo}: não encontrei o dia da semana. Coloque o dia no título das abas, ex.: \"(A)\".")
    for aba in abas:
        aba["letra"] = aba["letra"] or letra
    return {"arquivo": nome_arquivo, "letra": letra, "abas": abas, "ignoradas": ignoradas}


# ----------------------------------------------------------------------------------------
# Nomes das salas: as abas variam ("ATELIÊ ALICE", "ATELIÊ - ALICE", "DANÇA SARA"/"SARAH").
# ----------------------------------------------------------------------------------------

def chave_sala(nome):
    texto = re.sub(r"[^a-z0-9]+", " ", _sem_acento(nome).lower())
    return " ".join(p for p in texto.split() if p not in PALAVRAS_SEM_PESO)


def _distancia(a, b):
    anterior = list(range(len(b) + 1))
    for i, ca in enumerate(a, start=1):
        atual = [i]
        for j, cb in enumerate(b, start=1):
            atual.append(min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + (ca != cb)))
        anterior = atual
    return anterior[-1]


def mesma_sala(a, b):
    """Compara chaves de sala tolerando erros de digitação no nome do professor."""
    if a == b:
        return True
    if re.findall(r"\d+", a) != re.findall(r"\d+", b):
        return False  # "TURMA 10" e "TURMA 11" são salas diferentes
    pa, pb = a.split(), b.split()
    menor, maior = sorted((set(pa), set(pb)), key=len)
    if len(menor) >= 2 and menor < maior and len(maior - menor) == 1:
        return True  # "ED. AMBIENTAL" e "ED. AMBIENTAL RAQUEL"
    if len(pa) == len(pb) >= 2 and pa[:-1] == pb[:-1]:
        x, y = pa[-1], pb[-1]
        return x[0] == y[0] and min(len(x), len(y)) >= 4 and _distancia(x, y) <= 2  # SARA/SARAH
    return False


def _peso_do_nome(nome):
    return sum(1 for c in nome if ord(c) > 127)


def nome_bonito(nome):
    """"MÚSICA -  KEYLIANE" -> "Música Keyliane"."""
    partes = re.sub(r"\s*-\s*", " ", nome).split()
    saida = []
    for indice, parte in enumerate(partes):
        minuscula = parte.lower()
        if indice > 0 and minuscula in PALAVRAS_SEM_PESO:
            saida.append(minuscula)
        else:
            saida.append(minuscula[:1].upper() + minuscula[1:])
    return " ".join(saida)


def agrupar_salas(nomes_das_abas, salas_existentes):
    """Junta as variações de nome de cada sala.

    `nomes_das_abas`: {nome_da_aba: quantas abas usam esse nome}.
    `salas_existentes`: {id: nome} das salas já cadastradas.
    Retorna (mapa {nome_da_aba: grupo}, grupos [{"nome", "sala_id", "variantes"}]).
    """
    grupos = []
    for sala_id, nome in salas_existentes.items():
        grupos.append({"nome": nome, "sala_id": sala_id, "chaves": [chave_sala(nome)], "variantes": {}})
    mapa = {}
    for nome in sorted(nomes_das_abas, key=lambda n: (-nomes_das_abas[n], -_peso_do_nome(n), n)):
        chave = chave_sala(nome)
        grupo = next((g for g in grupos if any(mesma_sala(chave, c) for c in g["chaves"])), None)
        if grupo is None:
            grupo = {"nome": None, "sala_id": None, "chaves": [], "variantes": {}}
            grupos.append(grupo)
        grupo["chaves"].append(chave)
        grupo["variantes"][nome] = nomes_das_abas[nome]
        mapa[nome] = grupo
    for grupo in grupos:
        if grupo["nome"] is None:
            # Nome da sala nova: a variação mais usada (com acentos, se houver empate).
            melhor = max(grupo["variantes"], key=lambda n: (grupo["variantes"][n], _peso_do_nome(n)))
            grupo["nome"] = nome_bonito(melhor)
    return mapa, [g for g in grupos if g["variantes"]]
