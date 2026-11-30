/* RAFCO ERP — round 9 (v2.8): who raises which purchase request, strict stock matching, receipts by the store / site only,
   PO Draft → Released with an approval limit (procurement manager under the limit, CEO above it), discount %, typed terms & conditions,
   DRAFT watermark, PR "Done" and PO lists that keep every record, bolt list as its own file, PRs after the detailing manager's release. */
'use strict';

// ======================================================================
//  1. which department may raise which purchase request
//     consumables → store manager only · paint → technical office (inside detailing) · machine spare parts → maintenance only
// ======================================================================
const PR_ENG = d => ['design', 'detailing'].includes(d);
{ const base = prChooser;
  prChooser = function (dept, project, opt = {}) {
    const hide = [];
    if (dept !== 'store') hide.push('consumables');                       // consumables: the store manager only
    if (dept !== 'maintenance') hide.push('spare_parts');
    const saved = hide.filter(k => PRC[k]).map(k => [k, PRC[k]]); saved.forEach(([k]) => delete PRC[k]);
    try { return base(dept, project, opt); } finally { saved.forEach(([k, v]) => { PRC[k] = v; }); }
  }; }
{ const base = prForm;
  prForm = function (h, lines) {
    if (h?.category === 'consumables' && (PR_ENG(h.dept) || (h.dept === 'installation' && !['storekeeper', 'admin'].includes(ME().role))))
      return toast(L('طلب شراء المستهلكات بيعمله مدير المخزن بس', 'Consumables purchase requests are raised by the store manager only'), true);
    return base(h, lines);
  }; }

// ======================================================================
//  2. RAFCO stock while writing a PR: only the SAME grade, thickness and size (or bigger) counts as "from stock"
//     anything close is shown as a hint only — no "take" button, so the request is never closed on the wrong material
// ======================================================================
prStockMatch = function (cat, l, c) {
  const R = PRSTK.rows; if (!R.length) return { exact: null, near: [] };
  const lo = v => String(v ?? '').trim().toLowerCase(), num = v => Number(String(v ?? '').replace(/[^0-9.]/g, '')) || 0;
  if (cat === 'plates' || cat === 'hot_rolled') {
    const it = c.norm || prNorm(cat, l); if (!it.type) return { exact: null, near: [] };
    const sameType = r => lo(r.type) === lo(it.type), sameGrade = r => !it.grade || lo(r.grade) === lo(it.grade), sameThk = r => Math.abs(num(r.thk) - num(it.thk)) < 0.001;
    const longEnough = r => !num(it.length) || num(r.length) >= num(it.length) - 0.001;
    const fits = cat === 'plates' ? (r => num(r.size) >= num(it.size) - 0.001 && longEnough(r)) : (r => lo(String(r.size).replace(/\s+/g, '').replace(/[*×]/g, 'x')) === lo(it.size) && longEnough(r));
    const exact = R.find(r => r.code && r.code === c.code) || R.find(r => sameType(r) && sameGrade(r) && sameThk(r) && fits(r)) || null;
    const near = R.filter(r => r !== exact && sameType(r) && (cat === 'plates' ? sameThk(r) : lo(String(r.size).replace(/\s+/g, '').replace(/[*×]/g, 'x')) === lo(it.size))).slice(0, 4);
    return { exact, near };
  }
  if (cat === 'fasteners') { const exact = R.find(r => r.code && r.code === c.code) || null; return { exact, near: [] }; }
  const words = String([l.item, l.spec].filter(Boolean).join(' ')).toLowerCase().split(/[^a-z0-9؀-ۿ.]+/).filter(w => w.length > 2);
  if (!words.length) return { exact: null, near: [] };
  const hits = R.map(r => ({ r, n: words.filter(w => String(r.descr || '').toLowerCase().includes(w)).length })).filter(x => x.n);
  const full = hits.filter(x => x.n === words.length).sort((a, b) => b.n - a.n);
  return { exact: full.length ? full[0].r : null, near: hits.filter(x => x.n < words.length).slice(0, 3).map(x => x.r) };
};
prStockHint = function (cat, l, c) {
  if (!nz(l.qty)) return '';
  const { exact, near } = prStockMatch(cat, l, c);
  if (nz(l.store_qty)) { if (!l._stk) l._stk = exact || null;
    return l._stk ? `<span class="pill in" title="${esc(l._stk.descr || '')}">✔ ${fmt(nz(l.store_qty))} ${L('من الستوك', 'from stock')}</span><br><b class="num">${fmt(nz(l.qty) - nz(l.store_qty))}</b> ${L('شراء', 'to buy')} <span class="link" data-take="0">${L('تراجع', 'undo')}</span>`
      : `<span class="pill out">⚠ ${fmt(nz(l.store_qty))} ${L('محسوبين من الستوك على صنف مش مطابق', 'counted from stock on a non-matching item')}</span><br><span class="link" data-take="0">${L('تراجع واطلبهم شراء', 'undo and buy them')}</span>`; }
  l._stk = null;
  if (exact) { const n = Math.min(nz(exact.rafco_balance), nz(l.qty)); l._stk = exact;
    return `<span class="pill ret" title="${esc(exact.descr || '')}">⚠ ${L('نفس الصنف في الستوك', 'Same item in stock')}: <b>${fmt(exact.rafco_balance)}</b></span><br><span class="link" data-take="${n}">${L('خد', 'Take')} ${fmt(n)} ${L('واطلب', '& buy')} ${fmt(nz(l.qty) - n)}</span>`; }
  if (near.length) return `<span class="pill gray" title="${esc(near.map(r => `${r.descr} — ${fmt(r.rafco_balance)}`).join('\n'))}">≈ ${L('في الستوك حاجة قريبة (مش نفس المواصفة)', 'Something close in stock (not the same spec)')}: ${esc(near[0].descr || near[0].code)}</span>`;
  return '';
};

