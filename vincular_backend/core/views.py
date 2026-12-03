import datetime as dt

from django.contrib.auth import authenticate
from django.contrib.auth.models import update_last_login
from django.db import connection
from django.db.models import Count, Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import importacao_matriculas, planilhas, planilhas_matriculas, relatorios
from .models import (
    Auditoria, Crianca, DiarioSala, DiaTurma, Matricula, Ocorrencia, Presenca,
    Realocacao, Sala, Turma, Usuario,
)
from .permissions import AdminEscreveDemaisLeem, EhAdministrador, eh_administrador
from .serializers import (
    AuditoriaSerializer, CriancaMonitorSerializer,
    CriancaSerializer, DiaTurmaSerializer, LoginSerializer, MatriculaSerializer,
    DiarioSalaSerializer, OcorrenciaSerializer, PresencaDaCriancaEntradaSerializer, PresencaSerializer, RealocacaoSerializer,
    SalaSerializer, TurmaSerializer, UsuarioSerializer, nomes_para_auditoria,
)
from .services import (
    criancas_visiveis, esta_na_chamada, turmas_do_usuario, validar_data_da_turma,
)

TAMANHO_MAXIMO_PLANILHA = 5 * 1024 * 1024  # 5 MB
TAMANHO_MAXIMO_PLANILHA_DIA = 15 * 1024 * 1024  # as planilhas dos dias têm muitas colunas de presença
MAXIMO_PLANILHAS_DIA = 10


class ContextoAuditoriaMixin:
    """Informa ao banco quem está operando (usado pelos gatilhos de auditoria).

    Funciona porque ATOMIC_REQUESTS=True: o valor vale só dentro da transação da requisição.
    """

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        usuario = request.user
        if usuario and usuario.is_authenticated:
            with connection.cursor() as cursor:
                cursor.execute("SELECT set_config('app.usuario_id', %s, true)", [str(usuario.pk)])


class BaseViewSet(ContextoAuditoriaMixin, viewsets.ModelViewSet):
    pass


NOMES_DIAS_CURTOS = {1: "Segunda", 2: "Terça", 3: "Quarta", 4: "Quinta", 5: "Sexta", 6: "Sábado", 7: "Domingo"}


def _data_da_query(request, nome="data", padrao=None):
    valor = request.query_params.get(nome)
    if not valor:
        return padrao
    return serializers.DateField().run_validation(valor)


