"""Base comum das views: contexto de auditoria e leitura de datas."""
from django.db import connection
from rest_framework import serializers, viewsets
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

NOMES_DIAS_CURTOS = {1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo"}


class ContextoAuditoriaMixin:
    """Informa ao banco quem está operando (usado pelos gatilhos de auditoria).

    Funciona porque ATOMIC_REQUESTS=True: o valor vale só dentro da transação da requisição.
    """

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        usuario = request.user
        if usuario and usuario.is_authenticated:
            with connection.cursor() as cursor:
                cursor.execute("SELECT set_config('app.usuario_id', %s, true)", [str(usuario.pk)])


class BaseViewSet(ContextoAuditoriaMixin, viewsets.ModelViewSet):
    pass


def _data_da_query(request, nome="data", padrao=None):
    valor = request.query_params.get(nome)
    if not valor:
        return padrao
    return serializers.DateField().run_validation(valor)


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def saude(request):
    """Verificação de saúde (Docker/monitoramento): a API responde e o banco também."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except Exception:  # noqa: BLE001 - qualquer falha do banco vira 503
        return Response({"status": "erro", "banco": False}, status=503)
    return Response({"status": "ok", "banco": True})
