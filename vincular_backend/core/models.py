import uuid
from pathlib import Path

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models
from django.db.models import F, Q
from django.db.models.functions import Now
from django.utils import timezone


class Perfil(models.TextChoices):
    ADMINISTRADOR = "administrador", "Administrador"
    MONITOR = "monitor", "Monitor"


class UsuarioManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, login, password=None, **extra):
        if not login:
            raise ValueError("O login é obrigatório.")
        usuario = self.model(login=login, **extra)
        usuario.set_password(password)
        usuario.save(using=self._db)
        return usuario

    def create_superuser(self, login, password=None, **extra):
        extra.setdefault("perfil", Perfil.ADMINISTRADOR)
        extra.setdefault("nome", login)
        return self.create_user(login, password, **extra)


class Usuario(AbstractBaseUser):
    nome = models.CharField(max_length=255)
    login = models.CharField(max_length=150, unique=True)
    perfil = models.CharField(max_length=20, choices=Perfil.choices, default=Perfil.MONITOR)
    ativo = models.BooleanField(default=True)
    criado_em = models.DateTimeField(auto_now_add=True)

    USERNAME_FIELD = "login"
    REQUIRED_FIELDS = ["nome"]

    objects = UsuarioManager()

    class Meta:
        db_table = "usuario"

    @property
    def is_active(self):
        return self.ativo

    @property
    def eh_administrador(self):
        return self.perfil == Perfil.ADMINISTRADOR

    def __str__(self):
        return self.nome


def caminho_da_foto(instancia, nome_original):
    """Nome aleatório: o arquivo não revela o nome da criança nem é fácil de adivinhar."""
    extensao = Path(nome_original).suffix.lower()[:5] or ".jpg"
    return f"criancas/{uuid.uuid4().hex}{extensao}"


class Sessao(models.Model):
    """Um acesso aberto (um aparelho). Guarda só o hash da chave: quem lê o banco
    (ou um backup) não consegue entrar. Expira sem uso e também depois de um prazo máximo."""

    chave_hash = models.CharField(max_length=64, primary_key=True)
    usuario = models.ForeignKey(Usuario, on_delete=models.CASCADE, related_name="sessoes")
    criada_em = models.DateTimeField(auto_now_add=True)
    usada_em = models.DateTimeField(auto_now_add=True)
    aparelho = models.CharField(max_length=200, blank=True, default="")

    class Meta:
        db_table = "sessao"


