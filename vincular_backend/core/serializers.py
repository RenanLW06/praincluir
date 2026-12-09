import hashlib

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from rest_framework import serializers
from rest_framework.validators import UniqueValidator

from .autenticacao import encerrar_sessoes
from .models import (
    Auditoria,
    Crianca,
    DiarioSala,
    DiaTurma,
    Matricula,
    Ocorrencia,
    Perfil,
    Presenca,
    Realocacao,
    Sala,
    Situacao,
    Turma,
    Usuario,
)
from .permissions import eh_administrador
from .services import criancas_do_usuario, criancas_visiveis, turmas_do_usuario, validar_data_da_turma


def idade_hoje(nascimento):
    """Idade em anos completos hoje (None sem data de nascimento)."""
    if nascimento is None:
        return None
    hoje = timezone.localdate()
    return hoje.year - nascimento.year - ((hoje.month, hoje.day) < (nascimento.month, nascimento.day))


def normalizar_justificativa(situacao, justificativa):
    """Justificativa é obrigatória só para ausência justificada; nas demais é descartada."""
    justificativa = (justificativa or "").strip() or None
    if situacao == Situacao.AUSENTE_JUSTIFICADA:
        if not justificativa:
            raise serializers.ValidationError(
                {"justificativa": "A justificativa é obrigatória para ausência justificada."}
            )
        return justificativa
    return None


class LoginSerializer(serializers.Serializer):
    login = serializers.CharField()
    senha = serializers.CharField(write_only=True, trim_whitespace=False)


class UsuarioSerializer(serializers.ModelSerializer):
    """Cadastro de acessos. Para monitores, `salas` diz de quais salas ele faz a chamada."""

    login = serializers.CharField(max_length=150, validators=[])
    salas = serializers.PrimaryKeyRelatedField(
        many=True, required=False, queryset=Sala.objects.all(),
        error_messages={"does_not_exist": "Sala não encontrada."},
    )
    salas_nomes = serializers.SerializerMethodField()
    ultimo_acesso = serializers.DateTimeField(source="last_login", read_only=True)

    class Meta:
        model = Usuario
        fields = [
            "id", "nome", "login", "perfil", "ativo", "password", "criado_em",
            "ultimo_acesso", "salas", "salas_nomes",
        ]
        read_only_fields = ["criado_em"]
        extra_kwargs = {"password": {"write_only": True, "required": False}}

    def get_salas_nomes(self, usuario):
        return [s.nome for s in usuario.salas.all()]

    def validate_nome(self, valor):
        valor = " ".join(valor.split())
        if not valor:
            raise serializers.ValidationError("Informe o nome.")
        return valor

    def validate_login(self, valor):
        valor = valor.strip()
        if not valor or any(c.isspace() for c in valor):
            raise serializers.ValidationError("O login não pode ter espaços.")
        repetido = Usuario.objects.filter(login__iexact=valor)
        if self.instance is not None:
            repetido = repetido.exclude(pk=self.instance.pk)
        if repetido.exists():
            raise serializers.ValidationError("Já existe um acesso com este login.")
        return valor

    def validate(self, attrs):
        if self.instance is None and not attrs.get("password"):
            raise serializers.ValidationError({"password": "A senha é obrigatória."})
        if attrs.get("password"):
            try:
                validate_password(attrs["password"])
            except DjangoValidationError as erro:
                raise serializers.ValidationError({"password": list(erro.messages)}) from erro

        eu = self.context["request"].user
        if self.instance is not None and self.instance.pk == eu.pk:
            # Evita que o administrador tranque a si mesmo para fora do sistema.
            if attrs.get("ativo") is False:
                raise serializers.ValidationError({"ativo": "Você não pode desativar o seu próprio acesso."})
            if attrs.get("perfil", self.instance.perfil) != Perfil.ADMINISTRADOR:
                raise serializers.ValidationError({"perfil": "Você não pode tirar o seu próprio perfil de administrador."})

        perfil = attrs.get("perfil", self.instance.perfil if self.instance else Perfil.MONITOR)
        if attrs.get("salas") and perfil != Perfil.MONITOR:
            raise serializers.ValidationError({"salas": "Só monitores podem ser responsáveis por salas."})
        ativo = attrs.get("ativo", self.instance.ativo if self.instance else True)
        if attrs.get("salas") and not ativo:
            raise serializers.ValidationError({"salas": "Um acesso desativado não pode ficar responsável por salas."})
        return attrs

    def _vincular_salas(self, usuario, salas):
        """Cada sala tem um único monitor: escolher uma sala a tira de quem a tinha antes."""
        if usuario.perfil != Perfil.MONITOR or not usuario.ativo:
            salas = []
        if salas is None:
            return
        ids = [s.pk for s in salas]
        for sala in usuario.salas.exclude(pk__in=ids):
            sala.profissional = None
            sala.save(update_fields=["profissional"])
        for sala in Sala.objects.filter(pk__in=ids).exclude(profissional=usuario):
            sala.profissional = usuario
            sala.save(update_fields=["profissional"])

    def create(self, validated_data):
        senha = validated_data.pop("password")
        salas = validated_data.pop("salas", None)
        usuario = Usuario.objects.create_user(password=senha, **validated_data)
        self._vincular_salas(usuario, salas)
        return usuario

    def update(self, instance, validated_data):
        senha = validated_data.pop("password", None)
        salas = validated_data.pop("salas", None)
        for campo, valor in validated_data.items():
            setattr(instance, campo, valor)
        if senha:
            instance.set_password(senha)
        instance.save()
        # Sem a lista de salas, ainda é preciso soltar as salas de quem virou admin ou foi desativado.
        if salas is None and (instance.perfil != Perfil.MONITOR or not instance.ativo):
            salas = []
        self._vincular_salas(instance, salas)
        if senha or not instance.ativo:
            # Troca de senha ou desativação derruba as sessões abertas daquele acesso.
            encerrar_sessoes(instance)
        return instance


