# Vincular — Backend

API em **Django + Django REST Framework** com **PostgreSQL**.

Escopo: cadastro de crianças, salas e turmas, matrícula com capacidade (6), realocação de um dia,
presença com justificativa, registros das crianças (ocorridos e evoluções), diário das salas, importação/exportação de planilha, histórico e auditoria.

## Como rodar

```bash
docker compose up -d db                 # PostgreSQL (ou use um que você já tenha)
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

export DJANGO_DEBUG=1                   # veja .env.example para as demais variáveis

python manage.py makemigrations core    # gera a migração inicial (primeira vez)
python manage.py migrate                # cria tabelas + gatilhos de regras e auditoria
python manage.py carregar_dias_turma    # A=1 (segunda) ... E=5 (sexta): CONFIRME a regra real
python manage.py createsuperuser        # o primeiro usuário já nasce administrador
python manage.py runserver
```

Testes automatizados (com o banco ligado): `python manage.py test`
Só os que não precisam de banco: `python -m unittest core.tests.test_planilhas core.tests.test_calendario`

## Autenticação

`POST /api/auth/login/` com `{"login": "...", "senha": "..."}` devolve um token.
Nas demais chamadas, envie o cabeçalho `Authorization: Token <token>`.

- Cada login abre uma **sessão** própria (tabela `sessao`; só o *hash* do token fica no banco). Sair (`POST /api/auth/logout/`)
  encerra só a sessão daquele aparelho.
- A sessão expira depois de `SESSAO_INATIVIDADE_HORAS` sem uso (padrão 8) e, de qualquer forma, depois de
  `SESSAO_DURACAO_MAXIMA_DIAS` (padrão 7). Trocar a senha ou desativar o usuário encerra todas as sessões dele.
- Limite de tentativas de login: 10 por minuto por IP e 20 por hora por login (`LOGIN_LIMITE_IP`, `LOGIN_LIMITE_CONTA`);
  depois disso a API responde 429. Atrás de proxy, defina `DJANGO_NUM_PROXIES` para o IP certo ser usado.
- `GET /api/saude/` (sem login) diz se a API e o banco estão no ar: usado pelo Docker e por monitoramento.

## Turmas e horários

A turma é sala + dia + horário + ano. No banco o horário fica como `D1`/`D2` (como nas planilhas dos dias), mas na tela
e nos textos a turma aparece pela **sigla**: letra do dia + número do horário. Ex.: segunda no 1º horário = **A1**,
quarta no 2º horário = **C2** (A = segunda ... E = sexta). Horários: **1º 13:30–15h** e **2º 15:30–17h**.
A turma traz `codigo` (A1...) e a faixa de idade de quem está matriculado hoje (`idade_min`, `idade_max`);
a matrícula traz `crianca_idade`.

## Perfis

| Perfil | Pode |
|---|---|
| **administrador** | tudo: cadastros, matrículas, realocações, planilhas, auditoria; vê telefone |
| **monitor** | ver as crianças e turmas das suas salas (**sem telefone**), escrever registros das crianças (ocorridos e evoluções) e o diário das suas salas (a presença é só do administrador) |

**Criança realocada para o monitor** (só naquele dia): ele vê o cadastro básico, as observações importantes
e as perguntas da matrícula (`so_hoje: true` na API), mas **não** o histórico dela: frequência e registros
ficam com o monitor da sala dela (ele vê só os registros que ele mesmo escrever). No dia seguinte ela some
da lista dele.

O monitor é ligado às turmas pela sala (`sala.profissional`).

## Endpoints principais

