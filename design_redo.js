/* RAFCO ERP — the notes and open points of an approved building in one place, and "review the notes and redo".
   The list is made from what is there already: STAAD's result, RAFCO-Frame's run on the final sections, and the drawing program's check list. Beside each note stands who can clear it:
     run    a new calculation can change it (RAFCO-Frame has a newer version than the design was made with)
     input  the building data must change first, or the same answer comes back
     hand   no program can: an engineer designs it
   The button withdraws the approval with the chosen notes as its reason (st_withdraw, approvers only) and starts the design again when nothing has to be changed first.
   The next result shows the notes that it was made for, until a building is approved again.
   Loaded after design_withdraw.js. */
'use strict';
const RD_TAG = 'إعادة على ملاحظات:', RD_HOW = {
  run: L('الإعادة ممكن تحلها', 'A new run may clear it'), input: L('محتاجة تغيير في بيانات المبنى الأول', 'Needs a change in the building data first'), hand: L('محتاجة مهندس يصممها بإيده', 'An engineer must design it') };
const rdNewer = j => !!RF_FV && !!j.result?.version && !rfSameVer(j.result.version, RF_FV);
/** every open point: { src, text, how } */
async function rdNotes(ctx, j, row) {
  const r = row.result || {}, out = [], add = (src, how, text) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); if (t && !out.some(x => x.text === t)) out.push({ src, how, text: t.length > 220 ? t.slice(0, 219) + '…' : t }); }, list = k => (Array.isArray(r[k]) ? r[k] : []).filter(x => x && typeof x === 'object');
  const S1 = 'STAAD', S2 = 'RAFCO-Frame', S3 = L('الرسومات', 'Drawings'), again = rdNewer(j) ? 'run' : null;
  for (const c of (r.blocked_by || [])) add(S1, 'input', ST_CODE[c] || c);
  for (const x of list('not_included')) add(S1, 'input', `${L('مش داخل في الفحص', 'Not included in the check')}: ${x.id === 'seismic' ? L('الزلازل', 'seismic loads') : x.text || x.id}`);
  for (const k of ['not_checked', 'not_modelled']) for (const x of list(k)) add(S1, 'hand', `${spName(x.part)}: ${x.text || L('STAAD ما فحصهاش', 'not checked by STAAD')}`);
  for (const x of stMust(r)) add(S1, 'input', x.title || x.id);
  const c = await cpGather(ctx, j, row);
  if (c) {
    for (const [n, u] of c.o.joints) add(S2, again || 'hand', `${n}: ${u.toFixed(2)}`); for (const t of c.o.other) add(S2, again || 'hand', t);
    for (const s of c.struts) add(S2, 'input', `${L('شكال قوته في STAAD أعلى من اللي اتفحص عليه، العضو', 'Strut with a larger force in STAAD than it was checked for, member')} ${s.member}${s.why === 'missing' ? '' : ` (${s.staad.toFixed(1)} / ${s.frame.toFixed(1)} kN)`}`);
    for (const t of c.bare) add(S2, again || 'hand', `${t}: ${L('مش متصممة', 'not designed')}`);
    for (const [k, u] of c.o.frames) add(S2, 'input', `${L('فريم', 'Frame')} ${k}: ${u.toFixed(2)} ${L('(مقارنة بس)', '(comparison only)')}`); for (const [k, t, u] of c.o.sway) add(S2, 'input', `${k} · ${t}: ${u.toFixed(2)} ${L('(مقارنة بس)', '(comparison only)')}`); for (const t of c.o.notes) add(S2, again || 'input', t);
    for (const t of c.unread) add(S2, 'run', `${L('ملف ما اتقراش', 'A file could not be read')}: ${t}`);
  }
  for (const t of smTell(ctx, j, row)) add('STAAD', 'input', t);
  try { const { data, error } = await S.sb.from('draw_jobs').select('id,status,result').eq('st_job', row.id).eq('options->>kind', 'design').is('approves', null).order('id', { ascending: false }).limit(1); if (error) throw error; const d = (data || [])[0]; if (d?.status === 'done') for (const t of ddPoints(d)) add(S3, 'input', typeof t === 'string' ? t : t?.text || t?.message || JSON.stringify(t)); }
  catch (e) { if (!/permission|not find|schema cache/i.test(e.message || '')) add(S3, 'run', `${L('نقط الرسومات ما اتقرتش', 'The open points of the drawings could not be read')}: ${e.message}`); }
  return out;
}
/** the withdrawn approval whose notes the present result answers: the newest one, when nothing was approved after it */
async function rdAsked(ctx, row) {
  const { data, error } = await S.sb.from('st_jobs').select('id,decision,decision_note').eq('model_id', ctx.est().id).lt('id', row.id).in('decision', ['approved', 'rejected']).order('id', { ascending: false }).limit(20); if (error) throw error;
  for (const x of data || []) { if (x.decision === 'approved') return []; const n = String(x.decision_note || ''), i = n.indexOf(RD_TAG); if (i >= 0) return n.slice(i + RD_TAG.length).split(' — (كان معتمد من ')[0].split('•').map(t => t.trim()).filter(Boolean); }
  return [];
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
  await base(box, root, ctx, j); if (!ctx.design || !box.isConnected || !j?.result) return;
  try {
    const [row, ap] = await Promise.all([stLast(ctx), stApproval()]), h = $('.panel', box); if (row?.status !== 'done' || !h) return;
    const asked = await rdAsked(ctx, row); if (!box.isConnected) return;
    if (asked.length && !$('#rd-asked', box)) { const x = document.createElement('div'), at = $('#st-err', box); x.id = 'rd-asked'; x.className = 'msg wait'; x.style.marginTop = '8px'; x.innerHTML = `<b>${L('المبنى اتعاد عشان الملاحظات دي. راجع إنها اتحلت', 'The building was redone for these notes. Check that they are cleared')}</b><ul style="margin:4px 0 0">${asked.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`; if (at) at.before(x); else h.append(x); }
    if (row.decision !== 'approved' || (row.accepted || []).length || $('#rd-box', box)) return;
    const N = await rdNotes(ctx, j, row); if (!box.isConnected || $('#rd-box', box)) return; const x = document.createElement('div'); x.id = 'rd-box'; x.className = 'panel wide'; x.style.marginTop = '12px'; const can = ap.me;
    x.innerHTML = `<h4>${L('الملاحظات والنقط المفتوحة', 'Notes and open points')} (${N.length})</h4>${N.length ? '' : `<div class="muted">${L('مفيش ملاحظات مفتوحة في الملفات.', 'The files hold no open points.')}</div>`}
      ${N.map((n, i) => `<label class="chk" style="display:flex;gap:8px;align-items:flex-start;margin-top:6px">${can ? `<input type="checkbox" data-rd="${i}">` : ''}<span><b>${esc(n.src)}</b> · <span dir="auto">${esc(n.text)}</span><br><span class="muted">${RD_HOW[n.how]}</span></span></label>`).join('')}
      ${can ? `<div class="ef" style="margin-top:10px"><label for="rd-note">${L('ملاحظة من عندك', 'A note of your own')}</label><input id="rd-note" maxlength="300"></div>
        <button class="btn" id="rd-go" style="margin-top:8px">↻ ${L('راجع الملاحظات وأعد', 'Review the notes and redo')}</button><div class="muted" style="margin-top:4px">${L('الاعتماد الحالي بيتسحب، والرسومات والنوتة بتوعه بيقفوا لحد اعتماد جديد. مفيش ملف بيتمسح.', 'The present approval is withdrawn, and its drawings and note stop until a new approval. No file is deleted.')}</div>` : ''}`;
    h.after(x); const go = $('#rd-go', x); if (!go) return;
    go.onclick = async () => {
      const pick = $$('[data-rd]', x).filter(i => i.checked).map(i => N[Number(i.dataset.rd)]), own = $('#rd-note', x).value.replace(/•/g, '-').trim(); if (!pick.length && !own) return fail(new Error(L('علّم على ملاحظة أو اكتب ملاحظة الأول', 'Tick a note or write one first')));
      const text = `${RD_TAG} ${[...pick.map(n => n.text.replace(/•/g, '-')), ...(own ? [own] : [])].map(t => '• ' + t).join(' ')}`; if (text.length > 1500) return fail(new Error(L('الملاحظات كتير على مرة واحدة. اختار الأهم.', 'Too many notes for one go. Pick the most important.')));
      go.disabled = true; const { error } = await S.sb.rpc('st_withdraw', { p_job: row.id, p_note: text }); if (error) { go.disabled = false; return fail(error); }
      const first = [...pick.filter(n => n.how !== 'run').map(n => [n.text, RD_HOW[n.how]]), ...(own ? [[own, '']] : [])]; x.remove(); stPanel(box, root, ctx, j).catch(fail);      // not awaited: a panel that waits for a run ends only with it
      const rf = box.closest('.rf') || $('.rf'); if (!rf?._so) return;                                                   // stPanel's own root can be a part of the page without the form
      if (!first.length && ctx.ed) return soStart(rf, ctx);
      soSay(rf, `<div class="msg wait" id="rd-first"><b>${L('الاعتماد اتسحب. قبل ما تعيد:', 'The approval was withdrawn. Before you design again:')}</b><ul style="margin:4px 0 0">${first.map(([t, w]) => `<li><span dir="auto">${esc(t)}</span>${w ? ` <span class="muted">${w}</span>` : ''}</li>`).join('')}</ul>${L('غيّر المطلوب في بيانات المبنى، وبعدها دوس', 'Change what is needed in the building data, then press')} "${SO_GO}". ${L('لو ما اتغيرش حاجة، نفس النتيجة هترجع.', 'If nothing changes, the same result comes back.')}</div>`); rf._so.box.scrollIntoView({ behavior: 'smooth' });
    };
  } catch (e) { console.warn('redo', e); }
}; }
