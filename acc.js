/* RAFCO ERP — Accounting (note 18), Odoo-style: chart of accounts, journals, customer invoices, vendor bills, payments,
   journal entries, VAT 15%, analytic (cost centre) per project, reports. Starting point — to be adapted later. */
'use strict';
can.acc = () => ['admin', 'accountant'].includes(S.profile?.role);
MODULES.acc.roles = ['accountant']; MODULES.acc.soon = [];
const MT = { out_invoice: L('فاتورة عميل', 'Customer invoice'), out_refund: L('إشعار دائن عميل', 'Customer credit note'), in_invoice: L('فاتورة مورد', 'Vendor bill'), in_refund: L('إشعار مدين مورد', 'Vendor refund'),
  in_payment: L('تحصيل', 'Customer payment'), out_payment: L('سداد', 'Vendor payment'), entry: L('قيد يومية', 'Journal entry') };
const ACC_TYPES = { asset_receivable: 'Receivable', asset_cash: 'Bank and Cash', asset_current: 'Current Assets', asset_prepayments: 'Prepayments', asset_fixed: 'Fixed Assets', asset_non_current: 'Non-current Assets',
  liability_payable: 'Payable', liability_current: 'Current Liabilities', liability_non_current: 'Non-current Liabilities', equity: 'Equity', equity_unaffected: 'Current Year Earnings',
  income: 'Income', income_other: 'Other Income', expense: 'Expenses', expense_direct_cost: 'Cost of Revenue', expense_depreciation: 'Depreciation', off_balance: 'Off-Balance' };
