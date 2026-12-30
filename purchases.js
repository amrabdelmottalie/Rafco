/* RAFCO ERP — purchase invoices and purchase returns that move stock (suggestions box, entry 7).
   For purchases without a purchase order: a PO's goods enter by its receipt and its invoice is approved in "Vendor accounts".
   The value goes to the account chosen on each line; the quantity goes to the store, which counts and confirms it (pur_stock_confirm).
   Server side: 1_purchase_stock.sql (acc_post_purchase, pur_stock_confirm, pur_cancel). */
'use strict';
const PUR_TYPES = ['in_invoice', 'in_refund'];
MT.in_refund = L('مردود مشتريات', 'Purchase return');
Object.assign(SD_KIND, { pin: [L('استلام فاتورة مشتريات', 'Purchase invoice receipt'), 'PIN'], pret: [L('مرتجع للمورد', 'Return to supplier'), 'PRT'] });
SD_ST.cancelled = [L('اتلغى', 'Cancelled'), 'out'];
const purNoStock = it => ['service', 'asset'].includes(it?.category);
const purDiscAcc = () => accBy('413001') || ACC.accs.find(a => !a.is_group && a.active !== false && a.type === 'income_other' && /مكتسب/.test(a.name_ar || a.name || ''));

// every figure of the document in halalas; the discount is shared over the lines so that mixed VAT rates stay right
function purTotals(D) {
  const am = (D.lines || []).map(l => hal(nz(l.qty) * nz(l.price))), gross = hal(am.reduce((a, v) => a + v, 0)), disc = hal(Math.min(gross, Math.max(0, nz(D.discount))));
  let left = disc; const last = am.reduce((k, v, i) => v ? i : k, -1);
  const tax = hal((D.lines || []).reduce((a, l, i) => { const share = i === last ? left : gross ? hal(disc * am[i] / gross) : 0; left = hal(left - share);
    return a + hal((am[i] - (D.disc_vat === false ? 0 : share)) * nz(l.tax) / 100); }, 0));
  return { am, gross, disc, net: hal(gross - disc), tax, total: hal(gross - disc + tax) };
}
// invoice: expense + VAT debit, earned discount + supplier credit. A return is the same entry the other way round.
function purJournal(D) {
  const T = purTotals(D), back = D.move_type === 'in_refund', out = [], base = { partner_id: D.partner_id || null, project_no: D.project_no || null };
  const put = (account_id, label, v, cc) => { if (!v) return; if (back) v = -v; out.push({ ...base, account_id, label, debit: v > 0 ? v : 0, credit: v < 0 ? -v : 0, ...(cc ? { cost_center: cc } : {}) }); };
  D.lines.forEach((l, i) => put(l.account_id, l.label || '', T.am[i], l.cost_center));
  put(accBy('104400')?.id, 'VAT 15%', T.tax); put(purDiscAcc()?.id, L('خصم مكتسب', 'Earned discount'), -T.disc);
  put(partnerAcc(D.partner_id, '201100'), D.ref || '', -T.total);
  return out;
}

