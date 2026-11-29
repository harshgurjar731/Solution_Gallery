#!/usr/bin/env bash
# PostgreSQL backup for the VM deployment (scheduled nightly by deploy.sh). Keeps 14 days.
#   Manual run : bash deploy/azure/backup.sh
#   Restore    : docker compose -p solution-gallery -f deploy/azure/docker-compose.yml --env-file deploy/.env \
#                  exec -T db pg_restore -U sg -d solution_gallery --clean --if-exists < ~/solution-gallery-backups/<file>.dump
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DEST="${BACKUP_DIR:-$HOME/solution-gallery-backups}"
mkdir -p "$DEST"
docker compose -p solution-gallery --env-file "$ROOT/deploy/.env" -f "$ROOT/deploy/azure/docker-compose.yml" \
  exec -T db pg_dump -U sg --format=custom solution_gallery > "$DEST/solution_gallery-$(date +%Y%m%d-%H%M).dump"
find "$DEST" -name 'solution_gallery-*.dump' -mtime +14 -delete
echo "$(date -Is) backup ok -> $DEST"
