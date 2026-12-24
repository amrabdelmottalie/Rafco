// Builds the two .dmg files in dist/ (Apple silicon and Intel) on a Mac, from the web copy at the root of this repository.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..'), WORK = path.join(__dirname, 'work'), DIST = path.join(__dirname, 'dist');
const WEB_ONLY = ['.nojekyll', 'web-shim.js', 'web.css', 'manifest.webmanifest', 'drive_ok.html', 'privacy.html',
  'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'];
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

function prepareApp() {
  const appDir = path.join(WORK, 'app'), src = path.join(appDir, 'src');
  fs.cpSync(path.join(__dirname, 'app'), appDir, { recursive: true });
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0')
    .filter(f => f && !/^(demo|mac|\.github)\//.test(f) && !WEB_ONLY.includes(f));
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(src, f));
  }
  // the desktop page is the web page without the phone tags and the web bridge
  const web = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const page = web.replace(/<meta name="viewport"[\s\S]*?<link rel="stylesheet" href="web\.css">\n/, '').replace('<script src="web-shim.js"></script>\n', '');
  if (/web\.css|web-shim|name="viewport"/.test(page)) throw new Error('index.html changed: the web-only lines were not removed');
  fs.writeFileSync(path.join(src, 'index.html'), page);
  // the server address and its public key are the ones the web copy uses
  const m = fs.readFileSync(path.join(ROOT, 'web-shim.js'), 'utf8').match(/supabaseUrl: '([^']+)', supabaseKey: '([^']+)'/);
  if (!m) throw new Error('web-shim.js changed: no server address found');
  fs.writeFileSync(path.join(appDir, 'config.json'), JSON.stringify({ supabaseUrl: m[1], supabaseKey: m[2] }, null, 2));
  return appDir;
}

function makeIcon() {
  const set = path.join(WORK, 'icon.iconset'), icns = path.join(WORK, 'icon.icns');
  fs.mkdirSync(set, { recursive: true });
  for (const s of [16, 32, 128, 256, 512]) for (const x of [1, 2])
    execFileSync('sips', ['-z', String(s * x), String(s * x), path.join(__dirname, 'icon.png'), '--out', path.join(set, `icon_${s}x${s}${x === 2 ? '@2x' : ''}.png`)]);
  run('iconutil', ['-c', 'icns', set, '-o', icns]);
  return icns;
}

(async () => {
  for (const d of [WORK, DIST]) fs.rmSync(d, { recursive: true, force: true });
  const dir = prepareApp();
  if (process.argv.includes('--app-only')) return;
  const icon = makeIcon();
  const { packager } = await import('@electron/packager');
  const outs = await packager({
    dir, icon, out: path.join(WORK, 'out'), platform: 'darwin', arch: ['arm64', 'x64'], asar: true, prune: false,
    electronVersion: require('./package.json').devDependencies.electron,
    appBundleId: 'com.rafcosteel.erp', appCategoryType: 'public.app-category.business',
    extendInfo: {
      NSMicrophoneUsageDescription: 'RAFCO ERP uses the microphone for calls between staff.',
      NSCameraUsageDescription: 'RAFCO ERP uses the camera for video calls and photos.'
    }
  });
  fs.mkdirSync(DIST);
  for (const out of outs) {
    const bundle = path.join(out, 'RAFCO ERP.app'), name = out.endsWith('arm64') ? 'AppleSilicon' : 'Intel';
    // No Apple Developer account yet, so this is only a local signature. Apple silicon
    // refuses to start a program without one. macOS still warns on the first opening.
    run('codesign', ['--force', '--deep', '--sign', '-', bundle]);
    run('codesign', ['--verify', '--deep', '--strict', bundle]);
    const disk = path.join(WORK, 'disk-' + name);
    fs.mkdirSync(disk);
    run('ditto', [bundle, path.join(disk, 'RAFCO ERP.app')]);
    fs.symlinkSync('/Applications', path.join(disk, 'Applications'));
    fs.copyFileSync(path.join(__dirname, 'first-open.txt'), path.join(disk, 'اقرأني - أول مرة.txt'));
    run('hdiutil', ['create', '-volname', 'RAFCO ERP', '-srcfolder', disk, '-fs', 'HFS+', '-format', 'UDZO', path.join(DIST, `RAFCO-ERP-Mac-${name}.dmg`)]);
  }
})().catch(e => { console.error(e); process.exit(1); });
