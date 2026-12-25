/* RAFCO ERP — the four positions: CEO, department head, employee, viewer.
   Server side: supabase/1_shared_tables.sql and 2_positions.sql (the server decides; this file only follows it). */
'use strict';

const POS_DEPTS = {   // the same list as the table pos_depts
  sales: { ar: 'المبيعات', en: 'Sales', roles: ['sales'] }, estimation: { ar: 'الاستيميشن', en: 'Estimation', roles: ['engineering'] },
  design: { ar: 'التصميم', en: 'Design', roles: ['engineer'] }, detailing: { ar: 'الديتيلينج', en: 'Detailing', roles: ['engineer', 'detailing'] },
  pm: { ar: 'إدارة المشاريع', en: 'Project management', roles: ['pm'] }, procurement: { ar: 'المشتريات', en: 'Procurement', roles: ['procurement'] },
  store: { ar: 'المخازن', en: 'Stores', roles: ['storekeeper'] }, fabrication: { ar: 'التصنيع', en: 'Production', roles: ['fabrication'] },
  qa: { ar: 'الجودة', en: 'Quality', roles: ['qa'] }, installation: { ar: 'التركيب', en: 'Erection', roles: ['installation'] },
  fleet: { ar: 'الحركة', en: 'Fleet', roles: ['fleet'] }, maintenance: { ar: 'الصيانة', en: 'Maintenance', roles: ['maintenance'] },
  accounts: { ar: 'الحسابات', en: 'Accounts', roles: ['accountant'] }, hr: { ar: 'الموارد البشرية', en: 'HR', roles: ['hr'] }
};
const POS_AR = { ceo: 'CEO', head: L('رئيس قسم', 'Department head'), employee: L('موظف', 'Employee'), viewer: L('فيور', 'Viewer') };
const POS_HELP = { ceo: L('كل حاجة مفتوحة، والاعتمادات النهائية.', 'Everything, and the final approvals.'), head: L('كل حاجة في الأقسام اللي هتختارها.', 'Everything in the departments you pick.'),
  employee: L('بياخد صفحات قسمه لوحده من غير اعتماد، ورئيس القسم يقدر يشيل منها. الموارد البشرية والحسابات بتتفتح بالإيد.', 'Gets the pages of the department, without approvals. The head can take pages away. HR and Accounts are opened by hand.'), viewer: L('بيتفرج بس ومابيغيّرش حاجة.', 'Looks only, changes nothing.') };
// pages of these departments show salaries and money: nobody gets them by themselves (the server's rule is in pos_auto_pages)
const POS_BY_HAND = ['hr', 'accounts'];
const posHandNote = ds => L(`صفحات ${ds.map(posDeptName).join(' و')} مابتتفتحش لوحدها، عشان فيها مرتبات وفلوس. بعد الحفظ افتحها للموظف من "فريق القسم".`, `The pages of ${ds.map(posDeptName).join(' and ')} do not open by themselves, because they show salaries and money. After saving, open them for the employee from "My team".`);
const posDeptName = d => POS_DEPTS[d] ? L(POS_DEPTS[d].ar, POS_DEPTS[d].en) : d;
function posLabel(p) {
  if (!p?.pos) return ROLE_AR[p?.role] || p?.role || '';
  return POS_AR[p.pos] + (['head', 'employee'].includes(p.pos) && p.depts?.length ? ': ' + p.depts.map(posDeptName).join('، ') : '');
}

// ---------- a refused change must say so (the server answers "0 rows", with no error, when a table is closed) ----------
const PERM_TBL = { map: null };
{ const base = permLoad; permLoad = async function () { await base.apply(this, arguments); PERM_TBL.map = null; if (!permOn()) return;
    try { const { data, error } = await S.sb.from('perm_tables').select('tbl,mods'); if (error) throw error; PERM_TBL.map = Object.fromEntries((data || []).map(r => [r.tbl, r.mods])); } catch (e) { console.warn('perm_tables', e); }
    permWrapWrites(); }; }
