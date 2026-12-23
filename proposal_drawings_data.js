/* RAFCO ERP — proposal drawings, part 1: a finished RAFCO-Frame design -> the design data the drawing tool reads
   (form "rafco-design" 0.3). No screen and no server here, so it can be tested by itself.

   pdUnsupported(fields, options)      reasons known before the design runs (building types the drawing tool cannot take yet)
   pdDesign(job, info)                 -> { design } or { why: [reasons] }
   pdNum, pdBays, pdText               small readers for the form values

   RAFCO-Frame gives metres, whole-millimetre plates and OVERALL depths; "top flange" is the outer one for the outside columns,
   the side of the higher grid for an interior column, and the upper one for rafters. Rafters start at their lower end.
   Connection, base and head plates are not in the result: they stay empty and the drawing leaves them out. */
'use strict';

const PD_DEF = { purlin_sp: 1.5, girt_sp: 1.5, flange_brace_every: 2, block_h: 3, cr_level: 7, cr_eout: 0.25, cr_cap: 10, cr_count: 1, DL: 0.2, COLL: 0.15, LR: 0.58, LR_purlin: 1, V: 48, drift: 60, defl_roof: 120, defl_wind: 180 };
const pdText = v => String(v ?? '').trim();
const pdYes = v => /^(yes|true|1)$/i.test(pdText(v));
function pdNum(f, k) { const t = pdText((f || {})[k]), v = Number(t); return t !== '' && isFinite(v) ? v : PD_DEF[k]; }
const pdMm = m => Math.round(Number(m) * 10000) / 10;
/** grid letters: A … Z, AA, AB … */
const pdLetter = i => (i >= 26 ? pdLetter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);

/** what the drawing tool cannot take, seen from the form alone: { ar, en } per reason */
function pdUnsupported(fields, options) {
  const f = fields || {}, o = options || {}, out = [], no = (ar, en) => out.push({ ar, en });
  if (o.free) no('موديل حر', 'free model');
  if (o.mezz) no('ميزانين كمبنى لوحده', 'mezzanine as its own building');
  if ((o.buildings || []).length) no('أكتر من مبنى في نفس التصميم', 'several buildings in one design');
  if (o.optimize || o.alternatives) no('تشغيلة مقارنة بدائل', 'a comparison run');
  if (pdText(f.mezzanine)) no('ميزانين جوه المبنى', 'mezzanine inside the building');
  if (pdText(f.attachments)) no('إضافات على الحيطان (كانوبي / باراپت / لين تو)', 'wall attachments (canopy / parapet / lean-to)');
  if (pdText(f.jack_cols)) no('عمود داخلي متشال (Jack)', 'removed interior column (jack)');
  if (/^portal/i.test(pdText(f.wall_bracing))) no('تربيط Portal في الحيطة', 'portal wall bracing');
  if (/^post/i.test(pdText(f.endwall))) no('واجهة Post and beam', 'post and beam end wall');
  if (/^cap/i.test(pdText(f.int_col_top)) && pdText(f.int_cols)) no('عمود داخلي بـ Cap plate', 'interior column with a cap plate');
  if (/^hot/i.test(pdText(f.member_type))) no('قطاعات Hot rolled', 'hot rolled frame members');
  if (Number(pdText(f.col_struts)) > 0) no('استرات على ارتفاع العمدان', 'struts along the column height');
  if (pdYes(f.crane) && /^separate/i.test(pdText(f.crane_support))) no('أعمدة كرين منفصلة', 'separate crane columns');
  return out;
}

/** "200x8" or "150X5" -> { b, t } */
function pdPlate(t) { const m = /^\s*([\d.]+)\s*x\s*([\d.]+)\s*$/i.exec(t || ''); return m ? { b: +m[1], t: +m[2] } : null; }

