/* RAFCO ERP — proposal drawings, part 1: a finished RAFCO-Frame design -> the design data the drawing tool reads
   (form "rafco-design" 0.3). No screen and no server here, so it can be tested by itself.

   pdUnsupported(fields, options, design, tool)   reasons known before the design runs (building types the drawing tool cannot take yet)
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

/** the attachments of the form (a table, or text with one row per ";", as RAFCO-Frame reads them): [{ type, end }], type null when it is not known. null = the form cannot be read */
const PD_ATT = [['canopy', /^(canop|مظلة|كانوبي)/i], ['parapet', /^(parapet|بارا[بپ]ي?ت|دروة)/i], ['fascia', /^(fascia|فاشيا)/i], ['leanto', /^(lean|لين)/i]];
function pdAttRows(v) {
  const t = pdText(v && typeof v === 'object' ? JSON.stringify(v) : v); if (!t) return [];
  let rows; try { rows = JSON.parse(t); } catch (e) { rows = t.split(/[;\n]+/).map(x => x.trim()).filter(Boolean).map(x => { const w = x.replace(/,/g, ' ').split(/\s+/); return { type: w[0], wall: w.slice(1).find(k => /^(l|left|r|right|front|back)$/i.test(k)) }; }); }
  if (rows && !Array.isArray(rows)) rows = [rows];
  return Array.isArray(rows) ? rows.map(x => ({ type: (PD_ATT.find(([, re]) => re.test(pdText(x?.type))) || [null])[0], end: /^(f|front|b0|back|rear|end|endwall)$/i.test(pdText(x?.wall || x?.side)) })) : null;
}

// Buildings side by side in one set, by AUTOCAD's measurements of 24 Dec 2026. Six can pass the 50 MB that the storage takes for one file (the full set), and both sets are always ordered.
// The key plan worked for 290 m across the buildings and stopped the tool at 318 m; the version after 696d73351bdd takes 1500 m.
const PD_MAX = 5, PD_WIDE = 290, PD_WIDE_3 = 1500;
/** spans in metres of all buildings of the set; gives the reasons why it cannot be drawn */
const pdSetLimit = (spans, tool) => { const wide = pdToolNew3(tool) ? PD_WIDE_3 : PD_WIDE, w = Math.round(spans.reduce((a, v) => a + (Number(v) || 0), 0) * 10) / 10; return [
  ...(spans.length > PD_MAX ? [{ ar: `${spans.length} مباني في نفس التصميم، وأقصى عدد في مجموعة رسومات واحدة ${PD_MAX}. قسّمهم على أكتر من تصميم`, en: `${spans.length} buildings in one design, and one set of drawings takes ${PD_MAX} at most: divide them over more designs` }] : []),
  ...(w > wide ? [{ ar: `عرض المباني مع بعض ${w} متر، وأقصى عرض للوحة الموقع ${wide} متر. قسّمهم على أكتر من تصميم`, en: `the buildings are ${w} m wide together, and the key plan takes ${wide} m at most: divide them over more designs` }] : [])]; };
const PD_POST = { ar: 'واجهة Post and beam (نسخة العميل بترسم أعمدة الأركان مسلوبة، وهي مستقيمة)', en: 'post and beam end wall (the client set draws tapered corner posts, and these are straight)' };
const PD_HOT = { ar: 'قطاعات Hot rolled (نسخة العميل بترسم العمدان مسلوبة، وهي مستقيمة)', en: 'hot rolled frame members (the client set draws tapered columns, and these are straight)' };
const PD_HOT_SHARED = { ar: 'قطاعات Hot rolled مع أعمدة مشتركة بين المباني', en: 'hot rolled members with shared columns between buildings' };
/** versions of the drawing tool that refuse a file with the parts below (draw_workers.version). Every version after them reads those parts */
const PD_OLD_TOOLS = ['96a225e36bb9'];
/** does the connected drawing tool read attachments, portal frames and stairs with turns? No version known = no */
const pdToolNew = v => !!pdText(v) && !PD_OLD_TOOLS.includes(pdText(v));
/** versions that refuse a file with heavier purlin and girt lines, a cap plate without its sizes, or walls that are open in part. The next one (696d73351bdd) reads those */
const PD_OLD_TOOLS_2 = [...PD_OLD_TOOLS, '88ff0c9c9a91'];
const pdToolNew2 = v => !!pdText(v) && !PD_OLD_TOOLS_2.includes(pdText(v));
// the client sets of these draw straight members (hot rolled, corner posts) tapered. The version after them draws the right shape, and knows a hot rolled member by the name on its segments
const PD_OLD_TOOLS_3 = [...PD_OLD_TOOLS_2, '696d73351bdd'];
const pdToolNew3 = v => !!pdText(v) && !PD_OLD_TOOLS_3.includes(pdText(v));
/** and these have no sheet for the column reactions */
const PD_OLD_TOOLS_4 = [...PD_OLD_TOOLS_3, '34d02679fa10'];
const pdToolNew4 = v => !!pdText(v) && !PD_OLD_TOOLS_4.includes(pdText(v));
const PD_NEWER_2 = { ar: 'محتاج نسخة أحدث من برنامج الرسم على اللابتوب', en: 'needs a later version of the drawing program on the laptop' };
const PD_NEWER = { ar: 'محتاج نسخة برنامج الرسم الجديدة: اقفل شباك برنامج الرسم على اللابتوب وافتحه تاني', en: 'needs the new version of the drawing program: close its window on the laptop and open it again' };
const pdNewer = (ar, en, of = PD_NEWER) => ({ ar: `${ar} (${of.ar})`, en: `${en} (${of.en})`, newer: true });
/** what the drawing tool cannot take, seen from the form alone: { ar, en } per reason. design = drawings of the Design section, which have no client set. tool = the version of the connected drawing tool */
function pdUnsupported(fields, options, design, tool) {
  const f = fields || {}, o = options || {}, out = [], no = (ar, en) => out.push({ ar, en }), newer = (ar, en) => { if (!pdToolNew(tool)) out.push(pdNewer(ar, en)); }, newer2 = (ar, en) => { if (!pdToolNew2(tool)) out.push(pdNewer(ar, en, PD_NEWER_2)); };
  if (o.free) no('موديل حر', 'free model');
  if (o.mezz) no('ميزانين كمبنى لوحده', 'mezzanine as its own building');
  if ((o.buildings || []).length) {
    if (design) no('أكتر من مبنى في نفس التصميم', 'several buildings in one design');
    else if (o.shared_columns === false) { newer2('مباني جنب بعض بأعمدة منفصلة', 'buildings side by side with their own columns'); out.push(...pdSetLimit([f, ...o.buildings].map(b => ({ ...f, ...b }).span), tool)); }
    for (const b of o.buildings) out.push(...pdUnsupported({ ...f, ...b }, null, design, tool).filter(w => !out.some(q => q.en === w.en)));
    if (o.shared_columns !== false) {
    if (pdToolNew3(tool) && [f, ...o.buildings].some(b => /^hot/i.test(pdText({ ...f, ...b }.member_type)))) out.push(PD_HOT_SHARED);
    if ([f, ...o.buildings].some(b => pdYes({ ...f, ...b }.crane))) no('كرين مع أعمدة مشتركة بين المباني', 'a crane with shared columns between buildings');
    if ([f, ...o.buildings].some(b => pdText({ ...f, ...b }.mezzanine))) no('ميزانين مع أعمدة مشتركة بين المباني', 'a mezzanine with shared columns between buildings');
    if ([f, ...o.buildings].some(b => pdText({ ...f, ...b }.jack_cols))) no('عمود داخلي متشال (Jack) مع أعمدة مشتركة بين المباني', 'a removed interior column with shared columns between buildings');
    if ([f, ...o.buildings].some(b => pdText({ ...f, ...b }.attachments))) no('كانوبي مع أعمدة مشتركة بين المباني', 'a canopy with shared columns between buildings');
    }
  }
  if (o.optimize || o.alternatives) no('تشغيلة مقارنة بدائل', 'a comparison run');
  const att = pdAttRows(f.attachments);
  if (!att || att.some(a => !a.type)) no('إضافة على الحيطة نوعها مش معروف', 'a wall attachment of an unknown type');
  else { if (att.some(a => a.end)) no('إضافات على حيطان الواجهة', 'attachments on an end wall'); if (att.some(a => a.type !== 'canopy')) newer('باراپت / فاشيا / لين تو', 'parapet / fascia / lean-to'); }
  if (pdText(f.jack_cols)) { if (/truss/i.test(pdText(f.jack_type))) no('جمالون مكان العمود المتشال (Jack truss)', 'a jack truss at a removed interior column'); else newer('عمود داخلي متشال (Jack)', 'removed interior column (jack)'); }
  if (/^portal/i.test(pdText(f.wall_bracing))) newer('تربيط Portal في الحيطة', 'portal wall bracing');
  const post = /^post/i.test(pdText(f.endwall)), cap = /^cap/i.test(pdText(f.int_col_top)) && !!pdText(f.int_cols);
  if (post && !design && !pdToolNew3(tool)) out.push(PD_POST); else if (post) newer2('واجهة Post and beam', 'post and beam end wall');
  if (cap) newer2('عمود داخلي بـ Cap plate', 'interior column with a cap plate');
  if (post && pdText(f.int_cols)) no('واجهة Post and beam مع أعمدة داخلية', 'a post and beam end wall together with interior columns');
  if ((post || cap) && (pdText(f.jack_cols) || pdText(f.mezzanine) || (att && att.length))) no('Post and beam أو Cap plate مع Jack أو ميزانين أو إضافات', 'a post and beam end wall or cap plates together with a jack beam, a mezzanine or attachments');
  if ((post || cap) && (o.buildings || []).length && o.shared_columns !== false) no('Post and beam أو Cap plate مع أكتر من مبنى', 'a post and beam end wall or cap plates with several buildings');
  if (!design && !pdToolNew3(tool) && /^hot/i.test(pdText(f.member_type))) out.push(PD_HOT);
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
  // 1.0.10 always puts one more line at 150 from the high end; before it the last line could stay further away. The number in the quantities tells which
  const last = (w, L) => (w[w.length - 1] < L - 151 ? [...w, Math.round((L - 150) * 10) / 10] : w), base = { section, spacing: sp, first: 200, lines }; if (!(sp > 0)) return null;
  const all = lens.map(L => pdPurlinLines(L, sp)), full = all.map((w, i) => last(w, lens[i])), want = [all, full].find(o => o.reduce((n, w) => n + w.length, 0) === lines); if (!want) return null;
  const exact = p => lens.every((L, i) => { const o = pdToolLines(L, p); return o.length === want[i].length && o.every((s, k) => Math.abs(s - want[i][k]) < 2); });
  return [{ ...base, last_from_end: 150 }, { ...base, positions: want[lens.indexOf(Math.max(...lens))] }].find(exact) || null;
}

/** x of the roof bracing points from RAFCO-Frame 1.0.9 on, the same as in its STAAD model (staad.py): eaves, ridge, the tops of the end wall columns, and no panel over 7.5 m */
function pdRoofPanels(profile, ewc) {
  const out = [profile[0][0]];
  for (let i = 1; i < profile.length; i++) { const a = profile[i - 1][0], b = profile[i][0], pts = [a, ...ewc.filter(x => x > a + 500 && x < b - 500), b].sort((p, q) => p - q);
    for (let k = 1; k < pts.length; k++) { const n = Math.max(1, Math.ceil((pts[k] - pts[k - 1]) / 7500 - 1e-6)); for (let j = 1; j <= n; j++) out.push(Math.round((pts[k - 1] + (pts[k] - pts[k - 1]) * j / n) * 10) / 10); } }
  return out;
}
/** number of crosses in one braced bay, all walls together, with the walls divided at these levels */
const pdTierCount = (levels, heights) => heights.reduce((n, h) => n + 1 + levels.filter(z => z < h - 1).length, 0);
/** levels between the crosses of the side wall bracing, or null when they do not give the number of crosses in the quantities. crosses: in one braced bay, both walls together.
    From RAFCO-Frame 1.0.10 on (block = height of the block wall) the levels are counted from the floor, and the top of the block wall can be one of them. */
function pdWallTiers(crosses, heights, first, step, every, block) {
  const count = lv => pdTierCount(lv, heights), all = [];
  if (count([]) === crosses) return [];
  if (block) { const lv = []; for (let z = step * every; every > 0 && step > 0 && z < Math.max(...heights) - 1; z += step * every) if (z >= block - 1) lv.push(z); if (count(lv) === crosses) return lv; }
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
  for (const m of (s.mezzanine || {}).items || []) for (const [n, u] of [['mezzanine ' + m.tag, m.ur], [`mezzanine ${m.tag} stair`, (m.stair || {}).ur]]) if (over(u)) t.push(`${n}: ratio ${Number(u).toFixed(2)}, fails`);
  return t.map((text, i) => ({ id: 'RF-' + (i + 1), severity: 'blocking', ref: 'rafco-frame', text, found_by: 'source', resolved_by: null, resolved_at: null }));
}

