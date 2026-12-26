# CodeTab — Tablet-Friendly VS Code Engine (Android APK)

Offline, touch-optimized code editor powered by **Microsoft Monaco Editor 0.58.0** (the core editor extracted from `microsoft/vscode`, commit `c132f72`), wrapped in a lightweight zero-dependency Android APK.

## Install on Android Tablet
1. Tap [**Download `CodeTab-tablet.apk`**](https://github.com/chiranjibd47/codetab-tablet-editor/raw/main/releases/CodeTab-tablet.apk) (~4.0 MB, Android 8.0+ / SDK 35, signed v2 + v3).
2. Open the downloaded APK and allow installing from your browser/Files app if prompted.

## What's Inside
- **Real VS Code Editor Engine (Offline):** Monaco Editor `0.58.0` bundled locally inside `app/src/main/assets/www/vs/` and served over a virtual HTTPS origin (`https://appassets.androidplatform.net`) in `MainActivity.java` so language Web Workers load offline without `file://` CORS issues.
- **Tablet Coding Key Strip:** `SAVE`, `↶`, `↷`, `TAB`, arrows, `{ } ( ) [ ] ; : = => " ' < > / \ _ $ # && ||`, `FIND`, `//`, and `ESC` using `pointerdown` + `preventDefault()` so tapping symbols never hides the soft keyboard.
- **Native Android File Access:** Open and export real files on your tablet via Storage Access Framework (`ACTION_OPEN_DOCUMENT` / `ACTION_CREATE_DOCUMENT`), plus open text/code files directly from the Files app.
- **Live Preview & Console:** Instant offline preview for HTML/CSS/JS workspaces with captured `console.log`/`warn`/`error` output.
- **VS Code Ergonomics:** Multi-tab editing, cross-file search, Quick Open (`Ctrl+P`), Command Palette (`Ctrl+Shift+P`), Dark+/Light+ themes, adjustable font size, word wrap, minimap, and split-screen support.

## Build from Source
Requires OpenJDK 11+ and Android SDK (`platforms/android-35` + `build-tools/35.0.0`):

```bash
chmod +x build-apk.sh
./build-apk.sh
```

Output: `CodeTab-tablet.apk` (signed with a locally generated debug keystore, APK Signature Scheme v2 + v3 verified).

## License Notes
- App wrapper and tablet UI: MIT
- Bundled editor engine: [Microsoft Monaco Editor](https://github.com/microsoft/monaco-editor) (MIT License)
