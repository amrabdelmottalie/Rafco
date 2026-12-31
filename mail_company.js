/* RAFCO ERP — RAFCO Mail: company mailboxes. The CEO picks an employee's linked mailbox, reads it and sends from it.
   Everything goes through the server function "mail-company", which checks the person and writes the log on every call.
   This view keeps apart from the person's own mail (ML / MB): nothing is saved on the computer, nothing is linked to a project,
   nothing is marked as read, moved or deleted. */
'use strict';
const MCO = { ok: null, uid: null, boxes: [], box: null, folder: 'INBOX', fs: [], items: [], more: false, q: '', sel: null, sig: '', n: 0 };
async function mcoCall(a, body = {}) {
  const { data, error } = await S.sb.functions.invoke('mail-company', { body: { a, ...body } });
  if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) { /* */ } throw new Error(msg); }
  if (data?.error) throw new Error(data.error); return data; }
async function mcoAllowed() {
  if (MCO.uid !== S.user?.id) { MCO.uid = S.user?.id; MCO.ok = null; MCO.box = null; }
  if (MCO.ok === null) { const { data, error } = await S.sb.rpc('mail_company_ok'); if (error) return false; MCO.ok = data === true; }
  return MCO.ok; }

// the line every employee sees on the mail screen, and before linking a mailbox
const mcoNotice = () => `<div class="msg" id="mco-note" style="margin-bottom:8px">ℹ ${L('ده إيميل شركة. إدارة رافكو تقدر تفتحه وتبعت منه من البرنامج، وكل مرة بتتسجل. الباسورد محدش بيشوفه.', 'This is a company mailbox. RAFCO management can open it and send from it in the ERP, and every time is logged. Nobody sees the password.')}</div>`;
{ const base = pageMail; pageMail = async function (...a) {
    MCO.box = null; const r = await base(...a); if (S.page !== 'mail') return r;
    const ok = await mcoAllowed().catch(() => false); if (S.page !== 'mail' || MCO.box) return r;
    if (ok) mcoPicker(); else if (!$('#mco-note')) $('#ml')?.insertAdjacentHTML('beforebegin', mcoNotice());
    return r; }; }

