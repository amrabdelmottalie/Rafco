/* RAFCO ERP — design drawings after the STAAD check. Loaded after design_one_step.js and proposal_drawings.js.
   A building whose STAAD check is closed and approved gets a button that orders its design sheets from the RAFCO AutoCAD tool (the same queue as the proposal drawings).
   They are a DRAFT until one of the approvers (st_approvers) approves the drawings here; the server writes the approval and the sheets are drawn again without the DRAFT stamp.
   Off until an admin turns it on (app_settings.design_drawings). Off = no drawings box for the engineers.
   Also here, always on: the notes of RAFCO-Frame about its files (result.warnings, from 1.0.10), shown beside the files in Design and Estimation. */
'use strict';
const DD = { tick: 0 };
const DD_OK = 'no valid engineering approval';                 // the one open point that the approval itself closes
async function ddFlag() { try { const { data, error } = await S.sb.from('app_settings').select('value').eq('key', 'design_drawings').maybeSingle(); if (error) throw error; return data?.value === true || data?.value === 'true'; } catch (e) { return false; } }

/** the same rule as draw_st_closed() in the database, for the design that is on the screen */
const ddClosed = (row, j) => !!row && row.status === 'done' && row.decision === 'approved' && !(row.accepted || []).length && !row.result?.demo && stClean(row.result) && String(stPartsJob(row)) === String(j.id);

/** the plates of the frames, each combination once: [flange, flange, web] */
const ddPlates = d => [...new Set(d.frames.flatMap(f => [...f.columns, ...f.rafters]).flatMap(m => m.segments).map(s => [[s.outer_flange.b, s.outer_flange.t].join('x'), [s.inner_flange.b, s.inner_flange.t].join('x')].sort().join(' ') + ' ' + s.web_t))].sort().join('|');

/** what can be drawn of this design: { design() } or { why }. Everything comes from the RAFCO-Frame job that STAAD checked, not from the form. */
function ddSource(ctx, j, row) {
  const R = { ...(ctx.est().inputs?._rframe || {}), job: j.id, fields: stFields(ctx, j) }, old = !(j.result.files || []).some(f => f.kind === 'design_data');
  if (row.sections && stKey(row.sections) !== stKey(j.result.sections)) return { why: [{ ar: 'قطاعات التصميم ده مختلفة عن اللي STAAD فحصها. افحص تاني.', en: 'the sections of this design differ from the ones STAAD checked. Check again.' }] };
  const conv = pdConvert(ctx, j, R); if (!conv.design) return { why: conv.why };
  return { old, design: async () => {
    const d = conv.file ? await conv.file() : structuredClone(conv.design);
    if (!old && d === conv.design) throw new Error(L('ملف بيانات الرسم من RAFCO-Frame ما اتقراش', 'The drawing data file of RAFCO-Frame could not be read'));
    if (!old && ddPlates(d) !== ddPlates(conv.design)) throw new Error(L('ملف بيانات الرسم فيه قطاعات غير اللي STAAD فحصها، فما اتطلبتش رسومات', 'The drawing data file has other sections than the ones STAAD checked, so nothing was ordered'));
    d.revision.no = String(ctx.job?.rev ?? d.revision.no).padStart(2, '0');
    if (old) d.missing = (d.missing || []).map(m => /proposal/.test(m.why) ? { ...m, why: 'RAFCO-Frame gives it from version 1.0.10' } : m);
    return d;
  } };
}

/** result.warnings are notes about the files only, such as knee columns that are too short in the 3D model. They hold nothing: what is wrong with the design is in summary.warnings. */
{ const base = rfResult; rfResult = function (root, ctx, j) { base(root, ctx, j);
  const notes = (Array.isArray(j.result?.warnings) ? j.result.warnings : []).map(pdText).filter(Boolean), table = $('#rf-out [data-rfd]', root)?.closest('table'); if (!notes.length || !table) return;
  table.insertAdjacentHTML('beforebegin', `<div class="msg wait" data-rf-notes><b>${L('ملاحظات على الملفات دي قبل ما تستخدمها', 'Read before you use these files')}</b><ul class="ltr">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>`); }; }

{ const base = stPanel; stPanel = async function (box, root, ctx, j) { await base(box, root, ctx, j); if (ctx.design && box.isConnected) await ddPanel(box, root, ctx, j).catch(e => console.warn('design drawings', e)); }; }