FORMATOS_DE_FOTO = {"JPEG", "PNG", "WEBP"}


def validar_foto(arquivo):
    """Foto da criança: imagem de verdade (o Pillow abre o arquivo), JPG/PNG/WEBP, até 5 MB."""
    if not arquivo:
        return arquivo
    if arquivo.size > settings.TAMANHO_MAXIMO_FOTO:
        raise serializers.ValidationError("A foto pode ter no máximo 5 MB.")
    formato = getattr(getattr(arquivo, "image", None), "format", None)
    if formato not in FORMATOS_DE_FOTO:
        raise serializers.ValidationError("Envie a foto em JPG, PNG ou WEBP.")
    return arquivo


def url_da_foto(crianca):
    """A foto só sai pela API (com login): /api/criancas/<id>/foto/?v=<versão>."""
    if not crianca.foto:
        return None
    versao = hashlib.sha256(crianca.foto.name.encode()).hexdigest()[:10]
    return f"/api/criancas/{crianca.pk}/foto/?v={versao}"


CAMPOS_PUBLICOS_CRIANCA = [
    "id", "nome", "data_nascimento", "idade", "codigo_v", "responsavel",
    "codigo_rm", "foto", "distrito", "ativo",
    "gosta", "nao_gosta", "observacao", "observacoes_importantes",
]


