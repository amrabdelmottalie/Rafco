/* RAFCO ERP — design drawings after the STAAD check. Loaded after design_one_step.js and proposal_drawings.js.
   A building whose STAAD check is closed and approved gets a button that orders its design sheets from the RAFCO AutoCAD tool (the same queue as the proposal drawings).
   They are a DRAFT until one of the approvers (st_approvers) approves the drawings here; the server writes the approval and the sheets are drawn again without the DRAFT stamp.
   Off until an admin turns it on (app_settings.design_drawings). Off = no drawings box for the engineers.
   Also here, always on: the notes of RAFCO-Frame about its files (result.warnings, from 1.0.10), shown beside the files in Design and Estimation. */
'use strict';
const DD = { tick: 0, self: new Set(), kept: new Set(), left: new Set() };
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
    ddJudged(d, row);
    await ddAddReactions(d, row);
    if (old) d.missing = (d.missing || []).map(m => /proposal/.test(m.why) ? { ...m, why: 'RAFCO-Frame gives it from version 1.0.10' } : m);
    return d;
  } };
}

/** STAAD judges the frames (Amro, 28 Dec 2026). RAFCO-Frame's own ratio of a rafter or a column with the 3D forces does not hold the drawings when the approved STAAD check of these very sections has nothing over its limit.
    It stays on the list as a warning, with both figures. More than 5 % over is more than a difference between two programs, so it still holds; so does everything that STAAD does not check. */
const DD_NEAR = 1.05;
function ddJudged(d, row) {
  const s = row?.result?.summary || {}, top = Number(s.max_ratio), r = t => Number(/\bratio (\d+(?:\.\d+)?) > 1\.0/.exec(t)?.[1]); if (!(Number(s.checked) > 0) || Number(s.over_limit) !== 0 || !(top > 0 && top <= 1)) return;
  const own = q => q.severity === 'blocking' && /with the 3D forces/i.test(q.text) && /\b(rafter|column)\b/i.test(q.text) && !/end ?wall column/i.test(q.text) && !CP_PART.test(q.text) && r(q.text) > 1 && r(q.text) <= DD_NEAR;
  const hit = (d.issues || []).filter(own); if (!hit.length) return;
  d.issues = d.issues.filter(q => !hit.includes(q)); d.issues.push({ ...pdIssue('ST-R', `frames: RAFCO-Frame's own figure is ${Math.max(...hit.map(q => r(q.text))).toFixed(3)}, the approved STAAD check ${row.id} of the same sections gives ${top.toFixed(3)} at most, none over its limit. STAAD judges the frames`), severity: 'warning', ref: 'staad', found_by: 'review' });
}

/** STAAD's column reactions for the sheet COLUMN REACTIONS, from the files of the approved STAAD row: reactions.csv, and the .std that the numbers belong to.
    One line per support and load case: STAAD's own forces of the foundation on the column, unfactored and first order. RAFCO-Frame's columns in the same file are not used.
    The place and the directions come from the model itself: the joint of each support has to stand on one column of the drawings. MX and MY come from station 0.7.0 on; before that they are null, not 0.
    Nothing is guessed: whatever does not fit stops the whole table. Returns { reactions } or { why }. */
const DD_RX = ['STAAD Fx [kN]', 'STAAD Fy [kN]', 'STAAD Fz [kN]', 'STAAD Mx [kN.m]', 'STAAD My [kN.m]', 'STAAD Mz [kN.m]'], DD_PART = { frame: 'column', end_wall: 'end wall column', mezzanine: 'other' };
/** joints { number: [x, y, z] in m }, the joints of the supports, and the load cases by the first word of their title.
    The station writes only that word as the case. The notional loads along the building share theirs (NZ1 D, NZ1 C, NZ1 Lr): each gets an id of its own, in the order of the load numbers, which is the order of the lines of a support. */
