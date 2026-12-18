/* RAFCO ERP 2.0 — round 4, part D: HR — 3 people types (notes 16, 18, 23), driving licences, Saudi labour law (note 19),
   fingerprint attendance and payroll (note 20), housing appliances and supervisor (note 21), terminations and absence follow-up. */
'use strict';
const ALW = { housing: L('سكن', 'Housing'), transport: L('مواصلات', 'Transport'), food: L('أكل', 'Food'), other: L('أخرى', 'Other') };
const alwSum = e => Object.values(e?.allowances || {}).reduce((a, v) => a + nz(v), 0);
const wageOf = e => (e.emp_type === 'staff' ? nz(e.basic_salary || e.salary) + (e.basic_salary ? alwSum(e) : 0) : nz(e.salary));
const basicOf = e => nz(e.basic_salary || e.salary);
const startOf = e => e.hire_date || e.start_date;
const yearsBetween = (a, b) => a ? Math.max(0, (new Date(b || today()) - new Date(a)) / (365.25 * 864e5)) : 0;
const LIC_TYPES = ['Private', 'Public / heavy (عمومي)', 'Heavy equipment', 'Motorcycle', 'Light transport'];
const TERM = { resign: L('استقالة', 'Resignation'), termination: L('إنهاء من الشركة', 'Terminated by the company'), contract_end: L('انتهاء العقد', 'Contract end'), absconded: L('تغيب / هروب', 'Absconded'), other: L('أخرى', 'Other') };
// ---------- Saudi labour law ----------
function eosCalc(e, end, kind) {
  const y = yearsBetween(startOf(e), end), w = wageOf(e);
  const full = w / 2 * Math.min(y, 5) + w * Math.max(0, y - 5);
  let f = 1; if (kind === 'resign') f = y < 2 ? 0 : y < 5 ? 1 / 3 : y < 10 ? 2 / 3 : 1; if (kind === 'absconded') f = 0;
  return { years: y, wage: w, full, factor: f, amount: full * f };
}
function leaveInfo(e, taken) {
  const y = yearsBetween(startOf(e)), ct = nz(e.contract_terms?.annual_leave_days);
  const r1 = Math.max(21, ct), r2 = Math.max(30, ct);
  const accrued = r1 * Math.min(y, 5) + r2 * Math.max(0, y - 5);
  return { years: y, rate: y >= 5 ? r2 : r1, accrued, taken, balance: nz(e.leave_opening) + accrued - taken };
}

