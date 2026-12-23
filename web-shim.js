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
    const br = document.createElement('div'); br.id = 'm-bar'; document.body.appendChild(br);
    const sh = document.createElement('div'); sh.id = 'm-shade'; sh.onclick = () => document.body.classList.remove('nav-open'); document.body.appendChild(sh);
    document.addEventListener('click', e => { if (e.target.closest('#nav-links a')) document.body.classList.remove('nav-open'); }, true);
  });
  // phone: the page itself never moves sideways, so a table wider than its place was cut with no way to reach the rest.
  // Such a table gets its own sideways scroll (class m-wide). Tables that already sit in a scrolling box only get the hint (m-more).
  const phone = window.matchMedia('(max-width: 820px)');
  const boxed = t => { for (let p = t.parentElement; p && p !== document.body; p = p.parentElement) { if (p.classList.contains('modal-bg')) return false; if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; } return false; };
  let due = 0;
  function fitTables() {
    due = 0;
    const all = [...document.querySelectorAll('#page table, #modals table')].filter(t => !t.parentElement.closest('table'));
    all.forEach(t => t.classList.remove('m-wide'));
    const wraps = [...document.querySelectorAll('#page .tbl-wrap, #modals .tbl-wrap')];
    if (!phone.matches) { wraps.forEach(w => w.classList.remove('m-more')); return; }
    const keep = new Map(all.filter(t => t._mx).map(t => [t, t._mx]));
    const wide = all.filter(t => t.offsetWidth && !boxed(t) && (t.offsetWidth > t.parentElement.clientWidth + 1 || t.getBoundingClientRect().left < -1 || t.getBoundingClientRect().right > document.documentElement.clientWidth + 1));
    wide.forEach(t => { t.classList.add('m-wide'); if (keep.has(t)) t.scrollLeft = keep.get(t); if (!t._mw) { t._mw = 1; t.addEventListener('scroll', () => { if (t.classList.contains('m-wide')) t._mx = t.scrollLeft; }, { passive: true }); } });
    wraps.forEach(w => w.classList.toggle('m-more', w.scrollWidth > w.clientWidth + 2));
  }
  const fitSoon = () => { if (!due) due = setTimeout(fitTables, 60); };
  document.addEventListener('DOMContentLoaded', () => {
    const mo = new MutationObserver(fitSoon), ro = window.ResizeObserver ? new ResizeObserver(fitSoon) : null;
    for (const id of ['page', 'modals']) { const el = document.getElementById(id); if (!el) continue; mo.observe(el, { childList: true, subtree: true }); if (ro) ro.observe(el); }
    document.addEventListener('toggle', fitSoon, true); phone.addEventListener?.('change', fitSoon);
  });
})();
