/* RAFCO ERP — "Design in STAAD" in one step, in the design screen (design_staad.js).
   The engineer fills in the building once and presses one button: RAFCO-Frame makes the model, the model goes to the STAAD check by itself, and STAAD's result shows below the form.
   When RAFCO-Frame has already made the model of exactly this building, that model goes to STAAD and RAFCO-Frame does not run again (soReady); otherwise the box says why it runs.
   Nothing about approval changes: the named approvers still decide.
   - The wish to send is kept with the building (_rframe.st_auto), so it also works when the office engine finishes after the screen was closed: it is sent when the building is opened again.
   - A design that should not be checked as it is stays where it is, and the screen says why: nothing is dropped or sent silently.
   - The box above the form says where the STAAD check is, before any design has run. */
'use strict';
const SO_AGE = 24 * 3600000;                                             // an older wish is not acted on by itself any more
const soWish = ctx => ctx.est().inputs?._rframe?.st_auto;
const soSet = (ctx, v) => { const cur = ctx.est(), { st_auto: _a, ...R } = cur.inputs?._rframe || {}; cur.inputs = { ...(cur.inputs || {}), _rframe: v ? { ...R, st_auto: v } : R }; ctx.markDirty(); };
// the parts of the model that stChanged does not see: the kind of model, the buildings beside the first one, shared columns, and openings from the 3D preview
const soShape = (root, ctx) => { const form = $('#rf-form', root), b = {}; $$('[data-rfb]', form).forEach(i => { const k = i.dataset.rfb; (b[i.closest('.rf-bld').dataset.bi] ||= {})[k] = i.value.trim() || String(rfDef(k)?.default ?? ''); });
  return stKey({ mode: form?.closest('.rf')?.dataset.mode || ctx.est().inputs?._rframe?.mode || 'frame', b, shared: $('#rf-shc', form)?.checked !== false, openings: ctx.est().inputs?._rframe?.openings || [] }); };
// the building on the screen is no longer the one of design j (a design from before this check has no st_shape, and is judged by its fields alone)
const soMoved = (root, ctx, j) => { const s = ctx.est().inputs?._rframe?.st_shape; return !!s && String(s.job) === String(j.id) && s.shape !== soShape(root, ctx); };
const SO_GO = L('صمّم على STAAD', 'Design in STAAD');

const SO_NONE = L('محطة STAAD لسه ما اتوصلتش بالبرنامج، فمفيش فحص STAAD دلوقتي. لحد ما تتوصل، تقدر تصمّم بزرار "صمّم بـ RAFCO-Frame" اللي تحت الفورم.', 'The STAAD station is not connected to the program yet, so there is no STAAD check now. Until then you can use "Design with RAFCO-Frame" below the form.');
// why this building cannot go to STAAD as it stands on the form; empty = it can
function soStop(root, st) {
  const form = $('#rf-form', root), mode = root.dataset.mode;
  if (mode === 'free') return L('الموديل الحر (DXF) مش بيتفحص على STAAD. لو ده مبنى عادي، اختار "مبنى / مباني جنب بعض" من فوق الفورم واكتب أبعاده.', 'A free model (DXF) is not checked in STAAD. If this is a normal building, choose "Building(s) side by side" above the form and enter its dimensions.');
  if (mode === 'mezz') return L('الميزانين لوحده مش بيتبعت لـ STAAD من الزرار ده. صمّمه بـ RAFCO-Frame.', 'A mezzanine on its own is not sent to STAAD by this button. Design it with RAFCO-Frame.');
  if ($$('.rf-bld', form).length && $('#rf-shc', form)?.checked === false) return ST_ONE;
  if (!st) return SO_NONE;
  const crane = $$('[data-rf="crane"],[data-rfb="crane"]', form).some(i => /^y/i.test(i.value));
  if (crane && rfHas('1.0.10') && !st.rail) return stRailText(st);       // from 1.0.10 every crane limit is at the rail
  return '';
}

