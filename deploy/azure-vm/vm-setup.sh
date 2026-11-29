#!/usr/bin/env bash
# Runs ON the Azure VM (as root). Installs Docker, unpacks the release, writes secrets once and
# (re)starts the stack. Safe to run repeatedly - redeploys reuse /opt/solution-gallery/.env.
#   usage: sudo bash vm-setup.sh <release.tgz> <deploy.env>
set -euo pipefail

ARCHIVE="${1:?release archive required}"
DEPLOY_ENV="${2:?deploy env file required}"
APP_DIR=/opt/solution-gallery
SRC="$APP_DIR/src"
ENV_FILE="$APP_DIR/.env"
COMPOSE=(docker compose -p solution-gallery --env-file "$ENV_FILE" -f deploy/azure-vm/docker-compose.vm.yml)

log() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }

sed -i 's/\r$//' "$DEPLOY_ENV"
set -a
# shellcheck disable=SC1090
. "$DEPLOY_ENV"
set +a
rm -f "$DEPLOY_ENV"

# ------------------------------------------------------------------ base system
export DEBIAN_FRONTEND=noninteractive
if ! command -v docker >/dev/null 2>&1; then
  log "Installing Docker Engine"
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg openssl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  codename="$(. /etc/os-release && echo "$VERSION_CODENAME")"
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${codename} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  mkdir -p /etc/docker
  printf '%s\n' '{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }' > /etc/docker/daemon.json
  systemctl enable docker
  systemctl restart docker
fi

if ! dpkg -s unattended-upgrades >/dev/null 2>&1; then
  log "Enabling automatic security updates"
  apt-get install -y unattended-upgrades
  dpkg-reconfigure -f noninteractive unattended-upgrades || true
fi

if ! swapon --show | grep -q .; then
  log "Adding 2 GB swap (helps image builds on small VMs)"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ------------------------------------------------------------------ release
log "Unpacking release"
mkdir -p "$APP_DIR/backups"
rm -rf "$SRC.new" "$SRC.old"
mkdir -p "$SRC.new"
tar -xzf "$ARCHIVE" -C "$SRC.new"
if [ -d "$SRC" ]; then mv "$SRC" "$SRC.old"; fi
mv "$SRC.new" "$SRC"
rm -f "$ARCHIVE"
find "$SRC" -name '*.sh' -exec sed -i 's/\r$//' {} +

# ------------------------------------------------------------------ secrets / config
set_env() { # set_env KEY VALUE  (stored single-quoted: no interpolation)
  local key="$1" val="$2" tmp
  tmp="$(mktemp)"
  if [ -f "$ENV_FILE" ]; then grep -v "^${key}=" "$ENV_FILE" > "$tmp" || true; fi
  printf "%s='%s'\n" "$key" "$val" >> "$tmp"
  install -m 600 "$tmp" "$ENV_FILE"
  rm -f "$tmp"
}
get_env() {
  if [ -f "$ENV_FILE" ]; then grep "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2- | sed "s/^'//; s/'\$//"; fi
}

FIRST_RUN=0
if [ -z "$(get_env SECRET_KEY)" ]; then
  FIRST_RUN=1
  log "Generating secrets (first deployment)"
  set_env SECRET_KEY "$(openssl rand -hex 48)"
  set_env POSTGRES_PASSWORD "$(openssl rand -hex 24)"
  set_env ADMIN_PASSWORD "Adm!$(openssl rand -hex 6)7x"
fi
set_env SITE_DOMAIN "$SITE_DOMAIN"
set_env ACME_EMAIL "${ACME_EMAIL:-$ADMIN_EMAIL}"
set_env ADMIN_EMAIL "$ADMIN_EMAIL"
if [ -n "${MISTRAL_API_KEY:-}" ]; then set_env MISTRAL_API_KEY "$MISTRAL_API_KEY"; fi
if [ -n "${AZURE_STORAGE_CONNECTION_STRING:-}" ]; then
  set_env AZURE_STORAGE_CONNECTION_STRING "$AZURE_STORAGE_CONNECTION_STRING"
  set_env STORAGE_BACKEND azure
elif [ -z "$(get_env STORAGE_BACKEND)" ]; then
  set_env STORAGE_BACKEND local
fi
chmod 600 "$ENV_FILE"

# ------------------------------------------------------------------ start
log "Building and starting containers (the first build takes a few minutes)"
cd "$SRC"
"${COMPOSE[@]}" up -d --build --remove-orphans
docker image prune -f >/dev/null 2>&1 || true

log "Waiting for the application to become healthy"
ok=0
for _ in $(seq 1 72); do
  if "${COMPOSE[@]}" exec -T app python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health/ready', timeout=4)" >/dev/null 2>&1; then
    ok=1
    break
  fi
  sleep 5
done
if [ "$ok" != 1 ]; then
  "${COMPOSE[@]}" logs --tail 80 app || true
  echo "Application did not become healthy" >&2
  exit 1
fi

# ------------------------------------------------------------------ backups
chmod +x "$SRC/deploy/azure-vm/backup.sh"
printf '30 2 * * * root %s >> /var/log/solution-gallery-backup.log 2>&1\n' "$SRC/deploy/azure-vm/backup.sh" > /etc/cron.d/solution-gallery-backup
rm -rf "$SRC.old"

log "Deployment complete"
echo "URL            : https://$SITE_DOMAIN"
echo "Admin email    : $ADMIN_EMAIL"
if [ "$FIRST_RUN" = 1 ]; then
  echo "Admin password : $(get_env ADMIN_PASSWORD)   (temporary - you'll be asked to change it)"
fi
echo "Storage        : $(get_env STORAGE_BACKEND)  (change any time in Admin -> Settings -> Storage)"
echo "Backups        : nightly to $APP_DIR/backups"
