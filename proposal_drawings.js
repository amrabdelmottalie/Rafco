/* RAFCO ERP — proposal drawings, part 2: the Estimation screen. RAFCO-Frame keeps the design, weights, prices and calculation note;
   the proposal drawings come from the RAFCO AutoCAD tool through the draw_jobs queue: one design, two sets (client / with sections).
   Off until an admin turns it on (app_settings.proposal_drawings). Off = the screens work exactly as before.
   Building types the tool cannot draw yet keep the RAFCO-Frame drawings, and the screen says why. */
'use strict';
const PD = { on: false, flag: false, once: false, tick: 0, tool: null };
const PD_RF = /^drawings_(client|full)$/;                    // the files of RAFCO-Frame that this replaces
const PD_SET = { client: L('نسخة العميل (من غير قطاعات)', 'Client copy (no sections)'), full: L('النسخة الكاملة بالقطاعات (داخلي)', 'Full set with sections (internal)') };
/** the switch, and whether this user may order drawings (others keep the RAFCO-Frame drawings) */
async function pdLoad() {
  try { const { data, error } = await S.sb.from('app_settings').select('value').eq('key', 'proposal_drawings').maybeSingle(); if (error) throw error;
    PD.flag = data?.value === true || data?.value === 'true'; PD.on = PD.flag && (await S.sb.rpc('draw_can_order')).data === true; } catch (e) { PD.on = false; }
  await pdTool(); return PD.on;
}
/** the version of the drawing program that is connected (the last one seen). It says which building types it can draw; when it cannot be read, only the types that every version draws are sent */
async function pdTool() {
  try { const { data, error } = await S.sb.from('draw_workers').select('version,last_seen').order('last_seen', { ascending: false, nullsFirst: false }).limit(1); if (error) throw error; PD.tool = data?.[0]?.last_seen ? data[0].version : null; } catch (e) { PD.tool = null; }
  return PD.tool;
}
const pdWhy = why => (why || []).map(w => L(w.ar, w.en)).join(L('، ', ', '));

/** the same RAFCO-Frame screen also opens in the Design section (ctx.design): nothing changes there, only in Estimation */
const pdHere = ctx => PD.on && !!ctx && !ctx.design;
{ const base = rfTab; rfTab = async function (el, ctx) {
    await pdLoad(); await base(el, ctx); if (ctx.design) return;
    const box = $('#rf-eng', el); if (!box || $('#pd-on', box) || ME().role !== 'admin') return;
    box.insertAdjacentHTML('beforeend', `<div style="margin-top:4px"><label class="chk"><input type="checkbox" id="pd-on" ${PD.flag ? 'checked' : ''}> ${L('رسومات البروبوزال من RAFCO AutoCAD (لكل المهندسين)', 'Proposal drawings from RAFCO AutoCAD (for all engineers)')}</label></div>`);
    $('#pd-on', box).onchange = async e => { const { error } = await S.sb.from('app_settings').upsert({ key: 'proposal_drawings', value: e.target.checked, updated_at: new Date().toISOString() }); if (error) { e.target.checked = PD.flag; return fail(error); } rfTab(el, ctx); };
  }; }

{ const base = rfForm; rfForm = function (box, ctx, R, ro) { base(box, ctx, R, ro);
    const t = pdHere(ctx) && $('#rf-dw', box)?.closest('label'); if (t) t.lastChild.textContent = ' ' + L('رسومات البروبوزال من RAFCO AutoCAD (PDF + DXF)', 'Proposal drawings from RAFCO AutoCAD (PDF + DXF)'); }; }

// the design request: no drawings from RAFCO-Frame when the drawing tool will make them
{ const base = rfPostRaw; rfPostRaw = async function (p, body) {
    const o = body?.options, once = PD.once; if (p === '/jobs') PD.once = false;
    if (p !== '/jobs' || !pdHere($('.rf')?._ctx) || once || !o?.drawings || RF75_ONCE || pdUnsupported(body.fields, o, false, PD.tool).length) return base(p, body);
    const out = await base(p, { ...body, options: { ...o, drawings: false } }), ctx = $('.rf')?._ctx;
    if (out.ok && out.j?.id && ctx) rf75Save(ctx, { pd_job: out.j.id });      // drawings were asked for with this design
    return out; }; }

