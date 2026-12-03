"""Painel de relatórios."""
import datetime as dt

from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from .. import relatorios
from ..permissions import EhAdministrador
from .base import ContextoAuditoriaMixin, _data_da_query


class RelatorioPresencasView(ContextoAuditoriaMixin, APIView):
    """Painel de presença: `?de=&ate=` (padrão: últimos 30 dias), `?sala=`, `?horario=D1|D2`,
    `?agrupar=dia|semana|mes`. Presentes, atrasados e justificados contam como presença."""

    permission_classes = [EhAdministrador]

    def get(self, request):
        ate = _data_da_query(request, "ate", padrao=timezone.localdate())
        de = _data_da_query(request, "de", padrao=ate - dt.timedelta(days=29))
        if de > ate:
            raise serializers.ValidationError({"de": ["A data inicial deve ser antes da final."]})
        if (ate - de).days > 731:
            raise serializers.ValidationError({"de": ["Escolha um período de até 2 anos."]})
        agrupar = request.query_params.get("agrupar") or "dia"
        if agrupar not in relatorios.AGRUPAMENTOS:
            raise serializers.ValidationError({"agrupar": ["Use dia, semana ou mes."]})
        horario = request.query_params.get("horario") or None
        if horario not in (None, "D1", "D2"):
            raise serializers.ValidationError({"horario": ["Use D1 ou D2."]})
        sala = request.query_params.get("sala")
        sala = int(sala) if sala and sala.isdigit() else None
        return Response(relatorios.relatorio_de_presencas(de, ate, sala, horario, agrupar))
