/* RAFCO ERP — Procurement — POs, PRs, suppliers, price list, subcontracts, payments
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from procurement.js ──
const PO_ST = { draft: 'مسودة — للاعتماد', approved: 'معتمد', sent: 'مُرسل للمورد', partial: 'استلام جزئي', received: 'تم الاستلام', closed: 'مغلق', cancelled: 'ملغي' };
const PO_UNITS = ['pcs', 'kg', 't', 'm', 'm2', 'LS', 'set', 'roll'];
const supplierOptions = sel => '<option value=""></option>' + (S.suppliers || []).filter(s => s.active !== false || String(s.id) === String(sel)).map(s => `<option value="${s.id}" ${String(s.id) === String(sel) ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
function poCols() {
  return [
    { key: 'po_no', label: 'رقم أمر الشراء', f: p => `<b class="ltr">${esc(p.po_no)}</b>` },
    { key: 'po_date', label: 'التاريخ', f: p => `<span class="num">${esc(p.po_date)}</span>` },
    { key: 'supplier_name', label: 'المورد' },
    { key: 'project_no', label: 'رقم المشروع', f: p => `<span class="ltr">${esc(p.project_no || '')}</span>` },
    { key: 'project_name', label: 'المشروع' },
    { key: 'pr_no', label: 'رقم PR' },
    { key: 'required_date', label: 'مطلوب في', f: p => `<span class="num ${p.required_date && p.required_date < today() && ['approved', 'sent', 'partial'].includes(p.delivery_status) ? 'neg' : ''}">${esc(p.required_date || '')}</span>` },
    { key: 'delivery_status', label: 'الحالة', f: p => poPill(p.delivery_status) },
    { key: 'received_qty', label: 'نسبة الاستلام', v: p => nz(p.ordered_qty) ? nz(p.received_qty) / nz(p.ordered_qty) : 0, f: p => `<span class="num">${nz(p.ordered_qty) ? Math.round(nz(p.received_qty) * 100 / nz(p.ordered_qty)) : 0}%</span>` },
    { key: 'weight_kg', label: 'الوزن t', num: true, sum: true, v: p => nz(p.weight_kg) / 1000, f: p => `<span class="num">${fmt(nz(p.weight_kg) / 1000, 2)}</span>` },
    { key: 'total', label: 'الإجمالي SAR', num: true, sum: true, f: p => `<span class="num">${m2(p.total)}</span>` }
  ];
}
async function pagePOs() {
  await reloadSuppliers();
  const all = await fetchAll(() => S.sb.from('v_pos').select('*').order('id', { ascending: false }));
  $('#page').innerHTML = `<div class="page-head"><h1>أوامر الشراء</h1><div class="grow"></div>${can.proc() ? '<button class="btn green" id="po-new">+ أمر شراء جديد</button>' : ''}<button class="btn ghost" id="po-xl">تصدير Excel</button></div>
    <div class="filters">
      <div><label>الحالة</label><select id="po-st"><option value="open">المفتوحة</option><option value="">الكل</option>${Object.entries(PO_ST).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div><label>المورد</label><select id="po-sup">${supplierOptions('').replace('<option value=""></option>', '<option value="">الكل</option>')}</select></div>
      <div><label>المشروع</label><select id="po-proj">${projOptions()}</select></div>
      <div><label>بحث</label><input type="search" id="po-q"></div>
    </div><div id="po-grid"></div>`;
  const cols = poCols();
  const g = grid($('#po-grid'), { cols, rows: [], onRow: p => openPo(p.id) });
  let cur = [];
  const filter = () => {
    const st = $('#po-st').value, sp = $('#po-sup').value, pj = $('#po-proj').value, q = $('#po-q').value.trim().toLowerCase();
    cur = all.filter(p => (!st || (st === 'open' ? ['draft', 'approved', 'sent', 'partial'].includes(p.delivery_status) : p.delivery_status === st)) &&
      (!sp || String(p.supplier_id) === sp) && (!pj || p.project_no === pj) && (!q || [p.po_no, p.supplier_name, p.project_name, p.pr_no, p.notes].some(v => String(v ?? '').toLowerCase().includes(q))));
    g.set(cur);
  };
  ['po-st', 'po-sup', 'po-proj'].forEach(id => $('#' + id).onchange = filter); $('#po-q').oninput = filter;
  $('#po-xl').onclick = () => exportXlsx(cur, cols.map(c => ({ ...c, x: c.key === 'delivery_status' ? p => PO_ST[p.delivery_status] : c.v })), 'Purchase_Orders');
  if (can.proc()) $('#po-new').onclick = () => editPo(null);
  filter();
}
const SUP_FIELDS = [['name', 'اسم المورد (English) *'], ['name_ar', 'اسم المورد بالعربي'], ['category', 'التصنيف (حديد، بويات، مسامير…)'], ['vat_no', 'الرقم الضريبي'], ['cr_no', 'السجل التجاري'],
  ['city', 'المدينة'], ['street', 'الشارع'], ['district', 'الحي'], ['building_no', 'رقم المبنى'], ['postal_code', 'الرمز البريدي'], ['additional_no', 'الرقم الإضافي'], ['address', 'العنوان'], ['contact_person', 'الشخص المسؤول'], ['phone', 'الجوال'], ['email', 'الإيميل'], ['payment_terms', 'شروط الدفع'], ['notes', 'ملاحظات']];
async function pageSuppliers() {
  await reloadSuppliers();
  const pos = await fetchAll(() => S.sb.from('v_pos').select('supplier_id,status,total'));
  const st = {}; pos.filter(p => !['draft', 'cancelled'].includes(p.status)).forEach(p => { const s = st[p.supplier_id] = st[p.supplier_id] || { n: 0, spend: 0 }; s.n++; s.spend += nz(p.total); });
  const rows = S.suppliers.map(s => ({ ...s, ...(st[s.id] || { n: 0, spend: 0 }) })).sort((a, b) => (a.active === false) - (b.active === false));
  $('#page').innerHTML = `<div class="page-head"><h1>الموردين</h1><div class="grow"></div>${can.proc() ? '<button class="btn green" id="s-new">+ مورد</button>' : ''}<button class="btn ghost" id="s-xl">تصدير Excel</button></div>
    <div class="filters"><div><label>بحث</label><input type="search" id="s-q"></div></div><div id="s-grid"></div>`;
  const cols = [{ key: 'name', label: 'المورد', f: r => `${esc(r.name)}${r.active === false ? ` <span class="pill gray">${L('موقوف', 'inactive')}</span>` : ''}` }, { key: 'name_ar', label: 'بالعربي' }, { key: 'category', label: 'التصنيف' }, { key: 'city', label: 'المدينة' }, { key: 'contact_person', label: 'المسؤول' },
    { key: 'phone', label: 'الجوال', f: s => `<span class="ltr">${esc(s.phone || '')}</span>` }, { key: 'vat_no', label: 'الرقم الضريبي' }, { key: 'payment_terms', label: 'شروط الدفع' },
    { key: 'n', label: 'أوامر الشراء (عدد)', num: true, sum: true }, { key: 'spend', label: 'قيمة المشتريات', num: true, sum: true }];
  const g = grid($('#s-grid'), { cols, rows, onRow: s => can.proc() && editSupplier(s, () => go('suppliers')), sortKey: 'name' });
  $('#s-q').oninput = e => { const q = e.target.value.trim().toLowerCase(); g.set(rows.filter(s => [s.name, s.name_ar, s.category, s.contact_person, s.phone].some(v => String(v ?? '').toLowerCase().includes(q)))); };
  $('#s-xl').onclick = () => exportXlsx(rows, cols, 'Suppliers');
  if (can.proc()) $('#s-new').onclick = () => editSupplier(null, () => go('suppliers'));
}
function editSupplier(s, after) {
  const m = modal({ title: s ? 'تعديل مورد' : 'مورد جديد', wide: true,
    body: `<div class="form-grid">${SUP_FIELDS.map(([k, l]) => `<div class="field ${['address', 'notes'].includes(k) ? 'span2' : ''}"><label>${l}</label><input data-k="${k}" value="${esc(s?.[k] ?? '')}"></div>`).join('')}</div>`,
    foot: `<button class="btn green" id="sp-save">حفظ</button><div class="grow"></div>${s && can.admin() ? '<button class="btn red" id="sp-del">حذف</button>' : ''}` });
  $('#sp-save', m.el).onclick = async () => {
    const d = {}; SUP_FIELDS.forEach(([k]) => { const v = $(`[data-k="${k}"]`, m.el).value.trim(); d[k] = v || null; });
    if (!d.name) return toast('اكتب اسم المورد', true);
    const res = s ? await S.sb.from('suppliers').update(d).eq('id', s.id).select().single() : await S.sb.from('suppliers').insert(d).select().single();
    if (res.error) return fail(res.error); m.close(); toast('تم الحفظ'); after && after(res.data);
  };
  // 2.17: a supplier is stopped, not deleted — his POs, bills and history stay; he can be started again
  if (s && can.admin()) { const b = $('#sp-del', m.el); b.textContent = s.active === false ? L('▶ تشغيل تاني', '▶ Reactivate') : L('⏸ إيقاف', '⏸ Deactivate'); b.className = s.active === false ? 'btn green' : 'btn ghost';
    b.onclick = async () => { const on = s.active === false; if (!on && !(await confirmBox(L('إيقاف المورد؟ مش هيظهر في الاختيارات، وكل حركاته القديمة بتفضل زي ما هي.', 'Deactivate the supplier? He no longer shows in the pick lists; all his history stays.')))) return;
      const { error } = await S.sb.from('suppliers').update({ active: on }).eq('id', s.id); if (error) return fail(error); await reloadSuppliers(); m.close(); go('suppliers'); }; }
}

// ── from purch.js ──
const PR_ST = { draft: L('مسودة', 'Draft'), submitted: L('عند المشتريات', 'At procurement'), po: L('اتعمل أمر شراء', 'PO issued'), partial: L('أمر شراء جزئي', 'Partly ordered'), cancelled: L('ملغي', 'Cancelled'), stock: L('من ستوك رافكو — عند أمين المخزن', 'From RAFCO stock — at the storekeeper'), stock_done: L('اتحوّل من ستوك رافكو', 'Transferred from RAFCO stock') };
const PR_CLS = { draft: 'gray', submitted: 'ret', po: 'in', partial: 'ret', cancelled: 'out', stock: 'ret', stock_done: 'in' };
async function pagePRs2() {
  const [prs, lines] = await Promise.all([fetchAll(() => S.sb.from('purchase_requests').select('*').order('id', { ascending: false })),
    fetchAll(() => S.sb.from('pr_lines').select('pr_id,ordered,unit_wt').not('pr_id', 'is', null))]);
  const agg = {}; lines.forEach(l => { const a = agg[l.pr_id] = agg[l.pr_id] || { n: 0, w: 0 }; a.n++; a.w += nz(l.ordered) * nz(l.unit_wt); });
  const proc = can.proc ? can.proc() : hasR(['procurement', 'admin']);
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
const PAY_TERMS = { cash: [L('كاش', 'Cash'), 0], advance: [L('دفعة مقدمة 100%', '100% advance'), 0], net15: [L('آجل 15 يوم', 'Net 15 days'), 15], net30: [L('آجل 30 يوم', 'Net 30 days'), 30], net45: [L('آجل 45 يوم', 'Net 45 days'), 45], net60: [L('آجل 60 يوم', 'Net 60 days'), 60], net90: [L('آجل 90 يوم', 'Net 90 days'), 90] };

// ── from acc.js ──
// 2.22: the entry and its lines go to the server together (acc_post_move) — balanced or refused, never half written
async function accPost(row, lines, id) { const { data, error } = await S.sb.rpc('acc_post_move', { p_move: row, p_lines: (lines || []).map(l => { const x = { ...l }; delete x.move_id; delete x.id; return x; }), p_id: id || null }); if (error) throw error; return data; }
function journalLines(D, sale) {
  const t = D.move_type, base = { partner_id: D.partner_id || null, project_no: D.project_no || null }, A = c => (accBy(c) || {}).id;
  if (t === 'entry') return D.lines.filter(l => nz(l.debit) || nz(l.credit)).map(l => ({ partner_id: l.partner_id || base.partner_id, project_no: l.project_no || base.project_no, account_id: l.account_id, label: l.label || D.ref || '', debit: nz(l.debit), credit: nz(l.credit), cost_center: l.cost_center || null }));
  if (['in_payment', 'out_payment'].includes(t)) { const j = ACC.jrn.find(x => x.id === D.journal_id), cash = j?.default_account_id || A('101200'), amt = nz(D.amount_total);
    return t === 'in_payment' ? [{ ...base, account_id: cash, label: D.ref || 'Payment', debit: amt, credit: 0 }, { ...base, account_id: partnerAcc(D.partner_id, '102100'), label: D.ref || 'Payment', debit: 0, credit: amt }]
      : [{ ...base, account_id: partnerAcc(D.partner_id, '201100'), label: D.ref || 'Payment', debit: amt, credit: 0 }, { ...base, account_id: cash, label: D.ref || 'Payment', debit: 0, credit: amt }]; }
  const refund = t.endsWith('refund'), out = [], sgn = (refund ? -1 : 1) * (sale ? 1 : -1);   // +1: credit income / debit receivable
  const put = (acc, label, amt, cc) => { if (!amt) return; const v = amt * sgn; out.push({ ...base, account_id: acc, label, debit: v < 0 ? -v : 0, credit: v > 0 ? v : 0, ...(cc ? { cost_center: cc } : {}) }); };
  // every figure in halalas, rounded line by line the same way as the totals of the document
  const amt = l => hal(nz(l.qty) * nz(l.price));
  D.lines.forEach(l => put(l.account_id, l.label || '', amt(l), l.cost_center));
  const tax = D.amount_tax != null ? hal(D.amount_tax) : hal(D.lines.reduce((a, l) => a + hal(amt(l) * nz(l.tax) / 100), 0));
  if (tax) put(A(sale ? '201300' : '104400'), 'VAT 15%', tax);
  const tot = hal(D.lines.reduce((a, l) => a + amt(l), 0) + tax);
  const cust = ['out_invoice', 'out_refund'].includes(t), ret = cust ? hal(D.retention) : 0, adv = cust ? hal(D.advance) : 0;   // a credit note gives the deductions of its invoice back
  put(partnerAcc(D.partner_id, sale ? '102100' : '201100'), D.ref || D.name || '', -hal(tot - ret - adv));
  if (ret) put(A('102200'), L('ضمان أعمال محتجز', 'Retention'), -ret);
  if (adv) put(A('201200'), L('خصم دفعات مقدمة', 'Advance deduction'), -adv);
  return out;
}

// ── from r3.js ──
const PO_OPEN = p => ['approved', 'sent', 'partial'].includes(p.delivery_status) || (['approved', 'sent'].includes(p.status) && p.delivery_status !== 'received');
async function pageProcDash() {
  const [pos, prs] = await Promise.all([fetchAll(() => S.sb.from('v_pos').select('*').order('id', { ascending: false })), fetchAll(() => S.sb.from('purchase_requests').select('*').neq('status', 'cancelled').order('id', { ascending: false }))]);
  const open = prs.filter(r => ['submitted', 'partial'].includes(r.status)), ids = open.map(r => r.id);
  const ls = ids.length ? await fetchAll(() => S.sb.from('pr_lines').select('pr_id,ordered,store_qty,unit_wt').in('pr_id', ids)) : [];
  const wOf = id => ls.filter(l => l.pr_id === id).reduce((a, l) => a + Math.max(0, nz(l.ordered) - nz(l.store_qty)) * nz(l.unit_wt), 0);
  const age = r => Math.floor((Date.now() - new Date(r.released_at || r.created_at).getTime()) / 86400000);
  const stalled = open.filter(r => age(r) >= 3), remT = open.reduce((a, r) => a + wOf(r.id), 0) / 1000;
  const toApprove = pos.filter(p => p.status === 'draft'), transit = pos.filter(PO_OPEN), noInv = pos.filter(p => p.received_at && (!p.invoice_status || p.invoice_status === 'none' || p.invoice_status === 'rejected'));
  const mon = today().slice(0, 7), spend = pos.filter(p => !['draft', 'cancelled'].includes(p.status) && String(p.po_date).startsWith(mon)).reduce((a, p) => a + nz(p.total), 0);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('لوحة المشتريات', 'Procurement dashboard')}</h1><div class="grow"></div>${can.proc() ? `<button class="btn green" id="pd-new">+ ${L('أمر شراء جديد', 'New purchase order')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v">${open.length}</div><div class="l">${L('طلبات شراء جاية', 'Incoming purchase requests')}</div></div>
      <div class="kpi"><div class="v ${stalled.length ? 'neg' : ''}">${stalled.length}</div><div class="l">${L('طلبات متوقفة (3 أيام+)', 'Stalled requests (3+ days)')}</div></div>
      <div class="kpi"><div class="v num">${fmt(remT, 2)} t</div><div class="l">${L('أطنان لسه متشترتش', 'Tons still to buy')}</div></div>
      <div class="kpi"><div class="v">${toApprove.length}</div><div class="l">${L('أوامر شراء للاعتماد', 'POs to approve')}</div></div>
      <div class="kpi"><div class="v">${transit.length}</div><div class="l">${L('في الطريق للمخزن / الموقع', 'On the way')}</div></div>
      <div class="kpi"><div class="v ${noInv.length ? 'neg' : ''}">${noInv.length}</div><div class="l">${L('وصلت ومستنية فاتورة المورد', 'Received — supplier invoice needed')}</div></div>
      <div class="kpi"><div class="v num">${money(spend)}</div><div class="l">${L('مشتريات الشهر SAR', 'Spend this month SAR')}</div></div></div>
    <h3 class="sec">🛒 ${L('طلبات الشراء الجاية', 'Incoming purchase requests')}</h3><div id="pd-pr"></div>
    ${noInv.length ? `<h3 class="sec">🧾 ${L('وصلت — ارفع فاتورة المورد', 'Received — attach the supplier invoice')}</h3><div id="pd-inv"></div>` : ''}
    <h3 class="sec">${L('للاعتماد وفي الطريق', 'To approve and on the way')}</h3><div id="pd-open"></div>`;
  grid($('#pd-pr'), { rows: open, footer: false, onRow: r => openPR(r.id), cols: [{ key: 'pr_no', label: 'PR', f: r => `<b class="ltr">${esc(r.pr_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span> ${esc(pname(r.project_no))}` },
    { key: 'category', label: L('النوع', 'Type'), f: r => esc(prCatName(r.category, r.sub)) + (r.deliver_to === 'site' ? ` <span class="pill ret">${L('للموقع', 'site')}</span>` : '') }, { key: 'requested_by_name', label: L('طلبه', 'By') }, { key: 'dept', label: L('القسم', 'Dept'), f: r => esc(DEPTS[r.dept] || r.dept || '') },
    { key: 'w', label: L('الوزن t', 'Weight t'), num: true, v: r => Math.round(wOf(r.id)) / 1000 }, { key: 'age', label: L('من كام يوم', 'Days'), num: true, v: r => age(r), f: r => `<b class="num ${age(r) >= 3 ? 'neg' : ''}">${age(r)}</b>` }] });
  if (noInv.length) grid($('#pd-inv'), { cols: poCols(), rows: noInv, onRow: p => openPo(p.id), footer: false });
  grid($('#pd-open'), { cols: poCols(), rows: toApprove.concat(transit), onRow: p => openPo(p.id), footer: false });
  if (can.proc()) $('#pd-new').onclick = () => editPo(null);
}

// ── from r11.js ──
Object.assign(PO_ST, { draft: 'Draft — مسودة', approved: 'Released', sent: 'Released — اتبعت للمورد' });
Object.assign(PR_ST, { po: 'Done', partial: L('Done جزئي', 'Partly done') });
const termsField = (v = '') => `<div class="field span2"><label>${L('الشروط والأحكام (Terms & Conditions) — كل شرط في سطر، والبرنامج بيرقّمهم وينسقهم', 'Terms & Conditions — one clause per line; numbered and formatted automatically')}</label>
  <textarea id="po-terms" rows="6" placeholder="${L('مثال:\nالتوريد خلال 7 أيام من تاريخ أمر الشراء\nالمادة مطابقة للمواصفة مع شهادة المصنع', 'e.g.\nDelivery within 7 days of the PO date\nMaterial to spec with mill certificate')}">${esc(v || '')}</textarea></div>`;
async function editPo(p, lines = []) {
  await reloadSuppliers(); const lim = await poLimit();
  if (p && p.status !== 'draft') return toast(L('أمر الشراء Released — مينفعش يتعدل', 'The PO is released — it cannot be edited'), true);
  const h = p || { po_date: today(), vat_pct: 15, discount_pct: 0, delivery_place: 'RAFCO Factory – Dammam', payment_terms: '' };
  const pct0 = p ? (nz(p.discount_pct) || (nz(p.gross) ? Math.round(nz(p.discount) * 10000 / nz(p.gross)) / 100 : 0)) : 0;
  const m = modal({ wide: true, title: p ? `${L('تعديل', 'Edit')} ${p.po_no} (Draft)` : L('أمر شراء جديد', 'New purchase order'),
    body: `<div class="form-grid">
        <div class="field span2"><label>${L('المورد', 'Supplier')} *</label><div style="display:flex;gap:6px"><select id="o-sup" style="flex:1">${supplierOptions(h.supplier_id)}</select><button class="btn ghost sm" type="button" id="o-newsup">+ ${L('مورد', 'Supplier')}</button></div></div>
        <div class="field span2"><label>${L('المشروع', 'Project')} *</label><select id="o-proj">${projOptions(h.project_no || '', false)}</select></div>
        <div class="field"><label>${L('رقم PR', 'PR no.')}</label><input id="o-pr" value="${esc(h.pr_no || '')}"></div>
        <div class="field"><label>${L('تاريخ أمر الشراء', 'PO date')}</label><input type="date" id="o-date" value="${esc(h.po_date || today())}"></div>
        <div class="field"><label>${L('تاريخ الاستلام المطلوب', 'Required by')}</label><input type="date" id="o-req" value="${esc(h.required_date || '')}"></div>
        <div class="field"><label>${L('الديو (شروط الدفع)', 'Payment terms (due)')} *</label><select id="o-term"><option value=""></option>${Object.entries(PAY_TERMS).map(([k, [t]]) => `<option value="${k}" ${h.payment_term === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="field"><label>${L('تفاصيل الدفع', 'Payment details')}</label><input id="o-pay" list="dl-opay" value="${esc(h.payment_terms || '')}"></div>
        <div class="field"><label>${L('مكان التسليم', 'Delivery place')} *</label><input id="o-place" value="${esc(h.delivery_place || '')}"></div>
        <div class="field"><label>${L('شروط التوريد', 'Delivery terms')}</label><input id="o-dterms" value="${esc(h.delivery_terms || '')}"></div>
        <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="o-notes" value="${esc(h.notes || '')}"></div>
        <div class="field"><label>${L('خصم المورد %', 'Supplier discount %')}</label><input type="number" step="0.01" min="0" max="100" id="o-disc" class="ltr" value="${esc(pct0)}"></div>
        <div class="field"><label>${L('الضريبة %', 'VAT %')}</label><input id="o-vat" class="ltr" value="${esc(h.vat_pct ?? 15)}"></div>
        ${termsField(h.terms)}
      </div>${datalist('dl-opay', ['Cash', '100% advance', '50% advance, 50% on delivery', 'Credit 30 days', 'Credit 60 days'])}${datalist('dl-gr3', S.lookups.grade || [])}
      <table class="lines"><thead><tr><th style="width:130px">${L('النوع', 'Type')}</th><th style="width:80px">${L('الرتبة', 'Grade')}</th><th style="width:66px">${L('السمك', 'Thk')}</th><th style="width:90px">${L('المقاس', 'Size')}</th><th style="width:66px">${L('الطول', 'Length')}</th>
        <th>${L('الكود والوصف', 'Code & description')}</th><th style="width:70px">${L('الوحدة', 'Unit')}</th><th style="width:76px">${L('الكمية', 'Qty')}</th><th style="width:90px">${L('وزن القطعة kg', 'Unit wt kg')}</th><th style="width:96px">${L('سعر الوحدة', 'Unit price')}</th><th style="width:110px">${L('الإجمالي', 'Amount')}</th><th style="width:22px"></th></tr></thead>
        <tbody id="o-lines"></tbody></table>
      <div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn ghost sm" id="o-add">+ ${L('سطر', 'Line')}</button><div class="grow"></div><div id="o-total" class="pr-tot"></div></div><div id="o-need" class="muted"></div><div id="o-bud"></div>`,
    foot: `<button class="btn green" id="o-save">✔ ${L('حفظ وإصدار (Draft للاعتماد)', 'Save & issue (Draft for approval)')}</button>` });
  const tb = $('#o-lines', m.el); $('#o-proj', m.el).addEventListener('change', () => total());
  const gross = () => $$('tr', tb).reduce((a, tr) => a + nz($('[data-f="qty"]', tr).value) * nz($('[data-f="unit_price"]', tr).value), 0);
  function total() { const t = poTotals(gross(), $('#o-disc', m.el).value, $('#o-vat', m.el).value); $('#o-total', m.el).innerHTML = poTotalsHtml(t);
    $('#o-need', m.el).textContent = t.net > 0 ? `✍ ${L('هيروح للاعتماد عند', 'Goes for approval to')} ${NEED_AR[poNeedOf(t.net, lim)]} (${L('الحد', 'limit')} ${money(lim)} SAR)` : '';
    if (typeof poBudgetPaint === 'function') poBudgetPaint($('#o-bud', m.el), $('#o-proj', m.el).value, h.category, t.net, $$('tr', tb).reduce((a, tr) => a + nz($('[data-f="qty"]', tr).value) * nz($('[data-f="unit_wt"]', tr).value), 0)); }
  function add(l = {}) {
    const tr = document.createElement('tr');
    tr._pr = l.pr_line_id || null; tr._code = l.code || null; tr._wtManual = l.unit_wt != null && Math.abs(nz(l.unit_wt) - nz(Calc.unitWeight(l, S.sections))) > 1e-6;
    tr._wtOld = Calc.isOldTubeWeight(l, l.unit_wt); // old tube weight: kept as stored until the item itself changes
    tr.innerHTML = `<td><select data-f="type">${typeOptions(l.type || 'Plate / Sheet', false)}</select></td><td><input data-f="grade" list="dl-gr3" value="${esc(l.grade || '')}"></td>
      <td><input data-f="thk" class="ltr" value="${esc(l.thk ?? '')}"></td><td><input data-f="size" class="ltr" value="${esc(l.size ?? '')}"></td><td><input data-f="length" class="ltr" value="${esc(l.length ?? '')}"></td>
      <td class="auto"><div class="ltr" data-o="code"></div><div class="ltr" data-o="descr"></div></td>
      <td><select data-f="unit">${PO_UNITS.map(u => `<option ${u === (l.unit || 'pcs') ? 'selected' : ''}>${u}</option>`).join('')}</select></td>
      <td><input data-f="qty" class="ltr" value="${esc(l.qty ?? '')}"></td><td><input data-f="unit_wt" class="ltr" value="${esc(l.unit_wt != null ? +Number(l.unit_wt).toFixed(4) : '')}"></td>
      <td><input data-f="unit_price" class="ltr" value="${esc(l.unit_price ?? '')}"></td><td class="num" data-o="amt"></td><td><span class="del-line">✕</span></td>`;
    tr._descr = l.descr || null;
    const v = f => $(`[data-f="${f}"]`, tr).value.trim();
    const upd = ch => {
      const it = { type: v('type'), grade: v('grade'), thk: v('thk'), size: v('size'), length: v('length') };
      if (['type', 'grade', 'thk', 'size', 'length'].includes(ch)) { tr._code = null; tr._descr = null; }
      if (tr._wtOld && ['type', 'thk', 'size', 'length', 'unit_wt'].includes(ch)) tr._wtManual = tr._wtOld = false;
      if (ch === 'unit_wt') tr._wtManual = v('unit_wt') !== '';
      if (!tr._wtManual) { const w = Calc.unitWeight(it, S.sections); $('[data-f="unit_wt"]', tr).value = w == null ? '' : +w.toFixed(4); }
      $('[data-o="code"]', tr).textContent = tr._code || Calc.materialCode(it); $('[data-o="descr"]', tr).textContent = tr._descr || Calc.description(it);
      $('[data-o="amt"]', tr).textContent = m2(nz(v('qty')) * nz(v('unit_price'))); total();
    };
    $$('input,select', tr).forEach(i => i.addEventListener('input', () => upd(i.dataset.f)));
    $('.del-line', tr).onclick = () => { tr.remove(); total(); };
    tb.appendChild(tr); upd(); return tr;
  }
  (lines.length ? lines : [{}]).forEach(l => add(l));
  ['o-disc', 'o-vat'].forEach(i => $('#' + i, m.el).oninput = total);
  $('#o-newsup', m.el).onclick = () => editSupplier(null, async s => { await reloadSuppliers(); $('#o-sup', m.el).innerHTML = supplierOptions(s?.id); });
  $('#o-add', m.el).onclick = () => { const last = $$('tr', tb).pop(); const tr = add(last ? { type: $('[data-f="type"]', last).value, grade: $('[data-f="grade"]', last).value } : {}); $('[data-f="thk"]', tr).focus(); };
  $('#o-save', m.el).onclick = async () => {
    const pct = nz($('#o-disc', m.el).value);
    const head = { supplier_id: Number($('#o-sup', m.el).value) || null, project_no: $('#o-proj', m.el).value || null, pr_no: $('#o-pr', m.el).value.trim() || null,
      po_date: $('#o-date', m.el).value || today(), required_date: $('#o-req', m.el).value || null, payment_terms: $('#o-pay', m.el).value.trim() || (PAY_TERMS[$('#o-term', m.el).value] || [])[0] || null, payment_term: $('#o-term', m.el).value || null, due_days: (PAY_TERMS[$('#o-term', m.el).value] || [])[1] ?? null,
      delivery_place: $('#o-place', m.el).value.trim() || null, delivery_terms: $('#o-dterms', m.el).value.trim() || null, notes: $('#o-notes', m.el).value.trim() || null,
      vat_pct: nz($('#o-vat', m.el).value), discount_pct: pct, terms: $('#po-terms', m.el).value.trim() || null, appr_note: null };
    if (!head.supplier_id || !head.project_no || !head.payment_term || !head.delivery_place) return toast(L('المورد والمشروع والديو (شروط الدفع) ومكان التسليم مطلوبين', 'Supplier, project, payment terms and delivery place are required'), true);
    if (pct < 0 || pct >= 100) return toast(L('الخصم لازم يكون بين 0 و 100%', 'Discount must be between 0 and 100%'), true);
    const nn = s => (s === '' ? null : Number(s));
    const rows = $$('tr', tb).map((tr, i) => {
      const v = f => $(`[data-f="${f}"]`, tr).value.trim();
      const it = { type: v('type'), grade: v('grade') || null, thk: nn(v('thk')), size: v('size') || null, length: nn(v('length')) };
      return { ...it, sort: i, pr_line_id: tr._pr, code: tr._code || Calc.materialCode(it), descr: tr._descr || Calc.description(it), unit: v('unit'), qty: nz(v('qty')), unit_price: nz(v('unit_price')),
        unit_wt: nn(v('unit_wt')), _bad: [v('thk'), v('length'), v('qty'), v('unit_price'), v('unit_wt')].some(x => x !== '' && isNaN(Number(x))) };
    }).filter(r => r.qty);
    if (!rows.length) return toast(L('أضف صنف واحد على الأقل بكمية', 'Add at least one line with a quantity'), true);
    if (rows.some(r => r._bad)) return toast(L('في رقم مش صحيح', 'A number is not valid'), true);
    if (rows.some(r => !(r.unit_price > 0))) return toast(L('اكتب سعر كل بند', 'Enter a price for every line'), true);
    const t = poTotals(rows.reduce((a, r) => a + r.qty * r.unit_price, 0), pct, head.vat_pct); head.discount = t.disc; head.appr_need = poNeedOf(t.net, lim);
    if (typeof poBudgetCheck === 'function') { const ob = await poBudgetCheck(head.project_no, h.category, t.net, rows.reduce((a, r) => a + r.qty * nz(r.unit_wt), 0));
      head.over_budget_pct = ob.over; head.budget_note = ob.note || null; if (ob.over > 5) { head.appr_need = 'ceo'; head.appr_note = ob.note; } }
    $('#o-save', m.el).disabled = true;
    try {
      let id = p?.id, po = p;
      if (p) { const { error } = await S.sb.from('purchase_orders').update(head).eq('id', id); if (error) throw error; const { error: e2 } = await S.sb.from('po_lines').delete().eq('po_id', id); if (e2) throw e2; }
      else { const { data: no } = await S.sb.rpc('next_po_no');
        const { data, error } = await S.sb.from('purchase_orders').insert({ ...head, po_no: no, status: 'draft', issued_by_name: S.profile.full_name || null }).select().single(); if (error) throw error; id = data.id; po = data; }
      const { error: e3 } = await S.sb.from('po_lines').insert(rows.map(({ _bad, ...r }) => ({ ...r, po_id: id }))); if (e3) throw e3;
      await poNotifyApprover({ ...po, ...head, id }, head.appr_need, t.net);
      m.close(); toast(`Draft ✔ ${L('راح للاعتماد عند', 'sent for approval to')} ${NEED_AR[head.appr_need]}`); refreshInbox(); openPo(id);
    } catch (e) { fail(e); $('#o-save', m.el).disabled = false; }
  };
}
{ const base = pagePRs2; pagePRs2 = async function () { await base(); const st = $('#pq-st'); if (st) { st.value = ''; st.dispatchEvent(new Event('change')); } }; }
{ const base = pagePOs; pagePOs = async function () { await base(); const st = $('#po-st'); if (st) { st.value = ''; st.dispatchEvent(new Event('change')); } }; }

// ── from r12.js ──
{ const base = pagePOs; pagePOs = async function () { await base();
    const invs = await fetchAll(() => S.sb.from('po_invoices').select('po_id,status')).catch(() => []);
    const st = id => { const v = invs.filter(x => x.po_id === id); return !v.length ? 'none' : v.some(x => x.status === 'pending') ? 'pending' : v.some(x => x.status === 'rejected') ? 'rejected' : 'approved'; };
    const head = $('#page .page-head'); if (!head || $('#po-invf')) return;
    head.insertAdjacentHTML('beforeend', `<select id="po-invf"><option value="">${L('فاتورة المورد: الكل', 'Supplier invoice: all')}</option><option value="none">${L('الفاتورة: مترفعتش', 'Invoice: not uploaded')}</option><option value="pending">${L('عند الحسابات', 'With accounts')}</option><option value="approved">${L('معتمدة', 'Approved')}</option><option value="rejected">${L('مرفوضة', 'Rejected')}</option></select>`);
    const pg = S.page; let ob; const decorate = () => { if (S.page !== pg || !$('#po-invf')) { ob?.disconnect(); return; } const tb = $('#page table.grid'); if (!tb) return;
      const th = $('thead tr', tb); if (th && !$('.th-inv', th)) th.insertAdjacentHTML('beforeend', `<th class="th-inv">${L('فاتورة المورد', 'Supplier invoice')}</th>`);
      $$('tbody tr', tb).forEach(tr => { if ($('.td-inv', tr)) return; const no = (tr.textContent.match(/PO-[\w-]+/) || [])[0];
        const p = (S._poRows || []).find(x => x.po_no === no); const s = p ? (p.received_at || nz(p.received_qty) > 0 ? st(p.id) : (st(p.id) === 'none' ? '' : st(p.id))) : '';
        tr.dataset.inv = s; tr.insertAdjacentHTML('beforeend', `<td class="td-inv">${s ? `<span class="pill ${s === 'none' ? 'out' : INV_ST[s]?.[1] || 'gray'}">${s === 'none' ? L('مترفعتش', 'Not uploaded') : esc(INV_ST[s]?.[0] || s)}</span>` : ''}</td>`); });
      const f = $('#po-invf').value; $$('tbody tr', tb).forEach(tr => { if (f) tr.style.display = tr.dataset.inv === f ? '' : 'none'; }); };
    S._poRows = await fetchAll(() => S.sb.from('v_pos').select('id,po_no,received_at,received_qty')).catch(() => []);
    $('#po-invf').onchange = () => { $$('#page tbody tr').forEach(tr => tr.style.display = ''); decorate(); };
    ob = new MutationObserver(() => decorate()); ob.observe($('#page'), { childList: true, subtree: true }); decorate(); }; }
async function pagePriceList() {
  const rows = await fetchAll(() => S.sb.from('price_list').select('*').order('code')).catch(() => []); await reloadSuppliers();
  const sn = id => (S.suppliers || []).find(s => s.id === id)?.name || '';
  $('#page').innerHTML = `<div class="page-head"><h1>💲 ${L('قايمة أسعار الوحدات', 'Unit price list')}</h1><div class="grow"></div>
      <button class="btn ghost" id="pl-tpl">⬇ ${L('نموذج Excel', 'Excel template')}</button><label class="btn green">⬆ ${L('رفع Excel بالأسعار', 'Upload prices (Excel)')}<input type="file" id="pl-up" accept=".xlsx,.xls,.csv" hidden></label></div>
    <p class="muted">${L('آخر سعر لكل صنف بيتحفظ أوتوماتيك من كل أمر شراء. رفع الإكسل بيحدّث الأسعار (الكود + الوحدة + السعر، واختياري: المورد والسعر بالطن). في تحويل طلب الشراء لأمر شراء السعر بينزل لوحده (سعر المورد المختار الأول، وإلا السعر العام) وتقدر تعدّله.', 'The last price of every item is kept automatically from each PO. Uploading Excel updates the prices (code + unit + price; optional supplier and price per ton). In PR → PO the price fills in by itself (the chosen supplier first, else the general price) and can be changed.')}</p>
    <input type="search" id="pl-q" placeholder="${L('بحث', 'Search')}" style="max-width:280px"><div id="pl-g"></div>`;
  const draw = () => { const v = $('#pl-q').value.trim().toLowerCase(); grid($('#pl-g'), { rows: rows.filter(r => !v || `${r.code} ${r.descr} ${sn(r.supplier_id)}`.toLowerCase().includes(v)), footer: false, cols: [
    { key: 'code', label: L('الكود', 'Code'), f: r => `<b class="ltr">${esc(r.code)}</b>` }, { key: 'descr', label: L('الوصف', 'Description'), f: r => `<span class="ltr">${esc(r.descr || '')}</span>` }, { key: 'unit', label: L('الوحدة', 'Unit') },
    { key: 'price', label: L('السعر', 'Price'), num: true, f: r => `<span class="num">${m2(r.price)}</span>` }, { key: 'price_t', label: L('السعر / طن', 'Price / t'), num: true },
    { key: 'supplier_id', label: L('المورد', 'Supplier'), f: r => esc(sn(r.supplier_id) || L('عام', 'General')) }, { key: 'source', label: L('المصدر', 'Source'), f: r => r.source === 'excel' ? 'Excel' : esc(r.po_no || 'PO') },
    { key: 'updated_at', label: L('آخر تحديث', 'Updated'), f: r => `<span class="num">${esc(String(r.updated_at || '').slice(0, 10))}</span>` }] }); };
  $('#pl-q').oninput = draw; draw();
  $('#pl-tpl').onclick = () => { const ws = XLSX.utils.aoa_to_sheet([['Code', 'Description', 'Unit', 'Price', 'Price per ton', 'Supplier']].concat(rows.map(r => [r.code, r.descr, r.unit, r.price, r.price_t, sn(r.supplier_id)]))); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Prices'); XLSX.writeFile(wb, 'RAFCO_Price_List.xlsx'); };
  $('#pl-up').onchange = async e => { const f = e.target.files[0]; if (!f) return;
    try { const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }), aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      const hi = aoa.findIndex(r => r.some(c => /^code|كود/i.test(String(c).trim()))); if (hi < 0) throw new Error(L('مش لاقي عمود Code', 'No Code column'));
      const H = aoa[hi].map(c => String(c).trim().toLowerCase()), col = re => H.findIndex(h => re.test(h));
      const cC = col(/^code|كود/), cD = col(/desc|وصف/), cU = col(/^unit|وحدة/), cP = col(/^price$|^unit price|سعر الوحدة|^السعر$/), cT = col(/ton|طن/), cS = col(/supplier|مورد/);
      const out = aoa.slice(hi + 1).filter(r => String(r[cC] || '').trim()).map(r => { const s = cS >= 0 ? String(r[cS] || '').trim() : ''; const sup = s ? (S.suppliers || []).find(x => x.name.toLowerCase() === s.toLowerCase()) : null;
        return { code: String(r[cC]).trim(), descr: cD >= 0 ? String(r[cD] || '').trim() || null : null, unit: cU >= 0 ? String(r[cU] || '').trim() || null : null, price: cP >= 0 ? Number(r[cP]) || 0 : 0, price_t: cT >= 0 ? Number(r[cT]) || null : null, supplier_id: sup?.id || null, source: 'excel', updated_at: new Date().toISOString() }; })
        .filter(r => r.price > 0 || r.price_t > 0);
      if (!out.length) throw new Error(L('مفيش أسعار في الملف', 'No prices in the file'));
      for (let i = 0; i < out.length; i += 500) { const { error } = await S.sb.rpc('price_list_upsert', { p_rows: out.slice(i, i + 500) }); if (error) throw error; }
      toast(`✔ ${out.length} ${L('سعر اتحدث', 'prices updated')}`); pagePriceList(); } catch (er) { fail(er); } };
}
const SC_ST = { requested: [L('عند المشتريات', 'With procurement'), 'ret'], pr: [L('طلب شراء', 'PR raised'), 'ret'], po: [L('أمر شراء', 'PO'), 'ret'], working: [L('شغال', 'Working'), 'in'], done: [L('خلص', 'Done'), 'in'], cancelled: [L('ملغي', 'Cancelled'), 'gray'] };
const SP_ST = { proc: [L('عند المشتريات', 'With procurement'), 'ret'], ceo: [L('عند السي إي أو', 'With the CEO'), 'ret'], approved: [L('اتعتمد — مستحق في الحسابات', 'Approved — payable in accounts'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
async function pageSubcon() {
  const [rs, ps] = await Promise.all([fetchAll(() => S.sb.from('subcon_requests').select('*').order('id', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('subcon_payments').select('*').in('status', ['proc', 'ceo']).order('id')).catch(() => [])]);
  const proc = can.proc() || procMgrOnly();
  $('#page').innerHTML = `<div class="page-head"><h1>👷 ${L('مقاولين الباطن', 'Sub-contractors')}</h1></div>
    ${ps.length ? `<div class="card"><h3 class="sec" style="margin-top:0">💰 ${L('طلبات دفعات', 'Payment requests')} (${ps.length})</h3><div id="sp-g"></div></div>` : ''}<div id="sc-g"></div>`;
  grid($('#sc-g'), { rows: rs, footer: false, onRow: r => openSubcon(r), cols: [{ key: 'sc_no', label: L('الرقم', 'No.'), f: r => `<b class="ltr">${esc(r.sc_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span> ${esc(pname(r.project_no))}` },
    { key: 'title', label: L('الشغل', 'Work') }, { key: 'progress', label: '%', num: true }, { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${SC_ST[r.status]?.[1]}">${esc(SC_ST[r.status]?.[0] || r.status)}</span>` }, { key: 'requested_by_name', label: L('طلبه', 'By') }] });
  if (ps.length) grid($('#sp-g'), { rows: ps, footer: true, cols: [{ key: 'project_no', label: L('المشروع', 'Project') }, { key: 'term_text', label: L('الدفعة', 'Instalment') }, { key: 'amount', label: L('المبلغ', 'Amount'), num: true, sum: true },
    { key: 'f', label: '📎', f: x => `<span class="link" data-spf="${esc(x.file_path)}">📎</span>${drvA(x.file_path)}` }, { key: 'status', label: L('الحالة', 'Status'), f: x => `<span class="pill ${SP_ST[x.status][1]}">${esc(SP_ST[x.status][0])}</span>` },
    { key: 'x', label: '', f: x => (x.status === 'proc' && proc) || (x.status === 'ceo' && isCEO()) ? `<button class="btn green sm" data-spok="${x.id}">✔ ${x.status === 'ceo' ? L('اعتماد — اصرف', 'Approve — pay') : 'OK'}</button> <button class="btn red sm" data-spno="${x.id}">✖</button>` : '' }] });
  $$('[data-spf]').forEach(a => a.onclick = () => downloadPath(a.dataset.spf));
  $$('[data-spno]').forEach(b => b.onclick = async () => { const n = await prompt2(L('سبب الرفض', 'Reason'), ''); if (!n) return; await S.sb.from('subcon_payments').update({ status: 'rejected', note: n }).eq('id', Number(b.dataset.spno)); pageSubcon(); });
  $$('[data-spok]').forEach(b => b.onclick = async () => { const x = ps.find(y => y.id === Number(b.dataset.spok));
    try { if (x.status === 'proc') { await S.sb.from('subcon_payments').update({ status: 'ceo', proc_by_name: myName(), proc_at: new Date().toISOString() }).eq('id', x.id); await notify(['ceo'], `💰 ${x.project_no}: ${L('دفعة مقاول باطن مستنية اعتمادك', 'sub-contractor payment waiting for you')} ${money(x.amount)}`, { project_no: x.project_no, kind: 'subcon_pay' }); }
      else { await accLoad(); const { data: po } = await S.sb.from('v_pos').select('*').eq('id', x.po_id).single(); await reloadSuppliers(); const sup = (S.suppliers || []).find(s => s.id === po.supplier_id) || {};
        let pt = ACC.partners.find(p => p.supplier_id === po.supplier_id); if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: po.supplier_name || 'Sub-contractor', kind: 'vendor', supplier_id: po.supplier_id, vat_no: sup.vat_no || null }).select().single(); if (error) throw error; ACC.partners.push(data); pt = data; }
        const vat = nz(po.vat_pct ?? 15), u = Math.round(nz(x.amount) / (1 + vat / 100) * 100) / 100, D = { move_type: 'in_invoice', partner_id: pt.id, project_no: x.project_no, ref: `${po.po_no} — ${x.term_text || 'Sub-contractor'}`, move_date: today(), lines: [{ label: `${po.po_no} — ${x.term_text || ''}`, account_id: (accBy('501000') || {}).id, qty: 1, price: u, tax: vat }], amount_tax: Math.round((nz(x.amount) - u) * 100) / 100 };
        const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'in_invoice' });
        const mv = await accPost({ name: nm, move_type: 'in_invoice', journal_id: ACC.jrn.find(j => j.type === 'purchase')?.id || null, move_date: D.move_date, due_date: D.move_date, partner_id: pt.id, project_no: x.project_no, ref: D.ref, lines: D.lines, amount_untaxed: u, amount_tax: Math.round((nz(x.amount) - u) * 100) / 100, amount_total: nz(x.amount), attachment: x.file_path, po_id: po.id, state: 'posted' }, journalLines(D, false).map(l => ({ ...l, line_date: D.move_date })));
        await S.sb.from('subcon_payments').update({ status: 'approved', ceo_by_name: myName(), ceo_at: new Date().toISOString(), move_id: mv.id }).eq('id', x.id);
        await notify(['accountant', 'dept:accounts', 'pm'], `💰 ${x.project_no}: ${L('دفعة مقاول باطن اتعتمدت — مستحقة', 'sub-contractor payment approved — payable')} ${money(x.amount)} → ${po.supplier_name || ''}`, { project_no: x.project_no, kind: 'acc' }); }
      await logEvent({ pcode: x.project_no }, 'note', `💰 ${L('دفعة مقاول', 'sub-contractor payment')} ${money(x.amount)} — ${x.status === 'proc' ? 'OK ' + L('المشتريات', 'procurement') : L('اعتماد السي إي أو', 'CEO approval')} (${myName()})`);
      toast('✔'); refreshInbox(); pageSubcon(); } catch (e) { fail(e); } });
}

// ── from r13.js ──
async function openSubcon(r) {
  const fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('job_id', -3000000 - r.id)).catch(() => []);
  const m = modal({ wide: true, title: `👷 ${r.sc_no} — ${r.project_no} — ${r.title}`, body: `<p><span class="pill ${SC_ST[r.status]?.[1]}">${esc(SC_ST[r.status]?.[0] || r.status)}</span> ${L('طلبه', 'By')}: <b>${esc(r.requested_by_name || '')}</b></p><p>${esc(r.scope || '')}</p>
      <p class="muted">${L('المدة', 'Duration')}: ${esc(r.duration || '—')} — ${esc(r.location || '')} — ${L('يبدأ', 'Start')}: ${esc(r.start_date || '—')}</p><div id="scf"></div>`,
    foot: `<button class="btn ghost" id="sc-ch">💬 Chat</button>${(can.proc() || isProcU()) && ['requested', 'pr'].includes(r.status) && !r.po_id ? `<button class="btn green" id="sc-pr">🛒 ${L('اعمل أمر الشراء للمقاول', 'Make the sub-contract PO')}</button>` : ''}${r.po_id ? `<button class="btn ghost" id="sc-po">📄 PO</button>` : ''}` });
  if (fs.length) folderViewer($('#scf', m.el), fs.map(f => ({ ...f })), { title: L('ملفات الطلب', 'Request files'), zip: r.sc_no });
  $('#sc-ch', m.el).onclick = () => openChat({ type: 'subcon', id: r.id, title: `👷 ${r.sc_no} — ${r.title}`, pno: r.project_no });
  $('#sc-po', m.el)?.addEventListener('click', () => { m.close(); openPo(r.po_id); });
  $('#sc-pr', m.el)?.addEventListener('click', async () => { m.close();
    if (r.pr_id) { try { const { pr: p2, lines } = await prLoad(r.pr_id); await prToPo(p2, lines); } catch (e) { fail(e); } return; }
    prForm({ category: 'subcontract', dept: 'pm', project_no: r.project_no, note: `${r.sc_no} — ${r.title}`, after: async pr => { if (!pr) return;
      await S.sb.from('subcon_requests').update({ status: 'pr', pr_id: pr.id }).eq('id', r.id);
      if (pr.status !== 'draft') try { const { pr: p2, lines } = await prLoad(pr.id); await prToPo(p2, lines); } catch (e) { fail(e); } } }, [{ item: r.title, spec: r.scope, unit: 'LS', qty: '1' }]); });
}

// ── from r14.js ──
const PRQ_ST = { requested: [L('عند الحسابات', 'With accounts'), 'ret'], in_sheet: [L('في البيمنت شيت', 'In payment sheet'), 'in'], paid: [L('اتدفع', 'Paid'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
async function pageProcPay() {
  const P = $('#page'), pr = can.proc();
  const [reqs, alerts] = await Promise.all([fetchAll(() => S.sb.from('pay_requests').select('*').order('id', { ascending: false }).limit(200)).catch(() => []), fetchAll(() => S.sb.from('supplier_alerts').select('*').order('id', { ascending: false }).limit(200)).catch(() => [])]);
  // a request whose payment-sheet line got paid → paid
  const ins = reqs.filter(r => r.status === 'in_sheet' && r.line_id);
  if (ins.length) { const ls = (await S.sb.from('payment_sheet_lines').select('id,paid_move_id,decision').in('id', ins.map(r => r.line_id))).data || [];
    for (const r of ins) { const l = ls.find(x => x.id === r.line_id); const st = l?.paid_move_id ? 'paid' : l?.decision === 'rejected' ? 'rejected' : null;
      if (st) { r.status = st; S.sb.from('pay_requests').update({ status: st }).eq('id', r.id).then(() => {}, () => {}); } } }
  P.innerHTML = `<div class="page-head"><h1>💸 ${L('طلبات الصرف وتنبيهات الموردين', 'Payment requests & supplier alerts')}</h1><div class="grow"></div>
      ${pr ? `<button class="btn ghost" id="pp-al">🔔 ${L('تنبيه دفع لمورد', 'Supplier payment alert')}</button><button class="btn green" id="pp-rq">+ ${L('طلب صرف', 'Payment request')}</button>` : ''}</div>
    <h3 class="sec">🔔 ${L('التنبيهات المفتوحة', 'Open alerts')}</h3><div class="sa-list">${alerts.filter(a => a.status === 'open').map(a => supAlertHtml(a, false)).join('') || `<div class="muted">${L('مفيش', 'None')}</div>`}</div>
    <h3 class="sec">💸 ${L('طلبات الصرف', 'Payment requests')}</h3><table class="grid"><thead><tr><th>${L('رقم', 'No.')}</th><th>${L('لمين', 'Payee')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('مطلوب قبل', 'Needed by')}</th><th>${L('السبب', 'Reason')}</th><th>${L('الحالة', 'Status')}</th></tr></thead><tbody>
      ${reqs.map(r => `<tr><td class="ltr"><b>${esc(r.req_no || '')}</b></td><td>${esc(r.payee)}</td><td class="num">${money(r.amount)}</td><td class="ltr">${esc(r.needed_by || '')}</td><td>${esc(r.reason || '')}</td><td><span class="pill ${PRQ_ST[r.status]?.[1]}">${PRQ_ST[r.status]?.[0]}</span>${r.acc_note ? ' — ' + esc(r.acc_note) : ''}</td></tr>`).join('') || `<tr><td colspan="6" class="muted">${L('مفيش', 'None')}</td></tr>`}</tbody></table>
    <h3 class="sec">✔ ${L('تنبيهات اتردت', 'Answered alerts')}</h3><table class="grid"><tbody>${alerts.filter(a => a.status !== 'open').slice(0, 30).map(a => `<tr><td>${esc(a.payee)}</td><td class="num">${a.amount ? money(a.amount) : ''}</td><td class="ltr">${esc(a.needed_by || '')}</td><td>×${a.alert_count}</td><td>${esc(a.done_note || '')} — ${esc(a.done_by_name || '')}</td></tr>`).join('') || `<tr><td class="muted">${L('مفيش', 'None')}</td></tr>`}</tbody></table>`;
  if ($('#pp-rq')) $('#pp-rq').onclick = () => payRequestForm();
  if ($('#pp-al')) $('#pp-al').onclick = () => supAlertForm();
  wireSupAlerts(P, alerts, pageProcPay);
}
