/* RAFCO ERP — Non-project expenses, allocation to projects, Aldrees fuel (update 2.15.0)
   Every expense is charged to a project, a vehicle / machine, or a department. What isn't on a project is spread
   over the projects by rule, the chief accountant approves, and the CEO gets a weekly and a monthly summary.
   Allocation is management-only: the original journal entries are never changed. */
'use strict';

const EXP_KIND = { vehicle: ['عربية / نقل', 'Vehicle'], machine: ['ماكينة', 'Machine'], injury: ['عامل مصاب', 'Injured worker'], fine: ['غرامة', 'Fine'], factory: ['مصاريف مصنع', 'Factory overhead'], admin: ['مصاريف إدارية', 'Admin'], other: ['أخرى', 'Other'] };
const expKind = k => L((EXP_KIND[k] || [k, k])[0], (EXP_KIND[k] || [k, k])[1]);
const BASIS = { trips: ['النقلات / الكيلومترات', 'trips / km'], tons: ['الأطنان المصنعة', 'tons fabricated'], hours: ['ساعات الشغل المتسجلة', 'recorded hours'], value: ['قيمة الشغل', 'value of work'], direct: ['مباشر على المشروع', 'direct to project'] };
const basisName = k => L((BASIS[k] || [k, k])[0], (BASIS[k] || [k, k])[1]);
const monthRange = m => { const f = m + '-01', d = new Date(f); const t = new Date(d.getFullYear(), d.getMonth() + 1, 1).toYMD(); return [f, t]; };
const hav = (a, b, c, d) => { const R = 6371, r = x => x * Math.PI / 180; const x = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };

