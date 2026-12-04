"""Importação das planilhas dos dias: crianças nas salas e turmas certas.

Regras combinadas com a coordenação:
- cada aba é uma sala e cada bloco é um horário: D1 (13:30–15h) é o 1º e D2 (15:30–17h) o 2º (na tela, A1, A2...).
  Cada linha vira uma matrícula na turma sala + dia + D1/D2;
- as planilhas são gravadas como estão: sem limite de vagas e sem as regras de mesmo dia /
  uma atividade por tempo (os casos fora da regra aparecem como avisos);
- abas "Sem grupo" e abas sem crianças são ignoradas;
- a criança é achada pelo Código V; sem ele, pelo nome. Quem não está no cadastro é cadastrado;
- se o Código V é de outra criança (nome diferente), vale o nome: a do nome, ou uma nova quando a data de
  nascimento também é outra. Matrículas que importações antigas fizeram na dona do código são desfeitas.
"""
from collections import OrderedDict, defaultdict

from django.db import connection

from .models import Crianca, DiaTurma, Matricula, Presenca, Sala, Turma, codigo_turma
from .planilhas import TAMANHOS
from .planilhas_matriculas import NOME_DO_DIA, _sem_acento, agrupar_salas

CAPACIDADE_PADRAO = 6
DIA_DA_SEMANA = {"A": 1, "B": 2, "C": 3, "D": 4, "E": 5}


def _chave_nome(nome):
    return " ".join(_sem_acento(nome or "").lower().split())