# ---------------------------------------------------------------- autenticação
class LoginView(ContextoAuditoriaMixin, APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        dados = LoginSerializer(data=request.data)
        dados.is_valid(raise_exception=True)
        usuario = authenticate(
            request=request, username=dados.validated_data["login"], password=dados.validated_data["senha"]
        )
        if usuario is None:
            return Response({"detail": "Login ou senha inválidos."}, status=status.HTTP_400_BAD_REQUEST)
        token, _ = Token.objects.get_or_create(user=usuario)
        update_last_login(None, usuario)  # "último acesso" na tela de monitores (fora da auditoria)
        return Response({
            "token": token.key,
            "usuario": {"id": usuario.pk, "nome": usuario.nome, "perfil": usuario.perfil},
        })


class LogoutView(ContextoAuditoriaMixin, APIView):
    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class EuView(ContextoAuditoriaMixin, APIView):
    def get(self, request):
        u = request.user
        return Response({"id": u.pk, "nome": u.nome, "login": u.login, "perfil": u.perfil})


# ---------------------------------------------------------------- cadastros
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
    filterset_fields = {"ativo": ["exact"], "distrito": ["exact"]}
    search_fields = ["nome", "codigo_v", "responsavel", "codigo_rm"]
    ordering_fields = ["nome", "data_nascimento", "codigo_v"]

    def get_queryset(self):
        consulta = criancas_visiveis(self.request.user)
        if self.request.query_params.get("sem_turma") in ("1", "true"):
            consulta = consulta.exclude(matriculas__data_fim__isnull=True)  # "sem grupo"
        return consulta

    def get_serializer_class(self):
        if eh_administrador(self.request.user):
            return CriancaSerializer
        return CriancaMonitorSerializer

    def list(self, request, *args, **kwargs):
        resposta = super().list(request, *args, **kwargs)
        if request.query_params.get("com_salas") in ("1", "true"):
            # Ajuda a distinguir crianças de mesmo nome: as salas de cada uma ("Quarta · D1 · Judô").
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
                salas[m.crianca_id].append(f"{dia} · {m.turma.horario} · {m.turma.sala.nome}")
            for item in lista:
                item["salas"] = salas[item["id"]]
        return resposta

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
        return Response(_presencas_da_crianca(crianca, turmas, data, ano))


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
            .annotate(ocupadas=Count("matriculas", filter=Q(matriculas__data_fim__isnull=True)))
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
    queryset = Realocacao.objects.select_related("crianca")
    serializer_class = RealocacaoSerializer
    permission_classes = [EhAdministrador]
    filterset_fields = {"crianca": ["exact"], "turma_origem": ["exact"], "turma_destino": ["exact"],
                        "data": ["exact", "gte", "lte"]}

    def perform_create(self, serializer):
        serializer.save(realizada_por=self.request.user)


class PresencaViewSet(BaseViewSet):
    serializer_class = PresencaSerializer
    filterset_fields = {"turma": ["exact"], "crianca": ["exact"], "situacao": ["exact", "in"],
                        "data": ["exact", "gte", "lte"]}

    def get_queryset(self):
        return Presenca.objects.filter(turma__in=turmas_do_usuario(self.request.user)).order_by("-data", "id")

    def get_permissions(self):
        # Presença é registrada só pelo administrador (na entrada); o monitor apenas consulta.
        if self.action in ("list", "retrieve"):
            return [IsAuthenticated()]
        return [EhAdministrador()]

    def perform_create(self, serializer):
        serializer.save(registrado_por=self.request.user)

    def perform_update(self, serializer):
        serializer.save(registrado_por=self.request.user)


class OcorrenciaViewSet(BaseViewSet):
    """Registros da criança (ocorridos e evoluções). Monitor e administrador escrevem;
    quem escreveu (ou o administrador) edita; só o administrador exclui."""

    serializer_class = OcorrenciaSerializer
    filterset_fields = {"crianca": ["exact"], "tipo": ["exact"], "categoria": ["exact"],
                        "data": ["exact", "gte", "lte"]}
    search_fields = ["texto"]

    def get_queryset(self):
        return Ocorrencia.objects.select_related("autor").filter(
            crianca__in=criancas_visiveis(self.request.user)
        )

    def get_permissions(self):
        if self.action == "destroy":
            return [EhAdministrador()]
        return [IsAuthenticated()]

    def perform_create(self, serializer):
        serializer.save(autor=self.request.user)

    def perform_update(self, serializer):
        if not eh_administrador(self.request.user) and serializer.instance.autor_id != self.request.user.pk:
            raise PermissionDenied("Só quem escreveu o registro (ou o administrador) pode editá-lo.")
        serializer.save()


class DiarioSalaViewSet(BaseViewSet):
    """Diário das salas: uma página por sala e dia. O monitor lê e escreve só nas salas dele."""

    serializer_class = DiarioSalaSerializer
    filterset_fields = {"sala": ["exact"], "data": ["exact", "gte", "lte"]}
    search_fields = ["texto"]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        consulta = DiarioSala.objects.select_related("sala", "autor", "atualizado_por")
        if eh_administrador(self.request.user):
            return consulta
        return consulta.filter(sala__profissional=self.request.user)

    def get_permissions(self):
        if self.action == "destroy":
            return [EhAdministrador()]
        return [IsAuthenticated()]

    def perform_create(self, serializer):
        serializer.save(autor=self.request.user, atualizado_por=self.request.user)

    def perform_update(self, serializer):
        serializer.save(atualizado_por=self.request.user)


def _turma_resumida(turma):
    return {
        "turma": turma.pk, "sala": turma.sala.nome, "letra": turma.letra_id,
        "dia_semana": turma.letra.dia_semana, "horario": turma.horario, "ano": turma.ano,
    }


def _presencas_da_crianca(crianca, turmas, data, ano):
    """Monta a visão de presença de uma criança (só com as turmas que o usuário alcança)."""
    turmas = turmas.select_related("sala", "letra")
    matriculas = (
        Matricula.objects.filter(crianca=crianca, data_fim__isnull=True, turma__in=turmas)
        .select_related("turma__sala", "turma__letra")
        .order_by("turma__ano", "turma__letra__dia_semana", "turma__horario")
    )

    # Aulas na data: turmas do dia em que a criança está matriculada ou foi realocada,
    # conferidas na lista de chamada (quem foi realocado para fora não aparece na de origem).
    candidatas = turmas.filter(letra__dia_semana=data.isoweekday()).filter(
        Q(matriculas__crianca=crianca, matriculas__data_inicio__lte=data)
        & (Q(matriculas__data_fim__isnull=True) | Q(matriculas__data_fim__gte=data))
        | Q(realocacoes_entrada__crianca=crianca, realocacoes_entrada__data=data)
    ).distinct().order_by("horario")
    marcadas = {p.turma_id: p for p in Presenca.objects.filter(crianca=crianca, data=data)}
    aulas = []
    for turma in candidatas:
        if not crianca.ativo or not esta_na_chamada(turma.pk, data, crianca.pk):
            continue
        p = marcadas.get(turma.pk)
        aulas.append({
            **_turma_resumida(turma),
            "realocada": not Matricula.objects.filter(
                crianca=crianca, turma=turma, data_inicio__lte=data).filter(
                Q(data_fim__isnull=True) | Q(data_fim__gte=data)).exists(),
            "situacao": p.situacao if p else None,
            "justificativa": p.justificativa if p else None,
        })

    historico = (
        Presenca.objects.filter(crianca=crianca, turma__in=turmas, data__year=ano)
        .select_related("turma__sala", "turma__letra", "registrado_por")
        .order_by("-data", "turma__horario")
    )
    resumo = {"aulas": 0, "presente": 0, "atrasado": 0, "ausente": 0, "ausente_justificada": 0}
    registros = []
    for p in historico:
        resumo["aulas"] += 1
        resumo[p.situacao] += 1
        registros.append({
            "id": p.pk, "data": p.data.isoformat(), **_turma_resumida(p.turma),
            "situacao": p.situacao, "justificativa": p.justificativa,
            "registrado_por": p.registrado_por.nome,
        })
    # Frequência: presentes, atrasados e justificados contam como presença.
    contadas = resumo["presente"] + resumo["atrasado"] + resumo["ausente_justificada"]
    resumo["frequencia"] = round(100 * contadas / resumo["aulas"]) if resumo["aulas"] else None

    return {
        "crianca": {"id": crianca.pk, "nome": crianca.nome, "codigo_v": crianca.codigo_v, "ativo": crianca.ativo},
        "data": data.isoformat(),
        "ano": ano,
        "turmas": [{**_turma_resumida(m.turma), "data_inicio": m.data_inicio.isoformat()} for m in matriculas],
        "aulas": aulas,
        "historico": registros,
        "resumo": resumo,
    }


def _filtro_auditoria_da_crianca(crianca_id):
    relacionadas = ["matricula", "realocacao", "presenca", "ocorrencia"]
    return (
        Q(tabela="crianca", registro_id=crianca_id)
        | Q(tabela__in=relacionadas, valores_depois__crianca_id=crianca_id)
        | Q(tabela__in=relacionadas, valores_antes__crianca_id=crianca_id)
    )


def _pagina_de_auditoria(view, consulta):
    pagina = view.paginate_queryset(consulta)
    contexto = {**view.get_serializer_context(), "nomes": nomes_para_auditoria(pagina)}
    return view.get_paginated_response(AuditoriaSerializer(pagina, many=True, context=contexto).data)


class AuditoriaViewSet(ContextoAuditoriaMixin, viewsets.ReadOnlyModelViewSet):
    """Histórico. Além dos filtros diretos: `?tabela__in=a,b`, `?crianca=<id>`, `?de=` e `?ate=` (AAAA-MM-DD, horário local)."""

    queryset = Auditoria.objects.all()
    serializer_class = AuditoriaSerializer
    permission_classes = [EhAdministrador]
    filterset_fields = {"tabela": ["exact", "in"], "registro_id": ["exact"], "usuario_id": ["exact"],
                        "acao": ["exact"], "data_hora": ["gte", "lte"]}

    def get_queryset(self):
        consulta = super().get_queryset()
        parametros = self.request.query_params
        crianca = parametros.get("crianca")
        if crianca:
            if not crianca.isdigit():
                raise serializers.ValidationError({"crianca": "Criança inválida."})
            consulta = consulta.filter(_filtro_auditoria_da_crianca(int(crianca)))
        de = _data_da_query(self.request, "de")
        ate = _data_da_query(self.request, "ate")
        if de and ate and de > ate:
            raise serializers.ValidationError({"ate": "A data final precisa ser depois da inicial."})
        if de:
            consulta = consulta.filter(data_hora__date__gte=de)
        if ate:
            consulta = consulta.filter(data_hora__date__lte=ate)
        return consulta

    def list(self, request, *args, **kwargs):
        return _pagina_de_auditoria(self, self.filter_queryset(self.get_queryset()))

    def retrieve(self, request, *args, **kwargs):
        registro = self.get_object()
        contexto = {**self.get_serializer_context(), "nomes": nomes_para_auditoria([registro])}
        return Response(AuditoriaSerializer(registro, context=contexto).data)


# ---------------------------------------------------------------- planilhas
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
            for crianca, detalhe in zip(novas, detalhes_novas):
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
        if confirmar and plano["plano"]:
            resumo["criancas_novas"] = importacao_matriculas.gravar(plano, ano, inicio)
        aplicado = confirmar and bool(plano["plano"])
        return Response({
            **resumo,
            "ano": ano,
            "inicio": inicio.isoformat(),
            "aplicado": aplicado,
            "mensagem": (
                "Matrículas gravadas." if aplicado
                else "Nada novo para gravar." if not plano["plano"]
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


class RelatorioPresencasView(ContextoAuditoriaMixin, APIView):
    """Painel de presença: `?de=&ate=` (padrão: últimos 30 dias), `?sala=`, `?horario=D1|D2`,
    `?agrupar=dia|semana|mes`. Presentes, atrasados e justificados contam como presença."""

    permission_classes = [EhAdministrador]

    def get(self, request):
        ate = _data_da_query(request, "ate", padrao=timezone.localdate())
        de = _data_da_query(request, "de", padrao=ate - dt.timedelta(days=29))
        if de > ate:
            raise serializers.ValidationError({"de": ["A data inicial deve ser antes da final."]})
        if (ate - de).days > 731:
            raise serializers.ValidationError({"de": ["Escolha um período de até 2 anos."]})
        agrupar = request.query_params.get("agrupar") or "dia"
        if agrupar not in relatorios.AGRUPAMENTOS:
            raise serializers.ValidationError({"agrupar": ["Use dia, semana ou mes."]})
        horario = request.query_params.get("horario") or None
        if horario not in (None, "D1", "D2"):
            raise serializers.ValidationError({"horario": ["Use D1 ou D2."]})
        sala = request.query_params.get("sala")
        sala = int(sala) if sala and sala.isdigit() else None
        return Response(relatorios.relatorio_de_presencas(de, ate, sala, horario, agrupar))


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
