/* RAFCO ERP — Purchase requests & orders — PR form, steel/bolt/paint lists, PO approval steps, PO invoices
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from purch.js ──
const F_CATS = ['Hex Bolt', 'Hex Nut', 'Coupler Nut', 'Flat Washer', 'Threaded Rod', 'Self-Drilling Screw', 'Flat Head Screw', 'Wedge Anchor (Expansion)', 'Miscellaneous'];
const F_GRADES = ['4.8', '8.8', '10.9', 'SS 304', 'SS 316'];
const F_FINISH = ['Electro-Galvanized', 'Hot-Dip Galvanized', 'Black / Plain', 'Stainless 304', 'Stainless 316', 'Zinc Flake', 'Dacromet'];
const PL_TYPES = ['Plate / Sheet', 'Chaquer Plate', 'Coil / Strip'];
const HR_TYPES = ['IPE', 'HEA', 'HEB', 'HEM', 'UC', 'UPN', 'SHS / Box Tube', 'RHS / Rect Tube', 'Angle (L)', 'Pipe / CHS', 'Round Bar / Rod', 'Flat Bar', 'Grating'];
const ST_GRADES = ['S235', 'S275', 'S355', 'S420', 'S460', 'A36', 'G50', 'GI-20', 'GI-40', 'Gi-60', 'GI-90'];
const PR_UNITS = ['PCS', 'KG', 'M', 'M2', 'BOX', 'ROLL', 'SET', 'LTR', 'PKT'];
const isNumS = v => v !== '' && v !== null && v !== undefined && isFinite(Number(v));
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
const PR_COLS = {
  fasteners: [['cat', 'Category', F_CATS], ['sub_type', 'Sub-Type'], ['size', 'Size (Metric)'], ['flen', 'Length'], ['grade', 'Grade / Class', F_GRADES], ['finish', 'Finish / Coating', F_FINISH], ['standard', 'Standard'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty Required']],
  plates: [['type', 'Type', PL_TYPES], ['grade', 'Grade', ST_GRADES], ['thk', 'Thickness (mm)'], ['size', 'Width (m)'], ['length', 'Length (m)'], ['qty', 'Ordered'], ['unit', 'Unit', ['PC', 'PCS', 'KG']]],
  hot_rolled: [['type', 'Type', HR_TYPES], ['grade', 'Grade', ST_GRADES], ['thk', 'Thickness / Dia (mm)'], ['size', 'Size / Width'], ['length', 'Length (m)'], ['qty', 'Ordered'], ['unit', 'Unit', ['PC', 'PCS', 'KG']]],
  consumables: [['item', 'Item'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty Required']],
  sheeting: [['length_mm', 'Length (mm)'], ['qty', 'Qty'], ['note', 'Note']] };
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

// ── from r3.js ──
Object.assign(PR_COLS, { equipment: [['item', 'Item'], ['spec', 'Specification / capacity'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty']],
  tools: [['item', 'Item'], ['spec', 'Specification'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty']], material: [['item', 'Item'], ['spec', 'Size / specification'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty']] });
const ROLLED2 = ['IPE', 'HEA', 'HEB', 'HEM', 'UC', 'UB', 'UPN'];
const numS = v => { const n = Number(String(v ?? '').replace(/,/g, '').trim()); return isFinite(n) ? n : NaN; };
function prNorm(cat, l) {
  let type = String(l.type || '').trim(), thk = String(l.thk ?? '').trim(), size = String(l.size ?? '').trim().replace(/\s+/g, '').replace(/[*×X]/g, 'x'), len = String(l.length ?? '').trim();
  const ln = numS(len); if (isFinite(ln) && ln > 50) len = String(ln / 1000);                       // length typed in mm
  if (cat === 'plates' || /plate|coil/i.test(type)) {
    const p = size.split('x').map(numS);
    if (p.length >= 2 && p.every(isFinite)) { size = String(p[0] > 20 ? p[0] / 1000 : p[0]); if (!len) len = String(p[1] > 50 ? p[1] / 1000 : p[1]); }
    else { const w = numS(size); if (isFinite(w) && w > 20) size = String(w / 1000); }
    if (!thk) { const m = String(l.size || '').match(/^(?:PL)?(\d+(?:\.\d+)?)$/i); }
    return { type: type || 'Plate / Sheet', grade: l.grade || '', thk, size, length: len };
  }
  const T = type.toUpperCase();
  if (ROLLED2.includes(T) || ROLLED2.some(r => size.toUpperCase().startsWith(r))) {
    let t2 = T, s2 = size.toUpperCase(); const pre = ROLLED2.find(r => s2.startsWith(r)); if (pre) { s2 = s2.slice(pre.length); if (!t2) t2 = pre; }
    if (t2 === 'UB') t2 = 'UC'; return { type: t2, grade: l.grade || '', thk: '', size: s2.toLowerCase(), length: len };
  }
  const parts = size.split('x').map(numS).filter(isFinite);
  if (/angle/i.test(type) && parts.length === 3 && !thk) return { type, grade: l.grade || '', thk: String(parts[2]), size: `${parts[0]}x${parts[1]}`, length: len };
  if (/shs|rhs|box|rect/i.test(type) && parts.length === 3 && !thk) return { type, grade: l.grade || '', thk: String(parts[2]), size: `${parts[0]}x${parts[1]}`, length: len };
  if (/pipe|chs/i.test(type) && parts.length === 2 && !thk) return { type, grade: l.grade || '', thk: String(parts[1]), size: String(parts[0]), length: len };
  if (/flat/i.test(type) && parts.length === 2 && !thk) return { type, grade: l.grade || '', thk: String(Math.min(...parts)), size: String(Math.max(...parts)), length: len };
  if (/round|rod/i.test(type) && !thk && parts.length === 1) return { type, grade: l.grade || '', thk: String(parts[0]), size: '', length: len };
  return { type, grade: l.grade || '', thk, size, length: len };
}
function secKgm(type, size) { const k = String(type) + String(size); const v = (S.sections || {})[k]; return v === undefined ? null : v; }
function prCalc(cat, l, P = {}, sub) {
  if (cat === 'fasteners') return { code: fastCode(l), descr: fastDesc(l), unit_wt: fastWeight(l) };
  if (['consumables', 'equipment', 'tools', 'material'].includes(cat)) return { code: '', descr: [l.item, l.spec].filter(Boolean).join(' — '), unit_wt: null };
  if (cat === 'sheeting') { if (l.acc) return { code: '', descr: l.item || '', unit_wt: null }; return sheetLine(sub, P, l); }
  const it = prNorm(cat, l);
  let w = null;
  if (ROLLED2.includes(it.type)) { const k = secKgm(it.type, it.size); w = k == null || !isFinite(numS(it.length)) ? null : k * numS(it.length); }
  else w = Calc.unitWeight(it, S.sections || {});
  if (w != null && !(w > 0)) w = null;
  return { code: Calc.materialCode(it), descr: Calc.description(it), unit_wt: w == null ? null : Math.round(w * 1000) / 1000, norm: it };
}
function prListAttr(cat, k, l) {
  if (k !== 'size' || !['hot_rolled', 'plates'].includes(cat)) return '';
  const t = String(l.type || '').toUpperCase() === 'UB' ? 'UC' : String(l.type || '');
  const sizes = cat === 'plates' ? ['1.0', '1.25', '1.5', '2.0', '2.5'] : [...new Set((S.sectionRows || []).filter(s => s.type === t).map(s => s.size))];
  if (!sizes.length) return '';
  const id = 'dl-sz-' + (cat + t).replace(/[^a-z0-9]/gi, '');
  if (!document.getElementById(id)) { const d = document.createElement('datalist'); d.id = id; d.innerHTML = sizes.map(x => `<option value="${esc(x)}">`).join(''); document.body.appendChild(d); }
  return `list="${id}"`;
}
async function savePR(hd0, rows) {
  const hd = { ...hd0 }, id = hd.id, status = hd.status || 'submitted'; delete hd.id; delete hd.status;
  if (status === 'submitted') hd.released_at = new Date().toISOString();
  let pr;
  if (id) { const { data, error } = await S.sb.from('purchase_requests').update({ ...hd, status }).eq('id', id).select().single(); if (error) throw error; pr = data;
    const { error: e0 } = await S.sb.from('pr_lines').delete().eq('pr_id', id); if (e0) throw e0; }
  else { const { data: no } = await S.sb.rpc('next_pr_no', { p_project: hd.project_no });
    const { data, error } = await S.sb.from('purchase_requests').insert({ ...hd, pr_no: no, status, requested_by_name: ME().full_name || ME().email }).select().single(); if (error) throw error; pr = data; }
  const no = pr.pr_no, rolled = ['plates', 'hot_rolled'].includes(hd.category);
  const recs = rows.map(({ l, c }, i) => { const n = rolled ? (c.norm || prNorm(hd.category, l)) : l; const a = { ...l }; delete a._stk;
    return { pr_id: pr.id, project_no: hd.project_no, pr_no: no, pr_date: today(), category: hd.category, sort: i,
      type: rolled ? n.type : prCatName(hd.category, hd.sub), grade: (rolled ? n.grade : l.grade) || null,
      thk: rolled && isFinite(numS(n.thk)) && n.thk !== '' ? numS(n.thk) : null, size: rolled ? (n.size || null) : (l.size != null && l.size !== '' ? String(l.size) : null),
      length: rolled ? (isFinite(numS(n.length)) && n.length !== '' ? numS(n.length) : null) : (isNumS(l.length_mm) ? Number(l.length_mm) / 1000 : null),
      ordered: nz(l.qty), store_qty: Math.min(nz(l.store_qty), nz(l.qty)), unit: l.unit || (hd.category === 'sheeting' ? 'PCS' : null), unit_wt: c.unit_wt ?? null, code: c.code || null, descr: c.descr || l.item || null, note: l.note || null,
      attrs: a, requested_by: pr.requested_by_name || ME().full_name || ME().email, source: hd.dept }; });
  for (let i = 0; i < recs.length; i += 300) { const { error: e2 } = await S.sb.from('pr_lines').insert(recs.slice(i, i + 300)); if (e2) { if (!id) await S.sb.from('purchase_requests').delete().eq('id', pr.id); throw e2; } }
  await S.sb.from('stock_reservations').delete().eq('pr_id', pr.id).eq('status', 'pending');
  if (status === 'submitted') { const rs = rows.filter(({ l }) => nz(l.store_qty) > 0 && l._stk).map(({ l }) => ({ pr_id: pr.id, project_no: hd.project_no, code: l._stk.code, descr: l._stk.descr, type: l._stk.type, grade: l._stk.grade,
      thk: l._stk.thk, size: l._stk.size, length: l._stk.length, unit_wt: l._stk.unit_wt, qty: Math.min(nz(l.store_qty), nz(l.qty)), status: 'pending', created_by_name: ME().full_name || null }));
    if (rs.length) await S.sb.from('stock_reservations').insert(rs);
    // 2.33 (N67): everything comes from RAFCO stock → it does not go to procurement, only to the storekeeper to confirm the transfer
    if (rows.length && rows.every(({ l }) => nz(l.qty) > 0 && nz(l.store_qty) >= nz(l.qty) - 1e-9 && l._stk)) {
      await S.sb.from('purchase_requests').update({ status: 'stock' }).eq('id', pr.id); pr.status = 'stock';
      await notify('storekeeper', `🏬 ${pr.pr_no} ${hd.project_no}: ${L('الطلب كله من ستوك رافكو — أكد التحويل للمشروع', 'the whole request comes from RAFCO stock — confirm the transfer to the project')}`, { project_no: hd.project_no, kind: 'store' }); } }
  await logEvent({ pcode: hd.project_no }, 'note', `${no} — ${prCatName(hd.category, hd.sub)} → ${status === 'draft' ? L('مسودة', 'draft') : L('المشتريات', 'procurement')}`);
  return pr;
}
async function editPRDraft(id, after) {
  const { data: pr } = await S.sb.from('purchase_requests').select('*').eq('id', id).single();
  const lines = await fetchAll(() => S.sb.from('pr_lines').select('*').eq('pr_id', id).order('sort'));
  await prStockLoad();
  prForm({ ...pr, after }, lines.map(l => ({ ...(l.attrs || {}), qty: String(l.ordered), store_qty: nz(l.store_qty) })));
}
async function nestDraftPR(pno, cat, run, lines) {
  await prStockLoad();
  const rows = lines.map(l => ({ l, c: prCalc(cat, l) }));
  const pr = await savePR({ project_no: pno, category: cat, sub: null, dept: 'detailing', required_date: null, note: L('من النستنج', 'From nesting') + ' #' + run.id, props: null,
    source_file: 'Nesting #' + run.id + (run.settings?.src ? ' — ' + run.settings.src : ''), nest_id: run.id, status: 'draft' }, rows);
  await S.sb.from('nest_runs').update({ pr_id: pr.id }).eq('id', run.id);
  toast(`${pr.pr_no} 💾 ${L('اتعمل مسودة — راجعها وعدّل قبل الـ Release', 'draft created — review and edit before release')}`);
  editPRDraft(pr.id, () => pageEngWork('detailing', 'prs'));
}

// ── from r4a.js ──
const STEEL_CATS = ['plates', 'hot_rolled', 'sheeting'];
{ const base = savePR; savePR = async function (hd, ...rest) { if (hd?.project_no && await procClosed(hd.project_no)) throw new Error(L('المشتريات للمشروع ده مقفولة 100% — كلّم الـ CEO', 'Procurement is closed for this project — talk to the CEO')); return base(hd, ...rest); }; }
{ const base = parseTeklaExtras;
  const HDR = /(SANDWICH\s*PAN+E?L|COMPOSITE\s*DECK|METAL\s*DECK(?:ING)?|STEEL\s*DECK(?:ING)?|DECKING|DECK\s*SHEET|DECK\b|CORRUGATED|CORRUGETED|CORRUGATION)/i;
  parseTeklaExtras = function (raw) {
    let out = base(raw);
    const hasTotal = raw.some(r => { const t = r.map(v => v == null ? '' : String(v).trim()).filter(Boolean); return t.length && /^total/i.test(t[0]) && /assembl/i.test(t.join(' ')); });
    const seen = out.sections.map(s => s.sub);
    // second pass with the tolerant titles, starting anywhere in the sheet when there is no "Total assemblies" row
    const titled = raw.map((r, i) => ({ i, line: r.map(v => v == null ? '' : String(v).trim()).filter(Boolean).join(' ') })).filter(x => HDR.test(x.line) && !/^PL/i.test(x.line));
    const missing = titled.filter(x => { const sub = /SANDWICH/i.test(x.line) ? 'sandwich' : /DECK/i.test(x.line) ? 'metal_deck' : 'corrugated'; return !out.sections.some(s => s.title === x.line) && (!seen.includes(sub) || !hasTotal || /DECK/i.test(x.line)); });
    if (missing.length) {
      const fake = [['Total', 'assemblies']].concat(raw.map(r => r.map(v => { const s = v == null ? v : String(v); return s && HDR.test(s) && !/^PL/i.test(s) ? s.replace(HDR, m => /SANDWICH/i.test(m) ? 'SANDWICH PANEL' : /CORRUG/i.test(m) ? 'CORRUGATED' : 'METAL DECK') : v; })));
      const x2 = base(fake);
      for (const s of x2.sections) if (!out.sections.some(o => o.sub === s.sub && o.lines.length === s.lines.length && o.title.replace(/\s+/g, '') === s.title.replace(/\s+/g, ''))) {
        const dup = out.sections.findIndex(o => o.sub === s.sub && !o.lines.length); if (dup >= 0) out.sections[dup] = s; else if (s.lines.length || s.acc.length) out.sections.push(s); }
      if (!out.bolts.length && x2.bolts.length && !hasTotal) out.bolts = [];
    }
    return out; };
}
const COATS = { primer: 'Primer', mid: 'Mid coat', top: 'Top coat' };
async function paintPR(dept, pno) {
  const [lib, items] = await Promise.all([fetchAll(() => S.sb.from('paint_library').select('*').order('coat')).catch(() => []),
    pno ? fetchAll(() => S.sb.from('fab_items').select('id,mark,qty,area_m2,phase,kind').eq('project_no', pno).eq('kind', 'assembly')).catch(() => []) : []]);
  const phases = [...new Set(items.map(i => i.phase || 1))].sort((a, b) => a - b);
  const areaOf = ph => items.filter(i => !ph || (i.phase || 1) === ph).reduce((a, i) => a + nz(i.area_m2) * (nz(i.qty) || 1), 0);
  const m = modal({ wide: true, title: `🎨 ${L('طلب شراء دهانات', 'Paint purchase request')}`, body: `<div class="form-grid">
      <div class="field span2"><label>${L('المشروع', 'Project')}</label><select id="pp-p">${projOptions(pno || '', false)}</select></div>
      <div class="field"><label>${L('الفيز', 'Phase')}</label><select id="pp-ph"><option value="">${L('كله', 'All')}</option>${phases.map(x => `<option value="${x}">Phase ${x}</option>`).join('')}</select></div>
      <div class="field"><label>${L('المساحة الكلية م² (من الأسمبلي ليست — عمود Area)', 'Total area m² (assembly lists — Area column)')}</label><input type="number" id="pp-a" value="${fmt(areaOf(null), 2).replace(/,/g, '')}"></div></div>
      ${!lib.length ? `<div class="msg wait">${L('مكتبة الدهانات فاضية — ضيف الدهانات من "مكتبة الدهانات" الأول.', 'The paint library is empty — add paints first.')}</div>` : ''}
      <table class="lines"><thead><tr><th>${L('الطبقة', 'Coat')}</th><th>${L('الدهان', 'Paint')}</th><th>m²/l</th><th>${L('الهالك %', 'Waste %')}</th><th>${L('لتر', 'Litres')}</th></tr></thead><tbody>
      ${Object.entries(COATS).map(([k, v]) => `<tr><td><label class="chk"><input type="checkbox" data-on="${k}" ${k !== 'mid' ? 'checked' : ''}> ${v}</label></td><td><select data-pk="${k}"><option value=""></option>${lib.filter(x => x.coat === k).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></td>
        <td><input type="number" step="0.01" data-rt="${k}" style="width:80px"></td><td><input type="number" data-ws="${k}" value="15" style="width:70px"></td><td class="num" data-l="${k}"></td></tr>`).join('')}</tbody></table>
      <p class="muted">${L('اللتر = المساحة ÷ معدل الفرد × (1 + الهالك). ولو المساحة صفر، اتأكد إن الأسمبلي ليست اترفعت بعمود Area.', 'Litres = area ÷ rate × (1 + waste). If the area is zero, make sure the assembly lists were imported with the Area column.')}</p>`,
    foot: `<button class="btn green" id="pp-ok">${L('كمّل طلب الشراء ›', 'Continue to the PR ›')}</button>` });
  const calc = () => { const A = nz($('#pp-a', m.el).value); Object.keys(COATS).forEach(k => { const r = nz($(`[data-rt="${k}"]`, m.el).value), w = nz($(`[data-ws="${k}"]`, m.el).value) / 100, on = $(`[data-on="${k}"]`, m.el).checked;
    $(`[data-l="${k}"]`, m.el).textContent = on && r ? fmt(A / r * (1 + w), 1) : ''; }); };
  $$('[data-pk]', m.el).forEach(s => s.onchange = () => { const x = lib.find(l => l.id === Number(s.value)); if (x) { $(`[data-rt="${s.dataset.pk}"]`, m.el).value = x.rate_m2_l; $(`[data-ws="${s.dataset.pk}"]`, m.el).value = nz(x.waste_pct) * 100; } calc(); });
  $$('input', m.el).forEach(x => x.addEventListener('input', calc)); $$('[data-on]', m.el).forEach(x => x.onchange = calc);
  $('#pp-ph', m.el).onchange = () => { $('#pp-a', m.el).value = areaOf(Number($('#pp-ph', m.el).value) || null).toFixed(2); calc(); }; calc();
  $('#pp-ok', m.el).onclick = () => { const A = nz($('#pp-a', m.el).value); if (!(A > 0)) return toast(L('اكتب المساحة', 'Enter the area'), true);
    const lines = Object.entries(COATS).filter(([k]) => $(`[data-on="${k}"]`, m.el).checked && nz($(`[data-rt="${k}"]`, m.el).value) > 0).map(([k, v]) => { const x = lib.find(l => l.id === Number($(`[data-pk="${k}"]`, m.el).value)), r = nz($(`[data-rt="${k}"]`, m.el).value), w = nz($(`[data-ws="${k}"]`, m.el).value) / 100;
      return { item: `${v}${x ? ' — ' + x.name : ''}`, spec: x?.spec || '', qty: Math.ceil(A / r * (1 + w)), unit: 'L', note: `${fmt(A, 1)} m² ÷ ${r} m²/l × ${1 + w}${x?.dft_um ? ' — DFT ' + x.dft_um + ' µm' : ''}` }; });
    if (!lines.length) return toast(L('اختار طبقة واحدة على الأقل بمعدل فرد', 'Pick at least one coat with a rate'), true);
    m.close(); prForm({ category: 'paint', dept, project_no: $('#pp-p', m.el).value, props: { area_m2: A }, note: `Paint — ${fmt(A, 1)} m²` }, lines); };
}
PR_COLS.paint = [['item', 'Item'], ['spec', 'Specification'], ['unit', 'Unit', ['L', 'LTR', 'KG', 'PAIL']], ['qty', 'Qty'], ['note', 'Note']];

// ── from r4e.js ──
Object.assign(PR_COLS, { apartment: [['item', 'Item'], ['spec', 'Details'], ['unit', 'Unit', ['month', 'set']], ['qty', 'Qty']], vehicle_rent: [['item', 'Vehicle'], ['spec', 'Details'], ['unit', 'Unit', ['day', 'trip']], ['qty', 'Qty']] });

// ── from r6.js ──
async function fabBolts(pno, B, again) {
  const [items, prs] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'bolt').eq('approved', true).order('mark')).catch(() => []),
    fetchAll(() => S.sb.from('purchase_requests').select('id,pr_no,status,created_at').eq('project_no', pno).eq('category', 'fasteners').order('id', { ascending: false })).catch(() => [])]);
  const ed = isProd();
  B.innerHTML = `${prs.length ? `<div class="po-docs">🛒 ${L('طلبات شراء المسامير', 'Fastener PRs')}: ${prs.map(p => `<span class="link" data-pr="${p.id}">${esc(p.pr_no || '#' + p.id)} — ${esc(PR_ST[p.status] || p.status)}</span>`).join(' ')}</div>` : `<div class="msg wait">${L('لسه مفيش طلب شراء للمسامير — الديتيلر بيعمله من Bolt List', 'No fastener PR yet — the detailer raises it from the Bolt List')}</div>`}
    ${ed ? `<div class="bulk"><label class="chk"><input type="checkbox" id="fb-all"> ${L('تحديد الكل', 'Select all')}</label><div class="grow"></div><button class="btn green sm" id="fb-ship">🚚 ${L('جاهز للشحن مع القطع', 'Ready to ship with the pieces')}</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>${L('البند', 'Item')}</th><th>${L('الوصف', 'Description')}</th><th>${L('العدد', 'Qty')}</th><th>${L('الحالة', 'Status')}</th></tr></thead><tbody>
    ${items.map(i => `<tr><td>${ed && !i.ready_ship ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b></td><td class="ltr">${esc(i.description || '')}</td><td class="num">${fmt(i.qty)}</td>
      <td>${i.location === 'site' ? `<span class="pill in">🏗 ${L('في الموقع', 'On site')}</span>` : i.location === 'transit' ? `<span class="pill ret">🚚 ${L('في الطريق', 'In transit')}</span>` : i.ready_ship ? `<span class="pill in">${L('جاهز للشحن', 'Ready to ship')}</span>` : `<span class="muted">${L('في المصنع', 'At the factory')}</span>`}</td></tr>`).join('') || `<tr><td colspan="5" class="empty">${L('مفيش بولتس في الأسمبلي ليست المعتمدة', 'No bolts in the approved assembly list')}</td></tr>`}</tbody></table></div>`;
  $$('[data-pr]', B).forEach(a => a.onclick = () => openPR(Number(a.dataset.pr)));
  if (!ed) return;
  const all = $('#fb-all', B); if (all) all.onchange = () => $$('input[data-id]', B).forEach(x => { x.checked = all.checked; });
  $('#fb-ship', B).onclick = async () => { const ids = $$('input[data-id]:checked', B).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد البولتس الجاهزة', 'Select the bolts'), true);
    const { error } = await S.sb.from('fab_items').update({ ready_ship: true, ready_at: new Date().toISOString(), location: 'store' }).in('id', ids); if (error) return fail(error);
    toast(L('البولتس جاهزة — هتظهر في طلب الشحن وفي الدليفري نوت ✔', 'Bolts ready — they show in the shipping request and on the DN ✔')); again(); };
}
PR_COLS.spare_parts = [['item', 'Item'], ['spec', 'Specification / part no.'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty'], ['note', 'Note']];

// ── from r9.js ──
{ const base = prForm; prForm = function (h, lines) { if (h?.category === 'spare_parts' && !mntCan()) return toast(L('طلب شراء قطع الغيار من مدير الصيانة بس', 'Only the maintenance manager raises spare-parts PRs'), true); return base(h, lines); }; }

// ── from r11.js ──
const PR_ENG = d => ['design', 'detailing'].includes(d);
{ const base = prForm;
  prForm = function (h, lines) {
    if (h?.category === 'consumables' && (PR_ENG(h.dept) || (h.dept === 'installation' && !['storekeeper', 'admin'].includes(ME().role))))
      return toast(L('طلب شراء المستهلكات بيعمله مدير المخزن بس', 'Consumables purchase requests are raised by the store manager only'), true);
    return base(h, lines);
  }; }
const procMgr = () => isAdm() || (ME().role === 'dept_head' && ME().dept === 'procurement');
const poNeedOf = (net, lim) => net >= lim ? 'ceo' : 'proc';
const poCanApprove = need => need === 'ceo' ? isAdm() : procMgr();
const NEED_AR = { ceo: L('السي إي أو', 'the CEO'), proc: L('مدير المشتريات', 'the procurement manager') };
function poTotals(gross, pct, vat = 15) { const disc = Math.round(nz(gross) * nz(pct)) / 100, net = nz(gross) - disc, v = net * nz(vat) / 100; return { gross: nz(gross), pct: nz(pct), disc, net, vatPct: nz(vat), vat: v, total: net + v }; }
function poTotalsHtml(t) {
  return `${L('المجموع', 'Total')}: <b class="num">${money(t.gross)}</b>${t.pct ? ` — ${L('خصم', 'Discount')} ${fmt(t.pct, 2)}%: <b class="num">- ${money(t.disc)}</b> — ${L('بعد الخصم', 'After discount')}: <b class="num">${money(t.net)}</b>` : ''}
    — ${L('الضريبة', 'VAT')} ${fmt(t.vatPct, 0)}%: <b class="num">${money(t.vat)}</b> — ${L('الإجمالي', 'Grand total')}: <b class="num">${money(t.total)}</b>`;
}
function termsItems(txt) {
  return String(txt || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(s => s.replace(/^([-–•*]|\d+[.)-]|[a-z][.)])\s*/i, ''));
}
async function parseBoltList(file) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' }), out = [];
  const clean = v => v === null || v === undefined ? '' : String(v).replace(/ /g, ' ').trim(), num = v => { const n = Number(clean(v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  for (const sn of wb.SheetNames) {
    const raw = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: null });
    const hi = raw.findIndex(r => r.some(c => /^(qty|quantity|no\.?|number|count|عدد|الكمية)$/i.test(clean(c))) && r.some(c => /bolt|size|diam|standard|type|grade|length|item|description/i.test(clean(c))));
    if (hi >= 0) {
      const H = raw[hi].map(clean), col = re => H.findIndex(h => re.test(h));
      const c = { qty: col(/^(qty|quantity|no\.?|number|count|عدد|الكمية)$/i), size: col(/size|diam/i), len: col(/^length|len\b/i), std: col(/standard|grade|type|bolt/i), desc: col(/description|item|name/i) };
      for (const r of raw.slice(hi + 1)) {
        const q = num(r[c.qty]); const txt = r.map(clean).filter(Boolean).join(' '); if (!q || /^total/i.test(txt)) continue;
        const size = c.size >= 0 ? clean(r[c.size]).replace(/^M/i, '') : '', len = c.len >= 0 ? clean(r[c.len]) : '';
        const base = [c.desc >= 0 ? clean(r[c.desc]) : '', c.std >= 0 && c.std !== c.desc ? clean(r[c.std]) : ''].filter(Boolean).join(' ');
        let t = base || txt; if (size && !/M\s*\d/i.test(t)) t = `${/NUT|WASHER|ANCHOR|ROD|SCREW/i.test(t) ? t : 'BOLT ' + t} M${size}${len && Number(len) ? 'X' + Number(len) : ''}`.trim();
        out.push({ kind: 'bolt', mark: t.slice(0, 200), qty: q, description: txt.slice(0, 300) });
      }
    } else {
      for (const r of raw) { const txt = r.map(clean).filter(Boolean); const q = r.map(num).find(n => n > 0); const words = txt.filter(x => isNaN(Number(x)));
        if (words.length && q && /M\s*\d|BOLT|NUT|WASHER|ANCHOR|ROD|SCREW/i.test(words.join(' ')) && !/total/i.test(words[0])) out.push({ kind: 'bolt', mark: words.join(' ').slice(0, 200), qty: q, description: words.slice(1).join(' ') || null }); }
    }
    if (out.length) break;
  }
  return out;
}
{ const base = nestDraftPR; nestDraftPR = async function (pno, cat, run, lines) {
    if (!(await detReleased(pno))) return toast(L('طلب شراء البلتات والهوت رولد بيتعمل بعد موافقة مدير قسم الديتيلنج (Release) على الديتيلنج بتاع المشروع', 'Plates / hot-rolled PRs are raised after the detailing manager approves (releases) the project detailing'), true);
    return base(pno, cat, run, lines); }; }

