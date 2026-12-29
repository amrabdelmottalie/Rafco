// RAFCO ERP — round 12 (v2.11.0): Nibras GPS link — live map, odometer & oil change, shipments on the road (from → to, speed, ETA)
'use strict';

// ---------------- talking to the fleet-gps edge function ----------------
// latest positions (cached 40 s — the function also saves them on the vehicles)

// ---------------- shipments on the road: from → to, speed, ETA ----------------
// short Google Maps links (maps.app.goo.gl/…) carry no coordinates: the server follows the link once, the project keeps the result
// on the dashboards of Project Management, Installation and Fleet
MOD_ALERT_HOOKS.push(async (g, out) => {
  if (!['pm', 'inst', 'fleet'].includes(g) || ['fleet_gps', 'fleet_trips', 'inst_trips'].includes(S.page)) return;   // those pages show the cards themselves
  const list = await roadTrips(); if (!list.length) return;
  out.push({ txt: `<div class="road-alert">🛰 <b>${list.length}</b> ${L('شحنة على الطريق', 'shipment(s) on the road')}${roadHtml(list)}</div>`, btn: L('الشحنات', 'Shipments'), fn: () => go(g === 'inst' ? 'inst_trips' : g === 'fleet' ? 'fleet_gps' : 'pmprojects') });
});

// ---------------- oil change due — fleet dashboard ----------------
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'fleet' || !(typeof isFleet === 'function' ? isFleet() : fleetCan())) return;
  const vs = await q(() => fetchAll(() => S.sb.from('vehicles').select('id,code,plate,odometer_km,oil_interval_km,oil_last_km,active,gps_imei')));
  const due = vs.filter(v => v.active !== false).map(v => ({ v, o: oilInfo(v) })).filter(x => x.o.left != null && x.o.left <= 500);
  if (due.length) out.push({ cls: 'warn', txt: `🛢 <b>${due.length}</b> ${L('عربية محتاجة تغيير زيت', 'vehicle(s) due for an oil change')} — ${due.slice(0, 4).map(x => `${esc(x.v.code || x.v.plate)} (${x.o.left <= 0 ? L('متأخر', 'overdue') + ' ' + fmt(-x.o.left) : L('فاضل', 'in') + ' ' + fmt(x.o.left)} km)`).join('، ')}`, btn: L('التتبع', 'Tracking'), fn: () => go('fleet_gps') });
  const noBase = vs.filter(v => v.active !== false && v.gps_imei && v.oil_last_km == null);
  if (noBase.length) out.push({ cls: 'warn', txt: `🛢 ${noBase.length} ${L('عربية عليها GPS ومحتاجة تسجيل آخر تغيير زيت عشان التنبيه يشتغل', 'GPS vehicle(s) need the last oil change recorded so the alert can work')}`, btn: L('سجّل', 'Record'), fn: () => go('fleet_gps') });
});

// ---------------- Fleet › live tracking page ----------------
PAGES.fleet_gps = { t: L('التتبع المباشر', 'Live tracking'), ico: '🛰', r: () => pageFleetGps(), g: 'fleet' };
if (typeof EN === 'object') EN['التتبع المباشر'] = 'Live tracking';

