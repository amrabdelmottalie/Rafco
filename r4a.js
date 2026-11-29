/* RAFCO ERP 2.0 — round 4, part A: CEO powers (activation, locks, step back), notices, people from HR only,
   client files, receiving, procurement progress & close, Tekla deck reading, paint PRs, bank slips on payments. */
'use strict';

// ======================================================================
//  A1. CEO, notices, shared helpers
// ======================================================================
ROLE_AR.admin = 'CEO';
Object.assign(EN, { 'CEO': 'CEO' });
const isCEO = () => ME().role === 'admin';
const myName = () => ME().full_name || ME().email || '';
const EMP_TYPE = { staff: L('موظف (على الكفالة)', 'Employee (sponsored)'), monthly: L('شهري (مش على الكفالة)', 'Monthly (not sponsored)'), daily: L('عمالة يومية', 'Daily worker') };
const EMP_TYPE_S = { staff: L('موظف', 'Staff'), monthly: L('شهري', 'Monthly'), daily: L('يومي', 'Daily') };
// a notice in somebody's inbox: target = role | 'dept:<dept>' | 'user:<uuid>' | 'ceo'
async function notify(target, msg, o = {}) {
  const ts = [].concat(target); try { await S.sb.from('notices').insert(ts.map(t => ({ target: t, msg, project_no: o.project_no || null, kind: o.kind || null, ref: o.ref == null ? null : String(o.ref), created_by_name: myName() }))); } catch (e) { console.warn(e); }
}
const myTargets = () => { const p = ME(); return ['all', p.role, p.dept ? 'dept:' + p.dept : null, 'user:' + (S.user?.id || ''), p.role === 'admin' ? 'ceo' : null].filter(Boolean); };
const NOTICE_GO = { qa: 'qa_projects', mnt: 'mnt_dash', fleet: 'fleet_trips', hr_abs: 'hr_alerts', hr: 'hr_alerts', custody: 'store_custody', payroll: 'hr_payroll', dues: 'inst_dues', proc: 'pr_requests', acc: 'acc_paysheets', store: 'store_incoming', inst: 'inst_work', fab: 'fab_work', pm: 'pmprojects' };
const NOTICE_MOD = { qa: 'qa', mnt: 'mnt', fleet: 'fleet', hr_abs: 'hr', hr: 'hr', custody: 'store', payroll: 'hr', dues: 'inst', proc: 'proc', acc: 'acc', store: 'store', inst: 'inst', fab: 'fab', pm: 'pm', ceo: 'pm' };
// the last open dialog: its body and footer (footer created when missing)
function lastModal() { const bg = $$('.modal-bg').pop(); if (!bg) return {}; const md = $('.modal', bg); let f = $('.modal-f', bg); if (!f) { f = document.createElement('div'); f.className = 'modal-f'; md.appendChild(f); } return { bg, body: $('.modal-b', bg), foot: f }; }
// people picker — only people registered in HR (3 types), never free text
async function peopleAll(force) { if (force || !S._pplAll || Date.now() - (S._pplAllAt || 0) > 60000) { S._pplAll = await fetchAll(() => S.sb.from('v_people').select('*').order('name')).catch(() => []); S._pplAllAt = Date.now(); } return S._pplAll; }
peopleList = async function () { const a = await peopleAll(); S._people = a.filter(p => p.active !== false && !p.terminated_at); return S._people; };
function personOptions(ppl, sel, { filter, empty = true } = {}) {
  const list = ppl.filter(p => (p.active !== false && !p.terminated_at) || String(p.id) === String(sel)).filter(p => !filter || filter(p));
  const grp = t => list.filter(p => (p.emp_type || 'staff') === t);
  return (empty ? '<option value=""></option>' : '') + ['staff', 'monthly', 'daily'].map(t => grp(t).length ? `<optgroup label="${esc(EMP_TYPE[t])}">${grp(t).map(p => `<option value="${p.id}" ${String(p.id) === String(sel) ? 'selected' : ''}>${esc(p.name)}${p.emp_no ? ' — ' + esc(p.emp_no) : ''}${p.position ? ' (' + esc(p.position) + ')' : ''}${p.contractor ? ' · ' + esc(p.contractor) : ''}</option>`).join('')}</optgroup>` : '').join('');
}
const personName = (ppl, id) => ppl.find(p => String(p.id) === String(id))?.name || '';

// ======================================================================
//  A2. account activation by the CEO (note 30)
// ======================================================================
async function activateUser(u) {
  const m = modal({ title: `👤 ${L('تفعيل حساب', 'Activate account')} — ${u.full_name || u.email}`, body: `<p class="ltr">${esc(u.email || '')}</p><div class="form-grid">
      <div class="field"><label>${L('الصلاحية', 'Role')}</label><select id="au-r">${Object.entries(ROLE_AR).filter(([k]) => k !== 'pending').map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('القسم', 'Department')}</label><select id="au-d"><option value=""></option>${Object.entries(DEPTS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div></div>
      <p class="muted">${L('الـ CEO بس اللي يفعّل الحسابات الجديدة أو يوقفها أو يغيّر صلاحيتها.', 'Only the CEO activates, deactivates or changes the role of an account.')}</p>`,
    foot: `<button class="btn red" id="au-x">✖ ${L('رفض', 'Reject')}</button><button class="btn green" id="au-ok">✔ ${L('تفعيل', 'Activate')}</button>` });
  $('#au-ok', m.el).onclick = async () => { const { error } = await S.sb.from('profiles').update({ role: $('#au-r', m.el).value, dept: $('#au-d', m.el).value || null, active: true }).eq('id', u.id); if (error) return fail(error);
    m.close(); toast(L('اتفعّل ✔', 'Activated ✔')); refreshInbox(); if (S.page === 'users') go('users'); };
  $('#au-x', m.el).onclick = async () => { if (!(await confirmBox(L('رفض الحساب ده؟ (مش هيقدر يدخل)', 'Reject this account? (no access)')))) return;
    const { error } = await S.sb.from('profiles').update({ active: false }).eq('id', u.id); if (error) return fail(error); m.close(); refreshInbox(); if (S.page === 'users') go('users'); };
}
{ const base = pageUsers; pageUsers = async function () { await base();
    if (!isCEO()) { $$('#page select, #page input').forEach(x => x.disabled = true); return; }
    const pend = (await fetchAll(() => S.sb.from('profiles').select('*').eq('role', 'pending').eq('active', true))).filter(Boolean);
    if (pend.length) { $('#page .page-head').insertAdjacentHTML('afterend', `<div class="card"><h3 class="sec" style="margin-top:0">⏳ ${L('حسابات جديدة مستنية التفعيل', 'New accounts waiting for activation')} (${pend.length})</h3>
      ${pend.map(u => `<div style="display:flex;gap:10px;align-items:center;margin:4px 0"><b>${esc(u.full_name || '')}</b><span class="ltr muted">${esc(u.email || '')}</span><button class="btn green sm" data-au="${u.id}">${L('تفعيل / رفض', 'Activate / reject')}</button></div>`).join('')}</div>`);
      $$('[data-au]').forEach(b => b.onclick = () => activateUser(pend.find(u => u.id === b.dataset.au))); } }; }

