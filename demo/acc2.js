/* RAFCO ERP — accounting additions (notes 6, 8): partner national address, tax invoice in RAFCO's layout with the ZATCA QR,
   customer / vendor accounts and statements, payment sheets approved by the CEO. */
'use strict';
let COMPANY = null;
async function companyInfo() {
  if (COMPANY) return COMPANY;
  const { data } = await S.sb.from('app_settings').select('value').eq('key', 'company').maybeSingle();
  COMPANY = Object.assign({ name_en: 'RAFCO FACTORY FOR METAL INDUSTRIES', name_ar: 'شركة مصنع رافكو للصناعات المعدنية', addr_en: 'Dammam - Granada District, Al Mazari Street, P.O. Box 33052',
    addr_ar: 'الدمام - حي غرناطه شارع المزارع ص.ب 33052', vat: '311388022500003', cr: '2050078414', mobile: '00966581815500' }, data?.value || {});
  return COMPANY;
}
// ZATCA phase-1 QR: TLV (seller, VAT no., time stamp, total with VAT, VAT) → base64
function zatcaQr(mv, co = COMPANY || {}) {
  const enc = new TextEncoder(), parts = [co.name_ar || co.name_en || 'RAFCO', co.vat || '', mv.issued_at || new Date().toISOString(), nz(mv.amount_total).toFixed(2), nz(mv.amount_tax).toFixed(2)];
  const bytes = []; parts.forEach((v, i) => { const b = enc.encode(String(v)); bytes.push(i + 1, b.length, ...b); });
  let s = ''; bytes.forEach(b => { s += String.fromCharCode(b); }); return btoa(s);
}
const qrSvg = (txt, cell = 3) => { try { const q = qrcode(0, 'M'); q.addData(txt); q.make(); return q.createSvgTag({ cellSize: cell, margin: 2, scalable: false }); } catch (e) { return ''; } };
// amount in Arabic words: "فقط ثلاثون ألف ريال سعودي و ست هللات لا غير"
function arWords(n) {
  n = Math.floor(n); if (!n) return 'صفر';
  const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'], teens = ['عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'], hund = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
  const g3 = x => { const h = Math.floor(x / 100), r = x % 100, o = []; if (h) o.push(hund[h]);
    if (r) o.push(r < 10 ? ones[r] : r < 20 ? teens[r - 10] : (r % 10 ? ones[r % 10] + ' و ' : '') + tens[Math.floor(r / 10)]); return o.join(' و '); };
  const sc = [['', '', '', ''], ['ألف', 'ألفان', 'آلاف', 'ألف'], ['مليون', 'مليونان', 'ملايين', 'مليون'], ['مليار', 'ملياران', 'مليارات', 'مليار']], out = [];
  for (let i = 3; i >= 0; i--) { const v = Math.floor(n / 1000 ** i) % 1000; if (!v) continue; const s = sc[i];
    out.push(!i ? g3(v) : v === 1 ? s[0] : v === 2 ? s[1] : v <= 10 ? g3(v) + ' ' + s[2] : g3(v) + ' ' + s[3]); }
  return out.join(' و ');
}
function amountWordsAr(v) {
  const r = Math.floor(v + 1e-9), h = Math.round((v - r) * 100);
  const hw = !h ? '' : h === 1 ? 'هللة واحدة' : h === 2 ? 'هللتان' : h <= 10 ? arWords(h) + ' هللات' : arWords(h) + ' هللة';
  return `فقط ${arWords(r)} ريال سعودي${hw ? ' و ' + hw : ''} لا غير`;
}

