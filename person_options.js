/* RAFCO ERP — two options on a person, switched only by the CEO on the Users screen:
   add_order: adds orders in Sales and sees only those; full: the whole system, except users, permissions and the private chats.
   Server side: supabase/1_person_options.sql (the server decides; this file only follows it). */
'use strict';

const ownProfile = () => S._ownProfile || S.profile;             // the person's own position, also while the full option is laid over it
const isOwner = () => isCEO() && !S.perm?.opt?.full;             // the CEO in person
const OWNER_PAGES = ['users', 'perms', 'feedback'];
const fullSys = () => !!S.perm?.opt?.full;

{ const base = permLoad; permLoad = async function () {
    if (S._ownProfile) { S.profile = S._ownProfile; S._ownProfile = null; }
    await base.apply(this, arguments); const o = S.perm.opt || {};
    if (o.add_order && S.perm.pages) S.perm.pages.add_order = 'vae';
    if (!o.full) return;
    S._ownProfile = S.profile; S.profile = { ...S.profile, role: 'admin', pos: 'ceo' }; permApplyModules();
    if (!S.clients) S.clients = await fetchAll(() => S.sb.from('clients').select('*').order('name')).catch(() => []);
    fullNotices(); }; }
// the CEO's notices come to the holder too, but not the ones about the private chats of the suggestions box; and their own keep coming
{ const base = myTargets; myTargets = function () { const t = base(); if (!S._ownProfile) return t; const full = S.profile; S.profile = S._ownProfile; try { return [...new Set([...t, ...base()])]; } finally { S.profile = full; } }; }
function fullNotices() {
  if (S.sb._fullWrap) return; S.sb._fullWrap = true; const from = S.sb.from.bind(S.sb);
  S.sb.from = function (t) { const q = from(t); if (t !== 'notices' || !fullSys()) return q; const sel = q.select.bind(q); q.select = (...x) => sel(...x).or('kind.is.null,kind.neq.fb,target.neq.ceo'); return q; };
}
{ const base = go; go = async function (p, ...rest) {
    if (fullSys() && OWNER_PAGES.includes(p)) { toast(L('المستخدمين والصلاحيات للـ CEO بس', 'Users and permissions are for the CEO only'), true); p = 'home'; }
    return base(p, ...rest); }; }
{ const base = buildNav; buildNav = function () { base();
    if (fullSys()) { OWNER_PAGES.forEach(k => $$(`#nav-links a[data-p="${k}"], #mtabs [data-mt="${k}"]`).forEach(a => a.remove())); }
    const r = $('#me-role'); if (r) { if (fullSys()) { r.dataset.own ??= r.textContent; r.textContent = L('صلاحيات السيستم كله', 'Full system access'); } else if (r.dataset.own) { r.textContent = r.dataset.own; delete r.dataset.own; } }
    if (!S.perm?.opt?.add_order || fullSys() || $('#nav-links [data-p="add_order"]')) return;
    const at = $('#nav-links a[data-p="inbox"]') || $('#nav-links a[data-p="home"]'); if (!at) return;
    at.insertAdjacentHTML('afterend', `<a data-p="add_order" class="${S.page === 'add_order' ? 'active' : ''}"><span class="ico">➕</span><span class="t">${PAGES.add_order.t}</span></a>`);
    $('#nav-links [data-p="add_order"]').onclick = () => go('add_order'); }; }
{ const base = permPages; permPages = function () { return base().filter(p => p.k !== 'add_order'); }; }   // opened by the option, never by the list of pages

// ---------- on the Users screen ----------
async function posOptLoad() { const { data, error } = await S.sb.from('pos_options').select('*'); S._posOpt = error ? null : data || []; }   // null: this server does not have the options yet
const posOptOf = id => (S._posOpt || []).find(o => o.user_id === id) || {};
const posOptHtml = o => `<div id="pos-o"><h3 class="sec">${L('اختيارات إضافية', 'Extra options')}</h3>
  <label class="chk" style="display:block;margin:6px 0"><input type="checkbox" id="po-add" ${o.add_order ? 'checked' : ''}> <b>➕ ${L('يضيف أوردر في المبيعات', 'Adds orders in Sales')}</b> <span class="muted">${L('يشوف الأوردرات اللي ضافها بس.', 'Sees only the orders they added.')}</span></label>
  <label class="chk" style="display:block;margin:6px 0"><input type="checkbox" id="po-full" ${o.full_sys ? 'checked' : ''}> <b>🔓 ${L('صلاحيات السيستم كله', 'Full system access')}</b> <span class="muted">${L('كل الأقسام والمرتبات والتكاليف والاعتمادات. المستخدمين والصلاحيات بتفضل ليك انت بس.', 'Every department, salaries, costs and approvals. Users and permissions stay with you.')}</span></label></div>`;
