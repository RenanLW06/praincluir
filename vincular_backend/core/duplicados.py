"""Crianças cadastradas mais de uma vez: encontrar e juntar.

"Juntar" leva tudo da duplicada para a que fica (matrículas, presenças, realocações e
registros), completa os dados que faltam e desliga a duplicada. Tudo numa transação e
registrado na auditoria (pelos gatilhos do banco).
"""
import difflib
import re
import unicodedata
from collections import defaultdict
from datetime import date

from django.db import connection, transaction
from django.db.models import Count, Q
from django.utils import timezone

from .models import Crianca, Matricula, Ocorrencia, ParNaoDuplicado, Presenca, Realocacao
from .planilhas import gerar_xlsx

CAMPOS_COMPLETAVEIS = ["data_nascimento", "responsavel", "telefone", "codigo_rm", "distrito", "foto"]
NOMES_DIAS = {1: "Seg", 2: "Ter", 3: "Qua", 4: "Qui", 5: "Sex", 6: "Sáb", 7: "Dom"}


class ErroJuncao(Exception):
    pass


def nome_normalizado(nome):
    """Maiúsculas/minúsculas, acentos e espaços não importam."""
    sem_acento = unicodedata.normalize("NFKD", nome or "").encode("ascii", "ignore").decode()
    return " ".join(sem_acento.casefold().split())


def nome_para_comparar(nome):
    """Como o nome normalizado, mas sem observações entre parênteses: "ANA (DUPLICADO)" = "ana"."""
    return nome_normalizado(re.sub(r"\([^)]*\)?", " ", nome or ""))


# Nomes escritos diferente (Sousa/Souza, Artur/Arthur) só contam com a mesma data de nascimento.
SEMELHANCA_MINIMA = 0.9


def nomes_parecidos(a, b):
    return difflib.SequenceMatcher(None, a, b).ratio() >= SEMELHANCA_MINIMA


def _par(a, b):
    return (a, b) if a < b else (b, a)


def grupos_de_duplicadas():
    """Grupos de crianças ativas que parecem a mesma pessoa: mesmo nome (sem acento, caixa e observações
    entre parênteses) ou nome quase igual com a mesma data de nascimento. Sem os pares já marcados
    como pessoas diferentes."""
    criancas = list(Crianca.objects.filter(ativo=True).only("id", "nome", "data_nascimento"))
    chefe = {c.pk: c.pk for c in criancas}

    def raiz(i):
        while chefe[i] != i:
            chefe[i] = chefe[chefe[i]]
            i = chefe[i]
        return i

    def unir(a, b):
        chefe[raiz(a)] = raiz(b)

    por_nome, por_nascimento = defaultdict(list), defaultdict(list)
    for c in criancas:
        nome = nome_para_comparar(c.nome)
        por_nome[nome].append(c.pk)
        if c.data_nascimento:
            por_nascimento[c.data_nascimento].append((c.pk, nome))
    for ids in por_nome.values():
        for outro in ids[1:]:
            unir(ids[0], outro)
    for lista in por_nascimento.values():
        for i, (a, nome_a) in enumerate(lista):
            for b, nome_b in lista[i + 1:]:
                if nome_a != nome_b and nomes_parecidos(nome_a, nome_b):
                    unir(a, b)

    juntos = defaultdict(list)
    for c in criancas:
        juntos[raiz(c.pk)].append(c.pk)
    ignorados = set(ParNaoDuplicado.objects.values_list("crianca_a_id", "crianca_b_id"))
    grupos = []
    for ids in juntos.values():
        if len(ids) < 2:
            continue
        pares = {_par(a, b) for i, a in enumerate(ids) for b in ids[i + 1:]}
        if pares <= ignorados:
            continue
        grupos.append(sorted(ids))
    return grupos


def ids_em_duplicadas():
    """Todas as crianças que estão em algum grupo de possíveis duplicadas."""
    return {i for g in grupos_de_duplicadas() for i in g}


def _detalhes(ids):
    criancas = {
        c.pk: c for c in Crianca.objects.filter(pk__in=ids).annotate(
            n_presencas=Count("presencas", distinct=True),
            n_registros=Count("ocorrencias", distinct=True),
        )
    }
    salas = defaultdict(list)
    for m in (Matricula.objects.filter(crianca_id__in=ids, data_fim__isnull=True)
              .select_related("turma__sala", "turma__letra")
              .order_by("turma__letra__dia_semana", "turma__horario")):
        salas[m.crianca_id].append(f"{NOMES_DIAS.get(m.turma.letra.dia_semana, '?')} · {m.turma.codigo} · {m.turma.sala.nome}")
    return [
        {
            "id": c.pk, "nome": c.nome, "codigo_v": c.codigo_v,
            "data_nascimento": c.data_nascimento.isoformat() if c.data_nascimento else None,
            "responsavel": c.responsavel, "telefone": c.telefone, "criado_em": c.criado_em.isoformat(),
            "distrito": c.distrito, "codigo_rm": c.codigo_rm,
            "salas": salas[c.pk], "presencas": c.n_presencas, "registros": c.n_registros,
        }
        for c in (criancas[i] for i in ids)
    ]


def _sugerida(itens):
    """Qual manter: a da primeira importação (a mais antiga no cadastro). Ela fica com o nome, o
    Código V e os dados dela; as salas e o histórico da outra passam para ela ao juntar."""
    return min(itens, key=lambda c: (c["criado_em"], int(c["id"])))["id"]


