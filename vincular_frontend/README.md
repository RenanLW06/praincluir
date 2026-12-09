# Vincular — Front-end

React + TypeScript + Tailwind CSS (Vite), no visual da plataforma (cabeçalho vermelho-tijolo, menu lateral e cartões).
Telas prontas: **login**, **Visão geral** (administrador), **Presença** (monitor e administrador),
**Crianças** (administrador edita; monitor consulta), **Salas e turmas**, **Monitores**, **Importação** de planilha
e **Histórico e auditoria** (administrador). Tem **tema claro e escuro** (botão de sol/lua no cabeçalho).

## Antes de começar

1. **Node.js LTS** (versão 22 ou mais nova): https://nodejs.org — confira com `node --version`.
2. **O backend precisa estar rodando** (banco no Docker + `python manage.py runserver` na porta 8000).

## Rodar

```powershell
cd C:\Users\usuario\iprede\vincular_frontend
npm install
npm run dev
```

Abra http://localhost:5173 no navegador. O Vite repassa `/api` para o Django em `localhost:8000`,
então não é preciso configurar CORS em desenvolvimento.

Se o PowerShell reclamar de "execução de scripts desabilitada" ao rodar o `npm`, use uma vez neste terminal:
`Set-ExecutionPolicy -Scope Process RemoteSigned`

## Telas e perfis

| Tela | Quem vê | O que mostra |
|---|---|---|
| Visão geral | Administrador | Total de crianças, salas ativas, turmas, presenças de hoje, acesso rápido e atividade recente (vem da auditoria) |
| Presença | Administrador | Presença pela criança, na entrada: busca pelo nome, salas, aulas do dia e frequência |
| Relatórios | Administrador | Painel de presenças por dia, semana ou mês; geral, por sala, por horário e **por distrito** (quebra e filtro), com gráficos, mapa de calor, crianças que mais faltaram e **busca ativa** (quem faltou 3, 4 ou 5+ aulas seguidas, com botões de ligar e WhatsApp). **Baixar Excel** leva tudo numa planilha; **Imprimir / PDF** sai sem menu e no tema claro |
| Registros das crianças | Administrador e monitor | Botão **Registros** na lista de crianças: ocorridos e evoluções em linha do tempo |
| Diário das salas | Administrador e monitor | Uma página por dia contando como foi a sala (também na tela de Salas, aba **Diário da sala**) |
| Crianças | Administrador (edita) e monitor (só consulta as crianças das suas turmas, sem telefone) | Lista, busca, filtros, cadastro, edição com foto, desligar/reativar e exportação |
| Salas e turmas | Administrador | Salas (com monitor), grade semanal de turmas por ano, capacidade e matrículas |
| Importação | Administrador | Cadastro de crianças (`.xlsx`/`.csv`) e salas e turmas (planilhas dos dias): conferir e confirmar |
| Monitores | Administrador | Acessos (monitores e administradores), senha, ativar/desativar e as salas de cada monitor |
| Histórico e auditoria | Administrador | Linha do tempo de tudo o que foi incluído, alterado ou excluído, com filtros e o "antes e depois" |

O monitor entra direto em Presença. A página atual fica no endereço (`#/presenca`), então o F5 e o botão "voltar" funcionam.
As cores ficam em `src/index.css` (bloco `@theme`): `marca-*` (vermelho), `fundo`, `borda`, `laranja-*` e `amarelo-*`.

## Tema escuro

- O botão de **sol/lua** no cabeçalho (também na tela de login) troca o tema. A escolha fica salva no navegador;
  sem escolha, o site segue o tema do Windows/celular.
- Funciona só com CSS: o `<html>` ganha a classe `escuro` e o bloco `html.escuro` de `src/index.css` troca o valor
  das cores (a escala `stone` é invertida e os tons claros de vermelho/laranja/amarelo viram fundos escuros).
  Por isso as telas não precisam de classes `dark:`. Uma tela nova usando as mesmas cores já fica certa nos dois temas.
- Um script pequeno no `index.html` aplica o tema antes de desenhar a página, para não piscar branco.

## Tela de crianças

- Busca (nome, Código V, Código RM, responsável), filtro **Ativas / Desligadas / Todas**, **Só sem turma** e **Distrito**; 50 por página.
- **Monitor**: a tela abre nas crianças da turma do horário de agora (1º horário até 15:15, depois o 2º), com
  uma aba para cada turma do dia e **Todas as minhas crianças** para ver o total.
- Clicar numa criança abre a **ficha**: dados, salas, frequência do ano, últimas presenças e registros, com
  **Imprimir**, **Registros** e (administrador) **Editar cadastro**: nome, nascimento, responsável, telefone, Código RM,
  distrito e foto (JPG, PNG ou WEBP, até 5 MB). O **Código V** aparece bloqueado (é permanente). Só o que mudou é enviado.
