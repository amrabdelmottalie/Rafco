/* RAFCO ERP — HR (note 16) and Project / Cost Control (note 17) */
'use strict';
const HOURS_MONTH = 234;                       // 9 h × 6 days × 52 weeks / 12
can.hr = () => ['hr', 'admin'].includes(S.profile?.role);
can.pc = () => ['admin', 'pm', 'hr', 'accountant', 'dept_head'].includes(S.profile?.role);
const daysTo = d => d ? Math.round((new Date(d) - new Date(today())) / 864e5) : null;

MODULES.hr = { ar: 'الموارد البشرية', en: 'HR', ico: '👥', color: '#9d174d', roles: ['hr'], soon: [] };
MODULES.pc = { ar: 'بروجكت / كوست كنترول', en: 'Project / Cost Control', ico: '⏱', color: '#a16207', roles: ['pm', 'hr', 'accountant', 'dept_head'], soon: [] };
{ // tiles order: … Store, Procurement, HR, Project/Cost Control, Accounting
  const ent = Object.entries(MODULES); for (const [k] of ent) delete MODULES[k];
  for (const [k, v] of ent) { if (k === 'acc') { MODULES.hr = ent.find(x => x[0] === 'hr')[1]; MODULES.pc = ent.find(x => x[0] === 'pc')[1]; } if (k !== 'hr' && k !== 'pc') MODULES[k] = v; }
}

// ---------------- employees ----------------
// replaced later — see the newer version
var editEmployee;   // replaced later — see the newer version

// ---------------- housing ----------------

// ---------------- vehicles ----------------
// replaced later — see the newer version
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
  if (v) { const b = $('#v-del', m.el); b.textContent = v.active === false ? L('▶ تشغيل تاني', '▶ Reactivate') : L('⏸ إيقاف', '⏸ Deactivate'); b.onclick = async () => { const on = v.active === false; if (!on && !(await confirmBox(L('إيقاف المركبة؟ تاريخها كله بيفضل.', 'Deactivate the vehicle? Its history stays.')))) return; const { error } = await S.sb.from('vehicles').update({ active: on }).eq('id', v.id); if (error) return fail(error); m.close(); go('hr_vehicles'); }; }
}
Object.assign(KIND_AR, { iqama: L('إقامة / جواز', 'Iqama / passport'), license: L('رخصة', 'License'), registration: L('استمارة', 'Registration') });
Object.assign(PAGES, { hr_emps: { t: 'الموظفين', ico: '👤', r: () => pageEmployees(), g: 'hr' }, hr_housing: { t: 'المساكن', ico: '🏠', r: () => pageHousing(), g: 'hr' }, hr_vehicles: { t: 'المركبات', ico: '🚗', r: () => pageVehicles(), g: 'hr' } });

// ======================================================================
//  Project / Cost Control: hours per person per project and their cost
// ======================================================================
Object.assign(PAGES, { pc_cost: { t: 'بروجكت / كوست كنترول', ico: '⏱', r: () => pagePcCost(), g: 'pc' }, pc_hours: { t: 'ساعات العمل', ico: '🕘', r: () => pagePcHours(), g: 'pc' } });
delete PAGES.m_hr; delete PAGES.m_pc;
Object.assign(EN, { 'الموظفين': 'Employees', 'المساكن': 'Housing', 'المركبات': 'Vehicles', 'ساعات العمل': 'Work hours', 'بروجكت / كوست كنترول': 'Project / Cost Control', 'الموارد البشرية': 'HR' });
