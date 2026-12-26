#!/usr/bin/env bash
set -euo pipefail

# CodeTab Remote Agent — 1-command installer for Linux VPS (Ubuntu/Debian)
REPO="chiranjibd47/codetab-tablet-editor"
INSTALL_DIR="$HOME/.codetab-agent"
BIN_PATH="$INSTALL_DIR/codetab-agent"
WORKSPACE="${1:-$HOME/projects}"
PORT="${2:-7432}"

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) BIN_NAME="codetab-agent-linux-amd64" ;;
  aarch64|arm64) BIN_NAME="codetab-agent-linux-arm64" ;;
  *) echo "Unsupported CPU arch: $ARCH"; exit 1 ;;
esac

mkdir -p "$INSTALL_DIR" "$WORKSPACE"

echo "Downloading $BIN_NAME..."
curl -fsSL "https://github.com/$REPO/raw/main/server-agent/bin/$BIN_NAME" -o "$BIN_PATH"
chmod +x "$BIN_PATH"

echo "Initializing config..."
"$BIN_PATH" --root "$WORKSPACE" --addr ":$PORT" --print-token > "$INSTALL_DIR/token.txt"
TOKEN="$(cat "$INSTALL_DIR/token.txt")"

# Try systemd user/system service if available, otherwise run in background
if command -v systemctl >/dev/null 2>&1 && [ "$(id -u)" -eq 0 ]; then
  cat >/etc/systemd/system/codetab-agent.service <<EOF
[Unit]
Description=CodeTab Remote Agent
After=network.target

[Service]
Type=simple
ExecStart=$BIN_PATH --root $WORKSPACE --addr :$PORT
Restart=always
RestartSec=3
Environment=HOME=$HOME

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable --now codetab-agent.service
  STATUS="Running as systemd service (codetab-agent.service)"
else
  nohup "$BIN_PATH" --root "$WORKSPACE" --addr ":$PORT" > "$INSTALL_DIR/agent.log" 2>&1 &
  STATUS="Running in background (log: $INSTALL_DIR/agent.log)"
fi

SERVER_IP="$(curl -fsSL https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"

echo ""
echo "===================================================="
echo "  CodeTab Remote Agent Installed!"
echo "  Status:     $STATUS"
echo "  Server URL: http://${SERVER_IP}:${PORT}"
echo "  Token:      $TOKEN"
echo "  Workspace:  $WORKSPACE"
echo "===================================================="
echo "Paste Server URL and Token into CodeTab -> Remote Server."
echo "Note: Open port $PORT in your Vultr/UFW firewall if needed:"
echo "  sudo ufw allow ${PORT}/tcp"