async function mcoPicker() {
  const h = $('#page .page-head'); if (!h || $('#mco-btn')) return;
  h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="mco-btn">👥 ${L('إيميلات الموظفين', 'Employees\' mailboxes')}</button>`);
  $('#mco-btn').onclick = () => mcoPage(); }

async function mcoPage(id) {
  clearInterval(ML.timer); const run = ++MCO.n;
  $('#page').innerHTML = `<div class="page-head mlh"><h1>👥 ${L('إيميلات الموظفين', 'Employees\' mailboxes')}</h1><div class="grow"></div><select id="mco-sel"></select><button class="btn ghost" id="mco-log">🧾 ${L('السجل', 'Log')}</button><button class="btn ghost" id="mco-me">‹ ${L('إيميلي', 'My mail')}</button></div><div id="mco"><div class="loading">…</div></div>`;
  $('#mco-me').onclick = () => pageMail(); $('#mco-log').onclick = () => mcoLog();
  let r; try { r = await mcoCall('boxes'); } catch (e) { if (run === MCO.n && $('#mco')) $('#mco').innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  if (run !== MCO.n || !$('#mco')) return;
  MCO.boxes = r.boxes; MCO.office = r.office; const s = $('#mco-sel');
  s.innerHTML = `<option value="">${L('اختار الموظف…', 'Choose the employee…')}</option>` + r.boxes.map(b => `<option value="${esc(b.id)}">${esc(b.name)} · ${esc(b.email)}</option>`).join('');
  s.onchange = () => s.value ? mcoOpenBox(s.value) : mcoPage();
  if (id && r.boxes.some(b => b.id === id)) { s.value = id; return mcoOpenBox(id); }
  MCO.box = '-';
  $('#mco').innerHTML = `<div class="empty">${r.boxes.length ? L('اختار الموظف من فوق. كل فتح رسالة أو تحميل أو إرسال بيتسجل.', 'Choose the employee above. Every opening, download and sending is logged.') : L('مفيش إيميلات موظفين مربوطة بالبرنامج', 'No employee mailbox is linked')}</div>`; }

const mcoBox = () => MCO.boxes.find(b => b.id === MCO.box) || {};
async function mcoOpenBox(id) {
  const run = ++MCO.n; Object.assign(MCO, { box: id, folder: 'INBOX', q: '', items: [], sel: null, fs: [], sig: '' }); const b = mcoBox();
  $('#mco').innerHTML = '<div class="loading">…</div>';
  try { const r = await mcoCall('folders', { box: id }); if (run !== MCO.n) return; MCO.fs = r.folders; MCO.sig = r.signature; } catch (e) { if (run === MCO.n) $('#mco').innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  if (!$('#mco')) return;
  $('#mco').innerHTML = `<div class="msg wait" style="margin-bottom:6px">👤 ${L('انت فاتح إيميل', 'You are in the mailbox of')} <b>${esc(b.name)}</b> <span class="ltr">${esc(b.email)}</span>. ${L('الرسايل بتفضل زي ما هي عنده.', 'Messages stay as they are for the employee.')}${MCO.office ? '' : `<br>⚠ ${L('برنامج الميل على كمبيوتر المكتب مش شغال: تقدر تقرا المحفوظ، والإرسال واقف.', 'The office mail program is not running: saved mail can be read, sending is off.')}`}</div>
    <div class="mail2" id="mco2" style="--fw:210px;--lw:400px"><div class="mf2" id="mco-f"></div><div class="mres" style="cursor:default"></div>
    <div class="ml2"><div class="ml-bar"><button class="btn green sm" id="mco-new" ${MCO.office ? '' : 'disabled'}>✉ ${L('رسالة جديدة', 'New mail')}</button><input type="search" id="mco-q" placeholder="🔍 ${L('الموضوع / المرسل، ثم Enter', 'Subject / sender, then Enter')}"><button class="btn ghost sm" id="mco-re" title="${L('تحديث', 'Refresh')}">⟳</button></div><div class="ml-st muted" id="mco-st"></div><div class="ml-list" id="mco-l"></div></div><div class="mres" style="cursor:default"></div>
    <div class="mv2" id="mco-v"><div class="empty">${L('اختار رسالة', 'Select a message')}</div></div></div>`;
  $('#mco-new').onclick = () => mcoCompose({});
  $('#mco-q').addEventListener('keydown', e => { if (e.key === 'Enter') { MCO.q = e.target.value.trim(); mcoList(true); } });
  $('#mco-re').onclick = async () => { const t = $('#mco-st'); t.textContent = L('بيحدّث…', 'Refreshing…'); try { await mcoCall('refresh', { box: MCO.box, folder: MCO.folder }); await mcoList(true); t.textContent = ''; } catch (e) { t.textContent = e.message; } };
  mcoFolders(); await mcoList(true); }

function mcoFolders() {
  const el = $('#mco-f'); if (!el) return; const o = f => ['\\Inbox', '\\Sent', '\\Drafts', '\\Junk', '\\Trash'].indexOf(f.folder === 'INBOX' ? '\\Inbox' : f.special) + 1 || 9;
  if (!MCO.fs.length) MCO.fs = [{ folder: 'INBOX', special: '\\Inbox' }];
  MCO.fs.sort((a, b) => o(a) - o(b) || String(a.folder).localeCompare(b.folder));
  el.innerHTML = MCO.fs.map((f, i) => `<a data-cf="${i}" class="${f.folder === MCO.folder ? 'active' : ''}"><span>${fIco(f)} ${esc(fLabel(f))}</span>${f.unseen ? `<b>${Number(f.unseen)}</b>` : ''}</a>`).join('');
  $$('[data-cf]', el).forEach(a => a.onclick = () => { MCO.folder = MCO.fs[Number(a.dataset.cf)].folder; MCO.q = ''; $('#mco-q').value = ''; mcoFolders(); mcoList(true); }); }

const mcoSent = () => /sent/i.test(MCO.folder) || MCO.fs.find(f => f.folder === MCO.folder)?.special === '\\Sent';
async function mcoList(reset) {
  const el = $('#mco-l'); if (!el) return; const box = MCO.box, folder = MCO.folder, q = MCO.q; if (reset) { MCO.items = []; el.innerHTML = '<div class="loading">…</div>'; }
  let r; try { r = await mcoCall('list', { box, folder, q: q || undefined, from: MCO.items.length }); } catch (e) { if (box === MCO.box) el.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  if (box !== MCO.box || folder !== MCO.folder || q !== MCO.q || !$('#mco-l')) return;           // another mailbox or folder was opened meanwhile
  MCO.items = MCO.items.concat(r.items); MCO.more = r.more; const sent = mcoSent();
  el.innerHTML = MCO.items.map((m, i) => `<div class="mi2 ${m.seen ? '' : 'unread'} ${MCO.sel && MCO.sel.uid === m.uid && MCO.sel.folder === m.folder ? 'active' : ''}" data-ci="${i}"><div class="mi-a"><b>${esc(sent ? 'To: ' + (m.to_list || []).map(x => x.name || x.address).join(', ') : m.from_name || m.from_addr || '')}</b><span class="mi-d">${esc(dtShort(m.date))}</span></div>
      <div class="mi-s">${m.flagged ? '🚩 ' : ''}${m.att ? '📎 ' : ''}${m.answered ? '↩ ' : ''}${esc(m.subject || '(no subject)')}</div></div>`).join('')
    + (MCO.items.length ? '' : `<div class="empty">${L('مفيش رسايل', 'No messages')}</div>`)
    + `<div class="mi-more">${MCO.more ? `<span class="link" id="mco-mr">${L('المزيد…', 'More…')}</span>` : q ? '' : `<span class="link" id="mco-old">⤓ ${L('هات الرسايل الأقدم من السيرفر', 'Load older mails from the server')}</span>`}</div>`;
  $$('[data-ci]', el).forEach(d => d.onclick = () => { $$('.mi2', el).forEach(x => x.classList.toggle('active', x === d)); mcoRead(MCO.items[Number(d.dataset.ci)]); });
  $('#mco-mr', el)?.addEventListener('click', () => mcoList(false));
  $('#mco-old', el)?.addEventListener('click', async e => { e.target.textContent = L('بيجيب…', 'Loading…'); const u = MCO.items.map(x => x.uid); try { await mcoCall('older', { box, folder, before: u.length ? Math.min(...u) : undefined }); await mcoList(true); } catch (x) { fail(x); await mcoList(true); } }); }

async function mcoRead(m) {
  const v = $('#mco-v'), box = MCO.box; v.innerHTML = '<div class="loading">…</div>'; $('#mco2').classList.add('reading'); MCO.sel = m;
  const back = `<button class="btn ghost sm mv-back">‹ ${L('رجوع', 'Back')}</button>`, wire = () => { $('.mv-back', v).onclick = () => $('#mco2').classList.remove('reading', 'full'); };
  let b; try { b = await mcoCall('get', { box, folder: m.folder, uid: m.uid }); } catch (e) { if (MCO.sel === m) { v.innerHTML = `${back}<div class="msg err">${esc(e.message)}</div>`; wire(); } return; }
  if (MCO.sel !== m || box !== MCO.box) return;
  const att = b.attachments.filter(a => !mlInline(a)), off = MCO.office ? '' : 'disabled';
  v.innerHTML = `<div class="mv-bar">${back}<button class="btn ghost sm" data-cr="reply" ${off}>↩ Reply</button><button class="btn ghost sm" data-cr="all" ${off}>↩↩ Reply all</button><button class="btn ghost sm" data-cr="fwd" ${off}>↪ Forward</button><button class="btn ghost sm" id="mco-full" title="${L('ملء الشاشة', 'Full screen')}">⛶</button></div>
    <h3 class="mv-s">${esc(b.subject || '(no subject)')}</h3>
    <div class="mv-hd"><b>${esc(b.from[0].name || '')}</b> &lt;${esc(b.from[0].address || '')}&gt; <span class="muted">· ${esc(dtShort(b.date))}</span><br><span class="muted">To: ${esc(b.to.map(x => x.name || x.address).join(', '))}${b.cc.length ? ' · Cc: ' + esc(b.cc.map(x => x.name || x.address).join(', ')) : ''}</span></div>
    ${att.length ? `<div class="mv-att">${att.map(a => `<span class="pill gray link" data-ca="${Number(a.i)}">📎 ${esc(a.name)} <span class="muted">${fmt(a.size / 1024, 0)} KB</span></span>`).join(' ')}</div>` : ''}
    <iframe id="mco-b" sandbox="allow-popups allow-popups-to-escape-sandbox" style="width:100%;height:62vh;border:1px solid var(--line);border-radius:6px;background:#fff"></iframe>`;
  $('#mco-b', v).srcdoc = `<base target="_blank"><style>body{font-family:Segoe UI,Tahoma,Arial;font-size:14px;margin:12px;color:#111;word-wrap:break-word}img{max-width:100%;height:auto}</style>` + (b.html || `<pre style="white-space:pre-wrap;font-family:inherit">${esc(b.text)}</pre>`);
  wire(); $('#mco-full', v).onclick = () => $('#mco2').classList.toggle('full');
  $$('[data-cr]', v).forEach(x => x.onclick = () => mcoCompose({ mode: x.dataset.cr, src: b }));
  $$('[data-ca]', v).forEach(x => x.onclick = async () => { try { const f = await mcoCall('att', { box, folder: b.folder, uid: b.uid, i: Number(x.dataset.ca) });
    const u = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], { type: f.type || 'application/octet-stream' })), k = document.createElement('a'); k.href = u; k.download = f.name; document.body.appendChild(k); k.click(); k.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { fail(e); } }); }

