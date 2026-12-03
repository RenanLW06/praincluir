"""Registros da criança (ocorridos e evoluções) e diário das salas (dados sintéticos)."""
from datetime import timedelta

from django.utils import timezone

from core.models import Auditoria, DiarioSala, Ocorrencia

from .test_api_regras import BaseApi


class RegistrosDaCriancaTests(BaseApi):
    def setUp(self):
        super().setUp()
        self.c = self.crianca(1)
        self.matricular(self.c, self.a_d1)  # sala do monitor
        self.outro_monitor = self.criar_monitor("monitor2")
        self.hoje = timezone.localdate()

    def criar_monitor(self, login):
        from core.models import Usuario
        return Usuario.objects.create_user(login=login, password="senha-monitor-123", nome=login, perfil="monitor")

    def registrar(self, api, tipo="evolucao", texto="Falou as cores sozinha.", data=None, crianca=None):
        return api.post("/api/ocorrencias/", {"crianca": (crianca or self.c).pk, "tipo": tipo, "texto": texto,
                                              "data": (data or self.hoje).isoformat()}, format="json")

    def test_monitor_e_administrador_registram(self):
        self.assertEqual(self.registrar(self.monitor_api).status_code, 201)
        r = self.registrar(self.admin_api, tipo="ocorrido", texto="Caiu no recreio, sem machucado.")
        self.assertEqual(r.status_code, 201)
        lista = self.monitor_api.get(f"/api/ocorrencias/?crianca={self.c.pk}").json()["results"]
        self.assertEqual({x["tipo"] for x in lista}, {"evolucao", "ocorrido"})
        self.assertEqual({x["autor_nome"] for x in lista}, {"Monitor", "Admin"})
        evolucoes = self.admin_api.get(f"/api/ocorrencias/?crianca={self.c.pk}&tipo=evolucao").json()["results"]
        self.assertEqual(len(evolucoes), 1)
        self.assertEqual(Auditoria.objects.filter(tabela="ocorrencia").count(), 2)

    def test_validacoes(self):
        self.assertEqual(self.registrar(self.monitor_api, texto="   ").status_code, 400)
        amanha = self.hoje + timedelta(days=1)
        self.assertIn("futuro", str(self.registrar(self.monitor_api, data=amanha).json()))
        self.assertEqual(self.registrar(self.monitor_api, tipo="outro").status_code, 400)

    def test_monitor_so_registra_criancas_das_salas_dele(self):
        estranha = self.crianca(2)
        self.matricular(estranha, self.turma(self.outra_sala, "A", "D2"))
        r = self.registrar(self.monitor_api, crianca=estranha)
        self.assertEqual(r.status_code, 400)
        self.assertIn("acesso", str(r.json()))

    def test_so_o_autor_ou_o_administrador_edita_e_so_o_administrador_exclui(self):
        reg = self.registrar(self.admin_api).json()
        url = f"/api/ocorrencias/{reg['id']}/"
        self.assertEqual(self.monitor_api.patch(url, {"texto": "outro"}, format="json").status_code, 403)
        proprio = self.registrar(self.monitor_api).json()
        url2 = f"/api/ocorrencias/{proprio['id']}/"
        self.assertEqual(self.monitor_api.patch(url2, {"texto": "Corrigido"}, format="json").status_code, 200)
        self.assertEqual(self.monitor_api.delete(url2).status_code, 403)
        self.assertEqual(self.admin_api.patch(url2, {"texto": "Revisado"}, format="json").status_code, 200)
        self.assertEqual(self.admin_api.delete(url2).status_code, 204)
        self.assertEqual(Ocorrencia.objects.count(), 1)


class DiarioDaSalaTests(BaseApi):
    def setUp(self):
        super().setUp()
        self.hoje = timezone.localdate()

    def escrever(self, api, sala=None, texto="Pintamos com guache.", data=None):
        corpo = {"sala": (sala or self.sala).pk, "texto": texto}
        if data:
            corpo["data"] = data.isoformat()
        return api.post("/api/diarios/", corpo, format="json")

    def test_monitor_escreve_uma_pagina_por_dia_e_edita(self):
        r = self.escrever(self.monitor_api)
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["data"], self.hoje.isoformat())
        # Segundo registro no mesmo dia: recusado, edita o que existe.
        r2 = self.escrever(self.monitor_api, texto="De novo")
        self.assertEqual(r2.status_code, 400)
        self.assertIn("edite", str(r2.json()))
        url = f"/api/diarios/{r.json()['id']}/"
        r3 = self.admin_api.patch(url, {"texto": "Pintamos com guache e lemos uma história."}, format="json")
        self.assertEqual(r3.status_code, 200)
        self.assertEqual(r3.json()["atualizado_por_nome"], "Admin")
        self.assertEqual(r3.json()["autor_nome"], "Monitor")
        # Outro dia: nova página.
        ontem = self.hoje - timedelta(days=1)
        self.assertEqual(self.escrever(self.monitor_api, data=ontem).status_code, 201)
        dias = [d["data"] for d in self.monitor_api.get(f"/api/diarios/?sala={self.sala.pk}").json()["results"]]
        self.assertEqual(dias, [self.hoje.isoformat(), ontem.isoformat()])
        self.assertEqual(Auditoria.objects.filter(tabela="diario_sala").count(), 3)

    def test_monitor_so_ve_e_escreve_nas_salas_dele(self):
        self.assertEqual(self.escrever(self.admin_api, sala=self.outra_sala).status_code, 201)
        r = self.escrever(self.monitor_api, sala=self.outra_sala)
        self.assertEqual(r.status_code, 400)
        self.assertIn("suas salas", str(r.json()))
        self.assertEqual(self.monitor_api.get("/api/diarios/").json()["count"], 0)
        self.assertEqual(self.admin_api.get("/api/diarios/").json()["count"], 1)

    def test_data_futura_e_texto_vazio(self):
        amanha = self.hoje + timedelta(days=1)
        self.assertIn("futuro", str(self.escrever(self.monitor_api, data=amanha).json()))
        self.assertEqual(self.escrever(self.monitor_api, texto="  ").status_code, 400)

    def test_so_o_administrador_exclui(self):
        pagina = self.escrever(self.monitor_api).json()
        self.assertEqual(self.monitor_api.delete(f"/api/diarios/{pagina['id']}/").status_code, 403)
        self.assertEqual(self.admin_api.delete(f"/api/diarios/{pagina['id']}/").status_code, 204)
        self.assertFalse(DiarioSala.objects.exists())
