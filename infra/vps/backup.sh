#!/usr/bin/env bash
# Cópia do banco (plataforma + Keycloak) em infra/vps/backups, guardando os últimos 14 dias.
# Agendar todo dia às 3h:  echo "0 3 * * * root bash $(pwd)/infra/vps/backup.sh" | sudo tee /etc/cron.d/meucondominio-backup
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups && chmod 700 backups
f="backups/s3c-$(date +%Y%m%d-%H%M).sql.gz"
docker compose --env-file .env -f docker-compose.yml exec -T postgres pg_dumpall -U postgres | gzip > "$f"
chmod 600 "$f"
find backups -name 's3c-*.sql.gz' -mtime +14 -delete
echo "backup salvo em infra/vps/$f"
