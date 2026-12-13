// ======================================================================
//  r24.js — round 24 (2.26), N29 stronger nesting (less waste)
//  plates: several packing orders are tried for every stock size and the layout with the least steel bought wins
//          (the old single order is kept as the "before" figure)
//  bars:   each new bar is filled with the best combination of the remaining pieces (dynamic programming, 5 mm),
//          over every stock length; the result is used only when it needs less steel than the old way
//  plate splicing: allowed per project by DETAILING only (switch + rules); long strip plates (flanges / webs)
//          that do not fit a sheet are cut in segments joined by a CJP butt weld; the splices are listed
// ======================================================================
const NZ_ORDERS = [
  (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h,   // the old order (longest side)
  (a, b) => b.w * b.h - a.w * a.h,                                                // biggest area
  (a, b) => b.h - a.h || b.w - a.w,                                               // tallest
  (a, b) => b.w - a.w || b.h - a.h,                                               // widest
  (a, b) => (b.w + b.h) - (a.w + a.h),                                            // perimeter
  (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h)];
let NZ_LEGACY = false;
function packSheetsOrd(pieces, S0, gap, margin, cmp) {
  const W = S0.w - 2 * margin + gap, H = S0.l - 2 * margin + gap, sheets = [], bad = [];
  for (const p of pieces.slice().sort(cmp)) {
    const w = p.w + gap, h = p.h + gap;
    if (!((w <= W && h <= H) || (h <= W && w <= H))) { bad.push(p); continue; }
    let done = false;
    for (const s of sheets) { const f = s.bin.fit(w, h, true); if (f) { s.bin.place(f); s.parts.push({ p, x: f.x + margin, y: f.y + margin, r: f.r }); s.area += p.area; done = true; break; } }
    if (!done) { const bin = maxRects(W, H), f = bin.fit(w, h, true); bin.place(f); sheets.push({ bin, size: S0, parts: [{ p, x: f.x + margin, y: f.y + margin, r: f.r }], area: p.area }); }
  }
  return { sheets, bad };
}
{ const base = packSheets; packSheets = function (pieces, S0, gap, margin) {
    if (NZ_LEGACY || pieces.length < 2) return base(pieces, S0, gap, margin);
    let best = null;
    for (const cmp of NZ_ORDERS) { const r = packSheetsOrd(pieces, S0, gap, margin, cmp);
      // fewer sheets first; then the emptiest last sheet (its leftover becomes a bigger remnant)
      const last = r.sheets.length ? r.sheets[r.sheets.length - 1].area : 0, score = r.bad.length * 1e15 + r.sheets.length * 1e12 + last;
      if (!best || score < best.score) best = { ...r, score }; }
    return { sheets: best.sheets, bad: best.bad }; }; }

// bars: fill each bar with the best subset (5 mm steps), try every stock length, keep it only if it is better
function nestBarsDP(pieces, stocks, o) {
  const kerf = nz(o.kerf), step = 5, out = [], left = pieces.slice().sort((a, b) => b.len - a.len), maxS = Math.max(...stocks);
  if (left.some(p => p.len + kerf > maxS)) return null;
  while (left.length) {
    let best = null;
    for (const S0 of stocks) { const cap = Math.floor(S0 / step), dp = new Int32Array(cap + 1).fill(-1), from = new Int32Array(cap + 1).fill(-1), via = new Int32Array(cap + 1).fill(-1); dp[0] = 0;
      left.forEach((p, i) => { const w = Math.ceil((p.len + kerf) / step); for (let c = cap; c >= w; c--) if (dp[c - w] >= 0 && dp[c] < 0) { dp[c] = 1; from[c] = c - w; via[c] = i; } });
      let c = cap; while (c > 0 && dp[c] < 0) c--; const idx = []; let k = c; while (k > 0) { idx.push(via[k]); k = from[k]; }
      const used = idx.reduce((a, i) => a + left[i].len + kerf, 0), u = used / S0;
      if (idx.length && (!best || u > best.u + 1e-9 || (Math.abs(u - best.u) < 1e-9 && S0 > best.S0))) best = { S0, idx, used, u }; }
    if (!best) return null;
    const take = new Set(best.idx); out.push({ stock: best.S0, used: best.used, cuts: best.idx.map(i => ({ mark: left[i].mark, len: left[i].len })) });
    for (let i = left.length - 1; i >= 0; i--) if (take.has(i)) left.splice(i, 1);
  }
  return out;
}
{ const base = nestBars; nestBars = function (pieces, stocks, o) {
    const r = base(pieces, stocks, o); if (NZ_LEGACY || !pieces.length) return r;
    try {
      // pieces that the old way put on remnants stay there; the rest is re-packed
      const onRem = (r.rems || []).flatMap(b => b.cuts.map(c => c.mark + '|' + c.len)), pool = pieces.slice(), keep = [];
      onRem.forEach(k => { const i = pool.findIndex(p => p.mark + '|' + p.len === k); if (i >= 0) keep.push(pool.splice(i, 1)[0]); });
      if (r.bars.some(b => b.cuts.some(c => c.splice))) return r;   // spliced bars: keep the old result
      const dp = nestBarsDP(pool, stocks, o); if (!dp) return r;
      const tot = bs => bs.reduce((a, b) => a + b.stock, 0);
      if (tot(dp) < tot(r.bars) - 1e-6) return { ...r, bars: dp, dpGain: tot(r.bars) - tot(dp) };
    } catch (e) { console.warn(e); }
    return r; }; }

// ---------- plate splicing rules (detailing) ----------
async function nestRules(pno) { const { data } = await S.sb.from('nest_rules').select('*').eq('project_no', pno).maybeSingle().then(x => x, () => ({ data: null })); return data || { project_no: pno, plate_splice: false, min_seg: 1000, end_clear: 500, stagger: 300, max_splices: 1 }; }
const canNestRules = () => isAdm() || ME().role === 'detailing' || ME().dept === 'detailing' || isHead?.('engineering');
{ const base = nestZipUI; nestZipUI = async function (el) { await base(el);
    const sel = $('#nz-p', el), use = $('#nz-use', el); if (!sel || !use) return;
    use.insertAdjacentHTML('afterend', `<details class="card" id="nz-spl"><summary><b>🔗 ${L('توصيل البلتات', 'Plate splicing')}</b> <span class="muted" id="nz-spl-s"></span></summary><div id="nz-spl-b"></div></details>`);
    const draw = async () => { const pno = sel.value, s = $('#nz-spl-s', el), b = $('#nz-spl-b', el); if (!pno) { s.textContent = ''; b.innerHTML = ''; NZ._spl = null; return; }
      const R = await nestRules(pno); NZ._spl = R.plate_splice ? R : null; s.textContent = R.plate_splice ? '✔ ' + L('مسموح (قرار الديتيلنج)', 'allowed (detailing)') : '✖ ' + L('مش مسموح', 'not allowed');
      const ed = canNestRules(), dis = ed ? '' : 'disabled';
      b.innerHTML = `<p class="muted">${L('للشرايح الطويلة بس (فلانشات وويب القطاعات المجمعة) اللي أطول من اللوح — لحام نافذ CJP. الإند بليت والبيز بليت والجاسيت والستفنر ما بتتوصلش. القرار للديتيلنج.', 'Long strip plates only (built-up flanges / webs) longer than the sheet — CJP butt weld. End plates, base plates, gussets and stiffeners are never spliced. Detailing decides.')}</p>
        <div class="form-grid"><label class="chk"><input type="checkbox" id="ns-on" ${R.plate_splice ? 'checked' : ''} ${dis}> ${L('مسموح توصيل البلتات في المشروع ده', 'Plate splicing allowed on this project')}</label>
        <div class="field"><label>${L('أقل طول حتة mm', 'Min segment mm')}</label><input type="number" id="ns-min" value="${R.min_seg}" ${dis}></div>
        <div class="field"><label>${L('بعد التوصيلة عن طرف العضو mm', 'Splice away from the member ends mm')}</label><input type="number" id="ns-end" value="${R.end_clear}" ${dis}></div>
        <div class="field"><label>${L('بعد توصيلة الفلانش عن الويب mm', 'Flange vs web splice stagger mm')}</label><input type="number" id="ns-stg" value="${R.stagger}" ${dis}></div>
        <div class="field"><label>${L('أقصى عدد توصيلات في القطعة', 'Max splices per part')}</label><input type="number" id="ns-max" value="${R.max_splices}" ${dis}></div></div>
        ${ed ? `<button class="btn green sm" id="ns-save">✔ ${L('احفظ (الديتيلنج)', 'Save (detailing)')}</button>` : `<p class="muted">${L('التعديل للديتيلنج بس', 'Only detailing can change this')}</p>`}`;
      if ($('#ns-save', b)) $('#ns-save', b).onclick = async () => { const row = { project_no: pno, plate_splice: $('#ns-on', b).checked, min_seg: nz($('#ns-min', b).value) || 1000, end_clear: nz($('#ns-end', b).value), stagger: nz($('#ns-stg', b).value), max_splices: Math.max(1, nz($('#ns-max', b).value) || 1), updated_by_name: myName(), updated_at: new Date().toISOString() };
        const { error } = await S.sb.from('nest_rules').upsert(row); if (error) return fail(error); await logEvent({ pcode: pno }, 'note', `🔗 ${L('توصيل البلتات', 'plate splicing')}: ${row.plate_splice ? 'ON' : 'OFF'} (${myName()})`); toast('✔'); draw(); }; };
    sel.addEventListener('change', draw); draw(); }; }
// long strips that do not fit any sheet → segments (only when detailing allowed it); the splices are reported
{ const base = nestPlates; nestPlates = function (parts, stock, gap, margin, rems) {
    const R = NZ._spl; if (!R || NZ_LEGACY) return base(parts, stock, gap, margin, rems);
    const maxL = Math.max(...stock.map(s => Math.max(s.w, s.l))) - 2 * margin, maxW = Math.max(...stock.map(s => Math.min(s.w, s.l))) - 2 * margin, out = [], spl = [];
    for (const p of parts) { const L0 = Math.max(p.w, p.h), W0 = Math.min(p.w, p.h), strip = !p.loops || p.area / (p.w * p.h) > 0.97;
      if (!(L0 > maxL && W0 <= maxW && strip)) { out.push(p); continue; }
      const n = Math.ceil(L0 / maxL); if (n - 1 > R.max_splices) { out.push(p); continue; }
      let segs = Array(n).fill(L0 / n);   // equal segments keep the splice away from both ends
      if (Math.min(...segs) < R.min_seg || L0 / n < R.end_clear) { out.push(p); continue; }
      segs = segs.map(x => Math.round(x));
      segs.forEach((len, i) => out.push({ ...p, id: p.id + '/S' + (i + 1), mark: `${p.mark}/S${i + 1}`, w: W0, h: len, area: W0 * len, loops: null, spliceOf: p.mark }));
      spl.push({ mark: p.mark, len: L0, at: segs.slice(0, -1).map((x, i) => segs.slice(0, i + 1).reduce((a, y) => a + y, 0)) }); }
    const res = base(out, stock, gap, margin, rems); res._splices = spl; NZ._lastSplices = spl; return res; }; }
{ const base = nestZipShow; nestZipShow = function (pno, R, res) { base(pno, R, res);
    try { const S1 = NZ._lastSplices || []; NZ._lastSplices = null;
      if (S1.length) R.insertAdjacentHTML('afterbegin', `<div class="msg wait">🔗 ${L('توصيل بلتات (CJP — لحام نافذ كامل، فحص QC / UT حسب المواصفات)', 'Plate splices (CJP butt weld — QC / UT as the spec asks)')}: ${S1.map(s => `<b class="ltr">${esc(s.mark)}</b> L${fmt(s.len)} → ${L('توصيلة عند', 'splice at')} ${s.at.map(x => fmt(x)).join(' / ')} mm`).join(' · ')}<br><span class="muted">${L('راعي بُعد توصيلة الفلانش عن الويب', 'Keep the flange splice away from the web splice by')} ${fmt(NZ._spl?.stagger || 0)} mm</span></div>`);
      // before / after: the same parts with the old single-order packing
      const parts = res.pres.flatMap(g => g.sheets.filter(s => !s.size.rem).flatMap(s => s.parts.map(x => x.p)).concat(g.bad || []));
      if (parts.length) { const stock = NZ.plates.stock.map(s => ({ t: s.t === '' ? null : Number(s.t), w: Number(s.w), l: Number(s.l) })).filter(s => s.w > 0 && s.l > 0).map(s => s.w > s.l ? { ...s, w: s.l, l: s.w } : s);
        const keepR = NZ._prem; NZ._prem = []; NZ_LEGACY = true; let old; try { old = nestPlates(parts, stock, NZ.plates.gap, NZ.plates.margin, []); } finally { NZ_LEGACY = false; NZ._prem = keepR; }
        const kg = rs => plateSummary(rs).reduce((a, r) => a + r.kg, 0), a = kg(old), b = kg(res.pres);
        if (a > 0) R.insertAdjacentHTML('afterbegin', `<div class="msg ${b < a ? 'in' : ''}">📉 ${L('البلتات', 'Plates')}: ${L('الطريقة القديمة', 'old way')} <b class="num">${fmt(a / 1000, 2)} t</b> → ${L('دلوقتي', 'now')} <b class="num">${fmt(b / 1000, 2)} t</b>${b < a ? ` — ${L('توفير', 'saved')} <b class="num">${fmt((a - b) / 1000, 2)} t</b> (${fmt((a - b) / a * 100, 1)}%)` : ''}</div>`); }
      const g = res.bres.reduce((a, r) => a + nz(r.dpGain) / 1000 * nz(r.g?.kgm), 0);
      if (g > 0.5) R.insertAdjacentHTML('afterbegin', `<div class="msg in">📉 ${L('الهوت رولد: التوزيع الجديد وفّر', 'Hot rolled: the new cutting plan saved')} <b class="num">${fmt(g / 1000, 2)} t</b></div>`); } catch (e) { console.warn(e); } }; }
