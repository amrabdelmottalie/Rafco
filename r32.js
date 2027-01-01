/* RAFCO ERP 2.32 — RAFCO-Frame engine 0.9.9 → 0.9.12 (3D AutoCAD model, column struts, STAAD.Pro files)
   and rafco ai → RAFCO-Frame model → 3D preview (docs/ERP_PROMPT_ALL_engine_0.9.9-0.9.12.md). */
'use strict';

const rfHas = v => !!RF_FV && rfVer(RF_FV) >= rfVer(v);

// ---------- A + D: kinds of the new result files (internal: saved with the estimation, never in the client copy) ----------
Object.assign(RF_KIND, { model3d: L('موديل 3D (AutoCAD)', '3D Model (AutoCAD)'), staad: L('موديل STAAD Pro', 'STAAD.Pro model') });
function rfKindLabel(f) {
  if (f.kind === 'staad') return f.view === '2d' ? L('موديل STAAD Pro (فريمات 2D زي النوتة الحسابية)', 'STAAD.Pro frames (2D, as calc note)') : L('موديل STAAD Pro (3D للمبنى كله)', 'STAAD.Pro model (3D building)');
  if (f.kind === 'model3d') return RF_KIND.model3d + (f.format ? ` — ${String(f.format).toUpperCase()}` : '');
  return RF_KIND[f.kind] || f.kind;
}
// the options the job asks for, by engine version
function rfExtraOpt(box) {
  const o = {};
  if (rfHas('0.9.9')) o.model3d = $('#rf-m3', box)?.checked !== false;
  if (rfHas('0.9.12')) o.staad = !!$('#rf-std', box)?.checked;
  return o;
}
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
    base(box, ctx, R, ro);
    const rt = box.closest('.rf'); if (rt) rt._ctx = ctx;
    const cn = $('#rf-cn', box)?.closest('label'); if (!cn) return;
    const O = R.opts || {};
    let h = '';
    if (rfHas('0.9.9')) h += `<label><input type="checkbox" id="rf-m3" ${O.model3d === false ? '' : 'checked'} ${ro ? 'disabled' : ''}> ${L('اطلع موديل 3D', 'Make the 3D model')} (AutoCAD)</label>`;
    if (rfHas('0.9.12')) h += `<label><input type="checkbox" id="rf-std" ${O.staad ? 'checked' : ''} ${ro ? 'disabled' : ''}> ${L('اطلع موديل STAAD Pro', 'Make the STAAD.Pro model')}</label>`;
    if (h) cn.insertAdjacentHTML('afterend', h);
    $$('#rf-m3,#rf-std', box).forEach(c => c.addEventListener('change', () => { const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), opts: { ...((cur.inputs?._rframe || {}).opts || {}), model3d: $('#rf-m3', box)?.checked !== false, staad: !!$('#rf-std', box)?.checked } } }; if (cur.status !== 'approved') ctx.markDirty(); }));
    // E: make the model from the client files by hand too
    const b3 = $('#rf-3d', box);
    if (b3 && !ro && ctx.r?.id) { b3.insertAdjacentHTML('beforebegin', `<button class="btn ghost sm" id="rf-aim" title="${esc(L('rafco ai يقرا ملفات الكلاينت ويعمل موديل RAFCO-Frame تفتح عليه المعاينة 3D', 'rafco ai reads the client files and makes a RAFCO-Frame model for the 3D preview'))}">✨ ${L('موديل من ملفات العميل', 'Model from client files')}</button>`);
      $('#rf-aim', box).onclick = async e => { const b = e.currentTarget; b.disabled = true; try { await rfAiMake(ctx.r, { manual: true }); } finally { b.disabled = false; } }; }
  }; }