// the quoted mail goes into a live editor on this page: only plain formatting may come in with it
function mcoClean(html) {
  const d = new DOMParser().parseFromString(String(html || ''), 'text/html');
  d.querySelectorAll('script,style,iframe,object,embed,link,meta,base,form,input,button,textarea,select,svg,math,template,video,audio').forEach(x => x.remove());
  d.querySelectorAll('*').forEach(x => [...x.attributes].forEach(a => { const n = a.name.toLowerCase(), val = a.value.replace(/[\u0000-\u0020]/g, '');
    if (!['href', 'src', 'style', 'width', 'height', 'align', 'valign', 'border', 'cellpadding', 'cellspacing', 'colspan', 'rowspan', 'dir', 'bgcolor', 'color', 'face', 'size', 'alt', 'title'].includes(n)
      || (n === 'href' && !/^(https?:|mailto:|tel:)/i.test(val)) || (n === 'src' && !/^(https?:|data:image\/(png|jpe?g|gif|webp);)/i.test(val)) || (n === 'style' && /url\(|expression|position:|@import/i.test(val))) x.removeAttribute(a.name); }));
  return d.body.innerHTML; }

// a mail from the employee's address: the mailbox is fixed when the window opens
function mcoCompose({ mode, src } = {}) {
  const b = { ...mcoBox() }, me = String(b.email).toLowerCase(), re = p => (new RegExp(`^${p}`, 'i').test(src.subject) ? src.subject : `${p === 'fw' ? 'Fw' : 'Re'}: ${src.subject || ''}`), ad = l => (l || []).map(x => x.address).filter(a => a && a.toLowerCase() !== me);
  let to = '', cc = '', subject = '';
  if (mode === 'reply' || mode === 'all') { const own = (src.from[0].address || '').toLowerCase() === me; to = (own ? ad(src.to) : [src.from[0].address]).concat(mode === 'all' && !own ? ad(src.to) : []).filter((x, i, l) => x && l.indexOf(x) === i).join(', '); if (mode === 'all') cc = ad(src.cc).join(', '); subject = re('re'); }
  if (mode === 'fwd') subject = re('fw');
  const quote = src ? `<br><br><div style="border-inline-start:2px solid #ccc;padding-inline-start:8px;color:#555">On ${esc(dtShort(src.date))} ${esc(src.from[0].name || src.from[0].address || '')} wrote:<br>${src.html ? mcoClean(src.html) : esc(src.text || '').replace(/\n/g, '<br>')}</div>` : '';
  const F = [], fw = mode === 'fwd' ? src.attachments.filter(a => !mlInline(a)) : []; let ref = crypto.randomUUID();
  const m = modal({ wide: true, title: `✉ ${L('من إيميل', 'From')} ${b.name}`, body: `<div class="mc2"><div class="msg wait">${L('الرسالة هتطلع باسم', 'The mail goes out as')} <b>${esc(b.name)}</b> &lt;<span class="ltr">${esc(b.email)}</span>&gt;. ${L('بتتسجل باسمك، وبيوصله إشعار إنك بعت.', 'It is logged under your name, and the employee is notified.')}</div>
      <div class="form-grid"><div class="field span2"><label>To *</label><input id="cc-to" class="ltr" value="${esc(to)}"></div><div class="field"><label>Cc</label><input id="cc-cc" class="ltr" value="${esc(cc)}"></div><div class="field"><label>Bcc</label><input id="cc-bcc" class="ltr"></div><div class="field span2"><label>Subject</label><input id="cc-s" value="${esc(subject)}"></div></div>
      <div class="redit">${richBar('cc-b')}<div id="cc-b" class="rarea" contenteditable="true" dir="auto"><br>${MCO.sig ? '<div class="sig">--<br>' + mcoClean(sigHtml(MCO.sig)) + '</div>' : ''}${quote}</div></div>
      <div class="mc-att"><label class="btn ghost sm">📎 ${L('إرفاق', 'Attach')}<input type="file" id="cc-f" multiple hidden></label> <span id="cc-fl"></span></div></div>`,
    foot: `<span class="muted" id="cc-er" style="color:#b91c1c"></span><div class="grow"></div><button class="btn green" id="cc-go">📤 Send</button>` });
  const ed = $('#cc-b', m.el), draw = () => { $('#cc-fl', m.el).innerHTML = fw.map(a => `<span class="pill gray">📎 ${esc(a.name)}</span>`).join(' ') + F.map((f, i) => ` <span class="pill gray">📎 ${esc(f.name)} <span class="x" data-fx="${i}">✕</span></span>`).join(''); $$('[data-fx]', m.el).forEach(x => x.onclick = () => { F.splice(Number(x.dataset.fx), 1); draw(); }); }; draw();
  richWire($('.mc2', m.el), ed, { onFiles: fs => { F.push(...fs); draw(); } }); $('#cc-f', m.el).onchange = e => { F.push(...e.target.files); draw(); };
  const split = v => v.split(/[,;]/).map(s => s.trim()).filter(Boolean), go = $('#cc-go', m.el); let busy = false;
  go.onclick = async () => {               // the button itself is locked by the program's one-press guard (app.js); busy covers what outlasts it
    if (busy) return; const t = split($('#cc-to', m.el).value), c = split($('#cc-cc', m.el).value), bc = split($('#cc-bcc', m.el).value); if (!t.length) return toast(L('اكتب المرسل إليه', 'Enter the recipient'), true);
    if ([...F, ...fw].reduce((s, f) => s + (f.size || 0), 0) > 18e6) return toast(L('المرفقات أكبر من 18 ميجا', 'Attachments are over 18 MB'), true);
    busy = true; go.textContent = L('بيبعت…', 'Sending…'); let asked = false; $('#cc-er', m.el).textContent = '';
    try {
      const atts = []; for (const f of F) atts.push({ name: f.name, type: f.type, data: await toB64(f) });
      for (const a of fw) { const x = await mcoCall('att', { box: b.id, folder: src.folder, uid: src.uid, i: a.i }); atts.push({ name: x.name, type: x.type, data: x.data }); }
      const tmp = document.createElement('div'); tmp.innerHTML = ed.innerHTML; let k = 0;
      $$('img[src^="data:"]', tmp).forEach(im => { const g = /^data:([^;]+);base64,(.*)$/.exec(im.getAttribute('src')); if (!g) return; const cid = `img${Date.now()}${k++}@rafco`; atts.push({ name: `image${k}.${g[1].split('/')[1] || 'png'}`, type: g[1], data: g[2], cid }); im.setAttribute('src', 'cid:' + cid); });
      asked = true;
      const r = await mcoCall('send', { box: b.id, ref, to: t, cc: c, bcc: bc, subject: $('#cc-s', m.el).value, html: `<div style="font-family:Segoe UI,Tahoma,Arial;font-size:14px">${tmp.innerHTML}</div>`, attachments: atts,
        in_reply_to: src && mode !== 'fwd' ? src.mid || undefined : undefined, references: src && mode !== 'fwd' ? [].concat(src.references || [], src.mid || []) : undefined });
      m.close(); toast(r.sent ? L('اتبعتت ✔', 'Sent ✔') : r.already ? L('الرسالة دي اتطلبت قبل كده. شوف نتيجتها في السجل.', 'This mail was already requested. See its result in the log.') : L('لسه في الطابور على كمبيوتر المكتب. شوف الـ Sent أو السجل قبل ما تبعتها تاني.', 'Still queued on the office computer. Check Sent or the log before sending again.'), !r.sent);
    } catch (e) { fail(e); $('#cc-er', m.el).textContent = '✖ ' + errText(e); busy = false; go.textContent = '📤 Send';
      // the server said no: a new try is a new mail. No answer at all: the same try, so the server can refuse a double
      if (asked && !/Failed to (fetch|send)|NetworkError|non-2xx|timed? ?out|Relay/i.test(e.message)) ref = crypto.randomUUID(); } };
  return m; }

// the employee's notice opens the mail screen
NOTICE_GO.mail_company = 'mail';

async function mcoLog() {
  const T = { box: L('فتح الإيميل', 'Opened mailbox'), search: L('بحث', 'Search'), open: L('فتح رسالة', 'Opened message'), att: L('تحميل مرفق', 'Downloaded file'), send: L('إرسال', 'Send') }, R = { sent: L('اتبعتت ✔', 'Sent ✔'), 'error:': L('ما اتبعتتش ✖', 'Not sent ✖'), queued: L('مستنية', 'Waiting') };
  const m = modal({ wide: true, title: `🧾 ${L('سجل فتح إيميلات الموظفين', 'Employees\' mailboxes log')}`, body: '<div id="mco-lg"><div class="loading">…</div></div>' });
  const { data, error } = await S.sb.from('mail_access_log').select('*').order('id', { ascending: false }).limit(500);
  $('#mco-lg', m.el).innerHTML = error ? `<div class="msg err">${esc(error.message)}</div>` : !data.length ? `<div class="empty">${L('مفيش حاجة لسه', 'Nothing yet')}</div>` : `<div class="tbl-wrap" style="max-height:65vh"><table class="grid"><thead><tr><th>${L('الوقت', 'Time')}</th><th>${L('مين', 'Who')}</th><th>${L('الإيميل', 'Mailbox')}</th><th>${L('عمل إيه', 'Action')}</th><th>${L('التفاصيل', 'Details')}</th><th>${L('النتيجة', 'Result')}</th></tr></thead><tbody>${data.map(r => `<tr><td class="num">${esc(dtShort(r.at))}</td><td>${esc(r.actor_name || '')}</td><td class="ltr">${esc(r.box_email)}</td><td>${T[r.action] || ''}</td><td>${esc(r.detail || '')}</td><td>${R[(r.result || '').split(' ')[0]] || ''}</td></tr>`).join('')}</tbody></table></div>`; }
