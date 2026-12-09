#!/usr/bin/env bash
# Cópia do banco (plataforma + Keycloak), dos anexos das fichas e das fotos e vídeos em infra/vps/backups, guardando os últimos 14 dias.
# Agendar todo dia às 3h:  echo "0 3 * * * root bash $(pwd)/infra/vps/backup.sh" | sudo tee /etc/cron.d/meucondominio-backup
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups && chmod 700 backups
f="backups/s3c-$(date +%Y%m%d-%H%M).sql.gz"
docker compose --env-file .env -f docker-compose.yml exec -T postgres pg_dumpall -U postgres | gzip > "$f"
chmod 600 "$f"
# Anexos (plantas, croquis e fotos das fichas do imóvel).
u="backups/anexos-$(date +%Y%m%d-%H%M).tar.gz"
docker compose --env-file .env -f docker-compose.yml exec -T api tar -C /data -czf - uploads > "$u" || true
chmod 600 "$u"
find backups -name 'anexos-*.tar.gz' -mtime +14 -delete
# Fotos e vídeos do condomínio (volume "media" da API).
m="backups/midia-$(date +%Y%m%d-%H%M).tar.gz"
docker compose --env-file .env -f docker-compose.yml exec -T api tar -C /data -czf - media > "$m"
chmod 600 "$m"
find backups -name 'midia-*.tar.gz' -mtime +14 -delete
find backups -name 's3c-*.sql.gz' -mtime +14 -delete
find backups -name 'midia-*.tar.gz' -mtime +14 -delete
echo "backup salvo em infra/vps/$f"
