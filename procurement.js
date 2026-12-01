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
var pageProcDash;   // replaced later — see the newer version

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
var editPo;   // replaced later — see the newer version

// ---------- receiving into store ----------
var receivePo;   // replaced later — see the newer version

// ---------- PO PDF ----------
var poPdf;   // replaced later — see the newer version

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
