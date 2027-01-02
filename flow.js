/* RAFCO ERP — automatic order flow: Sales (Project Charter) → Estimation → Quotation → Client / Contract → Project Management → Design, Detailing, Procurement, Fabrication, Installation.
   One project number (P0001 …) follows the order through every stage. */
'use strict';

// ---------------- stages ----------------
Object.assign(RFQ_CLS, { quote_ready: 'in', client_approved: 'ret', contract_review: 'ret' });
OPEN_ST.splice(0, OPEN_ST.length, 'new', 'estimating', 'quote_ready', 'quoted', 'revised', 'client_approved', 'contract_review', 'hold');
Object.assign(ROLE_AR, { pm: 'مدير مشاريع', fabrication: 'تصنيع', installation: 'تركيب' });
Object.assign(EN, { 'أوردر جديد — بانتظار التسعير': 'New order — to be priced', 'العرض جاهز للإرسال': 'Quotation ready to send', 'عرض معدّل مُرسل': 'Revised quote sent',
  'العميل وافق — العقد': 'Client approved — contract', 'العقد للاعتماد': 'Contract for approval', 'مشروع (معتمد)': 'Project (approved)', 'مدير مشاريع': 'Project Manager', 'تصنيع': 'Fabrication', 'تركيب': 'Installation' });
can.est = () => ['engineering', 'admin'].includes(estRole());
can.pm = () => hasR(['pm', 'admin']);
const STAGES = { design: { ar: 'التصميم', en: 'Design', role: ['engineering'] }, detailing: { ar: 'الديتيلنج', en: 'Detailing', role: ['engineering'] },
  procurement: { ar: 'المشتريات', en: 'Procurement', role: ['procurement'] }, fabrication: { ar: 'التصنيع', en: 'Fabrication', role: ['fabrication'] },
  installation: { ar: 'التركيب', en: 'Installation', role: ['installation'] } };
const pc = r => `<b class="ltr pcode">${esc(r.pcode || r.project_no || '')}</b>`;
MODULES.pm.roles = ['pm', 'sales', 'storekeeper', 'procurement'];
MODULES.fab.roles = ['fabrication', 'pm']; MODULES.inst.roles = ['installation', 'pm'];
MODULES.eng.roles = ['engineering', 'pm']; MODULES.proc.roles.push('pm');

