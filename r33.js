/* RAFCO ERP 2.32 — N60: per-user permissions.
   CEO screen: pick a user → every page with view / add / edit / delete / approve, data scope per section,
   amount limits, templates (several per user), temporary grants, "see the program as him", audit.
   The server enforces the same table (supabase/53_perms.sql). Users with no custom permissions keep their role. */
'use strict';

const PERM_ACTS = [['v', L('عرض', 'View')], ['a', L('إضافة', 'Add')], ['e', L('تعديل', 'Edit')], ['d', L('حذف', 'Delete')], ['p', L('اعتماد', 'Approve')]];
const PERM_SCOPES = [['all', L('كل البيانات', 'All data')], ['dept', L('قسمه بس', 'His department')], ['projects', L('مشاريعه بس (فريق المشروع)', 'His projects (project team)')], ['own', L('اللي هو عمله بس', 'Only his own records')]];
const PERM_LIMITS = [['po', L('اعتماد أوامر الشراء حتى', 'Approve purchase orders up to')], ['custody', L('اعتماد مصروفات العهد حتى', 'Approve custody expenses up to')], ['pay', L('اعتماد شيت الدفعات حتى', 'Approve payment sheets up to')]];
const PERM_GRP = { home: L('عام', 'General'), admin: L('الإدارة', 'Admin'), pc: L('التكاليف', 'Costing'), fleet: L('الحركة والسيارات', 'Fleet'), cust: L('العهد', 'Custody'), hr: L('الموارد البشرية', 'HR'), qa: L('الجودة', 'QA / QC') };
const permGrpName = g => MODULES[g] ? L(MODULES[g].ar, MODULES[g].en) : PERM_GRP[g] || g;
const permAddChars = (a, b) => { let s = a || ''; for (const c of b || '') if (!s.includes(c)) s += c; return s; };

// every page that can be given (the soon-placeholders only when the section has nothing real)
function permPages() {
  const out = [];
  for (const [k, p] of Object.entries(PAGES)) {
    if (!p || k === 'home' || k === 'perms') continue;
    if (k.startsWith('m_') && Object.entries(PAGES).some(([k2, q]) => q.g === p.g && !k2.startsWith('m_'))) continue;
    out.push({ k, g: p.g || 'home', t: p.t || k, sub: !!p.sub });
  }
  const order = ['home', ...Object.keys(MODULES), 'pc', 'cust', 'fleet', 'hr', 'qa', 'admin'];
  return out.sort((a, b) => ((order.indexOf(a.g) + 1 || 99) - (order.indexOf(b.g) + 1 || 99)) || a.t.localeCompare(b.t, 'ar'));
}
// same merge as perm_eff() on the server
function permMerge(row, tpls) {
  if (!row || row.active === false) return { has: false };
  const pages = {}, scopes = {}, limits = {}, rank = { own: 1, projects: 2, dept: 3, all: 4 };
  for (const t of tpls.filter(t => (row.templates || []).includes(t.id))) {
    for (const [k, v] of Object.entries(t.perms || {})) pages[k] = permAddChars(pages[k], v);
    for (const [k, v] of Object.entries(t.scopes || {})) if (!scopes[k] || (rank[v] || 4) > (rank[scopes[k]] || 0)) scopes[k] = v;
    for (const [k, v] of Object.entries(t.limits || {})) if (v !== '' && v != null && (limits[k] == null || Number(v) > limits[k])) limits[k] = Number(v);
  }
  for (const [k, v] of Object.entries(row.perms || {})) { let c = permAddChars(pages[k], v.g); for (const x of v.r || '') c = c.replace(x, ''); pages[k] = c; }
  const day = today();
  for (const t of row.temp || []) if ((t.until || '') >= day) pages[t.page] = permAddChars(pages[t.page], t.acts || 'v');
  Object.assign(scopes, row.scopes || {});
  for (const [k, v] of Object.entries(row.limits || {})) if (v !== '' && v != null) limits[k] = Number(v);
  return { has: true, pages, scopes, limits };
}

