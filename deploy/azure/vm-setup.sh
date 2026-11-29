#!/usr/bin/env bash
# Prepares a fresh Ubuntu (22.04/24.04) or Debian Azure VM for Solution Gallery:
#   Docker Engine + Compose plugin, log rotation, swap, automatic security updates.
#
# Run from the repository root as your normal user (it uses sudo where needed):
#   bash deploy/azure/vm-setup.sh
#   newgrp docker        # or log out and back in, so `docker` works without sudo
#
# Safe to run again - every step is skipped when already done.
set -euo pipefail

log()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '    \033[1;33m!\033[0m %s\n' "$*"; }

if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
  TARGET_USER="${SUDO_USER:-root}"
else
  command -v sudo >/dev/null || { echo "sudo is required" >&2; exit 1; }
  SUDO="sudo"
  TARGET_USER="$USER"
fi

. /etc/os-release
case "${ID:-}" in
  ubuntu|debian) ;;
  *) echo "Unsupported OS '${ID:-unknown}'. Use an Ubuntu 22.04/24.04 or Debian 12 VM." >&2; exit 1 ;;
esac
export DEBIAN_FRONTEND=noninteractive

# ------------------------------------------------------------------ Docker Engine + Compose
log "Docker Engine & Compose plugin"
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  ok "already installed ($(docker --version | cut -d, -f1))"
else
  # Remove distro packages that conflict with Docker CE
  for p in docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc; do
    $SUDO apt-get remove -y "$p" >/dev/null 2>&1 || true
  done
  $SUDO apt-get update -y
  $SUDO apt-get install -y ca-certificates curl gnupg openssl
  $SUDO install -m 0755 -d /etc/apt/keyrings
  $SUDO curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  $SUDO chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null
  $SUDO apt-get update -y
  $SUDO apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  ok "installed"
fi

if [ ! -f /etc/docker/daemon.json ]; then
  $SUDO mkdir -p /etc/docker
  echo '{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }' | $SUDO tee /etc/docker/daemon.json >/dev/null
  ok "container log rotation configured (20 MB x 5)"
fi
$SUDO systemctl enable docker >/dev/null 2>&1
$SUDO systemctl restart docker
ok "docker service enabled at boot"

if [ "$TARGET_USER" != "root" ]; then
  if id -nG "$TARGET_USER" | tr ' ' '\n' | grep -qx docker; then
    ok "user '$TARGET_USER' is already in the docker group"
  else
    $SUDO usermod -aG docker "$TARGET_USER"
    ok "added '$TARGET_USER' to the docker group (run 'newgrp docker' or re-login)"
  fi
fi

# ------------------------------------------------------------------ swap
log "Swap"
if swapon --show | grep -q .; then
  ok "swap already active ($(free -h | awk '/^Swap:/ {print $2}'))"
else
  mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
  size="2G"; [ "$mem_mb" -lt 2048 ] && size="4G"
  $SUDO fallocate -l "$size" /swapfile
  $SUDO chmod 600 /swapfile
  $SUDO mkswap /swapfile >/dev/null
  $SUDO swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
  echo 'vm.swappiness=10' | $SUDO tee /etc/sysctl.d/99-solution-gallery.conf >/dev/null
  $SUDO sysctl -q -p /etc/sysctl.d/99-solution-gallery.conf || true
  ok "$size swap file created (helps image builds on small VMs)"
fi

# ------------------------------------------------------------------ automatic security updates
log "Automatic security updates"
if ! dpkg -s unattended-upgrades >/dev/null 2>&1; then
  $SUDO apt-get install -y unattended-upgrades
fi
printf '%s\n' 'APT::Periodic::Update-Package-Lists "1";' 'APT::Periodic::Unattended-Upgrade "1";' 'APT::Periodic::AutocleanInterval "7";' \
  | $SUDO tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null
$SUDO systemctl enable --now unattended-upgrades >/dev/null 2>&1 || true
ok "unattended-upgrades enabled"

# ------------------------------------------------------------------ done
log "VM is ready"
echo "Next steps:"
echo "  newgrp docker                      # or log out/in so docker works without sudo"
echo "  docker --version && docker compose version"
echo "  bash deploy/azure/deploy.sh        # first run creates deploy/.env"