| Rota | Descrição |
|---|---|
| `/api/usuarios/` | acessos (admin). Nada é apagado: desative com `ativo=false`. Monitor recebe `salas: [ids]` (cada sala tem um só monitor, então escolher uma sala a tira de quem a tinha). Desativar ou virar administrador solta as salas. Trocar a senha encerra as sessões abertas. O admin não pode desativar nem rebaixar a si mesmo. Mostra `ultimo_acesso` |
| `/api/criancas/` | CRUD (admin escreve). Filtros: `?search=`, `?ativo=`, `?distrito=`, `?sem_turma=1` (sem matrícula em andamento), `?sala=<id>` (matriculadas hoje na sala) |
| `GET /api/criancas/{id}/foto/` | a foto, só com login (monitor: só das crianças dele). O campo `foto` da criança já traz esse endereço com `?v=` |
| `GET /api/criancas/duplicadas/excel/` | (admin) as possíveis duplicadas em `.xlsx`: uma linha por cadastro, agrupadas, com a sugestão de qual fica |
| `GET /api/criancas/duplicadas/` | (admin) grupos de crianças ativas com o mesmo nome (sem acento/caixa), com `confianca` (`alta`: mesmo nascimento/responsável; `conferir`) e o que cada uma tem |
| `POST /api/criancas/{id}/juntar/` | (admin) `{"duplicada": id}`: leva matrículas, presenças, realocações e registros da duplicada para esta, completa os dados vazios e desliga a duplicada (tudo na auditoria) |
| `POST /api/criancas/{id}/diferentes/` | (admin) `{"outra": id}`: são pessoas diferentes; o par some da lista de duplicadas |
| `/api/criancas/{id}/historico/` | histórico completo da criança (admin) |
| `/api/salas/`, `/api/dias-turma/`, `/api/turmas/` | estrutura; a turma mostra `ocupadas`. Sala: nome único e monitor ativo. Turma: depois de criada só muda a `capacidade` (nunca abaixo das matrículas ativas); com matrículas/presenças não pode ser excluída |
| `/api/matriculas/` | matrícula (criança precisa estar ativa); encerre com `PATCH {"data_fim": "..."}`; `?ativa=1` |
| `/api/realocacoes/` | realocação de um dia (somente administrador); `DELETE` desfaz |
| `/api/realocacoes/rapida/` | (admin) **GET** `?turma_origem=&data=`: quem está na chamada da turma e quem já saiu dela no dia. **POST** `{turma_origem, turma_destino, criancas?, data?}`: leva todas (ou só as escolhidas) para outra turma só nesse dia (padrão: hoje); quem já estava realocado para a origem segue junto |
| `/api/criancas/{id}/presencas/?data=AAAA-MM-DD&ano=AAAA` | **GET** presença pela criança: salas (matrículas ativas), aulas da data com a situação, histórico do ano e resumo (frequência) |
| `/api/criancas/{id}/presencas/` | **POST** (só administrador) `{"data": "...", "turma": 1, "situacao": "ausente_justificada", "justificativa": "..."}` marca uma aula da criança; sem `turma`, marca todas as aulas dela na data |
| `/api/criancas/?search=...&com_salas=1` | lista de crianças com o campo `salas` ("Quarta · C1 · Judô"), para distinguir nomes iguais |
| `/api/presencas/` | consulta de presenças (monitor: só das salas dele); criar, editar e excluir é só do administrador |
| `GET /api/relatorios/presencas/?de=&ate=&sala=&horario=D1&distrito=D4&agrupar=dia\|semana\|mes` | (só administrador) painel de presenças: totais e taxa, comparação com o período anterior de mesmo tamanho, série no tempo, por sala, por horário, por distrito (`distrito=sem` = sem distrito no cadastro), por dia da semana, mapa sala × dia e crianças que mais faltaram. Sem datas: últimos 30 dias; no máximo 2 anos |
| `GET /api/relatorios/busca-ativa/?minimo=3&sala=&horario=&distrito=` | (admin) crianças com `minimo` (2 a 20) ou mais faltas seguidas sem justificativa nas aulas mais recentes (últimos 120 dias), com responsável e telefone |
| `GET /api/relatorios/presencas/excel/?<mesmos filtros do painel>&minimo=3` | (admin) o painel em `.xlsx`: resumo, série, por sala, por horário, por dia da semana, sala × dia, crianças que mais faltaram e busca ativa |
| `/api/ocorrencias/?crianca=&tipo=` | registros da criança: `tipo` = `evolucao` ou `ocorrido`, `data` (dia do fato, não pode ser futura), `texto`. Monitor e administrador escrevem; quem escreveu (ou o administrador) edita; só o administrador exclui |
| `/api/diarios/?sala=&data=` | diário das salas: uma página por sala e dia (`sala`, `data`, `texto`). O monitor lê e escreve só nas salas dele; o administrador, em todas; só o administrador exclui |
| `/api/auditoria/` | log somente leitura (admin). Filtros: `tabela`, `tabela__in=a,b`, `registro_id`, `usuario_id`, `acao`, `crianca=<id>` (tudo ligado à criança), `de`/`ate` (AAAA-MM-DD, horário local). Cada item traz `usuario_nome`, `crianca_id`, `crianca_nome` e `sala_nome` |
| `POST /api/importacao/criancas/` | planilha `.xlsx` ou `.csv` no campo `arquivo`. Sem `?confirmar=1` só mostra a prévia |
| `GET /api/importacao/criancas/modelo/` | baixa a planilha-modelo |
| `POST /api/importacao/matriculas/` | planilhas dos dias (`arquivos`, `ano`, `inicio`): prévia; com `?confirmar=1`, grava |
| `GET /api/exportacao/criancas/` | exporta o cadastro (admin) |
| `GET /api/exportacao/presencas/?inicio=&fim=` | exporta a frequência do período |