// ---------------- tax invoice (layout of RAFCO's current invoices) ----------------
async function printTaxInvoice(mv) {
  const co = await companyInfo(); if (!ACC.partners.length) await accLoad();
  const pt = ACC.partners.find(p => p.id === mv.partner_id) || {}, e = v => esc(v ?? ''), n2 = v => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const qr = mv.qr || zatcaQr({ ...mv, issued_at: mv.issued_at || mv.created_at }, co), due = nz(mv.amount_total) - nz(mv.retention) - nz(mv.advance) - nz(mv.deferred);
  const lines = (mv.lines || []).filter(l => nz(l.qty) || nz(l.price));
  await printDoc(`<div class="tinv">
    <div class="ti-h"><div class="en"><b>${e(co.name_en)}</b><br>${e(co.addr_en)}<br>VAT No ${e(co.vat)}<br>C.R ${e(co.cr)}<br>mobil ${e(co.mobile)}</div>
      <div class="lg"><img src="logo.png"></div><div class="ar"><b>${e(co.name_ar)}</b><br>${e(co.addr_ar)}<br>الرقم الضريبي ${e(co.vat)}<br>السجل التجاري ${e(co.cr)}<br>جوال ${e(co.mobile)}</div></div>
    <div class="ti-title">Tax Invoice &nbsp; فاتورة ضريبية</div>
    <table class="ti-box"><tr><td class="k">VATNoCust</td><td>${e(pt.vat_no)}</td><td class="k ar">الرقم الضريبي للعميل</td><td class="k">Issue Date</td><td>${e(mv.move_date)}</td><td class="k ar">تاريخ الاصدار</td></tr>
      <tr><td class="k">C.R</td><td>${e(pt.cr_no)}</td><td class="k ar">السجل التجاري</td><td class="k">Invoice NO</td><td><b>${e(mv.name)}</b></td><td class="k ar">رقم الفاتورة</td></tr>
      <tr><td class="k ar">فاتورة توريد</td><td>${e(mv.supply_ref)}</td><td class="k ar">امر الشراء ${e(mv.po_ref)}</td><td class="k">Date Due</td><td>${e(mv.due_date)}</td><td class="k ar">تاريخ الاستحقاق</td></tr></table>
    <table class="ti-box cust"><tr><td class="k">Customer</td><td colspan="4" class="ar"><b>${e(pt.name_ar || pt.name)}</b>${pt.name_ar && pt.name ? ' — ' + e(pt.name) : ''}</td><td class="k ar">اسم العميل</td></tr>
      <tr><td class="k ar">العنوان:</td><td>${e(pt.city || pt.address)}</td><td class="k ar">الشارع:</td><td>${e(pt.street)}</td><td class="k ar">المدينة:</td><td>${e(pt.city)}</td></tr>
      <tr><td class="k ar">الوحدة:</td><td>${e(pt.unit_no)}</td><td class="k ar">الحي:</td><td>${e(pt.district)}</td><td class="k ar">المبنى:</td><td>${e(pt.building_no)}</td></tr>
      <tr><td class="k ar">الرقم الاضافي:</td><td>${e(pt.additional_no)}</td><td></td><td></td><td class="k ar">الرمز البريدي:</td><td>${e(pt.postal_code)}</td></tr></table>
    <table class="ti-items"><thead><tr><th>الرقم<br>SL</th><th>رقم الصنف<br>No</th><th>البيــــــان<br>DESCRIPTION</th><th>سعر الوحدة<br>Price</th><th>الكمية<br>Qty</th><th>الضريبة<br>VAT</th><th>القيمة الاجمالي<br>TOTAL</th></tr></thead><tbody>
      ${lines.map((l, i) => { const a = nz(l.qty) * nz(l.price), t = a * nz(l.tax) / 100; return `<tr><td>${i + 1}</td><td>${e(l.code || '')}</td><td class="d">${e(l.label)}</td><td>${n2(l.price)}</td><td>${fmt(l.qty)}</td><td>${n2(t)}</td><td>${n2(a + t)}</td></tr>`; }).join('')}</tbody></table>
    <table class="ti-sum"><tr><td class="v">${n2(mv.amount_untaxed)}</td><td class="k">Total VAT.Excl</td><td class="k ar">المجموع قبل الضريبة</td></tr>
      <tr><td class="v">${n2(mv.retention)}</td><td></td><td class="k ar">ضمان الاعمال</td></tr><tr><td class="v">${n2(mv.deferred)}</td><td></td><td class="k ar">دفعات مؤجله</td></tr>
      <tr><td class="v">${n2(mv.advance)}</td><td></td><td class="k ar">دفعات مقدمه</td></tr><tr><td class="v">${n2(mv.amount_tax)}</td><td class="k">VAT ( %15 )</td><td class="k ar">ضريبة القيمة المضافة</td></tr>
      <tr class="tot"><td class="v">${n2(due)} <span class="words">${e(amountWordsAr(due))}</span></td><td class="k">Balance Due</td><td class="k ar">الاجمالي النهائي</td></tr></table>
    <div class="ti-qr">${qrSvg(qr, 3)}</div>
    <div class="ti-sign"><div>دفعات مقدمة<br><b>Received By</b></div><div>توقيع البائع<br><b>Saler Signture</b></div></div></div>`, `${mv.name} - ${String(pt.name || pt.name_ar || '').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`, { lh: false, cls: 'inv' });
}

// ---------------- partner card with the national address ----------------
editPartner = function (p) {
  const f = (k, lb, sp) => `<div class="field ${sp ? 'span2' : ''}"><label>${lb}</label><input id="pp-${k}" value="${esc(p?.[k] ?? '')}"></div>`;
  const m = modal({ wide: true, title: p ? p.name : L('شريك جديد', 'New partner'), body: `<div class="form-grid">${f('name', L('الاسم (English)', 'Name (English)'), 1)}${f('name_ar', L('الاسم بالعربي', 'Name (Arabic)'), 1)}
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="pp-kind"><option value="customer">${L('عميل', 'Customer')}</option><option value="vendor" ${p?.kind === 'vendor' ? 'selected' : ''}>${L('مورد', 'Vendor')}</option><option value="both" ${p?.kind === 'both' ? 'selected' : ''}>${L('الاتنين', 'Both')}</option></select></div>
      ${f('vat_no', L('الرقم الضريبي', 'VAT No.'))}${f('cr_no', L('السجل التجاري', 'C.R'))}${f('phone', L('التليفون', 'Phone'))}${f('email', 'Email')}${f('payment_days', L('مدة السداد (يوم)', 'Payment days'))}</div>
    <h3 class="sec">${L('العنوان الوطني (مطلوب في الفاتورة الضريبية)', 'National address (needed on the tax invoice)')}</h3><div class="form-grid">
      ${f('street', L('الشارع', 'Street'))}${f('district', L('الحي', 'District'))}${f('city', L('المدينة', 'City'))}${f('building_no', L('رقم المبنى', 'Building no.'))}${f('postal_code', L('الرمز البريدي', 'Postal code'))}${f('additional_no', L('الرقم الإضافي', 'Additional no.'))}${f('unit_no', L('الوحدة', 'Unit'))}${f('address', L('عنوان إضافي', 'Other address'), 1)}</div>`,
    foot: `<button class="btn green" id="pp-ok">${L('حفظ', 'Save')}</button>` });
  $('#pp-ok', m.el).onclick = async () => {
    const row = {}; ['name', 'name_ar', 'vat_no', 'cr_no', 'phone', 'email', 'street', 'district', 'city', 'building_no', 'postal_code', 'additional_no', 'unit_no', 'address'].forEach(k => { row[k] = $('#pp-' + k, m.el).value.trim() || null; });
    row.kind = $('#pp-kind', m.el).value; row.payment_days = $('#pp-payment_days', m.el).value ? Number($('#pp-payment_days', m.el).value) : null;
    if (!row.name) return toast(L('الاسم مطلوب', 'Name is required'), true);
    if (row.vat_no && !/^3\d{13}3$/.test(row.vat_no)) toast(L('تنبيه: الرقم الضريبي السعودي 15 رقم يبدأ وينتهي بـ 3', 'Note: a Saudi VAT number is 15 digits starting and ending with 3'), true);
    const { error } = p ? await S.sb.from('acc_partners').update(row).eq('id', p.id) : await S.sb.from('acc_partners').insert(row); if (error) return fail(error); m.close(); await accLoad(); go(S.page);
  };
};