const pdFrom = (v, min) => { const n = String(v || '').split('.').map(x => parseInt(x, 10) || 0); for (let i = 0; i < min.length; i++) if ((n[i] || 0) !== min[i]) return (n[i] || 0) > min[i]; return true; };
function pdDesign(job, info) {
  const res = (job && job.result) || {}, s = res.summary || {}, g = s.geometry || {}, S = res.sections, f = { ...(info.fields || {}), ...(job.fields || {}) };
  const tool = info.tool, isNew = pdToolNew(tool), why = pdUnsupported(f, job.options, info.design, tool), no = (ar, en) => why.push({ ar, en });
  if (!info.design && Number(s.n_buildings) > 1) { const c = res.shared_columns === false && pdToolNew2(tool) ? pdSeparate(job, info) : pdShared(job, info); return c.why ? { why: [...why, ...c.why].filter((w, i, a) => a.findIndex(x => x.en === w.en) === i) } : why.length ? { why } : c; }
  if ((res.buildings || []).length > 1 || Number(s.n_buildings) > 1) { no('أكتر من مبنى في نفس التصميم', 'several buildings in one design'); return { why }; }
  if (!S || !S.frames || !S.frames.interior || !S.frames.end || !(g.bays || []).length) { no('التصميم مفيهوش القطاعات النهائية (محتاج RAFCO-Frame 1.0.8 أو أحدث)', 'the design has no final sections (needs RAFCO-Frame 1.0.8 or later)'); return { why }; }
  const kinds = Object.keys(S.frames), mz = (s.mezzanine || {}).items || [], att = [].concat(s.attachments?.items || (Array.isArray(s.attachments) ? s.attachments : [])), can = att.filter(a => a.type === 'canopy'), odd = kinds.filter(k => !['interior', 'end', 'interior_e'].includes(k) && !(s.jack && /^jack(\d+|sup)$/.test(k)) && !((mz.length || att.length) && /^att\d+$/.test(k)));      // att: the frames that carry the floor or a canopy
  // from 1.0.10 the engine writes a drawing data file for every design; when it is missing the engine could not write it, and our own reading would hide that
  if (Array.isArray(res.files) && pdFrom(res.version, [1, 0, 10]) && !res.files.some(x => x.kind === 'design_data')) no('RAFCO-Frame ما طلعش ملف بيانات الرسم للمبنى ده، فمفيش رسومات كاد ليه', 'RAFCO-Frame gave no drawing data file for this building, so there are no CAD drawings for it');
  if (odd.length || (s.jack && (s.jack.type !== 'beam' || !(s.jack.beams || []).length || (s.jack.warnings || []).length))) no('عمود داخلي متشال (Jack) مش مقروء من النتيجة', 'a removed interior column (jack) that cannot be read from the result');
  else if (s.jack && !isNew) why.push(pdNewer('عمود داخلي متشال (Jack)', 'removed interior column (jack)'));
  if (s.jack && (mz.length || att.length)) no('عمود داخلي متشال (Jack) مع ميزانين أو إضافات', 'a removed interior column together with a mezzanine or attachments');
  if (att.length > can.length && !isNew) why.push(pdNewer('باراپت / فاشيا / لين تو', 'parapet / fascia / lean-to'));
  if (att.some(a => !['canopy', 'parapet', 'fascia', 'leanto'].includes(a.type))) no('إضافة على الحيطة نوعها مش معروف', 'a wall attachment of an unknown type');
  if (s.attachments?.warnings?.length) no('إضافة على الحيطة RAFCO-Frame ما اخدهاش زي ما هي', 'RAFCO-Frame did not take a wall attachment as given');
  const wb = s.wall_bracing || {}, portal = !!wb.system && wb.system !== 'x';
  if (portal && !isNew) why.push(pdNewer('تربيط Portal في الحيطة', 'portal wall bracing'));
  // with the low side on the right RAFCO-Frame turns the whole building round, and the result does not say on which side these stand
  if (/^r/i.test(pdText(f.low_side)) && /^m/i.test(pdText(f.roof_type)) && (att.length || mz.length || s.jack || (portal && Object.values(wb.walls || {}).includes('x')))) no('ميل واحد ناحية اليمين مع إضافات أو ميزانين (الناحية مش مؤكدة في النتيجة)', 'a single slope to the right with attachments or a mezzanine (the side is not certain in the result)');
  if (!info.design && !pdToolNew3(tool) && kinds.some(k => Object.values(S.frames[k]).some(m => m.hot_rolled))) why.push(PD_HOT);
  if (s.crane_support && s.crane_support.system === 'separate') no('أعمدة كرين منفصلة', 'separate crane columns');
  // what the result says counts, not the form alone
  const cn = (re => (s.connections || []).find(c => re.test(c.name))), caps = { post: cn(/CORNER POST CAP PLATE/i), cap: cn(/INTERIOR COLUMN CAP PLATE/i), over: cn(/RAFTER JOINT OVER CAP PLATE/i) };
  if (caps.post && !info.design && !pdToolNew3(tool)) why.push(PD_POST);
  if ((caps.post || caps.cap) && !pdToolNew2(tool)) { if (caps.post && info.design) why.push(pdNewer('واجهة Post and beam', 'post and beam end wall', PD_NEWER_2)); if (caps.cap) why.push(pdNewer('عمود داخلي بـ Cap plate', 'interior column with a cap plate', PD_NEWER_2)); }
  if ((/^post/i.test(pdText(f.endwall)) && !caps.post) || (/^cap/i.test(pdText(f.int_col_top)) && pdText(f.int_cols) && !caps.cap)) no('الـ Cap plate مش موجودة في نتيجة التصميم', 'the cap plate is not in the result of the design');
  if ((caps.post || caps.cap) && (s.jack || mz.length || att.length || (caps.post && caps.cap))) no('Post and beam أو Cap plate مع حاجة تانية ما بتترسمش معاها', 'a post and beam end wall or cap plates together with something that is not drawn with them');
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
  const src = 'RF', uc = pdRatios(s.members), jack = s.jack ? pdJack(s, { mainX, gx, gl, y, kinds: S.line_kinds || {} }) : null; if (jack && jack.why) return { why: jack.why };
  const segs = (m, L, r) => m.segs.map((q, i) => { const last = i === m.segs.length - 1;
    return { ...(m.hot_rolled && pdToolNew3(tool) ? { name: m.hot_rolled } : {}), from_mm: pdMm(q[0]), to_mm: last ? L : pdMm(q[1]), outer_flange: { b: q[2], t: q[3] }, inner_flange: { b: q[2], t: q[4] }, web_t: q[5], depth_start: q[6], depth_end: q[7],
      ratio: r && r.length === m.segs.length ? r[i] : null, ratio_source: r && r.length === m.segs.length ? src : null }; });
  const frame = (kind, id, title, grids) => {
    const gone = jack?.gone[grids[0]] || [], own = mainX.filter(x => !gone.includes(gx(x))), G = S.frames[kind], U = uc[kind.toUpperCase()] || uc[kind === 'interior' ? 'MAIN' : ''] || [], keys = nc ? null : ['col', ...(mono ? ['colH'] : []), 'raf'];
    const order = nc ? [...own.map(x => 'c' + mainX.indexOf(x)), ...Object.keys(G).filter(k => /^r\d+$/.test(k)).sort((a, b) => a.slice(1) - b.slice(1))] : keys;
    const ratio = k => (U.length === order.length ? U[order.indexOf(k)] : null);
    const colKey = i => nc ? 'c' + i : !mono ? 'col' : ((i === 0) === !lowRight ? 'col' : 'colH');
    const columns = own.map(x => { const i = mainX.indexOf(x), k = colKey(i), z = roof(x), out = i === 0 ? 'left' : 'right', side = i === 0 ? 'left' : i === mainX.length - 1 ? 'right' : 'center';
      return { id: 'COL-' + gx(x), grid: gx(x), x, align: side, outer_side: out, z_base: 0, z_top: z, base: null, segments: segs(G[k], z, ratio(k)) }; });
    // rafters: straight pieces between columns and the ridge, each from its lower end
    const cut = [...new Set(mono ? mainX : [...mainX, W / 2])].sort((a, b) => a - b), pc = cut.slice(1).map((b, i) => [cut[i], b]);
    const rafters = pc.map(([a, b], i) => { const up = roof(a) <= roof(b) + 0.01, p = up ? a : b, q = up ? b : a, k = nc ? 'r' + i : 'raf', L = Math.round(Math.hypot(q - p, roof(q) - roof(p)) * 10) / 10;
      return { id: 'R' + (i + 1), column: own.includes(p) ? 'COL-' + gx(p) : null, start: [p, roof(p)], end: [q, roof(q)], start_connection: null, end_connection: null, segments: segs(G[k], L, ratio(k)) }; });
    return { id, title, grids, base: /^fix/i.test(pdText(g.base)) ? 'fixed' : 'pinned', columns, rafters,
      end_wall_columns: kind !== 'end' ? [] : ewX.map(x => ({ id: 'EWC-' + gx(x), grid: gx(x), x, section: { outer_flange: ew[0], web: [ew[1].b, ew[1].t], web_basis: 'overall', inner_flange: ew[2] }, top: 'pinned', bottom: 'pinned',
        base: null, head_connection: null, ratio: (s.ewc || {}).uc ?? null, ratio_source: (s.ewc || {}).uc != null ? src : null })),
      flange_braces: null, weight_kg: null };
  };
  const kindAt = i => (S.line_kinds || {})[String(i + 1)] || (i === 0 || i === nb ? 'end' : 'interior'), at = k => gl.filter((_, i) => kindAt(i) === k);
  const frames = [['interior', 'TYPICAL RIGID FRAME'], ['interior_e', 'RIGID FRAME BESIDE THE END BAYS'], ['jacksup', 'RIGID FRAME CARRYING THE JACK BEAM'], ...kinds.filter(k => /^jack\d+$/.test(k)).map(k => [k, 'RIGID FRAME ON THE JACK BEAM']), ...kinds.filter(k => /^att\d+$/.test(k)).map(k => [k, 'RIGID FRAME']), ['end', 'END RIGID FRAME']].filter(([k]) => S.frames[k] && at(k).length).map(([k, t], i) => frame(k, 'F' + (i + 1), t, at(k)));
  if (frames.some(F => F.rafters.some(r => !r.segments.length)) || frames.some(F => [...F.columns, ...F.rafters].some(m => { const L = m.z_top ?? Math.hypot(m.end[0] - m.start[0], m.end[1] - m.start[1]), e = m.segments; return Math.abs((e.length > 1 ? e[e.length - 1].from_mm : 0) - L) < 50 || L <= 0; })))
    return { why: [{ ar: 'أطوال القطاعات مش راكبة على المبنى', en: 'the section lengths do not match the building' }] };

  // the beam in place of a removed column: its top is the underside of the lowest rafter over it
  if (jack) for (const b of jack.beams) { const x = mainX.find(v => gx(v) === b.cross_grid), under = frames.filter(F => F.grids.some(n => jack.gone[n]?.includes(b.cross_grid) && b.over.includes(n))).flatMap(F => F.rafters.flatMap(r => { const L = Math.hypot(r.end[0] - r.start[0], r.end[1] - r.start[1]), k = L / Math.abs(r.end[0] - r.start[0]);
    return Math.abs(r.start[0] - x) < 1 ? [roof(x) - r.segments[0].depth_start * k] : Math.abs(r.end[0] - x) < 1 ? [roof(x) - r.segments[r.segments.length - 1].depth_end * k] : []; }));
    if (!under.length) return { why: [{ ar: 'منسوب كمرة الـ Jack مش مقروء', en: 'the level of the jack beam cannot be read' }] }; b.top = Math.round(Math.min(...under) * 10) / 10; }

  // ---- rafters that run over their columns on cap plates
  const lid = caps.post || caps.cap ? pdCaps(frames, caps, { roof, mainX, ends: at('end') }) : null; if (lid && lid.why) return { why: lid.why };

  // ---- bracing, purlins, girts
  const sec = s.secondary || {}, qty = t => (s.quantities || []).find(q => String(q.item).startsWith(t)), rod = t => { const m = /ROD\s*([\d.]+)/i.exec(t || ''); return m ? 'ROD ' + m[1] : null; };
  const bb = pdText(f.braced_bays), list = bb && !/^auto$/i.test(bb) ? bb.split(/[,\s]+/).map(Number).filter(n => n >= 1 && n <= nb).map(n => n - 1) : [0, Math.floor(nb / 2), nb - 1];
  const bays = [...new Set(list)].sort((a, b) => a - b).map(i => [gl[i], gl[i + 1]]), sides = [gx(0), gx(W)];
  const pf = portal ? pdPortal(s, { y, gl, sides, eave }) : null; if (pf && pf.why) return { why: pf.why };
  const rods = pf ? sides.filter(n => !pf.walls.includes(n)) : sides;          // the side walls that have rods
  const blk = pdYes(f.block) ? pdMm(pdNum(f, 'block_h')) : null, gsp = pdMm(pdNum(f, 'girt_sp')), g0 = blk || gsp, hiEave = Math.max(roof(0), roof(W));
  const zGirt = (sec['Wall girt'] || '').split(' ')[0], hasGirt = /^[ZC]\d/i.test(zGirt) && !!qty('Side wall girts'), lines = hasGirt ? Math.max(0, Math.ceil((hiEave - 300 - g0) / gsp - 1e-9)) : 0;
  const zPur = (sec['Roof purlin'] || '').split(' ')[0], nPur = parseInt((qty('Roof purlins') || {}).qty, 10), ev = /(?<!\d)Z\S+/.exec(sec['Eave strut'] || ''), sag = qty('Sag rods');
  // a client set does not say that purlins are missing, so nothing is drawn unless every line is certain
  const purlins = /^[ZC]\d/i.test(zPur) ? pdPurlins(zPur, pdMm(pdNum(f, 'purlin_sp')), pdRafterL(frames[0]), nPur) : null;
  if (!purlins) return { why: [{ ar: 'أماكن البيرلينات مش راكبة على عددها في التصميم', en: 'the purlin positions do not match their number in the design' }] };
  const secondary = { purlins,
    eave_purlin: ev ? { section: ev[0], ratio: null } : null,
    girts: hasGirt ? { section: zGirt, spacing: gsp, first_level: g0, lines_per_side: lines, cross_grids: sides, end_walls: true } : null,
    sag_rods: sag ? { section: (rod(sag.section) || String(sag.section)).replace(/^ROD\s*(?=\d)/i, '') + ' mm', position: 'mid bay', roof: true, side_walls: /side walls/i.test(sag.qty) } : null };
  // crosses in one braced bay, from the rods in the quantities (2 rods in a cross)
  const perBay = item => { const q = qty(item); const n = q ? parseInt(q.qty, 10) : 0; return n / (2 * bays.length) || (n === 0 ? 0 : -1); }, nRoof = perBay('Roof X-bracing'), nWall = perBay('Wall X-bracing');
  // RAFCO-Frame 1.0.8 has 4 equal roof panels and one cross in the height of a wall; 1.0.9 follows its STAAD model. An old result has no version of its own.
  const v = /^(\d+)\.(\d+)\.(\d+)/.exec(res.version || ''), as109 = v ? v[1] * 1e6 + v[2] * 1e3 + +v[3] >= 1000009 : !!res.design_json || nWall > rods.length || nRoof !== 4;
  const panelX = as109 ? pdRoofPanels(profile, (g.ewc || []).map(pdMm)) : [0, 1, 2, 3, 4].map(i => Math.round(W * i / 4 * 10) / 10), tiers = rods.length ? pdWallTiers(nWall, rods.map(n => roof(n === sides[0] ? 0 : W)), g0, gsp, pdNum(f, 'flange_brace_every'), pdFrom(res.version, [1, 0, 10]) ? blk : null) : nWall ? null : [];
  const roofRod = rod(sec['Roof bracing']), wallRod = rod(sec['Wall bracing']);
  // the drawing data file of RAFCO-Frame gives the levels itself, so a wall that we cannot divide is left to the file. needs: then only the file can be drawn, and only with levels that give this number
  const needs = (wallRod || nWall) && !tiers && wallRod && rods.length && nWall > rods.length && (res.files || []).some(x => x.kind === 'design_data') ? { crosses: nWall, heights: rods.map(n => roof(n === sides[0] ? 0 : W)) } : null;
  if (((roofRod || nRoof) && panelX.length - 1 !== nRoof) || ((wallRod || nWall) && !tiers && !needs)) return { why: [{ ar: 'أماكن التربيط مش راكبة على عدد الأسياخ في التصميم. صمّم المبنى تاني بـ RAFCO-Frame عشان يبعت أماكنها', en: 'the bracing positions do not match the number of rods in the design. Design the building again in RAFCO-Frame, so that it sends their places' }] };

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

  const eb = qty('End wall X-bracing (post & beam)'), ewb = eb && caps.post ? (parseInt(eb.qty, 10) === 8 && xs.length > 2 && rod(eb.section) ? { type: 'X', section: rod(eb.section), bays: [[gx(xs[0]), gx(xs[1])], [gx(xs[xs.length - 2]), gx(xs[xs.length - 1])]], long_grids: at('end'), ratio: null, ratio_source: null, connection: null } : 'no') : null;
  if (ewb === 'no' || (caps.post && !ewb)) return { why: [{ ar: 'تربيط واجهة الـ Post and beam مش راكب على عدد الأسياخ في التصميم', en: 'the bracing of the post and beam end wall does not match the number of rods in the design' }] };
  const strut = pdStruts(s, panelX, profile);
  // the heavier lines
  // from 1.0.11 on, RAFCO-Frame puts these girts on real girt levels above a block wall by a rule of its own: with a block wall they are named without a place, and the engineer looks
  const isNew2 = pdToolNew2(tool), step = gsp * pdNum(f, 'flange_brace_every'), held = step > 0 && !(blk && pdFrom(res.version, [1, 0, 11])) ? Array.from({ length: 40 }, (_, i) => (i + 1) * step).filter(z => z > (blk || 0) + 200 && z < eave - 500) : [];
  const heavy = !isNew2 ? { issues: pdHeavy(s, info.design) } : pdHeavy(s, info.design, { purlins: frames[0].rafters.flatMap(r => { const L = Math.hypot(r.end[0] - r.start[0], r.end[1] - r.start[1]); return pdToolLines(L, purlins).map(q => Math.round((r.start[0] + (r.end[0] - r.start[0]) * q / L) * 10) / 10); }),
    points: panelX.slice(1, -1), ridge: profile.length > 2 ? profile[1][0] : null, levels: Array.from({ length: lines }, (_, i) => g0 + i * gsp), tiers: held });
  heavy.issues.push(...pdPipes(s, res, info.design));
  if (/\dZ\d/i.test(sec['Eave strut'] || '')) heavy.issues.push({ ...pdIssue('PG-3', `the eave purlin of the design is a pair (${sec['Eave strut']}), which the sheets do not show`), severity: info.design ? 'blocking' : 'warning' });
  if (heavy.chosen) heavy.issues.push({ ...pdIssue(PD_CHOSEN, 'the heavier purlins on the roof strut lines are drawn at the purlin nearest to each roof bracing point: RAFCO-Frame does not say which purlin it is, so the engineer must confirm these lines'), severity: 'warning' });
  const first = [...(heavy.purlins?.length || heavy.girts?.length ? ['purlins or girts of another section'] : []), ...(caps.post ? ['post and beam end wall'] : []), ...(caps.cap ? ['interior column with a cap plate'] : []), ...(!info.design && kinds.some(k => Object.values(S.frames[k]).some(m => m.hot_rolled)) ? ['hot rolled members'] : [])]; if (first.length) heavy.issues.push(pdFirst(first.join(', '), 'warning'));
  if (heavy.purlins?.length) purlins.other_lines = heavy.purlins; if (heavy.girts?.length && secondary.girts) secondary.girts.other_lines = heavy.girts;
  const floor = pdMezz(s, f, { mainX, y, gl, W, isNew, grids: xs.map(x => ({ name: gx(x), x })) });
  if (floor && floor.why) return { why: floor.why };
  const ag = { y, gl, W, sp: pdMm(pdNum(f, 'purlin_sp')), gsp, frames, roof, sides }, canopy = !att.length ? null : isNew ? pdAttach(s, att, ag) : pdCanopy(s, can, ag); if (canopy && canopy.why) return { why: canopy.why };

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
    bracing: { roof: roofRod ? { type: 'X', section: roofRod, bays, panel_x: panelX, ratio: null, forces: null } : null, wall: wallRod && rods.length ? { type: 'X', section: wallRod, bays, cross_grids: rods, ...(tiers?.length ? { tier_levels: tiers } : {}), ratio: null, forces: null } : null, struts: strut?.struts || null, ...(pf ? { portals: pf.portals } : {}), ...(ewb ? { end_walls: ewb } : {}) },
    secondary, cladding: { roof: clad('roof') || 'sandwich panel 75 mm', wall: open || !hasGirt ? null : clad('wall') || 'sandwich panel 75 mm' },
    ...(jack ? { sections: jack.sections, jack_beams: jack.beams.map(({ over, ...b }) => b) } : {}),
    cranes, connections: lid ? lid.connections : [], bases: [], reactions: null, weights: null, issues: [...pdIssues(s), ...(strut?.issue ? [strut.issue] : []), ...heavy.issues, ...(lid ? lid.issues : [])],
    missing: [{ path: 'connections', why: 'not part of a proposal' }, { path: 'bases', why: 'not part of a proposal' }],
  };
  frames.forEach(F => { F.kind_ = kindAt(gl.indexOf(F.grids[0])); });
  if (floor) { frames.forEach(F => { const c = F.grids.filter(n => floor.carried.includes(n)); if (c.length && !/MEZZANINE/.test(F.title)) F.title += c.length === F.grids.length ? ' CARRYING THE MEZZANINE' : `, MEZZANINE ON GL ${c.join(' AND ')}`; });
    Object.assign(design, { sections: floor.sections, columns: floor.columns, plans: floor.plans, elevations: floor.elevations, stairs: floor.stairs }); design.issues.push(...floor.issues); design.geometry.cross_grids.push(...floor.grids); design.geometry.cross_grids.sort((a, b) => a.x - b.x); }
  if (pf) design.sections = { ...design.sections, ...pf.sections };
  if (canopy) { frames.forEach(F => { for (const c of canopy.carried) { const on = F.grids.filter(n => c.grids.includes(n)); if (on.length) F.title += on.length === F.grids.length ? `, WITH ${c.name || 'CANOPY'} ${c.tag}` : `, ${c.name || 'CANOPY'} ${c.tag} ON GL ${on.join(' AND ')}`; } });
    if (canopy.attachments) { design.attachments = canopy.attachments; design.issues.push(...canopy.issues); }
    design.sections = { ...design.sections, ...canopy.sections }; for (const k of ['columns', 'plans', 'elevations', 'stairs']) design[k] = [...(design[k] || []), ...(canopy[k] || [])]; design.missing.push(...canopy.missing); }
  // hot rolled members are drawn with their real plates. Their names stand in brackets, which the client set leaves out with the other sizes
  let hot = false; for (const F of frames) { const n = pdHotNames(S.frames[F.kind_]); delete F.kind_; if (n) { hot = true; F.title += ` (${n})`; } }
  if (hot) pdHotGrade(design.materials, pdText(f.hr_grade) || 'A36');
  return needs ? { design, needs } : { design };
}

