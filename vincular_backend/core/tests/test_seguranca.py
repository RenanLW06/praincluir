"""Sessões com prazo, limite de tentativas de login e fotos protegidas."""
import datetime as dt
import io
import shutil
import tempfile

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from core.autenticacao import hash_da_chave
from core.models import Sessao

from .test_api_regras import BaseApi


def entrar(login="monitor1", senha="senha-monitor-123", aparelho="teste"):
    return APIClient().post("/api/auth/login/", {"login": login, "senha": senha}, format="json",
                            HTTP_USER_AGENT=aparelho)


def com_chave(chave):
    api = APIClient()
    api.credentials(HTTP_AUTHORIZATION=f"Token {chave}")
    return api


class SessoesTests(BaseApi):
    def setUp(self):
        super().setUp()
        cache.clear()

    def test_chave_guardada_so_como_hash_e_por_aparelho(self):
        a = entrar(aparelho="celular").json()["token"]
        b = entrar(aparelho="computador").json()["token"]
        self.assertNotEqual(a, b)
        self.assertFalse(Sessao.objects.filter(chave_hash=a).exists())  # nunca em texto puro
        self.assertTrue(Sessao.objects.filter(chave_hash=hash_da_chave(a), aparelho="celular").exists())
        # Sair no celular não derruba o computador.
        self.assertEqual(com_chave(a).post("/api/auth/logout/").status_code, 204)
        self.assertEqual(com_chave(a).get("/api/auth/eu/").status_code, 401)
        self.assertEqual(com_chave(b).get("/api/auth/eu/").status_code, 200)

    @override_settings(SESSAO_INATIVIDADE_HORAS=8, SESSAO_DURACAO_MAXIMA_DIAS=7)
    def test_sessao_expira_sem_uso_e_pelo_prazo_maximo(self):
        chave = entrar().json()["token"]
        sessao = Sessao.objects.get(chave_hash=hash_da_chave(chave))
        Sessao.objects.filter(pk=sessao.pk).update(usada_em=timezone.now() - dt.timedelta(hours=9))
        resposta = com_chave(chave).get("/api/auth/eu/")
        self.assertEqual(resposta.status_code, 401)
        self.assertIn("expirou", resposta.json()["detail"])

        chave = entrar().json()["token"]
        Sessao.objects.filter(chave_hash=hash_da_chave(chave)).update(
            criada_em=timezone.now() - dt.timedelta(days=8))  # usada agora, mas velha demais
        self.assertEqual(com_chave(chave).get("/api/auth/eu/").status_code, 401)

    def test_desativar_derruba_as_sessoes(self):
        chave = entrar().json()["token"]
        self.admin_api.patch(f"/api/usuarios/{self.monitor.pk}/", {"ativo": False}, format="json")
        self.assertEqual(com_chave(chave).get("/api/auth/eu/").status_code, 401)
        self.assertFalse(Sessao.objects.filter(usuario=self.monitor).exists())

    @override_settings(REST_FRAMEWORK={
        "DEFAULT_AUTHENTICATION_CLASSES": ["core.autenticacao.SessaoAuthentication"],
        "EXCEPTION_HANDLER": "core.errors.tratar_excecoes",
        "DEFAULT_THROTTLE_RATES": {"login_ip": "100/min", "login_conta": "3/hour"},
    })
    def test_muitas_tentativas_bloqueiam_o_login(self):
        from rest_framework.settings import api_settings
        api_settings.reload()
        from core.views.autenticacao import LimitePorIP, LimitePorLogin
        LimitePorIP.THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES
        LimitePorLogin.THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES
        try:
            for _ in range(3):
                self.assertEqual(entrar(senha="errada").status_code, 400)
            bloqueado = entrar()  # mesmo com a senha certa
            self.assertEqual(bloqueado.status_code, 429)
            self.assertIn("Muitas tentativas", bloqueado.json()["detail"])
            self.assertEqual(entrar(login="admin", senha="senha-admin-123").status_code, 200)  # outra conta
        finally:
            api_settings.reload()
            LimitePorIP.THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES
            LimitePorLogin.THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES

    def test_saude(self):
        resposta = APIClient().get("/api/saude/")
        self.assertEqual(resposta.json(), {"status": "ok", "banco": True})


def imagem(formato="PNG", tamanho=(20, 20)):
    buffer = io.BytesIO()
    Image.new("RGB", tamanho, "red").save(buffer, formato)
    return buffer.getvalue()


class FotosTests(BaseApi):
    def setUp(self):
        super().setUp()
        self.pasta = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.pasta, ignore_errors=True)
        self.ajuste = override_settings(MEDIA_ROOT=self.pasta)
        self.ajuste.enable()
        self.addCleanup(self.ajuste.disable)
        self.c = self.crianca(1)
        self.matricular(self.c, self.a_d1)

    def enviar(self, conteudo, nome="foto.png", tipo="image/png"):
        return self.admin_api.patch(f"/api/criancas/{self.c.pk}/",
                                    {"foto": SimpleUploadedFile(nome, conteudo, content_type=tipo)},
                                    format="multipart")

    def test_foto_so_sai_pela_api_com_login(self):
        resposta = self.enviar(imagem())
        self.assertEqual(resposta.status_code, 200, resposta.content)
        url = resposta.json()["foto"]
        self.assertTrue(url.startswith(f"/api/criancas/{self.c.pk}/foto/?v="))
        self.c.refresh_from_db()
        self.assertNotIn("foto", self.c.foto.name.split("/")[-1])  # nome aleatório no disco
        self.assertEqual(APIClient().get(url).status_code, 401)  # sem login
        ok = self.monitor_api.get(url)  # monitor da sala da criança
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok["Content-Type"], "image/png")
        self.assertIn("private", ok["Cache-Control"])
        b"".join(ok.streaming_content)
        # Monitor de outra sala não alcança a criança.
        from core.models import Usuario
        outro = Usuario.objects.create_user(login="m2", password="senha-monitor-123", nome="M2", perfil="monitor")
        self.outra_sala.profissional = outro
        self.outra_sala.save()
        self.assertEqual(self.cliente(outro).get(url).status_code, 404)

    def test_recusa_arquivo_que_nao_e_imagem_grande_ou_formato_estranho(self):
        self.assertEqual(self.enviar(b"isto nao e imagem").status_code, 400)
        self.assertIn("JPG", str(self.enviar(imagem("GIF"), "a.gif", "image/gif").json()))
        with override_settings(TAMANHO_MAXIMO_FOTO=10):
            self.assertIn("5 MB", str(self.enviar(imagem()).json()))

    def test_sem_foto(self):
        self.assertIsNone(self.admin_api.get(f"/api/criancas/{self.c.pk}/").json()["foto"])
        self.assertEqual(self.admin_api.get(f"/api/criancas/{self.c.pk}/foto/").status_code, 404)
