#!/usr/bin/env bash
# Nightly PostgreSQL backup (installed as a cron job by vm-setup.sh). Keeps 14 days.
# Restore:  docker compose ... exec -T db pg_restore -U sg -d solution_gallery --clean < backup.dump
set -euo pipefail
APP_DIR=/opt/solution-gallery
DEST="$APP_DIR/backups"
mkdir -p "$DEST"
cd "$APP_DIR/src"
docker compose -p solution-gallery --env-file "$APP_DIR/.env" -f deploy/azure-vm/docker-compose.vm.yml \
  exec -T db pg_dump -U sg --format=custom solution_gallery > "$DEST/solution_gallery-$(date +%Y%m%d-%H%M).dump"
find "$DEST" -name 'solution_gallery-*.dump' -mtime +14 -delete
echo "$(date -Is) backup ok"
