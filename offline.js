/* RAFCO ERP 2.18 — site work without internet.
   On a site with no signal the site screens still work:
   • what the site enters (attendance, daily work, site requests, labour days, equipment) is kept on the device
     and sent by itself, in the same order, as soon as the internet is back;
   • the lists the site needs open from the last copy seen on this device.
   A small bar shows how many entries are waiting. Nothing is sent twice: each entry leaves the device only after the server took it. */
(function () {
  const W_TABLES = ['site_attendance', 'work_logs', 'stage_work', 'site_requests', 'labour_dues', 'labour_paid_days', 'site_equipment'];
  const R_TABLES = W_TABLES.concat(['projects', 'employees', 'project_team', 'vehicles', 'fab_items', 'transport_requests', 'delivery_notes']);
  const OB = 'rafco_outbox', RC = 'rafco_rcache_';
  const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } } };
  const tableOf = u => { const m = /\/rest\/v1\/([a-z_]+)/.exec(u); return m ? m[1] : null; };
  const netErr = e => e && (e.name === 'TypeError' || /Failed to fetch|NetworkError|Load failed/i.test(String(e.message || e)));
  const hdrObj = h => { const o = {}; if (!h) return o; if (h instanceof Headers) h.forEach((v, k) => { o[k] = v; }); else if (Array.isArray(h)) h.forEach(([k, v]) => { o[k] = v; }); else Object.assign(o, h); return o; };
  const real = window.fetch.bind(window);
  let replaying = false;

  function bar() {
    const q = ls.get(OB) || []; let b = document.getElementById('ob-bar');
    if (!q.length) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 'ob-bar'; document.body.appendChild(b); b.onclick = () => replay(true); }
    b.textContent = `📶 ${q.length} ${typeof L === 'function' ? L('حركة متسجلة على الجهاز — هتتبعت لوحدها أول ما النت يرجع', 'entries saved on this device — they go by themselves when the internet is back') : ''}`;
  }
  function fake(body, accept, status) {
    let rows = []; try { rows = body ? JSON.parse(body) : []; } catch (e) { /* */ } if (!Array.isArray(rows)) rows = [rows];
    const one = /vnd\.pgrst\.object/.test(accept || ''); return new Response(JSON.stringify(one ? (rows[0] || {}) : rows), { status: status || 201, headers: { 'content-type': 'application/json', 'x-rafco-offline': '1' } });
  }
  /** a check-out is refused without its site pictures (site_photos.js), so they go first; until they arrive it stays on the device */
  async function photosSent(it, manual) {
    let row = null; try { row = [].concat(JSON.parse(it.body))[0]; } catch (e) { /* */ } if (!row?.submitted_at || typeof spFlush !== 'function') return true;
    try { await spFlush(row.project_no, row.work_date); return true; } catch (e) { if (manual) toast(L('صور الموقع لسه ما اترفعتش', 'The site pictures have not been sent yet') + ': ' + (e.message || e), true); return false; }
  }
  async function replay(manual) {
    if (replaying) return; const q = ls.get(OB) || []; if (!q.length) return bar(); replaying = true;
    try {
      let tok = null; try { tok = (await S.sb.auth.getSession()).data.session?.access_token; } catch (e) { /* */ }
      while ((ls.get(OB) || []).length) {
        const cur = ls.get(OB), it = cur[0], h = { ...it.headers }; if (tok) h.authorization = 'Bearer ' + tok;
        if (it.table === 'site_attendance' && !(await photosSent(it, manual))) break;
        let r; try { r = await real(it.url, { method: it.method, headers: h, body: it.body }); } catch (e) { if (manual) toast(L('النت لسه مش راجع', 'Still no internet'), true); break; }
        if (r.status >= 500) break;
        if (!r.ok) { const f = ls.get(OB + '_failed') || []; f.push({ ...it, err: await r.text().catch(() => r.status) }); ls.set(OB + '_failed', f.slice(-50));
          toast(L('حركة من اللي اتسجلت أوفلاين اترفضت من السيرفر — راجع المدير', 'An entry saved offline was refused by the server — tell the admin'), true); }
        ls.set(OB, (ls.get(OB) || []).slice(1)); bar();
      }
      if (!(ls.get(OB) || []).length && q.length) { toast(L('✔ كل الحركات اللي اتسجلت من غير نت اتبعتت', '✔ Everything saved offline has been sent')); try { if (S.page) go(S.page); } catch (e) { /* */ } }
    } finally { replaying = false; bar(); }
  }

  window.fetch = async function (input, init = {}) {
    const url = typeof input === 'string' ? input : input.url, method = String(init.method || (typeof input !== 'string' && input.method) || 'GET').toUpperCase(), t = tableOf(url);
    if (!t) return real(input, init);
    const hdr = hdrObj(init.headers);
    if (method === 'GET' && R_TABLES.includes(t)) {
      try { const r = await real(input, init); if (r.ok) { const c = r.clone(); c.text().then(tx => { if (tx.length < 400000) { ls.set(RC + url, { tx, at: Date.now(), ct: c.headers.get('content-range') }); } }).catch(() => {}); } return r; }
      catch (e) { const c = netErr(e) && ls.get(RC + url); if (!c) throw e;
        const hh = { 'content-type': 'application/json', 'x-rafco-offline': '1' }; if (c.ct) hh['content-range'] = c.ct; return new Response(c.tx, { status: 200, headers: hh }); }
    }
    if (['POST', 'PATCH'].includes(method) && W_TABLES.includes(t)) {
      const queue = () => { const q = ls.get(OB) || []; const h2 = { ...hdr }; delete h2.authorization; delete h2.Authorization;
        q.push({ url, method, headers: h2, body: init.body, at: Date.now(), table: t }); ls.set(OB, q); bar();
        toast(L('📶 مفيش نت — اتسجلت على الجهاز وهتتبعت لوحدها', '📶 No internet — saved on this device, it will be sent by itself')); if (navigator.onLine !== false) setTimeout(replay, 800); return fake(init.body, hdr.accept || hdr.Accept); };
      if (navigator.onLine === false || (ls.get(OB) || []).length) return queue();   // keep the order: while entries wait, new ones wait behind them
      try { return await real(input, init); } catch (e) { if (netErr(e)) return queue(); throw e; }
    }
    return real(input, init);
  };
  window.addEventListener('online', () => setTimeout(replay, 1500));
  setInterval(() => { if (navigator.onLine !== false) replay(); }, 30000);
  document.addEventListener('DOMContentLoaded', bar); setTimeout(bar, 3000);
})();
