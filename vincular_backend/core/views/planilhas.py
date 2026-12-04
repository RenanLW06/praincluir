"""Importação e exportação de planilhas."""
import datetime as dt

from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .. import importacao_matriculas, planilhas, planilhas_matriculas
from ..models import Crianca, Presenca
from ..permissions import EhAdministrador
from ..services import turmas_do_usuario
from .base import ContextoAuditoriaMixin, _data_da_query

TAMANHO_MAXIMO_PLANILHA = 5 * 1024 * 1024  # 5 MB
TAMANHO_MAXIMO_PLANILHA_DIA = 15 * 1024 * 1024  # as planilhas dos dias têm muitas colunas de presença
MAXIMO_PLANILHAS_DIA = 10


def _resposta_xlsx(conteudo, nome_arquivo):
    resposta = HttpResponse(conteudo, content_type=planilhas.XLSX_MIME)
    resposta["Content-Disposition"] = f'attachment; filename="{nome_arquivo}"'
    return resposta


def _para_json(valor):
    return valor.isoformat() if hasattr(valor, "isoformat") else valor


def _chave_pessoa(nome, nascimento):
    return (" ".join((nome or "").split()).casefold(), nascimento)


def _semelhantes_sem_codigo(registros):
    """Para linhas sem Código V: avisa se já existe alguém com o mesmo nome e nascimento
    (no cadastro ou em outra linha da planilha), pois pode ser a mesma criança.
    Sem data de nascimento na linha, compara só pelo nome."""
    sem_codigo = [r for r in registros if not r["codigo_v"]]
    if not sem_codigo:
        return {}
    nomes = {_chave_pessoa(r["nome"], None)[0] for r in sem_codigo}
    cadastradas, por_nome = {}, {}
    filtro = Q()
    for primeiro in {n.split(" ")[0] for n in nomes if n}:
        filtro |= Q(nome__istartswith=primeiro)
    for c in Crianca.objects.filter(filtro).only("nome", "data_nascimento", "codigo_v"):
        chave = _chave_pessoa(c.nome, c.data_nascimento)
        if chave[0] in nomes:
            cadastradas.setdefault(chave, c.codigo_v)
            por_nome.setdefault(chave[0], c.codigo_v)
    avisos, vistas = {}, {}
    for r in sem_codigo:
        chave = _chave_pessoa(r["nome"], r["data_nascimento"])
        codigo = cadastradas.get(chave) if r["data_nascimento"] else por_nome.get(chave[0])
        anterior = vistas.get(chave) if r["data_nascimento"] else vistas.get(chave[0])
        criterio = "nome e nascimento" if r["data_nascimento"] else "nome"
        if codigo:
            avisos[r["linha"]] = (
                f"Já existe uma criança com este {criterio} (Código V {codigo}). "
                "Se for a mesma, preencha o Código V na planilha para atualizar em vez de duplicar."
            )
        elif anterior is not None:
            avisos[r["linha"]] = f"Mesmo {criterio} da linha {anterior}: confira se não é repetida."
        else:
            vistas.setdefault(chave, r["linha"])
            vistas.setdefault(chave[0], r["linha"])
    return avisos


CAMPOS_ATUALIZAVEIS = ["nome", "data_nascimento", "responsavel", "telefone", "codigo_rm", "distrito"]


