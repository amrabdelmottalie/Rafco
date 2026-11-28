/* RAFCO ERP — HR (note 16) and Project / Cost Control (note 17) */
'use strict';
const HOURS_MONTH = 234;                       // 9 h × 6 days × 52 weeks / 12
const WORK_PLACES = { factory: 'المصنع', office: 'المكتب', installation: 'التركيبات', site: 'الموقع' };
can.hr = () => ['hr', 'admin'].includes(S.profile?.role);
can.pc = () => ['admin', 'pm', 'hr', 'accountant', 'dept_head'].includes(S.profile?.role);
const daysTo = d => d ? Math.round((new Date(d) - new Date(today())) / 864e5) : null;
const expPill = d => { const n = daysTo(d); if (n === null) return ''; return `<span class="pill ${n < 0 ? 'out' : n <= 30 ? 'ret' : 'in'}">${esc(d)}${n < 0 ? ' — ' + L('منتهية', 'expired') : n <= 30 ? ' — ' + L('باقي ', '') + n + L(' يوم', ' days left') : ''}</span>`; };

MODULES.hr = { ar: 'الموارد البشرية', en: 'HR', ico: '👥', color: '#9d174d', roles: ['hr'], soon: [] };
MODULES.pc = { ar: 'بروجكت / كوست كنترول', en: 'Project / Cost Control', ico: '⏱', color: '#a16207', roles: ['pm', 'hr', 'accountant', 'dept_head'], soon: [] };
{ // tiles order: … Store, Procurement, HR, Project/Cost Control, Accounting
  const ent = Object.entries(MODULES); for (const [k] of ent) delete MODULES[k];
  for (const [k, v] of ent) { if (k === 'acc') { MODULES.hr = ent.find(x => x[0] === 'hr')[1]; MODULES.pc = ent.find(x => x[0] === 'pc')[1]; } if (k !== 'hr' && k !== 'pc') MODULES[k] = v; }
}