class Crianca(models.Model):
    nome = models.CharField(max_length=255)
    # Só o nome é obrigatório: a importação aceita planilhas incompletas.
    data_nascimento = models.DateField(null=True, blank=True)
    codigo_v = models.CharField(max_length=50, unique=True)  # único e permanente
    responsavel = models.CharField(max_length=255, null=True, blank=True)
    telefone = models.CharField(max_length=30, null=True, blank=True)
    codigo_rm = models.CharField(max_length=50, null=True, blank=True)
    foto = models.ImageField(upload_to=caminho_da_foto, null=True, blank=True)
    distrito = models.CharField(max_length=100, null=True, blank=True)
    ativo = models.BooleanField(default=True)  # desligada = False (nunca apagar)
    # Perguntas da matrícula (opcionais).
    gosta = models.TextField(null=True, blank=True)
    nao_gosta = models.TextField(null=True, blank=True)
    observacao = models.TextField(null=True, blank=True)
    # Saúde e cuidados (TEA, TDAH, alergias, sensibilidade a som...): aparece em destaque para
    # quem cuida da criança, inclusive quando ela está realocada em outra sala.
    observacoes_importantes = models.TextField(null=True, blank=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "crianca"
        ordering = ["nome"]

    def __str__(self):
        return f"{self.nome} ({self.codigo_v})"


class ParNaoDuplicado(models.Model):
    """Duas crianças de nomes parecidos que o administrador confirmou serem pessoas diferentes
    (não voltam a aparecer em "possíveis duplicadas")."""

    crianca_a = models.ForeignKey(Crianca, on_delete=models.CASCADE, related_name="+")
    crianca_b = models.ForeignKey(Crianca, on_delete=models.CASCADE, related_name="+")
    criado_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "par_nao_duplicado"
        constraints = [
            models.UniqueConstraint(fields=["crianca_a", "crianca_b"], name="uq_par_nao_duplicado"),
            models.CheckConstraint(condition=Q(crianca_a__lt=F("crianca_b")), name="ck_par_ordenado"),
        ]


class Sala(models.Model):
    nome = models.CharField(max_length=150, unique=True)  # ex.: "Artesania Iara"
    profissional = models.ForeignKey(
        Usuario, null=True, blank=True, on_delete=models.SET_NULL, related_name="salas"
    )
    ativa = models.BooleanField(default=True)

    class Meta:
        db_table = "sala"
        ordering = ["nome"]

    def __str__(self):
        return self.nome


class DiaTurma(models.Model):
    """Relaciona a letra da turma (A–E) ao dia da semana (ISO: 1 = segunda)."""

    letra = models.CharField(max_length=1, primary_key=True)
    dia_semana = models.SmallIntegerField(unique=True)

    class Meta:
        db_table = "dia_turma"
        ordering = ["letra"]
        constraints = [
            models.CheckConstraint(condition=Q(letra__in=["A", "B", "C", "D", "E"]), name="ck_dia_turma_letra"),
            models.CheckConstraint(condition=Q(dia_semana__gte=1, dia_semana__lte=7), name="ck_dia_turma_dia"),
        ]

    def __str__(self):
        return self.letra


class Horario(models.TextChoices):
    # Guardados como D1/D2 (é como vêm nas planilhas dos dias); na tela viram 1 e 2.
    D1 = "D1", "1º horário (13:30–15h)"
    D2 = "D2", "2º horário (15:30–17h)"


HORAS_DO_HORARIO = {"D1": "13:30–15h", "D2": "15:30–17h"}


def codigo_turma(letra, horario):
    """Sigla da turma: letra do dia + número do horário (segunda 1º horário = A1, quarta 2º = C2)."""
    return f"{letra}{str(horario)[-1:]}"


class Turma(models.Model):
    """Sala + letra (dia) + horário (D1 = 1º tempo, D2 = 2º tempo) + ano."""

    sala = models.ForeignKey(Sala, on_delete=models.PROTECT, related_name="turmas")
    letra = models.ForeignKey(DiaTurma, on_delete=models.PROTECT, db_column="letra", related_name="turmas")
    horario = models.CharField(max_length=2, choices=Horario.choices)
    capacidade = models.SmallIntegerField(default=6)
    ano = models.SmallIntegerField()  # período anual

    class Meta:
        db_table = "turma"
        ordering = ["sala__nome", "letra", "horario"]
        constraints = [
            models.UniqueConstraint(fields=["sala", "letra", "horario", "ano"], name="uq_turma"),
            models.CheckConstraint(condition=Q(capacidade__gt=0), name="ck_turma_capacidade"),
            models.CheckConstraint(condition=Q(horario__in=["D1", "D2"]), name="ck_turma_horario"),
        ]

    @property
    def codigo(self):
        return codigo_turma(self.letra_id, self.horario)

    def __str__(self):
        return f"{self.sala} · {self.codigo}"


class Matricula(models.Model):
    """Vínculo criança–turma (por atividade). data_fim vazia = matrícula ativa.

    Capacidade, mesmo dia e um só tempo (D1/D2) por atividade são validados por gatilhos do banco.
    """

    crianca = models.ForeignKey(Crianca, on_delete=models.PROTECT, related_name="matriculas")
    turma = models.ForeignKey(Turma, on_delete=models.PROTECT, related_name="matriculas")
    data_inicio = models.DateField(default=timezone.localdate)
    data_fim = models.DateField(null=True, blank=True)

    class Meta:
        db_table = "matricula"
        constraints = [
            models.UniqueConstraint(
                fields=["crianca", "turma"], condition=Q(data_fim__isnull=True), name="uq_matricula_ativa"
            ),
            models.CheckConstraint(
                condition=Q(data_fim__isnull=True) | Q(data_fim__gte=F("data_inicio")),
                name="ck_matricula_datas",
            ),
        ]


class Realocacao(models.Model):
    """Realocação de um único dia, feita por administrador; pode exceder a capacidade."""

    crianca = models.ForeignKey(Crianca, on_delete=models.PROTECT, related_name="realocacoes")
    turma_origem = models.ForeignKey(Turma, on_delete=models.PROTECT, related_name="realocacoes_saida")
    turma_destino = models.ForeignKey(Turma, on_delete=models.PROTECT, related_name="realocacoes_entrada")
    data = models.DateField()
    realizada_por = models.ForeignKey(Usuario, on_delete=models.PROTECT, related_name="+")
    criada_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "realocacao"
        constraints = [
            models.CheckConstraint(condition=~Q(turma_origem=F("turma_destino")), name="ck_realocacao_turmas"),
            models.UniqueConstraint(fields=["crianca", "turma_origem", "data"], name="uq_realocacao_dia"),
        ]


class Situacao(models.TextChoices):
    PRESENTE = "presente", "Presente"
    AUSENTE = "ausente", "Ausente"
    AUSENTE_JUSTIFICADA = "ausente_justificada", "Ausente justificada"
    ATRASADO = "atrasado", "Atrasado"


# Situações que contam como presença no dia (frequência e totais de presentes).
SITUACOES_CONTADAS = (Situacao.PRESENTE, Situacao.ATRASADO, Situacao.AUSENTE_JUSTIFICADA)


class Presenca(models.Model):
    crianca = models.ForeignKey(Crianca, on_delete=models.PROTECT, related_name="presencas")
    turma = models.ForeignKey(Turma, on_delete=models.PROTECT, related_name="presencas")
    data = models.DateField()
    situacao = models.CharField(max_length=20, choices=Situacao.choices)
    justificativa = models.TextField(null=True, blank=True)
    registrado_por = models.ForeignKey(Usuario, on_delete=models.PROTECT, related_name="+")
    registrado_em = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "presenca"
        indexes = [
            models.Index(fields=["turma", "data"]),
            models.Index(fields=["crianca", "data"]),
            models.Index(fields=["data"], name="presenca_data_idx"),  # relatórios por período
        ]
        constraints = [
            models.UniqueConstraint(fields=["crianca", "turma", "data"], name="uq_presenca"),
            models.CheckConstraint(
                condition=(
                    Q(situacao="ausente_justificada", justificativa__isnull=False) & ~Q(justificativa="")
                )
                | (~Q(situacao="ausente_justificada") & Q(justificativa__isnull=True)),
                name="ck_presenca_justificativa",
            ),
        ]


class Ocorrencia(models.Model):
    """Registro da criança: um ocorrido ou uma evolução, escrito por monitor ou administrador."""

    class Tipo(models.TextChoices):
        OCORRIDO = "ocorrido", "Ocorrido"
        EVOLUCAO = "evolucao", "Evolução"

    crianca = models.ForeignKey(Crianca, on_delete=models.PROTECT, related_name="ocorrencias")
    tipo = models.CharField(max_length=20, choices=Tipo.choices, default=Tipo.OCORRIDO)
    data = models.DateField(default=timezone.localdate)  # dia do fato
    texto = models.TextField()
    categoria = models.CharField(max_length=100, null=True, blank=True)
    autor = models.ForeignKey(Usuario, on_delete=models.PROTECT, related_name="+")
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "ocorrencia"
        ordering = ["-data", "-criado_em"]
        indexes = [models.Index(fields=["crianca", "-data"])]


class DiarioSala(models.Model):
    """Diário da sala: uma página por dia, escrita pelo monitor da sala ou pelo administrador."""

    sala = models.ForeignKey(Sala, on_delete=models.PROTECT, related_name="diario")
    data = models.DateField(default=timezone.localdate)
    texto = models.TextField()
    autor = models.ForeignKey(Usuario, on_delete=models.PROTECT, related_name="+")
    atualizado_por = models.ForeignKey(Usuario, on_delete=models.PROTECT, related_name="+")
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "diario_sala"
        ordering = ["-data"]
        constraints = [models.UniqueConstraint(fields=["sala", "data"], name="uq_diario_sala_dia")]


class Auditoria(models.Model):
    """Histórico imutável, preenchido apenas por gatilhos do banco."""

    usuario_id = models.BigIntegerField(null=True, blank=True)
    data_hora = models.DateTimeField(db_default=Now())
    tabela = models.CharField(max_length=64)
    registro_id = models.BigIntegerField(null=True, blank=True)
    acao = models.CharField(max_length=10)
    valores_antes = models.JSONField(null=True, blank=True)
    valores_depois = models.JSONField(null=True, blank=True)

    class Meta:
        db_table = "auditoria"
        ordering = ["-data_hora", "-id"]
        indexes = [
            models.Index(fields=["tabela", "registro_id", "-data_hora"]),
            models.Index(fields=["usuario_id", "-data_hora"]),
        ]
