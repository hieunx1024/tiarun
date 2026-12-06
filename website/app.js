'use strict';

const REPO_URL = 'https://github.com/hieunx1024/tiarun';
const SITE_THEME_KEY = 'tiarun-site-theme';
const GALLERY_THEME_KEY = 'tiarun-gallery-theme';
const IS_EN = document.documentElement.lang.toLowerCase().startsWith('en');
const ASSET_PREFIX = document.documentElement.dataset.assetPrefix || 'assets/';

function readTheme(key) {
  try {
    const theme = localStorage.getItem(key);
    return theme === 'light' || theme === 'dark' ? theme : null;
  } catch {
    return null;
  }
}

function saveTheme(key, theme) {
  try {
    localStorage.setItem(key, theme);
  } catch {
    // Keep the selection for this page when the browser blocks storage.
  }
}

function initThemes() {
  const root = document.documentElement;
  const toggle = document.querySelector('#theme-toggle');
  const preference = window.matchMedia('(prefers-color-scheme: dark)');
  let chosenTheme = readTheme(SITE_THEME_KEY);
  const systemTheme = () => preference.matches ? 'dark' : 'light';

  function applyTheme(theme) {
    root.dataset.theme = theme;
    const page = getComputedStyle(root).getPropertyValue('--page').trim();
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', page));
    const label = IS_EN
      ? (theme === 'dark' ? 'Switch page to light theme' : 'Switch page to dark theme')
      : (theme === 'dark' ? 'Chuyển trang sang giao diện sáng' : 'Chuyển trang sang giao diện tối');
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
  }

  applyTheme(chosenTheme || systemTheme());

  const gallery = initGallery();
  toggle.hidden = false;

  function applyPageTheme(theme) {
    applyTheme(theme);
    gallery.followPageTheme();
  }

  toggle.addEventListener('click', () => {
    chosenTheme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    saveTheme(SITE_THEME_KEY, chosenTheme);
    applyPageTheme(chosenTheme);
  });

  preference.addEventListener('change', () => {
    if (!chosenTheme) applyPageTheme(systemTheme());
  });
}

function initGallery() {
  const tablist = document.querySelector('.gallery-tabs');
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];
  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
  const themeOptions = document.querySelector('.theme-options');
  const themeButtons = [...themeOptions.querySelectorAll('button')];
  const compact = window.matchMedia('(max-width: 48rem)');
  let activeIndex = 0;
  let chosenTheme = readTheme(GALLERY_THEME_KEY);

  function updateImage() {
    const theme = chosenTheme || document.documentElement.dataset.theme;
    const panel = panels[activeIndex];
    const key = panel.id.slice('panel-'.length);
    const image = panel.querySelector('img');
    const source = `${ASSET_PREFIX}demo-${key}-${theme}.webp`;
    if (image.getAttribute('src') !== source) image.src = source;

    themeButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.galleryTheme === theme));
    });
  }

  function activate(index, moveFocus) {
    tabs[activeIndex].setAttribute('aria-selected', 'false');
    tabs[activeIndex].tabIndex = -1;
    panels[activeIndex].hidden = true;

    activeIndex = index;
    const tab = tabs[index];
    tab.setAttribute('aria-selected', 'true');
    tab.tabIndex = 0;
    updateImage();
    panels[index].hidden = false;
    if (moveFocus) tab.focus();
    if (compact.matches) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function updateOrientation() {
    tablist.setAttribute('aria-orientation', compact.matches ? 'horizontal' : 'vertical');
  }

  panels.forEach((panel, index) => {
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tabs[index].id);
    panel.tabIndex = 0;
  });

  tabs.forEach((tab, index) => tab.addEventListener('click', () => activate(index, false)));

  tablist.addEventListener('keydown', (event) => {
    const previousKey = compact.matches ? 'ArrowLeft' : 'ArrowUp';
    const nextKey = compact.matches ? 'ArrowRight' : 'ArrowDown';
    const lastIndex = tabs.length - 1;
    let targetIndex = activeIndex;

    switch (event.key) {
      case 'Home': targetIndex = 0; break;
      case 'End': targetIndex = lastIndex; break;
      case previousKey: targetIndex = activeIndex === 0 ? lastIndex : activeIndex - 1; break;
      case nextKey: targetIndex = activeIndex === lastIndex ? 0 : activeIndex + 1; break;
      default: return;
    }

    event.preventDefault();
    activate(targetIndex, true);
  });

  themeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      chosenTheme = button.dataset.galleryTheme;
      saveTheme(GALLERY_THEME_KEY, chosenTheme);
      updateImage();
    });
  });

  compact.addEventListener('change', updateOrientation);
  updateOrientation();
  updateImage();
  tablist.hidden = false;
  themeOptions.hidden = false;

  return { followPageTheme: updateImage };
}