/** Buildings with shared columns are one frame of several spans. The result has no final sections for it, only the drawing data file of RAFCO-Frame (1.0.10 and later), so the drawings come from that file alone.
    Returns { why } or { check }: check(design) says whether the file is the design of this result. */
function pdShared(job, info) {
  const res = job.result, B = res.buildings || [], b = B[0] || {}, g = b.geometry || {}, no = (ar, en) => ({ why: [{ ar, en }] }), files = (res.files || []).filter(f => f.kind === 'design_data'), lines = parseInt(((b.quantities || []).find(q => String(q.item).startsWith('Roof purlins')) || {}).qty, 10);
  if (!res.shared_columns) return { why: [pdNewer('مباني جنب بعض بأعمدة منفصلة', 'buildings side by side with their own columns', PD_NEWER_2)] };
  if (B.length !== 1 || (b.zone?.buildings || []).length !== Number(res.summary.n_buildings)) return no('مباني بأعمدة مشتركة على جزء من الطول بس', 'buildings that share columns on a part of the length only');
  if (files.length !== 1) return no('مباني بأعمدة مشتركة من غير ملف بيانات الرسم (بييجي من RAFCO-Frame 1.0.10)', 'buildings with shared columns and no drawing data file (it comes from RAFCO-Frame 1.0.10)');
  const parts = [[b.jack, 'jack'], [b.mezzanine, 'mezzanine'], [b.attachments, 'attachments'], [g.crane, 'crane']].filter(x => x[0]).map(x => x[1]); if (b.wall_bracing?.system && b.wall_bracing.system !== 'x') parts.push('portal wall bracing');
  if (parts.length) return no(`مباني بأعمدة مشتركة ومعاها ${parts.join(' + ')}`, `buildings with shared columns and ${parts.join(' + ')}`);
  if ((b.member_choice || []).some(m => m.type === 'hot') || (b.quantities || []).some(q => /hot rolled/i.test(q.section))) return { why: [pdToolNew3(info.tool) ? PD_HOT_SHARED : PD_HOT] };
  return { check: d => { const G = d.geometry || {}, near = (x, y) => Math.abs(x - y) < 2, F = d.frames.find(f => f.rafters.length), n = (G.long_grids || []).length;
    return near(G.width, g.span * 1000) && near(G.length, g.bays.reduce((x, y) => x + Number(y), 0) * 1000) && near(G.eave, g.eave * 1000) && n === g.bays.length + 1 && d.frames.reduce((k, f) => k + f.grids.length, 0) === n && F.columns.length === (b.spans || []).reduce((k, q) => k + 1 + (q.cols || []).length, 1) && d.secondary?.purlins?.lines === lines && pdRafterL(F).reduce((k, L) => k + pdToolLines(L, d.secondary.purlins).length, 0) === lines; }, issues: [...pdIssues({ ...b, warnings: res.summary.warnings }), ...((b.quantities || []).some(q => /^Separate (roof|eave) struts/.test(q.item)) ? [PD_STRUTS] : []), ...pdHeavy(b, info.design)] };
}

/** Buildings side by side with their own columns: one set with a complete design for each building. On the wall between two of them there are no girts and no sheeting below the lower eave (multi.py: shared).
    Returns { why } or { design, parts: [{ own, info, file }] }. */
function pdSeparate(job, info) {
  const res = job.result, B = res.buildings || [], S = res.summary, no = (ar, en) => ({ why: [{ ar, en }] }), opt = job.options || {}, f = { ...(info.fields || {}), ...(job.fields || {}) }, rows = opt.buildings || info.buildings || [], parts = [], why = [];
  if (B.length !== Number(S.n_buildings) || B.some((b, i) => Number(b.building) !== i + 1 || !b.sections || !b.geometry || !b.shared)) return no('نتيجة المباني مش كاملة', 'the results of the buildings are not complete');
  const limit = pdSetLimit(B.map(b => b.geometry.span), info.tool); if (limit.length) return { why: limit };
  if (rows.length !== B.length - 1) return no('بيانات المباني مش كاملة في التصميم', 'the data of the buildings is not complete in the design');
  let x = 0; const warn = (S.warnings || []).map(pdText), of = i => warn.map(w => new RegExp(`^Building ${i + 1}\\s*:\\s*(.*)$`, 'i').exec(w)?.[1]).filter(Boolean), common = warn.filter(w => !/^Building \d+\s*:/i.test(w) && !/separate columns requested$/i.test(w));
  for (const [i, b] of B.entries()) {
    const id = `BLDG ${i + 1}`, fields = i ? { ...f, ...rows[i - 1] } : f, files = (res.files || []).filter(v => v.kind !== 'design_data' || Number(v.building) === i + 1), key = v => pdText(v.wall || '0:S1');
    const project = { ...info.project, building: `${pdText(info.project?.building) ? pdText(info.project.building) + ' - ' : ''}BUILDING No. ${i + 1}` }, openings = (opt.openings || info.openings || []).filter(o => (/^\d+:/.test(key(o)) ? parseInt(key(o), 10) : 0) === i).map(o => ({ ...o, wall: '0:' + key(o).replace(/^\d+:/, '') }));
    const sub = { ...info, fields, openings, project }, c = pdDesign({ result: { ...res, buildings: undefined, shared_columns: undefined, files, sections: b.sections, summary: { ...b, n_buildings: 1, warnings: [...new Set([...(b.warnings || []).map(pdText), ...of(i)])] } }, options: { openings }, fields }, sub);
    if (!c.design) { why.push(...c.why.filter(w => !why.some(q => q.en === w.en))); continue; }
    const d = c.design, G = d.geometry, cg = G.frame_grids, open = [];
    for (const [side, w] of Object.entries(b.shared || {})) { const y0 = pdMm(w.y0), y1 = pdMm(w.y1), below = pdMm(w.h), grid = side === 'left' ? cg[0] : cg[cg.length - 1], whole = y0 < 1 && y1 > G.length - 1; if (!(y1 > y0) || !(below > 0) || !['left', 'right'].includes(side)) return no('الحيطة اللي بين المباني مش مقروءة من النتيجة', 'the wall between the buildings cannot be read from the result');
      // the brick wall of such a side is not changed by the engine, so nothing is said about it here
      open.push({ wall: 'side', grid, from: whole ? null : y0, to: whole ? null : y1, below, girts: false, sheeting: false, why: `building No. ${w.with_} stands here` }); }
    if (open.length) { G.open_walls = open; const g = d.secondary.girts, gone = z => open.filter(o => o.from == null && z < o.below).map(o => o.grid);
      // a heavier girt on a wall that has no girts at its level is not there
      if (g?.other_lines) g.other_lines = g.other_lines.flatMap(o => { if (o.walls !== 'side' || !o.at) return [o]; const by = new Map(); for (const z of o.at) { const k = g.cross_grids.filter(n => !gone(z).includes(n)).join(); if (k) by.set(k, [...(by.get(k) || []), z]); }
        return [...by].map(([k, at]) => ({ ...o, lines: at.length, at, ...(k === g.cross_grids.join() ? {} : { grids: k.split(',') }) })); }); if (g?.other_lines && !g.other_lines.length) delete g.other_lines; }
    d.issues = d.issues.map(q => (q.id === PD_HEAVY ? { ...q, severity: 'blocking' } : q)); d.issues = d.issues.filter(q => q.id !== PD_FIRST); if (!i) d.issues.push(...common.map((w, k) => pdIssue('SET-' + (k + 1), w)), pdFirst('buildings side by side', 'blocking'));      // blocking: the client copy waits until an engineer has written that the sheets are right
    parts.push({ id, needs: c.needs, x, y: pdMm(b.start || 0), own: d, info: sub, file: files.find(v => v.kind === 'design_data') }); x = Math.round((x + pdMm(b.geometry.span)) * 10) / 10;
  }
  if (why.length) return { why };
  return { parts, design: pdSet(parts, parts.map(q => q.own), info) };
}
/** the set file from the designs of its buildings */
function pdSet(parts, designs, info) {
  const d = designs[0], name = pdText(info.project?.building) || `${designs.length} BUILDINGS`;
  return { schema: 'rafco-design-set', schema_version: '0.3', project: { ...d.project, building: name }, revision: { ...d.revision, transcription: null }, approval: { status: 'not_approved', by: null, role: null, at: null, scope: null, record: null, content_sha256: null },
    buildings: parts.map((q, i) => ({ id: q.id, title: `BUILDING No. ${i + 1}`, x: q.x, y: q.y, design: { ...designs[i], project: { ...designs[i].project, job_no: d.project.job_no }, revision: { ...designs[i].revision, no: d.revision.no } } })) };
}

/** every sheet prints the grade of the built up members as the grade of all members, so the hot rolled grade stands beside it */
function pdHotGrade(m, grade) { m.hot_rolled = grade; if (!/HOT ROLLED/.test(m.built_up)) m.built_up = `${m.built_up || 'A572 Gr.50'}, HOT ROLLED ${grade}`; }

