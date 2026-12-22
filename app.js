/* RAFCO Metal Store — desktop client (Supabase backend) */
'use strict';

// ======================================================================
//  Basics
// ======================================================================
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nz = v => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? 0 : Number(v));
// 2.17: money is kept to the halala (2 decimals) at every step — line, VAT and totals — so the printed figures always add up
const hal = v => Math.round((Number(v) || 0) * 100 + (Number(v) >= 0 ? 1e-7 : -1e-7)) / 100;
function fmt(v, d = 2) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v); if (!isFinite(n)) return esc(v);
  return n.toLocaleString('en-US', { maximumFractionDigits: d });
}
// 2.16: dates are Riyadh local days, not UTC (after 9 PM UTC the day was wrong)
Object.defineProperty(Date.prototype, 'toYMD', { value: function () { return this.getFullYear() + '-' + String(this.getMonth() + 1).padStart(2, '0') + '-' + String(this.getDate()).padStart(2, '0'); } });
// 2.16: one-press guard — any button whose click handler goes to the server is locked until it finishes
(() => {
  const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onclick');
  if (!d || !d.set) return;
  Object.defineProperty(HTMLElement.prototype, 'onclick', {
    configurable: true, enumerable: d.enumerable,
    get() { return this._ocOrig !== undefined ? this._ocOrig : d.get.call(this); },
    set(fn) {
      this._ocOrig = fn;
      if (typeof fn !== 'function' || !(this.tagName === 'BUTTON' || (this.classList && this.classList.contains('btn')))) return d.set.call(this, fn);
      const el = this;
      d.set.call(this, function (ev) {
        if (el._busy) { ev && ev.preventDefault && ev.preventDefault(); return false; }
        const r = fn.call(this, ev);
        if (!r || typeof r.then !== 'function') return r;
        el._busy = true; const wasDis = el.disabled; el.disabled = true;
        const t = setTimeout(() => el.classList.add('busy'), 300);
        const safety = setTimeout(done, 60000);
        function done() { clearTimeout(t); clearTimeout(safety); if (!el._busy) return; el._busy = false; el.classList.remove('busy'); el.disabled = wasDis; }
        r.then(done, e => { done(); throw e; });
        return r;
      });
    }
  });
})();
const today = () => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch (e) { return new Date().toYMD(); } };
const ROLE_AR = { admin: 'مدير', sales: 'مبيعات', procurement: 'مشتريات', storekeeper: 'أمين مخزن', engineering: 'هندسة', viewer: 'مشاهد (الإدارة)', pending: 'بانتظار الموافقة' };
const VOUCHERS = ['اضافه', 'صرف', 'ارتجاع', 'دليفرى', 'رصيد بدايه', 'LAZER', 'جديد'];

const S = { sb: null, user: null, profile: null, projects: [], projMap: {}, sections: {}, lookups: {}, page: 'home' };
// N111: head of Estimation & Design (dept_head + dept estimation) = full estimator / design-engineer rights
const estHead = () => S.profile?.role === 'dept_head' && S.profile?.dept === 'estimation';
const estRole = () => estHead() ? 'engineering' : S.profile?.role;
const can = {
  edit: () => ['storekeeper', 'admin'].includes(S.profile?.role),
  admin: () => S.profile?.role === 'admin',
  sales: () => ['sales', 'admin'].includes(S.profile?.role) || (estHead() && !!S._estNew),
  seeSales: () => ['sales', 'admin', 'viewer', 'engineering'].includes(estRole()),
  seeStore: () => ['storekeeper', 'procurement', 'admin', 'viewer'].includes(S.profile?.role),
  proc: () => ['procurement', 'admin'].includes(S.profile?.role),
  receive: () => ['storekeeper', 'admin'].includes(S.profile?.role),
  editPR: () => ['storekeeper', 'procurement', 'admin'].includes(S.profile?.role)
};

