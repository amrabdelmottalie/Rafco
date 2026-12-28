/* RAFCO ERP — "Make a new model": the basic data of a building goes to the STAAD station, and the lightest model that STAAD accepts comes back.
   The panel stands above the STAAD card of a building in Design. It is hidden until a station says that it can build (st_engines.info.accepts.build), except where a building has such a request already.
   A new model is not a finished design: nothing here approves anything, and what was not checked is always shown.
   The data is not typed again: it is read from the building as it stands in Design (RAFCO-Frame's form, the confirmed geometry card and the answer about the end wall columns), shown for review, and sent.
   What the station cannot build is refused by name. Nothing is assumed, and RAFCO-Frame does not have to run first.
   Requests live in their own table, st_builds, so they never touch the checks of the building. Loaded after design_ready_files.js. */
'use strict';
const BD_FORM = 2, BD_EVERY = 10000;
// The station's form, in one place: key, label, unit, kind. "need" = the station refuses the request without it
const BD_ENC = { enclosed: L('مقفول', 'Enclosed'), partially_enclosed: L('مقفول جزئيًا', 'Partially enclosed') };
const BD_GROUPS = [
  [L('الأبعاد', 'Dimensions'), [
    { k: 'spans_m', t: L('البحور من الشمال لليمين، من برة الجيرت لبرة الجيرت', 'Spans, left to right, out of girt to out of girt'), u: 'm' },
    { k: 'length_m', t: L('الطول من برة لبرة', 'Length, out to out'), u: 'm' },
    { k: 'bays_m', t: L('الباكيات على الطول (الأولى والأخيرة لحد برة)', 'Bays along the length (first and last to the outside)'), u: 'm' },
    { k: 'eave_height_m', t: L('ارتفاع الإيف لبرة المدادة، من وش بليتة القاعدة (تحت العمود)', 'Eave height to the outside of the purlin, from the top of the base plate (underside of the column)'), u: 'm' },
    { k: 'clear_height_m', t: L('أقل ارتفاع صافي تحت الرافتر (لو مطلوب)', 'Least clear height below the rafter (if required)'), u: 'm' },
    { k: 'slope_percent', t: L('ميل السقف', 'Roof slope'), u: '%' }]],
  [L('الأحمال', 'Loads'), [
    { k: 'loads.dead_roof', t: L('الميت على السقف: الصاج والمدادات والساج رود، من غير وزن الفريمات', 'Roof dead load: panels, purlins and sag rods, without the frames’ own weight'), u: 'kN/m²' },
    { k: 'loads.collateral', t: L('الإضافي (كولاترال)', 'Collateral load'), u: 'kN/m²' },
    { k: 'loads.live_roof', t: L('الحي على السقف للفريمات', 'Roof live load for the frames'), u: 'kN/m²' },
    { k: 'loads.live_purlin', t: L('الحي على السقف للمدادات', 'Roof live load for the purlins'), u: 'kN/m²' },
    { k: 'loads.dead_wall', t: L('الميت على الحوائط (لازم 0.10)', 'Wall dead load (must be 0.10)'), u: 'kN/m²' }]],
  [L('الرياح', 'Wind'), [
    { k: 'wind.code', t: L('كود الأحمال', 'Loading code'), of: { 'ASCE 7-16': 'ASCE 7-16' } },
    { k: 'wind.speed_m_s', t: L('سرعة الرياح (هبة 3 ثواني)', 'Wind speed (3 second gust)'), u: 'm/s' },
    { k: 'wind.exposure', t: L('التعرض', 'Exposure'), of: { B: 'B', C: 'C', D: 'D' } },
    { k: 'wind.enclosure', t: L('حالة الحوائط', 'Enclosure'), of: BD_ENC },
    { k: 'wind.kd', t: L('Kd (ثابت 0.85)', 'Kd (fixed, 0.85)'), u: '' }, { k: 'wind.kzt', t: L('Kzt (ثابت 1.0)', 'Kzt (fixed, 1.0)'), u: '' }, { k: 'wind.service_factor', t: L('نسبة الرياح في حساب الحركة (ثابتة 0.6)', 'Part of the wind used for movements (fixed, 0.6)'), u: '' }]],
  [L('التصميم', 'Design'), [
    { k: 'design_code', t: L('كود التصميم', 'Design code'), of: { 'AISC 360-16 LRFD': 'AISC 360-16 LRFD' } },
    { k: 'base', t: L('القاعدة', 'Base'), of: { pinned: L('مفصلية', 'Pinned'), fixed: L('ثابتة', 'Fixed') } },
    { k: 'end_wall_columns', t: L('أعمدة الحائط النهائي', 'End wall columns'), of: { carries_rafter: EW_SAY.carry, wind_only: EW_SAY.wind } }]]];