/** RAFCO-Frame's file has the plates of a hot rolled member but not its name: take the name from our own frame, by the same flange and web */
function pdSegNames(F, own) {
  const segs = X => [...X.columns, ...X.rafters].flatMap(m => m.segments), near = (a, b) => Math.abs(a - b) < 0.06, named = segs(own).filter(q => q.name), same = (a, b) => near(a.outer_flange.b, b.outer_flange.b) && near(a.outer_flange.t, b.outer_flange.t) && near(a.web_t, b.web_t);
  if (!named.length) return;
  for (const q of segs(F)) { const hit = [...new Set(segs(own).filter(s => same(q, s)).map(s => s.name || ''))]; if (hit.length !== 1) throw new Error('design_data: hot rolled members'); if (hit[0]) q.name = hit[0]; }
}

/** "IPE360 / IPE300" (columns / rafters, as RAFCO-Frame writes it) for a frame with hot rolled members, else null; "BU" for a part that is built up */
function pdHotNames(G) {
  const all = Object.entries(G), part = re => { const m = all.filter(([k]) => re.test(k)).map(([, v]) => v.hot_rolled || 'BU'); return [...new Set(m)].join('+'); };
  return all.some(([, m]) => m.hot_rolled) ? `${part(/^c/)} / ${part(/^r/)}` : null;
}

/** canopies on the side walls, as RAFCO-Frame lays them out (attach.py, attach_draw.py): one cantilever beam on the outer face of the wall column at every grid line, falling outwards, and purlins on it.
    The numbers and lengths in its quantities prove the layout. The part of the building column is there to show where the beam stands. */
function pdCanopy(s, items, g) {
  const no = (ar, en) => ({ why: [{ ar: 'الكانوبي: ' + ar, en: 'canopy: ' + en }] }), near = (a, b, e) => Math.abs(a - b) <= e, o = { sections: {}, plans: [], elevations: [], carried: [], missing: [] };
  for (const it of items) {
    const T = it.tag, m = /^GL (\d+)-(\d+)$/.exec(it.lines || ''), B = /^BU ([\d.]+)X([\d.]+)\/([\d.]+)X([\d.]+)$/i.exec(pdText(it.section)), left = it.wall === 'left', w = pdMm(it.width), h = pdMm(it.height), sl = Number(it.slope), q = t => (s.quantities || []).find(v => String(v.item).startsWith(`Canopy ${T} ${t}`));
    if (!m || !B || !['left', 'right'].includes(it.wall) || !(w > 0) || !(h > 0) || !(sl >= 0) || !g.gl[m[2] - 1] || !(g.sp > 0)) return no('بيانات النتيجة مش مقروءة', 'the result cannot be read');
    const k0 = m[1] - 1, k1 = m[2] - 1, gl = g.gl.slice(k0, k1 + 1), ys = g.y.slice(k0, k1 + 1), len = ys[ys.length - 1] - ys[0], n = Math.floor(w / g.sp + 1e-9) + 1, u = Array.from({ length: n }, (_, i) => Math.round(Math.min(w - 100, 250 + i * g.sp) * 10) / 10);
    const beams = /^(\d+) nos x ([\d.]+) m$/.exec((q('beams') || {}).qty || ''), pur = q('purlins'), pl = /^(\d+) lines x ([\d.]+) m$/.exec((pur || {}).qty || ''), z = /^[ZC]\d\S*/i.exec((pur || {}).section || '');
    if (!beams || !pl || !z || +beams[1] !== gl.length || !near(beams[2] * 1000, w * Math.hypot(1, sl), 6) || +pl[1] !== n || !near(pl[2] * 1000, len, 60) || u.some((v, i) => i && v - u[i - 1] < 200)) return no('أماكن الكمرات والمدادات مش راكبة على الكميات', 'the beam and purlin positions do not match the quantities');
    const X = v => (left ? -v : g.W + v), face = X(0), tip = X(w), z1 = Math.round((h - w * sl) * 10) / 10, id = `${T}-B`, ln = (n, section, from, to, role, x) => ({ id: n, section, from, to, role, ratio: null, ratio_source: null, ...x }), ur = { ratio: it.ur ?? null, ratio_source: it.ur != null ? 'RF' : null };
    o.sections[id] = { kind: 'built_up', top: { b: +B[1], t: +B[2] }, bottom: { b: +B[1], t: +B[2] }, web_t: +B[4], depth: [+B[3]] };
    o.plans.push({ id: T, title: `CANOPY ${T} FRAMING PLAN`, kind: 'roof', level: h, extent: [Math.min(face, tip), ys[0], Math.max(face, tip), ys[ys.length - 1]], members: ys.map((y, i) => ln('CB' + (i + 1), id, [face, y], [tip, y], 'main', ur)),
      secondary: { section: z[0], along: 'y', at: u.map(X).sort((a, b) => a - b), sag_rod: null }, falls: [{ from: [X(w * 0.2), (ys[0] + ys[1]) / 2], to: [X(w * 0.8), (ys[0] + ys[1]) / 2] }] });
    let e = 0; for (const F of g.frames) { const at = F.grids.filter(n => gl.includes(n)); if (!at.length) continue; const c = left ? F.columns[0] : F.columns[F.columns.length - 1]; e++;
      const cols = c.segments.map((v, i) => { const k = `${T}-${F.id}-C${i + 1}`; o.sections[k] = { kind: 'built_up', top: { ...v.outer_flange }, bottom: { ...v.inner_flange }, web_t: v.web_t, depth: [v.depth_start, v.depth_end] };
        return ln('C' + (i + 1), k, [face, v.from_mm], [face, v.to_mm], 'column', { line: left ? 'top' : 'bottom', ratio: v.ratio, ratio_source: v.ratio_source }); });
      o.elevations.push({ id: `${T}-E${e}`, title: `CANOPY ${T} ELEVATION`, along: 'x', at, ground: 0, levels: [0, z1, h, c.z_top], members: [...cols, ln('CB', id, [face, h], [tip, z1], 'beam', { line: 'top', ...ur })] }); }
    o.carried.push({ tag: T, grids: gl }); o.missing.push({ path: `plans.${T}`, why: 'the connection of the canopy beam to the column, its sheeting and its gutter are not in the data' });
  }
  return o;
}

const pdBu = v => { const m = /^BU ([\d.]+)X([\d.]+)\/([\d.]+)X([\d.]+)$/i.exec(pdText(v)); return m && { kind: 'built_up', top: { b: +m[1], t: +m[2] }, bottom: { b: +m[1], t: +m[2] }, web_t: +m[4], depth: [+m[3]] }; };
/** the open points of the result on top of those of the file. RAFCO-Frame's file has a ratio over 1.0 only as a warning, which the drawing program does not list as a blocker: it would not hold the client copy */
function pdAddIssues(d, issues) {
  d.issues = (d.issues || []).map(q => (issues.some(i => i.text === q.text && i.severity === 'blocking') ? { ...q, severity: 'blocking', resolved_by: null, resolved_at: null } : q));
  d.issues.push(...issues.filter(i => !d.issues.some(q => q.text === i.text)));
}
const pdIssue = (id, text) => ({ id, severity: 'blocking', ref: 'rafco-frame', text, found_by: 'source', resolved_by: null, resolved_at: null });
const PD_STRUTS = pdIssue('ST-1', 'the separate roof and eave struts of the design are not on the drawings: their places are not certain');
/** RAFCO-Frame gives some lines of purlins and girts a heavier section: on the roof strut lines, at the eaves, and where columns are held. The drawing data has one section for all purlins and one for all girts,
    and that is what the sheets print. The lines are named here. On design drawings this is an open point, so they stay a draft. A proposal only tells the engineer: its client set shows no sections of purlins and girts. */
const PD_HEAVY = 'PG-1', PD_CHOSEN = 'PG-2', PD_FIRST = 'NEW-1';
/** AUTOCAD asks that the first sheets of every new kind are looked at before they go to anyone. To be taken out when they have been seen on real buildings. */
const pdFirst = (what, severity) => ({ ...pdIssue(PD_FIRST, `first drawings of this kind by this version of the drawing program (${what}): look at these sheets with care before they go to anyone`), severity });
/** Where those lines are, for a drawing tool that can show them. RAFCO-Frame gives their number and not their places. Purlins: one at every inner point of the roof bracing, two at the ridge. The engine does not
    choose the line, so the nearest purlin is taken (on a tie the one on the eave side) and the engineer confirms it. Girts: at every flange brace level from height 0, above the block wall and below the eave.
    A place is given only when the number is right and a line is there; otherwise the lines go without places (at = null), which the tool lists as missing.
    at: { purlins: [x of every line], points: [x], ridge, levels: [girt levels], tiers: [levels] }. Returns { purlins, girts, left } */
function pdOther(odd, at) {
  const o = { purlins: [], girts: [], left: [] }, near = (l, v) => l.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) - 1e-6 ? b : a), l[0]), n = q => parseInt(q.qty, 10), sort = l => [...new Set(l)].sort((a, b) => a - b);
  for (const q of odd) { const k = n(q), sec = { section: q.section };
    if (/^\d[ZC]/i.test(q.section)) { o.left.push(q); continue; }      // a pair, 2Z200x60x20x3 (RAFCO-Frame 1.0.11.16): the drawing tool has no form for it yet, so it is named and holds the client copy
    if (/^purlins on roof strut lines/i.test(q.item) && k > 0 && at.purlins.length) {
      const x = sort(at.points.flatMap(v => (at.ridge != null && Math.abs(v - at.ridge) < 1 ? [near(at.purlins.filter(u => u < v), v), near(at.purlins.filter(u => u > v), v)] : [near(at.purlins, v)])));
      o.purlins.push({ ...sec, lines: k, at: x.length === k ? x : null, why: 'roof strut lines' }); if (x.length === k) o.chosen = true;
    } else if (/^(side|end) wall girts on .*holding lines/i.test(q.item) && k > 0 && k % 2 === 0) {      // the number is for both walls
      const z = sort(at.tiers.map(v => near(at.levels, v))), ok = at.levels.length && z.every((v, i) => Math.abs(v - at.tiers[i]) < 1) && z.length === k / 2;
      o.girts.push({ ...sec, lines: k / 2, at: ok ? z : null, why: 'lines that hold the columns', walls: /^side/i.test(q.item) ? 'side' : 'end' });
    } else o.left.push(q); }
  return o;
}
function pdHeavy(s, design, at) {
  const all = (s.quantities || []).map(q => ({ item: pdText(q.item), section: pdText(q.section), qty: pdText(q.qty) })).filter(q => /purlin|girt/i.test(q.item) && /^\d?[ZC]\d/i.test(q.section)), base = n => (all.find(q => q.item.startsWith(n)) || {}).section || null;
  const pur = base('Roof purlins'), girt = base('Side wall girts'), pipes = (s.quantities || []).some(q => /^Separate (roof|eave) struts/.test(q.item));
  // attachments are drawn with their own sections, and the sheets name the eave purlin when there are no separate struts
  const odd = all.filter(q => !/^(canopy|parapet|fascia|lean-to)\b/i.test(q.item) && !(/^eave purlins/i.test(q.item) && !pipes) && q.section !== (/girt/i.test(q.item) ? girt : pur));
  if (at) { const o = pdOther(odd, at); return o.left.length ? { ...o, issues: pdHeavyIssue(o.left, pur, girt, design) } : { ...o, issues: [] }; }
  return pdHeavyIssue(odd, pur, girt, design);
}
function pdHeavyIssue(odd, pur, girt, design) {
  if (!odd.length) return [];
  const text = `the sheets show one section for all purlins (${pur || 'none'}) and one for all girts (${girt || 'none'}), but the design has other sections here: ${odd.map(q => `${q.item.replace(/\s*\(extra thickness[^)]*\)/i, '')} = ${q.section}, ${q.qty}`).join('; ')}`;
  return [{ ...pdIssue(PD_HEAVY, text), severity: design ? 'blocking' : 'warning' }];
}
const PD_ATT_NAME = { canopy: 'CANOPY', parapet: 'PARAPET', fascia: 'FASCIA', leanto: 'LEAN-TO' }, PD_ATT_AR = { canopy: 'الكانوبي', parapet: 'الباراپت', fascia: 'الفاشيا', leanto: 'اللين تو' };

/** canopies, parapets, fascias and lean-tos on the side walls, as RAFCO-Frame lays them out (attach.py, cad3d.py att_3d): the same steel at every grid line of the attachment.
    The numbers and lengths in its quantities prove each layout; when they differ nothing is drawn. Needs a drawing tool that reads "attachments". */
