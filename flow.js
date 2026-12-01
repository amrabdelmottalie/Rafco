/* RAFCO ERP — automatic order flow: Sales (Project Charter) → Estimation → Quotation → Client / Contract → Project Management → Design, Detailing, Procurement, Fabrication, Installation.
   One project number (P0001 …) follows the order through every stage. */
'use strict';

// ---------------- stages ----------------
Object.assign(RFQ_ST, { new: 'أوردر جديد — بانتظار التسعير', estimating: 'جاري التسعير', quote_ready: 'العرض جاهز للإرسال', quoted: 'تم إرسال العرض',
  revised: 'عرض معدّل مُرسل', client_approved: 'العميل وافق — العقد', contract_review: 'العقد للاعتماد', won: 'مشروع (معتمد)' });
Object.assign(RFQ_CLS, { quote_ready: 'in', client_approved: 'ret', contract_review: 'ret' });
OPEN_ST.splice(0, OPEN_ST.length, 'new', 'estimating', 'quote_ready', 'quoted', 'revised', 'client_approved', 'contract_review', 'hold');
Object.assign(ROLE_AR, { pm: 'مدير مشاريع', fabrication: 'تصنيع', installation: 'تركيب' });
Object.assign(EN, { 'أوردر جديد — بانتظار التسعير': 'New order — to be priced', 'العرض جاهز للإرسال': 'Quotation ready to send', 'عرض معدّل مُرسل': 'Revised quote sent',
  'العميل وافق — العقد': 'Client approved — contract', 'العقد للاعتماد': 'Contract for approval', 'مشروع (معتمد)': 'Project (approved)', 'مدير مشاريع': 'Project Manager', 'تصنيع': 'Fabrication', 'تركيب': 'Installation' });
can.est = () => ['engineering', 'admin'].includes(S.profile?.role);
can.pm = () => ['pm', 'admin'].includes(S.profile?.role);
const STAGES = { design: { ar: 'التصميم', en: 'Design', role: ['engineering'] }, detailing: { ar: 'الديتيلنج', en: 'Detailing', role: ['engineering'] },
  procurement: { ar: 'المشتريات', en: 'Procurement', role: ['procurement'] }, fabrication: { ar: 'التصنيع', en: 'Fabrication', role: ['fabrication'] },
  installation: { ar: 'التركيب', en: 'Installation', role: ['installation'] } };