const ddPoints = d => (Array.isArray(d.result?.blockers) ? d.result.blockers.filter(x => x !== DD_OK) : [L('برنامج الرسم ما بعتش قايمة الفحص', 'the drawing program gave no check list')]);
// what the engineer must look at although it holds nothing: the program gives it among its warnings
const ddNote = d => pdNote({ issues: (Array.isArray(d.result?.warnings) ? d.result.warnings : []).map(x => /^(PG-2|NEW-1): (.*)$/.exec(x)).filter(Boolean).map(m => ({ id: m[1], text: m[2] })) });
const ddFiles = d => (d.result?.files || []).filter(f => ['pdf', 'zip'].includes(f.kind)).map(f => ` · <a class="link" data-ddf="${d.id}|${f.kind}">⬇ ${f.kind === 'pdf' ? 'PDF' : L('أوتوكاد (ZIP)', 'AutoCAD (ZIP)')}</a>`).join('');
function ddState(d) {
  if (d.status === 'queued') return `⏳ ${d.attempts ? L('هيتحاول تاني', 'will be tried again') : L('في الطابور', 'waiting')}`;
  if (d.status === 'running') return `⏳ ${L('بيترسم…', 'drawing…')}`;
  if (d.status === 'cancelled') return L('اتلغى', 'cancelled');
  if (d.status === 'error') return pdError(d);
  return `${d.result?.draft === false ? '✅' : '📝'} ${(d.result?.sheets || []).length} ${L('لوحة', 'sheets')}${ddFiles(d)}`;
}

/** the form was changed after the design: the same test as in the STAAD box */
const ddChanged = (root, ctx, j) => { const f = $('#rf-form', root); return ctx.ed && !!f && !!$('[data-rf]', f) && (stChanged(rfFields(f), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j)); };
const DD_CHANGED = L('بيانات المبنى اتغيرت بعد التصميم، فالرسومات وقفت. صمّم وافحص تاني الأول.', 'The building data changed after the design, so the drawings are on hold. Design and check again first.');