function ddStd(std) {
  const t = String(std || '').replace(/\r/g, ''), at = t.indexOf('\nJOINT COORDINATES'), unit = (t.slice(0, Math.max(at, 0)).match(/^UNIT .*$/gm) || []).at(-1) || '', sup = /\nSUPPORTS\n((?:[\d\s].*\n)+)/.exec(t); if (at < 0 || !sup || !/^UNIT METER\b/.test(unit)) return null;
  const joints = {}, feet = new Set(); for (const e of t.slice(at + 18, t.indexOf('MEMBER INCIDENCES', at)).split(/[;\n]/)) { const q = e.trim().split(/\s+/).map(Number); if (q.length === 4 && q.every(Number.isFinite)) joints[q[0]] = q.slice(1); }
  for (const l of sup[1].replace(/-\n/g, ' ').split('\n')) { const w = l.trim().split(/\s+/); for (let i = 0; /^\d+$/.test(w[i]); i++) { if (w[i + 1] === 'TO' && /^\d+$/.test(w[i + 2])) { for (let n = +w[i]; n <= +w[i + 2]; n++) if (joints[n]) feet.add(n); i += 2; } else feet.add(+w[i]); } }
  return { joints, feet, cases: ddCases(t) };
}
function ddCases(t) {
  const by = new Map(), all = [...t.matchAll(/^LOAD (\d+) .*?TITLE (\S+) (.*)$/gm)].map(m => ({ no: +m[1], word: m[2], text: m[3].trim() })).sort((a, b) => a.no - b.no); for (const c of all) by.set(c.word, [...(by.get(c.word) || []), c]);
  for (const [w, l] of by) { const ids = l.map(c => (l.length > 1 ? `${w} ${c.text.split(/\s+/)[0]}` : w)), clash = new Set(ids).size < ids.length; l.forEach((c, i) => { c.id = clash ? `${w} (${c.no})` : ids[i]; }); }
  return by;
}
function ddReactions(csv, std, d, model) {
  const no = (ar, en) => ({ why: { ar, en } }), M = ddStd(std); if (!M) return no('موديل STAAD ما اتقراش', 'the STAAD model could not be read');
  const rows = String(csv || '').replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(l => l.split(',').map(x => x.trim())), head = rows.shift(), at = n => head.indexOf(n);
  if (!rows.length || ['Grid line', 'Case', 'Part', 'Joint', ...DD_RX.slice(0, 3)].some(n => at(n) < 0)) return no('ملف ردود الأفعال شكله مش معروف', 'the reactions file has an unknown form');
  const G = d.geometry, x0 = G.cross_grids[0].x, y0 = G.long_grids[0].y, near = (a, b) => Math.abs(a - b) <= 20;
  const cols = [...d.frames.flatMap(F => F.grids.flatMap(n => { const y = G.long_grids.find(g => g.name === n)?.y; return [['frame', F.columns], ['end_wall', F.end_wall_columns || []]].flatMap(([kind, l]) => l.map(c => ({ kind, long_grid: n, cross_grid: c.grid, x: G.cross_grids.find(g => g.name === c.grid)?.x, y }))); })),
    ...(d.columns || []).map(c => ({ kind: 'mezzanine', long_grid: null, cross_grid: null, x: c.x, y: c.y, id: c.id }))], S = new Map(), used = [], text = new Map();
  for (const r of rows) {
    const J = M.joints[r[at('Joint')]], word = r[at('Case')], v = DD_RX.map(h => { const s = at(h) < 0 ? '' : r[at(h)] ?? ''; return s === '' ? null : Number(s) + 0; });
    if (r.length !== head.length || !J || !word || v.slice(0, 3).includes(null) || v.some(Number.isNaN)) return no('ملف ردود الأفعال فيه سطر ناقص', 'the reactions file has an incomplete line');
    const x = x0 + J[0] * 1000, y = y0 + J[2] * 1000, hit = cols.filter(c => near(c.x, x) && near(c.y, y) && DD_PART[c.kind] === r[at('Part')] && (c.long_grid === null || c.long_grid === r[at('Grid line')]));
    if (hit.length !== 1) return no(`ركيزة في STAAD (محور ${r[at('Grid line')]}، x = ${J[0]} متر) مالهاش عمود واحد في الرسومات`, `a support of STAAD (grid ${r[at('Grid line')]}, x = ${J[0]} m) has no single column in the drawings`);
    if (!M.cases.has(word)) return no(`حالة تحميل من غير وصف: ${word}`, `a load case without a title: ${word}`);
    const k = hit[0]; if (!S.has(k)) S.set(k, { joint: +r[at('Joint')], values: {}, seen: {} }); const s = S.get(k), list = M.cases.get(word), c = list[s.seen[word] || 0]; s.seen[word] = (s.seen[word] || 0) + 1;
    if (!c || s.joint !== +r[at('Joint')]) return no('ملف ردود الأفعال فيه حالة مكررة', 'the reactions file has a load case twice'); s.values[c.id] = v; for (const q of list) if (!text.has(q.id)) { text.set(q.id, q.text); used.push(q.id); }
  }
  const name = c => c.id || `${c.cross_grid}/${c.long_grid}`, floor = cols.filter(c => c.kind === 'mezzanine'), off = floor.length > 0 && !floor.some(c => S.has(c));   // older models hold a floor only as loads on the frames
  const gone = cols.filter(c => !S.has(c) ? !(off && c.kind === 'mezzanine') : used.some(i => !S.get(c).values[i])), feet = [...M.feet].filter(n => ![...S.values()].some(s => s.joint === n));
  if (gone.length || feet.length) return no(`ردود أفعال ناقصة: ${[...gone.map(name), ...feet.map(n => 'joint ' + n)].join('، ')}`, `reactions are missing for ${[...gone.map(name), ...feet.map(n => 'joint ' + n)].join(', ')}`);
  // every joint was found at + its place on both axes. That proves the directions only where the columns are not all on one line
  if ([0, 2].some(i => new Set([...S.values()].map(s => M.joints[s.joint][i])).size < 2)) return no('اتجاهات موديل STAAD مش واضحة من مكان الأعمدة', 'the directions of the STAAD model cannot be read from the places of the columns');
  return { reactions: { source: 'STAAD', includes_vertical_bracing: true, basis: 'unfactored, per load case, first order (no P-Delta), 3D model', units: 'kN, kN.m', axes: { X: '+cross', Y: '+up', Z: '+long' }, model,
    cases: used.map(id => ({ id, text: text.get(id) })), supports: [...S].map(([c, s]) => ({ kind: c.kind, long_grid: c.long_grid, cross_grid: c.cross_grid, x: c.x - x0, y: c.y - y0, values: s.values })),
    not_included: [...(off ? [{ text: 'MEZZANINE COLUMNS', kind: 'mezzanine', long_grids: null, cross_grids: null }] : []), 'SELF WEIGHT OF THE FOUNDATIONS'] },
    grids: ddGrids([...S].filter(([c]) => c.kind === 'frame').map(([c, s]) => [c.cross_grid, c.long_grid, M.joints[s.joint]])) };
}
/** geometry.model_grids: where the grids stand in the STAAD model, in mm, so that the drawing program compares every grid by its name (from version f42413effba2).
    A grid whose columns stand at more than one place in the model is left out, not averaged. */
