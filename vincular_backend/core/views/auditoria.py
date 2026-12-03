"""Histórico e auditoria."""
from django.db.models import Q
from rest_framework import serializers, viewsets
from rest_framework.response import Response

from ..models import Auditoria
from ..permissions import EhAdministrador
from ..serializers import AuditoriaSerializer, nomes_para_auditoria
from .base import ContextoAuditoriaMixin, _data_da_query


def _filtro_auditoria_da_crianca(crianca_id):
    relacionadas = ["matricula", "realocacao", "presenca", "ocorrencia"]
    return (
        Q(tabela="crianca", registro_id=crianca_id)
        | Q(tabela__in=relacionadas, valores_depois__crianca_id=crianca_id)
        | Q(tabela__in=relacionadas, valores_antes__crianca_id=crianca_id)
    )


def _pagina_de_auditoria(view, consulta):
    pagina = view.paginate_queryset(consulta)
    contexto = {**view.get_serializer_context(), "nomes": nomes_para_auditoria(pagina)}
    return view.get_paginated_response(AuditoriaSerializer(pagina, many=True, context=contexto).data)


class AuditoriaViewSet(ContextoAuditoriaMixin, viewsets.ReadOnlyModelViewSet):
    """Histórico. Além dos filtros diretos: `?tabela__in=a,b`, `?crianca=<id>`, `?de=` e `?ate=` (AAAA-MM-DD, horário local)."""

    queryset = Auditoria.objects.all()
    serializer_class = AuditoriaSerializer
    permission_classes = [EhAdministrador]
    filterset_fields = {"tabela": ["exact", "in"], "registro_id": ["exact"], "usuario_id": ["exact"],
                        "acao": ["exact"], "data_hora": ["gte", "lte"]}

    def get_queryset(self):
        consulta = super().get_queryset()
        parametros = self.request.query_params
        crianca = parametros.get("crianca")
        if crianca:
            if not crianca.isdigit():
                raise serializers.ValidationError({"crianca": "Criança inválida."})
            consulta = consulta.filter(_filtro_auditoria_da_crianca(int(crianca)))
        de = _data_da_query(self.request, "de")
        ate = _data_da_query(self.request, "ate")
        if de and ate and de > ate:
            raise serializers.ValidationError({"ate": "A data final precisa ser depois da inicial."})
        if de:
            consulta = consulta.filter(data_hora__date__gte=de)
        if ate:
            consulta = consulta.filter(data_hora__date__lte=ate)
        return consulta

    def list(self, request, *args, **kwargs):
        return _pagina_de_auditoria(self, self.filter_queryset(self.get_queryset()))

    def retrieve(self, request, *args, **kwargs):
        registro = self.get_object()
        contexto = {**self.get_serializer_context(), "nomes": nomes_para_auditoria([registro])}
        return Response(AuditoriaSerializer(registro, context=contexto).data)
