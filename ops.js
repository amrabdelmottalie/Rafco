/* RAFCO ERP — operations (notes 6..15): project stages for the PM, design / detailing jobs with client codes, Tekla lists → items,
   fabrication stages, fabricated items store, delivery notes, installation, purchase requests from engineering. */
'use strict';

// ---------------- roles, departments ----------------
Object.assign(ROLE_AR, { dept_head: 'رئيس قسم', engineer: 'مهندس', hr: 'موارد بشرية', accountant: 'محاسب', pm: 'مدير مشاريع', fabrication: 'تصنيع', installation: 'تركيب' });
Object.assign(EN, { 'رئيس قسم': 'Department head', 'مهندس': 'Engineer', 'موارد بشرية': 'HR', 'محاسب': 'Accountant' });
const DEPTS = { design: 'التصميم', detailing: 'الديتيلنج', estimation: 'الاستيميشن', fabrication: 'التصنيع', installation: 'التركيب', store: 'المخازن', procurement: 'المشتريات', accounts: 'الحسابات', hr: 'الموارد البشرية', sales: 'المبيعات' };
const ME = () => S.profile || {};
const isAdm = () => ME().role === 'admin';
const isHead = d => isAdm() || (ME().role === 'dept_head' && (!ME().dept || ME().dept === d));
const isEngr = d => ['engineer', 'engineering'].includes(ME().role) && (!ME().dept || ME().dept === d);
for (const k of Object.keys(STAGES)) STAGES[k].role = [...new Set([...(STAGES[k].role || []), 'dept_head', 'engineer'])];
Object.assign(OST, { issued: 'بدأت — مستنية القسم', started: 'شغّالة', hold: 'هولد ⏸', done: 'خلصت', cancelled: 'ملغية' });
Object.assign(OCLS, { hold: 'out', issued: 'gray' });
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
const KIND_AR = { model: 'Tekla Model', drawings: 'Drawings', reports: 'Reports', assembly_list: 'Assembly List', part_list: 'Part List', bolt_list: 'Bolt List', submission: L('ملفات التسليم', 'Submission'),
  client_comments: L('ملاحظات العميل', 'Client comments'), approval: L('ملف الاعتماد', 'Approval'), invoice: L('فاتورة', 'Invoice'), dn: L('إشعار تسليم', 'Delivery note'), signed_dn: L('إشعار تسليم موقّع', 'Signed DN') };
function filesHtml(rows, key = 'pf') {
  if (!rows.length) return `<div class="muted">${L('لا توجد ملفات', 'No files')}</div>`;
  return `<ul class="flist">${rows.map((f, i) => `<li><span class="pill gray">${esc(KIND_AR[f.kind] || f.kind || '')}</span> <span class="link ltr" data-${key}="${i}">${esc(f.name)}</span> <span class="muted">— ${esc(f.uploaded_by_name || '')} ${esc(String(f.created_at || '').slice(0, 10))}</span></li>`).join('')}</ul>`;
}
function wireFiles(el, rows, key = 'pf') { $$(`[data-${key}]`, el).forEach(a => a.onclick = () => { const f = rows[Number(a.dataset[key])]; downloadPath(fileRef(f), f.name); }); }
const jobFiles = id => fetchAll(() => S.sb.from('project_files').select('*').eq('job_id', id).order('id'));

