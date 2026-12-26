# CodeTab v2.0.0 — Tablet-Friendly Remote VS Code IDE

CodeTab turns your Android tablet into a real coding workstation powered by:
- **Frontend (Android APK, ~4.2 MB):** Offline **Microsoft Monaco Editor 0.58.0** + **xterm.js 6.0.0** + tablet coding/terminal key strips + Git panel + live port preview inside the app (no Chrome, no `code-server`).
- **Backend (`codetab-agent`, single ~6.9 MB static Go binary):** Runs on your **Vultr / Ubuntu / Debian Linux server** with token auth, sandboxed filesystem, real bash PTY terminal, `ripgrep` search, Git API, and localhost dev-server port proxying.

## 1. Install `CodeTab v2.0.0` on Your Android Tablet
Tap [**Download `CodeTab-v2.0.0-tablet.apk`**](https://github.com/chiranjibd47/codetab-tablet-editor/raw/main/releases/CodeTab-v2.0.0-tablet.apk) (~4.2 MB, Android 8.0+, signed with the same persistent keystore as `v1.0.2` so it updates cleanly).

## 2. Set Up the Backend Agent on Your Linux Server (Vultr / Ubuntu / Debian)
Run this single command on your server:

```bash
curl -fsSL https://raw.githubusercontent.com/chiranjibd47/codetab-tablet-editor/main/server-agent/install.sh | bash
```

It will:
- Download the right static binary (`amd64` or `arm64`) — no Go/Node runtime needed
- Generate a random 24-byte secret auth token
- Start `codetab-agent` (via `systemd` if root, or background process)
- Print your **Server URL** and **Token**

Open the port in your server firewall if needed (e.g. UFW):
```bash
sudo ufw allow 7432/tcp
```

## 3. Connect from CodeTab
1. Open **CodeTab** on your tablet.
2. Tap the **Server** icon on the left Activity Bar (or the `LOCAL` pill in the header).
3. Paste your **Server URL** (e.g. `http://YOUR_SERVER_IP:7432`) and **Auth Token**.
4. Tap **Connect** — you immediately get:
   - Your server's nested project tree (create/edit/delete files & folders)
   - A real interactive **bash PTY terminal** (`node`, `npm`, `python3`, `git`, `go`, `docker`, etc.)
   - **Live Port Preview** inside CodeTab (type `3000`, `5173`, etc. and tap **Go**)
   - **Git Source Control** (branch, status, diff viewer, stage/unstage, commit, push, pull)
   - Fast **`ripgrep` search** across your remote workspace
   - Context-aware **tablet key strip** (automatically switches between coding symbols & terminal keys like `^C`, `^D`, `^L`, `TAB`, `ESC`, arrows!)

## Security Tip
For public Wi-Fi, put `codetab-agent` behind **Caddy** or **Nginx** with HTTPS so your token and terminal run over encrypted `https://` / `wss://` (or run `codetab-agent --tls-cert cert.pem --tls-key key.pem`).

## Build from Source
- Android APK: `./build-apk.sh` (SDK 34 + Build-Tools 35.0.0)
- Go Server Agent: `cd server-agent && CGO_ENABLED=0 go build -ldflags="-s -w" .`