/** purlins along one rafter, mm from its low end, as RAFCO-Frame places them (peb_drawings.py, ms_drawings.py): the first at 200, then the spacing, the last not nearer than 150 to the high end */
function pdPurlinLines(L, sp) { return Array.from({ length: Math.floor(L / sp + 1e-9) + 1 }, (_, k) => Math.round(Math.min(200 + k * sp, L - 150) * 10) / 10); }
/** the same as the drawing tool places them from the design data (purlin_s in sheets.py) */
function pdToolLines(L, p) {
  if (p.positions) return p.positions.filter(s => s < L);
  if (!(p.spacing > 0) || p.first == null) return [];
  const o = Array.from({ length: Math.max(0, Math.floor((L - p.first - 100) / p.spacing) + 1) }, (_, i) => p.first + p.spacing * i);
  return p.last_from_end == null ? o : [...o.filter(s => s < L - p.last_from_end - 1), L - p.last_from_end];
}
const pdRafterL = frame => frame.rafters.map(r => Math.hypot(r.end[0] - r.start[0], r.end[1] - r.start[1]));
/** purlins the tool will draw exactly where RAFCO-Frame counted them, or null. lens: the rafters of one frame, lines: the total in the quantities */
function pdPurlins(section, sp, lens, lines) {
  const want = lens.map(L => pdPurlinLines(L, sp)), base = { section, spacing: sp, first: 200, lines };
  if (!(sp > 0) || want.reduce((n, w) => n + w.length, 0) !== lines) return null;
  const exact = p => lens.every((L, i) => { const o = pdToolLines(L, p); return o.length === want[i].length && o.every((s, k) => Math.abs(s - want[i][k]) < 2); });
  return [{ ...base, last_from_end: 150 }, { ...base, positions: pdPurlinLines(Math.max(...lens), sp) }].find(exact) || null;
}

/** x of the roof bracing points from RAFCO-Frame 1.0.9 on, the same as in its STAAD model (staad.py): eaves, ridge, the tops of the end wall columns, and no panel over 7.5 m */
function pdRoofPanels(profile, ewc) {
  const out = [profile[0][0]];
  for (let i = 1; i < profile.length; i++) { const a = profile[i - 1][0], b = profile[i][0], pts = [a, ...ewc.filter(x => x > a + 500 && x < b - 500), b].sort((p, q) => p - q);
    for (let k = 1; k < pts.length; k++) { const n = Math.max(1, Math.ceil((pts[k] - pts[k - 1]) / 7500 - 1e-6)); for (let j = 1; j <= n; j++) out.push(Math.round((pts[k - 1] + (pts[k] - pts[k - 1]) * j / n) * 10) / 10); } }
  return out;
}
/** levels between the crosses of the side wall bracing, or null when they do not give the number of crosses in the quantities. crosses: in one braced bay, both walls together */
function pdWallTiers(crosses, heights, first, step, every) {
  const count = lv => heights.reduce((n, h) => n + 1 + lv.filter(z => z < h - 1).length, 0), all = [];
  if (count([]) === crosses) return [];
  for (let k = every, z; (z = first + (k - 1) * step) < Math.max(...heights) - 1; k += every) all.push(z);
  // a level close under the eave may have no cross of its own above it
  return [all, all.filter(z => z < Math.max(...heights) - 1000)].find(lv => count(lv) === crosses) || null;
}

/** the level of the crane bracket (the seat of the runway beam), mm, or null when it is not certain. Up to RAFCO-Frame 1.0.9 cr_level is that seat.
    From 1.0.10 cr_level_ref can make it the rail level, and the result gives both levels (crane_levels, m, one entry for a building). */
function pdCraneSeat(f, levels) {
  const typed = pdNum(f, 'cr_level'), near = (a, b) => a != null && a !== '' && Math.abs(Number(a) - b) < 0.006, list = [].concat(levels || []), ref = pdText(f.cr_level_ref).toLowerCase();
  if (!list.length) return ref === '' || ref === 'seat' ? pdMm(typed) : null;
  const c = list[0], by = pdText(c.ref).toLowerCase() || ref || 'seat', seat = Number(c.seat);
  // the level that was typed must stand in the result too: a result of another form, or in another unit, is not used
  if (list.length > 1 || !['rail', 'seat'].includes(by) || (ref && ref !== by) || !near(c[by], typed) || !(seat > 0) || (by === 'rail' && seat >= Number(c.rail))) return null;
  return pdMm(seat);
}