// ---------------- progress per stage (weights) ----------------
const JOB_PCT = { unassigned: 5, assigned: 10, in_progress: 40, returned: 45, review: 70, released: 80, sent: 85, code_c: 50, cancelled: 0 };
const jobPct = j => !j ? 0 : j.status === 'approved' ? (j.client_code === 'A' ? 100 : 95) : (JOB_PCT[j.status] ?? 0);
const FAB_ST = [['st_fab', 'Fabrication', 'تجميع'], ['st_weld', 'Welding', 'لحام'], ['st_blast', 'Sand Blasting', 'سانڤ بلاست'], ['st_paint', 'Painting', 'دهان'], ['st_deliv', 'Delivery', 'توريد']];
const INST_ST = [['st_lift', 'Lifting', 'رفع'], ['st_torque', 'Torquing', 'ربط بالعزم'], ['st_handover', 'Handing over', 'تسليم']];
function fabProgress(items) {
  const parts = items.filter(i => i.kind === 'part'), asm = items.filter(i => i.kind === 'assembly');
  const wp = parts.reduce((a, i) => a + nz(i.weight_kg) * nz(i.qty), 0), wc = parts.filter(i => i.cut).reduce((a, i) => a + nz(i.weight_kg) * nz(i.qty), 0);
  const wa = asm.reduce((a, i) => a + nz(i.weight_kg), 0);
  const st = {}; FAB_ST.forEach(([k]) => { st[k] = wa ? asm.filter(i => i[k] === 'yes').reduce((a, i) => a + nz(i.weight_kg), 0) / wa * 100 : 0; });
  const asmDone = wa ? asm.reduce((a, i) => a + nz(i.weight_kg) * FAB_ST.filter(([k]) => i[k] === 'yes').length / 5, 0) / wa : 0;
  const cutPct = wp ? wc / wp * 100 : 0;
  const total = (wp ? cutPct * 0.10 : 0) + asmDone * (wp ? 90 : 100);    // cutting = 10% of fabrication (note), assemblies = the rest, by weight
  return { total, cutPct, st, wp, wa, ready: asm.filter(i => i.ready_ship).length, asm: asm.length, parts: parts.length, hold: asm.filter(i => FAB_ST.some(([k]) => i[k] === 'hold')).length };
}
function instProgress(items) {
  const asm = items.filter(i => i.kind === 'assembly'), wa = asm.reduce((a, i) => a + nz(i.weight_kg), 0);
  const st = {}; INST_ST.forEach(([k]) => { st[k] = wa ? asm.filter(i => i[k] === 'yes').reduce((a, i) => a + nz(i.weight_kg), 0) / wa * 100 : 0; });
  const total = wa ? asm.reduce((a, i) => a + nz(i.weight_kg) * INST_ST.filter(([k]) => i[k] === 'yes').length / 3, 0) / wa * 100 : 0;
  return { total, st, onSite: asm.filter(i => i.location === 'site').length, asm: asm.length, missing: asm.filter(i => i.received === 'missing').length };
}
async function stageProgress(pno) {
  const [jobs, items, pos] = await Promise.all([
    fetchAll(() => S.sb.from('eng_jobs').select('*').eq('project_no', pno).order('id')).catch(() => []),
    fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true)).catch(() => []),
    fetchAll(() => S.sb.from('v_pos').select('ordered_qty,received_qty,status').eq('project_no', pno)).catch(() => [])]);
  const last = st => jobs.filter(j => j.stage === st && j.status !== 'cancelled').sort((a, b) => b.id - a.id)[0];
  const ord = pos.filter(p => p.status !== 'cancelled'), oq = ord.reduce((a, p) => a + nz(p.ordered_qty), 0), rq = ord.reduce((a, p) => a + Math.min(nz(p.received_qty), nz(p.ordered_qty)), 0);
  const fab = fabProgress(items), inst = instProgress(items);
  const phasePct = st => { const ph = {}; jobs.filter(j => j.stage === st && j.status !== 'cancelled').forEach(j => { const k = j.phase || 1; if (!ph[k] || j.id > ph[k].id) ph[k] = j; });
    const v = Object.values(ph); return v.length ? v.reduce((a, j) => a + jobPct(j), 0) / v.length : 0; };
  return { design: phasePct('design'), detailing: phasePct('detailing'), procurement: oq ? rq / oq * 100 : 0, fabrication: fab.total, installation: inst.total,
    jobs, items, fab, inst, lastJob: last };
}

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
        ${contract.notes ? `<div class="muted">${esc(contract.notes)}</div>` : ''}</div>${contract.file_path ? `<button class="btn ghost sm" id="pj-cf" style="margin-top:6px">${L('فتح / تحميل العقد', 'Open / download contract')}</button>` : `<div class="muted">${L('بدون ملف', 'no file')}</div>`}` : `<div class="muted">${L('لا يوجد عقد مرفوع', 'No contract file')}</div>`}</div>
      <div class="card"><h3 class="sec" style="margin-top:0">📄 ${L('آخر كوتيشن صادر', 'Latest released quotation')}</h3>${quote ? `<div class="ltr">Rev${revS(quote.rev)} — ${money(quote.total)} SAR <span class="muted">(${esc(String(quote.released_at).slice(0, 10))})</span></div>
        ${quote.pdf_path || quote.docx_path ? `<button class="btn ghost sm" id="pj-qf" style="margin-top:6px">${quote.pdf_path ? 'PDF' : 'Word'}</button>` : ''}` : `<div class="muted">${L('لا يوجد', 'None')}</div>`}</div></div>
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

function stageControls(p, stage, o, pm) {
  if (!pm) return '';
  if (!o) return `<button class="btn green" data-sc="start">▶ ${L('ابدأ المرحلة', 'Start this stage')}</button>`;
  const b = [];
  if (['issued', 'hold'].includes(o.status)) b.push(`<button class="btn green" data-sc="started">▶ ${L('تشتغل', 'Working')}</button>`);
  // design / detailing: the hold is per task (row), not on the whole stage
  if (['issued', 'started'].includes(o.status) && !['design', 'detailing'].includes(stage)) b.push(`<button class="btn ghost" data-sc="hold">⏸ ${L('هولد', 'Hold')}</button>`);
  if (['issued', 'started', 'hold'].includes(o.status)) b.push(`<button class="btn red" data-sc="cancelled">✖ ${L('كنسل', 'Cancel')}</button>`);
  if (o.status === 'cancelled' || o.status === 'done') b.push(`<button class="btn ghost" data-sc="start">↻ ${L('أمر جديد', 'New order')}</button>`);
  else if (['design', 'detailing', 'fabrication'].includes(stage)) b.push(`<button class="btn ghost" data-sc="start">+ ${L('أمر فيز جديد', 'New phase order')}</button>`);
  if (['procurement'].includes(stage) && o.status === 'started') b.push(`<button class="btn ghost" data-sc="done">✔ ${L('خلصت', 'Done')}</button>`);
  return b.join(' ');
}
async function setOrder(o, st, after) {
  let hold_reason = null;
  if (st === 'hold') { hold_reason = await prompt2(L('سبب الهولد', 'Hold reason')); if (hold_reason === null) return; }
  if (st === 'cancelled' && !(await confirmBox(L('كنسل المرحلة دي؟', 'Cancel this stage?')))) return;
  const patch = { status: st, hold_reason }; if (st === 'started' && !o.started_at) patch.started_at = new Date().toISOString(); if (st === 'done') patch.done_at = new Date().toISOString();
  const { error } = await S.sb.from('project_orders').update(patch).eq('id', o.id); if (error) return fail(error);
  if (st === 'cancelled') await S.sb.from('eng_jobs').update({ status: 'cancelled' }).eq('order_id', o.id).in('status', ['unassigned', 'assigned']);
  refreshInbox(); after();
}
async function stageTab(B, p, stage, o, prog, after) {
  const pm = can.pm();
  B.innerHTML = `<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h3 class="sec" style="margin:0">${esc(L(STAGES[stage].ar, STAGES[stage].en))}</h3>
      ${o ? `<span class="pill ${OCLS[o.status]}">${esc(OST[o.status])}</span>` : ''} ${pbar(prog[stage], 160)}${o?.hold_reason && o.status === 'hold' ? `<span class="muted">— ${esc(o.hold_reason)}</span>` : ''}<div class="grow"></div>${stageControls(p, stage, o, pm)}</div>
      ${o ? `<div class="muted" style="margin-top:6px">${esc(o.title)} ${o.notes ? '— ' + esc(o.notes) : ''}</div>` : ''}</div><div id="st-body"></div>`;
  $$('[data-sc]', B).forEach(b => b.onclick = () => b.dataset.sc === 'start' ? issueOrder(p, stage) : setOrder(o, b.dataset.sc, after));
  const SB = $('#st-body', B);
  if (['design', 'detailing'].includes(stage)) return pmJobs(SB, p, stage, prog.jobs.filter(j => j.stage === stage), after);
  if (stage === 'fabrication') return pmFab(SB, prog);
  if (stage === 'installation') return pmInst(SB, p, prog);
  if (stage === 'procurement') return pmProc(SB, p);
}

// ---------- PM: design / detailing submissions → client → code A / B / C (notes 9, 10) ----------
const JOB_ST = { unassigned: L('مستني توزيع من رئيس القسم', 'Waiting for the head to assign'), assigned: L('اتوزع — مستني المهندس يستلم', 'Assigned — waiting for the engineer'),
  in_progress: L('جاري الشغل', 'In progress'), review: 'Issued for Review', returned: L('راجع للمهندس بكومنتات', 'Returned with comments'), released: 'Released — ' + L('جاهز يتبعت للعميل', 'ready to send to client'),
  sent: 'Released — Waiting for Client Approval', approved: L('معتمد', 'Approved'), code_c: 'Code C — ' + L('محتاج تعديل', 'revise & resubmit'), cancelled: L('ملغي', 'Cancelled') };
const JOB_CLS = { unassigned: 'gray', assigned: 'ret', in_progress: 'ret', review: 'ret', returned: 'out', released: 'in', sent: 'in', approved: 'in', code_c: 'out', cancelled: 'out' };
const JOB_LIVE = ['unassigned', 'assigned', 'in_progress', 'returned', 'review', 'code_c'];
const jobPill = j => {
  if (j.pm_hold && JOB_LIVE.includes(j.status)) return `<span class="pill out" title="${esc((j.pm_held_by_name || '') + ' ' + String(j.pm_held_at || '').slice(0, 10))}">⏸ ${L('هولد من مدير المشروع', 'On hold (PM)')}${j.pm_hold_reason ? ' — ' + esc(j.pm_hold_reason) : ''}</span>`;
  if (j.work_state === 'paused' && ['in_progress', 'returned'].includes(j.status)) return `<span class="pill out">⏸ ${L('متوقف', 'Paused')}${j.pause_reason ? ' — ' + esc(j.pause_reason) : ''}</span>`;
  return `<span class="pill ${JOB_CLS[j.status]}">${esc(j.status === 'approved' ? 'Code ' + j.client_code + (j.client_code === 'B' ? ' — ' + L('معتمد بملاحظات', 'approved with comments') : ' — ' + L('معتمد', 'approved')) : JOB_ST[j.status])}</span>`; };
function pmJobs(el, p, stage, jobs, after) {
  const pm = can.pm();
  jobs = jobs.slice().sort((a, b) => (a.phase || 1) - (b.phase || 1) || b.id - a.id);
  el.innerHTML = jobs.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>Phase</th><th>Rev</th><th>${L('الحالة', 'Status')}</th><th>${L('المهندس', 'Engineer')}</th><th>${L('الساعات المتوقعة / الفعلية', 'Est. / actual hours')}</th>
    <th>${L('أُصدر', 'Released')}</th><th>${L('اتبعت للعميل', 'Sent')}</th><th></th></tr></thead><tbody>${jobs.map((j, i) => `<tr><td class="ltr"><b>P${j.phase || 1}</b></td><td class="ltr"><b>Rev${revS(j.rev)}</b></td><td>${jobPill(j)}</td><td>${esc(j.assignee_name || '—')}</td>
    <td class="num">${fmt(j.est_hours || 0)} / ${fmt(j.actual_hours || 0)}</td><td class="num">${esc(String(j.released_at || '').slice(0, 10))}</td><td class="num">${esc(String(j.sent_at || '').slice(0, 10))}</td>
    <td style="white-space:nowrap"><button class="btn ghost sm" data-jf="${i}">${L('الملفات', 'Files')}</button>
      ${pm && JOB_LIVE.includes(j.status) ? (j.pm_hold ? `<button class="btn green sm" data-jh="${i}">▶ ${L('فك الهولد', 'Unhold')}</button>` : `<button class="btn ghost sm" data-jh="${i}">⏸ ${L('هولد', 'Hold')}</button>`) : ''}
      ${pm && j.status === 'released' ? `<button class="btn green sm" data-js="${i}">📤 ${L('اتبعت للعميل', 'Sent to client')}</button>` : ''}
      ${pm && j.status === 'sent' ? ['A', 'B', 'C'].map(c => `<button class="btn ${c === 'C' ? 'red' : 'green'} sm" data-jc="${i}:${c}">Code ${c}</button>`).join(' ') : ''}
      ${pm && j.status === 'approved' && j.client_code === 'B' ? `<button class="btn green sm" data-jc="${i}:A">${L('وصل Code A', 'Code A received')}</button>` : ''}</td></tr>
    ${j.client_comments || j.review_comments ? `<tr><td></td><td></td><td colspan="6" class="muted" style="font-size:12px">${j.client_comments ? '💬 ' + L('العميل', 'Client') + ': ' + esc(j.client_comments) : ''} ${j.review_comments ? ' — ' + L('المراجعة', 'Review') + ': ' + esc(j.review_comments) : ''}</td></tr>` : ''}`).join('')}</tbody></table></div>`
    : `<div class="empty">${L('لسه مفيش شغل — ابدأ المرحلة عشان توصل لرئيس القسم', 'Nothing yet — start the stage so it reaches the department head')}</div>`;
  $$('[data-jf]', el).forEach(b => b.onclick = async () => { const j = jobs[Number(b.dataset.jf)]; const fs = await jobFiles(j.id);
    const m = modal({ title: `${p.project_no} — ${L(STAGES[stage].ar, STAGES[stage].en)} Rev${revS(j.rev)}`, body: filesHtml(fs) }); wireFiles(m.el, fs); });
  $$('[data-js]', el).forEach(b => b.onclick = async () => { const j = jobs[Number(b.dataset.js)];
    if (!(await confirmBox(L('تأكيد: الملف اتبعت للعميل؟', 'Confirm: sent to the client?')))) return;
    const { error } = await S.sb.from('eng_jobs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: p.project_no }, 'order:' + stage + ':sent', 'Rev' + revS(j.rev)); after(); });
  $$('[data-jc]', el).forEach(b => b.onclick = () => { const [i, c] = b.dataset.jc.split(':'); clientCode(p, stage, jobs[Number(i)], c, after); });
  $$('[data-jh]', el).forEach(b => b.onclick = () => pmHoldJob(p, stage, jobs[Number(b.dataset.jh)], after));
}
// the PM puts ONE task (phase / rev row) on hold: the timer stops, the engineer can't restart it, the status shows "On hold"
async function pmHoldJob(p, stage, j, after) {
  const { data: f } = await S.sb.from('eng_jobs').select('*').eq('id', j.id).single(); if (f) j = f;
  const tag = `${p.project_no} ${L(STAGES[stage].ar, STAGES[stage].en)} P${j.phase || 1} Rev${revS(j.rev)}`;
  const to = [...new Set(['dept:' + stage, j.assignee ? 'user:' + j.assignee : null].filter(Boolean))];
  if (!j.pm_hold) {
    const r = await prompt2(L('سبب الهولد (إجباري)', 'Hold reason (required)'), ''); if (r === null) return; if (!r.trim()) return toast(L('سبب الهولد إجباري', 'The hold reason is required'), true);
    const patch = { pm_hold: true, pm_hold_reason: r.trim(), pm_held_by_name: myName(), pm_held_at: new Date().toISOString() };
    if (j.work_state === 'running') Object.assign(patch, { work_state: 'paused', work_secs: nz(j.work_secs) + (j.seg_start && typeof workSecs === 'function' ? workSecs(j.seg_start, new Date()) : 0), seg_start: null, pause_reason: 'PM hold — ' + r.trim() });
    const { error } = await S.sb.from('eng_jobs').update(patch).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: p.project_no }, 'hold:' + stage, `P${j.phase || 1} Rev${revS(j.rev)} — ${r.trim()}`);
    await notify(to, `⏸ ${tag}: ${L('مدير المشروع عمل هولد على الشغلانة دي — وقّف الشغل', 'the PM put this task on hold — stop work')} — ${r.trim()}`, { project_no: p.project_no, kind: 'eng' });
  } else {
    if (!(await confirmBox(L('فك الهولد عن الشغلانة دي؟ المهندس هيقدر يكمّل.', 'Lift the hold on this task? The engineer can carry on.')))) return;
    const { error } = await S.sb.from('eng_jobs').update({ pm_hold: false, pm_hold_reason: null }).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: p.project_no }, 'unhold:' + stage, `P${j.phase || 1} Rev${revS(j.rev)}`);
    await notify(to, `▶ ${tag}: ${L('الهولد اتشال — كمّلوا', 'the hold was lifted — carry on')}`, { project_no: p.project_no, kind: 'eng' });
  }
  refreshInbox(); after();
}
function clientCode(p, stage, j, code, after) {
  const m = modal({ title: `Code ${code} — ${p.project_no} ${L(STAGES[stage].ar, STAGES[stage].en)} Rev${revS(j.rev)}`,
    body: `<p>${code === 'C' ? L('Code C: الملف هيرجع لرئيس القسم ومعاه ملاحظات الاستشاري عشان يتعدّل ويتقدّم Rev جديد.', 'Code C: goes back to the department head with the consultant comments for a new revision.')
      : code === 'B' ? L('Code B: معتمد بملاحظات — الشغل يكمّل، والمرحلة تفضل 95% لحد ما ييجي Code A.', 'Code B: approved with comments — work continues; stage stays at 95% until Code A.')
      : L('Code A: معتمد نهائي — المرحلة تقفل 100%.', 'Code A: final approval — stage closes at 100%.')}</p>
      <div class="field"><label>${code === 'C' ? L('ملفات ملاحظات الاستشاري (Excel، PDF، صورة…)', 'Consultant comments (Excel, PDF, photo…)') : L('ملف الاعتماد (صورة / ملف)', 'Approval file (photo / file)')}</label><input type="file" id="cc-f" multiple></div>
      <div class="field"><label>${L('ملاحظات', 'Comments')}</label><textarea id="cc-n" rows="3"></textarea></div>`,
    foot: `<button class="btn green" id="cc-ok">${L('تسجيل', 'Save')}</button>` });
  $('#cc-ok', m.el).onclick = async () => {
    const fs = [...$('#cc-f', m.el).files], note = $('#cc-n', m.el).value.trim();
    if (code === 'C' && !fs.length && !note) return toast(L('ارفع ملاحظات الاستشاري أو اكتبها', 'Attach or write the consultant comments'), true);
    $('#cc-ok', m.el).disabled = true;
    try {
      if (fs.length) await attachFiles(p.project_no, stage, fs, { job_id: j.id, kind: code === 'C' ? 'client_comments' : 'approval' });
      const { error } = await S.sb.from('eng_jobs').update({ client_code: code, coded_at: new Date().toISOString(), status: code === 'C' ? 'code_c' : 'approved', client_comments: note || j.client_comments || null }).eq('id', j.id);
      if (error) throw error;
      if (code === 'C') { const { error: e2 } = await S.sb.from('eng_jobs').insert({ order_id: j.order_id, project_no: p.project_no, stage, rev: j.rev + 1, phase: j.phase || 1, status: 'unassigned', client_comments: note || L('راجع ملفات ملاحظات العميل', 'see client comment files'),
          notes: 'Code C on Rev' + revS(j.rev), assignee: j.assignee, assignee_name: j.assignee_name }); if (e2) throw e2;
        if (fs.length) { const nj = (await S.sb.from('eng_jobs').select('id').eq('project_no', p.project_no).eq('stage', stage).order('id', { ascending: false }).limit(1).single()).data;
          if (nj) await S.sb.from('project_files').update({ job_id: nj.id }).eq('job_id', j.id).eq('kind', 'client_comments'); } }
      if (code !== 'C' && stage === 'detailing') await approveDetailing(p, j);
      if (code === 'A' && j.order_id) await S.sb.from('project_orders').update({ status: 'done', done_at: new Date().toISOString(), progress: 100 }).eq('id', j.order_id);
      await logEvent({ pcode: p.project_no }, 'order:' + stage + ':code' + code, note || ('Rev' + revS(j.rev)));
      m.close(); toast('Code ' + code + ' ✔'); refreshInbox(); after();
    } catch (e) { fail(e); $('#cc-ok', m.el).disabled = false; }
  };
}
// detailing Code A / B: reconcile with the earlier revision of the same phase, then a fabrication order for that phase (note 7)
async function approveDetailing(p, j) {
  const ph = j.phase || 1;
  const all = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', p.project_no).eq('phase', ph));
  const neu = all.filter(i => i.job_id === j.id), old = all.filter(i => i.job_id !== j.id && i.approved);
  const started = i => i.kind === 'part' ? !!i.cut : (FAB_ST.some(([k]) => i[k] && i[k] !== 'no') || !!i.ready_ship || (i.location && i.location !== 'factory'));
  const key = i => i.kind + '|' + i.mark + '|' + (i.kind === 'assembly' ? (i.piece_no || 1) : '');
  const same = (a, b) => (a.profile || '') === (b.profile || '') && Math.abs(nz(a.length_mm) - nz(b.length_mm)) < 1 && Math.abs(nz(a.weight_kg) - nz(b.weight_kg)) <= Math.max(0.5, nz(a.weight_kg) * 0.005) && nz(a.qty) === nz(b.qty);
  const nm = new Map(neu.filter(i => i.kind !== 'bolt').map(i => [key(i), i])), delOld = [], delNew = [], flags = {};
  if (neu.length) for (const o of old) {
    if (o.kind === 'bolt') { delOld.push(o.id); continue; }
    const n = nm.get(key(o));
    if (n && same(o, n)) { delNew.push(n.id); continue; }            // unchanged → the piece keeps its fabrication progress
    if (!started(o)) { delOld.push(o.id); continue; }                  // not started yet → replaced by the new revision
    const t = (n ? 'Changed' : 'Removed') + ' in Rev' + revS(j.rev); (flags[t] = flags[t] || []).push(o.id); if (n) delNew.push(n.id); }
  const chunk = async (ids, f) => { for (let i = 0; i < ids.length; i += 300) await f(ids.slice(i, i + 300)); };
  await chunk(delOld, ids => S.sb.from('fab_items').delete().in('id', ids));
  await chunk(delNew, ids => S.sb.from('fab_items').delete().in('id', ids));
  for (const [t, ids] of Object.entries(flags)) await chunk(ids, x => S.sb.from('fab_items').update({ rev_flag: t }).in('id', x));
  await S.sb.from('fab_items').update({ approved: true }).eq('project_no', p.project_no).eq('job_id', j.id);
  const nf = Object.values(flags).reduce((a, x) => a + x.length, 0);
  if (old.length) await logEvent({ pcode: p.project_no }, 'note', `Detailing P${ph} Rev${revS(j.rev)}: ${delNew.length} ${L('بدون تغيير', 'unchanged')}, ${delOld.length} ${L('اتبدلت', 'replaced')}${nf ? `, ${nf} ${L('في التصنيع ومحتاجة تعديل', 'in fabrication and need modification')}` : ''}`);
  const { data: fo } = await S.sb.from('project_orders').select('id').eq('project_no', p.project_no).eq('stage', 'fabrication').eq('phase', ph).neq('status', 'cancelled').limit(1).maybeSingle();
  if (!fo) await S.sb.from('project_orders').insert({ project_no: p.project_no, stage: 'fabrication', phase: ph, title: `Fabrication — Phase ${ph}`, status: 'issued', issued_name: ME().full_name || null, notes: `Detailing Phase ${ph} Rev${revS(j.rev)}` });
}
function pmFab(el, prog) {
  const f = prog.fab;
  el.innerHTML = f.asm || f.parts ? `<div class="card"><table class="grid"><thead><tr><th>${L('المرحلة', 'Stage')}</th><th>${L('الإنجاز بالوزن', 'Progress by weight')}</th></tr></thead><tbody>
      <tr><td>${L('القص (البارت ليست — 10% من التصنيع)', 'Cutting (part list — 10% of fabrication)')}</td><td>${pbar(f.cutPct, 200)}</td></tr>
      ${FAB_ST.map(([k, en, ar]) => `<tr><td>${L(ar, en)}</td><td>${pbar(f.st[k], 200)}</td></tr>`).join('')}
      <tr><td><b>${L('إجمالي التصنيع', 'Total fabrication')}</b></td><td>${pbar(f.total, 200)}</td></tr></tbody></table>
      <p class="muted">${f.asm} ${L('قطعة أسمبلي', 'assembly pieces')} (${fmt(f.wa / 1000, 2)} t) — ${f.parts} ${L('بند بارت', 'part lines')} (${fmt(f.wp / 1000, 2)} t) — ${f.ready} ${L('جاهزة للتحميل', 'ready for shipping')}
      ${f.hold ? ` — <span class="pill out">${f.hold} ${L('عليها هولد', 'on hold')}</span>` : ''}</p></div>`
    : `<div class="empty">${L('الأيتمز بتيجي هنا بعد ما الديتيلنج ياخد Code A أو B', 'Items arrive here once detailing gets Code A or B')}</div>`;
}
async function pmInst(el, p, prog) {
  const dns = await fetchAll(() => S.sb.from('delivery_notes').select('*').eq('project_no', p.project_no).order('id', { ascending: false })).catch(() => []);
  const t = prog.inst;
  el.innerHTML = `<div class="card"><table class="grid"><tbody>${INST_ST.map(([k, en, ar]) => `<tr><td>${L(ar, en)}</td><td>${pbar(t.st[k], 200)}</td></tr>`).join('')}
      <tr><td><b>${L('إجمالي التركيب', 'Total erection')}</b></td><td>${pbar(t.total, 200)}</td></tr></tbody></table>
      <p class="muted">${t.onSite} / ${t.asm} ${L('قطعة وصلت الموقع', 'pieces on site')}${t.missing ? ` — <span class="pill out">${t.missing} ${L('ناقصة', 'missing')}</span>` : ''}</p></div>
    <h3 class="sec">${L('إشعارات التسليم', 'Delivery notes')}</h3>${dnTable(dns)}`;
  wireDn(el, dns);
}
async function pmProc(el, p) {
  const [prs, pos] = await Promise.all([fetchAll(() => S.sb.from('pr_lines').select('*').eq('project_no', p.project_no).order('id')).catch(() => []),
    fetchAll(() => S.sb.from('v_pos').select('*').eq('project_no', p.project_no).order('id')).catch(() => [])]);
  el.innerHTML = `<h3 class="sec">${L('طلبات الشراء', 'Purchase requests')} (${prs.length})</h3><div id="pp-pr"></div><h3 class="sec">${L('أوامر الشراء', 'Purchase orders')} (${pos.length})</h3><div id="pp-po"></div>`;
  grid($('#pp-pr', el), { rows: prs, footer: false, cols: [{ key: 'pr_no', label: 'PR' }, { key: 'descr', label: L('الوصف', 'Description'), f: r => `<span class="ltr">${esc(r.descr || r.size || '')}</span>` },
    { key: 'ordered', label: L('الكمية', 'Qty'), num: true }, { key: 'requested_by', label: L('طلبه', 'Requested by') }, { key: 'source', label: L('من', 'From') }] });
  grid($('#pp-po', el), { rows: pos, footer: false, cols: [{ key: 'po_no', label: 'PO', f: r => `<b class="ltr">${esc(r.po_no)}</b>` }, { key: 'supplier_name', label: L('المورد', 'Supplier') },
    { key: 'total', label: L('الإجمالي', 'Total'), num: true }, { key: 'eta', label: L('التوريد المتوقع', 'ETA'), f: r => `<span class="num">${esc(r.eta || r.required_date || '')}</span>` },
    { key: 'delivery_status', label: L('الحالة', 'Status') }, { key: 'invoice_no', label: L('الفاتورة', 'Invoice') }] });
}

