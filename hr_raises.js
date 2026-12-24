/* RAFCO ERP — raises: HR prepares, the CEO approves, the pay follows the effective date.
   The server (emp_raise_* functions and the emp_pay_guard trigger) keeps the rule; these are its screens. */
'use strict';

const RAISE_ITEM = { basic: L('الراتب الأساسي', 'Basic salary'), housing: L('بدل سكن', 'Housing allowance'), transport: L('بدل مواصلات', 'Transportation allowance'), comm: L('بدل اتصالات', 'Communication allowance'), food: L('بدل أكل', 'Food allowance'), other: L('بدل أخرى', 'Other allowance'),
  salary: L('التكلفة الشهرية', 'Monthly cost'), remote_salary: L('راتب العمل عن بُعد', 'Remote work salary'), remote_allowance: L('بدل العمل عن بُعد', 'Remote work allowance') };
const RAISE_ST = { pending: [L('مستني اعتماد الـ CEO', 'Waiting for the CEO'), 'ret'], approved: [L('معتمد', 'Approved'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'], cancelled: [L('اتسحب', 'Withdrawn'), 'gray'] };
const raiseSt = r => r.status === 'approved' && !r.applied_at ? [L('معتمد — هيتطبق في تاريخه', 'Approved — applies on its date'), 'ret'] : RAISE_ST[r.status];
const raiseEdit = () => isCEO() || (can.hr() && permCan('hr_emps', 'e'));
const payItem = (e, k) => k === 'basic' ? basicOf(e) : k === 'salary' || k.startsWith('remote_') ? nz(e[k]) : e.basic_salary ? nz(e.allowances?.[k]) : 0;   // before the split the total is the basic
const raiseItems = e => [...(e.emp_type === 'monthly' ? ['salary'] : ['basic', ...Object.keys(ALW)]), ...(isRemote(e) ? ['remote_salary', 'remote_allowance'] : [])];
const raiseCur = (e, k) => k.startsWith('remote_') ? e?.remote_currency || 'SAR' : 'SAR';
const raisesOf = async id => fetchAll(() => { const q = S.sb.from('emp_raises').select('*'); return (id ? q.eq('employee_id', id) : q).order('id', { ascending: false }); });
// approved raises whose day has come go into the records; called before any screen that shows or uses the pay
const raisesDue = async () => { const { data } = await S.sb.rpc('emp_raise_apply'); if (data) S._pplAll = null; return data; };
const raiseReviews = rows => Object.values(rows.reduce((o, r) => { (o[r.review_id] = o[r.review_id] || []).push(r); return o; }, {})).map(l => l.sort((a, b) => a.id - b.id));
const raiseDiff = r => { const d = nz(r.new_amount) - nz(r.old_amount); return `<span dir="ltr" class="num ${d < 0 ? 'neg' : ''}">${d > 0 ? '+' : ''}${money(d)}${nz(r.old_amount) ? ` (${fmt(d / r.old_amount * 100, 1)}%)` : ''}</span>`; };
const raiseTable = (rows, e) => `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('البند', 'Item')}</th><th>${L('قبل', 'Previous')}</th><th>${L('بعد', 'New')}</th><th>${L('الزيادة', 'Increase')}</th><th>${L('تاريخ السريان', 'Effective date')}</th><th>${L('ملاحظات', 'Notes')}</th><th>${L('الحالة', 'Status')}</th><th>${L('اعتمدها', 'Decided by')}</th></tr></thead><tbody>${rows.map(r => { const s = raiseSt(r);
  return `<tr><td>${esc(RAISE_ITEM[r.item] || r.item)}${raiseCur(e, r.item) !== 'SAR' ? ` (${esc(raiseCur(e, r.item))})` : ''}</td><td class="num">${money(r.old_amount)}</td><td class="num"><b>${money(r.new_amount)}</b></td><td>${raiseDiff(r)}</td><td class="num">${esc(r.effective_date)}</td><td>${esc(r.note || '')}${r.decision_note ? `<br><span class="muted">${esc(r.decision_note)}</span>` : ''}</td><td><span class="pill ${s[1]}">${s[0]}</span></td><td>${esc(r.decided_by_name || '')} <span class="muted">${esc((r.decided_at || '').slice(0, 10))}</span></td></tr>`; }).join('')}</tbody></table></div>`;
// months whose payroll already left HR: a raise dated inside them does not change what was sent
async function raiseClosedMonths(date) { const ps = await fetchAll(() => S.sb.from('payrolls').select('month,status').gte('month', date.slice(0, 7))).catch(() => []); return ps.filter(p => !['draft', 'rejected'].includes(p.status)).map(p => p.month).sort(); }
const raiseLate = ms => ms.length ? `<div class="msg wait">⚠ ${L('مسير الرواتب اتبعت خلاص عن', 'The payroll was already sent for')} ${esc(ms.join('، '))}. ${L('فرق الشهور دي مش بيتحسب لوحده، ولازم يتصرف لوحده.', 'The difference for these months is not added by itself and has to be paid separately.')}</div>` : '';

async function raiseRequest(e, after) {
  const items = raiseItems(e), all = await raisesOf(e.id), open = all.filter(r => r.status === 'pending' || (r.status === 'approved' && !r.applied_at)).map(r => r.item);
  const m = modal({ wide: true, title: `💹 ${L('طلب زيادة', 'Raise request')} — ${e.name}`, body: `<p class="muted">${L('اكتب المبلغ الجديد أو قيمة الزيادة للبنود اللي هتتغير بس. المرتب مش بيتغير غير بعد اعتماد الـ CEO.', 'Enter the new amount or the increase, only for the items that change. The pay changes only after the CEO approves.')}</p>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('البند', 'Item')}</th><th>${L('الحالي', 'Current')}</th><th>${L('الزيادة', 'Increase')}</th><th>${L('الجديد', 'New')}</th></tr></thead><tbody>${items.map(k => `<tr><td>${esc(RAISE_ITEM[k])}${raiseCur(e, k) !== 'SAR' ? ` (${esc(raiseCur(e, k))})` : ''}</td><td class="num">${money(payItem(e, k))}</td>${open.includes(k) ? `<td colspan="2"><span class="pill ret">${L('فيه طلب مفتوح', 'a request is open')}</span></td>` : `<td><input type="number" step="any" data-d="${k}" style="width:120px"></td><td><input type="number" step="any" min="0" data-n="${k}" style="width:120px"></td>`}</tr>`).join('')}</tbody></table></div>
    <div class="form-grid" style="margin-top:10px"><div class="field"><label>${L('تاريخ السريان', 'Effective date')} *</label><input type="date" id="rz-d" value="${today()}"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="rz-n"></div></div><div id="rz-w"></div><p id="rz-t"></p>`,
    foot: `<button class="btn green" id="rz-ok">${isCEO() ? L('حفظ واعتماد', 'Save and approve') : L('ابعت للـ CEO', 'Send to the CEO')}</button>` });
  const q = s => $(s, m.el), r2 = v => Math.round(v * 100) / 100, picked = () => items.map(k => ({ item: k, x: q(`[data-n="${k}"]`) })).filter(i => i.x && i.x.value !== '' && Number(i.x.value) !== payItem(e, i.item)).map(i => ({ item: i.item, new_amount: Number(i.x.value) }));
  const tot = () => { const p = picked().filter(i => !i.item.startsWith('remote_')), was = wageOf(e), now = was + p.reduce((a, i) => a + i.new_amount - payItem(e, i.item), 0); q('#rz-t').innerHTML = `${L('إجمالي الراتب والبدلات', 'Salary and allowances')}: <b class="num">${money(was)}</b> ${L('←', '→')} <b class="num">${money(now)}</b> SAR`; };
  items.forEach(k => { const d = q(`[data-d="${k}"]`), n = q(`[data-n="${k}"]`); if (!d) return; d.oninput = () => { n.value = d.value === '' ? '' : r2(payItem(e, k) + Number(d.value)); tot(); }; n.oninput = () => { d.value = n.value === '' ? '' : r2(Number(n.value) - payItem(e, k)); tot(); }; });
  const late = async () => { q('#rz-w').innerHTML = q('#rz-d').value ? raiseLate(await raiseClosedMonths(q('#rz-d').value)) : ''; }; q('#rz-d').onchange = late; late(); tot();
  q('#rz-ok').onclick = async () => { const p = picked(), d = q('#rz-d').value; if (!p.length) return toast(L('اكتب مبلغ جديد لبند واحد على الأقل', 'Enter a new amount for at least one item'), true); if (p.some(i => i.new_amount < 0)) return toast(L('المبلغ مينفعش يبقى بالسالب', 'An amount cannot be negative'), true); if (!d) return toast(L('اكتب تاريخ السريان', 'Enter the effective date'), true);
    const { data, error } = await S.sb.rpc('emp_raise_request', { p_employee: e.id, p_items: p, p_date: d, p_note: q('#rz-n').value.trim() || null }); if (error) return fail(error);
    if (isCEO()) { const x = await S.sb.rpc('emp_raise_decide', { p_review: data, p_ok: true, p_note: null }); if (x.error) return fail(x.error); }
    S._pplAll = null; m.close(); toast(isCEO() ? L('اتسجلت واتعتمدت ✔', 'Recorded and approved ✔') : L('اتبعت للـ CEO ✔', 'Sent to the CEO ✔')); refreshInbox(); after ? after() : go(S.page); };
}

async function raiseOpen(review) {
  const rows = (await fetchAll(() => S.sb.from('emp_raises').select('*').eq('review_id', review).order('id'))); if (!rows.length) return toast(L('الطلب مش موجود', 'Request not found'), true);
  const r = rows[0], { data: e } = await S.sb.from('employees').select('*').eq('id', r.employee_id).maybeSingle(), late = r.status === 'pending' ? raiseLate(await raiseClosedMonths(r.effective_date)) : '';
  const m = modal({ wide: true, title: `💹 ${L('زيادة', 'Raise')} — ${e?.name || ''} ${e?.emp_no || ''}`, body: `<p>${esc([e?.position, e?.dept].filter(Boolean).join(' — '))}<br><span class="muted">${L('طلبها', 'Requested by')} ${esc(r.requested_by_name || '')} ${esc((r.requested_at || '').slice(0, 10))}</span></p>${raiseTable(rows, e)}
      <p>${L('إجمالي الراتب والبدلات دلوقتي', 'Salary and allowances now')}: <b class="num">${money(e ? wageOf(e) : 0)}</b> SAR</p>${late}`,
    foot: `${r.status === 'pending' && isCEO() ? `<button class="btn red" id="rz-x">✖ ${L('رفض', 'Reject')}</button><button class="btn green" id="rz-y">✔ ${L('اعتماد', 'Approve')}</button>` : ''}${raiseEdit() && (r.status === 'pending' || (isCEO() && r.status === 'approved' && !r.applied_at)) && !(isCEO() && r.status === 'pending') ? `<button class="btn ghost" id="rz-c">↩ ${L('اسحب الطلب', 'Withdraw')}</button>` : ''}` });
  const done = async (fn, a, msg) => { const { error } = await S.sb.rpc(fn, a); if (error) return fail(error); S._pplAll = null; if (fn === 'emp_raise_decide') await notify('hr', `💹 ${L('طلب زيادة اترد عليه', 'A raise request was answered')}`, { kind: 'raise', ref: review }); m.close(); toast(msg); refreshInbox(); go(S.page); };
  const on = (s, f) => { const b = $(s, m.el); if (b) b.onclick = f; };
  on('#rz-y', () => done('emp_raise_decide', { p_review: review, p_ok: true, p_note: null }, L('اتعتمدت ✔', 'Approved ✔')));
  on('#rz-x', async () => { const n = ((await prompt2(L('سبب الرفض', 'Reason for rejecting'), '')) || '').trim(); if (n) done('emp_raise_decide', { p_review: review, p_ok: false, p_note: n }, L('اترفضت', 'Rejected')); });
  on('#rz-c', () => done('emp_raise_cancel', { p_review: review }, L('اتسحب', 'Withdrawn')));
}

// ---------- the list ----------
PAGES.hr_raises = { t: 'الزيادات السنوية', ico: '💹', g: 'hr', permAs: 'hr_emps', r: () => pageRaises() };
Object.assign(EN, { 'الزيادات السنوية': 'Annual salary increments' });
{ const e = Object.entries(PAGES), i = e.findIndex(x => x[0] === 'hr_raises'), [it] = e.splice(i, 1); e.splice(e.findIndex(x => x[0] === 'hr_payroll'), 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; Object.assign(PAGES, Object.fromEntries(e)); }   // before the payroll in the menu
async function pageRaises() {
  await raisesDue(); const [rs, emps] = await Promise.all([raisesOf(), fetchAll(() => S.sb.from('employees').select('*').order('name'))]), E = Object.fromEntries(emps.map(e => [e.id, e]));
  const wait = raiseReviews(rs.filter(r => r.status === 'pending')), pay = emps.filter(e => e.active && !e.terminated_at && e.emp_type !== 'daily');
  $('#page').innerHTML = `<div class="page-head"><h1>💹 ${L('الزيادات السنوية', 'Annual salary increments')}</h1><div class="grow"></div>${raiseEdit() ? `<button class="btn green" id="rz-new">+ ${L('طلب زيادة', 'Raise request')}</button>` : ''}<button class="btn ghost" id="rz-xl">${L('تصدير Excel', 'Export Excel')}</button></div>
    <div class="kpis"><div class="kpi"><div class="v num">${wait.length}</div><div class="l">${L('مستني اعتماد الـ CEO', 'Waiting for the CEO')}</div></div><div class="kpi"><div class="v num">${rs.filter(r => r.status === 'approved' && !r.applied_at).length}</div><div class="l">${L('معتمد ولسه تاريخه ماجاش', 'Approved, date not reached')}</div></div></div>
    <div class="filters"><div><label>${L('الحالة', 'Status')}</label><select id="rz-st"><option value="">${L('الكل', 'All')}</option>${Object.entries(RAISE_ST).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select></div><div><label>${L('بحث', 'Search')}</label><input type="search" id="rz-q"></div></div><div id="rz-g"></div>`;
  const cols = [{ key: 'emp_no', label: L('الرقم', 'No.'), v: r => E[r.employee_id]?.emp_no || '' }, { key: 'name', label: L('الاسم', 'Name'), v: r => E[r.employee_id]?.name || '' }, { key: 'dept', label: L('القسم', 'Department'), v: r => E[r.employee_id]?.dept || '' }, { key: 'item', label: L('البند', 'Item'), v: r => (RAISE_ITEM[r.item] || r.item) + (raiseCur(E[r.employee_id], r.item) !== 'SAR' ? ` (${raiseCur(E[r.employee_id], r.item)})` : '') },
    { key: 'old_amount', label: L('قبل', 'Previous'), num: true }, { key: 'new_amount', label: L('بعد', 'New'), num: true }, { key: 'diff', label: L('الزيادة', 'Increase'), num: true, v: r => nz(r.new_amount) - nz(r.old_amount), f: raiseDiff }, { key: 'effective_date', label: L('تاريخ السريان', 'Effective date') },
    { key: 'status', label: L('الحالة', 'Status'), v: r => raiseSt(r)[0], f: r => `<span class="pill ${raiseSt(r)[1]}">${raiseSt(r)[0]}</span>` }, { key: 'requested_by_name', label: L('طلبها', 'Requested by') }, { key: 'decided_by_name', label: L('اعتمدها', 'Decided by') }, { key: 'note', label: L('ملاحظات', 'Notes') }];
  const g = grid($('#rz-g'), { cols, rows: [], onRow: r => raiseOpen(r.review_id) }); let cur = [];
  const f = () => { const s = $('#rz-st').value, q = $('#rz-q').value.trim().toLowerCase(); cur = rs.filter(r => (!s || r.status === s) && (!q || [E[r.employee_id]?.name, E[r.employee_id]?.name_ar, E[r.employee_id]?.emp_no, E[r.employee_id]?.dept].some(v => String(v || '').toLowerCase().includes(q)))); g.set(cur); }; $('#rz-st').onchange = f; $('#rz-q').oninput = f; f();
  $('#rz-xl').onclick = () => exportXlsx(cur, cols.map(c => ({ ...c, x: c.v })), L('الزيادات', 'Raises'));
  if ($('#rz-new')) $('#rz-new').onclick = () => { const m = modal({ title: `💹 ${L('طلب زيادة', 'Raise request')}`, body: `<div class="field"><label>${L('الموظف', 'Employee')}</label><select id="rz-e">${personOptions(pay, '')}</select></div>`, foot: `<button class="btn green" id="rz-go">${L('التالي', 'Next')}</button>` });
    $('#rz-go', m.el).onclick = () => { const e = E[$('#rz-e', m.el).value]; if (!e) return toast(L('اختار الموظف', 'Choose the employee'), true); m.close(); raiseRequest(e); }; };
}

// ---------- inside the employee record: the pay is changed by a request, and every raise is listed ----------
{ const base = editPerson; editPerson = async function (e, type) {
    if (e) { const n = await raisesDue(); if (n) { const { data } = await S.sb.from('employees').select('*').eq('id', e.id).maybeSingle(); if (data) e = data; } }
    await base(e, type); if (!e || (e.emp_type || 'staff') === 'daily') return;
    const { bg } = lastModal(), pay = bg && $('#e-pay', bg); if (!pay) return;
    const lock = () => { if (isCEO() || !wageOf(e)) return; const split = e.emp_type === 'staff' && (!e.basic_salary || !alwSum(e));
      $$('#e-bs, [data-al], #e-sal', pay).forEach(x => { if (!split) x.readOnly = true; }); $$('#e-rs, #e-rl', bg).forEach(x => { x.readOnly = true; });
      if (split && !$('#rz-sp', pay)) pay.insertAdjacentHTML('beforeend', `<p class="muted" id="rz-sp">${L('تقدر توزّع الإجمالي على الأساسي والبدلات من غير ما يتغير. أي زيادة بتبقى بطلب.', 'You may split the total into basic and allowances without changing it. Any increase needs a request.')} (${money(wageOf(e))} SAR)</p>`); };
    lock(); const ty = $('#e-ty', bg); if (ty) ty.addEventListener('change', () => setTimeout(lock, 0));
    const box = document.createElement('div'); box.id = 'rz-box'; box.innerHTML = `<h3 class="sec">💹 ${L('الزيادات السنوية', 'Annual salary increments')} ${raiseEdit() && !e.terminated_at ? `<button class="btn ghost sm" id="rz-add">+ ${L('طلب زيادة', 'Raise request')}</button>` : ''}</h3><div id="rz-h"></div>`; pay.after(box);
    if ($('#rz-add', box)) $('#rz-add', box).onclick = () => raiseRequest(e, () => { $('.x', bg)?.click(); go(S.page); });
    const rs = await raisesOf(e.id).catch(() => []); $('#rz-h', box).innerHTML = rs.length ? raiseTable(rs, e) : `<p class="muted">${L('مفيش زيادات متسجلة.', 'No raises recorded.')}</p>`;
  }; }

// ---------- what an employee earned on each day of a period: used by the payroll ----------
function payOn(e, rs, k, d) {   // rs = approved raises of this employee
  const l = rs.filter(r => r.item === k).sort((a, b) => a.effective_date < b.effective_date ? -1 : a.effective_date > b.effective_date ? 1 : a.id - b.id), nx = l.find(r => r.effective_date > d), pv = l.filter(r => r.effective_date <= d).pop();
  if (nx) return nx.applied_at ? nz(nx.old_amount) : pv && !pv.applied_at ? nz(pv.new_amount) : payItem(e, k);
  return pv && !pv.applied_at ? nz(pv.new_amount) : payItem(e, k);
}
function payAverage(e, rs, from, to) {
  const ks = raiseItems(e), sum = Object.fromEntries(ks.map(k => [k, 0])); let n = 0;
  for (let t = new Date(from + 'T12:00:00Z'), z = new Date(to + 'T12:00:00Z'); t <= z; t = new Date(+t + 864e5)) { const d = t.toISOString().slice(0, 10); n++; ks.forEach(k => { sum[k] += payOn(e, rs, k, d); }); }
  const a = k => n ? nz(sum[k]) / n : 0; return { basic: a(e.emp_type === 'monthly' ? 'salary' : 'basic'), alw: Object.keys(ALW).reduce((x, k) => x + a(k), 0), remote_salary: a('remote_salary'), remote_allowance: a('remote_allowance') };
}

// ---------- inbox ----------
{ const base = inboxCounts; inboxCounts = async function () { const out = await base(); if (!isCEO()) return out;
    try { const rv = raiseReviews(await fetchAll(() => S.sb.from('emp_raises').select('*').eq('status', 'pending'))); if (rv.length) { const es = await fetchAll(() => S.sb.from('employees').select('id,name').in('id', [...new Set(rv.map(l => l[0].employee_id))]));
      rv.forEach(l => out.items.push(['hr', '—', `💹 ${L('طلب زيادة مستني اعتمادك', 'Raise waiting for your approval')}: ${es.find(e => e.id === l[0].employee_id)?.name || ''}`, 'raise', l[0].review_id])); out.hr = out.items.filter(i => i[0] === 'hr').length; } } catch (e) { /* the table is not there yet */ }
    return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'raise') { await go('hr_raises'); return raiseOpen(it[4]); } return ob(it); }; }
NOTICE_GO.raise = 'hr_raises'; if (typeof NOTICE_OPEN === 'object') NOTICE_OPEN.raise = async n => { await go('hr_raises'); if (n.ref) return raiseOpen(n.ref); };