{ const base = rfResult; rfResult = function (root, ctx, j) {
    if (!pdHere(ctx) || !j?.result) return base(root, ctx, j);
    const R = ctx.est().inputs?._rframe || {}, conv = pdConvert(ctx, j, R), files = j.result.files || [];
    base(root, ctx, conv.design ? { ...j, result: { ...j.result, files: files.filter(f => !PD_RF.test(f.kind) && f.kind !== 'design_data') } } : j);
    const out = $('#rf-out', root); if (!out) return;
    if (conv.design) return pdPanel(root, ctx, j, conv.file || (async () => conv.design));
    const has = files.some(f => PD_RF.test(f.kind)), again = !has && ctx.ed;
    pdBox(out, `<div class="msg wait">${L('التصميم ده رسوماته من RAFCO-Frame، لأن RAFCO AutoCAD لسه مابيرسمش', 'The drawings of this design come from RAFCO-Frame, because RAFCO AutoCAD does not draw this yet')}: ${esc(pdWhy(conv.why))}.</div>
      ${again ? `<button class="btn" id="pd-rf">▶ ${L('صمّم تاني ومعاه رسومات RAFCO-Frame', 'Design again with the RAFCO-Frame drawings')}</button>` : ''}`);
    if (again) $('#pd-rf', out).onclick = () => { const g = $('#rf-go', root), c = $('#rf-dw', root); if (!g) return; if (c) c.checked = true; PD.once = true; g.click(); };
  }; }
// the design itself is on another PC: its drawings are still shown
{ const base = rfShowSaved; rfShowSaved = function (root, ctx, R) { base(root, ctx, R); if (pdHere(ctx) && R.job) pdPanel(root, ctx, { id: R.job }, null); }; }

// the finished drawings stand in the project folder with the other files (the quotation picks its attachments from this list)
{ const base = listFiles; listFiles = async function (pcode) { const fs = await base(pcode);
    const { data } = await S.sb.from('project_files').select('*').eq('pcode', pcode).eq('ref_table', 'draw_jobs').like('drive_id', 'sb:%').order('id', { ascending: false });
    return [...(data || []).map(x => ({ folder: x.folder, name: x.name, path: fileRef(x), size: x.size, at: x.created_at, by: x.uploaded_by_name })), ...fs]; }; }

