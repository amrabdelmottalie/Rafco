/* RAFCO ERP — notes on the sheets of the design drawings: leave a sheet out, set its scale, leave out groups of dimensions, or write on it.
   The requests go to the drawing program inside the design file (block "review", drawing program 883eb0b3ffa8 or newer) with the next draft, and its answer stands beside each one.
   The block counts in the hash that the approval signs. So while a request is not in the draft on the screen, the approve button waits: one approval then covers the drawings and the requests.
   A note is a row of design_notes with change = {type: 'sheet', sheet, title, hidden, scale, hide_dimensions, move, section, print, rev}. It holds for every next draft until it is cancelled.
     section = one of {grid} {cross_grid} {along} {across} (mm from the first grid): an extra section, sheet = null; its own sheet is cut:S<id of the note> from the next draft on.
     move = [{item, dx, dy, text}], mm on the paper, always from the place where the program puts the item; made on the sheet itself in design_sheet_move.js.
   The program cannot carry out words. They go to an engineer, and are printed on the sheet REVISION NOTES only when the writer ticks that, because an approved set goes to the client.
   Loaded after design_note_round.js (pictures) and design_drawings.js. No other file is changed: ddSource, ddPanel and st3Notes are wrapped here. */
'use strict';
/** A drawing program that does not know the block refuses the whole file, and its versions are hashes without an order. So only a version that is known to take it gets one:
    the tested one, or any version that has already drawn a file here and returned its list of sheets (sheet_list came with the block). A version nobody knows draws its first draft without requests, and that draft opens the box. */
const DS_TOOLS = new Set(['883eb0b3ffa8', '2bdc704fb0a9']);
async function dsTakes(v) {
  const t = pdText(v); if (!t || DS_TOOLS.has(t)) return !!t;
  const { data, error } = await S.sb.from('draw_jobs').select('id').eq('options->>kind', 'design').eq('status', 'done').eq('result->>tool_version', t).not('result->>sheet_list', 'is', null).limit(1); if (error) throw error;
  if (data?.length) DS_TOOLS.add(t); return !!data?.length;
}
/** the kinds of request that a version carries out, as it said itself with a drawing made here (review_accepts); a version that says nothing takes the first three. null = it takes no block at all */
const DS_BASE = ['hidden', 'scale', 'hide_dimensions'], DS_ACC = new Map([['883eb0b3ffa8', new Set(DS_BASE)], ['2bdc704fb0a9', new Set([...DS_BASE, 'sections', 'move'])]]);      // 2bdc704fb0a9: AUTOCAD's version with extra sections and moving, as its project reported it
async function dsAccepts(v) {
  const t = pdText(v); if (!t || !(await dsTakes(t))) return null; if (DS_ACC.has(t)) return DS_ACC.get(t);
  const { data, error } = await S.sb.from('draw_jobs').select('a:result->review_accepts').eq('options->>kind', 'design').eq('status', 'done').eq('result->>tool_version', t).not('result->>sheet_list', 'is', null).order('id', { ascending: false }).limit(1); if (error) throw error;
  const acc = new Set(Array.isArray(data?.[0]?.a) ? data[0].a : DS_BASE); if (data?.length) DS_ACC.set(t, acc); return acc;
}
const DS_FIXED = /^(?:[^:]+:)?(general-notes|open-points|revision-notes|key-plan)(\/\d+)?$/, DS_SCALES = [10, 20, 25, 40, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 600, 750, 1000, 1500, 2000];
const DS_DIM = { grids: L('بين المحاور', 'between grid lines'), levels: L('المناسيب والارتفاعات', 'levels and heights'), openings: L('الأبواب والشبابيك', 'doors and windows'), sections: L('جداول القطاعات جنب الفريم', 'section tables beside a frame'), details: L('باقي الأبعاد', 'all other dimensions') };

const dsAll = model => fetchAll(() => S.sb.from('design_notes').select('*').eq('model_id', model).order('id'));
const dsIs = n => n.change?.type === 'sheet';
// the lists of notes for STAAD and RAFCO-Frame do not show the ones on sheets
{ const base = st3Notes; st3Notes = async function (model) { const a = await base(model), mine = new Set(a.filter(dsIs).map(n => n.id)); return a.filter(n => !mine.has(n.id) && !mine.has(n.parent_id)); }; }

// ---------- what goes into the design file ----------
const dsHas = c => !!(c.hidden || c.scale || c.hide_dimensions?.length || c.move?.length || c.section);
/** the requests that are in force: the open notes, the newer one first where two set a scale for one sheet or move one item. A move of 0/0 puts the item back, so it is not sent.
    acc = the kinds that the program takes; the others stay out of the file */