const soSay = (root, html) => { root._soSay = html; soDraw(root); };
function soDraw(root) {
  const g = root._so; if (!g || !g.box.isConnected) return; const { ctx, box, st, names } = g, go = $('#rf-go', root), stop = go ? soStop(root, st) : '', busy = !!go?.disabled || !!root._soArmed;
  const pill = !st ? L('المحطة لسه ما اتوصلتش', 'Station not connected yet') : st.on ? L('المحطة شغالة', 'Station running') : L('المحطة مقفولة دلوقتي', 'Station off now');
  box.innerHTML = `<h4>${L('فحص STAAD', 'STAAD check')} <span class="pill ${st?.on ? 'in' : 'gray'}" style="float:inline-end">${pill}</span></h4>
    ${stop ? `<div class="msg wait" id="so-stop">${esc(stop)}${!st && stop !== SO_NONE ? `<br>${esc(SO_NONE)}` : ''}</div>` : ''}
    ${!go && ctx.ed ? `<div class="msg wait" id="so-stop">${L('فحص STAAD محتاج موديل من RAFCO-Frame الأول، والمحرك مش متصل دلوقتي.', 'The STAAD check needs a model from RAFCO-Frame first, and its engine is not connected now.')}</div>` : ''}
    ${!stop && st && !st.on ? `<div class="msg wait">${L('تقدر تبعت دلوقتي. الطلب هيستنى لحد ما محطة STAAD تشتغل.', 'You can send now. The request waits until the STAAD station is on.')}</div>` : ''}
    <div><span data-so-text>${L('راجع بيانات المبنى فوق ودوس الزرار مرة واحدة: RAFCO-Frame بيعمل الموديل، وبعدها STAAD بيفحصه ويقترح القطاعات. لو فيه موديل جاهز بنفس البيانات، بيروح لـ STAAD على طول. النتيجة بتظهر تحت الفورم.', 'Check the building data above and press once: RAFCO-Frame makes the model, then STAAD checks it and proposes the sections. A model that is already there for the same data goes straight to STAAD. The result shows below the form.')}</span>${names.length ? ` ${L('اعتماد القطاعات', 'Sections are approved by')}: <b>${names.map(esc).join(L(' أو ', ' or '))}</b>.` : ''}</div>
    ${root._soSay ? `<div id="so-say" role="status" style="margin-top:8px">${root._soSay}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">${go ? `<button class="btn" data-so ${stop || busy ? 'disabled' : ''}>▶ ${SO_GO}</button>` : ''}${$('#st-box h4', root) ? `<button class="btn ghost" id="so-see">${L('شوف نتيجة STAAD', 'See the STAAD result')}</button>` : ''}</div>`;
  const low = $('#so-low', root); if (low) { low.disabled = !!stop || busy; low.title = stop; }
  const b = $('[data-so]', box); if (b) b.onclick = () => soStart(root, ctx);
  const see = $('#so-see', box); if (see) see.onclick = () => $('#st-box', root)?.scrollIntoView({ behavior: 'smooth' });
}

