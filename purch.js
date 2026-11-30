/* RAFCO ERP — purchase requests from RAFCO's 5 sheet templates (Fasteners, Steel Plates, Hot Rolled, Consumables, Sheeting),
   Tekla sheeting import, PR → PO with supplier + prices only, PDF / Excel on the RAFCO letterhead, payment terms. */
'use strict';

// ---------------- printing on the RAFCO letterhead ----------------
async function printDoc(inner, name, opt = {}) {
  $('#print-area').innerHTML = `<div class="lh-doc ${opt.cls || ''}">${opt.lh === false ? '' : '<img class="lh-bg" src="lh_bg.png"><img class="lh-head" src="lh_head.jpg"><img class="lh-foot" src="lh_foot.jpg">'}
    <table class="lh-wrap"><thead><tr><td><div class="${opt.lh === false ? '' : 'lh-sp-h'}"></div></td></tr></thead><tbody><tr><td><div class="quote">${inner}</div></td></tr></tbody>
    <tfoot><tr><td><div class="${opt.lh === false ? '' : 'lh-sp-f'}"></div></td></tr></tfoot></table></div>`;
  await Promise.all($$('#print-area img').map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
  document.body.classList.add('printing-quote', 'printing-lh');
  try { const r = await window.desktop.pdf(String(name).replace(/[\\/:*?"<>|]+/g, '_')); if (r) toast(L('تم حفظ PDF', 'PDF saved')); }
  finally { document.body.classList.remove('printing-quote', 'printing-lh'); }
}
async function xlsxDownload(sheets, name) {
  await needXlsx(); const wb = XLSX.utils.book_new();
  for (const [sn, aoa, widths] of sheets) { const ws = XLSX.utils.aoa_to_sheet(aoa); if (widths) ws['!cols'] = widths.map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, sn.slice(0, 31)); }
  XLSX.writeFile(wb, String(name).replace(/[\\/:*?"<>|]+/g, '_'));
}

// ---------------- the 5 categories ----------------
const PRC = {
  fasteners: { ar: 'مسامير وصواميل', en: 'Fasteners', ico: '🔩', tag: 'Fastners' },
  plates: { ar: 'صاج / بلتات', en: 'Steel Plates', ico: '▭', tag: 'Plates' },
  hot_rolled: { ar: 'قطاعات هوت رولد', en: 'Hot Rolled', ico: '⌶', tag: 'Hot Rolled' },
  consumables: { ar: 'مستهلكات', en: 'Consumables', ico: '🧰', tag: 'Consumables' },
  sheeting: { ar: 'شيتنج', en: 'Sheeting', ico: '≋', tag: 'Sheeting' } };
const SHEET_SUB = { metal_deck: ['Metal Deck', 'ميتال ديك'], corrugated: ['Corrugated Sheet', 'كوريجيتد شيت'], sandwich: ['Sandwich Panels', 'ساندويتش بانل'] };
const prCatName = (c, sub) => (c === 'sheeting' && sub ? SHEET_SUB[sub]?.[0] || 'Sheeting' : PRC[c]?.en || c);
const F_CATS = ['Hex Bolt', 'Hex Nut', 'Coupler Nut', 'Flat Washer', 'Threaded Rod', 'Self-Drilling Screw', 'Flat Head Screw', 'Wedge Anchor (Expansion)', 'Miscellaneous'];
const F_GRADES = ['4.8', '8.8', '10.9', 'SS 304', 'SS 316'];
const F_FINISH = ['Electro-Galvanized', 'Hot-Dip Galvanized', 'Black / Plain', 'Stainless 304', 'Stainless 316', 'Zinc Flake', 'Dacromet'];
const PL_TYPES = ['Plate / Sheet', 'Chaquer Plate', 'Coil / Strip'];
const HR_TYPES = ['IPE', 'HEA', 'HEB', 'HEM', 'UC', 'UPN', 'SHS / Box Tube', 'RHS / Rect Tube', 'Angle (L)', 'Pipe / CHS', 'Round Bar / Rod', 'Flat Bar', 'Grating'];
const ST_GRADES = ['S235', 'S275', 'S355', 'S420', 'S460', 'A36', 'G50', 'GI-20', 'GI-40', 'Gi-60', 'GI-90'];
const PR_UNITS = ['PCS', 'KG', 'M', 'M2', 'BOX', 'ROLL', 'SET', 'LTR', 'PKT'];
const isNumS = v => v !== '' && v !== null && v !== undefined && isFinite(Number(v));

// Fasteners sheet formulas (PR!L, PR!M)
function fastDesc(r) {
  const C = r.cat || '', D = r.sub_type || '', E = r.size ?? '', F = r.flen ?? '', G = r.grade ?? '', H = r.finish || '';
  if (!C) return '';
  let s = C + (D ? ' ' + D : '');
  if (E !== '' && E !== 0) s += (C === 'Self-Drilling Screw' || C === 'Miscellaneous') ? ' ' + E : ' M' + (isNumS(E) ? Math.round(Number(E)) : E);
  if (F !== '' && F !== '—' && F !== 0) s += '  ×  ' + F;
  if (G !== '' && G !== 0) { const g = String(G);
    s += '  –  ' + (['Hex Nut', 'Flat Washer', 'Coupler Nut'].includes(C) ? 'Class ' + (isNumS(g) ? Math.trunc(Number(g)) : g)
      : (/^(Class|ASTM|SS|A2|A4)/.test(g) || ['Carbon Steel', '410 SS', '304 SS'].includes(g)) ? g : 'Grade ' + g); }
  if (H) s += '  –  ' + H;
  return s;
}
function fastCode(r) {
  const C = r.cat || ''; if (!C) return '';
  const p = { 'Hex Bolt': 'BOLT', 'Hex Nut': 'NUT', 'Flat Washer': 'WSHR', 'Threaded Rod': 'ROD', 'Self-Drilling Screw': 'SDS', 'Flat Head Screw': 'FHS', 'Wedge Anchor (Expansion)': 'ANCH', 'Coupler Nut': 'CNPL' }[C] || 'FAS';
  const t = v => (v === '' || v === null || v === undefined || v === 0 || v === '0') ? '' : String(v);
  return p + t(r.grade) + t(r.size) + t(r.flen);
}
// fastener weight per piece (kg) — automatic, from the standard proportions (ISO 4014/4032/7089), steel 7.85 g/cm³
function fastWeight(r) {
  const C = r.cat || '', d = parseFloat(String(r.size ?? '').replace(/[^\d.]/g, '')), L = parseFloat(String(r.flen ?? '').replace(/[^\d.]/g, '')) || 0, rho = 7.85e-6;
  if (!C || !(d > 0)) return null;
  const hexA = s => 0.866 * s * s, s = d <= 12 ? 1.6 * d : 1.5 * d, hole = Math.PI / 4 * d * d;
  let v = 0;
  if (C === 'Hex Bolt') v = Math.PI / 4 * d * d * (L || 2 * d) + hexA(s) * 0.65 * d;
  else if (C === 'Hex Nut') v = (hexA(s) - hole) * 0.85 * d;
  else if (C === 'Coupler Nut') v = (hexA(s) - hole) * 3 * d;
  else if (C === 'Flat Washer') { const D = 2 * d + 2, di = d + 1, t = d <= 12 ? 2.5 : d <= 20 ? 3 : 4; v = Math.PI / 4 * (D * D - di * di) * t; }
  else if (C === 'Threaded Rod') v = Math.PI / 4 * d * d * 0.86 * (L || 1000);
  else if (C === 'Wedge Anchor (Expansion)') v = Math.PI / 4 * d * d * (L || 10 * d) + (hexA(s) - hole) * 0.85 * d;
  else if (C === 'Self-Drilling Screw' || C === 'Flat Head Screw') { const dd = d > 10 ? 5.5 : d; v = Math.PI / 4 * dd * dd * (L || (d > 10 ? d : 25)) + Math.PI / 4 * (2 * dd) ** 2 * 0.5 * dd; }
  else return null;
  return Math.round(v * rho * 10000) / 10000;
}
// sheeting: weights per m² and codes
const SH_CORE_KG = { PIR: 42, PUR: 40, Rockwool: 110, EPS: 18 };
function sheetLine(sub, P, l) {
  const len = nz(l.length_mm) / 1000, w = nz(P.width_mm || (sub === 'sandwich' ? 1000 : sub === 'metal_deck' ? 900 : 1000)) / 1000;
  const area = len * w;   // m² per piece (cover width × length)
  let kgm2 = 0;
  if (sub === 'metal_deck') kgm2 = nz(P.thk) * 7.85 * 1.25;
  else if (sub === 'corrugated') kgm2 = nz(P.thk) * 7.85 * 1.15;
  else kgm2 = (nz(P.skin_out) + nz(P.skin_in)) * 7.85 * 1.1 + nz(P.core_mm) / 1000 * (SH_CORE_KG[P.core] || 40);
  const code = sub === 'metal_deck' ? `MD-${P.thk || ''}-${P.width_mm || 900}-${l.length_mm || ''}` : sub === 'corrugated' ? `CS-${P.thk || ''}-${P.width_mm || ''}-${P.ral || ''}-${l.length_mm || ''}`
    : `SP-${P.core || ''}${P.core_mm || ''}-${P.skin_out || ''}/${P.skin_in || ''}-${P.ral || ''}-${l.length_mm || ''}`;
  const descr = sub === 'metal_deck' ? `Metal Deck ${P.profile || ''} t=${P.thk || '?'}mm W=${P.width_mm || 900}mm L=${l.length_mm}mm ${P.coating || ''}`.replace(/\s+/g, ' ')
    : sub === 'corrugated' ? `Corrugated Sheet ${P.profile || ''} t=${P.thk || '?'}mm W=${P.width_mm || ''}mm L=${l.length_mm}mm ${P.coating || ''} ${P.ral ? 'RAL ' + P.ral : ''}`.replace(/\s+/g, ' ')
    : `Sandwich Panel ${P.use || ''} ${P.core_mm || ''}mm ${P.core || ''} skins ${P.skin_out || '?'}/${P.skin_in || '?'}mm ${P.ral ? 'RAL ' + P.ral : ''} W=${P.width_mm || 1000} L=${l.length_mm}mm`.replace(/\s+/g, ' ');
  return { code, descr, unit_wt: Math.round(area * kgm2 * 100) / 100, area };
}

// one PR line → code / description / unit weight (same formulas as the sheets)
function prCalc(cat, l, P = {}, sub) {
  if (cat === 'fasteners') return { code: fastCode(l), descr: fastDesc(l), unit_wt: fastWeight(l) };
  if (cat === 'consumables' || cat === 'spare_parts') return { code: '', descr: [l.item, l.spec].filter(Boolean).join(' — '), unit_wt: null };
  if (cat === 'sheeting') { if (l.acc) return { code: '', descr: l.item || '', unit_wt: null }; return sheetLine(sub, P, l); }
  const it = { type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: l.length };
  return { code: Calc.materialCode(it), descr: Calc.description(it), unit_wt: Calc.unitWeight(it, S.sections || {}) };
}
// the editable columns of each sheet
const PR_COLS = {
  fasteners: [['cat', 'Category', F_CATS], ['sub_type', 'Sub-Type'], ['size', 'Size (Metric)'], ['flen', 'Length'], ['grade', 'Grade / Class', F_GRADES], ['finish', 'Finish / Coating', F_FINISH], ['standard', 'Standard'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty Required']],
  plates: [['type', 'Type', PL_TYPES], ['grade', 'Grade', ST_GRADES], ['thk', 'Thickness (mm)'], ['size', 'Width (m)'], ['length', 'Length (m)'], ['qty', 'Ordered'], ['unit', 'Unit', ['PC', 'PCS', 'KG']]],
  hot_rolled: [['type', 'Type', HR_TYPES], ['grade', 'Grade', ST_GRADES], ['thk', 'Thickness / Dia (mm)'], ['size', 'Size / Width'], ['length', 'Length (m)'], ['qty', 'Ordered'], ['unit', 'Unit', ['PC', 'PCS', 'KG']]],
  consumables: [['item', 'Item'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty Required']],
  sheeting: [['length_mm', 'Length (mm)'], ['qty', 'Qty'], ['note', 'Note']] };
const SH_PROPS = {
  metal_deck: [['profile', L('البروفايل', 'Profile')], ['thk', L('التخانة mm', 'Thickness mm'), ['0.5', '0.6', '0.7', '0.8', '0.9', '1.0', '1.2']], ['width_mm', L('عرض التغطية mm', 'Cover width mm')], ['grade', L('الرتبة', 'Grade'), ['G300', 'G350', 'G550', 'S280GD', 'S350GD']], ['coating', L('الطلاء', 'Coating'), ['Galvanized Z275', 'Galvanized Z180', 'Galvalume AZ150', 'Pre-painted']]],
  corrugated: [['profile', L('البروفايل', 'Profile')], ['thk', L('التخانة mm', 'Thickness mm'), ['0.3', '0.4', '0.5', '0.6', '0.7']], ['width_mm', L('عرض التغطية mm', 'Cover width mm')], ['coating', L('الطلاء', 'Coating'), ['Pre-painted', 'Galvanized', 'Galvalume']], ['ral', L('اللون (RAL)', 'Colour (RAL)'), ['9003', '9002', '9010', '9006', '9007', '7035', '5012']]],
  sandwich: [['use', L('الاستخدام', 'Use'), ['Roof', 'Wall']], ['core_mm', L('سماكة الساندويتش mm', 'Panel thickness mm'), ['50', '75', '100', '120', '150']], ['core', L('العزل', 'Core'), ['PIR', 'PUR', 'Rockwool', 'EPS']],
    ['skin_out', L('الصاج الخارجي mm', 'Outer skin mm'), ['0.3', '0.4', '0.5', '0.6', '0.7']], ['skin_in', L('الصاج الداخلي mm', 'Inner skin mm'), ['0.3', '0.4', '0.5', '0.6']], ['ral', L('اللون (RAL)', 'Colour (RAL)'), ['9003', '9002', '9010', '9006', '9007', '7035']], ['width_mm', L('العرض mm', 'Width mm')]] };

// ---------------- chooser (design / detailing heads, engineers, store…) ----------------
function prChooser(dept, project) {
  const m = modal({ title: L('طلب شراء جديد — اختار النوع', 'New purchase request — choose the type'), body: `<div class="pr-cats">
      ${Object.entries(PRC).map(([k, c]) => `<a data-c="${k}"><span class="i">${c.ico}</span><b>${c.en}</b><span>${c.ar}</span></a>`).join('')}</div>
      <div id="prc-sub" style="display:none"><h3 class="sec">Sheeting</h3><div class="pr-cats">${Object.entries(SHEET_SUB).map(([k, [en, ar]]) => `<a data-s="${k}"><b>${en}</b><span>${ar}</span></a>`).join('')}
        <a data-s="tekla" class="tekla"><span class="i">⬆</span><b>${L('رفع إكسل تكلا', 'Upload Tekla Excel')}</b><span>${L('يقرا الساندويتش والميتال ديك والكوريجيتد أوتوماتيك', 'reads sandwich / metal deck / corrugated automatically')}</span></a></div></div>` });
  $$('[data-c]', m.el).forEach(a => a.onclick = () => { if (a.dataset.c === 'sheeting') { $('#prc-sub', m.el).style.display = ''; return; } m.close(); prForm({ category: a.dataset.c, dept, project_no: project }); });
  $$('[data-s]', m.el).forEach(a => a.onclick = () => { m.close(); a.dataset.s === 'tekla' ? teklaSheetingImport(dept, project) : prForm({ category: 'sheeting', sub: a.dataset.s, dept, project_no: project }); });
}

// ---------------- the PR form (same columns as the Excel sheet) ----------------
function prForm(h, lines) {
  const cat = h.category, sub = h.sub, cols = PR_COLS[cat], P = Object.assign({}, h.props || {});
  if (cat === 'sheeting' && sub === 'sandwich') { P.width_mm = P.width_mm || 1000; P.core = P.core || 'PIR'; }
  if (cat === 'sheeting' && sub === 'metal_deck') P.width_mm = P.width_mm || 900;
  const D = (lines && lines.length ? lines : [{}]).map(l => ({ unit: cat === 'fasteners' || cat === 'consumables' ? 'PCS' : 'PC', ...l }));
  const title = `${L('طلب شراء', 'Purchase request')} — ${prCatName(cat, sub)}`;
  const m = modal({ wide: true, title, body: `<div class="form-grid">
      <div class="field span2"><label>${L('المشروع', 'Project')}</label><select id="pf-p">${projOptions(h.project_no || '', false)}</select></div>
      <div class="field"><label>${L('مطلوب في', 'Required by')}</label><input type="date" id="pf-d" value="${esc(h.required_date || '')}"></div>
      <div class="field"><label>${L('القسم الطالب', 'Requesting department')}</label><select id="pf-dept">${Object.entries(DEPTS).map(([k, v]) => `<option value="${k}" ${k === (h.dept || ME().dept || 'detailing') ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="field span2"><label>${L('ملاحظات', 'Note')}</label><input id="pf-n" value="${esc(h.note || '')}"></div></div>
    ${cat === 'sheeting' ? `<h3 class="sec">${L('المواصفات (بتتكتب يدوي)', 'Specification (entered manually)')}</h3><div class="form-grid">${SH_PROPS[sub].map(([k, lb, opts]) => `<div class="field"><label>${lb}</label>
        <input data-pp="${k}" value="${esc(P[k] ?? '')}" ${opts ? `list="dl-pp-${k}"` : ''}>${opts ? `<datalist id="dl-pp-${k}">${opts.map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}</div>`).join('')}</div>` : ''}
    <div class="tbl-wrap"><table class="lines pr-lines"><thead><tr><th>#</th>${cols.map(c => `<th>${esc(c[1])}</th>`).join('')}${cat === 'consumables' || cols.some(c => c[0] === 'note') ? '' : '<th>Note</th>'}<th>📋 ${L('الوصف (أوتوماتيك)', 'Description (auto)')}</th><th>🔑 ${L('الكود', 'Code')}</th><th>${L('وزن الوحدة kg', 'Unit wt kg')}</th><th>${L('الوزن الكلي kg', 'Total kg')}</th><th>🏬 ${L('ستوك رافكو', 'RAFCO stock')}</th><th></th></tr></thead><tbody></tbody></table></div>
    <button class="btn ghost sm" id="pf-add">+ ${L('سطر', 'Line')}</button> <button class="btn ghost sm" id="pf-dup">⧉ ${L('تكرار آخر سطر', 'Duplicate last line')}</button>
    <div id="pf-tot" class="pr-tot"></div>`,
    foot: `${h.id ? `<button class="btn red" id="pf-x">✖ ${L('إلغاء الطلب', 'Cancel request')}</button>` : ''}<button class="btn ghost" id="pf-dr">💾 ${L('حفظ مسودة', 'Save draft')}</button><button class="btn green" id="pf-ok">📤 ${h.id ? 'Release — ' : ''}${L('إرسال للمشتريات', 'Send to procurement')}</button>` });
  prStockLoad().then(() => refresh());
  const tb = $('tbody', m.el);
  const dl = (k, opts) => opts ? `list="dl-pr-${cat}-${k}"` : '';
  $('.pr-lines', m.el).insertAdjacentHTML('afterend', cols.filter(c => c[2]).map(([k, , o]) => `<datalist id="dl-pr-${cat}-${k}">${o.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`).join(''));
  const SHP = cat === 'sheeting' ? (SH_PROPS[sub] || []) : [];   // round 10: header specs = defaults per line, editable per line
  const calc = l => prCalc(cat, l, SHP.length ? { ...P, ...(l.ov || {}) } : P, sub);
  const autos = (tr, l) => { const c = calc(l), tw = nz(c.unit_wt) * nz(l.qty); const td = $$('td.auto, td.num', tr);
    tr.querySelector('[data-a="d"]').textContent = l.acc ? (l.item || '') : c.descr; tr.querySelector('[data-a="c"]').textContent = c.code || '';
    tr.querySelector('[data-a="u"]').textContent = c.unit_wt == null ? '—' : fmt(c.unit_wt, 2); tr.querySelector('[data-a="t"]').textContent = tw ? fmt(tw, 1) : '';
    const sh = tr.querySelector('[data-a="s"]'); if (sh) { sh.innerHTML = prStockHint(cat, l, c, sub); const b = sh.querySelector('[data-take]'); if (b) b.onclick = () => { l.store_qty = b.dataset.take === '0' ? 0 : Math.min(nz(l.qty), Number(b.dataset.take)); autos(tr, l); totals(); }; } };
  const totals = () => { const n = D.filter(l => nz(l.qty)).length, w = D.reduce((a, l) => a + nz(calc(l).unit_wt) * nz(l.qty), 0), ar = cat === 'sheeting' ? D.reduce((a, l) => a + (l.acc ? 0 : nz(calc(l).area) * nz(l.qty)), 0) : 0;
    $('#pf-tot', m.el).innerHTML = `${L('عدد البنود', 'Total items')}: <b>${n}</b> — ${L('الوزن الكلي', 'Total weight')}: <b class="num">${fmt(w, 1)} kg</b>${ar ? ` — ${L('المساحة', 'Area')}: <b class="num">${fmt(ar, 2)} m²</b>` : ''}`; };
  const refresh = () => { $$('tr', tb).forEach((tr, i) => autos(tr, D[i])); totals(); };
  const draw = () => {
    if (SHP.length) { const hr = $('.pr-lines thead tr', m.el); if (hr && !hr.dataset.shp) { hr.dataset.shp = 1; hr.insertAdjacentHTML('afterbegin', `<th><input type="checkbox" id="pf-sall"></th>`); $('th:nth-child(2)', hr).insertAdjacentHTML('afterend', SHP.map(([, lb]) => `<th class="shp">${esc(lb)}</th>`).join('')); } }
    tb.innerHTML = D.map((l, i) => `<tr>${SHP.length ? `<td><input type="checkbox" data-sel="${i}" ${l._sel ? 'checked' : ''}></td>` : ''}<td class="num">${i + 1}</td>${SHP.map(([k]) => `<td><input data-ov="${k}" data-i="${i}" class="ltr ${l.ov && l.ov[k] != null ? 'ov' : ''}" style="width:70px" value="${esc(l.ov && l.ov[k] != null ? l.ov[k] : (P[k] ?? ''))}"></td>`).join('')}${cols.map(([k, , o]) => `<td><input data-i="${i}" data-k="${k}" value="${esc(l[k] ?? '')}" ${prListAttr(cat, k, l) || dl(k, o)} class="${['item', 'sub_type', 'note', 'standard'].includes(k) ? '' : 'ltr'}" ${l.acc && k === 'length_mm' ? 'disabled' : ''}></td>`).join('')}
        ${cat === 'consumables' || cols.some(c => c[0] === 'note') ? '' : `<td><input data-i="${i}" data-k="note" value="${esc(l.note || '')}"></td>`}
        <td class="auto ltr" data-a="d"></td><td class="auto ltr" data-a="c"></td><td class="num" data-a="u"></td><td class="num" data-a="t"></td><td class="stk" data-a="s"></td><td><span class="del-line" data-x="${i}">✕</span></td></tr>`).join('');
    $$('[data-k]', tb).forEach(x => x.oninput = () => { const i = Number(x.dataset.i); D[i][x.dataset.k] = x.value.trim(); if (x.dataset.k === 'qty' && nz(D[i].store_qty) > nz(D[i].qty)) D[i].store_qty = nz(D[i].qty);
      if (x.dataset.k === 'type') { const sz = x.closest('tr').querySelector('[data-k="size"]'); if (sz) { const a = prListAttr(cat, 'size', D[i]); if (a) sz.setAttribute('list', a.match(/list="([^"]+)"/)[1]); } }
      autos(x.closest('tr'), D[i]); totals(); });
    $$('[data-x]', tb).forEach(x => x.onclick = () => { D.splice(Number(x.dataset.x), 1); if (!D.length) D.push({ unit: 'PCS' }); draw(); });
    $$('[data-ov]', tb).forEach(x => x.oninput = () => { const l = D[Number(x.dataset.i)]; l.ov = l.ov || {}; l.ov[x.dataset.ov] = x.value.trim(); x.classList.add('ov'); autos(x.closest('tr'), l); totals(); });
    $$('[data-sel]', tb).forEach(x => x.onchange = () => { D[Number(x.dataset.sel)]._sel = x.checked; });
    if ($('#pf-sall', m.el)) $('#pf-sall', m.el).onchange = e => { D.forEach(l => { l._sel = e.target.checked; }); $$('[data-sel]', tb).forEach(x => { x.checked = e.target.checked; }); };
    refresh();
  };
  $$('[data-pp]', m.el).forEach(x => x.oninput = () => { P[x.dataset.pp] = x.value.trim(); if (SHP.length) draw(); else refresh(); });
  if (SHP.length) { $('.pr-lines', m.el).closest('.tbl-wrap').insertAdjacentHTML('beforebegin', `<div class="sh-bulk" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:6px 0">
      <span class="muted">${L('المواصفات فوق = ديفولت لكل السطور. غيّر لسطور محددة:', 'Specs above = default for every line. Change for selected lines:')}</span><select id="pf-bk">${SHP.map(([k, lb]) => `<option value="${k}">${esc(lb)}</option>`).join('')}</select>
      <input id="pf-bv" class="ltr" style="width:110px"><button class="btn ghost sm" type="button" id="pf-ba">${L('طبّق على المحدد', 'Apply to selected')}</button><button class="btn ghost sm" type="button" id="pf-br">↺ ${L('رجّع المحدد للديفولت', 'Reset selected to default')}</button></div>`);
    $('#pf-ba', m.el).onclick = () => { const k = $('#pf-bk', m.el).value, v = $('#pf-bv', m.el).value.trim(), sel = D.filter(l => l._sel); if (!sel.length) return toast(L('حدد سطور الأول', 'Select lines first'), true); sel.forEach(l => { l.ov = l.ov || {}; l.ov[k] = v; }); draw(); };
    $('#pf-br', m.el).onclick = () => { D.filter(l => l._sel).forEach(l => { delete l.ov; }); draw(); };
    $('.form-grid', m.el).insertAdjacentHTML('beforeend', `<div class="field"><label>${L('مكان التوريد', 'Deliver to')}</label><select id="pf-to"><option value="site" ${h.deliver_to !== 'factory' ? 'selected' : ''}>${L('الموقع', 'Site')}</option><option value="factory" ${h.deliver_to === 'factory' ? 'selected' : ''}>${L('المصنع', 'Factory')}</option></select></div>`); }
  draw();
  $('#pf-add', m.el).onclick = () => { D.push({ unit: D[D.length - 1]?.unit || 'PCS' }); draw(); };
  $('#pf-dup', m.el).onclick = () => { D.push({ ...D[D.length - 1] }); draw(); };
  const doSave = async status => {
    const pno = $('#pf-p', m.el).value; if (!pno) return toast(L('اختار المشروع', 'Choose the project'), true);
    const rows = D.filter(l => nz(l.qty) > 0); if (!rows.length) return toast(L('اكتب الكميات المطلوبة', 'Enter the quantities'), true);
    if (cat !== 'consumables' && !['equipment', 'tools', 'material', 'paint', 'apartment', 'vehicle_rent', 'spare_parts'].includes(cat) && rows.some(l => !l.acc && !calc(l).descr)) return toast(L('كمّل بيانات كل سطر', 'Complete every line'), true);
    $$('.modal-f .btn', m.el).forEach(b => b.disabled = true);
    try {
      const pr = await savePR({ id: h.id || null, project_no: pno, category: cat, sub: sub || null, dept: $('#pf-dept', m.el).value, required_date: $('#pf-d', m.el).value || null, note: $('#pf-n', m.el).value.trim() || null,
        props: cat === 'sheeting' || h.props ? P : null, source_file: h.source_file || null, nest_id: h.nest_id || null, deliver_to: $('#pf-to', m.el)?.value || h.deliver_to || (cat === 'sheeting' ? 'site' : 'factory'), rent: !!h.rent, rent_days: h.rent_days || null, spec: h.spec || null, status }, rows.map(l => ({ l, c: calc(l) })));
      m.close(); toast(status === 'draft' ? `${pr.pr_no} 💾 ${L('اتحفظ مسودة', 'saved as draft')}` : `${pr.pr_no} ✔ ${L('اتبعت للمشتريات', 'sent to procurement')}`); h.after && h.after(pr); refreshInbox();
    } catch (e) { fail(e); $$('.modal-f .btn', m.el).forEach(b => b.disabled = false); }
  };
  $('#pf-ok', m.el).onclick = () => doSave('submitted');
  $('#pf-dr', m.el).onclick = () => doSave('draft');
  if ($('#pf-x', m.el)) $('#pf-x', m.el).onclick = async () => { if (!(await confirmBox(L('إلغاء طلب الشراء ده؟ (تقدر تعمل واحد يدوي بعدها)', 'Cancel this purchase request? (you can raise a manual one after)')))) return;
    await S.sb.from('purchase_requests').update({ status: 'cancelled' }).eq('id', h.id); await S.sb.from('stock_reservations').update({ status: 'cancelled' }).eq('pr_id', h.id).eq('status', 'pending');
    m.close(); toast(L('اتلغى', 'Cancelled')); h.after && h.after(null); };
  return m;
}
async function savePR(hd, rows) {
  const { data: no } = await S.sb.rpc('next_pr_no', { p_project: hd.project_no });
  const { data: pr, error } = await S.sb.from('purchase_requests').insert({ ...hd, pr_no: no, status: 'submitted', requested_by_name: ME().full_name || ME().email }).select().single(); if (error) throw error;
  const recs = rows.map(({ l, c }, i) => ({ pr_id: pr.id, project_no: hd.project_no, pr_no: no, pr_date: today(), category: hd.category, sort: i,
    type: hd.category === 'plates' || hd.category === 'hot_rolled' ? l.type : prCatName(hd.category, hd.sub), grade: l.grade || null,
    thk: isNumS(l.thk) ? Number(l.thk) : null, size: l.size != null && l.size !== '' ? String(l.size) : (l.length_mm ? null : null), length: isNumS(l.length) ? Number(l.length) : (isNumS(l.length_mm) ? Number(l.length_mm) / 1000 : null),
    ordered: nz(l.qty), unit: l.unit || (hd.category === 'sheeting' ? 'PCS' : null), unit_wt: c.unit_wt ?? null, code: c.code || null, descr: c.descr || l.item || null, note: l.note || null,
    attrs: l, requested_by: ME().full_name || ME().email, source: hd.dept }));
  for (let i = 0; i < recs.length; i += 300) { const { error: e2 } = await S.sb.from('pr_lines').insert(recs.slice(i, i + 300)); if (e2) { await S.sb.from('purchase_requests').delete().eq('id', pr.id); throw e2; } }
  await logEvent({ pcode: hd.project_no }, 'note', `${no} — ${prCatName(hd.category, hd.sub)} → ${L('المشتريات', 'procurement')}`);
  return pr;
}

// ---------------- Tekla "Assembly List" → sheeting PRs (sandwich roof / wall, metal deck, corrugated) + fasteners ----------------
function parseTeklaExtras(raw) {
  const clean = v => v === null || v === undefined ? '' : String(v).replace(/ /g, ' ').trim();
  const num = v => { const n = Number(clean(v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  const out = { sections: [], bolts: [] }; let cur = null, phase = 'pre';
  for (const r of raw) {
    const cells = r.map(clean), txt = cells.filter(Boolean); if (!txt.length) continue;
    const line = txt.join(' ');
    if (phase === 'pre') { if (/^total/i.test(txt[0]) && /assembl/i.test(line)) phase = 'bolts'; continue; }
    const hdr = line.match(/(SANDWICH\s*PAN+E?L|METAL\s*DECK|CORRUGATED|CORRUGETED)/i);
    if (hdr && !/^PL/i.test(txt[0])) {
      const sub = /SANDWICH/i.test(hdr[1]) ? 'sandwich' : /DECK/i.test(hdr[1]) ? 'metal_deck' : 'corrugated';
      const mm = line.match(/(\d+(?:\.\d+)?)\s*MM/i), wd = line.match(/WIDTH\s*(\d+)/i);
      cur = { sub, title: line, use: /WALL/i.test(line) ? 'Wall' : /ROOF/i.test(line) ? 'Roof' : '', core_mm: sub === 'sandwich' && mm ? mm[1] : '', width_mm: wd ? wd[1] : '', lines: [], acc: [] };
      out.sections.push(cur); phase = 'sheet'; continue;
    }
    if (phase === 'bolts') {
      const q = cells.map(num).find(n => n > 0); if (q) out.bolts.push({ text: txt.filter(t => isNaN(Number(t))).join(' '), qty: q }); continue; }
    if (!cur) continue;
    if (/^profile/i.test(txt[0])) continue;
    if (/^total/i.test(txt[0])) continue;
    const pm = txt[0].match(/^PL\s*([\d.]+)\s*[*xX×]\s*([\d.]+)/i);
    if (pm) { const a = Number(pm[1]), b = Number(pm[2]); const q = num(cells[cells.indexOf(txt[1])]) || num(txt[1]), len = num(txt[2]);
      const extra = txt.slice(3).filter(t => isNaN(Number(t))).join(' ');
      if (cur.sub === 'metal_deck' || cur.sub === 'corrugated') { cur.thk = cur.thk || String(Math.min(a, b)); cur.width_mm = cur.width_mm || String(Math.max(a, b)); }
      else { cur.core_mm = cur.core_mm || String(a); cur.width_mm = cur.width_mm || String(b); }
      if (q && len) cur.lines.push({ length_mm: len, qty: q, note: extra || '' }); continue; }
    if (txt.length === 1 && cells.filter(Boolean).length === 1 && !/\d/.test(txt[0])) continue;
    if (txt.length >= 2 && !/^[\d.]+$/.test(txt[0])) { const qv = txt[1], qn = parseFloat(qv); if (qn > 0) cur.acc.push({ acc: true, item: txt[0], qty: qn, unit: (qv.match(/[A-Za-z]+/) || ['PCS'])[0].toUpperCase(), note: txt.slice(2).join(' ') }); }
  }
  return out;
}
// "BOLT M20X60" → fasteners line
function boltToFast(t, q) {
  const s = t.toUpperCase(), m = s.match(/M\s*(\d+)\s*[X*×]\s*(\d+)/), d = s.match(/M\s*(\d+)/);
  const base = { qty: q, unit: 'PCS', finish: 'Electro-Galvanized', note: t };
  if (/EXPANSION|ANCHOR/.test(s)) return { ...base, cat: 'Wedge Anchor (Expansion)', size: m ? m[1] : d?.[1] || '', flen: m ? m[2] : '' };
  if (/SELF\s*DRIL.*FLAT|FLAT\s*HEAD/.test(s)) return { ...base, cat: 'Flat Head Screw', size: (s.match(/(\d+(?:\.\d+)?)\s*CM/) || [])[1] ? Number(s.match(/(\d+(?:\.\d+)?)\s*CM/)[1]) * 10 + 'mm' : '' };
  if (/SELF\s*DRIL/.test(s)) return { ...base, cat: 'Self-Drilling Screw', size: (s.match(/(\d+(?:\.\d+)?)\s*CM/) || [])[1] ? Number(s.match(/(\d+(?:\.\d+)?)\s*CM/)[1]) * 10 + 'mm' : '' };
  if (/WASHER/.test(s)) return { ...base, cat: 'Flat Washer', size: d?.[1] || '', sub_type: /HELI|HELSIDE|SPRING/.test(s) ? 'Spring' : '' };
  if (/NUT/.test(s)) return { ...base, cat: 'Hex Nut', size: d?.[1] || '', grade: '8.8' };
  if (/ROD/.test(s)) return { ...base, cat: 'Threaded Rod', size: d?.[1] || '', grade: '8.8' };
  if (/BOLT/.test(s)) return { ...base, cat: 'Hex Bolt', size: m ? m[1] : d?.[1] || '', flen: m ? m[2] : '', grade: '8.8' };
  return { ...base, cat: 'Miscellaneous', sub_type: t };
}
async function teklaSheetingImport(dept, project, file0) {
  const m = modal({ title: L('رفع إكسل تكلا (Assembly List)', 'Upload the Tekla Excel (Assembly List)'), body: `<p class="muted">${L('البرنامج بيقرا أقسام الساندويتش بانل (سقف / حوائط) والميتال ديك والكوريجيتد شيت والإكسسوارات، وبعدها بتكمّل المواصفات يدوي لكل قسم.', 'Reads the sandwich (roof / wall), metal deck and corrugated sections plus accessories; then you add the specification of each section.')}</p>
      <div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')}</label><select id="tk-p">${projOptions(project || '', false)}</select></div><div class="field span2"><input type="file" id="tk-f" accept=".xlsx,.xls,.csv"></div></div><div id="tk-out"></div>` });
  const run = async f => {
    if (!f) return;
    try { await needXlsx(); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }); const x = parseTeklaExtras(raw);
      if (!x.sections.length && !x.bolts.length) return $('#tk-out', m.el).innerHTML = `<div class="msg err">${L('مش لاقي أقسام شيتنج أو مسامير في الملف', 'No sheeting sections or bolts found in the file')}</div>`;
      $('#tk-out', m.el).innerHTML = `<table class="grid"><thead><tr><th>${L('القسم', 'Section')}</th><th>${L('البنود', 'Lines')}</th><th>${L('العدد', 'Pieces')}</th><th></th></tr></thead><tbody>
        ${x.sections.map((s, i) => `<tr><td><b>${esc(SHEET_SUB[s.sub][0])}</b> <span class="muted">${esc(s.title)}</span></td><td class="num">${s.lines.length}${s.acc.length ? ' + ' + s.acc.length + ' ' + L('إكسسوار', 'acc.') : ''}</td><td class="num">${fmt(s.lines.reduce((a, l) => a + nz(l.qty), 0))}</td>
          <td><button class="btn green sm" data-tk="${i}">${L('كمّل المواصفات واعمل الطلب ›', 'Specify & raise PR ›')}</button></td></tr>`).join('')}
        ${x.bolts.length ? `<tr><td><b>Fasteners</b> <span class="muted">${L('المسامير والصواميل والوردات', 'bolts, nuts, washers')}</span></td><td class="num">${x.bolts.length}</td><td class="num">${fmt(x.bolts.reduce((a, b) => a + b.qty, 0))}</td><td><button class="btn green sm" data-tkb="1">${L('طلب مسامير ›', 'Fasteners PR ›')}</button></td></tr>` : ''}</tbody></table>`;
      $$('[data-tk]', m.el).forEach(b => b.onclick = () => { const s = x.sections[Number(b.dataset.tk)];
        const props = { use: s.use, core_mm: s.core_mm, width_mm: s.width_mm, thk: s.thk || '' };
        prForm({ category: 'sheeting', sub: s.sub, dept, project_no: $('#tk-p', m.el).value, props, source_file: f.name, note: s.title, after: () => { b.disabled = true; b.textContent = '✔'; } }, [...s.lines, ...s.acc]); });
      const bb = $('[data-tkb]', m.el); if (bb) bb.onclick = () => prForm({ category: 'fasteners', dept, project_no: $('#tk-p', m.el).value, source_file: f.name, after: () => { bb.disabled = true; bb.textContent = '✔'; } }, x.bolts.map(b => boltToFast(b.text, b.qty)));
    } catch (e) { fail(e); }
  };
  $('#tk-f', m.el).onchange = () => run($('#tk-f', m.el).files[0]);
  if (file0) run(file0);
}

// ---------------- PR documents: PDF on the letterhead + Excel (sheet layout + Odoo upload) ----------------
async function prLoad(id) {
  const [{ data: pr }, lines] = await Promise.all([S.sb.from('purchase_requests').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('pr_lines').select('*').eq('pr_id', id).order('sort').order('id'))]);
  return { pr, lines };
}
const PR_ST = { draft: L('مسودة', 'Draft'), submitted: L('عند المشتريات', 'At procurement'), po: L('اتعمل أمر شراء', 'PO issued'), partial: L('أمر شراء جزئي', 'Partly ordered'), cancelled: L('ملغي', 'Cancelled') };
const PR_CLS = { draft: 'gray', submitted: 'ret', po: 'in', partial: 'ret', cancelled: 'out' };
async function prPdf(pr, lines) {
  const e = v => esc(v ?? ''), P = pr.props || {}, w = lines.reduce((a, l) => a + nz(l.unit_wt) * nz(l.ordered), 0);
  await printDoc(`<h2 class="doc-t">PURCHASE REQUEST — طلب شراء</h2>
    <table class="qt terms"><tbody><tr><td class="lbl">Order No.</td><td><b>${e(pr.pr_no)}</b></td><td class="lbl">Date</td><td>${e(String(pr.created_at).slice(0, 10))}</td></tr>
      <tr><td class="lbl">Ordered By</td><td>${e(pr.requested_by_name)}</td><td class="lbl">Requesting Department</td><td>${e(DEPTS[pr.dept] || pr.dept || '')}</td></tr>
      <tr><td class="lbl">Project</td><td>${e(pr.project_no)} — ${e(pname(pr.project_no))}</td><td class="lbl">Item</td><td>${e(prCatName(pr.category, pr.sub))}</td></tr>
      <tr><td class="lbl">Total Items</td><td>${lines.length}</td><td class="lbl">Total Weight (KG)</td><td>${fmt(w, 1)}</td></tr>
      ${pr.required_date ? `<tr><td class="lbl">Required by</td><td colspan="3">${e(pr.required_date)}</td></tr>` : ''}
      ${pr.category === 'sheeting' ? `<tr><td class="lbl">Specification</td><td colspan="3">${SH_PROPS[pr.sub].map(([k, lb]) => P[k] ? `${e(String(lb).replace(/<[^>]+>/g, ''))}: <b>${e(P[k])}</b>` : '').filter(Boolean).join(' — ')}</td></tr>` : ''}
      ${pr.note ? `<tr><td class="lbl">Note</td><td colspan="3">${e(pr.note)}</td></tr>` : ''}</tbody></table>
    <table class="qt"><thead><tr><th>#</th><th>Name</th><th>Code</th><th>Ordered</th><th>Store</th><th>To Order</th><th>Unit</th><th>Unit Weight (kg)</th><th>Total Weight KG</th><th>Note</th></tr></thead><tbody>
      ${lines.map((l, i) => `<tr><td>${i + 1}</td><td>${e(l.descr)}</td><td>${e(l.code)}</td><td class="r">${fmt(l.ordered)}</td><td class="r">${fmt(l.store_qty || 0)}</td><td class="r">${fmt(nz(l.ordered) - nz(l.store_qty))}</td><td>${e(l.unit || 'PCS')}</td>
        <td class="r">${l.unit_wt == null ? '' : fmt(l.unit_wt, 2)}</td><td class="r">${l.unit_wt == null ? '' : fmt(nz(l.unit_wt) * nz(l.ordered), 1)}</td><td>${e(l.note)}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="8" class="r">TOTAL</td><td class="r">${fmt(w, 1)}</td><td></td></tr></tfoot></table>
    <div class="sign3"><div>Requested by<br><b>${e(pr.requested_by_name)}</b></div><div>Department Head</div><div>Procurement</div></div>`, `${pr.pr_no} ${prCatName(pr.category, pr.sub)}.pdf`);
}
async function prXlsx(pr, lines) {
  const w = lines.reduce((a, l) => a + nz(l.unit_wt) * nz(l.ordered), 0);
  const head = [['Order No.', pr.pr_no, '', 'Date', String(pr.created_at).slice(0, 10)], ['Orderd By', pr.requested_by_name, '', 'Requesting Department', DEPTS[pr.dept] || pr.dept || ''],
    ['Project code', `${pr.project_no} - ${pname(pr.project_no)}`, '', 'Item', prCatName(pr.category, pr.sub)], ['Total Item', lines.length, '', 'Total Weight (KG)', Math.round(w * 10) / 10], []];
  const pdf = [...head, ['#', 'Name', 'Code', 'Orderd', 'Store', 'To Order', 'Unit', 'Unit Weight (kg/piece)', 'Total Weight KG', 'Note'],
    ...lines.map((l, i) => [i + 1, l.descr, l.code, nz(l.ordered), nz(l.store_qty), nz(l.ordered) - nz(l.store_qty), l.unit || 'PCS', l.unit_wt, l.unit_wt == null ? '' : nz(l.unit_wt) * nz(l.ordered), l.note || ''])];
  const odoo = [['Budget Approval', 'Vendor', 'Vendor Reference', 'PO // Supplier', 'Purchase Request', 'Tonnage', 'Tags', 'Currency', 'Project', 'Requesting Department', 'Order Lines/Product', 'Order Lines/Description', 'Order Lines/Quantity', 'Order Lines/Unit Weight in KG', 'Order Lines/Unit'],
    ...lines.map((l, i) => i === 0 ? [false, 'dummy vendor', '', false, pr.pr_no, 0, PRC[pr.category]?.tag || '', 'SAR', `${pr.project_no} - ${pname(pr.project_no)}`, DEPTS[pr.dept] || '', 'dummy product', `[${l.code || ''}] ${l.descr || ''}`, nz(l.ordered) - nz(l.store_qty), l.unit_wt ?? '', 'Units']
      : ['', '', '', '', '', '', '', '', '', '', 'dummy product', `[${l.code || ''}] ${l.descr || ''}`, nz(l.ordered) - nz(l.store_qty), l.unit_wt ?? '', 'Units'])];
  const raw = [Object.keys(PR_COLS[pr.category]).length ? ['#', ...PR_COLS[pr.category].map(c => c[1]), 'Note', 'Item Description (Auto)', 'Material Code (Auto)'] : [],
    ...lines.map((l, i) => [i + 1, ...PR_COLS[pr.category].map(([k]) => (l.attrs || {})[k] ?? ''), l.note || '', l.descr, l.code])];
  await xlsxDownload([['PR', raw, [4, 22, 14, 12, 12, 14, 16, 12, 10, 10, 30, 50, 24]], ['PDF', pdf, [6, 50, 26, 10, 8, 10, 8, 12, 12, 20]], ['Odoo Upload', odoo]], `${pr.pr_no} ${prCatName(pr.category, pr.sub)}.xlsx`);
}

// ---------------- procurement: list of PRs → convert to PO ----------------
async function pagePRs2() {
  const [prs, lines] = await Promise.all([fetchAll(() => S.sb.from('purchase_requests').select('*').order('id', { ascending: false })),
    fetchAll(() => S.sb.from('pr_lines').select('pr_id,ordered,unit_wt').not('pr_id', 'is', null))]);
  const agg = {}; lines.forEach(l => { const a = agg[l.pr_id] = agg[l.pr_id] || { n: 0, w: 0 }; a.n++; a.w += nz(l.ordered) * nz(l.unit_wt); });
  const proc = can.proc ? can.proc() : ['procurement', 'admin'].includes(ME().role);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('طلبات الشراء من الأقسام', 'Purchase requests from departments')}</h1><div class="grow"></div><button class="btn ghost" id="pq-new">+ ${L('طلب شراء', 'Purchase request')}</button></div>
    <div class="filters"><div><label>${L('الحالة', 'Status')}</label><select id="pq-st"><option value="submitted">${PR_ST.submitted}</option><option value="po">${PR_ST.po}</option><option value="">${L('الكل', 'All')}</option></select></div>
      <div><label>${L('النوع', 'Type')}</label><select id="pq-c"><option value="">${L('الكل', 'All')}</option>${Object.entries(PRC).map(([k, c]) => `<option value="${k}">${c.en}</option>`).join('')}</select></div>
      <div><label>${L('المشروع', 'Project')}</label><select id="pq-p">${projOptions('')}</select></div></div><div id="pq-g"></div>`;
  const g = grid($('#pq-g'), { rows: [], footer: true, onRow: r => openPR(r.id), cols: [{ key: 'pr_no', label: 'PR', f: r => `<b class="ltr">${esc(r.pr_no)}</b>` }, { key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 10))}</span>` },
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no || '')}</span> ${esc(pname(r.project_no))}` }, { key: 'category', label: L('النوع', 'Type'), f: r => esc(prCatName(r.category, r.sub)) },
    { key: 'requested_by_name', label: L('طلبه', 'Requested by') }, { key: 'dept', label: L('القسم', 'Dept'), f: r => esc(DEPTS[r.dept] || r.dept || '') },
    { key: 'n', label: L('البنود', 'Lines'), num: true, v: r => agg[r.id]?.n || 0 }, { key: 'w', label: L('الوزن kg', 'Weight kg'), num: true, sum: true, v: r => Math.round(agg[r.id]?.w || 0) },
    { key: 'required_date', label: L('مطلوب في', 'Required'), f: r => `<span class="num">${esc(r.required_date || '')}</span>` }, { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${PR_CLS[r.status]}">${esc(PR_ST[r.status])}</span>` }] });
  const filter = () => { const st = $('#pq-st').value, c = $('#pq-c').value, p = $('#pq-p').value; g.set(prs.filter(r => (!st || r.status === st || (st === 'submitted' && r.status === 'partial')) && (!c || r.category === c) && (!p || r.project_no === p))); };
  ['pq-st', 'pq-c', 'pq-p'].forEach(id => $('#' + id).onchange = filter); filter();
  $('#pq-new').onclick = () => prChooser(ME().dept || 'store');
}
async function openPR(id) {
  const { pr, lines } = await prLoad(id);
  const proc = ['procurement', 'admin'].includes(ME().role);
  let stock = {}; try { stock = Object.fromEntries((await fetchAll(() => S.sb.from('v_stock').select('code,balance'))).map(r => [r.code, nz(r.balance)])); } catch (e) {}
  const pos = await fetchAll(() => S.sb.from('purchase_orders').select('id,po_no,status').eq('pr_id', id)).catch(() => []);
  const m = modal({ wide: true, title: `${pr.pr_no} — ${prCatName(pr.category, pr.sub)} — ${pr.project_no || ''} ${pname(pr.project_no)}`, body: `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><span class="pill ${PR_CLS[pr.status]}">${esc(PR_ST[pr.status])}</span><span>${L('طلبه', 'Requested by')}: <b>${esc(pr.requested_by_name || '')}</b> — ${esc(DEPTS[pr.dept] || '')}</span>
      <span class="num">${esc(String(pr.created_at).slice(0, 16).replace('T', ' '))}</span>${pr.required_date ? `<span>${L('مطلوب في', 'Required by')} <b class="num">${esc(pr.required_date)}</b></span>` : ''}
      ${pos.map(p => `<span class="link ltr" data-po="${p.id}">${esc(p.po_no)}</span>`).join(' ')}</div>
    ${pr.note ? `<p class="muted">${esc(pr.note)}</p>` : ''}${pr.category === 'sheeting' && pr.props ? `<p>${SH_PROPS[pr.sub].map(([k, lb]) => pr.props[k] ? `${lb}: <b>${esc(pr.props[k])}</b>` : '').filter(Boolean).join(' — ')}</p>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>#</th><th>${L('الوصف', 'Name')}</th><th>${L('الكود', 'Code')}</th><th>${L('المطلوب', 'Ordered')}</th><th>${L('في المخزن', 'In store')}</th><th>${L('الوحدة', 'Unit')}</th><th>${L('وزن الوحدة', 'Unit wt')}</th><th>${L('الوزن الكلي', 'Total kg')}</th><th>${L('ملاحظة', 'Note')}</th></tr></thead><tbody>
    ${lines.map((l, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(l.descr || '')}</td><td class="ltr">${esc(l.code || '')}</td><td class="num">${fmt(l.ordered)}</td><td class="num">${stock[l.code] ? fmt(stock[l.code]) : ''}</td><td>${esc(l.unit || '')}</td><td class="num">${l.unit_wt == null ? '' : fmt(l.unit_wt, 2)}</td><td class="num">${l.unit_wt == null ? '' : fmt(nz(l.unit_wt) * nz(l.ordered), 1)}</td><td>${esc(l.note || '')}</td></tr>`).join('')}</tbody></table></div>`,
    foot: `<button class="btn ghost" id="pr-pdf">🖨 PDF</button><button class="btn ghost" id="pr-xl">⬇ Excel</button>
      ${proc && ['submitted', 'partial'].includes(pr.status) ? `<button class="btn green" id="pr-po">➜ ${L('تحويل لأمر شراء', 'Convert to purchase order')}</button><button class="btn red" id="pr-x">${L('إلغاء الطلب', 'Cancel PR')}</button>` : ''}` });
  $$('[data-po]', m.el).forEach(a => a.onclick = () => { m.close(); openPo(Number(a.dataset.po)); });
  $('#pr-pdf', m.el).onclick = () => prPdf(pr, lines.map(l => ({ ...l, store_qty: l.store_qty || 0 })));
  $('#pr-xl', m.el).onclick = () => prXlsx(pr, lines);
  if ($('#pr-po', m.el)) $('#pr-po', m.el).onclick = () => { m.close(); prToPo(pr, lines, stock); };
  if ($('#pr-x', m.el)) $('#pr-x', m.el).onclick = async () => { if (!(await confirmBox(L('إلغاء طلب الشراء؟', 'Cancel the purchase request?')))) return; await S.sb.from('purchase_requests').update({ status: 'cancelled' }).eq('id', pr.id); m.close(); go(S.page); };
}
const PAY_TERMS = { cash: [L('كاش', 'Cash'), 0], advance: [L('دفعة مقدمة 100%', '100% advance'), 0], net15: [L('آجل 15 يوم', 'Net 15 days'), 15], net30: [L('آجل 30 يوم', 'Net 30 days'), 30], net45: [L('آجل 45 يوم', 'Net 45 days'), 45], net60: [L('آجل 60 يوم', 'Net 60 days'), 60], net90: [L('آجل 90 يوم', 'Net 90 days'), 90] };
async function prToPo(pr, lines, stock = {}) {
  await reloadSuppliers();
  const D = lines.map(l => ({ l, qty: Math.max(0, nz(l.ordered) - nz(l.store_qty)), price: '' }));
  const priceBasis = pr.category === 'plates' || pr.category === 'hot_rolled';
  const m = modal({ wide: true, title: `${L('أمر شراء من', 'Purchase order from')} ${pr.pr_no}`, body: `<p class="muted">${L('البنود والكميات جاية من طلب الشراء زي ما هي — بتضيف المورد والأسعار وشروط الدفع بس.', 'Lines and quantities come from the PR as they are — you only add the supplier, prices and payment terms.')}</p>
    ${pr.deliver_to === 'site' ? `<div class="msg wait">🏗 ${L('التسليم على الموقع مباشرة', 'Delivered straight to site')}${pr.rent ? ' — ' + L('إيجار', 'Rent') + ' ' + pr.rent_days + ' ' + L('يوم', 'days') : ''}</div>` : ''}
    <div class="form-grid"><div class="field span2"><label>${L('المورد', 'Supplier')} *</label><div style="display:flex;gap:6px"><select id="tp-s" style="flex:1">${supplierOptions('')}</select><button class="btn ghost sm" id="tp-ns">+</button></div></div>
      <div class="field"><label>${L('شروط الدفع (الديو)', 'Payment terms (due)')} *</label><select id="tp-t"><option value=""></option>${Object.entries(PAY_TERMS).map(([k, [t]]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('التوريد المتوقع', 'Expected delivery')}</label><input type="date" id="tp-eta" value="${esc(pr.required_date || '')}"></div>
      <div class="field"><label>${L('مكان التسليم', 'Delivery place')}</label><input id="tp-pl" value="${esc(pr.deliver_to === 'site' ? (pname(pr.project_no) || pr.project_no) + ' — SITE' : 'RAFCO Factory – Dammam')}"></div>
      ${priceBasis ? `<div class="field"><label>${L('التسعير', 'Price basis')}</label><select id="tp-b"><option value="pc">${L('بالقطعة', 'Per piece')}</option><option value="t">${L('بالطن', 'Per ton')}</option></select></div>` : ''}</div>
    <div class="tbl-wrap"><table class="lines"><thead><tr><th>#</th><th>${L('الوصف', 'Description')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('الوحدة', 'Unit')}</th><th>${L('الوزن kg', 'Weight kg')}</th><th id="tp-ph">${L('سعر الوحدة', 'Unit price')}</th><th>${L('الإجمالي', 'Amount')}</th></tr></thead><tbody></tbody></table></div>
    <div id="tp-tot" class="pr-tot"></div>`, foot: `<button class="btn green" id="tp-ok">✔ ${L('إصدار أمر الشراء', 'Issue the purchase order')}</button>` });
  const tb = $('tbody', m.el), basis = () => $('#tp-b', m.el)?.value || 'pc';
  const amt = d => basis() === 't' ? nz(d.price) * nz(d.l.unit_wt) * d.qty / 1000 : nz(d.price) * d.qty;
  const draw = () => {
    $('#tp-ph', m.el).textContent = basis() === 't' ? L('السعر / طن', 'Price / ton') : L('سعر الوحدة', 'Unit price');
    tb.innerHTML = D.map((d, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(d.l.descr || '')}${stock[d.l.code] ? ` <span class="pill gray">${L('في المخزن', 'in store')} ${fmt(stock[d.l.code])}</span>` : ''}</td><td class="num">${fmt(d.qty)}</td><td>${esc(d.l.unit || '')}</td><td class="num">${d.l.unit_wt == null ? '' : fmt(nz(d.l.unit_wt) * d.qty, 1)}</td>
      <td><input type="number" step="0.01" data-pr="${i}" value="${esc(d.price)}" style="width:110px"></td><td class="num">${money(amt(d))}</td></tr>`).join('');
    $$('[data-pr]', tb).forEach(x => x.onchange = () => { D[Number(x.dataset.pr)].price = x.value; draw(); });
    const u = D.reduce((a, d) => a + amt(d), 0);
    $('#tp-tot', m.el).innerHTML = `${L('قبل الضريبة', 'Untaxed')}: <b class="num">${money(u)}</b> — ${L('الضريبة 15%', 'VAT 15%')}: <b class="num">${money(u * .15)}</b> — ${L('الإجمالي', 'Total')}: <b class="num">${money(u * 1.15)}</b>`;
  };
  draw(); if ($('#tp-b', m.el)) $('#tp-b', m.el).onchange = draw;
  $('#tp-ns', m.el).onclick = () => editSupplier(null, async () => { await reloadSuppliers(); $('#tp-s', m.el).innerHTML = supplierOptions(S.suppliers[S.suppliers.length - 1]?.id); });
  $('#tp-ok', m.el).onclick = async () => {
    const sid = Number($('#tp-s', m.el).value), term = $('#tp-t', m.el).value;
    if (!sid) return toast(L('اختار المورد', 'Choose the supplier'), true); if (!term) return toast(L('اختار شروط الدفع (الديو)', 'Choose the payment terms (due)'), true);
    if (D.some(d => d.qty > 0 && !(nz(d.price) > 0))) return toast(L('اكتب سعر كل بند', 'Enter a price for every line'), true);
    $('#tp-ok', m.el).disabled = true;
    try {
      const { data: no } = await S.sb.rpc('next_po_no');
      const { data: po, error } = await S.sb.from('purchase_orders').insert({ po_no: no, po_date: today(), supplier_id: sid, project_no: pr.project_no, pr_no: pr.pr_no, pr_id: pr.id, category: pr.category,
        required_date: $('#tp-eta', m.el).value || null, eta: $('#tp-eta', m.el).value || null, payment_term: term, due_days: PAY_TERMS[term][1], payment_terms: PAY_TERMS[term][0],
        delivery_place: $('#tp-pl', m.el).value.trim() || null, vat_pct: 15, discount: 0, status: 'draft', issued_by_name: ME().full_name || ME().email, deliver_to: pr.deliver_to || 'factory', rent: !!pr.rent, rent_days: pr.rent_days || null }).select().single(); if (error) throw error;
      const pl = D.filter(d => d.qty > 0).map((d, i) => ({ po_id: po.id, sort: i, pr_line_id: d.l.id, type: d.l.type, grade: d.l.grade, thk: d.l.thk, size: d.l.size, length: d.l.length, code: d.l.code, descr: d.l.descr,
        unit: d.l.unit || 'pcs', qty: d.qty, unit_price: basis() === 't' ? Math.round(nz(d.price) * nz(d.l.unit_wt) / 1000 * 100) / 100 : nz(d.price), unit_wt: d.l.unit_wt, attrs: d.l.attrs }));
      const { error: e2 } = await S.sb.from('po_lines').insert(pl); if (e2) { await S.sb.from('purchase_orders').delete().eq('id', po.id); throw e2; }
      await S.sb.from('purchase_requests').update({ status: 'po' }).eq('id', pr.id);
      await logEvent({ pcode: pr.project_no }, 'note', `${pr.pr_no} → ${no}`);
      m.close(); toast(`${no} ✔`); refreshInbox(); openPo(po.id);
    } catch (e) { fail(e); $('#tp-ok', m.el).disabled = false; }
  };
}

// ---------------- PO on the letterhead with supplier + procurement-manager signatures ----------------
poPdf = async function (p, lines) {
  await reloadSuppliers();
  const s = (S.suppliers || []).find(x => x.id === p.supplier_id) || {}, e = v => esc(v ?? ''), vat = nz(p.subtotal) * nz(p.vat_pct) / 100;
  const due = p.due_days != null ? (p.due_days ? `${p.due_days} days from invoice` : (p.payment_term === 'advance' ? '100% advance' : 'Cash')) : '';
  await printDoc(`<h2 class="doc-t">PURCHASE ORDER — أمر شراء${p.status === 'draft' ? ' <span style="color:#c8102e">(DRAFT)</span>' : ''}</h2>
    <div class="qmeta"><div><b>Supplier / المورد:</b> ${e(s.name)}${s.name_ar ? ' — ' + e(s.name_ar) : ''}${s.address ? '<br>' + e(s.address) : ''}${s.vat_no ? '<br>VAT No.: ' + e(s.vat_no) : ''}${s.cr_no ? ' — C.R: ' + e(s.cr_no) : ''}${s.contact_person ? '<br><b>Attn:</b> ' + e(s.contact_person) : ''}${s.phone ? ' – ' + e(s.phone) : ''}</div>
      <div><b>PO No.:</b> ${e(p.po_no)}<br><b>Date:</b> ${e(p.po_date)}<br><b>Project:</b> ${e(p.project_no)} – ${e(p.project_name || pname(p.project_no))}${p.pr_no ? '<br><b>PR No.:</b> ' + e(p.pr_no) : ''}${p.eta || p.required_date ? '<br><b>Delivery by:</b> ' + e(p.eta || p.required_date) : ''}</div></div>
    <table class="qt"><thead><tr><th>#</th><th>Code</th><th>Description</th><th>Qty</th><th>Unit</th><th>Unit Wt (kg)</th><th>Unit Price (SAR)</th><th>Amount (SAR)</th></tr></thead><tbody>
      ${lines.map((l, i) => `<tr><td>${i + 1}</td><td>${e(l.code)}</td><td>${e(l.descr)}</td><td class="r">${fmt(l.qty)}</td><td>${e(l.unit)}</td><td class="r">${l.unit_wt == null ? '' : fmt(l.unit_wt, 2)}</td><td class="r">${m2(l.unit_price)}</td><td class="r">${m2(l.amount)}</td></tr>`).join('')}
    </tbody><tfoot>${nz(p.discount) ? `<tr><td colspan="7" class="r">Discount</td><td class="r">- ${m2(p.discount)}</td></tr>` : ''}
      <tr><td colspan="7" class="r">Total before VAT</td><td class="r">${m2(p.subtotal)}</td></tr><tr><td colspan="7" class="r">VAT ${fmt(p.vat_pct)}%</td><td class="r">${m2(vat)}</td></tr>
      <tr class="tot"><td colspan="7" class="r">Grand Total (SAR)</td><td class="r">${m2(p.total)}</td></tr></tfoot></table>
    <table class="qt terms" style="margin-top:8px"><tbody><tr><td class="lbl">Payment Terms / الدفع</td><td><b>${e(p.payment_terms || '')}</b>${due ? ' — Due: ' + e(due) : ''}</td></tr>
      <tr><td class="lbl">Delivery Place</td><td>${e(p.delivery_place)}</td></tr>${p.delivery_terms ? `<tr><td class="lbl">Delivery Terms</td><td>${e(p.delivery_terms)}</td></tr>` : ''}${p.notes ? `<tr><td class="lbl">Notes</td><td>${e(p.notes)}</td></tr>` : ''}
      <tr><td class="lbl">General</td><td>Please quote the PO number on the delivery note and invoice. Material must comply with the specified grade and be supplied with mill certificates.</td></tr></tbody></table>
    <div class="sign2"><div>Supplier Signature & Stamp<br>توقيع وختم المورد<div class="sl"></div></div><div>Procurement Manager<br>مدير المشتريات<br><b>${e(p.issued_by_name || '')}</b><div class="sl"></div></div></div>`,
    `RAFCO_PO_${p.po_no}_${String(s.name || '').replace(/\s+/g, '_').slice(0, 40)}.pdf`);
};
async function poXlsx(p, lines) {
  const s = (S.suppliers || []).find(x => x.id === p.supplier_id) || {};
  await xlsxDownload([['PO', [['PURCHASE ORDER', p.po_no], ['Date', p.po_date], ['Supplier', s.name || ''], ['Project', `${p.project_no || ''} - ${p.project_name || ''}`], ['PR', p.pr_no || ''], ['Payment terms', p.payment_terms || ''], [],
    ['#', 'Code', 'Description', 'Qty', 'Unit', 'Unit Wt (kg)', 'Unit Price', 'Amount'], ...lines.map((l, i) => [i + 1, l.code, l.descr, nz(l.qty), l.unit, l.unit_wt, nz(l.unit_price), nz(l.amount)]),
    [], ['', '', 'Total before VAT', '', '', '', '', nz(p.subtotal)], ['', '', 'VAT ' + p.vat_pct + '%', '', '', '', '', nz(p.subtotal) * nz(p.vat_pct) / 100], ['', '', 'Grand Total', '', '', '', '', nz(p.total)]], [5, 22, 55, 10, 8, 12, 12, 14]]], `RAFCO_PO_${p.po_no}.xlsx`);
}
// add Excel + PR link buttons to the PO screen
{ const _open = openPo; openPo = async function (id) { await _open(id);
    const pdf = $('#pw-pdf'); if (!pdf) return;
    pdf.insertAdjacentHTML('afterend', `<button class="btn ghost" id="pw-xl">⬇ Excel</button>`);
    $('#pw-xl').onclick = async () => { const [{ data: p }, lines] = await Promise.all([S.sb.from('v_pos').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', id).order('sort'))]); poXlsx(p, lines); }; }; }

// engineering PR button → the new chooser
engPR = stage => prChooser(stage);
PAGES.pr_requests = { t: 'طلبات الشراء من الأقسام', ico: '🛒', r: () => pagePRs2(), g: 'proc' };
{ const e = Object.entries(PAGES); const i = e.findIndex(([k]) => k === 'pr_requests'), it = e.splice(i, 1)[0], j = e.findIndex(([k]) => k === 'pr'); e.splice(j >= 0 ? j : 0, 0, it);
  for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); }

// procurement inbox: new purchase requests
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base();
    try { if (['procurement', 'admin'].includes(ME().role)) { const prs = await fetchAll(() => S.sb.from('purchase_requests').select('id,pr_no,project_no,category,sub,requested_by_name').in('status', ['submitted', 'partial']));
        prs.forEach(r => out.items.push(['proc', r.project_no || r.pr_no, `${r.pr_no} — ${prCatName(r.category, r.sub)} — ${r.requested_by_name || ''}: ${L('حوّله لأمر شراء', 'convert to a PO')}`, 'pr', r.id]));
        out.proc = out.items.filter(i => i[0] === 'proc').length; } } catch (e) {}
    return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'pr') { await go('pr_requests'); return openPR(it[4]); } return ob(it); }; }
