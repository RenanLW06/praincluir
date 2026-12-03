"""Crianças cadastradas em dobro: encontrar, juntar e marcar como pessoas diferentes."""
from datetime import date

from core.models import Auditoria, Crianca, Matricula, Ocorrencia, Presenca

from .test_api_regras import SEGUNDA, BaseApi


class DuplicadasTests(BaseApi):
    def setUp(self):
        super().setUp()
        # Mesma criança duas vezes (nome com acento/caixa diferentes), e uma homônima de verdade.
        self.a = Crianca.objects.create(nome="João da Silva", codigo_v="T001", data_nascimento=date(2017, 3, 1),
                                        responsavel="Maria")
        self.b = Crianca.objects.create(nome="JOAO  DA SILVA", codigo_v="T002", telefone="85999990000",
                                        codigo_rm="RM9")
        self.c = self.crianca(3)
        self.b_d2 = self.turma(self.sala, "A", "D2")

    def grupos(self):
        return self.admin_api.get("/api/criancas/duplicadas/").json()

    def test_lista_grupos_com_o_que_cada_uma_tem(self):
        self.matricular(self.b, self.a_d1)
        corpo = self.grupos()
        self.assertEqual(corpo["count"], 1)
        grupo = corpo["results"][0]
        self.assertEqual({c["id"] for c in grupo["criancas"]}, {self.a.pk, self.b.pk})
        self.assertEqual(grupo["sugerida"], self.b.pk)  # a que tem sala
        b = next(c for c in grupo["criancas"] if c["id"] == self.b.pk)
        self.assertEqual(len(b["salas"]), 1)
        self.assertEqual(self.monitor_api.get("/api/criancas/duplicadas/").status_code, 403)

    def test_juntar_leva_tudo_e_desliga_a_duplicada(self):
        self.matricular(self.a, self.a_d1)
        self.matricular(self.b, self.a_d1)  # mesma turma nas duas
        self.matricular(self.b, self.b_d2)  # só na duplicada
        for crianca, situacao in ((self.a, "presente"), (self.b, "ausente")):
            Presenca.objects.create(crianca=crianca, turma=self.a_d1, data=SEGUNDA, situacao=situacao,
                                    registrado_por=self.admin)
        Presenca.objects.create(crianca=self.b, turma=self.b_d2, data=SEGUNDA, situacao="atrasado",
                                registrado_por=self.admin)
        Ocorrencia.objects.create(crianca=self.b, texto="Evoluiu na leitura", tipo="evolucao", autor=self.monitor)

        r = self.admin_api.post(f"/api/criancas/{self.a.pk}/juntar/", {"duplicada": self.b.pk}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        resumo = r.json()
        self.assertEqual(resumo["matriculas"], 2)
        self.assertEqual(resumo["matriculas_encerradas"], 1)  # a turma repetida
        self.assertEqual(resumo["presencas"], 1)
        self.assertEqual(resumo["presencas_repetidas"], 1)  # vale a da que fica
        self.assertEqual(resumo["registros"], 1)
        self.assertEqual(sorted(resumo["campos_completados"]), ["codigo_rm", "telefone"])

        self.a.refresh_from_db()
        self.b.refresh_from_db()
        self.assertFalse(self.b.ativo)
        self.assertEqual(self.a.telefone, "85999990000")
        self.assertEqual(self.a.data_nascimento, date(2017, 3, 1))  # não sobrescreve o que já tinha
        ativas = Matricula.objects.filter(crianca=self.a, data_fim__isnull=True)
        self.assertEqual(sorted(m.turma_id for m in ativas), sorted([self.a_d1.pk, self.b_d2.pk]))
        self.assertFalse(Matricula.objects.filter(crianca=self.b).exists())
        self.assertEqual(Presenca.objects.get(crianca=self.a, turma=self.a_d1).situacao, "presente")
        self.assertEqual(Presenca.objects.filter(crianca=self.a).count(), 2)
        self.assertEqual(Ocorrencia.objects.get().crianca_id, self.a.pk)
        self.assertEqual(self.grupos()["count"], 0)
        # Tudo ficou na auditoria, em nome de quem juntou.
        self.assertTrue(Auditoria.objects.filter(tabela="crianca", registro_id=self.b.pk, acao="UPDATE",
                                                 usuario_id=self.admin.pk).exists())

    def test_turma_lotada_nao_impede_juntar(self):
        self.a_d1.capacidade = 1
        self.a_d1.save()
        self.matricular(self.b, self.a_d1)
        r = self.admin_api.post(f"/api/criancas/{self.a.pk}/juntar/", {"duplicada": self.b.pk}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(Matricula.objects.filter(crianca=self.a, turma=self.a_d1, data_fim__isnull=True).exists())

    def test_pessoas_diferentes_somem_da_lista(self):
        r = self.admin_api.post(f"/api/criancas/{self.b.pk}/diferentes/", {"outra": self.a.pk}, format="json")
        self.assertEqual(r.status_code, 204)
        self.assertEqual(self.grupos()["count"], 0)
        # Uma terceira com o mesmo nome traz o grupo de volta (o par novo não foi conferido).
        Crianca.objects.create(nome="Joao da Silva", codigo_v="T009")
        self.assertEqual(self.grupos()["count"], 1)

    def test_validacoes(self):
        url = f"/api/criancas/{self.a.pk}/juntar/"
        self.assertEqual(self.admin_api.post(url, {"duplicada": self.a.pk}, format="json").status_code, 400)
        self.assertEqual(self.admin_api.post(url, {"duplicada": 999999}, format="json").status_code, 400)
        self.assertEqual(self.admin_api.post(url, {}, format="json").status_code, 400)
        self.assertEqual(self.monitor_api.post(url, {"duplicada": self.b.pk}, format="json").status_code, 403)


class FiltroPorSalaTests(BaseApi):
    def test_criancas_de_uma_sala(self):
        dentro, fora = self.crianca(1), self.crianca(2)
        self.matricular(dentro, self.a_d1)
        self.matricular(dentro, self.turma(self.sala, "A", "D2"))  # duas turmas na mesma sala: aparece uma vez
        self.matricular(fora, self.turma(self.outra_sala, "A", "D1"))
        ids = [c["id"] for c in self.admin_api.get(f"/api/criancas/?sala={self.sala.pk}").json()["results"]]
        self.assertEqual(ids, [dentro.pk])

    def test_sem_sala_inclui_quem_nunca_teve_matricula(self):
        nunca, encerrada, com_sala = self.crianca(1), self.crianca(2), self.crianca(3)
        m = self.matricular(encerrada, self.a_d1)
        Matricula.objects.filter(pk=m.pk).update(data_fim=m.data_inicio)
        self.matricular(com_sala, self.turma(self.outra_sala, "A", "D1"))
        ids = {c["id"] for c in self.admin_api.get("/api/criancas/?sem_turma=1&ativo=true").json()["results"]}
        self.assertEqual(ids, {nunca.pk, encerrada.pk})