// ---------- applying the permissions in this session ----------
const permOn = () => !!(S.perm?.has && S.perm.enforced !== false && (S.profile?.role !== 'admin' || S._permAs));
const permCan = (page, act = 'v') => { if (!permOn()) return true; if (['home', 'inbox'].includes(page)) return true; return String((S.perm.pages?.[page] ?? S.perm.pages?.[PAGES[page]?.permAs]) || '').includes(act); };   // permAs: a screen inside another page, with that page's permissions unless it has its own
window.permCan = permCan;
let PERM_ROLES0 = null;
function permApplyModules() {
  if (!PERM_ROLES0) PERM_ROLES0 = Object.fromEntries(Object.entries(MODULES).map(([k, m]) => [k, [...(m.roles || [])]]));
  const role = S.profile?.role;
  for (const [k, m] of Object.entries(MODULES)) {
    m.roles = [...PERM_ROLES0[k]];
    if (!permOn()) continue;
    const any = Object.entries(PAGES).some(([pk, p]) => p.g === k && permCan(pk, 'v'));
    if (any && !m.roles.includes(role)) m.roles.push(role);
    if (!any) m.roles = m.roles.filter(r => r !== role);
  }
}
async function permLoad() {
  try { const { data, error } = await S.sb.rpc('perm_me'); if (error) throw error; S.perm = data || { has: false }; } catch (e) { console.warn('perm_me', e); S.perm = { has: false }; }
  permApplyModules();
}
{ const base = loadMaster; loadMaster = async function () { await base.apply(this, arguments); await permLoad(); }; }
{ const base = buildNav; buildNav = function () {
    if (permOn() && PAGES[S.page] && !permCan(S.page)) S.page = 'home';
    base();
    if (!permOn()) return;
    $$('#nav-links a[data-p]').forEach(a => { if (!permCan(a.dataset.p)) a.remove(); });
    $$('#mtabs [data-mt]').forEach(a => { if (!permCan(a.dataset.mt)) a.remove(); });
    $$('#nav-links .nav-group').forEach(g => { let n = g.nextElementSibling; if (!n || n.classList.contains('nav-group')) g.remove(); });
    permBanner(); }; }
{ const base = go; go = async function (p, ...rest) {
    if (permOn() && PAGES[p] && !permCan(p)) {   // another page of the same section he may open, else home
      const alt = Object.keys(PAGES).find(pk => PAGES[pk].g === PAGES[p].g && PAGES[p].g !== 'home' && !PAGES[pk].sub && permCan(pk));
      if (!alt) toast(L('ليس لديك صلاحية للصفحة دي', 'You have no access to this page'), true); p = alt || 'home'; }
    const r = await base(p, ...rest); permHints(); return r; }; }
// buttons the user cannot use on this page are hidden (the server refuses them anyway)
const PERM_BTN = { a: /^\s*(\+|➕)|جديد|إضافة|اضافة|\bNew\b|\bAdd\b/, d: /حذف|🗑|\bDelete\b/, p: /اعتماد|اعتمد|✔ Approve|\bApprove\b|Release/ };
function permHints(scope) {
  if (!permOn()) return; const pg = S.page; if (['home', 'inbox'].includes(pg)) return;
  const root = scope || document;
  for (const [act, re] of Object.entries(PERM_BTN)) if (!permCan(pg, act))
    $$('#page .btn, #modals .btn', root === document ? document : root).forEach(b => { if (re.test(b.textContent || '') && !b.dataset.permOk) { b.style.display = 'none'; b.dataset.permHid = act; } });
}
new MutationObserver(() => { if (permOn()) { clearTimeout(S._permT); S._permT = setTimeout(() => permHints(), 80); } }).observe(document.documentElement, { childList: true, subtree: true });
{ const base = errText; errText = function (e) { const t = base(e); return /row-level security|violates row-level|permission denied/i.test(String(t)) ? L('ليس لديك صلاحية للعملية دي — كلم السي إي أو لو محتاجها', 'You have no permission for this — ask the CEO if you need it') : t; }; }
// personal PO approval limit (the procurement manager approves up to it; above goes to the CEO)
if (typeof poLimit === 'function') { const base = poLimit; poLimit = async function () { const g = await base(); const my = S.perm?.limits?.po; const appr = (typeof procMgrOnly === 'function' && procMgrOnly()); return permOn() && appr && my != null ? Number(my) : g; }; }

