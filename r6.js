/* RAFCO ERP 2.3 — round 7: missing material, chats on every request, one bank account with a running balance, sales collections,
   AI reading of document images, site attendance seal + GPS + productivity, site hours / overtime, HR review of labour dues,
   machine uptime + breakdown loop + spare parts, bolt list. */
'use strict';

const hasRole = (...r) => isCEO() || r.includes(ME().role);
const pmRole = () => (typeof can.pm === 'function' ? can.pm() : hasRole('pm'));
const accRole = () => (typeof can.acc === 'function' ? can.acc() : hasRole('accountant'));
const hrRole = () => (typeof can.hr === 'function' ? can.hr() : hasRole('hr'));
const seqNo = async (tbl, pre) => { const { count } = await S.sb.from(tbl).select('id', { count: 'exact', head: true }); return `${pre}-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(3, '0')}`; };
const hm = t => { if (!t) return null; const [h, m] = String(t).split(':').map(Number); return isFinite(h) ? h * 60 + (m || 0) : null; };
const geoDist = (a, b) => { const R = 6371000, r = x => x * Math.PI / 180, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
const daysOld = ts => ts ? (Date.now() - new Date(ts).getTime()) / 864e5 : 999;
const kpi = (v, l, cls = '') => `<div class="kpi ${cls}"><div class="v num">${v}</div><div class="l">${l}</div></div>`;

// ======================================================================
//  Note 2 — a chat thread on every order / request (text + attachments, never deleted, the CEO can stop it)
// ======================================================================
const CHAT = { t: null, ctx: null, timer: null, last: 0, files: {} };
async function chatGet(type, id, title, pno) {
  const q = () => S.sb.from('chat_threads').select('*').eq('ref_type', type).eq('ref_id', String(id)).maybeSingle();
  let { data } = await q(); if (data) return data;
  const r = await S.sb.from('chat_threads').insert({ ref_type: type, ref_id: String(id), title: title || null, project_no: pno || null }).select().single();
  if (r.data) return r.data; ({ data } = await q()); if (!data) throw r.error || new Error('chat'); return data;
}
async function chatUnread(tids) {
  if (!tids.length || !S.user?.id) return {};
  const [msgs, reads] = await Promise.all([fetchAll(() => S.sb.from('chat_messages').select('id,thread_id,by').in('thread_id', tids)).catch(() => []),
    fetchAll(() => S.sb.from('chat_reads').select('*').eq('user_id', S.user.id).in('thread_id', tids)).catch(() => [])]);
  const lr = Object.fromEntries(reads.map(r => [r.thread_id, r.last_id])), out = {};
  msgs.forEach(m => { if (m.by !== S.user.id && m.id > (lr[m.thread_id] || 0)) out[m.thread_id] = (out[m.thread_id] || 0) + 1; }); return out;
}
// 💬 button in the header of the open dialog (on a phone it floats at the bottom right)
async function addChat(type, id, title, pno, to) {
  const bg = lastModal().bg, h = bg && $('.modal-h', bg); if (!h || $('.chat-btn', h)) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost sm chat-btn';
  b.innerHTML = `💬<span class="cb-l"> ${L('محادثة', 'Chat')}</span><span class="cb-n"></span>`;
  h.insertBefore(b, $('.x', h)); b.onclick = () => openChat({ type, id, title, pno, to });
  try { const { data: t } = await S.sb.from('chat_threads').select('id').eq('ref_type', type).eq('ref_id', String(id)).maybeSingle();
    if (t) { const n = (await chatUnread([t.id]))[t.id]; if (n) $('.cb-n', b).textContent = n; } } catch (e) { /* no chat yet */ }
}
// the same button on a page (fabrication / installation project views)
function chatInline(el, type, id, title, pno, to) {
  if (!el || $('.chat-inline', el)) return;
  el.insertAdjacentHTML('afterbegin', `<div class="chat-inline"><button class="btn ghost sm">💬 ${esc(title)}</button></div>`);
  $('.chat-inline button', el).onclick = () => openChat({ type, id, title, pno, to });
}
async function openChat(ctx) {
  let t; try { t = await chatGet(ctx.type, ctx.id, ctx.title, ctx.pno); } catch (e) { return fail(e); }
  CHAT.t = t; CHAT.ctx = ctx; CHAT.last = 0; CHAT.files = {};
  let p = $('#chat-pane'); if (!p) { p = document.createElement('div'); p.id = 'chat-pane'; document.body.appendChild(p); }
  p.className = 'chat-pane';
  p.innerHTML = `<div class="cp-h"><div class="cp-t"><b>💬 ${esc(t.title || ctx.title || '')}</b>${t.project_no ? ` <span class="muted ltr">${esc(t.project_no)}</span>` : ''}</div>
      ${isCEO() ? '<button class="btn ghost sm" id="cp-lock"></button>' : ''}<span class="x" id="cp-x">×</span></div>
    <div class="cp-lm" id="cp-lm"></div><div class="cp-b" id="cp-b"><div class="muted">…</div></div>
    <div class="cp-f" id="cp-f"><textarea id="cp-in" rows="2" placeholder="${L('اكتب رسالة…', 'Write a message…')}"></textarea>
      <div class="cp-row"><label class="link" title="${L('مرفقات', 'Attachments')}">📎 ${L('مرفق', 'Attach')}<input type="file" id="cp-file" multiple hidden></label><span class="muted" id="cp-fn"></span><div class="grow"></div><button class="btn green sm" id="cp-send">${L('إرسال', 'Send')}</button></div></div>`;
  $('#cp-x').onclick = closeChat;
  $('#cp-file').onchange = e => { $('#cp-fn').textContent = [...e.target.files].map(f => f.name).join('، '); };
  $('#cp-send').onclick = chatSend;
  $('#cp-in').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); chatSend(); } });
  if ($('#cp-lock')) $('#cp-lock').onclick = chatLock;
  chatLockUI(); await chatLoad(false);
  clearInterval(CHAT.timer); CHAT.timer = setInterval(() => { if (!$('#chat-pane')) return clearInterval(CHAT.timer); chatLoad(true).catch(() => {}); }, 6000);
}
function closeChat() { clearInterval(CHAT.timer); const p = $('#chat-pane'); if (p) p.remove(); CHAT.t = null; }
function chatLockUI() {
  const t = CHAT.t, lm = $('#cp-lm'); if (!t || !lm) return;
  lm.innerHTML = t.locked ? `🔒 ${L('المدير أوقف المحادثة', 'The CEO stopped this chat')}${t.lock_reason ? ' — ' + esc(t.lock_reason) : ''}${t.locked_by_name ? ` (${esc(t.locked_by_name)})` : ''}<div class="muted">${L('الطلب نفسه شغال عادي — الإيقاف للمحادثة بس', 'The request itself keeps working — only the chat is stopped')}</div>` : '';
  lm.style.display = t.locked ? '' : 'none'; $('#cp-f').style.display = t.locked ? 'none' : '';
  const b = $('#cp-lock'); if (b) b.textContent = t.locked ? '🔓 ' + L('فتح', 'Reopen') : '🔒 ' + L('إيقاف', 'Stop');
}
async function chatLoad(poll) {
  const t = CHAT.t; if (!t) return;
  const [{ data: t2 }, ms] = await Promise.all([S.sb.from('chat_threads').select('*').eq('id', t.id).single(),
    fetchAll(() => S.sb.from('chat_messages').select('*').eq('thread_id', t.id).gt('id', poll ? CHAT.last : 0).order('id'))]);
  if (CHAT.t?.id !== t.id) return;
  if (t2 && t2.locked !== CHAT.t.locked) { CHAT.t = t2; chatLockUI(); }
  const B = $('#cp-b'); if (!B || (poll && !ms.length)) return;
  ms.forEach(m => { CHAT.files[m.id] = m.files || []; });
  const html = ms.map(m => `<div class="cm ${m.sys ? 'sys' : m.by === S.user?.id ? 'me' : ''}">${m.sys ? '' : `<div class="cm-h"><b>${esc(m.by_name || '')}</b> <span class="muted">${esc(dtL(m.created_at))}</span></div>`}
    ${m.body ? `<div class="cm-t">${esc(m.body)}</div>` : ''}${(m.files || []).map((f, i) => `<span class="link" data-cf="${m.id}|${i}">📎 ${esc(f.name || 'file')}</span>`).join(' ')}${m.sys ? ` <span class="muted">${esc(dtL(m.created_at))}</span>` : ''}</div>`).join('');
  if (!poll) B.innerHTML = html || `<div class="empty">${L('لسه مفيش رسايل — ابدأ المحادثة', 'No messages yet — start the chat')}</div>`;
  else { const e = $('.empty', B); if (e) e.remove(); B.insertAdjacentHTML('beforeend', html); }
  $$('[data-cf]', B).forEach(a => a.onclick = () => { const [mid, i] = a.dataset.cf.split('|'), f = (CHAT.files[mid] || [])[Number(i)]; if (f) downloadPath(f.path, f.name); });
  if (ms.length) { CHAT.last = ms[ms.length - 1].id; B.scrollTop = B.scrollHeight;
    S.sb.from('chat_reads').upsert({ thread_id: t.id, user_id: S.user.id, last_id: CHAT.last }, { onConflict: 'thread_id,user_id' }).then(() => {}); }
}
async function chatSend() {
  const t = CHAT.t, ctx = CHAT.ctx; if (!t || t.locked) return;
  const body = $('#cp-in').value.trim(), fl = [...$('#cp-file').files]; if (!body && !fl.length) return;
  const b = $('#cp-send'); b.disabled = true;
  try {
    let files = null; if (fl.length) { const ps = await attachFiles(t.project_no || 'CHAT', 'chat', fl, { kind: 'chat' }); files = ps.map((p, i) => ({ path: p, name: fl[i].name })); }
    const { error } = await S.sb.from('chat_messages').insert({ thread_id: t.id, body: body || null, files, by: S.user.id, by_name: myName() }); if (error) throw error;
    $('#cp-in').value = ''; $('#cp-file').value = ''; $('#cp-fn').textContent = '';
    const ps = await fetchAll(() => S.sb.from('chat_messages').select('by').eq('thread_id', t.id).eq('sys', false)).catch(() => []);
    const tg = [...new Set([...ps.map(x => x.by).filter(x => x && x !== S.user.id).map(u => 'user:' + u), ...(ctx?.to || [])])];
    if (tg.length) await notify(tg, `💬 ${t.title || ''} — ${myName()}: ${(body || '📎').slice(0, 90)}`, { project_no: t.project_no, kind: 'chat', ref: t.ref_type + '|' + t.ref_id });
    await chatLoad(true);
  } catch (e) { fail(e); }
  b.disabled = false;
}
async function chatLock() {
  const t = CHAT.t; if (!isCEO() || !t) return;
  let reason = null; if (!t.locked) { reason = await prompt2(L('سبب إيقاف المحادثة (سطر واحد)', 'Reason for stopping the chat (one line)'), ''); if (reason === null) return; }
  const patch = t.locked ? { locked: false, lock_reason: null, locked_by_name: null, locked_at: null } : { locked: true, lock_reason: reason || null, locked_by_name: myName(), locked_at: new Date().toISOString() };
  const { data, error } = await S.sb.from('chat_threads').update(patch).eq('id', t.id).select().single(); if (error) return fail(error);
  await S.sb.from('chat_messages').insert({ thread_id: t.id, sys: true, by: S.user.id, by_name: myName(), body: t.locked ? '🔓 ' + L('المدير فتح المحادثة تاني', 'The CEO reopened the chat') : '🔒 ' + L('المدير أوقف المحادثة', 'The CEO stopped the chat') + (reason ? ' — ' + reason : '') });
  CHAT.t = data; chatLockUI(); chatLoad(true);
}
async function pageChats(pno, el) {
  const host = el || $('#page');
  const ts = await fetchAll(() => { let x = S.sb.from('chat_threads').select('*').order('id', { ascending: false }); if (pno) x = x.eq('project_no', pno); return x; }).catch(() => []);
  const ids = ts.map(t => t.id);
  const [un, ms] = await Promise.all([chatUnread(ids), ids.length ? fetchAll(() => S.sb.from('chat_messages').select('id,thread_id,created_at,by,by_name,body').in('thread_id', ids).order('id', { ascending: false })).catch(() => []) : []]);
  const lastOf = {}; ms.forEach(m => { if (!lastOf[m.thread_id]) lastOf[m.thread_id] = m; });
  const mine = new Set(ms.filter(m => m.by === S.user?.id).map(m => m.thread_id));
  let rows = ts.filter(t => lastOf[t.id]).map(t => ({ ...t, lm: lastOf[t.id], un: un[t.id] || 0 }));
  if (!isCEO() && !pno) rows = rows.filter(r => mine.has(r.id) || r.un);
  rows.sort((a, b) => (b.un > 0) - (a.un > 0) || b.lm.id - a.lm.id);
  host.innerHTML = `${el ? '' : `<div class="page-head"><h1>💬 ${L('المحادثات', 'Chats')}</h1></div><p class="muted">${L('كل طلب أو أوردر فيه زرار 💬 — المحادثات اللي شاركت فيها أو جالك فيها رسايل بتظهر هنا', 'Every order or request has a 💬 button — chats you took part in or got messages on show here')}</p>`}<div class="ch-g"></div>`;
  grid($('.ch-g', host), { rows, footer: false, onRow: r => openChat({ type: r.ref_type, id: r.ref_id, title: r.title, pno: r.project_no }), cols: [
    { key: 'title', label: L('الموضوع', 'Subject'), f: r => `${r.un ? `<span class="pill out">${r.un}</span> ` : ''}<b>${esc(r.title || r.ref_type)}</b>${r.locked ? ' 🔒' : ''}` },
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no || '')}</span>` },
    { key: 'lm', label: L('آخر رسالة', 'Last message'), f: r => `${esc(r.lm.by_name || '')}: ${esc(String(r.lm.body || '📎').slice(0, 70))}` },
    { key: 'at', label: L('الوقت', 'Time'), f: r => `<span class="num">${esc(dtL(r.lm.created_at))}</span>` }] });
  if (!rows.length) $('.ch-g', host).innerHTML = `<div class="empty">${L('مفيش محادثات لسه', 'No chats yet')}</div>`;
}
addProjTab('chats', () => '💬 ' + L('المحادثات', 'Chats'), (el, code) => pageChats(code, el));
// the 💬 button on each kind of order / request
{ const wrap = (name, info) => { const base = window[name]; if (typeof base !== 'function') return;
    window[name] = async function (...a) { const r = await base.apply(this, a); try { const x = await info(...a); if (x) await addChat(x.type, x.id, x.title, x.pno, x.to); } catch (e) { console.warn(e); } return r; }; };
  const one = async (tbl, id, cols) => (await S.sb.from(tbl).select(cols).eq('id', id).maybeSingle()).data || {};
  wrap('openTrip', async id => { const t = await one('transport_requests', id, 'tr_no,project_no'); return { type: 'trip', id, title: `🚚 ${t.tr_no || '#' + id}`, pno: t.project_no }; });
  wrap('openPR', async id => { const t = await one('purchase_requests', id, 'pr_no,project_no'); return { type: 'pr', id, title: `🛒 PR ${t.pr_no || '#' + id}`, pno: t.project_no, to: ['procurement'] }; });
  wrap('openPo', async id => { const t = await one('purchase_orders', id, '*'); return { type: 'po', id, title: `📄 PO ${t.po_no || '#' + id}`, pno: t.project_no || null, to: ['procurement'] }; });
  wrap('openJob', async (j, stage) => ({ type: 'job', id: j.id, title: `${stage === 'design' ? '📐' : '🧩'} ${L(STAGES[stage].ar, STAGES[stage].en)} — ${j.project_no} P${j.phase || 1} Rev${revS(j.rev)}`, pno: j.project_no, to: ['dept:' + stage] }));
  wrap('openInvReq', async r => ({ type: 'invreq', id: r.id, title: `🧾 ${L('طلب فاتورة', 'Invoice request')} — ${r.project_no} ${r.milestone || ''}`, pno: r.project_no, to: ['accountant'] }));
  wrap('openPayroll', async id => { const t = await one('payrolls', id, 'month'); return { type: 'payroll', id, title: `💵 ${L('مسير الرواتب', 'Payroll')} ${t.month || ''}`, to: ['hr', 'accountant', 'ceo'] }; });
  wrap('openPaySheet', async id => { const t = await one('payment_sheets', id, 'ps_no'); return { type: 'paysheet', id, title: `💳 ${t.ps_no || 'PS #' + id}`, to: ['accountant', 'ceo'] }; });
  wrap('openDues', async id => { const t = await one('labour_dues', id, 'ld_no,project_no'); return { type: 'dues', id, title: `💵 ${t.ld_no || 'LD #' + id}`, pno: t.project_no, to: ['hr', 'installation', 'accountant'] }; });
}

// ======================================================================
//  Note 1 — missing material: installation → PM (re-fab / expedite) → production → normal shipping
// ======================================================================
const MR_CLS = { not_shipped: [L('ما اتشحنش', 'Not shipped'), 'ret'], shipped_missing: [L('اتشحن ومش واصل', 'Shipped but missing'), 'out'], lost_site: [L('ضاع في الموقع', 'Lost on site'), 'out'] };
const mrCls = i => (i.location === 'site' || i.received === 'yes') ? 'lost_site' : (i.dn_id || i.location === 'transit' || i.received === 'missing') ? 'shipped_missing' : 'not_shipped';
const MR_ST = { pm: [L('عند مدير المشروع', 'With the PM'), 'ret'], production: [L('في الإنتاج', 'In production'), 'in'], done: [L('اتقفل', 'Closed'), 'gray'], cancelled: [L('ملغي', 'Cancelled'), 'out'] };
const MR_ACT = { refab: L('🔁 إعادة تصنيع (Re-fab)', '🔁 Re-fabricate'), expedite: L('⚡ استعجال (عاجل)', '⚡ Expedite (urgent)') };
async function pageMissing() {
  const rs = await fetchAll(() => S.sb.from('missing_requests').select('*').order('id', { ascending: false })).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>🧩 ${L('طلبات المواد الناقصة', 'Missing material requests')}</h1><div class="grow"></div>${instMgr() ? `<button class="btn green" id="mr-new">+ ${L('طلب مواد ناقصة', 'New request')}</button>` : ''}</div>
    <p class="muted">${L('مدير التركيبات بيختار القطع الناقصة والبرنامج بيصنّفها لوحده. مدير المشروع بيحوّل كل قطعة للإنتاج: إعادة تصنيع (نسخة جديدة Re-fab بتعدي على كل المراحل) أو استعجال (عاجل وأول الليستة)، وبعدها بتمشي في الشحن العادي.', 'The installation manager picks the missing pieces and the system classifies them. The PM sends each piece to production as re-fabricate (a new Re-fab copy through every stage) or expedite (urgent, top of the list); then it ships as usual.')}</p><div id="mr-g"></div>`;
  grid($('#mr-g'), { rows: rs, footer: false, onRow: r => openMissing(r.id), cols: [{ key: 'mr_no', label: L('الرقم', 'No.'), f: r => `<b class="ltr">${esc(r.mr_no || '#' + r.id)}</b>` },
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span> ${esc(pname(r.project_no))}` }, { key: 'n', label: L('قطع', 'Pieces'), num: true, v: r => (r.lines || []).length },
    { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${MR_ST[r.status]?.[1] || 'gray'}">${esc(MR_ST[r.status]?.[0] || r.status)}</span>` }, { key: 'requested_by_name', label: L('طلبه', 'By') },
    { key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 10))}</span>` }] });
  if ($('#mr-new')) $('#mr-new').onclick = () => newMissing();
}
async function newMissing() {
  const codes = await instOrderProjects();
  const m = modal({ wide: true, title: '🧩 ' + L('طلب مواد ناقصة', 'Missing material request'), body: `<div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')}</label><select id="mn-p"><option value=""></option>${codes.map(c => `<option value="${esc(c)}">${esc(c)} — ${esc(pname(c))}</option>`).join('')}</select></div>
      <div class="field span2"><label>${L('بحث بالمارك', 'Search mark')}</label><input id="mn-q" type="search"></div></div><div id="mn-l" class="tbl-wrap" style="max-height:340px"></div>
      <div class="field"><label>${L('ملاحظات', 'Notes')}</label><input id="mn-n"></div>`, foot: `<button class="btn green" id="mn-ok">📤 ${L('إرسال لمدير المشروع', 'Send to the PM')}</button>` });
  let items = [];
  $('#mn-p', m.el).onchange = async () => { const p = $('#mn-p', m.el).value; if (!p) return;
    items = await fetchAll(() => S.sb.from('fab_items').select('id,mark,piece_no,kind,profile,weight_kg,qty,location,received,dn_id,ready_ship,rev_flag').eq('project_no', p).eq('approved', true).in('kind', ['assembly', 'bolt']).order('mark').order('piece_no')).catch(() => []);
    $('#mn-l', m.el).innerHTML = items.length ? `<table class="grid"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الوزن', 'Weight')}</th><th>${L('مكانها في السيستم', 'Where the system has it')}</th><th>${L('التصنيف', 'Class')}</th></tr></thead><tbody>
      ${items.map(i => { const c = mrCls(i); return `<tr data-m="${esc(String(i.mark || '').toLowerCase())}"><td><input type="checkbox" data-mi="${i.id}"></td><td class="ltr"><b>${esc(i.mark)}</b>${i.kind === 'assembly' ? '-' + (i.piece_no || 1) : ` ×${fmt(i.qty)}`}</td><td class="ltr">${esc(i.profile || '')}</td>
        <td class="num">${fmt(i.weight_kg, 1)}</td><td>${esc({ factory: L('المصنع', 'Factory'), store: L('المخزن', 'Store'), transit: L('في الطريق', 'In transit'), site: L('الموقع', 'Site') }[i.location] || i.location || '')}${i.received && i.received !== 'no' ? ' / ' + esc(i.received) : ''}</td>
        <td><span class="pill ${MR_CLS[c][1]}">${MR_CLS[c][0]}</span></td></tr>`; }).join('')}</tbody></table>` : `<div class="empty">${L('مفيش قطع معتمدة للمشروع ده', 'No approved pieces for this project')}</div>`; };
  $('#mn-q', m.el).oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('tr[data-m]', m.el).forEach(tr => { tr.style.display = !q || tr.dataset.m.includes(q) ? '' : 'none'; }); };
  $('#mn-ok', m.el).onclick = async () => { const p = $('#mn-p', m.el).value, ids = $$('[data-mi]:checked', m.el).map(x => Number(x.dataset.mi));
    if (!p || !ids.length) return toast(L('اختار المشروع والقطع الناقصة', 'Pick the project and the missing pieces'), true);
    const lines = items.filter(i => ids.includes(i.id)).map(i => ({ item_id: i.id, mark: i.mark, piece_no: i.piece_no, kind: i.kind, cls: mrCls(i), action: null }));
    try { const mr_no = await seqNo('missing_requests', 'MR');
      const { data, error } = await S.sb.from('missing_requests').insert({ mr_no, project_no: p, lines, note: $('#mn-n', m.el).value.trim() || null, requested_by_name: myName() }).select().single(); if (error) throw error;
      await notify(['pm', 'ceo'], `🧩 ${mr_no} — ${p} ${pname(p)}: ${lines.length} ${L('قطعة ناقصة في الموقع — حدد هتتعمل إزاي', 'missing pieces on site — decide how')}`, { project_no: p, kind: 'missing', ref: data.id });
      m.close(); toast(L('اتبعت لمدير المشروع ✔', 'Sent to the PM ✔')); refreshInbox(); go(S.page); } catch (e) { fail(e); } };
}
async function openMissing(id) {
  const { data: r } = await S.sb.from('missing_requests').select('*').eq('id', id).single(); if (!r) return;
  const pm = pmRole() && r.status === 'pm';
  const m = modal({ wide: true, title: `🧩 ${r.mr_no || ''} — ${r.project_no} ${pname(r.project_no)}`, body: `<p class="muted">${L('طلبه', 'By')}: ${esc(r.requested_by_name || '')} — ${esc(dtL(r.created_at))}${r.note ? ' — ' + esc(r.note) : ''}</p>
    <table class="grid"><thead><tr><th>Mark</th><th>${L('التصنيف', 'Class')}</th><th>${L('الإجراء', 'Action')}</th></tr></thead><tbody>
    ${(r.lines || []).map((l, i) => `<tr><td class="ltr"><b>${esc(l.mark)}</b>${l.kind === 'bolt' ? '' : '-' + (l.piece_no || 1)}</td><td><span class="pill ${MR_CLS[l.cls]?.[1] || 'gray'}">${MR_CLS[l.cls]?.[0] || ''}</span></td>
      <td>${pm ? `<select data-ac="${i}"><option value="refab" ${l.cls !== 'not_shipped' ? 'selected' : ''}>${MR_ACT.refab}</option><option value="expedite" ${l.cls === 'not_shipped' ? 'selected' : ''}>${MR_ACT.expedite}</option></select>` : esc(MR_ACT[l.action] || '—')}</td></tr>`).join('')}</tbody></table>
    ${r.pm_by_name ? `<p class="muted">${L('قرار مدير المشروع', 'PM decision')}: ${esc(r.pm_by_name)} — ${esc(dtL(r.pm_at))}</p>` : ''}`,
    foot: `${pm ? `<button class="btn green" id="mo-ok">📤 ${L('ابعت للإنتاج', 'Send to production')}</button>` : ''}${pmRole() && r.status === 'production' ? `<button class="btn ghost" id="mo-done">✔ ${L('اقفل الطلب', 'Close the request')}</button>` : ''}` });
  addChat('missing', r.id, `🧩 ${r.mr_no || ''}`, r.project_no, ['dept:installation', 'installation']);
  if ($('#mo-done', m.el)) $('#mo-done', m.el).onclick = async () => { await S.sb.from('missing_requests').update({ status: 'done' }).eq('id', id); m.close(); go(S.page); };
  if (!pm) return;
  $('#mo-ok', m.el).onclick = async () => { const b = $('#mo-ok', m.el); b.disabled = true;
    try { const lines = r.lines.map((l, i) => ({ ...l, action: $(`[data-ac="${i}"]`, m.el).value }));
      const src = await fetchAll(() => S.sb.from('fab_items').select('*').in('id', lines.map(l => l.item_id)));
      for (const l of lines) { const it = src.find(x => x.id === l.item_id); if (!it) continue;
        if (l.action === 'expedite') { const { error } = await S.sb.from('fab_items').update({ urgent: true, rev_flag: 'URGENT ⚡' }).eq('id', it.id); if (error) throw error; continue; }
        const sib = await fetchAll(() => S.sb.from('fab_items').select('piece_no').eq('project_no', it.project_no).eq('mark', it.mark).eq('kind', it.kind));
        const c = { ...it }; ['id', 'created_at', 'updated_at'].forEach(k => delete c[k]);
        Object.keys(c).forEach(k => { if (/^st_/.test(k)) c[k] = /_at$/.test(k) ? null : 'no'; });
        Object.assign(c, { piece_no: it.kind === 'assembly' ? Math.max(0, ...sib.map(x => nz(x.piece_no))) + 1 : it.piece_no, refab_of: it.id, urgent: true, rev_flag: 'RE-FAB', cut: false, cut_at: null,
          ready_ship: false, ready_at: null, location: 'factory', dn_id: null, received: 'no', man_hours: 0 });
        const { data: nw, error } = await S.sb.from('fab_items').insert(c).select('id').single(); if (error) throw error; l.new_item_id = nw.id; }
      const { error } = await S.sb.from('missing_requests').update({ lines, status: 'production', pm_by_name: myName(), pm_at: new Date().toISOString() }).eq('id', id); if (error) throw error;
      const rf = lines.filter(l => l.action === 'refab').length, ex = lines.length - rf;
      await notify(['fabrication', 'dept:fabrication'], `🧩 ${r.mr_no} — ${r.project_no}: ${rf ? rf + ' ' + L('قطعة إعادة تصنيع (RE-FAB)', 're-fab pieces') : ''}${rf && ex ? ' + ' : ''}${ex ? ex + ' ' + L('قطعة عاجلة', 'urgent pieces') : ''} — ${L('أول الليستة', 'top of the list')}`, { project_no: r.project_no, kind: 'fab' });
      if (r.requested_by) await notify('user:' + r.requested_by, `🧩 ${r.mr_no}: ${L('مدير المشروع حوّل القطع الناقصة للإنتاج', 'the PM sent the missing pieces to production')}`, { project_no: r.project_no, kind: 'missing_i', ref: id });
      m.close(); toast(L('اتبعت للإنتاج ✔', 'Sent to production ✔')); refreshInbox(); go(S.page);
    } catch (e) { fail(e); b.disabled = false; } };
}

// ======================================================================
//  Notes 1 + 11 + 2 in the fabrication project view: urgent / re-fab pieces first, a bolts tab, the chat
// ======================================================================
{ const base = fabProject; fabProject = async function (pno, el, kind = 'assembly') {
    await base(pno, el, kind === 'bolt' ? 'files' : kind);
    try { const tabs = $('.tabs', el);
      if (tabs && !$('[data-k="bolt"]', tabs)) { const { count } = await S.sb.from('fab_items').select('id', { count: 'exact', head: true }).eq('project_no', pno).eq('kind', 'bolt').eq('approved', true);
        tabs.insertAdjacentHTML('beforeend', `<a data-k="bolt">🔩 ${L('البولتس', 'Bolts')} (${count || 0})</a>`); $('[data-k="bolt"]', tabs).onclick = () => fabProject(pno, el, 'bolt'); }
      if (kind === 'bolt') { $$('.tabs a', el).forEach(a => a.classList.toggle('active', a.dataset.k === 'bolt')); await fabBolts(pno, $('#fw-b', el), () => fabProject(pno, el, 'bolt')); }
      const tb = $('table.fab-t tbody', el); if (tb) $$('tr', tb).filter(tr => /URGENT|RE-FAB/.test(tr.textContent)).reverse().forEach(tr => { tr.classList.add('urgent-row'); tb.prepend(tr); });
      chatInline(el, 'fab', pno, `${L('محادثة التصنيع', 'Fabrication chat')} — ${pno}`, pno, ['dept:fabrication']);
    } catch (e) { console.warn(e); } }; }
async function fabBolts(pno, B, again) {
  const [items, prs] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'bolt').eq('approved', true).order('mark')).catch(() => []),
    fetchAll(() => S.sb.from('purchase_requests').select('id,pr_no,status,created_at').eq('project_no', pno).eq('category', 'fasteners').order('id', { ascending: false })).catch(() => [])]);
  const ed = isProd();
  B.innerHTML = `${prs.length ? `<div class="po-docs">🛒 ${L('طلبات شراء المسامير', 'Fastener PRs')}: ${prs.map(p => `<span class="link" data-pr="${p.id}">${esc(p.pr_no || '#' + p.id)} — ${esc(PR_ST[p.status] || p.status)}</span>`).join(' ')}</div>` : `<div class="msg wait">${L('لسه مفيش طلب شراء للمسامير — الديتيلر بيعمله من Bolt List', 'No fastener PR yet — the detailer raises it from the Bolt List')}</div>`}
    ${ed ? `<div class="bulk"><label class="chk"><input type="checkbox" id="fb-all"> ${L('تحديد الكل', 'Select all')}</label><div class="grow"></div><button class="btn green sm" id="fb-ship">🚚 ${L('جاهز للشحن مع القطع', 'Ready to ship with the pieces')}</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>${L('البند', 'Item')}</th><th>${L('الوصف', 'Description')}</th><th>${L('العدد', 'Qty')}</th><th>${L('الحالة', 'Status')}</th></tr></thead><tbody>
    ${items.map(i => `<tr><td>${ed && !i.ready_ship ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b></td><td class="ltr">${esc(i.description || '')}</td><td class="num">${fmt(i.qty)}</td>
      <td>${i.location === 'site' ? `<span class="pill in">🏗 ${L('في الموقع', 'On site')}</span>` : i.location === 'transit' ? `<span class="pill ret">🚚 ${L('في الطريق', 'In transit')}</span>` : i.ready_ship ? `<span class="pill in">${L('جاهز للشحن', 'Ready to ship')}</span>` : `<span class="muted">${L('في المصنع', 'At the factory')}</span>`}</td></tr>`).join('') || `<tr><td colspan="5" class="empty">${L('مفيش بولتس في الأسمبلي ليست المعتمدة', 'No bolts in the approved assembly list')}</td></tr>`}</tbody></table></div>`;
  $$('[data-pr]', B).forEach(a => a.onclick = () => openPR(Number(a.dataset.pr)));
  if (!ed) return;
  const all = $('#fb-all', B); if (all) all.onchange = () => $$('input[data-id]', B).forEach(x => { x.checked = all.checked; });
  $('#fb-ship', B).onclick = async () => { const ids = $$('input[data-id]:checked', B).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد البولتس الجاهزة', 'Select the bolts'), true);
    const { error } = await S.sb.from('fab_items').update({ ready_ship: true, ready_at: new Date().toISOString(), location: 'store' }).in('id', ids); if (error) return fail(error);
    toast(L('البولتس جاهزة — هتظهر في طلب الشحن وفي الدليفري نوت ✔', 'Bolts ready — they show in the shipping request and on the DN ✔')); again(); };
}
// the installation view also gets its chat
{ const base = instProject; instProject = async function (pno, el, tab) { await base(pno, el, tab); try { chatInline(el, 'inst', pno, `${L('محادثة التركيب', 'Installation chat')} — ${pno}`, pno, ['dept:installation']); } catch (e) { /* */ } }; }

// ======================================================================
//  Note 11 — Bolt List in the detailing upload → fasteners PR (procurement → PO → store receipt)
// ======================================================================
{ const base = openJob; openJob = async function (j, stage) { await base(j, stage); if (stage !== 'detailing') return;
    try { const bolts = await fetchAll(() => S.sb.from('fab_items').select('mark,description,qty').eq('job_id', j.id).eq('kind', 'bolt')).catch(() => []);
      const body = lastModal().body; if (!body) return;
      const rows = bolts.map(b => boltToFast(`${b.mark} ${b.description || ''}`.trim(), nz(b.qty)));
      const nuts = rows.filter(r => /Nut/.test(r.cat)).reduce((a, r) => a + nz(r.qty), 0), wash = rows.filter(r => /Washer/.test(r.cat)).reduce((a, r) => a + nz(r.qty), 0);
      body.insertAdjacentHTML('beforeend', `<h3 class="sec">🔩 Bolt List</h3>${bolts.length ? `<div class="tbl-wrap" style="max-height:240px"><table class="grid"><thead><tr><th>${L('النوع', 'Type')}</th><th>Size</th><th>${L('الطول', 'Length')}</th><th>Grade</th><th>${L('العدد', 'Qty')}</th><th>${L('من الإكسل', 'From the Excel')}</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td>${esc(r.cat)}</td><td class="ltr">${esc(r.size ? 'M' + String(r.size).replace(/^M/i, '') : '')}</td><td class="num">${esc(r.flen || '')}</td><td class="ltr">${esc(r.grade || '')}</td><td class="num">${fmt(r.qty)}</td><td class="ltr muted">${esc(r.note || '')}</td></tr>`).join('')}</tbody></table></div>
        <p class="muted">${L('الصواميل', 'Nuts')}: <b>${fmt(nuts)}</b> — ${L('الوردات', 'Washers')}: <b>${fmt(wash)}</b></p>${['released', 'sent', 'approved'].includes(j.status) && (j.assignee === S.user.id || isHead('detailing')) ? `<button class="btn green" id="oj-bpr">🛒 ${L('طلب شراء البولتس (جاهز من البولت ليست)', 'Bolts purchase request (ready from the bolt list)')}</button>` : `<div class="muted">🔒 ${L('طلب شراء البولتس بيتفتح بعد موافقة مدير قسم الديتيلنج (Release).', 'The bolts purchase request opens after the detailing manager approves (Release).')}</div>`}`
        : `<div class="muted">${L('ارفع البولت ليست (إكسل تكلا) في خانة Bolt List — مطلوبة قبل التسليم.', 'Upload the Tekla Bolt List (Excel) in the Bolt List box — required before submitting.')}</div>`}`);
      const b = $('#oj-bpr', lastModal().bg); if (b) b.onclick = () => prForm({ category: 'fasteners', dept: 'detailing', project_no: j.project_no, note: `Bolt list — ${j.project_no} Phase ${j.phase || 1} Rev${revS(j.rev)}`, after: () => { b.disabled = true; b.textContent = '✔ ' + L('اتبعت للمشتريات', 'Sent to procurement'); } }, rows);
    } catch (e) { console.warn(e); } }; }

// ======================================================================
//  Notes 3 + 4 — one bank account with a running balance; collections recorded by sales
// ======================================================================
async function bankBal() { const { data, error } = await S.sb.rpc('bank_balance'); if (error) throw error; return (data || [])[0] || {}; }
async function pageBank() {
  const ed = hasRole('accountant'); let b = {}; try { b = await bankBal(); } catch (e) { fail(e); }
  const from = b.opening_date;
  const [mv, jr, py, adj] = from ? await Promise.all([fetchAll(() => S.sb.from('acc_moves').select('id,name,move_type,move_date,amount_total,ref,project_no,journal_id,created_at').in('move_type', ['in_payment', 'out_payment']).eq('state', 'posted').gte('move_date', from).order('move_date')).catch(() => []),
    fetchAll(() => S.sb.from('acc_journals').select('id,type')).catch(() => []), fetchAll(() => S.sb.from('payrolls').select('month,total,paid_at,paid_by_name').eq('status', 'paid')).catch(() => []),
    fetchAll(() => S.sb.from('bank_adjustments').select('*').order('id')).catch(() => [])]) : [[], [], [], await fetchAll(() => S.sb.from('bank_adjustments').select('*').order('id')).catch(() => [])];
  const jt = Object.fromEntries(jr.map(j => [j.id, j.type])), op = adj.filter(a => a.kind === 'opening').pop();
  let rows = [];
  if (op) { rows.push({ d: op.adj_date, t: '🏦 ' + L('رصيد افتتاحي', 'Opening balance'), a: nz(op.amount), by: op.by_name, k: 0 });
    mv.filter(m => !m.journal_id || (jt[m.journal_id] || 'bank') === 'bank').forEach(m => rows.push({ d: m.move_date, t: `${m.move_type === 'in_payment' ? '⬇ ' + L('تحصيل', 'Collection') : '⬆ ' + L('صرف', 'Payment')} ${m.name || ''} ${m.ref || ''}`, a: m.move_type === 'in_payment' ? nz(m.amount_total) : -nz(m.amount_total), p: m.project_no, k: 1 }));
    py.filter(p => p.paid_at && p.paid_at.slice(0, 10) >= op.adj_date).forEach(p => rows.push({ d: p.paid_at.slice(0, 10), t: `💵 ${L('رواتب', 'Payroll')} ${p.month}`, a: -nz(p.total), by: p.paid_by_name, k: 1 }));
    adj.filter(a => a.kind === 'adjust' && (a.adj_date > op.adj_date || (a.adj_date === op.adj_date && a.id > op.id))).forEach(a => rows.push({ d: a.adj_date, t: `⚖ ${L('تسوية', 'Adjustment')}: ${a.reason}`, a: nz(a.amount), by: a.by_name, k: 1 })); }
  rows.sort((x, y) => x.k - y.k || (x.d > y.d ? 1 : x.d < y.d ? -1 : 0)); let run = 0; rows.forEach(r => { run += r.a; r.bal = run; }); rows.reverse();
  $('#page').innerHTML = `<div class="page-head"><h1>🏦 ${L('رصيد البنك', 'Bank balance')}</h1><div class="grow"></div>${ed ? `<button class="btn ghost" id="bk-op">${L('رصيد افتتاحي', 'Opening balance')}</button><button class="btn green" id="bk-adj">⚖ ${L('تسوية مع كشف البنك', 'Reconcile with the statement')}</button>` : ''}</div>
    <p class="muted">${L('حساب بنكي واحد. الرصيد = الافتتاحي + التحصيلات − المدفوعات (البيمنت شيت والرواتب) ± التسويات — بيتحسب أوتوماتيك.', 'One bank account. Balance = opening + collections − payments (payment sheets and payroll) ± adjustments — automatic.')}</p>
    ${b.balance == null ? `<div class="msg wait">${L('لسه مفيش رصيد افتتاحي — المحاسب يسجّله الأول', 'No opening balance yet — accounts records it first')}</div>` : `<div class="kpis">${kpi(money(b.balance), L('الرصيد المتاح', 'Available balance'), nz(b.balance) < 0 ? 'hot' : '')}${kpi(esc(dtL(b.last_at)), L('آخر تحديث', 'Last update'))}${kpi(money(b.opening), L('الافتتاحي', 'Opening') + ' ' + esc(b.opening_date || ''))}</div>
      ${daysOld(b.last_at) > 2 ? `<div class="msg wait">⏰ ${L('الرصيد ما اتحدّثش من أكتر من يومين — راجعه مع كشف البنك', 'The balance has not been updated for more than 2 days — check it against the bank statement')}</div>` : ''}`}<div id="bk-g"></div>`;
  grid($('#bk-g'), { rows, footer: false, cols: [{ key: 'd', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(r.d)}</span>` }, { key: 't', label: L('البيان', 'Description'), f: r => esc(r.t) + (r.p ? ` <span class="ltr muted">${esc(r.p)}</span>` : '') },
    { key: 'a', label: L('المبلغ', 'Amount'), f: r => `<span class="num ${r.a < 0 ? 'neg' : ''}">${money(r.a)}</span>` }, { key: 'bal', label: L('الرصيد', 'Balance'), f: r => `<b class="num">${money(r.bal)}</b>` }, { key: 'by', label: L('بواسطة', 'By') }] });
  const form = (kind) => { const m = modal({ title: kind === 'opening' ? L('الرصيد الافتتاحي', 'Opening balance') : L('تسوية مع كشف البنك', 'Reconcile with the bank statement'), body: `<div class="form-grid">
      <div class="field"><label>${kind === 'opening' ? L('الرصيد في البنك', 'Balance in the bank') : L('مبلغ التسوية (+ زيادة / − نقص)', 'Adjustment (+ / −)')}</label><input type="number" step="0.01" id="ba-a"></div>
      <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="ba-d" value="${today()}"></div>
      ${kind === 'adjust' ? `<div class="field span2"><label>${L('السبب *', 'Reason *')}</label><input id="ba-r" placeholder="${L('مثلاً: عمولة بنك، فرق كشف', 'e.g. bank fee, statement difference')}"></div>` : ''}</div>
      ${kind === 'adjust' && b.balance != null ? `<p class="muted">${L('الرصيد في السيستم', 'Balance in the system')}: <b class="num">${money(b.balance)}</b></p>` : ''}`, foot: `<button class="btn green" id="ba-ok">${L('حفظ', 'Save')}</button>` });
    $('#ba-ok', m.el).onclick = async () => { const a = Number($('#ba-a', m.el).value), d = $('#ba-d', m.el).value, r = kind === 'adjust' ? $('#ba-r', m.el).value.trim() : L('رصيد افتتاحي', 'Opening balance');
      if (!isFinite(a) || $('#ba-a', m.el).value === '' || !d || !r) return toast(L('كمّل البيانات', 'Complete the form'), true);
      const { error } = await S.sb.from('bank_adjustments').insert({ kind, amount: a, adj_date: d, reason: r, by_name: myName() }); if (error) return fail(error); m.close(); toast(L('اتسجل ✔', 'Saved ✔')); pageBank(); }; };
  if ($('#bk-op')) $('#bk-op').onclick = () => form('opening');
  if ($('#bk-adj')) $('#bk-adj').onclick = () => form('adjust');
}
// payment sheet approval: available balance vs requested / approved (live) / remainder
{ const base = openPaySheet; openPaySheet = async function (id) { await base(id); try { await psBankPanel(id); } catch (e) { console.warn(e); } }; }
async function psBankPanel(id) {
  const box = lastModal().bg, tb = box && $('.ps-t', box); if (!tb) return;
  const { data: sh } = await S.sb.from('payment_sheets').select('status').eq('id', id).single(); if (!['submitted', 'approved', 'partial'].includes(sh?.status)) return;
  const [b, lines] = await Promise.all([bankBal().catch(() => ({})), fetchAll(() => S.sb.from('payment_sheet_lines').select('amount,approved_amount,decision').eq('sheet_id', id).order('id'))]);
  const req = lines.reduce((a, l) => a + nz(l.amount), 0);
  (tb.closest('.tbl-wrap') || tb).insertAdjacentHTML('beforebegin', '<div class="bank-box" id="bk-box"></div>');
  const draw = () => { const aa = $$('[data-aa]', box);
    const appr = aa.length ? aa.reduce((a, x) => { const dc = $(`[data-dc="${x.dataset.aa}"]`, box); return a + (dc && dc.value === 'rejected' ? 0 : nz(x.value)); }, 0) : lines.filter(l => l.decision === 'approved').reduce((a, l) => a + nz(l.approved_amount ?? l.amount), 0);
    const bal = b.balance;
    $('#bk-box', box).innerHTML = `<div class="kpis">${kpi(bal == null ? '—' : money(bal), `🏦 ${L('الرصيد المتاح', 'Available balance')}${b.last_at ? '<br><span class="muted">' + L('آخر تحديث', 'updated') + ' ' + esc(dtL(b.last_at)) + '</span>' : ''}`)}
      ${kpi(money(req), L('إجمالي المطلوب', 'Requested'))}${kpi(money(appr), L('إجمالي المعتمد', 'Approved'), bal != null && appr > bal ? 'hot' : '')}${kpi(bal == null ? '—' : money(bal - appr), L('المتبقي بعد الصرف', 'Left after paying'), bal != null && bal - appr < 0 ? 'hot' : '')}</div>
      ${bal == null ? `<div class="msg wait">${L('رصيد البنك لسه ما اتسجلش — المحاسب يسجّله من "رصيد البنك"', 'No bank balance yet — accounts records it under "Bank balance"')}</div>` : ''}
      ${bal != null && appr > bal ? `<div class="msg err">⚠ ${L('المعتمد أكبر من الرصيد المتاح بـ', 'Approved exceeds the available balance by')} <b class="num">${money(appr - bal)}</b></div>` : ''}
      ${bal != null && daysOld(b.last_at) > 2 ? `<div class="msg wait">⏰ ${L('الرصيد ما اتحدّثش من أكتر من يومين', 'The balance was last updated more than 2 days ago')}</div>` : ''}`; };
  draw(); $$('[data-aa],[data-dc]', box).forEach(x => { x.addEventListener('input', draw); x.addEventListener('change', draw); });
}
// collections recorded by sales (or the PM / accounts) on the project
async function receiptForm(pno, after) {
  const invs = ((await S.sb.rpc('project_invoices', { p_project: pno })).data || []).filter(v => nz(v.amount_total) - nz(v.amount_paid) > 0.009);
  const m = modal({ title: `💰 ${L('تسجيل دفعة محصّلة', 'Record a collected payment')} — ${pno}`, body: `<div class="form-grid">
      <div class="field"><label>${L('المبلغ *', 'Amount *')}</label><input type="number" step="0.01" id="rc-a"></div><div class="field"><label>${L('التاريخ *', 'Date *')}</label><input type="date" id="rc-d" value="${today()}" max="${today()}"></div>
      <div class="field"><label>${L('رقم المرجع (الحوالة / الشيك)', 'Reference (transfer / cheque)')}</label><input id="rc-r"></div>
      <div class="field"><label>${L('مقابل', 'Against')}</label><select id="rc-i"><option value="">${L('بدون فاتورة (دفعة مقدمة)', 'No invoice (advance)')}</option>${invs.map(v => `<option value="${v.id}">${esc(v.name || '')} — ${L('متبقي', 'open')} ${money(nz(v.amount_total) - nz(v.amount_paid))}</option>`).join('')}</select></div>
      <div class="field span2"><label>${L('إيصال البنك / صورة تحويل العميل', 'Bank slip / client transfer image')}</label><input type="file" id="rc-f" accept="image/*,application/pdf"></div>
      <div class="field span2" id="rc-dw"><label class="chk"><input type="checkbox" id="rc-decl"> <b>${L('أقر إن الحوالة دي وصلت على مسؤوليتي', 'I confirm on my responsibility that this transfer arrived')}</b></label><div class="muted">${L('من غير مرفق لازم الإقرار — اسمك ووقت التسجيل بيتسجلوا، والدفعة بتفضل "مستنية تأكيد" لحد ما المحاسب يأكدها.', 'Without an attachment the declaration is required — your name and time are logged and the payment stays "awaiting confirmation" until accounts confirm it.')}</div></div>
      <div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="rc-n"></div></div>`, foot: `<button class="btn green" id="rc-ok">✔ ${L('تسجيل', 'Record')}</button>` });
  const tog = () => { $('#rc-dw', m.el).style.display = $('#rc-f', m.el).files.length ? 'none' : ''; }; $('#rc-f', m.el).onchange = tog; tog();
  $('#rc-ok', m.el).onclick = async () => { const a = Number($('#rc-a', m.el).value), d = $('#rc-d', m.el).value, f = $('#rc-f', m.el).files[0], decl = $('#rc-decl', m.el).checked;
    if (!(a > 0) || !d) return toast(L('اكتب المبلغ والتاريخ', 'Enter the amount and date'), true);
    if (!f && !decl) return toast(L('ارفع صورة التحويل أو علّم على الإقرار', 'Attach the slip or tick the declaration'), true);
    const b = $('#rc-ok', m.el); b.disabled = true;
    try { const file_path = f ? (await attachFiles(pno, 'accounts', [f], { kind: 'receipt' }))[0] : null, at = new Date().toISOString();
      const { data: rc, error } = await S.sb.from('sales_receipts').insert({ project_no: pno, amount: a, rdate: d, ref: $('#rc-r', m.el).value.trim() || null, inv_move_id: Number($('#rc-i', m.el).value) || null, file_path,
        self_declared: !f, declared_by_name: f ? null : myName(), declared_at: f ? null : at, confirmed: !!f, by_name: myName(), note: $('#rc-n', m.el).value.trim() || null }).select().single(); if (error) throw error;
      const { error: e2 } = await S.sb.rpc('post_receipt', { p_id: rc.id }); if (e2) throw e2;
      await notify(['pm', 'accountant', 'ceo'], `💰 ${pno} ${pname(pno)}: ${L('دفعة محصّلة', 'collected payment')} ${money(a)}${f ? '' : ' — ⚠ ' + L('بدون مرفق، بإقرار', 'no attachment, declared by') + ' ' + myName()}`, { project_no: pno, kind: 'receipt', ref: rc.id });
      m.close(); toast(L('اتسجلت ورصيد البنك زاد ✔', 'Recorded — the bank balance went up ✔')); refreshInbox(); after && after();
    } catch (e) { fail(e); b.disabled = false; } };
}
function receiptGrid(el, rows, invName, again) {
  const conf = hasRole('accountant');
  grid(el, { rows, footer: true, cols: [{ key: 'rdate', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(r.rdate)}</span>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span>` },
    { key: 'amount', label: L('المبلغ', 'Amount'), num: true, sum: true }, { key: 'ref', label: L('المرجع', 'Reference') }, { key: 'inv', label: L('مقابل', 'Against'), f: r => r.inv_move_id ? esc(invName[r.inv_move_id] || L('فاتورة', 'Invoice')) : L('دفعة مقدمة', 'Advance') },
    { key: 'by_name', label: L('سجّلها', 'By') }, { key: 'f', label: L('الإيصال', 'Slip'), f: r => r.file_path ? `<span class="link" data-rf="${r.id}">🧾</span>` : `<span class="muted" title="${esc(dtL(r.declared_at))}">✍ ${L('إقرار', 'Declared')}: ${esc(r.declared_by_name || '')}</span>` },
    { key: 'confirmed', label: L('الحالة', 'Status'), f: r => r.confirmed ? `<span class="pill in">✔ ${r.self_declared ? L('اتأكدت', 'Confirmed') + ' — ' + esc(r.confirmed_by_name || '') : L('بإيصال', 'With slip')}</span>` : `<span class="pill warn">${L('مستنية تأكيد', 'Awaiting confirmation')}</span>${conf ? ` <button class="btn green sm" data-rc="${r.id}">✔ ${L('اتأكدت', 'Confirmed')}</button>` : ''}` }] });
  $$('[data-rf]', el).forEach(a => a.onclick = () => downloadPath(rows.find(r => r.id === Number(a.dataset.rf)).file_path));
  $$('[data-rc]', el).forEach(b => b.onclick = async e => { e.stopPropagation(); const { error } = await S.sb.from('sales_receipts').update({ confirmed: true, confirmed_by_name: myName(), confirmed_at: new Date().toISOString() }).eq('id', Number(b.dataset.rc)); if (error) return fail(error); toast('✔'); again(); });
}
async function projMoney(el, pno) {
  const [{ data: pm }, rs, iv] = await Promise.all([S.sb.rpc('project_money', { p_project: pno }), fetchAll(() => S.sb.from('sales_receipts').select('*').eq('project_no', pno).order('rdate', { ascending: false })).catch(() => []), S.sb.rpc('project_invoices', { p_project: pno })]);
  const x = (pm || [])[0] || {}, invName = Object.fromEntries((iv.data || []).map(v => [v.id, v.name]));
  el.innerHTML = `<div class="kpis">${kpi(money(x.contract), L('قيمة العقد', 'Contract value'))}${kpi(money(x.invoiced), L('اتفوتر', 'Invoiced'))}${kpi(money(x.collected), L('اتحصّل', 'Collected'))}${kpi(money(nz(x.invoiced) - nz(x.collected)), L('مستحق (مفوتر ومش محصّل)', 'Outstanding (invoiced, not collected)'), nz(x.invoiced) - nz(x.collected) > 0 ? 'hot' : '')}${kpi(money(nz(x.contract) - nz(x.collected)), L('باقي من العقد', 'Left on the contract'))}</div>
    ${hasRole('sales', 'pm', 'accountant', 'dept_head') ? `<button class="btn green" id="pmo-new">💰 ${L('تسجيل دفعة محصّلة', 'Record a collected payment')}</button>` : ''}<h3 class="sec">${L('الدفعات المحصّلة', 'Collected payments')}</h3><div id="pmo-g"></div>`;
  receiptGrid($('#pmo-g', el), rs, invName, () => projMoney(el, pno));
  if ($('#pmo-new', el)) $('#pmo-new', el).onclick = () => receiptForm(pno, () => projMoney(el, pno));
}
addProjTab('money', () => '💰 ' + L('الفلوس', 'Money'), (el, code) => projMoney(el, code));
async function pageReceipts() {
  const rs = await fetchAll(() => S.sb.from('sales_receipts').select('*').order('rdate', { ascending: false })).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>💰 ${L('الدفعات المحصّلة', 'Collected payments')}</h1></div><p class="muted">${L('الدفعات اللي اتسجلت من غير إيصال بتفضل "مستنية تأكيد" لحد ما المحاسب يدوس "اتأكدت" — الرصيد بيتحدث فوراً في الحالتين.', 'Payments recorded without a slip stay "awaiting confirmation" until accounts press "Confirmed" — the balance updates immediately either way.')}</p><div id="rcp-g"></div>`;
  rs.sort((a, b) => a.confirmed - b.confirmed);
  receiptGrid($('#rcp-g'), rs, {}, pageReceipts);
}

// ======================================================================
//  Note 5 — AI reading of document images (Iqama, licence, istimara, company documents, HR forms)
// ======================================================================
const AI_DOCS = {
  '#dv-if': ['iqama', { 'dv-n': x => x.name_en || x.name_ar, 'dv-na': 'nationality', 'dv-i': 'id_no', 'dv-ie': 'expiry' }, true],
  '#dv-lf': ['licence', { 'dv-l': 'licence_no', 'dv-lt': x => x.licence_type_text || x.licence_type, 'dv-le': 'expiry', 'dv-n': x => x.name_en || x.name_ar }],
  '#fv-rf': ['istimara', { 'fv-p': 'plate', 'fv-rn': 'serial_no', 'fv-m': x => [x.make, x.model].filter(Boolean).join(' '), 'fv-y': 'year', 'fv-r': 'expiry' }],
  '#cd-f': ['company_doc', { 'cd-n': 'doc_kind', 'cd-no': 'doc_no', 'cd-is': 'issuer', 'cd-id': 'issue_date', 'cd-ed': 'expiry' }],
  '#e-f': ['iqama', { 'e-name': 'name_en', 'e-nar': 'name_ar', 'e-nat': 'nationality', 'e-iq': 'id_no', 'e-ie': 'expiry' }, true],
  '#e-lf': ['licence', { 'e-ln': 'licence_no', 'e-lt': x => x.licence_type_text || x.licence_type, 'e-le': 'expiry' }] };
async function cropFace(file, f) {
  try { const img = await createImageBitmap(file), W = img.width, H = img.height, p = 0.18;
    const x = Math.max(0, (f.x - f.w * p) * W), y = Math.max(0, (f.y - f.h * p) * H), w = Math.min(W - x, f.w * (1 + 2 * p) * W), h = Math.min(H - y, f.h * (1 + 2 * p) * H);
    if (!(w > 20 && h > 20)) return null; const c = document.createElement('canvas'), s = Math.min(1, 480 / w); c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, c.width, c.height); return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.9)); } catch (e) { return null; }
}
function aiDocWire(inp, cfg) {
  if (inp.dataset.aiw) return; inp.dataset.aiw = '1'; const [kind, map, face] = cfg;
  const st = document.createElement('div'); st.className = 'ai-st muted'; st.textContent = '✨ ' + L('ارفع صورة واضحة والبرنامج هيقرا البيانات منها', 'Upload a clear image and the data is read from it'); inp.insertAdjacentElement('afterend', st);
  inp.addEventListener('change', async () => {
    const f = [...inp.files].find(x => /pdf|image\//.test(mimeOf(x.name, x.type)) && !/^photo-/.test(x.name)); if (!f) return;
    st.textContent = '✨ ' + L('بقرا الصورة…', 'Reading the image…');
    try { const x = await aiRead(kind, [{ blob: f, name: f.name }], '');
      if (!x || x.found === false) { st.textContent = '✨ ' + L('مقدرتش أقرا الصورة — اكتب البيانات يدوي', 'Could not read it — enter the data by hand') + (x?.notes ? ` (${x.notes})` : ''); return; }
      const box = inp.closest('.modal') || document; let n = 0;
      for (const [id, k] of Object.entries(map)) { const el = $('#' + id, box); if (!el) continue; const v = typeof k === 'function' ? k(x) : x[k]; if (v == null || v === '') continue;
        if (/(^|-)(n|name|nar)$/.test(id) && el.value.trim()) continue;
        el.value = String(v); el.classList.add('ai-filled'); el.title = L('اتقرت من الصورة — راجعها', 'Read from the image — check it'); n++;
        el.dispatchEvent(new Event('input', { bubbles: true })); }
      st.innerHTML = `✨ <b>${L('اتقرت من الصورة — راجعها', 'Read from the image — check it')}</b> (${n} ${L('خانة', 'fields')})${x.expiry_hijri ? ` — ${L('الانتهاء هجري', 'Hijri expiry')} ${esc(x.expiry_hijri)}` : ''}`;
      if (face && x.face && /^image\//.test(f.type)) { const fb = await cropFace(f, x.face);
        if (fb) { const ff = new File([fb], `photo-${x.id_no || 'face'}.jpg`, { type: 'image/jpeg' }); const dt = new DataTransfer(); [...inp.files].forEach(z => dt.items.add(z)); dt.items.add(ff); inp.files = dt.files;
          st.insertAdjacentHTML('beforeend', ` <img class="ai-face" src="${URL.createObjectURL(fb)}" alt=""> <span>${L('الصورة الشخصية اتقصّت وهتترفع مع الملف', 'The face photo was cropped and is saved with the file')}</span>`); } }
    } catch (e) { st.textContent = '✨ ' + (e.message || e); } });
}
{ const scan = () => { for (const [sel, cfg] of Object.entries(AI_DOCS)) $$(sel).forEach(i => aiDocWire(i, cfg)); };
  const start = () => new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start); }

// ======================================================================
//  Notes 6 + 7 — site attendance: hours set by the PM, signature + device check + mandatory GPS, lateness / overtime, productivity
// ======================================================================
const SH_DEF = { from: '07:00', to: '17:00', grace: '07:15', ot_from: '17:00' };
const siteHours = p => Object.assign({}, SH_DEF, p?.site_hours || {});
function attCalc(sh, ti, to) {
  const a = hm(ti), b0 = hm(to); if (a == null || b0 == null) return null; let b = b0; if (b < a) b += 1440;
  const span = b - a, worked = Math.max(0, span - (span > 300 ? 60 : 0)), late = a > hm(sh.grace) ? Math.max(0, a - hm(sh.from)) : 0;
  const early = Math.max(0, hm(sh.to) - b0), ot = Math.max(0, b - hm(sh.ot_from)) / 60;
  return { hours: Math.round(worked / 6) / 10, late_min: late, early_min: b0 < a ? 0 : early, ot_hours: Math.round(ot * 10) / 10 };
}
const OT_RATE = 10;   // SAR / hour — every worker and supervisor (sites and factory)
const otRateOf = (e, role) => role === 'engineer' || e?.is_engineer ? nz(e?.basic_salary || e?.salary) / 30 / 9 : OT_RATE;
siteAttDay = async function (pno, el, day) {
  S._saD = day;
  const [team, rows, { data: P }] = await Promise.all([teamOf(pno), fetchAll(() => S.sb.from('site_attendance').select('*').eq('project_no', pno).eq('work_date', day)).catch(() => []), S.sb.from('projects').select('project_no,site_hours,site_lat,site_lng').eq('project_no', pno).maybeSingle()]);
  const sh = siteHours(P), ppl = team.filter(t => t.employee_id), rec = id => rows.find(r => String(r.employee_id) === String(id)), locked = rows.some(r => r.approved), can = await siteCan(pno);
  const sig = rows.find(r => r.sign), sub = rows.find(r => r.submitted_at);
  el.innerHTML = `<div class="card"><div class="filters"><div><label>${L('اليوم', 'Day')}</label><input type="date" id="sa-d" value="${day}" max="${today()}"></div>
      <div class="sh-box">⏰ ${L('مواعيد الموقع', 'Site hours')}: <b class="num">${esc(sh.from)}–${esc(sh.to)}</b> — ${L('سماحية لحد', 'grace until')} <b class="num">${esc(sh.grace)}</b> — ${L('أوفر تايم من', 'overtime from')} <b class="num">${esc(sh.ot_from)}</b> <span class="muted">(${L('9 ساعات شغل + ساعة راحة مش محسوبة', '9 working hours + a 1-hour unpaid break')})</span></div>
      <div class="grow"></div>${locked ? `<span class="pill in">✔ ${L('معتمد من مدير التركيبات', 'Approved by the installation manager')}</span>` : rows.length ? `<span class="pill ret">${L('مستني اعتماد مدير التركيبات', 'Waiting for the manager')}</span>` : ''}</div>
    ${sub ? `<div class="muted">✍ ${esc(sub.recorded_by_name || '')} — ${L('اتبعت', 'submitted')} ${esc(dtL(sub.submitted_at))} — ${esc(VERIF[sub.verified] || '')}${sub.gps_lat != null ? ` — 📍 <a target="_blank" rel="noopener" href="https://maps.google.com/?q=${sub.gps_lat},${sub.gps_lng}">${L('الموقع', 'location')}</a>${sub.dist_m != null ? ` (${fmt(sub.dist_m)} m ${L('من الموقع', 'from the site')})` : ''}` : ''}</div>` : ''}
    ${!ppl.length ? `<div class="empty">${L('مفيش فريق متعيّن للمشروع ده — مدير التركيبات يعيّنه من "فريق المواقع"', 'No team assigned yet')}</div>` : `
    <div class="bulk"><label class="chk"><input type="checkbox" id="sa-all"> ${L('الكل حاضر', 'All present')}</label><span>${L('من', 'In')}</span><input type="time" id="sa-in0" value="${esc(sh.from)}"><span>${L('لـ', 'Out')}</span><input type="time" id="sa-out0" value="${esc(sh.to)}"><button class="btn ghost sm" id="sa-apply">${L('طبّق على المحدد', 'Apply to ticked')}</button></div>
    <div class="tbl-wrap"><table class="grid att-t"><thead><tr><th>${L('حاضر', 'Present')}</th><th>${L('الاسم', 'Name')}</th><th>${L('الوظيفة', 'Role')}</th><th>${L('حضور', 'In')}</th><th>${L('انصراف', 'Out')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('تأخير / خروج بدري', 'Late / early')}</th><th>${L('أوفر تايم', 'Overtime')}</th><th>${L('ملاحظات', 'Notes')}</th></tr></thead><tbody>
    ${ppl.map(t => { const r = rec(t.employee_id); return `<tr data-e="${t.employee_id}" data-role="${t.role}" class="${r?.unpaid ? 'unpaid-row' : ''}"><td><input type="checkbox" data-p ${r ? (r.present ? 'checked' : '') : ''}></td><td>${esc(t.name)}${r?.unpaid ? ` <span class="pill out" title="${esc(r.unpaid_reason || '')}">🔴 ${L('بدون أجر', 'Unpaid')}</span>` : ''}${r?.override_by_name ? ` <span class="pill gray" title="${esc(r.override_reason || '')}">${L('اتلغى البدون أجر', 'Unpaid overridden')}</span>` : ''}</td><td>${esc(TROLE[t.role])}</td>
      <td><input type="time" data-i value="${esc(String(r?.time_in || '').slice(0, 5))}"></td><td><input type="time" data-o value="${esc(String(r?.time_out || '').slice(0, 5))}"></td><td class="num" data-h>${fmt(r?.hours)}</td><td class="num" data-l>${r && (r.late_min || r.early_min) ? `${r.late_min ? '⏰' + r.late_min : ''} ${r.early_min ? '↩' + r.early_min : ''}` : ''}</td><td class="num" data-ot>${r?.ot_hours ? fmt(r.ot_hours, 1) : ''}</td><td><input data-n value="${esc(r?.notes || '')}"></td></tr>`; }).join('')}</tbody></table></div>
    ${can && !locked ? `<h3 class="sec">✍ ${L('توقيع المسؤول', 'Signature')} — ${esc(ME().full_name || '')}</h3><div class="sig-wrap" id="sa-sig"><canvas></canvas><div class="sig-hint">${L('امضي هنا بصباعك', 'Sign here with your finger')}</div></div><div style="margin:6px 0"><span class="link" id="sa-clr">${L('امسح التوقيع', 'Clear')}</span></div>
      <p class="muted">📍 ${L('لازم تفتح اللوكيشن (GPS) — من غيره الحضور مش هيتسجل. وبعد التوقيع التليفون هيطلب بصمتك أو Face ID (أو باسورد حسابك).', 'Location (GPS) is required — without it the attendance is not saved. After signing, the phone asks for your fingerprint / Face ID (or your account password).')}</p>
      <button class="btn green" id="sa-ok">✔ ${L('حفظ الحضور وإرساله للاعتماد', 'Save and send for approval')}</button>` : sig ? `<div><img class="sig-img" src="${esc(sig.sign)}" alt=""></div>` : ''}`}</div>`;
  $('#sa-d', el).onchange = e => siteAttDay(pno, el, e.target.value || today());
  if (!ppl.length) return;
  if (locked || !can) { $$('input', el).forEach(x => { if (x.id !== 'sa-d') x.disabled = true; }); return; }
  const calc = tr => { const c = attCalc(sh, $('[data-i]', tr).value, $('[data-o]', tr).value); $('[data-h]', tr).textContent = c ? fmt(c.hours, 1) : ''; $('[data-l]', tr).textContent = c && (c.late_min || c.early_min) ? `${c.late_min ? '⏰' + c.late_min : ''} ${c.early_min ? '↩' + c.early_min : ''}` : ''; $('[data-ot]', tr).textContent = c?.ot_hours ? fmt(c.ot_hours, 1) : ''; };
  $$('tr[data-e]', el).forEach(tr => $$('input[type=time]', tr).forEach(x => { x.onchange = () => calc(tr); }));
  $('#sa-all', el).onchange = e => $$('[data-p]', el).forEach(c => { c.checked = e.target.checked; });
  $('#sa-apply', el).onclick = () => $$('tr[data-e]', el).forEach(tr => { if ($('[data-p]', tr).checked) { $('[data-i]', tr).value = $('#sa-in0', el).value; $('[data-o]', tr).value = $('#sa-out0', el).value; calc(tr); } });
  const pad = sigPad($('#sa-sig', el)); $('#sa-clr', el).onclick = () => pad.clear();
  $('#sa-ok', el).onclick = async () => {
    const out = $$('tr[data-e]', el).map(tr => { const p = $('[data-p]', tr).checked, ti = $('[data-i]', tr).value || null, to = $('[data-o]', tr).value || null, id = Number(tr.dataset.e), c = p ? attCalc(sh, ti, to) : null;
      return { project_no: pno, work_date: day, employee_id: id, name: ppl.find(t => t.employee_id === id)?.name || '', role: tr.dataset.role, present: p, time_in: p ? ti : null, time_out: p ? to : null, hours: c?.hours || 0, late_min: c?.late_min || 0, early_min: c?.early_min || 0, ot_hours: c?.ot_hours || 0, notes: $('[data-n]', tr).value.trim() || null }; });
    if (out.some(r => r.present && (!r.time_in || !r.time_out))) return toast(L('اكتب ساعة الحضور والانصراف لكل حد حاضر (بالدقيقة)', 'Enter in and out (to the minute) for everyone present'), true);
    if (pad.empty()) return toast(L('امضي الأول في المربع', 'Sign in the box first'), true);
    const b = $('#sa-ok', el); b.disabled = true;
    try {
      const gps = await getGPS(); if (!gps) { b.disabled = false; return toast(L('لازم تفتح اللوكيشن (GPS) وتسمح للبرنامج — الحضور مش هيتسجل من غيره', 'Turn on location (GPS) and allow it — attendance is not saved without it'), true); }
      let how = await deviceVerify(); if (!how) how = await passwordVerify(); if (!how) { b.disabled = false; return toast(L('لازم تأكيد هويتك علشان الحضور يتسجل', 'Identity confirmation is required'), true); }
      let dist = null;
      if (P?.site_lat != null && P?.site_lng != null) dist = geoDist({ lat: Number(P.site_lat), lng: Number(P.site_lng) }, gps);
      else await S.sb.from('projects').update({ site_lat: gps.lat, site_lng: gps.lng }).eq('project_no', pno);
      const at = new Date().toISOString(), sign = pad.data();
      const recs = out.map(({ role, ...r }, i) => ({ ...r, recorded_by_name: myName(), recorded_by: S.user?.id || null, approved: false, gps_lat: gps.lat, gps_lng: gps.lng, gps_acc: gps.acc, dist_m: dist, verified: how, submitted_at: at, sign: i === 0 ? sign : null }));
      const { error } = await S.sb.from('site_attendance').upsert(recs, { onConflict: 'project_no,work_date,employee_id' }); if (error) throw error;
      await notify(['dept:installation', 'ceo'], `🕘 ${pno} ${pname(pno)} — ${day}: ${out.filter(r => r.present).length}/${out.length} ${L('حاضر — مستني اعتمادك', 'present — waiting for your approval')}`, { project_no: pno, kind: 'inst_att' });
      if (dist != null && dist > 1000) await notify(['dept:installation', 'installation', 'ceo'], `📍 ${pno} — ${day}: ${myName()} ${L('سجّل الحضور على بعد', 'recorded attendance')} ${fmt(dist / 1000, 1)} km ${L('من الموقع', 'away from the site')}`, { project_no: pno, kind: 'inst_att' });
      const lt = out.filter(r => r.present && (r.late_min || r.early_min));
      if (lt.length) await notify('hr', `⏰ ${pno} — ${day}: ${lt.map(r => `${r.name}${r.late_min ? ' ' + L('تأخير', 'late') + ' ' + r.late_min + 'د' : ''}${r.early_min ? ' ' + L('خروج بدري', 'early') + ' ' + r.early_min + 'د' : ''}`).join('، ')}`, { project_no: pno, kind: 'site_late' });
      toast(L('اتحفظ واتبعت للاعتماد ✔', 'Saved and sent for approval ✔')); siteAttDay(pno, el, day);
    } catch (e) { fail(e); b.disabled = false; } };
};
attApproveModal = function (x) {
  const ed = instMgr() && !x.ok, s0 = x.rs.find(r => r.submitted_at) || {}, sig = x.rs.find(r => r.sign);
  const m = modal({ wide: true, title: `🕘 ${x.pno} — ${x.day}`, body: `<table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('حاضر', 'Present')}</th><th>${L('حضور', 'In')}</th><th>${L('انصراف', 'Out')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('تأخير / بدري', 'Late / early')}</th><th>OT</th><th>${L('الإنتاجية', 'Productivity')}</th><th>${L('ملاحظات', 'Notes')}</th></tr></thead><tbody>
    ${x.rs.map(r => `<tr class="${r.unpaid ? 'unpaid-row' : ''}"><td>${esc(r.name || '')}</td><td>${r.present ? ynh('yes') : `<span class="pill out">${L('غايب', 'Absent')}</span>`}</td><td class="num">${esc(String(r.time_in || '').slice(0, 5))}</td><td class="num">${esc(String(r.time_out || '').slice(0, 5))}</td><td class="num">${fmt(r.hours, 1)}</td>
      <td class="num">${r.late_min ? '⏰' + r.late_min : ''} ${r.early_min ? '↩' + r.early_min : ''}</td><td class="num">${r.ot_hours ? fmt(r.ot_hours, 1) : ''}</td>
      <td>${r.unpaid ? `<span class="pill out" title="${esc(r.unpaid_reason || '')}">🔴 ${L('بدون أجر', 'Unpaid')}</span>${instMgr() ? ` <button class="btn ghost sm" data-ov="${r.id}">${L('إلغاء (بسبب)', 'Override')}</button>` : ''}` : r.override_by_name ? `<span class="pill gray" title="${esc(r.override_reason || '')}">${L('اتلغى', 'Overridden')}: ${esc(r.override_by_name)}</span>` : ''}</td><td>${esc(r.notes || '')}</td></tr>`).join('')}</tbody></table>
    <p class="muted">${L('سجّله', 'Recorded by')}: ${esc(x.by || '')}${s0.submitted_at ? ` — ${esc(dtL(s0.submitted_at))} — ${esc(VERIF[s0.verified] || '')}` : ''}${s0.gps_lat != null ? ` — 📍 <a target="_blank" rel="noopener" href="https://maps.google.com/?q=${s0.gps_lat},${s0.gps_lng}">${L('الموقع', 'location')}</a>${s0.dist_m != null ? ` (${fmt(s0.dist_m)} m)` : ''}` : ` — <span class="neg">${L('بدون GPS', 'no GPS')}</span>`}${x.ok ? ' — ' + L('اعتمده', 'approved by') + ' ' + esc(x.rs[0].approved_by_name || '') : ''}</p>
    ${sig ? `<img class="sig-img" src="${esc(sig.sign)}" alt="">` : ''}`,
    foot: ed ? `<button class="btn red" id="ao-back">↩ ${L('رجّعه للتعديل', 'Return for correction')}</button><button class="btn green" id="ao-ok">✔ ${L('اعتماد', 'Approve')}</button>` : '' });
  addChat('siteatt', x.pno + '|' + x.day, `🕘 ${x.pno} — ${x.day}`, x.pno, ['dept:installation', 'hr']);
  $$('[data-ov]', m.el).forEach(b => b.onclick = async () => { const why = await prompt2(L('سبب إلغاء "بدون أجر"', 'Reason for overriding "unpaid"'), ''); if (!why) return;
    const { error } = await S.sb.from('site_attendance').update({ unpaid: false, override_by_name: myName(), override_reason: why }).eq('id', Number(b.dataset.ov)); if (error) return fail(error);
    await notify('hr', `↩ ${x.pno} — ${x.day}: ${L('مدير التركيبات لغى "بدون أجر"', 'the installation manager overrode "unpaid"')} — ${why}`, { project_no: x.pno, kind: 'site_unpaid' }); m.close(); toast('✔'); go(S.page); });
  if (!ed) return;
  $('#ao-ok', m.el).onclick = async () => { const { error } = await S.sb.from('site_attendance').update({ approved: true, approved_by_name: myName(), approved_at: new Date().toISOString() }).in('id', x.rs.map(r => r.id)); if (error) return fail(error); m.close(); toast(L('اتعتمد ✔', 'Approved ✔')); refreshInbox(); go(S.page); };
  $('#ao-back', m.el).onclick = async () => { const n = await prompt2(L('المطلوب تعديله', 'What to correct'), ''); if (!n) return; const rid = x.rs[0].recorded_by;
    if (rid) await notify('user:' + rid, `↩ ${x.pno} — ${x.day}: ${L('مدير التركيبات رجّع الحضور للتعديل', 'the manager returned the attendance')} — ${n}`, { project_no: x.pno, kind: 'inst_site' }); m.close(); toast(L('اتبعت للمهندس / المشرف', 'Sent back')); };
};
// the PM sets the site hours (and optionally the coordinates) when issuing the installation order
{ const base = issueOrder; issueOrder = function (p, stage) { const r = base(p, stage); if (stage !== 'installation') return r;
    try { const box = lastModal().bg, fg = box && $('.form-grid', box); if (!fg) return r; const sh = siteHours(p);
      fg.insertAdjacentHTML('beforeend', `<div class="field span2"><h3 class="sec" style="margin:6px 0 0">⏰ ${L('مواعيد الموقع', 'Site hours')}</h3></div>
        <div class="field"><label>${L('الشغل من', 'Work from')}</label><input type="time" id="io-sf" value="${esc(sh.from)}"></div><div class="field"><label>${L('لحد', 'Until')}</label><input type="time" id="io-st" value="${esc(sh.to)}"></div>
        <div class="field"><label>${L('السماحية لحد', 'Grace until')}</label><input type="time" id="io-sg" value="${esc(sh.grace)}"></div><div class="field"><label>${L('الأوفر تايم يبدأ من', 'Overtime starts at')}</label><input type="time" id="io-so" value="${esc(sh.ot_from)}"></div>
        <div class="field span2"><label>📍 ${L('إحداثيات الموقع (اختياري — lat, lng)', 'Site coordinates (optional — lat, lng)')}</label><input id="io-ll" class="ltr" placeholder="26.43, 50.10" value="${p.site_lat != null ? esc(p.site_lat + ', ' + p.site_lng) : ''}"></div>
        <div class="field span2 muted">${L('الوردية 9 ساعات شغل + ساعة راحة مش محسوبة. الأوفر تايم: العمال والمشرفين 10 ريال للساعة، مهندس الموقع الأساسي ÷ 30 ÷ 9 للساعة. لو الإحداثيات فاضية، أول حضور في الموقع بيسجّلها.', 'Shift = 9 working hours + a 1-hour unpaid break. Overtime: workers and supervisors 10 SAR/hour, site engineers basic ÷ 30 ÷ 9 per hour. If the coordinates are empty, the first site attendance records them.')}</div>`);
      $('#io-ok', box).addEventListener('click', async () => { const ll = $('#io-ll', box).value.split(',').map(s => Number(s.trim()));
        const patch = { site_hours: { from: $('#io-sf', box).value || SH_DEF.from, to: $('#io-st', box).value || SH_DEF.to, grace: $('#io-sg', box).value || SH_DEF.grace, ot_from: $('#io-so', box).value || SH_DEF.ot_from } };
        if (ll.length === 2 && ll.every(n => isFinite(n) && n)) { patch.site_lat = ll[0]; patch.site_lng = ll[1]; }
        const { error } = await S.sb.from('projects').update(patch).eq('project_no', p.project_no); if (error) console.warn(error); }, true);
    } catch (e) { console.warn(e); }
    return r; }; }

// ======================================================================
//  Note 8 — HR reviews every daily-labour dues request (installation → HR → accounts → CEO → paid)
// ======================================================================
workerDays = async function (from, to, pno) {
  const { data, error } = await S.sb.rpc('worker_days', { p_from: from, p_to: to, p_project: pno || null }); if (error) throw error;
  const ppl = await peopleAll(true), by = Object.fromEntries(ppl.map(p => [p.id, p])), out = {};
  (data || []).forEach(w => { const p = by[w.employee_id]; if (!p) return; const o = out[p.id] = out[p.id] || { employee_id: p.id, name: p.name, contractor: p.contractor || '', rate: nz(p.day_rate), days: {} };
    o.days[w.day] = { hours: nz(w.hours), projects: new Set([w.project_no]), paid: !!w.paid }; });
  return Object.values(out);
};
{ const base = openDues; openDues = async function (id) {
    const { data: d } = await S.sb.from('labour_dues').select('*').eq('id', id).single(); if (!d) return;
    if (['hr_review', 'returned'].includes(d.status)) return duesReview(d);
    await base(id);
    try { const body = lastModal().body; if (!body) return;
      if (d.hr_by_name) body.insertAdjacentHTML('afterbegin', `<div class="msg in">✔ ${L('راجعه HR', 'Reviewed by HR')}: <b>${esc(d.hr_by_name)}</b> — ${esc(dtL(d.hr_at))}${d.hr_note ? ' — ' + esc(d.hr_note) : ''} <span class="link" id="dd-hrv">${L('تفاصيل المراجعة', 'Review details')}</span></div>`);
      if ($('#dd-hrv', body)) $('#dd-hrv', body).onclick = () => duesReview(d);
      if (d.status === 'paid') { const ls = await fetchAll(() => S.sb.from('payment_sheet_lines').select('paid_amount,slip_path,slip_ref,slip_date').eq('labour_dues_id', id)).catch(() => []), paid = ls.reduce((a, l) => a + nz(l.paid_amount), 0);
        body.insertAdjacentHTML('beforeend', `<h3 class="sec">🧾 ${L('مطابقة المصروف مع الإيصال', 'Paid vs slip')}</h3><div>${L('المطلوب', 'Requested')}: <b class="num">${money(d.total)}</b> — ${L('اتحوّل', 'Transferred')}: <b class="num ${Math.abs(paid - nz(d.total)) > 0.5 ? 'neg' : ''}">${money(paid)}</b> ${ls.filter(l => l.slip_path).map((l, i) => `<span class="link" data-ls="${i}">🧾 ${esc(l.slip_ref || '')}</span>`).join(' ')}</div>
          ${d.paid_checked_by ? `<div class="msg in">✔ ${L('HR طابق', 'HR checked')}: ${esc(d.paid_checked_by)}${d.paid_check_note ? ' — ' + esc(d.paid_check_note) : ''}</div>` : hrRole() ? `<button class="btn green sm" id="dd-chk">✔ ${L('مطابق للإيصال', 'Matches the slip')}</button> <button class="btn red sm" id="dd-nchk">✖ ${L('مش مطابق', 'Does not match')}</button>` : ''}`);
        $$('[data-ls]', body).forEach(a => a.onclick = () => downloadPath(ls.filter(l => l.slip_path)[Number(a.dataset.ls)].slip_path));
        const chk = async ok => { const n = ok ? '' : await prompt2(L('إيه الفرق؟', 'What is the difference?'), ''); if (!ok && !n) return;
          await S.sb.from('labour_dues').update({ paid_checked_by: myName(), paid_check_note: ok ? L('مطابق', 'Matches') : n }).eq('id', id); if (!ok) await notify(['accountant', 'ceo'], `⚠ ${d.ld_no}: ${L('HR: المصروف مش مطابق للإيصال', 'HR: payment does not match the slip')} — ${n}`, { kind: 'acc' }); lastModal().bg?.remove(); openDues(id); };
        if ($('#dd-chk', body)) $('#dd-chk', body).onclick = () => chk(true); if ($('#dd-nchk', body)) $('#dd-nchk', body).onclick = () => chk(false); }
    } catch (e) { console.warn(e); } }; }
async function duesReview(d) {
  const ids = (d.lines || []).map(l => l.employee_id), from = d.period_from, to = d.period_to;
  const [att, work, paid, team, emps] = await Promise.all([
    fetchAll(() => S.sb.from('site_attendance').select('employee_id,work_date,project_no,present,approved,gps_lat,unpaid,late_min,early_min,ot_hours').in('employee_id', ids.concat([0])).gte('work_date', from).lte('work_date', to)).catch(() => []),
    fetchAll(() => S.sb.from('stage_work').select('employee_id,work_date,project_no').in('employee_id', ids.concat([0])).gte('work_date', from).lte('work_date', to)).catch(() => []),
    fetchAll(() => S.sb.from('labour_paid_days').select('*').in('employee_id', ids.concat([0])).gte('day', from).lte('day', to)).catch(() => []),
    d.project_no ? teamOf(d.project_no) : Promise.resolve([]), peopleAll(true)]);
  const E = Object.fromEntries(emps.map(e => [e.id, e]));
  const rev = (d.lines || []).map(l => { const dates = l.dates || [], A = att.filter(a => a.employee_id === l.employee_id), W = work.filter(w => w.employee_id === l.employee_id);
    const ok = dt => A.some(a => a.work_date === dt && a.present && a.approved && a.gps_lat != null), unp = dt => A.some(a => a.work_date === dt && a.unpaid);
    const attDays = [...new Set(A.filter(a => a.present && a.approved && a.gps_lat != null).map(a => a.work_date))], prodDays = [...new Set(W.map(w => w.work_date))], unpaidDays = [...new Set(A.filter(a => a.unpaid).map(a => a.work_date))];
    const AR = A.filter(a => dates.includes(a.work_date) && a.present), late = AR.reduce((s, a) => s + nz(a.late_min) + nz(a.early_min), 0), ot = AR.reduce((s, a) => s + nz(a.ot_hours), 0);
    const good = dates.filter(dt => ok(dt) && !unp(dt)), comp = Math.round((good.length * nz(l.rate) + ot * OT_RATE) * 100) / 100;
    const two = dates.filter(dt => new Set(A.filter(a => a.work_date === dt && a.present).map(a => a.project_no)).size > 1);
    const flags = [];
    const noAtt = dates.filter(dt => !ok(dt)); if (noAtt.length) flags.push(`${L('أيام مطلوبة من غير حضور معتمد بـ GPS', 'days requested without approved GPS attendance')}: ${noAtt.map(x => Number(x.slice(8))).join(', ')}`);
    const up = dates.filter(unp); if (up.length) flags.push(`${L('أيام "بدون أجر" متطلوبة', 'unpaid days requested')}: ${up.map(x => Number(x.slice(8))).join(', ')}`);
    if (two.length) flags.push(`${L('حاضر في موقعين نفس اليوم', 'present at two sites the same day')}: ${two.map(x => Number(x.slice(8))).join(', ')}`);
    const pd = paid.filter(p => p.employee_id === l.employee_id && p.dues_id !== d.id && dates.includes(p.day)); if (pd.length) flags.push(`${L('أيام اتصرفت قبل كده', 'days already paid')}: ${pd.map(p => Number(p.day.slice(8))).join(', ')}`);
    if (d.project_no && team.length && !team.some(t => String(t.employee_id) === String(l.employee_id))) flags.push(L('العامل مش متعيّن على المشروع', 'worker not assigned to the project'));
    return { ...l, attN: attDays.length, prodN: prodDays.length, unpaidN: unpaidDays.length, late, ot, comp, diff: Math.round((nz(l.amount) - comp) * 100) / 100, flags, eng: !!E[l.employee_id]?.is_engineer }; });
  const T = k => rev.reduce((a, r) => a + nz(r[k]), 0), can2 = hrRole() && d.status === 'hr_review';
  const m = modal({ wide: true, title: `🔍 ${L('مراجعة HR', 'HR review')} — ${d.ld_no || ''} — ${d.period_from} → ${d.period_to}${d.project_no ? ' — ' + d.project_no : ''}`, body: `
    ${d.status === 'returned' ? `<div class="msg err">↩ ${L('HR رجّعه', 'Returned by HR')}: ${esc(d.hr_note || '')} — ${esc(d.hr_by_name || '')}</div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('العامل', 'Worker')}</th><th>${L('أيام مطلوبة', 'Requested days')}</th><th>${L('حضور معتمد GPS', 'GPS attendance')}</th><th>${L('أيام منتجة', 'Productive')}</th><th>${L('بدون أجر', 'Unpaid')}</th><th>${L('تأخير (د)', 'Late (min)')}</th><th>OT ${L('ساعة', 'h')}</th><th>${L('المطلوب', 'Requested')}</th><th>${L('المحسوب', 'Computed')}</th><th>${L('الفرق', 'Difference')}</th></tr></thead><tbody>
    ${rev.map(r => `<tr class="${r.flags.length ? 'flag-row' : ''}"><td>${esc(r.name)}<div class="muted">${esc(r.contractor || '')}</div>${r.flags.map(f => `<div class="neg">🔴 ${esc(f)}</div>`).join('')}</td><td class="num">${r.days}</td><td class="num">${r.attN}</td><td class="num">${r.prodN}</td><td class="num ${r.unpaidN ? 'neg' : ''}">${r.unpaidN || ''}</td>
      <td class="num">${r.late || ''}</td><td class="num">${r.ot ? fmt(r.ot, 1) : ''}</td><td class="num">${money(r.amount)}</td><td class="num">${money(r.comp)}</td><td class="num ${Math.abs(r.diff) > 0.5 ? 'neg' : ''}">${r.diff ? money(r.diff) : ''}</td></tr>`).join('')}</tbody>
    <tfoot><tr class="tot"><td>${L('الإجمالي', 'Total')}</td><td class="num">${fmt(T('days'))}</td><td colspan="5"></td><td class="num">${money(T('amount'))}</td><td class="num">${money(T('comp'))}</td><td class="num">${money(T('diff'))}</td></tr></tfoot></table></div>
    <p class="muted">${L('المحسوب = الأيام المطلوبة اللي ليها حضور معتمد بـ GPS ومش "بدون أجر" × اليومية + الأوفر تايم × 10 ريال.', 'Computed = requested days with approved GPS attendance that are not unpaid × day rate + overtime × 10 SAR.')}</p>
    ${can2 ? `<div class="field"><label>${L('ملاحظة HR', 'HR note')}</label><input id="hr-n"></div>` : ''}`,
    foot: can2 ? `<button class="btn red" id="hr-back">↩ ${L('رجّعه للتركيبات بملاحظة', 'Return to installation with a note')}</button><button class="btn green" id="hr-ok">✔ ${L('موافقة — ابعته للحسابات', 'Approve — send to accounts')}</button>` : '' });
  addChat('dues', d.id, `💵 ${d.ld_no || 'LD #' + d.id}`, d.project_no, ['hr', 'installation', 'accountant']);
  if (!can2) return;
  const summary = { at: new Date().toISOString(), lines: rev.map(r => ({ employee_id: r.employee_id, att: r.attN, prod: r.prodN, unpaid: r.unpaidN, late: r.late, ot: r.ot, comp: r.comp, diff: r.diff, flags: r.flags })) };
  $('#hr-ok', m.el).onclick = async () => { const n = $('#hr-n', m.el).value.trim();
    if (rev.some(r => r.flags.length) && !(await confirmBox(L('في علامات حمرا على بعض العمال — توافق برضه؟', 'Some workers have red flags — approve anyway?')))) return;
    const { error } = await S.sb.from('labour_dues').update({ status: 'requested', hr_by_name: myName(), hr_at: new Date().toISOString(), hr_note: n || null, hr_review: summary }).eq('id', d.id); if (error) return fail(error);
    await notify(['accountant', 'ceo'], `💵 ${d.ld_no}: ${L('HR راجع طلب مستحقات العمالة — عند الحسابات', 'HR reviewed the labour dues — with accounts')} — ${money(d.total)}`, { project_no: d.project_no, kind: 'acc' });
    m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); go(S.page); };
  $('#hr-back', m.el).onclick = async () => { const n = $('#hr-n', m.el).value.trim() || await prompt2(L('الملاحظة', 'Note'), ''); if (!n) return toast(L('اكتب الملاحظة', 'Write the note'), true);
    const { error } = await S.sb.from('labour_dues').update({ status: 'returned', hr_by_name: myName(), hr_at: new Date().toISOString(), hr_note: n, hr_review: summary }).eq('id', d.id); if (error) return fail(error);
    await S.sb.from('labour_paid_days').delete().eq('dues_id', d.id);
    await notify(['installation', 'dept:installation'], `↩ ${d.ld_no}: ${L('HR رجّع طلب المستحقات', 'HR returned the dues request')} — ${n}`, { project_no: d.project_no, kind: 'dues' });
    m.close(); toast(L('اترجع للتركيبات', 'Returned to installation')); refreshInbox(); go(S.page); };
}
async function pageWarnings() {
  const ws = await fetchAll(() => S.sb.from('emp_warnings').select('*').order('id', { ascending: false })).catch(() => []), ppl = await peopleAll(), P = Object.fromEntries(ppl.map(p => [p.id, p]));
  $('#page').innerHTML = `<div class="page-head"><h1>⚠ ${L('الإنذارات', 'Warnings')}</h1></div><p class="muted">${L('بتتسجل أوتوماتيك آخر اليوم لكل حد حاضر في الموقع من غير أي شغل متسجل (رفع / ربط / تسليم) — واليوم بيبقى بدون أجر. مدير التركيبات يقدر يلغيها بسبب.', 'Recorded automatically at the end of the day for anyone present on site with no recorded work — the day is unpaid. The installation manager can override with a reason.')}</p><div id="wr-g"></div>`;
  grid($('#wr-g'), { rows: ws, footer: false, cols: [{ key: 'wdate', label: L('التاريخ', 'Date'), f: w => `<span class="num">${esc(w.wdate)}</span>` }, { key: 'e', label: L('الموظف', 'Employee'), f: w => esc(P[w.employee_id]?.name || '#' + w.employee_id) },
    { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'reason', label: L('السبب', 'Reason') }, { key: 'by_name', label: L('بواسطة', 'By') }] });
}

// ======================================================================
//  Note 9 — machines: 20 h/day uptime meter, breakdown loop (fab ↔ maintenance), spare parts
// ======================================================================
const MC_HPD = 20;
Object.assign(MC_ST, { partial: [L('شغالة جزئياً', 'Partly working'), 'warn'] });
Object.assign(MC_LOG, { parts: L('قطع غيار من المخزن', 'Spare parts from the store') });
function mcUptime(mc, evs) {
  const start = new Date(mc.created_at).getTime(), now = Date.now(), H = ms => ms / 36e5 * MC_HPD / 24;
  const segs = []; let cur = null, n = 0;
  evs.slice().sort((a, b) => (a.at > b.at ? 1 : -1)).forEach(e => { const t = new Date(e.at).getTime();
    if (e.kind === 'report') { n++; if (cur) { if (cur.st !== (e.status || 'stopped')) { segs.push({ a: cur.a, b: t, st: cur.st }); cur = { a: t, st: e.status || 'stopped' }; } } else cur = { a: t, st: e.status || 'stopped' }; }
    else if (e.kind === 'reopen' && !cur) cur = { a: t, st: e.status || 'stopped' };
    else if (e.kind === 'confirmed' && cur) { segs.push({ a: cur.a, b: t, st: cur.st }); cur = null; } });
  if (cur) segs.push({ a: cur.a, b: now, st: cur.st, open: true });
  const total = H(Math.max(0, now - start)), down = segs.filter(s => s.st !== 'partial').reduce((a, s) => a + H(s.b - s.a), 0), part = segs.filter(s => s.st === 'partial').reduce((a, s) => a + H(s.b - s.a), 0);
  const run = Math.max(0, total - down - part / 2);
  return { total, down, part, run, n, mtbf: n ? run / n : null, segs, start };
}
function mcTimeline(u, days = 30) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const cells = [];
  for (let i = days - 1; i >= 0; i--) { const a = d0.getTime() - i * 864e5, b = a + 864e5;
    if (b < u.start) { cells.push(`<i class="tl-c none" title="${localIso(new Date(a)).slice(0, 10)}"></i>`); continue; }
    const ov = st => u.segs.filter(s => (st === 'partial') === (s.st === 'partial')).reduce((x, s) => x + Math.max(0, Math.min(b, s.b) - Math.max(a, s.a)), 0) / 864e5;
    const dn = ov('stopped'), pt = ov('partial'), c = dn >= 0.5 ? 'red' : dn > 0 || pt > 0 ? 'yellow' : 'green';
    cells.push(`<i class="tl-c ${c}" title="${localIso(new Date(a)).slice(0, 10)}${dn ? ' — ' + L('واقفة', 'stopped') + ' ' + Math.round(dn * 24) + 'h' : ''}${pt ? ' — ' + L('جزئي', 'partial') + ' ' + Math.round(pt * 24) + 'h' : ''}"></i>`); }
  return `<div class="mc-tl">${cells.join('')}</div><div class="muted mc-tl-k"><i class="tl-c green"></i> ${L('شغالة', 'Working')} <i class="tl-c yellow"></i> ${L('جزئي', 'Partial')} <i class="tl-c red"></i> ${L('واقفة', 'Stopped')} — ${L('آخر', 'last')} ${days} ${L('يوم', 'days')}</div>`;
}
function mcStats(u) {
  return `<div class="kpis">${kpi(fmt(u.run, 0), L('ساعات تشغيل', 'Running hours'))}${kpi(fmt(u.down, 0), L('ساعات توقف', 'Down hours'), u.down ? 'hot' : '')}${kpi(fmt(u.part, 0), L('ساعات شغل جزئي', 'Partial hours'))}${kpi(u.n, L('عدد الأعطال', 'Breakdowns'))}${kpi(u.mtbf == null ? '—' : fmt(u.mtbf, 0), L('متوسط الساعات بين الأعطال', 'Mean hours between failures'))}${kpi(u.total ? fmt(u.run / u.total * 100, 1) + '%' : '—', L('نسبة التشغيل', 'Availability'))}</div>
    <p class="muted">${L('العداد من يوم تسجيل الماكينة، 20 ساعة في اليوم (ورديتين 10 ساعات). بيقف من بلاغ العطل لحد ما مدير التصنيع يأكد التصليح. الشغل الجزئي بيتحسب نص.', 'Counted from the registration date, 20 h/day (two 10-h shifts). Stops from the breakdown report until the fabrication manager confirms the fix. Partial counts half.')}</p>`;
}
async function mcData(id) { const [{ data: mc }, evs] = await Promise.all([S.sb.from('machines').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('machine_events').select('*').eq('machine_id', id).order('at')).catch(() => [])]); return { mc, evs }; }
const MCE = { report: L('بلاغ عطل', 'Breakdown report'), fixed: L('الصيانة: اتصلحت', 'Maintenance: fixed'), confirmed: L('التصنيع: أكد التصليح', 'Fabrication: fix confirmed'), reopen: L('التصنيع: لسه فيها عطل', 'Fabrication: still faulty') };
const mcEvents = evs => `<h3 class="sec">${L('سجل الأعطال', 'Breakdown log')}</h3><table class="grid"><thead><tr><th>${L('الوقت', 'Time')}</th><th>${L('الحدث', 'Event')}</th><th>${L('الحالة', 'Status')}</th><th>${L('الوصف', 'Description')}</th><th>${L('بواسطة', 'By')}</th></tr></thead><tbody>
  ${evs.slice().reverse().map(e => `<tr><td class="num">${esc(dtL(e.at))}</td><td>${esc(MCE[e.kind] || e.kind)}</td><td>${e.status ? `<span class="pill ${MC_ST[e.status === 'stopped' ? 'down' : e.status]?.[1] || 'gray'}">${esc(e.status === 'stopped' ? L('واقفة', 'Stopped') : MC_ST[e.status]?.[0] || e.status)}</span>` : ''}</td><td>${esc(e.descr || '')}</td><td>${esc(e.by_name || '')}</td></tr>`).join('') || `<tr><td colspan="5" class="empty">${L('مفيش أعطال', 'No breakdowns')}</td></tr>`}</tbody></table>`;
async function pageFabMachines() {
  const ms = await fetchAll(() => S.sb.from('machines').select('*').eq('active', true).eq('kind', 'machine').order('code')).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>🏭 ${L('الماكينات', 'Machines')}</h1></div><p class="muted">${L('عرض وبلاغ أعطال بس — التصليح من الصيانة، وبعد ما يقولوا "اتصلحت" بتأكد هنا.', 'View and report only — maintenance repairs; after they mark it fixed you confirm here.')}</p><div id="fm-g"></div>`;
  grid($('#fm-g'), { rows: ms, footer: false, onRow: x => fabMachine(x.id), cols: [{ key: 'code', label: L('الكود', 'Code'), f: x => `<b class="ltr">${esc(x.code || '')}</b>` }, { key: 'name', label: L('الماكينة', 'Machine') }, { key: 'location', label: L('المكان', 'Location') },
    { key: 'status', label: L('الحالة', 'Status'), f: x => `<span class="pill ${MC_ST[x.status]?.[1] || 'gray'}">${esc(MC_ST[x.status]?.[0] || x.status)}</span>${x.fix_pending ? ` <span class="pill warn">🔧 ${L('اتصلحت — أكّد', 'Fixed — confirm')}</span>` : ''}` }] });
}
async function fabMachine(id) {
  const { mc, evs } = await mcData(id), u = mcUptime(mc, evs), open = ['partial', 'down', 'stopped'].includes(mc.status), fab = isProd();
  const m = modal({ wide: true, title: `🏭 ${mc.code} — ${mc.name}`, body: `<div><span class="pill ${MC_ST[mc.status]?.[1] || 'gray'}">${esc(MC_ST[mc.status]?.[0] || mc.status)}</span>${mc.fix_pending ? ` <span class="pill warn">🔧 ${L('الصيانة بتقول اتصلحت — مستنية تأكيدك', 'Maintenance says it is fixed — waiting for your confirmation')}</span>` : ''}</div>${mcStats(u)}${mcTimeline(u)}${mcEvents(evs)}`,
    foot: fab ? `${!open ? `<button class="btn red" id="fm-rep">⚠ ${L('بلاغ عطل', 'Report a breakdown')}</button>` : ''}${mc.fix_pending ? `<button class="btn red" id="fm-no">✖ ${L('لسه فيها عطل', 'Still faulty')}</button><button class="btn green" id="fm-ok">✔ ${L('أكّد التصليح', 'Confirm the fix')}</button>` : ''}` : '' });
  addChat('machine', id, `🏭 ${mc.code} — ${mc.name}`, null, ['maintenance', 'dept:maintenance', 'fabrication']);
  if ($('#fm-rep', m.el)) $('#fm-rep', m.el).onclick = () => { const f = modal({ title: `⚠ ${L('بلاغ عطل', 'Breakdown report')} — ${mc.code}`, body: `<div class="form-grid"><div class="field"><label>${L('الحالة', 'Status')}</label><select id="br-s"><option value="partial">${L('شغالة جزئياً', 'Partly working')}</option><option value="stopped">${L('واقفة', 'Stopped')}</option></select></div>
      <div class="field span2"><label>${L('وصف العطل *', 'Description *')}</label><textarea id="br-d" rows="3"></textarea></div></div>`, foot: `<button class="btn red" id="br-ok">⚠ ${L('بلّغ الصيانة', 'Report to maintenance')}</button>` });
    $('#br-ok', f.el).onclick = async () => { const st = $('#br-s', f.el).value, ds = $('#br-d', f.el).value.trim(); if (!ds) return toast(L('اكتب وصف العطل', 'Describe the fault'), true);
      await S.sb.from('machine_events').insert({ machine_id: id, kind: 'report', status: st, descr: ds, by_name: myName() });
      await S.sb.from('machines').update({ status: st === 'stopped' ? 'down' : 'partial', down_since: new Date().toISOString(), fix_pending: false }).eq('id', id);
      await S.sb.from('machine_logs').insert({ machine_id: id, kind: 'breakdown', comment: ds, status_after: st === 'stopped' ? 'down' : 'partial', by_name: myName() });
      await S.sb.from('custody_items').update({ condition: 'needs_repair' }).eq('machine_id', id);
      await notify(['maintenance', 'dept:maintenance'], `⚠ ${mc.code} ${mc.name}: ${st === 'stopped' ? L('واقفة', 'stopped') : L('شغالة جزئياً', 'partly working')} — ${ds}`, { kind: 'mnt_bd', ref: id });
      f.close(); m.close(); toast(L('اتبلغت الصيانة ✔', 'Maintenance notified ✔')); refreshInbox(); fabMachine(id); }; };
  if ($('#fm-ok', m.el)) $('#fm-ok', m.el).onclick = async () => {
    await S.sb.from('machine_events').insert({ machine_id: id, kind: 'confirmed', by_name: myName() });
    await S.sb.from('machines').update({ status: 'working', fix_pending: false, down_since: null }).eq('id', id); await S.sb.from('custody_items').update({ condition: 'good' }).eq('machine_id', id);
    await notify(['maintenance', 'dept:maintenance'], `✔ ${mc.code} ${mc.name}: ${L('التصنيع أكد التصليح', 'fabrication confirmed the fix')}`, { kind: 'mnt_bd', ref: id }); m.close(); refreshInbox(); fabMachine(id); };
  if ($('#fm-no', m.el)) $('#fm-no', m.el).onclick = async () => { const n = await prompt2(L('إيه اللي لسه فيها؟', 'What is still wrong?'), ''); if (!n) return;
    const last = evs.filter(e => e.kind === 'report').pop();
    await S.sb.from('machine_events').insert({ machine_id: id, kind: 'reopen', status: last?.status || 'stopped', descr: n, by_name: myName() }); await S.sb.from('machines').update({ fix_pending: false }).eq('id', id);
    await notify(['maintenance', 'dept:maintenance'], `✖ ${mc.code} ${mc.name}: ${L('لسه فيها عطل', 'still faulty')} — ${n}`, { kind: 'mnt_bd', ref: id }); m.close(); refreshInbox(); fabMachine(id); };
}
// maintenance: no more "report breakdown" here — they record the fix and press "fixed"; meter, timeline and spare parts on the machine
machinePage = (base => async function (id) {
  await base(id);
  try { const { bg, body, foot } = lastModal(); if (!bg) return; const br = $('#mp-br', bg); if (br) br.remove();
    const { mc, evs } = await mcData(id), u = mcUptime(mc, evs), open = ['partial', 'down', 'stopped'].includes(mc.status) && !mc.fix_pending;
    body.insertAdjacentHTML('afterbegin', `${open ? `<div class="msg err">⚠ ${L('عطل مفتوح', 'Open breakdown')}: ${esc(evs.filter(e => e.kind === 'report' || e.kind === 'reopen').pop()?.descr || '')}</div>` : ''}${mc.fix_pending ? `<div class="msg wait">🔧 ${L('مستني تأكيد مدير التصنيع', 'Waiting for the fabrication manager to confirm')}</div>` : ''}${mcStats(u)}${mcTimeline(u)}`);
    body.insertAdjacentHTML('beforeend', mcEvents(evs));
    if (mntCan()) { if (open) foot.insertAdjacentHTML('afterbegin', `<button class="btn green" id="mp-fix">✔ ${L('اتصلحت', 'Fixed')}</button>`);
      foot.insertAdjacentHTML('afterbegin', `<button class="btn ghost" id="mp-spr">🛒 ${L('طلب قطع غيار', 'Spare parts request')}</button>`); }
    addChat('machine', id, `🏭 ${mc.code} — ${mc.name}`, null, ['maintenance', 'dept:maintenance', 'fabrication']);
    if ($('#mp-fix', bg)) $('#mp-fix', bg).onclick = () => { const f = modal({ title: `✔ ${mc.code} — ${L('اتصلحت', 'Fixed')}`, body: `<div class="form-grid"><div class="field span2"><label>${L('اتعمل إيه *', 'What was done *')}</label><textarea id="fx-d" rows="3"></textarea></div>
        <div class="field"><label>${L('اتعمل بواسطة', 'Done by')}</label><input id="fx-b"></div><div class="field"><label>${L('التكلفة', 'Cost')}</label><input type="number" id="fx-c"></div><div class="field span2"><label>${L('قطع الغيار', 'Parts')}</label><input id="fx-p"></div></div>`, foot: `<button class="btn green" id="fx-ok">${L('بلّغ التصنيع', 'Tell fabrication')}</button>` });
      $('#fx-ok', f.el).onclick = async () => { const ds = $('#fx-d', f.el).value.trim(); if (!ds) return toast(L('اكتب اتعمل إيه', 'Describe the fix'), true);
        await S.sb.from('machine_logs').insert({ machine_id: id, kind: 'repair', done_by: $('#fx-b', f.el).value.trim() || null, parts: $('#fx-p', f.el).value.trim() || null, cost: Number($('#fx-c', f.el).value) || null, comment: ds, status_after: mc.status, by_name: myName() });
        await S.sb.from('machine_events').insert({ machine_id: id, kind: 'fixed', descr: ds, by_name: myName() }); await S.sb.from('machines').update({ fix_pending: true }).eq('id', id);
        await notify(['fabrication', 'dept:fabrication'], `🔧 ${mc.code} ${mc.name}: ${L('الصيانة بتقول اتصلحت — أكّد أو قول لسه فيها عطل', 'maintenance says it is fixed — confirm or report still faulty')}`, { kind: 'mnt_fix', ref: id });
        f.close(); bg.remove(); refreshInbox(); machinePage(id); }; };
    if ($('#mp-spr', bg)) $('#mp-spr', bg).onclick = () => sparePR(mc);
  } catch (e) { console.warn(e); }
})(machinePage);
PRC.spare_parts = { ar: 'قطع غيار ماكينات', en: 'Machine spare parts', ico: '⚙', tag: 'Spare parts' };
PR_COLS.spare_parts = [['item', 'Item'], ['spec', 'Specification / part no.'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty'], ['note', 'Note']];
function sparePR(mc) {
  const m = modal({ title: `🛒 ${L('طلب قطع غيار', 'Spare parts request')} — ${mc.code}`, body: `<p>${esc(mc.name)}</p><div class="field"><label>📷 ${L('صور القطع (اختياري)', 'Photos of the parts (optional)')}</label><input type="file" id="sp-ph" accept="image/*" multiple></div>`, foot: `<button class="btn green" id="sp-go">${L('كمّل البنود ›', 'Continue to the lines ›')}</button>` });
  $('#sp-go', m.el).onclick = () => { const ph = [...$('#sp-ph', m.el).files]; m.close();
    prForm({ category: 'spare_parts', dept: 'maintenance', project_no: 'MNT', props: { machine_id: mc.id, machine: `${mc.code} — ${mc.name}` }, note: `${mc.code} — ${mc.name}`,
      after: async pr => { if (ph.length) await putRefFiles('purchase_requests', pr.id, 'photo', ph, 'MNT', 'procurement'); } }, [{ unit: 'PCS' }]); };
}
{ const base = openPR; openPR = async function (id) { await base(id); try { const fs = await refFiles('purchase_requests', id); if (!fs.length) return; const body = lastModal().body;
    body.insertAdjacentHTML('beforeend', `<div class="po-docs">📷 ${fs.map((f, i) => `<span class="link" data-pph="${i}">${esc(f.name)}</span>`).join(' ')}</div>`); $$('[data-pph]', body).forEach(a => a.onclick = () => downloadPath(String(fs[Number(a.dataset.pph)].drive_id).replace(/^sb:/, ''), fs[Number(a.dataset.pph)].name)); } catch (e) { /* */ } }; }
// store: spare parts per machine (manual entries + received purchase lines − issued)
async function spareStock(mid) {
  const [man, prs] = await Promise.all([fetchAll(() => S.sb.from('machine_parts').select('*').eq('machine_id', mid).order('id')).catch(() => []),
    fetchAll(() => S.sb.from('purchase_requests').select('id,pr_no,props').eq('category', 'spare_parts')).catch(() => [])]);
  const mine = prs.filter(p => String(p.props?.machine_id) === String(mid)), lines = mine.length ? await fetchAll(() => S.sb.from('pr_lines').select('id,pr_id,descr,unit,ordered,store_qty,received_manual').in('pr_id', mine.map(p => p.id))).catch(() => []) : [];
  const S2 = {}; const k = t => String(t || '').trim().toLowerCase();
  const add = (item, unit) => S2[k(item)] = S2[k(item)] || { item, unit, inn: 0, out: 0, cost: null, src: [] };
  man.forEach(r => { const x = add(r.item, r.unit); if (r.kind === 'in') { x.inn += nz(r.qty); if (r.unit_cost != null) x.cost = nz(r.unit_cost); x.src.push(L('يدوي', 'manual')); } else x.out += nz(r.qty); });
  lines.forEach(l => { const q = nz(l.received_manual ?? l.store_qty); if (!q) return; const x = add(l.descr, l.unit); x.inn += q; x.src.push(mine.find(p => p.id === l.pr_id)?.pr_no || 'PR'); });
  return Object.values(S2).map(x => ({ ...x, bal: x.inn - x.out, src: [...new Set(x.src)].join('، ') }));
}
async function pageStoreParts() {
  const ms = await fetchAll(() => S.sb.from('machines').select('*').eq('active', true).order('code')).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>⚙ ${L('قطع غيار الماكينات', 'Machine spare parts')}</h1></div><p class="muted">${L('لكل ماكينة: القطع اللي في المخزن — اللي اتضافت يدوي + اللي وصلت من أوامر الشراء المربوطة بالماكينة. الصرف للماكينة بيقلل الرصيد ويضيف التكلفة على "تكلفة الصيانة".', 'Per machine: parts in stock — manual entries plus received POs linked to the machine. Issuing reduces stock and adds the cost to the maintenance cost.')}</p><div id="sp-g"></div>`;
  grid($('#sp-g'), { rows: ms, footer: false, onRow: x => spareModal(x), cols: [{ key: 'code', label: L('الكود', 'Code'), f: x => `<b class="ltr">${esc(x.code || '')}</b>` }, { key: 'name', label: L('الماكينة', 'Machine') }, { key: 'location', label: L('المكان', 'Location') },
    { key: 'status', label: L('الحالة', 'Status'), f: x => `<span class="pill ${MC_ST[x.status]?.[1] || 'gray'}">${esc(MC_ST[x.status]?.[0] || x.status)}</span>` }] });
}
async function spareModal(mc) {
  const st = await spareStock(mc.id), ed = isStore() || mntCan();
  const m = modal({ wide: true, title: `⚙ ${mc.code} — ${mc.name}`, body: `<table class="grid"><thead><tr><th>${L('القطعة', 'Part')}</th><th>${L('الوحدة', 'Unit')}</th><th>${L('دخل', 'In')}</th><th>${L('اتصرف', 'Issued')}</th><th>${L('الرصيد', 'Balance')}</th><th>${L('سعر الوحدة', 'Unit cost')}</th><th>${L('المصدر', 'Source')}</th></tr></thead><tbody>
    ${st.map(x => `<tr><td>${esc(x.item)}</td><td>${esc(x.unit || '')}</td><td class="num">${fmt(x.inn)}</td><td class="num">${fmt(x.out)}</td><td class="num"><b>${fmt(x.bal)}</b></td><td class="num">${x.cost == null ? '' : money(x.cost)}</td><td class="muted">${esc(x.src)}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">${L('مفيش قطع غيار للماكينة دي', 'No spare parts for this machine')}</td></tr>`}</tbody></table>`,
    foot: ed ? `<button class="btn ghost" id="sp-add">+ ${L('إضافة قطعة يدوي', 'Add a part manually')}</button>${st.some(x => x.bal > 0) ? `<button class="btn green" id="sp-out">📤 ${L('صرف للماكينة', 'Issue to the machine')}</button>` : ''}` : '' });
  if ($('#sp-add', m.el)) $('#sp-add', m.el).onclick = () => { const f = modal({ title: L('إضافة قطعة غيار', 'Add a spare part'), body: `<div class="form-grid"><div class="field span2"><label>${L('القطعة *', 'Part *')}</label><input id="pa-i" list="pa-dl"><datalist id="pa-dl">${st.map(x => `<option value="${esc(x.item)}">`).join('')}</datalist></div>
      <div class="field"><label>${L('الكمية *', 'Qty *')}</label><input type="number" id="pa-q"></div><div class="field"><label>${L('الوحدة', 'Unit')}</label><input id="pa-u" value="PCS"></div><div class="field"><label>${L('سعر الوحدة', 'Unit cost')}</label><input type="number" step="0.01" id="pa-c"></div><div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="pa-n"></div></div>`, foot: `<button class="btn green" id="pa-ok">${L('حفظ', 'Save')}</button>` });
    $('#pa-ok', f.el).onclick = async () => { const it = $('#pa-i', f.el).value.trim(), q = Number($('#pa-q', f.el).value); if (!it || !(q > 0)) return toast(L('اكتب القطعة والكمية', 'Enter the part and qty'), true);
      const { error } = await S.sb.from('machine_parts').insert({ machine_id: mc.id, kind: 'in', item: it, qty: q, unit: $('#pa-u', f.el).value.trim() || null, unit_cost: Number($('#pa-c', f.el).value) || null, note: $('#pa-n', f.el).value.trim() || null, by_name: myName() }); if (error) return fail(error);
      f.close(); m.close(); spareModal(mc); }; };
  if ($('#sp-out', m.el)) $('#sp-out', m.el).onclick = () => { const av = st.filter(x => x.bal > 0); const f = modal({ title: `📤 ${L('صرف قطعة للماكينة', 'Issue a part')} — ${mc.code}`, body: `<div class="form-grid"><div class="field span2"><label>${L('القطعة', 'Part')}</label><select id="po-i">${av.map((x, i) => `<option value="${i}">${esc(x.item)} (${fmt(x.bal)})</option>`).join('')}</select></div>
      <div class="field"><label>${L('الكمية', 'Qty')}</label><input type="number" id="po-q" value="1"></div><div class="field"><label>${L('سعر الوحدة', 'Unit cost')}</label><input type="number" step="0.01" id="po-c" value="${esc(av[0]?.cost ?? '')}"></div></div>`, foot: `<button class="btn green" id="po-ok">${L('صرف', 'Issue')}</button>` });
    $('#po-i', f.el).onchange = e => { $('#po-c', f.el).value = av[Number(e.target.value)]?.cost ?? ''; };
    $('#po-ok', f.el).onclick = async () => { const x = av[Number($('#po-i', f.el).value)], q = Number($('#po-q', f.el).value), c = Number($('#po-c', f.el).value) || null; if (!x || !(q > 0) || q > x.bal) return toast(L('الكمية أكبر من الرصيد', 'Qty exceeds the balance'), true);
      const { error } = await S.sb.from('machine_parts').insert({ machine_id: mc.id, kind: 'issue', item: x.item, qty: q, unit: x.unit || null, unit_cost: c, by_name: myName() }); if (error) return fail(error);
      await S.sb.from('machine_logs').insert({ machine_id: mc.id, kind: 'parts', parts: `${x.item} × ${q}`, cost: c ? Math.round(c * q * 100) / 100 : null, comment: L('صرف قطع غيار من المخزن', 'Spare parts issued from the store'), by_name: myName() });
      f.close(); m.close(); toast(L('اتصرفت ✔', 'Issued ✔')); spareModal(mc); }; };
}

// ======================================================================
//  pages, menus, notices, module alerts
// ======================================================================
Object.assign(PAGES, {
  inst_missing: { t: 'طلبات المواد الناقصة', ico: '🧩', r: () => pageMissing(), g: 'inst' },
  pm_missing: { t: 'المواد الناقصة من المواقع', ico: '🧩', r: () => pageMissing(), g: 'pm' },
  chats: { t: 'المحادثات', ico: '💬', r: () => pageChats(), g: 'pm' },
  acc_bank: { t: 'رصيد البنك', ico: '🏦', r: () => pageBank(), g: 'acc' },
  acc_receipts: { t: 'الدفعات المحصّلة', ico: '💰', r: () => pageReceipts(), g: 'acc' },
  hr_dues: { t: 'مراجعة مستحقات العمالة', ico: '💵', r: () => pageDues(), g: 'hr' },
  hr_warn: { t: 'الإنذارات', ico: '⚠', r: () => pageWarnings(), g: 'hr' },
  fab_machines: { t: 'الماكينات', ico: '🏭', r: () => pageFabMachines(), g: 'fab' },
  store_parts: { t: 'قطع غيار الماكينات', ico: '⚙', r: () => pageStoreParts(), g: 'store' } });
{ const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; e.splice(e.indexOf(it), 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('inst_missing', 'inst_att_ok'); place('acc_bank', 'acc_paysheets'); place('acc_receipts', 'acc_bank'); place('hr_dues', 'hr_payroll'); place('hr_warn', 'hr_alerts'); }
Object.assign(EN, { 'طلبات المواد الناقصة': 'Missing material requests', 'المواد الناقصة من المواقع': 'Missing material from sites', 'المحادثات': 'Chats', 'رصيد البنك': 'Bank balance', 'الدفعات المحصّلة': 'Collected payments',
  'مراجعة مستحقات العمالة': 'Labour dues review', 'الإنذارات': 'Warnings', 'الماكينات': 'Machines', 'قطع غيار الماكينات': 'Machine spare parts' });
Object.assign(NOTICE_GO, { missing: 'pm_missing', missing_i: 'inst_missing', chat: 'chats', receipt: 'acc_receipts', site_unpaid: 'inst_att_ok', site_late: 'hr_alerts', ld_hr: 'hr_dues', mnt_fix: 'fab_machines', mnt_bd: 'mnt_machines' });
Object.assign(NOTICE_MOD, { missing: 'pm', missing_i: 'inst', chat: 'pm', receipt: 'acc', site_unpaid: 'inst', site_late: 'hr', ld_hr: 'hr', mnt_fix: 'fab', mnt_bd: 'mnt' });
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g === 'pm' && pmRole()) { const rs = await q(() => fetchAll(() => S.sb.from('missing_requests').select('id,mr_no,project_no,lines').eq('status', 'pm')));
    rs.forEach(r => out.push({ txt: `🧩 <b class="ltr">${esc(r.mr_no || '')}</b> — ${esc(r.project_no)} ${esc(pname(r.project_no))}: ${(r.lines || []).length} ${L('قطعة ناقصة في الموقع — مطلوب قرارك', 'missing pieces on site — your decision is needed')}`, btn: L('افتح', 'Open'), fn: () => openMissing(r.id) })); }
  if (g === 'fab' && isProd()) { const ms = await q(() => fetchAll(() => S.sb.from('machines').select('id,code,name').eq('fix_pending', true)));
    ms.forEach(x => out.push({ txt: `🔧 ${esc(x.code)} ${esc(x.name)}: ${L('الصيانة بتقول اتصلحت — أكّد', 'maintenance says it is fixed — confirm')}`, btn: L('افتح', 'Open'), fn: () => fabMachine(x.id) }));
    const { count } = await S.sb.from('fab_items').select('id', { count: 'exact', head: true }).eq('urgent', true).eq('ready_ship', false);
    if (count) out.push({ txt: `⚡ <b>${count}</b> ${L('قطعة عاجلة / إعادة تصنيع من طلبات المواد الناقصة', 'urgent / re-fab pieces from missing-material requests')}`, btn: L('تمام', 'OK'), cls: 'warn', fn: () => {} }); }
  if (g === 'mnt' && mntCan()) { const ms = await q(() => fetchAll(() => S.sb.from('machines').select('id,code,name,status').in('status', ['partial', 'down']).eq('fix_pending', false)));
    ms.forEach(x => out.push({ txt: `⚠ ${esc(x.code)} ${esc(x.name)}: ${esc(MC_ST[x.status]?.[0] || x.status)} — ${L('عطل مفتوح', 'open breakdown')}`, btn: L('افتح', 'Open'), fn: () => machinePage(x.id) })); }
  if (g === 'hr' && hrRole()) { const ds = await q(() => fetchAll(() => S.sb.from('labour_dues').select('id,ld_no,total').eq('status', 'hr_review')));
    ds.forEach(d => out.push({ txt: `💵 <b class="ltr">${esc(d.ld_no || '')}</b>: ${L('طلب مستحقات عمالة يومية — مستني مراجعتك', 'daily labour dues — waiting for your review')} — ${money(d.total)}`, btn: L('راجع', 'Review'), fn: () => openDues(d.id) })); }
  if (g === 'acc' && hasRole('accountant')) { const { count } = await S.sb.from('sales_receipts').select('id', { count: 'exact', head: true }).eq('confirmed', false);
    if (count) out.push({ txt: `💰 <b>${count}</b> ${L('دفعة محصّلة من غير إيصال — مستنية تأكيدك', 'collected payments without a slip — waiting for your confirmation')}`, btn: L('افتح', 'Open'), fn: () => go('acc_receipts') });
    const b = await bankBal().catch(() => null); if (b && b.balance != null && daysOld(b.last_at) > 2) out.push({ txt: `🏦 ${L('رصيد البنك ما اتحدّثش من أكتر من يومين', 'The bank balance was not updated for more than 2 days')}`, btn: L('افتح', 'Open'), cls: 'warn', fn: () => go('acc_bank') }); }
});