function dsRequests(notes, acc) {
  const m = new Map(), all = Object.keys(DS_DIM); for (const n of [...notes].sort((a, b) => a.id - b.id)) { const c = n.change; if (!dsIs(n) || n.status !== 'open' || !c.sheet || !dsHas(c)) continue; const s = m.get(c.sheet) || m.set(c.sheet, { id: c.sheet, mv: new Map() }).get(c.sheet);
    if (c.hidden && acc.has('hidden')) s.hidden = true; if (c.scale && acc.has('scale')) s.scale = c.scale; if (c.hide_dimensions?.length && acc.has('hide_dimensions')) s.hide_dimensions = all.filter(k => c.hide_dimensions.includes(k) || s.hide_dimensions?.includes(k));
    if (acc.has('move')) for (const v of c.move || []) s.mv.set(v.item, v); }
  return [...m.values()].map(({ mv, ...s }) => { const move = [...mv.values()].filter(v => v.dx || v.dy); return { ...s, ...(move.length ? { move } : {}) }; }).filter(s => Object.keys(s).length > 1);
}
const dsCutId = n => 'S' + n.id, dsCuts = (notes, acc) => (acc.has('sections') ? notes.filter(n => dsIs(n) && n.status === 'open' && n.change.section).map(n => ({ id: dsCutId(n), ...n.change.section })) : []);
const dsPrinted = notes => notes.filter(n => dsIs(n) && n.change.print && (n.body || '').trim());
/** issued = [{ no, date, notes }] of the approved sets of this building, with the words that each one printed; now = the revision of the file */
function dsReview(notes, issued, now, acc = new Set(DS_BASE)) {
  const sheets = dsRequests(notes, acc), sections = dsCuts(notes, acc), old = [...new Map(issued.filter(r => r?.no != null && String(r.no) !== String(now.no)).map(r => [String(r.no), r])).values()].sort((a, b) => Number(a.no) - Number(b.no)), gone = new Set(old.flatMap(r => (r.notes || []).map(n => stKey([n.sheet ?? null, n.text]))));
  const lines = l => (l.length ? { notes: l.map((n, i) => ({ no: i + 1, sheet: n.change.sheet || null, text: n.body.trim() })) } : {}), cur = dsPrinted(notes).filter(n => n.status === 'open' && !gone.has(stKey([n.change.sheet || null, n.body.trim()])));
  if (!sheets.length && !sections.length && !cur.length && !old.length) return null;
  return { revisions: [...old.map(r => ({ no: String(r.no), date: r.date, description: 'ISSUED FOR APPROVAL', ...(r.notes?.length ? { notes: r.notes } : {}) })), { no: String(now.no), date: now.date, ...lines(cur) }], ...(sections.length ? { sections } : {}), ...(sheets.length ? { sheets } : {}) };
}
/** in a file of several buildings each building has its own block; an id that names no building goes with the first, and words for all sheets with every one.
    An extra section names a grid and not a building, so the screen does not offer it there, and none is sent */
function dsPut(d, review) {
  if (!review) return d; if (!Array.isArray(d.buildings)) { d.review = review; return d; }
  const ids = d.buildings.map(b => String(b.id)), of = id => { const p = String(id ?? '').split(':')[0]; return Math.max(0, String(id ?? '').includes(':') ? ids.indexOf(p) : 0); };
  d.buildings.forEach((b, i) => { const sheets = (review.sheets || []).filter(s => of(s.id) === i); b.design.review = { revisions: review.revisions.map(({ notes, ...r }) => { const l = (notes || []).filter(n => n.sheet == null || of(n.sheet) === i); return { ...r, ...(l.length ? { notes: l } : {}) }; }), ...(sheets.length ? { sheets } : {}) }; });
  return d;
}
/** the requests and the printed words, in one form for the file that was drawn and for the notes on the screen */
const dsForm = (sheets, words, sections = []) => stKey({ s: [...sheets].map(s => stKey({ ...s, ...(s.hide_dimensions ? { hide_dimensions: [...s.hide_dimensions].sort() } : {}), ...(s.move ? { move: s.move.map(v => stKey([v.item, v.dx, v.dy])).sort() } : {}) })).sort(), w: words.map(n => stKey([n.sheet ?? null, n.text])).sort(), c: sections.map(x => stKey(x)).sort() });
function dsDrawn(design) {
  const set = Array.isArray(design?.buildings), R = (set ? design.buildings.map(b => b.design?.review) : [design?.review]).filter(Boolean), sheets = R.flatMap(r => r.sheets || []), words = R.flatMap(r => (r.revisions || []).at(-1)?.notes || []), sections = R.flatMap(r => r.sections || []);
  const G = design?.geometry || {}, grids = (l, k) => (Array.isArray(l) ? l.filter(g => g?.name != null && Number.isFinite(g[k])).map(g => ({ name: String(g.name), at: g[k] })) : []);
  return { set, sheets: new Map(sheets.map(s => [s.id, s])), words, sections: new Map(sections.map(x => [x.id, x])), form: dsForm(sheets, words, sections), grids: set ? { long: [], cross: [] } : { long: grids(G.long_grids, 'y'), cross: grids(G.cross_grids, 'x') } };
}
const dsWanted = (notes, issued, now, acc, set) => { const r = dsReview(notes, issued, now, acc); return dsForm(r?.sheets || [], r?.revisions.at(-1).notes || [], set ? [] : r?.sections); };
async function dsIssued(model) {
  const jobs = (await fetchAll(() => S.sb.from('st_jobs').select('id').eq('model_id', model).order('id'))).map(r => r.id); if (!jobs.length) return { jobs, issued: [] };
  const { data, error } = await S.sb.from('draw_jobs').select('id,revision:design->revision,review:design->review,draft:result->draft').in('st_job', jobs).eq('options->>kind', 'design').not('approves', 'is', null).eq('status', 'done').order('id'); if (error) throw error;
  return { jobs, issued: (data || []).filter(d => d.draft === false).map(d => ({ no: d.revision?.no, date: d.revision?.date, notes: d.review?.revisions?.at(-1)?.notes })) };
}
{ const base = ddSource; ddSource = function (ctx, j, row) { const r = base(ctx, j, row); if (!r.design) return r;
    return { ...r, design: async () => { const d = await r.design(), acc = await dsAccepts(await pdTool()); if (!acc) return d; const model = ctx.est().id, [notes, { issued }] = await Promise.all([dsAll(model), dsIssued(model)]); return dsPut(d, dsReview(notes, issued, d.revision, acc)); } }; }; }

