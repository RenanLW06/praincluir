"""Leitura, validação e geração de planilhas (sem dependência do Django)."""
import csv
import datetime as dt
import io
import re
import unicodedata

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill

XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

COLUNAS_CRIANCA = ["nome", "data_nascimento", "codigo_v", "responsavel", "telefone", "codigo_rm", "distrito"]
# Só o nome é obrigatório. Sem Código V, o sistema gera um; os demais campos podem faltar.
OBRIGATORIAS = ["nome"]
# Tamanho máximo de cada campo no banco (textos maiores são cortados, com aviso).
TAMANHOS = {"nome": 255, "responsavel": 255, "telefone": 30, "codigo_rm": 50, "distrito": 100}
TAMANHO_CODIGO_V = 50

ALIASES = {
    "nome": "nome", "nome_da_crianca": "nome", "crianca": "nome",
    "data_nascimento": "data_nascimento", "data_de_nascimento": "data_nascimento",
    "nascimento": "data_nascimento", "dt_nascimento": "data_nascimento",
    "data_nasc": "data_nascimento", "dt_nasc": "data_nascimento",
    "codigo_v": "codigo_v", "cod_v": "codigo_v", "codigo_vincular": "codigo_v",
    "responsavel": "responsavel", "nome_do_responsavel": "responsavel", "nome_responsavel": "responsavel",
    "responsaveis": "responsavel",
    "telefone": "telefone", "telefone_para_contato": "telefone",
    "telefone_contato": "telefone", "contato": "telefone", "telefones": "telefone",
    "n_de_telefone": "telefone", "no_de_telefone": "telefone", "n_telefone": "telefone",
    "numero_de_telefone": "telefone", "celular": "telefone",
    "codigo_rm": "codigo_rm", "cod_rm": "codigo_rm", "rm": "codigo_rm",
    "distrito": "distrito",
}

FORMATOS_DATA = ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d/%m/%y")


class ErroPlanilha(Exception):
    """Problema geral do arquivo (formato, cabeçalho ausente...)."""


