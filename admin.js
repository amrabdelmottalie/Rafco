/* RAFCO ERP — Admin — users, approvals, settings, CEO
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from app.js ──
async function pageUsers() {
  const P = $('#page');
  const users = await fetchAll(() => S.sb.from('profiles').select('*').order('created_at'));
  P.innerHTML = `<div class="page-head"><h1>المستخدمين والصلاحيات</h1></div>
    <p class="muted">أي شخص يفتح البرنامج ويضغط "إنشاء حساب جديد" يظهر هنا بحالة "بانتظار الموافقة". اختر صلاحيته ثم يسجّل الدخول.<br>
    مدير: كل شيء واعتماد أوامر الشراء — مبيعات: العملاء والاستيميشن وعروض الأسعار — مشتريات: الموردين وطلبات وأوامر الشراء — أمين مخزن: حركات المخزن واستلام أوامر الشراء — مشاهد (الإدارة): يشوف كل حاجة بدون تعديل.</p>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>الاسم</th><th>البريد</th><th>الصلاحية</th><th>القسم</th><th>نشط</th><th>تاريخ التسجيل</th></tr></thead><tbody>
    ${users.map(u => `<tr data-id="${u.id}"><td><input class="u-name" value="${esc(u.full_name || '')}" style="padding:4px 6px;border:1px solid var(--line);border-radius:6px"></td>
      <td class="ltr">${esc(u.email)}</td>
      <td><select class="u-role" ${u.id === S.user.id ? 'disabled' : ''}>${Object.entries(ROLE_AR).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
      <td><select class="u-dept"><option value=""></option>${Object.entries(typeof DEPTS === 'object' ? DEPTS : {}).map(([k, v]) => `<option value="${k}" ${u.dept === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
      <td><input type="checkbox" class="u-act" ${u.active ? 'checked' : ''} ${u.id === S.user.id ? 'disabled' : ''}></td>
      <td class="num">${esc((u.created_at || '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>`;
  $$('tr[data-id]', P).forEach(tr => {
    const id = tr.dataset.id;
    const upd = async (patch) => { const { error } = await S.sb.from('profiles').update(patch).eq('id', id); if (error) return fail(error); toast('تم الحفظ'); };
    $('.u-role', tr).onchange = e => upd({ role: e.target.value });
    $('.u-act', tr).onchange = e => upd({ active: e.target.checked });
    $('.u-dept', tr).onchange = e => upd({ dept: e.target.value || null });
    $('.u-name', tr).onchange = e => upd({ full_name: e.target.value.trim() });
  });
}
async function pageAudit() {
  const P = $('#page');
  const { data, error } = await S.sb.from('audit_log').select('*').order('id', { ascending: false }).limit(1000);
  if (error) throw error;
  const ACT = { INSERT: 'إضافة', UPDATE: 'تعديل', DELETE: 'حذف' };
  const TBL = { movements: 'حركة', pr_lines: 'PR', projects: 'مشروع' };
  const diff = r => {
    if (r.action !== 'UPDATE') { const d = r.new_data || r.old_data || {}; return esc([d.code || d.name, d.descr, d.qty_in ? 'وارد ' + d.qty_in : '', d.qty_out ? 'منصرف ' + d.qty_out : '', d.qty_ret ? 'مرتجع ' + d.qty_ret : '', d.ordered ? 'مطلوب ' + d.ordered : ''].filter(Boolean).join(' | ')); }
    const o = r.old_data || {}, n = r.new_data || {};
    return Object.keys(n).filter(k => !['updated_at', 'updated_by'].includes(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k]))
      .map(k => { const sh = v => v == null ? '—' : typeof v === 'object' ? (JSON.stringify(v).length > 60 ? L('(بيانات معدّلة)', '(changed data)') : JSON.stringify(v)) : v; return `<b>${esc(k)}</b>: ${esc(sh(o[k]))} ← ${esc(sh(n[k]))}`; }).join(' &nbsp; ');
  };
  P.innerHTML = `<div class="page-head"><h1>سجل التعديلات</h1><span class="muted">آخر 1000 عملية</span></div><div id="a-grid"></div>`;
  grid($('#a-grid'), { cols: [
    { key: 'at', label: 'الوقت', f: r => `<span class="num">${esc(new Date(r.at).toLocaleString('en-GB'))}</span>` },
    { key: 'user_email', label: 'المستخدم', f: r => `<span class="ltr">${esc(r.user_email || '')}</span>` },
    { key: 'action', label: 'العملية', f: r => `<span class="pill ${r.action === 'DELETE' ? 'out' : r.action === 'INSERT' ? 'in' : 'ret'}">${ACT[r.action] || r.action}</span>` },
    { key: 'tbl', label: 'الجدول', f: r => TBL[r.tbl] || esc(r.tbl) }, { key: 'row_id', label: 'رقم السجل' },
    { key: 'd', label: 'التفاصيل', f: r => `<span style="white-space:normal">${diff(r)}</span>` }], rows: data, footer: false });
}

// ── from flow.js ──
async function driveSettings() {
  const r = await fnFetch('a=status'); let st = {}; try { st = await r.json(); } catch (e) {}
  const m = modal({ title: L('جوجل درايف — رفع الملفات', 'Google Drive — file uploads'), body: st.error ? `<div class="msg err">${esc(st.error)}</div><p class="muted">${L('لو الرسالة إن الفانكشن مش موجودة: لسه drive-files متنزلتش على السيرفر.', 'If the function is missing, drive-files is not deployed yet.')}</p>` :
    `<p>${st.connected ? `✔ ${L('مربوط على', 'Linked to')} <b class="ltr">${esc(st.email || '')}</b> — ${L('كل الملفات بتترفع على فولدر', 'all uploads go to the folder')} <b>RAFCO ERP Files</b>` : L('الدرايف مش مربوط لسه — الملفات بتترفع على سيرفر البرنامج مؤقتاً.', 'Drive is not linked yet — files go to the app server for now.')}</p>
     ${st.configured ? '' : `<div class="msg err">${L('لازم الأول تضيف GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في Supabase > Edge Functions > Secrets.', 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Supabase > Edge Functions > Secrets first.')}</div>`}`,
    foot: st.configured ? `<button class="btn green" id="dv-go">${st.connected ? L('إعادة الربط بحساب تاني', 'Re-link') : L('ربط جوجل درايف', 'Link Google Drive')}</button>` : '' });
  const b = $('#dv-go', m.el); if (b) b.onclick = async () => {
    const r2 = await fnFetch('a=auth_start', { method: 'POST' }); const j = await r2.json(); if (j.error) return fail(j.error);
    window.open(j.url, '_blank'); m.close();
    modal({ title: L('كمّل في المتصفح', 'Continue in the browser'), body: `<p>${L('اختار حساب جوجل بتاع الشركة ووافق. بعد ما تشوف "تم ربط جوجل درايف" ارجع هنا واضغط تم.', 'Choose the company Google account and allow. When you see the success page come back and press Done.')}</p>`,
      foot: `<button class="btn green" id="dv-ok">${L('تم', 'Done')}</button>` }).el.querySelector('#dv-ok').onclick = () => location.reload();
  };
}
async function pageApprovals() {
  const cs = await fetchAll(() => S.sb.from('contracts').select('*').order('id', { ascending: false }));
  const rs = Object.fromEntries((await fetchAll(() => S.sb.from('v_rfqs').select('id,pcode,project_name,client_name,status'))).map(r => [r.id, r]));
  $('#page').innerHTML = `<div class="page-head"><h1>${L('اعتماد العقود', 'Contract approvals')}</h1></div><div id="ap-grid"></div>`;
  grid($('#ap-grid'), { rows: cs.map(c => ({ ...c, ...rs[c.rfq_id], id: c.id, rid: c.rfq_id, cst: c.status })), footer: false, onRow: c => openRfq(c.rid, 'info'), cols: [
    { key: 'pcode', label: L('رقم المشروع', 'Project No.'), f: c => `<b class="ltr">${esc(c.pcode)}</b>` }, { key: 'project_name', label: L('المشروع', 'Project') }, { key: 'client_name', label: L('العميل', 'Client') },
    { key: 'value', label: L('القيمة', 'Value'), num: true }, { key: 'submitted_at', label: L('تاريخ الرفع', 'Submitted'), f: c => `<span class="num">${esc(String(c.submitted_at).slice(0, 10))}</span>` },
    { key: 'cst', label: L('الحالة', 'Status'), f: c => `<span class="pill ${c.cst === 'approved' ? 'in' : c.cst === 'rejected' ? 'out' : 'ret'}">${esc({ pending: L('بانتظار الاعتماد', 'Pending'), approved: L('معتمد', 'Approved'), rejected: L('مرفوض', 'Rejected') }[c.cst])}</span>` }] });
}
async function pageSettings() {
  const { data } = await S.sb.from('app_settings').select('key,value').in('key', ['test_mode', 'drive_on']);
  const g = k => (data || []).find(x => x.key === k)?.value;
  const test = g('test_mode') !== false;
  $('#page').innerHTML = `<div class="page-head"><h1>${L('الإعدادات', 'Settings')}</h1></div>
    <div class="card"><h3 class="sec" style="margin-top:0">☁ ${L('جوجل درايف — رفع الملفات', 'Google Drive — file uploads')}</h3>
      <p>${g('drive_on') === true ? '✔ ' + L('مربوط — كل الملفات اللي بتترفع من البرنامج بتروح على My Drive / Rafco / ERP — فولدر لكل مشروع تحت Projects، والـ HR والمخازن والصيانة والتحركات والحسابات في فولدرات لوحدها…', 'Linked — every upload goes to My Drive / Rafco / ERP folder on the Drive, one folder per project') : L('مش مربوط لسه — الملفات بتترفع مؤقتاً على سيرفر البرنامج.', 'Not linked yet — files go to the app server for now.')}</p>
      <button class="btn green" id="st-drive">${L('حالة / ربط جوجل درايف', 'Status / link Google Drive')}</button></div>
    <div class="card"><h3 class="sec" style="margin-top:0">🧪 ${L('وضع التيست', 'Test mode')}</h3>
      <p>${L('في وضع التيست المدير بيشوف زرار "⏩ المرحلة التالية" على كل أوردر، يعدّيه من مرحلة للي بعدها من غير عقد ولا ملفات لحد ما يوصل مشروع في إدارة المشاريع.', 'In test mode the admin sees "⏩ Next stage" on every order to move it forward without paperwork, up to a project in Project Management.')}</p>
      <label class="chk"><input type="checkbox" id="st-test" ${test ? 'checked' : ''}> ${L('وضع التيست شغال', 'Test mode on')}</label></div>`;
  $('#st-drive').onclick = () => driveSettings();
  $('#st-test').onchange = async e => {
    const { error } = await S.sb.from('app_settings').upsert({ key: 'test_mode', value: e.target.checked, updated_at: new Date().toISOString() }); if (error) return fail(error);
    S.testMode = e.target.checked; toast(L('تم الحفظ', 'Saved'));
  };
}

// ── from r4a.js ──
{ const base = pageUsers; pageUsers = async function () { await base();
    if (!isCEO()) { $$('#page select, #page input').forEach(x => x.disabled = true); return; }
    const pend = (await fetchAll(() => S.sb.from('profiles').select('*').eq('role', 'pending').eq('active', true))).filter(Boolean);
    if (pend.length) { $('#page .page-head').insertAdjacentHTML('afterend', `<div class="card"><h3 class="sec" style="margin-top:0">⏳ ${L('حسابات جديدة مستنية التفعيل', 'New accounts waiting for activation')} (${pend.length})</h3>
      ${pend.map(u => `<div style="display:flex;gap:10px;align-items:center;margin:4px 0"><b>${esc(u.full_name || '')}</b><span class="ltr muted">${esc(u.email || '')}</span><button class="btn green sm" data-au="${u.id}">${L('تفعيل / رفض', 'Activate / reject')}</button></div>`).join('')}</div>`);
      $$('[data-au]').forEach(b => b.onclick = () => activateUser(pend.find(u => u.id === b.dataset.au))); } }; }
const CEO_ENT = {
  eng_jobs: { ar: 'شغل تصميم / ديتيلنج', key: 'id', pno: 'project_no', st: 'status', dept: j => j.stage, show: j => `${j.stage} — ${j.project_no} Ph${j.phase || 1} Rev${j.rev} — ${j.assignee_name || ''}`,
    back: { approved: 'sent', code_c: 'sent', sent: 'released', released: 'review', review: 'in_progress' }, cancel: 'cancelled', edit: ['assignee_name', 'est_hours', 'actual_hours', 'client_code', 'notes'] },
  purchase_requests: { ar: 'طلب شراء', key: 'id', pno: 'project_no', st: 'status', dept: () => 'procurement', show: r => `${r.pr_no} — ${r.project_no} — ${r.category}`,
    back: { po: 'submitted', partial: 'submitted', submitted: 'draft' }, cancel: 'cancelled', edit: ['note', 'required_date'] },
  purchase_orders: { ar: 'أمر شراء', key: 'id', pno: 'project_no', st: 'status', dept: () => 'procurement', show: p => `${p.po_no} — ${p.project_no || ''}`,
    back: { closed: 'sent', sent: 'approved', approved: 'draft' }, cancel: 'cancelled', edit: ['eta', 'payment_terms', 'notes', 'delivery_place'] },
  project_orders: { ar: 'أمر مرحلة (مدير المشروع)', key: 'id', pno: 'project_no', st: 'status', dept: o => o.stage, show: o => `${o.stage} — ${o.project_no} — ${o.title || ''}`,
    back: { done: 'started', started: 'issued' }, cancel: 'cancelled', edit: ['title', 'notes'] },
  acc_moves: { ar: 'قيد / فاتورة', key: 'id', pno: 'project_no', st: 'state', dept: () => 'accounts', show: m => `${m.name || '#' + m.id} — ${m.move_type} — ${money(m.amount_total)}`,
    back: { posted: 'draft' }, cancel: 'cancelled', edit: ['ref', 'due_date'] },
  payment_sheets: { ar: 'بيمنت شيت', key: 'id', pno: null, st: 'status', dept: () => 'accounts', show: s => `${s.ps_no || '#' + s.id} — ${s.sheet_date}`,
    back: { paid: 'approved', approved: 'submitted', partial: 'submitted', rejected: 'submitted', submitted: 'draft' }, cancel: null, edit: ['note', 'ceo_note'] },
  invoice_requests: { ar: 'طلب فاتورة', key: 'id', pno: 'project_no', st: 'status', dept: () => 'accounts', show: r => `${r.project_no} — ${money(r.amount)}`,
    back: { issued: 'requested', rejected: 'requested' }, cancel: 'rejected', edit: ['pct', 'amount', 'description'] },
  collections: { ar: 'تحصيل فاتورة', key: 'id', pno: 'project_no', st: 'status', dept: () => 'accounts', show: c => `${c.inv_no || ''} — ${money(c.amount)}`,
    back: { collected: 'claimed', claimed: 'open' }, cancel: null, edit: ['due_date', 'owner'] },
  payrolls: { ar: 'مسير رواتب', key: 'id', pno: null, st: 'status', dept: () => 'hr', show: p => `${L('رواتب', 'Payroll')} ${p.month}`,
    back: { paid: 'approved', approved: 'acc_ok', acc_ok: 'hr_ok', hr_ok: 'draft', rejected: 'draft' }, cancel: 'rejected', edit: ['note'] },
  labour_dues: { ar: 'صرف مستحقات عمالة يومية', key: 'id', pno: 'project_no', st: 'status', dept: () => 'installation', show: d => `${d.ld_no || '#' + d.id} — ${money(d.total)}`,
    back: { paid: 'approved', approved: 'acc_ok', acc_ok: 'requested', rejected: 'requested' }, cancel: 'rejected', edit: ['note'] },
  transport_requests: { ar: 'طلب نقل', key: 'id', pno: 'project_no', st: 'status', dept: () => 'fleet', show: t => `${t.tr_no || '#' + t.id} — ${t.project_no} — ${t.destination || ''}`,
    back: { delivered: 'departed', departed: 'scheduled', scheduled: 'fleet', fleet: 'store_ok', store_ok: 'prod_ok', prod_ok: 'requested', rent_requested: 'store_ok' }, cancel: 'cancelled', edit: ['eta', 'destination', 'notes'] },
  qa_docs: { ar: 'مستند جودة', key: 'id', pno: 'project_no', st: 'status', dept: () => 'qa', show: d => `${d.project_no} — ${d.kind} Rev${d.rev}`,
    back: { A: 'sent', B: 'sent', C: 'sent', sent: 'ready', ready: 'in_progress' }, cancel: 'not_needed', edit: ['title', 'notes', 'client_comments'] }
};
const DEPT_ROLE = { design: 'dept:design', detailing: 'dept:detailing', procurement: 'procurement', accounts: 'accountant', hr: 'hr', installation: 'installation', fabrication: 'fabrication', fleet: 'dept:fleet', qa: 'dept:qa' };
async function ceoAct(entity, id, after) {
  if (!isCEO()) return toast(L('الـ CEO بس', 'CEO only'), true);
  const E = CEO_ENT[entity]; const { data: r } = await S.sb.from(entity).select('*').eq(E.key, id).maybeSingle(); if (!r) return toast(L('مش موجود', 'Not found'), true);
  const cur = r[E.st], back = E.back[cur];
  const m = modal({ wide: true, title: `⟲ CEO — ${E.ar}: ${E.show(r)}`, body: `<p>${L('الحالة الحالية', 'Current status')}: <b class="pill ret">${esc(cur)}</b></p>
      <div class="form-grid"><div class="field"><label>${L('الإجراء', 'Action')}</label><select id="ca-a">${back ? `<option value="back">⟲ ${L('رجوع خطوة', 'One step back')} → ${esc(back)}</option>` : ''}<option value="edit">✎ ${L('تعديل', 'Edit')}</option>${E.cancel && cur !== E.cancel ? `<option value="cancel">✖ ${L('إلغاء', 'Cancel')} → ${esc(E.cancel)}</option>` : ''}</select></div>
      <div class="field span2"><label>${L('السبب (إجباري — بيتسجل في السجل والقسم بيتبلغ)', 'Reason (required — logged and the department is notified)')} *</label><input id="ca-r"></div></div>
      <div id="ca-ed" class="form-grid hidden">${E.edit.map(k => `<div class="field"><label class="ltr">${esc(k)}</label><input data-ce="${k}" value="${esc(r[k] ?? '')}"></div>`).join('')}</div>`,
    foot: `<button class="btn green" id="ca-ok">✔ ${L('تنفيذ', 'Apply')}</button>` });
  const sync = () => $('#ca-ed', m.el).classList.toggle('hidden', $('#ca-a', m.el).value !== 'edit'); $('#ca-a', m.el).onchange = sync; sync();
  $('#ca-ok', m.el).onclick = async () => {
    const a = $('#ca-a', m.el).value, why = $('#ca-r', m.el).value.trim(); if (!why) return toast(L('اكتب السبب', 'Write the reason'), true);
    let patch = {}, to = cur;
    if (a === 'back') { to = back; patch[E.st] = back; if (entity === 'eng_jobs' && back === 'released') Object.assign(patch, { sent_at: null, client_code: null }); if (entity === 'eng_jobs' && back === 'sent') Object.assign(patch, { client_code: null, coded_at: null }); }
    if (a === 'cancel') { to = E.cancel; patch[E.st] = E.cancel; }
    if (a === 'edit') $$('[data-ce]', m.el).forEach(x => { const v = x.value.trim(); if (String(r[x.dataset.ce] ?? '') !== v) patch[x.dataset.ce] = v === '' ? null : (isNaN(Number(v)) || /date|_at$/.test(x.dataset.ce) ? v : Number(v)); });
    if (!Object.keys(patch).length) return toast(L('مفيش تغيير', 'Nothing changed'), true);
    const { error } = await S.sb.from(entity).update(patch).eq(E.key, id); if (error) return fail(error);
    const pno = E.pno ? r[E.pno] : null;
    await S.sb.from('ceo_actions').insert({ entity, entity_id: String(id), project_no: pno, action: a, from_status: cur, to_status: to, reason: why, by_name: myName() });
    if (pno) await logEvent({ pcode: pno }, 'ceo:' + a, `${E.ar} ${E.show(r)}: ${cur} → ${to} — ${why}`);
    const tgt = DEPT_ROLE[E.dept(r)] || E.dept(r); await notify(tgt, `⟲ CEO: ${E.ar} ${E.show(r)} — ${a === 'edit' ? L('اتعدّل', 'edited') : cur + ' → ' + to} — ${why}`, { project_no: pno, kind: entity });
    m.close(); toast(L('اتنفذ ✔', 'Done ✔')); if (after) after(); };
}
async function pageCeo() {
  if (!isCEO()) return $('#page').innerHTML = `<div class="empty">${L('للـ CEO بس', 'CEO only')}</div>`;
  const log = await fetchAll(() => S.sb.from('ceo_actions').select('*').order('id', { ascending: false }).limit(300)).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>⟲ ${L('تراجع وتعديل العمليات (CEO)', 'Step back & edit operations (CEO)')}</h1></div>
    <p class="muted">${L('أي عملية خلصت (اتبعتت للعميل، اتعتمدت، اترحّلت، اتدفعت…) بتتقفل على الكل ماعدا الـ CEO. من هنا ترجّعها خطوة أو تعدّلها أو تلغيها بسبب، وبيتسجل في سجل المشروع والقسم بيتبلغ.', 'Completed operations are locked for everybody except the CEO. Step back, edit or cancel them here with a reason; it is logged in the project timeline and the department is notified.')}</p>
    <div class="filters"><div><label>${L('النوع', 'Type')}</label><select id="ce-t">${Object.entries(CEO_ENT).map(([k, v]) => `<option value="${k}">${esc(v.ar)}</option>`).join('')}</select></div>
      <div><label>${L('المشروع', 'Project')}</label><select id="ce-p">${projOptions('', true)}</select></div><div><label>${L('بحث', 'Search')}</label><input id="ce-q" type="search"></div></div><div id="ce-g"></div>
    <h3 class="sec">${L('سجل قرارات الـ CEO', 'CEO actions log')}</h3><div id="ce-l"></div>`;
  const draw = async () => { const t = $('#ce-t').value, E = CEO_ENT[t], p = $('#ce-p').value, q = $('#ce-q').value.trim().toLowerCase();
    let rows = await fetchAll(() => { let b = S.sb.from(t).select('*').order('id', { ascending: false }).limit(500); if (p && E.pno) b = b.eq(E.pno, p); return b; }).catch(() => []);
    rows = rows.filter(r => !q || E.show(r).toLowerCase().includes(q));
    grid($('#ce-g'), { rows, footer: false, onRow: r => ceoAct(t, r[E.key], draw), cols: [{ key: 'x', label: L('العملية', 'Operation'), f: r => esc(E.show(r)) }, { key: E.st, label: L('الحالة', 'Status'), f: r => `<span class="pill gray">${esc(r[E.st])}</span>` },
      { key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at || '').slice(0, 10))}</span>` }] }); };
  ['ce-t', 'ce-p'].forEach(id => $('#' + id).onchange = draw); $('#ce-q').oninput = draw; draw();
  grid($('#ce-l'), { rows: log, footer: false, cols: [{ key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 16).replace('T', ' '))}</span>` }, { key: 'entity', label: L('النوع', 'Type'), f: r => esc(CEO_ENT[r.entity]?.ar || r.entity) },
    { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'action', label: L('الإجراء', 'Action') }, { key: 'from_status', label: L('من', 'From') }, { key: 'to_status', label: L('إلى', 'To') }, { key: 'reason', label: L('السبب', 'Reason') }] });
}

// ── from r4f.js ──
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return;
    $('#page').insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">🗄 ${L('النسخ الاحتياطي', 'Backups')}</h3>
      <p>${L('كل يوم الساعة 3 الفجر بتتعمل نسخة كاملة على My Drive / RAFCO ERP Backups (private) — فولدر خاص مش متشير: كل بيانات البرنامج، وحسابات الدخول، وهيكل الداتابيز كله، ونسخة من الملفات المرفوعة على السيرفر وشنطة البرنامج (السورس ودليل الاسترجاع). بيفضل آخر 30 يوم. الزرار ده بيعمل نفس النسخة في اللحظة.', 'Every day at 3 am a full copy goes to My Drive / Rafco / ERP / Backups: all data, the logins, the whole database structure, the files kept on the server and the program kit (source + restore guide). The last 30 days are kept. This button makes the same copy now.')}</p><div id="bk-last" class="muted" style="margin-bottom:8px"></div>
      <button class="btn green" id="bk-now">🗄 ${L('اعمل نسخة دلوقتي', 'Back up now')}</button> <span id="bk-st" class="muted"></span></div>`);
    const bkLast = async () => { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'last_backup').maybeSingle(); const v = data?.value; if (!v || !$('#bk-last')) return;
      $('#bk-last').innerHTML = v.ok ? `✔ ${L('آخر نسخة', 'Last backup')}: <span class="num">${esc(dtShort(v.at))}</span> — ${esc(v.file || '')} — ${fmt(v.tables || 0)} ${L('جدول', 'tables')}، ${fmt(v.rows || 0)} ${L('سطر', 'rows')}${v.users != null ? `، ${v.users} ${L('حساب دخول', 'logins')}` : ''}${v.files?.copied != null ? `، ${L('ملفات', 'files')} +${v.files.copied}` : ''}`
        : `<span style="color:#b91c1c">⛔ ${L('آخر نسخة فشلت', 'Last backup failed')}: ${esc(v.error || '')} (<span class="num">${esc(dtShort(v.at))}</span>)</span>`; };
    bkLast().catch(() => {});
    $('#bk-now').onclick = async () => { const b = $('#bk-now'); b.disabled = true; $('#bk-st').textContent = L('جاري النسخ…', 'Backing up…');
      try { const r = await fnFetch('a=backup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); const j = await r.json().catch(() => ({}));
        if (!r.ok || j.error) throw new Error(j.error || r.status); $('#bk-st').textContent = '✔ ' + (j.name || j.file) + (j.files?.copied != null ? ` — ${L('ملفات جديدة', 'new files')} ${j.files.copied}` : ''); bkLast(); } catch (e) { $('#bk-st').textContent = ''; fail(e); } b.disabled = false; }; }; }

// ── from r9.js ──
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return; await loadOLock();
    $('#page').insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">🔒 ${L('قفل الرصيد الافتتاحي', 'Lock the opening stock')}</h3><p class="muted">${L('بعد القفل الإدخال اليدوي بيتقفل والإضافة بتبقى من استلام أوامر الشراء بس. اللي اتدخل قبل كده متعلّم "رصيد افتتاحي".', 'After locking, manual entry stops and additions come only from PO receipts. Earlier entries stay marked "opening stock".')}</p>
      ${[['spare', L('قطع الغيار', 'Spare parts')], ['tools', L('العِدد', 'Tools')], ['devices', L('الأجهزة', 'Devices')]].map(([k, t]) => `<label class="chk"><input type="checkbox" data-ol="${k}" ${OLOCK[k] ? 'checked' : ''}> ${t}</label>`).join(' ')}</div>`);
    $$('[data-ol]').forEach(c => c.onchange = async () => { OLOCK[c.dataset.ol] = c.checked; const { error } = await S.sb.from('app_settings').upsert({ key: 'opening_lock', value: OLOCK }); if (error) return fail(error); toast(c.checked ? L('اتقفل 🔒', 'Locked 🔒') : L('اتفتح', 'Unlocked')); }); }; }

// ── from r11.js ──
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return; const lim = await poLimit();
    $('#page').insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">✍ ${L('حد اعتماد أوامر الشراء', 'Purchase order approval limit')}</h3>
      <p class="muted">${L('أقل من الحد: يعتمده مدير المشتريات (رئيس قسم — المشتريات). من الحد وطالع: السي إي أو. الحساب على المبلغ بعد الخصم وقبل الضريبة.', 'Under the limit: the procurement manager (dept head — procurement). At or above: the CEO. Counted after discount, before VAT.')}</p>
      <div style="display:flex;gap:8px;align-items:center"><input type="number" id="po-lim" value="${lim}" style="width:160px"> SAR <button class="btn green sm" id="po-lim-ok">${L('حفظ', 'Save')}</button></div></div>`);
    $('#po-lim-ok').onclick = async () => { const v = Number($('#po-lim').value); if (!(v > 0)) return toast(L('اكتب رقم صحيح', 'Enter a valid number'), true);
      const { error } = await S.sb.from('app_settings').upsert({ key: 'po_limits', value: { ceo: v } }); if (error) return fail(error); PO_LIM = v; toast(L('اتحفظ ✔', 'Saved ✔')); }; }; }

// ── from r12.js ──
{ const base = pageSettings; pageSettings = async function () { await base(); const c = $('#po-lim')?.closest('.card'); if (c) { const p = $('p.muted', c); if (p) p.textContent = L('أقل من الحد: مدير المشتريات بس → Released. من الحد وطالع: مدير المشتريات الأول وبعده السي إي أو. على المبلغ بعد الخصم وقبل الضريبة.', 'Under the limit: the procurement manager only → Released. At or above: the procurement manager first, then the CEO. After discount, before VAT.'); } }; }
{ const base = pageUsers; pageUsers = async function () { await base(); if (!isCEO()) return;
    const [emps, acc] = await Promise.all([fetchAll(() => S.sb.from('employees').select('id,name,emp_no,profile_id,active').order('name')).catch(() => []), fetchAll(() => S.sb.from('sales_access').select('*')).catch(() => [])]);
    const users = await fetchAll(() => S.sb.from('profiles').select('id,full_name,email,role')).catch(() => []);
    const th = $('#page table.grid thead tr'); if (!th) return; th.insertAdjacentHTML('beforeend', `<th>${L('موظف HR', 'HR employee')}</th><th>${L('يشوف شغل', 'Sees work of')}</th>`);
    $$('#page tr[data-id]').forEach(tr => { const id = tr.dataset.id, u = users.find(x => x.id === id) || {}, me = emps.find(e => e.profile_id === id);
      const ga = acc.filter(a => a.grantee === id);
      tr.insertAdjacentHTML('beforeend', `<td><select class="u-emp" style="max-width:220px"><option value="">—</option>${emps.filter(e => e.active !== false && (!e.profile_id || e.profile_id === id)).map(e => `<option value="${e.id}" ${me?.id === e.id ? 'selected' : ''}>${esc(e.name)}${e.emp_no ? ' — ' + esc(e.emp_no) : ''}</option>`).join('')}</select></td>
        <td>${u.role === 'sales' ? `${ga.map(a => `<span class="pill gray">${esc(users.find(x => x.id === a.owner)?.full_name || '?')}${a.until ? ' → ' + esc(a.until) : ''} <span class="x" data-ga="${a.id}">✕</span></span>`).join(' ')} <span class="link u-ga">+ ${L('افتح شغل سيلز', 'Open a salesperson’s work')}</span>` : ''}</td>`);
      $('.u-emp', tr).onchange = async e => { const v = Number(e.target.value) || null;
        if (me) await S.sb.from('employees').update({ profile_id: null }).eq('id', me.id);
        if (v) { const { error } = await S.sb.from('employees').update({ profile_id: id }).eq('id', v); if (error) return fail(error); }
        toast(L('اتربط ✔', 'Linked ✔')); S._pplAll = null; pageUsers(); };
      $$('[data-ga]', tr).forEach(x => x.onclick = async () => { await S.sb.from('sales_access').delete().eq('id', Number(x.dataset.ga)); pageUsers(); });
      $('.u-ga', tr)?.addEventListener('click', () => { const m = modal({ title: `${L('يشوف شغل', 'Sees the work of')} — ${u.full_name || u.email}`, body: `<div class="form-grid"><div class="field span2"><label>${L('السيلز', 'Salesperson')}</label><select id="ga-o">${users.filter(x => x.role === 'sales' && x.id !== id).map(x => `<option value="${x.id}">${esc(x.full_name || x.email)}</option>`).join('')}</select></div>
          <div class="field"><label>${L('لحد (اختياري)', 'Until (optional)')}</label><input type="date" id="ga-u"></div></div><p class="muted">${L('مثلاً واحد نازل أجازة: زميله يشوف أوردراته وكوتيشناته وفواتيره لحد التاريخ ده.', 'e.g. someone on leave: a colleague sees his orders, quotations and invoices until this date.')}</p>`, foot: `<button class="btn green" id="ga-ok">${L('حفظ', 'Save')}</button>` });
        $('#ga-ok', m.el).onclick = async () => { const o = $('#ga-o', m.el).value; if (!o) return; const { error } = await S.sb.from('sales_access').insert({ grantee: id, owner: o, until: $('#ga-u', m.el).value || null, by_name: myName() }); if (error) return fail(error); m.close(); pageUsers(); }; }); }); }; }
