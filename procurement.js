/* RAFCO ERP — Procurement: dashboard, purchase orders, suppliers, receiving into store */
'use strict';

const PO_ST = { draft: 'مسودة — للاعتماد', approved: 'معتمد', sent: 'مُرسل للمورد', partial: 'استلام جزئي', received: 'تم الاستلام', closed: 'مغلق', cancelled: 'ملغي' };
const PO_CLS = { draft: 'ret', approved: 'in', sent: 'in', partial: 'ret', received: 'gray', closed: 'gray', cancelled: 'out' };
const PO_UNITS = ['pcs', 'kg', 't', 'm', 'm2', 'LS', 'set', 'roll'];
const poPill = s => `<span class="pill ${PO_CLS[s] || 'gray'}">${esc(PO_ST[s] || s)}</span>`;
const m2 = v => (v === null || v === undefined || v === '') ? '' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reloadSuppliers = async () => { S.suppliers = await fetchAll(() => S.sb.from('suppliers').select('*').order('name')); };
const supplierOptions = sel => '<option value=""></option>' + (S.suppliers || []).map(s => `<option value="${s.id}" ${String(s.id) === String(sel) ? 'selected' : ''}>${esc(s.name)}</option>`).join('');

Object.assign(PAGES, {
  pdash: { t: 'لوحة المشتريات', ico: '◔', r: () => pageProcDash(), g: 'proc' },
  pos: { t: 'أوامر الشراء', ico: '✉', r: () => pagePOs(), g: 'proc' },
  suppliers: { t: 'الموردين', ico: '☺', r: () => pageSuppliers(), g: 'proc' }
});
// menu order inside Procurement: dashboard, PR, POs, suppliers
{ const pr = PAGES.pr; delete PAGES.pr; const pos = PAGES.pos, sup = PAGES.suppliers; delete PAGES.pos; delete PAGES.suppliers; Object.assign(PAGES, { pr, pos, suppliers: sup }); }

// ======================================================================
//  Dashboard
// ======================================================================
async function pageProcDash() {
  const [pos, prs] = await Promise.all([fetchAll(() => S.sb.from('v_pos').select('*').order('id', { ascending: false })), fetchAll(() => S.sb.from('v_pr_status').select('remain,closed,project_no,pr_no'))]);
  const mon = today().slice(0, 7);
  const toApprove = pos.filter(p => p.status === 'draft');
  const waiting = pos.filter(p => ['approved', 'sent', 'partial'].includes(p.delivery_status));
  const spend = pos.filter(p => !['draft', 'cancelled'].includes(p.status) && String(p.po_date).startsWith(mon)).reduce((a, p) => a + nz(p.total), 0);
  const bySup = {}; pos.filter(p => !['draft', 'cancelled'].includes(p.status)).forEach(p => { const k = p.supplier_name || '—'; const s = bySup[k] = bySup[k] || { supplier: k, n: 0, total: 0, wt: 0 }; s.n++; s.total += nz(p.total); s.wt += nz(p.weight_kg) / 1000; });
  $('#page').innerHTML = `<div class="page-head"><h1>لوحة المشتريات</h1><div class="grow"></div>${can.proc() ? '<button class="btn green" id="pd-new">+ أمر شراء جديد</button>' : ''}</div>
    <div class="kpis">
      <div class="kpi"><div class="v neg">${toApprove.length}</div><div class="l">أوامر شراء للاعتماد</div></div>
      <div class="kpi"><div class="v">${waiting.length}</div><div class="l">في انتظار التوريد</div></div>
      <div class="kpi"><div class="v">${fmt(spend, 0)}</div><div class="l">مشتريات الشهر SAR</div></div>
      <div class="kpi"><div class="v">${prs.filter(r => nz(r.remain) > 0).length}</div><div class="l">أصناف PR مفتوحة</div></div>
    </div>
    <h3 class="sec">للاعتماد وفي انتظار التوريد</h3><div id="pd-open"></div>
    <h3 class="sec">حسب المورد</h3><div id="pd-sup"></div>`;
  grid($('#pd-open'), { cols: poCols(), rows: toApprove.concat(waiting), onRow: p => openPo(p.id), footer: false });
  grid($('#pd-sup'), { cols: [{ key: 'supplier', label: 'المورد' }, { key: 'n', label: 'أوامر الشراء (عدد)', num: true, sum: true }, { key: 'wt', label: 'الوزن t', num: true, sum: true }, { key: 'total', label: 'قيمة المشتريات', num: true, sum: true }],
    rows: Object.values(bySup), sortKey: 'total', sortDesc: true });
  if (can.proc()) $('#pd-new').onclick = () => editPo(null);
}

