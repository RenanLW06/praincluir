"""Realocação rápida de um dia, perguntas da matrícula, observações importantes e o que o
monitor vê de uma criança só realocada para ele (dados sintéticos)."""
from datetime import date
from unittest.mock import patch

from core.models import Ocorrencia, Presenca, Realocacao, Usuario

from .test_api_regras import SEGUNDA, SEGUNDA_SEGUINTE, BaseApi

HOJE = date.fromisoformat(SEGUNDA)


def hoje(dia=HOJE):
    return patch("django.utils.timezone.localdate", return_value=dia)


class RealocacaoRapidaTests(BaseApi):
    def setUp(self):
        super().setUp()
        self.monitor2 = Usuario.objects.create_user(
            login="monitor2", password="senha-monitor-123", nome="Monitor 2", perfil="monitor")
        self.outra_sala.profissional = self.monitor2
        self.outra_sala.save()
        self.destino = self.turma(self.outra_sala, "A", "D1")
        self.c1, self.c2, self.c3 = self.crianca(1), self.crianca(2), self.crianca(3)
        for c in (self.c1, self.c2, self.c3):
            self.matricular(c, self.a_d1)
        self.url = "/api/realocacoes/rapida/"

    def realocar(self, api=None, **corpo):
        corpo = {"turma_origem": self.a_d1.pk, "turma_destino": self.destino.pk, **corpo}
        return (api or self.admin_api).post(self.url, corpo, format="json")

    def test_realoca_a_turma_toda_hoje_e_volta_no_dia_seguinte(self):
        with hoje():
            r = self.realocar()
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(sorted(r.json()["realocadas"]), ["Crianca 1", "Crianca 2", "Crianca 3"])
        self.assertEqual(self.ids_da_chamada(self.a_d1, SEGUNDA), {})
        self.assertEqual(len(self.ids_da_chamada(self.destino, SEGUNDA)), 3)
        # Na semana seguinte cada uma está de volta na sala dela.
        self.assertEqual(len(self.ids_da_chamada(self.a_d1, SEGUNDA_SEGUINTE)), 3)
        self.assertEqual(self.ids_da_chamada(self.destino, SEGUNDA_SEGUINTE), {})

    def test_realoca_so_algumas(self):
        r = self.realocar(criancas=[self.c2.pk], data=SEGUNDA)
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(set(self.ids_da_chamada(self.a_d1, SEGUNDA)), {self.c1.pk, self.c3.pk})
        # De novo: já não está na chamada da origem.
        self.assertEqual(self.realocar(criancas=[self.c2.pk], data=SEGUNDA).status_code, 400)

    def test_regras(self):
        self.assertEqual(self.realocar(api=self.monitor_api, data=SEGUNDA).status_code, 403)
        self.assertEqual(self.realocar(data="2026-12-08").status_code, 400)  # terça
        self.assertEqual(self.realocar(turma_destino=self.a_d1.pk, data=SEGUNDA).status_code, 400)
        estranha = self.crianca(9)
        self.assertEqual(self.realocar(criancas=[estranha.pk], data=SEGUNDA).status_code, 400)

    def test_quem_ja_estava_realocado_segue_junto_ou_volta_para_casa(self):
        terceira = self.turma(self.outra_sala, "A", "D2")
        visitante = self.crianca(4)
        self.matricular(visitante, self.destino)
        Realocacao.objects.create(crianca=visitante, turma_origem=self.destino, turma_destino=self.a_d1,
                                  data=HOJE, realizada_por=self.admin)
        # A turma (com a visitante) vai para a sala de origem da visitante: ela só volta para casa.
        r = self.realocar(data=SEGUNDA)
        self.assertEqual(r.json()["voltaram"], ["Crianca 4"])
        self.assertFalse(self.ids_da_chamada(self.destino, SEGUNDA)[visitante.pk]["realocada"])
        # Outra visitante, agora para uma terceira turma: a realocação dela passa a apontar para lá.
        Realocacao.objects.filter(turma_origem=self.a_d1).delete()
        Realocacao.objects.create(crianca=visitante, turma_origem=self.destino, turma_destino=self.a_d1,
                                  data=HOJE, realizada_por=self.admin)
        r = self.realocar(turma_destino=terceira.pk, data=SEGUNDA)
        self.assertEqual(r.status_code, 201, r.content)
        self.assertIn(visitante.pk, self.ids_da_chamada(terceira, SEGUNDA))
        self.assertEqual(Realocacao.objects.filter(crianca=visitante).count(), 1)

    def test_desfazer(self):
        self.realocar(criancas=[self.c1.pk], data=SEGUNDA)
        realocacao = Realocacao.objects.get()
        lista = self.admin_api.get(f"/api/realocacoes/?data={SEGUNDA}&turma_origem={self.a_d1.pk}").json()
        self.assertEqual(lista["results"][0]["destino_nome"], "Outra Sala · A1")
        self.assertEqual(self.admin_api.delete(f"/api/realocacoes/{realocacao.pk}/").status_code, 204)
        self.assertIn(self.c1.pk, self.ids_da_chamada(self.a_d1, SEGUNDA))

    def test_get_mostra_chamada_e_saidas(self):
        self.realocar(criancas=[self.c1.pk], data=SEGUNDA)
        dados = self.admin_api.get(f"{self.url}?turma_origem={self.a_d1.pk}&data={SEGUNDA}").json()
        self.assertEqual([c["nome"] for c in dados["na_chamada"]], ["Crianca 2", "Crianca 3"])
        self.assertEqual([r["crianca_nome"] for r in dados["realocadas"]], ["Crianca 1"])
        self.assertEqual(self.admin_api.get(self.url).status_code, 400)

    # ------------------------------------------------------- o que o monitor de destino vê
    def test_monitor_de_destino_ve_so_hoje_e_sem_historico(self):
        monitor2 = self.cliente(self.monitor2)
        Ocorrencia.objects.create(crianca=self.c1, tipo="ocorrido", data=date(2026, 12, 1),
                                  texto="Histórico pessoal", autor=self.monitor)
        Presenca.objects.create(crianca=self.c1, turma=self.a_d1, data=date(2026, 11, 30),
                                situacao="presente", registrado_por=self.admin)
        self.c1.observacoes_importantes = "Alergia a amendoim"
        self.c1.save()
        self.realocar(criancas=[self.c1.pk], data=SEGUNDA)

        with hoje():
            lista = monitor2.get(f"/api/criancas/?turma={self.destino.pk}").json()["results"]
            self.assertEqual([(c["nome"], c["so_hoje"]) for c in lista], [("Crianca 1", True)])
            self.assertEqual(lista[0]["observacoes_importantes"], "Alergia a amendoim")
            self.assertNotIn("telefone", lista[0])
            # Registros e frequência dela não aparecem para quem só a recebeu hoje...
            self.assertEqual(monitor2.get(f"/api/ocorrencias/?crianca={self.c1.pk}").json()["count"], 0)
            presencas = monitor2.get(f"/api/criancas/{self.c1.pk}/presencas/").json()
            self.assertFalse(presencas["com_historico"])
            self.assertEqual(presencas["historico"], [])
            self.assertEqual([a["turma"] for a in presencas["aulas"]], [self.destino.pk])
            # ...mas ele pode registrar o que aconteceu hoje e vê o que ele mesmo escreveu.
            r = monitor2.post("/api/ocorrencias/", {"crianca": self.c1.pk, "tipo": "ocorrido",
                                                    "data": SEGUNDA, "texto": "Chorou na chegada"},
                              format="json")
            self.assertEqual(r.status_code, 201, r.content)
            textos = [o["texto"] for o in monitor2.get(f"/api/ocorrencias/?crianca={self.c1.pk}").json()["results"]]
            self.assertEqual(textos, ["Chorou na chegada"])
            # O monitor da sala dela continua vendo tudo.
            dono = self.monitor_api.get(f"/api/criancas/{self.c1.pk}/").json()
            self.assertFalse(dono["so_hoje"])
            self.assertEqual(self.monitor_api.get(f"/api/ocorrencias/?crianca={self.c1.pk}").json()["count"], 2)

        # No dia seguinte ela some da lista do monitor de destino.
        with hoje(date(2026, 12, 8)):
            self.assertEqual(monitor2.get("/api/criancas/").json()["count"], 0)
            self.assertEqual(monitor2.get(f"/api/criancas/{self.c1.pk}/").status_code, 404)


class PerguntasDaMatriculaTests(BaseApi):
    def test_campos_opcionais_no_cadastro(self):
        corpo = {"nome": "Nova", "gosta": "  Desenhar  ", "nao_gosta": "Barulho", "observacao": "",
                 "observacoes_importantes": "TEA; hipersensível ao som"}
        r = self.admin_api.post("/api/criancas/", corpo, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        dados = r.json()
        self.assertEqual(dados["gosta"], "Desenhar")
        self.assertIsNone(dados["observacao"])
        self.assertEqual(dados["observacoes_importantes"], "TEA; hipersensível ao som")
        # Sem as perguntas também cadastra.
        self.assertEqual(self.admin_api.post("/api/criancas/", {"nome": "Outra"}, format="json").status_code, 201)