// ---------- the model that is already there ----------
// Each value of the form that is not the one the model was made with. Unlike stChanged, an emptied box counts too: this decides whether a model goes out without a new run
function soDiff(form, job) { const has = v => stVal(v), def = k => stVal(rfDef(k)?.default), at = (o, k) => (has(o[k]) !== '' ? has(o[k]) : def(k)); return [...new Set([...Object.keys(form), ...Object.keys(job)])].filter(k => k !== 'rates' && at(form, k) !== at(job, k) && !(k === CR_REF && !rfHas(CR_MIN) && at(job, k) === 'seat' && has(form[k]) === '')); }   // an engine before 1.0.10 has no box for what the crane level is measured to: it is always the seat
const SO_FILES_ONLY = new Set(['drawings', 'calcnote', 'calcnote_secondary', 'design_data', 'model3d', 'ifc', 'shop', 'staad', 'staad_code', 'folder', 'pricing', 'shared_columns', 'openings', 'buildings']);
// rfVer() knows three numbers; corrections such as 1.0.11.1 and 1.0.11.3 differ in the fourth. A fourth number that only one side gives proves nothing
const rfSameVer = (a, b) => { const f = v => String(v).split('.')[3]; return rfVer(a) === rfVer(b) && (f(a) === undefined || f(b) === undefined || f(a) === f(b)); };
// may this finished RAFCO-Frame job go to STAAD for the building on the form? { file } or { why }. A doubt is a reason to run again
async function soFits(root, ctx, j, own) {
  const form = $('#rf-form', root), R = ctx.est().inputs?._rframe || {}, v = j.result?.version;
  if (j.status !== 'done') return { why: L('الموديل اللي قبل كده ما كملش', 'the earlier model was not finished') };
  if (!v || !rfSameVer(v, RF_FV)) return { why: `${L('الموديل الموجود معمول بنسخة تانية من RAFCO-Frame', 'the present model was made by another version of RAFCO-Frame')}${v ? ` (${v})` : ''}` };
  const fields = j.fields || (String(R.job_fields?.id) === String(j.id) ? R.job_fields.fields : null), known = own ? String(R.st_shape?.job) === String(j.id) : true;
  if (!fields || !known) return { why: L('مش متسجل الموديل الموجود اتعمل على أنهي بيانات', 'it is not recorded which data the present model was made with') };
  const d = soDiff(rfFields(form), crSeat(fields)); if (d.length) return { why: `${L('بيانات المبنى اتغيرت بعد الموديل الموجود', 'the building data changed after the present model')}: ${d.slice(0, 5).map(k => { const f = rfDef(k); return f ? L(f.ar, f.en) : k; }).join(L('، ', ', '))}${d.length > 5 ? '…' : ''}` };
  if (own && R.st_shape.shape !== soShape(root, ctx)) return { why: L('المباني اللي جنبه أو الفتحات اتغيرت بعد الموديل الموجود', 'the buildings beside it or the openings changed after the present model') };
  const [f, more] = stModels(j); if (!f || more) return { why: L('الموديل الموجود مفيهوش ملف STAAD', 'the present design has no STAAD file') };
  let t; try { t = await (f.path ? (await getBlob(f.path)).blob : await rfBlob(j.id, f.name)).text(); } catch (e) { return { why: L('ملف موديل STAAD الموجود ما اتفتحش', 'the present STAAD file could not be opened') }; }
  return /\bUNIFIED\s+2016\b/.test(t) ? { file: f } : { why: L('ملف STAAD الموجود مش على كود AISC 360-16', 'the present STAAD file is not on AISC 360-16') };
}
// { j } = send this one; { why } = RAFCO-Frame has to run, and the reason. First the building's own design, then a finished office run of the same project with the same data, such as the one of Estimation
async function soReady(root, ctx) {
  const R = ctx.est().inputs?._rframe || {}, form = $('#rf-form', root); let why = L('مفيش موديل للمبنى ده لسه', 'there is no model of this building yet');
  if (R.job) { const j = await rfGet('/jobs/' + R.job).catch(() => null), x = j ? await soFits(root, ctx, j, true) : { why: L('الموديل اللي قبل كده مش موجود على المحرك المتصل', 'the earlier model is not on the engine that is connected') }; if (x.file) return { j }; why = x.why; }
  if (root.dataset.mode && root.dataset.mode !== 'frame' || $$('.rf-bld', form).length || !ctx.r.pcode) return { why };
  try {
    const { data } = await S.sb.from('rf_jobs').select('id,fields,options').eq('pcode', ctx.r.pcode).eq('status', 'done').order('id', { ascending: false }).limit(30), now = rfFields(form), open = stKey(R.openings || []);
    for (const x of data || []) { const o = x.options || {};
      if ('off:' + x.id === String(R.job) || Object.keys(o).some(k => !SO_FILES_ONLY.has(k) && o[k] != null && o[k] !== false) || (o.buildings || []).length || stKey(o.openings || []) !== open || !o.staad || soDiff(now, crSeat(x.fields || {})).length) continue;
      const j = await rfGet('/jobs/off:' + x.id); if ((await soFits(root, ctx, j, false)).file) return { j, found: true }; }
  } catch (e) { console.warn('ready model', e); }
  return { why };
}
// the same model, limits and geometry are with STAAD's answer already, and nothing in it asks for another go
function soDone(ctx, j, row, st) {
  const same = row?.status === 'done' && row.kind === stKindNow(st) && [row.rf_job, row.rf_applied_job].some(x => x && String(x) === String(j.id)) && row.decision !== 'rejected' && stVerdict(row.result) !== 'failed';
  return same && (row.kind !== 'design' || (stKey(row.options?.depth || null) === stKey(syDepthOpt(ctx).depth) && stKey(row.geometry || null) === stKey(syGeo(ctx).geometry || null)));
}

