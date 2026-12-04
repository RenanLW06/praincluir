"""Painel de relatórios: presenças, busca ativa e exportação em Excel."""
import datetime as dt

from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from .. import planilhas, relatorios, relatorios_excel
from ..models import Sala
from ..permissions import EhAdministrador
from .base import ContextoAuditoriaMixin, _data_da_query


def _filtros(request):
    """Lê ?de=&ate= (padrão: últimos 30 dias), ?sala=, ?horario=D1|D2, ?distrito= (D1... ou "sem")
    e ?agrupar=dia|semana|mes."""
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
        raise serializers.ValidationError({"horario": ["Use D1 (1º horário) ou D2 (2º horário)."]})
    sala = request.query_params.get("sala")
    sala = int(sala) if sala and sala.isdigit() else None
    distrito = (request.query_params.get("distrito") or "").strip()[:50] or None
    return {"de": de, "ate": ate, "sala_id": sala, "horario": horario, "agrupar": agrupar, "distrito": distrito}


def _minimo(request):
    valor = request.query_params.get("minimo") or "3"
    if not valor.isdigit() or not 2 <= int(valor) <= 20:
        raise serializers.ValidationError({"minimo": ["Use um número de 2 a 20."]})
    return int(valor)


class RelatorioPresencasView(ContextoAuditoriaMixin, APIView):
    """Painel de presença. Presentes, atrasados e justificados contam como presença."""

    permission_classes = [EhAdministrador]

    def get(self, request):
        return Response(relatorios.relatorio_de_presencas(**_filtros(request)))


class BuscaAtivaView(ContextoAuditoriaMixin, APIView):
    """Crianças com `?minimo=` (padrão 3) ou mais faltas seguidas sem justificativa, nas aulas
    mais recentes (com ?sala= e ?horario=, se quiser). Traz responsável e telefone."""

    permission_classes = [EhAdministrador]

    def get(self, request):
        f = _filtros(request)
        return Response(relatorios.busca_ativa(_minimo(request), f["sala_id"], f["horario"], timezone.localdate(),
                                               f["distrito"]))


class ExportarRelatorioView(ContextoAuditoriaMixin, APIView):
    """O painel inteiro (mesmos filtros) + a busca ativa, numa planilha com uma aba por visão."""

    permission_classes = [EhAdministrador]

    def get(self, request):
        f = _filtros(request)
        relatorio = relatorios.relatorio_de_presencas(**f)
        busca = relatorios.busca_ativa(_minimo(request), f["sala_id"], f["horario"], timezone.localdate(), f["distrito"])
        nome_sala = Sala.objects.filter(pk=f["sala_id"]).values_list("nome", flat=True).first() if f["sala_id"] else None
        conteudo = relatorios_excel.gerar_excel(relatorio, busca, nome_sala)
        resposta = HttpResponse(conteudo, content_type=planilhas.XLSX_MIME)
        nome = f"relatorio_presencas_{f['de'].isoformat()}_{f['ate'].isoformat()}.xlsx"
        resposta["Content-Disposition"] = f'attachment; filename="{nome}"'
        return resposta