// The quotation keeps the picked files by their path, and a new drawing has a new path. So a picked drawing that was drawn again, or is of an earlier
// design now, would drop out (or go out) without a word: say it whenever the list of client files is opened.
{ const base = qcfAll; qcfAll = async function (r) { const all = await base(r);
    try { const picked = (await qcfDoc(r))?.data?._client_files || [], gone = picked.filter(p => /\/drawings\/\d+\//.test(p)).some(p => { const f = all.find(x => x.path === p); return !f || / - OLD COPY/.test(f.name); });
      if (gone) toast(L('⚠ رسومات البروبوزال اتغيرت بعد ما اخترت مرفقات الكوتيشن. راجع الملفات المتعلّم عليها.', '⚠ The proposal drawings changed after the quotation files were picked. Check which files are ticked.'), true); } catch (e) { console.warn('client files', e); }
    return all; }; }

/** the levels of the wall bracing are only in the drawing data file, and it could not be read or does not fit the number of rods */
const pdNoLevels = () => new Error(L('أماكن تربيط الحيطة موجودة في ملف بيانات الرسم بتاع RAFCO-Frame بس، والملف ما اتقراش أو مش راكب على عدد الأسياخ. افتح RAFCO-Frame وجرّب تاني، ولو فضلت صمّم المبنى تاني', 'The places of the wall bracing are only in the drawing data file of RAFCO-Frame, and it could not be read or does not match the number of rods. Start RAFCO-Frame and try again; if it stays, design the building again'));
function pdConvert(ctx, j, R) {
  const r = ctx.r, e = ctx.est(), client = (S.clients || []).find(c => c.id === r.client_id) || {};
  const info = { design: !!ctx.design, tool: PD.tool, fields: R.job === j.id ? R.fields : {}, buildings: R.job === j.id ? R.buildings : null, openings: R.openings, version: j.result.version || (typeof RF_FV === 'string' ? RF_FV : null), job_ref: String(j.id).slice(0, 12), date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' }),
      project: { job_no: r.pcode || r.job_no, name: r.project_name, building: e.building, client: client.name || r.client_name } };
  try {
    const own = pdDesign(j, info), file = (j.result.files || []).find(f => f.kind === 'design_data'); if (own.check) return { design: true, file: async () => {      // shared columns: only the file has the whole frame, so there is nothing to fall back on
      const d = pdFromFile(JSON.parse(await (await rfBlob(j.id, file.name)).text()), null, info); if (!own.check(d)) throw new Error(L('ملف بيانات الرسم مش مطابق لنتيجة التصميم', 'The drawing data file does not match the result of the design'));
      pdAddIssues(d, own.issues); return d; } };
    // buildings side by side: every building has its own file. If one cannot be used, our own reading of that building is
    if (own.parts) return { design: own.design, file: async () => pdSet(own.parts, await Promise.all(own.parts.map(async q => {
      if (!q.file) return q.own; try { return pdFromFile(JSON.parse(await (await rfBlob(j.id, q.file.name)).text()), q.own, q.info, q.needs); } catch (x) { console.warn('design_data', q.id, x); if (q.needs) throw pdNoLevels(); return q.own; } })), info) };
    if (!own.design || !file) return own;
    // read only when the drawings are ordered; if it cannot be read, our own reading of the result is used
    return { design: own.design, file: async () => { try { return pdFromFile(JSON.parse(await (await rfBlob(j.id, file.name)).text()), own.design, info, own.needs); } catch (x) { console.warn('design_data', x); if (own.needs) throw pdNoLevels(); return own.design; } } };
  } catch (x) { console.error('proposal drawings', x); return { why: [{ ar: 'بيانات التصميم مش كاملة (' + x.message + ')', en: 'the design data is not complete (' + x.message + ')' }] }; }
}

function pdBox(out, html) {
  let b = $('#pd-box', out); if (!b) { b = document.createElement('div'); b.id = 'pd-box'; b.className = 'panel wide'; const a = $('.ai-box', out); if (a) a.after(b); else out.prepend(b); }
  b.innerHTML = `<h4>📐 ${L('رسومات البروبوزال', 'Proposal drawings')}</h4>${html}`; return b;
}

/** design: a function that gives the design data */
async function pdOrder(ctx, j, design) {
  const e = ctx.est(), pcode = ctx.r.pcode; if (!pcode) throw new Error(L('المشروع ملوش كود لسه', 'The project has no code yet'));
  const data = await design(), row = set => ({ pcode, rfq_id: String(ctx.r.id), est_id: e.id != null ? String(e.id) : null, building: e.building || '', design: data, options: { kind: 'proposal', set }, src_job: String(j.id), created_by_name: myName() });
  const { error } = await S.sb.from('draw_jobs').insert([row('client'), row('full')]);
  if (error && error.code !== '23505') throw error;           // 23505: the same drawings are already waiting
}

/** the two sets of one design; asks for them once by itself, then follows them until they end */
async function pdPanel(root, ctx, j, design) {
  const out = $('#rf-out', root), my = ++PD.tick, live = () => my === PD.tick && document.body.contains(root) && $('#rf-out', root) === out;
  if (!$('#pd-box', out)) pdBox(out, `<div class="muted">…</div>`);
  const read = async () => { const { data, error } = await S.sb.from('draw_jobs').select(`id,options,status,attempts,error_code,error,error_items,result,created_at,hold,released_at,release_reason,issues:design->issues,${PD_SET_ISSUES}`).eq('src_job', String(j.id)).order('id', { ascending: false }).limit(12); if (error) throw error;
    return ['client', 'full'].map(s => (data || []).find(d => d.options?.set === s)); };
  let shown = false;
  const show = async () => {
    let rows, pc, busy; try { rows = await read(); if (live() && !rows[0] && !rows[1] && design && ctx.ed && ctx.est().inputs?._rframe?.pd_job === j.id) { await pdOrder(ctx, j, design); rows = await read(); }
      if (rows.some(pdOpen)) { pc = ((await S.sb.from('draw_workers').select('name,last_seen,busy,info').order('last_seen', { ascending: false, nullsFirst: false }).limit(1)).data || [])[0]; busy = await pdBusy(pc); } }
    catch (e) { if (!live()) return; if (shown) return void setTimeout(() => live() && show(), 8000);      // the line dropped while following: the order is still there
      pdBox(out, `<div class="msg warn">⚠ ${L('الرسومات ما اتطلبتش', 'The drawings were not ordered')}: ${esc(e.message)}</div>${pdAgainBtn(ctx, design, true)}`), pdWire(root, ctx, j, design, []); return; }
    if (!live()) return;
    shown = true; const open = rows.some(pdOpen), queued = open && !rows.some(d => d?.status === 'running'), off = !pdFresh(pc?.last_seen);
    pdBox(out, `${rows[0] || rows[1] ? `<table class="erows"><tbody>${rows.map((d, i) => `<tr><td><b>${esc(PD_SET[['client', 'full'][i]])}</b></td><td>${pdState(d, rows[1])}</td></tr>`).join('')}</tbody></table>${pdHeld(rows[0], ctx)}${pdNote(rows[1] || rows[0])}` : `<div class="muted">${L('لسه ما اتطلبتش رسومات للتصميم ده', 'No drawings were ordered for this design yet')}</div>`}
      ${queued && busy ? `<div class="msg wait">${L('مستنية دورها: جهاز الرسم مشغول بشغل تاني، وممكن تاخد ساعة أو اتنين. هتترسم لوحدها بعده.', 'Waiting its turn: the drawing PC is busy with other work, which can take an hour or two. It is drawn by itself after that.')} <span class="muted">${esc(busy)}</span></div>` : ''}
      ${open && off && !busy ? `<div class="msg wait">${L('جهاز الرسم مقفول أو مش متصل. الطلب محفوظ وهيترسم لوحده أول ما يشتغل.', 'The drawing PC is off or not connected. The order is kept and is drawn when it is back.')}</div>` : ''}
      ${rows.some(pdDone) ? `<div class="muted" style="margin-top:4px">${L('الملفات اتحفظت في فولدر المشروع (estimation).', 'The files are in the project folder (estimation).')} ${pdFree(rows[0]) ? L('نسخة العميل بتتعلّم لوحدها مع الكوتيشن.', 'The client copy is ticked for the quotation by itself.') : L('نسخة العميل بتاعة التصميم ده لسه مش في الفولدر: النسخة اللي اسمها OLD COPY لتصميم أقدم، ومش بتتعلّم مع الكوتيشن.', 'The client copy of this design is not in the folder yet. A file named OLD COPY is of an earlier design and is not ticked for the quotation.')}</div>` : ''}
      ${open ? (ctx.ed ? `<button class="btn ghost sm" id="pd-x" style="margin-top:6px">✕ ${L('إلغاء', 'Cancel')}</button>` : '') : pdAgainBtn(ctx, design, !rows[0] && !rows[1])}`);
    pdWire(root, ctx, j, design, rows);
    if (open) setTimeout(() => live() && show(), 4000);
  };
  await show();
}
const pdOpen = d => ['queued', 'running'].includes(d?.status);
const pdFresh = t => !!t && Date.now() - new Date(t).getTime() < 3 * 60000;
const PD_HOLDER = { drawings: L('رسومات تانية', 'other drawings'), staad: 'STAAD Pro', rafco_frame: 'RAFCO-Frame' };
/** the reason in words. The programs on the PC write { waiting: 'lock', holder } or { waiting: 'memory', free_memory_mb } */
function pdReason(i) {
  const w = pdText(i?.waiting), h = pdText(i?.holder), mb = Number(i?.free_memory_mb), k = h.toLowerCase().replace(/[^a-z]+/g, '_');
  if (w === 'lock') return h ? L('شغال دلوقتي: ', 'Running now: ') + (PD_HOLDER[k] || h) : L('برنامج تاني شغال على نفس الجهاز', 'Another program is running on the same PC');
  if (w === 'memory') return L('الذاكرة الفاضية على الجهاز مش كفاية', 'Not enough free memory on the PC') + (mb > 0 ? ` (${fmt(mb, 0)} MB)` : '');
  return w;
}
/** why an order waits: what the drawing program says itself, or else what RAFCO-Frame's engine says about the shared PC */
async function pdBusy(pc) {
  if (pdFresh(pc?.info?.waiting_at) && pdReason(pc.info)) return pdReason(pc.info);
  const { data } = await S.sb.from('rf_engines').select('last_seen,info').order('last_seen', { ascending: false }).limit(5);
  return pdReason((data || []).find(e => pdFresh(e.last_seen) && pdReason(e.info))?.info);
}
const pdAgainBtn = (ctx, design, first) => ctx.ed && design ? `<button class="btn ${first ? '' : 'ghost sm'}" id="pd-go" style="margin-top:6px">📐 ${first ? L('اطلب الرسومات', 'Order the drawings') : L('ارسم تاني', 'Draw again')}</button>` : '';
/** what an error code of the drawing program means for the engineer; its own text follows in small print */
const PD_ERR = {
  invalid_design: L('بيانات التصميم فيها حاجة لازم تتراجع، فما اترسمش. إعادة الرسم من غير تعديل هتدي نفس النتيجة.', 'Something in the design data must be checked, so nothing was drawn. Drawing again without a change gives the same result.'),
  client_sizes: L('نسخة العميل كان هيظهر فيها قطاعات، فاتوقفت وما اترسمش منها حاجة. السطور دي داخلية، ما تتبعتش للعميل.', 'The client copy would have shown section sizes, so it was stopped and nothing was drawn. These lines are internal: do not send them to the client.'),
  old_program: L('برنامج الرسم على الجهاز أقدم من بيانات التصميم ومش عارف حاجة فيها، فما اترسمش. لازم البرنامج يتحدّث وبعدها "ارسم تاني". بلّغ الأدمن.', 'The drawing program on the PC is older than the design data and does not know something in it, so nothing was drawn. Update the program, then "Draw again". Tell the admin.'),
  invalid_options: L('طلب الرسم فيه اختيار مش مظبوط. بلّغ الأدمن.', 'The drawing order has a wrong option. Tell the admin.'),
  timeout: L('الرسم خد وقت أطول من المسموح واتوقف. جرّب "ارسم تاني" لما الجهاز يفضى.', 'The drawing took longer than allowed and was stopped. Try "Draw again" when the PC is less busy.'),
  upload_failed: L('الرسومات اترسمت بس ما اترفعتش. جرّب "ارسم تاني".', 'The drawings were made but not uploaded. Try "Draw again".'),
  lost: L('جهاز الرسم وقف أثناء الشغل. جرّب "ارسم تاني".', 'The drawing PC stopped during the work. Try "Draw again".'),
};
const PD_UNKNOWN = /unknown field|not allowed|additional propert|unexpected/i;      // how the check says that it does not know a field
function pdError(d) {
  const items = d.error_items || [], sizes = d.error_code === 'invalid_design' && /client set/i.test(d.error || '');
  const old = d.error_code === 'invalid_design' && !sizes && items.some(x => PD_UNKNOWN.test(x));
  return `<span class="neg">⚠ ${L('ما اترسمش', 'not drawn')}</span> ${esc(PD_ERR[sizes ? 'client_sizes' : old ? 'old_program' : d.error_code] || L('برنامج الرسم وقف بخطأ. جرّب "ارسم تاني"، ولو اتكرر بلّغ الأدمن.', 'The drawing program stopped with an error. Try "Draw again"; if it comes back, tell the admin.'))}
    <div class="ltr muted">${esc(String(d.error || d.error_code || '').slice(0, 400))}</div>${items.length ? `<ul class="ltr">${items.slice(0, 12).map(x => `<li>${esc(x)}</li>`).join('')}</ul>${items.length > 12 ? `<div class="muted">+ ${items.length - 12}</div>` : ''}` : ''}`;
}
/** done, and by a drawing program that knows the two sets */
const pdDone = d => d?.status === 'done' && d.result?.kind === 'proposal' && d.result?.set === d.options?.set;
/** the client copy may go out: the check of the full set found nothing, or an engineer has read what it found */
const pdFree = d => pdDone(d) && Array.isArray(d.hold) && (!d.hold.length || !!d.released_at);
/** what the check of the drawing program found. The program does not stop at these, so the client copy waits for the engineer */
function pdHeld(d, ctx) {
  if (!pdDone(d) || !d.hold?.length) return '';
  const list = `<ul class="ltr">${d.hold.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  if (d.released_at) return `<div class="msg warn" id="pd-held">⚠ ${L('نسخة العميل اتسمح بيها بعد مراجعة الملاحظات دي', 'The client copy was allowed after these points were reviewed')} (${esc(dtL(d.released_at))}):${list}${L('السبب', 'Reason')}: ${esc(d.release_reason || '')}</div>`;
  const fails = d.hold.some(x => /ratios?( of| about| is| up to)*[ =:]*[1-9]|> *1\.0|not o\.?k|not safe|(?<!not |no |without )(fail|exceed|overstress)/i.test(x));      // the server refuses these as well
  return `<div class="msg err" id="pd-held"><b>⚠ ${L('نسخة العميل متوقفة. فحص الرسومات لقى:', 'The client copy is held. The check of the drawings found:')}</b>${list}
    ${fails ? L('فيه قطاع أو وصلة مش مستحملة (نسبة أكبر من 1.00)، فنسخة العميل مش هتطلع. عدّل التصميم وارسم تاني.', 'A member or a connection fails (ratio over 1.00), so the client copy cannot go out. Change the design and draw again.') : L('افتح النسخة الكاملة وراجع النقط دي. لو فيه غلط، عدّل التصميم وارسم تاني. لو سليمة، اكتب السبب.', 'Open the full set and look at these points. If something is wrong, change the design and draw again. If it is right, write the reason.')}
    ${L('السطور دي داخلية، ما تتبعتش للعميل.', 'These lines are internal: do not send them to the client.')}
    ${ctx.ed && !fails ? `<div style="margin-top:6px"><input id="pd-why" maxlength="500" style="width:min(420px,100%)" placeholder="${L('ليه نسخة العميل تنفع تطلع؟', 'Why may the client copy go out?')}"> <button class="btn sm" id="pd-free" disabled>${L('اسمح بنسخة العميل', 'Allow the client copy')}</button></div>` : ''}</div>`;
}
/** purlins and girts that are heavier than the sheets say. It holds nothing here: the client copy shows none of their sections */
const PD_SET_ISSUES = Array.from({ length: PD_MAX }, (_, i) => `b${i}:design->buildings->${i}->design->issues`).join();
function pdNote(d) {
  const all = [[d?.issues, ''], ...Array.from({ length: PD_MAX }, (_, i) => [d?.['b' + i], `BUILDING No. ${i + 1}: `])].flatMap(([v, name]) => (Array.isArray(v) ? v : []).map(q => ({ ...q, text: name + q.text })));
  const i = all.filter(q => q.id === PD_HEAVY), c = all.filter(q => q.id === PD_CHOSEN);
  const chosen = c.length ? `<div class="msg wait" id="pd-chosen"><b>⚠ ${L('أكّد أماكن المدادات التقيلة', 'Confirm the places of the heavier purlins')}</b><div>${L('RAFCO-Frame بيقول عددهم وقطاعهم، ومابيقولش أنهي مدادة. إحنا رسمنا أقرب مدادة لكل نقطة في تربيط السقف، فراجعهم على لوحة ROOF PURLINS PLAN.', 'RAFCO-Frame gives their number and section, but not which purlin. The one nearest to each roof bracing point was drawn, so check them on the sheet ROOF PURLINS PLAN.')}</div></div>` : '';
  const first = all.some(q => q.id === PD_FIRST) ? `<div class="msg wait" id="pd-first"><b>⚠ ${L('نوع جديد من الرسومات: راجع اللوحات كويس', 'A new kind of drawing: check the sheets with care')}</b><div>${L('دي من أول الرسومات اللي النسخة دي من برنامج الرسم بتعملها للنوع ده. افتح الملفات وراجعها لوحة لوحة قبل ما تتبعت لحد.', 'These are among the first drawings of this kind by this version of the drawing program. Open the files and check every sheet before they go to anyone.')}</div></div>` : '';
  if (!i.length) return first + chosen;
  return first + chosen + `<div class="msg wait" id="pd-heavy"><b>⚠ ${L('فيه مدادات أو جيرتات قطاعها غير المكتوب على اللوحات', 'Some purlins or girts have another section than the sheets say')}</b>${i.map(q => `<div class="ltr">${esc(q.text)}</div>`).join('')}
    ${L('خد القطاعات دي من كميات RAFCO-Frame، مش من لوحات النسخة الكاملة. نسخة العميل مش مكتوب فيها قطاعات المدادات والجيرتات.', 'Take these sections from the quantities of RAFCO-Frame, not from the sheets of the full set. The client copy does not show the sections of purlins and girts.')}</div>`;
}
function pdState(d, full) {
  if (!d) return '—';
  if (d.status === 'queued') return `⏳ ${d.attempts ? L('هيتحاول تاني', 'will be tried again') : L('في الطابور', 'waiting')}`;
  if (d.status === 'running') return `⏳ ${L('بيترسم…', 'drawing…')}`;
  if (d.status === 'cancelled') return L('اتلغى', 'cancelled');
  if (d.status === 'error') return pdError(d);
  if (!pdDone(d)) return `<span class="neg">⚠ ${L('برنامج الرسم على الجهاز نسخة قديمة، والملفات دي ما اتحفظتش. حدّثه وارسم تاني.', 'The drawing program on the PC is an old version, so these files were not saved. Update it and draw again.')}</span>`;
  if (d.options.set === 'client' && !pdFree(d)) return d.hold?.length ? `<span class="neg">⚠ ${L('اترسمت، ومستنية مراجعة المهندس', 'drawn, waiting for the engineer')}</span>`
    : pdOpen(full) ? `⏳ ${L('اترسمت، ومستنية فحص النسخة الكاملة', 'drawn, waiting for the check of the full set')}` : `<span class="neg">⚠ ${L('اترسمت، بس فحصها بييجي مع النسخة الكاملة اللي ما اترسمتش. ارسم تاني.', 'drawn, but its check comes with the full set, which was not drawn. Draw again.')}</span>`;
  const names = d.result.sheets || [], n = names.length, bare = !names.some(x => /^(BLDG \d+ - )?(CONNECTIONS|BASES)/i.test(x)) ? ` · <span class="muted">${L('من غير لوحات الوصلات والقواعد', 'without connection and base sheets')}</span>` : ''; return `✅ ${n} ${L('لوحة', 'sheets')}${bare} ${(d.result.files || []).filter(f => ['pdf', 'zip'].includes(f.kind)).map(f => ` · <a class="link" data-pdf="${d.id}|${f.kind}">⬇ ${f.kind === 'pdf' ? 'PDF' : L('أوتوكاد (ZIP)', 'AutoCAD (ZIP)')}</a>`).join('')}`;
}
function pdWire(root, ctx, j, design, rows) {
  const b = $('#pd-box', root); if (!b) return;
  const go = $('#pd-go', b); if (go) go.onclick = async () => { go.disabled = true; try { await pdOrder(ctx, j, design); } catch (e) { fail(e); } pdPanel(root, ctx, j, design); };
  const x = $('#pd-x', b); if (x) x.onclick = async () => { x.disabled = true; for (const d of rows) if (pdOpen(d)) { const { error } = await S.sb.rpc('draw_cancel_proposal', { p_id: d.id }); if (error) fail(error); } pdPanel(root, ctx, j, design); };
  const why = $('#pd-why', b), free = $('#pd-free', b); if (why) why.oninput = () => { free.disabled = why.value.trim().length < 5; };
  if (free) free.onclick = async () => { free.disabled = true; const { error } = await S.sb.rpc('draw_release_client', { p_id: rows[0].id, p_reason: why.value.trim() }); if (error) fail(/newer drawings/.test(error.message) ? new Error(L('اتطلبت رسومات أحدث للمبنى ده، فالنسخة دي ما ينفعش تطلع. استخدم الأحدث، أو "ارسم تاني" من التصميم ده.', 'Newer drawings of this building were ordered, so this copy cannot go out. Use the newer ones, or "Draw again" from this design.')) : error); pdPanel(root, ctx, j, design); };
  drvDrawings($$('[data-pdf]', b), 'pdf').catch(() => {});
  $$('[data-pdf]', b).forEach(a => a.onclick = async () => { const [id, kind] = a.dataset.pdf.split('|'), d = rows.find(q => q && String(q.id) === id), f = d.result.files.find(q => q.kind === kind);
    // the project folder knows the file under its final name, also after it moved to Drive
    try { const { data } = await S.sb.from('project_files').select('name,drive_id').eq('ref_table', 'draw_jobs').eq('ref_id', d.id), row = (data || []).find(q => q.name.endsWith('.' + kind)); await downloadPath(row ? fileRef(row) : f.path, row ? row.name : f.name); } catch (e) { fail(e); } });
}