class CriancaSerializer(serializers.ModelSerializer):
    """Versão completa (administrador): inclui telefone."""

    idade = serializers.SerializerMethodField()
    # Opcional no cadastro: em branco, o banco gera o próximo (V0001, V0002...).
    codigo_v = serializers.CharField(
        max_length=50, required=False, allow_blank=True,
        validators=[UniqueValidator(
            queryset=Crianca.objects.all(), message="Já existe uma criança com este Código V.")])

    class Meta:
        model = Crianca
        fields = CAMPOS_PUBLICOS_CRIANCA + ["telefone", "criado_em", "atualizado_em"]
        read_only_fields = ["criado_em", "atualizado_em"]

    def get_idade(self, obj):
        return idade_hoje(obj.data_nascimento)

    def validate_nome(self, valor):
        valor = " ".join(valor.split())
        if not valor:
            raise serializers.ValidationError("Informe o nome.")
        return valor

    def validate_responsavel(self, valor):
        return " ".join((valor or "").split()) or None

    def validate_telefone(self, valor):
        return (valor or "").strip() or None

    def _texto_livre(self, valor):
        return (valor or "").strip() or None

    validate_gosta = validate_nao_gosta = validate_observacao = _texto_livre
    validate_observacoes_importantes = _texto_livre

    def validate_data_nascimento(self, valor):
        if valor is not None and valor > timezone.localdate():
            raise serializers.ValidationError("A data de nascimento não pode estar no futuro.")
        return valor

    def validate_codigo_v(self, valor):
        valor = valor.strip()
        if self.instance is not None and valor != self.instance.codigo_v:
            raise serializers.ValidationError("O Código V é permanente e não pode ser alterado.")
        return valor

    def create(self, validated_data):
        validated_data.setdefault("codigo_v", "")
        crianca = super().create(validated_data)
        crianca.refresh_from_db(fields=["codigo_v"])  # traz o código gerado pelo banco
        return crianca

    def validate_codigo_rm(self, valor):
        return (valor or "").strip() or None

    def validate_foto(self, valor):
        return validar_foto(valor)

    def to_representation(self, instancia):
        dados = super().to_representation(instancia)
        dados["foto"] = url_da_foto(instancia)
        return dados

    def validate_distrito(self, valor):
        return (valor or "").strip() or None


class CriancaMonitorSerializer(CriancaSerializer):
    """Versão para monitores: sem telefone. `so_hoje`: a criança não é das salas do monitor,
    só está realocada com ele hoje (ele não vê o histórico dela)."""

    so_hoje = serializers.SerializerMethodField()

    class Meta(CriancaSerializer.Meta):
        fields = CAMPOS_PUBLICOS_CRIANCA + ["so_hoje"]

    def get_so_hoje(self, obj):
        proprias = self.context.get("criancas_proprias")
        if proprias is None:
            request = self.context.get("request")
            if request is None:
                return False
            proprias = set(criancas_do_usuario(request.user).values_list("pk", flat=True))
            self.context["criancas_proprias"] = proprias
        return obj.pk not in proprias


class SalaSerializer(serializers.ModelSerializer):
    profissional_nome = serializers.CharField(source="profissional.nome", read_only=True, default=None)
    nome = serializers.CharField(max_length=150, validators=[])

    class Meta:
        model = Sala
        fields = ["id", "nome", "profissional", "profissional_nome", "ativa"]

    def validate_nome(self, valor):
        valor = " ".join(valor.split())
        if not valor:
            raise serializers.ValidationError("Informe o nome da sala.")
        repetida = Sala.objects.filter(nome__iexact=valor)
        if self.instance is not None:
            repetida = repetida.exclude(pk=self.instance.pk)
        if repetida.exists():
            raise serializers.ValidationError("Já existe uma sala com este nome.")
        return valor

    def validate_profissional(self, usuario):
        # O monitor da sala é quem faz a chamada das turmas dela.
        if usuario is not None and (usuario.perfil != Perfil.MONITOR or not usuario.ativo):
            raise serializers.ValidationError("Escolha um monitor ativo.")
        return usuario


class DiaTurmaSerializer(serializers.ModelSerializer):
    class Meta:
        model = DiaTurma
        fields = ["letra", "dia_semana"]


