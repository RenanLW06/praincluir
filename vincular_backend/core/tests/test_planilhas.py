import datetime as dt
import io
import unittest

from openpyxl import Workbook

from core import planilhas


def xlsx(linhas):
    wb = Workbook()
    ws = wb.active
    for linha in linhas:
        ws.append(linha)
    saida = io.BytesIO()
    wb.save(saida)
    saida.seek(0)
    return saida


CABECALHO = ["Nome", "Data de Nascimento", "Código V", "Nome do responsável",
             "Telefone para contato", "Código RM"]


class PlanilhaTests(unittest.TestCase):
    def test_cabecalhos_com_acento_e_apelidos(self):
        arq = xlsx([CABECALHO, ["Maria", dt.date(2016, 5, 20), "V1", "Ana", 88999999999, None]])
        registros, erros = planilhas.validar_linhas(planilhas.ler_linhas(arq), hoje=dt.date(2026, 11, 16))
        self.assertEqual(erros, [])
        self.assertEqual(registros[0]["telefone"], "88999999999")
        self.assertEqual(registros[0]["codigo_rm"], None)
        self.assertEqual(registros[0]["data_nascimento"], dt.date(2016, 5, 20))

    def test_data_em_texto_brasileiro(self):
        arq = xlsx([CABECALHO, ["Maria", "20/05/2016", "V1", "Ana", "8899", None]])
        registros, erros = planilhas.validar_linhas(planilhas.ler_linhas(arq))
        self.assertEqual(erros, [])
        self.assertEqual(registros[0]["data_nascimento"], dt.date(2016, 5, 20))

    def test_erros_por_linha(self):
        arq = xlsx([
            CABECALHO,
            ["Maria", dt.date(2016, 5, 20), "V1", "Ana", "8899", None],
            ["Pedro", "data errada", "V2", "Rui", "8898", None],
            ["Joana", dt.date(2017, 1, 1), "V1", "Rui", "8897", None],   # Código V repetido
            [None, dt.date(2017, 1, 1), "V3", "Rui", "8897", None],      # nome vazio
            ["Futuro", dt.date(2030, 1, 1), "V4", "Rui", "8897", None],  # nascimento no futuro
        ])
        registros, ignoradas = planilhas.validar_linhas(planilhas.ler_linhas(arq), hoje=dt.date(2026, 11, 16))
        # Só fica de fora o que não dá para cadastrar: Código V repetido e linha sem nome.
        self.assertEqual([i["linha"] for i in ignoradas], [4, 5])
        self.assertIn("repetido", ignoradas[0]["motivo"])
        self.assertIn("sem nome", ignoradas[1]["motivo"])
        por_nome = {r["nome"]: r for r in registros}
        self.assertEqual(sorted(por_nome), ["Futuro", "Maria", "Pedro"])
        self.assertEqual(por_nome["Maria"]["avisos"], [])
        self.assertIsNone(por_nome["Pedro"]["data_nascimento"])
        self.assertIn("não reconhecida", por_nome["Pedro"]["avisos"][0])
        self.assertIsNone(por_nome["Futuro"]["data_nascimento"])
        self.assertIn("futuro", por_nome["Futuro"]["avisos"][0])

    def test_so_o_nome_e_obrigatorio(self):
        registros, ignoradas = planilhas.validar_linhas(planilhas.ler_linhas(xlsx([["Nome"], ["  Maria   Souza "]])))
        self.assertEqual(ignoradas, [])
        self.assertEqual(registros[0]["nome"], "Maria Souza")
        for campo in ("data_nascimento", "responsavel", "telefone", "codigo_v"):
            self.assertIsNone(registros[0][campo])

    def test_texto_longo_e_cortado_com_aviso(self):
        arq = xlsx([["Nome", "Telefone"], ["Maria", "9" * 40]])
        registros, _ = planilhas.validar_linhas(planilhas.ler_linhas(arq))
        self.assertEqual(len(registros[0]["telefone"]), 30)
        self.assertIn("telefone", registros[0]["avisos"][0])

    def test_coluna_de_nomes_sem_titulo_e_reconhecida(self):
        arq = xlsx([["N", "TURMA", None, "RM", "CÓDIGO VINCULAR", "DATA NASC."],
                    [1, "A", "MARIA", 2024000001, "V1", "01/01/2018"],
                    [2, "B", "JOÃO", None, "V2", None]])
        registros, _ = planilhas.validar_linhas(planilhas.ler_linhas(arq))
        self.assertEqual([r["nome"] for r in registros], ["MARIA", "JOÃO"])

    def test_coluna_obrigatoria_ausente(self):
        arq = xlsx([["Responsável", "Telefone"], ["Maria", "88"]])
        with self.assertRaisesRegex(planilhas.ErroPlanilha, "nome"):
            planilhas.ler_linhas(arq)

    def test_arquivo_invalido(self):
        with self.assertRaises(planilhas.ErroPlanilha):
            planilhas.ler_linhas(io.BytesIO(b"isto nao e uma planilha"))

    def test_linhas_vazias_sao_ignoradas(self):
        arq = xlsx([CABECALHO, [None] * 6, ["Maria", dt.date(2016, 5, 20), "V1", "Ana", "8899", None]])
        self.assertEqual(len(planilhas.ler_linhas(arq)), 1)

    def test_codigo_v_e_opcional(self):
        arq = xlsx([["nome", "data_nascimento", "responsavel", "telefone"],
                    ["Maria", "20/05/2016", "Ana", "8899"]])
        registros, erros = planilhas.validar_linhas(planilhas.ler_linhas(arq))
        self.assertEqual(erros, [])
        self.assertIsNone(registros[0]["codigo_v"])

    def test_formato_da_lista_oficial_com_varias_abas(self):
        wb = Workbook()
        cab = ["N", "TURMA", "NOME", "RM", "CODIGO VINCULAR", "DATA NASC.", "IDADE", "RESPONSAVEIS",
               "Nº DE TELEFONE", None, dt.datetime(2026, 2, 1)]
        d1 = wb.active
        d1.title = "D1"
        d1.append(cab)
        d1.append(["=ROW(A1)", "C", " MARIA SILVA", 2024006104.0, "V4076", dt.datetime(2022, 11, 10),
                   "=INT((TODAY()-F2)/365.26)", "ANA", 996172051.0, None, "P"])
        d2 = wb.create_sheet("D2")
        d2.append(cab)
        d2.append([1, "A", "JOAO", "2022027250", "V0004", "09/04/2020", None, "RITA", "987339502/ 987384965"])
        d2.append([2, "B", "SEM RESPONSAVEL", None, "V0005", "01/01/2019", None, None, "988"])
        wb.create_sheet("vazia")
        saida = io.BytesIO()
        wb.save(saida)
        saida.seek(0)
        registros, ignoradas = planilhas.validar_linhas(planilhas.ler_linhas(saida), hoje=dt.date(2026, 12, 3))
        self.assertEqual([r["linha"] for r in registros], ["D1 · 2", "D2 · 2", "D2 · 3"])
        maria, joao, sem_responsavel = registros
        self.assertEqual((maria["nome"], maria["codigo_rm"], maria["codigo_v"], maria["telefone"]),
                         ("MARIA SILVA", "2024006104", "V4076", "996172051"))
        self.assertEqual(maria["data_nascimento"], dt.date(2022, 11, 10))
        self.assertEqual(joao["telefone"], "987339502/ 987384965")
        self.assertEqual((maria["distrito"], joao["distrito"]), ("D1", "D2"))
        self.assertEqual(ignoradas, [])
        self.assertIsNone(sem_responsavel["responsavel"])

    def test_distrito_da_aba_so_quando_nao_ha_coluna_distrito(self):
        wb = Workbook()
        wb.active.title = "d 3"
        wb.active.append(["NOME", "DATA NASC.", "RESPONSÁVEL", "TELEFONE", "DISTRITO"])
        wb.active.append(["ANA", "01/01/2018", "RITA", "988", "Centro"])
        wb.active.append(["BIA", "01/01/2018", "RITA", "988", None])
        outra = wb.create_sheet("Planilha2")
        outra.append(["NOME", "DATA NASC.", "RESPONSÁVEL", "TELEFONE"])
        outra.append(["CAIO", "01/01/2018", "RITA", "988"])
        saida = io.BytesIO()
        wb.save(saida)
        saida.seek(0)
        registros, _ = planilhas.validar_linhas(planilhas.ler_linhas(saida))
        self.assertEqual([r["distrito"] for r in registros], ["Centro", None, None])

    def test_aba_sem_coluna_obrigatoria_e_identificada(self):
        wb = Workbook()
        wb.active.append(["NOME", "DATA NASC.", "RESPONSÁVEL", "TELEFONE"])
        wb.create_sheet("D2").append(["RM", "DATA NASC.", "RESPONSÁVEL", "TELEFONE"])
        saida = io.BytesIO()
        wb.save(saida)
        saida.seek(0)
        with self.assertRaisesRegex(planilhas.ErroPlanilha, "Aba D2: .*nome"):
            planilhas.ler_linhas(saida)

    def test_modelo_segue_a_lista_oficial(self):
        from openpyxl import load_workbook
        aba = load_workbook(io.BytesIO(planilhas.modelo_importacao_criancas())).active
        self.assertEqual([c.value for c in aba[1]],
                         ["NOME", "RM", "CÓDIGO VINCULAR", "DATA NASC.", "IDADE", "RESPONSÁVEL", "TELEFONE"])

    def test_modelo_e_exportacao_geram_xlsx(self):
        conteudo = planilhas.modelo_importacao_criancas()
        registros, erros = planilhas.validar_linhas(planilhas.ler_linhas(io.BytesIO(conteudo)))
        self.assertEqual(erros, [])
        self.assertEqual(registros[0]["codigo_v"], "V0001")


