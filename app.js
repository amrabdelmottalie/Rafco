/* RAFCO Metal Store — desktop client (Supabase backend) */
'use strict';

// ======================================================================
//  Basics
// ======================================================================
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nz = v => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? 0 : Number(v));
function fmt(v, d = 2) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v); if (!isFinite(n)) return esc(v);
  return n.toLocaleString('en-US', { maximumFractionDigits: d });
}
const today = () => new Date().toISOString().slice(0, 10);
const ROLE_AR = { admin: 'مدير', sales: 'مبيعات', procurement: 'مشتريات', storekeeper: 'أمين مخزن', engineering: 'هندسة', viewer: 'مشاهد (الإدارة)', pending: 'بانتظار الموافقة' };
const VOUCHERS = ['اضافه', 'صرف', 'ارتجاع', 'دليفرى', 'رصيد بدايه', 'LAZER', 'جديد'];
const IN_V = ['اضافه', 'رصيد بدايه', 'جديد'], RET_V = ['ارتجاع'];

const S = { sb: null, user: null, profile: null, projects: [], projMap: {}, sections: {}, lookups: {}, page: 'home' };
const can = {
  edit: () => ['storekeeper', 'admin'].includes(S.profile?.role),
  admin: () => S.profile?.role === 'admin',
  sales: () => ['sales', 'admin'].includes(S.profile?.role),
  seeSales: () => ['sales', 'admin', 'viewer', 'engineering'].includes(S.profile?.role),
  seeStore: () => ['storekeeper', 'procurement', 'admin', 'viewer'].includes(S.profile?.role),
  proc: () => ['procurement', 'admin'].includes(S.profile?.role),
  receive: () => ['storekeeper', 'admin'].includes(S.profile?.role),
  editPR: () => ['storekeeper', 'procurement', 'admin'].includes(S.profile?.role)
};

function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.add('hidden'), err ? 6000 : 3000);
}
function fail(e) { console.error(e); toast('خطأ: ' + (e?.message || e), true); }

// Supabase returns max 1000 rows per request → page through
async function fetchAll(build, page = 1000) {
  let out = [], from = 0;
  for (;;) {
    const { data, error } = await build().range(from, from + page - 1);
    if (error) throw error;
    out = out.concat(data);
    if (data.length < page) return out;
    from += page;
  }
}