// ======================================================================
//  3. receiving: the store (Store → POs on the way) or the site (Installation → Incoming to site) — never from procurement
// ======================================================================
const PO_RECV_CTX = ['store_incoming', 'inst_incoming'];
const poMayReceive = from => ['storekeeper', 'installation', 'fleet'].includes(ME().role) || (isAdm() && PO_RECV_CTX.includes(from));

// ======================================================================
//  4. purchase orders: Draft → (approval) → Released, approval limit, discount %, terms, DRAFT watermark
// ======================================================================
Object.assign(PO_ST, { draft: 'Draft — مسودة', approved: 'Released', sent: 'Released — اتبعت للمورد' });
Object.assign(PR_ST, { po: 'Done', partial: L('Done جزئي', 'Partly done') });
let PO_LIM = null;
async function poLimit() { if (PO_LIM == null) { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'po_limits').maybeSingle(); PO_LIM = Number(data?.value?.ceo) || 10000; } return PO_LIM; }
const procMgr = () => isAdm() || (ME().role === 'dept_head' && ME().dept === 'procurement');
const poNeedOf = (net, lim) => net >= lim ? 'ceo' : 'proc';
const poCanApprove = need => need === 'ceo' ? isAdm() : procMgr();
const NEED_AR = { ceo: L('السي إي أو', 'the CEO'), proc: L('مدير المشتريات', 'the procurement manager') };
// totals: gross → discount → net (before VAT) → VAT → grand total
function poTotals(gross, pct, vat = 15) { const disc = Math.round(nz(gross) * nz(pct)) / 100, net = nz(gross) - disc, v = net * nz(vat) / 100; return { gross: nz(gross), pct: nz(pct), disc, net, vatPct: nz(vat), vat: v, total: net + v }; }
function poTotalsHtml(t) {
  return `${L('المجموع', 'Total')}: <b class="num">${money(t.gross)}</b>${t.pct ? ` — ${L('خصم', 'Discount')} ${fmt(t.pct, 2)}%: <b class="num">- ${money(t.disc)}</b> — ${L('بعد الخصم', 'After discount')}: <b class="num">${money(t.net)}</b>` : ''}
    — ${L('الضريبة', 'VAT')} ${fmt(t.vatPct, 0)}%: <b class="num">${money(t.vat)}</b> — ${L('الإجمالي', 'Grand total')}: <b class="num">${money(t.total)}</b>`;
}
async function poNotifyApprover(po, need, net) {
  await notify(need === 'ceo' ? ['ceo'] : ['dept:procurement'], `✍ ${po.po_no} ${po.project_no || ''}: ${L('أمر شراء Draft مستني اعتمادك', 'draft PO waiting for your approval')} — ${money(net)} SAR`, { project_no: po.project_no, kind: 'po', ref: po.id });
}
// T&C typed by hand → numbered, tidy list (each line or "-" bullet is one clause; blank lines start a new block)
function termsItems(txt) {
  return String(txt || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(s => s.replace(/^([-–•*]|\d+[.)-]|[a-z][.)])\s*/i, ''));
}
const isAr = s => /[؀-ۿ]/.test(s);
const termsField = (v = '') => `<div class="field span2"><label>${L('الشروط والأحكام (Terms & Conditions) — كل شرط في سطر، والبرنامج بيرقّمهم وينسقهم', 'Terms & Conditions — one clause per line; numbered and formatted automatically')}</label>
  <textarea id="po-terms" rows="6" placeholder="${L('مثال:\nالتوريد خلال 7 أيام من تاريخ أمر الشراء\nالمادة مطابقة للمواصفة مع شهادة المصنع', 'e.g.\nDelivery within 7 days of the PO date\nMaterial to spec with mill certificate')}">${esc(v || '')}</textarea></div>`;