// ---------------- employees ----------------
async function pageEmployees() {
  const [emps, hs] = await Promise.all([fetchAll(() => S.sb.from('employees').select('*').order('name')), fetchAll(() => S.sb.from('housings').select('*').order('name'))]);
  S._hs = hs;
  const exp = emps.filter(e => e.active && daysTo(e.iqama_expiry) !== null && daysTo(e.iqama_expiry) <= 30);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('الموظفين', 'Employees')}</h1><div class="grow"></div><button class="btn green" id="em-new">+ ${L('موظف', 'Employee')}</button><button class="btn ghost" id="em-xl">${L('تصدير Excel', 'Export Excel')}</button></div>
    ${exp.length ? `<div class="msg wait">⚠ ${exp.length} ${L('إقامة منتهية أو هتنتهي خلال 30 يوم', 'iqamas expired or expiring within 30 days')}: ${exp.map(e => esc(e.name)).join('، ')}</div>` : ''}
    <div class="kpis">${Object.entries(WORK_PLACES).map(([k, v]) => `<div class="kpi" data-wp="${k}" style="cursor:pointer"><div class="v num">${emps.filter(e => e.active && e.work_place === k).length}</div><div class="l">${L(v, k)}</div></div>`).join('')}
      <div class="kpi"><div class="v num">${money(emps.filter(e => e.active).reduce((a, e) => a + nz(e.salary), 0))}</div><div class="l">${L('إجمالي الرواتب الشهرية', 'Monthly payroll')}</div></div></div>
    <div class="filters"><div><label>${L('مكان الشغل', 'Work place')}</label><select id="em-wp"><option value="">${L('الكل', 'All')}</option>${Object.entries(WORK_PLACES).map(([k, v]) => `<option value="${k}">${L(v, k)}</option>`).join('')}</select></div>
      <div><label>${L('القسم', 'Department')}</label><select id="em-dp"><option value="">${L('الكل', 'All')}</option>${[...new Set(emps.map(e => e.dept).filter(Boolean))].map(d => `<option>${esc(d)}</option>`).join('')}</select></div>
      <div><label>${L('المسكن', 'Housing')}</label><select id="em-hs"><option value="">${L('الكل', 'All')}</option>${hs.map(h => `<option value="${h.id}">${esc(h.name)}</option>`).join('')}</select></div>
      <div><label>${L('بحث', 'Search')}</label><input type="search" id="em-q"></div><div><label class="chk"><input type="checkbox" id="em-in"> ${L('يشمل غير النشطين', 'Include inactive')}</label></div></div><div id="em-g"></div>`;
  const hn = Object.fromEntries(hs.map(h => [h.id, h.name]));
  const cols = [{ key: 'emp_no', label: L('الرقم', 'No.') }, { key: 'name', label: L('الاسم', 'Name') }, { key: 'position', label: L('الوظيفة', 'Position') },
    { key: 'work_place', label: L('مكان الشغل', 'Work place'), f: e => esc(L(WORK_PLACES[e.work_place] || e.work_place || '', e.work_place || '')) }, { key: 'dept', label: L('القسم', 'Dept') },
    { key: 'nationality', label: L('الجنسية', 'Nationality') }, { key: 'iqama_no', label: L('الإقامة', 'Iqama') }, { key: 'iqama_expiry', label: L('انتهاء الإقامة', 'Iqama expiry'), f: e => expPill(e.iqama_expiry) },
    { key: 'housing', label: L('المسكن', 'Housing'), f: e => esc(hn[e.housing_id] || '') }, { key: 'salary', label: L('الراتب', 'Salary'), num: true, sum: true },
    { key: 'rate', label: L('تكلفة الساعة', 'Hourly cost'), num: true, v: e => nz(e.salary) / HOURS_MONTH, f: e => `<span class="num">${fmt(nz(e.salary) / HOURS_MONTH, 2)}</span>` }];
  const g = grid($('#em-g'), { cols, rows: [], onRow: e => editEmployee(e) });
  let cur = [];
  const filter = () => { const wp = $('#em-wp').value, dp = $('#em-dp').value, h = $('#em-hs').value, q = $('#em-q').value.trim().toLowerCase(), inc = $('#em-in').checked;
    cur = emps.filter(e => (inc || e.active) && (!wp || e.work_place === wp) && (!dp || e.dept === dp) && (!h || String(e.housing_id) === h) && (!q || [e.name, e.name_ar, e.emp_no, e.iqama_no, e.position, e.phone].some(v => String(v || '').toLowerCase().includes(q)))); g.set(cur); };
  ['em-wp', 'em-dp', 'em-hs', 'em-in'].forEach(id => $('#' + id).onchange = filter); $('#em-q').oninput = filter;
  $$('[data-wp]').forEach(k => k.onclick = () => { $('#em-wp').value = k.dataset.wp; filter(); });
  $('#em-new').onclick = () => editEmployee(null);
  $('#em-xl').onclick = () => exportXlsx(cur, cols.map(c => ({ ...c, x: c.key === 'housing' ? e => hn[e.housing_id] || '' : c.v })), 'Employees');
  filter();
}
function editEmployee(e) {
  const hs = S._hs || [], v = k => esc(e?.[k] ?? '');
  const m = modal({ wide: true, title: e ? e.name : L('موظف جديد', 'New employee'), body: `<div class="form-grid">
      <div class="field"><label>${L('رقم الموظف', 'Emp. No.')}</label><input id="e-no" value="${v('emp_no')}"></div><div class="field span2"><label>${L('الاسم *', 'Name *')}</label><input id="e-name" value="${v('name')}"></div>
      <div class="field"><label>${L('الاسم بالعربي', 'Arabic name')}</label><input id="e-nar" value="${v('name_ar')}"></div><div class="field"><label>${L('الجنسية', 'Nationality')}</label><input id="e-nat" value="${v('nationality')}"></div>
      <div class="field"><label>${L('الوظيفة (Position)', 'Position')}</label><input id="e-pos" value="${v('position')}"></div>
      <div class="field"><label>${L('مكان الشغل', 'Work place')}</label><select id="e-wp">${Object.entries(WORK_PLACES).map(([k, t]) => `<option value="${k}" ${e?.work_place === k ? 'selected' : ''}>${L(t, k)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('القسم', 'Department')}</label><input id="e-dp" value="${v('dept')}" list="dl-dp">${datalist('dl-dp', Object.values(DEPTS))}</div>
      <div class="field"><label>${L('التليفون', 'Phone')}</label><input id="e-ph" value="${v('phone')}"></div><div class="field"><label>${L('تاريخ التعيين', 'Hire date')}</label><input type="date" id="e-hd" value="${v('hire_date')}"></div>
      <div class="field"><label>${L('رقم الإقامة', 'Iqama No.')}</label><input id="e-iq" value="${v('iqama_no')}"></div><div class="field"><label>${L('انتهاء الإقامة', 'Iqama expiry')}</label><input type="date" id="e-ie" value="${v('iqama_expiry')}"></div>
      <div class="field"><label>${L('رقم الجواز', 'Passport No.')}</label><input id="e-pp" value="${v('passport_no')}"></div>
      <div class="field"><label>${L('الراتب الشهري SAR', 'Monthly salary SAR')}</label><input id="e-sal" type="number" value="${v('salary')}"></div>
      <div class="field"><label>${L('المسكن', 'Housing')}</label><select id="e-hs"><option value=""></option>${hs.map(h => `<option value="${h.id}" ${h.id === e?.housing_id ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('حساب البرنامج (لو عنده)', 'App account (if any)')}</label><select id="e-pr"><option value=""></option>${(S._users || []).map(u => `<option value="${u.id}" ${u.id === e?.profile_id ? 'selected' : ''}>${esc(u.full_name || u.id)}</option>`).join('')}</select></div>
      <div class="field"><label class="chk"><input type="checkbox" id="e-act" ${!e || e.active ? 'checked' : ''}> ${L('نشط', 'Active')}</label></div>
      <div class="field span2"><label>${L('صورة الإقامة / الجواز', 'Iqama / passport copy')}</label><input type="file" id="e-f" multiple></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="e-n" value="${v('notes')}"></div></div><div id="e-files"></div>
      <p class="muted">${L('تكلفة الساعة = الراتب ÷ ', 'Hourly cost = salary ÷ ')}${HOURS_MONTH} ${L('ساعة (9 ساعات × 6 أيام)', 'hours (9 h × 6 days)')}</p>`,
    foot: `${e ? `<button class="btn red" id="e-del">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="e-ok">${L('حفظ', 'Save')}</button>` });
  if (!S._users) fetchAll(() => S.sb.from('v_users').select('*')).then(u => { S._users = u; });
  if (e) fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', 'HR').eq('job_id', e.id)).then(fs => { $('#e-files', m.el).innerHTML = filesHtml(fs); wireFiles(m.el, fs); }).catch(() => {});
  $('#e-ok', m.el).onclick = async () => {
    const g = id => $('#' + id, m.el).value.trim() || null;
    const row = { emp_no: g('e-no'), name: g('e-name'), name_ar: g('e-nar'), nationality: g('e-nat'), position: g('e-pos'), work_place: g('e-wp'), dept: g('e-dp'), phone: g('e-ph'), hire_date: g('e-hd'),
      iqama_no: g('e-iq'), iqama_expiry: g('e-ie'), passport_no: g('e-pp'), salary: Number(g('e-sal')) || null, housing_id: g('e-hs') ? Number(g('e-hs')) : null, profile_id: g('e-pr'), active: $('#e-act', m.el).checked, notes: g('e-n') };
    if (!row.name) return toast(L('الاسم مطلوب', 'Name required'), true);
    const { data, error } = e ? await S.sb.from('employees').update(row).eq('id', e.id).select().single() : await S.sb.from('employees').insert(row).select().single(); if (error) return fail(error);
    const fs = [...$('#e-f', m.el).files]; if (fs.length) try { await attachFiles('HR', 'hr', fs, { job_id: data.id, kind: 'iqama' }); } catch (x) { fail(x); }
    m.close(); toast(L('تم الحفظ', 'Saved')); go('hr_emps');
  };
  if (e) $('#e-del', m.el).onclick = async () => { if (!(await confirmBox(L('حذف الموظف؟', 'Delete employee?')))) return; const { error } = await S.sb.from('employees').delete().eq('id', e.id); if (error) return fail(error); m.close(); go('hr_emps'); };
}