// =====================================================================================
// Supplier dues (from the PO payment terms), procurement payment requests, supplier payment alerts
// =====================================================================================
const supAddDays = (d, n) => { const x = new Date(String(d).slice(0, 10) + 'T00:00:00'); x.setDate(x.getDate() + (Number(n) || 0)); return x.toYMD(); };
const dayDiff = d => Math.round((new Date(String(d).slice(0, 10) + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 86400000);
async function supplierDues() {
  const q = async fn => { try { return await fn(); } catch (e) { return []; } };
  const pos = (await q(() => fetchAll(() => S.sb.from('purchase_orders').select('id,po_no,supplier_id,project_no,status,pay_terms,payment_terms,po_date,appr_at,appr1_at,received_at,category')))).filter(p => !['draft', 'cancelled'].includes(p.status));
  if (!pos.length) return [];
  const [vp, invs, recs, lines, sups] = await Promise.all([q(() => fetchAll(() => S.sb.from('v_pos').select('id,total,supplier_name'))), q(() => fetchAll(() => S.sb.from('po_invoices').select('po_id,term_idx,inv_date,status,move_id,amount'))),
    q(() => fetchAll(() => S.sb.from('po_receipts').select('po_id,rcv_date,created_at'))), q(() => fetchAll(() => S.sb.from('payment_sheet_lines').select('po_id,bill_id,supplier_id,amount,approved_amount,decision,paid_move_id,term_idx,sheet_id'))),
    q(() => fetchAll(() => S.sb.from('suppliers').select('id,name')))]);
  const out = [];
  for (const p of pos) {
    const v = vp.find(x => x.id === p.id) || {}, total = nz(v.total); if (total <= 0) continue;
    let T = (p.pay_terms || []).filter(t => nz(t.pct) > 0);
    if (!T.length) T = [{ pct: 100, text: p.payment_terms || '' }];
    const pinv = invs.filter(x => x.po_id === p.id && x.status !== 'rejected'), bills = new Set(pinv.map(x => x.move_id).filter(Boolean));
    const pl = lines.filter(l => l.po_id === p.id || (l.bill_id && bills.has(l.bill_id)));
    let paid = pl.filter(l => l.paid_move_id).reduce((a, l) => a + nz(l.approved_amount ?? l.amount), 0);
    let queued = pl.filter(l => !l.paid_move_id && l.decision !== 'rejected').reduce((a, l) => a + nz(l.approved_amount ?? l.amount), 0);
    const rc = recs.filter(x => x.po_id === p.id).map(x => x.rcv_date || String(x.created_at || '').slice(0, 10)).filter(Boolean).sort()[0] || (p.received_at ? String(p.received_at).slice(0, 10) : null);
    const apr = String(p.appr_at || p.appr1_at || p.po_date || '').slice(0, 10) || null;
    T.forEach((t, i) => {
      const o = termOn(t), amt = Math.round(total * nz(t.pct)) / 100;
      const inv = pinv.filter(x => Number(x.term_idx) === i).map(x => x.inv_date).filter(Boolean).sort()[0] || (T.length === 1 ? pinv.map(x => x.inv_date).filter(Boolean).sort()[0] : null);
      const base = o.on === 'po' ? apr : o.on === 'receipt' ? rc : o.on === 'invoice' ? inv : o.date;
      const due = base ? (o.on === 'date' ? base : supAddDays(base, o.days)) : null;
      const p1 = Math.min(paid, amt); paid -= p1; const q1 = Math.min(queued, amt - p1); queued -= q1;
      const left = Math.round((amt - p1) * 100) / 100; if (left <= 0.5) return;
      out.push({ po: p, total, supplier: v.supplier_name || sups.find(s => s.id === p.supplier_id)?.name || '', supplier_id: p.supplier_id, idx: i, term: t, on: o, amount: amt, left, inSheet: q1 > 0.5, due, days: due ? dayDiff(due) : null });
    });
  }
  out.sort((a, b) => (a.due || '9999') < (b.due || '9999') ? -1 : 1);
  // 2.34.2 (N99): payments to a supplier with no PO / invoice picked (on account) — paid → reduce his oldest dues first; queued in a sheet → mark them "in sheet"
  const free = (fn) => { const m = {}; lines.filter(l => !l.po_id && !l.bill_id && l.supplier_id && fn(l)).forEach(l => { m[l.supplier_id] = (m[l.supplier_id] || 0) + nz(l.approved_amount ?? l.amount); }); return m; };
  const fp = free(l => l.paid_move_id), fq = free(l => !l.paid_move_id && l.decision !== 'rejected');
  for (const d of out) { const sid = d.supplier_id; if (!sid) continue;
    if (fp[sid] > 0) { const x = Math.min(fp[sid], d.left); fp[sid] -= x; d.left = Math.round((d.left - x) * 100) / 100; if (x > 0) d.onAcc = (d.onAcc || 0) + x; }
    if (d.left > 0.5 && fq[sid] > 0) { const x = Math.min(fq[sid], d.left); fq[sid] -= x; if (x > 0.5) d.inSheet = true; } }
  return out.filter(d => d.left > 0.5);
}
function supAlertTxt(a) {
  const d = a.needed_by ? dayDiff(a.needed_by) : null; const when = d == null ? '' : d < 0 ? L('متأخر', 'overdue') : d === 0 ? L('النهارده', 'today') : d === 1 ? L('بكرة', 'tomorrow') : d === 2 ? L('بعد بكرة', 'after tomorrow') : a.needed_by;
  return `🔔 <b>${esc(a.payee)}</b> — ${L('لازم ياخد', 'must receive')} <b class="num">${a.amount ? money(a.amount) : '—'}</b> ${when ? `<b>${esc(when)}</b>` : ''}${a.alert_count > 1 ? ` <span class="pill out">×${a.alert_count}</span>` : ''}
    ${a.note ? `<span class="muted"> — ${esc(a.note)}</span>` : ''} <span class="muted">(${esc(a.by_name || '')})</span>`;
}
function supAlertHtml(a, acc) {
  const d = a.needed_by ? dayDiff(a.needed_by) : null;
  return `<div class="malert ${d != null && d <= 0 ? '' : 'warn'}"><div>${supAlertTxt(a)}</div>${acc ? `<button class="btn green sm" data-sad="${a.id}">✔ ${L('اتعمل', 'Done')}</button>` : `<button class="btn ghost sm" data-sar="${a.id}">🔁 ${L('نبّه تاني', 'Alert again')}</button>`}</div>`;
}
function wireSupAlerts(root, alerts, after) {
  $$('[data-sad]', root).forEach(b => b.onclick = async () => { const a = alerts.find(x => x.id === Number(b.dataset.sad)); const n = await prompt2(L('اتعمل إيه؟ (اختياري)', 'What was done? (optional)'), L('اتدفع / اتضاف للبيمنت شيت', 'Paid / added to the payment sheet'));
    await S.sb.from('supplier_alerts').update({ status: 'done', done_note: n || null, done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', a.id);
    await notify('procurement', `🔔 ${a.payee}: ${L('الحسابات ردت', 'accounts answered')} — ${n || ''}`, { kind: 'proc', ref: a.id }); after && after(); });
  $$('[data-sar]', root).forEach(b => b.onclick = () => supAlertAgain(alerts.find(x => x.id === Number(b.dataset.sar)), after));
}
async function supAlertAgain(a, after) {
  const log = (a.alert_log || []).concat([{ at: new Date().toISOString(), by: myName() }]);
  const { error } = await S.sb.from('supplier_alerts').update({ alert_count: (a.alert_count || 1) + 1, alert_log: log }).eq('id', a.id); if (error) return fail(error);
  await notify('accountant', `🔔 ${L('تنبيه تاني', 'Repeat alert')} (×${(a.alert_count || 1) + 1}): ${a.payee} ${a.amount ? money(a.amount) : ''} ${a.needed_by || ''}`, { kind: 'supalert', ref: a.id }); toast(L('اتبعت التنبيه تاني', 'Alert sent again')); after && after();
}
// accounts dashboard: dues summary + procurement requests + supplier alerts
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'acc' || !can.acc() || S.page === 'acc_sup_dues') return;
  const [dues, reqs, alerts] = await Promise.all([q(() => supplierDues()), q(() => fetchAll(() => S.sb.from('pay_requests').select('id').eq('status', 'requested'))), q(() => fetchAll(() => S.sb.from('supplier_alerts').select('*').eq('status', 'open').order('needed_by')))]);
  alerts.forEach(a => out.push({ txt: supAlertTxt(a), btn: L('اتعمل', 'Done'), fn: async () => { await S.sb.from('supplier_alerts').update({ status: 'done', done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', a.id); await notify('procurement', `🔔 ${a.payee}: ${L('الحسابات ردت — اتعمل', 'accounts answered — done')}`, { kind: 'proc', ref: a.id }); go(S.page); } }));
  if (reqs.length) out.push({ txt: `💸 <b>${reqs.length}</b> ${L('طلب صرف من المشتريات مستني', 'payment request(s) from procurement waiting')}`, btn: L('افتح', 'Open'), fn: () => go('acc_sup_dues') });
  const amt = l => isCEO() ? money(l.reduce((a, d) => a + d.left, 0)) + ' ' : '';   // totals for the CEO only, the others see how many
  const b = k => dues.filter(d => dueBucket(d) === k && !d.inSheet); const over = b('over'), td = b('today'), wk = b('week');
  if (over.length || td.length || wk.length) out.push({ cls: over.length ? '' : 'warn', txt: `📅 ${L('مستحقات الموردين', 'Supplier dues')}: ${over.length ? `<b class="neg">${L('متأخر', 'overdue')} ${amt(over)}(${over.length})</b> · ` : ''}${L('النهارده', 'today')} ${amt(td)}(${td.length}) · ${L('الأسبوع ده', 'this week')} ${amt(wk)}(${wk.length})`, btn: L('التفاصيل', 'Details'), fn: () => go('acc_sup_dues') });
});
// accounts dashboard KPI card (next to "payables")
{ const tryCard = async () => { if (S.page !== 'acc_dash' || !can.acc() || !isCEO()) return; const k = $('#page .kpis'); if (!k || $('#sd-kpi')) return; const dues = await supplierDues();
    const s = f => dues.filter(f).reduce((a, d) => a + d.left, 0);
    k.insertAdjacentHTML('beforeend', `<div class="kpi link" id="sd-kpi" title="${L('مستحقات الموردين', 'Supplier dues')}"><div class="v num">${money(s(d => d.due && d.days <= 7))}</div><div class="l">${L('مستحق للموردين خلال أسبوع', 'Due to suppliers within a week')} <span class="neg">(${L('متأخر', 'overdue')} ${money(s(d => d.due && d.days < 0))})</span></div></div>`);
    $('#sd-kpi').onclick = () => go('acc_sup_dues'); };
  const base = go; go = async function (p, r) { await base(p, r); try { await tryCard(); } catch (e) { console.warn(e); } }; }

// ---------------- procurement: payment request + supplier payment alert ----------------
async function supPick() { if (!S.suppliers) S.suppliers = await fetchAll(() => S.sb.from('suppliers').select('id,name').order('name')).catch(() => []); return S.suppliers; }
async function payRequestForm(pre = {}) {
  const sups = await supPick();
  const m = modal({ title: '💸 ' + L('طلب صرف للحسابات', 'Payment request to accounts'), body: `<div class="form-grid">
      <div class="field span2"><label>${L('المورد / مقدم الخدمة', 'Supplier / service provider')} *</label><input id="pr-p" list="pr-sl" value="${esc(pre.payee || '')}" placeholder="${L('اختار مورد أو اكتب اسم مقدم الخدمة', 'Pick a supplier or type a service provider')}"><datalist id="pr-sl">${sups.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist></div>
      <div class="field"><label>${L('المبلغ', 'Amount')} *</label><input id="pr-a" type="number" step="0.01" class="ltr" value="${pre.amount || ''}"></div>
      <div class="field"><label>${L('مطلوب قبل', 'Needed by')}</label><input id="pr-d" type="date" value="${pre.needed_by || today()}"></div>
      <div class="field span2"><label>${L('السبب / مقابل إيه', 'Reason / for')}</label><input id="pr-r" value="${esc(pre.reason || '')}"></div>
      <div class="field span2"><label>${L('مرفق (فاتورة / عرض سعر) — اختياري', 'Attachment (invoice / quote) — optional')}</label><input id="pr-f" type="file"></div></div>`,
    foot: `<button class="btn green" id="pr-ok">${L('إرسال للحسابات', 'Send to accounts')}</button>` });
  $('#pr-ok', m.el).onclick = async () => {
    const payee = $('#pr-p', m.el).value.trim(), amount = Number($('#pr-a', m.el).value) || 0; if (!payee || amount <= 0) return toast(L('اكتب المورد والمبلغ', 'Enter the payee and amount'), true);
    const sup = sups.find(s => s.name.trim().toLowerCase() === payee.toLowerCase());
    const f = $('#pr-f', m.el).files[0]; let file_path = null; if (f) { try { file_path = (await uploadFiles('PO', 'procurement', [f]))[0]; } catch (e) { return fail(e); } }
    const { count } = await S.sb.from('pay_requests').select('id', { count: 'exact', head: true });
    const req_no = `PRQ-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(3, '0')}`;
    const { data, error } = await S.sb.from('pay_requests').insert({ req_no, payee, supplier_id: sup?.id || null, po_id: pre.po_id || null, project_no: pre.project_no || null, amount, reason: $('#pr-r', m.el).value.trim() || null, needed_by: $('#pr-d', m.el).value || null, file_path, status: 'requested', by_name: myName() }).select().single();
    if (error) return fail(error);
    await notify('accountant', `💸 ${req_no}: ${L('طلب صرف', 'payment request')} — ${payee} — ${money(amount)}${data.needed_by ? ' — ' + L('قبل', 'by') + ' ' + data.needed_by : ''}`, { kind: 'payreq', ref: data.id, project_no: pre.project_no || null });
    m.close(); toast(`✔ ${req_no}`); if (S.page === 'proc_pay') pageProcPay(); };
}
async function supAlertForm(pre = {}) {
  const sups = await supPick();
  const m = modal({ title: '🔔 ' + L('تنبيه دفع لمورد (مش طلب صرف)', 'Supplier payment alert (not a payment request)'), body: `<div class="msg">${L('ده تنبيه للحسابات إن المورد ده لازم ياخد فلوس في ميعاد معين. ممكن تكرره، وكل مرة بتتعد وتتسجل.', 'An alert to accounts that this supplier must be paid by a date. You can repeat it; every repeat is counted and logged.')}</div><div class="form-grid">
      <div class="field span2"><label>${L('المورد', 'Supplier')} *</label><input id="sa-p" list="sa-sl" value="${esc(pre.payee || '')}"><datalist id="sa-sl">${sups.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist></div>
      <div class="field"><label>${L('المبلغ', 'Amount')}</label><input id="sa-a" type="number" step="0.01" class="ltr" value="${pre.amount || ''}"></div>
      <div class="field"><label>${L('إمتى', 'When')}</label><select id="sa-w"><option value="0">${L('النهارده', 'Today')}</option><option value="1">${L('بكرة', 'Tomorrow')}</option><option value="2">${L('بعد بكرة', 'After tomorrow')}</option><option value="d">${L('تاريخ…', 'Date…')}</option></select></div>
      <div class="field hidden" id="sa-dw"><label>${L('التاريخ', 'Date')}</label><input id="sa-d" type="date" value="${today()}"></div>
      <div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="sa-n" placeholder="${L('مثلاً: مش هيسلم الشحنة غير لما ياخد الدفعة', 'e.g. will not deliver until paid')}"></div></div>`,
    foot: `<button class="btn green" id="sa-ok">🔔 ${L('نبّه الحسابات', 'Alert accounts')}</button>` });
  $('#sa-w', m.el).onchange = e => $('#sa-dw', m.el).classList.toggle('hidden', e.target.value !== 'd');
  $('#sa-ok', m.el).onclick = async () => {
    const payee = $('#sa-p', m.el).value.trim(); if (!payee) return toast(L('اختار المورد', 'Choose the supplier'), true);
    const w = $('#sa-w', m.el).value, needed_by = w === 'd' ? $('#sa-d', m.el).value : supAddDays(today(), Number(w));
    const sup = sups.find(s => s.name.trim().toLowerCase() === payee.toLowerCase()), amount = Number($('#sa-a', m.el).value) || null;
    const old = (await fetchAll(() => S.sb.from('supplier_alerts').select('*').eq('status', 'open').eq('payee', payee)).catch(() => []))[0];
    if (old) { await supAlertAgain(old); m.close(); if (S.page === 'proc_pay') pageProcPay(); return; }   // same supplier still open → count it as a repeat
    const { data, error } = await S.sb.from('supplier_alerts').insert({ payee, supplier_id: sup?.id || null, po_id: pre.po_id || null, amount, needed_by, note: $('#sa-n', m.el).value.trim() || null, status: 'open', alert_count: 1, by_name: myName(), alert_log: [{ at: new Date().toISOString(), by: myName() }] }).select().single();
    if (error) return fail(error);
    await notify('accountant', `🔔 ${payee} — ${L('لازم ياخد', 'must receive')} ${amount ? money(amount) : ''} ${L('قبل', 'by')} ${needed_by}`, { kind: 'supalert', ref: data.id });
    m.close(); toast(L('اتبعت التنبيه للحسابات', 'Alert sent to accounts')); if (S.page === 'proc_pay') pageProcPay(); };
}
// buttons on the purchase order page
{ const base = openPo; openPo = async function (id) { await base(id); if (!can.proc()) return; const h = $('#page .page-head'); if (!h || $('#po-prq')) return;
    const { data: p } = await S.sb.from('v_pos').select('id,po_no,supplier_id,supplier_name,project_no,total,status').eq('id', id).maybeSingle(); if (!p || ['draft', 'cancelled'].includes(p.status)) return;
    h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="po-prq">💸 ${L('طلب صرف', 'Payment request')}</button><button class="btn ghost" id="po-sal">🔔 ${L('تنبيه دفع', 'Payment alert')}</button>`);
    $('#po-prq').onclick = () => payRequestForm({ payee: p.supplier_name, po_id: p.id, project_no: p.project_no, reason: p.po_no });
    $('#po-sal').onclick = () => supAlertForm({ payee: p.supplier_name, po_id: p.id }); }; }
Object.assign(PAGES, {
  acc_sup_dues: { t: L('مستحقات الموردين', 'Supplier dues'), ico: '📅', r: () => pageSupDues(), g: 'acc' },
  proc_pay: { t: L('طلبات الصرف والتنبيهات', 'Payment requests & alerts'), ico: '💸', r: () => pageProcPay(), g: 'proc' } });
// procurement dashboard: open alerts it raised that accounts did not answer yet
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'proc' || !can.proc() || S.page === 'proc_pay') return;
  const al = await q(() => fetchAll(() => S.sb.from('supplier_alerts').select('id,payee,amount,needed_by,alert_count').eq('status', 'open')));
  if (al.length) out.push({ cls: 'warn', txt: `🔔 ${al.length} ${L('تنبيه دفع لموردين لسه الحسابات ما ردتش عليه', 'supplier payment alert(s) not answered by accounts yet')} — ${al.slice(0, 3).map(a => esc(a.payee)).join('، ')}`, btn: L('افتح', 'Open'), fn: () => go('proc_pay') });
});
if (typeof NOTICE_GO === 'object') Object.assign(NOTICE_GO, { payreq: 'acc_sup_dues', supalert: 'acc_sup_dues' });

// =====================================================================================
// Desktop updates: a full-screen update screen — the program stops, the download shows on screen,
// then the program reopens on the new version (the installed shell stays as it is)
// =====================================================================================
(function () {
  if (!window.desktop || !window.desktop.checkUpdate || !window.desktop.applyUpdate) return;
  const cmpV = (a, b) => { const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
  let shown = false, ready = null, onReady = null;
  // The installed program starts its own download 4 seconds after opening and every 30 minutes, and checkUpdate() starts
  // another one into the same folder (no lock in the program). So while its download is due to be running, only wait for it.
  const BG_EVERY = 30 * 60000, BG_WAIT = 8 * 60000;
  function waitForBackground() {
    const left = BG_WAIT - (performance.now() % BG_EVERY);
    if (ready) return Promise.resolve(ready.version);
    if (left <= 0) return Promise.resolve(null);
    return new Promise(res => { const t = setTimeout(() => { onReady = null; res(null); }, left); onReady = v => { clearTimeout(t); onReady = null; res(v); }; });
  }
  // one check at a time, used by this screen and by the "تحديث" link
  let flight = null;
  window.rafcoCheckUpdate = () => flight || (flight = (async () => (await waitForBackground()) || window.desktop.checkUpdate())().finally(() => { flight = null; }));
  async function currentVer() { const v = String(await window.desktop.version() || ''); return /web/.test(v) ? null : v.trim(); }
  async function manifest() {
    const cfg = await window.desktop.getConfig(); if (!cfg?.supabaseUrl) return null;
    const base = cfg.supabaseUrl.replace(/\/+$/, '') + '/storage/v1/object/public/app-updates/';
    const r = await fetch(base + 'manifest.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null;
    const m = await r.json(); m._base = base; return m;
  }
  // rough download speed from a ~1 MB sample, to show a progress estimate while the program downloads
  async function sampleSpeed(m) {
    const f = (m.files || []).filter(x => x.s > 300000 && x.s < 2000000).sort((a, b) => a.s - b.s)[0]; if (!f) return null;
    const t0 = performance.now(); const r = await fetch(m._base + m.folder + '/' + f.p + '?s=' + Date.now(), { cache: 'no-store' }); await r.arrayBuffer();
    return f.s / Math.max(0.2, (performance.now() - t0) / 1000);   // bytes per second
  }
  function overlay(m) {
    let o = $('#upd-screen'); if (!o) { o = document.createElement('div'); o.id = 'upd-screen'; document.body.appendChild(o); }
    $('#upd-bar')?.remove();
    const total = (m.files || []).reduce((a, f) => a + (f.s || 0), 0);
    o.innerHTML = `<div class="upd-card"><img src="logo.png" alt="RAFCO"><h2>${L('تحديث جديد للبرنامج', 'New program update')} <span class="ltr">v${esc(m.version)}</span></h2>
      <div class="upd-notes">${esc(((t) => { const k = t.slice(1).search(/تحديث \d+\.\d+\.\d+:/); return k >= 0 ? t.slice(0, k + 1) : t; })(String(m.notes || '')).split(' — ').slice(0, 8).join(' • ')).slice(0, 700)}</div>
      <div id="upd-st"><div class="upd-msg">⏳ ${L('البرنامج هيقف ويبدأ التحديث خلال', 'The program will stop and update in')} <b id="upd-cd">20</b> ${L('ثانية — احفظ أي شغل مفتوح', 'seconds — save any open work')}</div>
        <button class="btn green" id="upd-now">⬇ ${L('ابدأ التحديث دلوقتي', 'Update now')}</button></div></div>`;
    let left = 20; const tm = setInterval(() => { left--; const c = $('#upd-cd'); if (c) c.textContent = left; if (left <= 0) { clearInterval(tm); go1(); } }, 1000);
    $('#upd-now').onclick = () => { clearInterval(tm); go1(); };
    let started = false;
    async function go1() {
      if (started) return; started = true;
      const st = $('#upd-st'); const t0 = Date.now(); let speed = null, pct = 0;
      st.innerHTML = `<div class="upd-msg">⬇ ${L('جاري تحميل التحديث… البرنامج واقف لحد ما يخلص', 'Downloading the update… the program is stopped until it finishes')}</div>
        <div class="upd-prog"><div id="upd-fill"></div></div><div class="upd-sub"><span id="upd-pct">0%</span> · <span class="ltr">${(total / 1048576).toFixed(1)} MB</span> · <span id="upd-el">0 ${L('ث', 's')}</span></div>`;
      sampleSpeed(m).then(s => { speed = s; }, () => {});
      const ti = setInterval(() => { const el = (Date.now() - t0) / 1000; $('#upd-el') && ($('#upd-el').textContent = Math.round(el) + ' ' + L('ث', 's'));
        pct = speed ? Math.min(95, (el * speed / Math.max(total, 1)) * 100) : Math.min(90, pct + (90 - pct) * 0.04);
        if ($('#upd-fill')) $('#upd-fill').style.width = pct.toFixed(0) + '%'; if ($('#upd-pct')) $('#upd-pct').textContent = pct.toFixed(0) + '%'; }, 500);
      if (!m.force) { st.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="upd-later">${L('كمّل شغلك — التحميل مكمل، وما تقفلش البرنامج', 'Keep working — the download continues, do not close the program')}</button>`);
        $('#upd-later').onclick = () => { o.style.display = 'none'; }; }
      let v = null, err = null; try { v = await window.rafcoCheckUpdate(); } catch (e) { err = e.message; }
      o.style.display = '';
      clearInterval(ti);
      if (v) {
        $('#upd-fill').style.width = '100%'; $('#upd-pct').textContent = '100%';
        st.insertAdjacentHTML('beforeend', `<div class="upd-msg ok">✔ ${L('التحديث خلص — البرنامج بيفتح تاني…', 'Update finished — the program is reopening…')}</div>`);
        setTimeout(() => window.desktop.applyUpdate(), 1500);
      } else {
        st.innerHTML = `<div class="upd-msg bad">⚠ ${L('التحميل ما كملش', 'The download did not finish')}${err ? ' — ' + esc(err) : ''} — ${L('غالباً النت', 'probably the connection')}</div>
          <button class="btn green" id="upd-retry">🔁 ${L('حاول تاني', 'Try again')}</button> ${m.force ? `<div class="muted">${L('التحديث ده إجباري — لازم ينزل قبل ما تكمل شغل', 'This update is required — it must be installed before you continue')}</div>` : `<button class="btn ghost" id="upd-skip">${L('كمّل على النسخة الحالية', 'Continue on the current version')}</button>`}`;
        $('#upd-retry').onclick = () => { started = false; go1(); };
        if ($('#upd-skip')) $('#upd-skip').onclick = () => { o.remove(); shown = false; };
      }
    }
  }
  async function poll() {
    if (shown) return;
    try {
      const cur = await currentVer(); if (!cur) return;
      const m = await manifest(); if (!m || !m.version || cmpV(m.version, cur) <= 0) return;
      const sv = window.desktop.shellVersion ? await window.desktop.shellVersion() : null;
      if (m.minShell && sv && cmpV(sv, m.minShell) < 0) return;   // needs a new installer — the old message handles it
      const o = $('#upd-screen'); if (o) o.style.display = '';
      shown = true; overlay(m);
    } catch (e) { console.warn('update poll', e); }
  }
  // the program's own background download finished → same screen (it goes fast because the files are already there)
  window.desktop.onUpdateReady && window.desktop.onUpdateReady(info => { ready = info || {}; if (onReady) onReady(ready.version); else if (!shown) poll(); });
  setTimeout(poll, 6000);
  setInterval(poll, 5 * 60 * 1000);
})();

// ======================================================================
//  2.12.2 — a quotation released while Word could not convert has no PDF: make it now (desktop) when Sales sends or downloads it
// ======================================================================

// ======================================================================
//  2.12.3 — a task the PM put on hold: no timer start / resume for the engineer or the department head until the PM lifts it
// ======================================================================
{ const base = openJob; openJob = async function (j, stage) {
    await base(j, stage);
    const { data: f } = await S.sb.from('eng_jobs').select('pm_hold,pm_hold_reason,pm_held_by_name,pm_held_at').eq('id', j.id).maybeSingle();
    if (!f?.pm_hold) return;
    const { body, foot } = lastModal(); if (!body || !foot) return;
    ['#jt-go', '#jt-res', '#jt-back', '#oj-acc', '#jt-fin'].forEach(s => $(s, foot)?.remove());
    body.insertAdjacentHTML('afterbegin', `<div class="msg err">⏸ ${L('مدير المشروع عامل هولد على الشغلانة دي — الشغل واقف لحد ما يفك الهولد', 'The PM put this task on hold — work stops until the hold is lifted')}${f.pm_hold_reason ? ': <b>' + esc(f.pm_hold_reason) + '</b>' : ''} <span class="muted">(${esc(f.pm_held_by_name || '')} ${esc(String(f.pm_held_at || '').slice(0, 10))})</span></div>`);
  }; }

// ======================================================================
//  2.12.4 — fabrication (assembly): a stage can only be done when the stage right before it is DONE and has QC OK
//  (the old rule let a piece skip a stage that was not done yet). N/A stages are skipped over.
// ======================================================================

// ======================================================================
//  2.12.5 — the PM (or the CEO) can take back a shipping request: "Cancel for now" with a reason, as long as nothing left the factory
// ======================================================================

// ======================================================================
//  2.12.5 — the store gets an alert on its module when fleet has set the vehicles and drivers (status "loading")
// ======================================================================
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'store' || !isStore()) return;
  const trs = await q(() => fetchAll(() => S.sb.from('transport_requests').select('id,tr_no,project_no,item_ids,weight_kg,destination,depart_at').eq('status', 'loading').order('id')));
  if (!trs.length) return;
  const tvs = await q(() => fetchAll(() => S.sb.from('trip_vehicles').select('tr_id,plate,driver_name,dn_id').in('tr_id', trs.map(t => t.id))));
  trs.forEach(t => { const vs = tvs.filter(v => v.tr_id === t.id), left = vs.filter(v => !v.dn_id);
    out.push({ txt: `🚛 <b class="ltr">${esc(t.tr_no || '')}</b> — ${esc(t.project_no)} ${esc(pname(t.project_no))} — ${fmt((t.item_ids || []).length)} ${L('قطعة', 'pcs')} / ${fmt(nz(t.weight_kg) / 1000, 2)} t → ${esc(t.destination || '')}
      — ${vs.map(v => `<span class="ltr">${esc(v.plate || '')}</span>${v.driver_name ? ' (' + esc(v.driver_name) + ')' : ''}${v.dn_id ? ' ✔' : ''}`).join('، ')}${t.depart_at ? ` — ${L('التحرك', 'departs')} <span class="num">${esc(String(t.depart_at).slice(0, 16).replace('T', ' '))}</span>` : ''}
      <span class="muted">${L('الحركة جهزت العربيات والسواقين — حمّل واعمل الدليفري نوت', 'fleet set the vehicles and drivers — load and issue the delivery notes')}${vs.length && left.length < vs.length ? ` (${vs.length - left.length}/${vs.length} ${L('اتحملت', 'loaded')})` : ''}</span>`,
      btn: L('افتح', 'Open'), fn: () => openTrip(t.id) }); });
});
{ const ob = openByCode; openByCode = async function (it) { const [, , , kind, x] = it;
    if (kind === 'trip') { const { data: t } = await S.sb.from('transport_requests').select('status').eq('id', x).maybeSingle();
      if (t?.status === 'loading') { await go('store_ship'); return openTrip(x); } }
    return ob(it); }; }