// ---------- PR → PO (lines from the PR; supplier, prices, discount, terms) ----------
prToPo = async function (pr, lines, stock = {}) {
  await reloadSuppliers(); const lim = await poLimit();
  const D = lines.map(l => ({ l, qty: Math.max(0, nz(l.ordered) - nz(l.store_qty)), price: '', auto: true }));
  const PL = await fetchAll(() => S.sb.from('price_list').select('*')).catch(() => []), PT = [];   // round 10: price list + instalments
  const plPrice = (code, sid) => { const c = PL.filter(x => x.code === code); const r = c.find(x => sid && x.supplier_id === sid) || c.find(x => !x.supplier_id) || c.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0]; return r ? nz(r.price) : ''; };
  const fillPrices = () => { const sid = Number($('#tp-s', m.el)?.value) || null; D.forEach(d => { if (d.auto && !d.sub) d.price = plPrice(d.l.code, sid); }); };
  const priceBasis = pr.category === 'plates' || pr.category === 'hot_rolled';
  if (!D.some(d => d.qty > 0)) {
    if (await confirmBox(L('كل بنود الطلب ده متغطية من مخزن رافكو — مفيش حاجة تتشترى. أقفل الطلب Done؟', 'Every line of this request is covered from RAFCO stock — nothing to buy. Close the request as Done?'))) {
      await S.sb.from('purchase_requests').update({ status: 'po' }).eq('id', pr.id); toast('Done ✔'); refreshInbox(); go(S.page); }
    return; }
  const m = modal({ wide: true, title: `${L('أمر شراء من', 'Purchase order from')} ${pr.pr_no}`, body: `<p class="muted">${L('البنود جاية من طلب الشراء. الكمية = المطلوب − اللي اتاخد من مخزن رافكو. بتضيف المورد والأسعار والخصم وشروط الدفع.', 'Lines come from the PR. Qty = ordered − taken from RAFCO stock. Add the supplier, prices, discount and payment terms.')}</p>
    ${pr.deliver_to === 'site' ? `<div class="msg wait">🏗 ${L('التسليم على الموقع مباشرة', 'Delivered straight to site')}${pr.rent ? ' — ' + L('إيجار', 'Rent') + ' ' + pr.rent_days + ' ' + L('يوم', 'days') : ''}</div>` : ''}
    <div class="form-grid"><div class="field span2"><label>${L('المورد', 'Supplier')} *</label><div style="display:flex;gap:6px"><select id="tp-s" style="flex:1">${supplierOptions('')}</select><button class="btn ghost sm" id="tp-ns">+</button></div></div>
      <div class="field"><label>${L('شروط الدفع (الديو)', 'Payment terms (due)')} *</label><select id="tp-t"><option value=""></option>${Object.entries(PAY_TERMS).map(([k, [t]]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('التوريد المتوقع', 'Expected delivery')}</label><input type="date" id="tp-eta" value="${esc(pr.required_date || '')}"></div>
      <div class="field"><label>${L('مكان التسليم', 'Delivery place')}</label><input id="tp-pl" value="${esc(pr.deliver_to === 'site' ? (pname(pr.project_no) || pr.project_no) + ' — SITE' : 'RAFCO Factory – Dammam')}"></div>
      ${priceBasis ? `<div class="field"><label>${L('التسعير', 'Price basis')}</label><select id="tp-b"><option value="pc">${L('بالقطعة', 'Per piece')}</option><option value="t">${L('بالطن', 'Per ton')}</option></select></div>` : ''}
      <div class="field"><label>${L('خصم المورد %', 'Supplier discount %')}</label><input type="number" step="0.01" min="0" max="100" id="tp-d" value="0"></div>
      ${termsField('')}<div class="field span2"><label>💳 ${L('الدفعات (اختياري — المجموع 100%)', 'Instalments (optional — total 100%)')}</label><div id="tp-pt"></div></div></div>
    <div class="tbl-wrap"><table class="lines"><thead><tr><th>#</th><th>${L('الوصف', 'Description')}</th><th>${L('المطلوب', 'Ordered')}</th><th>${L('من المخزن', 'From stock')}</th><th>${L('الكمية للشراء', 'Qty to buy')}</th><th>${L('الوحدة', 'Unit')}</th><th>${L('الوزن kg', 'Weight kg')}</th><th id="tp-ph">${L('سعر الوحدة', 'Unit price')}</th><th>${L('الإجمالي', 'Amount')}</th></tr></thead><tbody></tbody></table></div>
    <div id="tp-tot" class="pr-tot"></div><div id="tp-need" class="muted"></div>`, foot: `<button class="btn green" id="tp-ok">✔ ${L('إصدار أمر الشراء (Draft للاعتماد)', 'Issue the purchase order (Draft for approval)')}</button>` });
  const tb = $('tbody', m.el), basis = () => $('#tp-b', m.el)?.value || 'pc';
  const amt = d => basis() === 't' ? nz(d.price) * nz(d.l.unit_wt) * d.qty / 1000 : nz(d.price) * d.qty;
  const tots = () => poTotals(D.reduce((a, d) => a + amt(d), 0), $('#tp-d', m.el).value, 15);
  const draw = () => {
    $('#tp-ph', m.el).textContent = basis() === 't' ? L('السعر / طن', 'Price / ton') : L('سعر الوحدة', 'Unit price');
    tb.innerHTML = D.map((d, i) => `<tr class="${d.qty > 0 ? '' : 'muted'}"><td>${i + 1}</td><td class="ltr">${d.sub ? `<s class="muted">${esc(d.l.descr || '')}</s><br><b>${esc(d.sub.descr)}</b> <span class="pill ret">⇄ ${L('مستني مدير المشروع', 'waiting for the PM')}</span>` : esc(d.l.descr || '')} ${d.qty > 0 ? `<span class="link" data-sub="${i}" title="Substitute">⇄</span>` : ''}${stock[d.l.code] ? ` <span class="pill gray">${L('في المخزن', 'in store')} ${fmt(stock[d.l.code])}</span>` : ''}</td>
      <td class="num">${fmt(d.l.ordered)}</td><td class="num">${nz(d.l.store_qty) ? fmt(d.l.store_qty) : ''}</td><td class="num"><b>${fmt(d.qty)}</b></td><td>${esc(d.l.unit || '')}</td><td class="num">${d.l.unit_wt == null ? '' : fmt(nz(d.l.unit_wt) * d.qty, 1)}</td>
      <td>${d.qty > 0 ? `<input type="number" step="0.01" data-pr="${i}" value="${esc(d.price)}" style="width:110px" title="${d.auto && d.price !== '' ? L('من قايمة الأسعار', 'from the price list') : ''}">` : `<span class="muted">${L('من المخزن', 'from stock')}</span>`}</td><td class="num">${d.qty > 0 ? money(amt(d)) : ''}</td></tr>`).join('');
    $$('[data-pr]', tb).forEach(x => x.onchange = () => { const d = D[Number(x.dataset.pr)]; d.price = x.value; d.auto = false; draw(); });
    $$('[data-sub]', tb).forEach(x => x.onclick = () => subLine(D[Number(x.dataset.sub)], draw));
    const t = tots(); $('#tp-tot', m.el).innerHTML = poTotalsHtml(t);
    $('#tp-need', m.el).textContent = t.net > 0 ? `✍ ${L('هيروح للاعتماد عند', 'Goes for approval to')} ${NEED_AR[poNeedOf(t.net, lim)]} (${L('الحد', 'limit')} ${money(lim)} SAR ${L('بعد الخصم وقبل الضريبة', 'after discount, before VAT')})` : '';
  };
  fillPrices(); draw(); if ($('#tp-b', m.el)) $('#tp-b', m.el).onchange = draw; $('#tp-d', m.el).oninput = draw; $('#tp-s', m.el).addEventListener('change', () => { fillPrices(); draw(); });
  if (typeof payTermsEditor === 'function') payTermsEditor($('#tp-pt', m.el), PT);
  $('#tp-ns', m.el).onclick = () => editSupplier(null, async () => { await reloadSuppliers(); $('#tp-s', m.el).innerHTML = supplierOptions(S.suppliers[S.suppliers.length - 1]?.id); });
  $('#tp-ok', m.el).onclick = async () => {
    const sid = Number($('#tp-s', m.el).value), term = $('#tp-t', m.el).value, pct = nz($('#tp-d', m.el).value);
    if (!sid) return toast(L('اختار المورد', 'Choose the supplier'), true); if (!term) return toast(L('اختار شروط الدفع (الديو)', 'Choose the payment terms (due)'), true);
    if (pct < 0 || pct >= 100) return toast(L('الخصم لازم يكون بين 0 و 100%', 'Discount must be between 0 and 100%'), true);
    if (D.some(d => d.qty > 0 && !(nz(d.price) > 0))) return toast(L('اكتب سعر كل بند', 'Enter a price for every line'), true);
    const PT2 = PT.filter(x => nz(x.pct) > 0); if (PT2.length && Math.abs(PT2.reduce((a, x) => a + nz(x.pct), 0) - 100) > 0.01) return toast(L('مجموع نسب الدفعات لازم يبقى 100%', 'Instalments must total 100%'), true);
    $('#tp-ok', m.el).disabled = true;
    try {
      const t = tots(), need = poNeedOf(t.net, lim);
      const { data: no } = await S.sb.rpc('next_po_no');
      const { data: po, error } = await S.sb.from('purchase_orders').insert({ po_no: no, po_date: today(), supplier_id: sid, project_no: pr.project_no, pr_no: pr.pr_no, pr_id: pr.id, category: pr.category,
        required_date: $('#tp-eta', m.el).value || null, eta: $('#tp-eta', m.el).value || null, payment_term: term, due_days: PAY_TERMS[term][1], payment_terms: PAY_TERMS[term][0],
        delivery_place: $('#tp-pl', m.el).value.trim() || null, vat_pct: 15, discount_pct: pct, discount: t.disc, terms: $('#po-terms', m.el).value.trim() || null, appr_need: need,
        status: 'draft', issued_by_name: ME().full_name || ME().email, deliver_to: pr.deliver_to || 'factory', rent: !!pr.rent, rent_days: pr.rent_days || null,
        pay_terms: PT2.length ? PT2 : null, ...(PT2.length ? { payment_terms: PT2.map(x => `${fmt(x.pct, 0)}% ${x.text || ''}`.trim()).join(' / ') } : {}) }).select().single(); if (error) throw error;
      const pl = D.filter(d => d.qty > 0).map((d, i) => ({ po_id: po.id, sort: i, pr_line_id: d.l.id, type: d.l.type, grade: d.l.grade, thk: d.l.thk, size: d.l.size, length: d.l.length, code: d.sub ? (d.sub.code || null) : d.l.code, descr: d.sub ? d.sub.descr : d.l.descr,
        ...(d.sub ? { sub_status: 'pending', sub_from: d.l.descr || d.l.code, sub_reason: d.sub.reason, sub_by_name: myName() } : {}),
        unit: d.l.unit || 'pcs', qty: d.qty, unit_price: basis() === 't' ? Math.round(nz(d.price) * nz(d.l.unit_wt) / 1000 * 100) / 100 : nz(d.price), unit_wt: d.l.unit_wt, attrs: d.l.attrs }));
      const { error: e2 } = await S.sb.from('po_lines').insert(pl); if (e2) { await S.sb.from('purchase_orders').delete().eq('id', po.id); throw e2; }
      await S.sb.from('purchase_requests').update({ status: 'po' }).eq('id', pr.id);
      await logEvent({ pcode: pr.project_no }, 'note', `${pr.pr_no} → ${no} (Draft)`);
      const subs = D.filter(d => d.qty > 0 && d.sub);
      for (const d of subs) { await notify(['pm'], `⇄ ${no} / ${pr.pr_no}: ${L('البند', 'item')} "${d.l.descr || d.l.code}" ${L('هيتغير لـ', 'to be changed to')} "${d.sub.descr}" — ${d.sub.reason} — ${L('وافق أو ارفض', 'approve or reject')}`, { project_no: pr.project_no, kind: 'po_sub', ref: po.id });
        await logEvent({ pcode: pr.project_no }, 'note', `⇄ ${pr.pr_no} ${no}: ${d.l.descr || d.l.code} → ${d.sub.descr} — ${d.sub.reason} (${myName()})`); }
      if (!subs.length) await poNotifyApprover(po, need, t.net);
      m.close(); toast(`${no} — Draft ✔ ${L('راح للاعتماد عند', 'sent for approval to')} ${NEED_AR[need]}`); refreshInbox(); openPo(po.id);
    } catch (e) { fail(e); $('#tp-ok', m.el).disabled = false; }
  };
};

