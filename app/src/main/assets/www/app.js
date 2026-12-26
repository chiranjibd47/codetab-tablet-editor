/* CodeTab v2.0.0 — Tablet-Friendly VS Code Engine + Remote Linux Server IDE */
(() => {
  'use strict';

  const STORAGE_KEY = 'codetab_workspace_v1';
  const SETTINGS_KEY = 'codetab_settings_v2';
  const REMOTE_KEY = 'codetab_remote_v2';

  const hasAndroidBridge = () =>
    typeof window.AndroidBridge === 'object' && window.AndroidBridge !== null;

  const DEFAULT_FILES = {
    'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CodeTab v2</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <main class="card">
    <span class="pill">CodeTab v2.0</span>
    <h1>Full VS Code power on your tablet.</h1>
    <p>Edit offline here, or tap the <strong>Server</strong> icon on the left to connect your Linux VPS for real Node.js, npm, Python, Git, and bash terminal.</p>
    <button id="counter-btn">Tap count: <span id="count">0</span></button>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
    'style.css': `body {
  margin: 0; min-height: 100vh; display: grid; place-items: center;
  font-family: system-ui, -apple-system, sans-serif; padding: 24px;
  background: linear-gradient(135deg, #0f172a, #1e293b); color: #f8fafc;
}
.card {
  max-width: 420px; background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.14); border-radius: 18px;
  padding: 28px; box-shadow: 0 24px 60px rgba(0,0,0,0.4);
}
.pill {
  display: inline-block; font-size: 11px; font-weight: 700;
  letter-spacing: 0.06em; text-transform: uppercase; padding: 4px 10px;
  border-radius: 99px; background: rgba(56,189,248,0.18); color: #7dd3fc;
}
h1 { margin: 14px 0 8px; font-size: 25px; }
p { color: #cbd5e1; line-height: 1.5; }
button {
  margin-top: 16px; padding: 12px 18px; border: none; border-radius: 10px;
  background: #0ea5e9; color: #fff; font-size: 15px; font-weight: 600; cursor: pointer;
}
`,
    'app.js': `let count = 0;
const btn = document.getElementById('counter-btn');
const out = document.getElementById('count');
if (btn && out) {
  btn.addEventListener('click', () => {
    count += 1;
    out.textContent = String(count);
    console.log('Button tapped:', count);
  });
}
console.log('CodeTab v2 app.js loaded!');
`,
    'README.md': `# CodeTab v2.0 — Tablet IDE

## Local Mode (offline)
- Full Microsoft Monaco Editor 0.58.0
- HTML/CSS/JS live preview + Console output
- Open/Export device files via Android SAF

## Remote Linux Server Mode
Tap the **Server** icon in the left Activity Bar and connect to your Vultr/Ubuntu VPS running \`codetab-agent\`:
- Real Node.js, npm, Python, Go, Java & bash PTY terminal (\`xterm.js\`)
- Live dev-server port preview inside CodeTab (zero Chrome!)
- Nested remote folder explorer
- Fast \`ripgrep\` workspace search
- Git Source Control (diff, stage, commit, push, pull)
`
  };

  const DEFAULT_SETTINGS = {
    theme: 'dark',
    fontSize: 15,
    wordWrap: true,
    minimap: false,
    tabSize: 2,
    lineNumbers: true
  };

  const LANG_MAP = {
    html: 'html', htm: 'html', css: 'css', scss: 'scss', less: 'less',
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
    ts: 'typescript', tsx: 'typescript', json: 'json', py: 'python',
    java: 'java', kt: 'kotlin', kts: 'kotlin', c: 'c', h: 'c',
    cpp: 'cpp', hpp: 'cpp', cc: 'cpp', cs: 'csharp', go: 'go',
    rs: 'rust', sql: 'sql', xml: 'xml', svg: 'xml', yaml: 'yaml',
    yml: 'yaml', md: 'markdown', sh: 'shell', bash: 'shell', dart: 'dart',
    php: 'php', rb: 'ruby', swift: 'swift', ini: 'ini', toml: 'ini',
    env: 'ini', txt: 'plaintext', log: 'plaintext', dockerfile: 'dockerfile'
  };

  const AVAILABLE_LANGS = [
    'plaintext', 'html', 'css', 'scss', 'javascript', 'typescript', 'json',
    'python', 'kotlin', 'java', 'cpp', 'c', 'csharp', 'go', 'rust', 'sql',
    'markdown', 'xml', 'yaml', 'shell', 'dart', 'php', 'ruby', 'swift'
  ];

  // State
  let mode = 'local'; // 'local' | 'remote'
  let localFiles = {};
  let remoteConfig = { url: '', token: '', previewPort: 3000 };
  let remoteInfo = null;
  let remoteTree = [];
  let expandedFolders = new Set();
  let remoteFileCache = {};
  let fileLangOverrides = {};
  let dirtyFiles = new Set();
  let openTabs = [];
  let activeFile = null;
  let editor = null;
  let models = {};
  let monacoRef = null;
  let settings = { ...DEFAULT_SETTINGS };
  let consoleLogs = [];
  let previewMode = 'preview'; // 'preview' | 'console'
  let previewIsPort = false;
  let saveTimer = null;
  let toastTimer = null;
  let focusTarget = 'editor'; // 'editor' | 'terminal'

  // Terminal state (xterm.js)
  let term = null;
  let fitAddon = null;
  let termWS = null;
  let termConnected = false;
  let termTall = false;
  let termResizeTimer = null;

  const $ = (id) => document.getElementById(id);

  const escapeHtml = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function getExt(name) {
    const base = name.split('/').pop() || name;
    if (base.toLowerCase() === 'dockerfile') return 'dockerfile';
    const idx = base.lastIndexOf('.');
    return idx >= 0 ? base.slice(idx + 1).toLowerCase() : '';
  }

  function detectLanguage(name) {
    if (fileLangOverrides[name]) return fileLangOverrides[name];
    return LANG_MAP[getExt(name)] || 'plaintext';
  }

  function badgeClass(ext) {
    if (['html', 'htm'].includes(ext)) return 'file-ext-html';
    if (['css', 'scss', 'less'].includes(ext)) return 'file-ext-css';
    if (['js', 'mjs', 'cjs', 'jsx'].includes(ext)) return 'file-ext-js';
    if (['ts', 'tsx'].includes(ext)) return 'file-ext-ts';
    if (ext === 'py') return 'file-ext-py';
    if (['kt', 'kts'].includes(ext)) return 'file-ext-kt';
    if (ext === 'java') return 'file-ext-java';
    if (ext === 'json') return 'file-ext-json';
    if (ext === 'md') return 'file-ext-md';
    return '';
  }

  function badgeText(ext) {
    return ext ? ext.slice(0, 4).toUpperCase() : 'TXT';
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function storageGet(key) {
    try {
      if (key === STORAGE_KEY && hasAndroidBridge() && window.AndroidBridge.loadWorkspace) {
        return window.AndroidBridge.loadWorkspace();
      }
      if (key === SETTINGS_KEY && hasAndroidBridge() && window.AndroidBridge.loadSettings) {
        return window.AndroidBridge.loadSettings();
      }
      return localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function storageSet(key, val) {
    try {
      if (key === STORAGE_KEY && hasAndroidBridge() && window.AndroidBridge.saveWorkspace) {
        window.AndroidBridge.saveWorkspace(val);
        return;
      }
      if (key === SETTINGS_KEY && hasAndroidBridge() && window.AndroidBridge.saveSettings) {
        window.AndroidBridge.saveSettings(val);
        return;
      }
      localStorage.setItem(key, val);
    } catch (_) {}
  }

  function loadSettings() {
    try {
      const raw = storageGet(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        settings = { ...DEFAULT_SETTINGS, ...parsed };
        if (parsed.remoteConfig) {
          remoteConfig = { ...remoteConfig, ...parsed.remoteConfig };
        }
      }
      const rraw = localStorage.getItem(REMOTE_KEY);
      if (rraw && !remoteConfig.url) {
        remoteConfig = { ...remoteConfig, ...JSON.parse(rraw) };
      }
    } catch (_) {}
    $('remote-url-input').value = remoteConfig.url || '';
    $('remote-token-input').value = remoteConfig.token || '';
    $('preview-port-input').value = String(remoteConfig.previewPort || 3000);
    applyThemeDom();
  }

  function persistSettings() {
    const payload = { ...settings, remoteConfig };
    storageSet(SETTINGS_KEY, JSON.stringify(payload));
    try { localStorage.setItem(REMOTE_KEY, JSON.stringify(remoteConfig)); } catch (_) {}
  }

  function loadLocalWorkspace() {
    try {
      const raw = storageGet(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          localFiles = parsed;
        }
      }
    } catch (_) {}
    if (Object.keys(localFiles).length === 0) {
      localFiles = { ...DEFAULT_FILES };
      storageSet(STORAGE_KEY, JSON.stringify(localFiles));
    }
    openTabs = Object.keys(localFiles).slice(0, 3);
    activeFile = localFiles['index.html'] ? 'index.html' : Object.keys(localFiles)[0];
  }

  function currentFileMap() {
    return mode === 'remote' ? remoteFileCache : localFiles;
  }

  function normalizeBaseUrl(url) {
    return String(url || '').trim().replace(/\/+$/, '');
  }

  // Native Android HTTP bridge fallback avoids https->http mixed-content blocks on VPS IP connections
  async function remoteApi(method, path, bodyObj = null) {
    const base = normalizeBaseUrl(remoteConfig.url);
    const fullUrl = `${base}${path}`;
    const bodyStr = bodyObj !== null ? JSON.stringify(bodyObj) : '';

    if (hasAndroidBridge() && typeof window.AndroidBridge.remoteRequest === 'function') {
      const respStr = window.AndroidBridge.remoteRequest(method, fullUrl, remoteConfig.token, bodyStr);
      const parsed = JSON.parse(respStr || '{}');
      if (parsed.error && !parsed.status) throw new Error(parsed.error);
      let data = {};
      try { data = parsed.body ? JSON.parse(parsed.body) : {}; } catch (_) { data = { raw: parsed.body }; }
      if (parsed.status < 200 || parsed.status >= 300) {
        throw new Error(data.error || `HTTP ${parsed.status}`);
      }
      return data;
    }

    const opts = {
      method,
      headers: {
        'Authorization': `Bearer ${remoteConfig.token}`,
        ...(bodyObj !== null ? { 'Content-Type': 'application/json' } : {})
      }
    };
    if (bodyObj !== null) opts.body = bodyStr;
    const res = await fetch(fullUrl, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function wsUrlFor(pathWithQuery) {
    const base = normalizeBaseUrl(remoteConfig.url);
    const wsBase = base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    return `${wsBase}${pathWithQuery}`;
  }

  function applyThemeDom() {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', settings.theme === 'dark' ? '#181818' : '#f3f3f3');
    const st = $('status-theme');
    if (st) st.textContent = settings.theme === 'dark' ? 'Dark+' : 'Light+';
    if (monacoRef) monacoRef.editor.setTheme(settings.theme === 'dark' ? 'vs-dark' : 'vs');
    if (hasAndroidBridge() && window.AndroidBridge.setSystemBarTheme) {
      try { window.AndroidBridge.setSystemBarTheme(settings.theme === 'dark'); } catch (_) {}
    }
  }

  function applyEditorOptions() {
    if (!editor) return;
    editor.updateOptions({
      fontSize: settings.fontSize,
      wordWrap: settings.wordWrap ? 'on' : 'off',
      minimap: { enabled: settings.minimap },
      tabSize: settings.tabSize,
      lineNumbers: settings.lineNumbers ? 'on' : 'off'
    });
  }

  function setFocusMode(target) {
    focusTarget = target;
    $('key-strip-editor').classList.toggle('hidden', target !== 'editor');
    $('key-strip-terminal').classList.toggle('hidden', target !== 'terminal');
  }

  function updateModeUI() {
    const isRemote = mode === 'remote';
    const pill = $('mode-pill');
    pill.textContent = isRemote ? 'REMOTE' : 'LOCAL';
    pill.className = 'mode-pill ' + (isRemote ? 'remote' : 'local');
    $('status-remote').textContent = isRemote ? `Remote · ${remoteInfo?.arch || 'linux'}` : 'Local Mode';
    $('explorer-title').textContent = isRemote ? 'REMOTE SERVER' : 'LOCAL WORKSPACE';
    $('search-title').textContent = isRemote ? 'SEARCH (SERVER)' : 'SEARCH';
    $('btn-new-folder').classList.toggle('hidden', !isRemote);
    $('btn-refresh-tree').classList.toggle('hidden', !isRemote);
    $('btn-import-file').classList.toggle('hidden', isRemote);
    $('btn-remote-disconnect').classList.toggle('hidden', !isRemote);
    $('port-bar').classList.toggle('hidden', !isRemote);
  }

  function disposeAllModels() {
    Object.values(models).forEach((m) => { if (m && !m.isDisposed()) m.dispose(); });
    models = {};
  }

  function getOrCreateModel(name, content) {
    if (!monacoRef) return null;
    if (models[name] && !models[name].isDisposed()) return models[name];
    const lang = detectLanguage(name);
    const uri = monacoRef.Uri.parse(`inmemory://codetab/${mode}/${encodeURIComponent(name)}`);
    const existing = monacoRef.editor.getModel(uri);
    const model = existing || monacoRef.editor.createModel(content ?? '', lang, uri);
    model.onDidChangeContent(() => {
      currentFileMap()[name] = model.getValue();
      dirtyFiles.add(name);
      renderTabs();
      renderFileList();
      scheduleSave(name);
    });
    models[name] = model;
    return model;
  }

  async function saveFile(name) {
    if (!name) return;
    const map = currentFileMap();
    if (!(name in map)) return;
    $('status-save').textContent = 'Saving…';
    if (mode === 'remote') {
      try {
        await remoteApi('PUT', '/api/file', { path: name, content: map[name] });
        dirtyFiles.delete(name);
        $('status-save').textContent = 'Saved on server';
      } catch (err) {
        $('status-save').textContent = 'Save error';
        showToast('Save failed: ' + err.message);
      }
    } else {
      storageSet(STORAGE_KEY, JSON.stringify(localFiles));
      dirtyFiles.delete(name);
      $('status-save').textContent = 'Saved';
    }
    renderTabs();
    renderFileList();
  }

  function scheduleSave(name) {
    $('status-save').textContent = 'Unsaved';
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveFile(name), mode === 'remote' ? 900 : 450);
  }

  async function openFile(name, lineNumber = null) {
    const map = currentFileMap();
    if (mode === 'remote' && !(name in map)) {
      try {
        const res = await remoteApi('GET', `/api/file?path=${encodeURIComponent(name)}`);
        remoteFileCache[name] = res.content ?? '';
      } catch (err) {
        showToast('Open failed: ' + err.message);
        return;
      }
    }
    if (!(name in map)) return;
    if (!openTabs.includes(name)) openTabs.push(name);
    activeFile = name;
    $('header-active-file').textContent = name.split('/').pop() || name;

    if (editor && monacoRef) {
      const model = getOrCreateModel(name, map[name]);
      editor.setModel(model);
      $('status-lang').textContent = model.getLanguageId();
      if (lineNumber) {
        editor.revealLineInCenter(lineNumber);
        editor.setPosition({ lineNumber, column: 1 });
      }
      updateCursorStatus();
    }
    renderTabs();
    renderFileList();
    if (window.innerWidth <= 900) closeSidebar();
  }

  function closeTab(name) {
    const idx = openTabs.indexOf(name);
    if (idx === -1) return;
    openTabs.splice(idx, 1);
    if (activeFile === name) {
      const next = openTabs[idx] || openTabs[idx - 1] || null;
      if (next) {
        openFile(next);
      } else {
        activeFile = null;
        $('header-active-file').textContent = 'No file open';
        if (editor) editor.setModel(null);
      }
    }
    renderTabs();
  }

  async function deletePath(path) {
    if (mode === 'remote') {
      try {
        await remoteApi('DELETE', `/api/file?path=${encodeURIComponent(path)}`);
        delete remoteFileCache[path];
        dirtyFiles.delete(path);
        if (models[path] && !models[path].isDisposed()) { models[path].dispose(); delete models[path]; }
        openTabs = openTabs.filter((t) => t !== path && !t.startsWith(path + '/'));
        if (activeFile === path) activeFile = openTabs[0] || null;
        if (activeFile) openFile(activeFile); else if (editor) editor.setModel(null);
        await refreshRemoteTree();
        renderTabs();
        showToast(`Deleted ${path}`);
      } catch (err) {
        showToast('Delete failed: ' + err.message);
      }
      return;
    }

    if (Object.keys(localFiles).length <= 1) {
      showToast('Keep at least one file locally');
      return;
    }
    delete localFiles[path];
    dirtyFiles.delete(path);
    if (models[path] && !models[path].isDisposed()) { models[path].dispose(); delete models[path]; }
    openTabs = openTabs.filter((t) => t !== path);
    storageSet(STORAGE_KEY, JSON.stringify(localFiles));
    if (activeFile === path) openFile(openTabs[0] || Object.keys(localFiles)[0]);
    renderFileList();
    renderTabs();
    showToast(`Deleted ${path}`);
  }

  function renderFileList() {
    const container = $('file-list');
    container.innerHTML = '';

    if (mode === 'remote') {
      if (!remoteTree.length) {
        container.innerHTML = '<p class="muted-hint">Workspace is empty. Tap + to create a file or open the Terminal.</p>';
        return;
      }
      renderRemoteNodes(remoteTree, container);
      return;
    }

    const sorted = Object.keys(localFiles).sort((a, b) => a.localeCompare(b));
    for (const name of sorted) {
      container.appendChild(makeFileRow(name, name));
    }
  }

  function makeFileRow(fullPath, displayName) {
    const row = document.createElement('div');
    row.className = 'file-row' + (fullPath === activeFile ? ' active' : '');
    const ext = getExt(displayName);

    const badge = document.createElement('span');
    badge.className = `file-ext-badge ${badgeClass(ext)}`;
    badge.textContent = badgeText(ext);

    const label = document.createElement('span');
    label.className = 'file-name';
    label.textContent = displayName;

    row.append(badge, label);
    if (dirtyFiles.has(fullPath)) {
      const dot = document.createElement('span');
      dot.className = 'file-dirty';
      row.appendChild(dot);
    }
    const del = document.createElement('button');
    del.className = 'file-del-btn';
    del.title = `Delete ${displayName}`;
    del.textContent = '×';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      openConfirmModal(`Delete "${displayName}"?`, `Removes ${fullPath}.`, () => deletePath(fullPath));
    });
    row.appendChild(del);
    row.addEventListener('click', () => openFile(fullPath));
    return row;
  }

  function renderRemoteNodes(nodes, parentEl) {
    nodes.forEach((node) => {
      if (node.isDir) {
        const isOpen = expandedFolders.has(node.path);
        const row = document.createElement('div');
        row.className = 'tree-folder-row';
        row.innerHTML = `<span class="tree-chevron">${isOpen ? '▾' : '▸'}</span><span class="tree-folder-icon">📁</span><span class="file-name">${escapeHtml(node.name)}</span>`;
        row.addEventListener('click', async () => {
          if (expandedFolders.has(node.path)) {
            expandedFolders.delete(node.path);
            renderFileList();
          } else {
            expandedFolders.add(node.path);
            if (!node.children) {
              try {
                const res = await remoteApi('GET', `/api/tree?path=${encodeURIComponent(node.path)}&depth=1`);
                node.children = res.nodes || [];
              } catch (err) {
                showToast('Folder load failed: ' + err.message);
              }
            }
            renderFileList();
          }
        });
        parentEl.appendChild(row);
        if (isOpen && node.children) {
          const kids = document.createElement('div');
          kids.className = 'tree-children';
          renderRemoteNodes(node.children, kids);
          parentEl.appendChild(kids);
        }
      } else {
        parentEl.appendChild(makeFileRow(node.path, node.name));
      }
    });
  }

  function renderTabs() {
    const bar = $('tabs-bar');
    bar.innerHTML = '';
    for (const name of openTabs) {
      const tab = document.createElement('button');
      tab.className = 'editor-tab' + (name === activeFile ? ' active' : '');
      const text = document.createElement('span');
      text.textContent = name.split('/').pop() || name;
      tab.title = name;
      tab.appendChild(text);
      if (dirtyFiles.has(name)) {
        const dot = document.createElement('span');
        dot.className = 'file-dirty';
        tab.appendChild(dot);
      }
      const close = document.createElement('span');
      close.className = 'tab-close';
      close.textContent = '×';
      close.addEventListener('click', (e) => { e.stopPropagation(); closeTab(name); });
      tab.appendChild(close);
      tab.addEventListener('click', () => openFile(name));
      bar.appendChild(tab);
    }
  }

  function updateCursorStatus() {
    if (!editor) return;
    const pos = editor.getPosition();
    if (pos) $('status-pos').textContent = `Ln ${pos.lineNumber}, Col ${pos.column}`;
  }

  function toggleSidebar(forceOpen) {
    const sidebar = $('sidebar');
    const backdrop = $('sidebar-backdrop');
    const isCollapsed = sidebar.classList.contains('collapsed');
    const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : isCollapsed;
    if (shouldOpen) {
      sidebar.classList.remove('collapsed');
      if (window.innerWidth <= 900) backdrop.classList.remove('hidden');
    } else {
      sidebar.classList.add('collapsed');
      backdrop.classList.add('hidden');
    }
    setTimeout(() => { editor && editor.layout(); fitTerminal(); }, 200);
  }

  function closeSidebar() { toggleSidebar(false); }

  function switchSidePanel(panelName) {
    document.querySelectorAll('.activity-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.panel === panelName);
    });
    ['explorer', 'search', 'git', 'remote', 'info'].forEach((p) => {
      $(`panel-${p}`).classList.toggle('hidden', p !== panelName);
    });
    if ($('sidebar').classList.contains('collapsed')) toggleSidebar(true);
    if (panelName === 'search') setTimeout(() => $('search-input').focus(), 60);
    if (panelName === 'git' && mode === 'remote') refreshGitPanel();
  }

  // Remote Connection
  async function connectRemoteServer() {
    const url = normalizeBaseUrl($('remote-url-input').value);
    const token = $('remote-token-input').value.trim();
    if (!url || !token) {
      showToast('Enter Server URL and Auth Token');
      return;
    }
    remoteConfig.url = url;
    remoteConfig.token = token;
    persistSettings();

    const card = $('remote-status-card');
    card.className = 'status-card';
    card.classList.remove('hidden');
    card.textContent = 'Connecting to server…';

    try {
      const info = await remoteApi('GET', '/api/ping');
      remoteInfo = info;
      mode = 'remote';
      remoteFileCache = {};
      dirtyFiles.clear();
      openTabs = [];
      activeFile = null;
      disposeAllModels();
      if (editor) editor.setModel(null);
      $('header-active-file').textContent = 'Connected';

      const toolsHtml = Object.entries(info.tools || {})
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => `<span class="tool-chip">${escapeHtml(k)}: ${escapeHtml(String(v).split(' ').slice(-1)[0])}</span>`)
        .join('');
      card.innerHTML = `<div><strong>Connected</strong> · ${escapeHtml(info.os)}/${escapeHtml(info.arch)}</div>
        <div style="color:var(--text-muted);font-family:var(--font-mono);font-size:11px;margin-top:2px;">${escapeHtml(info.root)}</div>
        <div class="tool-grid">${toolsHtml || '<span class="tool-chip">Shell ready</span>'}</div>`;

      updateModeUI();
      await refreshRemoteTree();
      renderTabs();
      showToast('Connected to Remote Linux Server!');
      openTerminal(true);
      switchSidePanel('explorer');
    } catch (err) {
      card.className = 'status-card error';
      card.textContent = `Connection failed: ${err.message}`;
      showToast('Connection failed');
    }
  }

  function disconnectRemoteServer() {
    disconnectTerminal();
    mode = 'local';
    remoteInfo = null;
    remoteTree = [];
    remoteFileCache = {};
    dirtyFiles.clear();
    disposeAllModels();
    openTabs = Object.keys(localFiles).slice(0, 3);
    activeFile = localFiles['index.html'] ? 'index.html' : Object.keys(localFiles)[0];
    updateModeUI();
    renderFileList();
    renderTabs();
    if (activeFile) openFile(activeFile);
    $('remote-status-card').classList.add('hidden');
    showToast('Switched to Local Offline Mode');
  }

  async function refreshRemoteTree() {
    if (mode !== 'remote') return;
    try {
      const res = await remoteApi('GET', '/api/tree?depth=2');
      remoteTree = res.nodes || [];
      renderFileList();
    } catch (err) {
      showToast('Tree error: ' + err.message);
    }
  }

  // Search (uses server ripgrep in Remote mode)
  let searchTimer = null;
  function handleSearchInput(query) {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runWorkspaceSearch(query), mode === 'remote' ? 280 : 60);
  }

  async function runWorkspaceSearch(query) {
    const results = $('search-results');
    const q = query.trim();
    if (q.length < 2) {
      results.innerHTML = '<p class="muted-hint">Type at least 2 characters to search.</p>';
      return;
    }
    results.innerHTML = '<p class="muted-hint">Searching…</p>';
    let hits = [];
    if (mode === 'remote') {
      try {
        const res = await remoteApi('GET', `/api/search?q=${encodeURIComponent(q)}`);
        hits = res.hits || [];
      } catch (err) {
        results.innerHTML = `<p class="muted-hint" style="color:var(--danger);">${escapeHtml(err.message)}</p>`;
        return;
      }
    } else {
      const lower = q.toLowerCase();
      for (const [name, content] of Object.entries(localFiles)) {
        content.split('\n').forEach((line, idx) => {
          if (line.toLowerCase().includes(lower)) hits.push({ path: name, line: idx + 1, text: line.trim() });
        });
      }
    }
    results.innerHTML = '';
    if (!hits.length) {
      results.innerHTML = '<p class="muted-hint">No matches found.</p>';
      return;
    }
    hits.slice(0, 100).forEach((hit) => {
      const div = document.createElement('div');
      div.className = 'search-hit';
      div.innerHTML = `<div class="search-hit-file">${escapeHtml(hit.path)} : ${hit.line}</div><div class="search-hit-line">${escapeHtml(hit.text || '(empty)')}</div>`;
      div.addEventListener('click', () => openFile(hit.path, hit.line));
      results.appendChild(div);
    });
  }

  // Git Source Control Panel
  async function refreshGitPanel() {
    const body = $('git-body');
    if (mode !== 'remote') {
      body.innerHTML = '<p class="muted-hint">Connect to your Linux server to use Git status, diffs, commits, push &amp; pull.</p>';
      return;
    }
    body.innerHTML = '<p class="muted-hint">Loading Git status…</p>';
    try {
      const st = await remoteApi('GET', '/api/git/status');
      if (!st.isRepo) {
        body.innerHTML = `<p class="muted-hint">${escapeHtml(st.error || 'No Git repository in workspace root.')}</p>`;
        return;
      }
      body.innerHTML = '';
      const bar = document.createElement('div');
      bar.className = 'git-branch-bar';
      bar.innerHTML = `<span>⎇ ${escapeHtml(st.branch)}</span><div style="display:flex;gap:4px;"><button id="git-pull-btn" class="mini-pill-btn">Pull</button><button id="git-push-btn" class="mini-pill-btn">Push</button></div>`;
      body.appendChild(bar);

      const msg = document.createElement('textarea');
      msg.className = 'git-commit-input';
      msg.placeholder = 'Commit message…';
      body.appendChild(msg);

      const btnRow = document.createElement('div');
      btnRow.className = 'remote-btn-row';
      const stageAll = document.createElement('button');
      stageAll.className = 'pill-btn';
      stageAll.textContent = 'Stage All';
      stageAll.onclick = async () => {
        try { await remoteApi('POST', '/api/git/stage', { path: '' }); refreshGitPanel(); }
        catch (e) { showToast(e.message); }
      };
      const commitBtn = document.createElement('button');
      commitBtn.className = 'pill-btn primary flex-1';
      commitBtn.textContent = 'Commit';
      commitBtn.onclick = async () => {
        if (!msg.value.trim()) { showToast('Enter a commit message'); return; }
        try {
          await remoteApi('POST', '/api/git/commit', { message: msg.value.trim() });
          showToast('Committed!');
          refreshGitPanel();
        } catch (e) { showToast(e.message); }
      };
      btnRow.append(stageAll, commitBtn);
      body.appendChild(btnRow);

      const files = st.files || [];
      if (!files.length) {
        const clean = document.createElement('p');
        clean.className = 'muted-hint';
        clean.textContent = 'Working tree clean.';
        body.appendChild(clean);
      } else {
        files.forEach((f) => {
          const row = document.createElement('div');
          row.className = 'git-file-row';
          const badge = document.createElement('span');
          badge.className = 'git-badge ' + (f.staged ? 'staged' : f.status === 'U' ? 'untracked' : '');
          badge.textContent = f.status;
          const name = document.createElement('span');
          name.className = 'file-name';
          name.textContent = f.path;
          const toggle = document.createElement('button');
          toggle.className = 'git-stage-btn';
          toggle.textContent = f.staged ? '−' : '+';
          toggle.title = f.staged ? 'Unstage' : 'Stage';
          toggle.onclick = async (e) => {
            e.stopPropagation();
            try {
              await remoteApi('POST', f.staged ? '/api/git/unstage' : '/api/git/stage', { path: f.path });
              refreshGitPanel();
            } catch (err) { showToast(err.message); }
          };
          row.append(badge, name, toggle);
          row.onclick = () => showGitDiff(f.path, f.staged);
          body.appendChild(row);
        });
      }

      $('git-pull-btn').onclick = async () => {
        showToast('Pulling…');
        try { await remoteApi('POST', '/api/git/pull', {}); showToast('Pulled'); refreshGitPanel(); refreshRemoteTree(); }
        catch (e) { showToast(e.message); }
      };
      $('git-push-btn').onclick = async () => {
        showToast('Pushing…');
        try { await remoteApi('POST', '/api/git/push', {}); showToast('Pushed'); refreshGitPanel(); }
        catch (e) { showToast(e.message); }
      };
    } catch (err) {
      body.innerHTML = `<p class="muted-hint" style="color:var(--danger);">${escapeHtml(err.message)}</p>`;
    }
  }

  async function showGitDiff(path, staged) {
    try {
      const res = await remoteApi('GET', `/api/git/diff?path=${encodeURIComponent(path)}&staged=${staged ? '1' : '0'}`);
      const diff = res.diff || '(No diff — file may be untracked)';
      openModal(`Diff · ${path}`, (body) => {
        const pre = document.createElement('div');
        pre.className = 'diff-view';
        pre.innerHTML = diff.split('\n').map((line) => {
          const esc = escapeHtml(line);
          if (line.startsWith('+') && !line.startsWith('+++')) return `<span class="diff-add">${esc}</span>`;
          if (line.startsWith('-') && !line.startsWith('---')) return `<span class="diff-del">${esc}</span>`;
          if (line.startsWith('@@')) return `<span class="diff-hunk">${esc}</span>`;
          return esc;
        }).join('\n');
        body.appendChild(pre);
      });
    } catch (err) {
      showToast(err.message);
    }
  }

  // Integrated xterm.js PTY Terminal
  function ensureXterm() {
    if (term) return true;
    if (typeof window.Terminal !== 'function') {
      showToast('xterm.js failed to load');
      return false;
    }
    term = new window.Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'JetBrains Mono, Fira Code, ui-monospace, Menlo, Consolas, monospace',
      theme: {
        background: '#0d1117',
        foreground: '#e6edf3',
        cursor: '#58a6ff',
        selectionBackground: 'rgba(56,139,253,0.35)'
      }
    });
    if (window.FitAddon && window.FitAddon.FitAddon) {
      fitAddon = new window.FitAddon.FitAddon();
      term.loadAddon(fitAddon);
    }
    term.open($('xterm-container'));
    term.onData((data) => {
      if (termWS && termWS.readyState === WebSocket.OPEN) {
        termWS.send(data);
      }
    });
    term.textarea?.addEventListener('focus', () => setFocusMode('terminal'));
    $('xterm-container').addEventListener('pointerdown', () => {
      setFocusMode('terminal');
      term.focus();
    });
    return true;
  }

  function fitTerminal() {
    if (!fitAddon || $('terminal-panel').classList.contains('hidden')) return;
    try {
      fitAddon.fit();
      if (termWS && termWS.readyState === WebSocket.OPEN && term) {
        termWS.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
      }
    } catch (_) {}
  }

  function setTermStatus(state, label) {
    $('term-status-dot').className = 'dot ' + state;
    $('term-status-label').textContent = `TERMINAL · ${label}`;
  }

  function disconnectTerminal() {
    if (termWS) {
      try { termWS.close(); } catch (_) {}
      termWS = null;
    }
    termConnected = false;
    setTermStatus('offline', 'Disconnected');
  }

  function connectTerminal() {
    if (!ensureXterm()) return;
    if (mode !== 'remote') {
      term.writeln('\x1b[33mConnect to your Linux server (Server icon on left) to open a real bash PTY terminal.\x1b[0m');
      setTermStatus('offline', 'Local Mode (no server)');
      return;
    }
    disconnectTerminal();
    setTermStatus('connecting', 'Connecting…');
    fitTerminal();
    const cols = term.cols || 80;
    const rows = term.rows || 24;
    const url = wsUrlFor(`/ws/terminal?token=${encodeURIComponent(remoteConfig.token)}&cols=${cols}&rows=${rows}`);
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    termWS = ws;

    ws.onopen = () => {
      termConnected = true;
      setTermStatus('online', 'Connected (bash)');
      term.writeln('\x1b[32mConnected to remote Linux PTY.\x1b[0m');
      fitTerminal();
      term.focus();
      setFocusMode('terminal');
    };
    ws.onmessage = (evt) => {
      if (evt.data instanceof ArrayBuffer) {
        term.write(new Uint8Array(evt.data));
      } else {
        term.write(String(evt.data));
      }
    };
    ws.onerror = () => {
      setTermStatus('offline', 'Error');
      term.writeln('\r\n\x1b[31mWebSocket error — check Server URL, Token, and firewall port.\x1b[0m');
    };
    ws.onclose = () => {
      termConnected = false;
      setTermStatus('offline', 'Closed');
    };
  }

  function openTerminal(autoConnect = false) {
    $('terminal-panel').classList.remove('hidden');
    if (ensureXterm()) {
      setTimeout(() => {
        fitTerminal();
        editor && editor.layout();
        if (autoConnect && !termConnected && mode === 'remote') connectTerminal();
        else if (!termConnected && mode === 'local') {
          setTermStatus('offline', 'Local Mode');
        }
      }, 60);
    }
  }

  function toggleTerminal() {
    const panel = $('terminal-panel');
    if (panel.classList.contains('hidden')) {
      openTerminal(true);
    } else {
      panel.classList.add('hidden');
      setFocusMode('editor');
      setTimeout(() => editor && editor.layout(), 60);
    }
  }

  function sendToTerminal(str) {
    if (termWS && termWS.readyState === WebSocket.OPEN) {
      termWS.send(str);
    } else if (mode === 'remote') {
      connectTerminal();
      setTimeout(() => { if (termWS && termWS.readyState === WebSocket.OPEN) termWS.send(str); }, 700);
    } else {
      showToast('Connect to your Linux server first');
    }
  }

  // Live Preview (Offline HTML/CSS/JS OR Remote Port Proxy)
  function buildLocalPreviewHtml() {
    const consoleBridge = `<script>(function(){const send=(l,a)=>{try{parent.postMessage({source:'codetab-preview',level:l,msg:Array.from(a).map(x=>typeof x==='object'?JSON.stringify(x):String(x)).join(' ')},'*')}catch(_){}};['log','warn','error','info'].forEach(k=>{const o=console[k];console[k]=function(){send(k,arguments);o.apply(console,arguments)}});window.addEventListener('error',e=>send('error',[e.message]));})();<\/script>`;
    const htmlEntry = activeFile && getExt(activeFile) === 'html' ? activeFile : (localFiles['index.html'] ? 'index.html' : null);
    if (htmlEntry) {
      let html = localFiles[htmlEntry];
      html = html.replace(/<link[^>]+href=["']([^"']+\.css)["'][^>]*>/gi, (m, h) => {
        const c = h.replace(/^\.\//, '');
        return c in localFiles ? `<style>${localFiles[c]}</style>` : m;
      });
      html = html.replace(/<script[^>]+src=["']([^"']+\.js)["'][^>]*>\s*<\/script>/gi, (m, s) => {
        const c = s.replace(/^\.\//, '');
        return c in localFiles ? `<script>${localFiles[c]}<\/script>` : m;
      });
      return html.includes('<head>') ? html.replace('<head>', `<head>${consoleBridge}`) : consoleBridge + html;
    }
    if (activeFile && ['js', 'mjs'].includes(getExt(activeFile))) {
      return `<!DOCTYPE html><html><head><meta charset="utf-8">${consoleBridge}</head><body><script>${localFiles[activeFile]}<\/script></body></html>`;
    }
    return `<!DOCTYPE html><html><body style="font-family:system-ui;padding:24px;background:#181818;color:#d4d4d4;"><h3>Preview</h3><p>Open an HTML or JS file to preview locally, or connect to your Linux server.</p></body></html>`;
  }

  function openPortPreview() {
    if (mode !== 'remote') return;
    const port = parseInt($('preview-port-input').value, 10) || 3000;
    remoteConfig.previewPort = port;
    persistSettings();
    previewIsPort = true;
    $('preview-pane').classList.remove('hidden');
    setPreviewTab('preview');
    const url = `${normalizeBaseUrl(remoteConfig.url)}/preview/${port}/?token=${encodeURIComponent(remoteConfig.token)}`;
    $('preview-iframe').removeAttribute('srcdoc');
    $('preview-iframe').src = url;
    setTimeout(() => editor && editor.layout(), 80);
  }

  function runActiveFileOrPreview() {
    if (mode === 'remote' && activeFile) {
      const ext = getExt(activeFile);
      const q = JSON.stringify(activeFile);
      if (['js', 'mjs', 'cjs'].includes(ext)) {
        openTerminal(true);
        setTimeout(() => sendToTerminal(`node ${q}\r`), 250);
        return;
      }
      if (ext === 'ts') {
        openTerminal(true);
        setTimeout(() => sendToTerminal(`npx tsx ${q}\r`), 250);
        return;
      }
      if (ext === 'py') {
        openTerminal(true);
        setTimeout(() => sendToTerminal(`python3 ${q}\r`), 250);
        return;
      }
      if (ext === 'go') {
        openTerminal(true);
        setTimeout(() => sendToTerminal(`go run ${q}\r`), 250);
        return;
      }
      if (ext === 'sh') {
        openTerminal(true);
        setTimeout(() => sendToTerminal(`bash ${q}\r`), 250);
        return;
      }
      openPortPreview();
      return;
    }
    previewIsPort = false;
    consoleLogs = [];
    renderConsoleLogs();
    $('preview-pane').classList.remove('hidden');
    setPreviewTab(previewMode);
    $('preview-iframe').removeAttribute('src');
    $('preview-iframe').srcdoc = buildLocalPreviewHtml();
    setTimeout(() => editor && editor.layout(), 80);
  }

  function renderConsoleLogs() {
    const out = $('console-output');
    const badge = $('console-badge');
    if (!consoleLogs.length) {
      out.innerHTML = '<div class="muted-hint">Console output appears here when your code runs.</div>';
      badge.classList.add('hidden');
      return;
    }
    badge.textContent = String(consoleLogs.length);
    badge.classList.remove('hidden');
    out.innerHTML = '';
    consoleLogs.forEach((entry) => {
      const div = document.createElement('div');
      div.className = 'log-entry' + (entry.level === 'warn' ? ' log-warn' : entry.level === 'error' ? ' log-error' : '');
      div.textContent = entry.msg;
      out.appendChild(div);
    });
    out.scrollTop = out.scrollHeight;
  }

  function setPreviewTab(m) {
    previewMode = m;
    $('tab-preview-view').classList.toggle('active', m === 'preview');
    $('tab-console-view').classList.toggle('active', m === 'console');
    $('preview-iframe').classList.toggle('hidden', m !== 'preview');
    $('console-output').classList.toggle('hidden', m !== 'console');
  }

  window.addEventListener('message', (e) => {
    if (e.data && e.data.source === 'codetab-preview') {
      consoleLogs.push({ level: e.data.level || 'log', msg: e.data.msg || '' });
      renderConsoleLogs();
    }
  });

  // Modals
  function openModal(title, renderFn) {
    $('modal-title').textContent = title;
    const body = $('modal-body');
    body.innerHTML = '';
    renderFn(body, closeModal);
    $('modal-overlay').classList.remove('hidden');
  }
  function closeModal() { $('modal-overlay').classList.add('hidden'); }

  function openConfirmModal(title, msg, onConfirm) {
    openModal(title, (body, close) => {
      const p = document.createElement('p');
      p.style.cssText = 'margin:0 0 12px;color:var(--text-muted);';
      p.textContent = msg;
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';
      const cancel = document.createElement('button');
      cancel.className = 'pill-btn';
      cancel.textContent = 'Cancel';
      cancel.onclick = close;
      const ok = document.createElement('button');
      ok.className = 'pill-btn primary';
      ok.style.cssText = 'background:var(--danger);border-color:var(--danger);';
      ok.textContent = 'Delete';
      ok.onclick = () => { close(); onConfirm(); };
      row.append(cancel, ok);
      body.append(p, row);
    });
  }

  function openNewFileModal() {
    openModal(mode === 'remote' ? 'New Server File' : 'New File', (body, close) => {
      const input = document.createElement('input');
      input.className = 'modal-input';
      input.placeholder = mode === 'remote' ? 'e.g. src/index.js, server.py' : 'e.g. script.js, notes.md';
      const btn = document.createElement('button');
      btn.className = 'pill-btn primary';
      btn.textContent = 'Create';
      const submit = async () => {
        const name = input.value.trim().replace(/^\/+/, '');
        if (!name) return;
        if (mode === 'remote') {
          try {
            await remoteApi('PUT', '/api/file', { path: name, content: '' });
            remoteFileCache[name] = '';
            await refreshRemoteTree();
            await openFile(name);
            close();
          } catch (err) { showToast(err.message); }
        } else {
          if (name in localFiles) { showToast('File exists'); return; }
          localFiles[name] = '';
          storageSet(STORAGE_KEY, JSON.stringify(localFiles));
          openFile(name);
          close();
        }
      };
      btn.onclick = submit;
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      body.append(input, btn);
      setTimeout(() => input.focus(), 50);
    });
  }

  function openNewFolderModal() {
    openModal('New Server Folder', (body, close) => {
      const input = document.createElement('input');
      input.className = 'modal-input';
      input.placeholder = 'e.g. src/components';
      const btn = document.createElement('button');
      btn.className = 'pill-btn primary';
      btn.textContent = 'Create Folder';
      const submit = async () => {
        const p = input.value.trim().replace(/^\/+/, '');
        if (!p) return;
        try {
          await remoteApi('POST', '/api/mkdir', { path: p });
          await refreshRemoteTree();
          close();
          showToast(`Created folder ${p}`);
        } catch (err) { showToast(err.message); }
      };
      btn.onclick = submit;
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      body.append(input, btn);
      setTimeout(() => input.focus(), 50);
    });
  }

  function flattenTree(nodes, out = []) {
    (nodes || []).forEach((n) => {
      if (n.isDir) flattenTree(n.children, out);
      else out.push(n.path);
    });
    return out;
  }

  function openQuickOpenModal() {
    const names = mode === 'remote'
      ? Array.from(new Set([...Object.keys(remoteFileCache), ...flattenTree(remoteTree)]))
      : Object.keys(localFiles);
    openModal('Quick Open File', (body, close) => {
      const input = document.createElement('input');
      input.className = 'modal-input';
      input.placeholder = 'Type file name…';
      const list = document.createElement('div');
      const render = (q) => {
        list.innerHTML = '';
        names.filter((n) => n.toLowerCase().includes(q.toLowerCase())).sort().slice(0, 60).forEach((name) => {
          const btn = document.createElement('button');
          btn.className = 'modal-list-item';
          btn.innerHTML = `<span>${escapeHtml(name)}</span><span class="modal-list-meta">${escapeHtml(detectLanguage(name))}</span>`;
          btn.onclick = () => { close(); openFile(name); };
          list.appendChild(btn);
        });
      };
      input.addEventListener('input', () => render(input.value));
      render('');
      body.append(input, list);
      setTimeout(() => input.focus(), 50);
    });
  }

  function openCommandPaletteModal() {
    const cmds = [
      { label: 'Connect to Remote Linux Server', key: '', run: () => switchSidePanel('remote') },
      { label: 'Toggle Terminal', key: 'Ctrl+`', run: toggleTerminal },
      { label: 'Open Live Port Preview (Server)', key: '', run: () => { if (mode === 'remote') openPortPreview(); else switchSidePanel('remote'); } },
      { label: 'Source Control (Git)', key: '', run: () => switchSidePanel('git') },
      { label: 'New File', key: '', run: openNewFileModal },
      { label: 'Save Active File', key: 'Ctrl+S', run: () => saveFile(activeFile) },
      { label: 'Run Active File / Preview', key: '', run: runActiveFileOrPreview },
      { label: 'Toggle Theme (Dark+ / Light+)', key: '', run: () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; applyThemeDom(); persistSettings(); } },
      { label: 'Toggle Word Wrap', key: '', run: () => { settings.wordWrap = !settings.wordWrap; applyEditorOptions(); persistSettings(); } },
      { label: 'Toggle Minimap', key: '', run: () => { settings.minimap = !settings.minimap; applyEditorOptions(); persistSettings(); } },
      { label: 'Find in File', key: 'Ctrl+F', run: () => editor && editor.getAction('actions.find').run() },
      { label: 'Editor Settings', key: '', run: openSettingsModal }
    ];
    openModal('Command Palette', (body, close) => {
      const input = document.createElement('input');
      input.className = 'modal-input';
      input.placeholder = 'Search commands…';
      const list = document.createElement('div');
      const render = (q) => {
        list.innerHTML = '';
        cmds.filter((c) => c.label.toLowerCase().includes(q.toLowerCase())).forEach((c) => {
          const btn = document.createElement('button');
          btn.className = 'modal-list-item';
          btn.innerHTML = `<span>${escapeHtml(c.label)}</span><span class="modal-list-meta">${escapeHtml(c.key)}</span>`;
          btn.onclick = () => { close(); c.run(); };
          list.appendChild(btn);
        });
      };
      input.addEventListener('input', () => render(input.value));
      render('');
      body.append(input, list);
      setTimeout(() => input.focus(), 50);
    });
  }

  function openLanguageModal() {
    if (!activeFile || !monacoRef || !editor) return;
    openModal(`Language · ${activeFile}`, (body, close) => {
      AVAILABLE_LANGS.forEach((lang) => {
        const btn = document.createElement('button');
        btn.className = 'modal-list-item';
        btn.textContent = lang;
        btn.onclick = () => {
          fileLangOverrides[activeFile] = lang;
          monacoRef.editor.setModelLanguage(editor.getModel(), lang);
          $('status-lang').textContent = lang;
          close();
        };
        body.appendChild(btn);
      });
    });
  }

  function openSettingsModal() {
    openModal('Editor Settings', (body) => {
      const addToggle = (label, get, toggle) => {
        const row = document.createElement('div');
        row.className = 'setting-row';
        row.innerHTML = `<span>${label}</span>`;
        const b = document.createElement('button');
        b.className = 'pill-btn';
        b.textContent = get();
        b.onclick = () => { toggle(); b.textContent = get(); applyEditorOptions(); applyThemeDom(); persistSettings(); };
        row.appendChild(b);
        body.appendChild(row);
      };
      addToggle('Theme', () => settings.theme === 'dark' ? 'Dark+' : 'Light+', () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; });
      const fontRow = document.createElement('div');
      fontRow.className = 'setting-row';
      fontRow.innerHTML = '<span>Font Size</span>';
      const st = document.createElement('div');
      st.className = 'stepper';
      const dec = document.createElement('button'); dec.className = 'pill-btn'; dec.textContent = '−';
      const val = document.createElement('span'); val.textContent = `${settings.fontSize}px`;
      const inc = document.createElement('button'); inc.className = 'pill-btn'; inc.textContent = '+';
      dec.onclick = () => { settings.fontSize = Math.max(11, settings.fontSize - 1); val.textContent = `${settings.fontSize}px`; applyEditorOptions(); persistSettings(); };
      inc.onclick = () => { settings.fontSize = Math.min(26, settings.fontSize + 1); val.textContent = `${settings.fontSize}px`; applyEditorOptions(); persistSettings(); };
      st.append(dec, val, inc);
      fontRow.appendChild(st);
      body.appendChild(fontRow);
      addToggle('Word Wrap', () => settings.wordWrap ? 'On' : 'Off', () => { settings.wordWrap = !settings.wordWrap; });
      addToggle('Minimap', () => settings.minimap ? 'On' : 'Off', () => { settings.minimap = !settings.minimap; });
      addToggle('Tab Size', () => `${settings.tabSize} spaces`, () => { settings.tabSize = settings.tabSize === 2 ? 4 : 2; });
    });
  }

  function triggerImportFile() {
    if (hasAndroidBridge() && window.AndroidBridge.openDeviceFile) { window.AndroidBridge.openDeviceFile(); return; }
    $('browser-file-input').click();
  }

  function triggerExportFile() {
    if (!activeFile) return;
    const content = currentFileMap()[activeFile] ?? '';
    if (hasAndroidBridge() && window.AndroidBridge.saveDeviceFile) { window.AndroidBridge.saveDeviceFile(activeFile.split('/').pop(), content); return; }
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = activeFile.split('/').pop();
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  window.onNativeFileOpened = (name, content) => {
    const safeName = name || `imported_${Date.now()}.txt`;
    localFiles[safeName] = content || '';
    if (mode !== 'local') disconnectRemoteServer();
    storageSet(STORAGE_KEY, JSON.stringify(localFiles));
    openFile(safeName);
    showToast(`Opened ${safeName}`);
  };
  window.onNativeToast = (msg) => showToast(msg);

  function bindKeyStrips() {
    $('key-strip-editor').querySelectorAll('.key-btn').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!editor) return;
        if (hasAndroidBridge() && window.AndroidBridge.hapticTick) { try { window.AndroidBridge.hapticTick(); } catch (_) {} }
        editor.focus();
        const insertText = btn.dataset.insert;
        if (typeof insertText === 'string') { editor.trigger('keyboard', 'type', { text: insertText }); return; }
        switch (btn.dataset.action) {
          case 'save': saveFile(activeFile); break;
          case 'undo': editor.trigger('keystrip', 'undo', null); break;
          case 'redo': editor.trigger('keystrip', 'redo', null); break;
          case 'tab': editor.trigger('keyboard', 'type', { text: ' '.repeat(settings.tabSize) }); break;
          case 'left': editor.trigger('keystrip', 'cursorLeft', null); break;
          case 'right': editor.trigger('keystrip', 'cursorRight', null); break;
          case 'up': editor.trigger('keystrip', 'cursorUp', null); break;
          case 'down': editor.trigger('keystrip', 'cursorDown', null); break;
          case 'find': editor.getAction('actions.find').run(); break;
          case 'comment': editor.getAction('editor.action.commentLine').run(); break;
          case 'esc': editor.trigger('keystrip', 'closeFindWidget', null); editor.trigger('keystrip', 'hideSuggestWidget', null); break;
        }
      });
    });

    $('key-strip-terminal').querySelectorAll('.key-btn').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (hasAndroidBridge() && window.AndroidBridge.hapticTick) { try { window.AndroidBridge.hapticTick(); } catch (_) {} }
        const raw = btn.dataset.termSend || '';
        const decoded = raw.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/\\r/g, '\r').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
        sendToTerminal(decoded);
        if (term) term.focus();
      });
    });
  }

  function bindUiEvents() {
    $('btn-toggle-sidebar').addEventListener('click', () => toggleSidebar());
    $('sidebar-backdrop').addEventListener('click', closeSidebar);
    $('mode-pill').addEventListener('click', () => switchSidePanel('remote'));
    $('status-remote').addEventListener('click', () => switchSidePanel('remote'));
    $('btn-new-file').addEventListener('click', openNewFileModal);
    $('btn-new-folder').addEventListener('click', openNewFolderModal);
    $('btn-refresh-tree').addEventListener('click', refreshRemoteTree);
    $('btn-import-file').addEventListener('click', triggerImportFile);
    $('btn-export-file').addEventListener('click', triggerExportFile);
    $('btn-quick-open').addEventListener('click', openQuickOpenModal);
    $('btn-toggle-terminal').addEventListener('click', toggleTerminal);
    $('btn-command-palette').addEventListener('click', openCommandPaletteModal);
    $('btn-settings').addEventListener('click', openSettingsModal);
    $('btn-run-preview').addEventListener('click', runActiveFileOrPreview);
    $('btn-refresh-preview').addEventListener('click', () => previewIsPort ? openPortPreview() : runActiveFileOrPreview());
    $('btn-open-port').addEventListener('click', openPortPreview);
    $('btn-close-preview').addEventListener('click', () => {
      $('preview-pane').classList.add('hidden');
      setTimeout(() => { editor && editor.layout(); fitTerminal(); }, 80);
    });
    $('tab-preview-view').addEventListener('click', () => setPreviewTab('preview'));
    $('tab-console-view').addEventListener('click', () => setPreviewTab('console'));
    $('btn-git-refresh').addEventListener('click', refreshGitPanel);
    $('btn-remote-connect').addEventListener('click', connectRemoteServer);
    $('btn-remote-disconnect').addEventListener('click', disconnectRemoteServer);
    $('btn-copy-install').addEventListener('click', async () => {
      const txt = $('install-cmd-text').textContent.trim();
      try { await navigator.clipboard.writeText(txt); showToast('Copied setup command'); }
      catch (_) { showToast('Copy manually from box'); }
    });
    $('btn-term-reconnect').addEventListener('click', connectTerminal);
    $('btn-term-clear').addEventListener('click', () => term && term.clear());
    $('btn-term-size').addEventListener('click', () => {
      termTall = !termTall;
      $('terminal-panel').classList.toggle('tall', termTall);
      $('btn-term-size').textContent = termTall ? 'Normal' : 'Tall';
      setTimeout(() => { editor && editor.layout(); fitTerminal(); }, 80);
    });
    $('btn-term-close').addEventListener('click', () => {
      $('terminal-panel').classList.add('hidden');
      setFocusMode('editor');
      setTimeout(() => editor && editor.layout(), 60);
    });
    $('status-lang').addEventListener('click', openLanguageModal);
    $('status-theme').addEventListener('click', () => {
      settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
      applyThemeDom();
      persistSettings();
    });
    $('modal-close').addEventListener('click', closeModal);
    $('modal-overlay').addEventListener('click', (e) => { if (e.target === $('modal-overlay')) closeModal(); });
    document.querySelectorAll('.activity-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchSidePanel(btn.dataset.panel));
    });
    $('search-input').addEventListener('input', (e) => handleSearchInput(e.target.value));
    $('browser-file-input').addEventListener('change', (e) => {
      Array.from(e.target.files || []).forEach((f) => {
        const r = new FileReader();
        r.onload = () => {
          localFiles[f.name] = String(r.result || '');
          storageSet(STORAGE_KEY, JSON.stringify(localFiles));
          openFile(f.name);
        };
        r.readAsText(f);
      });
      e.target.value = '';
    });

    window.addEventListener('resize', () => {
      if (termResizeTimer) clearTimeout(termResizeTimer);
      termResizeTimer = setTimeout(fitTerminal, 120);
    });

    window.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveFile(activeFile); }
      else if (mod && e.key === '`') { e.preventDefault(); toggleTerminal(); }
      else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); openCommandPaletteModal(); }
      else if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); openQuickOpenModal(); }
      else if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleSidebar(); }
      else if (e.key === 'Escape') { closeModal(); }
    });

    bindKeyStrips();
  }

  function initMonaco() {
    if (typeof window.require !== 'function') {
      $('loading-overlay').innerHTML = '<span style="color:#f85149;">Failed to load Monaco loader.js</span>';
      return;
    }
    window.require.config({ paths: { vs: './vs' } });
    window.require(['vs/editor/editor.main'], (monaco) => {
      monacoRef = monaco;
      const overlay = $('loading-overlay');
      if (overlay) overlay.remove();

      editor = monaco.editor.create($('monaco-container'), {
        value: '',
        language: 'html',
        theme: settings.theme === 'dark' ? 'vs-dark' : 'vs',
        fontSize: settings.fontSize,
        fontFamily: 'JetBrains Mono, Fira Code, Cascadia Code, ui-monospace, Menlo, Consolas, monospace',
        wordWrap: settings.wordWrap ? 'on' : 'off',
        minimap: { enabled: settings.minimap },
        tabSize: settings.tabSize,
        lineNumbers: settings.lineNumbers ? 'on' : 'off',
        automaticLayout: true,
        bracketPairColorization: { enabled: true },
        autoClosingBrackets: 'always',
        autoClosingQuotes: 'always',
        smoothScrolling: true,
        scrollBeyondLastLine: false,
        padding: { top: 10, bottom: 18 },
        scrollbar: { verticalScrollbarSize: 12, horizontalScrollbarSize: 12 }
      });

      editor.onDidChangeCursorPosition(updateCursorStatus);
      editor.onDidFocusEditorText(() => setFocusMode('editor'));

      if (activeFile) openFile(activeFile);
    }, (err) => {
      $('loading-overlay').innerHTML = `<span style="color:#f85149;padding:16px;">Monaco error: ${escapeHtml(String(err))}</span>`;
    });
  }

  function boot() {
    loadSettings();
    loadLocalWorkspace();
    updateModeUI();
    if (window.innerWidth <= 900) $('sidebar').classList.add('collapsed');
    bindUiEvents();
    renderFileList();
    renderTabs();
    initMonaco();
  }

  boot();
})();
