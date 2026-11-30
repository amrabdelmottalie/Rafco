/* RAFCO ERP — web / iPhone version: replaces the desktop bridge */
(function () {
  const CFG = { supabaseUrl: 'https://wvrybnzbhczcopgwcjkh.supabase.co', supabaseKey: 'sb_publishable_qh4mMYxf9ZajrTqUT4bkbQ_EpMEJO-w' };
  let ver = '';
  window.IS_WEB = true;
  window.desktop = {
    getConfig: async () => CFG,
    setConfig: async () => true,
    version: async () => { if (!ver) { try { ver = (await (await fetch('version.json', { cache: 'no-store' })).json()).ui + ' (web)'; } catch (e) { ver = 'web'; } } return ver; },
    shellVersion: async () => 'web',
    print: async () => { window.print(); return true; },
    pdf: async (name) => { const t = document.title; document.title = (name || 'RAFCO').replace(/\.pdf$/i, '');   // the saved PDF takes the page title (iPhone / Safari print is async → restore after printing)
      let done = false; const back = () => { if (done) return; done = true; document.title = t; window.removeEventListener('afterprint', back); };
      window.addEventListener('afterprint', back); window.print(); setTimeout(back, 120000); return name; }
  };
  // update notice: checks when the app is opened / brought back to the screen, and every 5 minutes
  let first = null;
  async function chk() {
    try {
      const j = await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json();
      if (first === null) { first = j.ui; return; }
      if (j.ui !== first && !document.getElementById('upd-bar')) {
        const b = document.createElement('div'); b.id = 'upd-bar';
        b.innerHTML = '<span>🔔 تحديث جديد للبرنامج (v' + j.ui + ')' + (j.notes ? ' — ' + String(j.notes).replace(/[<>&]/g, '') : '') + '</span> <button class="btn sm green">تحديث الآن</button>';
        b.querySelector('button').onclick = () => location.replace(location.pathname + '?v=' + j.ui);
        document.body.appendChild(b);
        try { navigator.setAppBadge && navigator.setAppBadge(1); } catch (e) {}
      }
    } catch (e) {}
  }
  chk(); setInterval(chk, 300000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') chk(); });
  window.addEventListener('focus', chk);
  // phone menu
  document.addEventListener('DOMContentLoaded', () => {
    const t = document.createElement('button'); t.id = 'm-menu'; t.type = 'button'; t.setAttribute('aria-label', 'Menu'); t.innerHTML = '☰';
    t.onclick = () => document.body.classList.toggle('nav-open'); document.body.appendChild(t);
    const sh = document.createElement('div'); sh.id = 'm-shade'; sh.onclick = () => document.body.classList.remove('nav-open'); document.body.appendChild(sh);
    document.addEventListener('click', e => { if (e.target.closest('#nav-links a')) document.body.classList.remove('nav-open'); }, true);
  });
})();