- **Pendências do cadastro** (administrador): possíveis **duplicadas** (mesmo nome) abrem uma janela que compara os
  cadastros lado a lado; escolha qual fica e clique em **Juntar** (tudo da outra passa para ela) ou **São pessoas
  diferentes**. **Exportar planilha** baixa todas as possíveis duplicadas. **Ativas sem sala** aplica o filtro dessas crianças.
- **Crachás com QR**: escolha a sala e imprima (8 por folha A4). O QR tem o Código V.
- No cadastro, o **Código V** pode ficar em branco: o sistema gera o próximo (V0001, V0002...) e o aviso mostra qual foi.
- **Desligar / reativar**: a criança desligada sai das chamadas, mas nada é apagado. **Desligar em lote** desliga várias
  de uma vez a partir de uma planilha com a coluna “Código V” (mostra a prévia antes de confirmar).
- **+ Nova criança** cadastra; **Exportar** baixa as crianças do filtro atual (ex.: só sem turma do D3), com uma aba
  com todas e uma por distrito, já com as salas de cada criança.

## Salas e turmas

- A turma aparece pela sigla: letra do dia + horário (segunda 1º horário = **A1**, quarta 2º = **C2**).
  Horários: 1º 13:30–15h e 2º 15:30–17h.
- Cada turma mostra a **faixa de idade** das crianças matriculadas (ex.: "A1 · 6–10 anos"). Ao matricular, cada criança da
  busca ganha um selo: **mesma faixa de idade**, **1 ano de diferença** ou **fora da faixa**.
- No topo, **busca** por sala ou monitor (sem precisar de acento), filtro (com vagas, com turma lotada, sem turmas,
  sem monitor) e **Inativas**. **+ Nova sala** cria uma sala.
- **Visão geral**: todas as salas numa tabela só, uma linha por sala e uma coluna por turma (A1, A2 ... E1, E2), com a
  ocupação de cada turma. O cabeçalho e o nome da sala ficam fixos ao rolar. Clicar num número abre a turma; no nome,
  abre a grade da sala; o **+** de uma célula vazia cria a turma (capacidade 6).
- **Por sala**: lista compacta das salas ao lado (rola sozinha; no celular vira uma lista suspensa), setas ‹ › para
  passar de uma sala para outra e a **grade da semana** da sala: segunda (turma A) a sexta (turma E) por
  1º horário (13:30–15h) e 2º horário (15:30–17h). **Editar sala** troca nome, monitor ou desativa.
- A visão escolhida fica lembrada no navegador.
- As cores mostram a ocupação: cinza (vazia), amarelo (com vagas), laranja (última vaga), vermelho (lotada).
- Clicar numa turma abre o painel: crianças matriculadas, **Matricular** (busca por nome ou Código V), **Encerrar**
  (a matrícula termina hoje; o histórico fica) ou **Desfazer** (matrícula feita hoje por engano), capacidade e,
  se estiver vazia, excluir a turma.
- As regras de matrícula (lotação, mesmo dia, uma atividade em cada horário) são do banco:
  quando algo não encaixa, a mensagem aparece no painel.
- **⇄ Realocar por um dia** (no topo da tela ou no painel da turma): o monitor faltou e as crianças já estão
  aqui? Escolha a turma de onde saem, quem vai (todas já vêm marcadas) e a turma de destino (as do mesmo
  horário e com mais vagas aparecem primeiro). Como são muitas salas, cada passo tem uma **busca**: na origem
  ela acha a sala, o monitor, a turma (ex.: C2) ou a **criança** (nome ou Código V); escolhendo a criança, a
  turma dela já é selecionada e só ela vem marcada. No destino, a busca acha a sala, o monitor ou a turma. Vale **só naquele dia**: no seguinte cada criança volta para a
  sala dela sem precisar fazer nada. Na mesma janela dá para **Desfazer** uma realocação.

## Cadastro da criança

- **Observações importantes** (quadro vermelho): saúde e cuidados que todos precisam ver rápido (TEA, TDAH,
  alergias, sensibilidade a som...). Há atalhos para os casos mais comuns. Aparecem com ⚠ na lista de
  crianças, na busca e na tela de presença e em destaque no topo da ficha, também para o monitor que recebe a
  criança realocada.
- **Sobre a criança**: as perguntas da matrícula (o que gosta, o que não gosta, alguma observação). Não são
  obrigatórias. Aparecem na ficha.
- O monitor não vê o histórico (frequência e registros) de uma criança que só foi realocada para a sala dele.

## Monitores