// ======================================================================
//  2.12.5 — QC check record per item: every OK / Reject is kept (date + time automatic, note, photos of the problem);
//  the item history (production stages → QC checks → shipping) opens from QC, Fabrication and Project Management
// ======================================================================
// open the history by clicking a mark in the QC and Fabrication tables (rows that carry the item id)
document.addEventListener('click', e => {
  const g = PAGES[S.page]?.g; if (!['qa', 'fab', 'pm'].includes(g)) return;
  const cell = e.target.closest('td'); const tr = cell?.closest('tr'); if (!tr || !cell.querySelector('b') || !cell.classList.contains('ltr')) return;
  const id = Number(tr.dataset.iid || tr.querySelector('input[data-id]')?.dataset.id); if (!id || cell.cellIndex > 2) return;
  e.preventDefault(); itemHistory(id);
}, true);
// PM: a search by mark + the pieces with QC rejects, inside the project's Fabrication tab
{ const base = openProject; openProject = async function (code, tab) { S._pjCode = code; return base(code, tab); }; }

// ======================================================================
//  2.12.5 — Round 13: client contacts (Sales / PM / QC), Word + PDF quotation editing by Sales,
//  automatic "Send to client" e-mails (quotation, design / detailing packages, QA/QC documents), QC records the client code
// ======================================================================


