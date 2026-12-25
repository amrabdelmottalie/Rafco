/* RAFCO ERP — round 9 (v2.8): who raises which purchase request, strict stock matching, receipts by the store / site only,
   PO Draft → Released with an approval limit (procurement manager under the limit, CEO above it), discount %, typed terms & conditions,
   DRAFT watermark, PR "Done" and PO lists that keep every record, bolt list as its own file, PRs after the detailing manager's release. */
'use strict';

// ======================================================================
//  1. which department may raise which purchase request
//     consumables → store manager only · paint → technical office (inside detailing) · machine spare parts → maintenance only
// ======================================================================
{ const base = prChooser;
  prChooser = function (dept, project, opt = {}) {
    const hide = [];
    if (dept !== 'store') hide.push('consumables');                       // consumables: the store manager only
    if (dept !== 'maintenance') hide.push('spare_parts');
    const saved = hide.filter(k => PRC[k]).map(k => [k, PRC[k]]); saved.forEach(([k]) => delete PRC[k]);
    try { return base(dept, project, opt); } finally { saved.forEach(([k, v]) => { PRC[k] = v; }); }
  }; }

// ======================================================================
//  2. RAFCO stock while writing a PR: only the SAME grade, thickness and size (or bigger) counts as "from stock"
//     anything close is shown as a hint only — no "take" button, so the request is never closed on the wrong material
// ======================================================================

// ======================================================================
//  3. receiving: the store (Store → POs on the way) or the site (Installation → Incoming to site) — never from procurement
// ======================================================================

// ======================================================================
//  4. purchase orders: Draft → (approval) → Released, approval limit, discount %, terms, DRAFT watermark
// ======================================================================
let PO_LIM = null;
var poLimit;   // replaced later — see the newer version
// totals: gross → discount → net (before VAT) → VAT → grand total
var poNotifyApprover;   // replaced later — see the newer version
// T&C typed by hand → numbered, tidy list (each line or "-" bullet is one clause; blank lines start a new block)
const isAr = s => /[؀-ۿ]/.test(s);