// ── from r12.js ──
async function poStep(p) {
  const lim = await poLimit(), net = nz(p.subtotal);
  if (gateNeeded(p) && !p.ceo_allow) { const g = await projGate(p.project_no); if (!g?.proc_open_at) return { k: 'gate', lim, net }; }
  const { count } = await S.sb.from('po_lines').select('id', { count: 'exact', head: true }).eq('po_id', p.id).eq('sub_status', 'pending');
  if (count) return { k: 'sub', lim, net, n: count };
  if (!p.appr1_at) return { k: 'proc', lim, net, two: net >= lim };
  return { k: 'ceo', lim, net };
}
const STEP_TXT = { gate: L('مستني مدير المشاريع يفتح المشتريات للمشروع', 'Waiting for the PM to open procurement for the project'), sub: L('مستني موافقة مدير المشروع على تبديل صنف', 'Waiting for the PM to approve a substituted item'),
  proc: L('مستني اعتماد مدير المشتريات', 'Waiting for the procurement manager'), ceo: L('مستني اعتماد السي إي أو (بعد مدير المشتريات)', 'Waiting for the CEO (after the procurement manager)') };
async function hasProcMgr() { if (S._hasPM == null) { const { count } = await S.sb.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'dept_head').eq('dept', 'procurement').eq('active', true); S._hasPM = !!count; } return S._hasPM; }
const canStep = st => st.k === 'proc' ? (procMgrOnly() || isAdm()) : st.k === 'ceo' ? isAdm() : false;
const SUB_PILL = s => s === 'pending' ? `<span class="pill ret">${L('مستني مدير المشروع', 'waiting for the PM')}</span>` : s === 'approved' ? `<span class="pill in">${L('موافق', 'approved')}</span>` : s === 'rejected' ? `<span class="pill out">${L('مرفوض', 'rejected')}</span>` : '';
const termsSum = t => (t || []).reduce((a, x) => a + nz(x.pct), 0);
const PI_ST = { pending: [L('عند الحسابات للمراجعة', 'With accounts for review'), 'ret'], approved: [L('معتمدة', 'Approved'), 'in'], rejected: [L('مرفوضة', 'Rejected'), 'out'] };
async function poInvoicesBox(p) {
  const box = $('#page .kpis'); if (!box) return;
  const invs = await fetchAll(() => S.sb.from('po_invoices').select('*').eq('po_id', p.id).order('id')).catch(() => []);
  const T = p.pay_terms || [], proc = can.proc(), open = !['closed', 'cancelled'].includes(p.status);
  const card = document.createElement('div'); card.className = 'card'; card.style.margin = '6px 0';
  card.innerHTML = `<b>💳 ${L('شروط الدفع (دفعات)', 'Payment terms (instalments)')}</b>
    ${T.length ? `<table class="lines" style="margin-top:6px"><thead><tr><th>#</th><th>%</th><th>${L('المبلغ', 'Amount')}</th><th>${L('الشرط', 'Condition')}</th><th>${L('الفواتير', 'Invoices')}</th></tr></thead><tbody>
      ${T.map((t, i) => { const iv = invs.filter(v => Number(v.term_idx) === i); return `<tr><td>${i + 1}</td><td class="num">${fmt(t.pct, 2)}%</td><td class="num">${money(nz(p.total) * nz(t.pct) / 100)}</td><td dir="auto">${esc(t.text || '')}</td><td>${iv.map(v => `<span class="pill ${PI_ST[v.status]?.[1] || 'gray'}">${esc(v.inv_no)}</span>`).join(' ') || '—'}</td></tr>`; }).join('')}
      <tr><td></td><td class="num"><b>${fmt(termsSum(T), 2)}%</b></td><td colspan="3"></td></tr></tbody></table>` : `<span class="muted"> — ${esc(p.payment_terms || '')}</span>`}
    ${proc && p.status === 'draft' ? ` <button class="btn ghost sm" id="pt-ed">✎ ${L('تعديل الدفعات', 'Edit instalments')}</button>` : ''}
    <div style="margin-top:10px"><b>🧾 ${L('فواتير المورد', 'Supplier invoices')}</b> (${invs.length}) ${proc && open && p.status !== 'draft' ? `<button class="btn green sm" id="pi-add">+ ${L('إضافة فاتورة', 'Add invoice')}</button>` : ''}</div>
    ${invs.length ? `<table class="lines" style="margin-top:6px"><thead><tr><th>${L('رقم', 'No.')}</th><th>${L('التاريخ', 'Date')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('الدفعة', 'Instalment')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
      ${invs.map(v => `<tr><td class="ltr"><b>${esc(v.inv_no)}</b></td><td class="ltr">${esc(v.inv_date || '')}</td><td class="num">${money(v.amount)}</td><td>${v.term_idx != null && T[v.term_idx] ? `${Number(v.term_idx) + 1}. ${esc(T[v.term_idx].text || '')}` : '—'}</td>
        <td><span class="pill ${PI_ST[v.status]?.[1] || 'gray'}">${esc(PI_ST[v.status]?.[0] || v.status)}</span>${v.note ? ' — ' + esc(v.note) : ''}</td><td>${v.path ? `<span class="link" data-piv="${esc(v.path)}">📎</span>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}`;
  box.after(card);
  $$('[data-piv]', card).forEach(a => a.onclick = () => downloadPath(a.dataset.piv));
  $('#pw-inv')?.remove();   // the old single-invoice button
  if ($('#pt-ed', card)) $('#pt-ed', card).onclick = () => editPayTerms(p);
  if ($('#pi-add', card)) $('#pi-add', card).onclick = () => addPoInvoice(p, T, invs);
}
function editPayTerms(p) {
  const T = JSON.parse(JSON.stringify(p.pay_terms || []));
  const m = modal({ title: `💳 ${L('شروط الدفع', 'Payment terms')} — ${p.po_no}`, body: `<div id="pt-x"></div>`, foot: `<button class="btn green" id="pt-ok">${L('حفظ', 'Save')}</button>` });
  payTermsEditor($('#pt-x', m.el), T);
  $('#pt-ok', m.el).onclick = async () => { const L2 = T.filter(t => nz(t.pct) > 0 || (t.text || '').trim());
    if (L2.length && Math.abs(termsSum(L2) - 100) > 0.01) return toast(L('مجموع النسب لازم يبقى 100%', 'The percentages must total 100%'), true);
    const { error } = await S.sb.from('purchase_orders').update({ pay_terms: L2, payment_terms: L2.map(t => `${fmt(t.pct, 0)}% ${t.text || ''}`.trim()).join(' / ') || p.payment_terms }).eq('id', p.id); if (error) return fail(error);
    m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); openPo(p.id); };
}
function addPoInvoice(p, T, invs) {
  const used = invs.filter(v => v.status !== 'rejected').reduce((a, v) => a + nz(v.amount), 0);
  const m = modal({ title: `🧾 ${L('فاتورة مورد', 'Supplier invoice')} — ${p.po_no} — ${p.supplier_name || ''}`, body: `<div class="form-grid">
      <div class="field"><label>${L('رقم الفاتورة', 'Invoice no.')} *</label><input id="iv-n"></div><div class="field"><label>${L('تاريخ الفاتورة', 'Invoice date')} *</label><input type="date" id="iv-d" value="${today()}"></div>
      ${T.length ? `<div class="field span2"><label>${L('الدفعة من جدول الدفعات', 'Instalment')} *</label><select id="iv-t">${T.map((t, i) => `<option value="${i}">${i + 1}. ${fmt(t.pct, 2)}% — ${esc(t.text || '')} — ${money(nz(p.total) * nz(t.pct) / 100)}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label>${L('المبلغ شامل الضريبة', 'Amount incl. VAT')} *</label><input type="number" step="0.01" id="iv-a"><div class="muted" style="font-size:12px">${L('أمر الشراء', 'PO')}: ${money(p.total)} — ${L('اتفوتر قبل كده', 'invoiced before')}: ${money(used)}</div></div>
      <div class="field"><label>${L('ملف الفاتورة', 'Invoice file')} *</label><input type="file" id="iv-f"></div></div>
      <p class="muted">${L('كل فاتورة بتروح للحسابات تتراجع لوحدها. تقدر تضيف فواتير تانية طول ما أمر الشراء مفتوح.', 'Each invoice goes to accounts for its own review. You can add more while the PO is open.')}</p>`,
    foot: `<button class="btn green" id="iv-ok">${L('إرسال للحسابات', 'Send to accounts')}</button>` });
  const setAmt = () => { const i = $('#iv-t', m.el)?.value; if (i != null && T[i]) $('#iv-a', m.el).value = Math.round(nz(p.total) * nz(T[i].pct)) / 100; };
  $('#iv-t', m.el)?.addEventListener('change', setAmt); setAmt();
  $('#iv-ok', m.el).onclick = async () => {
    const no = $('#iv-n', m.el).value.trim(), d = $('#iv-d', m.el).value, a = Number($('#iv-a', m.el).value), f = $('#iv-f', m.el).files[0], ti = $('#iv-t', m.el)?.value;
    if (!no || !d || !(a > 0)) return toast(L('كمّل بيانات الفاتورة', 'Complete the invoice details'), true); if (!f) return toast(L('ارفع ملف الفاتورة', 'Attach the invoice file'), true);
    if (used + a > nz(p.total) + 1 && !(await confirmBox(L('مجموع الفواتير هيعدّي قيمة أمر الشراء. تكمل؟', 'The invoices will exceed the PO value. Continue?')))) return;
    $('#iv-ok', m.el).disabled = true;
    try { const path = (await attachFiles(p.project_no || 'PO', 'procurement', [f], { kind: 'invoice' }))[0];
      const { error } = await S.sb.from('po_invoices').insert({ po_id: p.id, inv_no: no, inv_date: d, amount: a, path, term_idx: ti == null ? null : Number(ti), status: 'pending', by_name: myName() }); if (error) throw error;
      await S.sb.from('purchase_orders').update({ invoice_status: 'pending', invoice_no: no, invoice_date: d, invoice_amount: a, invoice_path: path, invoice_by_name: myName() }).eq('id', p.id);
      await notify(['accountant', 'dept:accounts'], `🧾 ${p.po_no} ${p.supplier_name || ''}: ${L('فاتورة مورد للمراجعة', 'supplier invoice to review')} ${no} — ${money(a)}`, { project_no: p.project_no, kind: 'vinv', ref: p.id });
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد', 'supplier invoice')} ${no} → ${L('الحسابات', 'accounts')}`);
      m.close(); toast(L('اتبعتت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); openPo(p.id); } catch (e) { fail(e); $('#iv-ok', m.el).disabled = false; } };
}
async function subReview(poId) {
  const { data: p } = await S.sb.from('v_pos').select('*').eq('id', poId).maybeSingle(); if (!p) return;
  const ls = await fetchAll(() => S.sb.from('po_lines').select('*').eq('po_id', poId).eq('sub_status', 'pending'));
  if (!ls.length) return toast(L('مفيش تبديل مستني', 'No substitution waiting'));
  const m = modal({ wide: true, title: `⇄ ${p.po_no} — ${p.pr_no || ''} — ${L('تبديل أصناف', 'Substituted items')}`, body: `<p>${esc(p.supplier_name || '')} — <span class="ltr">${esc(p.project_no || '')}</span> ${esc(pname(p.project_no))}</p>
    <table class="lines"><thead><tr><th>${L('طلب الشراء (الأصلي)', 'Purchase request (original)')}</th><th>${L('أمر الشراء (بعد تعديل المشتريات)', 'Purchase order (after procurement)')}</th><th>${L('اللي اتغير', 'What changed')}</th><th>${L('السبب', 'Reason')}</th><th>${L('طلبه', 'By')}</th><th></th></tr></thead><tbody>
    ${ls.map(l => `<tr><td class="ltr">${esc(l.sub_from || '')}${l.pr_snap?.qty != null ? `<div class="muted num">${fmt(l.pr_snap.qty)} ${esc(l.pr_snap.unit || '')}</div>` : ''}</td><td class="ltr"><b>${esc(l.descr || '')}</b><div class="num">${fmt(l.qty)} ${esc(l.unit || '')}</div></td><td>${poDiffHtml(l)}</td><td>${esc(l.sub_reason || '')}</td><td>${esc(l.sub_by_name || '')}</td>
      <td style="white-space:nowrap"><button class="btn green sm" data-ok="${l.id}">✔ Approve</button> <button class="btn red sm" data-no="${l.id}">✖ Reject</button></td></tr>`).join('')}</tbody></table>`, foot: '' });
  const act = async (id, ok) => { const l = ls.find(x => x.id === id); const note = ok ? '' : await prompt2(L('سبب الرفض / تعليق', 'Reason / comment'), ''); if (!ok && !note) return;
    const patch = ok ? { sub_status: 'approved', sub_note: null, sub_dec_by: myName() } : { sub_status: 'rejected', sub_note: note, sub_dec_by: myName(), descr: l.sub_from, ...(l.pr_snap ? { code: l.pr_snap.code ?? l.code, ...(l.pr_snap.qty != null ? { qty: l.pr_snap.qty } : {}), ...(l.pr_snap.unit ? { unit: l.pr_snap.unit } : {}) } : {}) };
    const { error } = await S.sb.from('po_lines').update(patch).eq('id', id); if (error) return fail(error);
    await logEvent({ pcode: p.project_no }, 'note', `⇄ ${p.po_no}: ${l.sub_from} → ${l.descr} — ${ok ? L('موافقة مدير المشروع', 'approved by the PM') : L('رفض مدير المشروع', 'rejected by the PM') + ': ' + note} (${myName()})`);
    await notify(['procurement', 'dept:procurement'], `⇄ ${p.po_no}: ${l.sub_from} → ${l.descr} — ${ok ? '✔ ' + L('مدير المشروع وافق', 'PM approved') : '✖ ' + L('مدير المشروع رفض — رجع للصنف الأصلي أو دوّر على بديل تاني', 'PM rejected — back to the original or find another substitute') + ': ' + note}`, { project_no: p.project_no, kind: 'po', ref: p.id });
    const left = (await fetchAll(() => S.sb.from('po_lines').select('id').eq('po_id', poId).eq('sub_status', 'pending'))).length;
    if (!left) { const st = await poStep(p); if (st.k === 'proc') await poNotifyApprover(p, 'proc', st.net); }
    m.close(); toast('✔'); refreshInbox(); if (left) subReview(poId); };
  $$('[data-ok]', m.el).forEach(b => b.onclick = () => act(Number(b.dataset.ok), true)); $$('[data-no]', m.el).forEach(b => b.onclick = () => act(Number(b.dataset.no), false));
}
const PRL = {};
let PRL_N = 0;
{ const base = prForm;
  prForm = function (h, lines) {
    const m = base(h, lines); if (!m?.el) return m;
    if (h.project_no) { const s = $('#pf-p', m.el); if (s) { s.disabled = true; s.title = L('من المكان اللي فاتح منه', 'from where you opened it'); } }
    if (h.dept) { const s = $('#pf-dept', m.el); if (s) { s.value = h.dept; s.disabled = true; } }
    if (h.category === 'fasteners' && !(lines || []).length) {
      $('.pr-lines', m.el)?.closest('.tbl-wrap')?.insertAdjacentHTML('beforebegin', `<div style="margin:6px 0"><button class="btn green sm" type="button" id="pf-bl">🔩 ${L('استخدم البولت ليست للمشروع', 'Use the project bolt list')}</button> <span class="muted" id="pf-bls"></span></div>`);
      $('#pf-bl', m.el).onclick = async () => { const pno = $('#pf-p', m.el).value; if (!pno) return toast(L('اختار المشروع الأول', 'Choose the project first'), true);
        const jobs = await fetchAll(() => S.sb.from('eng_jobs').select('id,phase,rev,status').eq('project_no', pno).eq('stage', 'detailing').in('status', DET_OK)).catch(() => []);
        if (!jobs.length) return toast(L('البولت ليست بتتاح بعد موافقة مدير الديتيلنج (Release)', 'The bolt list is available after the detailing manager releases the job'), true);
        const bolts = await fetchAll(() => S.sb.from('fab_items').select('mark,description,qty,job_id').in('job_id', jobs.map(j => j.id)).eq('kind', 'bolt')).catch(() => []);
        if (!bolts.length) return toast(L('مفيش بولت ليست مرفوعة على المشروع', 'No bolt list uploaded for this project'), true);
        const rows = bolts.map(b => boltToFast(`${b.mark} ${b.description || ''}`.trim(), nz(b.qty)));
        m.close(); prStockLoad(); prForm({ ...h, project_no: pno, note: [h.note, `Bolt list — ${pno} (${jobs.map(j => 'Ph' + (j.phase || 1) + ' Rev' + revS(j.rev)).join(', ')})`].filter(Boolean).join(' — ') }, rows); };
    }
    return m;
  }; }
{ const base = paintPR; paintPR = async function (dept, pno) { await base(dept, pno); const { body } = lastModal(); if (!body || !$('#pp-a', body)) return;
    const [sys, lib] = await Promise.all([fetchAll(() => S.sb.from('paint_systems').select('*').order('name')).catch(() => []), fetchAll(() => S.sb.from('paint_library').select('*')).catch(() => [])]);
    const a = $('#pp-a', body); a.closest('.field').insertAdjacentHTML('afterend', `<div class="field"><label>Paint system</label><select id="pp-sys"><option value="">—</option>${sys.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>`);
    a.closest('.field').querySelector('label').insertAdjacentHTML('beforeend', ` <span class="muted" style="font-size:11px">(${L('تقدر تعدّلها', 'editable')})</span>`);
    if (!nz(a.value)) a.insertAdjacentHTML('afterend', `<div class="muted" style="font-size:12px;color:#b45309">⚠ ${L('المساحة صفر — الأسمبلي ليست المرفوعة مفيهاش عمود Area مقروء. اكتبها بإيدك أو ارفع الأسمبلي ليست تاني.', 'Area is zero — the uploaded assembly list has no readable Area column. Type it or re-upload the list.')}</div>`);
    $('#pp-sys', body).onchange = () => { const s = sys.find(x => x.id === Number($('#pp-sys', body).value)); if (!s) return;
      Object.keys(COATS).forEach(k => { const c = (s.coats || []).find(x => x.coat === k), on = $(`[data-on="${k}"]`, body); if (on) on.checked = !!c;
        if (c) { const sel = $(`[data-pk="${k}"]`, body); sel.value = c.paint_id; const p = lib.find(x => x.id === c.paint_id);
          const rate = p ? (c.dft_um && p.solids_pct ? Math.round(10 * p.solids_pct / c.dft_um * 100) / 100 : p.rate_m2_l) : ''; $(`[data-rt="${k}"]`, body).value = rate; $(`[data-ws="${k}"]`, body).value = p ? nz(p.waste_pct) * 100 : 30; } });
      a.dispatchEvent(new Event('input')); }; }; }
async function boltSupply(pno, bolts) {   // per bolt line: not requested / PR / PO / received at the factory (qty)
  const [prl, mv] = await Promise.all([fetchAll(() => S.sb.from('pr_lines').select('id,code,pr_no,pr_id,ordered').eq('project_no', pno).eq('category', 'fasteners')).catch(() => []),
    fetchAll(() => S.sb.from('movements').select('code,qty_in').eq('project_no', pno).gt('qty_in', 0)).catch(() => [])]);
  const pol = prl.length ? await fetchAll(() => S.sb.from('po_lines').select('pr_line_id,po_id,purchase_orders!inner(po_no,status)').in('pr_line_id', prl.map(l => l.id))).catch(() => []) : [];
  return bolts.map(b => { const f = boltToFast(`${b.mark} ${b.description || ''}`.trim(), nz(b.qty)), code = fastCode(f);
    const pl = prl.filter(l => l.code && l.code === code), rec = mv.filter(x => x.code && x.code === code).reduce((a, x) => a + nz(x.qty_in), 0), po = pol.find(x => pl.some(l => l.id === x.pr_line_id));
    const st = rec > 0 ? ['rec', `✔ ${L('اتوردت المصنع', 'At the factory')} ${fmt(rec)}`, 'in'] : po ? ['po', `PO ${po.purchase_orders?.po_no || ''}`, 'ret'] : pl.length ? ['pr', `PR ${pl[0].pr_no}`, 'ret'] : ['none', L('لسه مااتطلبتش', 'Not requested yet'), 'out'];
    return { ...b, code, rec, st }; });
}
PR_COLS.subcontract = [['item', 'Scope of work'], ['spec', 'Details'], ['unit', 'Unit', ['LS', 'm2', 'm', 't', 'day', 'pcs']], ['qty', 'Qty'], ['note', 'Note']];

// ── from r13.js ──
{ const base = prCalc; prCalc = function (cat, l, P = {}, sub) {
    const free = cat === 'subcontract' || (!['fasteners', 'plates', 'hot_rolled', 'sheeting'].includes(cat) && (PR_COLS[cat] || []).some(c => c[0] === 'item'));
    if (free) return { code: '', descr: [l.item, l.spec].filter(Boolean).join(' — '), unit_wt: null };
    return base(cat, l, P, sub); }; }

// 2.26 (N33): the fields procurement changed against the PR line, highlighted, with the weight difference
function poDiffHtml(l) { const o = l.pr_snap; if (!o) return `<span class="muted">${esc(l.sub_from || '')} → ${esc(l.descr || '')}</span>`;
  const F = [['descr', L('الوصف', 'Description')], ['code', L('الكود', 'Code')], ['type', L('النوع', 'Type')], ['grade', L('الرتبة', 'Grade')], ['thk', L('التخانة', 'Thk')], ['size', L('المقاس', 'Size')], ['length', L('الطول', 'Length')], ['qty', L('الكمية', 'Qty')], ['unit', L('الوحدة', 'Unit')]];
  const sv = v => v == null || v === '' ? '—' : String(v), rows = F.filter(([k]) => o[k] !== undefined && sv(o[k]).toLowerCase() !== sv(l[k]).toLowerCase());
  const kg = (q, w) => nz(q) * nz(w), dw = l.unit_wt || o.unit_wt ? kg(l.qty, l.unit_wt) - kg(o.qty, o.unit_wt) : 0;
  return (rows.map(([k, t]) => `<div>${t}: <span class="ltr">${esc(sv(o[k]))}</span> → <b class="ltr" style="background:#fef3c7;padding:0 4px;border-radius:4px">${esc(sv(l[k]))}</b></div>`).join('') || `<span class="muted">${L('مفيش فرق في البيانات', 'No data difference')}</span>`)
    + (Math.abs(dw) > 0.05 ? `<div class="${dw > 0 ? 'neg' : ''}">${L('فرق الوزن', 'Weight diff')}: <b class="num">${dw > 0 ? '+' : ''}${fmt(dw, 1)} kg</b></div>` : ''); }
