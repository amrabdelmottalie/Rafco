/* RAFCO ERP 2.0 — round 4, part D: HR — 3 people types (notes 16, 18, 23), driving licences, Saudi labour law (note 19),
   fingerprint attendance and payroll (note 20), housing appliances and supervisor (note 21), terminations and absence follow-up. */
'use strict';
const alwSum = e => Object.values(e?.allowances || {}).reduce((a, v) => a + nz(v), 0);
const basicOf = e => nz(e.basic_salary || e.salary);
const startOf = e => e.hire_date || e.start_date;
// ---------- Saudi labour law ----------

// ======================================================================
//  D1. people pages: employees (sponsored), monthly (not sponsored), daily workers
// ======================================================================
editEmployee = e => editPerson(e, e?.emp_type || 'staff');
// RAFCO AI reads the contract / job offer; the contract wins when it is better than the law
// "terminate — gone for good": archived, out of every picker; warnings for open custody, housing and dues

// ======================================================================
//  D2. leave balances & end-of-service liability
// ======================================================================

// ======================================================================
//  D3. fingerprint attendance (note 20)
// ======================================================================
// 5+ consecutive absent days → HR is told to inform the manager and record the action
// daily workers who disappear from the task logs for 5+ days

// ======================================================================
//  D4. payroll: HR → accounts → CEO → payment with slip
// ======================================================================
const PY_ST = { draft: [L('مسودة HR', 'HR draft'), 'gray'], hr_ok: [L('عند الحسابات', 'With accounts'), 'ret'], acc_ok: [L('عند الـ CEO', 'With the CEO'), 'ret'], approved: [L('معتمد — للصرف', 'Approved — to pay'), 'in'], paid: [L('اتصرف', 'Paid'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
async function pagePayroll() {
  const ps = await fetchAll(() => S.sb.from('payrolls').select('*').order('month', { ascending: false })).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>💵 ${L('مسير الرواتب', 'Payroll')}</h1><div class="grow"></div>${can.hr() ? `<input type="month" id="py-m" value="${today().slice(0, 7)}"><button class="btn green" id="py-new">⚙ ${L('اعمل مسير الشهر من البصمة', 'Generate from attendance')}</button>` : ''}</div>
    <p class="muted">${L('بيتعمل أوتوماتيك لموظفي الشركة وعقود أجير. العمالة اليومية بتتصرف من طلب "صرف مستحقات العمالة اليومية" في التركيب.', 'Generated for company employees and Ajeer contracts. Daily workers are paid from the installation "daily labour dues" request.')}</p><div id="py-g"></div>`;
  grid($('#py-g'), { rows: ps, footer: true, onRow: p => openPayroll(p.id), cols: [{ key: 'month', label: L('الشهر', 'Month'), f: p => `<b class="num">${esc(p.month)}</b>` }, { key: 'total', label: L('الصافي', 'Net'), num: true, sum: true },
    { key: 'status', label: L('الحالة', 'Status'), f: p => `<span class="pill ${PY_ST[p.status][1]}">${esc(PY_ST[p.status][0])}</span>` }, { key: 'hr_by_name', label: 'HR' }, { key: 'acc_by_name', label: L('الحسابات', 'Accounts') }, { key: 'ceo_by_name', label: 'CEO' }] });
  if ($('#py-new')) $('#py-new').onclick = async () => { const mon = $('#py-m').value; const ex = ps.find(p => p.month === mon);
    if (ex && ex.status !== 'draft') return toast(L('مسير الشهر ده اتبعت — الـ CEO بس يرجّعه', 'This payroll was already sent — only the CEO can step it back'), true);
    try { const id = await buildPayroll(mon, ex); openPayroll(id); } catch (e) { fail(e); } };
}
async function buildPayroll(mon, ex) {
  await raisesDue();
  const [emps, att, raises] = await Promise.all([fetchAll(() => S.sb.from('employees').select('*').in('emp_type', ['staff', 'monthly'])), fetchAll(() => S.sb.from('attendance_days').select('*').eq('month', mon)).catch(() => []),
    fetchAll(() => S.sb.from('emp_raises').select('*').eq('status', 'approved'))]);
  const settled = await settledIn(mon);   // whose last month is paid with the final settlement
  const m0 = mon + '-01', m1 = new Date(Number(mon.slice(0, 4)), Number(mon.slice(5, 7)), 0).toYMD();
  const live = emps.filter(e => !settled.has(e.id) && (e.active || (e.terminated_at && e.terminated_at >= m0)) && (!startOf(e) || startOf(e) <= m1) && (!e.end_date || e.end_date >= m0));
  const lines = live.map(e => { const a = att.filter(r => r.employee_id === e.id), s = startOf(e), t = e.terminated_at || e.end_date;
    const from = s && s > m0 ? s : m0, to = t && t < m1 ? t : m1, days = Math.min(30, Math.round((new Date(to) - new Date(from)) / 864e5) + 1), f = days >= 28 ? 1 : days / 30;
    const rp = remotePay(e), rk = rp?.sar == null ? 0 : rp.rate * f, own = rp?.instead && rk ? 0 : 1;   // remote pay enters only with a rate to SAR; "instead" replaces the salary
    const er = raises.filter(r => r.employee_id === e.id), pv = er.length ? payAverage(e, er, from, to) : { basic: e.emp_type === 'staff' ? basicOf(e) : nz(e.salary), alw: e.emp_type === 'staff' && e.basic_salary ? alwSum(e) : 0, remote_salary: nz(e.remote_salary), remote_allowance: nz(e.remote_allowance) };   // a raise counts from its effective date
    const basic = pv.basic * f * own + pv.remote_salary * rk, alw = pv.alw * f * own + pv.remote_allowance * rk, inM = er.filter(r => r.effective_date > from && r.effective_date <= to);
    const ded = a.reduce((x, r) => x + nz(r.deduct_amount), 0), ot = a.reduce((x, r) => x + nz(r.ot_amount), 0), r2 = v => Math.round(v * 100) / 100;
    return { employee_id: e.id, name: e.name, emp_type: e.emp_type, basic: r2(basic), allowances: r2(alw), overtime: r2(ot), deductions: r2(ded), net: r2(basic + alw + ot - ded), absent_days: a.filter(r => r.absent).length, late_min: a.reduce((x, r) => x + nz(r.late_min) + nz(r.early_min), 0), detail: { days, factor: f, ...(rp ? { remote: { country: e.remote_country || '', salary: Math.round(pv.remote_salary * 100) / 100, allowance: Math.round(pv.remote_allowance * 100) / 100, cur: rp.cur, rate: rp.rate || null, mode: e.remote_mode || null } } : {}), ...(inM.length ? { raises: inM.map(r => ({ item: r.item, old: nz(r.old_amount), new: nz(r.new_amount), date: r.effective_date })) } : {}) } }; });
  let id = ex?.id;
  if (!id) { const { data, error } = await S.sb.from('payrolls').insert({ month: mon, status: 'draft' }).select().single(); if (error) throw error; id = data.id; } else await S.sb.from('payroll_lines').delete().eq('payroll_id', id);
  if (lines.length) { const { error } = await S.sb.from('payroll_lines').insert(lines.map(l => ({ ...l, payroll_id: id }))); if (error) throw error; }
  await S.sb.from('payrolls').update({ total: Math.round(lines.reduce((a, l) => a + l.net, 0) * 100) / 100 }).eq('id', id); return id;
}
async function openPayroll(id) {
  const [{ data: p }, ls] = await Promise.all([S.sb.from('payrolls').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('payroll_lines').select('*').eq('payroll_id', id).order('name'))]);
  const hr = can.hr(), acc = can.acc() && ME().role !== 'admin' || hasR(['accountant']), ceo = isCEO();
  const T = k => ls.reduce((a, l) => a + nz(l[k]), 0);
  const m = modal({ wide: true, title: `💵 ${L('مسير رواتب', 'Payroll')} ${p.month} — ${PY_ST[p.status][0]}`, body: `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('النوع', 'Type')}</th><th>${L('الأساسي', 'Basic')}</th><th>${L('البدلات', 'Allowances')}</th><th>${L('أوفر تايم', 'Overtime')}</th><th>${L('الخصومات', 'Deductions')}</th><th>${L('غياب', 'Absent')}</th><th>${L('الصافي', 'Net')}</th></tr></thead><tbody>
      ${ls.map(l => `<tr><td>${esc(l.name)}</td><td>${esc(EMP_TYPE_S[l.emp_type] || '')}</td><td class="num">${money(l.basic)}</td><td class="num">${money(l.allowances)}</td><td class="num">${money(l.overtime)}</td><td class="num neg">${nz(l.deductions) ? money(l.deductions) : ''}</td><td class="num">${l.absent_days || ''}</td><td class="num"><b>${money(l.net)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="2">${L('الإجمالي', 'Total')}</td><td class="num">${money(T('basic'))}</td><td class="num">${money(T('allowances'))}</td><td class="num">${money(T('overtime'))}</td><td class="num">${money(T('deductions'))}</td><td></td><td class="num">${money(T('net'))}</td></tr></tfoot></table></div>
      ${ls.some(l => l.detail?.remote) ? `<h3 class="sec">🌍 ${L('تعويضات العمل عن بُعد (جوه الأرقام اللي فوق)', 'Remote work compensation (inside the figures above)')}</h3><div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('الدولة', 'Country')}</th><th>${L('الراتب', 'Salary')}</th><th>${L('البدل', 'Allowance')}</th><th>${L('العملة', 'Currency')}</th><th>${L('سعر الصرف', 'Rate')}</th><th>${L('الصرف', 'Paid')}</th></tr></thead><tbody>${ls.filter(l => l.detail?.remote).map(l => { const r = l.detail.remote; return `<tr><td>${esc(l.name)}</td><td>${esc(r.country)}</td><td class="num">${money(r.salary)}</td><td class="num">${money(r.allowance)}</td><td>${esc(r.cur)}</td><td class="num">${r.rate ?? ''}</td><td>${!r.rate ? `<span class="pill out">${L('مش داخل — مفيش سعر صرف', 'left out — no exchange rate')}</span>` : r.mode === 'instead' ? L('بدل الراتب', 'instead of the salary') : L('فوق الراتب', 'on top of the salary')}</td></tr>`; }).join('')}</tbody></table></div>` : ''}
      ${ls.some(l => l.detail?.raises) ? `<h3 class="sec">💹 ${L('زيادات بدأت في الشهر ده (محسوبة بالأيام)', 'Raises that started this month (counted by days)')}</h3><div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('البند', 'Item')}</th><th>${L('قبل', 'Previous')}</th><th>${L('بعد', 'New')}</th><th>${L('من', 'From')}</th></tr></thead><tbody>${ls.flatMap(l => (l.detail?.raises || []).map(r => `<tr><td>${esc(l.name)}</td><td>${esc(RAISE_ITEM[r.item] || r.item)}</td><td class="num">${money(r.old)}</td><td class="num">${money(r.new)}</td><td class="num">${esc(r.date)}</td></tr>`)).join('')}</tbody></table></div>` : ''}
      ${p.note ? `<div class="msg wait">${esc(p.note)}</div>` : ''}${p.slip_path ? `<p><span class="link" id="py-sl">🧾 ${L('إيصال التحويل', 'Transfer slip')} ${esc(p.slip_ref || '')}</span>${drvA(p.slip_path)}</p>` : ''}`,
    foot: `${hr && p.status === 'draft' ? `<button class="btn ghost" id="py-re">↻ ${L('إعادة الحساب', 'Recompute')}</button><button class="btn green" id="py-hr">✔ ${L('اعتماد HR — للحسابات', 'HR approve — to accounts')}</button>` : ''}
      ${(acc || ceo) && p.status === 'hr_ok' ? `<button class="btn red" id="py-x">✖ ${L('رجوع لـ HR', 'Back to HR')}</button><button class="btn green" id="py-acc">✔ ${L('اعتماد الحسابات — للـ CEO', 'Accounts approve — to the CEO')}</button>` : ''}
      ${ceo && p.status === 'acc_ok' ? `<button class="btn red" id="py-x">✖ ${L('رفض', 'Reject')}</button><button class="btn green" id="py-ceo">✔ ${L('اعتماد الـ CEO', 'CEO approve')}</button>` : ''}
      ${(acc || ceo) && p.status === 'approved' ? `<button class="btn green" id="py-pay">💳 ${L('صرف — ارفع إيصال التحويل', 'Pay — upload the transfer slip')}</button>` : ''}${ceo ? ceoBtn('payrolls', id) : ''}<button class="btn ghost" id="py-xl">${L('تصدير Excel', 'Export Excel')}</button>` });
  const set = async (patch, msg, who) => { const { error } = await S.sb.from('payrolls').update(patch).eq('id', id); if (error) return fail(error); if (who) await notify(who, `💵 ${L('مسير رواتب', 'Payroll')} ${p.month}: ${msg}`, { kind: 'payroll' }); m.close(); refreshInbox(); go(S.page); };
  const on = (s, f) => { const b = $(s, m.el); if (b) b.onclick = f; };
  on('#py-sl', () => downloadPath(p.slip_path));
  on('#py-re', async () => { await buildPayroll(p.month, p); m.close(); openPayroll(id); });
  on('#py-hr', async () => { const st = await settledIn(p.month), x = ls.filter(l => st.has(l.employee_id)); if (x.length) return toast(`${L('الموظفين دول راتب الشهر ده داخل تصفيتهم النهائية. اضغط إعادة الحساب الأول', 'The salary of this month is in the final settlement of these employees. Press Recompute first')}: ${x.map(l => l.name).join('، ')}`, true); return set({ status: 'hr_ok', hr_by_name: myName(), hr_at: new Date().toISOString() }, L('محتاج اعتماد الحسابات', 'needs accounts approval'), 'accountant'); });
  on('#py-acc', () => set({ status: 'acc_ok', acc_by_name: myName(), acc_at: new Date().toISOString() }, L('محتاج اعتماد الـ CEO', 'needs CEO approval'), 'ceo'));
  on('#py-ceo', () => set({ status: 'approved', ceo_by_name: myName(), ceo_at: new Date().toISOString() }, L('اتعتمد — اصرف', 'approved — pay it'), 'accountant'));
  on('#py-x', async () => { const n = await prompt2(L('السبب', 'Reason'), ''); if (!n) return; set({ status: p.status === 'hr_ok' ? 'draft' : 'rejected', note: n }, L('رجع', 'returned') + ': ' + n, 'hr'); });
  on('#py-xl', () => exportXlsx(ls, [{ key: 'name', label: 'Name' }, { key: 'emp_type', label: 'Type' }, { key: 'basic', label: 'Basic' }, { key: 'allowances', label: 'Allowances' }, { key: 'overtime', label: 'Overtime' }, { key: 'deductions', label: 'Deductions' }, { key: 'absent_days', label: 'Absent days' }, { key: 'net', label: 'Net' }], 'Payroll_' + p.month));
  on('#py-pay', () => { m.close(); const f = modal({ title: `💳 ${L('صرف الرواتب', 'Pay salaries')} ${p.month}`, body: `<div class="form-grid"><div class="field"><label>${L('رقم المرجع', 'Reference')} *</label><input id="pp-r"></div><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="pp-d" value="${today()}"></div>
      <div class="field"><label>${L('المبلغ', 'Amount')}</label><input type="number" id="pp-a" value="${nz(p.total)}"></div><div class="field span2"><label>${L('إيصال التحويل', 'Transfer slip')} *</label><input type="file" id="pp-f"></div></div>`, foot: `<button class="btn green" id="pp-ok">✔ ${L('تسجيل الصرف', 'Register payment')}</button>` });
    $('#pp-ok', f.el).onclick = async () => { const r = $('#pp-r', f.el).value.trim(), x = $('#pp-f', f.el).files[0], amt = nz($('#pp-a', f.el).value), d = $('#pp-d', f.el).value; if (!r || !x) return toast(L('ارفع الإيصال واكتب المرجع', 'Attach the slip and the reference'), true);
      try { const sl = (await attachFiles('ACC', 'accounts', [x], { kind: 'slip' }))[0];
        try { await accLoad(); const bank = ACC.jrn.find(j => j.type === 'bank'), exp = ACC.accs.find(a => /salar|wage|رواتب|أجور/i.test(a.name + ' ' + (a.name_ar || '')) && a.type.startsWith('expense')) || ACC.accs.find(a => a.type === 'expense');
          if (bank?.default_account_id && exp) { const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'entry' });
            await accPost({ name: nm, move_type: 'entry', journal_id: bank.id, move_date: d, state: 'posted', amount_untaxed: amt, amount_total: amt, ref: `Payroll ${p.month} — ${r}`, attachment: sl, slip_ref: r },
              [{ account_id: exp.id, label: `Payroll ${p.month}`, cost_center: 'dept:payroll', debit: amt, credit: 0, line_date: d }, { account_id: bank.default_account_id, label: `Payroll ${p.month}`, debit: 0, credit: amt, line_date: d }]); } } catch (e2) { console.warn(e2); toast(L('الصرف اتسجل بس القيد ما اتعملش: ', 'Paid, but the entry failed: ') + (e2.message || e2), true); }
        await S.sb.from('payrolls').update({ status: 'paid', paid_by_name: myName(), paid_at: new Date().toISOString(), slip_path: sl, slip_ref: r }).eq('id', id); f.close(); toast(L('اتصرف ✔', 'Paid ✔')); refreshInbox(); go(S.page); } catch (e) { fail(e); } }; });
}

