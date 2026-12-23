/* RAFCO ERP — Accounting (note 18), Odoo-style: chart of accounts, journals, customer invoices, vendor bills, payments,
   journal entries, VAT 15%, analytic (cost centre) per project, reports. Starting point — to be adapted later. */
'use strict';
can.acc = () => hasR(['admin', 'accountant']);
MODULES.acc.roles = ['accountant']; MODULES.acc.soon = [];
const ACC = { accs: [], jrn: [], partners: [] };
async function accLoad() {
  [ACC.accs, ACC.jrn, ACC.partners] = await Promise.all([fetchAll(() => S.sb.from('acc_accounts').select('*').order('code')), fetchAll(() => S.sb.from('acc_journals').select('*').order('id')),
    fetchAll(() => S.sb.from('acc_partners').select('*').order('name'))]);
}
const accBy = code => ACC.accs.find(a => a.code === code) || ACC.accs.find(a => a.active !== false && (a.legacy || []).includes(code));   // old starter codes live on as aliases
const accLeg = (a, map) => a && (map[a.code] !== undefined ? map[a.code] : ((a.legacy || []).map(k => map[k]).find(v => v !== undefined)));
const ctlIds = sale => new Set(ACC.accs.filter(a => a.type === (sale ? 'asset_receivable' : 'liability_payable')).map(a => a.id));   // every customer / supplier account
const partnerAcc = (pid, code) => ACC.partners.find(p => p.id === pid)?.account_id || accBy(code)?.id;
const accOpts = (sel, filter = () => true) => ACC.accs.filter(a => a.active && !a.is_group && filter(a)).map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.code)} — ${esc(L(a.name_ar || a.name, a.name))}</option>`).join('');
const balSign = t => (t.startsWith('asset') || t.startsWith('expense')) ? 1 : -1;

// ---------------- dashboard ----------------

// ---------------- moves list (invoices / bills / payments / entries) ----------------

// ---------------- the document editor ----------------
async function editMove(mv, type) {
  if (!ACC.accs.length) await accLoad();
  const ccs = (await ccCentres().catch(() => [])).filter(c => c.status === 'active');
  type = mv?.move_type || type;
  const inv = ['out_invoice', 'out_refund', 'in_invoice', 'in_refund'].includes(type), pay = ['in_payment', 'out_payment'].includes(type), sale = type.startsWith('out_') || type === 'in_payment';
  const ro = mv && mv.state !== 'draft', cust = ['out_invoice', 'out_refund'].includes(type);   // cust: retention and advance
  const D = mv ? JSON.parse(JSON.stringify(mv)) : { move_type: type, move_date: today(), state: 'draft', lines: inv ? [{ label: '', account_id: (accBy(sale ? '401000' : '501000') || {}).id, qty: 1, price: 0, tax: 15 }] : pay ? [] : [{ account_id: null, label: '', debit: 0, credit: 0 }, { account_id: null, label: '', debit: 0, credit: 0 }] };
  if (!D.lines) D.lines = [];
  const kindP = sale ? ['customer', 'both'] : ['vendor', 'both'];
  const m = modal({ wide: true, title: `${MT[type]} ${D.name || ''}`, body: `<div class="form-grid">
      ${type !== 'entry' ? `<div class="field span2"><label>${sale ? L('العميل', 'Customer') : L('المورد', 'Vendor')}</label><div style="display:flex;gap:6px"><select id="mv-pt" style="flex:1" ${ro ? 'disabled' : ''}><option value=""></option>${ACC.partners.filter(p => kindP.includes(p.kind)).map(p => `<option value="${p.id}" ${p.id === D.partner_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>${ro ? '' : `<button class="btn ghost sm" id="mv-np" type="button">+</button>`}</div><div id="mv-pmiss"></div></div>` : ''}
      <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="mv-d" value="${esc(D.move_date)}" ${ro ? 'disabled' : ''}></div>
      ${inv ? `<div class="field"><label>${L('تاريخ الاستحقاق', 'Due date')}</label><input type="date" id="mv-dd" value="${esc(D.due_date || '')}" ${ro ? 'disabled' : ''}></div>` : ''}
      <div class="field"><label>${L('المشروع (مركز التكلفة)', 'Project (cost centre)')}</label><select id="mv-pr" ${ro ? 'disabled' : ''}>${projOptions(D.project_no || '', false)}</select></div>
      <div class="field"><label>${L('المرجع', 'Reference')}</label><input id="mv-rf" value="${esc(D.ref || '')}" ${ro ? 'disabled' : ''}></div>
      ${type === 'in_invoice' && !ro ? `<div class="field span2"><label>${L('من أمر شراء (يملا البنود والديو)', 'From a purchase order (fills lines and due date)')}</label><select id="mv-po"><option value=""></option></select></div>` : ''}
      ${type === 'out_refund' && !ro ? `<div class="field span2"><label>${L('رقم فاتورة المبيعات (يملا الإشعار ببياناتها وخصوماتها، وتقدر تعدّل)', 'Sales invoice number (fills the note with its data and deductions, you can edit)')}</label><div style="display:flex;gap:6px"><input id="mv-src" list="mv-srcl" autocomplete="off" class="ltr" style="flex:1" placeholder="INV/"><button class="btn ghost sm" id="mv-srcb" type="button">${L('هات الفاتورة', 'Fetch')}</button></div><datalist id="mv-srcl"></datalist><div id="mv-srcm"></div></div>` : ''}
      ${cust ? `<div class="field"><label>${L('رقم أمر الشراء (العميل)', 'Customer PO')}</label><input id="mv-por" value="${esc(D.po_ref || '')}" ${ro ? 'disabled' : ''}></div>
        <div class="field"><label>${L('فاتورة توريد', 'Supply ref.')}</label><input id="mv-sup" value="${esc(D.supply_ref || '')}" ${ro ? 'disabled' : ''}></div>
        <div class="field"><label>${L('ضمان الأعمال %', 'Retention %')} <span class="muted" id="mv-retv"></span></label><input type="number" step="0.01" min="0" max="100" id="mv-ret" value="${esc(D.retention_pct != null ? D.retention_pct : (D.retention && D.amount_untaxed ? Math.round(D.retention / D.amount_untaxed * 1000000) / 10000 : 0))}" ${ro ? 'disabled' : ''}></div>
        <div class="field"><label>${L('خصم دفعات مقدمة (مبلغ أو % من قبل الضريبة)', 'Advance deduction (amount, or % before VAT)')}</label><div style="display:flex;gap:6px"><input type="number" step="0.01" min="0" id="mv-adv" style="flex:2" value="${esc(D.advance || 0)}" ${ro ? 'disabled' : ''}><input type="number" step="0.01" min="0" max="100" id="mv-advp" style="flex:1" placeholder="%" title="%" ${ro ? 'disabled' : ''}></div>
          <label style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" id="mv-advv" style="width:auto" ${advVat(D) ? 'checked' : ''} ${ro ? 'disabled' : ''}> ${L('اخصم ضريبتها كمان', 'Deduct its VAT too')}</label></div>
        ${type === 'out_invoice' ? `<div class="field"><label>${L('دفعات مؤجلة (تتحصل بعدين)', 'Deferred payments (collected later)')}</label><input type="number" id="mv-def" value="${esc(D.deferred || 0)}" ${ro ? 'disabled' : ''}></div>` : ''}` : ''}
      ${pay ? `<div class="field"><label>${L('الدفتر', 'Journal')}</label><select id="mv-j" ${ro ? 'disabled' : ''}>${ACC.jrn.filter(j => ['bank', 'cash'].includes(j.type)).map(j => `<option value="${j.id}" ${j.id === D.journal_id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}</select></div>
        <div class="field"><label>${L('المبلغ', 'Amount')}</label><input type="number" id="mv-am" value="${esc(D.amount_total || '')}" ${ro ? 'disabled' : ''}></div>` : ''}</div>
    ${pay ? '' : `<table class="lines" id="mv-l"><thead><tr>${inv ? `<th>${L('البيان', 'Description')}</th><th>${L('الحساب', 'Account')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('السعر', 'Price')}</th><th>${L('الضريبة %', 'VAT %')}</th><th>${L('المبلغ', 'Amount')}</th>${sale ? '' : `<th>${L('مركز التكلفة', 'Cost centre')}</th>`}`
      : `<th>${L('الحساب', 'Account')}</th><th>${L('البيان', 'Label')}</th><th>${L('مدين', 'Debit')}</th><th>${L('دائن', 'Credit')}</th><th>${L('مركز التكلفة', 'Cost centre')}</th>`}<th></th></tr></thead><tbody></tbody></table>
      ${ro ? '' : `<button class="btn ghost sm" id="mv-add">+ ${L('سطر', 'Line')}</button>${inv ? ` <button class="btn ghost sm" id="mv-item">📇 ${L('صنف من الكتالوج', 'Item from catalog')}</button>` : ''}`}<div id="mv-tot" style="text-align:end;margin-top:8px"></div>`}
    <div class="field"><label>${L('مرفق (الفاتورة الأصلية…)', 'Attachment (original invoice…)')} ${D.attachment ? `<span class="link" id="mv-att">✔ ${L('فتح', 'open')}</span>` : ''}</label>${ro ? '' : '<input type="file" id="mv-f">'}</div>
    ${mv?.state === 'posted' && inv ? `<p>${L('المدفوع', 'Paid')}: <b class="num">${money(D.amount_paid)}</b> — ${L('المتبقي', 'Residual')}: <b class="num">${money(resid(D))}</b></p>` : ''}`,
    foot: `${!mv || D.state === 'draft' ? `<button class="btn ghost" id="mv-save">${L('حفظ مسودة', 'Save draft')}</button><button class="btn green" id="mv-post">${L('ترحيل', 'Post')}</button>` : ''}
      ${mv && D.state === 'posted' && inv && type !== 'in_invoice' && type !== 'out_invoice' && resid(D) > 0.01 ? `<button class="btn green" id="mv-pay">${L('تسجيل دفعة', 'Register payment')}</button>` : ''}
      ${mv && D.state === 'posted' && type === 'out_invoice' && resid(D) > 0.01 ? `<button class="btn green" id="mv-coll">💰 ${L('التحصيل (السيلز يبلّغ والحسابات تأكد)', 'Collection (Sales report, Accounts confirm)')}</button>` : ''}
      ${mv && D.state === 'posted' && type === 'out_invoice' ? `<button class="btn ghost" id="mv-print">🖨 ${L('طباعة الفاتورة الضريبية', 'Print tax invoice')}</button>` : ''}
      ${mv && D.state === 'posted' ? `<button class="btn red" id="mv-cancel">${L('إلغاء (عكس القيد)', 'Cancel (reverse)')}</button>` : ''}${mv?.id && D.state === 'draft' ? `<button class="btn red" id="mv-del">${L('حذف', 'Delete')}</button>` : ''}` });
  if (D.attachment) $('#mv-att', m.el).onclick = () => downloadPath(D.attachment);
  const tb = $('#mv-l tbody', m.el);
  const totals = () => { if (!inv) { const d = D.lines.reduce((a, l) => a + nz(l.debit), 0), c = D.lines.reduce((a, l) => a + nz(l.credit), 0); return { d, c }; }
    const u = hal(D.lines.reduce((a, l) => a + hal(nz(l.qty) * nz(l.price)), 0)), t = hal(D.lines.reduce((a, l) => a + hal(hal(nz(l.qty) * nz(l.price)) * nz(l.tax) / 100), 0)), av = u && $('#mv-advv', m.el)?.checked ? hal(nz($('#mv-adv', m.el).value) * t / u) : 0; return { u, t: hal(t - av), av, g: hal(u + t - av) }; };   // av: the VAT that comes off with the advance
  const drawTot = () => { const T = totals(); { const rv = $('#mv-retv', m.el); if (rv) rv.textContent = '= ' + money(ro ? nz(D.retention) : Math.round(nz($('#mv-ret', m.el).value) * T.u) / 100) + ' SAR'; }
    const ap = $('#mv-advp', m.el); if (ap && document.activeElement !== ap) ap.value = T.u ? hal(nz($('#mv-adv', m.el).value) / T.u * 100) : 0;
    if (!$('#mv-tot', m.el)) return;
    $('#mv-tot', m.el).innerHTML = inv ? `${L('قبل الضريبة', 'Untaxed')}: <b class="num">${money(T.u)}</b> — ${L('الضريبة', 'VAT')}: <b class="num">${money(T.t)}</b> — ${L('الإجمالي', 'Total')}: <b class="num">${money(T.g)}</b>`
      : `${L('مدين', 'Debit')}: <b class="num">${money(T.d)}</b> — ${L('دائن', 'Credit')}: <b class="num">${money(T.c)}</b> ${Math.abs(T.d - T.c) > 0.005 ? `<span class="pill out">${L('غير متوازن', 'Unbalanced')}</span>` : '<span class="pill in">✔</span>'}`;
    if (cust) $('#mv-tot', m.el).insertAdjacentHTML('beforeend', dedHtml(T)); };
  // the deductions, the net and the part collected later, the same figures as the printed invoice
  const dedHtml = T => { const x = { move_type: type, retention: ro ? nz(D.retention) : Math.round(nz($('#mv-ret', m.el).value) * T.u) / 100, advance: nz($('#mv-adv', m.el).value), deferred: nz($('#mv-def', m.el)?.value) }, ded = invDeduct(x); if (!ded && !x.deferred) return '';
    const it = (l, v) => v ? `${l}: <b class="num">${money(v)}</b> — ` : '', net = hal(T.g - ded);
    return `<div id="mv-ded" style="margin-top:4px">${it(L('ضمان الأعمال', 'Retention'), x.retention)}${it(L('خصم دفعات مقدمة', 'Advance deduction'), x.advance)}${T.av ? `${L('الضريبة', 'VAT')} <b class="num">${money(hal(T.t + T.av))}</b> ${L('اتخصم منها ضريبة الدفعة المقدمة', 'less the VAT of the advance')} <b class="num">${money(T.av)}</b> — ` : ''}${L('الصافي بعد الخصومات', 'Net after deductions')}: <b class="num">${money(net)}</b></div>
      ${x.deferred ? `<div id="mv-defn" style="margin-top:4px">${L('المستحق دلوقتي', 'Due now')}: <b class="num">${money(hal(net - x.deferred))}</b> — ${L('مؤجل يتحصل بعدين', 'Deferred, collected later')}: <b class="num">${money(x.deferred)}</b></div>` : ''}`; };
  // 2.22: an expense line with no project on the header needs a cost centre (checked on the server too)
  const ccSel = (l, i) => isExpense(ACC.accs.find(a => a.id === l.account_id)?.type || '') ? `<select data-i="${i}" data-k="cost_center" ${ro ? 'disabled' : ''}><option value="">${L('— المشروع اللي فوق —', '— header project —')}</option>${ccs.map(c => `<option value="dept:${esc(c.code)}" ${l.cost_center === 'dept:' + c.code ? 'selected' : ''}>${esc(c.code)} ${esc(ccName(c))}</option>`).join('')}</select>` : '';
  const draw = () => { if (!tb) return;
    tb.innerHTML = D.lines.map((l, i) => inv ? `<tr><td><input data-i="${i}" data-k="label" value="${esc(l.label || '')}" ${ro ? 'disabled' : ''}></td><td><select data-i="${i}" data-k="account_id" ${ro ? 'disabled' : ''}>${accOpts(l.account_id, a => sale ? isIncome(a.type) : (isExpense(a.type) || a.type.startsWith('asset')))}</select></td>
        <td><input type="number" data-i="${i}" data-k="qty" value="${esc(l.qty)}" style="width:70px" ${ro ? 'disabled' : ''}></td><td><input type="number" data-i="${i}" data-k="price" value="${esc(l.price)}" ${ro ? 'disabled' : ''}></td>
        <td><select data-i="${i}" data-k="tax" ${ro ? 'disabled' : ''}><option value="15" ${nz(l.tax) === 15 ? 'selected' : ''}>15%</option><option value="0" ${nz(l.tax) === 0 ? 'selected' : ''}>0%</option></select></td><td class="num">${money(nz(l.qty) * nz(l.price))}</td>${sale ? '' : `<td>${ccSel(l, i)}</td>`}<td>${ro ? '' : `<span class="del-line" data-x="${i}">✕</span>`}</td></tr>`
      : `<tr><td><select data-i="${i}" data-k="account_id" ${ro ? 'disabled' : ''}><option value=""></option>${accOpts(l.account_id)}</select></td><td><input data-i="${i}" data-k="label" value="${esc(l.label || '')}" ${ro ? 'disabled' : ''}></td>
        <td><input type="number" data-i="${i}" data-k="debit" value="${esc(l.debit || '')}" ${ro ? 'disabled' : ''}></td><td><input type="number" data-i="${i}" data-k="credit" value="${esc(l.credit || '')}" ${ro ? 'disabled' : ''}></td><td>${ccSel(l, i)}</td><td>${ro ? '' : `<span class="del-line" data-x="${i}">✕</span>`}</td></tr>`).join('');
    $$('[data-k]', tb).forEach(x => x.onchange = () => { const l = D.lines[Number(x.dataset.i)], k = x.dataset.k; l[k] = ['label', 'cost_center'].includes(k) ? (x.value || null) : Number(x.value) || (k === 'account_id' ? null : 0); setTimeout(draw); });
    $$('[data-x]', tb).forEach(x => x.onclick = () => { D.lines.splice(Number(x.dataset.x), 1); draw(); });
    drawTot(); };
  draw();
  ['mv-ret', 'mv-adv', 'mv-def'].forEach(id => $('#' + id, m.el)?.addEventListener('input', drawTot));
  $('#mv-advv', m.el)?.addEventListener('change', drawTot);
  $('#mv-advp', m.el)?.addEventListener('input', () => { $('#mv-adv', m.el).value = hal(totals().u * Math.min(100, Math.max(0, nz($('#mv-advp', m.el).value))) / 100); drawTot(); });
  // a credit note filled from its sales invoice; everything stays editable
  if ($('#mv-src', m.el)) { const msg = (t, c = 'wait') => { $('#mv-srcm', m.el).innerHTML = `<div class="msg ${c}" style="margin-top:4px;padding:4px 8px">${t}</div>`; };
    let invs = null; const load = async () => invs || (invs = await fetchAll(() => S.sb.from('acc_moves').select('id,name,partner_id').eq('move_type', 'out_invoice').eq('state', 'posted').order('id', { ascending: false })));
    load().then(l => { $('#mv-srcl', m.el).innerHTML = l.map(x => `<option value="${esc(x.name)}">${esc(ACC.partners.find(p => p.id === x.partner_id)?.name || '')}</option>`).join(''); }).catch(fail);
    const fill = async () => { const q = latDigits($('#mv-src', m.el).value).trim().toUpperCase(); if (!q) return; const l = await load();
      let hit = l.filter(x => String(x.name).toUpperCase() === q); if (!hit.length && /^\d+$/.test(q)) hit = l.filter(x => Number(String(x.name).split('/').pop()) === Number(q));   // the last part alone is enough when only one invoice has it
      if (hit.length !== 1) return msg(hit.length ? `${L('فيه أكتر من فاتورة بالرقم ده، اكتب الرقم كامل', 'More than one invoice has this number, type it in full')}: ${hit.slice(0, 5).map(x => esc(x.name)).join('، ')}` : L('مفيش فاتورة مرحّلة بالرقم ده', 'No posted invoice with this number'), 'err');
      const [{ data: iv, error }, old] = await Promise.all([S.sb.from('acc_moves').select('*').eq('id', hit[0].id).single(), fetchAll(() => S.sb.from('acc_moves').select('id,name,amount_total').eq('move_type', 'out_refund').eq('state', 'posted').eq('ref', hit[0].name))]); if (error) throw error;
      const set = (id, v) => { const x = $('#' + id, m.el); if (x) x.value = v ?? ''; };
      D.lines = JSON.parse(JSON.stringify(iv.lines || [])); set('mv-src', iv.name); set('mv-pt', iv.partner_id); set('mv-pr', iv.project_no); set('mv-rf', iv.name); set('mv-por', iv.po_ref); set('mv-sup', iv.supply_ref);
      set('mv-ret', iv.retention_pct != null ? iv.retention_pct : (nz(iv.retention) && nz(iv.amount_untaxed) ? Math.round(iv.retention / iv.amount_untaxed * 1000000) / 10000 : 0)); set('mv-adv', nz(iv.advance)); $('#mv-advv', m.el).checked = !!advVat(iv);
      draw(); pMiss(); msg(`✔ ${esc(iv.name)} — ${L('الإجمالي', 'Total')} ${money(iv.amount_total)}${old.length ? `<br>⚠ ${L('اتعمل عليها إشعارات قبل كده', 'Credit notes already posted for it')}: ${old.map(o => `${esc(o.name)} (${money(o.amount_total)})`).join('، ')}` : ''}`, old.length ? 'wait' : 'ok'); };
    $('#mv-srcb', m.el).onclick = () => fill().catch(fail); $('#mv-src', m.el).onkeydown = e => { if (e.key === 'Enter') fill().catch(fail); }; }
  // 2.16: the customer's / vendor's data missing for the tax invoice → the accountant completes it here (saved for Sales too)
  const pMiss = () => { const box = $('#mv-pmiss', m.el); if (!box) return; const p = ACC.partners.find(x => x.id === Number($('#mv-pt', m.el)?.value)); if (!p) return box.innerHTML = '';
    const miss = partnerMissing(p); box.innerHTML = miss.length ? `<div class="msg wait" style="margin-top:4px;padding:4px 8px">⚠ ${L('بيانات ناقصة', 'Missing data')}: ${miss.join('، ')} <span class="link" id="mv-pfix">✎ ${L('كمّلها', 'Complete it')}</span></div>` : '';
    const fx = $('#mv-pfix', m.el); if (fx) fx.onclick = () => editPartner(p, () => pMiss()); };
  $('#mv-pt', m.el)?.addEventListener('change', pMiss); pMiss();
  if ($('#mv-add', m.el)) $('#mv-add', m.el).onclick = () => { D.lines.push(inv ? { label: '', account_id: (accBy(sale ? '401000' : '501000') || {}).id, qty: 1, price: 0, tax: 15 } : { account_id: null, label: '', debit: 0, credit: 0 }); draw(); };
  if ($('#mv-item', m.el)) $('#mv-item', m.el).onclick = async () => { const it = await pickItem(sale); if (!it) return;
    D.lines.push({ label: `${it.code} — ${it.name}`, item_code: it.code, account_id: (sale ? it.income_account_id : it.expense_account_id) || (accBy(sale ? '401000' : '501000') || {}).id, qty: 1, price: nz(sale ? it.sale_price : it.purchase_price), tax: it.vat == null ? 15 : nz(it.vat) }); draw(); };
  if ($('#mv-np', m.el)) $('#mv-np', m.el).onclick = async () => { const n = await prompt2(sale ? L('اسم العميل', 'Customer name') : L('اسم المورد', 'Vendor name')); if (!n) return;
    const { data, error } = await S.sb.from('acc_partners').insert({ name: n, kind: sale ? 'customer' : 'vendor' }).select().single(); if (error) return fail(error); ACC.partners.push(data);
    $('#mv-pt', m.el).insertAdjacentHTML('beforeend', `<option value="${data.id}" selected>${esc(n)}</option>`); };
  const collect = () => { D.partner_id = $('#mv-pt', m.el)?.value ? Number($('#mv-pt', m.el).value) : null; D.move_date = $('#mv-d', m.el).value; D.due_date = $('#mv-dd', m.el)?.value || null;
    D.project_no = $('#mv-pr', m.el).value || null; D.ref = $('#mv-rf', m.el).value.trim() || null;
    if (cust) { D.po_ref = $('#mv-por', m.el).value.trim() || null; D.supply_ref = $('#mv-sup', m.el).value.trim() || null; D.retention_pct = Math.min(100, Math.max(0, nz($('#mv-ret', m.el).value))); D.advance = nz($('#mv-adv', m.el).value); D.deferred = nz($('#mv-def', m.el)?.value); }
    if (pay) { D.journal_id = Number($('#mv-j', m.el).value); D.amount_total = Number($('#mv-am', m.el).value) || 0; D.amount_untaxed = D.amount_total; D.amount_tax = 0; }
    else if (inv) { const T = totals(); D.amount_untaxed = T.u; D.amount_tax = T.t; D.amount_total = T.g; D.journal_id = ACC.jrn.find(j => j.type === (sale ? 'sale' : 'purchase'))?.id;
      if (cust) D.retention = Math.round(nz(D.retention_pct) * T.u) / 100; }   // 2.16: retention is a % of the invoice before VAT
    else { const T = totals(); D.amount_total = T.d; D.amount_untaxed = T.d; D.journal_id = ACC.jrn.find(j => j.type === 'general')?.id; } };
  const save = async (post) => {
    collect();
    if (type !== 'entry' && !D.partner_id) return toast(L('اختار الشريك', 'Choose the partner'), true);
    const jl = journalLines(D, sale); if (post) { if (!jl.length) return toast(L('مفيش سطور', 'No lines'), true);
      const d = jl.reduce((a, l) => a + l.debit, 0), c = jl.reduce((a, l) => a + l.credit, 0); if (Math.abs(d - c) > 0.005) return toast(L('القيد غير متوازن', 'Entry is not balanced'), true);
      if (jl.some(l => !l.account_id)) return toast(L('اختار الحساب في كل سطر', 'Choose an account on every line'), true); 
      if (cust && (invDeduct(D) > D.amount_total || D.amount_tax < 0)) return toast(L('الخصومات أكبر من قيمة الفاتورة', 'The deductions are more than the invoice'), true);
      if (type === 'out_invoice' && nz(D.deferred) > hal(D.amount_total - invDeduct(D))) return toast(L('الدفعات المؤجلة أكبر من صافي الفاتورة', 'The deferred payments are more than the net of the invoice'), true);
      if (type === 'out_invoice') { const pt = ACC.partners.find(x => x.id === D.partner_id), lim = nz(pt?.credit_limit);
        if (lim > 0) { const { data: op } = await S.sb.from('acc_moves').select('id,amount_total,retention,advance,amount_paid').eq('partner_id', D.partner_id).eq('move_type', 'out_invoice').eq('state', 'posted');
          const owe = (op || []).filter(x => x.id !== mv?.id).reduce((a, x) => a + Math.max(0, resid(x)), 0);
          if (owe + nz(D.amount_total) > lim && !(await confirmBox(`⚠ ${L('العميل هيعدّي حد الائتمان', 'The customer goes over the credit limit')}\n${L('الحد', 'Limit')}: ${money(lim)} — ${L('عليه دلوقتي', 'Owes now')}: ${money(owe)} — ${L('الفاتورة دي', 'This invoice')}: ${money(D.amount_total)}\n${L('تكمل الترحيل؟', 'Post anyway?')}`))) return; } }
      if ((type === 'entry' || !sale) && jl.some(l => !l.project_no && !l.cost_center && isExpense(ACC.accs.find(a => a.id === l.account_id)?.type || ''))) return toast(L('كل سطر مصروف لازم ياخد مشروع (فوق) أو مركز تكلفة', 'Every expense line needs a project (above) or a cost centre'), true); }
    try {
      const f = $('#mv-f', m.el)?.files?.[0]; if (f) D.attachment = (await attachFiles(D.project_no || 'ACC', 'accounts', [f], { kind: 'invoice' }))[0];
      const row = { move_type: type, ...(type === 'entry' && (!mv || (!mv.id && mv.manual)) ? { manual: true, created_by_name: ME().full_name || null } : {}), journal_id: D.journal_id || null, move_date: D.move_date, due_date: D.due_date, partner_id: D.partner_id, project_no: D.project_no, ref: D.ref, lines: D.lines,
        amount_untaxed: D.amount_untaxed || 0, amount_tax: D.amount_tax || 0, amount_total: D.amount_total || 0, attachment: D.attachment || null, po_id: D.po_id || null,
        retention: D.retention || 0, retention_pct: D.retention_pct ?? null, advance: D.advance || 0, deferred: D.deferred || 0, po_ref: D.po_ref || null, supply_ref: D.supply_ref || null };
      if (post && type === 'out_invoice') { row.issued_at = new Date().toISOString(); row.inv_uuid = row.inv_uuid || (crypto.randomUUID ? crypto.randomUUID() : null); row.qr = zatcaQr(row, await companyInfo()); }
      if (post) { row.state = 'posted'; if (!D.name) { const { data } = await S.sb.rpc('next_move_name', { p_type: type }); row.name = data; } }
      const saved = await accPost(row, post ? jl.map(l => ({ ...l, line_date: D.move_date })) : [], mv?.id);
      if (post) {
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
    try { await accPost({ move_type: 'entry', name: (await S.sb.rpc('next_move_name', { p_type: 'entry' })).data, journal_id: ACC.jrn.find(j => j.type === 'general')?.id, move_date: today(),
      project_no: mv.project_no, ref: L('عكس ', 'Reversal of ') + (mv.name || ''), state: 'posted', amount_total: mv.amount_total },
      ls.map(l => ({ account_id: l.account_id, label: 'Reversal: ' + (l.label || ''), partner_id: l.partner_id, project_no: l.project_no, cost_center: l.cost_center || null, debit: l.credit, credit: l.debit, line_date: today() }))); } catch (e) { return fail(e); }
    await S.sb.from('acc_moves').update({ state: 'cancelled' }).eq('id', mv.id); m.close(); go(S.page); };
  if ($('#mv-pay', m.el)) $('#mv-pay', m.el).onclick = () => { m.close(); registerPayment(mv); };
  // 2.16: a customer's payment goes one way only — Sales report it, Accounts confirm it in Collections
  if ($('#mv-coll', m.el)) $('#mv-coll', m.el).onclick = () => { m.close(); go('acc_collect'); };
  if ($('#mv-print', m.el)) $('#mv-print', m.el).onclick = () => printTaxInvoice(mv);
  if ($('#mv-po', m.el)) { fetchAll(() => S.sb.from('v_pos').select('*').in('status', ['approved', 'sent', 'closed']).order('id', { ascending: false })).then(pos => {
      $('#mv-po', m.el).insertAdjacentHTML('beforeend', pos.map(p => `<option value="${p.id}">${esc(p.po_no)} — ${esc(p.supplier_name || '')} — ${money(p.total)}</option>`).join(''));
      $('#mv-po', m.el).onchange = async e => { const p = pos.find(x => x.id === Number(e.target.value)); if (!p) return;
        const ls = await fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', p.id).order('sort'));
        let pt = ACC.partners.find(x => x.supplier_id === p.supplier_id) || ACC.partners.find(x => x.name.toLowerCase() === String(p.supplier_name || '').toLowerCase());
        if (!pt) { const { data } = await S.sb.from('acc_partners').insert({ name: p.supplier_name || 'Supplier', kind: 'vendor', supplier_id: p.supplier_id }).select().single(); if (data) { ACC.partners.push(data); pt = data; $('#mv-pt', m.el).insertAdjacentHTML('beforeend', `<option value="${data.id}">${esc(data.name)}</option>`); } }
        if (pt) $('#mv-pt', m.el).value = pt.id; $('#mv-pr', m.el).value = p.project_no || ''; $('#mv-rf', m.el).value = p.po_no; D.po_id = p.id;
        const acc = (accBy('501000') || {}).id; D.lines = ls.map(l => ({ label: l.descr || l.code || '', account_id: acc, qty: nz(l.qty), price: nz(l.unit_price), tax: nz(p.vat_pct) }));
        if (p.due_days != null) { const d = new Date($('#mv-d', m.el).value || today()); d.setDate(d.getDate() + nz(p.due_days)); $('#mv-dd', m.el).value = d.toYMD(); }
        draw(); toast(L('اتملت من أمر الشراء — الديو', 'Filled from the PO — due') + ' ' + (p.payment_terms || '')); }; }).catch(() => {}); }
}
// accounting lines for a document (Odoo logic)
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
    try { await accPost({ ...D, name: nm, move_date: $('#rp-d', m.el).value, state: 'posted', amount_untaxed: amt }, journalLines(D, sale)); } catch (e) { return fail(e); }
    await applyPayment(inv.id, amt); m.close(); toast(L('اتسجلت الدفعة ✔', 'Payment registered ✔')); go(S.page);
  };
}

// ---------------- chart of accounts ----------------

// ---------------- partners ----------------
// replaced later — see the newer version

// ---------------- reports ----------------

// ---------------- cost centre per project ----------------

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