// the e-mail to the client, written and attached automatically: recipients from the project contacts (department first),
// New e-mail or Reply on the client's latest mail about the project; onSent runs only after the mail really left
async function composeToClient({ pno, dept, subject, html, files = [], fileChoices = null, words, extra = [], preferReply = false, onSent, title }) {
  let st; try { st = await mailCall('status'); } catch (e) { return fail(e); }
  if (!st.linked) { toast(L('اربط إيميلك الأول من RAFCO Mail', 'Link your e-mail first in RAFCO Mail'), true); return go('mail'); }
  MB.selfAddr = st.email; S._mailSig = st.signature || '';
  const cts = await loadContacts(pno);
  const all = [...cts.map(c => ({ email: c.email, name: c.name, pos: c.position, dept: c.dept })), ...extra.filter(e => e && !cts.some(c => c.email === String(e).toLowerCase())).map(e => ({ email: String(e).toLowerCase(), name: '', dept: '' }))];
  const inDept = all.filter(c => c.dept === dept); const def = new Set((inDept.length ? inDept : all).map(c => c.email));
  const m = modal({ wide: true, title: title || '📤 Send to client — ' + pno, body: `
      ${all.length ? `<h4>${L('هيتبعت لمين', 'Recipients')}</h4><div class="ct-pick">${all.map((c, i) => `<label class="chk"><select data-rc="${i}" class="sm"><option value="to" ${def.has(c.email) ? 'selected' : ''}>To</option><option value="cc">Cc</option><option value="" ${def.has(c.email) ? '' : 'selected'}>—</option></select>
        <b>${esc(c.name || c.email)}</b> <span class="muted">${esc([c.pos, ctDept(c.dept)].filter(Boolean).join(' — '))}</span> <span class="ltr muted">${esc(c.email)}</span></label>`).join('')}</div>`
        : `<div class="msg wait">${L('مفيش جهات اتصال للمشروع ده — ضيفها من "جهات اتصال العميل"، أو اكتب الإيميل في الخطوة الجاية', 'No contacts for this project — add them in "Client contacts", or type the address in the next step')}</div>`}
      ${fileChoices ? `<h4>📎 ${L('الملفات', 'Files')}</h4><div class="ct-pick">${fileChoices.map((f, i) => `<label class="chk"><input type="checkbox" data-fc="${i}" ${f.on ? 'checked' : ''}> <span class="ltr">${esc(f.name)}</span> <span class="muted">${f.size ? fmt(f.size / 1048576, 1) + ' MB' : ''}</span></label>`).join('')}</div>
        <div class="muted" style="font-size:12px">${L('الإيميل بيستحمل لحد حوالي 20 ميجا مرفقات', 'An e-mail takes up to about 20 MB of attachments')}</div>` : ''}
      <div class="chks col" style="margin-top:8px"><label class="chk"><input type="radio" name="ctm" value="new" ${preferReply ? '' : 'checked'}> ✉ ${L('إيميل جديد', 'New e-mail')}</label>
        <label class="chk"><input type="radio" name="ctm" value="reply" ${preferReply ? 'checked' : ''}> ↩ ${L('Reply على آخر إيميل للعميل عن المشروع', "Reply on the client's latest mail about the project")}</label></div><div id="ct-th"></div>`,
    foot: `<button class="btn green" id="ct-go">${L('جهّز الإيميل ›', 'Prepare the e-mail ›')}</button>` });
  let th = [];
  const pickNow = () => { const to = [], cc = []; $$('[data-rc]', m.el).forEach(s => { const c = all[Number(s.dataset.rc)]; if (s.value === 'to') to.push(c.email); if (s.value === 'cc') cc.push(c.email); }); return { to, cc }; };
  // 2.16: Reply → pick the person → pick which of his e-mails to answer (from the saved mail, fast)
  const mailsOf = async a => { a = String(a || '').toLowerCase(); if (!a) return [];
    const cols = 'folder,uid,subject,date,from_name,from_addr,to_list';
    const [f1, f2] = await Promise.all([S.sb.from('mail_msgs').select(cols).eq('user_id', S.user.id).ilike('from_addr', a).order('date', { ascending: false }).limit(25),
      S.sb.from('mail_msgs').select(cols).eq('user_id', S.user.id).contains('to_list', [{ address: a }]).order('date', { ascending: false }).limit(25)]);
    let it = [...(f1.data || []), ...(f2.data || [])].map(x => ({ folder: x.folder, uid: x.uid, subject: x.subject, date: x.date, from: [{ name: x.from_name, address: x.from_addr }], to: x.to_list || [] }));
    if (!it.length) { try { it = (await mailCall('thread', { address: a })).items || []; } catch (e) { /* */ } }
    const seen = new Set(); return it.filter(x => { const k = x.folder + ':' + x.uid; if (seen.has(k)) return false; seen.add(k); return true; }).sort((x, y) => new Date(y.date) - new Date(x.date)).slice(0, 25); };
  const loadTh = async () => { const box = $('#ct-th', m.el); if ($('[name="ctm"]:checked', m.el).value !== 'reply') return box.innerHTML = '';
    const ppl = [...new Map([...pickNow().to, ...pickNow().cc, ...all.map(c => c.email)].filter(Boolean).map(a => [a, all.find(c => c.email === a)])).entries()];
    box.innerHTML = `<div class="rp-box"><div><b>1. ${L('هترد على مين؟', 'Reply to whom?')}</b><div class="rp-ppl">${ppl.map(([a, c], i) => `<label class="chk"><input type="radio" name="rp-p" value="${esc(a)}" ${i ? '' : 'checked'}> <b>${esc(c?.name || a)}</b> <span class="ltr muted">${esc(a)}</span></label>`).join('')
        || `<div class="muted">${L('مفيش جهات اتصال — اكتب الإيميل', 'No contacts — type the address')}</div>`}<input id="rp-a" class="ltr" placeholder="${L('أو اكتب إيميل تاني…', 'or type another address…')}" style="margin-top:4px"></div></div>
      <div><b>2. ${L('على أنهي إيميل؟', 'On which e-mail?')}</b><input id="rp-q" type="search" placeholder="🔎 ${L('دوّر بالموضوع / الاسم / الإيميل / التاريخ / رقم الجوب — Enter يدوّر في الميل كله', 'Search subject / name / address / date / job no — Enter searches the whole mailbox')}" style="margin:4px 0;width:100%"><div id="rp-l"></div></div></div>`;
    const list = async a => { const l = $('#rp-l', m.el); l.innerHTML = '<div class="loading">…</div>'; th = await mailsOf(a);
      l.innerHTML = th.length ? th.map((x, i) => `<label class="chk rp-m"><input type="radio" name="ct-t" value="${i}" ${i ? '' : 'checked'}> <b>${esc(x.subject || '(no subject)')}</b> <span class="muted">${esc(dtShort(x.date))} — ${esc(x.folder === 'INBOX' ? who(x.from) : 'To: ' + who(x.to))}</span></label>`).join('')
        : `<div class="msg wait">${L('مفيش إيميلات مع الشخص ده — اختار شخص تاني، أو اختار "إيميل جديد"', 'No e-mails with this person — pick someone else, or choose "New e-mail"')}</div>`; };
    // 2.35 (N81): search the list as you type; Enter (or nothing found) also searches the whole mailbox
    const rpQ = $('#rp-q', m.el); let rpT = null;
    const rpFilter = () => { const q = rpQ.value.trim().toLowerCase(); let n = 0; $$('.rp-m', m.el).forEach(lb => { const ok = !q || lb.textContent.toLowerCase().includes(q); lb.style.display = ok ? '' : 'none'; if (ok) n++; }); return n; };
    const rpWide = async () => { const q = rpQ.value.trim(); if (q.length < 3) return; const l = $('#rp-l', m.el); const cols = 'folder,uid,subject,date,from_name,from_addr,to_list';
      const { data } = await S.sb.from('mail_msgs').select(cols).eq('user_id', S.user.id).or(`subject.ilike.%${q.replace(/[%,()]/g, ' ')}%,from_addr.ilike.%${q.replace(/[%,()]/g, ' ')}%,from_name.ilike.%${q.replace(/[%,()]/g, ' ')}%`).order('date', { ascending: false }).limit(30);
      let more = (data || []).map(x => ({ folder: x.folder, uid: x.uid, subject: x.subject, date: x.date, from: [{ name: x.from_name, address: x.from_addr }], to: x.to_list || [] }));
      if (!more.length) { try { more = (await mailCall('search', { q })).items || []; } catch (e) { /* */ } }
      const have = new Set(th.map(x => x.folder + ':' + x.uid)); more = more.filter(x => !have.has(x.folder + ':' + x.uid)); if (!more.length) { if (!rpFilter()) toast(L('مفيش إيميلات بالكلام ده', 'No e-mails match'), true); return; }
      const start = th.length; th = th.concat(more);
      l.insertAdjacentHTML('beforeend', more.map((x, k) => `<label class="chk rp-m"><input type="radio" name="ct-t" value="${start + k}"> <b>${esc(x.subject || '(no subject)')}</b> <span class="muted">${esc(dtShort(x.date))} — ${esc(x.folder === 'INBOX' ? who(x.from) : 'To: ' + who(x.to))}</span> <span class="pill gray">🔎</span></label>`).join(''));
      rpFilter(); };
    rpQ.oninput = () => { clearTimeout(rpT); const n = rpFilter(); if (!n) rpT = setTimeout(rpWide, 600); };
    rpQ.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); rpWide(); } };
    $$('[name="rp-p"]', m.el).forEach(x => x.onchange = () => list(x.value));
    $('#rp-a', m.el).onchange = e => { const v = e.target.value.trim(); if (v) { $$('[name="rp-p"]', m.el).forEach(x => { x.checked = false; }); list(v); } };
    if (ppl.length) list(ppl[0][0]); else $('#rp-l', m.el).innerHTML = ''; };
  $$('[name="ctm"]', m.el).forEach(x => x.onchange = loadTh); if (preferReply) loadTh();
  $('#ct-go', m.el).onclick = async () => {
    const { to, cc } = pickNow(), mode = $('[name="ctm"]:checked', m.el).value, ti = Number($('[name="ct-t"]:checked', m.el)?.value);
    if (mode === 'reply' && !th[ti]) return toast(L('اختار الإيميل اللي هترد عليه — أو اختار "إيميل جديد"', 'Choose the e-mail to reply to — or choose "New e-mail"'), true);
    const b = $('#ct-go', m.el); b.disabled = true; b.textContent = L('بيجهز…', 'Preparing…');
    let F = [...files];
    try { if (fileChoices) for (const [i, f] of fileChoices.entries()) { f.picked = !!$(`[data-fc="${i}"]`, m.el)?.checked; if (!f.picked) continue; const { blob } = await getBlob(f.path); F.push(new File([blob], f.name, { type: blob.type || '' })); } }
    catch (e) { b.disabled = false; b.textContent = L('جهّز الإيميل ›', 'Prepare the e-mail ›'); return fail(e); }
    const mb = F.reduce((a, f) => a + f.size, 0) / 1048576; if (mb > 20 && !(await confirmBox(`${L('المرفقات', 'Attachments')} ${fmt(mb, 1)} MB — ${L('ممكن الإيميل يترفض. تكمل؟', 'the mail may be refused. Continue?')}`))) { b.disabled = false; b.textContent = L('جهّز الإيميل ›', 'Prepare the e-mail ›'); return; }
    m.close();
    let cm;
    if (mode === 'reply' && th[ti]) { MB.folder = th[ti].folder; const src = await mailCall('get', { folder: th[ti].folder, uid: th[ti].uid, peek: true });
      cm = mailCompose({ mode: 'reply', src, html, files: F, project_no: pno, title: `↩ Reply — ${pno}` });
      const from = (src.from[0] || {}).address?.toLowerCase(); const ccAll = [...to, ...cc].filter(a => a && a !== from); setTimeout(() => { const i = $('#mc-cc', cm.el); if (i) i.value = [i.value, ...ccAll].filter(Boolean).join(', '); }, 30); }
    else { cm = mailCompose({ to: to.join(', '), subject, html, files: F, project_no: pno, title: title || `✉ ${pno}` }); setTimeout(() => { const i = $('#mc-cc', cm.el); if (i && cc.length) i.value = cc.join(', '); }, 30); }
    const sb = $('#mc-go', cm.el), orig = sb.onclick; sb.onclick = async () => { const r = await orig(); if (r && onSent) { try { await onSent(r); } catch (e) { fail(e); } } return r; };
  };
}