function exportXlsx(rows, cols, name) {
  const data = rows.map(r => Object.fromEntries(cols.map(c => [c.label, c.x ? c.x(r) : r[c.key] ?? ''])));
  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = cols.map(c => ({ wch: Math.max(10, c.label.length + 2) }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Data');
  XLSX.writeFile(wb, `${name}_${today()}.xlsx`);
}

// ---------- modal ----------
function modal({ title, body, foot = '', wide = false, onClose }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="modal-h"><h3>${esc(title)}</h3><span class="x">×</span></div>
    <div class="modal-b">${body}</div>${foot ? `<div class="modal-f">${foot}</div>` : ''}</div>`;
  const close = () => { bg.remove(); onClose && onClose(); };
  $('.x', bg).onclick = close;
  bg.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  $('#modals').appendChild(bg);
  const f = $('input,select,textarea', bg); f && f.focus();
  return { el: bg, close };
}
function confirmBox(text) {
  return new Promise(res => {
    const m = modal({ title: 'تأكيد', body: `<div>${esc(text)}</div>`, foot: `<button class="btn red" data-y>نعم</button><button class="btn ghost" data-n>إلغاء</button>`, onClose: () => res(false) });
    $('[data-y]', m.el).onclick = () => { m.el.remove(); res(true); };
    $('[data-n]', m.el).onclick = () => { m.el.remove(); res(false); };
  });
}

// ---------- generic sortable / paged table ----------
// cols: [{key,label,f:(row)=>html, num:bool, sum:bool, x:(row)=>exportValue}]
function grid(container, { cols, rows, onRow, pageSize = 300, sortKey, sortDesc = false, footer = true }) {
  let sk = sortKey, sd = sortDesc, page = 0;
  const val = (r, c) => (c.v ? c.v(r) : r[c.key]);
  function draw() {
    let rs = rows.slice();
    if (sk) {
      const c = cols.find(c => c.key === sk);
      rs.sort((a, b) => {
        let x = val(a, c), y = val(b, c);
        if (c.num) { x = nz(x); y = nz(y); return sd ? y - x : x - y; }
        x = String(x ?? ''); y = String(y ?? '');
        return sd ? y.localeCompare(x, 'en', { numeric: true }) : x.localeCompare(y, 'en', { numeric: true });
      });
    }
    const pages = Math.max(1, Math.ceil(rs.length / pageSize)); if (page >= pages) page = pages - 1;
    const view = rs.slice(page * pageSize, page * pageSize + pageSize);
    const sums = footer && cols.some(c => c.sum) ? cols.map(c => c.sum ? rs.reduce((a, r) => a + nz(val(r, c)), 0) : null) : null;
    container.innerHTML = `<div class="tbl-wrap"><table class="grid"><thead><tr>${cols.map(c =>
      `<th data-k="${esc(c.key)}" class="${c.key === sk ? 'sorted' + (sd ? ' desc' : '') : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${view.length ? view.map((r, i) => `<tr data-i="${i}">${cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.f ? c.f(r) : c.num ? fmt(val(r, c)) : esc(val(r, c) ?? '')}</td>`).join('')}</tr>`).join('')
        : `<tr><td colspan="${cols.length}" class="empty">لا توجد بيانات</td></tr>`}</tbody>
      ${sums ? `<tfoot><tr>${sums.map((s, i) => `<td class="${s !== null ? 'num' : ''}">${s !== null ? fmt(s) : i === 0 ? 'الإجمالي (' + rs.length + ')' : ''}</td>`).join('')}</tr></tfoot>` : ''}
      </table></div>
      ${pages > 1 ? `<div class="pager"><button class="btn ghost sm" data-p="-1" ${page ? '' : 'disabled'}>السابق</button>
        صفحة ${page + 1} من ${pages} — ${rs.length} سجل
        <button class="btn ghost sm" data-p="1" ${page < pages - 1 ? '' : 'disabled'}>التالي</button></div>` : ''}`;
    $$('th', container).forEach(th => th.onclick = () => { const k = th.dataset.k; if (sk === k) sd = !sd; else { sk = k; sd = false; } draw(); });
    $$('[data-p]', container).forEach(b => b.onclick = () => { page += Number(b.dataset.p); draw(); });
    if (onRow) $$('tbody tr[data-i]', container).forEach(tr => tr.onclick = () => onRow(view[Number(tr.dataset.i)]));
  }
  draw();
  return { set(r) { rows = r; page = 0; draw(); } };
}

// ======================================================================
//  Startup & auth
// ======================================================================
async function start() {
  $('#ver').innerHTML = 'v' + esc(await window.desktop.version()) + ' — <span class="link" style="color:#93a0bd" id="chk-upd">تحديث</span>';
  if (window.desktop.onUpdateReady) {
    const bar = info => {
      let b = $('#upd-bar'); if (!b) { b = document.createElement('div'); b.id = 'upd-bar'; document.body.appendChild(b); }
      b.innerHTML = `تحديث جديد للبرنامج جاهز (v${esc(info.version)})${info.notes ? ' — ' + esc(info.notes) : ''} <button class="btn sm green" id="upd-go">تشغيل التحديث الآن</button> <span class="link" id="upd-later">لاحقاً</span>`;
      $('#upd-go').onclick = () => window.desktop.applyUpdate();
      $('#upd-later').onclick = () => b.remove();
    };
    window.desktop.onUpdateReady(info => {
      bar(info);
      try { if (window.Notification && Notification.permission !== 'denied') { const n = new Notification('RAFCO ERP — تحديث جديد v' + info.version, { body: (info.notes || 'اضغط لتشغيل التحديث').slice(0, 180), icon: 'logo.png' }); n.onclick = () => window.desktop.applyUpdate(); } } catch (e) {}
    });
    setInterval(() => { if (!$('#upd-bar')) window.desktop.checkUpdate().catch(() => {}); }, 10 * 60 * 1000);
    window.desktop.onNeedsInstaller(info => toast(`يوجد إصدار جديد v${info.version} يحتاج تثبيت ملف Setup جديد — تواصل مع المدير`, true));
    $('#chk-upd').onclick = async () => { toast('جاري البحث عن تحديث…'); const v = await window.desktop.checkUpdate(); if (!v) toast('البرنامج على آخر إصدار'); };
  }
  const cfg = await window.desktop.getConfig();
  if (!cfg.supabaseUrl || !cfg.supabaseKey) { showAuth(); return openSettings(true); }
  S.sb = supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await S.sb.auth.getSession();
  if (data.session) await afterLogin(data.session.user); else showAuth();
}

function showAuth(which = 'login') {
  $('#shell').classList.add('hidden'); $('#auth').classList.remove('hidden');
  ['login', 'signup', 'reset'].forEach(f => $('#f-' + f).classList.toggle('hidden', f !== which));
  $('#pending').classList.add('hidden');
  $('#auth-msg').innerHTML = '';
}
function authMsg(t, ok = false) { $('#auth-msg').innerHTML = `<div class="msg ${ok ? 'ok' : 'err'}">${esc(t)}</div>`; }
const AUTH_ERR = {
  'Invalid login credentials': 'البريد أو كلمة المرور غير صحيحة',
  'Email not confirmed': 'لم يتم تأكيد البريد بعد — افتح رسالة التأكيد في بريدك',
  'User already registered': 'هذا البريد مسجل بالفعل'
};

$$('[data-go]').forEach(a => a.onclick = () => showAuth(a.dataset.go));
$('#lnk-settings').onclick = () => openSettings(false);

$('#f-login').onsubmit = async e => {
  e.preventDefault(); if (!S.sb) return openSettings(true);
  const f = new FormData(e.target);
  const { data, error } = await S.sb.auth.signInWithPassword({ email: f.get('email').trim(), password: f.get('password') });
  if (error) return authMsg(AUTH_ERR[error.message] || error.message);
  await afterLogin(data.user);
};
$('#f-signup').onsubmit = async e => {
  e.preventDefault(); if (!S.sb) return openSettings(true);
  const f = new FormData(e.target);
  const { data, error } = await S.sb.auth.signUp({ email: f.get('email').trim(), password: f.get('password'), options: { data: { full_name: f.get('full_name').trim() } } });
  if (error) return authMsg(AUTH_ERR[error.message] || error.message);
  if (data.session) return afterLogin(data.user);
  showAuth('login'); authMsg('تم إنشاء الحساب. إذا وصلتك رسالة تأكيد على البريد افتحها، ثم سجّل الدخول.', true);
};
$('#f-reset').onsubmit = async e => {
  e.preventDefault();
  const { error } = await S.sb.auth.resetPasswordForEmail(new FormData(e.target).get('email').trim());
  if (error) return authMsg(error.message);
  authMsg('تم إرسال رابط تغيير كلمة المرور إلى بريدك.', true);
};
$('#btn-pending-out').onclick = async () => { await S.sb.auth.signOut(); showAuth(); };
$('#btn-out').onclick = async () => { await S.sb.auth.signOut(); location.reload(); };
$('#btn-pass').onclick = () => {
  const m = modal({ title: 'تغيير كلمة المرور', body: `<div class="field"><label>كلمة المرور الجديدة</label><input type="password" id="np" class="ltr" minlength="6"></div>`,
    foot: `<button class="btn" id="np-save">حفظ</button>` });
  $('#np-save', m.el).onclick = async () => {
    const p = $('#np', m.el).value; if (p.length < 6) return toast('6 أحرف على الأقل', true);
    const { error } = await S.sb.auth.updateUser({ password: p }); if (error) return fail(error);
    m.close(); toast('تم تغيير كلمة المرور');
  };
};

function openSettings(required) {
  window.desktop.getConfig().then(cfg => {
    const m = modal({
      title: 'إعدادات الاتصال بالسيرفر (Supabase)',
      body: `<p class="muted">تُكتب مرة واحدة على كل جهاز (أو ضع ملف config.json بجوار البرنامج). تجدها في Supabase → Project Settings → API.</p>
        <div class="field"><label>Project URL</label><input id="cf-url" class="ltr" placeholder="https://xxxx.supabase.co" value="${esc(cfg.supabaseUrl || '')}"></div><br>
        <div class="field"><label>anon public key</label><textarea id="cf-key" class="ltr" rows="4">${esc(cfg.supabaseKey || '')}</textarea></div>`,
      foot: `<button class="btn" id="cf-save">حفظ</button>`
    });
    $('#cf-save', m.el).onclick = async () => {
      const url = $('#cf-url', m.el).value.trim().replace(/\/+$/, ''), key = $('#cf-key', m.el).value.trim();
      if (!/^https?:\/\//.test(url) || key.length < 20) return toast('اكتب الرابط والمفتاح بشكل صحيح', true);
      await window.desktop.setConfig({ supabaseUrl: url, supabaseKey: key });
      location.reload();
    };
  });
}

async function afterLogin(user) {
  S.user = user;
  const { data: prof, error } = await S.sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) { showAuth(); return authMsg(error.message); }
  S.profile = prof;
  if (!prof || prof.role === 'pending' || !prof.active) {
    $('#shell').classList.add('hidden'); $('#auth').classList.remove('hidden');
    ['login', 'signup', 'reset'].forEach(f => $('#f-' + f).classList.add('hidden'));
    $('#pending').classList.remove('hidden');
    if (prof && !prof.active) $('#pending .msg').textContent = 'هذا الحساب موقوف. تواصل مع المدير.';
    return;
  }
  $('#auth').classList.add('hidden'); $('#shell').classList.remove('hidden');
  $('#me-name').textContent = prof.full_name || prof.email;
  $('#me-role').textContent = ROLE_AR[prof.role];
  await loadMaster();
  buildNav();
  go(S.page);
  if (typeof startInbox === 'function') startInbox();
  if (typeof aiSync === 'function') aiSync();
  if (can.admin() && !S.projects.length) offerImport();
}

// First run: load the data that came from Store_Metal.xlsx (bundled with the app)
function offerImport() {
  const m = modal({ title: 'تحميل بيانات الشيت القديم',
    body: `<p>قاعدة البيانات فاضية. هل تريد تحميل بيانات شيت Store_Metal.xlsx؟</p>
      <p class="muted">72 مشروع — 2942 حركة — 880 سطر PR — 183 قطاع. تتعمل مرة واحدة فقط.</p><div id="imp-st"></div>`,
    foot: `<button class="btn green" id="imp-go">تحميل البيانات</button><button class="btn ghost" id="imp-no">لاحقاً</button>` });
  $('#imp-no', m.el).onclick = () => m.close();
  $('#imp-go', m.el).onclick = async () => {
    $('#imp-go', m.el).disabled = true;
    const st = t => $('#imp-st', m.el).innerHTML = `<div class="msg ok">${esc(t)}</div>`;
    try {
      st('جاري التحميل…');
      if (!window.INITIAL_DATA) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'initial_data.js'; sc.onload = res; sc.onerror = rej; document.body.appendChild(sc); });
      const D = window.INITIAL_DATA;
      const { count } = await S.sb.from('movements').select('id', { count: 'exact', head: true });
      if (count) throw new Error('توجد حركات بالفعل — تم إيقاف التحميل لتجنب التكرار');
      for (const [t, rows] of [['sections', D.sections], ['projects', D.projects], ['movements', D.movements], ['pr_lines', D.pr_lines]]) {
        for (let i = 0; i < rows.length; i += 400) {
          st(`${t}: ${Math.min(i + 400, rows.length)} / ${rows.length}`);
          const { error } = await S.sb.from(t).upsert(rows.slice(i, i + 400), { ignoreDuplicates: true, defaultToNull: true });
          if (error) throw error;
        }
      }
      st('تم تحميل كل البيانات ✔'); toast('تم تحميل بيانات الشيت');
      setTimeout(async () => { m.close(); await loadMaster(); go('stock'); }, 900);
    } catch (e) { fail(e); $('#imp-go', m.el).disabled = false; }
  };
}

async function loadMaster() {
  const [pj, sec, lk] = await Promise.all([
    fetchAll(() => S.sb.from('projects').select('*').order('project_no')),
    fetchAll(() => S.sb.from('sections').select('*')),
    fetchAll(() => S.sb.from('movements').select('supplier,store,building,grade,voucher').order('id'))
  ]);
  if (can.seeSales()) S.clients = await fetchAll(() => S.sb.from('clients').select('*').order('name'));
  S.projects = pj; S.projMap = Object.fromEntries(pj.map(p => [p.project_no, p.name]));
  S.sectionRows = sec; S.sections = Object.fromEntries(sec.map(s => [s.type + s.size, Number(s.kg_m)]));
  const uniq = k => [...new Set(lk.map(r => r[k]).filter(Boolean))].sort();
  S.lookups = { supplier: uniq('supplier'), store: uniq('store'), building: uniq('building'),
    grade: [...new Set([...Calc.GRADES, ...uniq('grade')])], voucher: [...new Set([...VOUCHERS, ...uniq('voucher')])] };
}

// ======================================================================
//  Navigation
// ======================================================================
const PAGES = {
  moves: { t: 'حركة المخزن', ico: '⇄', r: () => pageMoves(), g: 'store' },
  stock: { t: 'رصيد المخزن', ico: '▦', r: () => pageStock(), g: 'store' },
  reports: { t: 'تقارير المخزن', ico: '▤', r: () => pageReports(), g: 'store' },
  sections: { t: 'أوزان القطاعات', ico: '⚖', r: () => pageSections(), g: 'store', admin: true },
  pr: { t: 'طلبات الشراء PR', ico: '☰', r: () => pagePR(), g: 'proc' },
  projects: { t: 'المشاريع', ico: '◫', r: () => pageProjects(), g: 'pm' },
  users: { t: 'المستخدمين', ico: '👤', r: () => pageUsers(), g: 'admin' },
  audit: { t: 'سجل التعديلات', ico: '⟲', r: () => pageAudit(), g: 'admin' }
};
async function go(p) {
  S.page = p;
  $$('#nav-links a').forEach(a => a.classList.toggle('active', a.dataset.p === p));
  $('#page').innerHTML = '<div class="loading">جاري التحميل…</div>';
  try { await PAGES[p].r(); } catch (e) { fail(e); $('#page').innerHTML = `<div class="empty">تعذر التحميل: ${esc(e.message || e)}</div>`; }
}

const projOptions = (sel = '', all = true) => (all ? '<option value="">كل المشاريع</option>' : '<option value=""></option>') +
  S.projects.map(p => `<option value="${esc(p.project_no)}" ${p.project_no === sel ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name)}</option>`).join('');
const typeOptions = (sel = '', all = true) => (all ? '<option value="">كل الأنواع</option>' : '') +
  Calc.TYPES.concat(sel && !Calc.TYPES.includes(sel) ? [sel] : []).map(t => `<option ${t === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
const datalist = (id, arr) => `<datalist id="${id}">${arr.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
function dirPill(r) {
  if (nz(r.qty_in)) return `<span class="pill in">وارد</span>`;
  if (nz(r.qty_out)) return `<span class="pill out">منصرف</span>`;
  if (nz(r.qty_ret)) return `<span class="pill ret">مرتجع</span>`;
  return '';
}

// ======================================================================
//  Movements (حركة المخزن)
// ======================================================================
const MOVE_COLS = [
  { key: 'mv_date', label: 'التاريخ', f: r => `<span class="num">${esc(r.mv_date || '')}</span>` },
  { key: 'voucher', label: 'نوع السند', f: r => `${dirPill(r)} ${esc(r.voucher || '')}` },
  { key: 'project_no', label: 'رقم المشروع', f: r => `<span class="ltr">${esc(r.project_no || '')}</span>` },
  { key: 'project_name', label: 'المشروع' },
  { key: 'pr_no', label: 'PR' },
  { key: 'code', label: 'كود المادة', f: r => `<span class="ltr">${esc(r.code || '')}</span>` },
  { key: 'descr', label: 'الوصف', f: r => `<span class="ltr">${esc(r.descr || '')}</span>` },
  { key: 'qty_in', label: 'وارد', num: true, sum: true },
  { key: 'qty_out', label: 'منصرف', num: true, sum: true },
  { key: 'qty_ret', label: 'مرتجع', num: true, sum: true },
  { key: 'unit_wt', label: 'وزن القطعة kg', num: true },
  { key: 'total_wt', label: 'الوزن الكلي kg', num: true, sum: true },
  { key: 'price', label: 'السعر', num: true },
  { key: 'supplier', label: 'المورد' },
  { key: 'building', label: 'المبنى' },
  { key: 'po_inv', label: 'PO/INV' },
  { key: 'dn', label: 'DN' },
  { key: 'store', label: 'المخزن' },
  { key: 'note', label: 'ملاحظات' },
  { key: 'created_by_email', label: 'أدخلها' }
];

async function pageMoves() {
  const P = $('#page');
  const d0 = new Date(); d0.setMonth(d0.getMonth() - 3);
  P.innerHTML = `<div class="page-head"><h1>حركة المخزن</h1><div class="grow"></div>
      ${can.edit() ? `<button class="btn green" id="b-new-in">+ سند إضافة</button><button class="btn red" id="b-new-out">− سند صرف</button><button class="btn ghost" id="b-new-ret">↩ سند ارتجاع</button>` : ''}
      <button class="btn ghost" id="b-xl">تصدير Excel</button></div>
    <div class="filters">
      <div><label>من تاريخ</label><input type="date" id="m-from" value="${d0.toISOString().slice(0, 10)}"></div>
      <div><label>إلى تاريخ</label><input type="date" id="m-to"></div>
      <div><label>المشروع</label><select id="m-proj">${projOptions()}</select></div>
      <div><label>النوع</label><select id="m-type">${typeOptions()}</select></div>
      <div><label>الحركة</label><select id="m-dir"><option value="">الكل</option><option value="in">وارد</option><option value="out">منصرف</option><option value="ret">مرتجع</option></select></div>
      <div><label>بحث (كود، وصف، مورد، PR، ملاحظات)</label><input type="search" id="m-q"></div>
      <label class="chk"><input type="checkbox" id="m-nodate"> بدون تاريخ</label>
      <button class="btn" id="m-go">عرض</button>
    </div>
    <div class="kpis" id="m-kpi"></div><div id="m-grid"></div>`;
  let rows = [];
  let shown = [];
  const g = grid($('#m-grid'), { cols: MOVE_COLS, rows: [], onRow: r => can.edit() ? openVoucher({ edit: r }) : showItem(r.code), sortKey: 'mv_date', sortDesc: true });
  async function load() {
    $('#m-kpi').innerHTML = '<div class="loading">…</div>';
    const from = $('#m-from').value, to = $('#m-to').value, pj = $('#m-proj').value, ty = $('#m-type').value, dir = $('#m-dir').value;
    rows = await fetchAll(() => {
      let q = S.sb.from('v_movements').select('*');
      if ($('#m-nodate').checked) q = q.is('mv_date', null);
      else { if (from) q = q.gte('mv_date', from); if (to) q = q.lte('mv_date', to); }
      if (pj) q = q.eq('project_no', pj);
      if (ty) q = q.eq('type', ty);
      if (dir === 'in') q = q.gt('qty_in', 0); if (dir === 'out') q = q.gt('qty_out', 0); if (dir === 'ret') q = q.gt('qty_ret', 0);
      return q.order('mv_date', { ascending: false, nullsFirst: false }).order('id', { ascending: false });
    });
    filter();
  }
  function filter() {
    const s = $('#m-q').value.trim().toLowerCase();
    const rs = s ? rows.filter(r => [r.code, r.descr, r.supplier, r.pr_no, r.note, r.po_inv, r.dn, r.building, r.project_name, r.project_no, r.voucher].some(v => String(v ?? '').toLowerCase().includes(s))) : rows;
    shown = rs; g.set(rs);
    const sum = k => rs.reduce((a, r) => a + nz(r[k]), 0);
    const wt = (k) => rs.reduce((a, r) => a + nz(r[k]) * nz(r.unit_wt), 0) / 1000;
    $('#m-kpi').innerHTML = `<div class="kpi"><div class="v">${rs.length}</div><div class="l">عدد الحركات</div></div>
      <div class="kpi"><div class="v pos">${fmt(wt('qty_in'), 2)} t</div><div class="l">وزن الوارد (${fmt(sum('qty_in'))} قطعة)</div></div>
      <div class="kpi"><div class="v neg">${fmt(wt('qty_out'), 2)} t</div><div class="l">وزن المنصرف (${fmt(sum('qty_out'))} قطعة)</div></div>
      <div class="kpi"><div class="v">${fmt(wt('qty_ret'), 2)} t</div><div class="l">وزن المرتجع (${fmt(sum('qty_ret'))} قطعة)</div></div>
      <div class="kpi"><div class="v">${fmt(sum('total_in_value'), 0)}</div><div class="l">قيمة الوارد SAR</div></div>`;
  }
  $('#m-go').onclick = () => load().catch(fail);
  $('#m-q').oninput = filter;
  ['m-proj', 'm-type', 'm-dir', 'm-nodate'].forEach(id => $('#' + id).onchange = () => load().catch(fail));
  $('#b-xl').onclick = () => exportXlsx(shown, MOVE_COLS.concat([{ key: 'id', label: 'ID' }]), 'Movements');
  if (can.edit()) {
    $('#b-new-in').onclick = () => openVoucher({ voucher: 'اضافه' });
    $('#b-new-out').onclick = () => openVoucher({ voucher: 'صرف' });
    $('#b-new-ret').onclick = () => openVoucher({ voucher: 'ارتجاع' });
  }
  S.reloadMoves = () => load().catch(fail);
  await load();
}

// ---------- voucher (header + lines) ----------
async function openVoucher({ voucher = 'اضافه', edit = null, prefill = null }) {
  const stock = Object.fromEntries((await fetchAll(() => S.sb.from('v_stock').select('code,balance,rafco_balance'))).map(r => [r.code, r]));
  const h = edit || prefill || { mv_date: today(), voucher, store: 'RAFCO ALJUBAIL' };
  const kind = v => IN_V.includes(v) ? 'in' : RET_V.includes(v) ? 'ret' : 'out';
  const m = modal({
    wide: true,
    title: edit ? `تعديل حركة #${edit.id}` : 'سند جديد',
    body: `<div class="form-grid">
        <div class="field"><label>التاريخ</label><input type="date" id="v-date" value="${esc(h.mv_date || '')}"></div>
        <div class="field"><label>نوع السند</label><input id="v-voucher" list="dl-v" value="${esc(h.voucher || '')}"></div>
        <div class="field span2"><label>المشروع</label><select id="v-proj">${projOptions(h.project_no || '', false)}</select></div>
        <div class="field"><label>رقم PR</label><input id="v-pr" value="${esc(h.pr_no || '')}"></div>
        <div class="field"><label>المورد</label><input id="v-sup" list="dl-sup" value="${esc(h.supplier || '')}"></div>
        <div class="field"><label>المخزن</label><input id="v-store" list="dl-store" value="${esc(h.store || '')}"></div>
        <div class="field"><label>المبنى</label><input id="v-bld" list="dl-bld" value="${esc(h.building || '')}"></div>
        <div class="field"><label>PO / فاتورة</label><input id="v-po" value="${esc(h.po_inv || '')}"></div>
        <div class="field"><label>DN</label><input id="v-dn" value="${esc(h.dn || '')}"></div>
      </div>
      ${datalist('dl-v', S.lookups.voucher)}${datalist('dl-sup', S.lookups.supplier)}${datalist('dl-store', S.lookups.store)}${datalist('dl-bld', S.lookups.building)}${datalist('dl-gr', S.lookups.grade)}
      <table class="lines"><thead><tr>
        <th style="width:130px">النوع</th><th style="width:80px">الرتبة Grade</th><th style="width:70px">السمك/القطر mm</th><th style="width:90px">المقاس/العرض</th><th style="width:66px">الطول m</th>
        <th style="width:70px">وارد</th><th style="width:70px">منصرف</th><th style="width:70px">مرتجع</th><th style="width:80px">السعر</th><th style="width:80px">وزن القطعة</th>
        <th>الكود والوصف</th><th style="width:110px">ملاحظات</th><th style="width:24px"></th></tr></thead><tbody id="v-lines"></tbody></table>
      ${edit ? '' : `<div style="margin-top:10px;display:flex;gap:8px"><button class="btn ghost sm" id="v-add">+ سطر</button><button class="btn ghost sm" id="v-frompr">تحميل الأصناف من PR</button></div>`}
      <div class="muted" style="margin-top:8px;font-size:12px">المقاس: الألواح بالمتر (1.5) — SHS/RHS/الزاوية بالصيغة 100x200 — المواسير القطر الخارجي mm — IPE/HEA/UPN رقم القطاع (270). الوزن يُحسب تلقائياً ويمكن تعديله.</div>`,
    foot: `<button class="btn green" id="v-save">حفظ</button>${edit ? '' : '<button class="btn ghost" id="v-save-print">حفظ وطباعة</button>'}<div class="grow"></div>
      ${edit && can.admin() ? '<button class="btn red" id="v-del">حذف الحركة</button>' : ''}`
  });
  const tb = $('#v-lines', m.el);
  function addLine(l = {}) {
    const k = kind($('#v-voucher', m.el).value);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><select data-f="type">${typeOptions(l.type || 'Plate / Sheet', false)}</select></td>
      <td><input data-f="grade" list="dl-gr" value="${esc(l.grade || '')}"></td>
      <td><input data-f="thk" class="ltr" value="${esc(l.thk ?? '')}"></td>
      <td><input data-f="size" class="ltr" value="${esc(l.size ?? '')}"></td>
      <td><input data-f="length" class="ltr" value="${esc(l.length ?? '')}"></td>
      <td class="q-in"><input data-f="qty_in" class="ltr" value="${esc(nz(l.qty_in) || (!edit && k === 'in' && l.qty ? l.qty : '') || '')}"></td>
      <td class="q-out"><input data-f="qty_out" class="ltr" value="${esc(nz(l.qty_out) || '')}"></td>
      <td class="q-ret"><input data-f="qty_ret" class="ltr" value="${esc(nz(l.qty_ret) || '')}"></td>
      <td><input data-f="price" class="ltr" value="${esc(l.price ?? '')}"></td>
      <td><input data-f="unit_wt" class="ltr" value="${esc(l.unit_wt != null ? +Number(l.unit_wt).toFixed(4) : '')}"></td>
      <td class="auto"><div class="ltr" data-o="code"></div><div class="ltr" data-o="descr"></div><div class="bal" data-o="bal"></div></td>
      <td><input data-f="note" value="${esc(l.note || '')}"></td>
      <td>${edit ? '' : '<span class="del-line" title="حذف السطر">✕</span>'}</td>`;
    tr._wtManual = edit ? (l.unit_wt != null && Math.abs(nz(l.unit_wt) - nz(Calc.unitWeight(l, S.sections))) > 1e-6) : false;
    tr._code = edit ? l.code : null; // keep stored code of old records unless the item changes
    const v = f => $(`[data-f="${f}"]`, tr).value.trim();
    function upd(changed) {
      const it = { type: v('type'), grade: v('grade'), thk: v('thk'), size: v('size'), length: v('length') };
      if (changed && ['type', 'grade', 'thk', 'size', 'length'].includes(changed)) tr._code = null;
      const code = tr._code || Calc.materialCode(it);
      if (changed === 'unit_wt') tr._wtManual = v('unit_wt') !== '';
      if (!tr._wtManual) { const w = Calc.unitWeight(it, S.sections); $('[data-f="unit_wt"]', tr).value = w == null ? '' : +w.toFixed(4); }
      $('[data-o="code"]', tr).textContent = code;
      $('[data-o="descr"]', tr).textContent = Calc.description(it);
      const s = stock[code];
      const bal = s ? nz(s.balance) : 0;
      const out = nz(v('qty_out'));
      $('[data-o="bal"]', tr).innerHTML = code ? `الرصيد الحالي: <b class="${bal > 0 ? 'pos' : bal < 0 ? 'neg' : ''}">${fmt(bal)}</b>${!edit && out > bal ? ' <span class="neg">— الصرف أكبر من الرصيد</span>' : ''}` : '';
    }
    $$('input,select', tr).forEach(i => i.addEventListener('input', () => upd(i.dataset.f)));
    const dl = $('.del-line', tr); if (dl) dl.onclick = () => tr.remove();
    tb.appendChild(tr); upd();
    return tr;
  }
  function readLines() {
    return $$('tr', tb).map(tr => {
      const v = f => $(`[data-f="${f}"]`, tr).value.trim();
      const it = { type: v('type'), grade: v('grade') || null, thk: v('thk'), size: v('size') || null, length: v('length') };
      const numOrNull = s => (s === '' ? null : Number(s));
      return {
        type: it.type, grade: it.grade, thk: numOrNull(it.thk), size: it.size, length: numOrNull(it.length),
        qty_in: nz(v('qty_in')), qty_out: nz(v('qty_out')), qty_ret: nz(v('qty_ret')),
        price: numOrNull(v('price')), unit_wt: numOrNull(v('unit_wt')),
        code: tr._code || Calc.materialCode(it), descr: Calc.description(it), note: v('note') || null,
        _bad: [it.thk, it.length, v('price'), v('unit_wt'), v('qty_in'), v('qty_out'), v('qty_ret')].some(x => x !== '' && isNaN(Number(x)))
      };
    });
  }
  if (edit) addLine(edit); else addLine({});
  $('#v-voucher', m.el).addEventListener('change', () => {
    // move the typed quantity to the column that matches the voucher type
    const k = kind($('#v-voucher', m.el).value);
    $$('tr', tb).forEach(tr => {
      const q = ['qty_in', 'qty_out', 'qty_ret'].map(f => $(`[data-f="${f}"]`, tr));
      const filled = q.filter(i => i.value.trim() !== '');
      if (filled.length === 1) { const val = filled[0].value; q.forEach(i => i.value = ''); $(`[data-f="qty_${k}"]`, tr).value = val; }
    });
  });
  if (!edit) {
    $('#v-add', m.el).onclick = () => { const last = $$('tr', tb).pop(); const tr = addLine(last ? { type: $('[data-f="type"]', last).value, grade: $('[data-f="grade"]', last).value } : {}); $('[data-f="thk"]', tr).focus(); };
    $('#v-frompr', m.el).onclick = async () => {
      const pj = $('#v-proj', m.el).value, pr = $('#v-pr', m.el).value.trim();
      if (!pj || !pr) return toast('اختر المشروع واكتب رقم PR أولاً', true);
      const { data, error } = await S.sb.from('v_pr_status').select('*').eq('project_no', pj).eq('pr_no', pr).order('id');
      if (error) return fail(error);
      if (!data.length) return toast('لا توجد أصناف لهذا الـ PR', true);
      const k = kind($('#v-voucher', m.el).value);
      // drop the empty starting line
      $$('tr', tb).forEach(tr => { if (!$$('input', tr).some(i => i.value.trim() && i.dataset.f !== 'unit_wt')) tr.remove(); });
      data.forEach(p => {
        const q = k === 'in' ? Math.max(0, nz(p.remain)) : '';
        const tr = addLine({ ...p, unit_wt: p.unit_wt, price: p.price, note: null });
        if (q !== '') { $('[data-f="qty_in"]', tr).value = q || ''; $('[data-f="qty_in"]', tr).dispatchEvent(new Event('input')); }
      });
      if (!$('#v-bld', m.el).value && data[0].building) $('#v-bld', m.el).value = data[0].building;
      toast(`تم تحميل ${data.length} صنف من PR ${pr}`);
    };
  }
  async function save(print) {
    const head = {
      mv_date: $('#v-date', m.el).value || null, voucher: $('#v-voucher', m.el).value.trim() || null,
      project_no: $('#v-proj', m.el).value || null, pr_no: $('#v-pr', m.el).value.trim() || null,
      supplier: $('#v-sup', m.el).value.trim() || null, store: $('#v-store', m.el).value.trim() || null,
      building: $('#v-bld', m.el).value.trim() || null, po_inv: $('#v-po', m.el).value.trim() || null, dn: $('#v-dn', m.el).value.trim() || null
    };
    if (!head.project_no) return toast('اختر المشروع', true);
    let lines = readLines().filter(l => l.qty_in || l.qty_out || l.qty_ret || edit);
    if (!lines.length) return toast('اكتب الكمية في سطر واحد على الأقل', true);
    if (lines.some(l => l._bad)) return toast('يوجد رقم غير صحيح في أحد الأسطر', true);
    const over = lines.filter(l => !edit && l.qty_out > nz(stock[l.code]?.balance));
    if (over.length && !(await confirmBox(`يوجد ${over.length} صنف الصرف فيه أكبر من الرصيد. هل تريد الحفظ؟`))) return;
    lines = lines.map(({ _bad, ...l }) => ({ ...head, ...l }));
    $('#v-save', m.el).disabled = true;
    try {
      if (edit) {
        const { error } = await S.sb.from('movements').update(lines[0]).eq('id', edit.id); if (error) throw error;
        toast('تم حفظ التعديل');
      } else {
        const { data, error } = await S.sb.from('movements').insert(lines).select('*'); if (error) throw error;
        toast(`تم حفظ ${data.length} سطر`);
        if (print) printVoucher(head, data);
      }
      m.close(); S.reloadMoves && S.page === 'moves' ? S.reloadMoves() : go(S.page);
    } catch (e) { fail(e); $('#v-save', m.el).disabled = false; }
  }
  $('#v-save', m.el).onclick = () => save(false);
  if (!edit) $('#v-save-print', m.el).onclick = () => save(true);
  if (edit && can.admin()) $('#v-del', m.el).onclick = async () => {
    if (!(await confirmBox('حذف هذه الحركة نهائياً؟'))) return;
    const { error } = await S.sb.from('movements').delete().eq('id', edit.id); if (error) return fail(error);
    toast('تم الحذف'); m.close(); S.reloadMoves && S.reloadMoves();
  };
}

function printVoucher(h, rows) {
  const k = rows.some(r => nz(r.qty_in)) ? 'سند إضافة مخزن' : rows.some(r => nz(r.qty_ret)) ? 'سند ارتجاع مخزن' : 'سند صرف مخزن';
  $('#print-area').innerHTML = `<div class="ph"><div><img src="logo.png" alt="RAFCO"><div>RAFCO Factory Company For Metal Industries</div></div>
    <h2>${k} — ${esc(h.voucher || '')}</h2><div>رقم: ${rows.map(r => r.id).join(', ')}</div></div>
    <div class="pmeta"><div>التاريخ: ${esc(h.mv_date || '')}</div><div>المشروع: ${esc(h.project_no || '')} — ${esc(S.projMap[h.project_no] || '')}</div><div>PR: ${esc(h.pr_no || '')}</div>
    <div>المورد: ${esc(h.supplier || '')}</div><div>المخزن: ${esc(h.store || '')}</div><div>المبنى: ${esc(h.building || '')}</div><div>PO/INV: ${esc(h.po_inv || '')}</div><div>DN: ${esc(h.dn || '')}</div></div>
    <table><thead><tr><th>#</th><th>الكود</th><th>الوصف</th><th>وارد</th><th>منصرف</th><th>مرتجع</th><th>وزن القطعة kg</th><th>الوزن kg</th><th>ملاحظات</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(r.code)}</td><td class="ltr">${esc(r.descr)}</td><td>${fmt(r.qty_in)}</td><td>${fmt(r.qty_out)}</td><td>${fmt(r.qty_ret)}</td><td>${fmt(r.unit_wt)}</td><td>${fmt(nz(r.unit_wt) * (nz(r.qty_in) + nz(r.qty_out) + nz(r.qty_ret)))}</td><td>${esc(r.note || '')}</td></tr>`).join('')}
    </tbody></table>
    <div class="psign"><div>أمين المخزن: ${esc(S.profile.full_name || '')}</div><div>المستلم: ____________</div><div>الاعتماد: ____________</div></div>`;
  window.desktop.print();
}

// item card: all movements of one material code
async function showItem(code) {
  if (!code) return;
  const rows = await fetchAll(() => S.sb.from('v_movements').select('*').eq('code', code).order('mv_date').order('id'));
  let bal = 0; rows.forEach(r => { bal += nz(r.qty_in) - nz(r.qty_out) + nz(r.qty_ret); r._bal = bal; });
  const m = modal({ wide: true, title: `كارت الصنف — ${code}`, body: `<div class="muted ltr" style="margin-bottom:8px">${esc(rows[0]?.descr || '')}</div><div id="it-g"></div>`,
    foot: `<button class="btn ghost" id="it-xl">تصدير Excel</button>` });
  const cols = [MOVE_COLS[0], MOVE_COLS[1], MOVE_COLS[2], MOVE_COLS[3], MOVE_COLS[4], MOVE_COLS[7], MOVE_COLS[8], MOVE_COLS[9],
    { key: '_bal', label: 'الرصيد بعد الحركة', num: true }, MOVE_COLS[13], MOVE_COLS[18], MOVE_COLS[19]];
  grid($('#it-g', m.el), { cols, rows, onRow: can.edit() ? r => { m.close(); openVoucher({ edit: r }); } : null });
  $('#it-xl', m.el).onclick = () => exportXlsx(rows, cols, 'Item_' + code);
}

// ======================================================================
//  Stock (رصيد المخزن)
// ======================================================================
async function pageStock() {
  const P = $('#page');
  P.innerHTML = `<div class="page-head"><h1>رصيد المخزن</h1><div class="grow"></div><button class="btn ghost" id="s-xl">تصدير Excel</button></div>
    <div class="filters">
      <div><label>النوع</label><select id="s-type">${typeOptions()}</select></div>
      <div><label>الرتبة</label><input id="s-grade" list="dl-sg">${datalist('dl-sg', S.lookups.grade)}</div>
      <div><label>بحث بالكود أو الوصف</label><input type="search" id="s-q"></div>
      <label class="chk"><input type="checkbox" id="s-nz" checked> الأصناف التي لها رصيد فقط</label>
      <label class="chk"><input type="checkbox" id="s-neg"> الأرصدة السالبة فقط</label>
    </div><div class="kpis" id="s-kpi"></div><div id="s-grid"></div>`;
  const all = await fetchAll(() => S.sb.from('v_stock').select('*').order('code'));
  const cols = [
    { key: 'code', label: 'كود المادة', f: r => `<span class="ltr">${esc(r.code)}</span>` },
    { key: 'descr', label: 'الوصف', f: r => `<span class="ltr">${esc(r.descr || '')}</span>` },
    { key: 'type', label: 'النوع' }, { key: 'grade', label: 'الرتبة' },
    { key: 'thk', label: 'السمك', num: true }, { key: 'size', label: 'المقاس', f: r => `<span class="ltr">${esc(r.size || '')}</span>` }, { key: 'length', label: 'الطول', num: true },
    { key: 'qty_in', label: 'إجمالي الوارد', num: true, sum: true }, { key: 'qty_out', label: 'إجمالي المنصرف', num: true, sum: true }, { key: 'qty_ret', label: 'إجمالي المرتجع', num: true, sum: true },
    { key: 'balance', label: 'الرصيد', num: true, sum: true, f: r => `<b class="num ${nz(r.balance) < 0 ? 'neg' : ''}">${fmt(r.balance)}</b>` },
    { key: 'project_balance', label: 'رصيد المشاريع', num: true, sum: true }, { key: 'rafco_balance', label: 'رصيد رافكو (1001)', num: true, sum: true },
    { key: 'unit_wt', label: 'وزن القطعة kg', num: true }, { key: 'balance_wt', label: 'وزن الرصيد kg', num: true, sum: true },
    { key: 'price', label: 'السعر', num: true }, { key: 'rafco_value', label: 'قيمة رصيد رافكو', num: true, sum: true }
  ];
  const g = grid($('#s-grid'), { cols, rows: [], onRow: r => showItem(r.code), sortKey: 'code' });
  let cur = [];
  function filter() {
    const t = $('#s-type').value, gr = $('#s-grade').value.trim().toLowerCase(), q = $('#s-q').value.trim().toLowerCase();
    cur = all.filter(r => (!t || r.type === t) && (!gr || String(r.grade || '').toLowerCase() === gr) &&
      (!q || String(r.code).toLowerCase().includes(q) || String(r.descr || '').toLowerCase().includes(q)) &&
      (!$('#s-nz').checked || nz(r.balance) !== 0) && (!$('#s-neg').checked || nz(r.balance) < 0));
    g.set(cur);
    const sum = k => cur.reduce((a, r) => a + nz(r[k]), 0);
    $('#s-kpi').innerHTML = `<div class="kpi"><div class="v">${cur.length}</div><div class="l">عدد الأصناف</div></div>
      <div class="kpi"><div class="v">${fmt(sum('balance'))}</div><div class="l">إجمالي الرصيد (قطعة)</div></div>
      <div class="kpi"><div class="v">${fmt(sum('balance_wt') / 1000, 2)} t</div><div class="l">وزن الرصيد</div></div>
      <div class="kpi"><div class="v">${fmt(sum('rafco_value'), 0)}</div><div class="l">قيمة رصيد رافكو SAR</div></div>
      <div class="kpi"><div class="v neg">${cur.filter(r => nz(r.balance) < 0).length}</div><div class="l">أصناف رصيدها سالب</div></div>`;
  }
  ['s-type', 's-nz', 's-neg'].forEach(id => $('#' + id).onchange = filter);
  $('#s-q').oninput = filter; $('#s-grade').oninput = filter;
  $('#s-xl').onclick = () => exportXlsx(cur, cols, 'Stock');
  filter();
}

// ======================================================================
//  Purchase requests (PR)
// ======================================================================
async function pagePR() {
  const P = $('#page');
  P.innerHTML = `<div class="page-head"><h1>طلبات الشراء للمشاريع (PR)</h1><div class="grow"></div>
      ${can.editPR() ? '<button class="btn green" id="p-new">+ PR جديد</button>' : ''}<button class="btn ghost" id="p-xl">تصدير Excel</button></div>
    <div class="filters">
      <div><label>المشروع</label><select id="p-proj">${projOptions()}</select></div>
      <div><label>رقم PR</label><input id="p-no"></div>
      <div><label>الحالة</label><select id="p-st"><option value="open">لم يُستلم بالكامل</option><option value="done">مستلم بالكامل / مغلق</option><option value="">الكل</option></select></div>
      <div><label>بحث</label><input type="search" id="p-q"></div>
    </div><div class="kpis" id="p-kpi"></div><div id="p-grid"></div>`;
  const all = await fetchAll(() => S.sb.from('v_pr_status').select('*').order('id'));
  const cols = [
    { key: 'project_no', label: 'رقم المشروع', f: r => `<span class="ltr">${esc(r.project_no || '')}</span>` },
    { key: 'project_name', label: 'المشروع' },
    { key: 'pr_no', label: 'PR' }, { key: 'pr_date', label: 'تاريخ PR', f: r => `<span class="num">${esc(r.pr_date || '')}</span>` },
    { key: 'code', label: 'الكود', f: r => `<span class="ltr">${esc(r.code || '')}</span>` },
    { key: 'descr', label: 'الوصف', f: r => `<span class="ltr">${esc(r.descr || '')}</span>` },
    { key: 'ordered', label: 'المطلوب', num: true, sum: true },
    { key: 'received', label: 'المستلم', num: true, sum: true, f: r => `<span class="num">${fmt(r.received)}${r.received_manual != null ? ' <span class="pill gray" title="كمية مكتوبة يدوياً">يدوي</span>' : ''}</span>` },
    { key: 'remain', label: 'المتبقي', num: true, sum: true, f: r => `<b class="num ${nz(r.remain) > 0 ? 'neg' : 'pos'}">${fmt(r.remain)}</b>${r.closed ? ' <span class="pill gray">مغلق</span>' : ''}` },
    { key: 'issued', label: 'المنصرف للمصنع', num: true, sum: true }, { key: 'returned', label: 'المرتجع', num: true, sum: true },
    { key: 'unit_wt', label: 'وزن القطعة kg', num: true }, { key: 'total_wt', label: 'الوزن المطلوب kg', num: true, sum: true },
    { key: 'price', label: 'السعر', num: true }, { key: 'building', label: 'المبنى' }, { key: 'note', label: 'ملاحظات' }
  ];
  const g = grid($('#p-grid'), { cols, rows: [], onRow: r => can.editPR() ? editPRLine(r) : showItem(r.code) });
  let cur = [];
  function filter() {
    const pj = $('#p-proj').value, no = $('#p-no').value.trim(), st = $('#p-st').value, q = $('#p-q').value.trim().toLowerCase();
    cur = all.filter(r => (!pj || r.project_no === pj) && (!no || String(r.pr_no) === no) &&
      (!st || (st === 'open' ? nz(r.remain) > 0 : nz(r.remain) <= 0)) &&
      (!q || [r.code, r.descr, r.note, r.building, r.project_name].some(v => String(v ?? '').toLowerCase().includes(q))));
    g.set(cur);
    const prs = new Set(cur.map(r => r.project_no + '|' + r.pr_no)).size;
    const w = cur.reduce((a, r) => a + nz(r.remain) * nz(r.unit_wt), 0) / 1000;
    $('#p-kpi').innerHTML = `<div class="kpi"><div class="v">${prs}</div><div class="l">عدد طلبات PR</div></div>
      <div class="kpi"><div class="v">${cur.length}</div><div class="l">عدد الأصناف</div></div>
      <div class="kpi"><div class="v neg">${cur.filter(r => nz(r.remain) > 0).length}</div><div class="l">أصناف لم تُستلم بالكامل</div></div>
      <div class="kpi"><div class="v">${fmt(w, 2)} t</div><div class="l">وزن المتبقي</div></div>`;
  }
  ['p-proj', 'p-st'].forEach(id => $('#' + id).onchange = filter);
  $('#p-no').oninput = filter; $('#p-q').oninput = filter;
  $('#p-xl').onclick = () => exportXlsx(cur, cols, 'PR_Status');
  if (can.editPR()) $('#p-new').onclick = () => newPR();
  filter();
}

function newPR() {
  const m = modal({ wide: true, title: 'طلب شراء جديد PR',
    body: `<div class="form-grid">
      <div class="field span2"><label>المشروع</label><select id="n-proj">${projOptions('', false)}</select></div>
      <div class="field"><label>رقم PR</label><input id="n-no"></div>
      <div class="field"><label>تاريخ PR</label><input type="date" id="n-date" value="${today()}"></div>
      <div class="field"><label>المبنى</label><input id="n-bld" list="dl-nb"></div></div>
      ${datalist('dl-nb', S.lookups.building)}${datalist('dl-gr2', S.lookups.grade)}
      <table class="lines"><thead><tr><th style="width:140px">النوع</th><th style="width:90px">الرتبة</th><th style="width:80px">السمك mm</th><th style="width:100px">المقاس/العرض</th><th style="width:80px">الطول m</th><th style="width:80px">الكمية</th><th>الكود والوصف</th><th style="width:140px">ملاحظات</th><th style="width:24px"></th></tr></thead><tbody id="n-lines"></tbody></table>
      <button class="btn ghost sm" style="margin-top:10px" id="n-add">+ سطر</button>`,
    foot: `<button class="btn green" id="n-save">حفظ</button>` });
  const tb = $('#n-lines', m.el);
  function add(l = {}) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><select data-f="type">${typeOptions(l.type || 'Plate / Sheet', false)}</select></td><td><input data-f="grade" list="dl-gr2" value="${esc(l.grade || '')}"></td>
      <td><input data-f="thk" class="ltr"></td><td><input data-f="size" class="ltr"></td><td><input data-f="length" class="ltr"></td><td><input data-f="ordered" class="ltr"></td>
      <td class="auto"><div class="ltr" data-o="code"></div><div class="ltr" data-o="descr"></div></td><td><input data-f="note"></td><td><span class="del-line">✕</span></td>`;
    const v = f => $(`[data-f="${f}"]`, tr).value.trim();
    const upd = () => { const it = { type: v('type'), grade: v('grade'), thk: v('thk'), size: v('size'), length: v('length') }; $('[data-o="code"]', tr).textContent = Calc.materialCode(it); $('[data-o="descr"]', tr).textContent = Calc.description(it); };
    $$('input,select', tr).forEach(i => i.oninput = upd); $('.del-line', tr).onclick = () => tr.remove();
    tb.appendChild(tr); upd(); return tr;
  }
  add();
  $('#n-add', m.el).onclick = () => { const last = $$('tr', tb).pop(); const tr = add(last ? { type: $('[data-f="type"]', last).value, grade: $('[data-f="grade"]', last).value } : {}); $('[data-f="thk"]', tr).focus(); };
  $('#n-save', m.el).onclick = async () => {
    const pj = $('#n-proj', m.el).value, no = $('#n-no', m.el).value.trim();
    if (!pj || !no) return toast('اختر المشروع واكتب رقم PR', true);
    const nn = s => (s === '' ? null : Number(s));
    const rows = $$('tr', tb).map(tr => {
      const v = f => $(`[data-f="${f}"]`, tr).value.trim();
      const it = { type: v('type'), grade: v('grade') || null, thk: nn(v('thk')), size: v('size') || null, length: nn(v('length')) };
      return { ...it, project_no: pj, pr_no: no, pr_date: $('#n-date', m.el).value || null, building: $('#n-bld', m.el).value.trim() || null,
        ordered: nz(v('ordered')), note: v('note') || null, code: Calc.materialCode(it), descr: Calc.description(it), unit_wt: Calc.unitWeight(it, S.sections),
        _bad: [v('thk'), v('length'), v('ordered')].some(x => x !== '' && isNaN(Number(x))) };
    }).filter(r => r.ordered);
    if (!rows.length) return toast('اكتب الكمية المطلوبة', true);
    if (rows.some(r => r._bad)) return toast('يوجد رقم غير صحيح', true);
    const { error } = await S.sb.from('pr_lines').insert(rows.map(({ _bad, ...r }) => r)); if (error) return fail(error);
    toast(`تم حفظ PR ${no} (${rows.length} صنف)`); m.close(); go('pr');
  };
}