async function soStart(root, ctx) {
  const go = $('#rf-go', root), g = root._so; if (!go || go.disabled || root._soArmed) return;
  root._soArmed = true; soSay(root, ''); let why = '';
  try {
    g.st = await stStation(); why = soStop(root, g.st); const row = why ? null : await stLast(ctx);
    if (!why && !ctx.r.pcode) why = L('المشروع ملوش كود لسه', 'The project has no code yet');
    if (!why && row && ['queued', 'running'].includes(row.status)) why = L('فيه فحص STAAD شغال للمبنى ده. استناه يخلص، أو الغيه لو لسه في الطابور.', 'A STAAD check of this building is already under way. Wait for it, or cancel it while it is still queued.');
    root._soNeed = '';
    if (!why) {
      const x = await soReady(root, ctx);
      if (x.j && soDone(ctx, x.j, row, g.st) && root._soTwice !== row.id) { root._soTwice = row.id; root._soArmed = false; return soSay(root, `<div class="msg wait" id="so-same">${L('STAAD صمّم المبنى ده بنفس البيانات قبل كده، والنتيجة تحت الفورم. لو عايزه يعيد من الأول، دوس الزرار تاني.', 'STAAD has already done this building with the same data. The result is below the form. To do it again from the start, press the button once more.')}</div>`); }
      const same = x.j && root._soTwice !== row?.id ? obSame(x.j, row, g.st) : ''; if (same) { root._soTwice = row.id; root._soArmed = false; return soSay(root, `<div class="msg err" id="ob-same">${same}</div>`); }   // design_one_button.js
      if (x.j) {
        const { j } = x, cur = ctx.est(), R = cur.inputs?._rframe || {}, shape = soShape(root, ctx);
        if (x.found) { const { st_prev: _p, st_auto: _a, ...rest } = R; cur.inputs = { ...cur.inputs, _rframe: { ...rest, job: j.id, fields: rfFields($('#rf-form', root)), job_fields: { id: j.id, fields: j.fields }, st_shape: { job: j.id, shape }, at: new Date().toISOString() } }; ctx.markDirty(); }
        const no = await soSend(root, ctx, j, { shape, again: true }); root._soArmed = false; root._soWhy = null; if (!no) root._soTwice = null;
        soSay(root, no ? `<div class="msg err">${esc(no)}</div>` : `<div class="msg ok" id="so-ready">${x.found ? L('لقينا موديل جاهز بنفس بيانات المبنى في المشروع ده، فاتبعت لـ STAAD على طول من غير ما RAFCO-Frame يشتغل.', 'A finished model with the same building data was found in this project, so it went straight to STAAD without a RAFCO-Frame run.') : L('الموديل الموجود مطابق لبيانات المبنى، فاتبعت لـ STAAD على طول من غير ما RAFCO-Frame يشتغل.', 'The present model matches the building data, so it went straight to STAAD without a RAFCO-Frame run.')} ${L('النتيجة هتظهر تحت الفورم.', 'The result shows below the form.')}</div>`);
        return rfResult(root, ctx, j);
      }
      root._soNeed = x.why;
      const std = $('#rf-std', root); if (std && !std.checked) { std.checked = true; std.dispatchEvent(new Event('change')); }   // STAAD needs its model
      RF75_ONCE = null; $('#rf-run', root).innerHTML = ''; await go.onclick();                                        // the same design as the RAFCO-Frame button; rfPoll below takes over when it has started
      if (root._soArmed) why = L('RAFCO-Frame ما بدأش التصميم، فما اتبعتش حاجة لـ STAAD. السبب مكتوب تحت الفورم. صلّح القيم ودوس تاني.', 'RAFCO-Frame did not start the design, so nothing was sent to STAAD. The reason is below the form. Correct the values and press again.');
    }
  } catch (e) { why = stWords(e); }
  root._soArmed = false; if (why) soSay(root, `<div class="msg err">${esc(why)}</div>`); else soDraw(root);
}