/** what RAFCO-Frame's own result says is not right, as open points of the design. The drawing program lists them with its own check, so they also hold the client copy.
    Needed because its results up to 1.0.9 bring no connections and bases that the drawing program could check itself. */
function pdIssues(s) {
  const t = (s.warnings || []).map(pdText).filter(Boolean), over = v => Number(v) > 1, has = n => t.some(x => x.includes(n));
  for (const c of s.connections || []) if (over(c.ur) && !has(c.name)) t.push(`${c.name}: ratio ${Number(c.ur).toFixed(2)}, fails`);
  if (over((s.ewc || {}).uc) && !has('nd wall column')) t.push(`end wall columns: ratio ${Number(s.ewc.uc).toFixed(2)}, fails`);
  if (over((s.crane_support || {}).ur)) t.push(`crane support: ratio ${Number(s.crane_support.ur).toFixed(2)}, fails`);
  for (const F of (s.foundations || {}).types || []) { const u = Math.max(Number(F.ur_soil) || 0, Number(F.ur_concrete) || 0); if (over(u)) t.push(`foundation ${F.mark}: ratio ${u.toFixed(2)}, fails`); }
  for (const [k, v] of Object.entries(s.serviceability || {})) for (const [n, u] of Object.entries(v || {})) if (over(u)) t.push(`${k} frame, ${n}: ratio ${Number(u).toFixed(2)} of its limit, fails`);
  if (s.ok === false && !t.length) t.push('the design needs the review of an engineer');
  return t.map((text, i) => ({ id: 'RF-' + (i + 1), severity: 'blocking', ref: 'rafco-frame', text, found_by: 'source', resolved_by: null, resolved_at: null }));
}