function editPRLine(r) {
  const m = modal({ title: `PR ${r.pr_no} — ${r.code}`,
    body: `<div class="muted ltr" style="margin-bottom:10px">${esc(r.descr || '')}</div><div class="form-grid">
      <div class="field"><label>رقم PR</label><input id="e-no" value="${esc(r.pr_no || '')}"></div>
      <div class="field"><label>تاريخ PR</label><input type="date" id="e-date" value="${esc(r.pr_date || '')}"></div>
      <div class="field"><label>الكمية المطلوبة</label><input id="e-ord" class="ltr" value="${esc(r.ordered)}"></div>
      <div class="field"><label>المبنى</label><input id="e-bld" value="${esc(r.building || '')}"></div>
      <div class="field"><label>المستلم يدوياً (فارغ = من حركة المخزن)</label><input id="e-man" class="ltr" value="${esc(r.received_manual ?? '')}"></div>
      <div class="field"><label>المستلم من حركة المخزن</label><input disabled class="ltr" value="${fmt(r.received_moves)}"></div>
      <div class="field span2"><label>ملاحظات</label><input id="e-note" value="${esc(r.note || '')}"></div>
      <label class="chk"><input type="checkbox" id="e-closed" ${r.closed ? 'checked' : ''}> مغلق / ملغي</label></div>`,
    foot: `<button class="btn green" id="e-save">حفظ</button><button class="btn ghost" id="e-item">كارت الصنف</button><div class="grow"></div>${can.admin() ? '<button class="btn red" id="e-del">حذف</button>' : ''}` });
  $('#e-item', m.el).onclick = () => { m.close(); showItem(r.code); };
  $('#e-save', m.el).onclick = async () => {
    const man = $('#e-man', m.el).value.trim(), ord = $('#e-ord', m.el).value.trim();
    if (isNaN(Number(ord)) || (man !== '' && isNaN(Number(man)))) return toast('رقم غير صحيح', true);
    const { error } = await S.sb.from('pr_lines').update({ pr_no: $('#e-no', m.el).value.trim(), pr_date: $('#e-date', m.el).value || null, ordered: nz(ord),
      building: $('#e-bld', m.el).value.trim() || null, received_manual: man === '' ? null : Number(man), note: $('#e-note', m.el).value.trim() || null, closed: $('#e-closed', m.el).checked }).eq('id', r.id);
    if (error) return fail(error); toast('تم الحفظ'); m.close(); go('pr');
  };
  if (can.admin()) $('#e-del', m.el).onclick = async () => {
    if (!(await confirmBox('حذف هذا السطر من الـ PR؟'))) return;
    const { error } = await S.sb.from('pr_lines').delete().eq('id', r.id); if (error) return fail(error); m.close(); go('pr');
  };
}