function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.add('hidden'), err ? 6000 : 3000);
}
// 2.16: clear error messages instead of raw technical text
function errText(e) {
  if (typeof Event !== 'undefined' && e instanceof Event) e = { message: (e.type === 'error' && e.target && /^(IMG|SCRIPT|LINK|VIDEO|AUDIO)$/.test(e.target.tagName || '')) ? ((typeof LANG !== 'undefined' && LANG === 'en') ? 'The file could not be opened' : 'الملف ما اتفتحش — جرّب ملف تاني') : (e.type || 'error') };
  const m = String(e?.message || e?.error_description || e?.error || e || ''), en = typeof LANG !== 'undefined' && LANG === 'en', T = (a, b) => en ? b : a;
  if (/Failed to fetch|NetworkError|network request failed|Load failed|ERR_INTERNET|ERR_NETWORK|timeout|timed out/i.test(m)) return T('النت فاصل أو بطيء — اتأكد من الاتصال وجرّب تاني', 'No or slow internet — check the connection and try again');
  if (/non-2xx|Edge Function/i.test(m)) return T('السيرفر ما ردّش صح — جرّب تاني بعد شوية', 'The server did not answer properly — try again shortly');
  if (/duplicate key|unique constraint|23505/i.test(m)) return T('الرقم أو البيان ده متسجل قبل كده', 'This number or record already exists');
  if (/row-level security|permission denied|42501|not allowed/i.test(m)) { const tb = (m.match(/(?:for table|relation|table) "?([a-z_0-9]+)"?/i) || [])[1];   // 2.26: name the table, so the failing step is known
    return T('مالكش صلاحية تعمل الحركة دي', 'You do not have permission for this') + (tb ? ` (${tb})` : ''); }
  if (/JWT expired|invalid JWT|refresh token|not authenticated/i.test(m)) return T('الجلسة خلصت — اقفل البرنامج وافتحه تاني', 'Your session expired — close and reopen the app');
  if (/violates foreign key|23503/i.test(m)) return T('البيان ده مرتبط بحاجات تانية ومينفعش يتغير/يتمسح', 'This record is linked to other data and cannot be changed/deleted');
  if (/violates not-null|23502/i.test(m)) return T('فيه خانة مطلوبة فاضية', 'A required field is empty');
  if (/violates check constraint|23514/i.test(m)) return T('فيه قيمة مش مسموحة في البيانات', 'A value is not allowed');
  if (/payload too large|413|request entity/i.test(m)) return T('الملف كبير جداً', 'The file is too large');
  return m;
}
// 2.17: two people editing the same thing — before saving, check nobody saved it after I opened it
async function editGuard(table, id, loadedAt) {
  if (!id || !loadedAt) return true;
  try { const { data } = await S.sb.from(table).select('updated_at').eq('id', id).maybeSingle();
    if (data?.updated_at && new Date(data.updated_at) - new Date(loadedAt) > 1500)
      return await confirmBox(L(`حد تاني حفظ تعديل على ده الساعة ${new Date(data.updated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} بعد ما انت فتحته. لو حفظت هتكتب فوق تعديله. تحفظ برضه؟ (أو اقفل وافتح تاني تشوف تعديله)`,
        `Someone else saved a change to this at ${new Date(data.updated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}, after you opened it. Saving will overwrite it. Save anyway? (or close and reopen to see it)`));
  } catch (e) { /* no check possible — save as before */ }
  return true;
}
function fail(e) { console.error(e); toast((typeof LANG !== 'undefined' && LANG === 'en' ? 'Error: ' : 'خطأ: ') + errText(e), true); }

// Supabase returns max 1000 rows per request → page through
// 2.18: big tables come in pages of 1000 — after the first page the next ones are asked 4 at a time (much faster on large data)
async function fetchAll(build, page = 1000) {
  const first = await build().range(0, page - 1); if (first.error) throw first.error;
  const out = first.data || []; if (out.length < page) return out;
  for (let from = page; ; from += page * 4) {
    const rs = await Promise.all([0, 1, 2, 3].map(k => build().range(from + k * page, from + (k + 1) * page - 1)));
    for (const r of rs) { if (r.error) throw r.error; for (const x of r.data || []) out.push(x); if ((r.data || []).length < page) return out; }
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
    const m = modal({ title: 'تأكيد', body: `<div style="white-space:pre-line">${esc(text)}</div>`, foot: `<button class="btn red" data-y>نعم</button><button class="btn ghost" data-n>إلغاء</button>`, onClose: () => res(false) });
    $('[data-y]', m.el).onclick = () => { m.el.remove(); res(true); };
    $('[data-n]', m.el).onclick = () => { m.el.remove(); res(false); };
  });
}

