"""Aplica a planilha de conciliação das duplicadas com a lista oficial.

A planilha (abas "Corrigidos", "Casos especiais" e "Pendências") diz, por grupo, quem fica,
quem é juntado e os valores oficiais. Aqui:
- Corrigidos: junta a duplicada na que fica e grava os valores oficiais (nascimento,
  responsável, telefone, Código RM e distrito). Se o Código V oficial é o da "duplicada",
  inverte (fica a do código oficial). O Código V é permanente: se o oficial não é nenhum
  dos dois, fica a sugerida e sai um aviso;
- Casos especiais: "Não são duplicadas" marca o par como pessoas diferentes; "Duplicada
  também na lista oficial" junta como sugerido;
- Pendências: nada é feito (só contadas).

Antes de mexer em cada grupo, confere se os códigos ainda são das crianças com aquele nome
(a planilha pode ser de outro momento do cadastro).
"""
import difflib
import io

from django.db import connection, transaction
from openpyxl import load_workbook

from . import duplicados
from .models import Crianca
from .planilhas import TAMANHOS, ErroPlanilha, _data, _texto

CAMPOS_OFICIAIS = {  # coluna "<campo> – oficial" -> campo do cadastro
    "Nascimento": "data_nascimento",
    "Responsável": "responsavel",
    "Telefone": "telefone",
    "Código RM": "codigo_rm",
    "Distrito": "distrito",
}


def _aba(planilha, nome):
    if nome not in planilha.sheetnames:
        return []
    linhas = planilha[nome].iter_rows(values_only=True)
    cabecalho = [str(c or "").strip() for c in next(linhas, [])]
    return [dict(zip(cabecalho, linha, strict=False)) for linha in linhas if any(v not in (None, "") for v in linha)]


def ler(conteudo):
    try:
        planilha = load_workbook(io.BytesIO(conteudo), read_only=True, data_only=True)
    except Exception as exc:
        raise ErroPlanilha("Não foi possível ler o arquivo. Envie a planilha .xlsx da conciliação.") from exc
    abas = {nome: _aba(planilha, nome) for nome in ("Corrigidos", "Casos especiais", "Pendências")}
    if not abas["Corrigidos"] and not abas["Casos especiais"]:
        raise ErroPlanilha("A planilha não tem as abas “Corrigidos” e “Casos especiais” da conciliação.")
    if abas["Corrigidos"] and "Código V (duplicado)" not in abas["Corrigidos"][0]:
        raise ErroPlanilha("A aba “Corrigidos” não tem a coluna “Código V (duplicado)”.")
    return abas


def _mesmo_nome(a, b):
    a, b = duplicados.nome_para_comparar(a), duplicados.nome_para_comparar(b)
    return a == b or difflib.SequenceMatcher(None, a, b).ratio() >= 0.85


