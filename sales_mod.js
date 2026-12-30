/* RAFCO ERP — Sales — RFQs, clients, collection
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from sales.js ──
const RFQ_ST = { new: 'جديد', estimating: 'جاري التسعير', quoted: 'تم إرسال العرض', revised: 'عرض معدّل', won: 'تمت الترسية', lost: 'لم نُرسَ', cancelled: 'ملغي', hold: 'معلّق' };
const reloadClients = async () => { S.clients = await fetchAll(() => S.sb.from('clients').select('*').order('name')); };
async function pageSalesDash() {
  const rows = await fetchAll(() => S.sb.from('v_rfqs').select('*').order('id'));
  const yr = String(new Date().getFullYear());
  const open = rows.filter(r => OPEN_ST.includes(r.status));
  const quotedVal = open.reduce((a, r) => a + nz(r.last_total), 0);
  const wonYr = rows.filter(r => r.status === 'won' && String(r.received_date || r.created_at).startsWith(yr));
  const lostYr = rows.filter(r => r.status === 'lost' && String(r.received_date || r.created_at).startsWith(yr));
  const rate = wonYr.length + lostYr.length ? Math.round(wonYr.length * 100 / (wonYr.length + lostYr.length)) : 0;
  const due = open.filter(r => r.due_date && r.due_date <= new Date(Date.now() + 7 * 864e5).toYMD()).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const byEng = {};
  rows.forEach(r => { const k = r.engineer || '—'; const e = byEng[k] = byEng[k] || { engineer: k, total: 0, open: 0, quoted: 0, won: 0, won_val: 0 };
    e.total++; if (OPEN_ST.includes(r.status)) { e.open++; e.quoted += nz(r.last_total); } if (r.status === 'won') { e.won++; e.won_val += nz(r.last_total); } });
  const bySt = Object.keys(RFQ_ST).map(s => ({ s, n: rows.filter(r => r.status === s).length, v: rows.filter(r => r.status === s).reduce((a, r) => a + nz(r.last_total), 0) }));
  $('#page').innerHTML = `<div class="page-head"><h1>لوحة المبيعات</h1><div class="grow"></div>${can.sales() ? '<button class="btn green" id="d-new">+ New order</button>' : ''}</div>
    <div class="kpis">
      <div class="kpi"><div class="v">${open.length}</div><div class="l">طلبات مفتوحة</div></div>
      <div class="kpi"><div class="v">${fmt(quotedVal, 0)}</div><div class="l">قيمة العروض المفتوحة SAR</div></div>
      <div class="kpi"><div class="v pos">${fmt(wonYr.reduce((a, r) => a + nz(r.last_total), 0), 0)}</div><div class="l">قيمة المُرسى ${yr} SAR (${wonYr.length})</div></div>
      <div class="kpi"><div class="v">${rate}%</div><div class="l">نسبة الترسية ${yr}</div></div>
      <div class="kpi"><div class="v neg">${due.length}</div><div class="l">مطلوب تسليمها خلال 7 أيام</div></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
      <div><h3 class="sec">حسب الحالة</h3><div id="d-st"></div></div>
      <div><h3 class="sec">حسب المهندس</h3><div id="d-eng"></div></div>
    </div>
    <h3 class="sec">مواعيد التسليم القريبة</h3><div id="d-due"></div>`;
  grid($('#d-st'), { cols: [{ key: 's', label: 'الحالة', f: r => stPill(r.s) }, { key: 'n', label: 'العدد', num: true, sum: true }, { key: 'v', label: 'القيمة SAR', num: true, sum: true }], rows: bySt, footer: true, onRow: r => { S._rfqSt = r.s; go('rfqs'); } });
  grid($('#d-eng'), { cols: [{ key: 'engineer', label: 'المهندس' }, { key: 'total', label: 'الطلبات', num: true, sum: true }, { key: 'open', label: 'مفتوح', num: true, sum: true },
    { key: 'quoted', label: 'قيمة مفتوحة', num: true, sum: true }, { key: 'won', label: 'مُرسى', num: true, sum: true }, { key: 'won_val', label: 'قيمة المُرسى', num: true, sum: true }], rows: Object.values(byEng), sortKey: 'total', sortDesc: true });
  grid($('#d-due'), { cols: rfqCols().slice(0, 9), rows: due, onRow: r => openRfq(r.id), footer: false });
  if (can.sales()) $('#d-new').onclick = () => newRfq();
}
function rfqCols() {
  const td = today();
  return [
    { key: 'pcode', label: 'رقم المشروع', f: r => `<b class="ltr">${esc(r.pcode || '')}</b>` },
    { key: 'created_by_name', label: 'أنشأه (السيلز)', f: r => esc(r.created_by_name || '') },
    { key: 'client_name', label: 'العميل' },
    { key: 'project_name', label: 'المشروع' },
    { key: 'location', label: 'الموقع' },
    { key: 'engineer', label: 'المهندس' },
    { key: 'scope', label: 'النطاق' },
    { key: 'received_date', label: 'تاريخ الاستلام', f: r => `<span class="num">${esc(r.received_date || '')}</span>` },
    { key: 'due_date', label: 'موعد التسليم', f: r => `<span class="num ${r.due_date && r.due_date < td && OPEN_ST.includes(r.status) ? 'neg' : ''}">${esc(r.due_date || '')}</span>` },
    { key: 'status', label: 'الحالة', f: r => stPill(r.status) },
    { key: 'last_rev', label: 'آخر Rev', f: r => r.last_rev == null ? '' : `<span class="ltr">Rev${String(r.last_rev).padStart(2, '0')}</span>` },
    { key: 'last_total', label: 'قيمة آخر عرض SAR', num: true, sum: true },
    { key: 'est_weight_kg', label: 'الوزن t', num: true, sum: true, v: r => nz(r.est_weight_kg) / 1000, f: r => `<span class="num">${fmt(nz(r.est_weight_kg) / 1000, 2)}</span>` }
  ];
}
async function pageRfqs() {
  const [all, cons] = await Promise.all([fetchAll(() => S.sb.from('v_rfqs').select('*').order('id', { ascending: false })),
    fetchAll(() => S.sb.from('contracts').select('id,rfq_id,file_path').eq('status', 'approved').order('id')).catch(() => [])]);
  const conOf = Object.fromEntries(cons.map(c => [c.rfq_id, c]));   // the latest approved contract of each order
  const engs = [...new Set(all.map(r => r.engineer).filter(Boolean))].sort(), by = [...new Set(all.map(r => r.created_by_name).filter(Boolean))].sort();
  $('#page').innerHTML = `<div class="page-head"><h1>الأوردرات</h1><div class="grow"></div>
      ${can.sales() ? '<button class="btn green" id="r-new">+ New order</button>' : ''}<button class="btn ghost" id="r-xl">تصدير Excel</button></div>
    <div class="filters">
      <div><label>الحالة</label><select id="f-st"><option value="live">${L('المفتوحة والمعتمدة', 'Open and approved')}</option><option value="open">${L('المفتوحة بس', 'Open only')}</option><option value="">الكل</option>${Object.entries(RFQ_ST).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div><label>المهندس</label><select id="f-eng"><option value="">الكل</option>${engs.map(e => `<option>${esc(e)}</option>`).join('')}</select></div>
      <div><label>أنشأه</label><select id="f-ser"><option value="">الكل</option><option value="__me">أوردراتي أنا</option>${by.map(s => `<option>${esc(s)}</option>`).join('')}</select></div>
      <div><label>بحث (رقم المشروع، عميل، مشروع، موقع)</label><input type="search" id="f-q"></div>
    </div><div id="r-grid"></div>`;
  if (S._rfqSt != null) { $('#f-st').value = S._rfqSt; S._rfqSt = null; }   // round 10: from the dashboard "By status"
  // an approved order stays in the list, with its contract one click away
  const cols = rfqCols().map(c => c.key !== 'status' ? c : { ...c, f: r => { const k = r.status === 'won' && conOf[r.id];
    return !k ? stPill(r.status) : `<span class="pill in">✔ ${L('تم اعتماد العقد', 'Contract approved')}</span>${k.file_path ? ` <span class="link" data-con="${r.id}">📑 ${L('افتح العقد', 'Open contract')}</span>${drvA(k.file_path)}` : ''}`; } });
  $('#r-grid').addEventListener('click', e => { const a = e.target.closest('[data-con]'); if (!a) return; e.stopPropagation();   // before the row opens the order
    downloadPath(conOf[a.dataset.con].file_path); }, true);
  const g = grid($('#r-grid'), { cols, rows: [], onRow: r => openRfq(r.id) });
  let cur = [];
  const filter = () => {
    const st = $('#f-st').value, en = $('#f-eng').value, se = $('#f-ser').value, q = $('#f-q').value.trim().toLowerCase();
    cur = all.filter(r => (!st || (st === 'open' || st === 'live' ? OPEN_ST.includes(r.status) || (st === 'live' && r.status === 'won') : r.status === st)) && (!en || r.engineer === en) && (!se || (se === '__me' ? r.created_by === S.user.id : r.created_by_name === se)) &&
      (!q || [r.pcode, r.created_by_name, r.client_name, r.project_name, r.location, r.notes].some(v => String(v ?? '').toLowerCase().includes(q))));
    g.set(cur);
  };
  ['f-st', 'f-eng', 'f-ser'].forEach(id => $('#' + id).onchange = filter); $('#f-q').oninput = filter;
  $('#r-xl').onclick = () => exportXlsx(cur, cols.map(c => ({ ...c, x: c.key === 'status' ? r => RFQ_ST[r.status] : c.v })), 'RFQs');
  if (can.sales()) $('#r-new').onclick = () => newRfq();
  filter();
}
async function newRfq() { return editCharter(null); }
const CLIENT_FIELDS = [['name', 'اسم العميل (English) *'], ['name_ar', 'اسم العميل بالعربي'], ['vat_no', 'الرقم الضريبي'], ['cr_no', 'السجل التجاري'], ['city', 'المدينة'], ['street', 'الشارع'], ['district', 'الحي'], ['building_no', 'رقم المبنى'], ['postal_code', 'الرمز البريدي'], ['additional_no', 'الرقم الإضافي'],
  ['address', 'العنوان'], ['contact_person', 'الشخص المسؤول (Attn)'], ['phone', 'الجوال'], ['email', 'الإيميل'], ['notes', 'ملاحظات']];
async function pageClients() {
  const held = ownProfile()?.pos === 'employee' && ownProfile()?.role === 'sales' && !fullSys();   // sees every client, changes only their own (the server decides: client_mine)
  const [, , mine] = await Promise.all([reloadClients(), clientBoardLoad(), held ? S.sb.rpc('client_mine').then(x => x.error ? null : (x.data || []).map(String)) : null]); const B = S.clientBoard;
  const rfqs = await fetchAll(() => S.sb.from('v_rfqs').select('client_id,status,last_total'));
  const stats = {}; rfqs.forEach(x => { const s = stats[x.client_id] = stats[x.client_id] || { n: 0, won: 0, won_val: 0 }; s.n++; if (x.status === 'won') { s.won++; s.won_val += nz(x.last_total); } });
  const rows = S.clients.map(c => ({ ...c, ...(stats[c.id] || { n: 0, won: 0, won_val: 0 }), sales: B ? clientSales(c.id).map(p => p.name).join('، ') : '' })).sort((a, b) => (a.active === false) - (b.active === false));
  $('#page').innerHTML = `<div class="page-head"><h1>العملاء</h1><div class="grow"></div>${can.sales() ? '<button class="btn green" id="c-new">+ عميل</button>' : ''}<button class="btn ghost" id="c-xl">تصدير Excel</button></div>
    <div class="filters"><div><label>بحث</label><input type="search" id="c-q"></div>${B ? `<div><label>${L('السيلز', 'Salesperson')}</label><select id="c-s"><option value="">${L('الكل', 'All')}</option><option value="-">${L('مش مع حد', 'With nobody')}</option>${B.people.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>` : ''}</div>
    ${B ? `<p class="muted">${L('موظفين المبيعات بيشوفوا كل العملاء، وكل واحد بيعدّل بيانات عملاءه بس. عشان تخلي موظف يعدّل عميل، اضغط على العميل.', 'Sales employees see all clients, and each changes the details of their own only. To let an employee change a client, click the client.')}</p>`
      : held ? `<p class="muted">${L('دول كل العملاء. تقدر تعدّل العملاء اللي إنت ضفتهم، أو ليك أوردرات معاهم، أو اتفتحولك.', 'These are all the clients. You can change those you added, those of your orders, and those given to you.')}</p>` : ''}<div id="c-grid"></div>`;
  const cols = [{ key: 'name', label: 'العميل', f: r => `${esc(r.name)}${r.active === false ? ` <span class="pill gray">${L('موقوف', 'inactive')}</span>` : ''}` }, { key: 'name_ar', label: 'بالعربي' }, { key: 'city', label: 'المدينة' }, { key: 'contact_person', label: 'المسؤول' },
    { key: 'phone', label: 'الجوال', f: c => `<span class="ltr">${esc(c.phone || '')}</span>` }, { key: 'email', label: 'الإيميل', f: c => `<span class="ltr">${esc(c.email || '')}</span>` },
    { key: 'vat_no', label: 'الرقم الضريبي' }, { key: 'n', label: 'طلبات تسعير', num: true, sum: true }, { key: 'won', label: 'مُرسى', num: true, sum: true }, { key: 'won_val', label: 'قيمة المُرسى', num: true, sum: true }];
  if (B) cols.splice(2, 0, { key: 'sales', label: L('السيلز', 'Salesperson'), f: c => c.sales ? esc(c.sales) : `<span class="pill gray">${L('مش مع حد', 'With nobody')}</span>` });
  const g = grid($('#c-grid'), { cols, rows, onRow: c => can.sales() && editClient(c, () => go('clients'), !!mine && !mine.includes(String(c.id))), sortKey: 'name' });
  const find = () => { const q = $('#c-q').value.trim().toLowerCase(), who = $('#c-s')?.value || ''; g.set(rows.filter(c => (!who || (who === '-' ? !c.sales : clientSales(c.id).some(p => p.id === who))) && [c.name, c.name_ar, c.contact_person, c.city, c.phone].some(v => String(v ?? '').toLowerCase().includes(q)))); };
  $('#c-q').oninput = find; if ($('#c-s')) $('#c-s').onchange = find;
  $('#c-xl').onclick = () => exportXlsx(rows, cols, 'Clients');
  if (can.sales()) $('#c-new').onclick = () => editClient(null, () => go('clients'));
}
// whose client it is: the server gives this only to the CEO and the head of Sales (SQL: 1_sales_own_clients.sql)
async function clientBoardLoad() { const { data, error } = await S.sb.rpc('client_board'); S.clientBoard = error ? null : data; }
const clientSales = id => S.clientBoard.people.filter(p => S.clientBoard.links.some(l => l.c === id && l.u === p.id));
function clientGiveHtml(c) {
  const how = p => S.clientBoard.links.filter(l => l.c === c.id && l.u === p.id).map(l => l.how), why = { added: L('هو اللي ضافه', 'added it'), order: L('ليه أوردر معاه', 'has an order with it') };
  return `<h3 class="sec">${L('مين من المبيعات يعدّل بيانات العميل ده', 'Which Sales employees can change this client')}</h3>${S.clientBoard.people.map(p => { const h = how(p), own = h.filter(x => why[x]).map(x => why[x]);
    return `<label class="chk" style="display:block;margin:4px 0"><input type="checkbox" data-cg="${p.id}" ${h.length ? 'checked' : ''} ${own.length ? 'disabled' : ''}> ${esc(p.name)}${own.length ? ` <span class="muted">(${own.join('، ')})</span>` : ''}</label>`; }).join('') || `<p class="muted">${L('مفيش موظفين مبيعات.', 'No Sales employees.')}</p>`}`;
}
function editClient(c, after, look) {   // look: somebody else's client, shown without changing
  const m = modal({ title: look ? L('بيانات العميل', 'Client details') : c ? 'تعديل عميل' : 'عميل جديد', wide: true,
    body: `<div class="form-grid">${CLIENT_FIELDS.map(([k, l]) => `<div class="field ${['address', 'notes'].includes(k) ? 'span2' : ''}"><label>${l}</label><input data-k="${k}" value="${esc(c?.[k] ?? '')}"></div>`).join('')}</div>${c && S.clientBoard ? clientGiveHtml(c) : ''}`,
    foot: `<button class="btn green" id="c-save">حفظ</button><div class="grow"></div>${c && can.admin() ? '<button class="btn red" id="c-del">حذف</button>' : ''}` });
  if (look) { $$('input', m.el).forEach(i => { i.disabled = true; }); $('#c-save', m.el).remove(); return; }
  $('#c-save', m.el).onclick = async () => {
    const d = {}; CLIENT_FIELDS.forEach(([k]) => { const v = $(`[data-k="${k}"]`, m.el).value.trim(); d[k] = v || null; });
    if (!d.name) return toast('اكتب اسم العميل', true);
    const res = c ? await S.sb.from('clients').update(d).eq('id', c.id).select().single() : await S.sb.from('clients').insert(d).select().single();
    if (res.error) return fail(res.error);
    if (c && S.clientBoard) { const { error } = await S.sb.rpc('client_give', { p_client: c.id, p_users: $$('[data-cg]', m.el).filter(x => x.checked && !x.disabled).map(x => x.dataset.cg) }); if (error) return fail(error); }
    m.close(); toast('تم الحفظ'); after && after(res.data);
  };
  // 2.17: a client is stopped, not deleted — his RFQs, invoices and history stay; he can be started again
  if (c && can.admin()) { const b = $('#c-del', m.el); b.textContent = c.active === false ? L('▶ تشغيل تاني', '▶ Reactivate') : L('⏸ إيقاف', '⏸ Deactivate'); b.className = c.active === false ? 'btn green' : 'btn ghost';
    b.onclick = async () => { const on = c.active === false; if (!on && !(await confirmBox(L('إيقاف العميل؟ مش هيظهر في الاختيارات، وكل طلباته وفواتيره القديمة بتفضل زي ما هي.', 'Deactivate the client? He no longer shows in the pick lists; all his history stays.')))) return;
      const { error } = await S.sb.from('clients').update({ active: on }).eq('id', c.id); if (error) return fail(error); await reloadClients(); m.close(); go('clients'); }; }
}

// ── from flow.js ──
Object.assign(RFQ_ST, { new: 'أوردر جديد — بانتظار التسعير', estimating: 'جاري التسعير', quote_ready: 'العرض جاهز للإرسال', quoted: 'تم إرسال العرض',
  revised: 'عرض معدّل مُرسل', client_approved: 'العميل وافق — العقد', contract_review: 'العقد للاعتماد', won: 'مشروع (معتمد)' });

// ── from r3.js ──
async function pageSalesCollect() {
  await collExpire();
  const all = await fetchAll(() => S.sb.from('collections').select('*').order('due_date'));
  const mine = isAdm() || ME().role === 'viewer' ? all : all.filter(c => c.sales_id === S.user.id);
  const open = mine.filter(c => c.owner === 'sales' && c.status !== 'collected'), done = mine.filter(c => c.status === 'collected' && c.credited_to && c.credited_to !== 'accounts');
  const yr = today().slice(0, 4);
  $('#page').innerHTML = `<div class="page-head"><h1>💰 ${L('تحصيل الفواتير', 'Invoice collection')}</h1><div class="grow"></div><span class="muted">${L('كل فاتورة ليها 30 يوم بس — بعدها بتتحول للحسابات ومتدخلش في رصيدك', 'Each invoice has 30 days only — after that it moves to accounts and is not credited to you')}</span></div>
    <div class="kpis"><div class="kpi"><div class="v num">${money(open.filter(c => c.status === 'open').reduce((a, c) => a + nz(c.amount), 0))}</div><div class="l">${L('مطلوب تحصيله', 'To collect')}</div></div>
      <div class="kpi"><div class="v num">${money(open.filter(c => c.status === 'claimed').reduce((a, c) => a + nz(c.claim_amount), 0))}</div><div class="l">${L('مستني تأكيد الحسابات', 'Awaiting confirmation')}</div></div>
      <div class="kpi"><div class="v num">${money(done.filter(c => String(c.collected_at || '').startsWith(yr)).reduce((a, c) => a + nz(c.collected_amount), 0))}</div><div class="l">${L('رصيدك المحصّل السنة دي', 'Your collected balance this year')}</div></div></div>
    <h3 class="sec">${L('فواتير لازم تتحصل', 'Invoices to collect')}</h3><div id="sc-o"></div><h3 class="sec">${L('اتحصّلت', 'Collected')}</h3><div id="sc-d"></div>`;
  const cols = [{ key: 'inv_no', label: L('الفاتورة', 'Invoice'), f: c => `<b class="ltr">${esc(c.inv_no || '')}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: c => `<span class="ltr">${esc(c.project_no || '')}</span> ${esc(pname(c.project_no))}` },
    { key: 'partner_name', label: L('العميل', 'Client') }, { key: 'inv_date', label: L('التاريخ', 'Date'), f: c => `<span class="num">${esc(c.inv_date)}</span>` }, { key: 'amount', label: L('المبلغ', 'Amount'), num: true, sum: true },
    ...(isAdm() ? [{ key: 'sales_name', label: L('السيلز', 'Sales') }] : []), { key: 'due_date', label: L('آخر ميعاد', 'Deadline'), f: c => `<span class="num">${esc(c.due_date)}</span> ${collPill(c)}` }];
  grid($('#sc-o'), { rows: open, footer: true, cols: cols.concat([{ key: 'x', label: '', f: c => c.status === 'open' && (c.sales_id === S.user.id || isAdm()) ? `<button class="btn green sm" data-cl="${c.id}">✔ ${L('حصّلت', 'Collected')}</button>` : (c.reject_note ? `<span class="muted">${esc(c.reject_note)}</span>` : '') }]) });
  grid($('#sc-d'), { rows: done, footer: true, cols: cols.slice(0, 4).concat([{ key: 'collected_amount', label: L('اتحصّل', 'Collected'), num: true, sum: true }, { key: 'collected_at', label: L('اتأكد', 'Confirmed'), f: c => `<span class="num">${esc(String(c.collected_at || '').slice(0, 10))}</span>` }]) });
  $$('[data-cl]').forEach(b => b.onclick = () => { const c = open.find(x => x.id === Number(b.dataset.cl));
    const m = modal({ title: `✔ ${L('تحصيل', 'Collection')} ${c.inv_no}`, body: `<div class="form-grid"><div class="field"><label>${L('المبلغ', 'Amount')}</label><input type="number" step="0.01" id="cl-a" value="${nz(c.amount)}"></div>
        <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="cl-d" value="${today()}"></div><div class="field"><label>${L('طريقة الدفع', 'Method')}</label><select id="cl-m"><option>${L('تحويل بنكي', 'Bank transfer')}</option><option>${L('شيك', 'Cheque')}</option><option>${L('كاش', 'Cash')}</option></select></div>
        <div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="cl-n"></div></div><p class="muted">${L('مدير الحسابات هيأكد إن الفلوس وصلت، وبعدها تدخل في رصيدك.', 'The accounts manager confirms the money arrived, then it is credited to you.')}</p>`,
      foot: `<button class="btn green" id="cl-ok">${L('إرسال للحسابات للتأكيد', 'Send to accounts to confirm')}</button>` });
    $('#cl-ok', m.el).onclick = async () => { const a = Number($('#cl-a', m.el).value); if (!(a > 0)) return toast(L('اكتب المبلغ', 'Enter the amount'), true);
      const { error } = await S.sb.from('collections').update({ status: 'claimed', claim_amount: a, claim_date: $('#cl-d', m.el).value, claim_method: $('#cl-m', m.el).value, claim_note: $('#cl-n', m.el).value.trim() || null, claimed_by_name: ME().full_name || null, reject_note: null }).eq('id', c.id);
      if (error) return fail(error); m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); pageSalesCollect(); }; });
}

// ── from r8.js ──
Object.assign(RFQ_ST, { quote_review: 'العرض عند المدير للاعتماد', est_rejected: 'الاستيميشن رفض الأوردر', complaint: 'شكوى عند المدير' });

// ── from r12.js ──
{ const base = pageSalesCollect; pageSalesCollect = async function () { await base();
    const all = await fetchAll(() => S.sb.from('collections').select('*')).catch(() => []);
    $$('#sc-o tbody tr, #sc-d tbody tr').forEach(tr => { const no = tr.querySelector('b.ltr')?.textContent; const c = all.find(x => x.inv_no === no); if (!c?.move_id) return;
      const cell = tr.querySelector('td'); cell.insertAdjacentHTML('beforeend', ` <span class="link" data-ivw="${c.move_id}" title="${L('عرض الفاتورة', 'View invoice')}">👁</span>`); });
    $$('[data-ivw]').forEach(a => a.onclick = e => { e.stopPropagation(); invoiceView(Number(a.dataset.ivw)); });
    // "Payment received" with the bank slip (required)
    $$('[data-cl]').forEach(b => { b.textContent = '💰 Payment received'; b.onclick = () => { const c = all.find(x => x.id === Number(b.dataset.cl));
      const m = modal({ title: `💰 Payment received — ${c.inv_no}`, body: `<div class="form-grid"><div class="field"><label>${L('المبلغ', 'Amount')} *</label><input type="number" step="0.01" id="cl-a" value="${nz(c.amount)}"></div>
          <div class="field"><label>${L('التاريخ', 'Date')} *</label><input type="date" id="cl-d" value="${today()}" max="${today()}"></div><div class="field"><label>${L('طريقة الدفع', 'Method')}</label><select id="cl-m"><option>${L('تحويل بنكي', 'Bank transfer')}</option><option>${L('شيك', 'Cheque')}</option></select></div>
          <div class="field span2"><label>${L('سليب البنك / صورة التحويل', 'Bank slip / transfer image')} *</label><input type="file" id="cl-f" accept="image/*,application/pdf"></div><div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="cl-n"></div></div>
          <p class="muted">${L('بتروح للحسابات (Collections) — أول ما المحاسب يأكد إنها وصلت البنك: رصيد البنك بيتحرك والفاتورة Paid ومدير المشروع بيوصله.', 'Goes to accounts (Collections) — once confirmed in the bank: the bank balance moves, the invoice is Paid and the PM is told.')}</p>`,
        foot: `<button class="btn green" id="cl-ok">${L('إرسال للحسابات', 'Send to accounts')}</button>` });
      $('#cl-ok', m.el).onclick = async () => { const a = Number($('#cl-a', m.el).value), f = $('#cl-f', m.el).files[0]; if (!(a > 0)) return toast(L('اكتب المبلغ', 'Enter the amount'), true); if (!f) return toast(L('ارفع سليب البنك', 'Attach the bank slip'), true);
        try { const slip = (await attachFiles(c.project_no || 'ACC', 'accounts', [f], { kind: 'receipt' }))[0];
          const { error } = await S.sb.from('collections').update({ status: 'claimed', claim_amount: a, claim_date: $('#cl-d', m.el).value, claim_method: $('#cl-m', m.el).value, claim_note: $('#cl-n', m.el).value.trim() || null, claimed_by_name: myName(), reject_note: null, slip_path: slip }).eq('id', c.id); if (error) throw error;
          await notify(['accountant', 'dept:accounts'], `💰 ${c.inv_no} ${c.project_no || ''}: ${L('السيلز بيقول الدفعة وصلت', 'sales report the payment arrived')} ${money(a)} — ${L('أكّد من البنك', 'confirm in the bank')}`, { project_no: c.project_no, kind: 'coll' });
          m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); pageSalesCollect(); } catch (e) { fail(e); } }; }; }); }; }
