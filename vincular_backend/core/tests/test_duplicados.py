"""Crianças cadastradas em dobro: encontrar, juntar e marcar como pessoas diferentes."""
import io
from datetime import date

from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import Workbook, load_workbook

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
        self.assertEqual(grupo["sugerida"], self.a.pk)  # a da primeira importação, mesmo sem sala
        self.assertFalse(grupo["nome_diferente"])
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

    def test_sem_sala_deixa_de_fora_as_possiveis_duplicadas(self):
        original = Crianca.objects.create(nome="Maria Clara", codigo_v="T060")
        copia = Crianca.objects.create(nome="MARIA CLARA (DUPLICADO)", codigo_v="T061")
        self.matricular(copia, self.a_d1)
        sozinha = self.crianca(7)
        ids = {c["id"] for c in self.admin_api.get("/api/criancas/?sem_turma=1&ativo=true&page_size=100").json()["results"]}
        self.assertIn(sozinha.pk, ids)
        self.assertNotIn(original.pk, ids)


class ExportarDuplicadasTests(BaseApi):
    def setUp(self):
        super().setUp()
        Crianca.objects.create(nome="João da Silva", codigo_v="T001", data_nascimento=date(2017, 3, 1))
        Crianca.objects.create(nome="JOAO DA SILVA", codigo_v="T002")

    def test_planilha_com_um_cadastro_por_linha(self):
        import io

        from openpyxl import load_workbook

        r = self.admin_api.get("/api/criancas/duplicadas/excel/")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertIn("possiveis_duplicadas_", r["Content-Disposition"])
        linhas = list(load_workbook(io.BytesIO(r.content)).active.iter_rows(values_only=True))
        self.assertEqual(linhas[0][:5], ("Grupo", "Confiança", "Sugestão", "Código V", "Nome"))
        self.assertEqual(sorted(l[3] for l in linhas[1:]), ["T001", "T002"])
        self.assertEqual({l[0] for l in linhas[1:]}, {1})
        self.assertIn("Fica", [l[2] for l in linhas[1:]])
        self.assertEqual(self.monitor_api.get("/api/criancas/duplicadas/excel/").status_code, 403)


class IdadesNaTurmaTests(BaseApi):
    def test_turma_mostra_faixa_de_idade_e_matricula_a_idade(self):
        hoje = date.today()
        nova = Crianca.objects.create(nome="Nova", codigo_v="T050", data_nascimento=date(hoje.year - 6, 1, 1))
        velha = Crianca.objects.create(nome="Velha", codigo_v="T051", data_nascimento=date(hoje.year - 10, 1, 1))
        sem_data = Crianca.objects.create(nome="Sem data", codigo_v="T052")
        for c in (nova, velha, sem_data):
            self.matricular(c, self.a_d1)
        turma = self.admin_api.get(f"/api/turmas/{self.a_d1.pk}/").json()
        self.assertEqual((turma["ocupadas"], turma["idade_min"], turma["idade_max"], turma["codigo"]), (3, 6, 10, "A1"))
        vazia = self.admin_api.get(f"/api/turmas/{self.turma(self.sala, 'B', 'D2').pk}/").json()
        self.assertEqual((vazia["idade_min"], vazia["idade_max"], vazia["codigo"]), (None, None, "B2"))
        matriculas = self.admin_api.get(f"/api/matriculas/?turma={self.a_d1.pk}").json()["results"]
        self.assertEqual(sorted((m["crianca_idade"] is None, m["crianca_idade"]) for m in matriculas),
                         [(False, 6), (False, 10), (True, None)])


