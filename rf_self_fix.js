/* RAFCO ERP — Estimation: a design that should come out safe without coming back to the person (Amro, 2 Jan 2027).
   1. The bay spacing is the program's to choose (Amro: always, without asking, unless the client insists on it). Bays wider than our Z purlins reach, or not written,
      are set before the run; bays whose purlins, girts or struts still fail after it are made closer and designed again. "The client insists" on the form keeps them as written.
   2. What else fails and has a change from RAFCO-Frame itself is applied and designed again. Both together up to SX.max rounds.
   3. What has no change is said plainly, with what the person can choose.
   Estimation only: Design has its own loop (design_fix_loop.js). Works while the page is open. No SQL. */
'use strict';
const SX = { max: 3, bay: 9, good: 6.5, least: 4.5 };   // bay: Z300x3, our largest, failed 8.67 times over on a 25 m bay, which is about 8.5 m for a pass
const sxFails = s => !!s && !dqPass(s);
const sxOne = root => !!root && !['free', 'mezz'].includes(root.dataset.mode);
const sxEven = (len, each) => { const n = Math.max(1, Math.ceil(len / each - 1e-9)); return { n, each: Math.round(len / n * 1000) / 1000 }; };
/** the bays as written: their length together and the widest one. wide 0 = not written */
function sxRead(f) {
  const t = String(f?.bays ?? '').trim(), L0 = Number(f?.length) || 0, n = /^\d+$/.test(t) ? Number(t) : 0, l = n ? (L0 ? [L0 / n] : []) : t ? rfBays(t) : [];
  return { t, len: L0 || l.reduce((a, b) => a + b, 0), wide: Math.max(0, ...l) };
}
/** the equal bays that suit the building, when those written are too wide or there are none; null when they are fine or not readable */
function sxBays(f) { const b = sxRead(f); return !b.len || (b.t && !(b.wide > SX.bay)) ? null : { ...b, ...sxEven(b.len, SX.good) }; }
const sxBlds = root => $$('#rf-form .rf-bld', root);
const sxLock = ctx => !!ctx.est().inputs?._rframe?.bays_fixed;
const sxKeep = (ctx, o) => { const e = ctx.est(); e.inputs = { ...(e.inputs || {}), _rframe: { ...(e.inputs?._rframe || {}), ...o } }; ctx.markDirty(); };
const sxTxt = b => `${b.n} × ${b.each}`;
/** writes the bays on the form, which writes them in the sheet too, and keeps what was there before */
function sxSetBays(root, ctx, b) {
  const i = $('#rf-form [data-rf="bays"]', root); if (!i) return false; const was = i.value.trim();
  i.value = `${b.n}@${b.each}`; i.dispatchEvent(new Event('change', { bubbles: true })); sxKeep(ctx, { bays_auto: { was, now: i.value } }); sxDraw(root, ctx); return true;
}
/** before a run: the program sets what does not suit, unless the client insists */
function sxAuto(root, ctx) {
  if (ctx.design || !ctx.ed || !sxOne(root) || sxLock(ctx)) return; const form = $('#rf-form', root), b = sxBays(rfFields(form)), said = [];
  if (b && sxSetBays(root, ctx, b)) said.push(sxTxt(b));
  for (const c of sxBlds(root)) { const v = k => $(`[data-rfb="${k}"]`, c)?.value, i = $('[data-rfb="bays"]', c), x = i && v('bays')?.trim() ? sxBays({ bays: v('bays'), length: v('length') }) : null;
    if (x) { i.value = `${x.n}@${x.each}`; i.dispatchEvent(new Event('change', { bubbles: true })); said.push(sxTxt(x)); } }
  if (said.length) toast(L(`البرنامج اختار الباكيات: ${said.join('، ')} م`, `The program chose the bays: ${said.join(', ')} m`));
}
/** under the form: what the program chose, and the tick for a client who insists */
function sxDraw(root, ctx) {
  $('#sx-line', root)?.remove(); const go = $('#rf-go', root); if (ctx.design || !go || !sxOne(root)) return; const R = ctx.est().inputs?._rframe || {}, a = R.bays_auto, now = $('#rf-form [data-rf="bays"]', root)?.value.trim();
  const x = document.createElement('div'); x.id = 'sx-line'; x.className = 'msg in';
  x.innerHTML = `${a && a.now === now && !R.bays_fixed ? `<div>${L('البرنامج اختار الباكيات', 'The program chose the bays')}: <b><bdi dir="ltr">${esc(a.now)}</bdi></b>${a.was ? ` ${L('بدل', 'instead of')} <bdi dir="ltr">${esc(a.was)}</bdi>` : ''}</div>` : ''}
    <label class="chk"><input type="checkbox" id="sx-lock" ${R.bays_fixed ? 'checked' : ''} ${ctx.ed ? '' : 'disabled'}> ${L('العميل مصرّ على تقسيم الباكيات المكتوب (البرنامج ما يغيّرهوش)', 'The client insists on the bays as written (the program does not change them)')}</label>`;
  go.parentElement.before(x); $('#sx-lock', x).onchange = e => { sxKeep(ctx, { bays_fixed: e.target.checked ? { by: ME().full_name || '', at: new Date().toISOString() } : null }); sxDraw(root, ctx); };
}
// these carry from frame to frame, so closer bays are what helps them
const SX_BAY = new Set(['purlin', 'girt', 'roof_strut', 'eave_strut', 'girt_hold']);
/** closer bays after a run in which they failed with no section that passes; null when that is not the trouble, or they are close already */
function sxCloser(j, fields, done) {
  const bad = dqStops(j).filter(s => SX_BAY.has(s.stop) && !(Number(s.building) > 1) && !done.some(d => d.s.stop === s.stop)); if (!bad.length) return null;
  const b = sxRead(fields), r = Math.max(...bad.map(s => Number(s.ratio) || 1)), e = Math.max(SX.least, Math.min(b.wide * 0.9, b.wide / Math.sqrt(r), SX.good));
  if (!b.len || !(b.wide > SX.least + 0.3)) return null; const x = sxEven(b.len, e); return x.each < b.wide - 0.05 ? x : null;
}
const SX_OWN = /^fields\.(span|length|eave|bays|slope|endwall|ewc_role|block|block_h|wall|roof|crane)/;   // the building's own data: never changed by the program
/** one change for each thing that fails, a tried one first. Only what can be sent as it is */
const sxPicks = j => dqStops(j).filter(s => !(Number(s.building) > 1)).map(s => {
  const l = dqList(s.suggestions).filter(q => dqCan(q) && !SX_OWN.test(q.change.path)), q = l.find(x => x.tried) || l[0]; return q ? { q, s } : null;
}).filter(Boolean);
const sxKey = p => JSON.stringify(p.map(x => [x.q.change.path, x.q.change.value]));