// ---------- PR → PO (lines from the PR; supplier, prices, discount, terms) ----------
prToPo = async function (pr, lines, stock = {}) {
  await reloadSuppliers(); const lim = await poLimit();
  const svc = pr.category === 'subcontract';   // N8: subcontract — procurement may change the unit and the quantity
  // a request written before the rectangular tube fix still holds the one-side weight: a new order takes the right one (price per ton uses it)
  lines = lines.map(l => Calc.isOldTubeWeight(l, l.unit_wt) ? { ...l, unit_wt: Math.round(Calc.unitWeight(l, S.sections || {}) * 1000) / 1000 } : l);
  const D = lines.map(l => ({ l, qty: svc ? nz(l.ordered) : Math.max(0, nz(l.ordered) - nz(l.store_qty)), unit: l.unit || '', price: '', auto: true }));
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
    ${svc ? `<datalist id="dl-scu">${['LS', 'm2', 'm', 't', 'kg', 'day', 'pcs', 'trip'].map(u => `<option value="${u}">`).join('')}</datalist><p class="muted">✎ ${L('مقاول باطن: تقدر تغيّر الوحدة والكمية (مثلاً m2 بدل LS).', 'Subcontract: you can change the unit and the quantity (e.g. m2 instead of LS).')}</p>` : ''}
    <div id="tp-tot" class="pr-tot"></div><div id="tp-need" class="muted"></div>`, foot: `<button class="btn green" id="tp-ok">✔ ${L('إصدار أمر الشراء (Draft للاعتماد)', 'Issue the purchase order (Draft for approval)')}</button>` });
  const tb = $('tbody', m.el), basis = () => $('#tp-b', m.el)?.value || 'pc';
  const amt = d => basis() === 't' ? nz(d.price) * nz(d.l.unit_wt) * d.qty / 1000 : nz(d.price) * d.qty;
  const tots = () => poTotals(D.reduce((a, d) => a + amt(d), 0), $('#tp-d', m.el).value, 15);
  const draw = () => {
    $('#tp-ph', m.el).textContent = basis() === 't' ? L('السعر / طن', 'Price / ton') : L('سعر الوحدة', 'Unit price');
    tb.innerHTML = D.map((d, i) => `<tr class="${d.qty > 0 ? '' : 'muted'}"><td>${i + 1}</td><td class="ltr">${d.sub ? `<s class="muted">${esc(d.l.descr || '')}</s><br><b>${esc(d.sub.descr)}</b> <span class="pill ret">⇄ ${L('مستني مدير المشروع', 'waiting for the PM')}</span>` : esc(d.l.descr || '')} ${d.qty > 0 ? `<span class="link" data-sub="${i}" title="Substitute">⇄</span>` : ''}${stock[d.l.code] ? ` <span class="pill gray">${L('في المخزن', 'in store')} ${fmt(stock[d.l.code])}</span>` : ''}</td>
      <td class="num">${fmt(d.l.ordered)}${svc && d.unit !== (d.l.unit || '') ? ` <span class="muted">${esc(d.l.unit || '')}</span>` : ''}</td><td class="num">${!svc && nz(d.l.store_qty) ? fmt(d.l.store_qty) : ''}</td><td class="num">${svc ? `<input type="number" step="0.01" min="0" data-q="${i}" value="${esc(d.qty)}" style="width:90px">` : `<b>${fmt(d.qty)}</b>`}</td><td>${svc ? `<input data-u="${i}" list="dl-scu" value="${esc(d.unit)}" style="width:70px">` : esc(d.l.unit || '')}</td><td class="num">${d.l.unit_wt == null ? '' : fmt(nz(d.l.unit_wt) * d.qty, 1)}</td>
      <td>${d.qty > 0 ? `<input type="number" step="0.01" data-pr="${i}" value="${esc(d.price)}" style="width:110px" title="${d.auto && d.price !== '' ? L('من قايمة الأسعار', 'from the price list') : ''}">` : `<span class="muted">${L('من المخزن', 'from stock')}</span>`}</td><td class="num">${d.qty > 0 ? money(amt(d)) : ''}</td></tr>`).join('');
    $$('[data-pr]', tb).forEach(x => x.onchange = () => { const d = D[Number(x.dataset.pr)]; d.price = x.value; d.auto = false; draw(); });
    $$('[data-sub]', tb).forEach(x => x.onclick = () => subLine(D[Number(x.dataset.sub)], draw));
    $$('[data-q]', tb).forEach(x => x.onchange = () => { D[Number(x.dataset.q)].qty = Math.max(0, nz(x.value)); draw(); });
    $$('[data-u]', tb).forEach(x => x.onchange = () => { D[Number(x.dataset.u)].unit = x.value.trim(); draw(); });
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
    if (svc && D.some(d => d.qty > 0 && !d.unit)) return toast(L('اكتب الوحدة لكل بند', 'Enter the unit for every line'), true);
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
        ...(d.sub ? { sub_status: 'pending', sub_from: d.l.descr || d.l.code, sub_reason: d.sub.reason, sub_by_name: myName() }
          : poLineEdited(d, svc) ? { sub_status: 'pending', sub_from: d.l.descr || d.l.code, sub_reason: L('تعديل الكمية / الوحدة', 'Qty / unit changed'), sub_by_name: myName() } : {}),
        pr_snap: { descr: d.l.descr || null, code: d.l.code || null, type: d.l.type || null, grade: d.l.grade || null, thk: d.l.thk ?? null, size: d.l.size || null, length: d.l.length ?? null, qty: poLineExpQty(d, svc), unit: d.l.unit || null, unit_wt: d.l.unit_wt ?? null },
        unit: (svc ? d.unit : '') || d.l.unit || 'pcs', qty: d.qty, unit_price: basis() === 't' ? Math.round(nz(d.price) * nz(d.l.unit_wt) / 1000 * 100) / 100 : nz(d.price), unit_wt: d.l.unit_wt, attrs: d.l.attrs }));
      const { error: e2 } = await S.sb.from('po_lines').insert(pl); if (e2) { await S.sb.from('purchase_orders').delete().eq('id', po.id); throw e2; }
      await S.sb.from('purchase_requests').update({ status: 'po' }).eq('id', pr.id);
      await logEvent({ pcode: pr.project_no }, 'note', `${pr.pr_no} → ${no} (Draft)`);
      const subs = D.filter(d => d.qty > 0 && (d.sub || poLineEdited(d, svc)));
      for (const d of subs) { await notify(['pm'], `⇄ ${no} / ${pr.pr_no}: ${L('البند', 'item')} "${d.l.descr || d.l.code}" ${d.sub ? `${L('هيتغير لـ', 'to be changed to')} "${d.sub.descr}" — ${d.sub.reason}` : `${L('الكمية / الوحدة اتغيرت', 'qty / unit changed')}: ${fmt(poLineExpQty(d, svc))} ${d.l.unit || ''} → ${fmt(d.qty)} ${d.unit || ''}`} — ${L('وافق أو ارفض', 'approve or reject')}`, { project_no: pr.project_no, kind: 'po_sub', ref: po.id });
        await logEvent({ pcode: pr.project_no }, 'note', `⇄ ${pr.pr_no} ${no}: ${d.l.descr || d.l.code} → ${d.sub ? d.sub.descr + ' — ' + d.sub.reason : fmt(d.qty) + ' ' + (d.unit || '')} (${myName()})`); }
      if (!subs.length) await poNotifyApprover(po, need, t.net);
      m.close(); toast(`${no} — Draft ✔ ${L('راح للاعتماد عند', 'sent for approval to')} ${NEED_AR[need]}`); refreshInbox(); openPo(po.id);
    } catch (e) { fail(e); $('#tp-ok', m.el).disabled = false; }
  };
};

// ---------- create / edit a draft PO by hand (same rules) ----------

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
NOTICE_GO.po = 'pos'; 
// ---------- settings: the approval limit ----------

// ======================================================================
//  5. detailing: the bolt list is its own (required) file; PRs from bolts / nesting open after the detailing manager releases
// ======================================================================

// 2.26 (N33): the quantity the PR asked to buy for a line, and whether procurement changed qty / unit on it
function poLineExpQty(d, svc) { return svc ? nz(d.l.ordered ?? d.l.qty) : Math.max(0, nz(d.l.ordered ?? d.l.qty) - nz(d.l.store_qty)); }
function poLineEdited(d, svc) { if (!svc) return false; return Math.abs(nz(d.qty) - poLineExpQty(d, svc)) > 1e-9 || String(d.unit || '').trim().toLowerCase() !== String(d.l.unit || '').trim().toLowerCase(); }
