/* RAFCO ERP — the correction loop of a design (Amro, 28 Dec 2026), for every building:
   STAAD's result → RAFCO-Frame's connections → what fails is shown with a proposed change → the engineer accepts it, or edits it first → RAFCO-Frame calculates again on
   those sections → STAAD CHECKS them (kind "check", never a new design, which would choose the old section again) → the same card again until everything passes → the approval, as before.
   Where a proposal comes from, best first:
     1. RAFCO-Frame's own suggestions (result.suggestions)
     2. the width that RAFCO-Frame says a connection needs ("flange at least 150 mm wide needed"): the smallest RAFCO plate pair that gives it
     3. STAAD's proposals for a member that fails; without one, the next thickness
     4. RAFCO-Frame's minimums for one connection (options.editor.connections), only when the engine says that it takes them
     otherwise the engineer changes a part by hand on the same card.
   Rules: a flange width changes only at a splice, so it goes to the whole piece (Amro). Plate pairs and ratios are the RAFCO chart (Plate 7++ Rv02); an existing 125 may stay where only the thickness changes.
   RAFCO-Frame's own frame ratios hold nothing: STAAD is the judge of the frames.
   When RAFCO-Frame changes a section by itself, the difference is shown for acceptance and that model goes to STAAD without another run.
   State: _rframe.fix = { design, n, job, sent, set, was, conns, hist, checked, at, prev }. st_jobs.note_round = { notes: [], lost: [], design, fix: { n, changes, from } }, so the check follows its design as a round of notes does.
   The approval rules stay as they are. No SQL. Loaded after design_show.js. */
'use strict';
const FX_CHART = { 150: [5, 6, 8, 10], 175: [6, 8, 10], 200: [6, 8, 10, 12], 225: [8, 10, 12], 250: [8, 10, 12, 15, 20], 300: [10, 12, 15, 20], 350: [12, 15, 20, 25], 375: [12, 15, 20, 25], 400: [12, 15, 20, 25], 450: [15, 20, 25], 500: [25] };
const FX_W = Object.keys(FX_CHART).map(Number), FX_PLATE = [4, 5, 6, 8, 10, 12, 15, 20, 25], FX_EWC = [150, 250];
const FX_CONN = { plate_t_mm: L('تخانة البليت', 'Plate thickness'), plate_B_mm: L('عرض البليت', 'Plate width'), plate_N_mm: L('طول البليت', 'Plate length'), bolt_d_mm: L('قطر المسمار', 'Bolt diameter'), bolt_n: L('عدد المسامير', 'Number of bolts'), anchor_d_mm: L('قطر الجويط', 'Anchor diameter'), anchor_n: L('عدد الجوايط', 'Number of anchors'), stiffener_t_mm: L('تخانة الستيفنر', 'Stiffener thickness'), weld_mm: L('اللحام', 'Weld'), doubler_t_mm: L('تخانة الدبلر', 'Doubler thickness') };
const fxT = b => FX_CHART[b] || FX_PLATE, fxNum = v => (v !== '' && v != null && isFinite(Number(v)) ? Number(v) : null), fxEq = (a, b) => Math.abs(a - b) < 0.06;
const fxState = ctx => ctx.est().inputs?._rframe?.fix || null;
const fxKeep = (ctx, s) => { const cur = ctx.est(), { fix: _f, ...R } = cur.inputs?._rframe || {}; cur.inputs = { ...(cur.inputs || {}), _rframe: s ? { ...R, fix: s } : R }; ctx.markDirty(); };

// ---------- sections: a row is [x0, x1, b, tf_top, tf_bot, tw, d0, d1]; the end wall column is one row of its own ----------
const fxKey = (k, g, i) => `${k}|${g}|${i}`;
function fxEwc(t) { const m = String(t || '').toLowerCase().match(/^([\d.]+)x([\d.]+)\/([\d.]+)x([\d.]+)\/([\d.]+)x([\d.]+)$/), v = m && m.slice(1).map(Number); return v && v[0] === v[4] ? [0, 0, v[0], v[1], v[5], v[3], v[2], v[2]] : null; }
const fxEwcTxt = r => `${r[2]}x${r[3]}/${r[6]}x${r[5]}/${r[2]}x${r[4]}`;
/** every part of the design: { full, rows: Map(key → row), piece: Map(key → keys of the same piece between splices) }. A hot rolled part is not in rows */
function fxParts(j) {
  const s = j.result?.sections, full = stFull(s, { frames: {}, ewc: '' }), rows = new Map(), piece = new Map();
  for (const [k, gs] of Object.entries(full.frames)) for (const [g, v] of Object.entries(gs)) { if (s.frames[k][g].hot_rolled) continue; let cur = [];
    v.segs.forEach((r, i) => { if (i && v.splices.some(x => Math.abs(Number(x) - r[0]) < 0.02)) cur = []; const id = fxKey(k, g, i); cur.push(id); rows.set(id, r.map(Number)); piece.set(id, cur); }); }
  const e = fxEwc(full.ewc); if (e) { rows.set('ewc||0', e); piece.set('ewc||0', ['ewc||0']); }
  return { full, rows, piece };
}
/** what a changed row breaks, in words. was = the row before: a limit that it broke already is not held against the change */
function fxBad(r, was) {
  const f = v => { const [, , b, t1, t2, tw, d0, d1] = v, hw = Math.max(d0, d1) - t1 - t2, tm = Math.min(t1, t2); return [
    [!FX_CHART[b] || ![t1, t2].every(t => FX_CHART[b].includes(t)), `${b}×${t1}${t1 === t2 ? '' : ` / ${b}×${t2}`}: ${L('مش من ألواح جدول RAFCO', 'not a plate of the RAFCO chart')}`, b === (was || r)[2] && !FX_CHART[b] && [t1, t2].every(t => FX_PLATE.includes(t))],
    [b / tm > 34, `Wf/Tf = ${(b / tm).toFixed(1)} > 34`], [Math.max(t1, t2) / tw > 2.5, `Tf/Tw = ${(Math.max(t1, t2) / tw).toFixed(2)} > 2.5`], [hw / tw > 180, `Hw/Tw = ${(hw / tw).toFixed(0)} > 180`],
    [hw / b > 5, `Hw/Wf = ${(hw / b).toFixed(2)} > 5`], [hw / (tw * tm) > 20, `Hw/(Tw×Tf) = ${(hw / (tw * tm)).toFixed(1)} > 20`]].map(([bad, t, free]) => [bad && !free, t]); };
  const now = f(r), old = was ? f(was) : []; return now.filter(([bad], i) => bad && (i === 0 || !old[i]?.[0])).map(x => x[1]);
}
/** the row at a width of at least b: the thinnest chart plates that are not thinner than now and pass the ratios. null = none */
function fxWide(r, b) {
  for (const w of FX_W.filter(x => x >= b - 0.01 && x >= r[2] - 0.01)) { const t = o => FX_CHART[w].find(x => x >= o - 0.01 && w / x <= 34), a = t(r[3]), c = t(r[4]); if (!a || !c) continue; for (const tw of [r[5], ...FX_PLATE.filter(x => x > r[5])]) { const n = [r[0], r[1], w, a, c, tw, r[6], r[7]]; if (!fxBad(n, r).length) return n; } }
  return null;
}
/** one step stronger at the same width; the next width when there is no thicker plate */
function fxNext(r) { const up = o => fxT(r[2]).find(x => x > o + 0.01), a = up(r[3]), c = up(r[4]); if (a && c) for (const tw of [r[5], ...FX_PLATE.filter(x => x > r[5])]) { const n = [r[0], r[1], r[2], a, c, tw, r[6], r[7]]; if (!fxBad(n, r).length) return n; } return fxWide(r, r[2] + 1); }
const fxKg = r => (r[1] - r[0]) * (r[2] * (r[3] + r[4]) + ((r[6] + r[7]) / 2 - r[3] - r[4]) * r[5]) * 7.85e-3;
const fxLtr = t => `\u2066${t}\u2069`;                                       // figures inside an Arabic sentence keep their order
const fxPlates = r => `${r[2]}×${r[3]} / ${r[5]} / ${r[2]}×${r[4]}`;          // outer flange / web / inner flange, as everywhere on this screen
const fxTitle = p => stPiece(p).replace(/\S+–\S+ m$/, fxLtr);
const fxWhere = id => { const [k, g] = id.split('|'); return k === 'ewc' ? ST_KIND.ewc : `${syKind(k) || k} — ${stGrp(g)}`; };