// ======================================================================
//  D5. housing: supervisor (حكمدار) and appliances as custody on him (note 21)
// ======================================================================

// ======================================================================
//  D6. HR alerts: licences, iqamas, absence cases, terminated people with open items
// ======================================================================
Object.assign(PAGES, { hr_monthly: { t: 'موظفو عقود أجير', ico: '🗓', r: () => pagePeople('monthly'), g: 'hr' }, hr_daily: { t: 'العمالة اليومية', ico: '👷', r: () => pagePeople('daily'), g: 'hr' },
  hr_att: { t: 'الحضور والبصمة', ico: '🕘', r: () => pageAttendance(), g: 'hr' }, hr_payroll: { t: 'مسير الرواتب', ico: '💵', r: () => pagePayroll(), g: 'hr' }, hr_law: { t: 'الإجازات ونهاية الخدمة', ico: '⚖', r: () => pageLeaveEos(), g: 'hr' }, hr_alerts: { t: 'تنبيهات HR', ico: '🔔', r: () => pageHrAlerts(), g: 'hr' } });
if (PAGES.hr_emps) PAGES.hr_emps.t = 'الموظفين';
MODULES.acc.roles = [...new Set([...(MODULES.acc.roles || []), 'accountant'])];
// accounts sees payroll too
PAGES.acc_payroll = { t: 'مسير الرواتب', ico: '💵', r: () => pagePayroll(), g: 'acc' };
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base(); const q = async fn => { try { return await fn(); } catch (e) { return []; } }; const role = ME().role, adm = isCEO();
    if (adm || hasR(['hr', 'accountant'])) { const ps = await q(() => fetchAll(() => S.sb.from('payrolls').select('id,month,status').in('status', ['draft', 'hr_ok', 'acc_ok', 'approved'])));
      ps.filter(p => (hasR(['hr']) && p.status === 'draft') || (hasR(['accountant']) && ['hr_ok', 'approved'].includes(p.status)) || (adm && p.status === 'acc_ok')).forEach(p => out.items.push([hasR(['accountant']) ? 'acc' : 'hr', '—', `💵 ${L('مسير رواتب', 'Payroll')} ${p.month}: ${PY_ST[p.status][0]}`, 'payroll', p.id])); }
    if (adm || hasR(['hr'])) { const es = await q(() => fetchAll(() => S.sb.from('employees').select('id,name,drives,licence_expiry,active,terminated_at,contract_status').eq('active', true)));
      es.filter(e => e.drives && e.licence_expiry && daysTo(e.licence_expiry) <= 30).forEach(e => out.items.push(['hr', '—', `🚗 ${e.name}: ${L('رخصة السواقة بتنتهي', 'driving licence expires')} ${e.licence_expiry}`, 'hrpage', 'hr_alerts']));
      (await q(() => fetchAll(() => S.sb.from('absence_cases').select('id,employee_id,days,from_date').eq('status', 'open')))).forEach(c => out.items.push(['hr', '—', `🚫 ${es.find(e => e.id === c.employee_id)?.name || ''}: ${c.days} ${L('أيام غياب من', 'days absent from')} ${c.from_date}`, 'hrpage', 'hr_alerts']));
      const hs = await q(() => fetchAll(() => S.sb.from('housings').select('id,name,lease_end').not('lease_end', 'is', null)));
      hs.filter(h => daysTo(h.lease_end) <= 30).forEach(h => out.items.push(['hr', '—', `📅 ${h.name}: ${L('عقد الإيجار بينتهي', 'lease ends')} ${h.lease_end} — ${L('جدد', 'renew')}`, 'hrpage', 'hr_housing'])); }
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length; return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'payroll') { await go(hasR(['accountant']) ? 'acc_payroll' : 'hr_payroll'); return openPayroll(it[4]); } if (it[3] === 'hrpage') return go(it[4]); return ob(it); };
}