function pdAttach(s, items, g) {
  const near = (a, b, e) => Math.abs(a - b) <= e, r1 = v => Math.round(v * 10) / 10, o = { sections: {}, attachments: [], carried: [], missing: [], issues: [] }, qty = t => (s.quantities || []).find(v => String(v.item).startsWith(t));
  for (const it of items) {
    const T = it.tag, name = PD_ATT_NAME[it.type], no = (ar, en) => ({ why: [{ ar: `${PD_ATT_AR[it.type]}: ${ar}`, en: `${name.toLowerCase()}: ${en}` }] });
    const m = /^GL (\d+)-(\d+)$/.exec(it.lines || ''), left = it.wall === 'left', w = pdMm(it.width), h = pdMm(it.height), sl = Number(it.slope), title = name[0] + name.slice(1).toLowerCase();
    if (!m || !['left', 'right'].includes(it.wall) || !(w >= 0) || !(h > 0) || !(sl >= 0) || !g.gl[m[2] - 1] || !(g.sp > 0) || !(g.gsp > 0)) return no('بيانات النتيجة مش مقروءة', 'the result cannot be read');
    const gl = g.gl.slice(m[1] - 1, +m[2]), ys = g.y.slice(m[1] - 1, +m[2]), len = ys[ys.length - 1] - ys[0], bad = () => no('أماكن الأجزاء مش راكبة على الكميات', 'the positions do not match the quantities');
    if (gl.length < 2) return no('لازم يكون على باكية واحدة على الأقل', 'it must cover at least one bay');
    // steel from its count and lengths, purlins or girts from their number and total length
    const nos = q => { const v = /^(\d+) nos (?:x )?\(?([\d.]+) m(?: \+ ([\d.]+) m\))?$/.exec((q || {}).qty || ''); return v && +v[1] === gl.length ? [+v[2] * 1000, +v[3] * 1000] : null; };
    const lines = (q, n) => { const v = /^(\d+) lines x ([\d.]+) m$/.exec((q || {}).qty || ''), z = /^[ZC]\d\S*/i.exec((q || {}).section || ''); return v && z && +v[1] === n && near(v[2] * 1000, len, 60) ? z[0] : null; };
    const X = v => r1(left ? -v : g.W + v), ur = { ratio: it.ur ?? null, ratio_source: it.ur != null ? 'RF' : null }, id = k => `${T}-${k}`, sc = k => `S-${T}-${k}`;      // the client set takes every section name for a size, so a section and a member never share a name
    const add = (k, sec, from, to, role, x) => ({ id: id(k), section: sc(sec), from, to, role, start_connection: null, end_connection: null, ...ur, ...x }), members = [], rails = [];
    const rail = (k, section, at, side) => rails.push({ member: id(k), section, at: at.map(r1), ...(side ? { side } : {}) }), apart = u => u.every((v, i) => v > 0 && (!i || v - u[i - 1] >= 200));
    if (it.type === 'canopy') {
      const B = pdBu(it.section), n = Math.floor(w / g.sp + 1e-9) + 1, u = Array.from({ length: n }, (_, i) => Math.min(w - 100, 250 + i * g.sp)), k = Math.hypot(1, sl), z = lines(qty(`Canopy ${T} purlins`), n), L = nos(qty(`Canopy ${T} beams`));
      if (!B) return no('القطاع مش مقروء', 'the section cannot be read'); if (!z || !L || !near(L[0], w * k, 6) || !apart(u)) return bad();
      o.sections[sc('B')] = B; members.push(add('CB', 'B', [X(0), h], [X(w), r1(h - w * sl)], 'beam', { line: 'top' })); rail('CB', z, u.map(v => v * k));
    } else if (it.type === 'leanto') {
      const [R, C] = String(it.section).split(' / ').map(pdBu), ho = h - w * sl, k = Math.hypot(1, sl), Lr = w * k, L = nos(qty(`Lean-to ${T} frames`)); if (!R || !C) return no('القطاع مش مقروء', 'the section cannot be read');
      const dc = C.depth[0], n = Math.floor(Lr / g.sp + 1e-9) + 1, ng = Math.max(0, Math.floor((ho - 300) / g.gsp)), u = Array.from({ length: n }, (_, i) => Math.min(w - dc - 120, 250 + i * g.sp)), zg = Array.from({ length: ng }, (_, i) => (i + 1) * g.gsp);
      const z = lines(qty(`Lean-to ${T} purlins`), n), c = ng ? lines(qty(`Lean-to ${T} wall girts`), ng) : ''; if (z == null || c == null || !L || !near(L[0], Lr, 6) || !near(L[1], ho, 6) || !apart(u)) return bad();
      o.sections[sc('R')] = R; o.sections[sc('C')] = C;
      members.push(add('LR', 'R', [X(0), h], [X(w - dc), r1(h - (w - dc) * sl)], 'beam', { line: 'top' }), add('LC', 'C', [X(w - dc / 2), 0], [X(w - dc / 2), r1(ho)], 'column', { base: null }));
      rail('LR', z, u.map(v => v * k)); if (ng) rail('LC', c, zg);
      o.issues.push(pdIssue(`${T}-BR`, `${T}: the bracing of the lean-to is not given by RAFCO-Frame`)); o.missing.push({ path: `attachments.${T}.bracing`, why: 'RAFCO-Frame gives no bracing for the lean-to' });
    } else {
      // a parapet post stands on the top of the wall column, a fascia post at the end of its bracket: the outer face of the post is the line that is given
      const fascia = it.type === 'fascia', q = qty(`${title} ${T} posts`), [P, K] = String((q || {}).section || '').split(' / ').map(pdBu), L = nos(q), n = Math.ceil(h / g.gsp - 1e-9) + 1, z = lines(qty(`${title} ${T} girts`), n);
      if (!P || (fascia && !K)) return no('القطاع مش مقروء', 'the section cannot be read'); if (!z || !L || !near(L[0], h, 6)) return bad();
      const wall = g.roof(left ? 0 : g.W), z0 = r1(fascia ? wall - 150 : wall + 140), d = P.depth[0], xp = X(fascia ? w + d / 2 : -d / 2), at = Array.from({ length: n }, (_, i) => 150 + i * (h - 300) / Math.max(n - 1, 1)); if (!apart(at)) return bad();
      o.sections[sc('P')] = P; if (fascia) { o.sections[sc('K')] = K; members.push(add('FB', 'K', [X(0), z0], [X(w), z0], 'beam', { line: 'top' })); }
      members.push(add('P', 'P', [xp, z0], [xp, r1(z0 + h)], 'parapet')); rail('P', z, at);
    }
    // the frames of RAFCO-Frame are designed with the forces of the attachment on their columns (attach.py assign_kinds, apply_nodes)
    o.attachments.push({ id: T, type: it.type === 'leanto' ? 'lean_to' : it.type, cross_grid: g.sides[left ? 0 : 1], grids: gl, members, rails, in_frame_design: true, cladding: null });
    o.carried.push({ tag: T, grids: gl, name }); o.missing.push({ path: `attachments.${T}`, why: `the connections of the ${name.toLowerCase()}, its sheeting and its gutter are not in the data` });
  }
  return o;
}

/** portal frames in the side walls in place of rods, as RAFCO-Frame places them (portal.py, cad3d.py portal_3d): two columns 250 mm clear of the grid lines of the bay, a beam between them, and knee braces if asked for */
function pdPortal(s, g) {
  const w = s.wall_bracing, no = (ar, en) => ({ why: [{ ar: 'تربيط Portal: ' + ar, en: 'portal wall bracing: ' + en }] }), pl = String(w.section || '').split('/').map(pdPlate), h = pdMm(w.h), bays = (w.bays || []).map(Number), walls = [[w.walls?.first, g.sides[0]], [w.walls?.last, g.sides[1]]].filter(([k]) => k && k !== 'x').map(([, n]) => n);
  if (pl.length !== 3 || pl.some(p => !p) || !(h > 0) || h > g.eave || !bays.length || bays.some(b => !g.gl[b]) || !walls.length) return no('بيانات النتيجة مش مقروءة', 'the result cannot be read');
  const len = b => g.y[b] - g.y[b - 1], q = (s.quantities || []).find(v => String(v.item).startsWith('Side wall portal frames')), n = /^(\d+) nos x \(2 x ([\d.]+) m \+ ([\d.]+) m\)$/.exec((q || {}).qty || ''), kb = /^SHS ([\d.]+)x([\d.]+)$/i.exec(pdText(w.knee)), braced = w.system === 'portal_knee';
  if (!n || +n[1] !== bays.length * walls.length || Math.abs(n[2] * 1000 - h) > 51 || Math.abs(n[3] * 1000 - Math.max(...bays.map(len))) > 51) return no('العدد والأطوال مش راكبة على الكميات', 'the numbers and lengths do not match the quantities');
  if (braced !== !!kb) return no('قطاع الـ Knee brace مش مقروء', 'the knee brace cannot be read');
  const d = pl[1].b, top = Math.round((h + d / 2) * 10) / 10, ur = { ratio: w.ur ?? null, ratio_source: w.ur != null ? 'RF' : null }, by = new Map(), sections = { 'PF-S': { kind: 'built_up', top: { ...pl[0] }, bottom: { ...pl[2] }, web_t: pl[1].t, depth: [d] }, ...(kb ? { 'PF-K': { kind: 'hollow', name: `SHS ${kb[1]}x${kb[1]}x${kb[2]}`, h: +kb[1], b: +kb[1], t: +kb[2] } } : {}) };
  // the knee brace is shorter in a short bay, so those bays are a portal of their own
  for (const b of bays) { const leg = kb ? Math.round(Math.min(0.25 * (len(b) - 500 - 2 * d), 0.25 * h, 1200)) : 0; by.set(leg, [...(by.get(leg) || []), b]); }
  return { walls, sections, portals: [...by].map(([leg, list], i) => ({ id: `PF${i + 1}`, cross_grids: walls, bays: list.sort((a, b) => a - b).map(b => [g.gl[b - 1], g.gl[b]]), column: { section: 'PF-S', offset: 250 + d / 2, z_base: 0, z_top: top, base: null, stitch: null, ...ur },
    beams: [{ id: `PF${i + 1}-B`, section: 'PF-S', level: top, connection: null, ...ur }], knee_brace: kb ? { section: 'PF-K', leg, connection: null, ...ur } : null })) };
}

/** hot rolled channels of the stairs, name in the result -> flange width, web, flange. Each one was checked against the weight that RAFCO-Frame has for it */
const PD_PFC = { 'PFC 150x75': [150, 75, 5.5, 10], 'PFC 180x75': [180, 75, 6, 11], 'PFC 200x75': [200, 75, 6, 12.5], 'PFC 230x75': [230, 75, 6.5, 12.5], 'PFC 250x90': [250, 90, 8, 15], 'PFC 300x90': [300, 90, 9, 15.5] };
const PD_FLOOR = { deck: { sp: 2.5, max: 3, qty: 'STEEL DECK', deck: { type: 'metal deck', sheet_t: 0.9, thickness: 120, rib_height: 51 } }, grating: { sp: 1.2, max: 1.5, qty: 'STEEL GRATING', deck: { type: 'grating', sheet_t: null, thickness: null } }, chequered: { sp: 0.8, max: 1, qty: 'CHEQUERED', deck: { type: 'plate', sheet_t: 8, thickness: null } } };

/** the mezzanines inside the building, laid out as RAFCO-Frame lays them out (mezz.py, mezz_draw.py, stair.py). The lengths and numbers in its quantities prove each layout; when they differ nothing is drawn.
    -> null (no mezzanine), { why } or the parts of the design data */
