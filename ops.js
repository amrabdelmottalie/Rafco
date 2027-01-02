/* RAFCO ERP — operations (notes 6..15): project stages for the PM, design / detailing jobs with client codes, Tekla lists → items,
   fabrication stages, fabricated items store, delivery notes, installation, purchase requests from engineering. */
'use strict';

// ---------------- roles, departments ----------------
Object.assign(ROLE_AR, { dept_head: 'رئيس قسم', engineer: 'مهندس', hr: 'موارد بشرية', accountant: 'محاسب', pm: 'مدير مشاريع', fabrication: 'تصنيع', installation: 'تركيب' });
Object.assign(EN, { 'رئيس قسم': 'Department head', 'مهندس': 'Engineer', 'موارد بشرية': 'HR', 'محاسب': 'Accountant' });
const DEPTS = { design: 'التصميم', detailing: 'الديتيلنج', estimation: 'الاستيميشن', fabrication: 'التصنيع', installation: 'التركيب', store: 'المخازن', procurement: 'المشتريات', accounts: 'الحسابات', hr: 'الموارد البشرية', sales: 'المبيعات' };
const ME = () => S.profile || {};
const isAdm = () => ME().role === 'admin';
const isHead = d => isAdm() || (posIs('head') ? headOf(d) || (d === 'engineering' && (headOf('design') || headOf('estimation'))) : ME().role === 'dept_head' && (!ME().dept || ME().dept === d || (ME().dept === 'estimation' && ['design', 'engineering'].includes(d))));
const isEngr = d => hasR(['engineer', 'engineering']) && (!ME().dept || ME().dept === d);
for (const k of Object.keys(STAGES)) STAGES[k].role = [...new Set([...(STAGES[k].role || []), 'dept_head', 'engineer'])];
MODULES.eng.roles = ['engineering', 'pm', 'dept_head', 'engineer'];
MODULES.fab.roles = ['fabrication', 'pm', 'dept_head'];
MODULES.inst.roles = ['installation', 'pm', 'dept_head'];
MODULES.store.roles = [...new Set([...MODULES.store.roles, 'pm', 'installation', 'fabrication'])];
MODULES.pm.roles = [...new Set([...MODULES.pm.roles, 'dept_head', 'accountant'])];
const pbar = (pct, w = 120) => `<span class="pbar" style="width:${w}px"><i style="width:${Math.max(0, Math.min(100, pct || 0))}%"></i></span> <b class="num">${fmt(pct || 0, 0)}%</b>`;
const YNH = { yes: ['in', '✔'], no: ['gray', '—'], hold: ['out', '⏸'] };
const ynh = v => `<span class="pill ${YNH[v || 'no'][0]}">${YNH[v || 'no'][1]}</span>`;
const pname = c => (S.projects || []).find(p => p.project_no === c)?.name || '';

// ---------------- files attached to a job / document (Drive when linked) ----------------
async function attachFiles(pcode, folder, files, extra = {}) {
  const out = [];
  for (const f of files) {
    const nm = f._rel || f.webkitRelativePath || f.name;   // round 10: folder uploads keep their sub-folders
    S._job = extra.job_id ?? null; let path; try { path = await putFile(pcode, folder, nm, f); } finally { S._job = null; }
    if (String(path).startsWith('gdrive:')) await S.sb.from('project_files').update(extra).eq('drive_id', path.slice(7));
    else await S.sb.from('project_files').insert({ pcode, folder, name: nm, drive_id: 'sb:' + path, size: f.size || null, mime: f.type || null, uploaded_by_name: ME().full_name, ...extra });
    out.push(path);
  }
  return out;
}
// round 12: upload many files, keep going when one fails; returns { ok:[names], failed:[{name,error,file}] }
async function attachFilesSafe(pcode, folder, files, extra = {}) {
  const ok = [], failed = [], list = [...files], box = document.createElement('div');
  box.className = 'up-prog'; document.body.appendChild(box);
  try {
    for (const [i, f] of list.entries()) {
      const nm = f._rel || f.webkitRelativePath || f.name;
      box.innerHTML = `⏫ ${L('رفع الملفات', 'Uploading')} ${i + 1} / ${list.length}<br><span class="ltr">${esc(nm)}</span> <span class="muted">${(f.size / 1048576).toFixed(1)} MB</span>`;
      try { await attachFiles(pcode, folder, [f], extra); ok.push(nm); } catch (e) { failed.push({ name: nm, error: e.message, file: f }); }
    }
  } finally { box.remove(); }
  return { ok, failed };
}
function uploadFailedBox(pcode, folder, bad, extra = { kind: 'client' }) {
  const m = modal({ title: L('⚠ ملفات ما اترفعتش', '⚠ Files not uploaded'), body: `<div class="msg warn">${L('الأوردر اتحفظ. الملفات دي بس ما اترفعتش:', 'The order is saved. Only these files failed:')}</div>
    <ul class="ltr">${bad.map(b => `<li><b>${esc(b.name)}</b> <span class="muted">— ${esc(String(b.error || '').slice(0, 120))}</span></li>`).join('')}</ul>`,
    foot: `${bad.some(b => b.file) ? `<button class="btn green" id="uf-retry">${L('🔁 رفع تاني', '🔁 Retry')}</button>` : ''}<button class="btn ghost" id="uf-x">${L('بعدين', 'Later')}</button>` });
  $('#uf-x', m.el).onclick = () => m.close();
  const rt = $('#uf-retry', m.el); if (rt) rt.onclick = async () => { m.close(); const res = await attachFilesSafe(pcode, folder, bad.filter(b => b.file).map(b => b.file), extra); if (res.failed.length) uploadFailedBox(pcode, folder, res.failed, extra); else toast(L('تم رفع كل الملفات', 'All files uploaded')); };
}
const fileRef = row => String(row.drive_id).startsWith('sb:') ? row.drive_id.slice(3) : 'gdrive:' + row.drive_id;
const KIND_AR = { ifc: 'IFC Model', erection: L('رسومات التركيب', 'Erection drawings'), model: 'Tekla Model', drawings: 'Drawings', reports: 'Reports', assembly_list: 'Assembly List', part_list: 'Part List', bolt_list: 'Bolt List', submission: L('ملفات التسليم', 'Submission'),
  client_comments: L('ملاحظات العميل', 'Client comments'), approval: L('ملف الاعتماد', 'Approval'), invoice: L('فاتورة', 'Invoice'), dn: L('إشعار تسليم', 'Delivery note'), signed_dn: L('إشعار تسليم موقّع', 'Signed DN') };
