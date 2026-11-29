#!/usr/bin/env bash
# Used by deploy/azure-vm/deploy-vm.ps1 / deploy-vm.sh (runs ON the VM as the admin user):
# unpacks a release into ~/solution-gallery (keeping deploy/.env), then runs the same two
# commands you would run by hand:  bash deploy/azure/vm-setup.sh  &&  bash deploy/azure/deploy.sh
#   usage: bash install-release.sh /tmp/release.tgz /tmp/deploy.env
set -euo pipefail
ARCHIVE="${1:?release archive required}"
SEED="${2:-}"
APP="${SG_APP_DIR:-$HOME/solution-gallery}"

rm -rf "$APP.new"
mkdir -p "$APP.new"
tar -xzf "$ARCHIVE" -C "$APP.new"
rm -f "$ARCHIVE"
if [ -f "$APP/deploy/.env" ]; then cp -p "$APP/deploy/.env" "$APP.new/deploy/.env"; fi
rm -rf "$APP.old"
if [ -d "$APP" ]; then mv "$APP" "$APP.old"; fi
mv "$APP.new" "$APP"
find "$APP" -name '*.sh' -exec sed -i 's/\r$//' {} +
cd "$APP"

bash deploy/azure/vm-setup.sh

ARGS=(--yes)
if [ -n "$SEED" ]; then ARGS+=(--seed "$SEED"); fi
# Membership in the docker group isn't active in this SSH session yet -> run through `sg`
if id -nG | tr ' ' '\n' | grep -qx docker; then
  bash deploy/azure/deploy.sh "${ARGS[@]}"
else
  sg docker -c "bash deploy/azure/deploy.sh ${ARGS[*]}"
fi
rm -rf "$APP.old"
