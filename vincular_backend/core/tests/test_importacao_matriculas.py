import datetime as dt
import io
import unittest

from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import Workbook

from core import planilhas_matriculas as pm
from core.models import Crianca, Matricula, Presenca, Sala, Turma

from .test_api_regras import BaseApi

CABECALHO = ["RM VINCULAR", "NOME", "DATA NASC", "IDADE", "MAE", "WHATSAPP", dt.datetime(2026, 1, 5)]


def planilha_do_dia(abas):
    """abas: {nome_da_aba: (titulo, {"D1": [linhas], "D2": [linhas]})}; linha = (codigo, nome)."""
    wb = Workbook()
    wb.remove(wb.active)
    resumo = wb.create_sheet("FREQUÊNCIA")
    resumo.append(["ATIVIDADE", dt.datetime(2026, 10, 19)])
    resumo.append(["TOTAL", 60])
    for nome, (titulo, blocos) in abas.items():
        ws = wb.create_sheet(nome)
        ws.append([titulo])
        for horario, linhas in blocos.items():
            ws.append([f"{horario} 13h30 as 15h30" if horario == "D1" else f"{horario} 15h30 as 17h30", *CABECALHO])
            for numero, (codigo, nome_crianca) in enumerate(linhas, start=1):
                ws.append([numero, codigo, nome_crianca, dt.datetime(2019, 1, 1), 7, "MAE", 85999999999, "Presente"])
            ws.append([len(linhas) + 1])  # linha numerada vazia, como nas planilhas oficiais
        for _ in range(3):
            ws.append([])
        ws.append(["PRESENÇAS"])
        ws.append(["V9999", "NAO DEVE SER LIDO"])
    saida = io.BytesIO()
    wb.save(saida)
    return saida.getvalue()


class LeituraTests(unittest.TestCase):
    def test_le_blocos_dia_e_ignora_abas_que_nao_sao_salas(self):
        conteudo = planilha_do_dia({
            "ARTESANIA IARA": ("ARTESANIA IARA - SEGUNDA - FEIRA (A)", {
                "D1": [("V0001", "ANA"), ("v0002", "BIA (Não possui laudo)")], "D2": [("V0003", "CAIO")]}),
            "SEM GRUPO": ("CRIANÇAS SEM GRUPO - SEGUNDA", {"D1": [("V0004", "DUDA")]}),
            "TURMA 8": ("TURMA 8 - Segunda-Feira (A)", {"D1": []}),
        })
        lida = pm.ler_planilha_do_dia(conteudo, "1. Oficial - SEGUNDA.xlsx")
        self.assertEqual(lida["letra"], "A")
        self.assertEqual([a["aba"] for a in lida["abas"]], ["ARTESANIA IARA"])
        linhas = lida["abas"][0]["linhas"]
        self.assertEqual([(l["horario"], l["codigo_v"], l["nome"]) for l in linhas],
                         [("D1", "V0001", "ANA"), ("D1", "V0002", "BIA"), ("D2", "V0003", "CAIO")])
        self.assertEqual(linhas[0]["telefone"], "85999999999")
        self.assertEqual({i["aba"] for i in lida["ignoradas"]}, {"FREQUÊNCIA", "SEM GRUPO", "TURMA 8"})

    def test_bloco_so_com_a_hora(self):
        wb = Workbook()
        ws = wb.active
        ws.title = "ARTESANIA IARA"
        ws.append(["ARTESANIA - IARA Terça-Feira (B)"])
        ws.append(["13h30 as 15h30", "RM VINCULAR", "NOME"])
        ws.append([1, "V0001", "ANA"])
        ws.append(["15h30 as 17h30", "RM VINCULAR", "NOME"])
        ws.append([1, "V0002", "BIA"])
        saida = io.BytesIO()
        wb.save(saida)
        lida = pm.ler_planilha_do_dia(saida.getvalue(), "terca.xlsx")
        self.assertEqual(lida["letra"], "B")
        self.assertEqual([l["horario"] for l in lida["abas"][0]["linhas"]], ["D1", "D2"])

    def test_nomes_das_salas_sao_agrupados(self):
        usos = {"ATELIÊ ALICE": 2, "ATELIÊ - ALICE": 3, "DANÇA SARAH": 4, "DANÇA SARA": 1,
                "T. FUNCIONAL - PARMENIDES": 4, "T. FUNCIONAL - PARMEINIDES": 1, "CORPO EM MOV.": 3,
                "CORPO MOV.": 1, "ED. AMBIENTAL": 2, "ED. AMBIENTAL RAQUEL": 3, "TURMA 10": 1, "TURMA 11": 1,
                "MÚSICA DANIEL": 1, "MÚSICA GABRIEL": 1}
        mapa, grupos = pm.agrupar_salas(usos, {7: "Dança Sarah"})
        self.assertEqual(sorted(g["nome"] for g in grupos), [
            "Ateliê Alice", "Corpo em Mov.", "Dança Sarah", "Ed. Ambiental Raquel", "Música Daniel",
            "Música Gabriel", "T. Funcional Parmenides", "Turma 10", "Turma 11"])
        self.assertEqual(mapa["DANÇA SARA"]["sala_id"], 7)
        self.assertIs(mapa["ED. AMBIENTAL"], mapa["ED. AMBIENTAL RAQUEL"])

    def test_arquivo_que_nao_e_xlsx(self):
        with self.assertRaises(pm.ErroPlanilha):
            pm.ler_planilha_do_dia(b"a;b;c", "dia.csv")