function pdDesign(job, info) {
  const res = (job && job.result) || {}, s = res.summary || {}, g = s.geometry || {}, S = res.sections, f = { ...(info.fields || {}), ...(job.fields || {}) };
  const why = pdUnsupported(f, job.options), no = (ar, en) => why.push({ ar, en });
  if ((res.buildings || []).length > 1 || Number(s.n_buildings) > 1) { no('أكتر من مبنى في نفس التصميم', 'several buildings in one design'); return { why }; }
  if (!S || !S.frames || !S.frames.interior || !S.frames.end || !(g.bays || []).length) { no('التصميم مفيهوش القطاعات النهائية (محتاج RAFCO-Frame 1.0.8 أو أحدث)', 'the design has no final sections (needs RAFCO-Frame 1.0.8 or later)'); return { why }; }
  const kinds = Object.keys(S.frames), odd = kinds.filter(k => !['interior', 'end', 'interior_e'].includes(k));
  if (odd.length || s.jack) no('عمود داخلي متشال (Jack)', 'removed interior column (jack)');
  if (s.mezzanine) no('ميزانين جوه المبنى', 'mezzanine inside the building');
  if (s.attachments && [].concat(s.attachments.items || s.attachments).length) no('إضافات على الحيطان', 'wall attachments');
  if (s.wall_bracing && s.wall_bracing.system && s.wall_bracing.system !== 'x') no('تربيط Portal في الحيطة', 'portal wall bracing');
  if (kinds.some(k => Object.values(S.frames[k]).some(m => m.hot_rolled))) no('قطاعات Hot rolled', 'hot rolled frame members');
  if (s.crane_support && s.crane_support.system === 'separate') no('أعمدة كرين منفصلة', 'separate crane columns');
  const ew = (S.ewc || (s.ewc || {}).label || '').split('/').map(pdPlate);
  if ((g.ewc || []).length && (ew.length !== 3 || ew.some(p => !p))) no('قطاع عمود الواجهة مش مقروء', 'the end wall column section cannot be read');
  if (why.length) return { why: why.filter((w, i) => why.findIndex(x => x.en === w.en) === i) };

  // ---- grids and roof line
  const W = pdMm(g.span), eave = pdMm(g.eave), sl = Number(g.slope), y = [0]; g.bays.forEach(b => y.push(Math.round((y[y.length - 1] + Number(b) * 1000) * 10) / 10));
  const nb = g.bays.length, F0 = S.frames.interior, nc = Object.keys(F0).filter(k => /^c\d+$/.test(k)).length;
  const lenOf = k => (F0[k] ? F0[k].L : null), mono = nc ? Math.abs(lenOf('c0') - lenOf('c' + (nc - 1))) > 0.05 : !!F0.colH;
  const lowRight = mono && (nc ? lenOf('c0') > lenOf('c' + (nc - 1)) : /^r/i.test(pdText(f.low_side)));
  const roof = x => Math.round((eave + sl * (mono ? (lowRight ? W - x : x) : Math.min(x, W - x))) * 10) / 10;
  const ridge = mono ? Math.round((eave + sl * W) * 10) / 10 : roof(W / 2);
  const profile = mono ? [[0, roof(0)], [W, roof(W)]] : [[0, eave], [W / 2, ridge], [W, eave]];
  const mainX = [0, ...(nc ? pdInterior(f.int_cols, g.span, nc - 2).map(pdMm) : []), W];
  if (nc && mainX.length !== nc) return { why: [{ ar: 'أماكن الأعمدة الداخلية مش مقروءة', en: 'the interior column positions cannot be read' }] };
  // the length of every interior column is the roof level above it: a wrong position shows here
  if (nc && mainX.some((x, i) => Math.abs(roof(x) - F0['c' + i].L * 1000) > 15)) return { why: [{ ar: 'أماكن الأعمدة الداخلية مش راكبة على أطوال الأعمدة', en: 'the interior column positions do not match the column lengths' }] };
  const ewX = (g.ewc || []).map(pdMm).filter(x => !mainX.some(m => Math.abs(m - x) < 50));
  const xs = [...mainX, ...ewX].sort((a, b) => a - b), gx = x => pdLetter(xs.indexOf(x)), gl = y.map((_, i) => String(i + 1));

  // ---- frames
  const src = 'RF', uc = pdRatios(s.members);
  const segs = (m, L, r) => m.segs.map((q, i) => { const last = i === m.segs.length - 1;
    return { from_mm: pdMm(q[0]), to_mm: last ? L : pdMm(q[1]), outer_flange: { b: q[2], t: q[3] }, inner_flange: { b: q[2], t: q[4] }, web_t: q[5], depth_start: q[6], depth_end: q[7],
      ratio: r && r.length === m.segs.length ? r[i] : null, ratio_source: r && r.length === m.segs.length ? src : null }; });
  const frame = (kind, id, title, grids) => {
    const G = S.frames[kind], U = uc[kind.toUpperCase()] || uc[kind === 'interior' ? 'MAIN' : ''] || [], keys = nc ? null : ['col', ...(mono ? ['colH'] : []), 'raf'];
    const order = nc ? [...mainX.map((_, i) => 'c' + i), ...Object.keys(G).filter(k => /^r\d+$/.test(k)).sort((a, b) => a.slice(1) - b.slice(1))] : keys;
    const ratio = k => (U.length === order.length ? U[order.indexOf(k)] : null);
    const colKey = i => nc ? 'c' + i : !mono ? 'col' : ((i === 0) === !lowRight ? 'col' : 'colH');
    const columns = mainX.map((x, i) => { const k = colKey(i), z = roof(x), out = i === 0 ? 'left' : 'right', side = i === 0 ? 'left' : i === mainX.length - 1 ? 'right' : 'center';
      return { id: 'COL-' + gx(x), grid: gx(x), x, align: side, outer_side: out, z_base: 0, z_top: z, base: null, segments: segs(G[k], z, ratio(k)) }; });
    // rafters: straight pieces between columns and the ridge, each from its lower end
    const cut = [...new Set(mono ? mainX : [...mainX, W / 2])].sort((a, b) => a - b), pc = cut.slice(1).map((b, i) => [cut[i], b]);
    const rafters = pc.map(([a, b], i) => { const up = roof(a) <= roof(b) + 0.01, p = up ? a : b, q = up ? b : a, k = nc ? 'r' + i : 'raf', L = Math.round(Math.hypot(q - p, roof(q) - roof(p)) * 10) / 10;
      return { id: 'R' + (i + 1), column: mainX.includes(p) ? 'COL-' + gx(p) : null, start: [p, roof(p)], end: [q, roof(q)], start_connection: null, end_connection: null, segments: segs(G[k], L, ratio(k)) }; });
    return { id, title, grids, base: /^fix/i.test(pdText(g.base)) ? 'fixed' : 'pinned', columns, rafters,
      end_wall_columns: kind !== 'end' ? [] : ewX.map(x => ({ id: 'EWC-' + gx(x), grid: gx(x), x, section: { outer_flange: ew[0], web: [ew[1].b, ew[1].t], web_basis: 'overall', inner_flange: ew[2] }, top: 'pinned', bottom: 'pinned',
        base: null, head_connection: null, ratio: (s.ewc || {}).uc ?? null, ratio_source: (s.ewc || {}).uc != null ? src : null })),
      flange_braces: null, weight_kg: null };
  };
  const kindAt = i => (S.line_kinds || {})[String(i + 1)] || (i === 0 || i === nb ? 'end' : 'interior'), at = k => gl.filter((_, i) => kindAt(i) === k);
  const frames = [['interior', 'TYPICAL RIGID FRAME'], ['interior_e', 'RIGID FRAME BESIDE THE END BAYS'], ['end', 'END RIGID FRAME']].filter(([k]) => S.frames[k] && at(k).length).map(([k, t], i) => frame(k, 'F' + (i + 1), t, at(k)));
  if (frames.some(F => F.rafters.some(r => !r.segments.length)) || frames.some(F => [...F.columns, ...F.rafters].some(m => { const L = m.z_top ?? Math.hypot(m.end[0] - m.start[0], m.end[1] - m.start[1]), e = m.segments; return Math.abs((e.length > 1 ? e[e.length - 1].from_mm : 0) - L) < 50 || L <= 0; })))
    return { why: [{ ar: 'أطوال القطاعات مش راكبة على المبنى', en: 'the section lengths do not match the building' }] };

  // ---- bracing, purlins, girts
  const sec = s.secondary || {}, qty = t => (s.quantities || []).find(q => String(q.item).startsWith(t)), rod = t => { const m = /ROD\s*([\d.]+)/i.exec(t || ''); return m ? 'ROD ' + m[1] : null; };
  const bb = pdText(f.braced_bays), list = bb && !/^auto$/i.test(bb) ? bb.split(/[,\s]+/).map(Number).filter(n => n >= 1 && n <= nb).map(n => n - 1) : [0, Math.floor(nb / 2), nb - 1];
  const bays = [...new Set(list)].sort((a, b) => a - b).map(i => [gl[i], gl[i + 1]]), sides = [gx(0), gx(W)];
  const blk = pdYes(f.block) ? pdMm(pdNum(f, 'block_h')) : null, gsp = pdMm(pdNum(f, 'girt_sp')), g0 = blk || gsp, hiEave = Math.max(roof(0), roof(W));
  const zGirt = (sec['Wall girt'] || '').split(' ')[0], hasGirt = /^[ZC]\d/i.test(zGirt) && !!qty('Side wall girts'), lines = hasGirt ? Math.max(0, Math.ceil((hiEave - 300 - g0) / gsp - 1e-9)) : 0;
  const zPur = (sec['Roof purlin'] || '').split(' ')[0], nPur = parseInt((qty('Roof purlins') || {}).qty, 10), ev = /Z\S+/.exec(sec['Eave strut'] || ''), sag = qty('Sag rods');
  // a client set does not say that purlins are missing, so nothing is drawn unless every line is certain
  const purlins = /^[ZC]\d/i.test(zPur) ? pdPurlins(zPur, pdMm(pdNum(f, 'purlin_sp')), pdRafterL(frames[0]), nPur) : null;
  if (!purlins) return { why: [{ ar: 'أماكن البيرلينات مش راكبة على عددها في التصميم', en: 'the purlin positions do not match their number in the design' }] };
  const secondary = { purlins,
    eave_purlin: ev ? { section: ev[0], ratio: null } : null,
    girts: hasGirt ? { section: zGirt, spacing: gsp, first_level: g0, lines_per_side: lines, cross_grids: sides, end_walls: true } : null,
    sag_rods: sag ? { section: (rod(sag.section) || String(sag.section)).replace(/^ROD\s*(?=\d)/i, '') + ' mm', position: 'mid bay', roof: true, side_walls: /side walls/i.test(sag.qty) } : null };
  // crosses in one braced bay, from the rods in the quantities (2 rods in a cross)
  const perBay = item => { const q = qty(item); return q ? parseInt(q.qty, 10) / (2 * bays.length) || -1 : 0; }, nRoof = perBay('Roof X-bracing'), nWall = perBay('Wall X-bracing');
  // RAFCO-Frame 1.0.8 has 4 equal roof panels and one cross in the height of a wall; 1.0.9 follows its STAAD model. An old result has no version of its own.
  const v = /^(\d+)\.(\d+)\.(\d+)/.exec(res.version || ''), as109 = v ? v[1] * 1e6 + v[2] * 1e3 + +v[3] >= 1000009 : !!res.design_json || nWall > 2 || nRoof !== 4;
  const panelX = as109 ? pdRoofPanels(profile, (g.ewc || []).map(pdMm)) : [0, 1, 2, 3, 4].map(i => Math.round(W * i / 4 * 10) / 10), tiers = pdWallTiers(nWall, [roof(0), roof(W)], g0, gsp, pdNum(f, 'flange_brace_every'));
  const roofRod = rod(sec['Roof bracing']), wallRod = rod(sec['Wall bracing']);
  if (((roofRod || nRoof) && panelX.length - 1 !== nRoof) || ((wallRod || nWall) && !tiers)) return { why: [{ ar: 'أماكن التربيط مش راكبة على عدد الأسياخ في التصميم', en: 'the bracing positions do not match the number of rods in the design' }] };

  // ---- openings: u runs from grid 1 on the side walls and from the first side wall on the end walls
  const OT = { door: 'door', rollup: 'roller door', win: 'window', open: 'open' }, sized = ((s.openings || {}).items) || [];
  const ops = ((job.options || {}).openings || info.openings || []).filter(o => Number(o.w) > 0 && Number(o.h) > 0 && /^(0:)?[SE][12]$/.test(String(o.wall || '0:S1'))).map((o, i) => {
    const w = String(o.wall || '0:S1').slice(-2), t = OT[o.type] ? o.type : /^w/i.test(o.type || '') ? 'win' : 'door', z = sized[i] && sized[i].wall === w ? sized[i] : {};
    return { id: z.tag || 'O' + (i + 1), wall: w[0] === 'S' ? 'side' : 'end', grid: w === 'S1' ? sides[0] : w === 'S2' ? sides[1] : w === 'E1' ? gl[0] : gl[nb], at: pdMm(o.u || 0), width: pdMm(o.w), sill: pdMm(o.sill || 0), head: pdMm(Number(o.sill || 0) + Number(o.h)),
      type: OT[t], jamb: z.jamb || null, header: z.header || null, ...(z.sill ? { sill_section: z.sill } : {}) }; });

  // ---- crane
  const cranes = [], cs = s.crane_support || {}, rw = /T\s*([\d.]+X[\d.]+)\s*\/\s*W\s*([\d.]+)X([\d.]+)\s*\/\s*B\s*([\d.]+X[\d.]+)/i.exec(sec['Runway beam'] || '');
  if (g.crane) {
    if (!rw) return { why: [{ ar: 'قطاع كمرة الكرين مش مقروء', en: 'the runway beam section cannot be read' }] };
    const top = pdPlate(rw[1]), bot = pdPlate(rw[4]), seat = pdCraneSeat(f, res.crane_levels), depth = +rw[2] + top.t + bot.t, d = /bracket\s*([\d.]+)x([\d.]+)\s*\/\s*([\d.]+)x([\d.]+)/i.exec(cs.desc || ''), step = /\+(\d+)\s*mm/.exec(cs.desc || '');
    if (seat == null) return { why: [{ ar: 'منسوب براكيت الكرين مش مؤكد في نتيجة التصميم', en: 'the level of the crane bracket is not certain in the result' }] };
    const al = pdText(f.cr_aisles), pick = al && !/^all$/i.test(al) ? al.split(/[,\s]+/).map(Number) : null;
    mainX.slice(1).forEach((x, i) => { if (pick && !pick.includes(i + 1)) return;
      cranes.push({ cross_grids: [gx(mainX[i]), gx(x)], capacity_t: Number(g.crane), cranes: pdNum(f, 'cr_count'), runway_top_level: seat + depth, seat_level: seat, offset: step ? +step[1] : pdMm(pdNum(f, 'cr_eout')),
        ...(d ? { bracket: { section: cs.desc, h: +d[3], h_end: +d[3] } } : {}), runway: { top_flange: top, web: [+rw[2], +rw[3]], web_basis: 'clear', bottom_flange: bot } }); });
  }

  const p = info.project || {}, clad = k => pdText(f[k]) || null, open = /^open/i.test(pdText(f.enclosure));
  const design = {
    schema: 'rafco-design', schema_version: '0.3', units: { length: 'mm', level: 'mm', force: 'kN', moment: 'kN.m', weight: 'kg', area_load: 'kN/m2' },
    project: { job_no: pdText(p.job_no) || pdText(f.job) || '-', name: pdText(p.name) || pdText(f.name) || '-', building: pdText(p.building) || pdText(f.building) || '-', client: pdText(p.client) || pdText(f.client) || null, location: pdText(f.location) || null },
    revision: { no: pdText(f.rev) || '00', date: info.date, source: { program: 'RAFCO-Frame', version: info.version || null, files: [] }, transcription: null },
    ratio_sources: [{ id: src, program: 'RAFCO-Frame', version: info.version || null, ref: info.job_ref ? 'design ' + info.job_ref : null, at: null }],
    approval: { status: 'not_approved', by: null, role: null, at: null, scope: null, record: null, content_sha256: null },
    codes: { loads: 'SBC 301-2018 / ASCE 7-16', steel: 'AISC 360-16 LRFD', cold_formed: 'AISI S100', welding: 'AWS D1.1' },
    materials: { built_up: pdText(f.bu_grade) || 'A572 Gr.50', plates: pdText(f.bu_grade) || 'A572 Gr.50', cold_formed: 'Fy 345 galvanized', rods: 'A36 / S275', bolts: 'A325' },
    loads: { dead: pdNum(f, 'DL'), collateral: pdNum(f, 'COLL'), roof_live: pdNum(f, 'LR'), roof_live_purlins: pdNum(f, 'LR_purlin'), wind: { V: pdNum(f, 'V'), exposure: pdText(f.exposure) || 'C', Kzt: 1, Kd: 0.85, GCpi: open ? 0 : (s.openings || {}).GCpi ?? (/^part/i.test(pdText(f.enclosure)) ? 0.55 : 0.18), ...(Number(s.qh) > 0 ? { qh: s.qh } : {}) },
      limits: { sway: 'H/' + pdNum(f, 'drift'), rafter: 'L/' + pdNum(f, 'defl_roof') + ' (live), L/' + pdNum(f, 'defl_wind') + ' (wind)' } },
    geometry: { long_grids: gl.map((name, i) => ({ name, y: y[i] })), cross_grids: xs.map(x => ({ name: gx(x), x })), frame_grids: mainX.map(gx), length: y[nb], width: W, eave, ridge, slope: '1:' + Math.round(100 / sl) / 100, roof_profile: profile, valleys: [], block_wall_height: blk, openings: ops.length ? ops : null },
    frames,
    bracing: { roof: roofRod ? { type: 'X', section: roofRod, bays, panel_x: panelX, ratio: null, forces: null } : null, wall: wallRod ? { type: 'X', section: wallRod, bays, cross_grids: sides, ...(tiers.length ? { tier_levels: tiers } : {}), ratio: null, forces: null } : null, struts: null },
    secondary, cladding: { roof: clad('roof') || 'sandwich panel 75 mm', wall: open || !hasGirt ? null : clad('wall') || 'sandwich panel 75 mm' },
    cranes, connections: [], bases: [], reactions: null, weights: null, issues: pdIssues(s),
    missing: [{ path: 'connections', why: 'not part of a proposal' }, { path: 'bases', why: 'not part of a proposal' }],
  };
  return { design };
}

