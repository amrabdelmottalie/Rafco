/* RAFCO ERP — a RAFCO-Frame design that runs or has ended is always found again, in Estimation and in Design.
   Until now the number of a run lived in the open estimate only, and was lost when the page closed before Save. A run on the engine of this very PC left no
   trace at all on the server. Now: (1) this computer remembers every run it started, and the result of a finished one; (2) runs of the office PC are looked up on
   the server, also for Design; (3) the building whose design runs or waits for a look opens first; (4) a small bar on every page names it and opens it;
   (5) a run that stopped says so. Reads rf_jobs only, no SQL. Loaded after the design files and before nav.js. */
'use strict';

const RR = { MS: 20000, KEEP: 24 * 3600000, KEY: 'rafco_rf_runs', SEEN: 'rafco_rf_seen', rows: [], err: new Map(), here: null, busy: false, go: null };
const rrLive = s => s === 'queued' || s === 'running', rrEnd = s => s === 'done' || s === 'error', rrNo = id => Number(String(id || '').match(/^off:(\d+)$/)?.[1]) || 0;
const rrRead = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
const rrWrite = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or closed: the server side still works */ } };
const rrKey = ctx => `${S.user?.id || ''}|${ctx.design ? 'd' : 'e'}|${ctx.est()?.id}`;
const rrMine = () => { const a = rrRead(RR.KEY, {}), me = (S.user?.id || '') + '|'; return Object.fromEntries(Object.entries(a).filter(([k]) => k.startsWith(me))); };
function rrPut(key, v) {
  const a = rrRead(RR.KEY, {}), old = a[key]; a[key] = old && old.job === v.job ? { ...old, ...v } : { at: new Date().toISOString(), ...v };
  rrWrite(RR.KEY, Object.fromEntries(Object.entries(a).sort((x, y) => String(y[1].at).localeCompare(String(x[1].at))).slice(0, 40)));
}