class ImportacaoMatriculasTests(BaseApi):
    def enviar(self, arquivos, confirmar=False, **dados):
        url = "/api/importacao/matriculas/" + ("?confirmar=1" if confirmar else "")
        corpo = {"arquivos": [SimpleUploadedFile(nome, conteudo) for nome, conteudo in arquivos.items()],
                 "ano": "2026", "inicio": "2026-12-01", **dados}
        return self.admin_api.post(url, corpo, format="multipart")

    def test_fluxo_completo(self):
        ana = self.crianca(1)
        segunda = planilha_do_dia({
            "ARTESANIA IARA": ("ARTESANIA IARA - SEGUNDA (A)", {
                "D1": [(ana.codigo_v, ana.nome), ("V7001", "NOVA COM CODIGO"), (None, "NOVA SEM CODIGO")]}),
            "JUDÔ": ("JUDÔ - SEGUNDA (A)", {"D1": [("V7001", "NOVA COM CODIGO")]}),
        })
        quarta = planilha_do_dia({
            "ARTESANIA - IARA": ("ARTESANIA - IARA Quarta-Feira (C)", {"D2": [(ana.codigo_v, ana.nome)]}),
        })
        arquivos = {"segunda.xlsx": segunda, "quarta.xlsx": quarta}

        previa = self.enviar(arquivos).json()
        self.assertFalse(previa["aplicado"])
        self.assertEqual(Matricula.objects.count(), 0)
        self.assertEqual([s["nome"] for s in previa["salas"]], ["Artesania Iara", "Judô"])
        self.assertEqual(previa["salas_novas"], 2)
        self.assertEqual(sorted(c["nome"] for c in previa["criancas_novas"]), ["NOVA COM CODIGO", "NOVA SEM CODIGO"])
        # Uma matrícula por linha: Ana (segunda D1 + quarta D2), a nova com código (2 salas em D1)
        # e a nova sem código.
        self.assertEqual(previa["matriculas_novas"], 5)
        mensagens = " ".join(a["mensagem"] for a in previa["avisos"])
        self.assertIn("mais de um dia", mensagens)
        self.assertIn("2 salas no mesmo horário (Segunda-feira, A1 = 1º horário)", mensagens)

        gravada = self.enviar(arquivos, confirmar=True).json()
        self.assertTrue(gravada["aplicado"])
        sem_codigo = Crianca.objects.get(nome="NOVA SEM CODIGO")
        self.assertRegex(sem_codigo.codigo_v, r"^V\d{4}$")
        self.assertIn(sem_codigo.codigo_v, [c["codigo_v"] for c in gravada["criancas_novas"]])
        iara = Sala.objects.get(nome="Artesania Iara")
        turmas_ana = set(Matricula.objects.filter(crianca=ana).values_list(
            "turma__letra", "turma__horario", "turma__sala"))
        self.assertEqual(turmas_ana, {("A", "D1", iara.pk), ("C", "D2", iara.pk)})
        nova = Crianca.objects.get(codigo_v="V7001")
        salas = set(Matricula.objects.filter(crianca=nova).values_list("turma__sala__nome", "turma__horario"))
        self.assertEqual(salas, {("Artesania Iara", "D1"), ("Judô", "D1")})
        self.assertEqual(Matricula.objects.filter(data_inicio=dt.date(2026, 12, 1)).count(), 5)
        self.assertEqual(Turma.objects.filter(sala__nome__in=["Artesania Iara", "Judô"]).count(), 3)

        # Reimportar não duplica nada.
        de_novo = self.enviar(arquivos).json()
        self.assertEqual((de_novo["matriculas_novas"], de_novo["ja_existiam"], de_novo["criancas_novas"]), (0, 5, []))

    def test_d1_e_d2_no_mesmo_dia_e_normal(self):
        conteudo = planilha_do_dia({
            "JUDÔ": ("JUDÔ (A)", {"D1": [("V7001", "DUAS ATIVIDADES")]}),
            "TEATRO": ("TEATRO (A)", {"D2": [("V7001", "DUAS ATIVIDADES")]}),
        })
        corpo = self.enviar({"a.xlsx": conteudo}, confirmar=True).json()
        self.assertEqual(corpo["avisos"], [])
        self.assertEqual(corpo["matriculas_novas"], 2)

    def test_sem_limite_de_vagas(self):
        linhas = [(None, f"CRIANCA {i}") for i in range(9)]
        self.enviar({"a.xlsx": planilha_do_dia({"JUDÔ": ("JUDÔ (A)", {"D1": linhas})})}, confirmar=True)
        turma = Turma.objects.get(sala__nome="Judô", horario="D1")
        self.assertEqual(turma.matriculas.count(), 9)
        self.assertEqual(turma.capacidade, 9)

    def test_regras_continuam_valendo_fora_da_importacao(self):
        self.enviar({"a.xlsx": planilha_do_dia({"JUDÔ": ("JUDÔ (A)", {"D1": [(None, "UMA")]})})}, confirmar=True)
        turma = Turma.objects.get(sala__nome="Judô", horario="D1")
        outra = self.crianca(2)
        turma.capacidade = 1
        turma.save()
        resposta = self.admin_api.post("/api/matriculas/", {"crianca": outra.pk, "turma": turma.pk}, format="json")
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("lotada", str(resposta.json()))

    def test_crianca_desligada_e_nome_ambiguo_ficam_de_fora(self):
        desligada = self.crianca(1)
        desligada.ativo = False
        desligada.save()
        # Nascimentos diferentes do da planilha (01/01/2019): não dá para desempatar.
        Crianca.objects.create(nome="REPETIDO", codigo_v="V8001", data_nascimento=dt.date(2017, 1, 1))
        Crianca.objects.create(nome="REPETIDO", codigo_v="V8002", data_nascimento=dt.date(2018, 1, 1))
        conteudo = planilha_do_dia({"JUDÔ": ("JUDÔ (A)", {"D1": [
            (desligada.codigo_v, desligada.nome), (None, "repetido")]})})
        corpo = self.enviar({"a.xlsx": conteudo}).json()
        motivos = " ".join(i["motivo"] for i in corpo["ignoradas"])
        self.assertIn("desligada", motivos)
        self.assertIn("2 crianças chamadas", motivos)

    def test_nome_repetido_desempata_pela_data(self):
        Crianca.objects.create(nome="REPETIDO", codigo_v="V8001", data_nascimento=dt.date(2017, 1, 1))
        certa = Crianca.objects.create(nome="REPETIDO", codigo_v="V8002", data_nascimento=dt.date(2019, 1, 1))
        conteudo = planilha_do_dia({"JUDÔ": ("JUDÔ (A)", {"D1": [(None, "Repetido")]})})
        self.enviar({"a.xlsx": conteudo}, confirmar=True)
        self.assertEqual(set(Matricula.objects.values_list("crianca", flat=True)), {certa.pk})

    def test_monitor_nao_importa(self):
        conteudo = planilha_do_dia({"JUDÔ": ("JUDÔ (A)", {"D1": [(None, "UMA")]})})
        resposta = self.monitor_api.post(
            "/api/importacao/matriculas/", {"arquivos": [SimpleUploadedFile("a.xlsx", conteudo)]}, format="multipart")
        self.assertEqual(resposta.status_code, 403)


