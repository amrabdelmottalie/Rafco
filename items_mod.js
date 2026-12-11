/* RAFCO ERP 2.22 — items catalog (item cards with a real code), stock value at moving average cost, heat traceability,
   supplier offers comparison on a purchase request, three-way match (PO / received / invoiced) before a supplier invoice is approved. */
const ITEM_CAT = { material: ['خامات (حديد)', 'Material (steel)'], sheeting: ['ساندويتش / شيتنج', 'Sheeting'], consumable: ['مستهلكات', 'Consumables'], spare: ['قطع غيار', 'Spare parts'],
  service: ['خدمة (تصميم، تصنيع، تركيب…)', 'Service (design, fabrication, erection…)'], asset: ['أصل', 'Asset'], other: ['أخرى', 'Other'] };
let ITEMS = null;
async function itemsLoad(force) { if (!ITEMS || force) ITEMS = await fetchAll(() => S.sb.from('items').select('*').order('code')).catch(() => []); return ITEMS; }
const canItems = () => isCEO() || ['admin', 'accountant', 'storekeeper', 'procurement'].includes(ME().role);

async function pageItems() {
  if (!ACC.accs.length) await accLoad().catch(() => {});
  const [its, cost] = await Promise.all([itemsLoad(true), fetchAll(() => S.sb.from('v_item_cost').select('*')).catch(() => [])]);
  const C = Object.fromEntries(cost.map(c => [c.code, c]));
  const rows = its.map(i => { const c = C[i.mat_code || i.code] || {}; return { ...i, on_hand: nz(c.on_hand), rafco: nz(c.rafco_on_hand), avg: nz(c.avg_price), avg_kg: nz(c.avg_price_kg), value: Math.round(nz(c.on_hand) * nz(c.avg_price) * 100) / 100, last_in: c.last_in || '' }; });
  $('#page').innerHTML = `<div class="page-head"><h1>📇 ${L('كتالوج الأصناف', 'Items catalog')}</h1><div class="grow"></div><button class="btn ghost" id="it-heat">🔥 ${L('تتبّع Heat No.', 'Heat trace')}</button>
      <button class="btn ghost" id="it-xl">⬇ Excel</button>${canItems() ? `<button class="btn green" id="it-new">+ ${L('صنف', 'Item')}</button>` : ''}</div>
    <p class="muted">${L('كل صنف ليه كارت بكود ثابت: بيتستخدم في الفواتير دلوقتي وفي المخزن بعدين. أصناف الحديد بتتعمل أوتوماتيك من كود المخزن (MT-…). التكلفة = متوسط مرجّح من كل الاستلامات.', 'Every item has a card with a fixed code: used on invoices now and in the store later. Steel items are created automatically from the store code (MT-…). Cost = weighted average of all receipts.')}</p>
    <div class="filters"><div><label>${L('الفئة', 'Category')}</label><select id="it-c"><option value="">${L('الكل', 'All')}</option>${Object.entries(ITEM_CAT).map(([k, v]) => `<option value="${k}">${esc(L(v[0], v[1]))}</option>`).join('')}</select></div>
      <div><label class="chk"><input type="checkbox" id="it-s"> ${L('اللي ليه رصيد بس', 'With stock only')}</label></div></div><div id="it-g"></div>`;
  const g = grid($('#it-g'), { rows: [], footer: true, filters: true, onRow: i => itemCard(i), cols: [{ key: 'code', label: L('الكود', 'Code'), f: i => `<b class="ltr">${esc(i.code)}</b>` },
    { key: 'name', label: L('الصنف', 'Item'), f: i => `${esc(i.name)}${i.name_ar ? `<div class="muted">${esc(i.name_ar)}</div>` : ''}` }, { key: 'category', label: L('الفئة', 'Category'), v: i => L(...(ITEM_CAT[i.category] || [i.category, i.category])) },
    { key: 'unit', label: L('الوحدة', 'Unit') }, { key: 'on_hand', label: L('الرصيد', 'On hand'), num: true }, { key: 'avg', label: L('متوسط التكلفة', 'Avg cost'), num: true },
    { key: 'value', label: L('قيمة المخزون', 'Stock value'), num: true, sum: true }, { key: 'sale_price', label: L('سعر البيع', 'Sale price'), num: true }, { key: 'last_in', label: L('آخر وارد', 'Last in') },
    { key: 'active', label: '', f: i => i.active ? '' : `<span class="pill gray">${L('موقوف', 'Inactive')}</span>` }] });
  const filter = () => { const c = $('#it-c').value, s = $('#it-s').checked; g.set(rows.filter(i => (!c || i.category === c) && (!s || i.on_hand > 0))); };
  $('#it-c').onchange = filter; $('#it-s').onchange = filter; filter();
  $('#it-new')?.addEventListener('click', () => itemCard(null));
  $('#it-xl').onclick = () => exportXlsx(rows, [{ key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'name_ar', label: 'Arabic name' }, { key: 'category', label: 'Category' }, { key: 'unit', label: 'Unit' },
    { key: 'on_hand', label: 'On hand' }, { key: 'avg', label: 'Avg cost' }, { key: 'avg_kg', label: 'Avg cost / kg' }, { key: 'value', label: 'Stock value' }, { key: 'sale_price', label: 'Sale price' }, { key: 'purchase_price', label: 'Purchase price' }], 'Items_catalog');
  $('#it-heat').onclick = heatTrace;
}
function itemCard(i) {
  const ro = !canItems(), dis = ro ? 'disabled' : '';
  const f = (k, lb, t = 'text', sp) => `<div class="field ${sp ? 'span2' : ''}"><label>${lb}</label><input id="ic-${k}" type="${t}" ${t === 'number' ? 'step="any"' : ''} value="${esc(i?.[k] ?? '')}" ${dis}></div>`;
  const accSel = (k, pred) => `<select id="ic-${k}" ${dis}><option value=""></option>${(typeof coaReal === 'function' ? coaReal() : ACC.accs).filter(a => !a.is_group && a.active !== false && pred(a)).map(a => `<option value="${a.id}" ${a.id === i?.[k] ? 'selected' : ''}>${esc(a.code)} ${esc(L(a.name_ar || a.name, a.name))}</option>`).join('')}</select>`;
  const m = modal({ wide: true, title: i ? `📇 ${i.code} — ${i.name}` : L('كارت صنف جديد', 'New item card'), body: `<div class="form-grid">
      <div class="field"><label>${L('الكود', 'Code')}</label><input id="ic-code" class="ltr" value="${esc(i?.code || '')}" placeholder="${L('أوتوماتيك', 'automatic')}" ${i ? 'disabled' : dis}></div>
      <div class="field"><label>${L('الفئة', 'Category')}</label><select id="ic-category" ${dis}>${Object.entries(ITEM_CAT).map(([k, v]) => `<option value="${k}" ${k === (i?.category || 'material') ? 'selected' : ''}>${esc(L(v[0], v[1]))}</option>`).join('')}</select></div>
      ${f('name', L('اسم الصنف (English)', 'Item name (English)') + ' *', 'text', 1)}${f('name_ar', L('اسم الصنف بالعربي', 'Item name (Arabic)'), 'text', 1)}
      ${f('unit', L('الوحدة', 'Unit'))}${f('barcode', L('الباركود', 'Barcode'))}${f('sale_price', L('سعر البيع', 'Sale price'), 'number')}${f('purchase_price', L('سعر الشراء', 'Purchase price'), 'number')}
      <div class="field"><label>${L('الضريبة %', 'VAT %')}</label><select id="ic-vat" ${dis}><option value="15">15%</option><option value="0" ${nz(i?.vat) === 0 && i ? 'selected' : ''}>0%</option></select></div>
      ${f('mat_code', L('كود المخزن (MT-…)', 'Store code (MT-…)'))}
      <div class="field"><label>${L('حساب الإيراد', 'Income account')}</label>${accSel('income_account_id', a => isIncome(a.type))}</div>
      <div class="field"><label>${L('حساب المصروف / التكلفة', 'Expense / cost account')}</label>${accSel('expense_account_id', a => isExpense(a.type) || String(a.type).startsWith('asset'))}</div>
      ${f('type', L('النوع', 'Type'))}${f('grade', L('الرتبة', 'Grade'))}${f('thk', L('السمك', 'Thickness'), 'number')}${f('size', L('المقاس', 'Size'))}${f('length', L('الطول m', 'Length m'), 'number')}${f('unit_wt', L('وزن الوحدة kg', 'Unit weight kg'), 'number')}
      ${f('note', L('ملاحظات', 'Notes'), 'text', 1)}<div class="field"><label class="chk"><input type="checkbox" id="ic-active" ${i?.active === false ? '' : 'checked'} ${dis}> ${L('شغال', 'Active')}</label></div></div><div id="ic-st"></div>`,
    foot: ro ? '' : `<button class="btn green" id="ic-ok">${L('حفظ', 'Save')}</button>` });
  if (i) (async () => { const code = i.mat_code || i.code; const [ms, c] = await Promise.all([fetchAll(() => S.sb.from('movements').select('mv_date,voucher,project_no,qty_in,qty_out,qty_ret,price,heat_no,po_inv,supplier').eq('code', code).order('mv_date', { ascending: false }).limit(200)).catch(() => []),
      S.sb.from('v_item_cost').select('*').eq('code', code).maybeSingle().then(r => r.data)]);
    if (!ms.length || !$('#ic-st', m.el)) return;
    $('#ic-st', m.el).innerHTML = `<h3 class="sec">📦 ${L('حركة الصنف', 'Item movement')} — ${L('الرصيد', 'On hand')} <b class="num">${fmt(c?.on_hand)}</b> — ${L('متوسط التكلفة', 'Avg cost')} <b class="num">${money(c?.avg_price)}</b></h3><div id="ic-mg"></div>`;
    grid($('#ic-mg', m.el), { rows: ms, footer: false, pageSize: 50, cols: [{ key: 'mv_date', label: L('التاريخ', 'Date') }, { key: 'voucher', label: L('السند', 'Voucher') }, { key: 'project_no', label: L('المشروع', 'Project') },
      { key: 'qty_in', label: L('وارد', 'In'), num: true }, { key: 'qty_out', label: L('منصرف', 'Out'), num: true }, { key: 'qty_ret', label: L('مرتجع', 'Ret'), num: true }, { key: 'price', label: L('السعر', 'Price'), num: true },
      { key: 'heat_no', label: 'Heat' }, { key: 'po_inv', label: 'PO' }, { key: 'supplier', label: L('المورد', 'Supplier') }] }); })().catch(() => {});
  $('#ic-ok', m.el)?.addEventListener('click', async () => { const v = k => $('#ic-' + k, m.el).value.trim(), n = k => v(k) === '' ? null : Number(v(k));
    const row = { name: v('name'), name_ar: v('name_ar') || null, category: v('category'), unit: v('unit') || null, barcode: v('barcode') || null, sale_price: n('sale_price'), purchase_price: n('purchase_price'), vat: Number(v('vat')),
      mat_code: v('mat_code') || null, income_account_id: n('income_account_id'), expense_account_id: n('expense_account_id'), type: v('type') || null, grade: v('grade') || null, thk: n('thk'), size: v('size') || null, length: n('length'), unit_wt: n('unit_wt'),
      note: v('note') || null, active: $('#ic-active', m.el).checked };
    if (!row.name) return toast(L('اسم الصنف مطلوب', 'The item name is required'), true);
    if (!i && v('code')) row.code = v('code');
    const { data, error } = i ? await S.sb.from('items').update(row).eq('id', i.id).select().single() : await S.sb.from('items').insert({ ...row, created_by_name: myName() }).select().single(); if (error) return fail(error);
    m.close(); toast('✔ ' + data.code); ITEMS = null; if (S.page === 'items' || S.page === 'acc_items') go(S.page); });
}
// pick an item for an invoice line
function pickItem(sale) {
  return new Promise(async res => { const its = (await itemsLoad()).filter(i => i.active !== false); let done = false;
    const m = modal({ wide: true, title: L('اختار صنف من الكتالوج', 'Pick an item from the catalog'), body: `<input type="search" id="pi-q" placeholder="${L('ابحث بالكود أو الاسم', 'Search by code or name')}" style="width:100%"><div id="pi-g" style="margin-top:8px"></div>`, onClose: () => { if (!done) res(null); } });
    const g = grid($('#pi-g', m.el), { rows: [], footer: false, pageSize: 50, onRow: i => { done = true; m.close(); res(i); }, cols: [{ key: 'code', label: L('الكود', 'Code'), f: i => `<b class="ltr">${esc(i.code)}</b>` },
      { key: 'name', label: L('الصنف', 'Item') }, { key: 'unit', label: L('الوحدة', 'Unit') }, { key: 'p', label: L('السعر', 'Price'), num: true, v: i => nz(sale ? i.sale_price : i.purchase_price) }] });
    const f = () => { const q = $('#pi-q', m.el).value.trim().toLowerCase(); g.set(its.filter(i => !q || [i.code, i.name, i.name_ar, i.barcode].some(x => String(x || '').toLowerCase().includes(q))).slice(0, 500)); };
    $('#pi-q', m.el).oninput = f; f(); setTimeout(() => $('#pi-q', m.el)?.focus(), 50); });
}
// heat number traceability: where did a heat go (receipt → projects), and which remnants carry it
async function heatTrace() {
  const h = await prompt2('Heat No.', ''); if (!h) return;
  const [ms, rs] = await Promise.all([fetchAll(() => S.sb.from('movements').select('mv_date,voucher,project_no,code,descr,qty_in,qty_out,po_inv,supplier,mtc_path,heat_no').ilike('heat_no', `%${h.trim()}%`).order('mv_date')).catch(() => []),
    fetchAll(() => S.sb.from('remnants').select('code,kind,thk,width_mm,length_mm,status,used_project,heat_no').ilike('heat_no', `%${h.trim()}%`)).catch(() => [])]);
  const codes = [...new Set(ms.filter(x => nz(x.qty_in) > 0).map(x => x.code))];
  const outs = codes.length ? await fetchAll(() => S.sb.from('movements').select('mv_date,voucher,project_no,code,qty_out').in('code', codes).gt('qty_out', 0).order('mv_date')).catch(() => []) : [];
  const m = modal({ wide: true, title: `🔥 Heat ${h}`, body: `<h3 class="sec">${L('الاستلام', 'Receipt')}</h3><div id="ht-a"></div><h3 class="sec">${L('اتصرف لـ (نفس الكود)', 'Issued to (same code)')}</h3><div id="ht-b"></div><h3 class="sec">♻ ${L('بواقي', 'Remnants')}</h3><div id="ht-c"></div>` });
  grid($('#ht-a', m.el), { rows: ms, footer: false, cols: [{ key: 'mv_date', label: L('التاريخ', 'Date') }, { key: 'code', label: L('الكود', 'Code') }, { key: 'descr', label: L('الوصف', 'Description') }, { key: 'qty_in', label: L('وارد', 'In'), num: true },
    { key: 'po_inv', label: 'PO' }, { key: 'supplier', label: L('المورد', 'Supplier') }, { key: 'heat_no', label: 'Heat' }, { key: 'mtc', label: 'MTC', f: x => x.mtc_path ? `<span class="link" data-mtc="${esc(x.mtc_path)}">📜</span>` : '' }] });
  grid($('#ht-b', m.el), { rows: outs, footer: false, cols: [{ key: 'mv_date', label: L('التاريخ', 'Date') }, { key: 'project_no', label: L('المشروع', 'Project'), f: x => `<span class="ltr">${esc(x.project_no)}</span> ${esc(pname(x.project_no))}` }, { key: 'code', label: L('الكود', 'Code') }, { key: 'qty_out', label: L('منصرف', 'Out'), num: true }] });
  grid($('#ht-c', m.el), { rows: rs, footer: false, cols: [{ key: 'code', label: L('الكود', 'Code') }, { key: 'kind', label: L('النوع', 'Kind') }, { key: 'status', label: L('الحالة', 'Status') }, { key: 'used_project', label: L('اتستخدم في', 'Used in') }] });
  $$('[data-mtc]', m.el).forEach(a => a.onclick = () => downloadPath(a.dataset.mtc));
}