// ---------- what does not pass, and what is proposed for it ----------
const fxCode = t => String(t ?? '').match(/^\s*(C\d+[a-z]?)\b/i)?.[1]?.toUpperCase() || '';
const fxSaid = (name, t) => { const n = String(name ?? '').trim(), c = fxCode(n); return !!n && (t.includes(n) || (!!c && fxCode(t) === c)); };
/** the parts a sentence of RAFCO-Frame speaks of; empty when it is not plain */
function fxFind(P, text) {
  const t = String(text), has = k => [...P.rows.keys()].some(x => x.startsWith(k + '|')); if (/end ?wall column/i.test(t.replace(/\bat the end ?wall columns?/ig, '')) && !/rafter/i.test(t)) return has('ewc') ? ['ewc||0'] : [];
  const kind = /\bend frames?\b/i.test(t) ? 'end' : /\b(first|last)\b.*\binterior\b/i.test(t) && has('interior_e') ? 'interior_e' : /\b(interior|typical|main) frames?\b/i.test(t) ? 'interior' : '', part = /\brafter\b/i.test(t) ? /^r/ : /\bcolumn\b/i.test(t) ? /^c/ : null;
  return kind && part ? [...P.rows.keys()].filter(x => { const [k, g] = x.split('|'); return k === kind && part.test(g); }) : [];
}
const fxNeed = t => { const m = String(t ?? '').match(/flange[^.;]*?at least (\d+(?:\.\d+)?) ?mm wide/i); return m ? Number(m[1]) : null; };
/** a suggestion of RAFCO-Frame as this card uses it */
function fxTake(P, q) {
  const o = { text: String(q.text || ''), after: fxNum(q.ratio_after), kg: fxNum(q.delta_kg), tried: !!q.tried, edits: {}, q }, m = String(q.change.path).match(/^options\.editor\.frames\.(\w+)\.(\w+)$/), v = q.change.value, segs = m && (Array.isArray(v) ? v : v?.segs);
  if (!m) return { ...o, patch: { path: q.change.path, value: structuredClone(v) } };
  const old = P.full.frames[m[1]]?.[m[2]]; if (!old || !Array.isArray(segs) || !segs.length || !segs.every(r => Array.isArray(r) && r.length === 8 && r.every(x => isFinite(Number(x))))) return null;
  if (segs.length === old.segs.length && segs.every((r, i) => [0, 1, 6, 7].every(n => fxEq(r[n], old.segs[i][n]))) && stKey(v.splices || old.splices) === stKey(old.splices)) { segs.forEach((r, i) => { const id = fxKey(m[1], m[2], i); if (P.rows.has(id) && r.some((x, n) => !fxEq(x, old.segs[i][n]))) o.edits[id] = r.map(Number); }); return o; }
  return { ...o, whole: { k: m[1], g: m[2], v: { splices: [...(v.splices || old.splices)], segs: segs.map(r => r.map(Number)) } } };   // other rows or depths: taken as it is
}
/** the values of a connection that RAFCO-Frame lets us raise */
function fxConn(c) { if (!c?.id) return null; for (const v of Object.values(c)) if (v && typeof v === 'object' && !Array.isArray(v)) { const e = Object.entries(v).filter(([k, x]) => FX_CONN[k] && fxNum(x) != null); if (e.length) return Object.fromEntries(e.map(([k, x]) => [k, Number(x)])); } return null; }
const fxOwnCheck = (row, j) => !!row && row.kind !== 'design' && String(row.rf_job) === String(j.id) && !(row.accepted || []).length;
const fxApplied = (row, j) => !!row?.rf_applied_job && String(row.rf_applied_job) === String(j.id);
const fxNameSame = (a, b) => vwKey(a) === vwKey(b) || (!!fxCode(a) && fxCode(a) === fxCode(b));
/** [{ id, title, ratio, why, hold, by, opts, on }]. hold = it must pass before STAAD's check; by = who found it */
function fxItems(P, j, row, over, conns) {
  const s = j.result?.summary || {}, o = cpOver(s), warn = (Array.isArray(s.warnings) ? s.warnings : []).map(pdText).filter(Boolean), stops = dqStops(j), used = new Set(), said = new Set(), out = [];
  const add = x => { const opts = (x.opts || []).filter(Boolean); out.push({ by: 'frame', hold: true, why: '', ...x, id: String(out.length), opts, at: opts.length ? 0 : -1, on: !!opts.length && x.hold !== false }); };
  const from = st => dqList(st?.suggestions).filter(dqCan).map(q => fxTake(P, q)).filter(Boolean);
  const wide = t => { const need = fxNeed(t); if (!need) return null; const edits = {}; for (const id of fxFind(P, t)) { const r = P.rows.get(id); if (r[2] >= need - 0.01) continue; const n = fxWide(r, need); if (!n) return null; edits[id] = n; } return Object.keys(edits).length ? { text: `${L('فلانجة أعرض', 'A wider flange')}: ${need} mm`, edits } : null; };
  for (const [name, ratio] of o.joints) {
    const st = stops.find(x => !used.has(x) && fxNameSame(x.name || x.stop, name)), ws = warn.filter(t => fxSaid(name, t)); if (st) used.add(st); ws.forEach(t => said.add(t));
    const c = (s.connections || []).find(x => String(x.name) === name), v = conns ? fxConn(c) : null, t = v && Object.keys(v).find(k => /_t_mm$/.test(k));
    add({ title: name, ratio, why: st?.reason || ws[0] || '', opts: [...from(st), wide([name, ...ws].join('. ')), v ? { text: L('وصلة أقوى', 'A stronger connection'), conn: { id: c.id, building: c.building, was: v, v: { ...v, ...(t ? { [t]: FX_PLATE.concat(30, 32, 40).find(x => x > v[t]) || v[t] } : {}) } }, edits: {} } : null] });
  }
  // the other stops of RAFCO-Frame: lines, anchors, bases. A frame that it finds over the limit is STAAD's to judge
  for (const st of stops) { if (used.has(st)) continue; const name = st.name || st.stop || '', frame = /frame|rafter|column/i.test(name) && !CP_PART.test(name); warn.filter(t => fxSaid(name, t)).forEach(t => said.add(t)); add({ title: name, ratio: fxNum(st.ratio), why: st.reason || '', hold: !frame, opts: from(st) }); }
  for (const t of o.other) if (!said.has(t)) add({ title: t, ratio: null, hold: !(/\bGL ?\d+\b.*\b(rafter|column)\b/i.test(t) && !CP_PART.test(t) && fxNeed(t) == null), opts: [wide(t)] });   // "GL 2 rafter 1.001 ... 3D": a frame, so STAAD judges it
  if (fxOwnCheck(row, j) && row.status === 'done') {
    const ps = row.note_round?.fix ? dqList(row.result?.proposals) : [], left = [...over];
    for (const p of ps) { const n = p.new || {}, edits = {}, [b, t1] = n.outer_flange || [], [b2, t2] = n.inner_flange || [];
      for (const [id, r] of P.rows) { const [k, g] = id.split('|'); if (k !== p.frame_kind || (k !== 'ewc' && (g !== p.group || r[0] < p.x0 - 0.006 || r[1] > p.x1 + 0.006)) || b !== b2) continue; edits[id] = [r[0], r[1], b, t1, t2, n.web, r[6], r[7]].map(Number); }
      for (let i = left.length - 1; i >= 0; i--) if ((p.members || []).some(m => String(m) === String(left[i].member))) left.splice(i, 1);
      if (Object.values(edits).some(r => !r.every(isFinite))) continue; add({ by: 'staad', title: fxTitle(p), ratio: fxNum(p.ratio_before), opts: Object.keys(edits).length ? [{ text: L('اقتراح STAAD', 'STAAD’s proposal'), after: fxNum(p.ratio_after), kg: fxNum(p.delta_kg), tried: !!p.verified, edits }] : [] }); }
    const by = new Map(); for (const m of left) { const id = `${m.kind}|${m.group}|${m.x0}|${m.x1}`; if (!(by.get(id)?.ratio >= m.ratio)) by.set(id, m); }
    for (const m of by.values()) { const edits = {}; for (const [id, r] of P.rows) { const [k, g] = id.split('|'); if (k === m.kind && (k === 'ewc' || (g === m.group && r[0] > m.x0 - 0.02 && r[1] < m.x1 + 0.02))) { const n = fxNext(r); if (n) edits[id] = n; } }
      add({ by: 'staad', title: m.kind ? fxTitle({ frame_kind: m.kind, group: m.group, x0: m.x0, x1: m.x1 }) : `${L('عضو', 'Member')} ${m.member}`, ratio: Number(m.ratio), why: [m.clause, m.combo].filter(Boolean).join(' · '), opts: Object.keys(edits).length ? [{ text: L('تخانة أكبر', 'Thicker plates'), edits }] : [] }); }
    for (const x of stOver(row.result?.service)) add({ by: 'staad', title: [stFrame(x), stItem(x)].filter(Boolean).join(' · '), ratio: Number(x.staad) / Number(x.limit), why: `GL ${x.gl}: ${x.staad} mm > ${x.limit} mm` });
  }
  return fxOwnCheck(row, j) && row.status === 'done' ? out.filter(x => x.hold) : out;                    // STAAD has judged the frames of this very model
}