// ---------- E: rafco ai → RAFCO-Frame model ----------
const RF_AI_FAIL = L('rafco ai ماقدرش يطلع موديل من الملفات دي', 'rafco ai could not make a model from these files');
// what the reader must know about the building data (sent with every rf_model reading)
const RF_AI_RULES = `RULES FOR THE BUILDING DATA (RAFCO-Frame):
- int_cols = the POSITION of every interior column line across the width, in METRES measured from the first side wall (grid A), separated by commas, e.g. "15.75, 29.5, 45.25". It is NEVER the number of columns or of spans, and NEVER grid names or numbers. Add up the dimensions between the grids on the plan / section to get the positions. A clear span building: int_cols = "".
- If the files say there are interior columns but their positions cannot be read: int_cols = "" and the first item of "uncertain" must start with "INTERIOR COLUMNS:" and say what is known (count, grids).
- span and length = the main steel building only, grid to grid. Offices, annexes, canopies and other projections are not part of span / length; when an overall size (table, title) differs from the grid dimensions on the drawings, use the drawings and write both in "uncertain".
- bays = the real number of bays or spacings read on the plan. Frames follow the side wall grids; the grids across the width are not bays.
- ewc = end wall column positions in metres from grid A, or AUTO. braced_bays = bay numbers, or AUTO.
- slope from the eave and ridge levels when both are given (ridge minus eave over half the width).
- block = "Yes" with block_h in metres when the drawings show a block / masonry wall under the cladding, else "No".
- Files arrive as PDF, pictures and text. For an AutoCAD drawing you get the list of its texts and dimensions with coordinates, taken from the drawing itself, and pictures of its views: take the numbers from the list, and use the pictures to see what each one belongs to. "[typed by hand; the drawn length is N]" means the number and the drawing disagree: put both in "uncertain". Excel cells come as "A5=value".
- Never invent a dimension. When the span, the length or the eave height of the building is in no file and in no message of the user, do not make a model: answer {"found": false, "notes": "<what is missing, as short questions in Arabic>"}. Any other value that no file and no message of the user gives: put a usual value so that the model opens, and name it in "uncertain" as "ASSUMED: <item> = <value>, not in the files".
- Every number needs its source (file and page, view or cell); anything assumed goes to "uncertain".
- Also give, next to "buildings", the design loads the files state: "fields": {"DL":, "COLL":, "LR":, "LR_purlin":, "V":, "exposure":"B|C|D", "enclosure":"Enclosed|Partially enclosed|Open"}. Loads in kN/m2, V = basic wind speed in m/s (km/h divided by 3.6). Leave out what no file states. When two sheets give different values, take the heavier one and write both, with their sheets, in "uncertain".
- "openings": every door, rolling door, window and open bay in the OUTER walls of the buildings (not in inside partitions), from the client's drawings, architectural plans and elevations too. Each: {"wall":"0:S1","type":"door|rollup|win|open","u":,"w":,"h":,"sill":,"n":,"step":}. "wall" = building number counted from 0, then S1 (side wall of grid A), S2 (the other side wall), E1 (end wall of grid 1) or E2. "u" = metres to the near edge of the first one, from grid 1 on side walls and from S1 on end walls; "w","h","sill" in metres; equal openings at equal spacing are ONE entry with "n" and "step". In a CAD file count them from the "DOOR, WINDOW AND COLUMN SYMBOLS" list and place them against the column positions. A height that is nowhere drawn: door 2.1, rolling door 4, window 1.2 with sill 1.0, and name it in "uncertain". When the walls are by others (block wall), still give the openings and ask in "uncertain" whether their steel frames are ours.
- "ewc" and "braced_bays" of each building: take them from the plan (bay 1 is between the first two frames).
- When the files show several separate buildings: model each TYPE once, name it in "building" as the files do, and write in "notes" how many of each there are and that they are separate buildings shown side by side.
- The spans of ONE building (grids A-D and D-G under one roof) are ONE entry with its full width and int_cols. Never give one span as a building of its own, and never list the same building twice.
- Give every item of "buildings" two more keys: "count" = how many identical separate buildings of this type the client asks for (1 when there is one), and "attached" = true when the item is one more span of the same structure as the item before it (they share a column line), false when it is a separate building standing on its own. The first item is always false.`;
// one separate building = an item and the spans attached to it
const rfAiStrip = b => { const { count, attached, ...x } = b || {}; return x; };
function rfAiGroups(m) {
  const out = [], used = new Set();
  (m?.buildings || []).forEach((b, i) => {
    if (i && b.attached === true) return out[out.length - 1].idx.push(i);
    let name = String(b.building || '').trim() || `B${String(out.length + 1).padStart(2, '0')}`; while (used.has(name)) name += "'";
    used.add(name); out.push({ idx: [i], name, count: Math.min(30, Math.max(1, Math.round(Number(b.count)) || 1)) });
  });
  return out;
}
// said in words, only when there is more than one separate building
function rfAiFound(m) {
  const g = rfAiGroups(m), n = g.reduce((a, x) => a + x.count, 0); if (n < 2) return '';
  const size = x => { const b = m.buildings[x.idx[0]]; return `${b.span} × ${b.length} ${L('م', 'm')}${x.idx.length > 1 ? L(`، ${x.idx.length} بحور متلاصقة`, `, ${x.idx.length} attached spans`) : ''}`; };
  return `🏢 ${n === 2 ? L('لقيت مبنيين منفصلين', 'I found 2 separate buildings') : L(`لقيت ${n} مباني منفصلة`, `I found ${n} separate buildings`)}:\n${g.map(x => `• ${x.name} (${size(x)})${x.count > 1 ? L(` — ${x.count} زي بعض`, ` — ${x.count} identical`) : ''}`).join('\n')}`;
}
// the roof and wall cells of the estimation and the extra cladding specification, from one building of the model; never over a value
function rfAiCladInputs(I0, b) {
  const txt = k => { const v = String(b[k] || ''), t = (v.match(/(\d[\d.]*)\s*mm/) || [])[1];
    if (/^sandwich/i.test(v)) return `sandwich panel ${t || 50} ${b.panel_core || 'PIR'} - ${b.skin_out || 0.5} mm`;
    if (/^single/i.test(v)) return `single skin - ${t || 0.5} mm`; return ''; };
  const I = { ...(I0 || {}) }; let changed = false;
  for (const [cell, k] of [['SUMMARY!B16', 'roof'], ['SUMMARY!B17', 'wall']]) { const v = txt(k); if (v && !String(I[cell] ?? '').trim()) { I[cell] = v; changed = true; } }
  const C = { ...(I._cspec || {}) };
  for (const k of ['skin_colour', 'skin_coat', 'skin_in', 'panel_density', 'cladding_acc']) if (b[k] != null && b[k] !== '' && !String(C[k] ?? '').trim()) { C[k] = String(b[k]); changed = true; }
  I._cspec = C; return { I, changed };
}
// what one estimation building gets from one separate building of the model
function rfAiTabInputs(m, g, rev, old) {
  const R0 = old?._rframe || {}, { job: _j, summary: _s, at: _a, free: _f, files: _fl, job_fields: _jf, ...R } = R0;   // an old result does not belong to the new values
  const fields = { ...(R.fields || {}), ...(m.fields || {}), ...rfClean(rfAiStrip(m.buildings[g.idx[0]])), building: g.tab };
  const openings = (m.openings || []).flatMap(o => { const [i, w] = String(o.wall).split(':'), k = g.idx.indexOf(Number(i)); return k < 0 ? [] : [{ ...o, wall: `${k}:${w}`, open: o.type === 'open' ? true : !!o.open }]; });
  const base = { ...(old || {}) }; if (R0.ai_sig) { delete base['SUMMARY!B16']; delete base['SUMMARY!B17']; delete base._cspec; }   // a corrected reading replaces its own cladding
  let I = { ...base, _rframe: { ...R, mode: 'frame', fields, buildings: g.idx.slice(1).map(i => rfClean(rfAiStrip(m.buildings[i]))), openings, ai_rev: rev } };
  for (const [c, v] of rfGeoCells(fields)) I['SUMMARY!' + c] = v;
  I = rfAiCladInputs(I, m.buildings[g.idx[0]]).I; I._rframe = { ...I._rframe, ai_sig: rfAiSig(I) };
  return I;
}
const rfAiCanAdd = r => ['engineering', 'admin'].includes(estRole()) || (S.profile.role === 'sales' && ['new', 'estimating'].includes(r.status));
// what a reading wrote into a building, to know later whether somebody changed it by hand
const rfAiSig = I => JSON.stringify([['B8', 'B9', 'B10', 'B12', 'B16', 'B17', 'F68', 'H68'].map(c => String(I?.['SUMMARY!' + c] ?? '')),
  Object.entries(I?._rframe?.fields || {}).map(([k, v]) => [k, String(v)]).sort(), I?._rframe?.buildings || [], I?._rframe?.openings || []]);
