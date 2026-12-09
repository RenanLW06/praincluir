"""Usuários, crianças, salas, turmas, matrículas e realocações."""
import mimetypes
import re
from collections import defaultdict

from django.db import transaction
from django.db.models import Count, Exists, Max, Min, OuterRef, Q
from django.http import FileResponse, Http404, HttpResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .. import conciliacao, duplicados, planilhas, relatorios
from ..models import Auditoria, Crianca, DiaTurma, Matricula, Presenca, Realocacao, Sala, Usuario
from ..permissions import AdminEscreveDemaisLeem, EhAdministrador, eh_administrador
from ..serializers import (
    CriancaMonitorSerializer,
    CriancaSerializer,
    DiaTurmaSerializer,
    MatriculaSerializer,
    PresencaDaCriancaEntradaSerializer,
    RealocacaoRapidaSerializer,
    RealocacaoSerializer,
    SalaSerializer,
    TurmaSerializer,
    UsuarioSerializer,
    idade_hoje,
)
from ..services import (
    criancas_do_usuario,
    criancas_visiveis,
    esta_na_chamada,
    lista_chamada,
    turmas_do_usuario,
    validar_data_da_turma,
)
from .auditoria import _filtro_auditoria_da_crianca, _pagina_de_auditoria
from .base import NOMES_DIAS_CURTOS, BaseViewSet, _data_da_query
from .presenca import _presencas_da_crianca


class UsuarioViewSet(BaseViewSet):
    queryset = Usuario.objects.order_by("nome").prefetch_related("salas")
    serializer_class = UsuarioSerializer
    permission_classes = [EhAdministrador]
    http_method_names = ["get", "post", "put", "patch", "head", "options"]  # desativar em vez de apagar
    filterset_fields = ["perfil", "ativo"]
    search_fields = ["nome", "login"]