// Windows / AutoCAD files nobody wants to see (old uploads listed them; the server skips them now)
const JUNK_FILE = /(^|[\\/])(desktop\.ini|thumbs\.db|\.ds_store|~\$[^\\/]*)$|\.dwl2?$/i;
const isJunk = f => JUNK_FILE.test(f.name || '');
// files the engine writes for itself ("ERP internal works" on the Drive): not for Projects Management
// the design data file that the Tekla station reads (RAFCO-Frame's zip, or its four files in a design job). Ours only (Amro, 2 Jan 2027): never in a ZIP, a mail or a list that goes to a client.
// The plain names count only in the design folder: a client may send a members.xlsx of his own
const isTeklaData = f => /(^|\/)[^/]*design-data[^/]*\.(zip|json)$/i.test(f.name || '') || (f.folder === 'design' && /(^|\/)((secondary-)?members|connections)\.xlsx$/i.test(f.name || ''));
const teklaTag = f => (isTeklaData(f) ? ` <span class="pill ret" data-tkd-tag>${L('داخلي للتيكلا، مش للعميل', 'Internal for Tekla, not for the client')}</span>` : '');
const isInternal = f => isTeklaData(f) || /(^|\/)(view3d|view_(front|side|plan|specs)|quote_page3)\.png$|(^|\/)P\d{4}\b[^/]* - (FOUNDATION CALCULATION NOTE|CALCULATION NOTE|DESIGN DATA|NESTING PLAN|STAAD 2D FRAMES|STAAD 3D MODEL)\b[^/]* Rev ?\d+|(^|\/)ERP internal works\//i.test(f.name || '');
function filesHtml(rows, key = 'pf') {
  if (rows.every(isJunk)) return `<div class="muted">${L('لا توجد ملفات', 'No files')}</div>`;
  return `<ul class="flist">${rows.map((f, i) => isJunk(f) ? '' : `<li><span class="pill gray">${esc(KIND_AR[f.kind] || f.kind || '')}</span> <span class="link ltr" data-${key}="${i}">${esc(f.name)}</span>${teklaTag(f)} <span class="muted">— ${esc(f.uploaded_by_name || '')} ${esc(String(f.created_at || '').slice(0, 10))}</span></li>`).join('')}</ul>`;
}
function wireFiles(el, rows, key = 'pf') { $$(`[data-${key}]`, el).forEach(a => a.onclick = () => { const f = rows[Number(a.dataset[key])]; downloadPath(fileRef(f), f.name); });
  $$(`[data-${key}]`, el).forEach(a => { const f = rows[Number(a.dataset[key])]; if (f && !a.nextElementSibling?.classList.contains('drv-l')) a.insertAdjacentHTML('afterend', drvA(fileRef(f))); }); }

// ---------------- progress per stage (weights) ----------------
const FAB_ST = [['st_fab', 'Fabrication', 'تجميع'], ['st_weld', 'Welding', 'لحام'], ['st_blast', 'Sand Blasting', 'سانڤ بلاست'], ['st_paint', 'Painting', 'دهان'], ['st_deliv', 'Delivery', 'توريد']];
const INST_ST = [['st_lift', 'Lifting', 'رفع'], ['st_torque', 'Torquing', 'ربط بالعزم'], ['st_handover', 'Handing over', 'تسليم']];
// replaced later — see the newer version
var instProgress;   // replaced later — see the newer version