const BD_LIMITS = [['eave_h_over', L('إزاحة الإيف: H /', 'Eave sway: H /')], ['rafter_live_l_over', L('ترخيم الرافتر، حي: L /', 'Rafter, live: L /')], ['rafter_total_l_over', L('ترخيم الرافتر، ميت + حي: L /', 'Rafter, dead + live: L /')], ['rafter_wind_l_over', L('ترخيم الرافتر، رياح: L /', 'Rafter, wind: L /')]];
// RAFCO-Frame has these fixed, and a built model goes on to it: another value would cost hours and end in a model that cannot become a design
const BD_FIXED = { 'loads.dead_wall': 0.1, 'wind.kd': 0.85, 'wind.kzt': 1, 'wind.service_factor': 0.6 };
const BD_WALL = { left: L('الجانبي الشمال', 'Left side'), right: L('الجانبي اليمين', 'Right side'), front: L('النهائي الأمامي', 'Front end'), back: L('النهائي الخلفي', 'Back end') };
const BD_PART = { frames: L('الفريمات', 'Frames'), endwall: L('أعمدة الحائط النهائي', 'End wall columns'), purlins: L('المدادات', 'Purlins'), girts: L('الجيرتات', 'Girts'), bracing: L('الشكالات', 'Bracing'), flange_braces: L('فلانج بريس', 'Flange braces'), connections: L('الوصلات', 'Connections'), bases: L('القواعد', 'Bases'), foundations: L('الأساسات', 'Foundations'), seismic: L('الزلازل', 'Seismic loads'), purlins_and_girts: L('المدادات والجيرتات', 'Purlins and girts'), bases_and_anchors: L('القواعد والجوايط', 'Bases and anchors'), sheeting: L('الصاج', 'Sheeting'), 'wind.kd': 'Kd', 'wind.kzt': 'Kzt', 'wind.service_factor': L('نسبة الرياح في حساب الحركة', 'Wind part for movements'), base: L('نوع القاعدة', 'Base type'), anchors: L('الجوايط', 'Anchors'), limits: L('حدود الترخيم والإزاحة', 'Deflection and sway limits') };
const BD_STATE = { best: L('الأحسن', 'Best'), passed: L('عدّى', 'Passed'), failed: L('STAAD رفضه', 'Refused by STAAD'), heavier: L('وقف لأنه أتقل', 'Stopped: heavier'), estimate: L('حساب تقديري بس', 'Estimate only') };
const BD_STOP = { time: L('الوقت خلص', 'the time ran out'), asked: L('حد طلب الإيقاف', 'somebody asked to stop'), error: L('وقف بسبب خطأ', 'stopped by an error') }, BD_USE = { purlin: L('المدادة أو الجيرت نفسه', 'The purlin or girt itself'), double: L('اتنين جنب بعض', 'Two side by side'), deeper: L('مدادة أعمق', 'A deeper purlin'), strut: L('شكال منفصل', 'A strut of its own') };
const BD_BIG = [30, 60], BD_TIME = [90, 180];                 // m, minutes: a wider or longer building gets the second limit unless the engineer writes one
const BD_GO = L('اعمل موديل جديد', 'Make a new model');

