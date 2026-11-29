/* RAFCO ERP 2.0 — round 4, part F: backup to Google Drive (note 32), menus and labels. */
'use strict';
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return;
    $('#page').insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">🗄 ${L('النسخ الاحتياطي', 'Backups')}</h3>
      <p>${L('كل يوم الساعة 3:15 الفجر بتتعمل نسخة كاملة من الداتابيز على My Drive / Rafco / ERP / Backups، وبيفضل آخر 30 نسخة. محتاج جوجل درايف يكون مربوط.', 'Every day at 03:15 a full copy of the database goes to My Drive / Rafco / ERP / Backups; the last 30 are kept. Google Drive must be linked.')}</p>
      <button class="btn green" id="bk-now">🗄 ${L('اعمل نسخة دلوقتي', 'Back up now')}</button> <span id="bk-st" class="muted"></span></div>`);
    $('#bk-now').onclick = async () => { const b = $('#bk-now'); b.disabled = true; $('#bk-st').textContent = L('جاري النسخ…', 'Backing up…');
      try { const r = await fnFetch('a=backup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); const j = await r.json().catch(() => ({}));
        if (!r.ok || j.error) throw new Error(j.error || r.status); $('#bk-st').textContent = '✔ ' + j.name; } catch (e) { $('#bk-st').textContent = ''; fail(e); } b.disabled = false; }; }; }
// page order inside the modules
{ const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; e.splice(e.indexOf(it), 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('hr_monthly', 'hr_emps'); place('hr_daily', 'hr_monthly'); place('hr_att', 'hr_daily'); place('hr_payroll', 'hr_att'); place('hr_law', 'hr_payroll'); place('hr_alerts', 'hr_law');
  place('inst_incoming', 'inst_work'); place('inst_trips', 'inst_incoming'); place('inst_equipment', 'inst_trips'); place('inst_dues', 'inst_equipment');
  place('paint_lib', 'detail_work'); place('ceo_revert', 'users'); place('acc_dues', 'acc_paysheets'); place('acc_payroll', 'acc_dues'); }
Object.assign(EN, { 'تراجع وتعديل (CEO)': 'Step back & edit (CEO)', 'وارد للموقع': 'Incoming to site', 'مكتبة الدهانات': 'Paint library', 'مشاريع الجودة': 'QA projects', 'المستندات': 'Documents', 'لوحة الصيانة': 'Maintenance dashboard',
  'الماكينات والأوناش': 'Machines & cranes', 'الشهريين (غير الكفالة)': 'Monthly (not sponsored)', 'العمالة اليومية': 'Daily workers', 'الحضور والبصمة': 'Attendance', 'مسير الرواتب': 'Payroll', 'الإجازات ونهاية الخدمة': 'Leave & EOS',
  'تنبيهات HR': 'HR alerts', 'المعدات': 'Equipment', 'صرف مستحقات العمالة اليومية': 'Daily labour dues', 'مستحقات العمالة اليومية': 'Daily labour dues', 'طلبات النقل': 'Transport requests', 'العربيات والسواقين': 'Vehicles & drivers', 'جدول الشحنات': 'Deliveries schedule', 'الموظفين': 'Employees' });
