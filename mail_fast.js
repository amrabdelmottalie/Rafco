/* RAFCO ERP 2.17 — RAFCO Mail made fast:
   • the mail screen opens at once from the saved copy (the account status is remembered; the server is asked in the background)
   • the next messages are fetched ahead in the background, so opening a mail is instant
   • search filters the loaded list at once while the full search runs
   • Send works in the background — the window closes at once and comes back only if the mail could not go
   • a mail being written is kept as a draft every few seconds and offered back if the window closed by mistake
   • a server that does not answer is retried before an error is shown */
const ML_KEY = k => `ml_${k}_${S.user?.id || ''}`;
const mlLS = { get(k) { try { return JSON.parse(localStorage.getItem(ML_KEY(k)) || 'null'); } catch (e) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(ML_KEY(k)) : localStorage.setItem(ML_KEY(k), JSON.stringify(v)); } catch (e) { /* */ } } };

// retry a mail call that failed on the way (not "send" — a mail must never go twice)
{ const base = mailCall; mailCall = async function (a, body = {}) {
    if (a === 'status') { const c = mlLS.get('status');
      const fresh = base('status', body).then(st => { const old = JSON.stringify(c); mlLS.set('status', st); if (c && old !== JSON.stringify(st) && S.page === 'mail' && c.linked !== st.linked) pageMail(); return st; });
      if (c && c.linked) { fresh.catch(() => {}); return c; } return fresh; }
    if (['link', 'unlink', 'signature'].includes(a)) mlLS.set('status', null);
    const tries = ['send', 'move', 'delete', 'flag', 'link'].includes(a) ? 1 : 3; let last;
    for (let i = 0; i < tries; i++) { try { return await base(a, body); } catch (e) { last = e; if (!/non-2xx|Failed to fetch|NetworkError|timed? ?out|5\d\d|WORKER|FunctionsFetchError|FunctionsRelayError/i.test(String(e.message || e))) throw e; await new Promise(r => setTimeout(r, 700 * (i + 1))); } }
    throw last; }; }