// ---------- the sections that go out ----------
/** { frames, ewc, errors, changes, kg, patches, conns } from what is ticked. The largest wish wins where two items want the same row */
function fxWant(P, items) {
  const rows = new Map(), errors = [], changes = [], patches = [], conns = [], full = structuredClone(P.full); let kg = 0;
  for (const x of items) { if (!x.on || x.at < 0) continue; const o = x.opts[x.at];
    if (o.whole) { const { k, g, v } = o.whole; full.frames[k][g] = structuredClone(v); changes.push(`${fxWhere(fxKey(k, g, 0))}: ${o.text}`); }
    if (o.patch) { patches.push(o.patch); changes.push(`${x.title}: ${o.text || JSON.stringify(o.patch.value)}`); }
    if (o.conn) { const min = Object.fromEntries(Object.entries(o.conn.v).filter(([q, v]) => v !== o.conn.was[q])); if (Object.values(min).some(v => !(v > 0))) errors.push(`${x.title}: ${L('فيه رقم ناقص', 'a figure is missing')}`); else if (Object.keys(min).length) { conns.push({ ...(o.conn.building != null ? { building: o.conn.building } : {}), id: o.conn.id, min }); changes.push(`${x.title}: ${Object.entries(min).map(([q, v]) => `${FX_CONN[q]} ${v}`).join('، ')}`); } }
    for (const [id, r] of Object.entries(o.edits)) { const w = rows.get(id); rows.set(id, w ? w.map((v, n) => (n > 1 && n < 6 ? Math.max(v, r[n]) : v)) : [...r]); } }
  // a width goes to the whole piece between two splices
  for (const id of [...rows.keys()]) { const b = Math.max(...P.piece.get(id).map(q => (rows.get(q) || P.rows.get(q))[2])); if (P.piece.get(id).some(q => rows.has(q) && rows.get(q)[2] !== P.rows.get(q)[2])) for (const q of P.piece.get(id)) { const r = rows.get(q) || P.rows.get(q); if (r[2] === b) continue; const n = fxWide(r, b); if (n && n[2] === b) rows.set(q, n); else errors.push(`${fxWhere(q)}: ${L('مفيش لوح في الجدول بعرض', 'the chart has no plate of width')} ${b}`); } }
  for (const [id, r] of rows) { const was = P.rows.get(id); if (r.every((v, n) => fxEq(v, was[n]))) continue; const [k, g, i] = id.split('|'), at = k === 'ewc' ? '' : ` ${fxLtr(`${r[0]}–${r[1]} m`)}`; for (const t of fxBad(r, was)) errors.push(`${fxWhere(id)}${at}: ${t}`);
    if (k === 'ewc') { if (r[2] < FX_EWC[0] || r[2] > FX_EWC[1]) errors.push(`${fxWhere(id)}: ${L('العرض لازم يكون بين', 'the width must be between')} ${FX_EWC.join('–')}`); full.ewc = fxEwcTxt(r); } else { full.frames[k][g].segs[i] = r; kg += fxKg(r) - fxKg(was); }
    changes.push(`${fxWhere(id)}${at}: ${fxLtr(`${fxPlates(was)} → ${fxPlates(r)}`)}`); }
  for (const [k, gs] of Object.entries(full.frames)) for (const [g, v] of Object.entries(gs)) for (let i = 1; i < v.segs.length; i++) if (!fxEq(v.segs[i - 1][2], v.segs[i][2]) && !v.splices.some(x => Math.abs(Number(x) - v.segs[i][0]) < 0.02)) errors.push(`${fxWhere(fxKey(k, g, i))} ${v.segs[i][0]} m: ${L('عرض الفلانشة اتغير من غير splice', 'the flange width changes without a splice')}`);
  return { frames: full.frames, ewc: full.ewc, errors: [...new Set(errors)], changes, kg, patches, conns };
}
/** the connections already asked for, with the new ones: one entry each, every minimum the larger one */
function fxMerge(old, add) { const m = new Map(), k = c => `${c.building ?? ''}|${c.id}`; for (const c of [...(old || []), ...add]) { const w = m.get(k(c)); if (!w) { m.set(k(c), structuredClone(c)); continue; } for (const [q, v] of Object.entries(c.min)) w.min[q] = typeof v === 'number' && w.min[q] != null ? Math.max(w.min[q], v) : v; } return [...m.values()]; }

