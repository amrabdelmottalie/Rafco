/* RAFCO ERP — "Design in STAAD" in one step, in the design screen (design_staad.js).
   The engineer fills in the building once and presses one button: RAFCO-Frame makes the model, the model goes to the STAAD check by itself, and STAAD's result shows below the form.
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
    <div><span data-so-text>${L('راجع بيانات المبنى تحت ودوس الزرار مرة واحدة: RAFCO-Frame بيعمل الموديل، وبعدها STAAD بيفحصه ويقترح القطاعات. النتيجة بتظهر تحت الفورم.', 'Check the building data below and press once: RAFCO-Frame makes the model, then STAAD checks it and proposes the sections. The result shows below the form.')}</span>${names.length ? ` ${L('اعتماد القطاعات', 'Sections are approved by')}: <b>${names.map(esc).join(L(' أو ', ' or '))}</b>.` : ''}</div>
    ${root._soSay ? `<div id="so-say" role="status" style="margin-top:8px">${root._soSay}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">${go ? `<button class="btn" data-so ${stop || busy ? 'disabled' : ''}>▶ ${SO_GO}</button>` : ''}${$('#st-box h4', root) ? `<button class="btn ghost" id="so-see">${L('شوف نتيجة STAAD', 'See the STAAD result')}</button>` : ''}</div>`;
  const low = $('#so-low', root); if (low) { low.disabled = !!stop || busy; low.title = stop; }
  const b = $('[data-so]', box); if (b) b.onclick = () => soStart(root, ctx);
  const see = $('#so-see', box); if (see) see.onclick = () => $('#st-box', root)?.scrollIntoView({ behavior: 'smooth' });
}

async function soStart(root, ctx) {
  const go = $('#rf-go', root), g = root._so; if (!go || go.disabled || root._soArmed) return;
  root._soArmed = true; soSay(root, ''); let why = '';
  try {
    g.st = await stStation(); why = soStop(root, g.st); const row = why ? null : await stLast(ctx);
    if (!why && !ctx.r.pcode) why = L('المشروع ملوش كود لسه', 'The project has no code yet');
    if (!why && row && ['queued', 'running'].includes(row.status)) why = L('فيه فحص STAAD شغال للمبنى ده. استناه يخلص، أو الغيه لو لسه في الطابور.', 'A STAAD check of this building is already under way. Wait for it, or cancel it while it is still queued.');
    if (!why) {
      const std = $('#rf-std', root); if (std && !std.checked) { std.checked = true; std.dispatchEvent(new Event('change')); }   // STAAD needs its model
      RF75_ONCE = null; $('#rf-run', root).innerHTML = ''; await go.onclick();                                        // the same design as the RAFCO-Frame button; rfPoll below takes over when it has started
      if (root._soArmed) why = L('RAFCO-Frame ما بدأش التصميم، فما اتبعتش حاجة لـ STAAD. السبب مكتوب تحت الفورم. صلّح القيم ودوس تاني.', 'RAFCO-Frame did not start the design, so nothing was sent to STAAD. The reason is below the form. Correct the values and press again.');
    }
  } catch (e) { why = e.message; }
  root._soArmed = false; if (why) soSay(root, `<div class="msg err">${esc(why)}</div>`); else soDraw(root);
}

const SO_RUN = () => `<div class="msg in">${L('RAFCO-Frame بيعمل الموديل. أول ما يخلص هيتبعت لـ STAAD لوحده. لو قفلت الشاشة قبلها، هيتبعت لما تفتح المبنى ده تاني.', 'RAFCO-Frame is making the model. It goes to STAAD by itself when it is ready. If you leave the screen before that, it is sent when you open this building again.')}</div>`;
const SO_ERR = () => `<div class="msg err">${L('RAFCO-Frame وقف قبل ما يكمّل الموديل، فما اتبعتش حاجة لـ STAAD. السبب مكتوب تحت الفورم.', 'RAFCO-Frame stopped before the model was ready, so nothing was sent to STAAD. The reason is below the form.')}</div>`;
{ const base = rfPoll; rfPoll = async function (root, ctx, id) {
    if (ctx.design && root._soShape) { const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), st_shape: { job: id, shape: root._soShape } } }; ctx.markDirty(); }
    if (ctx.design && root._soArmed) { root._soArmed = false; soSet(ctx, { job: id, at: new Date().toISOString(), shape: root._soShape }); setTimeout(() => soSay(root, SO_RUN())); }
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
  if (form && $('[data-rf]', form) && (a.shape !== soShape(root, ctx) || stChanged(rfFields(form), crSeat(stFields(ctx, j))))) return L('بيانات المبنى اتغيرت وRAFCO-Frame بيصمّم، فما اتبعتش التصميم القديم. صمّم تاني.', 'The building data changed while RAFCO-Frame was designing, so the old design was not sent. Design again.');
  const row = await stLast(ctx); if (row && String(row.rf_job) === String(j.id)) return '';                           // sent already, from another screen
  if (row && ['queued', 'running'].includes(row.status)) return L('فيه فحص STAAD شغال لتصميم أقدم للمبنى ده، فالتصميم الجديد ما اتبعتش.', 'A STAAD check of an older design of this building is under way, so the new design was not sent.');
  await stSend(ctx, j, stKindNow(st), null); return '';
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    const a = ctx.ed && soWish(ctx), id = String(j.id);
    if (a && String(a.job) === id) {
      soSet(ctx, null);                                                  // once only, whatever happens next
      root._soBusy = (async () => { let why; try { why = Date.now() - new Date(a.at).getTime() > SO_AGE ? L('التصميم ده فات عليه أكتر من يوم، فما اتبعتش لـ STAAD لوحده. راجعه وابعته من الزرار اللي تحت.', 'This design is more than a day old, so it was not sent to STAAD by itself. Check it, then send it with the button below.') : await soSend(root, ctx, j, a); } catch (e) { why = e.message; }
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
    go.classList.add('ghost'); go.insertAdjacentHTML('afterend', `<button class="btn" id="so-low">▶ ${SO_GO}</button>`); $('#so-low', box).onclick = () => { soStart(root, ctx); root._so?.box.scrollIntoView({ behavior: 'smooth' }); };
  }; }
{ const base = rfTab; rfTab = async function (el, ctx) {
    if (!ctx.design) return base(el, ctx);
    $('#so-box')?.remove(); el.insertAdjacentHTML('beforebegin', '<div class="panel wide" id="so-box"></div>'); const box = $('#so-box'), g = { ctx, box, st: null, names: [] };
    const read = async () => { try { const [st, ap] = await Promise.all([stStation(), stApproval()]); g.st = st; g.names = ap.names || []; } catch (e) { box.innerHTML = `<h4>${L('فحص STAAD', 'STAAD check')}</h4><div class="msg err">${esc(e.message)}</div>`; return false; } return true; };
    box.innerHTML = `<h4>${L('فحص STAAD', 'STAAD check')}</h4>`; if (!(await read())) return base(el, ctx);
    let root = null;
    const join = () => {                                                 // the form comes after the engine has answered
      const r = $('.rf', el); if (!r || r === root) return !!root; root = r; r._so = g; for (const ev of ['click', 'change']) r.addEventListener(ev, () => setTimeout(() => soDraw(r))); return true; };
    const old = $('.rf', el); old?.remove();                             // so that the form of this building is not taken for the one before it
    const look = setInterval(() => { if (!box.isConnected || (join() && $('#rf-form > *, #rf-retry', root))) { clearInterval(look); if (root) soDraw(root); } }, 100);
    const tick = async () => { if (!box.isConnected) return; if (await read() && root) soDraw(root); setTimeout(tick, 30000); }; setTimeout(tick, 30000);
    await base(el, ctx); if (!box.isConnected || !join()) return; soDraw(root);
    const a = soWish(ctx); if (!a || !ctx.ed) return;                    // RAFCO-Frame may still be on it, or may have stopped meanwhile
    const s = (await rfGet('/jobs/' + a.job).catch(() => null))?.status; if (!soWish(ctx)) return;
    if (s === 'error') { soSet(ctx, null); soSay(root, SO_ERR()); } else if (['queued', 'running'].includes(s)) soSay(root, SO_RUN());
  }; }
