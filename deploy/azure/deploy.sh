#!/usr/bin/env bash
# Builds and (re)starts Solution Gallery on this VM with Docker Compose:
#   Caddy (HTTPS) -> app (FastAPI + React) -> PostgreSQL
#
#   bash deploy/azure/deploy.sh          first run: creates deploy/.env with random secrets and stops
#   nano deploy/.env                     set ADMIN_EMAIL, ADMIN_PASSWORD, SITE_DOMAIN, MISTRAL_API_KEY, ...
#   bash deploy/azure/deploy.sh          builds the image and starts everything
#
# Run it again after updating the code to deploy the new version (data and secrets are kept).
#
# Options:
#   --yes      non-interactive: create deploy/.env if missing, fill it from environment variables
#              (ADMIN_EMAIL, ADMIN_PASSWORD, SITE_DOMAIN, MISTRAL_API_KEY, AZURE_STORAGE_CONNECTION_STRING) and
#              continue; a random ADMIN_PASSWORD is generated (and printed) only if none is provided
#   --seed F   read those variables from file F first (deleted after reading; used by deploy-vm.ps1/.sh)
#   --no-build start without rebuilding the image
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$ROOT/deploy/.env"
COMPOSE_FILE="$ROOT/deploy/azure/docker-compose.yml"
PROJECT="solution-gallery"

YES=0
BUILD="--build"
SEED=""
while [ $# -gt 0 ]; do
  case "$1" in
    --yes|-y) YES=1 ;;
    --no-build) BUILD="" ;;
    --seed) SEED="${2:?--seed needs a file}"; shift ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done
if [ -n "$SEED" ]; then
  sed -i 's/\r$//' "$SEED"
  set -a
  # shellcheck disable=SC1090
  . "$SEED"
  set +a
  rm -f "$SEED"
fi