// ======================================================================
//  A3. CEO: step back / edit / cancel a closed operation (note 9). Locks are in the database (trigger lock_done).
// ======================================================================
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
const ceoBtn = (entity, id) => isCEO() ? `<button class="btn ghost" data-ceo="${entity}:${id}" title="CEO">⟲ ${L('تراجع / تعديل', 'Step back / edit')}</button>` : '';
document.addEventListener('click', e => { const b = e.target.closest('[data-ceo]'); if (!b) return; const [ent, id] = b.dataset.ceo.split(':'); ceoAct(ent, isNaN(Number(id)) ? id : Number(id), () => go(S.page)); });
const EVT2 = k => k.startsWith('ceo:') ? '⟲ CEO — ' + ({ back: L('رجوع خطوة', 'step back'), cancel: L('إلغاء', 'cancelled'), edit: L('تعديل', 'edited') }[k.split(':')[1]] || '') : k.startsWith('proc:') ? (k === 'proc:closed' ? '🔒 ' + L('المشتريات اتقفلت 100%', 'Procurement closed 100%') : '🔓 ' + L('المشتريات اتفتحت تاني', 'Procurement reopened')) : k.startsWith('qa:') ? '🧪 QA/QC: ' + k.split(':').slice(1).join(' ') : k.startsWith('trip:') ? '🚚 ' + L('النقل', 'Transport') + ': ' + k.split(':')[1] : EVT(k);
timeline = async function (el, pcode) {
  const ev = await fetchAll(() => S.sb.from('rfq_events').select('*').eq('pcode', pcode).order('id', { ascending: false }));
  el.innerHTML = `<div class="timeline">${ev.map(e => `<div class="tl"><span class="num muted">${esc(String(e.created_at).slice(0, 16).replace('T', ' '))}</span>
    <b>${esc(EVT2(e.kind))}</b>${e.note ? ` <span class="muted">— ${esc(e.note)}</span>` : ''} <span class="muted">${esc(e.by_name || '')}</span></div>`).join('') || `<div class="empty">${L('لا يوجد', 'Nothing yet')}</div>`}</div>`;
};
// CEO page: find any operation and act on it + the log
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
PAGES.ceo_revert = { t: 'تراجع وتعديل (CEO)', ico: '⟲', r: () => pageCeo(), g: 'admin' };
// CEO button on the PO screen and the payment sheet
{ const _op = openPo; openPo = async function (id) { await _op(id); const h = $('#page .page-head'); if (h && isCEO() && !$('[data-ceo]', h)) h.insertAdjacentHTML('beforeend', ceoBtn('purchase_orders', id)); }; }
{ const _ps = openPaySheet; openPaySheet = async function (id) { await _ps(id); const { foot: f } = lastModal(); if (f && isCEO()) f.insertAdjacentHTML('afterbegin', ceoBtn('payment_sheets', id)); payslipWire(id); }; }