const SO_RUN = need => `<div class="msg in">${need ? `<div id="so-need">${L('RAFCO-Frame لازم يشتغل المرة دي، لأن', 'RAFCO-Frame has to run this time, because')} ${esc(need)}.</div>` : ''}${L('RAFCO-Frame بيعمل الموديل. أول ما يخلص هيتبعت لـ STAAD لوحده. لو قفلت الشاشة قبلها، هيتبعت لما تفتح المبنى ده تاني.', 'RAFCO-Frame is making the model. It goes to STAAD by itself when it is ready. If you leave the screen before that, it is sent when you open this building again.')}</div>`;
const SO_ERR = () => `<div class="msg err">${L('RAFCO-Frame وقف قبل ما يكمّل الموديل، فما اتبعتش حاجة لـ STAAD. السبب مكتوب تحت الفورم.', 'RAFCO-Frame stopped before the model was ready, so nothing was sent to STAAD. The reason is below the form.')}</div>`;
{ const base = rfPoll; rfPoll = async function (root, ctx, id) {
    if (ctx.design && root._soShape) { const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), st_shape: { job: id, shape: root._soShape } } }; ctx.markDirty(); }
    if (ctx.design && root._soArmed) { root._soArmed = false; soSet(ctx, { job: id, at: new Date().toISOString(), shape: root._soShape }); const need = root._soNeed; setTimeout(() => soSay(root, SO_RUN(need))); }
    await base(root, ctx, id); if (!ctx.design || !document.body.contains(root)) return;
    if (String(soWish(ctx)?.job) === String(id) && (await rfGet('/jobs/' + id).catch(() => null))?.status === 'error') { soSet(ctx, null); return soSay(root, SO_ERR()); }
    soDraw(root);
  }; }

// the design is ready: send it, or say why not. Returns the reason, empty when it was sent
async function soSend(root, ctx, j, a) {
  const n = stModels(j).length, form = $('#rf-form', root), by = L('افحص على STAAD', 'Check in STAAD');
  if (n > 1) return ST_ONE;
  if (!n) return L('RAFCO-Frame ما طلعش موديل STAAD للتصميم ده، فما اتبعتش حاجة.', 'RAFCO-Frame made no STAAD model for this design, so nothing was sent.');
  const st = await stStation();
  if (!stDesigns(st) && !j.result?.summary?.ok) return L(`تصميم RAFCO-Frame محتاج مراجعة، فما اتبعتش لـ STAAD لوحده. راجع التحذيرات تحت. لو عايز تفحصه زي ما هو، دوس "${by}".`, `The RAFCO-Frame design needs a review, so it was not sent to STAAD by itself. See the warnings below. To check it as it is, press "${by}".`);
  if (form && $('[data-rf]', form) && (a.shape !== soShape(root, ctx) || soDiff(rfFields(form), crSeat(stFields(ctx, j))).length)) return L('بيانات المبنى اتغيرت وRAFCO-Frame بيصمّم، فما اتبعتش التصميم القديم. صمّم تاني.', 'The building data changed while RAFCO-Frame was designing, so the old design was not sent. Design again.');
  const row = await stLast(ctx); if (!a.again && row && String(row.rf_job) === String(j.id)) return '';                           // sent already, from another screen
  if (row && ['queued', 'running'].includes(row.status)) return L('فيه فحص STAAD شغال لتصميم أقدم للمبنى ده، فالتصميم الجديد ما اتبعتش.', 'A STAAD check of an older design of this building is under way, so the new design was not sent.');
  await stSend(ctx, j, stKindNow(st), null); return '';
}
// the connection dropped while sending: the wish is kept, also for the next time this building is opened, and it is tried again. A request that did arrive is not sent twice: soSend() finds it
async function soKeep(root, ctx, j, a, box) {
  for (;;) {
    try { return await soSend(root, ctx, j, a); } catch (e) { if (!stNet(e)) throw e; }
    soSet(ctx, a); box.innerHTML = `<div class="msg wait" id="so-lost">${L('الاتصال قطع والموديل بيتبعت لـ STAAD. هيتبعت لوحده أول ما الاتصال يرجع.', 'The connection dropped while the model was being sent to STAAD. It is sent by itself as soon as the connection is back.')}</div>`;
    await new Promise(res => setTimeout(res, 5000)); if (!root.isConnected) return ''; soSet(ctx, null);
  }
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    const a = ctx.ed && soWish(ctx), id = String(j.id);
    if (a && String(a.job) === id && !root._soBusy) {
      soSet(ctx, null);                                                  // once only, whatever happens next
      root._soBusy = (async () => { let why; try { why = Date.now() - new Date(a.at).getTime() > SO_AGE ? L('التصميم ده فات عليه أكتر من يوم، فما اتبعتش لـ STAAD لوحده. راجعه ودوس "صمّم على STAAD" اللي فوق الفورم.', 'This design is more than a day old, so it was not sent to STAAD by itself. Check it, then press "Design in STAAD" above the form.') : await soKeep(root, ctx, j, a, box); } catch (e) { why = stWords(e); }
        root._soWhy = why ? { id, why } : null; root._soSay = why ? '' : `<div class="msg ok">${L('الموديل اتبعت لـ STAAD. النتيجة هتظهر تحت الفورم.', 'The model was sent to STAAD. The result shows below the form.')}</div>`; })();
    }
    if (root._soBusy) { box.innerHTML = `<div class="msg in">${L('الموديل جاهز، وبيتبعت لـ STAAD…', 'The model is ready and is being sent to STAAD…')}</div>`; await root._soBusy; root._soBusy = null; }
    await base(box, root, ctx, j); if (!box.isConnected) return;
    const w = root._soWhy; if (w && w.id === id) { $('#st-go', box)?.addEventListener('click', () => { root._soWhy = null; }, true); const h = $('.panel > h4', box); if (h && !$('#st-rail', box)) h.insertAdjacentHTML('afterend', `<div class="msg err" id="so-why">${esc(w.why)}</div>`); }
    soDraw(root);
  }; }