def _nomes_parecidos(a, b):
    pa, pb = set(_chave_nome(a).split()), set(_chave_nome(b).split())
    if not pa or not pb:
        return True
    return len(pa & pb) >= max(1, min(len(pa), len(pb)) // 2)


def _pelo_nome(por_nome, linha, sem):
    """Crianças do cadastro com o nome da linha (desempata pela data de nascimento)."""
    candidatos = [c for c in por_nome.get(_chave_nome(linha["nome"]), []) if c.pk != sem.pk]
    if len(candidatos) > 1 and linha["data_nascimento"]:
        candidatos = [c for c in candidatos if c.data_nascimento == linha["data_nascimento"]] or candidatos
    return candidatos


def _cortar(campo, valor):
    limite = TAMANHOS.get(campo)
    return valor[:limite].rstrip() if valor and limite else valor


class _Crianca:
    """Criança da importação: uma que já existe no cadastro ou uma nova."""

    def __init__(self, existente=None, dados=None):
        self.existente = existente
        self.dados = dados or {}
        self.blocos = OrderedDict()  # (letra, horario) -> [grupo de sala, ...]
        self.onde = None

    @property
    def nome(self):
        return self.existente.nome if self.existente else self.dados["nome"]

    @property
    def codigo_v(self):
        return self.existente.codigo_v if self.existente else self.dados.get("codigo_v")


def planejar(planilhas, ano):
    """Monta o plano a partir das planilhas lidas (sem gravar nada)."""
    avisos, ignoradas = [], []
    linhas = []
    for planilha in planilhas:
        for aba in planilha["abas"]:
            for linha in aba["linhas"]:
                onde = f"{NOME_DO_DIA[aba['letra']]} · {aba['aba']} · linha {linha['linha']}"
                linhas.append({**linha, "letra": aba["letra"], "aba": aba["aba"], "onde": onde})

    # Salas: junta as variações de nome das abas e casa com as já cadastradas.
    usos = defaultdict(int)
    for planilha in planilhas:
        for aba in planilha["abas"]:
            usos[aba["aba"]] += 1
    mapa_salas, grupos = agrupar_salas(dict(usos), dict(Sala.objects.values_list("id", "nome")))

    # Crianças do cadastro, por Código V e por nome.
    por_codigo, por_nome = {}, defaultdict(list)
    for c in Crianca.objects.only("id", "nome", "codigo_v", "data_nascimento", "ativo"):
        por_codigo[c.codigo_v.upper()] = c
        por_nome[_chave_nome(c.nome)].append(c)

    criancas = OrderedDict()  # chave -> _Crianca
    novas_por_nome = {}
    trocas = []  # (criança do Código V errado, linha) para desfazer matrículas de importações antigas
    # Primeiro as linhas com Código V, para que uma linha sem código possa achar a mesma
    # criança numa linha com código de outra aba.
    for linha in sorted(linhas, key=lambda l: l["codigo_v"] is None):
        codigo = linha["codigo_v"]
        nome = linha["nome"] or ""
        chave = None
        existente = por_codigo.get(codigo) if codigo else None
        if existente is not None and nome and not _nomes_parecidos(nome, existente.nome):
            # O Código V da linha é de outra criança: vale o nome (o código foi copiado errado).
            candidatos = _pelo_nome(por_nome, linha, sem=existente)
            if len(candidatos) > 1:
                ignoradas.append({"onde": linha["onde"], "motivo": (
                    f"o Código V {codigo} é de {existente.nome} e há {len(candidatos)} crianças chamadas "
                    f"{nome} no cadastro; corrija o Código V")})
                continue
            certa = candidatos[0] if candidatos else None
            if certa is None and linha["data_nascimento"] not in (None, existente.data_nascimento):
                certa = "nova"
            if certa is not None:
                trocas.append((existente, linha))
                if certa == "nova":
                    mensagem = (f"O Código V {codigo} é de {existente.nome} (outra data de nascimento) e "
                                f"{nome} não está no cadastro: cadastrei {nome} como criança nova.")
                    existente, codigo = None, None
                else:
                    mensagem = (f"O Código V {codigo} é de {existente.nome}, mas a linha é de {certa.nome}: "
                                f"matriculei {certa.nome} ({certa.codigo_v}).")
                    existente = certa
                avisos.append({"onde": linha["onde"], "crianca": nome, "mensagem": mensagem})
            else:
                avisos.append({"onde": linha["onde"], "crianca": existente.nome, "mensagem": (
                    f"Na planilha o nome é {nome}, mas o Código V {codigo} é de {existente.nome} "
                    "no cadastro. Como a data de nascimento não mostra que é outra criança, "
                    "matriculei a criança do cadastro.")})
        if existente is not None:
            chave = ("id", existente.pk)
            if chave not in criancas:
                criancas[chave] = _Crianca(existente=existente)
        elif codigo:
            chave = ("codigo", codigo)
            if chave not in criancas:
                if not nome:
                    ignoradas.append({"onde": linha["onde"],
                                      "motivo": f"Código V {codigo} não está no cadastro e a linha não tem nome"})
                    continue
                criancas[chave] = _Crianca(dados={**_dados_da_linha(linha), "codigo_v": codigo})
                criancas[chave].onde = linha["onde"]
                novas_por_nome.setdefault(_chave_nome(nome), chave)
            elif nome and not _nomes_parecidos(nome, criancas[chave].nome):
                avisos.append({"onde": linha["onde"], "crianca": criancas[chave].nome, "mensagem": (
                    f"O Código V {codigo} aparece com outro nome ({nome}). "
                    f"Usei o primeiro: {criancas[chave].nome}.")})
        else:
            chave_nome = _chave_nome(nome)
            candidatos = por_nome.get(chave_nome, [])
            if len(candidatos) > 1 and linha["data_nascimento"]:
                candidatos = [c for c in candidatos if c.data_nascimento == linha["data_nascimento"]] or candidatos
            if len(candidatos) > 1:
                ignoradas.append({"onde": linha["onde"], "motivo": (
                    f"há {len(candidatos)} crianças chamadas {nome} no cadastro; preencha o Código V")})
                continue
            if candidatos:
                chave = ("id", candidatos[0].pk)
                if chave not in criancas:
                    criancas[chave] = _Crianca(existente=candidatos[0])
            elif chave_nome in novas_por_nome:
                chave = novas_por_nome[chave_nome]
            else:
                chave = ("nome", chave_nome)
                criancas[chave] = _Crianca(dados=_dados_da_linha(linha))
                criancas[chave].onde = linha["onde"]
                novas_por_nome[chave_nome] = chave

        crianca = criancas[chave]
        crianca.onde = crianca.onde or linha["onde"]
        if crianca.existente is not None and not crianca.existente.ativo:
            ignoradas.append({"onde": linha["onde"], "motivo": f"{crianca.nome} está desligada no cadastro"})
            continue
        grupo = mapa_salas[linha["aba"]]
        bloco = crianca.blocos.setdefault((linha["letra"], linha["horario"]), [])
        if all(g is not grupo for g in bloco):
            bloco.append(grupo)

    # Turmas e matrículas.
    turmas = {
        (t.sala_id, t.letra_id, t.horario): t
        for t in Turma.objects.filter(ano=ano)
    }
    ids_existentes = {c.existente.pk for c in criancas.values() if c.existente is not None}
    ativas = defaultdict(set)  # crianca_id -> {turma_id}
    ocupadas = defaultdict(int)  # turma_id -> matrículas ativas
    for crianca_id, turma_id in Matricula.objects.filter(data_fim__isnull=True).values_list("crianca_id", "turma_id"):
        ocupadas[turma_id] += 1
        if crianca_id in ids_existentes:
            ativas[crianca_id].add(turma_id)

    desfazer = _matriculas_do_codigo_errado(trocas, criancas, mapa_salas, turmas, avisos)

    plano = []  # (crianca, grupo, letra, horario)
    ja_existiam = 0
    for crianca in criancas.values():
        if not crianca.blocos:
            continue
        dias = sorted({letra for letra, _ in crianca.blocos})
        if len(dias) > 1:
            avisos.append({"onde": crianca.onde or "", "crianca": crianca.nome, "mensagem": (
                "Está em mais de um dia da semana: " + ", ".join(NOME_DO_DIA[d] for d in dias) + ".")})
        for (letra, horario), salas in crianca.blocos.items():
            if len(salas) > 1:
                tempo = "1º" if horario == "D1" else "2º"
                avisos.append({"onde": crianca.onde or "", "crianca": crianca.nome, "mensagem": (
                    f"{len(salas)} salas no mesmo horário ({NOME_DO_DIA[letra]}, {codigo_turma(letra, horario)} = "
                    f"{tempo} horário): "
                    + ", ".join(g["nome"] for g in salas) + ".")})
            for grupo in salas:
                turma = turmas.get((grupo["sala_id"], letra, horario)) if grupo["sala_id"] else None
                if crianca.existente is not None and turma is not None and turma.pk in ativas[crianca.existente.pk]:
                    ja_existiam += 1
                    continue
                plano.append((crianca, grupo, letra, horario))

    return {
        "grupos": grupos, "criancas": criancas, "plano": plano, "turmas": turmas, "desfazer": desfazer,
        "ocupadas": ocupadas, "ja_existiam": ja_existiam, "avisos": avisos, "ignoradas": ignoradas,
    }


def _matriculas_do_codigo_errado(trocas, criancas, mapa_salas, turmas, avisos):
    """Matrículas que importações antigas fizeram na criança do Código V errado.

    Antes, a linha com código de outra criança matriculava a dona do código. Se essa criança
    não está naquela sala/horário em nenhuma outra linha e não tem presença lá, a matrícula
    é desfeita; com presença, só fica o aviso para a coordenação decidir.
    """
    desfazer = {}
    for errada, linha in trocas:
        grupo = mapa_salas[linha["aba"]]
        turma = turmas.get((grupo["sala_id"], linha["letra"], linha["horario"])) if grupo["sala_id"] else None
        if turma is None:
            continue
        dela = criancas.get(("id", errada.pk))
        if dela is not None and any(
                g is grupo for g in dela.blocos.get((linha["letra"], linha["horario"]), [])):
            continue  # está mesmo nessa turma, em outra linha
        matricula = Matricula.objects.filter(crianca=errada, turma=turma, data_fim__isnull=True).first()
        if matricula is None or matricula.pk in desfazer:
            continue
        if Presenca.objects.filter(crianca=errada, turma=turma).exists():
            avisos.append({"onde": linha["onde"], "crianca": errada.nome, "mensagem": (
                f"{errada.nome} foi matriculada em {turma} por causa do Código V errado, mas já tem "
                "presença registrada lá. Confira e, se for o caso, encerre a matrícula pela tela de salas.")})
            continue
        desfazer[matricula.pk] = {"crianca": errada.nome, "codigo_v": errada.codigo_v,
                                  "turma": str(turma), "onde": linha["onde"]}
    return desfazer


def _dados_da_linha(linha):
    return {
        "nome": _cortar("nome", linha["nome"]),
        "data_nascimento": linha["data_nascimento"],
        "responsavel": _cortar("responsavel", linha["responsavel"]),
        "telefone": _cortar("telefone", linha["telefone"]),
        "codigo_v": None,
    }


def resumir(plano_completo, planilhas):
    grupos = plano_completo["grupos"]
    plano = plano_completo["plano"]
    turmas = plano_completo["turmas"]
    por_sala = defaultdict(set)
    for crianca, grupo, *_ in plano:
        por_sala[id(grupo)].add(id(crianca))
    turmas_novas = {
        (id(g), l, h) for _, g, l, h in plano
        if g["sala_id"] is None or (g["sala_id"], l, h) not in turmas
    }
    novas = list({id(c): c for c, *_ in plano if c.existente is None}.values())
    return {
        "arquivos": [{
            "arquivo": p["arquivo"], "letra": p["letra"], "dia": NOME_DO_DIA[p["letra"]],
            "salas": len(p["abas"]), "linhas": sum(len(a["linhas"]) for a in p["abas"]),
            "abas_ignoradas": p["ignoradas"],
        } for p in planilhas],
        "salas": sorted(({
            "nome": g["nome"], "nova": g["sala_id"] is None,
            "variantes": sorted(g["variantes"]), "criancas": len(por_sala[id(g)]),
        } for g in grupos if por_sala[id(g)]), key=lambda s: s["nome"]),
        "matriculas_novas": len(plano),
        "matriculas_desfeitas": list(plano_completo["desfazer"].values()),
        "ja_existiam": plano_completo["ja_existiam"],
        "criancas": len({id(c) for c, *_ in plano}),
        "turmas_novas": len(turmas_novas),
        "salas_novas": sum(1 for g in grupos if g["sala_id"] is None and por_sala[id(g)]),
        "criancas_novas": [{"nome": c.nome, "codigo_v": c.codigo_v, "onde": c.onde} for c in novas],
        "avisos": plano_completo["avisos"],
        "ignoradas": plano_completo["ignoradas"],
    }


def gravar(plano_completo, ano, inicio):
    """Grava salas, crianças novas, turmas e matrículas (dentro da transação da requisição)."""
    with connection.cursor() as cursor:
        cursor.execute("SELECT set_config('app.importando_matriculas', 'on', true)")

    for letra, dia in DIA_DA_SEMANA.items():
        DiaTurma.objects.get_or_create(letra=letra, defaults={"dia_semana": dia})

    Matricula.objects.filter(pk__in=list(plano_completo["desfazer"])).delete()

    plano = plano_completo["plano"]
    for grupo in {id(g): g for _, g, *_ in plano}.values():
        if grupo["sala_id"] is None:
            grupo["sala_id"] = Sala.objects.create(nome=grupo["nome"]).pk

    novas = [c for c in {id(c): c for c, *_ in plano}.values() if c.existente is None]
    objetos = Crianca.objects.bulk_create(
        [Crianca(**{**c.dados, "codigo_v": c.dados.get("codigo_v") or ""}) for c in novas], batch_size=500)
    gerados = dict(Crianca.objects.filter(pk__in=[o.pk for o in objetos]).values_list("pk", "codigo_v"))
    for crianca, objeto in zip(novas, objetos, strict=True):
        objeto.codigo_v = gerados.get(objeto.pk, objeto.codigo_v)
        crianca.existente = objeto

    turmas = plano_completo["turmas"]
    ocupadas = plano_completo["ocupadas"]
    entrando = defaultdict(int)
    for _, g, letra, horario in plano:
        entrando[(g["sala_id"], letra, horario)] += 1
    for chave, quantidade in entrando.items():
        turma = turmas.get(chave)
        if turma is None:
            sala_id, letra, horario = chave
            turma = Turma.objects.create(
                sala_id=sala_id, letra_id=letra, horario=horario, ano=ano,
                capacidade=max(CAPACIDADE_PADRAO, quantidade))
            turmas[chave] = turma
        else:
            total = ocupadas[turma.pk] + quantidade
            if total > turma.capacidade:
                turma.capacidade = total
                turma.save(update_fields=["capacidade"])

    Matricula.objects.bulk_create([
        Matricula(crianca=c.existente, turma=turmas[(g["sala_id"], letra, horario)], data_inicio=inicio)
        for c, g, letra, horario in plano
    ], batch_size=500)
    with connection.cursor() as cursor:  # as regras voltam a valer no resto da transação
        cursor.execute("SELECT set_config('app.importando_matriculas', 'off', true)")
    return [{"nome": c.nome, "codigo_v": c.existente.codigo_v, "onde": c.onde} for c in novas]
