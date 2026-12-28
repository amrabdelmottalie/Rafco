/* RAFCO ERP — STAAD design: the calculation note of a closed building.
   Loaded after design_drawings.js and before nav.js. No SQL, no AI.
   RAFCO-Frame writes the whole note (engine 1.0.11.18 and later): the frames from STAAD's files and pictures, the rest from its own design of STAAD's final sections.
   The ERP puts one request in the RAFCO-Frame queue (rf_jobs, options.staad_note) that names the station's files; the engine answers with one PDF. */
'use strict';

const snSave = (blob, name) => { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
const snGet = async path => { const { data, error } = await ST_FILES().download(path); if (error) throw error; return data; };
const snClosed = r => r?.status === 'done' && r.decision === 'approved' && !(r.accepted || []).length && stClean(r.result) && String(r.result?.demo) !== 'true';
const snSource = row => 'st_' + row.id;
const snRfId = row => Number((String(stPartsJob(row)).match(/^off:(\d+)$/) || [])[1]) || null;      // the queue number of RAFCO-Frame's design on the final sections
const snPdfOf = n => (n?.result?.files || []).find(f => f.kind === 'calcnote' && f.path);
const snFailed = n => n?.status === 'error' || n?.status === 'cancelled' || (n?.status === 'done' && (!snPdfOf(n) || !!n.result?.staad_note?.error));
// a note is out of date when RAFCO-Frame's design of the building was made again after it
const snOld = (n, row) => { const job = n?.options?.staad_note?.job; return !!job && job !== snRfId(row); };

// the station's files of this check, as the engine wants them named. Files that the station did not make are left out: the engine draws its own figures then
function snFiles(row) {
  const F = row.files || {}, one = (kind, name) => (F[name] ? [{ kind, name, bucket: 'st-files', path: F[name] }] : []);
  const pics = F['pictures.json'] ? [...one('pictures', 'pictures.json'), ...Object.keys(F).filter(k => /^pic_.*\.png$/i.test(k)).sort().flatMap(k => one('picture', k))] : [];
  return [...one('result', 'result.json'), ...one('std', 'final.std'), ...one('anl', 'final.ANL'), ...pics];
}
// the engine that was seen last says whether it writes this note
async function snEngine() {
  const { data, error } = await S.sb.from('rf_engines').select('name,last_seen,version,info').order('last_seen', { ascending: false }).limit(1); if (error) throw error;
  const e = (data || [])[0]; return e ? { ...e, notes: Number(e.info?.accepts?.staad_note) >= 1 } : null;
}
/* full = false: the note only, from the design that the office PC kept. full = true: the same design is run once again with its note,
   for an office PC that no longer keeps it */
async function snSend(ctx, row, bases, full) {
  const job = snRfId(row); if (!job) throw new Error(L('تصميم RAFCO-Frame على القطاعات النهائية لازم يكون اتعمل على محرك المكتب', 'RAFCO-Frame\'s design on the final sections must have been made on the office engine'));
  const note = { source: snSource(row), bases: !!bases, files: snFiles(row) }; let fields = {}, options = { folder: 'design', staad_note: { job, ...note } };
  if (full) {
    const { data, error } = await S.sb.from('rf_jobs').select('fields,options').eq('id', job).maybeSingle(); if (error) throw error;
    if (!data?.options?.editor) throw new Error(L('تصميم RAFCO-Frame على قطاعات STAAD مش موجود. احسب الوصلات والقواعد تاني.', 'RAFCO-Frame\'s design on STAAD\'s sections was not found. Calculate the connections and bases again.'));
    fields = data.fields || {}; options = { ...data.options, folder: 'design', staad_note: note };
  }
  const est = ctx.est(), { error } = await S.sb.from('rf_jobs').insert({ pcode: ctx.r.pcode, rfq_id: String(ctx.r.id), est_id: null, building: est.building || '', fields, options, status: 'queued', log: [], created_by_name: myName() });
  if (error) throw new Error(error.message);
}

function snNoteHtml(n, row, wait) {
  if (!n) return '';
  const r = n.result || {}, s = r.staad_note || {}, who = `<div class="muted">${esc(n.created_by_name || '')} · ${esc(new Date(n.created_at).toLocaleString())}</div>`;
  if (['queued', 'running'].includes(n.status)) return `<div class="msg in"><b>${n.status === 'queued' ? L('النوتة في الطابور', 'The note is waiting in the queue') : L('RAFCO-Frame بيكتب النوتة', 'RAFCO-Frame is writing the note')}</b>${wait ? `<div style="white-space:pre-line">${esc(wait)}</div>` : ''}</div>${who}`;
  if (snFailed(n)) return `<div class="msg err"><b>${L('النوتة ما اتعملتش', 'The note was not made')}</b><div class="ltr" style="white-space:pre-line">${esc(s.error || n.error || (n.status === 'cancelled' ? L('اتلغى الطلب', 'The request was cancelled') : ''))}</div></div>${who}`;
  const old = snOld(n, row), no = r.summary?.ok === false, list = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => (typeof x === 'object' ? x.text || x.reason || JSON.stringify(x) : String(x)));
  const warns = list(s.warnings), skipped = Array.isArray(s.members_not_compared) ? s.members_not_compared.length : Number(s.members_not_compared) || 0;
  return `${old ? `<div class="msg err">${L('النوتة دي قديمة: تصميم RAFCO-Frame للمبنى اتعمل من جديد بعدها.', 'This note is out of date: RAFCO-Frame\'s design of the building was made again after it.')}</div>` : ''}
    <div class="msg ${no || warns.length || skipped ? 'wait' : 'ok'}"><b>${no ? L('النوتة مش للإرسال: المبنى مش ناجح في STAAD أو فيه نسبة فوق الحد', 'Do not send this note: the building did not pass STAAD, or a ratio is over the limit') : L('النوتة جاهزة', 'The note is ready')}</b>
      ${s.max_ratio != null ? `<div>${L('أعلى نسبة', 'Highest ratio')}: <span class="ltr">${esc(s.max_ratio)}</span></div>` : ''}
      ${skipped ? `<div>${L('أعضاء ما اتقارنتش', 'Members not compared')}: ${skipped}</div>` : ''}
      ${warns.length ? `<ul style="margin:4px 0 0">${warns.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}</div>
    ${who}<div><a class="link ltr" data-snpdf>⬇ ${esc(snPdfOf(n).name)}</a></div>`;
}

const snLatest = async (ctx, row) => { const { data, error } = await S.sb.from('rf_jobs').select('*').eq('pcode', ctx.r.pcode).eq('options->staad_note->>source', snSource(row)).order('id', { ascending: false }).limit(1); if (error) throw error; return (data || [])[0] || null; };

async function snPanel(box, root, ctx, j, row) {
  const n = await snLatest(ctx, row), live = !!n && ['queued', 'running'].includes(n.status);
  const eng = ctx.ed && !live ? await snEngine() : null, wait = live ? await rfWaitMsg(n) : '';
  if (!box.isConnected) return;
  const ready = !!(row.files?.['final.std'] && row.files?.['result.json']), office = !!snRfId(row), pics = !!row.files?.['pictures.json'];
  const why = !ready ? L('محطة STAAD ما حفظتش ملفات الفحص ده (final.std و result.json)، فالنوتة محتاجة نسخة أحدث من المحطة وفحص جديد.', 'The STAAD station did not save the files of this check (final.std and result.json). The note needs a newer station version and a new check.')
    : !office ? L('تصميم RAFCO-Frame على القطاعات النهائية اتعمل على الجهاز ده، مش على محرك المكتب. احسبه تاني على محرك المكتب عشان النوتة.', 'RAFCO-Frame\'s design on the final sections was made on this PC, not on the office engine. Calculate it again on the office engine for the note.')
    : !eng?.notes ? L('محرك RAFCO-Frame الحالي لسه ما بيعملش نوتة STAAD. الزرار هيشتغل لوحده لما النسخة الجديدة تتركب.', 'The present RAFCO-Frame engine does not write the STAAD note yet. The button turns on by itself once the new version is installed.') : '';
  const form = !ctx.ed || live ? '' : why ? `<div class="msg wait" id="sn-no">${why}</div>`
    : `<p class="muted" style="margin:0 0 6px">${L('RAFCO-Frame بيكتب النوتة كلها: الفريمات بأرقام STAAD، والباقي من تصميمه على نفس القطاعات.', 'RAFCO-Frame writes the whole note: the frames with STAAD\'s numbers, the rest from its design of the same sections.')} ${pics ? L('صور STAAD موجودة.', 'The STAAD pictures are there.') : L('المحطة ما بعتتش صور، فالرسومات هتترسم من ملفات STAAD.', 'The station sent no pictures, so the figures are drawn from the STAAD files.')}</p>
      <label class="chk" style="margin:4px 0"><input type="checkbox" id="sn-bases" style="width:auto"> ${L('ضيف صفحات القواعد والجوايط (عند الطلب بس)', 'Add the base plate and anchor bolt pages (only when asked for)')}</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="sn-go">${n && !snFailed(n) ? L('اعمل النوتة من جديد', 'Make the note again') : L('اعمل النوتة الحسابية', 'Make the calculation note')}</button>
      ${n && snFailed(n) ? `<button class="btn ghost" id="sn-full">${L('اعملها مع إعادة تشغيل التصميم كله', 'Make it with a new run of the whole design')}</button>` : ''}</div>`;
  box.innerHTML = `<div class="panel wide"><h4>${L('النوتة الحسابية', 'Calculation note')}</h4>${snNoteHtml(n, row, wait)}${form}</div>`;
  const again = () => snPanel(box, root, ctx, j, row);
  const send = full => async e => { e.currentTarget.disabled = true; const btn = e.currentTarget; try { await snSend(ctx, row, $('#sn-bases', box)?.checked, full); await again(); } catch (x) { btn.disabled = false; fail(x); } };
  const go = $('#sn-go', box), whole = $('#sn-full', box), dl = $('[data-snpdf]', box);
  if (go) go.onclick = send(false);
  if (whole) whole.onclick = send(true);
  if (dl) dl.onclick = async () => { try { const f = snPdfOf(n), { blob } = await getBlob(f.path); snSave(blob, f.name); } catch (x) { fail(x); } };
  if (live) setTimeout(() => { if (box.isConnected) again().catch(fail); }, ST_POLL);
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!box.isConnected || $('#sn-box', box)) return;
    try { const row = await stLast(ctx); if (!snClosed(row) || String(stPartsJob(row)) !== String(j.id) || !box.isConnected || $('#sn-box', box)) return;
      box.insertAdjacentHTML('beforeend', '<div id="sn-box"></div>'); await snPanel($('#sn-box', box), root, ctx, j, row); } catch (e) { fail(e); }
  }; }
