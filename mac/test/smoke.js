// Opens the built program on a real Mac and checks what can be checked without signing in.
//   node test/smoke.js "/Applications/RAFCO ERP.app"
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { _electron } = require('playwright-core');

const bundle = process.argv[2], SHOTS = path.join(__dirname, '..', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (info !== '' ? '  ' + info : '')); };
const freshDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rafco-'));

async function open(executablePath, args) {
  const errors = [], app = await _electron.launch({ executablePath, args });
  const page = await app.firstWindow();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(() => /\d/.test(document.querySelector('#ver')?.textContent || ''), null, { timeout: 60000 });
  return { app, page, errors };
}

async function installedApp() {
  const { app, page, errors } = await open(path.join(bundle, 'Contents/MacOS/RAFCO ERP'), ['--user-data-dir=' + freshDir()]);
  await page.reload(); await page.waitForTimeout(3000);
  await page.screenshot({ path: path.join(SHOTS, `login-${process.arch}.png`) });
  const r = await page.evaluate(async () => ({
    ver: await desktop.version(), shell: await desktop.shellVersion(), cfg: await desktop.getConfig(), word: 'docxToPdf' in desktop,
    login: !!document.querySelector('input[type=password]')?.offsetParent,
    pdf: new TextDecoder().decode((await desktop.pdfBytes()).slice(0, 5)), png: [...(await desktop.capturePage()).slice(1, 4)],
    server: await fetch((await desktop.getConfig()).supabaseUrl + '/auth/v1/health', { headers: { apikey: (await desktop.getConfig()).supabaseKey } }).then(x => x.status)
  }));
  check('runs as ' + process.arch, (await app.evaluate(() => process.arch)) === process.arch);
  check('sign-in screen shows', r.login);
  check('screens version', /^\d+\.\d+\.\d+$/.test(r.ver), r.ver + ', shell ' + r.shell);
  check('reaches the server', r.server === 200, r.server);
  check('Word conversion is not offered', !r.word);
  check('PDF bytes', r.pdf === '%PDF-');
  check('screen picture', String.fromCharCode(...r.png) === 'PNG');
  const roles = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.flatMap(i => i.submenu.items.map(s => s.role)));
  check('copy and paste in the menu', roles.includes('copy') && roles.includes('paste'));
  const popup = app.waitForEvent('window', { timeout: 15000 });
  await page.evaluate(async () => { window.open(URL.createObjectURL(new Blob([await desktop.pdfBytes()], { type: 'application/pdf' })), '_blank'); });
  const w = await popup; await w.waitForTimeout(3000);
  check('a PDF opens in its own window', w.url().startsWith('blob:'), w.url().slice(0, 20));
  check('that window has no bridge', await w.evaluate(() => !window.desktop));
  await app.evaluate(async ({ BrowserWindow }) => { const p = BrowserWindow.getAllWindows().find(b => b.webContents.getURL().startsWith('blob:')); return (await p.webContents.capturePage()).toPNG().toString('base64'); })
    .then(b => fs.writeFileSync(path.join(SHOTS, `pdf-${process.arch}.png`), Buffer.from(b, 'base64')));
  check('no script errors', !errors.length, errors.join(' | '));
  await app.close();
}

// The same program carrying an old version number must fetch the live one by itself.
async function onlineUpdate() {
  const old = path.join(freshDir(), 'app'), data = freshDir();
  fs.cpSync(path.join(__dirname, '..', 'work', 'app'), old, { recursive: true });
  const cfg = JSON.parse(fs.readFileSync(path.join(old, 'config.json')));
  const man = await (await fetch(cfg.supabaseUrl + '/storage/v1/object/public/app-updates/manifest.json?t=' + Date.now())).json();
  const differ = man.files.filter(f => { const p = path.join(old, 'src', f.p); return !fs.existsSync(p) || crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') !== f.h; });
  check(`bundled screens equal the live ${man.version} (${man.files.length} files)`, !differ.length, differ.map(f => f.p).join(', '));
  fs.writeFileSync(path.join(old, 'src', 'version.json'), '{"ui":"2.0.0"}');
  const electron = require('electron');
  let { app, page } = await open(electron, [old, '--user-data-dir=' + data]);
  check('starts on the old screens', (await page.evaluate(() => desktop.version())) === '2.0.0');
  const got = await page.evaluate(() => desktop.checkUpdate());
  check('downloads the live version', got === man.version, got);
  await page.evaluate(() => { desktop.applyUpdate(); }).catch(() => {});
  await page.waitForTimeout(6000);
  check('shows it', (await page.evaluate(() => desktop.version())) === man.version && page.url().includes('/ui/'), page.url().slice(-40));
  await app.close();
  ({ app, page } = await open(electron, [old, '--user-data-dir=' + data]));
  check('keeps it after closing and opening', (await page.evaluate(() => desktop.version())) === man.version);
  await app.close();
}

(async () => {
  console.log(execFileSync('sw_vers').toString().trim());
  await installedApp();
  if (fs.existsSync(path.join(__dirname, '..', 'work', 'app'))) await onlineUpdate();
  console.log(bad ? bad + ' failed' : 'all passed');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