/** interior column positions in metres: "12", "8, 16" from grid A, or spans "15.75+13.75" */
function pdInterior(v, span, n) {
  const t = pdText(v).replace(/[،;]/g, ',').replace(/(\d)\s*(m|م)(?=\s*(,|\+|$))/gi, '$1'); if (!t || n < 1) return [];
  if (t.includes('+') || t.includes('@')) { const p = []; for (const q of t.split('+')) { const m = /^\s*(\d+)\s*@\s*([\d.]+)\s*$/.exec(q); if (m) for (let i = 0; i < +m[1]; i++) p.push(+m[2]); else p.push(Number(q)); }
    let x = 0; return p.slice(0, -1).map(q => (x += q)); }
  return t.split(/[,\s]+/).filter(Boolean).map(Number).filter(x => x > 0 && x < Number(span)).sort((a, b) => a - b);
}

/** use ratios per frame title, one list per member in the order the engine writes them */
function pdRatios(members) {
  const out = {}; for (const m of members || []) { const F = out[m.frame] = out[m.frame] || new Map(); if (!F.has(m.member)) F.set(m.member, []); F.get(m.member).push(m.uc); }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v.values()]]));
}

/** the drawing data file that RAFCO-Frame 1.0.10 and later writes itself (file kind "design_data"), made ready for a proposal:
    names come from the ERP, it is never approved, and what the drawing tool needs but the file does not hold is taken from our own reading (own = pdDesign of the same job). */