/** the title with the name of its frame, because "GL (2) AND GL (6)" alone does not say which drawing it is */
const dsTitle = s => { const f = /(?:^|:)frame:([^:/]+)/.exec(s.id || ''); return f ? `${L('فريم', 'Frame')} ${f[1]}: ${s.title}` : String(s.title ?? s.id); };
/** the reasons of the drawing program in Arabic; one that is not known stays as it was written */
const DS_WHY = [[/^does not fit on the sheet at (1:\d+), drawn at (1:\d+)$/, m => `الرسمة مش هتكفي اللوحة بمقياس ${m[1]}، فاترسمت ${m[2]}`], [/^this sheet has no dimensions of this group$/, () => 'اللوحة دي مفيهاش أبعاد من النوع ده'], [/^this sheet has no scale$/, () => 'اللوحة دي ملهاش مقياس'], [/^this set has no sheet with this id$/, () => 'اللوحة دي مش موجودة في الرسومات دلوقتي']];
/** the same by the program's fixed code, which newer versions send beside the words */
const DS_CODE = { no_sheet: 'اللوحة دي مش موجودة في الرسومات دلوقتي', sheet_stays: 'اللوحة دي لازم تفضل في الرسومات', sheet_hidden: 'اللوحة مخفية', no_scale: 'اللوحة دي ملهاش مقياس', does_not_fit: 'الرسمة مش هتكفي اللوحة بالمقياس ده', no_dimensions: 'اللوحة دي مفيهاش أبعاد من النوع ده',
  item_unknown: 'الحاجة دي مش من اللي بيتحرك', item_unclear: 'فيه أكتر من حاجة شبهها، فالبرنامج مش عارف أنهي واحدة', item_gone: 'الحاجة دي مبقتش على اللوحة', item_twice: 'اتطلبت مرتين', text_changed: 'الكلام المكتوب اتغير من ساعة ما حركته', outside_sheet: 'كده هتخرج برّه اللوحة', covers_text: 'كده هتغطي على كلام تاني',
  section_twice: 'القطاع ده مطلوب مرتين', place_unclear: 'مكان القطاع مش واضح', no_frames: 'مفيش فريمات يتقطع عليها', no_grid: 'المحور ده مش موجود', no_frame: 'مفيش فريم على المحور ده', outside_building: 'المكان ده برّه المبنى', cuts_nothing: 'القطاع هناك مش بيقطع في حاجة' };
const dsWhy = (t, code, now) => { for (const [re, f] of DS_WHY) { const m = re.exec(t); if (m) return L(f(m), t); } const ar = Object.hasOwn(DS_CODE, code) && DS_CODE[code]; return ar ? L(ar + (code === 'text_changed' && now ? ` (${now})` : ''), t || code) : t; };
/** the place of an extra section in words. g = the grids of the drawn design */
const dsCutName = c => c.grid != null ? `${L('عند محور', 'at grid')} ${c.grid}` : c.cross_grid != null ? `${L('بالطول عند محور', 'lengthwise at grid')} ${c.cross_grid}` : c.along != null ? `${L('على بعد', 'at')} ${c.along / 1000} ${L('م من أول محور', 'm from the first grid')}` : `${L('بالطول على بعد', 'lengthwise at')} ${c.across / 1000} ${L('م من أول محور', 'm from the first grid')}`;