class CriancaViewSet(BaseViewSet):
    permission_classes = [AdminEscreveDemaisLeem]
    parser_classes = [JSONParser, MultiPartParser, FormParser]  # multipart para a foto
    http_method_names = ["get", "post", "put", "patch", "head", "options"]  # desligar = ativo=false
    filterset_fields = {"ativo": ["exact"]}
    search_fields = ["nome", "codigo_v", "responsavel", "codigo_rm"]
    ordering_fields = ["nome", "data_nascimento", "codigo_v"]

    def get_queryset(self):
        consulta = criancas_visiveis(self.request.user)
        if self.request.query_params.get("sem_turma") in ("1", "true"):
            # "Sem sala": nenhuma matrícula em andamento (inclui quem nunca teve matrícula; um
            # exclude(matriculas__data_fim__isnull=True) deixaria essas de fora pelo LEFT JOIN).
            em_andamento = Matricula.objects.filter(crianca=OuterRef("pk"), data_fim__isnull=True)
            consulta = consulta.filter(~Exists(em_andamento))
            # Possíveis duplicadas ficam de fora: resolvem-se juntando (a cópia sem sala some).
            consulta = consulta.exclude(pk__in=duplicados.ids_em_duplicadas())
        distrito = (self.request.query_params.get("distrito") or "").strip()
        if distrito:  # "sem" = crianças sem distrito no cadastro
            consulta = consulta.filter(relatorios._q_distrito(distrito, prefixo=""))
        turmas = [t for t in (self.request.query_params.get("turma") or "").split(",") if t.strip().isdigit()]
        if turmas:  # quem está nessas turmas (ex.: a turma do horário, na tela do monitor),
            # incluindo as realocadas para elas hoje
            ids = [int(t) for t in turmas]
            consulta = consulta.filter(
                Q(matriculas__data_fim__isnull=True, matriculas__turma_id__in=ids)
                | Q(realocacoes__turma_destino_id__in=ids, realocacoes__data=timezone.localdate())
            ).distinct()
        sala = self.request.query_params.get("sala")
        if sala and sala.isdigit():  # quem está hoje numa sala (para os crachás, por exemplo)
            consulta = consulta.filter(matriculas__data_fim__isnull=True, matriculas__turma__sala_id=int(sala)).distinct()
        return consulta

    def get_serializer_class(self):
        if eh_administrador(self.request.user):
            return CriancaSerializer
        return CriancaMonitorSerializer

    def list(self, request, *args, **kwargs):
        resposta = super().list(request, *args, **kwargs)
        if request.query_params.get("com_salas") in ("1", "true"):
            # Ajuda a distinguir crianças de mesmo nome: as salas de cada uma ("Quarta · C1 · Judô").
            lista = resposta.data["results"] if isinstance(resposta.data, dict) else resposta.data
            salas = {item["id"]: [] for item in lista}
            matriculas = (
                Matricula.objects.filter(crianca_id__in=salas, data_fim__isnull=True,
                                         turma__in=turmas_do_usuario(request.user))
                .select_related("turma__sala", "turma__letra")
                .order_by("turma__letra__dia_semana", "turma__horario")
            )
            for m in matriculas:
                dia = NOMES_DIAS_CURTOS.get(m.turma.letra.dia_semana, m.turma.letra_id)
                salas[m.crianca_id].append(f"{dia} · {m.turma.codigo} · {m.turma.sala.nome}")
            for item in lista:
                item["salas"] = salas[item["id"]]
        return resposta

    @action(detail=False, methods=["post"], permission_classes=[EhAdministrador], url_path="desligar-em-lote")
    def desligar_em_lote(self, request):
        """Planilha com a coluna "Código V": prévia das crianças a desligar, ou desliga com ?confirmar=1.

        Desligar não apaga nada (como o botão Desligar): a criança sai das chamadas e pode ser reativada.
        """
        arquivo = request.FILES.get("arquivo")
        if arquivo is None:
            raise serializers.ValidationError({"arquivo": ["Envie a planilha com a coluna “Código V”."]})
        try:
            codigos = planilhas.codigos_v_da_planilha(arquivo.read())
        except planilhas.ErroPlanilha as erro:
            raise serializers.ValidationError({"arquivo": [str(erro)]}) from erro
        criancas = {c.codigo_v.upper(): c for c in Crianca.objects.filter(codigo_v__in=codigos)}
        salas = defaultdict(list)
        for m in (Matricula.objects.filter(crianca__in=criancas.values(), data_fim__isnull=True)
                  .select_related("turma__sala", "turma__letra")):
            dia = NOMES_DIAS_CURTOS.get(m.turma.letra.dia_semana, m.turma.letra_id)
            salas[m.crianca_id].append(f"{dia} · {m.turma.codigo} · {m.turma.sala.nome}")
        a_desligar = [c for c in criancas.values() if c.ativo]
        confirmar = request.query_params.get("confirmar") in ("1", "true", "sim")
        if confirmar and a_desligar:
            for crianca in a_desligar:  # um por um, para a auditoria registrar cada criança
                crianca.ativo = False
                crianca.save(update_fields=["ativo"])
        return Response({
            "criancas": [{"codigo_v": c.codigo_v, "nome": c.nome, "salas": salas[c.pk]}
                         for c in sorted(a_desligar, key=lambda c: c.nome)],
            "ja_desligadas": sorted(c.codigo_v for c in criancas.values() if not c.ativo),
            "nao_encontrados": [c for c in codigos if c not in criancas],
            "aplicado": confirmar and bool(a_desligar),
        })

    @action(detail=False, methods=["get"], permission_classes=[EhAdministrador])
    def distritos(self, request):
        """Distritos do cadastro, para o filtro da tela ("sem" = sem distrito)."""
        return Response(relatorios.distritos_existentes())

    @action(detail=False, methods=["get"], permission_classes=[EhAdministrador])
    def exportar(self, request):
        """As crianças do filtro da tela (busca, ativas, sem turma, distrito) em planilha.

        Além da aba com todas, uma aba por distrito quando há mais de um.
        """
        criancas = list(self.filter_queryset(self.get_queryset()).order_by("nome"))
        salas = defaultdict(list)
        matriculas = (Matricula.objects.filter(crianca__in=criancas, data_fim__isnull=True)
                      .select_related("turma__sala", "turma__letra")
                      .order_by("turma__letra__dia_semana", "turma__horario"))
        for m in matriculas:
            dia = NOMES_DIAS_CURTOS.get(m.turma.letra.dia_semana, m.turma.letra_id)
            salas[m.crianca_id].append(f"{dia} · {m.turma.codigo} · {m.turma.sala.nome}")
        cabecalhos = ["Nome", "Código V", "Nascimento", "Idade", "Responsável", "Telefone",
                      "Código RM", "Distrito", "Salas", "Situação", "Observações importantes",
                      "Gosta", "Não gosta", "Observação"]

        def linha(c):
            return [c.nome, c.codigo_v, c.data_nascimento, idade_hoje(c.data_nascimento), c.responsavel or "",
                    c.telefone or "", c.codigo_rm or "", (c.distrito or "").strip(), " | ".join(salas[c.pk]),
                    "ativa" if c.ativo else "desligada", c.observacoes_importantes or "", c.gosta or "",
                    c.nao_gosta or "", c.observacao or ""]

        abas = [("Crianças", cabecalhos, [linha(c) for c in criancas])]
        por_distrito = defaultdict(list)
        for c in criancas:
            por_distrito[(c.distrito or "").strip()].append(c)
        if len(por_distrito) > 1:
            for nome in sorted(por_distrito, key=lambda n: (n == "", n.casefold())):
                abas.append((nome or "Sem distrito", cabecalhos, [linha(c) for c in por_distrito[nome]]))

        partes = ["criancas"]
        if request.query_params.get("sem_turma") in ("1", "true"):
            partes.append("sem_turma")
        distrito = (request.query_params.get("distrito") or "").strip()
        if distrito:
            partes.append("sem_distrito" if distrito == relatorios.SEM_DISTRITO else re.sub(r"\W+", "_", distrito))
        resposta = HttpResponse(planilhas.gerar_xlsx_abas(abas), content_type=planilhas.XLSX_MIME)
        resposta["Content-Disposition"] = f'attachment; filename="{"_".join(partes)}.xlsx"'
        return resposta

    @action(detail=True, methods=["get"], permission_classes=[IsAuthenticated])
    def foto(self, request, pk=None):
        """A foto só é entregue a quem está logado e pode ver a criança (monitor: só as suas)."""
        crianca = self.get_object()
        if not crianca.foto:
            raise Http404
        try:
            arquivo = crianca.foto.open("rb")
        except FileNotFoundError as exc:
            raise Http404 from exc
        tipo = mimetypes.guess_type(crianca.foto.name)[0] or "application/octet-stream"
        resposta = FileResponse(arquivo, content_type=tipo)
        # A URL muda quando a foto muda (?v=...), então pode ficar no cache do navegador, só dele.
        resposta["Cache-Control"] = "private, max-age=604800"
        return resposta

    # ------------------------------------------------ crianças cadastradas em dobro
    @action(detail=False, methods=["get"], permission_classes=[EhAdministrador])
    def duplicadas(self, request):
        """Grupos de crianças ativas com o mesmo nome, com o que cada uma tem (salas, presenças...)."""
        grupos = duplicados.listar_duplicadas()
        return Response({"count": len(grupos), "results": grupos})

    @action(detail=False, methods=["get"], permission_classes=[EhAdministrador], url_path="duplicadas/excel")
    def duplicadas_excel(self, request):
        """As possíveis duplicadas em planilha, para conferir fora do sistema."""
        resposta = HttpResponse(duplicados.planilha_duplicadas(), content_type=planilhas.XLSX_MIME)
        nome = f"possiveis_duplicadas_{timezone.localdate().isoformat()}.xlsx"
        resposta["Content-Disposition"] = f'attachment; filename="{nome}"'
        return resposta

    @action(detail=False, methods=["post"], permission_classes=[EhAdministrador], url_path="duplicadas/conciliacao")
    def conciliacao(self, request):
        """Planilha de conciliação com a lista oficial: prévia, ou aplica com ?confirmar=1."""
        arquivo = request.FILES.get("arquivo")
        if arquivo is None:
            raise serializers.ValidationError({"arquivo": ["Envie a planilha de conciliação (.xlsx)."]})
        try:
            plano = conciliacao.planejar(conciliacao.ler(arquivo.read()))
        except planilhas.ErroPlanilha as erro:
            raise serializers.ValidationError({"arquivo": [str(erro)]}) from erro
        resumo = conciliacao.resumir(plano)
        confirmar = request.query_params.get("confirmar") in ("1", "true", "sim")
        if confirmar and plano["acoes"]:
            conciliacao.aplicar(plano)
        return Response({**resumo, "aplicado": confirmar and bool(plano["acoes"])})

    @action(detail=True, methods=["post"], permission_classes=[EhAdministrador])
    def juntar(self, request, pk=None):
        """POST {"duplicada": id}: leva tudo da duplicada para esta e desliga a duplicada."""
        manter = self.get_object()
        duplicada = request.data.get("duplicada")
        if not str(duplicada).isdigit():
            raise serializers.ValidationError({"duplicada": ["Informe a criança duplicada."]})
        try:
            resultado = duplicados.juntar(manter.pk, int(duplicada))
        except duplicados.ErroJuncao as erro:
            raise serializers.ValidationError({"duplicada": [str(erro)]}) from erro
        return Response(resultado)

    @action(detail=True, methods=["post"], permission_classes=[EhAdministrador])
    def diferentes(self, request, pk=None):
        """POST {"outra": id}: são pessoas diferentes (homônimas); some da lista de duplicadas."""
        crianca = self.get_object()
        outra = request.data.get("outra")
        if not str(outra).isdigit() or int(outra) == crianca.pk or not Crianca.objects.filter(pk=outra).exists():
            raise serializers.ValidationError({"outra": ["Criança inválida."]})
        duplicados.marcar_como_diferentes(crianca.pk, int(outra))
        return Response(status=204)

    @action(detail=True, methods=["get"], permission_classes=[EhAdministrador])
    def historico(self, request, pk=None):
        crianca = self.get_object()
        consulta = Auditoria.objects.filter(_filtro_auditoria_da_crianca(crianca.pk))
        return _pagina_de_auditoria(self, consulta)

    @action(detail=True, methods=["get", "post"], permission_classes=[IsAuthenticated])
    def presencas(self, request, pk=None):
        """Presença pela criança (é assim que o administrador faz a chamada, na entrada).

        GET `?data=` (padrão: hoje) e `?ano=` (padrão: o ano da data): salas da criança, as aulas
        dela nessa data (com a situação já marcada) e o histórico do ano, com o resumo.
        O monitor pode consultar (só as salas dele); marcar é só do administrador.
        POST {data, turma, situacao, justificativa}: marca uma aula. Sem `turma`, marca todas as
        aulas da criança nessa data. Devolve o mesmo que o GET.
        """
        if request.method == "POST" and not eh_administrador(request.user):
            raise PermissionDenied("Só o administrador registra presença.")
        crianca = self.get_object()  # monitor só alcança as crianças das suas turmas
        turmas = turmas_do_usuario(request.user)
        if request.method == "POST":
            entrada = PresencaDaCriancaEntradaSerializer(data=request.data)
            entrada.is_valid(raise_exception=True)
            dados = entrada.validated_data
            data = dados["data"]
            if dados.get("turma") is None:
                alvos = [a["turma"] for a in _presencas_da_crianca(crianca, turmas, data, data.year)["aulas"]]
                if not alvos:
                    raise serializers.ValidationError({"data": ["A criança não tem aula nesta data."]})
            else:
                alvos = [dados["turma"]]
            for turma_id in alvos:
                turma = turmas.select_related("letra").filter(pk=turma_id).first()
                if turma is None:
                    raise serializers.ValidationError({"turma": ["Turma não encontrada."]})
                validar_data_da_turma(turma, data)
                if not esta_na_chamada(turma.pk, data, crianca.pk):
                    raise serializers.ValidationError(
                        {"turma": ["A criança não tem aula nesta turma nesta data."]})
                Presenca.objects.update_or_create(
                    crianca=crianca, turma=turma, data=data,
                    defaults={"situacao": dados["situacao"], "justificativa": dados["justificativa"],
                              "registrado_por": request.user},
                )
        else:
            data = _data_da_query(request, padrao=timezone.localdate())
        ano = request.query_params.get("ano")
        ano = int(ano) if ano and ano.isdigit() else data.year
        # Criança só realocada para o monitor (não é das salas dele): sem histórico de frequência.
        com_historico = criancas_do_usuario(request.user).filter(pk=crianca.pk).exists()
        return Response(_presencas_da_crianca(crianca, turmas, data, ano, com_historico=com_historico))


