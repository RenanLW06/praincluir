"""Painel de presenças em Excel: uma aba por visão, prontas para prestar contas."""
import datetime as dt
import io

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

NOMES_DIAS = {1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo"}
NOMES_HORARIO = {"D1": "1º horário (13:30–15h)", "D2": "2º horário (15:30–17h)"}
CABECALHO_CONTAGENS = ["Presentes", "Atrasados", "Justificadas", "Faltas", "Registros", "Taxa de presença"]

TITULO = Font(bold=True, size=14)
NEGRITO = Font(bold=True)
FUNDO_CABECALHO = PatternFill("solid", fgColor="F4E4E1")


def _contagens(linha):
    taxa = linha.get("taxa")
    return [linha["presente"], linha["atrasado"], linha["ausente_justificada"], linha["ausente"],
            linha["registros"], None if taxa is None else taxa / 100]


def _data(iso):
    return dt.date.fromisoformat(iso) if iso else None


def _aba(planilha, titulo, cabecalhos, linhas, formatos=None):
    """Cria uma aba com cabeçalho destacado, largura automática e formatos por coluna."""
    aba = planilha.create_sheet(titulo[:31])
    aba.append(cabecalhos)
    for celula in aba[1]:
        celula.font = NEGRITO
        celula.fill = FUNDO_CABECALHO
        celula.alignment = Alignment(vertical="center", wrap_text=True)
    for linha in linhas:
        aba.append(list(linha))
    for indice, cabecalho in enumerate(cabecalhos, start=1):
        letra = get_column_letter(indice)
        valores = [len(str(c.value)) for c in aba[letra] if c.value is not None]
        aba.column_dimensions[letra].width = min(max([len(cabecalho), *valores]) + 2, 60)
        formato = (formatos or {}).get(cabecalho)
        if formato:
            for celula in aba[letra][1:]:
                celula.number_format = formato
    aba.freeze_panes = "A2"
    aba.auto_filter.ref = aba.dimensions
    return aba


FORMATOS = {"Taxa de presença": "0.0%", "Frequência": "0.0%", "Período": "DD/MM/YYYY",
            "Desde": "DD/MM/YYYY", "Última falta": "DD/MM/YYYY", "Última presença": "DD/MM/YYYY"}


def gerar_excel(relatorio, busca, nome_sala=None):
    filtro, totais, anterior = relatorio["filtro"], relatorio["totais"], relatorio["anterior"]
    planilha = Workbook()

    # ---- Resumo
    resumo = planilha.active
    resumo.title = "Resumo"
    resumo.append(["Painel de presenças"])
    resumo["A1"].font = TITULO
    linhas = [
        ("Período", f"{_data(filtro['de']):%d/%m/%Y} a {_data(filtro['ate']):%d/%m/%Y}"),
        ("Sala", nome_sala or "Todas as salas"),
        ("Horário", NOMES_HORARIO.get(filtro["horario"] or "", "Todos")),
        ("Distrito", {None: "Todos", "sem": "Sem distrito"}.get(filtro.get("distrito"), filtro.get("distrito"))),
        ("Gerado em", dt.datetime.now().strftime("%d/%m/%Y %H:%M")),
        (None, None),
        ("Taxa de presença", None if totais["taxa"] is None else totais["taxa"] / 100),
        ("Taxa no período anterior", None if anterior["taxa"] is None else anterior["taxa"] / 100),
        ("Presentes", totais["presente"]),
        ("Atrasados", totais["atrasado"]),
        ("Faltas justificadas", totais["ausente_justificada"]),
        ("Faltas", totais["ausente"]),
        ("Registros de presença", totais["registros"]),
        ("Dias com aula", totais["dias_com_aula"]),
        ("Média de presenças por dia", totais["media_por_dia"]),
        ("Crianças atendidas", totais["criancas_atendidas"]),
        ("Crianças matriculadas hoje", totais["criancas_matriculadas"]),
        (f"Crianças abaixo de {relatorio['limite_risco']}%", relatorio["criancas_em_risco"]),
        (f"Busca ativa ({busca['minimo']}+ faltas seguidas)", busca["total"]),
    ]
    for rotulo, valor in linhas:
        resumo.append([rotulo, valor])
    for linha in resumo.iter_rows(min_row=2):
        linha[0].font = NEGRITO
        if linha[0].value and str(linha[0].value).startswith("Taxa"):
            linha[1].number_format = "0.0%"
    resumo.append([])
    resumo.append(["Presentes, atrasados e faltas justificadas contam como presença."])
    resumo.column_dimensions["A"].width = 34
    resumo.column_dimensions["B"].width = 28

    agrupar = filtro["agrupar"]
    _aba(planilha, f"Por {'dia' if agrupar == 'dia' else 'semana' if agrupar == 'semana' else 'mês'}",
         ["Período", *CABECALHO_CONTAGENS],
         [[_data(p["periodo"]), *_contagens(p)] for p in relatorio["serie"]], FORMATOS)
    _aba(planilha, "Por sala", ["Sala", *CABECALHO_CONTAGENS],
         [[s["nome"], *_contagens(s)] for s in relatorio["por_sala"]], FORMATOS)
    _aba(planilha, "Por horário", ["Horário", *CABECALHO_CONTAGENS],
         [[NOMES_HORARIO.get(h["horario"], h["horario"]), *_contagens(h)] for h in relatorio["por_horario"]], FORMATOS)
    _aba(planilha, "Por distrito", ["Distrito", "Crianças", *CABECALHO_CONTAGENS],
         [[d["nome"], d["criancas"], *_contagens(d)] for d in relatorio["por_distrito"]], FORMATOS)
    _aba(planilha, "Por dia da semana", ["Dia", *CABECALHO_CONTAGENS],
         [[NOMES_DIAS.get(d["dia_semana"]), *_contagens(d)] for d in relatorio["por_dia_semana"]], FORMATOS)
    nomes_salas = {s["sala"]: s["nome"] for s in relatorio["por_sala"]}
    _aba(planilha, "Sala x dia", ["Sala", "Dia", *CABECALHO_CONTAGENS],
         sorted(([nomes_salas.get(c["sala"], c["sala"]), NOMES_DIAS.get(c["dia_semana"]), *_contagens(c)]
                 for c in relatorio["mapa_calor"]), key=lambda l: (str(l[0]), l[1] or "")), FORMATOS)
    _aba(planilha, "Crianças que mais faltaram", ["Criança", "Código V", *CABECALHO_CONTAGENS],
         [[c["nome"], c["codigo_v"], *_contagens(c)] for c in relatorio["criancas"]], FORMATOS)
    _aba(planilha, "Busca ativa",
         ["Criança", "Código V", "Faltas seguidas", "Desde", "Última falta", "Última presença",
          "Responsável", "Telefone", "Salas"],
         [[c["nome"], c["codigo_v"], c["faltas_seguidas"], _data(c["desde"]), _data(c["ultima_falta"]),
           _data(c["ultima_presenca"]), c["responsavel"] or "", c["telefone"] or "", " | ".join(c["salas"])]
          for c in busca["criancas"]], FORMATOS)

    saida = io.BytesIO()
    planilha.save(saida)
    return saida.getvalue()
