/* CodeTab — Tablet-Friendly Workbench powered offline by Microsoft Monaco Editor */
(() => {
  'use strict';

  const STORAGE_KEY = 'codetab_workspace_v1';
  const SETTINGS_KEY = 'codetab_settings_v1';

  const hasAndroidBridge = () =>
    typeof window.AndroidBridge === 'object' && window.AndroidBridge !== null;

  const DEFAULT_FILES = {
    'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Hello from Tablet</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <main class="card">
    <span class="pill">CodeTab Offline Preview</span>
    <h1>Coding right on your tablet.</h1>
    <p>Edit <code>index.html</code>, <code>style.css</code>, or <code>app.js</code> and tap <strong>Run</strong> to see live updates.</p>
    <button id="counter-btn">Tap count: <span id="count">0</span></button>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
    'style.css': `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, -apple-system, sans-serif;
  background: linear-gradient(135deg, #0f172a, #1e293b);
  color: #f8fafc;
  padding: 24px;
}

.card {
  max-width: 420px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 18px;
  padding: 28px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.4);
}

.pill {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  padding: 4px 10px;
  border-radius: 99px;
  background: rgba(56, 189, 248, 0.18);
  color: #7dd3fc;
}

h1 {
  margin: 14px 0 8px;
  font-size: 26px;
}

p {
  color: #cbd5e1;
  line-height: 1.5;
}

button {
  margin-top: 16px;
  padding: 12px 18px;
  border: none;
  border-radius: 10px;
  background: #0ea5e9;
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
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

console.log('CodeTab app.js loaded successfully!');
`,
    'Main.kt': `// Sample Kotlin snippet (syntax highlighting built in)
data class Task(val id: Int, val title: String, val done: Boolean = false)

fun main() {
    val tasks = listOf(
        Task(1, "Edit code on tablet", done = true),
        Task(2, "Open local files with SAF"),
        Task(3, "Preview web apps offline")
    )
    tasks.forEach { task ->
        val mark = if (task.done) "[x]" else "[ ]"
        println("$mark \${task.id}. \${task.title}")
    }
}
`,
    'main.py': `# Sample Python snippet (full Monaco highlighting)
def greet(name: str) -> str:
    return f"Hello, {name}! Ready to code on your tablet."

if __name__ == "__main__":
    print(greet("Developer"))
`,
    'README.md': `# CodeTab — VS Code Engine for Tablet

Built offline with **Microsoft Monaco Editor** (the core editor inside VS Code).

## What works offline
- Full syntax highlighting for 80+ languages
- IntelliSense & diagnostics for JS / TS / HTML / CSS / JSON
- Multi-tab editing & cross-file search
- Tablet symbol/arrow bar that never hides the keyboard
- Live HTML/CSS/JS preview + captured Console logs
- Android Storage Access Framework (open & export real device files)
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
    html: 'html', htm: 'html',
    css: 'css', scss: 'scss', less: 'less',
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
    ts: 'typescript', tsx: 'typescript',
    json: 'json',
    py: 'python',
    java: 'java',
    kt: 'kotlin', kts: 'kotlin',
    c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cc: 'cpp',
    cs: 'csharp',
    go: 'go',
    rs: 'rust',
    sql: 'sql',
    xml: 'xml', svg: 'xml',
    yaml: 'yaml', yml: 'yaml',
    md: 'markdown',
    sh: 'shell', bash: 'shell',
    dart: 'dart',
    php: 'php',
    rb: 'ruby',
    swift: 'swift',
    ini: 'ini', toml: 'ini', env: 'ini',
    txt: 'plaintext', log: 'plaintext'
  };

  const AVAILABLE_LANGS = [
    'plaintext', 'html', 'css', 'scss', 'javascript', 'typescript', 'json',
    'python', 'kotlin', 'java', 'cpp', 'c', 'csharp', 'go', 'rust', 'sql',
    'markdown', 'xml', 'yaml', 'shell', 'dart', 'php', 'ruby', 'swift'
  ];

  // App state
  let files = {};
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
  let saveTimer = null;
  let toastTimer = null;

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function loadSettings() {
    try {
      const raw = hasAndroidBridge() && window.AndroidBridge.loadSettings
        ? window.AndroidBridge.loadSettings()
        : localStorage.getItem(SETTINGS_KEY);
      if (raw) settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch (_) {
      settings = { ...DEFAULT_SETTINGS };
    }
    applyThemeDom();
  }

  function persistSettings() {
    const raw = JSON.stringify(settings);
    try {
      if (hasAndroidBridge() && window.AndroidBridge.saveSettings) {
        window.AndroidBridge.saveSettings(raw);
      } else {
        localStorage.setItem(SETTINGS_KEY, raw);
      }
    } catch (_) {}
  }

  function loadWorkspace() {
    try {
      let raw = null;
      if (hasAndroidBridge() && window.AndroidBridge.loadWorkspace) {
        raw = window.AndroidBridge.loadWorkspace();
      } else {
        raw = localStorage.getItem(STORAGE_KEY);
      }
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          files = parsed;
        }
      }
    } catch (_) {}
    if (Object.keys(files).length === 0) {
      files = { ...DEFAULT_FILES };
      persistWorkspace();
    }
    openTabs = Object.keys(files).slice(0, 4);
    activeFile = files['index.html'] ? 'index.html' : Object.keys(files)[0];
  }

  function persistWorkspace() {
    const raw = JSON.stringify(files);
    try {
      if (hasAndroidBridge() && window.AndroidBridge.saveWorkspace) {
        window.AndroidBridge.saveWorkspace(raw);
      } else {
        localStorage.setItem(STORAGE_KEY, raw);
      }
      dirtyFiles.clear();
      $('status-save').textContent = 'Saved';
      renderTabs();
      renderFileList();
    } catch (err) {
      $('status-save').textContent = 'Save failed';
    }
  }

  function scheduleSave() {
    $('status-save').textContent = 'Saving…';
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => persistWorkspace(), 450);
  }

  function getExt(name) {
    const idx = name.lastIndexOf('.');
    return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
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
    if (!ext) return 'TXT';
    return ext.slice(0, 4).toUpperCase();
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
  }

  function applyThemeDom() {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', settings.theme === 'dark' ? '#181818' : '#f3f3f3');
    const st = $('status-theme');
    if (st) st.textContent = settings.theme === 'dark' ? 'Dark+' : 'Light+';
    if (monacoRef) {
      monacoRef.editor.setTheme(settings.theme === 'dark' ? 'vs-dark' : 'vs');
    }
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

  function getOrCreateModel(name) {
    if (!monacoRef) return null;
    if (models[name] && !models[name].isDisposed()) return models[name];
    const lang = detectLanguage(name);
    const uri = monacoRef.Uri.parse(`inmemory://codetab/${encodeURIComponent(name)}`);
    const existing = monacoRef.editor.getModel(uri);
    const model = existing || monacoRef.editor.createModel(files[name] ?? '', lang, uri);
    model.onDidChangeContent(() => {
      files[name] = model.getValue();
      dirtyFiles.add(name);
      renderTabs();
      renderFileList();
      scheduleSave();
    });
    models[name] = model;
    return model;
  }

  function openFile(name, lineNumber = null) {
    if (!(name in files)) return;
    if (!openTabs.includes(name)) openTabs.push(name);
    activeFile = name;
    $('header-active-file').textContent = name;
    if (editor && monacoRef) {
      const model = getOrCreateModel(name);
      editor.setModel(model);
      const lang = model.getLanguageId();
      $('status-lang').textContent = lang;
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
      const next = openTabs[idx] || openTabs[idx - 1] || Object.keys(files)[0] || null;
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

  function deleteFile(name) {
    if (Object.keys(files).length <= 1) {
      showToast('Keep at least one file in the workspace');
      return;
    }
    delete files[name];
    dirtyFiles.delete(name);
    if (models[name] && !models[name].isDisposed()) {
      models[name].dispose();
      delete models[name];
    }
    openTabs = openTabs.filter((t) => t !== name);
    if (activeFile === name) {
      openFile(openTabs[0] || Object.keys(files)[0]);
    }
    persistWorkspace();
    showToast(`Deleted ${name}`);
  }

  function renderFileList() {
    const container = $('file-list');
    container.innerHTML = '';
    const sorted = Object.keys(files).sort((a, b) => a.localeCompare(b));
    for (const name of sorted) {
      const row = document.createElement('div');
      row.className = 'file-row' + (name === activeFile ? ' active' : '');
      const ext = getExt(name);

      const badge = document.createElement('span');
      badge.className = `file-ext-badge ${badgeClass(ext)}`;
      badge.textContent = badgeText(ext);

      const label = document.createElement('span');
      label.className = 'file-name';
      label.textContent = name;

      row.appendChild(badge);
      row.appendChild(label);

      if (dirtyFiles.has(name)) {
        const dot = document.createElement('span');
        dot.className = 'file-dirty';
        row.appendChild(dot);
      }

      const del = document.createElement('button');
      del.className = 'file-del-btn';
      del.title = `Delete ${name}`;
      del.textContent = '×';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        openConfirmModal(`Delete "${name}"?`, 'This removes the file from your CodeTab workspace.', () => deleteFile(name));
      });

      row.appendChild(del);
      row.addEventListener('click', () => openFile(name));
      container.appendChild(row);
    }
  }

  function renderTabs() {
    const bar = $('tabs-bar');
    bar.innerHTML = '';
    for (const name of openTabs) {
      const tab = document.createElement('button');
      tab.className = 'editor-tab' + (name === activeFile ? ' active' : '');
      tab.role = 'tab';

      const text = document.createElement('span');
      text.textContent = name;
      tab.appendChild(text);

      if (dirtyFiles.has(name)) {
        const dot = document.createElement('span');
        dot.className = 'file-dirty';
        tab.appendChild(dot);
      }

      const close = document.createElement('span');
      close.className = 'tab-close';
      close.textContent = '×';
      close.addEventListener('click', (e) => {
        e.stopPropagation();
        closeTab(name);
      });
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
    setTimeout(() => editor && editor.layout(), 200);
  }

  function closeSidebar() {
    toggleSidebar(false);
  }

  function switchSidePanel(panelName) {
    document.querySelectorAll('.activity-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.panel === panelName);
    });
    ['explorer', 'search', 'info'].forEach((p) => {
      $(`panel-${p}`).classList.toggle('hidden', p !== panelName);
    });
    if (panelName === 'search') {
      setTimeout(() => $('search-input').focus(), 60);
    }
  }

  // Search across all files
  function runWorkspaceSearch(query) {
    const results = $('search-results');
    const q = query.trim().toLowerCase();
    if (q.length < 2) {
      results.innerHTML = '<p class="muted-hint">Type at least 2 characters to search across your workspace.</p>';
      return;
    }
    const hits = [];
    for (const [name, content] of Object.entries(files)) {
      const lines = content.split('\n');
      lines.forEach((line, idx) => {
        if (line.toLowerCase().includes(q)) {
          hits.push({ name, lineNumber: idx + 1, text: line.trim() });
        }
      });
    }
    results.innerHTML = '';
    if (hits.length === 0) {
      results.innerHTML = '<p class="muted-hint">No matches found.</p>';
      return;
    }
    hits.slice(0, 80).forEach((hit) => {
      const div = document.createElement('div');
      div.className = 'search-hit';
      div.innerHTML = `
        <div class="search-hit-file">${escapeHtml(hit.name)} : ${hit.lineNumber}</div>
        <div class="search-hit-line">${escapeHtml(hit.text || '(empty line)')}</div>
      `;
      div.addEventListener('click', () => openFile(hit.name, hit.lineNumber));
      results.appendChild(div);
    });
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // Live Preview & JS Runner
  function buildPreviewHtml() {
    const consoleBridge = `<script>
(function(){
  const send = (level, args) => {
    try {
      const msg = Array.from(args).map(a => {
        if (typeof a === 'object') { try { return JSON.stringify(a); } catch(_) { return String(a); } }
        return String(a);
      }).join(' ');
      parent.postMessage({ source: 'codetab-preview', level, msg }, '*');
    } catch(_) {}
  };
  ['log','warn','error','info'].forEach(l => {
    const orig = console[l];
    console[l] = function(){ send(l, arguments); orig.apply(console, arguments); };
  });
  window.addEventListener('error', e => send('error', [e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')]));
})();
<\/script>`;

    // If active file is JS/TS, run it in a clean minimal runner showing Console output
    if (activeFile && ['js', 'mjs'].includes(getExt(activeFile)) && !files['index.html']) {
      return `<!DOCTYPE html><html><head><meta charset="utf-8">${consoleBridge}</head><body><script>${files[activeFile]}<\/script></body></html>`;
    }

    const htmlEntry = (activeFile && getExt(activeFile) === 'html')
      ? activeFile
      : (files['index.html'] ? 'index.html' : null);

    if (htmlEntry) {
      let html = files[htmlEntry];
      // Inline local CSS links
      html = html.replace(/<link[^>]+href=["']([^"']+\.css)["'][^>]*>/gi, (m, href) => {
        const clean = href.replace(/^\.\//, '');
        if (clean in files) return `<style>\n${files[clean]}\n</style>`;
        return m;
      });
      // Inline local JS scripts
      html = html.replace(/<script[^>]+src=["']([^"']+\.js)["'][^>]*>\s*<\/script>/gi, (m, src) => {
        const clean = src.replace(/^\.\//, '');
        if (clean in files) return `<script>\n${files[clean]}\n<\/script>`;
        return m;
      });
      if (html.includes('<head>')) {
        return html.replace('<head>', `<head>${consoleBridge}`);
      }
      return consoleBridge + html;
    }

    // Fallback: if editing standalone JS, run it directly
    if (activeFile && ['js', 'mjs'].includes(getExt(activeFile))) {
      return `<!DOCTYPE html><html><head><meta charset="utf-8">${consoleBridge}</head><body style="font-family:system-ui;padding:18px;color:#333;">Running <strong>${escapeHtml(activeFile)}</strong> — check the Console tab.</body><script>${files[activeFile]}<\/script></html>`;
    }

    return `<!DOCTYPE html><html><head><meta charset="utf-8">${consoleBridge}</head><body style="font-family:system-ui;padding:24px;color:#222;line-height:1.5;"><h3>No HTML preview for <code>${escapeHtml(activeFile || '')}</code></h3><p>Create or open an <code>index.html</code> file to preview web apps live, or run a <code>.js</code> file to view console output.</p></body></html>`;
  }

  function renderConsoleLogs() {
    const out = $('console-output');
    const badge = $('console-badge');
    if (consoleLogs.length === 0) {
      out.innerHTML = '<div class="muted-hint">Console output will appear here when your code runs.</div>';
      badge.classList.add('hidden');
      return;
    }
    badge.textContent = String(consoleLogs.length);
    badge.classList.remove('hidden');
    out.innerHTML = '';
    consoleLogs.forEach((entry) => {
      const div = document.createElement('div');
      div.className = 'log-entry' +
        (entry.level === 'warn' ? ' log-warn' : entry.level === 'error' ? ' log-error' : '');
      div.textContent = entry.msg;
      out.appendChild(div);
    });
    out.scrollTop = out.scrollHeight;
  }

  function setPreviewTab(mode) {
    previewMode = mode;
    $('tab-preview-view').classList.toggle('active', mode === 'preview');
    $('tab-console-view').classList.toggle('active', mode === 'console');
    $('preview-iframe').classList.toggle('hidden', mode !== 'preview');
    $('console-output').classList.toggle('hidden', mode !== 'console');
  }

  function runPreview() {
    consoleLogs = [];
    renderConsoleLogs();
    $('preview-pane').classList.remove('hidden');
    if (activeFile && getExt(activeFile) === 'js' && !files['index.html']) {
      setPreviewTab('console');
    } else {
      setPreviewTab(previewMode);
    }
    $('preview-iframe').srcdoc = buildPreviewHtml();
    setTimeout(() => editor && editor.layout(), 80);
  }

  window.addEventListener('message', (e) => {
    if (e.data && e.data.source === 'codetab-preview') {
      consoleLogs.push({ level: e.data.level || 'log', msg: e.data.msg || '' });
      renderConsoleLogs();
    }
  });

  // Modal System
  function openModal(title, renderFn) {
    $('modal-title').textContent = title;
    const body = $('modal-body');
    body.innerHTML = '';
    renderFn(body, closeModal);
    $('modal-overlay').classList.remove('hidden');
  }

  function closeModal() {
    $('modal-overlay').classList.add('hidden');
  }

  function openConfirmModal(title, message, onConfirm) {
    openModal(title, (body, close) => {
      const p = document.createElement('p');
      p.style.margin = '0 0 12px';
      p.style.color = 'var(--text-muted)';
      p.textContent = message;
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.justifyContent = 'flex-end';
      row.style.gap = '8px';
      const cancel = document.createElement('button');
      cancel.className = 'pill-btn';
      cancel.textContent = 'Cancel';
      cancel.onclick = close;
      const confirm = document.createElement('button');
      confirm.className = 'pill-btn primary';
      confirm.style.background = 'var(--danger)';
      confirm.style.borderColor = 'var(--danger)';
      confirm.textContent = 'Delete';
      confirm.onclick = () => { close(); onConfirm(); };
      row.append(cancel, confirm);
      body.append(p, row);
    });
  }

  function openNewFileModal() {
    openModal('New File', (body, close) => {
      const input = document.createElement('input');
      input.className = 'modal-input';
      input.placeholder = 'e.g. script.js, notes.md, Main.java';
      input.autocomplete = 'off';
      const btn = document.createElement('button');
      btn.className = 'pill-btn primary';
      btn.textContent = 'Create File';
      const submit = () => {
        const name = input.value.trim().replace(/^\/+/, '');
        if (!name) return;
        if (name in files) {
          showToast('File already exists');
          return;
        }
        files[name] = '';
        persistWorkspace();
        openFile(name);
        close();
        showToast(`Created ${name}`);
      };
      btn.onclick = submit;
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      body.append(input, btn);
      setTimeout(() => input.focus(), 50);
    });
  }

  function openQuickOpenModal() {
    openModal('Quick Open File', (body, close) => {
      const input = document.createElement('input');
      input.className = 'modal-input';
      input.placeholder = 'Type file name…';
      const list = document.createElement('div');
      list.style.display = 'flex';
      list.style.flexDirection = 'column';
      list.style.gap = '4px';

      const render = (q) => {
        list.innerHTML = '';
        Object.keys(files)
          .filter((n) => n.toLowerCase().includes(q.toLowerCase()))
          .sort()
          .forEach((name) => {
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
      { label: 'New File', key: '', run: () => openNewFileModal() },
      { label: 'Save Workspace', key: 'Ctrl+S', run: () => { persistWorkspace(); showToast('Saved'); } },
      { label: 'Run / Live Preview', key: '', run: () => runPreview() },
      { label: 'Open File from Device', key: '', run: () => triggerImportFile() },
      { label: 'Export Active File', key: '', run: () => triggerExportFile() },
      { label: 'Toggle Theme (Dark+ / Light+)', key: '', run: () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; applyThemeDom(); persistSettings(); } },
      { label: 'Toggle Word Wrap', key: '', run: () => { settings.wordWrap = !settings.wordWrap; applyEditorOptions(); persistSettings(); showToast(`Word wrap: ${settings.wordWrap ? 'On' : 'Off'}`); } },
      { label: 'Toggle Minimap', key: '', run: () => { settings.minimap = !settings.minimap; applyEditorOptions(); persistSettings(); showToast(`Minimap: ${settings.minimap ? 'On' : 'Off'}`); } },
      { label: 'Find in File', key: 'Ctrl+F', run: () => editor && editor.getAction('actions.find').run() },
      { label: 'Format Document', key: '', run: () => editor && editor.getAction('editor.action.formatDocument').run() },
      { label: 'Editor Settings', key: '', run: () => openSettingsModal() }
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
    openModal(`Language for ${activeFile}`, (body, close) => {
      AVAILABLE_LANGS.forEach((lang) => {
        const btn = document.createElement('button');
        btn.className = 'modal-list-item';
        btn.textContent = lang;
        btn.onclick = () => {
          fileLangOverrides[activeFile] = lang;
          monacoRef.editor.setModelLanguage(editor.getModel(), lang);
          $('status-lang').textContent = lang;
          close();
          showToast(`Language: ${lang}`);
        };
        body.appendChild(btn);
      });
    });
  }

  function openSettingsModal() {
    openModal('Editor Settings', (body, close) => {
      // Theme
      const themeRow = document.createElement('div');
      themeRow.className = 'setting-row';
      themeRow.innerHTML = '<span>Theme</span>';
      const themeBtn = document.createElement('button');
      themeBtn.className = 'pill-btn';
      themeBtn.textContent = settings.theme === 'dark' ? 'Dark+' : 'Light+';
      themeBtn.onclick = () => {
        settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
        themeBtn.textContent = settings.theme === 'dark' ? 'Dark+' : 'Light+';
        applyThemeDom();
        persistSettings();
      };
      themeRow.appendChild(themeBtn);
      body.appendChild(themeRow);

      // Font Size
      const fontRow = document.createElement('div');
      fontRow.className = 'setting-row';
      fontRow.innerHTML = '<span>Font Size</span>';
      const stepper = document.createElement('div');
      stepper.className = 'stepper';
      const dec = document.createElement('button');
      dec.className = 'pill-btn';
      dec.textContent = '−';
      const val = document.createElement('span');
      val.textContent = `${settings.fontSize}px`;
      val.style.minWidth = '42px';
      val.style.textAlign = 'center';
      const inc = document.createElement('button');
      inc.className = 'pill-btn';
      inc.textContent = '+';
      dec.onclick = () => {
        settings.fontSize = Math.max(11, settings.fontSize - 1);
        val.textContent = `${settings.fontSize}px`;
        applyEditorOptions();
        persistSettings();
      };
      inc.onclick = () => {
        settings.fontSize = Math.min(26, settings.fontSize + 1);
        val.textContent = `${settings.fontSize}px`;
        applyEditorOptions();
        persistSettings();
      };
      stepper.append(dec, val, inc);
      fontRow.appendChild(stepper);
      body.appendChild(fontRow);

      // Word Wrap
      const wrapRow = document.createElement('div');
      wrapRow.className = 'setting-row';
      wrapRow.innerHTML = '<span>Word Wrap</span>';
      const wrapBtn = document.createElement('button');
      wrapBtn.className = 'pill-btn';
      wrapBtn.textContent = settings.wordWrap ? 'On' : 'Off';
      wrapBtn.onclick = () => {
        settings.wordWrap = !settings.wordWrap;
        wrapBtn.textContent = settings.wordWrap ? 'On' : 'Off';
        applyEditorOptions();
        persistSettings();
      };
      wrapRow.appendChild(wrapBtn);
      body.appendChild(wrapRow);

      // Minimap
      const miniRow = document.createElement('div');
      miniRow.className = 'setting-row';
      miniRow.innerHTML = '<span>Minimap (wide screen)</span>';
      const miniBtn = document.createElement('button');
      miniBtn.className = 'pill-btn';
      miniBtn.textContent = settings.minimap ? 'On' : 'Off';
      miniBtn.onclick = () => {
        settings.minimap = !settings.minimap;
        miniBtn.textContent = settings.minimap ? 'On' : 'Off';
        applyEditorOptions();
        persistSettings();
      };
      miniRow.appendChild(miniBtn);
      body.appendChild(miniRow);

      // Tab Size
      const tabRow = document.createElement('div');
      tabRow.className = 'setting-row';
      tabRow.innerHTML = '<span>Tab Size</span>';
      const tabBtn = document.createElement('button');
      tabBtn.className = 'pill-btn';
      tabBtn.textContent = `${settings.tabSize} spaces`;
      tabBtn.onclick = () => {
        settings.tabSize = settings.tabSize === 2 ? 4 : 2;
        tabBtn.textContent = `${settings.tabSize} spaces`;
        applyEditorOptions();
        persistSettings();
      };
      tabRow.appendChild(tabBtn);
      body.appendChild(tabRow);

      // Reset sample workspace
      const resetRow = document.createElement('div');
      resetRow.className = 'setting-row';
      resetRow.innerHTML = '<span>Starter Files</span>';
      const resetBtn = document.createElement('button');
      resetBtn.className = 'pill-btn';
      resetBtn.textContent = 'Restore Defaults';
      resetBtn.onclick = () => {
        Object.entries(DEFAULT_FILES).forEach(([k, v]) => {
          files[k] = v;
          if (models[k] && !models[k].isDisposed()) models[k].setValue(v);
        });
        persistWorkspace();
        close();
        showToast('Starter files restored');
      };
      resetRow.appendChild(resetBtn);
      body.appendChild(resetRow);
    });
  }

  // Device file import / export (Android SAF bridge OR browser fallback)
  function triggerImportFile() {
    if (hasAndroidBridge() && window.AndroidBridge.openDeviceFile) {
      window.AndroidBridge.openDeviceFile();
      return;
    }
    $('browser-file-input').click();
  }

  function triggerExportFile() {
    if (!activeFile) return;
    const content = files[activeFile] ?? '';
    if (hasAndroidBridge() && window.AndroidBridge.saveDeviceFile) {
      window.AndroidBridge.saveDeviceFile(activeFile, content);
      return;
    }
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${activeFile}`);
  }

  // Called back from native Android Kotlin code after SAF picker returns
  window.onNativeFileOpened = (name, content) => {
    const safeName = name || `imported_${Date.now()}.txt`;
    files[safeName] = content || '';
    if (models[safeName] && !models[safeName].isDisposed()) {
      models[safeName].setValue(files[safeName]);
    }
    persistWorkspace();
    openFile(safeName);
    showToast(`Opened ${safeName}`);
  };

  window.onNativeToast = (msg) => showToast(msg);

  // Coding Key Strip — critical tablet detail: pointerdown + preventDefault keeps soft keyboard open!
  function bindKeyStrip() {
    const strip = $('key-strip');
    strip.querySelectorAll('.key-btn').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!editor) return;
        if (hasAndroidBridge() && window.AndroidBridge.hapticTick) {
          try { window.AndroidBridge.hapticTick(); } catch (_) {}
        }
        editor.focus();
        const insertText = btn.dataset.insert;
        const action = btn.dataset.action;

        if (typeof insertText === 'string') {
          editor.trigger('keyboard', 'type', { text: insertText });
          return;
        }
        switch (action) {
          case 'save':
            persistWorkspace();
            showToast('Saved');
            break;
          case 'undo':
            editor.trigger('keystrip', 'undo', null);
            break;
          case 'redo':
            editor.trigger('keystrip', 'redo', null);
            break;
          case 'tab':
            editor.trigger('keyboard', 'type', { text: ' '.repeat(settings.tabSize) });
            break;
          case 'left':
            editor.trigger('keystrip', 'cursorLeft', null);
            break;
          case 'right':
            editor.trigger('keystrip', 'cursorRight', null);
            break;
          case 'up':
            editor.trigger('keystrip', 'cursorUp', null);
            break;
          case 'down':
            editor.trigger('keystrip', 'cursorDown', null);
            break;
          case 'find':
            editor.getAction('actions.find').run();
            break;
          case 'comment':
            editor.getAction('editor.action.commentLine').run();
            break;
          case 'esc':
            editor.trigger('keystrip', 'closeFindWidget', null);
            editor.trigger('keystrip', 'hideSuggestWidget', null);
            break;
        }
      });
    });
  }

  function bindUiEvents() {
    $('btn-toggle-sidebar').addEventListener('click', () => toggleSidebar());
    $('sidebar-backdrop').addEventListener('click', closeSidebar);
    $('btn-new-file').addEventListener('click', openNewFileModal);
    $('btn-import-file').addEventListener('click', triggerImportFile);
    $('btn-export-file').addEventListener('click', triggerExportFile);
    $('btn-quick-open').addEventListener('click', openQuickOpenModal);
    $('btn-command-palette').addEventListener('click', openCommandPaletteModal);
    $('btn-settings').addEventListener('click', openSettingsModal);
    $('btn-run-preview').addEventListener('click', runPreview);
    $('btn-refresh-preview').addEventListener('click', runPreview);
    $('btn-close-preview').addEventListener('click', () => {
      $('preview-pane').classList.add('hidden');
      setTimeout(() => editor && editor.layout(), 80);
    });
    $('tab-preview-view').addEventListener('click', () => setPreviewTab('preview'));
    $('tab-console-view').addEventListener('click', () => setPreviewTab('console'));
    $('status-lang').addEventListener('click', openLanguageModal);
    $('status-theme').addEventListener('click', () => {
      settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
      applyThemeDom();
      persistSettings();
    });
    $('modal-close').addEventListener('click', closeModal);
    $('modal-overlay').addEventListener('click', (e) => {
      if (e.target === $('modal-overlay')) closeModal();
    });

    document.querySelectorAll('.activity-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchSidePanel(btn.dataset.panel));
    });

    $('search-input').addEventListener('input', (e) => runWorkspaceSearch(e.target.value));

    $('browser-file-input').addEventListener('change', (e) => {
      Array.from(e.target.files || []).forEach((file) => {
        const reader = new FileReader();
        reader.onload = () => {
          files[file.name] = String(reader.result || '');
          persistWorkspace();
          openFile(file.name);
          showToast(`Opened ${file.name}`);
        };
        reader.readAsText(file);
      });
      e.target.value = '';
    });

    // Global hardware keyboard shortcuts for tablet keyboards
    window.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        persistWorkspace();
        showToast('Saved');
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openCommandPaletteModal();
      } else if (mod && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openQuickOpenModal();
      } else if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === 'Escape') {
        closeModal();
      }
    });

    bindKeyStrip();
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
        renderWhitespace: 'selection',
        padding: { top: 10, bottom: 18 },
        scrollbar: {
          verticalScrollbarSize: 12,
          horizontalScrollbarSize: 12
        }
      });

      editor.onDidChangeCursorPosition(updateCursorStatus);

      if (activeFile) openFile(activeFile);
    }, (err) => {
      $('loading-overlay').innerHTML = `<span style="color:#f85149;padding:16px;text-align:center;">Monaco init error: ${escapeHtml(String(err))}</span>`;
    });
  }

  function boot() {
    loadSettings();
    loadWorkspace();
    $('status-storage').textContent = hasAndroidBridge() ? 'Android Storage' : 'Browser Storage';
    if (window.innerWidth <= 900) {
      $('sidebar').classList.add('collapsed');
    }
    bindUiEvents();
    renderFileList();
    renderTabs();
    initMonaco();
  }

  boot();
})();