function showPlatformDownload() {
  const agent = navigator.userAgent || '';
  const hints = navigator.userAgentData;
  const platform = hints?.platform || navigator.platform || '';
  if (hints?.mobile || /Android|iPhone|iPad|iPod|CrOS/i.test(agent)) return;

  let target;
  let label;
  if (/^win/i.test(platform) || /Windows NT/i.test(agent)) {
    target = 'card-windows';
    label = IS_EN ? 'Download for Windows' : 'Tải cho Windows';
  } else if (/linux|^x11/i.test(platform) || /X11;.*Linux/i.test(agent)) {
    target = 'card-linux';
    label = IS_EN ? 'Download for Linux' : 'Tải cho Linux';
  } else {
    return;
  }

  const link = document.querySelector('#hero-download');
  link.href = `#${target}`;
  link.querySelector('span').textContent = label;
  document.getElementById(target).classList.add('is-current-platform');
}

const packagePatterns = {
  exe: /^tiarun-setup\.exe$/,
  zip: /^tiarun-windows-x86_64\.zip$/,
  deb: /^tiarun_[\w.+~-]+_amd64\.deb$/,
  tar: /^tiarun-linux-x86_64\.tar\.gz$/,
};

const sizeFormat = new Intl.NumberFormat(IS_EN ? 'en-US' : 'vi-VN', { maximumFractionDigits: 1 });

async function updateDownloads() {
  try {
    const response = await fetch('https://api.github.com/repos/hieunx1024/tiarun/releases/latest');
    if (!response.ok) return;

    const release = await response.json();
    if (!release || !/^v?\d+\.\d+\.\d+(?:[.+-][\w.-]+)?$/.test(release.tag_name)) return;

    const tag = release.tag_name;
    const baseDownload = `${REPO_URL}/releases/download/${encodeURIComponent(tag)}/`;
    const version = document.querySelector('#release-version');
    version.textContent = tag;
    version.hidden = false;
    document.querySelector('#release-link').href = `${REPO_URL}/releases/tag/${encodeURIComponent(tag)}`;

    if (!Array.isArray(release.assets)) return;
    document.querySelectorAll('[data-package]').forEach((link) => {
      const pattern = packagePatterns[link.dataset.package];
      const asset = release.assets.find((item) =>
        item && pattern.test(item.name) &&
        item.browser_download_url === baseDownload + encodeURIComponent(item.name)
      );
      if (!asset) return;

      link.href = asset.browser_download_url;
      link.querySelector('span').textContent = link.dataset.downloadLabel;
      if (Number.isFinite(asset.size) && asset.size > 0) {
        const size = link.querySelector('small');
        size.textContent = `${sizeFormat.format(asset.size / 1024 ** 2)} MiB`;
        size.hidden = false;
      }
    });
  } catch {
    // The links in the HTML lead to the latest release if the API is unavailable.
  }
}

function initDonateDialog() {
  const dialog = document.querySelector('#donate-dialog');
  if (typeof dialog.showModal !== 'function') return;

  document.querySelector('#donate-link').addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    dialog.showModal();
  });

  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
      dialog.close();
    }
  });
}