// ======================================================================
//  Purchase orders list
// ======================================================================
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

// ======================================================================
//  PO page
// ======================================================================
async function openPo(id) {
  S.page = 'pos'; buildNav();
  await reloadSuppliers();
  const [{ data: p, error }, lines] = await Promise.all([S.sb.from('v_pos').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', id).order('sort').order('id'))]);
  if (error) return fail(error);
  const st = p.status, ds = p.delivery_status;
  const btn = (id, cls, t, show) => show ? `<button class="btn ${cls}" id="${id}">${t}</button>` : '';
  $('#page').innerHTML = `<div class="page-head"><span class="link" id="pw-back">→ أوامر الشراء</span>
      <h1 class="ltr">${esc(p.po_no)}</h1><span>${poPill(ds)}</span><div class="grow"></div>
      ${btn('pw-edit', 'ghost', 'تعديل', st === 'draft' && can.proc())}
      ${btn('pw-appr', 'green', 'اعتماد', st === 'draft' && can.admin())}
      ${btn('pw-sent', 'ghost', 'تم الإرسال للمورد', st === 'approved' && can.proc())}
      ${btn('pw-rec', 'green', 'استلام في المخزن', ['approved', 'sent'].includes(st) && ds !== 'received' && can.receive())}
      ${btn('pw-pdf', '', 'حفظ PDF', true)}
      ${btn('pw-close', 'ghost', 'إغلاق', ['approved', 'sent'].includes(st) && ds !== 'received' && can.proc())}
      ${btn('pw-cancel', 'red', 'إلغاء أمر الشراء', ['draft', 'approved', 'sent'].includes(st) && !nz(p.received_qty) && can.admin())}
    </div>
    <div class="kpis">
      <div class="kpi"><div class="v" style="font-size:16px">${esc(p.supplier_name || '—')}</div><div class="l">المورد</div></div>
      <div class="kpi"><div class="v" style="font-size:16px"><span class="ltr">${esc(p.project_no || '')}</span> ${esc(p.project_name || '')}</div><div class="l">المشروع</div></div>
      <div class="kpi"><div class="v">${fmt(nz(p.weight_kg) / 1000, 2)} t</div><div class="l">إجمالي الوزن</div></div>
      <div class="kpi"><div class="v">${m2(p.total)}</div><div class="l">الإجمالي SAR</div></div>
      <div class="kpi"><div class="v">${nz(p.ordered_qty) ? Math.round(nz(p.received_qty) * 100 / nz(p.ordered_qty)) : 0}%</div><div class="l">نسبة الاستلام</div></div>
    </div>
    <div class="muted" style="margin-bottom:10px">التاريخ: <span class="ltr">${esc(p.po_date)}</span> — PR: ${esc(p.pr_no || '—')} — مطلوب في: <span class="ltr">${esc(p.required_date || '—')}</span> — الدفع: ${esc(p.payment_terms || '—')} — التسليم: ${esc(p.delivery_place || '—')}
      ${p.approved_at ? ' — اعتُمد: <span class="ltr">' + esc(p.approved_at.slice(0, 10)) + '</span>' : ''}${p.notes ? '<br>' + esc(p.notes) : ''}</div>
    <div class="tabs"><a data-t="lines" class="active">الأصناف</a><a data-t="rec">الاستلامات</a></div><div id="pw-body"></div>`;
  $('#pw-back').onclick = () => go('pos');
  const lineCols = [{ key: 'code', label: 'الكود', f: l => `<span class="ltr">${esc(l.code || '')}</span>` }, { key: 'descr', label: 'الوصف', f: l => `<span class="ltr">${esc(l.descr || '')}</span>` },
    { key: 'unit', label: 'الوحدة' }, { key: 'qty', label: 'الكمية', num: true, sum: true }, { key: 'received', label: 'المستلم', num: true, sum: true },
    { key: 'rem', label: 'المتبقي', num: true, sum: true, v: l => Math.max(0, nz(l.qty) - nz(l.received)), f: l => `<b class="num ${nz(l.qty) - nz(l.received) > 0 ? 'neg' : 'pos'}">${fmt(Math.max(0, nz(l.qty) - nz(l.received)))}</b>` },
    { key: 'unit_wt', label: 'وزن القطعة kg', num: true }, { key: 'unit_price', label: 'سعر الوحدة', num: true, f: l => `<span class="num">${m2(l.unit_price)}</span>` },
    { key: 'amount', label: 'الإجمالي', num: true, sum: true, f: l => `<span class="num">${m2(l.amount)}</span>` }];
  const show = async t => {
    $$('.tabs a').forEach(a => a.classList.toggle('active', a.dataset.t === t));
    if (t === 'lines') grid($('#pw-body'), { cols: lineCols, rows: lines, footer: true });
    else {
      const ids = lines.map(l => l.id);
      const rec = ids.length ? await fetchAll(() => S.sb.from('v_movements').select('*').in('po_line_id', ids).order('id')) : [];
      grid($('#pw-body'), { cols: [MOVE_COLS[0], MOVE_COLS[5], MOVE_COLS[6], MOVE_COLS[7], { key: 'dn', label: 'DN' }, { key: 'created_by_email', label: 'أدخلها' }], rows: rec, footer: true });
    }
  };
  $$('.tabs a').forEach(a => a.onclick = () => show(a.dataset.t));
  show('lines');
  const upd = async (patch, msg) => { const { error } = await S.sb.from('purchase_orders').update(patch).eq('id', id); if (error) return fail(error); toast(msg); openPo(id); };
  const on = (bid, f) => { const b = $('#' + bid); if (b) b.onclick = f; };
  on('pw-edit', () => editPo(p, lines));
  on('pw-appr', () => upd({ status: 'approved' }, 'تم اعتماد أمر الشراء'));
  on('pw-sent', () => upd({ status: 'sent' }, 'تم'));
  on('pw-close', async () => { if (await confirmBox('إغلاق أمر الشراء؟ (الكميات المتبقية مش هتتورد)')) upd({ status: 'closed' }, 'تم الإغلاق'); });
  on('pw-cancel', async () => { if (await confirmBox('إلغاء أمر الشراء؟')) upd({ status: 'cancelled' }, 'تم الإلغاء'); });
  on('pw-pdf', () => poPdf(p, lines));
  on('pw-rec', () => receivePo(p, lines));
}

// ---------- create / edit (draft) ----------
async function editPo(p, lines = []) {
  await reloadSuppliers();
  const h = p || { po_date: today(), vat_pct: 15, discount: 0, delivery_place: 'RAFCO Factory – Dammam', payment_terms: '' };
  const m = modal({ wide: true, title: p ? `تعديل ${p.po_no}` : 'أمر شراء جديد',
    body: `<div class="form-grid">
        <div class="field span2"><label>المورد *</label><div style="display:flex;gap:6px"><select id="o-sup" style="flex:1">${supplierOptions(h.supplier_id)}</select><button class="btn ghost sm" type="button" id="o-newsup">+ مورد</button></div></div>
        <div class="field span2"><label>المشروع *</label><select id="o-proj">${projOptions(h.project_no || '', false)}</select></div>
        <div class="field"><label>رقم PR</label><input id="o-pr" value="${esc(h.pr_no || '')}"></div>
        <div class="field"><label>تاريخ أمر الشراء</label><input type="date" id="o-date" value="${esc(h.po_date || today())}"></div>
        <div class="field"><label>تاريخ الاستلام المطلوب</label><input type="date" id="o-req" value="${esc(h.required_date || '')}"></div>
        <div class="field"><label>الديو (شروط الدفع) *</label><select id="o-term"><option value=""></option>${Object.entries(typeof PAY_TERMS !== 'undefined' ? PAY_TERMS : {}).map(([k, [t]]) => `<option value="${k}" ${h.payment_term === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="field"><label>تفاصيل الدفع</label><input id="o-pay" list="dl-opay" value="${esc(h.payment_terms || '')}"></div>
        <div class="field"><label>مكان التسليم</label><input id="o-place" value="${esc(h.delivery_place || '')}"></div>
        <div class="field"><label>شروط التوريد</label><input id="o-dterms" value="${esc(h.delivery_terms || '')}"></div>
        <div class="field span2"><label>ملاحظات</label><input id="o-notes" value="${esc(h.notes || '')}"></div>
        <div class="field"><label>خصم SAR</label><input id="o-disc" class="ltr" value="${esc(h.discount ?? 0)}"></div>
        <div class="field"><label>الضريبة %</label><input id="o-vat" class="ltr" value="${esc(h.vat_pct ?? 15)}"></div>
      </div>${datalist('dl-opay', ['Cash', '100% advance', '50% advance, 50% on delivery', 'Credit 30 days', 'Credit 60 days'])}${datalist('dl-gr3', S.lookups.grade || [])}
      <table class="lines"><thead><tr><th style="width:130px">النوع</th><th style="width:80px">الرتبة</th><th style="width:66px">السمك</th><th style="width:90px">المقاس</th><th style="width:66px">الطول</th>
        <th>الكود والوصف</th><th style="width:70px">الوحدة</th><th style="width:76px">الكمية</th><th style="width:90px">وزن القطعة kg</th><th style="width:96px">سعر الوحدة</th><th style="width:110px">الإجمالي</th><th style="width:22px"></th></tr></thead>
        <tbody id="o-lines"></tbody></table>
      <div style="margin-top:10px;display:flex;gap:8px;align-items:center"><button class="btn ghost sm" id="o-add">+ سطر</button><button class="btn ghost sm" id="o-frompr">تحميل من PR</button>
        <div class="grow"></div><b id="o-total" class="num"></b></div>
      <div class="muted" style="font-size:12px;margin-top:6px">للحديد: الكمية بالقطعة (pcs) علشان الاستلام يدخل المخزن صح. الأصناف التانية (مستهلكات…) اختار النوع واكتب الوصف في خانة المقاس.</div>`,
    foot: `<button class="btn green" id="o-save">حفظ (مسودة)</button>` });
  const tb = $('#o-lines', m.el);
  function total() {
    const sub = $$('tr', tb).reduce((a, tr) => a + nz($('[data-f="qty"]', tr).value) * nz($('[data-f="unit_price"]', tr).value), 0) - nz($('#o-disc', m.el).value);
    $('#o-total', m.el).textContent = `الإجمالي قبل الضريبة: ${m2(sub)} — شامل الضريبة: ${m2(sub * (1 + nz($('#o-vat', m.el).value) / 100))} SAR`;
  }
  function add(l = {}) {
    const tr = document.createElement('tr');
    tr._pr = l.pr_line_id || null; tr._code = l.code || null; tr._wtManual = l.unit_wt != null && Math.abs(nz(l.unit_wt) - nz(Calc.unitWeight(l, S.sections))) > 1e-6;
    tr.innerHTML = `<td><select data-f="type">${typeOptions(l.type || 'Plate / Sheet', false)}</select></td><td><input data-f="grade" list="dl-gr3" value="${esc(l.grade || '')}"></td>
      <td><input data-f="thk" class="ltr" value="${esc(l.thk ?? '')}"></td><td><input data-f="size" class="ltr" value="${esc(l.size ?? '')}"></td><td><input data-f="length" class="ltr" value="${esc(l.length ?? '')}"></td>
      <td class="auto"><div class="ltr" data-o="code"></div><div class="ltr" data-o="descr"></div></td>
      <td><select data-f="unit">${PO_UNITS.map(u => `<option ${u === (l.unit || 'pcs') ? 'selected' : ''}>${u}</option>`).join('')}</select></td>
      <td><input data-f="qty" class="ltr" value="${esc(l.qty ?? '')}"></td><td><input data-f="unit_wt" class="ltr" value="${esc(l.unit_wt != null ? +Number(l.unit_wt).toFixed(4) : '')}"></td>
      <td><input data-f="unit_price" class="ltr" value="${esc(l.unit_price ?? '')}"></td><td class="num" data-o="amt"></td><td><span class="del-line">✕</span></td>`;
    const v = f => $(`[data-f="${f}"]`, tr).value.trim();
    const upd = (ch) => {
      const it = { type: v('type'), grade: v('grade'), thk: v('thk'), size: v('size'), length: v('length') };
      if (['type', 'grade', 'thk', 'size', 'length'].includes(ch)) { tr._code = null; tr._pr = ch ? tr._pr : tr._pr; }
      if (ch === 'unit_wt') tr._wtManual = v('unit_wt') !== '';
      if (!tr._wtManual) { const w = Calc.unitWeight(it, S.sections); $('[data-f="unit_wt"]', tr).value = w == null ? '' : +w.toFixed(4); }
      $('[data-o="code"]', tr).textContent = tr._code || Calc.materialCode(it); $('[data-o="descr"]', tr).textContent = Calc.description(it);
      $('[data-o="amt"]', tr).textContent = m2(nz(v('qty')) * nz(v('unit_price'))); total();
    };
    $$('input,select', tr).forEach(i => i.addEventListener('input', () => upd(i.dataset.f)));
    $('.del-line', tr).onclick = () => { tr.remove(); total(); };
    tb.appendChild(tr); upd(); return tr;
  }
  (lines.length ? lines : [{}]).forEach(l => add(l));
  ['o-disc', 'o-vat'].forEach(i => $('#' + i, m.el).oninput = total);
  $('#o-newsup', m.el).onclick = () => editSupplier(null, async s => { await reloadSuppliers(); $('#o-sup', m.el).innerHTML = supplierOptions(s.id); });
  $('#o-add', m.el).onclick = () => { const last = $$('tr', tb).pop(); const tr = add(last ? { type: $('[data-f="type"]', last).value, grade: $('[data-f="grade"]', last).value } : {}); $('[data-f="thk"]', tr).focus(); };
  $('#o-frompr', m.el).onclick = async () => {
    const pj = $('#o-proj', m.el).value, pr = $('#o-pr', m.el).value.trim();
    if (!pj || !pr) return toast('اختر المشروع واكتب رقم PR', true);
    const { data, error } = await S.sb.from('v_pr_status').select('*').eq('project_no', pj).eq('pr_no', pr).order('id'); if (error) return fail(error);
    const open = data.filter(r => nz(r.remain) > 0);
    if (!open.length) return toast('لا توجد أصناف متبقية في هذا الـ PR', true);
    $$('tr', tb).forEach(tr => { if (!$$('input', tr).some(i => i.value.trim() && i.dataset.f !== 'unit_wt')) tr.remove(); });
    open.forEach(r => add({ ...r, pr_line_id: r.id, qty: nz(r.remain), unit: 'pcs', unit_price: r.price ?? '' }));
    toast(`تم تحميل ${open.length} صنف من PR ${pr}`);
  };
  $('#o-save', m.el).onclick = async () => {
    const head = { supplier_id: Number($('#o-sup', m.el).value) || null, project_no: $('#o-proj', m.el).value || null, pr_no: $('#o-pr', m.el).value.trim() || null,
      po_date: $('#o-date', m.el).value || today(), required_date: $('#o-req', m.el).value || null, payment_terms: $('#o-pay', m.el).value.trim() || (PAY_TERMS[$('#o-term', m.el).value] || [])[0] || null, payment_term: $('#o-term', m.el).value || null, due_days: (PAY_TERMS[$('#o-term', m.el).value] || [])[1] ?? null,
      delivery_place: $('#o-place', m.el).value.trim() || null, delivery_terms: $('#o-dterms', m.el).value.trim() || null, notes: $('#o-notes', m.el).value.trim() || null,
      discount: nz($('#o-disc', m.el).value), vat_pct: nz($('#o-vat', m.el).value) };
    if (!head.supplier_id || !head.project_no || !head.payment_term || !head.delivery_place) return toast('المورد والمشروع والديو (شروط الدفع) ومكان التسليم مطلوبين', true);
    const nn = s => (s === '' ? null : Number(s));
    const rows = $$('tr', tb).map((tr, i) => {
      const v = f => $(`[data-f="${f}"]`, tr).value.trim();
      const it = { type: v('type'), grade: v('grade') || null, thk: nn(v('thk')), size: v('size') || null, length: nn(v('length')) };
      return { ...it, sort: i, pr_line_id: tr._pr, code: tr._code || Calc.materialCode(it), descr: Calc.description(it), unit: v('unit'), qty: nz(v('qty')), unit_price: nz(v('unit_price')),
        unit_wt: nn(v('unit_wt')), _bad: [v('thk'), v('length'), v('qty'), v('unit_price'), v('unit_wt')].some(x => x !== '' && isNaN(Number(x))) };
    }).filter(r => r.qty);
    if (!rows.length) return toast('أضف صنف واحد على الأقل بكمية', true);
    if (rows.some(r => r._bad)) return toast('يوجد رقم غير صحيح', true);
    $('#o-save', m.el).disabled = true;
    try {
      let id = p?.id;
      if (p) { const { error } = await S.sb.from('purchase_orders').update(head).eq('id', id); if (error) throw error; const { error: e2 } = await S.sb.from('po_lines').delete().eq('po_id', id); if (e2) throw e2; }
      else {
        const { data: no } = await S.sb.rpc('next_po_no');
        const { data, error } = await S.sb.from('purchase_orders').insert({ ...head, po_no: no, issued_by_name: S.profile.full_name || null }).select().single(); if (error) throw error; id = data.id;
      }
      const { error: e3 } = await S.sb.from('po_lines').insert(rows.map(({ _bad, ...r }) => ({ ...r, po_id: id }))); if (e3) throw e3;
      m.close(); toast('تم حفظ أمر الشراء — في انتظار اعتماد المدير'); openPo(id);
    } catch (e) { fail(e); $('#o-save', m.el).disabled = false; }
  };
}

// ---------- receiving into store ----------
function receivePo(p, lines) {
  const open = lines.filter(l => nz(l.qty) - nz(l.received) > 0);
  const m = modal({ wide: true, title: `استلام ${p.po_no} في المخزن`,
    body: `<div class="form-grid"><div class="field"><label>التاريخ</label><input type="date" id="r-date" value="${today()}"></div>
      <div class="field"><label>رقم DN / فاتورة المورد</label><input id="r-dn"></div><div class="field"><label>المخزن</label><input id="r-store" value="RAFCO ALJUBAIL"></div></div>
      <table class="lines"><thead><tr><th>الكود</th><th>الوصف</th><th>الكمية</th><th>المستلم سابقاً</th><th style="width:110px">كمية الاستلام</th></tr></thead><tbody>
      ${open.map((l, i) => `<tr><td class="ltr">${esc(l.code || '')}</td><td class="ltr">${esc(l.descr || '')}</td><td class="num">${fmt(l.qty)} ${esc(l.unit)}</td><td class="num">${fmt(l.received)}</td>
        <td><input data-i="${i}" class="ltr" value="${nz(l.qty) - nz(l.received)}"></td></tr>`).join('')}</tbody></table>
      <p class="muted">الاستلام بيعمل سند إضافة في حركة المخزن لكل صنف، مربوط بأمر الشراء والمشروع.</p>`,
    foot: `<button class="btn green" id="r-ok">تأكيد الاستلام</button>` });
  $('#r-ok', m.el).onclick = async () => {
    const sup = (S.suppliers || []).find(s => s.id === p.supplier_id);
    const rows = open.map((l, i) => ({ l, q: Number($(`[data-i="${i}"]`, m.el).value) })).filter(x => x.q > 0);
    if (rows.some(x => isNaN(x.q))) return toast('رقم غير صحيح', true);
    if (rows.some(x => x.q > nz(x.l.qty) - nz(x.l.received) + 1e-9) && !(await confirmBox('في كمية أكبر من المتبقي في أمر الشراء. تكمل؟'))) return;
    if (!rows.length) return toast('اكتب كمية الاستلام', true);
    const perPiece = l => l.unit === 'pcs' ? nz(l.unit_price) : l.unit === 'kg' ? nz(l.unit_price) * nz(l.unit_wt) : l.unit === 't' ? nz(l.unit_price) * nz(l.unit_wt) / 1000 : nz(l.unit_price);
    const ins = rows.map(({ l, q }) => ({ mv_date: $('#r-date', m.el).value || today(), voucher: 'اضافه', project_no: p.project_no, pr_no: p.pr_no, supplier: sup?.name || null,
      store: $('#r-store', m.el).value.trim() || null, dn: $('#r-dn', m.el).value.trim() || null, po_inv: p.po_no, po_line_id: l.id,
      type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: l.length, code: l.code, descr: l.descr, unit_wt: l.unit_wt, price: perPiece(l), qty_in: q, qty_out: 0, qty_ret: 0 }));
    const { error } = await S.sb.from('movements').insert(ins); if (error) return fail(error);
    m.close(); toast(`تم استلام ${ins.length} صنف في المخزن`); openPo(p.id);
  };
}

// ---------- PO PDF ----------
async function poPdf(p, lines) {
  await reloadSuppliers();
  const s = (S.suppliers || []).find(x => x.id === p.supplier_id) || {};
  const e = v => esc(v ?? '');
  const vat = nz(p.subtotal) * nz(p.vat_pct) / 100;
  $('#print-area').innerHTML = `<div class="quote">
    <div class="qh"><img src="logo.png"><div class="co"><b>RAFCO Factory Company For Metal Industries</b><br>Dammam, Kingdom of Saudi Arabia</div></div>
    <h2 style="text-align:center;color:#14213d;margin:6px 0">PURCHASE ORDER${p.status === 'draft' ? ' (DRAFT – NOT APPROVED)' : ''}</h2>
    <div class="qmeta"><div><b>Supplier:</b> ${e(s.name)}${s.address ? '<br>' + e(s.address) : ''}${s.vat_no ? '<br>VAT No.: ' + e(s.vat_no) : ''}${s.contact_person ? '<br><b>Attn:</b> ' + e(s.contact_person) : ''}${s.phone ? ' – ' + e(s.phone) : ''}</div>
      <div><b>PO No.:</b> ${e(p.po_no)}<br><b>Date:</b> ${e(p.po_date)}<br><b>Project:</b> ${e(p.project_no)} – ${e(p.project_name)}${p.pr_no ? '<br><b>PR No.:</b> ' + e(p.pr_no) : ''}${p.required_date ? '<br><b>Required by:</b> ' + e(p.required_date) : ''}</div></div>
    <table class="qt"><thead><tr><th>#</th><th>Code</th><th>Description</th><th>Qty</th><th>Unit</th><th>Unit Wt (kg)</th><th>Unit Price (SAR)</th><th>Amount (SAR)</th></tr></thead><tbody>
      ${lines.map((l, i) => `<tr><td>${i + 1}</td><td>${e(l.code)}</td><td>${e(l.descr)}</td><td class="r">${fmt(l.qty)}</td><td>${e(l.unit)}</td><td class="r">${fmt(l.unit_wt, 2)}</td><td class="r">${m2(l.unit_price)}</td><td class="r">${m2(l.amount)}</td></tr>`).join('')}
    </tbody><tfoot>
      ${nz(p.discount) ? `<tr><td colspan="7" class="r">Discount</td><td class="r">- ${m2(p.discount)}</td></tr>` : ''}
      <tr><td colspan="7" class="r">Total before VAT</td><td class="r">${m2(p.subtotal)}</td></tr>
      <tr><td colspan="7" class="r">VAT ${fmt(p.vat_pct)}%</td><td class="r">${m2(vat)}</td></tr>
      <tr class="tot"><td colspan="7" class="r">Grand Total (SAR)</td><td class="r">${m2(p.total)}</td></tr></tfoot></table>
    <h3>Terms</h3><table class="qt terms"><tbody>
      <tr><td class="lbl">Payment Terms</td><td>${e(p.payment_terms)}</td></tr>
      <tr><td class="lbl">Delivery Place</td><td>${e(p.delivery_place)}</td></tr>
      ${p.delivery_terms ? `<tr><td class="lbl">Delivery Terms</td><td>${e(p.delivery_terms)}</td></tr>` : ''}
      ${p.notes ? `<tr><td class="lbl">Notes</td><td>${e(p.notes)}</td></tr>` : ''}
      <tr><td class="lbl">General</td><td>Please quote the PO number on the delivery note and invoice. Material must comply with the specified grade and be supplied with mill certificates.</td></tr>
    </tbody></table>
    <div class="qmeta" style="margin-top:40px"><div>Prepared by: ____________________</div><div>Approved by: ${p.approved_at ? 'Eng. Amro Abdelmottalie – CEO' : '____________________'}</div></div>
  </div>`;
  document.body.classList.add('printing-quote');
  try { const r = await window.desktop.pdf(`RAFCO_PO_${p.po_no}_${String(s.name || '').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_').slice(0, 40)}.pdf`); if (r) toast('تم حفظ PDF'); }
  finally { document.body.classList.remove('printing-quote'); }
}

// ======================================================================
//  Suppliers
// ======================================================================
const SUP_FIELDS = [['name', 'اسم المورد (English) *'], ['name_ar', 'اسم المورد بالعربي'], ['category', 'التصنيف (حديد، بويات، مسامير…)'], ['vat_no', 'الرقم الضريبي'], ['cr_no', 'السجل التجاري'],
  ['city', 'المدينة'], ['address', 'العنوان'], ['contact_person', 'الشخص المسؤول'], ['phone', 'الجوال'], ['email', 'الإيميل'], ['payment_terms', 'شروط الدفع'], ['notes', 'ملاحظات']];
async function pageSuppliers() {
  await reloadSuppliers();
  const pos = await fetchAll(() => S.sb.from('v_pos').select('supplier_id,status,total'));
  const st = {}; pos.filter(p => !['draft', 'cancelled'].includes(p.status)).forEach(p => { const s = st[p.supplier_id] = st[p.supplier_id] || { n: 0, spend: 0 }; s.n++; s.spend += nz(p.total); });
  const rows = S.suppliers.map(s => ({ ...s, ...(st[s.id] || { n: 0, spend: 0 }) }));
  $('#page').innerHTML = `<div class="page-head"><h1>الموردين</h1><div class="grow"></div>${can.proc() ? '<button class="btn green" id="s-new">+ مورد</button>' : ''}<button class="btn ghost" id="s-xl">تصدير Excel</button></div>
    <div class="filters"><div><label>بحث</label><input type="search" id="s-q"></div></div><div id="s-grid"></div>`;
  const cols = [{ key: 'name', label: 'المورد' }, { key: 'name_ar', label: 'بالعربي' }, { key: 'category', label: 'التصنيف' }, { key: 'city', label: 'المدينة' }, { key: 'contact_person', label: 'المسؤول' },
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
  if (s && can.admin()) $('#sp-del', m.el).onclick = async () => {
    if (!(await confirmBox('حذف المورد؟'))) return;
    const { error } = await S.sb.from('suppliers').delete().eq('id', s.id); if (error) return fail(error.code === '23503' ? 'لا يمكن الحذف: المورد له أوامر شراء' : error);
    m.close(); go('suppliers');
  };
}
