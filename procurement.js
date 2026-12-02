/* RAFCO ERP — Procurement: dashboard, purchase orders, suppliers, receiving into store */
'use strict';

const PO_CLS = { draft: 'ret', approved: 'in', sent: 'in', partial: 'ret', received: 'gray', closed: 'gray', cancelled: 'out' };
const poPill = s => `<span class="pill ${PO_CLS[s] || 'gray'}">${esc(PO_ST[s] || s)}</span>`;
const m2 = v => (v === null || v === undefined || v === '') ? '' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reloadSuppliers = async () => { S.suppliers = await fetchAll(() => S.sb.from('suppliers').select('*').order('name')); };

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
// replaced later — see the newer version

// ======================================================================
//  Purchase orders list
// ======================================================================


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
// replaced later — see the newer version

// ---------- receiving into store ----------
// replaced later — see the newer version

// ---------- PO PDF ----------
var poPdf;   // replaced later — see the newer version

// ======================================================================
//  Suppliers
// ======================================================================