// ======================================================================
//  Reports
// ======================================================================
async function pageReports() {
  const P = $('#page');
  P.innerHTML = `<div class="page-head"><h1>التقارير</h1><div class="grow"></div><button class="btn ghost" id="r-xl">تصدير Excel</button></div>
    <div class="tabs"><a data-t="pivot" class="active">ملخص حسب المقاس (زي شيت Reports)</a><a data-t="proj">ملخص المشاريع</a><a data-t="month">ملخص شهري</a><a data-t="sup">ملخص الموردين</a></div>
    <div class="filters">
      <div><label>النوع</label><select id="r-type">${typeOptions()}</select></div>
      <div><label>المشروع</label><select id="r-proj">${projOptions()}</select></div>
      <div><label>من تاريخ</label><input type="date" id="r-from"></div>
      <div><label>إلى تاريخ</label><input type="date" id="r-to"></div>
      <button class="btn" id="r-go">عرض</button>
    </div><div id="r-out"></div>`;
  let tab = 'pivot', data = [], cur = { rows: [], cols: [] };
  $$('.tabs a').forEach(a => a.onclick = () => { tab = a.dataset.t; $$('.tabs a').forEach(x => x.classList.toggle('active', x === a)); draw(); });
  async function load() {
    $('#r-out').innerHTML = '<div class="loading">جاري التحميل…</div>';
    const t = $('#r-type').value, pj = $('#r-proj').value, f = $('#r-from').value, to = $('#r-to').value;
    data = await fetchAll(() => {
      let q = S.sb.from('v_movements').select('mv_date,project_no,project_name,type,grade,thk,size,length,qty_in,qty_out,qty_ret,unit_wt,price,supplier,code,descr');
      if (t) q = q.eq('type', t); if (pj) q = q.eq('project_no', pj); if (f) q = q.gte('mv_date', f); if (to) q = q.lte('mv_date', to);
      return q.order('id');
    });
    draw();
  }
  function groupBy(keyFn, init) {
    const m = new Map();
    for (const r of data) {
      const k = keyFn(r); let g = m.get(k);
      if (!g) { g = { ...init(r), qty_in: 0, qty_out: 0, qty_ret: 0, len_in: 0, len_out: 0, len_ret: 0, wt_in: 0, wt_out: 0, wt_ret: 0, val_in: 0 }; m.set(k, g); }
      const L = nz(r.length), W = nz(r.unit_wt);
      g.qty_in += nz(r.qty_in); g.qty_out += nz(r.qty_out); g.qty_ret += nz(r.qty_ret);
      g.len_in += nz(r.qty_in) * L; g.len_out += nz(r.qty_out) * L; g.len_ret += nz(r.qty_ret) * L;
      g.wt_in += nz(r.qty_in) * W / 1000; g.wt_out += nz(r.qty_out) * W / 1000; g.wt_ret += nz(r.qty_ret) * W / 1000;
      g.val_in += nz(r.qty_in) * nz(r.price);
    }
    return [...m.values()];
  }
  const n = (key, label, sum = true) => ({ key, label, num: true, sum });
  function draw() {
    let rows, cols, sk;
    if (tab === 'pivot') {
      rows = groupBy(r => [r.type, r.thk, r.size, r.length].join('|'), r => ({ type: r.type, thk: r.thk, size: r.size, length: r.length }));
      rows.forEach(r => r.balance = r.qty_in - r.qty_out + r.qty_ret);
      cols = [{ key: 'type', label: 'النوع' }, n('thk', 'السمك mm', false), { key: 'size', label: 'المقاس', f: r => `<span class="ltr">${esc(r.size ?? '')}</span>` }, n('length', 'الطول m', false),
        n('qty_in', 'الوارد'), n('qty_out', 'المنصرف'), n('qty_ret', 'المرتجع'), n('balance', 'الصافي'),
        n('len_in', 'إجمالي أطوال المستلمة m'), n('len_ret', 'إجمالي الأطوال المرتجعة m'), n('len_out', 'إجمالي الأطوال المنصرفة m'),
        n('wt_in', 'وزن الوارد t'), n('wt_out', 'وزن المنصرف t')];
      sk = 'thk';
    } else if (tab === 'proj') {
      rows = groupBy(r => r.project_no || '', r => ({ project_no: r.project_no, project_name: r.project_name }));
      rows.forEach(r => r.net_wt = r.wt_out - r.wt_ret);
      cols = [{ key: 'project_no', label: 'رقم المشروع', f: r => `<span class="ltr">${esc(r.project_no || '')}</span>` }, { key: 'project_name', label: 'المشروع' },
        n('wt_in', 'وزن الوارد t'), n('wt_out', 'وزن المنصرف t'), n('wt_ret', 'وزن المرتجع t'), n('net_wt', 'صافي المستهلك t'), n('val_in', 'قيمة الوارد SAR')];
      sk = 'project_no';
    } else if (tab === 'month') {
      rows = groupBy(r => (r.mv_date || 'بدون تاريخ').slice(0, 7), r => ({ month: (r.mv_date || 'بدون تاريخ').slice(0, 7) }));
      cols = [{ key: 'month', label: 'الشهر' }, n('qty_in', 'قطع واردة'), n('qty_out', 'قطع منصرفة'), n('qty_ret', 'قطع مرتجعة'), n('wt_in', 'وزن الوارد t'), n('wt_out', 'وزن المنصرف t'), n('wt_ret', 'وزن المرتجع t'), n('val_in', 'قيمة الوارد SAR')];
      sk = 'month';
    } else {
      rows = groupBy(r => r.supplier || '(بدون مورد)', r => ({ supplier: r.supplier || '(بدون مورد)' })).filter(r => r.qty_in);
      cols = [{ key: 'supplier', label: 'المورد' }, n('qty_in', 'قطع واردة'), n('wt_in', 'وزن الوارد t'), n('val_in', 'قيمة الوارد SAR')];
      sk = 'val_in';
    }
    cur = { rows, cols };
    grid($('#r-out'), { cols, rows, sortKey: sk, sortDesc: sk === 'val_in' });
  }
  $('#r-go').onclick = () => load().catch(fail);
  ['r-type', 'r-proj'].forEach(id => $('#' + id).onchange = () => load().catch(fail));
  $('#r-xl').onclick = () => exportXlsx(cur.rows, cur.cols, 'Report_' + tab);
  await load();
}