let SX_SEND = null;   // the changes that go with the next request
{ const base = rfPostRaw; rfPostRaw = (p, body, ...a) => { if (p === '/jobs' && SX_SEND && body?.fields) { body = dqBody(body, SX_SEND); SX_SEND = null; } return base(p, body, ...a); }; }

// only for bays the client insists on
function sxAsk(root, ctx, b, go) {
  const m = modal({ title: L(`الباكية ${Math.round(b.wide * 100) / 100} م كبيرة، والتصميم مش هيطلع آمن`, `The bay is ${Math.round(b.wide * 100) / 100} m wide, and the design will not pass`),
    body: `<p>${L('متعلّم إن العميل مصرّ على التقسيم ده، وأكبر بيرلين عندنا (Z300×3 مم) مش بيعدّيه.', 'It is marked that the client insists on these bays, and our largest purlin (Z300x3 mm) does not reach that far.')}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="btn green" data-sx="fix">${L(`خليها ${b.n} باكية × ${b.each} م وصمّم`, `Make it ${b.n} bays of ${b.each} m and design`)}</button>
      <button type="button" class="btn ghost" data-sx="as">${L('صمّم زي ما العميل عاوز', 'Design as the client wants')}</button></div>
      <div class="muted" style="margin-top:8px">${L('لو قفلت النافذة مفيش حاجة هتتبعت.', 'If you close this window nothing is sent.')}</div>`, foot: '' });
  $$('[data-sx]', m.el).forEach(x => x.onclick = () => { m.el.remove(); if (x.dataset.sx === 'fix') { sxKeep(ctx, { bays_fixed: null }); sxSetBays(root, ctx, b); } go(); });
}

// before the questions that come first on the same button ("designed already with the same values"), so that they see the new bays
window.addEventListener('click', e => { const b = e.target.closest?.('#rf-go'), root = b?.closest('.rf'); if (b && !b.disabled && root?._ctx) sxAuto(root, root._ctx); }, true);
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
  base(box, ctx, R, ro); const go = $('#rf-go', box), root = box.closest('.rf'); if (!go || !root || ro || ctx.design) return;
  const run = go.onclick;
  go.onclick = function (...a) {
    const self = root._sxSelf; root._sxSelf = false;
    if (!self) { SX_SEND = null; root._sx = { n: 0, done: [], keys: [], bays: [] }; sxAuto(root, ctx); }
    const b = !self && sxOne(root) && sxLock(ctx) ? sxBays(rfFields(box)) : null;
    return b?.wide ? sxAsk(root, ctx, b, () => run.apply(go, a)) : run.apply(go, a);
  };
  sxDraw(root, ctx); box.addEventListener('change', e => { if (e.target.dataset?.rf === 'bays') sxDraw(root, ctx); }); $$('[data-md]', box).forEach(c => c.addEventListener('click', () => setTimeout(() => sxDraw(root, ctx))));
}; }
{ const base = rfPoll; rfPoll = function (root, ctx, id) { if (!ctx.design && root._sx) root._sx.job = String(id); return base(root, ctx, id); }; }