const DD_OLD_TOOLS_5 = [...PD_OLD_TOOLS_4, '25634f30af27'], ddToolNew5 = v => !!pdText(v) && !DD_OLD_TOOLS_5.includes(pdText(v));
function ddGrids(list) {
  const out = { cross: {}, long: {} }, bad = new Set(), put = (k, n, v) => { const o = out[k], x = Math.round(v * 10000) / 10; if (n == null || !Number.isFinite(x)) return; if (!(n in o)) o[n] = x; else if (Math.abs(o[n] - x) > 1) bad.add(k + n); };
  for (const [cross, long, J] of list) { if (!J) continue; put('cross', cross, J[0]); put('long', long, J[2]); }
  for (const k of ['cross', 'long']) for (const n of Object.keys(out[k])) if (bad.has(k + n)) delete out[k][n];
  return Object.keys(out.cross).length + Object.keys(out.long).length ? out : null;
}
/** when the reactions table did not fit, the long grids can still be read: reactions.csv names the grid line of every frame column */
function ddLongGrids(csv, std, d) {
  const M = ddStd(std), rows = String(csv || '').replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(l => l.split(',').map(x => x.trim())), head = rows.shift() || [], at = n => head.indexOf(n);
  if (!M || ['Grid line', 'Part', 'Joint'].some(n => at(n) < 0)) return null;
  return ddGrids(rows.filter(r => r[at('Part')] === 'column' && d.geometry.long_grids.some(g => g.name === r[at('Grid line')])).map(r => [null, r[at('Grid line')], M.joints[r[at('Joint')]]]));
}
/** puts the reactions of the approved STAAD row in the design, or says why the sheet is not there. The drawings are made either way. */
async function ddAddReactions(d, row) {
  if (!pdToolNew4(PD.tool)) return; let r, g = null;
  if (d.reactions?.supports) d.reactions = null;   // only STAAD's go on this sheet
  try {
    const get = async p => { const { data, error } = await ST_FILES().download(p); if (error) throw error; return data.text(); };
    const csv = row.files?.['reactions.csv'], std = row.kind === 'design' ? row.files?.['final.std'] : row.std_path;   // a check gives the reactions of the file that was sent, a design those of its final sections
    if (!csv || !std) r = { why: { ar: 'STAAD ما بعتش ملف ردود الأفعال', en: 'STAAD sent no reactions file' } };
    else if (!stRailVer(row.result?.station_version)) r = { why: { ar: 'نسخة محطة STAAD قديمة', en: 'the STAAD station was an older version' } };
    else { const c = await get(csv), s = await get(std); r = ddReactions(c, s, d, `STAAD check ${row.id}`); g = r.grids || ddLongGrids(c, s, d); }
  } catch (e) { console.warn('reactions', e); r = { why: { ar: 'ملف ردود الأفعال ما اتحملش', en: 'the reactions file could not be loaded' } }; }
  if (r.reactions) d.reactions = r.reactions;
  if (g && ddToolNew5(PD.tool)) d.geometry.model_grids = g;
  d.issues = [...(d.issues || []), { ...pdIssue(r.reactions ? 'RX-1' : 'RX-2', r.reactions ? 'FIRST COLUMN REACTION SHEETS: check the numbers and the directions against STAAD before they are used' : `no column reactions sheet: ${r.why.en}`), severity: 'warning', ref: 'staad', found_by: 'review' }];
}

/** result.warnings are notes about the files only, such as knee columns that are too short in the 3D model. They hold nothing: what is wrong with the design is in summary.warnings. */
{ const base = rfResult; rfResult = function (root, ctx, j) { base(root, ctx, j);
  const notes = (Array.isArray(j.result?.warnings) ? j.result.warnings : []).map(pdText).filter(Boolean), table = $('#rf-out [data-rfd]', root)?.closest('table'); if (!notes.length || !table) return;
  table.insertAdjacentHTML('beforebegin', `<div class="msg wait" data-rf-notes><b>${L('ملاحظات على الملفات دي قبل ما تستخدمها', 'Read before you use these files')}</b><ul class="ltr">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>`); }; }

{ const base = stPanel; stPanel = async function (box, root, ctx, j) { await base(box, root, ctx, j); if (ctx.design && box.isConnected) await ddPanel(box, root, ctx, j).catch(e => console.warn('design drawings', e)); }; }

const ddPoints = d => (Array.isArray(d.result?.blockers) ? d.result.blockers.filter(x => x !== DD_OK) : [L('برنامج الرسم ما بعتش قايمة الفحص', 'the drawing program gave no check list')]);
// what the engineer must look at although it holds nothing: the program gives it among its warnings
const ddNote = d => { const issues = (Array.isArray(d.result?.warnings) ? d.result.warnings : []).map(x => /^(PG-2|NEW-1|RX-1|RX-2): (.*)$/.exec(x)).filter(Boolean).map(m => ({ id: m[1], text: m[2] })), rx = issues.find(q => /^RX-/.test(q.id));
  return pdNote({ issues }) + (!rx ? '' : rx.id === 'RX-1' ? `<div class="msg wait" id="dd-rx"><b>⚠ ${L('لوحة ردود الأفعال جديدة: راجعها على STAAD', 'The column reactions sheet is new: check it against STAAD')}</b><div>${L('الأرقام من فحص STAAD المعتمد، لكل حالة تحميل من غير معاملات. قارن كام عمود، القيم والاتجاهات، بموديل STAAD قبل ما اللوحة تتبعت لحد.', 'The numbers come from the approved STAAD check, per load case and unfactored. Compare the values and directions of a few columns with the STAAD model before the sheet goes to anyone.')}</div></div>`
    : `<div class="msg wait" id="dd-rx">${L('مفيش لوحة ردود أفعال في الرسومات دي', 'These drawings have no column reactions sheet')}: <span class="ltr">${esc(rx.text.replace(/^no column reactions sheet: /, ''))}</span></div>`); };
/** everything else the drawing program asks the engineer to look at. It holds nothing, so it is shown before the approve button: an approver reads it there, not only in the general notes of the drawings.
    result.checks comes from a later version of the drawing program: absent = it did not say which checks ran, [] = none ran. Neither means that nothing was found. */
