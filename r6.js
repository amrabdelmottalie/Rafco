/* RAFCO ERP 2.3 — round 7: missing material, chats on every request, one bank account with a running balance, sales collections,
   AI reading of document images, site attendance seal + GPS + productivity, site hours / overtime, HR review of labour dues,
   machine uptime + breakdown loop + spare parts, bolt list. */
'use strict';

const hasRole = (...r) => isCEO() || hasR(r);
const pmRole = () => (typeof can.pm === 'function' ? can.pm() : hasRole('pm'));
const accRole = () => (typeof can.acc === 'function' ? can.acc() : hasRole('accountant'));
const seqNo = async (tbl, pre) => { const { count } = await S.sb.from(tbl).select('id', { count: 'exact', head: true }); return `${pre}-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(3, '0')}`; };
const hm = t => { if (!t) return null; const [h, m] = String(t).split(':').map(Number); return isFinite(h) ? h * 60 + (m || 0) : null; };
const geoDist = (a, b) => { const R = 6371000, r = x => x * Math.PI / 180, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
const daysOld = ts => ts ? (Date.now() - new Date(ts).getTime()) / 864e5 : 999;
const kpi = (v, l, cls = '') => `<div class="kpi ${cls}"><div class="v num">${v}</div><div class="l">${l}</div></div>`;

// ======================================================================
//  Note 2 — a chat thread on every order / request (text + attachments, never deleted, the CEO can stop it)
// ======================================================================
async function chatGet(type, id, title, pno) {
  const q = () => S.sb.from('chat_threads').select('*').eq('ref_type', type).eq('ref_id', String(id)).maybeSingle();
  let { data } = await q(); if (data) return data;
  const r = await S.sb.from('chat_threads').insert({ ref_type: type, ref_id: String(id), title: title || null, project_no: pno || null }).select().single();
  if (r.data) return r.data; ({ data } = await q()); if (!data) throw r.error || new Error('chat'); return data;
}
// 💬 button in the header of the open dialog (on a phone it floats at the bottom right)
// the same button on a page (fabrication / installation project views)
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
    ${m.body ? `<div class="cm-t">${esc(m.body)}</div>` : ''}${(m.files || []).map((f, i) => `<span class="link" data-cf="${m.id}|${i}">📎 ${esc(f.name || 'file')}</span>${drvA(f.path)}`).join(' ')}${m.sys ? ` <span class="muted">${esc(dtL(m.created_at))}</span>` : ''}</div>`).join('');
  if (!poll) B.innerHTML = html || `<div class="empty">${L('لسه مفيش رسايل — ابدأ المحادثة', 'No messages yet — start the chat')}</div>`;
  else { const e = $('.empty', B); if (e) e.remove(); B.insertAdjacentHTML('beforeend', html); }
  $$('[data-cf]', B).forEach(a => a.onclick = () => { const [mid, i] = a.dataset.cf.split('|'), f = (CHAT.files[mid] || [])[Number(i)]; if (f) downloadPath(f.path, f.name); });
  if (ms.length) { CHAT.last = ms[ms.length - 1].id; B.scrollTop = B.scrollHeight;
    S.sb.from('chat_reads').upsert({ thread_id: t.id, user_id: S.user.id, last_id: CHAT.last }, { onConflict: 'thread_id,user_id' }).then(() => {}); }
}
var chatSend;   // replaced later — see the newer version
async function chatLock() {
  const t = CHAT.t; if (!isCEO() || !t) return;
  let reason = null; if (!t.locked) { reason = await prompt2(L('سبب إيقاف المحادثة (سطر واحد)', 'Reason for stopping the chat (one line)'), ''); if (reason === null) return; }
  const patch = t.locked ? { locked: false, lock_reason: null, locked_by_name: null, locked_at: null } : { locked: true, lock_reason: reason || null, locked_by_name: myName(), locked_at: new Date().toISOString() };
  const { data, error } = await S.sb.from('chat_threads').update(patch).eq('id', t.id).select().single(); if (error) return fail(error);
  await S.sb.from('chat_messages').insert({ thread_id: t.id, sys: true, by: S.user.id, by_name: myName(), body: t.locked ? '🔓 ' + L('المدير فتح المحادثة تاني', 'The CEO reopened the chat') : '🔒 ' + L('المدير أوقف المحادثة', 'The CEO stopped the chat') + (reason ? ' — ' + reason : '') });
  CHAT.t = data; chatLockUI(); chatLoad(true);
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
        <p class="muted">${L('الصواميل', 'Nuts')}: <b>${fmt(nuts)}</b> — ${L('الوردات', 'Washers')}: <b>${fmt(wash)}</b></p>${false ? `<button class="btn green" id="oj-bpr">🛒 ${L('طلب شراء البولتس (جاهز من البولت ليست)', 'Bolts purchase request (ready from the bolt list)')}</button>` : `<div class="muted">🔒 ${L('طلب شراء البولتس بيتفتح بعد موافقة مدير قسم الديتيلنج (Release).', 'The bolts purchase request opens after the detailing manager approves (Release).')}</div>`}`
        : `<div class="muted">${L('ارفع البولت ليست (إكسل تكلا) في خانة Bolt List — مطلوبة قبل التسليم.', 'Upload the Tekla Bolt List (Excel) in the Bolt List box — required before submitting.')}</div>`}`);
      const b = $('#oj-bpr', lastModal().bg); if (b) b.onclick = () => prForm({ category: 'fasteners', dept: 'detailing', project_no: j.project_no, note: `Bolt list — ${j.project_no} Phase ${j.phase || 1} Rev${revS(j.rev)}`, after: () => { b.disabled = true; b.textContent = '✔ ' + L('اتبعت للمشتريات', 'Sent to procurement'); } }, rows);
    } catch (e) { console.warn(e); } }; }

// ======================================================================
//  Notes 3 + 4 — one bank account with a running balance; collections recorded by sales
// ======================================================================
// payment sheet approval: available balance vs requested / approved (live) / remainder
{ const base = openPaySheet; openPaySheet = async function (id) { await base(id); try { await psBankPanel(id); } catch (e) { console.warn(e); } }; }
// collections recorded by sales (or the PM / accounts) on the project
addProjTab('money', () => '💰 ' + L('الفلوس', 'Money'), (el, code) => projMoney(el, code));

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
// SAR / hour — every worker and supervisor (sites and factory)
const otRateOf = (e, role) => role === 'engineer' || e?.is_engineer ? nz(e?.basic_salary || e?.salary) / 30 / 9 : OT_RATE;
// the PM sets the site hours (and optionally the coordinates) when issuing the installation order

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
        body.insertAdjacentHTML('beforeend', `<h3 class="sec">🧾 ${L('مطابقة المصروف مع الإيصال', 'Paid vs slip')}</h3><div>${L('المطلوب', 'Requested')}: <b class="num">${money(d.total)}</b> — ${L('اتحوّل', 'Transferred')}: <b class="num ${Math.abs(paid - nz(d.total)) > 0.5 ? 'neg' : ''}">${money(paid)}</b> ${ls.filter(l => l.slip_path).map((l, i) => `<span class="link" data-ls="${i}">🧾 ${esc(l.slip_ref || '')}</span>${drvA(l.slip_path)}`).join(' ')}</div>
          ${d.paid_checked_by ? `<div class="msg in">✔ ${L('HR طابق', 'HR checked')}: ${esc(d.paid_checked_by)}${d.paid_check_note ? ' — ' + esc(d.paid_check_note) : ''}</div>` : hrRole() ? `<button class="btn green sm" id="dd-chk">✔ ${L('مطابق للإيصال', 'Matches the slip')}</button> <button class="btn red sm" id="dd-nchk">✖ ${L('مش مطابق', 'Does not match')}</button>` : ''}`);
        $$('[data-ls]', body).forEach(a => a.onclick = () => downloadPath(ls.filter(l => l.slip_path)[Number(a.dataset.ls)].slip_path));
        const chk = async ok => { const n = ok ? '' : await prompt2(L('إيه الفرق؟', 'What is the difference?'), ''); if (!ok && !n) return;
          await S.sb.from('labour_dues').update({ paid_checked_by: myName(), paid_check_note: ok ? L('مطابق', 'Matches') : n }).eq('id', id); if (!ok) await notify(['accountant', 'ceo'], `⚠ ${d.ld_no}: ${L('HR: المصروف مش مطابق للإيصال', 'HR: payment does not match the slip')} — ${n}`, { kind: 'acc' }); lastModal().bg?.remove(); openDues(id); };
        if ($('#dd-chk', body)) $('#dd-chk', body).onclick = () => chk(true); if ($('#dd-nchk', body)) $('#dd-nchk', body).onclick = () => chk(false); }
    } catch (e) { console.warn(e); } }; }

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
function sparePR(mc) {
  const m = modal({ title: `🛒 ${L('طلب قطع غيار', 'Spare parts request')} — ${mc.code}`, body: `<p>${esc(mc.name)}</p><div class="field"><label>📷 ${L('صور القطع (اختياري)', 'Photos of the parts (optional)')}</label><input type="file" id="sp-ph" accept="image/*" multiple></div>`, foot: `<button class="btn green" id="sp-go">${L('كمّل البنود ›', 'Continue to the lines ›')}</button>` });
  $('#sp-go', m.el).onclick = () => { const ph = [...$('#sp-ph', m.el).files]; m.close();
    prForm({ category: 'spare_parts', dept: 'maintenance', project_no: 'MNT', props: { machine_id: mc.id, machine: `${mc.code} — ${mc.name}` }, note: `${mc.code} — ${mc.name}`,
      after: async pr => { if (ph.length) await putRefFiles('purchase_requests', pr.id, 'photo', ph, 'MNT', 'procurement'); } }, [{ unit: 'PCS' }]); };
}
{ const base = openPR; openPR = async function (id) { await base(id); try { const fs = await refFiles('purchase_requests', id); if (!fs.length) return; const body = lastModal().body;
    body.insertAdjacentHTML('beforeend', `<div class="po-docs">📷 ${fs.map((f, i) => `<span class="link" data-pph="${i}">${esc(f.name)}</span>${drvA(fileRef(f))}`).join(' ')}</div>`); $$('[data-pph]', body).forEach(a => a.onclick = () => downloadPath(String(fs[Number(a.dataset.pph)].drive_id).replace(/^sb:/, ''), fs[Number(a.dataset.pph)].name)); } catch (e) { /* */ } }; }
// store: spare parts per machine (manual entries + received purchase lines − issued)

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
Object.assign(EN, { 'طلبات المواد الناقصة': 'Missing material requests', 'المواد الناقصة من المواقع': 'Missing material from sites', 'المحادثات': 'Chats', 'رصيد البنك': 'Bank balance', 'الدفعات المحصّلة': 'Collected payments',
  'مراجعة مستحقات العمالة': 'Labour dues review', 'الإنذارات': 'Warnings', 'الماكينات': 'Machines', 'قطع غيار الماكينات': 'Machine spare parts' });
Object.assign(NOTICE_GO, { missing: 'pm_missing', missing_i: 'inst_missing', chat: 'chats', receipt: 'acc_receipts', site_unpaid: 'inst_att_ok', site_late: 'hr_alerts', ld_hr: 'hr_dues', mnt_fix: 'fab_machines', mnt_bd: 'mnt_machines' });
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
