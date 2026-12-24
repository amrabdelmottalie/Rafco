// Opens the built program on a real Mac and checks what can be checked without signing in.
//   node test/smoke.js "/Applications/RAFCO ERP.app" arm64|x64
//   node test/smoke.js --source         the same checks on the unpacked program, on any system
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { _electron } = require('playwright-core');

const SOURCE = process.argv[2] === '--source', bundle = process.argv[2], ARCH = SOURCE ? process.arch : process.argv[3], SHOTS = path.join(__dirname, '..', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (info !== '' ? '  ' + info : '')); };
const freshDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rafco-'));

async function open(executablePath, args) {
  const errors = [], app = await _electron.launch({ executablePath, args: process.platform === 'linux' ? ['--no-sandbox', ...args] : args });
  const page = await app.firstWindow();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(() => /\d/.test(document.querySelector('#ver')?.textContent || ''), null, { timeout: 60000 });
  return { app, page, errors };
}

async function installedApp() {
  const { app, page, errors } = SOURCE
    ? await open(require('electron'), [path.join(__dirname, '..', 'work', 'app'), '--user-data-dir=' + freshDir()])
    : await open(path.join(bundle, 'Contents/MacOS/RAFCO ERP'), ['--user-data-dir=' + freshDir()]);
  await page.reload(); await page.waitForTimeout(3000);
  await page.screenshot({ path: path.join(SHOTS, `login-${ARCH}.png`) });
  const r = await page.evaluate(async () => ({
    ver: await desktop.version(), shell: await desktop.shellVersion(), cfg: await desktop.getConfig(), word: 'docxToPdf' in desktop,
    login: !!document.querySelector('input[type=password]')?.offsetParent,
    pdf: new TextDecoder().decode((await desktop.pdfBytes()).slice(0, 5)), png: [...(await desktop.capturePage()).slice(1, 4)],
    server: await fetch((await desktop.getConfig()).supabaseUrl + '/auth/v1/health', { headers: { apikey: (await desktop.getConfig()).supabaseKey } }).then(x => x.status)
  }));
  check('runs as ' + ARCH, (await app.evaluate(() => process.arch)) === ARCH);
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
    .then(b => fs.writeFileSync(path.join(SHOTS, `pdf-${ARCH}.png`), Buffer.from(b, 'base64')));
  // what the screens use besides plain pages: background workers, WebAssembly, live messages, saving a file, writing Excel
  const more = await page.evaluate(async () => {
    const cfg = await desktop.getConfig(), wait = (p, ms = 20000) => Promise.race([p, new Promise(r => setTimeout(() => r('timeout'), ms))]);
    const worker = await wait(new Promise(r => { const w = new Worker(new URL('nest/nestworker.js', location.href).href); w.onerror = e => r('error ' + e.message); setTimeout(() => { w.terminate(); r('ok'); }, 2000); }));
    const wasm = await WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => 'ok', e => String(e));
    const live = await wait(new Promise(r => { const w = new WebSocket(cfg.supabaseUrl.replace('https', 'wss') + '/realtime/v1/websocket?vsn=1.0.0&apikey=' + cfg.supabaseKey); w.onopen = () => { w.close(); r('ok'); }; w.onerror = () => r('error'); }));
    const signIn = await fetch(cfg.supabaseUrl + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: cfg.supabaseKey, 'content-type': 'application/json' }, body: '{}' }).then(x => x.status);
    localStorage.setItem('mac-test', '1');
    return { worker, wasm, live, signIn, kept: localStorage.getItem('mac-test'), mic: !!navigator.mediaDevices?.getUserMedia };
  });
  check('nesting worker starts', more.worker === 'ok', more.worker);
  check('WebAssembly runs', more.wasm === 'ok', more.wasm);
  check('live messages connect', more.live === 'ok', more.live);
  check('sign-in service answers', more.signIn >= 400 && more.signIn < 500, more.signIn);
  check('keeps its data', more.kept === '1');
  check('microphone and camera can be asked for', more.mic);
  const saved = path.join(freshDir(), 'file.txt');
  await app.evaluate(({ session }, to) => { global.saved = new Promise(r => session.defaultSession.once('will-download', (e, item) => { item.setSavePath(to); item.once('done', (x, state) => r(state)); })); }, saved);
  await page.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['رافكو'])); a.download = 'file.txt'; a.click(); });
  check('saves a file', (await app.evaluate(() => global.saved)) === 'completed' && fs.readFileSync(saved, 'utf8') === 'رافكو');
  const real = errors.filter(e => !/status of 400/.test(e));   // the empty sign-in above is refused on purpose
  check('no script errors', !real.length, real.join(' | '));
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
  if (!SOURCE) console.log(execFileSync('sw_vers').toString().trim());
  await installedApp();
  if (fs.existsSync(path.join(__dirname, '..', 'work', 'app'))) await onlineUpdate();
  console.log(bad ? bad + ' failed' : 'all passed');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