// projects list: show stage progress chips
pagePmProjects = async function () {
  const [ps, os] = await Promise.all([fetchAll(() => S.sb.from('v_projects').select('*').order('created_at', { ascending: false })),
    fetchAll(() => S.sb.from('project_orders').select('project_no,stage,status,progress').neq('status', 'cancelled'))]);
  const rows = ps.filter(p => /^P\d+$/.test(p.project_no) || p.rfq_id);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('المشاريع', 'Projects')}</h1><div class="grow"></div><span class="muted">${L('كل مشروع معتمد بييجي هنا أوتوماتيك بنفس رقمه', 'Every approved order arrives here automatically')}</span></div><div id="pm-grid"></div>`;
  grid($('#pm-grid'), { rows, onRow: p => openProject(p.project_no), footer: true, cols: [
    { key: 'project_no', label: L('رقم المشروع', 'Project No.'), f: p => `<b class="ltr">${esc(p.project_no)}</b>` }, { key: 'name', label: L('المشروع', 'Project') },
    { key: 'client_name', label: L('العميل', 'Client') }, { key: 'pm_name', label: L('مدير المشروع', 'PM') }, { key: 'contract_value', label: L('قيمة العقد', 'Contract'), num: true, sum: true },
    { key: 'stages', label: L('المراحل', 'Stages'), f: p => Object.keys(STAGES).map(s => { const o = os.filter(x => x.project_no === p.project_no && x.stage === s).pop();
      return o ? `<span class="pill ${OCLS[o.status]}" title="${esc(OST[o.status])}">${esc(L(STAGES[s].ar, STAGES[s].en))} ${fmt(o.progress || 0, 0)}%</span>` : ''; }).join(' ') || `<span class="pill ret">${L('بانتظار أوامر', 'Awaiting orders')}</span>` }] });
};
PAGES.pmprojects.r = () => pagePmProjects();

// ======================================================================
//  Engineering: design & detailing work (notes 7, 8, 10, 11)
// ======================================================================
async function pageEngWork(stage) {
  const [jobs, users] = await Promise.all([fetchAll(() => S.sb.from('eng_jobs').select('*').eq('stage', stage).neq('status', 'cancelled').order('id', { ascending: false })),
    fetchAll(() => S.sb.from('v_users').select('*')).catch(() => [])]);
  S._users = users;
  const head = isHead(stage), mine = jobs.filter(j => j.assignee === S.user.id && ['assigned', 'in_progress', 'returned'].includes(j.status));
  const wait = jobs.filter(j => j.status === 'unassigned'), review = jobs.filter(j => j.status === 'review');
  const T = L(STAGES[stage].ar, STAGES[stage].en);
  $('#page').innerHTML = `<div class="page-head"><h1>${T}</h1><div class="grow"></div><button class="btn ghost" id="ew-pr">🛒 ${L('طلب شراء', 'Purchase request')}</button></div>
    ${head ? `<div class="card"><h3 class="sec" style="margin-top:0">📥 ${L('مستني توزيع على مهندس', 'Waiting to be assigned')} (${wait.length})</h3><div id="ew-wait"></div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">🔍 ${L('للمراجعة (Issued for Review)', 'For review (Issued for Review)')} (${review.length})</h3><div id="ew-rev"></div></div>` : ''}
    <div class="card"><h3 class="sec" style="margin-top:0">👷 ${L('شغلي', 'My work')} (${mine.length})</h3><div id="ew-mine"></div></div>
    <h3 class="sec">${L('كل شغل القسم', 'All department work')}</h3><div id="ew-all"></div>`;
  const cols = [{ key: 'project_no', label: L('رقم المشروع', 'Project No.'), f: j => `<b class="ltr">${esc(j.project_no)}</b>` }, { key: 'pn', label: L('المشروع', 'Project'), f: j => esc(pname(j.project_no)) },
    { key: 'phase', label: 'Phase', f: j => `<span class="ltr">P${j.phase || 1}</span>` }, { key: 'rev', label: 'Rev', f: j => `<span class="ltr">Rev${revS(j.rev)}</span>` }, { key: 'status', label: L('الحالة', 'Status'), f: j => jobPill(j) },
    { key: 'assignee_name', label: L('المهندس', 'Engineer') }, { key: 'est_hours', label: L('ساعات متوقعة', 'Est. h'), num: true }, { key: 'actual_hours', label: L('ساعات فعلية', 'Actual h'), num: true }];
  const tbl = (id, rows, onRow, extra = []) => { const el = $('#' + id); if (!el) return; if (!rows.length) { el.innerHTML = `<div class="muted">${L('لا يوجد', 'None')}</div>`; return; }
    grid(el, { rows, footer: false, onRow, cols: cols.concat(extra) }); };
  tbl('ew-wait', wait, j => assignJob(j, stage), [{ key: 'cc', label: '', f: j => j.client_comments ? `<span class="pill out">Code C — ${L('ملاحظات العميل', 'client comments')}</span>` : `<span class="link">${L('توزيع ›', 'Assign ›')}</span>` }]);
  tbl('ew-rev', review, j => openJob(j, stage), [{ key: 'x', label: '', f: () => `<span class="link">${L('مراجعة ›', 'Review ›')}</span>` }]);
  tbl('ew-mine', mine, j => openJob(j, stage), [{ key: 'x', label: '', f: j => `<span class="link">${j.status === 'assigned' ? L('استلام ›', 'Accept ›') : L('فتح ›', 'Open ›')}</span>` }]);
  tbl('ew-all', jobs, j => openJob(j, stage));
  $('#ew-pr').onclick = () => engPR(stage);
}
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
const DET_TABS = [['model', 'Tekla Model', '.db1,.zip,.rar,.7z,*'], ['drawings', 'Drawings (Assembly / Single / GA)', '*'], ['assembly_list', 'Assembly List (Excel)', '.xlsx,.xls,.csv'], ['part_list', 'Part List (Excel)', '.xlsx,.xls,.csv'], ['bolt_list', 'Bolt List (Excel) *', '.xlsx,.xls,.csv'], ['reports', 'Other Reports', '*']];
async function openJob(j, stage) {
  const fs = await jobFiles(j.id);
  const head = isHead(stage), mine = j.assignee === S.user.id || isAdm();
  const canWork = mine && ['in_progress', 'returned'].includes(j.status);
  const items = stage === 'detailing' ? await fetchAll(() => S.sb.from('fab_items').select('kind,weight_kg,qty').eq('job_id', j.id)).catch(() => []) : [];
  const sum = k => items.filter(i => i.kind === k);
  const m = modal({ wide: true, title: `${j.project_no} — ${pname(j.project_no)} — ${L(STAGES[stage].ar, STAGES[stage].en)} Phase ${j.phase || 1} Rev${revS(j.rev)}`, body: `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">${jobPill(j)} <span>${L('المهندس', 'Engineer')}: <b>${esc(j.assignee_name || '—')}</b></span>
      <span>${L('الوقت المتوقع', 'Estimated')}: <b class="num">${fmt(j.est_hours || 0)} h</b></span>${j.actual_hours ? `<span>${L('الفعلي', 'Actual')}: <b class="num">${fmt(j.actual_hours)} h</b></span>` : ''}</div>
    ${j.notes ? `<p class="muted">${esc(j.notes)}</p>` : ''}${j.client_comments ? `<div class="msg err">💬 ${L('ملاحظات العميل', 'Client comments')}: ${esc(j.client_comments)}</div>` : ''}
    ${j.review_comments ? `<div class="msg wait">🔍 ${L('ملاحظات المراجعة', 'Review comments')}: ${esc(j.review_comments)}</div>` : ''}
    ${canWork ? (stage === 'detailing' ? `<div class="det-up">${DET_TABS.map(([k, t, acc]) => `<div class="field"><label>${t}</label><div class="up-row"><input type="file" data-up="${k}" ${acc !== '*' ? `accept="${acc}"` : ''} ${['assembly_list', 'part_list', 'bolt_list'].includes(k) ? '' : 'multiple'}><span class="up-x" data-x="${k}" title="${L('شيل الملف', 'Remove the file')}">✕</span></div></div>`).join('')}</div>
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
      if (kk && !fs.some(o => o.id !== f.id && o.kind === f.kind)) await S.sb.from('fab_items').delete().eq('job_id', j.id).in('kind', kk).eq('approved', false);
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
    if (stage === 'detailing' && !fs.some(f => f.kind === 'bolt_list') && !$('[data-up="bolt_list"]', m.el)?.files.length) return toast(L('لازم ترفع البولت ليست (Bolt List) قبل ما تسلّم', 'Upload the Bolt List before submitting'), true);
    try { await doUpload(); } catch (e) { return fail(e); }
    const fs2 = await jobFiles(j.id); if (!fs2.length) return toast(L('لازم ترفع ملفات الشغل الأول', 'Upload the work files first'), true);
    const h = await prompt2(L('عدد الساعات الفعلية اللي اشتغلتها على المشروع ده', 'Actual hours you worked on this'), String(j.actual_hours || j.est_hours || '')); if (h === null) return;
    const hours = Number(h); if (!(hours > 0)) return toast(L('اكتب عدد ساعات صحيح', 'Enter valid hours'), true);
    const { error } = await S.sb.from('eng_jobs').update({ status: 'review', actual_hours: hours, submitted_at: new Date().toISOString() }).eq('id', j.id); if (error) return fail(error);
    await S.sb.from('work_hours').insert({ person_id: S.user.id, person_name: ME().full_name || ME().email, project_no: j.project_no, stage, job_id: j.id, hours, note: 'Rev' + revS(j.rev) });
    await logEvent({ pcode: j.project_no }, 'order:' + stage + ':review', hours + ' h'); m.close(); toast('Issued for Review ✔'); refreshInbox(); go(S.page);
  };
  if ($('#oj-rel', m.el)) $('#oj-rel', m.el).onclick = async () => { if (!(await confirmBox(L('Release للملف ده؟ هيظهر لمدير المشروع يبعته للعميل', 'Release? The PM will send it to the client')))) return;
    const { error } = await S.sb.from('eng_jobs').update({ status: 'released', released_at: new Date().toISOString(), review_comments: null }).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: j.project_no }, 'order:' + stage + ':released', 'Rev' + revS(j.rev)); m.close(); toast('Released ✔'); refreshInbox(); go(S.page); };
  if ($('#oj-ret', m.el)) $('#oj-ret', m.el).onclick = async () => { const c = $('#oj-rc', m.el).value.trim(); if (!c) return toast(L('اكتب ملاحظات المراجعة', 'Write the review comments'), true);
    const { error } = await S.sb.from('eng_jobs').update({ status: 'returned', review_comments: c }).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: j.project_no }, 'order:' + stage + ':returned', c); m.close(); refreshInbox(); go(S.page); };
  if ($('#oj-as', m.el)) $('#oj-as', m.el).onclick = () => { m.close(); assignJob(j, stage); };
}
async function needXlsx() { if (window.XLSX) return; await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'xlsx.full.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
// Tekla "Assembly List Excel Rafco" / "Part List Excel" → rows
async function parseTekla(file, kind) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  const clean = v => v === null || v === undefined ? '' : String(v).replace(/ /g, ' ').trim();
  const num = v => { const n = Number(clean(v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  const hi = raw.findIndex(r => r.some(c => /assembly\s*mark|partpos|part\s*pos/i.test(clean(c))));
  if (hi < 0) throw new Error(L('مش لاقي صف العناوين (Assembly Mark / PartPos) في الملف', 'Header row (Assembly Mark / PartPos) not found'));
  const H = raw[hi].map(clean), col = re => H.findIndex(h => re.test(h));
  const out = []; let total = 0, after = false;
  if (kind === 'assembly_list') {
    const c = { mark: col(/assembly\s*mark/i), qty: col(/^qty/i), desc: col(/description/i), main: col(/main\s*part|profile/i), len: col(/length/i), area: [col(/area.*(one|each|per|single|1)/i), col(/^(surface\s*)?area\b(?!.*(all|total))/i), col(/surface/i)].find(i => i >= 0) ?? -1, aall: col(/area.*(all|total)/i), w: col(/weight.*one/i), wall: col(/weight.*all/i) };   // round 10: any Area header
    for (const r of raw.slice(hi + 1)) {
      const first = clean(r.find(v => clean(v) !== '')); if (!first) continue;
      if (after && /SANDWICH|METAL\s*DECK|CORRUG/i.test(r.map(clean).join(' '))) break;   // sheeting sections → purchase requests, not fabrication items
      if (/^total/i.test(first) || r.some(v => /assemblies/i.test(clean(v)))) { after = true; const t = r.map(num).filter(Boolean); total = Math.max(...t, 0); continue; }
      if (after || c.mark < 0 || !clean(r[c.mark]) || !num(r[c.qty])) { const txt = r.map(clean).filter(Boolean); const q = r.map(num).find(n => n > 0);
        if (txt.length && q && !/total/i.test(txt[0])) out.push({ kind: 'bolt', mark: txt.filter(t => isNaN(Number(t))).join(' ').slice(0, 200), qty: q, description: txt.filter(t => isNaN(Number(t))).slice(1).join(' ') || null }); continue; }
      out.push({ kind: 'assembly', mark: clean(r[c.mark]), qty: num(r[c.qty]), description: clean(r[c.desc]) || null, profile: clean(r[c.main]) || null, length_mm: num(r[c.len]) || null,
        area_m2: (c.area >= 0 ? num(r[c.area]) : 0) || (c.aall >= 0 ? num(r[c.aall]) / Math.max(1, num(r[c.qty])) : 0) || null, weight_kg: num(r[c.w]) || (c.wall >= 0 ? num(r[c.wall]) / Math.max(1, num(r[c.qty])) : null) });
    }
  } else {
    const c = { mark: col(/part\s*pos/i), prof: col(/profile/i), qty: col(/^no\.?$|^qty/i), mat: col(/material/i), len: col(/length/i), area: col(/area/i), w: col(/weight/i) };
    for (const r of raw.slice(hi + 1)) {
      const first = clean(r[c.mark]); if (!first) continue;
      if (/^total/i.test(first)) { total = num(r[c.w]) || Math.max(...r.map(num)); continue; }
      out.push({ kind: 'part', mark: first, profile: clean(r[c.prof]) || null, qty: num(r[c.qty]) || 1, material: clean(r[c.mat]) || null, length_mm: num(r[c.len]) || null, area_m2: num(r[c.area]) || null, weight_kg: num(r[c.w]) || null });
    }
  }
  out._total = total; return out;
}
async function importItems(j, kind, rows) {
  const k = kind === 'assembly_list' ? ['assembly'] : kind === 'bolt_list' ? ['bolt'] : ['part'];
  const ph = j.phase || 1;
  const old = await fetchAll(() => S.sb.from('fab_items').select('mark,kind,approved').eq('project_no', j.project_no).eq('phase', ph).in('kind', k));
  await S.sb.from('fab_items').delete().eq('project_no', j.project_no).eq('phase', ph).in('kind', k).eq('approved', false);    // unapproved earlier uploads of this phase are replaced
  const recs = [];
  for (const r of rows) {
    if (r.kind === 'assembly') for (let n = 1; n <= Math.max(1, Math.round(r.qty)); n++) recs.push({ ...r, qty: 1, piece_no: n, project_no: j.project_no, job_id: j.id, rev: j.rev, phase: ph });
    else recs.push({ ...r, project_no: j.project_no, job_id: j.id, rev: j.rev, phase: ph });
  }
  for (let i = 0; i < recs.length; i += 500) { const { error } = await S.sb.from('fab_items').insert(recs.slice(i, i + 500)); if (error) throw error; }
  if (old.length) { const om = new Set(old.map(o => o.kind + o.mark)), nm = new Set(rows.map(r => r.kind + r.mark));
    const add = [...nm].filter(x => !om.has(x)).length, rem = [...om].filter(x => !nm.has(x)).length;
    toast(`${L('مقارنة بالـ Rev السابق', 'Compared with previous rev')}: +${add} / −${rem}`); }
}
function engPR(stage) {
  const m = modal({ wide: true, title: `🛒 ${L('طلب شراء', 'Purchase request')} — ${L(STAGES[stage].ar, STAGES[stage].en)}`, body: `<div class="form-grid">
      <div class="field"><label>${L('المشروع', 'Project')}</label><select id="ep-p">${projOptions('', false)}</select></div>
      <div class="field"><label>${L('مطلوب في', 'Required by')}</label><input type="date" id="ep-d"></div></div>
      <table class="lines" id="ep-t"><thead><tr><th>${L('الوصف / المقاس', 'Description / size')}</th><th>${L('النوع', 'Type')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('وزن الوحدة kg', 'Unit wt kg')}</th><th>${L('ملاحظات', 'Notes')}</th><th></th></tr></thead><tbody></tbody></table>
      <button class="btn ghost sm" id="ep-add">+ ${L('بند', 'Line')}</button>`, foot: `<button class="btn green" id="ep-ok">${L('إرسال للمشتريات', 'Send to procurement')}</button>` });
  const add = () => { const tr = document.createElement('tr'); tr.innerHTML = `<td><input class="ep-ds ltr"></td><td><select class="ep-ty">${Calc.TYPES.map(t => `<option>${esc(t)}</option>`).join('')}</select></td><td><input class="ep-q" type="number" min="0"></td><td><input class="ep-w" type="number" min="0"></td><td><input class="ep-n"></td><td><span class="del-line">✕</span></td>`;
    $('.del-line', tr).onclick = () => tr.remove(); $('#ep-t tbody', m.el).appendChild(tr); };
  add(); add(); $('#ep-add', m.el).onclick = add;
  $('#ep-ok', m.el).onclick = async () => {
    const pno = $('#ep-p', m.el).value; if (!pno) return toast(L('اختار المشروع', 'Choose the project'), true);
    const lines = $$('#ep-t tbody tr', m.el).map(tr => ({ descr: $('.ep-ds', tr).value.trim(), type: $('.ep-ty', tr).value, ordered: Number($('.ep-q', tr).value) || 0, unit_wt: Number($('.ep-w', tr).value) || null, note: $('.ep-n', tr).value.trim() || null })).filter(l => l.descr && l.ordered);
    if (!lines.length) return toast(L('اكتب بند واحد على الأقل', 'Add at least one line'), true);
    const n = (await fetchAll(() => S.sb.from('pr_lines').select('pr_no').eq('project_no', pno))).map(x => x.pr_no).filter(Boolean);
    const prNo = `PR-${pno}-${String(new Set(n).size + 1).padStart(2, '0')}`;
    const { error } = await S.sb.from('pr_lines').insert(lines.map(l => ({ ...l, project_no: pno, pr_no: prNo, pr_date: today(), size: l.descr, requested_by: ME().full_name, source: stage, note: [l.note, $('#ep-d', m.el).value ? 'Required ' + $('#ep-d', m.el).value : ''].filter(Boolean).join(' — ') || null })));
    if (error) return fail(error); await logEvent({ pcode: pno }, 'note', prNo + ' → ' + L('المشتريات', 'procurement')); m.close(); toast(prNo + ' ✔');
  };
}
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
async function pickProject(el, rowsFn, onPick, sel) {
  const list = await rowsFn();
  el.innerHTML = `<div class="filters"><div><label>${L('المشروع', 'Project')}</label><select id="pk-p"><option value="">—</option>${list.map(p => `<option value="${esc(p.code)}" ${p.code === sel ? 'selected' : ''}>${esc(p.code)} — ${esc(p.name || '')} ${p.extra || ''}</option>`).join('')}</select></div></div><div id="pk-body"></div>`;
  $('#pk-p', el).onchange = e => { S._pick = e.target.value; e.target.value ? onPick(e.target.value, $('#pk-body', el)) : ($('#pk-body', el).innerHTML = ''); };
  if (sel && list.some(p => p.code === sel)) onPick(sel, $('#pk-body', el)); else if (!list.length) $('#pk-body', el).innerHTML = `<div class="empty">${L('لا يوجد مشاريع', 'No projects')}</div>`;
}
async function pageFabWork() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('التصنيع', 'Fabrication')}</h1></div><div id="fw"></div>`;
  await pickProject($('#fw'), async () => { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no').eq('approved', true).in('kind', ['assembly', 'part']));
    return [...new Set(its.map(i => i.project_no))].map(c => ({ code: c, name: pname(c) })); }, fabProject, S._pick);
}
async function fabProject(pno, el, kind = 'assembly') {
  const [items0, ords] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true).order('mark').order('piece_no')),
    fetchAll(() => S.sb.from('project_orders').select('*').eq('project_no', pno).eq('stage', 'fabrication').neq('status', 'cancelled').order('id', { ascending: false }))]);
  const phases = [...new Set(items0.map(i => i.phase || 1))].sort((a, b) => a - b), fph = ((S._fph = S._fph || {})[pno]) || 'all';
  const items = fph === 'all' ? items0 : items0.filter(i => (i.phase || 1) === Number(fph));
  const ord = (fph === 'all' ? ords.find(o => ['started', 'issued'].includes(o.status)) || ords[0] : ords.find(o => (o.phase || 1) === Number(fph))) || null;
  const f = fabProgress(items), head = isHead('fabrication') || ME().role === 'fabrication';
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
async function pageStoreFab() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('الأيتمز المُصنّعة (Fabricated Items)', 'Fabricated items')}</h1></div><div id="sf-sum"></div><div id="sf"></div>`;
  const sumEl = $('#sf-sum'), listEl = $('#sf');
  const all = await fetchAll(() => S.sb.from('fab_items').select('project_no,weight_kg,location').eq('kind', 'assembly').eq('location', 'store'));
  if (!sumEl.isConnected) return;
  const by = {}; all.forEach(i => { const b = by[i.project_no] = by[i.project_no] || { n: 0, w: 0 }; b.n++; b.w += nz(i.weight_kg); });
  sumEl.innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${all.length}</div><div class="l">${L('قطعة في المخزن', 'pieces in store')}</div></div><div class="kpi"><div class="v num">${fmt(all.reduce((a, i) => a + nz(i.weight_kg), 0) / 1000, 2)} t</div><div class="l">${L('الوزن الإجمالي', 'Total weight')}</div></div><div class="kpi"><div class="v num">${Object.keys(by).length}</div><div class="l">${L('مشروع', 'projects')}</div></div></div>`;
  await pickProject(listEl, async () => Object.entries(by).map(([c, b]) => ({ code: c, name: pname(c), extra: `(${b.n} — ${fmt(b.w / 1000, 2)} t)` })), storeProject, S._pick);
}
async function storeProject(pno, el) {
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'assembly').eq('location', 'store').order('mark').order('piece_no'));
  const canDo = ['storekeeper', 'admin', 'dept_head', 'pm'].includes(ME().role);
  el.innerHTML = `${canDo ? `<div class="bulk"><label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث بالمارك', 'Search mark')}"><div class="grow"></div>
      <button class="btn green sm" id="sf-dn">🚚 ${L('طلوع للموقع + إشعار تسليم', 'Dispatch to site + delivery note')}</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>Mark</th><th>${L('الوصف', 'Name')}</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th><th>${L('دخل المخزن', 'In store since')}</th></tr></thead><tbody>
    ${items.map(i => `<tr data-m="${esc(i.mark.toLowerCase())}"><td>${canDo ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td>${esc(i.description || '')}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td><td class="num">${esc(String(i.ready_at || '').slice(0, 10))}</td></tr>`).join('')}</tbody></table></div>`;
  if (!canDo) return; wireSel(el);
  $('#sf-dn', el).onclick = () => { const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد القطع اللي هتطلع', 'Select the pieces'), true);
    dispatchDN(pno, items.filter(i => ids.includes(i.id)), () => storeProject(pno, el)); };
}
function dispatchDN(pno, items, after) {
  const m = modal({ title: `🚚 ${L('إشعار تسليم للموقع', 'Delivery note to site')} — ${pno}`, body: `<p>${items.length} ${L('قطعة', 'pieces')} — ${fmt(items.reduce((a, i) => a + nz(i.weight_kg), 0) / 1000, 3)} t</p><div class="form-grid">
      <div class="field"><label>${L('إلى', 'To')}</label><input id="dn-to" value="${esc(pname(pno) + ' - SITE')}"></div><div class="field"><label>Project P.O</label><input id="dn-po"></div>
      <div class="field"><label>${L('اسم السواق', 'Driver name')}</label><input id="dn-dr"></div><div class="field"><label>${L('رقم الإقامة', 'Iqama No.')}</label><input id="dn-iq"></div>
      <div class="field"><label>${L('رقم التريلا', 'Truck No.')}</label><input id="dn-tr"></div><div class="field"><label>${L('رقم التواصل', 'Contact No.')}</label><input id="dn-ph"></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="dn-n"></div></div>`, foot: `<button class="btn green" id="dn-ok">${L('إصدار الإشعار وطباعته', 'Issue & print')}</button>` });
  $('#dn-ok', m.el).onclick = async () => {
    const v = id => $('#' + id, m.el).value.trim() || null;
    if (!v('dn-dr') || !v('dn-tr')) return toast(L('اكتب اسم السواق ورقم التريلا', 'Driver name and truck no. are required'), true);
    const { data: no } = await S.sb.rpc('next_dn_no');
    const { data: dn, error } = await S.sb.from('delivery_notes').insert({ dn_no: no || (Date.now() + ''), project_no: pno, to_place: v('dn-to'), po_ref: v('dn-po'), driver_name: v('dn-dr'), driver_iqama: v('dn-iq'), truck_no: v('dn-tr'), driver_phone: v('dn-ph'), notes: v('dn-n'), status: 'issued' }).select().single();
    if (error) return fail(error);
    const { error: e2 } = await S.sb.from('fab_items').update({ location: 'transit', dn_id: dn.id, updated_at: new Date().toISOString() }).in('id', items.map(i => i.id)); if (e2) return fail(e2);
    await logEvent({ pcode: pno }, 'order:installation:dn', dn.dn_no + ' — ' + items.length + ' pcs'); m.close(); toast(L('اتعمل الإشعار ', 'Delivery note ') + dn.dn_no);
    await printDN(dn, items); refreshInbox(); after();
  };
}
async function printDN(dn, items) {
  if (!items) items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('dn_id', dn.id).order('mark').order('piece_no'));
  const g = {}; items.forEach(i => { const k = i.mark; const x = g[k] = g[k] || { mark: i.mark, profile: i.profile, name: i.description, qty: 0, w: 0 }; x.qty++; x.w += nz(i.weight_kg); });
  const rows = Object.values(g), e = v => esc(v ?? '');
  const d = new Date(dn.dn_date || Date.now());
  $('#print-area').innerHTML = `<div class="quote dn">
    <div class="qh"><img src="logo.png"><div class="co"><b>RAFCO Factory Company For Metal Industries</b><br>Dammam, Kingdom of Saudi Arabia</div></div>
    <h2 style="text-align:center;color:#14213d;margin:6px 0">DELIVERY NOTE — إشعار تسليم</h2>
    <table class="qt terms"><tbody><tr><td class="lbl">DATE التاريخ</td><td>${e(d.toDateString())}</td></tr><tr><td class="lbl">PROJECT NAME اسم المشروع</td><td>${e(dn.project_no)} — ${e(pname(dn.project_no))}</td></tr>
      <tr><td class="lbl">Project P.O رقم أمر الشراء</td><td>${e(dn.po_ref)}</td></tr><tr><td class="lbl">TO إلى</td><td>${e(dn.to_place)}</td></tr><tr><td class="lbl">SERIAL NUMBER الرقم المسلسل</td><td><b>${e(dn.dn_no)}</b></td></tr></tbody></table>
    <table class="qt"><thead><tr><th>#</th><th>Part Mark</th><th>Profile</th><th>NAME</th><th>UNIT</th><th>QTY</th><th>Weight (kg)</th><th>NOTES</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${e(r.mark)}</td><td>${e(r.profile)}</td><td>${e(r.name)}</td><td>PCS</td><td class="r">${fmt(r.qty)}</td><td class="r">${fmt(r.w, 1)}</td><td></td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="5" class="r">TOTAL</td><td class="r">${fmt(items.length)}</td><td class="r">${fmt(items.reduce((a, i) => a + nz(i.weight_kg), 0), 1)}</td><td></td></tr></tfoot></table>
    <div class="dn-sign"><div>Inventory Management</div><div>Production Management</div><div>QC Department</div><div>Received by</div><div>Received by at site</div></div>
    <table class="qt terms" style="width:50%;margin-inline-start:auto"><tbody><tr><td class="lbl">DRIVER NAME</td><td>${e(dn.driver_name)}</td></tr><tr><td class="lbl">IQAMA NO</td><td>${e(dn.driver_iqama)}</td></tr>
      <tr><td class="lbl">TRUCK NO</td><td>${e(dn.truck_no)}</td></tr><tr><td class="lbl">CONTACT NO</td><td>${e(dn.driver_phone)}</td></tr></tbody></table></div>`;
  document.body.classList.add('printing-quote');
  try { const r = await window.desktop.pdf(`${dn.project_no} DELIVERY NOTE ${dn.dn_no}.pdf`); if (r) toast(L('تم حفظ PDF', 'PDF saved')); } finally { document.body.classList.remove('printing-quote'); }
}
const DN_ST = { issued: L('في الطريق — مستني الاستلام', 'In transit — awaiting receipt'), received: L('اتسلم في الموقع', 'Received at site') };
function dnTable(dns) {
  return dns.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الرقم', 'No.')}</th><th>${L('التاريخ', 'Date')}</th><th>${L('المشروع', 'Project')}</th><th>${L('السواق / التريلا', 'Driver / truck')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
    ${dns.map((d, i) => `<tr><td class="ltr"><b>${esc(d.dn_no)}</b></td><td class="num">${esc(d.dn_date)}</td><td class="ltr">${esc(d.project_no)}</td><td>${esc(d.driver_name || '')} — ${esc(d.truck_no || '')}</td>
      <td><span class="pill ${d.status === 'received' ? 'in' : 'ret'}">${esc(DN_ST[d.status])}</span></td><td style="white-space:nowrap"><button class="btn ghost sm" data-dnp="${i}">🖨 PDF</button>
      <button class="btn ghost sm" data-dns="${i}">${d.signed_path ? L('الموقّع ✔', 'Signed ✔') : L('رفع النسخة الموقّعة', 'Attach signed copy')}</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="muted">${L('لا يوجد', 'None')}</div>`;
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
async function pageInstWork() {
  const dns = (await fetchAll(() => S.sb.from('delivery_notes').select('*').eq('status', 'issued').order('id'))).filter(Boolean);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('التركيب', 'Installation')}</h1></div>
    ${dns.length ? `<div class="card"><h3 class="sec" style="margin-top:0">📥 ${L('شحنات وصلتك — سجّل الاستلام', 'Shipments to receive')} (${dns.length})</h3>${dns.map((d, i) => `<div class="dn-in"><b class="ltr">${esc(d.dn_no)}</b> — ${esc(d.project_no)} ${esc(pname(d.project_no))} — ${esc(d.driver_name || '')} ${esc(d.truck_no || '')} <button class="btn green sm" data-rc="${i}">${L('استلام', 'Receive')}</button></div>`).join('')}</div>` : ''}
    <div id="iw"></div>`;
  $$('[data-rc]').forEach(b => b.onclick = () => receiveDN(dns[Number(b.dataset.rc)]));
  await pickProject($('#iw'), async () => { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no').eq('kind', 'assembly').eq('location', 'site'));
    return [...new Set(its.map(i => i.project_no))].map(c => ({ code: c, name: pname(c) })); }, instProject, S._pick);
}
async function receiveDN(d) {
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('dn_id', d.id).order('mark').order('piece_no'));
  const m = modal({ wide: true, title: `${L('استلام', 'Receive')} ${d.dn_no} — ${d.project_no}`, body: `<p class="muted">${L('علّم على كل قطعة: وصلت ✔ أو ناقصة ✖', 'Mark each piece: received ✔ or missing ✖')}</p>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الوزن', 'Weight')}</th><th>${L('وصل', 'Received')}</th></tr></thead><tbody>
    ${items.map(i => `<tr><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.weight_kg, 1)}</td><td><label class="chk"><input type="checkbox" data-rv="${i.id}" checked> ✔</label></td></tr>`).join('')}</tbody></table></div>`,
    foot: `<button class="btn green" id="rv-ok">${L('تأكيد الاستلام', 'Confirm receipt')}</button>` });
  $('#rv-ok', m.el).onclick = async () => {
    const ok = $$('[data-rv]', m.el).filter(c => c.checked).map(c => Number(c.dataset.rv)), miss = $$('[data-rv]', m.el).filter(c => !c.checked).map(c => Number(c.dataset.rv));
    if (ok.length) { const { error } = await S.sb.from('fab_items').update({ location: 'site', received: 'yes', updated_at: new Date().toISOString() }).in('id', ok); if (error) return fail(error); }
    if (miss.length) { const { error } = await S.sb.from('fab_items').update({ received: 'missing', updated_at: new Date().toISOString() }).in('id', miss); if (error) return fail(error); }
    await S.sb.from('delivery_notes').update({ status: 'received' }).eq('id', d.id);
    const { data: o } = await S.sb.from('project_orders').select('*').eq('project_no', d.project_no).eq('stage', 'installation').eq('status', 'issued').limit(1).maybeSingle();
    if (o) await S.sb.from('project_orders').update({ status: 'started', started_at: new Date().toISOString() }).eq('id', o.id);
    await logEvent({ pcode: d.project_no }, 'order:installation:received', `${d.dn_no}: ${ok.length} ✔${miss.length ? ' / ' + miss.length + ' missing' : ''}`);
    m.close(); toast(L('تم الاستلام', 'Received')); refreshInbox(); go(S.page);
  };
}
async function instProject(pno, el) {
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'assembly').order('mark').order('piece_no'));
  const site = items.filter(i => i.location === 'site'), t = instProgress(items);
  const can2 = ['installation', 'admin', 'dept_head'].includes(ME().role);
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
  const ed = ['procurement', 'admin', 'storekeeper'].includes(ME().role);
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
      <div class="field"><label>${L('ملف الفاتورة', 'Invoice file')} ${p.invoice_path ? '<span class="link" id="pd-iv">✔ ' + L('فتح', 'open') + '</span>' : ''}</label><input type="file" id="pd-if"></div>
      <div class="field"><label>${L('إشعار التسليم من المورد', 'Supplier delivery note')} ${p.dn_path ? '<span class="link" id="pd-dv">✔ ' + L('فتح', 'open') + '</span>' : ''}</label><input type="file" id="pd-df"></div></div>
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
    const jobs = await q(() => fetchAll(() => S.sb.from('eng_jobs').select('id,project_no,stage,status,assignee,rev,client_code,phase').in('status', ['unassigned', 'assigned', 'returned', 'review', 'released', 'sent'])));
    for (const j of jobs) {
      const T = L(STAGES[j.stage].ar, STAGES[j.stage].en) + ' P' + (j.phase || 1) + ' Rev' + revS(j.rev);
      if (j.status === 'unassigned' && isHead(j.stage)) out.items.push(['eng', j.project_no, T + ' — ' + L('محتاج توزيع على مهندس', 'needs assigning'), 'job', j.stage]);
      if (j.status === 'review' && isHead(j.stage)) out.items.push(['eng', j.project_no, T + ' — Issued for Review', 'job', j.stage]);
      if (['assigned', 'returned'].includes(j.status) && j.assignee === S.user.id) out.items.push(['eng', j.project_no, T + ' — ' + (j.status === 'assigned' ? L('اتوزع عليك — استلمه', 'assigned to you — accept') : L('راجع لك بكومنتات', 'returned to you')), 'job', j.stage]);
      if (['released'].includes(j.status) && can.pm()) out.items.push(['pm', j.project_no, T + ' — Released: ' + L('ابعته للعميل', 'send to the client'), 'project']);
    }
    const os = await q(() => fetchAll(() => S.sb.from('project_orders').select('project_no,stage,status').eq('status', 'issued').in('stage', ['fabrication', 'installation'])));
    os.forEach(o => { if (isHead(o.stage) || ME().role === o.stage) out.items.push([o.stage === 'fabrication' ? 'fab' : 'inst', o.project_no, L('أمر ', 'Order: ') + L(STAGES[o.stage].ar, STAGES[o.stage].en), 'stage', o.stage]); });
    if (['installation', 'admin', 'dept_head'].includes(ME().role)) (await q(() => fetchAll(() => S.sb.from('delivery_notes').select('dn_no,project_no').eq('status', 'issued')))).forEach(d => out.items.push(['inst', d.project_no, L('شحنة في الطريق ', 'Shipment ') + d.dn_no + ' — ' + L('سجّل الاستلام', 'record receipt'), 'stage', 'installation']));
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