// ---------------- customer & vendor accounts + statements ----------------
async function partnerData() {
  await accLoad();
  const [ls, mvs] = await Promise.all([fetchAll(() => S.sb.from('acc_lines').select('*')), fetchAll(() => S.sb.from('acc_moves').select('*').eq('state', 'posted'))]);
  return { ls, mvs };
}
async function pageAccounts(kind) {
  const sale = kind === 'customer', { ls, mvs } = await partnerData();
  const arAcc = accBy(sale ? '102100' : '201100')?.id, retAcc = accBy('102200')?.id;
  let pos = []; if (!sale) pos = await fetchAll(() => S.sb.from('v_pos').select('*').in('status', ['approved', 'sent', 'closed'])).catch(() => []);
  const parts = ACC.partners.filter(p => p.kind === kind || p.kind === 'both');
  const rows = parts.map(p => { const L1 = ls.filter(l => l.partner_id === p.id), bal = L1.filter(l => l.account_id === arAcc).reduce((a, l) => a + (sale ? 1 : -1) * (nz(l.debit) - nz(l.credit)), 0);
    const open = mvs.filter(m => m.partner_id === p.id && m.move_type === (sale ? 'out_invoice' : 'in_invoice') && resid(m) > 0.01);
    const over = open.filter(m => m.due_date && m.due_date < today()).reduce((a, m) => a + resid(m), 0), soon = open.filter(m => m.due_date && m.due_date >= today() && daysTo(m.due_date) <= 30).reduce((a, m) => a + resid(m), 0);
    const inv = mvs.filter(m => m.partner_id === p.id && m.move_type === (sale ? 'out_invoice' : 'in_invoice')).reduce((a, m) => a + nz(m.amount_total), 0);
    const ret = sale ? L1.filter(l => l.account_id === retAcc).reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0) : 0;
    const pp = pos.filter(x => x.supplier_id && x.supplier_id === p.supplier_id), poTot = pp.reduce((a, x) => a + nz(x.total), 0);
    const billed = mvs.filter(m => m.partner_id === p.id && m.move_type === 'in_invoice' && m.po_id).reduce((a, m) => a + nz(m.amount_total), 0);
    return { p, name: p.name, bal, over, soon, inv, ret, poTot, notBilled: Math.max(0, poTot - billed), terms: [...new Set(pp.map(x => x.payment_terms).filter(Boolean))].join(' / ') }; })
    .filter(r => r.bal || r.inv || r.poTot || r.ret);
  $('#page').innerHTML = `<div class="page-head"><h1>${sale ? L('حسابات العملاء', 'Customer accounts') : L('حسابات الموردين', 'Vendor accounts')}</h1><div class="grow"></div>
      <button class="btn ghost" id="pa-all">${L('كل العملاء والموردين', 'All partners')}</button></div>
    <div class="kpis"><div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.bal, 0))}</div><div class="l">${sale ? L('إجمالي المستحق من العملاء', 'Total receivable') : L('إجمالي المستحق للموردين', 'Total payable')}</div></div>
      <div class="kpi"><div class="v num neg">${money(rows.reduce((a, r) => a + r.over, 0))}</div><div class="l">${L('متأخر عن الاستحقاق', 'Overdue')}</div></div>
      <div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.soon, 0))}</div><div class="l">${L('مستحق خلال 30 يوم', 'Due within 30 days')}</div></div>
      ${sale ? `<div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.ret, 0))}</div><div class="l">${L('ضمان أعمال محتجز', 'Retention held')}</div></div>` : `<div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.notBilled, 0))}</div><div class="l">${L('أوامر شراء لسه ما اتفوترتش', 'PO value not yet billed')}</div></div>`}</div>
    <div id="pa-g"></div>`;
  grid($('#pa-g'), { rows, footer: true, onRow: r => partnerStatement(r.p, kind), cols: [{ key: 'name', label: sale ? L('العميل', 'Customer') : L('المورد', 'Vendor'), f: r => `<b>${esc(r.name)}</b>` },
    { key: 'inv', label: L('إجمالي الفواتير', 'Invoiced'), num: true, sum: true }, ...(sale ? [{ key: 'ret', label: L('ضمان أعمال', 'Retention'), num: true, sum: true }] : [{ key: 'poTot', label: L('أوامر الشراء', 'POs'), num: true, sum: true }, { key: 'terms', label: L('شروط الدفع', 'Terms') }]),
    { key: 'bal', label: L('الرصيد المستحق', 'Balance due'), num: true, sum: true, f: r => `<b class="num">${money(r.bal)}</b>` }, { key: 'over', label: L('متأخر', 'Overdue'), num: true, sum: true, f: r => r.over ? `<b class="num neg">${money(r.over)}</b>` : '' },
    { key: 'soon', label: L('خلال 30 يوم', 'Next 30 days'), num: true, sum: true }] });
  $('#pa-all').onclick = () => go('acc_partners');
}
async function partnerStatement(p, kind) {
  const sale = kind === 'customer', { ls, mvs } = await partnerData(), acc = accBy(sale ? '102100' : '201100')?.id;
  const mvName = Object.fromEntries(mvs.map(m => [m.id, m])); let run = 0;
  const L1 = ls.filter(l => l.partner_id === p.id && l.account_id === acc).sort((a, b) => String(a.line_date).localeCompare(b.line_date) || a.id - b.id)
    .map(l => { const v = (sale ? 1 : -1) * (nz(l.debit) - nz(l.credit)); run += v; const m = mvName[l.move_id] || {}; return { ...l, doc: m.name || '', type: MT[m.move_type] || '', ref: m.ref || l.label || '', due: m.due_date || '', dr: sale ? nz(l.debit) : nz(l.credit), cr: sale ? nz(l.credit) : nz(l.debit), run }; });
  const open = mvs.filter(m => m.partner_id === p.id && m.move_type === (sale ? 'out_invoice' : 'in_invoice') && resid(m) > 0.01);
  let pos = []; if (!sale && p.supplier_id) pos = await fetchAll(() => S.sb.from('v_pos').select('*').eq('supplier_id', p.supplier_id).neq('status', 'cancelled').order('id', { ascending: false })).catch(() => []);
  const m = modal({ wide: true, title: `${L('كشف حساب', 'Statement')} — ${p.name}`, body: `
    <div class="kpis"><div class="kpi"><div class="v num">${money(run)}</div><div class="l">${L('الرصيد', 'Balance')}</div></div>
      <div class="kpi"><div class="v num neg">${money(open.filter(x => x.due_date && x.due_date < today()).reduce((a, x) => a + resid(x), 0))}</div><div class="l">${L('متأخر', 'Overdue')}</div></div>
      <div class="kpi"><div class="v num">${open.length}</div><div class="l">${L('فواتير مفتوحة', 'Open invoices')}</div></div></div>
    <h3 class="sec">${L('الحركات', 'Movements')}</h3><div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('التاريخ', 'Date')}</th><th>${L('المستند', 'Document')}</th><th>${L('النوع', 'Type')}</th><th>${L('البيان', 'Ref')}</th><th>${L('الاستحقاق', 'Due')}</th><th>${sale ? L('مدين', 'Debit') : L('علينا', 'Owed')}</th><th>${sale ? L('دائن', 'Credit') : L('مدفوع', 'Paid')}</th><th>${L('الرصيد', 'Balance')}</th></tr></thead><tbody>
      ${L1.map(r => `<tr><td class="num">${esc(r.line_date)}</td><td class="ltr">${esc(r.doc)}</td><td>${esc(r.type)}</td><td>${esc(r.ref)}</td><td class="num ${r.due && r.due < today() ? 'neg' : ''}">${esc(r.due)}</td><td class="num">${r.dr ? money(r.dr) : ''}</td><td class="num">${r.cr ? money(r.cr) : ''}</td><td class="num"><b>${money(r.run)}</b></td></tr>`).join('') || `<tr><td colspan="8" class="empty">—</td></tr>`}</tbody></table></div>
    ${pos.length ? `<h3 class="sec">${L('أوامر الشراء وشروط الدفع', 'Purchase orders & payment terms')}</h3><table class="grid"><thead><tr><th>PO</th><th>${L('التاريخ', 'Date')}</th><th>${L('المشروع', 'Project')}</th><th>${L('القيمة', 'Value')}</th><th>${L('الديو', 'Due')}</th><th>${L('التوريد', 'Delivery')}</th></tr></thead><tbody>
      ${pos.map(x => `<tr><td class="ltr">${esc(x.po_no)}</td><td class="num">${esc(x.po_date)}</td><td class="ltr">${esc(x.project_no || '')}</td><td class="num">${money(x.total)}</td><td><b>${esc(x.payment_terms || '—')}</b></td><td>${esc(x.delivery_status || '')}</td></tr>`).join('')}</tbody></table>` : ''}`,
    foot: `<button class="btn ghost" id="st-pdf">🖨 PDF</button>` });
  $('#st-pdf', m.el).onclick = () => printDoc(`<h2 class="doc-t">STATEMENT OF ACCOUNT — كشف حساب</h2><p><b>${esc(p.name)}</b>${p.vat_no ? ' — VAT ' + esc(p.vat_no) : ''} — ${esc(today())}</p>
    <table class="qt"><thead><tr><th>Date</th><th>Document</th><th>Ref</th><th>Due</th><th>${sale ? 'Debit' : 'Owed'}</th><th>${sale ? 'Credit' : 'Paid'}</th><th>Balance</th></tr></thead><tbody>
    ${L1.map(r => `<tr><td>${esc(r.line_date)}</td><td>${esc(r.doc)}</td><td>${esc(r.ref)}</td><td>${esc(r.due)}</td><td class="r">${r.dr ? money(r.dr) : ''}</td><td class="r">${r.cr ? money(r.cr) : ''}</td><td class="r">${money(r.run)}</td></tr>`).join('')}</tbody>
    <tfoot><tr class="tot"><td colspan="6" class="r">BALANCE (SAR)</td><td class="r">${money(run)}</td></tr></tfoot></table>`, `Statement ${p.name}.pdf`);
}

