/* RAFCO ERP — offline DEMO loader. Decrypts the data on the phone, then starts the normal program on a fake
   in-memory database. Nothing is sent to the real system; everything is lost when the app is closed. */
(function () {
  'use strict';
  const SCRIPTS = window.__DEMO_SCRIPTS;
  const ROLES = { admin: 'مدير (CEO)', pm: 'مدير مشاريع', sales: 'مبيعات', procurement: 'مشتريات', storekeeper: 'أمين مخزن', engineering: 'هندسة', engineer: 'مهندس', dept_head: 'رئيس قسم', fabrication: 'تصنيع', installation: 'تركيب', qa: 'جودة QA/QC', maintenance: 'صيانة', fleet: 'تحركات', hr: 'موارد بشرية', accountant: 'محاسب', viewer: 'مشاهد' };
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
  window.IS_WEB = true;
  window.desktop = {
    getConfig: async () => ({ supabaseUrl: location.origin + '/demo-db', supabaseKey: 'demo' }), setConfig: async () => true,
    version: async () => 'DEMO', shellVersion: async () => 'web', checkUpdate: async () => null, applyUpdate: () => {},
    print: async () => { window.print(); return true; }, pdf: async n => { window.print(); return n; }, docxToPdf: async () => { throw new Error('مش متاح في نسخة التجربة'); }
  };
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  const gate = document.getElementById('demo-gate'), msg = document.getElementById('dg-msg');
  async function decrypt(pw) {
    const buf = new Uint8Array(await (await fetch('seed.enc')).arrayBuffer());
    const salt = buf.slice(0, 16), iv = buf.slice(16, 28), ct = buf.slice(28);
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    const txt = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return JSON.parse(txt);
  }
  function loadScripts(i) {
    if (i >= SCRIPTS.length) return;
    const s = document.createElement('script'); s.src = SCRIPTS[i]; s.async = false;
    s.onload = () => loadScripts(i + 1); s.onerror = () => { msg.textContent = 'تعذر تحميل ' + SCRIPTS[i]; };
    document.body.appendChild(s);
  }
  function bar(role) {
    const b = document.createElement('div'); b.id = 'demo-bar';
    b.innerHTML = `🧪 نسخة تجربة — مفيش حاجة بتتحفظ أو بتتبعت · الدور: <select id="demo-role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === role ? 'selected' : ''}>${v}</option>`).join('')}</select> <button type="button" id="demo-reset">🔄 من الأول</button>`;
    document.body.appendChild(b);
    b.querySelector('#demo-role').onchange = e => { ls.set('demo_role', e.target.value); location.reload(); };
    b.querySelector('#demo-reset').onclick = () => location.reload();
  }
  function menu() {   // phone menu (same as the web version)
    const t = document.createElement('button'); t.id = 'm-menu'; t.type = 'button'; t.innerHTML = '☰'; t.onclick = () => document.body.classList.toggle('nav-open'); document.body.appendChild(t);
    const sh = document.createElement('div'); sh.id = 'm-shade'; sh.onclick = () => document.body.classList.remove('nav-open'); document.body.appendChild(sh);
    document.addEventListener('click', e => { if (e.target.closest('#nav-links a')) document.body.classList.remove('nav-open'); }, true);
  }
  async function go(pw) {
    msg.textContent = 'جاري فتح البيانات…';
    let data;
    try { data = await decrypt(pw); } catch (e) { ls.del('demo_pw'); msg.textContent = 'الباسورد غلط'; return; }
    ls.set('demo_pw', pw);
    const role = ROLES[ls.get('demo_role')] ? ls.get('demo_role') : 'admin';
    const prof = data.tables.profiles.find(p => p.role === role) || data.tables.profiles[0];
    window.__SEED_OBJ = { tables: data.tables, fks: data.fks, role, uid: prof.id };
    gate.remove(); bar(role); menu(); loadScripts(0);
  }
  document.getElementById('dg-form').onsubmit = e => { e.preventDefault(); go(document.getElementById('dg-pw').value.trim()); };
  const saved = ls.get('demo_pw'); if (saved) go(saved);
})();
