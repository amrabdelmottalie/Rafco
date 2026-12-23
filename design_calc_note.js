/* RAFCO ERP — STAAD design: the calculation note of a closed building.
   Loaded after design_drawings.js and before nav.js. Needs st_notes.sql. No AI.
   The engineer downloads the final model, makes the Report in STAAD and uploads it. The ERP adds RAFCO-Frame's own PDF, and the STAAD station
   joins them. A part that is missing or does not match is left out, and the note stays a DRAFT with the reason. */
'use strict';

const SN_MB = 1e6, SN_ONE = 50 * SN_MB, SN_BOTH = 90 * SN_MB;           // the same limits as st_note_new() in st_notes.sql
// what the note prints about the project: [key of the note tool, label, must be filled (the note prints "to be completed" in red when it is empty)]
const SN_INFO = [['client', L('العميل', 'Client'), 1], ['project', L('اسم المشروع', 'Project name'), 1], ['job_no', L('رقم الشغلانة', 'Job number'), 1], ['date', L('التاريخ', 'Date'), 1], ['prepared_by', L('إعداد', 'Prepared by'), 1], ['checked_by', L('مراجعة', 'Checked by'), 1],
  ['consultant', L('الاستشاري', 'Consultant')], ['contractor', L('المقاول', 'Contractor')], ['submittal_no', L('رقم التقديم', 'Submittal number')], ['related_drawings', L('الرسومات المرتبطة', 'Related drawings')], ['rafco_role', L('دور رافكو', 'RAFCO\'s role')]];
// the load cases the STAAD tool can miss: its own keys
const SN_CASE = { basic: L('الحالات الأساسية', 'Basic cases'), wind_directions: L('اتجاهات الرياح', 'Wind directions'), wind_internal_pressure: L('ضغط الرياح الداخلي', 'Internal wind pressure'), wind_walls: L('الرياح على الحوائط', 'Wind on walls'), wind_combinations: L('تراكيب الرياح', 'Wind combinations'), wind_crane: L('الرياح مع الونش', 'Wind with crane'),
  roof_live_crane: L('حي السقف مع الونش', 'Roof live with crane'), crane_directions: L('اتجاهات الونش', 'Crane directions'), crane_roof_live: L('الونش مع حي السقف', 'Crane with roof live'), seismic: L('الزلازل', 'Seismic'), seismic_directions: L('اتجاهات الزلازل', 'Seismic directions'), seismic_combinations: L('تراكيب الزلازل', 'Seismic combinations'), method: L('طريقة التصميم', 'Design method') };
const SN_SKIP = { combinations_not_required: L('حالة تحميل مش مطلوبة', 'Load case not required'), rafco_frame_not_required: L('جزء من نوتة RAFCO-Frame مش مطلوب', 'RAFCO-Frame part not required') };
const SN_PART = { staad_report: L('تقرير STAAD', 'STAAD Report'), rafco_frame: L('نوتة RAFCO-Frame', 'RAFCO-Frame note') };
const SN_PIECE = { cold_formed: L('المدادات والكولد فورمد', 'Cold formed members'), connections: L('الوصلات', 'Connections'), base_plates: L('ألواح القاعدة', 'Base plates'), anchors: L('الجوايط', 'Anchor bolts'), anchor_concrete: L('الخرسانة حوالين الجوايط', 'Concrete at the anchors') };
const SN_KEYS = { combinations_not_required: SN_CASE, rafco_frame_not_required: SN_PIECE };
const SN_WHY = { REPORT_MISSING: L('ما اترفعش', 'Not uploaded'), REPORT_UNREADABLE: L('ملف التقرير مش مقروء', 'The Report cannot be read'), REPORT_NOT_STAAD: L('الملف مش تقرير STAAD', 'The file is not a STAAD Report'), REPORT_FOREIGN_PAGES: L('فيه صفحات مش من تقرير STAAD', 'Some pages are not from a STAAD Report'),
  REPORT_SHEETS: L('فيه صفحات ناقصة أو متكررة أو مش مترتبة', 'Sheets are missing, double or out of order'), REPORT_MIXED_PRINTS: L('الصفحات من طبعتين مختلفتين', 'The pages are from two prints'), REPORT_MODEL_DIFFERS: L('التقرير من موديل تاني', 'The Report is from another model'), REPORT_LOADS_DIFFER: L('أسماء حالات التحميل مختلفة عن الموديل النهائي', 'The load case names differ from the final model'),
  REPORT_RATIOS_DIFFER: L('نسب الأعضاء مختلفة عن الموديل النهائي', 'The member ratios differ from the final model'), REPORT_NO_RATIO_TABLE: L('مفيش جدول Utilization Ratio', 'There is no Utilization Ratio table'), REPORT_NOT_SHOWN: L('ناقص بيانات محتاجينها للمراجعة', 'Data needed for the check is not shown'), REPORT_OLD: L('اتطبع قبل آخر تشغيل', 'Printed before the last run'),
  REPORT_REQUEST_DIFFERS: L('عليه رقم طلب STAAD تاني', 'It carries another STAAD request number'), REPORT_JOB_DIFFERS: L('عليه رقم شغلانة تاني', 'It carries another job number'), REPORT_LICENCE_DIFFERS: L('رخصة STAAD اللي عليه مختلفة', 'It carries another STAAD licence'),
  RF_MISSING: L('الملف مش موجود', 'There is no file'), RF_UNREADABLE: L('الملف مش مقروء', 'The file cannot be read'), RF_NOT_RAFCO_FRAME: L('الملف مش من RAFCO-Frame', 'The file is not from RAFCO-Frame'), RF_JOB: L('الملف من تصميم أو ريفيجن تاني', 'The file is from another design or revision'), RF_NO_JOB: L('التصميم اتعمل على محرك الجهاز نفسه، فمفيش رقم طلب يثبت إن الملف بتاعه', 'The design was made on the PC\'s own engine, so no request number proves that the file belongs to it'),
  RF_UNVERIFIED: L('التصميم بدأ من شاشة RAFCO-Frame، فمش ممكن نتأكد منه', 'The design started on the RAFCO-Frame screen, so it cannot be checked'), RF_PART_MISSING: L('فيه حسابات مطلوبة ناقصة', 'A required calculation is missing'), RF_NOT_PASSING: L('فيه فحص فوق 1.0', 'A check is over 1.0') };