def csv_em_memoria(texto, codificacao="utf-8", nome="criancas.csv"):
    arquivo = io.BytesIO(texto.encode(codificacao))
    arquivo.name = nome
    return arquivo


class CsvTests(unittest.TestCase):
    def test_csv_do_excel_brasileiro_com_ponto_e_virgula_e_acentos(self):
        texto = (
            "Nome;Data de Nascimento;Código V;Nome do responsável;Telefone para contato;Código RM\n"
            "Maria José;20/05/2016;V1;Ana;88999990001;\n"
            "João;2017-01-02;V2;Rui;88999990002;RM9\n"
        )
        for codificacao in ("utf-8", "utf-8-sig", "cp1252"):
            registros, erros = planilhas.validar_linhas(
                planilhas.ler_linhas(csv_em_memoria(texto, codificacao)), hoje=dt.date(2026, 12, 1))
            self.assertEqual(erros, [], codificacao)
            self.assertEqual([r["nome"] for r in registros], ["Maria José", "João"], codificacao)
            self.assertEqual(registros[1]["codigo_rm"], "RM9")
            self.assertEqual(registros[0]["data_nascimento"], dt.date(2016, 5, 20))

    def test_csv_com_virgula(self):
        texto = "nome,data_nascimento,codigo_v,responsavel,telefone\nAna,10/03/2015,V1,Resp,8899\n"
        registros, erros = planilhas.validar_linhas(planilhas.ler_linhas(csv_em_memoria(texto)))
        self.assertEqual(erros, [])
        self.assertEqual(registros[0]["codigo_v"], "V1")

    def test_csv_com_erro_aponta_a_linha(self):
        texto = (
            "nome;data_nascimento;codigo_v;responsavel;telefone\n"
            "Ana;10/03/2015;V1;Resp;8899\n"
            "Bia;abc;V2;Resp;8898\n"
        )
        registros, ignoradas = planilhas.validar_linhas(planilhas.ler_linhas(csv_em_memoria(texto)))
        self.assertEqual(ignoradas, [])
        self.assertEqual(registros[1]["linha"], 3)
        self.assertIsNone(registros[1]["data_nascimento"])
        self.assertTrue(registros[1]["avisos"])

    def test_csv_sem_coluna_obrigatoria(self):
        with self.assertRaises(planilhas.ErroPlanilha):
            planilhas.ler_linhas(csv_em_memoria("responsavel;telefone\nAna;88\n"))

    def test_csv_vazio(self):
        with self.assertRaises(planilhas.ErroPlanilha):
            planilhas.ler_linhas(csv_em_memoria(""))


if __name__ == "__main__":
    unittest.main()