class CodigoDeOutraCriancaTests(BaseApi):
    """A planilha traz o Código V de uma criança e o nome de outra (código copiado errado)."""

    enviar = ImportacaoMatriculasTests.enviar

    def setUp(self):
        super().setUp()
        self.dona = Crianca.objects.create(nome="IURY BALBINO", codigo_v="V1028", data_nascimento=dt.date(2018, 5, 5))
        self.certa = Crianca.objects.create(nome="YEGO RAMOS", codigo_v="V1241", data_nascimento=dt.date(2019, 1, 1))

    def planilha(self, nome="Yego Ramos", codigo="V1028"):
        return {"quinta.xlsx": planilha_do_dia({"GASTRONOMIA TAMYLLA": ("GASTRONOMIA TAMYLLA (D)", {
            "D1": [(codigo, nome)]})})}

    def test_vale_o_nome_quando_ele_esta_no_cadastro(self):
        corpo = self.enviar(self.planilha(), confirmar=True).json()
        self.assertEqual(list(Matricula.objects.values_list("crianca", flat=True)), [self.certa.pk])
        mensagens = " ".join(a["mensagem"] for a in corpo["avisos"])
        self.assertIn("O Código V V1028 é de IURY BALBINO, mas a linha é de YEGO RAMOS", mensagens)

    def test_desfaz_a_matricula_que_a_importacao_antiga_fez_na_dona_do_codigo(self):
        sala = Sala.objects.create(nome="Gastronomia Tamylla")
        errada = self.matricular(self.dona, self.turma(sala, "D", "D1"))
        previa = self.enviar(self.planilha()).json()
        self.assertEqual([m["crianca"] for m in previa["matriculas_desfeitas"]], ["IURY BALBINO"])
        self.assertTrue(Matricula.objects.filter(pk=errada.pk).exists())  # prévia não grava

        corpo = self.enviar(self.planilha(), confirmar=True).json()
        self.assertTrue(corpo["aplicado"])
        self.assertFalse(Matricula.objects.filter(pk=errada.pk).exists())
        self.assertEqual(list(Matricula.objects.values_list("crianca", flat=True)), [self.certa.pk])

        de_novo = self.enviar(self.planilha(), confirmar=True).json()
        self.assertEqual((de_novo["matriculas_desfeitas"], de_novo["aplicado"]), ([], False))

    def test_com_presenca_a_matricula_antiga_fica_e_vira_aviso(self):
        turma = self.turma(Sala.objects.create(nome="Gastronomia Tamylla"), "D", "D1")
        errada = self.matricular(self.dona, turma)
        Presenca.objects.create(crianca=self.dona, turma=turma, data=dt.date(2026, 11, 5),
                                situacao="presente", registrado_por=self.admin)
        corpo = self.enviar(self.planilha(), confirmar=True).json()
        self.assertTrue(Matricula.objects.filter(pk=errada.pk, data_fim__isnull=True).exists())
        self.assertEqual(corpo["matriculas_desfeitas"], [])
        self.assertIn("já tem presença registrada", " ".join(a["mensagem"] for a in corpo["avisos"]))

    def test_dona_do_codigo_tambem_na_turma_por_outra_linha_fica(self):
        turma = self.turma(Sala.objects.create(nome="Gastronomia Tamylla"), "D", "D1")
        self.matricular(self.dona, turma)
        arquivos = {"quinta.xlsx": planilha_do_dia({"GASTRONOMIA TAMYLLA": ("GASTRONOMIA TAMYLLA (D)", {
            "D1": [("V1028", "Yego Ramos"), ("V1028", "Iury Balbino")]})})}
        corpo = self.enviar(arquivos, confirmar=True).json()
        self.assertEqual(corpo["matriculas_desfeitas"], [])
        self.assertEqual(set(Matricula.objects.values_list("crianca", flat=True)), {self.dona.pk, self.certa.pk})

    def test_nome_fora_do_cadastro_e_outra_data_vira_crianca_nova(self):
        corpo = self.enviar(self.planilha(nome="MARIA HELOISA"), confirmar=True).json()
        nova = Crianca.objects.get(nome="MARIA HELOISA")
        self.assertNotEqual(nova.codigo_v, "V1028")
        self.assertEqual(list(Matricula.objects.values_list("crianca", flat=True)), [nova.pk])
        self.assertIn("cadastrei MARIA HELOISA como criança nova", " ".join(a["mensagem"] for a in corpo["avisos"]))

    def test_mesma_data_de_nascimento_fica_com_a_dona_do_codigo(self):
        # Ex.: cadastro com nome provisório ("ARGUS") e a planilha com o nome completo.
        self.dona.data_nascimento = dt.date(2019, 1, 1)
        self.dona.save()
        self.enviar(self.planilha(nome="RAVI SAMUEL"), confirmar=True)
        self.assertEqual(list(Matricula.objects.values_list("crianca", flat=True)), [self.dona.pk])
        self.assertFalse(Crianca.objects.filter(nome="RAVI SAMUEL").exists())
