"""Testes automatizados das regras do Vincular (precisam do PostgreSQL ligado).

Rodar:  python manage.py test
Todos os dados abaixo são sintéticos.
"""
import io
import tempfile
from datetime import date

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import DatabaseError, connection, transaction
from django.test import TestCase, override_settings
from django.utils import timezone
from openpyxl import Workbook
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from core import planilhas
from core.services import lista_chamada
from core.models import (
    Auditoria, Crianca, DiaTurma, Matricula, Presenca, Realocacao, Sala, Turma, Usuario,
)

SEGUNDA = "2026-12-07"
SEGUNDA_SEGUINTE = "2026-12-14"
TERCA = "2026-12-08"
DOMINGO = "2026-12-06"
INICIO = date(2026, 1, 1)


class BaseApi(TestCase):
    def setUp(self):
        # A sequência do Código V não volta atrás com o rollback de cada teste; recomeça aqui.
        with connection.cursor() as cursor:
            cursor.execute("SELECT setval('seq_codigo_v', 1, false)")
        for numero, letra in enumerate("ABCDE", start=1):
            DiaTurma.objects.create(letra=letra, dia_semana=numero)
        self.admin = Usuario.objects.create_user(
            login="admin", password="senha-admin-123", nome="Admin", perfil="administrador")
        self.monitor = Usuario.objects.create_user(
            login="monitor1", password="senha-monitor-123", nome="Monitor", perfil="monitor")
        self.sala = Sala.objects.create(nome="Sala Teste", profissional=self.monitor)
        self.outra_sala = Sala.objects.create(nome="Outra Sala")
        self.a_d1 = self.turma(self.sala, "A", "D1")
        self.admin_api = self.cliente(self.admin)
        self.monitor_api = self.cliente(self.monitor)

    # ---------------------------------------------------------- ajudantes
    @staticmethod
    def cliente(usuario):
        api = APIClient()
        api.force_authenticate(user=usuario)
        return api

    @staticmethod
    def turma(sala, letra, horario):
        return Turma.objects.create(sala=sala, letra_id=letra, horario=horario, ano=2026)

    @staticmethod
    def crianca(numero):
        return Crianca.objects.create(
            nome=f"Crianca {numero}", data_nascimento=date(2016, 1, 1), codigo_v=f"T{numero:03d}",
            responsavel="Responsavel", telefone=f"8800000{numero:04d}")

    @staticmethod
    def matricular(crianca, turma):
        return Matricula.objects.create(crianca=crianca, turma=turma, data_inicio=INICIO)

    def matricular_api(self, crianca, turma):
        return self.admin_api.post(
            "/api/matriculas/",
            {"crianca": crianca.pk, "turma": turma.pk, "data_inicio": "2026-01-01"}, format="json")

    @staticmethod
    def ids_da_chamada(turma, data):
        """Quem consta na lista de chamada da turma na data (fn_lista_chamada)."""
        return {item["crianca"]: item for item in lista_chamada(turma.pk, data)}

    @staticmethod
    def marcar(api, crianca, turma, data, situacao, justificativa=None):
        return api.post(f"/api/criancas/{crianca.pk}/presencas/",
                        {"data": data, "turma": turma.pk, "situacao": situacao,
                         "justificativa": justificativa}, format="json")