// ======================================================================
//  D1. people pages: employees (sponsored), monthly (not sponsored), daily workers
// ======================================================================
async function pagePeople(type) {
  const [all, hs] = await Promise.all([fetchAll(() => S.sb.from('employees').select('*').order('name')), fetchAll(() => S.sb.from('housings').select('*').order('name'))]);
  S._hs = hs; const emps = all.filter(e => (e.emp_type || 'staff') === type);
  const T = { staff: L('الموظفين (على الكفالة)', 'Employees (sponsored)'), monthly: L('الشهريين (مش على الكفالة)', 'Monthly workers (not sponsored)'), daily: L('العمالة اليومية', 'Daily workers') }[type];
  const lic = emps.filter(e => e.active && e.drives && daysTo(e.licence_expiry) !== null && daysTo(e.licence_expiry) <= 30), iq = emps.filter(e => e.active && daysTo(e.iqama_expiry) !== null && daysTo(e.iqama_expiry) <= 30);
  $('#page').innerHTML = `<div class="page-head"><h1>${T}</h1><div class="grow"></div><button class="btn green" id="em-new">+ ${EMP_TYPE_S[type]}</button><button class="btn ghost" id="em-xl">${L('تصدير Excel', 'Export Excel')}</button></div>
    ${iq.length ? `<div class="msg wait">⚠ ${iq.length} ${L('إقامة منتهية أو هتنتهي خلال 30 يوم', 'iqamas expire within 30 days')}: ${iq.map(e => esc(e.name)).join('، ')}</div>` : ''}
    ${lic.length ? `<div class="msg wait">🚗 ${lic.length} ${L('رخصة سواقة منتهية أو هتنتهي خلال شهر', 'driving licences expire within a month')}: ${lic.map(e => esc(e.name)).join('، ')}</div>` : ''}
    <div class="kpis"><div class="kpi"><div class="v num">${emps.filter(e => e.active).length}</div><div class="l">${L('نشط', 'Active')}</div></div>
      <div class="kpi"><div class="v num">${emps.filter(e => e.active && e.drives).length}</div><div class="l">${L('معاه رخصة سواقة', 'Licensed drivers')}</div></div>
      <div class="kpi"><div class="v num">${type === 'daily' ? money(emps.filter(e => e.active).reduce((a, e) => a + nz(e.day_rate), 0)) : money(emps.filter(e => e.active).reduce((a, e) => a + wageOf(e), 0))}</div><div class="l">${type === 'daily' ? L('إجمالي اليوميات', 'Total day rates') : L('إجمالي الشهري', 'Monthly total')}</div></div>
      <div class="kpi"><div class="v num">${all.filter(e => e.terminated_at).length}</div><div class="l">${L('منتهي (أرشيف)', 'Terminated (archive)')}</div></div></div>
    <div class="filters"><div><label>${L('مكان الشغل', 'Work place')}</label><select id="em-wp"><option value="">${L('الكل', 'All')}</option>${Object.entries(WORK_PLACES).map(([k, v]) => `<option value="${k}">${L(v, k)}</option>`).join('')}</select></div>
      <div><label>${type === 'staff' ? L('المسكن', 'Housing') : L('المقاول / الكفيل', 'Contractor / sponsor')}</label>${type === 'staff' ? `<select id="em-hs"><option value="">${L('الكل', 'All')}</option>${hs.map(h => `<option value="${h.id}">${esc(h.name)}</option>`).join('')}</select>` : `<select id="em-hs"><option value="">${L('الكل', 'All')}</option>${[...new Set(emps.map(e => e.contractor || e.sponsor).filter(Boolean))].map(c => `<option>${esc(c)}</option>`).join('')}</select>`}</div>
      <div><label>${L('بحث', 'Search')}</label><input type="search" id="em-q"></div><div><label class="chk"><input type="checkbox" id="em-in"> ${L('يشمل المنتهي / غير النشط', 'Include terminated / inactive')}</label></div></div><div id="em-g"></div>`;
  const hn = Object.fromEntries(hs.map(h => [h.id, h.name]));
  const cols = [{ key: 'emp_no', label: L('الرقم', 'No.') }, { key: 'name', label: L('الاسم', 'Name'), f: e => `${esc(e.name)}${e.terminated_at ? ` <span class="pill out">${L('منتهي', 'terminated')}</span>` : ''}` }, { key: 'position', label: L('الوظيفة', 'Position') },
    { key: 'work_place', label: L('مكان الشغل', 'Work place'), f: e => esc(L(WORK_PLACES[e.work_place] || e.work_place || '', e.work_place || '')) + (e.shift === 'night' ? ' 🌙' : '') },
    ...(type === 'staff' ? [{ key: 'iqama_expiry', label: L('انتهاء الإقامة', 'Iqama expiry'), f: e => expPill(e.iqama_expiry) }, { key: 'housing', label: L('المسكن', 'Housing'), f: e => esc(hn[e.housing_id] || '') },
      { key: 'salary', label: L('الأجر الشهري', 'Monthly wage'), num: true, sum: true, v: e => wageOf(e) }] : type === 'monthly' ? [{ key: 'contractor', label: L('المقاول / الكفيل', 'Contractor / sponsor'), f: e => esc(e.contractor || e.sponsor || '') },
      { key: 'start_date', label: L('من', 'From') }, { key: 'end_date', label: L('إلى', 'To') }, { key: 'salary', label: L('التكلفة الشهرية', 'Monthly cost'), num: true, sum: true }] : [{ key: 'contractor', label: L('المقاول', 'Contractor') }, { key: 'day_rate', label: L('اليومية', 'Day rate'), num: true }, { key: 'hour_rate', label: L('الساعة', 'Hour rate'), num: true, v: e => nz(e.hour_rate || nz(e.day_rate) / 9) }]),
    { key: 'drives', label: L('سواقة', 'Driving'), f: e => e.drives ? `🚗 ${expPill(e.licence_expiry) || ''}` : '' },
    { key: 'rate', label: L('تكلفة الساعة', 'Hourly cost'), num: true, v: e => e.emp_type === 'daily' ? nz(e.hour_rate || nz(e.day_rate) / 9) : wageOf(e) / HOURS_MONTH, f: e => `<span class="num">${fmt(e.emp_type === 'daily' ? nz(e.hour_rate || nz(e.day_rate) / 9) : wageOf(e) / HOURS_MONTH, 2)}</span>` }];
  const g = grid($('#em-g'), { cols, rows: [], onRow: e => editPerson(e, type) }); let cur = [];
  const filter = () => { const wp = $('#em-wp').value, h = $('#em-hs').value, q = $('#em-q').value.trim().toLowerCase(), inc = $('#em-in').checked;
    cur = emps.filter(e => (inc || (e.active && !e.terminated_at)) && (!wp || e.work_place === wp) && (!h || (type === 'staff' ? String(e.housing_id) === h : (e.contractor || e.sponsor) === h)) && (!q || [e.name, e.name_ar, e.emp_no, e.iqama_no, e.position, e.phone, e.contractor].some(v => String(v || '').toLowerCase().includes(q)))); g.set(cur); };
  ['em-wp', 'em-hs', 'em-in'].forEach(id => $('#' + id).onchange = filter); $('#em-q').oninput = filter;
  $('#em-new').onclick = () => editPerson(null, type);
  $('#em-xl').onclick = () => exportXlsx(cur, cols.map(c => ({ ...c, x: c.v })), T);
  filter();
}
pageEmployees = () => pagePeople('staff');
editEmployee = e => editPerson(e, e?.emp_type || 'staff');
async function editPerson(e, type) {
  type = e?.emp_type || type || 'staff';
  const hs = S._hs || await fetchAll(() => S.sb.from('housings').select('*')), v = k => esc(e?.[k] ?? ''), A = e?.allowances || {};
  if (!S._users) S._users = await fetchAll(() => S.sb.from('v_users').select('*')).catch(() => []);
  const m = modal({ wide: true, title: e ? `${e.name} — ${EMP_TYPE[type]}` : `${L('جديد', 'New')} — ${EMP_TYPE[type]}`, body: `<div class="form-grid">
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="e-ty">${Object.entries(EMP_TYPE).map(([k, t]) => `<option value="${k}" ${k === type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>${L('رقم الموظف (أوتوماتيك)', 'Employee No. (automatic)')}</label><input id="e-no" value="${v('emp_no')}" readonly placeholder="RF-…"></div><div class="field"><label>${L('رقم البصمة', 'Fingerprint No.')}</label><input id="e-fp" value="${v('fp_no')}"></div><div class="field span2"><label>${L('الاسم *', 'Name *')}</label><input id="e-name" value="${v('name')}"></div>
      <div class="field"><label>${L('الاسم بالعربي', 'Arabic name')}</label><input id="e-nar" value="${v('name_ar')}"></div><div class="field"><label>${L('الجنسية', 'Nationality')}</label><input id="e-nat" value="${v('nationality')}"></div>
      <div class="field"><label>${L('الوظيفة', 'Position')}</label><input id="e-pos" value="${v('position')}"></div>
      <div class="field"><label>${L('مكان الشغل', 'Work place')}</label><select id="e-wp">${Object.entries(WORK_PLACES).map(([k, t]) => `<option value="${k}" ${e?.work_place === k ? 'selected' : ''}>${L(t, k)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('الوردية (المصنع)', 'Shift (factory)')}</label><select id="e-sh"><option value="day">${L('صباحي 7–5', 'Day 07–17')}</option><option value="night" ${e?.shift === 'night' ? 'selected' : ''}>${L('ليلي 9م–6ص', 'Night 21–06')}</option></select></div>
      <div class="field"><label class="chk"><input type="checkbox" id="e-eng" ${e?.is_engineer ? 'checked' : ''}> ${L('مهندس (مفيش أوفر تايم)', 'Engineer (no overtime)')}</label></div>
      <div class="field"><label>${L('القسم', 'Department')}</label><input id="e-dp" value="${v('dept')}" list="dl-dp">${datalist('dl-dp', Object.values(DEPTS))}</div>
      <div class="field"><label>${L('التليفون', 'Phone')}</label><input id="e-ph" value="${v('phone')}"></div>
      <div class="field"><label>${L('رقم الإقامة', 'Iqama No.')}</label><input id="e-iq" value="${v('iqama_no')}"></div><div class="field"><label>${L('انتهاء الإقامة', 'Iqama expiry')}</label><input type="date" id="e-ie" value="${v('iqama_expiry')}"></div>
      <div class="field"><label>${L('رقم الجواز', 'Passport No.')}</label><input id="e-pp" value="${v('passport_no')}"></div>
      <div class="field"><label>${L('المسكن', 'Housing')}</label><select id="e-hs"><option value=""></option>${hs.map(h => `<option value="${h.id}" ${h.id === e?.housing_id ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('حساب البرنامج (لو عنده)', 'App account (if any)')}</label><select id="e-pr"><option value=""></option>${(S._users || []).map(u => `<option value="${u.id}" ${u.id === e?.profile_id ? 'selected' : ''}>${esc(u.full_name || u.id)}</option>`).join('')}</select></div></div>
    <div id="e-pay"></div>
    <h3 class="sec">🚗 ${L('السواقة', 'Driving')}</h3><div class="form-grid"><div class="field"><label class="chk"><input type="checkbox" id="e-dr" ${e?.drives ? 'checked' : ''}> ${L('معاه رخصة سواقة', 'Has a driving licence')}</label></div>
      <div class="field"><label>${L('رقم الرخصة', 'Licence no.')}</label><input id="e-ln" value="${v('licence_no')}"></div><div class="field"><label>${L('نوع الرخصة', 'Licence type')}</label><input id="e-lt" list="dl-lt" value="${v('licence_type')}">${datalist('dl-lt', LIC_TYPES)}</div>
      <div class="field"><label>${L('انتهاء الرخصة', 'Licence expiry')}</label><input type="date" id="e-le" value="${v('licence_expiry')}"></div><div class="field"><label>${L('صورة الرخصة', 'Licence photo')}</label><input type="file" id="e-lf" accept=".pdf,image/*"></div></div>
    <h3 class="sec">📎 ${L('المستندات', 'Documents')}</h3><div class="form-grid"><div class="field"><label>${L('الإقامة / الجواز', 'Iqama / passport')}</label><input type="file" id="e-f" multiple></div>
      ${type === 'staff' ? `<div class="field"><label>${L('العقد', 'Contract')}</label><input type="file" id="e-ct"></div><div class="field"><label>${L('الجوب أوفر', 'Job offer')}</label><input type="file" id="e-jo"></div>` : ''}
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="e-n" value="${v('notes')}"></div></div><div id="e-files"></div><div id="e-law"></div>`,
    foot: `${e && !e.terminated_at ? `<button class="btn red" id="e-term">⛔ ${L('إنهاء — غير موجود نهائياً', 'Terminate — gone for good')}</button>` : ''}${e?.terminated_at && isCEO() ? `<button class="btn ghost" id="e-back">↺ ${L('إرجاع', 'Restore')}</button>` : ''}
      ${type === 'staff' && e ? `<button class="btn ghost" id="e-ai">✨ ${L('اقرأ العقد / الجوب أوفر', 'Read contract / job offer')}</button>` : ''}<button class="btn green" id="e-ok">${L('حفظ', 'Save')}</button>` });
  const payBox = t => { $('#e-pay', m.el).innerHTML = t === 'staff' ? `<h3 class="sec">💵 ${L('الراتب والبدلات', 'Salary & allowances')}${e?.contract_status === 'manual_needed' ? ` <span class="pill out">${L('ادخلها يدوي — العقد مش مقروء', 'enter manually — contract not readable')}</span>` : ''}</h3><div class="form-grid">
      <div class="field"><label>${L('تاريخ التعيين', 'Hire date')}</label><input type="date" id="e-hd" value="${v('hire_date')}"></div><div class="field"><label>${L('الأساسي', 'Basic')}</label><input type="number" id="e-bs" value="${esc(e?.basic_salary ?? e?.salary ?? '')}"></div>
      ${Object.entries(ALW).map(([k, t2]) => `<div class="field"><label>${L('بدل', 'Allowance')} ${t2}</label><input type="number" data-al="${k}" value="${esc(A[k] ?? '')}"></div>`).join('')}
      <div class="field"><label>${L('رصيد إجازات افتتاحي (يوم)', 'Opening leave balance (days)')}</label><input type="number" id="e-lo" value="${esc(e?.leave_opening ?? 0)}"></div>
      <div class="field"><label>${L('الإجمالي الشهري', 'Monthly total')}</label><input id="e-tot" disabled></div></div>${e?.contract_terms ? `<p class="muted">${L('من العقد', 'From the contract')}: ${esc(JSON.stringify(e.contract_terms))}</p>` : ''}`
    : t === 'monthly' ? `<h3 class="sec">💵 ${L('التكلفة', 'Cost')}</h3><div class="form-grid"><div class="field"><label>${L('التكلفة الشهرية', 'Monthly cost')}</label><input type="number" id="e-sal" value="${v('salary')}"></div>
      <div class="field"><label>${L('الكفيل / المقاول', 'Sponsor / contractor')}</label><input id="e-ctr" value="${esc(e?.contractor || e?.sponsor || '')}"></div><div class="field"><label>${L('من', 'Start')}</label><input type="date" id="e-sd" value="${v('start_date')}"></div><div class="field"><label>${L('إلى', 'End')}</label><input type="date" id="e-ed" value="${v('end_date')}"></div></div>
      <p class="muted">${L('تكلفة الساعة = الشهري ÷', 'Hourly cost = monthly ÷')} ${HOURS_MONTH} ${L('ساعة', 'hours')}</p>`
    : `<h3 class="sec">💵 ${L('اليومية', 'Day rate')}</h3><div class="form-grid"><div class="field"><label>${L('اليومية SAR', 'Day rate SAR')}</label><input type="number" id="e-dy" value="${v('day_rate')}"></div><div class="field"><label>${L('الساعة SAR (اختياري)', 'Hour rate SAR (optional)')}</label><input type="number" id="e-hr" value="${v('hour_rate')}"></div>
      <div class="field"><label>${L('المقاول', 'Contractor')}</label><input id="e-ctr" value="${v('contractor')}"></div><div class="field"><label>${L('من', 'Start')}</label><input type="date" id="e-sd" value="${v('start_date')}"></div></div>`;
    const tot = () => { const t2 = $('#e-tot', m.el); if (t2) t2.value = money(nz($('#e-bs', m.el).value) + $$('[data-al]', m.el).reduce((a, x) => a + nz(x.value), 0)); };
    $$('#e-pay input', m.el).forEach(x => x.addEventListener('input', tot)); tot(); };
  payBox(type); $('#e-ty', m.el).onchange = ev => { type = ev.target.value; payBox(type); };
  if (e) { fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', 'HR').eq('job_id', e.id)).then(fs => { $('#e-files', m.el).innerHTML = filesHtml(fs); wireFiles(m.el, fs); }).catch(() => {});
    if (type === 'staff' && startOf(e)) { const lv = await fetchAll(() => S.sb.from('emp_leaves').select('days,kind').eq('employee_id', e.id)).catch(() => []); const li = leaveInfo(e, lv.filter(x => x.kind === 'annual').reduce((a, x) => a + nz(x.days), 0)), eo = eosCalc(e, today(), 'termination');
      $('#e-law', m.el).innerHTML = `<h3 class="sec">⚖ ${L('نظام العمل', 'Labour law')}</h3><div class="kpis"><div class="kpi"><div class="v num">${fmt(eo.years, 2)}</div><div class="l">${L('سنين الخدمة', 'Years of service')}</div></div>
        <div class="kpi"><div class="v num">${money(eo.full)}</div><div class="l">${L('مكافأة نهاية الخدمة (كاملة)', 'End-of-service award (full)')}</div></div><div class="kpi"><div class="v num">${money(eosCalc(e, today(), 'resign').amount)}</div><div class="l">${L('لو استقال النهارده', 'If he resigns today')}</div></div>
        <div class="kpi"><div class="v num">${fmt(li.balance, 1)}</div><div class="l">${L('رصيد الإجازة (يوم)', 'Leave balance (days)')} — ${li.rate}/${L('سنة', 'yr')}</div></div></div>`; } }
  const g = id => { const x = $('#' + id, m.el); return x ? (x.value.trim() || null) : undefined; };
  $('#e-ok', m.el).onclick = async () => {
    const row = { emp_type: type, emp_no: g('e-no'), name: g('e-name'), name_ar: g('e-nar'), nationality: g('e-nat'), position: g('e-pos'), fp_no: g('e-fp'), work_place: g('e-wp'), shift: g('e-sh'), is_engineer: $('#e-eng', m.el).checked, dept: g('e-dp'), phone: g('e-ph'),
      iqama_no: g('e-iq'), iqama_expiry: g('e-ie'), passport_no: g('e-pp'), housing_id: g('e-hs') ? Number(g('e-hs')) : null, profile_id: g('e-pr'), notes: g('e-n'),
      drives: $('#e-dr', m.el).checked, licence_no: g('e-ln'), licence_type: g('e-lt'), licence_expiry: g('e-le') };
    if (type === 'staff') { const al = {}; $$('[data-al]', m.el).forEach(x => { if (x.value !== '') al[x.dataset.al] = nz(x.value); }); Object.assign(row, { hire_date: g('e-hd'), basic_salary: Number(g('e-bs')) || null, allowances: al, leave_opening: nz(g('e-lo')) });
      row.salary = nz(row.basic_salary) + Object.values(al).reduce((a, x) => a + x, 0) || null; if (row.basic_salary && e?.contract_status === 'manual_needed') row.contract_status = 'manual'; }
    if (type === 'monthly') Object.assign(row, { salary: Number(g('e-sal')) || null, contractor: g('e-ctr'), sponsor: g('e-ctr'), start_date: g('e-sd'), end_date: g('e-ed') });
    if (type === 'daily') Object.assign(row, { day_rate: Number(g('e-dy')) || null, hour_rate: Number(g('e-hr')) || null, contractor: g('e-ctr'), start_date: g('e-sd') });
    if (!row.name) return toast(L('الاسم مطلوب', 'Name required'), true);
    if (row.drives && (!row.licence_no || !row.licence_expiry)) return toast(L('اكتب رقم الرخصة وتاريخ انتهائها', 'Enter the licence number and expiry'), true);
    if (!e) row.active = true;
    try { const { data, error } = e ? await S.sb.from('employees').update(row).eq('id', e.id).select().single() : await S.sb.from('employees').insert(row).select().single(); if (error) throw error;
      const up = async (sel, kind) => { const x = $(sel, m.el); const fs = x ? [...x.files] : []; if (fs.length) await attachFiles('HR', 'hr', fs, { job_id: data.id, kind }); };
      await up('#e-f', 'iqama'); await up('#e-lf', 'license'); await up('#e-ct', 'contract'); await up('#e-jo', 'offer');
      const hasDoc = ($('#e-ct', m.el)?.files.length || $('#e-jo', m.el)?.files.length); m.close(); toast(L('تم الحفظ', 'Saved')); S._pplAll = null;
      if (type === 'staff' && hasDoc) await readHrContract(data); go(S.page);
    } catch (x) { fail(x); } };
  if ($('#e-ai', m.el)) $('#e-ai', m.el).onclick = async () => { m.close(); await readHrContract(e); go(S.page); };
  if ($('#e-term', m.el)) $('#e-term', m.el).onclick = () => { m.close(); terminatePerson(e); };
  if ($('#e-back', m.el)) $('#e-back', m.el).onclick = async () => { await S.sb.from('employees').update({ active: true, terminated_at: null, term_kind: null, term_reason: null }).eq('id', e.id); m.close(); S._pplAll = null; go(S.page); };
}
// RAFCO AI reads the contract / job offer; the contract wins when it is better than the law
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
    await S.sb.from('employees').update(patch).eq('id', e.id); toast(L('اتقرا العقد واتملت البدلات ✔ — راجعها', 'Contract read and allowances filled ✔ — please review'));
  } catch (err) { await S.sb.from('employees').update({ contract_status: 'manual_needed' }).eq('id', e.id);
    await notify('hr', `📄 ${e.name}: ${L('مقدرتش أقرا العقد / الجوب أوفر — ادخل الراتب والبدلات يدوي', 'could not read the contract / job offer — enter salary and allowances manually')}`, { kind: 'hr' }); toast(L('مقدرتش أقرا العقد — ادخل البدلات يدوي', 'Could not read the contract — enter the allowances manually'), true); }
}
// "terminate — gone for good": archived, out of every picker; warnings for open custody, housing and dues
async function terminatePerson(e) {
  const [cus, dues, pr] = await Promise.all([fetchAll(() => S.sb.from('custody_items').select('id,name').eq('active', true).eq('employee_id', e.id)).catch(() => []),
    fetchAll(() => S.sb.from('labour_dues').select('id,status,lines').in('status', ['requested', 'acc_ok', 'approved'])).catch(() => []), fetchAll(() => S.sb.from('payroll_lines').select('id,payroll_id').eq('employee_id', e.id)).catch(() => [])]);
  const myDues = dues.filter(d => (d.lines || []).some(l => l.employee_id === e.id));
  const warn = [cus.length ? `🧰 ${cus.length} ${L('عهدة لسه معاه', 'custody items still with him')}: ${cus.map(c => c.name).join('، ')}` : '', e.housing_id ? `🏠 ${L('لسه مسجل في سكن', 'still registered in a housing')}` : '', myDues.length ? `💵 ${L('مستحقات يومية لسه ما اتصرفتش', 'daily dues not paid yet')}` : '', e.profile_id ? `👤 ${L('عنده حساب على البرنامج — الـ CEO لازم يوقفه', 'has an app account — the CEO must deactivate it')}` : ''].filter(Boolean);
  const m = modal({ title: `⛔ ${L('إنهاء', 'Terminate')} — ${e.name}`, body: `${warn.length ? `<div class="msg err">${warn.map(esc).join('<br>')}</div>` : ''}<div class="form-grid">
      <div class="field"><label>${L('النوع', 'Kind')}</label><select id="t-k">${Object.entries(TERM).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="t-d" value="${today()}"></div>
      <div class="field span2"><label>${L('السبب', 'Reason')} *</label><input id="t-r"></div></div><div id="t-eos"></div>`, foot: `<button class="btn red" id="t-ok">⛔ ${L('إنهاء نهائي', 'Terminate for good')}</button>` });
  const show = () => { if ((e.emp_type || 'staff') !== 'staff' || !startOf(e)) return; const x = eosCalc(e, $('#t-d', m.el).value, $('#t-k', m.el).value);
    $('#t-eos', m.el).innerHTML = `<p>⚖ ${L('مكافأة نهاية الخدمة', 'End-of-service award')}: <b class="num">${money(x.amount)}</b> SAR — ${fmt(x.years, 2)} ${L('سنة', 'yrs')} × ${L('أجر', 'wage')} ${money(x.wage)} — ${L('نسبة', 'factor')} ${fmt(x.factor * 100, 0)}%${e.contract_terms?.eos ? `<br><span class="muted">${L('العقد', 'Contract')}: ${esc(e.contract_terms.eos)}</span>` : ''}</p>`; };
  $('#t-k', m.el).onchange = show; $('#t-d', m.el).onchange = show; show();
  $('#t-ok', m.el).onclick = async () => { const r = $('#t-r', m.el).value.trim(); if (!r) return toast(L('اكتب السبب', 'Write the reason'), true);
    if (warn.length && !(await confirmBox(L('في حاجات مفتوحة على الشخص ده — تنهيه برضه؟', 'There are open items on this person — terminate anyway?')))) return;
    const { error } = await S.sb.from('employees').update({ active: false, terminated_at: $('#t-d', m.el).value, term_kind: $('#t-k', m.el).value, term_reason: r }).eq('id', e.id); if (error) return fail(error);
    if (cus.length) await notify('storekeeper', `⛔ ${e.name} ${L('اتعمله إنهاء — عنده عهدة لازم ترجع', 'was terminated — his custody must be returned')}: ${cus.map(c => c.name).join('، ')}`, { kind: 'custody' });
    if (e.profile_id) await notify('ceo', `⛔ ${e.name} ${L('اتعمله إنهاء في HR — اوقف حسابه على البرنامج', 'was terminated in HR — deactivate his app account')}`, { kind: 'hr' });
    m.close(); S._pplAll = null; toast(L('اتنهى واتشال من كل القوايم', 'Terminated and removed from all pickers')); go(S.page); };
}

// ======================================================================
//  D2. leave balances & end-of-service liability
// ======================================================================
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

// ======================================================================
//  D3. fingerprint attendance (note 20)
// ======================================================================
const ATT = { office: { start: 480, end: 1020, grace: 0 }, day: { start: 420, end: 1020, grace: 15 }, night: { start: 1260, end: 1800, grace: 15 } };
function tMin(v) {
  if (v === null || v === undefined) return null; if (typeof v === 'number') { if (v > 0 && v < 1) return Math.round(v * 1440); if (v >= 1 && v < 24) { const h = Math.floor(v); return h * 60 + Math.round((v - h) * 100); } return null; }
  const s = String(v).trim(); if (!s) return null; const m = s.match(/^(\d{1,2})[:.](\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
const mm2t = n => n == null ? '' : `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
function dateOf(v) { if (typeof v === 'number' && v > 30000) { const d = new Date(Math.round((v - 25569) * 864e5)); return d.toISOString().slice(0, 10); }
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
function attCompute(e, d, override) {
  const office = (e.work_place || 'office') === 'office', R = office ? ATT.office : ATT[e.shift === 'night' ? 'night' : 'day'], ot = !office && !e.is_engineer;
  let ci = d.in, co = d.out; if (!office && e.shift === 'night') { if (ci != null && ci < 720) ci += 1440; if (co != null && co < 900) co += 1440; }
  const sal = nz(e.salary || wageOf(e)), minRate = sal / 30 / 9 / 60, otRate = 10 / 60;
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
    <p class="muted">${L('المكتب 8–5 بدون سماحية (خصم بس). المصنع صباحي 7–5 وليلي 9م–6ص بسماحية 15 دقيقة وأوفر تايم ماعدا المهندسين (10 ريال للساعة). أي ملاحظة = مفيش خصم (HR يقدر يغيّر). مفيش بصمة دخول ولا ملاحظة = غياب يوم. دخول من غير خروج = بيتعلّم لـ HR من غير خصم. الدقيقة = الراتب ÷ 30 ÷ 9 ÷ 60.', 'Office 8–5, no grace (deductions only). Factory day 7–5 and night 9pm–6am, 15 min grace and overtime except engineers (10 SAR per hour). Any note = no deduction (HR can override). No clock-in and no note = absent day. Clock-in without clock-out = flagged for HR, no deduction. Minute = salary ÷ 30 ÷ 9 ÷ 60.')}</p>
    ${mo ? `<div class="po-docs"><span class="link" id="at-f">📎 ${esc(mo.file_name || L('الملف', 'File'))}</span> <span class="muted">${esc(mo.uploaded_by_name || '')} ${esc(String(mo.created_at).slice(0, 10))}</span></div>` : `<div class="msg wait">${L('لسه ما اترفعش شيت الشهر ده', 'The sheet for this month has not been uploaded')}</div>`}
    ${unmatched.length ? `<div class="msg err">⚠ ${unmatched.length} ${L('سطر لأرقام بصمة مش متسجلة في HR', 'rows for fingerprint numbers not registered in HR')}: ${[...new Set(unmatched.map(r => r.emp_no + ' ' + r.name))].slice(0, 12).map(esc).join('، ')}</div>` : ''}
    <div class="kpis"><div class="kpi"><div class="v num">${sum.length}</div><div class="l">${L('موظف', 'employees')}</div></div><div class="kpi"><div class="v num neg">${sum.reduce((a, s) => a + s.absent, 0)}</div><div class="l">${L('أيام غياب', 'absent days')}</div></div>
      <div class="kpi"><div class="v num">${sum.reduce((a, s) => a + s.flags, 0)}</div><div class="l">${L('محتاج مراجعة HR', 'to review by HR')}</div></div><div class="kpi"><div class="v num">${money(sum.reduce((a, s) => a + s.ded, 0))}</div><div class="l">${L('الخصومات', 'Deductions')}</div></div><div class="kpi"><div class="v num">${money(sum.reduce((a, s) => a + s.ot, 0))}</div><div class="l">${L('أوفر تايم', 'Overtime')}</div></div></div><div id="at-g"></div>`;
  $('#at-m').onchange = e => pageAttendance(e.target.value);
  if ($('#at-f')) $('#at-f').onclick = () => downloadPath(mo.file_path);
  grid($('#at-g'), { rows: sum, footer: true, onRow: s => attEmployee(en[s.id] || { id: s.id, name: s.name }, by[s.id], month), cols: [{ key: 'name', label: L('الاسم', 'Name') }, { key: 'wp', label: L('مكان الشغل', 'Work place'), f: s => esc(L(WORK_PLACES[s.wp] || s.wp || '', s.wp || '')) },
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
// 5+ consecutive absent days → HR is told to inform the manager and record the action
async function absenceScan(recs) {
  const by = {}; recs.filter(r => r.employee_id).forEach(r => (by[r.employee_id] = by[r.employee_id] || []).push(r));
  const ppl = await peopleAll();
  for (const [id, rs] of Object.entries(by)) { rs.sort((a, b) => a.day < b.day ? -1 : 1); let run = [];
    const flush = async () => { if (run.length >= 5) { const { error } = await S.sb.from('absence_cases').insert({ employee_id: Number(id), from_date: run[0].day, days: run.length, source: 'attendance', status: 'open' });
        if (!error) await notify('hr', `🚫 ${personName(ppl, id) || run[0].name}: ${L('غياب', 'absent')} ${run.length} ${L('أيام متتالية من', 'consecutive days from')} ${run[0].day} — ${L('بلّغ المدير وسجّل الإجراء', 'inform the manager and record the action')}`, { kind: 'hr_abs' }); } run = []; };
    for (const r of rs) { if (r.absent) run.push(r); else await flush(); } await flush(); }
}
// daily workers who disappear from the task logs for 5+ days
async function absenceScanDaily() {
  const ppl = (await peopleAll()).filter(p => p.emp_type === 'daily' && p.active !== false && !p.terminated_at); if (!ppl.length) return;
  const from = new Date(); from.setDate(from.getDate() - 30); const ws = await fetchAll(() => S.sb.from('stage_work').select('employee_id,work_date').gte('work_date', from.toISOString().slice(0, 10))).catch(() => []);
  const cases = await fetchAll(() => S.sb.from('absence_cases').select('employee_id,from_date,status')).catch(() => []);
  for (const p of ppl) { const last = ws.filter(w => w.employee_id === p.id).map(w => w.work_date).sort().pop(); if (!last) continue; const gap = -daysTo(last);
    if (gap >= 6 && !cases.some(c => c.employee_id === p.id && c.from_date > last)) { const d = new Date(last); d.setDate(d.getDate() + 1); const fd = d.toISOString().slice(0, 10);
      const { error } = await S.sb.from('absence_cases').insert({ employee_id: p.id, from_date: fd, days: gap - 1, source: 'task_logs', status: 'open' });
      if (!error) await notify('hr', `🚫 ${p.name}: ${L('مش ظاهر في أي شغل من', 'no recorded work since')} ${last} (${gap - 1} ${L('يوم', 'days')})`, { kind: 'hr_abs' }); } }
}

// ======================================================================
//  D4. payroll: HR → accounts → CEO → payment with slip
// ======================================================================
const PY_ST = { draft: [L('مسودة HR', 'HR draft'), 'gray'], hr_ok: [L('عند الحسابات', 'With accounts'), 'ret'], acc_ok: [L('عند الـ CEO', 'With the CEO'), 'ret'], approved: [L('معتمد — للصرف', 'Approved — to pay'), 'in'], paid: [L('اتصرف', 'Paid'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
async function pagePayroll() {
  const ps = await fetchAll(() => S.sb.from('payrolls').select('*').order('month', { ascending: false })).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>💵 ${L('مسير الرواتب', 'Payroll')}</h1><div class="grow"></div>${can.hr() ? `<input type="month" id="py-m" value="${today().slice(0, 7)}"><button class="btn green" id="py-new">⚙ ${L('اعمل مسير الشهر من البصمة', 'Generate from attendance')}</button>` : ''}</div>
    <p class="muted">${L('بيتعمل أوتوماتيك للموظفين على الكفالة والشهريين. العمالة اليومية بتتصرف من طلب "صرف مستحقات العمالة اليومية" في التركيب.', 'Generated for sponsored employees and monthly workers. Daily workers are paid from the installation "daily labour dues" request.')}</p><div id="py-g"></div>`;
  grid($('#py-g'), { rows: ps, footer: true, onRow: p => openPayroll(p.id), cols: [{ key: 'month', label: L('الشهر', 'Month'), f: p => `<b class="num">${esc(p.month)}</b>` }, { key: 'total', label: L('الصافي', 'Net'), num: true, sum: true },
    { key: 'status', label: L('الحالة', 'Status'), f: p => `<span class="pill ${PY_ST[p.status][1]}">${esc(PY_ST[p.status][0])}</span>` }, { key: 'hr_by_name', label: 'HR' }, { key: 'acc_by_name', label: L('الحسابات', 'Accounts') }, { key: 'ceo_by_name', label: 'CEO' }] });
  if ($('#py-new')) $('#py-new').onclick = async () => { const mon = $('#py-m').value; const ex = ps.find(p => p.month === mon);
    if (ex && ex.status !== 'draft') return toast(L('مسير الشهر ده اتبعت — الـ CEO بس يرجّعه', 'This payroll was already sent — only the CEO can step it back'), true);
    try { const id = await buildPayroll(mon, ex); openPayroll(id); } catch (e) { fail(e); } };
}
async function buildPayroll(mon, ex) {
  const [emps, att] = await Promise.all([fetchAll(() => S.sb.from('employees').select('*').in('emp_type', ['staff', 'monthly'])), fetchAll(() => S.sb.from('attendance_days').select('*').eq('month', mon)).catch(() => [])]);
  const m0 = mon + '-01', m1 = new Date(Number(mon.slice(0, 4)), Number(mon.slice(5, 7)), 0).toISOString().slice(0, 10);
  const live = emps.filter(e => (e.active || (e.terminated_at && e.terminated_at >= m0)) && (!startOf(e) || startOf(e) <= m1) && (!e.end_date || e.end_date >= m0));
  const lines = live.map(e => { const a = att.filter(r => r.employee_id === e.id), s = startOf(e), t = e.terminated_at || e.end_date;
    const from = s && s > m0 ? s : m0, to = t && t < m1 ? t : m1, days = Math.min(30, Math.round((new Date(to) - new Date(from)) / 864e5) + 1), f = days >= 28 ? 1 : days / 30;
    const basic = (e.emp_type === 'staff' ? basicOf(e) : nz(e.salary)) * f, alw = (e.emp_type === 'staff' && e.basic_salary ? alwSum(e) : 0) * f;
    const ded = a.reduce((x, r) => x + nz(r.deduct_amount), 0), ot = a.reduce((x, r) => x + nz(r.ot_amount), 0), r2 = v => Math.round(v * 100) / 100;
    return { employee_id: e.id, name: e.name, emp_type: e.emp_type, basic: r2(basic), allowances: r2(alw), overtime: r2(ot), deductions: r2(ded), net: r2(basic + alw + ot - ded), absent_days: a.filter(r => r.absent).length, late_min: a.reduce((x, r) => x + nz(r.late_min) + nz(r.early_min), 0), detail: { days, factor: f } }; });
  let id = ex?.id;
  if (!id) { const { data, error } = await S.sb.from('payrolls').insert({ month: mon, status: 'draft' }).select().single(); if (error) throw error; id = data.id; } else await S.sb.from('payroll_lines').delete().eq('payroll_id', id);
  if (lines.length) { const { error } = await S.sb.from('payroll_lines').insert(lines.map(l => ({ ...l, payroll_id: id }))); if (error) throw error; }
  await S.sb.from('payrolls').update({ total: Math.round(lines.reduce((a, l) => a + l.net, 0) * 100) / 100 }).eq('id', id); return id;
}
async function openPayroll(id) {
  const [{ data: p }, ls] = await Promise.all([S.sb.from('payrolls').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('payroll_lines').select('*').eq('payroll_id', id).order('name'))]);
  const hr = can.hr(), acc = can.acc() && ME().role !== 'admin' || ME().role === 'accountant', ceo = isCEO();
  const T = k => ls.reduce((a, l) => a + nz(l[k]), 0);
  const m = modal({ wide: true, title: `💵 ${L('مسير رواتب', 'Payroll')} ${p.month} — ${PY_ST[p.status][0]}`, body: `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('النوع', 'Type')}</th><th>${L('الأساسي', 'Basic')}</th><th>${L('البدلات', 'Allowances')}</th><th>${L('أوفر تايم', 'Overtime')}</th><th>${L('الخصومات', 'Deductions')}</th><th>${L('غياب', 'Absent')}</th><th>${L('الصافي', 'Net')}</th></tr></thead><tbody>
      ${ls.map(l => `<tr><td>${esc(l.name)}</td><td>${esc(EMP_TYPE_S[l.emp_type] || '')}</td><td class="num">${money(l.basic)}</td><td class="num">${money(l.allowances)}</td><td class="num">${money(l.overtime)}</td><td class="num neg">${nz(l.deductions) ? money(l.deductions) : ''}</td><td class="num">${l.absent_days || ''}</td><td class="num"><b>${money(l.net)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="2">${L('الإجمالي', 'Total')}</td><td class="num">${money(T('basic'))}</td><td class="num">${money(T('allowances'))}</td><td class="num">${money(T('overtime'))}</td><td class="num">${money(T('deductions'))}</td><td></td><td class="num">${money(T('net'))}</td></tr></tfoot></table></div>
      ${p.note ? `<div class="msg wait">${esc(p.note)}</div>` : ''}${p.slip_path ? `<p><span class="link" id="py-sl">🧾 ${L('إيصال التحويل', 'Transfer slip')} ${esc(p.slip_ref || '')}</span></p>` : ''}`,
    foot: `${hr && p.status === 'draft' ? `<button class="btn ghost" id="py-re">↻ ${L('إعادة الحساب', 'Recompute')}</button><button class="btn green" id="py-hr">✔ ${L('اعتماد HR — للحسابات', 'HR approve — to accounts')}</button>` : ''}
      ${(acc || ceo) && p.status === 'hr_ok' ? `<button class="btn red" id="py-x">✖ ${L('رجوع لـ HR', 'Back to HR')}</button><button class="btn green" id="py-acc">✔ ${L('اعتماد الحسابات — للـ CEO', 'Accounts approve — to the CEO')}</button>` : ''}
      ${ceo && p.status === 'acc_ok' ? `<button class="btn red" id="py-x">✖ ${L('رفض', 'Reject')}</button><button class="btn green" id="py-ceo">✔ ${L('اعتماد الـ CEO', 'CEO approve')}</button>` : ''}
      ${(acc || ceo) && p.status === 'approved' ? `<button class="btn green" id="py-pay">💳 ${L('صرف — ارفع إيصال التحويل', 'Pay — upload the transfer slip')}</button>` : ''}${ceo ? ceoBtn('payrolls', id) : ''}<button class="btn ghost" id="py-xl">${L('تصدير Excel', 'Export Excel')}</button>` });
  const set = async (patch, msg, who) => { const { error } = await S.sb.from('payrolls').update(patch).eq('id', id); if (error) return fail(error); if (who) await notify(who, `💵 ${L('مسير رواتب', 'Payroll')} ${p.month}: ${msg}`, { kind: 'payroll' }); m.close(); refreshInbox(); go(S.page); };
  const on = (s, f) => { const b = $(s, m.el); if (b) b.onclick = f; };
  on('#py-sl', () => downloadPath(p.slip_path));
  on('#py-re', async () => { await buildPayroll(p.month, p); m.close(); openPayroll(id); });
  on('#py-hr', () => set({ status: 'hr_ok', hr_by_name: myName(), hr_at: new Date().toISOString() }, L('محتاج اعتماد الحسابات', 'needs accounts approval'), 'accountant'));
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
            const { data: mv } = await S.sb.from('acc_moves').insert({ name: nm, move_type: 'entry', journal_id: bank.id, move_date: d, state: 'posted', amount_untaxed: amt, amount_total: amt, ref: `Payroll ${p.month} — ${r}`, attachment: sl, slip_ref: r }).select().single();
            if (mv) await S.sb.from('acc_lines').insert([{ move_id: mv.id, account_id: exp.id, label: `Payroll ${p.month}`, debit: amt, credit: 0, line_date: d }, { move_id: mv.id, account_id: bank.default_account_id, label: `Payroll ${p.month}`, debit: 0, credit: amt, line_date: d }]); } } catch (e2) { console.warn(e2); }
        await S.sb.from('payrolls').update({ status: 'paid', paid_by_name: myName(), paid_at: new Date().toISOString(), slip_path: sl, slip_ref: r }).eq('id', id); f.close(); toast(L('اتصرف ✔', 'Paid ✔')); refreshInbox(); go(S.page); } catch (e) { fail(e); } }; });
}

// ======================================================================
//  D5. housing: supervisor (حكمدار) and appliances as custody on him (note 21)
// ======================================================================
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

// ======================================================================
//  D6. HR alerts: licences, iqamas, absence cases, terminated people with open items
// ======================================================================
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
Object.assign(PAGES, { hr_monthly: { t: 'الشهريين (غير الكفالة)', ico: '🗓', r: () => pagePeople('monthly'), g: 'hr' }, hr_daily: { t: 'العمالة اليومية', ico: '👷', r: () => pagePeople('daily'), g: 'hr' },
  hr_att: { t: 'الحضور والبصمة', ico: '🕘', r: () => pageAttendance(), g: 'hr' }, hr_payroll: { t: 'مسير الرواتب', ico: '💵', r: () => pagePayroll(), g: 'hr' }, hr_law: { t: 'الإجازات ونهاية الخدمة', ico: '⚖', r: () => pageLeaveEos(), g: 'hr' }, hr_alerts: { t: 'تنبيهات HR', ico: '🔔', r: () => pageHrAlerts(), g: 'hr' } });
if (PAGES.hr_emps) PAGES.hr_emps.t = 'الموظفين';
MODULES.acc.roles = [...new Set([...(MODULES.acc.roles || []), 'accountant'])];
// accounts sees payroll too
PAGES.acc_payroll = { t: 'مسير الرواتب', ico: '💵', r: () => pagePayroll(), g: 'acc' };
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base(); const q = async fn => { try { return await fn(); } catch (e) { return []; } }; const role = ME().role, adm = isCEO();
    if (adm || ['hr', 'accountant'].includes(role)) { const ps = await q(() => fetchAll(() => S.sb.from('payrolls').select('id,month,status').in('status', ['draft', 'hr_ok', 'acc_ok', 'approved'])));
      ps.filter(p => (role === 'hr' && p.status === 'draft') || (role === 'accountant' && ['hr_ok', 'approved'].includes(p.status)) || (adm && p.status === 'acc_ok')).forEach(p => out.items.push([role === 'accountant' ? 'acc' : 'hr', '—', `💵 ${L('مسير رواتب', 'Payroll')} ${p.month}: ${PY_ST[p.status][0]}`, 'payroll', p.id])); }
    if (adm || role === 'hr') { const es = await q(() => fetchAll(() => S.sb.from('employees').select('id,name,drives,licence_expiry,active,terminated_at,contract_status').eq('active', true)));
      es.filter(e => e.drives && e.licence_expiry && daysTo(e.licence_expiry) <= 30).forEach(e => out.items.push(['hr', '—', `🚗 ${e.name}: ${L('رخصة السواقة بتنتهي', 'driving licence expires')} ${e.licence_expiry}`, 'hrpage', 'hr_alerts']));
      (await q(() => fetchAll(() => S.sb.from('absence_cases').select('id,employee_id,days,from_date').eq('status', 'open')))).forEach(c => out.items.push(['hr', '—', `🚫 ${es.find(e => e.id === c.employee_id)?.name || ''}: ${c.days} ${L('أيام غياب من', 'days absent from')} ${c.from_date}`, 'hrpage', 'hr_alerts']));
      const hs = await q(() => fetchAll(() => S.sb.from('housings').select('id,name,lease_end').not('lease_end', 'is', null)));
      hs.filter(h => daysTo(h.lease_end) <= 30).forEach(h => out.items.push(['hr', '—', `📅 ${h.name}: ${L('عقد الإيجار بينتهي', 'lease ends')} ${h.lease_end} — ${L('جدد', 'renew')}`, 'hrpage', 'hr_housing'])); }
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length; return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'payroll') { await go(ME().role === 'accountant' ? 'acc_payroll' : 'hr_payroll'); return openPayroll(it[4]); } if (it[3] === 'hrpage') return go(it[4]); return ob(it); };
}
