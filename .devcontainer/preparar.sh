#!/usr/bin/env bash
# Roda uma vez, quando o Codespace é criado: instala tudo e prepara o banco.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Instalando o backend..."
pip install --no-cache-dir -r vincular_backend/requirements.txt

echo "==> Instalando o frontend..."
(cd vincular_frontend && npm ci --no-audit --no-fund)

echo "==> Esperando o banco..."
cd vincular_backend
for _ in $(seq 1 30); do
  python -c "import psycopg; psycopg.connect(host='db', dbname='vincular', user='vincular', password='vincular').close()" 2>/dev/null && break
  sleep 2
done

echo "==> Criando as tabelas..."
python manage.py migrate --noinput
python manage.py carregar_dias_turma

echo "==> Criando o acesso de administrador (se ainda não houver)..."
python manage.py shell -c "
from core.models import Usuario
if not Usuario.objects.exists():
    Usuario.objects.create_superuser('admin', 'vincular2026', nome='Administrador')
    print('Acesso criado: admin / vincular2026')
"