class CadastroTests(BaseApi):
    def test_codigo_v_e_unico_e_imutavel(self):
        c = self.crianca(1)
        corpo = {"nome": "Outra", "data_nascimento": "2016-02-02", "codigo_v": c.codigo_v,
                 "responsavel": "Resp", "telefone": "8811111111"}
        duplicada = self.admin_api.post("/api/criancas/", corpo, format="json")
        self.assertEqual(duplicada.status_code, 400)
        self.assertEqual(duplicada.json()["codigo_v"], ["Já existe uma criança com este Código V."])
        resposta = self.admin_api.patch(f"/api/criancas/{c.pk}/", {"codigo_v": "OUTRO"}, format="json")
        self.assertEqual(resposta.status_code, 400)
        c.refresh_from_db()
        self.assertEqual(c.codigo_v, "T001")

    def test_monitor_nao_ve_telefone_e_so_ve_suas_criancas(self):
        dele, de_fora = self.crianca(1), self.crianca(2)
        self.matricular(dele, self.a_d1)
        resposta = self.monitor_api.get("/api/criancas/")
        self.assertEqual(resposta.status_code, 200)
        itens = resposta.json()["results"]
        self.assertEqual([i["codigo_v"] for i in itens], [dele.codigo_v])
        self.assertNotIn("telefone", itens[0])
        admin = self.admin_api.get("/api/criancas/").json()["results"]
        self.assertEqual(len(admin), 2)
        self.assertIn("telefone", admin[0])
        self.assertIsNotNone(de_fora)

    def test_admin_edita_dados_e_desliga_crianca(self):
        c = self.crianca(1)
        resposta = self.admin_api.patch(
            f"/api/criancas/{c.pk}/",
            {"nome": "Nome Corrigido", "telefone": "8899990000", "distrito": "  ", "ativo": False},
            format="json")
        self.assertEqual(resposta.status_code, 200, resposta.content)
        c.refresh_from_db()
        self.assertEqual((c.nome, c.telefone, c.distrito, c.ativo),
                         ("Nome Corrigido", "8899990000", None, False))

    def test_foto_enviada_e_removida_por_multipart(self):
        c = self.crianca(1)
        with tempfile.TemporaryDirectory() as pasta, override_settings(MEDIA_ROOT=pasta):
            foto = SimpleUploadedFile("foto.png", png_1x1(), content_type="image/png")
            resposta = self.admin_api.patch(f"/api/criancas/{c.pk}/", {"foto": foto}, format="multipart")
            self.assertEqual(resposta.status_code, 200, resposta.content)
            self.assertIn("/media/criancas/", resposta.json()["foto"])
            resposta = self.admin_api.patch(f"/api/criancas/{c.pk}/", {"foto": ""}, format="multipart")
            self.assertEqual(resposta.status_code, 200, resposta.content)
            self.assertIsNone(resposta.json()["foto"])

    def test_monitor_nao_edita_crianca(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        resposta = self.monitor_api.patch(f"/api/criancas/{c.pk}/", {"nome": "X"}, format="json")
        self.assertEqual(resposta.status_code, 403)

    def test_codigo_v_gerado_quando_vem_vazio(self):
        corpo = {"nome": "Sem Codigo", "data_nascimento": "2017-02-02",
                 "responsavel": "Resp", "telefone": "8811111111"}
        Crianca.objects.create(nome="Manual", data_nascimento=date(2016, 1, 1), codigo_v="V0002",
                               responsavel="R", telefone="8800000000")
        primeira = self.admin_api.post("/api/criancas/", corpo, format="json")
        segunda = self.admin_api.post("/api/criancas/", {**corpo, "codigo_v": "  "}, format="json")
        self.assertEqual(primeira.status_code, 201, primeira.content)
        self.assertEqual(segunda.status_code, 201, segunda.content)
        # Continua a sequência e pula o V0002 que já foi usado à mão.
        self.assertEqual(primeira.json()["codigo_v"], "V0001")
        self.assertEqual(segunda.json()["codigo_v"], "V0003")
        self.assertEqual(Crianca.objects.get(pk=segunda.json()["id"]).codigo_v, "V0003")

    def test_codigo_v_informado_continua_valendo(self):
        corpo = {"nome": "Com Codigo", "data_nascimento": "2017-02-02", "codigo_v": " ABC9 ",
                 "responsavel": "Resp", "telefone": "8811111111"}
        resposta = self.admin_api.post("/api/criancas/", corpo, format="json")
        self.assertEqual(resposta.json()["codigo_v"], "ABC9")

    def test_monitor_nao_cria_crianca(self):
        corpo = {"nome": "X", "data_nascimento": "2016-02-02", "codigo_v": "T999",
                 "responsavel": "R", "telefone": "88"}
        self.assertEqual(self.monitor_api.post("/api/criancas/", corpo, format="json").status_code, 403)


class MatriculaTests(BaseApi):
    def test_capacidade_de_seis(self):
        for n in range(1, 7):
            self.matricular(self.crianca(n), self.a_d1)
        setima = self.crianca(7)
        resposta = self.matricular_api(setima, self.a_d1)
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("Turma lotada", str(resposta.json()))

    def test_duas_atividades_no_dia_uma_em_d1_e_outra_em_d2(self):
        # D1 é o 1º tempo e D2 o 2º: a criança pode fazer uma atividade em cada.
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        a_d2 = self.turma(self.outra_sala, "A", "D2")
        self.assertEqual(self.matricular_api(c, a_d2).status_code, 201)

    def test_uma_atividade_por_tempo(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        outra_a_d1 = self.turma(self.outra_sala, "A", "D1")
        resposta = self.matricular_api(c, outra_a_d1)
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("neste tempo (D1)", str(resposta.json()))

    def test_todas_as_atividades_no_mesmo_dia(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        b_d2 = self.turma(self.sala, "B", "D2")
        resposta = self.matricular_api(c, b_d2)
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("outro dia da semana", str(resposta.json()))

    def test_turma_unica_por_sala_dia_e_horario(self):
        resposta = self.admin_api.post("/api/turmas/", {
            "sala": self.sala.pk, "letra": "A", "horario": "D1", "ano": 2026, "capacidade": 6}, format="json")
        self.assertEqual(resposta.status_code, 400)


class SalaTurmaTests(BaseApi):
    def test_sala_nome_unico_e_profissional_monitor(self):
        resposta = self.admin_api.post("/api/salas/", {"nome": "  Sala   Teste "}, format="json")
        self.assertEqual(resposta.status_code, 400)
        self.assertEqual(resposta.json()["nome"], ["Já existe uma sala com este nome."])
        resposta = self.admin_api.post("/api/salas/", {"nome": "Nova", "profissional": self.admin.pk}, format="json")
        self.assertEqual(resposta.status_code, 400)
        resposta = self.admin_api.post(
            "/api/salas/", {"nome": "  Nova   Sala ", "profissional": self.monitor.pk}, format="json")
        self.assertEqual(resposta.status_code, 201, resposta.content)
        self.assertEqual(resposta.json()["nome"], "Nova Sala")

    def test_turma_so_muda_capacidade_e_nao_abaixo_das_matriculas(self):
        for numero in range(3):
            self.matricular(self.crianca(numero), self.a_d1)
        url = f"/api/turmas/{self.a_d1.pk}/"
        self.assertEqual(self.admin_api.patch(url, {"horario": "D2"}, format="json").status_code, 400)
        self.assertEqual(self.admin_api.patch(url, {"capacidade": 2}, format="json").status_code, 400)
        resposta = self.admin_api.patch(url, {"capacidade": 8}, format="json")
        self.assertEqual(resposta.status_code, 200, resposta.content)
        self.assertEqual(resposta.json()["capacidade"], 8)

    def test_turma_com_matricula_nao_pode_ser_excluida(self):
        self.matricular(self.crianca(1), self.a_d1)
        resposta = self.admin_api.delete(f"/api/turmas/{self.a_d1.pk}/")
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("Não é possível excluir", resposta.json()["detail"])
        vazia = self.turma(self.sala, "B", "D1")
        self.assertEqual(self.admin_api.delete(f"/api/turmas/{vazia.pk}/").status_code, 204)

    def test_matricula_encerrada_e_crianca_desligada(self):
        c = self.crianca(1)
        resposta = self.matricular_api(c, self.a_d1)
        self.assertEqual(resposta.status_code, 201, resposta.content)
        self.assertEqual(resposta.json()["crianca_codigo_v"], c.codigo_v)
        url = f"/api/matriculas/{resposta.json()['id']}/"
        self.assertEqual(self.admin_api.patch(url, {"data_fim": "2025-12-31"}, format="json").status_code, 400)
        self.assertEqual(self.admin_api.patch(url, {"turma": self.a_d1.pk + 999}, format="json").status_code, 400)
        self.assertEqual(self.admin_api.patch(url, {"data_fim": "2026-06-30"}, format="json").status_code, 200)
        desligada = self.crianca(2)
        desligada.ativo = False
        desligada.save()
        resposta = self.matricular_api(desligada, self.a_d1)
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("desligada", str(resposta.json()))


class PresencaTests(BaseApi):
    def test_presenca_recusa_data_fora_do_dia_da_turma(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        resposta = self.marcar(self.admin_api, c, self.a_d1, DOMINGO, "presente")
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("segundas-feiras", str(resposta.json()))
        self.assertEqual(self.marcar(self.admin_api, c, self.a_d1, SEGUNDA, "presente").status_code, 200)

    def test_justificativa_obrigatoria_so_para_ausencia_justificada(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        self.assertEqual(self.marcar(self.admin_api, c, self.a_d1, SEGUNDA, "ausente_justificada").status_code, 400)
        resposta = self.marcar(self.admin_api, c, self.a_d1, SEGUNDA, "ausente_justificada", "Consulta")
        self.assertEqual(resposta.status_code, 200)
        presenca = Presenca.objects.get(crianca=c, turma=self.a_d1, data=SEGUNDA)
        self.assertEqual(presenca.justificativa, "Consulta")
        # corrigir para presente descarta a justificativa
        self.assertEqual(self.marcar(self.admin_api, c, self.a_d1, SEGUNDA, "presente").status_code, 200)
        presenca.refresh_from_db()
        self.assertEqual(presenca.situacao, "presente")
        self.assertIsNone(presenca.justificativa)

    def test_presenca_recusa_crianca_fora_da_lista(self):
        estranha = self.crianca(9)
        resposta = self.marcar(self.admin_api, estranha, self.a_d1, SEGUNDA, "presente")
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("não tem aula nesta turma", str(resposta.json()))
        # E o banco também recusa, mesmo sem passar pela API.
        with self.assertRaises(DatabaseError), transaction.atomic():
            Presenca.objects.create(crianca=estranha, turma=self.a_d1, data=SEGUNDA,
                                    situacao="presente", registrado_por=self.admin)

    def test_so_o_administrador_registra_presenca(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        self.assertEqual(self.marcar(self.monitor_api, c, self.a_d1, SEGUNDA, "presente").status_code, 403)
        corpo = {"crianca": c.pk, "turma": self.a_d1.pk, "data": SEGUNDA, "situacao": "presente"}
        self.assertEqual(self.monitor_api.post("/api/presencas/", corpo, format="json").status_code, 403)
        self.assertFalse(Presenca.objects.exists())
        # O monitor continua vendo as presenças das crianças da sala dele.
        self.assertEqual(self.marcar(self.admin_api, c, self.a_d1, SEGUNDA, "presente").status_code, 200)
        self.assertEqual(self.monitor_api.get("/api/presencas/").json()["count"], 1)

    def test_turma_chamada_nao_existe_mais(self):
        self.assertEqual(self.admin_api.get(f"/api/turmas/{self.a_d1.pk}/chamada/?data={SEGUNDA}").status_code, 404)


class RealocacaoTests(BaseApi):
    def test_so_administrador_realoca(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        destino = self.turma(self.outra_sala, "A", "D1")
        corpo = {"crianca": c.pk, "turma_origem": self.a_d1.pk,
                 "turma_destino": destino.pk, "data": SEGUNDA}
        self.assertEqual(self.monitor_api.post("/api/realocacoes/", corpo, format="json").status_code, 403)
        self.assertEqual(self.admin_api.post("/api/realocacoes/", corpo, format="json").status_code, 201)

    def test_realocacao_vale_so_naquele_dia(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        destino = self.turma(self.outra_sala, "A", "D1")
        corpo = {"crianca": c.pk, "turma_origem": self.a_d1.pk,
                 "turma_destino": destino.pk, "data": SEGUNDA}
        self.admin_api.post("/api/realocacoes/", corpo, format="json")

        origem_no_dia = self.ids_da_chamada(self.a_d1, SEGUNDA)
        destino_no_dia = self.ids_da_chamada(destino, SEGUNDA)
        origem_depois = self.ids_da_chamada(self.a_d1, SEGUNDA_SEGUINTE)
        self.assertNotIn(c.pk, origem_no_dia)
        self.assertTrue(destino_no_dia[c.pk]["realocada"])
        self.assertIn(c.pk, origem_depois)
        self.assertEqual(Matricula.objects.filter(crianca=c, data_fim__isnull=True).count(), 1)

    def test_data_da_realocacao_deve_ser_o_dia_da_turma_de_destino(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        b_d1 = self.turma(self.sala, "B", "D1")  # terça
        corpo = {"crianca": c.pk, "turma_origem": self.a_d1.pk, "turma_destino": b_d1.pk}
        errada = self.admin_api.post("/api/realocacoes/", {**corpo, "data": SEGUNDA}, format="json")
        self.assertEqual(errada.status_code, 400)
        certa = self.admin_api.post("/api/realocacoes/", {**corpo, "data": TERCA}, format="json")
        self.assertEqual(certa.status_code, 201)

    def test_realocacao_pode_passar_de_seis(self):
        destino = self.turma(self.outra_sala, "A", "D1")
        for n in range(1, 7):
            self.matricular(self.crianca(n), destino)
        visitante = self.crianca(7)
        self.matricular(visitante, self.a_d1)
        corpo = {"crianca": visitante.pk, "turma_origem": self.a_d1.pk,
                 "turma_destino": destino.pk, "data": SEGUNDA}
        self.assertEqual(self.admin_api.post("/api/realocacoes/", corpo, format="json").status_code, 201)
        lista = self.ids_da_chamada(destino, SEGUNDA)
        self.assertEqual(len(lista), 7)
        self.assertEqual(Realocacao.objects.count(), 1)


class AuditoriaTests(BaseApi):
    def test_auditoria_registra_quem_fez(self):
        corpo = {"nome": "Auditada", "data_nascimento": "2016-03-03", "codigo_v": "T500",
                 "responsavel": "R", "telefone": "8822222222"}
        resposta = self.admin_api.post("/api/criancas/", corpo, format="json")
        self.assertEqual(resposta.status_code, 201)
        registro = Auditoria.objects.get(tabela="crianca", registro_id=resposta.json()["id"], acao="INSERT")
        self.assertEqual(registro.usuario_id, self.admin.pk)
        self.assertEqual(registro.valores_depois["codigo_v"], "T500")

    def test_auditoria_nao_pode_ser_alterada_nem_apagada(self):
        self.crianca(1)
        self.assertTrue(Auditoria.objects.exists())
        with self.assertRaises(DatabaseError):
            with transaction.atomic():
                Auditoria.objects.all().update(acao="DELETE")
        with self.assertRaises(DatabaseError):
            with transaction.atomic():
                Auditoria.objects.all().delete()

    def test_apenas_administrador_le_a_auditoria(self):
        self.assertEqual(self.monitor_api.get("/api/auditoria/").status_code, 403)
        self.assertEqual(self.admin_api.get("/api/auditoria/").status_code, 200)

    def test_alteracao_de_presenca_fica_no_historico(self):
        c = self.crianca(1)
        self.matricular(c, self.a_d1)
        self.marcar(self.admin_api, c, self.a_d1, SEGUNDA, "presente")
        self.marcar(self.admin_api, c, self.a_d1, SEGUNDA, "ausente")
        acoes = list(Auditoria.objects.filter(tabela="presenca").order_by("id").values_list("acao", flat=True))
        self.assertEqual(acoes, ["INSERT", "UPDATE"])

    def test_lista_traz_nomes_de_quem_fez_da_crianca_e_da_sala(self):
        c = self.crianca(1)
        self.admin_api.patch(f"/api/criancas/{c.pk}/", {"responsavel": "Outro"}, format="json")
        self.admin_api.patch(f"/api/salas/{self.sala.pk}/", {"nome": "Sala Nova"}, format="json")
        self.admin_api.post("/api/matriculas/", {"crianca": c.pk, "turma": self.a_d1.pk}, format="json")
        resultados = self.admin_api.get("/api/auditoria/").json()["results"]
        por_tabela = {}
        for r in resultados:  # do mais recente ao mais antigo: fica o mais recente
            por_tabela.setdefault(r["tabela"], r)
        self.assertEqual(por_tabela["crianca"]["usuario_nome"], "Admin")
        self.assertEqual(por_tabela["crianca"]["crianca_nome"], "Crianca 1")
        self.assertEqual(por_tabela["matricula"]["crianca_nome"], "Crianca 1")
        self.assertEqual(por_tabela["matricula"]["crianca_id"], c.pk)
        self.assertEqual(por_tabela["sala"]["sala_nome"], "Sala Nova")
        detalhe = self.admin_api.get(f"/api/auditoria/{por_tabela['sala']['id']}/").json()
        self.assertEqual(detalhe["usuario_nome"], "Admin")

    def test_filtros_por_crianca_tabelas_e_periodo(self):
        c1, c2 = self.crianca(1), self.crianca(2)
        self.matricular(c1, self.a_d1)
        self.matricular(c2, self.a_d1)
        ids = {r["crianca_id"] for r in self.admin_api.get(f"/api/auditoria/?crianca={c1.pk}").json()["results"]}
        self.assertEqual(ids, {c1.pk})
        tabelas = {r["tabela"] for r in self.admin_api.get("/api/auditoria/?tabela__in=sala,turma").json()["results"]}
        self.assertEqual(tabelas, {"sala", "turma"})
        hoje = timezone.localdate().isoformat()
        self.assertGreater(self.admin_api.get(f"/api/auditoria/?de={hoje}&ate={hoje}").json()["count"], 0)
        self.assertEqual(self.admin_api.get("/api/auditoria/?ate=2000-01-01").json()["count"], 0)
        self.assertEqual(self.admin_api.get("/api/auditoria/?de=2026-02-01&ate=2026-01-01").status_code, 400)
        self.assertEqual(self.admin_api.get("/api/auditoria/?crianca=abc").status_code, 400)


def png_1x1():
    from PIL import Image
    saida = io.BytesIO()
    Image.new("RGB", (1, 1)).save(saida, format="PNG")
    return saida.getvalue()


def planilha(linhas):
    wb = Workbook()
    ws = wb.active
    ws.append(["nome", "data_nascimento", "codigo_v", "responsavel", "telefone"])
    for linha in linhas:
        ws.append(linha)
    saida = io.BytesIO()
    wb.save(saida)
    return SimpleUploadedFile("criancas.xlsx", saida.getvalue(), content_type=planilhas.XLSX_MIME)


class ImportacaoTests(BaseApi):
    def enviar(self, linhas, confirmar=False):
        url = "/api/importacao/criancas/" + ("?confirmar=1" if confirmar else "")
        return self.admin_api.post(url, {"arquivo": planilha(linhas)}, format="multipart")

    def test_previa_nao_grava_e_confirmacao_grava(self):
        linhas = [["Ana", "10/03/2015", "T700", "Resp", "8833333333"],
                  ["Bia", "12/04/2016", "T701", "Resp", "8833333334"]]
        previa = self.enviar(linhas)
        self.assertEqual(previa.status_code, 200)
        self.assertFalse(previa.json()["aplicado"])
        self.assertEqual(previa.json()["novas"], 2)
        self.assertEqual(Crianca.objects.count(), 0)
        gravada = self.enviar(linhas, confirmar=True)
        self.assertTrue(gravada.json()["aplicado"])
        self.assertEqual(Crianca.objects.count(), 2)

    def test_planilha_incompleta_e_importada_assim_mesmo(self):
        linhas = [["Ana", "10/03/2015", "T700", "Resp", "8833333333"],
                  ["So Nome", None, None, None, None],
                  ["Data Ruim", "abc", "T701", None, "88"],
                  [None, "10/03/2015", "T702", "Resp", "8833333333"],     # sem nome: fica de fora
                  ["Repetida", "10/03/2015", "T700", "Resp", "8833333333"]]  # Código V repetido
        corpo = self.enviar(linhas, confirmar=True).json()
        self.assertTrue(corpo["aplicado"])
        self.assertEqual(corpo["novas"], 3)
        self.assertEqual([i["linha"] for i in corpo["ignoradas"]], [5, 6])
        so_nome = Crianca.objects.get(nome="So Nome")
        self.assertRegex(so_nome.codigo_v, r"^V\d{4}$")
        self.assertIsNone(so_nome.data_nascimento)
        self.assertIsNone(so_nome.telefone)
        data_ruim = Crianca.objects.get(codigo_v="T701")
        self.assertIsNone(data_ruim.data_nascimento)
        aviso = {l["linha"]: l.get("aviso") for l in corpo["linhas"]}
        self.assertIn("não reconhecida", aviso[4])
        detalhe = self.admin_api.get(f"/api/criancas/{so_nome.pk}/").json()
        self.assertIsNone(detalhe["idade"])

    def test_edicao_pela_tela_aceita_campos_em_branco(self):
        crianca = self.crianca(1)
        resposta = self.admin_api.patch(
            f"/api/criancas/{crianca.pk}/",
            {"data_nascimento": "", "responsavel": " ", "telefone": ""}, format="multipart")
        self.assertEqual(resposta.status_code, 200, resposta.content)
        crianca.refresh_from_db()
        self.assertEqual((crianca.data_nascimento, crianca.responsavel, crianca.telefone), (None, None, None))
        self.assertEqual(self.admin_api.patch(
            f"/api/criancas/{crianca.pk}/", {"nome": "  "}, format="multipart").status_code, 400)

    def test_linha_sem_codigo_e_sem_data_avisa_pelo_nome(self):
        existente = self.crianca(1)
        corpo = self.enviar([["crianca 1", None, None, None, None],
                             ["Outra Pessoa", None, None, None, None],
                             ["OUTRA  pessoa", None, None, None, None]]).json()
        aviso = {l["linha"]: l.get("aviso") for l in corpo["linhas"]}
        self.assertIn(existente.codigo_v, aviso[2])
        self.assertIsNone(aviso[3])
        self.assertIn("linha 3", aviso[4])
        self.assertEqual(corpo["semelhantes"], 2)

    def test_celula_vazia_nao_apaga_dado_cadastrado(self):
        existente = self.crianca(1)
        telefone = existente.telefone
        self.enviar([["Crianca 1", None, existente.codigo_v, None, None]], confirmar=True)
        existente.refresh_from_db()
        self.assertEqual(existente.telefone, telefone)
        self.assertIsNotNone(existente.data_nascimento)

    def test_codigo_v_existente_e_atualizado(self):
        existente = self.crianca(1)
        linhas = [["Novo Nome", "01/01/2016", existente.codigo_v, "Resp Novo", "8844444444"]]
        resposta = self.enviar(linhas, confirmar=True)
        self.assertEqual(resposta.json()["atualizadas"], 1)
        existente.refresh_from_db()
        self.assertEqual(existente.nome, "Novo Nome")
        self.assertEqual(existente.telefone, "8844444444")
        self.assertEqual(Crianca.objects.count(), 1)

    def test_importacao_aceita_csv(self):
        texto = (
            "nome;data_nascimento;codigo_v;responsavel;telefone\n"
            "Ana;10/03/2015;T800;Resp;8833333333\n"
            "Bia;12/04/2016;T801;Resp;8833333334\n"
        )
        arquivo = SimpleUploadedFile("criancas.csv", texto.encode("cp1252"), content_type="text/csv")
        resposta = self.admin_api.post(
            "/api/importacao/criancas/?confirmar=1", {"arquivo": arquivo}, format="multipart")
        self.assertEqual(resposta.status_code, 200)
        self.assertTrue(resposta.json()["aplicado"])
        self.assertEqual(Crianca.objects.filter(codigo_v__in=["T800", "T801"]).count(), 2)

    def test_linha_sem_codigo_v_cria_com_codigo_gerado(self):
        existente = self.crianca(1)  # "Crianca 1", nascida em 01/01/2016
        linhas = [["Nova Sem Codigo", "05/05/2017", None, "Resp", "8833333335"],
                  ["crianca  1", "01/01/2016", None, "Resp", "8833333336"]]
        previa = self.enviar(linhas).json()
        self.assertEqual(previa["ignoradas"], [])
        self.assertEqual(previa["novas"], 2)
        aviso = {l["linha"]: l.get("aviso") for l in previa["linhas"]}
        self.assertIsNone(aviso[2])
        self.assertIn(existente.codigo_v, aviso[3])  # possível duplicada
        self.assertEqual(previa["semelhantes"], 1)
        gravada = self.enviar(linhas, confirmar=True).json()
        self.assertTrue(gravada["aplicado"])
        codigos = sorted(l["codigo_v"] for l in gravada["linhas"])
        self.assertEqual(codigos, ["V0001", "V0002"])
        self.assertEqual(Crianca.objects.get(codigo_v="V0001").nome, "Nova Sem Codigo")

    def test_previa_detalha_cada_linha(self):
        existente = self.crianca(1)
        linhas = [["Novo Nome", "01/01/2016", existente.codigo_v, "Responsavel", existente.telefone],
                  ["Bia", "12/04/2016", "T701", "Resp", "8833333334"],
                  [existente.nome, "01/01/2016", "T999", "Responsavel", "1"]]
        self.crianca(999)
        corpo = self.enviar(linhas).json()
        por_codigo = {item["codigo_v"]: item for item in corpo["linhas"]}
        self.assertEqual(por_codigo[existente.codigo_v]["acao"], "atualizada")
        self.assertEqual(por_codigo[existente.codigo_v]["alteracoes"],
                         {"nome": {"antes": "Crianca 1", "depois": "Novo Nome"}})
        self.assertEqual(por_codigo["T701"]["acao"], "nova")
        self.assertEqual(por_codigo["T999"]["alteracoes"]["telefone"]["depois"], "1")
        self.assertEqual(Crianca.objects.get(codigo_v=existente.codigo_v).nome, "Crianca 1")

    def test_monitor_nao_importa_nem_exporta_cadastro(self):
        self.assertEqual(self.monitor_api.get("/api/exportacao/criancas/").status_code, 403)
        arquivo = {"arquivo": planilha([])}
        self.assertEqual(
            self.monitor_api.post("/api/importacao/criancas/", arquivo, format="multipart").status_code, 403)


class MonitorTests(BaseApi):
    def criar_monitor(self, **extra):
        corpo = {"nome": "  Ana   Souza ", "login": "ana", "password": "senha-forte-987", "perfil": "monitor"}
        corpo.update(extra)
        return self.admin_api.post("/api/usuarios/", corpo, format="json")

    def test_cria_monitor_e_direciona_salas(self):
        resposta = self.criar_monitor(salas=[self.outra_sala.pk])
        self.assertEqual(resposta.status_code, 201, resposta.content)
        dados = resposta.json()
        self.assertEqual(dados["nome"], "Ana Souza")
        self.assertEqual(dados["salas"], [self.outra_sala.pk])
        self.assertEqual(dados["salas_nomes"], ["Outra Sala"])
        self.assertNotIn("password", dados)
        self.outra_sala.refresh_from_db()
        self.assertEqual(self.outra_sala.profissional_id, dados["id"])

    def test_pegar_sala_de_outro_monitor_transfere_e_remover_solta(self):
        ana = self.criar_monitor().json()
        resposta = self.admin_api.patch(
            f"/api/usuarios/{ana['id']}/", {"salas": [self.sala.pk]}, format="json")
        self.assertEqual(resposta.status_code, 200, resposta.content)
        self.sala.refresh_from_db()
        self.assertEqual(self.sala.profissional_id, ana["id"])
        self.assertEqual(self.admin_api.get(f"/api/usuarios/{self.monitor.pk}/").json()["salas"], [])

        self.admin_api.patch(f"/api/usuarios/{ana['id']}/", {"salas": []}, format="json")
        self.sala.refresh_from_db()
        self.assertIsNone(self.sala.profissional_id)

    def test_monitor_passa_a_ver_as_turmas_da_sala_recebida(self):
        self.assertEqual(self.monitor_api.get(f"/api/turmas/?sala={self.outra_sala.pk}").json()["count"], 0)
        self.admin_api.patch(
            f"/api/usuarios/{self.monitor.pk}/", {"salas": [self.sala.pk, self.outra_sala.pk]}, format="json")
        self.turma(self.outra_sala, "B", "D1")
        self.assertEqual(self.monitor_api.get(f"/api/turmas/?sala={self.outra_sala.pk}").json()["count"], 1)

    def test_desativar_solta_as_salas_e_bloqueia_login(self):
        resposta = self.admin_api.patch(f"/api/usuarios/{self.monitor.pk}/", {"ativo": False}, format="json")
        self.assertEqual(resposta.status_code, 200, resposta.content)
        self.assertEqual(resposta.json()["salas"], [])
        self.sala.refresh_from_db()
        self.assertIsNone(self.sala.profissional_id)
        login = self.client.post(
            "/api/auth/login/", {"login": "monitor1", "senha": "senha-monitor-123"}, content_type="application/json")
        self.assertEqual(login.status_code, 400)

    def test_regras_de_validacao(self):
        self.criar_monitor()
        repetido = self.criar_monitor(login=" ana ")
        self.assertEqual(repetido.json()["login"], ["Já existe um acesso com este login."])
        fraca = self.criar_monitor(login="bia", password="123")
        self.assertEqual(fraca.status_code, 400)
        self.assertIn("password", fraca.json())
        admin_com_sala = self.criar_monitor(login="caio", perfil="administrador", salas=[self.sala.pk])
        self.assertEqual(admin_com_sala.status_code, 400)
        self.assertIn("salas", admin_com_sala.json())

    def test_admin_nao_se_tranca_para_fora(self):
        url = f"/api/usuarios/{self.admin.pk}/"
        self.assertEqual(self.admin_api.patch(url, {"ativo": False}, format="json").status_code, 400)
        self.assertEqual(self.admin_api.patch(url, {"perfil": "monitor"}, format="json").status_code, 400)

    def test_troca_de_senha_e_ultimo_acesso(self):
        login = self.client.post(
            "/api/auth/login/", {"login": "monitor1", "senha": "senha-monitor-123"}, content_type="application/json")
        self.assertEqual(login.status_code, 200)
        self.assertIsNotNone(self.admin_api.get(f"/api/usuarios/{self.monitor.pk}/").json()["ultimo_acesso"])
        resposta = self.admin_api.patch(
            f"/api/usuarios/{self.monitor.pk}/", {"password": "nova-senha-456"}, format="json")
        self.assertEqual(resposta.status_code, 200, resposta.content)
        self.assertFalse(Token.objects.filter(user=self.monitor).exists())
        novo = self.client.post(
            "/api/auth/login/", {"login": "monitor1", "senha": "nova-senha-456"}, content_type="application/json")
        self.assertEqual(novo.status_code, 200)

    def test_monitor_nao_gerencia_acessos(self):
        self.assertEqual(self.monitor_api.get("/api/usuarios/").status_code, 403)
        self.assertEqual(self.monitor_api.patch(
            f"/api/usuarios/{self.monitor.pk}/", {"salas": [self.outra_sala.pk]}, format="json").status_code, 403)