class TurmaSerializer(serializers.ModelSerializer):
    sala_nome = serializers.CharField(source="sala.nome", read_only=True)
    ocupadas = serializers.IntegerField(read_only=True)
    codigo = serializers.CharField(read_only=True)  # A1, C2...
    # Faixa de idade de quem está matriculado hoje (para pôr crianças novas com outras da mesma idade).
    idade_min = serializers.SerializerMethodField()
    idade_max = serializers.SerializerMethodField()

    IDENTIDADE = ("sala", "letra", "horario", "ano")

    class Meta:
        model = Turma
        fields = ["id", "sala", "sala_nome", "letra", "horario", "codigo", "capacidade", "ano", "ocupadas",
                  "idade_min", "idade_max"]

    def get_idade_min(self, obj):
        return idade_hoje(getattr(obj, "nasc_mais_novo", None))

    def get_idade_max(self, obj):
        return idade_hoje(getattr(obj, "nasc_mais_velho", None))

    def validate(self, attrs):
        if self.instance is not None:
            # Sala, dia, horário (D1/D2) e ano identificam a turma (presenças e matrículas dependem disso).
            for campo in self.IDENTIDADE:
                if campo in attrs and attrs[campo] != getattr(self.instance, campo):
                    raise serializers.ValidationError(
                        {campo: "Não é possível mudar sala, dia, horário ou ano de uma turma. Crie outra turma."})
            capacidade = attrs.get("capacidade")
            if capacidade is not None:
                ocupadas = self.instance.matriculas.filter(data_fim__isnull=True).count()
                if capacidade < ocupadas:
                    raise serializers.ValidationError(
                        {"capacidade": f"A turma já tem {ocupadas} criança(s) matriculada(s); a capacidade não pode ser menor."})
        return attrs


class MatriculaSerializer(serializers.ModelSerializer):
    crianca_nome = serializers.CharField(source="crianca.nome", read_only=True)
    crianca_codigo_v = serializers.CharField(source="crianca.codigo_v", read_only=True)
    crianca_nascimento = serializers.DateField(source="crianca.data_nascimento", read_only=True)
    crianca_idade = serializers.SerializerMethodField()

    class Meta:
        model = Matricula
        fields = ["id", "crianca", "crianca_nome", "crianca_codigo_v", "crianca_nascimento", "crianca_idade",
                  "turma", "data_inicio", "data_fim"]

    def get_crianca_idade(self, obj):
        return idade_hoje(obj.crianca.data_nascimento)

    def validate_crianca(self, crianca):
        if self.instance is None and not crianca.ativo:
            raise serializers.ValidationError("Esta criança está desligada. Reative o cadastro antes de matricular.")
        return crianca

    def validate(self, attrs):
        if self.instance is not None:
            # Depois de criada, a matrícula só pode ser encerrada (data_fim).
            for campo in ("crianca", "turma", "data_inicio"):
                if campo in attrs and attrs[campo] != getattr(self.instance, campo):
                    raise serializers.ValidationError(
                        {campo: "Só é possível encerrar a matrícula (data de fim)."})
        inicio = attrs.get("data_inicio", getattr(self.instance, "data_inicio", None)) or timezone.localdate()
        fim = attrs.get("data_fim")
        if fim is not None and fim < inicio:
            raise serializers.ValidationError({"data_fim": "A data de fim não pode ser antes do início da matrícula."})
        return attrs


class RealocacaoSerializer(serializers.ModelSerializer):
    crianca_nome = serializers.CharField(source="crianca.nome", read_only=True)
    origem_nome = serializers.CharField(source="turma_origem.__str__", read_only=True)
    destino_nome = serializers.CharField(source="turma_destino.__str__", read_only=True)

    class Meta:
        model = Realocacao
        fields = ["id", "crianca", "crianca_nome", "turma_origem", "origem_nome", "turma_destino",
                  "destino_nome", "data", "realizada_por", "criada_em"]
        read_only_fields = ["realizada_por", "criada_em"]

    def validate(self, attrs):
        # A criança passa o dia na turma de destino, então a data tem de ser o dia dessa turma.
        destino = attrs.get("turma_destino", getattr(self.instance, "turma_destino", None))
        data = attrs.get("data", getattr(self.instance, "data", None))
        if destino is not None and data is not None:
            validar_data_da_turma(destino, data)
        return attrs