// ---------------- Sales: contacts card on the order + the quotation Word / PDF (download, edit in Word, upload → new PDF) ----------------
{ const base = openRfq; openRfq = async function (id, tab) { await base(id, tab);
    try { const { data: r } = await S.sb.from('rfqs').select('id,pcode,client_id,status,project_name').eq('id', id).maybeSingle(); if (!r?.pcode) return;
      const anchor = $('#r8-ban') || $('.flowbar'); if (!anchor || $('#rfq-ct')) return;
      anchor.insertAdjacentHTML('afterend', `<details id="rfq-ct" class="ct-det"><summary>📇 ${L('جهات اتصال العميل', 'Client contacts')}</summary><div id="rfq-ct-b"></div></details><div id="rfq-q"></div>`);
      const det = $('#rfq-ct'); const n = (await loadContacts(r.pcode)).length; if (!n && can.sales()) det.open = true;
      $('summary', det).insertAdjacentHTML('beforeend', ` <span class="muted">(${n})</span>`);
      det.addEventListener('toggle', () => { if (det.open && !$('#rfq-ct-b').innerHTML) contactsPanel($('#rfq-ct-b'), r.pcode, { client_id: r.client_id, dept: 'commercial' }); }); if (det.open) contactsPanel($('#rfq-ct-b'), r.pcode, { client_id: r.client_id, dept: 'commercial' });
      quoteFilesBox($('#rfq-q'), r);
    } catch (e) { console.warn(e); } }; }