def listar_duplicadas():
    grupos = []
    for ids in grupos_de_duplicadas():
        itens = _detalhes(sorted(ids))
        nascimentos = {c["data_nascimento"] for c in itens if c["data_nascimento"]}
        responsaveis = {nome_normalizado(c["responsavel"]) for c in itens if c["responsavel"]}
        sugerida = _sugerida(itens)
        grupos.append({
            "nome": next(c["nome"] for c in itens if c["id"] == sugerida),
            # Mesmo nome e mesmo nascimento (ou responsável) é quase certeza; nascimento diferente pede cuidado.
            "confianca": "alta" if len(nascimentos) <= 1 and len(responsaveis) <= 1 else "conferir",
            # Nome escrito diferente (Sousa/Souza): achado pela data de nascimento igual.
            "nome_diferente": len({nome_para_comparar(c["nome"]) for c in itens}) > 1,
            "sugerida": sugerida,
            "criancas": itens,
        })
    grupos.sort(key=lambda g: (g["confianca"] != "alta", g["nome"]))
    return grupos


def planilha_duplicadas():
    """As possíveis duplicadas em .xlsx: uma linha por cadastro, agrupadas, com a sugestão de qual fica."""
    cabecalhos = ["Grupo", "Confiança", "Sugestão", "Código V", "Nome", "Nascimento", "Responsável", "Telefone",
                  "Distrito", "Código RM", "Salas", "Presenças", "Registros", "Cadastrada em"]
    linhas = []
    for numero, g in enumerate(listar_duplicadas(), start=1):
        fica = next(c["codigo_v"] for c in g["criancas"] if c["id"] == g["sugerida"])
        for c in g["criancas"]:
            linhas.append([
                numero, "Quase certa" if g["confianca"] == "alta" else "Conferir",
                "Fica" if c["id"] == g["sugerida"] else f"Juntar em {fica}",
                c["codigo_v"], c["nome"],
                date.fromisoformat(c["data_nascimento"]).strftime("%d/%m/%Y") if c["data_nascimento"] else "",
                c["responsavel"] or "", c["telefone"] or "", c["distrito"] or "", c["codigo_rm"] or "",
                " | ".join(c["salas"]), c["presencas"], c["registros"], date.fromisoformat(c["criado_em"][:10]).strftime("%d/%m/%Y"),
            ])
    return gerar_xlsx("Possíveis duplicadas", cabecalhos, linhas)


def marcar_como_diferentes(id_a, id_b):
    a, b = _par(id_a, id_b)
    ParNaoDuplicado.objects.get_or_create(crianca_a_id=a, crianca_b_id=b)


@transaction.atomic
def juntar(manter_id, duplicada_id):
    if manter_id == duplicada_id:
        raise ErroJuncao("Escolha duas crianças diferentes.")
    criancas = {c.pk: c for c in Crianca.objects.select_for_update().filter(pk__in=[manter_id, duplicada_id])}
    if len(criancas) != 2:
        raise ErroJuncao("Criança não encontrada.")
    manter, dup = criancas[manter_id], criancas[duplicada_id]
    hoje = timezone.localdate()
    resumo = {"matriculas": 0, "matriculas_encerradas": 0, "presencas": 0, "presencas_repetidas": 0,
              "realocacoes": 0, "registros": 0, "campos_completados": []}

    # Juntar é uma limpeza do cadastro: como na importação das planilhas, as regras de vaga
    # e de dia/tempo não barram (a criança já estava nessas turmas, só que em dobro).
    with connection.cursor() as cursor:
        cursor.execute("SELECT set_config('app.importando_matriculas', 'on', true)")

    ativas_de_quem_fica = set(Matricula.objects.filter(crianca=manter, data_fim__isnull=True)
                              .values_list("turma_id", flat=True))
    for m in Matricula.objects.filter(crianca=dup):
        if m.data_fim is None and m.turma_id in ativas_de_quem_fica:
            m.data_fim = max(hoje, m.data_inicio)  # a mesma turma já está na que fica
            resumo["matriculas_encerradas"] += 1
        m.crianca = manter
        m.save(update_fields=["crianca", "data_fim"])
        resumo["matriculas"] += 1

    marcadas = set(Presenca.objects.filter(crianca=manter).values_list("turma_id", "data"))
    for p in Presenca.objects.filter(crianca=dup):
        if (p.turma_id, p.data) in marcadas:
            p.delete()  # a que fica já tem a presença desse dia (vale a dela)
            resumo["presencas_repetidas"] += 1
        else:
            p.crianca = manter
            p.save(update_fields=["crianca"])
            resumo["presencas"] += 1

    realocadas = set(Realocacao.objects.filter(crianca=manter).values_list("turma_origem_id", "data"))
    for r in Realocacao.objects.filter(crianca=dup):
        if (r.turma_origem_id, r.data) in realocadas:
            r.delete()
        else:
            r.crianca = manter
            r.save(update_fields=["crianca"])
            resumo["realocacoes"] += 1

    resumo["registros"] = Ocorrencia.objects.filter(crianca=dup).update(crianca=manter)

    for campo in CAMPOS_COMPLETAVEIS:
        if not getattr(manter, campo) and getattr(dup, campo):
            setattr(manter, campo, getattr(dup, campo))
            resumo["campos_completados"].append(campo)
    if resumo["campos_completados"]:
        manter.save(update_fields=resumo["campos_completados"])

    dup.ativo = False
    dup.save(update_fields=["ativo"])
    ParNaoDuplicado.objects.filter(Q(crianca_a=dup) | Q(crianca_b=dup)).delete()
    return {"manter": manter.pk, "duplicada": dup.pk, "codigo_v_desligado": dup.codigo_v, **resumo}