function pdFromFile(file, own, info) {
  if (!file || file.schema !== 'rafco-design' || !(file.frames || []).length) throw new Error('design_data');
  const d = structuredClone(file), p = info.project || {}, fill = (to, from) => { if (to && from) for (const [k, v] of Object.entries(from)) if (to[k] === undefined && v !== undefined) to[k] = v; };
  for (const [k, v] of [['job_no', p.job_no], ['name', p.name], ['building', p.building], ['client', p.client]]) if (pdText(v)) d.project[k] = pdText(v);
  d.approval = { status: 'not_approved', by: null, role: null, at: null, scope: null, record: null, content_sha256: null };
  if (own) {
    fill(d.bracing?.roof, { panel_x: own.bracing?.roof?.panel_x }); if (d.bracing?.roof?.type) d.bracing.roof.type = 'X';
    // a file with its bracket at another level is not used
    if ((d.cranes || []).some(c => own.cranes.length && c.seat_level != null && Math.abs(c.seat_level - own.cranes[0].seat_level) > 6)) throw new Error('design_data: crane level');
    if (d.bracing?.wall && own.bracing?.wall) fill(d.bracing.wall, { tier_levels: own.bracing.wall.tier_levels });
    d.issues = [...(d.issues || []), ...own.issues.filter(i => !(d.issues || []).some(q => q.text === i.text))];
    // purlins: the file is used as it is when it gives the lines it counts itself; otherwise our own positions, checked against the quantities
    const pu = d.secondary?.purlins, mine = own.secondary?.purlins, n = p => pdRafterL(d.frames.find(F => F.rafters.length) || { rafters: [] }).reduce((k, L) => k + pdToolLines(L, p).length, 0);
    if (pu && ((pu.last_from_end == null && !pu.positions) || (pu.lines && n(pu) !== pu.lines))) { delete pu.last_from_end; delete pu.positions; for (const k of ['spacing', 'first', 'last_from_end', 'positions', 'lines']) if (mine?.[k] !== undefined) pu[k] = mine[k]; }
    fill(d.secondary?.girts, { first_level: own.secondary?.girts?.first_level, lines_per_side: own.secondary?.girts?.lines_per_side });
  }
  const pu = d.secondary?.purlins; if (!pu || (pu.last_from_end == null && !pu.positions)) throw new Error('design_data: purlin positions');
  return d;
}