// ---------------- payment sheets: accountant → CEO approves / rejects each line → payments ----------------
const PS_ST = { draft: L('مسودة', 'Draft'), submitted: L('عند المدير للاعتماد', 'With the CEO for approval'), approved: L('معتمد', 'Approved'), partial: L('معتمد جزئياً', 'Partly approved'), rejected: L('مرفوض', 'Rejected'), paid: L('اتصرف', 'Paid') };
const PS_CLS = { draft: 'gray', submitted: 'ret', approved: 'in', partial: 'ret', rejected: 'out', paid: 'gray' };
async function pagePaySheets() {
  await accLoad();
  const shs = await fetchAll(() => S.sb.from('payment_sheets').select('*').order('id', { ascending: false }));
  const ls = await fetchAll(() => S.sb.from('payment_sheet_lines').select('sheet_id,amount,approved_amount,decision'));
  const tot = id => ls.filter(l => l.sheet_id === id).reduce((a, l) => a + nz(l.amount), 0), ap = id => ls.filter(l => l.sheet_id === id && l.decision === 'approved').reduce((a, l) => a + nz(l.approved_amount ?? l.amount), 0);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('البيمنت شيت (طلبات الصرف)', 'Payment sheets')}</h1><div class="grow"></div>${can.acc() ? `<button class="btn green" id="ps-new">+ ${L('بيمنت شيت', 'Payment sheet')}</button>` : ''}</div><div id="ps-g"></div>`;
  grid($('#ps-g'), { rows: shs, footer: true, onRow: s => openPaySheet(s.id), cols: [{ key: 'ps_no', label: L('الرقم', 'No.'), f: s => `<b class="ltr">${esc(s.ps_no || '#' + s.id)}</b>` }, { key: 'sheet_date', label: L('التاريخ', 'Date') },
    { key: 'created_by_name', label: L('أعدّه', 'Prepared by') }, { key: 't', label: L('المطلوب', 'Requested'), num: true, sum: true, v: s => tot(s.id) }, { key: 'a', label: L('المعتمد', 'Approved'), num: true, sum: true, v: s => ap(s.id) },
    { key: 'status', label: L('الحالة', 'Status'), f: s => `<span class="pill ${PS_CLS[s.status]}">${esc(PS_ST[s.status])}</span>` }, { key: 'decided_by_name', label: L('قرار', 'Decided by') }] });
  if ($('#ps-new')) $('#ps-new').onclick = async () => { const { count } = await S.sb.from('payment_sheets').select('id', { count: 'exact', head: true });
    const { data, error } = await S.sb.from('payment_sheets').insert({ ps_no: `PS-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(3, '0')}`, status: 'draft', sheet_date: today(), created_by_name: ME().full_name || ME().email }).select().single(); if (error) return fail(error); openPaySheet(data.id); };
}
async function vendorPicture(pid) {
  const { ls, mvs } = await partnerData(), p = ACC.partners.find(x => x.id === pid) || {}, ap = accBy('201100')?.id;
  const bal = -ls.filter(l => l.partner_id === pid && l.account_id === ap).reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0);
  const open = mvs.filter(m => m.partner_id === pid && m.move_type === 'in_invoice' && resid(m) > 0.01);
  const pos = p.supplier_id ? await fetchAll(() => S.sb.from('v_pos').select('*').eq('supplier_id', p.supplier_id).in('status', ['approved', 'sent', 'closed'])).catch(() => []) : [];
  return { p, bal, open, pos, over: open.filter(m => m.due_date && m.due_date < today()).reduce((a, m) => a + resid(m), 0) };
}
async function openPaySheet(id) {
  await accLoad();
  const [{ data: sh }, lines] = await Promise.all([S.sb.from('payment_sheets').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('payment_sheet_lines').select('*').eq('sheet_id', id).order('id'))]);
  const ceo = isAdm(), acc = can.acc(), edit = acc && sh.status === 'draft', decide = ceo && sh.status === 'submitted';
  const pics = {}; for (const pid of [...new Set(lines.map(l => l.partner_id).filter(Boolean))]) pics[pid] = await vendorPicture(pid);
  const bills = Object.fromEntries((await fetchAll(() => S.sb.from('acc_moves').select('id,name,ref,due_date,amount_total,amount_paid,retention,advance').in('id', lines.map(l => l.bill_id).filter(Boolean).concat([0])))).map(b => [b.id, b]));
  const poMap = Object.fromEntries((await fetchAll(() => S.sb.from('v_pos').select('id,po_no,payment_terms,total').in('id', lines.map(l => l.po_id).filter(Boolean).concat([0]))).catch(() => [])).map(p => [p.id, p]));
  const m = modal({ wide: true, title: `${L('بيمنت شيت', 'Payment sheet')} ${sh.ps_no || '#' + sh.id} — ${PS_ST[sh.status]}`, body: `
    <div class="muted">${L('أعدّه', 'Prepared by')}: <b>${esc(sh.created_by_name || '')}</b> — ${esc(sh.sheet_date)}${sh.decided_by_name ? ` — ${L('القرار', 'Decision')}: <b>${esc(sh.decided_by_name)}</b> ${esc(String(sh.decided_at || '').slice(0, 10))}` : ''}</div>
    ${sh.ceo_note ? `<div class="msg wait">${L('ملاحظة المدير', 'CEO note')}: ${esc(sh.ceo_note)}</div>` : ''}
    <div class="tbl-wrap"><table class="grid ps-t"><thead><tr><th>${L('المورد', 'Vendor')}</th><th>${L('مقابل', 'For')}</th><th>${L('الديو', 'Due')}</th><th>${L('علينا له (الرصيد)', 'We owe (balance)')}</th><th>${L('متأخر', 'Overdue')}</th><th>${L('المطلوب صرفه', 'Requested')}</th>
      ${sh.status !== 'draft' ? `<th>${L('المعتمد', 'Approved')}</th><th>${L('القرار', 'Decision')}</th>` : ''}<th>${L('ملاحظة', 'Note')}</th>${edit ? '<th></th>' : ''}</tr></thead><tbody>
      ${lines.map((l, i) => { const pc = pics[l.partner_id] || {}, b = bills[l.bill_id], po = poMap[l.po_id];
        return `<tr><td><span class="link" data-vs="${l.partner_id}">${esc(pc.p?.name || '')}</span></td><td class="ltr">${b ? esc(b.name) + (b.ref ? ' / ' + esc(b.ref) : '') : po ? esc(po.po_no) : '—'}</td>
          <td>${b?.due_date ? `<span class="num ${b.due_date < today() ? 'neg' : ''}">${esc(b.due_date)}</span>` : ''} ${po ? esc(po.payment_terms || '') : ''}</td><td class="num">${money(pc.bal || 0)}</td><td class="num neg">${pc.over ? money(pc.over) : ''}</td><td class="num"><b>${money(l.amount)}</b></td>
          ${sh.status !== 'draft' ? `<td>${decide ? `<input type="number" data-aa="${i}" value="${esc(l.approved_amount ?? l.amount)}" style="width:110px">` : `<span class="num">${l.decision === 'approved' ? money(l.approved_amount ?? l.amount) : ''}</span>`}</td>
            <td>${decide ? `<select data-dc="${i}"><option value="approved">✔ ${L('موافق', 'Approve')}</option><option value="rejected" ${l.decision === 'rejected' ? 'selected' : ''}>✖ ${L('مرفوض', 'Reject')}</option></select>` : `<span class="pill ${l.decision === 'approved' ? 'in' : l.decision === 'rejected' ? 'out' : 'gray'}">${esc({ pending: L('معلّق', 'Pending'), approved: L('موافق', 'Approved'), rejected: L('مرفوض', 'Rejected') }[l.decision])}</span>`}${l.paid_move_id ? ' 💳' : ''}</td>` : ''}
          <td>${esc(l.note || '')}</td>${edit ? `<td><span class="del-line" data-dl="${l.id}">✕</span></td>` : ''}</tr>`; }).join('') || `<tr><td colspan="9" class="empty">${L('ضيف بنود الصرف', 'Add payment lines')}</td></tr>`}</tbody>
      <tfoot><tr class="tot"><td colspan="5">${L('الإجمالي', 'Total')}</td><td class="num">${money(lines.reduce((a, l) => a + nz(l.amount), 0))}</td>${sh.status !== 'draft' ? `<td class="num">${money(lines.filter(l => l.decision === 'approved').reduce((a, l) => a + nz(l.approved_amount ?? l.amount), 0))}</td><td></td>` : ''}<td></td>${edit ? '<td></td>' : ''}</tr></tfoot></table></div>
    ${decide ? `<div class="field"><label>${L('ملاحظة المدير', 'CEO note')}</label><textarea id="ps-cn" rows="2"></textarea></div>` : ''}`,
    foot: `${edit ? `<button class="btn ghost" id="ps-add">+ ${L('بند صرف', 'Payment line')}</button><button class="btn green" id="ps-sub">📤 ${L('إرسال للمدير للاعتماد', 'Send to the CEO for approval')}</button><button class="btn red" id="ps-del">${L('حذف', 'Delete')}</button>` : ''}
      ${decide ? `<button class="btn green" id="ps-ok">✔ ${L('اعتماد القرار', 'Confirm decision')}</button>` : ''}
      ${acc && ['approved', 'partial'].includes(sh.status) ? `<button class="btn green" id="ps-pay">💳 ${L('تسجيل الدفعات المعتمدة', 'Register the approved payments')}</button>` : ''}<button class="btn ghost" id="ps-pdf">🖨 PDF</button>` });
  $$('[data-vs]', m.el).forEach(a => a.onclick = () => { const p = ACC.partners.find(x => x.id === Number(a.dataset.vs)); if (p) partnerStatement(p, 'vendor'); });
  $$('[data-dl]', m.el).forEach(x => x.onclick = async () => { await S.sb.from('payment_sheet_lines').delete().eq('id', Number(x.dataset.dl)); m.close(); openPaySheet(id); });
  const on = (k, f) => { const b = $(k, m.el); if (b) b.onclick = f; };
  on('#ps-add', () => { m.close(); payLineForm(sh); });
  on('#ps-del', async () => { if (!(await confirmBox(L('حذف البيمنت شيت؟', 'Delete the payment sheet?')))) return; await S.sb.from('payment_sheets').delete().eq('id', id); m.close(); go('acc_paysheets'); });
  on('#ps-sub', async () => { if (!lines.length) return toast(L('ضيف بنود الأول', 'Add lines first'), true); await S.sb.from('payment_sheets').update({ status: 'submitted' }).eq('id', id); toast(L('اتبعت للمدير ✔', 'Sent to the CEO ✔')); m.close(); refreshInbox(); go('acc_paysheets'); });
  on('#ps-ok', async () => {
    for (let i = 0; i < lines.length; i++) { const dc = $(`[data-dc="${i}"]`, m.el).value, aa = Number($(`[data-aa="${i}"]`, m.el).value) || 0;
      await S.sb.from('payment_sheet_lines').update({ decision: dc, approved_amount: dc === 'approved' ? aa : 0 }).eq('id', lines[i].id); }
    const ds = $$('[data-dc]', m.el).map(x => x.value), st = ds.every(d => d === 'approved') ? 'approved' : ds.every(d => d === 'rejected') ? 'rejected' : 'partial';
    await S.sb.from('payment_sheets').update({ status: st, decided_by_name: ME().full_name || ME().email, decided_at: new Date().toISOString(), ceo_note: $('#ps-cn', m.el).value.trim() || null }).eq('id', id);
    toast(PS_ST[st] + ' ✔'); m.close(); refreshInbox(); go('acc_paysheets'); });
  on('#ps-pay', async () => {
    const jr = ACC.jrn.filter(j => ['bank', 'cash'].includes(j.type)); const j = jr[0]; if (!j) return toast(L('مفيش دفتر بنك', 'No bank journal'), true);
    if (!(await confirmBox(`${L('تسجيل الدفعات المعتمدة من', 'Register the approved payments from')} ${j.name}?`))) return;
    for (const l of lines.filter(x => x.decision === 'approved' && !x.paid_move_id && nz(x.approved_amount ?? x.amount) > 0)) {
      const amt = nz(l.approved_amount ?? l.amount), b = bills[l.bill_id], po = poMap[l.po_id];
      const D = { move_type: 'out_payment', journal_id: j.id, amount_total: amt, partner_id: l.partner_id, project_no: null, ref: `${sh.ps_no || 'PS'} ${b ? b.name : po ? po.po_no : ''}`.trim() };
      const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'out_payment' });
      const { data: pm, error } = await S.sb.from('acc_moves').insert({ ...D, name: nm, move_date: today(), state: 'posted', amount_untaxed: amt, po_id: l.po_id || null }).select().single(); if (error) return fail(error);
      await S.sb.from('acc_lines').insert(journalLines(D, false).map(x => ({ ...x, move_id: pm.id, line_date: today() })));
      if (l.bill_id) await applyPayment(l.bill_id, amt);
      await S.sb.from('payment_sheet_lines').update({ paid_move_id: pm.id }).eq('id', l.id);
    }
    await S.sb.from('payment_sheets').update({ status: 'paid' }).eq('id', id); toast(L('اتسجلت الدفعات ✔', 'Payments registered ✔')); m.close(); go('acc_paysheets'); });
  on('#ps-pdf', () => printDoc(`<h2 class="doc-t">PAYMENT SHEET — طلب صرف ${esc(sh.ps_no || '')}</h2><p>${esc(sh.sheet_date)} — Prepared by ${esc(sh.created_by_name || '')} — Status: ${esc(PS_ST[sh.status])}</p>
    <table class="qt"><thead><tr><th>#</th><th>Vendor</th><th>For</th><th>Balance owed</th><th>Requested</th><th>Approved</th><th>Note</th></tr></thead><tbody>
    ${lines.map((l, i) => { const b = bills[l.bill_id], po = poMap[l.po_id]; return `<tr><td>${i + 1}</td><td>${esc(pics[l.partner_id]?.p?.name || '')}</td><td>${b ? esc(b.name) : po ? esc(po.po_no) : ''}</td><td class="r">${money(pics[l.partner_id]?.bal || 0)}</td><td class="r">${money(l.amount)}</td><td class="r">${l.decision === 'approved' ? money(l.approved_amount ?? l.amount) : l.decision === 'rejected' ? 'Rejected' : ''}</td><td>${esc(l.note || '')}</td></tr>`; }).join('')}</tbody>
    <tfoot><tr class="tot"><td colspan="4" class="r">TOTAL</td><td class="r">${money(lines.reduce((a, l) => a + nz(l.amount), 0))}</td><td class="r">${money(lines.filter(l => l.decision === 'approved').reduce((a, l) => a + nz(l.approved_amount ?? l.amount), 0))}</td><td></td></tr></tfoot></table>
    <div class="sign2"><div>Chief Accountant<br><b>${esc(sh.created_by_name || '')}</b><div class="sl"></div></div><div>CEO — Eng. Amro Abdelmottalie<br>${sh.decided_by_name ? '<b>' + esc(PS_ST[sh.status]) + '</b>' : ''}<div class="sl"></div></div></div>`, `${sh.ps_no || 'PaymentSheet'}.pdf`));
}
async function payLineForm(sh) {
  const vend = ACC.partners.filter(p => ['vendor', 'both'].includes(p.kind));
  const m = modal({ wide: true, title: L('بند صرف', 'Payment line'), body: `<div class="form-grid"><div class="field span2"><label>${L('المورد / مقدم الخدمة', 'Vendor / service provider')}</label><select id="pl-v"><option value=""></option>${vend.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div></div>
      <div id="pl-pic"></div><div class="form-grid"><div class="field span2"><label>${L('مقابل', 'For')}</label><select id="pl-for"><option value="">${L('دفعة على الحساب', 'On account')}</option></select></div>
      <div class="field"><label>${L('المبلغ', 'Amount')}</label><input type="number" id="pl-a"></div><div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="pl-n"></div></div>`,
    foot: `<button class="btn green" id="pl-ok">${L('إضافة', 'Add')}</button>` });
  let pic = null;
  $('#pl-v', m.el).onchange = async e => { const pid = Number(e.target.value); if (!pid) return; pic = await vendorPicture(pid);
    $('#pl-pic', m.el).innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${money(pic.bal)}</div><div class="l">${L('علينا له', 'We owe')}</div></div><div class="kpi"><div class="v num neg">${money(pic.over)}</div><div class="l">${L('متأخر', 'Overdue')}</div></div>
      <div class="kpi"><div class="v num">${money(pic.pos.reduce((a, p) => a + nz(p.total), 0))}</div><div class="l">${L('أوامر الشراء', 'Purchase orders')}</div></div></div>`;
    $('#pl-for', m.el).innerHTML = `<option value="">${L('دفعة على الحساب', 'On account')}</option>` + pic.open.map(b => `<option value="b${b.id}">🧾 ${esc(b.name)} ${esc(b.ref || '')} — ${L('متبقي', 'due')} ${money(resid(b))} — ${L('الاستحقاق', 'due date')} ${esc(b.due_date || '')}</option>`).join('')
      + pic.pos.map(p => `<option value="p${p.id}">📦 ${esc(p.po_no)} — ${money(p.total)} — ${esc(p.payment_terms || '')}</option>`).join(''); };
  $('#pl-for', m.el).onchange = e => { const v = e.target.value; if (v[0] === 'b') { const b = pic.open.find(x => x.id === Number(v.slice(1))); if (b) $('#pl-a', m.el).value = resid(b).toFixed(2); } };
  $('#pl-ok', m.el).onclick = async () => { const pid = Number($('#pl-v', m.el).value), a = Number($('#pl-a', m.el).value) || 0, f = $('#pl-for', m.el).value;
    if (!pid || a <= 0) return toast(L('اختار المورد واكتب المبلغ', 'Choose the vendor and amount'), true);
    const { error } = await S.sb.from('payment_sheet_lines').insert({ sheet_id: sh.id, decision: 'pending', partner_id: pid, supplier_id: pic?.p?.supplier_id || null, bill_id: f[0] === 'b' ? Number(f.slice(1)) : null, po_id: f[0] === 'p' ? Number(f.slice(1)) : null, amount: a, note: $('#pl-n', m.el).value.trim() || null });
    if (error) return fail(error); m.close(); openPaySheet(sh.id); };
}