// ---------- create / edit a draft PO by hand (same rules) ----------
editPo = async function (p, lines = []) {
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
      <div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn ghost sm" id="o-add">+ ${L('سطر', 'Line')}</button><div class="grow"></div><div id="o-total" class="pr-tot"></div></div><div id="o-need" class="muted"></div>`,
    foot: `<button class="btn green" id="o-save">✔ ${L('حفظ وإصدار (Draft للاعتماد)', 'Save & issue (Draft for approval)')}</button>` });
  const tb = $('#o-lines', m.el);
  const gross = () => $$('tr', tb).reduce((a, tr) => a + nz($('[data-f="qty"]', tr).value) * nz($('[data-f="unit_price"]', tr).value), 0);
  function total() { const t = poTotals(gross(), $('#o-disc', m.el).value, $('#o-vat', m.el).value); $('#o-total', m.el).innerHTML = poTotalsHtml(t);
    $('#o-need', m.el).textContent = t.net > 0 ? `✍ ${L('هيروح للاعتماد عند', 'Goes for approval to')} ${NEED_AR[poNeedOf(t.net, lim)]} (${L('الحد', 'limit')} ${money(lim)} SAR)` : ''; }
  function add(l = {}) {
    const tr = document.createElement('tr');
    tr._pr = l.pr_line_id || null; tr._code = l.code || null; tr._wtManual = l.unit_wt != null && Math.abs(nz(l.unit_wt) - nz(Calc.unitWeight(l, S.sections))) > 1e-6;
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
};