// ---------- generic sortable / paged table ----------
// cols: [{key,label,f:(row)=>html, num:bool, sum:bool, x:(row)=>exportValue}]
function grid(container, { cols, rows, onRow, pageSize = 300, sortKey, sortDesc = false, footer = true, filters, onView }) {
  let sk = sortKey, sd = sortDesc, page = 0;
  const val = (r, c) => (c.v ? c.v(r) : r[c.key]);
  // per-column filter row (on by default in the accounting screens): text = contains, numbers accept > < = and a range a..b
  const fOn = filters ?? String(S.page || '').startsWith('acc'), fv = {};
  const txt = (r, c) => { const v = val(r, c); if (c.num) return String(v ?? ''); const h = c.f ? String(c.f(r) ?? '') : ''; return (String(v ?? '') + ' ' + h.replace(/<[^>]*>/g, ' ')).toLowerCase(); };
  const numOk = (x, q) => { x = nz(x); let m;
    if ((m = q.match(/^(-?[\d.,]+)\s*\.\.\s*(-?[\d.,]+)$/))) return x >= nz(m[1].replace(/,/g, '')) && x <= nz(m[2].replace(/,/g, ''));
    if ((m = q.match(/^(>=|<=|>|<|=)\s*(-?[\d.,]+)$/))) { const y = nz(m[2].replace(/,/g, '')); return { '>': x > y, '<': x < y, '>=': x >= y, '<=': x <= y, '=': Math.abs(x - y) < 0.005 }[m[1]]; }
    return String(Math.round(x * 100) / 100).includes(q.replace(/,/g, '')); };
  const pass = r => cols.every(c => { const q = (fv[c.key] || '').trim().toLowerCase(); if (!q) return true; return c.num ? numOk(val(r, c), q) : q.split(/\s+/).every(w => txt(r, c).includes(w)); });
  function draw() {
    let rs = fOn ? rows.filter(pass) : rows.slice();
    if (typeof container._ext === 'function') rs = rs.filter(container._ext);   // 2.24: a KPI card above the table can filter it
    if (onView) try { onView(rs); } catch (e) { console.warn(e); }   // 2.30: the page follows the column filters (KPI cards, Excel export)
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
      `<th data-k="${esc(c.key)}" class="${c.key === sk ? 'sorted' + (sd ? ' desc' : '') : ''}">${esc(c.label)}</th>`).join('')}</tr>${fOn ? `<tr class="gf-row">${cols.map(c => `<th><input class="gf" data-fk="${esc(c.key)}" value="${esc(fv[c.key] || '')}" placeholder="${c.num ? '> < ..' : '🔍'}"></th>`).join('')}</tr>` : ''}</thead>
      <tbody>${view.length ? view.map((r, i) => `<tr data-i="${i}">${cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.f ? c.f(r) : c.num ? fmt(val(r, c)) : esc(val(r, c) ?? '')}</td>`).join('')}</tr>`).join('')
        : `<tr><td colspan="${cols.length}" class="empty">لا توجد بيانات</td></tr>`}</tbody>
      ${sums ? `<tfoot><tr>${sums.map((s, i) => `<td class="${s !== null ? 'num' : ''}">${s !== null ? fmt(s) : i === 0 ? 'الإجمالي (' + rs.length + ')' : ''}</td>`).join('')}</tr></tfoot>` : ''}
      </table></div>
      ${pages > 1 ? `<div class="pager"><button class="btn ghost sm" data-p="-1" ${page ? '' : 'disabled'}>السابق</button>
        صفحة ${page + 1} من ${pages} — ${rs.length} سجل
        <button class="btn ghost sm" data-p="1" ${page < pages - 1 ? '' : 'disabled'}>التالي</button></div>` : ''}`;
    $$('input.gf', container).forEach(inp => { inp.onclick = e => e.stopPropagation();
      inp.oninput = () => { fv[inp.dataset.fk] = inp.value; page = 0; const k = inp.dataset.fk, p = inp.selectionStart; draw(); const n = $(`input.gf[data-fk="${CSS.escape(k)}"]`, container); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (e) { } } }; });
    $$('th[data-k]', container).forEach(th => th.onclick = () => { const k = th.dataset.k; if (sk === k) sd = !sd; else { sk = k; sd = false; } draw(); });
    $$('[data-p]', container).forEach(b => b.onclick = () => { page += Number(b.dataset.p); draw(); });
    if (onRow) $$('tbody tr[data-i]', container).forEach(tr => tr.onclick = () => onRow(view[Number(tr.dataset.i)]));
  }
  draw();
  container._redraw = () => { page = 0; draw(); };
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
var go;   // replaced later — see the newer version

const projOptions = (sel = '', all = true) => (all ? '<option value="">كل المشاريع</option>' : '<option value=""></option>') +
  S.projects.map(p => `<option value="${esc(p.project_no)}" ${p.project_no === sel ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name)}</option>`).join('');
const typeOptions = (sel = '', all = true) => (all ? '<option value="">كل الأنواع</option>' : '') +
  Calc.TYPES.concat(sel && !Calc.TYPES.includes(sel) ? [sel] : []).map(t => `<option ${t === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
const datalist = (id, arr) => `<datalist id="${id}">${arr.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;

// ======================================================================
//  Movements (حركة المخزن)
// ======================================================================

async function pageMoves() {
  const P = $('#page');
  const d0 = new Date(); d0.setMonth(d0.getMonth() - 3);
  P.innerHTML = `<div class="page-head"><h1>حركة المخزن</h1><div class="grow"></div>
      ${can.edit() ? `<button class="btn green" id="b-new-in">+ سند إضافة</button><button class="btn red" id="b-new-out">− سند صرف</button><button class="btn ghost" id="b-new-ret">↩ سند ارتجاع</button>` : ''}
      <button class="btn ghost" id="b-xl">تصدير Excel</button></div>
    <div class="filters">
      <div><label>من تاريخ</label><input type="date" id="m-from" value="${d0.toYMD()}"></div>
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

// replaced later — see the newer version

// item card: all movements of one material code

// ======================================================================
//  Stock (رصيد المخزن)
// ======================================================================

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