class SalaViewSet(BaseViewSet):
    queryset = Sala.objects.select_related("profissional")
    serializer_class = SalaSerializer
    permission_classes = [AdminEscreveDemaisLeem]
    http_method_names = ["get", "post", "put", "patch", "head", "options"]
    filterset_fields = ["ativa", "profissional"]
    search_fields = ["nome"]


class DiaTurmaViewSet(BaseViewSet):
    queryset = DiaTurma.objects.all()
    serializer_class = DiaTurmaSerializer
    permission_classes = [AdminEscreveDemaisLeem]
    pagination_class = None


class TurmaViewSet(BaseViewSet):
    serializer_class = TurmaSerializer
    permission_classes = [AdminEscreveDemaisLeem]
    filterset_fields = ["sala", "letra", "horario", "ano"]

    def get_queryset(self):
        return (
            turmas_do_usuario(self.request.user)
            .select_related("sala", "letra")
            .annotate(
                ocupadas=Count("matriculas", filter=Q(matriculas__data_fim__isnull=True)),
                nasc_mais_velho=Min("matriculas__crianca__data_nascimento", filter=Q(matriculas__data_fim__isnull=True)),
                nasc_mais_novo=Max("matriculas__crianca__data_nascimento", filter=Q(matriculas__data_fim__isnull=True)),
            )
        )