function pdMezz(s, f, g) {
  const items = (s.mezzanine || {}).items || [], raw = pdText(typeof f.mezzanine === 'object' ? JSON.stringify(f.mezzanine) : f.mezzanine); if (!items.length && !raw) return null;
  const no = (ar, en) => ({ why: [{ ar: 'الميزانين: ' + ar, en: 'mezzanine: ' + en }] }); let rows; try { rows = JSON.parse(raw); } catch (e) { rows = null; }
  if (!Array.isArray(rows) || rows.length !== items.length || rows.some(r => /beside/i.test(`${r.where} ${r.support}`))) return no('الجدول مش مطابق للنتيجة', 'the table does not match the result');
  const o = { sections: {}, columns: [], plans: [], elevations: [], stairs: [], issues: [], grids: [], carried: [] }, near = (a, b, e) => Math.abs(a - b) <= e, blank = v => v == null || /^(auto|)$/i.test(pdText(v));
  const bu = t => { const m = /^BU ([\d.]+)X([\d.]+)\/([\d.]+)X([\d.]+)$/i.exec(pdText(t)); return m && { kind: 'built_up', top: { b: +m[1], t: +m[2] }, bottom: { b: +m[1], t: +m[2] }, web_t: +m[4], depth: [+m[3]] }; };
  for (const [i, it] of items.entries()) {
    const r = rows[i], T = it.tag, F = PD_FLOOR[it.floor], m = /^GL (\d+)-(\d+)$/.exec(it.lines || ''), q = t => (s.quantities || []).find(v => v.item === `Mezzanine ${T} ${t}`), level = pdMm(it.level), across = it.main_dir === 'across';
    const MB = bu(it.main), SB = bu(it.secondary), MC = bu(it.column); if (!F || !m || !MB || !SB || !MC || !g.gl[m[2] - 1]) return no('بيانات النتيجة مش مقروءة', 'the result cannot be read');
    // a length or a stair that was set freely in the 3D preview (RAFCO-Frame 1.0.11.3): the result gives the lines along the building, the lines with own columns, the opening and the place of the stair, in m
    const set = v => pdText(v) !== '', free = Array.isArray(it.y), P = it.stair_at, nums = (v, n) => Array.isArray(v) && (!n || v.length === n) && v.every(z => typeof z === 'number' && isFinite(z));
    if (!free && (set(r.y_from) || set(r.y_to) || /^side$/i.test(pdText(r.stair_type)) || ['stair_x', 'stair_y', 'stair_rot'].some(c => set(r[c])) || pdYes(r.stair_mirror))) return no('طوله أو سلمه متحدد بحرية في المعاينة 3D، والنتيجة دي مفيهاش مكانهم', 'its length or its stair was set freely in the 3D preview, and this result does not give their places');
    if (free && (!nums(it.y) || it.y.length < 2 || it.y.some((v, n) => n && v <= it.y[n - 1]) || (it.own_lines && !nums(it.own_lines)) || (it.opening && !nums(it.opening, 4)))) return no('أماكن خطوطه أو فتحته في النتيجة مش مقروءة', 'the places of its lines or its opening in the result cannot be read');
    const k0 = m[1] - 1, k1 = m[2] - 1, ys = free ? it.y.map(pdMm) : g.y.slice(k0, k1 + 1), [x0, x1] = it.x.map(pdMm), gl = v => g.y.findIndex(q => near(q, v, 50)), ownY = v => gl(v) < 0;   // a line between the frames has a column of its own at every place
    const onF = (x, v) => it.support === 'frame' && !ownY(v) && g.mainX.some(q => near(q, x, 50)), onX = x => ys.some(v => onF(x, v)), GA = ys.filter(v => !ownY(v)).map(v => g.gl[gl(v)]);
    if (free && it.support === 'frame' && ys.filter(ownY).some(v => !(it.own_lines || []).some(q => near(pdMm(q), v, 1))) || (it.own_lines || []).some(q => !ys.some(v => ownY(v) && near(pdMm(q), v, 1)))) return no('خطوط أعمدته المستقلة مش راكبة على طوله', 'the lines with its own columns do not match its length');
    // column lines across
    let xs = [];
    if (!blank(r.col_grid)) xs = [...new Set([x0, x1, ...pdText(r.col_grid).split(/[,;\s]+/).map(v => pdMm(v)).filter(v => v > x0 && v < x1)])].sort((a, b) => a - b);
    else { const fix = [x0, ...g.mainX.filter(v => v > x0 + 50 && v < x1 - 50), x1]; fix.forEach((b, k) => { if (!k) return xs.push(b); const a = fix[k - 1], n = Math.max(1, Math.ceil((b - a) / 7500 - 1e-6)); for (let j = 1; j <= n; j++) xs.push(Math.round(a + (b - a) * j / n)); }); }
    if (it.support !== 'frame' && ys.some(v => !ownY(v)) && xs.some(x => g.mainX.some(v => near(v, x, 50)))) return no('أعمدته المستقلة على خط أعمدة المبنى، ومكانها جنبها مش مكتوب في النتيجة', 'its own columns stand on a line of building columns, and the result does not give their place beside them');
    if (xs.some(onX)) o.carried.push(...GA);
    // beams: main between the columns, secondary between the main beams
    const spans = across ? xs : ys, Lm = Math.max(...spans.slice(1).map((v, k) => v - spans[k])), sp0 = Math.min(blank(r.sec_sp) ? F.sp : Number(r.sec_sp), F.max) * 1000, spa = Lm / Math.max(1, Math.ceil(Lm / sp0 - 1e-6)), at = [];
    spans.slice(1).forEach((b, k) => { const a = spans[k], n = Math.max(1, Math.ceil((b - a) / spa - 1e-6)); for (let j = 0; j < n; j++) at.push(Math.round((a + (b - a) * j / n) * 10) / 10); }); at.push(spans[spans.length - 1]);
    const len = t => parseFloat((q(t) || {}).qty), Lx = x1 - x0, Ly = ys[ys.length - 1] - ys[0], nc = ys.reduce((n, v) => n + xs.filter(x => !onF(x, v)).length, 0), gap = /@\s*([\d.]+)/.exec((q('secondary beams') || {}).qty || '');
    if (!near(len('main beams') * 1000, across ? Lx * ys.length : Ly * xs.length, 60) || (!it.opening && !near(len('secondary beams') * 1000, at.length * (across ? Ly : Lx), 60)) || !gap || !near(gap[1] * 1000, spa, 6) || parseInt((q('columns') || {}).qty, 10) !== nc) return no('أماكن الكمرات والأعمدة مش راكبة على الكميات', 'the beam and column positions do not match the quantities');
    const id = k => `${T}-${k}`; Object.assign(o.sections, { [id('MB')]: MB, [id('SB')]: SB, [id('MC')]: MC }); const ms = [], line = (n, sec, a, b, role) => ms.push({ id: `${sec}${n}`, section: id(sec), from: a, to: b, role, ratio: null, ratio_source: null });
    // the opening of the stair: two trimmers from main beam to main beam, two headers between them. a = along the main beams, s = along the secondary beams
    const Q = it.opening && (across ? { a: [0, 1], s: [2, 3] } : { a: [2, 3], s: [0, 1] }), A = Q && Q.a.map(n => pdMm(it.opening[n])), B = Q && Q.s.map(n => pdMm(it.opening[n])), rows2 = across ? ys : xs, bay = Q ? rows2.findIndex((v, k) => k && v >= B[1] - 1) : -1, pt = (a, v) => (across ? [a, v] : [v, a]);
    if (Q) { const cut = n => { const w = q(n), z = /^2 nos x ([\d.]+) m$/.exec((w || {}).qty || ''), c = bu((w || {}).section); return z && c && { c, L: z[1] * 1000 }; }, OH = cut('opening headers'), OT = cut('opening trimmers');
      if (bay < 1 || B[0] < rows2[bay - 1] - 1 || B[1] <= B[0] || A[1] <= A[0] || spans.some(v => v > A[0] + 1 && v < A[1] - 1) || !OH || !OT || !near(OH.L, A[1] - A[0], 12) || !near(OT.L, rows2[bay] - rows2[bay - 1], 12)) return no('فتحة السلم مش راكبة على الكميات أو على باكية واحدة', 'the opening of the stair does not match the quantities or one bay of beams');
      Object.assign(o.sections, { [id('OH')]: OH.c, [id('OT')]: OT.c }); }
    // in the bay of the opening (1.0.11.3) a trimmer replaces a secondary closer than 250; where that breaks the grid of the short beams behind the headers, they stand at equal spaces between the trimmers
    const byT = a => Q && A.some(z => Math.abs(z - a) < 250), nShort = Q ? Math.ceil((A[1] - A[0]) / spa - 1e-6) : 0, short = !Q ? [] : at.some(byT) ? Array.from({ length: nShort - 1 }, (_, k) => Math.round((A[0] + (A[1] - A[0]) * (k + 1) / nShort) * 10) / 10) : at.filter(a => a > A[0] && a < A[1]);
    if (across) ys.forEach(y => xs.slice(1).forEach((x, k) => line(ms.length + 1, 'MB', [xs[k], y], [x, y], 'main'))); else xs.forEach(x => ys.slice(1).forEach((y, k) => line(ms.length + 1, 'MB', [x, ys[k]], [x, y], 'main')));
    const put = (a, p, z) => z - p > 1 && line(ms.length + 1, 'SB', pt(a, p), pt(a, z), 'joist'); at.forEach(a => rows2.slice(1).forEach((v, k) => { if (!Q || k + 1 !== bay || !(byT(a) || (a > A[0] && a < A[1]))) put(a, rows2[k], v); }));
    short.forEach(a => { put(a, rows2[bay - 1], B[0]); put(a, B[1], rows2[bay]); });
    if (Q && !near(len('secondary beams') * 1000, ms.filter(m => m.section === id('SB')).reduce((n, m) => n + Math.hypot(m.to[0] - m.from[0], m.to[1] - m.from[1]), 0), 60)) return no('المدادات حوالين فتحة السلم مش راكبة على الكميات', 'the secondary beams around the opening of the stair do not match the quantities');
    // 'joist': the drawing tool makes a section sheet for each 'beam' line, and on one as short as these it draws the far beams outside the sheet. Marks and sizes are on the plan
    if (Q) { A.forEach(a => line(ms.length + 1, 'OT', pt(a, rows2[bay - 1]), pt(a, rows2[bay]), 'joist')); B.forEach(v => line(ms.length + 1, 'OH', pt(A[0], v), pt(A[1], v), 'joist')); }
    const fl = q(`floor (${it.floor})`); if (!fl || !pdText(fl.section).startsWith(F.qty)) return no('نوع الأرضية مش مقروء', 'the floor cannot be read');
    o.plans.push({ id: T, title: `MEZZANINE ${T} FRAMING PLAN`, kind: 'floor', level, members: ms, deck: { text: fl.section, ribs: across ? 'x' : 'y', areas: [[x0, ys[0], x1, ys[ys.length - 1]]], ...F.deck }, ...(Q ? { openings: [{ box: across ? [A[0], B[0], A[1], B[1]] : [B[0], A[0], B[1], A[1]], text: 'STAIR OPENING' }] } : {}), loads: { live: it.LL }, ...(g.isNew ? { in_frame_design: it.support === 'frame' ? true : null } : {}) });
    for (const y of ys) for (const x of xs) if (!onF(x, y)) o.columns.push({ id: `${T}-C${o.columns.length + 1}`, x, y, section: id('MC'), web_along: 'x', z_base: 0, z_top: level, base: null });
    // a grid of its own for a column line that has none
    const gx = x => ([...g.grids, ...o.grids].find(v => near(v.x, x, 1)) || {}).name; for (const x of xs) if (!onX(x) && !gx(x)) o.grids.push({ name: 'M' + (o.grids.length + 1), x });
    // bracing: from 1.0.11.3 the result gives it, on line x from y0 to y1 and on line y0 from x to x_across. Before that: in the bay of the stair, along the first line of its own columns and across to the next
    const st = pdText(r.stair).toLowerCase(), none = /^(none|no|0)$/.test(st), sb = /^(\d+)\s*-\s*(\d+)$/.exec(st), lo = v => Math.min(k1, Math.max(k0, v)), a = none || !sb ? k0 : lo(Math.min(sb[1], sb[2]) - 1), b = Math.max(a + 1, none || !sb ? k0 + 1 : lo(Math.max(sb[1], sb[2]) - 1));
    const rod = /ROD\s*([\d.]+)/.exec((q('bracing') || {}).section || ''), R = free ? it.brace || {} : null, at1 = (l, v) => l.find(z => near(z, pdMm(v), 1)), xb = free ? at1(xs, R.x) : xs.find(x => !onX(x)), xn = free ? at1(xs, R.x_across) : xs[xs.indexOf(xb) + 1] ?? xs[xs.indexOf(xb) - 1], [ya, yb] = free ? (nums(R.y, 2) ? R.y.map(v => at1(ys, v)) : []) : [g.y[a], g.y[b]];
    if (!rod || xb == null || xn == null || xn === xb || ya == null || yb == null || ya >= yb || (!free && b > k1) || (free && (parseInt(q('bracing').qty, 10) !== 4 || onX(xb) || Math.abs(xs.indexOf(xb) - xs.indexOf(xn)) !== 1))) return no('التربيط مش مقروء', 'the bracing cannot be read');
    o.sections[id('VB')] = { kind: 'rod', name: 'ROD ' + rod[1], d: +rod[1] };
    const el = (n, sec, p, z, role, extra) => ({ id: n, section: id(sec), from: p, to: z, role, ratio: null, ratio_source: null, ...extra }), cross = (p, z) => [el('VB1', 'VB', [p, 0], [z, level], 'brace'), el('VB2', 'VB', [z, 0], [p, level], 'brace')];
    const elev = (n, along, at, us, own, beam, br) => o.elevations.push({ id: `${T}-E${n}`, title: `MEZZANINE ${T} ELEVATION`, along, at, ground: 0, levels: [0, level], members: [...us.filter(own).map((u, k) => el('C' + (k + 1), 'MC', [u, 0], [u, level], 'column', along === 'y' ? { flange_in_plane: true } : {})), ...us.slice(1).map((u, k) => el('B' + (k + 1), beam, [us[k], level], [u, level], 'beam', { line: 'top' })), ...br] });
    const own = x => !onX(x), ga = ownY(ya) ? null : g.gl[gl(ya)], rest = GA.filter(n => n !== ga);
    if (ga) elev(1, 'x', [ga], xs, own, across ? 'MB' : 'SB', cross(Math.min(xb, xn), Math.max(xb, xn)));
    else o.plans[o.plans.length - 1].vertical_bracing = [{ id: 'VB1', type: 'X', section: id('VB'), from: [Math.min(xb, xn), ya], to: [Math.max(xb, xn), ya], z0: 0, z1: level, ratio: null, ratio_source: null, connection: null }];   // no grid there: the drawing tool draws the section of that line itself
    if (rest.length) elev(2, 'x', rest, xs, own, across ? 'MB' : 'SB', []);
    elev(3, 'y', [gx(xb)], ys, () => true, across ? 'SB' : 'MB', cross(ya, yb)); const others = xs.filter(x => own(x) && x !== xb).map(gx); if (others.length) elev(4, 'y', others, ys, () => true, across ? 'SB' : 'MB', []);
    // stair
    const z = it.stair; if (!z) { if (!none) return no('السلم مش موجود في النتيجة', 'the stair is not in the result'); continue; }
    const c = PD_PFC[z.stringer], nf = z.flights, w = pdMm(z.width), gp = 100, go = z.going_mm, sideways = z.type === 'side';
    if (free && (!P || ![P.x, P.y, P.rot].every(Number.isFinite))) return no('مكان السلم مش موجود في النتيجة', 'the result does not give the place of the stair');
    const turn4 = free ? (Math.round(P.rot * 10) / 10 % 360 + 360) % 360 : 0; if (turn4 % 90) return no(`السلم ملفوف ${turn4} درجة، وأداة الكاد بترسمه على 0 أو 90 أو 180 أو 270 بس`, `the stair is turned ${turn4} degrees, and the drawing tool draws it at 0, 90, 180 or 270 only`);
    if (c && ['L', '3', 'side'].includes(z.type) && !g.isNew) return { why: [pdNewer('الميزانين: سلم ' + z.type, `mezzanine: a stair of type ${z.type}`)] };
    if (!c || !['straight', 'U', 'L', '3', ...(free ? ['side'] : [])].includes(z.type) || nf > 3 || (!sideways && z.type !== 'straight' && nf !== (z.type === '3' ? 3 : 2))) return no('السلم ده (' + z.type + ') أداة الكاد لسه ما بترسمهوش', `the drawing tool cannot draw this stair yet (${z.type})`);
    const per = Array.from({ length: nf }, (_, k) => Math.floor(z.risers / nf) + (k < z.risers % nf ? 1 : 0)), flights = []; let u = 0, h = 0;
    // centre line of each flight from the foot of the first one, u along it and q across (stair.py layout); the drawing tool wants the corner of the flight
    const dirs = z.type === 'straight' || sideways ? Array(nf).fill([1, 0]) : [[1, 0], ...(z.type === 'U' ? [[-1, 0]] : [[0, 1], [-1, 0]].slice(0, nf - 1))], feet = []; let q0 = 0;
    per.forEach((n, k) => { const last = k === nf - 1, [du, dq] = dirs[k], run = (n - 1) * go, z1 = last ? level : Math.round((h + n * level / z.risers) * 10) / 10, half = !last && z.type === 'U', turned = last && sideways;   // a side stair ends on a landing of its own, 200 deeper than the flight is wide, beside the floor edge
      flights.push({ id: String(k + 1), z0: h, z1, risers: n, going: go, landing: last && !sideways ? go : w, x0: dq ? u - w / 2 : u, direction: du || dq, offset: dq ? q0 + w / 2 : q0, ...(dq ? { axis: 'v' } : {}), ...(half ? { landing_width: 2 * w + gp } : turned ? { landing_width: w + 200 } : {}) });
      h = z1; if (turned) feet.push([k, u + run, q0 - w / 2], [k, u + run + w, q0 - w / 2]); if (last) return; const eu = u + du * run, eq = q0 + dq * run, cu = eu + du * w / 2, cq = eq + dq * w / 2, turn = dirs[k + 1];
      if (sideways) { feet.push([k, eu + w, eq - w / 2], [k, eu + w, eq + w / 2]); u = eu + w; return; }
      if (du) feet.push([k, cu + du * w / 2, eq - w / 2], [k, cu + du * w / 2, half ? eq + 1.5 * w + gp : eq + w / 2]); else feet.push([k, cu - w / 2, cq + dq * w / 2], [k, cu + w / 2, cq + dq * w / 2]);
      if (turn[0] === du && turn[1] === dq) { u = eu + du * w; q0 = eq + dq * w; } else if (half) { u = eu; q0 = eq + w + gp; } else { u = cu + turn[0] * w / 2; q0 = cq + turn[1] * w / 2; } });
    // its place (cad3d.py stair_place): beside the floor where there is room, otherwise under it; there RAFCO-Frame gives no opening in the floor
    const run2 = nf > 1 ? (per[1] - (nf === 2 ? 0 : 1)) * go : 0, off = z.type === 'U' ? 300 + 1.5 * w + gp : z.type === 'L' ? w / 2 + run2 : z.type === '3' ? 300 + 1.5 * w + run2 : 300 + w / 2, side = x1 + off + w / 2 <= g.W - 300 ? [x1 + off, -1] : x0 - off - w / 2 >= 300 ? [x0 - off, 1] : null, [sx, sd] = side || [x1 - w / 2 - 200, -1], by = `GL ${g.gl[a]} TO GL ${g.gl[b]}`;
    // U and V: where the stair's own u and q run in the building, and the point u = 0, q = 0. From 1.0.11.3 the result gives the point where the stair arrives, the walking direction there and the mirror:
    // not mirrored, q is to the left of u, seen from above. A side stair climbs along the floor edge and is left at a right angle: its q runs into the floor
    const E = [[1, 0], [0, 1], [-1, 0], [0, -1]], left = v => [-v[1] + 0, v[0]], back = v => [-v[0] + 0, -v[1] + 0], flip = free && pdYes(P.mirror); let U = [0, 1], V = [sd, 0], O = [sx, g.y[a] + 200];
    if (free) { const R = E[turn4 / 90], f1 = flights[nf - 1], n1 = f1.risers - 1, [du, dq] = dirs[nf - 1];
      const end = sideways ? [u + n1 * go + w / 2, w / 2 + 200] : [u + du * (n1 + 1) * go, q0 + dq * (n1 + 1) * go];   // the arrival in u and q
      if (sideways) { V = R; U = flip ? left(R) : back(left(R)); } else if (du) { U = du > 0 ? R : back(R); V = flip ? back(left(U)) : left(U); } else { V = dq > 0 ? R : back(R); U = flip ? left(V) : back(left(V)); }
      O = [0, 1].map(n => pdMm([P.x, P.y][n]) - end[0] * U[n] - end[1] * V[n]); }
    const at2 = (pu, pq) => [0, 1].map(n => Math.round((O[n] + pu * U[n] + pq * V[n]) * 10) / 10), word = v => (v[0] + v[1] > 0 ? '+' : '-') + (v[0] ? 'x' : 'y'), where = free ? '' : ` IN BAY ${by}, ${side ? 'BESIDE' : 'UNDER'} THE FLOOR`;
    if (!side && !free) o.issues.push({ id: `${T}-ST`, severity: 'blocking', ref: 'rafco-frame', text: `${T}: the stair stands under the floor and the opening for it is not given`, found_by: 'source', resolved_by: null, resolved_at: null });
    const posts = feet.map(([k, pu, pq]) => { const [x, v] = at2(pu, pq); return { k, x: Math.round(x), y: Math.round(v), z: flights[k].z1 }; });
    if (posts.length) { const h = /^SHS (\d+)x(\d+)x([\d.]+)$/i.exec(z.post || ''), want = q(`landing posts (${posts.length})`); if (!h || !want || !near(parseFloat(want.qty) * 1000, posts.reduce((n, v) => n + v.z, 0), 60)) return no('أعمدة بسطة السلم مش راكبة على الكميات', 'the landing posts do not match the quantities');
      o.sections[id('LP')] = { kind: 'hollow', name: z.post, h: +h[1], b: +h[2], t: +h[3] }; posts.forEach((v, k) => o.columns.push({ id: `${T}-LP${k + 1}`, x: v.x, y: v.y, section: id('LP'), web_along: 'x', z_base: 0, z_top: v.z, base: null })); }
    const b2 = PD_PFC[z.landing_beam], lb = g.isNew && posts.length && b2 ? id('LB') : null; if (lb) o.sections[lb] = { kind: 'hot_rolled', name: z.landing_beam, h: b2[0], b: b2[1], tw: b2[2], tf: b2[3], channel: true };
    o.sections[id('ST')] = { kind: 'hot_rolled', name: z.stringer, h: c[0], b: c[1], tw: c[2], tf: c[3], channel: true };
    o.stairs.push({ id: T, title: `MEZZANINE ${T} STAIR${where}`, width: w, stringer: id('ST'), flights, ratio: z.ur, ratio_source: 'RF', tread: 'CHEQUERED PLATE 6 mm + ANGLES' + (posts.length ? `. LANDING BEAMS ${z.landing_beam}, POSTS ${z.post}` : ''), handrail: null, plan: T, ...(!g.isNew ? {} : { placement: { at: at2(0, -w / 2), u: word(U), v: word(V) }, bottom_connection: null, top_connection: null,
      landings: (sideways ? flights : flights.slice(0, -1)).map((q, k) => ({ flight: q.id, beam: lb, posts: posts.flatMap((v, i) => (v.k === k ? [`${T}-LP${i + 1}`] : [])), ratio: z.ur ?? null, ratio_source: z.ur != null ? 'RF' : null })) }) });
  }
  return o;
}