const bdNum = v => { const s = String(v ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace('٫', '.').trim(); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
/** "5@6" or "6, 7.5, 6" -> [..]; null when it cannot be read */
const bdList = v => { const out = [], s = String(v ?? '').replace(/[،;]/g, ',').replace(/\s*([@*×x])\s*/gi, '$1').trim(); if (!s) return null;
  for (const p of s.split(/[\s,+]+/).filter(Boolean)) { const m = p.split(/[@*×x]/i), n = m.length === 2 ? bdNum(m[0]) : 1, x = bdNum(m.at(-1)); if (m.length > 2 || !x || !Number.isInteger(n) || n < 1 || out.length + n > 200) return null; for (let i = 0; i < n; i++) out.push(x); }
  return out.length ? out : null; };
const bdSum = a => Math.round(a.reduce((x, y) => x + y, 0) * 1000) / 1000;
const bdSay = f => `${f.t}${f.u ? ` (${f.u})` : ''}`;

const bdLists = (takes, k) => !!takes && (!!takes[k] || Object.values(takes).some(v => Array.isArray(v) && v.includes(k)));
const BD_PLAIN = [['crane', f => /^y/i.test(f.crane || '')], ['mezzanine', f => syMezz(f)], ...['int_cols', 'jack_cols', 'attachments'].map(k => [k, f => !/^(|none|no|-|\[\])$/i.test(String(f[k] ?? '').trim())]), ['block', f => /^y/i.test(f.block || '')]];
const bdLbl = k => (rfDef(k) ? L(rfDef(k).ar, rfDef(k).en) : k);
/** the building on the screen -> { options, bad, notes }. The station takes outside dimensions, and they are on the confirmed geometry card */
function bdTake(root, ctx, takes, minutes, cmp) {
  let line = null, steel = null; const bad = [], notes = [], form = root && $('#rf-form', root), no = t => ({ options: null, bad: [t], notes }); if (!form || !$('[data-rf="span"]', form) || !Array.isArray(RF_FIELDS)) return no(L('فورم RAFCO-Frame مش مفتوح. اتأكد إن المحرك متصل.', 'RAFCO-Frame’s form is not open. Make sure its engine is connected.'));
  const skip = geSkip(root, rfFields(form)); if (skip) return no(skip); const f = rfFields(form), val = k => String(f[k] ?? '').trim() || String(rfDef(k)?.default ?? '').trim();
  if (!/^gable/i.test(val('roof_type') || 'Gable')) bad.push(`${bdLbl('roof_type')}: ${L('المحطة بتبني جمالون بس', 'the station builds a gable only')}`);
  for (const [k, on] of BD_PLAIN) if (on(f)) bad.push(`${bdLbl(k)}: ${L('موجود في المبنى، والمحطة لسه بتبني مبنى عادي بس', 'is on this building, and the station builds plain buildings only so far')}`);
  const geo = geStop(root, ctx), ew = ewAnswer(ctx, root); if (geo) bad.push(geo); if (!ew) bad.push(EW_ASK);
  const num = k => { const x = bdNum(val(k)); if (x === null) bad.push(`${L('ناقص أو مش مفهوم', 'Missing or not a number')}: ${bdLbl(k)}`); return x; }, pick = (k, of) => { const v = val(k), x = Object.keys(of).find(q => of[q].test(v)); if (!x) bad.push(`${bdLbl(k)}: ${L('المحطة ما بتاخدش القيمة دي', 'the station does not take this value')} (${v || '—'})`); return x; };
  const b = { form: BD_FORM, slope_percent: Math.round((geSlope(val('slope')) || 0) * 1e6) / 1e4, base: pick('base', { pinned: /^pin/i, fixed: /^fix/i }), ...(ew ? { end_wall_columns: { carry: 'carries_rafter', wind: 'wind_only' }[ew.answer] } : {}),
    loads: { dead_roof: num('DL'), collateral: num('COLL'), live_roof: num('LR'), live_purlin: num('LR_purlin'), dead_wall: 0.1 }, wind: { code: 'ASCE 7-16', speed_m_s: num('V'), exposure: pick('exposure', { B: /^b$/i, C: /^c$/i, D: /^d$/i }), enclosure: pick('enclosure', { enclosed: /^enclosed/i, partially_enclosed: /^partial/i }) },
    design_code: 'AISC 360-16 LRFD', limits: { eave_h_over: num('drift'), rafter_total_l_over: num('defl_roof'), rafter_wind_l_over: num('defl_wind') }, open: [] };
  if (b.end_wall_columns && Array.isArray(takes?.end_wall_columns) && !takes.end_wall_columns.includes(b.end_wall_columns)) bad.push(`${L('المحطة لسه ما بتعملش الاختيار ده لأعمدة الحائط النهائي', 'The station does not take this answer for the end wall columns yet')}: ${EW_SAY[ew.answer]}`);
  if (!geo) {
    const { g } = geValues(root, ctx), x = steel = geToSteel(g, false), r3 = v => Math.round(v * 1000) / 1000, end = g.end / 1000, B = geBays(val('bays')), low = g.level / 1000;
    Object.assign(b, { spans_m: [r3(g.width)], length_m: r3(g.length), eave_height_m: r3(g.eave - low), clear_height_m: g.clear == null ? null : r3(g.clear - low) });      // the station counts heights from the top of the base plate
    const axes = B.n && B.sum == null ? Array(B.n).fill(x.length / B.n) : bdList(val('bays')); line = axes; if (!axes || axes.length < 2) bad.push(`${L('ناقص أو مش مفهوم', 'Missing or not a number')}: ${bdLbl('bays')}`);
    else { const z = [0, ...axes.map((_, i) => end + bdSum(axes.slice(0, i + 1)))]; z[z.length - 1] = g.length; b.bays_m = z.slice(1).map((v, i) => r3(r3(v) - r3(z[i]))); }
    b.openings = (ctx.est().inputs?._rframe?.openings || []).map((o, i) => { const m = String(o.wall || '0:S1').match(/^(?:0:)?([SE])([12])$/), u = Number(o.u || 0), w = Number(o.w), h = Number(o.h) + Number(o.sill || 0), side = m?.[1] === 'S', at = u + (side ? end : g.gd / 1000);
      if (!m || !(w > 0) || !(h > 0) || !Number.isFinite(u)) { bad.push(`${L('بيانات الفتحة ناقصة أو غلط', 'The opening is incomplete or wrong')}: ${i + 1}`); return null; }
      return { wall: side ? (m[2] === '1' ? 'left' : 'right') : m[2] === '1' ? 'front' : 'back', from_m: r3(at), to_m: r3(at + w), height_m: r3(h) }; }).filter(Boolean);
    if (b.openings.length) notes.push(L('RAFCO-Frame ممكن يعتبر المبنى "مقفول جزئيًا" بسبب الفتحات. راجع حالة الحوائط قبل ما تبعت.', 'RAFCO-Frame may count the building as partially enclosed because of the openings. Check the enclosure before sending.'));
  }
  // form 2.2: two optional fields, only for a station that lists them, because an older one refuses what it does not know
  const typed = k => { const v = String(f[k] ?? '').trim(); return v && !/^auto$/i.test(v) ? v : null; }, sent = [];
  if (!geo && b.bays_m && bdLists(takes, 'braced_bays') && typed('braced_bays')) { const a = bdList(typed('braced_bays')), n = b.bays_m.length; sent.push('braced_bays');
    if (!a || a.some(x => !Number.isInteger(x) || x > n)) bad.push(`${L('ناقص أو مش مفهوم', 'Missing or not a number')}: ${bdLbl('braced_bays')}`);
    else if (!a.includes(1) || !a.includes(n)) bad.push(`${bdLbl('braced_bays')}: ${L(`المحطة محتاجة أول باكية وآخر باكية (1 و${n}) يكونوا من ضمنهم. ضيفهم، أو اكتب AUTO`, `the station needs both end bays (1 and ${n}) among them. Add them, or write AUTO`)}`);
    else b.braced_bays = [...new Set(a)].sort((x, y) => x - y); }
  if (!geo && bdLists(takes, 'end_wall_column_positions_m') && typed('ewc')) { const { g } = geValues(root, ctx), span = geToSteel(g, false).span, a = bdList(typed('ewc')); sent.push('ewc');
    if (!a || a.some((x, i) => x >= span || (i && x <= a[i - 1]))) bad.push(`${L('ناقص أو مش مفهوم', 'Missing or not a number')}: ${bdLbl('ewc')}`);
    else { const x = a.map(q => bdSum([q, g.gd / 1000])); b.end_wall_column_positions_m = { front: x, back: x }; } }          // from the outside of the left wall, like the openings
  const big = b.spans_m?.reduce((x, y) => x + y, 0) > BD_BIG[0] || b.length_m > BD_BIG[1], mins = minutes == null ? BD_TIME[big ? 1 : 0] : bdNum(minutes); if (!mins || !Number.isInteger(mins) || mins < 10 || mins > 480) bad.push(L('الوقت من 10 لـ 480 دقيقة', 'The time limit is 10 to 480 minutes'));
  if (big && mins && mins < BD_TIME[1]) notes.push(L(`المبنى أكبر من ${BD_BIG.join(' × ')} م، والوقت المكتوب أقل من ${BD_TIME[1]} دقيقة. ممكن المحطة تقف قبل ما توصل لأخف موديل.`, `The building is larger than ${BD_BIG.join(' × ')} m and the time limit is under ${BD_TIME[1]} minutes. The station may stop before it reaches the lightest model.`));
  if (!sent.includes('braced_bays')) notes.push(L('المحطة بتحط الشكالات في أول وآخر باكية، وما بينهم بحيث ما يبقاش فيه أكتر من 4 باكيات من غير شكالات.', 'The station puts bracing in both end bays, and between them so that no more than 4 bays in a row are without it.'));
  bad.push(...blStops(cmp, b, typed('braced_bays')));
  const own = ['ewc', 'braced_bays', 'wall_bracing', 'purlin_sp', 'girt_sp'].filter(k => { if (sent.includes(k)) return false; const v = String(f[k] ?? '').trim(); return v && !/^auto$/i.test(v) && v !== String(rfDef(k)?.default ?? '').trim(); });
  if (own.length) notes.push(`${L('المحطة بتختار دول بنفسها، فالمكتوب في الفورم مش هيتاخد', 'The station chooses these itself, so what is on the form is not used')}: ${own.map(bdLbl).join(L('، ', ', '))}`);
  return { options: { max_minutes: mins, build: b }, bad: [...new Set(bad)], notes, axes: line, steel };
}

const bdLast = async id => { const { data, error } = await S.sb.from('st_builds').select('*').eq('model_id', id).order('id', { ascending: false }).limit(1); if (error) throw error; return (data || [])[0] || null; };
const bdTakes = st => (st?.on ? st.accepts : []).map(a => a?.build).find(b => b && b.form === BD_FORM) || null, bdCan = st => !!bdTakes(st);
const bdN = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
const bdRank = k => { const i = Object.keys(BD_PART).indexOf(k); return i < 0 ? 99 : i; };
const bdName = k => BD_PART[k] || String(k).replace(/_/g, ' '), bdIds = a => (Array.isArray(a) ? a : []).map(x => (typeof x === 'string' ? bdName(x) : x?.text || bdName(x?.id || x?.part || '?')));
const bdMins = ctx => ctx.est().inputs?._build?.minutes ?? null;          // null = nobody wrote one
const bdGet = (b, k) => k.split('.').reduce((o, x) => o?.[x], b);
function bdFormHtml(x, minutes, cmp) {
  const b = x.options?.build || {}, show = (f, v) => (v == null || (typeof v === 'number' && !isFinite(v)) ? '—' : f.of ? esc(f.of[v] || v) : `<span class="ltr">${esc(Array.isArray(v) ? v.map(q => +q.toFixed(3)).join(' + ') : v)}${f.u ? ' ' + esc(f.u) : ''}</span>`);
  const rows = BD_GROUPS.map(([t, fs]) => `<tr><th colspan="2" style="text-align:start">${t}</th></tr>${fs.filter(f => !(f.k in BD_FIXED && f.k !== 'loads.dead_wall')).map(f => `<tr data-bdr="${f.k}"><td>${esc(f.t)}</td><td>${show(f, bdGet(b, f.k))}</td></tr>`).join('')}`).join('') + `<tr><th colspan="2" style="text-align:start">${L('الحدود', 'Limits')}</th></tr>${BD_LIMITS.map(([k, t]) => `<tr data-bdr="${k}"><td>${t}</td><td class="ltr">${b.limits?.[k] ?? (k === 'rafter_live_l_over' ? L('حد الكود 180', 'the code’s, 180') : '—')}</td></tr>`).join('')}`;
  return `<div id="bd-form" style="margin-top:10px"><div class="msg in">${L('دي بيانات المبنى زي ما هي في الديزاين. لو فيه حاجة غلط، صلّحها في فورم RAFCO-Frame أو كارت الجيومتري، مش هنا.', 'This is the building as it stands in Design. Correct anything wrong on RAFCO-Frame’s form or the geometry card, not here.')}</div>
    <div class="tbl-wrap" style="margin-top:8px"><table class="erows" id="bd-data"><tbody>${rows}</tbody></table></div>
    ${b.braced_bays ? `<div class="muted" id="bd-br">${esc(bdLbl('braced_bays'))}: <span class="ltr">${b.braced_bays.join(', ')}</span></div>` : ''}${b.end_wall_column_positions_m ? `<div class="muted" id="bd-ew">${esc(bdLbl('ewc'))}, ${L('من برة الحيطة الشمال', 'from the outside of the left wall')}: <span class="ltr">${b.end_wall_column_positions_m.front.join(', ')} m</span></div>` : ''}
    ${b.openings?.length ? `<div class="muted" id="bd-ops">${L('الفتحات (مفيش شكالات بتتحط فيها)', 'Openings (no bracing is placed there)')}: ${b.openings.map(o => `${BD_WALL[o.wall]} <span class="ltr">${o.from_m} → ${o.to_m} m, H ${o.height_m} m</span>`).join(L('، ', ', '))}</div>` : ''}
    <div class="muted">${L('ثابتين في RAFCO-Frame: Kd 0.85 و Kzt 1.0 ونسبة الرياح في الحركة 0.6.', 'Fixed, as in RAFCO-Frame: Kd 0.85, Kzt 1.0, and 0.6 of the wind for movements.')}</div>
    ${blHtml(cmp)}
    <div class="ef" style="max-width:260px;margin-top:12px"><label for="bd-min">${L('أقصى وقت، بالدقايق (10 لـ 480)', 'Time limit, minutes (10 to 480)')}</label><input id="bd-min" class="ltr" inputmode="numeric" value="${esc(minutes ?? x.options?.max_minutes ?? BD_TIME[0])}"></div>
    <div class="muted" id="bd-typ">${L('الموديل ممكن ياخد أكتر من ساعة. في تجارب المحطة: 12 × 30 م خد 17 دقيقة، و20 × 40 م خد 33، و30 × 60 م خد 79.', 'A model can take more than an hour. In the station’s trials 12 × 30 m took 17 minutes, 20 × 40 m 33, and 30 × 60 m 79.')}</div>
    ${x.notes.length ? `<div class="msg wait" id="bd-notes" style="margin-top:8px"><ul style="margin:0">${x.notes.map(t => `<li dir="auto">${esc(t)}</li>`).join('')}</ul></div>` : ''}
    <div id="bd-err">${x.bad.length ? `<div class="msg err" style="margin-top:10px"><b>${L('قبل الإرسال', 'Before sending')}</b><ul style="margin:4px 0 0">${x.bad.map(t => `<li dir="auto">${esc(t)}</li>`).join('')}</ul></div>` : ''}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn" id="bd-send" ${x.bad.length ? 'disabled' : ''}>▶ ${blOn(cmp) ? L('قارن وابعت لـ STAAD', 'Compare and send to STAAD') : L('ابعت لـ STAAD', 'Send to STAAD')}</button><button class="btn ghost" id="bd-again">${L('اقرا البيانات تاني', 'Read the data again')}</button></div></div>`;
}

function bdResultHtml(row) {
  const r = row.result || {}, b = r.build || {}, w = b.weight || {}, built = r.status === 'built', nots = bdIds(b.not_checked), shapes = Array.isArray(b.shapes) ? b.shapes : [], files = Object.keys(row.files || {}), sh = b.shape || {}, struts = Array.isArray(b.struts) ? b.struts : [], must = (Array.isArray(r.notes) ? r.notes : []).filter(x => x?.level === 'must'), loose = (Array.isArray(r.blocked_by) ? r.blocked_by : []).includes('bracing_unconfirmed'), list = a => (Array.isArray(a) ? a.map(x => bdN(x, 2).replace(/\.?0+$/, '')).join(' + ') : '—');
  const cell = v => `<td class="ltr">${v}</td>`;
  return `${built ? `<div class="msg wait" id="bd-new"><b>${L('ده موديل جديد، مش تصميم معتمد', 'This is a new model, not an approved design')}</b><br>${L('راجعه الأول. الوصلات والرسومات والاعتماد بييجوا بعد ما يعدّي على RAFCO-Frame وفحص STAAD.', 'Review it first. Connections, drawings and approval come after RAFCO-Frame and the STAAD check.')}<br>${L('RAFCO-Frame هيحتفظ بقطاعات الفريمات وأعمدة الحائط النهائي، وهيصمم المدادات والجيرتات والشكالات من الأول، فالوزن النهائي ممكن يختلف عن ده.', 'RAFCO-Frame keeps the sections of the frames and end wall columns, and designs the purlins, girts and bracing again, so the final weight can differ from this one.')}</div>` : `<div class="msg err" id="bd-none"><b>${L('STAAD ما لقاش موديل مقبول بالبيانات دي', 'STAAD found no acceptable model with this data')}</b>${b.why || r.why ? `<br><span dir="auto">${esc(b.why || r.why)}</span>` : ''}</div>`}
    <div class="msg err" id="bd-not"><b>${L('لسه ما اتفحصش', 'Not checked')}:</b> ${nots.length ? nots.map(esc).join(L('، ', ', ')) : L('المحطة ما قالتش', 'the station did not say')}</div>
    ${bdIds(b.defaults_used).length ? `<div class="msg wait" id="bd-def">${L('قيم افتراضية استخدمتها المحطة', 'Defaults that the station used')}: ${bdIds(b.defaults_used).map(esc).join(L('، ', ', '))}</div>` : ''}
    ${b.stopped && b.stopped !== 'finished' ? `<div class="msg wait" id="bd-cut">${L('البحث وقف قبل ما يخلص، فممكن يكون في موديل أخف', 'The search ended early, so a lighter model may exist')}: ${esc(BD_STOP[b.stopped] || b.stopped)}${b.stopped === 'error' ? `<br>${esc(stStopped('error', b.error))}` : ''}</div>` : ''}${stSentAgain(r)}
    ${built ? `<div style="display:flex;gap:18px;flex-wrap:wrap;margin:10px 0"><div><b class="ltr">${bdN(w.total_kg)} kg</b><br><span class="muted">${L('الوزن الكلي', 'Total weight')}</span></div><div><b class="ltr">${bdN(w.kg_m2, 1)} kg/m²</b><br><span class="muted">${L('على المتر', 'Per square metre')}</span></div><div><b class="ltr">${bdN(b.max_ratio, 3)}</b><br><span class="muted">${L('أعلى نسبة إجهاد', 'Highest ratio')}</span></div></div>
      <div class="muted">${L('الباكيات', 'Bays')}: <span class="ltr">${list(sh.bays_m)}</span> · ${L('البحور', 'Spans')}: <span class="ltr">${list(sh.spans_m)}</span> · ${L('القاعدة', 'Base')}: ${esc(sh.base === 'fixed' ? L('ثابتة', 'Fixed') : sh.base === 'pinned' ? L('مفصلية', 'Pinned') : sh.base || '—')}</div>
      ${b.frame_lines ? `<div class="muted" id="bd-lines">${L('الارتفاع الصافي اللي طلع', 'Clear height that came out')}: <span class="ltr">${bdN(b.frame_lines.clear_height_m, 2)} m</span> · ${L('محاور الحديد جوه الأبعاد الخارجية بـ', 'Steel lines inside the outside dimensions by')} <span class="ltr">${bdN(b.frame_lines.offsets?.across_m, 2)} m</span> ${L('من الجناب و', 'at the sides and')} <span class="ltr">${bdN(b.frame_lines.offsets?.along_m, 2)} m</span> ${L('من النهايات', 'at the ends')}</div>` : ''}
      <div class="tbl-wrap" style="margin-top:8px"><table class="erows" id="bd-parts"><thead><tr><th>${L('الجزء', 'Part')}</th><th>kg</th></tr></thead><tbody>${Object.entries(w.parts || {}).sort((a, b) => bdRank(a[0]) - bdRank(b[0])).map(([k, v]) => `<tr><td>${esc(bdName(k))}</td>${cell(bdN(v))}</tr>`).join('')}${typeof w.allowance === 'number' ? `<tr><td>${L('تقدير للبليتات والمسامير (مش متصمم)', 'Rough figure for plates and bolts (not designed)')}</td>${cell(bdN(w.allowance))}</tr>` : ''}</tbody></table></div>
      ${bdIds(w.not_counted).length ? `<div class="msg wait">${L('مش محسوب في الوزن', 'Not in the weight')}: ${bdIds(w.not_counted).map(esc).join(L('، ', ', '))}</div>` : ''}` : ''}
    ${shapes.length ? `<h5 style="margin:12px 0 6px">${L('الأشكال اللي اتجربت', 'Shapes that were tried')} (${shapes.length})</h5><div class="tbl-wrap"><table class="erows" id="bd-shapes"><thead><tr><th>#</th><th>${L('الشكل', 'Shape')}</th><th>${L('تقديري kg', 'Estimate kg')}</th><th>STAAD kg</th><th>${L('أعلى نسبة', 'Highest ratio')}</th><th>${L('النتيجة', 'Outcome')}</th><th>${L('السبب', 'Reason')}</th></tr></thead><tbody>${shapes.map(s => `<tr${s.state === 'best' ? ' style="font-weight:700"' : ''}>${cell(esc(s.id))}<td dir="auto">${esc(s.words)}</td>${cell(bdN(s.estimate_kg))}${cell(s.staad_kg ? bdN(s.staad_kg) : '—')}${cell(bdN(s.max_ratio, 2))}<td>${esc(BD_STATE[s.state] || s.state)}</td><td dir="auto">${esc(s.why || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${built && loose ? `<div class="msg err" id="bd-loose" style="margin-top:10px"><b>${L('خطوط المدادات والجيرتات اللي شايلة قوة محورية لسه مش مؤكدة', 'The purlin and girt lines that carry axial force are not confirmed yet')}</b><br>${L('STAAD ما فحصهاش بالكامل، ولازم المهندس يراجعها ويأكدها. RAFCO-Frame هيصممها من الأول، وفحص STAAD بعده هو اللي بيتقفل عليه.', 'STAAD has not checked them in full, and the engineer must review and confirm them. RAFCO-Frame designs them again, and they are closed on the STAAD check that follows.')}</div>` : ''}
    ${struts.length ? `<h5 style="margin:12px 0 6px">${L('القوى المحورية: المدادة أو الجيرت بيتجرب الأول', 'Axial forces: the purlin or girt is tried first')}</h5><div class="tbl-wrap"><table class="erows" id="bd-struts"><thead><tr><th>${L('الخط', 'Line')}</th><th>kN</th><th>${L('اللي شايل', 'What carries it')}</th><th>${L('القطاع', 'Section')}</th><th>${L('النسبة', 'Ratio')}</th><th>${L('السبب', 'Reason')}</th></tr></thead><tbody>${struts.map(s => `<tr><td dir="auto">${esc(s.line)}</td>${cell(bdN(s.axial_kN, 1))}<td>${esc(BD_USE[s.use] || s.use)}</td>${cell(esc(s.section))}${cell(bdN(s.ratio, 2))}<td dir="auto">${esc(s.why || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${must.length ? `<details style="margin-top:10px" id="bd-must"><summary><b>${L('ملاحظات المحطة اللي لازم تتراجع', 'The station’s notes that must be handled')} (${must.length})</b></summary><ul style="margin:4px 0 0">${must.map(x => `<li dir="auto"><b>${esc(x.title || x.id)}</b>${x.evidence ? `<br><span class="muted">${esc(x.evidence)}</span>` : ''}</li>`).join('')}</ul></details>` : ''}
    ${files.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">${files.map((n, i) => `<button class="btn ghost sm ltr" data-bdf="${i}">⬇ ${esc(n)}</button>`).join('')}</div>` : ''}`;
}

/** draws the panel. A form that is open is never drawn over */
async function bdDraw(box, ctx, quiet) {
  clearTimeout(box._t); const n = box._n = (box._n || 0) + 1; let st, row, cmp;
  try { [st, row, cmp] = await Promise.all([stStation(), bdLast(ctx.est().id), blLoad(ctx.est().id)]);
    if (row?.status === 'running' && Date.now() - new Date(row.updated_at).getTime() > 10 * 60000) { const { data } = await S.sb.rpc('st_build_release_stuck'); if (data) row = await bdLast(ctx.est().id); } }
  catch (e) {
    if (!box.isConnected || n !== box._n) return;
    if (!stNet(e)) { console.warn('new model', e); if (!box._row) box.hidden = true; return; }   // a database without the table: no panel
    if (!box.hidden && !$('#bd-net', box)) $('h4', box)?.insertAdjacentHTML('afterend', `<div class="msg wait" id="bd-net">${L('الاتصال قطع. ده آخر وضع وصل، والمحطة مكملة لوحدها. الشاشة بتحاول تاني.', 'The connection dropped. This is the last state that arrived; the station goes on by itself. Trying again.')}</div>`);
    box._t = setTimeout(() => box.isConnected && bdDraw(box, ctx, quiet), BD_EVERY); return;
  }
  if (!box.isConnected || n !== box._n) return; $('#bd-net', box)?.remove();
  const live = ['queued', 'running'].includes(row?.status), takes = bdTakes(st), can = !!takes, edit = !!ctx.ed; box.hidden = !can && !row;
  box._t = setTimeout(() => box.isConnected && bdDraw(box, ctx, true), live ? BD_EVERY : 60000);
  const key = JSON.stringify([row?.id, row?.status, row?.updated_at, row?.stop_asked, takes, cmp]); if (box.hidden || (quiet && key === box._key) || (quiet && $('#bd-form', box) && !live) || (quiet && $('#bl-live', box))) return;
  box._key = key; box._row = row; box._takes = takes; box._cmp = cmp; const log = (row?.log || []).slice(-8).map(x => (typeof x === 'string' ? x : x?.text || JSON.stringify(x))).join('\n'), form = box._open && !live && can && edit;
  box.innerHTML = `<h4>${L('موديل جديد من STAAD', 'New model from STAAD')}</h4><div class="muted">${L('المحطة بتاخد بيانات المبنى من RAFCO-Frame وتبني أخف موديل STAAD يقبله. مبنى جمالون عادي بس: من غير كرين ولا ميزانين.', 'The station takes the building’s data from RAFCO-Frame and builds the lightest model that STAAD accepts. Plain gable buildings only: no crane, no mezzanine.')}</div>
    ${live ? `<div class="msg in" id="bd-live" style="margin-top:8px"><b>${row.status === 'queued' ? L('في الطابور. فحوصات STAAD العادية بتعدّي الأول', 'Waiting. The normal STAAD checks go first') : L('المحطة بتعمل الموديل. ممكن ياخد ساعات', 'The station is making the model. It can take hours')}</b><br>${L('فحص STAAD العادي بيعدّي في النص. لكن "صمّم على STAAD" لأي مبنى بيستنى لحد ما يخلص.', 'Normal STAAD checks go in between. A "design in STAAD" of any building waits until it ends.')}${row.stop_asked ? `<br>${L('طلب الإيقاف وصل. هتقف بعد الشكل اللي شغالة عليه', 'Asked to stop. It ends after the shape it is on')} (${esc(row.stop_asked_by_name || '')})` : ''}${log ? `<pre class="ltr" style="max-height:140px;overflow:auto;font-size:11px;margin:6px 0 0">${esc(log)}</pre>` : ''}</div>` : ''}
    ${live && edit && !row.stop_asked ? `<button class="btn ghost" id="bd-stop">■ ${row.status === 'queued' ? L('الغي الطلب', 'Cancel the request') : L('وقف واعرض أحسن نتيجة وصل لها', 'Stop and keep the best so far')}</button>` : ''}
    ${row?.status === 'error' ? `<div class="msg err" id="bd-fail" style="margin-top:8px"><b>${L('الموديل ما كملش', 'The model was not finished')}</b><br><span dir="auto">${esc(row.error || '')}</span></div>` : ''}${row?.status === 'cancelled' ? `<div class="msg wait" style="margin-top:8px">${L('الطلب اتلغى.', 'The request was cancelled.')}</div>` : ''}
    ${row?.status === 'done' ? `<div style="margin-top:8px">${bdResultHtml(row)}</div>` : ''}
    ${row?.layouts ? blTable(row.layouts, !live && can && edit) : ''}
    ${row ? `<div class="muted" style="margin-top:6px">${L('الطلب', 'Request')} <span class="ltr">#${row.id}</span> · ${esc(row.created_by_name || '')} · ${esc(new Date(row.created_at).toLocaleString())}</div>` : ''}
    ${!live && !can && edit ? `<div class="msg wait" style="margin-top:8px">${L('محطة STAAD اللي بتعمل موديلات جديدة مش متصلة دلوقتي.', 'No STAAD station that makes new models is connected now.')}</div>` : ''}
    ${!live && can && edit && !form ? `<button class="btn" id="bd-open" style="margin-top:10px">${BD_GO}</button>` : ''}${form ? bdFormHtml(box._x = bdTake($('.rf'), ctx, takes, bdMins(ctx), cmp), bdMins(ctx), cmp) : ''}`;
  bdWire(box, ctx, row);
}

function bdWire(box, ctx, row) {
  const on = (s, fn) => { const x = $(s, box); if (x) x.onclick = fn; };
  on('#bd-open', () => { box._open = true; bdDraw(box, ctx); });
  on('#bd-stop', async e => { const b = e.currentTarget; b.disabled = true; const { error } = await S.sb.rpc('st_build_stop', { p_build: row.id }); if (error) fail(error); bdDraw(box, ctx); });
  $$('[data-bdf]', box).forEach(a => a.onclick = async () => { try { const nm = Object.keys(row.files)[Number(a.dataset.bdf)], { data, error } = await ST_FILES().download(row.files[nm]); if (error) throw error; const u = URL.createObjectURL(data), x = document.createElement('a'); x.href = u; x.download = nm; x.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); } catch (e) { fail(e); } });
  if (row?.layouts) blMore(box, ctx, row);
  const f = $('#bd-form', box); if (!f) return;
  const min = $('#bd-min', f); min.onchange = () => { const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _build: { ...(cur.inputs?._build || {}), minutes: min.value.trim() } }; ctx.markDirty(); bdDraw(box, ctx); };
  blWire(box, ctx); on('#bd-again', () => bdDraw(box, ctx));
  on('#bd-send', async e => {
    if ($('#bl-live', box)) return;                              // a comparison is running already
    const b = e.currentTarget, take = () => bdTake($('.rf'), ctx, box._takes, min.value, box._cmp), same = x => !x.bad.length && JSON.stringify(x) === JSON.stringify(box._x), now = take(), cmp = box._cmp, stale = () => { toast(L('بيانات المبنى اتغيرت. راجعها تاني قبل ما تبعت.', 'The building’s data changed. Review it again before sending.'), true); return bdDraw(box, ctx); }; let { options } = now, layouts = null;
    if (!same(now)) return stale();
    if (!await confirmBox(`${L('المحطة ممكن تشتغل على الموديل ده لحد', 'The station may work on this model for up to')} ${options.max_minutes} ${L('دقيقة، و"صمّم على STAAD" لأي مبنى هيستنى لحد ما يخلص. تبعت؟', 'minutes, and a "design in STAAD" of any building waits until it ends. Send it?')}`)) return;
    if (blOn(cmp)) {
      let got; try { got = await blRun(box, ctx, $('.rf'), now, cmp); } catch (x) { $('#bd-err', box).innerHTML = ''; return fail(x); }
      if (!got || !box.isConnected) return; if (!same(take())) return stale();
      layouts = { compared: Object.keys(BL_NONE).filter(k => cmp[k]), by: 'steel', rf_job: String(got.job), rows: got.rows };
      if (!got.send) { $('#bd-err', box).innerHTML = `<div class="msg err" style="margin-top:10px">${L('ولا شكل ناجح في RAFCO-Frame، فمفيش حاجة اتبعتت.', 'No layout passes in RAFCO-Frame, so nothing was sent.')}</div>${blTable(layouts)}`; return; }
      options = { ...options, build: { ...options.build, ...got.send } };
    }
    const { error } = await S.sb.from('st_builds').insert({ model_id: ctx.est().id, options, ...(layouts ? { layouts } : {}) });
    if (error) { return fail(/layout comparison/.test(error.message) ? (bdDraw(box, ctx), blWords(error)) : /st_builds_one_live|duplicate key/.test(error.message) ? new Error(L('فيه طلب شغال للمبنى ده بالفعل', 'This building has a request already')) : /no STAAD station can make/.test(error.message) ? new Error(L('مفيش محطة STAAD بتعمل موديلات جديدة لسه', 'No STAAD station can make a new model yet')) : error); }
    box._open = false; bdDraw(box, ctx);
  });
}

{ const base = rfTab; rfTab = async function (el, ctx) {
    if (ctx.design && ctx.est()?.id) { $('#bd-box')?.remove(); el.insertAdjacentHTML('beforebegin', '<div class="panel wide" id="bd-box" hidden></div>'); bdDraw($('#bd-box'), ctx).catch(e => console.warn('new model', e)); }
    return base(el, ctx);
  }; }
// a design that waits behind a build says why
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!ctx.design || !box.isConnected) return;
    try { const row = await stLast(ctx); if (row?.status !== 'queued' || row.kind !== 'design') return;
      const { data, error } = await S.sb.from('st_builds').select('pcode,building').eq('status', 'running').limit(1); if (error || !data?.length || !box.isConnected || $('#bd-hold', box)) return;
      $('.panel > h4', box)?.insertAdjacentHTML('afterend', `<div class="msg wait" id="bd-hold">${L('التصميم ده مستني: المحطة بتعمل موديل جديد للمبنى', 'This design waits: the station is making a new model of')} <span class="ltr">${esc(data[0].pcode)} ${esc(data[0].building)}</span></div>`);
    } catch (e) { console.warn('new model', e); }
  }; }
