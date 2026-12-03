"""Login, logout e "quem sou eu"."""
from django.contrib.auth import authenticate
from django.contrib.auth.models import update_last_login
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, SimpleRateThrottle
from rest_framework.views import APIView

from ..autenticacao import abrir_sessao, sessao_expirada
from ..models import Sessao
from ..serializers import LoginSerializer
from .base import ContextoAuditoriaMixin


class LimitePorIP(AnonRateThrottle):
    """Tentativas de login por endereço (protege contra adivinhar senhas)."""

    scope = "login_ip"


class LimitePorLogin(SimpleRateThrottle):
    """Tentativas de login por nome de acesso, venham de onde vierem."""

    scope = "login_conta"

    def get_cache_key(self, request, view):
        login = str(request.data.get("login", "")).strip().casefold() if hasattr(request, "data") else ""
        return self.cache_format % {"scope": self.scope, "ident": login[:150]} if login else None


class LoginView(ContextoAuditoriaMixin, APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [LimitePorIP, LimitePorLogin]

    def post(self, request):
        dados = LoginSerializer(data=request.data)
        dados.is_valid(raise_exception=True)
        usuario = authenticate(
            request=request, username=dados.validated_data["login"], password=dados.validated_data["senha"]
        )
        if usuario is None:
            return Response({"detail": "Login ou senha inválidos."}, status=status.HTTP_400_BAD_REQUEST)
        # Limpa sessões vencidas deste acesso (o banco não acumula lixo).
        agora = timezone.now()
        vencidas = [s.pk for s in Sessao.objects.filter(usuario=usuario) if sessao_expirada(s, agora)]
        Sessao.objects.filter(pk__in=vencidas).delete()
        chave = abrir_sessao(usuario, request.META.get("HTTP_USER_AGENT", ""))
        update_last_login(None, usuario)  # "último acesso" na tela de monitores (fora da auditoria)
        return Response({
            "token": chave,
            "usuario": {"id": usuario.pk, "nome": usuario.nome, "perfil": usuario.perfil},
        })


class LogoutView(ContextoAuditoriaMixin, APIView):
    def post(self, request):
        # Sai só deste aparelho; os outros acessos continuam abertos.
        if isinstance(request.auth, Sessao):
            request.auth.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class EuView(ContextoAuditoriaMixin, APIView):
    def get(self, request):
        u = request.user
        return Response({"id": u.pk, "nome": u.nome, "login": u.login, "perfil": u.perfil})