// ======================================================================
//  Projects
// ======================================================================
async function pageProjects() {
  const P = $('#page');
  P.innerHTML = `<div class="page-head"><h1>المشاريع</h1><div class="grow"></div>${can.edit() ? '<button class="btn green" id="j-new">+ مشروع</button>' : ''}<button class="btn ghost" id="j-xl">تصدير Excel</button></div>
    <div class="filters"><div><label>بحث</label><input type="search" id="j-q"></div></div><div id="j-grid"></div>`;
  await loadMaster();
  const cols = [{ key: 'project_no', label: 'رقم المشروع', f: r => `<span class="ltr">${esc(r.project_no)}</span>` }, { key: 'name', label: 'اسم المشروع' },
    { key: 'created_at', label: 'تاريخ الإضافة', f: r => `<span class="num">${esc((r.created_at || '').slice(0, 10))}</span>` }];
  const g = grid($('#j-grid'), { cols, rows: S.projects, onRow: r => can.edit() && editProject(r), sortKey: 'project_no' });
  $('#j-q').oninput = e => { const q = e.target.value.trim().toLowerCase(); g.set(S.projects.filter(p => (p.project_no + ' ' + p.name).toLowerCase().includes(q))); };
  $('#j-xl').onclick = () => exportXlsx(S.projects, cols, 'Projects');
  if (can.edit()) $('#j-new').onclick = () => editProject(null);
}
function editProject(p) {
  const m = modal({ title: p ? 'تعديل مشروع' : 'مشروع جديد',
    body: `<div class="field"><label>رقم المشروع</label><input id="j-no" class="ltr" value="${esc(p?.project_no || '')}" placeholder="03.200.1126"></div><br>
      <div class="field"><label>اسم المشروع</label><input id="j-name" value="${esc(p?.name || '')}"></div>`,
    foot: `<button class="btn green" id="j-save">حفظ</button><div class="grow"></div>${p && can.admin() ? '<button class="btn red" id="j-del">حذف</button>' : ''}` });
  $('#j-save', m.el).onclick = async () => {
    const no = $('#j-no', m.el).value.trim(), name = $('#j-name', m.el).value.trim();
    if (!no || !name) return toast('اكتب الرقم والاسم', true);
    const { error } = p ? await S.sb.from('projects').update({ project_no: no, name }).eq('project_no', p.project_no) : await S.sb.from('projects').insert({ project_no: no, name });
    if (error) return fail(error.code === '23505' ? 'رقم المشروع موجود بالفعل' : error);
    toast('تم الحفظ'); m.close(); go('projects');
  };
  if (p && can.admin()) $('#j-del', m.el).onclick = async () => {
    if (!(await confirmBox('حذف المشروع؟ (لن يُحذف إذا كانت له حركات)'))) return;
    const { error } = await S.sb.from('projects').delete().eq('project_no', p.project_no);
    if (error) return fail(error.code === '23503' ? 'لا يمكن الحذف: المشروع له حركات أو PR' : error);
    m.close(); go('projects');
  };
}