// ---------- "see the program as him" ----------
function permBanner() {
  let b = $('#perm-as');
  if (!S._permAs) { b?.remove(); return; }
  if (!b) { document.body.insertAdjacentHTML('afterbegin', `<div id="perm-as" class="perm-as"></div>`); b = $('#perm-as'); }
  b.innerHTML = `👁 ${L('بتشوف البرنامج زي', 'Viewing the program as')} <b>${esc(S._permAs.name)}</b> (${esc(ROLE_AR[S.profile.role] || S.profile.role)}) — ${L('الصفحات والأزرار بصلاحياته، والبيانات بصلاحياتك أنت', 'pages and buttons as his permissions; the data is still yours')} <button class="btn sm" id="perm-x">✕ ${L('رجوع لحسابي', 'Back to my account')}</button>`;
  $('#perm-x', b).onclick = () => permAsEnd();
}
function permAsStart(prof, eff) {
  S._permAs = { name: prof.full_name || prof.email, real: S.profile, realPerm: S.perm };
  S.profile = { ...S.profile, role: prof.role, dept: prof.dept, pos: prof.pos || null, depts: prof.depts || [], view_depts: prof.view_depts || [] }; S.perm = { ...(eff.has ? eff : { has: false }), enforced: true };
  permApplyModules(); go('home');
}
function permAsEnd() { if (!S._permAs) return; S.profile = S._permAs.real; S.perm = S._permAs.realPerm; S._permAs = null; permApplyModules(); go('perms'); }

