#!/usr/bin/env bash
# Roda toda vez que o Codespace liga: sobe a API (porta 8000) e o site (porta 5173).
cd "$(dirname "$0")/.."
mkdir -p /tmp/vincular

(cd vincular_backend && python manage.py migrate --noinput >/tmp/vincular/migrate.log 2>&1 || true)
nohup bash -c "cd vincular_backend && exec python manage.py runserver 0.0.0.0:8000" >/tmp/vincular/api.log 2>&1 &
nohup bash -c "cd vincular_frontend && exec npm run dev -- --host 0.0.0.0" >/tmp/vincular/site.log 2>&1 &

echo "Sistema subindo. Abra a aba PORTAS e clique no globo da porta 5173 (Vincular)."
echo "Login: admin / vincular2026   |   Logs: /tmp/vincular/"