- Cartões no topo: monitores ativos, **monitores sem sala**, **salas sem monitor** e administradores (clique para filtrar).
- **Salas sem monitor**: aviso amarelo com cada sala ativa que ninguém atende e um seletor para direcioná-la a um monitor na hora.
- Cada pessoa aparece num cartão com perfil, salas que atende e último acesso. Clique para **editar**.
- **+ Novo acesso**: nome (o login é sugerido, ex.: `ana.souza`), perfil, senha (mínimo 8 caracteres) e as **salas que atende**.
  Uma sala tem um só monitor: marcar uma sala de outra pessoa a transfere (o sistema pede confirmação).
- **Inativo**: a pessoa não consegue mais entrar e as salas dela ficam sem monitor. Nada é apagado.
- **Nova senha**: deixe em branco para manter; ao trocar, a pessoa precisa entrar de novo.
- Você não consegue desativar nem tirar o perfil de administrador do seu próprio acesso.

## Histórico e auditoria

- Linha do tempo agrupada por dia (Hoje, Ontem, ...), com hora, o que aconteceu, sobre quem e quem fez.
  A cor indica a ação: verde (inclusão), laranja (alteração), vermelho (exclusão).
- Filtros: **período** (hoje, 7 dias, 30 dias, tudo ou datas escolhidas), **assunto** (cadastro de crianças,
  frequência, matrículas, salas e turmas, acessos, registros das crianças, diário das salas), **ação**, **quem fez** e **criança** (busca por nome ou Código V).
- Clique num registro para ver o **antes e depois** de cada campo, e os atalhos "Ver tudo de <criança>" e "Ver tudo de <pessoa>".
- O histórico é preenchido pelo banco e não pode ser alterado nem apagado. Senhas nunca aparecem.
- Na Visão geral, "Ver tudo →" na Atividade recente abre esta tela.

## Importação de planilha

1. Escolha o `.xlsx` ou `.csv` (há um link para a planilha-modelo) e clique em **Conferir planilha**: nada é gravado.
2. A tela mostra quantas crianças são novas, atualizadas, iguais e quantas linhas têm erro;
   nas atualizadas aparece cada mudança (valor antigo → novo).
3. Só o nome é obrigatório. Dados faltando ficam em branco; linhas sem nome ou com Código V repetido aparecem em **ignoradas** (com o motivo) e ficam de fora, sem bloquear o resto.
4. **Confirmar importação** grava tudo de uma vez.

Linhas sem Código V viram cadastros novos com código gerado; a prévia avisa quando parece ser uma criança
que já existe (mesmo nome e nascimento), e ao final a tela lista os códigos gerados.

A importação não reativa crianças desligadas (a tela avisa); use a tela de crianças.

## Importação de salas e turmas (planilhas dos dias)

Na Importação, escolha **Salas e turmas** e envie as planilhas oficiais de cada dia (pode ser as 5 de uma vez),
com o ano das turmas e a data a partir da qual as matrículas valem.

1. **Conferir** lê as planilhas (alguns segundos) e mostra: dias e abas lidas (e as ignoradas, por motivo),
   as salas (novas e quais nomes de aba foram juntados), as crianças que serão cadastradas e os avisos.
2. **Confirmar matrículas** cria as salas, as crianças, as turmas e as matrículas.

O bloco D1 é o 1º horário e o D2 o 2º: cada sala + dia + horário vira uma turma (A1, A2...). Não há limite de vagas nessa
importação, e o que foge das regras (mais de um dia, duas salas no mesmo D) entra como está e aparece nos avisos.

## Registros das crianças e diário das salas

- **Registros da criança** (botão **Registros** em cada linha da tela de Crianças; para o monitor, clicar na criança já abre):
  escolha **Evolução** (o que aprendeu, conquistou) ou **Ocorrido** (algo que aconteceu), a data e o texto. A linha do
  tempo mostra quem escreveu e pode ser filtrada. Quem escreveu (ou o administrador) edita; só o administrador exclui.
- **Diário das salas** (menu; para o administrador também em Salas › Por sala › **Diário da sala**): uma página por dia.
  Escolha o dia (não dá para escrever no futuro), escreva como foi e salve; voltar ao mesmo dia abre a página para editar.
  Ao lado ficam os dias já escritos. O monitor só vê as salas dele.
- Tudo entra no **Histórico e auditoria**.

## Como a tela de presença funciona

A presença é feita **só pelo administrador**, criança por criança, **na entrada**. O monitor não tem essa tela:
ele só vê as crianças das salas dele.

- Digite o **nome** ou o **Código V** na busca. Cada resultado mostra as salas da criança ("Quarta · C1 · Judô"),
  o que ajuda quando há nomes repetidos. Se só uma criança aparecer, Enter já escolhe.
- **Crachá**: um leitor de código USB/Bluetooth (que "digita" o código e aperta Enter) ou o Código V digitado + Enter
  abre a criança direto. Em Chrome/Edge (Android e computador), o botão **📷 Ler crachá** usa a câmera (precisa de https).