Object.assign(PAGES, {
  acc_customers: { t: 'حسابات العملاء', ico: '👤', r: () => pageAccounts('customer'), g: 'acc' },
  acc_vendors: { t: 'حسابات الموردين', ico: '🏭', r: () => pageAccounts('vendor'), g: 'acc' },
  acc_paysheets: { t: 'البيمنت شيت', ico: '✍', r: () => pagePaySheets(), g: 'acc' } });
{ const order = ['acc_dash', 'acc_customers', 'acc_inv', 'acc_vendors', 'acc_bills', 'acc_paysheets', 'acc_pay', 'acc_entries', 'acc_cc', 'acc_reports', 'acc_coa', 'acc_partners'];
  const e = Object.entries(PAGES), keep = e.filter(([k]) => !order.includes(k)); for (const k of Object.keys(PAGES)) delete PAGES[k];
  const first = keep.findIndex(([, v]) => v.g === 'acc'); keep.forEach(([k, v]) => { PAGES[k] = v; }); order.forEach(k => { const x = e.find(y => y[0] === k); if (x) PAGES[k] = x[1]; }); }
Object.assign(EN, { 'حسابات العملاء': 'Customer accounts', 'حسابات الموردين': 'Vendor accounts', 'البيمنت شيت': 'Payment sheets' });
MODULES.acc.roles = [...new Set([...(MODULES.acc.roles || []), 'accountant'])];
// CEO inbox: payment sheets waiting for approval; accountant: approved sheets to pay
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base();
    try { if (isAdm() || can.acc()) { const shs = await fetchAll(() => S.sb.from('payment_sheets').select('id,ps_no,status').in('status', ['submitted', 'approved', 'partial']));
        shs.forEach(s => { if (s.status === 'submitted' && isAdm()) out.items.push(['acc', s.ps_no || '#' + s.id, L('بيمنت شيت مستني اعتمادك', 'Payment sheet waiting for your approval'), 'paysheet', s.id]);
          if (s.status !== 'submitted' && can.acc()) out.items.push(['acc', s.ps_no || '#' + s.id, L('بيمنت شيت معتمد — سجّل الدفعات', 'Approved payment sheet — register the payments'), 'paysheet', s.id]); });
        out.acc = out.items.filter(i => i[0] === 'acc').length; } } catch (e) {}
    return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'paysheet') { go('acc_paysheets'); return openPaySheet(it[4]); } return ob(it); }; }
