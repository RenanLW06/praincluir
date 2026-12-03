#!/bin/sh
# Backup diário do banco (pg_dump) e das fotos, guardando os últimos $BACKUP_DIAS dias.
# Roda dentro do serviço "backup" do docker-compose.prod.yml.
#   - um backup ao subir e depois um por dia, na hora $BACKUP_HORA;
#   - "sh backup.sh agora" faz um backup na hora e sai.
set -eu
DESTINO=/backups
DIAS="${BACKUP_DIAS:-30}"
HORA="${BACKUP_HORA:-02}"

fazer_backup() {
	carimbo=$(date +%Y-%m-%d_%H%M)
	echo "[backup] iniciando $carimbo"
	pg_dump -Fc -f "$DESTINO/banco_$carimbo.dump.parcial"
	mv "$DESTINO/banco_$carimbo.dump.parcial" "$DESTINO/banco_$carimbo.dump"
	if [ -d /media ]; then
		tar -czf "$DESTINO/fotos_$carimbo.tar.gz.parcial" -C /media .
		mv "$DESTINO/fotos_$carimbo.tar.gz.parcial" "$DESTINO/fotos_$carimbo.tar.gz"
	fi
	# Apaga só os backups deste script mais velhos que $DIAS dias.
	find "$DESTINO" -maxdepth 1 -type f \( -name 'banco_*.dump' -o -name 'fotos_*.tar.gz' \) -mtime +"$DIAS" -exec rm -f {} +
	echo "[backup] ok: $(ls "$DESTINO" | wc -l) arquivos em $DESTINO"
}

if [ "${1:-}" = "agora" ]; then
	fazer_backup
	exit 0
fi

fazer_backup || echo "[backup] FALHOU"
while true; do
	agora=$(date +%s)
	alvo=$(date -d "$(date +%Y-%m-%d) $HORA:00" +%s)
	if [ "$alvo" -le "$agora" ]; then alvo=$((alvo + 86400)); fi
	sleep $((alvo - agora))
	fazer_backup || echo "[backup] FALHOU"
done