class ImportacaoCriancasView(ContextoAuditoriaMixin, APIView):
    """POST multipart com o campo `arquivo` (.xlsx ou .csv).

    Sem `?confirmar=1` apenas simula e devolve a prévia. Com `?confirmar=1` grava.
    Só o nome é obrigatório: linhas sem nome ou com Código V repetido ficam de fora
    (`ignoradas`) e o resto é importado. A chave é o Código V: existente é atualizado, novo
    é criado; sem Código V, o banco gera o código. Células vazias não apagam dados já cadastrados.
    """

    permission_classes = [EhAdministrador]
    parser_classes = [MultiPartParser]

    def post(self, request):
        arquivo = request.FILES.get("arquivo")
        if arquivo is None:
            return Response({"detail": "Envie a planilha no campo 'arquivo'."}, status=400)
        if arquivo.size > TAMANHO_MAXIMO_PLANILHA:
            return Response({"detail": "Arquivo maior que 5 MB."}, status=400)
        try:
            linhas = planilhas.ler_linhas(arquivo)
        except planilhas.ErroPlanilha as exc:
            return Response({"detail": str(exc)}, status=400)

        registros, ignoradas = planilhas.validar_linhas(linhas, hoje=timezone.localdate())
        existentes = {
            c.codigo_v: c
            for c in Crianca.objects.filter(codigo_v__in=[r["codigo_v"] for r in registros if r["codigo_v"]])
        }
        semelhantes = _semelhantes_sem_codigo(registros)
        novas, atualizar, sem_alteracao, detalhes, detalhes_novas = [], [], 0, [], []
        for r in registros:
            atual = existentes.get(r["codigo_v"]) if r["codigo_v"] else None
            avisos = list(r["avisos"])
            if r["linha"] in semelhantes:
                avisos.append(semelhantes[r["linha"]])
            item = {"linha": r["linha"], "codigo_v": r["codigo_v"], "nome": r["nome"],
                    **({"aviso": " ".join(avisos)} if avisos else {})}
            if atual is None:
                # Sem Código V, o banco gera o próximo ao gravar.
                dados = {c: r[c] for c in CAMPOS_ATUALIZAVEIS}
                novas.append(Crianca(**dados, codigo_v=r["codigo_v"] or ""))
                detalhes.append({**item, "acao": "nova", "alteracoes": {}})
                detalhes_novas.append(detalhes[-1])
                continue
            alteracoes = {}
            for campo in CAMPOS_ATUALIZAVEIS:
                novo = r.get(campo)
                antigo = getattr(atual, campo)
                if novo is not None and antigo != novo:
                    alteracoes[campo] = {"antes": _para_json(antigo), "depois": _para_json(novo)}
                    setattr(atual, campo, novo)
            if alteracoes:
                atualizar.append(atual)
                detalhes.append({**item, "acao": "atualizada", "alteracoes": alteracoes,
                                 "inativa": not atual.ativo})
            else:
                sem_alteracao += 1
                detalhes.append({**item, "acao": "sem_alteracao", "alteracoes": {},
                                 "inativa": not atual.ativo})

        confirmar = request.query_params.get("confirmar") in ("1", "true", "sim")
        aplicado = False
        if confirmar:
            Crianca.objects.bulk_create(novas, batch_size=500)
            # Mostra o Código V que o banco gerou para cada criança nova.
            gerados = dict(Crianca.objects.filter(pk__in=[c.pk for c in novas]).values_list("pk", "codigo_v"))
            for crianca, detalhe in zip(novas, detalhes_novas, strict=True):
                detalhe["codigo_v"] = gerados.get(crianca.pk, detalhe["codigo_v"])
            if atualizar:
                Crianca.objects.bulk_update(atualizar, CAMPOS_ATUALIZAVEIS, batch_size=500)
            aplicado = True

        return Response({
            "aplicado": aplicado,
            "novas": len(novas),
            "atualizadas": len(atualizar),
            "sem_alteracao": sem_alteracao,
            "ignoradas": ignoradas,
            "linhas": detalhes,
            "avisos": sum(1 for d in detalhes if d.get("aviso")),
            "semelhantes": len(semelhantes),
            "mensagem": (
                "Importação concluída." if aplicado
                else "Prévia: nada foi gravado. Envie com ?confirmar=1 para aplicar."
            ),
        })


