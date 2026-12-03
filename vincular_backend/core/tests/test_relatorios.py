"""Painel de presença: /api/relatorios/presencas/ (dados sintéticos)."""
from core.models import Presenca

from .test_api_regras import SEGUNDA, SEGUNDA_SEGUINTE, TERCA, BaseApi

URL = "/api/relatorios/presencas/"


class RelatorioTests(BaseApi):
    def setUp(self):
        super().setUp()
        self.a_d2 = self.turma(self.outra_sala, "A", "D2")
        self.b_d1 = self.turma(self.sala, "B", "D1")
        self.criancas = [self.crianca(n) for n in range(1, 5)]
        for c in self.criancas[:3]:
            self.matricular(c, self.a_d1)
            self.matricular(c, self.a_d2)
        self.matricular(self.criancas[3], self.b_d1)
        # Segunda: D1 = presente, atrasado, justificada; D2 = presente, falta, falta.
        marcas = [
            (0, self.a_d1, "presente"), (1, self.a_d1, "atrasado"), (2, self.a_d1, "ausente_justificada"),
            (0, self.a_d2, "presente"), (1, self.a_d2, "ausente"), (2, self.a_d2, "ausente"),
        ]
        for i, turma, situacao in marcas:
            Presenca.objects.create(
                crianca=self.criancas[i], turma=turma, data=SEGUNDA, situacao=situacao,
                justificativa="Médico" if situacao == "ausente_justificada" else None, registrado_por=self.admin)
        Presenca.objects.create(crianca=self.criancas[3], turma=self.b_d1, data=TERCA, situacao="presente",
                                registrado_por=self.admin)
        Presenca.objects.create(crianca=self.criancas[0], turma=self.a_d1, data=SEGUNDA_SEGUINTE,
                                situacao="ausente", registrado_por=self.admin)

    def get(self, **params):
        consulta = "&".join(f"{k}={v}" for k, v in {"de": SEGUNDA, "ate": SEGUNDA_SEGUINTE, **params}.items())
        r = self.admin_api.get(f"{URL}?{consulta}")
        self.assertEqual(r.status_code, 200, r.content)
        return r.json()

    def test_totais_contam_presente_atrasado_e_justificada(self):
        t = self.get()["totais"]
        self.assertEqual((t["registros"], t["presente"], t["atrasado"], t["ausente_justificada"], t["ausente"]),
                         (8, 3, 1, 1, 3))
        self.assertEqual(t["contadas"], 5)
        self.assertEqual(t["taxa"], 62.5)
        self.assertEqual(t["dias_com_aula"], 3)
        self.assertEqual(t["criancas_atendidas"], 4)
        self.assertEqual(t["criancas_matriculadas"], 4)

    def test_serie_por_dia_semana_e_mes(self):
        dia = self.get(agrupar="dia")["serie"]
        # 07/12 a 14/12: dias úteis (fim de semana sem aula não entra).
        self.assertEqual([p["periodo"] for p in dia][:2], [SEGUNDA, TERCA])
        self.assertEqual(len(dia), 6)
        self.assertEqual((dia[0]["contadas"], dia[0]["registros"]), (4, 6))
        semana = self.get(agrupar="semana")["serie"]
        self.assertEqual([(p["periodo"], p["registros"]) for p in semana], [(SEGUNDA, 7), (SEGUNDA_SEGUINTE, 1)])
        mes = self.get(agrupar="mes")["serie"]
        self.assertEqual([(p["periodo"], p["registros"]) for p in mes], [("2026-12-01", 8)])

    def test_por_sala_horario_dia_da_semana_e_mapa(self):
        dados = self.get()
        salas = {s["nome"]: (s["registros"], s["taxa"]) for s in dados["por_sala"]}
        self.assertEqual(salas, {"Sala Teste": (5, 80.0), "Outra Sala": (3, 33.3)})
        horarios = {h["horario"]: h["contadas"] for h in dados["por_horario"]}
        self.assertEqual(horarios, {"D1": 4, "D2": 1})
        self.assertEqual({d["dia_semana"]: d["registros"] for d in dados["por_dia_semana"]}, {1: 7, 2: 1})
        self.assertEqual(len(dados["mapa_calor"]), 3)  # Sala Teste seg/ter + Outra Sala seg

    def test_filtros_de_sala_e_horario(self):
        self.assertEqual(self.get(sala=self.outra_sala.pk)["totais"]["registros"], 3)
        self.assertEqual(self.get(horario="D1")["totais"]["registros"], 5)
        self.assertEqual(self.get(de=SEGUNDA, ate=SEGUNDA)["totais"]["registros"], 6)

    def test_criancas_com_mais_faltas_e_em_risco(self):
        dados = self.get()
        primeiras = [(c["codigo_v"], c["ausente"]) for c in dados["criancas"][:2]]
        self.assertEqual(primeiras, [("T002", 1), ("T003", 1)])  # empate: menor taxa primeiro
        # T001: presente, presente, falta = 67% em 3 aulas -> atenção (abaixo de 75%).
        self.assertEqual(dados["criancas_em_risco"], 1)

    def test_periodo_anterior_e_validacoes(self):
        dados = self.get(de=SEGUNDA_SEGUINTE, ate=SEGUNDA_SEGUINTE)
        self.assertEqual(dados["anterior"]["de"], "2026-12-13")
        self.assertEqual(self.admin_api.get(f"{URL}?de={TERCA}&ate={SEGUNDA}").status_code, 400)
        self.assertEqual(self.admin_api.get(f"{URL}?agrupar=ano").status_code, 400)
        self.assertEqual(self.monitor_api.get(URL).status_code, 403)
