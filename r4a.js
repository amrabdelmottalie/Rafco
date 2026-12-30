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
const EMP_TYPE = { staff: L('موظف الشركة (على رواتب الشركة)', 'Company employee (on company payroll)'), monthly: L('موظف بعقد أجير', 'Ajeer contract employee'), daily: L('عامل بالأجر اليومي', 'Daily wage worker') };
// a notice in somebody's inbox: target = role | 'dept:<dept>' | 'user:<uuid>' | 'ceo'
async function notify(target, msg, o = {}) {
  const ts = [].concat(target); try { await S.sb.from('notices').insert(ts.map(t => ({ target: t, msg, project_no: o.project_no || null, kind: o.kind || null, ref: o.ref == null ? null : String(o.ref), created_by_name: myName() }))); } catch (e) { console.warn(e); }
}
const NOTICE_GO = { qa: 'qa_projects', mnt: 'mnt_dash', fleet: 'fleet_trips', hr_abs: 'hr_alerts', hr: 'hr_alerts', custody: 'store_custody', payroll: 'hr_payroll', dues: 'inst_dues', proc: 'pr_requests', acc: 'acc_paysheets', store: 'store_incoming', inst: 'inst_work', fab: 'fab_work', pm: 'pmprojects' };
// the last open dialog: its body and footer (footer created when missing)
function lastModal() { const bg = $$('.modal-bg').pop(); if (!bg) return {}; const md = $('.modal', bg); let f = $('.modal-f', bg); if (!f) { f = document.createElement('div'); f.className = 'modal-f'; md.appendChild(f); } return { bg, body: $('.modal-b', bg), foot: f }; }
// people picker — only people registered in HR (3 types), never free text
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

// ======================================================================
//  A3. CEO: step back / edit / cancel a closed operation (note 9). Locks are in the database (trigger lock_done).
// ======================================================================
const ceoBtn = (entity, id) => isCEO() ? `<button class="btn ghost" data-ceo="${entity}:${id}" title="CEO">⟲ ${L('تراجع / تعديل', 'Step back / edit')}</button>` : '';
document.addEventListener('click', e => { const b = e.target.closest('[data-ceo]'); if (!b) return; const [ent, id] = b.dataset.ceo.split(':'); ceoAct(ent, isNaN(Number(id)) ? id : Number(id), () => go(S.page)); });
const EVT2 = k => k.startsWith('ceo:') ? '⟲ CEO — ' + ({ back: L('رجوع خطوة', 'step back'), cancel: L('إلغاء', 'cancelled'), edit: L('تعديل', 'edited') }[k.split(':')[1]] || '') : k.startsWith('proc:') ? (k === 'proc:closed' ? '🔒 ' + L('المشتريات اتقفلت 100%', 'Procurement closed 100%') : '🔓 ' + L('المشتريات اتفتحت تاني', 'Procurement reopened')) : k.startsWith('qa:') ? '🧪 QA/QC: ' + k.split(':').slice(1).join(' ') : k.startsWith('trip:') ? '🚚 ' + L('النقل', 'Transport') + ': ' + k.split(':')[1] : EVT(k);
timeline = async function (el, pcode) {
  const ev = await fetchAll(() => S.sb.from('rfq_events').select('*').eq('pcode', pcode).order('id', { ascending: false }));
  el.innerHTML = `<div class="timeline">${ev.map(e => `<div class="tl"><span class="num muted">${esc(String(e.created_at).slice(0, 16).replace('T', ' '))}</span>
    <b>${esc(EVT2(e.kind))}</b>${e.note ? ` <span class="muted">— ${esc(e.note)}</span>` : ''} <span class="muted">${esc(e.by_name || '')}</span></div>`).join('') || `<div class="empty">${L('لا يوجد', 'Nothing yet')}</div>`}</div>`;
};
// CEO page: find any operation and act on it + the log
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
      refreshInbox(); let pg = NOTICE_GO[n?.kind]; if (typeof pg === 'function') pg = pg(n); if (pg && PAGES[pg]) return go(pg); if (n?.project_no && S.projects.some(p => p.project_no === n.project_no)) return openProject(n.project_no); return go('inbox'); }
    if (kind === 'activate') { const { data } = await S.sb.from('profiles').select('*').eq('id', x).maybeSingle(); return data && activateUser(data); }
    if (kind === 'users') return go('users');
    return ob(it); };
}

// ======================================================================
//  A5. workers picked only from HR (note 17) — fabrication & installation
// ======================================================================

