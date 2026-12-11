/* RAFCO ERP — purchase requests from RAFCO's 5 sheet templates (Fasteners, Steel Plates, Hot Rolled, Consumables, Sheeting),
   Tekla sheeting import, PR → PO with supplier + prices only, PDF / Excel on the RAFCO letterhead, payment terms. */
'use strict';

// ---------------- printing on the RAFCO letterhead ----------------
var printDoc;   // replaced later — see the newer version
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

// Fasteners sheet formulas (PR!L, PR!M)
// fastener weight per piece (kg) — automatic, from the standard proportions (ISO 4014/4032/7089), steel 7.85 g/cm³
// sheeting: weights per m² and codes

// one PR line → code / description / unit weight (same formulas as the sheets)
// replaced later — see the newer version
// the editable columns of each sheet
const SH_PROPS = {
  metal_deck: [['profile', L('البروفايل', 'Profile')], ['thk', L('التخانة mm', 'Thickness mm'), ['0.5', '0.6', '0.7', '0.8', '0.9', '1.0', '1.2']], ['width_mm', L('عرض التغطية mm', 'Cover width mm')], ['grade', L('الرتبة', 'Grade'), ['G300', 'G350', 'G550', 'S280GD', 'S350GD']], ['coating', L('الطلاء', 'Coating'), ['Galvanized Z275', 'Galvanized Z180', 'Galvalume AZ150', 'Pre-painted']]],
  corrugated: [['profile', L('البروفايل', 'Profile')], ['thk', L('التخانة mm', 'Thickness mm'), ['0.3', '0.4', '0.5', '0.6', '0.7']], ['width_mm', L('عرض التغطية mm', 'Cover width mm')], ['coating', L('الطلاء', 'Coating'), ['Pre-painted', 'Galvanized', 'Galvalume']], ['ral', L('اللون (RAL)', 'Colour (RAL)'), ['9003', '9002', '9010', '9006', '9007', '7035', '5012']]],
  sandwich: [['use', L('الاستخدام', 'Use'), ['Roof', 'Wall']], ['core_mm', L('سماكة الساندويتش mm', 'Panel thickness mm'), ['50', '75', '100', '120', '150']], ['core', L('العزل', 'Core'), ['PIR', 'PUR', 'Rockwool', 'EPS']],
    ['skin_out', L('الصاج الخارجي mm', 'Outer skin mm'), ['0.3', '0.4', '0.5', '0.6', '0.7']], ['skin_in', L('الصاج الداخلي mm', 'Inner skin mm'), ['0.3', '0.4', '0.5', '0.6']], ['ral', L('اللون (RAL)', 'Colour (RAL)'), ['9003', '9002', '9010', '9006', '9007', '7035']], ['width_mm', L('العرض mm', 'Width mm')]] };

// ---------------- chooser (design / detailing heads, engineers, store…) ----------------
var prChooser;   // replaced later — see the newer version

// ---------------- the PR form (same columns as the Excel sheet) ----------------
// replaced later — see the newer version

// ---------------- Tekla "Assembly List" → sheeting PRs (sandwich roof / wall, metal deck, corrugated) + fasteners ----------------
// "BOLT M20X60" → fasteners line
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
      ${proc && ['submitted', 'partial'].includes(pr.status) ? `<button class="btn ghost" id="pr-of">📊 ${L('عروض الموردين', 'Supplier offers')}</button><button class="btn green" id="pr-po">➜ ${L('تحويل لأمر شراء', 'Convert to purchase order')}</button><button class="btn red" id="pr-x">${L('إلغاء الطلب', 'Cancel PR')}</button>` : ''}` });
  $$('[data-po]', m.el).forEach(a => a.onclick = () => { m.close(); openPo(Number(a.dataset.po)); });
  $('#pr-pdf', m.el).onclick = () => prPdf(pr, lines.map(l => ({ ...l, store_qty: l.store_qty || 0 })));
  $('#pr-xl', m.el).onclick = () => prXlsx(pr, lines);
  if ($('#pr-po', m.el)) $('#pr-po', m.el).onclick = () => { m.close(); prToPo(pr, lines, stock); };
  if ($('#pr-of', m.el)) $('#pr-of', m.el).onclick = () => { m.close(); offersModal(pr, lines).catch(fail); };
  if ($('#pr-x', m.el)) $('#pr-x', m.el).onclick = async () => { if (!(await confirmBox(L('إلغاء طلب الشراء؟', 'Cancel the purchase request?')))) return; await S.sb.from('purchase_requests').update({ status: 'cancelled' }).eq('id', pr.id); m.close(); go(S.page); };
}
var prToPo;   // replaced later — see the newer version

// ---------------- PO on the letterhead with supplier + procurement-manager signatures ----------------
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
