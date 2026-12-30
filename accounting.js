/* RAFCO ERP — Accounting — accounts, invoices, collections, bank, dues
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from acc.js ──
const MT = { out_invoice: L('فاتورة عميل', 'Customer invoice'), out_refund: L('إشعار دائن عميل', 'Customer credit note'), in_invoice: L('فاتورة مورد', 'Vendor bill'), in_refund: L('إشعار مدين مورد', 'Vendor refund'),
  in_payment: L('تحصيل', 'Customer payment'), out_payment: L('سداد', 'Vendor payment'), entry: L('قيد يومية', 'Journal entry') };
const ACC_TYPES = { asset_receivable: 'Receivable', asset_cash: 'Bank and Cash', asset_current: 'Current Assets', asset_prepayments: 'Prepayments', asset_fixed: 'Fixed Assets', asset_non_current: 'Non-current Assets',
  liability_payable: 'Payable', liability_current: 'Current Liabilities', liability_non_current: 'Non-current Liabilities', equity: 'Equity', equity_unaffected: 'Current Year Earnings',
  income: 'Income', income_other: 'Other Income', expense: 'Expenses', expense_direct_cost: 'Cost of Revenue', expense_depreciation: 'Depreciation', off_balance: 'Off-Balance' };
const accName = id => { const a = ACC.accs.find(x => x.id === id); return a ? `${a.code} ${L(a.name_ar || a.name, a.name)}` : ''; };
const isIncome = t => ['income', 'income_other'].includes(t), isExpense = t => t.startsWith('expense');
// what comes off the invoice total; deferred is not a deduction, it is the part of the net collected later
const invDeduct = m => ['out_invoice', 'out_refund'].includes(m.move_type) ? hal(nz(m.retention) + nz(m.advance)) : 0;
// VAT taken off with the advance (a tick on the invoice): not stored on its own, it is the gap between the VAT of the lines and the VAT of the document
const advVat = m => { const u = hal((m.lines || []).reduce((a, l) => a + hal(nz(l.qty) * nz(l.price)), 0)), t = hal((m.lines || []).reduce((a, l) => a + hal(hal(nz(l.qty) * nz(l.price)) * nz(l.tax) / 100), 0));
  const v = u ? hal(nz(m.advance) * t / u) : 0, gap = hal(t - nz(m.amount_tax)); return v > 0.02 && Math.abs(gap - v) < 0.02 ? gap : 0; };
// account search by number or name: a box and its matches (dashboard and general ledger)
const latDigits = s => String(s || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const accFind = q => { q = latDigits(q).trim().toLowerCase(); if (!q) return []; const w = q.split(/\s+/), hit = a => { const t = `${a.code} ${a.name_ar || ''} ${a.name || ''}`.toLowerCase(); return w.every(x => t.includes(x)); };
  return coaReal().filter(a => a.active !== false && hit(a)).sort((a, b) => (String(b.code) === q) - (String(a.code) === q) || (String(b.code).startsWith(q)) - (String(a.code).startsWith(q)) || String(a.code).localeCompare(String(b.code))); };
function accSearchBox(inp, box, onPick) {
  const pick = a => { inp.value = `${a.code} — ${coaName(a)}`; box.innerHTML = ''; onPick(a); };
  inp.oninput = () => { const r = accFind(inp.value); box.innerHTML = !inp.value.trim() ? '' : r.length ? r.slice(0, 12).map(a => `<div class="link acc-hit" data-ah="${a.id}" style="padding:4px 2px"><b class="ltr">${esc(a.code)}</b> — ${esc(coaName(a))}</div>`).join('') + (r.length > 12 ? `<div class="muted">${L('وفيه كمان', 'and')} ${r.length - 12}${L('، كمّل كتابة', ' more, keep typing')}</div>` : '') : `<div class="muted">${L('مفيش حساب بالاسم أو الرقم ده', 'No account with this name or number')}</div>`;
    $$('[data-ah]', box).forEach(d => d.onclick = () => pick(r.find(a => a.id === Number(d.dataset.ah)))); };
  inp.onkeydown = e => { if (e.key === 'Enter') { const r = accFind(inp.value); if (r.length) pick(r[0]); } };
}
const resid = m => nz(m.amount_total) - nz(m.retention) - nz(m.advance) - nz(m.amount_paid);
// 2.22: balances and ledger come summed from the database (acc_balances / acc_ledger), not from every journal line in the browser
async function accBalances(from, to, project, partner) { const { data, error } = await S.sb.rpc('acc_balances', { p_from: from || null, p_to: to || null, p_project: project || null, p_partner: partner || null }); if (error) throw error;
  const m = {}; (data || []).forEach(r => { m[r.account_id] = { open: nz(r.open), d: nz(r.d), c: nz(r.c) }; }); return m; }
async function accLedgerQ(ids, from, to, project, partner) { const out = []; let open = 0, off = 0;
  for (;;) { const { data, error } = await S.sb.rpc('acc_ledger', { p_ids: ids ? [...ids] : null, p_from: from || null, p_to: to || null, p_project: project || null, p_partner: partner || null }).range(off, off + 999); if (error) throw error;
    (data || []).forEach(r => { open = nz(r.opening); if (r.id != null) out.push(r); }); if (!data || data.length < 1000) break; off += 1000; }
  return { open, rows: out }; }
async function pageAccDash() {
  await accLoad();
  const see = isCEO();   // balances on this screen are for the CEO only; the others find an account by search
  const mo = today().slice(0, 7);
  const [moves, B0, BM] = await Promise.all([fetchAll(() => S.sb.from('acc_moves').select('*').eq('state', 'posted').in('move_type', ['out_invoice', 'in_invoice'])), see ? accBalances(null, null) : {}, see ? accBalances(mo + '-01', today()) : {}]);
  const bal = id => { const b = B0[id]; return b ? b.open + b.d - b.c : 0; };
  const sumType = t => ACC.accs.filter(a => a.type === t).reduce((a, x) => a + bal(x.id), 0);
  const vatOut = accBy('201300'), vatIn = accBy('104400');
  const vm = (acc, sign) => acc && BM[acc.id] ? sign * (BM[acc.id].c - BM[acc.id].d) : 0;
  const open = (t) => moves.filter(m => m.move_type === t && resid(m) > 0.01);
  const overdue = open('out_invoice').filter(m => m.due_date && m.due_date < today());
  $('#page').innerHTML = `<div class="page-head"><h1>${L('الحسابات', 'Accounting')}</h1><div class="grow"></div><button class="btn green" id="ad-inv">+ ${MT.out_invoice}</button><button class="btn ghost" id="ad-bill">+ ${MT.in_invoice}</button></div>
    <div class="filters"><div style="min-width:340px"><label>${L('رصيد حساب: اكتب اسم الحساب أو رقمه', 'Account balance: type the account name or number')}</label><input type="search" id="ad-q" autocomplete="off"><div id="ad-hits"></div></div></div>
    ${see ? `<div class="kpis"><div class="kpi"><div class="v num">${money(sumType('asset_cash'))}</div><div class="l">${L('البنك والصندوق', 'Bank & cash')}</div></div>
      <div class="kpi"><div class="v num">${money(sumType('asset_receivable'))}</div><div class="l">${L('مستحق من العملاء', 'Receivables')}</div></div>
      <div class="kpi"><div class="v num">${money(-sumType('liability_payable'))}</div><div class="l">${L('مستحق للموردين', 'Payables')}</div></div>
      <div class="kpi"><div class="v num">${money(vatOut && vatIn && vatOut.id === vatIn.id ? vm(vatOut, 1) : vm(vatOut, 1) - vm(vatIn, -1))}</div><div class="l">${L('ضريبة الشهر المستحقة', 'VAT due this month')}</div></div></div>` : ''}
    <h3 class="sec">${L('فواتير متأخرة', 'Overdue invoices')} (${overdue.length})</h3><div id="ad-od"></div>`;
  const pn = id => ACC.partners.find(p => p.id === id)?.name || '';
  accSearchBox($('#ad-q'), $('#ad-hits'), a => accLedger(a.id));
  grid($('#ad-od'), { rows: overdue, footer: see, onRow: m => editMove(m), cols: [{ key: 'name', label: L('الرقم', 'Number') }, { key: 'p', label: L('العميل', 'Customer'), f: m => esc(pn(m.partner_id)) },
    { key: 'due_date', label: L('الاستحقاق', 'Due') }, ...(see ? [{ key: 'res', label: L('المتبقي', 'Residual'), num: true, sum: true, v: m => resid(m), f: m => `<span class="num neg">${money(resid(m))}</span>` }] : [])] });
  $('#ad-inv').onclick = () => editMove(null, 'out_invoice'); $('#ad-bill').onclick = () => editMove(null, 'in_invoice');
}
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
    ...(types.includes('out_invoice') ? [{ key: 'ded', label: L('الخصومات', 'Deductions'), num: true, sum: true, v: invDeduct }, { key: 'net', label: L('الصافي بعد الخصومات', 'Net after deductions'), num: true, sum: true, v: m => hal(nz(m.amount_total) - invDeduct(m)) }] : []),
    { key: 'res', label: L('المتبقي', 'Due'), num: true, sum: true, v: m => ['out_invoice', 'in_invoice'].includes(m.move_type) && m.state === 'posted' ? resid(m) : 0 },
    { key: 'state', label: L('الحالة', 'Status'), f: m => `<span class="pill ${m.state === 'posted' ? 'in' : m.state === 'draft' ? 'gray' : 'out'}">${esc({ draft: L('مسودة', 'Draft'), posted: L('مرحّل', 'Posted'), cancelled: L('ملغي', 'Cancelled') }[m.state])}</span>` }] });
  const filter = () => { const st = $('#mv-st').value, p = $('#mv-p').value, q = $('#mv-q').value.trim().toLowerCase();
    g.set(moves.filter(m => (!st || m.state === st) && (!p || m.project_no === p) && (!q || [m.name, m.ref, pn(m.partner_id)].some(v => String(v || '').toLowerCase().includes(q))))); };
  ['mv-st', 'mv-p'].forEach(id => $('#' + id).onchange = filter); $('#mv-q').oninput = filter; filter();
  $$('[data-nm]').forEach(b => b.onclick = () => editMove(null, b.dataset.nm));
}
async function pageCoA() {
  await accLoad();
  const B0 = await accBalances(null, null);
  const bal = id => { const b = B0[id]; return b ? b.open + b.d - b.c : 0; };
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
    const { error } = await S.sb.from('acc_partners').insert(rows); if (error) return fail(error); toast(rows.length + ' ✔'); go('acc_pdata');
  };
}
async function pageAccReports() {
  await accLoad();
  const from0 = S._af || today().slice(0, 4) + '-01-01', to0 = S._at || today();
  $('#page').innerHTML = `<div class="page-head"><h1>${L('التقارير المالية', 'Financial reports')}</h1></div>
    <div class="filters"><div><label>${L('من', 'From')}</label><input type="date" id="ar-f" value="${from0}"></div><div><label>${L('إلى', 'To')}</label><input type="date" id="ar-t" value="${to0}"></div>
      <div><label>${L('المشروع', 'Project')}</label><select id="ar-p">${projOptions('')}</select></div>
      <div><label>${L('الحساب (وكل اللي تحته)', 'Account (and below)')}</label><select id="ar-a"><option value="">${L('الكل', 'All')}</option>${coaOpts(S._aa || '', true)}</select></div>
      <div><label>${L('المستوى', 'Level')}</label><select id="ar-lv"><option value="">${L('تفصيلي', 'Detail')}</option>${[1, 2, 3, 4].map(n => `<option value="${n}" ${String(S._alv || '') === String(n) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>${L('الشريك', 'Partner')}</label><select id="ar-pt"><option value="">${L('الكل', 'All')}</option>${ACC.partners.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div></div>
    <div class="tabs"><a data-r="tb" class="active">${L('ميزان المراجعة', 'Trial balance')}</a><a data-r="pl">${L('قائمة الدخل', 'Profit & loss')}</a><a data-r="bs">${L('الميزانية العمومية', 'Balance sheet')}</a>
      <a data-r="vat">${L('إقرار الضريبة', 'VAT return')}</a><a data-r="age">${L('أعمار الديون', 'Aged balances')}</a></div><div id="ar-b"></div>`;
  let rep = 'tb';
  const run = async () => {
    S._af = $('#ar-f').value; S._at = $('#ar-t').value; S._aa = $('#ar-a').value; S._alv = $('#ar-lv').value; const pj = $('#ar-p').value, pt = Number($('#ar-pt').value) || 0;
    const BB = await accBalances(S._af, S._at, pj, pt), ids = S._aa ? coaSubtree(Number(S._aa)) : null, B = $('#ar-b');
    const bb = id => (!ids || ids.has(id)) && BB[id] || { open: 0, d: 0, c: 0 };
    const row = a => { const b = bb(a.id); return { code: a.code, name: L(a.name_ar || a.name, a.name), type: a.type, open: b.open, d: b.d, c: b.c }; };
    const rows = ACC.accs.map(row).map(r => ({ ...r, end: r.open + r.d - r.c })).filter(r => r.open || r.d || r.c);
    if (rep === 'tb') { B.innerHTML = '<div id="g"></div>'; const lv = Number(S._alv) || 0; let tr = rows;
      if (lv) { const by = {}; rows.forEach(r => { const a = coaAt(ACC.accs.find(x => x.code === r.code), lv); const k = a.code; const o = by[k] = by[k] || { code: a.code, name: L(a.name_ar || a.name, a.name), type: a.type, open: 0, d: 0, c: 0, end: 0 }; o.open += r.open; o.d += r.d; o.c += r.c; o.end += r.end; }); tr = Object.values(by).sort((a, b) => a.code.localeCompare(b.code)); }
      grid($('#g', B), { rows: tr, footer: true, cols: [{ key: 'code', label: L('الكود', 'Code') }, { key: 'name', label: L('الحساب', 'Account') }, { key: 'open', label: L('أول المدة', 'Opening'), num: true, sum: true },
      { key: 'd', label: L('مدين', 'Debit'), num: true, sum: true }, { key: 'c', label: L('دائن', 'Credit'), num: true, sum: true }, { key: 'end', label: L('الرصيد', 'Balance'), num: true, sum: true }] }); }
    if (rep === 'pl') { const pl = rows.filter(r => isIncome(r.type) || isExpense(r.type)).map(r => ({ ...r, v: -(r.d - r.c) }));
      const inc = pl.filter(r => isIncome(r.type)), cogs = pl.filter(r => r.type === 'expense_direct_cost'), exp = pl.filter(r => isExpense(r.type) && r.type !== 'expense_direct_cost');
      const s = a => a.reduce((x, r) => x + r.v, 0), sec = (t, a) => `<tr class="hd"><td colspan="2"><b>${t}</b></td></tr>${a.map(r => `<tr><td>${esc(r.code)} ${esc(r.name)}</td><td class="num">${money(Math.abs(r.v))}</td></tr>`).join('')}`;
      B.innerHTML = `<table class="grid rep">${sec(L('الإيرادات', 'Revenue'), inc)}<tr><td><b>${L('إجمالي الإيرادات', 'Total revenue')}</b></td><td class="num"><b>${money(s(inc))}</b></td></tr>
        ${sec(L('تكلفة الإيرادات', 'Cost of revenue'), cogs)}<tr><td><b>${L('مجمل الربح', 'Gross profit')}</b></td><td class="num"><b>${money(s(inc) + s(cogs))}</b></td></tr>
        ${sec(L('المصروفات', 'Expenses'), exp)}<tr class="tot"><td><b>${L('صافي الربح', 'Net profit')}</b></td><td class="num"><b>${money(s(inc) + s(cogs) + s(exp))}</b></td></tr></table>`; }
    if (rep === 'bs') { const all = ACC.accs.map(a => { const b = bb(a.id); return { ...a, b: b.open + b.d - b.c }; }).filter(a => Math.abs(a.b) > 0.004);
      const ass = all.filter(a => a.type.startsWith('asset')), lia = all.filter(a => a.type.startsWith('liability')), eq = all.filter(a => a.type.startsWith('equity'));
      const pnl = -all.filter(a => isIncome(a.type) || isExpense(a.type)).reduce((x, a) => x + a.b, 0);
      const s = (a, sg) => a.reduce((x, r) => x + sg * r.b, 0), sec = (t, a, sg) => `<tr class="hd"><td colspan="2"><b>${t}</b></td></tr>${a.map(r => `<tr><td>${esc(r.code)} ${esc(L(r.name_ar || r.name, r.name))}</td><td class="num">${money(sg * r.b)}</td></tr>`).join('')}`;
      B.innerHTML = `<table class="grid rep">${sec(L('الأصول', 'Assets'), ass, 1)}<tr class="tot"><td><b>${L('إجمالي الأصول', 'Total assets')}</b></td><td class="num"><b>${money(s(ass, 1))}</b></td></tr>
        ${sec(L('الخصوم', 'Liabilities'), lia, -1)}${sec(L('حقوق الملكية', 'Equity'), eq, -1)}<tr><td>${L('أرباح السنة الحالية', 'Current year earnings')}</td><td class="num">${money(pnl)}</td></tr>
        <tr class="tot"><td><b>${L('إجمالي الخصوم وحقوق الملكية', 'Total liabilities & equity')}</b></td><td class="num"><b>${money(s(lia, -1) + s(eq, -1) + pnl)}</b></td></tr></table>`; }
    if (rep === 'gl') { const L2 = (await accLedgerQ(ids, S._af, S._at, pj, pt)).rows.map(l => ({ ...l, acc: accName(l.account_id), mv: l.doc }));
      B.innerHTML = '<div id="g"></div>'; grid($('#g', B), { rows: L2, footer: true, cols: [{ key: 'line_date', label: L('التاريخ', 'Date') }, { key: 'mv', label: L('المستند', 'Document') }, { key: 'acc', label: L('الحساب', 'Account') },
        { key: 'label', label: L('البيان', 'Label') }, { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'debit', label: L('مدين', 'Debit'), num: true, sum: true }, { key: 'credit', label: L('دائن', 'Credit'), num: true, sum: true }] }); }
    if (rep === 'vat') { const o = accBy('201300'), i = accBy('104400'), one = o && i && o.id === i.id, ov = one ? bb(o.id).c : o ? bb(o.id).c - bb(o.id).d : 0, iv = one ? bb(i.id).d : i ? bb(i.id).d - bb(i.id).c : 0;
      // on the single VAT account a purchase return (or a cancelled purchase) is a credit, but it reduces the input VAT; it is not output VAT
      const purCr = one ? (await accLedgerQ([o.id], S._af, S._at, pj, pt)).rows.filter(l => l.move_type === 'in_refund' || (l.move_type === 'entry' && /^(عكس|Reversal of) BILL\//.test(l.ref || ''))).reduce((t, l) => t + nz(l.credit), 0) : 0;
      const isPur = r => r.type === 'income_other' && /مكتسب|مردود.*مشتريات/.test(ACC.accs.find(a => a.code === r.code)?.name_ar || '');   // they reduce the purchases, they are not sales
      const inc = rows.filter(r => isIncome(r.type) && !isPur(r)).reduce((a, r) => a + r.c - r.d, 0), pur = rows.filter(r => isExpense(r.type) || r.type === 'asset_fixed' || isPur(r)).reduce((a, r) => a + r.d - r.c, 0);
      B.innerHTML = `<table class="grid rep"><tr class="hd"><td colspan="3"><b>${L('إقرار ضريبة القيمة المضافة', 'VAT return')} (${S._af} → ${S._at})</b></td></tr>
        <tr><td>${L('المبيعات الخاضعة للنسبة الأساسية 15%', 'Standard rated sales 15%')}</td><td class="num">${money(inc)}</td><td class="num">${money(ov - purCr)}</td></tr>
        <tr><td>${L('المشتريات الخاضعة للنسبة الأساسية 15%', 'Standard rated purchases 15%')}</td><td class="num">${money(pur)}</td><td class="num">${money(iv - purCr)}</td></tr>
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
  ['ar-f', 'ar-t', 'ar-p', 'ar-a', 'ar-lv', 'ar-pt'].forEach(id => $('#' + id).onchange = () => run().catch(fail));
  run().catch(fail);
}
async function pageCostCentres() {
  await accLoad();
  const [ls, pos, hrs, emps] = await Promise.all([fetchAll(() => S.sb.from('acc_lines').select('account_id,debit,credit,project_no')), fetchAll(() => S.sb.from('v_pos').select('*')).catch(() => []),
    fetchAll(() => S.sb.from('work_hours').select('project_no,hours,employee_id,person_id')).catch(() => []), fetchAll(() => S.sb.from('employees').select('id,salary,profile_id')).catch(() => [])]);
  const rate = h => { const e = emps.find(x => (h.employee_id && x.id === h.employee_id) || (h.person_id && x.profile_id === h.person_id)); return e ? nz(e.salary) / HOURS_MONTH : 0; };
  const T = id => ACC.accs.find(a => a.id === id)?.type || '';
  const codes = [...new Set([...ls.map(l => l.project_no), ...pos.map(p => p.project_no), ...hrs.map(h => h.project_no)].filter(Boolean))].filter(c => S.projMap[c] !== undefined).sort();   // 2.16: projects only — RFQ numbers are in "before award"
  const rows = codes.map(c => { const L1 = ls.filter(l => l.project_no === c);
    const rev = L1.filter(l => isIncome(T(l.account_id))).reduce((a, l) => a + nz(l.credit) - nz(l.debit), 0), cost = L1.filter(l => isExpense(T(l.account_id))).reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0);
    const po = pos.filter(p => p.project_no === c && p.status !== 'cancelled'), lab = hrs.filter(h => h.project_no === c).reduce((a, h) => a + nz(h.hours) * rate(h), 0);
    return { c, name: pname(c), rev, cost, po: po.reduce((a, p) => a + nz(p.total), 0), poInv: po.reduce((a, p) => a + nz(p.invoice_amount), 0), nPo: po.length, lab, profit: rev - cost - lab }; });
  $('#page').innerHTML = `<div class="page-head"><h1>${L('مراكز التكلفة', 'Cost centres')}</h1></div>${ccTabs('proj')}<div id="cc-g"></div>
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
      <td>${p.invoice_path ? `<span class="link" data-ci="${i}">${esc(p.invoice_no || '🧾')}</span>${drvA(p.invoice_path)} ${money(p.invoice_amount)}` : esc(p.invoice_no || '')}</td><td>${p.dn_path ? `<span class="link" data-cd="${i}">🚚</span>${drvA(p.dn_path)}` : ''}</td></tr>`).join('') || `<tr><td colspan="6" class="empty">—</td></tr>`}</tbody></table>
    <h3 class="sec">${L('المستندات المحاسبية', 'Accounting documents')}</h3><table class="grid"><tbody>${mvs.map(v => `<tr><td class="ltr">${esc(v.name || 'Draft')}</td><td>${esc(MT[v.move_type])}</td><td class="num">${esc(v.move_date)}</td><td class="num">${money(v.amount_total)}</td><td>${esc(v.state)}</td></tr>`).join('') || `<tr><td class="empty">—</td></tr>`}</tbody></table>` });
  $$('[data-ci]', m.el).forEach(a => a.onclick = () => downloadPath(pos[Number(a.dataset.ci)].invoice_path)); $$('[data-cd]', m.el).forEach(a => a.onclick = () => downloadPath(pos[Number(a.dataset.cd)].dn_path));
}

// ── from acc2.js ──
// 2.16: what the tax invoice needs and is still empty
function partnerMissing(p) { const out = []; if (!p) return out;
  const need = [['vat_no', L('الرقم الضريبي', 'VAT no.')], ['street', L('الشارع', 'street')], ['district', L('الحي', 'district')], ['city', L('المدينة', 'city')], ['building_no', L('رقم المبنى', 'building no.')], ['postal_code', L('الرمز البريدي', 'postal code')]];
  need.forEach(([k, t]) => { if (!String(p[k] ?? '').trim()) out.push(t); }); return out; }
function editPartner(p, after) {
  const f = (k, lb, sp) => `<div class="field ${sp ? 'span2' : ''}"><label>${lb}</label><input id="pp-${k}" value="${esc(p?.[k] ?? '')}"></div>`;
  const m = modal({ wide: true, title: p ? p.name : L('شريك جديد', 'New partner'), body: `<div class="form-grid">${f('name', L('الاسم (English)', 'Name (English)'), 1)}${f('name_ar', L('الاسم بالعربي', 'Name (Arabic)'), 1)}
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="pp-kind"><option value="customer">${L('عميل', 'Customer')}</option><option value="vendor" ${p?.kind === 'vendor' ? 'selected' : ''}>${L('مورد', 'Vendor')}</option><option value="both" ${p?.kind === 'both' ? 'selected' : ''}>${L('الاتنين', 'Both')}</option></select></div>
      ${f('vat_no', L('الرقم الضريبي', 'VAT No.'))}${f('cr_no', L('السجل التجاري', 'C.R'))}${f('phone', L('التليفون', 'Phone'))}${f('email', 'Email')}${f('payment_days', L('مدة السداد (يوم)', 'Payment days'))}${f('credit_limit', L('حد الائتمان SAR (فاضي = مفتوح)', 'Credit limit SAR (empty = none)'))}</div>
    <h3 class="sec">${L('العنوان الوطني (مطلوب في الفاتورة الضريبية)', 'National address (needed on the tax invoice)')}</h3><div class="form-grid">
      ${f('street', L('الشارع', 'Street'))}${f('district', L('الحي', 'District'))}${f('city', L('المدينة', 'City'))}${f('building_no', L('رقم المبنى', 'Building no.'))}${f('postal_code', L('الرمز البريدي', 'Postal code'))}${f('additional_no', L('الرقم الإضافي', 'Additional no.'))}${f('unit_no', L('الوحدة', 'Unit'))}${f('address', L('عنوان إضافي', 'Other address'), 1)}</div>`,
    foot: `<button class="btn green" id="pp-ok">${L('حفظ', 'Save')}</button>` });
  $('#pp-ok', m.el).onclick = async () => {
    const row = {}; ['name', 'name_ar', 'vat_no', 'cr_no', 'phone', 'email', 'street', 'district', 'city', 'building_no', 'postal_code', 'additional_no', 'unit_no', 'address'].forEach(k => { row[k] = $('#pp-' + k, m.el).value.trim() || null; });
    row.kind = $('#pp-kind', m.el).value; row.payment_days = $('#pp-payment_days', m.el).value ? Number($('#pp-payment_days', m.el).value) : null; row.credit_limit = $('#pp-credit_limit', m.el).value ? Number($('#pp-credit_limit', m.el).value) : null;
    if (!row.name) return toast(L('الاسم مطلوب', 'Name is required'), true);
    if (row.vat_no && !/^3\d{13}3$/.test(row.vat_no)) toast(L('تنبيه: الرقم الضريبي السعودي 15 رقم يبدأ وينتهي بـ 3', 'Note: a Saudi VAT number is 15 digits starting and ending with 3'), true);
    const { error } = p ? await S.sb.from('acc_partners').update(row).eq('id', p.id) : await S.sb.from('acc_partners').insert(row); if (error) return fail(error); m.close(); await accLoad(); if (after) { after(); toast(L('اتحفظ ✔ — وبقى عند المبيعات كمان', 'Saved ✔ — Sales sees it too')); } else go(S.page);
  };
}
async function partnerData() {
  await accLoad();
  const [ls, mvs] = await Promise.all([fetchAll(() => S.sb.from('acc_lines').select('*')), fetchAll(() => S.sb.from('acc_moves').select('*').eq('state', 'posted'))]);
  return { ls, mvs };
}
async function pageAccounts(kind) {
  const sale = kind === 'customer', { ls, mvs } = await partnerData();
  const arSet = ctlIds(sale), retAcc = accBy('102200')?.id;
  let pos = []; if (!sale) pos = await fetchAll(() => S.sb.from('v_pos').select('*').in('status', ['approved', 'sent', 'closed'])).catch(() => []);
  const parts = ACC.partners.filter(p => p.kind === kind || p.kind === 'both');
  const rows = parts.map(p => { const L1 = ls.filter(l => l.partner_id === p.id), bal = L1.filter(l => arSet.has(l.account_id)).reduce((a, l) => a + (sale ? 1 : -1) * (nz(l.debit) - nz(l.credit)), 0);
    const open = mvs.filter(m => m.partner_id === p.id && m.move_type === (sale ? 'out_invoice' : 'in_invoice') && resid(m) > 0.01);
    const over = open.filter(m => m.due_date && m.due_date < today()).reduce((a, m) => a + resid(m), 0), soon = open.filter(m => m.due_date && m.due_date > today() && daysTo(m.due_date) <= 30).reduce((a, m) => a + resid(m), 0), now = open.filter(m => m.due_date === today()).reduce((a, m) => a + resid(m), 0);   // 2.24: due today apart (cash bills)
    const inv = mvs.filter(m => m.partner_id === p.id && m.move_type === (sale ? 'out_invoice' : 'in_invoice')).reduce((a, m) => a + nz(m.amount_total), 0);
    const ret = sale ? L1.filter(l => l.account_id === retAcc).reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0) : 0;
    const pp = pos.filter(x => x.supplier_id && x.supplier_id === p.supplier_id), poTot = pp.reduce((a, x) => a + nz(x.total), 0);
    const billed = mvs.filter(m => m.partner_id === p.id && m.move_type === 'in_invoice' && m.po_id).reduce((a, m) => a + nz(m.amount_total), 0);
    return { p, name: p.name, bal, over, soon, now, inv, ret, poTot, notBilled: Math.max(0, poTot - billed), terms: [...new Set(pp.map(x => x.payment_terms).filter(Boolean))].join(' / ') }; })
    ;
  const allRows = rows; S._paOnly = S._paOnly || {};   // 2.16: every customer / vendor is listed; a filter shows only those with a balance
  const onlyBal = !!S._paOnly[kind]; if (onlyBal) { const keep = allRows.filter(r => Math.abs(r.bal) > 0.009 || r.over); allRows.length = 0; allRows.push(...keep); }
  $('#page').innerHTML = `<div class="page-head"><h1>${sale ? L('حسابات العملاء', 'Customer accounts') : L('حسابات الموردين', 'Vendor accounts')}</h1><div class="grow"></div>
      <select id="pa-f" class="btn ghost" style="padding:6px"><option value="all">${sale ? L('كل العملاء', 'All customers') : L('كل الموردين', 'All vendors')} (${parts.length})</option><option value="bal" ${onlyBal ? 'selected' : ''}>${L('بس اللي عليهم رصيد', 'Only with a balance')}</option></select>
      </div>
    <div class="kpis"><div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.bal, 0))}</div><div class="l">${sale ? L('إجمالي المستحق من العملاء', 'Total receivable') : L('إجمالي المستحق للموردين', 'Total payable')}</div></div>
      <div class="kpi"><div class="v num neg">${money(rows.reduce((a, r) => a + r.over, 0))}</div><div class="l">${L('متأخر عن الاستحقاق', 'Overdue')}</div></div>
      <div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.now, 0))}</div><div class="l">${L('مستحق النهارده (كاش / فوري)', 'Due today (cash / immediate)')}</div></div>
      <div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.soon, 0))}</div><div class="l">${L('مستحق خلال 30 يوم (من بكرة)', 'Due within 30 days (from tomorrow)')}</div></div>
      ${sale ? `<div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.ret, 0))}</div><div class="l">${L('ضمان أعمال محتجز', 'Retention held')}</div></div>` : `<div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.notBilled, 0))}</div><div class="l">${L('أوامر شراء لسه ما اتفوترتش', 'PO value not yet billed')}</div></div>`}</div>
    <div id="pa-g"></div>`;
  grid($('#pa-g'), { rows, footer: true, onRow: r => partnerStatement(r.p, kind), cols: [{ key: 'name', label: sale ? L('العميل', 'Customer') : L('المورد', 'Vendor'), f: r => `<b>${esc(r.name)}</b>${partnerMissing(r.p).length ? ` <span class="pill warn" data-pfix="${r.p.id}" title="${esc(partnerMissing(r.p).join('، '))}">⚠ ${L('بيانات ناقصة', 'data missing')}</span>` : ''}` },
    { key: 'inv', label: L('إجمالي الفواتير', 'Invoiced'), num: true, sum: true }, ...(sale ? [{ key: 'ret', label: L('ضمان أعمال', 'Retention'), num: true, sum: true }] : [{ key: 'poTot', label: L('أوامر الشراء', 'POs'), num: true, sum: true }, { key: 'terms', label: L('شروط الدفع', 'Terms') }]),
    { key: 'bal', label: L('الرصيد المستحق', 'Balance due'), num: true, sum: true, f: r => `<b class="num">${money(r.bal)}</b>` }, { key: 'over', label: L('متأخر', 'Overdue'), num: true, sum: true, f: r => r.over ? `<b class="num neg">${money(r.over)}</b>` : '' },
    { key: 'now', label: L('النهارده', 'Today'), num: true, sum: true, f: r => r.now ? `<b class="num">${money(r.now)}</b>` : '' }, { key: 'soon', label: L('خلال 30 يوم', 'Next 30 days'), num: true, sum: true }] });
  $$('[data-pfix]').forEach(x => x.onclick = e => { e.stopPropagation(); editPartner(ACC.partners.find(p => p.id === Number(x.dataset.pfix)), () => pageAccounts(kind)); });
  $('#pa-f').onchange = e => { S._paOnly[kind] = e.target.value === 'bal'; pageAccounts(kind); };
}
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

// ── from r3.js ──
{ const _pa = pageAccounts; pageAccounts = async function (kind) { await _pa(kind); if (kind !== 'vendor') return;
    const pend = await fetchAll(() => S.sb.from('v_pos').select('*').eq('invoice_status', 'pending').order('id')).catch(() => []);
    if (!pend.length) return;
    $('#page .page-head')?.insertAdjacentHTML('afterend', `<div class="card"><h3 class="sec" style="margin-top:0">🧾 ${L('فواتير موردين وصلت — راجعها واعتمدها', 'Supplier invoices received — check and approve')} (${pend.length})</h3><div id="vi-g"></div></div>`);
    grid($('#vi-g'), { rows: pend, footer: true, onRow: p => reviewVendorInvoice(p.id), cols: [{ key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'invoice_no', label: L('رقم الفاتورة', 'Invoice no.'), f: p => `<b class="ltr">${esc(p.invoice_no || '')}</b>` },
      { key: 'invoice_date', label: L('التاريخ', 'Date'), f: p => `<span class="num">${esc(p.invoice_date || '')}</span>` }, { key: 'po_no', label: 'PO', f: p => `<span class="ltr">${esc(p.po_no)}</span>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no || '')}</span>` },
      { key: 'invoice_amount', label: L('الفاتورة', 'Invoice'), num: true, sum: true }, { key: 'total', label: L('أمر الشراء', 'PO'), num: true, sum: true },
      { key: 'd', label: '', f: p => Math.abs(nz(p.invoice_amount) - nz(p.total)) > 1 ? `<span class="pill out">≠ ${money(nz(p.invoice_amount) - nz(p.total))}</span>` : `<span class="pill in">=</span>` }] }); }; }
const IR_ST = { requested: [L('عند الحسابات', 'With accounts'), 'ret'], issued: [L('الفاتورة اتصدرت', 'Invoice issued'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
async function pageInvReqs() {
  const reqs = await fetchAll(() => S.sb.from('invoice_requests').select('*').order('id', { ascending: false }));
  $('#page').innerHTML = `<div class="page-head"><h1>🧾 ${L('طلبات الفواتير من مديري المشاريع', 'Invoice requests from project managers')}</h1></div><div id="iq-g"></div>`;
  grid($('#iq-g'), { rows: reqs, footer: true, onRow: r => irOpen(r), cols: [{ key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 10))}</span>` },
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<b class="ltr">${esc(r.project_no)}</b> ${esc(pname(r.project_no))}` }, { key: 'milestone', label: L('المرحلة', 'Milestone'), f: r => esc(MILESTONES[r.milestone] || r.milestone) },
    { key: 'pct', label: '%', num: true }, { key: 'amount', label: L('القيمة قبل الضريبة', 'Amount before VAT'), num: true, sum: true }, { key: 'requested_by_name', label: L('طلبه', 'By') },
    { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${IR_ST[r.status][1]}">${esc(IR_ST[r.status][0])}</span>` }, { key: 'x', label: '', f: r => r.status === 'requested' ? `<span class="link">${L('إصدار ›', 'Issue ›')}</span>` : r.status === 'issued' ? `<span class="link">🧾 ${L('الفاتورة', 'Invoice')}</span>` : r.status === 'proforma' ? `<span class="link">📄 PI</span>` : '' }] });
}
async function collectPayment(c, amount, date, method) {
  await accLoad();
  const { data: mv } = await S.sb.from('acc_moves').select('*').eq('id', c.move_id).single();
  const jr = ACC.jrn.find(j => j.type === 'bank') || ACC.jrn.find(j => j.type === 'cash');
  const D = { move_type: 'in_payment', journal_id: jr?.id || null, partner_id: mv.partner_id, project_no: mv.project_no, ref: (mv.name || '') + (method ? ' — ' + method : ''), amount_total: amount };
  const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'in_payment' });
  await accPost({ name: nm, move_type: 'in_payment', journal_id: D.journal_id, move_date: date, partner_id: mv.partner_id, project_no: mv.project_no, ref: D.ref,
    amount_untaxed: amount, amount_tax: 0, amount_total: amount, state: 'posted' }, journalLines(D, true));
  await applyPayment(mv.id, amount);
}
async function pageAccCollect() {
  await collExpire();
  const all = await fetchAll(() => S.sb.from('collections').select('*').order('due_date'));
  const claims = all.filter(c => c.status === 'claimed'), acc = all.filter(c => c.owner === 'accounts' && c.status === 'open'), withSales = all.filter(c => c.owner === 'sales' && c.status === 'open');
  $('#page').innerHTML = `<div class="page-head"><h1>💰 ${L('التحصيل', 'Collections')}</h1></div>
    <h3 class="sec">✔ ${L('السيلز بيقول حصّل — أكّد إن الفلوس وصلت', 'Sales report a collection — confirm the money arrived')} (${claims.length})</h3><div id="ac-c"></div>
    <h3 class="sec">⏰ ${L('عدّت 30 يوم — الحسابات هي اللي بتحصلها', 'Past 30 days — collected by accounts')} (${acc.length})</h3><div id="ac-a"></div>
    <h3 class="sec">${L('مع السيلز (جوه الـ 30 يوم)', 'With sales (within 30 days)')} (${withSales.length})</h3><div id="ac-s"></div>`;
  const base = [{ key: 'inv_no', label: L('الفاتورة', 'Invoice'), f: c => `<b class="ltr">${esc(c.inv_no || '')}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: c => `<span class="ltr">${esc(c.project_no || '')}</span>` },
    { key: 'partner_name', label: L('العميل', 'Client') }, { key: 'amount', label: L('المبلغ', 'Amount'), num: true, sum: true }, { key: 'sales_name', label: L('السيلز', 'Sales') }, { key: 'due_date', label: L('آخر ميعاد', 'Deadline'), f: c => `<span class="num">${esc(c.due_date)}</span> ${collPill(c)}` }];
  grid($('#ac-c'), { rows: claims, footer: true, cols: base.concat([{ key: 'claim_amount', label: L('اللي اتحصّل', 'Reported'), num: true }, { key: 'claim_date', label: L('في', 'On'), f: c => `<span class="num">${esc(c.claim_date || '')}</span> ${esc(c.claim_method || '')}` },
    { key: 'x', label: '', f: c => `<button class="btn green sm" data-ok="${c.id}">✔ ${L('الفلوس وصلت', 'Money received')}</button> <button class="btn red sm" data-no="${c.id}">✖</button>` }]) });
  grid($('#ac-a'), { rows: acc, footer: true, cols: base.concat([{ key: 'x', label: '', f: c => `<button class="btn green sm" data-ac="${c.id}">✔ ${L('تم التحصيل', 'Collected')}</button>` }]) });
  grid($('#ac-s'), { rows: withSales, footer: true, cols: base });
  const find = id => all.find(c => c.id === Number(id)), by = ME().full_name || null;
  $$('[data-ok]').forEach(b => b.onclick = async () => { const c = find(b.dataset.ok); if (!(await confirmBox(`${L('تأكيد إن', 'Confirm that')} ${money(c.claim_amount)} ${L('وصلت للحساب؟ هتدخل في رصيد', 'arrived? It will be credited to')} ${c.sales_name || ''}`))) return;
    try { await collectPayment(c, nz(c.claim_amount), c.claim_date || today(), c.claim_method);
      await S.sb.from('collections').update({ status: 'collected', collected_amount: c.claim_amount, collected_at: new Date().toISOString(), confirmed_by_name: by, credited_to: c.sales_name || 'sales' }).eq('id', c.id);
      toast('✔'); refreshInbox(); pageAccCollect(); } catch (e) { fail(e); } });
  $$('[data-no]').forEach(b => b.onclick = async () => { const c = find(b.dataset.no); const n = await prompt2(L('ليه؟ (الفلوس موصلتش…)', 'Why? (money not received…)'), ''); if (n === null) return;
    await S.sb.from('collections').update({ status: 'open', reject_note: n || L('الحسابات: الفلوس موصلتش', 'Accounts: money not received') }).eq('id', c.id); refreshInbox(); pageAccCollect(); });
  $$('[data-ac]').forEach(b => b.onclick = async () => { const c = find(b.dataset.ac); const a = await prompt2(L('المبلغ اللي اتحصّل', 'Amount collected'), String(nz(c.amount))); if (a === null) return;
    try { await collectPayment(c, nz(a), today(), null); await S.sb.from('collections').update({ status: 'collected', collected_amount: nz(a), collected_at: new Date().toISOString(), confirmed_by_name: by, credited_to: 'accounts' }).eq('id', c.id);
      toast('✔'); refreshInbox(); pageAccCollect(); } catch (e) { fail(e); } });
}

// ── from r6.js ──
async function bankBal() { const { data, error } = await S.sb.rpc('bank_balance'); if (error) throw error; return (data || [])[0] || {}; }
async function pageBank() {
  const ed = hasRole('accountant'); let b = {}; try { b = await bankBal(); } catch (e) { fail(e); }
  const from = b.opening_date;
  const [mv, jr, py, adj] = from ? await Promise.all([fetchAll(() => S.sb.from('acc_moves').select('id,name,move_type,move_date,amount_total,ref,project_no,journal_id,created_at').in('move_type', ['in_payment', 'out_payment']).eq('state', 'posted').gte('move_date', from).order('move_date')).catch(() => []),
    fetchAll(() => S.sb.from('acc_journals').select('id,type')).catch(() => []), fetchAll(() => S.sb.from('payrolls').select('month,total,paid_at,paid_by_name').eq('status', 'paid')).catch(() => []),
    fetchAll(() => S.sb.from('bank_adjustments').select('*').order('id')).catch(() => [])]) : [[], [], [], await fetchAll(() => S.sb.from('bank_adjustments').select('*').order('id')).catch(() => [])];
  const jt = Object.fromEntries(jr.map(j => [j.id, j.type])), op = adj.filter(a => a.kind === 'opening').pop();
  let rows = [];
  if (op) { rows.push({ d: op.adj_date, t: '🏦 ' + L('رصيد افتتاحي', 'Opening balance'), a: nz(op.amount), by: op.by_name, k: 0 });
    mv.filter(m => !m.journal_id || (jt[m.journal_id] || 'bank') === 'bank').forEach(m => rows.push({ d: m.move_date, t: `${m.move_type === 'in_payment' ? '⬇ ' + L('تحصيل', 'Collection') : '⬆ ' + L('صرف', 'Payment')} ${m.name || ''} ${m.ref || ''}`, a: m.move_type === 'in_payment' ? nz(m.amount_total) : -nz(m.amount_total), p: m.project_no, k: 1 }));
    py.filter(p => p.paid_at && p.paid_at.slice(0, 10) >= op.adj_date).forEach(p => rows.push({ d: p.paid_at.slice(0, 10), t: `💵 ${L('رواتب', 'Payroll')} ${p.month}`, a: -nz(p.total), by: p.paid_by_name, k: 1 }));
    adj.filter(a => a.kind === 'adjust' && (a.adj_date > op.adj_date || (a.adj_date === op.adj_date && a.id > op.id))).forEach(a => rows.push({ d: a.adj_date, t: `⚖ ${L('تسوية', 'Adjustment')}: ${a.reason}`, a: nz(a.amount), by: a.by_name, k: 1 })); }
  rows.sort((x, y) => x.k - y.k || (x.d > y.d ? 1 : x.d < y.d ? -1 : 0)); let run = 0; rows.forEach(r => { run += r.a; r.bal = run; }); rows.reverse();
  $('#page').innerHTML = `<div class="page-head"><h1>🏦 ${L('رصيد البنك', 'Bank balance')}</h1><div class="grow"></div>${ed ? `<button class="btn ghost" id="bk-op">${L('رصيد افتتاحي', 'Opening balance')}</button><button class="btn green" id="bk-adj">⚖ ${L('تسوية مع كشف البنك', 'Reconcile with the statement')}</button>` : ''}</div>
    <p class="muted">${L('حساب بنكي واحد. الرصيد = الافتتاحي + التحصيلات − المدفوعات (البيمنت شيت والرواتب) ± التسويات — بيتحسب أوتوماتيك.', 'One bank account. Balance = opening + collections − payments (payment sheets and payroll) ± adjustments — automatic.')}</p>
    ${b.balance == null ? `<div class="msg wait">${L('لسه مفيش رصيد افتتاحي — المحاسب يسجّله الأول', 'No opening balance yet — accounts records it first')}</div>` : `<div class="kpis">${kpi(money(b.balance), L('الرصيد المتاح', 'Available balance'), nz(b.balance) < 0 ? 'hot' : '')}${kpi(esc(dtL(b.last_at)), L('آخر تحديث', 'Last update'))}${kpi(money(b.opening), L('الافتتاحي', 'Opening') + ' ' + esc(b.opening_date || ''))}</div>
      ${daysOld(b.last_at) > 2 ? `<div class="msg wait">⏰ ${L('الرصيد ما اتحدّثش من أكتر من يومين — راجعه مع كشف البنك', 'The balance has not been updated for more than 2 days — check it against the bank statement')}</div>` : ''}`}<div id="bk-g"></div>`;
  grid($('#bk-g'), { rows, footer: false, cols: [{ key: 'd', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(r.d)}</span>` }, { key: 't', label: L('البيان', 'Description'), f: r => esc(r.t) + (r.p ? ` <span class="ltr muted">${esc(r.p)}</span>` : '') },
    { key: 'a', label: L('المبلغ', 'Amount'), f: r => `<span class="num ${r.a < 0 ? 'neg' : ''}">${money(r.a)}</span>` }, { key: 'bal', label: L('الرصيد', 'Balance'), f: r => `<b class="num">${money(r.bal)}</b>` }, { key: 'by', label: L('بواسطة', 'By') }] });
  const form = (kind) => { const m = modal({ title: kind === 'opening' ? L('الرصيد الافتتاحي', 'Opening balance') : L('تسوية مع كشف البنك', 'Reconcile with the bank statement'), body: `<div class="form-grid">
      <div class="field"><label>${kind === 'opening' ? L('الرصيد في البنك', 'Balance in the bank') : L('مبلغ التسوية (+ زيادة / − نقص)', 'Adjustment (+ / −)')}</label><input type="number" step="0.01" id="ba-a"></div>
      <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="ba-d" value="${today()}"></div>
      ${kind === 'adjust' ? `<div class="field span2"><label>${L('السبب *', 'Reason *')}</label><input id="ba-r" placeholder="${L('مثلاً: عمولة بنك، فرق كشف', 'e.g. bank fee, statement difference')}"></div>` : ''}</div>
      ${kind === 'adjust' && b.balance != null ? `<p class="muted">${L('الرصيد في السيستم', 'Balance in the system')}: <b class="num">${money(b.balance)}</b></p>` : ''}`, foot: `<button class="btn green" id="ba-ok">${L('حفظ', 'Save')}</button>` });
    $('#ba-ok', m.el).onclick = async () => { const a = Number($('#ba-a', m.el).value), d = $('#ba-d', m.el).value, r = kind === 'adjust' ? $('#ba-r', m.el).value.trim() : L('رصيد افتتاحي', 'Opening balance');
      if (!isFinite(a) || $('#ba-a', m.el).value === '' || !d || !r) return toast(L('كمّل البيانات', 'Complete the form'), true);
      const { error } = await S.sb.from('bank_adjustments').insert({ kind, amount: a, adj_date: d, reason: r, by_name: myName() }); if (error) return fail(error); m.close(); toast(L('اتسجل ✔', 'Saved ✔')); pageBank(); }; };
  if ($('#bk-op')) $('#bk-op').onclick = () => form('opening');
  if ($('#bk-adj')) $('#bk-adj').onclick = () => form('adjust');
}
function receiptGrid(el, rows, invName, again) {
  const conf = hasRole('accountant');
  grid(el, { rows, footer: true, cols: [{ key: 'rdate', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(r.rdate)}</span>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span>` },
    { key: 'amount', label: L('المبلغ', 'Amount'), num: true, sum: true }, { key: 'ref', label: L('المرجع', 'Reference') }, { key: 'inv', label: L('مقابل', 'Against'), f: r => r.inv_move_id ? esc(invName[r.inv_move_id] || L('فاتورة', 'Invoice')) : L('دفعة مقدمة', 'Advance') },
    { key: 'by_name', label: L('سجّلها', 'By') }, { key: 'f', label: L('الإيصال', 'Slip'), f: r => r.file_path ? `<span class="link" data-rf="${r.id}">🧾</span>${drvA(r.file_path)}` : `<span class="muted" title="${esc(dtL(r.declared_at))}">✍ ${L('إقرار', 'Declared')}: ${esc(r.declared_by_name || '')}</span>` },
    { key: 'confirmed', label: L('الحالة', 'Status'), f: r => r.confirmed ? `<span class="pill in">✔ ${r.self_declared ? L('اتأكدت', 'Confirmed') + ' — ' + esc(r.confirmed_by_name || '') : L('بإيصال', 'With slip')}</span>` : `<span class="pill warn">${L('مستنية تأكيد', 'Awaiting confirmation')}</span>${conf ? ` <button class="btn green sm" data-rc="${r.id}">✔ ${L('اتأكدت', 'Confirmed')}</button>` : ''}` }] });
  $$('[data-rf]', el).forEach(a => a.onclick = () => downloadPath(rows.find(r => r.id === Number(a.dataset.rf)).file_path));
  $$('[data-rc]', el).forEach(b => b.onclick = async e => { e.stopPropagation(); const { error } = await S.sb.from('sales_receipts').update({ confirmed: true, confirmed_by_name: myName(), confirmed_at: new Date().toISOString() }).eq('id', Number(b.dataset.rc)); if (error) return fail(error); toast('✔'); again(); });
}
async function pageReceipts() {
  const rs = await fetchAll(() => S.sb.from('sales_receipts').select('*').order('rdate', { ascending: false })).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>💰 ${L('الدفعات المحصّلة', 'Collected payments')}</h1></div><p class="muted">${L('الدفعات اللي اتسجلت من غير إيصال بتفضل "مستنية تأكيد" لحد ما المحاسب يدوس "اتأكدت" — الرصيد بيتحدث فوراً في الحالتين.', 'Payments recorded without a slip stay "awaiting confirmation" until accounts press "Confirmed" — the balance updates immediately either way.')}</p><div id="rcp-g"></div>`;
  rs.sort((a, b) => a.confirmed - b.confirmed);
  receiptGrid($('#rcp-g'), rs, {}, pageReceipts);
}

// ── from r12.js ──
const TERM_ON = { po: L('اعتماد أمر الشراء (مقدم)', 'PO approval (advance)'), receipt: L('الاستلام في المخزن / الموقع', 'Receipt in store / site'), invoice: L('فاتورة المورد', 'Supplier invoice'), date: L('تاريخ محدد', 'Fixed date') };
{ const _pa = pageAccounts; pageAccounts = async function (kind) { await _pa(kind); if (kind !== 'vendor') return;
    $('#vi-g')?.closest('.card')?.remove();
    const pend = await fetchAll(() => S.sb.from('po_invoices').select('*').eq('status', 'pending').order('id')).catch(() => []); if (!pend.length) return;
    const pos = await fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,supplier_name,total').in('id', [...new Set(pend.map(v => v.po_id))])).catch(() => []);
    const rows = pend.map(v => ({ ...v, ...(pos.find(p => p.id === v.po_id) || {}), id: v.id }));
    $('#page .page-head')?.insertAdjacentHTML('afterend', `<div class="card"><h3 class="sec" style="margin-top:0">🧾 ${L('فواتير موردين وصلت — راجعها واعتمدها', 'Supplier invoices received — check and approve')} (${rows.length})</h3><div id="vi-g2"></div></div>`);
    grid($('#vi-g2'), { rows, footer: true, onRow: r => reviewVendorInvoice(r.po_id, r.id), cols: [{ key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'inv_no', label: L('رقم الفاتورة', 'Invoice no.'), f: r => `<b class="ltr">${esc(r.inv_no || '')}</b>` },
      { key: 'inv_date', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(r.inv_date || '')}</span>` }, { key: 'po_no', label: 'PO', f: r => `<span class="ltr">${esc(r.po_no || '')}</span>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no || '')}</span>` },
      { key: 'amount', label: L('الفاتورة', 'Invoice'), num: true, sum: true }, { key: 'total', label: L('أمر الشراء', 'PO'), num: true }] }); }; }
{ const base = pageInvReqs; pageInvReqs = async function () { await base(); const ps = await fetchAll(() => S.sb.from('proformas').select('*').is('move_id', null).order('id', { ascending: false })).catch(() => []); if (!ps.length) return;
    $('#iq-g').insertAdjacentHTML('beforebegin', `<div class="card"><h3 class="sec" style="margin-top:0">📄 Proforma — ${L('تتحول لفاتورة ضريبية لما الفلوس تتحصل', 'convert to a tax invoice when paid')} (${ps.length})</h3><div id="pf-g"></div></div>`);
    grid($('#pf-g'), { rows: ps, footer: true, cols: [{ key: 'pi_no', label: 'PI', f: p => `<b class="ltr">${esc(p.pi_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no)}</span>` }, { key: 'pi_date', label: L('التاريخ', 'Date') },
      { key: 'amount_total', label: L('الإجمالي', 'Total'), num: true, sum: true }, { key: 'x', label: '', f: p => `<span class="link" data-pfp="${p.id}">PDF</span> · <button class="btn green sm" data-pfc="${p.id}">Convert to tax invoice</button>` }] });
    $$('[data-pfp]').forEach(a => a.onclick = () => printProforma(ps.find(p => p.id === Number(a.dataset.pfp))));
    $$('[data-pfc]').forEach(b => b.onclick = async () => { const p = ps.find(x => x.id === Number(b.dataset.pfc)); const { data: r } = await S.sb.from('invoice_requests').select('*').eq('id', p.ir_id).single();
      if (!(await confirmBox(`Convert ${p.pi_no} → ${L('فاتورة ضريبية بنفس البيانات؟', 'tax invoice with the same data?')}`))) return; try { await issueTaxFromRequest(r, p); } catch (e) { fail(e); } }); }; }
IR_ST.proforma = [L('Proforma صدرت', 'Proforma issued'), 'ret'];
{ const base = pageAccCollect; pageAccCollect = async function () { await base();
    const all = await fetchAll(() => S.sb.from('collections').select('id,slip_path,inv_no,project_no')).catch(() => []);
    $$('[data-ok]').forEach(b => { const c = all.find(x => x.id === Number(b.dataset.ok)); if (c?.slip_path) b.insertAdjacentHTML('beforebegin', `<span class="link" data-slip="${esc(c.slip_path)}">🧾 ${L('السليب', 'Slip')}</span>${drvA(c.slip_path)} `);
      b.textContent = '✔ ' + L('وصلت البنك', 'In the bank');
      b.addEventListener('click', () => setTimeout(async () => { const { data: x } = await S.sb.from('collections').select('status,collected_amount,project_no,inv_no').eq('id', c.id).maybeSingle();
        if (x?.status === 'collected') await notify(['pm'], `✔ ${x.project_no}: ${L('الدفعة اتحصّلت ووصلت البنك', 'payment collected and in the bank')} — ${x.inv_no} ${money(x.collected_amount)}`, { project_no: x.project_no, kind: 'pm' }); }, 2500)); });
    $$('[data-slip]').forEach(a => a.onclick = () => downloadPath(a.dataset.slip)); }; }
{ const base = pageAccDash; pageAccDash = async function () { await base(); $('#ad-bill')?.remove(); }; }
{ const base = pageMoves2; pageMoves2 = async function (types, title) { if (types.includes('entry')) return pageJournal(); await base(types, title); $('[data-nm="out_payment"]')?.remove(); $('[data-nm="in_invoice"]')?.remove(); }; }
pagePartners = async function (tab = 'customer') {
  const [cl, sp] = await Promise.all([fetchAll(() => S.sb.from('clients').select('*').order('name')).catch(() => []), fetchAll(() => S.sb.from('suppliers').select('*').order('name')).catch(() => [])]);
  try { await accLoad(); const have = new Set(ACC.partners.map(p => String(p.name).toLowerCase()));   // keep the ledger partners in step (silent)
    const add = cl.filter(c => !have.has(String(c.name).toLowerCase())).map(c => ({ name: c.name, kind: 'customer', client_id: c.id })).concat(sp.filter(s => !have.has(String(s.name).toLowerCase())).map(s => ({ name: s.name, kind: 'vendor', supplier_id: s.id, vat_no: s.vat_no || null })));
    if (add.length && hasR(['admin', 'accountant'])) await S.sb.from('acc_partners').insert(add); } catch (e) { console.warn(e); }
  $('#page').innerHTML = `<div class="page-head"><h1>${L('العملاء والموردين', 'Customers & Vendors')}</h1></div>
    <div class="tabs"><a data-pt="customer" class="${tab === 'customer' ? 'active' : ''}">👤 Customers (${cl.length})</a><a data-pt="vendor" class="${tab === 'vendor' ? 'active' : ''}">🏭 Vendors (${sp.length})</a></div>
    <p class="muted">${L('للاطلاع بس — العملاء بيتضافوا ويتعدلوا من السيلز، والموردين ومقاولين الباطن من المشتريات.', 'View only — customers are added and edited by Sales, vendors and sub-contractors by Procurement.')}${tab === 'customer' ? ' ' + L('اضغط على العميل تشوف بياناته ومستنداته.', 'Click a customer for the details and papers.') : ''}</p><div id="pa-g"></div>`;
  $$('[data-pt]').forEach(a => a.onclick = () => pagePartners(a.dataset.pt));
  const v = x => esc(x ?? ''), has = tab === 'customer' ? await clpHave() : null;
  grid($('#pa-g'), { rows: tab === 'customer' ? cl : sp, footer: false, onRow: has ? clpCard : undefined, cols: [{ key: 'name', label: L('الاسم', 'Name'), f: r => `<b>${v(r.name)}</b>${r.name_ar ? ' — ' + v(r.name_ar) : ''}` }, { key: 'vat_no', label: L('الرقم الضريبي', 'VAT No.') },
    { key: 'cr_no', label: 'C.R' }, { key: 'contact_person', label: L('المسؤول', 'Contact') }, { key: 'phone', label: L('التليفون', 'Phone') }, { key: 'email', label: 'E-mail' }, { key: 'address', label: L('العنوان', 'Address'), f: r => v(r.address || r.city || '') }]
    .concat(has ? [{ key: 'papers', label: L('المستندات', 'Papers'), v: r => Object.keys(CLP_KIND).filter(k => has[r.id]?.has(k)).map(k => L(...CLP_KIND[k])).join('، ') || '—' }] : []) });
};
{ const base = pageCoA; pageCoA = async function () { await base(); const rows = ACC.accs; $$('#ca-g tbody tr').forEach((tr, i) => { tr.onclick = null; }); const g = $('#ca-g');
    g.addEventListener('click', e => { const tr = e.target.closest('tbody tr'); if (!tr) return; e.stopImmediatePropagation(); const code = tr.querySelector('b.ltr')?.textContent; const a = rows.find(x => x.code === code); if (a) accLedger(a.id); }, true);
    $('#page .page-head')?.insertAdjacentHTML('beforeend', `<span class="muted" style="font-size:12px">${L('دوس على أي حساب يفتح كشف الحساب', 'Click an account to open its ledger')}</span>`); }; }

// ── from r14.js ──
const dueBucket = d => d.due == null ? 'wait' : d.days < 0 ? 'over' : d.days === 0 ? 'today' : d.days <= 7 ? 'week' : d.days <= 31 ? 'month' : 'later';
const DUE_B = { over: [L('متأخر', 'Overdue'), 'out'], today: [L('النهارده', 'Today'), 'ret'], week: [L('الأسبوع ده', 'This week'), 'ret'], month: [L('الشهر ده', 'This month'), 'in'], later: [L('بعد كده', 'Later'), 'gray'], wait: [L('مستني حدث (استلام / فاتورة)', 'Waiting for an event (receipt / invoice)'), 'gray'] };
async function ensureDraftSheet() {
  let sh = (await fetchAll(() => S.sb.from('payment_sheets').select('*').eq('status', 'draft').order('id', { ascending: false }).limit(1)))[0];
  if (!sh) { const { count } = await S.sb.from('payment_sheets').select('id', { count: 'exact', head: true });
    const { data, error } = await S.sb.from('payment_sheets').insert({ ps_no: `PS-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(3, '0')}`, status: 'draft', sheet_date: today(), created_by_name: myName() }).select().single(); if (error) throw error; sh = data; }
  return sh;
}
async function partnerFor(supplierId, name) {
  await accLoad();
  let pt = supplierId ? ACC.partners.find(p => p.supplier_id === supplierId) : null;
  if (!pt && name) pt = ACC.partners.find(p => String(p.name).trim().toLowerCase() === String(name).trim().toLowerCase());
  if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: name || ('Supplier ' + supplierId), kind: 'vendor', supplier_id: supplierId || null }).select().single(); if (error) throw error; pt = data; ACC.partners.push(pt); }
  return pt;
}
async function addDueToSheet(d) {
  const sh = await ensureDraftSheet(), pt = await partnerFor(d.supplier_id, d.supplier);
  const { error } = await S.sb.from('payment_sheet_lines').insert({ sheet_id: sh.id, decision: 'pending', partner_id: pt.id, supplier_id: d.supplier_id || null, po_id: d.po.id, term_idx: d.idx, amount: d.left,
    note: `${d.po.po_no} — ${L('دفعة', 'instalment')} ${d.idx + 1} (${fmt(d.term.pct, 0)}%) ${d.term.text || ''}`.trim() });
  if (error) throw error; return sh;
}
function dueRow(d, i, acc) {
  const b = dueBucket(d);
  return `<tr><td><b>${esc(d.supplier)}</b></td><td class="ltr"><span class="link" data-dpo="${d.po.id}">${esc(d.po.po_no)}</span></td><td>${d.idx + 1}. ${fmt(d.term.pct, 0)}% <span class="muted">${esc(d.term.text || '')}</span><div class="muted" style="font-size:11px">${esc(TERM_ON[d.on.on])}${d.on.on !== 'date' && d.on.days ? ' + ' + d.on.days + ' ' + L('يوم', 'days') : ''}</div></td>
    <td class="num">${money(d.left)}${d.onAcc ? `<div class="muted" style="font-size:11px">${L('اتخصم دفعة على الحساب', 'less on-account payment')} ${money(d.onAcc)}</div>` : ''}</td><td class="ltr">${esc(d.due || '—')}</td><td><span class="pill ${DUE_B[b][1]}">${DUE_B[b][0]}${d.days != null && d.days < 0 ? ' ' + (-d.days) + ' ' + L('يوم', 'd') : ''}</span>${d.inSheet ? ` <span class="pill in">${L('في البيمنت شيت', 'In payment sheet')}</span>` : ''}</td>
    <td>${acc && !d.inSheet && d.due ? `<button class="btn green sm" data-dadd="${i}">➕ ${L('للبيمنت شيت', 'To payment sheet')}</button>` : ''}</td></tr>`;
}
async function pageSupDues() {
  const acc = can.acc(), P = $('#page');
  P.innerHTML = `<div class="page-head"><h1>📅 ${L('مستحقات الموردين', 'Supplier dues')}</h1><div class="grow"></div></div><div class="loading">…</div>`;
  const [dues, reqs, alerts] = await Promise.all([supplierDues(), fetchAll(() => S.sb.from('pay_requests').select('*').eq('status', 'requested').order('id')).catch(() => []), fetchAll(() => S.sb.from('supplier_alerts').select('*').eq('status', 'open').order('needed_by')).catch(() => [])]);
  const sum = k => dues.filter(d => dueBucket(d) === k).reduce((a, d) => a + d.left, 0), cnt = k => dues.filter(d => dueBucket(d) === k).length;
  P.innerHTML = `<div class="page-head"><h1>📅 ${L('مستحقات الموردين', 'Supplier dues')}</h1><div class="grow"></div></div>
    <div class="kpis">${['over', 'today', 'week', 'month', 'later', 'wait'].map(k => `<div class="kpi ${k === 'over' && cnt(k) ? 'bad' : ''}"><div class="v num">${money(sum(k))}</div><div class="l">${DUE_B[k][0]} (${cnt(k)})</div></div>`).join('')}</div>
    ${alerts.length ? `<h3 class="sec">🔔 ${L('تنبيهات المشتريات على موردين', 'Procurement alerts on suppliers')} (${alerts.length})</h3><div class="sa-list">${alerts.map(a => supAlertHtml(a, acc)).join('')}</div>` : ''}
    ${reqs.length ? `<h3 class="sec">💸 ${L('طلبات صرف من المشتريات', 'Payment requests from procurement')} (${reqs.length})</h3><table class="grid"><thead><tr><th>${L('رقم', 'No.')}</th><th>${L('لمين', 'Payee')}</th><th>${L('أمر الشراء', 'PO')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('مطلوب قبل', 'Needed by')}</th><th>${L('السبب', 'Reason')}</th><th>${L('من', 'By')}</th><th></th></tr></thead><tbody>
      ${reqs.map(r => `<tr><td class="ltr"><b>${esc(r.req_no || '#' + r.id)}</b></td><td>${esc(r.payee)}</td><td class="ltr">${r.po_id ? `<span class="link" data-dpo="${r.po_id}">PO</span>` : ''}</td><td class="num">${money(r.amount)}</td><td class="ltr">${esc(r.needed_by || '')}</td><td>${esc(r.reason || '')}${r.file_path ? ` <span class="link" data-rf="${esc(r.file_path)}">📎</span>${drvA(r.file_path)}` : ''}</td><td>${esc(r.by_name || '')}</td>
        <td>${acc ? `<button class="btn green sm" data-rok="${r.id}">➕ ${L('للبيمنت شيت', 'To payment sheet')}</button> <button class="btn ghost sm" data-rno="${r.id}">✖</button>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
    <h3 class="sec">📦 ${L('دفعات أوامر الشراء', 'PO instalments')}</h3>
    <table class="grid"><thead><tr><th>${L('المورد', 'Supplier')}</th><th>${L('أمر الشراء', 'PO')}</th><th>${L('الدفعة', 'Instalment')}</th><th>${L('المتبقي', 'Remaining')}</th><th>${L('تاريخ الاستحقاق', 'Due date')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead>
      <tbody>${dues.map((d, i) => dueRow(d, i, acc)).join('') || `<tr><td colspan="7" class="muted">${L('مفيش مستحقات', 'No dues')}</td></tr>`}</tbody></table>`;
  $$('[data-dpo]', P).forEach(a => a.onclick = () => openPo(Number(a.dataset.dpo)));
  $$('[data-rf]', P).forEach(a => a.onclick = () => downloadPath(a.dataset.rf));
  $$('[data-dadd]', P).forEach(b => b.onclick = async () => { b.disabled = true; try { const sh = await addDueToSheet(dues[Number(b.dataset.dadd)]); toast(`✔ ${sh.ps_no}`); pageSupDues(); } catch (e) { fail(e); b.disabled = false; } });
  $$('[data-rok]', P).forEach(b => b.onclick = async () => { b.disabled = true; try { const r = reqs.find(x => x.id === Number(b.dataset.rok)); const sh = await ensureDraftSheet(), pt = await partnerFor(r.supplier_id, r.payee);
      const { data: ln, error } = await S.sb.from('payment_sheet_lines').insert({ sheet_id: sh.id, decision: 'pending', partner_id: pt.id, supplier_id: r.supplier_id || null, po_id: r.po_id || null, amount: r.amount, pay_request_id: r.id, note: `${r.req_no || ''} ${r.reason || ''}`.trim() }).select().single(); if (error) throw error;
      await S.sb.from('pay_requests').update({ status: 'in_sheet', sheet_id: sh.id, line_id: ln.id, acc_by_name: myName(), acc_at: new Date().toISOString() }).eq('id', r.id);
      await notify('procurement', `💸 ${r.req_no || ''} ${r.payee}: ${L('اتضاف للبيمنت شيت', 'added to the payment sheet')} ${sh.ps_no}`, { kind: 'proc', ref: r.id }); toast(`✔ ${sh.ps_no}`); pageSupDues(); } catch (e) { fail(e); b.disabled = false; } });
  $$('[data-rno]', P).forEach(b => b.onclick = async () => { const n = await prompt2(L('سبب الرفض', 'Reason'), ''); if (!n) return; const r = reqs.find(x => x.id === Number(b.dataset.rno));
    await S.sb.from('pay_requests').update({ status: 'rejected', acc_note: n, acc_by_name: myName(), acc_at: new Date().toISOString() }).eq('id', r.id);
    await notify('procurement', `💸 ${r.req_no || ''} ${r.payee}: ${L('اترفض', 'rejected')} — ${n}`, { kind: 'proc', ref: r.id }); pageSupDues(); });
  wireSupAlerts(P, alerts, pageSupDues);
}

/* ── Bank panel, receipts, dues ── */

