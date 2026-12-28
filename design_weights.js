/* RAFCO ERP — the weights of the building, large and first on the design screen (Amro, 28 Dec 2026): steel, connections, cold formed, bolts, total.
   Every figure comes from RAFCO-Frame's own list of quantities. After a design by STAAD, and until RAFCO-Frame has run on its final sections, the frames take the weight that STAAD changed.
   - Connections: RAFCO-Frame gives a percentage of the steel (plates, stiffeners and bolts together), not a sum of parts. The card says so.
   - Bolts: RAFCO-Frame gives no weight. Their number and size are in its drawing data file, so the weight is an estimate for the frame connections, and it is part of the connections, not added to the total.
   A figure that is not there is said to be missing, never shown as zero. Reads only: no SQL, nothing is saved. Loaded after design_suggest.js. */
'use strict';
const wtNum = v => (typeof v === 'number' && isFinite(v) ? v : null), wtSum = a => a.reduce((x, y) => x + y, 0);
const WT_COLD = /^\s*\d?\s*[ZC]\s?\d/i;                                    // Z200x60x20x2, C150..., and pairs 2Z200...; a pipe CHS is not one
/** result = RAFCO-Frame's result, row = the last STAAD request. null when there is no list of quantities */
function wtCalc(result, row, id) {
  const s = result?.summary, B = (result?.buildings || []).length > 1 ? result.buildings : [s], q = B.flatMap(b => (Array.isArray(b?.quantities) && b.quantities.length ? b.quantities : [null]));
  if (!q.length || q.some(x => wtNum(x?.kg) == null)) return null;
  const D = row?.result?.design, mine = row?.kind === 'design' && row.status === 'done' && row.result?.status === 'ok' && String(row.rf_job) === String(id) && String(row.rf_applied_job) !== String(id), staad = mine && wtNum(D?.final_kg) != null && wtNum(D?.start_kg) != null;
  const cold = wtSum(q.filter(x => WT_COLD.test(x.section || '')).map(x => x.kg)), frames = wtSum(q.filter(x => SY_FRAME.test(x.item || '')).map(x => x.kg)) + (staad ? D.final_kg - D.start_kg : 0), other = wtSum(q.filter(x => !SY_FRAME.test(x.item || '') && !WT_COLD.test(x.section || '')).map(x => x.kg));
  const pct = wtNum(s?.conn_pct), steel = frames + other, conn = pct > 0 ? pct * (steel + cold) : null, ready = !mine && s?.stage !== 'members_only' && (s?.connections || []).length > 0;
  return { steel, frames, other, cold, pct, conn, total: steel + cold + (conn || 0), staad, ready, area: wtNum(s?.area) };
}
/** one bolt with its nut and washer, kg. d and grip in mm: the shank by its length, the head, nut and washer by the cube of the diameter */
const wtBolt = (d, grip) => 6.165e-6 * d * d * Math.ceil((grip + 1.35 * d) / 5) * 5 + 3e-5 * d ** 3;
/** the frame bolts in one drawing data file: { n, kg, missed }. missed = connections whose bolts could not be counted */
function wtBolts(d) {
  const F = new Map((d?.frames || []).map(f => [f.id, (f.grids || []).length])), o = { n: 0, kg: 0, missed: 0 };
  for (const c of d?.connections || []) {
    const n = wtNum(c.bolts?.n), dia = wtNum(c.bolts?.d), t = wtNum(c.end_plate?.t), col = c.drawn_for?.column, loc = Array.isArray(c.locations) ? c.locations : [], by = new Map(); for (const l of loc) by.set(l.frame, (by.get(l.frame) || 0) + 1);
    if (!(n > 0) || !(dia > 0) || !(t > 0) || !by.size || [...by.keys()].some(k => !F.get(k))) { o.missed++; continue; }
    const grip = col ? t + (wtNum(col.tf) ?? t) + (wtNum(c.backing_plate_t) || 0) : 2 * t, joints = wtSum([...by].map(([k, x]) => F.get(k) * (c.type === 'ridge' ? Math.ceil(x / 2) : x)));     // the two rafters of one ridge are one joint
    o.n += n * joints; o.kg += n * joints * wtBolt(dia, grip);
  }
  return o;
}
const WT_BOLTS = new Map();
async function wtReadBolts(j) {
  const key = String(j.id); if (WT_BOLTS.has(key)) return WT_BOLTS.get(key);
  const files = (j.result?.files || []).filter(f => f.kind === 'design_data'); if (!files.length) return null; const all = { n: 0, kg: 0, missed: 0 };
  for (const f of files) { const b = wtBolts(JSON.parse(await (f.path ? (await getBlob(f.path)).blob : await rfBlob(j.id, f.name)).text())); for (const k of Object.keys(all)) all[k] += b[k]; }
  WT_BOLTS.set(key, all); return all;
}
const wtKg = v => `<bdi dir="ltr">${esc(fmt(Math.round(v)))} kg</bdi>`;
/** bolts: an object, null = no file, undefined = still being read, an Error = the file could not be read */
function wtHtml(w, bolts, note, count) {
  if (!w) return `<h4>⚖ ${L('أوزان المبنى', 'Building weights')}</h4><div class="msg wait">${L('RAFCO-Frame ما بعتش جدول الكميات مع التصميم ده، فمفيش أوزان تتعرض.', 'RAFCO-Frame sent no list of quantities with this design, so there are no weights to show.')}</div>`;
  const card = (k, name, v, sub, hot) => `<div class="kpi" data-wt="${k}"${hot ? ' style="background:var(--navy);border-color:var(--navy)"' : ''}><div class="l" style="font-size:14px;font-weight:600${hot ? ';color:#fff' : ''}">${name}</div><div class="v" style="font-size:${v ? 26 : 16}px;margin:4px 0${hot ? ';color:#fff' : ''}">${v || L('لسه ما اتحسبش', 'Not calculated yet')}</div><div class="l"${hot ? ' style="color:#dfe5f2"' : ''}>${sub}</div></div>`;
  const got = bolts && !(bolts instanceof Error) && bolts.n > 0;
  const boltSub = got ? `≈ ${L('تقديري', 'estimate')}: <bdi dir="ltr">${esc(fmt(bolts.n))}</bdi> ${L('مسمار في وصلات الفريمات، وداخل في وزن الوصلات', 'bolts in the frame connections, already in the connections weight')}${bolts.missed ? `. ${L('وصلات مسامير ما اتعدتش', 'Connections whose bolts were not counted')}: ${bolts.missed}` : ''}`
    : !w.ready ? L('بيتحسب بعد تصميم الكونكشنات والقواعد', 'Comes after the connections and bases are designed') : bolts === undefined ? L('بيتقري من ملف الرسم…', 'Reading the drawing data…') : bolts instanceof Error ? L('ملف بيانات الرسم ما اتقراش', 'The drawing data file could not be read') : L('RAFCO-Frame ما بعتش عدد المسامير ومقاسها', 'RAFCO-Frame did not send the number and size of the bolts');
  return `<h4>⚖ ${L('أوزان المبنى', 'Building weights')}</h4><div class="kpis" style="margin-bottom:8px">
    ${card('steel', L('الحديد', 'Steel'), wtKg(w.steel), `${L('الفريمات وأعمدة النهاية', 'Frames and end wall columns')} ${wtKg(w.frames)}<br>${L('الشكالات وباقي الحديد', 'Bracing and other steel')} ${wtKg(w.other)}`)}
    ${card('conn', L('الوصلات', 'Connections'), w.conn == null ? '' : wtKg(w.conn), w.conn == null ? L('RAFCO-Frame ما بعتش نسبة الوصلات', 'RAFCO-Frame sent no percentage for connections') : `${L('نسبة', 'Taken as')} <bdi dir="ltr">${esc(+(w.pct * 100).toFixed(1))}%</bdi> ${L('من RAFCO-Frame للبليتات والمسامير، مش وزن فعلي', 'by RAFCO-Frame for plates and bolts, not a weight of the parts')}`)}
    ${card('cold', L('الكولد فورمد', 'Cold formed'), wtKg(w.cold), L('المدادات والجيرتات', 'Purlins and girts'))}
    ${card('bolts', L('المسامير', 'Bolts'), got ? wtKg(bolts.kg) : '', boltSub)}
    ${card('total', L('الإجمالي', 'Total'), wtKg(w.total), `${w.conn == null ? L('من غير الوصلات', 'Without connections') : L('شامل الوصلات', 'With connections')}${w.area ? ` · <bdi dir="ltr">${esc(fmt(w.total / w.area, 1))} kg/m²</bdi>` : ''}`, true)}</div>
    ${count > 1 ? `<div><b>${L('ده وزن مبنى واحد.', 'This is the weight of one building.')}</b> ${L('عدد المباني المتطابقة', 'Identical buildings')}: ${count}${L('، ووزنهم كلهم', ', all of them')} <b>${wtKg(w.total * count)}</b></div>` : ''}
    <div class="muted">${note} ${L('الجوايط والصاج مش محسوبين هنا.', 'Anchor bolts and sheeting are not in these figures.')}</div>`;
}
function wtPut(out, html, before) {
  let el = $('#wt-box', out); if (!el) { el = document.createElement('div'); el.id = 'wt-box'; el.className = 'panel wide'; }
  el.innerHTML = html; if (before ? el.nextElementSibling !== before : out.firstElementChild !== el) { if (before) before.before(el); else out.prepend(el); } return el;
}
const wtCount = ctx => Number(ctx.est().inputs?._rframe?.count) || 1;
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); const out = box.parentElement; if (!ctx.design || !box.isConnected || !out || j?.status === 'error') return;
    let row; try { row = await stLast(ctx); } catch (e) { return; } if (!box.isConnected) return;
    const w = wtCalc(j.result, row, j.id), changed = !!sgChanged(root, ctx, j);
    const note = `${changed ? `<b>${L('بيانات المبنى اتغيرت بعد التصميم، والأوزان دي للتصميم القديم.', 'The building data changed after the design; these weights belong to the earlier one.')}</b> ` : ''}${w?.staad ? L('الفريمات بوزن تصميم STAAD، والباقي من أول حساب لـ RAFCO-Frame وهيتحدث بعد حساب الوصلات والقواعد.', 'The frames have the weight of STAAD’s design. The rest is from RAFCO-Frame’s first run and is updated after the connections and bases are calculated.') : L('الأوزان من جدول كميات RAFCO-Frame.', 'The weights are from RAFCO-Frame’s list of quantities.')}`;
    const seen = WT_BOLTS.get(String(j.id)), draw = b => wtPut(out, wtHtml(w, b, note, wtCount(ctx)), box); draw(w?.ready ? seen : null); if (!w?.ready || seen) return;
    let b; try { b = await wtReadBolts(j); } catch (e) { console.warn('bolts', e); b = e instanceof Error ? e : new Error(String(e)); } if (box.isConnected && box._wtJob === String(j.id)) draw(b);
  }; }
{ const base = stPanel; stPanel = function (box, root, ctx, j) { box._wtJob = String(j?.id); return base(box, root, ctx, j); }; }     // two designs drawn one after the other: the late answer of the first is dropped
// a saved design, when its engine is not there
{ const base = rfShowSaved; rfShowSaved = function (root, ctx, R) { base(root, ctx, R); const out = $('#rf-out', root); if (!ctx.design || !out || !R?.summary) return;
    wtPut(out, wtHtml(wtCalc({ summary: R.summary, buildings: R.summary.buildings }, null, R.job), null, L('الأوزان من آخر حساب محفوظ لـ RAFCO-Frame.', 'The weights are from the last saved run of RAFCO-Frame.'), wtCount(ctx))); }; }