def _normalizar(texto):
    ascii_ = unicodedata.normalize("NFKD", str(texto)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", ascii_.lower()).strip("_")


def _texto(valor):
    if valor is None:
        return None
    if isinstance(valor, float) and valor.is_integer():
        valor = int(valor)
    texto = str(valor).strip()
    return texto or None


def _data(valor):
    if valor is None or valor == "":
        return None
    if isinstance(valor, dt.datetime):
        return valor.date()
    if isinstance(valor, dt.date):
        return valor
    texto = str(valor).strip()
    for formato in FORMATOS_DATA:
        try:
            return dt.datetime.strptime(texto, formato).date()
        except ValueError:
            continue
    raise ValueError(f"data inválida: {texto!r}")


def _abas_xlsx(conteudo):
    """[(nome_da_aba, linhas)] de todas as abas visíveis da pasta de trabalho."""
    try:
        planilha = load_workbook(io.BytesIO(conteudo), read_only=True, data_only=True)
    except Exception as exc:  # arquivo corrompido ou formato errado
        raise ErroPlanilha("Não foi possível ler o arquivo. Envie uma planilha .xlsx ou .csv válida.") from exc
    return [(aba.title, aba.iter_rows(values_only=True))
            for aba in planilha.worksheets if aba.sheet_state == "visible"]


def _linhas_csv(conteudo):
    """CSV do Excel brasileiro (";" e cp1252) ou padrão ("," e UTF-8)."""
    for codificacao in ("utf-8-sig", "cp1252"):
        try:
            texto = conteudo.decode(codificacao)
            break
        except UnicodeDecodeError:
            continue
    else:  # pragma: no cover - cp1252 decodifica quase tudo
        raise ErroPlanilha("Não foi possível ler o CSV: codificação de texto desconhecida.")
    primeira = next((linha for linha in texto.splitlines() if linha.strip()), "")
    try:
        separador = csv.Sniffer().sniff(primeira, delimiters=";,\t").delimiter
    except csv.Error:
        separador = ";" if ";" in primeira else ","
    return csv.reader(io.StringIO(texto, newline=""), delimiter=separador)


ABA_DISTRITO = re.compile(r"^D\s*(\d+)$", re.IGNORECASE)


def _distrito_da_aba(titulo):
    """Abas chamadas D1, D2... são os distritos (como na lista oficial)."""
    achado = ABA_DISTRITO.match((titulo or "").strip())
    return f"D{int(achado.group(1))}" if achado else None


def _coluna_de_nomes_sem_titulo(titulos, cabecalho, dados):
    """Quando falta o título NOME, acha a coluna sem título (entre as colunas reconhecidas)
    preenchida com texto, como na aba que ficou com a célula do cabeçalho vazia."""
    if not cabecalho:
        return None
    limite = max(cabecalho)
    for indice in range(limite):
        if indice in cabecalho or titulos[indice] not in (None, ""):
            continue
        valores = [linha[indice] for linha in dados if indice < len(linha) and linha[indice] not in (None, "")]
        textos = [v for v in valores if isinstance(v, str) and any(c.isalpha() for c in v)]
        if valores and len(textos) >= 0.8 * len(valores):
            return indice
    return None


def _ler_aba(linhas, rotulo, distrito=None):
    """Lê uma aba. Retorna None se ela estiver vazia; erro se faltar coluna obrigatória.
    `rotulo(numero)` identifica a linha nas mensagens (só o número, ou "aba · número").
    `distrito` preenche o distrito quando a aba não tem essa coluna."""
    linhas = [tuple(valores) for valores in linhas]
    inicio = next((i for i, v in enumerate(linhas) if any(x not in (None, "") for x in v)), None)
    if inicio is None:
        return None
    titulos = linhas[inicio]
    cabecalho = {}
    for indice, titulo in enumerate(titulos):
        # Títulos que não são campos (Nº, Turma, Idade, meses...) são ignorados.
        canonico = ALIASES.get(_normalizar(titulo)) if titulo is not None else None
        if canonico and canonico not in cabecalho.values():
            cabecalho[indice] = canonico
    if "nome" not in cabecalho.values():
        indice = _coluna_de_nomes_sem_titulo(titulos, cabecalho, linhas[inicio + 1:])
        if indice is not None:
            cabecalho[indice] = "nome"
    faltando = [c for c in OBRIGATORIAS if c not in cabecalho.values()]
    if faltando:
        raise ErroPlanilha(rotulo(None) + "Colunas obrigatórias ausentes: " + ", ".join(faltando) + ".")

    resultado = []
    for numero, valores in enumerate(linhas[inicio + 1:], start=inicio + 2):
        registro = {coluna: valores[indice] if indice < len(valores) else None
                    for indice, coluna in cabecalho.items()}
        if all(v in (None, "") for v in registro.values()):
            continue
        if distrito and "distrito" not in cabecalho.values():
            registro["distrito"] = distrito
        resultado.append((rotulo(numero), registro))
    return resultado


def ler_linhas(arquivo):
    """Retorna [(linha, {coluna: valor_bruto})] a partir de um .xlsx ou .csv.

    No .xlsx todas as abas são lidas; abas chamadas D1, D2... preenchem o distrito. Com mais de uma aba
    preenchida, a linha vira "Aba · número" para dar para achar o erro na planilha."""
    conteudo = arquivo.read()
    nome = (getattr(arquivo, "name", "") or "").lower()
    if conteudo.startswith(b"PK"):  # .xlsx é um arquivo zip
        abas = _abas_xlsx(conteudo)
    elif nome.endswith(".csv") or not nome.endswith(".xlsx"):
        abas = [("", _linhas_csv(conteudo))]
    else:
        raise ErroPlanilha("Não foi possível ler o arquivo. Envie uma planilha .xlsx ou .csv válida.")

    if len(abas) == 1:
        lidas = _ler_aba(abas[0][1], lambda n: n if n is not None else "", _distrito_da_aba(abas[0][0]))
        if lidas is None:
            raise ErroPlanilha("A planilha está vazia.")
        return lidas

    resultado, alguma = [], False
    for titulo, linhas in abas:
        lidas = _ler_aba(linhas, lambda n, t=titulo: f"{t} · {n}" if n is not None else f"Aba {t}: ",
                         _distrito_da_aba(titulo))
        if lidas is not None:
            alguma = True
            resultado.extend(lidas)
    if not alguma:
        raise ErroPlanilha("A planilha está vazia.")
    return resultado


def validar_linhas(linhas, hoje=None):
    """Normaliza as linhas sem bloquear a importação. Retorna (registros, ignoradas).

    Só deixa uma linha de fora quando não dá para cadastrá-la (sem nome ou Código V
    repetido). Problemas menores viram avisos e o campo fica em branco ou é cortado."""
    hoje = hoje or dt.date.today()
    registros, ignoradas, vistos = [], [], {}
    for numero, bruto in linhas:
        item = {"linha": numero, "avisos": []}
        for campo in ("nome", "codigo_v", "responsavel", "telefone", "codigo_rm", "distrito"):
            item[campo] = _texto(bruto.get(campo))
        if item["nome"]:
            item["nome"] = " ".join(item["nome"].split())
        if item["responsavel"]:
            item["responsavel"] = " ".join(item["responsavel"].split())

        if not item["nome"]:
            ignoradas.append({"linha": numero, "motivo": "linha sem nome da criança"})
            continue
        codigo = item["codigo_v"]
        if codigo and len(codigo) > TAMANHO_CODIGO_V:
            ignoradas.append({"linha": numero, "motivo": f"Código V com mais de {TAMANHO_CODIGO_V} caracteres"})
            continue
        if codigo:
            if codigo in vistos:
                ignoradas.append({"linha": numero,
                                  "motivo": f"Código V {codigo} repetido (já aparece na linha {vistos[codigo]})"})
                continue
            vistos[codigo] = numero

        try:
            item["data_nascimento"] = _data(bruto.get("data_nascimento"))
        except ValueError:
            item["data_nascimento"] = None
            item["avisos"].append(f"Data de nascimento não reconhecida ({_texto(bruto.get('data_nascimento'))}): ficou em branco.")
        if item["data_nascimento"] and item["data_nascimento"] > hoje:
            item["avisos"].append(f"Data de nascimento no futuro ({item['data_nascimento']:%d/%m/%Y}): ficou em branco.")
            item["data_nascimento"] = None
        for campo, limite in TAMANHOS.items():
            if item[campo] and len(item[campo]) > limite:
                item[campo] = item[campo][:limite].rstrip()
                item["avisos"].append(f"{campo} muito longo: foi cortado em {limite} caracteres.")
        registros.append(item)
    return registros, ignoradas


def codigos_v_da_planilha(conteudo):
    """Códigos V da coluna "Código V" (ou "Código Vincular") da primeira aba que tiver essa coluna."""
    for _, linhas in _abas_xlsx(conteudo):
        linhas = iter(linhas)
        cabecalho = [_normalizar(c or "") for c in next(linhas, ())]
        coluna = next((i for i, c in enumerate(cabecalho) if c in ("codigo_v", "codigo_vincular")), None)
        if coluna is None:
            continue
        codigos = []
        for linha in linhas:
            valor = _texto(linha[coluna]) if coluna < len(linha) else None
            if valor and valor.upper() not in codigos:
                codigos.append(valor.upper())
        if not codigos:
            raise ErroPlanilha("A coluna “Código V” está vazia.")
        return codigos
    raise ErroPlanilha("Nenhuma aba tem a coluna “Código V”.")


def gerar_xlsx(titulo, cabecalhos, linhas):
    return gerar_xlsx_abas([(titulo, cabecalhos, linhas)])


def gerar_xlsx_abas(abas):
    """abas: [(titulo, cabecalhos, linhas)] — uma aba para cada."""
    planilha = Workbook()
    planilha.remove(planilha.active)
    for titulo, cabecalhos, linhas in abas:
        aba = planilha.create_sheet(_titulo_de_aba(titulo))
        aba.append(cabecalhos)
        for linha in linhas:
            aba.append(list(linha))
        for linha in aba.iter_rows(min_row=2):
            for celula in linha:
                if isinstance(celula.value, dt.date):
                    celula.number_format = "DD/MM/YYYY"
        for coluna in aba.columns:
            largura = max((len(str(c.value)) for c in coluna if c.value is not None), default=8)
            aba.column_dimensions[coluna[0].column_letter].width = min(largura + 2, 50)
        aba.freeze_panes = "A2"
    saida = io.BytesIO()
    planilha.save(saida)
    return saida.getvalue()


def _titulo_de_aba(titulo):
    """O Excel não aceita : \\ / ? * [ ] no nome da aba, nem mais de 31 letras."""
    return (re.sub(r"[:\\/?*\[\]]", "-", str(titulo)).strip() or "Aba")[:31]


COLUNAS_MODELO = [  # (título, largura) — mesmo formato da lista oficial
    ("NOME", 44), ("RM", 16), ("CÓDIGO VINCULAR", 18), ("DATA NASC.", 14),
    ("IDADE", 9), ("RESPONSÁVEL", 50), ("TELEFONE", 24),
]


def modelo_importacao_criancas():
    planilha = Workbook()
    aba = planilha.active
    aba.title = "D1"
    aba.append([titulo for titulo, _ in COLUNAS_MODELO])
    exemplos = [
        ["MARIA DA SILVA", "2024000001", "V0001", dt.date(2016, 5, 20), "ANA DA SILVA", "88999999999"],
        ["JOÃO SOUZA (SEM CÓDIGO: O SISTEMA GERA)", "", "", dt.date(2017, 3, 8), "RITA SOUZA",
         "988888888/ 997777777"],
    ]
    for numero, (nome, rm, codigo, nascimento, responsavel, telefone) in enumerate(exemplos, start=2):
        # IDADE é só para conferência (calculada pelo Excel); a importação a ignora.
        aba.append([nome, rm, codigo, nascimento, f"=INT((TODAY()-D{numero})/365.26)", responsavel, telefone])
        aba.cell(numero, 4).number_format = "DD/MM/YYYY"

    destaque = PatternFill("solid", fgColor="FDE68A")
    for indice, (_, largura) in enumerate(COLUNAS_MODELO, start=1):
        celula = aba.cell(1, indice)
        celula.font = Font(bold=True)
        celula.fill = destaque
        celula.alignment = Alignment(horizontal="center", vertical="center")
        aba.column_dimensions[celula.column_letter].width = largura
    aba.freeze_panes = "A2"
    saida = io.BytesIO()
    planilha.save(saida)
    return saida.getvalue()