class RealocacaoRapidaSerializer(serializers.Serializer):
    turma_origem = serializers.PrimaryKeyRelatedField(queryset=Turma.objects.select_related("letra"))
    turma_destino = serializers.PrimaryKeyRelatedField(queryset=Turma.objects.select_related("letra"))
    criancas = serializers.ListField(child=serializers.IntegerField(), required=False, allow_empty=False)
    data = serializers.DateField(required=False)

    def validate(self, attrs):
        attrs.setdefault("data", timezone.localdate())
        return attrs


class PresencaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Presenca
        fields = ["id", "crianca", "turma", "data", "situacao", "justificativa",
                  "registrado_por", "registrado_em"]
        read_only_fields = ["registrado_por", "registrado_em"]

    def validate_turma(self, turma):
        usuario = self.context["request"].user
        if not turmas_do_usuario(usuario).filter(pk=turma.pk).exists():
            raise serializers.ValidationError("Você não tem acesso a esta turma.")
        return turma

    def validate(self, attrs):
        if self.instance is None:  # na criação, a data tem de ser o dia da turma
            validar_data_da_turma(attrs["turma"], attrs["data"])
        situacao = attrs.get("situacao", getattr(self.instance, "situacao", None))
        justificativa = attrs.get("justificativa", getattr(self.instance, "justificativa", None))
        attrs["justificativa"] = normalizar_justificativa(situacao, justificativa)
        return attrs

    def update(self, instance, validated_data):
        # Criança, turma e data identificam o registro e não mudam.
        for campo in ("crianca", "turma", "data"):
            validated_data.pop(campo, None)
        return super().update(instance, validated_data)


def validar_data_nao_futura(valor):
    if valor > timezone.localdate():
        raise serializers.ValidationError("A data não pode ser no futuro.")
    return valor


class OcorrenciaSerializer(serializers.ModelSerializer):
    """Registro da criança (ocorrido ou evolução)."""

    autor_nome = serializers.CharField(source="autor.nome", read_only=True)

    class Meta:
        model = Ocorrencia
        fields = ["id", "crianca", "tipo", "data", "texto", "categoria", "autor", "autor_nome",
                  "criado_em", "atualizado_em"]
        read_only_fields = ["autor", "criado_em", "atualizado_em"]

    def validate_data(self, valor):
        return validar_data_nao_futura(valor)

    def update(self, instance, validated_data):
        validated_data.pop("crianca", None)  # o registro não muda de criança
        return super().update(instance, validated_data)

    def validate_crianca(self, crianca):
        usuario = self.context["request"].user
        if not eh_administrador(usuario) and not criancas_visiveis(usuario).filter(pk=crianca.pk).exists():
            raise serializers.ValidationError("Você não tem acesso a esta criança.")
        return crianca

    def validate_texto(self, valor):
        valor = valor.strip()
        if not valor:
            raise serializers.ValidationError("O texto não pode ficar vazio.")
        return valor

    def validate_categoria(self, valor):
        return (valor or "").strip() or None


class DiarioSalaSerializer(serializers.ModelSerializer):
    """Diário da sala: uma página por dia."""

    sala_nome = serializers.CharField(source="sala.nome", read_only=True)
    autor_nome = serializers.CharField(source="autor.nome", read_only=True)
    atualizado_por_nome = serializers.CharField(source="atualizado_por.nome", read_only=True)

    class Meta:
        model = DiarioSala
        fields = ["id", "sala", "sala_nome", "data", "texto", "autor", "autor_nome",
                  "atualizado_por", "atualizado_por_nome", "criado_em", "atualizado_em"]
        read_only_fields = ["autor", "atualizado_por", "criado_em", "atualizado_em"]
        validators = []  # a unicidade (sala, data) vira mensagem clara no validate

    def validate_sala(self, sala):
        usuario = self.context["request"].user
        if not eh_administrador(usuario) and sala.profissional_id != usuario.pk:
            raise serializers.ValidationError("Você só escreve no diário das suas salas.")
        return sala

    def validate_data(self, valor):
        return validar_data_nao_futura(valor)

    def validate_texto(self, valor):
        valor = valor.strip()
        if not valor:
            raise serializers.ValidationError("Escreva como foi o dia.")
        return valor

    def validate(self, attrs):
        if self.instance is None:
            data = attrs.get("data") or timezone.localdate()
            if DiarioSala.objects.filter(sala=attrs["sala"], data=data).exists():
                raise serializers.ValidationError(
                    {"data": ["Esta sala já tem um registro no diário neste dia: edite o que já existe."]})
        return attrs

    def update(self, instance, validated_data):
        validated_data.pop("sala", None)  # sala e dia identificam a página
        validated_data.pop("data", None)
        return super().update(instance, validated_data)