const ACC = { accs: [], jrn: [], partners: [] };
async function accLoad() {
  [ACC.accs, ACC.jrn, ACC.partners] = await Promise.all([fetchAll(() => S.sb.from('acc_accounts').select('*').order('code')), fetchAll(() => S.sb.from('acc_journals').select('*').order('id')),
    fetchAll(() => S.sb.from('acc_partners').select('*').order('name'))]);
}
const accBy = code => ACC.accs.find(a => a.code === code);
const accName = id => { const a = ACC.accs.find(x => x.id === id); return a ? `${a.code} ${L(a.name_ar || a.name, a.name)}` : ''; };
const accOpts = (sel, filter = () => true) => ACC.accs.filter(a => a.active && filter(a)).map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.code)} — ${esc(L(a.name_ar || a.name, a.name))}</option>`).join('');
const isIncome = t => ['income', 'income_other'].includes(t), isExpense = t => t.startsWith('expense');
const resid = m => nz(m.amount_total) - nz(m.retention) - nz(m.advance) - nz(m.amount_paid);
const balSign = t => (t.startsWith('asset') || t.startsWith('expense')) ? 1 : -1;

// ---------------- dashboard ----------------
async function pageAccDash() {
  await accLoad();
  const [moves, lines] = await Promise.all([fetchAll(() => S.sb.from('acc_moves').select('*').eq('state', 'posted')), fetchAll(() => S.sb.from('acc_lines').select('account_id,debit,credit,line_date'))]);
  const bal = id => lines.filter(l => l.account_id === id).reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0);
  const sumType = t => ACC.accs.filter(a => a.type === t).reduce((a, x) => a + bal(x.id), 0);
  const mo = today().slice(0, 7), vatOut = accBy('201300'), vatIn = accBy('104400');
  const vm = (acc, sign) => acc ? lines.filter(l => l.account_id === acc.id && String(l.line_date).startsWith(mo)).reduce((a, l) => a + sign * (nz(l.credit) - nz(l.debit)), 0) : 0;
  const open = (t) => moves.filter(m => m.move_type === t && resid(m) > 0.01);
  const overdue = open('out_invoice').filter(m => m.due_date && m.due_date < today());
  $('#page').innerHTML = `<div class="page-head"><h1>${L('الحسابات', 'Accounting')}</h1><div class="grow"></div><button class="btn green" id="ad-inv">+ ${MT.out_invoice}</button><button class="btn ghost" id="ad-bill">+ ${MT.in_invoice}</button></div>
    <div class="kpis"><div class="kpi"><div class="v num">${money(sumType('asset_cash'))}</div><div class="l">${L('البنك والصندوق', 'Bank & cash')}</div></div>
      <div class="kpi"><div class="v num">${money(sumType('asset_receivable'))}</div><div class="l">${L('مستحق من العملاء', 'Receivables')}</div></div>
      <div class="kpi"><div class="v num">${money(-sumType('liability_payable'))}</div><div class="l">${L('مستحق للموردين', 'Payables')}</div></div>
      <div class="kpi"><div class="v num">${money(vm(vatOut, 1) - vm(vatIn, -1))}</div><div class="l">${L('ضريبة الشهر المستحقة', 'VAT due this month')}</div></div></div>
    <h3 class="sec">${L('فواتير متأخرة', 'Overdue invoices')} (${overdue.length})</h3><div id="ad-od"></div>`;
  const pn = id => ACC.partners.find(p => p.id === id)?.name || '';
  grid($('#ad-od'), { rows: overdue, footer: true, onRow: m => editMove(m), cols: [{ key: 'name', label: L('الرقم', 'Number') }, { key: 'p', label: L('العميل', 'Customer'), f: m => esc(pn(m.partner_id)) },
    { key: 'due_date', label: L('الاستحقاق', 'Due') }, { key: 'res', label: L('المتبقي', 'Residual'), num: true, sum: true, v: m => resid(m), f: m => `<span class="num neg">${money(resid(m))}</span>` }] });
  $('#ad-inv').onclick = () => editMove(null, 'out_invoice'); $('#ad-bill').onclick = () => editMove(null, 'in_invoice');
}

// ---------------- moves list (invoices / bills / payments / entries) ----------------
async function pageMoves2(types, title) {
  await accLoad();
  const moves = await fetchAll(() => S.sb.from('acc_moves').select('*').in('move_type', types).order('id', { ascending: false }));
  const pn = id => ACC.partners.find(p => p.id === id)?.name || '';
  $('#page').innerHTML = `<div class="page-head"><h1>${title}</h1><div class="grow"></div>${types.map(t => `<button class="btn ${t === types[0] ? 'green' : 'ghost'}" data-nm="${t}">+ ${MT[t]}</button>`).join('')}</div>
    <div class="filters"><div><label>${L('الحالة', 'Status')}</label><select id="mv-st"><option value="">${L('الكل', 'All')}</option><option value="draft">${L('مسودة', 'Draft')}</option><option value="posted">${L('مرحّل', 'Posted')}</option><option value="cancelled">${L('ملغي', 'Cancelled')}</option></select></div>
      <div><label>${L('المشروع (مركز التكلفة)', 'Project (cost centre)')}</label><select id="mv-p">${projOptions('')}</select></div><div><label>${L('بحث', 'Search')}</label><input type="search" id="mv-q"></div></div><div id="mv-g"></div>`;
  const g = grid($('#mv-g'), { rows: [], footer: true, onRow: m => editMove(m), cols: [{ key: 'name', label: L('الرقم', 'Number'), f: m => `<b class="ltr">${esc(m.name || L('مسودة', 'Draft'))}</b>` },
    { key: 'move_type', label: L('النوع', 'Type'), f: m => esc(MT[m.move_type]) }, { key: 'move_date', label: L('التاريخ', 'Date'), f: m => `<span class="num">${esc(m.move_date)}</span>` },
    { key: 'p', label: L('الشريك', 'Partner'), f: m => esc(pn(m.partner_id)) }, { key: 'project_no', label: L('المشروع', 'Project'), f: m => `<span class="ltr">${esc(m.project_no || '')}</span>` }, { key: 'ref', label: L('المرجع', 'Ref') },
    { key: 'amount_untaxed', label: L('قبل الضريبة', 'Untaxed'), num: true, sum: true }, { key: 'amount_total', label: L('الإجمالي', 'Total'), num: true, sum: true },
    { key: 'res', label: L('المتبقي', 'Due'), num: true, sum: true, v: m => ['out_invoice', 'in_invoice'].includes(m.move_type) && m.state === 'posted' ? resid(m) : 0 },
    { key: 'state', label: L('الحالة', 'Status'), f: m => `<span class="pill ${m.state === 'posted' ? 'in' : m.state === 'draft' ? 'gray' : 'out'}">${esc({ draft: L('مسودة', 'Draft'), posted: L('مرحّل', 'Posted'), cancelled: L('ملغي', 'Cancelled') }[m.state])}</span>` }] });
  const filter = () => { const st = $('#mv-st').value, p = $('#mv-p').value, q = $('#mv-q').value.trim().toLowerCase();
    g.set(moves.filter(m => (!st || m.state === st) && (!p || m.project_no === p) && (!q || [m.name, m.ref, pn(m.partner_id)].some(v => String(v || '').toLowerCase().includes(q))))); };
  ['mv-st', 'mv-p'].forEach(id => $('#' + id).onchange = filter); $('#mv-q').oninput = filter; filter();
  $$('[data-nm]').forEach(b => b.onclick = () => editMove(null, b.dataset.nm));
}

// ---------------- the document editor ----------------
async function editMove(mv, type) {
  if (!ACC.accs.length) await accLoad();
  type = mv?.move_type || type;
  const inv = ['out_invoice', 'out_refund', 'in_invoice', 'in_refund'].includes(type), pay = ['in_payment', 'out_payment'].includes(type), sale = type.startsWith('out_') || type === 'in_payment';
  const ro = mv && mv.state !== 'draft';
  const D = mv ? JSON.parse(JSON.stringify(mv)) : { move_type: type, move_date: today(), state: 'draft', lines: inv ? [{ label: '', account_id: (accBy(sale ? '401000' : '501000') || {}).id, qty: 1, price: 0, tax: 15 }] : pay ? [] : [{ account_id: null, label: '', debit: 0, credit: 0 }, { account_id: null, label: '', debit: 0, credit: 0 }] };
  if (!D.lines) D.lines = [];
  const kindP = sale ? ['customer', 'both'] : ['vendor', 'both'];
  const m = modal({ wide: true, title: `${MT[type]} ${D.name || ''}`, body: `<div class="form-grid">
      ${type !== 'entry' ? `<div class="field span2"><label>${sale ? L('العميل', 'Customer') : L('المورد', 'Vendor')}</label><div style="display:flex;gap:6px"><select id="mv-pt" style="flex:1" ${ro ? 'disabled' : ''}><option value=""></option>${ACC.partners.filter(p => kindP.includes(p.kind)).map(p => `<option value="${p.id}" ${p.id === D.partner_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>${ro ? '' : `<button class="btn ghost sm" id="mv-np" type="button">+</button>`}</div></div>` : ''}
      <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="mv-d" value="${esc(D.move_date)}" ${ro ? 'disabled' : ''}></div>
      ${inv ? `<div class="field"><label>${L('تاريخ الاستحقاق', 'Due date')}</label><input type="date" id="mv-dd" value="${esc(D.due_date || '')}" ${ro ? 'disabled' : ''}></div>` : ''}
      <div class="field"><label>${L('المشروع (مركز التكلفة)', 'Project (cost centre)')}</label><select id="mv-pr" ${ro ? 'disabled' : ''}>${projOptions(D.project_no || '', false)}</select></div>
      <div class="field"><label>${L('المرجع', 'Reference')}</label><input id="mv-rf" value="${esc(D.ref || '')}" ${ro ? 'disabled' : ''}></div>
      ${type === 'in_invoice' && !ro ? `<div class="field span2"><label>${L('من أمر شراء (يملا البنود والديو)', 'From a purchase order (fills lines and due date)')}</label><select id="mv-po"><option value=""></option></select></div>` : ''}
      ${type === 'out_invoice' ? `<div class="field"><label>${L('رقم أمر الشراء (العميل)', 'Customer PO')}</label><input id="mv-por" value="${esc(D.po_ref || '')}" ${ro ? 'disabled' : ''}></div>
        <div class="field"><label>${L('فاتورة توريد', 'Supply ref.')}</label><input id="mv-sup" value="${esc(D.supply_ref || '')}" ${ro ? 'disabled' : ''}></div>
        <div class="field"><label>${L('ضمان الأعمال (محتجز)', 'Retention')}</label><input type="number" id="mv-ret" value="${esc(D.retention || 0)}" ${ro ? 'disabled' : ''}></div>
        <div class="field"><label>${L('خصم دفعات مقدمة', 'Advance deduction')}</label><input type="number" id="mv-adv" value="${esc(D.advance || 0)}" ${ro ? 'disabled' : ''}></div>
        <div class="field"><label>${L('دفعات مؤجلة', 'Deferred payments')}</label><input type="number" id="mv-def" value="${esc(D.deferred || 0)}" ${ro ? 'disabled' : ''}></div>` : ''}
      ${pay ? `<div class="field"><label>${L('الدفتر', 'Journal')}</label><select id="mv-j" ${ro ? 'disabled' : ''}>${ACC.jrn.filter(j => ['bank', 'cash'].includes(j.type)).map(j => `<option value="${j.id}" ${j.id === D.journal_id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}</select></div>
        <div class="field"><label>${L('المبلغ', 'Amount')}</label><input type="number" id="mv-am" value="${esc(D.amount_total || '')}" ${ro ? 'disabled' : ''}></div>` : ''}</div>
    ${pay ? '' : `<table class="lines" id="mv-l"><thead><tr>${inv ? `<th>${L('البيان', 'Description')}</th><th>${L('الحساب', 'Account')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('السعر', 'Price')}</th><th>${L('الضريبة %', 'VAT %')}</th><th>${L('المبلغ', 'Amount')}</th>`
      : `<th>${L('الحساب', 'Account')}</th><th>${L('البيان', 'Label')}</th><th>${L('مدين', 'Debit')}</th><th>${L('دائن', 'Credit')}</th>`}<th></th></tr></thead><tbody></tbody></table>
      ${ro ? '' : `<button class="btn ghost sm" id="mv-add">+ ${L('سطر', 'Line')}</button>`}<div id="mv-tot" style="text-align:end;margin-top:8px"></div>`}
    <div class="field"><label>${L('مرفق (الفاتورة الأصلية…)', 'Attachment (original invoice…)')} ${D.attachment ? `<span class="link" id="mv-att">✔ ${L('فتح', 'open')}</span>` : ''}</label>${ro ? '' : '<input type="file" id="mv-f">'}</div>
    ${mv?.state === 'posted' && inv ? `<p>${L('المدفوع', 'Paid')}: <b class="num">${money(D.amount_paid)}</b> — ${L('المتبقي', 'Residual')}: <b class="num">${money(resid(D))}</b></p>` : ''}`,
    foot: `${!mv || D.state === 'draft' ? `<button class="btn ghost" id="mv-save">${L('حفظ مسودة', 'Save draft')}</button><button class="btn green" id="mv-post">${L('ترحيل', 'Post')}</button>` : ''}
      ${mv && D.state === 'posted' && inv && type !== 'in_invoice' && resid(D) > 0.01 ? `<button class="btn green" id="mv-pay">${L('تسجيل دفعة', 'Register payment')}</button>` : ''}
      ${mv && D.state === 'posted' && type === 'out_invoice' ? `<button class="btn ghost" id="mv-print">🖨 ${L('طباعة الفاتورة الضريبية', 'Print tax invoice')}</button>` : ''}
      ${mv && D.state === 'posted' ? `<button class="btn red" id="mv-cancel">${L('إلغاء (عكس القيد)', 'Cancel (reverse)')}</button>` : ''}${mv && D.state === 'draft' ? `<button class="btn red" id="mv-del">${L('حذف', 'Delete')}</button>` : ''}` });
  if (D.attachment) $('#mv-att', m.el).onclick = () => downloadPath(D.attachment);
  const tb = $('#mv-l tbody', m.el);
  const totals = () => { if (!inv) { const d = D.lines.reduce((a, l) => a + nz(l.debit), 0), c = D.lines.reduce((a, l) => a + nz(l.credit), 0); return { d, c }; }
    const u = D.lines.reduce((a, l) => a + nz(l.qty) * nz(l.price), 0), t = D.lines.reduce((a, l) => a + nz(l.qty) * nz(l.price) * nz(l.tax) / 100, 0); return { u, t, g: u + t }; };
  const drawTot = () => { const T = totals(); if (!$('#mv-tot', m.el)) return;
    $('#mv-tot', m.el).innerHTML = inv ? `${L('قبل الضريبة', 'Untaxed')}: <b class="num">${money(T.u)}</b> — ${L('الضريبة', 'VAT')}: <b class="num">${money(T.t)}</b> — ${L('الإجمالي', 'Total')}: <b class="num">${money(T.g)}</b>`
      : `${L('مدين', 'Debit')}: <b class="num">${money(T.d)}</b> — ${L('دائن', 'Credit')}: <b class="num">${money(T.c)}</b> ${Math.abs(T.d - T.c) > 0.005 ? `<span class="pill out">${L('غير متوازن', 'Unbalanced')}</span>` : '<span class="pill in">✔</span>'}`; };
  const draw = () => { if (!tb) return;
    tb.innerHTML = D.lines.map((l, i) => inv ? `<tr><td><input data-i="${i}" data-k="label" value="${esc(l.label || '')}" ${ro ? 'disabled' : ''}></td><td><select data-i="${i}" data-k="account_id" ${ro ? 'disabled' : ''}>${accOpts(l.account_id, a => sale ? isIncome(a.type) : (isExpense(a.type) || a.type.startsWith('asset')))}</select></td>
        <td><input type="number" data-i="${i}" data-k="qty" value="${esc(l.qty)}" style="width:70px" ${ro ? 'disabled' : ''}></td><td><input type="number" data-i="${i}" data-k="price" value="${esc(l.price)}" ${ro ? 'disabled' : ''}></td>
        <td><select data-i="${i}" data-k="tax" ${ro ? 'disabled' : ''}><option value="15" ${nz(l.tax) === 15 ? 'selected' : ''}>15%</option><option value="0" ${nz(l.tax) === 0 ? 'selected' : ''}>0%</option></select></td><td class="num">${money(nz(l.qty) * nz(l.price))}</td><td>${ro ? '' : `<span class="del-line" data-x="${i}">✕</span>`}</td></tr>`
      : `<tr><td><select data-i="${i}" data-k="account_id" ${ro ? 'disabled' : ''}><option value=""></option>${accOpts(l.account_id)}</select></td><td><input data-i="${i}" data-k="label" value="${esc(l.label || '')}" ${ro ? 'disabled' : ''}></td>
        <td><input type="number" data-i="${i}" data-k="debit" value="${esc(l.debit || '')}" ${ro ? 'disabled' : ''}></td><td><input type="number" data-i="${i}" data-k="credit" value="${esc(l.credit || '')}" ${ro ? 'disabled' : ''}></td><td>${ro ? '' : `<span class="del-line" data-x="${i}">✕</span>`}</td></tr>`).join('');
    $$('[data-k]', tb).forEach(x => x.onchange = () => { const l = D.lines[Number(x.dataset.i)], k = x.dataset.k; l[k] = ['label'].includes(k) ? x.value : Number(x.value) || (k === 'account_id' ? null : 0); setTimeout(draw); });
    $$('[data-x]', tb).forEach(x => x.onclick = () => { D.lines.splice(Number(x.dataset.x), 1); draw(); });
    drawTot(); };
  draw();
  if ($('#mv-add', m.el)) $('#mv-add', m.el).onclick = () => { D.lines.push(inv ? { label: '', account_id: (accBy(sale ? '401000' : '501000') || {}).id, qty: 1, price: 0, tax: 15 } : { account_id: null, label: '', debit: 0, credit: 0 }); draw(); };
  if ($('#mv-np', m.el)) $('#mv-np', m.el).onclick = async () => { const n = await prompt2(sale ? L('اسم العميل', 'Customer name') : L('اسم المورد', 'Vendor name')); if (!n) return;
    const { data, error } = await S.sb.from('acc_partners').insert({ name: n, kind: sale ? 'customer' : 'vendor' }).select().single(); if (error) return fail(error); ACC.partners.push(data);
    $('#mv-pt', m.el).insertAdjacentHTML('beforeend', `<option value="${data.id}" selected>${esc(n)}</option>`); };
  const collect = () => { D.partner_id = $('#mv-pt', m.el)?.value ? Number($('#mv-pt', m.el).value) : null; D.move_date = $('#mv-d', m.el).value; D.due_date = $('#mv-dd', m.el)?.value || null;
    D.project_no = $('#mv-pr', m.el).value || null; D.ref = $('#mv-rf', m.el).value.trim() || null;
    if (type === 'out_invoice') { D.po_ref = $('#mv-por', m.el).value.trim() || null; D.supply_ref = $('#mv-sup', m.el).value.trim() || null; D.retention = nz($('#mv-ret', m.el).value); D.advance = nz($('#mv-adv', m.el).value); D.deferred = nz($('#mv-def', m.el).value); }
    if (pay) { D.journal_id = Number($('#mv-j', m.el).value); D.amount_total = Number($('#mv-am', m.el).value) || 0; D.amount_untaxed = D.amount_total; D.amount_tax = 0; }
    else if (inv) { const T = totals(); D.amount_untaxed = T.u; D.amount_tax = T.t; D.amount_total = T.g; D.journal_id = ACC.jrn.find(j => j.type === (sale ? 'sale' : 'purchase'))?.id; }
    else { const T = totals(); D.amount_total = T.d; D.amount_untaxed = T.d; D.journal_id = ACC.jrn.find(j => j.type === 'general')?.id; } };
  const save = async (post) => {
    collect();
    if (type !== 'entry' && !D.partner_id) return toast(L('اختار الشريك', 'Choose the partner'), true);
    const jl = journalLines(D, sale); if (post) { if (!jl.length) return toast(L('مفيش سطور', 'No lines'), true);
      const d = jl.reduce((a, l) => a + l.debit, 0), c = jl.reduce((a, l) => a + l.credit, 0); if (Math.abs(d - c) > 0.005) return toast(L('القيد غير متوازن', 'Entry is not balanced'), true);
      if (jl.some(l => !l.account_id)) return toast(L('اختار الحساب في كل سطر', 'Choose an account on every line'), true); }
    try {
      const f = $('#mv-f', m.el)?.files?.[0]; if (f) D.attachment = (await attachFiles(D.project_no || 'ACC', 'accounts', [f], { kind: 'invoice' }))[0];
      const row = { move_type: type, ...(type === 'entry' && !mv ? { manual: true, created_by_name: ME().full_name || null } : {}), journal_id: D.journal_id || null, move_date: D.move_date, due_date: D.due_date, partner_id: D.partner_id, project_no: D.project_no, ref: D.ref, lines: D.lines,
        amount_untaxed: D.amount_untaxed || 0, amount_tax: D.amount_tax || 0, amount_total: D.amount_total || 0, attachment: D.attachment || null, po_id: D.po_id || null,
        retention: D.retention || 0, advance: D.advance || 0, deferred: D.deferred || 0, po_ref: D.po_ref || null, supply_ref: D.supply_ref || null };
      if (post && type === 'out_invoice') { row.issued_at = new Date().toISOString(); row.inv_uuid = row.inv_uuid || (crypto.randomUUID ? crypto.randomUUID() : null); row.qr = zatcaQr(row, await companyInfo()); }
      if (post) { row.state = 'posted'; if (!D.name) { const { data } = await S.sb.rpc('next_move_name', { p_type: type }); row.name = data; } }
      const { data: saved, error } = mv ? await S.sb.from('acc_moves').update(row).eq('id', mv.id).select().single() : await S.sb.from('acc_moves').insert(row).select().single(); if (error) throw error;
      if (post) { const { error: e2 } = await S.sb.from('acc_lines').insert(jl.map(l => ({ ...l, move_id: saved.id, line_date: D.move_date }))); if (e2) throw e2;
        if (pay && D.ref_move) await applyPayment(D.ref_move, D.amount_total);
        if (type === 'out_invoice' && window.onInvoicePosted) await window.onInvoicePosted(saved); }
      m.close(); toast(post ? L('اترحّل ✔', 'Posted ✔') : L('تم الحفظ', 'Saved')); go(S.page);
    } catch (e) { fail(e); }
  };
  if ($('#mv-save', m.el)) $('#mv-save', m.el).onclick = () => save(false);
  if ($('#mv-post', m.el)) $('#mv-post', m.el).onclick = () => save(true);
  if ($('#mv-del', m.el)) $('#mv-del', m.el).onclick = async () => { if (!(await confirmBox(L('حذف المسودة؟', 'Delete the draft?')))) return; await S.sb.from('acc_moves').delete().eq('id', mv.id); m.close(); go(S.page); };
  if ($('#mv-cancel', m.el)) $('#mv-cancel', m.el).onclick = async () => { if (!(await confirmBox(L('إلغاء المستند وعكس القيد؟', 'Cancel and reverse the entry?')))) return;
    const ls = await fetchAll(() => S.sb.from('acc_lines').select('*').eq('move_id', mv.id));
    const { data: rv, error } = await S.sb.from('acc_moves').insert({ move_type: 'entry', name: (await S.sb.rpc('next_move_name', { p_type: 'entry' })).data, journal_id: ACC.jrn.find(j => j.type === 'general')?.id, move_date: today(),
      project_no: mv.project_no, ref: L('عكس ', 'Reversal of ') + (mv.name || ''), state: 'posted', amount_total: mv.amount_total }).select().single(); if (error) return fail(error);
    await S.sb.from('acc_lines').insert(ls.map(l => ({ move_id: rv.id, account_id: l.account_id, label: 'Reversal: ' + (l.label || ''), partner_id: l.partner_id, project_no: l.project_no, debit: l.credit, credit: l.debit, line_date: today() })));
    await S.sb.from('acc_moves').update({ state: 'cancelled' }).eq('id', mv.id); m.close(); go(S.page); };
  if ($('#mv-pay', m.el)) $('#mv-pay', m.el).onclick = () => { m.close(); registerPayment(mv); };
  if ($('#mv-print', m.el)) $('#mv-print', m.el).onclick = () => printTaxInvoice(mv);
  if ($('#mv-po', m.el)) { fetchAll(() => S.sb.from('v_pos').select('*').in('status', ['approved', 'sent', 'closed']).order('id', { ascending: false })).then(pos => {
      $('#mv-po', m.el).insertAdjacentHTML('beforeend', pos.map(p => `<option value="${p.id}">${esc(p.po_no)} — ${esc(p.supplier_name || '')} — ${money(p.total)}</option>`).join(''));
      $('#mv-po', m.el).onchange = async e => { const p = pos.find(x => x.id === Number(e.target.value)); if (!p) return;
        const ls = await fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', p.id).order('sort'));
        let pt = ACC.partners.find(x => x.supplier_id === p.supplier_id) || ACC.partners.find(x => x.name.toLowerCase() === String(p.supplier_name || '').toLowerCase());
        if (!pt) { const { data } = await S.sb.from('acc_partners').insert({ name: p.supplier_name || 'Supplier', kind: 'vendor', supplier_id: p.supplier_id }).select().single(); if (data) { ACC.partners.push(data); pt = data; $('#mv-pt', m.el).insertAdjacentHTML('beforeend', `<option value="${data.id}">${esc(data.name)}</option>`); } }
        if (pt) $('#mv-pt', m.el).value = pt.id; $('#mv-pr', m.el).value = p.project_no || ''; $('#mv-rf', m.el).value = p.po_no; D.po_id = p.id;
        const acc = (accBy('501000') || {}).id; D.lines = ls.map(l => ({ label: l.descr || l.code || '', account_id: acc, qty: nz(l.qty), price: nz(l.unit_price), tax: nz(p.vat_pct) }));
        if (p.due_days != null) { const d = new Date($('#mv-d', m.el).value || today()); d.setDate(d.getDate() + nz(p.due_days)); $('#mv-dd', m.el).value = d.toISOString().slice(0, 10); }
        draw(); toast(L('اتملت من أمر الشراء — الديو', 'Filled from the PO — due') + ' ' + (p.payment_terms || '')); }; }).catch(() => {}); }
}
// accounting lines for a document (Odoo logic)
function journalLines(D, sale) {
  const t = D.move_type, base = { partner_id: D.partner_id || null, project_no: D.project_no || null }, A = c => (accBy(c) || {}).id;
  if (t === 'entry') return D.lines.filter(l => nz(l.debit) || nz(l.credit)).map(l => ({ ...base, account_id: l.account_id, label: l.label || D.ref || '', debit: nz(l.debit), credit: nz(l.credit) }));
  if (['in_payment', 'out_payment'].includes(t)) { const j = ACC.jrn.find(x => x.id === D.journal_id), cash = j?.default_account_id || A('101200'), amt = nz(D.amount_total);
    return t === 'in_payment' ? [{ ...base, account_id: cash, label: D.ref || 'Payment', debit: amt, credit: 0 }, { ...base, account_id: A('102100'), label: D.ref || 'Payment', debit: 0, credit: amt }]
      : [{ ...base, account_id: A('201100'), label: D.ref || 'Payment', debit: amt, credit: 0 }, { ...base, account_id: cash, label: D.ref || 'Payment', debit: 0, credit: amt }]; }
  const refund = t.endsWith('refund'), out = [], sgn = (refund ? -1 : 1) * (sale ? 1 : -1);   // +1: credit income / debit receivable
  const put = (acc, label, amt) => { if (!amt) return; const v = amt * sgn; out.push({ ...base, account_id: acc, label, debit: v < 0 ? -v : 0, credit: v > 0 ? v : 0 }); };
  D.lines.forEach(l => put(l.account_id, l.label || '', nz(l.qty) * nz(l.price)));
  const tax = D.lines.reduce((a, l) => a + nz(l.qty) * nz(l.price) * nz(l.tax) / 100, 0);
  if (tax) put(A(sale ? '201300' : '104400'), 'VAT 15%', tax);
  const tot = D.lines.reduce((a, l) => a + nz(l.qty) * nz(l.price) * (1 + nz(l.tax) / 100), 0);
  const ret = sale && t === 'out_invoice' ? nz(D.retention) : 0, adv = sale && t === 'out_invoice' ? nz(D.advance) : 0;
  put(A(sale ? '102100' : '201100'), D.ref || D.name || '', -(tot - ret - adv));
  if (ret) put(A('102200'), L('ضمان أعمال محتجز', 'Retention'), -ret);
  if (adv) put(A('201200'), L('خصم دفعات مقدمة', 'Advance deduction'), -adv);
  return out;
}
async function applyPayment(moveId, amt) { const { data } = await S.sb.from('acc_moves').select('amount_paid').eq('id', moveId).single(); await S.sb.from('acc_moves').update({ amount_paid: nz(data?.amount_paid) + nz(amt) }).eq('id', moveId); }
function registerPayment(inv) {
  const sale = inv.move_type === 'out_invoice', res = resid(inv);
  const m = modal({ title: `${L('تسجيل دفعة', 'Register payment')} — ${inv.name}`, body: `<div class="form-grid"><div class="field"><label>${L('الدفتر', 'Journal')}</label><select id="rp-j">${ACC.jrn.filter(j => ['bank', 'cash'].includes(j.type)).map(j => `<option value="${j.id}">${esc(j.name)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('المبلغ', 'Amount')}</label><input type="number" id="rp-a" value="${res.toFixed(2)}"></div><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="rp-d" value="${today()}"></div>
      <div class="field"><label>${L('ملاحظة', 'Memo')}</label><input id="rp-m" value="${esc(inv.name)}"></div></div>`, foot: `<button class="btn green" id="rp-ok">${L('تسجيل', 'Register')}</button>` });
  $('#rp-ok', m.el).onclick = async () => {
    const amt = Number($('#rp-a', m.el).value) || 0; if (amt <= 0) return;
    const D = { move_type: sale ? 'in_payment' : 'out_payment', journal_id: Number($('#rp-j', m.el).value), amount_total: amt, partner_id: inv.partner_id, project_no: inv.project_no, ref: $('#rp-m', m.el).value };
    const { data: nm } = await S.sb.rpc('next_move_name', { p_type: D.move_type });
    const { data: pm, error } = await S.sb.from('acc_moves').insert({ ...D, name: nm, move_date: $('#rp-d', m.el).value, state: 'posted', amount_untaxed: amt }).select().single(); if (error) return fail(error);
    await S.sb.from('acc_lines').insert(journalLines(D, sale).map(l => ({ ...l, move_id: pm.id, line_date: $('#rp-d', m.el).value })));
    await applyPayment(inv.id, amt); m.close(); toast(L('اتسجلت الدفعة ✔', 'Payment registered ✔')); go(S.page);
  };
}

// ---------------- chart of accounts ----------------
async function pageCoA() {
  await accLoad();
  const lines = await fetchAll(() => S.sb.from('acc_lines').select('account_id,debit,credit'));
  const bal = id => lines.filter(l => l.account_id === id).reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('دليل الحسابات', 'Chart of accounts')}</h1><div class="grow"></div><button class="btn green" id="ca-new">+ ${L('حساب', 'Account')}</button></div><div id="ca-g"></div>`;
  grid($('#ca-g'), { rows: ACC.accs, footer: false, onRow: a => editAccount(a), cols: [{ key: 'code', label: L('الكود', 'Code'), f: a => `<b class="ltr">${esc(a.code)}</b>` }, { key: 'name_ar', label: L('الاسم', 'Name'), f: a => esc(L(a.name_ar || a.name, a.name)) },
    { key: 'type', label: L('النوع', 'Type'), f: a => esc(ACC_TYPES[a.type] || a.type) }, { key: 'reconcile', label: L('تسوية', 'Reconcile'), f: a => a.reconcile ? '✔' : '' }, { key: 'bal', label: L('الرصيد', 'Balance'), num: true, v: a => bal(a.id) }] });
  $('#ca-new').onclick = () => editAccount(null);
}
function editAccount(a) {
  const m = modal({ title: a ? a.code : L('حساب جديد', 'New account'), body: `<div class="form-grid"><div class="field"><label>${L('الكود', 'Code')}</label><input id="ac-c" value="${esc(a?.code || '')}"></div>
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="ac-t">${Object.entries(ACC_TYPES).map(([k, v]) => `<option value="${k}" ${a?.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field span2"><label>Name (English)</label><input id="ac-n" value="${esc(a?.name || '')}"></div><div class="field span2"><label>الاسم بالعربي</label><input id="ac-na" value="${esc(a?.name_ar || '')}"></div>
      <div class="field"><label class="chk"><input type="checkbox" id="ac-r" ${a?.reconcile ? 'checked' : ''}> ${L('يسمح بالتسوية', 'Allow reconciliation')}</label></div></div>`, foot: `<button class="btn green" id="ac-ok">${L('حفظ', 'Save')}</button>` });
  $('#ac-ok', m.el).onclick = async () => { const row = { code: $('#ac-c', m.el).value.trim(), type: $('#ac-t', m.el).value, name: $('#ac-n', m.el).value.trim(), name_ar: $('#ac-na', m.el).value.trim() || null, reconcile: $('#ac-r', m.el).checked };
    if (!row.code || !row.name) return toast(L('الكود والاسم مطلوبين', 'Code and name required'), true);
    const { error } = a ? await S.sb.from('acc_accounts').update(row).eq('id', a.id) : await S.sb.from('acc_accounts').insert(row); if (error) return fail(error); m.close(); go('acc_coa'); };
}

// ---------------- partners ----------------
async function pagePartners() {
  await accLoad();
  $('#page').innerHTML = `<div class="page-head"><h1>${L('العملاء والموردين', 'Customers & vendors')}</h1><div class="grow"></div><button class="btn ghost" id="pa-imp">${L('استيراد من العملاء والموردين', 'Import clients & suppliers')}</button><button class="btn green" id="pa-new">+ ${L('شريك', 'Partner')}</button></div><div id="pa-g"></div>`;
  grid($('#pa-g'), { rows: ACC.partners, onRow: p => editPartner(p), cols: [{ key: 'name', label: L('الاسم', 'Name') }, { key: 'kind', label: L('النوع', 'Type'), f: p => esc({ customer: L('عميل', 'Customer'), vendor: L('مورد', 'Vendor'), both: L('الاتنين', 'Both') }[p.kind]) },
    { key: 'vat_no', label: L('الرقم الضريبي', 'VAT No.') }, { key: 'phone', label: L('التليفون', 'Phone') }] });
  $('#pa-new').onclick = () => editPartner(null);
  $('#pa-imp').onclick = async () => {
    const [cl, sp] = await Promise.all([fetchAll(() => S.sb.from('clients').select('id,name,phone,email,address')), fetchAll(() => S.sb.from('suppliers').select('*')).catch(() => [])]);
    const have = new Set(ACC.partners.map(p => p.name.toLowerCase()));
    const rows = cl.filter(c => !have.has(c.name.toLowerCase())).map(c => ({ name: c.name, kind: 'customer', client_id: c.id, phone: c.phone, email: c.email, address: c.address }))
      .concat(sp.filter(s => !have.has(String(s.name).toLowerCase())).map(s => ({ name: s.name, kind: 'vendor', supplier_id: s.id, vat_no: s.vat_no || null, phone: s.phone || null, address: s.address || null })));
    if (!rows.length) return toast(L('مفيش جديد', 'Nothing new'));
    const { error } = await S.sb.from('acc_partners').insert(rows); if (error) return fail(error); toast(rows.length + ' ✔'); go('acc_partners');
  };
}
function editPartner(p) {
  const m = modal({ title: p ? p.name : L('شريك جديد', 'New partner'), body: `<div class="form-grid"><div class="field span2"><label>${L('الاسم', 'Name')}</label><input id="pp-n" value="${esc(p?.name || '')}"></div>
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="pp-k"><option value="customer">${L('عميل', 'Customer')}</option><option value="vendor" ${p?.kind === 'vendor' ? 'selected' : ''}>${L('مورد', 'Vendor')}</option><option value="both" ${p?.kind === 'both' ? 'selected' : ''}>${L('الاتنين', 'Both')}</option></select></div>
      <div class="field"><label>${L('الرقم الضريبي', 'VAT No.')}</label><input id="pp-v" value="${esc(p?.vat_no || '')}"></div><div class="field"><label>${L('التليفون', 'Phone')}</label><input id="pp-ph" value="${esc(p?.phone || '')}"></div>
      <div class="field span2"><label>${L('العنوان', 'Address')}</label><input id="pp-a" value="${esc(p?.address || '')}"></div></div>`, foot: `<button class="btn green" id="pp-ok">${L('حفظ', 'Save')}</button>` });
  $('#pp-ok', m.el).onclick = async () => { const row = { name: $('#pp-n', m.el).value.trim(), kind: $('#pp-k', m.el).value, vat_no: $('#pp-v', m.el).value.trim() || null, phone: $('#pp-ph', m.el).value.trim() || null, address: $('#pp-a', m.el).value.trim() || null };
    if (!row.name) return; const { error } = p ? await S.sb.from('acc_partners').update(row).eq('id', p.id) : await S.sb.from('acc_partners').insert(row); if (error) return fail(error); m.close(); go('acc_partners'); };
}

// ---------------- reports ----------------
async function pageAccReports() {
  await accLoad();
  const from0 = S._af || today().slice(0, 4) + '-01-01', to0 = S._at || today();
  $('#page').innerHTML = `<div class="page-head"><h1>${L('التقارير المالية', 'Financial reports')}</h1></div>
    <div class="filters"><div><label>${L('من', 'From')}</label><input type="date" id="ar-f" value="${from0}"></div><div><label>${L('إلى', 'To')}</label><input type="date" id="ar-t" value="${to0}"></div>
      <div><label>${L('المشروع', 'Project')}</label><select id="ar-p">${projOptions('')}</select></div></div>
    <div class="tabs"><a data-r="tb" class="active">${L('ميزان المراجعة', 'Trial balance')}</a><a data-r="pl">${L('قائمة الدخل', 'Profit & loss')}</a><a data-r="bs">${L('الميزانية العمومية', 'Balance sheet')}</a>
      <a data-r="gl">${L('الأستاذ العام', 'General ledger')}</a><a data-r="vat">${L('إقرار الضريبة', 'VAT return')}</a><a data-r="age">${L('أعمار الديون', 'Aged balances')}</a></div><div id="ar-b"></div>`;
  let rep = 'tb';
  const run = async () => {
    S._af = $('#ar-f').value; S._at = $('#ar-t').value; const pj = $('#ar-p').value;
    let ls = await fetchAll(() => S.sb.from('acc_lines').select('*').lte('line_date', S._at)); if (pj) ls = ls.filter(l => l.project_no === pj);
    const inP = l => l.line_date >= S._af, B = $('#ar-b');
    const per = id => ls.filter(l => l.account_id === id && inP(l)), sum = (arr) => arr.reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0);
    const row = a => ({ code: a.code, name: L(a.name_ar || a.name, a.name), type: a.type, open: sum(ls.filter(l => l.account_id === a.id && !inP(l))), d: per(a.id).reduce((x, l) => x + nz(l.debit), 0), c: per(a.id).reduce((x, l) => x + nz(l.credit), 0) });
    const rows = ACC.accs.map(row).map(r => ({ ...r, end: r.open + r.d - r.c })).filter(r => r.open || r.d || r.c);
    if (rep === 'tb') { B.innerHTML = '<div id="g"></div>'; grid($('#g', B), { rows, footer: true, cols: [{ key: 'code', label: L('الكود', 'Code') }, { key: 'name', label: L('الحساب', 'Account') }, { key: 'open', label: L('أول المدة', 'Opening'), num: true, sum: true },
      { key: 'd', label: L('مدين', 'Debit'), num: true, sum: true }, { key: 'c', label: L('دائن', 'Credit'), num: true, sum: true }, { key: 'end', label: L('الرصيد', 'Balance'), num: true, sum: true }] }); }
    if (rep === 'pl') { const pl = rows.filter(r => isIncome(r.type) || isExpense(r.type)).map(r => ({ ...r, v: -(r.d - r.c) }));
      const inc = pl.filter(r => isIncome(r.type)), cogs = pl.filter(r => r.type === 'expense_direct_cost'), exp = pl.filter(r => isExpense(r.type) && r.type !== 'expense_direct_cost');
      const s = a => a.reduce((x, r) => x + r.v, 0), sec = (t, a) => `<tr class="hd"><td colspan="2"><b>${t}</b></td></tr>${a.map(r => `<tr><td>${esc(r.code)} ${esc(r.name)}</td><td class="num">${money(Math.abs(r.v))}</td></tr>`).join('')}`;
      B.innerHTML = `<table class="grid rep">${sec(L('الإيرادات', 'Revenue'), inc)}<tr><td><b>${L('إجمالي الإيرادات', 'Total revenue')}</b></td><td class="num"><b>${money(s(inc))}</b></td></tr>
        ${sec(L('تكلفة الإيرادات', 'Cost of revenue'), cogs)}<tr><td><b>${L('مجمل الربح', 'Gross profit')}</b></td><td class="num"><b>${money(s(inc) + s(cogs))}</b></td></tr>
        ${sec(L('المصروفات', 'Expenses'), exp)}<tr class="tot"><td><b>${L('صافي الربح', 'Net profit')}</b></td><td class="num"><b>${money(s(inc) + s(cogs) + s(exp))}</b></td></tr></table>`; }
    if (rep === 'bs') { const all = ACC.accs.map(a => ({ ...a, b: sum(ls.filter(l => l.account_id === a.id)) })).filter(a => a.b);
      const ass = all.filter(a => a.type.startsWith('asset')), lia = all.filter(a => a.type.startsWith('liability')), eq = all.filter(a => a.type.startsWith('equity'));
      const pnl = -all.filter(a => isIncome(a.type) || isExpense(a.type)).reduce((x, a) => x + a.b, 0);
      const s = (a, sg) => a.reduce((x, r) => x + sg * r.b, 0), sec = (t, a, sg) => `<tr class="hd"><td colspan="2"><b>${t}</b></td></tr>${a.map(r => `<tr><td>${esc(r.code)} ${esc(L(r.name_ar || r.name, r.name))}</td><td class="num">${money(sg * r.b)}</td></tr>`).join('')}`;
      B.innerHTML = `<table class="grid rep">${sec(L('الأصول', 'Assets'), ass, 1)}<tr class="tot"><td><b>${L('إجمالي الأصول', 'Total assets')}</b></td><td class="num"><b>${money(s(ass, 1))}</b></td></tr>
        ${sec(L('الخصوم', 'Liabilities'), lia, -1)}${sec(L('حقوق الملكية', 'Equity'), eq, -1)}<tr><td>${L('أرباح السنة الحالية', 'Current year earnings')}</td><td class="num">${money(pnl)}</td></tr>
        <tr class="tot"><td><b>${L('إجمالي الخصوم وحقوق الملكية', 'Total liabilities & equity')}</b></td><td class="num"><b>${money(s(lia, -1) + s(eq, -1) + pnl)}</b></td></tr></table>`; }
    if (rep === 'gl') { const mv = Object.fromEntries((await fetchAll(() => S.sb.from('acc_moves').select('id,name'))).map(x => [x.id, x.name]));
      const L2 = ls.filter(inP).sort((a, b) => String(a.line_date).localeCompare(b.line_date)).map(l => ({ ...l, acc: accName(l.account_id), mv: mv[l.move_id] }));
      B.innerHTML = '<div id="g"></div>'; grid($('#g', B), { rows: L2, footer: true, cols: [{ key: 'line_date', label: L('التاريخ', 'Date') }, { key: 'mv', label: L('المستند', 'Document') }, { key: 'acc', label: L('الحساب', 'Account') },
        { key: 'label', label: L('البيان', 'Label') }, { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'debit', label: L('مدين', 'Debit'), num: true, sum: true }, { key: 'credit', label: L('دائن', 'Credit'), num: true, sum: true }] }); }
    if (rep === 'vat') { const o = accBy('201300'), i = accBy('104400'), ov = o ? -sum(per(o.id)) : 0, iv = i ? sum(per(i.id)) : 0;
      const inc = rows.filter(r => isIncome(r.type)).reduce((a, r) => a + r.c - r.d, 0), pur = rows.filter(r => isExpense(r.type) || r.type === 'asset_fixed').reduce((a, r) => a + r.d - r.c, 0);
      B.innerHTML = `<table class="grid rep"><tr class="hd"><td colspan="3"><b>${L('إقرار ضريبة القيمة المضافة', 'VAT return')} (${S._af} → ${S._at})</b></td></tr>
        <tr><td>${L('المبيعات الخاضعة للنسبة الأساسية 15%', 'Standard rated sales 15%')}</td><td class="num">${money(inc)}</td><td class="num">${money(ov)}</td></tr>
        <tr><td>${L('المشتريات الخاضعة للنسبة الأساسية 15%', 'Standard rated purchases 15%')}</td><td class="num">${money(pur)}</td><td class="num">${money(iv)}</td></tr>
        <tr class="tot"><td><b>${L('صافي الضريبة المستحقة', 'Net VAT due')}</b></td><td></td><td class="num"><b>${money(ov - iv)}</b></td></tr></table>
        <p class="muted">${L('الربط المباشر مع فاتورة (زاتكا) هيتعمل في مرحلة جاية.', 'Direct ZATCA (Fatoora) integration comes in a later phase.')}</p>`; }
    if (rep === 'age') { const mvs = (await fetchAll(() => S.sb.from('acc_moves').select('*').eq('state', 'posted').in('move_type', ['out_invoice', 'in_invoice']))).filter(m => resid(m) > 0.01);
      const bucket = d => { const n = d ? Math.floor((new Date(today()) - new Date(d)) / 864e5) : 0; return n <= 0 ? 0 : n <= 30 ? 1 : n <= 60 ? 2 : n <= 90 ? 3 : 4; };
      const agg = t => { const by = {}; mvs.filter(m => m.move_type === t).forEach(m => { const p = ACC.partners.find(x => x.id === m.partner_id)?.name || '—'; const r = by[p] = by[p] || { p, b: [0, 0, 0, 0, 0], t: 0 }; const v = resid(m); r.b[bucket(m.due_date)] += v; r.t += v; }); return Object.values(by); };
      const tbl = (t, rs) => `<h3 class="sec">${t}</h3><table class="grid"><thead><tr><th>${L('الشريك', 'Partner')}</th><th>${L('غير مستحق', 'Not due')}</th><th>1-30</th><th>31-60</th><th>61-90</th><th>+90</th><th>${L('الإجمالي', 'Total')}</th></tr></thead><tbody>
        ${rs.map(r => `<tr><td>${esc(r.p)}</td>${r.b.map(v => `<td class="num">${v ? money(v) : ''}</td>`).join('')}<td class="num"><b>${money(r.t)}</b></td></tr>`).join('')}</tbody></table>`;
      B.innerHTML = tbl(L('العملاء', 'Receivables'), agg('out_invoice')) + tbl(L('الموردين', 'Payables'), agg('in_invoice')); }
  };
  $$('.tabs a[data-r]').forEach(a => a.onclick = () => { rep = a.dataset.r; $$('.tabs a[data-r]').forEach(x => x.classList.toggle('active', x === a)); run().catch(fail); });
  ['ar-f', 'ar-t', 'ar-p'].forEach(id => $('#' + id).onchange = () => run().catch(fail));
  run().catch(fail);
}