// ---------- the PO screen: approval, receipt only from the store / site context, discount + terms shown ----------
{ const base = openPo;
  openPo = async function (id) {
    const from = S.page; await base(id);
    const { data: p } = await S.sb.from('v_pos').select('*').eq('id', id).maybeSingle(); if (!p) return;
    const head = $('#page .page-head'); if (!head) return;
    if (!poMayReceive(from)) ['#pw-rec', '#pw-rec2', '#pw-rec3'].forEach(s => $(s)?.remove());
    if (PO_RECV_CTX.includes(from) && PAGES[from]) { S.page = from; buildNav(); const b = $('#pw-back'); if (b) { b.textContent = '→ ' + PAGES[from].t; b.onclick = () => go(from); } }
    $('#pw-appr')?.remove();
    const lim = await poLimit(), net = nz(p.subtotal), need = p.appr_need || poNeedOf(net, lim);
    if (p.status === 'draft') {
      head.insertAdjacentHTML('beforeend', `<span class="pill ret">✍ ${L('مستني اعتماد', 'Waiting for approval by')} ${NEED_AR[need]}</span>`);
      if (poCanApprove(need)) { head.insertAdjacentHTML('beforeend', `<button class="btn green" id="pw-ok">✔ ${L('اعتماد — Release', 'Approve — Release')}</button><button class="btn red" id="pw-ret">↩ ${L('رجّعه للتعديل', 'Return for changes')}</button>`);
        $('#pw-ok').onclick = async () => { if (!(await confirmBox(`${L('اعتماد', 'Approve')} ${p.po_no} — ${money(p.total)} SAR ${L('شامل الضريبة', 'incl. VAT')}?`))) return;
          const { error } = await S.sb.from('purchase_orders').update({ status: 'approved', approved_at: new Date().toISOString(), appr_by_name: myName(), appr_at: new Date().toISOString(), appr_note: null }).eq('id', id); if (error) return fail(error);
          await notify(['procurement', 'dept:procurement'], `✅ ${p.po_no}: Released — ${L('ابعته للمورد', 'send it to the supplier')}`, { project_no: p.project_no, kind: 'po', ref: id });
          await notify(p.deliver_to === 'site' ? ['dept:installation', 'installation'] : ['storekeeper', 'dept:store'], `📦 ${p.po_no} ${p.project_no || ''}: ${L('أمر شراء Released — هيوصل', 'PO released — on the way')}${p.eta ? ' ' + p.eta : ''}`, { project_no: p.project_no, kind: p.deliver_to === 'site' ? 'inst' : 'store' });
          await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: Released — ${myName()}`); toast('Released ✔'); refreshInbox(); openPo(id); };
        $('#pw-ret').onclick = async () => { const r = await prompt2(L('سبب الرجوع / المطلوب تعديله', 'Reason / what to change'), ''); if (!r) return;
          const { error } = await S.sb.from('purchase_orders').update({ appr_note: r }).eq('id', id); if (error) return fail(error);
          await notify(['procurement', 'dept:procurement'], `↩ ${p.po_no}: ${L('رجع للتعديل', 'returned for changes')} — ${r}`, { project_no: p.project_no, kind: 'po', ref: id }); toast(L('اترجع ✔', 'Returned ✔')); refreshInbox(); openPo(id); }; }
    } else if (p.appr_by_name || p.approved_at) head.insertAdjacentHTML('beforeend', `<span class="pill in">✔ Released${p.appr_by_name ? ' — ' + esc(p.appr_by_name) : ''}${p.appr_at || p.approved_at ? ' ' + esc(String(p.appr_at || p.approved_at).slice(0, 10)) : ''}</span>`);
    const box = $('#page .kpis'); if (!box) return;
    box.insertAdjacentHTML('afterend', `${p.appr_note && p.status === 'draft' ? `<div class="msg err">↩ ${L('ملاحظة الاعتماد', 'Approval note')}: ${esc(p.appr_note)}</div>` : ''}
      <div class="pr-tot" style="margin:6px 0">${poTotalsHtml(poTotals(nz(p.gross) || nz(p.subtotal) + nz(p.discount), nz(p.discount_pct) || (nz(p.gross) ? nz(p.discount) * 100 / nz(p.gross) : 0), p.vat_pct))}</div>
      ${p.terms ? `<details class="card"><summary><b>📜 Terms & Conditions</b> (${termsItems(p.terms).length})</summary><ol class="po-terms-l">${termsItems(p.terms).map(t => `<li dir="${isAr(t) ? 'rtl' : 'ltr'}">${esc(t)}</li>`).join('')}</ol></details>` : ''}`);
  }; }

// ---------- PO PDF: DRAFT watermark while not approved, discount %, numbered terms, approval in the signature block ----------
poPdf = async function (p, lines) {
  await reloadSuppliers();
  const s = (S.suppliers || []).find(x => x.id === p.supplier_id) || {}, e = v => esc(v ?? '');
  const t = poTotals(nz(p.gross) || lines.reduce((a, l) => a + nz(l.amount ?? nz(l.qty) * nz(l.unit_price)), 0), nz(p.discount_pct) || (nz(p.gross) ? nz(p.discount) * 100 / nz(p.gross) : 0), p.vat_pct);
  const due = p.due_days != null ? (p.due_days ? `${p.due_days} days from invoice` : (p.payment_term === 'advance' ? '100% advance' : 'Cash')) : '';
  const draft = p.status === 'draft', terms = termsItems(p.terms);
  const std = ['Please quote the PO number on the delivery note and the invoice.', 'Material must comply with the specified grade and be supplied with mill certificates.'];
  await printDoc(`<h2 class="doc-t">PURCHASE ORDER — أمر شراء</h2>
    <table class="qt meta2"><tbody><tr><td class="lbl">Supplier / المورد</td><td><b>${e(s.name)}</b>${s.name_ar ? ' — ' + e(s.name_ar) : ''}${s.address ? '<br>' + e(s.address) : ''}${s.vat_no ? '<br>VAT No.: ' + e(s.vat_no) : ''}${s.cr_no ? ' — C.R: ' + e(s.cr_no) : ''}${s.contact_person ? '<br>Attn: ' + e(s.contact_person) : ''}${s.phone ? ' – ' + e(s.phone) : ''}</td>
      <td class="lbl">PO No.</td><td><b>${e(p.po_no)}</b></td></tr>
      <tr><td class="lbl">Project / المشروع</td><td>${e(p.project_no)} – ${e(p.project_name || pname(p.project_no))}</td><td class="lbl">Date</td><td>${e(p.po_date)}</td></tr>
      <tr><td class="lbl">Delivery place</td><td>${e(p.delivery_place)}</td><td class="lbl">${p.pr_no ? 'PR No.' : 'Status'}</td><td>${p.pr_no ? e(p.pr_no) : (draft ? 'DRAFT' : 'RELEASED')}</td></tr>
      ${p.eta || p.required_date ? `<tr><td class="lbl">Delivery by</td><td>${e(p.eta || p.required_date)}</td><td class="lbl">Status</td><td>${draft ? 'DRAFT' : 'RELEASED'}</td></tr>` : ''}</tbody></table>
    <table class="qt po-lines"><thead><tr><th>#</th><th>Code</th><th>Description</th><th>Qty</th><th>Unit</th><th>Unit Wt (kg)</th><th>Unit Price (SAR)</th><th>Amount (SAR)</th></tr></thead><tbody>
      ${lines.map((l, i) => `<tr><td class="c">${i + 1}</td><td class="code">${e(l.code)}</td><td>${e(l.descr)}</td><td class="r">${fmt(l.qty)}</td><td class="c">${e(l.unit)}</td><td class="r">${l.unit_wt == null ? '' : fmt(l.unit_wt, 2)}</td><td class="r">${m2(l.unit_price)}</td><td class="r">${m2(l.amount ?? nz(l.qty) * nz(l.unit_price))}</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="7" class="r">Total</td><td class="r">${m2(t.gross)}</td></tr>
      ${t.pct ? `<tr><td colspan="7" class="r">Discount ${fmt(t.pct, 2)}%</td><td class="r">- ${m2(t.disc)}</td></tr><tr><td colspan="7" class="r">Total after discount</td><td class="r">${m2(t.net)}</td></tr>` : ''}
      <tr><td colspan="7" class="r">VAT ${fmt(p.vat_pct)}%</td><td class="r">${m2(t.vat)}</td></tr>
      <tr class="tot"><td colspan="7" class="r">Grand Total (SAR)</td><td class="r">${m2(t.total)}</td></tr></tfoot></table>
    <table class="qt terms keep-next" style="margin-top:8px"><tbody><tr><td class="lbl">Payment Terms / الدفع</td><td>${(p.pay_terms || []).length ? (p.pay_terms || []).map((x, i) => `<div><b>${i + 1}.</b> ${fmt(x.pct, 2)}% — ${e(x.text)} <span style="float:right">${m2(t.total * nz(x.pct) / 100)}</span></div>`).join('') : `<b>${e(p.payment_terms || '')}</b>${due ? ' — Due: ' + e(due) : ''}`}</td></tr>
      ${p.delivery_terms ? `<tr><td class="lbl">Delivery Terms</td><td>${e(p.delivery_terms)}</td></tr>` : ''}${p.notes ? `<tr><td class="lbl">Notes</td><td>${e(p.notes)}</td></tr>` : ''}</tbody></table>
    <h3 class="po-th">TERMS &amp; CONDITIONS — الشروط والأحكام</h3>
    ${[...terms, ...std].map((x, i) => `<div class="po-term" dir="${isAr(x) ? 'rtl' : 'ltr'}"><b>${i + 1}.</b> ${e(x)}</div>`).join('')}
    <div class="sign2"><div>Supplier Signature & Stamp<br>توقيع وختم المورد<div class="sl"></div></div>
      <div>Procurement<br>المشتريات<br><b>${e(p.issued_by_name || '')}</b><div class="sl"></div></div>
      <div>Approved by<br>الاعتماد<br><b>${draft ? '—' : e(p.appr_by_name || '')}</b>${!draft && (p.appr_at || p.approved_at) ? '<br>' + e(String(p.appr_at || p.approved_at).slice(0, 10)) : ''}<div class="sl"></div></div></div>`,
    `RAFCO_PO_${p.po_no}${draft ? '_DRAFT' : ''}_${String(s.name || '').replace(/\s+/g, '_').slice(0, 40)}.pdf`, draft ? { wm: 'DRAFT' } : {});
};

// ---------- lists keep everything: PRs (Done after the PO) and POs (Draft / Released …) ----------
{ const base = pagePRs2; pagePRs2 = async function () { await base(); const st = $('#pq-st'); if (st) { st.value = ''; st.dispatchEvent(new Event('change')); } }; }
{ const base = pagePOs; pagePOs = async function () { await base(); const st = $('#po-st'); if (st) { st.value = ''; st.dispatchEvent(new Event('change')); } }; }

// ---------- inbox: POs waiting for MY approval, released POs to send to the supplier ----------
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base();
    try { const appr = procMgr(), proc = can.proc();
      if (appr || proc) { const lim = await poLimit(); const pos = await fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,status,appr_need,subtotal,supplier_name').in('status', ['draft', 'approved']));
        pos.forEach(p => { const need = p.appr_need || poNeedOf(nz(p.subtotal), lim);
          if (p.status === 'draft' && poCanApprove(need)) out.items.push(['proc', p.project_no || p.po_no, `✍ ${p.po_no} — ${p.supplier_name || ''} — ${money(p.subtotal)} SAR: ${L('اعتمده (Release)', 'approve (release)')}`, 'po_open', p.id]);
          if (p.status === 'approved' && proc) out.items.push(['proc', p.project_no || p.po_no, `📨 ${p.po_no} — Released: ${L('ابعته للمورد', 'send it to the supplier')}`, 'po_open', p.id]); });
        out.proc = out.items.filter(i => i[0] === 'proc').length; } } catch (e) { console.warn(e); }
    return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'po_open') return openPo(it[4]); return ob(it); }; }
NOTICE_GO.po = 'pos'; NOTICE_MOD.po = 'proc';

// ---------- settings: the approval limit ----------
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return; const lim = await poLimit();
    $('#page').insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">✍ ${L('حد اعتماد أوامر الشراء', 'Purchase order approval limit')}</h3>
      <p class="muted">${L('أقل من الحد: يعتمده مدير المشتريات (رئيس قسم — المشتريات). من الحد وطالع: السي إي أو. الحساب على المبلغ بعد الخصم وقبل الضريبة.', 'Under the limit: the procurement manager (dept head — procurement). At or above: the CEO. Counted after discount, before VAT.')}</p>
      <div style="display:flex;gap:8px;align-items:center"><input type="number" id="po-lim" value="${lim}" style="width:160px"> SAR <button class="btn green sm" id="po-lim-ok">${L('حفظ', 'Save')}</button></div></div>`);
    $('#po-lim-ok').onclick = async () => { const v = Number($('#po-lim').value); if (!(v > 0)) return toast(L('اكتب رقم صحيح', 'Enter a valid number'), true);
      const { error } = await S.sb.from('app_settings').upsert({ key: 'po_limits', value: { ceo: v } }); if (error) return fail(error); PO_LIM = v; toast(L('اتحفظ ✔', 'Saved ✔')); }; }; }

// ======================================================================
//  5. detailing: the bolt list is its own (required) file; PRs from bolts / nesting open after the detailing manager releases
// ======================================================================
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
const DET_OK = ['released', 'sent', 'approved'];
async function detReleased(pno) { const { count } = await S.sb.from('eng_jobs').select('id', { count: 'exact', head: true }).eq('project_no', pno).eq('stage', 'detailing').in('status', DET_OK); return (count || 0) > 0; }
{ const base = nestDraftPR; nestDraftPR = async function (pno, cat, run, lines) {
    if (!(await detReleased(pno))) return toast(L('طلب شراء البلتات والهوت رولد بيتعمل بعد موافقة مدير قسم الديتيلنج (Release) على الديتيلنج بتاع المشروع', 'Plates / hot-rolled PRs are raised after the detailing manager approves (releases) the project detailing'), true);
    return base(pno, cat, run, lines); }; }