// ---------- running ----------
/** the state of this design's loop, or null. A newer STAAD design starts from the beginning */
const fxMine = (ctx, design) => { const F = fxState(ctx); return F && String(F.design ?? '') === String(design ?? '') ? F : null; };
async function fxRun(root, ctx, j, row, W, ap) {
  const design = await nrDesign(ctx, row), held = nrApproved(row), F = fxMine(ctx, design), off = String(j.id).match(/^off:(\d+)$/), form = $('#rf-form', root); let opt = rfExtraOpt(form);
  if (off) { const { data, error } = await S.sb.from('rf_jobs').select('options').eq('id', Number(off[1])).maybeSingle(); if (error) throw error; opt = data?.options || {}; }
  if (held) {
    if (!ap.me) throw new Error(`${L('المبنى معتمد. التعديل عليه بيبعته', 'The building is approved. Changes to it are sent by')}: ${ap.names.join(L(' أو ', ' or '))}`);
    await nrReady(j, row, true);
    if (!await confirmBox(L('المبنى معتمد. لو كمّلت، الاعتماد هيتسحب والرسومات والنوتة هيقفوا لحد اعتماد جديد. مفيش ملف بيتمسح. تكمّل؟', 'The building is approved. Going on withdraws the approval, and its drawings and note stop until a new one. No file is deleted. Go on?'))) return false;
    const { error } = await S.sb.rpc('st_withdraw', { p_job: row.id, p_note: `${L('تصحيح التصميم', 'Design correction')}: ${W.changes.join(' • ')}`.slice(0, 1500) }); if (error) throw error;
  }
  const conns = fxMerge(F?.conns, W.conns), n = (F?.n || 0) + 1, { connections: _c, ...rest } = opt;
  let body = { fields: { ...stFields(ctx, j) }, options: { ...rest, drawings: false, calcnote: true, model3d: false, ifc: false, shop: false, staad: true, staad_code: '2016', ...(rfHas('1.0.9') ? { folder: 'design' } : {}), editor: { mode: 'check', frames: W.frames, ...(W.ewc ? { ewc: W.ewc } : {}), ...dqHold(root, j), ...(conns.length ? { connections: conns } : {}), source: `Design correction ${n}` } } };
  body = dqBody(body, W.patches.map(change => ({ change })));
  const set = {}, was = {}; for (const p of W.patches) if (p.path.startsWith('fields.')) { const k = p.path.slice(7); set[k] = String(p.value); was[k] = String(stFields(ctx, j)?.[k] ?? ''); }
  let res; try { res = await rfPost('/jobs', body); } catch (e) { throw held ? new Error(`${L('الاعتماد اتسحب، بس التعديل ما اتبعتش. جرّب تاني', 'The approval was withdrawn, but the change was not sent. Try again')}: ${errText(e)}`) : e; }
  for (const [k, v] of Object.entries(set)) { const i = $(`[data-rf="${k}"]`, form); if (i) i.value = v; }
  const cur = ctx.est(), R = cur.inputs?._rframe || {}, prev = F ? { ...F, prev: undefined } : null;
  cur.inputs = { ...cur.inputs, _rframe: { ...R, fields: { ...(R.fields || {}), ...body.fields }, job: res.id, st_prev: stPrev(ctx, j, res.id), st_shape: { job: res.id, shape: soShape(root, ctx) }, fix: { design, n, from: row.id, job: res.id, sent: { frames: W.frames, ewc: W.ewc }, set, was, conns, hist: [...(F?.hist || []), W.changes], checked: false, prev, at: new Date().toISOString() }, at: new Date().toISOString() } }; ctx.markDirty();
  root._fx = null; rfPoll(root, ctx, res.id).catch(fail); return true;
}
/** STAAD checks the present sections. Its proposals are only for members that fail */
async function fxCheck(ctx, j, F) {
  ctx._stMore = { options: { propose: true }, note_round: { notes: [], lost: [], design: F.design ?? null, fix: { n: F.n, changes: (F.hist.at(-1) || []).slice(0, 40), from: F.from ?? null } } };
  try { await stSend(ctx, j, 'check', null); } finally { delete ctx._stMore; }
  fxKeep(ctx, { ...F, checked: true });
}
const fxMoved = (root, ctx, j) => { const form = $('#rf-form', root); return !!form && !!$('[data-rf]', form) && (stChanged(rfFields(form), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j)); };
/** The loop accepts its own proposals (Amro, 28 Dec 2026: the program corrects itself and does not come back). It waits for the engineer only when something has no proposal or cannot go out, after FX_SELF.max rounds,
    when the same change would go twice, when the run is more than a day old, or when the building is approved: an approval is never withdrawn without being asked. Every change stays on the list of the card. */
const FX_SELF = { on: true, max: 5 };
const fxFresh = (ctx, F) => Date.now() - new Date(F?.at || ctx.est().inputs?._rframe?.at).getTime() < SO_AGE;
async function fxAuto(root, ctx, j, row, D) {
  const F = D.F, key = `${j.id}|${row?.id}`, hold = D.items.filter(x => x.hold);
  if (!FX_SELF.on || root._fxAuto === key || D.why || D.unsent || D.self.length || root._fxSay || !hold.length || !row || nrApproved(row) || (F?.n || 0) >= FX_SELF.max) return false;
  if (!fxFresh(ctx, F) || hold.some(x => x.at < 0 || !x.on)) return false;
  const W = fxWant(D.P, D.items); if (W.errors.length || !W.changes.length || (F?.hist || []).some(h => stKey(h) === stKey(W.changes))) return false;
  root._fxAuto = key; return fxRun(root, ctx, j, row, W, D.ap);
}
let FX_TAKES = { v: null, on: false };
async function fxTakes() { if (FX_TAKES.v !== RF_FV) { let on = false; try { on = Number((await rfGet('/health'))?.accepts?.['editor.connections']) >= 1; } catch (e) { return false; } FX_TAKES = { v: RF_FV, on }; } return FX_TAKES.on; }