/** interior column positions in metres: "12", "8, 16" from grid A, or spans "15.75+13.75" */
function pdInterior(v, span, n) {
  const t = pdText(v).replace(/[،;]/g, ',').replace(/(\d)\s*(m|م)(?=\s*(,|\+|$))/gi, '$1'); if (!t || n < 1) return [];
  if (t.includes('+') || t.includes('@')) { const p = []; for (const q of t.split('+')) { const m = /^\s*(\d+)\s*@\s*([\d.]+)\s*$/.exec(q); if (m) for (let i = 0; i < +m[1]; i++) p.push(+m[2]); else p.push(Number(q)); }
    let x = 0; return p.slice(0, -1).map(q => (x += q)); }
  return t.split(/[,\s]+/).filter(Boolean).map(Number).filter(x => x > 0 && x < Number(span)).sort((a, b) => a - b);
}

/** use ratios per frame title, one list per member in the order the engine writes them */
/** the columns that are left out and the beams that carry the roof there. RAFCO-Frame designs the frames beside the opening with the reactions of the beam (jack.py, support) */
function pdJack(s, g) {
  const no = (ar, en) => ({ why: [{ ar, en }] }), gone = {}, beams = [], sections = {}, inner = g.mainX.slice(1, -1).map(g.gx);
  for (const b of s.jack.beams) {
    const m = /^GL (\d+)-(\d+)$/.exec(pdText(b.lines)), S = pdBu(b.section), a = m && g.gl.indexOf(m[1]), e = m && g.gl.indexOf(m[2]), over = m && a >= 0 && e > a + 1 ? g.gl.slice(a + 1, e) : null, q = (s.quantities || []).find(v => new RegExp(`^Jack Beam ${b.tag} on GL ${b.grid} `, 'i').test(v.item));
    if (!over || !S || !inner.includes(b.grid) || !(Math.abs(g.y[e] - g.y[a] - Number(b.L) * 1000) < 6) || !q || pdText(q.section) !== pdText(b.section) || [...(b.removed || [])].sort().join() !== over.map(n => `${n}/${b.grid}`).sort().join()) return no('مكان أو قطاع كمرة الـ Jack مش مقروء', 'the place or the section of the jack beam cannot be read');
    for (const n of over) (gone[n] = gone[n] || []).push(b.grid);
    sections[b.tag + '-S'] = S; beams.push({ id: b.tag, cross_grid: b.grid, from_grid: m[1], to_grid: m[2], section: b.tag + '-S', top: null, ratio: b.ur ?? null, ratio_source: b.ur != null ? 'RF' : null, start_connection: null, end_connection: null, seat_connection: null, in_frame_design: true, over });
  }
  // every frame of a kind stands on the same columns, and the frames that carry a beam keep theirs
  for (const n of g.gl) { const k = pdText(g.kinds[n]); if (/^jack\d+$/.test(k) !== !!gone[n] || (gone[n] && g.gl.some(v => g.kinds[v] === k && (gone[v] || []).slice().sort().join() !== gone[n].slice().sort().join()))) return no('الفريمات اللي على كمرة الـ Jack مش راكبة على النتيجة', 'the frames on the jack beam do not match the result'); }
  if (beams.some(b => [b.from_grid, b.to_grid].some(n => gone[n]?.includes(b.cross_grid)))) return no('كمرة Jack من غير عمود يشيلها', 'a jack beam without a column that carries it');
  return { gone, beams, sections };
}
/** pipe struts of their own beside the purlins and the eave purlins (RAFCO-Frame 1.0.10, only when the purlins are not enough). The result gives their number, not their places: a line at every bracing point between the walls, two at the ridge */
function pdStruts(s, panels, profile) {
  const q = t => (s.quantities || []).find(v => String(v.item).startsWith(t)), R = q('Separate roof struts'), E = q('Separate eave struts'); if (!R && !E) return null;
  const n = v => parseInt((v || {}).qty, 10), ridge = profile.length > 2 ? profile[1][0] : null, inner = (panels || []).slice(1, -1), two = ridge != null && inner.some(x => Math.abs(x - ridge) < 1);
  if ((R && n(R) !== inner.length + (two ? 1 : 0)) || (E && n(E) !== 2)) return { issue: PD_STRUTS };
  const W = profile[profile.length - 1][0], note = [R ? 'pipes beside the purlins' + (two ? ', 2 at the ridge' : '') : '', E ? (R ? `eave struts ${E.section}` : 'pipes beside the eave purlins') : ''].filter(Boolean).join(', ');
  return { struts: { x: [...(E ? [0] : []), ...(R ? inner : []), ...(E ? [W] : [])], section: pdText((R || E).section), note, ratio: null, ratio_source: null } };
}
function pdRatios(members) {
  const out = {}; for (const m of members || []) { const F = out[m.frame] = out[m.frame] || new Map(); if (!F.has(m.member)) F.set(m.member, []); F.get(m.member).push(m.uc); }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v.values()]]));
}

/** Post and beam end frames and interior columns with a cap plate: the rafter runs over the column, so the column ends under it (run_peb.py, multispan.py). RAFCO-Frame designs the cap plate and does not export its sizes:
    the connection goes out without them, and the drawing tool lists them as missing. */
function pdCaps(frames, caps, g) {
  const ids = {}, connections = [], issues = [], bad = { why: [{ ar: 'منسوب العمود تحت الـ Cap plate مش مقروء', en: 'the level of a column under its cap plate cannot be read' }] };
  for (const F of frames) for (const [kind, c] of [['post', caps.post], ['cap', caps.cap]]) { if (!c || (kind === 'post' && !F.grids.every(n => g.ends.includes(n)))) continue;
    for (const col of F.columns) { const edge = col.align !== 'center'; if (edge !== (kind === 'post')) continue;
      const D = col.segments[col.segments.length - 1].depth_end, x = col.x + (col.align === 'left' ? D / 2 : col.align === 'right' ? -D / 2 : 0), z = [];
      for (const q of F.rafters) for (const e of ['start', 'end']) if (Math.abs(q[e][0] - col.x) < 1) { const L = Math.hypot(q.end[0] - q.start[0], q.end[1] - q.start[1]), k = L / Math.abs(q.end[0] - q.start[0]), s = Math.abs(x - q.start[0]) * k, v = q.segments.find(b => s <= b.to_mm + 0.1); if (!v) return bad;
        z.push(g.roof(x) - (v.depth_start + (v.depth_end - v.depth_start) * (s - v.from_mm) / (v.to_mm - v.from_mm)) * k); q[e + '_connection'] = c.name; (ids[c.name] = ids[c.name] || []).push({ frame: F.id, member: q.id, end: e }); }
      const top = Math.round(Math.min(...z) * 10) / 10; if (!z.length || !(top > 1000)) return bad;
      col.segments = col.segments.filter(v => v.from_mm < top - 1); const v = col.segments[col.segments.length - 1]; if (top < v.to_mm) { v.depth_end = Math.round((v.depth_start + (v.depth_end - v.depth_start) * (top - v.from_mm) / (v.to_mm - v.from_mm)) * 10) / 10; v.to_mm = top; } col.z_top = top; }
    if (kind === 'post') F.title = 'POST AND BEAM END FRAME'; else if (!/CAP PLATE/.test(F.title)) F.title += ', INTERIOR COLUMNS WITH CAP PLATES'; }
  for (const c of [caps.post, caps.cap]) { if (!c || !ids[c.name]) { if (c) return bad; continue; } const [, id, title] = /^(C\d+)\s*-\s*(.*)$/.exec(c.name) || [], ur = Number(c.ur); if (!id) return bad;
    for (const F of frames) for (const q of F.rafters) for (const e of ['start_connection', 'end_connection']) if (q[e] === c.name) q[e] = id;
    connections.push({ id, type: 'cap_plate', title: title.replace(/\s*-\s*TYPICAL.*$/i, ''), locations: ids[c.name], design_forces: null, ratio: ur > 0 ? ur : null, ratio_source: ur > 0 ? 'RF' : null, governing_check: null, checks_not_done: [], status: ur > 1 ? 'fails' : 'incomplete', drawn_for: null, plate: null, cap_bolts: null, welds: null }); }
  if (caps.over) issues.push(pdIssue('CP-1', `${caps.over.name}: designed by RAFCO-Frame, but its plates are not given for the drawings`));
  return { connections, issues };
}
/** the same in the drawing data file of RAFCO-Frame 1.0.10, which has the columns up to the roof, a knee at the corner posts and no cap plate */
function pdFileCaps(d, own) {
  if (d.connections.some(c => c.type === 'cap_plate')) return;
  const caps = own.connections.filter(c => c.type === 'cap_plate'); pdOwnSource(d, own); if (caps.some(c => d.connections.some(q => q.id === c.id))) throw new Error('design_data: connection ' + caps[0].id);
  const names = new Map(own.frames.map(m => { const F = d.frames.find(q => q.grids.join() === m.grids.join()); if (!F || F.columns.length !== m.columns.length || F.rafters.length !== m.rafters.length) throw new Error('design_data: frame types'); return [m.id, F]; }));
  for (const m of own.frames) { const F = names.get(m.id); F.title = m.title; F.weight_kg = null;
    m.columns.forEach((c, i) => { const q = F.columns[i]; if (Math.abs(q.x - c.x) > 1) throw new Error('design_data: frame columns'); if (c.z_top < q.z_top - 1) { q.z_top = c.z_top; q.segments = q.segments.filter(v => v.from_mm < c.z_top - 1); const v = q.segments[q.segments.length - 1], w = c.segments[c.segments.length - 1]; Object.assign(v, { to_mm: c.z_top, depth_end: w.depth_end }); if ('weight_kg' in v) v.weight_kg = null; } });
    m.rafters.forEach((r, i) => { const q = F.rafters[i]; if (Math.abs(q.start[0] - r.start[0]) > 1 || Math.abs(q.end[0] - r.end[0]) > 1) throw new Error('design_data: rafters');
      for (const e of ['start', 'end']) { const k = e + '_connection'; if (!caps.some(c => c.id === r[k])) continue; const old = d.connections.find(c => c.id === q[k]), here = l => l.frame === F.id && l.member === q.id; q[k] = r[k];
        if (old) { old.locations = old.locations.filter(l => !(here(l) && l.end === e)); if (old.ratios_by_location && !old.locations.some(here)) old.ratios_by_location = old.ratios_by_location.filter(l => !here(l)); } } }); }
  d.connections = d.connections.filter(c => c.locations.length);
  d.connections.push(...caps.map(c => ({ ...c, locations: c.locations.map(l => { const m = own.frames.find(q => q.id === l.frame), F = names.get(l.frame); return { ...l, frame: F.id, member: F.rafters[m.rafters.findIndex(q => q.id === l.member)].id }; }) })));
  d.schema_version = '0.3';
}
/** the end wall bracing of a post and beam end. RAFCO-Frame writes its cap plates itself from 1.0.11.18 on, and this bracing in no version so far: it comes from our own reading, put on the grids of the file by their places */
function pdFileEndWalls(d, own) {
  if (!own.bracing?.end_walls || !d.bracing || d.bracing.end_walls) return;
  const to = k => { const was = own.geometry[k], x = k === 'cross_grids' ? 'x' : 'y'; return n => { const g = d.geometry[k].find(q => Math.abs(q[x] - was.find(p => p.name === n)[x]) < 1); if (!g) throw new Error('design_data: grid names'); return g.name; }; }, gx = to('cross_grids'), gy = to('long_grids'), e = own.bracing.end_walls;
  d.bracing.end_walls = { ...e, bays: e.bays.map(b => b.map(gx)), long_grids: e.long_grids.map(gy) }; d.schema_version = '0.3';
}
/** RAFCO-Frame 1.0.10 writes the removed column, its base plate and its connection for the frame on the jack beam as well, and not the beam: the frame gets the columns of our own reading, checked against the result */
function pdFileJack(d, own) {
  if ((d.jack_beams || []).length) { if (d.jack_beams.length !== own.jack_beams.length) throw new Error('design_data: jack beams'); return; }
  const at = (l, k, v) => l.find(q => Math.abs(q[k] - v) < 1)?.name, gx = n => at(d.geometry.cross_grids, 'x', own.geometry.cross_grids.find(q => q.name === n).x), gy = n => at(d.geometry.long_grids, 'y', own.geometry.long_grids.find(q => q.name === n).y);
  const beams = own.jack_beams.map(b => ({ ...b, cross_grid: gx(b.cross_grid), from_grid: gy(b.from_grid), to_grid: gy(b.to_grid) })); if (beams.some(b => !b.cross_grid || !b.from_grid || !b.to_grid)) throw new Error('design_data: grid names');
  for (const F of d.frames) { const m = own.frames.find(q => q.grids.join() === F.grids.join()); if (!m) throw new Error('design_data: frame types');
    const gone = F.columns.filter(c => !m.columns.some(q => Math.abs(q.x - c.x) < 1)); if (F.columns.length - gone.length !== m.columns.length || gone.some(c => c.align !== 'center')) throw new Error('design_data: frame columns');
    if (/JACK/.test(m.title)) F.title = m.title; if (!gone.length) continue;
    F.columns = F.columns.filter(c => !gone.includes(c));
    if ('weight_kg' in F) F.weight_kg = null; // it still counts the column that was removed
    for (const r of F.rafters) { if (gone.some(c => c.id === r.column)) r.column = null;
      for (const e of ['start', 'end']) if (gone.some(c => Math.abs(c.x - r[e][0]) < 1)) { const k = e + '_connection', id = r[k]; r[k] = null; const c = d.connections.find(q => q.id === id); if (!c) continue;
        const here = l => l.frame === F.id && l.member === r.id; c.locations = c.locations.filter(l => !(here(l) && l.end === e)); if (c.ratios_by_location && !c.locations.some(here)) c.ratios_by_location = c.ratios_by_location.filter(l => !here(l)); } } }
  d.connections = d.connections.filter(c => c.locations.length);
  Object.assign(d, { schema_version: '0.3', jack_beams: beams, sections: { ...(d.sections || {}), ...own.sections } }); pdOwnSource(d, own);
}
const pdOwnSource = (d, own) => { const s = own.ratio_sources[0]; if (!d.ratio_sources.some(q => q.id === s.id)) d.ratio_sources.push(s); };