// the basis for one month: { project_no: qty }
async function allocBasis(kind, month, x) {
  const [f, t] = monthRange(month), q = fn => fetchAll(fn).catch(() => []), out = {};
  const add = (p, v) => { if (!p || !(v > 0)) return; out[p] = (out[p] || 0) + v; };
  if (kind === 'trips') {
    const trs = await q(() => S.sb.from('transport_requests').select('id,project_no,vehicle_id,rent,needed_date,depart_at,gps_from_lat,gps_from_lng').gte('needed_date', f).lt('needed_date', t));
    const tv = trs.length ? await q(() => S.sb.from('trip_vehicles').select('tr_id,vehicle_id,rented').in('tr_id', trs.map(r => r.id))) : [];
    const own = trs.filter(r => !r.rent && (r.vehicle_id || tv.some(v => v.tr_id === r.id && v.vehicle_id && !v.rented)));
    const mine = x?.vehicle_id ? own.filter(r => r.vehicle_id === x.vehicle_id || tv.some(v => v.tr_id === r.id && v.vehicle_id === x.vehicle_id)) : own;
    (mine.length ? mine : own).forEach(r => { const pj = S.projects.find(p => p.project_no === r.project_no);
      const km = pj?.site_lat && r.gps_from_lat ? hav(r.gps_from_lat, r.gps_from_lng, pj.site_lat, pj.site_lng) * 2 * 1.3 : 0; add(r.project_no, km || 100); });
  } else if (kind === 'tons') {
    const sw = await q(() => S.sb.from('stage_work').select('project_no,stage,weight_kg').gte('work_date', f).lt('work_date', t));
    const st = ['st_paint', 'st_blast', 'st_weld', 'st_fab', 'cut'].find(s => sw.some(w => w.stage === s));
    sw.filter(w => w.stage === st).forEach(w => add(w.project_no, nz(w.weight_kg) / 1000));
  } else if (kind === 'hours') {
    const [sw, wh] = await Promise.all([q(() => { let z = S.sb.from('stage_work').select('project_no,employee_id,hours').gte('work_date', f).lt('work_date', t); if (x?.employee_id) z = z.eq('employee_id', x.employee_id); return z; }),
      q(() => S.sb.from('work_hours').select('project_no,employee_id,hours').gte('work_date', f).lt('work_date', t))]);
    sw.forEach(w => add(w.project_no, nz(w.hours))); wh.filter(w => !x?.employee_id || w.employee_id === x.employee_id).forEach(w => add(w.project_no, nz(w.hours)));
  } else if (kind === 'value') {
    const inv = await q(() => S.sb.from('acc_moves').select('project_no,amount_untaxed,move_type,state').in('move_type', ['out_invoice']).eq('state', 'posted').gte('move_date', f).lt('move_date', t));
    inv.forEach(m => add(m.project_no, nz(m.amount_untaxed)));
    if (!Object.keys(out).length) (S.projects || []).filter(p => p.status === 'active' && nz(p.contract_value)).forEach(p => add(p.project_no, nz(p.contract_value)));
  }
  return out;
}
// the month's recorded hours of each project, and the salaries that those hours already put on it. null = the server doesn't have 36_overhead_by_hours.sql yet
async function allocMonthHours(month) {
  const f = month + '-01', t = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).toYMD(), { data, error } = await S.sb.rpc('wh_spread', { p_from: f, p_to: t });
  if (error) { if (['PGRST202', '42883'].includes(error.code)) return null; throw error; } return data || [];
}
const RULE = { vehicle: 'trips', machine: 'tons', factory: 'tons', injury: 'hours', admin: 'hours', other: 'hours' };
// salaries: the projects already carry the hours worked on them at the person's rate, so only the rest is spread. A payroll belongs to the month it is for, not the day it was paid
const allocIsPay = x => x.src === 'journal' && !x.project_no && (x.dept === 'payroll' || /salar|wage|رواتب|أجور/i.test(x.descr || ''));
const allocMonth = x => (allocIsPay(x) && String(x.descr || '').match(/Payroll (\d{4}-\d{2})/)?.[1]) || x.exp_date.slice(0, 7);
const allocLeft = x => Math.round((nz(x.amount) - nz(x.direct_amount)) * 100) / 100;
async function allocPropose(xs) {
  let n = 0, oh = 0, wait = 0; const cache = {}, byH = {};
  const hoursOf = async m => m in byH ? byH[m] : byH[m] = await allocMonthHours(m);
  const pays = xs.some(allocIsPay) ? (await fetchAll(() => S.sb.from('expense_items').select('*').eq('src', 'journal').is('project_no', null))).filter(allocIsPay) : [];
  for (const x of xs) {
    let rows = [];
    if (x.project_no) rows = [{ project_no: x.project_no, amount: nz(x.amount), basis: basisName('direct'), basis_qty: null }];
    else if (x.kind === 'fine') {
      const trs = x.vehicle_id ? await fetchAll(() => S.sb.from('transport_requests').select('project_no,vehicle_id,needed_date').eq('vehicle_id', x.vehicle_id).eq('needed_date', x.exp_date)).catch(() => []) : [];
      const tr = x.trip_id ? await S.sb.from('transport_requests').select('project_no').eq('id', x.trip_id).maybeSingle().then(r => r.data) : trs[0];
      if (tr?.project_no) rows = [{ project_no: tr.project_no, amount: nz(x.amount), basis: L('مشروع النقلة', 'trip project'), basis_qty: null }];
    } else {
      const mon = allocMonth(x), gen = !['vehicle', 'machine', 'factory', 'injury'].includes(x.kind), H = gen ? await hoursOf(mon) : null, b = gen && !H ? 'value' : RULE[x.kind] || 'hours', key = b + '|' + mon + '|' + (b === 'trips' ? x.vehicle_id || '' : b === 'hours' ? x.employee_id || '' : '');
      const base = H ? Object.fromEntries(H.map(r => [r.project_no, nz(r.hours)])) : cache[key] = cache[key] || await allocBasis(b, mon, x);
      const tot = Object.values(base).reduce((a, v) => a + v, 0);
      if (H && !tot) { await S.sb.from('cost_allocations').delete().eq('expense_id', x.id).eq('status', 'proposed'); await S.sb.from('expense_items').update({ status: 'open' }).eq('id', x.id); wait++; continue; }   // no hours in that month yet: it stays open
      if (H && allocIsPay(x)) { const used = pays.filter(o => o.id !== x.id && allocMonth(o) === mon).reduce((a, o) => a + nz(o.direct_amount), 0), d = Math.round(Math.max(0, Math.min(nz(x.amount), H.reduce((a, r) => a + nz(r.charged), 0) - used)) * 100) / 100;
        const { error } = await S.sb.from('expense_items').update({ direct_amount: d }).eq('id', x.id); if (error) throw error; x.direct_amount = d; const o = pays.find(o => o.id === x.id); if (o) o.direct_amount = d;
        if (allocLeft(x) <= 0) { await S.sb.from('cost_allocations').delete().eq('expense_id', x.id).eq('status', 'proposed'); await S.sb.from('expense_items').update({ status: 'proposed' }).eq('id', x.id); n++; continue; } }
      if (tot) { const amt = allocLeft(x); let left = amt; const ent = Object.entries(base).sort((a, z) => z[1] - a[1]);
        rows = ent.map(([p, v], i) => { const a = i === ent.length - 1 ? Math.round(left * 100) / 100 : Math.round(amt * v / tot * 100) / 100; left -= a; return { project_no: p, amount: a, basis: basisName(b), basis_qty: Math.round(v * 100) / 100 }; }); }
    }
    await S.sb.from('cost_allocations').delete().eq('expense_id', x.id).eq('status', 'proposed');
    if (!rows.length) { await S.sb.from('expense_items').update({ status: 'overhead' }).eq('id', x.id); oh++; continue; }
    const { error } = await S.sb.from('cost_allocations').insert(rows.map(r => ({ ...r, expense_id: x.id, period: allocMonth(x) }))); if (error) throw error;
    await S.sb.from('expense_items').update({ status: 'proposed' }).eq('id', x.id); n++;
  }
  return { n, oh, wait };
}
// non-project journal lines of a month → expenses to allocate (custody lines already made theirs; fuel comes from Aldrees)
const ACC_KIND = { '602200': 'vehicle', '602300': 'machine', '602600': 'fine', '602700': 'injury', '602800': 'factory' };
async function allocPullJournals(month) {
  const [f, t] = monthRange(month);
  const accs = await fetchAll(() => S.sb.from('acc_accounts').select('id,code,type,name,name_ar,legacy,is_group'));
  const exp = accs.filter(a => String(a.type).startsWith('expense') && !['602900', '603000', '604000'].some(k => a.code === k || (a.legacy || []).includes(k)) && !a.is_group && !String(a.type).includes('depreciation'));
  const ls = await fetchAll(() => S.sb.from('acc_lines').select('id,move_id,account_id,label,debit,credit,line_date,project_no,cost_center').is('project_no', null).in('account_id', exp.map(a => a.id)).gte('line_date', f).lt('line_date', t));
  if (!ls.length) return 0;
  const [mvs, cust, have] = await Promise.all([fetchAll(() => S.sb.from('acc_moves').select('id,name,state,po_id').in('id', [...new Set(ls.map(l => l.move_id))])),
    fetchAll(() => S.sb.from('cash_custody_lines').select('move_id').not('move_id', 'is', null)).catch(() => []), fetchAll(() => S.sb.from('expense_items').select('src_id').eq('src', 'journal')).catch(() => [])]);
  const mvBy = Object.fromEntries(mvs.map(m => [m.id, m])), cm = new Set(cust.map(c => c.move_id)), hv = new Set(have.map(h => h.src_id)), acBy = Object.fromEntries(accs.map(a => [a.id, a]));
  const recs = ls.filter(l => mvBy[l.move_id]?.state === 'posted' && !cm.has(l.move_id) && !hv.has(l.id) && nz(l.debit) - nz(l.credit) > 0).map(l => { const a = acBy[l.account_id], cc = String(l.cost_center || '');
    return { src: 'journal', src_id: l.id, exp_date: l.line_date || f, amount: nz(l.debit) - nz(l.credit), kind: cc.startsWith('vehicle:') ? 'vehicle' : cc.startsWith('machine:') ? 'machine' : accLeg(a, ACC_KIND) || 'admin',
      vehicle_id: cc.startsWith('vehicle:') ? Number(cc.slice(8)) : null, machine_id: cc.startsWith('machine:') ? Number(cc.slice(8)) : null, dept: cc.startsWith('dept:') ? cc.slice(5) : null,
      descr: `${mvBy[l.move_id].name || ''} — ${a.code} ${L(a.name_ar || a.name, a.name)}${l.label ? ' — ' + l.label : ''}`, by_name: myName() }; });
  for (let i = 0; i < recs.length; i += 300) { const { error } = await S.sb.from('expense_items').insert(recs.slice(i, i + 300)); if (error) throw error; }
  return recs.length;
}
// a manual non-project expense
async function expenseForm(done, x = {}) {
  const [veh, mac, ppl] = await Promise.all([fetchAll(() => S.sb.from('vehicles').select('id,plate,code,make_model').order('plate')).catch(() => []), fetchAll(() => S.sb.from('machines').select('id,code,name').order('name')).catch(() => []), peopleList().catch(() => [])]);
  const m = modal({ title: L('مصروف غير مباشر', 'Non-project expense'), body: `<div class="form-grid">
    <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="ex-d" value="${esc(x.exp_date || today())}"></div>
    <div class="field"><label>${L('المبلغ SAR (بدون ضريبة)', 'Amount SAR (excl. VAT)')}</label><input type="number" step="0.01" id="ex-a" value="${esc(x.amount ?? '')}"></div>
    <div class="field"><label>${L('النوع', 'Kind')}</label><select id="ex-k">${Object.keys(EXP_KIND).map(k => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${esc(expKind(k))}</option>`).join('')}</select></div>
    <div class="field"><label>${L('العربية', 'Vehicle')}</label><select id="ex-v"><option value=""></option>${veh.map(v => `<option value="${v.id}">${esc(v.plate || v.code)} ${esc(v.make_model || '')}</option>`).join('')}</select></div>
    <div class="field"><label>${L('الماكينة', 'Machine')}</label><select id="ex-m"><option value=""></option>${mac.map(v => `<option value="${v.id}">${esc(v.code || '')} ${esc(v.name)}</option>`).join('')}</select></div>
    <div class="field"><label>${L('العامل (للإصابة)', 'Worker (injury)')}</label><select id="ex-e">${personOptions(ppl, '')}</select></div>
    <div class="field"><label>${L('المشروع (لو معروف)', 'Project (if known)')}</label><select id="ex-p">${projOptions('', false)}</select></div>
    <div class="field span2"><label>${L('البيان', 'Description')}</label><input id="ex-n" value="${esc(x.descr || '')}"></div></div>
    <p class="muted">${L('القاعدة: العربية ← حسب النقلات والكيلومترات، الماكينة ومصاريف المصنع ← حسب الأطنان المصنعة، العامل المصاب ← المشروع اللي اتصاب فيه وإلا ساعاته، الغرامة ← مشروع النقلة وإلا غير مباشر، الإداري والمرتبات ← حسب ساعات الشغل المتسجلة على كل مشروع في الشهر.', 'Rule: vehicle → by trips / km; machine and factory → by tons fabricated; injured worker → his project or else his hours; fine → the trip project or else overhead; admin and salaries → by the hours recorded on each project that month.')}</p>`,
    foot: `<button class="btn green" id="ex-ok">${L('حفظ', 'Save')}</button>` });
  $('#ex-ok', m.el).onclick = async () => { const v = id => $('#' + id, m.el).value; if (!(nz(v('ex-a')) > 0)) return toast(L('اكتب المبلغ', 'Enter the amount'), true);
    const { error } = await S.sb.from('expense_items').insert({ src: 'manual', exp_date: v('ex-d'), amount: nz(v('ex-a')), kind: v('ex-k'), vehicle_id: Number(v('ex-v')) || null, machine_id: Number(v('ex-m')) || null, employee_id: Number(v('ex-e')) || null,
      project_no: v('ex-p') || null, descr: v('ex-n').trim() || null, by_name: myName() }); if (error) return fail(error); m.close(); done(); };
}

// ---------- page: expenses & allocation (chief accountant approves) ----------
async function pageAlloc() {
  const month = S._am || today().slice(0, 7), [f, t] = monthRange(month), acc = ccAcc();
  const xs = await fetchAll(() => S.sb.from('expense_items').select('*').gte('exp_date', f).lt('exp_date', t).order('exp_date')).catch(() => []);
  const al = xs.length ? await fetchAll(() => S.sb.from('cost_allocations').select('*').in('expense_id', xs.map(x => x.id))).catch(() => []) : [];
  const ST = { open: ['مفتوح', 'Open', 'gray'], proposed: ['مقترح — مستني الاعتماد', 'Proposed — awaiting approval', 'warn'], allocated: ['اتوزع ✔', 'Allocated ✔', 'in'], overhead: ['غير مباشر (من غير مشروع)', 'Overhead (no project)', 'ret'] };
  $('#page').innerHTML = `<div class="page-head"><h1>${L('المصروفات غير المباشرة وتوزيعها', 'Non-project expenses & allocation')}</h1><div class="grow"></div><input type="month" id="al-m" value="${month}">
      ${acc ? `<button class="btn ghost" id="al-pull">⇩ ${L('اسحب من القيود', 'Pull from journals')}</button><button class="btn ghost" id="al-new">+ ${L('مصروف', 'Expense')}</button><button class="btn" id="al-prop">⚙ ${L('اقترح التوزيع', 'Propose allocation')}</button>` : ''}</div>
    <div class="kpis">${Object.keys(ST).map(s => `<div class="kpi"><div class="v num">${money(xs.filter(x => x.status === s).reduce((a, x) => a + nz(x.amount), 0))}</div><div class="l">${L(ST[s][0], ST[s][1])} (${xs.filter(x => x.status === s).length})</div></div>`).join('')}</div>
    ${acc && xs.some(x => x.status === 'proposed') ? `<div class="msg"><b>${L('في توزيعات مستنية اعتمادك', 'Allocations awaiting your approval')}</b> <button class="btn green sm" id="al-okall">✔ ${L('اعتمد كل المقترح', 'Approve all proposed')}</button></div>` : ''}
    <div id="al-g"></div><p class="muted">${L('التوزيع للإدارة بس — القيد الأصلي في الحسابات مش بيتغير. الوقود بييجي من كشف الدريس، ومصاريف العهد بتيجي أوتوماتيك لما تتعتمد. المصاريف الإدارية والمرتبات بتتوزع حسب ساعات كل مشروع في الشهر، فالأحسن تقترح التوزيع بعد ما الشهر يخلص. ساعات الموظفين على المشاريع محسوبة عليها أصلًا، فمن المرتبات بيتوزع الباقي بس.', 'Allocation is management-only — the original entry never changes. Fuel comes from the Aldrees statement; custody expenses come in automatically when approved. Admin expenses and salaries are spread by each project’s hours of the month, so propose after the month has ended. Hours worked on projects are already charged to them, so only the rest of the salaries is spread.')}</p>`;
  $('#al-m').onchange = e => { S._am = e.target.value; go('pc_alloc'); };
  grid($('#al-g'), { rows: xs, footer: true, onRow: x => allocOpen(x, al.filter(a => a.expense_id === x.id)), cols: [
    { key: 'exp_date', label: L('التاريخ', 'Date'), f: x => `<span class="num">${esc(x.exp_date)}</span>` }, { key: 'kind', label: L('النوع', 'Kind'), f: x => esc(expKind(x.kind)) },
    { key: 'descr', label: L('البيان', 'Description'), f: x => esc(x.descr || '') + (x.project_no ? ` <b class="ltr">${esc(x.project_no)}</b>` : '') }, { key: 'src', label: L('المصدر', 'Source') },
    { key: 'amount', label: 'SAR', num: true, sum: true },
    { key: 'to', label: L('اتوزع على', 'Allocated to'), f: x => (nz(x.direct_amount) ? `<span class="pill in">${L('محسوب بالساعات', 'Already in hours')} ${money(x.direct_amount)}</span> ` : '') + al.filter(a => a.expense_id === x.id && a.status !== 'rejected').map(a => `<span class="pill gray ltr">${esc(a.project_no)} ${money(a.amount)}</span>`).join(' ') },
    { key: 'status', label: L('الحالة', 'Status'), f: x => `<span class="pill ${ST[x.status]?.[2] || ''}">${esc(L(ST[x.status]?.[0] || x.status, ST[x.status]?.[1] || x.status))}</span>` }] });
  const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { fail(e); } b.disabled = false; }; };
  on('al-new', () => expenseForm(() => go('pc_alloc')));
  on('al-pull', async () => { const n = await allocPullJournals(month); toast(n ? L(`اتسحب ${n} سطر`, `${n} lines pulled`) : L('مفيش جديد', 'Nothing new')); go('pc_alloc'); });
  on('al-prop', async () => { const r = await allocPropose(xs.filter(x => x.status === 'open' || x.status === 'proposed')); toast(L(`اتقترح ${r.n} — ${r.oh} من غير مشروع`, `${r.n} proposed — ${r.oh} without a project`) + (r.wait ? L(` — ${r.wait} مستني ساعات تتسجل على المشاريع في الشهر ده`, ` — ${r.wait} waiting: no project hours recorded in that month`) : '')); go('pc_alloc'); });
  on('al-okall', async () => { const ids = xs.filter(x => x.status === 'proposed').map(x => x.id); await allocApprove(ids); toast(L('اتعتمد ✔', 'Approved ✔')); go('pc_alloc'); });
}
async function allocApprove(ids) {
  if (!ids.length) return; const now = new Date().toISOString();
  const { error } = await S.sb.from('cost_allocations').update({ status: 'approved', decided_by_name: myName(), decided_at: now }).in('expense_id', ids).eq('status', 'proposed'); if (error) throw error;
  const { error: e2 } = await S.sb.from('expense_items').update({ status: 'allocated' }).in('id', ids); if (e2) throw e2;
  await notify('ceo', L(`اتعتمد توزيع ${ids.length} مصروف غير مباشر على المشاريع — الملخص في صفحة "ملخص التكاليف للإدارة"`, `${ids.length} non-project expenses allocated — see "Cost summary for management"`), { kind: 'cc_sum' });
}
function allocOpen(x, al) {
  const acc = ccAcc(), edit = acc && x.status !== 'allocated';
  let rows = al.filter(a => a.status !== 'rejected').map(a => ({ ...a }));
  const m = modal({ wide: true, title: `${expKind(x.kind)} — ${money(x.amount)} SAR`, body: `<p>${esc(x.descr || '')} <span class="muted">${esc(x.exp_date)} — ${esc(x.src)}</span></p>${nz(x.direct_amount) ? `<div class="msg">${L(`${money(x.direct_amount)} من المرتبات محسوبة على المشاريع بالساعات، والباقي للتوزيع ${money(allocLeft(x))}`, `${money(x.direct_amount)} of these salaries is already on the projects as hours; ${money(allocLeft(x))} is left to spread`)}</div>` : ''}<div id="ao-t"></div>
    ${edit ? `<button class="btn ghost sm" id="ao-add">+ ${L('مشروع', 'Project')}</button>` : ''}<div id="ao-sum" class="muted" style="margin-top:6px"></div>`,
    foot: edit ? `<button class="btn green" id="ao-ok">✔ ${L('اعتمد التوزيع', 'Approve allocation')}</button><button class="btn ghost" id="ao-oh">${L('خليه غير مباشر', 'Keep as overhead')}</button><button class="btn ghost" id="ao-del">✕ ${L('حذف المصروف', 'Delete expense')}</button>` : '' });
  const draw = () => { $('#ao-t', m.el).innerHTML = `<table class="grid"><thead><tr><th>${L('المشروع', 'Project')}</th><th>${L('الأساس', 'Basis')}</th><th>SAR</th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr>
      <td>${edit ? `<select data-p="${i}">${projOptions(r.project_no, false)}</select>` : `<b class="ltr">${esc(r.project_no)}</b> ${esc(pname(r.project_no))}`}</td><td class="muted">${esc(r.basis || '')} ${r.basis_qty != null ? fmt(r.basis_qty) : ''}</td>
      <td>${edit ? `<input type="number" step="0.01" data-a="${i}" value="${esc(r.amount)}" style="width:120px">` : `<span class="num">${money(r.amount)}</span>`}</td><td>${edit ? `<span class="del-line" data-x="${i}">✕</span>` : ''}</td></tr>`).join('')}</tbody></table>`;
    const s = rows.reduce((a, r) => a + nz(r.amount), 0); $('#ao-sum', m.el).innerHTML = `${L('المجموع', 'Sum')}: <b class="num ${Math.abs(s - allocLeft(x)) > 0.05 ? 'neg' : ''}">${money(s)}</b> / ${money(allocLeft(x))}`;
    $$('[data-p]', m.el).forEach(e => e.onchange = () => { rows[e.dataset.p].project_no = e.value; rows[e.dataset.p].basis = basisName('direct'); });
    $$('[data-a]', m.el).forEach(e => e.onchange = () => { rows[e.dataset.a].amount = nz(e.value); draw(); });
    $$('[data-x]', m.el).forEach(e => e.onclick = () => { rows.splice(Number(e.dataset.x), 1); draw(); }); };
  draw(); if (!edit) return;
  $('#ao-add', m.el).onclick = () => { rows.push({ project_no: '', amount: Math.max(0, allocLeft(x) - rows.reduce((a, r) => a + nz(r.amount), 0)), basis: basisName('direct') }); draw(); };
  $('#ao-ok', m.el).onclick = async () => { if (allocIsPay(x) && x.direct_amount === null) return toast(L('دي مرتبات. دوس "اقترح التوزيع" الأول، عشان الساعات المحسوبة على المشاريع ما تتحسبش مرتين', 'These are salaries. Press "Propose allocation" first, so that hours already on the projects are not counted twice'), true); const s = rows.reduce((a, r) => a + nz(r.amount), 0); if (rows.some(r => !r.project_no) || Math.abs(s - allocLeft(x)) > 0.05) return toast(L('اختار المشاريع وخلّي المجموع = المبلغ', 'Choose the projects and make the sum equal the amount'), true);
    try { await S.sb.from('cost_allocations').delete().eq('expense_id', x.id).neq('status', 'approved');
      const { error } = !rows.length ? {} : await S.sb.from('cost_allocations').insert(rows.map(r => ({ expense_id: x.id, project_no: r.project_no, amount: nz(r.amount), basis: r.basis, basis_qty: r.basis_qty ?? null, period: allocMonth(x), status: 'proposed' }))); if (error) throw error;
      await allocApprove([x.id]); m.close(); go('pc_alloc'); } catch (e) { fail(e); } };
  $('#ao-oh', m.el).onclick = async () => { await S.sb.from('cost_allocations').delete().eq('expense_id', x.id).neq('status', 'approved'); const { error } = await S.sb.from('expense_items').update({ status: 'overhead' }).eq('id', x.id); if (error) return fail(error); m.close(); go('pc_alloc'); };
  $('#ao-del', m.el).onclick = async () => { if (!(await confirmBox(L('تحذف المصروف من التوزيع؟ (القيد في الحسابات مش هيتأثر)', 'Delete this expense from allocation? (the journal entry is not affected)')))) return; const { error } = await S.sb.from('expense_items').delete().eq('id', x.id); if (error) return fail(error); m.close(); go('pc_alloc'); };
}