const sxLine = x => `<li><bdi dir="ltr">${esc(x.s.name || x.s.stop)} ${esc(dqRatio(x.s.ratio))}${x.q.ratio_after != null ? ` → ${esc(dqRatio(x.q.ratio_after))}` : ''}</bdi>${x.q.text ? `: <bdi dir="ltr">${esc(x.q.text)}</bdi>` : ''}</li>`;
function sxCard(root, ctx, j, S, fields) {
  const s = j.result.summary, bad = sxFails(s), out = $('#rf-out', root); if (!out || (!bad && !S?.n)) return;
  const did = S?.n ? `<div>${L('البرنامج صلّح وعاد التصميم لوحده. عدد المرات', 'The program corrected and designed again by itself. Rounds')}: ${S.n}</div><ul>${S.bays.map(b => `<li>${L('الباكيات', 'Bays')}: <bdi dir="ltr">${esc(b)}</bdi></li>`).join('')}${S.done.map(sxLine).join('')}</ul>` : '';
  let left = '';
  if (bad) {
    const w = sxRead(fields).wide, b = w > SX.bay ? sxBays(fields) : null, lock = sxLock(ctx), stops = dqStops(j), end = /^post/i.test(fields?.endwall || '') && (s.warnings || []).some(w => /building ends|end frame/i.test(String(w)));
    const why = b ? L(`السبب إن الباكية ${Math.round(w * 100) / 100} م، أكبر من اللي البيرلين بيعدّيه${lock ? '، ومتعلّم إن العميل مصرّ عليها' : ''}.`, `The bay is ${Math.round(w * 100) / 100} m, wider than the purlins reach${lock ? ', and it is marked that the client insists on it' : ''}.`)
      : end ? L('الفريم الطرفي مش مكفّي والمحرك ما لقاش قطاع يكفّي. غيّر شغل أعمدة الحائط النهائي أو خلي مهندس يعدّل الفريم.', 'The end frame does not pass and the engine found no section. Change how the end wall columns work, or let an engineer edit the frame.')
      : S && S.n >= SX.max ? L('وقف بعد أقصى عدد محاولات. محتاج مهندس.', 'It stopped after the most rounds allowed. An engineer is needed.')
      : L('المحرك ما لقاش حل مضمون. محتاج قرار مهندس.', 'The engine found no sure solution. An engineer must decide.');
    left = `<div style="margin-top:6px"><b>${L('اللي لسه فاشل', 'Still failing')}:</b></div>${stops.length ? `<ul>${stops.map(x => `<li><bdi dir="ltr">${esc(x.name || x.stop)} ${esc(dqRatio(x.ratio))}</bdi></li>`).join('')}</ul>` : ''}<div>${why}</div>
      ${ctx.ed && ctx.est().status !== 'approved' && b ? `<button type="button" class="btn sm" id="sx-bays" style="margin-top:6px">${L(`خليها ${b.n} باكية × ${b.each} م وصمّم تاني`, `Make it ${b.n} bays of ${b.each} m and design again`)}</button>` : ''}`;
  }
  out.insertAdjacentHTML('afterbegin', `<div id="sx-card" class="msg ${bad ? 'err' : 'ok'}"><b>${bad ? L('⚠ التصميم لسه مش آمن', '⚠ The design does not pass yet') : L('✔ التصميم طلع آمن بعد التصحيح', '✔ The design passes after the corrections')}</b>${did}${left}</div>`);
  const x = $('#sx-bays', out); if (x) x.onclick = () => {
    const b = sxBays(fields), go = $('#rf-go', root); if (!b || !go) return; sxKeep(ctx, { bays_fixed: null }); if (!sxSetBays(root, ctx, b)) return;
    SX_SEND = null; root._sx = { n: 0, done: [], keys: [], bays: [] }; root._sxSelf = true; x.disabled = true; go.onclick();
  };
}
{ const base = rfResult; rfResult = function (root, ctx, j) {
  const x = base(root, ctx, j), s = j?.result?.summary; if (ctx.design || !s || !sxOne(root)) return x;
  const est = ctx.est(), R = est.inputs?._rframe || {}, mine = root._sx && root._sx.job && root._sx.job === String(j.id ?? R.job) ? root._sx : null, go = $('#rf-go', root);
  const fields = j.fields && Object.keys(j.fields).length ? j.fields : R.fields || {}, picks = sxFails(s) ? sxPicks(j) : [], can = mine && mine.n < SX.max && ctx.ed && est.status !== 'approved' && go, closer = can && sxFails(s) && !sxLock(ctx) && !sxBlds(root).length ? sxCloser(j, fields, picks) : null, key = sxKey(picks) + (closer ? sxTxt(closer) : '');
  // only a design that was started on this screen goes on by itself; one that is only being looked at does not
  if (can && (picks.length || closer) && !mine.keys.includes(key)) {
    mine.n++; mine.keys.push(key); mine.done.push(...picks); if (closer) { sxSetBays(root, ctx, closer); mine.bays.push(sxTxt(closer)); } SX_SEND = mine.done.map(p => p.q); root._sxSelf = true; go.disabled = false;
    toast(L(`فيه عضو مش آمن. البرنامج بيصلّح ويعيد التصميم (محاولة ${mine.n} من ${SX.max})`, `A member does not pass. Correcting and designing again (round ${mine.n} of ${SX.max})`)); go.onclick(); return x;
  }
  sxCard(root, ctx, j, mine, fields); return x;
}; }