// ---------- results of the engine on this PC, kept on this PC: the engine forgets them when it restarts ----------
const rrDb = () => RR.db || (RR.db = new Promise((ok, no) => { const q = indexedDB.open('rafco_rf', 1); q.onupgradeneeded = () => q.result.createObjectStore('runs'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }));
async function rrStore(mode, f) { const db = await rrDb(); return new Promise((ok, no) => { const q = f(db.transaction('runs', mode).objectStore('runs')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); }
async function rrSaveResult(id, j) {
  await rrStore('readwrite', s => s.put({ at: Date.now(), user: S.user?.id || '', j }, String(id)));
  const keys = await rrStore('readonly', s => s.getAllKeys()); if (keys.length <= 15) return;
  const all = []; for (const k of keys) all.push([k, (await rrStore('readonly', s => s.get(k)))?.at || 0]);
  for (const [k] of all.sort((a, b) => b[1] - a[1]).slice(15)) await rrStore('readwrite', s => s.delete(k));
}
{ const base = rfGet; rfGet = async function (p) {
    const id = String(p).match(/^\/jobs\/([0-9a-f]{32})$/)?.[1]; if (!id) return base(p);
    try { const j = await base(p); if (j.status === 'done' && !RR['k' + id]) { RR['k' + id] = true; rrSaveResult(id, j).catch(e => console.warn('design kept', e)); } return j; }
    catch (e) { const x = await rrStore('readonly', s => s.get(id)).catch(() => null); if (x?.j && x.user === (S.user?.id || '')) return { ...x.j, kept: true }; throw e; }
  }; }

// ---------- remember a run the moment it starts ----------
{ const base = rfPoll; rfPoll = async function (root, ctx, id) {
    const key = rrKey(ctx), e = ctx.est(), R = e?.inputs?._rframe || {};
    if (e?.id) rrPut(key, { job: id, status: 'running', fields: R.fields || null, pcode: ctx.r?.pcode || '', rfq: ctx.r?.id ?? null, building: e.building || '', dj: ctx.job?.id ?? null });
    RR.err.delete(key); if (ctx.design && ctx.ed) Promise.resolve(ctx.save?.()).catch(x => console.warn(x));   // Design saves by itself after a moment: do it now
    rrTick().catch(x => console.warn(x));
    const x = await base(root, ctx, id), j = await rfGet('/jobs/' + id).catch(() => null);
    if (e?.id && j && rrEnd(j.status) && rrMine()[key]?.job === id) { rrPut(key, { job: id, status: j.status, error: j.error || null, end: new Date().toISOString() }); if (document.body.contains(root)) rrSeen(id); }
    rrTick().catch(y => console.warn(y)); return x;
  }; }

// the engine on this PC does not send back the values a design was made with: the ones remembered here let the button ask before the same design is made twice
{ const base = rfResult; rfResult = function (root, ctx, j) { const x = base(root, ctx, j), m = rrMine()[rrKey(ctx)]; root._rrShown = String(j.id ?? ctx.est()?.inputs?._rframe?.job); if (!root._rfDone && m?.job === (ctx.est()?.inputs?._rframe?.job) && m.fields) root._rfDone = m.fields; return x; }; }

// ---------- find it again ----------
const RR_COLS = 'id,pcode,rfq_id,est_id,building,status,error,fields,created_at,finished_at,created_by,summary:result->summary,blds:result->buildings,truss:options->space_truss,note:options->staad_note,cn:options->calcnote,ed:options->editor->>mode';
const rrSum = row => { const s = row.summary || row.result?.summary, b = row.blds || row.result?.buildings; return s ? { ...s, ...(b ? { buildings: b } : {}) } : null; };
const rrPlain = row => !(row.truss || row.options?.space_truss || row.note || row.options?.staad_note);
// puts the newest run on the building, on the screen only. rows: the office PC's runs of this building, newest first
function rrAttach(e, key, rows) {
  const R = e.inputs?._rframe || {}, mine = rrMine()[key], t = x => new Date(x || 0).getTime();
  const good = rows.find(x => x.status !== 'error'), bad = rows.find(x => x.status === 'error'), list = [];
  if (good) list.push({ job: 'off:' + good.id, n: good.id, at: good.created_at, status: good.status, fields: good.fields, summary: rrSum(good) });
  if (mine && mine.status !== 'error' && (!rrNo(mine.job) || !rows.length)) list.push({ job: mine.job, n: rrNo(mine.job), at: mine.at, status: mine.status, fields: mine.fields });
  const best = list.sort((a, b) => (a.n && b.n ? b.n - a.n : t(b.at) - t(a.at)))[0];
  const newer = best && best.job !== R.job && (!R.job || (best.n && rrNo(R.job) ? best.n > rrNo(R.job) : t(best.at) > t(R.at)));
  let now = R;
  if (newer) { const { rates: _r, ...f } = best.fields || {}, { summary: _s, ...keep } = R; now = { ...keep, fields: R.fields || f, job: best.job, at: best.at, ...(best.summary ? { summary: best.summary } : {}) }; }
  else if (best && best.job === R.job && best.summary && !R.summary) now = { ...R, summary: best.summary };
  if (now !== R) e.inputs = { ...(e.inputs || {}), _rframe: now };
  // a later run that stopped: said on the screen, the design before it stays
  const stops = [bad && { job: 'off:' + bad.id, n: bad.id, at: bad.created_at, error: bad.error }, mine?.status === 'error' && { job: mine.job, n: rrNo(mine.job), at: mine.at, error: mine.error }].filter(Boolean);
  const stop = stops.find(x => !now.job || x.job === now.job || (x.n && rrNo(now.job) ? x.n > rrNo(now.job) : t(x.at) > t(now.at)));
  if (stop) RR.err.set(key, stop); else RR.err.delete(key);
  return newer;
}
const rrRun = (e, design) => { const R = e.inputs?._rframe || {}, k = `${S.user?.id || ''}|${design ? 'd' : 'e'}|${e.id}`, m = rrMine()[k], row = RR.rows.find(x => 'off:' + x.id === R.job);
  return !R.job ? null : row ? row.status : m?.job === R.job ? m.status : R.summary ? 'done' : ''; };
const rrStop = e => RR.err.get(`${S.user?.id || ''}|e|${e.id}`) || null;
// a run this computer started may have ended while nobody looked
async function rrAsk(key) { const m = rrMine()[key]; if (!m || !rrLive(m.status)) return; const j = await rfGet('/jobs/' + m.job).catch(() => null);
  if (j && rrEnd(j.status) && rrMine()[key]?.job === m.job) rrPut(key, { job: m.job, status: j.status, error: j.error || null, end: new Date().toISOString() }); }
async function rrEsts(r, ests) {
  const ids = ests.map(e => e.id).filter(x => x != null); if (!ids.length || !r?.pcode) return;
  const key = id => `${S.user?.id || ''}|e|${id}`; await Promise.all(ids.map(id => rrAsk(key(id))));
  const { data, error } = await S.sb.from('rf_jobs').select(RR_COLS).in('est_id', ids.map(String)).eq('pcode', r.pcode).in('status', ['queued', 'running', 'done', 'error']).order('id', { ascending: false }).limit(60);
  const all = error ? [] : (data || []).filter(rrPlain); if (error) console.warn('design runs', error);
  for (const x of all) { const i = RR.rows.findIndex(y => y.id === x.id); if (i < 0) RR.rows.push(x); else RR.rows[i] = x; }
  for (const e of ests) rrAttach(e, key(e.id), all.filter(x => String(x.est_id) === String(e.id)));
}
async function rrDesign(ctx) {
  const e = ctx.est(), key = rrKey(ctx); if (!e?.id || !ctx.r?.pcode) return; await rrAsk(key);
  const { data: m } = await S.sb.from('design_models').select('created_at').eq('id', e.id).maybeSingle();
  const { data, error } = await S.sb.from('rf_jobs').select(RR_COLS).eq('pcode', ctx.r.pcode).eq('building', e.building).in('status', ['queued', 'running', 'done', 'error']).order('id', { ascending: false }).limit(20);
  if (error) console.warn('design runs', error); const R = e.inputs?._rframe || {}, F = R.fields || {}, same = f => Object.keys(f || {}).every(k => F[k] == null || String(F[k]) === String(f[k]));
  // only whole designs of this building: no estimation run, comparison, suggestion, note or run on fixed sections, nothing older than the building, and a finished one only for the values that are on it
  const rows = (error ? [] : data || []).filter(x => x.est_id == null && rrPlain(x) && !(x.ed || x.options?.editor) && (x.cn ?? x.options?.calcnote) !== false && !(m?.created_at && new Date(x.created_at) < new Date(m.created_at)) && (x.status !== 'done' || 'off:' + x.id === R.job || same(x.fields)));
  if (rrAttach(e, key, rows) && ctx.ed) ctx.markDirty();
}
rfFindJob = async function (ctx) { if (ctx.design) return rrDesign(ctx); const e = ctx.est(); if (e?.id) await rrEsts(ctx.r, [e]); };

// ---------- what the design box says when it opens ----------
const rrTime = t => new Date(t).toLocaleString([], { day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' });
{ const base = rfTab; rfTab = async function (el, ctx) {
    await base(el, ctx); const root = $('.rf', el), run = $('#rf-run', el), out = $('#rf-out', el), e = ctx.est(), key = rrKey(ctx); if (!root || !run || !out || !root.isConnected) return;
    const R = e?.inputs?._rframe || {}, stop = RR.err.get(key), busy = () => !!run.innerHTML.trim();
    if (stop && !busy()) run.innerHTML = `<div class="msg err" data-rr-stop>⚠ ${L('آخر تصميم وقف', 'The last design stopped')} (<bdi>${esc(rrTime(stop.at))}</bdi>): ${esc(stop.error || L('من غير سبب مكتوب', 'no reason given'))}${R.job && R.job !== stop.job ? `<br>${L('اللي تحت هو التصميم اللي قبله.', 'Below is the design before it.')}` : ''}</div>`;
    if (!R.job || stop?.job === R.job) return;
    let j; try { j = await rfGet('/jobs/' + R.job); } catch (x) {
      if (!root.isConnected || busy()) return;
      run.innerHTML = `<div class="msg wait" data-rr-far>${rrNo(R.job) ? esc(x.message) : rrMine()[key]?.job === R.job ? L('التصميم ده شغال على محرك RAFCO-Frame اللي على الجهاز ده، والمحرك مقفول دلوقتي. شغّله ودوس "حاول تاني".', 'This design is on the RAFCO-Frame engine of this PC, which is off now. Start it and press "Retry".') : L('التصميم ده اتعمل على محرك جهاز تاني، فنتيجته الكاملة بتفتح على الجهاز ده بس.', 'This design was made on another PC’s engine, so its full result opens on that PC only.')} <bdi>${R.at ? esc(rrTime(R.at)) : ''}</bdi></div>`; return; }
    if (!root.isConnected) return;
    if (j.status === 'done') { if (![root, el].some(x => x._rrShown === String(R.job))) rfResult(root, ctx, j); rrSeen(R.job);
      if (j.kept && !busy()) run.innerHTML = `<div class="msg in" data-rr-kept>${L('النتيجة محفوظة على الجهاز ده. محرك RAFCO-Frame ما بقاش فاكر التصميم، فتحميل ملفاته محتاج تصميم جديد.', 'The result is kept on this PC. The RAFCO-Frame engine no longer has this design, so downloading its files needs a new design.')}</div>`; }
    else if (rrLive(j.status) && !busy()) rfPoll(root, ctx, R.job);
    else if (j.status === 'error' && !busy()) run.innerHTML = `<div class="msg err" data-rr-stop>⚠ ${L('التصميم وقف', 'The design stopped')}: ${esc(j.error || '')}</div>`;
  }; }

// ---------- Estimation: the line on top, and the building that opens first ----------
const rrWaits = e => { const R = e.inputs?._rframe || {}; return e.status !== 'approved' && !!R.job && (!R.applied_at || new Date(R.at) > new Date(R.applied_at)); };
function rrFirst(ests) {
  const want = RR.go?.kind === 'e' && ests.find(e => String(e.id) === String(RR.go.id)); if (want) return want;
  return ests.find(e => rrLive(rrRun(e))) || ests.find(e => rrWaits(e) && rrRun(e) === 'done' && !rrSeenHas(e.inputs._rframe.job)) || ests.find(e => rrWaits(e) && rrRun(e) === 'done') || ests.find(e => e.status !== 'approved' && rrStop(e)) || null;
}
function rrStrip(ests) {
  const l = ests.map(e => { const s = rrRun(e), R = e.inputs?._rframe || {}, stop = rrStop(e), b = `<b class="ltr">${esc(e.building)}</b>`;
    const t = rrLive(s) ? `⏳ ${b}: ${L('بيتصمّم من', 'designing since')} <bdi>${esc(rrTime(R.at))}</bdi>` : stop ? `⚠ ${b}: ${L('آخر تصميم وقف', 'the last design stopped')}` : s === 'done' && rrWaits(e) ? `✔ ${b}: ${L('التصميم خلص، بتاريخ', 'the design is done, started')} <bdi>${esc(rrTime(R.at))}</bdi>` : '';
    return t && `<span data-rr-line="${esc(e.id)}">${t} <button type="button" class="btn ghost sm" data-rr-open="${esc(e.id)}">${L('وريني التصميم', 'Show the design')}</button></span>`; }).filter(Boolean);
  return l.length ? `<div class="msg in" id="rr-strip" style="display:flex;gap:8px 18px;flex-wrap:wrap;align-items:center">${l.join('')}</div>` : '';
}
const rrHere = () => !!(RR.here?.box.isConnected && $('.est-top', RR.here.box));   // its page is still on the screen, not another tab of the order
function rrScroll() { let n = 0; const t = setInterval(() => { const x = $('.bld-rf') || $('#sd-b .rf'); if (x) x.scrollIntoView({ block: 'start' }); if (++n > 12 || (x && ($('#rf-out', x)?.innerHTML || $('#rf-run', x)?.innerHTML))) { clearInterval(t); ($('#rf-run', x || document)?.innerHTML ? $('#rf-run', x || document) : $('#rf-out', x || document))?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 400); }

// ---------- Design: the building with a run opens first ----------
async function rrModel(models) {
  if (RR.go?.kind === 'd') { const m = models.find(x => String(x.id) === String(RR.go.id)); if (m) { RR.go = null; rrScroll(); return m; } }
  if (models.length < 2) return null; const mine = rrMine(), me = S.user?.id || '';
  try { const { data } = await S.sb.from('st_jobs').select('model_id,status').in('model_id', models.map(m => m.id)).in('status', ['queued', 'running']).limit(20);
    const nums = models.map(m => rrNo(m.inputs?._rframe?.job)).filter(Boolean), { data: rf } = nums.length ? await S.sb.from('rf_jobs').select('id,status').in('id', nums).in('status', ['queued', 'running']) : { data: [] };
    return models.find(m => (rf || []).some(x => x.id === rrNo(m.inputs?._rframe?.job)) || rrLive(mine[`${me}|d|${m.id}`]?.status) || (data || []).some(x => x.model_id === m.id)) || null; } catch (e) { console.warn(e); return null; }
}

// ---------- the bar on every page ----------
const rrSeenHas = id => rrRead(RR.SEEN, []).includes(String(id));
function rrSeen(id) { const a = rrRead(RR.SEEN, []); if (!a.includes(String(id))) rrWrite(RR.SEEN, [String(id), ...a].slice(0, 80)); rrDraw(); }
const rrOk = () => { try { return !!(S.user && S.profile && S.profile.role !== 'pending' && (can.est() || dqOk())); } catch (e) { return false; } };
function rrList() {
  if (!rrOk()) return []; const now = Date.now(), out = [], me = S.user.id;
  for (const x of RR.rows) { const mine = x.created_by === me; if (!rrPlain(x) || (!rrLive(x.status) && !(mine && rrEnd(x.status) && now - new Date(x.finished_at || x.created_at) < RR.KEEP))) continue;
    out.push({ id: 'off:' + x.id, status: x.status, at: x.created_at, pcode: x.pcode, building: x.building, kind: x.est_id ? 'e' : 'd', ref: x.est_id, rfq: x.rfq_id }); }
  for (const [k, m] of Object.entries(rrMine())) { if (rrNo(m.job) || (rrEnd(m.status) && now - new Date(m.end || m.at) > RR.KEEP)) continue; const [, kind, ref] = k.split('|');
    out.push({ id: m.job, status: m.status, at: m.at, pcode: m.pcode, building: m.building, kind, ref, rfq: m.rfq, dj: m.dj }); }
  // the last run of a building speaks for it
  const by = new Map(); for (const x of out.sort((a, b) => new Date(b.at) - new Date(a.at))) { const k = `${x.kind}|${x.pcode}|${x.building}`; if (!by.has(k)) by.set(k, x); }
  return [...by.values()].filter(x => rrLive(x.status) || !rrSeenHas(x.id)).slice(0, 4);
}
function rrDraw() {
  let box = $('#rr-box'); const list = rrList(); if (!list.length) return box?.remove();
  if (!box) { box = document.createElement('div'); box.id = 'rr-box'; box.style.cssText = 'position:fixed;right:14px;z-index:97;display:flex;flex-direction:column;gap:6px;max-width:min(360px,calc(100vw - 90px))'; document.body.appendChild(box); }
  const dq = $('#dq-box'); box.style.bottom = 14 + (dq ? dq.offsetHeight + 6 : 0) + 'px';
  box.innerHTML = list.map((r, i) => `<div data-rr="${i}" role="button" tabindex="0" style="display:flex;gap:8px;align-items:flex-start;background:#fff;color:#1b2a4a;border:1px solid #d7dce6;border-inline-start:4px solid ${r.status === 'error' ? '#c8102e' : r.status === 'done' ? '#1f8a4c' : '#2563eb'};border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.18);padding:8px 10px;font-size:12px;cursor:pointer">
    <div><b><bdi>${esc(`${r.pcode} ${r.building || ''}`)}</bdi> · ${r.kind === 'e' ? L('الاستيميشن', 'Estimation') : L('الديزاين', 'Design')}</b><br>${r.status === 'queued' ? `⏳ ${L('التصميم في الطابور من', 'Design in the queue since')} <bdi>${esc(rrTime(r.at))}</bdi>` : r.status === 'running' ? `⚙ ${L('التصميم شغال من', 'Design running since')} <bdi>${esc(rrTime(r.at))}</bdi>` : r.status === 'done' ? `✔ ${L('التصميم خلص. دوس تشوف النتيجة', 'The design is done. Press to see the result')}` : `⚠ ${L('التصميم وقف. دوس تشوف السبب', 'The design stopped. Press to see why')}`}</div>
    ${rrLive(r.status) ? '' : `<button data-rrx="${i}" style="border:0;background:none;cursor:pointer;color:#667" title="${L('اقفل', 'Close')}">✕</button>`}</div>`).join('');
  $$('[data-rr]', box).forEach(x => x.onclick = () => rrOpen(list[Number(x.dataset.rr)]).catch(fail));
  $$('[data-rrx]', box).forEach(x => x.onclick = e => { e.stopPropagation(); rrSeen(list[Number(x.dataset.rrx)].id); });
}
async function rrOpen(r) {
  if (r.kind === 'e') {
    if (rrHere() && String(RR.here.rfq) === String(r.rfq)) return RR.here.open(r.ref);
    RR.go = { kind: 'e', id: r.ref }; return openRfq(Number(r.rfq) || r.rfq, 'est');
  }
  let model = r.ref, job = r.dj;
  if (!model || !job) { const a = await S.sb.from('eng_jobs').select('id').eq('project_no', r.pcode).eq('stage', 'design').order('id', { ascending: false }); if (a.error) throw a.error;
    const b = await S.sb.from('design_models').select('id,job_id').in('job_id', (a.data || []).map(x => x.id)).eq('building', r.building).order('id', { ascending: false }).limit(1); if (b.error) throw b.error;
    if (!b.data?.length) return toast(L('المبنى ده مش موجود في التصميم', 'This building is not in Design'), true); model = b.data[0].id; job = b.data[0].job_id; }
  RR.go = { kind: 'd', id: model }; S._std = `${job}:${model}`; go('std_design');
}
async function rrTick() {
  if (RR.busy) return; if (!rrOk()) { RR.rows = []; return rrDraw(); } RR.busy = true;
  try {
    await Promise.all(Object.entries(rrMine()).filter(([, m]) => rrLive(m.status)).map(([k]) => rrAsk(k)));
    const was = new Map(RR.rows.map(x => [x.id, x.status])), { data, error } = await S.sb.from('rf_jobs').select('id,pcode,rfq_id,est_id,building,status,error,created_at,finished_at,created_by,truss:options->space_truss,note:options->staad_note').order('id', { ascending: false }).limit(25); if (error) throw error;
    RR.rows = (data || []).map(x => ({ ...RR.rows.find(y => y.id === x.id), ...x })); const moved = RR.rows.some(x => was.has(x.id) && was.get(x.id) !== x.status);
    if (moved && rrHere()) await RR.here.refresh();
  } catch (e) { console.warn('design runs', e); } finally { RR.busy = false; }
  rrDraw();
}
setInterval(() => { if (!document.hidden) rrTick().catch(e => console.warn(e)); }, RR.MS);
setTimeout(() => rrTick().catch(e => console.warn(e)), 4500);