function permTblCan(t, acts) {
  const mods = PERM_TBL.map?.[t]; if (!mods || !permOn() || S._permAs) return true;
  return Object.entries(S.perm.pages || {}).some(([k, v]) => { const g = PAGES[k]?.g; if (!g) return false;
    return (mods.includes(g) || (mods.includes('est') && g === 'eng' && !['detail_work', 'nesting'].includes(k))) && [...acts].some(c => String(v).includes(c)); });
}
function permRefused(t) {
  const res = { data: null, count: null, status: 403, statusText: 'Forbidden', error: { code: '42501', message: `permission denied for table ${t} (view only)`, details: null, hint: null } };
  const p = new Proxy({}, { get: (_, k) => k === 'then' ? (a, b) => Promise.resolve(res).then(a, b) : k === 'catch' ? f => Promise.resolve(res).catch(f) : k === 'finally' ? f => Promise.resolve(res).finally(f) : () => p });
  return p;
}
// who sees what the store paid (the server decides: mv_price_ok), and who sees the cost of a project
const permAnyOf = mods => !permOn() || Object.entries(S.perm.pages || {}).some(([k, v]) => mods.includes(PAGES[k]?.g) && String(v).includes('v'));
const mvPriceOk = () => permAnyOf(posIs('viewer') ? ['acc', 'pc'] : ['store', 'proc', 'pm', 'acc', 'pc']);   // a viewer has the Stores pages, but costs are closed to viewers
{ const base = openProject; openProject = async function (code, tab) { const shut = !permAnyOf(['pc']); const r = await base.call(this, code, shut && tab === 'cost' ? undefined : tab); if (shut) $('.stage-tabs [data-st="cost"]')?.remove(); return r; }; }
function permWrapWrites() {
  if (S.sb._permWrap) return; S.sb._permWrap = true; const from = S.sb.from.bind(S.sb);
  S.sb.from = function (t) { const q = from(t); if (!permOn() || !PERM_TBL.map?.[t]) return q;
    if (t === 'movements' && !mvPriceOk()) q.select = (...x) => from('movements_safe').select(...x);   // the same rows and quantities, the price is empty
    if (t === 'employees' && !permAnyOf(['hr']) && permCan('acc_emps')) q.select = (...x) => from('employees_pay').select(...x);   // Accounts read the pay, not the whole record
    for (const [m, acts] of [['insert', 'a'], ['upsert', 'a'], ['update', 'ep'], ['delete', 'd']]) { const f = q[m].bind(q); q[m] = (...a) => permTblCan(t, acts) ? f(...a) : permRefused(t); }
    return q; };
}
// the ready-made hints hide add / delete / approve buttons by their words; these also start or change something, under other words
const PERM_BTN_EDIT = /طلب شراء|طلب معدّة|رفع النسخة الموقّعة|رفض|Reject|Purchase request|Request equipment|Attach signed copy/;
{ const base = permHints; permHints = function (scope) { base(scope); const pg = S.page;
    if (!permOn() || ['home', 'inbox', 'pos_team'].includes(pg) || permCan(pg, 'a') || permCan(pg, 'e')) return;
    $$('#page .btn, #modals .btn', scope || document).forEach(b => { if (PERM_BTN_EDIT.test(b.textContent || '')) { b.style.display = 'none'; b.dataset.permHid = 'e'; } }); }; }
// "see the program as": for a person with a position the server says what is open
{ const base = permAsStart; permAsStart = async function (prof, eff) {
    if (prof.pos && prof.pos !== 'ceo') { const { data, error } = await S.sb.rpc('perm_eff', { uid: prof.id }); if (error) return fail(error); eff = data; }
    return base(prof, eff); }; }