// ---------- the design data of the note ----------
// The form keeps what is typed as text (raw). snProject() checks it against the final model and turns it into the note tool's own shape.
const SN_KEEP = new Map();                                               // typed and since the page was opened, by STAAD request: the panel can be drawn again meanwhile, and a sent note leaves out incomplete lines
const SN_TYPES = ['D', 'L', 'Lr', 'W', 'E', 'T', 'Cr', 'N'];
const SN_WIND = [['speed', L('السرعة', 'Speed') + ' (m/s)'], ['exposure', 'Exposure', ['B', 'C', 'D']], ['height', L('متوسط ارتفاع السقف', 'Mean roof height') + ' (m)'], ['enclosure', L('الإغلاق', 'Enclosure')], ['Kzt', 'Kzt'], ['Kd', 'Kd']];
const SN_SEIS = [['Ss', 'Ss'], ['S1', 'S1'], ['site_class', L('نوع التربة', 'Site class'), ['A', 'B', 'C', 'D', 'E', 'F']], ['I', 'I'], ['TL', 'TL (s)'], ['Rx', 'Rx'], ['Rz', 'Rz']];
const SN_ROW = {                                                          // lists: title, hint, columns [label, choices]
  materials: [L('الخامات', 'Materials'), '', [[L('البند', 'Item')], [L('المواصفة', 'Standard')], [L('المقاومة', 'Strength')]]],
  dead: [L('الأحمال الميتة', 'Dead loads') + ' (kN/m²)', '', [[L('المكان', 'Area')], [L('البند', 'Item')], [L('القيمة', 'Value')]]],
  roof_live: [L('الحمل الحي للسقف', 'Roof live load') + ' (kN/m²)', '', [[L('المكان', 'Area')], [L('القيمة', 'Value')]]],
  live: [L('الحمل الحي للأدوار', 'Floor live load') + ' (kN/m²)', '', [[L('المكان', 'Area')], [L('القيمة', 'Value')]]],
  cranes: [L('الأوناش', 'Cranes'), L('سطر لكل ونش', 'One line for each crane'), [[L('الوصف', 'Description')]]],
  defl: [L('فحص الترخيم والحركة الجانبية', 'Deflection and sway checks'), L('أرقام من الموديل النهائي، زي: 2 3 4 أو 2 TO 9. افصل بين الفريمات المتشابهة بـ ; واكتب service لكل حالات التشغيل. سطر من غير أعضاء أو حالات مش هيتفحص.', 'Numbers from the final model, such as: 2 3 4 or 2 TO 9. Put ; between similar frames, and write service for all service cases. A line without members or cases is not checked.'),
    [[L('الفحص', 'Check')], [L('النوع', 'Type'), [['vertical', L('ترخيم', 'Deflection')], ['cantilever', L('ترخيم كابولي', 'Cantilever deflection')], ['sway', L('حركة جانبية', 'Sway')]]], [L('الأعضاء', 'Members')], [L('حالات التحميل', 'Load cases')], [L('الحد: الطول ÷', 'Limit: length ÷')]]],
  load_types: [L('حالات تحميل اسمها مش مفهوم', 'Load cases with an unclear name'), '', [[L('رقم الحالة', 'Case number')], [L('النوع', 'Type'), SN_TYPES.map(x => [x, x])]]],
  skip: [L('نقطة ناقصة ومش مطلوبة؟ اقفلها بسبب مكتوب', 'A missing point that is not required? Close it with a written reason'), L('السبب بيتطبع في النوتة.', 'The reason is printed in the note.'), [[L('نوع النقطة', 'Kind of point'), Object.entries(SN_SKIP)], [L('اسم النقطة', 'Name of the point')], [L('السبب', 'Reason')]]] };