def planejar(abas):
    codigos = set()
    for linha in abas["Corrigidos"] + abas["Casos especiais"]:
        for coluna in ("Código V (mantido)", "Código V (duplicado)"):
            if linha.get(coluna):
                codigos.add(str(linha[coluna]).strip().upper())
    criancas = {c.codigo_v.upper(): c for c in Crianca.objects.filter(codigo_v__in=codigos)}

    acoes, avisos = [], []

    def achar(grupo, codigo, nome):
        crianca = criancas.get(str(codigo or "").strip().upper())
        if crianca is None:
            avisos.append({"grupo": grupo, "texto": f"Código V {codigo} não está no cadastro; grupo não alterado."})
        elif nome and not _mesmo_nome(crianca.nome, nome):
            avisos.append({"grupo": grupo, "texto": (
                f"Código V {codigo} é de {crianca.nome} no cadastro, não de {nome}; grupo não alterado.")})
            return None
        return crianca

    for linha in abas["Corrigidos"]:
        grupo = linha.get("Grupo")
        nome = _texto(linha.get("Nome"))
        manter = achar(grupo, linha.get("Código V (mantido)"), nome)
        dup = achar(grupo, linha.get("Código V (duplicado)"), nome)
        if manter is None or dup is None:
            continue
        oficial = str(linha.get("Código V oficial") or "").strip().upper()
        if oficial and oficial == dup.codigo_v.upper():
            manter, dup = dup, manter
        elif oficial and oficial != manter.codigo_v.upper():
            avisos.append({"grupo": grupo, "texto": (
                f"{nome}: o Código V oficial é {oficial}, mas ele não é de nenhum dos dois cadastros "
                f"(o Código V é permanente). Fica {manter.codigo_v}.")})
        valores = {}
        for coluna, campo in CAMPOS_OFICIAIS.items():
            valor = linha.get(f"{coluna} – oficial")
            if valor in (None, ""):
                continue
            try:
                valor = _data(valor) if campo == "data_nascimento" else _texto(valor)
            except ValueError:
                avisos.append({"grupo": grupo, "texto": f"{nome}: {coluna} oficial inválido ({valor}); não gravado."})
                continue
            if campo in TAMANHOS and valor:
                valor = valor[:TAMANHOS[campo]]
            valores[campo] = valor
        acoes.append({"grupo": grupo, "tipo": "juntar", "manter": manter, "dup": dup, "valores": valores,
                      "nome": manter.nome})

    for linha in abas["Casos especiais"]:
        grupo = linha.get("Grupo")
        situacao = _texto(linha.get("Situação")) or ""
        nomes = (_texto(linha.get("Nome(s)")) or "").split(" / ")
        if situacao.startswith("Não são duplicadas"):
            a = achar(grupo, linha.get("Código V (mantido)"), nomes[0])
            b = achar(grupo, linha.get("Código V (duplicado)"), nomes[-1])
            if a and b:
                acoes.append({"grupo": grupo, "tipo": "diferentes", "manter": a, "dup": b, "nome": f"{a.nome} e {b.nome}"})
        elif situacao.startswith("Duplicada também"):
            a = achar(grupo, linha.get("Código V (mantido)"), nomes[0])
            b = achar(grupo, linha.get("Código V (duplicado)"), nomes[0])
            if a and b:
                acoes.append({"grupo": grupo, "tipo": "juntar", "manter": a, "dup": b, "valores": {}, "nome": a.nome})

    return {"acoes": acoes, "avisos": avisos, "pendencias": len(abas["Pendências"])}


def _texto_da_acao(acao):
    manter, dup = acao["manter"], acao["dup"]
    if acao["tipo"] == "diferentes":
        return f"{acao['nome']}: marcadas como crianças diferentes ({manter.codigo_v} e {dup.codigo_v})."
    if not dup.ativo:
        texto = f"{acao['nome']}: {dup.codigo_v} já estava desligada; fica {manter.codigo_v}"
    else:
        texto = f"{acao['nome']}: juntar {dup.codigo_v} em {manter.codigo_v}"
    mudancas = [campo for campo, valor in acao["valores"].items() if getattr(manter, campo) != valor]
    if mudancas:
        nomes = {v: k for k, v in CAMPOS_OFICIAIS.items()}
        texto += " e gravar " + ", ".join(nomes[c] for c in mudancas) + " oficiais"
    return texto + "."


def resumir(plano):
    return {
        "acoes": [{"grupo": a["grupo"], "tipo": a["tipo"], "texto": _texto_da_acao(a)} for a in plano["acoes"]],
        "avisos": plano["avisos"],
        "pendencias": plano["pendencias"],
        "juntar": sum(1 for a in plano["acoes"] if a["tipo"] == "juntar" and a["dup"].ativo),
        "diferentes": sum(1 for a in plano["acoes"] if a["tipo"] == "diferentes"),
    }


@transaction.atomic
def aplicar(plano):
    for acao in plano["acoes"]:
        manter, dup = acao["manter"], acao["dup"]
        if acao["tipo"] == "diferentes":
            duplicados.marcar_como_diferentes(manter.pk, dup.pk)
            continue
        if dup.ativo:
            duplicados.juntar(manter.pk, dup.pk)
        if acao["valores"]:
            Crianca.objects.filter(pk=manter.pk).update(**acao["valores"])
    with connection.cursor() as cursor:  # juntar() libera as regras de matrícula; voltam a valer
        cursor.execute("SELECT set_config('app.importando_matriculas', 'off', true)")
