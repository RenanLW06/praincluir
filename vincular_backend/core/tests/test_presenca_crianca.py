"""Presença pela criança: /api/criancas/<id>/presencas/ (dados sintéticos)."""
from core.models import Presenca, Realocacao

from .test_api_regras import SEGUNDA, SEGUNDA_SEGUINTE, TERCA, BaseApi


class PresencaDaCriancaTests(BaseApi):
    def setUp(self):
        super().setUp()
        self.c = self.crianca(1)
        self.a_d2 = self.turma(self.outra_sala, "A", "D2")
        self.matricular(self.c, self.a_d1)
        self.matricular(self.c, self.a_d2)

    def url(self, crianca=None):
        return f"/api/criancas/{(crianca or self.c).pk}/presencas/"

    def marcar(self, api, turma, situacao, data=SEGUNDA, justificativa=None, crianca=None):
        return api.post(self.url(crianca), {"data": data, "turma": turma.pk, "situacao": situacao,
                                           "justificativa": justificativa}, format="json")

    def test_mostra_salas_e_aulas_do_dia(self):
        dados = self.admin_api.get(f"{self.url()}?data={SEGUNDA}").json()
        self.assertEqual(dados["crianca"]["nome"], "Crianca 1")
        self.assertEqual([t["sala"] for t in dados["turmas"]], ["Sala Teste", "Outra Sala"])
        self.assertEqual([(a["horario"], a["situacao"]) for a in dados["aulas"]], [("D1", None), ("D2", None)])
        # Na terça a criança não tem aula.
        self.assertEqual(self.admin_api.get(f"{self.url()}?data={TERCA}").json()["aulas"], [])

    def test_marca_presenca_e_monta_o_historico(self):
        r = self.marcar(self.admin_api, self.a_d1, "presente")
        self.assertEqual(r.status_code, 200, r.content)
        self.marcar(self.admin_api, self.a_d2, "ausente_justificada", justificativa="Consulta médica")
        self.marcar(self.admin_api, self.a_d1, "ausente", data=SEGUNDA_SEGUINTE)
        # Remarcar não duplica.
        self.marcar(self.admin_api, self.a_d1, "presente")
        self.assertEqual(Presenca.objects.filter(crianca=self.c).count(), 3)

        dados = self.admin_api.get(f"{self.url()}?data={SEGUNDA}").json()
        self.assertEqual([a["situacao"] for a in dados["aulas"]], ["presente", "ausente_justificada"])
        self.assertEqual(dados["aulas"][1]["justificativa"], "Consulta médica")
        self.assertEqual([h["data"] for h in dados["historico"]], [SEGUNDA_SEGUINTE, SEGUNDA, SEGUNDA])
        # Presente e justificada contam como presença: 2 de 3.
        self.assertEqual(dados["resumo"], {"aulas": 3, "presente": 1, "atrasado": 0, "ausente": 1,
                                           "ausente_justificada": 1, "frequencia": 67})

    def test_atrasado_conta_como_presenca(self):
        self.assertEqual(self.marcar(self.admin_api, self.a_d1, "atrasado").status_code, 200)
        self.marcar(self.admin_api, self.a_d2, "ausente")
        dados = self.admin_api.get(f"{self.url()}?data={SEGUNDA}").json()
        self.assertEqual([a["situacao"] for a in dados["aulas"]], ["atrasado", "ausente"])
        self.assertEqual((dados["resumo"]["atrasado"], dados["resumo"]["frequencia"]), (1, 50))
        # Atrasado não leva justificativa.
        r = self.marcar(self.admin_api, self.a_d1, "atrasado", justificativa="trânsito")
        self.assertEqual(r.status_code, 200)
        self.assertIsNone(r.json()["aulas"][0]["justificativa"])

    def test_regras_da_marcacao(self):
        r = self.marcar(self.admin_api, self.a_d1, "presente", data=TERCA)
        self.assertEqual(r.status_code, 400)
        self.assertIn("segundas-feiras", str(r.json()))
        r = self.marcar(self.admin_api, self.a_d1, "ausente_justificada")
        self.assertEqual(r.status_code, 400)
        self.assertIn("justificativa", r.json())
        outra = self.crianca(2)
        self.matricular(outra, self.turma(self.sala, "B", "D1"))
        r = self.marcar(self.admin_api, self.a_d1, "presente", crianca=outra)
        self.assertEqual(r.status_code, 400)
        self.assertIn("não tem aula nesta turma", str(r.json()))

    def test_realocacao_do_dia(self):
        destino = self.turma(self.outra_sala, "A", "D1")
        Realocacao.objects.create(crianca=self.c, turma_origem=self.a_d1, turma_destino=destino,
                                  data=SEGUNDA, realizada_por=self.admin)
        aulas = self.admin_api.get(f"{self.url()}?data={SEGUNDA}").json()["aulas"]
        self.assertEqual([(a["turma"], a["realocada"]) for a in aulas],
                         [(destino.pk, True), (self.a_d2.pk, False)])
        self.assertEqual(self.marcar(self.admin_api, destino, "presente").status_code, 200)
        self.assertEqual(self.marcar(self.admin_api, self.a_d1, "presente").status_code, 400)

    def test_sem_turma_marca_todas_as_aulas_do_dia(self):
        r = self.admin_api.post(self.url(), {"data": SEGUNDA, "situacao": "presente"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual([a["situacao"] for a in r.json()["aulas"]], ["presente", "presente"])
        r = self.admin_api.post(self.url(), {"data": TERCA, "situacao": "presente"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("não tem aula nesta data", str(r.json()))

    def test_monitor_ve_so_as_turmas_dele(self):
        Presenca.objects.create(crianca=self.c, turma=self.a_d2, data=SEGUNDA, situacao="presente",
                                registrado_por=self.admin)
        dados = self.monitor_api.get(f"{self.url()}?data={SEGUNDA}").json()
        self.assertEqual([t["sala"] for t in dados["turmas"]], ["Sala Teste"])
        self.assertEqual([a["turma"] for a in dados["aulas"]], [self.a_d1.pk])
        self.assertEqual(dados["historico"], [])
        # Monitor só consulta: quem marca presença é o administrador.
        self.assertEqual(self.marcar(self.monitor_api, self.a_d1, "presente").status_code, 403)
        # Criança de fora das turmas do monitor: não encontrada.
        estranha = self.crianca(3)
        self.matricular(estranha, self.a_d2)
        self.assertEqual(self.monitor_api.get(self.url(estranha)).status_code, 404)

    def test_busca_com_salas_distingue_nomes_iguais(self):
        gemea = self.crianca(9)
        gemea.nome = self.c.nome
        gemea.save()
        r = self.admin_api.get("/api/criancas/?search=Crianca 1&com_salas=1").json()["results"]
        salas = {item["codigo_v"]: item["salas"] for item in r}
        self.assertEqual(salas["T001"], ["Segunda · D1 · Sala Teste", "Segunda · D2 · Outra Sala"])
        self.assertEqual(salas["T009"], [])
        # O monitor só vê as salas dele.
        r = self.monitor_api.get("/api/criancas/?search=Crianca&com_salas=1").json()["results"]
        self.assertEqual(r[0]["salas"], ["Segunda · D1 · Sala Teste"])
