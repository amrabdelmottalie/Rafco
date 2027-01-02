/* RAFCO ERP — the question before every design: do the end wall columns carry the rafter, or only the wind?
   No answer is assumed: without one the design is not sent. The answer lives in RAFCO-Frame's own field "endwall" (Post and beam = they carry the rafter), so there is no second field;
   _rframe.end_wall only records that somebody answered, who and when. It goes with the design in st_jobs.geometry, and the approver sees it. Changing the field by hand asks again. */
const EW_POST = /^post/i, EW_KIND = v => (EW_POST.test(v || '') ? 'carry' : 'wind');
const EW_SAY = { carry: L('شايلة الرافتر (بوست آند بيم)', 'They carry the rafter (post and beam)'), wind: L('للرياح بس، والعمود خفيف', 'Wind only, and the column stays light') };
const ewFields = root => $$('#rf-form [data-rf="endwall"], #rf-form [data-rfb="endwall"]', root);
/** the recorded answer, when it is still what the form says for every building; otherwise null */
const ewAnswer = (ctx, root) => { const a = ctx.est().inputs?._rframe?.end_wall; if (!a || !EW_SAY[a.answer]) return null; const f = root ? ewFields(root) : []; return f.every(i => EW_KIND(i.value) === a.answer) ? a : null; };
const EW_ASK = L('جاوب الأول على سؤال أعمدة الحائط النهائي: شايلة الرافتر، ولا للرياح بس؟', 'First answer the question about the end wall columns: do they carry the rafter, or only the wind?');
function ewSet(root, ctx, v) {
  const f = ewFields(root); if (!f.length) return toast(L('خانة نوع الإند وول مش موجودة في الفورم. اتأكد إن محرك RAFCO-Frame متصل.', 'The end wall type is not on the form. Make sure RAFCO-Frame’s engine is connected.'), true);
  for (const i of f) if (EW_KIND(i.value) !== v) { i.value = v === 'carry' ? 'Post and beam' : 'Rigid frame'; i.dispatchEvent(new Event('change', { bubbles: true })); }
  const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), end_wall: { answer: v, by: ME().full_name || '', at: new Date().toISOString() } } }; ctx.markDirty(); if (ctx.design) soDraw(root); else ewDraw(root, ctx);
}
{ const base = soStop; soStop = (root, st) => base(root, st) || (ewAnswer(root._so?.ctx || root._ctx, root) ? '' : EW_ASK); }
// RAFCO-Frame lists "ewc_role" among its fields from the version that knows it. It is never a box on the form: the question fills it
let EW_FV = '';
const EW_ON = () => EW_FV !== '' && EW_FV === RF_FV, ewFrame = root => !['free', 'mezz'].includes(root?.dataset.mode);
{ const base = rf75Inject; rf75Inject = function () { base(); if (Array.isArray(RF_FIELDS) && RF_FIELDS.some(f => f.key === 'ewc_role')) { EW_FV = RF_FV; RF_FIELDS = RF_FIELDS.filter(f => f.key !== 'ewc_role'); } }; }
const EW_RIGID = v => !v || /^rigid/i.test(v), EW_ROLE = { wind: 'wind_only', carry: 'carries_rafter' };
{ const base = rfFields; rfFields = function (box) { const o = base(box), root = box?.closest?.('.rf'), a = EW_ON() && root?._ctx && ewFrame(root) ? ewAnswer(root._ctx, root) : null; if (a && EW_RIGID(o.endwall)) o.ewc_role = EW_ROLE[a.answer]; return o; }; }
// Every run of a normal building carries the role with a rigid end wall, or the engine refuses it. A run without one repeats a design from before the question, and in that model the column held the rafter
const ewBody = (p, body) => {
  if (!EW_ON() || !['/jobs', '/preview'].includes(p) || !body?.fields?.span || body.options?.free) return body;
  const role = body.fields.ewc_role || EW_ROLE.carry, put = f => { const { ewc_role: _r, ...x } = f; return EW_RIGID(x.endwall) ? { ...x, ewc_role: role } : x; }, b = body.options?.buildings;
  return { ...body, fields: put(body.fields), ...(Array.isArray(b) ? { options: { ...body.options, buildings: b.map(x => put({ ...(body.fields.endwall ? { endwall: body.fields.endwall } : {}), ...x })) } } : {}) };
};
{ const base = rfPost; rfPost = (p, body) => base(p, ewBody(p, body)); }
{ const base = rfPostRaw; rfPostRaw = (p, body) => base(p, ewBody(p, body)); }

