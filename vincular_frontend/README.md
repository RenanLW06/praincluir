# Vincular — Front-end

React + TypeScript + Tailwind CSS (Vite), no visual da plataforma (cabeçalho vermelho-tijolo, menu lateral e cartões).
Telas prontas: **login**, **Visão geral** (administrador), **Presença** (monitor e administrador),
**Crianças** (administrador edita; monitor consulta) e **Importação** de planilha (administrador).
As demais telas do menu aparecem como **Em breve**.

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
| Presença | Administrador e monitor | Chamada por data e turma |
| Crianças | Administrador (edita) e monitor (só consulta as crianças das suas turmas, sem telefone) | Lista, busca, filtros, cadastro, edição com foto, desligar/reativar e exportação |
| Importação | Administrador | Planilha `.xlsx` ou `.csv`: conferir (prévia) e confirmar |
| Salas e turmas, Monitores, Histórico e auditoria | — | Ainda não construídas ("Em breve") |

O monitor entra direto em Presença. A página atual fica no endereço (`#/presenca`), então o F5 e o botão "voltar" funcionam.
As cores ficam em `src/index.css` (bloco `@theme`): `marca-*` (vermelho), `fundo`, `borda` e `laranja`.

## Tela de crianças

- Busca (nome, Código V, Código RM, responsável), filtro **Ativas / Desligadas / Todas** e **Só sem turma**; 50 por página.
- O administrador clica numa criança para **editar**: nome, nascimento, responsável, telefone, Código RM, distrito e foto.
  O **Código V** aparece bloqueado (é permanente). Só o que mudou é enviado.
- No cadastro, o **Código V** pode ficar em branco: o sistema gera o próximo (V0001, V0002...) e o aviso mostra qual foi.
- **Desligar / reativar**: a criança desligada sai das chamadas, mas nada é apagado.
- **+ Nova criança** cadastra; **Exportar planilha** baixa o cadastro.

## Importação de planilha

1. Escolha o `.xlsx` ou `.csv` (há um link para a planilha-modelo) e clique em **Conferir planilha**: nada é gravado.
2. A tela mostra quantas crianças são novas, atualizadas, iguais e quantas linhas têm erro;
   nas atualizadas aparece cada mudança (valor antigo → novo).
3. Com erros, a importação fica bloqueada: corrija a planilha e confira de novo.
4. Sem erros, **Confirmar importação** grava tudo de uma vez.

Linhas sem Código V viram cadastros novos com código gerado; a prévia avisa quando parece ser uma criança
que já existe (mesmo nome e nascimento), e ao final a tela lista os códigos gerados.

A importação não reativa crianças desligadas (a tela avisa); use a tela de crianças.

## Como a tela de chamada funciona

- Escolha a **data**: a tela mostra só as turmas que têm aula nesse dia (A = segunda ... E = sexta).
  O monitor vê as turmas das suas salas; o administrador vê todas.
- Marque **Presente**, **Ausente** ou **Justificada** (com motivo obrigatório) para cada criança.
- **Salvar chamada** grava de uma vez. Quem ficou sem marcação não é enviado.
- Crianças realocadas para a turma naquele dia aparecem com a etiqueta **Realocada**.
- Trocar de data ou de turma com marcações não salvas pede confirmação.
- Se a sessão expirar, a tela volta ao login. A sessão fica no `sessionStorage` (some ao fechar a aba).

## Conferências

```powershell
npm test            # testes das regras das telas (datas, chamada, menu, painel, formulário da criança, erros)
npm run typecheck   # confere os tipos do TypeScript
npm run build       # gera a versão de produção em dist/
```

Para produção, defina `VITE_API_URL` (ex.: `https://api.exemplo.com/api`) antes do `npm run build`
e inclua o endereço do front em `DJANGO_CORS_ORIGINS` no backend.

## Estrutura

| Arquivo | Para que serve |
|---|---|
| `src/api.ts` | Chamadas à API, token e tratamento de erros |
| `src/AuthContext.tsx`, `src/Login.tsx` | Entrada e saída do sistema |
| `src/Layout.tsx`, `src/Icones.tsx` | Cabeçalho, menu lateral (barra horizontal no celular) e ícones |
| `src/Dashboard.tsx`, `src/atividade.ts` | Visão geral e a frase de cada item da atividade recente |
| `src/menu.ts`, `src/usePagina.ts` | Itens do menu por perfil e página atual no endereço |
| `src/TelaChamada.tsx` | Tela de chamada |
| `src/TelaCriancas.tsx`, `src/FormCrianca.tsx` | Lista, cadastro e edição de crianças |
| `src/criancaForm.ts` | Validação do formulário, o que mudou e erros por campo |
| `src/TelaImportacao.tsx` | Importação de planilha (conferir e confirmar) |
| `src/calendario.ts` | Dias da semana, horários D1/D2 e turmas de cada dia |
| `src/chamadaEstado.ts` | Marcações em rascunho, validação e envio |
| `src/erros.ts` | Converte erros do backend em frases |
