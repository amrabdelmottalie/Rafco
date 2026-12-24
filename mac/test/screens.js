// Opens every page of the menu on made-up empty data, inside the built program's own engine.
//   node test/screens.js        (needs work/app from build.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron } = require('playwright-core');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rafco-')), app = path.join(tmp, 'app');
  fs.cpSync(path.join(__dirname, '..', 'work', 'app'), app, { recursive: true });
  const uid = '00000000-0000-0000-0000-000000000001';
  const seed = { role: 'admin', uid, fks: {}, tables: { profiles: [{ id: uid, full_name: 'Test', role: 'admin', dept: null, active: true, email: 'test@example.com' }] } };
  const mock = fs.readFileSync(path.join(__dirname, '..', '..', 'demo', 'mock_sb.js'), 'utf8');
  fs.writeFileSync(path.join(app, 'src', 'supabase.js'), `window.__SEED_OBJ = ${JSON.stringify(seed)};\n` + mock);
  fs.writeFileSync(path.join(app, 'config.json'), '{"supabaseUrl":"http://127.0.0.1:9","supabaseKey":"test-test-test-test-test"}');
  const el = await _electron.launch({ executablePath: require('electron'), args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), app, '--user-data-dir=' + path.join(tmp, 'data')] });
  const page = await el.firstWindow(), errors = [];
  let where = 'start';
  page.on('pageerror', e => errors.push(where + ': ' + e.message.slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error' && process.env.VERBOSE) console.log(where, m.text().slice(0, 200)); });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#shell') && !document.querySelector('#shell').classList.contains('hidden'), null, { timeout: 30000 });
  const pages = await page.evaluate(() => [...new Set([...document.querySelectorAll('#nav-links a[data-p]')].map(a => a.dataset.p))]);
  for (const p of pages) {
    where = p;
    await page.evaluate(p => Promise.race([Promise.resolve(go(p)).catch(e => { setTimeout(() => { throw e; }); }), new Promise(r => setTimeout(r, 3000))]), p);
    await page.waitForTimeout(350);
    if (!(await page.evaluate(() => (document.querySelector('#page')?.innerText || '').trim().length))) errors.push(p + ': empty page');
    await page.evaluate(() => document.querySelectorAll('.modal-bg').forEach(m => m.remove()));
  }
  fs.mkdirSync(path.join(__dirname, '..', 'shots'), { recursive: true });
  await page.evaluate(() => go('home')); await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(__dirname, '..', 'shots', 'home.png') });
  console.log(pages.length + ' pages opened');
  for (const e of errors) console.log('FAIL ' + e);
  if (!errors.length) console.log('PASS every page opens without a script error');
  await el.close();
  process.exit(errors.length || pages.length < 10 ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
