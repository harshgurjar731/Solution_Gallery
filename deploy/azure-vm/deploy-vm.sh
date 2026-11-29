#!/usr/bin/env bash
# Deploys Solution Gallery to a single Azure VM (Ubuntu 24.04 + Docker + Caddy HTTPS + PostgreSQL).
# Re-run to deploy a new version; data, secrets and certificates are preserved.
#
# usage: ./deploy/azure-vm/deploy-vm.sh -g <resource-group> -e <admin-email> [options]
#   -l <location>        default westeurope
#   -n <vm-name>         default solution-gallery-vm
#   -s <vm-size>         default Standard_B2s
#   -d <custom-domain>   optional (point a CNAME at the VM's DNS name first)
#   -c <ssh-cidr>        restrict SSH, e.g. 203.0.113.10/32 (default: open)
#   -k                   skip creating a Storage Account (configure later in Admin -> Settings -> Storage)
#   -p <password>        admin password (or env SG_ADMIN_PASSWORD; prompted on the first deployment).
#                        Optional on redeploys - passing one changes the admin password.
# env: MISTRAL_API_KEY (optional)
set -euo pipefail

RG="" ADMIN_EMAIL="" LOCATION="westeurope" VM="solution-gallery-vm" SIZE="Standard_B2s" DOMAIN="" SSH_CIDR="*" SKIP_STORAGE=0
ADMIN_PASSWORD="${SG_ADMIN_PASSWORD:-}"
USER_NAME="azureuser"
while getopts "g:e:l:n:s:d:c:p:k" opt; do
  case $opt in
    g) RG=$OPTARG ;; e) ADMIN_EMAIL=$OPTARG ;; l) LOCATION=$OPTARG ;; n) VM=$OPTARG ;; s) SIZE=$OPTARG ;;
    d) DOMAIN=$OPTARG ;; c) SSH_CIDR=$OPTARG ;; p) ADMIN_PASSWORD=$OPTARG ;; k) SKIP_STORAGE=1 ;; *) exit 2 ;;
  esac
done
[ -n "$RG" ] && [ -n "$ADMIN_EMAIL" ] || { sed -n '2,13p' "$0"; exit 2; }

for t in az ssh scp tar; do command -v "$t" >/dev/null || { echo "'$t' not found" >&2; exit 1; }; done
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
shorthash() {
  if command -v sha256sum >/dev/null; then printf '%s' "$1" | sha256sum | cut -c1-"$2"; else printf '%s' "$1" | shasum -a 256 | cut -c1-"$2"; fi
}

SUFFIX="$(shorthash "$RG/$VM" 8)"
DNS_LABEL="solgallery-$SUFFIX"
STORAGE="sgvm${SUFFIX}$(shorthash "$RG/storage" 6)"

step "Resource group $RG ($LOCATION)"
az group create -n "$RG" -l "$LOCATION" -o none

CONN=""
if [ "$SKIP_STORAGE" = 0 ]; then
  step "Storage account $STORAGE"
  if ! az storage account show -n "$STORAGE" -g "$RG" -o none 2>/dev/null; then
    az storage account create -n "$STORAGE" -g "$RG" -l "$LOCATION" --sku Standard_LRS --kind StorageV2 --access-tier Hot \
      --min-tls-version TLS1_2 --allow-blob-public-access false --https-only true -o none
    az storage account blob-service-properties update --account-name "$STORAGE" -g "$RG" \
      --enable-delete-retention true --delete-retention-days 7 -o none
  fi
  CONN="$(az storage account show-connection-string -n "$STORAGE" -g "$RG" --query connectionString -o tsv)"
fi

step "Virtual machine $VM ($SIZE)"
if ! az vm show -n "$VM" -g "$RG" -o none 2>/dev/null; then
  if [ -z "$ADMIN_PASSWORD" ]; then read -r -s -p "Admin password for $ADMIN_EMAIL (8+ chars, letters and numbers): " ADMIN_PASSWORD; echo; fi
  az vm create -g "$RG" -n "$VM" -l "$LOCATION" --image "Canonical:ubuntu-24_04-lts:server:latest" --size "$SIZE" \
    --admin-username "$USER_NAME" --generate-ssh-keys --public-ip-sku Standard --public-ip-address-dns-name "$DNS_LABEL" \
    --os-disk-size-gb 64 --storage-sku StandardSSD_LRS -o none
  az vm open-port -g "$RG" -n "$VM" --port 80,443 --priority 1010 -o none
fi
az network nsg rule update -g "$RG" --nsg-name "${VM}NSG" -n default-allow-ssh --source-address-prefixes "$SSH_CIDR" -o none 2>/dev/null || true
[ "$SSH_CIDR" = "*" ] && echo "    SSH is open to the internet - pass -c <your-ip>/32 to restrict it."

FQDN="$(az vm show -d -g "$RG" -n "$VM" --query fqdns -o tsv | cut -d, -f1)"
SITE="${DOMAIN:-$FQDN}"
TARGET="$USER_NAME@$FQDN"

step "Packaging release"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
tar -czf "$TMP/release.tgz" --exclude=node_modules --exclude=.venv --exclude=.git --exclude=__pycache__ --exclude=.pytest_cache \
  --exclude=frontend/dist --exclude=backend/data --exclude=backend/static --exclude=.env -C "$ROOT" .
umask 077
cat > "$TMP/deploy.env" <<ENV
SITE_DOMAIN='$SITE'
ADMIN_EMAIL='$ADMIN_EMAIL'
ADMIN_PASSWORD='$ADMIN_PASSWORD'
MISTRAL_API_KEY='${MISTRAL_API_KEY:-}'
AZURE_STORAGE_CONNECTION_STRING='$CONN'
ENV

SSH_OPTS=(-o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 -o ServerAliveInterval=30)
step "Waiting for SSH on $FQDN"
for i in $(seq 1 30); do ssh "${SSH_OPTS[@]}" "$TARGET" true 2>/dev/null && break; [ "$i" = 30 ] && { echo "SSH not reachable" >&2; exit 1; }; sleep 10; done

step "Uploading release"
scp "${SSH_OPTS[@]}" "$TMP/release.tgz" "$TMP/deploy.env" "$ROOT/deploy/azure/install-release.sh" "$TARGET:/tmp/"

step "Installing on the VM (first run: ~5-10 minutes)"
ssh "${SSH_OPTS[@]}" "$TARGET" 'bash /tmp/install-release.sh /tmp/release.tgz /tmp/deploy.env; rc=$?; rm -f /tmp/install-release.sh; exit $rc'

echo
echo "Solution Gallery is live at https://$SITE"
[ -n "$DOMAIN" ] && echo "Point DNS for $DOMAIN to $FQDN (CNAME) so the HTTPS certificate can be issued."
echo "SSH  : ssh $TARGET"
echo "Logs : ssh $TARGET 'cd ~/solution-gallery && docker compose -f deploy/azure/docker-compose.yml logs -f app'"
echo "Settings: ~/solution-gallery/deploy/.env on the VM (edit it, then run: bash deploy/azure/deploy.sh)"
[ "$SKIP_STORAGE" = 0 ] && echo "Blob storage: $STORAGE (manage in Admin -> Settings -> Storage)"
