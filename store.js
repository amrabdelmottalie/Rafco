/* RAFCO ERP — Store — stock moves, vouchers, incoming, custody, spare parts, remnants, DN dispatch
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from app.js ──
const IN_V = ['اضافه', 'رصيد بدايه', 'جديد'], RET_V = ['ارتجاع'];
function dirPill(r) {
  if (nz(r.qty_in)) return `<span class="pill in">وارد</span>`;
  if (nz(r.qty_out)) return `<span class="pill out">منصرف</span>`;
  if (nz(r.qty_ret)) return `<span class="pill ret">مرتجع</span>`;
  return '';
}
const MOVE_COLS = [
  { key: 'mv_date', label: 'التاريخ', f: r => `<span class="num">${esc(r.mv_date || '')}</span>` },
  { key: 'voucher', label: 'نوع السند', f: r => `${dirPill(r)} ${esc(r.voucher || '')}` },
  { key: 'project_no', label: 'رقم المشروع', f: r => `<span class="ltr">${esc(r.project_no || '')}</span>` },
  { key: 'project_name', label: 'المشروع' },
  { key: 'pr_no', label: 'PR' },
  { key: 'code', label: 'كود المادة', f: r => `<span class="ltr">${esc(r.code || '')}</span>` },
  { key: 'descr', label: 'الوصف', f: r => `<span class="ltr">${esc(r.descr || '')}</span>` },
  { key: 'qty_in', label: 'وارد', num: true, sum: true },
  { key: 'qty_out', label: 'منصرف', num: true, sum: true },
  { key: 'qty_ret', label: 'مرتجع', num: true, sum: true },
  { key: 'unit_wt', label: 'وزن القطعة kg', num: true },
  { key: 'total_wt', label: 'الوزن الكلي kg', num: true, sum: true },
  { key: 'price', label: 'السعر', num: true },
  { key: 'supplier', label: 'المورد' },
  { key: 'building', label: 'المبنى' },
  { key: 'po_inv', label: 'PO/INV' },
  { key: 'dn', label: 'DN' },
  { key: 'store', label: 'المخزن' },
  { key: 'note', label: 'ملاحظات' },
  { key: 'created_by_email', label: 'أدخلها' }
];
async function openVoucher({ voucher = 'اضافه', edit = null, prefill = null }) {
  const stock = Object.fromEntries((await fetchAll(() => S.sb.from('v_stock').select('code,balance,rafco_balance'))).map(r => [r.code, r]));
  const h = edit || prefill || { mv_date: today(), voucher, store: 'RAFCO ALJUBAIL' };
  const kind = v => IN_V.includes(v) ? 'in' : RET_V.includes(v) ? 'ret' : 'out';
  const m = modal({
    wide: true,
    title: edit ? `تعديل حركة #${edit.id}` : 'سند جديد',
    body: `<div class="form-grid">
        <div class="field"><label>التاريخ</label><input type="date" id="v-date" value="${esc(h.mv_date || '')}"></div>
        <div class="field"><label>نوع السند</label><input id="v-voucher" list="dl-v" value="${esc(h.voucher || '')}"></div>
        <div class="field span2"><label>المشروع</label><select id="v-proj">${projOptions(h.project_no || '', false)}</select></div>
        <div class="field"><label>رقم PR</label><input id="v-pr" value="${esc(h.pr_no || '')}"></div>
        <div class="field"><label>المورد</label><input id="v-sup" list="dl-sup" value="${esc(h.supplier || '')}"></div>
        <div class="field"><label>المخزن</label><input id="v-store" list="dl-store" value="${esc(h.store || '')}"></div>
        <div class="field"><label>المبنى</label><input id="v-bld" list="dl-bld" value="${esc(h.building || '')}"></div>
        <div class="field"><label>PO / فاتورة</label><input id="v-po" value="${esc(h.po_inv || '')}"></div>
        <div class="field"><label>DN</label><input id="v-dn" value="${esc(h.dn || '')}"></div>
      </div>
      ${datalist('dl-v', S.lookups.voucher)}${datalist('dl-sup', S.lookups.supplier)}${datalist('dl-store', S.lookups.store)}${datalist('dl-bld', S.lookups.building)}${datalist('dl-gr', S.lookups.grade)}
      <table class="lines"><thead><tr>
        <th style="width:130px">النوع</th><th style="width:80px">الرتبة Grade</th><th style="width:70px">السمك/القطر mm</th><th style="width:90px">المقاس/العرض</th><th style="width:66px">الطول m</th>
        <th style="width:70px">وارد</th><th style="width:70px">منصرف</th><th style="width:70px">مرتجع</th><th style="width:80px">السعر</th><th style="width:80px">وزن القطعة</th>
        <th>الكود والوصف</th><th style="width:110px">ملاحظات</th><th style="width:24px"></th></tr></thead><tbody id="v-lines"></tbody></table>
      ${edit ? '' : `<div style="margin-top:10px;display:flex;gap:8px"><button class="btn ghost sm" id="v-add">+ سطر</button><button class="btn ghost sm" id="v-frompr">تحميل الأصناف من PR</button></div>`}
      <div class="muted" style="margin-top:8px;font-size:12px">المقاس: الألواح بالمتر (1.5) — SHS/RHS/الزاوية بالصيغة 100x200 — المواسير القطر الخارجي mm — IPE/HEA/UPN رقم القطاع (270). الوزن يُحسب تلقائياً ويمكن تعديله.</div>`,
    foot: `<button class="btn green" id="v-save">حفظ</button>${edit ? '' : '<button class="btn ghost" id="v-save-print">حفظ وطباعة</button>'}<div class="grow"></div>
      ${edit && can.admin() ? '<button class="btn red" id="v-del">حذف الحركة</button>' : ''}`
  });
  const tb = $('#v-lines', m.el);
  function addLine(l = {}) {
    const k = kind($('#v-voucher', m.el).value);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><select data-f="type">${typeOptions(l.type || 'Plate / Sheet', false)}</select></td>
      <td><input data-f="grade" list="dl-gr" value="${esc(l.grade || '')}"></td>
      <td><input data-f="thk" class="ltr" value="${esc(l.thk ?? '')}"></td>
      <td><input data-f="size" class="ltr" value="${esc(l.size ?? '')}"></td>
      <td><input data-f="length" class="ltr" value="${esc(l.length ?? '')}"></td>
      <td class="q-in"><input data-f="qty_in" class="ltr" value="${esc(nz(l.qty_in) || (!edit && k === 'in' && l.qty ? l.qty : '') || '')}"></td>
      <td class="q-out"><input data-f="qty_out" class="ltr" value="${esc(nz(l.qty_out) || '')}"></td>
      <td class="q-ret"><input data-f="qty_ret" class="ltr" value="${esc(nz(l.qty_ret) || '')}"></td>
      <td><input data-f="price" class="ltr" value="${esc(l.price ?? '')}"></td>
      <td><input data-f="unit_wt" class="ltr" value="${esc(l.unit_wt != null ? +Number(l.unit_wt).toFixed(4) : '')}"></td>
      <td class="auto"><div class="ltr" data-o="code"></div><div class="ltr" data-o="descr"></div><div class="bal" data-o="bal"></div></td>
      <td><input data-f="note" value="${esc(l.note || '')}"></td>
      <td>${edit ? '' : '<span class="del-line" title="حذف السطر">✕</span>'}</td>`;
    tr._wtManual = edit ? (l.unit_wt != null && Math.abs(nz(l.unit_wt) - nz(Calc.unitWeight(l, S.sections))) > 1e-6) : false;
    tr._wtOld = edit ? Calc.isOldTubeWeight(l, l.unit_wt) : false; // old tube weight: kept as stored until the item itself changes
    tr._code = edit ? l.code : null; // keep stored code of old records unless the item changes
    const v = f => $(`[data-f="${f}"]`, tr).value.trim();
    function upd(changed) {
      const it = { type: v('type'), grade: v('grade'), thk: v('thk'), size: v('size'), length: v('length') };
      if (changed && ['type', 'grade', 'thk', 'size', 'length'].includes(changed)) tr._code = null;
      if (tr._wtOld && ['type', 'thk', 'size', 'length', 'unit_wt'].includes(changed)) tr._wtManual = tr._wtOld = false;
      const code = tr._code || Calc.materialCode(it);
      if (changed === 'unit_wt') tr._wtManual = v('unit_wt') !== '';
      if (!tr._wtManual) { const w = Calc.unitWeight(it, S.sections); $('[data-f="unit_wt"]', tr).value = w == null ? '' : +w.toFixed(4); }
      $('[data-o="code"]', tr).textContent = code;
      $('[data-o="descr"]', tr).textContent = Calc.description(it);
      const s = stock[code];
      const bal = s ? nz(s.balance) : 0;
      const out = nz(v('qty_out'));
      $('[data-o="bal"]', tr).innerHTML = code ? `الرصيد الحالي: <b class="${bal > 0 ? 'pos' : bal < 0 ? 'neg' : ''}">${fmt(bal)}</b>${!edit && out > bal ? ' <span class="neg">— الصرف أكبر من الرصيد</span>' : ''}` : '';
    }
    $$('input,select', tr).forEach(i => i.addEventListener('input', () => upd(i.dataset.f)));
    const dl = $('.del-line', tr); if (dl) dl.onclick = () => tr.remove();
    tb.appendChild(tr); upd();
    return tr;
  }
  function readLines() {
    return $$('tr', tb).map(tr => {
      const v = f => $(`[data-f="${f}"]`, tr).value.trim();
      const it = { type: v('type'), grade: v('grade') || null, thk: v('thk'), size: v('size') || null, length: v('length') };
      const numOrNull = s => (s === '' ? null : Number(s));
      return {
        type: it.type, grade: it.grade, thk: numOrNull(it.thk), size: it.size, length: numOrNull(it.length),
        qty_in: nz(v('qty_in')), qty_out: nz(v('qty_out')), qty_ret: nz(v('qty_ret')),
        price: numOrNull(v('price')), unit_wt: numOrNull(v('unit_wt')),
        code: tr._code || Calc.materialCode(it), descr: Calc.description(it), note: v('note') || null,
        _bad: [it.thk, it.length, v('price'), v('unit_wt'), v('qty_in'), v('qty_out'), v('qty_ret')].some(x => x !== '' && isNaN(Number(x)))
      };
    });
  }
  if (edit) addLine(edit); else addLine({});
  $('#v-voucher', m.el).addEventListener('change', () => {
    // move the typed quantity to the column that matches the voucher type
    const k = kind($('#v-voucher', m.el).value);
    $$('tr', tb).forEach(tr => {
      const q = ['qty_in', 'qty_out', 'qty_ret'].map(f => $(`[data-f="${f}"]`, tr));
      const filled = q.filter(i => i.value.trim() !== '');
      if (filled.length === 1) { const val = filled[0].value; q.forEach(i => i.value = ''); $(`[data-f="qty_${k}"]`, tr).value = val; }
    });
  });
  if (!edit) {
    $('#v-add', m.el).onclick = () => { const last = $$('tr', tb).pop(); const tr = addLine(last ? { type: $('[data-f="type"]', last).value, grade: $('[data-f="grade"]', last).value } : {}); $('[data-f="thk"]', tr).focus(); };
    $('#v-frompr', m.el).onclick = async () => {
      const pj = $('#v-proj', m.el).value, pr = $('#v-pr', m.el).value.trim();
      if (!pj || !pr) return toast('اختر المشروع واكتب رقم PR أولاً', true);
      const { data, error } = await S.sb.from('v_pr_status').select('*').eq('project_no', pj).eq('pr_no', pr).order('id');
      if (error) return fail(error);
      if (!data.length) return toast('لا توجد أصناف لهذا الـ PR', true);
      const k = kind($('#v-voucher', m.el).value);
      // drop the empty starting line
      $$('tr', tb).forEach(tr => { if (!$$('input', tr).some(i => i.value.trim() && i.dataset.f !== 'unit_wt')) tr.remove(); });
      data.forEach(p => {
        const q = k === 'in' ? Math.max(0, nz(p.remain)) : '';
        const tr = addLine({ ...p, unit_wt: p.unit_wt, price: p.price, note: null });
        if (q !== '') { $('[data-f="qty_in"]', tr).value = q || ''; $('[data-f="qty_in"]', tr).dispatchEvent(new Event('input')); }
      });
      if (!$('#v-bld', m.el).value && data[0].building) $('#v-bld', m.el).value = data[0].building;
      toast(`تم تحميل ${data.length} صنف من PR ${pr}`);
    };
  }
  async function save(print) {
    const head = {
      mv_date: $('#v-date', m.el).value || null, voucher: $('#v-voucher', m.el).value.trim() || null,
      project_no: $('#v-proj', m.el).value || null, pr_no: $('#v-pr', m.el).value.trim() || null,
      supplier: $('#v-sup', m.el).value.trim() || null, store: $('#v-store', m.el).value.trim() || null,
      building: $('#v-bld', m.el).value.trim() || null, po_inv: $('#v-po', m.el).value.trim() || null, dn: $('#v-dn', m.el).value.trim() || null
    };
    if (!head.project_no) return toast('اختر المشروع', true);
    let lines = readLines().filter(l => l.qty_in || l.qty_out || l.qty_ret || edit);
    if (!lines.length) return toast('اكتب الكمية في سطر واحد على الأقل', true);
    if (lines.some(l => l._bad)) return toast('يوجد رقم غير صحيح في أحد الأسطر', true);
    const over = lines.filter(l => !edit && l.qty_out > nz(stock[l.code]?.balance));
    if (over.length && !(await confirmBox(`يوجد ${over.length} صنف الصرف فيه أكبر من الرصيد. هل تريد الحفظ؟`))) return;
    lines = lines.map(({ _bad, ...l }) => ({ ...head, ...l }));
    $('#v-save', m.el).disabled = true;
    try {
      if (edit) {
        const { error } = await S.sb.from('movements').update(lines[0]).eq('id', edit.id); if (error) throw error;
        toast('تم حفظ التعديل');
      } else {
        const { data, error } = await S.sb.from('movements').insert(lines).select('*'); if (error) throw error;
        toast(`تم حفظ ${data.length} سطر`);
        if (print) printVoucher(head, data);
      }
      m.close(); S.reloadMoves && S.page === 'moves' ? S.reloadMoves() : go(S.page);
    } catch (e) { fail(e); $('#v-save', m.el).disabled = false; }
  }
  $('#v-save', m.el).onclick = () => save(false);
  if (!edit) $('#v-save-print', m.el).onclick = () => save(true);
  if (edit && can.admin()) $('#v-del', m.el).onclick = async () => {
    if (!(await confirmBox('حذف هذه الحركة نهائياً؟'))) return;
    const { error } = await S.sb.from('movements').delete().eq('id', edit.id); if (error) return fail(error);
    toast('تم الحذف'); m.close(); S.reloadMoves && S.reloadMoves();
  };
}
async function showItem(code) {
  if (!code) return;
  const rows = await fetchAll(() => S.sb.from('v_movements').select('*').eq('code', code).order('mv_date').order('id'));
  let bal = 0; rows.forEach(r => { bal += nz(r.qty_in) - nz(r.qty_out) + nz(r.qty_ret); r._bal = bal; });
  const m = modal({ wide: true, title: `كارت الصنف — ${code}`, body: `<div class="muted ltr" style="margin-bottom:8px">${esc(rows[0]?.descr || '')}</div><div id="it-g"></div>`,
    foot: `<button class="btn ghost" id="it-xl">تصدير Excel</button>` });
  const cols = [MOVE_COLS[0], MOVE_COLS[1], MOVE_COLS[2], MOVE_COLS[3], MOVE_COLS[4], MOVE_COLS[7], MOVE_COLS[8], MOVE_COLS[9],
    { key: '_bal', label: 'الرصيد بعد الحركة', num: true }, MOVE_COLS[13], MOVE_COLS[18], MOVE_COLS[19]];
  grid($('#it-g', m.el), { cols, rows, onRow: can.edit() ? r => { m.close(); openVoucher({ edit: r }); } : null });
  $('#it-xl', m.el).onclick = () => exportXlsx(rows, cols, 'Item_' + code);
}
async function pageStock() {
  const P = $('#page');
  P.innerHTML = `<div class="page-head"><h1>رصيد المخزن</h1><div class="grow"></div><button class="btn ghost" id="s-xl">تصدير Excel</button></div>
    <div class="filters">
      <div><label>النوع</label><select id="s-type">${typeOptions()}</select></div>
      <div><label>الرتبة</label><input id="s-grade" list="dl-sg">${datalist('dl-sg', S.lookups.grade)}</div>
      <div><label>بحث بالكود أو الوصف</label><input type="search" id="s-q"></div>
      <div><label>${L('قسم المخزن', 'Store section')}</label><select id="s-sec">${secOptions()}</select></div>
      <label class="chk"><input type="checkbox" id="s-nz" checked> الأصناف التي لها رصيد فقط</label>
      <label class="chk"><input type="checkbox" id="s-neg"> الأرصدة السالبة فقط</label>
    </div><div class="kpis" id="s-kpi"></div><div id="s-grid"></div>`;
  const [all, cards] = await Promise.all([fetchAll(() => S.sb.from('v_stock').select('*').order('code')), itemsLoad(true)]);
  stockSecs(all, cards);
  const cols = [
    { key: 'code', label: 'كود المادة', f: r => `<span class="ltr">${esc(r.code)}</span>` },
    { key: 'descr', label: 'الوصف', f: r => `<span class="ltr">${esc(r.descr || '')}</span>` },
    { key: 'sec', label: L('قسم المخزن', 'Store section'), v: r => L(...ITEM_SEC[r.sec]) },
    { key: 'type', label: 'النوع' }, { key: 'grade', label: 'الرتبة' },
    { key: 'thk', label: 'السمك', num: true }, { key: 'size', label: 'المقاس', f: r => `<span class="ltr">${esc(r.size || '')}</span>` }, { key: 'length', label: 'الطول', num: true },
    { key: 'qty_in', label: 'إجمالي الوارد', num: true, sum: true }, { key: 'qty_out', label: 'إجمالي المنصرف', num: true, sum: true }, { key: 'qty_ret', label: 'إجمالي المرتجع', num: true, sum: true },
    { key: 'balance', label: 'الرصيد', num: true, sum: true, f: r => `<b class="num ${nz(r.balance) < 0 ? 'neg' : ''}">${fmt(r.balance)}</b>` },
    { key: 'project_balance', label: 'رصيد المشاريع', num: true, sum: true }, { key: 'rafco_balance', label: 'رصيد رافكو (1001)', num: true, sum: true },
    { key: 'unit_wt', label: 'وزن القطعة kg', num: true }, { key: 'balance_wt', label: 'وزن الرصيد kg', num: true, sum: true },
    { key: 'price', label: 'السعر', num: true }, { key: 'rafco_value', label: 'قيمة رصيد رافكو', num: true, sum: true }
  ];
  // 2.30 (N53): a filter under every column header (text, or numbers: > < = and a range a..b); the cards and the Excel follow it
  let cur = [], shown = [];
  const kpis = rs => { shown = rs; const sum = k => rs.reduce((a, r) => a + nz(r[k]), 0); const el = $('#s-kpi'); if (!el) return;
    el.innerHTML = `<div class="kpi"><div class="v">${rs.length}</div><div class="l">عدد الأصناف</div></div>
      <div class="kpi"><div class="v">${fmt(sum('balance'))}</div><div class="l">إجمالي الرصيد (قطعة)</div></div>
      <div class="kpi"><div class="v">${fmt(sum('balance_wt') / 1000, 2)} t</div><div class="l">وزن الرصيد</div></div>
      <div class="kpi"><div class="v">${fmt(sum('rafco_value'), 0)}</div><div class="l">قيمة رصيد رافكو SAR</div></div>
      <div class="kpi"><div class="v neg">${rs.filter(r => nz(r.balance) < 0).length}</div><div class="l">أصناف رصيدها سالب</div></div>`; };
  const g = grid($('#s-grid'), { cols, rows: [], onRow: r => showItem(r.code), sortKey: 'code', filters: true, onView: kpis });
  function filter() {
    const t = $('#s-type').value, sec = $('#s-sec').value, gr = $('#s-grade').value.trim().toLowerCase(), q = $('#s-q').value.trim().toLowerCase();
    cur = all.filter(r => (!t || r.type === t) && (!sec || r.sec === sec) && (!gr || String(r.grade || '').toLowerCase() === gr) &&
      (!q || String(r.code).toLowerCase().includes(q) || String(r.descr || '').toLowerCase().includes(q)) &&
      (!$('#s-nz').checked || nz(r.balance) !== 0) && (!$('#s-neg').checked || nz(r.balance) < 0));
    g.set(cur);
  }
  ['s-type', 's-sec', 's-nz', 's-neg'].forEach(id => $('#' + id).onchange = filter);
  $('#s-q').oninput = filter; $('#s-grade').oninput = filter;
  $('#s-xl').onclick = () => exportXlsx(shown, cols, 'Stock');
  filter();
}
async function pageReports() {
  const P = $('#page');
  P.innerHTML = `<div class="page-head"><h1>التقارير</h1><div class="grow"></div><button class="btn ghost" id="r-xl">تصدير Excel</button></div>
    <div class="tabs"><a data-t="pivot" class="active">ملخص حسب المقاس (زي شيت Reports)</a><a data-t="proj">ملخص المشاريع</a><a data-t="month">ملخص شهري</a><a data-t="sup">ملخص الموردين</a></div>
    <div class="filters">
      <div><label>النوع</label><select id="r-type">${typeOptions()}</select></div>
      <div><label>المشروع</label><select id="r-proj">${projOptions()}</select></div>
      <div><label>من تاريخ</label><input type="date" id="r-from"></div>
      <div><label>إلى تاريخ</label><input type="date" id="r-to"></div>
      <button class="btn" id="r-go">عرض</button>
    </div><div id="r-out"></div>`;
  let tab = 'pivot', data = [], cur = { rows: [], cols: [] };
  $$('.tabs a').forEach(a => a.onclick = () => { tab = a.dataset.t; $$('.tabs a').forEach(x => x.classList.toggle('active', x === a)); draw(); });
  async function load() {
    $('#r-out').innerHTML = '<div class="loading">جاري التحميل…</div>';
    const t = $('#r-type').value, pj = $('#r-proj').value, f = $('#r-from').value, to = $('#r-to').value;
    data = await fetchAll(() => {
      let q = S.sb.from('v_movements').select('mv_date,project_no,project_name,type,grade,thk,size,length,qty_in,qty_out,qty_ret,unit_wt,price,supplier,code,descr');
      if (t) q = q.eq('type', t); if (pj) q = q.eq('project_no', pj); if (f) q = q.gte('mv_date', f); if (to) q = q.lte('mv_date', to);
      return q.order('id');
    });
    draw();
  }
  function groupBy(keyFn, init) {
    const m = new Map();
    for (const r of data) {
      const k = keyFn(r); let g = m.get(k);
      if (!g) { g = { ...init(r), qty_in: 0, qty_out: 0, qty_ret: 0, len_in: 0, len_out: 0, len_ret: 0, wt_in: 0, wt_out: 0, wt_ret: 0, val_in: 0 }; m.set(k, g); }
      const L = nz(r.length), W = nz(r.unit_wt);
      g.qty_in += nz(r.qty_in); g.qty_out += nz(r.qty_out); g.qty_ret += nz(r.qty_ret);
      g.len_in += nz(r.qty_in) * L; g.len_out += nz(r.qty_out) * L; g.len_ret += nz(r.qty_ret) * L;
      g.wt_in += nz(r.qty_in) * W / 1000; g.wt_out += nz(r.qty_out) * W / 1000; g.wt_ret += nz(r.qty_ret) * W / 1000;
      g.val_in += nz(r.qty_in) * nz(r.price);
    }
    return [...m.values()];
  }
  const n = (key, label, sum = true) => ({ key, label, num: true, sum });
  function draw() {
    let rows, cols, sk;
    if (tab === 'pivot') {
      rows = groupBy(r => [r.type, r.thk, r.size, r.length].join('|'), r => ({ type: r.type, thk: r.thk, size: r.size, length: r.length }));
      rows.forEach(r => r.balance = r.qty_in - r.qty_out + r.qty_ret);
      cols = [{ key: 'type', label: 'النوع' }, n('thk', 'السمك mm', false), { key: 'size', label: 'المقاس', f: r => `<span class="ltr">${esc(r.size ?? '')}</span>` }, n('length', 'الطول m', false),
        n('qty_in', 'الوارد'), n('qty_out', 'المنصرف'), n('qty_ret', 'المرتجع'), n('balance', 'الصافي'),
        n('len_in', 'إجمالي أطوال المستلمة m'), n('len_ret', 'إجمالي الأطوال المرتجعة m'), n('len_out', 'إجمالي الأطوال المنصرفة m'),
        n('wt_in', 'وزن الوارد t'), n('wt_out', 'وزن المنصرف t')];
      sk = 'thk';
    } else if (tab === 'proj') {
      rows = groupBy(r => r.project_no || '', r => ({ project_no: r.project_no, project_name: r.project_name }));
      rows.forEach(r => r.net_wt = r.wt_out - r.wt_ret);
      cols = [{ key: 'project_no', label: 'رقم المشروع', f: r => `<span class="ltr">${esc(r.project_no || '')}</span>` }, { key: 'project_name', label: 'المشروع' },
        n('wt_in', 'وزن الوارد t'), n('wt_out', 'وزن المنصرف t'), n('wt_ret', 'وزن المرتجع t'), n('net_wt', 'صافي المستهلك t'), n('val_in', 'قيمة الوارد SAR')];
      sk = 'project_no';
    } else if (tab === 'month') {
      rows = groupBy(r => (r.mv_date || 'بدون تاريخ').slice(0, 7), r => ({ month: (r.mv_date || 'بدون تاريخ').slice(0, 7) }));
      cols = [{ key: 'month', label: 'الشهر' }, n('qty_in', 'قطع واردة'), n('qty_out', 'قطع منصرفة'), n('qty_ret', 'قطع مرتجعة'), n('wt_in', 'وزن الوارد t'), n('wt_out', 'وزن المنصرف t'), n('wt_ret', 'وزن المرتجع t'), n('val_in', 'قيمة الوارد SAR')];
      sk = 'month';
    } else {
      rows = groupBy(r => r.supplier || '(بدون مورد)', r => ({ supplier: r.supplier || '(بدون مورد)' })).filter(r => r.qty_in);
      cols = [{ key: 'supplier', label: 'المورد' }, n('qty_in', 'قطع واردة'), n('wt_in', 'وزن الوارد t'), n('val_in', 'قيمة الوارد SAR')];
      sk = 'val_in';
    }
    cur = { rows, cols };
    grid($('#r-out'), { cols, rows, sortKey: sk, sortDesc: sk === 'val_in' });
  }
  $('#r-go').onclick = () => load().catch(fail);
  ['r-type', 'r-proj'].forEach(id => $('#' + id).onchange = () => load().catch(fail));
  $('#r-xl').onclick = () => exportXlsx(cur.rows, cur.cols, 'Report_' + tab);
  await load();
}
async function pageSections() {
  const P = $('#page');
  const rows = await fetchAll(() => S.sb.from('sections').select('*').order('type').order('size'));
  P.innerHTML = `<div class="page-head"><h1>أوزان القطاعات (kg/m)</h1><div class="grow"></div><button class="btn green" id="sc-new">+ قطاع</button></div>
    <p class="muted">تُستخدم لحساب وزن IPE / HEA / HEB / UC / UPN تلقائياً.</p><div id="sc-grid"></div>`;
  const edit = (r) => {
    const m = modal({ title: r ? 'تعديل قطاع' : 'قطاع جديد', body: `<div class="form-grid">
      <div class="field"><label>النوع</label><select id="sc-t">${['IPE', 'HEA', 'HEB', 'UC', 'UPN'].map(t => `<option ${r?.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>المقاس (كما يُكتب في الحركة)</label><input id="sc-s" class="ltr" value="${esc(r?.size || '')}"></div>
      <div class="field"><label>الوزن kg/m</label><input id="sc-w" class="ltr" value="${esc(r?.kg_m ?? '')}"></div></div>`,
      foot: `<button class="btn green" id="sc-save">حفظ</button><div class="grow"></div>${r ? '<button class="btn red" id="sc-del">حذف</button>' : ''}` });
    $('#sc-save', m.el).onclick = async () => {
      const row = { type: $('#sc-t', m.el).value, size: $('#sc-s', m.el).value.trim(), kg_m: Number($('#sc-w', m.el).value) };
      if (!row.size || !(row.kg_m > 0)) return toast('بيانات غير صحيحة', true);
      const q = r ? S.sb.from('sections').update(row).eq('type', r.type).eq('size', r.size) : S.sb.from('sections').insert(row);
      const { error } = await q; if (error) return fail(error); m.close(); await loadMaster(); go('sections');
    };
    if (r) $('#sc-del', m.el).onclick = async () => { const { error } = await S.sb.from('sections').delete().eq('type', r.type).eq('size', r.size); if (error) return fail(error); m.close(); await loadMaster(); go('sections'); };
  };
  grid($('#sc-grid'), { cols: [{ key: 'type', label: 'النوع' }, { key: 'size', label: 'المقاس' }, { key: 'kg_m', label: 'kg/m', num: true }], rows, onRow: edit, footer: false, pageSize: 500 });
  $('#sc-new').onclick = () => edit(null);
}

// ── from ops.js ──
async function pageStoreFab() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('الأيتمز المُصنّعة (Fabricated Items)', 'Fabricated items')}</h1></div><div id="sf-sum"></div><div id="sf"></div>`;
  const sumEl = $('#sf-sum'), listEl = $('#sf');
  const all = await fetchAll(() => S.sb.from('fab_items').select('project_no,weight_kg,location').eq('kind', 'assembly').eq('location', 'store'));
  if (!sumEl.isConnected) return;
  const by = {}; all.forEach(i => { const b = by[i.project_no] = by[i.project_no] || { n: 0, w: 0 }; b.n++; b.w += nz(i.weight_kg); });
  sumEl.innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${all.length}</div><div class="l">${L('قطعة في المخزن', 'pieces in store')}</div></div><div class="kpi"><div class="v num">${fmt(all.reduce((a, i) => a + nz(i.weight_kg), 0) / 1000, 2)} t</div><div class="l">${L('الوزن الإجمالي', 'Total weight')}</div></div><div class="kpi"><div class="v num">${Object.keys(by).length}</div><div class="l">${L('مشروع', 'projects')}</div></div></div>`;
  await pickProject(listEl, async () => Object.entries(by).map(([c, b]) => ({ code: c, name: pname(c), extra: `(${b.n} — ${fmt(b.w / 1000, 2)} t)` })), storeProject, S._pick);
}
async function storeProject(pno, el) {
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'assembly').eq('location', 'store').order('mark').order('piece_no'));
  const canDo = hasR(['storekeeper', 'admin', 'dept_head', 'pm']);
  el.innerHTML = `${canDo ? `<div class="bulk"><label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث بالمارك', 'Search mark')}"><div class="grow"></div>
      <button class="btn green sm" id="sf-dn">🚚 ${L('طلوع للموقع + إشعار تسليم', 'Dispatch to site + delivery note')}</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>Mark</th><th>${L('الوصف', 'Name')}</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th><th>${L('دخل المخزن', 'In store since')}</th></tr></thead><tbody>
    ${items.map(i => `<tr data-m="${esc(i.mark.toLowerCase())}"><td>${canDo ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td>${esc(i.description || '')}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td><td class="num">${esc(String(i.ready_at || '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>`;
  if (!canDo) return; wireSel(el);
  $('#sf-dn', el).onclick = () => { const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد القطع اللي هتطلع', 'Select the pieces'), true);
    dispatchDN(pno, items.filter(i => ids.includes(i.id)), () => storeProject(pno, el)); };
}
function dispatchDN(pno, items, after) {
  const m = modal({ title: `🚚 ${L('إشعار تسليم للموقع', 'Delivery note to site')} — ${pno}`, body: `<p>${items.length} ${L('قطعة', 'pieces')} — ${fmt(items.reduce((a, i) => a + nz(i.weight_kg), 0) / 1000, 3)} t</p><div class="form-grid">
      <div class="field"><label>${L('إلى', 'To')}</label><input id="dn-to" value="${esc(pname(pno) + ' - SITE')}"></div><div class="field"><label>Project P.O</label><input id="dn-po"></div>
      <div class="field"><label>${L('اسم السواق', 'Driver name')}</label><input id="dn-dr"></div><div class="field"><label>${L('رقم الإقامة', 'Iqama No.')}</label><input id="dn-iq"></div>
      <div class="field"><label>${L('رقم التريلا', 'Truck No.')}</label><input id="dn-tr"></div><div class="field"><label>${L('رقم التواصل', 'Contact No.')}</label><input id="dn-ph"></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="dn-n"></div></div>`, foot: `<button class="btn green" id="dn-ok">${L('إصدار الإشعار وطباعته', 'Issue & print')}</button>` });
  $('#dn-ok', m.el).onclick = async () => {
    const v = id => $('#' + id, m.el).value.trim() || null;
    if (!v('dn-dr') || !v('dn-tr')) return toast(L('اكتب اسم السواق ورقم التريلا', 'Driver name and truck no. are required'), true);
    if (!(await mySign())) return;
    const { data: no } = await S.sb.rpc('next_dn_no');
    const { data: dn, error } = await S.sb.from('delivery_notes').insert({ dn_no: no || (Date.now() + ''), project_no: pno, to_place: v('dn-to'), po_ref: v('dn-po'), driver_name: v('dn-dr'), driver_iqama: v('dn-iq'), truck_no: v('dn-tr'), driver_phone: v('dn-ph'), notes: v('dn-n'), status: 'issued' }).select().single();
    if (error) return fail(error);
    const { error: e2 } = await S.sb.from('fab_items').update({ location: 'transit', dn_id: dn.id, updated_at: new Date().toISOString() }).in('id', items.map(i => i.id)); if (e2) return fail(e2);
    await logEvent({ pcode: pno }, 'order:installation:dn', dn.dn_no + ' — ' + items.length + ' pcs'); m.close(); toast(L('اتعمل الإشعار ', 'Delivery note ') + dn.dn_no);
    await printDN(dn, items); refreshInbox(); after();
  };
}

// ── from r3.js ──
function printVoucher(h, rows) {
  const k = rows.some(r => nz(r.qty_in)) ? 'سند إضافة مخزن' : rows.some(r => nz(r.qty_ret)) ? 'سند ارتجاع مخزن' : 'سند صرف مخزن';
  return printPages(`<h2 class="doc-t">${k} — ${esc(h.voucher || '')} <span class="muted">(${rows.length > 4 ? `${rows[0].id} … ${rows[rows.length - 1].id} — ${rows.length} ${L('بند', 'lines')}` : rows.map(r => r.id).join(', ')})</span></h2>
    <table class="qt terms pg-keep"><tbody><tr><td class="lbl">التاريخ</td><td>${esc(h.mv_date || '')}</td><td class="lbl">المشروع</td><td>${esc(h.project_no || '')} — ${esc(S.projMap?.[h.project_no] || '')}</td></tr>
      <tr><td class="lbl">PR</td><td>${esc(h.pr_no || '')}</td><td class="lbl">المورد</td><td>${esc(h.supplier || '')}</td></tr>
      <tr><td class="lbl">المخزن</td><td>${esc(h.store || '')}</td><td class="lbl">PO / INV — DN</td><td>${esc(h.po_inv || '')} ${esc(h.dn || '')}</td></tr></tbody></table>
    <table class="qt"><thead><tr><th>#</th><th>الكود</th><th>الوصف</th><th>وارد</th><th>منصرف</th><th>مرتجع</th><th>وزن القطعة kg</th><th>الوزن kg</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(r.code)}</td><td class="ltr">${esc(r.descr)}</td><td>${fmt(r.qty_in)}</td><td>${fmt(r.qty_out)}</td><td>${fmt(r.qty_ret)}</td><td>${fmt(r.unit_wt, 2)}</td><td>${fmt(nz(r.unit_wt) * (nz(r.qty_in) + nz(r.qty_out) + nz(r.qty_ret)), 1)}</td></tr>`).join('')}</tbody></table>
    <div class="sign3"><div>أمين المخزن<br>${esc(S.profile?.full_name || '')}</div><div>المستلم</div><div>الاعتماد</div></div>`, k + '.pdf', { rtl: true, print: true });
}
const PRSTK = { at: 0, rows: [] };
async function prStockLoad() { if (Date.now() - PRSTK.at < 60000) return; try { PRSTK.rows = (await fetchAll(() => S.sb.from('v_stock').select('*'))).filter(r => nz(r.rafco_balance) > 0); PRSTK.at = Date.now(); } catch (e) { PRSTK.rows = []; } }
async function poRecvExtras(p, pr, rows, site) {
      const cat = p.category || pr?.category;
      if (cat === 'sheeting') {          // sheeting → erection items on site (note 6)
        const sub = pr?.sub || 'sheeting';
        const its = rows.map(({ l, q }, i) => ({ project_no: p.project_no, kind: 'sheet', sheet_sub: sub, mark: l.code || `${(SHEET_SUB[sub]?.[0] || 'SHEET').split(' ').map(w => w[0]).join('')}-${(l.sort ?? i) + 1}`, description: l.descr, profile: l.code || null,
          qty: q, unit: l.unit || 'PCS', weight_kg: l.unit_wt || null, approved: true, location: 'site', received: 'yes', po_line_id: l.id, phase: 1, rev: 0 }));
        const { error: e2 } = await S.sb.from('fab_items').insert(its); if (e2) throw e2;
        await logEvent({ pcode: p.project_no }, 'order:installation:received', `${p.po_no}: ${its.length} ${SHEET_SUB[sub]?.[0] || 'sheeting'} ${L('في الموقع', 'on site')}`);
      }
      if (['tools', 'equipment'].includes(cat)) {   // tools & equipment → custody, the store keeper hands them to a person
        const cs = rows.map(({ l, q }) => ({ active: true, condition: 'good', since: today(), name: l.descr || l.code || 'Item', category: cat === 'tools' ? 'tool' : 'equipment', code: l.code || null, qty: q, unit: l.unit || 'pcs', holder_type: 'stock',
          project_no: p.project_no, location: site ? (p.project_no + ' SITE') : 'RAFCO store', po_id: p.id, value: nz(l.unit_price) || null, notes: p.rent ? L('إيجار', 'Rented') + ' ' + (p.rent_days || '') + ' ' + L('يوم', 'days') + ' — ' + (p.supplier_name || '') : null }));
        const { data: cr, error: e3 } = await S.sb.from('custody_items').insert(cs).select(); if (e3) throw e3;
        await S.sb.from('custody_moves').insert((cr || []).map(c => ({ custody_id: c.id, action: 'in', to_name: c.location, project_no: c.project_no, qty: c.qty, notes: p.po_no, by_name: ME().full_name || null }))); }
}
async function receivePo(p, lines) {
  const open = lines.filter(l => nz(l.qty) - nz(l.received) > 0), site = p.deliver_to === 'site';
  const { data: pr } = p.pr_id ? await S.sb.from('purchase_requests').select('*').eq('id', p.pr_id).maybeSingle() : { data: null };
  const steel = ['plates', 'hot_rolled'].includes(p.category || pr?.category) || open.some(l => /plate|sheet|beam|ipe|heb|hea|ub|uc|channel|angle|pipe|tube|shs|rhs|chs|bar/i.test(`${l.type || ''} ${l.descr || ''}`) && !/sandwich|panel|bolt|screw/i.test(l.descr || ''));
  const m = modal({ wide: true, title: `${site ? L('استلام في الموقع', 'Receive at site') : L('استلام في المخزن', 'Receive in store')} — ${p.po_no}`,
    body: `<div class="form-grid"><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="r-date" value="${today()}"></div>
      <div class="field"><label>${L('رقم إشعار تسليم المورد', 'Supplier DN no.')} *</label><input id="r-dn"></div><div class="field"><label>${L('صورة / ملف إشعار التسليم', 'Delivery note photo / file')} *</label><input type="file" id="r-dnf"></div>
      <div class="field"><label>${L('المخزن', 'Store')}</label><input id="r-store" value="${esc(site ? (p.project_no || '') + ' SITE' : 'RAFCO ALJUBAIL')}"></div></div>
      <table class="lines"><thead><tr><th>${L('الكود', 'Code')}</th><th>${L('الوصف', 'Description')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('المستلم سابقاً', 'Received before')}</th><th style="width:110px">${L('كمية الاستلام', 'Receive now')}</th>${steel ? `<th style="width:130px">Heat No.</th>` : ''}</tr></thead><tbody>
      ${open.map((l, i) => `<tr><td class="ltr">${esc(l.code || '')}</td><td class="ltr">${esc(l.descr || '')}</td><td class="num">${fmt(l.qty)} ${esc(l.unit)}</td><td class="num">${fmt(l.received)}</td><td><input data-i="${i}" class="ltr" value="${nz(l.qty) - nz(l.received)}"></td>${steel ? `<td><input data-h="${i}" class="ltr" placeholder="Heat"></td>` : ''}</tr>`).join('')}</tbody></table>
      ${steel ? `<div class="field"><label>📜 ${L('شهادة المطحنة MTC (للحديد — مطلوبة في أرامكو والاستشاريين)', 'Mill test certificate MTC (steel — required by Aramco and consultants)')}</label><input type="file" id="r-mtc" multiple accept="image/*,application/pdf"></div>` : ''}
      <p class="muted">${site ? L('الاستلام بيتسجل على مخزن الموقع، والشيتنج بيتحول أوتوماتيك لبنود في التركيب، والعِدد والمعدات بتتسجل عهدة.', 'Received into the site store; sheeting becomes erection items; tools and equipment become custody.') : L('الاستلام بيعمل سند إضافة في حركة المخزن لكل صنف، مربوط بأمر الشراء والمشروع.', 'Receipt posts store movements linked to the PO and project.')}
        ${L('إشعار التسليم بيظهر عند المشتريات والحسابات.', 'The delivery note shows to procurement and accounts.')}</p>`,
    foot: `<button class="btn green" id="r-ok">${L('تأكيد الاستلام', 'Confirm receipt')}</button>` });
  $('#r-ok', m.el).onclick = async () => {
    const sup = (S.suppliers || []).find(s => s.id === p.supplier_id), dn = $('#r-dn', m.el).value.trim(), f = $('#r-dnf', m.el).files[0];
    const rows = open.map((l, i) => ({ l, q: Number($(`[data-i="${i}"]`, m.el).value), heat: ($(`[data-h="${i}"]`, m.el)?.value || '').trim() || null })).filter(x => x.q > 0);
    const mtcF = [...($('#r-mtc', m.el)?.files || [])];
    if (!dn) return toast(L('اكتب رقم إشعار التسليم', 'Enter the delivery note no.'), true); if (!f && !p.dn_path) return toast(L('ارفع صورة إشعار التسليم', 'Attach the delivery note'), true);
    if (rows.some(x => isNaN(x.q))) return toast(L('رقم غير صحيح', 'Invalid number'), true);
    if (!rows.length) return toast(L('اكتب كمية الاستلام', 'Enter the quantities'), true);
    if (rows.some(x => x.q > nz(x.l.qty) - nz(x.l.received) + 1e-9) && !(await confirmBox(L('في كمية أكبر من المتبقي في أمر الشراء. تكمل؟', 'Some quantity is more than what is left on the PO. Continue?')))) return;
    if (steel && (rows.some(x => !x.heat) || !mtcF.length) && !(await confirmBox(L('في حديد من غير Heat No. أو من غير شهادة المطحنة (MTC). مشاريع أرامكو والاستشاريين بتطلبهم. تكمل برضه؟', 'Some steel has no heat number or no mill certificate (MTC). Aramco and consultants ask for them. Continue anyway?')))) return;
    $('#r-ok', m.el).disabled = true;
    try {
      const perPiece = l => l.unit === 'pcs' ? nz(l.unit_price) : l.unit === 'kg' ? nz(l.unit_price) * nz(l.unit_wt) : l.unit === 't' ? nz(l.unit_price) * nz(l.unit_wt) / 1000 : nz(l.unit_price);
      const store = $('#r-store', m.el).value.trim() || null, d = $('#r-date', m.el).value || today();
      // 2.22: files first, then stock movements + receipt record + PO status in ONE server transaction (store_receive)
      let dnPath = null; if (f) dnPath = (await attachFiles(p.project_no || 'PO', 'procurement', [f], { kind: 'dn' }))[0];
      const mtcPath = mtcF.length ? (await attachFiles(p.project_no || 'PO', 'procurement', mtcF, { kind: 'mtc' }))[0] : null;
      const ins = rows.map(({ l, q, heat }) => ({ mv_date: d, voucher: 'اضافه', project_no: p.project_no, pr_no: p.pr_no, supplier: sup?.name || p.supplier_name || null, store, dn, po_inv: p.po_no, po_line_id: l.id,
        type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: l.length, code: l.code, descr: l.descr, unit_wt: l.unit_wt, price: perPiece(l), qty_in: q, qty_out: 0, qty_ret: 0, heat_no: heat, mtc_path: mtcPath }));
      // partial receipt: the PO is "received" only when every line is complete (round 10) — each batch is kept in po_receipts
      const full = lines.every(l => { const r = rows.find(x => x.l.id === l.id); return nz(l.received) + (r ? r.q : 0) >= nz(l.qty) - 1e-9; });
      const patch = full ? { received_at: new Date().toISOString(), received_by_name: ME().full_name || null } : {}; if (dnPath) patch.dn_path = dnPath;
      // 2.26 (N32): a factory receipt waits for QC before anything enters the stock; a site receipt is signed by the site receiver
      const sign = await mySign(); if (!sign) { $('#r-ok', m.el).disabled = false; return; }
      const receipt = { rcv_date: d, dn_no: dn, dn_path: dnPath, by_name: ME().full_name || null, site, full, mtc_path: mtcPath, lines: rows.map(({ l, q, heat }) => ({ id: l.id, code: l.code, descr: l.descr, qty: q, unit: l.unit, heat })) };
      if (!site) {
        const doc_no = await sdNo('grn');
        const { error: eg } = await S.sb.from('store_docs').insert({ doc_no, kind: 'grn', project_no: p.project_no, ref_table: 'purchase_orders', ref_id: p.id, status: 'wait_qc', created_by_name: myName(),
          s1_by: S.user.id, s1_name: myName(), s1_at: new Date().toISOString(), s1_role: 'store',
          data: { po_no: p.po_no, supplier: sup?.name || p.supplier_name || null, dn, dn_path: dnPath, mtc_path: mtcPath, store, date: d, moves: ins, patch, receipt, cat: p.category || pr?.category || null, sub: pr?.sub || null,
            lines: rows.map(({ l, q, heat }) => ({ line_id: l.id, code: l.code, descr: l.descr, qty: q, unit: l.unit, heat, unit_wt: l.unit_wt })) } }); if (eg) throw eg;
        await notify(['qa', 'dept:qa'], `📥 ${doc_no} — ${p.po_no} ${p.project_no || ''}: ${L('استلام من المورد مستني فحص QC قبل ما يدخل المخزن', 'a supplier delivery waits for QC before entering the stock')} (${rows.length} ${L('بند', 'lines')})`, { project_no: p.project_no, kind: 'grnqc' });
        await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${doc_no} — ${L('اتستلم في المخزن ومستني QC', 'received, waiting for QC')} — DN ${dn}`);
        m.close(); toast(L('اتسجل الاستلام ✔ — مستني فحص الجودة قبل ما يدخل الرصيد', 'Receipt recorded ✔ — waiting for QC before it enters the stock')); refreshInbox(); openPo(p.id); return;
      }
      const { error } = await S.sb.rpc('store_receive', { p_po_id: p.id, p_moves: ins, p_po_patch: patch, p_receipt: receipt }); if (error) throw error;
      await poRecvExtras(p, pr, rows, site);
      { const doc_no = await sdNo('grn'); await S.sb.from('store_docs').insert({ doc_no, kind: 'grn', project_no: p.project_no, ref_table: 'purchase_orders', ref_id: p.id, status: 'done', created_by_name: myName(),
          s1_by: S.user.id, s1_name: myName(), s1_at: new Date().toISOString(), s1_role: 'site',
          data: { po_no: p.po_no, supplier: sup?.name || p.supplier_name || null, dn, dn_path: dnPath, mtc_path: mtcPath, store, date: d, site: true, lines: rows.map(({ l, q, heat }) => ({ line_id: l.id, code: l.code, descr: l.descr, qty: q, acc: q, unit: l.unit, heat, unit_wt: l.unit_wt })) } }).then(() => {}, e => console.warn(e)); }
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${full ? L('اتستلم بالكامل', 'fully received') : L('استلام جزئي', 'partial receipt')} — DN ${dn}`);
      m.close(); toast(full ? L('تم الاستلام بالكامل ✔', 'Fully received ✔') : L('استلام جزئي ✔ — أمر الشراء فاضل في الطريق لحد ما يكمل', 'Partial receipt ✔ — the PO stays on the way until complete')); refreshInbox(); openPo(p.id);
    } catch (e) { fail(e); $('#r-ok', m.el).disabled = false; }
  };
}
async function pageStoreIncoming() {
  const [pos, rs] = await Promise.all([fetchAll(() => S.sb.from('v_pos').select('*').in('status', ['approved', 'sent']).order('id', { ascending: false })), fetchAll(() => S.sb.from('stock_reservations').select('*').eq('status', 'pending').order('id')).catch(() => [])]);
  const transit = pos.filter(p => p.delivery_status !== 'received' && p.deliver_to !== 'site');
  const canR = hasR(['storekeeper', 'admin', 'installation']);
  $('#page').innerHTML = `<div class="page-head"><h1>📦 ${L('أوامر شراء في الطريق', 'Purchase orders on the way')}</h1></div>
    <p class="muted">${L('أول ما المشتريات تصدر أمر شراء بيظهر هنا. لما الماتيريال توصل دوس عليه وسجّل الاستلام وارفع إشعار تسليم المورد.', 'Every issued PO shows here. When the material arrives, open it, record the receipt and attach the supplier delivery note.')}</p><div id="si-g"></div>
    ${rs.length ? `<h3 class="sec">🏬 ${L('تحويلات من ستوك رافكو للمشاريع', 'Transfers from RAFCO stock to projects')} (${rs.length})</h3><div id="si-r"></div>` : ''}`;
  grid($('#si-g'), { rows: transit, footer: true, onRow: p => openPo(p.id), cols: [{ key: 'po_no', label: 'PO', f: p => `<b class="ltr">${esc(p.po_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no || '')}</span> ${esc(p.project_name || pname(p.project_no))}` },
    { key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'category', label: L('النوع', 'Type'), f: p => esc(prCatName(p.category || '', null)) }, { key: 'deliver_to', label: L('التسليم', 'Deliver to'), f: p => p.deliver_to === 'site' ? `<span class="pill ret">🏗 ${L('الموقع', 'Site')}</span>` : `<span class="pill gray">${L('المصنع', 'Factory')}</span>` },
    { key: 'eta', label: L('التوريد المتوقع', 'ETA'), f: p => `<span class="num ${(p.eta || p.required_date) && (p.eta || p.required_date) < today() ? 'neg' : ''}">${esc(p.eta || p.required_date || '')}</span>` },
    { key: 'weight_kg', label: L('الوزن t', 'Weight t'), num: true, sum: true, v: p => nz(p.weight_kg) / 1000 }, { key: 'delivery_status', label: L('الحالة', 'Status'), f: p => poPill(p.delivery_status) }] });
  if (rs.length) { grid($('#si-r'), { rows: rs, footer: false, cols: [{ key: 'project_no', label: L('للمشروع', 'To project'), f: r => `<b class="ltr">${esc(r.project_no)}</b> ${esc(pname(r.project_no))}` }, { key: 'descr', label: L('الصنف', 'Item'), f: r => `<span class="ltr">${esc(r.descr || r.code || '')}</span>` },
      { key: 'qty', label: L('الكمية', 'Qty'), num: true }, { key: 'created_by_name', label: L('طلبه', 'By') }, { key: 'x', label: '', f: (r, i) => canR ? `<button class="btn green sm" data-tr="${r.id}">✔ ${L('اتحول', 'Transferred')}</button>` : '' }] });
    $$('[data-tr]').forEach(b => b.onclick = async ev => { ev.stopPropagation(); const r = rs.find(x => x.id === Number(b.dataset.tr));
      if (!(await confirmBox(`${L('تحويل', 'Transfer')} ${fmt(r.qty)} × ${r.descr || r.code} ${L('من ستوك رافكو لمشروع', 'from RAFCO stock to project')} ${r.project_no}?`))) return;
      const base = { mv_date: today(), store: 'RAFCO ALJUBAIL', code: r.code, descr: r.descr, type: r.type, grade: r.grade, thk: r.thk, size: r.size, length: r.length, unit_wt: r.unit_wt, qty_ret: 0 };
      const { error } = await S.sb.from('movements').insert([{ ...base, voucher: 'صرف', project_no: '1001', qty_in: 0, qty_out: r.qty, note: L('تحويل لمشروع', 'Transfer to project') + ' ' + r.project_no },
        { ...base, voucher: 'اضافه', project_no: r.project_no, qty_in: r.qty, qty_out: 0, note: L('تحويل من ستوك رافكو', 'Transfer from RAFCO stock') }]); if (error) return fail(error);
      await S.sb.from('stock_reservations').update({ status: 'done', done_by_name: ME().full_name || null, done_at: new Date().toISOString() }).eq('id', r.id);
      try { if (typeof boltKey === 'function' && boltKey(`${r.descr || ''} ${r.code || ''}`)) await notify(['fabrication', 'dept:fabrication', 'pm'], `🔩 ${r.project_no}: ${L('بولتس المشروع اتحولت من ستوك رافكو — اطلب شحنها', 'the project bolts were transferred from RAFCO stock — request their shipping')} (${r.descr || r.code} × ${fmt(r.qty)})`, { project_no: r.project_no, kind: 'fab' });
        if (r.pr_id) { const { data: left } = await S.sb.from('stock_reservations').select('id').eq('pr_id', r.pr_id).eq('status', 'pending'); if (!(left || []).length) await S.sb.from('purchase_requests').update({ status: 'stock_done' }).eq('id', r.pr_id).eq('status', 'stock'); } } catch (e) { console.warn(e); }
      toast(L('اتحول ✔', 'Transferred ✔')); refreshInbox(); pageStoreIncoming(); }); }
}
const CUS_CAT = { tool: L('عِدد وأدوات', 'Tools'), equipment: L('معدات', 'Equipment'), device: L('أجهزة', 'Devices'), vehicle: L('عربيات', 'Vehicles'), other: L('أخرى', 'Other') };
const CUS_COND = { good: L('سليمة', 'Good'), needs_repair: L('محتاجة صيانة', 'Needs repair'), damaged: L('تالفة', 'Damaged'), lost: L('مفقودة', 'Lost') };
async function pageCustody(view = 'items') {
  const [items, ppl] = await Promise.all([fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).order('id', { ascending: false })), peopleList()]);
  const canE = hasR(['storekeeper', 'admin', 'installation', 'hr']);
  const F = S._cf = S._cf || { h: '', q: '' };
  const byP = {}; items.filter(i => i.holder_type === 'person').forEach(i => { const k = i.holder_name || '—'; (byP[k] = byP[k] || []).push(i); });
  $('#page').innerHTML = `<div class="page-head"><h1>🧰 ${L('العُهد', 'Custody')}</h1><div class="grow"></div>${canE ? `<button class="btn green" id="cu-new">+ ${L('عهدة جديدة', 'New item')}</button>` : ''}<button class="btn ghost" id="cu-dec">🖨 ${L('إقرار عهدة لشخص', 'Custody form for a person')}</button></div>
    <div class="kpis"><div class="kpi"><div class="v">${items.length}</div><div class="l">${L('صنف عهدة', 'custody items')}</div></div><div class="kpi"><div class="v">${items.filter(i => i.holder_type === 'person').length}</div><div class="l">${L('مع أشخاص', 'with people')}</div></div>
      <div class="kpi"><div class="v">${items.filter(i => i.holder_type === 'stock').length}</div><div class="l">${L('في ستوك رافكو / المخزن', 'in RAFCO stock')}</div></div><div class="kpi"><div class="v">${Object.keys(byP).length}</div><div class="l">${L('شخص عنده عهدة', 'people holding custody')}</div></div></div>
    <div class="tabs"><a data-cv="items" class="${view === 'items' ? 'active' : ''}">${L('كل العهد', 'All items')}</a><a data-cv="people" class="${view === 'people' ? 'active' : ''}">${L('حسب الشخص', 'By person')}</a></div>
    <div class="filters"><div><label>${L('مع مين', 'Held by')}</label><select id="cu-h"><option value="">${L('الكل', 'All')}</option><option value="stock" ${F.h === 'stock' ? 'selected' : ''}>${L('ستوك رافكو', 'RAFCO stock')}</option><option value="person" ${F.h === 'person' ? 'selected' : ''}>${L('أشخاص', 'People')}</option></select></div>
      <div><label>${L('بحث', 'Search')}</label><input type="search" id="cu-q" value="${esc(F.q)}"></div></div><div id="cu-g"></div>`;
  $$('[data-cv]').forEach(a => a.onclick = () => pageCustody(a.dataset.cv));
  const holder = i => i.holder_type === 'person' ? `👤 <b>${esc(i.holder_name || '')}</b>` : `🏬 ${L('ستوك', 'Stock')}${i.location ? ' — ' + esc(i.location) : ''}`;
  const draw = () => { F.h = $('#cu-h').value; F.q = $('#cu-q').value.trim().toLowerCase();
    const rows = items.filter(i => (!F.h || i.holder_type === F.h) && (!F.q || [i.name, i.code, i.holder_name, i.project_no].join(' ').toLowerCase().includes(F.q)));
    if (view === 'people') { const g = {}; rows.filter(i => i.holder_type === 'person').forEach(i => { const k = i.holder_name || '—'; const x = g[k] = g[k] || { name: k, n: 0, q: 0, v: 0, list: [] }; x.n++; x.q += nz(i.qty); x.v += nz(i.value) * nz(i.qty); x.list.push(i.name); });
      grid($('#cu-g'), { rows: Object.values(g), footer: true, onRow: r => custodyDeclaration(r.name), cols: [{ key: 'name', label: L('الشخص', 'Person') }, { key: 'n', label: L('أصناف', 'Items'), num: true, sum: true }, { key: 'v', label: L('القيمة التقريبية', 'Approx. value'), num: true, sum: true },
        { key: 'list', label: L('العهد', 'Custody'), f: r => esc(r.list.slice(0, 6).join('، ') + (r.list.length > 6 ? ' …' : '')) }] }); return; }
    grid($('#cu-g'), { rows, footer: true, onRow: i => canE && custodyItem(i), cols: [{ key: 'name', label: L('الصنف', 'Item') }, { key: 'category', label: L('النوع', 'Type'), f: i => esc(CUS_CAT[i.category] || i.category) },
      { key: 'code', label: L('الكود / السيريال', 'Code / serial'), f: i => `<span class="ltr">${esc(i.code || '')}</span>` }, { key: 'qty', label: L('الكمية', 'Qty'), num: true }, { key: 'holder_name', label: L('مع', 'Held by'), f: holder, v: i => i.holder_name || 'Stock' },
      { key: 'project_no', label: L('المشروع / الموقع', 'Project / site'), f: i => `<span class="ltr">${esc(i.project_no || '')}</span>` }, { key: 'since', label: L('من', 'Since'), f: i => `<span class="num">${esc(i.since || '')}</span>` },
      { key: 'condition', label: L('الحالة', 'Condition'), f: i => `<span class="pill ${i.condition === 'good' ? 'in' : 'out'}">${esc(CUS_COND[i.condition] || i.condition || '')}</span>` }] }); };
  $('#cu-h').onchange = draw; $('#cu-q').oninput = draw; draw();
  if ($('#cu-new')) $('#cu-new').onclick = () => custodyItem(null);
  $('#cu-dec').onclick = async () => { const n = await prompt2(L('اسم الشخص', 'Person name'), ''); if (n) custodyDeclaration(n); };
}

// ── from r4b.js ──
Object.assign(CUS_CAT, { machine: L('ماكينات المصنع', 'Factory machines'), appliance: L('أجهزة سكن', 'Housing appliances') });
async function custodyFormNew(h, kind, changes) {
  const items = await fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).eq('holder_type', 'person').eq('employee_id', h.employee_id)).catch(() => []);
  const { data, error } = await S.sb.from('custody_forms').insert({ holder_key: h.key, holder_name: h.name, employee_id: h.employee_id, kind, month: kind === 'monthly' ? monthNow() : null, status: 'pending_sign', changes: changes || null,
    items: items.map(i => ({ id: i.id, name: i.name, code: i.code, qty: i.qty, unit: i.unit, condition: i.condition, project_no: i.project_no, since: i.since, housing_id: i.housing_id })), by_name: myName() }).select().single();
  if (error) throw error; return data;
}
async function custodyFormPrint(f) {
  const its = f.items || [];
  await printPages(`<h2 class="doc-t">${f.kind === 'monthly' ? 'جرد العهدة الشهري — Monthly Custody Check' : 'إقرار استلام عهدة — Custody Acknowledgement'}</h2>
    <p>${f.kind === 'monthly' ? `جرد شهر <b>${esc(f.month || '')}</b> — ` : ''}أقر أنا / <b>${esc(f.holder_name || '')}</b> بأن العهدة الموضحة أدناه في حوزتي بالحالة المذكورة، وأتعهد بالمحافظة عليها وإعادتها عند الطلب أو عند انتهاء العمل.</p>
    <table class="qt"><thead><tr><th>#</th><th>الصنف</th><th>الكود / السيريال</th><th>الكمية</th><th>المشروع / السكن</th><th>من</th><th>الحالة</th></tr></thead><tbody>
    ${its.map((i, k) => `<tr><td>${k + 1}</td><td>${esc(i.name)}</td><td class="ltr">${esc(i.code || '')}</td><td>${fmt(i.qty)} ${esc(i.unit || '')}</td><td>${esc(i.project_no || (i.housing_id ? 'سكن #' + i.housing_id : ''))}</td><td>${esc(i.since || '')}</td><td>${esc(CUS_COND[i.condition] || '')}</td></tr>`).join('')}</tbody></table>
    ${f.changes ? `<p><b>التغييرات / التلفيات:</b> ${esc(f.changes)}</p>` : ''}
    <p class="muted">Form #${f.id} — ${esc(String(f.created_at || '').slice(0, 10))} — ${esc(f.by_name || '')}</p>
    <div class="sign3"><div>المستلم<br>${esc(f.holder_name || '')}</div><div>أمين المخزن</div><div>الاعتماد</div></div>`, `Custody_${f.holder_name}_${f.id}.pdf`, { rtl: true });
}
async function custodyFormSign(f, after) {
  const m = modal({ title: `✍ ${L('رفع النسخة الموقعة', 'Upload the signed copy')} — ${f.holder_name}`, body: `<p>${f.kind === 'monthly' ? L('جرد شهري', 'Monthly check') + ' ' + esc(f.month || '') : L('تسليم عهدة', 'Custody hand-over')} — ${(f.items || []).length} ${L('صنف', 'items')}</p><input type="file" id="cs-f" accept=".pdf,image/*">`,
    foot: `<button class="btn ghost" id="cs-pr">🖨 ${L('طباعة النموذج', 'Print the form')}</button><button class="btn green" id="cs-ok">✔ ${L('رفع الموقّع', 'Upload signed')}</button>` });
  $('#cs-pr', m.el).onclick = () => custodyFormPrint(f);
  $('#cs-ok', m.el).onclick = async () => { const x = $('#cs-f', m.el).files[0]; if (!x) return toast(L('اختار الملف الموقّع', 'Choose the signed file'), true);
    try { const p = (await attachFiles('STORE', 'store', [x], { kind: 'custody_signed', job_id: f.id }))[0];
      await S.sb.from('custody_forms').update({ status: 'signed', signed_path: p, signed_at: new Date().toISOString() }).eq('id', f.id); m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); after && after(); } catch (e) { fail(e); } };
}
async function custodyCheck(h, after) {
  const items = await fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).eq('holder_type', 'person').eq('employee_id', h.employee_id).order('id'));
  const m = modal({ wide: true, title: `☑ ${L('جرد العهدة الشهري', 'Monthly custody check')} — ${h.name} — ${monthNow()}`, body: `<table class="lines"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('الكمية الموجودة', 'Qty found')}</th><th>${L('الحالة', 'Condition')}</th><th>${L('ملاحظة', 'Note')}</th></tr></thead><tbody>
      ${items.map((i, k) => `<tr><td>${esc(i.name)} <span class="ltr muted">${esc(i.code || '')}</span></td><td class="num">${fmt(i.qty)}</td><td><input type="number" data-cq="${k}" value="${nz(i.qty)}" style="width:80px"></td>
        <td><select data-cc="${k}">${Object.entries(CUS_COND).map(([c, v]) => `<option value="${c}" ${c === i.condition ? 'selected' : ''}>${v}</option>`).join('')}</select></td><td><input data-cn="${k}"></td></tr>`).join('')}</tbody></table>`,
    foot: `<button class="btn green" id="cc-ok">✔ ${L('حفظ الجرد واطبع النموذج', 'Save the check & print the form')}</button>` });
  $('#cc-ok', m.el).onclick = async () => { const ch = [], dmg = [];
    try { for (const [k, i] of items.entries()) { const q = nz($(`[data-cq="${k}"]`, m.el).value), c = $(`[data-cc="${k}"]`, m.el).value, n = $(`[data-cn="${k}"]`, m.el).value.trim();
        if (q !== nz(i.qty) || c !== i.condition || n) { ch.push(`${i.name}: ${q !== nz(i.qty) ? `${fmt(i.qty)}→${fmt(q)} ` : ''}${c !== i.condition ? CUS_COND[c] : ''} ${n}`.trim());
          await S.sb.from('custody_items').update({ qty: q, condition: c }).eq('id', i.id);
          await S.sb.from('custody_moves').insert({ custody_id: i.id, action: c === 'lost' ? 'lost' : c === 'damaged' ? 'damaged' : 'check', from_name: h.name, to_name: h.name, employee_id: h.employee_id, qty: q, notes: `${L('جرد شهري', 'monthly check')} ${monthNow()} ${n}`.trim(), by_name: myName() });
          if (['damaged', 'lost'].includes(c) || q < nz(i.qty)) dmg.push(i.name); } }
      const f = await custodyFormNew(h, 'monthly', ch.join(' — ') || null);
      if (dmg.length) await notify('ceo', `🧰 ${L('جرد عهدة', 'Custody check')} ${h.name}: ${L('تلف / نقص في', 'damage / shortage in')} ${dmg.join('، ')}`, { kind: 'custody' });
      m.close(); await custodyFormPrint(f); toast(L('اطبع النموذج ووقّعه وارفعه من "مستني توقيع"', 'Print, sign and upload it from "Pending signature"')); after && after(); } catch (e) { fail(e); } };
}
pageCustody = async function (view) {
  view = view || S._cuv || 'items'; S._cuv = view;
  const [items0, ppl, forms, hs] = await Promise.all([fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).order('id', { ascending: false })), peopleList(),
    fetchAll(() => S.sb.from('custody_forms').select('*').order('id', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('housings').select('id,name')).catch(() => [])]);
  // round 8: vehicles belong to fleet, housing to HR — not shown in the store custody; machines are read-only here (held by the maintenance manager)
  const items = items0.filter(i => i.category !== 'vehicle' && !i.housing_id && i.category !== 'housing');
  const canE = hasR(['storekeeper', 'admin']);
  const holders = {}; items.filter(i => i.holder_type === 'person' && i.employee_id).forEach(i => { const k = 'emp:' + i.employee_id; (holders[k] = holders[k] || { key: k, employee_id: i.employee_id, name: i.holder_name || personName(ppl, i.employee_id), items: [] }).items.push(i); });
  const lastCheck = k => forms.filter(f => f.holder_key === k && f.kind === 'monthly' && f.status === 'signed').sort((a, b) => b.id - a.id)[0];
  const overdue = Object.values(holders).filter(h => { const c = lastCheck(h.key); return !c || daysTo(String(c.signed_at || c.created_at).slice(0, 10)) < -31; });
  const pend = forms.filter(f => f.status === 'pending_sign');
  const hn = Object.fromEntries(hs.map(h => [h.id, h.name]));
  $('#page').innerHTML = `<div class="page-head"><h1>🧰 ${L('العُهد', 'Custody')}</h1><div class="grow"></div>${canE ? `<button class="btn green" id="cu-new">+ ${L('عهدة جديدة', 'New item')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v num">${items.length}</div><div class="l">${L('صنف عهدة', 'custody items')}</div></div><div class="kpi"><div class="v num">${Object.keys(holders).length}</div><div class="l">${L('شخص عنده عهدة', 'people holding custody')}</div></div>
      <div class="kpi" data-cv="sign" style="cursor:pointer"><div class="v num ${pend.length ? 'neg' : ''}">${pend.length}</div><div class="l">${L('مستني توقيع', 'pending signature')}</div></div><div class="kpi" data-cv="check" style="cursor:pointer"><div class="v num ${overdue.length ? 'neg' : ''}">${overdue.length}</div><div class="l">${L('جرد شهري متأخر', 'monthly checks overdue')}</div></div></div>
    <div class="tabs">${[['items', L('كل العهد', 'All items')], ['people', L('حسب الشخص', 'By person')], ['sign', L('مستني توقيع', 'Pending signature')], ['check', L('الجرد الشهري', 'Monthly checks')], ['machines', L('ماكينات المصنع', 'Factory machines')]].map(([k, t]) => `<a data-cv="${k}" class="${k === view ? 'active' : ''}">${t}</a>`).join('')}</div><div id="cu-g"></div>`;
  $$('[data-cv]').forEach(a => a.onclick = () => pageCustody(a.dataset.cv));
  const holder = i => i.holder_type === 'person' ? `👤 <b>${esc(i.holder_name || personName(ppl, i.employee_id))}</b>${i.housing_id ? ' — 🏠 ' + esc(hn[i.housing_id] || '') : ''}` : `🏬 ${L('ستوك', 'Stock')}${i.location ? ' — ' + esc(i.location) : ''}`;
  const G = $('#cu-g'), redraw = () => pageCustody(view);
  if (view === 'items' || view === 'machines') {
    const rows = items.filter(i => view === 'machines' ? i.category === 'machine' : true);
    grid(G, { rows, footer: true, onRow: i => canE && i.category !== 'machine' && custodyItem(i), cols: [{ key: 'name', label: L('الصنف', 'Item') }, { key: 'category', label: L('النوع', 'Type'), f: i => esc(CUS_CAT[i.category] || i.category) },
      { key: 'code', label: L('الكود / السيريال', 'Code / serial'), f: i => `<span class="ltr">${esc(i.code || '')}</span>` }, { key: 'qty', label: L('الكمية', 'Qty'), num: true }, { key: 'holder_name', label: L('مع', 'Held by'), f: holder, v: i => i.holder_name || 'Stock' },
      { key: 'project_no', label: L('المشروع / الموقع', 'Project / site'), f: i => `<span class="ltr">${esc(i.project_no || '')}</span>` }, { key: 'since', label: L('من', 'Since'), f: i => `<span class="num">${esc(i.since || '')}</span>` },
      { key: 'condition', label: L('الحالة', 'Condition'), f: i => `<span class="pill ${i.condition === 'good' ? 'in' : 'out'}">${esc(CUS_COND[i.condition] || i.condition || '')}</span>` }] }); }
  if (view === 'people' || view === 'check') {
    const rows = Object.values(holders).map(h => ({ ...h, n: h.items.length, last: lastCheck(h.key) }));
    grid(G, { rows: view === 'check' ? rows.sort((a, b) => (a.last ? 1 : 0) - (b.last ? 1 : 0)) : rows, footer: false, cols: [{ key: 'name', label: L('الشخص', 'Person'), f: h => `<b>${esc(h.name)}</b>` }, { key: 'n', label: L('أصناف', 'Items'), num: true },
      { key: 'last', label: L('آخر جرد موقّع', 'Last signed check'), f: h => h.last ? `<span class="num">${esc(String(h.last.signed_at || '').slice(0, 10))}</span>` : `<span class="pill out">${L('مفيش', 'none')}</span>` },
      { key: 'od', label: '', f: h => overdue.includes(holders[h.key]) ? `<span class="pill out">⚠ ${L('متأخر', 'overdue')}</span>` : `<span class="pill in">✔</span>` },
      { key: 'x', label: '', f: h => `<button class="btn ghost sm" data-hp="${h.key}">🖨 ${L('النموذج', 'Form')}</button> ${canE ? `<button class="btn green sm" data-hc="${h.key}">☑ ${L('جرد شهري', 'Monthly check')}</button>` : ''}` }] });
    $$('[data-hp]', G).forEach(b => b.onclick = async () => { const h = holders[b.dataset.hp]; const f = await custodyFormNew(h, 'assign'); await custodyFormPrint(f); redraw(); });
    $$('[data-hc]', G).forEach(b => b.onclick = () => custodyCheck(holders[b.dataset.hc], redraw)); }
  if (view === 'sign') grid(G, { rows: pend, footer: false, onRow: f => custodyFormSign(f, redraw), cols: [{ key: 'created_at', label: L('التاريخ', 'Date'), f: f => `<span class="num">${esc(String(f.created_at).slice(0, 10))}</span>` }, { key: 'holder_name', label: L('الشخص', 'Person') },
    { key: 'kind', label: L('النوع', 'Type'), f: f => f.kind === 'monthly' ? L('جرد شهري', 'Monthly check') + ' ' + esc(f.month || '') : L('تسليم', 'Hand-over') }, { key: 'n', label: L('أصناف', 'Items'), num: true, v: f => (f.items || []).length }, { key: 'changes', label: L('تغييرات', 'Changes') }] });
  if ($('#cu-new')) $('#cu-new').onclick = () => custodyItem(null);
};
async function custodyItem(i, opt = {}) {
  const ppl = await peopleList(), mv = i ? await fetchAll(() => S.sb.from('custody_moves').select('*').eq('custody_id', i.id).order('id', { ascending: false })) : [];
  const hs = await fetchAll(() => S.sb.from('housings').select('id,name,supervisor_id')).catch(() => []);
  const ACT = { in: L('دخول', 'In'), assign: L('تسليم لشخص', 'Handed to'), transfer: L('نقل لشخص', 'Transferred'), return: L('رجوع للستوك', 'Returned'), damaged: L('تالفة', 'Damaged'), lost: L('مفقودة', 'Lost'), repair: L('صيانة', 'Repair'), check: L('جرد', 'Check') };
  const cur = i || { category: opt.category || 'tool', qty: 1, condition: 'good', housing_id: opt.housing_id || null };
  const m = modal({ wide: true, title: i ? `🧰 ${i.name}` : L('عهدة جديدة', 'New custody item'), body: `<div class="form-grid">
      <div class="field span2"><label>${L('الصنف', 'Item')} *</label><input id="ci-n" value="${esc(cur.name || '')}"></div><div class="field"><label>${L('النوع', 'Type')}</label><select id="ci-c">${Object.entries(CUS_CAT).map(([k, v]) => `<option value="${k}" ${k === cur.category ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>${L('الماركة', 'Brand')}</label><input id="ci-b" value="${esc(cur.brand || '')}"></div><div class="field"><label>${L('الكود / السيريال', 'Code / serial')}</label><input id="ci-s" value="${esc(cur.code || '')}"></div><div class="field"><label>${L('الكمية', 'Qty')}</label><input type="number" id="ci-q" value="${esc(cur.qty ?? 1)}"></div>
      <div class="field"><label>${L('القيمة للوحدة', 'Unit value')}</label><input type="number" id="ci-v" value="${esc(cur.value ?? '')}"></div><div class="field"><label>${L('الحالة', 'Condition')}</label><select id="ci-k">${Object.entries(CUS_COND).map(([k, v]) => `<option value="${k}" ${k === cur.condition ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>${L('المشروع / الموقع', 'Project / site')}</label><input id="ci-p" value="${esc(cur.project_no || '')}"></div><div class="field"><label>${L('السكن (لأجهزة السكن)', 'Housing (for appliances)')}</label><select id="ci-h"><option value=""></option>${hs.map(h => `<option value="${h.id}" ${h.id === cur.housing_id ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('صورة', 'Photo')}</label><input type="file" id="ci-ph" accept="image/*"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="ci-o" value="${esc(cur.notes || '')}"></div></div>
    <h3 class="sec">${i ? L('مع مين دلوقتي', 'Held by now') + ': ' + (i.holder_type === 'person' ? '👤 <b>' + esc(i.holder_name || '') + '</b>' : '🏬 ' + L('ستوك رافكو', 'RAFCO stock')) : L('تسليم لـ (فاضي = ستوك رافكو)', 'Hand to (empty = RAFCO stock)')}</h3>
    <div class="form-grid"><div class="field span2"><label>${L('الشخص (من HR)', 'Person (from HR)')}</label><select id="ci-to">${personOptions(ppl, opt.employee_id || '')}</select></div></div>
    ${i ? `<div class="nest-btns"><button class="btn green sm" id="ci-as">👤 ${L('تسليم / نقل', 'Hand over / transfer')}</button>${i.holder_type === 'person' ? `<button class="btn ghost sm" id="ci-rt">🏬 ${L('رجوع للستوك', 'Return to stock')}</button>` : ''}<button class="btn ghost sm" id="ci-rp">🔧 ${L('صيانة', 'Repair')}</button><button class="btn ghost sm" id="ci-dm">⚠ ${L('تالفة', 'Damaged')}</button><button class="btn ghost sm" id="ci-ls">✖ ${L('مفقودة', 'Lost')}</button></div>
      <h3 class="sec">${L('الحركات', 'History')}</h3>${mv.length ? `<ul class="flist">${mv.map(x => `<li><span class="num">${esc(x.move_date)}</span> — <b>${esc(ACT[x.action] || x.action)}</b> ${x.from_name ? esc(x.from_name) + ' → ' : ''}${esc(x.to_name || '')} ${x.notes ? '— ' + esc(x.notes) : ''} <span class="muted">${esc(x.by_name || '')}</span></li>`).join('')}</ul>` : ''}` : ''}`,
    foot: `<button class="btn green" id="ci-ok">${L('حفظ', 'Save')}</button>` });
  const val = async () => { const v = { name: $('#ci-n', m.el).value.trim(), category: $('#ci-c', m.el).value, brand: $('#ci-b', m.el).value.trim() || null, code: $('#ci-s', m.el).value.trim() || null, qty: nz($('#ci-q', m.el).value) || 1, value: Number($('#ci-v', m.el).value) || null,
    condition: $('#ci-k', m.el).value, project_no: $('#ci-p', m.el).value.trim() || null, housing_id: Number($('#ci-h', m.el).value) || null, notes: $('#ci-o', m.el).value.trim() || null };
    const ph = $('#ci-ph', m.el).files[0]; if (ph) v.photo_path = (await attachFiles('STORE', 'store', [ph], { kind: 'photo' }))[0]; return v; };
  const by = myName(), after = () => { m.close(); opt.after ? opt.after() : pageCustody(); };
  const sign = async (empId, name) => { const f = await custodyFormNew({ key: 'emp:' + empId, name, employee_id: empId }, 'assign'); toast(L('اطبع إقرار العهدة ووقّعه وارفعه', 'Print the custody form, sign it and upload it')); await custodyFormPrint(f); };
  $('#ci-ok', m.el).onclick = async () => { try { const v = await val(); if (!v.name) return toast(L('اكتب الصنف', 'Enter the item'), true);
      if (i) { const { error } = await S.sb.from('custody_items').update(v).eq('id', i.id); if (error) throw error; return after(); }
      const to = Number($('#ci-to', m.el).value) || null, nm = personName(ppl, to);
      const { data, error } = await S.sb.from('custody_items').insert({ ...v, active: true, since: today(), holder_type: to ? 'person' : 'stock', holder_name: nm || null, employee_id: to }).select().single(); if (error) throw error;
      await S.sb.from('custody_moves').insert({ custody_id: data.id, action: to ? 'assign' : 'in', to_name: nm || L('ستوك رافكو', 'RAFCO stock'), employee_id: to, qty: v.qty, by_name: by });
      if (to) await sign(to, nm); after(); } catch (e) { fail(e); } };
  if (!i) return;
  const move = async (action, patch, to) => { const { error } = await S.sb.from('custody_items').update(patch).eq('id', i.id); if (error) return fail(error);
    await S.sb.from('custody_moves').insert({ custody_id: i.id, action, from_name: i.holder_type === 'person' ? i.holder_name : L('ستوك رافكو', 'RAFCO stock'), to_name: to || null, employee_id: patch.employee_id || null, project_no: i.project_no, qty: i.qty, by_name: by });
    if (['damaged', 'lost'].includes(action)) await notify('ceo', `🧰 ${i.name}: ${action === 'lost' ? L('مفقودة', 'lost') : L('تالفة', 'damaged')} — ${i.holder_name || ''}`, { kind: 'custody' });
    if (patch.employee_id) await sign(patch.employee_id, to); after(); };
  $('#ci-as', m.el).onclick = () => { const to = Number($('#ci-to', m.el).value) || null; if (!to) return toast(L('اختار الشخص', 'Pick the person'), true); const nm = personName(ppl, to);
    move(i.holder_type === 'person' ? 'transfer' : 'assign', { holder_type: 'person', holder_name: nm, employee_id: to, since: today() }, nm); };
  if ($('#ci-rt', m.el)) $('#ci-rt', m.el).onclick = () => move('return', { holder_type: 'stock', holder_name: null, employee_id: null, since: today() }, L('ستوك رافكو', 'RAFCO stock'));
  $('#ci-rp', m.el).onclick = () => move('repair', { condition: 'needs_repair' }, L('صيانة', 'Repair'));
  $('#ci-dm', m.el).onclick = async () => { if (await confirmBox(L('تسجيلها تالفة؟', 'Mark as damaged?'))) move('damaged', { condition: 'damaged' }); };
  $('#ci-ls', m.el).onclick = async () => { if (await confirmBox(L('تسجيلها مفقودة؟', 'Mark as lost?'))) move('lost', { condition: 'lost' }); };
}
async function custodyDeclaration(name) { const ppl = await peopleList(); const p = ppl.find(x => x.name === name); if (!p) return toast(L('الشخص مش في HR', 'Not in HR'), true); const f = await custodyFormNew({ key: 'emp:' + p.id, name, employee_id: p.id }, 'assign'); await custodyFormPrint(f); }

// ── from r4e.js ──
{ const base = receivePo; receivePo = async function (p, lines) {
    const { data: pr } = p.pr_id ? await S.sb.from('purchase_requests').select('*').eq('id', p.pr_id).maybeSingle() : { data: null }; const cat = p.category || pr?.category;
    if (cat === 'apartment' || cat === 'vehicle_rent') return rentalReceive(p, pr, cat);
    await base(p, lines);
    if (cat === 'equipment' && p.deliver_to === 'site') { const { data: p2 } = await S.sb.from('purchase_orders').select('received_at').eq('id', p.id).maybeSingle(); if (!p2?.received_at) return;
      const ex = await fetchAll(() => S.sb.from('site_equipment').select('id').eq('po_id', p.id)).catch(() => []); if (ex.length) return;
      await S.sb.from('site_equipment').insert(lines.map(l => ({ project_no: p.project_no, name: l.descr || l.code || 'Equipment', spec: l.attrs?.spec || null, supplier: p.supplier_name || null, own: !p.rent,
        day_rate: p.rent ? Math.round(nz(l.unit_price) * 100) / 100 || null : null, from_date: today(), po_id: p.id, active: true }))); } }; }
async function rentalReceive(p, pr, cat) {
  const sp = pr?.spec || {};
  const m = modal({ title: `✔ ${L('استلام', 'Receive')} — ${p.po_no} — ${cat === 'apartment' ? L('شقة', 'apartment') : L('عربية إيجار', 'rented vehicle')}`, body: `<div class="form-grid">
      ${cat === 'apartment' ? `<div class="field span2"><label>${L('اسم السكن', 'Housing name')} *</label><input id="rr-n" value="${esc((sp.city || '') + ' — ' + (p.project_no || ''))}"></div><div class="field span2"><label>${L('العنوان', 'Address')}</label><input id="rr-a"></div>
        <div class="field"><label>${L('السعة (أفراد)', 'Capacity')}</label><input type="number" id="rr-c" value="${esc(sp.persons || '')}"></div><div class="field"><label>${L('بداية العقد', 'Lease start')}</label><input type="date" id="rr-s" value="${esc(sp.from || today())}"></div>
        <div class="field"><label>${L('نهاية العقد', 'Lease end')}</label><input type="date" id="rr-e"></div><div class="field"><label>${L('عقد الإيجار', 'Lease contract')}</label><input type="file" id="rr-f"></div>`
      : `<div class="field"><label>${L('رقم اللوحة', 'Plate no.')} *</label><input id="rr-n"></div><div class="field"><label>${L('اسم السواق', 'Driver name')}</label><input id="rr-d"></div><div class="field"><label>${L('رقم السواق', 'Driver phone')}</label><input id="rr-ph"></div>`}</div>`,
    foot: `<button class="btn green" id="rr-ok">✔ ${L('تأكيد الاستلام', 'Confirm receipt')}</button>` });
  $('#rr-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el)?.value.trim() || null; if (!g('rr-n')) return toast(L('كمّل البيانات', 'Complete the data'), true);
    try { await S.sb.from('purchase_orders').update({ received_at: new Date().toISOString(), received_by_name: myName() }).eq('id', p.id);
      if (cat === 'apartment') { const months = { monthly: 1, quarterly: 3, semi: 6, annual: 12 }; let end = g('rr-e'); if (!end && sp.months) { const d = new Date(g('rr-s')); d.setMonth(d.getMonth() + Number(sp.months)); d.setDate(d.getDate() - 1); end = d.toYMD(); }
        const { data: h, error } = await S.sb.from('housings').insert({ name: g('rr-n'), kind: 'apartment', address: g('rr-a'), capacity: Number(g('rr-c')) || null, landlord: p.supplier_name || null, rent: nz(p.total) / Math.max(1, nz(sp.months) || 1), pay_every: sp.pay_every || 'monthly', lease_start: g('rr-s'), lease_end: end, po_id: p.id, project_no: p.project_no, active: true }).select().single(); if (error) throw error;
        const f = $('#rr-f', m.el).files[0]; if (f) await attachFiles('HR', 'hr', [f], { kind: 'lease', job_id: -1000000 - h.id });
        await notify('hr', `🏠 ${L('شقة جديدة اتأجرت للمشروع', 'New apartment rented for project')} ${p.project_no}: ${h.name} — ${L('سكّن الناس فيها', 'house the people')}`, { project_no: p.project_no, kind: 'hr' }); }
      else { const trs = await fetchAll(() => S.sb.from('transport_requests').select('*').eq('rent_po_id', p.id)).catch(() => []);
        for (const t of trs) await S.sb.from('transport_requests').update({ rent_received_at: new Date().toISOString(), rent_vehicle: g('rr-n'), rent_driver: [g('rr-d'), g('rr-ph')].filter(Boolean).join(' — ') || null, status: 'fleet' }).eq('id', t.id);
        if (!trs.length) { const t = (await fetchAll(() => S.sb.from('transport_requests').select('*').eq('rent_pr_id', p.pr_id)).catch(() => []))[0]; if (t) await S.sb.from('transport_requests').update({ rent_po_id: p.id, rent_received_at: new Date().toISOString(), rent_vehicle: g('rr-n'), rent_driver: [g('rr-d'), g('rr-ph')].filter(Boolean).join(' — ') || null, status: 'fleet' }).eq('id', t.id); } }
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('اتستلم', 'received')}`); m.close(); toast(L('تم الاستلام ✔', 'Received ✔')); refreshInbox(); go(S.page); } catch (e) { fail(e); } };
}

// ── from r5.js ──
async function printDN(dn, items) {
  if (!items) items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('dn_id', dn.id).order('mark').order('piece_no'));
  const g = {}; items.forEach(i => { const k = i.mark + '|' + (i.unit || ''); const x = g[k] = g[k] || { mark: i.mark, profile: i.profile, name: i.description, len: i.length_mm, unit: i.kind === 'sheet' ? (i.unit || 'PCS') : 'PCS', qty: 0, w: 0 };
    x.qty += i.kind === 'sheet' ? nz(i.qty) : 1; x.w += nz(i.weight_kg) * (i.kind === 'sheet' ? nz(i.qty) : 1); });
  const rows = Object.values(g), e = v => esc(v ?? ''), d = new Date(dn.dn_date || Date.now());
  await printPages(`<h2 class="doc-t">DELIVERY NOTE — إشعار تسليم</h2>
    <table class="qt terms pg-keep"><tbody><tr><td class="lbl">DATE التاريخ</td><td>${e(d.toDateString())}</td><td class="lbl">SERIAL No. الرقم</td><td><b>${e(dn.dn_no)}</b></td></tr>
      <tr><td class="lbl">PROJECT المشروع</td><td>${e(dn.project_no)} — ${e(pname(dn.project_no))}</td><td class="lbl">Project P.O</td><td>${e(dn.po_ref)}</td></tr>
      <tr><td class="lbl">TO إلى</td><td>${e(dn.to_place)}</td><td class="lbl">Transport req.</td><td>${e(dn.notes)}</td></tr></tbody></table>
    <table class="qt"><thead><tr><th>#</th><th>Part Mark</th><th>Profile</th><th>Length (mm)</th><th>UNIT</th><th>QTY</th><th>Weight (kg)</th><th>NOTES</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${e(r.mark)}</td><td>${e(r.profile || r.name)}</td><td class="r">${fmt(r.len)}</td><td>${e(r.unit)}</td><td class="r">${fmt(r.qty)}</td><td class="r">${fmt(r.w, 1)}</td><td></td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="5" class="r">TOTAL</td><td class="r">${fmt(rows.reduce((a, r) => a + r.qty, 0))}</td><td class="r">${fmt(rows.reduce((a, r) => a + r.w, 0), 1)}</td><td></td></tr></tfoot></table>
    <table class="qt terms pg-keep" style="margin-top:10px"><tbody><tr><td class="lbl">DRIVER NAME اسم السائق</td><td>${e(dn.driver_name)}</td><td class="lbl">IQAMA NO رقم الإقامة</td><td>${e(dn.driver_iqama)}</td></tr>
      <tr><td class="lbl">LICENCE NO رقم الرخصة</td><td>${e(dn.licence_no)}</td><td class="lbl">CONTACT NO الجوال</td><td>${e(dn.driver_phone)}</td></tr>
      <tr><td class="lbl">TRUCK NO رقم اللوحة</td><td>${e(dn.truck_no)}</td><td class="lbl">VEHICLE المركبة</td><td>${e(dn.vehicle_desc)}</td></tr>
      <tr><td class="lbl">REGISTRATION الاستمارة</td><td>${e(dn.reg_no)}</td><td class="lbl">ETA الوصول المتوقع</td><td>${e(dtL(dn.eta))}</td></tr></tbody></table>
    <div class="dn-sign"><div>Inventory Management</div><div>Production Management</div><div>QC Department</div><div>Received by</div><div>Received at site</div></div>`,
    `${dn.project_no} DELIVERY NOTE ${dn.dn_no}.pdf`);
}

// ── from r5b.js ──
{ const baseP = printDN; printDN = async function (dn, items) {
    if (!dn.recv_sign && !dn.recv_name) return baseP(dn, items);
    const e = v => esc(v ?? ''), at = dn.recv_at ? new Date(dn.recv_at) : null;
    const seal = `<div class="recv-seal pg-keep" style="margin-top:8px"><b>RECEIVED AT SITE — تم الاستلام في الموقع</b><table class="qt terms" style="margin-top:4px"><tbody>
      <tr><td rowspan="5" style="width:230px;text-align:center">${dn.recv_sign ? `<img src="${e(dn.recv_sign)}" alt="signature">` : ''}</td><td class="lbl">NAME الاسم</td><td>${e(dn.recv_name)}</td></tr><tr><td class="lbl">POSITION الوظيفة</td><td>${e(dn.recv_role)}</td></tr>
      <tr><td class="lbl">DATE / TIME</td><td>${at ? e(at.toLocaleDateString('en-GB') + ' ' + at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) : ''}</td></tr><tr><td class="lbl">VERIFIED</td><td>${e(VERIF[dn.recv_verified] || '')}</td></tr>
      <tr><td class="lbl">GPS</td><td>${dn.recv_lat != null ? `${fmt(dn.recv_lat, 6)}, ${fmt(dn.recv_lng, 6)} (±${fmt(dn.recv_acc)} m)` : L('لم يتم مشاركة الموقع', 'location not shared')}</td></tr></tbody></table></div>`;
    const op = printPages; printPages = (inner, name, opt) => { printPages = op; return op(inner.replace('<div class="dn-sign">', seal + '<div class="dn-sign">'), name.replace('.pdf', ' - SIGNED.pdf'), opt); };
    try { return await baseP(dn, items); } finally { printPages = op; } }; }

// ── from r6.js ──
async function spareStock(mid) {
  const [man, prs] = await Promise.all([fetchAll(() => S.sb.from('machine_parts').select('*').eq('machine_id', mid).order('id')).catch(() => []),
    fetchAll(() => S.sb.from('purchase_requests').select('id,pr_no,props').eq('category', 'spare_parts')).catch(() => [])]);
  const mine = prs.filter(p => String(p.props?.machine_id) === String(mid)), lines = mine.length ? await fetchAll(() => S.sb.from('pr_lines').select('id,pr_id,descr,unit,ordered,store_qty,received_manual').in('pr_id', mine.map(p => p.id))).catch(() => []) : [];
  const S2 = {}; const k = t => String(t || '').trim().toLowerCase();
  const add = (item, unit) => S2[k(item)] = S2[k(item)] || { item, unit, inn: 0, out: 0, cost: null, src: [] };
  man.forEach(r => { const x = add(r.item, r.unit); if (r.kind === 'in') { x.inn += nz(r.qty); if (r.unit_cost != null) x.cost = nz(r.unit_cost); x.src.push(L('يدوي', 'manual')); } else x.out += nz(r.qty); });
  lines.forEach(l => { const q = nz(l.received_manual ?? l.store_qty); if (!q) return; const x = add(l.descr, l.unit); x.inn += q; x.src.push(mine.find(p => p.id === l.pr_id)?.pr_no || 'PR'); });
  return Object.values(S2).map(x => ({ ...x, bal: x.inn - x.out, src: [...new Set(x.src)].join('، ') }));
}
async function pageStoreParts() {
  const ms = await fetchAll(() => S.sb.from('machines').select('*').eq('active', true).order('code')).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>⚙ ${L('قطع غيار الماكينات', 'Machine spare parts')}</h1></div><p class="muted">${L('لكل ماكينة: القطع اللي في المخزن — اللي اتضافت يدوي + اللي وصلت من أوامر الشراء المربوطة بالماكينة. الصرف للماكينة بيقلل الرصيد ويضيف التكلفة على "تكلفة الصيانة".', 'Per machine: parts in stock — manual entries plus received POs linked to the machine. Issuing reduces stock and adds the cost to the maintenance cost.')}</p><div id="sp-g"></div>`;
  grid($('#sp-g'), { rows: ms, footer: false, onRow: x => spareModal(x), cols: [{ key: 'code', label: L('الكود', 'Code'), f: x => `<b class="ltr">${esc(x.code || '')}</b>` }, { key: 'name', label: L('الماكينة', 'Machine') }, { key: 'location', label: L('المكان', 'Location') },
    { key: 'status', label: L('الحالة', 'Status'), f: x => `<span class="pill ${MC_ST[x.status]?.[1] || 'gray'}">${esc(MC_ST[x.status]?.[0] || x.status)}</span>` }] });
}
async function spareModal(mc) {
  const st = await spareStock(mc.id), ed = isStore() || mntCan();
  const m = modal({ wide: true, title: `⚙ ${mc.code} — ${mc.name}`, body: `<table class="grid"><thead><tr><th>${L('القطعة', 'Part')}</th><th>${L('الوحدة', 'Unit')}</th><th>${L('دخل', 'In')}</th><th>${L('اتصرف', 'Issued')}</th><th>${L('الرصيد', 'Balance')}</th><th>${L('سعر الوحدة', 'Unit cost')}</th><th>${L('المصدر', 'Source')}</th></tr></thead><tbody>
    ${st.map(x => `<tr><td>${esc(x.item)}</td><td>${esc(x.unit || '')}</td><td class="num">${fmt(x.inn)}</td><td class="num">${fmt(x.out)}</td><td class="num"><b>${fmt(x.bal)}</b></td><td class="num">${x.cost == null ? '' : money(x.cost)}</td><td class="muted">${esc(x.src)}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">${L('مفيش قطع غيار للماكينة دي', 'No spare parts for this machine')}</td></tr>`}</tbody></table>`,
    foot: ed ? `<button class="btn ghost" id="sp-add">+ ${L('إضافة قطعة يدوي', 'Add a part manually')}</button>${st.some(x => x.bal > 0) ? `<button class="btn green" id="sp-out">📤 ${L('صرف للماكينة', 'Issue to the machine')}</button>` : ''}` : '' });
  if ($('#sp-add', m.el)) $('#sp-add', m.el).onclick = () => { const f = modal({ title: L('إضافة قطعة غيار', 'Add a spare part'), body: `<div class="form-grid"><div class="field span2"><label>${L('القطعة *', 'Part *')}</label><input id="pa-i" list="pa-dl"><datalist id="pa-dl">${st.map(x => `<option value="${esc(x.item)}">`).join('')}</datalist></div>
      <div class="field"><label>${L('الكمية *', 'Qty *')}</label><input type="number" id="pa-q"></div><div class="field"><label>${L('الوحدة', 'Unit')}</label><input id="pa-u" value="PCS"></div><div class="field"><label>${L('سعر الوحدة', 'Unit cost')}</label><input type="number" step="0.01" id="pa-c"></div><div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="pa-n"></div></div>`, foot: `<button class="btn green" id="pa-ok">${L('حفظ', 'Save')}</button>` });
    $('#pa-ok', f.el).onclick = async () => { const it = $('#pa-i', f.el).value.trim(), q = Number($('#pa-q', f.el).value); if (!it || !(q > 0)) return toast(L('اكتب القطعة والكمية', 'Enter the part and qty'), true);
      const { error } = await S.sb.from('machine_parts').insert({ machine_id: mc.id, kind: 'in', item: it, qty: q, unit: $('#pa-u', f.el).value.trim() || null, unit_cost: Number($('#pa-c', f.el).value) || null, note: $('#pa-n', f.el).value.trim() || null, by_name: myName() }); if (error) return fail(error);
      f.close(); m.close(); spareModal(mc); }; };
  if ($('#sp-out', m.el)) $('#sp-out', m.el).onclick = () => { const av = st.filter(x => x.bal > 0); const f = modal({ title: `📤 ${L('صرف قطعة للماكينة', 'Issue a part')} — ${mc.code}`, body: `<div class="form-grid"><div class="field span2"><label>${L('القطعة', 'Part')}</label><select id="po-i">${av.map((x, i) => `<option value="${i}">${esc(x.item)} (${fmt(x.bal)})</option>`).join('')}</select></div>
      <div class="field"><label>${L('الكمية', 'Qty')}</label><input type="number" id="po-q" value="1"></div><div class="field"><label>${L('سعر الوحدة', 'Unit cost')}</label><input type="number" step="0.01" id="po-c" value="${esc(av[0]?.cost ?? '')}"></div></div>`, foot: `<button class="btn green" id="po-ok">${L('صرف', 'Issue')}</button>` });
    $('#po-i', f.el).onchange = e => { $('#po-c', f.el).value = av[Number(e.target.value)]?.cost ?? ''; };
    $('#po-ok', f.el).onclick = async () => { const x = av[Number($('#po-i', f.el).value)], q = Number($('#po-q', f.el).value), c = Number($('#po-c', f.el).value) || null; if (!x || !(q > 0) || q > x.bal) return toast(L('الكمية أكبر من الرصيد', 'Qty exceeds the balance'), true);
      const { error } = await S.sb.from('machine_parts').insert({ machine_id: mc.id, kind: 'issue', item: x.item, qty: q, unit: x.unit || null, unit_cost: c, by_name: myName() }); if (error) return fail(error);
      await S.sb.from('machine_logs').insert({ machine_id: mc.id, kind: 'parts', parts: `${x.item} × ${q}`, cost: c ? Math.round(c * q * 100) / 100 : null, comment: L('صرف قطع غيار من المخزن', 'Spare parts issued from the store'), by_name: myName() });
      f.close(); m.close(); toast(L('اتصرفت ✔', 'Issued ✔')); spareModal(mc); }; };
}

// ── from r9.js ──
const MAIN_STORE = L('المخزن الرئيسي — رافكو', 'Main store — RAFCO');
async function saveRemnants(pno, used, fresh) {
  const nid = await lastNest(pno);
  for (const code of used) await S.sb.from('remnants').update({ status: 'used', used_project: pno, used_nest_id: nid, used_at: new Date().toISOString() }).eq('code', code).eq('status', 'in_stock');
  const rows = fresh.filter(x => x.length_mm > 0.5).map(x => ({ ...x, status: 'pending_return', source_project: pno, source_nest_id: nid, created_by_name: myName() }));   // 2.26 (N28): in the stock only after production returns them
  if (rows.length) { const { error } = await S.sb.from('remnants').insert(rows); if (error) return fail(error);
    await notify(['storekeeper'], `♻ ${pno}: ${rows.length} ${L('بواقي جديدة من النستنج راجعة لستوك رافكو — اطبع الليبل وعلّمها', 'new nesting remnants back to RAFCO stock — print the labels and mark them')}`, { project_no: pno, kind: 'remnant' }); }
  if (used.length || rows.length) toast(`♻ ${used.length ? used.length + ' ' + L('بواقي اتستخدمت', 'remnants used') : ''} ${rows.length ? rows.length + ' ' + L('بواقي جديدة اتسجلت', 'new remnants recorded') : ''}`);
}
async function pageRemnants() {
  const rs = await fetchAll(() => S.sb.from('remnants').select('*').order('id', { ascending: false })).catch(() => []);
  const RS = { in_stock: [L('في الستوك', 'In stock'), 'in'], reserved: [L('محجوزة', 'Reserved'), 'ret'], used: [L('اتستخدمت', 'Used'), 'gray'], scrap: [L('سكراب', 'Scrap'), 'out'] };
  const dim = x => x.kind === 'plate' ? `PL${fmt(x.thk)} — ${fmt(x.width_mm)} × ${fmt(x.length_mm)}` : `${x.profile_key || ''} — L ${fmt(x.length_mm)}`;
  $('#page').innerHTML = `<div class="page-head"><h1>♻ ${L('بواقي النستنج', 'Nesting remnants')}</h1><div class="grow"></div>${isStore() ? `<button class="btn ghost" id="rm-lb">🏷 ${L('اطبع ليبل اللي لسه متعلّمتش', 'Print labels for unmarked')}</button>` : ''}</div>
    <p class="muted">${L('كل باقي لوح أو قطاع من النستنج بياخد كود لوحده وبيرجع لستوك رافكو، والنستنج الجاي بيستخدمه الأول. اطبع الليبل (فيه QR) والزقه وعلّم "متعلّم".', 'Every plate / profile remnant gets its own code and goes back to RAFCO stock; the next nesting uses it first. Print the QR label, stick it and mark it.')}</p><div id="rm-g"></div>`;
  grid($('#rm-g'), { rows: rs, footer: true, cols: [{ key: 'code', label: L('الكود', 'Code'), f: x => `<b class="ltr">${esc(x.code)}</b>` }, { key: 'kind', label: L('النوع', 'Kind'), f: x => x.kind === 'plate' ? L('لوح', 'Plate') : L('قطاع', 'Profile') },
    { key: 'd', label: L('المقاس mm', 'Size mm'), f: x => `<span class="ltr">${esc(dim(x))}</span>` }, { key: 'weight_kg', label: L('الوزن kg', 'Weight kg'), num: true, sum: true },
    { key: 'source_project', label: L('من مشروع', 'From project'), f: x => `<span class="ltr">${esc(x.source_project || '')}</span>` },
    { key: 'heat_no', label: 'Heat No.', f: x => `<span class="ltr">${esc(x.heat_no || '')}</span>${isStore() && x.status === 'in_stock' ? ` <span class="link" data-ht="${x.id}">✎</span>` : ''}` }, { key: 'status', label: L('الحالة', 'Status'), f: x => `<span class="pill ${RS[x.status]?.[1]}">${esc(RS[x.status]?.[0] || x.status)}</span>${x.used_project ? ' → ' + esc(x.used_project) : ''}` },
    { key: 'labeled', label: L('متعلّم', 'Marked'), f: x => x.labeled ? `<span class="pill in">✔</span>` : (isStore() && x.status === 'in_stock' ? `<button class="btn green sm" data-lb="${x.id}">✔ ${L('اتعلّم', 'Marked')}</button>` : `<span class="pill out">—</span>`) }] });
  $$('[data-ht]').forEach(b => b.onclick = async ev => { ev.stopPropagation(); const x = rs.find(y => y.id === Number(b.dataset.ht)); const h = await prompt2('Heat No.', x.heat_no || ''); if (h === null) return;
    const { error } = await S.sb.from('remnants').update({ heat_no: h.trim() || null }).eq('id', x.id); if (error) return fail(error); pageRemnants(); });
  $$('[data-lb]').forEach(b => b.onclick = async ev => { ev.stopPropagation(); await S.sb.from('remnants').update({ labeled: true, labeled_at: new Date().toISOString(), labeled_by_name: myName() }).eq('id', Number(b.dataset.lb)); pageRemnants(); });
  if ($('#rm-lb')) $('#rm-lb').onclick = () => { const xs = rs.filter(x => !x.labeled && x.status === 'in_stock'); if (!xs.length) return toast(L('كله متعلّم', 'All marked'));
    printDoc(`<div class="rm-labels">${xs.map(x => `<div class="rm-lab"><div class="ti-qr">${qrSvg(`${x.code} | ${dim(x)} | ${x.grade || ''} | ${x.source_project || ''}${x.heat_no ? ' | HEAT ' + x.heat_no : ''}`, 3)}</div><div><b class="ltr">${esc(x.code)}</b><div class="ltr">${esc(dim(x))}</div><div class="ltr">${esc(x.grade || '')} — ${fmt(x.weight_kg, 1)} kg</div><div>RAFCO — ${esc(x.source_project || '')}</div></div></div>`).join('')}</div>`, 'Remnant labels.pdf'); };
}
function sealModal(title, lines) {
  return new Promise(res => { let done = false;
    const m = modal({ wide: true, title, body: `${lines}<h3 class="sec">✍ ${L('توقيع المستلم', 'Receiver signature')} — ${esc(ME().full_name || '')}</h3><div class="sig-wrap" id="ps-sig"><canvas></canvas><div class="sig-hint">${L('امضي هنا بصباعك', 'Sign here with your finger')}</div></div>
      <div style="margin-top:6px"><span class="link" id="ps-clr">${L('امسح التوقيع', 'Clear')}</span></div><p class="muted">${L('بعد التوقيع: بصمة / Face ID أو باسورد الحساب، والموقع الجغرافي إجباري.', 'After signing: fingerprint / Face ID or password; location is required.')}</p>`,
      foot: `<button class="btn green" id="ps-ok">✔ ${L('وقّع وكمّل الاستلام', 'Sign and continue')}</button>`, onClose: () => { if (!done) res(null); } });
    const pad = sigPad($('#ps-sig', m.el)); $('#ps-clr', m.el).onclick = () => pad.clear();
    $('#ps-ok', m.el).onclick = async () => { if (pad.empty()) return toast(L('امضي الأول', 'Sign first'), true); const b = $('#ps-ok', m.el); b.disabled = true;
      let how = await deviceVerify(); if (!how) how = await passwordVerify(); if (!how) { b.disabled = false; return toast(L('لازم تأكيد هويتك', 'Identity confirmation is required'), true); }
      const gps = await getGPS(); if (!gps) { b.disabled = false; return toast(L('الموقع الجغرافي إجباري — فعّل اللوكيشن وحاول تاني', 'Location is required — turn it on and try again'), true); }
      done = true; const sign = pad.data(); m.el.remove(); res({ how, gps, sign }); }; });
}
{ const base = receivePo; receivePo = async function (p, lines) {
    const cat = p.category; if (p.deliver_to !== 'site' || ['apartment', 'vehicle_rent'].includes(cat)) return base(p, lines);
    if (!(await siteCan(p.project_no))) return toast(L('الاستلام في الموقع للمهندس أو المشرف المتعيّن على المشروع بس', 'Only the engineer / supervisor assigned to this project can receive at site'), true);
    const open = lines.filter(l => nz(l.qty) - nz(l.received) > 0);
    const seal = await sealModal(`📥 ${L('استلام في الموقع', 'Receive at site')} — ${p.po_no}`, `<p>${esc(p.supplier_name || '')} — ${esc(p.project_no)} ${esc(pname(p.project_no))}</p><ul class="flist">${open.map(l => `<li class="ltr">${esc(l.code || '')} ${esc(l.descr || '')} — ${fmt(nz(l.qty) - nz(l.received))} ${esc(l.unit || '')}</li>`).join('')}</ul>`);
    if (!seal) return;
    await base(p, lines);
    const { data: p2 } = await S.sb.from('purchase_orders').select('*').eq('id', p.id).maybeSingle(); if (!p2) return;   // partial receipts are sealed too (round 10)
    const team = await teamOf(p.project_no), me = team.find(t => t.profile_id === S.user?.id && t.role !== 'worker');
    const patch = { recv_sign: seal.sign, recv_role: me ? TROLE[me.role] : (ROLE_AR[ME().role] || ME().role), recv_verified: seal.how, recv_lat: seal.gps.lat, recv_lng: seal.gps.lng, recv_acc: seal.gps.acc };
    await S.sb.from('purchase_orders').update(patch).eq('id', p.id);
    await notify(['procurement'], `🧾 ${p.po_no} ${p.project_no}: ${L('اتستلم في الموقع بالتوقيع — ارفع فاتورة المورد للحسابات', 'received at site and signed — attach the supplier invoice for accounts')}`, { project_no: p.project_no, kind: 'proc' });
    const at = new Date();
    printDoc(`<h2 class="doc-t">SITE RECEIPT — ${esc(p.po_no)}</h2><p>${esc(p.supplier_name || '')} — ${esc(p.project_no)} ${esc(pname(p.project_no))}</p>
      <table class="qt"><thead><tr><th>Code</th><th>Description</th><th>Qty</th><th>Unit</th></tr></thead><tbody>${open.map(l => `<tr><td>${esc(l.code || '')}</td><td>${esc(l.descr || '')}</td><td class="r">${fmt(nz(l.qty) - nz(l.received))}</td><td>${esc(l.unit || '')}</td></tr>`).join('')}</tbody></table>
      <div class="recv-seal pg-keep" style="margin-top:8px"><b>RECEIVED AT SITE — تم الاستلام في الموقع</b><table class="qt terms" style="margin-top:4px"><tbody>
      <tr><td rowspan="5" style="width:230px;text-align:center"><img src="${esc(seal.sign)}" alt="signature"></td><td class="lbl">NAME الاسم</td><td>${esc(ME().full_name || '')}</td></tr><tr><td class="lbl">POSITION الوظيفة</td><td>${esc(patch.recv_role || '')}</td></tr>
      <tr><td class="lbl">DATE / TIME</td><td>${esc(at.toLocaleDateString('en-GB') + ' ' + at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}</td></tr><tr><td class="lbl">VERIFIED</td><td>${esc(VERIF[seal.how] || '')}</td></tr>
      <tr><td class="lbl">GPS</td><td>${fmt(seal.gps.lat, 6)}, ${fmt(seal.gps.lng, 6)} (±${fmt(seal.gps.acc)} m)</td></tr></tbody></table></div>`, `${p.po_no} Site receipt - SIGNED.pdf`);
  }; }
{ const base = receivePo; receivePo = async function (p, lines) {
    const before = (await S.sb.from('purchase_orders').select('received_at').eq('id', p.id).maybeSingle()).data?.received_at;
    await base(p, lines);
    const { data: p2 } = await S.sb.from('purchase_orders').select('received_at,category,pr_id').eq('id', p.id).maybeSingle(); if (!p2?.received_at || p2.received_at === before) return;
    try { await afterReceipt({ ...p, ...p2 }, lines); } catch (e) { console.warn(e); }
  }; }
async function afterReceipt(p, lines) {
  const pno = p.project_no;
  // 26: shortages of this project covered by this PO
  const sh = pno ? await fetchAll(() => S.sb.from('mat_req_lines').select('*, mat_requests!inner(project_no,mr_no,id)').eq('status', 'short').eq('mat_requests.project_no', pno)).catch(() => []) : [];
  const ids = new Set(lines.map(l => l.id)), codes = new Set(lines.map(l => l.code).filter(Boolean));
  const cov = sh.filter(l => (l.po_line_id && ids.has(l.po_line_id)) || (l.code && codes.has(l.code)) || (l.pr_id && l.pr_id === p.pr_id) || (l.pr_line_id && lines.some(x => x.pr_line_id === l.pr_line_id)));
  for (const l of cov) await S.sb.from('mat_req_lines').update({ status: 'available', covered_at: new Date().toISOString() }).eq('id', l.id);
  if (cov.length) await notify(['fabrication', 'dept:fabrication', 'storekeeper', 'pm'], `✔ ${pno} ${p.po_no}: ${L('وصل الناقص', 'the shortage arrived')} (${cov.length}) — ${L('اصرفه', 'issue it')}`, { project_no: pno, kind: 'matreq_s', ref: cov[0].mat_requests?.id });
  // 27 / 29: site requests closed by the receipt
  const srs = pno ? await fetchAll(() => S.sb.from('site_requests').select('*').eq('project_no', pno).in('status', ['open', 'po', 'short'])).catch(() => []) : [];
  for (const r of srs) { if ((r.pr_id && r.pr_id === p.pr_id) || (r.kind === 'sheeting' && p.category === 'sheeting' && p.deliver_to === 'site')) {
    await S.sb.from('site_requests').update({ status: 'closed', po_id: p.id, closed_at: new Date().toISOString() }).eq('id', r.id);
    await notify(['pm', 'procurement', 'dept:installation'], `✔ ${r.sr_no} ${pno}: ${r.kind === 'sheeting' ? L('الشيتنج وصل الموقع', 'sheeting arrived at site') : L('الباقي وصل الموقع', 'the remainder arrived at site')}`, { project_no: pno, kind: 'sitereq', ref: r.id }); } }
  // 30: spare parts → "into spare parts"
  if (p.category === 'spare_parts') sparePlace(p, lines);
}
async function pageStoreParts2(view) {
  view = view || S._spv || 'parts'; S._spv = view; await loadOLock();
  if (view === 'machines') { await pageStoreParts(); $('#page .page-head')?.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="sp-back">⚙ ${L('مخزن قطع الغيار', 'Spare parts store')}</button>`); $('#sp-back').onclick = () => pageStoreParts2('parts'); return; }
  const ps = await fetchAll(() => S.sb.from('v_spare_stock').select('*').eq('active', true).order('code')).catch(() => []);
  const ed = isStore() || mntCan(), locked = !!OLOCK.spare;
  $('#page').innerHTML = `<div class="page-head"><h1>⚙ ${L('مخزن قطع الغيار', 'Spare parts store')}</h1><div class="grow"></div>
      ${ed ? `<button class="btn green" id="sp-new">+ ${L('قطعة غيار', 'Spare part')}</button>${locked ? '' : `<button class="btn ghost" id="sp-xl">📥 ${L('استيراد Excel (رصيد افتتاحي)', 'Import Excel (opening stock)')}</button>`}` : ''}
      ${mntCan() ? `<button class="btn ghost" id="sp-pr">🛒 ${L('طلب شراء قطع غيار', 'Spare parts PR')}</button>` : ''}<button class="btn ghost" id="sp-m">🏭 ${L('حسب الماكينة (القديم)', 'By machine (old)')}</button></div>
    <p class="muted">${L('مخزن مستقل لقطع الغيار من غير ما يكون ليها ماكينة. الإضافة: يدوي كرصيد افتتاحي (لحد ما المدير يقفله من الإعدادات) أو من استلام أوامر الشراء ("تسكين على قطع الغيار"). الصرف لماكينة بيتحسب على تكلفة صيانتها. طلب الشراء من مدير الصيانة بس.', 'A store of its own. Additions: manual as opening stock (until the CEO locks it) or from PO receipts. Issuing to a machine adds to its maintenance cost. Only the maintenance manager raises the PR.')}</p>
    ${locked ? `<div class="msg wait">🔒 ${L('الرصيد الافتتاحي مقفول — الإضافة من استلام أوامر الشراء بس', 'Opening stock is locked — additions only from PO receipts')}</div>` : ''}<div id="sp-g"></div>`;
  grid($('#sp-g'), { rows: ps, footer: true, onRow: x => sparePart(x), cols: [{ key: 'code', label: L('الكود', 'Code'), f: x => `<b class="ltr">${esc(x.code)}</b>` }, { key: 'name', label: L('القطعة', 'Part') }, { key: 'part_no', label: L('رقم القطعة', 'Part no.'), f: x => `<span class="ltr">${esc(x.part_no || '')}</span>` },
    { key: 'unit', label: L('الوحدة', 'Unit') }, { key: 'balance', label: L('الرصيد', 'Balance'), num: true, f: x => `<b class="num ${x.min_qty != null && nz(x.balance) <= nz(x.min_qty) ? 'neg' : ''}">${fmt(x.balance)}</b>` }, { key: 'unit_cost', label: L('سعر الوحدة', 'Unit cost'), num: true },
    { key: 'location', label: L('المكان', 'Location') }, { key: 'opening', label: '', f: x => x.opening ? `<span class="pill gray">${L('رصيد افتتاحي', 'Opening stock')}</span>` : '' }] });
  $('#sp-m').onclick = () => pageStoreParts2('machines');
  if ($('#sp-new')) $('#sp-new').onclick = () => sparePart(null);
  if ($('#sp-pr')) $('#sp-pr').onclick = () => prForm({ category: 'spare_parts', dept: 'maintenance', project_no: 'MNT' }, [{ unit: 'PCS' }]);
  if ($('#sp-xl')) $('#sp-xl').onclick = () => xlImport(L('استيراد قطع الغيار', 'Import spare parts'), 'name, part_no, brand, unit, qty, unit_cost, min_qty, location', async rows => {
    for (const r of rows) { const { data: p, error } = await S.sb.from('spare_parts').insert({ name: r.name, part_no: r.part_no || null, brand: r.brand || null, unit: r.unit || 'PCS', unit_cost: Number(r.unit_cost) || null, min_qty: Number(r.min_qty) || null, location: r.location || null, opening: true, created_by_name: myName() }).select().single(); if (error) throw error;
      if (Number(r.qty) > 0) await S.sb.from('spare_moves').insert({ part_id: p.id, kind: 'in', qty: Number(r.qty), unit_cost: Number(r.unit_cost) || null, opening: true, note: L('رصيد افتتاحي', 'Opening stock'), by_name: myName() }); }
    pageStoreParts2('parts'); });
}
async function sparePart(x) {
  await loadOLock(); const locked = !!OLOCK.spare, ed = isStore() || mntCan();
  const [mv, ms] = await Promise.all([x ? fetchAll(() => S.sb.from('spare_moves').select('*').eq('part_id', x.id).order('id', { ascending: false })) : [], fetchAll(() => S.sb.from('machines').select('id,code,name').eq('active', true).order('code')).catch(() => [])]);
  const m = modal({ wide: true, title: x ? `⚙ ${x.code} — ${x.name}` : L('قطعة غيار جديدة', 'New spare part'), body: `<div class="form-grid"><div class="field span2"><label>${L('القطعة', 'Part')} *</label><input id="pp-n" value="${esc(x?.name || '')}"></div>
      <div class="field"><label>${L('رقم القطعة', 'Part no.')}</label><input id="pp-pn" value="${esc(x?.part_no || '')}"></div><div class="field"><label>${L('الماركة', 'Brand')}</label><input id="pp-b" value="${esc(x?.brand || '')}"></div>
      <div class="field"><label>${L('الوحدة', 'Unit')}</label><input id="pp-u" value="${esc(x?.unit || 'PCS')}"></div><div class="field"><label>${L('حد أدنى', 'Min qty')}</label><input type="number" id="pp-min" value="${esc(x?.min_qty ?? '')}"></div>
      <div class="field"><label>${L('المكان', 'Location')}</label><input id="pp-l" value="${esc(x?.location || '')}"></div><div class="field"><label>${L('سعر الوحدة', 'Unit cost')}</label><input type="number" step="0.01" id="pp-c" value="${esc(x?.unit_cost ?? '')}"></div>
      ${!x && !locked ? `<div class="field"><label>${L('رصيد افتتاحي', 'Opening qty')}</label><input type="number" id="pp-q"></div>` : ''}</div>
    ${x ? `<p>${L('الرصيد', 'Balance')}: <b class="num">${fmt(x.balance)}</b> ${esc(x.unit || '')}</p><h3 class="sec">${L('الحركات', 'History')}</h3><ul class="flist">${mv.map(v => `<li><span class="num">${esc(String(v.created_at).slice(0, 10))}</span> — <b>${v.kind === 'in' ? L('دخل', 'In') : v.kind === 'issue' ? L('اتصرف', 'Issued') : L('تسوية', 'Adjust')}</b> ${fmt(v.qty)}${v.machine_id ? ' → ' + esc((ms.find(q => q.id === v.machine_id) || {}).code || '') : ''}${v.opening ? ' — ' + L('رصيد افتتاحي', 'opening') : ''} ${v.note ? '— ' + esc(v.note) : ''} <span class="muted">${esc(v.by_name || '')}</span></li>`).join('')}</ul>` : ''}`,
    foot: ed ? `<button class="btn green" id="pp-ok">${L('حفظ', 'Save')}</button>${x && !locked ? `<button class="btn ghost" id="pp-in">+ ${L('رصيد افتتاحي', 'Opening stock')}</button>` : ''}${x && nz(x.balance) > 0 ? `<button class="btn green" id="pp-out">📤 ${L('صرف لماكينة', 'Issue to a machine')}</button>` : ''}` : '' });
  const done = () => { m.close(); pageStoreParts2('parts'); };
  $('#pp-ok', m.el)?.addEventListener('click', async () => { const g = id => $('#' + id, m.el)?.value.trim(); if (!g('pp-n')) return toast(L('اكتب اسم القطعة', 'Enter the part name'), true);
    const row = { name: g('pp-n'), part_no: g('pp-pn') || null, brand: g('pp-b') || null, unit: g('pp-u') || 'PCS', min_qty: Number(g('pp-min')) || null, location: g('pp-l') || null, unit_cost: Number(g('pp-c')) || null };
    if (x) { const { error } = await S.sb.from('spare_parts').update(row).eq('id', x.id); if (error) return fail(error); return done(); }
    const { data: p, error } = await S.sb.from('spare_parts').insert({ ...row, opening: Number(g('pp-q')) > 0, created_by_name: myName() }).select().single(); if (error) return fail(error);
    if (Number(g('pp-q')) > 0) await S.sb.from('spare_moves').insert({ part_id: p.id, kind: 'in', qty: Number(g('pp-q')), unit_cost: row.unit_cost, opening: true, note: L('رصيد افتتاحي', 'Opening stock'), by_name: myName() }); done(); });
  $('#pp-in', m.el)?.addEventListener('click', async () => { const q = Number(await prompt2(L('كمية الرصيد الافتتاحي', 'Opening qty'))); if (!(q > 0)) return;
    const { error } = await S.sb.from('spare_moves').insert({ part_id: x.id, kind: 'in', qty: q, unit_cost: x.unit_cost, opening: true, note: L('رصيد افتتاحي', 'Opening stock'), by_name: myName() }); if (error) return fail(error);
    await S.sb.from('spare_parts').update({ opening: true }).eq('id', x.id); done(); });
  $('#pp-out', m.el)?.addEventListener('click', () => { const f = modal({ title: `📤 ${x.code} — ${x.name}`, body: `<div class="form-grid"><div class="field span2"><label>${L('الماكينة', 'Machine')} *</label><select id="po-m"><option value=""></option>${ms.map(q => `<option value="${q.id}">${esc(q.code)} — ${esc(q.name)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('الكمية', 'Qty')}</label><input type="number" id="po-q" value="1"></div><div class="field"><label>${L('سعر الوحدة', 'Unit cost')}</label><input type="number" step="0.01" id="po-c" value="${esc(x.unit_cost ?? '')}"></div></div>`, foot: `<button class="btn green" id="po-ok">📤 ${L('صرف', 'Issue')}</button>` });
    $('#po-ok', f.el).onclick = async () => { const mid = Number($('#po-m', f.el).value), q = Number($('#po-q', f.el).value), c = Number($('#po-c', f.el).value) || null; if (!mid || !(q > 0) || q > nz(x.balance) + 1e-9) return toast(L('اختار الماكينة والكمية (مش أكتر من الرصيد)', 'Pick the machine and a qty within the balance'), true);
      const { error } = await S.sb.from('spare_moves').insert({ part_id: x.id, kind: 'issue', qty: q, unit_cost: c, machine_id: mid, by_name: myName() }); if (error) return fail(error);
      await S.sb.from('machine_parts').insert({ machine_id: mid, kind: 'issue', item: `${x.code} ${x.name}`, qty: q, unit: x.unit || null, unit_cost: c, note: L('من مخزن قطع الغيار', 'from the spare parts store'), by_name: myName() });
      await S.sb.from('machine_logs').insert({ machine_id: mid, kind: 'parts', parts: `${x.code} ${x.name} × ${q}`, cost: c ? Math.round(c * q * 100) / 100 : null, comment: L('صرف قطع غيار من المخزن', 'Spare parts issued from the store'), by_name: myName() });
      f.close(); toast(L('اتصرفت ✔ — اتحسبت على تكلفة صيانة الماكينة', 'Issued ✔ — added to the machine maintenance cost')); done(); }; });
}
async function sparePlace(p, lines) {
  const ps = await fetchAll(() => S.sb.from('spare_parts').select('id,code,name,part_no').eq('active', true).order('code')).catch(() => []);
  const ls = lines.filter(l => nz(l.qty) > 0);
  const m = modal({ wide: true, title: `⚙ ${L('تسكين على قطع الغيار', 'Place into spare parts')} — ${p.po_no}`, body: `<p class="muted">${L('اختار لكل بند القطعة اللي في المخزن أو "قطعة جديدة".', 'Pick the stock part for each line, or "new part".')}</p>
    <table class="grid"><thead><tr><th>${L('البند', 'Line')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('القطعة', 'Part')}</th></tr></thead><tbody>
    ${ls.map((l, i) => `<tr><td class="ltr">${esc(l.descr || l.code || '')}</td><td><input data-q="${i}" value="${nz(l.received) || nz(l.qty)}" style="width:80px" class="ltr"></td><td><select data-p="${i}"><option value="new">+ ${L('قطعة جديدة', 'New part')}</option>${ps.map(x => `<option value="${x.id}" ${String(x.name).toLowerCase() === String(l.descr || '').toLowerCase() ? 'selected' : ''}>${esc(x.code)} — ${esc(x.name)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>`,
    foot: `<button class="btn green" id="sl-ok">⚙ ${L('سكّن', 'Place')}</button>` });
  $('#sl-ok', m.el).onclick = async () => { try { for (const [i, l] of ls.entries()) { const q = Number($(`[data-q="${i}"]`, m.el).value); if (!(q > 0)) continue; let pid = $(`[data-p="${i}"]`, m.el).value;
        if (pid === 'new') { const { data, error } = await S.sb.from('spare_parts').insert({ name: l.descr || l.code || 'Part', unit: l.unit || 'PCS', unit_cost: nz(l.unit_price) || null, created_by_name: myName() }).select().single(); if (error) throw error; pid = data.id; }
        const { error } = await S.sb.from('spare_moves').insert({ part_id: Number(pid), kind: 'in', qty: q, unit_cost: nz(l.unit_price) || null, po_id: p.id, pr_line_id: l.pr_line_id || null, note: p.po_no, by_name: myName() }); if (error) throw error; }
      m.close(); toast(L('اتسكنت على قطع الغيار ✔', 'Placed into spare parts ✔')); } catch (e) { fail(e); } };
}
{ const base = pageCustody; pageCustody = async function (view) {
    await loadOLock(); await base(view);
    const canE = hasR(['storekeeper', 'admin']), lockAll = OLOCK.tools && OLOCK.devices;
    if (lockAll) $('#cu-new')?.remove();
    if (canE && !lockAll) $('#page .page-head')?.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="cu-xl">📥 ${L('استيراد Excel', 'Import Excel')}</button>`);
    if (OLOCK.tools || OLOCK.devices) $('#page .page-head')?.insertAdjacentHTML('afterend', `<div class="msg wait">🔒 ${L('الرصيد الافتتاحي مقفول لـ', 'Opening stock locked for')}: ${[OLOCK.tools && L('العِدد', 'tools'), OLOCK.devices && L('الأجهزة', 'devices')].filter(Boolean).join('، ')} — ${L('الإضافة من استلام أوامر الشراء بس', 'additions only from PO receipts')}</div>`);
    $('#cu-xl')?.addEventListener('click', () => xlImport(L('استيراد العهد (رصيد افتتاحي)', 'Import custody (opening stock)'), 'name, category (tool/device/equipment), code, qty, unit, brand, value', async rows => {
      const ok = rows.filter(r => !((r.category || 'tool') === 'tool' && OLOCK.tools) && !(r.category === 'device' && OLOCK.devices));
      const ins = ok.map(r => ({ name: r.name, category: r.category || 'tool', code: r.code ? String(r.code) : null, qty: Number(r.qty) || 1, unit: r.unit || 'pcs', brand: r.brand || null, value: Number(r.value) || null, holder_type: 'stock', location: MAIN_STORE, condition: 'good', active: true, opening: true, since: today() }));
      for (let k = 0; k < ins.length; k += 300) { const { data, error } = await S.sb.from('custody_items').insert(ins.slice(k, k + 300)).select(); if (error) throw error;
        await S.sb.from('custody_moves').insert(data.map(c => ({ custody_id: c.id, action: 'in', to_name: MAIN_STORE, qty: c.qty, notes: L('رصيد افتتاحي — Excel', 'Opening stock — Excel'), by_name: myName() }))); }
      pageCustody(); }));
  }; }

// ── from r11.js ──
function prStockMatch(cat, l, c) {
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
  // 2.34.2 (N94): "same item" (exact) must match EVERY word incl. sizes / numbers (whole words); "close item" (near) needs a real word in common —
  // numbers alone (100, 250, 125µm…) never make a close match, so paint is no longer offered "Angle 100x100". Steel (plates / hot rolled) is matched above by type + size.
  const toks = t => String(t || '').toLowerCase().split(/[^a-z0-9؀-ۿ.]+/).filter(Boolean);
  const all = [...new Set(toks([l.item, l.spec].filter(Boolean).join(' ')).filter(w => w.length > 2 || /\d/.test(w)))];
  const isNum = w => /^[\d.x×]+([a-zµ]{0,3})?$/.test(w), STOP = ['per', 'and', 'the', 'for', 'with', 'from', 'range', 'type', 'size', 'mm'];
  const words = all.filter(w => !isNum(w) && w.length > 2 && !STOP.includes(w));
  if (!words.length) return { exact: null, near: [] };
  const scored = R.map(r => { const ws = new Set(toks(r.descr)); return { r, n: words.filter(w => ws.has(w)).length, all: all.every(w => ws.has(w)) }; });
  const exact = (scored.filter(x => x.all).sort((a, b) => b.n - a.n)[0] || {}).r || null;
  return { exact, near: scored.filter(x => x.n && x.r !== exact).sort((a, b) => b.n - a.n).slice(0, 3).map(x => x.r) };
}
function prStockHint(cat, l, c) {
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
}
const PO_RECV_CTX = ['store_incoming', 'inst_incoming'];
const poMayReceive = from => hasR(['storekeeper', 'installation', 'fleet']) || (isAdm() && PO_RECV_CTX.includes(from));

// ── from r12.js ──
{ const base = prStockHint; prStockHint = function (cat, l, c) {
    if (!nz(l.qty)) return '';
    l._hid = l._hid || ++PRL_N; PRL[l._hid] = l;
    const { exact, near } = prStockMatch(cat, l, c), nr = near.find(r => nz(r.rafco_balance) > 0);
    if (nz(l.store_qty) && l._useNear) { l._stk = l._useNear; const tag = `${L('بديل من الستوك', 'Substitute from stock')}: ${l._useNear.descr || l._useNear.code}`;
      if (!String(l.note || '').includes(tag)) l.note = [String(l.note || '').replace(/(بديل من الستوك|Substitute from stock): [^—]*/g, '').trim(), tag].filter(Boolean).join(' — ');
      return `<span class="pill in" title="${esc(l._useNear.descr || '')}">⇄ ${fmt(nz(l.store_qty))} ${L('بديل من الستوك', 'substitute from stock')}: ${esc(l._useNear.descr || l._useNear.code)}</span><br><b class="num">${fmt(nz(l.qty) - nz(l.store_qty))}</b> ${L('شراء', 'to buy')} <span class="link" data-take="0" data-nr="${l._hid}" data-act="undo">${L('تراجع', 'undo')}</span>`; }
    if (!nz(l.store_qty) && l.note && /(بديل من الستوك|Substitute from stock)/.test(l.note)) l.note = String(l.note).replace(/\s*—?\s*(بديل من الستوك|Substitute from stock): [^—]*/g, '').trim();
    const h = base(cat, l, c);
    if (exact || nz(l.store_qty) || !nr) return h;
    if (l._noNear) return `<span class="pill gray">✖ ${L('مش هستخدم البديل — هيتطلب شراء', 'Not using the close item — to buy')}</span> <span class="link" data-nr="${l._hid}" data-act="undo" data-take="0">${L('تراجع', 'undo')}</span>`;
    l._nearRow = nr; const n = Math.min(nz(nr.rafco_balance), nz(l.qty));
    return `<span class="pill ret" title="${esc(near.map(r => `${r.descr} — ${fmt(r.rafco_balance)}`).join('\n'))}">≈ ${L('في الستوك حاجة قريبة (مش نفس المواصفة)', 'Something close in stock (not the same spec)')}: <b class="ltr">${esc(nr.descr || nr.code)}</b> — ${L('في الستوك', 'in stock')} <b>${fmt(nr.rafco_balance)}</b></span><br>
      <button type="button" class="btn green sm" data-take="${n}" data-nr="${l._hid}" data-act="use">✔ Use it (${fmt(n)})</button> <button type="button" class="btn ghost sm" data-nr="${l._hid}" data-act="no">✖ Don't use</button>`;
  }; }
{ const base = printDN; printDN = async function (dn, items) { let loc = dn.location_url; if (!loc && dn.tr_id) { const { data } = await S.sb.from('transport_requests').select('location_url').eq('id', dn.tr_id).maybeSingle(); loc = data?.location_url; }
    if (!loc) return base(dn, items); const op = printPages;
    printPages = (inner, name, opt) => { printPages = op; return op(inner.replace('<div class="dn-sign">', `<div class="dn-loc pg-keep"><div class="ti-qr">${qrSvg(loc, 2)}</div><div><b>📍 SITE LOCATION — موقع التسليم</b><br><span class="ltr" style="font-size:9px">${esc(loc)}</span></div></div><div class="dn-sign">`), name, opt); };
    try { return await base(dn, items); } finally { printPages = op; } }; }