def _id_do_registro(registro, campo):
    valores = registro.valores_depois or registro.valores_antes or {}
    valor = valores.get(campo)
    return int(valor) if isinstance(valor, (int, str)) and str(valor).isdigit() else None


def id_crianca_da_auditoria(registro):
    if registro.tabela == "crianca":
        return registro.registro_id
    return _id_do_registro(registro, "crianca_id")


def id_sala_da_auditoria(registro):
    if registro.tabela == "sala":
        return registro.registro_id
    return _id_do_registro(registro, "sala_id")


def nomes_para_auditoria(registros):
    """Busca de uma vez os nomes citados numa página de auditoria (quem fez, criança, sala)."""
    registros = list(registros)
    usuarios = {r.usuario_id for r in registros if r.usuario_id}
    usuarios |= {r.registro_id for r in registros if r.tabela == "usuario" and r.registro_id}
    criancas = {i for i in map(id_crianca_da_auditoria, registros) if i}
    salas = {i for i in map(id_sala_da_auditoria, registros) if i}
    return {
        "usuarios": dict(Usuario.objects.filter(pk__in=usuarios).values_list("pk", "nome")),
        "criancas": dict(Crianca.objects.filter(pk__in=criancas).values_list("pk", "nome")),
        "salas": dict(Sala.objects.filter(pk__in=salas).values_list("pk", "nome")),
    }


class AuditoriaSerializer(serializers.ModelSerializer):
    """Os nomes vêm de `context["nomes"]` (veja nomes_para_auditoria); sem ele, ficam nulos."""

    usuario_nome = serializers.SerializerMethodField()
    crianca_id = serializers.SerializerMethodField()
    crianca_nome = serializers.SerializerMethodField()
    sala_nome = serializers.SerializerMethodField()

    class Meta:
        model = Auditoria
        fields = ["id", "usuario_id", "usuario_nome", "data_hora", "tabela", "registro_id", "acao",
                  "valores_antes", "valores_depois", "crianca_id", "crianca_nome", "sala_nome"]

    def _nome(self, grupo, chave):
        return self.context.get("nomes", {}).get(grupo, {}).get(chave) if chave else None

    def get_usuario_nome(self, registro):
        return self._nome("usuarios", registro.usuario_id)

    def get_crianca_id(self, registro):
        return id_crianca_da_auditoria(registro)

    def get_crianca_nome(self, registro):
        return self._nome("criancas", id_crianca_da_auditoria(registro))

    def get_sala_nome(self, registro):
        return self._nome("salas", id_sala_da_auditoria(registro))


class PresencaDaCriancaEntradaSerializer(serializers.Serializer):
    """Marcação de uma aula da criança: {data, turma, situacao, justificativa}."""

    data = serializers.DateField()
    turma = serializers.IntegerField(required=False, allow_null=True)  # vazio: todas as aulas do dia
    situacao = serializers.ChoiceField(choices=Situacao.choices)
    justificativa = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    def validate(self, attrs):
        attrs["justificativa"] = normalizar_justificativa(attrs["situacao"], attrs.get("justificativa"))
        return attrs