const OST = { issued: 'صادر — لم يبدأ', started: 'جاري', done: 'تم', cancelled: 'ملغي' };
const OCLS = { issued: 'ret', started: 'in', done: 'in', cancelled: 'out' };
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
async function downloadPath(path, name) {
  let blob;
  if (String(path).startsWith('gdrive:')) {
    toast(L('جاري التحميل من جوجل درايف…', 'Downloading from Google Drive…'));
    const r = await fnFetch('a=download&id=' + encodeURIComponent(path.slice(7)));
    if (!r.ok) { let j = {}; try { j = await r.json(); } catch (e) {} return fail(j.error || ('Drive ' + r.status)); }
    blob = await r.blob(); name = name || decodeURIComponent(r.headers.get('x-name') || 'file');
  } else {
    const { data, error } = await PF().download(path); if (error) return fail(error);
    blob = data; name = name || path.split('/').pop().replace(/^[a-z0-9]+_/, '');
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// admin: link the company Google Drive once
async function driveSettings() {
  const r = await fnFetch('a=status'); let st = {}; try { st = await r.json(); } catch (e) {}
  const m = modal({ title: L('جوجل درايف — رفع الملفات', 'Google Drive — file uploads'), body: st.error ? `<div class="msg err">${esc(st.error)}</div><p class="muted">${L('لو الرسالة إن الفانكشن مش موجودة: لسه drive-files متنزلتش على السيرفر.', 'If the function is missing, drive-files is not deployed yet.')}</p>` :
    `<p>${st.connected ? `✔ ${L('مربوط على', 'Linked to')} <b class="ltr">${esc(st.email || '')}</b> — ${L('كل الملفات بتترفع على فولدر', 'all uploads go to the folder')} <b>RAFCO ERP Files</b>` : L('الدرايف مش مربوط لسه — الملفات بتترفع على سيرفر البرنامج مؤقتاً.', 'Drive is not linked yet — files go to the app server for now.')}</p>
     ${st.configured ? '' : `<div class="msg err">${L('لازم الأول تضيف GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في Supabase > Edge Functions > Secrets.', 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Supabase > Edge Functions > Secrets first.')}</div>`}`,
    foot: st.configured ? `<button class="btn green" id="dv-go">${st.connected ? L('إعادة الربط بحساب تاني', 'Re-link') : L('ربط جوجل درايف', 'Link Google Drive')}</button>` : '' });
  const b = $('#dv-go', m.el); if (b) b.onclick = async () => {
    const r2 = await fnFetch('a=auth_start', { method: 'POST' }); const j = await r2.json(); if (j.error) return fail(j.error);
    window.open(j.url, '_blank'); m.close();
    modal({ title: L('كمّل في المتصفح', 'Continue in the browser'), body: `<p>${L('اختار حساب جوجل بتاع الشركة ووافق. بعد ما تشوف "تم ربط جوجل درايف" ارجع هنا واضغط تم.', 'Choose the company Google account and allow. When you see the success page come back and press Done.')}</p>`,
      foot: `<button class="btn green" id="dv-ok">${L('تم', 'Done')}</button>` }).el.querySelector('#dv-ok').onclick = () => location.reload();
  };
}
const FOLDER_AR = { rfq: 'ملفات الطلب (رسومات / مواصفات / BOQ)', estimation: 'الاستيميشن', quotation: 'عروض الأسعار', contract: 'العقد / PO', project: 'المشروع' };
async function filesPanel(el, pcode, { folder = 'rfq', canUpload = true } = {}) {
  const fs = await listFiles(pcode);
  el.innerHTML = `${canUpload ? `<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><select id="fp-f" class="btn ghost" style="padding:6px">${Object.entries(FOLDER_AR).map(([k, v]) => `<option value="${k}" ${k === folder ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input type="file" id="fp-in" multiple><button class="btn green sm" id="fp-up">رفع</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('القسم', 'Folder')}</th><th>${L('الملف', 'File')}</th><th>${L('الحجم', 'Size')}</th><th>${L('التاريخ', 'Date')}</th><th></th></tr></thead><tbody>
    ${fs.length ? fs.map((f, i) => `<tr><td>${esc(FOLDER_AR[f.folder])}</td><td class="ltr">${f.drive ? '<span title="Google Drive">🟢</span> ' : ''}${esc(f.name)}${f.by ? ` <span class="muted">— ${esc(f.by)}</span>` : ''}</td><td class="num">${f.size ? fmt(f.size / 1048576, 2) + ' MB' : ''}</td><td class="num">${esc(String(f.at || '').slice(0, 10))}</td>
      <td><span class="link" data-dl="${i}">${L('تحميل', 'Download')}</span></td></tr>`).join('') : `<tr><td colspan="5" class="empty">${L('لا توجد ملفات', 'No files')}</td></tr>`}</tbody></table></div>`;
  $$('[data-dl]', el).forEach(a => a.onclick = () => downloadPath(fs[Number(a.dataset.dl)].path));
  if (canUpload) $('#fp-up', el).onclick = async () => {
    const files = [...$('#fp-in', el).files]; if (!files.length) return toast('اختار ملف', true);
    try { await uploadFiles(pcode, $('#fp-f', el).value, files); toast('تم الرفع'); filesPanel(el, pcode, { folder: $('#fp-f', el).value, canUpload }); } catch (e) { fail(e); }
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
async function timeline(el, pcode) {
  const ev = await fetchAll(() => S.sb.from('rfq_events').select('*').eq('pcode', pcode).order('id', { ascending: false }));
  el.innerHTML = `<div class="timeline">${ev.map(e => `<div class="tl"><span class="num muted">${esc(String(e.created_at).slice(0, 16).replace('T', ' '))}</span>
    <b>${esc(EVT(e.kind))}</b>${e.note ? ` <span class="muted">— ${esc(e.note)}</span>` : ''} <span class="muted">${esc(e.by_name || '')}</span></div>`).join('') || `<div class="empty">${L('لا يوجد', 'Nothing yet')}</div>`}</div>`;
}
const logEvent = (r, kind, note) => S.sb.from('rfq_events').insert({ rfq_id: r.id || null, pcode: r.pcode || r.project_no, kind, note, by_name: S.profile.full_name });

// ======================================================================
//  Project Charter (the order Sales posts — same form as RAFCO's charter)
// ======================================================================
const CH_WP = [['steel', 'Steel Skeleton'], ['roof', 'Roof cladding'], ['wall', 'Wall cladding']];
const CH_SCOPE = [['design', 'Design of steel structure (preparing of design drawings & calculations)'], ['shop', 'Providing Workshop, Nesting and Installation drawings'],
  ['purchasing', 'Purchasing of all raw materials'], ['std', 'Standards supplied items'], ['fabrication', 'Fabrication'], ['anchor_fix', 'Fixation of anchor bolts'],
  ['delivery', 'Delivery'], ['installation', 'Installation']];
const CH_STD = [['a', 'Anchor bolts and templates'], ['b', 'Steel assembly bolts'], ['c', 'Sheeting fasteners'], ['d', 'Eave gutters and downspouts on sidewalls'],
  ['e', 'All necessary flashings, trims and all required accessories']];
const CH_BLD = [['main_frames', 'Type of mainframes'], ['hz_area', 'HZ AREA (m²)'], ['width', 'Width (mm)'], ['length', 'Length (mm)'], ['base_level', 'Base plate level'],
  ['eave_height', 'Eave height (mm)'], ['width_module', 'Width Module (m)'], ['roof_slope', 'Roof slope'], ['bay_spacing', 'Bay spacing (m)'], ['end_frames', 'Type of end frames'],
  ['endwall_cols', 'End wall column spacing'], ['int_bracing', 'Type of Internal wall bracing'], ['ext_bracing', 'Type of External wall bracing'],
  ['roof_cladding', 'Roof Cladding'], ['wall_cladding', 'Wall cladding']];
const CH_BLD_DEF = { main_frames: 'As Per Drawing', hz_area: 'As Per Drawing', base_level: '±0.00', width_module: 'As Per Drawing', roof_slope: 'As Per Drawing', bay_spacing: 'As Per Drawing',
  end_frames: 'As Per Drawing', endwall_cols: 'As Per Drawing', int_bracing: 'As Per Drawing', ext_bracing: 'As Per Drawing',
  roof_cladding: 'Sandwich panel thickness 5cm with 0.4 mm out and 0.4 inner G 120 gr/m2 density 40kg/m3', wall_cladding: 'Sandwich panel thickness 5cm with 0.4 mm out and 0.4 inner G 120 gr/m2 density 40kg/m3' };
const CH_PAINT = 'All steel members will be cleaned and painted at Rafco factory with Alkyd paints total DFT = 120 microns as the following:\n1st Coat: primer, DFT = 60 microns.\n2nd Coat: Finish, DFT = 60 microns.\nTouch-up might be applied at the site after installation.';
const newCharter = () => ({ wp: { steel: true, roof: true, wall: true }, scope: Object.fromEntries(CH_SCOPE.map(([k]) => [k, true])), std: Object.fromEntries(CH_STD.map(([k]) => [k, true])),
  buildings: [{ name: 'B01', ...CH_BLD_DEF }], painting: CH_PAINT, notes: '' });
const mmToM = v => { const n = Number(String(v || '').replace(/[^\d.]/g, '')); return n ? (n > 300 ? n / 1000 : n) : null; };

async function editCharter(r) {
  let isNew = !r || !r.id;   // round 11: a variation comes in as a new order with its number already chosen (P0009-V01)
  r = r && r.id ? r : { charter: newCharter(), received_date: today(), ...(r || {}) };
  const C = { ...newCharter(), ...(r.charter || {}) }; if (!C.buildings?.length) C.buildings = newCharter().buildings;
  S.page = 'rfqs'; buildNav();
  const ed = can.sales();
  const chk = (grp, k, l) => `<label class="chk"><input type="checkbox" data-c="${grp}.${k}" ${C[grp]?.[k] ? 'checked' : ''} ${ed ? '' : 'disabled'}> ${esc(l)}</label>`;
  function draw() {
    $('#page').innerHTML = `<div class="page-head"><span class="link" id="ch-back">→ ${isNew ? L('الأوردرات', 'Orders') : esc(r.pcode)}</span>
        <h1>${r.var_of ? `🔁 Variation — ${esc(r.var_of)} — Revision ${String(r.var_no || 1).padStart(2, '0')}` : isNew ? L('أوردر جديد — Project Charter', 'New Order — Project Charter') : 'Project Charter — ' + esc(r.pcode)}</h1><div class="grow"></div>
        ${ed ? `<button class="btn green" id="ch-save">${isNew ? L('حفظ وإرسال للاستيميشن', 'Save & send to Estimation') : L('حفظ', 'Save')}</button>` : ''}</div>
      <div class="charter" dir="ltr">
      <div class="card"><h3 class="sec" style="margin-top:0">Project Charter</h3><div class="form-grid">
        <div class="field"><label>Project No.</label><input value="${esc(r.pcode || L('تلقائي عند الحفظ', 'automatic on save'))}" disabled></div>
        <div class="field"><label>Created by</label><input value="${esc(r.created_by_name || S.profile.full_name || S.profile.email || '')}" disabled></div>
        <div class="field"><label>Date</label><input type="date" id="q-rec" value="${esc(r.received_date || today())}"></div>
        <div class="field span2"><label>Project Name *</label><input id="q-proj" value="${esc(r.project_name || '')}"></div>
        <div class="field"><label>Project Location *</label><input id="q-loc" value="${esc(r.location || '')}"></div>
        <div class="field span2"><label>The Client *</label><div style="display:flex;gap:6px"><select id="q-client" style="flex:1">${clientOptions(r.client_id)}</select>${ed ? `<button class="btn ghost sm" type="button" id="q-newc">+</button>` : ''}</div></div>
        <div class="field"><label>End User</label><input id="q-eu" value="${esc(r.end_user || '')}"></div>
        <div class="field"><label>Sales Engineer</label><input id="q-eng" value="${esc(r.engineer || S.profile.full_name || '')}"></div>
        <div class="field"><label>Quotation due date</label><input type="date" id="q-due" value="${esc(r.due_date || '')}"></div>
        <div class="field span2"><label>${L('إرفاق ملفات المشروع (رسومات، مواصفات، BOQ، إيميل العميل)', 'Attach project files (drawings, specs, BOQ, e-mail)')}</label>${ed ? `<div class="up-row"><input type="file" id="q-files" multiple><label class="btn ghost sm">📁 ${L('Attach folder', 'Attach folder')}<input type="file" id="q-dir" webkitdirectory directory multiple hidden></label><span class="muted" id="q-dirn"></span></div>
          <label style="margin-top:8px">📋 ${L('Attach BOQ (لو موجودة) — RAFCO AI بيقراها أوتوماتيك', 'Attach BOQ (if exists) — read automatically by RAFCO AI')}</label><input type="file" id="q-boq" accept=".xlsx,.xls,.csv,.pdf">` : ''}<div class="muted" style="font-size:12px">${L('بتترفع أوتوماتيك على جوجل درايف في فولدر المشروع', 'Uploaded automatically to the project folder on Google Drive')}</div></div></div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">A- Work Package</h3><div class="chks">${CH_WP.map(([k, l]) => chk('wp', k, l)).join('')}</div>
        <h3 class="sec">B- Scope of work includes</h3><div class="chks col">${CH_SCOPE.map(([k, l]) => chk('scope', k, l) + (k === 'std' ? `<div class="chks col sub">${CH_STD.map(([s, t]) => chk('std', s, t)).join('')}</div>` : '')).join('')}</div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">C- Building descriptions</h3>
        <div class="tbl-wrap"><table class="lines bdesc"><thead><tr><th>#</th><th>Item</th>${C.buildings.map((b, i) => `<th><input data-b="${i}.name" value="${esc(b.name)}" style="width:80px;font-weight:600">${ed && C.buildings.length > 1 ? ` <span class="del-line" data-bdel="${i}">✕</span>` : ''}</th>`).join('')}</tr></thead>
        <tbody>${CH_BLD.map(([k, l], j) => `<tr><td>${j + 1}</td><td>${esc(l)}</td>${C.buildings.map((b, i) => `<td>${['roof_cladding', 'wall_cladding'].includes(k) ? `<textarea data-b="${i}.${k}" rows="2">${esc(b[k] || '')}</textarea>` : `<input data-b="${i}.${k}" value="${esc(b[k] || '')}">`}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        ${ed ? `<button class="btn ghost sm" id="ch-badd" style="margin-top:6px">+ Building</button>` : ''}</div>
      ${typeof miscCardHtml === 'function' ? miscCardHtml(C, ed) : ''}
      <div class="card"><h3 class="sec" style="margin-top:0">D- Painting system</h3><textarea id="q-paint" rows="5" style="width:100%">${esc(C.painting || '')}</textarea>
        <h3 class="sec">Notes</h3><textarea id="q-notes" rows="3" style="width:100%">${esc(r.notes || '')}</textarea></div>
      </div>`;
    wire();
  }
  function collect() {
    $$('[data-c]').forEach(el => { const [g, k] = el.dataset.c.split('.'); C[g] = C[g] || {}; C[g][k] = el.checked; });
    $$('[data-b]').forEach(el => { const [i, k] = el.dataset.b.split('.'); C.buildings[Number(i)][k] = el.value.trim(); });
    C.painting = $('#q-paint').value.trim();
    if (typeof miscCollect === 'function') miscCollect(C);
  }
  function wire() {
    $('#ch-back').onclick = () => isNew ? go('rfqs') : openRfq(r.id, 'info');
    if (!ed) { $$('#page input,#page textarea,#page select').forEach(i => i.disabled = true); return; }
    $('#q-newc').onclick = () => editClient(null, async c => { await reloadClients(); $('#q-client').innerHTML = clientOptions(c.id); });
    $('#ch-badd').onclick = () => { collect(); C.buildings.push({ name: 'B' + String(C.buildings.length + 1).padStart(2, '0'), ...CH_BLD_DEF }); draw(); };
    $$('[data-bdel]').forEach(x => x.onclick = () => { collect(); C.buildings.splice(Number(x.dataset.bdel), 1); draw(); });
    $('#ch-save').onclick = save;
    if (typeof miscWire === 'function') miscWire(C, draw, collect);
  }
  async function save() {
    collect();
    const v = id => ($('#' + id)?.value || '').trim() || null;
    const d = { client_id: v('q-client') ? Number(v('q-client')) : null, project_name: v('q-proj'), location: v('q-loc'), engineer: v('q-eng'), received_date: v('q-rec'),
      due_date: v('q-due'), notes: v('q-notes'), end_user: v('q-eu'), charter: C,
      scope: [C.wp.steel && 'Steel Skeleton', C.wp.roof && 'Roof cladding', C.wp.wall && 'Wall cladding'].filter(Boolean).join(' + ') };
    const miss = [];
    if (!d.client_id) miss.push('The Client'); if (!d.project_name) miss.push('Project Name'); if (!d.location) miss.push('Project Location');
    C.buildings.forEach(b => { if (!b.name) miss.push('Building name'); });
    if (miss.length) return toast(L('مطلوب: ', 'Required: ') + miss.join('، '), true);
    if (save._busy) return; save._busy = true;
    $('#ch-save').disabled = true; const wasNew = isNew;
    try {
      let row;
      if (isNew) {
        let { data, error } = await S.sb.from('rfqs').insert({ ...d, ...(r.var_of ? { var_of: r.var_of, var_no: r.var_no, pcode: r.pcode, job_no: r.pcode } : {}), status: 'new' }).select().single();
        if (error && r.var_of && /duplicate|unique/i.test(error.message || '')) {   // round 12: the variation was already saved (first click) → update it instead
          ({ data, error } = await S.sb.from('rfqs').update(d).eq('pcode', r.pcode).select().single());
        }
        if (error) throw error;
        row = data; isNew = false; r = { ...(r || {}), ...row };   // a second click now updates, never inserts again
      } else {
        const { data, error } = await S.sb.from('rfqs').update(d).eq('id', r.id).select().single(); if (error) throw error; row = data;
      }
      // buildings for the estimation sheet
      const old = await fetchAll(() => S.sb.from('est_buildings').select('*').eq('rfq_id', row.id));
      for (const [i, b] of C.buildings.entries()) {
        const rec = { rfq_id: row.id, name: b.name, sort: i, width: mmToM(b.width), length: mmToM(b.length), eave_height: mmToM(b.eave_height), spans: b.width_module, bay_spacing: b.bay_spacing,
          roof_slope: b.roof_slope, frame_type: b.main_frames, end_walls: b.wall_cladding, side_walls: b.wall_cladding };
        const o = old.find(x => x.name === b.name);
        const { error } = o ? await S.sb.from('est_buildings').update(rec).eq('id', o.id) : await S.sb.from('est_buildings').insert(rec); if (error) throw error;
      }
      // round 12: files upload one by one (big files in parts); a failed file never blocks the order
      const bad = [];
      { const fs = [...($('#q-files')?.files || []), ...($('#q-dir')?.files || [])];
        if (fs.length) { const res = await attachFilesSafe(row.pcode, 'rfq', fs, { kind: 'client' }); bad.push(...res.failed); }
        const bq = $('#q-boq')?.files[0]; if (bq) { const res = await attachFilesSafe(row.pcode, 'rfq', [bq], { kind: 'boq' }); bad.push(...res.failed); if (!res.failed.length && typeof boqRead === 'function') boqRead(row, bq); } }
      try { if (typeof miscAfterSave === 'function') await miscAfterSave(row, C); } catch (e) { bad.push({ name: L('رسومات البنود المتنوعة', 'Misc. item drawings'), error: e.message }); }
      toast(wasNew ? `${L('تم إنشاء الأوردر', 'Order created')} ${row.pcode} — ${L('اتبعت للاستيميشن', 'sent to Estimation')}` : L('تم الحفظ', 'Saved'));
      await openRfq(row.id, 'info');
      if (bad.length) uploadFailedBox(row.pcode, 'rfq', bad);
    } catch (e) { fail(e); const b = $('#ch-save'); if (b) b.disabled = false; } finally { save._busy = false; }
  }
  draw();
}

// charter summary (read-only card) for every stage
function charterView(r) {
  const C = r.charter || {}; if (!C.buildings) return `<div class="muted">${L('لا يوجد Charter لهذا الطلب (طلب قديم).', 'No charter (old order).')}</div>`;
  const yes = o => Object.entries(o || {}).filter(([, v]) => v).map(([k]) => k);
  return `<div class="charter" dir="ltr"><div class="form-grid ro">
      <div><label>Project No.</label><b>${esc(r.pcode)}</b></div><div><label>Created by</label>${esc(r.created_by_name || '—')}</div><div><label>Date</label>${esc(r.received_date || '')}</div>
      <div><label>Project</label>${esc(r.project_name || '')}</div><div><label>Location</label>${esc(r.location || '')}</div><div><label>Client</label>${esc(r.client_name || '')}</div><div><label>End User</label>${esc(r.end_user || '—')}</div></div>
    <p><b>Work package:</b> ${CH_WP.filter(([k]) => C.wp?.[k]).map(x => x[1]).join(', ') || '—'}</p>
    <p><b>Scope:</b> ${CH_SCOPE.filter(([k]) => C.scope?.[k]).map(x => x[1]).join(' • ')}${C.scope?.std ? ' <span class="muted">(' + CH_STD.filter(([k]) => C.std?.[k]).map(x => x[0]).join(', ') + ')</span>' : ''}</p>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>Item</th>${C.buildings.map(b => `<th>${esc(b.name)}</th>`).join('')}</tr></thead><tbody>
      ${CH_BLD.map(([k, l]) => `<tr><td>${esc(l)}</td>${C.buildings.map(b => `<td>${esc(b[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p style="white-space:pre-wrap"><b>Painting:</b> ${esc(C.painting || '')}</p></div>`;
}

// ======================================================================
//  Flow actions on an order (shown in the order header)
// ======================================================================
function flowActions(r) {
  // Estimation sees only its own action; client & contract actions belong to Sales (note 4)
  const eng = S.page === 'estim', sales = can.sales() && !eng, est = can.est(), adm = can.admin();
  const b = [];
  if (['new'].includes(r.status) && est && eng) b.push(['est_start', L('ابدأ التسعير', 'Start pricing'), 'green']);
  if (r.status === 'quote_ready' && sales) { b.push(['dl_quote', L('تحميل العرض PDF', 'Download quotation PDF'), 'ghost']); b.push(['sent', L('✔ تم الإرسال للعميل', '✔ Sent to client'), 'green']); }
  if (['quoted', 'revised'].includes(r.status) && sales) {
    b.push(['client_ok', L('✔ العميل وافق', '✔ Client approved'), 'green']); b.push(['revise', L('العميل طلب تعديل', 'Client asked for revision'), 'ghost']);
    b.push(['lost', L('لم نُرسَ', 'Lost'), 'red']);
  }
  if (r.status === 'client_approved' && sales) b.push(['contract', L('رفع العقد للاعتماد', 'Submit contract for approval'), 'green']);
  if (r.status === 'contract_review' && adm && !eng) b.push(['decide', L('اعتماد / رفض العقد', 'Approve / reject contract'), 'green']);
  if (r.status === 'won' && !eng) b.push(['open_proj', L('فتح المشروع', 'Open project'), 'green']);
  if (TEST_MODE() && !['won', 'lost', 'cancelled'].includes(r.status)) b.push(['skip', L('⏩ المرحلة التالية (تيست)', '⏩ Next stage (test)'), 'test']);
  return b.map(([k, t, c]) => `<button class="btn ${c}" data-fa="${k}">${t}</button>`).join('');
}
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
function wireFlow(r) {
  const setSt = async (st, note) => { const { error } = await S.sb.from('rfqs').update({ status: st }).eq('id', r.id); if (error) return fail(error); if (note) await logEvent(r, 'note', note); refreshInbox(); openRfq(r.id); };
  const act = {
    est_start: () => setSt('estimating'),
    dl_quote: async () => { const { data } = await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }).limit(1).maybeSingle();
      if (!data?.pdf_path && !data?.docx_path) return toast(L('مفيش ملف عرض مرفوع', 'No quotation file'), true); downloadPath(data.pdf_path || data.docx_path); },
    sent: async () => { const { data } = await S.sb.from('quote_docs').select('id,rev').eq('rfq_id', r.id).order('rev', { ascending: false }).limit(1).maybeSingle();
      if (data) await S.sb.from('quote_docs').update({ status: 'sent' }).eq('id', data.id); setSt(data?.rev ? 'revised' : 'quoted'); },
    client_ok: async () => { await logEvent(r, 'client:ok', ''); setSt('client_approved'); },
    revise: async () => { const n = await prompt2(L('التعديل / الكومنتات المطلوبة من العميل', 'Client comments / requested changes')); if (!n) return; await logEvent(r, 'client:revise', n); setSt('estimating'); },
    lost: async () => { const n = await prompt2(L('سبب عدم الترسية', 'Reason')); if (n === null) return; await S.sb.from('rfqs').update({ lost_reason: n }).eq('id', r.id); await logEvent(r, 'client:lost', n); setSt('lost'); },
    contract: () => submitContract(r),
    decide: () => decideContract(r),
    open_proj: () => openProject(r.pcode),
    skip: () => skipStage(r)
  };
  $$('[data-fa]').forEach(x => x.onclick = () => act[x.dataset.fa]());
}
// ---------- test mode: the admin can push an order to the next stage without the paperwork ----------
const TEST_MODE = () => S.profile?.role === 'admin' && S.testMode !== false;
async function skipStage(r) {
  const NEXT = { new: 'estimating', estimating: 'quote_ready', hold: 'estimating', quote_ready: 'quoted', quoted: 'client_approved', revised: 'client_approved', client_approved: 'contract_review', contract_review: 'won' };
  const nx = NEXT[r.status]; if (!nx) return;
  if (!(await confirmBox(`${L('تيست: نقل', 'Test: move')} ${r.pcode} ${L('من', 'from')} "${RFQ_ST[r.status]}" ${L('إلى', 'to')} "${RFQ_ST[nx]}"؟`))) return;
  try {
    if (nx === 'won') {
      let { data: c } = await S.sb.from('contracts').select('id').eq('rfq_id', r.id).eq('status', 'pending').limit(1).maybeSingle();
      if (!c) { const ins = await S.sb.from('contracts').insert({ rfq_id: r.id, pcode: r.pcode, value: Math.round(nz(r.doc_total) * 1.15 * 100) / 100 || null, notes: 'TEST' }).select('id').single(); if (ins.error) throw ins.error; c = ins.data; }
      const { error } = await S.sb.rpc('decide_contract', { p_id: c.id, p_ok: true, p_note: 'TEST' }); if (error) throw error;
      await loadMaster();
    } else {
      if (nx === 'contract_review') { const { error } = await S.sb.from('contracts').insert({ rfq_id: r.id, pcode: r.pcode, value: Math.round(nz(r.doc_total) * 1.15 * 100) / 100 || null, notes: 'TEST' }); if (error) throw error; }
      const { error } = await S.sb.from('rfqs').update({ status: nx }).eq('id', r.id); if (error) throw error;
    }
    await logEvent(r, 'note', 'TEST skip → ' + nx);
    refreshInbox(); toast(L('تم النقل (تيست)', 'Moved (test)')); openRfq(r.id);
  } catch (e) { fail(e); }
}

function submitContract(r) {
  const m = modal({ title: L('رفع العقد للاعتماد — ', 'Contract for approval — ') + r.pcode, body: `<div class="form-grid">
      <div class="field"><label>${L('قيمة العقد SAR (شامل الضريبة) *', 'Contract value SAR (incl. VAT) *')}</label><input id="ct-v" class="ltr" value="${esc(r.doc_total ? Math.round(r.doc_total * 1.15 * 100) / 100 : '')}"></div>
      <div class="field"><label>${L('رقم أمر الشراء / العقد', 'PO / contract no.')}</label><input id="ct-po" class="ltr"></div>
      <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="ct-d" value="${today()}"></div>
      <div class="field span2"><label>${L('ملف العقد / PO *', 'Contract / PO file *')}</label><input type="file" id="ct-f" multiple></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="ct-n"></div>
      ${r.var_of ? `<div class="field span2"><label>🔁 Variation — ${L('نوع العقد', 'Contract type')}</label><div class="chks col"><label class="chk"><input type="radio" name="ct-fr" value="0" checked> ${L('عقد للجزء الإضافي بس (بيتضاف على قيمة العقد)', 'A contract for the extra part only (added to the contract value)')}</label><label class="chk"><input type="radio" name="ct-fr" value="1"> ${L('العقد كله معدّل (بيحل محل العقد القديم)', 'A fully revised contract (replaces the old one)')}</label></div></div>` : ''}</div>`, foot: `<button class="btn green" id="ct-ok">${L('إرسال للاعتماد', 'Send for approval')}</button>` });
  $('#ct-ok', m.el).onclick = async () => {
    const v = nz($('#ct-v', m.el).value), fs = [...$('#ct-f', m.el).files];
    if (!TEST_MODE() && (!v || !fs.length)) return toast(L('القيمة وملف العقد مطلوبين', 'Value and file are required'), true);
    try {
      const paths = fs.length ? await uploadFiles(r.pcode, 'contract', fs) : [null];
      const { error } = await S.sb.from('contracts').insert({ rfq_id: r.id, pcode: r.pcode, value: v, po_no: $('#ct-po', m.el).value.trim() || null, po_date: $('#ct-d', m.el).value || null, file_path: paths[0], notes: $('#ct-n', m.el).value.trim() || null, ...(r.var_of ? { full_rev: $('[name="ct-fr"]:checked', m.el)?.value === '1' } : {}) });
      if (error) throw error;
      await S.sb.from('rfqs').update({ status: 'contract_review' }).eq('id', r.id);
      m.close(); toast(L('اتبعت للاعتماد', 'Sent for approval')); refreshInbox(); openRfq(r.id);
    } catch (e) { fail(e); }
  };
}
async function decideContract(r) {
  const { data: c } = await S.sb.from('contracts').select('*').eq('rfq_id', r.id).eq('status', 'pending').order('id', { ascending: false }).limit(1).maybeSingle();
  if (!c) return toast(L('مفيش عقد معلق', 'No pending contract'), true);
  const m = modal({ title: L('اعتماد العقد — ', 'Contract approval — ') + r.pcode, body: `<div class="form-grid ro">
      <div><label>${L('العميل', 'Client')}</label>${esc(r.client_name || '')}</div><div><label>${L('المشروع', 'Project')}</label>${esc(r.project_name || '')}</div>
      <div><label>${L('القيمة', 'Value')}</label><b class="num">${money(c.value)} SAR</b></div><div><label>PO</label>${esc(c.po_no || '—')} ${esc(c.po_date || '')}</div></div>
      ${c.notes ? `<p>${esc(c.notes)}</p>` : ''}<p><span class="link" id="dc-f">${L('فتح ملف العقد', 'Open contract file')}</span></p>
      <div class="field"><label>${L('ملاحظة القرار', 'Decision note')}</label><input id="dc-n"></div>
      <p class="muted">${L('عند الاعتماد: الأوردر يتحول لمشروع بنفس الرقم ويظهر في إدارة المشاريع أوتوماتيك.', 'On approval the order becomes a project with the same number and appears in Project Management.')}</p>`,
    foot: `<button class="btn green" id="dc-ok">${L('✔ اعتماد', '✔ Approve')}</button><button class="btn red" id="dc-no">${L('✖ رفض', '✖ Reject')}</button>` });
  $('#dc-f', m.el).onclick = () => downloadPath(c.file_path);
  const go2 = async ok => { const { error } = await S.sb.rpc('decide_contract', { p_id: c.id, p_ok: ok, p_note: $('#dc-n', m.el).value.trim() || null }); if (error) return fail(error);
    m.close(); await loadMaster(); refreshInbox(); toast(ok ? L('تم الاعتماد — اتعمل المشروع ', 'Approved — project created ') + r.pcode : L('تم الرفض', 'Rejected')); openRfq(r.id); };
  $('#dc-ok', m.el).onclick = () => go2(true); $('#dc-no', m.el).onclick = () => go2(false);
}

// ======================================================================
//  Inbox: what is waiting for me (badges on the panels + new-item alerts)
// ======================================================================
let INBOX = {}, inboxTimer = null;
async function inboxCounts() {
  const role = S.profile.role, adm = role === 'admin', out = { sales: 0, eng: 0, pm: 0, fab: 0, inst: 0, proc: 0, items: [] };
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
function paintBadges() {
  const n = INBOX; if (!n.items) return;
  for (const k of ['sales', 'eng', 'pm', 'fab', 'inst', 'proc', 'acc', 'store', 'hr']) {
    const t = $(`.tile[data-m="${k}"]`); if (!t) continue;
    let bd = $('.badge', t); if (!bd) { bd = document.createElement('span'); bd.className = 'badge'; t.appendChild(bd); }
    bd.textContent = n[k] || ''; bd.style.display = n[k] ? '' : 'none';
  }
  const ib = $('#nav-links a[data-p="inbox"] .t'); if (ib) ib.innerHTML = L('صندوق الوارد', 'Inbox') + (n.items.length ? ` <span class="badge in-nav">${n.items.length}</span>` : '');
}
{ const h = PAGES.home.r; PAGES.home.r = async () => { await h(); paintBadges(); }; }
function startInbox() {
  S.sb.from('app_settings').select('key,value').in('key', ['test_mode', 'drive_on']).then(({ data }) => { const g = k => (data || []).find(x => x.key === k);
    S.testMode = g('test_mode') ? g('test_mode').value !== false : true; S.driveOn = !!(g('drive_on') && g('drive_on').value === true); }); refreshInbox(true); clearInterval(inboxTimer); inboxTimer = setInterval(() => refreshInbox(false), 60000); }
PAGES.inbox = { t: 'صندوق الوارد', ico: '📥', r: () => pageInbox(), g: 'home' };
async function pageInbox() {
  await refreshInbox(true);
  const MN = { sales: L('المبيعات', 'Sales'), eng: L('الهندسة', 'Engineering'), pm: L('إدارة المشاريع', 'Project Management'), fab: L('التصنيع', 'Fabrication'), inst: L('التركيب', 'Installation'), proc: L('المشتريات', 'Procurement'), acc: L('الحسابات', 'Accounting'), pc: L('بروجكت / كوست كنترول', 'Project / Cost Control') , store: L('المخازن', 'Store'), hr: L('الموارد البشرية', 'HR')};
  $('#page').innerHTML = `<div class="page-head"><h1>${L('صندوق الوارد', 'Inbox')}</h1></div>
    ${INBOX.items.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('القسم', 'Module')}</th><th>${L('رقم المشروع', 'Project No.')}</th><th>${L('المطلوب', 'To do')}</th></tr></thead><tbody>
    ${INBOX.items.map((i, k) => `<tr data-k="${k}" style="cursor:pointer"><td>${esc(MN[i[0]])}</td><td><b class="ltr">${esc(i[1])}</b></td><td>${esc(i[2])}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty">${L('مفيش حاجة مستنياك ✔', 'Nothing waiting for you ✔')}</div>`}`;
  $$('tr[data-k]').forEach(tr => tr.onclick = () => openByCode(INBOX.items[Number(tr.dataset.k)]));
}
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
async function pagePmProjects() {
  const ps = await fetchAll(() => S.sb.from('v_projects').select('*').order('created_at', { ascending: false }));
  const rows = ps.filter(p => /^P\d+$/.test(p.project_no) || p.rfq_id);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('المشاريع', 'Projects')}</h1><div class="grow"></div><span class="muted">${L('كل مشروع معتمد بييجي هنا أوتوماتيك بنفس رقمه', 'Every approved order arrives here automatically with its number')}</span></div><div id="pm-grid"></div>`;
  grid($('#pm-grid'), { rows, onRow: p => openProject(p.project_no), footer: true, cols: [
    { key: 'project_no', label: L('رقم المشروع', 'Project No.'), f: p => `<b class="ltr">${esc(p.project_no)}</b>` }, { key: 'name', label: L('المشروع', 'Project') },
    { key: 'client_name', label: L('العميل', 'Client') }, { key: 'pm_name', label: L('مدير المشروع', 'PM') },
    { key: 'contract_value', label: L('قيمة العقد', 'Contract value'), num: true, sum: true },
    { key: 'stages', label: L('المراحل', 'Stages'), f: p => Object.keys(STAGES).map(s => p.stages?.[s] ? stageChip(s, p.stages[s]) : '').join(' ') || `<span class="pill ret">${L('بانتظار أوامر', 'Awaiting orders')}</span>` }] });
}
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
const ORDER_TITLES = { design: 'Design & approval drawings', detailing: 'Shop / workshop drawings (Tekla)', procurement: 'Raw materials purchasing', fabrication: 'Fabrication', installation: 'Erection at site' };
function issueOrder(p, stage) {
  const blds = (p.charter?.buildings || []).map(b => b.name);
  const m = modal({ title: `${L('أمر', 'Order')} ${L(STAGES[stage].ar, STAGES[stage].en)} — ${p.project_no}`, body: `<div class="form-grid">
      <div class="field span2"><label>${L('الأمر *', 'Order *')}</label><input id="io-t" class="ltr" value="${esc(ORDER_TITLES[stage] + (blds.length ? ' — ' + blds.join(', ') : ''))}"></div>
      ${['design', 'detailing', 'fabrication'].includes(stage) ? `<div class="field"><label>${L('الفيز (Phase)', 'Phase')}</label><input type="number" min="1" id="io-ph" value="1"><div class="muted" id="io-rv" style="font-size:12px"></div></div>` : ''}
      <div class="field"><label>${L('المسؤول', 'Assignee')}</label><input id="io-a"></div><div class="field"><label>${L('مطلوب في', 'Due date')}</label><input type="date" id="io-d"></div>
      <div class="field span2"><label>${L('تعليمات', 'Instructions')}</label><textarea id="io-n" rows="3"></textarea></div></div>
      <p class="muted">${L('الأمر بيوصل أوتوماتيك لقسم ', 'The order goes automatically to ')}${esc(L(STAGES[stage].ar, STAGES[stage].en))} ${L('بنفس رقم المشروع.', 'with the same project number.')}</p>`,
    foot: `<button class="btn green" id="io-ok">${L('إصدار الأمر', 'Issue order')}</button>` });
  if ($('#io-ph', m.el)) S.sb.from('project_orders').select('phase').eq('project_no', p.project_no).eq('stage', stage).neq('status', 'cancelled').then(({ data }) => { const mx = Math.max(0, ...(data || []).map(x => nz(x.phase || 1))); $('#io-ph', m.el).value = mx + 1; });
  if ($('#io-ph', m.el) && ['design', 'detailing'].includes(stage)) { const hint = async () => { const ph = Math.max(1, Math.round(nz($('#io-ph', m.el).value) || 1));
      const prev = await fetchAll(() => S.sb.from('eng_jobs').select('rev').eq('project_no', p.project_no).eq('stage', stage).eq('phase', ph)).catch(() => []);
      $('#io-rv', m.el).textContent = prev.length ? `${L('الفيز ده عليه شغل قبل كده — الأمر ده هيبقى', 'This phase already has work — this order becomes')} Rev${revS(Math.max(...prev.map(x => nz(x.rev))) + 1)}` : `${L('فيز جديد', 'New phase')} — Rev${revS(0)}`; };
    $('#io-ph', m.el).oninput = hint; setTimeout(hint, 300); }
  $('#io-ok', m.el).onclick = async () => {
    const t = $('#io-t', m.el).value.trim(); if (!t) return toast(L('اكتب الأمر', 'Write the order'), true);
    const phase = $('#io-ph', m.el) ? Math.max(1, Math.round(nz($('#io-ph', m.el).value) || 1)) : null;
    const { data: od, error } = await S.sb.from('project_orders').insert({ project_no: p.project_no, stage, title: t, assignee: $('#io-a', m.el).value.trim() || null, due_date: $('#io-d', m.el).value || null,
      notes: $('#io-n', m.el).value.trim() || null, issued_name: S.profile.full_name, phase }).select().single();
    if (error) return fail(error);
    if (['design', 'detailing'].includes(stage)) {   // a new order on a phase that already has work = the next revision of that phase (round 3, note 3)
      const prev = await fetchAll(() => S.sb.from('eng_jobs').select('rev').eq('project_no', p.project_no).eq('stage', stage).eq('phase', phase || 1)).catch(() => []);
      const rev = prev.length ? Math.max(...prev.map(x => nz(x.rev))) + 1 : 0;
      const { error: e2 } = await S.sb.from('eng_jobs').insert({ order_id: od.id, project_no: p.project_no, stage, rev, phase: phase || 1, status: 'unassigned', notes: $('#io-n', m.el).value.trim() || null }); if (e2) return fail(e2);
      if (rev) await logEvent({ pcode: p.project_no }, 'note', `${L(STAGES[stage].ar, STAGES[stage].en)} P${phase || 1} → Rev${revS(rev)}`); } m.close(); toast(L('تم إصدار الأمر', 'Order issued')); refreshInbox(); openProject(p.project_no);
  };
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
async function pageApprovals() {
  const cs = await fetchAll(() => S.sb.from('contracts').select('*').order('id', { ascending: false }));
  const rs = Object.fromEntries((await fetchAll(() => S.sb.from('v_rfqs').select('id,pcode,project_name,client_name,status'))).map(r => [r.id, r]));
  $('#page').innerHTML = `<div class="page-head"><h1>${L('اعتماد العقود', 'Contract approvals')}</h1></div><div id="ap-grid"></div>`;
  grid($('#ap-grid'), { rows: cs.map(c => ({ ...c, ...rs[c.rfq_id], id: c.id, rid: c.rfq_id, cst: c.status })), footer: false, onRow: c => openRfq(c.rid, 'info'), cols: [
    { key: 'pcode', label: L('رقم المشروع', 'Project No.'), f: c => `<b class="ltr">${esc(c.pcode)}</b>` }, { key: 'project_name', label: L('المشروع', 'Project') }, { key: 'client_name', label: L('العميل', 'Client') },
    { key: 'value', label: L('القيمة', 'Value'), num: true }, { key: 'submitted_at', label: L('تاريخ الرفع', 'Submitted'), f: c => `<span class="num">${esc(String(c.submitted_at).slice(0, 10))}</span>` },
    { key: 'cst', label: L('الحالة', 'Status'), f: c => `<span class="pill ${c.cst === 'approved' ? 'in' : c.cst === 'rejected' ? 'out' : 'ret'}">${esc({ pending: L('بانتظار الاعتماد', 'Pending'), approved: L('معتمد', 'Approved'), rejected: L('مرفوض', 'Rejected') }[c.cst])}</span>` }] });
}

// ---------- admin settings: Google Drive, test mode ----------
PAGES.settings = { t: 'الإعدادات', ico: '⚙', r: () => pageSettings(), g: 'admin' };
async function pageSettings() {
  const { data } = await S.sb.from('app_settings').select('key,value').in('key', ['test_mode', 'drive_on']);
  const g = k => (data || []).find(x => x.key === k)?.value;
  const test = g('test_mode') !== false;
  $('#page').innerHTML = `<div class="page-head"><h1>${L('الإعدادات', 'Settings')}</h1></div>
    <div class="card"><h3 class="sec" style="margin-top:0">☁ ${L('جوجل درايف — رفع الملفات', 'Google Drive — file uploads')}</h3>
      <p>${g('drive_on') === true ? '✔ ' + L('مربوط — كل الملفات اللي بتترفع من البرنامج بتروح على My Drive / Rafco / ERP — فولدر لكل مشروع تحت Projects، والـ HR والمخازن والصيانة والتحركات والحسابات في فولدرات لوحدها…', 'Linked — every upload goes to My Drive / Rafco / ERP folder on the Drive, one folder per project') : L('مش مربوط لسه — الملفات بتترفع مؤقتاً على سيرفر البرنامج.', 'Not linked yet — files go to the app server for now.')}</p>
      <button class="btn green" id="st-drive">${L('حالة / ربط جوجل درايف', 'Status / link Google Drive')}</button></div>
    <div class="card"><h3 class="sec" style="margin-top:0">🧪 ${L('وضع التيست', 'Test mode')}</h3>
      <p>${L('في وضع التيست المدير بيشوف زرار "⏩ المرحلة التالية" على كل أوردر، يعدّيه من مرحلة للي بعدها من غير عقد ولا ملفات لحد ما يوصل مشروع في إدارة المشاريع.', 'In test mode the admin sees "⏩ Next stage" on every order to move it forward without paperwork, up to a project in Project Management.')}</p>
      <label class="chk"><input type="checkbox" id="st-test" ${test ? 'checked' : ''}> ${L('وضع التيست شغال', 'Test mode on')}</label></div>`;
  $('#st-drive').onclick = () => driveSettings();
  $('#st-test').onchange = async e => {
    const { error } = await S.sb.from('app_settings').upsert({ key: 'test_mode', value: e.target.checked, updated_at: new Date().toISOString() }); if (error) return fail(error);
    S.testMode = e.target.checked; toast(L('تم الحفظ', 'Saved'));
  };
}