const DD_SHOWN = /^(PG-2|NEW-1|RX-1|RX-2): /;
function ddLook(d) {
  const all = (Array.isArray(d.result?.warnings) ? d.result.warnings : []).map(pdText).filter(x => x && !DD_SHOWN.test(x)), must = x => /has to change/.test(x), w = [...all.filter(must), ...all.filter(x => !must(x))];
  const c = d.result?.checks, off = Array.isArray(c) ? c.filter(q => q?.state === 'not_run' && pdText(q.name)) : [];
  const said = !Array.isArray(c) ? L('برنامج الرسم ما قالش أنهي فحوصات تركيب اتعملت على المسودة دي.', 'The drawing program did not say which fit checks ran on this draft.') : !c.length ? L('مفيش فحوصات تركيب اتعملت على المسودة دي.', 'No fit check ran on this draft.') : '';
  if (!w.length && !off.length) return said ? `<div class="muted" id="dd-look">${said}</div>` : '';
  return `<div class="msg wait" id="dd-look"><b>${L('محتاج مراجعة قبل الاعتماد', 'To look at before the approval')} (${w.length + off.length})</b><div class="muted">${L('النقط دي ما بتوقفش الاعتماد، ومكتوبة كمان في الملاحظات العامة على الرسومات.', 'These points do not hold the approval. They are also in the general notes of the drawings.')}</div>
    <ul class="ltr" style="max-height:260px;overflow:auto">${w.slice(0, 60).map(x => `<li${must(x) ? ' style="font-weight:600"' : ''}>${esc(x)}</li>`).join('')}${off.map(q => `<li data-dd-off>${esc(`NOT CHECKED: ${pdText(q.name)}${q.why ? ` (${q.why === 'data' ? 'the design data stopped this check' : pdText(q.why)})` : ''}`)}</li>`).join('')}</ul>${w.length > 60 ? `<div class="muted">+ ${w.length - 60}</div>` : ''}${said ? `<div class="muted">${said}</div>` : ''}</div>`;
}
/** result.holds (drawing tool 2a7f7b2ea1f5 on): parts that wait for something. A set with holds can be issued, but those parts are not to be fabricated.
    Absent or null = an older tool, [] = none. Shown for the approved set and for the draft, before the approve button. */