// ======================================================================
//  Admin: users, audit log, sections
// ======================================================================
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
      .map(k => `<b>${esc(k)}</b>: ${esc(o[k] ?? '—')} ← ${esc(n[k] ?? '—')}`).join(' &nbsp; ');
  };
  P.innerHTML = `<div class="page-head"><h1>سجل التعديلات</h1><span class="muted">آخر 1000 عملية</span></div><div id="a-grid"></div>`;
  grid($('#a-grid'), { cols: [
    { key: 'at', label: 'الوقت', f: r => `<span class="num">${esc(new Date(r.at).toLocaleString('en-GB'))}</span>` },
    { key: 'user_email', label: 'المستخدم', f: r => `<span class="ltr">${esc(r.user_email || '')}</span>` },
    { key: 'action', label: 'العملية', f: r => `<span class="pill ${r.action === 'DELETE' ? 'out' : r.action === 'INSERT' ? 'in' : 'ret'}">${ACT[r.action] || r.action}</span>` },
    { key: 'tbl', label: 'الجدول', f: r => TBL[r.tbl] || esc(r.tbl) }, { key: 'row_id', label: 'رقم السجل' },
    { key: 'd', label: 'التفاصيل', f: r => `<span style="white-space:normal">${diff(r)}</span>` }], rows: data, footer: false });
}

