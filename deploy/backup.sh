#!/usr/bin/env sh
# Sauvegarde compressée de la base, conservée 14 jours. À lancer depuis la racine du dépôt
# (ex. cron quotidien : 0 4 * * * cd /opt/duel-arena && sh deploy/backup.sh).
set -eu
mkdir -p backups
FILE="backups/duel-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres pg_dump -U duel duel | gzip > "$FILE"
find backups -name 'duel-*.sql.gz' -mtime +14 -delete
echo "✔ Sauvegarde : $FILE"
