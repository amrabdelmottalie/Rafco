/* RAFCO ERP — Project management — PM projects, chats
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from flow.js ──
const OST = { issued: 'صادر — لم يبدأ', started: 'جاري', done: 'تم', cancelled: 'ملغي' };
const OCLS = { issued: 'ret', started: 'in', done: 'in', cancelled: 'out' };

// ── from ops.js ──
Object.assign(OST, { issued: 'بدأت — مستنية القسم', started: 'شغّالة', hold: 'هولد ⏸', done: 'خلصت', cancelled: 'ملغية' });
Object.assign(OCLS, { hold: 'out', issued: 'gray' });
async function pagePmProjects() {
  const [ps, os] = await Promise.all([fetchAll(() => S.sb.from('v_projects').select('*').order('created_at', { ascending: false })),
    fetchAll(() => S.sb.from('project_orders').select('project_no,stage,status,progress').neq('status', 'cancelled'))]);
  const rows = ps.filter(p => /^P\d+$/.test(p.project_no) || p.rfq_id);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('المشاريع', 'Projects')}</h1><div class="grow"></div><span class="muted">${L('كل مشروع معتمد بييجي هنا أوتوماتيك بنفس رقمه', 'Every approved order arrives here automatically')}</span></div><div id="pm-grid"></div>`;
  grid($('#pm-grid'), { rows, onRow: p => openProject(p.project_no), footer: true, cols: [
    { key: 'project_no', label: L('رقم المشروع', 'Project No.'), f: p => `<b class="ltr">${esc(p.project_no)}</b>` }, { key: 'name', label: L('المشروع', 'Project') },
    { key: 'client_name', label: L('العميل', 'Client') }, { key: 'pm_name', label: L('مدير المشروع', 'PM') }, { key: 'contract_value', label: L('قيمة العقد', 'Contract'), num: true, sum: true },
    { key: 'stages', label: L('المراحل', 'Stages'), f: p => Object.keys(STAGES).map(s => { const o = os.filter(x => x.project_no === p.project_no && x.stage === s).pop();
      return o ? `<span class="pill ${OCLS[o.status]}" title="${esc(OST[o.status])}">${esc(L(STAGES[s].ar, STAGES[s].en))} ${fmt(o.progress || 0, 0)}%</span>` : ''; }).join(' ') || `<span class="pill ret">${L('بانتظار أوامر', 'Awaiting orders')}</span>` }] });
}

// ── from r5.js ──
{ const tablePm = pagePmProjects;
  pagePmProjects = async function () {
    if (S._pmView === 'table') { await tablePm(); const h = $('#page .page-head'); if (h) { h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="pm-v">▦ ${L('مربعات', 'Cards')}</button>`); $('#pm-v').onclick = () => { S._pmView = 'cards'; go(S.page); }; } return; }
    const [ps, os] = await Promise.all([fetchAll(() => S.sb.from('v_projects').select('*').order('created_at', { ascending: false })), fetchAll(() => S.sb.from('project_orders').select('project_no,stage,status,progress').neq('status', 'cancelled'))]);
    const rows = ps.filter(p => /^P\d+$/.test(p.project_no) || p.rfq_id);
    $('#page').innerHTML = `<div class="page-head"><h1>${L('المشاريع', 'Projects')}</h1><div class="grow"></div><button class="btn ghost" id="pm-v">📋 ${L('جدول', 'Table')}</button></div>
      ${rows.length > 8 ? `<div class="filters"><div><input type="search" id="pm-q" placeholder="${L('بحث برقم أو اسم المشروع أو العميل', 'Search project, name or client')}"></div></div>` : ''}<div class="pcards big" id="pm-c"></div>`;
    $('#pm-v').onclick = () => { S._pmView = 'table'; go(S.page); };
    const draw = (q = '') => { q = q.trim().toLowerCase();
      $('#pm-c').innerHTML = rows.filter(p => !q || [p.project_no, p.name, p.client_name].some(x => String(x || '').toLowerCase().includes(q))).map(p => {
        const ch = Object.keys(STAGES).map(s => { const o = os.filter(x => x.project_no === p.project_no && x.stage === s).pop();
          return o ? `<span class="pill ${OCLS[o.status]}" title="${esc(OST[o.status])}">${esc(L(STAGES[s].ar, STAGES[s].en))} ${fmt(o.progress || 0, 0)}%</span>` : ''; }).join(' ');
        return `<div class="pcard" data-pc="${esc(p.project_no)}"><div class="pc-no ltr">${esc(p.project_no)}</div><div class="pc-nm">${esc(p.name || '')}</div>
          <div class="pc-x">${esc(p.client_name || '')}${p.pm_name ? ' — ' + esc(p.pm_name) : ''}</div><div class="pc-st">${ch || `<span class="pill ret">${L('بانتظار أوامر', 'Awaiting orders')}</span>`}</div></div>`; }).join('') || `<div class="empty">${L('لا يوجد مشاريع', 'No projects')}</div>`;
      $$('[data-pc]', $('#pm-c')).forEach(c => c.onclick = () => openProject(c.dataset.pc)); };
    draw(); if ($('#pm-q')) $('#pm-q').oninput = e => draw(e.target.value);
  };
  PAGES.pmprojects.r = () => pagePmProjects(); }

// ── from r6.js ──
async function chatUnread(tids) {
  if (!tids.length || !S.user?.id) return {};
  const [msgs, reads] = await Promise.all([fetchAll(() => S.sb.from('chat_messages').select('id,thread_id,by').in('thread_id', tids)).catch(() => []),
    fetchAll(() => S.sb.from('chat_reads').select('*').eq('user_id', S.user.id).in('thread_id', tids)).catch(() => [])]);
  const lr = Object.fromEntries(reads.map(r => [r.thread_id, r.last_id])), out = {};
  msgs.forEach(m => { if (m.by !== S.user.id && m.id > (lr[m.thread_id] || 0)) out[m.thread_id] = (out[m.thread_id] || 0) + 1; }); return out;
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

// ── from r7.js ──
{ const base = pageChats; pageChats = async function (pno, el) {
    await base(pno, el); if (!pno || !el) return;
    el.insertAdjacentHTML('afterbegin', `<div class="card"><h3 class="sec" style="margin-top:0">💬 ${L('محادثة مع الإدارات على المشروع ده', 'Chat with the departments on this project')}</h3>
      <div class="dept-chats">${DEPT_CHATS.map(([k, ico, t]) => `<button class="btn ghost" data-dc="${k}">${ico} ${esc(t)}</button>`).join('')}</div></div>
      <h3 class="sec">${L('محادثات الطلبات على المشروع', 'Chats on the project requests')}</h3>`);
    $$('[data-dc]', el).forEach(b => b.onclick = () => { const d = DEPT_CHATS.find(x => x[0] === b.dataset.dc);
      openChat({ type: 'dept:' + d[0], id: pno, title: `${d[1]} ${d[2]} — ${pno}`, pno, to: d[3] }); });
  }; }
{ const base = pagePmProjects; pagePmProjects = async function (...a) { await base(...a);
    const h = $('#page .page-head'); if (h && !$('#pm-old', h)) { h.insertAdjacentHTML('beforeend', `<button class="btn ghost sm" id="pm-old">📦 ${L('أكواد مشاريع المخزن', 'Store project codes')}</button>`); $('#pm-old', h).onclick = () => pageProjects(); } }; }