// ---------- Try-it demo: a small, offline copy of the search bar ----------
function initDemo() {
  const demo = document.querySelector('#demo');
  if (!demo) return;
  const input = demo.querySelector('#demo-input');
  const list = demo.querySelector('#demo-results');
  const toastEl = demo.querySelector('#demo-toast');
  const scopeButtons = [...demo.querySelectorAll('[data-scope]')];
  const exampleButtons = [...document.querySelectorAll('.try-examples [data-q]')];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const T = IS_EN ? {
    copy: (v) => `Copied ${v}`, open: (v) => `Opening ${v}…`, focus: (v) => `Switched to ${v}`,
    sys: (v) => `${v} (just a demo)`, web: (q) => `Search the web for “${q}”`, webSub: 'Opens in your browser',
    calcSub: 'Enter to copy the result', none: 'Nothing here yet',
    sysItems: [['Lock screen', 'lock'], ['Sleep', 'sleep'], ['Restart', 'restart'], ['Shut down', 'shutdown'], ['Log out', 'logout']],
    recent: 'Recent', clipSub: (n) => `Copied ${n} min ago`,
  } : {
    copy: (v) => `Đã chép ${v}`, open: (v) => `Đang mở ${v}…`, focus: (v) => `Đã chuyển sang ${v}`,
    sys: (v) => `${v} (chỉ là bản thử)`, web: (q) => `Tìm “${q}” trên web`, webSub: 'Mở trong trình duyệt',
    calcSub: 'Enter để chép kết quả', none: 'Chưa có gì ở đây',
    sysItems: [['Khóa màn hình', 'lock'], ['Ngủ', 'sleep'], ['Khởi động lại', 'restart'], ['Tắt máy', 'shutdown'], ['Đăng xuất', 'logout']],
    recent: 'Gần đây', clipSub: (n) => `Đã chép ${n} phút trước`,
  };

  // Sample data only: no real apps, files or windows are read.
  const APPS = [
    ['Firefox', 'Web Browser', '#e66000'], ['Visual Studio Code', 'Code Editing. Redefined.', '#1f6feb'],
    ['Files', 'Access and organize files', '#5e81ac'], ['Terminal', 'Use the command line', '#3b4048'],
    ['Spotify', 'Music for everyone', '#1db954'], ['Telegram Desktop', 'Official desktop client', '#2aa3df'],
    ['Zalo', 'Nhắn tin và gọi điện', '#0068ff'], ['LibreOffice Writer', 'Create and edit text documents', '#2b6cb0'],
    ['GIMP', 'GNU Image Manipulation Program', '#6d5d4b'], ['OBS Studio', 'Video recording and live streaming', '#302e31'],
    ['Thunderbird', 'Read and write e-mails', '#0a84ff'], ['Steam', 'Manage and play games on Steam', '#1b2838'],
  ];
  const FILES = [
    ['Kế hoạch dự án.docx', '~/Tài liệu/Công việc', 'doc'], ['ke-hoach-marketing.md', '~/Projects/web', 'code'],
    ['Báo cáo tháng 11.xlsx', '~/Tài liệu/Công việc', 'sheet'], ['Cargo.toml', '~/Projects/tiarun', 'code'],
    ['Hợp đồng thuê nhà.pdf', '~/Tải xuống', 'pdf'], ['Ảnh chụp màn hình 2026-12-06.png', '~/Ảnh', 'image'],
    ['Ghi chú họp.txt', '~/Tài liệu', 'doc'], ['Projects', '~', 'folder'],
  ];
  const WINDOWS = [
    ['Firefox — GitHub', 'firefox', '3.1%', '612 MB', 'Firefox'], ['main.rs — Visual Studio Code', 'code', '1.4%', '420 MB', 'Visual Studio Code'],
    ['cargo build — Terminal', 'kitty', '38%', '1.1 GB', 'Terminal'], ['Spotify', 'spotify', '0.8%', '290 MB', 'Spotify'],
    ['Tài liệu — Files', 'nautilus', '0.2%', '96 MB', 'Files'],
  ];
  // Hand-picked monograms where the first letters would read oddly or clash.
  const MONO = { 'Visual Studio Code': 'VS', Terminal: '>_', 'Telegram Desktop': 'T', 'LibreOffice Writer': 'W', 'OBS Studio': 'O', Thunderbird: 'Tb' };
  const FILE_TINT = {
    folder: '#d39b1f', doc: '#2f6fd6', sheet: '#1f9d55', pdf: '#d64545', code: '#4b5b70', image: '#8b5cf6',
    sys: '#64748b', clip: '#0f8f86', calc: '#e08a0b', web: '#2f7fd6',
  };
  const CLIPS = ['cargo build --release', 'https://tiarun.vercel.app', IS_EN ? 'Q1 plan: ship v1.4' : 'Kế hoạch Q1: ra mắt v1.4', '#60dafa'];
  const FILE_ICON = {
    folder: 'M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z',
    doc: 'M7 3.5h7l4 4v13H7zM14 3.5v4h4M9.5 12h6M9.5 15h6M9.5 18h4',
    sheet: 'M5 4.5h14v15H5zM5 9.5h14M5 14.5h14M10 4.5v15',
    pdf: 'M7 3.5h7l4 4v13H7zM14 3.5v4h4M9.5 16.5h6',
    code: 'm9 8-4 4 4 4m6-8 4 4-4 4',
    image: 'M4.5 5.5h15v13h-15zM4.5 15l4.5-4 4 3.5 2.5-2 4 3.5M15.5 9.2h.01',
    sys: 'M12 3v8m-5.2-4.8a7.5 7.5 0 1 0 10.4 0',
    clip: 'M9 4.5h6v3H9zM8 6H6v14h12V6h-2',
    calc: 'M6 3.5h12v17H6zM8.5 6.5h7v3h-7zM9 13h.01M12 13h.01M15 13h.01M9 16.5h.01M12 16.5h.01M15 16.5h.01',
    web: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c2.5 2.4 2.5 14.6 0 17M12 3.5c-2.5 2.4-2.5 14.6 0 17',
  };

  const norm = (x) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  // Accent-insensitive ranking: exact, prefix, word start, then substring.
  function rank(name, q) {
    const n = norm(name), k = norm(q).trim();
    if (!k) return 0;
    if (n === k) return 1;
    if (n.startsWith(k)) return 2;
    const words = n.split(/[^a-z0-9]+/).filter(Boolean), parts = k.split(/\s+/);
    let i = 0;
    if (parts.every((p) => { while (i < words.length) if (words[i++].startsWith(p)) return true; return false; })) return 3;
    const flat = n.replace(/[^a-z0-9]/g, ''), kf = k.replace(/[^a-z0-9]/g, '');
    if (kf.length >= 2 && flat.includes(kf)) return 4;
    return -1;
  }
  // Bold the matched letters' span in the title (by position in the accent-free form).
  function highlight(name, q) {
    const k = norm(q).trim(), n = norm(name);
    const at = k ? n.indexOf(k) : -1;
    const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    if (at < 0) return esc(name);
    return esc(name.slice(0, at)) + '<b>' + esc(name.slice(at, at + k.length)) + '</b>' + esc(name.slice(at + k.length));
  }

  // A tiny arithmetic parser (no eval): + - * / % ^, parentheses, hex and binary literals.
  function calc(expr) {
    const src = expr.replace(/\s+/g, '').replace(/[x×]/gi, (m, i, str) => (str[i - 1] === '0' && !/\d/.test(str[i - 2] || '') ? m : '*')).replace(/÷/g, '/');
    if (!/^[\d.+\-*/%^()a-fA-FxXbB]+$/.test(src) || !/[\da-f)]$/i.test(src)) return null;
    let i = 0;
    const peek = () => src[i];
    function num() {
      const m = /^(0x[0-9a-f]+|0b[01]+|\d+(?:\.\d+)?|\.\d+)/i.exec(src.slice(i));
      if (!m) throw 0;
      i += m[0].length;
      return /^0[xb]/i.test(m[0]) ? parseInt(m[0].slice(2), /^0x/i.test(m[0]) ? 16 : 2) : parseFloat(m[0]);
    }
    function atom() {
      if (peek() === '-') { i++; return -atom(); }
      if (peek() === '(') { i++; const v = sum(); if (src[i++] !== ')') throw 0; return v; }
      return num();
    }
    function pow() { const b = atom(); if (peek() === '^') { i++; return b ** pow(); } return b; }
    function prod() {
      let v = pow();
      while ('*/%'.includes(peek() || '_')) { const op = src[i++], r = pow(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; }
      return v;
    }
    function sum() {
      let v = prod();
      while (peek() === '+' || peek() === '-') { const op = src[i++], r = prod(); v = op === '+' ? v + r : v - r; }
      return v;
    }
    try {
      const v = sum();
      if (i !== src.length || !Number.isFinite(v)) return null;
      // A bare number is not a calculation, except hex/binary which show their decimal value.
      if (/^\d+(\.\d+)?$/.test(src)) return null;
      return v;
    } catch { return null; }
  }
  const UNITS = {
    km: ['len', 1000], m: ['len', 1], cm: ['len', 0.01], mm: ['len', 0.001], mi: ['len', 1609.344], mile: ['len', 1609.344], miles: ['len', 1609.344],
    ft: ['len', 0.3048], feet: ['len', 0.3048], in: ['len', 0.0254], inch: ['len', 0.0254],
    kg: ['mass', 1], g: ['mass', 0.001], lb: ['mass', 0.45359237], lbs: ['mass', 0.45359237], oz: ['mass', 0.028349523125],
    l: ['vol', 1], ml: ['vol', 0.001], gal: ['vol', 3.785411784],
    c: ['temp'], f: ['temp'], k: ['temp'],
  };
  function convert(q) {
    const m = /^\s*(-?[\d.]+)\s*([a-z]+)\s+(?:to|in|sang|ra)\s+([a-z]+)\s*$/i.exec(norm(q));
    if (!m) return null;
    const v = parseFloat(m[1]), a = UNITS[m[2]], b = UNITS[m[3]];
    if (!a || !b || a[0] !== b[0] || Number.isNaN(v)) return null;
    let out;
    if (a[0] === 'temp') {
      const toC = { c: (x) => x, f: (x) => (x - 32) * 5 / 9, k: (x) => x - 273.15 }[m[2]](v);
      out = { c: toC, f: toC * 9 / 5 + 32, k: toC + 273.15 }[m[3]];
    } else out = v * a[1] / b[1];
    return { value: out, unit: m[3], from: `${m[1]} ${m[2]}` };
  }
  const fmt = (v) => {
    const r = Math.abs(v) >= 1e15 ? v.toExponential(6) : String(Math.round(v * 1e4) / 1e4);
    return r;
  };

  let scope = 'apps', selected = 0, rows = [];
  // Every icon is the same squircle tile: a soft gradient of one colour with a monogram or a line glyph.
  function icon(kind, color, letter) {
    if (color) {
      const cls = letter === '>_' ? ' mono' : letter.length > 1 ? ' two' : '';
      return `<span class="demo-icon${cls}" style="--tile:${color}" aria-hidden="true"><span>${letter.replace('>', '&gt;')}</span></span>`;
    }
    return `<span class="demo-icon" style="--tile:${FILE_TINT[kind]}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${FILE_ICON[kind]}"/></svg></span>`;
  }
  const mono = (name) => MONO[name] || name.charAt(0).toUpperCase();
  const appTile = (name) => { const a = APPS.find((x) => x[0] === name); return icon(null, a ? a[2] : '#64748b', mono(name)); };

  function build(q) {
    const raw = q.trim();
    let s = scope, body = raw;
    const pre = /^@(\w*)\s*(.*)$/.exec(raw);
    if (pre) {
      const tag = pre[1].toLowerCase();
      body = pre[2];
      if (tag === 'f') s = 'files';
      else if (tag === 'w') s = 'windows';
      else if (tag === 'c') s = 'clip';
      else if (tag === 'sys') s = 'sys';
      else return [{ html: `<div><div class="demo-title">@f · @w · @c · @sys</div><div class="demo-sub">${IS_EN ? 'Built-in modes' : 'Các chế độ có sẵn'}</div></div>`, icon: icon('code'), act: null }];
    }
    setScopeUi(s);
    if (s === 'apps' && raw) {
      const conv = convert(raw);
      if (conv) return [{ icon: icon('calc'), html: `<div><div class="demo-title demo-big">${fmt(conv.value)} ${conv.unit}</div><div class="demo-sub">${conv.from} · ${T.calcSub}</div></div>`, act: () => T.copy(`${fmt(conv.value)} ${conv.unit}`) }];
      const val = calc(raw);
      if (val !== null) return [{ icon: icon('calc'), html: `<div><div class="demo-title demo-big">= ${fmt(val)}</div><div class="demo-sub">${raw} · ${T.calcSub}</div></div>`, act: () => T.copy(fmt(val)) }];
    }
    const pick = (items, nameOf) => items
      .map((it, idx) => ({ it, idx, r: rank(nameOf(it), body) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r || a.idx - b.idx)
      .map((x) => x.it);
    let out = [];
    if (s === 'apps') out = pick(APPS, (a) => a[0]).map((a) => ({
      icon: appTile(a[0]), act: () => T.open(a[0]),
      html: `<div><div class="demo-title">${highlight(a[0], body)}</div><div class="demo-sub">${a[1]}</div></div>` }));
    else if (s === 'files') out = pick(FILES, (f) => f[0]).map((f) => ({
      icon: icon(f[2]), act: () => T.open(f[0]),
      html: `<div><div class="demo-title">${highlight(f[0], body)}</div><div class="demo-sub">${f[1]}</div></div>` }));
    else if (s === 'windows') out = pick(WINDOWS, (w) => w[0]).map((w) => ({
      icon: appTile(w[4]), act: () => T.focus(w[0]),
      html: `<div><div class="demo-title">${highlight(w[0], body)}</div><div class="demo-sub">${w[1]}</div></div><span class="demo-meta">${w[2]} · ${w[3]}</span>` }));
    else if (s === 'clip') out = pick(CLIPS, (c) => c).map((c, n) => ({
      icon: icon('clip'), act: () => T.copy(c),
      html: `<div><div class="demo-title">${highlight(c, body)}</div><div class="demo-sub">${T.clipSub(2 + n * 7)}</div></div>` }));
    else if (s === 'sys') out = pick(T.sysItems, (x) => `${x[0]} ${x[1]}`).map((x) => ({
      icon: icon('sys'), act: () => T.sys(x[0]),
      html: `<div><div class="demo-title">${highlight(x[0], body)}</div><div class="demo-sub">${x[1]}</div></div>` }));
    if (!out.length && body) out = [{ icon: icon('web'), act: () => T.open(T.web(body)), html: `<div><div class="demo-title">${T.web(body.replace(/[<>&"]/g, ''))}</div><div class="demo-sub">${T.webSub}</div></div>` }];
    return out.slice(0, 6);
  }

  function setScopeUi(s) {
    scopeButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scope === s)));
  }
  function render() {
    rows = build(input.value);
    if (selected >= rows.length) selected = 0;
    list.innerHTML = '';
    rows.forEach((row, n) => {
      const li = document.createElement('li');
      li.id = `demo-opt-${n}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(n === selected));
      li.style.animationDelay = `${n * 25}ms`;
      li.innerHTML = row.icon + row.html;
      li.addEventListener('mousemove', () => { if (selected !== n) { selected = n; paintSelection(); } });
      li.addEventListener('click', () => { selected = n; paintSelection(); run(); });
      list.appendChild(li);
    });
    paintSelection();
  }
  function paintSelection() {
    [...list.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === selected)));
    input.setAttribute('aria-activedescendant', rows.length ? `demo-opt-${selected}` : '');
  }
  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1600);
  }
  function run() { const row = rows[selected]; if (row && row.act) toast(row.act()); }

  // ----- auto-typing until the visitor takes over -----
  const SAMPLES = exampleButtons.map((b) => b.dataset.q);
  let touched = false, typing = null, sampleIndex = 0, visible = false;
  function stopTyping() { clearTimeout(typing); typing = null; }
  function markExample(q) { exampleButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.q === q))); }
  function typeSample() {
    if (touched || !visible || document.hidden) return;
    const q = SAMPLES[sampleIndex % SAMPLES.length];
    markExample(q);
    let n = 0;
    (function step() {
      if (touched || !visible || document.hidden) { typing = null; return; }
      input.value = q.slice(0, ++n);
      selected = 0; scope = 'apps'; render();
      if (n < q.length) { typing = setTimeout(step, 75 + Math.random() * 60); return; }
      typing = setTimeout(() => { sampleIndex++; input.value = ''; render(); typing = setTimeout(typeSample, 450); }, 2200);
    })();
  }
  function takeOver() { if (!touched) { touched = true; stopTyping(); markExample(null); } }

  input.addEventListener('focus', () => { if (!touched) { takeOver(); input.value = ''; scope = 'apps'; render(); } });
  input.addEventListener('input', () => { takeOver(); selected = 0; markExample(input.value); render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length) { selected = (selected + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length; paintSelection(); }
    } else if (e.key === 'Enter') { e.preventDefault(); run(); }
    else if (e.key === 'Tab' && !input.value.startsWith('@')) {
      // Like the app, Tab cycles the scope. Esc first, then Tab, to leave the demo.
      e.preventDefault();
      const order = ['apps', 'files', 'windows'];
      scope = order[(order.indexOf(scope) + (e.shiftKey ? 2 : 1)) % 3];
      selected = 0; render();
    } else if (e.key === 'Escape') {
      if (input.value) { input.value = ''; render(); } else input.blur();
    }
  });
  scopeButtons.forEach((b) => b.addEventListener('click', () => {
    takeOver(); scope = b.dataset.scope;
    if (input.value.startsWith('@')) input.value = '';
    selected = 0; render(); input.focus({ preventScroll: true });
  }));
  exampleButtons.forEach((b) => b.addEventListener('click', () => {
    takeOver(); input.value = b.dataset.q; scope = 'apps'; selected = 0; markExample(b.dataset.q); render();
    input.focus({ preventScroll: true });
  }));

  render();
  if (reduceMotion) { touched = true; input.value = SAMPLES[0] || ''; markExample(input.value); render(); return; }
  // Only animate while the demo is on screen and the tab is visible.
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !typing) typeSample(); else if (!visible) stopTyping();
  }, { threshold: 0.35 });
  io.observe(demo);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopTyping(); else if (visible && !typing) typeSample();
  });
}

initThemes();
initDemo();
showPlatformDownload();
updateDownloads();
initDonateDialog();
