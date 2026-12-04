"""Busca ativa (faltas seguidas) e o painel em Excel."""
import datetime as dt
import io

from django.utils import timezone
from openpyxl import load_workbook

from core.models import Crianca, Presenca
from core.relatorios import busca_ativa

from .test_api_regras import BaseApi


def segundas_recentes(n):
    """As últimas n segundas-feiras até hoje (a turma "A" tem aula na segunda), da mais antiga à mais nova."""
    hoje = timezone.localdate()
    ultima = hoje - dt.timedelta(days=hoje.isoweekday() - 1)
    return [ultima - dt.timedelta(weeks=k) for k in range(n - 1, -1, -1)]


class _ComFaltas(BaseApi):
    def setUp(self):
        super().setUp()
        self.datas = segundas_recentes(5)
        self.sumida, self.voltou, self.justificou = self.crianca(1), self.crianca(2), self.crianca(3)
        for c in (self.sumida, self.voltou, self.justificou):
            self.matricular(c, self.a_d1)
        # Sumida: presente e depois 4 faltas. Voltou: 3 faltas e depois presente.
        # Justificou: faltas, mas a última foi justificada (interrompe a sequência).
        self.marcar_serie(self.sumida, ["presente", "ausente", "ausente", "ausente", "ausente"])
        self.marcar_serie(self.voltou, ["ausente", "ausente", "ausente", "ausente", "presente"])
        self.marcar_serie(self.justificou, ["ausente", "ausente", "ausente", "ausente", "ausente_justificada"])

    def marcar_serie(self, crianca, situacoes):
        for data, situacao in zip(self.datas, situacoes, strict=True):
            Presenca.objects.create(crianca=crianca, turma=self.a_d1, data=data, situacao=situacao,
                                    justificativa="Médico" if situacao == "ausente_justificada" else None,
                                    registrado_por=self.admin)



class BuscaAtivaTests(_ComFaltas):
    def test_so_quem_esta_faltando_seguido_agora(self):
        r = busca_ativa(3, hoje=timezone.localdate())
        self.assertEqual([c["crianca"] for c in r["criancas"]], [self.sumida.pk])
        c = r["criancas"][0]
        self.assertEqual(c["faltas_seguidas"], 4)
        self.assertEqual(c["desde"], self.datas[1].isoformat())
        self.assertEqual(c["ultima_presenca"], self.datas[0].isoformat())
        self.assertEqual(c["telefone"], self.sumida.telefone)
        self.assertEqual(len(c["salas"]), 1)
        self.assertEqual(busca_ativa(5, hoje=timezone.localdate())["total"], 0)

    def test_endpoint_so_do_administrador_e_valida_minimo(self):
        r = self.admin_api.get("/api/relatorios/busca-ativa/?minimo=4")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["total"], 1)
        self.assertEqual(self.admin_api.get("/api/relatorios/busca-ativa/?minimo=1").status_code, 400)
        self.assertEqual(self.monitor_api.get("/api/relatorios/busca-ativa/").status_code, 403)

    def test_excel_tem_uma_aba_por_visao(self):
        de, ate = self.datas[0].isoformat(), self.datas[-1].isoformat()
        r = self.admin_api.get(f"/api/relatorios/presencas/excel/?de={de}&ate={ate}&agrupar=semana")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertIn("relatorio_presencas_", r["Content-Disposition"])
        planilha = load_workbook(io.BytesIO(r.content))
        self.assertEqual(planilha.sheetnames, ["Resumo", "Por semana", "Por sala", "Por horário",
                                               "Por distrito", "Por dia da semana", "Sala x dia", "Crianças que mais faltaram",
                                               "Busca ativa"])
        resumo = {linha[0]: linha[1] for linha in planilha["Resumo"].iter_rows(values_only=True) if linha[0]}
        self.assertEqual(resumo["Registros de presença"], 15)
        self.assertEqual(resumo["Faltas"], 12)
        busca = list(planilha["Busca ativa"].iter_rows(values_only=True))
        self.assertEqual(busca[1][0], self.sumida.nome)
        self.assertEqual(self.monitor_api.get("/api/relatorios/presencas/excel/").status_code, 403)


class PorDistritoTests(_ComFaltas):
    def setUp(self):
        super().setUp()
        Crianca.objects.filter(pk=self.sumida.pk).update(distrito="D2")
        Crianca.objects.filter(pk=self.voltou.pk).update(distrito="D1")
        Crianca.objects.filter(pk=self.justificou.pk).update(distrito=None)
        self.de, self.ate = self.datas[0].isoformat(), self.datas[-1].isoformat()

    def test_painel_quebra_por_distrito_e_filtra(self):
        r = self.admin_api.get(f"/api/relatorios/presencas/?de={self.de}&ate={self.ate}").json()
        self.assertEqual([(d["nome"], d["criancas"], d["registros"]) for d in r["por_distrito"]],
                         [("D1", 1, 5), ("D2", 1, 5), ("Sem distrito", 1, 5)])
        self.assertEqual(r["por_distrito"][1]["taxa"], 20.0)  # D2: 1 presença em 5
        self.assertEqual([d["valor"] for d in r["distritos"]], ["D1", "D2", "sem"])

        so_d2 = self.admin_api.get(f"/api/relatorios/presencas/?de={self.de}&ate={self.ate}&distrito=D2").json()
        self.assertEqual(so_d2["totais"]["registros"], 5)
        self.assertEqual(so_d2["totais"]["criancas_matriculadas"], 1)
        sem = self.admin_api.get(f"/api/relatorios/presencas/?de={self.de}&ate={self.ate}&distrito=sem").json()
        self.assertEqual(sem["totais"]["registros"], 5)
        busca = self.admin_api.get("/api/relatorios/busca-ativa/?distrito=D1").json()
        self.assertEqual(busca["total"], 0)  # a sumida é do D2
