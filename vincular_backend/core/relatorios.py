"""Relatórios de presença (painel da coordenação).

Uma "presença contada" é presente, atrasado ou falta justificada; a taxa de presença
é contadas / registros. Tudo é calculado sobre o mesmo recorte (período, sala, horário).
"""
import datetime as dt

from django.db.models import Count, Max, Q
from django.db.models.functions import ExtractIsoWeekDay, TruncDay, TruncMonth, TruncWeek

from .models import SITUACOES_CONTADAS, Crianca, Matricula, Presenca, Sala, Situacao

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


SEM_DISTRITO = "sem"  # valor do filtro para crianças sem distrito no cadastro


def _q_distrito(distrito, prefixo="crianca__"):
    if distrito == SEM_DISTRITO:
        return Q(**{f"{prefixo}distrito__isnull": True}) | Q(**{f"{prefixo}distrito": ""})
    return Q(**{f"{prefixo}distrito": distrito})


def distritos_existentes():
    """Distritos do cadastro (para o filtro), na ordem D1, D2... e os outros nomes; sem distrito por último."""
    nomes = {(d or "").strip() for d in Crianca.objects.values_list("distrito", flat=True).distinct()}
    lista = [{"valor": n, "nome": n} for n in sorted((n for n in nomes if n), key=str.casefold)]
    if "" in nomes:
        lista.append({"valor": SEM_DISTRITO, "nome": "Sem distrito"})
    return lista


def relatorio_de_presencas(de, ate, sala_id=None, horario=None, agrupar="dia", distrito=None):
    filtro = Q(data__gte=de, data__lte=ate)
    if sala_id:
        filtro &= Q(turma__sala_id=sala_id)
    if horario:
        filtro &= Q(turma__horario=horario)
    if distrito:
        filtro &= _q_distrito(distrito)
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
    if distrito:
        filtro_anterior &= _q_distrito(distrito)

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
    if distrito:
        matriculas = matriculas.filter(_q_distrito(distrito))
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

    # Por distrito (do cadastro da criança): quantas crianças vieram e a frequência de cada distrito.
    por_distrito = []
    for l in consulta.values("crianca__distrito").annotate(**_contagens(), criancas=Count("crianca_id", distinct=True)):
        nome = (l["crianca__distrito"] or "").strip()
        linha = {"distrito": nome or SEM_DISTRITO, "nome": nome or "Sem distrito", "criancas": l["criancas"],
                 **{k: l[k] for k in (*SITUACOES, "registros")}}
        existente = next((d for d in por_distrito if d["distrito"] == linha["distrito"]), None)
        if existente:  # "" e NULL juntos em "Sem distrito"
            for k in (*SITUACOES, "registros", "criancas"):
                existente[k] += linha[k]
        else:
            por_distrito.append(linha)
    por_distrito = [_fechar(d) for d in sorted(por_distrito, key=lambda d: (d["distrito"] == SEM_DISTRITO, d["nome"].casefold()))]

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
                   "agrupar": agrupar, "distrito": distrito},
        "anterior": {"de": anterior_de.isoformat(), "ate": anterior_ate.isoformat(), **anterior},
        "totais": totais,
        "serie": _serie(consulta, de, ate, agrupar),
        "por_sala": por_sala,
        "por_horario": por_horario,
        "por_distrito": por_distrito,
        "por_dia_semana": por_dia_semana,
        "mapa_calor": mapa_calor,
        "criancas": criancas[:20],
        "criancas_em_risco": len(em_risco),
        "limite_risco": LIMITE_RISCO,
        "salas": list(Sala.objects.filter(ativa=True).order_by("nome").values("id", "nome")),
        "distritos": distritos_existentes(),
    }


# ------------------------------------------------------------------ busca ativa
JANELA_BUSCA_ATIVA = 120  # dias olhados para trás
NOMES_DIAS = {1: "Seg", 2: "Ter", 3: "Qua", 4: "Qui", 5: "Sex", 6: "Sáb", 7: "Dom"}


def busca_ativa(minimo=3, sala_id=None, horario=None, hoje=None, distrito=None):
    """Crianças ativas cujas últimas `minimo` aulas (ou mais) foram faltas sem justificativa,
    seguidas: é quem a coordenação precisa procurar (ligar para a família).

    Conta a sequência a partir da aula mais recente registrada; qualquer outra situação
    (presente, atrasado ou falta justificada) interrompe a sequência.
    """
    hoje = hoje or dt.date.today()
    filtro = Q(data__gte=hoje - dt.timedelta(days=JANELA_BUSCA_ATIVA), data__lte=hoje, crianca__ativo=True)
    if sala_id:
        filtro &= Q(turma__sala_id=sala_id)
    if horario:
        filtro &= Q(turma__horario=horario)
    if distrito:
        filtro &= _q_distrito(distrito)
    registros = (Presenca.objects.filter(filtro)
                 .order_by("crianca_id", "-data", "-turma__horario")
                 .values_list("crianca_id", "data", "situacao"))
    sequencias = {}
    atual, contando = None, False
    for crianca_id, data, situacao in registros:
        if crianca_id != atual:
            atual, contando = crianca_id, True
            sequencias[crianca_id] = {"faltas": 0, "desde": None, "ultima_falta": None}
        if not contando:
            continue
        if situacao == Situacao.AUSENTE:
            s = sequencias[crianca_id]
            s["faltas"] += 1
            s["desde"] = data
            s["ultima_falta"] = s["ultima_falta"] or data
        else:
            contando = False
    alvo = {cid: s for cid, s in sequencias.items() if s["faltas"] >= minimo}
    if not alvo:
        return {"minimo": minimo, "janela_dias": JANELA_BUSCA_ATIVA, "total": 0, "criancas": []}

    ultima_presenca = dict(
        Presenca.objects.filter(crianca_id__in=alvo, situacao__in=SITUACOES_CONTADAS)
        .values("crianca_id").annotate(ultima=Max("data")).values_list("crianca_id", "ultima"))
    salas = {}
    for m in (Matricula.objects.filter(crianca_id__in=alvo, data_fim__isnull=True)
              .select_related("turma__sala", "turma__letra")
              .order_by("turma__letra__dia_semana", "turma__horario")):
        salas.setdefault(m.crianca_id, []).append(
            f"{NOMES_DIAS.get(m.turma.letra.dia_semana, '?')} · {m.turma.codigo} · {m.turma.sala.nome}")
    criancas = []
    for c in Crianca.objects.filter(pk__in=alvo).only("nome", "codigo_v", "responsavel", "telefone"):
        s = alvo[c.pk]
        presenca = ultima_presenca.get(c.pk)
        criancas.append({
            "crianca": c.pk, "nome": c.nome, "codigo_v": c.codigo_v,
            "responsavel": c.responsavel, "telefone": c.telefone,
            "faltas_seguidas": s["faltas"], "desde": s["desde"].isoformat(),
            "ultima_falta": s["ultima_falta"].isoformat(),
            "ultima_presenca": presenca.isoformat() if presenca else None,
            "salas": salas.get(c.pk, []),
        })
    criancas.sort(key=lambda c: (-c["faltas_seguidas"], c["nome"]))
    return {"minimo": minimo, "janela_dias": JANELA_BUSCA_ATIVA, "total": len(criancas), "criancas": criancas}