// the second button stands next to "Design with RAFCO-Frame", at the end of the form
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
    base(box, ctx, R, ro); const go = $('#rf-go', box); if (!ctx.design || !go || $('#so-low', box)) return; const root = box.closest('.rf');
    const run = go.onclick; go.onclick = async function (...a) { root._soShape = soShape(root, ctx); try { return await run.apply(go, a); } finally { root._soShape = null; } };   // every design remembers the building it was made from
    $('#rf75-opt', box)?.remove();                                       // in Design STAAD looks for the lightest sections; the search stays in Estimation
    go.classList.add('ghost'); go.insertAdjacentHTML('afterend', `<button class="btn" id="so-low">▶ ${SO_GO}</button>`); $('#so-low', box).onclick = () => { soStart(root, ctx); root._so?.box.scrollIntoView({ behavior: 'smooth' }); };
  }; }
{ const base = rfTab; rfTab = async function (el, ctx) {
    if (!ctx.design) return base(el, ctx);
    $('#so-box')?.remove(); el.insertAdjacentHTML('beforebegin', '<div class="panel wide" id="so-box"></div>'); const box = $('#so-box'), g = { ctx, box, st: null, names: [] }; let root = null;
    const read = async () => { try { const [st, ap] = await Promise.all([stStation(), stApproval()]); g.st = st; g.names = ap.names || []; } catch (e) { if (stNet(e)) { if (!root) box.innerHTML = `<h4>${L('فحص STAAD', 'STAAD check')}</h4><div class="msg wait" id="so-net">${L('الاتصال قطع. الشاشة بتحاول تاني لوحدها.', 'The connection dropped. The screen is trying again by itself.')}</div>`; return null; } box.innerHTML = `<h4>${L('فحص STAAD', 'STAAD check')}</h4><div class="msg err">${esc(e.message)}</div>`; return false; } return true; };
    box.innerHTML = `<h4>${L('فحص STAAD', 'STAAD check')}</h4>`; for (let i = 0, v; !(v = await read()); i++) { if (v === false || i >= 24) return base(el, ctx); await new Promise(res => setTimeout(res, 5000)); if (!box.isConnected) return; }
    const join = () => {                                                 // the form comes after the engine has answered
      const r = $('.rf', el); if (!r || r === root) return !!root; root = r; r._so = g; for (const ev of ['click', 'change']) r.addEventListener(ev, e => { if (!e.composedPath().some(x => x === box || x.id === 'bd-box')) setTimeout(() => soDraw(r)); }); return true; };
    const old = $('.rf', el); old?.remove();                             // so that the form of this building is not taken for the one before it
    const look = setInterval(() => { if (!box.isConnected || (join() && $('#rf-form > *, #rf-retry', root))) { clearInterval(look); if (root) soDraw(root); } }, 100);
    const tick = async () => { if (!box.isConnected) return; if (await read() && root) soDraw(root); setTimeout(tick, 30000); }; setTimeout(tick, 30000);
    await base(el, ctx); if (!box.isConnected || !join()) return; soDraw(root);
    const a = soWish(ctx); if (!a || !ctx.ed) return;                    // RAFCO-Frame may still be on it, or may have stopped meanwhile
    const s = (await rfGet('/jobs/' + a.job).catch(() => null))?.status; if (!soWish(ctx)) return;
    if (s === 'error') { soSet(ctx, null); soSay(root, SO_ERR()); } else if (['queued', 'running'].includes(s)) soSay(root, SO_RUN());
  }; }
