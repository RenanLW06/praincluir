"""Sessões com prazo: cada login gera uma chave própria (por aparelho) que expira
depois de um tempo sem uso e, de qualquer forma, depois de um prazo máximo."""
import datetime as dt
import hashlib
import secrets

from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import TokenAuthentication
from rest_framework.exceptions import AuthenticationFailed

from .models import Sessao

# Para não gravar no banco a cada requisição: o "último uso" só é atualizado de tempos em tempos.
ATUALIZAR_USO_A_CADA = dt.timedelta(minutes=5)


def hash_da_chave(chave):
    return hashlib.sha256(chave.encode()).hexdigest()


def abrir_sessao(usuario, aparelho=""):
    """Cria uma sessão e devolve a chave (a única vez em que ela existe em texto puro)."""
    chave = secrets.token_hex(32)
    Sessao.objects.create(chave_hash=hash_da_chave(chave), usuario=usuario, aparelho=(aparelho or "")[:200])
    return chave


def sessao_expirada(sessao, agora=None):
    agora = agora or timezone.now()
    return (agora - sessao.usada_em > dt.timedelta(hours=settings.SESSAO_INATIVIDADE_HORAS)
            or agora - sessao.criada_em > dt.timedelta(days=settings.SESSAO_DURACAO_MAXIMA_DIAS))


def encerrar_sessoes(usuario):
    Sessao.objects.filter(usuario=usuario).delete()


class SessaoAuthentication(TokenAuthentication):
    """Cabeçalho `Authorization: Token <chave>` (o mesmo formato de antes)."""

    def authenticate_credentials(self, key):
        mensagem = "Sua sessão expirou. Entre novamente."
        sessao = Sessao.objects.select_related("usuario").filter(chave_hash=hash_da_chave(key)).first()
        if sessao is None:
            raise AuthenticationFailed(mensagem)
        agora = timezone.now()
        if sessao_expirada(sessao, agora) or not sessao.usuario.is_active:
            # (as sessões vencidas são apagadas no próximo login do usuário)
            raise AuthenticationFailed(mensagem)
        if agora - sessao.usada_em > ATUALIZAR_USO_A_CADA:
            Sessao.objects.filter(pk=sessao.pk).update(usada_em=agora)
        return (sessao.usuario, sessao)
