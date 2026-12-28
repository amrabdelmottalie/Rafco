/* RAFCO ERP — the last check of a design whose frames STAAD changed (TRIAL, not released).
   Struts that wind also bends are proven only by RAFCO-Frame's own ratio (design.unbraced[]), and the ratios in the file that was sent belong to RAFCO-Frame's earlier sections.
   So for a changed design with "bracing_unconfirmed" the order is: RAFCO-Frame's run on the final sections, STAAD's check of that new file, then one approval, on that check.
   stAgain() in design_staad.js says which designs; design_by_staad.js offers the run; this file sends the check and shows the design beside it. The database holds the same rule (st_design_struts.sql).
   Loaded after design_model_match.js. */
'use strict';
let SF_NEXT = 0;                                                          // the design whose check goes by itself when the run that was started on this page is ready
const SF_HOLD = L('الرسومات والنوتة واقفين: STAAD غيّر القطاعات، ولازم يفحص حساب RAFCO-Frame على القطاعات النهائية ويتعتمد الفحص ده.', 'The drawings and the note are on hold: STAAD changed the sections, so it must check RAFCO-Frame’s run on the final ones, and that check must be approved.');

function sfSend(h, root, ctx, j, row, again) {
  const form = $('#rf-form', root), moved = !!form && !!$('[data-rf]', form) && (stChanged(rfFields(form), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j)), x = document.createElement('div'); x.className = 'msg in'; x.id = 'sf-box'; x.style.marginTop = '8px';
  x.innerHTML = `${L('RAFCO-Frame حسب الوصلات والقواعد ونسب الشكالات على قطاعات STAAD النهائية. فاضل STAAD يفحص الموديل ده، وبعده الاعتماد.', 'RAFCO-Frame calculated the connections, bases and strut ratios on STAAD’s final sections. STAAD must now check that model; the approval follows.')}${moved ? `<br>${L('بيانات المبنى اتغيرت، فلازم تصميم جديد.', 'The building data changed, so a new design is needed.')}` : ctx.ed ? ` <button class="btn sm" id="sf-go">${L('ابعت الموديل النهائي لـ STAAD', 'Send the final model to STAAD')}</button>` : ''}`;
  h.append(x); const go = $('#sf-go', x); if (!go) return;
  go.onclick = async () => { go.disabled = true; try { await stSend(ctx, j, 'check', null); } catch (e) { fail(e); } again().catch(fail); };
  if (SF_NEXT === row.id) { SF_NEXT = 0; if (!$('#sy-parts.wait', h) && !fxHolds(j)) go.click(); }                                   // a file is missing, or a connection fails (design_fix_loop.js): the engineer decides first
}