class MatriculaViewSet(BaseViewSet):
    queryset = Matricula.objects.select_related("crianca", "turma").order_by("crianca__nome")
    serializer_class = MatriculaSerializer
    permission_classes = [EhAdministrador]
    filterset_fields = ["crianca", "turma"]

    def get_queryset(self):
        consulta = super().get_queryset()
        ativa = self.request.query_params.get("ativa")
        if ativa in ("1", "true"):
            consulta = consulta.filter(data_fim__isnull=True)
        elif ativa in ("0", "false"):
            consulta = consulta.filter(data_fim__isnull=False)
        return consulta


class RealocacaoViewSet(BaseViewSet):
    queryset = Realocacao.objects.select_related(
        "crianca", "turma_origem__sala", "turma_destino__sala").order_by("crianca__nome")
    serializer_class = RealocacaoSerializer
    permission_classes = [EhAdministrador]
    filterset_fields = {"crianca": ["exact"], "turma_origem": ["exact"], "turma_destino": ["exact"],
                        "data": ["exact", "gte", "lte"]}

    def perform_create(self, serializer):
        serializer.save(realizada_por=self.request.user)

    @action(detail=False, methods=["get", "post"])
    def rapida(self, request):
        """GET `?turma_origem=&data=`: quem está na chamada da turma nesse dia (o que dá para
        realocar) e as realocações que já saíram dela nesse dia (para desfazer).

        Realocação de um dia (o monitor faltou, a sala está fechada...).

        POST {turma_origem, turma_destino, criancas?: [ids], data?: hoje}. Sem `criancas`, leva
        todas as crianças que estão na chamada da turma de origem nesse dia. Vale só para essa
        data: no dia seguinte cada criança volta a aparecer na sala dela.
        Quem já estava realocado para a turma de origem é levado junto (a realocação dele passa
        a apontar para o destino; se o destino for a sala dele, a realocação é desfeita).
        """
        if request.method == "GET":
            entrada = RealocacaoRapidaSerializer(data=request.query_params, partial=True)
            entrada.is_valid(raise_exception=True)
            origem = entrada.validated_data.get("turma_origem")
            if origem is None:
                raise serializers.ValidationError({"turma_origem": ["Informe a turma."]})
            data = entrada.validated_data.get("data") or timezone.localdate()
            saidas = self.get_queryset().filter(turma_origem=origem, data=data)
            return Response({
                "data": data.isoformat(),
                "na_chamada": lista_chamada(origem.pk, data),
                "realocadas": RealocacaoSerializer(saidas, many=True).data,
            })
        entrada = RealocacaoRapidaSerializer(data=request.data)
        entrada.is_valid(raise_exception=True)
        dados = entrada.validated_data
        origem, destino, data = dados["turma_origem"], dados["turma_destino"], dados["data"]
        if origem.pk == destino.pk:
            raise serializers.ValidationError({"turma_destino": ["Escolha outra turma."]})
        validar_data_da_turma(origem, data, "data")
        validar_data_da_turma(destino, data, "turma_destino")

        na_chamada = {item["crianca"]: item for item in lista_chamada(origem.pk, data)}
        pedidas = dados.get("criancas")
        if pedidas is None:
            pedidas = list(na_chamada)
        fora = [c for c in pedidas if c not in na_chamada]
        if fora:
            raise serializers.ValidationError(
                {"criancas": ["Há crianças que não estão na chamada desta turma neste dia."]})
        if not pedidas:
            raise serializers.ValidationError({"criancas": ["Não há crianças nesta turma neste dia."]})

        realocadas, voltaram = [], []
        with transaction.atomic():
            for crianca_id in pedidas:
                item = na_chamada[crianca_id]
                if item["realocada"]:  # já estava aqui por realocação: segue para o destino
                    anterior = Realocacao.objects.get(crianca_id=crianca_id, turma_destino=origem, data=data)
                    if anterior.turma_origem_id == destino.pk:
                        anterior.delete()
                        voltaram.append(item["nome"])
                        continue
                    anterior.turma_destino = destino
                    anterior.realizada_por = request.user
                    anterior.save(update_fields=["turma_destino", "realizada_por"])
                else:
                    Realocacao.objects.create(crianca_id=crianca_id, turma_origem=origem,
                                              turma_destino=destino, data=data,
                                              realizada_por=request.user)
                realocadas.append(item["nome"])
        return Response({"realocadas": realocadas, "voltaram": voltaram, "data": data.isoformat()},
                        status=201)