const posOptAsk = u => L(`تفتح السيستم كله لـ ${u.full_name || u.email}؟\nهيشوف مرتبات كل الموظفين والحسابات والتكاليف، ويقدر يعتمد ويمسح زيك.\nمش هيقدر يفتح المستخدمين أو يغيّر صلاحيات حد.`,
  `Open the whole system for ${u.full_name || u.email}?\nThey will see all salaries, accounts and costs, and can approve and delete as you can.\nThey cannot open Users or change anyone's permissions.`);
const posOptPills = u => { const o = posOptOf(u.id), ok = u.active && ['head', 'employee', 'viewer'].includes(u.pos); return ok ? (o.full_sys ? ` <span class="pill out" data-full>🔓 ${L('السيستم كله', 'Full system')}</span>` : '') + (o.add_order ? ` <span class="pill in">➕ ${L('يضيف أوردر', 'Adds orders')}</span>` : '') : ''; };
function posOptBanner(us) {
  const n = us.filter(u => posOptPills(u).includes('data-full')).map(u => u.full_name || u.email); if (!n.length) return;
  $('#page .page-head')?.insertAdjacentHTML('afterend', `<div class="msg warn" id="po-who">🔓 ${L('معاهم صلاحيات السيستم كله', 'Full system access')}: <b>${n.map(esc).join('، ')}</b></div>`);
}
// "see the program as": with the options of that person
{ const base = permAsStart; permAsStart = async function (prof, eff) { await posOptLoad(); const o = posOptOf(prof.id), full = !!o.full_sys && prof.active !== false && !!prof.pos && prof.pos !== 'ceo';
    await base(full ? { ...prof, role: 'admin', pos: 'ceo' } : prof, full ? { has: false } : eff); if (!S._permAs) return;
    S.perm.opt = { full, add_order: !!o.add_order }; if (o.add_order && S.perm.pages) S.perm.pages.add_order = 'vae'; buildNav(); }; }