Situações de presença: `presente`, `atrasado`, `ausente`, `ausente_justificada` (justificativa obrigatória só nesta).
**Contam como presença** (frequência, "presenças hoje" e relatórios): presente, atrasado e falta justificada.

## Importação

Formatos: `.xlsx` ou `.csv` (separador `;` ou `,`; UTF-8 ou o padrão do Excel em português).
Só o **nome** é obrigatório. Colunas no formato da lista oficial: `NOME`, `RM`, `CÓDIGO VINCULAR`, `DATA NASC.`, `RESPONSÁVEL`, `TELEFONE` (também aceitos: `nome`, `data_nascimento`, `codigo_v`, `responsavel`, `telefone`, `codigo_rm`, `distrito`). Outras colunas (Nº, TURMA, IDADE, presença por mês) são ignoradas. No `.xlsx`, todas as abas são lidas e as abas chamadas `D1`, `D2`... preenchem o distrito (quando não há coluna `distrito`); com mais de uma aba, as linhas aparecem como `D2 · 19`. Se o título `NOME` faltar, a coluna sem título preenchida com texto é usada como nome.

A importação não bloqueia por dados incompletos: o que faltar fica em branco, data inválida ou no futuro fica em branco (com aviso) e texto longo demais é cortado (com aviso). Só ficam de fora (`ignoradas`, com o motivo) as linhas sem nome e as com Código V repetido na planilha; o resto é gravado. Linhas sem Código V com o mesmo nome e nascimento de alguém (ou o mesmo nome, quando falta a data) recebem um aviso de possível repetida.
O cabeçalho aceita acentos e variações ("Código V", "Nome do responsável"...). A chave é o **Código V**:
existente é atualizado, novo é criado. **Sem Código V**, a criança é cadastrada e o sistema gera o código;
a prévia avisa (`aviso` na linha) se já houver alguém com o mesmo nome e nascimento. Células vazias não apagam dados já cadastrados.
A resposta traz também `linhas`: para cada linha válida, a `acao` (`nova`, `atualizada`, `sem_alteracao`)
e, nas atualizadas, `alteracoes` com `{campo: {antes, depois}}` — é o que a tela mostra na prévia.

### Salas e turmas pelas planilhas dos dias

`POST /api/importacao/matriculas/` recebe uma ou mais planilhas `.xlsx` (uma por dia da semana, até 15 MB
cada), o `ano` das turmas e a data de `inicio` das matrículas (padrão: hoje). Formato lido:

- o dia vem do título das abas ("... (A)", "Segunda-feira"...) ou, sem isso, do nome do arquivo;
- cada aba é uma sala; nomes com variações ("ATELIÊ ALICE", "ATELIÊ - ALICE", "DANÇA SARA"/"SARAH")
  viram a mesma sala e casam com as salas já cadastradas;