const ewBox = (ctx, a) => { const x = document.createElement('div'); x.id = 'ew-q'; x.className = 'msg ' + (a ? 'in' : 'wait');
  x.innerHTML = `<b>${L('أعمدة الحائط النهائي (الإند وول) شغالة إزاي؟', 'How do the end wall columns work?')}</b><div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:6px">${Object.entries(EW_SAY).map(([k, t]) => `<label class="chk"><input type="radio" name="ew" value="${k}" ${a?.answer === k ? 'checked' : ''} ${ctx.ed ? '' : 'disabled'}> ${t}</label>`).join('')}</div>${a ? `<div class="muted">${esc(a.by)} · ${esc(new Date(a.at).toLocaleString())}</div>` : ''}${ewNote(a?.answer, EW_ON() || !ewFields(document).some(i => EW_RIGID(i.value)))}`; return x; };
function ewDraw(root, ctx) {
  $('#ew-q', root)?.remove(); if (ctx.design || !EW_ON() || !ewFrame(root)) return; const go = $('#rf-go', root); if (!go) return;
  const x = ewBox(ctx, ewAnswer(ctx, root)); go.parentElement.before(x); $$('input[name=ew]', x).forEach(i => i.onchange = () => ewSet(root, ctx, i.value));
}
{ const base = soDraw; soDraw = function (root) {
  base(root); const g = root._so; if (!g || !g.box.isConnected || !$('#rf-go', root) || !ewFrame(root)) return; const h = $('h4', g.box); if (!h) return;
  $('#ew-q', g.box)?.remove(); const x = ewBox(g.ctx, ewAnswer(g.ctx, root)); h.after(x); $$('input[name=ew]', x).forEach(i => i.onchange = () => ewSet(root, g.ctx, i.value));
}; }
// Estimation: a passing message was easy to miss, and the design looked started when nothing was sent (P0035). Ask in a window, and go on with the answer
function ewPick(root, ctx, next) {
  const m = modal({ title: L('التصميم لسه ما بدأش: أعمدة الحائط النهائي (الإند وول) شغالة إزاي؟', 'The design has not started yet: how do the end wall columns work?'),
    body: `<div style="display:flex;gap:10px;flex-wrap:wrap">${Object.entries(EW_SAY).map(([k, t]) => `<button type="button" class="btn" data-ew="${k}">${t}</button>`).join('')}</div><div class="muted" style="margin-top:8px">${L('التصميم هيبدأ أول ما تختار. لو قفلت النافذة مفيش حاجة هتتبعت.', 'The design starts as soon as you choose. If you close this window nothing is sent.')}</div>`, foot: '' });
  $$('[data-ew]', m.el).forEach(b => b.onclick = () => { m.el.remove(); ewSet(root, ctx, b.dataset.ew); if (ewAnswer(ctx, root)) next(); });
}
// RAFCO-Frame's own button: always asked in Design, and in Estimation once the engine uses the answer
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
  base(box, ctx, R, ro); const go = $('#rf-go', box), root = box.closest('.rf'); if (!go || !root || ro) return; const run = go.onclick;
  go.onclick = function (...a) { if (ewFrame(root) && (ctx.design || EW_ON()) && !ewAnswer(ctx, root)) {
    if (ctx.design) { toast(EW_ASK, true); document.getElementById('ew-q')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    return ewPick(root, ctx, () => run.apply(go, a)); } return run.apply(go, a); };
  if (!ctx.design) { ewDraw(root, ctx); box.addEventListener('change', () => ewDraw(root, ctx)); $$('[data-md]', box).forEach(c => c.addEventListener('click', () => setTimeout(() => ewDraw(root, ctx)))); }
}; }
// what each answer means with the programs as they are now. "Expandable" already lets the column head slide; only a rigid end wall from an engine without ewc_role holds the rafter up
const ewNote = (v, known) => (v === 'carry' ? `<div style="margin-top:6px">${typeof pdToolNew2 === 'function' && pdToolNew2(PD.tool)
    ? L('رسومات الكاد للبوست آند بيم بتطلع مسودة، لأن RAFCO-Frame مش بيبعت مقاس بليتة الكاب بليت ومساميرها.', 'The CAD drawings of a post and beam end wall stay a draft, because RAFCO-Frame does not give the cap plate’s plate and bolts.')
    : L('برنامج الرسم المتصل مش بيرسم البوست آند بيم، فمش هيبقى فيه رسومات كاد للمبنى ده.', 'The connected drawing program cannot draw post and beam, so this building gets no CAD drawings.')}</div>`
  : v === 'wind' && !known ? `<div style="margin-top:6px"><b>${L('خد بالك', 'Note')}:</b> ${L('موديل STAAD اللي بيطلع من RAFCO-Frame دلوقتي لسه بيخلّي العمود ده يسند الرافتر رأسيًا. لحد ما ده يتصلح هناك، نتيجة الفريم الطرفي ممكن تطلع أخف من اللازم.', 'The STAAD model that RAFCO-Frame makes now still lets this column hold the rafter up. Until that is corrected there, the end frame may come out too light.')}</div>` : '');
