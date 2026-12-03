"""Relatórios de presença (painel da coordenação).

Uma "presença contada" é presente, atrasado ou falta justificada; a taxa de presença
é contadas / registros. Tudo é calculado sobre o mesmo recorte (período, sala, horário).
"""
import datetime as dt

from django.db.models import Count, Q
from django.db.models.functions import ExtractIsoWeekDay, TruncDay, TruncMonth, TruncWeek

from .models import SITUACOES_CONTADAS, Matricula, Presenca, Sala, Situacao

SITUACOES = [s.value for s in (Situacao.PRESENTE, Situacao.ATRASADO, Situacao.AUSENTE_JUSTIFICADA, Situacao.AUSENTE)]
AGRUPAMENTOS = {"dia": TruncDay, "semana": TruncWeek, "mes": TruncMonth}
LIMITE_RISCO = 75  # % de frequência abaixo do qual a criança entra em "atenção"
MINIMO_AULAS_RISCO = 3


def _contagens():
    """Agregações por situação + total, para usar em .aggregate() ou .annotate()."""
    campos = {s: Count("id", filter=Q(situacao=s)) for s in SITUACOES}
    campos["registros"] = Count("id")
    return campos


def _fechar(linha):
    """Completa uma linha de contagens com o total contado e a taxa."""
    registros = linha.get("registros") or 0
    contadas = sum(linha.get(s) or 0 for s in SITUACOES_CONTADAS)
    linha["contadas"] = contadas
    linha["taxa"] = round(100 * contadas / registros, 1) if registros else None
    return linha


def _inicio_do_periodo(data, agrupar):
    if agrupar == "semana":
        return data - dt.timedelta(days=data.weekday())
    if agrupar == "mes":
        return data.replace(day=1)
    return data


def _proximo(data, agrupar):
    if agrupar == "semana":
        return data + dt.timedelta(days=7)
    if agrupar == "mes":
        return (data.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
    return data + dt.timedelta(days=1)


def _serie(consulta, de, ate, agrupar):
    trunc = AGRUPAMENTOS[agrupar]
    linhas = {
        (l["periodo"].date() if isinstance(l["periodo"], dt.datetime) else l["periodo"]): l
        for l in consulta.annotate(periodo=trunc("data")).values("periodo").annotate(**_contagens())
    }
    serie = []
    atual = _inicio_do_periodo(de, agrupar)
    while atual <= ate:
        # Por dia, fins de semana sem registro não entram (não há aula).
        if agrupar != "dia" or atual.isoweekday() <= 5 or atual in linhas:
            base = linhas.get(atual, {})
            linha = {s: base.get(s, 0) for s in SITUACOES}
            linha["registros"] = base.get("registros", 0)
            linha["periodo"] = atual.isoformat()
            serie.append(_fechar(linha))
        atual = _proximo(atual, agrupar)
    return serie


def relatorio_de_presencas(de, ate, sala_id=None, horario=None, agrupar="dia"):
    filtro = Q(data__gte=de, data__lte=ate)
    if sala_id:
        filtro &= Q(turma__sala_id=sala_id)
    if horario:
        filtro &= Q(turma__horario=horario)
    consulta = Presenca.objects.filter(filtro)

    # Período anterior de mesmo tamanho, para as variações dos indicadores.
    dias = (ate - de).days + 1
    anterior_ate = de - dt.timedelta(days=1)
    anterior_de = anterior_ate - dt.timedelta(days=dias - 1)
    filtro_anterior = Q(data__gte=anterior_de, data__lte=anterior_ate)
    if sala_id:
        filtro_anterior &= Q(turma__sala_id=sala_id)
    if horario:
        filtro_anterior &= Q(turma__horario=horario)

    totais = _fechar(consulta.aggregate(**_contagens()))
    anterior = _fechar(Presenca.objects.filter(filtro_anterior).aggregate(**_contagens()))
    dias_com_aula = consulta.values("data").distinct().count()
    totais["dias_com_aula"] = dias_com_aula
    totais["media_por_dia"] = round(totais["contadas"] / dias_com_aula, 1) if dias_com_aula else None
    totais["criancas_atendidas"] = (
        consulta.filter(situacao__in=SITUACOES_CONTADAS).values("crianca_id").distinct().count())

    matriculas = Matricula.objects.filter(data_fim__isnull=True, crianca__ativo=True)
    if sala_id:
        matriculas = matriculas.filter(turma__sala_id=sala_id)
    if horario:
        matriculas = matriculas.filter(turma__horario=horario)
    totais["criancas_matriculadas"] = matriculas.values("crianca_id").distinct().count()

    por_sala = [
        _fechar({"sala": l["turma__sala_id"], "nome": l["turma__sala__nome"], **{k: l[k] for k in (*SITUACOES, "registros")}})
        for l in consulta.values("turma__sala_id", "turma__sala__nome").annotate(**_contagens())
    ]
    por_sala.sort(key=lambda l: (-(l["taxa"] or 0), l["nome"]))

    por_horario = [
        _fechar({"horario": l["turma__horario"], **{k: l[k] for k in (*SITUACOES, "registros")}})
        for l in consulta.values("turma__horario").annotate(**_contagens()).order_by("turma__horario")
    ]

    por_dia_semana = [
        _fechar({"dia_semana": l["dia"], **{k: l[k] for k in (*SITUACOES, "registros")}})
        for l in consulta.annotate(dia=ExtractIsoWeekDay("data")).values("dia").annotate(**_contagens()).order_by("dia")
    ]

    mapa_calor = [
        _fechar({"sala": l["turma__sala_id"], "dia_semana": l["dia"], **{k: l[k] for k in (*SITUACOES, "registros")}})
        for l in consulta.annotate(dia=ExtractIsoWeekDay("data"))
        .values("turma__sala_id", "dia").annotate(**_contagens())
    ]

    criancas = [
        _fechar({"crianca": l["crianca_id"], "nome": l["crianca__nome"], "codigo_v": l["crianca__codigo_v"],
                 **{k: l[k] for k in (*SITUACOES, "registros")}})
        for l in consulta.values("crianca_id", "crianca__nome", "crianca__codigo_v").annotate(**_contagens())
    ]
    em_risco = [c for c in criancas if c["registros"] >= MINIMO_AULAS_RISCO and (c["taxa"] or 0) < LIMITE_RISCO]
    criancas.sort(key=lambda c: (-c["ausente"], c["taxa"] or 0, -c["atrasado"], c["nome"]))

    return {
        "filtro": {"de": de.isoformat(), "ate": ate.isoformat(), "sala": sala_id, "horario": horario,
                   "agrupar": agrupar},
        "anterior": {"de": anterior_de.isoformat(), "ate": anterior_ate.isoformat(), **anterior},
        "totais": totais,
        "serie": _serie(consulta, de, ate, agrupar),
        "por_sala": por_sala,
        "por_horario": por_horario,
        "por_dia_semana": por_dia_semana,
        "mapa_calor": mapa_calor,
        "criancas": criancas[:20],
        "criancas_em_risco": len(em_risco),
        "limite_risco": LIMITE_RISCO,
        "salas": list(Sala.objects.filter(ativa=True).order_by("nome").values("id", "nome")),
    }
