#!/usr/bin/env bash
# ARX — one-time privileged setup (run once by the owner):
#   bash scripts/arx-sudo-setup.sh
#
# Installs desktop-control backends and a sudoers drop-in that allows the
# user who runs sudo to run ONLY the whitelisted admin commands without a password.
# The drop-in is deliberately narrow; edit engine/data/sudo-whitelist.json
# and this file together if you extend it.
set -euo pipefail

SUDOERS_D=/etc/sudoers.d
MARKER=arx-os-whitelist

if [ "$(id -u)" -ne 0 ] || [ -z "${SUDO_USER:-}" ]; then
  echo "Run with sudo from your own account:  sudo bash scripts/arx-sudo-setup.sh"
  exit 1
fi

echo "==> Installing desktop-control backends (xdotool, ydotool)"
apt-get update -qq
apt-get install -y xdotool
# ydotool may not exist in stock Ubuntu repos; try, continue if unavailable.
apt-get install -y ydotool || echo "   ydotool package not found; xdotool (Xwayland) remains active"

echo "==> Writing $SUDOERS_D/$MARKER (whitelisted, passwordless)"
cat > "$SUDOERS_D/$MARKER" <<EOF
# ARX engine whitelist — kept in sync with engine/data/sudo-whitelist.json
$SUDO_USER ALL=(root) NOPASSWD: /usr/bin/systemctl status *, /usr/bin/systemctl restart *, /usr/bin/systemctl start *, /usr/bin/systemctl stop *, /usr/bin/systemctl status, /usr/bin/systemctl restart, /usr/bin/systemctl start, /usr/bin/systemctl stop, /usr/bin/journalctl *, /usr/bin/journalctl, /usr/bin/apt-get install *, /usr/bin/nvidia-smi *
EOF
chown root:root "$SUDOERS_D/$MARKER"
chmod 440 "$SUDOERS_D/$MARKER"
visudo -cf "$SUDOERS_D/$MARKER" >/dev/null && echo "   sudoers syntax OK"

echo "==> Optional full-access vault (skip unless you want the agent to have it):"
cat <<'EOF'
To let the engine use sudo when no NOPASSWD rule matches, and to enable
full access, create the vault YOURSELF (never paste the password in chat):

  mkdir -p ~/.arx
  { echo '<your sudo password here>'; echo 'full_access'; } > ~/.arx/sudo-vault
  chmod 600 ~/.arx/sudo-vault

The engine reads it only via sudo -S stdin. full_access only widens what
the confirm-gated priv_run may execute; every call still asks you first.
EOF

echo "==> Done. Verify with:  sudo -n systemctl status arx.service"
