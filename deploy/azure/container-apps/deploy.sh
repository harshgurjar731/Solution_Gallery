#!/usr/bin/env bash
# Deploys Solution Gallery to Azure Container Apps (image is built in ACR - no local Docker needed).
# Usage: ./deploy/azure/container-apps/deploy.sh <resource-group> <admin-email> [location] [prefix]
# Admin password: $SG_ADMIN_PASSWORD (prompted for when unset). It is configuration, re-applied on every
# start - pass the same value on each redeploy (a different value changes the admin password).
set -euo pipefail

RG="${1:?resource group required}"
ADMIN_EMAIL="${2:?admin email required}"
LOCATION="${3:-westeurope}"
PREFIX="${4:-solgallery}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
BICEP="$ROOT/deploy/azure/container-apps/main.bicep"

rand() { python3 -c "import secrets;print(secrets.token_urlsafe($1))"; }
SECRET_KEY="${SG_SECRET_KEY:-$(rand 48)}"
PG_PASSWORD="${SG_PG_PASSWORD:-Pg!$(rand 18)9a}"
ADMIN_PASSWORD="${SG_ADMIN_PASSWORD:-}"
if [ -z "$ADMIN_PASSWORD" ]; then read -r -s -p "Admin password for $ADMIN_EMAIL (8+ chars, letters and numbers): " ADMIN_PASSWORD; echo; fi
if [ "${#ADMIN_PASSWORD}" -lt 8 ] || ! [[ "$ADMIN_PASSWORD" =~ [A-Za-z] && "$ADMIN_PASSWORD" =~ [0-9] ]]; then
  echo "Admin password must be at least 8 characters and contain letters and numbers" >&2; exit 1
fi

echo "==> Creating resource group $RG ($LOCATION)"
az group create -n "$RG" -l "$LOCATION" -o none

params=(prefix="$PREFIX" location="$LOCATION" secretKey="$SECRET_KEY" pgAdminPassword="$PG_PASSWORD"
        adminEmail="$ADMIN_EMAIL" adminPassword="$ADMIN_PASSWORD" mistralApiKey="${MISTRAL_API_KEY:-}")

echo "==> Phase 1: registry, storage, database, environment"
ACR=$(az deployment group create -g "$RG" -f "$BICEP" -p "${params[@]}" deployApp=false --query properties.outputs.acrName.value -o tsv)

TAG="solution-gallery:$(date +%Y%m%d.%H%M%S)"
echo "==> Phase 2: building $TAG in $ACR"
az acr build -r "$ACR" -t "$TAG" -f "$ROOT/Dockerfile" "$ROOT"

echo "==> Phase 3: deploying container app"
URL=$(az deployment group create -g "$RG" -f "$BICEP" -p "${params[@]}" deployApp=true imageTag="$TAG" --query properties.outputs.appUrl.value -o tsv)

echo
echo "Solution Gallery is live: $URL"
echo "Admin sign-in : $ADMIN_EMAIL"
echo "Admin password: the one you provided (redeploy with a new SG_ADMIN_PASSWORD to change it)"
echo "Keep for redeploys: SG_SECRET_KEY=$SECRET_KEY SG_PG_PASSWORD=$PG_PASSWORD"