// ======================================================================
//  Project Management — one screen per project (note 6)
// ======================================================================
openProject = async function (code, tab) {
  S.page = 'pmprojects'; buildNav();
  const [{ data: p }, orders, { data: r }] = await Promise.all([S.sb.from('v_projects').select('*').eq('project_no', code).maybeSingle(),
    fetchAll(() => S.sb.from('project_orders').select('*').eq('project_no', code).order('id')), S.sb.from('v_rfqs').select('*').eq('pcode', code).maybeSingle()]);
  if (!p) return toast(L('المشروع مش موجود', 'Project not found'), true);
  const [contract, quote, prog] = await Promise.all([
    r ? S.sb.from('contracts').select('*').eq('rfq_id', r.id).eq('status', 'approved').order('id', { ascending: false }).limit(1).maybeSingle().then(x => x.data) : null,
    r ? fetchAll(() => S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false })).then(d => d.find(x => x.released_at) || null) : null,
    stageProgress(code)]);
  const pm = can.pm();
  const ordOf = st => orders.filter(o => o.stage === st && o.status !== 'cancelled').sort((a, b) => b.id - a.id)[0];
  // keep the stored progress up to date for the projects list
  for (const st of Object.keys(STAGES)) { const o = ordOf(st); if (o && Math.round(nz(o.progress)) !== Math.round(prog[st])) S.sb.from('project_orders').update({ progress: Math.round(prog[st] * 10) / 10 }).eq('id', o.id).then(() => {}); }
  tab = tab || 'design';
  $('#page').innerHTML = `<div class="page-head"><h1 class="ltr pcode-big">${esc(code)}</h1><h1>— ${esc(p.name)}</h1><div class="grow"></div>
      ${r ? `<button class="btn ghost" id="pj-rfq">${L('ملف الأوردر', 'Order file')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v">${esc(p.client_name || '—')}</div><div class="l">${L('العميل', 'Client')}</div></div>
      <div class="kpi"><div class="v num">${money(p.contract_value)}</div><div class="l">${L('قيمة العقد SAR', 'Contract SAR')}</div></div>
      <div class="kpi"><div class="v">${esc(p.pm_name || '—')} ${pm ? `<span class="link" id="pj-pm" style="font-size:13px">${L('تعديل', 'edit')}</span>` : ''}</div><div class="l">${L('مدير المشروع', 'Project manager')}</div></div>
      <div class="kpi"><div class="v num">${esc(p.start_date || '')}</div><div class="l">${L('تاريخ البدء', 'Start date')}</div></div></div>
    <div class="pj-docs">
      <div class="card"><h3 class="sec" style="margin-top:0">📑 ${L('العقد المعتمد', 'Approved contract')}</h3>${contract ? `<div>${L('القيمة', 'Value')}: <b class="num">${money(contract.value)}</b> — ${L('اعتمد في', 'approved')} <span class="num">${esc(String(contract.decided_at || contract.submitted_at || '').slice(0, 10))}</span>
        ${contract.notes ? `<div class="muted">${esc(contract.notes)}</div>` : ''}</div>${contract.file_path ? `<button class="btn ghost sm" id="pj-cf" style="margin-top:6px">${L('فتح / تحميل العقد', 'Open / download contract')}</button>${drvA(contract.file_path)}` : `<div class="muted">${L('بدون ملف', 'no file')}</div>`}` : `<div class="muted">${L('لا يوجد عقد مرفوع', 'No contract file')}</div>`}</div>
      <div class="card"><h3 class="sec" style="margin-top:0">📄 ${L('آخر كوتيشن صادر', 'Latest released quotation')}</h3>${quote ? `<div class="ltr">Rev${revS(quote.rev)} — ${money(quote.total)} SAR <span class="muted">(${esc(String(quote.released_at).slice(0, 10))})</span></div>
        ${quote.pdf_path || quote.docx_path ? `<button class="btn ghost sm" id="pj-qf" style="margin-top:6px">${quote.pdf_path ? 'PDF' : 'Word'}</button>${drvA(quote.pdf_path || quote.docx_path)}` : ''}` : `<div class="muted">${L('لا يوجد', 'None')}</div>`}</div></div>
    <div class="stage-tabs">${Object.entries(STAGES).map(([k, s]) => { const o = ordOf(k); return `<a data-st="${k}" class="${k === tab ? 'active' : ''}"><div class="t">${esc(L(s.ar, s.en))}</div>
        <div>${o ? `<span class="pill ${OCLS[o.status]}">${esc(OST[o.status])}</span>` : `<span class="pill gray">${L('لم تبدأ', 'Not started')}</span>`}</div><div>${pbar(prog[k], 90)}</div></a>`; }).join('')}
      <a data-st="ch" class="${tab === 'ch' ? 'active' : ''}"><div class="t">Project Charter</div></a><a data-st="files" class="${tab === 'files' ? 'active' : ''}"><div class="t">${L('الملفات', 'Files')}</div></a><a data-st="tl" class="${tab === 'tl' ? 'active' : ''}"><div class="t">${L('السجل', 'Timeline')}</div></a></div>
    <div id="pj-body"></div>`;
  if (r) $('#pj-rfq').onclick = () => openRfq(r.id, 'quotes');
  if (contract?.file_path) $('#pj-cf').onclick = () => downloadPath(contract.file_path);
  if (quote && $('#pj-qf')) $('#pj-qf').onclick = () => downloadPath(quote.pdf_path || quote.docx_path);
  if (pm) $('#pj-pm').onclick = async () => { const n = await prompt2(L('مدير المشروع', 'Project manager'), p.pm_name || S.profile.full_name || ''); if (n === null) return;
    const { error } = await S.sb.from('projects').update({ pm_name: n }).eq('project_no', code); if (error) return fail(error); openProject(code, tab); };
  const show = t => { tab = t; $$('.stage-tabs a').forEach(a => a.classList.toggle('active', a.dataset.st === t)); const B = $('#pj-body');
    if (t === 'ch') B.innerHTML = `<div class="card">${r ? charterView(r) : ''}</div>`;
    else if (t === 'files') filesPanel(B, code, { folder: 'project', canUpload: true });
    else if (t === 'tl') timeline(B, code);
    else stageTab(B, p, t, ordOf(t), prog, () => openProject(code, t)); };
  $$('.stage-tabs a').forEach(a => a.onclick = () => show(a.dataset.st));
  show(tab);
};

// replaced later — see the newer version

// ---------- PM: design / detailing submissions → client → code A / B / C (notes 9, 10) ----------
// the PM puts ONE task (phase / rev row) on hold: the timer stops, the engineer can't restart it, the status shows "On hold"
// detailing Code A / B: reconcile with the earlier revision of the same phase, then a fabrication order for that phase (note 7)

// projects list: show stage progress chips
PAGES.pmprojects.r = () => pagePmProjects();

// ======================================================================
//  Engineering: design & detailing work (notes 7, 8, 10, 11)
// ======================================================================
function assignJob(j, stage) {
  if (!isHead(stage)) return openJob(j, stage);
  const us = (S._users || []).filter(u => u.active !== false && (['engineer', 'engineering', 'dept_head', 'admin'].includes(u.role)) && (!u.dept || u.dept === stage || u.role === 'admin'));
  const m = modal({ title: `${L('توزيع', 'Assign')} — ${j.project_no} ${L(STAGES[stage].ar, STAGES[stage].en)} P${j.phase || 1} Rev${revS(j.rev)}`, body: `<div class="form-grid">
      <div class="field span2"><label>${L('المهندس', 'Engineer')}</label><select id="aj-u">${us.map(u => `<option value="${u.id}" ${u.id === j.assignee ? 'selected' : ''}>${esc(u.full_name || u.id)} — ${esc(ROLE_AR[u.role] || u.role)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('الوقت المتوقع (ساعات شغل)', 'Estimated time (work hours)')}</label><input id="aj-h" type="number" min="0" step="0.5" value="${esc(j.est_hours || '')}"></div>
      <div class="field span2"><label>${L('تعليمات', 'Instructions')}</label><textarea id="aj-n" rows="3">${esc(j.notes || '')}</textarea></div></div>
      ${j.client_comments ? `<div class="msg err">Code C — ${esc(j.client_comments)}</div>` : ''}<div id="aj-files"></div>`,
    foot: `<button class="btn green" id="aj-ok">${L('توزيع', 'Assign')}</button>` });
  jobFiles(j.id).then(fs => { $('#aj-files', m.el).innerHTML = fs.length ? filesHtml(fs) : ''; wireFiles(m.el, fs); });
  $('#aj-ok', m.el).onclick = async () => {
    const u = us.find(x => x.id === $('#aj-u', m.el).value), h = Number($('#aj-h', m.el).value); if (!u) return toast(L('اختار مهندس', 'Choose an engineer'), true); if (!h) return toast(L('اكتب الساعات المتوقعة', 'Enter the estimated hours'), true);
    const { error } = await S.sb.from('eng_jobs').update({ assignee: u.id, assignee_name: u.full_name, est_hours: h, notes: $('#aj-n', m.el).value.trim() || null, status: 'assigned', assigned_at: new Date().toISOString() }).eq('id', j.id);
    if (error) return fail(error);
    if (j.order_id) await S.sb.from('project_orders').update({ status: 'started', started_at: new Date().toISOString() }).eq('id', j.order_id).eq('status', 'issued');
    await logEvent({ pcode: j.project_no }, 'order:' + stage + ':assigned', u.full_name + ' — ' + h + ' h'); m.close(); toast(L('اتوزع ✔', 'Assigned ✔')); refreshInbox(); go(S.page);
  };
}
const DET_TABS = [['model', 'Tekla Model', '.db1,.zip,.rar,.7z,*'], ['drawings', 'Drawings (Assembly / Single / GA)', '*'], ['assembly_list', 'Assembly List (Excel)', '.xlsx,.xls,.csv'], ['part_list', 'Part List (Excel)', '.xlsx,.xls,.csv'], ['bolt_list', 'Bolt List (Excel) *', '.xlsx,.xls,.csv'], ['ifc', '🧊 IFC Model (.ifc)', '.ifc,.ifczip'], ['reports', 'Other Reports', '*']];   // 2.34.2 (N87): the IFC file itself, not a folder
async function openJob(j, stage) {
  const fs = await jobFiles(j.id);
  const head = isHead(stage), mine = j.assignee === S.user.id || isAdm();
  const canWork = mine && ['in_progress', 'returned'].includes(j.status);
  const items = stage === 'detailing' ? await fetchAll(() => S.sb.from('fab_items').select('kind,weight_kg,qty').eq('job_id', j.id)).catch(() => []) : [];
  const sum = k => items.filter(i => i.kind === k);
  const m = modal({ wide: true, title: `${j.project_no} — ${pname(j.project_no)} — ${L(STAGES[stage].ar, STAGES[stage].en)}${stage === 'detailing' ? ' ' + jobPartTxt(j.part) : ''} Phase ${j.phase || 1} Rev${revS(j.rev)}`, body: `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">${jobPill(j)} <span>${L('المهندس', 'Engineer')}: <b>${esc(j.assignee_name || '—')}</b></span>
      <span>${L('الوقت المتوقع', 'Estimated')}: <b class="num">${fmt(j.est_hours || 0)} h</b></span>${j.actual_hours ? `<span>${L('الفعلي', 'Actual')}: <b class="num">${fmt(j.actual_hours)} h</b></span>` : ''}</div>
    ${j.notes ? `<p class="muted">${esc(j.notes)}</p>` : ''}${j.client_comments ? `<div class="msg err">💬 ${L('ملاحظات العميل', 'Client comments')}: ${esc(j.client_comments)}</div>` : ''}
    ${j.review_comments ? `<div class="msg wait">🔍 ${L('ملاحظات المراجعة', 'Review comments')}: ${esc(j.review_comments)}</div>` : ''}
    ${canWork ? (stage === 'detailing' && j.part === 'erec' ? `<div class="field"><label>🏗 ${L('فولدر رسومات التركيب (PDF + أوتوكاد)', 'Erection drawings folder (PDF + AutoCAD)')}</label>${folderInput('data-up="erection"')}</div><div class="field"><label>🧊 ${L('موديل IFC (إجباري — من Tekla: Assemblies + Bolts + Property sets)', 'IFC model (required — Tekla: Assemblies + Bolts + Property sets)')}</label><input type="file" data-up="ifc" accept=".ifc,.ifczip"></div>` : stage === 'detailing' ? `<div class="det-up">${DET_TABS.map(([k, t, acc]) => `<div class="field"><label>${t}</label><div class="up-row"><input type="file" data-up="${k}" ${acc !== '*' ? `accept="${acc}"` : ''} ${['assembly_list', 'part_list', 'bolt_list'].includes(k) ? '' : 'multiple'}><span class="up-x" data-x="${k}" title="${L('شيل الملف', 'Remove the file')}">✕</span></div></div>`).join('')}</div>
        <div id="oj-parse" class="muted"></div>` : `<div class="field"><label>${L('ملفات التصميم (رسومات، Calc note…)', 'Design files (drawings, calc note…)')}</label><input type="file" data-up="submission" multiple></div>`)
      + `<button class="btn ghost" id="oj-up">⬆ ${L('رفع الملفات', 'Upload files')}</button>` : ''}
    ${items.length ? `<p>📦 ${L('أيتمز من الأسمبلي ليست', 'Assembly items')}: <b>${sum('assembly').length}</b> (${fmt(sum('assembly').reduce((a, i) => a + nz(i.weight_kg), 0) / 1000, 2)} t) — ${L('بارت', 'Parts')}: <b>${sum('part').length}</b> — ${L('مسامير وإكسسوارات', 'Bolts & accessories')}: <b>${sum('bolt').length}</b></p>` : ''}
    <h3 class="sec">${L('الملفات', 'Files')}</h3><div id="oj-files">${filesHtml(fs)}</div>
    ${head && j.status === 'review' ? `<div class="field"><label>${L('ملاحظات المراجعة (لو هترجعه)', 'Review comments (if returning)')}</label><textarea id="oj-rc" rows="3"></textarea></div>` : ''}`,
    foot: `${mine && j.status === 'assigned' ? `<button class="btn green" id="oj-acc">✔ ${L('استلام المشروع (Accept)', 'Accept')}</button>` : ''}
      ${canWork ? `<button class="btn green" id="oj-sub">✔ ${L('خلصت — Issued for Review', 'Done — Issued for Review')}</button>` : ''}
      ${head && j.status === 'review' ? `<button class="btn green" id="oj-rel">✔ Release</button><button class="btn red" id="oj-ret">↩ ${L('رجوع بكومنتات', 'Return with comments')}</button>` : ''}
      ${head && ['unassigned', 'assigned'].includes(j.status) ? `<button class="btn ghost" id="oj-as">${L('توزيع / تغيير المهندس', 'Assign / change engineer')}</button>` : ''}` });
  wireFiles(m.el, fs);
  if (canWork) $$('#oj-files li', m.el).forEach((li, i) => { const f = fs[i]; if (!f) return; li.insertAdjacentHTML('beforeend', ` <span class="f-x" title="${L('امسح الملف', 'Delete the file')}">✕</span>`);
    $('.f-x', li).onclick = async () => { if (!(await confirmBox(`${L('مسح الملف', 'Delete the file')} ${f.name}?`))) return;
      const { error } = await S.sb.from('project_files').delete().eq('id', f.id); if (error) return fail(error);
      const kk = { assembly_list: ['assembly'], part_list: ['part'], bolt_list: ['bolt'] }[f.kind];
      if (kk) await jobListReimport(j, f.kind, fs.filter(o => o.id !== f.id));
      toast(L('اتمسح ✔', 'Deleted ✔')); reopen(); }; });
  const reopen = async () => { const { data } = await S.sb.from('eng_jobs').select('*').eq('id', j.id).single(); m.close(); openJob(data, stage); };
  const parsed = {};
  $$('[data-up]', m.el).forEach(inp => inp.onchange = async () => {
    const k = inp.dataset.up; $$(`[data-pm="${k}"]`, m.el).forEach(x => x.remove());
    if (!inp.files[0]) { delete parsed[k]; return; }
    if (!['assembly_list', 'part_list', 'bolt_list'].includes(k)) return;
    try { await needXlsx(); let rows = k === 'bolt_list' ? await parseBoltList(inp.files[0]) : await parseTekla(inp.files[0], k);
      if (k === 'assembly_list') { const t = rows._total; rows = rows.filter(r => r.kind !== 'bolt'); rows._total = t; }      // bolts come from the Bolt List only
      if (k === 'bolt_list' && !rows.length) throw new Error(L('مش لاقي بولتس في الملف ده — اتأكد إنه البولت ليست', 'No bolts found in this file — make sure it is the bolt list'));
      parsed[k] = rows;
      if (k === 'assembly_list' && typeof parseTeklaExtras === 'function') { const raw = XLSX.utils.sheet_to_json((wb => wb.Sheets[wb.SheetNames[0]])(XLSX.read(await inp.files[0].arrayBuffer(), { type: 'array' })), { header: 1, raw: true, defval: null });
        const x = parseTeklaExtras(raw); if (x.sections.length) { const f0 = inp.files[0];
          $('#oj-parse', m.el).insertAdjacentHTML('beforeend', `<div data-pm="${k}">🛒 ${L('الملف فيه', 'The file has')} ${x.sections.map(s => SHEET_SUB[s.sub][0]).join(' + ')} <button class="btn ghost sm" id="oj-shpr">${L('اعمل طلبات الشراء ›', 'Raise the purchase requests ›')}</button></div>`);
          $('#oj-shpr', m.el).onclick = () => teklaSheetingImport('detailing', j.project_no, f0); } }
      $('#oj-parse', m.el).insertAdjacentHTML('beforeend', `<div data-pm="${k}">✔ ${KIND_AR[k]}: ${rows.filter(r => r.kind !== 'bolt').length} ${L('بند', 'lines')}, ${fmt(rows.reduce((a, r) => a + nz(r.weight_kg) * nz(r.qty || 1), 0) / 1000, 3)} t${rows.some(r => r.kind === 'bolt') ? ` + ${rows.filter(r => r.kind === 'bolt').length} ${L('مسامير/إكسسوارات', 'bolts/accessories')}` : ''}${rows._total ? ` — ${L('إجمالي الملف', 'file total')} ${fmt(rows._total / 1000, 3)} t` : ''}</div>`);
    } catch (e) { fail(e); inp.value = ''; delete parsed[k]; } });
  $$('[data-x]', m.el).forEach(x => x.onclick = () => { const inp = $(`[data-up="${x.dataset.x}"]`, m.el); if (!inp) return; inp.value = ''; inp.dispatchEvent(new Event('change')); });
  const doUpload = async () => {
    const ups = $$('[data-up]', m.el).filter(i => i.files.length); if (!ups.length) return false;
    toast(L('جاري الرفع…', 'Uploading…'));
    for (const inp of ups) await attachFiles(j.project_no, stage, [...inp.files], { job_id: j.id, kind: inp.dataset.up });
    for (const k of ['assembly_list', 'part_list', 'bolt_list']) if (parsed[k]) await importItems(j, k, parsed[k]);
    return true;
  };
  if ($('#oj-up', m.el)) $('#oj-up', m.el).onclick = async () => { try { if (await doUpload()) { toast(L('تم الرفع ✔', 'Uploaded ✔')); reopen(); } else toast(L('اختار ملفات', 'Choose files'), true); } catch (e) { fail(e); } };
  if ($('#oj-acc', m.el)) $('#oj-acc', m.el).onclick = async () => { const { error } = await S.sb.from('eng_jobs').update({ status: 'in_progress', accepted_at: new Date().toISOString() }).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: j.project_no }, 'order:' + stage + ':accepted', ME().full_name); refreshInbox(); reopen(); };
  if ($('#oj-sub', m.el)) $('#oj-sub', m.el).onclick = async () => {
    if (stage === 'detailing' && j.part !== 'erec' && !fs.some(f => f.kind === 'bolt_list') && !$('[data-up="bolt_list"]', m.el)?.files.length) return toast(L('لازم ترفع البولت ليست (Bolt List) قبل ما تسلّم', 'Upload the Bolt List before submitting'), true);
    try { await doUpload(); } catch (e) { return fail(e); }
    const fs2 = await jobFiles(j.id); if (!fs2.length) return toast(L('لازم ترفع ملفات الشغل الأول', 'Upload the work files first'), true);
    const h = await prompt2(L('عدد الساعات الفعلية اللي اشتغلتها على المشروع ده', 'Actual hours you worked on this'), String(j.actual_hours || j.est_hours || '')); if (h === null) return;
    const hours = Number(h); if (!(hours > 0)) return toast(L('اكتب عدد ساعات صحيح', 'Enter valid hours'), true);
    const { error } = await S.sb.from('eng_jobs').update({ status: 'review', actual_hours: hours, submitted_at: new Date().toISOString() }).eq('id', j.id); if (error) return fail(error);
    await S.sb.from('work_hours').insert({ person_id: S.user.id, person_name: ME().full_name || ME().email, project_no: j.project_no, stage, job_id: j.id, hours, note: 'Rev' + revS(j.rev) });
    await logEvent({ pcode: j.project_no }, 'order:' + stage + ':review', hours + ' h'); m.close(); toast('Issued for Review ✔'); refreshInbox(); go(S.page);
  };
  if ($('#oj-rel', m.el)) $('#oj-rel', m.el).onclick = async () => { if (!(await confirmBox(stage === 'detailing' && j.part === 'erec' ? L('Release لرسومات التركيب؟ هتروح لمدير المشروع يعتمدها للموقع', 'Release the erection package? The PM approves it for the site') : L('Release للملف ده؟ هيظهر لمدير المشروع يبعته للعميل', 'Release? The PM will send it to the client')))) return;
    const { error } = await S.sb.from('eng_jobs').update({ status: 'released', released_at: new Date().toISOString(), review_comments: null }).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: j.project_no }, 'order:' + stage + ':released', 'Rev' + revS(j.rev)); m.close(); toast('Released ✔'); refreshInbox(); go(S.page); };
  if ($('#oj-ret', m.el)) $('#oj-ret', m.el).onclick = async () => { const c = $('#oj-rc', m.el).value.trim(); if (!c) return toast(L('اكتب ملاحظات المراجعة', 'Write the review comments'), true);
    const { error } = await S.sb.from('eng_jobs').update({ status: 'returned', review_comments: c }).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: j.project_no }, 'order:' + stage + ':returned', c); m.close(); refreshInbox(); go(S.page); };
  if ($('#oj-as', m.el)) $('#oj-as', m.el).onclick = () => { m.close(); assignJob(j, stage); };
}
async function needXlsx() { if (window.XLSX) return; await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'xlsx.full.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
// Tekla "Assembly List Excel Rafco" / "Part List Excel" → rows
// replaced later — see the newer version
PAGES.design_work = { t: 'التصميم', ico: '✎', r: () => pageEngWork('design'), g: 'eng' };
PAGES.detail_work = { t: 'الديتيلنج', ico: '▤', r: () => pageEngWork('detailing'), g: 'eng' };
if (PAGES.design) PAGES.design.t = 'سجل التصميم (Excel)';
if (PAGES.detailing) PAGES.detailing.t = 'سجل الديتيلنج (Excel)';
{ // order inside Engineering: estimation, design, detailing, then the old logs
  const keep = ['estim', 'design_work', 'detail_work', 'design', 'detailing']; const ent = Object.entries(PAGES); for (const [k] of ent) delete PAGES[k];
  ent.filter(([k, v]) => v.g !== 'eng').forEach(([k, v]) => { PAGES[k] = v; if (k === 'inbox' || k === 'home') {} });
  keep.forEach(k => { const e = ent.find(x => x[0] === k); if (e) PAGES[k] = e[1]; });
  ent.filter(([k, v]) => v.g === 'eng' && !keep.includes(k)).forEach(([k, v]) => { PAGES[k] = v; });
}

// ======================================================================
//  Fabrication (note 12) → fabricated items store (13)
// ======================================================================
var pickProject;   // replaced later — see the newer version
async function fabProject(pno, el, kind = 'assembly') {
  const [items0, ords] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true).order('mark').order('piece_no')),
    fetchAll(() => S.sb.from('project_orders').select('*').eq('project_no', pno).eq('stage', 'fabrication').neq('status', 'cancelled').order('id', { ascending: false }))]);
  const phases = [...new Set(items0.map(i => i.phase || 1))].sort((a, b) => a - b), fph = ((S._fph = S._fph || {})[pno]) || 'all';
  const items = fph === 'all' ? items0 : items0.filter(i => (i.phase || 1) === Number(fph));
  const ord = (fph === 'all' ? ords.find(o => ['started', 'issued'].includes(o.status)) || ords[0] : ords.find(o => (o.phase || 1) === Number(fph))) || null;
  const f = fabProgress(items), head = isHead('fabrication') || hasR(['fabrication']);
  const started = ord && ['started', 'issued'].includes(ord.status);
  const asm = items.filter(i => i.kind === 'assembly' && !i.ready_ship), parts = items.filter(i => i.kind === 'part');
  el.innerHTML = `${!ord ? `<div class="msg wait">${L('مدير المشروع لسه ما بدأش أمر التصنيع للمشروع ده', 'The PM has not started the fabrication order yet')}</div>` : ord.status === 'hold' ? `<div class="msg err">⏸ ${L('أمر التصنيع عليه هولد', 'Fabrication order on hold')} — ${esc(ord.hold_reason || '')}</div>` : ''}
    <div class="card"><div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center"><b>${L('إجمالي التصنيع', 'Total')}: ${pbar(f.total, 160)}</b><span>${L('القص', 'Cutting')} ${pbar(f.cutPct, 70)}</span>
      ${FAB_ST.map(([k, en, ar]) => `<span>${L(ar, en)} ${pbar(f.st[k], 70)}</span>`).join('')}<span class="muted">${f.ready}/${f.asm} ${L('جاهزة للتحميل', 'ready')}</span></div></div>
    ${phases.length > 1 || ords.length > 1 ? `<div class="filters"><div><label>${L('أمر التصنيع (الفيز)', 'Fabrication order (phase)')}</label><select id="fw-ph"><option value="all">${L('كل الفيزات', 'All phases')}</option>${phases.map(x => { const o = ords.find(y => (y.phase || 1) === x);
      return `<option value="${x}" ${String(x) === String(fph) ? 'selected' : ''}>Phase ${x}${o ? ' — ' + esc(OST[o.status]) : ''}</option>`; }).join('')}</select></div></div>` : ''}
    <div class="tabs"><a data-k="assembly" class="${kind === 'assembly' ? 'active' : ''}">${L('الأسمبلي ليست', 'Assembly list')} (${asm.length})</a><a data-k="part" class="${kind === 'part' ? 'active' : ''}">${L('البارت ليست — القص', 'Part list — cutting')} (${parts.length})</a></div>
    <div id="fw-b"></div>`;
  $$('.tabs a[data-k]', el).forEach(a => a.onclick = () => fabProject(pno, el, a.dataset.k));
  if ($('#fw-ph', el)) $('#fw-ph', el).onchange = e => { S._fph[pno] = e.target.value; fabProject(pno, el, kind); };
  const B = $('#fw-b', el), can2 = head && started;
  if (kind === 'part') {
    B.innerHTML = `${can2 ? `<div class="bulk"><button class="btn green sm" data-bk="1">✔ ${L('اتقطع', 'Cut')}</button><button class="btn ghost sm" data-bk="0">↩ ${L('لم يتقطع', 'Not cut')}</button><label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث', 'Search')}"></div>` : ''}
      <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>PartPos</th><th>Profile</th><th>${L('العدد', 'No.')}</th><th>Material</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th><th>Cut</th></tr></thead><tbody>
      ${parts.map(i => `<tr data-m="${esc(i.mark.toLowerCase())}"><td>${can2 ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr">${esc(i.mark)}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.qty)}</td><td>${esc(i.material || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(nz(i.weight_kg) * nz(i.qty), 1)}</td><td>${i.cut ? ynh('yes') : ynh('no')}</td></tr>`).join('')}</tbody></table></div>`;
    if (can2) { $$('[data-bk]', B).forEach(b => b.onclick = async () => { const ids = $$('input[data-id]:checked', B).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد بنود', 'Select lines'), true);
        const { error } = await S.sb.from('fab_items').update({ cut: b.dataset.bk === '1', updated_at: new Date().toISOString() }).in('id', ids); if (error) return fail(error); fabProject(pno, el, 'part'); });
      wireSel(B); }
    return;
  }
  B.innerHTML = `${can2 ? `<div class="bulk"><select id="fw-st">${FAB_ST.map(([k, en, ar]) => `<option value="${k}">${L(ar, en)}</option>`).join('')}</select>
      <button class="btn green sm" data-sv="yes">✔ Yes</button><button class="btn ghost sm" data-sv="no">— No</button><button class="btn red sm" data-sv="hold">⏸ Hold</button>
      <label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث بالمارك', 'Search mark')}"><div class="grow"></div>
      <button class="btn green sm" id="fw-ship">🚚 ${L('جاهز للتحميل → المخزن', 'Ready for shipping → store')}</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Main part')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th>${FAB_ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}</tr></thead><tbody>
    ${asm.map(i => `<tr data-m="${esc(i.mark.toLowerCase())}"><td>${can2 ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}${phases.length > 1 ? ` <span class="pill gray">P${i.phase || 1}</span>` : ''}${i.rev_flag ? ` <span class="pill out" title="${esc(i.rev_flag)}">⚠ ${esc(i.rev_flag)}</span>` : ''}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td>${FAB_ST.map(([k]) => `<td>${ynh(i[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  if (!can2) return;
  wireSel(B);
  $$('[data-sv]', B).forEach(b => b.onclick = async () => { const ids = $$('input[data-id]:checked', B).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد قطع', 'Select pieces'), true);
    const { error } = await S.sb.from('fab_items').update({ [$('#fw-st', B).value]: b.dataset.sv, updated_at: new Date().toISOString() }).in('id', ids); if (error) return fail(error);
    if (ord.status === 'issued') await S.sb.from('project_orders').update({ status: 'started', started_at: new Date().toISOString() }).eq('id', ord.id);
    fabProject(pno, el, 'assembly'); });
  $('#fw-ship', B).onclick = async () => {
    const ids = $$('input[data-id]:checked', B).map(x => Number(x.dataset.id)); const sel = asm.filter(i => ids.includes(i.id));
    const okIds = sel.filter(i => FAB_ST.every(([k]) => i[k] === 'yes')).map(i => i.id);
    if (!ids.length) return toast(L('حدد القطع الجاهزة', 'Select the finished pieces'), true);
    if (okIds.length < ids.length && !(await confirmBox(`${ids.length - okIds.length} ${L('قطعة لسه مخلصتش كل المراحل — هيتنقل بس اللي خلصت', 'pieces have not finished all stages — only finished ones move')} (${okIds.length})`))) return;
    if (!okIds.length) return;
    const { error } = await S.sb.from('fab_items').update({ ready_ship: true, ready_at: new Date().toISOString(), location: 'store', updated_at: new Date().toISOString() }).in('id', okIds); if (error) return fail(error);
    await logEvent({ pcode: pno }, 'order:fabrication:ready', okIds.length + ' pcs → store');
    let closed = 0;
    for (const o of ords.filter(x => ['issued', 'started'].includes(x.status))) { const ph = o.phase || null;
      const left = items0.filter(i => i.kind === 'assembly' && !i.ready_ship && !okIds.includes(i.id) && (!ph || (i.phase || 1) === ph)).length;
      if (!left) { await S.sb.from('project_orders').update({ status: 'done', done_at: new Date().toISOString(), progress: 100 }).eq('id', o.id); closed++; } }
    toast(closed ? L('أمر التصنيع خلص بالكامل ✔ — اتبلغ مدير المشروع', 'Fabrication order complete ✔') : `${okIds.length} ${L('قطعة اتنقلت للمخزن', 'pieces moved to the store')}`);
    refreshInbox(); fabProject(pno, el, 'assembly');
  };
}
function wireSel(B) {
  const all = $('#fw-all', B), q = $('#fw-q', B);
  if (all) all.onchange = () => $$('tbody tr', B).filter(tr => tr.style.display !== 'none').forEach(tr => { const c = $('input[data-id]', tr); if (c) c.checked = all.checked; });
  if (q) q.oninput = () => { const v = q.value.trim().toLowerCase(); $$('tbody tr', B).forEach(tr => { if (tr.dataset.m === undefined) return; tr.style.display = !v || tr.dataset.m.includes(v) ? '' : 'none'; }); };
}
PAGES.fab_work = { t: 'التصنيع', ico: '⚙', r: () => pageFabWork(), g: 'fab' };
delete PAGES.fab_orders;

// ---------- Store: fabricated items → delivery note to site (notes 13, 14) ----------
// replaced later — see the newer version
const DN_ST = { issued: L('في الطريق — مستني الاستلام', 'In transit — awaiting receipt'), received: L('اتسلم في الموقع', 'Received at site') };
function dnTable(dns) {
  return dns.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الرقم', 'No.')}</th><th>${L('التاريخ', 'Date')}</th><th>${L('المشروع', 'Project')}</th><th>${L('السواق / التريلا', 'Driver / truck')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
    ${dns.map((d, i) => `<tr><td class="ltr"><b>${esc(d.dn_no)}</b></td><td class="num">${esc(d.dn_date)}</td><td class="ltr">${esc(d.project_no)}</td><td>${esc(d.driver_name || '')} — ${esc(d.truck_no || '')}</td>
      <td><span class="pill ${d.status === 'received' ? 'in' : 'ret'}">${esc(DN_ST[d.status])}</span></td><td style="white-space:nowrap"><button class="btn ghost sm" data-dnp="${i}">🖨 PDF</button>
      <button class="btn ghost sm" data-dns="${i}">${d.signed_path ? L('الموقّع ✔', 'Signed ✔') : L('رفع النسخة الموقّعة', 'Attach signed copy')}</button>${drvA(d.signed_path)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="muted">${L('لا يوجد', 'None')}</div>`;
}
function wireDn(el, dns) {
  $$('[data-dnp]', el).forEach(b => b.onclick = () => printDN(dns[Number(b.dataset.dnp)]));
  $$('[data-dns]', el).forEach(b => b.onclick = () => { const d = dns[Number(b.dataset.dns)]; if (d.signed_path) return downloadPath(d.signed_path);
    const m = modal({ title: L('النسخة الموقّعة من الموقع', 'Signed copy from site') + ' — ' + d.dn_no, body: `<input type="file" id="sd-f">`, foot: `<button class="btn green" id="sd-ok">${L('رفع', 'Upload')}</button>` });
    $('#sd-ok', m.el).onclick = async () => { const f = $('#sd-f', m.el).files[0]; if (!f) return; try { const [path] = await attachFiles(d.project_no, 'delivery', [f], { kind: 'signed_dn' });
      await S.sb.from('delivery_notes').update({ signed_path: path }).eq('id', d.id); m.close(); toast('✔'); go(S.page); } catch (e) { fail(e); } }; });
}
async function pageDNs() {
  const dns = await fetchAll(() => S.sb.from('delivery_notes').select('*').order('id', { ascending: false }));
  $('#page').innerHTML = `<div class="page-head"><h1>${L('إشعارات التسليم للموقع', 'Delivery notes')}</h1></div><div id="dn-l">${dnTable(dns)}</div>`; wireDn($('#dn-l'), dns);
}
PAGES.store_fab = { t: 'الأيتمز المُصنّعة', ico: '🏭', r: () => pageStoreFab(), g: 'store' };
PAGES.store_dn = { t: 'إشعارات التسليم', ico: '🚚', r: () => pageDNs(), g: 'store' };

// ---------- Installation: receive, lifting, torquing, handing over (note 14) ----------
// replaced later — see the newer version
// replaced later — see the newer version
async function instProject(pno, el) {
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'assembly').order('mark').order('piece_no'));
  const site = items.filter(i => i.location === 'site'), t = instProgress(items);
  const can2 = hasR(['installation', 'admin', 'dept_head']);
  el.innerHTML = `<div class="card"><b>${L('إجمالي التركيب', 'Total')}: ${pbar(t.total, 160)}</b> ${INST_ST.map(([k, en, ar]) => `<span style="margin-inline-start:14px">${L(ar, en)} ${pbar(t.st[k], 70)}</span>`).join('')}
      <span class="muted" style="margin-inline-start:14px">${site.length}/${items.length} ${L('في الموقع', 'on site')}</span>${t.missing ? ` <span class="pill out">${t.missing} ${L('ناقصة', 'missing')}</span>` : ''}</div>
    ${can2 ? `<div class="bulk"><select id="iw-st">${INST_ST.map(([k, en, ar]) => `<option value="${k}">${L(ar, en)}</option>`).join('')}</select><button class="btn green sm" data-sv="yes">✔ OK</button><button class="btn ghost sm" data-sv="no">— ${L('لأ', 'No')}</button>
      <label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث بالمارك', 'Search mark')}"></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الوزن', 'Weight')}</th>${INST_ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}</tr></thead><tbody>
    ${site.map(i => `<tr data-m="${esc(i.mark.toLowerCase())}"><td>${can2 ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.weight_kg, 1)}</td>${INST_ST.map(([k]) => `<td>${ynh(i[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  if (!can2) return; wireSel(el);
  $$('[data-sv]', el).forEach(b => b.onclick = async () => { const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد قطع', 'Select pieces'), true);
    const k = $('#iw-st', el).value;
    if (b.dataset.sv === 'yes' && k !== 'st_lift') { const prevK = INST_ST[INST_ST.findIndex(x => x[0] === k) - 1][0]; const bad = site.filter(i => ids.includes(i.id) && i[prevK] !== 'yes');
      if (bad.length && !(await confirmBox(`${bad.length} ${L('قطعة لسه ما عدتش على المرحلة اللي قبلها — تكمل؟', 'pieces have not passed the previous step — continue?')}`))) return; }
    const { error } = await S.sb.from('fab_items').update({ [k]: b.dataset.sv, updated_at: new Date().toISOString() }).in('id', ids); if (error) return fail(error);
    const all = await fetchAll(() => S.sb.from('fab_items').select('st_handover').eq('project_no', pno).eq('kind', 'assembly'));
    if (all.length && all.every(i => i.st_handover === 'yes')) { await S.sb.from('project_orders').update({ status: 'done', done_at: new Date().toISOString(), progress: 100 }).eq('project_no', pno).eq('stage', 'installation').in('status', ['issued', 'started']);
      await logEvent({ pcode: pno }, 'order:installation:done', ''); toast(L('التركيب خلص — اتسلم المشروع بالكامل ✔', 'Erection complete ✔')); }
    instProject(pno, el); });
}
PAGES.inst_work = { t: 'التركيب', ico: '🏗', r: () => pageInstWork(), g: 'inst' };
PAGES.inst_dn = { t: 'إشعارات التسليم', ico: '🚚', r: () => pageDNs(), g: 'inst' };
delete PAGES.inst_orders;

// ---------- Procurement: PO invoice / delivery note / ETA (note 15) ----------
async function pagePoDocs() {
  const pos = await fetchAll(() => S.sb.from('v_pos').select('*').order('id', { ascending: false }));
  const ed = hasR(['procurement', 'admin', 'storekeeper']);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('فواتير وإشعارات أوامر الشراء', 'PO invoices & delivery notes')}</h1></div><div id="pd-g"></div>`;
  grid($('#pd-g'), { rows: pos, footer: true, onRow: p => ed && poDocs(p), cols: [{ key: 'po_no', label: 'PO', f: p => `<b class="ltr">${esc(p.po_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no || '')}</span>` },
    { key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'total', label: L('الإجمالي', 'Total'), num: true, sum: true }, { key: 'eta', label: L('التوريد المتوقع', 'ETA'), f: p => `<span class="num">${esc(p.eta || p.required_date || '')}</span>` },
    { key: 'delivery_status', label: L('التوريد', 'Delivery') }, { key: 'invoice_no', label: L('رقم الفاتورة', 'Invoice no.') }, { key: 'invoice_amount', label: L('قيمة الفاتورة', 'Invoice'), num: true, sum: true },
    { key: 'docs', label: L('المرفقات', 'Files'), f: p => `${p.invoice_path ? '🧾' : ''} ${p.dn_path ? '🚚' : ''}` }] });
}
function poDocs(p) {
  const m = modal({ title: `${p.po_no} — ${p.supplier_name || ''}`, body: `<div class="form-grid">
      <div class="field"><label>${L('ميعاد التوريد المتوقع', 'Expected delivery')}</label><input type="date" id="pd-eta" value="${esc(p.eta || '')}"></div>
      <div class="field"><label>${L('رقم الفاتورة', 'Invoice no.')}</label><input id="pd-in" value="${esc(p.invoice_no || '')}"></div>
      <div class="field"><label>${L('قيمة الفاتورة (شامل الضريبة)', 'Invoice amount (incl. VAT)')}</label><input id="pd-ia" type="number" value="${esc(p.invoice_amount || '')}"></div>
      <div class="field"><label>${L('ملف الفاتورة', 'Invoice file')} ${p.invoice_path ? '<span class="link" id="pd-iv">✔ ' + L('فتح', 'open') + '</span>' + drvA(p.invoice_path) : ''}</label><input type="file" id="pd-if"></div>
      <div class="field"><label>${L('إشعار التسليم من المورد', 'Supplier delivery note')} ${p.dn_path ? '<span class="link" id="pd-dv">✔ ' + L('فتح', 'open') + '</span>' + drvA(p.dn_path) : ''}</label><input type="file" id="pd-df"></div></div>
      <p class="muted">${L('الفاتورة وإشعار التسليم بيتسجلوا كمان في مركز تكلفة المشروع عند الحسابات.', 'Invoice and DN also show in the project cost centre in Accounting.')}</p>`, foot: `<button class="btn green" id="pd-ok">${L('حفظ', 'Save')}</button>` });
  if (p.invoice_path) $('#pd-iv', m.el).onclick = () => downloadPath(p.invoice_path); if (p.dn_path) $('#pd-dv', m.el).onclick = () => downloadPath(p.dn_path);
  $('#pd-ok', m.el).onclick = async () => {
    try { const pc = p.project_no || 'PO'; const patch = { eta: $('#pd-eta', m.el).value || null, invoice_no: $('#pd-in', m.el).value.trim() || null, invoice_amount: Number($('#pd-ia', m.el).value) || null };
      const fi = $('#pd-if', m.el).files[0], fd = $('#pd-df', m.el).files[0];
      if (fi) patch.invoice_path = (await attachFiles(pc, 'procurement', [fi], { kind: 'invoice' }))[0];
      if (fd) patch.dn_path = (await attachFiles(pc, 'procurement', [fd], { kind: 'dn' }))[0];
      const { error } = await S.sb.from('purchase_orders').update(patch).eq('id', p.id); if (error) throw error; m.close(); toast(L('تم الحفظ', 'Saved')); go(S.page); } catch (e) { fail(e); }
  };
}
PAGES.po_docs = { t: 'فواتير أوامر الشراء', ico: '🧾', r: () => pagePoDocs(), g: 'proc' };

// ---------- inbox: new kinds of work ----------
{ const base = inboxCounts;
  inboxCounts = async function () {
    const out = await base(); const q = async fn => { try { return await fn(); } catch (e) { return []; } };
    // the generic "order issued" lines are replaced by the specific ones below for design / detailing / fabrication / installation
    out.items = out.items.filter(i => !(i[3] === 'order' && ['design', 'detailing', 'fabrication', 'installation'].includes(i[4])));
    const jobs = await q(() => fetchAll(() => S.sb.from('eng_jobs').select('id,project_no,stage,status,assignee,rev,client_code,phase,part').in('status', ['unassigned', 'assigned', 'returned', 'review', 'released', 'sent'])));
    for (const j of jobs) {
      const T = L(STAGES[j.stage].ar, STAGES[j.stage].en) + (j.stage === 'detailing' ? ' ' + jobPartTxt(j.part) : '') + ' P' + (j.phase || 1) + ' Rev' + revS(j.rev);
      if (j.status === 'unassigned' && isHead(j.stage)) out.items.push(['eng', j.project_no, T + ' — ' + L('محتاج توزيع على مهندس', 'needs assigning'), 'job', j.stage]);
      if (j.status === 'review' && isHead(j.stage)) out.items.push(['eng', j.project_no, T + ' — Issued for Review', 'job', j.stage]);
      if (['assigned', 'returned'].includes(j.status) && j.assignee === S.user.id) out.items.push(['eng', j.project_no, T + ' — ' + (j.status === 'assigned' ? L('اتوزع عليك — استلمه', 'assigned to you — accept') : L('راجع لك بكومنتات', 'returned to you')), 'job', j.stage]);
      if (['released'].includes(j.status) && can.pm()) out.items.push(['pm', j.project_no, T + ' — Released: ' + (j.stage === 'detailing' && j.part === 'erec' ? '📐 ' + L('رسومات التركيب — اعتمدها للموقع', 'erection package — approve it for the site') : L('ابعته للعميل', 'send to the client')), 'project']);
    }
    const os = await q(() => fetchAll(() => S.sb.from('project_orders').select('project_no,stage,status').eq('status', 'issued').in('stage', ['fabrication', 'installation'])));
    os.forEach(o => { if (isHead(o.stage) || hasR([o.stage])) out.items.push([o.stage === 'fabrication' ? 'fab' : 'inst', o.project_no, L('أمر ', 'Order: ') + L(STAGES[o.stage].ar, STAGES[o.stage].en), 'stage', o.stage]); });
    if (hasR(['installation', 'admin', 'dept_head'])) (await q(() => fetchAll(() => S.sb.from('delivery_notes').select('dn_no,project_no').eq('status', 'issued')))).forEach(d => out.items.push(['inst', d.project_no, L('شحنة في الطريق ', 'Shipment ') + d.dn_no + ' — ' + L('سجّل الاستلام', 'record receipt'), 'stage', 'installation']));
    for (const k of ['eng', 'pm', 'fab', 'inst']) out[k] = out.items.filter(i => i[0] === k).length;
    return out;
  };
  const ob = openByCode;
  openByCode = async function (it) { const [, code, , kind, stage] = it;
    if (kind === 'job') return go(stage === 'design' ? 'design_work' : 'detail_work');
    if (kind === 'stage') { S._pick = code; return go(stage === 'fabrication' ? 'fab_work' : 'inst_work'); }
    return ob(it); };
}
Object.assign(EN, { 'التصميم': 'Design', 'الديتيلنج': 'Detailing', 'سجل التصميم (Excel)': 'Design log (Excel)', 'سجل الديتيلنج (Excel)': 'Detailing log (Excel)', 'التصنيع': 'Fabrication', 'التركيب': 'Installation',
  'الأيتمز المُصنّعة': 'Fabricated items', 'إشعارات التسليم': 'Delivery notes', 'فواتير أوامر الشراء': 'PO invoices' });
