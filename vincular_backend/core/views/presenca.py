"""Presença: consulta e visão pela criança."""
from django.db.models import Q
from rest_framework.permissions import IsAuthenticated

from ..models import Matricula, Presenca
from ..permissions import EhAdministrador
from ..serializers import PresencaSerializer
from ..services import esta_na_chamada, turmas_do_usuario
from .base import BaseViewSet


class PresencaViewSet(BaseViewSet):
    serializer_class = PresencaSerializer
    filterset_fields = {"turma": ["exact"], "crianca": ["exact"], "situacao": ["exact", "in"],
                        "data": ["exact", "gte", "lte"]}

    def get_queryset(self):
        return Presenca.objects.filter(turma__in=turmas_do_usuario(self.request.user)).order_by("-data", "id")

    def get_permissions(self):
        # Presença é registrada só pelo administrador (na entrada); o monitor apenas consulta.
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated()]
        return [EhAdministrador()]

    def perform_create(self, serializer):
        serializer.save(registrado_por=self.request.user)

    def perform_update(self, serializer):
        serializer.save(registrado_por=self.request.user)


def _turma_resumida(turma):
    return {
        "turma": turma.pk, "sala": turma.sala.nome, "letra": turma.letra_id,
        "dia_semana": turma.letra.dia_semana, "horario": turma.horario, "codigo": turma.codigo, "ano": turma.ano,
    }


def _presencas_da_crianca(crianca, turmas, data, ano, com_historico=True):
    """Monta a visão de presença de uma criança (só com as turmas que o usuário alcança)."""
    turmas = turmas.select_related("sala", "letra")
    matriculas = (
        Matricula.objects.filter(crianca=crianca, data_fim__isnull=True, turma__in=turmas)
        .select_related("turma__sala", "turma__letra")
        .order_by("turma__ano", "turma__letra__dia_semana", "turma__horario")
    )

    # Aulas na data: turmas do dia em que a criança está matriculada ou foi realocada,
    # conferidas na lista de chamada (quem foi realocado para fora não aparece na de origem).
    candidatas = turmas.filter(letra__dia_semana=data.isoweekday()).filter(
        Q(matriculas__crianca=crianca, matriculas__data_inicio__lte=data)
        & (Q(matriculas__data_fim__isnull=True) | Q(matriculas__data_fim__gte=data))
        | Q(realocacoes_entrada__crianca=crianca, realocacoes_entrada__data=data)
    ).distinct().order_by("horario")
    marcadas = {p.turma_id: p for p in Presenca.objects.filter(crianca=crianca, data=data)}
    aulas = []
    for turma in candidatas:
        if not crianca.ativo or not esta_na_chamada(turma.pk, data, crianca.pk):
            continue
        p = marcadas.get(turma.pk)
        aulas.append({
            **_turma_resumida(turma),
            "realocada": not Matricula.objects.filter(
                crianca=crianca, turma=turma, data_inicio__lte=data).filter(
                Q(data_fim__isnull=True) | Q(data_fim__gte=data)).exists(),
            "situacao": p.situacao if p else None,
            "justificativa": p.justificativa if p else None,
        })

    historico = (
        Presenca.objects.filter(crianca=crianca, turma__in=turmas, data__year=ano)
        .select_related("turma__sala", "turma__letra", "registrado_por")
        .order_by("-data", "turma__horario")
    )
    if not com_historico:  # criança só realocada para o monitor: nada do histórico dela
        historico = historico.none()
    resumo = {"aulas": 0, "presente": 0, "atrasado": 0, "ausente": 0, "ausente_justificada": 0}
    registros = []
    for p in historico:
        resumo["aulas"] += 1
        resumo[p.situacao] += 1
        registros.append({
            "id": p.pk, "data": p.data.isoformat(), **_turma_resumida(p.turma),
            "situacao": p.situacao, "justificativa": p.justificativa,
            "registrado_por": p.registrado_por.nome,
        })
    # Frequência: presentes, atrasados e justificados contam como presença.
    contadas = resumo["presente"] + resumo["atrasado"] + resumo["ausente_justificada"]
    resumo["frequencia"] = round(100 * contadas / resumo["aulas"]) if resumo["aulas"] else None

    return {
        "crianca": {"id": crianca.pk, "nome": crianca.nome, "codigo_v": crianca.codigo_v, "ativo": crianca.ativo,
                    "observacoes_importantes": crianca.observacoes_importantes},
        "data": data.isoformat(),
        "ano": ano,
        "turmas": [{**_turma_resumida(m.turma), "data_inicio": m.data_inicio.isoformat()} for m in matriculas],
        "aulas": aulas,
        "historico": registros,
        "resumo": resumo,
        "com_historico": com_historico,
    }