// ---------- page: CEO summary (weekly / monthly) ----------
async function pageCcSummary() {
  const per = S._csp || 'week', now = new Date();
  const from = per === 'week' ? (() => { const d = new Date(now); d.setDate(d.getDate() - 7); return d.toISOString(); })() : new Date(now.getFullYear(), now.getMonth() - (S._csm || 0), 1).toISOString();
  const to = per === 'week' ? now.toISOString() : new Date(now.getFullYear(), now.getMonth() - (S._csm || 0) + 1, 1).toISOString();
  const al = await fetchAll(() => S.sb.from('cost_allocations').select('*').eq('status', 'approved').gte('decided_at', from).lt('decided_at', to)).catch(() => []);
  const xs = al.length ? await fetchAll(() => S.sb.from('expense_items').select('*').in('id', [...new Set(al.map(a => a.expense_id))])).catch(() => []) : [];
  const oh = await fetchAll(() => S.sb.from('expense_items').select('*').eq('status', 'overhead').gte('exp_date', from.slice(0, 10)).lt('exp_date', to.slice(0, 10))).catch(() => []);
  const xBy = Object.fromEntries(xs.map(x => [x.id, x])), byP = {}, byK = {};
  al.forEach(a => { const x = xBy[a.expense_id] || {}; const p = byP[a.project_no] = byP[a.project_no] || { project_no: a.project_no, total: 0 }; p.total += nz(a.amount); p[x.kind] = (p[x.kind] || 0) + nz(a.amount); byK[x.kind] = (byK[x.kind] || 0) + nz(a.amount); });
  const ks = Object.keys(EXP_KIND).filter(k => byK[k]);
  const mName = new Date(now.getFullYear(), now.getMonth() - (S._csm || 0), 1).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ar-EG', { month: 'long', year: 'numeric' });
  $('#page').innerHTML = `<div class="page-head"><h1>${L('ملخص التكاليف غير المباشرة للإدارة', 'Overhead cost summary for management')}</h1><div class="grow"></div>
      <div class="tabs" style="margin:0"><a data-per="week" class="${per === 'week' ? 'active' : ''}">${L('آخر أسبوع', 'Last week')}</a><a data-per="month" class="${per === 'month' ? 'active' : ''}">${L('شهري', 'Monthly')}</a></div>
      ${per === 'month' ? `<button class="btn ghost sm" id="cs-prev">◀</button><b style="margin:0 6px">${esc(mName)}</b><button class="btn ghost sm" id="cs-next" ${!(S._csm > 0) ? 'disabled' : ''}>▶</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v num">${money(al.reduce((a, x) => a + nz(x.amount), 0))}</div><div class="l">${L('اتوزع على المشاريع', 'Allocated to projects')}</div></div>
      <div class="kpi"><div class="v num">${money(oh.reduce((a, x) => a + nz(x.amount), 0))}</div><div class="l">${L('غير مباشر من غير مشروع', 'Overhead with no project')}</div></div>
      ${ks.map(k => `<div class="kpi"><div class="v num">${money(byK[k])}</div><div class="l">${esc(expKind(k))}</div></div>`).join('')}</div><div id="cs-g"></div>`;
  grid($('#cs-g'), { rows: Object.values(byP).sort((a, b) => b.total - a.total), footer: true, onRow: r => { S._pick = r.project_no; go('pc_budget'); }, cols: [
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<b class="ltr">${esc(r.project_no)}</b> ${esc(pname(r.project_no))}` }, ...ks.map(k => ({ key: k, label: expKind(k), num: true, sum: true })), { key: 'total', label: L('الإجمالي', 'Total'), num: true, sum: true }] });
  $$('[data-per]').forEach(a => a.onclick = () => { S._csp = a.dataset.per; S._csm = 0; go('pc_ceo'); });
  if ($('#cs-prev')) { $('#cs-prev').onclick = () => { S._csm = (S._csm || 0) + 1; go('pc_ceo'); }; $('#cs-next').onclick = () => { S._csm = Math.max(0, (S._csm || 0) - 1); go('pc_ceo'); }; }
}

