import datetime as dt
import io

from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import Workbook

from core.models import Crianca, Matricula, ParNaoDuplicado

from .test_api_regras import BaseApi

CORRIGIDOS = ["Grupo", "Confiança", "Código V (mantido)", "Código V (duplicado)", "Código V oficial", "Nome",
              "Campos corrigidos", "Nascimento – original", "Nascimento – oficial", "Telefone – original",
              "Telefone – oficial", "Código RM – original", "Código RM – oficial", "Distrito – original",
              "Distrito – oficial"]
ESPECIAIS = ["Grupo", "Confiança", "Código V (mantido)", "Código V (duplicado)", "Nome(s)", "Situação", "Detalhe"]


def planilha(corrigidos=(), especiais=(), pendencias=0):
    wb = Workbook()
    ws = wb.active
    ws.title = "Resumo"
    aba = wb.create_sheet("Corrigidos")
    aba.append(CORRIGIDOS)
    for linha in corrigidos:
        aba.append([linha.get(c) for c in CORRIGIDOS])
    aba = wb.create_sheet("Pendências")
    aba.append(["Grupo"])
    for i in range(pendencias):
        aba.append([90 + i])
    aba = wb.create_sheet("Casos especiais")
    aba.append(ESPECIAIS)
    for linha in especiais:
        aba.append([linha.get(c) for c in ESPECIAIS])
    saida = io.BytesIO()
    wb.save(saida)
    return saida.getvalue()


class ConciliacaoTests(BaseApi):
    def setUp(self):
        super().setUp()
        nasc = dt.date(2019, 4, 2)
        self.fica = Crianca.objects.create(nome="ANA LARISSA SOUSA", codigo_v="V4432", data_nascimento=nasc,
                                           telefone="85992192092")
        self.dup = Crianca.objects.create(nome="ANA LARISSA SOUZA", codigo_v="V2213", data_nascimento=nasc)
        self.matricula = self.matricular(self.dup, self.a_d1)

    def enviar(self, conteudo, confirmar=False):
        url = "/api/criancas/duplicadas/conciliacao/" + ("?confirmar=1" if confirmar else "")
        return self.admin_api.post(url, {"arquivo": SimpleUploadedFile("c.xlsx", conteudo)}, format="multipart")

    def linha(self, **extra):
        return {"Grupo": 2, "Código V (mantido)": "V4432", "Código V (duplicado)": "V2213", "Código V oficial": "V4432",
                "Nome": "ANA LARISSA COELHO SOUSA", "Telefone – oficial": "992812707", "Código RM – oficial": "2020015510",
                "Distrito – oficial": "D5", **extra}

    def test_previa_e_aplicacao(self):
        conteudo = planilha([self.linha(**{"Nome": "ANA LARISSA SOUSA"})], pendencias=2)
        previa = self.enviar(conteudo).json()
        self.assertFalse(previa["aplicado"])
        self.assertEqual((previa["juntar"], previa["pendencias"]), (1, 2))
        self.assertIn("juntar V2213 em V4432 e gravar Telefone, Código RM, Distrito oficiais", previa["acoes"][0]["texto"])
        self.assertTrue(Crianca.objects.get(pk=self.dup.pk).ativo)

        self.assertTrue(self.enviar(conteudo, confirmar=True).json()["aplicado"])
        fica = Crianca.objects.get(pk=self.fica.pk)
        self.assertEqual((fica.telefone, fica.codigo_rm, fica.distrito), ("992812707", "2020015510", "D5"))
        self.assertFalse(Crianca.objects.get(pk=self.dup.pk).ativo)
        self.assertEqual(Matricula.objects.get(pk=self.matricula.pk).crianca_id, self.fica.pk)

        de_novo = self.enviar(conteudo).json()  # aplicar de novo não estraga nada
        self.assertEqual(de_novo["juntar"], 0)
        self.assertIn("já estava desligada", de_novo["acoes"][0]["texto"])

    def test_codigo_oficial_e_o_da_duplicada_inverte(self):
        conteudo = planilha([self.linha(**{"Código V oficial": "V2213", "Nome": "ANA LARISSA SOUSA",
                                           "Nascimento – oficial": "04/02/2019"})])
        self.enviar(conteudo, confirmar=True)
        self.assertFalse(Crianca.objects.get(pk=self.fica.pk).ativo)
        ficou = Crianca.objects.get(pk=self.dup.pk)
        self.assertTrue(ficou.ativo)
        self.assertEqual(ficou.data_nascimento, dt.date(2019, 2, 4))

    def test_codigo_oficial_de_terceiro_so_avisa(self):
        corpo = self.enviar(planilha([self.linha(**{"Código V oficial": "V0072", "Nome": "ANA LARISSA SOUSA"})]),
                            confirmar=True).json()
        self.assertIn("V0072", corpo["avisos"][0]["texto"])
        self.assertFalse(Crianca.objects.get(pk=self.dup.pk).ativo)

    def test_codigo_de_outra_crianca_nao_mexe(self):
        corpo = self.enviar(planilha([self.linha(**{"Nome": "OUTRA PESSOA"})]), confirmar=True).json()
        self.assertFalse(corpo["aplicado"])
        self.assertIn("não de OUTRA PESSOA", corpo["avisos"][0]["texto"])
        self.assertTrue(Crianca.objects.get(pk=self.dup.pk).ativo)

    def test_gemeos_viram_diferentes(self):
        especiais = [{"Grupo": 3, "Código V (mantido)": "V4432", "Código V (duplicado)": "V2213",
                      "Nome(s)": "ANA LARISSA SOUSA / ANA LARISSA SOUZA", "Situação": "Não são duplicadas"}]
        self.enviar(planilha(especiais=especiais), confirmar=True)
        self.assertTrue(ParNaoDuplicado.objects.exists())
        self.assertTrue(Crianca.objects.get(pk=self.dup.pk).ativo)

    def test_arquivo_errado_e_monitor(self):
        self.assertEqual(self.enviar(b"nada").status_code, 400)
        resposta = self.monitor_api.post("/api/criancas/duplicadas/conciliacao/",
                                         {"arquivo": SimpleUploadedFile("c.xlsx", planilha())}, format="multipart")
        self.assertEqual(resposta.status_code, 403)