// ── from r6.js ──
async function psBankPanel(id) {
  const box = lastModal().bg, tb = box && $('.ps-t', box); if (!tb) return;
  const { data: sh } = await S.sb.from('payment_sheets').select('status').eq('id', id).single(); if (!['submitted', 'approved', 'partial'].includes(sh?.status)) return;
  const [b, lines] = await Promise.all([bankBal().catch(() => ({})), fetchAll(() => S.sb.from('payment_sheet_lines').select('amount,approved_amount,decision').eq('sheet_id', id).order('id'))]);
  const req = lines.reduce((a, l) => a + nz(l.amount), 0);
  (tb.closest('.tbl-wrap') || tb).insertAdjacentHTML('beforebegin', '<div class="bank-box" id="bk-box"></div>');
  const draw = () => { const aa = $$('[data-aa]', box);
    const appr = aa.length ? aa.reduce((a, x) => { const dc = $(`[data-dc="${x.dataset.aa}"]`, box); return a + (dc && dc.value === 'rejected' ? 0 : nz(x.value)); }, 0) : lines.filter(l => l.decision === 'approved').reduce((a, l) => a + nz(l.approved_amount ?? l.amount), 0);
    const bal = b.balance;
    $('#bk-box', box).innerHTML = `<div class="kpis">${kpi(bal == null ? '—' : money(bal), `🏦 ${L('الرصيد المتاح', 'Available balance')}${b.last_at ? '<br><span class="muted">' + L('آخر تحديث', 'updated') + ' ' + esc(dtL(b.last_at)) + '</span>' : ''}`)}
      ${kpi(money(req), L('إجمالي المطلوب', 'Requested'))}${kpi(money(appr), L('إجمالي المعتمد', 'Approved'), bal != null && appr > bal ? 'hot' : '')}${kpi(bal == null ? '—' : money(bal - appr), L('المتبقي بعد الصرف', 'Left after paying'), bal != null && bal - appr < 0 ? 'hot' : '')}</div>
      ${bal == null ? `<div class="msg wait">${L('رصيد البنك لسه ما اتسجلش — المحاسب يسجّله من "رصيد البنك"', 'No bank balance yet — accounts records it under "Bank balance"')}</div>` : ''}
      ${bal != null && appr > bal ? `<div class="msg err">⚠ ${L('المعتمد أكبر من الرصيد المتاح بـ', 'Approved exceeds the available balance by')} <b class="num">${money(appr - bal)}</b></div>` : ''}
      ${bal != null && daysOld(b.last_at) > 2 ? `<div class="msg wait">⏰ ${L('الرصيد ما اتحدّثش من أكتر من يومين', 'The balance was last updated more than 2 days ago')}</div>` : ''}`; };
  draw(); $$('[data-aa],[data-dc]', box).forEach(x => { x.addEventListener('input', draw); x.addEventListener('change', draw); });
}
async function receiptForm(pno, after) {
  const invs = ((await S.sb.rpc('project_invoices', { p_project: pno })).data || []).filter(v => nz(v.amount_total) - nz(v.amount_paid) > 0.009);
  const m = modal({ title: `💰 ${L('تسجيل دفعة محصّلة', 'Record a collected payment')} — ${pno}`, body: `<div class="form-grid">
      <div class="field"><label>${L('المبلغ *', 'Amount *')}</label><input type="number" step="0.01" id="rc-a"></div><div class="field"><label>${L('التاريخ *', 'Date *')}</label><input type="date" id="rc-d" value="${today()}" max="${today()}"></div>
      <div class="field"><label>${L('رقم المرجع (الحوالة / الشيك)', 'Reference (transfer / cheque)')}</label><input id="rc-r"></div>
      <div class="field"><label>${L('مقابل', 'Against')}</label><select id="rc-i"><option value="">${L('بدون فاتورة (دفعة مقدمة)', 'No invoice (advance)')}</option>${invs.map(v => `<option value="${v.id}">${esc(v.name || '')} — ${L('متبقي', 'open')} ${money(nz(v.amount_total) - nz(v.amount_paid))}</option>`).join('')}</select></div>
      <div class="field span2"><label>${L('إيصال البنك / صورة تحويل العميل', 'Bank slip / client transfer image')}</label><input type="file" id="rc-f" accept="image/*,application/pdf"></div>
      <div class="field span2" id="rc-dw"><label class="chk"><input type="checkbox" id="rc-decl"> <b>${L('أقر إن الحوالة دي وصلت على مسؤوليتي', 'I confirm on my responsibility that this transfer arrived')}</b></label><div class="muted">${L('من غير مرفق لازم الإقرار — اسمك ووقت التسجيل بيتسجلوا، والدفعة بتفضل "مستنية تأكيد" لحد ما المحاسب يأكدها.', 'Without an attachment the declaration is required — your name and time are logged and the payment stays "awaiting confirmation" until accounts confirm it.')}</div></div>
      <div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="rc-n"></div></div>`, foot: `<button class="btn green" id="rc-ok">✔ ${L('تسجيل', 'Record')}</button>` });
  const tog = () => { $('#rc-dw', m.el).style.display = $('#rc-f', m.el).files.length ? 'none' : ''; }; $('#rc-f', m.el).onchange = tog; tog();
  $('#rc-ok', m.el).onclick = async () => { const a = Number($('#rc-a', m.el).value), d = $('#rc-d', m.el).value, f = $('#rc-f', m.el).files[0], decl = $('#rc-decl', m.el).checked;
    if (!(a > 0) || !d) return toast(L('اكتب المبلغ والتاريخ', 'Enter the amount and date'), true);
    if (!f && !decl) return toast(L('ارفع صورة التحويل أو علّم على الإقرار', 'Attach the slip or tick the declaration'), true);
    const b = $('#rc-ok', m.el); b.disabled = true;
    try { const file_path = f ? (await attachFiles(pno, 'accounts', [f], { kind: 'receipt' }))[0] : null, at = new Date().toISOString();
      const { data: rc, error } = await S.sb.from('sales_receipts').insert({ project_no: pno, amount: a, rdate: d, ref: $('#rc-r', m.el).value.trim() || null, inv_move_id: Number($('#rc-i', m.el).value) || null, file_path,
        self_declared: !f, declared_by_name: f ? null : myName(), declared_at: f ? null : at, confirmed: !!f, by_name: myName(), note: $('#rc-n', m.el).value.trim() || null }).select().single(); if (error) throw error;
      const { error: e2 } = await S.sb.rpc('post_receipt', { p_id: rc.id }); if (e2) throw e2;
      await notify(['pm', 'accountant', 'ceo'], `💰 ${pno} ${pname(pno)}: ${L('دفعة محصّلة', 'collected payment')} ${money(a)}${f ? '' : ' — ⚠ ' + L('بدون مرفق، بإقرار', 'no attachment, declared by') + ' ' + myName()}`, { project_no: pno, kind: 'receipt', ref: rc.id });
      m.close(); toast(L('اتسجلت ورصيد البنك زاد ✔', 'Recorded — the bank balance went up ✔')); refreshInbox(); after && after();
    } catch (e) { fail(e); b.disabled = false; } };
}
async function duesReview(d) {
  const ids = (d.lines || []).map(l => l.employee_id), from = d.period_from, to = d.period_to;
  const [att, work, paid, team, emps] = await Promise.all([
    fetchAll(() => S.sb.from('site_attendance').select('employee_id,work_date,project_no,present,approved,gps_lat,unpaid,late_min,early_min,ot_hours').in('employee_id', ids.concat([0])).gte('work_date', from).lte('work_date', to)).catch(() => []),
    fetchAll(() => S.sb.from('stage_work').select('employee_id,work_date,project_no').in('employee_id', ids.concat([0])).gte('work_date', from).lte('work_date', to)).catch(() => []),
    fetchAll(() => S.sb.from('labour_paid_days').select('*').in('employee_id', ids.concat([0])).gte('day', from).lte('day', to)).catch(() => []),
    d.project_no ? teamOf(d.project_no) : Promise.resolve([]), peopleAll(true)]);
  const E = Object.fromEntries(emps.map(e => [e.id, e]));
  const rev = (d.lines || []).map(l => { const dates = l.dates || [], A = att.filter(a => a.employee_id === l.employee_id), W = work.filter(w => w.employee_id === l.employee_id);
    const ok = dt => A.some(a => a.work_date === dt && a.present && a.approved && a.gps_lat != null), unp = dt => A.some(a => a.work_date === dt && a.unpaid);
    const attDays = [...new Set(A.filter(a => a.present && a.approved && a.gps_lat != null).map(a => a.work_date))], prodDays = [...new Set(W.map(w => w.work_date))], unpaidDays = [...new Set(A.filter(a => a.unpaid).map(a => a.work_date))];
    const AR = A.filter(a => dates.includes(a.work_date) && a.present), late = AR.reduce((s, a) => s + nz(a.late_min) + nz(a.early_min), 0), ot = AR.reduce((s, a) => s + nz(a.ot_hours), 0);
    const good = dates.filter(dt => ok(dt) && !unp(dt)), comp = Math.round((good.length * nz(l.rate) + ot * OT_RATE) * 100) / 100;
    const two = dates.filter(dt => new Set(A.filter(a => a.work_date === dt && a.present).map(a => a.project_no)).size > 1);
    const flags = [];
    const noAtt = dates.filter(dt => !ok(dt)); if (noAtt.length) flags.push(`${L('أيام مطلوبة من غير حضور معتمد بـ GPS', 'days requested without approved GPS attendance')}: ${noAtt.map(x => Number(x.slice(8))).join(', ')}`);
    const up = dates.filter(unp); if (up.length) flags.push(`${L('أيام "بدون أجر" متطلوبة', 'unpaid days requested')}: ${up.map(x => Number(x.slice(8))).join(', ')}`);
    if (two.length) flags.push(`${L('حاضر في موقعين نفس اليوم', 'present at two sites the same day')}: ${two.map(x => Number(x.slice(8))).join(', ')}`);
    const pd = paid.filter(p => p.employee_id === l.employee_id && p.dues_id !== d.id && dates.includes(p.day)); if (pd.length) flags.push(`${L('أيام اتصرفت قبل كده', 'days already paid')}: ${pd.map(p => Number(p.day.slice(8))).join(', ')}`);
    if (d.project_no && team.length && !team.some(t => String(t.employee_id) === String(l.employee_id))) flags.push(L('العامل مش متعيّن على المشروع', 'worker not assigned to the project'));
    return { ...l, attN: attDays.length, prodN: prodDays.length, unpaidN: unpaidDays.length, late, ot, comp, diff: Math.round((nz(l.amount) - comp) * 100) / 100, flags, eng: !!E[l.employee_id]?.is_engineer }; });
  const T = k => rev.reduce((a, r) => a + nz(r[k]), 0), can2 = hrRole() && d.status === 'hr_review';
  const m = modal({ wide: true, title: `🔍 ${L('مراجعة HR', 'HR review')} — ${d.ld_no || ''} — ${d.period_from} → ${d.period_to}${d.project_no ? ' — ' + d.project_no : ''}`, body: `
    ${d.status === 'returned' ? `<div class="msg err">↩ ${L('HR رجّعه', 'Returned by HR')}: ${esc(d.hr_note || '')} — ${esc(d.hr_by_name || '')}</div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('العامل', 'Worker')}</th><th>${L('أيام مطلوبة', 'Requested days')}</th><th>${L('حضور معتمد GPS', 'GPS attendance')}</th><th>${L('أيام منتجة', 'Productive')}</th><th>${L('بدون أجر', 'Unpaid')}</th><th>${L('تأخير (د)', 'Late (min)')}</th><th>OT ${L('ساعة', 'h')}</th><th>${L('المطلوب', 'Requested')}</th><th>${L('المحسوب', 'Computed')}</th><th>${L('الفرق', 'Difference')}</th></tr></thead><tbody>
    ${rev.map(r => `<tr class="${r.flags.length ? 'flag-row' : ''}"><td>${esc(r.name)}<div class="muted">${esc(r.contractor || '')}</div>${r.flags.map(f => `<div class="neg">🔴 ${esc(f)}</div>`).join('')}</td><td class="num">${r.days}</td><td class="num">${r.attN}</td><td class="num">${r.prodN}</td><td class="num ${r.unpaidN ? 'neg' : ''}">${r.unpaidN || ''}</td>
      <td class="num">${r.late || ''}</td><td class="num">${r.ot ? fmt(r.ot, 1) : ''}</td><td class="num">${money(r.amount)}</td><td class="num">${money(r.comp)}</td><td class="num ${Math.abs(r.diff) > 0.5 ? 'neg' : ''}">${r.diff ? money(r.diff) : ''}</td></tr>`).join('')}</tbody>
    <tfoot><tr class="tot"><td>${L('الإجمالي', 'Total')}</td><td class="num">${fmt(T('days'))}</td><td colspan="5"></td><td class="num">${money(T('amount'))}</td><td class="num">${money(T('comp'))}</td><td class="num">${money(T('diff'))}</td></tr></tfoot></table></div>
    <p class="muted">${L('المحسوب = الأيام المطلوبة اللي ليها حضور معتمد بـ GPS ومش "بدون أجر" × اليومية + الأوفر تايم × 10 ريال.', 'Computed = requested days with approved GPS attendance that are not unpaid × day rate + overtime × 10 SAR.')}</p>
    ${can2 ? `<div class="field"><label>${L('ملاحظة HR', 'HR note')}</label><input id="hr-n"></div>` : ''}`,
    foot: can2 ? `<button class="btn red" id="hr-back">↩ ${L('رجّعه للتركيبات بملاحظة', 'Return to installation with a note')}</button><button class="btn green" id="hr-ok">✔ ${L('موافقة — ابعته للحسابات', 'Approve — send to accounts')}</button>` : '' });
  addChat('dues', d.id, `💵 ${d.ld_no || 'LD #' + d.id}`, d.project_no, ['hr', 'installation', 'accountant']);
  if (!can2) return;
  const summary = { at: new Date().toISOString(), lines: rev.map(r => ({ employee_id: r.employee_id, att: r.attN, prod: r.prodN, unpaid: r.unpaidN, late: r.late, ot: r.ot, comp: r.comp, diff: r.diff, flags: r.flags })) };
  $('#hr-ok', m.el).onclick = async () => { const n = $('#hr-n', m.el).value.trim();
    if (rev.some(r => r.flags.length) && !(await confirmBox(L('في علامات حمرا على بعض العمال — توافق برضه؟', 'Some workers have red flags — approve anyway?')))) return;
    const { error } = await S.sb.from('labour_dues').update({ status: 'requested', hr_by_name: myName(), hr_at: new Date().toISOString(), hr_note: n || null, hr_review: summary }).eq('id', d.id); if (error) return fail(error);
    await notify(['accountant', 'ceo'], `💵 ${d.ld_no}: ${L('HR راجع طلب مستحقات العمالة — عند الحسابات', 'HR reviewed the labour dues — with accounts')} — ${money(d.total)}`, { project_no: d.project_no, kind: 'acc' });
    m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); go(S.page); };
  $('#hr-back', m.el).onclick = async () => { const n = $('#hr-n', m.el).value.trim() || await prompt2(L('الملاحظة', 'Note'), ''); if (!n) return toast(L('اكتب الملاحظة', 'Write the note'), true);
    const { error } = await S.sb.from('labour_dues').update({ status: 'returned', hr_by_name: myName(), hr_at: new Date().toISOString(), hr_note: n, hr_review: summary }).eq('id', d.id); if (error) return fail(error);
    await S.sb.from('labour_paid_days').delete().eq('dues_id', d.id);
    await notify(['installation', 'dept:installation'], `↩ ${d.ld_no}: ${L('HR رجّع طلب المستحقات', 'HR returned the dues request')} — ${n}`, { project_no: d.project_no, kind: 'dues' });
    m.close(); toast(L('اترجع للتركيبات', 'Returned to installation')); refreshInbox(); go(S.page); };
}

// ── from r12.js ──
async function loadDue(force) { if (force || !S._dueAt || Date.now() - S._dueAt > 60000) { const ps = await fetchAll(() => S.sb.from('pay_schedule').select('project_no,seq,status').eq('status', 'due')).catch(() => []);
    S._due = {}; ps.forEach(p => { (S._due[p.project_no] = S._due[p.project_no] || []).push(p.seq); }); S._dueAt = Date.now(); } return S._due; }
const chiefAcc = () => isAdm() || headOf('accounts');