// ---------- what came of each request ----------
/** [{ k: new | busy | done | no | hand | old, t }] */
function dsState(n, notes, draft, drawn, acc) {
  const c = n.change, out = [], id = c.sheet, takes = !!acc, later = notes.filter(x => dsIs(x) && x.status === 'open' && x.id > n.id && x.change.sheet === id), S1 = drawn?.sheets.get(id), all = Array.isArray(draft?.result?.review) ? draft.result.review : [], ans = all.filter(r => r?.id === id);
  // q = { what, here: it is in the file that was drawn, old: a newer request counts, back: nothing was asked of the program, so it gives no answer }
  const one = (q, hit) => {
    if (!acc?.has(q.what)) return { k: 'hand', t: L('برنامج الرسم المتصل لسه ما بينفذش الطلب ده، فالمهندس ينفذه', 'the connected drawing program does not carry this out yet, so an engineer does') };
    if (q.old) return { k: 'old', t: L('فيه طلب أحدث', 'a newer request counts') };
    if (!q.here) return { k: 'new', t: L('مع المسودة الجاية', 'with the next draft') };
    if (pdOpen(draft)) return { k: 'busy', t: L('بيترسم', 'being drawn') };
    if (draft.status !== 'done') return { k: 'no', t: L('الرسم ما كملش', 'the drawing did not finish') };
    if (q.back) return { k: 'done', t: L('اتنفذ', 'done') };
    const r = hit(); if (!r) return { k: 'no', t: L('برنامج الرسم ما ردش على الطلب ده', 'the drawing program gave no answer to this request') };
    return r.state === 'done' ? { k: 'done', t: L('اتنفذ', 'done') } : { k: 'no', t: L('اترفض', 'refused'), why: dsWhy(pdText(r.why), r.code, pdText(r.now)) || L('من غير سبب', 'no reason given') };
  }, say = (name, q, hit) => { const r = one(q, () => ans.find(hit)); out.push({ ...r, t: `${name}: ${r.t}` }); };
  if (c.hidden) say(L('إخفاء اللوحة', 'Leave the sheet out'), { what: 'hidden', here: S1?.hidden === true }, r => r.what === 'hidden');
  if (c.scale) say(`${L('مقياس', 'Scale')} 1:${c.scale}`, { what: 'scale', here: S1?.scale === c.scale, old: later.some(x => x.change.scale && x.change.scale !== c.scale) }, r => r.what === 'scale' && Number(r.scale) === Number(c.scale));
  for (const g of c.hide_dimensions || []) say(`${L('إخفاء أبعاد', 'Leave out dimensions')} ${DS_DIM[g] || g}`, { what: 'hide_dimensions', here: !!S1?.hide_dimensions?.includes(g) }, r => r.what === 'hide_dimensions' && r.group === g);
  if (c.section) { const w = drawn?.sections.get(dsCutId(n)), r = one({ what: 'sections', here: !!w }, () => all.find(r => r?.what === 'section' && String(r.id).replace(/^cut:/, '') === dsCutId(n))); out.push({ ...r, t: `${L('قطاع', 'Section')} ${dsCutName(c.section)}: ${r.t}` }); }
  if (c.move?.length) {                                                   // many items in one note: one line for each outcome, with the names of the refused ones
    const by = new Map(); for (const v of c.move) { const w = S1?.move?.find(q => q.item === v.item), zero = !v.dx && !v.dy, r = one({ what: 'move', old: later.some(x => x.change.move?.some(q => q.item === v.item)), here: zero ? !!draft && !w : w?.dx === v.dx && w?.dy === v.dy, back: zero }, () => ans.find(q => q.what === 'move' && q.item === v.item));
      const g = by.get(r.k + r.t) || by.set(r.k + r.t, { ...r, n: 0, w: [] }).get(r.k + r.t); g.n++; if (r.why) g.w.push(`«${v.text || v.item}» ${r.why}`); }
    for (const g of by.values()) out.push({ k: g.k, t: `${L('تحريك', 'Move')} ${g.n} ${L('على اللوحة', 'on the sheet')}: ${g.t}`, why: g.w.join(L('، ', '; ')) });
  }
  if ((n.body || '').trim()) { const on = c.print && drawn?.words.some(w => w.text === n.body.trim() && (w.sheet ?? null) === (id || null));
    out.push(!c.print ? { k: 'hand', t: L('الكلام عند المهندس', 'The words are with the engineer') } : !takes ? { k: 'hand', t: L('الكلام عند المهندس، والبرنامج المتصل ما بيكتبوش على الرسومات', 'The words are with the engineer; the connected program does not print them') } : !on ? { k: 'new', t: L('الكلام هيتكتب مع المسودة الجاية، والمهندس ينفذه', 'The words are printed with the next draft; an engineer carries them out') }
      : pdOpen(draft) ? { k: 'busy', t: L('الكلام بيتكتب', 'The words are being printed') } : draft.status === 'done' ? { k: 'hand', t: L('الكلام مكتوب في لوحة REVISION NOTES، والمهندس ينفذه', 'The words are on the sheet REVISION NOTES; an engineer carries them out') } : { k: 'no', t: L('الرسم ما كملش', 'The drawing did not finish') }); }
  return out;
}

