"""Registros das crianças e diário das salas."""
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated

from ..models import DiarioSala, Ocorrencia
from ..permissions import EhAdministrador, eh_administrador
from ..serializers import DiarioSalaSerializer, OcorrenciaSerializer
from ..services import criancas_do_usuario
from .base import BaseViewSet


class OcorrenciaViewSet(BaseViewSet):
    """Registros da criança (ocorridos e evoluções). Monitor e administrador escrevem;
    quem escreveu (ou o administrador) edita; só o administrador exclui."""

    serializer_class = OcorrenciaSerializer
    filterset_fields = {"crianca": ["exact"], "tipo": ["exact"], "categoria": ["exact"],
                        "data": ["exact", "gte", "lte"]}
    search_fields = ["texto"]

    def get_queryset(self):
        # O histórico é de quem cuida da criança: o monitor vê os registros das crianças das
        # salas dele (não os das realocadas para ele por um dia), além dos que ele mesmo escreveu.
        usuario = self.request.user
        return Ocorrencia.objects.select_related("autor").filter(
            Q(crianca__in=criancas_do_usuario(usuario)) | Q(autor=usuario)
        )

    def get_permissions(self):
        if self.action == "destroy":
            return [EhAdministrador()]
        return [IsAuthenticated()]

    def perform_create(self, serializer):
        serializer.save(autor=self.request.user)

    def perform_update(self, serializer):
        if not eh_administrador(self.request.user) and serializer.instance.autor_id != self.request.user.pk:
            raise PermissionDenied("Só quem escreveu o registro (ou o administrador) pode editá-lo.")
        serializer.save()


class DiarioSalaViewSet(BaseViewSet):
    """Diário das salas: uma página por sala e dia. O monitor lê e escreve só nas salas dele."""

    serializer_class = DiarioSalaSerializer
    filterset_fields = {"sala": ["exact"], "data": ["exact", "gte", "lte"]}
    search_fields = ["texto"]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        consulta = DiarioSala.objects.select_related("sala", "autor", "atualizado_por")
        if eh_administrador(self.request.user):
            return consulta
        return consulta.filter(sala__profissional=self.request.user)

    def get_permissions(self):
        if self.action == "destroy":
            return [EhAdministrador()]
        return [IsAuthenticated()]

    def perform_create(self, serializer):
        serializer.save(autor=self.request.user, atualizado_por=self.request.user)

    def perform_update(self, serializer):
        serializer.save(atualizado_por=self.request.user)