class ImportacaoMatriculasView(ContextoAuditoriaMixin, APIView):
    """POST multipart com um ou mais `arquivos` (.xlsx de cada dia), `ano` e `inicio` (AAAA-MM-DD).

    Cada aba é uma sala e os blocos D1/D2 são os horários. Sem `?confirmar=1` só mostra a
    prévia; com `?confirmar=1` cria as salas, as crianças que faltam, as turmas e as
    matrículas. Grava como está na planilha: sem limite de vagas e sem as regras de mesmo
    dia/horário (o que foge da regra aparece em `avisos`).
    """

    permission_classes = [EhAdministrador]
    parser_classes = [MultiPartParser]

    def post(self, request):
        arquivos = request.FILES.getlist("arquivos")
        if not arquivos:
            return Response({"detail": "Envie as planilhas no campo 'arquivos'."}, status=400)
        if len(arquivos) > MAXIMO_PLANILHAS_DIA:
            return Response({"detail": f"Envie no máximo {MAXIMO_PLANILHAS_DIA} planilhas de uma vez."}, status=400)
        grandes = [a.name for a in arquivos if a.size > TAMANHO_MAXIMO_PLANILHA_DIA]
        if grandes:
            return Response({"detail": "Arquivo maior que 15 MB: " + ", ".join(grandes) + "."}, status=400)

        hoje = timezone.localdate()
        try:
            ano = int(request.data.get("ano") or hoje.year)
            inicio = dt.date.fromisoformat(request.data.get("inicio") or hoje.isoformat())
        except ValueError:
            return Response({"detail": "Ano ou data de início inválidos."}, status=400)
        if not 2000 <= ano <= 2100:
            return Response({"detail": "Ano inválido."}, status=400)

        try:
            lidas = [planilhas_matriculas.ler_planilha_do_dia(a.read(), a.name) for a in arquivos]
        except planilhas.ErroPlanilha as exc:
            return Response({"detail": str(exc)}, status=400)

        plano = importacao_matriculas.planejar(lidas, ano)
        resumo = importacao_matriculas.resumir(plano, lidas)
        confirmar = request.query_params.get("confirmar") in ("1", "true", "sim")
        tem_mudanca = bool(plano["plano"] or plano["desfazer"])
        if confirmar and tem_mudanca:
            resumo["criancas_novas"] = importacao_matriculas.gravar(plano, ano, inicio)
        aplicado = confirmar and tem_mudanca
        return Response({
            **resumo,
            "ano": ano,
            "inicio": inicio.isoformat(),
            "aplicado": aplicado,
            "mensagem": (
                "Matrículas gravadas." if aplicado
                else "Nada novo para gravar." if not tem_mudanca
                else "Prévia: nada foi gravado. Envie com ?confirmar=1 para aplicar."
            ),
        })


class ModeloImportacaoCriancasView(ContextoAuditoriaMixin, APIView):
    permission_classes = [EhAdministrador]

    def get(self, request):
        return _resposta_xlsx(planilhas.modelo_importacao_criancas(), "modelo_importacao_criancas.xlsx")


class ExportacaoCriancasView(ContextoAuditoriaMixin, APIView):
    permission_classes = [EhAdministrador]

    def get(self, request):
        consulta = Crianca.objects.order_by("nome")
        if request.query_params.get("ativo") in ("1", "true"):
            consulta = consulta.filter(ativo=True)
        cabecalhos = ["nome", "data_nascimento", "codigo_v", "responsavel", "telefone",
                      "codigo_rm", "distrito", "ativo"]
        linhas = [
            [c.nome, c.data_nascimento, c.codigo_v, c.responsavel, c.telefone,
             c.codigo_rm or "", c.distrito or "", "sim" if c.ativo else "não"]
            for c in consulta
        ]
        return _resposta_xlsx(planilhas.gerar_xlsx("criancas", cabecalhos, linhas), "criancas.xlsx")


class ExportacaoPresencasView(ContextoAuditoriaMixin, APIView):
    """GET ?inicio=AAAA-MM-DD&fim=AAAA-MM-DD[&turma=ID][&crianca=ID]"""

    def get(self, request):
        inicio = _data_da_query(request, "inicio")
        fim = _data_da_query(request, "fim")
        if not inicio or not fim:
            return Response({"detail": "Informe 'inicio' e 'fim' (AAAA-MM-DD)."}, status=400)
        consulta = (
            Presenca.objects.select_related("crianca", "turma__sala", "registrado_por")
            .filter(turma__in=turmas_do_usuario(request.user), data__gte=inicio, data__lte=fim)
            .order_by("data", "turma__sala__nome", "crianca__nome")
        )
        for parametro, campo in (("turma", "turma_id"), ("crianca", "crianca_id")):
            valor = request.query_params.get(parametro)
            if valor:
                consulta = consulta.filter(**{campo: valor})
        cabecalhos = ["data", "sala", "turma", "horario", "codigo_v", "nome",
                      "situacao", "justificativa", "registrado_por"]
        linhas = [
            [p.data, p.turma.sala.nome, p.turma.letra_id, p.turma.horario,
             p.crianca.codigo_v, p.crianca.nome, p.get_situacao_display(),
             p.justificativa or "", p.registrado_por.nome]
            for p in consulta
        ]
        nome = f"presencas_{inicio.isoformat()}_{fim.isoformat()}.xlsx"
        return _resposta_xlsx(planilhas.gerar_xlsx("presencas", cabecalhos, linhas), nome)