async function pageSections() {
  const P = $('#page');
  const rows = await fetchAll(() => S.sb.from('sections').select('*').order('type').order('size'));
  P.innerHTML = `<div class="page-head"><h1>أوزان القطاعات (kg/m)</h1><div class="grow"></div><button class="btn green" id="sc-new">+ قطاع</button></div>
    <p class="muted">تُستخدم لحساب وزن IPE / HEA / HEB / UC / UPN تلقائياً.</p><div id="sc-grid"></div>`;
  const edit = (r) => {
    const m = modal({ title: r ? 'تعديل قطاع' : 'قطاع جديد', body: `<div class="form-grid">
      <div class="field"><label>النوع</label><select id="sc-t">${['IPE', 'HEA', 'HEB', 'UC', 'UPN'].map(t => `<option ${r?.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>المقاس (كما يُكتب في الحركة)</label><input id="sc-s" class="ltr" value="${esc(r?.size || '')}"></div>
      <div class="field"><label>الوزن kg/m</label><input id="sc-w" class="ltr" value="${esc(r?.kg_m ?? '')}"></div></div>`,
      foot: `<button class="btn green" id="sc-save">حفظ</button><div class="grow"></div>${r ? '<button class="btn red" id="sc-del">حذف</button>' : ''}` });
    $('#sc-save', m.el).onclick = async () => {
      const row = { type: $('#sc-t', m.el).value, size: $('#sc-s', m.el).value.trim(), kg_m: Number($('#sc-w', m.el).value) };
      if (!row.size || !(row.kg_m > 0)) return toast('بيانات غير صحيحة', true);
      const q = r ? S.sb.from('sections').update(row).eq('type', r.type).eq('size', r.size) : S.sb.from('sections').insert(row);
      const { error } = await q; if (error) return fail(error); m.close(); await loadMaster(); go('sections');
    };
    if (r) $('#sc-del', m.el).onclick = async () => { const { error } = await S.sb.from('sections').delete().eq('type', r.type).eq('size', r.size); if (error) return fail(error); m.close(); await loadMaster(); go('sections'); };
  };
  grid($('#sc-grid'), { cols: [{ key: 'type', label: 'النوع' }, { key: 'size', label: 'المقاس' }, { key: 'kg_m', label: 'kg/m', num: true }], rows, onRow: edit, footer: false, pageSize: 500 });
  $('#sc-new').onclick = () => edit(null);
}