async function purDoc(mv, type) {
  await accLoad(); const its = await itemsLoad(true), ccs = (await ccCentres().catch(() => [])).filter(c => c.status === 'active');
  type = mv?.move_type || type; const back = type === 'in_refund', ro = !!mv && mv.state !== 'draft', dis = ro ? 'disabled' : '', dfAcc = () => accBy('501000')?.id || null;
  const D = mv ? JSON.parse(JSON.stringify(mv)) : { move_type: type, move_date: today(), state: 'draft', disc_vat: true, discount: 0, lines: [] }; D.lines = D.lines || [];
  const [docs, rets] = mv?.id ? await Promise.all([fetchAll(() => S.sb.from('store_docs').select('*').eq('ref_table', 'acc_moves').eq('ref_id', mv.id)).catch(() => []), fetchAll(() => S.sb.from('acc_moves').select('id,name,amount_total,state').eq('origin_id', mv.id).eq('state', 'posted')).catch(() => [])]) : [[], []];
  let org = D.origin_id ? (await S.sb.from('acc_moves').select('*').eq('id', D.origin_id).maybeSingle()).data : null, orgs = [], used = {}, discTyped = !!mv;
  const unit = l => its.find(i => i.code === l.item_code)?.unit || '';
  const m = modal({ wide: true, title: `${back ? L('مردود مشتريات', 'Purchase return') : L('فاتورة مشتريات', 'Purchase invoice')} ${D.name || ''}`, body: `<div class="form-grid">
      <div class="field span2"><label>${L('المورد', 'Vendor')} *</label><div style="display:flex;gap:6px"><select id="pu-pt" style="flex:1" ${dis}><option value=""></option>${ACC.partners.filter(p => ['vendor', 'both'].includes(p.kind)).map(p => `<option value="${p.id}" ${p.id === D.partner_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>${ro ? '' : '<button class="btn ghost sm" id="pu-np" type="button">+</button>'}</div><div id="pu-po"></div></div>
      ${back ? `<div class="field span2"><label>${L('الفاتورة الأصلية', 'Original invoice')}</label><select id="pu-org" ${dis}><option value="">${L('— من غير فاتورة على البرنامج —', '— no invoice in the program —')}</option>${org ? `<option value="${org.id}" selected>${esc(org.name)} — ${esc(org.ref || '')} — ${money(org.amount_total)}</option>` : ''}</select></div>` : ''}
      <div class="field"><label>${back ? L('رقم إشعار المورد', 'Supplier credit note no.') : L('رقم فاتورة المورد', 'Supplier invoice no.') + ' *'}</label><input id="pu-rf" value="${esc(D.ref || '')}" ${dis}></div>
      <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="pu-d" value="${esc(D.move_date)}" ${dis}></div>
      ${back ? '' : `<div class="field"><label>${L('تاريخ الاستحقاق', 'Due date')}</label><input type="date" id="pu-dd" value="${esc(D.due_date || '')}" ${dis}></div>`}
      <div class="field"><label>${L('المشروع (فاضي = ستوك رافكو)', 'Project (empty = RAFCO stock)')}</label><select id="pu-pr" ${dis}>${projOptions(D.project_no || '', false)}</select></div></div>
    <div class="tbl-wrap"><table class="lines" id="pu-l"><thead><tr><th>${L('الصنف / البيان', 'Item / description')}</th><th title="${L('الكمية تتحرك في المخزن', 'The quantity moves in the store')}">${L('مخزن', 'Stock')}</th><th>${L('حساب المصروف', 'Expense account')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('السعر قبل الضريبة', 'Price before VAT')}</th><th>${L('الضريبة', 'VAT')}</th><th>${L('القيمة', 'Amount')}</th><th>${L('مركز التكلفة', 'Cost centre')}</th><th></th></tr></thead><tbody></tbody></table></div>
    ${ro ? '' : `<button class="btn ghost sm" id="pu-item">📇 ${L('صنف من الكتالوج', 'Item from the catalog')}</button> <button class="btn ghost sm" id="pu-new">+ ${L('كارت صنف جديد', 'New item card')}</button> <button class="btn ghost sm" id="pu-exp">+ ${L('مصروف من غير صنف', 'Expense without an item')}</button>`}
    <div class="form-grid" style="margin-top:8px"><div class="field"><label>${L('خصم مكتسب (مبلغ أو %)', 'Earned discount (amount or %)')}</label><div style="display:flex;gap:6px"><input type="number" step="0.01" min="0" id="pu-ds" style="flex:2" value="${nz(D.discount)}" ${dis}><input type="number" step="0.01" min="0" max="100" id="pu-dp" style="flex:1" placeholder="%" ${dis}></div>
        <label style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" id="pu-dv" style="width:auto" ${D.disc_vat === false ? '' : 'checked'} ${dis}> ${L('الخصم يقلل الضريبة (مكتوب في فاتورة المورد)', 'The discount reduces the VAT (it is on the supplier invoice)')}</label></div>
      <div class="field"><label>${L('مرفق (فاتورة المورد)', 'Attachment (supplier invoice)')} ${D.attachment ? `<span class="link" id="pu-att">✔ ${L('فتح', 'open')}</span>${drvA(D.attachment)}` : ''}</label>${ro ? '' : '<input type="file" id="pu-f">'}</div></div>
    <div id="pu-tot" style="text-align:end"></div>
    ${docs.map(d => `<p>📦 <span class="link" data-sd="${d.id}">${esc(d.doc_no)}</span> <span class="pill ${SD_ST[d.status]?.[1]}">${esc(d.status === 'wait_store' ? L('مستني تأكيد المخزن', 'Waiting for the store') : SD_ST[d.status]?.[0] || d.status)}</span></p>`).join('')}
    ${rets.map(r => `<p>↩ ${esc(r.name)} — ${money(r.amount_total)}</p>`).join('')}
    ${mv?.state === 'posted' && !back ? `<p>${L('المدفوع والمرتجع', 'Paid and returned')}: <b class="num">${money(D.amount_paid)}</b> — ${L('المتبقي', 'Residual')}: <b class="num">${money(resid(D))}</b></p>` : ''}
    ${mv?.state === 'posted' && back && resid(D) > 0.01 ? `<p>${L('رصيد لينا عند المورد', 'Balance we hold with the supplier')}: <b class="num">${money(resid(D))}</b></p>` : ''}`,
    foot: `${ro ? '' : `<button class="btn ghost" id="pu-save">${L('حفظ مسودة', 'Save draft')}</button><button class="btn green" id="pu-post">${L('ترحيل', 'Post')}</button>`}${mv?.id && !ro ? `<button class="btn red" id="pu-del">${L('حذف', 'Delete')}</button>` : ''}
      ${mv?.state === 'posted' && !back ? `<button class="btn ghost" id="pu-ret">↩ ${L('اعمل مردود', 'Make a return')}</button>` : ''}${mv?.state === 'posted' && isCEO() ? `<button class="btn red" id="pu-can">${L('إلغاء (عكس القيد)', 'Cancel (reverse)')}</button>` : ''}` });
  const q = s => $(s, m.el), tb = q('#pu-l tbody');
  const accList = l => ACC.accs.filter(a => a.active !== false && !a.is_group && (isExpense(a.type) || a.type.startsWith('asset') || (back && a.type === 'income_other') || a.id === l.account_id));
  const drawTot = () => { D.discount = ro ? D.discount : Math.max(0, nz(q('#pu-ds').value)); D.disc_vat = q('#pu-dv').checked; const T = purTotals(D); if (document.activeElement !== q('#pu-dp')) q('#pu-dp').value = T.gross ? hal(T.disc / T.gross * 100) : 0;
    q('#pu-tot').innerHTML = `${L('قبل الخصم', 'Before discount')}: <b class="num">${money(T.gross)}</b> — ${L('خصم مكتسب', 'Earned discount')}: <b class="num">${money(T.disc)}</b> — ${L('الضريبة', 'VAT')}: <b class="num">${money(T.tax)}</b> — ${L('الإجمالي', 'Total')}: <b class="num">${money(T.total)}</b>`; };
  // a return takes its share of the invoice's discount, until the accountant types another figure
  const autoDisc = () => { if (!back || !org || discTyped) return; const g = purTotals({ lines: org.lines }).gross; q('#pu-ds').value = g ? hal(nz(org.discount) * purTotals({ lines: D.lines }).gross / g) : 0; };
  const draw = () => { tb.innerHTML = D.lines.map((l, i) => { const it = its.find(x => x.code === l.item_code), max = l.src != null && org ? nz(org.lines[l.src]?.qty) - nz(used[l.src]) : null;
      return `<tr><td>${l.item_code ? `<b class="ltr">${esc(l.item_code)}</b> ${esc(l.label || '')}` : `<input data-i="${i}" data-k="label" value="${esc(l.label || '')}" ${dis}>`}</td>
        <td style="text-align:center"><input type="checkbox" data-i="${i}" data-k="stock" style="width:auto" ${l.stock ? 'checked' : ''} ${ro || !l.item_code || purNoStock(it) ? 'disabled' : ''}></td>
        <td><select data-i="${i}" data-k="account_id" ${dis}><option value=""></option>${accList(l).map(a => `<option value="${a.id}" ${a.id === l.account_id ? 'selected' : ''}>${esc(a.code)} — ${esc(L(a.name_ar || a.name, a.name))}</option>`).join('')}</select></td>
        <td><input type="number" step="any" min="0" data-i="${i}" data-k="qty" value="${esc(l.qty)}" style="width:80px" ${dis}> <span class="muted">${esc(unit(l))}${max != null && !ro ? ` / ${fmt(max)}` : ''}</span></td>
        <td><input type="number" step="any" min="0" data-i="${i}" data-k="price" value="${esc(l.price)}" style="width:100px" ${dis}></td><td><select data-i="${i}" data-k="tax" ${dis}><option value="15">15%</option><option value="0" ${nz(l.tax) === 0 ? 'selected' : ''}>0%</option></select></td>
        <td class="num">${money(hal(nz(l.qty) * nz(l.price)))}</td><td>${isExpense(ACC.accs.find(a => a.id === l.account_id)?.type || '') ? `<select data-i="${i}" data-k="cost_center" ${dis}><option value="">${L('— المشروع اللي فوق —', '— header project —')}</option>${ccs.map(c => `<option value="dept:${esc(c.code)}" ${l.cost_center === 'dept:' + c.code ? 'selected' : ''}>${esc(c.code)} ${esc(ccName(c))}</option>`).join('')}</select>` : ''}</td>
        <td>${ro ? '' : `<span class="del-line" data-x="${i}">✕</span>`}</td></tr>`; }).join('') || `<tr><td colspan="9" class="empty">${L('ضيف صنف أو مصروف', 'Add an item or an expense')}</td></tr>`;
    $$('[data-k]', tb).forEach(x => x.onchange = () => { const l = D.lines[Number(x.dataset.i)], k = x.dataset.k; l[k] = k === 'stock' ? x.checked : ['label', 'cost_center'].includes(k) ? x.value || null : k === 'account_id' ? Number(x.value) || null : Number(x.value) || 0; autoDisc(); setTimeout(draw); });
    $$('[data-x]', tb).forEach(x => x.onclick = () => { D.lines.splice(Number(x.dataset.x), 1); autoDisc(); draw(); }); drawTot(); };

  // goods of an open purchase order must not come in twice: tell the accountant before posting
  const poWarn = async () => { const box = q('#pu-po'); box.innerHTML = ''; if (back || ro) return; const pt = ACC.partners.find(p => p.id === Number(q('#pu-pt').value)); if (!pt) return;
    const pos = await fetchAll(() => S.sb.from('v_pos').select('id,po_no,total,supplier_id,supplier_name,invoice_amount').in('status', ['approved', 'sent'])).catch(() => []);
    const open = pos.filter(p => (pt.supplier_id ? p.supplier_id === pt.supplier_id : String(p.supplier_name || '').toLowerCase() === pt.name.toLowerCase()) && nz(p.invoice_amount) < nz(p.total) - 0.01);
    if (open.length && Number(q('#pu-pt').value) === pt.id) box.innerHTML = `<div class="msg wait" style="margin-top:4px;padding:4px 8px">⚠ ${L('المورد ده ليه أوامر شراء لسه ما اتفوترتش', 'This vendor has purchase orders not invoiced yet')}: <span class="ltr">${open.slice(0, 5).map(p => esc(p.po_no)).join('، ')}${open.length > 5 ? ' …' : ''}</span>. ${L('لو الفاتورة على أمر شراء، سجّلها من أمر الشراء نفسه، عشان البضاعة والتكلفة ما يتسجلوش مرتين.', 'If this invoice is for a purchase order, record it on the order itself, so that goods and cost are not counted twice.')}</div>`; };
  const loadOrgs = async () => { const s = q('#pu-org'); if (!s || ro) return; const pid = Number(q('#pu-pt').value);
    orgs = pid ? await fetchAll(() => S.sb.from('acc_moves').select('*').eq('partner_id', pid).eq('move_type', 'in_invoice').eq('state', 'posted').order('id', { ascending: false })).catch(() => []) : [];
    if (org && org.partner_id !== pid) { org = null; used = {}; D.lines = []; draw(); }
    s.innerHTML = s.options[0].outerHTML + orgs.map(o => `<option value="${o.id}" ${o.id === org?.id ? 'selected' : ''}>${esc(o.name)} — ${esc(o.ref || '')} — ${esc(o.move_date)} — ${money(o.amount_total)}</option>`).join(''); };
  const loadUsed = async () => { used = {}; if (!org) return; (await fetchAll(() => S.sb.from('acc_moves').select('id,lines').eq('origin_id', org.id).eq('state', 'posted'))).forEach(r => (r.lines || []).forEach(l => { if (l.src != null) used[l.src] = nz(used[l.src]) + nz(l.qty); })); };
  const pickOrg = async id => { org = orgs.find(o => o.id === id) || null; await loadUsed(); discTyped = false;
    if (org) { D.lines = (org.lines || []).map((l, i) => ({ ...l, src: i, qty: Math.round((nz(l.qty) - nz(used[i])) * 1e6) / 1e6, stock: !!l.stock })).filter(l => l.qty > 0); q('#pu-pr').value = org.project_no || ''; q('#pu-dv').checked = org.disc_vat !== false; } else D.lines = [];
    autoDisc(); draw(); if (org && !D.lines.length) toast(L('الفاتورة دي اترجعت كلها قبل كده', 'This invoice was returned in full already'), true); };

  if (!ro) {
    q('#pu-pt').onchange = () => { poWarn(); loadOrgs(); };
    if (q('#pu-org')) q('#pu-org').onchange = e => pickOrg(Number(e.target.value)).catch(fail);
    q('#pu-np').onclick = async () => { const n = await prompt2(L('اسم المورد', 'Vendor name')); if (!n) return; const { data, error } = await S.sb.from('acc_partners').insert({ name: n, kind: 'vendor' }).select().single(); if (error) return fail(error); ACC.partners.push(data);
      q('#pu-pt').insertAdjacentHTML('beforeend', `<option value="${data.id}" selected>${esc(n)}</option>`); q('#pu-pt').onchange(); };
    q('#pu-item').onclick = async () => { const it = await pickItem(false); if (!it) return; if (!its.some(x => x.code === it.code)) its.push(it);
      D.lines.push({ label: it.name, item_code: it.code, stock: !purNoStock(it), account_id: it.expense_account_id || dfAcc(), qty: 1, price: nz(it.purchase_price), tax: it.vat == null ? 15 : nz(it.vat) }); draw(); };
    q('#pu-new').onclick = () => itemCard(null);
    q('#pu-exp').onclick = () => { D.lines.push({ label: '', stock: false, account_id: dfAcc(), qty: 1, price: 0, tax: 15 }); draw(); };
    q('#pu-ds').oninput = () => { discTyped = true; drawTot(); }; q('#pu-dv').onchange = drawTot;
    q('#pu-dp').oninput = () => { discTyped = true; q('#pu-ds').value = hal(purTotals(D).gross * Math.min(100, Math.max(0, nz(q('#pu-dp').value))) / 100); drawTot(); };
  } else q('#pu-dv').onchange = null;
  let saving = false;
  const save = async post => {
    drawTot(); D.partner_id = Number(q('#pu-pt').value) || null; D.ref = q('#pu-rf').value.trim() || null; D.move_date = q('#pu-d').value; D.due_date = q('#pu-dd')?.value || null; D.project_no = q('#pu-pr').value || null; D.origin_id = back ? org?.id || null : null;
    const T = purTotals(D), jl = purJournal(D), bad = t => (toast(t, true), true);
    if (!D.partner_id) return bad(L('اختار المورد', 'Choose the vendor')); if (!D.move_date) return bad(L('اكتب التاريخ', 'Enter the date'));
    if (post) {
      D.lines = D.lines.filter(l => nz(l.qty) > 0); if (!D.lines.length || !(T.total > 0)) { draw(); return bad(L('مفيش سطور بقيمة', 'No lines with a value')); }
      if (!back && !D.ref) return bad(L('اكتب رقم فاتورة المورد', 'Enter the supplier invoice no.'));
      if (nz(D.discount) > T.gross) return bad(L('الخصم أكبر من قيمة الفاتورة', 'The discount is more than the invoice'));
      if (D.lines.some(l => !l.item_code && !String(l.label || '').trim())) return bad(L('اكتب بيان لكل مصروف', 'Describe every expense'));
      if (T.disc && !purDiscAcc()) return bad(L('مفيش حساب "الخصم مكتسب" في الدليل', 'There is no earned discount account'));
      if (jl.some(l => !l.account_id)) return bad(L('اختار الحساب في كل سطر', 'Choose an account on every line'));
      if (!D.project_no && D.lines.some(l => !l.cost_center && isExpense(ACC.accs.find(a => a.id === l.account_id)?.type || ''))) return bad(L('كل سطر مصروف لازم ياخد مشروع (فوق) أو مركز تكلفة', 'Every expense line needs a project (above) or a cost centre'));
    }
    if (saving) return; saving = true;   // the app itself disables the pressed button; this holds back the other one
    try {
      const f = q('#pu-f')?.files?.[0]; if (f) D.attachment = (await attachFiles(D.project_no || 'ACC', 'accounts', [f], { kind: 'invoice' }))[0];
      const row = { move_type: type, journal_id: ACC.jrn.find(j => j.type === 'purchase')?.id || null, move_date: D.move_date, due_date: D.due_date, partner_id: D.partner_id, project_no: D.project_no, ref: D.ref, lines: D.lines, attachment: D.attachment || null, created_by_name: myName(),
        discount: T.disc, disc_vat: D.disc_vat, origin_id: D.origin_id, amount_untaxed: T.net, amount_tax: T.tax, amount_total: T.total };
      if (!post) await accPost({ ...row, state: 'draft' }, [], mv?.id);
      else { const { error } = await S.sb.rpc('acc_post_purchase', { p_move: row, p_lines: jl.map(l => ({ ...l, line_date: D.move_date })), p_id: mv?.id || null }); if (error) throw error; }
      m.close(); toast(!post ? L('تم الحفظ', 'Saved') : D.lines.some(l => l.stock) ? L('اترحّل ✔ والكمية مستنية تأكيد المخزن', 'Posted ✔, the quantity waits for the store') : L('اترحّل ✔', 'Posted ✔')); go(S.page);
    } catch (e) { fail(e); } finally { saving = false; } };
  if (q('#pu-save')) { q('#pu-save').onclick = () => save(false); q('#pu-post').onclick = () => save(true); }
  if (q('#pu-del')) q('#pu-del').onclick = async () => { if (!(await confirmBox(L('حذف المسودة؟', 'Delete the draft?')))) return; const { error } = await S.sb.from('acc_moves').delete().eq('id', mv.id); if (error) return fail(error); m.close(); go(S.page); };
  if (q('#pu-can')) q('#pu-can').onclick = async () => { if (!(await confirmBox(L('إلغاء المستند وعكس القيد؟', 'Cancel and reverse the entry?')))) return; const { error } = await S.sb.rpc('pur_cancel', { p_id: mv.id }); if (error) return fail(error); m.close(); toast(L('اتلغى ✔', 'Cancelled ✔')); go(S.page); };
  if (q('#pu-ret')) q('#pu-ret').onclick = () => { m.close(); purDoc({ move_type: 'in_refund', state: 'draft', move_date: today(), partner_id: mv.partner_id, project_no: mv.project_no, disc_vat: mv.disc_vat, discount: 0, lines: [], _from: mv.id }).catch(fail); };
  if (q('#pu-att')) q('#pu-att').onclick = () => downloadPath(D.attachment);
  $$('[data-sd]', m.el).forEach(a => a.onclick = () => storeDocOpen(docs.find(d => d.id === Number(a.dataset.sd))));
  draw(); if (!ro) { poWarn(); await loadOrgs(); if (org) { await loadUsed(); draw(); } if (mv?._from) { q('#pu-org').value = String(mv._from); await pickOrg(mv._from); } }
}
// every way into a supplier document opens this screen (journal, ledger, notices, a click on a row)
{ const base = editMove; editMove = async function (mv, type) { return PUR_TYPES.includes(mv?.move_type || type) ? purDoc(mv, type) : base(mv, type); }; }

// ---------- Accounts: the list ----------
async function pagePurchases() {
  await accLoad(); const [mvs, docs] = await Promise.all([fetchAll(() => S.sb.from('acc_moves').select('*').in('move_type', PUR_TYPES).order('id', { ascending: false })), fetchAll(() => S.sb.from('store_docs').select('id,ref_id,status,doc_no').eq('ref_table', 'acc_moves')).catch(() => [])]);
  const pn = id => ACC.partners.find(p => p.id === id)?.name || '', byRef = Object.fromEntries(docs.map(d => [d.ref_id, d])), ST = { draft: [L('مسودة', 'Draft'), 'gray'], posted: [L('مرحّل', 'Posted'), 'in'], cancelled: [L('ملغي', 'Cancelled'), 'out'] };
  const stock = m => { const d = byRef[m.id]; return m.po_id ? L('من استلام أمر الشراء', 'By the PO receipt') : !d ? '' : { wait_store: L('مستني المخزن', 'Waiting for the store'), done: L('اتأكد', 'Confirmed'), rejected: L('ما وصلش', 'Not received'), cancelled: L('اتلغى', 'Cancelled') }[d.status] || d.status; };
  $('#page').innerHTML = `<div class="page-head"><h1>${L('فواتير ومردودات المشتريات', 'Purchase invoices and returns')}</h1><div class="grow"></div>${can.acc() ? `<button class="btn green" id="pg-inv">+ ${L('فاتورة مشتريات', 'Purchase invoice')}</button><button class="btn ghost" id="pg-ret">+ ${L('مردود مشتريات', 'Purchase return')}</button>` : ''}</div>
    <p class="muted">${L('للمشتريات اللي من غير أمر شراء. فاتورة أمر الشراء بتترفع على أمر الشراء نفسه وتتراجع من حسابات الموردين.', 'For purchases without a purchase order. A PO invoice is uploaded on the order itself and reviewed in Vendor accounts.')}</p><div id="pg-g"></div>`;
  const sg = (m, x) => m.state === 'cancelled' ? 0 : (m.move_type === 'in_refund' ? -nz(x) : nz(x)) || 0;   // a cancelled document adds nothing to the totals
  grid($('#pg-g'), { rows: mvs, footer: true, onRow: m => purDoc(m).catch(fail), cols: [{ key: 'name', label: L('الرقم', 'Number'), f: m => `<b class="ltr">${esc(m.name || L('مسودة', 'Draft'))}</b>` }, { key: 'move_type', label: L('النوع', 'Type'), v: m => m.move_type === 'in_refund' ? L('مردود', 'Return') : L('فاتورة', 'Invoice') },
    { key: 'move_date', label: L('التاريخ', 'Date') }, { key: 'p', label: L('المورد', 'Vendor'), v: m => pn(m.partner_id) }, { key: 'ref', label: L('رقم فاتورة المورد', 'Supplier no.') }, { key: 'project_no', label: L('المشروع', 'Project') },
    { key: 'discount', label: L('خصم مكتسب', 'Discount'), num: true, sum: true, v: m => sg(m, m.discount) }, { key: 'amount_tax', label: L('الضريبة', 'VAT'), num: true, sum: true, v: m => sg(m, m.amount_tax) },
    { key: 'amount_total', label: L('الإجمالي', 'Total'), num: true, sum: true, v: m => sg(m, m.amount_total) }, { key: 'res', label: L('المتبقي للمورد', 'Due'), num: true, sum: true, v: m => m.state === 'posted' ? sg(m, resid(m)) : 0 },
    { key: 'stk', label: L('المخزن', 'Store'), v: stock }, { key: 'state', label: L('الحالة', 'Status'), f: m => `<span class="pill ${ST[m.state]?.[1]}">${esc(ST[m.state]?.[0] || m.state)}</span>` }] });
  $('#pg-inv')?.addEventListener('click', () => purDoc(null, 'in_invoice').catch(fail)); $('#pg-ret')?.addEventListener('click', () => purDoc(null, 'in_refund').catch(fail));
}
// one of the tabs of "Customers & vendors"
ACC_HUB.splice(ACC_HUB.findIndex(x => x[0] === 'acc_vendors'), 0, ['acc_pur', 'فواتير المشتريات', 'Purchase invoices']);
PAGES.acc_pur = { t: 'فواتير المشتريات', ico: '🧾', g: 'acc', sub: 'acc_partners', r: async () => { S._accHub = 'acc_pur'; await pagePurchases();
  $('#page').insertAdjacentHTML('afterbegin', `<div class="tabs acc-hub">${ACC_HUB.filter(([x]) => PAGES[x]).map(([x, ar, en]) => `<a data-hub="${x}" class="${x === 'acc_pur' ? 'active' : ''}">${L(ar, en)}</a>`).join('')}</div>`); $$('[data-hub]').forEach(a => a.onclick = () => go(a.dataset.hub)); } };
Object.assign(EN, { 'فواتير المشتريات': 'Purchase invoices' });
NOTICE_OPEN.pur_short = async n => { await go('acc_pur'); const { data } = await S.sb.from('acc_moves').select('*').eq('id', Number(n.ref)).maybeSingle(); if (data) return purDoc(data); };

// ---------- the store: count and confirm ----------
function purStockConfirm(d) {
  const back = d.kind === 'pret', ls = d.data?.lines || [];
  const m = modal({ wide: true, title: `${back ? '📤' : '📥'} ${d.doc_no} — ${d.data?.supplier || ''}`, body: `<p>${L('الفاتورة', 'Invoice')}: <b class="ltr">${esc(d.data?.bill || '')}</b> ${esc(d.data?.ref || '')} — ${L('المكان', 'Stock of')}: <b class="ltr">${esc(d.project_no === '1001' ? L('ستوك رافكو', 'RAFCO stock') : d.project_no || '')}</b></p>
      <table class="lines"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('في الفاتورة', 'On the invoice')}</th><th>${back ? L('خرج فعلاً', 'Actually left') : L('وصل فعلاً', 'Actually arrived')}</th><th>Heat No.</th></tr></thead><tbody>
      ${ls.map(l => `<tr><td><span class="ltr">${esc(l.code)}</span> ${esc(l.descr)}</td><td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td><td><input type="number" step="any" min="0" max="${l.qty}" data-q="${l.i}" style="width:110px"></td><td><input data-h="${l.i}" class="ltr" style="width:110px"></td></tr>`).join('')}</tbody></table>
      <button class="btn ghost sm" id="ps-all">✔ ${L('الكل مطابق', 'All match')}</button>
      <div class="field"><label>${L('سبب الفرق (مطلوب لو الكمية أقل)', 'Reason for a difference (required if less)')}</label><input id="ps-n"></div>`, foot: `<button class="btn green" id="ps-ok">${back ? L('أكد الخروج من المخزن', 'Confirm it left the store') : L('أكد الدخول للمخزن', 'Confirm into the store')}</button>` });
  $('#ps-all', m.el).onclick = () => ls.forEach(l => { $(`[data-q="${l.i}"]`, m.el).value = l.qty; });
  $('#ps-ok', m.el).onclick = async () => { const rows = ls.map(l => ({ i: l.i, qty: $(`[data-q="${l.i}"]`, m.el).value, heat: $(`[data-h="${l.i}"]`, m.el).value }));
    if (rows.some(r => r.qty === '')) return toast(L('اكتب الكمية لكل صنف', 'Enter every quantity'), true);
    const { error } = await S.sb.rpc('pur_stock_confirm', { p_doc: d.id, p_lines: rows.map(r => ({ ...r, qty: Number(r.qty) })), p_note: $('#ps-n', m.el).value.trim() || null }); if (error) return fail(error);
    m.close(); toast(L('اتأكد ✔ والرصيد اتحدّث', 'Confirmed ✔, the stock is updated')); ITEMS = null; refreshInbox(); go(S.page); };
}
{ const base = pageStoreIncoming; pageStoreIncoming = async function () { await base(); const ds = await fetchAll(() => S.sb.from('store_docs').select('*').eq('ref_table', 'acc_moves').eq('status', 'wait_store').order('id')).catch(() => []); if (!ds.length || !$('#si-g')) return;
    $('#si-g').insertAdjacentHTML('beforebegin', `<h3 class="sec">🧾 ${L('فواتير ومردودات مشتريات مستنية تأكيدك', 'Purchase invoices and returns waiting for you')} (${ds.length})</h3><div id="si-pu"></div><h3 class="sec">📦 ${L('أوامر الشراء', 'Purchase orders')}</h3>`);
    grid($('#si-pu'), { rows: ds, footer: false, onRow: d => isStoreEd() ? purStockConfirm(d) : storeDocOpen(d), cols: [{ key: 'doc_no', label: L('الرقم', 'No.'), f: d => `<b class="ltr">${esc(d.doc_no)}</b>` }, { key: 'k', label: L('النوع', 'Type'), v: d => d.kind === 'pret' ? L('راجع للمورد', 'Return to supplier') : L('وارد', 'Incoming') },
      { key: 's', label: L('المورد', 'Vendor'), v: d => d.data?.supplier || '' }, { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'n', label: L('البنود', 'Lines'), num: true, v: d => (d.data?.lines || []).length }, { key: 'created_at', label: L('التاريخ', 'Date'), f: d => esc(String(d.created_at).slice(0, 10)) }] }); }; }
{ const base = storeDocHtml; storeDocHtml = async function (d) { if (!['pin', 'pret'].includes(d.kind)) return base(d); const e = v => esc(v ?? ''), sg = d.s1_by ? await signOf(d.s1_by).catch(() => null) : null;
    return `<div class="sd-doc"><h2 class="sd-h">${e(SD_KIND[d.kind][0])}</h2><table class="sd-i"><tr><td>No. / الرقم</td><td class="ltr"><b>${e(d.doc_no)}</b></td><td>Date / التاريخ</td><td class="ltr">${e(dtSign(d.created_at))}</td></tr>
      <tr><td>Project / المشروع</td><td class="ltr">${e(d.project_no)}</td><td>Ref / المرجع</td><td class="ltr">${e(d.data?.bill)} ${e(d.data?.ref)}</td></tr><tr><td>Supplier / المورد</td><td colspan="3">${e(d.data?.supplier)}</td></tr></table>
      <table class="sd-t"><thead><tr><th>#</th><th>Item / الصنف</th><th>Invoice / الفاتورة</th><th>Confirmed / المؤكد</th><th>Heat No.</th></tr></thead><tbody>${(d.data?.lines || []).map((l, i) => `<tr><td>${i + 1}</td><td class="ltr">${e(l.code)} ${e(l.descr)}</td><td class="num">${fmt(l.qty)} ${e(l.unit)}</td><td class="num">${l.acc == null ? '—' : fmt(l.acc)}</td><td class="ltr">${e(l.heat)}</td></tr>`).join('')}</tbody></table>
      ${d.data?.note ? `<p>${e(d.data.note)}</p>` : ''}<p class="sd-st">${e(SD_ST[d.status]?.[0] || d.status)}</p><div class="sd-sign"><div class="sdb"><div class="sdb-t">Store / المخازن</div><div class="sdb-s">${sg?.sign ? `<img src="${e(sg.sign)}" alt="">` : ''}</div><div class="sdb-n">${e(d.s1_name)}</div><div class="sdb-d">${d.s1_at ? e(dtSign(d.s1_at)) : ''}</div></div></div></div>`; }; }