const rfAiUntouched = e => !!e.inputs?._rframe?.ai_sig && !e.inputs._rframe.job && e.inputs._rframe.ai_sig === rfAiSig(e.inputs);
// each separate building becomes a building of the estimation. o.auto (right after a reading): without asking, and only
// while every building of this order is empty or still exactly as a reading left it, so that nothing typed is changed
// or counted twice; otherwise the box asks
async function rfAiAddBuildings(r, row, o = {}) {
  if (!row?.model?.buildings?.length) return;
  if (!rfAiCanAdd(r)) return toast(L('إضافة المباني للمهندس المسعّر بس', 'Only the estimator can add the buildings'), true);
  try {
    await needEstLibs();
    const m = row.model, ests = await fetchAll(() => S.sb.from('estimations').select('*').eq('rfq_id', r.id).order('building').order('id'));
    const defaults = (await S.sb.from('app_settings').select('value').eq('key', 'est_defaults').maybeSingle()).data?.value || {};
    const empty = e => !['B8', 'B9', 'B10'].some(c => Number(e.inputs?.['SUMMARY!' + c]) > 0) && !e.inputs?._rframe?.job;
    // the buildings the pricing reading already made (B01, B02 …) are the same ones, in the same order: not added a second time as B01-1, B01-2
    const groups = rfAiGroups(m), made = ests.filter(e => e.proposal?.info).map(e => e.building), same = made.length === groups.reduce((a, g) => a + g.count, 0) && !groups.some(g => ests.some(e => e.building === `${g.name}-1`)); let at = 0;
    const plan = groups.flatMap(g => Array.from({ length: g.count }, (_, k) => { const tab = same ? made[at++] : g.count > 1 ? `${g.name}-${k + 1}` : g.name, e = ests.find(x => x.building === tab); return { ...g, tab, e }; }));
    const say = x => !x.e ? L('هيتضاف', 'will be added') : x.e.status === 'approved' ? L('معتمد: مش هيتغير', 'approved: stays as it is') : empty(x.e) ? L('موجود وفاضي: هيتملي', 'there and empty: will be filled') : L('موجود وفيه بيانات. لو علّمته، القراية هتتكتب فوق المقاسات', 'there with data. If ticked, the reading is written over its dimensions');
    const write = async pick => {
      let n = 0;
      for (const x of pick) {
        const seed = x.e ? {} : { 'SUMMARY!C1': today(), 'SUMMARY!C2': r.pcode || r.job_no, 'SUMMARY!C3': 0, 'SUMMARY!C5': (S.clients || []).find(c => c.id === r.client_id)?.name || r.client_name || '', 'SUMMARY!C6': `${r.project_name || ''} - ${x.tab}` };
        const inputs = rfAiTabInputs(m, x, row.revision ?? 0, x.e ? x.e.inputs : seed), results = Est.create({ ...defaults, ...inputs }).results();
        const { error } = x.e ? await S.sb.from('estimations').update({ inputs, results, updated_at: new Date().toISOString() }).eq('id', x.e.id)
          : await S.sb.from('estimations').insert({ rfq_id: r.id, building: x.tab, inputs, results });
        if (error) throw error; n++;
        if (x.e) try { localStorage.removeItem('est_draft_' + x.e.id); } catch (er) { /* an unsaved draft of this building is older than what was just written */ }
      }
      if (r.status === 'new') { await S.sb.from('rfqs').update({ status: 'estimating' }).eq('id', r.id); r.status = 'estimating'; refreshInbox(); }
      await logEvent(r, 'ai:model', `${n} buildings`);
      toast(L(`اتكتب ${n} مبنى في الاستيميشن`, `${n} buildings written into the estimation`));
      return n;
    };
    const unsaved = e => !!localStorage.getItem('est_draft_' + e.id);   // typed and not saved yet: that is typed too
    if (o.auto && ests.every(e => e.status !== 'approved' && !unsaved(e) && (empty(e) || rfAiUntouched(e)))) {
      const n = await write(plan), extra = ests.filter(e => !empty(e) && !plan.some(x => x.tab === e.building)).map(e => e.building);
      if (S.curRfq?.id === r.id) { if (o.show === false) await openRfq(r.id, 'est'); else await rfAiShow3d(r, plan[0].tab); }   // not when the user moved to another order while the AI was reading
      return { added: n, extra };
    }
    const found = rfAiFound(m);
    const md = modal({ wide: true, title: `➕ ${L('إضافة مباني RAFCO AI', 'Add the buildings RAFCO AI read')} — ${r.pcode || ''}`, body: `
      ${found ? `<div class="ai-box" style="white-space:pre-wrap"><b>${esc(found)}</b></div>` : ''}
      ${(m.uncertain || []).length ? `<div class="msg wait"><b>${L('راجع القيم دي:', 'Check these values:')}</b><ul>${m.uncertain.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      <div class="tbl-wrap"><table class="erows"><thead><tr><th></th><th>${L('المبنى', 'Building')}</th><th>${L('المقاس', 'Size')}</th><th></th></tr></thead><tbody>${plan.map((x, i) => { const b = m.buildings[x.idx[0]]; return `<tr><td><input type="checkbox" data-rfadd="${i}" ${!x.e || (x.e.status !== 'approved' && empty(x.e)) ? 'checked' : ''} ${x.e?.status === 'approved' ? 'disabled' : ''}></td><td class="ltr">${esc(x.tab)}</td><td class="ltr">${esc(`${b.span} × ${b.length} × ${b.eave}`)}</td><td class="muted">${say(x)}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="muted">${L('كل مبنى بيتحسب في السعر لوحده. تقدر تعدّل أي رقم بعد الإضافة، والمعاينة 3D بتعرض المكتوب.', 'Each building counts in the price on its own. Every value can be changed afterwards, and the 3D preview shows what is written.')}</p>`,
      foot: `<button class="btn green" id="rfadd-ok">➕ ${L('ضيف المباني', 'Add the buildings')}</button>` });
    $('#rfadd-ok', md.el).onclick = async e => {
      const pick = $$('[data-rfadd]', md.el).filter(c => c.checked && !c.disabled).map(c => plan[Number(c.dataset.rfadd)]); if (!pick.length) return toast(L('علّم على مبنى واحد على الأقل', 'Tick one building at least'), true);
      e.target.disabled = true;
      try { await write(pick); md.close(); await rfAiShow3d(r, pick[0].tab); }
      catch (er) { e.target.disabled = false; fail(er); }
    };
    return { asked: true };
  } catch (e) { fail(e); }
}
// opens the estimation on that building and then the 3D preview of what is written in it
async function rfAiShow3d(r, tab) {
  await openRfq(r.id, 'est');
  const until = async (f, ms) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { const x = f(); if (x) return x; await new Promise(res => setTimeout(res, 200)); } return null; };
  const t = await until(() => $$('[data-e]').find(b => b.textContent.trim().split(' ')[0] === tab), 15000);
  if (!t) return;
  if (t.classList.contains('ghost')) { $('#rf-3d')?.removeAttribute('id'); t.click(); }
  (await until(() => $('#rf-3d'), 20000))?.click();   // without the engine on this PC there is no button: the buildings are written, no window opens
}
// interior columns: positions in metres, never a count or grid numbers (same rule as the engine 1.0.5)
function rfAiColCheck(b) {
  const s = String(b.int_cols ?? '').replace(/[،;]/g, ',').trim(), W = Number(b.span); if (!s || /^(none|no|-)$/i.test(s)) { b.int_cols = ''; return ''; }
  const x = s.split(',').map(v => v.trim()).filter(Boolean).map(v => Number(v.replace(/\s*m$/i, '')));
  if (x.some(v => !Number.isFinite(v))) return `"int_cols" must be distances in metres like "15.75, 29.5" (got "${s}")`;
  const xs = [0, ...x.sort((p, q) => p - q), W], mod = xs.slice(1).map((v, i) => v - xs[i]);
  if (Math.min(...mod) < 3 || Math.min(...mod) < 0.15 * Math.max(...mod)) return `"int_cols" is "${s}", which gives spans of ${mod.map(v => +v.toFixed(3)).join(' + ')} m on a ${W} m wide building. That looks like a number of columns or grid numbers. Give the distance of each interior column line from grid A in metres, added up from the grid dimensions on the drawings`;
  b.int_cols = x.join(', '); return '';
}
function rfAiCheck(m) {
  if (!m || typeof m !== 'object') return 'the answer is not a JSON object';
  if (!Array.isArray(m.buildings) || !m.buildings.length) return '"buildings" must have at least one item';
  const num = v => Number.isFinite(Number(v)) && Number(v) > 0;
  for (let i = 0; i < m.buildings.length; i++) { const b = m.buildings[i] || {}, w = `building ${i + 1}`;
    for (const k of ['span', 'length', 'eave']) if (!num(b[k])) return `${w}: "${k}" must be a number > 0`;
    const by = String(b.bays ?? '').trim(); if (!(/^\d+$/.test(by) ? Number(by) >= 1 : /[@,+]/.test(by) && rfBays(by).length)) return `${w}: "bays" must be a whole number >= 1 or a text like "7.85, 13@7.7, 7.85"`;
    const sl = String(b.slope ?? '').trim(); if (!/^1\s*:\s*[\d.]+$/.test(sl) && !(Number(sl) > 0 && Number(sl) < 1)) return `${w}: "slope" must be like "1:10" or a number between 0 and 1`;
    const ic = rfAiColCheck(b); if (ic) return `${w}: ${ic}`;
    if (b.cr_count != null && b.cr_count !== '' && !(Number.isInteger(Number(b.cr_count)) && Number(b.cr_count) >= 0 && Number(b.cr_count) <= 3)) return `${w}: "cr_count" must be 0 to 3`;
  }
  return '';
}
function rfAiTidy(m) {   // numbered building names when they repeat; lists everywhere
  const out = { ...m, buildings: m.buildings.map(b => ({ ...b })), openings: [], uncertain: [].concat(m.uncertain || []), notes: [].concat(m.notes || []) };
  out.sources = Array.isArray(m.sources) ? m.sources : m.sources && typeof m.sources === 'object' ? Object.entries(m.sources).map(([item, v]) => typeof v === 'object' ? { item, ...v } : { item, value: '', from: String(v) }) : [];
  const names = out.buildings.map(b => String(b.building || '').trim());
  if (out.buildings.length > 1 && (new Set(names).size < names.length || names.some(n => !n))) out.buildings.forEach((b, i) => { b.building = `B${String(i + 1).padStart(2, '0')}`; });
  out.buildings.forEach((b, i) => { b.count = Math.min(30, Math.max(1, Math.round(Number(b.count)) || 1)); b.attached = i > 0 && /^(true|yes|1)$/i.test(String(b.attached)); });
  out.buildings = out.buildings.map(rfPlain); out.fields = rfAiLoads(out.fields);
  const op = rfAiOpenings(m.openings, out.buildings); out.openings = op.list;
  if (op.dropped) out.uncertain.push(L(`${op.dropped} فتحة ما اتحطتش: مكانها أو مقاسها بره الحيطة`, `${op.dropped} openings were left out: their place or size is outside the wall`));
  out.buildings.forEach(b => { if (b.cr_count != null && b.cr_count !== '') b.cr_count = String(b.cr_count); if (Number(b.cr_count) > 0 && !b.crane) b.crane = 'Yes'; rfAiClad(b); });
  return out;
}
// the design loads of the client's files, only the boxes RAFCO-Frame has; a wind speed in km/h is turned into m/s
function rfAiLoads(f) {
  const out = {}; if (!f || typeof f !== 'object') return out;
  for (const k of ['DL', 'COLL', 'LR', 'LR_purlin', 'V']) { const n = parseFloat(f[k]); if (n > 0) out[k] = String(k === 'V' && n >= 90 ? Math.round(n / 3.6 * 10) / 10 : n); }
  const x = String(f.exposure || '').trim().toUpperCase(); if (/^[BCD]$/.test(x)) out.exposure = x;
  const e = String(f.enclosure || ''); if (/^part/i.test(e)) out.enclosure = 'Partially enclosed'; else if (/^enclos/i.test(e)) out.enclosure = 'Enclosed'; else if (/^open/i.test(e)) out.enclosure = 'Open';
  return out;
}
// openings as RAFCO-Frame takes them, one by one; a row of equal ones ("n", "step") is written out
function rfAiOpenings(list, buildings) {
  const out = []; let dropped = 0;
  for (const o of Array.isArray(list) ? list : []) {
    const at = String(o?.wall || '').toUpperCase().match(/^(?:(\d+)\s*:\s*)?([SE])([12])$/), i = Number(at?.[1] || 0), b = buildings[i], n = Math.min(Math.max(1, Math.round(Number(o?.n) || 1)), 200);
    const t = String(o?.type || ''), type = /roll|shutter/i.test(t) ? 'rollup' : /^w|louv/i.test(t) ? 'win' : /^open/i.test(t) ? 'open' : 'door';
    const w = Number(o?.w), h = Number(o?.h) || { rollup: 4, win: 1.2, door: 2.1, open: 4 }[type], sill = Number(o?.sill) > 0 ? Number(o.sill) : 0, step = Number(o?.step) || 0, u0 = Number(o?.u) || 0;
    for (let k = 0; k < n; k++) {
      const u = Math.round((u0 + k * step) * 1000) / 1000, wall = at && b ? Number(at[2] === 'S' ? b.length : b.span) : 0;
      if (!(wall > 0 && w > 0 && h > 0 && u >= 0 && u + w <= wall + 0.05) || (k && !(step > 0)) || out.length >= 600) { dropped++; continue; }
      out.push({ wall: `${i}:${at[2]}${at[3]}`, type, u, w, h, sill }); } }
  return { list: out, dropped };
}
// 2.37 (N107): the cladding as RAFCO-Frame writes it ("sandwich panel 50 mm") + the panel fields (core, skins …),
// so a free text like "50 mm PIR sandwich panel" never falls back to the engine default (75 mm)
function rfAiClad(b) {
  for (const k of ['roof', 'wall']) {
    const v = String(b[k] ?? '').trim(); if (!v) continue;
    if (/^(none|no|-|0)$/i.test(v)) { b[k] = 'none'; continue; }
    const core = (v.match(/\b(PIR|PUR|PU|ROCK\s*WOOL|ROCKWOOL|ROCKWALL|EPS|MINERAL\s*WOOL)\b/i) || [])[1];
    if (core && !b.panel_core) b.panel_core = /rock|mineral/i.test(core) ? 'Rockwool' : /pur?$/i.test(core) && !/pir/i.test(core) ? 'PU' : core.toUpperCase();
    const skin = (v.match(/[-–]\s*([\d.]+)\s*mm\s*$/i) || v.match(/([\d.]+)\s*mm\s*(?:skin|sheet|steel)/i) || [])[1];
    if (skin && !b.skin_out && Number(skin) < 2) b.skin_out = Number(skin);
    if (/sandwich|insulat|panel|PIR|PU\b|rock/i.test(v)) { const t = (v.replace(/[-–]\s*[\d.]+\s*mm\s*$/i, '').match(/(\d{2,3})\s*(?:mm)?/) || [])[1]; b[k] = t ? `sandwich panel ${t} mm` : 'sandwich panel 50 mm'; }
    else if (/single|skin|corrug|trapez|sheet/i.test(v)) { const t = (v.match(/([\d.]+)\s*mm/) || [])[1]; b[k] = t ? `single skin ${t} mm` : 'single skin 0.5 mm'; }
  }
  for (const k of ['panel_density', 'skin_out', 'skin_in']) if (b[k] != null && b[k] !== '' && Number.isFinite(Number(b[k]))) b[k] = Number(b[k]);
  return b;
}
// 2.37 (N107): empty cladding cells of the estimation get the client's cladding (B16 roof, B17 wall, the rest in _cspec) — never over a value
async function rfAiCladToEst(r, m) {
  const { data: ests } = await S.sb.from('estimations').select('id,building,inputs,status').eq('rfq_id', r.id); if (!ests?.length) return;
  for (const e of ests) {
    if (e.status === 'approved') continue;
    const b = m.buildings.find(x => String(x.building || '') === e.building) || m.buildings[0]; if (!b) continue;
    const { I, changed } = rfAiCladInputs(e.inputs, b); if (!changed) continue;
    await S.sb.from('estimations').update({ inputs: I, updated_at: new Date().toISOString() }).eq('id', e.id);
  }
}
async function rfAiRow(rfqId) { const { data } = await S.sb.from('rf_ai_models').select('*').eq('rfq_id', rfqId).maybeSingle(); return data || null; }
// the client files rafco ai reads: one copy of each file (same name and size = uploaded again; the list is newest first), 25 at most. Any kind of file: what cannot be read is named with the reason (ai_files.js)
function rfAiFiles(all) {
  const seen = new Set();
  return all.filter(f => f.folder === 'rfq' && !/^(desktop\.ini|thumbs\.db|\..*)$|\.(bak|dwl2?|log|shx|ctb)$/i.test(f.name) && !/^RAFCO[_ -]/i.test(f.name))
    .filter(f => { if (!Number(f.size)) return true; const k = `${f.name}|${Number(f.size)}`; return !seen.has(k) && !!seen.add(k); }).slice(0, 25);
}
// the files with their content; one that does not download is named, and the others go on
async function rfAiItems(files, say) {
  const items = [], failed = []; for (const f of files) { say?.(items.length + failed.length + 1, files.length); if (Number(f.size) > 80 * 1048576) { failed.push({ name: f.name, why: L('أكبر من 80 ميجا', 'Over 80 MB') }); continue; }
    try { const x = await getBlob(f.path); items.push({ blob: x.blob, name: String(f.name || x.name).split('/').pop() }); } catch (e) { console.warn(f.name, e); failed.push({ name: f.name, why: L('ما نزلش من السيرفر', 'It did not download from the server') }); } }
  return { items, failed };
}
// o.manual: asked by the user; o.items: files attached in the chat; o.ask: what the user wrote; o.chat: the answer goes back to the chat; o.read(): the download ended → { row } or { err, files }
async function rfAiMake(r, o = {}) {
  if (!r?.id || !r.pcode) return;
  const old = await rfAiRow(r.id).catch(() => null);
  if (old?.status === 'edited' && !o.prev && !(await confirmBox(L('فيه موديل rafco ai اتعدل في المعاينة 3D. تستبدله بقراية جديدة من ملفات العميل؟', 'There is a rafco ai model that was edited in the 3D preview. Replace it with a new reading of the client files?')))) return { err: L('سيبت الموديل المتعدل زي ما هو.', 'The edited model was kept as it is.'), kept: true };
  const files = o.got ? o.got.items.concat(o.got.failed) : rfAiFiles(await listFiles(r.pcode).catch(() => []));   // o.got: already downloaded by the chat
  if (!files.length && !o.items?.length && !/[\d\u0660-\u0669]/.test(o.ask || '')) {   // the user's own words are enough when they carry numbers
    const err = L('مفيش ملفات عميل في فولدر الطلب', 'No client files in the RFQ folder'); if (o.manual && !o.chat) toast(err, true); return { err }; }
  const rd = o.reading || aiReading(`${L('RAFCO AI بيقرا المشروع', 'RAFCO AI is reading the project')} ${r.pcode}`);
  try {
    const got = o.got || await rfAiItems(files, rd.files); const mine = o.ask ? [{ name: 'user_message.txt', blob: new Blob([o.ask], { type: 'text/plain' }) }] : [], items = mine.concat(o.items || [], got.items), pk = await aiPack(items, { onProgress: rd.read }), fl = { read: pk.read.filter(x => x.name !== 'user_message.txt'), skipped: pk.skipped.concat(got.failed) };
    const hint0 = `${r.pcode} ${r.project_name || ''}`.trim() + '\n\n' + RF_AI_RULES + (o.ask ? `\n\nWHAT THE USER WROTE (it wins over the files; its source is "user"):\n${String(o.ask).slice(0, 6000)}` : '')
      + (o.prev ? `\n\nTHIS IS A CORRECTION ROUND. The client files are not attached again. The attached picture is a drawing of the PREVIOUS MODEL below; the user marked it in RED and wrote the correction above. Change only what the correction asks, keep every other value and building, and answer with the whole model again in the same JSON.\nPREVIOUS MODEL:\n${JSON.stringify({ buildings: o.prev.buildings, openings: o.prev.openings, fields: o.prev.fields, uncertain: o.prev.uncertain, notes: o.prev.notes })}` : '');
    let m = null, err = '', miss = '';
    for (let t = 0; t < 2 && !m; t++) {
      rd.ai(t > 0);
      const j = await aiRead('rf_model', items, t ? `${hint0}\nYour previous answer was rejected: ${err}. Fix it and answer with the full JSON again.` : hint0).catch(e => ({ _e: e.message }));
      if (j?._e) { err = j._e; if (/صلاحية|kind\?/.test(err)) break; continue; }
      if (j?.found === false && !j.buildings) { err = miss = String(j.notes || ''); if (err || !pk.files.length) break; continue; }
      err = rfAiCheck(j); if (!err) m = rfAiTidy(j);
    }
    if (!m && o.chat) return { err: `${RF_AI_FAIL}${err ? `\n${err}` : ''}`, files: fl };
    if (m) m.files = o.prev ? o.prev.files : fl;   // a correction round reads no client file again
    if (!m) { console.warn('rf_model:', err); if (!o.manual) return toast(RF_AI_FAIL + (miss ? `: ${miss}` : ''), true);   // 2.35 (N80): a box that stays, with the reason
      return modal({ title: '✨ rafco ai — ' + r.pcode, body: `<div class="msg err">⚠ ${esc(RF_AI_FAIL)}</div><p><b>${L('السبب', 'Reason')}:</b> <span class="ltr">${esc(err || L('مش معروف', 'unknown'))}</span></p>${aiFilesHtml(fl)}` }); }
    const row = { rfq_id: r.id, job_no: r.pcode, revision: (old?.revision ?? -1) + 1, model: m, status: 'new', updated_at: new Date().toISOString() };
    const { data: saved, error } = await S.sb.from('rf_ai_models').upsert(row, { onConflict: 'rfq_id' }).select().single(); if (error) throw error;
    rfAiCladToEst(r, m).catch(e => console.warn('clad → est', e));
    if (o.chat) return { row: saved || row };
    if (o.manual && rfAiCanAdd(r)) {
      if (typeof aiAnswerModel === 'function' && $('#ai-chat') && S.curRfq?.id === r.id) { if (AI.rfqKey !== r.id) { AI.rfqKey = r.id; AI.msgs = []; } rd.done(); await aiAnswerModel(r, saved || row, AI.msgs); aiDraw(); }
      else await rfAiAddBuildings(r, saved || row, { auto: true });
    }
    else { const n = rfAiGroups(m).reduce((a, x) => a + x.count, 0); toast(`✨ ${L('rafco ai قرا المشروع', 'rafco ai read the project')}: ${n} ${L('مبنى', 'buildings')}${m.uncertain.length ? ` — ${m.uncertain.length} ${L('قيمة محتاجة مراجعة', 'values to check')}` : ''}. ${L('افتح المعاينة 3D من تاب RAFCO-Frame وضيف المباني', 'Open the 3D preview in the RAFCO-Frame tab to add the buildings')}`); }
    return { row: saved || row };
  } catch (e) { if (o.chat) throw e; fail(e); } finally { if (!o.reading) rd.done(); }
}
window.rfAiAfter = r => rfAiMake(r).catch(e => console.warn('rf_model', e));

// the message for the preview: ONE separate building of the reading (g of rfAiGroups) with the spans attached to it. RAFCO-Frame puts everything
// it gets on shared columns, so two separate buildings in one message would show as one connected building
const rfAiOps = (m, g) => (m.openings || []).flatMap(o => { const [i, w] = /:/.test(o.wall) ? String(o.wall).split(':') : ['0', o.wall], k = g.idx.indexOf(Number(i)); return k < 0 ? [] : [{ ...o, wall: `${k}:${w}` }]; });
function rfAiMsg(f, row, g = rfAiGroups(row.model)[0]) {
  const m = row.model || {}, b = (g?.idx || []).map(i => rfAiStrip(m.buildings[i]));
  return { type: 'rafco-frame-preview', fields: { ...f, ...(m.fields || {}), ...b[0] }, buildings: b.slice(1), openings: g ? rfAiOps(m, g) : [] };
}
function rfAiBar(row) {
  const m = row.model || {}, u = m.uncertain || [], n = m.notes || [];
  const found = rfAiFound(m);
  return `<div class="ai-box rf-aibar">${found ? `<div style="white-space:pre-wrap;margin-bottom:6px"><b>${esc(found)}</b></div>` : ''}<b>✨ ${L('الموديل ده rafco ai قراه من ملفات الكلاينت. راجع القيم دي:', 'rafco ai read this model from the client files. Check these values:')}</b>
    ${u.length ? `<ul>${u.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${n.length ? `<div class="muted">${n.map(esc).join(' · ')}</div>` : ''}
    ${aiFilesHtml(m.files)}
    ${(m.sources || []).length ? `<button class="btn ghost sm" data-rfsrc>📑 ${L('مصادر القيم', 'Where the values came from')}</button>` : ''}
    <span class="muted" style="float:inline-end">${row.status === 'edited' ? L('النسخة المعدلة', 'edited version') : ''} Rev ${row.revision ?? 0}</span></div>`;
}
function rfAiSources(row) {
  const s = row.model?.sources || [];
  modal({ wide: true, title: `📑 ${L('مصادر القيم', 'Where the values came from')}`, body: `<div class="tbl-wrap"><table class="lines"><thead><tr><th>${L('القيمة', 'Item')}</th><th>${L('الرقم', 'Value')}</th><th>${L('من', 'From')}</th></tr></thead>
    <tbody>${s.map(x => `<tr><td>${esc(x.item || '')}</td><td class="ltr">${esc(x.value ?? '')}</td><td>${esc(x.from || '')}</td></tr>`).join('')}</tbody></table></div>` });
}
// d: what was changed in the preview of building g; the other separate buildings of the reading stay as they are
async function rfAiSaveEdit(row, d, g = rfAiGroups(row.model)[0]) {
  const m = { ...(row.model || {}) }, was = m.buildings || [], at = g?.idx[0] ?? 0, n = g?.idx.length || 0, mine = was.slice(at, at + n);
  const own = k => RF_BKEYS.includes(k) || rfIsCrane(k) || k in (mine[0] || {}), f = Object.entries(rfClean(d.fields || {}));
  const first = { ...(mine[0] || {}), ...Object.fromEntries(f.filter(([k]) => own(k))) }, common = f.filter(([k]) => !own(k));
  if (common.length) m.fields = { ...(m.fields || {}), ...Object.fromEntries(common) };
  const next = [first, ...(Array.isArray(d.buildings) ? d.buildings.map((x, i) => ({ ...rfClean(rfAiStrip(x)), count: 1, attached: true, ...(mine[i + 1]?.building ? { building: mine[i + 1].building } : {}) })) : mine.slice(1))], more = next.length - n;
  m.buildings = [...was.slice(0, at), ...next, ...was.slice(at + n)];
  const wall = (o, i) => ({ ...o, wall: `${i}:${String(o.wall).split(':').pop()}` }), old = (m.openings || []).map(o => ({ o, i: /:/.test(o.wall) ? parseInt(o.wall, 10) : 0 })), on = i => i >= at && i < at + n;
  const ops = Array.isArray(d.openings) ? d.openings.map(o => wall(o, at + (/:/.test(o.wall) ? parseInt(o.wall, 10) : 0))) : old.filter(x => on(x.i) && x.i < at + next.length).map(x => wall(x.o, x.i));
  m.openings = [...old.filter(x => x.i < at).map(x => wall(x.o, x.i)), ...ops, ...old.filter(x => x.i >= at + n).map(x => wall(x.o, x.i + more))];
  row.model = m; row.status = 'edited';
  const { error } = await S.sb.from('rf_ai_models').update({ model: m, status: 'edited', updated_at: new Date().toISOString() }).eq('id', row.id); if (error) console.warn(error);
}

// 🧊 in the RAFCO-Frame tab shows what is written in the program, always. A reading of RAFCO AI that was not added
// to the estimation yet is offered above the preview; it never replaces the typed values by itself
let RF_AI_SEEN = null;
{ const base = rfPreviewOpen; rfPreviewOpen = function (buildings, openings, on, x) {
    const row = x?.ai, seen = RF_AI_SEEN; RF_AI_SEEN = null;
    if (row) {   // the model as RAFCO AI read it (opened from the chat, or from the bar below)
      const at = Math.min(x.tab || 0, Math.max(0, rfAiGroups(row.model).length - 1)), now = () => rfAiGroups(row.model)[at], raw = rfAiMsg(buildings[0] || {}, row, now());
      const on2 = { ...(on || {}), fields: d => { if (on?.fields) on.fields(d); rfAiSaveEdit(row, d, now()); } };
      base(buildings, raw.openings, on2, raw);
    } else base(buildings, openings, on);
    const use = row || seen?.row, md = use && [...$$('.rf-pv-modal')].pop(); if (!md) return;
    const f = $('#rf-pv', md), added = seen && seen.rev === (seen.row.revision ?? 0);
    f.insertAdjacentHTML('beforebegin', row || added ? rfAiBar(use)
      : `<div class="ai-box rf-aibar"><b>${L('المعاينة دي بتعرض المكتوب في البرنامج.', 'This preview shows what is written in the program.')}</b> ${L('فيه قراية من RAFCO AI لملفات العميل لسه ما اتضافتش.', 'A RAFCO AI reading of the client files is not added yet.')}
        <button class="btn ghost sm" data-rfshow>🧊 ${L('اعرض قراية RAFCO AI', 'Show the RAFCO AI reading')}</button></div>`);
    const each = row ? rfAiGroups(row.model) : [];
    if (each.length > 1) { f.insertAdjacentHTML('beforebegin', `<div class="chips" id="rf-aitabs" style="margin:6px 0">${each.map((g, i) => `<button class="chip ${i === Math.min(x.tab || 0, each.length - 1) ? 'on' : ''}" data-rft="${i}">🏢 <bdi dir="ltr">${esc(g.name)}${g.count > 1 ? ` × ${g.count}` : ''}</bdi></button>`).join('')}<span class="muted">${L('كل مبنى منفصل بيتعرض لوحده', 'Each separate building is shown on its own')}</span></div>`);
      $$('[data-rft]', md).forEach(b => b.onclick = () => { if (b.classList.contains('on')) return; const out = md.closest('.modal-bg') || md; RF_AI_SEEN = seen; const next = rfPreviewOpen; out.remove(); next([{}], [], on, { ai: row, tab: Number(b.dataset.rft) }); }); }
    if (seen?.r && rfAiCanAdd(seen.r)) $('.rf-aibar', md)?.insertAdjacentHTML('beforeend', ` <button class="btn green sm" data-rfaddb>➕ ${L('ضيف مبانيه', 'Add its buildings')}</button>`);
    const cr = seen?.r || (S.curRfq?.id === use.rfq_id ? S.curRfq : null);
    if (cr) { $('.rf-aibar', md)?.insertAdjacentHTML('beforeend', ` <button class="btn ghost sm" data-rfpics>🖼 ${L('صور الموديل وتعديلها', 'Pictures of the model, to change')}</button>`);
      $('[data-rfpics]', md).onclick = () => { md.querySelector('.x, [data-x], .modal-x')?.click(); if (document.body.contains(md)) md.remove(); aiShowPictures(cr, use); }; }
    const sb = $('[data-rfsrc]', md); if (sb) sb.onclick = () => rfAiSources(use);
    const sh = $('[data-rfshow]', md); if (sh) sh.onclick = () => rfPreviewOpen([{}], [], null, { ai: use });
    const ab = $('[data-rfaddb]', md); if (ab) ab.onclick = () => rfAiAddBuildings(seen.r, use);
    if (row && row.status === 'new') S.sb.from('rf_ai_models').update({ status: 'opened', updated_at: new Date().toISOString() }).eq('id', row.id).then(() => { row.status = 'opened'; });
  }; }
// hook the 🧊 button of the RAFCO-Frame tab: look up the reading first
document.addEventListener('click', async e => {
  const b = e.target.closest('#rf-3d'); if (!b || b._again) return;
  RF_AI_SEEN = null; if (b._rfai) return;   // the Design screen sets _rfai: the reading of Estimation is not its business
  const root = b.closest('.rf'); if (!root || root.dataset.mode === 'free') return;
  const ctx = root._ctx; if (!ctx?.r?.id) return;
  e.stopImmediatePropagation(); e.preventDefault();
  const row = await rfAiRow(ctx.r.id).catch(() => null);
  RF_AI_SEEN = row ? { row, r: ctx.r, rev: ctx.est().inputs?._rframe?.ai_rev } : null;   // taken by the preview window, which opens after its engine check
  b._again = true; try { b.click(); } finally { b._again = false; }
}, true);