// ---------- adding an order without the Sales department ----------
PAGES.add_order = { t: L('أضيف أوردر', 'Add an order'), ico: '➕', r: () => pageAddOrder(), g: 'home', sub: true };
async function pageAddOrder() {
  if (!S.perm?.opt?.add_order || S._permAs) return go('home');
  const { data, error } = await S.sb.rpc('pos_order_list'); if (error) return fail(error);
  $('#page').innerHTML = `<div class="page-head"><h1>➕ ${PAGES.add_order.t}</h1><div class="grow"></div><button class="btn green" id="ao-new">+ ${L('أوردر جديد', 'New order')}</button></div>
    <p class="muted">${L('الأوردرات اللي إنت ضفتها. تقدر تعدّل الأوردر لحد ما الاستيميشن يستلمه.', 'The orders you added. You can edit an order until Estimation accepts it.')}</p><div id="ao-g"></div>`;
  $('#ao-new').onclick = () => posOrderOpen(null);
  grid($('#ao-g'), { rows: data || [], footer: false, onRow: r => posOrderOpen(r.id), cols: [{ key: 'pcode', label: L('الرقم', 'No.') }, { key: 'project_name', label: L('المشروع', 'Project') }, { key: 'client', label: L('العميل', 'Client') }, { key: 'location', label: L('الموقع', 'Location') },
    { key: 'engineer', label: L('السيلز', 'Sales person') }, { key: 'received_date', label: L('التاريخ', 'Date') }, { key: 'status', label: L('الحالة', 'Status'), f: r => stPill(r.status) }] });
}
async function posOrderClients() { const { data, error } = await S.sb.rpc('pos_order_clients'); if (error) throw error; S.clients = data || []; }
async function posOrderOpen(id) {
  try { await posOrderClients(); let r = { charter: newCharter(), received_date: today() };
    if (id) { const { data, error } = await S.sb.rpc('pos_order_get', { p_id: id }); if (error || !data) throw error || new Error('not found'); r = data; if (!S.clients.some(c => c.id === r.client_id)) S.clients.push({ id: r.client_id, name: r.client_name }); }
    await editCharter({ ...r, _add: true });
    if (ownProfile().role === 'viewer') $$('#q-files, #q-dir, #q-boq').forEach(i => { const f = i.closest('.up-row') || i; f.style.display = 'none'; });   // the file server does not take uploads from a viewer
    if (r.files?.length) $('#q-files')?.closest('.field').insertAdjacentHTML('beforeend', `<div class="muted">📎 ${r.files.map(f => esc(f.name)).join('، ')}</div>`);
  } catch (e) { fail(e); }
}
function posOrderClient(after) {
  const f = [['name', L('اسم العميل *', 'Client name *')], ['contact', L('الشخص المسؤول', 'Contact person')], ['phone', L('الجوال', 'Mobile')], ['city', L('المدينة', 'City')]];
  const m = modal({ title: L('عميل جديد', 'New client'), body: `<div class="form-grid">${f.map(([k, l]) => `<div class="field"><label>${l}</label><input data-k="${k}"></div>`).join('')}</div>`, foot: `<button class="btn green" id="oc-ok">${L('حفظ', 'Save')}</button>` });
  $('#oc-ok', m.el).onclick = async () => { const v = k => $(`[data-k="${k}"]`, m.el).value.trim() || null; if (!v('name')) return toast(L('اكتب اسم العميل', 'Enter the client name'), true);
    const { data, error } = await S.sb.rpc('pos_order_client_add', { p_name: v('name'), p_contact: v('contact'), p_phone: v('phone'), p_city: v('city') }); if (error) return fail(error);
    try { await posOrderClients(); } catch (e) { return fail(e); } m.close(); after(data); };
}
async function posOrderSave(r, d, C) {   // the save of the order form (projects.js) for a person outside Sales; gives back the files that failed
  const blds = C.buildings.map(b => ({ name: b.name, width: mmToM(b.width), length: mmToM(b.length), eave_height: mmToM(b.eave_height), spans: b.width_module, bay_spacing: b.bay_spacing, roof_slope: b.roof_slope, frame_type: b.main_frames, end_walls: b.wall_cladding, side_walls: b.wall_cladding }));
  const files = [...($('#q-files')?.files || []), ...($('#q-dir')?.files || [])].map(f => [f, 'client']); if ($('#q-boq')?.files[0]) files.push([$('#q-boq').files[0], 'boq']);
  const plain = () => ({ ...d, charter: { ...C, misc: (C.misc || []).map(({ _file, ...x }) => x) }, misc_items: (C.misc || []).map(({ _file, ...x }) => x) });
  const put = async () => { const { data, error } = await S.sb.rpc('pos_order_save', { p_id: r.id || null, p: plain(), p_buildings: blds }); if (error) throw error; Object.assign(r, { id: data.id, pcode: data.pcode }); };
  const wasNew = !r.id, bad = []; await put();
  const send = async (f, kind) => { const nm = f._rel || f.webkitRelativePath || f.name, path = await putFile(r.pcode, 'rfq', nm, f); const { error } = await S.sb.rpc('pos_order_file', { p_id: r.id, p_path: path, p_name: nm, p_size: f.size || null, p_mime: f.type || null, p_kind: kind }); if (error) throw error; return path; };
  for (const [f, kind] of files) { try { await send(f, kind); } catch (e) { bad.push({ name: f.name, error: e.message }); } }
  let again = false; for (const x of C.misc || []) if (x._file) { try { x.files = (x.files || []).concat([{ name: x._file.name, path: await send(x._file, 'client') }]); again = true; } catch (e) { bad.push({ name: x._file.name, error: e.message }); } delete x._file; }
  if (again) await put();
  toast(wasNew ? `${L('تم إنشاء الأوردر', 'Order created')} ${r.pcode} — ${L('اتبعت للاستيميشن', 'sent to Estimation')}` : L('تم الحفظ', 'Saved'));
  return bad;
}