// ---------- the CEO screen ----------
PAGES.perms = { t: L('الصلاحيات', 'Permissions'), ico: '🔐', r: () => pagePerms(), g: 'admin', admin: true };
async function pagePerms(tab) {
  if (!isCEO()) return go('home');
  tab = tab || S._permTab || 'users'; S._permTab = tab;
  // keep the server's page list in step with this version
  const pl = permPages(); S.sb.from('perm_pages').upsert(pl.map(p => ({ page: p.k, module: p.g, title: p.t, updated_at: new Date().toISOString() })), { onConflict: 'page' }).then(({ error }) => error && console.warn(error));
  const [{ data: profs }, { data: tpls }, { data: ups }, { data: st }] = await Promise.all([
    S.sb.from('profiles').select('id,full_name,email,role,dept,active,pos,depts,view_depts').order('full_name'), S.sb.from('perm_templates').select('*').order('name'),
    S.sb.from('user_perms').select('*'), S.sb.from('app_settings').select('value').eq('key', 'perm_enforce').maybeSingle()]);
  const enforced = !(st && (st.value === false || st.value === 'false'));
  S._permData = { profs: profs || [], tpls: tpls || [], ups: ups || [] };
  $('#page').innerHTML = `<div class="page-head"><h1>🔐 ${L('الصلاحيات', 'Permissions')}</h1><div class="grow"></div>
      <label class="chk" title="${esc(L('لو قفلته السيرفر بيرجع لصلاحيات الأدوار القديمة لكل الناس', 'Off = the server goes back to the old role rules for everyone'))}"><input type="checkbox" id="pm-enf" ${enforced ? 'checked' : ''}> ${L('تطبيق الصلاحيات على السيرفر', 'Enforce on the server')}</label></div>
    <div class="chips" id="pm-tabs">${[['users', L('المستخدمين', 'Users')], ['tpl', L('القوالب', 'Templates')], ['log', L('سجل التغييرات', 'Change log')]].map(([k, t]) => `<span class="chip ${k === tab ? 'on' : ''}" data-pt="${k}">${t}</span>`).join('')}</div>
    <div id="pm-body"></div>`;
  $$('[data-pt]').forEach(c => c.onclick = () => pagePerms(c.dataset.pt));
  $('#pm-enf').onchange = async e => { const v = e.target.checked; const { error } = await S.sb.from('app_settings').upsert({ key: 'perm_enforce', value: v }, { onConflict: 'key' }); if (error) { e.target.checked = !v; return fail(error); } toast(v ? L('الصلاحيات متطبقة', 'Permissions enforced') : L('اتقفلت — الأدوار القديمة شغالة', 'Off — the old roles apply')); };
  if (tab === 'users') permUsersTab(); else if (tab === 'tpl') permTplTab(); else permLogTab();
}
function permUsersTab() {
  const { profs, ups } = S._permData, box = $('#pm-body');
  const act = profs.filter(p => p.role !== 'pending');
  box.innerHTML = `<div class="perm-wrap"><div class="perm-list card"><input id="pm-q" placeholder="${esc(L('دور على اسم…', 'Search a name…'))}">
      <div id="pm-ul">${act.map(p => { const u = ups.find(x => x.user_id === p.id); return `<div class="perm-u ${p.active ? '' : 'muted'}" data-u="${p.id}"><b>${esc(p.full_name || p.email)}</b><div class="muted">${esc(ROLE_AR[p.role] || p.role)}${p.dept ? ' — ' + esc(p.dept) : ''} ${u?.active ? `<span class="pill in">${L('مخصص', 'custom')}</span>` : ''}${p.role === 'admin' ? `<span class="pill gray">${L('كل حاجة', 'everything')}</span>` : ''}</div></div>`; }).join('')}</div></div>
    <div class="perm-ed card" id="pm-ed"><p class="muted">${L('اختار حد من القايمة. اللي مالوش صلاحيات مخصصة بيشتغل بصلاحيات الدور بتاعه زي ما هو.', 'Pick someone. People with no custom permissions keep the rules of their role.')}</p></div></div>`;
  $('#pm-q').oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.perm-u', box).forEach(d => d.style.display = !q || d.textContent.toLowerCase().includes(q) ? '' : 'none'); };
  $$('.perm-u', box).forEach(d => d.onclick = () => { $$('.perm-u', box).forEach(x => x.classList.toggle('on', x === d)); permUserEd(d.dataset.u); });
  if (S._permUser) $(`.perm-u[data-u="${S._permUser}"]`, box)?.click();
}
// the matrix: rows = pages, cols = acts. state(k, c) → {on, from: 'tpl'|'own'|'temp'|''}
function permMatrix(el, o) {
  const pages = permPages(), groups = [...new Set(pages.map(p => p.g))];
  el.innerHTML = `<div class="tbl-wrap"><table class="lines perm-m"><thead><tr><th>${L('الصفحة', 'Page')}</th>${PERM_ACTS.map(([c, t]) => `<th class="c">${t}</th>`).join('')}</tr></thead><tbody>
    ${groups.map(g => `<tr class="perm-g"><td colspan="${PERM_ACTS.length + 1}"><b>${esc(permGrpName(g))}</b>
        ${o.scope ? `<select data-sc="${esc(g)}" class="sm">${o.scope.inherit ? `<option value="">${L('النطاق من القالب', 'Scope from template')}</option>` : `<option value="">${L('النطاق: كل البيانات', 'Scope: all data')}</option>`}${PERM_SCOPES.map(([k, t]) => `<option value="${k}" ${o.scope.get(g) === k ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ''}
        <span class="link" data-ga="${esc(g)}">✓ ${L('الكل', 'all')}</span> · <span class="link" data-gv="${esc(g)}">👁 ${L('عرض بس', 'view only')}</span> · <span class="link neg" data-gn="${esc(g)}">✕ ${L('ولا حاجة', 'none')}</span></td></tr>
      ${pages.filter(p => p.g === g).map(p => `<tr data-pk="${esc(p.k)}"><td>${esc(p.t)}${p.sub ? ' <span class="muted">(فرعية)</span>' : ''}</td>${PERM_ACTS.map(([c]) => `<td class="c perm-c" data-c="${c}"></td>`).join('')}</tr>`).join('')}`).join('')}
    </tbody></table></div>`;
  const paint = tr => { const k = tr.dataset.pk; $$('[data-c]', tr).forEach(td => { const s = o.state(k, td.dataset.c); td.className = 'c perm-c ' + (s.on ? 'on' : 'off') + (s.from ? ' f-' + s.from : ''); td.textContent = s.on ? '✓' : s.from === 'own' ? '✕' : '·'; td.title = s.from === 'tpl' ? L('من القالب', 'from the template') : s.from === 'own' ? L('متغير للشخص ده', 'changed for this person') : s.from === 'temp' ? L('صلاحية مؤقتة', 'temporary') : ''; }); };
  $$('tr[data-pk]', el).forEach(tr => { paint(tr); $$('[data-c]', tr).forEach(td => td.onclick = () => { o.toggle(tr.dataset.pk, td.dataset.c); paint(tr); }); });
  const rows = g => $$('tr[data-pk]', el).filter(tr => pages.find(p => p.k === tr.dataset.pk)?.g === g);
  $$('[data-ga]', el).forEach(a => a.onclick = () => rows(a.dataset.ga).forEach(tr => { PERM_ACTS.forEach(([c]) => o.set(tr.dataset.pk, c, true)); paint(tr); }));
  $$('[data-gv]', el).forEach(a => a.onclick = () => rows(a.dataset.gv).forEach(tr => { PERM_ACTS.forEach(([c]) => o.set(tr.dataset.pk, c, c === 'v')); paint(tr); }));
  $$('[data-gn]', el).forEach(a => a.onclick = () => rows(a.dataset.gn).forEach(tr => { PERM_ACTS.forEach(([c]) => o.set(tr.dataset.pk, c, false)); paint(tr); }));
  if (o.scope) $$('[data-sc]', el).forEach(s => s.onchange = () => o.scope.set(s.dataset.sc, s.value));
}
function permLimitsHtml(lim, inherit) {
  return `<div class="form-grid">${PERM_LIMITS.map(([k, t]) => `<div class="field"><label>${t} (SAR)</label><input type="number" min="0" step="1" data-lim="${k}" value="${esc(lim?.[k] ?? '')}" placeholder="${esc(inherit ? L('من القالب / من غير حد خاص', 'from template / no own limit') : L('من غير حد', 'no limit'))}"></div>`).join('')}</div>`;
}
const permReadLimits = el => Object.fromEntries($$('[data-lim]', el).map(i => [i.dataset.lim, i.value.trim()]).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]));
function permUserEd(uid) {
  S._permUser = uid;
  const { profs, tpls, ups } = S._permData, p = profs.find(x => x.id === uid), ed = $('#pm-ed');
  const u0 = ups.find(x => x.user_id === uid);
  const row = u0 ? JSON.parse(JSON.stringify(u0)) : { user_id: uid, templates: [], perms: {}, scopes: {}, limits: {}, temp: [], active: true };
  if (p.role === 'admin') { ed.innerHTML = `<h3>${esc(p.full_name || p.email)}</h3><p>${L('ده حساب السي إي أو — بيشوف ويعمل كل حاجة، ومينفعش يتقفل عليه حاجة.', 'This is the CEO account — it can see and do everything and cannot be limited.')}</p>`; return; }
  const tplEff = () => permMerge({ ...row, perms: {}, temp: [], scopes: {}, limits: {} }, tpls);
  ed.innerHTML = `<div class="page-head"><h3>${esc(p.full_name || p.email)} <span class="muted">— ${esc(ROLE_AR[p.role] || p.role)}${p.dept ? ' / ' + esc(p.dept) : ''}</span></h3><div class="grow"></div>
      <button class="btn ghost" id="pu-as">👁 ${L('شوف البرنامج زيه', 'See the program as him')}</button>
      ${u0 ? `<button class="btn ghost" id="pu-rm">↺ ${L('رجّعه لصلاحيات الدور', 'Back to role rules')}</button>` : ''}
      <button class="btn green" id="pu-save">💾 ${L('حفظ', 'Save')}</button></div>
    ${u0 ? '' : `<div class="msg wait">${L('الشخص ده لسه شغال بصلاحيات الدور. أول ما تحفظ هنا هيشتغل بالصلاحيات اللي هتحددها بس.', 'This person still works with the role rules. Once you save here, only the permissions you set apply.')}</div>`}
    <h4>${L('القوالب', 'Templates')}</h4><div class="chips" id="pu-tpl">${tpls.length ? tpls.map(t => `<label class="chip ${row.templates.includes(t.id) ? 'on' : ''}"><input type="checkbox" value="${t.id}" ${row.templates.includes(t.id) ? 'checked' : ''} hidden> ${esc(t.name)}</label>`).join('') : `<span class="muted">${L('مفيش قوالب لسه — اعملها من تاب القوالب', 'No templates yet — make them in the Templates tab')}</span>`}</div>
    <h4>${L('الصفحات', 'Pages')} <span class="muted" style="font-weight:normal">${L('رمادي = من القالب، أخضر = اديته له، أحمر ✕ = اتشال منه', 'grey = from template, green = given to him, red ✕ = taken from him')}</span></h4><div id="pu-m"></div>
    <h4>${L('حدود المبالغ', 'Amount limits')}</h4><div id="pu-lim">${permLimitsHtml(row.limits, true)}</div>
    <h4>${L('صلاحيات مؤقتة', 'Temporary grants')}</h4><div id="pu-tmp"></div>`;
  const draw = () => permMatrix($('#pu-m', ed), {
    state: (k, c) => { const t = String(tplEff().pages?.[k] || '').includes(c), o = row.perms[k] || {}, tmp = (row.temp || []).some(x => x.page === k && (x.until || '') >= today() && (x.acts || 'v').includes(c));
      if ((o.r || '').includes(c)) return { on: tmp, from: tmp ? 'temp' : 'own' }; if ((o.g || '').includes(c)) return { on: true, from: 'own' }; if (t) return { on: true, from: 'tpl' }; return { on: tmp, from: tmp ? 'temp' : '' }; },
    toggle: (k, c) => { const t = String(tplEff().pages?.[k] || '').includes(c), o = row.perms[k] = row.perms[k] || { g: '', r: '' };
      const on = (o.g || '').includes(c) || (t && !(o.r || '').includes(c)); permSetOwn(row, k, c, !on, t); },
    set: (k, c, on) => permSetOwn(row, k, c, on, String(tplEff().pages?.[k] || '').includes(c)),
    scope: { inherit: true, get: g => row.scopes[g] || '', set: (g, v) => { if (v) row.scopes[g] = v; else delete row.scopes[g]; } } });
  draw();
  $$('#pu-tpl input', ed).forEach(i => i.onchange = () => { i.closest('.chip').classList.toggle('on', i.checked); row.templates = $$('#pu-tpl input', ed).filter(x => x.checked).map(x => x.value); draw(); });
  const drawTmp = () => { const el = $('#pu-tmp', ed), pages = permPages();
    el.innerHTML = `${(row.temp || []).length ? `<table class="lines"><thead><tr><th>${L('الصفحة', 'Page')}</th><th>${L('الصلاحية', 'Acts')}</th><th>${L('لحد', 'Until')}</th><th></th></tr></thead><tbody>${row.temp.map((t, i) => `<tr class="${(t.until || '') < today() ? 'muted' : ''}"><td>${esc(PAGES[t.page]?.t || t.page)}</td><td>${esc((t.acts || 'v').split('').map(c => PERM_ACTS.find(a => a[0] === c)?.[1] || c).join('، '))}</td><td class="ltr">${esc(t.until)}${(t.until || '') < today() ? ' — ' + L('انتهت', 'ended') : ''}</td><td><span class="link neg" data-tx="${i}">✕</span></td></tr>`).join('')}</tbody></table>` : ''}
      <div class="filters"><div><label>${L('الصفحة', 'Page')}</label><select id="pt-p">${pages.map(p => `<option value="${esc(p.k)}">${esc(permGrpName(p.g))} — ${esc(p.t)}</option>`).join('')}</select></div>
        <div><label>${L('الصلاحية', 'Acts')}</label><div>${PERM_ACTS.map(([c, t]) => `<label class="chk"><input type="checkbox" data-ta="${c}" ${c === 'v' ? 'checked' : ''}> ${t}</label>`).join(' ')}</div></div>
        <div><label>${L('لحد يوم', 'Until')}</label><input type="date" id="pt-u" value="${esc(new Date(Date.now() + 7 * 864e5).toYMD ? new Date(Date.now() + 7 * 864e5).toYMD() : '')}"></div>
        <div><label>&nbsp;</label><button class="btn ghost sm" id="pt-add">➕ ${L('اديله صلاحية مؤقتة', 'Add a temporary grant')}</button></div></div>`;
    $$('[data-tx]', el).forEach(x => x.onclick = () => { row.temp.splice(Number(x.dataset.tx), 1); drawTmp(); draw(); });
    $('#pt-add', el).dataset.permOk = '1';
    $('#pt-add', el).onclick = () => { const acts = $$('[data-ta]', el).filter(c => c.checked).map(c => c.dataset.ta).join(''), until = $('#pt-u', el).value;
      if (!acts || !until) return toast(L('اختار الصلاحية والتاريخ', 'Pick the acts and the date'), true);
      row.temp = [...(row.temp || []), { page: $('#pt-p', el).value, acts, until, by: myName() }]; drawTmp(); draw(); }; };
  drawTmp();
  $('#pu-save', ed).onclick = async () => {
    row.limits = permReadLimits($('#pu-lim', ed));
    for (const [k, v] of Object.entries(row.perms)) if (!v.g && !v.r) delete row.perms[k];
    const rec = { user_id: uid, templates: row.templates, perms: row.perms, scopes: row.scopes, limits: row.limits, temp: row.temp || [], active: true, updated_at: new Date().toISOString() };
    // N112 (2.37.3): saving a person with no allowed page hid the whole program from him — refuse it and point to the right buttons
    if (!rec.templates.length && !Object.values(rec.perms).some(v => v.g) && !rec.temp.length) return toast(L('مش هينفع تحفظ من غير ولا صفحة — كده البرنامج كله هيتقفل عليه. علّم على الصفحات المسموحة له (أو اختار قالب)، ولو عايزه يرجع لصلاحيات دوره دوس "رجّعه لصلاحيات الدور".', 'Cannot save with no page — the whole program would be hidden from him. Tick his pages (or pick a template), or use "Back to the role rules".'), true);
    const { error } = await S.sb.from('user_perms').upsert(rec, { onConflict: 'user_id' }); if (error) return fail(error);
    toast(L('اتحفظت الصلاحيات — هتتطبق عليه أول ما يفتح البرنامج تاني', 'Saved — it applies the next time he opens the program')); pagePerms('users');
  };
  $('#pu-as', ed).onclick = () => { row.limits = permReadLimits($('#pu-lim', ed)); permAsStart(p, u0 || Object.keys(row.perms).length || row.templates.length ? permMerge(row, tpls) : { has: false }); };
  const rm = $('#pu-rm', ed); if (rm) rm.onclick = async () => { if (!(await confirmBox(L('ترجّعه لصلاحيات الدور بتاعه وتمسح الصلاحيات المخصصة؟ (بتتسجل في سجل التغييرات)', 'Back to his role rules and remove the custom permissions? (kept in the change log)')))) return;
    const { error } = await S.sb.from('user_perms').delete().eq('user_id', uid); if (error) return fail(error); toast(L('رجع لصلاحيات الدور', 'Back to the role rules')); pagePerms('users'); };
}
function permSetOwn(row, k, c, on, fromTpl) {
  const o = row.perms[k] = row.perms[k] || { g: '', r: '' };
  o.g = (o.g || '').replace(c, ''); o.r = (o.r || '').replace(c, '');
  if (on && !fromTpl) o.g += c; if (!on && fromTpl) o.r += c;
  if (!o.g && !o.r) delete row.perms[k];
}
// ---------- templates ----------
function permTplTab() {
  const { tpls, ups } = S._permData, box = $('#pm-body');
  box.innerHTML = `<div class="perm-wrap"><div class="perm-list card">
      <button class="btn sm" id="tp-new">➕ ${L('قالب جديد', 'New template')}</button> <button class="btn ghost sm" id="tp-roles" title="${esc(L('قالب لكل دور بنفس الصفحات اللي الدور بيشوفها النهارده', 'One template per role with the pages that role sees today'))}">⚙ ${L('اعمل القوالب من الأدوار', 'Make templates from the roles')}</button>
      <div>${tpls.map(t => `<div class="perm-u" data-t="${t.id}"><b>${esc(t.name)}</b><div class="muted">${Object.keys(t.perms || {}).length} ${L('صفحة', 'pages')} — ${ups.filter(u => (u.templates || []).includes(t.id)).length} ${L('شخص', 'people')}</div></div>`).join('')}</div></div>
    <div class="perm-ed card" id="tp-ed"><p class="muted">${L('القالب = مجموعة صلاحيات جاهزة (محاسب، مدير مشروع، أمين مخزن…). تعديل القالب بيتطبق على كل اللي عليه.', 'A template is a ready set of permissions (accountant, PM, storekeeper…). Editing it updates everyone on it.')}</p></div></div>`;
  $$('[data-t]', box).forEach(d => d.onclick = () => { $$('[data-t]', box).forEach(x => x.classList.toggle('on', x === d)); permTplEd(tpls.find(t => t.id === d.dataset.t)); });
  $('#tp-new').onclick = () => permTplEd({ name: '', perms: {}, scopes: {}, limits: {} });
  $('#tp-roles').onclick = async () => {
    const roles = Object.keys(ROLE_AR).filter(r => !['admin', 'pending', 'viewer'].includes(r)), have = new Set(tpls.map(t => t.name)), mk = [];
    for (const r of roles) { const nm = ROLE_AR[r]; if (have.has(nm)) continue;
      const perms = {}; for (const [k, p] of Object.entries(PAGES)) { if (k === 'perms' || p.g === 'admin') continue; const ok = p.g === 'home' || (PERM_ROLES0?.[p.g] || MODULES[p.g]?.roles || []).includes(r); if (ok) perms[k] = 'vaedp'; }
      mk.push({ name: nm, perms, scopes: {}, limits: {} }); }
    if (!mk.length) return toast(L('كل الأدوار ليها قوالب بالفعل', 'Every role already has a template'));
    if (!(await confirmBox(`${L('هيتعمل', 'Will make')} ${mk.length} ${L('قالب', 'templates')}: ${mk.map(x => x.name).join('، ')}`))) return;
    const { error } = await S.sb.from('perm_templates').insert(mk); if (error) return fail(error); toast(L('اتعملت القوالب — راجعها وعدّل اللي محتاج', 'Templates made — review and adjust them')); pagePerms('tpl'); };
}
function permTplEd(t) {
  const ed = $('#tp-ed'), row = JSON.parse(JSON.stringify(t)); row.perms = row.perms || {}; row.scopes = row.scopes || {};
  const n = S._permData.ups.filter(u => (u.templates || []).includes(t.id)).length;
  ed.innerHTML = `<div class="page-head"><div class="field" style="flex:1"><label>${L('اسم القالب', 'Template name')}</label><input id="tp-n" value="${esc(row.name || '')}"></div><div class="grow"></div>
      ${t.id ? `<button class="btn ghost red" id="tp-del" data-perm-ok="1">🗑 ${L('امسح', 'Delete')}</button>` : ''}<button class="btn green" id="tp-save">💾 ${L('حفظ', 'Save')}</button></div>
    ${n ? `<div class="msg wait">${L('القالب ده عليه', 'This template is used by')} ${n} ${L('شخص — أي تعديل هيتطبق عليهم كلهم.', 'people — any change applies to all of them.')}</div>` : ''}
    <div id="tp-m"></div><h4>${L('حدود المبالغ', 'Amount limits')}</h4><div id="tp-lim">${permLimitsHtml(row.limits, false)}</div>`;
  permMatrix($('#tp-m', ed), { state: (k, c) => ({ on: String(row.perms[k] || '').includes(c), from: '' }),
    toggle: (k, c) => { const s = String(row.perms[k] || ''); row.perms[k] = s.includes(c) ? s.replace(c, '') : s + c; if (!row.perms[k]) delete row.perms[k]; },
    set: (k, c, on) => { let s = String(row.perms[k] || '').replace(c, ''); if (on) s += c; if (s) row.perms[k] = s; else delete row.perms[k]; },
    scope: { inherit: false, get: g => row.scopes[g] || '', set: (g, v) => { if (v && v !== 'all') row.scopes[g] = v; else delete row.scopes[g]; } } });
  $('#tp-save', ed).onclick = async () => { const name = $('#tp-n', ed).value.trim(); if (!name) return toast(L('اكتب اسم القالب', 'Write the template name'), true);
    const rec = { name, perms: row.perms, scopes: row.scopes, limits: permReadLimits($('#tp-lim', ed)), updated_at: new Date().toISOString() };
    const { error } = t.id ? await S.sb.from('perm_templates').update(rec).eq('id', t.id) : await S.sb.from('perm_templates').insert(rec); if (error) return fail(error);
    toast(L('اتحفظ القالب', 'Template saved')); pagePerms('tpl'); };
  const d = $('#tp-del', ed); if (d) d.onclick = async () => { if (!(await confirmBox(`${L('تمسح القالب', 'Delete the template')} "${t.name}"؟ ${n ? L('الناس اللي عليه هيتشال منهم.', 'It is removed from the people on it.') : ''}`))) return;
    for (const u of S._permData.ups.filter(u => (u.templates || []).includes(t.id))) await S.sb.from('user_perms').update({ templates: u.templates.filter(x => x !== t.id) }).eq('user_id', u.user_id);
    const { error } = await S.sb.from('perm_templates').delete().eq('id', t.id); if (error) return fail(error); toast(L('اتمسح', 'Deleted')); pagePerms('tpl'); };
}
// ---------- change log ----------
async function permLogTab() {
  const box = $('#pm-body'); box.innerHTML = '<div class="loading"></div>';
  const rows = await fetchAll(() => S.sb.from('perm_audit').select('*').order('at', { ascending: false }).limit(1000)).catch(e => { fail(e); return []; });
  const what = r => { if (!r.before) return L('اتعمل', 'created'); if (!r.after) return L('اتشال', 'removed');
    const a = r.before, b = r.after, out = [];
    const pa = JSON.stringify(a.perms || {}), pb = JSON.stringify(b.perms || {}); if (pa !== pb) out.push(L('الصفحات', 'pages'));
    if (JSON.stringify(a.templates || []) !== JSON.stringify(b.templates || [])) out.push(L('القوالب', 'templates'));
    if (JSON.stringify(a.scopes || {}) !== JSON.stringify(b.scopes || {})) out.push(L('النطاق', 'scope'));
    if (JSON.stringify(a.limits || {}) !== JSON.stringify(b.limits || {})) out.push(L('الحدود', 'limits'));
    if (JSON.stringify(a.temp || []) !== JSON.stringify(b.temp || [])) out.push(L('المؤقت', 'temporary'));
    if (a.name !== b.name && b.name) out.push(L('الاسم', 'name'));
    return out.join('، ') || '—'; };
  box.innerHTML = '<div id="pl-g"></div>';
  grid($('#pl-g'), { rows, sortKey: 'at', sortDesc: true, cols: [
    { key: 'at', label: L('الوقت', 'When'), f: r => esc(String(r.at || '').slice(0, 16).replace('T', ' ')) },
    { key: 'by_name', label: L('مين', 'By') }, { key: 'target_kind', label: L('على', 'On'), f: r => r.target_kind === 'user' ? '👤' : '📋' },
    { key: 'target_name', label: L('الاسم', 'Name') }, { key: 'x', label: L('اتغير', 'Changed'), v: r => what(r) }] });
}