// ---------- the card ----------
const fxR = v => (v == null ? '' : `<span class="pill ${v > 1 ? 'out' : 'in'} ltr">${esc(Number(v).toFixed(v > 1 && v < 1.005 ? 3 : 2))}</span>`);
/** rows that are next to each other in one piece and alike before and after, as one line */
function fxLines(P, edits) {
  const out = []; for (const id of [...P.rows.keys()].filter(q => edits[q])) { const l = out.at(-1), was = P.rows.get(id), r = edits[id], a = l && l.ids.at(-1), [k, g, i] = id.split('|'), near = l && P.piece.get(id).includes(a) && a === fxKey(k, g, i - 1) && [2, 3, 4, 5].every(n => fxEq(was[n], P.rows.get(a)[n]) && fxEq(r[n], edits[a][n])); if (near) l.ids.push(id); else out.push({ ids: [id] }); }
  return out.map(l => ({ ...l, was: P.rows.get(l.ids[0]), r: edits[l.ids[0]], x0: P.rows.get(l.ids[0])[0], x1: P.rows.get(l.ids.at(-1))[1] }));
}
const fxSel = (name, list, v, label) => `<select data-fxs="${name}" aria-label="${esc(label)}" dir="ltr" style="width:auto;min-width:64px">${[...new Set([...list, v])].sort((a, b) => a - b).map(x => `<option ${fxEq(x, v) ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
function fxOptHtml(P, x, o, n) {
  const lines = fxLines(P, o.edits), d = [o.after != null ? `${L('النسبة بعده', 'ratio after')} <bdi dir="ltr">${esc(o.after.toFixed(2))}</bdi>` : '', o.kg ? `<bdi dir="ltr">${o.kg > 0 ? '+' : ''}${esc(fmt(Math.round(o.kg)))} kg</bdi>` : ''].filter(Boolean).join(' · ');
  const pv = o.patch?.value, pf = o.patch ? (typeof pv === 'number' ? [['', pv]] : pv && typeof pv === 'object' && !Array.isArray(pv) ? Object.entries(pv).filter(([, v]) => typeof v === 'number' || typeof v === 'string') : []) : [];
  return `${o.hand ? '' : `<bdi dir="auto">${esc(o.text)}</bdi>${d ? ` · ${d}` : ''}`}${o.q ? dqPipe(o.q) : ''}
    ${lines.map((l, i) => `<div class="fx-l" data-fxl="${x.id}:${n}:${i}" style="margin-top:8px"><div><b>${esc(fxWhere(l.ids[0]))}</b>${l.x1 ? ` <bdi dir="ltr">${esc(l.x0)}–${esc(l.x1)} m</bdi>` : ''} <span class="muted">${L('دلوقتي', 'now')} <bdi dir="ltr">${esc(fxPlates(l.was))}</bdi></span></div>
      <div style="display:flex;gap:6px 14px;flex-wrap:wrap;margin-top:4px">${[['2', L('عرض الفلانجة', 'Flange width'), l.ids[0].startsWith('ewc') ? FX_W.filter(w => w <= FX_EWC[1]) : FX_W, l.r[2]], ['3', L('تخانة الفلانجة فوق', 'Top flange'), fxT(l.r[2]), l.r[3]], ['4', L('تخانة الفلانجة تحت', 'Bottom flange'), fxT(l.r[2]), l.r[4]], ['5', L('الويب', 'Web'), FX_PLATE, l.r[5]]].map(([q, t, list, v]) => `<label class="muted" style="display:inline-flex;gap:4px;align-items:center">${t} ${fxSel(q, list, v, t)}</label>`).join('')}</div></div>`).join('')}
    ${o.conn ? `<div style="display:flex;gap:6px 14px;flex-wrap:wrap;margin-top:6px">${Object.entries(o.conn.v).map(([q, v]) => `<label class="muted" style="display:inline-flex;gap:4px;align-items:center">${FX_CONN[q]} <input data-fxc="${x.id}:${n}:${q}" type="number" inputmode="decimal" min="${o.conn.was[q]}" value="${v}" dir="ltr" style="width:76px"></label>`).join('')}</div><div class="muted">${L('كل رقم هو أقل قيمة، والتعديل بيشمل كل الفريمات من نفس النوع', 'Each figure is a minimum, and the change covers every frame of this kind')}</div>` : ''}
    ${pf.length ? `<div style="display:flex;gap:6px 14px;flex-wrap:wrap;margin-top:6px">${pf.map(([q, v]) => `<label class="muted" style="display:inline-flex;gap:4px;align-items:center">${esc(FX_CONN[q] || q || L('القيمة', 'Value'))} <input data-fxp="${x.id}:${n}:${esc(q)}" ${typeof v === 'number' ? 'type="number" inputmode="decimal" style="width:84px"' : 'style="width:150px"'} value="${esc(v)}" dir="ltr"></label>`).join('')}</div>` : ''}`;
}
function fxItemHtml(P, x) {
  const o = x.at < 0 ? null : x.opts[x.at];
  return `<div class="fx-i" data-fxi="${x.id}" style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px"><div>${x.opts.length ? `<label><input type="checkbox" data-fxon="${x.id}" ${x.on ? 'checked' : ''}> <b><bdi dir="auto">${esc(x.title)}</bdi></b></label>` : `<b><bdi dir="auto">${esc(x.title)}</bdi></b>`} ${fxR(x.ratio)} ${x.hand ? '' : `<span class="muted">${x.by === 'staad' ? 'STAAD' : 'RAFCO-Frame'}</span>`}</div>
    ${x.why && x.why !== x.title ? `<div class="muted"><bdi dir="auto">${esc(x.why)}</bdi></div>` : ''}${x.hold ? '' : `<div class="muted">${L('حساب RAFCO-Frame للفريمات للمقارنة بس، والحكم فيها لـ STAAD.', 'RAFCO-Frame’s frame figures are only a comparison; STAAD judges the frames.')}</div>`}
    ${o ? `<div style="margin-top:6px">${x.hand ? '' : `<b>${L('المقترح', 'Proposed')}:</b> `}${x.opts.length > 1 ? `<select data-fxat="${x.id}" style="max-width:100%">${x.opts.map((q, i) => `<option value="${i}" ${i === x.at ? 'selected' : ''}>${esc(q.text)}</option>`).join('')}</select>` : ''}${fxOptHtml(P, x, o, x.at)}</div>` : !x.hold ? '' : `<div style="margin-top:4px">${L('مفيش مقترح جاهز. عدّل الجزء المناسب من "عدّل جزء بإيدك" تحت.', 'No ready proposal. Change the right part with "Change a part by hand" below.')}</div>`}</div>`;
}
/** every piece of the building that can be changed by hand */
const fxPieces = P => { const seen = new Set(), all = Object.fromEntries(P.rows); return fxLines(P, all).map(l => { seen.add(l); return l; }); };

function fxDraw(el, root, ctx, j, row, D) {
  const { P, items, ap, F, can, why } = D, n = (F?.n || 0) + 1, hold = items.filter(x => x.hold && !x.hand);
  el.innerHTML = `<h4 style="margin:0">🔧 ${L('تصحيح التصميم', 'Design correction')}${n > 1 && hold.length ? ` · ${L('اللفة', 'round')} ${n}` : ''}</h4>
    ${root._fxSay ? `<div class="msg err" id="fx-say" role="alert">${esc(root._fxSay)}</div>` : ''}
    <div style="margin-top:4px">${hold.length ? `${L('فيه حاجات ما نجحتش، عددها', 'Not passing')}: <b>${hold.length}</b>. ${L('راجع المقترح أو غيّره ووافق، وRAFCO-Frame هيعيد الحساب عليه وبعدها STAAD يفحصه.', 'Check or change the proposal and accept. RAFCO-Frame calculates again on it, and STAAD then checks it.')}` : L('الوصلات ناجحة. فاضل STAAD يفحص القطاعات دي.', 'The connections pass. STAAD must now check these sections.')}</div>
    ${(F?.hist || []).length ? `<details style="margin-top:6px" id="fx-hist"><summary>${L('التعديلات اللي اتعملت', 'Changes made so far')} (${F.hist.length})</summary><ol style="margin:4px 0 0">${F.hist.map(h => `<li>${h.slice(0, 12).map(t => `<div dir="auto">${esc(t)}</div>`).join('')}${h.length > 12 ? '…' : ''}</li>`).join('')}</ol></details>` : ''}
    ${D.self?.length ? `<div class="msg in" id="fx-self" style="margin-top:8px"><b>${L('RAFCO-Frame غيّر القطاعات دي بنفسه', 'RAFCO-Frame changed these sections by itself')}</b><ul style="margin:4px 0 0">${D.self.slice(0, 20).map(t => `<li dir="auto">${esc(t)}</li>`).join('')}</ul></div>` : ''}
    <div id="fx-items">${items.map(x => fxItemHtml(P, x)).join('')}</div>
    ${can ? `<div style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px"><label>${L('عدّل جزء بإيدك', 'Change a part by hand')} <select id="fx-hand" style="max-width:100%"><option value="">${L('اختار الجزء', 'Choose the part')}</option>${fxPieces(P).map(l => `<option value="${l.ids[0]}">${esc(fxWhere(l.ids[0]))}${l.x1 ? ` ${fxLtr(`${l.x0}–${l.x1} m`)}` : ''} ${fxLtr(`(${esc(fxPlates(l.was))})`)}</option>`).join('')}</select></label></div>` : ''}
    <div id="fx-sum" style="margin-top:10px"></div>${why ? `<div class="msg wait" id="fx-why">${esc(why)}</div>` : ''}
    ${can ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="fx-go">✔ ${L('موافق، احسب تاني', 'Accept and calculate again')}</button>${D.send ? `<button class="btn ghost" id="fx-send">${L('ابعت القطاعات دي لفحص STAAD زي ما هي', 'Send these sections to a STAAD check as they are')}</button>` : ''}</div>` : ''}`;
  if (!can) { $$('input,select', $('#fx-items', el)).forEach(i => { i.disabled = true; }); return; }
  const again = () => fxDraw(el, root, ctx, j, row, D), it = id => items.find(x => x.id === id), go = $('#fx-go', el), sum = () => {
    const W = fxWant(P, items); go.disabled = !W.changes.length || W.errors.length > 0; const kg = Math.round(W.kg);
    $('#fx-sum', el).innerHTML = W.errors.length ? `<div class="msg err" id="fx-bad"><b>${L('مش هينفع يتبعت كده', 'It cannot go out like this')}</b><ul style="margin:4px 0 0">${W.errors.slice(0, 8).map(t => `<li dir="auto">${esc(t)}</li>`).join('')}</ul></div>` : W.changes.length ? (kg ? `<span class="muted">${L('فرق الوزن للجزء الواحد في الفريم الواحد', 'Weight change for one of each part in one frame')}: <bdi dir="ltr">${kg > 0 ? '+' : ''}${esc(fmt(kg))} kg</bdi> ${L('تقريباً', 'approximately')}</span>` : '') : `<span class="muted">${L('علّم على مقترح، أو عدّل جزء.', 'Tick a proposal, or change a part.')}</span>`; return W; };
  root._fxSay = ''; sum();
  $$('[data-fxon]', el).forEach(c => { c.onchange = () => { it(c.dataset.fxon).on = c.checked; sum(); }; });
  $$('[data-fxat]', el).forEach(c => { c.onchange = () => { it(c.dataset.fxat).at = Number(c.value); again(); }; });
  $$('[data-fxl]', el).forEach(box => $$('[data-fxs]', box).forEach(s => { s.onchange = () => {
    const [id, a, i] = box.dataset.fxl.split(':').map(String), x = it(id), o = x.opts[a], l = fxLines(P, o.edits)[i], q = Number(s.dataset.fxs), v = Number(s.value); x.on = true;
    if (q === 2) for (const r of P.piece.get(l.ids[0])) { const base = o.edits[r] || P.rows.get(r), was = P.rows.get(r), w = [...base]; w[2] = v; for (const t of [3, 4]) w[t] = fxT(v).includes(w[t]) && v / w[t] <= 34 ? w[t] : fxT(v).find(y => y >= was[t] - 0.01 && v / y <= 34) || fxT(v).at(-1); o.edits[r] = w; }
    else for (const r of l.ids) o.edits[r] = o.edits[r].map((y, m) => (m === q ? v : y));
    o.after = null; o.kg = null; o.tried = false; again(); }; }));
  $$('[data-fxc]', el).forEach(c => { c.onchange = () => { const [id, a, q] = c.dataset.fxc.split(':'), o = it(id).opts[a]; o.conn.v[q] = Number(c.value) >= o.conn.was[q] ? Number(c.value) : NaN; sum(); }; });
  $$('[data-fxp]', el).forEach(c => { c.onchange = () => { const [id, a, q] = c.dataset.fxp.split(':'), o = it(id).opts[a], v = c.type === 'number' ? Number(c.value) : c.value.trim(); if (v === '' || v === 0) return again(); if (q) o.patch.value[q] = v; else o.patch.value = v; o.text = `${o.text.replace(/ ⟵.*$/, '')} ⟵ ${q ? `${q} = ` : ''}${v}`; o.after = null; o.kg = null; again(); }; });
  $('#fx-hand', el).onchange = e => { const l = fxPieces(P).find(q => q.ids[0] === e.target.value); if (!l) return; items.push({ id: 'h' + items.length, title: L('تعديل بإيدك', 'Changed by hand'), ratio: null, why: '', hold: true, hand: true, by: 'hand', at: 0, on: true, opts: [{ hand: true, text: '', edits: Object.fromEntries(l.ids.map(q => [q, [...P.rows.get(q)]])) }] }); again(); };
  go.onclick = async () => { const W = sum(); if (go.disabled) return; try { if (await fxRun(root, ctx, j, row, W, ap)) el.innerHTML = `<b>${L('RAFCO-Frame بيعيد الحساب على التعديل', 'RAFCO-Frame is calculating again with the change')}…</b>`; } catch (e) { root._fxSay = errText(e); again(); } };
  const send = $('#fx-send', el); if (send) send.onclick = async () => { try { if (D.unsent) await fxCheck(ctx, j, F); else await stSend(ctx, j, 'check', null); await stPanel($('#st-box', root) || el.parentElement, root, ctx, j); } catch (e) { root._fxSay = errText(e); again(); } };
}

/** what RAFCO-Frame changed by itself: its own list (result.changes, type "flange_replacement", from 1.0.11.19) with the connection and the ratios, and every other difference from the sections it was given */
function fxSelf(want, j) {
  const got = j.result?.sections || {}, out = [], told = new Set(), sec = a => fxPlates([0, 0, ...a]), key = (k, g, x) => `${k}|${g}|${Number(x).toFixed(2)}`, list = [];
  for (const c of dqList(j.result?.changes)) { if (c.type !== 'flange_replacement' || ![c.section_before, c.section_after].every(a => Array.isArray(a) && a.length === 4)) continue; told.add(key(c.frame, c.group, c.x0));
    const l = list.at(-1), same = l && l.frame === c.frame && l.group === c.group && fxEq(l.x1, c.x0) && stKey([l.section_before, l.section_after, l.connection]) === stKey([c.section_before, c.section_after, c.connection]); if (same) { l.x1 = c.x1; l.kg += Number(c.kg_per_member) || 0; } else list.push({ ...c, kg: Number(c.kg_per_member) || 0 }); }
  for (const c of list) out.push(`${fxWhere(fxKey(c.frame, c.group, 0))} ${fxLtr(`${c.x0}–${c.x1} m`)}: ${fxLtr(`${sec(c.section_before)} → ${sec(c.section_after)}`)}${c.connection_name || c.connection ? L('، عشان ', ', for ') + fxLtr(c.connection_name || c.connection) : ''}${c.ratio_after != null ? ` ${fxLtr(`${dqRatio(c.ratio_before)} → ${dqRatio(c.ratio_after)}`)}` : ''}${c.kg ? `${L('، ', ', ')}${fxLtr(`${c.kg > 0 ? '+' : ''}${fmt(Math.round(c.kg))} kg`)} ${L('للعضو', 'per member')}` : ''}`);
  for (const [k, gs] of Object.entries(want?.frames || {})) for (const [g, v] of Object.entries(gs)) { const n = got.frames?.[k]?.[g]?.segs; if (!Array.isArray(n)) { out.push(`${fxWhere(fxKey(k, g, 0))}: ${L('مش راجع', 'missing')}`); continue; }
    if (n.length !== v.segs.length) { out.push(`${fxWhere(fxKey(k, g, 0))}: ${L('التقسيم اتغير', 'divided differently')}`); continue; }
    v.segs.forEach((r, i) => { if (!told.has(key(k, g, r[0])) && n[i].some((x, m) => Math.abs(Number(x) - Number(r[m])) > (m < 2 ? 0.02 : 0.21))) out.push(`${fxWhere(fxKey(k, g, i))} ${fxLtr(`${r[0]}–${r[1]} m${[0, 1].some(m => Math.abs(Number(n[i][m]) - Number(r[m])) > 0.002) ? ` → ${n[i][0]}–${n[i][1]} m` : ''}`)}: ${fxLtr(`${fxPlates(r)} (${r[6]}/${r[7]}) → ${fxPlates(n[i])} (${n[i][6]}/${n[i][7]})`)}`); }); }
  if (want?.ewc && String(got.ewc || '').toLowerCase() !== String(want.ewc).toLowerCase()) out.push(`${ST_KIND.ewc}: ${fxLtr(`${want.ewc} → ${got.ewc || '—'}`)}`); return out;
}
/** what RAFCO-Frame changed by itself in the model of this check: kept with a round of notes; for a final check, the difference from the sections approved before it */
async function fxOwn(row, j) {
  if (!row || row.kind === 'design' || String(row.rf_job) !== String(j.id)) return [];
  if (row.kind !== 'verify' || !row.parent_id) return Array.isArray(row.note_round?.own) ? row.note_round.own.filter(t => typeof t === 'string') : [];
  if (!stListed(j).size) return [];
  const { data: p, error } = await S.sb.from('st_jobs').select('sections,accepted,result').eq('id', row.parent_id).maybeSingle(); if (error) throw error; if (!p?.sections) return [];
  const ap = stApply(p.sections, p.result?.proposals || [], p.accepted || []); return ap.errors.length ? [] : fxSelf(stFull(p.sections, ap), j);
}
const fxOwnHtml = list => `<details class="msg in" id="fx-own" open><summary><b>${L('RAFCO-Frame ظبط القطاعات دي بنفسه، وSTAAD بيفحصها بعد التعديل', 'RAFCO-Frame adjusted these sections by itself, and STAAD checks them as adjusted')}</b> (${list.length})</summary><ul style="margin:4px 0 0">${list.slice(0, 40).map(t => `<li dir="auto">${esc(t)}</li>`).join('')}</ul></details>`;
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!ctx.design || !box.isConnected || j?.status !== 'done' || !j.result) return;
    try { const row = await stLast(ctx), list = await fxOwn(row, j), h = $('.panel > h4', box); if (list.length && h && box.isConnected && !$('#fx-own', box) && !$('#fx-self', box)) h.insertAdjacentHTML('afterend', fxOwnHtml(list)); } catch (e) { if (!stNet(e)) console.error(e); }
  }; }
