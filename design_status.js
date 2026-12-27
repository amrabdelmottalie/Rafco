/* RAFCO ERP — is a STAAD design running, and when will it finish.
   A small bar on every page (and one line on the STAAD card) for who may open Design: waiting or running, since when, and about when it should end,
   from the runs that finished before. A pop-up on this computer when a run starts, finishes or stops. Reads st_jobs only: no SQL, changes nothing.
   Loaded after the other design files. */
'use strict';

const DQ = { live: [], ended: [], times: {}, station: null, seen: null, at: 0, busy: false, user: null };
const DQ_MS = 20000, DQ_KEEP = 30 * 60000;
const DQ_KIND = () => ({ design: L('تصميم STAAD', 'STAAD design'), check: L('فحص STAAD', 'STAAD check'), verify: L('الفحص النهائي', 'Final STAAD check'), build: L('موديل STAAD جديد', 'New STAAD model') });
const dqOk = () => { try { return !!(S.user && S.profile && S.profile.role !== 'pending' && PAGES.design_work && permCan('design_work')); } catch (e) { return false; } };
const dqClock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dqSpan = ms => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? L(`${m} دقيقة`, `${m} min`) : L(`${Math.floor(m / 60)} ساعة و ${m % 60} دقيقة`, `${Math.floor(m / 60)} h ${m % 60} min`); };
// the usual length of one kind of run: the middle one of the last seven that finished. null when none did
function dqUsual(rows, kind) {
  const d = rows.filter(r => r.kind === kind && r.status === 'done' && r.started_at && r.finished_at).sort((a, b) => b.id - a.id).slice(0, 7).map(r => new Date(r.finished_at) - new Date(r.started_at)).filter(x => x > 0).sort((a, b) => a - b);
  return d.length ? { ms: d[Math.floor((d.length - 1) / 2)], n: d.length } : null;
}
const dqStopped = r => r.status === 'error' || (r.status === 'done' && !!r.rs && r.rs !== 'ok');
// one run in words
function dqText(r, now = Date.now()) {
  const u = DQ.times[r.kind];
  if (r.status === 'queued') {
    const ahead = DQ.live.filter(x => x.id < r.id).length;
    if (DQ.station === false) return L(`⏸ مستني من ${dqClock(r.created_at)}: محطة STAAD مقفولة، مش هيبدأ غير لما تتفتح`, `⏸ Waiting since ${dqClock(r.created_at)}: the STAAD station is off, it starts only when the station is opened`);
    return L(`⏳ في الطابور من ${dqClock(r.created_at)}${ahead ? `، قبله ${ahead}` : ''}${u ? `، ومدته المتوقعة حوالي ${dqSpan(u.ms)} بعد ما يبدأ` : ''}`, `⏳ In the queue since ${dqClock(r.created_at)}${ahead ? `, ${ahead} ahead` : ''}${u ? `, about ${dqSpan(u.ms)} once it starts` : ''}`);
  }
  if (r.status === 'running') {
    const from = new Date(r.started_at || r.created_at).getTime(), head = L(`⚙ شغال من ${dqClock(from)} (بقاله ${dqSpan(now - from)})`, `⚙ Running since ${dqClock(from)} (${dqSpan(now - from)})`);
    if (!u) return head + L('، ولسه مفيش مدة متوقعة', ', no usual time yet');
    return head + (now - from > u.ms ? L(`، واخد أكتر من المعتاد (${dqSpan(u.ms)})`, `, taking longer than usual (${dqSpan(u.ms)})`) : L(`، المتوقع يخلص حوالي ${dqClock(from + u.ms)}`, `, should finish about ${dqClock(from + u.ms)}`));
  }
  const at = r.finished_at ? ` ${dqClock(r.finished_at)}` : '';
  return dqStopped(r) ? L(`⚠ وقف من غير ما ينجح${at}. السبب في شاشة المبنى`, `⚠ Stopped without success${at}. The building's screen says why`) : L(`✔ خلص${at}`, `✔ Finished${at}`);
}
const dqName = r => `${r.pcode} ${r.building || ''} · ${DQ_KIND()[r.kind] || r.kind}`;
async function dqOpen(r) {
  const { data, error } = await S.sb.from('design_models').select('job_id').eq('id', r.model_id).maybeSingle(); if (error) return fail(error); if (!data) return;
  S._std = `${data.job_id}:${r.model_id}`; go('std_design');
}
function dqPop(r) {
  const msg = `${dqName(r)}\n${dqText(r)}`; toast(msg.replace('\n', ' — '), dqStopped(r));
  try { if (window.Notification && Notification.permission !== 'denied') { const n = new Notification('RAFCO ERP', { body: msg, icon: 'logo.png', tag: `dq-${r.id}-${r.status}` }); n.onclick = () => { window.focus(); dqOpen(r).catch(fail); }; } } catch (e) { /* no pop-ups on this device */ }
}
function dqDraw() {
  let box = $('#dq-box'); const hid = DQ.hid || (DQ.hid = new Set());
  const list = dqOk() ? [...DQ.live, ...DQ.ended.filter(r => !hid.has(r.id))].slice(0, 4) : [];
  if (!list.length) return box?.remove();
  if (!box) { box = document.createElement('div'); box.id = 'dq-box'; box.style.cssText = 'position:fixed;bottom:14px;right:14px;z-index:98;display:flex;flex-direction:column;gap:6px;max-width:min(360px,calc(100vw - 90px))'; document.body.appendChild(box); }
  box.innerHTML = list.map((r, i) => `<div style="display:flex;gap:8px;align-items:flex-start;background:#fff;color:#1b2a4a;border:1px solid #d7dce6;border-inline-start:4px solid ${dqStopped(r) ? '#c8102e' : r.status === 'done' ? '#1f8a4c' : '#2563eb'};border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.18);padding:8px 10px;font-size:12px;cursor:pointer" data-dq="${i}">
    <div><b><bdi>${esc(dqName(r))}</bdi></b><br>${esc(dqText(r))}</div>${['queued', 'running'].includes(r.status) ? '' : `<button data-dqx="${r.id}" style="border:0;background:none;cursor:pointer;color:#667" title="${L('اقفل', 'Close')}">✕</button>`}</div>`).join('');
  $$('[data-dq]', box).forEach(x => x.onclick = () => dqOpen(list[Number(x.dataset.dq)]).catch(fail));
  $$('[data-dqx]', box).forEach(x => x.onclick = e => { e.stopPropagation(); hid.add(Number(x.dataset.dqx)); dqDraw(); });
  dqCard();
}
// the same line on the STAAD card of the building that is open
function dqCard() {
  const h = $('#st-box .panel'), model = DQ.model; if (!h || !model) return;
  const r = DQ.live.find(x => x.model_id === model); let x = $('#dq-line', h);
  if (!r) return x?.remove();
  if (!x) { x = document.createElement('div'); x.id = 'dq-line'; x.className = 'msg in'; x.style.marginTop = '8px'; h.querySelector('h4')?.after(x); }
  x.textContent = dqText(r);
}
async function dqRead() {
  if (DQ.busy) return; if (!dqOk()) { Object.assign(DQ, { live: [], ended: [], seen: null }); return dqDraw(); }
  if (DQ.user !== S.user.id) Object.assign(DQ, { user: S.user.id, seen: null, hid: new Set() });
  DQ.busy = true;
  try {
    const [j, e] = await Promise.all([
      S.sb.from('st_jobs').select('id,model_id,pcode,building,kind,status,created_at,started_at,finished_at,rs:result->>status').order('id', { ascending: false }).limit(60),
      S.sb.from('st_engines').select('last_seen').order('last_seen', { ascending: false }).limit(1)]);
    if (j.error) throw j.error;
    const rows = j.data || [], now = Date.now();
    DQ.station = e.error ? null : !!e.data?.[0] && now - new Date(e.data[0].last_seen).getTime() < ST_ALIVE;
    DQ.times = Object.fromEntries(Object.keys(DQ_KIND()).map(k => [k, dqUsual(rows, k)]));
    DQ.live = rows.filter(r => ['queued', 'running'].includes(r.status)).sort((a, b) => a.id - b.id);
    DQ.ended = rows.filter(r => ['done', 'error'].includes(r.status) && r.finished_at && now - new Date(r.finished_at).getTime() < DQ_KEEP);
    // only what changed while the program is open pops up
    if (DQ.seen) for (const r of rows) { const was = DQ.seen.get(r.id); if (was !== r.status && ['running', 'done', 'error'].includes(r.status)) dqPop(r); }
    DQ.seen = new Map(rows.map(r => [r.id, r.status]));
  } catch (x) { console.warn('design status', x); } finally { DQ.busy = false; }
  dqDraw();
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) { DQ.model = ctx.est().id; const x = await base(box, root, ctx, j); dqRead().catch(e => console.warn(e)); return x; }; }
setInterval(() => { if (!document.hidden || DQ.live.length) dqRead().catch(e => console.warn(e)); }, DQ_MS);
setTimeout(() => dqRead().catch(e => console.warn(e)), 4000);