- **Sem internet**: a marcação fica guardada no aparelho (aviso amarelo com quantas faltam) e é enviada sozinha quando a
  conexão volta (ou em **Tentar enviar agora**). Não feche a aba antes do aviso sumir. Procurar crianças novas precisa de internet.
- Aparecem as **salas** da criança, as **aulas do dia** e a **frequência** do ano (porcentagem, presenças, faltas,
  justificadas e o histórico por mês).
- **Presente em todas as aulas de hoje** marca as duas aulas do dia (ex.: A1 e A2) de uma vez; o cursor volta para a busca, pronto para a próxima criança.
- Cada aula também pode ser marcada sozinha: **Presente**, **Atrasado** e **Faltou** gravam na hora; **Justificada** pede o motivo. Presente, atrasado e justificada contam como presença.
- A tela abre em hoje, se a criança tem aula; senão, na última aula (ou na próxima, se a matrícula ainda não tinha começado).
  As setas ‹ › pulam direto para a aula anterior ou a próxima; clicar numa linha do histórico abre aquele dia para corrigir.
- Se a sessão expirar, a tela volta ao login. A sessão fica no `sessionStorage` (some ao fechar a aba).

## Conferências

```powershell
npm test            # testes das regras das telas (datas, presença, fila offline, Código V, menu, painel, formulário, erros)
npm run lint        # ESLint
npm run typecheck   # confere os tipos do TypeScript
npm run build       # gera a versão de produção em dist/
```

Para colocar no ar com Docker (site e API no mesmo endereço, HTTPS automático), veja [`../deploy/README.md`](../deploy/README.md).
Em outro arranjo, defina `VITE_API_URL` (ex.: `https://api.exemplo.com/api`) antes do `npm run build`
e inclua o endereço do front em `DJANGO_CORS_ORIGINS` no backend. `VITE_DDD_PADRAO` (ex.: `85`) completa telefones
salvos sem DDD no WhatsApp da busca ativa.

## Estrutura

| Arquivo | Para que serve |
|---|---|
| `src/api.ts` | Chamadas à API, token e tratamento de erros |
| `src/AuthContext.tsx`, `src/Login.tsx` | Entrada e saída do sistema |
| `src/Layout.tsx`, `src/Icones.tsx` | Cabeçalho, menu lateral (barra horizontal no celular) e ícones |
| `src/Dashboard.tsx`, `src/atividade.ts` | Visão geral e a frase de cada item da atividade recente |
| `src/menu.ts`, `src/usePagina.ts` | Itens do menu por perfil e página atual no endereço |
| `src/TelaPresenca.tsx`, `src/PresencaPorCrianca.tsx` | Tela de presença (busca da criança, aulas do dia, frequência) |
| `src/TelaCriancas.tsx`, `src/FormCrianca.tsx`, `src/FichaCrianca.tsx` | Lista, ficha, cadastro e edição de crianças |
| `src/JuntarDuplicadas.tsx` | Crianças cadastradas em dobro: comparar e juntar |
| `src/Crachas.tsx`, `src/codigoV.ts` | Crachás com QR e leitura do Código V |
| `src/filaOffline.ts` | Presenças marcadas sem internet, guardadas e enviadas depois |
| `src/criancaForm.ts` | Validação do formulário, o que mudou e erros por campo |
| `src/TelaImportacao.tsx` | Importação de planilha (conferir e confirmar) |
| `src/TelaImportacaoMatriculas.tsx` | Importação das planilhas dos dias (salas, turmas e matrículas) |
| `src/ImportacaoComum.tsx` | Passos e cartões de número usados pelas duas importações |
| `src/TelaSalas.tsx`, `src/salas.ts` | Salas, grade semanal de turmas, ocupação e matrículas |
| `src/TelaMonitores.tsx`, `src/monitores.ts` | Acessos, salas de cada monitor e salas sem monitor |
| `src/ui.tsx` | Peças comuns: aviso e janela (modal) |
| `src/TelaHistorico.tsx`, `src/historico.ts` | Histórico: filtros, agrupamento por dia e "antes e depois" |
| `src/tema.ts` | Tema claro/escuro (escolha salva e preferência do sistema) |
| `src/calendario.ts` | Dias da semana, horários, sigla da turma (A1...) e turmas de cada dia |
| `src/presencaCrianca.ts` | Datas de aula da criança e histórico por mês |
| `src/TelaRelatorios.tsx`, `src/Graficos.tsx`, `src/relatorios.ts` | Painel de relatórios: filtros, indicadores e gráficos em SVG (cores em `index.css`, `--serie-*` e `--seq-*`, testadas para daltonismo e tema escuro) |
| `src/erros.ts` | Converte erros do backend em frases |
