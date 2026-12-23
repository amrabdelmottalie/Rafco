// RAFCO ERP for macOS. Same job as the Windows program: shows the screens in src/ and
// updates them from the app-updates folder on Supabase.
const { app, BrowserWindow, ipcMain, shell, Menu, dialog, net } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const SHELL_VERSION = app.getVersion();
const BUNDLED_UI = path.join(__dirname, 'src');
const UI_ROOT = () => path.join(app.getPath('userData'), 'ui');
const PDF_OPTIONS = { pageSize: 'A4', printBackground: true, margins: { top: 0.4, bottom: 0.5, left: 0.4, right: 0.4 } };
let win = null;
let current = null;      // { version, dir } of the screens being shown
let pending = null;      // newer screens downloaded while running
let checking = null;     // the update check in progress

// ---------------- connection settings ----------------
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } };
function readConfig() {
  for (const p of [path.join(app.getPath('userData'), 'config.json'), path.join(__dirname, 'config.json')]) {
    const c = readJson(p);
    if (c && c.supabaseUrl && c.supabaseKey) return c;
  }
  return {};
}

// ---------------- versions and online updates ----------------
const cmp = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};
const bundledUi = () => ({ version: (readJson(path.join(BUNDLED_UI, 'version.json')) || {}).ui || '0.0.0', dir: BUNDLED_UI });

function bestUi() {
  const bundled = bundledUi(), cached = readJson(path.join(UI_ROOT(), 'current.json'));
  if (cached && cached.version && fs.existsSync(path.join(cached.dir, 'index.html')) && cmp(cached.version, bundled.version) > 0 &&
      (!cached.minShell || cmp(SHELL_VERSION, cached.minShell) >= 0)) return cached;
  return bundled;
}

async function getBuf(url) {
  const r = await net.fetch(url + '?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
  return Buffer.from(await r.arrayBuffer());
}

// Downloads newer screens into userData/ui/<version>. Returns them, or null if there are none.
async function checkForUpdate() {
  const cfg = readConfig();
  if (!cfg.supabaseUrl) return null;
  const base = cfg.supabaseUrl.replace(/\/+$/, '') + '/storage/v1/object/public/app-updates/';
  const man = JSON.parse((await getBuf(base + 'manifest.json')).toString('utf8'));
  const have = pending || current;
  if (!man.version || !have || cmp(man.version, have.version) <= 0) return null;
  if (!/^\d+(\.\d+)*$/.test(man.version)) throw new Error('bad version');
  if (man.minShell && cmp(SHELL_VERSION, man.minShell) < 0) return { version: man.version, needsInstaller: true, notes: man.notes };
  const dir = path.join(UI_ROOT(), man.version), tmp = dir + '.part';
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  for (const f of man.files) {
    const to = path.join(tmp, f.p);
    if (!to.startsWith(tmp + path.sep)) throw new Error('bad path');
    const buf = await getBuf(base + man.folder + '/' + f.p);
    if (crypto.createHash('sha256').update(buf).digest('hex') !== f.h) throw new Error('checksum mismatch: ' + f.p);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, buf);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
  const rec = { version: man.version, dir, minShell: man.minShell || null, notes: man.notes || '' };
  fs.writeFileSync(path.join(UI_ROOT(), 'current.json'), JSON.stringify(rec, null, 2));
  for (const d of fs.readdirSync(UI_ROOT())) {   // older downloads
    const full = path.join(UI_ROOT(), d);
    if (d !== 'current.json' && full !== dir && full !== current.dir) fs.rmSync(full, { recursive: true, force: true });
  }
  return rec;
}

function backgroundCheck() {
  checking = checking || (async () => {
    try {
      const u = await checkForUpdate();
      if (!u) return;
      if (u.needsInstaller) { if (win) win.webContents.send('update:installer', u); return; }
      pending = u;
      if (win) win.webContents.send('update:ready', { version: u.version, notes: u.notes });
    } catch (e) { console.error('update failed', e); } finally { checking = null; }
  })();
  return checking;
}

// ---------------- what the screens can ask for ----------------
ipcMain.handle('config:get', () => readConfig());
ipcMain.handle('config:set', (e, cfg) => {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(path.join(app.getPath('userData'), 'config.json'), JSON.stringify(cfg, null, 2));
  return true;
});
ipcMain.handle('app:version', () => current.version);
ipcMain.handle('app:shellVersion', () => SHELL_VERSION);
ipcMain.handle('update:check', async () => { await backgroundCheck(); return pending ? pending.version : null; });
ipcMain.handle('update:apply', () => { if (pending) { current = pending; pending = null; showUi(); } return true; });
ipcMain.handle('app:print', e => new Promise(res => e.sender.print({ printBackground: true }, ok => res(ok))));
ipcMain.handle('app:pdfBytes', async e => new Uint8Array(await e.sender.printToPDF(PDF_OPTIONS)));
ipcMain.handle('app:capture', async e => new Uint8Array((await e.sender.capturePage()).toPNG()));
ipcMain.handle('app:pdf', async (e, defaultName) => {
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
    defaultPath: path.join(app.getPath('documents'), defaultName || 'document.pdf'),
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, await e.sender.printToPDF(PDF_OPTIONS));
  shell.openPath(filePath);
  return filePath;
});

// ---------------- window ----------------
const showUi = () => win.loadFile(path.join(current.dir, 'index.html'));
const openOutside = url => { if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url); };

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 860, minWidth: 1000, minHeight: 640,
    title: 'RAFCO ERP', backgroundColor: '#f4f6f9',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, plugins: true }
  });
  // files the screens show (PDF, print pages) open in a window here, web links in the browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^blob:|^about:blank/.test(url) || url === '') return { action: 'allow', overrideBrowserWindowOptions: { width: 1100, height: 860, title: 'RAFCO ERP' } };
    openOutside(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); openOutside(url); } });
  // broken downloaded screens must never lock people out: go back to the installed ones
  win.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && current.dir !== BUNDLED_UI) { current = bundledUi(); showUi(); }
  });
  win.on('closed', () => { win = null; });
  current = bestUi();
  showUi();
}

// A Mac needs a menu: copy, paste and select all work through it.
function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }
    ] },
    { role: 'windowMenu' }
  ]));
}

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  setTimeout(backgroundCheck, 4000);
  setInterval(backgroundCheck, 30 * 60 * 1000);
});
app.on('window-all-closed', () => app.quit());