- cada bloco começa numa linha "D1 13h30 as 15h30" / "D2 ..." (ou só "13h30 as 15h30"), seguida das
  crianças: `RM VINCULAR` (Código V), `NOME`, `DATA NASC`, `MAE`, `WHATSAPP`; o quadro "PRESENÇAS" e
  as colunas de frequência são ignorados;
- abas "Sem grupo", sem blocos D1/D2 (frequência, não rematriculados) ou sem crianças são ignoradas.

D1 é o 1º tempo (13:30–15:30) e D2 o 2º (15:30–17:30): cada sala + dia + D vira uma turma, e a criança
recebe uma matrícula por bloco em que aparece. A criança é achada pelo Código V ou, sem ele, pelo nome
(desempate pela data de nascimento); quem não está no cadastro é cadastrado com os dados da planilha.

As matrículas entram **como estão na planilha**: sem limite de vagas (a capacidade da turma passa a ser
o número de crianças, no mínimo 6) e sem as regras de mesmo dia e de uma atividade por D. Para isso o gatilho
`fn_validar_matricula` não valida enquanto `app.importando_matriculas = 'on'`, ligado só durante a
gravação. O que foge das regras volta em `avisos`; ficam de fora (`ignoradas`) só crianças desligadas e
nomes sem Código V que batem com mais de uma criança. Reimportar as mesmas planilhas não duplica nada.

## Onde ficam as regras

As regras críticas estão no **banco** (`core/sql/regras_banco.sql`, reaplicado a cada `migrate`),
então valem para qualquer caminho de acesso (API, importação, shell):

- capacidade da turma, D1/D2 único por criança e conflito de horário na matrícula;
- realocação só por administrador, de turma em que a criança está matriculada, pode passar de 6;
- criança só entra na presença se estiver na lista de chamada do dia;
- Código V gerado automaticamente quando o cadastro chega sem ele: `V0001`, `V0002`... (sequência `seq_codigo_v`,
  que continua depois do maior `V<número>` já cadastrado e pula números usados à mão);
- Código V imutável;
- auditoria automática (quem, quando, antes/depois) em todas as tabelas de dados, imutável.

A API informa o usuário ao banco em cada requisição (`app.usuario_id`) — por isso `ATOMIC_REQUESTS = True`
não deve ser desligado.

## Dias da semana e atividades por criança

- A letra da turma é o dia da semana: **A = segunda, B = terça, C = quarta, D = quinta, E = sexta**
  (tabela `dia_turma`, preenchida por `python manage.py carregar_dias_turma`).
- Presença e realocação só aceitam datas que caem no dia da turma
  (na realocação, o dia da turma de **destino**).
- D1 e D2 são os dois tempos do dia: **D1 = 1º tempo (13:30–15:30)**, **D2 = 2º tempo (15:30–17:30)**.
  Uma turma é sala + dia (letra) + D1/D2 + ano.
- Cada criança faz até **duas atividades em um dia**: uma em D1 e outra em D2. Duas salas no mesmo D é recusado.
  A matrícula normal recusa outro dia da semana; a criança só aparece em outro dia por realocação.

## Observações

- A migração `0003_turma_sem_tempo` tira o antigo campo `tempo` da turma: as turmas "1º tempo" e "2º tempo"
  de cada sala + dia + D viram uma só, levando matrículas, presenças e realocações (sem duplicar).

- A foto é enviada por `multipart/form-data` (campo `foto`; JPG, PNG ou WEBP de até 5 MB), salva com nome aleatório em
  `DJANGO_MEDIA_ROOT` e só sai pela API (com login), nunca como arquivo público.
- Para colocar no ar (Docker, HTTPS, backups), veja [`../deploy/README.md`](../deploy/README.md).
- A tabela `auditoria` bloqueia `UPDATE`, `DELETE` e `TRUNCATE`; por isso `manage.py flush` não funciona nela.
- Nada é apagado: criança desligada vira `ativo=false`; usuário, idem.