log()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '    \033[1;33m!\033[0m %s\n' "$*"; }
die()  { printf '\n\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

rand() { openssl rand -hex "$1" 2>/dev/null || head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

# Read KEY from deploy/.env (values are single-quoted, no shell expansion)
get_env() { [ -f "$ENV_FILE" ] && grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed "s/^'//; s/'\$//" || true; }
set_env() {
  local key="$1" val="$2" tmp
  tmp="$(mktemp)"
  grep -vE "^${key}=" "$ENV_FILE" > "$tmp" || true
  printf "%s='%s'\n" "$key" "$val" >> "$tmp"
  cat "$tmp" > "$ENV_FILE"
  rm -f "$tmp"
}

# ------------------------------------------------------------------ 1. configuration file
if [ ! -f "$ENV_FILE" ]; then
  log "Creating deploy/.env with random secrets"
  umask 077
  cat > "$ENV_FILE" <<EOF
# Solution Gallery - VM deployment settings. Values are single-quoted. Keep this file private.
# After editing, run:  bash deploy/azure/deploy.sh

# --- Required ------------------------------------------------------------------
# Administrator login. These two values are the ONLY source of the admin's credentials:
# change them here and run deploy.sh again to update the account (the UI can't change them).
# Password: at least 8 characters with letters and numbers; no single quotes (').
ADMIN_EMAIL='${ADMIN_EMAIL:-}'
ADMIN_PASSWORD='${ADMIN_PASSWORD:-}'

# Public host name pointing at this VM, e.g. solgallery-ab12.westeurope.cloudapp.azure.com
# or gallery.yourcompany.com. Leave empty to serve plain HTTP on the VM's IP (testing only).
SITE_DOMAIN='${SITE_DOMAIN:-}'

# --- Optional ------------------------------------------------------------------
# Mistral AI key - enables "Generate with AI" in the solution editor
MISTRAL_API_KEY='${MISTRAL_API_KEY:-}'
MISTRAL_MODEL='mistral-large-latest'

# Azure Blob Storage connection string. Leave empty to start with local disk storage and
# connect Blob Storage later in Admin -> Settings -> Storage (recommended way to manage it).
AZURE_STORAGE_CONNECTION_STRING='${AZURE_STORAGE_CONNECTION_STRING:-}'
AZURE_STORAGE_CONTAINER='solution-gallery'

# Uvicorn worker processes (2 suits a 2-vCPU VM)
WEB_CONCURRENCY='2'

# --- Generated secrets - do not change after the first start ------------------
# SECRET_KEY signs sessions and encrypts credentials saved in the admin console.
SECRET_KEY='$(rand 48)'
POSTGRES_PASSWORD='$(rand 24)'
EOF
  chmod 600 "$ENV_FILE"
  ok "created $ENV_FILE"
  if [ "$YES" != 1 ]; then
    echo
    echo "Edit the settings, then run this script again:"
    echo "    nano deploy/.env        # set ADMIN_EMAIL, ADMIN_PASSWORD and SITE_DOMAIN (and MISTRAL_API_KEY if wanted)"
    echo "    bash deploy/azure/deploy.sh"
    exit 0
  fi
elif [ "$YES" = 1 ]; then
  # Non-interactive redeploys may refresh selected values from the environment
  for k in ADMIN_EMAIL ADMIN_PASSWORD SITE_DOMAIN MISTRAL_API_KEY AZURE_STORAGE_CONNECTION_STRING; do
    v="${!k:-}"
    if [ -n "$v" ]; then set_env "$k" "$v"; fi
  done
fi
sed -i 's/\r$//' "$ENV_FILE"

# ------------------------------------------------------------------ 2. validate
log "Checking configuration"
ADMIN_EMAIL="$(get_env ADMIN_EMAIL)"
SITE_DOMAIN="$(get_env SITE_DOMAIN)"
SITE_DOMAIN="${SITE_DOMAIN#http://}"; SITE_DOMAIN="${SITE_DOMAIN#https://}"; SITE_DOMAIN="${SITE_DOMAIN%%/*}"
for k in SECRET_KEY POSTGRES_PASSWORD; do
  [ -n "$(get_env "$k")" ] || die "$k is missing in deploy/.env (delete the file and run again to regenerate)"
done
GENERATED_PASSWORD=""
if [ -z "$(get_env ADMIN_PASSWORD)" ] && [ "$YES" = 1 ]; then
  GENERATED_PASSWORD="Adm!$(rand 8)7x"
  set_env ADMIN_PASSWORD "$GENERATED_PASSWORD"
fi
ADMIN_PASSWORD="$(get_env ADMIN_PASSWORD)"
[[ "$ADMIN_EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || die "Set a valid ADMIN_EMAIL in deploy/.env  (nano deploy/.env)"
if [ -n "$SITE_DOMAIN" ] && [[ "$ADMIN_EMAIL" == *@example.com || "$ADMIN_EMAIL" == *@example.org ]]; then
  die "Let's Encrypt rejects example.com addresses - use a real ADMIN_EMAIL"
fi
[ -n "$ADMIN_PASSWORD" ] || die "Set ADMIN_PASSWORD in deploy/.env  (nano deploy/.env)"
[ "$ADMIN_PASSWORD" != "ChangeMe!123" ] || die "ADMIN_PASSWORD is still the example value - choose your own"
[ "${#ADMIN_PASSWORD}" -ge 8 ] || die "ADMIN_PASSWORD must be at least 8 characters"
[[ "$ADMIN_PASSWORD" =~ [A-Za-z] && "$ADMIN_PASSWORD" =~ [0-9] ]] || die "ADMIN_PASSWORD must contain letters and numbers"
[[ "$ADMIN_PASSWORD" != *"'"* ]] || die "ADMIN_PASSWORD must not contain single quotes (')"
ok "admin: $ADMIN_EMAIL (password from deploy/.env)"

if [ -n "$SITE_DOMAIN" ]; then
  SITE_ADDRESS="$SITE_DOMAIN"
  PUBLIC_URL="https://$SITE_DOMAIN"
  COOKIE_SECURE="true"
  ok "site: $PUBLIC_URL (automatic HTTPS)"
  if command -v getent >/dev/null && ! getent hosts "$SITE_DOMAIN" >/dev/null; then
    warn "$SITE_DOMAIN does not resolve yet - the HTTPS certificate is issued once DNS points to this VM"
  fi
else
  # Azure Instance Metadata Service: this VM's public IP (no external calls)
  PUBLIC_IP="$(curl -s -m 3 -H Metadata:true \
    "http://169.254.169.254/metadata/instance/network/interface/0/ipv4/ipAddress/0/publicIpAddress?api-version=2021-02-01&format=text" || true)"
  SITE_ADDRESS=":80"
  PUBLIC_URL="http://${PUBLIC_IP:-<vm-public-ip>}"
  COOKIE_SECURE="false"
  warn "SITE_DOMAIN is empty - serving plain HTTP at $PUBLIC_URL (testing only; set SITE_DOMAIN for HTTPS)"
fi

if [ -n "$(get_env AZURE_STORAGE_CONNECTION_STRING)" ]; then
  STORAGE_BACKEND="azure"
  ok "storage: Azure Blob Storage (from deploy/.env)"
else
  STORAGE_BACKEND="local"
  ok "storage: local disk for now - connect Blob Storage in Admin -> Settings -> Storage"
fi
if [ -n "$(get_env MISTRAL_API_KEY)" ]; then ok "Mistral AI: enabled"; else warn "MISTRAL_API_KEY is empty - AI generation stays disabled"; fi

command -v docker >/dev/null || die "Docker is not installed. Run:  bash deploy/azure/vm-setup.sh"
docker info >/dev/null 2>&1 || die "Cannot talk to Docker. Run 'newgrp docker' (or log out and back in) after vm-setup.sh"
docker compose version >/dev/null 2>&1 || die "Docker Compose plugin missing. Run:  bash deploy/azure/vm-setup.sh"

# Persist the computed values so manual `docker compose` commands behave exactly like this script
if ! grep -q '^# --- Managed by deploy.sh' "$ENV_FILE"; then
  printf '\n# --- Managed by deploy.sh (recomputed on every run - edit the values above instead) ---\n' >> "$ENV_FILE"
fi
set_env SITE_ADDRESS "$SITE_ADDRESS"
set_env PUBLIC_URL "$PUBLIC_URL"
set_env COOKIE_SECURE "$COOKIE_SECURE"
set_env STORAGE_BACKEND "$STORAGE_BACKEND"
set_env ACME_EMAIL "$ADMIN_EMAIL"
chmod 600 "$ENV_FILE"
# docker compose automatically reads .env next to the compose file -> link it to deploy/.env
ln -sfn ../.env "$ROOT/deploy/azure/.env"
COMPOSE=(docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f "$COMPOSE_FILE")

# ------------------------------------------------------------------ 3. build & start
log "Building and starting containers${BUILD:+ (first build takes ~5-10 minutes)}"
cd "$ROOT"
# shellcheck disable=SC2086
"${COMPOSE[@]}" up -d $BUILD --remove-orphans
docker image prune -f >/dev/null 2>&1 || true

log "Waiting for the application to become healthy"
healthy=0
for _ in $(seq 1 72); do
  if "${COMPOSE[@]}" exec -T app python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health/ready', timeout=4)" >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 5
done
if [ "$healthy" != 1 ]; then
  "${COMPOSE[@]}" ps || true
  "${COMPOSE[@]}" logs --tail 80 app || true
  die "The application did not become healthy - see the logs above"
fi
ok "app is healthy"
"${COMPOSE[@]}" ps --format 'table {{.Service}}\t{{.Status}}' 2>/dev/null || "${COMPOSE[@]}" ps

# ------------------------------------------------------------------ 4. nightly database backup
BACKUP_LINE="30 2 * * * bash $ROOT/deploy/azure/backup.sh >> \$HOME/solution-gallery-backup.log 2>&1 # solution-gallery-backup"
if command -v crontab >/dev/null; then
  ( crontab -l 2>/dev/null | grep -v 'solution-gallery-backup' || true; echo "$BACKUP_LINE" ) | crontab -
  ok "nightly database backup scheduled (02:30, kept 14 days in ~/solution-gallery-backups)"
fi

# ------------------------------------------------------------------ summary
log "Solution Gallery is running"
echo "  URL             : $PUBLIC_URL"
echo "  Admin email     : $ADMIN_EMAIL"
if [ -n "$GENERATED_PASSWORD" ]; then
  echo "  Admin password  : $GENERATED_PASSWORD   (generated - stored as ADMIN_PASSWORD in deploy/.env)"
else
  echo "  Admin password  : the ADMIN_PASSWORD value in deploy/.env"
fi
echo "  Change admin    : edit ADMIN_EMAIL / ADMIN_PASSWORD in deploy/.env, then run this script again"
echo
echo "  Logs            : docker compose -f deploy/azure/docker-compose.yml logs -f app"
echo "  Status          : docker compose -f deploy/azure/docker-compose.yml ps"
echo "  Redeploy        : bash deploy/azure/deploy.sh"