async function ddPanel(stBox, root, ctx, j) {
  const my = ++DD.tick, live = () => my === DD.tick && stBox.isConnected, on = await ddFlag(), admin = ME().role === 'admin'; if (!live()) return;
  let el = stBox.parentElement.querySelector('#dd-box'); if (!on && !admin) return el?.remove();
  const row = await stLast(ctx), closed = ddClosed(row, j); if (!live()) return;
  if (!closed && !admin) return el?.remove();
  if (!el) { el = document.createElement('div'); el.id = 'dd-box'; el.className = 'panel wide'; el.style.marginTop = '12px'; } if (stBox.nextElementSibling !== el) stBox.after(el);
  const head = `<h4>📐 ${L('رسومات التصميم', 'Design drawings')}</h4>${admin ? `<label class="chk"><input type="checkbox" id="dd-on" ${on ? 'checked' : ''}> ${L('رسومات التصميم من RAFCO AutoCAD بعد فحص STAAD (لكل المهندسين)', 'Design drawings from RAFCO AutoCAD after the STAAD check (for all engineers)')}</label>` : ''}`;
  const sw = () => { const c = $('#dd-on', el); if (c) c.onchange = async () => { const { error } = await S.sb.from('app_settings').upsert({ key: 'design_drawings', value: c.checked, updated_at: new Date().toISOString() }); if (error) { c.checked = on; return fail(error); } ddPanel(stBox, root, ctx, j); }; };
  if (!on || !closed) { el.innerHTML = head + (on ? `<div class="muted">${L('الرسومات بتتطلب بعد ما فحص STAAD للتصميم ده يخلص ويتعتمد.', 'The drawings are ordered after the STAAD check of this design is finished and approved.')}</div>` : ''); return sw(); }

  const ap = await stApproval(), may = ctx.ed || ap.me;
  const show = async () => {
    const src = ddChanged(root, ctx, j) ? { hold: DD_CHANGED } : ddSource(ctx, j, row);
    const { data, error } = await S.sb.from('draw_jobs').select('id,status,attempts,approves,error_code,error,error_items,result,created_at,created_by_name').eq('st_job', row.id).eq('options->>kind', 'design').order('id', { ascending: false }).limit(20); if (!live()) return;
    if (error) { el.innerHTML = `${head}<div class="msg err">${esc(error.message)}</div>`; return sw(); }
    const draft = data.find(d => !d.approves), done = draft && data.find(d => d.approves === draft.id && d.status !== 'cancelled'), issued = done?.status === 'done' && done.result?.draft === false;
    const rows = [done, draft].filter(Boolean), open = rows.some(pdOpen), points = draft?.status === 'done' ? ddPoints(draft) : [], ready = !src.hold && draft?.status === 'done' && !points.length && (!done || done.status === 'error' || (done.status === 'done' && !issued));
    let pc, busy; if (open) { pc = ((await S.sb.from('draw_workers').select('name,last_seen,busy,info').order('last_seen', { ascending: false, nullsFirst: false }).limit(1)).data || [])[0]; busy = pdFresh(pc?.info?.waiting_at) && pdReason(pc.info); if (!live()) return; }
    const wait = open && !rows.some(d => d.status === 'running');
    el.innerHTML = `${head}
      ${src.hold ? `<div class="msg wait" id="dd-hold">${src.hold}</div>` : ''}
      ${src.why ? `<div class="msg wait">${L('RAFCO AutoCAD مش هيقدر يرسم المبنى ده', 'RAFCO AutoCAD cannot draw this building')}: ${esc(pdWhy(src.why))}</div>` : ''}
      ${src.old ? `<div class="msg wait" id="dd-old">${rfVer(j.result.version || RF_FV) >= rfVer('1.0.10') ? L('RAFCO-Frame ما طلعش ملف بيانات الرسم للتصميم ده، فمفيش رسومات كاد ليه لحد ما يتحسب تاني.', 'RAFCO-Frame gave no drawing data file for this design, so there are no CAD drawings for it until it is calculated again.') : L('نسخة RAFCO-Frame اللي صممت المبنى ده ما بتبعتش تفاصيل الوصلات والقواعد. الرسومات هتطلع من غيرها، وهتفضل مسودة. اللوحات دي بتيجي من نسخة 1.0.10.', 'The RAFCO-Frame version of this design does not send the connection and base details. The drawings come without them and stay a draft. Those sheets come from version 1.0.10.')}</div>` : ''}
      ${rows.length ? `<table class="erows"><tbody>${rows.map(d => `<tr><td><b>${d.approves ? L('النسخة المعتمدة', 'Approved set') : L('مسودة (DRAFT)', 'Draft')}</b></td><td>${ddState(d)}${d.approves && d.status === 'done' ? `<div class="muted">${L('اعتمد الرسومات', 'Drawings approved by')}: ${esc(d.created_by_name || '')} · ${esc(dtL(d.created_at))}</div>` : ''}</td></tr>`).join('')}</tbody></table>` : `<div class="muted">${L('فحص STAAD اتقفل. لسه ما اتطلبتش رسومات للتصميم ده.', 'The STAAD check is closed. No drawings were ordered for this design yet.')}</div>`}
      ${wait ? `<div class="msg wait">${busy ? `${L('مستنية دورها: جهاز الرسم مشغول بشغل تاني.', 'Waiting its turn: the drawing PC is busy with other work.')} <span class="muted">${esc(busy)}</span>` : pdFresh(pc?.last_seen) ? L('هتترسم خلال دقايق.', 'It is drawn within minutes.') : L('جهاز الرسم مقفول أو مش متصل. الطلب محفوظ وهيترسم لوحده أول ما يشتغل.', 'The drawing PC is off or not connected. The order is kept and is drawn when it is back.')}</div>` : ''}
      ${points.length ? `<div class="msg wait" id="dd-points"><b>${L('نقط مفتوحة، والرسومات هتفضل مسودة لحد ما تتقفل', 'Open points: the drawings stay a draft until they are closed')} (${points.length})</b><ul class="ltr">${points.slice(0, 30).map(x => `<li>${esc(x)}</li>`).join('')}</ul>${points.length > 30 ? `<div class="muted">+ ${points.length - 30}</div>` : ''}</div>` : ''}
      ${draft?.status === 'done' ? ddNote(draft) : ''}
      ${done?.status === 'done' && !issued ? `<div class="msg err">${L('الرسومات طلعت مسودة رغم الاعتماد، فما اتحطتش في ملفات الشغلانة.', 'The sheets came out as a draft in spite of the approval, so they were not put in the job files.')}</div>` : ''}
      ${issued ? `<div class="msg ok">${L('الرسومات اتعتمدت وموجودة في ملفات الشغلانة. الختم: ISSUED FOR APPROVAL، يعني جاهزة تتبعت لاعتماد العميل.', 'The drawings are approved and in the job files. The stamp is ISSUED FOR APPROVAL: ready to be sent for the approval of the client.')}</div>` : ''}
      ${ready && !ap.me ? `<div class="msg wait">${ap.names.length ? `${L('الرسومات مستنية اعتماد', 'The drawings wait for approval by')}: <b>${ap.names.map(esc).join(L(' أو ', ' or '))}</b>` : L('لسه ما اتحددش مين يعتمد الرسومات', 'No approver has been set yet')}</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        ${ready && ap.me ? `<button class="btn" id="dd-ok">🖊 ${L('راجعت الرسومات، اعتمدها', 'I reviewed the drawings, approve them')}</button>` : ''}
        ${may && !open && !src.why && !src.hold ? `<button class="btn ${rows.length ? 'ghost sm' : ''}" id="dd-go">📐 ${rows.length ? L('ارسم مسودة تاني', 'Draw the draft again') : L('اعمل الرسومات', 'Make the drawings')}</button>` : ''}
        ${may && open ? `<button class="btn ghost sm" id="dd-x">✕ ${L('إلغاء', 'Cancel')}</button>` : ''}</div>`;
    sw();
    const act = (id, fn) => { const b = $(id, el); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { fail(ddWords(e)); } if (live()) await show(); }; }, rpc = async (n, a) => { const { error: e } = await S.sb.rpc(n, a); if (e) throw e; };
    const same = () => { if (ddChanged(root, ctx, j)) throw new Error(DD_CHANGED); };
    act('#dd-go', async () => { same(); await rpc('draw_order_design', { p_st_job: row.id, p_design: await src.design() }); });
    act('#dd-ok', async () => { same(); await rpc('draw_approve_design', { p_id: draft.id }); });
    act('#dd-x', async () => { for (const d of rows) if (pdOpen(d)) await rpc('draw_cancel_design', { p_id: d.id }); });
    $$('[data-ddf]', el).forEach(a => a.onclick = async () => { const [id, kind] = a.dataset.ddf.split('|'), d = rows.find(q => String(q.id) === id), f = d.result.files.find(q => q.kind === kind);
      try { const { data: fs } = await S.sb.from('project_files').select('name,drive_id').eq('ref_table', 'draw_jobs').eq('ref_id', d.id), r = (fs || []).find(q => q.name.endsWith('.' + kind)); await downloadPath(r ? fileRef(r) : f.path, r ? r.name : f.name); } catch (e) { fail(e); } });
    if (open) setTimeout(() => { if (live()) show().catch(e => console.warn('design drawings', e)); }, 4000);
  };
  await show();
}
/** what the server refuses, in words */
const DD_SAY = [[/not closed and approved/, L('فحص STAAD للمبنى ده مش مقفول ومعتمد، أو فيه فحص أحدث. افتح المبنى من جديد.', 'The STAAD check of this building is not closed and approved, or there is a newer one. Open the building again.')],
  [/newer draft/, L('فيه مسودة أحدث اتطلبت. راجعها هي.', 'A newer draft was ordered. Review that one.')], [/open points/, L('لسه فيه نقط مفتوحة في الرسومات، فما ينفعش تتعتمد.', 'The drawings still have open points, so they cannot be approved.')],
  [/already approved/, L('الرسومات دي اتعتمدت قبل كده.', 'These drawings are already approved.')], [/not allowed/, L('مالكش صلاحية للخطوة دي.', 'You are not allowed to do this.')],
  [/draw_jobs_pcode_check|violates check/, L('كود المشروع فيه حروف ما تنفعش في اسم الملفات.', 'The project code has characters that cannot be used in file names.')]];
const ddWords = e => { const w = DD_SAY.find(([r]) => r.test(e?.message || '')); return w ? new Error(w[1]) : e; };