// ---------------- cost centre per project ----------------
async function pageCostCentres() {
  await accLoad();
  const [ls, pos, hrs, emps] = await Promise.all([fetchAll(() => S.sb.from('acc_lines').select('account_id,debit,credit,project_no')), fetchAll(() => S.sb.from('v_pos').select('*')).catch(() => []),
    fetchAll(() => S.sb.from('work_hours').select('project_no,hours,employee_id,person_id')).catch(() => []), fetchAll(() => S.sb.from('employees').select('id,salary,profile_id')).catch(() => [])]);
  const rate = h => { const e = emps.find(x => (h.employee_id && x.id === h.employee_id) || (h.person_id && x.profile_id === h.person_id)); return e ? nz(e.salary) / HOURS_MONTH : 0; };
  const T = id => ACC.accs.find(a => a.id === id)?.type || '';
  const codes = [...new Set([...ls.map(l => l.project_no), ...pos.map(p => p.project_no), ...hrs.map(h => h.project_no)].filter(Boolean))].sort();
  const rows = codes.map(c => { const L1 = ls.filter(l => l.project_no === c);
    const rev = L1.filter(l => isIncome(T(l.account_id))).reduce((a, l) => a + nz(l.credit) - nz(l.debit), 0), cost = L1.filter(l => isExpense(T(l.account_id))).reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0);
    const po = pos.filter(p => p.project_no === c && p.status !== 'cancelled'), lab = hrs.filter(h => h.project_no === c).reduce((a, h) => a + nz(h.hours) * rate(h), 0);
    return { c, name: pname(c), rev, cost, po: po.reduce((a, p) => a + nz(p.total), 0), poInv: po.reduce((a, p) => a + nz(p.invoice_amount), 0), nPo: po.length, lab, profit: rev - cost - lab }; });
  $('#page').innerHTML = `<div class="page-head"><h1>${L('مراكز التكلفة — المشاريع', 'Cost centres — projects')}</h1></div><div id="cc-g"></div>
    <p class="muted">${L('الإيراد والتكلفة من القيود المرحّلة على المشروع، أوامر الشراء وفواتيرها من المشتريات، والعمالة من ساعات البروجكت كنترول × تكلفة الساعة.', 'Revenue and cost from posted entries tagged with the project, POs and their invoices from procurement, labour from Project Control hours × hourly cost.')}</p>`;
  grid($('#cc-g'), { rows, footer: true, onRow: r => ccDetail(r.c), cols: [{ key: 'c', label: L('المشروع', 'Project'), f: r => `<b class="ltr">${esc(r.c)}</b> ${esc(r.name)}` }, { key: 'rev', label: L('الإيراد', 'Revenue'), num: true, sum: true },
    { key: 'cost', label: L('التكاليف المرحّلة', 'Posted costs'), num: true, sum: true }, { key: 'nPo', label: L('أوامر شراء', 'POs'), num: true }, { key: 'po', label: L('قيمة أوامر الشراء', 'PO value'), num: true, sum: true },
    { key: 'poInv', label: L('فواتير الموردين عليها', 'Vendor invoices'), num: true, sum: true }, { key: 'lab', label: L('العمالة', 'Labour'), num: true, sum: true }, { key: 'profit', label: L('الربح', 'Profit'), num: true, sum: true }] });
}
async function ccDetail(code) {
  const [pos, mvs] = await Promise.all([fetchAll(() => S.sb.from('v_pos').select('*').eq('project_no', code)).catch(() => []), fetchAll(() => S.sb.from('acc_moves').select('*').eq('project_no', code).neq('state', 'cancelled'))]);
  const m = modal({ wide: true, title: `${L('مركز تكلفة', 'Cost centre')} ${code} — ${pname(code)}`, body: `<h3 class="sec">${L('أوامر الشراء + الفاتورة + إشعار التسليم', 'POs + invoice + delivery note')}</h3>
    <table class="grid"><thead><tr><th>PO</th><th>${L('المورد', 'Supplier')}</th><th>${L('القيمة', 'Value')}</th><th>${L('التوريد', 'Delivery')}</th><th>${L('الفاتورة', 'Invoice')}</th><th>${L('إشعار التسليم', 'DN')}</th></tr></thead><tbody>
    ${pos.map((p, i) => `<tr><td class="ltr">${esc(p.po_no)}</td><td>${esc(p.supplier_name || '')}</td><td class="num">${money(p.total)}</td><td>${esc(p.delivery_status || '')}</td>
      <td>${p.invoice_path ? `<span class="link" data-ci="${i}">${esc(p.invoice_no || '🧾')}</span> ${money(p.invoice_amount)}` : esc(p.invoice_no || '')}</td><td>${p.dn_path ? `<span class="link" data-cd="${i}">🚚</span>` : ''}</td></tr>`).join('') || `<tr><td colspan="6" class="empty">—</td></tr>`}</tbody></table>
    <h3 class="sec">${L('المستندات المحاسبية', 'Accounting documents')}</h3><table class="grid"><tbody>${mvs.map(v => `<tr><td class="ltr">${esc(v.name || 'Draft')}</td><td>${esc(MT[v.move_type])}</td><td class="num">${esc(v.move_date)}</td><td class="num">${money(v.amount_total)}</td><td>${esc(v.state)}</td></tr>`).join('') || `<tr><td class="empty">—</td></tr>`}</tbody></table>` });
  $$('[data-ci]', m.el).forEach(a => a.onclick = () => downloadPath(pos[Number(a.dataset.ci)].invoice_path)); $$('[data-cd]', m.el).forEach(a => a.onclick = () => downloadPath(pos[Number(a.dataset.cd)].dn_path));
}