/** the attachments of our own reading, put into the drawing data file. RAFCO-Frame 1.0.10 writes the steel of the main building only, and it puts the knee and the base plate of a lean-to
    on the knees and the columns of the MAIN frames. Those are taken off there, or the sheets would show the wrong plates. */
function pdFileAttach(d, own) {
  if ((d.attachments || []).length) { if (d.attachments.length < own.attachments.length) throw new Error('design_data: attachments'); return; }
  const at = (l, k, v) => l.find(q => Math.abs(q[k] - v) < 1)?.name, ox = Object.fromEntries(own.geometry.cross_grids.map(q => [q.name, q.x])), oy = Object.fromEntries(own.geometry.long_grids.map(q => [q.name, q.y]));
  const list = own.attachments.map(a => ({ ...a, members: a.members.map(m => ({ ...m })), cross_grid: at(d.geometry.cross_grids, 'x', ox[a.cross_grid]), grids: a.grids.map(n => at(d.geometry.long_grids, 'y', oy[n])) }));
  if (list.some(a => !a.cross_grid || a.grids.some(n => !n))) throw new Error('design_data: grid names');
  const tag = v => /\b((?:CN|PP|FS|LT)\d+)\b/.exec(v.title || '')?.[1], wrong = (d.connections || []).filter(c => tag(c) && (c.locations || []).some(l => d.frames.some(F => F.id === l.frame))), ids = new Set(wrong.map(c => c.id));
  d.connections = (d.connections || []).filter(c => !ids.has(c.id));
  for (const F of d.frames) for (const m of F.rafters) for (const e of ['start', 'end']) if (ids.has(m[e + '_connection'])) {
    const c = d.connections.find(q => (q.locations || []).some(l => l.frame === F.id && l.member === m.id && l.end === e)); if (!c) throw new Error('design_data: connection of ' + F.id); m[e + '_connection'] = c.id; }
  for (const F of d.frames) for (const m of [...F.columns, ...F.end_wall_columns]) for (const k of ['head_connection', 'crane_seat']) if (ids.has(m[k])) throw new Error('design_data: connection of ' + F.id);
  // a base plate of the lean-to columns goes to them when it was made for their section
  for (const b of (d.bases || []).filter(tag)) { const a = list.find(q => q.id === tag(b)), m = a?.members.find(q => q.role === 'column'), S = m && own.sections[m.section];
    if (d.frames.some(F => [...F.columns, ...F.end_wall_columns].some(c => c.base === b.id))) throw new Error('design_data: base plate ' + b.id);
    if (S && Math.abs(b.drawn_for?.d - S.depth[0]) < 1 && Math.abs(b.drawn_for?.bf - S.top.b) < 1) { b.columns = [m.id]; m.base = b.id; } else d.bases = d.bases.filter(q => q !== b); }
  for (const T of new Set(wrong.map(tag))) d.issues.push(pdIssue(`${T}-CN`, `${T}: its connections are designed by RAFCO-Frame but not given for the drawings`));
  Object.assign(d, { schema_version: '0.3', attachments: list, sections: { ...(d.sections || {}), ...own.sections }, missing: [...(d.missing || []), ...own.missing.filter(m => /^attachments/.test(m.path))] }); pdOwnSource(d, own);
  for (const F of d.frames) { const m = own.frames.find(q => q.grids.join() === F.grids.join()); if (m && /CANOPY|PARAPET|FASCIA|LEAN-TO/.test(m.title)) F.title = m.title; }
}

/** the drawing data file that RAFCO-Frame 1.0.10 and later writes itself (file kind "design_data"), made ready for a proposal:
    names come from the ERP, it is never approved, and what the drawing tool needs but the file does not hold is taken from our own reading (own = pdDesign of the same job). */
function pdFromFile(file, own, info, needs) {
  if (!file || file.schema !== 'rafco-design' || !(file.frames || []).length) throw new Error('design_data');
  const d = structuredClone(file), p = info.project || {}, fill = (to, from) => { if (to && from) for (const [k, v] of Object.entries(from)) if (to[k] === undefined && v !== undefined) to[k] = v; };
  for (const [k, v] of [['job_no', p.job_no], ['name', p.name], ['building', p.building], ['client', p.client]]) if (pdText(v)) d.project[k] = pdText(v);
  d.approval = { status: 'not_approved', by: null, role: null, at: null, scope: null, record: null, content_sha256: null };
  if (own) {
    fill(d.bracing?.roof, { panel_x: own.bracing?.roof?.panel_x }); if (d.bracing?.roof?.type) d.bracing.roof.type = 'X';
    // a file with its bracket at another level is not used
    if ((d.cranes || []).some(c => own.cranes.length && c.seat_level != null && Math.abs(c.seat_level - own.cranes[0].seat_level) > 6)) throw new Error('design_data: crane level');
    if (needs) { const lv = d.bracing?.wall?.tier_levels; if (!Array.isArray(lv) || !lv.every(z => Number.isFinite(z) && z > 0) || pdTierCount(lv, needs.heights) !== needs.crosses) throw new Error('design_data: wall bracing levels'); }
    if (d.bracing?.wall && own.bracing?.wall) fill(d.bracing.wall, { tier_levels: own.bracing.wall.tier_levels });
    // lines whose places are in the file itself need no confirmation
    const placed = d.secondary?.purlins?.other_lines, sure = Array.isArray(placed) && placed.length > 0 && placed.every(l => Array.isArray(l.at) && l.at.length === l.lines);
    pdAddIssues(d, sure ? own.issues.filter(q => q.id !== PD_CHOSEN) : own.issues);
    // purlins: the file is used as it is when it gives the lines it counts itself; otherwise our own positions, checked against the quantities
    const pu = d.secondary?.purlins, mine = own.secondary?.purlins, n = p => pdRafterL(d.frames.find(F => F.rafters.length) || { rafters: [] }).reduce((k, L) => k + pdToolLines(L, p).length, 0);
    if (pu && ((pu.last_from_end == null && !pu.positions) || (pu.lines && n(pu) !== pu.lines))) { delete pu.last_from_end; delete pu.positions; for (const k of ['spacing', 'first', 'last_from_end', 'positions', 'lines']) if (mine?.[k] !== undefined) pu[k] = mine[k]; }
    if (own.geometry?.open_walls && !d.geometry.open_walls) { const at = (o, q) => o.cross_grids.find(v => q(v)), x = n => at(own.geometry, v => v.name === n).x; d.geometry.open_walls = own.geometry.open_walls.map(o => ({ ...o, grid: at(d.geometry, v => Math.abs(v.x - x(o.grid)) < 1).name })); d.schema_version = '0.3'; }
    for (const k of ['purlins', 'girts']) if (own.secondary?.[k]?.other_lines) fill(d.secondary?.[k], { other_lines: own.secondary[k].other_lines });
    fill(d.secondary?.girts, { first_level: own.secondary?.girts?.first_level, lines_per_side: own.secondary?.girts?.lines_per_side });
  }
  for (const F of d.frames) { const m = (own?.frames || []).find(q => q.grids.join() === F.grids.join()), n = m && /\([^()]* \/ [^()]*\)$/.exec(m.title); if (n && !F.title.includes(n[0])) F.title += ' ' + n[0]; if (m) pdSegNames(F, m); }
  if (own?.materials?.hot_rolled && d.materials) pdHotGrade(d.materials, d.materials.hot_rolled || own.materials.hot_rolled);
  if (own?.bracing?.struts && d.bracing && !d.bracing.struts) d.bracing.struts = own.bracing.struts;
  if (own?.jack_beams) pdFileJack(d, own);
  if (own?.connections?.some(c => c.type === 'cap_plate')) pdFileCaps(d, own);
  if (own) pdFileEndWalls(d, own);
  if (own?.attachments) pdFileAttach(d, own);
  if (own?.bracing?.portals) { const have = d.bracing?.portals || [];
    if (have.length && have.reduce((n, p) => n + p.bays.length * p.cross_grids.length, 0) !== own.bracing.portals.reduce((n, p) => n + p.bays.length * p.cross_grids.length, 0)) throw new Error('design_data: portal frames');
    if (!have.length) { d.bracing = { ...d.bracing, wall: own.bracing.wall, portals: own.bracing.portals }; d.sections = { ...(d.sections || {}), ...own.sections }; d.schema_version = '0.3'; pdOwnSource(d, own); } }
  // a mezzanine: the file must hold all of it. When it holds none, our own layout goes in, checked against the quantities
  if ((own?.plans || []).length) { const n = k => (d[k] || []).length;
    if (!n('plans') && !n('stairs') && !n('columns')) {
      const G = d.geometry.cross_grids, name = {}; for (const c of own.geometry.cross_grids) { const have = G.find(v => Math.abs(v.x - c.x) < 1); if (!have) G.push({ ...c }); else name[c.name] = have.name; } G.sort((a, b) => a.x - b.x);
      if (new Set(G.map(v => v.name)).size !== G.length) throw new Error('design_data: grid names');
      Object.assign(d, { schema_version: '0.3', sections: { ...(d.sections || {}), ...own.sections }, columns: own.columns, plans: own.plans, stairs: own.stairs, elevations: [...(d.elevations || []), ...own.elevations.map(e => (e.along === 'y' ? { ...e, at: e.at.map(v => name[v] || v) } : e))] });
      pdOwnSource(d, own);
      // the frames that carry the floor have a code for a name in the file, and its base plate of the floor columns names the columns of the frames
      for (const F of d.frames) { const m = own.frames.find(q => q.grids.join() === F.grids.join()); if (m && /MEZZANINE|CANOPY|PARAPET|FASCIA|LEAN-TO/.test(m.title)) F.title = m.title; }
      for (const b of d.bases || []) { const T = /\b(MZ\d+) - MEZZANINE COLUMN BASE/i.exec(b.title || ''), S = T && own.sections[T[1] + '-MC']; if (!T) continue; const cs = d.columns.filter(c => c.section === T[1] + '-MC');
        if (!S || Math.abs(b.drawn_for?.d - S.depth[0]) > 1 || Math.abs(b.drawn_for?.bf - S.top.b) > 1) throw new Error('design_data: mezzanine base plate'); b.columns = cs.map(c => c.id); cs.forEach(c => { c.base = b.id; }); }
    } else if (own.plans.some(p => !d.plans?.some(q => q.kind === p.kind && Math.abs(q.level - p.level) < 2)) || n('stairs') < own.stairs.length || n('columns') < own.columns.filter(c => !/-LP\d+$/.test(c.id)).length) throw new Error('design_data: mezzanine or canopy');
  }
  const pu = d.secondary?.purlins; if (!pu || (pu.last_from_end == null && !pu.positions)) throw new Error('design_data: purlin positions');
  pdPairs(d, info?.design); return info?.design ? d : pdMarks(d);
}
/** a pipe beside a purlin or girt line (RAFCO-Frame 1.0.11.16, the only one that gives sections.secondary): its end connection is not designed, and the sheets have no place for one on a wall */
function pdPipes(s, res, design) {
  const a = res?.sections?.secondary ? (s.quantities || []).filter(q => /^Separate .*struts beside/i.test(q.item || '')) : [];
  return a.length ? [{ ...pdIssue('PG-5', `separate pipes: their end connections are not designed, and the sheets may not show them: ${a.map(q => `${q.item} = ${q.section}, ${q.qty}`).join('; ')}`), severity: design ? 'blocking' : 'warning' }] : [];
}
/** RAFCO-Frame 1.0.11.16 writes two Z side by side as "2Z200x60x20x3" in its file. Until the drawing tool is confirmed to show them as two pieces, the sheets are held */
function pdPairs(d, design) {
  const a = ['purlins', 'girts'].flatMap(k => (d.secondary?.[k]?.other_lines || []).filter(o => /^\d[ZC]/i.test(pdText(o.section))).map(o => `${k} ${o.section}, ${o.lines} lines`));
  if (a.length) pdAddIssues(d, [{ ...pdIssue('PG-4', `these lines are two sections side by side, and the sheets may show them as one: ${a.join('; ')}`), severity: design ? 'blocking' : 'warning' }]);
}
// A connection numbered C10 or above reads as the channel size C10 to the drawing tool, which then draws no client set at all. In a proposal such a mark is written C-10, everywhere it is named
function pdMarks(d) {
  const ids = [...(d.connections || []), ...(d.bases || [])].map(c => c.id).filter(v => /^[CLMWZ]\d{2}/.test(v)); if (!ids.length) return d;
  const re = new RegExp(`\\b(${ids.join('|')})\\b`, 'g'), KEEP = /^(section|sections|name|concrete|grade|steel|material|materials|approval|sha256)$/;   // a real size or a concrete class C25 stays as it is
  const go = (v, k) => (KEEP.test(k) ? v : typeof v === 'string' ? v.replace(re, m => m[0] + '-' + m.slice(1)) : Array.isArray(v) ? v.map(x => go(x, k)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([q, x]) => [q, go(x, q)])) : v);
  return go(d, '');
}