// ---------- Users screen: the position instead of the long role list ----------
function posDialog(u, { activate } = {}) {
  const st = { pos: u.pos || '', depts: [...(u.depts || [])], view: [...(u.view_depts || [])] };
  const boxes = (id, sel) => Object.keys(POS_DEPTS).map(d => `<label class="chk"><input type="checkbox" data-${id}="${d}" ${sel.includes(d) ? 'checked' : ''}> ${esc(posDeptName(d))}</label>`).join('');
  const opt = { ...posOptOf(u.id) }, canOpt = S._posOpt && (u.active || activate) && isOwner() && !S._permAs;
  const m = modal({ title: `👤 ${activate ? L('تفعيل حساب', 'Activate account') : L('البوزيشن', 'Position')}: ${u.full_name || u.email}`, body: `<p class="ltr muted">${esc(u.email || '')}</p>
    <div class="pos-list">${Object.keys(POS_AR).map(k => `<label class="card" style="display:block;margin:6px 0;padding:8px 12px;cursor:pointer"><input type="radio" name="pos-r" value="${k}" ${st.pos === k ? 'checked' : ''}> <b>${esc(POS_AR[k])}</b> <span class="muted">${esc(POS_HELP[k])}</span></label>`).join('')}</div>
    <div id="pos-d"><h3 class="sec">${L('الأقسام', 'Departments')}</h3><div class="pos-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px">${boxes('pd', st.depts)}</div><p id="pos-n" class="card" style="margin:8px 0 0;padding:8px 12px"></p></div>
    <div id="pos-v"><h3 class="sec">${L('أقسام يتفرج عليها بس (اختياري)', 'Departments to look at only (optional)')}</h3><div class="pos-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px">${boxes('pv', st.view)}</div></div>${canOpt ? posOptHtml(opt) : ''}`,
    foot: `${activate ? `<button class="btn red" id="pos-x">✖ ${L('رفض', 'Reject')}</button>` : ''}<button class="btn green" id="pos-ok">✔ ${activate ? L('تفعيل', 'Activate') : L('حفظ', 'Save')}</button>` });
  const paint = () => { const hand = st.pos === 'employee' ? POS_BY_HAND.filter(d => st.depts.includes(d)) : []; $('#pos-n', m.el).style.display = hand.length ? '' : 'none'; $('#pos-n', m.el).textContent = hand.length ? '⚠ ' + posHandNote(hand) : '';
    $('#pos-d', m.el).style.display = ['head', 'employee'].includes(st.pos) ? '' : 'none'; $('#pos-v', m.el).style.display = st.pos === 'head' ? '' : 'none'; if ($('#pos-o', m.el)) $('#pos-o', m.el).style.display = st.pos && st.pos !== 'ceo' ? '' : 'none';
    $$('[data-pv]', m.el).forEach(c => { const own = st.depts.includes(c.dataset.pv); c.disabled = own; if (own) c.checked = false; }); };
  $$('[name=pos-r]', m.el).forEach(r => r.onchange = () => { st.pos = r.value; paint(); });
  $$('[data-pd]', m.el).forEach(c => c.onchange = () => { st.depts = st.depts.filter(d => d !== c.dataset.pd); if (c.checked) st.depts.push(c.dataset.pd); paint(); });
  paint();
  $('#pos-ok', m.el).onclick = async () => {
    if (!st.pos) return toast(L('اختار البوزيشن', 'Pick a position'), true);
    if (['head', 'employee'].includes(st.pos) && !st.depts.length) return toast(L('اختار قسم واحد على الأقل', 'Pick at least one department'), true);
    const view = st.pos === 'head' ? $$('[data-pv]', m.el).filter(c => c.checked).map(c => c.dataset.pv) : [];
    const patch = { pos: st.pos, depts: ['head', 'employee'].includes(st.pos) ? st.depts : [], view_depts: view }; if (activate) patch.active = true;
    const want = canOpt && st.pos !== 'ceo' ? { add_order: $('#po-add', m.el).checked, full_sys: $('#po-full', m.el).checked } : null;
    if (want?.full_sys && !opt.full_sys && !(await confirmBox(posOptAsk(u)))) return;
    const { data, error } = await S.sb.from('profiles').update(patch).eq('id', u.id).select('id'); if (error || !data?.length) return fail(error || new Error('permission denied'));
    if (want && (want.add_order !== !!opt.add_order || want.full_sys !== !!opt.full_sys)) { const { error: e2 } = await S.sb.rpc('pos_option_set', { p_user: u.id, p_add_order: want.add_order, p_full: want.full_sys }); if (e2) return fail(e2); await posOptLoad(); }
    const closed = st.pos === 'employee' && (activate || u.active) && !want?.full_sys ? await posClosedDepts(u.id, st.depts) : [];
    m.close(); toast(L('تم الحفظ', 'Saved')); if (typeof refreshInbox === 'function') refreshInbox(); if (S.page === 'users') await go('users'); if (closed.length) posClosedNote(u, closed); };
  $('#pos-x', m.el)?.addEventListener('click', async () => { if (!(await confirmBox(L('رفض الحساب ده؟ (مش هيقدر يدخل)', 'Reject this account? (no access)')))) return;
    const { error } = await S.sb.from('profiles').update({ active: false }).eq('id', u.id); if (error) return fail(error); m.close(); refreshInbox(); if (S.page === 'users') go('users'); });
}
// the departments in which the employee has no open page at all
async function posClosedDepts(id, depts) {
  const [{ data: up, error }, { data: pages, error: e2 }] = await Promise.all([S.sb.from('user_perms').select('perms,active').eq('user_id', id).maybeSingle(), S.sb.rpc('pos_team_pages')]);
  if (error || e2) return [];
  return depts.filter(d => !(up?.active && pages.some(x => x.depts.includes(d) && up.perms?.[x.page]?.g)));
}
function posClosedNote(u, depts) {
  const m = modal({ title: `⚠ ${L('لسه مفيش صفحات مفتوحة', 'No pages are open yet')}`, body: `<p>${L(`${esc(u.full_name || u.email)} اتحفظ، بس مفيش عنده ولا صفحة مفتوحة في: <b>${esc(depts.map(posDeptName).join('، '))}</b>.`, `${esc(u.full_name || u.email)} is saved, but has no open page in: <b>${esc(depts.map(posDeptName).join(', '))}</b>.`)}</p>
    <p>${L('افتحهاله من "فريق القسم"، أو رئيس القسم يفتحها من عنده.', 'Open pages from "My team", or let the head of the department do it.')}</p>`,
    foot: `<button class="btn green" id="pos-team">👥 ${L('افتح فريق القسم', 'Open My team')}</button><button class="btn ghost" id="pos-later">${L('بعدين', 'Later')}</button>` });
  $('#pos-team', m.el).onclick = () => { m.close(); S._posU = u.id; go('pos_team'); }; $('#pos-later', m.el).onclick = m.close;
}
activateUser = async function (u) { return posDialog(u, { activate: true }); };
{ const base = pageUsers; pageUsers = async function () { await base(); if (!isCEO() || S.page !== 'users') return; await posOptLoad();
    const [us, sv] = await Promise.all([fetchAll(() => S.sb.from('profiles').select('*')), S.sb.rpc('pos_programs').then(r => (r.data || []).map(x => x.id || x), () => [])]);
    sv.forEach(id => $(`#page [data-au="${id}"]`)?.parentElement.remove());   // a program's account is never activated or rejected from here
    const T = $('#page table.grid'); if (!T) return; const ths = $$('thead th', T); ths[2].textContent = L('البوزيشن', 'Position'); ths[3].style.display = 'none';
    const h = $('#page p.muted'); if (h) h.innerHTML = Object.keys(POS_AR).map(k => `<b>${esc(POS_AR[k])}</b>: ${esc(POS_HELP[k])}`).join('<br>');
    $$('tr[data-id]', T).forEach(tr => { const u = us.find(x => x.id === tr.dataset.id); if (!u) return; const c = tr.children[2], prog = sv.includes(u.id); tr.children[3].style.display = 'none';
      c.innerHTML = prog ? `<span class="pill gray">⚙ ${L('حساب برنامج', 'Program account')}</span>`
        : `<div><b>${esc(posLabel(u))}</b>${u.pos ? '' : ` <span class="pill ret">${L('لسه على النظام القديم', 'still on the old role')}</span>`}${u.view_depts?.length ? `<div class="muted">👁 ${esc(u.view_depts.map(posDeptName).join('، '))}</div>` : ''}${posOptPills(u)}</div>${u.id === S.user.id || u.role === 'pending' ? '' : `<button class="btn ghost sm" data-pos="${u.id}">✎ ${L('تغيير', 'Change')}</button>`}`; });
    posOptBanner(us);
    $$('[data-pos]', T).forEach(b => b.onclick = () => posDialog(us.find(x => x.id === b.dataset.pos))); }; }

