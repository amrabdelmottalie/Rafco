/* RAFCO ERP — HR — people, attendance, leave/EOS, alerts, documents
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from hr.js ──
const WORK_PLACES = { office: ['المكتب', 'Office'], factory: ['المصنع', 'Factory'], site: ['موقع الشركة / المشروع', 'Company site / project location'], installation: ['التركيبات', 'Erection'], remote: ['عن بُعد من خارج السعودية', 'Remote, outside Saudi Arabia'] };
const wpName = k => WORK_PLACES[k] ? L(...WORK_PLACES[k]) : k || '';
// a new shift is one line here and one in ATT (its hours, in minutes from midnight)
const SHIFTS = { day: L('صباحي 7:00 ص – 5:00 م', 'Day 7:00 AM – 5:00 PM'), day8: L('صباحي 8:00 ص – 5:00 م', 'Morning 8:00 AM – 5:00 PM'), night: L('ليلي 9:00 م – 6:00 ص', 'Night 9:00 PM – 6:00 AM') };
const expPill = d => { const n = daysTo(d); if (n === null) return ''; return `<span class="pill ${n < 0 ? 'out' : n <= 30 ? 'ret' : 'in'}">${esc(d)}${n < 0 ? ' — ' + L('منتهية', 'expired') : n <= 30 ? ' — ' + L('باقي ', '') + n + L(' يوم', ' days left') : ''}</span>`; };
async function pageHousing() {
  const [hs, emps] = await Promise.all([fetchAll(() => S.sb.from('housings').select('*').order('name')), fetchAll(() => S.sb.from('employees').select('id,name,housing_id,active'))]);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('المساكن', 'Housing')}</h1><div class="grow"></div><button class="btn green" id="hs-new">+ ${L('مسكن', 'Housing')}</button></div><div id="hs-g"></div>`;
  const res = h => emps.filter(e => e.active && e.housing_id === h.id);
  grid($('#hs-g'), { rows: hs, onRow: h => editHousing(h, res(h)), footer: true, cols: [{ key: 'name', label: L('الاسم', 'Name') }, { key: 'kind', label: L('النوع', 'Type'), f: h => esc(h.kind === 'building' ? L('عمارة', 'Building') : L('شقة', 'Apartment')) },
    { key: 'address', label: L('العنوان', 'Address') }, { key: 'capacity', label: L('السعة', 'Capacity'), num: true, sum: true }, { key: 'n', label: L('الساكنين', 'Residents'), num: true, sum: true, v: h => res(h).length, f: h => `<span class="num">${res(h).length}</span>` },
    { key: 'free', label: L('المتاح', 'Free'), f: h => h.capacity ? `<span class="num ${res(h).length > h.capacity ? 'neg' : ''}">${h.capacity - res(h).length}</span>` : '' }] });
  $('#hs-new').onclick = () => editHousing(null, []);
}
function editHousing(h, residents) {
  const m = modal({ title: h ? h.name : L('مسكن جديد', 'New housing'), body: `<div class="form-grid"><div class="field span2"><label>${L('الاسم *', 'Name *')}</label><input id="h-n" value="${esc(h?.name || '')}"></div>
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="h-k"><option value="apartment">${L('شقة', 'Apartment')}</option><option value="building" ${h?.kind === 'building' ? 'selected' : ''}>${L('عمارة', 'Building')}</option></select></div>
      <div class="field"><label>${L('السعة (أفراد)', 'Capacity (persons)')}</label><input id="h-c" type="number" value="${esc(h?.capacity || '')}"></div>
      <div class="field span2"><label>${L('العنوان', 'Address')}</label><input id="h-a" value="${esc(h?.address || '')}"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="h-x" value="${esc(h?.notes || '')}"></div></div>
      ${residents.length ? `<h3 class="sec">${L('الساكنين', 'Residents')} (${residents.length})</h3><div>${residents.map(e => esc(e.name)).join('، ')}</div>` : ''}`,
    foot: `${h ? `<button class="btn red" id="h-del">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="h-ok">${L('حفظ', 'Save')}</button>` });
  $('#h-ok', m.el).onclick = async () => { const row = { name: $('#h-n', m.el).value.trim(), kind: $('#h-k', m.el).value, capacity: Number($('#h-c', m.el).value) || null, address: $('#h-a', m.el).value.trim() || null, notes: $('#h-x', m.el).value.trim() || null };
    if (!row.name) return toast(L('الاسم مطلوب', 'Name required'), true);
    const { error } = h ? await S.sb.from('housings').update(row).eq('id', h.id) : await S.sb.from('housings').insert(row); if (error) return fail(error); m.close(); go('hr_housing'); };
  if (h) { const b = $('#h-del', m.el); b.textContent = h.active === false ? L('▶ تشغيل تاني', '▶ Reactivate') : L('⏸ إيقاف', '⏸ Deactivate'); b.onclick = async () => { const on = h.active === false; if (!on && !(await confirmBox(L('إيقاف المسكن؟ تاريخه كله بيفضل.', 'Deactivate the housing? Its history stays.')))) return; const { error } = await S.sb.from('housings').update({ active: on }).eq('id', h.id); if (error) return fail(error); m.close(); go('hr_housing'); }; }
}

// ── from r3.js ──
const JOB_DONE = ['review', 'released', 'sent', 'approved', 'code_c'];
async function pageHrPerf(dept = 'sales') {
  const F = S._hp = S._hp || { from: today().slice(0, 5) + '01-01', to: today() };
  const DPS = [['sales', L('السيلز', 'Sales')], ['design', L('التصميم', 'Design')], ['detailing', L('الديتيلنج', 'Detailing')], ['fabrication', L('التصنيع', 'Fabrication')], ['installation', L('التركيب', 'Installation')]];
  $('#page').innerHTML = `<div class="page-head"><h1>📈 ${L('أداء الأقسام والموظفين', 'Department & staff performance')}</h1></div>
    <div class="tabs">${DPS.map(([k, t]) => `<a data-hp="${k}" class="${k === dept ? 'active' : ''}">${t}</a>`).join('')}</div>
    <div class="filters"><div><label>${L('من', 'From')}</label><input type="date" id="hp-f" value="${F.from}"></div><div><label>${L('إلى', 'To')}</label><input type="date" id="hp-t" value="${F.to}"></div>
      <div><label>&nbsp;</label><div><button class="btn ghost sm" data-hr="m">${L('الشهر ده', 'This month')}</button> <button class="btn ghost sm" data-hr="q">${L('آخر 3 شهور', 'Last 3 months')}</button> <button class="btn ghost sm" data-hr="y">${L('السنة دي', 'This year')}</button></div></div></div><div id="hp-b"><div class="muted">…</div></div>`;
  $$('[data-hp]').forEach(a => a.onclick = () => pageHrPerf(a.dataset.hp));
  $('#hp-f').onchange = e => { F.from = e.target.value; pageHrPerf(dept); }; $('#hp-t').onchange = e => { F.to = e.target.value; pageHrPerf(dept); };
  $$('[data-hr]').forEach(b => b.onclick = () => { F.to = today(); const d = new Date(); if (b.dataset.hr === 'm') F.from = today().slice(0, 8) + '01'; else if (b.dataset.hr === 'y') F.from = today().slice(0, 5) + '01-01'; else { d.setMonth(d.getMonth() - 3); F.from = d.toYMD(); } pageHrPerf(dept); });
  const B = $('#hp-b'), inR = v => { const s = String(v || '').slice(0, 10); return s && s >= F.from && s <= F.to; };
  const q = async fn => { try { return await fn(); } catch (e) { return []; } };
  if (dept === 'sales') {
    const [cols, rfqs, cons] = await Promise.all([q(() => fetchAll(() => S.sb.from('collections').select('*'))), q(() => fetchAll(() => S.sb.from('rfqs').select('id,created_by_name,status,created_at'))), q(() => fetchAll(() => S.sb.from('contracts').select('rfq_id,value,status,decided_at,submitted_at')))]);
    const P = {}; const get = n => P[n] = P[n] || { name: n, col: 0, con: 0, ncon: 0, rfq: 0, open: 0, lost: 0 };
    rfqs.filter(r => inR(r.created_at) && r.created_by_name).forEach(r => { get(r.created_by_name).rfq++; });
    cons.filter(c => c.status === 'approved' && inR(c.decided_at || c.submitted_at)).forEach(c => { const r = rfqs.find(x => x.id === c.rfq_id); if (r?.created_by_name) { const x = get(r.created_by_name); x.con += nz(c.value); x.ncon++; } });
    cols.forEach(c => { if (c.status === 'collected' && inR(c.collected_at) && c.credited_to && c.credited_to !== 'accounts') get(c.credited_to).col += nz(c.collected_amount);
      if (c.status !== 'collected' && c.owner === 'sales' && c.sales_name) get(c.sales_name).open += nz(c.amount);
      if (c.owner === 'accounts' && c.sales_name && inR(c.due_date)) get(c.sales_name).lost += nz(c.amount); });
    const rows = Object.values(P), accCol = cols.filter(c => c.status === 'collected' && c.credited_to === 'accounts' && inR(c.collected_at)).reduce((a, c) => a + nz(c.collected_amount), 0);
    B.innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.col, 0))}</div><div class="l">${L('حصّله السيلز', 'Collected by sales')}</div></div><div class="kpi"><div class="v num">${money(accCol)}</div><div class="l">${L('حصّلته الحسابات (بعد 30 يوم)', 'Collected by accounts (after 30 days)')}</div></div>
        <div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.con, 0))}</div><div class="l">${L('عقود اتمضت', 'Contracts won')}</div></div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">💰 ${L('التحصيل لكل سيلز', 'Collected per sales person')}</h3>${hbars(rows.map(r => ({ label: r.name, v: r.col })), 'SAR')}</div>
      <div class="card"><h3 class="sec" style="margin-top:0">📑 ${L('العقود لكل سيلز', 'Contracts per sales person')}</h3>${hbars(rows.map(r => ({ label: r.name, v: r.con, note: r.ncon + ' ' + L('عقد', 'contracts') })), 'SAR')}</div><div id="hp-g"></div>`;
    grid($('#hp-g'), { rows, footer: true, cols: [{ key: 'name', label: L('السيلز', 'Sales') }, { key: 'rfq', label: L('أوردرات جديدة', 'New RFQs'), num: true, sum: true }, { key: 'ncon', label: L('عقود', 'Contracts'), num: true, sum: true }, { key: 'con', label: L('قيمة العقود', 'Contract value'), num: true, sum: true },
      { key: 'col', label: L('حصّل', 'Collected'), num: true, sum: true }, { key: 'open', label: L('لسه عليه', 'Still to collect'), num: true, sum: true }, { key: 'lost', label: L('راحت للحسابات', 'Went to accounts'), num: true, sum: true }] });
    return;
  }
  if (dept === 'design' || dept === 'detailing') {
    const jobs = (await q(() => fetchAll(() => S.sb.from('eng_jobs').select('*').eq('stage', dept)))).filter(j => j.assignee_name);
    const fin = jobs.filter(j => inR(j.submitted_at)), P = {};
    let tons = {}; if (dept === 'detailing') { const its = await q(() => fetchAll(() => S.sb.from('fab_items').select('job_id,weight_kg').eq('kind', 'assembly'))); its.forEach(i => { tons[i.job_id] = (tons[i.job_id] || 0) + nz(i.weight_kg) / 1000; }); }
    fin.forEach(j => { const x = P[j.assignee_name] = P[j.assignee_name] || { name: j.assignee_name, n: 0, est: 0, act: 0, a: 0, b: 0, c: 0, t: 0 }; x.n++; x.est += nz(j.est_hours); x.act += nz(j.actual_hours); x.t += tons[j.id] || 0;
      if (j.client_code === 'A') x.a++; else if (j.client_code === 'B') x.b++; else if (j.client_code === 'C' || j.status === 'code_c') x.c++; });
    jobs.filter(j => !JOB_DONE.includes(j.status) && j.status !== 'cancelled').forEach(j => { const x = P[j.assignee_name] = P[j.assignee_name] || { name: j.assignee_name, n: 0, est: 0, act: 0, a: 0, b: 0, c: 0, t: 0 }; x.open = (x.open || 0) + 1; });
    const rows = Object.values(P).map(x => ({ ...x, eff: x.act ? x.est / x.act * 100 : 0 }));
    B.innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${fin.length}</div><div class="l">${L('شغلانة خلصت', 'jobs finished')}</div></div><div class="kpi"><div class="v num">${fmt(rows.reduce((a, r) => a + r.act, 0))} h</div><div class="l">${L('ساعات فعلية', 'actual hours')}</div></div>
      ${dept === 'detailing' ? `<div class="kpi"><div class="v num">${fmt(rows.reduce((a, r) => a + r.t, 0), 2)} t</div><div class="l">${L('أطنان اتعمل لها ديتيلنج', 'tons detailed')}</div></div>` : ''}</div>
      <div class="card"><h3 class="sec" style="margin-top:0">⏱ ${L('الساعات لكل مهندس', 'Hours per engineer')}</h3>${hbars(rows.map(r => ({ label: r.name, v: r.act, note: `${r.n} ${L('شغلانة', 'jobs')} · ${L('الكفاءة', 'efficiency')} ${fmt(r.eff, 0)}%` })), 'h')}</div>
      ${dept === 'detailing' ? `<div class="card"><h3 class="sec" style="margin-top:0">⚖ ${L('الأطنان لكل مهندس', 'Tons per engineer')}</h3>${hbars(rows.map(r => ({ label: r.name, v: r.t, note: r.act ? fmt(r.t / r.act * 1000, 0) + ' kg/h' : '' })), 't')}</div>` : ''}<div id="hp-g"></div>`;
    grid($('#hp-g'), { rows, footer: true, cols: [{ key: 'name', label: L('المهندس', 'Engineer') }, { key: 'n', label: L('خلص', 'Finished'), num: true, sum: true }, { key: 'open', label: L('شغّال', 'Open'), num: true, sum: true }, { key: 'est', label: L('ساعات متوقعة', 'Est. h'), num: true, sum: true },
      { key: 'act', label: L('ساعات فعلية', 'Actual h'), num: true, sum: true }, { key: 'eff', label: L('الكفاءة %', 'Efficiency %'), num: true }, ...(dept === 'detailing' ? [{ key: 't', label: L('أطنان', 'Tons'), num: true, sum: true }] : []),
      { key: 'a', label: 'Code A', num: true, sum: true }, { key: 'b', label: 'Code B', num: true, sum: true }, { key: 'c', label: 'Code C', num: true, sum: true }] });
    return;
  }
  const wk = await q(() => fetchAll(() => S.sb.from('stage_work').select('*').eq('dept', dept).gte('work_date', F.from).lte('work_date', F.to)));
  const P = {}; wk.forEach(w => { const x = P[w.person_name] = P[w.person_name] || { name: w.person_name, roles: new Set(), h: 0, t: 0, days: new Set() }; x.roles.add(w.role); x.h += nz(w.hours); x.t += nz(w.weight_kg) / 1000; x.days.add(w.work_date); });
  const rows = Object.values(P).map(x => ({ name: x.name, role: [...x.roles].map(r => ROLE_LBL[r] || r).join('، '), h: x.h, t: x.t, d: x.days.size, tpd: x.days.size ? x.t / x.days.size : 0, kph: x.h ? x.t * 1000 / x.h : 0 }));
  B.innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${rows.length}</div><div class="l">${L('شخص اشتغل', 'people worked')}</div></div><div class="kpi"><div class="v num">${fmt(rows.reduce((a, r) => a + r.h, 0))} h</div><div class="l">${L('ساعات عمل', 'man-hours')}</div></div>
      <div class="kpi"><div class="v num">${fmt(rows.reduce((a, r) => a + r.t, 0), 2)} t</div><div class="l">${L('أطنان (نصيب الأشخاص)', 'tons credited')}</div></div></div>
    <div class="card"><h3 class="sec" style="margin-top:0">⚖ ${L('الإنتاج لكل شخص (طن في اليوم)', 'Output per person (t/day)')}</h3>${hbars(rows.sort((a, b) => b.tpd - a.tpd).map(r => ({ label: r.name, v: r.tpd, note: `${r.role} · ${fmt(r.h, 1)} h · ${fmt(r.kph, 0)} kg/h` })), 't/' + L('يوم', 'day'))}</div><div id="hp-g"></div>`;
  grid($('#hp-g'), { rows, footer: true, cols: [{ key: 'name', label: L('الاسم', 'Name') }, { key: 'role', label: L('الوظيفة', 'Role') }, { key: 'd', label: L('أيام', 'Days'), num: true }, { key: 'h', label: L('ساعات', 'Hours'), num: true, sum: true },
    { key: 't', label: L('أطنان', 'Tons'), num: true, sum: true }, { key: 'tpd', label: L('طن / يوم', 't / day'), num: true }, { key: 'kph', label: 'kg / h', num: true }] });
}

// ── from r4a.js ──
const EMP_TYPE_S = { staff: L('موظف شركة', 'Company'), monthly: L('أجير', 'Ajeer'), daily: L('يومي', 'Daily') };
async function peopleAll(force) { if (force || !S._pplAll || Date.now() - (S._pplAllAt || 0) > 60000) { S._pplAll = await fetchAll(() => S.sb.from('v_people').select('*').order('name')).catch(() => []); S._pplAllAt = Date.now(); } return S._pplAll; }

// ── from r4d.js ──
const ALW = { housing: L('سكن', 'Housing'), transport: L('مواصلات', 'Transportation'), comm: L('اتصالات', 'Communication'), food: L('أكل', 'Food'), other: L('أخرى', 'Other') };
const wageOf = e => (e.emp_type === 'staff' ? nz(e.basic_salary || e.salary) + (e.basic_salary ? alwSum(e) : 0) : nz(e.salary));
// by the calendar, the last day included: ten full years are ten, not 9.998 (the same as settle_figures on the server)
const yearsBetween = (a, b) => { if (!a) return 0; const s = new Date(String(a).slice(0, 10) + 'T00:00:00Z'), z = new Date(String(b || today()).slice(0, 10) + 'T00:00:00Z'); z.setUTCDate(z.getUTCDate() + 1); if (z <= s) return 0;
  let m = (z.getUTCFullYear() - s.getUTCFullYear()) * 12 + z.getUTCMonth() - s.getUTCMonth(); const at = n => { const d = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + n, 1)), l = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(s.getUTCDate(), l)); return d; };
  if (at(m) > z) m--; return m / 12 + (z - at(m)) / 864e5 / 365; };
const LIC_TYPES = ['Private', 'Public / heavy (عمومي)', 'Heavy equipment', 'Motorcycle', 'Light transport'];
const TERM = { resign: L('استقالة', 'Resignation'), probation: L('انتهاء فترة التجربة (3 شهور)', 'End of probation period (3 months)'), transfer: L('نقل كفالة لشركة أخرى', 'Transfer of sponsorship to another company'), termination: L('إنهاء من الشركة', 'Terminated by the company'), contract_end: L('انتهاء العقد', 'Contract end'), absconded: L('تغيب / هروب', 'Absconded'), other: L('أخرى', 'Other') };
function eosCalc(e, end, kind) {
  const y = yearsBetween(startOf(e), end), w = wageOf(e);
  const full = w / 2 * Math.min(y, 5) + w * Math.max(0, y - 5);
  let f = 1; if (kind === 'resign') f = y < 2 ? 0 : y < 5 ? 1 / 3 : y < 10 ? 2 / 3 : 1; if (kind === 'absconded' || kind === 'probation') f = 0;   // article 54: no award for the probation period
  return { years: y, wage: w, full, factor: f, amount: full * f };
}
function leaveInfo(e, taken) {
  const y = yearsBetween(startOf(e)), ct = nz(e.contract_terms?.annual_leave_days);
  const r1 = Math.max(21, ct), r2 = Math.max(30, ct);
  const accrued = r1 * Math.min(y, 5) + r2 * Math.max(0, y - 5);
  return { years: y, rate: y >= 5 ? r2 : r1, accrued, taken, balance: nz(e.leave_opening) + accrued - taken };
}
// what the employee record can hold besides the pay (2.63): remote work, documents one by one, overtime rule
const CURR = ['SAR', 'EGP', 'USD', 'EUR', 'AED', 'JOD', 'INR', 'PKR', 'PHP', 'BDT'];
const COUNTRIES = [['مصر', 'Egypt'], ['الأردن', 'Jordan'], ['الإمارات', 'United Arab Emirates'], ['الهند', 'India'], ['باكستان', 'Pakistan'], ['بنجلاديش', 'Bangladesh'], ['الفلبين', 'Philippines'], ['السودان', 'Sudan'], ['سوريا', 'Syria'], ['لبنان', 'Lebanon'], ['اليمن', 'Yemen'], ['تونس', 'Tunisia'], ['المغرب', 'Morocco'], ['تركيا', 'Turkey'], ['نيبال', 'Nepal']];
const EMP_DOCS = [['iqama', L('صورة الإقامة', 'Residence permit (Iqama) copy')], ['passport', L('صورة جواز السفر', 'Passport copy')], ['national_address', L('مستند العنوان الوطني', 'National address document')],
  ['contract', L('عقد العمل', 'Employment contract')], ['offer', L('عرض العمل', 'Job offer')], ['license', L('رخصة القيادة', 'Driving licence')], ['emp_other', L('مستندات إضافية', 'Additional documents')]];
const OT_METHODS = { fixed: L('مبلغ ثابت للساعة (ريال)', 'Fixed amount per hour (SAR)'), multi: L('مضاعف ساعة الراتب الأساسي', 'Multiple of the basic hourly wage'), law: L('نظام العمل: أجر الساعة + 50% من ساعة الأساسي', 'Labour law: hourly wage + 50% of the basic hour') };
Object.assign(KIND_AR, { passport: L('جواز السفر', 'Passport'), national_address: L('العنوان الوطني', 'National address'), emp_other: L('مستند إضافي', 'Additional document') });
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const isRemote = e => e?.work_place === 'remote';
// pay for working from outside Saudi Arabia: kept apart from the basic salary, and never added to riyals without a written rate
function remotePay(e) {
  if (!isRemote(e) || !(nz(e.remote_salary) || nz(e.remote_allowance))) return null;
  const cur = e.remote_currency || 'SAR', rate = cur === 'SAR' ? 1 : nz(e.remote_rate), sum = nz(e.remote_salary) + nz(e.remote_allowance);
  return { cur, rate, sum, sar: rate ? sum * rate : null, instead: e.remote_mode === 'instead' };
}
const otLabel = e => e.ot_eligible === true ? L('يستحق', 'Eligible') : e.ot_eligible === false ? L('لا يستحق', 'Not eligible') : L('القاعدة العامة', 'General rule');
async function pagePeople(type) {
  const [all, hs] = await Promise.all([fetchAll(() => S.sb.from('employees').select('*').order('name')), fetchAll(() => S.sb.from('housings').select('*').order('name'))]);
  S._hs = hs; S._empDepts = [...new Set(all.map(e => (e.dept || '').trim()).filter(Boolean))].sort();
  const any = type === 'all', emps = any ? all : all.filter(e => (e.emp_type || 'staff') === type), staff = type === 'staff', live = e => e.active && !e.terminated_at;
  const T = { all: L('كل الموظفين', 'All employees'), staff: L('موظفو الشركة', 'Company employees'), monthly: L('موظفو عقود أجير', 'Ajeer contract employees'), daily: L('العمالة اليومية', 'Daily wage workers') }[type];
  const lic = emps.filter(e => live(e) && e.drives && daysTo(e.licence_expiry) !== null && daysTo(e.licence_expiry) <= 30), iq = emps.filter(e => live(e) && daysTo(e.iqama_expiry) !== null && daysTo(e.iqama_expiry) <= 30);
  const sel = (id, label, opts, v = '') => `<div><label>${label}</label><select id="${id}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
  const ALLO = ['', L('الكل', 'All')], rc = [...new Set(emps.filter(isRemote).map(e => e.remote_country).filter(Boolean))];
  $('#page').innerHTML = `<div class="page-head"><h1>${T}</h1><div class="grow"></div><button class="btn green" id="em-new">+ ${any ? EMP_TYPE_S.staff : EMP_TYPE_S[type]}</button><button class="btn ghost" id="em-xl">${L('تصدير Excel', 'Export Excel')}</button></div>
    ${iq.length ? `<div class="msg wait">⚠ ${iq.length} ${L('إقامة منتهية أو هتنتهي خلال 30 يوم', 'iqamas expire within 30 days')}: ${iq.map(e => esc(e.name)).join('، ')}</div>` : ''}
    ${lic.length ? `<div class="msg wait">🚗 ${lic.length} ${L('رخصة سواقة منتهية أو هتنتهي خلال شهر', 'driving licences expire within a month')}: ${lic.map(e => esc(e.name)).join('، ')}</div>` : ''}
    <div class="kpis"><div class="kpi"><div class="v num">${emps.filter(live).length}</div><div class="l">${L('نشط', 'Active')}</div></div>
      <div class="kpi"><div class="v num">${emps.filter(e => live(e) && e.drives).length}</div><div class="l">${L('معاه رخصة سواقة', 'Licensed drivers')}</div></div>
      <div class="kpi"><div class="v num">${type === 'daily' ? money(emps.filter(live).reduce((a, e) => a + nz(e.day_rate), 0)) : money(emps.filter(e => live(e) && e.emp_type !== 'daily').reduce((a, e) => a + wageOf(e), 0))}</div><div class="l">${type === 'daily' ? L('إجمالي اليوميات', 'Total day rates') : L('إجمالي الشهري', 'Monthly total')}</div></div>
      <div class="kpi"><div class="v num">${emps.filter(e => e.terminated_at).length}</div><div class="l">${L('موظف سابق', 'Former employees')}</div></div></div>
    <div class="filters">${sel('em-ty', L('الفئة الوظيفية', 'Employment category'), [['all', L('الكل', 'All')], ...Object.entries(EMP_TYPE)], type)}
      ${sel('em-dp', L('القسم', 'Department'), [ALLO, ...S._empDepts.map(d => [d, d])])}${sel('em-wp', L('موقع العمل', 'Work location'), [ALLO, ...Object.keys(WORK_PLACES).map(k => [k, wpName(k)])])}
      ${rc.length ? sel('em-rc', L('دولة العمل عن بُعد', 'Remote work country'), [ALLO, ...rc.map(c => [c, c])]) : ''}${sel('em-sh', L('الوردية', 'Work shift'), [ALLO, ...Object.entries(SHIFTS)])}
      ${sel('em-ot', L('العمل الإضافي', 'Overtime'), [ALLO, ['yes', L('يستحق', 'Eligible')], ['no', L('لا يستحق', 'Not eligible')], ['rule', L('القاعدة العامة', 'General rule')]])}
      ${staff ? sel('em-hs', L('المسكن', 'Housing'), [ALLO, ...hs.map(h => [String(h.id), h.name])]) : any ? '' : sel('em-hs', L('المقاول / الكفيل', 'Contractor / sponsor'), [ALLO, ...[...new Set(emps.map(e => e.contractor || e.sponsor).filter(Boolean))].map(c => [c, c])])}
      ${sel('em-st', L('الحالة', 'Status'), [['on', L('نشط', 'Active')], ['off', L('سابق / غير نشط', 'Former / inactive')], ALLO], 'on')}
      <div><label>${L('بحث', 'Search')}</label><input type="search" id="em-q"></div></div><div id="em-g"></div>`;
  const hn = Object.fromEntries(hs.map(h => [h.id, h.name])), hourCost = e => e.emp_type === 'daily' ? nz(e.hour_rate || nz(e.day_rate) / 9) : wageOf(e) / HOURS_MONTH;
  const cols = [{ key: 'emp_no', label: L('الرقم', 'No.') }, { key: 'name', label: L('الاسم', 'Name'), f: e => `${esc(e.name)}${e.terminated_at ? ` <span class="pill out">${L('سابق', 'former')}</span>` : ''}` },
    ...(any ? [{ key: 'emp_type', label: L('الفئة', 'Category'), v: e => EMP_TYPE_S[e.emp_type || 'staff'] }] : []), { key: 'position', label: L('المسمى الوظيفي', 'Job title') }, { key: 'dept', label: L('القسم', 'Department') },
    { key: 'work_place', label: L('موقع العمل', 'Work location'), v: e => wpName(e.work_place), f: e => esc(wpName(e.work_place)) + (isRemote(e) && e.remote_country ? ` (${esc(e.remote_country)})` : '') + (e.shift === 'night' ? ' 🌙' : '') },
    ...(staff ? [{ key: 'iqama_expiry', label: L('انتهاء الإقامة', 'Iqama expiry'), f: e => expPill(e.iqama_expiry) }, { key: 'housing', label: L('المسكن', 'Housing'), v: e => hn[e.housing_id] || '' },
      { key: 'salary', label: L('الأجر الشهري', 'Monthly wage'), num: true, sum: true, v: e => wageOf(e) }] : type === 'monthly' ? [{ key: 'contractor', label: L('المقاول / الكفيل', 'Contractor / sponsor'), v: e => e.contractor || e.sponsor || '' },
      { key: 'start_date', label: L('من', 'From') }, { key: 'end_date', label: L('إلى', 'To') }, { key: 'salary', label: L('التكلفة الشهرية', 'Monthly cost'), num: true, sum: true }] : type === 'daily' ? [{ key: 'contractor', label: L('المقاول', 'Contractor') }, { key: 'day_rate', label: L('اليومية', 'Day rate'), num: true }, { key: 'hour_rate', label: L('الساعة', 'Hour rate'), num: true, v: e => nz(e.hour_rate || nz(e.day_rate) / 9) }]
      : [{ key: 'salary', label: L('الأجر الشهري', 'Monthly wage'), num: true, sum: true, v: e => e.emp_type === 'daily' ? 0 : wageOf(e) }, { key: 'day_rate', label: L('اليومية', 'Day rate'), num: true }]),
    ...(rc.length ? [{ key: 'remote', label: L('تعويض العمل عن بُعد', 'Remote compensation'), v: e => { const r = remotePay(e); return r ? `${money(r.sum)} ${r.cur}` : ''; } }] : []),
    { key: 'drives', label: L('سواقة', 'Driving'), v: e => e.drives ? L('نعم', 'Yes') : '', f: e => e.drives ? `🚗 ${expPill(e.licence_expiry) || ''}` : '' },
    { key: 'rate', label: L('تكلفة الساعة', 'Hourly cost'), num: true, v: hourCost, f: e => `<span class="num">${fmt(hourCost(e), 2)}</span>` }];
  const g = grid($('#em-g'), { cols, rows: [], onRow: e => editPerson(e, e.emp_type || 'staff') }); let cur = [];
  const val = id => $('#' + id)?.value || '';
  const filter = () => { const wp = val('em-wp'), h = val('em-hs'), q = val('em-q').trim().toLowerCase(), st = val('em-st'), dp = val('em-dp'), sh = val('em-sh'), ot = val('em-ot'), c = val('em-rc');
    cur = emps.filter(e => (!st || live(e) === (st === 'on')) && (!wp || e.work_place === wp) && (!dp || (e.dept || '').trim() === dp) && (!sh || (e.shift || '') === sh) && (!c || (isRemote(e) && e.remote_country === c)) && (!ot || (ot === 'yes' ? e.ot_eligible === true : ot === 'no' ? e.ot_eligible === false : e.ot_eligible == null))
      && (!h || (staff ? String(e.housing_id) === h : (e.contractor || e.sponsor) === h)) && (!q || [e.name, e.name_ar, e.emp_no, e.iqama_no, e.position, e.phone, e.contractor, e.personal_email].some(v => String(v || '').toLowerCase().includes(q)))); g.set(cur); };
  ['em-wp', 'em-hs', 'em-st', 'em-dp', 'em-sh', 'em-ot', 'em-rc'].forEach(id => { const x = $('#' + id); if (x) x.onchange = filter; }); $('#em-q').oninput = filter;
  $('#em-ty').onchange = e => pagePeople(e.target.value);
  $('#em-new').onclick = () => editPerson(null, any ? 'staff' : type);
  const A = k => e => nz(e.allowances?.[k]) || '', X = (label, x) => ({ key: label, label, x });
  const more = [X(L('الاسم بالعربي', 'Arabic name'), e => e.name_ar || ''), X(L('الجنسية', 'Nationality'), e => e.nationality || ''), X(L('رقم الإقامة', 'Iqama No.'), e => e.iqama_no || ''), X(L('رقم الجواز', 'Passport No.'), e => e.passport_no || ''), X(L('الجوال', 'Mobile'), e => e.phone || ''), X(L('البريد الشخصي', 'Personal e-mail'), e => e.personal_email || ''), X(L('العنوان الوطني', 'National address'), e => e.national_address || ''),
    X(L('تاريخ التعيين', 'Hire date'), e => startOf(e) || ''), X(L('الوردية', 'Work shift'), e => SHIFTS[e.shift] || ''), X(L('العمل الإضافي', 'Overtime'), otLabel), X(L('الراتب الأساسي', 'Basic salary'), e => nz(e.basic_salary) || ''), ...Object.entries(ALW).map(([k, t]) => X(L('بدل ', '') + t + L('', ' allowance'), A(k))),
    X(L('دولة العمل عن بُعد', 'Remote work country'), e => isRemote(e) ? e.remote_country || '' : ''), X(L('راتب العمل عن بُعد', 'Remote work salary'), e => isRemote(e) ? nz(e.remote_salary) || '' : ''), X(L('بدل العمل عن بُعد', 'Remote work allowance'), e => isRemote(e) ? nz(e.remote_allowance) || '' : ''), X(L('عملة العمل عن بُعد', 'Remote currency'), e => remotePay(e)?.cur || ''), X(L('الحالة', 'Status'), e => live(e) ? L('نشط', 'Active') : L('سابق / غير نشط', 'Former / inactive'))];
  $('#em-xl').onclick = () => exportXlsx(cur, cols.map(c => ({ ...c, x: c.v })).concat(more), T);
  filter();
}
var pageEmployees = () => pagePeople('staff');
async function editPerson(e, type) {
  type = e?.emp_type || type || 'staff'; const type0 = type;
  const hs = S._hs || await fetchAll(() => S.sb.from('housings').select('*')), v = k => esc(e?.[k] ?? ''), A = e?.allowances || {};
  if (!S._users) S._users = await fetchAll(() => S.sb.from('v_users').select('*')).catch(() => []);
  if (!S._empDepts) S._empDepts = [...new Set((await fetchAll(() => S.sb.from('employees').select('dept')).catch(() => [])).map(x => (x.dept || '').trim()).filter(Boolean))].sort();
  const depts = [...new Set([...Object.values(DEPTS), ...S._empDepts, ...(e?.dept ? [e.dept.trim()] : [])])].sort((a, b) => a.localeCompare(b, 'ar'));
  const F = (label, inner, cls = '') => `<div class="field ${cls}"><label>${label}</label>${inner}</div>`, inp = (id, k, x = '') => `<input id="${id}" value="${v(k)}" ${x}>`;
  const opts = (o, cur, blank) => (blank ? '<option value=""></option>' : '') + Object.entries(o).map(([k, t]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const sec = (ico, ar, en, body, id = '') => `<div ${id ? `id="${id}"` : ''}><h3 class="sec">${ico} ${L(ar, en)}</h3>${body}</div>`, G = s => `<div class="form-grid">${s}</div>`;
  const otv = e?.ot_eligible === true ? 'yes' : e?.ot_eligible === false ? 'no' : '';
  const m = modal({ wide: true, title: e ? `${e.name} — ${EMP_TYPE[type]}` : `${L('موظف جديد', 'New employee')} — ${EMP_TYPE[type]}`, body:
    sec('👤', 'البيانات الشخصية للموظف', 'Employee personal information', G(F(L('الاسم *', 'Name *'), inp('e-name', 'name'), 'span2') + F(L('الاسم بالعربي', 'Arabic name'), inp('e-nar', 'name_ar')) + F(L('الجنسية', 'Nationality'), inp('e-nat', 'nationality'))
      + F(L('رقم الجوال', 'Mobile number'), inp('e-ph', 'phone')) + F(L('البريد الإلكتروني الشخصي', 'Personal e-mail'), inp('e-em', 'personal_email', 'type="email" class="ltr"')) + F(L('رقم الإقامة', 'Iqama number'), inp('e-iq', 'iqama_no')) + F(L('تاريخ انتهاء الإقامة', 'Iqama expiry date'), inp('e-ie', 'iqama_expiry', 'type="date"'))
      + F(L('رقم جواز السفر', 'Passport number'), inp('e-pp', 'passport_no')) + F(L('العنوان الوطني بالكامل', 'National address, complete'), inp('e-na', 'national_address'), 'span2')))
    + sec('🪪', 'البيانات الوظيفية', 'Employment information', G(F(L('الفئة الوظيفية', 'Employment category'), `<select id="e-ty">${opts(EMP_TYPE, type)}</select>`) + F(L('الرقم الوظيفي (تلقائي)', 'Employee number (automatic)'), inp('e-no', 'emp_no', 'readonly placeholder="RF-…"')) + F(L('رقم البصمة', 'Fingerprint number'), inp('e-fp', 'fp_no'))
      + F(L('حساب البرنامج (إن وُجد)', 'App account (if any)'), `<select id="e-pr"><option value=""></option>${(S._users || []).map(u => `<option value="${u.id}" ${u.id === e?.profile_id ? 'selected' : ''}>${esc(u.full_name || u.id)}</option>`).join('')}</select>`)))
    + sec('🏢', 'بيانات القسم والمسمى الوظيفي', 'Department & job information', G(F(L('القسم', 'Department'), `<select id="e-dp"><option value=""></option>${depts.map(d => `<option ${d === (e?.dept || '').trim() ? 'selected' : ''}>${esc(d)}</option>`).join('')}<option value="+">➕ ${L('قسم آخر…', 'Another department…')}</option></select>`) + F(L('المسمى الوظيفي', 'Job title'), inp('e-pos', 'position'))))
    + sec('📍', 'موقع العمل والوردية', 'Work location & shift', G(F(L('موقع العمل', 'Work location'), `<select id="e-wp">${opts(Object.fromEntries(Object.keys(WORK_PLACES).map(k => [k, wpName(k)])), e ? e.work_place || '' : 'office', !!e && !e.work_place)}</select>`) + F(L('الوردية', 'Work shift'), `<select id="e-sh">${opts(SHIFTS, e ? e.shift || '' : 'day', !!e && !e.shift)}</select>`)
      + F(L('السكن', 'Housing'), `<select id="e-hs"><option value=""></option>${hs.map(h => `<option value="${h.id}" ${h.id === e?.housing_id ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select>`)) + `<p class="muted">${L('المكتب بيتحسب من 8:00 ص إلى 5:00 م أياً كانت الوردية المختارة.', 'The office is always counted 8:00 AM to 5:00 PM, whatever the shift.')}</p>`)
    + `<div id="e-pay"></div>`
    + sec('🌍', 'تعويضات العمل عن بُعد', 'Remote work compensation & allowances', G(F(L('دولة العمل عن بُعد *', 'Country of remote work *'), inp('e-rc', 'remote_country', 'list="dl-rc"') + datalist('dl-rc', COUNTRIES.map(c => L(c[0], c[1])))) + F(L('عنوان العمل عن بُعد (اختياري)', 'Remote work address (optional)'), inp('e-ra', 'remote_address'), 'span2')
      + F(L('راتب العمل عن بُعد', 'Remote work salary'), inp('e-rs', 'remote_salary', 'type="number" min="0"')) + F(L('بدل العمل عن بُعد', 'Remote work allowance'), inp('e-rl', 'remote_allowance', 'type="number" min="0"')) + F(L('العملة', 'Currency'), `<select id="e-ru">${CURR.concat(e?.remote_currency && !CURR.includes(e.remote_currency) ? [e.remote_currency] : []).map(c => `<option ${c === (e?.remote_currency || 'SAR') ? 'selected' : ''}>${c}</option>`).join('')}</select>`)
      + `<div class="field" id="e-rrb"><label>${L('سعر الصرف: 1 من العملة = كام ريال', 'Exchange rate: 1 unit = how many SAR')}</label>${inp('e-rr', 'remote_rate', 'type="number" min="0" step="any"')}</div>` + F(L('طريقة الصرف *', 'How it is paid *'), `<select id="e-rm">${opts({ added: L('فوق الراتب الأساسي والبدلات', 'On top of the basic salary and allowances'), instead: L('بدل الراتب الأساسي والبدلات', 'Instead of the basic salary and allowances') }, e?.remote_mode, true)}</select>`)
      + F(L('ملاحظات', 'Notes'), inp('e-rn', 'remote_note'), 'span2')) + `<p class="muted" id="e-rt"></p>`, 'e-rem')
    + sec('⏱', 'استحقاق العمل الإضافي', 'Overtime eligibility', G(F(L('الاستحقاق', 'Eligibility'), `<select id="e-oe"><option value="">${L('حسب القاعدة العامة', 'By the general rule')}</option><option value="yes" ${otv === 'yes' ? 'selected' : ''}>${L('يستحق العمل الإضافي', 'Eligible for overtime')}</option><option value="no" ${otv === 'no' ? 'selected' : ''}>${L('لا يستحق العمل الإضافي', 'Not eligible for overtime')}</option></select>`)
      + `<div class="field" data-otx><label>${L('طريقة الحساب', 'Calculation method')}</label><select id="e-om">${opts(OT_METHODS, e?.ot_method || 'fixed')}</select></div><div class="field" data-otx id="e-orb"><label id="e-orl"></label>${inp('e-or', 'ot_rate', 'type="number" min="0" step="any"')}</div><div class="field span2" data-otx><label>${L('ملاحظات (اختياري)', 'Notes (optional)')}</label>${inp('e-on', 'ot_note')}</div>`
      + F('&nbsp;', `<label class="chk"><input type="checkbox" id="e-eng" ${e?.is_engineer ? 'checked' : ''}> ${L('مهندس', 'Engineer')}</label>`)) + `<p class="muted">${L('القاعدة العامة: المصنع والموقع 10 ريال للساعة، والمكتب والمهندسين من غير عمل إضافي. التغيير بيتحسب على شيت البصمة اللي يترفع بعده.', 'General rule: factory and site 10 SAR per hour; office staff and engineers none. A change applies to attendance sheets uploaded after it.')}</p>`)
    + sec('🚗', 'بيانات النقل والمركبات', 'Transportation & vehicle information', G(F('&nbsp;', `<label class="chk"><input type="checkbox" id="e-dr" ${e?.drives ? 'checked' : ''}> ${L('لديه رخصة قيادة', 'Has a driving licence')}</label>`) + `<div class="field" data-drv><label>${L('رقم الرخصة', 'Licence number')}</label>${inp('e-ln', 'licence_no')}</div><div class="field" data-drv><label>${L('نوع الرخصة', 'Licence type')}</label>${inp('e-lt', 'licence_type', 'list="dl-lt"')}${datalist('dl-lt', LIC_TYPES)}</div><div class="field" data-drv><label>${L('تاريخ انتهاء الرخصة', 'Licence expiry date')}</label>${inp('e-le', 'licence_expiry', 'type="date"')}</div>`))
    + sec('📎', 'مستندات الموظف', 'Employee documents', G(EMP_DOCS.map(([k, t]) => `<div class="field" data-doc="${k}"><label>${t}</label><input type="file" data-up="${k}" accept=".pdf,image/*${k === 'emp_other' ? ',.doc,.docx,.xls,.xlsx' : k === 'contract' || k === 'offer' ? ',.doc,.docx,.rtf,.odt' : ''}" ${k === 'emp_other' ? 'multiple' : ''}><div data-have="${k}"></div></div>`).join('')) + `<p class="muted">${L('الملف الجديد بيبقى هو الحالي، والقديم بيفضل محفوظ تحته.', 'A new file becomes the current one; the older one stays below it.')}</p>`)
    + sec('📝', 'بيانات إضافية', 'Additional information', G(F(L('ملاحظات', 'Notes'), inp('e-n', 'notes'), 'span2')))
    + `<div id="e-law"></div>${e ? `<details id="e-log"><summary class="link">🕓 ${L('سجل التغييرات', 'Change history')}</summary><div></div></details>` : ''}`,
    foot: `${e && !e.terminated_at ? `<button class="btn red" id="e-term">⛔ ${L('إنهاء الخدمة', 'End of service')}</button>` : ''}${e?.terminated_at && isCEO() ? `<button class="btn ghost" id="e-back">↺ ${L('إرجاع', 'Restore')}</button>` : ''}
      ${type === 'staff' && e ? `<button class="btn ghost" id="e-ai">✨ ${L('اقرأ العقد / عرض العمل', 'Read contract / job offer')}</button>` : ''}<button class="btn green" id="e-ok">${L('حفظ', 'Save')}</button>` });
  const q = s => $(s, m.el), show = (x, on) => { if (x) x.style.display = on ? '' : 'none'; };
  const now = () => { const al = {}; $$('[data-al]', m.el).forEach(x => { if (x.value !== '') al[x.dataset.al] = nz(x.value); });   // the pay as it stands in the form
    return { emp_type: type, basic_salary: nz(q('#e-bs')?.value) || null, allowances: al, salary: type === 'monthly' ? nz(q('#e-sal')?.value) : 0, work_place: q('#e-wp').value, remote_salary: q('#e-rs').value, remote_allowance: q('#e-rl').value, remote_currency: q('#e-ru').value, remote_rate: q('#e-rr').value, remote_mode: q('#e-rm').value }; };
  const tot = () => { const n = now(), t2 = q('#e-tot'), r = remotePay(n), base = type === 'staff' ? nz(n.basic_salary) + alwSum(n) : wageOf(n); if (t2) t2.value = money(base);
    show(q('#e-rem'), isRemote(n)); show(q('#e-rrb'), n.remote_currency !== 'SAR');
    q('#e-rt').innerHTML = !r ? '' : `${L('الراتب الأساسي والبدلات', 'Basic salary and allowances')}: <b class="num">${money(base)}</b> SAR — ${L('تعويض العمل عن بُعد', 'Remote compensation')}: <b class="num">${money(r.sum)}</b> ${esc(r.cur)}${r.cur !== 'SAR' && r.sar != null ? ` = <b class="num">${money(r.sar)}</b> SAR` : ''}<br>`
      + (r.sar == null ? `<span class="neg">${L('اكتب سعر الصرف. من غيره المبلغ ده مش بيدخل في الإجمالي ولا في مسير الرواتب.', 'Enter the exchange rate. Without it this amount is left out of the total and the payroll.')}</span>` : !n.remote_mode ? `<span class="neg">${L('اختار طريقة الصرف', 'Choose how it is paid')}</span>` : `${L('إجمالي التعويض الشهري', 'Total monthly compensation')}: <b class="num">${money((r.instead ? 0 : base) + r.sar)}</b> SAR`); };
  const ot = () => { const on = q('#e-oe').value === 'yes', k = q('#e-om').value; $$('[data-otx]', m.el).forEach(x => show(x, on)); show(q('#e-orb'), on && k !== 'law'); q('#e-orl').textContent = k === 'multi' ? L('المضاعف (مثال: 1.5)', 'Multiple (for example 1.5)') : L('سعر الساعة بالريال', 'Rate per hour in SAR'); };
  const drv = () => { $$('[data-drv]', m.el).forEach(x => show(x, q('#e-dr').checked)); show(q('[data-doc="license"]'), q('#e-dr').checked); };
  const payBox = t => { q('#e-pay').innerHTML = t === 'staff' ? `<h3 class="sec">💵 ${L('الراتب والتعويضات', 'Salary & compensation')}${e?.contract_status === 'manual_needed' ? ` <span class="pill out">${L('ادخلها يدوي — العقد مش مقروء', 'enter manually — contract not readable')}</span>` : ''}</h3><div class="form-grid">
      <div class="field"><label>${L('تاريخ التعيين', 'Hire date')}</label><input type="date" id="e-hd" value="${v('hire_date')}"></div><div class="field"><label>${L('الراتب الأساسي', 'Basic salary')}</label><input type="number" id="e-bs" value="${esc(e?.basic_salary ?? e?.salary ?? '')}"></div>
      ${Object.entries(ALW).map(([k, t2]) => `<div class="field"><label>${L('بدل', '')} ${t2} ${L('', 'allowance')}</label><input type="number" data-al="${k}" value="${esc(A[k] ?? '')}"></div>`).join('')}
      <div class="field"><label>${L('رصيد الإجازات الافتتاحي (بالأيام)', 'Opening leave balance (days)')}</label><input type="number" id="e-lo" value="${esc(e?.leave_opening ?? 0)}"></div>
      <div class="field"><label>${L('إجمالي الراتب والبدلات الشهري', 'Monthly salary and allowances')}</label><input id="e-tot" disabled></div></div>${e?.contract_terms ? `<p class="muted">${L('من العقد', 'From the contract')}: ${esc(JSON.stringify(e.contract_terms))}</p>` : ''}`
    : t === 'monthly' ? `<h3 class="sec">💵 ${L('الراتب والتعويضات', 'Salary & compensation')}</h3><div class="form-grid"><div class="field"><label>${L('التكلفة الشهرية', 'Monthly cost')}</label><input type="number" id="e-sal" value="${v('salary')}"></div>
      <div class="field"><label>${L('الكفيل / المقاول', 'Sponsor / contractor')}</label><input id="e-ctr" value="${esc(e?.contractor || e?.sponsor || '')}"></div><div class="field"><label>${L('بداية العقد', 'Contract start')}</label><input type="date" id="e-sd" value="${v('start_date')}"></div><div class="field"><label>${L('نهاية العقد', 'Contract end')}</label><input type="date" id="e-ed" value="${v('end_date')}"></div></div>
      <p class="muted">${L('تكلفة الساعة = الشهري ÷', 'Hourly cost = monthly ÷')} ${HOURS_MONTH} ${L('ساعة', 'hours')}</p>`
    : `<h3 class="sec">💵 ${L('الأجر اليومي', 'Daily wage')}</h3><div class="form-grid"><div class="field"><label>${L('اليومية SAR', 'Day rate SAR')}</label><input type="number" id="e-dy" value="${v('day_rate')}"></div><div class="field"><label>${L('الساعة SAR (اختياري)', 'Hour rate SAR (optional)')}</label><input type="number" id="e-hr" value="${v('hour_rate')}"></div>
      <div class="field"><label>${L('المقاول', 'Contractor')}</label><input id="e-ctr" value="${v('contractor')}"></div><div class="field"><label>${L('تاريخ البداية', 'Start date')}</label><input type="date" id="e-sd" value="${v('start_date')}"></div></div>`;
    $$('#e-pay input', m.el).forEach(x => x.addEventListener('input', tot)); ['contract', 'offer'].forEach(k => show(q(`[data-doc="${k}"]`), t !== 'daily')); tot(); };
  payBox(type); ot(); drv(); q('#e-ty').onchange = ev => { type = ev.target.value; payBox(type); };
  q('#e-wp').onchange = tot; q('#e-ru').onchange = tot; q('#e-rm').onchange = tot; ['#e-rs', '#e-rl', '#e-rr'].forEach(s => q(s).addEventListener('input', tot)); q('#e-oe').onchange = ot; q('#e-om').onchange = ot; q('#e-dr').onchange = drv;
  q('#e-dp').onchange = async ev => { const s = ev.target; if (s.value !== '+') return; const n = (await prompt2(L('اسم القسم', 'Department name'), '') || '').trim(); if (!n) { s.value = ''; return; } if (![...s.options].some(o => o.value === n)) s.insertAdjacentHTML('afterbegin', `<option>${esc(n)}</option>`); s.value = n; };
  if (e) { fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', 'HR').eq('job_id', e.id)).then(fs => { fs = fs.filter(f => !f.ref_table).sort((a, b) => b.id - a.id); const known = EMP_DOCS.map(d => d[0]);
      EMP_DOCS.forEach(([k]) => { const l = fs.filter(f => f.kind === k || (k === 'emp_other' && !known.includes(f.kind))), box = q(`[data-have="${k}"]`); if (!box || !l.length) return;
        box.innerHTML = l.map((f, i) => `<div class="${i && k !== 'emp_other' ? 'muted' : ''}">📎 <span class="link ltr" data-pf="${i}">${esc(f.name)}</span>${drvA(fileRef(f))} <span class="muted">${esc(String(f.created_at || '').slice(0, 10))} ${esc(f.uploaded_by_name || '')}${i && k !== 'emp_other' ? ' — ' + L('نسخة قديمة', 'older copy') : ''}</span></div>`).join(''); wireFiles(box, l); if (k === 'license') show(q('[data-doc="license"]'), true); }); }).catch(() => {});
    if (type0 === 'staff' && startOf(e)) { const lv = await fetchAll(() => S.sb.from('emp_leaves').select('days,kind').eq('employee_id', e.id)).catch(() => []); const li = leaveInfo(e, lv.filter(x => x.kind === 'annual').reduce((a, x) => a + nz(x.days), 0)), eo = eosCalc(e, today(), 'termination');
      q('#e-law').innerHTML = `<h3 class="sec">⚖ ${L('نظام العمل', 'Labour law')}</h3><div class="kpis"><div class="kpi"><div class="v num">${fmt(eo.years, 2)}</div><div class="l">${L('سنوات الخدمة', 'Years of service')}</div></div>
        <div class="kpi"><div class="v num">${money(eo.full)}</div><div class="l">${L('مكافأة نهاية الخدمة (كاملة)', 'End-of-service award (full)')}</div></div><div class="kpi"><div class="v num">${money(eosCalc(e, today(), 'resign').amount)}</div><div class="l">${L('لو استقال النهارده', 'If he resigns today')}</div></div>
        <div class="kpi"><div class="v num">${fmt(li.balance, 1)}</div><div class="l">${L('رصيد الإجازة (يوم)', 'Leave balance (days)')} — ${li.rate}/${L('سنة', 'yr')}</div></div></div>`; }
    q('#e-log').ontoggle = async () => { const box = q('#e-log > div'); if (!q('#e-log').open || box.innerHTML) return; box.innerHTML = '…';
      try { box.innerHTML = empLogHtml(await fetchAll(() => S.sb.from('emp_log').select('*').eq('employee_id', e.id).order('id', { ascending: false })), hs); } catch (x) { box.textContent = errText(x); } }; }
  const g = id => { const x = $('#' + id, m.el); return x ? (x.value.trim() || null) : undefined; }, num = id => { const x = g(id); return x == null ? null : Number(x); };
  $('#e-ok', m.el).onclick = async () => {
    const row = { emp_type: type, emp_no: g('e-no'), name: g('e-name'), name_ar: g('e-nar'), nationality: g('e-nat'), position: g('e-pos'), fp_no: g('e-fp'), work_place: g('e-wp'), shift: g('e-sh'), is_engineer: $('#e-eng', m.el).checked, dept: g('e-dp') === '+' ? null : g('e-dp'), phone: g('e-ph'),
      iqama_no: g('e-iq'), iqama_expiry: g('e-ie'), passport_no: g('e-pp'), housing_id: g('e-hs') ? Number(g('e-hs')) : null, profile_id: g('e-pr'), notes: g('e-n'), personal_email: g('e-em'), national_address: g('e-na'),
      drives: $('#e-dr', m.el).checked, licence_no: g('e-ln'), licence_type: g('e-lt'), licence_expiry: g('e-le') };
    const oe = g('e-oe'); Object.assign(row, { ot_eligible: oe ? oe === 'yes' : null }); if (oe === 'yes') Object.assign(row, { ot_method: g('e-om'), ot_rate: g('e-om') === 'law' ? null : num('e-or'), ot_note: g('e-on') });
    if (isRemote(row)) Object.assign(row, { remote_country: g('e-rc'), remote_address: g('e-ra'), remote_salary: num('e-rs'), remote_allowance: num('e-rl'), remote_currency: g('e-ru'), remote_rate: g('e-ru') === 'SAR' ? null : num('e-rr'), remote_mode: g('e-rm'), remote_note: g('e-rn') });
    if (type === 'staff') { const al = {}; $$('[data-al]', m.el).forEach(x => { if (x.value !== '') al[x.dataset.al] = nz(x.value); }); Object.assign(row, { hire_date: g('e-hd'), basic_salary: Number(g('e-bs')) || null, allowances: al, leave_opening: nz(g('e-lo')) });
      row.salary = nz(row.basic_salary) + Object.values(al).reduce((a, x) => a + x, 0) || null; if (row.basic_salary && e?.contract_status === 'manual_needed') row.contract_status = 'manual'; }
    if (type === 'monthly') Object.assign(row, { salary: Number(g('e-sal')) || null, contractor: g('e-ctr'), sponsor: g('e-ctr'), start_date: g('e-sd'), end_date: g('e-ed') });
    if (type === 'daily') Object.assign(row, { day_rate: Number(g('e-dy')) || null, hour_rate: Number(g('e-hr')) || null, contractor: g('e-ctr'), start_date: g('e-sd') });
    const bad = (id, msg) => { toast(msg, true); $('#' + id, m.el)?.focus(); };
    if (!row.name) return bad('e-name', L('الاسم مطلوب', 'Name required'));
    if (row.personal_email && !isEmail(row.personal_email)) return bad('e-em', L('البريد الإلكتروني مكتوب غلط', 'The e-mail address is not valid'));
    if (isRemote(row) && !row.remote_country) return bad('e-rc', L('اكتب دولة العمل عن بُعد', 'Enter the country of remote work'));
    if (remotePay(row) && !row.remote_mode) return bad('e-rm', L('اختار تعويض العمل عن بُعد بيتصرف إزاي', 'Choose how the remote compensation is paid'));
    if (oe === 'yes' && row.ot_method !== 'law' && !(row.ot_rate > 0)) return bad('e-or', L('اكتب سعر العمل الإضافي', 'Enter the overtime rate'));
    if (row.drives && (!row.licence_no || !row.licence_expiry)) return bad('e-ln', L('اكتب رقم الرخصة وتاريخ انتهائها', 'Enter the licence number and expiry'));
    if (!e) row.active = true;
    try { const { data, error } = e ? await S.sb.from('employees').update(row).eq('id', e.id).select().single() : await S.sb.from('employees').insert(row).select().single(); if (error) throw error;
      e = data; let hasDoc = false; S._empDepts = null; S._pplAll = null;
      for (const x of $$('[data-up]', m.el)) { const fs = [...x.files]; if (!fs.length) continue; await attachFiles('HR', 'hr', fs, { job_id: data.id, kind: x.dataset.up }); x.value = ''; if (['contract', 'offer'].includes(x.dataset.up)) hasDoc = true; }
      m.close(); toast(L('تم الحفظ', 'Saved'));
      if (type === 'staff' && hasDoc) await readHrContract(data); go(S.page);
    } catch (x) { fail(x); } };
  if ($('#e-ai', m.el)) $('#e-ai', m.el).onclick = async () => { m.close(); await readHrContract(e); go(S.page); };
  if ($('#e-term', m.el)) $('#e-term', m.el).onclick = () => { m.close(); terminatePerson(e); };
  if ($('#e-back', m.el)) $('#e-back', m.el).onclick = async () => { await S.sb.from('employees').update({ active: true, terminated_at: null, term_kind: null, term_reason: null }).eq('id', e.id); m.close(); S._pplAll = null; go(S.page); };
}
// who changed what in the employee record (written by the server, read by HR and the CEO only)
const EMP_F = { emp_type: L('الفئة', 'Category'), name: L('الاسم', 'Name'), name_ar: L('الاسم بالعربي', 'Arabic name'), nationality: L('الجنسية', 'Nationality'), position: L('المسمى الوظيفي', 'Job title'), work_place: L('موقع العمل', 'Work location'), dept: L('القسم', 'Department'), phone: L('الجوال', 'Mobile'), hire_date: L('التعيين', 'Hire date'), iqama_no: L('رقم الإقامة', 'Iqama No.'), iqama_expiry: L('انتهاء الإقامة', 'Iqama expiry'), passport_no: L('رقم الجواز', 'Passport No.'),
  salary: L('إجمالي الراتب', 'Total salary'), basic_salary: L('الراتب الأساسي', 'Basic salary'), allowances: L('البدلات', 'Allowances'), housing_id: L('السكن', 'Housing'), profile_id: L('حساب البرنامج', 'App account'), active: L('نشط', 'Active'), notes: L('ملاحظات', 'Notes'), day_rate: L('اليومية', 'Day rate'), hour_rate: L('سعر الساعة', 'Hour rate'), contractor: L('المقاول', 'Contractor'), sponsor: L('الكفيل', 'Sponsor'), start_date: L('البداية', 'Start'), end_date: L('النهاية', 'End'), drives: L('رخصة قيادة', 'Drives'), licence_no: L('رقم الرخصة', 'Licence No.'), licence_type: L('نوع الرخصة', 'Licence type'), licence_expiry: L('انتهاء الرخصة', 'Licence expiry'),
  shift: L('الوردية', 'Shift'), is_engineer: L('مهندس', 'Engineer'), contract_terms: L('شروط العقد', 'Contract terms'), leave_opening: L('رصيد الإجازات الافتتاحي', 'Opening leave'), terminated_at: L('انتهاء الخدمة', 'End of service'), term_kind: L('سبب الانتهاء', 'Reason'), term_reason: L('تفاصيل الانتهاء', 'Reason details'), contract_status: L('حالة قراءة العقد', 'Contract reading'), fp_no: L('رقم البصمة', 'Fingerprint No.'), personal_email: L('البريد الشخصي', 'Personal e-mail'), national_address: L('العنوان الوطني', 'National address'),
  remote_country: L('دولة العمل عن بُعد', 'Remote country'), remote_address: L('عنوان العمل عن بُعد', 'Remote address'), remote_salary: L('راتب العمل عن بُعد', 'Remote salary'), remote_allowance: L('بدل العمل عن بُعد', 'Remote allowance'), remote_currency: L('العملة', 'Currency'), remote_rate: L('سعر الصرف', 'Exchange rate'), remote_mode: L('طريقة الصرف', 'How paid'), remote_note: L('ملاحظات العمل عن بُعد', 'Remote notes'), ot_eligible: L('استحقاق العمل الإضافي', 'Overtime eligibility'), ot_method: L('حساب العمل الإضافي', 'Overtime method'), ot_rate: L('سعر العمل الإضافي', 'Overtime rate'), ot_note: L('ملاحظات العمل الإضافي', 'Overtime notes') };
function empLogHtml(rows, hs = []) {
  const val = (k, x) => x == null || x === '' ? '—' : k === 'allowances' ? Object.entries(x).map(([a, n]) => `${ALW[a] || a} ${money(n)}`).join('، ') || '—' : k === 'emp_type' ? EMP_TYPE_S[x] || x : k === 'work_place' ? wpName(x) : k === 'shift' ? SHIFTS[x] || x : k === 'term_kind' ? TERM[x] || x : k === 'housing_id' ? hs.find(h => h.id === x)?.name || x : k === 'ot_method' ? OT_METHODS[x] || x : k === 'remote_mode' ? (x === 'instead' ? L('بدل الراتب', 'Instead of the salary') : L('فوق الراتب', 'On top of the salary'))
    : k === 'profile_id' ? (S._users || []).find(u => u.id === x)?.full_name || x : typeof x === 'boolean' ? (x ? L('نعم', 'Yes') : L('لا', 'No')) : typeof x === 'object' ? JSON.stringify(x) : String(x);
  if (!rows.length) return `<div class="muted">${L('السجل بيبدأ من أول تعديل بعد التحديث ده.', 'The history starts with the first change after this update.')}</div>`;
  return `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الوقت', 'Time')}</th><th>${L('مين', 'Who')}</th><th>${L('البيان', 'Field')}</th><th>${L('قبل', 'Before')}</th><th>${L('بعد', 'After')}</th></tr></thead><tbody>${rows.map(r => { const cs = Object.entries(r.changes || {}).filter(([k, [a, b]]) => val(k, a) !== val(k, b)), w = `<td class="num" rowspan="${cs.length || 1}">${esc(new Date(r.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }))}</td><td rowspan="${cs.length || 1}">${esc(r.by_name || '')}</td>`;
    return cs.length ? cs.map(([k, [a, b]], i) => `<tr>${i ? '' : w}<td>${esc(EMP_F[k] || k)}</td><td>${esc(val(k, a))}</td><td>${esc(val(k, b))}</td></tr>`).join('') : `<tr>${w}<td colspan="3">${r.action === 'insert' ? L('الموظف اتضاف', 'Employee added') : r.action === 'delete' ? L('الموظف اتمسح', 'Employee deleted') : '—'}</td></tr>`; }).join('')}</tbody></table></div>`;
}
async function readHrContract(e) {
  const fs = (await fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', 'HR').eq('job_id', e.id)).catch(() => [])).filter(f => ['contract', 'offer'].includes(f.kind));
  if (!fs.length) return toast(L('ارفع العقد أو الجوب أوفر الأول', 'Upload the contract or job offer first'), true);
  toast(L('RAFCO AI بيقرا العقد…', 'RAFCO AI is reading the contract…'));
  try { const items = []; for (const f of fs.slice(0, 3)) items.push(await getBlob(fileRef(f)));
    const x = await aiRead('hr_contract', items, e.name);
    if (!x.found || !(x.basic_salary || x.total_salary)) throw new Error(x.notes || 'not found');
    const al = {}; Object.entries(x.allowances || {}).forEach(([k, v]) => { if (v) al[k] = nz(v); });
    const patch = { basic_salary: x.basic_salary || null, allowances: al, salary: (nz(x.basic_salary) + Object.values(al).reduce((a, v) => a + v, 0)) || x.total_salary || null,
      contract_terms: { annual_leave_days: x.annual_leave_days || null, eos: x.eos || null, allowances_note: x.allowances_note || null, notes: x.notes || null }, contract_status: 'read' };
    if (x.start_date && !e.hire_date) patch.hire_date = x.start_date; if (x.position && !e.position) patch.position = x.position;
    const was = wageOf(e), other = !isCEO() && was && (alwSum(e) || Math.abs(nz(patch.salary) - was) > 0.005); if (other) ['basic_salary', 'allowances', 'salary'].forEach(k => delete patch[k]);   // a pay that is already set changes by a raise request only
    const { error } = await S.sb.from('employees').update(patch).eq('id', e.id); if (error) throw error;
    toast(other ? `${L('اتقرا العقد. المرتب المتسجل ما اتغيرش، والعقد فيه', 'Contract read. The recorded pay was not changed; the contract says')} ${money(nz(x.basic_salary) + Object.values(al).reduce((a, v) => a + v, 0) || x.total_salary)} SAR. ${L('لو مختلف ابعت طلب زيادة.', 'If it differs, send a raise request.')}` : L('اتقرا العقد واتملت البدلات ✔ — راجعها', 'Contract read and allowances filled ✔ — please review'));
  } catch (err) { await S.sb.from('employees').update({ contract_status: 'manual_needed' }).eq('id', e.id);
    await notify('hr', `📄 ${e.name}: ${L('مقدرتش أقرا العقد / الجوب أوفر — ادخل الراتب والبدلات يدوي', 'could not read the contract / job offer — enter salary and allowances manually')}`, { kind: 'hr' }); toast(L('مقدرتش أقرا العقد — ادخل البدلات يدوي', 'Could not read the contract — enter the allowances manually'), true); }
}
async function terminatePerson(e) {
  const [cus, dues, pr] = await Promise.all([fetchAll(() => S.sb.from('custody_items').select('id,name').eq('active', true).eq('employee_id', e.id)).catch(() => []),
    fetchAll(() => S.sb.from('labour_dues').select('id,status,lines').in('status', ['requested', 'acc_ok', 'approved'])).catch(() => []), fetchAll(() => S.sb.from('payroll_lines').select('id,payroll_id').eq('employee_id', e.id)).catch(() => [])]);
  const myDues = dues.filter(d => (d.lines || []).some(l => l.employee_id === e.id));
  const warn = [cus.length ? `🧰 ${cus.length} ${L('عهدة لسه معاه', 'custody items still with him')}: ${cus.map(c => c.name).join('، ')}` : '', e.housing_id ? `🏠 ${L('لسه مسجل في سكن', 'still registered in a housing')}` : '', myDues.length ? `💵 ${L('مستحقات يومية لسه ما اتصرفتش', 'daily dues not paid yet')}` : '', e.profile_id ? `👤 ${L('عنده حساب على البرنامج — الـ CEO لازم يوقفه', 'has an app account — the CEO must deactivate it')}` : ''].filter(Boolean);
  const m = modal({ title: `⛔ ${L('إنهاء', 'Terminate')} — ${e.name}`, body: `${warn.length ? `<div class="msg err">${warn.map(esc).join('<br>')}</div>` : ''}<div class="form-grid">
      <div class="field"><label>${L('النوع', 'Kind')}</label><select id="t-k">${Object.entries(TERM).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="t-d" value="${today()}"></div>
      <div class="field span2"><label>${L('السبب', 'Reason')} *</label><input id="t-r"></div></div><div id="t-eos"></div>`, foot: `<button class="btn red" id="t-ok">⛔ ${L('إنهاء نهائي', 'Terminate for good')}</button>` });
  const show = () => { if ((e.emp_type || 'staff') !== 'staff' || !startOf(e)) return; const x = eosCalc(e, $('#t-d', m.el).value, $('#t-k', m.el).value);
    $('#t-eos', m.el).innerHTML = `<p>⚖ ${L('مكافأة نهاية الخدمة', 'End-of-service award')}: <b class="num">${money(x.amount)}</b> SAR — ${fmt(x.years, 2)} ${L('سنة', 'yrs')} × ${L('أجر', 'wage')} ${money(x.wage)} — ${L('نسبة', 'factor')} ${fmt(x.factor * 100, 0)}%${$('#t-k', m.el).value === 'transfer' ? `<br><span class="muted">${L('ده لو النقل بعد انتهاء العقد. لو محسوب استقالة', 'This is for a transfer at the end of the contract. Counted as a resignation')}: <b class="num">${money(eosCalc(e, $('#t-d', m.el).value, 'resign').amount)}</b> SAR</span>` : ''}${e.contract_terms?.eos ? `<br><span class="muted">${L('العقد', 'Contract')}: ${esc(e.contract_terms.eos)}</span>` : ''}</p>`; };
  $('#t-k', m.el).onchange = show; $('#t-d', m.el).onchange = show; show();
  $('#t-ok', m.el).onclick = async () => { const r = $('#t-r', m.el).value.trim(); if (!r) return toast(L('اكتب السبب', 'Write the reason'), true);
    if (warn.length && !(await confirmBox(L('في حاجات مفتوحة على الشخص ده — تنهيه برضه؟', 'There are open items on this person — terminate anyway?')))) return;
    const { error } = await S.sb.from('employees').update({ active: false, terminated_at: $('#t-d', m.el).value, term_kind: $('#t-k', m.el).value, term_reason: r }).eq('id', e.id); if (error) return fail(error);
    if (cus.length) await notify('storekeeper', `⛔ ${e.name} ${L('اتعمله إنهاء — عنده عهدة لازم ترجع', 'was terminated — his custody must be returned')}: ${cus.map(c => c.name).join('، ')}`, { kind: 'custody' });
    if (e.profile_id) await notify('ceo', `⛔ ${e.name} ${L('اتعمله إنهاء في HR — اوقف حسابه على البرنامج', 'was terminated in HR — deactivate his app account')}`, { kind: 'hr' });
    m.close(); S._pplAll = null; toast(L('اتنهى واتشال من كل القوايم', 'Terminated and removed from all pickers')); go(S.page); };
}
async function pageLeaveEos() {
  const [emps, lv] = await Promise.all([fetchAll(() => S.sb.from('employees').select('*').eq('emp_type', 'staff').eq('active', true).order('name')), fetchAll(() => S.sb.from('emp_leaves').select('*').order('from_date', { ascending: false })).catch(() => [])]);
  const taken = id => lv.filter(x => x.employee_id === id && x.kind === 'annual').reduce((a, x) => a + nz(x.days), 0);
  const rows = emps.map(e => { const li = leaveInfo(e, taken(e.id)), eo = eosCalc(e, today(), 'termination'), rs = eosCalc(e, today(), 'resign'); return { ...e, years: eo.years, wage: eo.wage, eos: eo.full, eosr: rs.amount, lbal: li.balance, lrate: li.rate, lval: li.balance * wageOf(e) / 30 }; });
  $('#page').innerHTML = `<div class="page-head"><h1>⚖ ${L('الإجازات ونهاية الخدمة', 'Leave & end of service')}</h1><div class="grow"></div><button class="btn green" id="lv-new">+ ${L('تسجيل إجازة', 'Record leave')}</button><button class="btn ghost" id="lv-xl">${L('تصدير Excel', 'Export Excel')}</button></div>
    <p class="muted">${L('نظام العمل السعودي: المكافأة نص شهر عن كل سنة من أول 5 سنين وشهر كامل عن كل سنة بعدها (على الأجر الفعلي = الأساسي + البدلات). الاستقالة: أقل من سنتين مفيش، 2–5 الثلث، 5–10 الثلثين، 10+ كاملة. الإنهاء من الشركة كاملة. الإجازة 21 يوم، 30 بعد 5 سنين — والعقد بيكسب لو أحسن.', 'Saudi labour law: half a month per year for the first 5 years then a full month per year (on the actual wage = basic + allowances). Resignation: under 2 years nothing, 2–5 one third, 5–10 two thirds, 10+ full. Termination by the company: full. Annual leave 21 days, 30 after 5 years — the contract wins if better.')}</p>
    <div class="kpis"><div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.eos, 0))}</div><div class="l">${L('التزام نهاية الخدمة المتراكم', 'Accrued EOS liability')}</div></div>
      <div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + Math.max(0, r.lval), 0))}</div><div class="l">${L('قيمة أرصدة الإجازات', 'Leave balance value')}</div></div><div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.eos / Math.max(1, r.years * 12), 0))}</div><div class="l">${L('مخصص شهري تقريبي', 'Approx. monthly provision')}</div></div></div><div id="lv-g"></div>
    <h3 class="sec">${L('الإجازات المسجلة', 'Recorded leaves')}</h3><div id="lv-l"></div>`;
  const cols = [{ key: 'name', label: L('الاسم', 'Name') }, { key: 'hire_date', label: L('التعيين', 'Hired') }, { key: 'years', label: L('سنين', 'Years'), num: true, f: r => `<span class="num">${fmt(r.years, 2)}</span>` }, { key: 'wage', label: L('الأجر الفعلي', 'Actual wage'), num: true },
    { key: 'eos', label: L('المكافأة (إنهاء)', 'EOS (termination)'), num: true, sum: true }, { key: 'eosr', label: L('المكافأة (استقالة)', 'EOS (resignation)'), num: true, sum: true }, { key: 'lrate', label: L('إجازة/سنة', 'Leave/yr'), num: true },
    { key: 'lbal', label: L('رصيد الإجازة', 'Leave balance'), num: true, f: r => `<span class="num ${r.lbal < 0 ? 'neg' : ''}">${fmt(r.lbal, 1)}</span>` }, { key: 'lval', label: L('قيمة الرصيد', 'Balance value'), num: true, sum: true }];
  grid($('#lv-g'), { rows, footer: true, onRow: e => editPerson(e, 'staff'), cols });
  const en = Object.fromEntries(emps.map(e => [e.id, e.name]));
  grid($('#lv-l'), { rows: lv, footer: false, cols: [{ key: 'employee_id', label: L('الاسم', 'Name'), f: x => esc(en[x.employee_id] || '') }, { key: 'kind', label: L('النوع', 'Kind') }, { key: 'from_date', label: L('من', 'From') }, { key: 'to_date', label: L('إلى', 'To') }, { key: 'days', label: L('أيام', 'Days'), num: true }, { key: 'note', label: L('ملاحظة', 'Note') }] });
  $('#lv-xl').onclick = () => exportXlsx(rows, cols, 'EOS_Leave');
  $('#lv-new').onclick = async () => { const ppl = await peopleList(); const m = modal({ title: L('تسجيل إجازة', 'Record leave'), body: `<div class="form-grid"><div class="field span2"><label>${L('الموظف', 'Employee')}</label><select id="l-e">${personOptions(ppl, '', { filter: p => p.emp_type === 'staff' || !p.emp_type })}</select></div>
      <div class="field"><label>${L('النوع', 'Kind')}</label><select id="l-k"><option value="annual">${L('سنوية', 'Annual')}</option><option value="sick">${L('مرضية', 'Sick')}</option><option value="unpaid">${L('بدون أجر', 'Unpaid')}</option><option value="other">${L('أخرى', 'Other')}</option></select></div>
      <div class="field"><label>${L('من', 'From')}</label><input type="date" id="l-f"></div><div class="field"><label>${L('إلى', 'To')}</label><input type="date" id="l-t"></div><div class="field"><label>${L('أيام', 'Days')}</label><input type="number" id="l-d"></div><div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="l-n"></div></div>`, foot: `<button class="btn green" id="l-ok">${L('حفظ', 'Save')}</button>` });
    const dd = () => { const f = $('#l-f', m.el).value, t = $('#l-t', m.el).value; if (f && t) $('#l-d', m.el).value = Math.round((new Date(t) - new Date(f)) / 864e5) + 1; }; $('#l-f', m.el).onchange = dd; $('#l-t', m.el).onchange = dd;
    $('#l-ok', m.el).onclick = async () => { const row = { employee_id: Number($('#l-e', m.el).value), kind: $('#l-k', m.el).value, from_date: $('#l-f', m.el).value, to_date: $('#l-t', m.el).value, days: nz($('#l-d', m.el).value), note: $('#l-n', m.el).value.trim() || null, by_name: myName() };
      if (!row.employee_id || !row.from_date || !row.to_date || !row.days) return toast(L('كمّل البيانات', 'Complete the data'), true); const { error } = await S.sb.from('emp_leaves').insert(row); if (error) return fail(error); m.close(); pageLeaveEos(); }; };
}
const ATT = { office: { start: 480, end: 1020, grace: 0 }, day: { start: 420, end: 1020, grace: 15 }, day8: { start: 480, end: 1020, grace: 15 }, night: { start: 1260, end: 1800, grace: 15 } };
function tMin(v) {
  if (v === null || v === undefined) return null; if (typeof v === 'number') { if (v > 0 && v < 1) return Math.round(v * 1440); if (v >= 1 && v < 24) { const h = Math.floor(v); return h * 60 + Math.round((v - h) * 100); } return null; }
  const s = String(v).trim(); if (!s) return null; const m = s.match(/^(\d{1,2})[:.](\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
const mm2t = n => n == null ? '' : `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
function dateOf(v) { if (typeof v === 'number' && v > 30000) { const d = new Date(Math.round((v - 25569) * 864e5)); return d.toYMD(); }
  const s = String(v || '').trim(), m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; const m2 = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m2 ? m2[0] : null; }
function parseAttendance(raw) {   // → [{emp_no, name, day, in, out, note}]
  const H = (raw[0] || []).map(x => String(x || '').trim().toLowerCase()); const ix = k => H.findIndex(h => h.startsWith(k));
  const c = { no: ix('emp'), name: ix('name'), date: ix('date'), tt: ix('timetable'), cin: ix('clock in'), cout: ix('clock out'), note: H.findIndex(h => h.startsWith('note')) };
  if (c.date < 0 || c.cin < 0) throw new Error(L('شكل الملف مش معروف (مفيش Date / Clock In)', 'Unknown file layout (no Date / Clock In)'));
  const days = {};
  for (const r of raw.slice(1)) { const d = dateOf(r[c.date]); if (!d) continue; const no = String(r[c.no] ?? '').trim(), nm = String(r[c.name] ?? '').trim(); const k = no + '|' + d;
    const x = days[k] = days[k] || { emp_no: no, name: nm, day: d, in: null, out: null, note: '' };
    const ci = tMin(r[c.cin]), co = tMin(r[c.cout]); const tt = String(r[c.tt] || '').toLowerCase();
    if (ci != null && (x.in == null || tt.startsWith('morn'))) x.in = x.in == null ? ci : Math.min(x.in, ci);
    if (co != null) x.out = x.out == null ? co : (tt.startsWith('after') ? co : Math.max(x.out, co));
    const n = String(r[c.note] ?? '').trim(); if (n && !x.note.includes(n)) x.note = (x.note ? x.note + ' — ' : '') + n; }
  return Object.values(days);
}
// SAR for one overtime hour. No choice on the person = the company's 10 SAR; the other two take the month as 30 days of 8 hours
function otHour(e) {
  if (e.ot_eligible !== true) return 10; const b = basicOf(e) / 240;
  return e.ot_method === 'law' ? wageOf(e) / 240 + b / 2 : e.ot_method === 'multi' ? b * nz(e.ot_rate) : nz(e.ot_rate);
}
function attCompute(e, d, override) {
  const office = ['office', 'remote'].includes(e.work_place || 'office'), R = office ? ATT.office : ATT[e.shift] || ATT.day, ot = e.ot_eligible ?? (!office && !e.is_engineer);
  let ci = d.in, co = d.out; if (!office && e.shift === 'night') { if (ci != null && ci < 720) ci += 1440; if (co != null && co < 900) co += 1440; }
  const sal = nz(e.salary || wageOf(e)), minRate = sal / 30 / 9 / 60, otRate = otHour(e) / 60;
  let late = ci != null ? Math.max(0, ci - R.start) : 0; if (late <= R.grace) late = 0;
  const early = co != null && ci != null ? Math.max(0, R.end - co) : 0, otMin = ot && co != null ? Math.max(0, co - R.end) : 0;
  const absent = ci == null && co == null && !d.note, flag = absent ? 'absent' : ci != null && co == null ? 'no_out' : ci == null && co != null ? 'no_in' : d.note ? 'note' : 'ok';
  let ded = 0; const ov = override || null;
  if (ov === 'absent' || (absent && ov !== 'excuse' && ov !== 'ok')) ded = sal / 30;
  else if (ov === 'excuse' || ov === 'ok') ded = 0;
  else if (d.note && ov !== 'deduct') ded = 0;
  else if (flag === 'no_out' || flag === 'no_in') ded = ov === 'deduct' ? late * minRate : 0;
  else ded = (late + early) * minRate;
  const otAmt = flag === 'ok' || flag === 'note' ? (otMin >= 15 ? otMin * otRate : 0) : 0;
  return { late_min: late, early_min: early, ot_min: otMin >= 15 ? otMin : 0, absent: ov === 'absent' || (absent && !ov), flag, deduct_amount: Math.round(ded * 100) / 100, ot_amount: Math.round(otAmt * 100) / 100 };
}
async function pageAttendance(month) {
  month = month || S._attM || today().slice(0, 7); S._attM = month;
  const [emps, rows, mo] = await Promise.all([fetchAll(() => S.sb.from('employees').select('*').in('emp_type', ['staff', 'monthly'])), fetchAll(() => S.sb.from('attendance_days').select('*').eq('month', month).order('day')).catch(() => []), S.sb.from('attendance_months').select('*').eq('month', month).maybeSingle().then(x => x.data)]);
  const en = Object.fromEntries(emps.map(e => [e.id, e])), by = {}; rows.filter(r => r.employee_id).forEach(r => { (by[r.employee_id] = by[r.employee_id] || []).push(r); });
  const sum = Object.entries(by).map(([id, rs]) => ({ id: Number(id), name: en[id]?.name || rs[0].name, wp: en[id]?.work_place, days: rs.length, absent: rs.filter(r => r.absent).length, late: rs.reduce((a, r) => a + nz(r.late_min) + nz(r.early_min), 0), flags: rs.filter(r => ['no_out', 'no_in'].includes(r.flag) && !r.hr_override).length, notes: rs.filter(r => r.note).length, ded: rs.reduce((a, r) => a + nz(r.deduct_amount), 0), ot: rs.reduce((a, r) => a + nz(r.ot_amount), 0) }));
  const unmatched = rows.filter(r => !r.employee_id);
  $('#page').innerHTML = `<div class="page-head"><h1>🕘 ${L('الحضور والانصراف (البصمة)', 'Attendance (fingerprint)')}</h1><div class="grow"></div><input type="month" id="at-m" value="${month}"><button class="btn green" id="at-up">⬆ ${L('رفع شيت البصمة', 'Upload the fingerprint sheet')}</button></div>
    <p class="muted">${L('المكتب 8–5 بدون سماحية (خصم بس). المصنع صباحي 7–5 وليلي 9م–6ص بسماحية 15 دقيقة (والوردية 8–5 بنفس السماحية) وأوفر تايم ماعدا المهندسين (10 ريال للساعة)، إلا لو متحدد غير كده على الموظف. أي ملاحظة = مفيش خصم (HR يقدر يغيّر). مفيش بصمة دخول ولا ملاحظة = غياب يوم. دخول من غير خروج = بيتعلّم لـ HR من غير خصم. الدقيقة = الراتب ÷ 30 ÷ 9 ÷ 60.', 'Office 8–5, no grace (deductions only). Factory day 7–5 and night 9pm–6am, 15 min grace (also the 8–5 shift) and overtime except engineers (10 SAR per hour), unless set differently on the employee. Any note = no deduction (HR can override). No clock-in and no note = absent day. Clock-in without clock-out = flagged for HR, no deduction. Minute = salary ÷ 30 ÷ 9 ÷ 60.')}</p>
    ${mo ? `<div class="po-docs"><span class="link" id="at-f">📎 ${esc(mo.file_name || L('الملف', 'File'))}</span>${drvA(mo.file_path)} <span class="muted">${esc(mo.uploaded_by_name || '')} ${esc(String(mo.created_at).slice(0, 10))}</span></div>` : `<div class="msg wait">${L('لسه ما اترفعش شيت الشهر ده', 'The sheet for this month has not been uploaded')}</div>`}
    ${unmatched.length ? `<div class="msg err">⚠ ${unmatched.length} ${L('سطر لأرقام بصمة مش متسجلة في HR', 'rows for fingerprint numbers not registered in HR')}: ${[...new Set(unmatched.map(r => r.emp_no + ' ' + r.name))].slice(0, 12).map(esc).join('، ')}</div>` : ''}
    <div class="kpis"><div class="kpi"><div class="v num">${sum.length}</div><div class="l">${L('موظف', 'employees')}</div></div><div class="kpi"><div class="v num neg">${sum.reduce((a, s) => a + s.absent, 0)}</div><div class="l">${L('أيام غياب', 'absent days')}</div></div>
      <div class="kpi"><div class="v num">${sum.reduce((a, s) => a + s.flags, 0)}</div><div class="l">${L('محتاج مراجعة HR', 'to review by HR')}</div></div><div class="kpi"><div class="v num">${money(sum.reduce((a, s) => a + s.ded, 0))}</div><div class="l">${L('الخصومات', 'Deductions')}</div></div><div class="kpi"><div class="v num">${money(sum.reduce((a, s) => a + s.ot, 0))}</div><div class="l">${L('أوفر تايم', 'Overtime')}</div></div></div><div id="at-g"></div>`;
  $('#at-m').onchange = e => pageAttendance(e.target.value);
  if ($('#at-f')) $('#at-f').onclick = () => downloadPath(mo.file_path);
  grid($('#at-g'), { rows: sum, footer: true, onRow: s => attEmployee(en[s.id] || { id: s.id, name: s.name }, by[s.id], month), cols: [{ key: 'name', label: L('الاسم', 'Name') }, { key: 'wp', label: L('مكان الشغل', 'Work place'), f: s => esc(wpName(s.wp)) },
    { key: 'days', label: L('أيام', 'Days'), num: true }, { key: 'absent', label: L('غياب', 'Absent'), num: true, sum: true }, { key: 'late', label: L('دقايق تأخير / خروج بدري', 'Late / early min'), num: true, sum: true }, { key: 'notes', label: L('بملاحظة', 'With note'), num: true },
    { key: 'flags', label: L('مراجعة', 'Review'), f: s => s.flags ? `<span class="pill ret">⚑ ${s.flags}</span>` : '' }, { key: 'ded', label: L('الخصم', 'Deduction'), num: true, sum: true }, { key: 'ot', label: L('أوفر تايم', 'Overtime'), num: true, sum: true }] });
  $('#at-up').onclick = () => { const m = modal({ title: L('رفع شيت البصمة', 'Upload the fingerprint sheet'), body: `<div class="form-grid"><div class="field"><label>${L('الشهر', 'Month')}</label><input type="month" id="au-m" value="${month}"></div><div class="field span2"><input type="file" id="au-f" accept=".xlsx,.xls"></div></div><div id="au-st"></div>`, foot: `<button class="btn green" id="au-ok">${L('رفع وحساب', 'Upload & compute')}</button>` });
    $('#au-ok', m.el).onclick = async () => { const f = $('#au-f', m.el).files[0], mon = $('#au-m', m.el).value; if (!f || !mon) return toast(L('اختار الملف والشهر', 'Choose the file and month'), true);
      $('#au-ok', m.el).disabled = true; $('#au-st', m.el).innerHTML = `<div class="loading">${L('جاري القراءة والحساب…', 'Reading and computing…')}</div>`;
      try { await needXlsx(); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
        const ds = parseAttendance(raw).filter(d => d.day.slice(0, 7) === mon); if (!ds.length) throw new Error(L('مفيش أيام للشهر ده في الملف', 'No days for this month in the file'));
        const byNo = {}, byName = {}; emps.forEach(e => { if (e.fp_no) byNo[String(e.fp_no).trim()] = e; if (e.emp_no && !byNo[String(e.emp_no).trim()]) byNo[String(e.emp_no).trim()] = e; byName[String(e.name || '').trim().toUpperCase()] = e; });
        const old = await fetchAll(() => S.sb.from('attendance_days').select('employee_id,day,hr_override').eq('month', mon)).catch(() => []);
        const ovr = Object.fromEntries(old.filter(o => o.hr_override).map(o => [o.employee_id + '|' + o.day, o.hr_override]));
        const recs = ds.map(d => { const e = byNo[d.emp_no] || byName[d.name.toUpperCase()]; const ov = e ? ovr[e.id + '|' + d.day] : null;
          return { month: mon, employee_id: e?.id || null, emp_no: d.emp_no, name: d.name, day: d.day, clock_in: mm2t(d.in), clock_out: mm2t(d.out), note: d.note || null, hr_override: ov || null, ...(e ? attCompute(e, d, ov) : { flag: 'unknown' }) }; });
        await S.sb.from('attendance_days').delete().eq('month', mon);
        for (let i = 0; i < recs.length; i += 400) { const { error } = await S.sb.from('attendance_days').insert(recs.slice(i, i + 400)); if (error) throw error; }
        const fp = (await attachFiles('HR', 'hr', [f], { kind: 'attendance' }))[0];
        await S.sb.from('attendance_months').delete().eq('month', mon); await S.sb.from('attendance_months').insert({ month: mon, file_path: fp, file_name: f.name, rows: recs.length, uploaded_by_name: myName() });
        await absenceScan(recs); m.close(); toast(`✔ ${recs.length} ${L('يوم اتحسب', 'days computed')}`); pageAttendance(mon);
      } catch (e) { fail(e); $('#au-ok', m.el).disabled = false; $('#au-st', m.el).innerHTML = ''; } }; };
}
async function attEmployee(e, rows, month) {
  const OV = { '': L('أوتوماتيك', 'Automatic'), excuse: L('معذور (مفيش خصم)', 'Excused (no deduction)'), deduct: L('اخصم', 'Deduct'), absent: L('غياب يوم', 'Absent day'), ok: L('سليم', 'OK') };
  const FL = { ok: '✔', note: '📝', absent: L('غياب', 'Absent'), no_out: L('مفيش خروج', 'No clock-out'), no_in: L('مفيش دخول', 'No clock-in'), unknown: '?' };
  const m = modal({ wide: true, title: `🕘 ${e.name} — ${month}`, body: `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('اليوم', 'Day')}</th><th>${L('دخول', 'In')}</th><th>${L('خروج', 'Out')}</th><th>${L('ملاحظة', 'Note')}</th><th>${L('الحالة', 'Flag')}</th><th>${L('تأخير', 'Late')}</th><th>${L('بدري', 'Early')}</th><th>OT</th><th>${L('خصم', 'Deduct')}</th><th>${L('قرار HR', 'HR decision')}</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td class="num">${esc(r.day)}</td><td class="num">${esc(r.clock_in || '')}</td><td class="num">${esc(r.clock_out || '')}</td><td>${esc(r.note || '')}</td><td><span class="pill ${r.flag === 'ok' ? 'in' : r.flag === 'note' ? 'gray' : 'ret'}">${esc(FL[r.flag] || r.flag)}</span></td>
      <td class="num">${nz(r.late_min) || ''}</td><td class="num">${nz(r.early_min) || ''}</td><td class="num">${nz(r.ot_min) || ''}</td><td class="num">${nz(r.deduct_amount) ? money(r.deduct_amount) : ''}</td>
      <td><select data-ov="${i}">${Object.entries(OV).map(([k, v]) => `<option value="${k}" ${(r.hr_override || '') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>`,
    foot: (can.hr() ? `<button class="btn green" id="ae-ok">${L('حفظ قرارات HR', 'Save HR decisions')}</button>` : '') });
  if ($('#ae-ok', m.el)) $('#ae-ok', m.el).onclick = async () => { const { data: emp } = await S.sb.from('employees').select('*').eq('id', e.id).maybeSingle();
    for (const [i, r] of rows.entries()) { const ov = $(`[data-ov="${i}"]`, m.el).value || null; if (ov === (r.hr_override || null)) continue;
      const tm = t => t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null;
      const c = emp ? attCompute(emp, { in: tm(r.clock_in), out: tm(r.clock_out), note: r.note }, ov) : {};
      await S.sb.from('attendance_days').update({ hr_override: ov, ...c }).eq('id', r.id); }
    m.close(); pageAttendance(month); };
}
async function absenceScan(recs) {
  const by = {}; recs.filter(r => r.employee_id).forEach(r => (by[r.employee_id] = by[r.employee_id] || []).push(r));
  const ppl = await peopleAll();
  for (const [id, rs] of Object.entries(by)) { rs.sort((a, b) => a.day < b.day ? -1 : 1); let run = [];
    const flush = async () => { if (run.length >= 5) { const { error } = await S.sb.from('absence_cases').insert({ employee_id: Number(id), from_date: run[0].day, days: run.length, source: 'attendance', status: 'open' });
        if (!error) await notify('hr', `🚫 ${personName(ppl, id) || run[0].name}: ${L('غياب', 'absent')} ${run.length} ${L('أيام متتالية من', 'consecutive days from')} ${run[0].day} — ${L('بلّغ المدير وسجّل الإجراء', 'inform the manager and record the action')}`, { kind: 'hr_abs' }); } run = []; };
    for (const r of rs) { if (r.absent) run.push(r); else await flush(); } await flush(); }
}
async function absenceScanDaily() {
  const ppl = (await peopleAll()).filter(p => p.emp_type === 'daily' && p.active !== false && !p.terminated_at); if (!ppl.length) return;
  const from = new Date(); from.setDate(from.getDate() - 30); const ws = await fetchAll(() => S.sb.from('stage_work').select('employee_id,work_date').gte('work_date', from.toYMD())).catch(() => []);
  const cases = await fetchAll(() => S.sb.from('absence_cases').select('employee_id,from_date,status')).catch(() => []);
  for (const p of ppl) { const last = ws.filter(w => w.employee_id === p.id).map(w => w.work_date).sort().pop(); if (!last) continue; const gap = -daysTo(last);
    if (gap >= 6 && !cases.some(c => c.employee_id === p.id && c.from_date > last)) { const d = new Date(last); d.setDate(d.getDate() + 1); const fd = d.toYMD();
      const { error } = await S.sb.from('absence_cases').insert({ employee_id: p.id, from_date: fd, days: gap - 1, source: 'task_logs', status: 'open' });
      if (!error) await notify('hr', `🚫 ${p.name}: ${L('مش ظاهر في أي شغل من', 'no recorded work since')} ${last} (${gap - 1} ${L('يوم', 'days')})`, { kind: 'hr_abs' }); } }
}
editHousing = async function (h, residents) {
  const ppl = await peopleList(); const items = h ? await fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).eq('housing_id', h.id).order('id')).catch(() => []) : [];
  const m = modal({ wide: true, title: h ? `🏠 ${h.name}` : L('مسكن جديد', 'New housing'), body: `<div class="form-grid"><div class="field span2"><label>${L('الاسم *', 'Name *')}</label><input id="h-n" value="${esc(h?.name || '')}"></div>
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="h-k"><option value="apartment">${L('شقة', 'Apartment')}</option><option value="building" ${h?.kind === 'building' ? 'selected' : ''}>${L('عمارة', 'Building')}</option></select></div>
      <div class="field"><label>${L('السعة (أفراد)', 'Capacity (persons)')}</label><input id="h-c" type="number" value="${esc(h?.capacity || '')}"></div>
      <div class="field span2"><label>${L('الحكمدار (المسؤول — العهدة عليه)', 'Supervisor (holds the custody)')}</label><select id="h-sv">${personOptions(ppl, h?.supervisor_id)}</select></div>
      <div class="field span2"><label>${L('العنوان', 'Address')}</label><input id="h-a" value="${esc(h?.address || '')}"></div>
      ${h?.landlord || h?.rent ? `<div class="field"><label>${L('المالك', 'Landlord')}</label><input value="${esc(h.landlord || '')}" disabled></div><div class="field"><label>${L('الإيجار', 'Rent')}</label><input value="${money(h.rent)} / ${esc(h.pay_every || '')}" disabled></div><div class="field"><label>${L('انتهاء العقد', 'Lease end')}</label><input value="${esc(h.lease_end || '')}" disabled></div>` : ''}
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="h-x" value="${esc(h?.notes || '')}"></div></div>
    ${h ? `<h3 class="sec">👥 ${L('الساكنين', 'Residents')} (${residents.length}${h.capacity ? ' / ' + h.capacity : ''})</h3><div>${residents.map(e => esc(e.name)).join('، ') || '—'}</div>
      <div class="form-grid"><div class="field span2"><label>${L('سكّن شخص', 'House a person')}</label><select id="h-add">${personOptions(ppl, '', { filter: p => p.housing_id !== h.id })}</select></div></div>
      <h3 class="sec">🧺 ${L('الأجهزة والعهدة', 'Appliances & custody')} (${items.length})</h3>
      <table class="grid"><thead><tr><th>${L('الجهاز', 'Appliance')}</th><th>${L('الماركة', 'Brand')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('الحالة', 'Condition')}</th><th>${L('مع', 'Held by')}</th></tr></thead><tbody>
      ${items.map(i => `<tr data-ap="${i.id}" style="cursor:pointer"><td>${esc(i.name)}${i.photo_path ? ' 📷' : ''}</td><td>${esc(i.brand || '')}</td><td class="num">${fmt(i.qty)}</td><td><span class="pill ${i.condition === 'good' ? 'in' : 'out'}">${esc(CUS_COND[i.condition] || i.condition)}</span></td><td>${esc(i.holder_name || '')}</td></tr>`).join('') || `<tr><td colspan="5" class="empty">${L('مفيش أجهزة متسجلة', 'No appliances recorded')}</td></tr>`}</tbody></table>
      <div class="nest-btns"><button class="btn ghost sm" id="h-ap">+ ${L('جهاز', 'Appliance')}</button>${h.supervisor_id && items.length ? `<button class="btn ghost sm" id="h-pf">🖨 ${L('نموذج العهدة للحكمدار', 'Custody form for the supervisor')}</button>` : ''}</div>` : ''}`,
    foot: `${h ? `<button class="btn red" id="h-del">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="h-ok">${L('حفظ', 'Save')}</button>` });
  const after = () => { m.close(); go('hr_housing'); };
  $('#h-ok', m.el).onclick = async () => { const sv = Number($('#h-sv', m.el).value) || null;
    const row = { name: $('#h-n', m.el).value.trim(), kind: $('#h-k', m.el).value, capacity: Number($('#h-c', m.el).value) || null, address: $('#h-a', m.el).value.trim() || null, notes: $('#h-x', m.el).value.trim() || null, supervisor_id: sv };
    if (!row.name) return toast(L('الاسم مطلوب', 'Name required'), true);
    const { data, error } = h ? await S.sb.from('housings').update(row).eq('id', h.id).select().single() : await S.sb.from('housings').insert(row).select().single(); if (error) return fail(error);
    const add = $('#h-add', m.el) && Number($('#h-add', m.el).value); if (add) await S.sb.from('employees').update({ housing_id: data.id }).eq('id', add);
    if (h && sv && sv !== h.supervisor_id && items.length) { const nm = personName(ppl, sv);   // supervisor changed → appliances move to the new one
      for (const i of items) { await S.sb.from('custody_items').update({ holder_type: 'person', employee_id: sv, holder_name: nm, since: today() }).eq('id', i.id);
        await S.sb.from('custody_moves').insert({ custody_id: i.id, action: 'transfer', from_name: i.holder_name, to_name: nm, employee_id: sv, qty: i.qty, notes: L('تغيير حكمدار السكن', 'housing supervisor changed'), by_name: myName() }); }
      const f = await custodyFormNew({ key: 'emp:' + sv, name: nm, employee_id: sv }, 'assign'); await custodyFormPrint(f); }
    S._pplAll = null; after(); };
  if (!h) return;
  $$('[data-ap]', m.el).forEach(tr => tr.onclick = () => { const i = items.find(x => x.id === Number(tr.dataset.ap)); custodyItem(i, { after: () => { m.close(); editHousing(h, residents); } }); });
  $('#h-ap', m.el).onclick = () => { if (!h.supervisor_id) return toast(L('اختار الحكمدار واحفظ الأول', 'Choose the supervisor and save first'), true); custodyItem(null, { category: 'appliance', housing_id: h.id, employee_id: h.supervisor_id, after: () => { m.close(); editHousing(h, residents); } }); };
  if ($('#h-pf', m.el)) $('#h-pf', m.el).onclick = async () => { const f = await custodyFormNew({ key: 'emp:' + h.supervisor_id, name: personName(ppl, h.supervisor_id), employee_id: h.supervisor_id }, 'assign'); await custodyFormPrint(f); };
  $('#h-del', m.el).onclick = async () => { if (items.length) return toast(L('فيه أجهزة متسجلة على السكن — رجّعها الأول', 'There are appliances on this housing — return them first'), true); if (!(await confirmBox(L('حذف المسكن؟', 'Delete housing?')))) return; await S.sb.from('housings').delete().eq('id', h.id); after(); };
};
{ const base = pageHousing; pageHousing = async function () { await base();
    const hs = await fetchAll(() => S.sb.from('housings').select('*')).catch(() => []), soon = hs.filter(h => h.lease_end && daysTo(h.lease_end) <= 30);
    if (soon.length) $('#page .page-head').insertAdjacentHTML('afterend', `<div class="msg wait">📅 ${L('عقود إيجار بتنتهي خلال شهر', 'Leases ending within a month')}: ${soon.map(h => `${esc(h.name)} (${esc(h.lease_end)})`).join('، ')}</div>`); }; }
async function pageHrAlerts() {
  const [emps, cases, cus] = await Promise.all([fetchAll(() => S.sb.from('employees').select('*')), fetchAll(() => S.sb.from('absence_cases').select('*').order('id', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('custody_items').select('employee_id,name').eq('active', true)).catch(() => [])]);
  absenceScanDaily().catch(() => {});
  const en = Object.fromEntries(emps.map(e => [e.id, e])), act = emps.filter(e => e.active && !e.terminated_at);
  const lic = act.filter(e => e.drives && daysTo(e.licence_expiry) !== null && daysTo(e.licence_expiry) <= 30), iq = act.filter(e => daysTo(e.iqama_expiry) !== null && daysTo(e.iqama_expiry) <= 30);
  const term = emps.filter(e => e.terminated_at && (cus.some(c => c.employee_id === e.id) || e.housing_id));
  $('#page').innerHTML = `<div class="page-head"><h1>🔔 ${L('تنبيهات HR', 'HR alerts')}</h1></div>
    <h3 class="sec">🚫 ${L('غياب 5 أيام أو أكتر', 'Absence of 5+ days')}</h3><div id="ha-a"></div>
    <h3 class="sec">🚗 ${L('رخص سواقة بتنتهي خلال شهر', 'Driving licences expiring within a month')} (${lic.length})</h3><div>${lic.map(e => `<div>${esc(e.name)} — ${expPill(e.licence_expiry)}</div>`).join('') || '<div class="muted">—</div>'}</div>
    <h3 class="sec">🪪 ${L('إقامات بتنتهي خلال 30 يوم', 'Iqamas expiring within 30 days')} (${iq.length})</h3><div>${iq.map(e => `<div>${esc(e.name)} — ${expPill(e.iqama_expiry)}</div>`).join('') || '<div class="muted">—</div>'}</div>
    <h3 class="sec">⛔ ${L('منتهين وعليهم حاجات مفتوحة', 'Terminated with open items')} (${term.length})</h3><div>${term.map(e => `<div>${esc(e.name)} — ${cus.filter(c => c.employee_id === e.id).length} ${L('عهدة', 'custody')}${e.housing_id ? ' — 🏠' : ''}</div>`).join('') || '<div class="muted">—</div>'}</div>`;
  grid($('#ha-a'), { rows: cases, footer: false, onRow: c => { if (!can.hr()) return; const m = modal({ title: `🚫 ${en[c.employee_id]?.name || ''} — ${c.days} ${L('يوم', 'days')} ${L('من', 'from')} ${c.from_date}`, body: `<div class="form-grid">
      <div class="field"><label class="chk"><input type="checkbox" id="ac-i" ${c.manager_informed ? 'checked' : ''}> ${L('المدير اتبلّغ', 'Manager informed')}</label></div><div class="field"><label>${L('الحالة', 'Status')}</label><select id="ac-s"><option value="open">${L('مفتوح', 'Open')}</option><option value="informed" ${c.status === 'informed' ? 'selected' : ''}>${L('اتبلّغ', 'Informed')}</option><option value="closed" ${c.status === 'closed' ? 'selected' : ''}>${L('اتقفل', 'Closed')}</option></select></div>
      <div class="field span2"><label>${L('الإجراء اللي اتاخد', 'Action taken')}</label><textarea id="ac-a" rows="2">${esc(c.action || '')}</textarea></div></div>`, foot: `<button class="btn green" id="ac-ok">${L('حفظ', 'Save')}</button>` });
    $('#ac-ok', m.el).onclick = async () => { await S.sb.from('absence_cases').update({ manager_informed: $('#ac-i', m.el).checked, status: $('#ac-s', m.el).value, action: $('#ac-a', m.el).value.trim() || null, by_name: myName() }).eq('id', c.id); m.close(); pageHrAlerts(); }; },
    cols: [{ key: 'employee_id', label: L('الاسم', 'Name'), f: c => esc(en[c.employee_id]?.name || '') }, { key: 'from_date', label: L('من', 'From') }, { key: 'days', label: L('أيام', 'Days'), num: true }, { key: 'source', label: L('المصدر', 'Source'), f: c => c.source === 'attendance' ? L('البصمة', 'Fingerprint') : L('سجل الشغل', 'Task logs') },
      { key: 'status', label: L('الحالة', 'Status'), f: c => `<span class="pill ${c.status === 'closed' ? 'in' : 'ret'}">${esc(c.status)}</span>` }, { key: 'action', label: L('الإجراء', 'Action') }] });
}

// ── from r4e.js ──
async function pageVehicles() { await pageFleetVehicles(); const h = $('#page .page-head h1'); if (h) h.insertAdjacentHTML('afterend', `<span class="muted"> — ${L('بتتدار من موديول التحركات', 'managed in the Fleet module')}</span>`); }

// ── from r5.js ──
{ const base = pageHrAlerts; pageHrAlerts = async function () { await base();
    $$('#page h3.sec').forEach(h => { if (/🚗|🪪/.test(h.textContent)) { const n = h.nextElementSibling; h.remove(); if (n && n.tagName !== 'H3') n.remove(); } });
    const st = await expStages(), list = (await collectExpiries()).filter(x => x.area === 'hr' || isCEO());
    const head = $('#page .page-head'); if (head) head.insertAdjacentHTML('afterend', `<div class="card"><h3 class="sec" style="margin-top:0">🪪 ${L('وثائق منتهية أو بتنتهي خلال', 'Documents expired or expiring within')} ${st[0]} ${L('يوم', 'days')} (${list.length})</h3>
      <p class="muted">${L('التنبيه بيوصل قبل الانتهاء بـ', 'Alerts go out')} ${st.join(' / ')} ${L('يوم، وبعد الانتهاء.', 'days before, and on expiry.')}</p>${expTableHtml(list)}</div>`);
    $$('[data-xp]').forEach(r => r.onclick = () => go(r.dataset.xp)); }; }
async function pageCompanyDocs() {
  const [docs, files] = await Promise.all([fetchAll(() => S.sb.from('company_docs').select('*').eq('active', true).order('id')), fetchAll(() => S.sb.from('project_files').select('id,ref_id,name,kind').eq('ref_table', 'company_docs')).catch(() => [])]);
  await expStages(); const ed = can.hr() || isCEO(), top = (S._expSt || [90])[0];
  const fc = id => files.filter(f => f.ref_id === id).length;
  $('#page').innerHTML = `<div class="page-head"><h1>🏛 ${L('أوراق الشركة الحكومية', 'Company government documents')}</h1><div class="grow"></div>${ed ? `<button class="btn green" id="cd-new">+ ${L('مستند آخر', 'Another document')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v num">${docs.length}</div><div class="l">${L('مستند', 'documents')}</div></div><div class="kpi ${docs.some(d => !fc(d.id)) ? 'hot' : ''}"><div class="v num">${docs.filter(d => !fc(d.id)).length}</div><div class="l">${L('ملفه مش مرفوع', 'file missing')}</div></div>
      <div class="kpi"><div class="v num">${docs.filter(d => d.expiry_date && daysTo(d.expiry_date) >= 0 && daysTo(d.expiry_date) <= top).length}</div><div class="l">${L('بينتهي خلال', 'expiring within')} ${top} ${L('يوم', 'days')}</div></div>
      <div class="kpi ${docs.some(d => d.expiry_date && daysTo(d.expiry_date) < 0) ? 'hot' : ''}"><div class="v num">${docs.filter(d => d.expiry_date && daysTo(d.expiry_date) < 0).length}</div><div class="l">${L('منتهي', 'expired')}</div></div></div><div id="cd-g"></div>`;
  grid($('#cd-g'), { rows: docs, footer: false, onRow: d => editCompanyDoc(d), cols: [{ key: 'name', label: L('المستند', 'Document'), f: d => `<b>${esc(d.name)}</b>` }, { key: 'number', label: L('الرقم', 'Number'), f: d => `<span class="ltr">${esc(d.number || '')}</span>` },
    { key: 'issue_date', label: L('الإصدار', 'Issued') }, { key: 'expiry_date', label: L('الانتهاء', 'Expiry'), f: d => d.expiry_date ? expPill2(d.expiry_date) : `<span class="muted">${L('بدون انتهاء', 'no expiry')}</span>` },
    { key: 'f', label: L('الملف', 'File'), f: d => fc(d.id) ? `<span class="pill in">✔ ${L('مرفوع', 'uploaded')} (${fc(d.id)})</span>` : `<span class="pill out">⚠ ${L('ناقص', 'missing')}</span>` }, { key: 'updated_by_name', label: L('آخر تعديل', 'Updated by') }] });
  if ($('#cd-new')) $('#cd-new').onclick = () => editCompanyDoc(null);
}
async function editCompanyDoc(d) {
  const ed = can.hr() || isCEO(), x = k => esc(d?.[k] ?? ''), files = d ? await refFiles('company_docs', d.id) : [];
  const m = modal({ wide: true, title: d ? d.name : L('مستند جديد', 'New document'), body: `<div class="form-grid"><div class="field span2"><label>${L('اسم المستند', 'Document name')} *</label><input id="cd-n" value="${x('name')}"></div>
      <div class="field"><label>${L('الرقم', 'Number')}</label><input id="cd-no" value="${x('number')}"></div><div class="field"><label>${L('الجهة المصدرة', 'Issuer')}</label><input id="cd-is" value="${x('issuer')}"></div>
      <div class="field"><label>${L('تاريخ الإصدار', 'Issue date')}</label><input type="date" id="cd-id" value="${x('issue_date')}"></div><div class="field"><label>${L('تاريخ الانتهاء (فاضي = بدون انتهاء)', 'Expiry date (empty = none)')}</label><input type="date" id="cd-ed" value="${x('expiry_date')}"></div>
      <div class="field span2"><label>${L('رفع الملف (PDF أو صورة)', 'Upload the file (PDF or image)')}</label><input type="file" id="cd-f" multiple accept="image/*,application/pdf"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="cd-nt" value="${x('notes')}"></div></div>
      ${d ? `<h3 class="sec">📎 ${L('الملفات', 'Files')}</h3>${filesHtml(files, 'cf')}` : ''}`, foot: ed ? `${d ? `<button class="btn red" id="cd-del">${L('حذف من القايمة', 'Remove')}</button>` : ''}<button class="btn green" id="cd-ok">${L('حفظ', 'Save')}</button>` : '' });
  if (d) wireFiles(m.el, files, 'cf'); if (!ed) return;
  $('#cd-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim() || null;
    const row = { name: g('cd-n'), number: g('cd-no'), issuer: g('cd-is'), issue_date: g('cd-id'), expiry_date: g('cd-ed'), notes: g('cd-nt'), active: true, updated_by_name: myName() };
    if (!row.name) return toast(L('اسم المستند مطلوب', 'Name required'), true); if (!d) row.kind = 'other'; const b = $('#cd-ok', m.el); b.disabled = true;
    try { const { data, error } = d ? await S.sb.from('company_docs').update(row).eq('id', d.id).select().single() : await S.sb.from('company_docs').insert(row).select().single(); if (error) throw error;
      await putRefFiles('company_docs', data.id, 'company_doc', $('#cd-f', m.el).files, 'HR', 'hr'); m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); go(S.page); } catch (e) { b.disabled = false; fail(e); } };
  if (d) $('#cd-del', m.el).onclick = async () => { if (!(await confirmBox(L('شيل المستند ده من القايمة؟ (الملفات بتفضل محفوظة)', 'Remove this document from the list? (files are kept)')))) return; await S.sb.from('company_docs').update({ active: false }).eq('id', d.id); m.close(); go(S.page); };
}

// ── from r6.js ──
async function pageWarnings() {
  const ws = await fetchAll(() => S.sb.from('emp_warnings').select('*').order('id', { ascending: false })).catch(() => []), ppl = await peopleAll(), P = Object.fromEntries(ppl.map(p => [p.id, p]));
  $('#page').innerHTML = `<div class="page-head"><h1>⚠ ${L('الإنذارات', 'Warnings')}</h1></div><p class="muted">${L('بتتسجل أوتوماتيك آخر اليوم لكل حد حاضر في الموقع من غير أي شغل متسجل (رفع / ربط / تسليم) — واليوم بيبقى بدون أجر. مدير التركيبات يقدر يلغيها بسبب.', 'Recorded automatically at the end of the day for anyone present on site with no recorded work — the day is unpaid. The installation manager can override with a reason.')}</p><div id="wr-g"></div>`;
  grid($('#wr-g'), { rows: ws, footer: false, cols: [{ key: 'wdate', label: L('التاريخ', 'Date'), f: w => `<span class="num">${esc(w.wdate)}</span>` }, { key: 'e', label: L('الموظف', 'Employee'), f: w => esc(P[w.employee_id]?.name || '#' + w.employee_id) },
    { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'reason', label: L('السبب', 'Reason') }, { key: 'by_name', label: L('بواسطة', 'By') }] });
}

// ── from r10.js ──
async function pageNameLinks() {
  const [ppl, rfqs, ords] = await Promise.all([peopleList(), fetchAll(() => S.sb.from('rfqs').select('id,pcode,engineer,sales_emp_id')).catch(() => []), fetchAll(() => S.sb.from('project_orders').select('id,project_no,assignee')).catch(() => [])]);
  const known = new Set(ppl.map(p => String(p.name || '').trim().toUpperCase()));
  const G = {}; const add = (src, name, id, ref) => { const k = String(name || '').trim(); if (!k || known.has(k.toUpperCase())) return; const o = G[src + '|' + k] = G[src + '|' + k] || { src, name: k, ids: [], refs: [] }; o.ids.push(id); o.refs.push(ref); };
  rfqs.filter(r => !r.sales_emp_id).forEach(r => add('rfqs', r.engineer, r.id, r.pcode)); ords.forEach(o => add('orders', o.assignee, o.id, o.project_no));
  const rows = Object.values(G);
  $('#page').innerHTML = `<div class="page-head"><h1>🔗 ${L('ربط الأسماء القديمة بموظفين HR', 'Link old typed names to HR employees')}</h1></div>
    <p class="muted">${L('كل الأسماء اللي اتكتبت بالإيد قبل كده ومش موجودة في HR. اختار الموظف الصح واضغط ربط — الأوردرات والأوامر بتتعدل على اسمه وحسابه.', 'Every name typed by hand that is not in HR. Pick the right employee and link — the orders are moved to that person.')}</p>
    ${rows.length ? `<table class="grid"><thead><tr><th>${L('الاسم المكتوب', 'Typed name')}</th><th>${L('في', 'In')}</th><th>${L('مرات', 'Times')}</th><th>${L('الموظف', 'Employee')}</th><th></th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td><b>${esc(r.name)}</b></td><td>${r.src === 'rfqs' ? L('السيلز في الأوردرات', 'Sales person on orders') : L('المسؤول في أوامر المشاريع', 'Assignee on project orders')} <span class="muted ltr">${esc([...new Set(r.refs)].slice(0, 6).join(', '))}</span></td><td class="num">${r.ids.length}</td>
      <td><select data-e="${i}"><option value=""></option>${ppl.filter(p => p.active !== false).map(p => `<option value="${esc(p.name)}">${esc(p.name)}${p.position ? ' — ' + esc(p.position) : ''}</option>`).join('')}</select></td><td><button class="btn green sm" data-l="${i}">🔗 ${L('ربط', 'Link')}</button></td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">✔ ${L('مفيش أسماء قديمة محتاجة ربط', 'No old names to link')}</div>`}`;
  $$('[data-l]').forEach(b => b.onclick = async () => { const r = rows[Number(b.dataset.l)], nm = $(`[data-e="${b.dataset.l}"]`).value; if (!nm) return toast(L('اختار الموظف', 'Pick the employee'), true);
    const { error } = r.src === 'rfqs' ? await S.sb.from('rfqs').update({ engineer: nm }).in('id', r.ids) : await S.sb.from('project_orders').update({ assignee: nm }).in('id', r.ids); if (error) return fail(error);
    toast(L('اتربط ✔', 'Linked ✔')); pageNameLinks(); });
}