// Sales "Send to client": the quotation PDF, To = the client contacts, Reply on the client's last mail (the RFQ) by default

// ---------------- PM: contacts tab on the project + design / detailing packages e-mailed to the client ----------------
addProjTab('contacts', () => '📇 ' + L('جهات اتصال العميل', 'Client contacts'), async (el, code) => { const { data: p } = await S.sb.from('projects').select('client_id').eq('project_no', code).maybeSingle(); contactsPanel(el, code, { client_id: p?.client_id, dept: 'project' }); });

// ---------------- QA/QC documents: QC prepares → PM OK → QC (or the PM) e-mails it → QC records Code A / B / C with the approval ----------------
QA_ST.pm_ok = [L('مدير المشروع وافق — الجودة تبعته', 'PM OK — QC sends it'), 'ret'];
{ const base = qaPanel; qaPanel = async function (el, pno) { await base(el, pno); if (!el.isConnected) return;
    el.insertAdjacentHTML('beforeend', '<div id="qa-ct"></div>'); const { data: p } = await S.sb.from('projects').select('client_id').eq('project_no', pno).maybeSingle(); contactsPanel($('#qa-ct', el), pno, { client_id: p?.client_id, dept: 'qa' }); }; }
qaDocModal = async function (d, after, view) {
  const fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('job_id', d.id).in('kind', ['qa', 'qa_approval']).order('id')).catch(() => []);
  const docF = fs.filter(f => f.kind === 'qa'), apprF = fs.filter(f => f.kind === 'qa_approval');
  const qa = qaCan() && !view, pm = can.pm() && !view;
  const m = modal({ wide: true, title: `🧪 ${qaLabel(d.kind)} — ${d.project_no} — Rev${d.rev}`, body: `<p><span class="pill ${(QA_ST[d.status] || ['', 'gray'])[1]}">${esc((QA_ST[d.status] || [d.status])[0])}</span> ${d.prepared_by_name ? '— ' + esc(d.prepared_by_name) : ''}${d.pm_ok_by_name ? ` — ${L('موافقة مدير المشروع', 'PM OK')}: ${esc(d.pm_ok_by_name)}` : ''}</p>
      <div class="form-grid"><div class="field span2"><label>${L('العنوان', 'Title')}</label><input id="qd-t" value="${esc(d.title || '')}" ${qa ? '' : 'disabled'}></div></div>
      ${d.kind === 'finishing' ? `<h3 class="sec">${L('نظام التشطيب', 'Finishing system')}</h3><div id="qd-fin">${finishingForm(d.finishing)}</div>` : ''}
      <h3 class="sec">${L('الملفات', 'Files')}</h3><div id="qd-f">${filesHtml(docF, 'qf')}</div>${qa && ['required', 'in_progress', 'ready'].includes(d.status) ? `<input type="file" id="qd-up" multiple>` : ''}
      ${apprF.length ? `<h3 class="sec">✅ ${L('اعتماد العميل', 'Client approval')}</h3><div>${filesHtml(apprF, 'qa2')}</div>` : ''}
      ${d.client_comments ? `<div class="msg wait">${L('كومنتات العميل', 'Client comments')}: ${esc(d.client_comments)}</div>` : ''}
      <div class="field"><label>${L('ملاحظات', 'Notes')}</label><textarea id="qd-n" rows="2" ${qa || pm ? '' : 'disabled'}>${esc(d.notes || '')}</textarea></div>`,
    foot: `${qa && ['required', 'in_progress'].includes(d.status) ? `<button class="btn ghost" id="qd-save">${L('حفظ', 'Save')}</button><button class="btn green" id="qd-ready">✔ ${L('جاهز — لمدير المشروع', 'Ready — to the PM')}</button>` : ''}
      ${pm && d.status === 'ready' ? `<button class="btn green" id="qd-ok">✔ ${L('موافق — الجودة تبعته للعميل', 'OK — QC sends it to the client')}</button><button class="btn ghost" id="qd-mail">📤 ${L('هبعته أنا', 'I will send it')}</button>` : ''}
      ${qa && d.status === 'pm_ok' ? `<button class="btn green" id="qd-mail">📤 Send to client</button><button class="btn ghost" id="qd-sent">✔ ${L('اتبعت خلاص (من غير إيميل)', 'Already sent (no e-mail)')}</button>` : ''}
      ${(qa || isCEO()) && !view && d.status === 'sent' ? ['A', 'B', 'C'].map(c => `<button class="btn ${c === 'C' ? 'red' : 'green'}" data-code="${c}">Code ${c}</button>`).join('') : ''}${isCEO() ? ceoBtn('qa_docs', d.id) : ''}` });
  wireFiles(m.el, docF, 'qf'); wireFiles(m.el, apprF, 'qa2');
  const fin = $('#qd-fin', m.el); if (fin) { const rd = () => { $('#fn-tot', m.el).textContent = fmt(finishingRead(m.el).total_dft, 0); };
    fin.addEventListener('input', rd);
    fin.addEventListener('click', e => { if (e.target.closest('#fn-add')) { const f = finishingRead(m.el); f.coats.push({ coat: '', product: '', dft: '' }); fin.innerHTML = finishingForm(f); return; }
      const x = e.target.closest('[data-fx]'); if (!x) return; const f = finishingRead(m.el); f.coats.splice(Number(x.dataset.fx), 1); fin.innerHTML = finishingForm(f); }); }
  const save = async (extra = {}) => { const patch = { title: $('#qd-t', m.el).value.trim() || null, notes: $('#qd-n', m.el).value.trim() || null, ...extra };
    if (fin && qa) patch.finishing = finishingRead(m.el);
    const up = $('#qd-up', m.el); if (up && up.files.length) await attachFiles(d.project_no, 'qa', [...up.files], { kind: 'qa', job_id: d.id });
    const { error } = await S.sb.from('qa_docs').update(patch).eq('id', d.id); if (error) throw error; };
  const on = (s, f) => { const b = $(s, m.el); if (b) b.onclick = async () => { try { await f(); m.close(); refreshInbox(); after(); } catch (e) { fail(e); } }; };
  on('#qd-save', () => save({ status: d.status === 'required' ? 'in_progress' : d.status, prepared_by_name: myName() }));
  on('#qd-ready', async () => { if (!docF.length && !($('#qd-up', m.el)?.files.length) && d.kind !== 'finishing') throw new Error(L('ارفع ملف المستند', 'Attach the document file'));
    await save({ status: 'ready', prepared_by_name: myName() }); await logEvent({ pcode: d.project_no }, 'qa:ready', `${qaLabel(d.kind)} Rev${d.rev}`);
    await notify('pm', `🧪 ${d.project_no}: ${qaLabel(d.kind)} Rev${d.rev} ${L('جاهز — مستني موافقتك', 'is ready — waiting for your OK')}`, { project_no: d.project_no, kind: 'pm' }); });
  on('#qd-ok', async () => { const { error } = await S.sb.from('qa_docs').update({ status: 'pm_ok', pm_ok_at: new Date().toISOString(), pm_ok_by_name: myName(), notes: $('#qd-n', m.el).value.trim() || null }).eq('id', d.id); if (error) throw error;
    await logEvent({ pcode: d.project_no }, 'qa:pm_ok', `${qaLabel(d.kind)} Rev${d.rev}`);
    await notify(['qa', 'dept:qa'], `📤 ${d.project_no}: ${qaLabel(d.kind)} Rev${d.rev} — ${L('مدير المشروع وافق — ابعته للعميل', 'the PM approved — send it to the client')}`, { project_no: d.project_no, kind: 'qa' }); });
  on('#qd-sent', async () => { await save({ status: 'sent', sent_at: new Date().toISOString() }); await logEvent({ pcode: d.project_no }, 'qa:sent', `${qaLabel(d.kind)} Rev${d.rev}`); });
  $('#qd-mail', m.el)?.addEventListener('click', async () => { m.close(); const { data: p } = await S.sb.from('projects').select('name').eq('project_no', d.project_no).maybeSingle();
    const t = `${d.project_no} — ${qaLabel(d.kind)} Rev${revS(d.rev)}${d.title ? ' — ' + d.title : ''}`;
    composeToClient({ pno: d.project_no, dept: 'qa', subject: `${t} — For Approval`, html: `Dear Sir,<br><br>Please find attached <b>${esc(QA_KINDS[d.kind]?.[0] || d.kind)} Rev${revS(d.rev)}</b>${d.title ? ' — ' + esc(d.title) : ''} for project <b>${esc(d.project_no)} — ${esc(p?.name || '')}</b>, submitted for your review and approval.<br><br>Best regards,`,
      fileChoices: docF.map(f => ({ name: f.name, path: fileRef(f), size: f.size, on: true })), words: `${d.project_no} ${p?.name || ''}`, title: `📤 ${t}`,
      onSent: async () => { await S.sb.from('qa_docs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', d.id); await logEvent({ pcode: d.project_no }, 'qa:sent', `${qaLabel(d.kind)} Rev${d.rev} — ${L('بالإيميل', 'by e-mail')}`); refreshInbox(); after(); } }); });
  // the client's answer: QC records the code and attaches the approval (required for A and B)
  $$('[data-code]', m.el).forEach(b => b.onclick = () => { const c = b.dataset.code;
    const cm = modal({ title: `Code ${c} — ${qaLabel(d.kind)} Rev${d.rev}`, body: `<div class="field"><label>📎 ${L('الاعتماد / رد العميل (ملف أو صورة)', 'Approval / client reply (file or photo)')} ${c === 'C' ? '' : '*'}</label><input type="file" id="cc-f" multiple></div>
        <div class="field"><label>${L('كومنتات العميل', 'Client comments')} ${c === 'A' ? '' : '*'}</label><textarea id="cc-n" rows="3"></textarea></div>`, foot: `<button class="btn ${c === 'C' ? 'red' : 'green'}" id="cc-ok">Code ${c}</button>` });
    $('#cc-ok', cm.el).onclick = async () => { const files = [...$('#cc-f', cm.el).files], txt = $('#cc-n', cm.el).value.trim();
      if (c !== 'C' && !files.length) return toast(L('ارفق الاعتماد', 'Attach the approval'), true); if (c !== 'A' && !txt) return toast(L('اكتب كومنتات العميل', 'Enter the client comments'), true);
      try { if (files.length) await attachFiles(d.project_no, 'qa', files, { kind: 'qa_approval', job_id: d.id });
        await S.sb.from('qa_docs').update({ status: c, coded_at: new Date().toISOString(), client_comments: txt || null, coded_by_name: myName() }).eq('id', d.id);
        if (c === 'C') await S.sb.from('qa_docs').insert({ project_no: d.project_no, kind: d.kind, rev: d.rev + 1, status: 'in_progress', title: d.title, finishing: d.finishing });
        await logEvent({ pcode: d.project_no }, 'qa:code', `${qaLabel(d.kind)} Rev${d.rev}: Code ${c}${txt ? ' — ' + txt : ''} (${myName()})`);
        await notify(['pm', 'qa'], `🧪 ${d.project_no}: ${qaLabel(d.kind)} Rev${d.rev} — Code ${c}${c === 'C' ? ' — ' + L('ريفيجن جديدة', 'new revision') : ''}`, { project_no: d.project_no, kind: 'qa' });
        cm.close(); m.close(); refreshInbox(); after(); } catch (e) { fail(e); } }; });
};

// Cleanup round: the 💬 chat button on invoice requests (added in r6) was lost when that
// screen was rebuilt in r12 — hook it again (trips: see fleet.js).
{ const hook = (name, info) => { const base = window[name]; if (typeof base !== 'function') return;
    window[name] = async function (...a) { const r = await base.apply(this, a); try { const x = await info(...a); if (x) await addChat(x.type, x.id, x.title, x.pno, x.to); } catch (e) { console.warn(e); } return r; }; };
  const one = async (tbl, id, cols) => (await S.sb.from(tbl).select(cols).eq('id', id).maybeSingle()).data || {};
  hook('openInvReq', async r => ({ type: 'invreq', id: r.id, title: `🧾 ${L('طلب فاتورة', 'Invoice request')} — ${r.project_no} ${r.milestone || ''}`, pno: r.project_no, to: ['accountant'] }));
}
