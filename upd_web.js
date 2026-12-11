/* RAFCO ERP 2.17 — the web / phone version follows a new release by itself: every few minutes it checks
   version.json; a newer version shows a bar and reloads (a release marked "force" reloads without asking). */
(function () {
  if (window.desktop && window.desktop.checkUpdate) return;   // the desktop app has its own update screen
  const cmp = (a, b) => { const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
  // 2.22.1: the version this code was built as (bump with every release), so a phone still running older cached files is told to update
  const BUILT = '2.24.0';
  let mine = BUILT, shown = false;
  const get = async () => { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); return r.ok ? r.json() : null; };
  const reload = async () => { try { if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.update(); if (window.caches) for (const k of await caches.keys()) await caches.delete(k); } catch (e) { /* */ } location.reload(); };
  async function check() {
    try { const v = await get(); if (!v) return; if (!mine) { mine = v.ui; return; } if (shown || cmp(v.ui, mine) <= 0) return; shown = true;
      let b = $('#upd-bar'); if (!b) { b = document.createElement('div'); b.id = 'upd-bar'; document.body.appendChild(b); }
      let left = v.force ? 15 : 60;
      b.innerHTML = `${L('نسخة جديدة', 'New version')} <b class="ltr">v${esc(v.ui)}</b> — ${L('البرنامج هيتحدّث خلال', 'the program updates in')} <b id="upd-w">${left}</b> ${L('ثانية — احفظ شغلك', 'seconds — save your work')} <button class="btn sm green" id="upd-w-go">${L('حدّث دلوقتي', 'Update now')}</button>`;
      $('#upd-w-go').onclick = reload;
      const t = setInterval(() => { left--; const c = $('#upd-w'); if (c) c.textContent = left; if (left <= 0) { clearInterval(t); reload(); } }, 1000);
    } catch (e) { /* offline — next time */ }
  }
  check(); setInterval(check, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();