const snText = v => String(v ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
function snNum(v, name, min = 0, open = false) { const s = snText(v).replace(/[,٫]/, '.'), n = Number(s); if (!s || !isFinite(n) || n < min || (open && n === min)) throw new Error(`${name}: ${L('لازم رقم', 'must be a number')} ${open ? L('أكبر من', 'above') : L('من', 'from')} ${min}`); return n; }
function snIds(v, name, has) {                                           // "2 3 4", "2 TO 9", commas allowed; every number must be in the final model
  const q = snText(v).toUpperCase().split(/[\s,،]+/).filter(Boolean), o = new Set(), bad = () => { throw new Error(`${name}: ${L('الأرقام مكتوبة غلط', 'the numbers are not written correctly')} (${snText(v).slice(0, 60)})`); };
  for (let i = 0; i < q.length; i++) { if (!/^\d{1,7}$/.test(q[i])) bad(); let b = +q[i]; if (q[i + 1] === 'TO') { if (!/^\d{1,7}$/.test(q[i + 2] || '') || +q[i + 2] < b) bad(); b = +q[i + 2]; } for (let k = +q[i]; k <= b; k++) if (has(k)) o.add(k); else if (q[i + 1] !== 'TO' || k === +q[i] || k === b) throw new Error(`${name}: ${L('الرقم مش موجود في الموديل النهائي', 'this number is not in the final model')}: ${k}`); if (q[i + 1] === 'TO') i += 2; }
  return [...o];
}
// what RAFCO-Frame's inputs already say. The fields are those of the very job that STAAD checked, never of a newer one
function snFromFrame(f = {}) {
  const has = k => snText(f[k]) !== '', yes = k => /^y/i.test(snText(f[k])), num = k => (has(k) && isFinite(Number(f[k])) ? Number(f[k]) : null), FY = { 'A572 GR.50': 'Fy = 345 MPa', A36: 'Fy = 250 MPa' };
  const steel = k => { const g = snText(f[k]); return [g ? (/^A\d/.test(g) ? 'ASTM ' + g : g) : '', FY[g.toUpperCase().replace(/GRADE\s*/, 'GR.')] || '']; };
  const s = snText(f.slope).match(/^([\d.]+)\s*:\s*([\d.]+)$/), sl = s ? s[1] / s[2] : num('slope'), run = /gable/i.test(f.roof_type) ? 0.5 : /mono/i.test(f.roof_type) ? 1 : 0, eave = num('eave'), span = num('span');
  const height = run && eave && span && sl != null && isFinite(sl) ? String(+(eave + span * run * sl / 2).toFixed(2)) : '';      // (eave + ridge) / 2
  const crane = ['cr_cap', 'cr_trolley', 'cr_level', 'cr_pmax', 'cr_pmin', 'cr_base', 'cr_impact'].filter(has).map(k => { const d = rfDef(k); return `${d?.en || k} ${f[k]}${d?.unit ? ' ' + d.unit : ''}`; }).join(', ');
  return { wind: { speed: snText(f.V), exposure: snText(f.exposure).toUpperCase(), height, enclosure: snText(f.enclosure), Kzt: '1', Kd: '0.85' }, risk: 'II', designed: '', limitations: '',
    seismic: yes('seismic') ? { Ss: snText(f.Ss), S1: snText(f.S1), site_class: snText(f.site).toUpperCase(), I: snText(f.Ie), TL: '', Rx: snText(f.R), Rz: snText(f.R) } : {},
    rows: { materials: [['Built-up sections', ...steel('bu_grade')], ['Hot rolled sections', ...steel('hr_grade')], ...['Cold formed members', 'Rods and X-bracing', 'High strength bolts', 'Anchor bolts'].map(x => [x, '', ''])],
      dead: [['DL', 'Sheeting and purlins'], ['COLL', 'Collateral']].filter(([k]) => num(k)).map(([k, x]) => ['Roof', x, String(num(k))]), roof_live: num('LR') ? [['Roof', String(num('LR'))]] : [], live: [],
      cranes: yes('crane') && crane ? Array.from({ length: Math.min(6, Math.max(1, num('cr_count') || 1)) }, (_, i) => [`Crane ${i + 1}: ${crane}`]) : [],
      defl: [['defl_roof', 'Rafter, dead + roof live', 'vertical', ''], ['defl_wind', 'Rafter, wind', 'vertical', ''], ['drift', 'Side sway', 'sway', 'service']].filter(([k]) => num(k)).map(([k, x, y, l]) => [x, y, '', l, String(num(k))]), load_types: [], skip: [] } };
}
// The deflection lines from the limits that STAAD checked (st_jobs.design.limits), so nobody types member and case numbers. A limit in mm becomes length / limit,
// with the length measured in the final model. The sway line covers every level of the building, as the note tool does. Crane sway has no line: the tool cannot check it.
const snRuns = a => { const s = [...new Set(a)].sort((x, y) => x - y), o = []; for (let i = 0; i < s.length;) { let k = i; while (s[k + 1] === s[k] + 1) k++; o.push(k > i + 1 ? `${s[i]} TO ${s[k]}` : s.slice(i, k + 1).join(' ')); i = k + 1; } return o.join(' '); };
function snLimits(row, M) {
  const L0 = Array.isArray(row.design?.limits) ? row.design.limits : [], cases = new Set(M.loads.map(l => l.id)), out = [], base = Math.min(...[...M.sup.keys()].map(j => M.J.get(j)?.[1]).filter(isFinite));
  const over = (len, mm) => { const x = len * 1000 / mm, n = Math.round(x); return String(Math.abs(x - n) < 0.004 * x ? n : Math.ceil(x * 10) / 10); };      // rounded to the strict side
  for (const l of L0) {
    const js = (Array.isArray(l?.joints) ? l.joints : []).map(Number).filter(j => M.J.has(j)), ls = (Array.isArray(l?.combinations) ? l.combinations : []).map(Number), mm = Number(l?.limit_mm);
    if (!js.length || !ls.length || !(mm > 0) || !ls.every(x => cases.has(x))) continue;
    if (l.item === 'eave_drift') { const h = Math.max(...js.map(j => M.J.get(j)[1])) - base; if (h > 0) out.push(['Eave sway', 'sway', '', snRuns(ls), over(h, mm)]); }
    if (l.item === 'rafter_deflection') {
      const on = new Set(js), gls = new Set([...M.map].filter(([id]) => { const e = M.E.get(id); return e && (on.has(e.a) || on.has(e.b)); }).map(([, g]) => g.gl)), by = new Map();
      // RAFCO-Frame 1.0.10.1: one limit per bay, with the bay's ends. The rafter pieces of that bay are those whose middle is between them
      const [x0, x1] = [l.span_from_m, l.span_to_m].map(v => (v == null || v === '' ? NaN : Number(v))), bay = x1 > x0, inBay = id => { const e = M.E.get(id), x = (e.pa[0] + e.pb[0]) / 2; return !bay || (x > x0 && x < x1); };
      for (const gl of gls) { const ids = [...M.map].filter(([id, g]) => g.gl === gl && /^r(af|\d)/i.test(g.group) && M.E.has(id) && inBay(id)).map(([id]) => id), q = ids.flatMap(id => [M.E.get(id).pa, M.E.get(id).pb]); if (!q.length) continue;
        const w = Math.hypot(Math.max(...q.map(v => v[0])) - Math.min(...q.map(v => v[0])), Math.max(...q.map(v => v[2])) - Math.min(...q.map(v => v[2]))), k = over(w, mm); if (w > 0.01 && !(bay && Math.abs(w - (x1 - x0)) > 0.1 * (x1 - x0))) (by.get(k) || by.set(k, []).get(k)).push(snRuns(ids)); }
      for (const [k, a] of by) out.push([`Rafter, vertical${l.frame ? ` (${String(l.frame).replace(/_/g, ' ')} frames)` : ''}${bay ? `, bay ${+x0.toFixed(2)} to ${+x1.toFixed(2)} m` : ''}${l.case ? `, ${l.case}` : ''}`, 'vertical', a.join(' ; '), snRuns(ls), k]);
    }
  }
  return out;
}
// what the note tool cannot see in the STAAD files, printed with every note: the engineer cannot leave it out
function snMust(row) {
  const o = [], r = row.result || {}, u = r.struts_unconfirmed || {};
  if ((r.blocked_by || []).includes('bracing_unconfirmed')) o.push(`Struts checked by STAAD for axial force only. Wind bending: ${snRuns(u.bending || []) || '-'}; support not confirmed: ${snRuns(u.support || []) || '-'}; section not confirmed: ${snRuns(u.section || []) || '-'}. Closed by ${row.decided_by_name || '-'}: ${row.decision_note || '-'}`);
  if ((Array.isArray(row.design?.limits) ? row.design.limits : []).some(l => l?.item === 'crane_sway')) o.push('Sway at the crane runway is not checked in this note. See the STAAD check of the building in the ERP.');
  return o;
}
// a note that was sent before, back into the form
function snFromNote(p, f) {
  const d = snFromFrame(f);
  const o = x => (x && typeof x === 'object' ? x : {}), a = x => (Array.isArray(x) ? x : []), str = x => Object.fromEntries(Object.entries(o(x)).map(([k, v]) => [k, String(v ?? '')]));
  return { wind: { ...d.wind, ...str(p.wind) }, seismic: str(p.seismic), risk: p.risk_category || 'II', designed: a(p.designed_elsewhere).join(' '), limitations: a(p.limitations).join('\n'),
    rows: { materials: p.materials ? a(p.materials).map(m => [0, 1, 2].map(i => String(m[i] ?? ''))) : d.rows.materials, dead: a(p.dead_loads).flatMap(d => a(d.items).map(([n, v]) => [d.area, n, String(v)])), roof_live: a(p.roof_live).map(([n, v]) => [n, String(v)]), live: a(p.live).map(([n, v]) => [n, String(v)]), cranes: a(p.cranes).map(x => [x]),
      defl: !p.deflection_checks ? d.rows.defl : a(p.deflection_checks).map(c => [c.title, c.type === 'sway' ? 'sway' : c.cantilever ? 'cantilever' : 'vertical', c.member_groups ? c.member_groups.map(g => g.join(' ')).join(' ; ') : a(c.members).join(' '), Array.isArray(c.loads) ? c.loads.join(' ') : 'service', String(c.limit)]),
      load_types: Object.entries(o(p.load_types)), skip: Object.keys(SN_SKIP).flatMap(k => Object.entries(o(p[k])).map(([n, r]) => [k, n, r])) } };
}
// the form as the note tool wants it. M is the final model: a number that is not in it would stop the tool
function snProject(raw, M) {
  const p = {}, miss = [], R = raw.rows, T = k => SN_ROW[k][0], full = (r, name) => { if (r.some(x => !snText(x))) throw new Error(`${name}: ${L('فيه سطر ناقص. كمّله أو امسحه.', 'a line is incomplete. Fill it in or delete it.')}`); }, used = k => R[k].filter(r => r.some((x, i) => snText(x) && !SN_ROW[k][2][i][1]));
  const joints = ids => ids.flatMap(id => [M.E.get(id).pa, M.E.get(id).pb]), cases = new Set(M.loads.map(l => l.id));
  for (const [k, t, must] of SN_INFO) { const v = String(raw.info[k] ?? '').trim(); if (v) p[k] = v; else if (must) miss.push(t); }
  p.risk_category = raw.risk || 'II';
  const mats = used('materials').map(r => r.map(x => String(x).trim())); if (mats.length) p.materials = mats; if (!mats.length || mats.some(r => r.some(x => !x))) miss.push(T('materials'));
  for (const r of used('dead')) { full(r, T('dead')); p.dead_loads ||= []; const area = r[0].trim(); let d = p.dead_loads.find(x => x.area === area); if (!d) p.dead_loads.push(d = { area, items: [] }); d.items.push([r[1].trim(), snNum(r[2], r[1])]); }
  for (const k of ['roof_live', 'live']) { const a = used(k).map(r => { full(r, T(k)); return [r[0].trim(), snNum(r[1], r[0])]; }); if (a.length) p[k] = a; }
  const cr = used('cranes').map(r => r[0].trim()); if (cr.length) p.cranes = cr;
  for (const [key, list] of [['wind', SN_WIND], ['seismic', SN_SEIS]]) { const o = {}; for (const [k, t, pick] of list) { const v = snText(raw[key][k]); if (v) o[k] = pick || k === 'enclosure' ? v : snNum(v, t, 0, true); } if (Object.keys(o).some(k => !['Kzt', 'Kd', 'I'].includes(k))) p[key] = o; }
  if (!p.wind?.speed || !p.wind.exposure || !p.wind.height) miss.push(L('بيانات الرياح', 'Wind data'));
  for (const r of used('defl')) { const [title, type, mem, load, lim] = r, sway = type === 'sway', name = title.trim() || T('defl'); if (!snText(load) || (!sway && !snText(mem))) { miss.push(name); continue; }
    if (sway && snText(mem)) throw new Error(`${name}: ${L('الحركة الجانبية بتتراجع على المبنى كله. سيب خانة الأعضاء فاضية.', 'sway is checked on the whole building. Leave the members empty.')}`);
    const c = { title: name, limit: snNum(lim, name, 0, true), loads: /^service$/i.test(snText(load)) ? 'service' : snIds(load, name, x => cases.has(x)) };
    if (sway) c.type = 'sway'; else { if (type === 'cantilever') c.cantilever = true; const g = snText(mem).split(';').map(x => snIds(x, name, x2 => M.E.has(x2))).filter(x => x.length);
      if (g.some(x => { const q = joints(x); return Math.max(...q.map(v => Math.hypot(v[0] - q[0][0], v[2] - q[0][2]))) < 0.01; })) throw new Error(`${name}: ${L('الأعضاء دي رأسية ومالهاش بحر أفقي', 'these members are vertical and have no horizontal span')}`); if (g.length > 1) c.member_groups = g; else c.members = g[0]; }
    (p.deflection_checks ||= []).push(c); }
  if (!p.deflection_checks) miss.push(T('defl'));
  for (const r of used('load_types')) { const [no] = snIds(r[0], T('load_types'), x => cases.has(x)); (p.load_types ||= {})[no] = r[1]; }
  for (const [kind, n, why] of used('skip')) { if (!snText(n) || !snText(why)) throw new Error(L('اكتب اسم النقطة والسبب', 'Write the name of the point and the reason')); if (!SN_KEYS[kind][n.trim()]) throw new Error(`${L('اختار اسم النقطة من القايمة', 'Choose the name of the point from the list')}: ${n}`); (p[kind] ||= {})[n.trim()] = why.trim(); }
  const out = snIds(raw.designed, L('أعضاء متصممة بره STAAD', 'Members designed outside STAAD'), x => M.E.has(x)); if (out.length) p.designed_elsewhere = out;
  const lim = String(raw.limitations || '').split('\n').map(x => x.trim()).filter(Boolean); if (lim.length) p.limitations = lim;
  return { project: p, miss };
}
const snFiles = n => Object.keys(n.files || {}).sort((a, b) => /\.pdf$/i.test(b) - /\.pdf$/i.test(a));   // the note first
const snCode = p => String(p).replace(/[^A-Za-z0-9._-]/g, '_');         // st_path_code() in st_notes.sql
const snClosed = r => r?.status === 'done' && r.decision === 'approved' && !(r.accepted || []).length && stClean(r.result) && String(r.result?.demo) !== 'true';
const snSave = (blob, name) => { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
const snGet = async path => { const { data, error } = await ST_FILES().download(path); if (error) throw error; return data; };

// every upload gets the next number and is never replaced, so a note always names the exact file it used
async function snPut(row, kind, blob) {
  const dir = `${snCode(row.pcode)}/design/in`, head = `st_${row.id}_${kind}_`, { data, error } = await ST_FILES().list(dir, { limit: 1000, search: head }); if (error) throw error;
  let n = Math.max(0, ...(data || []).filter(f => f.name.startsWith(head)).map(f => parseInt(f.name.slice(head.length), 10) || 0));
  for (let t = 0; t < 5; t++) { const path = `${dir}/${head}${++n}.pdf`, { error: e } = await ST_FILES().upload(path, blob, { contentType: 'application/pdf' }); if (!e) return path; if (!/exist|duplicate/i.test(e.message)) throw e; }
  throw new Error(L('الملف ما اترفعش. جرّب تاني.', 'The file was not uploaded. Try again.'));
}
const snPdf = async (f, name) => { if (!/^%PDF-/.test(await f.slice(0, 5).text())) throw new Error(`${name}: ${L('الملف مش PDF', 'the file is not a PDF')}`); if (f.size > SN_ONE) throw new Error(`${name}: ${L('أكبر من 50 ميجا. اطبعه بصور أقل.', 'is over 50 MB. Print it with fewer pictures.')}`); };

function snNoteHtml(n, old) {
  if (!n) return '';
  const r = n.result || {}, live = ['queued', 'running'].includes(n.status);
  if (live) return `<div class="msg in"><b>${n.status === 'queued' ? L('النوتة في الطابور', 'The note is waiting in the queue') : L('المحطة بتعمل النوتة', 'The station is making the note')}</b></div>`;
  if (n.status === 'cancelled') return `<div class="msg wait">${L('طلب النوتة اتلغى.', 'The note request was cancelled.')}</div>`;
  if (n.status === 'error') return `<div class="msg err"><b>${L('النوتة ما اتعملتش', 'The note was not made')}</b><details><summary>${L('نص الخطأ', 'Error text')}</summary><div class="ltr">${esc(n.error || '')}</div></details></div>`;
  const out = Object.entries(r.parts || {}).filter(([, p]) => !p.used), txt = x => esc(typeof x === 'object' ? x.text || x.reason || x.code || JSON.stringify(x) : x);
  return `${old ? `<div class="msg err">${L('النوتة دي قديمة: فيه فحص STAAD أحدث للمبنى.', 'This note is out of date: the building has a newer STAAD check.')}</div>` : ''}
    <div class="msg ${r.draft ? 'wait' : 'ok'}"><b>${r.draft ? L('النوتة مسودة، مش للإرسال', 'The note is a DRAFT, not for sending') : L('النوتة كاملة', 'The note is complete')}</b>
      ${out.length || (r.blockers || []).length ? `<ul style="margin:4px 0 0">${out.map(([k, p]) => `<li>${esc(SN_PART[k] || k)}: ${esc((p.codes || []).map(c => SN_WHY[c]).find(Boolean) || p.reason || '')}</li>`).join('')}${(r.blockers || []).map(b => `<li>${txt(b)}</li>`).join('')}</ul>` : ''}</div>
    <div class="muted">${esc(n.created_by_name || '')} · ${esc(new Date(n.finished_at || n.created_at).toLocaleString())}</div>
    <ul>${snFiles(n).map((f, i) => `<li><a class="link ltr" data-snf="${i}">⬇ ${esc(f)}</a></li>`).join('')}</ul>`;
}

async function snPanel(box, root, ctx, j, row) {
  const { data, error } = await S.sb.from('st_notes').select('*').eq('st_job', row.id).order('id', { ascending: false }).limit(1); if (error) throw error;
  const n = (data || [])[0], live = n && ['queued', 'running'].includes(n.status); let old = false;
  if (n?.status === 'running' && Date.now() - new Date(n.updated_at).getTime() > 10 * 60000) { const { data: k } = await S.sb.rpc('st_note_release_stuck'); if (k) return snPanel(box, root, ctx, j, row); }
  if (n?.status === 'done') { const { data: x, error: e } = await S.sb.rpc('st_note_superseded', { p_st_job: row.id }); if (e) throw e; old = x; }
  const st = ctx.ed && !live && !old ? await stStation() : null, makes = st?.info?.notes === true;      // the station says itself that it makes notes: an older one would leave the request in the queue
  if (!box.isConnected) return;
  const ready = row.files?.['final.std'] && row.files?.['final.ANL'], frame = (j.result?.files || []).find(f => f.kind === 'calcnote_secondary'), office = /^off:\d+$/.test(stPartsJob(row)), F = stFields(ctx, j) || {}, last = n?.project;
  let M = null; if (ctx.ed && ready && !live && !old) { M = st3Read(await (await snGet(row.files['final.std'])).text()); if (!box.isConnected) return; }
  const start = last ? snFromNote(last, F) : snFromFrame(F), lims = M && !last ? snLimits(row, M) : []; if (lims.length) start.rows.defl = lims;
  if (last) start.limitations = start.limitations.split('\n').filter(x => !snMust(row).includes(x)).join('\n');
  const raw = SN_KEEP.get(row.id) || { ...start, info: { client: F.client || ctx.r.client_name, project: F.name || ctx.r.project_name, job_no: F.job || ctx.r.pcode, date: new Date().toLocaleDateString('en-CA'), prepared_by: myName(), checked_by: row.decided_by_name, ...last } };
  const pickHtml = (attr, list, v, t) => `<select ${attr} aria-label="${esc(t)}">${list.map(x => (Array.isArray(x) ? x : [x, x])).map(([a, b]) => `<option value="${esc(a)}" ${a === v ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
  const scal = (g, list) => `<div class="efs">${list.map(([k, t, pick]) => `<div class="ef"><label for="sn-${g}-${k}">${esc(t)}</label>${pick ? pickHtml(`id="sn-${g}-${k}" data-snv="${g}.${k}"`, [['', '—'], ...pick], raw[g][k] || '', t) : `<input id="sn-${g}-${k}" data-snv="${g}.${k}" class="ltr" maxlength="60" value="${esc(raw[g][k] || '')}">`}</div>`).join('')}</div>`;
  const line = (k, r = []) => `<div data-snr="${k}" style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0;align-items:center">${SN_ROW[k][2].map(([t, pick], i) => (pick ? pickHtml('data-c', pick, r[i], t) : `<input data-c ${k === 'skip' && i === 1 ? 'list="sn-keys"' : ''} dir="auto" maxlength="500" style="flex:1;min-width:110px" placeholder="${esc(t)}" aria-label="${esc(t)}" value="${esc(r[i] ?? '')}">`)).join('')}<button class="btn ghost sm" data-snd aria-label="${L('امسح السطر', 'Delete the line')}">✕</button></div>`;
  const rows = k => `<div style="margin-top:10px"><b>${SN_ROW[k][0]}</b>${SN_ROW[k][1] ? `<div class="muted" style="font-size:12px">${SN_ROW[k][1]}</div>` : ''}<div data-snl="${k}">${raw.rows[k].map(r => line(k, r)).join('')}</div><button class="btn ghost sm" data-sna="${k}">+ ${L('سطر', 'Line')}</button></div>`;
  const form = !ctx.ed || live || old ? '' : !ready ? `<div class="msg wait">${L('محطة STAAD ما حفظتش الموديل النهائي للفحص ده، فالنوتة محتاجة نسخة أحدث من المحطة وفحص جديد.', 'The STAAD station did not save the final model of this check. The note needs a newer station version and a new check.')}</div>`
    : `${makes ? '' : `<div class="msg wait" id="sn-no"><b>${st ? L('النوتة مش هينفع تتبعت دلوقتي: محطة STAAD الحالية لسه ما بتعملش نوت.', 'The note cannot be sent yet: the present STAAD station does not make notes.') : L('النوتة مش هينفع تتبعت دلوقتي: محطة STAAD لسه ما اتوصلتش.', 'The note cannot be sent yet: no STAAD station is connected.')}</b><br>${L('الزرار هيشتغل لوحده لما نسخة المحطة الجديدة تتركب. تقدر تجهّز البيانات، بس مش بتتحفظ لو قفلت البرنامج.', 'The button turns on by itself once the new station version is installed. You can prepare the data, but it is not kept when you close the program.')}</div>`}<ol style="margin:8px 0;padding-inline-start:20px"><li>${L('نزّل الموديل النهائي', 'Download the final model')}: <a class="link ltr" id="sn-std">⬇ final.std</a></li>
        <li>${L('اعمل نسخة منه، وشغّلها في STAAD.Pro من غير أي تعديل. من Report Setup اختار Job Information وقايمة حالات التحميل وجدول Utilization Ratio للمبنى كله، واطبع PDF عادي مش سكان.', 'Make a copy, and run it in STAAD.Pro without any change. In Report Setup select Job Information, the load case list and the Utilization Ratio table for the whole structure, and print to PDF, not a scan.')}</li>
        <li><label for="sn-rep">${L('ارفع الـ Report (PDF، لحد 50 ميجا)', 'Upload the Report (PDF, up to 50 MB)')}</label> <input type="file" id="sn-rep" accept=".pdf,application/pdf"></li></ol>
      ${n?.report_path ? `<label><input type="checkbox" id="sn-same" checked> ${L('استخدم نفس الـ Report اللي اترفع قبل كده', 'Use the Report uploaded before')}</label>` : ''}
      <div class="msg ${frame && office ? 'in' : 'wait'}">${!office ? L('التصميم ده اتعمل على محرك الجهاز نفسه، فنوتة RAFCO-Frame مش هتتضاف والنوتة هتفضل مسودة.', 'This design was made on the PC\'s own engine, so RAFCO-Frame\'s note is left out and the note stays a DRAFT.') : frame ? L('نوتة RAFCO-Frame هتتضاف لوحدها.', 'RAFCO-Frame\'s note is added by itself.') : L('RAFCO-Frame ما طلعش نوتة العناصر الثانوية للتصميم ده، فالنوتة هتفضل مسودة.', 'RAFCO-Frame gave no secondary note for this design, so the note stays a DRAFT.')}</div>
      <div class="efs">${SN_INFO.map(([k, t, must]) => `<div class="ef"><label for="sn-${k}">${esc(t)}${must ? ' *' : ''}</label><input id="sn-${k}" data-sni="${k}" maxlength="200" value="${esc(raw.info[k] || '')}"></div>`).join('')}</div><div class="muted">${L('* لو فاضية النوتة بتفضل مسودة.', '* When empty the note stays a DRAFT.')}</div>
      <details id="sn-design"><summary>${L('بيانات التصميم في النوتة: الخامات والأحمال والرياح والزلازل والترخيم', 'Design data of the note: materials, loads, wind, seismic, deflection')}</summary>
        <div class="muted">${last ? L('القيم من آخر نوتة.', 'The values are from the last note.') : L('القيم الموجودة جاية من بيانات RAFCO-Frame للتصميم ده.', 'The values come from the RAFCO-Frame data of this design.')}</div>
        ${['materials', 'dead', 'roof_live', 'live', 'cranes'].map(rows).join('')}<div style="margin-top:10px"><b>${L('الرياح', 'Wind')}</b>${scal('wind', SN_WIND)}</div>
        <div style="margin-top:10px"><b>${L('الزلازل', 'Seismic')}</b> <span class="muted">${L('لو STAAD بيحسبها، قيم الموديل هي اللي بتتكتب.', 'Values in the STAAD model win.')}</span>${scal('seismic', SN_SEIS)}<label>Risk category ${pickHtml('data-snv="risk"', ['I', 'II', 'III', 'IV'], raw.risk, 'Risk category')}</label></div>
        ${rows('defl')}${lims.length && !SN_KEEP.has(row.id) ? `<div class="muted">${L('السطور دي من الحدود اللي STAAD راجعها. راجعها قبل ما تبعت.', 'These lines come from the limits that STAAD checked. Look them over before you send.')}</div>` : ''}<details><summary>${L('أرقام حالات التحميل في الموديل النهائي', 'Load case numbers of the final model')} (${M.loads.length})</summary><div class="ltr" style="max-height:180px;overflow:auto;font-size:12px">${M.loads.map(l => `${l.id} · ${esc(l.title)}`).join('<br>')}</div></details>
        ${rows('load_types')}<div class="field" style="margin-top:10px"><label for="sn-out">${L('أرقام أعضاء متصممة بره STAAD', 'Numbers of members designed outside STAAD')}</label><input id="sn-out" data-snv="designed" class="ltr" value="${esc(raw.designed)}"></div>
        <div class="field"><label for="sn-lim">${L('حاجات النوتة ما بتغطيهاش، كل واحدة في سطر', 'What the note does not cover, one on each line')}</label><textarea id="sn-lim" data-snv="limitations" rows="2">${esc(raw.limitations)}</textarea>${snMust(row).length ? `<div class="muted">${L('وده بيتكتب في النوتة لوحده', 'This is printed by itself')}:<ul class="ltr" id="sn-must">${snMust(row).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}</div></details>
      ${stVerdict(row.result) === 'open' && row.decision_note ? `<div class="msg in">${L('سبب المعتمد لقفل النقط المفتوحة بيوصل للنوتة لوحده، مش محتاج تكتبه تاني', 'The approver\'s reason for the open points reaches the note by itself; there is no need to write it again')}: ${esc(row.decision_note)}</div>` : ''}
      <details id="sn-close" ${raw.rows.skip.length ? 'open' : ''}><summary>${SN_ROW.skip[0]}</summary>${rows('skip')}<datalist id="sn-keys">${Object.values(SN_KEYS).flatMap(Object.entries).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</datalist></details>
      <label style="display:block;margin-top:8px"><input type="checkbox" id="sn-seen"> ${L('راجعت بيانات المشروع والتصميم، وهي نفسها اللي في الموديل النهائي', 'I checked the project and design data, and they match the final model')}</label>
      <button class="btn" id="sn-go" style="margin-top:8px" ${makes ? '' : 'disabled aria-describedby="sn-no"'}>${n ? L('اعمل نوتة جديدة', 'Make a new note') : L('اعمل النوتة الحسابية', 'Make the calculation note')}</button>${makes ? '' : ` <span class="muted">${L('مقفول: مستنيين نسخة المحطة اللي بتعمل النوتة', 'Off: waiting for the station version that makes notes')}</span>`}`;
  box.innerHTML = `<div class="panel wide"><h4>${L('النوتة الحسابية', 'Calculation note')}</h4>${snNoteHtml(n, old)}${form}${live && n.status === 'queued' && ctx.ed ? `<button class="btn ghost" id="sn-x">${L('إلغاء الطلب', 'Cancel the request')}</button>` : ''}</div>`;
  const again = () => snPanel(box, root, ctx, j, row), act = (q, fn) => { const b = $(q, box); if (b) b.onclick = async () => { try { await fn(b); } catch (e) { fail(e); } }; };
  $$('[data-snf]', box).forEach(a => a.onclick = async () => { try { const f = snFiles(n)[+a.dataset.snf]; snSave(await snGet(n.files[f]), f); } catch (e) { fail(e); } });
  act('#sn-std', async () => snSave(await snGet(row.files['final.std']), `${snCode(row.pcode)}_st_${row.id}_final.std`));
  act('#sn-x', async () => { const { error: e } = await S.sb.rpc('st_note_cancel', { p_note: n.id }); if (e) throw e; await again(); });
  const read = () => { const o = { info: {}, wind: {}, seismic: {}, rows: Object.fromEntries(Object.keys(SN_ROW).map(k => [k, []])) }; $$('[data-sni]', box).forEach(i => { o.info[i.dataset.sni] = i.value; }); $$('[data-snv]', box).forEach(i => { const [a, b] = i.dataset.snv.split('.'); if (b) o[a][b] = i.value; else o[a] = i.value; }); $$('[data-snr]', box).forEach(d => o.rows[d.dataset.snr].push($$('[data-c]', d).map(c => c.value))); return o; };
  const keep = () => { SN_KEEP.set(row.id, read()); };
  if (M) { const pn = $('.panel', box); pn.addEventListener('input', keep); pn.addEventListener('click', e => { const a = e.target.closest('[data-sna]'), d = e.target.closest('[data-snd]'); if (a) $(`[data-snl="${a.dataset.sna}"]`, box).insertAdjacentHTML('beforeend', line(a.dataset.sna)); else if (d) d.closest('[data-snr]').remove(); else return; keep(); }); }
  act('#sn-go', async () => {
    const { project, miss } = snProject(read(), M); const must = snMust(row); if (must.length) project.limitations = [...(project.limitations || []), ...must];
    if (!$('#sn-seen', box).checked) throw new Error(L('راجع البيانات وعلّم إنك راجعتها', 'Check the data and tick that you did'));
    const f = $('#sn-rep', box).files[0], same = !f && $('#sn-same', box)?.checked;
    if (f) await snPdf(f, SN_PART.staad_report);
    if (!f && !same) miss.unshift(SN_PART.staad_report);
    if (miss.length && !(await confirmBox(`${L('النوتة هتطلع مسودة عشان ناقص', 'The note will be a DRAFT, because this is missing')}: ${miss.join(L('، ', ', '))}. ${L('نكمل؟', 'Go on?')}`))) return;
    const pdf = frame && office ? (frame.path ? (await getBlob(frame.path)).blob : await rfBlob(j.id, frame.name)) : null; if (pdf) await snPdf(pdf, SN_PART.rafco_frame);
    if ((f?.size || 0) + (pdf?.size || 0) > SN_BOTH) throw new Error(L('الملفين مع بعض أكبر من 90 ميجا', 'The two files together are over 90 MB'));
    const report_path = f ? await snPut(row, 'staad_report', f) : same ? n.report_path : null, frame_path = pdf ? await snPut(row, 'rafco_frame', pdf) : null;
    const { error: e } = await S.sb.from('st_notes').insert({ st_job: row.id, report_path, frame_path, project }); if (e) throw new Error(/st_notes_one_live|duplicate/.test(e.message) ? L('فيه نوتة شغالة للمبنى ده بالفعل', 'A note of this building is already being made') : e.message);
    keep(); await again();
  });
  if (live) setTimeout(() => { if (box.isConnected) again().catch(fail); }, ST_POLL);
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!box.isConnected || $('#sn-box', box)) return;
    try { const row = await stLast(ctx); if (!snClosed(row) || String(stPartsJob(row)) !== String(j.id) || !box.isConnected || $('#sn-box', box)) return;
      box.insertAdjacentHTML('beforeend', '<div id="sn-box"></div>'); await snPanel($('#sn-box', box), root, ctx, j, row); } catch (e) { fail(e); }
  }; }
