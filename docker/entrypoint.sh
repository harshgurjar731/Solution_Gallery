#!/bin/sh
set -e

# Apply database migrations (retry while the database comes up)
attempt=1
until alembic upgrade head; do
  if [ "$attempt" -ge 10 ]; then
    echo "Database migrations failed after $attempt attempts" >&2
    exit 1
  fi
  echo "Migration attempt $attempt failed - retrying in 3s..."
  attempt=$((attempt + 1))
  sleep 3
done

exec uvicorn app.main:app \
  --host 0.0.0.0 \
  --port "${PORT:-8000}" \
  --workers "${WEB_CONCURRENCY:-2}" \
  --proxy-headers \
  --forwarded-allow-ips "*" \
  --timeout-keep-alive 75 \
  --no-server-header