// ======================================================================
//  A4. inbox: notices, activation, terminated people with accounts, new modules in badges
// ======================================================================
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base(); const q = async fn => { try { return await fn(); } catch (e) { return []; } };
    const ns = await q(() => fetchAll(() => S.sb.from('notices').select('*').eq('done', false).in('target', myTargets()).order('id', { ascending: false }).limit(200)));
    ns.forEach(n => out.items.push([NOTICE_MOD[n.kind] || (n.target.startsWith('dept:') ? ({ design: 'eng', detailing: 'eng', qa: 'qa', fleet: 'fleet', maintenance: 'mnt' }[n.target.slice(5)] || 'pm') : ({ hr: 'hr', accountant: 'acc', procurement: 'proc', storekeeper: 'store', installation: 'inst', fabrication: 'fab', pm: 'pm', sales: 'sales' }[n.target] || 'pm')), n.project_no || '—', n.msg, 'notice', n.id]));
    if (isCEO()) {
      (await q(() => fetchAll(() => S.sb.from('profiles').select('id,full_name,email,role,active').eq('role', 'pending').eq('active', true)))).forEach(u => out.items.push(['admin', '—', `👤 ${L('حساب جديد مستني التفعيل', 'New account waiting for activation')}: ${u.full_name || u.email}`, 'activate', u.id]));
      const term = await q(() => fetchAll(() => S.sb.from('employees').select('id,name,profile_id,terminated_at').not('terminated_at', 'is', null)));
      if (term.some(t => t.profile_id)) { const us = await q(() => fetchAll(() => S.sb.from('profiles').select('id,full_name,active').eq('active', true)));
        term.filter(t => t.profile_id && us.some(u => u.id === t.profile_id)).forEach(t => out.items.push(['admin', '—', `⚠ ${t.name}: ${L('اتعمله إنهاء في HR وحسابه على البرنامج لسه شغال — اوقفه', 'terminated in HR but the app account is still active — deactivate it')}`, 'users', t.profile_id])); } }
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length;
    return out; };
  const ob = openByCode;
  openByCode = async function (it) { const [, , , kind, x] = it;
    if (kind === 'notice') { const { data: n } = await S.sb.from('notices').select('*').eq('id', x).maybeSingle();
      await S.sb.from('notices').update({ done: true, done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', x);
      refreshInbox(); const pg = NOTICE_GO[n?.kind]; if (pg && PAGES[pg]) return go(pg); if (n?.project_no && S.projects.some(p => p.project_no === n.project_no)) return openProject(n.project_no); return go('inbox'); }
    if (kind === 'activate') { const { data } = await S.sb.from('profiles').select('*').eq('id', x).maybeSingle(); return data && activateUser(data); }
    if (kind === 'users') return go('users');
    return ob(it); };
}
paintBadges = function () {
  const n = INBOX; if (!n.items) return;
  for (const k of Object.keys(MODULES)) { const t = $(`.tile[data-m="${k}"]`); if (!t) continue;
    let bd = $('.badge', t); if (!bd) { bd = document.createElement('span'); bd.className = 'badge'; t.appendChild(bd); } bd.textContent = n[k] || ''; bd.style.display = n[k] ? '' : 'none'; }
  const ib = $('#nav-links a[data-p="inbox"] .t'); if (ib) ib.innerHTML = L('صندوق الوارد', 'Inbox') + (n.items.length ? ` <span class="badge in-nav">${n.items.length}</span>` : '');
};
pageInbox = async function () {
  await refreshInbox(true);
  const mn = k => k === 'admin' ? 'CEO' : MODULES[k] ? L(MODULES[k].ar, MODULES[k].en) : k;
  $('#page').innerHTML = `<div class="page-head"><h1>${L('صندوق الوارد', 'Inbox')}</h1></div>
    ${INBOX.items.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('القسم', 'Module')}</th><th>${L('رقم المشروع', 'Project No.')}</th><th>${L('المطلوب', 'To do')}</th></tr></thead><tbody>
    ${INBOX.items.map((i, k) => `<tr data-k="${k}" style="cursor:pointer"><td>${esc(mn(i[0]))}</td><td><b class="ltr">${esc(i[1])}</b></td><td>${i[3] === 'notice' ? '🔔 ' : ''}${esc(i[2])}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty">${L('مفيش حاجة مستنياك ✔', 'Nothing waiting for you ✔')}</div>`}`;
  $$('tr[data-k]').forEach(tr => tr.onclick = () => openByCode(INBOX.items[Number(tr.dataset.k)]));
};

// ======================================================================
//  A5. workers picked only from HR (note 17) — fabrication & installation
// ======================================================================
workersModal = async function ({ title, stage, items, roles }) {
  const ppl = await peopleList(); roles = roles || STAGE_ROLES[stage] || [['worker', 'Worker', 'عامل']];
  const W = roles.map(([r]) => ({ role: r, id: '', hours: '' })), tw = items.reduce((a, i) => a + itemW(i), 0);
  return new Promise(res => {
    const m = modal({ wide: true, title, body: `<p>${items.length} ${L('بند', 'items')} — <b class="num">${fmt(tw / 1000, 3)} t</b></p>
      <div class="form-grid"><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="wk-d" value="${today()}"></div></div>
      <table class="lines"><thead><tr><th>${L('الوظيفة', 'Role')}</th><th>${L('الشخص (من HR)', 'Person (from HR)')}</th><th>${L('عدد الساعات', 'Hours')}</th><th></th></tr></thead><tbody></tbody></table>
      <button class="btn ghost sm" id="wk-add">+ ${L('شخص', 'Person')}</button>
      <p class="muted">${L('الأسماء من بيانات HR بس (موظفين، شهريين، يومية). لو الشخص مش موجود، HR يضيفه الأول.', 'Names come from HR only (staff, monthly, daily). If someone is missing, HR adds him first.')}</p>`,
      foot: `<button class="btn green" id="wk-ok">✔ ${L('تسجيل', 'Record')}</button>` });
    const tb = $('tbody', m.el), allRoles = roles.concat(Object.values(STAGE_ROLES).flat().filter(r => !roles.some(x => x[0] === r[0])));
    const draw = () => { tb.innerHTML = W.map((w, i) => `<tr><td><select data-w="${i}" data-k="role">${allRoles.map(([k, en, ar]) => `<option value="${k}" ${k === w.role ? 'selected' : ''}>${esc(L(ar, en))}</option>`).join('')}</select></td>
        <td><select data-w="${i}" data-k="id" style="min-width:260px">${personOptions(ppl, w.id)}</select></td><td><input data-w="${i}" data-k="hours" type="number" min="0" step="0.5" value="${esc(w.hours)}" style="width:90px"></td>
        <td><span class="del-line" data-wx="${i}">✕</span></td></tr>`).join('');
      $$('[data-w]', tb).forEach(x => x.oninput = x.onchange = () => { W[Number(x.dataset.w)][x.dataset.k] = x.value.trim(); });
      $$('[data-wx]', tb).forEach(x => x.onclick = () => { W.splice(Number(x.dataset.wx), 1); draw(); }); };
    draw(); $('#wk-add', m.el).onclick = () => { W.push({ role: W[W.length - 1]?.role || roles[0][0], id: '', hours: '' }); draw(); };
    let done = false;
    $('#wk-ok', m.el).onclick = () => { const ws = W.filter(w => w.id).map(w => ({ role: w.role, hours: nz(w.hours), employee_id: Number(w.id), name: personName(ppl, w.id) }));
      if (!ws.length) return toast(L('اختار مين اشتغل', 'Pick who worked'), true); if (ws.some(w => !(w.hours > 0))) return toast(L('اكتب عدد الساعات لكل شخص', 'Enter the hours for every person'), true);
      done = true; m.close(); res({ date: $('#wk-d', m.el).value || today(), workers: ws }); };
    const x = $('.x', m.el); if (x) x.addEventListener('click', () => { if (!done) res(null); });
  });
};

// ======================================================================
//  A6. client files (notes 13–15): sales uploads, everybody else views / downloads / opens in Drive
// ======================================================================
FOLDER_AR.rfq = L('ملفات العميل', 'Client files');
if (PAGES.estim) PAGES.estim.t = 'الاستيميشن';
Object.assign(EN, { 'الاستيميشن': 'Estimation', 'ملفات العميل': 'Client files' });
const driveUrl = path => String(path).startsWith('gdrive:') ? `https://drive.google.com/file/d/${encodeURIComponent(path.slice(7))}/view` : null;
filesPanel = async function (el, pcode, { folder = 'rfq', canUpload = true, only = null } = {}) {
  let fs = await listFiles(pcode); if (only) fs = fs.filter(f => only.includes(f.folder));
  const up = canUpload ? Object.entries(FOLDER_AR).filter(([k]) => k !== 'rfq' || can.sales()) : [];
  el.innerHTML = `${up.length ? `<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><select id="fp-f" class="btn ghost" style="padding:6px">${up.map(([k, v]) => `<option value="${k}" ${k === folder ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <input type="file" id="fp-in" multiple><button class="btn green sm" id="fp-up">${L('رفع', 'Upload')}</button></div>` : `<p class="muted">👁 ${L('عرض وتحميل بس — ملفات العميل بيرفعها السيلز.', 'View and download only — client files are uploaded by sales.')}</p>`}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('القسم', 'Folder')}</th><th>${L('الملف', 'File')}</th><th>${L('الحجم', 'Size')}</th><th>${L('التاريخ', 'Date')}</th><th></th></tr></thead><tbody>
    ${fs.length ? fs.map((f, i) => `<tr><td>${esc(FOLDER_AR[f.folder] || f.folder)}</td><td class="ltr">${f.drive ? '<span title="Google Drive">🟢</span> ' : ''}${esc(f.name)}${f.by ? ` <span class="muted">— ${esc(f.by)}</span>` : ''}</td><td class="num">${f.size ? fmt(f.size / 1048576, 2) + ' MB' : ''}</td><td class="num">${esc(String(f.at || '').slice(0, 10))}</td>
      <td><span class="link" data-dl="${i}">${L('تحميل', 'Download')}</span>${driveUrl(f.path) ? ` · <a class="link" href="${driveUrl(f.path)}" target="_blank" rel="noopener">${L('فتح في Drive', 'Open in Drive')}</a>` : ''}</td></tr>`).join('') : `<tr><td colspan="5" class="empty">${L('لا توجد ملفات', 'No files')}</td></tr>`}</tbody></table></div>`;
  $$('[data-dl]', el).forEach(a => a.onclick = () => downloadPath(fs[Number(a.dataset.dl)].path));
  if (up.length) $('#fp-up', el).onclick = async () => { const files = [...$('#fp-in', el).files]; if (!files.length) return toast(L('اختار ملف', 'Choose a file'), true);
    try { await uploadFiles(pcode, $('#fp-f', el).value, files); toast(L('تم الرفع', 'Uploaded')); filesPanel(el, pcode, { folder: $('#fp-f', el).value, canUpload, only }); } catch (e) { fail(e); } };
  return fs;
};
async function clientFilesModal(pcode) { const m = modal({ wide: true, title: `📁 ${L('ملفات العميل', 'Client files')} — ${pcode}`, body: '<div id="cf-b"></div>' }); await filesPanel($('#cf-b', m.el), pcode, { canUpload: false, only: ['rfq'] }); }
// design / detailing / PM: a "client files" button on the job screen
{ const _oj = openJob; openJob = async function (...a) { const r = await _oj(...a); const { foot: f } = lastModal(); const j = a[0];
    const pno = typeof j === 'object' ? j?.project_no : null; if (f && pno) { f.insertAdjacentHTML('afterbegin', `<button class="btn ghost" id="oj-cf">📁 ${L('ملفات العميل', 'Client files')}</button>${isCEO() && j.id ? ceoBtn('eng_jobs', j.id) : ''}`); $('#oj-cf', f).onclick = () => clientFilesModal(pno); } return r; }; }

// ======================================================================
//  A7. receiving: store + installation only (note 1) — "incoming to site" tab in installation
// ======================================================================
async function pageInstIncoming() {
  const pos = (await fetchAll(() => S.sb.from('v_pos').select('*').in('status', ['approved', 'sent']).eq('deliver_to', 'site').order('id', { ascending: false })).catch(() => [])).filter(p => p.delivery_status !== 'received');
  $('#page').innerHTML = `<div class="page-head"><h1>🏗 ${L('وارد للموقع', 'Incoming to site')}</h1></div>
    <p class="muted">${L('أوامر الشراء اللي التسليم بتاعها على الموقع. لما توصل افتحها ودوس "استلام في الموقع" وارفع إشعار تسليم المورد.', 'Purchase orders delivered to site. When they arrive, open them, press "Receive at site" and attach the supplier delivery note.')}</p><div id="ii-g"></div>`;
  grid($('#ii-g'), { rows: pos, footer: true, onRow: p => openPo(p.id), cols: [{ key: 'po_no', label: 'PO', f: p => `<b class="ltr">${esc(p.po_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no || '')}</span> ${esc(pname(p.project_no))}` },
    { key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'category', label: L('النوع', 'Type'), f: p => esc(prCatName(p.category || '', null)) }, { key: 'eta', label: L('المتوقع', 'ETA'), f: p => `<span class="num">${esc(p.eta || '')}</span>` }, { key: 'delivery_status', label: L('الحالة', 'Status'), f: p => poPill(p.delivery_status) }] });
}
PAGES.inst_incoming = { t: 'وارد للموقع', ico: '📥', r: () => pageInstIncoming(), g: 'inst' };
{ const _op = openPo; openPo = async function (id) { await _op(id); if (ME().role === 'procurement') ['#pw-rec', '#pw-rec2'].forEach(s => { const b = $(s); if (b) b.remove(); }); }; }

// ======================================================================
//  A8. procurement progress (note 11): received ÷ requested (tons for steel, value for others), max 95% until the PM closes it
// ======================================================================
const STEEL_CATS = ['plates', 'hot_rolled', 'sheeting'];
async function procProgress(pno) {
  const [pos, prj] = await Promise.all([fetchAll(() => S.sb.from('v_pos').select('id,category,status,ordered_qty,received_qty,weight_kg,subtotal').eq('project_no', pno)).catch(() => []), S.sb.from('projects').select('proc_closed,proc_pct').eq('project_no', pno).maybeSingle().then(x => x.data || {})]);
  const live = pos.filter(p => p.status !== 'cancelled' && p.status !== 'draft'); let req = 0, rec = 0;
  for (const p of live) { const share = nz(p.ordered_qty) ? Math.min(nz(p.received_qty), nz(p.ordered_qty)) / nz(p.ordered_qty) : 0;
    const base = STEEL_CATS.includes(p.category) ? nz(p.weight_kg) / 1000 * 1e4 : nz(p.subtotal);   // tons weighted so steel and value both count
    req += base; rec += base * share; }
  let pct = req ? rec / req * 100 : 0; pct = Math.min(pct, 95);
  if (prj.proc_pct != null && !prj.proc_closed) pct = Math.min(Math.max(pct, 0), nz(prj.proc_pct) || pct);
  if (prj.proc_closed) pct = 100;
  return { pct, closed: !!prj.proc_closed };
}
{ const base = stageProgress; stageProgress = async function (pno) { const r = await base(pno); try { r.procurement = (await procProgress(pno)).pct; } catch (e) {} return r; }; }
// PM tab: close at 100% / CEO reopens
{ const base = stageTab; stageTab = async function (B, p, t, o, prog, after) { await base(B, p, t, o, prog, after); if (t !== 'procurement') return;
    const pp = await procProgress(p.project_no);
    B.insertAdjacentHTML('afterbegin', `<div class="card"><b>${L('نسبة المشتريات', 'Procurement progress')}: ${pbar(pp.pct, 200)}</b>
      <span class="muted">${L('المستلم ÷ المطلوب (طن للحديد، قيمة للباقي) — بتقف عند 95% لحد ما مدير المشروع يقفلها.', 'Received ÷ ordered (tons for steel, value for the rest) — stops at 95% until the PM closes it.')}</span>
      ${pp.closed ? `<span class="pill in">🔒 ${L('مقفولة 100%', 'Closed 100%')}</span> ${isCEO() ? `<button class="btn ghost sm" id="pc-open">🔓 ${L('فتح تاني (CEO)', 'Reopen (CEO)')}</button>` : ''}` : can.pm() ? `<button class="btn green sm" id="pc-close">🔒 ${L('قفل المشتريات 100%', 'Close procurement 100%')}</button>` : ''}</div>`);
    const c = $('#pc-close', B); if (c) c.onclick = async () => { if (!(await confirmBox(L('قفل المشتريات للمشروع؟ مفيش طلبات شراء تاني إلا لو الـ CEO فتحها.', 'Close procurement? No more purchase requests unless the CEO reopens it.')))) return;
      const { error } = await S.sb.rpc('set_proc_close', { p_project: p.project_no, p_close: true, p_pct: null, p_reason: L('قفل من مدير المشروع', 'closed by the PM') }); if (error) return fail(error); after(); };
    const op = $('#pc-open', B); if (op) op.onclick = () => { const m = modal({ title: '🔓 ' + L('فتح المشتريات تاني', 'Reopen procurement'), body: `<div class="form-grid"><div class="field"><label>${L('النسبة بعد الفتح %', 'Progress after reopening %')}</label><input type="number" id="po-p" value="95"></div>
        <div class="field span2"><label>${L('السبب', 'Reason')} *</label><input id="po-r"></div></div>`, foot: `<button class="btn green" id="po-ok">${L('فتح', 'Reopen')}</button>` });
      $('#po-ok', m.el).onclick = async () => { const r = $('#po-r', m.el).value.trim(); if (!r) return toast(L('اكتب السبب', 'Write the reason'), true);
        const { error } = await S.sb.rpc('set_proc_close', { p_project: p.project_no, p_close: false, p_pct: Number($('#po-p', m.el).value) || 95, p_reason: r }); if (error) return fail(error);
        await notify(['pm', 'procurement'], `🔓 ${p.project_no}: ${L('الـ CEO فتح المشتريات تاني', 'the CEO reopened procurement')} — ${r}`, { project_no: p.project_no, kind: 'pm' }); m.close(); after(); }; }; }; }
// purchase requests are blocked on a closed project
async function procClosed(pno) { if (!pno) return false; const { data } = await S.sb.from('projects').select('proc_closed').eq('project_no', pno).maybeSingle(); return !!data?.proc_closed; }
{ const base = savePR; savePR = async function (hd, ...rest) { if (hd?.project_no && await procClosed(hd.project_no)) throw new Error(L('المشتريات للمشروع ده مقفولة 100% — كلّم الـ CEO', 'Procurement is closed for this project — talk to the CEO')); return base(hd, ...rest); }; }

// ======================================================================
//  A9. Tekla sheeting: tolerant section titles (note 3) — DECK / COMPOSITE DECK / DECKING, files without a "Total assemblies" row
// ======================================================================
{ const base = parseTeklaExtras;
  const HDR = /(SANDWICH\s*PAN+E?L|COMPOSITE\s*DECK|METAL\s*DECK(?:ING)?|STEEL\s*DECK(?:ING)?|DECKING|DECK\s*SHEET|DECK\b|CORRUGATED|CORRUGETED|CORRUGATION)/i;
  parseTeklaExtras = function (raw) {
    let out = base(raw);
    const hasTotal = raw.some(r => { const t = r.map(v => v == null ? '' : String(v).trim()).filter(Boolean); return t.length && /^total/i.test(t[0]) && /assembl/i.test(t.join(' ')); });
    const seen = out.sections.map(s => s.sub);
    // second pass with the tolerant titles, starting anywhere in the sheet when there is no "Total assemblies" row
    const titled = raw.map((r, i) => ({ i, line: r.map(v => v == null ? '' : String(v).trim()).filter(Boolean).join(' ') })).filter(x => HDR.test(x.line) && !/^PL/i.test(x.line));
    const missing = titled.filter(x => { const sub = /SANDWICH/i.test(x.line) ? 'sandwich' : /DECK/i.test(x.line) ? 'metal_deck' : 'corrugated'; return !out.sections.some(s => s.title === x.line) && (!seen.includes(sub) || !hasTotal || /DECK/i.test(x.line)); });
    if (missing.length) {
      const fake = [['Total', 'assemblies']].concat(raw.map(r => r.map(v => { const s = v == null ? v : String(v); return s && HDR.test(s) && !/^PL/i.test(s) ? s.replace(HDR, m => /SANDWICH/i.test(m) ? 'SANDWICH PANEL' : /CORRUG/i.test(m) ? 'CORRUGATED' : 'METAL DECK') : v; })));
      const x2 = base(fake);
      for (const s of x2.sections) if (!out.sections.some(o => o.sub === s.sub && o.lines.length === s.lines.length && o.title.replace(/\s+/g, '') === s.title.replace(/\s+/g, ''))) {
        const dup = out.sections.findIndex(o => o.sub === s.sub && !o.lines.length); if (dup >= 0) out.sections[dup] = s; else if (s.lines.length || s.acc.length) out.sections.push(s); }
      if (!out.bolts.length && x2.bolts.length && !hasTotal) out.bolts = [];
    }
    return out; };
}

// ======================================================================
//  A10. paint purchase requests from detailing (note 2): area from the assembly lists, coats from the paint library
// ======================================================================
const COATS = { primer: 'Primer', mid: 'Mid coat', top: 'Top coat' };
async function paintLibrary(el) {
  const rows = await fetchAll(() => S.sb.from('paint_library').select('*').order('coat').order('name')).catch(() => []);
  (el || $('#page')).innerHTML = `<div class="page-head"><h${el ? 3 : 1}${el ? ' class="sec"' : ''}>🎨 ${L('مكتبة الدهانات', 'Paint library')}</h${el ? 3 : 1}><div class="grow"></div><button class="btn green" id="pl-new">+ ${L('دهان', 'Paint')}</button></div>
    <p class="muted">${L('الكمية باللتر = المساحة ÷ معدل الفرد (م²/لتر) × (1 + الهالك).', 'Litres = area ÷ spreading rate (m²/l) × (1 + waste).')}</p><div id="pl-g"></div>`;
  const edit = r => { const m = modal({ title: r ? r.name : L('دهان جديد', 'New paint'), body: `<div class="form-grid"><div class="field span2"><label>${L('الاسم', 'Name')} *</label><input id="p-n" value="${esc(r?.name || '')}"></div>
      <div class="field"><label>${L('الطبقة', 'Coat')}</label><select id="p-c">${Object.entries(COATS).map(([k, v]) => `<option value="${k}" ${k === r?.coat ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>${L('معدل الفرد م²/لتر', 'Spreading rate m²/l')} *</label><input type="number" step="0.01" id="p-r" value="${esc(r?.rate_m2_l || '')}"></div>
      <div class="field"><label>${L('الهالك %', 'Waste %')}</label><input type="number" id="p-w" value="${esc(r ? nz(r.waste_pct) * 100 : 15)}"></div><div class="field"><label>DFT µm</label><input type="number" id="p-d" value="${esc(r?.dft_um || '')}"></div>
      <div class="field span2"><label>${L('المواصفة', 'Specification')}</label><input id="p-s" value="${esc(r?.spec || '')}"></div></div>`, foot: `${r ? `<button class="btn red" id="p-x">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="p-ok">${L('حفظ', 'Save')}</button>` });
    $('#p-ok', m.el).onclick = async () => { const row = { name: $('#p-n', m.el).value.trim(), coat: $('#p-c', m.el).value, rate_m2_l: Number($('#p-r', m.el).value), waste_pct: nz($('#p-w', m.el).value) / 100, dft_um: Number($('#p-d', m.el).value) || null, spec: $('#p-s', m.el).value.trim() || null };
      if (!row.name || !(row.rate_m2_l > 0)) return toast(L('الاسم ومعدل الفرد مطلوبين', 'Name and rate required'), true);
      const { error } = r ? await S.sb.from('paint_library').update(row).eq('id', r.id) : await S.sb.from('paint_library').insert(row); if (error) return fail(error); m.close(); paintLibrary(el); };
    if (r) $('#p-x', m.el).onclick = async () => { await S.sb.from('paint_library').delete().eq('id', r.id); m.close(); paintLibrary(el); }; };
  grid($('#pl-g'), { rows, footer: false, onRow: edit, cols: [{ key: 'coat', label: L('الطبقة', 'Coat'), f: r => esc(COATS[r.coat] || r.coat) }, { key: 'name', label: L('الاسم', 'Name') }, { key: 'spec', label: L('المواصفة', 'Spec') },
    { key: 'rate_m2_l', label: 'm²/l', num: true }, { key: 'waste_pct', label: L('الهالك', 'Waste'), f: r => fmt(nz(r.waste_pct) * 100, 0) + '%' }, { key: 'dft_um', label: 'DFT µm', num: true }] });
  $('#pl-new').onclick = () => edit(null);
}
// paint library lives inside the detailing page (Paints tab) — not a separate menu item
async function paintPR(dept, pno) {
  const [lib, items] = await Promise.all([fetchAll(() => S.sb.from('paint_library').select('*').order('coat')).catch(() => []),
    pno ? fetchAll(() => S.sb.from('fab_items').select('id,mark,qty,area_m2,phase,kind').eq('project_no', pno).eq('kind', 'assembly')).catch(() => []) : []]);
  const phases = [...new Set(items.map(i => i.phase || 1))].sort((a, b) => a - b);
  const areaOf = ph => items.filter(i => !ph || (i.phase || 1) === ph).reduce((a, i) => a + nz(i.area_m2) * (nz(i.qty) || 1), 0);
  const m = modal({ wide: true, title: `🎨 ${L('طلب شراء دهانات', 'Paint purchase request')}`, body: `<div class="form-grid">
      <div class="field span2"><label>${L('المشروع', 'Project')}</label><select id="pp-p">${projOptions(pno || '', false)}</select></div>
      <div class="field"><label>${L('الفيز', 'Phase')}</label><select id="pp-ph"><option value="">${L('كله', 'All')}</option>${phases.map(x => `<option value="${x}">Phase ${x}</option>`).join('')}</select></div>
      <div class="field"><label>${L('المساحة الكلية م² (من الأسمبلي ليست — عمود Area)', 'Total area m² (assembly lists — Area column)')}</label><input type="number" id="pp-a" value="${fmt(areaOf(null), 2).replace(/,/g, '')}"></div></div>
      ${!lib.length ? `<div class="msg wait">${L('مكتبة الدهانات فاضية — ضيف الدهانات من "مكتبة الدهانات" الأول.', 'The paint library is empty — add paints first.')}</div>` : ''}
      <table class="lines"><thead><tr><th>${L('الطبقة', 'Coat')}</th><th>${L('الدهان', 'Paint')}</th><th>m²/l</th><th>${L('الهالك %', 'Waste %')}</th><th>${L('لتر', 'Litres')}</th></tr></thead><tbody>
      ${Object.entries(COATS).map(([k, v]) => `<tr><td><label class="chk"><input type="checkbox" data-on="${k}" ${k !== 'mid' ? 'checked' : ''}> ${v}</label></td><td><select data-pk="${k}"><option value=""></option>${lib.filter(x => x.coat === k).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></td>
        <td><input type="number" step="0.01" data-rt="${k}" style="width:80px"></td><td><input type="number" data-ws="${k}" value="15" style="width:70px"></td><td class="num" data-l="${k}"></td></tr>`).join('')}</tbody></table>
      <p class="muted">${L('اللتر = المساحة ÷ معدل الفرد × (1 + الهالك). ولو المساحة صفر، اتأكد إن الأسمبلي ليست اترفعت بعمود Area.', 'Litres = area ÷ rate × (1 + waste). If the area is zero, make sure the assembly lists were imported with the Area column.')}</p>`,
    foot: `<button class="btn green" id="pp-ok">${L('كمّل طلب الشراء ›', 'Continue to the PR ›')}</button>` });
  const calc = () => { const A = nz($('#pp-a', m.el).value); Object.keys(COATS).forEach(k => { const r = nz($(`[data-rt="${k}"]`, m.el).value), w = nz($(`[data-ws="${k}"]`, m.el).value) / 100, on = $(`[data-on="${k}"]`, m.el).checked;
    $(`[data-l="${k}"]`, m.el).textContent = on && r ? fmt(A / r * (1 + w), 1) : ''; }); };
  $$('[data-pk]', m.el).forEach(s => s.onchange = () => { const x = lib.find(l => l.id === Number(s.value)); if (x) { $(`[data-rt="${s.dataset.pk}"]`, m.el).value = x.rate_m2_l; $(`[data-ws="${s.dataset.pk}"]`, m.el).value = nz(x.waste_pct) * 100; } calc(); });
  $$('input', m.el).forEach(x => x.addEventListener('input', calc)); $$('[data-on]', m.el).forEach(x => x.onchange = calc);
  $('#pp-ph', m.el).onchange = () => { $('#pp-a', m.el).value = areaOf(Number($('#pp-ph', m.el).value) || null).toFixed(2); calc(); }; calc();
  $('#pp-ok', m.el).onclick = () => { const A = nz($('#pp-a', m.el).value); if (!(A > 0)) return toast(L('اكتب المساحة', 'Enter the area'), true);
    const lines = Object.entries(COATS).filter(([k]) => $(`[data-on="${k}"]`, m.el).checked && nz($(`[data-rt="${k}"]`, m.el).value) > 0).map(([k, v]) => { const x = lib.find(l => l.id === Number($(`[data-pk="${k}"]`, m.el).value)), r = nz($(`[data-rt="${k}"]`, m.el).value), w = nz($(`[data-ws="${k}"]`, m.el).value) / 100;
      return { item: `${v}${x ? ' — ' + x.name : ''}`, spec: x?.spec || '', qty: Math.ceil(A / r * (1 + w)), unit: 'L', note: `${fmt(A, 1)} m² ÷ ${r} m²/l × ${1 + w}${x?.dft_um ? ' — DFT ' + x.dft_um + ' µm' : ''}` }; });
    if (!lines.length) return toast(L('اختار طبقة واحدة على الأقل بمعدل فرد', 'Pick at least one coat with a rate'), true);
    m.close(); prForm({ category: 'paint', dept, project_no: $('#pp-p', m.el).value, props: { area_m2: A }, note: `Paint — ${fmt(A, 1)} m²` }, lines); };
}
PRC.paint = { ar: 'دهانات', en: 'Paint', ico: '🎨', tag: 'Paint' };
PR_COLS.paint = [['item', 'Item'], ['spec', 'Specification'], ['unit', 'Unit', ['L', 'LTR', 'KG', 'PAIL']], ['qty', 'Qty'], ['note', 'Note']];

// ======================================================================
//  A11. bank transfer slips on payment sheets (note 4)
// ======================================================================
async function payslipWire(id) {
  const box = lastModal().bg; const b = box && $('#ps-pay', box); if (!b) return;
  b.textContent = '💳 ' + L('رفع إيصالات التحويل وتسجيل الدفع', 'Upload bank slips & register payments');
  b.onclick = async () => { box.querySelector('.x')?.click(); await accLoad();
    const [{ data: sh }, lines] = await Promise.all([S.sb.from('payment_sheets').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('payment_sheet_lines').select('*').eq('sheet_id', id).order('id'))]);
    const ok = lines.filter(l => l.decision === 'approved' && nz(l.approved_amount ?? l.amount) > 0);
    const pn = pid => ACC.partners.find(p => p.id === pid)?.name || '';
    const m = modal({ wide: true, title: `💳 ${L('إيصالات التحويل', 'Bank slips')} — ${sh.ps_no || ''}`, body: `<p class="muted">${L('لكل تحويل: ارفع الإيصال واكتب رقم المرجع والتاريخ والمبلغ. الدفعة مش بتتسجل من غير إيصال، ورصيد المورد بيقل بمبلغ كل تحويل.', 'For each transfer: attach the slip, reference, date and amount. No payment without a slip; the vendor balance drops by each transfer.')}</p>
      <table class="lines"><thead><tr><th>${L('المورد', 'Vendor')}</th><th>${L('المعتمد', 'Approved')}</th><th>${L('اتدفع', 'Paid')}</th><th>${L('رقم المرجع', 'Reference')}</th><th>${L('التاريخ', 'Date')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('الإيصال', 'Slip')}</th><th></th></tr></thead><tbody>
      ${ok.map((l, i) => `<tr><td>${esc(pn(l.partner_id) || l.note || '')}</td><td class="num">${money(l.approved_amount ?? l.amount)}</td><td class="num">${l.paid_move_id ? `✔ ${money(l.paid_amount ?? l.approved_amount ?? l.amount)}${l.slip_path ? ` <span class="link" data-sl="${i}">🧾</span>` : ''}` : ''}</td>
        ${l.paid_move_id ? '<td colspan="5"></td>' : `<td><input data-ref="${i}" style="width:120px"></td><td><input type="date" data-dt="${i}" value="${today()}"></td><td><input type="number" step="0.01" data-am="${i}" value="${nz(l.approved_amount ?? l.amount)}" style="width:110px"></td><td><input type="file" data-fl="${i}" style="width:170px"></td><td><button class="btn green sm" data-pay="${i}">✔</button></td>`}</tr>`).join('')}</tbody></table>`, foot: '' });
    $$('[data-sl]', m.el).forEach(a => a.onclick = () => downloadPath(ok[Number(a.dataset.sl)].slip_path));
    $$('[data-pay]', m.el).forEach(btn => btn.onclick = async () => { const i = Number(btn.dataset.pay), l = ok[i];
      const ref = $(`[data-ref="${i}"]`, m.el).value.trim(), dt = $(`[data-dt="${i}"]`, m.el).value, amt = Number($(`[data-am="${i}"]`, m.el).value), f = $(`[data-fl="${i}"]`, m.el).files[0];
      if (!ref || !dt || !(amt > 0) || !f) return toast(L('ارفع الإيصال واكتب المرجع والتاريخ والمبلغ', 'Attach the slip and enter the reference, date and amount'), true);
      btn.disabled = true;
      try { const jr = ACC.jrn.find(j => j.type === 'bank') || ACC.jrn.find(j => j.type === 'cash'); if (!jr) throw new Error(L('مفيش دفتر بنك', 'No bank journal'));
        const slip = (await attachFiles('ACC', 'accounts', [f], { kind: 'slip' }))[0];
        const D = { move_type: 'out_payment', journal_id: jr.id, amount_total: amt, partner_id: l.partner_id, project_no: null, ref: `${sh.ps_no || 'PS'} — ${ref}` };
        const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'out_payment' });
        const { data: pm, error } = await S.sb.from('acc_moves').insert({ ...D, name: nm, move_date: dt, state: 'posted', amount_untaxed: amt, po_id: l.po_id || null, attachment: slip, slip_ref: ref }).select().single(); if (error) throw error;
        if (l.partner_id) await S.sb.from('acc_lines').insert(journalLines(D, false).map(x => ({ ...x, move_id: pm.id, line_date: dt })));
        if (l.bill_id) await applyPayment(l.bill_id, amt);
        await S.sb.from('payment_sheet_lines').update({ paid_move_id: pm.id, slip_path: slip, slip_ref: ref, slip_date: dt, paid_amount: amt }).eq('id', l.id);
        if (l.labour_dues_id) { await S.sb.from('labour_dues').update({ status: 'paid', paid_by_name: myName(), paid_at: new Date().toISOString(), slip_path: slip }).eq('id', l.labour_dues_id); }
        const rest = (await fetchAll(() => S.sb.from('payment_sheet_lines').select('decision,paid_move_id,approved_amount,amount').eq('sheet_id', id))).filter(x => x.decision === 'approved' && nz(x.approved_amount ?? x.amount) > 0 && !x.paid_move_id);
        if (!rest.length) await S.sb.from('payment_sheets').update({ status: 'paid' }).eq('id', id);
        toast(`✔ ${nm}`); m.close(); openPaySheet(id);
      } catch (e) { fail(e); btn.disabled = false; } }); };
  // slips visible on the sheet lines
  const ls = await fetchAll(() => S.sb.from('payment_sheet_lines').select('id,slip_path,slip_ref,slip_date,paid_amount').eq('sheet_id', id).order('id')).catch(() => []);
  const slips = ls.filter(l => l.slip_path); if (slips.length) { $('.ps-t', box)?.insertAdjacentHTML('afterend', `<div class="po-docs">${slips.map((l, i) => `<span class="link" data-ss="${i}">🧾 ${esc(l.slip_ref || '')} — ${esc(l.slip_date || '')} — ${money(l.paid_amount)}</span>`).join(' ')}</div>`);
    $$('[data-ss]', box).forEach(a => a.onclick = () => downloadPath(slips[Number(a.dataset.ss)].slip_path)); }
}
// slips on the vendor statement and on the bill
{ const base = partnerStatement; partnerStatement = async function (p, kind, ...rest) { const r = await base(p, kind, ...rest); if (kind !== 'vendor') return r;
    const pays = await fetchAll(() => S.sb.from('acc_moves').select('id,name,move_date,amount_total,attachment,slip_ref').eq('partner_id', p.id).eq('move_type', 'out_payment').not('attachment', 'is', null).order('move_date')).catch(() => []);
    const box = lastModal().bg || $('#page'); if (pays.length && box) { const body = $('.modal-b', box) || box; body.insertAdjacentHTML('beforeend', `<h3 class="sec">🧾 ${L('إيصالات التحويل', 'Bank transfer slips')}</h3><div class="po-docs">${pays.map((x, i) => `<span class="link" data-psl="${i}">${esc(x.move_date)} — ${esc(x.slip_ref || x.name || '')} — ${money(x.amount_total)}</span>`).join(' ')}</div>`);
      $$('[data-psl]', body).forEach(a => a.onclick = () => downloadPath(pays[Number(a.dataset.psl)].attachment)); } return r; }; }
