#!/usr/bin/env bash
# Instalação em um servidor Ubuntu novo (ex.: VM gratuita da Oracle Cloud), num comando só:
#
#   cd praincluir/deploy && sudo bash instalar.sh
#
# Instala o Docker (se faltar), libera as portas 80/443, cria o .env com senhas geradas,
# sobe tudo e cria o primeiro administrador. Pode rodar de novo sem estragar nada.
set -euo pipefail

cd "$(dirname "$0")"

if [ "$(id -u)" -ne 0 ]; then
  echo "Rode com sudo: sudo bash instalar.sh" >&2
  exit 1
fi

# 1. Docker
if ! command -v docker >/dev/null 2>&1; then
  echo "==> Instalando o Docker..."
  curl -fsSL https://get.docker.com | sh
fi

# 2. Portas 80 e 443. As imagens Ubuntu da Oracle vêm com o iptables fechando tudo menos o SSH.
#    (Na Oracle, também é preciso liberar 80 e 443 na "Security List" da rede, pelo site.)
if command -v iptables >/dev/null 2>&1; then
  for porta in 80 443; do
    if ! iptables -C INPUT -p tcp --dport "$porta" -j ACCEPT 2>/dev/null; then
      iptables -I INPUT 1 -p tcp --dport "$porta" -j ACCEPT
    fi
  done
  if command -v netfilter-persistent >/dev/null 2>&1; then
    netfilter-persistent save >/dev/null 2>&1 || true
  fi
fi

# 3. .env com senhas fortes (só na primeira vez)
if [ ! -f .env ]; then
  read -r -p "Endereço do site (ex.: minhaong.duckdns.org): " dominio
  if [ -z "$dominio" ]; then
    echo "O endereço é obrigatório." >&2
    exit 1
  fi
  read -r -p "DDD da cidade (ex.: 85; Enter para pular): " ddd
  segredo=$(head -c 48 /dev/urandom | base64 | tr -d '\n/+=')
  senha_banco=$(head -c 32 /dev/urandom | base64 | tr -d '\n/+=')
  {
    echo "DOMINIO=$dominio"
    echo "DJANGO_SECRET_KEY=$segredo"
    echo "DB_PASSWORD=$senha_banco"
    if [ -n "$ddd" ]; then echo "DDD_PADRAO=$ddd"; fi
  } > .env
  chmod 600 .env
  echo "==> .env criado (guarde uma cópia em lugar seguro)."
fi

# 4. Sobe tudo
echo "==> Montando e subindo o sistema (a primeira vez leva alguns minutos)..."
docker compose -f docker-compose.prod.yml up -d --build

echo "==> Esperando a API ficar pronta..."
for _ in $(seq 1 60); do
  if docker compose -f docker-compose.prod.yml exec -T api python -c \
    "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/saude/')" >/dev/null 2>&1; then
    break
  fi
  sleep 5
done

# 5. Primeiro administrador (só se ainda não houver nenhum)
tem_admin=$(docker compose -f docker-compose.prod.yml exec -T api python manage.py shell -c \
  "from core.models import Usuario; print(Usuario.objects.exists())" 2>/dev/null | tail -n 1)
if [ "$tem_admin" != "True" ]; then
  echo "==> Crie o primeiro acesso de administrador:"
  docker compose -f docker-compose.prod.yml exec api python manage.py createsuperuser
fi

dominio_atual=$(grep '^DOMINIO=' .env | cut -d= -f2-)
echo
echo "Pronto! Abra https://$dominio_atual"
echo "Se o HTTPS demorar, confira se o endereço aponta para o IP deste servidor e se as portas 80/443 estão liberadas."