/** something STAAD does not judge fails in this run: the engineer decides before it goes to STAAD (design_final_check.js asks) */
const fxHolds = j => { try { return fxItems(fxParts(j), j, null, [], false).some(x => x.hold); } catch (e) { return false; } };
/** the sections that this run was given: the loop's, or STAAD's final ones */
function fxGiven(row, j, F, prev) { if (F && String(F.job) === String(j.id)) return F.sent; if (row?.kind === 'design' && fxApplied(row, j) && prev) { const e = syEditor(prev.result?.sections, syGroups(row)); return e.errors.length ? null : { frames: e.frames, ewc: e.ewc }; } return null; }

async function fxPanel(box, root, ctx, j) {
  const s = j.result.summary, row = await stLast(ctx); if (!box.isConnected) return; const F0 = fxState(ctx), mineF = F0 && String(F0.job) === String(j.id), own = fxOwnCheck(row, j), applied = fxApplied(row, j);
  if (row && ['queued', 'running'].includes(row.status)) return; if (!mineF && !own && !applied) return; if (dqOnly(s) || !(s?.connections || []).length) return;
  if (!own && !applied && row && row.id > (F0.last || F0.from || 0) && row.kind === 'design' && row.id !== F0.design) return;     // a newer STAAD design than the loop's
  const failed = own && ['error', 'cancelled'].includes(row.status), bad = own && row.status === 'done' && row.result?.status !== 'ok'; if (bad) return; if (own && !failed && row.status !== 'done') return;
  const waits = own && row.status === 'done' && row.decision === 'pending' && (row.result?.proposals || []).length > 0; if (waits && !row.note_round?.fix) return;   // the proposals of an ordinary check are approved or sent back first, as before
  const [ap, conns, over, prev, design] = await Promise.all([stApproval(), fxTakes(), own && row.status === 'done' && row.result?.summary?.over_limit > 0 ? stOverList(row).catch(() => []) : [], row?.kind === 'design' && applied && syWrong(row, j).length ? rfGet('/jobs/' + row.rf_job).catch(() => null) : null, mineF ? F0.design : row ? nrDesign(ctx, row) : null]);
  if (!box.isConnected || $('#fx-box', box)) return; const F = fxMine(ctx, design), given = fxGiven(row, j, F, prev), self = own ? [] : fxSelf(given, j); let P; try { P = fxParts(j); } catch (e) { return; }
  const unsent = mineF && !own && !applied, moved = fxMoved(root, ctx, j), list = fxItems(P, j, row, over, conns), hold = list.filter(x => x.hold);
  if (!hold.length && !unsent && !self.length && !(failed && row.note_round?.fix)) { if (own && row.note_round?.fix && stClean(row.result)) fxPass(box, row, F); return; }
  const why = moved ? L('بيانات المبنى اتغيرت بعد التصميم. رجّعها، أو صمّم تاني.', 'The building data changed after the design. Put it back, or design again.') : !ctx.ed ? L('المهندس بتاع التصميم هو اللي بيبعت التعديل.', 'The engineer of this design sends the change.') : nrApproved(row) && !ap.me ? `${L('المبنى معتمد. التعديل عليه بيبعته', 'The building is approved. Changes to it are sent by')}: ${ap.names.join(L(' أو ', ' or '))}` : '';
  const el = document.createElement('div'); el.id = 'fx-box'; el.className = 'panel wide'; el.style.cssText = 'margin:10px 0;border:2px solid #f59e0b';
  // one card, one button: what the older boxes offer for the same thing goes away
  for (const q of ['#dq-box', ...(self.length ? ['#sy-wrong'] : []), ...(unsent ? ['#cx-box', '#st-go', '#sg-box', '#ob-up'] : [])]) $(q, box)?.remove(); const sf = $('#sf-box', box); if (sf) sf.remove();
  if (waits) { const ok = $('#st-ok', box); if (ok) ok.style.display = 'none'; $$('[data-stp]', box).forEach(c => { c.disabled = true; }); }
  const at = $('#cx-box', box) || $('.panel > h4', box); if (!at) return; at.after(el);
  // the check did not finish: the same model again
  if (failed && row.note_round?.fix && !hold.length) { el.innerHTML = `<h4 style="margin:0">🔧 ${L('تصحيح التصميم', 'Design correction')}</h4><div style="margin-top:4px">${L('الوصلات ناجحة بعد التعديل، بس فحص STAAD ما كملش.', 'The connections pass after the change, but the STAAD check did not finish.')}</div>${root._fxSay ? `<div class="msg err">${esc(root._fxSay)}</div>` : ''}${why ? `<div class="msg wait">${esc(why)}</div>` : `<button class="btn" id="fx-send" style="margin-top:8px">${L('ابعت الفحص تاني', 'Send the check again')}</button>`}`; $('#sf-from', box)?.remove(); fxSendBtn(el, box, root, ctx, j, { design, n: row.note_round.fix.n, from: row.note_round.fix.from, job: j.id, hist: [row.note_round.fix.changes || []], ...(F || {}) }); return; }
  // RAFCO-Frame changed a section by itself: accepted as it is, without another run
  if (self.length && !hold.length) {
    const G = { ...(F || {}), design, n: (F?.n || 0) + (mineF ? 0 : 1), from: row?.id ?? null, job: j.id, sent: { frames: P.full.frames, ewc: P.full.ewc }, conns: F?.conns || [], hist: [...(F?.hist || []), self], checked: false, at: new Date().toISOString() };
    if (FX_SELF.on && !why && row && !nrApproved(row) && !root._fxSay && root._fxAuto !== `${j.id}|${row.id}` && G.n <= FX_SELF.max && fxFresh(ctx, F)) {      // its own change goes to STAAD without a press as well; the card lists it
      root._fxAuto = `${j.id}|${row.id}`; let sent = false; try { await fxCheck(ctx, j, G); sent = true; } catch (e) { root._fxSay = errText(e); } if (sent) return stPanel(box, root, ctx, j); }
    el.innerHTML = `<h4 style="margin:0">🔧 ${L('RAFCO-Frame غيّر قطاعات عشان الوصلات تنجح', 'RAFCO-Frame changed sections so that the connections pass')}</h4><ul id="fx-self" style="margin:6px 0">${self.slice(0, 20).map(t => `<li dir="auto">${esc(t)}</li>`).join('')}</ul>${root._fxSay ? `<div class="msg err">${esc(root._fxSay)}</div>` : ''}<div>${L('لو موافق، STAAD يفحص القطاعات دي زي ما هي، من غير حساب جديد.', 'If you accept, STAAD checks these sections as they are, without a new calculation.')}</div>${why ? `<div class="msg wait" id="fx-why">${esc(why)}</div>` : `<button class="btn" id="fx-send" style="margin-top:8px">✔ ${L('موافق، ابعتها لفحص STAAD', 'Accept, send them to a STAAD check')}</button>`}`;
    fxSendBtn(el, box, root, ctx, j, G, nrApproved(row) ? row : null); return; }
  const key = `${j.id}|${row?.id}|${row?.status}|${conns}`; if (root._fx?.key !== key) root._fx = { key, items: list };                // a repaint keeps what the engineer has set
  const D = { P, items: root._fx.items, ap, F, can: !why, why, self, unsent, send: (unsent || !!sf) && !self.length };
  try { if (await fxAuto(root, ctx, j, row, D)) { el.innerHTML = `<h4 style="margin:0">🔧 ${L('تصحيح التصميم', 'Design correction')}</h4><div id="fx-auto">${L('فيه حاجات ما نجحتش، والبرنامج بيصلحها لوحده. RAFCO-Frame بيعيد الحساب، وبعدها STAAD يفحصه.', 'Some items did not pass, and the program is correcting them by itself. RAFCO-Frame calculates again, and STAAD then checks it.')}</div><ul style="margin:6px 0 0">${(fxState(ctx)?.hist.at(-1) || []).slice(0, 12).map(t => `<li dir="auto">${esc(t)}</li>`).join('')}</ul>`; return; } } catch (e) { root._fxSay = errText(e); }
  fxDraw(el, root, ctx, j, row, D);
}
function fxSendBtn(el, box, root, ctx, j, G, held) { root._fxSay = ''; const b = $('#fx-send', el); if (b) b.onclick = async () => { try {
  if (held) { await nrReady(j, held, false); if (!await confirmBox(L('المبنى معتمد. لو كمّلت، الاعتماد هيتسحب لحد اعتماد جديد. تكمّل؟', 'The building is approved. Going on withdraws the approval until a new one. Go on?'))) return; const { error } = await S.sb.rpc('st_withdraw', { p_job: held.id, p_note: `${L('تصحيح التصميم', 'Design correction')}: ${(G.hist.at(-1) || []).join(' • ')}`.slice(0, 1500) }); if (error) throw error; }
  await fxCheck(ctx, j, G); } catch (e) { root._fxSay = errText(e); } await stPanel(box, root, ctx, j); }; }