// ---------- the head hands out work ----------
PAGES.pos_team = { t: L('فريق القسم', 'My team'), ico: '👥', r: () => pagePosTeam(), g: 'home', sub: true };
const posCanGive = () => isOwner() || ownProfile()?.pos === 'head';
{ const base = buildNav; buildNav = function () { base(); if (!posCanGive() || $('#nav-links [data-p="pos_team"]')) return;
    const at = $('#nav-links a[data-p="inbox"]') || $('#nav-links a[data-p="home"]'); if (!at) return;
    at.insertAdjacentHTML('afterend', `<a data-p="pos_team" class="${S.page === 'pos_team' ? 'active' : ''}"><span class="ico">👥</span><span class="t">${PAGES.pos_team.t}</span></a>`);
    $('#nav-links [data-p="pos_team"]').onclick = () => go('pos_team'); }; }
const POS_ACTS = [['v', L('يتفرج', 'View')], ['a', L('يضيف', 'Add')], ['e', L('يعدّل', 'Edit')], ['d', L('يمسح', 'Delete')]];
async function pagePosTeam() {
  if (!posCanGive()) return go('home');
  const [{ data: team, error }, { data: mine, error: e2 }] = await Promise.all([S.sb.rpc('pos_team'), S.sb.rpc('pos_team_pages')]);
  if (error || e2) return fail(error || e2);
  $('#page').innerHTML = `<div class="page-head"><h1>👥 ${PAGES.pos_team.t}</h1></div><p class="muted">${L('اختار الموظف وعلّم على الصفحات اللي هيشتغل عليها. اللي مش متعلّم بيفضل مقفول عنده.', 'Pick an employee and tick the pages they work on. What is not ticked stays closed.')}</p>
    ${team.length ? `<div class="chips">${team.map(p => `<span class="chip ${p.id === S._posU ? 'on' : ''}" data-u="${p.id}">${esc(p.name)}</span>`).join('')}</div><div id="pt-b"></div>` : `<div class="card">${L('مفيش موظفين في قسمك لسه. الـ CEO بيضيفهم من شاشة المستخدمين.', 'No employees in your department yet. The CEO adds them on the Users screen.')}</div>`}`;
  $$('[data-u]').forEach(c => c.onclick = () => { S._posU = c.dataset.u; pagePosTeam(); });
  const p = team.find(x => x.id === S._posU); if (!p) return;
  const pages = mine.filter(x => p.depts.some(d => x.depts.includes(d))), mods = [...new Set(pages.map(x => x.module))];
  const has = (k, c) => String(p.perms[k]?.g || '').includes(c);
  $('#pt-b').innerHTML = `<div class="card"><b>${esc(p.name)}</b> <span class="muted">${esc(p.depts.map(posDeptName).join('، '))}</span>
    ${mods.map(g => `<div style="margin:10px 0 4px"><label class="muted">${L('يشوف شغل', 'Sees the work of')} (${esc(permGrpName(g))}): <select data-sc="${g}"><option value="">${g === 'eng' ? L('المسند له بس', 'Only what is assigned to them') : L('كل المشاريع', 'All projects')}</option><option value="projects" ${p.scopes[g] === 'projects' ? 'selected' : ''}>${L('المشاريع اللي هو في فريقها بس', 'Only projects they are on the team of')}</option></select></label></div>`).join('')}
    <div class="tbl-wrap"><table class="lines"><thead><tr><th>${L('الصفحة', 'Page')}</th>${POS_ACTS.map(a => `<th class="c">${a[1]}</th>`).join('')}</tr></thead><tbody>
    ${pages.map(x => `<tr data-pg="${x.page}"><td>${esc(PAGES[x.page]?.t || x.title)}</td>${POS_ACTS.map(a => `<td class="c"><input type="checkbox" data-a="${a[0]}" ${has(x.page, a[0]) ? 'checked' : ''}></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <button class="btn green" id="pt-ok">✔ ${L('حفظ', 'Save')}</button></div>`;
  $$('#pt-b tr[data-pg]').forEach(tr => $$('input', tr).forEach(i => i.onchange = () => { const v = $('[data-a=v]', tr); if (i !== v && i.checked) v.checked = true; if (i === v && !v.checked) $$('input', tr).forEach(x => x.checked = false); }));
  $('#pt-ok').onclick = async () => { const o = {}; $$('#pt-b tr[data-pg]').forEach(tr => { const s = $$('input', tr).filter(i => i.checked).map(i => i.dataset.a).join(''); if (s) o[tr.dataset.pg] = s; });
    const sc = Object.fromEntries($$('#pt-b [data-sc]').map(s => [s.dataset.sc, s.value])); const { error } = await S.sb.rpc('pos_give', { p_user: p.id, p_pages: o, p_scopes: sc }); if (error) return fail(error); toast(L('تم الحفظ', 'Saved')); pagePosTeam(); };
}

// ---------- Accounts look at the pay of the employees (the server gives a read-only list: employees_pay) ----------
PAGES.acc_emps = { t: L('رواتب الموظفين', 'Employee pay'), ico: '👤', r: () => pageAccEmps(), g: 'acc' };
async function pageAccEmps() {
  const { data, error } = await S.sb.from('employees_pay').select('*').order('name').limit(5000); if (error) return fail(error);
  const type = { staff: L('إداري', 'Staff'), monthly: L('شهري', 'Monthly'), daily: L('يومي', 'Daily') };
  $('#page').innerHTML = `<div class="page-head"><h1>👤 ${PAGES.acc_emps.t}</h1></div><p class="muted">${L('للاطلاع بس. التعديل من الموارد البشرية.', 'To look at only. HR makes the changes.')}</p><div id="ae-g"></div>`;
  grid($('#ae-g'), { rows: data, cols: [{ key: 'emp_no', label: L('الرقم', 'No.') }, { key: 'name', label: L('الاسم', 'Name') }, { key: 'position', label: L('الوظيفة', 'Position') }, { key: 'dept', label: L('القسم', 'Department') },
    { key: 'emp_type', label: L('النوع', 'Type'), v: e => type[e.emp_type] || e.emp_type || '' }, { key: 'basic_salary', label: L('الأساسي', 'Basic'), num: true }, { key: 'salary', label: L('الراتب', 'Salary'), num: true },
    { key: 'day_rate', label: L('اليومية', 'Day rate'), num: true }, { key: 'hour_rate', label: L('الساعة', 'Hour rate'), num: true }, { key: 'active', label: L('نشط', 'Active'), v: e => e.active ? '✔' : '—' }] });
}