// the design that a check follows: its run on the final sections is the model of the check
const SF_FROM = new Map();
async function sfDesign(ctx, row) {
  if (!row) return null; if (SF_FROM.has(row.id)) return SF_FROM.get(row.id);
  // a round of notes names its design, because its model is no longer the design's own run. Its final check follows the same design
  let from = row.note_round; if (row.kind === 'verify' && row.parent_id) { const { data, error } = await S.sb.from('st_jobs').select('note_round').eq('id', row.parent_id).maybeSingle(); if (error) throw error; from = data?.note_round; }
  if (from) { let d = null; if (from.design) { const { data, error } = await S.sb.from('st_jobs').select('*').eq('id', from.design).maybeSingle(); if (error) throw error; d = data; } SF_FROM.set(row.id, d); return d; }
  if (row.kind !== 'check') return null;
  const { data, error } = await S.sb.from('st_jobs').select('*').eq('model_id', ctx.est().id).eq('kind', 'design').eq('rf_applied_job', row.rf_job).lt('id', row.id).order('id', { ascending: false }).limit(1); if (error) throw error;
  const d = (data || [])[0] || null; SF_FROM.set(row.id, d); return d;
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!ctx.design || !box.isConnected) return; let row, D; try { row = await stLast(ctx); if (String(row?.rf_job) !== String(j.id)) return; D = await sfDesign(ctx, row); } catch (e) { return; }
    const h = $('.panel', box); if (!D || !h || !box.isConnected || $('#sf-from', box)) return; const again = () => stPanel(box, root, ctx, j);
    if (row.kind === 'verify' && row.status !== 'done') return;                                                                     // the panel's own button is the final check
    if (['error', 'cancelled'].includes(row.status)) {                                                                              // the panel's own button would start a new design
      const old = $('#st-go', box), x = document.createElement('div'); x.id = 'sf-from'; x.className = 'msg wait'; x.style.marginTop = '8px'; if (!old) return; old.remove();
      x.innerHTML = `${L('التصميم نفسه موجود. فاضل فحص الموديل النهائي بس.', 'The design itself is there. Only the check of the final model is left.')} <button class="btn sm" id="sf-re">${L('ابعت الموديل النهائي تاني لـ STAAD', 'Send the final model to STAAD again')}</button>`; h.append(x);
      if (row.note_round && !row.note_round.fix) { x.textContent = L('التصميم نفسه موجود، والطلب بتاع ملاحظاتك هو اللي ما كملش. ابعت الملاحظات تاني من الخانة اللي تحت.', 'The design itself is there. Only the request with your notes did not finish. Send the notes again from the box below.'); return; }
      $('#sf-re', x).onclick = async e => { e.target.disabled = true; try { await stSend(ctx, j, 'check', null); } catch (err) { fail(err); } again().catch(fail); }; return; }
    if (row.status !== 'done') return;
    const un = [...(Array.isArray(D.result?.design?.unproven) ? D.result.design.unproven : []).map(String), SY_FORCE].map(esc).concat(smTell(ctx, j, D)), x = document.createElement('div'), files = [...$$('h4', h)].find(y => y.textContent.trim() === L('ملفات STAAD', 'STAAD files')); x.id = 'sf-from';
    const head = row.note_round?.fix ? `<b>${L('ده فحص STAAD للقطاعات بعد التصحيح', 'This is STAAD’s check of the sections after the correction')}</b><br>${L('الموديل ده من حساب RAFCO-Frame على القطاعات المعدلة بوصلاتها. الاعتماد هنا بيقفل المبنى. المقارنة اللي تحت للتصميم قبل التصحيح.', 'This model is from RAFCO-Frame’s run on the corrected sections with their connections. The approval here closes the building. The comparison below is for the design before the correction.')}`
      : row.note_round ? `<b>${L('دي نتيجة ملاحظاتك على تصميم STAAD', 'This is the result of your notes on the STAAD design')}</b><br>${L('الموديل ده من حساب RAFCO-Frame على قطاعات التصميم. لو فيه قطاعات جديدة، بعد اعتمادها لازم فحص نهائي. المقارنة اللي تحت للتصميم قبل الملاحظات.', 'This model is from RAFCO-Frame’s run on the sections of the design. New sections need a final check after their approval. The comparison below is for the design before the notes.')}`
      : row.kind === 'verify' ? `<b>${L('ده الفحص النهائي بعد ملاحظاتك', 'This is the final check after your notes')}</b><br>${L('الموديل ده فيه القطاعات اللي اعتمدتها مع الملاحظات. الاعتماد هنا بيقفل المبنى. المقارنة اللي تحت للتصميم قبل الملاحظات.', 'This model has the sections you approved with the notes. The approval here closes the building. The comparison below is for the design before the notes.')}` : '';
    x.innerHTML = `<div class="msg in">${head || `<b>${L('ده الفحص الأخير لتصميم STAAD', 'This is the last check of the STAAD design')}</b><br>${L('الموديل ده من حساب RAFCO-Frame على قطاعات STAAD النهائية، ونسب الشكالات محسوبة عليها. الاعتماد هنا بيقفل المبنى.', 'This model is from RAFCO-Frame’s run on STAAD’s final sections, and the strut ratios are calculated on them. The approval here closes the building.')}`}</div><div id="sy-cmp"></div>
      <div class="msg wait" id="sf-un"><b>${row.decision === 'pending' ? L('لسه مش مثبت، راجعه قبل الاعتماد', 'Not proven yet: check it before approving') : L('لسه مش مثبت', 'Not proven yet')} (${un.length})</b><ul style="margin:4px 0 0">${un.map(t => `<li>${t}</li>`).join('')}</ul></div>`;
    if (files) files.before(x); else h.append(x); await syCompare(box, ctx, j, D);
  }; }
// pressing "Design in STAAD" again on such a building first says that the answer is already there
{ const base = soDone; soDone = function (ctx, j, row, st) { const D = row?.kind === 'check' && SF_FROM.get(row.id); return base(ctx, j, row, st) || (!!D && stDesigns(st) && row.status === 'done' && [row.rf_job, D.rf_job].some(x => String(x) === String(j.id)) && row.decision !== 'rejected' && stVerdict(row.result) !== 'failed' && stKey(D.options?.depth || null) === stKey(syDepthOpt(ctx).depth) && stKey(D.geometry || null) === stKey(syGeo(ctx).geometry || null)); }; }
