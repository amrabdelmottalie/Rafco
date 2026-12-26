/* RAFCO ERP — the tick "use AI" on the notes of a design.
   Without the tick nothing changes: design_note_round.js reads the words by its fixed rules.
   With it, the words and screenshots go to the server function note-ai with a list of everything that can be asked for now. What comes back is checked here against that same list,
   shown, and recorded only after a yes, as the same notes that the stations already take. What does not fit the list goes to the engineer, and is said.
   Loaded after design_note_round.js, and after design_sheet_notes.js when that is there (then the drawing sheets are in the list too). No table and no SQL. */
'use strict';
const AI_MEMBER = ['keep', 'max_depth', 'min_depth', 'min_thickness', 'max_thickness', 'min_width', 'max_width'], AI_KEY = 'note_ai_on', AI_PIC = 1568;
/** a screenshot made small enough to send: the longer side 1568 px, as JPEG */
async function aiPic(f) {
  const b = await createImageBitmap(f), k = Math.min(1, AI_PIC / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close(); return { type: 'image/jpeg', data: c.toDataURL('image/jpeg', .85).split(',')[1] };
}
/** what can be asked for now: the catalog for the AI, and what is needed to check its answer */
async function aiCatalog(root, ctx, j, takes) {
  const C = {}, K = { M: null, types: AI_MEMBER.filter(t => takes.includes(t)), fields: {}, sheets: [], acc: null, grids: null, rev: '00' };
  if (K.types.length) try { K.M = await nrModel(j); } catch (e) { if (stNet(e)) throw e; }
  if (K.M) { C.member_types = K.types.map(t => ({ type: t, means: ST3_CH[t][0] }));
    C.members = nrReadCtx(K.M).members.filter(m => m.part !== 'b').map(m => ({ id: m.id, part: { c: 'column', r: 'rafter', w: 'end wall or other built up member', b: 'bracing or other' }[m.part], side: { l: 'left', r: 'right' }[m.side], grid_line: m.gl ?? undefined, section_mm: m.sec ? [m.sec.d0, m.sec.d1, m.sec.bf1, m.sec.tf1, m.sec.tw, m.sec.bf2, m.sec.tf2] : undefined }));
    K.ids = new Set(C.members.map(m => m.id));
    C.section_mm_order = 'depth start, depth end, outer flange width, outer flange thickness, web thickness, inner flange width, inner flange thickness'; }
  for (const [f, name] of Object.entries(NR_FIELD)) if (rfDef(f)) K.fields[f] = { field: f, means: name, now_m: Number(stFields(ctx, j)?.[f]) || undefined, min_m: NR_RANGE[0], max_m: NR_RANGE[1] };
  C.fields = Object.values(K.fields);
  if (typeof dsAccepts === 'function') { K.acc = await dsAccepts(await pdTool());
    if (K.acc) { const jobs = (await fetchAll(() => S.sb.from('st_jobs').select('id').eq('model_id', ctx.est().id).order('id'))).map(r => r.id);
      const { data, error } = await S.sb.from('draw_jobs').select('id,result,revision:design->revision').in('st_job', jobs).eq('options->>kind', 'design').is('approves', null).eq('status', 'done').order('id', { ascending: false }).limit(6); if (error) throw error;
      const d = (data || []).find(r => Array.isArray(r.result?.sheet_list));
      if (d) { K.sheets = d.result.sheet_list; K.rev = String(ctx.job?.rev ?? d.revision?.no ?? '0').padStart(2, '0'); const drawn = await dsDesign(d.id); K.grids = K.acc.has('sections') && !drawn.set ? drawn.grids : null;
        C.sheets = K.sheets.map(s => ({ id: s.id, title: dsTitle(s), scale: s.scale, left_out: s.hidden || undefined }));
        C.sheet_requests = [...K.acc].filter(k => ['hidden', 'scale', 'hide_dimensions'].includes(k)); C.scales = DS_SCALES; C.dimension_groups = DS_DIM;
        if (K.grids) C.extra_section = { across_like_a_frame_at_grid: K.grids.long.map(g => ({ grid: g.name, at_mm: g.at })), lengthwise_at_grid: K.grids.cross.map(g => ({ grid: g.name, at_mm: g.at })) }; } } }
  return { C, K };
}
/** one action of the AI as a row of design_notes, or null when it asks for something that was not offered */
function aiRow(a, K, line, model, rf) {
  const row = (change, members, place) => ({ model_id: model, kind: 'change', body: line, change, rf_job: rf, members, spots: members.map(id => K.M.map.get(id)).filter(Boolean).map(g => [g.gl, g.group, g.x0, g.x1]), place });
  try {
    if (a.kind === 'member') { const ids = [...new Set(a.members || [])]; if (!K.M || !K.types.includes(a.type) || !ids.length || !ids.every(i => K.ids.has(i))) return null;
      return row(st3Change(a.type, k => ({ mm: a.mm || '', flange: a.flange || '', web: a.web || '' })[k]), ids, nrPlaceOf(K.M, ids)); }
    if (a.kind === 'field') { const v = +Number(a.value).toFixed(3); return K.fields[a.field] && v >= NR_RANGE[0] && v <= NR_RANGE[1] ? row({ type: 'frame_field', field: a.field, value: v }, [], NR_FIELD[a.field]) : null; }
    if (a.kind === 'sheet') { const s = K.sheets.find(q => q.id === a.sheet), dims = [...new Set(a.hide_dimensions || [])], scale = a.scale || 0; if (!s || !(a.hidden || scale || dims.length)) return null;
      if ((a.hidden && (!K.acc.has('hidden') || DS_FIXED.test(s.id))) || (scale && (!K.acc.has('scale') || !DS_SCALES.includes(scale) || !/^1:\d+$/.test(s.scale || ''))) || (dims.length && (!K.acc.has('hide_dimensions') || !dims.every(d => Object.hasOwn(DS_DIM, d))))) return null;
      const title = dsTitle(s).slice(0, 200); return row({ type: 'sheet', sheet: s.id, title, rev: K.rev, ...(a.hidden ? { hidden: true } : {}), ...(scale ? { scale } : {}), ...(dims.length ? { hide_dimensions: dims } : {}) }, [], `${L('لوحة', 'Sheet')}: ${title}`.slice(0, 300)); }
    if (a.kind === 'section') { const dir = a.direction === 'across' ? 'long' : 'cross', l = K.grids?.[dir] || [], g = l.find(q => q.name === String(a.grid)); if (!g || !(a.metres_after >= -1000 && a.metres_after <= 1000)) return null;
      const at = Math.round(g.at + a.metres_after * 1000), A = l.map(q => q.at); if (at < Math.min(...A) || at > Math.max(...A)) return null; const on = l.find(q => Math.abs(q.at - at) < 1);
      const section = on ? { [dir === 'long' ? 'grid' : 'cross_grid']: on.name } : { [dir === 'long' ? 'along' : 'across']: Math.round(at - l[0].at) }, title = `${L('قطاع إضافي', 'Extra section')} ${dsCutName(section)}`.slice(0, 200);
      return row({ type: 'sheet', sheet: null, title, rev: K.rev, section }, [], `${L('لوحة', 'Sheet')}: ${title}`.slice(0, 300)); }
  } catch (e) { return null; }
  return null;
}
const aiWhat = r => { const c = r.change; if (c.type !== 'sheet') return `${NR_NAME[c.type === 'frame_field' ? 'frame' : 'staad']}: ${st3ChTxt(c)}${r.members.length ? ` · ${esc(r.place)}` : ''}`;
  return `${L('الكاد', 'Drawings')}: ${esc(c.title)}${c.hidden ? ` · ${L('اخفي اللوحة', 'leave the sheet out')}` : ''}${c.scale ? ` · <bdi dir="ltr">1:${c.scale}</bdi>` : ''}${c.hide_dimensions ? ` · ${L('اخفي أبعاد', 'leave out dimensions')}: ${c.hide_dimensions.map(d => esc(DS_DIM[d])).join(L('، ', ', '))}` : ''}`; };
/** the answer put line by line. A line that has no change that can be carried out, or has a part left over, goes to the engineer too */
function aiSort(actions, lines, K, model, rf) {
  const hand = (line, place = null) => ({ model_id: model, kind: 'note', body: line, change: null, rf_job: rf, members: [], spots: [], place });
  return lines.map((text, i) => {
    const mine = actions.filter(a => a && (a.note === i || (lines.length === 1))), rows = [], asks = [], why = []; let left = false;
    for (const a of mine) { const say = String(a.say || '').slice(0, 400);
      if (a.kind === 'question') asks.push(say); else if (a.kind === 'engineer') { left = true; why.push(say); }
      else { const r = aiRow(a, K, (text || say).slice(0, 2000), model, rf); if (r) rows.push({ row: r, say }); else { left = true; why.push(`${L('ده مش من اللي المحطات بتنفذه دلوقتي', 'the stations do not carry this out now')}: ${say}`); } } }
    const body = (text || why[0] || mine[0]?.say || L('ملاحظة بالصورة', 'Note in the picture')).slice(0, 2000);
    return { text: body, rows, asks, why, hand: !rows.length || left ? hand(body) : null, spare: hand(body) };
  });
}
async function aiAsk(root, ctx, j, x) {
  const model = ctx.est().id, rf = String(j.id), rd = $('#nr-read', x), text = $('#nr-text', x).value.trim(), lines = text.split(/\n+/).map(t => t.trim()).filter(Boolean);
  if (!text && !x._pics.length) throw new Error(L('اكتب الملاحظة أو ضيف صورة الأول', 'Write the note or add a picture first'));
  rd.innerHTML = `<div class="msg wait" style="margin-top:8px">${L('الذكاء الاصطناعي بيقرا ملاحظاتك...', 'The AI is reading your notes...')}</div>`;
  let R;
  try {
    const { C, K } = await aiCatalog(root, ctx, j, NR_TYPES), pictures = await Promise.all(x._pics.slice(0, 6).map(aiPic));
    const { data, error } = await S.sb.functions.invoke('note-ai', { body: { text, catalog: C, pictures } });
    if (error) { let m = null; try { m = (await error.context.json())?.error; } catch (e) { /* not JSON */ } throw new Error(m || error.message); }
    if (data?.error || !Array.isArray(data?.actions)) throw new Error(data?.error || L('رد مش مفهوم', 'an answer that cannot be read'));
    R = aiSort(data.actions, lines.length ? lines : [''], K, model, rf);
  } catch (e) { rd.innerHTML = `<div class="msg err" id="nr-aierr" style="margin-top:8px">${L('الذكاء الاصطناعي ما ردش، وما اتسجلش حاجة. كلامك زي ما هو: جرّب تاني، أو شيل العلامة.', 'The AI did not answer and nothing was recorded. Your words are still there: try again, or take the tick off.')} <span class="muted" dir="auto">${esc(errText(e))}</span></div>`; return; }
  const asks = R.some(r => r.asks.length); let n = 0;
  rd.innerHTML = `<div class="msg wait" style="margin-top:8px"><b>${L('فهمت كده', 'Understood as')}</b><ul style="margin:6px 0">${R.map(r => `<li><span dir="auto">${esc(r.text)}</span>
      ${r.rows.map(q => `<label class="chk" style="padding:2px 0"><input type="checkbox" data-ai="${n++}" checked> <span><span dir="auto">${esc(q.say)}</span><span class="muted" style="display:block">← ${aiWhat(q.row)}</span></span></label>`).join('')}
      ${r.why.map(w => `<div class="muted" data-aiwhy dir="auto">← ${L('المهندس', 'Engineer')}: ${esc(w)}</div>`).join('')}${r.hand && !r.why.length && !r.asks.length ? `<div class="muted">← ${L('المهندس', 'Engineer')}</div>` : ''}
      ${r.asks.map(q => `<div class="msg err" data-aiask style="margin-top:4px" dir="auto">❓ ${esc(q)}</div>`).join('')}</li>`).join('')}</ul>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${asks ? '' : `<button class="btn sm" id="nr-yes">${L('أيوه، سجّلها', 'Yes, record')}</button>`}<button class="btn ghost sm" id="nr-hand">${L('لأ، سيبها كلها للمهندس', 'No, leave them all for the engineer')}</button></div>
    <div class="muted" style="margin-top:4px">${asks ? L('جاوب على السؤال بإنك تعدّل الكلام فوق وتدوس سجّل تاني.', 'Answer the question by changing the words above and pressing Record again.') : L('أو صحّح الكلام فوق ودوس سجّل تاني. التنفيذ بيبدأ بزرار "ابعت الملاحظات".', 'Or correct the words above and press Record again. Nothing is carried out before "Send the notes".')}</div></div>`;
  // the words and pictures that were read are the ones that get recorded
  const stale = () => $('#nr-text', x).value.trim() !== text, save = async rows => { if (stale()) throw new Error(L('الكلام اتغير بعد ما اتقرا. دوس سجّل تاني.', 'The words changed after they were read. Press Record again.')); await nrSave(x, rows, model, rf); if (rows.some(r => r.change?.type === 'sheet')) toast(L('طلبات اللوحات اتسجلت، وهتلاقيها في ملاحظات اللوحات تحت الرسومات', 'The sheet requests are recorded: they are in the sheet notes under the drawings')); await stPanel(x.parentElement, root, ctx, j); };
  const yes = $('#nr-yes', x); if (yes) yes.onclick = async () => { try { let k = 0; const rows = R.flatMap(r => { const picked = r.rows.filter(() => $(`[data-ai="${k++}"]`, rd).checked).map(q => q.row); return [...picked, ...(r.hand || !picked.length ? [r.hand || r.spare] : [])]; }); await save(rows); } catch (e) { fail(e); } };
  $('#nr-hand', x).onclick = async () => { try { await save(R.map(r => r.spare)); } catch (e) { fail(e); } };
}
{ const base = nrDraw; nrDraw = async function (box, root, ctx, j, row, st, ap) {
  await base(box, root, ctx, j, row, st, ap); const x = root._nr; if (!x || !x.isConnected) return;
  let t = $('#nr-ai', x);
  if (!t) { const l = document.createElement('label'); l.className = 'chk'; l.style.marginTop = '8px'; l.innerHTML = `<input type="checkbox" id="nr-ai"> <span>🤖 ${L('استخدم الذكاء الاصطناعي', 'Use AI')} <span class="muted">— ${L('يفهم كلامك والاسكرين شوت ويحولهم لطلبات تأكدها. كلامك والصور وبيانات المبنى بتتبعت لخدمة Claude.', 'reads your words and screenshots and turns them into requests that you confirm. Your words, pictures and the building data are sent to the Claude service.')}</span></span>`; $('#nr-add', x).parentElement.before(l); t = $('#nr-ai', x); t.checked = localStorage.getItem(AI_KEY) === '1';
    t.onchange = () => { localStorage.setItem(AI_KEY, t.checked ? '1' : '0'); $('#nr-read', x).innerHTML = ''; }; }
  const add = $('#nr-add', x), plain = add.onclick.plain || add.onclick, both = async () => { if (!t.checked) return plain(); try { await aiAsk(root, ctx, j, x); } catch (e) { fail(e); } }; both.plain = plain; add.onclick = both;
}; }