function ddHolds(rows) {
  const h = [...new Set(rows.filter(d => d.status === 'done' && Array.isArray(d.result?.holds)).flatMap(d => d.result.holds.map(pdText).filter(Boolean)))]; if (!h.length) return '';
  return `<div class="msg err" id="dd-holds"><b>⛔ ${L('أجزاء موقوفة: ما تتصنعش', 'Parts on hold: do not fabricate them')} (${h.length})</b><ul class="ltr" style="max-height:200px;overflow:auto">${h.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
}
/** the column reactions as an Excel file (Amro, 28 Dec 2026): the very numbers of the sheet COLUMN REACTIONS, read from the design that was drawn. [{ name, rows, cols }] */
function ddRxSheets(d) {
  const R = d.reactions, P = d.project || {}, kind = { frame: 'FRAME COLUMN', end_wall: 'END WALL COLUMN', mezzanine: 'MEZZANINE COLUMN' }, F = ['FX (kN)', 'FY (kN)', 'FZ (kN)', 'MX (kN.m)', 'MY (kN.m)', 'MZ (kN.m)'], text = new Map(R.cases.map(c => [c.id, c.text]));
  const mark = s => (s.cross_grid && s.long_grid ? `${s.cross_grid}/${s.long_grid}` : `x ${s.x} / y ${s.y}`), at = s => [mark(s), kind[s.kind] || s.kind, s.x / 1000, s.y / 1000], place = ['Column (grids)', 'Kind', 'X (m)', 'Y (m)'];
  const top = [['RAFCO - COLUMN REACTIONS'], [`Job ${P.job_no || ''} - ${P.name || ''} - ${P.building || ''} - Rev ${d.revision?.no || ''}`], [`Source: ${R.model}. ${R.basis}. FX across the building, FY up, FZ along it`]];
  const all = R.supports.flatMap(s => R.cases.map(c => [...at(s), c.id, text.get(c.id), ...s.values[c.id]]));
  const ends = R.supports.map(s => [...at(s), ...F.flatMap((_, i) => { const v = R.cases.map(c => [s.values[c.id][i], c.id]).filter(q => q[0] !== null); if (!v.length) return [null, null, null, null]; return [...v.reduce((a, b) => (b[0] > a[0] ? b : a)), ...v.reduce((a, b) => (b[0] < a[0] ? b : a))]; })]);
  return [{ name: 'Reactions', rows: [...top, [], [...place, 'Load case', 'Description', ...F], ...all], cols: [15, 20, 9, 9, 11, 52, ...F.map(() => 11)], filter: true },
    { name: 'Max and min', rows: [...top, ['The largest and the smallest value among the single load cases. Not combinations.'], [...place, ...F.flatMap(f => [`${f} max`, 'case', `${f} min`, 'case'])], ...ends], cols: [15, 20, 9, 9, ...F.flatMap(() => [14, 9, 14, 9])], filter: true },
    { name: 'Notes', rows: [...top, [], ['Units', R.units], ['Forces of the vertical bracing', R.includes_vertical_bracing ? 'included' : 'not included'], ...R.not_included.map(q => ['Not included', pdText(q.text || q)]), ['Forces', 'of the foundation on the column, as STAAD gives them'], [], ['Load case', 'Description'], ...R.cases.map(c => [c.id, c.text])], cols: [32, 80] }];
}
async function ddRxFile(row) {
  const { data, error } = await S.sb.from('draw_jobs').select('design').eq('id', row.id).single(); if (error) throw error; const d = data.design; if (!d?.reactions?.supports) throw new Error(L('الرسومات دي مفيهاش ردود أفعال', 'These drawings have no reactions')); await needXlsx();
  const wb = XLSX.utils.book_new();
  for (const q of ddRxSheets(d)) { const ws = XLSX.utils.aoa_to_sheet(q.rows); ws['!cols'] = q.cols.map(wch => ({ wch })); if (q.filter) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 4, c: 0 }, e: { r: q.rows.length - 1, c: q.rows[4].length - 1 } }) };
    for (const k of Object.keys(ws)) if (k[0] !== '!' && ws[k].t === 'n') ws[k].z = '0.00'; XLSX.utils.book_append_sheet(wb, ws, q.name); }
  const name = `${[d.project?.job_no, d.project?.building].map(pdText).filter(Boolean).join(' ')} - COLUMN REACTIONS - Rev ${d.revision?.no || '00'}${row.approves ? '' : ' - DRAFT'}.xlsx`.replace(/[\\/:*?"<>|]+/g, '_');
  return new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
/** the server puts the approved PDF and ZIP in the job files; the Excel file of the same set is put beside them here, once */
async function ddRxKeep(ctx, row) {
  if (!row.rx || DD.kept.has(row.id)) return; DD.kept.add(row.id);
  const { data, error } = await S.sb.from('project_files').select('name').eq('ref_table', 'draw_jobs').eq('ref_id', row.id); if (error) throw error; if (!data.length || data.some(f => /\.xlsx$/i.test(f.name))) return;
  await attachFiles(row.pcode, 'design', [await ddRxFile(row)], { kind: 'submission', job_id: ctx.job?.id ?? null, ref_table: 'draw_jobs', ref_id: row.id });
}
/** what is drawn, without what changes by itself: the approval, the names and the date */
const ddSame = (a, b) => { const f = ({ approval, project, revision, ...d }) => stKey(d); return f(a) === f(b); };
/** the drawings are ordered without a press (Amro, 28 Dec 2026): the first draft after the approval of the check, and a new one when a draft has open points and the design data or the drawing program is newer than it.
    Once for a check while the program is open; a draft that would come out the same is not drawn again. The approval stays with the approvers. */
async function ddSelf(row, draft, src, points) {
  if (DD.self.has(row.id) || (draft && (draft.status !== 'done' || !points.length))) return false; DD.self.add(row.id); const d = await src.design();
  if (draft) { const { data, error } = await S.sb.from('draw_jobs').select('design').eq('id', draft.id).single(); if (error) throw error; const made = pdText(draft.result?.tool_version), now = pdText(PD.tool);
    if (ddSame(JSON.parse(JSON.stringify(d)), data.design) && (!made || !now || made === now)) return false; }
  const { error } = await S.sb.rpc('draw_order_design', { p_st_job: row.id, p_design: d }); if (error) throw error; return true;
}
const ddFiles = d => (d.result?.files || []).filter(f => ['pdf', 'zip'].includes(f.kind)).map(f => ` · <a class="link" data-ddf="${d.id}|${f.kind}">⬇ ${f.kind === 'pdf' ? 'PDF' : L('أوتوكاد (ZIP)', 'AutoCAD (ZIP)')}</a>`).join('') + (d.rx ? ` · <a class="link" data-ddx="${d.id}">⬇ ${L('ردود الأفعال (Excel)', 'Column reactions (Excel)')}</a>` : '');
function ddState(d) {
  if (d.status === 'queued') return `⏳ ${d.attempts ? L('هيتحاول تاني', 'will be tried again') : L('في الطابور', 'waiting')}`;
  if (d.status === 'running') return `⏳ ${L('بيترسم…', 'drawing…')}`;
  if (d.result?.deleted) return `🗑 ${L('المسودة اتمسحت', 'The draft was deleted')} <span class="muted">${esc(d.result.deleted.name || '')} · ${esc(dtL(d.result.deleted.at))}</span>`;
  if (d.status === 'cancelled') return L('اتلغى', 'cancelled');
  if (d.status === 'error') return pdError(d);
  return `${d.result?.draft === false ? '✅' : '📝'} ${(d.result?.sheets || []).length} ${L('لوحة', 'sheets')}${ddFiles(d)}`;
}

/** the form was changed after the design: the same test as in the STAAD box */
const ddChanged = (root, ctx, j) => { const f = $('#rf-form', root); return ctx.ed && !!f && !!$('[data-rf]', f) && (stChanged(rfFields(f), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j)); };
const DD_CHANGED = L('بيانات المبنى اتغيرت بعد التصميم، فالرسومات وقفت. صمّم وافحص تاني الأول.', 'The building data changed after the design, so the drawings are on hold. Design and check again first.');

/** a newer design is open on the screen (P0010, 28 Dec 2026): the drawings belong to the last approved check, which is of an earlier one. { row, draws } or null */
async function ddOlder(ctx, j) {
  const { data, error } = await S.sb.from('st_jobs').select('*').eq('model_id', ctx.est().id).eq('decision', 'approved').order('id', { ascending: false }).limit(1); if (error) throw error;
  const row = (data || [])[0], job = row && stPartsJob(row); if (!job || String(job) === String(j.id) || !ddClosed(row, { id: job })) return null;
  const q = await S.sb.from('draw_jobs').select('id,status,attempts,approves,error_code,error,error_items,result,created_at,created_by_name,pcode,rx:design->reactions->>model').eq('st_job', row.id).eq('options->>kind', 'design').order('id', { ascending: false }).limit(20); if (q.error) throw q.error;
  const draft = q.data.find(d => !d.approves && (d.status !== 'cancelled' || d.result?.deleted)), done = draft && q.data.find(d => d.approves === draft.id && d.status !== 'cancelled'); return { row, job, draws: [done, draft].filter(Boolean) };
}
const ddOldHtml = (O, ctx) => `<div class="msg wait" id="dd-older"><b>${L('فيه تصميم أحدث مفتوح، ولسه ما اتفحصش على STAAD واتعتمد.', 'A newer design is open. It is not checked in STAAD and approved yet.')}</b><div>${O.draws.length ? L('الرسومات اللي تحت من التصميم المعتمد اللي قبله', 'The drawings below are of the approved design before it') : L('التصميم المعتمد اللي قبله ما اتطلبتش ليه رسومات', 'No drawings were ordered for the approved design before it')} (${L('فحص STAAD رقم', 'STAAD check')} ${esc(O.row.id)} · ${esc(dtL(O.row.decided_at))}).</div>
    ${ctx.ed ? `<button class="btn sm" id="dd-back" style="margin-top:8px">↩ ${L('ارجع للتصميم المعتمد', 'Go back to the approved design')}</button>` : ''}</div>${ddRowsHtml(O.draws)}${ctx.ed ? ddDelBtn(O.draws.find(d => !d.approves), O.draws.find(d => d.approves)) : ''}`;
const ddRowsHtml = rows => (!rows.length ? '' : `<table class="erows"><tbody>${rows.map(d => `<tr><td><b>${d.approves ? L('النسخة المعتمدة', 'Approved set') : L('مسودة (DRAFT)', 'Draft')}</b></td><td>${ddState(d)}${d.approves && d.status === 'done' ? `<div class="muted">${L('اعتمد الرسومات', 'Drawings approved by')}: ${esc(d.created_by_name || '')} · ${esc(dtL(d.created_at))}</div>` : ''}</td></tr>`).join('')}</tbody></table>`);
/** opens the approved design again, with the values it was made with. The newer run is not deleted: it stays with RAFCO-Frame */
async function ddBack(root, ctx, j, O) {
  let n; try { n = await rfGet('/jobs/' + O.job); } catch (e) { throw stNet(e) ? e : new Error(L('التصميم المعتمد مش موجود على محرك RAFCO-Frame ده. افتحه من الجهاز اللي اتعمل عليه.', 'This RAFCO-Frame engine does not have the approved design. Open it on the PC where it was made.')); }
  if (n.status !== 'done' || !n.result) throw new Error(L('التصميم المعتمد ما اتقراش من RAFCO-Frame', 'The approved design could not be read from RAFCO-Frame'));
  if (O.row.sections && stKey(O.row.sections) !== stKey(n.result.sections)) throw new Error(L('التصميم اللي على المحرك قطاعاته غير اللي STAAD فحصها', 'The design on the engine has other sections than the ones STAAD checked'));
  const cur = ctx.est(), R = cur.inputs?._rframe || {}, now = $('#rf-form', root), typed = now && $('[data-rf]', now) ? rfFields(now) : R.fields || {}, was = n.fields || typed, diff = Object.keys(was).filter(k => String(was[k] ?? '') !== String(typed[k] ?? '')), shape = (R.openings || []).length > 0 || (R.buildings || []).length > 0;
  if (!await confirmBox([L('هترجع للتصميم المعتمد. التصميم الأحدث مش هيتمسح من RAFCO-Frame، بس مش هيبقى المفتوح هنا.', 'This goes back to the approved design. The newer one is not deleted from RAFCO-Frame, but it is no longer the one that is open here.'), diff.length ? `${L('قيم هترجع زي ما كانت، عددها', 'Values that go back')}: ${diff.length}.` : '', shape ? L('لو كنت غيّرت الفتحات أو المباني بعد الاعتماد، رجّعها بإيدك.', 'If you changed openings or buildings after the approval, put them back by hand.') : '', L('تكمّل؟', 'Go on?')].filter(Boolean).join(' '))) return false;
  for (const k of diff) { const i = $(`[data-rf="${k}"]`, now || root); if (i) i.value = was[k] ?? ''; }
  const { st_shape: _s, ...rest } = R; cur.inputs = { ...cur.inputs, _rframe: { ...rest, fields: { ...(R.fields || {}), ...was }, job: O.job, job_fields: { id: O.job, fields: { ...was } }, st_prev: stPrev(ctx, j, O.job) } }; ctx.markDirty(); rfResult(root, ctx, n); return true;
}
/** a finished draft can be deleted, never an approved set or the draft it was made from (Amro, 28 Dec 2026). The server refuses the same (58_draw_delete_draft.sql). done = the approved set of this draft, if any */
const ddCanDel = (draft, done) => ['engineering', 'admin'].includes(estRole()) && !!draft && !draft.approves && ((draft.status === 'done' && (!done || done.status === 'error')) || DD.left.has(draft.id));
const ddDelBtn = (draft, done) => (!ddCanDel(draft, done) ? '' : `<button class="btn ghost sm" id="dd-del">🗑 ${DD.left.has(draft.id) ? L('كمّل مسح الملفات', 'Finish deleting the files') : L('امسح المسودة', 'Delete the draft')}</button>`);
/** the row is marked first, then its files are removed, then the server says what is left. true = something changed */
async function ddDelete(draft) {
  if (!DD.left.has(draft.id) && !await confirmBox(L('هتتمسح مسودة الرسومات دي نهائي: الـ PDF وملفات الأوتوكاد وردود الأفعال. مش هينفع ترجع.\nالتصميم وفحص STAAD واعتماده مش هيتلمسوا، وتقدر ترسم مسودة جديدة.\nتمسح؟', 'This draft of the drawings is deleted for good: the PDF, the AutoCAD files and the reactions. It cannot be brought back.\nThe design, the STAAD check and its approval are not touched, and a new draft can be drawn.\nDelete it?'))) return false;
  const go = async () => { const { data, error } = await S.sb.rpc('draw_delete_draft', { p_id: draft.id }); if (error) throw error; return Array.isArray(data) ? data : []; };
  let left = await go(), why = ''; DD.left.add(draft.id);
  try { for (let i = 0; i < left.length; i += 100) { const { error } = await PF().remove(left.slice(i, i + 100)); if (error) throw error; } if (left.length) left = await go(); } catch (e) { why = errText(e); }
  if (why || left.length) fail(new Error(`${L('المسودة اتشالت من الشاشة، بس فيه ملفات لسه ما اتمسحتش. دوس "كمّل مسح الملفات".', 'The draft is off the screen, but some of its files are not deleted yet. Press "Finish deleting the files".')}${why ? ` (${why})` : ''}`));
  else { DD.left.delete(draft.id); toast(L('المسودة اتمسحت', 'The draft was deleted')); }
  return true;
}
/** the links of a set: PDF, ZIP, and the reactions as Excel */
function ddWire(el, rows) {
  drvDrawings($$('[data-ddf]', el), 'ddf').catch(() => {});
  $$('[data-ddf]', el).forEach(a => a.onclick = async () => { const [id, kind] = a.dataset.ddf.split('|'), d = rows.find(q => String(q.id) === id), f = d.result.files.find(q => q.kind === kind);
    try { const { data: fs } = await S.sb.from('project_files').select('name,drive_id').eq('ref_table', 'draw_jobs').eq('ref_id', d.id), r = (fs || []).find(q => q.name.endsWith('.' + kind)); await downloadPath(r ? fileRef(r) : f.path, r ? r.name : f.name); } catch (e) { fail(e); } });
  $$('[data-ddx]', el).forEach(a => a.onclick = async () => { try { const f = await ddRxFile(rows.find(q => String(q.id) === a.dataset.ddx)), u = URL.createObjectURL(f), x = document.createElement('a'); x.href = u; x.download = f.name; x.click(); setTimeout(() => URL.revokeObjectURL(u), 10000); } catch (e) { fail(e); } });
}
async function ddPanel(stBox, root, ctx, j) {
  const my = ++DD.tick, live = () => my === DD.tick && stBox.isConnected, on = await ddFlag(), admin = ME().role === 'admin'; if (!live()) return;
  let el = stBox.parentElement.querySelector('#dd-box'); if (!on && !admin) return el?.remove();
  const row = await stLast(ctx), closed = ddClosed(row, j); if (!live()) return;
  let older = null; if (on && !closed) try { older = await ddOlder(ctx, j); } catch (e) { console.warn('design drawings', e); } if (!live()) return;
  if (!closed && !admin && !older) return el?.remove();
  if (!el) { el = document.createElement('div'); el.id = 'dd-box'; el.className = 'panel wide'; el.style.marginTop = '12px'; } if (stBox.nextElementSibling !== el) stBox.after(el);
  const head = `<h4>📐 ${L('رسومات التصميم', 'Design drawings')}</h4>${admin ? `<label class="chk"><input type="checkbox" id="dd-on" ${on ? 'checked' : ''}> ${L('رسومات التصميم من RAFCO AutoCAD بعد فحص STAAD (لكل المهندسين)', 'Design drawings from RAFCO AutoCAD after the STAAD check (for all engineers)')}</label>` : ''}`;
  const sw = () => { const c = $('#dd-on', el); if (c) c.onchange = async () => { const { error } = await S.sb.from('app_settings').upsert({ key: 'design_drawings', value: c.checked, updated_at: new Date().toISOString() }); if (error) { c.checked = on; return fail(error); } ddPanel(stBox, root, ctx, j); }; };
  if (older) { el.innerHTML = head + ddOldHtml(older, ctx); sw(); ddWire(el, older.draws); const b = $('#dd-back', el);
    if (b) b.onclick = async () => { try { await ddBack(root, ctx, j, older); } catch (e) { fail(e); } };
    const x = $('#dd-del', el); if (x) x.onclick = async () => { try { if (await ddDelete(older.draws.find(d => !d.approves)) && live()) await ddPanel(stBox, root, ctx, j); } catch (e) { fail(ddWords(e)); } }; return; }
  if (!on || !closed) { el.innerHTML = head + (on ? `<div class="muted">${L('الرسومات بتتطلب بعد ما فحص STAAD للتصميم ده يخلص ويتعتمد.', 'The drawings are ordered after the STAAD check of this design is finished and approved.')}</div>` : ''); return sw(); }

  const ap = await stApproval(), may = ctx.ed || ap.me;
  const show = async () => {
    const src = ddChanged(root, ctx, j) ? { hold: DD_CHANGED } : ddSource(ctx, j, row);
    const { data, error } = await S.sb.from('draw_jobs').select('id,status,attempts,approves,error_code,error,error_items,result,created_at,created_by_name,pcode,rx:design->reactions->>model').eq('st_job', row.id).eq('options->>kind', 'design').order('id', { ascending: false }).limit(20); if (!live()) return;
    if (error) { el.innerHTML = `${head}<div class="msg err">${esc(error.message)}</div>`; return sw(); }
    const draft = data.find(d => !d.approves), done = draft && data.find(d => d.approves === draft.id && d.status !== 'cancelled'), issued = done?.status === 'done' && done.result?.draft === false;
    const rows = [done, draft].filter(Boolean), open = rows.some(pdOpen), points = draft?.status === 'done' ? ddPoints(draft) : [], ready = !src.hold && draft?.status === 'done' && !points.length && (!done || done.status === 'error' || (done.status === 'done' && !issued));
    let pc, busy; if (open) { pc = ((await S.sb.from('draw_workers').select('name,last_seen,busy,info').order('last_seen', { ascending: false, nullsFirst: false }).limit(1)).data || [])[0]; busy = pdFresh(pc?.info?.waiting_at) && pdReason(pc.info); if (!live()) return; }
    if (issued && may) ddRxKeep(ctx, done).catch(e => { DD.kept.delete(done.id); console.warn('reactions file', e); });
    if (may && !open && !done && !src.why && !src.hold && !src.old) { let went = false; try { went = await ddSelf(row, draft, src, points); } catch (e) { console.warn('design drawings', e); } if (!live()) return; if (went) return show(); }
    const wait = open && !rows.some(d => d.status === 'running');
    el.innerHTML = `${head}
      ${src.hold ? `<div class="msg wait" id="dd-hold">${src.hold}</div>` : ''}
      ${src.why ? `<div class="msg wait">${L('RAFCO AutoCAD مش هيقدر يرسم المبنى ده', 'RAFCO AutoCAD cannot draw this building')}: ${esc(pdWhy(src.why))}</div>` : ''}
      ${src.old ? `<div class="msg wait" id="dd-old">${rfVer(j.result.version || RF_FV) >= rfVer('1.0.10') ? L('RAFCO-Frame ما طلعش ملف بيانات الرسم للتصميم ده، فمفيش رسومات كاد ليه لحد ما يتحسب تاني.', 'RAFCO-Frame gave no drawing data file for this design, so there are no CAD drawings for it until it is calculated again.') : L('نسخة RAFCO-Frame اللي صممت المبنى ده ما بتبعتش تفاصيل الوصلات والقواعد. الرسومات هتطلع من غيرها، وهتفضل مسودة. اللوحات دي بتيجي من نسخة 1.0.10.', 'The RAFCO-Frame version of this design does not send the connection and base details. The drawings come without them and stay a draft. Those sheets come from version 1.0.10.')}</div>` : ''}
      ${rows.length ? ddRowsHtml(rows) : `<div class="muted">${L('فحص STAAD اتقفل. لسه ما اتطلبتش رسومات للتصميم ده.', 'The STAAD check is closed. No drawings were ordered for this design yet.')}</div>`}
      ${wait ? `<div class="msg wait">${busy ? `${L('مستنية دورها: جهاز الرسم مشغول بشغل تاني.', 'Waiting its turn: the drawing PC is busy with other work.')} <span class="muted">${esc(busy)}</span>` : pdFresh(pc?.last_seen) ? L('هتترسم خلال دقايق.', 'It is drawn within minutes.') : L('جهاز الرسم مقفول أو مش متصل. الطلب محفوظ وهيترسم لوحده أول ما يشتغل.', 'The drawing PC is off or not connected. The order is kept and is drawn when it is back.')}</div>` : ''}
      ${points.length ? `<div class="msg wait" id="dd-points"><b>${L('نقط مفتوحة، والرسومات هتفضل مسودة لحد ما تتقفل', 'Open points: the drawings stay a draft until they are closed')} (${points.length})</b><ul class="ltr">${points.slice(0, 30).map(x => `<li>${esc(x)}</li>`).join('')}</ul>${points.length > 30 ? `<div class="muted">+ ${points.length - 30}</div>` : ''}</div>` : ''}
      ${ddHolds(rows)}
      ${draft?.status === 'done' ? ddNote(draft) + ddLook(draft) : ''}
      ${done?.status === 'done' && !issued ? `<div class="msg err">${L('الرسومات طلعت مسودة رغم الاعتماد، فما اتحطتش في ملفات الشغلانة.', 'The sheets came out as a draft in spite of the approval, so they were not put in the job files.')}</div>` : ''}
      ${issued ? `<div class="msg ok">${L('الرسومات اتعتمدت وموجودة في ملفات الشغلانة. الختم: ISSUED FOR APPROVAL، يعني جاهزة تتبعت لاعتماد العميل.', 'The drawings are approved and in the job files. The stamp is ISSUED FOR APPROVAL: ready to be sent for the approval of the client.')}</div>` : ''}
      ${ready && !ap.me ? `<div class="msg wait">${ap.names.length ? `${L('الرسومات مستنية اعتماد', 'The drawings wait for approval by')}: <b>${ap.names.map(esc).join(L(' أو ', ' or '))}</b>` : L('لسه ما اتحددش مين يعتمد الرسومات', 'No approver has been set yet')}</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        ${ready && ap.me ? `<button class="btn" id="dd-ok">🖊 ${L('راجعت الرسومات، اعتمدها', 'I reviewed the drawings, approve them')}</button>` : ''}
        ${may && !open && !src.why && !src.hold ? `<button class="btn ${rows.length ? 'ghost sm' : ''}" id="dd-go">📐 ${rows.length ? L('ارسم مسودة تاني', 'Draw the draft again') : L('اعمل الرسومات', 'Make the drawings')}</button>` : ''}
        ${may && !open ? ddDelBtn(draft, done) : ''}
        ${may && open ? `<button class="btn ghost sm" id="dd-x">✕ ${L('إلغاء', 'Cancel')}</button>` : ''}</div>`;
    sw();
    const act = (id, fn) => { const b = $(id, el); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { fail(ddWords(e)); } if (live()) await show(); }; }, rpc = async (n, a) => { const { error: e } = await S.sb.rpc(n, a); if (e) throw e; };
    const same = () => { if (ddChanged(root, ctx, j)) throw new Error(DD_CHANGED); };
    act('#dd-go', async () => { same(); await rpc('draw_order_design', { p_st_job: row.id, p_design: await src.design() }); });
    act('#dd-ok', async () => { same(); await rpc('draw_approve_design', { p_id: draft.id }); });
    act('#dd-del', () => ddDelete(draft));
    act('#dd-x', async () => { for (const d of rows) if (pdOpen(d)) await rpc('draw_cancel_design', { p_id: d.id }); });
    ddWire(el, rows);
    if (open) setTimeout(() => { if (live()) show().catch(e => console.warn('design drawings', e)); }, 4000);
  };
  await show();
}
/** what the server refuses, in words */
const DD_SAY = [[/these drawings are approved/, L('الرسومات دي اتعتمدت أو اتبعتت للاعتماد، فما بتتمسحش.', 'These drawings are approved, or on their way to it, so they are not deleted.')], [/only a finished draft can be deleted/, L('المسودة لسه ما خلصتش. استنى أو الغيها.', 'The draft is not finished yet. Wait, or cancel it.')],
  [/not closed and approved/, L('فحص STAAD للمبنى ده مش مقفول ومعتمد، أو فيه فحص أحدث. افتح المبنى من جديد.', 'The STAAD check of this building is not closed and approved, or there is a newer one. Open the building again.')],
  [/newer draft/, L('فيه مسودة أحدث اتطلبت. راجعها هي.', 'A newer draft was ordered. Review that one.')], [/open points/, L('لسه فيه نقط مفتوحة في الرسومات، فما ينفعش تتعتمد.', 'The drawings still have open points, so they cannot be approved.')],
  [/already approved/, L('الرسومات دي اتعتمدت قبل كده.', 'These drawings are already approved.')], [/not allowed/, L('مالكش صلاحية للخطوة دي.', 'You are not allowed to do this.')],
  [/draw_jobs_pcode_check|violates check/, L('كود المشروع فيه حروف ما تنفعش في اسم الملفات.', 'The project code has characters that cannot be used in file names.')]];
const ddWords = e => { const w = DD_SAY.find(([r]) => r.test(e?.message || '')); return w ? new Error(w[1]) : e; };