class NomeEscritoDiferenteTests(BaseApi):
    def test_mesmo_nascimento_e_nome_quase_igual_e_duplicada(self):
        nasc = date(2018, 5, 2)
        cadastro = Crianca.objects.create(nome="ANA LARISSA COELHO DE SOUSA", codigo_v="T070", data_nascimento=nasc,
                                          codigo_rm="RM1", distrito="D4")
        da_sala = Crianca.objects.create(nome="ANA LARISSA COELHO DE SOUZA", codigo_v="T071", data_nascimento=nasc)
        self.matricular(da_sala, self.a_d1)
        # Parecidas, mas nascimento diferente: irmãs, não duplicadas.
        Crianca.objects.create(nome="ANNA SOPHIA ANDRADE NERY", codigo_v="T072", data_nascimento=date(2016, 1, 1))
        Crianca.objects.create(nome="ANNA VICTORIA ANDRADE NERY", codigo_v="T073", data_nascimento=date(2019, 1, 1))
        # Gêmeos (mesmo nascimento, nomes diferentes) não podem ser confundidos.
        Crianca.objects.create(nome="JOAO PEDRO LIMA SANTOS", codigo_v="T074", data_nascimento=date(2017, 7, 7))
        Crianca.objects.create(nome="JOAO PAULO LIMA SANTOS", codigo_v="T075", data_nascimento=date(2017, 7, 7))

        grupos = self.admin_api.get("/api/criancas/duplicadas/").json()["results"]
        self.assertEqual(len(grupos), 1)
        g = grupos[0]
        self.assertEqual({c["id"] for c in g["criancas"]}, {cadastro.pk, da_sala.pk})
        self.assertTrue(g["nome_diferente"])
        self.assertEqual(g["sugerida"], cadastro.pk)  # vale a grafia da importação das crianças
        self.assertEqual(g["nome"], "ANA LARISSA COELHO DE SOUSA")

        r = self.admin_api.post(f"/api/criancas/{cadastro.pk}/juntar/", {"duplicada": da_sala.pk}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        cadastro.refresh_from_db()
        self.assertEqual(cadastro.nome, "ANA LARISSA COELHO DE SOUSA")
        self.assertTrue(Matricula.objects.filter(crianca=cadastro, data_fim__isnull=True).exists())


class ExportarCriancasTests(BaseApi):
    """Exportação das crianças com os filtros da tela: distrito e só sem turma."""

    def setUp(self):
        super().setUp()
        self.d1 = Crianca.objects.create(nome="ANA D1", codigo_v="V9101", data_nascimento=date(2018, 1, 1), distrito="D1")
        self.d2 = Crianca.objects.create(nome="BIA D2", codigo_v="V9102", data_nascimento=date(2018, 1, 1), distrito="D2")
        self.sem = Crianca.objects.create(nome="CAIO SEM", codigo_v="V9103", data_nascimento=date(2018, 1, 1))
        self.matricular(self.d2, self.a_d1)

    def baixar(self, consulta=""):
        resposta = self.admin_api.get("/api/criancas/exportar/" + consulta)
        self.assertEqual(resposta.status_code, 200)
        planilha = load_workbook(io.BytesIO(resposta.content))
        return resposta, {aba.title: [linha[0] for linha in aba.iter_rows(min_row=2, values_only=True)]
                          for aba in planilha.worksheets}

    def test_uma_aba_por_distrito(self):
        _, abas = self.baixar("?ativo=true")
        self.assertEqual(list(abas), ["Crianças", "D1", "D2", "Sem distrito"])
        self.assertEqual(abas["D2"], ["BIA D2"])
        self.assertEqual(abas["Sem distrito"], ["CAIO SEM"])

    def test_filtra_por_distrito(self):
        resposta, abas = self.baixar("?distrito=D1")
        self.assertEqual(abas, {"Crianças": ["ANA D1"]})
        self.assertIn("criancas_D1.xlsx", resposta["Content-Disposition"])
        _, abas = self.baixar("?distrito=sem")
        self.assertEqual(abas["Crianças"], ["CAIO SEM"])

    def test_so_sem_turma(self):
        resposta, abas = self.baixar("?sem_turma=1")
        self.assertNotIn("BIA D2", abas["Crianças"])
        self.assertIn("ANA D1", abas["Crianças"])
        self.assertIn("criancas_sem_turma.xlsx", resposta["Content-Disposition"])

    def test_salas_na_planilha_e_lista_filtrada(self):
        resposta = self.admin_api.get("/api/criancas/exportar/?distrito=D2")
        linha = next(load_workbook(io.BytesIO(resposta.content)).active.iter_rows(min_row=2, values_only=True))
        self.assertIn("Sala Teste", linha[8])
        nomes = [c["nome"] for c in self.admin_api.get("/api/criancas/?distrito=sem").json()["results"]]
        self.assertIn("CAIO SEM", nomes)
        self.assertNotIn("ANA D1", nomes)
        self.assertEqual([d["valor"] for d in self.admin_api.get("/api/criancas/distritos/").json()][:2], ["D1", "D2"])

    def test_monitor_nao_exporta(self):
        self.assertEqual(self.monitor_api.get("/api/criancas/exportar/").status_code, 403)


class DesligarEmLoteTests(BaseApi):
    def setUp(self):
        super().setUp()
        self.a = Crianca.objects.create(nome="ANA LOTE", codigo_v="V9201", data_nascimento=date(2018, 1, 1))
        self.b = Crianca.objects.create(nome="BIA LOTE", codigo_v="V9202", data_nascimento=date(2018, 1, 1), ativo=False)
        self.c = Crianca.objects.create(nome="CAIO FICA", codigo_v="V9203", data_nascimento=date(2018, 1, 1))
        self.matricular(self.a, self.a_d1)

    def enviar(self, codigos, confirmar=False, cabecalho="Código V"):
        wb = Workbook()
        wb.active.append(["Nome", cabecalho])
        for c in codigos:
            wb.active.append(["x", c])
        saida = io.BytesIO()
        wb.save(saida)
        url = "/api/criancas/desligar-em-lote/" + ("?confirmar=1" if confirmar else "")
        return self.admin_api.post(url, {"arquivo": SimpleUploadedFile("l.xlsx", saida.getvalue())}, format="multipart")

    def test_previa_e_desliga(self):
        previa = self.enviar(["v9201", "V9202", "V0000"]).json()
        self.assertFalse(previa["aplicado"])
        self.assertEqual([c["nome"] for c in previa["criancas"]], ["ANA LOTE"])
        self.assertIn("Sala Teste", previa["criancas"][0]["salas"][0])
        self.assertEqual((previa["ja_desligadas"], previa["nao_encontrados"]), (["V9202"], ["V0000"]))
        self.assertTrue(Crianca.objects.get(pk=self.a.pk).ativo)

        self.assertTrue(self.enviar(["V9201"], confirmar=True).json()["aplicado"])
        self.assertFalse(Crianca.objects.get(pk=self.a.pk).ativo)
        self.assertTrue(Crianca.objects.get(pk=self.c.pk).ativo)
        self.assertTrue(Auditoria.objects.filter(tabela="crianca", registro_id=self.a.pk, acao="UPDATE").exists())

    def test_planilha_sem_coluna_e_monitor(self):
        self.assertEqual(self.enviar(["V9201"], cabecalho="Outra").status_code, 400)
        self.assertEqual(self.monitor_api.post("/api/criancas/desligar-em-lote/", {}).status_code, 403)


class FiltroPorTurmaTests(BaseApi):
    """Tela inicial do monitor: só as crianças da turma do horário."""

    def test_monitor_ve_so_a_turma_pedida(self):
        a_d2 = self.turma(self.sala, "A", "D2")
        primeira = Crianca.objects.create(nome="PRIMEIRO HORARIO", codigo_v="V9301", data_nascimento=date(2018, 1, 1))
        segunda = Crianca.objects.create(nome="SEGUNDO HORARIO", codigo_v="V9302", data_nascimento=date(2018, 1, 1))
        self.matricular(primeira, self.a_d1)
        self.matricular(segunda, a_d2)

        def nomes(consulta):
            return {c["nome"] for c in self.monitor_api.get("/api/criancas/" + consulta).json()["results"]}

        self.assertEqual(nomes(f"?turma={self.a_d1.pk}"), {"PRIMEIRO HORARIO"})
        self.assertEqual(nomes(f"?turma={a_d2.pk}"), {"SEGUNDO HORARIO"})
        self.assertEqual(nomes(f"?turma={self.a_d1.pk},{a_d2.pk}"), {"PRIMEIRO HORARIO", "SEGUNDO HORARIO"})
        self.assertEqual(nomes(""), {"PRIMEIRO HORARIO", "SEGUNDO HORARIO"})