// ---------- the box ----------
const DS_PILL = { new: 'gray', busy: 'ret', done: 'in', no: 'out', hand: 'gray', old: 'gray' }, DS_DESIGN = new Map();
async function dsDesign(id) { if (!DS_DESIGN.has(id)) { const { data, error } = await S.sb.from('draw_jobs').select('design').eq('id', id).single(); if (error) throw error; DS_DESIGN.set(id, dsDrawn(data.design)); } return DS_DESIGN.get(id); }   // the file of a job never changes
function dsMake(root) {                                                   // made once for each open building, so a repaint does not wipe what is being written
  const x = document.createElement('div'); x.id = 'ds-box'; x.className = 'panel wide'; x.style.marginTop = '12px'; x._pics = [];
  x.innerHTML = `<h4>📝 ${L('ملاحظاتك على اللوحات', 'Your notes on the sheets')}</h4><div id="ds-list"></div><div id="ds-form" style="margin-top:12px">
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end"><div class="ef"><label for="ds-sheet">${L('اللوحة', 'Sheet')}</label><select id="ds-sheet" style="max-width:100%"></select></div>
      <div class="ef"><label for="ds-scale">${L('المقياس', 'Scale')}</label><select id="ds-scale"></select></div><div class="ef" data-dscut hidden><label for="ds-dir">${L('اتجاه القطاع', 'Direction')}</label><select id="ds-dir"><option value="long">${L('بالعرض (زي الفريم)', 'Across the building, like a frame')}</option><option value="cross">${L('بالطول', 'Lengthwise')}</option></select></div>
      <div class="ef" data-dscut hidden><label for="ds-grid">${L('عند محور', 'At grid')}</label><select id="ds-grid"></select></div><div class="ef" data-dscut hidden><label for="ds-off">${L('وبعده بكام متر (0 = عند المحور)', 'Metres after it (0 = at the grid)')}</label><input id="ds-off" type="number" step="0.1" value="0" dir="ltr" style="width:110px"></div>
      <label class="chk"><input type="checkbox" id="ds-hide"> ${L('اخفي اللوحة من الرسومات', 'Leave this sheet out of the set')}</label><button class="btn ghost sm" id="ds-move" hidden>✋ ${L('حرّك كلمة أو بُعد على اللوحة', 'Move a text or a dimension on the sheet')}</button></div>
    <fieldset id="ds-dims" style="border:0;padding:0;margin:8px 0 0"><legend class="muted">${L('اخفي أبعاد', 'Leave out dimensions')}</legend><div style="display:flex;gap:12px;flex-wrap:wrap">${Object.entries(DS_DIM).map(([k, t]) => `<label class="chk"><input type="checkbox" data-dsd="${k}"> ${esc(t)}</label>`).join('')}</div></fieldset>
    <div class="muted" id="ds-told">${L('اللي بيتخفي (لوحة أو أبعاد) بيتكتب عنه في الرسومات إنه متشال: LEFT OUT BY REVIEW، والعميل هيشوف السطر ده.', 'What is left out (a sheet or dimensions) is named on the drawings as LEFT OUT BY REVIEW, and the client sees that line.')}</div>
    <div class="ef" style="margin-top:8px"><label for="ds-text">${L('كلام للمهندس (اختياري)', 'Words for the engineer (optional)')}</label><textarea id="ds-text" rows="2" maxlength="1000" style="width:100%;box-sizing:border-box"></textarea></div>
    <label class="chk"><input type="checkbox" id="ds-print"> ${L('اكتب الكلام ده على الرسومات في لوحة REVISION NOTES. النسخة المعتمدة بتروح للعميل، فهيشوفه.', 'Print these words on the sheet REVISION NOTES. The approved set goes to the client, who will see them.')}</label>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px"><label class="btn ghost sm" style="cursor:pointer">📎 ${L('أضف صورة', 'Add a picture')}<input id="ds-file" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></label><span class="muted" id="ds-pics"></span><button class="btn sm" id="ds-add">${L('سجّل', 'Record')}</button></div></div><div id="ds-send" style="margin-top:12px"></div>`;
  const count = () => { $('#ds-pics', x).textContent = x._pics.length ? `${x._pics.length} ${L('صورة', 'pictures')}: ${x._pics.map(f => f.name).join('، ')}` : L('أو الصق الاسكرين شوت في خانة الكلام', 'or paste a screenshot in the text box'); }, take = l => { x._pics.push(...nrPicsOk(l, x._pics.length)); count(); }; x._count = count; count();
  $('#ds-file', x).onchange = e => { take([...e.target.files]); e.target.value = ''; }; $('#ds-text', x).addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); take(f); } });
  root._ds = x; return x;
}
function dsSheets(x, list, cut, movable) {                                 // the choices follow the sheet: some cannot be left out, and some have no scale. cut = the grids for an extra section, or null
  const sel = $('#ds-sheet', x), key = stKey([list, !!cut]), name = s => `${s.no ?? '—'} · ${dsTitle(s)}${s.hidden ? ` (${L('مخفية', 'left out')})` : ''}`;
  if (x._list !== key) { x._list = key; const v = sel.value; sel.innerHTML = `<option value="">${L('كل اللوحات (كلام بس)', 'All sheets (words only)')}</option>${cut ? `<option value="+cut">➕ ${L('قطاع إضافي في مكان تختاره', 'An extra section at a place you choose')}</option>` : ''}${list.map(s => `<option value="${esc(s.id)}">${esc(name(s))}</option>`).join('')}`; if ([...sel.options].some(o => o.value === v)) sel.value = v; }
  const dir = $('#ds-dir', x), grids = () => { const g = $('#ds-grid', x), v = g.value, l = cut?.[dir.value] || []; g.innerHTML = l.map(q => `<option>${esc(q.name)}</option>`).join(''); if (l.some(q => q.name === v)) g.value = v; }; if (cut && !cut[dir.value].length) dir.value = cut.long.length ? 'long' : 'cross'; [...dir.options].forEach(o => { o.disabled = !cut?.[o.value]?.length; }); dir.onchange = grids; grids();
  const fit = () => { const s = list.find(q => q.id === sel.value), nts = !s || !/^1:\d+$/.test(s.scale || ''), sc = $('#ds-scale', x), v = sc.value, fixed = !s || DS_FIXED.test(s.id), isCut = sel.value === '+cut';
    sc.innerHTML = `<option value="">${s ? `${L('زي ما هو', 'As it is')} (${esc(s.scale || '')})` : '—'}</option>${nts ? '' : DS_SCALES.filter(n => `1:${n}` !== s.scale).map(n => `<option value="${n}">1:${n}</option>`).join('')}`; sc.value = v; if (sc.selectedIndex < 0) sc.value = ''; sc.disabled = nts;
    const h = $('#ds-hide', x), pr = $('#ds-print', x); h.disabled = fixed; if (fixed) h.checked = false; pr.disabled = isCut; if (isCut) pr.checked = false; $$('[data-dsd]', x).forEach(c => { c.disabled = !s; if (!s) c.checked = false; });
    $$('[data-dscut]', x).forEach(e => { e.hidden = !isCut; }); sc.parentElement.hidden = $('#ds-dims', x).hidden = isCut; h.parentElement.style.display = isCut ? 'none' : '';   // .chk sets its own display, so hidden does not reach it
    $('#ds-move', x).hidden = !(movable && s && s.no != null); }; sel.onchange = fit; fit();
}
/** item -> the newest open move of it. One that the drawing on the screen refused is left out, so that its box stands where the item is really drawn */
function dmStands(all, id, draft, drawn) {
  const m = new Map(all.filter(n => dsIs(n) && n.status === 'open' && n.change.sheet === id).flatMap(n => (n.change.move || []).map(v => [v.item, v])));
  for (const r of draft?.result?.review || []) if (r?.what === 'move' && r.id === id && r.state === 'refused') { const v = m.get(r.item); if (v && drawn?.sheets.get(id)?.move?.some(q => q.item === r.item && q.dx === v.dx && q.dy === v.dy)) m.delete(r.item); }
  return m;
}
/** the place that was chosen: at a grid by its name, elsewhere in mm from the first grid */
function dsCut(x, cut) {
  const dir = $('#ds-dir', x).value, l = cut[dir], g = l.find(q => q.name === $('#ds-grid', x).value), off = Number($('#ds-off', x).value || 0), at = g && Math.round(g.at + off * 1000); if (!g || !Number.isFinite(at)) throw new Error(L('اختار المحور واكتب المسافة بالمتر', 'Choose the grid and write the distance in metres'));
  const on = off ? l.find(q => Math.abs(q.at - at) < 1) : g, A = l.map(q => q.at); if (at < Math.min(...A) || at > Math.max(...A)) throw new Error(L('المكان ده برّه المبنى', 'This place is outside the building'));
  return on ? { [dir === 'long' ? 'grid' : 'cross_grid']: on.name } : { [dir === 'long' ? 'along' : 'across']: Math.round(at - l[0].at) };
}
/** opt = { cut: the grids, move: the moves made on the sheet } */
async function dsSave(x, model, list, rev, opt = {}) {
  const s = list.find(q => q.id === (opt.move ? opt.sheet : $('#ds-sheet', x).value)), section = !opt.move && $('#ds-sheet', x).value === '+cut' ? dsCut(x, opt.cut) : null, plain = !!s && !opt.move;
  const body = opt.move ? '' : $('#ds-text', x).value.trim(), scale = plain && Number($('#ds-scale', x).value) || null, dims = plain ? $$('[data-dsd]', x).filter(c => c.checked).map(c => c.dataset.dsd) : [], hidden = plain && $('#ds-hide', x).checked, print = !opt.move && !section && $('#ds-print', x).checked && !!body, move = opt.move, req = hidden || scale || dims.length || section || move;
  if (!req && !body && !x._pics.length) throw new Error(L('اختار تعديل للوحة أو اكتب الملاحظة الأول', 'Choose a change for the sheet or write the note first'));
  const title = section ? `${L('قطاع إضافي', 'Extra section')} ${dsCutName(section)}` : s ? dsTitle(s) : null, change = { type: 'sheet', sheet: s?.id ?? null, title: title?.slice(0, 200) ?? null, rev: String(rev), ...(hidden ? { hidden: true } : {}), ...(scale ? { scale } : {}), ...(dims.length ? { hide_dimensions: dims } : {}), ...(section ? { section } : {}), ...(move ? { move } : {}), ...(print ? { print: true } : {}) };
  const paths = move ? [] : await nrUpload(x._pics), { data, error } = await S.sb.from('design_notes').insert({ model_id: model, kind: 'change', body: body || (x._pics.length && !req ? L('ملاحظة بالصورة', 'Note in the picture') : ''), change, members: [], spots: [], place: `${L('لوحة', 'Sheet')}: ${title || L('كل اللوحات', 'all sheets')}`.slice(0, 300) }).select('id'); if (error) throw error; if (move) return;
  $('#ds-text', x).value = ''; $('#ds-off', x).value = '0'; $('#ds-scale', x).value = ''; $('#ds-hide', x).checked = false; $('#ds-print', x).checked = false; $$('[data-dsd]', x).forEach(c => { c.checked = false; }); x._pics = []; x._count();
  if (paths.length) try { await nrAttach([data[0].id], paths); } catch (e) { throw new Error(`${L('الملاحظة اتسجلت من غير الصورة', 'The note was recorded without its picture')}: ${errText(e)}`); }
}
async function dsDraw(dd, root, ctx, j) {
  const my = root._dsTick = (root._dsTick || 0) + 1, live = () => root._dsTick === my && dd.isConnected, gone = () => { root._ds?.remove(); dd._dsWait = false; dsHold(dd); }, row = await stLast(ctx); if (!live()) return;
  if (!ddClosed(row, j) || !(await ddFlag())) return live() && gone();
  dd._dsOff = false; const model = ctx.est().id, [tool, all, { jobs, issued }, ap] = await Promise.all([pdTool(), dsAll(model), dsIssued(model), stApproval()]), acc = await dsAccepts(tool), takes = !!acc, top = all.filter(n => dsIs(n) && n.status === 'open' && !n.parent_id);
  const cols = 'id,st_job,status,approves,design_md5,result,revision:design->revision', { data, error } = await S.sb.from('draw_jobs').select(cols).in('st_job', jobs).eq('options->>kind', 'design').is('approves', null).order('id', { ascending: false }).limit(12); if (error) throw error; if (!live()) return;
  const draft = (data || []).find(d => String(d.st_job) === String(row.id) && d.status !== 'cancelled'), list = (data || []).map(d => d.result?.sheet_list).find(Array.isArray) || [];   // the ids stay from one draft to the next, so an earlier list serves until the new one is there
  if (!top.length && !(takes && data?.length)) return gone();                                       // nothing to choose from yet, or a program that takes none
  const drawn = draft ? await dsDesign(draft.id) : null, now = { no: String(ctx.job?.rev ?? draft?.revision?.no ?? '0').padStart(2, '0'), date: draft?.revision?.date }, want = dsWanted(all, issued, now, acc || new Set(), drawn?.set), pending = takes && (draft ? want !== drawn.form : top.length > 0 && want !== dsForm([], []));
  const { data: done, error: e2 } = draft ? await S.sb.from('draw_jobs').select('id,draft:result->draft').eq('approves', draft.id).eq('status', 'done').limit(5) : { data: [] }; if (e2) throw e2;
  const ids = top.map(n => n.id), { data: pics, error: e3 } = ids.length ? await S.sb.from('design_note_pics').select('note_id,path,name').in('note_id', ids).order('id') : { data: [] }; if (e3) throw e3; if (!live()) return;
  const x = root._ds || dsMake(root), may = ctx.ed || ap.me, was = (done || []).some(d => d.draft === false), old = !list.length && draft?.status === 'done' && DS_TOOLS.has(pdText(draft.result?.tool_version)), again = () => dsDraw(dd, root, ctx, j).catch(dsSay(dd, again)); if (dd.nextElementSibling !== x) dd.after(x); dd._dsWait = pending && draft?.status === 'done' && !was;
  $('#ds-list', x).innerHTML = top.map(n => `<div data-dsn="${n.id}" style="display:flex;gap:8px;align-items:flex-start;padding:8px 0;border-bottom:1px solid #e6eaf1"><div style="flex:1;min-width:0"><b dir="auto">${esc(n.change.title || L('كل اللوحات', 'All sheets'))}</b>${(n.body || '').trim() ? `<div style="white-space:pre-line"><bdi>${esc(n.body)}</bdi></div>` : ''}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${dsState(n, all, draft, drawn, acc).map(s => `<span><span class="pill ${DS_PILL[s.k]}" data-dsk="${s.k}">${esc(s.t)}</span>${s.why ? ` <span class="muted" dir="auto">${esc(s.why)}</span>` : ''}</span>`).join('')}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${(pics || []).filter(p => p.note_id === n.id).map(p => `<button class="btn ghost sm" data-dsp="${esc(p.path)}" title="${esc(p.name || '')}" style="padding:2px"><img alt="${esc(p.name || L('صورة', 'Picture'))}" style="height:56px;display:block"></button>`).join('')}</div><div class="muted">${esc(n.created_by_name || '')} · ${esc(dtL(n.created_at))}</div></div>
      ${n.created_by === S.user.id || ap.me ? `<button class="btn ghost sm" data-dsc="${n.id}">${dsHas(n.change) ? L('الغي الطلب', 'Cancel the request') : L('اقفلها', 'Close')}</button>` : ''}</div>`).join('') || `<div class="muted">${L('لسه مفيش ملاحظات على اللوحات.', 'No notes on the sheets yet.')}</div>`;
  $$('[data-dsp]', x).forEach(b => { nrPic($('img', b), b.dataset.dsp); b.onclick = () => nrShow(b.dataset.dsp, b.title); });
  $$('[data-dsc]', x).forEach(b => b.onclick = async () => { const { error: e } = await S.sb.rpc('st_note_close', { p_note: Number(b.dataset.dsc), p_closed: true }); if (e) fail(e); await again(); });
  $('#ds-form', x).hidden = !may || !takes || !list.length; const cut = acc?.has('sections') && drawn && (drawn.grids.long.length || drawn.grids.cross.length) ? drawn.grids : null, file = k => (draft?.status === 'done' && draft.result?.files || []).find(f => f.kind === k), movable = !!(acc?.has('move') && file('items') && file('pdf')); if (list.length) dsSheets(x, list, cut, movable);
  $('#ds-add', x).onclick = async () => { try { await dsSave(x, model, list, now.no, { cut }); toast(L('اتسجلت ✔', 'Recorded ✔')); } catch (e) { fail(e); } await again(); };
  $('#ds-move', x).onclick = () => { const s = list.find(q => q.id === $('#ds-sheet', x).value); if (s) dmOpen({ sheet: s, title: dsTitle(s), pdf: file('pdf').path, items: file('items').path, set: dmStands(all, s.id, draft, drawn), save: async move => { await dsSave(x, model, list, now.no, { sheet: s.id, move }); toast(L('اتسجلت ✔', 'Recorded ✔')); again(); } }).catch(fail); };
  const same = issued.some(r => String(r.no) === now.no) ? L(`النسخة الجديدة هتاخد نفس رقم المراجعة ${now.no}. لو المعتمدة راحت للعميل، عرّفه إن دي بدالها.`, `The new set gets the same revision number, ${now.no}. If the approved one went to the client, tell them that this one replaces it.`) : '';
  // a sheet that is left out keeps its open points; they still hold the approval, but nobody sees them on the sheet
  const kept = draft?.status === 'done' && Array.isArray(draft.result?.review) ? draft.result.review.filter(r => r?.what === 'hidden' && r.state === 'done' && Number(r.open_count) > 0) : [], go = $('#dd-go', dd), busy = !!draft && pdOpen(draft);
  $('#ds-send', x).innerHTML = `${kept.length ? `<div class="msg wait" id="ds-kept"><b>${L('لوحات مخفية فيها نقط مفتوحة', 'Sheets left out that have open points')}</b><ul style="margin:4px 0 0">${kept.map(r => `<li><span dir="ltr">${esc(dsTitle(list.find(s => s.id === r.id) || r))}</span>${(r.open || []).slice(0, 6).map(t => `<div class="muted" dir="ltr">${esc(t)}</div>`).join('')}</li>`).join('')}</ul></div>` : ''}
    ${takes && old ? `<div class="msg wait" id="ds-old">${L('برنامج الرسم الجديد شغال، بس جزء الاستلام على جهاز الرسم قديم وما بيرجعش قايمة اللوحات. لازم يتحدّث.', 'The new drawing program is there, but the worker on the drawing PC is old and does not return the list of sheets. It must be updated.')}</div>` : takes && !list.length ? `<div class="muted" id="ds-first">${L('ارسم المسودة تاني الأول، عشان قايمة اللوحات تظهر وتختار منها.', 'Draw the draft again first, so that the list of sheets appears to choose from.')}</div>` : ''}
    ${pending && !busy ? `<div class="msg wait" id="ds-wait">${was ? `${L('الرسومات معتمدة. الطلبات الجديدة محتاجة مسودة جديدة واعتماد جديد، والنسخة المعتمدة فاضلة زي ما هي لحد ساعتها.', 'The drawings are approved. The new requests need a new draft and a new approval; the approved set stays as it is until then.')} ${same}` : draft?.status === 'done' ? L('فيه طلبات لسه مش في المسودة دي، فزرار الاعتماد مستني. ارسم المسودة تاني، وبعدها اعتماد واحد يغطي الكل.', 'Some requests are not in this draft, so the approve button waits. Draw the draft again; one approval then covers everything.') : L('الطلبات هتدخل مع أول مسودة.', 'The requests go in with the first draft.')}</div>
      ${go ? `<button class="btn" id="ds-go">▶ ${L('ارسم المسودة بالطلبات دي', 'Draw the draft with these requests')}</button>` : ''}` : ''}`;
  const b = $('#ds-go', x); if (b) b.onclick = async () => { if (was && !await confirmBox(`${L('الرسومات معتمدة. المسودة الجديدة محتاجة اعتماد جديد.', 'The drawings are approved. The new draft needs a new approval.')} ${same} ${L('ترسم؟', 'Draw it?')}`)) return; $('#dd-go', dd)?.click(); };
  dsHold(dd);
}
const dsHold = dd => { const ok = $('#dd-ok', dd); if (ok) ok.hidden = !!dd._dsWait; };
const dsSay = (dd, again) => e => {
  if (!stNet(e)) console.error(e); if (!dd.isConnected) return; $('#ds-err', dd.parentElement)?.remove();
  dd.insertAdjacentHTML('afterend', `<div class="msg err" id="ds-err">${L('ملاحظات اللوحات ما اتفتحتش، فزرار اعتماد الرسومات مقفول لحد ما تتفتح', 'The notes on the sheets could not be opened, so the approve button of the drawings stays closed until they are')}: ${esc(errText(e))} <button class="btn ghost sm" id="ds-re">${L('جرّب تاني', 'Try again')}</button></div>`); $('#ds-re', dd.parentElement).onclick = again;
};
DD_SAY.unshift([/requests on the sheets/, L('فيه طلبات على اللوحات اتغيرت بعد المسودة دي. ارسمها تاني، وبعدها اعتمد.', 'Requests on the sheets changed after this draft. Draw it again, then approve.')]);      // the same rule in the database
/** the approve button stays closed until the requests were compared with the draft on the screen, and when that fails */
{ const base = ddPanel; ddPanel = async function (stBox, root, ctx, j) {
  await base(stBox, root, ctx, j); const dd = stBox.parentElement?.querySelector('#dd-box'); if (!dd) return root._ds?.remove(); root._dsArg = [ctx, j]; const draw = () => dsDraw(dd, root, ...root._dsArg).then(() => dd.parentElement?.querySelector('#ds-err')?.remove()).catch(dsSay(dd, draw)); dd._dsWait = true; dsHold(dd);
  if (!dd._dsEyes) {                                                      // the drawings box repaints itself while a drawing is under way
    let t; dd._dsEyes = new MutationObserver(() => { dd._dsWait = true; dsHold(dd); clearTimeout(t); t = setTimeout(draw, 150); }); dd._dsEyes.observe(dd, { childList: true });
    dd.addEventListener('click', e => { if (e.target.closest?.('#dd-ok') && dd._dsWait) { e.stopImmediatePropagation(); e.preventDefault(); fail(new Error(L('فيه طلبات على اللوحات لسه مش في المسودة دي، أو لسه بتتراجع. ارسمها تاني الأول.', 'Some requests on the sheets are not in this draft, or are still being checked. Draw it again first.'))); } }, true);
  }
  await draw();
}; }
