/* RAFCO ERP — nesting for the detailing head (note 4): plates (DXF shapes / part-list plates on stock sheets)
   and hot-rolled profiles (cut lengths on 6 / 12 m bars, optional splicing vertical or 45°). PDF + purchase request. */
'use strict';

// ---------------- DXF (ASCII) → loops of points in mm ----------------
// shape → rotated to its smallest bounding rectangle, origin at 0,0

// ---------------- MaxRects bin packing (best short side fit, 90° rotation) ----------------

// ---------------- round 10: pair non-rectangular copies (trapezoids, tapered strips, stiffener triangles) rotated 180° ----------------
// rotate a piece's loops 90° inside its box: (x,y) → (y, w − x)
// composite placements → the two real pieces (each with its own outline; positions in the packing frame)
// pieces [{id, mark, w, h, area, loops}] → sheets of one stock size

// ---------------- profiles: Tekla profile text → store type / size ----------------

// 1-D cutting: First-Fit-Decreasing on the longest stock, shrink bars to shorter stock, optional splice (1 joint per piece)

// ---------------- page ----------------
async function pageNesting() {
  if (!isHead('detailing') && !isAdm()) { $('#page').innerHTML = `<div class="empty">${L('النستنج متاح لرئيس قسم الديتيلنج بس', 'Nesting is for the detailing head only')}</div>`; return; }
  $('#page').innerHTML = `<div class="page-head"><h1>${L('النستنج — بلتات وقطاعات', 'Nesting — plates & profiles')}</h1></div><div id="ns"></div>`;
  await pickProject($('#ns'), async () => { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no').eq('kind', 'part')).catch(() => []);
    const set = new Set(its.map(i => i.project_no)); (S.projects || []).filter(p => /^P\d+$/.test(p.project_no)).forEach(p => set.add(p.project_no));
    return [...set].sort().map(c => ({ code: c, name: pname(c) })); }, nestProject, S._pick);
}
async function nestProject(pno, el, kind = 'plates') {
  const parts = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'part').order('mark')).catch(() => []);
  const runs = await fetchAll(() => S.sb.from('nest_runs').select('id,kind,created_at,created_by_name,total_weight,pr_id').eq('project_no', pno).order('id', { ascending: false })).catch(() => []);
  el.innerHTML = `<div class="tabs"><a data-k="plates" class="${kind === 'plates' ? 'active' : ''}">▭ ${L('البلتات (DXF / البارت ليست)', 'Plates (DXF / part list)')}</a><a data-k="profiles" class="${kind === 'profiles' ? 'active' : ''}">⌶ ${L('القطاعات الهوت رولد', 'Hot-rolled profiles')}</a></div>
    <div id="nb"></div>${runs.length ? `<h3 class="sec">${L('نستنج سابق', 'Previous runs')}</h3><ul class="flist">${runs.map(r => `<li>${r.kind === 'plates' ? '▭' : '⌶'} <span class="num">${esc(String(r.created_at).slice(0, 16).replace('T', ' '))}</span> — ${esc(r.created_by_name || '')} — <b class="num">${fmt(nz(r.total_weight) / 1000, 3)} t</b> ${r.pr_id ? '✔ PR' : ''}</li>`).join('')}</ul>` : ''}`;
  $$('.tabs a', el).forEach(a => a.onclick = () => nestProject(pno, el, a.dataset.k));
  if (kind === 'plates') nestPlatesUI(pno, $('#nb', el), parts); else nestBarsUI(pno, $('#nb', el), parts);
}
function nestPlatesUI(pno, el, parts) {
  const st = NEST[pno + 'p'] = NEST[pno + 'p'] || { gap: 10, margin: 10, grade: 'S275', stock: [{ t: '', w: 1500, l: 6000 }, { t: '', w: 2000, l: 6000 }, { t: '', w: 1250, l: 2500 }], dxf: [], usePL: true };
  const pl = parts.map(p => ({ p, d: plateParse(p.profile) })).filter(x => x.d && nz(x.p.length_mm));
  el.innerHTML = `<div class="card"><div class="form-grid">
      <div class="field"><label>${L('المسافة بين القطع (Kerf + Gap) mm', 'Gap between parts (kerf + gap) mm')}</label><input type="number" id="np-g" value="${st.gap}"></div>
      <div class="field"><label>${L('هامش حواف اللوح mm', 'Sheet edge margin mm')}</label><input type="number" id="np-m" value="${st.margin}"></div>
      <div class="field"><label>${L('الرتبة', 'Grade')}</label><input id="np-gr" value="${esc(st.grade)}" list="dl-np-gr"><datalist id="dl-np-gr">${ST_GRADES.map(g => `<option value="${g}">`).join('')}</datalist></div></div>
    <h3 class="sec">${L('مقاسات ألواح الستوك', 'Stock sheet sizes')}</h3><table class="lines" id="np-st"><thead><tr><th>${L('التخانة mm (فاضي = كل التخانات)', 'Thickness mm (blank = all)')}</th><th>${L('العرض mm', 'Width mm')}</th><th>${L('الطول mm', 'Length mm')}</th><th></th></tr></thead><tbody></tbody></table>
    <button class="btn ghost sm" id="np-sa">+ ${L('مقاس', 'Size')}</button></div>
    <div class="card"><h3 class="sec" style="margin-top:0">${L('القطع', 'Parts')}</h3>
      <label class="chk"><input type="checkbox" id="np-pl" ${st.usePL ? 'checked' : ''}> ${L('بلتات البارت ليست (PL / FLT)', 'Part-list plates (PL / FLT)')} — <b>${pl.length}</b> ${L('بند', 'lines')}, <b>${fmt(pl.reduce((a, x) => a + nz(x.p.qty), 0))}</b> ${L('قطعة', 'pcs')}</label>
      <div class="field" style="margin-top:8px"><label>${L('ملفات DXF للبلتات (كل ملف = قطعة؛ اسم الملف = المارك)', 'Plate DXF files (one part per file; file name = mark)')}</label><input type="file" id="np-dxf" multiple accept=".dxf"></div>
      <div id="np-dl"></div></div>
    <button class="btn green" id="np-run">▶ ${L('تشغيل السولفر', 'Run the solver')}</button><div id="np-res"></div>`;
  const stb = $('#np-st tbody', el);
  const drawStock = () => { stb.innerHTML = st.stock.map((s, i) => `<tr><td><input data-s="${i}" data-k="t" value="${esc(s.t)}" class="ltr"></td><td><input data-s="${i}" data-k="w" value="${esc(s.w)}" class="ltr"></td><td><input data-s="${i}" data-k="l" value="${esc(s.l)}" class="ltr"></td><td><span class="del-line" data-x="${i}">✕</span></td></tr>`).join('');
    $$('[data-s]', stb).forEach(x => x.oninput = () => { st.stock[Number(x.dataset.s)][x.dataset.k] = x.value.trim(); }); $$('[data-x]', stb).forEach(x => x.onclick = () => { st.stock.splice(Number(x.dataset.x), 1); drawStock(); }); };
  drawStock(); $('#np-sa', el).onclick = () => { st.stock.push({ t: '', w: 1500, l: 6000 }); drawStock(); };
  const drawDxf = () => { $('#np-dl', el).innerHTML = st.dxf.length ? `<table class="grid"><thead><tr><th>${L('الملف / المارك', 'File / mark')}</th><th>${L('المقاس', 'Size')}</th><th>${L('التخانة mm', 'Thk mm')}</th><th>${L('العدد', 'Qty')}</th><th></th></tr></thead><tbody>
      ${st.dxf.map((d, i) => `<tr><td class="ltr">${esc(d.mark)}</td><td class="num">${fmt(d.w)} × ${fmt(d.h)}</td><td><input data-d="${i}" data-k="t" value="${esc(d.t || '')}" style="width:70px" class="ltr"></td><td><input data-d="${i}" data-k="qty" value="${esc(d.qty || 1)}" style="width:70px" class="ltr"></td><td><span class="del-line" data-dx="${i}">✕</span></td></tr>`).join('')}</tbody></table>` : '';
    $$('[data-d]', el).forEach(x => x.oninput = () => { st.dxf[Number(x.dataset.d)][x.dataset.k] = x.value.trim(); }); $$('[data-dx]', el).forEach(x => x.onclick = () => { st.dxf.splice(Number(x.dataset.dx), 1); drawDxf(); }); };
  drawDxf();
  $('#np-dxf', el).onchange = async e => { for (const f of e.target.files) { try { const loops = dxfParse(await f.text()); if (!loops.length) { toast(f.name + ': ' + L('مفيش أشكال', 'no shapes'), true); continue; }
        const sh = shapeFromLoops(loops), mark = f.name.replace(/\.dxf$/i, ''), lp = parts.find(p => p.mark.toLowerCase() === mark.toLowerCase()), d = lp ? plateParse(lp.profile) : null;
        const tm = mark.match(/(?:PL|T)(\d+(?:\.\d+)?)/i);
        st.dxf.push({ mark, ...sh, t: d?.t || (tm ? Number(tm[1]) : ''), qty: lp ? nz(lp.qty) : 1 }); } catch (er) { toast(f.name + ': ' + er.message, true); } }
    st.usePL = false; $('#np-pl', el).checked = false; e.target.value = ''; drawDxf(); };
  $('#np-pl', el).onchange = e => { st.usePL = e.target.checked; };
  $('#np-run', el).onclick = () => {
    st.gap = nz($('#np-g', el).value); st.margin = nz($('#np-m', el).value); st.grade = $('#np-gr', el).value.trim() || 'S275';
    const stock = st.stock.map(s => ({ t: s.t === '' ? null : Number(s.t), w: Number(s.w), l: Number(s.l) })).filter(s => s.w > 0 && s.l > 0).map(s => s.w > s.l ? { ...s, w: s.l, l: s.w } : s);
    if (!stock.length) return toast(L('اكتب مقاسات الستوك', 'Enter the stock sizes'), true);
    const pcs = []; let id = 0;
    const dxfMarks = new Set(st.dxf.map(d => d.mark.toLowerCase()));
    if (st.usePL) pl.forEach(({ p, d }) => { if (dxfMarks.has(p.mark.toLowerCase())) return; for (let k = 0; k < Math.max(1, Math.round(nz(p.qty))); k++) pcs.push({ id: id++, mark: p.mark, t: d.t, w: d.w, h: nz(p.length_mm), area: d.w * nz(p.length_mm), loops: null }); });
    st.dxf.forEach(d => { if (!nz(d.t)) return; for (let k = 0; k < Math.max(1, Math.round(nz(d.qty))); k++) pcs.push({ id: id++, mark: d.mark, t: Number(d.t), w: d.w, h: d.h, area: d.area, loops: d.loops }); });
    if (st.dxf.some(d => !nz(d.t))) toast(L('فيه ملفات DXF من غير تخانة — مش هتدخل النستنج', 'Some DXF files have no thickness — skipped'), true);
    if (!pcs.length) return toast(L('مفيش قطع للنستنج', 'No parts to nest'), true);
    $('#np-res', el).innerHTML = `<div class="muted">${L('جاري الحل…', 'Solving…')}</div>`;
    setTimeout(() => { const res = nestPlates(pcs, stock, st.gap, st.margin, (S._rems || []).filter(r => r.kind === 'plate')); showPlateRes(pno, $('#np-res', el), res, st); }, 30);
  };
}

PAGES.nesting = { t: 'النستنج', ico: '◫', r: () => pageNesting(), g: 'eng' };