// ======================================================================
//  A6. client files (notes 13–15): sales uploads, everybody else views / downloads / opens in Drive
// ======================================================================
FOLDER_AR.rfq = L('ملفات العميل', 'Client files');
if (PAGES.estim) PAGES.estim.t = 'الاستيميشن';
Object.assign(EN, { 'الاستيميشن': 'Estimation', 'ملفات العميل': 'Client files' });
// /preview = Drive's plain page of the one file
const driveUrl = path => String(path).startsWith('gdrive:') ? `https://drive.google.com/file/d/${encodeURIComponent(path.slice(7))}/preview` : null;
filesPanel = async function (el, pcode, { folder = 'rfq', canUpload = true, only = null } = {}) {
  let fs = await listFiles(pcode); if (only) fs = fs.filter(f => only.includes(f.folder));
  const up = canUpload ? Object.entries(FOLDER_AR).filter(([k]) => k !== 'rfq' || can.sales()) : [];
  el.innerHTML = `${up.length ? `<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><select id="fp-f" class="btn ghost" style="padding:6px">${up.map(([k, v]) => `<option value="${k}" ${k === folder ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      <input type="file" id="fp-in" multiple><button class="btn green sm" id="fp-up">${L('رفع', 'Upload')}</button></div>` : `<p class="muted">👁 ${L('عرض وتحميل بس — ملفات العميل بيرفعها السيلز.', 'View and download only — client files are uploaded by sales.')}</p>`}
    ${fs.length ? `<div style="margin-bottom:8px"><button class="btn green sm" id="fp-all" title="${L('كل الملفات اللي ظاهرة في ملف ZIP واحد. الملف المرفوع أكتر من مرة بينزل مرة واحدة', 'All files shown, in one ZIP. A file uploaded several times is taken once')}"></button></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('القسم', 'Folder')}</th><th>${L('الملف', 'File')}</th><th>${L('الحجم', 'Size')}</th><th>${L('التاريخ', 'Date')}</th><th></th></tr></thead><tbody>
    ${fs.length ? fs.map((f, i) => `<tr><td>${esc(FOLDER_AR[f.folder] || f.folder)}</td><td class="ltr">${f.drive ? '<span title="Google Drive">🟢</span> ' : ''}${esc(f.name)}${f.by ? ` <span class="muted">— ${esc(f.by)}</span>` : ''}</td><td class="num">${f.size ? fmt(f.size / 1048576, 2) + ' MB' : ''}</td><td class="num">${esc(String(f.at || '').slice(0, 10))}</td>
      <td><span class="link" data-dl="${i}">${L('تحميل', 'Download')}</span>${driveUrl(f.path) ? ` · <a class="link" href="${driveUrl(f.path)}" target="_blank" rel="noopener">${L('فتح في Drive', 'Open in Drive')}</a>` : ''}</td></tr>`).join('') : `<tr><td colspan="5" class="empty">${L('لا توجد ملفات', 'No files')}</td></tr>`}</tbody></table></div>`;
  $$('[data-dl]', el).forEach(a => a.onclick = () => downloadPath(fs[Number(a.dataset.dl)].path));
  // "Download all" takes what the list shows: the department chips (r17.js) call el._fpShow with the folder they show
  let shown = ''; const all = $('#fp-all', el), pick = () => { const l = fs.filter(f => !shown || f.folder === shown), many = new Set(l.map(f => f.folder)).size > 1;
    return zipList(l.map(f => ({ ...f, name: many ? `${String(FOLDER_AR[f.folder] || f.folder).replace(/\s*[\\/]\s*/g, ' - ')}/${f.name}` : f.name }))); };
  el._fpShow = k => { shown = k || ''; if (all) all.textContent = allLabel(pick().length); }; el._fpShow('');
  wireAll(all, pick, () => `${pcode}_${shown || (only?.length === 1 ? only[0] : 'files')}.zip`.replace('_rfq.', '_client.'));
  if (up.length) $('#fp-up', el).onclick = async () => { const files = [...$('#fp-in', el).files]; if (!files.length) return toast(L('اختار ملف', 'Choose a file'), true);
    try { await uploadFiles(pcode, $('#fp-f', el).value, files, { bg: true }); toast(L('تم الرفع', 'Uploaded')); filesPanel(el, pcode, { folder: $('#fp-f', el).value, canUpload, only }); } catch (e) { fail(e); } };
  return fs;
};
async function clientFilesModal(pcode) { const m = modal({ wide: true, title: `📁 ${L('ملفات العميل', 'Client files')} — ${pcode}`, body: '<div id="cf-b"></div>' }); await filesPanel($('#cf-b', m.el), pcode, { canUpload: false, only: ['rfq'] }); }
// design / detailing / PM: a "client files" button on the job screen
{ const _oj = openJob; openJob = async function (...a) { const r = await _oj(...a); const { foot: f } = lastModal(); const j = a[0];
    const pno = typeof j === 'object' ? j?.project_no : null; if (f && pno) { f.insertAdjacentHTML('afterbegin', `<button class="btn ghost" id="oj-cf">📁 ${L('ملفات العميل', 'Client files')}</button>${isCEO() && j.id ? ceoBtn('eng_jobs', j.id) : ''}`); $('#oj-cf', f).onclick = () => clientFilesModal(pno); } return r; }; }

// ======================================================================
//  A7. receiving: store + installation only (note 1) — "incoming to site" tab in installation
// ======================================================================
PAGES.inst_incoming = { t: 'وارد للموقع', ico: '📥', r: () => pageInstIncoming(), g: 'inst' };
{ const _op = openPo; openPo = async function (id) { await _op(id); if (hasR(['procurement'])) ['#pw-rec', '#pw-rec2'].forEach(s => { const b = $(s); if (b) b.remove(); }); }; }

// ======================================================================
//  A8. procurement progress (note 11): received ÷ requested (tons for steel, value for others), max 95% until the PM closes it
// ======================================================================
// PM tab: close at 100% / CEO reopens
// purchase requests are blocked on a closed project

// ======================================================================
//  A9. Tekla sheeting: tolerant section titles (note 3) — DECK / COMPOSITE DECK / DECKING, files without a "Total assemblies" row
// ======================================================================

// ======================================================================
//  A10. paint purchase requests from detailing (note 2): area from the assembly lists, coats from the paint library
// ======================================================================
// paint library lives inside the detailing page (Paints tab) — not a separate menu item
PRC.paint = { ar: 'دهانات', en: 'Paint', ico: '🎨', tag: 'Paint' };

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
      ${ok.map((l, i) => `<tr><td>${esc(pn(l.partner_id) || l.note || '')}</td><td class="num">${money(l.approved_amount ?? l.amount)}</td><td class="num">${l.paid_move_id ? `✔ ${money(l.paid_amount ?? l.approved_amount ?? l.amount)}${l.slip_path ? ` <span class="link" data-sl="${i}">🧾</span>${drvA(l.slip_path)}` : ''}` : ''}</td>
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
        const pm = await accPost({ ...D, name: nm, move_date: dt, state: 'posted', amount_untaxed: amt, po_id: l.po_id || null, attachment: slip, slip_ref: ref }, journalLines(D, false).map(x => ({ ...x, line_date: dt })));
        if (l.bill_id) await applyPayment(l.bill_id, amt);
        await S.sb.from('payment_sheet_lines').update({ paid_move_id: pm.id, slip_path: slip, slip_ref: ref, slip_date: dt, paid_amount: amt }).eq('id', l.id);
        if (l.labour_dues_id) { await S.sb.from('labour_dues').update({ status: 'paid', paid_by_name: myName(), paid_at: new Date().toISOString(), slip_path: slip }).eq('id', l.labour_dues_id); }
        const rest = (await fetchAll(() => S.sb.from('payment_sheet_lines').select('decision,paid_move_id,approved_amount,amount').eq('sheet_id', id))).filter(x => x.decision === 'approved' && nz(x.approved_amount ?? x.amount) > 0 && !x.paid_move_id);
        if (!rest.length) await S.sb.from('payment_sheets').update({ status: 'paid' }).eq('id', id);
        toast(`✔ ${nm}`); m.close(); openPaySheet(id);
      } catch (e) { fail(e); btn.disabled = false; } }); };
  // slips visible on the sheet lines
  const ls = await fetchAll(() => S.sb.from('payment_sheet_lines').select('id,slip_path,slip_ref,slip_date,paid_amount').eq('sheet_id', id).order('id')).catch(() => []);
  const slips = ls.filter(l => l.slip_path); if (slips.length) { $('.ps-t', box)?.insertAdjacentHTML('afterend', `<div class="po-docs">${slips.map((l, i) => `<span class="link" data-ss="${i}">🧾 ${esc(l.slip_ref || '')} — ${esc(l.slip_date || '')} — ${money(l.paid_amount)}</span>${drvA(l.slip_path)}`).join(' ')}</div>`);
    $$('[data-ss]', box).forEach(a => a.onclick = () => downloadPath(slips[Number(a.dataset.ss)].slip_path)); }
}
// slips on the vendor statement and on the bill
{ const base = partnerStatement; partnerStatement = async function (p, kind, ...rest) { const r = await base(p, kind, ...rest); if (kind !== 'vendor') return r;
    const pays = await fetchAll(() => S.sb.from('acc_moves').select('id,name,move_date,amount_total,attachment,slip_ref').eq('partner_id', p.id).eq('move_type', 'out_payment').not('attachment', 'is', null).order('move_date')).catch(() => []);
    const box = lastModal().bg || $('#page'); if (pays.length && box) { const body = $('.modal-b', box) || box; body.insertAdjacentHTML('beforeend', `<h3 class="sec">🧾 ${L('إيصالات التحويل', 'Bank transfer slips')}</h3><div class="po-docs">${pays.map((x, i) => `<span class="link" data-psl="${i}">${esc(x.move_date)} — ${esc(x.slip_ref || x.name || '')} — ${money(x.amount_total)}</span>${drvA(x.attachment)}`).join(' ')}</div>`);
      $$('[data-psl]', body).forEach(a => a.onclick = () => downloadPath(pays[Number(a.dataset.psl)].attachment)); } return r; }; }