// ---------------- housing ----------------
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
  if (h) $('#h-del', m.el).onclick = async () => { if (!(await confirmBox(L('حذف المسكن؟', 'Delete housing?')))) return; const { error } = await S.sb.from('housings').delete().eq('id', h.id); if (error) return fail(error); m.close(); go('hr_housing'); };
}

// ---------------- vehicles ----------------
async function pageVehicles() {
  const [vs, emps] = await Promise.all([fetchAll(() => S.sb.from('vehicles').select('*').order('plate')), fetchAll(() => S.sb.from('v_people').select('id,name'))]);
  S._people = emps; const en = Object.fromEntries(emps.map(e => [e.id, e.name]));
  $('#page').innerHTML = `<div class="page-head"><h1>${L('المركبات', 'Vehicles')}</h1><div class="grow"></div><button class="btn green" id="vh-new">+ ${L('مركبة', 'Vehicle')}</button></div><div id="vh-g"></div>`;
  grid($('#vh-g'), { rows: vs, onRow: v => editVehicle(v), footer: true, cols: [{ key: 'plate', label: L('رقم اللوحة', 'Plate'), f: v => `<b>${esc(v.plate)}</b>` }, { key: 'make_model', label: L('النوع / الموديل', 'Make / model') },
    { key: 'year', label: L('السنة', 'Year') }, { key: 'drv', label: L('السواق', 'Driver'), f: v => esc(en[v.driver_emp_id] || '') }, { key: 'reg_expiry', label: L('انتهاء الاستمارة', 'Registration expiry'), f: v => expPill(v.reg_expiry) },
    { key: 'insurance_expiry', label: L('انتهاء التأمين', 'Insurance expiry'), f: v => expPill(v.insurance_expiry) }] });
  $('#vh-new').onclick = () => editVehicle(null);
}
function editVehicle(v) {
  const m = modal({ title: v ? v.plate : L('مركبة جديدة', 'New vehicle'), body: `<div class="form-grid"><div class="field"><label>${L('رقم اللوحة *', 'Plate *')}</label><input id="v-p" value="${esc(v?.plate || '')}"></div>
      <div class="field"><label>${L('النوع / الموديل', 'Make / model')}</label><input id="v-m" value="${esc(v?.make_model || '')}"></div><div class="field"><label>${L('السنة', 'Year')}</label><input id="v-y" type="number" value="${esc(v?.year || '')}"></div>
      <div class="field"><label>${L('السواق', 'Driver')}</label><select id="v-d"><option value=""></option>${(S._people || []).map(e => `<option value="${e.id}" ${e.id === v?.driver_emp_id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('انتهاء الاستمارة', 'Registration expiry')}</label><input type="date" id="v-r" value="${esc(v?.reg_expiry || '')}"></div><div class="field"><label>${L('انتهاء التأمين', 'Insurance expiry')}</label><input type="date" id="v-i" value="${esc(v?.insurance_expiry || '')}"></div>
      <div class="field"><label>${L('صورة الرخصة', 'License copy')}</label><input type="file" id="v-lf"></div><div class="field"><label>${L('صورة الاستمارة', 'Registration copy')}</label><input type="file" id="v-rf"></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="v-n" value="${esc(v?.notes || '')}"></div></div><div id="v-files"></div>`,
    foot: `${v ? `<button class="btn red" id="v-del">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="v-ok">${L('حفظ', 'Save')}</button>` });
  if (v) fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', 'HR').eq('job_id', -v.id)).then(fs => { $('#v-files', m.el).innerHTML = filesHtml(fs); wireFiles(m.el, fs); }).catch(() => {});
  $('#v-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim() || null;
    const row = { plate: g('v-p'), make_model: g('v-m'), year: Number(g('v-y')) || null, driver_emp_id: g('v-d') ? Number(g('v-d')) : null, reg_expiry: g('v-r'), insurance_expiry: g('v-i'), notes: g('v-n') };
    if (!row.plate) return toast(L('رقم اللوحة مطلوب', 'Plate required'), true);
    const { data, error } = v ? await S.sb.from('vehicles').update(row).eq('id', v.id).select().single() : await S.sb.from('vehicles').insert(row).select().single(); if (error) return fail(error);
    try { const lf = $('#v-lf', m.el).files[0], rf = $('#v-rf', m.el).files[0];
      if (lf) await attachFiles('HR', 'hr', [lf], { job_id: -data.id, kind: 'license' }); if (rf) await attachFiles('HR', 'hr', [rf], { job_id: -data.id, kind: 'registration' }); } catch (x) { fail(x); }
    m.close(); go('hr_vehicles'); };
  if (v) $('#v-del', m.el).onclick = async () => { if (!(await confirmBox(L('حذف المركبة؟', 'Delete vehicle?')))) return; await S.sb.from('vehicles').delete().eq('id', v.id); m.close(); go('hr_vehicles'); };
}
Object.assign(KIND_AR, { iqama: L('إقامة / جواز', 'Iqama / passport'), license: L('رخصة', 'License'), registration: L('استمارة', 'Registration') });
Object.assign(PAGES, { hr_emps: { t: 'الموظفين', ico: '👤', r: () => pageEmployees(), g: 'hr' }, hr_housing: { t: 'المساكن', ico: '🏠', r: () => pageHousing(), g: 'hr' }, hr_vehicles: { t: 'المركبات', ico: '🚗', r: () => pageVehicles(), g: 'hr' } });

// ======================================================================
//  Project / Cost Control: hours per person per project and their cost
// ======================================================================
async function pcData(month) {
  const from = month + '-01', to = new Date(new Date(from).getFullYear(), new Date(from).getMonth() + 1, 1).toISOString().slice(0, 10);
  const [hrs, emps] = await Promise.all([fetchAll(() => S.sb.from('work_hours').select('*').gte('work_date', from).lt('work_date', to).order('work_date')),
    can.hr() || S.profile.role === 'accountant' ? fetchAll(() => S.sb.from('employees').select('id,name,salary,profile_id,work_place')).catch(() => []) : Promise.resolve([])]);
  const rateOf = h => { const e = emps.find(x => (h.employee_id && x.id === h.employee_id) || (h.person_id && x.profile_id === h.person_id)); return e && e.salary ? nz(e.salary) / HOURS_MONTH : null; };
  hrs.forEach(h => { h.rate = rateOf(h); h.cost = h.rate === null ? null : h.rate * nz(h.hours); });
  return { hrs, emps, showCost: emps.length > 0 };
}
async function pagePcHours() {
  const month = S._pcm || today().slice(0, 7);
  const [{ hrs, showCost }, people] = await Promise.all([pcData(month), fetchAll(() => S.sb.from('v_people').select('*').eq('active', true).order('name')).catch(() => [])]);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('ساعات العمل', 'Work hours')}</h1><div class="grow"></div><button class="btn green" id="ph-new">+ ${L('تسجيل ساعات', 'Log hours')}</button></div>
    <div class="filters"><div><label>${L('الشهر', 'Month')}</label><input type="month" id="ph-m" value="${month}"></div><div><label>${L('المشروع', 'Project')}</label><select id="ph-p">${projOptions('')}</select></div>
      <div><label>${L('الشخص', 'Person')}</label><select id="ph-u"><option value="">${L('الكل', 'All')}</option>${[...new Set(hrs.map(h => h.person_name))].sort().map(n => `<option>${esc(n)}</option>`).join('')}</select></div></div><div id="ph-g"></div>
    <p class="muted">${L('ساعات المهندسين بتتسجل أوتوماتيك لما يسلّم الشغل. عمال المصنع والتركيب بيتسجلوا هنا يومياً.', 'Engineers’ hours are logged automatically on submission; factory and site staff are logged here.')}</p>`;
  const g = grid($('#ph-g'), { rows: [], footer: true, cols: [{ key: 'work_date', label: L('التاريخ', 'Date'), f: h => `<span class="num">${esc(h.work_date)}</span>` }, { key: 'person_name', label: L('الشخص', 'Person') },
    { key: 'project_no', label: L('المشروع', 'Project'), f: h => `<span class="ltr">${esc(h.project_no || '')}</span>` }, { key: 'stage', label: L('المرحلة', 'Stage'), f: h => esc(STAGES[h.stage] ? L(STAGES[h.stage].ar, STAGES[h.stage].en) : h.stage || '') },
    { key: 'hours', label: L('الساعات', 'Hours'), num: true, sum: true }].concat(showCost ? [{ key: 'cost', label: L('التكلفة SAR', 'Cost SAR'), num: true, sum: true }] : []).concat([{ key: 'note', label: L('ملاحظات', 'Notes') }]) });
  const filter = () => { const p = $('#ph-p').value, u = $('#ph-u').value; g.set(hrs.filter(h => (!p || h.project_no === p) && (!u || h.person_name === u))); };
  $('#ph-p').onchange = filter; $('#ph-u').onchange = filter; $('#ph-m').onchange = e => { S._pcm = e.target.value; go('pc_hours'); }; filter();
  $('#ph-new').onclick = () => {
    const m = modal({ title: L('تسجيل ساعات عمل', 'Log work hours'), body: `<div class="form-grid"><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="lh-d" value="${today()}"></div>
        <div class="field span2"><label>${L('الشخص', 'Person')}</label><select id="lh-e">${people.map(e => `<option value="${e.id}">${esc(e.name)} — ${esc(e.position || '')}</option>`).join('')}</select></div>
        <div class="field"><label>${L('المشروع', 'Project')}</label><select id="lh-p">${projOptions('', false)}</select></div>
        <div class="field"><label>${L('المرحلة', 'Stage')}</label><select id="lh-s">${Object.entries(STAGES).map(([k, s]) => `<option value="${k}">${L(s.ar, s.en)}</option>`).join('')}</select></div>
        <div class="field"><label>${L('الساعات', 'Hours')}</label><input type="number" id="lh-h" value="9" step="0.5"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="lh-n"></div></div>`,
      foot: `<button class="btn green" id="lh-ok">${L('حفظ', 'Save')}</button>` });
    $('#lh-ok', m.el).onclick = async () => { const e = people.find(x => String(x.id) === $('#lh-e', m.el).value); if (!e) return toast(L('اختار الشخص', 'Choose the person'), true);
      const { error } = await S.sb.from('work_hours').insert({ work_date: $('#lh-d', m.el).value, employee_id: e.id, person_id: e.profile_id || null, person_name: e.name, project_no: $('#lh-p', m.el).value || null,
        stage: $('#lh-s', m.el).value, hours: Number($('#lh-h', m.el).value) || 0, note: $('#lh-n', m.el).value.trim() || null }); if (error) return fail(error); m.close(); go('pc_hours'); };
  };
}
async function pagePcCost() {
  const month = S._pcm || today().slice(0, 7);
  const { hrs, emps, showCost } = await pcData(month);
  const byP = {}, byJ = {};
  hrs.forEach(h => { const p = byP[h.person_name] = byP[h.person_name] || { name: h.person_name, hours: 0, cost: 0, projects: new Set() }; p.hours += nz(h.hours); p.cost += nz(h.cost); if (h.project_no) p.projects.add(h.project_no);
    const k = h.project_no || '—'; const j = byJ[k] = byJ[k] || { project_no: k, hours: 0, cost: 0, people: new Set(), st: {} }; j.hours += nz(h.hours); j.cost += nz(h.cost); j.people.add(h.person_name); j.st[h.stage] = (j.st[h.stage] || 0) + nz(h.hours); });
  if (showCost) emps.forEach(e => { if (!byP[e.name] && e.salary) byP[e.name] = { name: e.name, hours: 0, cost: 0, projects: new Set() }; });
  $('#page').innerHTML = `<div class="page-head"><h1>${L('بروجكت / كوست كنترول', 'Project / Cost Control')}</h1><div class="grow"></div><input type="month" id="pc-m" value="${month}"></div>
    <div class="kpis"><div class="kpi"><div class="v num">${fmt(hrs.reduce((a, h) => a + nz(h.hours), 0))}</div><div class="l">${L('ساعات الشهر', 'Hours this month')}</div></div>
      ${showCost ? `<div class="kpi"><div class="v num">${money(hrs.reduce((a, h) => a + nz(h.cost), 0))}</div><div class="l">${L('تكلفة العمالة SAR', 'Labour cost SAR')}</div></div>` : ''}
      <div class="kpi"><div class="v num">${HOURS_MONTH}</div><div class="l">${L('ساعات الشهر المتاحة للفرد (9×6)', 'Available hours per person (9×6)')}</div></div></div>
    <h3 class="sec">${L('لكل شخص', 'Per person')}</h3><div id="pc-p"></div><h3 class="sec">${L('لكل مشروع', 'Per project')}</h3><div id="pc-j"></div>`;
  $('#pc-m').onchange = e => { S._pcm = e.target.value; go('pc_cost'); };
  grid($('#pc-p'), { rows: Object.values(byP).sort((a, b) => b.hours - a.hours), footer: true, cols: [{ key: 'name', label: L('الشخص', 'Person') }, { key: 'hours', label: L('الساعات', 'Hours'), num: true, sum: true },
    { key: 'util', label: L('الاستغلال', 'Utilisation'), f: p => pbar(p.hours / HOURS_MONTH * 100, 100) }, { key: 'free', label: L('ساعات فاضية / زيادة', 'Idle / overtime'), f: p => `<span class="num ${p.hours > HOURS_MONTH ? 'neg' : ''}">${fmt(HOURS_MONTH - p.hours)}</span>` },
    { key: 'np', label: L('عدد المشاريع', 'Projects'), f: p => `<span class="num">${p.projects.size}</span>` }].concat(showCost ? [{ key: 'cost', label: L('التكلفة SAR', 'Cost SAR'), num: true, sum: true }] : []) });
  grid($('#pc-j'), { rows: Object.values(byJ).sort((a, b) => b.hours - a.hours), footer: true, onRow: j => j.project_no !== '—' && openProject(j.project_no), cols: [
    { key: 'project_no', label: L('المشروع', 'Project'), f: j => `<b class="ltr">${esc(j.project_no)}</b> ${esc(pname(j.project_no))}` }, { key: 'hours', label: L('الساعات', 'Hours'), num: true, sum: true },
    { key: 'st', label: L('توزيع الساعات', 'By stage'), f: j => Object.entries(j.st).map(([s, h]) => `<span class="pill gray">${esc(STAGES[s] ? L(STAGES[s].ar, STAGES[s].en) : s)} ${fmt(h)}</span>`).join(' ') },
    { key: 'pp', label: L('الأشخاص', 'People'), f: j => `<span class="num">${j.people.size}</span>` }].concat(showCost ? [{ key: 'cost', label: L('تكلفة العمالة SAR', 'Labour cost SAR'), num: true, sum: true }] : []) });
}
Object.assign(PAGES, { pc_cost: { t: 'بروجكت / كوست كنترول', ico: '⏱', r: () => pagePcCost(), g: 'pc' }, pc_hours: { t: 'ساعات العمل', ico: '🕘', r: () => pagePcHours(), g: 'pc' } });
delete PAGES.m_hr; delete PAGES.m_pc;
Object.assign(EN, { 'الموظفين': 'Employees', 'المساكن': 'Housing', 'المركبات': 'Vehicles', 'ساعات العمل': 'Work hours', 'بروجكت / كوست كنترول': 'Project / Cost Control', 'الموارد البشرية': 'HR' });
