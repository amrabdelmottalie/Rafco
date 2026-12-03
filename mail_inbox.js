/* RAFCO ERP — Home — inbox and mail
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from r4a.js ──
function paintBadges() {
  const n = INBOX; if (!n.items) return;
  for (const k of Object.keys(MODULES)) { const t = $(`.tile[data-m="${k}"]`); if (!t) continue;
    let bd = $('.badge', t); if (!bd) { bd = document.createElement('span'); bd.className = 'badge'; t.appendChild(bd); } bd.textContent = n[k] || ''; bd.style.display = n[k] ? '' : 'none'; }
  const ib = $('#nav-links a[data-p="inbox"] .t'); if (ib) ib.innerHTML = L('صندوق الوارد', 'Inbox') + (n.items.length ? ` <span class="badge in-nav">${n.items.length}</span>` : '');
}

// ── from r12.js ──
async function pageInbox() {
  await refreshInbox(true);
  const mn = k => k === 'admin' ? 'CEO' : MODULES[k] ? L(MODULES[k].ar, MODULES[k].en) : k;
  $('#page').innerHTML = `<div class="page-head"><h1>Inbox</h1></div>
    ${INBOX.items.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('التاريخ والوقت', 'Date & time')}</th><th>${L('القسم', 'Module')}</th><th>${L('رقم المشروع', 'Project No.')}</th><th>${L('المطلوب', 'To do')}</th></tr></thead><tbody>
    ${INBOX.items.map((i, k) => `<tr data-k="${k}" style="cursor:pointer"><td class="num" style="white-space:nowrap">${i[5] ? esc(dtShort(i[5])) : `<span class="pill ret">${L('مفتوح', 'Open')}</span>`}</td><td>${esc(mn(i[0]))}</td><td><b class="ltr">${esc(i[1])}</b></td><td>${i[3] === 'notice' ? '🔔 ' : ''}${esc(i[2])}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty">${L('مفيش حاجة مستنياك ✔', 'Nothing waiting for you ✔')}</div>`}`;
  $$('tr[data-k]').forEach(tr => tr.onclick = () => openByCode(INBOX.items[Number(tr.dataset.k)]));
}
{ const base = paintBadges; paintBadges = function () { base(); const ib = $('#nav-links a[data-p="inbox"] .t'); if (ib) ib.innerHTML = 'Inbox' + (INBOX.items?.length ? ` <span class="badge in-nav">${INBOX.items.length}</span>` : ''); }; }
async function pageMail() {
  $('#page').innerHTML = `<div class="page-head"><h1>✉ RAFCO Mail</h1><div class="grow"></div><span id="ml-acc" class="muted"></span></div><div id="ml"><div class="loading">…</div></div>`;
  let st; try { st = await mailCall('status'); } catch (e) { $('#ml').innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  if (!st.linked) return mailSetup(st);
  $('#ml-acc').innerHTML = `${esc(st.email)} · <span class="link" id="ml-sig">✍ ${L('التوقيع', 'Signature')}</span> · <span class="link" id="ml-un">${L('فك الربط', 'Unlink')}</span>`;
  $('#ml-sig').onclick = () => { const m = modal({ title: '✍ Signature', body: `<textarea id="sg" rows="6" style="width:100%">${esc(st.signature || '')}</textarea>`, foot: `<button class="btn green" id="sg-ok">${L('حفظ', 'Save')}</button>` });
    $('#sg-ok', m.el).onclick = async () => { try { await mailCall('signature', { signature: $('#sg', m.el).value }); st.signature = $('#sg', m.el).value; m.close(); toast('✔'); } catch (e) { fail(e); } }; };
  $('#ml-un').onclick = async () => { if (await confirmBox(L('فك ربط الإيميل من البرنامج؟', 'Unlink the mailbox from the ERP?'))) { await mailCall('unlink'); pageMail(); } };
  S._mailSig = st.signature || ''; MB.selfAddr = st.email;
  $('#ml').innerHTML = `<div class="mail"><div class="mf" id="ml-f"></div><div class="ml"><div style="display:flex;gap:6px;padding:6px"><button class="btn green sm" id="ml-new">✉ New mail</button><input type="search" id="ml-q" placeholder="${L('بحث', 'Search')}" style="flex:1" value="${esc(MB.q)}"></div><div id="ml-l"></div></div><div class="mv" id="ml-v"><div class="empty">${L('اختار رسالة', 'Select a message')}</div></div></div>`;
  $('#ml-new').onclick = () => mailCompose({});
  $('#ml-q').addEventListener('keydown', e => { if (e.key === 'Enter') { MB.q = e.target.value.trim(); MB.page = 0; mailList(); } });
  await mailFolders(); await mailList();
}
function mailSetup(st) {
  $('#ml').innerHTML = `<div class="card" style="max-width:560px"><h3 class="sec" style="margin-top:0">🔗 ${L('اربط إيميل الشركة', 'Link your company e-mail')}</h3>
    <p class="muted">${L('مرة واحدة بس. الباسورد بتكتبه إنت، وبيتحفظ مشفّر على السيرفر ومحدش يقدر يشوفه.', 'Once only. You type your password; it is stored encrypted on the server and nobody can read it.')}</p>
    <div class="form-grid"><div class="field span2"><label>E-mail *</label><input id="ms-e" class="ltr" value="${esc(st.suggest || '')}" placeholder="name@rafcosteel-sa.com"></div><div class="field span2"><label>Password *</label><input id="ms-p" type="password" autocomplete="current-password"></div>
      <details class="span2"><summary class="muted">${L('إعدادات متقدمة', 'Advanced')}</summary><div class="form-grid"><div class="field"><label>IMAP</label><input id="ms-ih" class="ltr" value="${esc(st.defaults.imap_host)}"></div><div class="field"><label>Port</label><input id="ms-ip" value="${st.defaults.imap_port}"></div>
        <div class="field"><label>SMTP</label><input id="ms-sh" class="ltr" value="${esc(st.defaults.smtp_host)}"></div><div class="field"><label>Port</label><input id="ms-sp" value="${st.defaults.smtp_port}"></div></div></details></div>
    <button class="btn green" id="ms-ok">🔗 ${L('اربط', 'Link')}</button> <span class="muted" id="ms-st"></span></div>`;
  $('#ms-ok').onclick = async () => { const b = $('#ms-ok'); b.disabled = true; $('#ms-st').textContent = L('بيجرب الدخول…', 'Testing the login…');
    try { await mailCall('setup', { email: $('#ms-e').value.trim(), password: $('#ms-p').value, imap_host: $('#ms-ih').value.trim(), imap_port: Number($('#ms-ip').value), smtp_host: $('#ms-sh').value.trim(), smtp_port: Number($('#ms-sp').value) }); $('#ms-p').value = ''; toast(L('اتربط ✔', 'Linked ✔')); pageMail(); }
    catch (e) { $('#ms-st').textContent = '✖ ' + (/AUTH/.test(e.message) ? L('الإيميل أو الباسورد غلط', 'Wrong e-mail or password') : e.message); b.disabled = false; } };
}
async function mailFolders() { try { MB.folders = (await mailCall('folders')).folders || []; } catch (e) { MB.folders = [{ path: 'INBOX', name: 'Inbox', unseen: 0 }]; }
  const order = f => ['\\Inbox', '\\Sent', '\\Drafts', '\\Junk', '\\Trash'].indexOf(f.path === 'INBOX' ? '\\Inbox' : f.special) + 1 || 9;
  MB.folders.sort((a, b) => order(a) - order(b) || a.path.localeCompare(b.path));
  $('#ml-f').innerHTML = MB.folders.map(f => `<a data-mf="${esc(f.path)}" class="${f.path === MB.folder ? 'active' : ''}"><span>${esc(fName(f))}</span>${f.unseen ? `<b>${f.unseen}</b>` : ''}</a>`).join('');
  $$('[data-mf]').forEach(a => a.onclick = () => { MB.folder = a.dataset.mf; MB.page = 0; MB.q = ''; $('#ml-q').value = ''; $$('[data-mf]').forEach(x => x.classList.toggle('active', x === a)); mailList(); }); }
async function mailList() {
  const el = $('#ml-l'); el.innerHTML = '<div class="loading">…</div>';
  try { const r = await mailCall('list', { folder: MB.folder, page: MB.page, q: MB.q || undefined }); MB.items = r.items || [];
    el.innerHTML = MB.items.map(m => `<div class="mi ${m.seen ? '' : 'unread'}" data-mu="${m.uid}"><div style="display:flex;gap:6px"><b style="flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${esc(/sent/i.test(MB.folder) ? 'To: ' + who(m.to) : who(m.from))}</b><span class="muted" style="font-size:11px">${esc(dtShort(m.date))}</span></div>
      <div class="s">${m.flagged ? '🚩 ' : ''}${m.att ? '📎 ' : ''}${esc(m.subject || '(no subject)')}</div></div>`).join('') + `<div style="display:flex;justify-content:space-between;padding:6px">${MB.page ? '<span class="link" id="ml-pv">‹ ' + L('الأحدث', 'Newer') + '</span>' : '<span></span>'}<span class="muted">${r.total || 0}</span>${(MB.page + 1) * 50 < (r.total || 0) ? '<span class="link" id="ml-nx">' + L('الأقدم', 'Older') + ' ›</span>' : '<span></span>'}</div>`;
    $$('[data-mu]', el).forEach(d => d.onclick = () => { $$('.mi', el).forEach(x => x.classList.toggle('active', x === d)); d.classList.remove('unread'); mailOpen(Number(d.dataset.mu)); });
    $('#ml-pv')?.addEventListener('click', () => { MB.page--; mailList(); }); $('#ml-nx')?.addEventListener('click', () => { MB.page++; mailList(); });
  } catch (e) { el.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; } }
async function mailOpen(uid) {
  const v = $('#ml-v'); v.innerHTML = '<div class="loading">…</div>';
  try { const m = await mailCall('get', { folder: MB.folder, uid }); MB.sel = m;
    const projs = (S.projects || []).map(p => p.project_no);
    v.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px"><button class="btn ghost sm" data-ma="reply">↩ Reply</button><button class="btn ghost sm" data-ma="all">↩↩ Reply all</button><button class="btn ghost sm" data-ma="fwd">↪ Forward</button>
        <button class="btn ghost sm" data-ma="unread">✉ ${L('مش مقروء', 'Unread')}</button><button class="btn ghost sm" data-ma="flag">🚩 Flag</button><select id="mv-to"><option value="">${L('نقل لـ…', 'Move to…')}</option>${MB.folders.filter(f => f.path !== MB.folder).map(f => `<option value="${esc(f.path)}">${esc(fName(f))}</option>`).join('')}</select>
        <button class="btn red sm" data-ma="del">🗑</button><select id="mv-pj"><option value="">📁 ${L('اربط بمشروع', 'Link to project')}</option>${projs.map(p => `<option>${esc(p)}</option>`).join('')}</select></div>
      <h3 style="margin:4px 0">${esc(m.subject || '(no subject)')}</h3><div class="muted">From: <b>${esc(who(m.from))}</b> &lt;${esc((m.from[0] || {}).address || '')}&gt; — ${esc(dtShort(m.date))}<br>To: ${esc(who(m.to))}${m.cc?.length ? '<br>Cc: ' + esc(who(m.cc)) : ''}</div>
      ${m.attachments.filter(a => !mlInline(a)).length ? `<div style="margin:8px 0">${m.attachments.filter(a => !mlInline(a)).map(a => `<span class="pill gray link" data-at="${a.i}">📎 ${esc(a.name)} (${fmt(a.size / 1024, 0)} KB)</span>`).join(' ')}</div>` : ''}
      <iframe id="mv-b" sandbox="allow-popups" style="width:100%;height:60vh;border:1px solid var(--line);border-radius:6px;background:#fff"></iframe>`;
    $('#mv-b', v).srcdoc = m.html ? m.html : `<pre style="white-space:pre-wrap;font-family:Segoe UI,Arial">${esc(m.text || '')}</pre>`;
    $$('[data-at]', v).forEach(a => a.onclick = async () => { try { const x = await mailCall('att', { folder: MB.folder, uid, i: Number(a.dataset.at) }); const bl = new Blob([Uint8Array.from(atob(x.data), c => c.charCodeAt(0))], { type: x.type });
      const u = URL.createObjectURL(bl); const k = document.createElement('a'); k.href = u; k.download = x.name; document.body.appendChild(k); k.click(); k.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { fail(e); } });
    const act = async (a) => { try {
      if (a === 'reply' || a === 'all' || a === 'fwd') return mailCompose({ mode: a, src: m });
      if (a === 'unread') await mailCall('flag', { folder: MB.folder, uid, flag: 'seen', on: false });
      if (a === 'flag') await mailCall('flag', { folder: MB.folder, uid, flag: 'flagged', on: true });
      if (a === 'del') { if (!(await confirmBox(L('مسح الرسالة؟', 'Delete the message?')))) return; await mailCall('delete', { folder: MB.folder, uid }); v.innerHTML = ''; }
      toast('✔'); mailList(); mailFolders(); } catch (e) { fail(e); } };
    $$('[data-ma]', v).forEach(b => b.onclick = () => act(b.dataset.ma));
    $('#mv-to', v).onchange = async e => { if (!e.target.value) return; try { await mailCall('move', { folder: MB.folder, uid, to: e.target.value }); v.innerHTML = ''; mailList(); mailFolders(); } catch (x) { fail(x); } };
    $('#mv-pj', v).onchange = async e => { if (!e.target.value) return; await S.sb.from('mail_links').insert({ user_id: S.user.id, message_id: m.mid, project_no: e.target.value, subject: m.subject, direction: 'in', addr: (m.from[0] || {}).address || '' });
      await logEvent({ pcode: e.target.value }, 'note', `✉ ${m.subject} — ${who(m.from)}`); toast(L('اتربطت بالمشروع ✔', 'Linked to the project ✔')); };
  } catch (e) { v.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; } }

// ── from r13.js ──
const ML = { folder: 'INBOX', q: '', items: [], n: 0, conv: false, sel: null, linked: false, timer: null, more: true };
const mlLay = () => { try { return JSON.parse(localStorage.getItem('rafcoMailLayout') || '{}'); } catch (e) { return {}; } };
const mlSave = o => { try { localStorage.setItem('rafcoMailLayout', JSON.stringify({ ...mlLay(), ...o })); } catch (e) { /* */ } };
const isSentF = f => /sent/i.test(f || '') || (ML.fs || []).find(x => x.folder === f)?.special === '\\Sent';
const fLabel = f => ({ '\\Inbox': 'Inbox', '\\Sent': 'Sent', '\\Drafts': 'Drafts', '\\Junk': 'Junk / Spam', '\\Trash': 'Trash', '\\Archive': 'Archive' }[f.special] || (f.folder === 'INBOX' ? 'Inbox' : /spam/i.test(f.folder) ? 'Spam' : f.name || String(f.folder).split(/[./]/).pop()));
const fIco = f => ({ '\\Inbox': '📥', '\\Sent': '📤', '\\Drafts': '📝', '\\Junk': '🚫', '\\Trash': '🗑', '\\Archive': '🗄' }[f.special] || (/spam/i.test(f.folder) ? '🚫' : '📁'));
async function mlSync(folder, quiet) { try { await mailCall('sync', { folder: folder || ML.folder }); } catch (e) { if (!quiet) console.warn(e); return false; } return true; }
pageMail = async function () {
  clearInterval(ML.timer);
  $('#page').innerHTML = `<div class="page-head mlh"><h1>✉ RAFCO Mail</h1><div class="grow"></div><span id="ml-acc" class="muted"></span></div><div id="ml"><div class="loading">…</div></div>`;
  let st; try { st = await mailCall('status'); } catch (e) { $('#ml').innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  if (!st.linked) return mailSetup(st);
  ML.linked = true; S._mailSig = st.signature || ''; MB.selfAddr = st.email; ML.email = st.email;
  $('#ml-acc').innerHTML = `${esc(st.email)} · <span class="link" id="ml-sig">✍ ${L('التوقيع', 'Signature')}</span> · <span class="link" id="ml-un">${L('فك الربط', 'Unlink')}</span>`;
  $('#ml-sig').onclick = () => mlSignature(); $('#ml-un').onclick = async () => { if (await confirmBox(L('فك ربط الإيميل من البرنامج؟', 'Unlink the mailbox from the ERP?'))) { await mailCall('unlink'); ML.linked = false; pageMail(); } };
  const lay = mlLay(); ML.conv = !!lay.conv;
  $('#ml').innerHTML = `<div class="mail2 ${lay.nofold ? 'nofold' : ''}" id="ml2" style="--fw:${lay.fw || 210}px;--lw:${lay.lw || 400}px">
    <div class="mf2" id="ml-f"></div><div class="mres" data-r="fw"></div>
    <div class="ml2"><div class="ml-bar"><button class="btn ghost sm" id="ml-fold" title="${L('الفولدرات', 'Folders')}">☰</button><button class="btn green sm" id="ml-new">✉ ${L('رسالة جديدة', 'New mail')}</button>
        <input type="search" id="ml-q" placeholder="🔍 ${L('بحث (الموضوع / المرسل)', 'Search (subject / sender)')}" value="${esc(ML.q)}"><button class="btn ghost sm" id="ml-sync" title="${L('تحديث', 'Refresh')}">⟳</button>
        <label class="chk sm" title="${L('تجميع المحادثات', 'Group conversations')}"><input type="checkbox" id="ml-cv" ${ML.conv ? 'checked' : ''}> 💬</label></div>
      <div class="ml-st muted" id="ml-st"></div><div class="ml-list" id="ml-l"></div></div><div class="mres" data-r="lw"></div>
    <div class="mv2" id="ml-v"><div class="empty">${L('اختار رسالة', 'Select a message')}</div></div></div>`;
  mlResizers(); $('#ml-new').onclick = () => mailCompose({});
  $('#ml-fold').onclick = () => { const w = $('#ml2'); w.classList.toggle('nofold'); mlSave({ nofold: w.classList.contains('nofold') }); };
  $('#ml-cv').onchange = e => { ML.conv = e.target.checked; mlSave({ conv: ML.conv }); mlList(true); };
  let qt; $('#ml-q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { ML.q = e.target.value.trim(); mlList(true); }, 250); });
  $('#ml-sync').onclick = async () => { $('#ml-st').textContent = L('بيحدّث…', 'Refreshing…'); await mlSync(ML.folder); await mlFolders(); await mlList(true); $('#ml-st').textContent = ''; };
  await mlFolders(); await mlList(true);
  $('#ml-st').textContent = L('بيجيب الجديد…', 'Getting new mail…');
  mlSync(ML.folder).then(async ok => { if (S.page !== 'mail') return; $('#ml-st').textContent = ok ? '' : L('السيرفر مش بيرد دلوقتي — ده آخر نسخة محفوظة', 'The mail server is not answering — this is the last saved copy'); await mlFolders(); await mlList(true, true); });
  ML.timer = setInterval(async () => { if (S.page !== 'mail') return clearInterval(ML.timer); if (await mlSync(ML.folder, true)) { await mlFolders(); await mlList(true, true); } }, 60000);
};
function mlResizers() {
  $$('.mres').forEach(h => h.onmousedown = e => { e.preventDefault(); const w = $('#ml2'), k = h.dataset.r, x0 = e.clientX, v0 = parseInt(getComputedStyle(w).getPropertyValue('--' + k)) || 300, rtl = getComputedStyle(w).direction === 'rtl';
    const mv = ev => { const d = (ev.clientX - x0) * (rtl ? -1 : 1); w.style.setProperty('--' + k, Math.max(k === 'fw' ? 140 : 260, Math.min(700, v0 + d)) + 'px'); };
    const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); mlSave({ [k]: parseInt(w.style.getPropertyValue('--' + k)) }); };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); });
}
async function mlFolders() {
  const fs = await fetchAll(() => S.sb.from('mail_fstate').select('*').eq('user_id', S.user.id)).catch(() => []); ML.fs = fs.length ? fs : [{ folder: 'INBOX', special: '\\Inbox', unseen: 0 }];
  const order = f => ['\\Inbox', '\\Sent', '\\Drafts', '\\Junk', '\\Trash'].indexOf(f.folder === 'INBOX' ? '\\Inbox' : f.special) + 1 || (/spam/i.test(f.folder) ? 4 : 9);
  ML.fs.sort((a, b) => order(a) - order(b) || String(a.folder).localeCompare(b.folder));
  const el = $('#ml-f'); if (!el) return;
  el.innerHTML = ML.fs.map(f => `<a data-mf="${esc(f.folder)}" class="${f.folder === ML.folder ? 'active' : ''}"><span>${fIco(f)} ${esc(fLabel(f))}</span>${f.unseen ? `<b>${f.unseen}</b>` : ''}</a>`).join('');
  $$('[data-mf]', el).forEach(a => a.onclick = async () => { ML.folder = a.dataset.mf; ML.q = ''; $('#ml-q').value = ''; $$('[data-mf]', el).forEach(x => x.classList.toggle('active', x === a)); if ($('#ml2')?.classList.contains('mob')) $('#ml2').classList.add('nofold');
    await mlList(true); mlSync(ML.folder, true).then(async () => { await mlFolders(); await mlList(true, true); }); });
  mlBadge();
}
const ML_COLS = 'folder,uid,mid,subject,from_name,from_addr,to_list,date,seen,flagged,answered,att,tkey';
async function mlList(reset, keep) {
  const el = $('#ml-l'); if (!el) return; if (reset) { if (!keep) { ML.items = []; el.scrollTop = 0; } ML.n = 0; ML.more = true; }
  const per = 120, from = reset ? 0 : ML.items.length;
  let b = S.sb.from('mail_msgs').select(ML_COLS).eq('user_id', S.user.id).eq('folder', ML.folder).order('date', { ascending: false }).range(from, from + per - 1);
  if (ML.q) { const k = ML.q.replace(/[%,()]/g, ' '); b = b.or(`subject.ilike.%${k}%,from_name.ilike.%${k}%,from_addr.ilike.%${k}%`); }
  const { data, error } = await b; if (error) { el.innerHTML = `<div class="msg err">${esc(error.message)}</div>`; return; }
  ML.items = reset ? (data || []) : ML.items.concat(data || []); ML.more = (data || []).length === per;
  mlDraw();
}
function mlDraw() {
  const el = $('#ml-l'); if (!el) return; const sent = isSentF(ML.folder);
  let rows = ML.items; if (ML.conv) { const g = new Map(); rows.forEach(m => { const k = m.tkey || m.uid; if (!g.has(k)) g.set(k, { ...m, n: 1, unseen: m.seen ? 0 : 1 }); else { const x = g.get(k); x.n++; if (!m.seen) x.unseen++; } }); rows = [...g.values()]; }
  const who2 = m => sent ? 'To: ' + (m.to_list || []).map(x => x.name || x.address).join(', ') : (m.from_name || m.from_addr || '');
  el.innerHTML = rows.map(m => `<div class="mi2 ${m.seen && !m.unseen ? '' : 'unread'} ${ML.sel && ML.sel.uid === m.uid ? 'active' : ''}" data-mu="${m.uid}"><div class="mi-a"><b>${esc(who2(m))}</b>${m.n > 1 ? ` <span class="pill gray">${m.n}</span>` : ''}<span class="mi-d">${esc(dtShort(m.date))}</span></div>
      <div class="mi-s">${m.flagged ? '🚩 ' : ''}${m.att ? '📎 ' : ''}${m.answered ? '↩ ' : ''}${esc(m.subject || '(no subject)')}</div></div>`).join('')
    + (ML.more ? `<div class="mi-more"><span class="link" id="ml-mr">${L('المزيد…', 'More…')}</span></div>` : `<div class="mi-more"><span class="link" id="ml-old">⤓ ${L('هات الرسايل الأقدم من السيرفر', 'Load older mails from the server')}</span></div>`)
    + (!rows.length ? `<div class="empty">${ML.q ? L('مفيش نتايج في المحفوظ — ', 'No results in the saved copy — ') + `<span class="link" id="ml-deep">${L('دوّر على السيرفر', 'search the server')}</span>` : L('مفيش رسايل', 'No messages')}</div>` : '');
  $$('[data-mu]', el).forEach(d => d.onclick = () => { const m = ML.items.find(x => x.uid === Number(d.dataset.mu)); $$('.mi2', el).forEach(x => x.classList.toggle('active', x === d)); d.classList.remove('unread'); mlOpen(m); });
  $('#ml-mr', el)?.addEventListener('click', () => mlList(false));
  $('#ml-old', el)?.addEventListener('click', async e => { e.target.textContent = L('بيجيب…', 'Loading…'); const min = Math.min(...ML.items.map(x => x.uid)); try { await mailCall('more', { folder: ML.folder, before: isFinite(min) ? min : undefined, n: 300 }); } catch (x) { fail(x); } mlList(true, true); });
  $('#ml-deep', el)?.addEventListener('click', async () => { try { const r = await mailCall('list', { folder: ML.folder, q: ML.q, per: 100 }); ML.items = (r.items || []).map(m => ({ folder: ML.folder, uid: m.uid, subject: m.subject, from_name: m.from[0]?.name, from_addr: m.from[0]?.address, to_list: m.to, date: m.date, seen: m.seen, flagged: m.flagged, att: m.att })); ML.more = false; mlDraw(); } catch (x) { fail(x); } });
  el.onscroll = () => { if (ML.more && !ML._ld && el.scrollTop + el.clientHeight > el.scrollHeight - 200) { ML._ld = true; mlList(false).finally(() => { ML._ld = false; }); } };
}
async function mlBody(m) {
  const { data: c } = await S.sb.from('mail_msgs').select('*').eq('user_id', S.user.id).eq('folder', m.folder || ML.folder).eq('uid', m.uid).maybeSingle();
  if (c && (c.body_html || (c.body_text && !c.body_drive)) && c.atts) {   // 2.19: an archived message (body_drive) comes whole from the Drive via 'get' if (!c.seen) { mailCall('flag', { folder: c.folder, uid: c.uid, flag: 'seen', on: true }).then(mlFolders).catch(() => {}); c.seen = true; }
    return { ...c, html: c.body_html, text: c.body_text, attachments: c.atts || [], from: [{ name: c.from_name, address: c.from_addr }], to: c.to_list || [], cc: c.cc_list || [], references: c.refs }; }
  const g = await mailCall('get', { folder: m.folder || ML.folder, uid: m.uid }); mlFolders(); return { ...g, folder: m.folder || ML.folder, uid: m.uid, subject: g.subject, mid: g.mid };
}
async function mlOpen(m, conv) {
  const v = $('#ml-v'); v.innerHTML = '<div class="loading">…</div>'; $('#ml2')?.classList.add('reading');
  try {
    let thread = [m]; if (ML.conv && m.tkey) { const { data } = await S.sb.from('mail_msgs').select(ML_COLS).eq('user_id', S.user.id).eq('tkey', m.tkey).order('date', { ascending: true }).limit(30); if ((data || []).length > 1) thread = data; }
    const last = thread[thread.length - 1]; const b = await mlBody(last); MB.sel = ML.sel = { ...b, folder: last.folder, uid: last.uid };
    const guess = pjGuess(b.subject);
    v.innerHTML = `<div class="mv-bar"><button class="btn ghost sm mv-back">‹ ${L('رجوع', 'Back')}</button><button class="btn ghost sm" data-ma="reply">↩ Reply</button><button class="btn ghost sm" data-ma="all">↩↩ Reply all</button><button class="btn ghost sm" data-ma="fwd">↪ Forward</button>
        <button class="btn ghost sm" data-ma="unread" title="${L('مش مقروء', 'Unread')}">✉</button><button class="btn ghost sm" data-ma="flag" title="Flag">🚩</button><button class="btn ghost sm" data-ma="spam" title="${L('سبام', 'Spam')}">🚫</button><button class="btn red sm" data-ma="del" title="${L('مسح', 'Delete')}">🗑</button>
        <select id="mv-to"><option value="">${L('نقل لـ…', 'Move to…')}</option>${(ML.fs || []).filter(f => f.folder !== b.folder).map(f => `<option value="${esc(f.folder)}">${esc(fLabel(f))}</option>`).join('')}</select>
        <button class="btn ghost sm" data-ma="full" title="${L('ملء الشاشة', 'Full screen')}">⛶</button></div>
      <h3 class="mv-s">${esc(b.subject || '(no subject)')}</h3>
      <div class="mv-pj">📁 <select id="mv-pj"><option value="">${L('اربط بمشروع…', 'Link to a project…')}</option>${(S.projects || []).map(p => `<option value="${esc(p.project_no)}" ${p.project_no === guess ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name || '')}</option>`).join('')}</select>
        <button class="btn ghost sm" id="mv-link">🔗 ${L('اربط', 'Link')}</button>${(b.attachments || []).some(a => !mlInline(a)) ? `<button class="btn green sm" id="mv-save">💾 ${L('احفظ المرفقات على المشروع', 'Save attachments to the project')}</button>` : ''}</div>
      ${thread.length > 1 ? `<div class="mv-th">${thread.slice(0, -1).map((t, i) => `<div class="mv-old" data-ti="${i}"><b>${esc(t.from_name || t.from_addr || '')}</b> <span class="muted">${esc(dtShort(t.date))}</span> — <span class="muted">${esc(t.subject || '')}</span></div>`).join('')}</div>` : ''}
      <div class="mv-hd"><b>${esc((b.from[0] || {}).name || '')}</b> &lt;${esc((b.from[0] || {}).address || '')}&gt; <span class="muted">— ${esc(dtShort(b.date))}</span><br><span class="muted">To: ${esc((b.to || []).map(x => x.name || x.address).join(', '))}${(b.cc || []).length ? ' · Cc: ' + esc(b.cc.map(x => x.name || x.address).join(', ')) : ''}</span></div>
      ${(b.attachments || []).filter(a => !mlInline(a)).length ? `<div class="mv-att">${b.attachments.filter(a => !mlInline(a)).map(a => `<span class="pill gray link" data-at="${a.i}">📎 ${esc(a.name)} <span class="muted">${fmt(a.size / 1024, 0)} KB</span></span>`).join(' ')}</div>` : ''}
      <iframe id="mv-b" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>`;
    const fr = $('#mv-b', v); fr.srcdoc = `<base target="_blank"><style>body{font-family:Segoe UI,Tahoma,Arial;font-size:14px;margin:12px;color:#111;word-wrap:break-word}img{max-width:100%;height:auto}</style>` + (b.html || `<pre style="white-space:pre-wrap;font-family:inherit">${esc(b.text || '')}</pre>`);
    fr.onload = () => { try { fr.style.height = Math.max(300, fr.contentDocument.body.scrollHeight + 40) + 'px'; } catch (e) { /* */ } };
    $$('.mv-old', v).forEach(d => d.onclick = () => { ML.conv = false; mlOpen(thread[Number(d.dataset.ti)]); ML.conv = !!mlLay().conv; });
    $('.mv-back', v).onclick = () => { $('#ml2')?.classList.remove('reading', 'full'); };
    $$('[data-at]', v).forEach(a => a.onclick = async () => { try { const x = await mailCall('att', { folder: ML.sel.folder, uid: ML.sel.uid, i: Number(a.dataset.at) }); const bl = new Blob([Uint8Array.from(atob(x.data), c => c.charCodeAt(0))], { type: x.type });
      const u = URL.createObjectURL(bl); const k = document.createElement('a'); k.href = u; k.download = x.name; document.body.appendChild(k); k.click(); k.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { fail(e); } });
    const S0 = ML.sel, act = async a => { try {
      if (a === 'full') return $('#ml2').classList.toggle('full');
      if (['reply', 'all', 'fwd'].includes(a)) return mailCompose({ mode: a, src: { ...S0, from: S0.from || [], to: S0.to || [], cc: S0.cc || [], attachments: S0.attachments || [] } });
      if (a === 'unread') await mailCall('flag', { folder: S0.folder, uid: S0.uid, flag: 'seen', on: false });
      if (a === 'flag') await mailCall('flag', { folder: S0.folder, uid: S0.uid, flag: 'flagged', on: !m.flagged });
      if (a === 'spam') { const j = (ML.fs || []).find(f => f.special === '\\Junk') || (ML.fs || []).find(f => /spam|junk/i.test(f.folder)); if (!j) return toast(L('مفيش فولدر سبام', 'No spam folder'), true); await mailCall('move', { folder: S0.folder, uid: S0.uid, to: j.folder }); v.innerHTML = ''; }
      if (a === 'del') { if (!(await confirmBox(L('مسح الرسالة؟', 'Delete the message?')))) return; await mailCall('delete', { folder: S0.folder, uid: S0.uid }); v.innerHTML = ''; }
      toast('✔'); await mlFolders(); await mlList(true, true); } catch (e) { fail(e); } };
    $$('[data-ma]', v).forEach(x => x.onclick = () => act(x.dataset.ma));
    $('#mv-to', v).onchange = async e => { if (!e.target.value) return; try { await mailCall('move', { folder: S0.folder, uid: S0.uid, to: e.target.value }); v.innerHTML = ''; await mlFolders(); await mlList(true, true); } catch (x) { fail(x); } };
    $('#mv-link', v).onclick = async () => { const p = $('#mv-pj', v).value; if (!p) return toast(L('اختار المشروع', 'Choose the project'), true);
      await S.sb.from('mail_links').insert({ user_id: S.user.id, message_id: S0.mid, project_no: p, subject: S0.subject, direction: isSentF(S0.folder) ? 'out' : 'in', addr: (S0.from[0] || {}).address || '' });
      await logEvent({ pcode: p }, 'note', `✉ ${S0.subject} — ${(S0.from[0] || {}).name || (S0.from[0] || {}).address || ''}`); toast(L('اتربطت بالمشروع ✔', 'Linked to the project ✔')); };
    $('#mv-save', v)?.addEventListener('click', () => mlSaveAtts(S0, $('#mv-pj', v).value));
  } catch (e) { v.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
const ML_DEST = [['rfq', L('ملفات العميل (Client Files)', 'Client Files')], ['quotation', L('الكوتيشن', 'Quotation')], ['contract', L('العقد / أمر الشراء من العميل', 'Contract / client PO')], ['procurement', L('المشتريات (عروض الموردين / أوامر الشراء)', 'Procurement (supplier offers / POs)')],
  ['design', L('التصميم', 'Design')], ['detailing', L('الديتيلنج', 'Detailing')], ['qa', 'QA / QC'], ['accounts', L('الحسابات (فواتير)', 'Accounts (invoices)')], ['project', L('عام على المشروع', 'General — project')]];
function mlSaveAtts(src, pj) {
  const atts = (src.attachments || []).filter(a => !mlInline(a));
  const m = modal({ title: `💾 ${L('احفظ المرفقات على مشروع', 'Save attachments to a project')}`, body: `<div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')} *</label><select id="sa-p"><option value=""></option>${(S.projects || []).map(p => `<option value="${esc(p.project_no)}" ${p.project_no === pj ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name || '')}</option>`).join('')}</select></div>
      <div class="field span2"><label>${L('الفولدر', 'Folder')} *</label><select id="sa-f">${ML_DEST.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></div></div>
      <div class="chks col">${atts.map(a => `<label class="chk"><input type="checkbox" data-sa="${a.i}" checked> 📎 ${esc(a.name)} <span class="muted">${fmt(a.size / 1024, 0)} KB</span></label>`).join('')}</div>`, foot: `<button class="btn green" id="sa-ok">💾 ${L('حفظ', 'Save')}</button>` });
  $('#sa-ok', m.el).onclick = async () => { const p = $('#sa-p', m.el).value, f = $('#sa-f', m.el).value, ids = $$('[data-sa]', m.el).filter(x => x.checked).map(x => Number(x.dataset.sa)); if (!p || !ids.length) return toast(L('اختار المشروع والملفات', 'Choose the project and the files'), true);
    const b = $('#sa-ok', m.el); b.disabled = true; b.textContent = L('بيحفظ…', 'Saving…');
    try { const files = []; for (const i of ids) { const x = await mailCall('att', { folder: src.folder, uid: src.uid, i }); files.push(new File([Uint8Array.from(atob(x.data), c => c.charCodeAt(0))], x.name || `file-${i}`, { type: x.type || 'application/octet-stream' })); }
      await attachFiles(p, f, files, { kind: f === 'rfq' ? 'client' : 'mail' });
      await S.sb.from('mail_links').insert({ user_id: S.user.id, message_id: src.mid, project_no: p, subject: src.subject, direction: 'in', addr: (src.from[0] || {}).address || '' });
      await logEvent({ pcode: p }, 'note', `✉ ${L('مرفقات إيميل اتحفظت', 'mail attachments saved')} (${files.length}) → ${ML_DEST.find(x => x[0] === f)[1]} — ${src.subject}`);
      m.close(); toast(`✔ ${files.length} ${L('ملف اتحفظ على', 'files saved to')} ${p}`); } catch (e) { fail(e); b.disabled = false; b.textContent = '💾'; } };
}
function mlSignature() {
  const m = modal({ wide: true, title: '✍ ' + L('التوقيع', 'Signature'), body: `<p class="muted">${L('اكتب التوقيع وضيف صورة (لوجو / توقيع / كارت) بزرار 🖼 أو اسحبها هنا. الصورة بتتصغّر أوتوماتيك.', 'Write the signature and add a picture (logo / signature / card) with 🖼 or drop it here. Pictures are resized automatically.')}</p>
      <div class="redit">${richBar('sg')}<div id="sg" class="rarea" contenteditable="true" dir="auto">${sigHtml(S._mailSig)}</div></div>`, foot: `<button class="btn green" id="sg-ok">${L('حفظ', 'Save')}</button>` });
  const ed = $('#sg', m.el); richWire($('.redit', m.el), ed, { maxImg: 480 });
  $('#sg-ok', m.el).onclick = async () => { const h = ed.innerHTML.trim(); if (h.length > 900000) return toast(L('التوقيع كبير قوي — صغّر الصور', 'The signature is too big — use smaller pictures'), true);
    try { await mailCall('signature', { signature: h }); S._mailSig = h; m.close(); toast('✔'); } catch (e) { fail(e); } };
}