// the other ways a design goes out end here too
{ const base = stSend; stSend = async function (ctx, j, kind, parent) { if (kind === 'design' && !ewAnswer(ctx, document)) throw new Error(EW_ASK); return base(ctx, j, kind, parent); }; }
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
  await base(box, root, ctx, j); if (!ctx.design || !box.isConnected) return;
  try {
    const row = await stLast(ctx), h = $('.panel', box); if (!row || row.status !== 'done' || !h || $('#ew-row', box)) return; const D = row.kind === 'design' ? row : await sfDesign(ctx, row), a = D?.geometry?.end_wall;
    const x = document.createElement('div'); x.id = 'ew-row'; x.className = 'msg ' + (EW_SAY[a?.answer] ? 'in' : 'wait'); x.style.marginTop = '8px';
    x.innerHTML = EW_SAY[a?.answer] ? `${L('أعمدة الحائط النهائي', 'End wall columns')}: <b>${EW_SAY[a.answer]}</b> <span class="muted">${esc(a.by || '')}</span>${ewNote(a.answer, stFields(ctx, j)?.ewc_role === EW_ROLE.wind || !EW_RIGID(stFields(ctx, j)?.endwall))}` : L('التصميم ده اتعمل من غير إجابة على سؤال أعمدة الحائط النهائي (شايلة الرافتر، ولا للرياح بس؟).', 'This design was made without an answer to the question about the end wall columns (do they carry the rafter, or only the wind?).');
    // the station (0.7.1) names the end wall columns that hold a rafter up in the model it checked
    const up = (Array.isArray(row.result?.end_wall_support) ? row.result.end_wall_support : []).map(s => s?.gl).filter(v => v != null);
    if (up.length && a?.answer === 'wind') x.insertAdjacentHTML('beforeend', `<div class="msg err" id="ew-clash" style="margin-top:6px"><b>${L('الموديل عكس الإجابة', 'The model contradicts the answer')}</b><br>${L('الإجابة "للرياح بس"، لكن في موديل STAAD العمود شايل الرافتر. محاور', 'The answer is "wind only", but in the STAAD model the column holds the rafter up. Grid lines')}: <span class="ltr">${esc([...new Set(up)].join(', '))}</span></div>`);
    const at = $('#st-err', box); if (!box.isConnected || $('#ew-row', box)) return; if (at) at.before(x); else h.append(x);
  } catch (e) { console.warn('end wall', e); }
}; }