// ---------- supplier offers comparison on a purchase request ----------
async function offersModal(pr, lines) {
  await reloadSuppliers();
  const load = () => fetchAll(() => S.sb.from('supplier_offers').select('*').eq('pr_id', pr.id).order('id'));
  let offs = await load();
  const m = modal({ wide: true, title: `📊 ${L('مقارنة عروض الموردين', 'Supplier offers comparison')} — ${pr.pr_no}`, body: `<div id="of-t"></div>`,
    foot: `<button class="btn ghost" id="of-add">+ ${L('عرض مورد', 'Supplier offer')}</button>` });
  const draw = () => {
    const pr1 = (o, l) => { const x = (o.lines || []).find(y => y.pr_line_id === l.id); return x && x.price !== '' && x.price != null ? Number(x.price) : null; };
    const qty = l => Math.max(0, nz(l.ordered) - nz(l.store_qty)), tot = o => lines.reduce((a, l) => a + (pr1(o, l) ?? 0) * qty(l), 0);
    const best = l => { const ps = offs.map(o => pr1(o, l)).filter(p => p != null && p > 0); return ps.length ? Math.min(...ps) : null; };
    const minTot = offs.length ? Math.min(...offs.map(tot).filter(t => t > 0)) : 0;
    $('#of-t', m.el).innerHTML = offs.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>#</th><th>${L('البند', 'Line')}</th><th>${L('الكمية', 'Qty')}</th>
      ${offs.map(o => `<th>${esc(o.supplier_name || '')}<div class="muted" style="font-weight:normal">${esc(o.offer_no || '')} ${o.delivery_days ? '— ' + o.delivery_days + L(' يوم', ' days') : ''}</div>${o.selected ? '<span class="pill in">✔</span>' : ''}</th>`).join('')}</tr></thead><tbody>
      ${lines.map((l, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(l.descr || l.code || '')}</td><td class="num">${fmt(qty(l))} ${esc(l.unit || '')}</td>
        ${offs.map(o => { const p = pr1(o, l), b = best(l); return `<td class="num" style="${p != null && b != null && Math.abs(p - b) < 1e-9 ? 'background:#dcfce7;font-weight:bold' : ''}">${p != null ? money(p) : '—'}</td>`; }).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="3">${L('الإجمالي', 'Total')}</td>${offs.map(o => `<td class="num" style="${tot(o) === minTot ? 'color:#15803d' : ''}">${money(tot(o))}${o.vat_incl ? ' <span class="muted">' + L('شامل', 'incl.') + '</span>' : ''}</td>`).join('')}</tr>
      <tr><td colspan="3">${L('الدفع / الصلاحية', 'Payment / validity')}</td>${offs.map(o => `<td>${esc(o.payment_terms || '')}${o.validity ? '<br>' + esc(o.validity) : ''}</td>`).join('')}</tr>
      <tr><td colspan="3"></td>${offs.map(o => `<td>${o.file_path ? `<span class="link" data-of-f="${o.id}">📎</span> ` : ''}<span class="link" data-of-e="${o.id}">✎</span> <button class="btn green sm" data-of-w="${o.id}">🏆 ${L('اختار', 'Choose')}</button></td>`).join('')}</tr></tfoot></table></div>
      <p class="muted">${L('الأخضر = أقل سعر في البند. "اختار" بيحط أسعار المورد في قائمة الأسعار ويفتح أمر الشراء بيها.', 'Green = lowest price on the line. "Choose" puts the supplier prices on the price list and opens the PO with them.')}</p>`
      : `<div class="empty">${L('لسه مفيش عروض — دوس "+ عرض مورد"', 'No offers yet — click "+ Supplier offer"')}</div>`;
    $$('[data-of-f]', m.el).forEach(a => a.onclick = () => downloadPath(offs.find(o => o.id === Number(a.dataset.ofF)).file_path));
    $$('[data-of-e]', m.el).forEach(a => a.onclick = () => offerForm(offs.find(o => o.id === Number(a.dataset.ofE))));
    $$('[data-of-w]', m.el).forEach(b => b.onclick = async () => { const o = offs.find(x => x.id === Number(b.dataset.ofW));
      try { const pl = lines.map(l => ({ l, p: pr1(o, l) })).filter(x => x.l.code && x.p != null);
        for (const x of pl) { await S.sb.from('price_list').delete().eq('code', x.l.code).eq('supplier_id', o.supplier_id);
          const { error: pe } = await S.sb.from('price_list').insert({ code: x.l.code, supplier_id: o.supplier_id, descr: x.l.descr, unit: x.l.unit, price: x.p, source: 'offer ' + (o.offer_no || o.id), updated_at: new Date().toISOString() }); if (pe) console.warn(pe); }
        await S.sb.from('supplier_offers').update({ selected: false }).eq('pr_id', pr.id); await S.sb.from('supplier_offers').update({ selected: true }).eq('id', o.id);
        m.close(); await prToPo(pr, lines); const s = $('#tp-s'); if (s && o.supplier_id) { s.value = String(o.supplier_id); s.dispatchEvent(new Event('change')); } } catch (e) { fail(e); } });
  };
  const offerForm = o => { const f = modal({ wide: true, title: o ? `${o.supplier_name} — ${o.offer_no || ''}` : L('عرض مورد جديد', 'New supplier offer'), body: `<div class="form-grid">
      <div class="field span2"><label>${L('المورد', 'Supplier')} *</label><select id="so-s">${supplierOptions(o?.supplier_id || '')}</select></div>
      <div class="field"><label>${L('رقم العرض', 'Offer no.')}</label><input id="so-n" value="${esc(o?.offer_no || '')}"></div><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="so-d" value="${esc(o?.offer_date || today())}"></div>
      <div class="field"><label>${L('مدة التوريد (يوم)', 'Delivery (days)')}</label><input type="number" id="so-dd" value="${esc(o?.delivery_days ?? '')}"></div><div class="field"><label>${L('شروط الدفع', 'Payment terms')}</label><input id="so-pt" value="${esc(o?.payment_terms || '')}"></div>
      <div class="field"><label>${L('صلاحية العرض', 'Validity')}</label><input id="so-v" value="${esc(o?.validity || '')}"></div><div class="field"><label class="chk"><input type="checkbox" id="so-vat" ${o?.vat_incl ? 'checked' : ''}> ${L('الأسعار شامل الضريبة', 'Prices incl. VAT')}</label></div>
      <div class="field span2"><label>📎 ${L('ملف العرض', 'Offer file')}</label><input type="file" id="so-f"></div></div>
      <table class="lines"><thead><tr><th>${L('البند', 'Line')}</th><th>${L('الكمية', 'Qty')}</th><th style="width:130px">${L('سعر الوحدة', 'Unit price')}</th><th>${L('ملاحظة', 'Note')}</th></tr></thead><tbody>
      ${lines.map(l => { const x = (o?.lines || []).find(y => y.pr_line_id === l.id) || {}; return `<tr><td class="ltr">${esc(l.descr || l.code || '')}</td><td class="num">${fmt(Math.max(0, nz(l.ordered) - nz(l.store_qty)))} ${esc(l.unit || '')}</td>
        <td><input type="number" step="any" data-sp="${l.id}" value="${esc(x.price ?? '')}"></td><td><input data-sn="${l.id}" value="${esc(x.note || '')}"></td></tr>`; }).join('')}</tbody></table>`,
      foot: `${o ? `<button class="btn red" id="so-del">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="so-ok">${L('حفظ', 'Save')}</button>` });
    $('#so-ok', f.el).onclick = async () => { const sid = Number($('#so-s', f.el).value) || null; if (!sid) return toast(L('اختار المورد', 'Choose the supplier'), true);
      const ls = lines.map(l => ({ pr_line_id: l.id, price: $(`[data-sp="${l.id}"]`, f.el).value === '' ? null : Number($(`[data-sp="${l.id}"]`, f.el).value), note: $(`[data-sn="${l.id}"]`, f.el).value.trim() || null }));
      const file = $('#so-f', f.el).files[0]; let path = o?.file_path || null; if (file) path = (await attachFiles(pr.project_no || 'PROC', 'procurement', [file], { kind: 'offer' }))[0];
      const row = { pr_id: pr.id, supplier_id: sid, supplier_name: (S.suppliers || []).find(s => s.id === sid)?.name || null, offer_no: $('#so-n', f.el).value.trim() || null, offer_date: $('#so-d', f.el).value || null,
        delivery_days: Number($('#so-dd', f.el).value) || null, payment_terms: $('#so-pt', f.el).value.trim() || null, validity: $('#so-v', f.el).value.trim() || null, vat_incl: $('#so-vat', f.el).checked, file_path: path, lines: ls,
        total: lines.reduce((a, l) => a + nz(ls.find(x => x.pr_line_id === l.id)?.price) * Math.max(0, nz(l.ordered) - nz(l.store_qty)), 0), by_name: myName() };
      const { error } = o ? await S.sb.from('supplier_offers').update(row).eq('id', o.id) : await S.sb.from('supplier_offers').insert(row); if (error) return fail(error); f.close(); offs = await load(); draw(); };
    $('#so-del', f.el)?.addEventListener('click', async () => { if (!(await confirmBox(L('تمسح العرض؟', 'Delete the offer?')))) return; await S.sb.from('supplier_offers').delete().eq('id', o.id); f.close(); offs = await load(); draw(); });
  };
  $('#of-add', m.el).onclick = () => offerForm(null);
  draw();
}

// ---------- three-way match before approving a supplier invoice ----------
async function poMatchCheck(poId, amount) {
  try { const { data } = await S.sb.rpc('po_match', { p_po: poId }); const x = (data || [])[0]; if (!x) return true;
    const after = nz(x.invoiced) + nz(amount), rec = nz(x.received), ord = nz(x.ordered), msgs = [];
    if (rec > 0 && after > rec * 1.01 + 1) msgs.push(`${L('الفواتير هتبقى أكبر من قيمة اللي اتستلم فعلاً', 'Invoices would exceed the value actually received')}: ${money(after)} > ${money(rec)}`);
    if (rec === 0) msgs.push(L('مفيش استلام متسجل على أمر الشراء ده لسه', 'Nothing is recorded as received on this PO yet'));
    if (ord > 0 && after > ord * 1.01 + 1) msgs.push(`${L('الفواتير أكبر من قيمة أمر الشراء', 'Invoices exceed the PO value')}: ${money(after)} > ${money(ord)}`);
    if (!msgs.length) return true;
    return await confirmBox(`⚠ ${L('مطابقة أمر الشراء / الاستلام / الفاتورة', 'PO / receipt / invoice match')}\n${msgs.join('\n')}\n\n${L('أمر الشراء', 'PO')}: ${money(ord)} — ${L('المستلم', 'Received')}: ${money(rec)} — ${L('المعتمد قبل كده', 'Approved before')}: ${money(x.invoiced)}\n${L('تعتمد برضه؟', 'Approve anyway?')}`);
  } catch (e) { console.warn(e); return true; }
}

PAGES.acc_items = { t: 'كتالوج الأصناف', ico: '📇', r: () => pageItems(), g: 'acc' };
PAGES.items = { t: 'كتالوج الأصناف', ico: '📇', r: () => pageItems(), g: 'store' };
Object.assign(EN, { 'كتالوج الأصناف': 'Items catalog' });