Object.assign(PAGES, {
  acc_dash: { t: 'لوحة الحسابات', ico: '🧾', r: () => pageAccDash(), g: 'acc' },
  acc_inv: { t: 'فواتير العملاء', ico: '📤', r: () => pageMoves2(['out_invoice', 'out_refund'], L('فواتير العملاء', 'Customer invoices')), g: 'acc' },
  acc_bills: { t: 'فواتير الموردين', ico: '📥', r: () => pageMoves2(['in_invoice', 'in_refund'], L('فواتير الموردين', 'Vendor bills')), g: 'acc' },
  acc_pay: { t: 'المدفوعات', ico: '💳', r: () => pageMoves2(['in_payment', 'out_payment'], L('التحصيلات والمدفوعات', 'Payments')), g: 'acc' },
  acc_entries: { t: 'قيود اليومية', ico: '📒', r: () => pageMoves2(['entry'], L('قيود اليومية', 'Journal entries')), g: 'acc' },
  acc_cc: { t: 'مراكز التكلفة', ico: '🎯', r: () => pageCostCentres(), g: 'acc' },
  acc_reports: { t: 'التقارير المالية', ico: '📊', r: () => pageAccReports(), g: 'acc' },
  acc_coa: { t: 'دليل الحسابات', ico: '🗂', r: () => pageCoA(), g: 'acc' },
  acc_partners: { t: 'العملاء والموردين', ico: '🤝', r: () => pagePartners(), g: 'acc' }
});
delete PAGES.m_acc;
Object.assign(EN, { 'لوحة الحسابات': 'Accounting dashboard', 'فواتير العملاء': 'Customer invoices', 'فواتير الموردين': 'Vendor bills', 'المدفوعات': 'Payments', 'قيود اليومية': 'Journal entries',
  'مراكز التكلفة': 'Cost centres', 'التقارير المالية': 'Financial reports', 'دليل الحسابات': 'Chart of accounts', 'العملاء والموردين': 'Customers & vendors' });
