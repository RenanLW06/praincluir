from django.db import connection
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .calendario import erro_dia_da_turma
from .models import Crianca, Turma
from .permissions import eh_administrador


def turmas_do_usuario(usuario):
    """Administrador vê todas as turmas; monitor, só as das suas salas."""
    turmas = Turma.objects.all()
    if eh_administrador(usuario):
        return turmas
    return turmas.filter(sala__profissional=usuario)


def _q_matriculada_com(usuario):
    return Q(matriculas__data_fim__isnull=True, matriculas__turma__sala__profissional=usuario)


def criancas_visiveis(usuario):
    """Monitor vê as crianças matriculadas nas suas turmas e as realocadas para elas hoje
    (a realocação vale só no dia: depois a criança volta para a sala dela)."""
    if eh_administrador(usuario):
        return Crianca.objects.all()
    return Crianca.objects.filter(
        _q_matriculada_com(usuario)
        | Q(realocacoes__turma_destino__sala__profissional=usuario,
            realocacoes__data=timezone.localdate())
    ).distinct()


def criancas_do_usuario(usuario):
    """Crianças cujo histórico (registros, frequência) o usuário pode ver: todas para o
    administrador; para o monitor, só as matriculadas nas salas dele (não as realocadas)."""
    if eh_administrador(usuario):
        return Crianca.objects.all()
    return Crianca.objects.filter(_q_matriculada_com(usuario)).distinct()


def lista_chamada(turma_id, data):
    """Crianças que devem constar na chamada da turma nesta data (usa fn_lista_chamada)."""
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT crianca_id, nome, codigo_v, realocada FROM fn_lista_chamada(%s, %s)",
            [turma_id, data],
        )
        return [
            {"crianca": linha[0], "nome": linha[1], "codigo_v": linha[2], "realocada": linha[3]}
            for linha in cursor.fetchall()
        ]


def esta_na_chamada(turma_id, data, crianca_id):
    """A criança consta na lista de chamada da turma nesta data?"""
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT 1 FROM fn_lista_chamada(%s, %s) WHERE crianca_id = %s", [turma_id, data, crianca_id]
        )
        return cursor.fetchone() is not None


def validar_data_da_turma(turma, data, campo="data"):
    """Recusa datas que não caem no dia da semana da turma (A = segunda ... E = sexta)."""
    mensagem = erro_dia_da_turma(turma.letra_id, turma.letra.dia_semana, data)
    if mensagem:
        raise ValidationError({campo: [mensagem]})