/** after the last round: what was changed, beside the approval */
function fxPass(box, row, F) { const h = $('#cx-box', box) || $('.panel > h4', box), f = row.note_round.fix, all = F?.hist?.length ? F.hist : [f.changes || []]; if (h) h.insertAdjacentHTML('afterend', `<div class="msg ok" id="fx-ok"><b>✔ ${L('الوصلات والأعضاء ناجحة بعد التصحيح', 'Connections and members pass after the correction')}</b> (${L('عدد اللفات', 'rounds')}: ${esc(f.n)})<details><summary>${L('اللي اتغير', 'What changed')}</summary>${all.flat().slice(0, 40).map(t => `<div dir="auto">${esc(t)}</div>`).join('')}</details></div>`); }

{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    const F = ctx.design && ctx.ed && fxState(ctx);
    if (F && !F.checked && j?.status === 'done' && j.result && String(F.job) === String(j.id) && !root._fxBusy && root._fxTried !== String(j.id)) {                 // the run with the change is ready: it goes to STAAD by itself, once, when nothing holds it
      root._fxBusy = true;
      try { const last = await stLast(ctx); if (String(last?.rf_job) === String(j.id)) fxKeep(ctx, { ...F, checked: true });
        else if (!fxSelf(F.sent, j).length && !(last && ['queued', 'running'].includes(last.status)) && !fxMoved(root, ctx, j) && (j.result.summary?.connections || []).length && !fxHolds(j)) {
          root._fxTried = String(j.id);                                                                                  // refused once: the reason stays on the card with a button
          if (Date.now() - new Date(F.at).getTime() > SO_AGE) throw new Error(L('حساب RAFCO-Frame فات عليه أكتر من يوم، فما اتبعتش لوحده. راجعه وابعته.', 'The RAFCO-Frame run is more than a day old, so it was not sent by itself. Check it and send it.'));
          await fxCheck(ctx, j, F); } }
      catch (e) { root._fxSay = errText(e); } finally { root._fxBusy = false; }
    } else if (F && !F.checked && j && String(F.job) !== String(j.id)) {
      const s = await stFrameState(F.job); if (['error', 'cancelled'].includes(s) || (s === 'gone' && Date.now() - new Date(F.at).getTime() > SO_AGE)) { nrRestore(root, ctx, { set: F.set, was: F.was }); fxKeep(ctx, F.prev || null); root._fxSay = L('RAFCO-Frame ما كملش الحساب على التعديل، والتصميم رجع زي ما كان. جرّب تعديل تاني، أو ابعته مرة كمان.', 'RAFCO-Frame did not finish with the change, and the earlier design is back. Try another change, or send it once more.'); }
    }
    await base(box, root, ctx, j); if (!ctx.design || !box.isConnected || j?.status !== 'done' || !j.result || ctx.est().inputs?._rframe?.mode === 'free' || $('#fx-box', box)) return;
    try { await fxPanel(box, root, ctx, j); } catch (e) { if (stNet(e)) return; console.error(e); if (box.isConnected && !$('#fx-err', box)) $('.panel', box)?.insertAdjacentHTML('afterbegin', `<div class="msg err" id="fx-err">${L('كارت تصحيح التصميم ما اتفتحش', 'The design correction card could not be opened')}: ${esc(errText(e))}</div>`); }
  }; }
// a new full design chooses every section again, so the corrections would be lost: said once, and the second press goes on
{ const base = soStart; soStart = async function (root, ctx) {
    const F = ctx.design && fxState(ctx), R = ctx.est().inputs?._rframe;
    if (F && F.hist?.length && String(R?.job) === String(F.job) && root._fxTwice !== F.job && stDesigns(root._so?.st)) { root._fxTwice = F.job; return soSay(root, `<div class="msg wait" id="fx-twice">${L('المبنى ده عليه تعديلات اتعملت من "تصحيح التصميم". تصميم جديد على STAAD هيختار كل القطاعات من الأول والتعديلات هتضيع. لو عايز كده، دوس الزرار تاني.', 'This building has changes made with "Design correction". A new STAAD design chooses every section again and the changes are lost. If that is what you want, press the button once more.')}</div>`); }
    return base(root, ctx);
  }; }
