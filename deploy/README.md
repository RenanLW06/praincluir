# Colocar no ar (produção)

Tudo roda com Docker num servidor Linux (uma VPS simples de 2 GB de RAM basta):

| Serviço  | O que é |
|----------|---------|
| `db`     | PostgreSQL 16. Não fica exposto para fora do servidor. |
| `api`    | Django + gunicorn. Aplica as migrações e as regras do banco sozinho ao subir. |
| `web`    | Caddy: serve o site, repassa `/api` para a API e **pede e renova o HTTPS sozinho**. |
| `backup` | Backup diário do banco e das fotos, guardando os últimos 30 dias. |

## 0. Opção gratuita: Oracle Cloud + DuckDNS

1. **Servidor**: crie uma conta na Oracle Cloud (plano *Always Free*; pede cartão só para verificar) e uma instância
   **Ubuntu** no formato `VM.Standard.A1.Flex` (ARM, até 4 CPUs e 24 GB grátis; 1 CPU e 6 GB já sobram).
   Em *Networking → Security List*, adicione regras de entrada TCP para as portas **80** e **443** (origem `0.0.0.0/0`).
2. **Endereço**: em duckdns.org, entre com o Google/GitHub, crie um nome (ex.: `minhaong.duckdns.org`) e coloque o
   IP público da instância.
3. **Instalar**: entre no servidor por SSH e rode:

```bash
git clone https://github.com/RenanLW06/praincluir.git
cd praincluir/deploy
sudo bash instalar.sh
```

O script instala o Docker, libera as portas no firewall do Ubuntu, cria o `.env` com senhas geradas, sobe tudo e
pede o primeiro administrador. Depois é só abrir `https://minhaong.duckdns.org` e importar as planilhas pela tela
**Importação**. (Repositório privado: o `git clone` pede seu usuário do GitHub e um *token* no lugar da senha.)

## 1. Primeira instalação (qualquer servidor)

1. Aponte o domínio (ex.: `presenca.suaong.org.br`) para o IP do servidor e libere as portas 80 e 443.
2. Instale o Docker no servidor e copie (ou clone) este repositório.
3. Na pasta `deploy/`:

```bash
cp .env.exemplo .env
nano .env        # preencha DOMINIO, DJANGO_SECRET_KEY e DB_PASSWORD
docker compose -f docker-compose.prod.yml up -d --build
```

4. Crie o primeiro acesso de administrador:

```bash
docker compose -f docker-compose.prod.yml exec api python manage.py createsuperuser
```

5. Se as letras das turmas não forem A = segunda ... E = sexta, ajuste uma vez:

```bash
docker compose -f docker-compose.prod.yml exec api python manage.py carregar_dias_turma --mapa A=1,B=2,C=3,D=4,E=5
```

Pronto: abra `https://SEU_DOMINIO`.

## 2. Atualizar para uma versão nova

```bash
git pull
cd deploy
docker compose -f docker-compose.prod.yml up -d --build
```

As migrações rodam sozinhas. Antes de atualizar, vale fazer um backup na hora (veja abaixo).

## 3. Backups

- Rodam **todo dia às 02h** (mude com `BACKUP_HORA`) e também sempre que o serviço sobe.
- Ficam em `deploy/backups/` (ou na pasta de `PASTA_BACKUPS`): `banco_AAAA-MM-DD_HHMM.dump` e
  `fotos_AAAA-MM-DD_HHMM.tar.gz`. Os com mais de 30 dias são apagados (mude com `BACKUP_DIAS`).
- **Copie essa pasta para fora do servidor** de vez em quando (Google Drive, HD externo...).
  Backup que fica só no mesmo disco some junto com ele.

Backup na hora:

```bash
docker compose -f docker-compose.prod.yml exec backup sh /backup.sh agora
```

### Restaurar

> Isso substitui os dados atuais. Faça um backup antes, se o banco atual ainda servir para algo.

```bash
cd deploy
docker compose -f docker-compose.prod.yml stop api web
docker compose -f docker-compose.prod.yml exec backup sh -c \
  'pg_restore --clean --if-exists --no-owner -d "$PGDATABASE" /backups/banco_AAAA-MM-DD_HHMM.dump'
# Fotos (opcional):
docker compose -f docker-compose.prod.yml run --rm --entrypoint sh -v vincular_fotos:/destino backup \
  -c 'tar -xzf /backups/fotos_AAAA-MM-DD_HHMM.tar.gz -C /destino'
docker compose -f docker-compose.prod.yml start api web
```

## 4. Logs e saúde

```bash
docker compose -f docker-compose.prod.yml ps             # todos "healthy"/"Up"?
docker compose -f docker-compose.prod.yml logs -f api    # erros da API (com o traceback)
curl https://SEU_DOMINIO/api/saude/                       # {"status": "ok", "banco": true}
```

Os logs giram sozinhos (5 arquivos de 10 MB por serviço).

## 5. O que já vem protegido

- HTTPS obrigatório (HTTP redireciona) e HSTS.
- Login: no máximo 10 tentativas por minuto por endereço e 20 por hora para o mesmo acesso.
- Sessões por aparelho, que expiram depois de 8 h sem uso e, de qualquer forma, em 7 dias.
  O banco guarda só o hash da chave.
- Fotos das crianças só saem pela API, para quem está logado e pode ver a criança.
- Banco sem porta aberta para fora; a API roda sem ser root.