// ---------------- files (private bucket, per project number) ----------------
const PF = () => S.sb.storage.from('project-files');
const safeName = n => { const m = /^(.*?)(\.[A-Za-z0-9]{1,6})?$/.exec(n); let b = (m[1] || 'file').replace(/[^A-Za-z0-9._ -]+/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, ''); if (!b) b = 'file'; return b.slice(0, 80) + (m[2] || ''); };
// Order 1: when the admin linked Google Drive, every upload goes to the Drive (function drive-files); the old Supabase files still open.
async function fnFetch(qs, init = {}) {
  const cfg = await window.desktop.getConfig(); const { data } = await S.sb.auth.getSession();
  return fetch(`${cfg.supabaseUrl.replace(/\/+$/, '')}/functions/v1/drive-files?${qs}`, { ...init, headers: { ...(init.headers || {}), Authorization: 'Bearer ' + (data.session?.access_token || ''), apikey: cfg.supabaseKey } });
}
// round 12: big files go to the Drive in 4 MB parts (each part is its own short request, so nothing times out), with retries per part
const DRIVE_CHUNK = 4 * 1024 * 1024;
async function putFileChunked(pcode, folder, name, blob, onProg) {
  const mime = blob.type || 'application/octet-stream', total = blob.size;
  const st = await fnFetch('a=upstart', { method: 'POST', headers: { 'x-pcode': pcode, 'x-folder': folder, 'x-name': encodeURIComponent(name), 'x-size': String(total), 'x-mime': mime, 'x-job': S._job != null ? String(S._job) : '' } });
  let sj = {}; try { sj = await st.json(); } catch (e) {} if (!st.ok || sj.error || !sj.session) throw new Error(name + ': ' + (sj.error || ('Drive ' + st.status)));
  let start = 0;
  while (start < total) {
    const end = Math.min(start + DRIVE_CHUNK, total); let j = {}, ok = false, last = '';
    for (let t = 0; t < 4 && !ok; t++) {
      try {
        const r = await fnFetch('a=upchunk', { method: 'POST', body: blob.slice(start, end), headers: { 'content-type': 'application/octet-stream', 'x-session': sj.session, 'x-start': String(start), 'x-total': String(total),
          'x-pcode': pcode, 'x-folder': folder, 'x-name': encodeURIComponent(name), 'x-mime': mime, 'x-job': S._job != null ? String(S._job) : '' } });
        j = await r.json().catch(() => ({})); ok = r.ok && !j.error; last = j.error || ('Drive ' + r.status);
      } catch (e) { last = e.message; }
      if (!ok) await new Promise(res => setTimeout(res, 1500 * (t + 1)));
    }
    if (!ok) throw new Error(name + ': ' + last);
    if (j.path) return j.path;
    start = j.next ?? end; if (onProg) onProg(start / total);
  }
  throw new Error(name + ': upload did not finish');
}
async function putFile(pcode, folder, name, blob) {
  if (S.driveOn && (blob.size || 0) > DRIVE_CHUNK) return putFileChunked(pcode, folder, name, blob);
  if (S.driveOn) {
    const r = await fnFetch('a=upload', { method: 'POST', body: blob, headers: { 'content-type': blob.type || 'application/octet-stream', 'x-pcode': pcode, 'x-folder': folder, 'x-name': encodeURIComponent(name), 'x-size': String(blob.size || 0), 'x-job': S._job != null ? String(S._job) : '' } });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok || j.error) throw new Error(name + ': ' + (j.error || ('Drive ' + r.status)));
    return j.path;
  }
  const path = `${pcode}/${folder}/${Date.now().toString(36)}_${safeName(name)}`;
  const { error } = await PF().upload(path, blob, { upsert: true, contentType: blob.type || undefined });
  if (error) throw new Error(name + ': ' + error.message); return path;
}
async function uploadFiles(pcode, folder, files) {
  const out = [];
  for (const f of files) out.push(await putFile(pcode, folder, f.name, f));
  return out;
}
async function listFiles(pcode) {
  const out = [];
  const reg = await fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', pcode).order('id', { ascending: false })).catch(() => []);
  reg.filter(x => !String(x.drive_id).startsWith('sb:')).forEach(x => out.push({ folder: x.folder, name: x.name, path: 'gdrive:' + x.drive_id, size: x.size, at: x.created_at, by: x.uploaded_by_name, drive: true }));
  for (const folder of ['rfq', 'estimation', 'quotation', 'contract', 'project']) {
    const { data } = await PF().list(`${pcode}/${folder}`, { limit: 200, sortBy: { column: 'created_at', order: 'desc' } });
    (data || []).filter(x => x.id).forEach(x => out.push({ folder, name: x.name.replace(/^[a-z0-9]+_/, ''), path: `${pcode}/${folder}/${x.name}`, size: x.metadata?.size, at: x.created_at }));
  }
  return out;
}
// N119: files come from the Drive in 4 MB parts, each with its own retries — a cut connection no longer fails the whole file.
// Before the server update the answer has no x-total: it is the whole file in one piece, as before.
// The first part tells the size; the other parts are asked for three at a time instead of one after the other.
const DRIVE_PARALLEL = 3;
async function drivePart(id, from, multi) {
  let last = '';
  for (let t = 0; t < 4; t++) {
    if (t) await new Promise(res => setTimeout(res, 1200 * t));
    try {
      const r = await fnFetch(`a=download&id=${encodeURIComponent(id)}&from=${from}`);
      if (r.ok) { const buf = await r.arrayBuffer(); if (multi && !r.headers.get('x-total')) throw new Error('part'); return { r, buf }; }
      let j = {}; try { j = await r.json(); } catch (e) { /* */ } last = j.error || ('Drive ' + r.status); if (r.status < 500) throw Object.assign(new Error(last), { stop: true });
    } catch (e) { if (e.stop) throw e; last = /[\u0600-\u06FF]/.test(e.message || '') ? e.message : L('النت قطع والملف بينزل — جرّب تاني', 'The connection dropped while the file was loading — try again'); }
  }
  throw new Error(last);
}
async function driveBlob(id, onProg) {
  const short = () => new Error(L('الملف وصل ناقص — جرّب تاني', 'The file arrived incomplete — try again'));
  const { r, buf } = await drivePart(id, 0, false), step = buf.byteLength, total = Number(r.headers.get('x-total') || 0) || step;
  const name = decodeURIComponent(r.headers.get('x-name') || 'file'), type = r.headers.get('content-type') || '';
  const parts = [buf]; let got = step; if (onProg) onProg(got, total);
  if (got < total) {
    if (!step) throw short();
    const n = Math.ceil(total / step); let next = 1, bad = false;
    const work = async () => { while (next < n && !bad) { const i = next++; try { const p = (await drivePart(id, i * step, true)).buf;
      if (p.byteLength !== Math.min(step, total - i * step)) throw short(); parts[i] = p; got += p.byteLength; if (onProg) onProg(got, total); } catch (e) { bad = true; throw e; } } };
    await Promise.all(Array.from({ length: Math.min(DRIVE_PARALLEL, n - 1) }, work));
  }
  if (got !== total) throw short();
  return { blob: new Blob(parts, { type }), name };
}
// a small line on the screen while files come down: how much arrived out of how much
function dlBox(title) {
  const el = document.createElement('div'); el.className = 'up-prog'; document.body.appendChild(el);
  const mb = x => (x / 1048576).toFixed(1); const set = (got, total, more) => { el.textContent = `⬇ ${title}${more ? ' ' + more : ''}${total ? ` — ${mb(got)} / ${mb(total)} MB` : ''}`; };
  set(0, 0); return { set, close: () => el.remove() };
}
// "Drive" beside a file the program lists: it opens the file in Google Drive, nothing is downloaded. Nothing for a file that is not on the Drive.
// It is shown only where the file itself is already listed, so it opens nothing the person couldn't download there
function drvA(path) {
  const u = String(path || '').startsWith('gdrive:') && DRIVE_LINKS ? driveUrl(path) : null;
  return u ? ` <a class="link drv-l" href="${esc(u)}" target="_blank" rel="noopener" title="${L('افتح الملف في Google Drive من غير تنزيل', 'Open the file in Google Drive without downloading')}">🔗 Drive</a>` : '';
}
// the link lies inside rows that open something on a click: a click on the link is for the link only
['click', 'dblclick'].forEach(t => window.addEventListener(t, e => { if (e.target.closest?.('a.drv-l')) e.stopPropagation(); }, true));
// drawings: the list knows the file by its storage path, the Drive address is on the record in the project folder
async function drvDrawings(els, key) {
  const list = [...els]; if (!list.length) return;
  const ids = [...new Set(list.map(a => a.dataset[key].split('|')[0]))];
  const { data } = await S.sb.from('project_files').select('ref_id,name,drive_id').eq('ref_table', 'draw_jobs').in('ref_id', ids.map(Number));
  list.forEach(a => { const [id, kind] = a.dataset[key].split('|'), r = (data || []).find(q => String(q.ref_id) === id && q.name.endsWith('.' + kind));
    if (r && a.isConnected && !a.nextElementSibling?.classList.contains('drv-l')) a.insertAdjacentHTML('afterend', drvA(fileRef(r))); });
}
// ---- In the program on a computer, the Drive links open the file from the Google Drive folder ON THAT COMPUTER (Google Drive for desktop),
// not on the website. The web version and phones can't open a computer's folders, so they keep the website link.
function drvOnPc() { return !!window.desktop && location.protocol === 'file:'; }
const drvRootKey = 'rafco.driveRoot';   // where the "Rafco" folder is on this computer, e.g. G:\My Drive\Rafco
const drvRootOk = r => /^[A-Za-z]:\\[^<>:"|?*]*$/.test(r);
const drvNames = {};   // folder address -> its names under "Rafco", filled by driveFolderUrl
// only these are opened as files; anything else (a program, a script, a shortcut) opens its folder, never the file itself
const DRV_OPEN = /\.(pdf|png|jpe?g|gif|webp|bmp|tiff?|txt|csv|docx?|xlsx?|pptx?|dwg|dxf|ifc|std|db1|zip|rar|7z|msg|eml|mp4|mov)$/i;
function drvFileUrl(root, names, isFolder) {
  if (!names.length || names.some(n => !n || n === '.' || n === '..' || /[\\/]/.test(n))) return null;
  const parts = isFolder || DRV_OPEN.test(names[names.length - 1]) ? names : names.slice(0, -1);
  return 'file:///' + root.replace(/\\+$/, '').split('\\').concat(parts).map((x, i) => i ? encodeURIComponent(x) : x).join('/');
}
function drvAskRoot(web, then) {
  const m = modal({ title: '📁 ' + L('فولدر Google Drive على الجهاز ده', 'The Google Drive folder on this computer'),
    body: `<p>${L('اكتب مكان فولدر <b>Rafco</b> على الجهاز ده، زي ما هو باين في File Explorer. محتاج برنامج Google Drive على الكمبيوتر.', 'Type where the <b>Rafco</b> folder is on this computer, as File Explorer shows it. Google Drive for desktop must be installed.')}</p>
      <input class="ltr" id="drv-root" style="width:100%" value="${esc(localStorage.getItem(drvRootKey) || 'G:\\My Drive\\Rafco')}">`,
    foot: `<button class="btn ghost" id="drv-web">${L('افتح على الموقع', 'Open on the website')}</button><button class="btn green" id="drv-ok">${L('احفظ وافتح', 'Save and open')}</button>` });
  $('#drv-web', m.el).onclick = () => { m.close(); window.open(web, '_blank'); };
  $('#drv-ok', m.el).onclick = () => { const r = $('#drv-root', m.el).value.trim().replace(/^"|"$/g, '');
    if (!drvRootOk(r)) return toast(L('اكتب المكان من أول حرف الدرايف، زي G:\\My Drive\\Rafco', 'Start with the drive letter, like G:\\My Drive\\Rafco'), true);
    localStorage.setItem(drvRootKey, r); m.close(); then(); };
}
// the computer says nothing when a path isn't there, so a way out stays on the screen for a few seconds
function drvBar(web, again) {
  $('#drv-bar')?.remove();
  const d = document.createElement('div'); d.id = 'drv-bar'; d.className = 'up-prog';
  d.innerHTML = `${L('بيفتح من الجهاز… ما فتحش؟', 'Opening from this computer… nothing opened?')} <a class="link" data-a="set">${L('غيّر مكان الفولدر', 'Change the folder')}</a> · <a class="link" data-a="web">${L('افتح على الموقع', 'Open on the website')}</a>`;
  document.body.appendChild(d); setTimeout(() => d.remove(), 12000);
  d.onclick = e => { const a = e.target.dataset?.a; if (!a) return; d.remove(); if (a === 'set') drvAskRoot(web, again); else window.open(web, '_blank'); };
}
async function drvOpenLocal(web) {
  const root = localStorage.getItem(drvRootKey) || '';
  if (!drvRootOk(root)) return drvAskRoot(web, () => drvOpenLocal(web));
  try {
    let names = drvNames[web], folder = !!names;
    if (!names) { const id = (web.match(/\/file\/d\/([^/]+)/) || [])[1]; if (!id) throw new Error('?');
      const r = await fnFetch(`a=where&id=${encodeURIComponent(id)}`), j = await r.json().catch(() => ({}));
      if (!r.ok || !Array.isArray(j.names)) throw new Error(j.error || 'Drive ' + r.status); names = j.names; }
    const u = drvFileUrl(root, names, folder); if (!u) throw new Error(L('اسم الملف ما ينفعش يتفتح من الجهاز', 'This name can\'t be opened from the computer'));
    window.open(u, '_blank'); drvBar(web, () => drvOpenLocal(web));
  } catch (e) { fail(e); window.open(web, '_blank'); }
}
window.addEventListener('click', e => {
  const a = drvOnPc() && e.target.closest?.('a[href^="https://drive.google.com/file/d/"], a[href^="https://drive.google.com/embeddedfolderview"]');
  if (a) { e.preventDefault(); drvOpenLocal(a.getAttribute('href')); }
}, true);
async function downloadPath(path, name) {
  let blob;
  if (String(path).startsWith('gdrive:')) {
    const box = dlBox(name || L('جاري التحميل من جوجل درايف…', 'Downloading from Google Drive…'));
    let f; try { f = await driveBlob(path.slice(7), (g, t) => box.set(g, t)); } catch (e) { return fail(e); } finally { box.close(); }
    blob = f.blob; name = name || f.name;
  } else {
    const { data, error } = await PF().download(path); if (error) return fail(error);
    blob = data; name = name || path.split('/').pop().replace(/^[a-z0-9]+_/, '');
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// admin: link the company Google Drive once
const FOLDER_AR = { rfq: 'ملفات الطلب (رسومات / مواصفات / BOQ)', estimation: 'الاستيميشن', quotation: 'عروض الأسعار', contract: 'العقد / PO', project: 'المشروع' };
async function filesPanel(el, pcode, { folder = 'rfq', canUpload = true } = {}) {
  const fs = await listFiles(pcode);
  el.innerHTML = `${canUpload ? `<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><select id="fp-f" class="btn ghost" style="padding:6px">${Object.entries(FOLDER_AR).map(([k, v]) => `<option value="${k}" ${k === folder ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input type="file" id="fp-in" multiple><button class="btn green sm" id="fp-up">رفع</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('القسم', 'Folder')}</th><th>${L('الملف', 'File')}</th><th>${L('الحجم', 'Size')}</th><th>${L('التاريخ', 'Date')}</th><th></th></tr></thead><tbody>
    ${fs.length ? fs.map((f, i) => `<tr><td>${esc(FOLDER_AR[f.folder])}</td><td class="ltr">${f.drive ? '<span title="Google Drive">🟢</span> ' : ''}${esc(f.name)}${f.by ? ` <span class="muted">— ${esc(f.by)}</span>` : ''}</td><td class="num">${f.size ? fmt(f.size / 1048576, 2) + ' MB' : ''}</td><td class="num">${esc(String(f.at || '').slice(0, 10))}</td>
      <td><span class="link" data-dl="${i}">${L('تحميل', 'Download')}</span>${drvA(fs[i].path)}</td></tr>`).join('') : `<tr><td colspan="5" class="empty">${L('لا توجد ملفات', 'No files')}</td></tr>`}</tbody></table></div>`;
  $$('[data-dl]', el).forEach(a => a.onclick = () => downloadPath(fs[Number(a.dataset.dl)].path));
  if (canUpload) $('#fp-up', el).onclick = async () => {
    const files = [...$('#fp-in', el).files]; if (!files.length) return toast('اختار ملف', true);
    try { await uploadFiles(pcode, $('#fp-f', el).value, files, { bg: true }); toast('تم الرفع'); filesPanel(el, pcode, { folder: $('#fp-f', el).value, canUpload }); } catch (e) { fail(e); }
  };
  return fs;
}

// ---------------- timeline ----------------
const EVT = k => {
  const [a, b, c] = k.split(':');
  if (a === 'status') return '➜ ' + (RFQ_ST[b] || b);
  if (a === 'contract') return b === 'approved' ? '✔ تم اعتماد العقد — اتحول لمشروع' : '✖ العقد اترفض';
  if (a === 'order') return `أمر ${STAGES[b]?.ar || b}: ${OST[c] || c}`;
  if (a === 'note') return '✎ ملاحظة';
  if (a === 'client') return { revise: '↩ العميل طلب تعديل (كومنتات)', lost: '✖ لم نُرسَ', ok: '✔ العميل وافق', sent: '📤 العرض اتبعت للعميل' }[b] || k;
  if (a === 'ai') return '✨ RAFCO AI: ' + (b || '');
  return k;
};
var timeline;   // replaced later — see the newer version
// a real promise: what the database library returns has no .catch, so unlocking an estimation stopped with an error after it was unlocked
const logEvent = (r, kind, note) => Promise.resolve(S.sb.from('rfq_events').insert({ rfq_id: r.id || null, pcode: r.pcode || r.project_no, kind, note, by_name: S.profile.full_name }));

// ======================================================================
//  Project Charter (the order Sales posts — same form as RAFCO's charter)
// ======================================================================
const CH_WP = [['steel', 'Steel Skeleton'], ['roof', 'Roof cladding'], ['wall', 'Wall cladding']];


// charter summary (read-only card) for every stage

// ======================================================================
//  Flow actions on an order (shown in the order header)
// ======================================================================
// what the estimator sees about the client (indicator only)
async function clientBanner(el, r) {
  const ev = await fetchAll(() => S.sb.from('rfq_events').select('kind,note,created_at,by_name').eq('pcode', r.pcode).like('kind', 'client:%').order('id', { ascending: false }).limit(1)).catch(() => []);
  const last = ev[0];
  const M = { quote_ready: ['in', L('العرض صدر — مستني السيلز يبعته للعميل', 'Quotation released — Sales will send it')], quoted: ['in', L('📤 العرض اتبعت للعميل — مستنيين رده', '📤 Sent to client — waiting for reply')],
    revised: ['in', L('📤 العرض المعدّل اتبعت للعميل — مستنيين رده', '📤 Revised quote sent — waiting for reply')], client_approved: ['ok', L('✔ العميل وافق — السيلز بيجهز العقد', '✔ Client approved — Sales preparing the contract')],
    contract_review: ['ok', L('✔ العقد عند الإدارة للاعتماد', '✔ Contract with management for approval')], won: ['ok', L('🏗 المشروع اتعمد واتحول لإدارة المشاريع', '🏗 Approved — now a project in Project Management')],
    lost: ['err', L('✖ لم نُرسَ', '✖ Lost')], cancelled: ['err', L('ملغي', 'Cancelled')], hold: ['wait', L('معلّق', 'On hold')] };
  let h = '';
  if (r.status === 'estimating' && last?.kind === 'client:revise') h = `<div class="msg wait">↩ ${L('العميل رجّع العرض بكومنتات — مطلوب تعديل', 'Client returned the quotation with comments — revise')}: <b>${esc(last.note || '')}</b> <span class="muted">(${esc(last.by_name || '')} — ${esc(String(last.created_at).slice(0, 10))})</span></div>`;
  else if (M[r.status]) h = `<div class="msg ${M[r.status][0]}">${M[r.status][1]}${r.status === 'lost' && r.lost_reason ? ' — ' + esc(r.lost_reason) : ''}</div>`;
  el.innerHTML = h;
}
// ---------- test mode: the admin can push an order to the next stage without the paperwork ----------

// replaced later — see the newer version

// ======================================================================
//  Inbox: what is waiting for me (badges on the panels + new-item alerts)
// ======================================================================
let INBOX = {}, inboxTimer = null;
async function inboxCounts() {
  const role = estRole(), adm = role === 'admin', out = { sales: 0, eng: 0, pm: 0, fab: 0, inst: 0, proc: 0, items: [] };
  const q = async (fn) => { try { return await fn(); } catch (e) { return []; } };
  if (adm || ['sales', 'engineering', 'pm', 'viewer'].includes(role)) {
    const rs = await q(() => fetchAll(() => S.sb.from('rfqs').select('id,pcode,status,project_name')));
    if (adm || role === 'engineering') rs.filter(r => r.status === 'new').forEach(r => { out.eng++; out.items.push(['eng', r.pcode, L('أوردر جديد محتاج تسعير', 'New order to price') + ' — ' + (r.project_name || ''), 'rfq']); });
    if (adm || role === 'sales') rs.filter(r => ['quote_ready', 'client_approved'].includes(r.status)).forEach(r => { out.sales++;
      out.items.push(['sales', r.pcode, (r.status === 'quote_ready' ? L('عرض سعر جاهز للإرسال', 'Quotation ready to send') : L('العميل وافق — ارفع العقد', 'Client approved — submit contract')) + ' — ' + (r.project_name || ''), 'rfq']); });
    if (adm) rs.filter(r => r.status === 'contract_review').forEach(r => { out.sales++; out.items.push(['sales', r.pcode, L('عقد بانتظار اعتمادك', 'Contract awaiting your approval') + ' — ' + (r.project_name || ''), 'rfq']); });
  }
  if (adm || role === 'pm') {
    const ps = await q(() => fetchAll(() => S.sb.from('v_projects').select('project_no,name,stages,status').eq('status', 'active')));
    ps.filter(p => !p.stages && /^P\d+$/.test(p.project_no)).forEach(p => { out.pm++; out.items.push(['pm', p.project_no, L('مشروع جديد — ابدأ بإصدار الأوامر', 'New project — issue the orders') + ' — ' + p.name, 'project']); });
  }
  const os = await q(() => fetchAll(() => S.sb.from('project_orders').select('id,project_no,stage,title,status').eq('status', 'issued')));
  const mod = { design: 'eng', detailing: 'eng', procurement: 'proc', fabrication: 'fab', installation: 'inst' };
  os.forEach(o => { if (adm || STAGES[o.stage].role.includes(role)) { out[mod[o.stage]]++; out.items.push([mod[o.stage], o.project_no, L('أمر ', 'Order: ') + L(STAGES[o.stage].ar, STAGES[o.stage].en) + ' — ' + o.title, 'order', o.stage]); } });
  return out;
}
async function refreshInbox(first) {
  if (!S.profile || S.profile.role === 'pending') return;
  const n = await inboxCounts();
  const old = new Set((INBOX.items || []).map(i => i.join('|')));
  if (!first) n.items.filter(i => !old.has(i.join('|'))).slice(0, 3).forEach(i => toast(`📥 ${i[1]} — ${i[2]}`));
  INBOX = n; paintBadges();
}
// replaced later — see the newer version
{ const h = PAGES.home.r; PAGES.home.r = async () => { await h(); paintBadges(); }; }
PAGES.inbox = { t: 'صندوق الوارد', ico: '📥', r: () => pageInbox(), g: 'home' };
// replaced later — see the newer version
async function openByCode([mod, code, , kind, stage]) {
  if (kind === 'project') return openProject(code);
  if (kind === 'order') return go({ design: 'design_work', detailing: 'detail_work', fabrication: 'fab_work', installation: 'inst_work', procurement: 'pdash' }[stage]);
  const { data } = await S.sb.from('rfqs').select('id').eq('pcode', code).maybeSingle(); if (!data) return;
  if (mod === 'eng') S.page = 'estim';
  openRfq(data.id, mod === 'eng' ? 'est' : 'info');
}

// ======================================================================
//  Project Management
// ======================================================================
PAGES.pmprojects = { t: 'المشاريع (أوردرات)', ico: '📋', r: () => pagePmProjects(), g: 'pm' };
{ const pp = PAGES.pmprojects; delete PAGES.pmprojects; const rest = Object.fromEntries(Object.entries(PAGES)); for (const k of Object.keys(PAGES)) delete PAGES[k];
  Object.assign(PAGES, { home: rest.home, inbox: rest.inbox }); PAGES.pmprojects = pp; for (const [k, v] of Object.entries(rest)) if (!PAGES[k]) PAGES[k] = v; }
const stageChip = (st, v) => `<span class="pill ${v === 'done' ? 'in' : v === 'started' ? 'ret' : v === 'issued' ? 'gray' : 'out'}" title="${esc(STAGES[st].ar)}">${esc(L(STAGES[st].ar, STAGES[st].en))}${v === 'done' ? ' ✔' : v === 'started' ? ' …' : v === 'issued' ? ' ●' : ''}</span>`;
// replaced later — see the newer version
async function openProject(code) {
  S.page = 'pmprojects'; buildNav();
  const [{ data: p }, orders, { data: r }] = await Promise.all([S.sb.from('v_projects').select('*').eq('project_no', code).maybeSingle(),
    fetchAll(() => S.sb.from('project_orders').select('*').eq('project_no', code).order('id')), S.sb.from('v_rfqs').select('*').eq('pcode', code).maybeSingle()]);
  if (!p) return toast(L('المشروع مش موجود', 'Project not found'), true);
  const pm = can.pm();
  $('#page').innerHTML = `<div class="page-head"><span class="link" id="pj-back">→ ${L('المشاريع', 'Projects')}</span><h1 class="ltr">${esc(code)}</h1><h1>— ${esc(p.name)}</h1><div class="grow"></div>
      ${r ? `<button class="btn ghost" id="pj-rfq">${L('ملف الأوردر والعرض', 'Order & quotation')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v">${esc(p.client_name || '—')}</div><div class="l">${L('العميل', 'Client')}</div></div>
      <div class="kpi"><div class="v num">${money(p.contract_value)}</div><div class="l">${L('قيمة العقد SAR', 'Contract SAR')}</div></div>
      <div class="kpi"><div class="v">${esc(p.pm_name || '—')} ${pm ? `<span class="link" id="pj-pm" style="font-size:13px">${L('تعديل', 'edit')}</span>` : ''}</div><div class="l">${L('مدير المشروع', 'Project manager')}</div></div>
      <div class="kpi"><div class="v num">${esc(p.start_date || '')}</div><div class="l">${L('تاريخ البدء', 'Start date')}</div></div></div>
    <div class="card"><h3 class="sec" style="margin-top:0">${L('أوامر مدير المشروع', 'Project manager orders')}</h3>
      ${pm ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${Object.entries(STAGES).map(([k, s]) => `<button class="btn ${k === 'design' ? 'green' : 'ghost'}" data-ord="${k}">▶ ${L('أمر ', 'Order: ')}${L(s.ar, s.en)}</button>`).join('')}</div>` : ''}
      <div id="pj-orders"></div></div>
    <div class="tabs"><a data-t="ch" class="active">Project Charter</a><a data-t="files">${L('الملفات', 'Files')}</a><a data-t="tl">${L('سجل المشروع', 'Timeline')}</a></div><div id="pj-body"></div>`;
  $('#pj-back').onclick = () => go('pmprojects');
  if (r) $('#pj-rfq').onclick = () => openRfq(r.id, 'quotes');
  if (pm) {
    $('#pj-pm').onclick = async () => { const n = await prompt2(L('مدير المشروع', 'Project manager'), p.pm_name || S.profile.full_name || ''); if (n === null) return;
      const { error } = await S.sb.from('projects').update({ pm_name: n }).eq('project_no', code); if (error) return fail(error); openProject(code); };
    $$('[data-ord]').forEach(b => b.onclick = () => issueOrder(p, b.dataset.ord));
  }
  grid($('#pj-orders'), { rows: orders, footer: false, onRow: o => pm && orderMenu(o, () => openProject(code)), cols: [
    { key: 'stage', label: L('المرحلة', 'Stage'), f: o => esc(L(STAGES[o.stage].ar, STAGES[o.stage].en)) }, { key: 'title', label: L('الأمر', 'Order') },
    { key: 'assignee', label: L('المسؤول', 'Assignee') }, { key: 'due_date', label: L('مطلوب في', 'Due'), f: o => `<span class="num">${esc(o.due_date || '')}</span>` },
    { key: 'status', label: L('الحالة', 'Status'), f: o => `<span class="pill ${OCLS[o.status]}">${esc(OST[o.status])}</span>` },
    { key: 'issued_at', label: L('صدر في', 'Issued'), f: o => `<span class="num">${esc(String(o.issued_at).slice(0, 10))}</span>` },
    { key: 'done_at', label: L('انتهى', 'Done'), f: o => `<span class="num">${esc(String(o.done_at || '').slice(0, 10))}</span>` }] });
  const show = t => { $$('.tabs a[data-t]').forEach(a => a.classList.toggle('active', a.dataset.t === t)); const B = $('#pj-body');
    if (t === 'ch') B.innerHTML = `<div class="card">${r ? charterView(r) : ''}</div>`; if (t === 'files') filesPanel(B, code, { folder: 'project', canUpload: pm || can.est() || can.sales() }); if (t === 'tl') timeline(B, code); };
  $$('.tabs a[data-t]').forEach(a => a.onclick = () => show(a.dataset.t)); show('ch');
}
function orderMenu(o, after) {
  const m = modal({ title: `${o.project_no} — ${o.title}`, body: `<p>${esc(o.notes || '')}</p><p>${L('الحالة: ', 'Status: ')}<b>${esc(OST[o.status])}</b></p>`,
    foot: `${o.status !== 'cancelled' && o.status !== 'done' ? `<button class="btn red" id="om-c">${L('إلغاء الأمر', 'Cancel order')}</button>` : ''}` });
  const c = $('#om-c', m.el); if (c) c.onclick = async () => { if (!(await confirmBox(L('إلغاء الأمر؟', 'Cancel this order?')))) return; await S.sb.from('project_orders').update({ status: 'cancelled' }).eq('id', o.id); m.close(); after(); };
}

// ---------------- incoming orders in each module ----------------
async function ordersPanel(el, stages, { title } = {}) {
  const rows = await fetchAll(() => S.sb.from('project_orders').select('*').in('stage', stages).in('status', ['issued', 'started']).order('id'));
  const mine = S.profile.role === 'admin' || stages.some(s => STAGES[s].role.includes(S.profile.role));
  const names = Object.fromEntries((S.projects || []).map(p => [p.project_no, p.name]));
  el.innerHTML = rows.length ? `<div class="card orders-in"><h3 class="sec" style="margin-top:0">📥 ${title || L('أوامر واردة من مدير المشروع', 'Orders from the project manager')} (${rows.length})</h3>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('رقم المشروع', 'Project No.')}</th><th>${L('المشروع', 'Project')}</th><th>${L('المرحلة', 'Stage')}</th><th>${L('الأمر', 'Order')}</th><th>${L('مطلوب في', 'Due')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
    ${rows.map((o, i) => `<tr><td><b class="ltr">${esc(o.project_no)}</b></td><td>${esc(names[o.project_no] || '')}</td><td>${esc(L(STAGES[o.stage].ar, STAGES[o.stage].en))}</td><td>${esc(o.title)}${o.notes ? `<div class="muted" style="font-size:12px">${esc(o.notes)}</div>` : ''}</td>
      <td class="num">${esc(o.due_date || '')}</td><td><span class="pill ${OCLS[o.status]}">${esc(OST[o.status])}</span></td>
      <td>${mine ? (o.status === 'issued' ? `<button class="btn green sm" data-os="${i}">${L('استلام وبدء', 'Accept & start')}</button>` : `<button class="btn sm" data-od="${i}">${L('✔ تم', '✔ Done')}</button>`) : ''}</td></tr>`).join('')}</tbody></table></div></div>` : '';
  const logStart = async o => {
    const LG = { design: ['design_log', { designer: S.profile.full_name, status: 'INPROGRESS' }], detailing: ['detailing_log', { detailer: S.profile.full_name, tekla_model: 'IN PROGRESS' }] }[o.stage];
    if (!LG) return null;
    const { data, error } = await S.sb.from(LG[0]).insert({ project_no: o.project_no, project_name: names[o.project_no] || null, item: o.title, start_date: today(), notes: o.notes, ...LG[1] }).select('id').single();
    if (error) throw error; return data.id;
  };
  $$('[data-os]', el).forEach(b => b.onclick = async () => { const o = rows[Number(b.dataset.os)];
    try { const lid = await logStart(o); const { error } = await S.sb.from('project_orders').update({ status: 'started', started_at: new Date().toISOString(), log_id: lid }).eq('id', o.id); if (error) throw error;
      toast(L('تم استلام الأمر', 'Order accepted')); refreshInbox(); go(S.page); } catch (e) { fail(e); } });
  $$('[data-od]', el).forEach(b => b.onclick = async () => { const o = rows[Number(b.dataset.od)];
    const { error } = await S.sb.from('project_orders').update({ status: 'done', done_at: new Date().toISOString() }).eq('id', o.id); if (error) return fail(error);
    if (o.log_id && o.stage === 'design') await S.sb.from('design_log').update({ end_date: today() }).eq('id', o.log_id);
    if (o.log_id && o.stage === 'detailing') await S.sb.from('detailing_log').update({ end_date: today() }).eq('id', o.log_id);
    toast(L('تم', 'Done')); go(S.page); });
}
for (const [k, st, g, t, ico] of [['fab_orders', 'fabrication', 'fab', 'أوامر التصنيع', '⚙'], ['inst_orders', 'installation', 'inst', 'أوامر التركيب', '🏗'], ['proc_orders', 'procurement', 'proc', 'أوامر من المشاريع', '📋']]) {
  PAGES[k] = { t, ico, g, r: async () => { $('#page').innerHTML = `<div class="page-head"><h1>${L(t, STAGES[st].en + ' orders')}</h1></div><div id="po-in"></div>`; await ordersPanel($('#po-in'), [st]);
    if (!$('#po-in').innerHTML) $('#po-in').innerHTML = `<div class="empty">${L('لا توجد أوامر مفتوحة', 'No open orders')}</div>`; } };
}
delete PAGES.m_fab; delete PAGES.m_inst;
{ const p = PAGES.proc_orders; delete PAGES.proc_orders; const keys = Object.keys(PAGES); const i = keys.indexOf('pdash'); const ent = Object.entries(PAGES); for (const k of keys) delete PAGES[k];
  ent.forEach(([k, v], j) => { PAGES[k] = v; if (j === i) PAGES.proc_orders = p; }); if (!PAGES.proc_orders) PAGES.proc_orders = p; }


// contract approvals list for the admin
PAGES.approvals = { t: 'الاعتمادات', ico: '✔', r: () => pageApprovals(), g: 'admin' };

// ---------- admin settings: Google Drive, test mode ----------
PAGES.settings = { t: 'الإعدادات', ico: '⚙', r: () => pageSettings(), g: 'admin' };