// ---------- Aldrees fuel statement ----------
async function fileHash(buf) { const h = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }
const FUEL_COLS = { date: /date|تاريخ|time|وقت/i, plate: /plate|لوحة|vehicle|مركبة/i, card: /card|كرت|بطاقة/i, liters: /lit|qty|quantity|لتر|كمية|volume/i, amount: /amount|total|value|مبلغ|قيمة|sar|إجمالي/i, station: /station|محطة|site|location/i, odometer: /odo|km|عداد|كيلو/i, product: /product|fuel|منتج|نوع الوقود|grade/i };
const normPlate = s => String(s || '').replace(/[\s\-_]/g, '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).toUpperCase();
async function fuelImport(file, done) {
  const buf = await file.arrayBuffer(), hash = await fileHash(buf);
  const { data: dup } = await S.sb.from('fuel_imports').select('id,file_name,created_at').eq('file_hash', hash).maybeSingle();
  if (dup) return toast(L(`الكشف ده اتسحب قبل كده (${dup.file_name} — ${String(dup.created_at).slice(0, 10)})`, `This statement was already imported (${dup.file_name})`), true);
  const wb = XLSX.read(buf, { type: 'array', cellDates: true }); const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const hi = aoa.findIndex(r => (r || []).filter(c => typeof c === 'string' && Object.values(FUEL_COLS).some(re => re.test(c))).length >= 3); if (hi < 0) return toast(L('مش لاقي صف العناوين في الملف', 'Header row not found'), true);
  const head = aoa[hi].map(c => String(c || '')), map = {};
  for (const [k, re] of Object.entries(FUEL_COLS)) { const i = head.findIndex((h, j) => re.test(h) && !Object.values(map).includes(j)); if (i >= 0) map[k] = i; }
  const veh = await fetchAll(() => S.sb.from('vehicles').select('id,plate,code,fuel_card'));
  const m = modal({ wide: true, title: L('كشف الدريس — ربط الأعمدة', 'Aldrees statement — map columns'), body: `<div class="form-grid">${Object.keys(FUEL_COLS).map(k => `<div class="field"><label>${esc({ date: L('التاريخ', 'Date'), plate: L('اللوحة', 'Plate'), card: L('رقم الكرت', 'Card'), liters: L('اللترات', 'Liters'), amount: L('المبلغ', 'Amount'), station: L('المحطة', 'Station'), odometer: L('العداد', 'Odometer'), product: L('المنتج', 'Product') }[k])}</label>
      <select data-c="${k}"><option value="">—</option>${head.map((h, i) => `<option value="${i}" ${map[k] === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></div>`).join('')}</div><div id="fi-pv"></div>`,
    foot: `<button class="btn green" id="fi-ok">⇩ ${L('استورد', 'Import')}</button>` });
  const parse = () => { const c = {}; $$('[data-c]', m.el).forEach(s => { if (s.value !== '') c[s.dataset.c] = Number(s.value); }); const g = (r, k) => c[k] == null ? null : r[c[k]];
    return aoa.slice(hi + 1).filter(r => r && nz(g(r, 'amount')) > 0).map(r => { let d = g(r, 'date'); d = d instanceof Date ? d : d ? new Date(d) : null; const plate = g(r, 'plate'), card = g(r, 'card') == null ? null : String(g(r, 'card'));
      const v = veh.find(x => (plate && (normPlate(x.plate) === normPlate(plate) || normPlate(x.code) === normPlate(plate))) || (card && x.fuel_card && String(x.fuel_card).replace(/\s/g, '') === card.replace(/\s/g, '')));
      return { tx_at: d && !isNaN(d) ? d.toISOString() : null, plate: plate == null ? null : String(plate), card_no: card, vehicle_id: v?.id || null, liters: nz(g(r, 'liters')), amount: nz(g(r, 'amount')), station: g(r, 'station') == null ? null : String(g(r, 'station')), odometer: g(r, 'odometer') == null ? null : nz(g(r, 'odometer')), product: g(r, 'product') == null ? null : String(g(r, 'product')) }; }); };
  const pv = () => { const rows = parse(), un = rows.filter(r => !r.vehicle_id);
    $('#fi-pv', m.el).innerHTML = `<p>${rows.length} ${L('عملية', 'transactions')} — <b class="num">${money(rows.reduce((a, r) => a + r.amount, 0))}</b> SAR — ${fmt(rows.reduce((a, r) => a + r.liters, 0))} L — ${un.length ? `<span class="neg">${un.length} ${L('مش متربطة بعربية', 'not matched to a vehicle')}: ${[...new Set(un.map(r => r.plate || r.card_no))].slice(0, 8).map(esc).join('، ')}</span>` : `<span class="pill in">${L('كله اتربط', 'All matched')}</span>`}</p>`; };
  $$('[data-c]', m.el).forEach(s => s.onchange = pv); pv();
  $('#fi-ok', m.el).onclick = async () => { const rows = parse(); if (!rows.length) return toast(L('مفيش سطور', 'No rows'), true); $('#fi-ok', m.el).disabled = true;
    try { const ds = rows.map(r => r.tx_at).filter(Boolean).sort();
      const { data: imp, error } = await S.sb.from('fuel_imports').insert({ file_name: file.name, file_hash: hash, period_from: ds[0]?.slice(0, 10) || null, period_to: ds[ds.length - 1]?.slice(0, 10) || null, rows: rows.length, total: rows.reduce((a, r) => a + r.amount, 0), liters: rows.reduce((a, r) => a + r.liters, 0), unmatched: rows.filter(r => !r.vehicle_id).length, by_name: myName() }).select().single(); if (error) throw error;
      const recs = rows.map(r => ({ ...r, import_id: imp.id, tx_key: [r.tx_at, r.plate || r.card_no, r.amount, r.liters, r.station].join('|') }));
      // the same transaction never twice, even in two different files
      const keys = recs.map(r => r.tx_key), have = new Set(); for (let i = 0; i < keys.length; i += 150) (await fetchAll(() => S.sb.from('fuel_lines').select('tx_key').in('tx_key', keys.slice(i, i + 150))).catch(() => [])).forEach(x => have.add(x.tx_key));
      const fresh = recs.filter((r, i) => !have.has(r.tx_key) && keys.indexOf(r.tx_key) === i);
      for (let i = 0; i < fresh.length; i += 300) { const { error: e2 } = await S.sb.from('fuel_lines').insert(fresh.slice(i, i + 300)); if (e2) throw e2; }
      // one expense per vehicle per month → allocated by its trips
      const grp = {}; fresh.forEach(r => { const k = (r.vehicle_id || 0) + '|' + (r.tx_at || '').slice(0, 7); (grp[k] = grp[k] || { v: r.vehicle_id, m: (r.tx_at || today()).slice(0, 7), a: 0, l: 0, p: r.plate }).a += r.amount; grp[k].l += r.liters; });
      const ex = Object.values(grp).map((g, i) => ({ src: 'fuel', src_id: imp.id * 10000 + i, exp_date: g.m + '-01', amount: g.a, kind: 'vehicle', vehicle_id: g.v, descr: `${L('وقود الدريس', 'Aldrees fuel')} ${g.m} — ${g.p || ''} — ${fmt(g.l)} L`, by_name: myName() }));
      if (ex.length) { const { error: e3 } = await S.sb.from('expense_items').insert(ex); if (e3) throw e3; }
      toast(L(`اتسحب ${fresh.length} عملية${recs.length - fresh.length ? ` (${recs.length - fresh.length} مكررة اتشالت)` : ''}`, `${fresh.length} imported${recs.length - fresh.length ? ` (${recs.length - fresh.length} duplicates skipped)` : ''}`)); m.close(); done();
    } catch (e) { fail(e); $('#fi-ok', m.el).disabled = false; } };
}
async function pageFuel() {
  const back = S.page;
  const [imps, veh, fl] = await Promise.all([fetchAll(() => S.sb.from('fuel_imports').select('*').order('id', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('vehicles').select('*').order('plate')).catch(() => []),
    fetchAll(() => S.sb.from('fuel_lines').select('vehicle_id,tx_at,liters,amount,odometer').gte('tx_at', new Date(Date.now() - 92 * 864e5).toISOString())).catch(() => [])]);
  const byV = veh.map(v => { const ls = fl.filter(l => l.vehicle_id === v.id).sort((a, b) => String(a.tx_at).localeCompare(String(b.tx_at))); const L_ = ls.reduce((a, l) => a + nz(l.liters), 0), A_ = ls.reduce((a, l) => a + nz(l.amount), 0);
    const od = ls.map(l => nz(l.odometer)).filter(x => x > 0); const km = od.length > 1 ? od[od.length - 1] - od[0] : 0;
    return { ...v, liters: L_, amount: A_, km, l100: km > 0 ? L_ / km * 100 : null }; }).filter(v => v.liters);
  $('#page').innerHTML = `<div class="page-head"><h1>⛽ ${L('وقود الدريس', 'Aldrees fuel')}</h1><div class="grow"></div>${ccAcc() || hasR(['fleet']) ? `<label class="btn green">⇩ ${L('استورد كشف Excel', 'Import Excel statement')}<input type="file" id="fu-f" accept=".xlsx,.xls,.csv" hidden></label>` : ''}</div>
    <h3 class="sec">${L('الاستهلاك لكل عربية — آخر 3 شهور', 'Consumption per vehicle — last 3 months')}</h3><div id="fu-v"></div>
    <h3 class="sec">${L('الكشوف اللي اتسحبت', 'Imported statements')}</h3><div id="fu-i"></div>
    <p class="muted">${L('الربط باللوحة أو برقم الكرت (اكتب رقم الكرت في بيانات العربية). نفس الكشف أو نفس العملية مش بتتسحب مرتين. الكيلومترات من عداد الكشف، والـ GPS بيبان في التحركات.', 'Matched by plate or card number (put the card number on the vehicle). The same statement or transaction is never imported twice. Km from the statement odometer; GPS shows in Fleet.')}</p>`;
  grid($('#fu-v'), { rows: byV, footer: true, cols: [{ key: 'plate', label: L('العربية', 'Vehicle'), f: v => `<b class="ltr">${esc(v.plate || v.code || '')}</b> ${esc(v.make_model || '')}` }, { key: 'liters', label: L('لتر', 'Liters'), num: true, sum: true },
    { key: 'amount', label: 'SAR', num: true, sum: true }, { key: 'km', label: L('كم (من العداد)', 'Km (odometer)'), num: true }, { key: 'l100', label: L('لتر / 100 كم', 'L / 100 km'), f: v => v.l100 == null ? '' : `<span class="num">${fmt(v.l100, 1)}</span>` },
    { key: 'gps', label: 'GPS', f: v => v.odometer_km ? `<span class="num">${fmt(v.odometer_km)} km</span>` : '' }] });
  grid($('#fu-i'), { rows: imps, footer: true, cols: [{ key: 'created_at', label: L('اتسحب', 'Imported'), f: x => `<span class="num">${esc(dtShort(x.created_at))}</span>` }, { key: 'file_name', label: L('الملف', 'File') },
    { key: 'period_from', label: L('من', 'From') }, { key: 'period_to', label: L('إلى', 'To') }, { key: 'rows', label: L('عمليات', 'Rows'), num: true }, { key: 'liters', label: L('لتر', 'Liters'), num: true, sum: true },
    { key: 'total', label: 'SAR', num: true, sum: true }, { key: 'unmatched', label: L('مش متربطة', 'Unmatched'), f: x => x.unmatched ? `<span class="neg">${x.unmatched}</span>` : '✔' }, { key: 'by_name', label: L('بواسطة', 'By') }] });
  const fi = $('#fu-f'); if (fi) fi.onchange = async () => { const f = fi.files[0]; fi.value = ''; if (f) try { await fuelImport(f, () => go(back)); } catch (e) { fail(e); } };
}

// ---------- registrations ----------
PAGES.pc_alloc = { t: 'المصروفات غير المباشرة وتوزيعها', ico: '🔀', r: () => pageAlloc(), g: 'pc' };
PAGES.pc_ceo = { t: 'ملخص التكاليف للإدارة', ico: '📈', r: () => pageCcSummary(), g: 'pc' };
PAGES.pc_fuel = { t: 'وقود الدريس', ico: '⛽', r: () => pageFuel(), g: 'pc' };
PAGES.fleet_fuel = { t: 'وقود الدريس', ico: '⛽', r: () => pageFuel(), g: 'fleet' };
Object.assign(NOTICE_GO, { cc_new: 'acc_cc', cc_sum: 'pc_ceo', cc_alloc: 'pc_alloc', cust: n => String(n.target || '').startsWith('user:') || !hasR(['accountant', 'admin']) ? 'cust_my' : 'cust_all' });
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'pc') return;
  if (ccAcc()) { const n = await q(() => fetchAll(() => S.sb.from('expense_items').select('id').eq('status', 'proposed'))); if ((n || []).length) out.push({ txt: `🔀 <b>${n.length}</b> ${L('مصروف غير مباشر توزيعه مستني اعتمادك', 'non-project expenses with an allocation awaiting your approval')}`, btn: L('افتح', 'Open'), fn: () => go('pc_alloc') }); }
  if (isCEO()) { const d = new Date(); if (d.getDay() === 6 || d.getDay() === 0) out.push({ txt: `📈 ${L('ملخص الأسبوع للتكاليف غير المباشرة', 'This week’s overhead summary')}`, btn: L('افتح', 'Open'), fn: () => { S._csp = 'week'; go('pc_ceo'); } });
    if (d.getDate() <= 3) out.push({ txt: `📈 ${L('ملخص الشهر اللي فات للتكاليف غير المباشرة', 'Last month’s overhead summary')}`, btn: L('افتح', 'Open'), fn: () => { S._csp = 'month'; S._csm = 1; go('pc_ceo'); } }); }
});