// 2.19: every opened / fetched message is kept on this computer (IndexedDB) — the second open is instant, even offline
const mlDB = (() => { let p = null; const open = () => p || (p = new Promise((res, rej) => { const r = indexedDB.open('rafco_mail', 1); r.onupgradeneeded = () => r.result.createObjectStore('b'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('b', mode), st = t.objectStore('b'); const q = fn(st); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  return { get: k => tx('readonly', st => st.get(k)).catch(() => null), put: (k, v) => tx('readwrite', st => st.put(v, k)).catch(() => null), keys: () => tx('readonly', st => st.getAllKeys()).catch(() => []) }; })();
const mlKey = (folder, uid) => `${S.user?.id}|${folder}|${uid}`;
const mlKeep = (folder, uid, b) => { if (b && (b.html || b.text)) mlDB.put(mlKey(folder, uid), { ...b, _at: Date.now() }); };
{ const base = mlBody; mlBody = async function (m) {
    const f = m.folder || ML.folder, k = mlKey(f, m.uid), hit = await mlDB.get(k);
    if (hit) { if (!m.seen) { mailCall('flag', { folder: f, uid: m.uid, flag: 'seen', on: true }).then(() => mlFolders()).catch(() => {}); m.seen = true; } return { ...hit, folder: f, uid: m.uid }; }
    const b = await base(m); mlKeep(f, m.uid, b); return b; }; }

// fetch the bodies of the top messages ahead (marks nothing as read)
const ML_PRE = { busy: false, gen: 0 };
async function mlPrefetch() {
  if (ML_PRE.busy || !ML.items?.length || !S.user) return; const gen = ++ML_PRE.gen, folder = ML.folder; ML_PRE.busy = true;
  try {
    const have = new Set(await mlDB.keys()), need = ML.items.slice(0, 30).map(m => m.uid).filter(u => !have.has(mlKey(folder, u)));
    let k = 0; const worker = async () => { while (k < need.length) { if (gen !== ML_PRE.gen || ML.folder !== folder || S.page !== 'mail') return; const uid = need[k++];
      try { mlKeep(folder, uid, await mailCall('get', { folder, uid, peek: true })); } catch (e) { return; } } };
    await Promise.all([worker(), worker(), worker()]);
  } finally { ML_PRE.busy = false; }
}
{ const base = mlList; mlList = async function (...a) { const r = await base(...a); if (S.page === 'mail') setTimeout(() => mlPrefetch().catch(() => {}), 400); return r; }; }
// hovering a message gets it ready
document.addEventListener('mouseover', e => { const d = e.target.closest && e.target.closest('.mi2[data-mu]'); if (!d || d._pf) return; d._pf = true;
  const uid = Number(d.dataset.mu), folder = ML.folder; setTimeout(async () => { if (!d.matches(':hover')) { d._pf = false; return; }
    if (!(await mlDB.get(mlKey(folder, uid)))) mailCall('get', { folder, uid, peek: true }).then(b => mlKeep(folder, uid, b)).catch(() => {}); }, 250); });

// background pull of new mail: the existing loops (every 90 s outside the mail page, every 60 s on it) — the server also moves new messages to the Drive

// instant search over what is already loaded, then the full search
document.addEventListener('input', e => { if (e.target.id !== 'ml-q') return; const k = e.target.value.trim().toLowerCase(); if (!k) return;
  $$('#ml-l .mi2').forEach(d => { d.style.display = d.textContent.toLowerCase().includes(k) ? '' : 'none'; }); });

// compose: background send + drafts kept while writing
{ const base = mailCompose; mailCompose = function (o = {}) {
    const m = base(o); const ed = $('#mc-b', m.el), key = 'draft';
    const fresh = !o.mode && !o.to && !o.subject && !(o.files || []).length && !o.html;
    const snap = () => ({ to: $('#mc-to', m.el)?.value || '', cc: $('#mc-cc', m.el)?.value || '', bcc: $('#mc-bcc', m.el)?.value || '', subject: $('#mc-s', m.el)?.value || '', html: ed?.innerHTML || '', at: Date.now() });
    const old = mlLS.get(key);
    if (fresh && old && (old.subject || (old.html || '').replace(/<[^>]+>/g, '').trim().length > 20) && Date.now() - old.at < 14 * 864e5) {
      $('.mc2', m.el)?.insertAdjacentHTML('afterbegin', `<div class="msg wait" id="mc-dr">📝 ${L('فيه رسالة مكتوبة ومتسابتش', 'There is an unsent mail you were writing')}: <b>${esc(old.subject || '(no subject)')}</b> — <span class="link" id="mc-dr-y">${L('رجّعها', 'Restore')}</span> · <span class="link" id="mc-dr-n">${L('امسحها', 'Discard')}</span></div>`);
      $('#mc-dr-y', m.el).onclick = () => { $('#mc-to', m.el).value = old.to; $('#mc-cc', m.el).value = old.cc; $('#mc-bcc', m.el).value = old.bcc; $('#mc-s', m.el).value = old.subject; ed.innerHTML = old.html; $('#mc-dr', m.el).remove(); };
      $('#mc-dr-n', m.el).onclick = () => { mlLS.set(key, null); $('#mc-dr', m.el).remove(); };
    }
    let dirty = false, t = null; const save = () => { if (dirty) { mlLS.set(key, snap()); dirty = false; } };
    m.el.addEventListener('input', () => { dirty = true; clearTimeout(t); t = setTimeout(save, 3000); });
    const go = $('#mc-go', m.el), orig = go.onclick;
    go.onclick = async () => {
      const to = ($('#mc-to', m.el).value || '').trim(); if (!to) return orig();   // the normal message for a missing address
      save(); const subj = $('#mc-s', m.el).value || '(no subject)'; m.el.style.display = 'none';
      toast(`📤 ${L('بيتبعت في الخلفية', 'Sending in the background')}: ${subj}`);
      let r; try { r = await orig(); } catch (e) { r = null; }
      if (document.body.contains(m.el)) { m.el.style.display = ''; toast(L('الرسالة ما اتبعتتش — هي لسه مفتوحة قدامك، جرّب تاني', 'The mail did not go — it is still open, try again'), true); }
      else mlLS.set(key, null);
      return r; };
    return m; }; }
