/* RAFCO ERP — round 23 (2.24.0): notices that people see, supplier-invoice file & two-step approval,
   payables filters, KPI cards as filters, delivery-note dialog fixes, small fixes from Eng. Amro's 12-12 notes.
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ======================================================================
//  N15. a popup for every NEW notice (not only chat mentions) — ✕ hides the popup, the notice stays in the list
//       until it is closed there (✕) or done. Realtime on any notice + the 60 s inbox refresh as a safety net.
// ======================================================================
const NPOP = { seen: null, busy: false };
const npSeen = () => { if (!NPOP.seen) { try { NPOP.seen = new Set(JSON.parse(localStorage.getItem('np_seen_' + (S.user?.id || '')) || '[]')); } catch (e) { NPOP.seen = new Set(); } } return NPOP.seen; };
const npSave = () => { try { localStorage.setItem('np_seen_' + (S.user?.id || ''), JSON.stringify([...npSeen()].slice(-500))); } catch (e) { /* */ } };
async function noticePopups() {
  if (!S.user?.id || NPOP.busy || document.hidden) return; NPOP.busy = true;
  try {
    const since = new Date(Date.now() - 3 * 864e5).toISOString();
    const { data } = await S.sb.from('notices').select('*').eq('done', false).in('target', myTargets()).gte('created_at', since).order('id', { ascending: false }).limit(30);
    const seen = npSeen(), first = !localStorage.getItem('np_seen_' + S.user.id);
    const fresh = (data || []).filter(n => n.kind !== 'chat_m' && !seen.has(n.id));
    if (first) { fresh.forEach(n => seen.add(n.id)); npSave(); return; }   // first run on this computer: no flood of old notices
    if (!fresh.length) return;
    let wrap = $('.npop-wrap'); if (!wrap) { wrap = document.createElement('div'); wrap.className = 'npop-wrap'; document.body.appendChild(wrap); }
    fresh.slice(0, 3).reverse().forEach(n => {
      seen.add(n.id); if (wrap.querySelector(`[data-np="${n.id}"]`)) return;
      const el = document.createElement('div'); el.className = 'npop'; el.dataset.np = n.id;
      el.innerHTML = `<div class="np-h"><span>🔔 ${L('جديد', 'New')}${n.project_no ? ` — <span class="ltr">${esc(n.project_no)}</span>` : ''}</span><button title="${L('اقفل', 'Close')}">✕</button></div>
        <div>${esc(n.msg)}</div><div class="muted" style="font-size:11.5px">${esc(n.created_by_name || '')} · ${esc(dtShort(n.created_at))}</div>
        <div class="np-f"><button class="btn sm green">${L('افتح', 'Open')}</button></div>`;
      $('.np-h button', el).onclick = () => el.remove();
      $('.np-f .btn', el).onclick = () => { el.remove(); openByCode([noticeMod(n), n.project_no || '—', n.msg, 'notice', n.id]); };
      wrap.prepend(el); setTimeout(() => el.remove(), 120000);
    });
    if (fresh.length > 3) { const more = document.createElement('div'); more.className = 'npop'; more.innerHTML = `<div class="np-h"><span>+ ${fresh.length - 3} ${L('تنبيه جديد تاني', 'more new notices')}</span><button>✕</button></div><div class="np-f"><button class="btn sm ghost">${L('صندوق الوارد', 'Inbox')}</button></div>`;
      $('.np-h button', more).onclick = () => more.remove(); $('.np-f .btn', more).onclick = () => { more.remove(); go('inbox'); }; wrap.appendChild(more); fresh.forEach(n => seen.add(n.id)); }
    npSave(); try { navigator.vibrate?.(150); } catch (e) { /* */ }
  } catch (e) { console.warn('notice popups', e); } finally { NPOP.busy = false; }
}
{ const base = startInbox; startInbox = function () { base(); NPOP.seen = null; clearInterval(S._npT); S._npT = setInterval(() => noticePopups(), 45000); setTimeout(() => noticePopups(), 4000);
    try { S._npCh?.unsubscribe(); S._npCh = S.sb.channel('npop-' + S.user.id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notices' }, () => setTimeout(() => noticePopups(), 700)).subscribe(); } catch (e) { console.warn(e); } }; }

// ======================================================================
//  N13. delivery-note approval: one dialog at a time (the notice + the page row opened it twice, so after
//       approving the copy underneath stayed on screen), buttons locked while saving, a clear message after
// ======================================================================
{ const base = openDnApprove; openDnApprove = async function (id, after) {
    if (S._dnBusy === id) return; S._dnBusy = id;
    try { $$('.modal-bg[data-dnm]').forEach(x => x.remove()); await base(id, after);
      const bg = $$('.modal-bg').pop(); if (!bg) return; bg.dataset.dnm = id;
      $$('[data-ok], #dna-rej, #dna-re', bg).forEach(b => b.addEventListener('click', () => {
        const lock = () => $$('[data-ok], #dna-rej, #dna-re', bg).forEach(x => { x.disabled = true; });
        if (b.id === 'dna-rej') return;   // the reason box comes first
        setTimeout(lock, 50);
        const t0 = Date.now(), iv = setInterval(() => { if (!bg.isConnected) { clearInterval(iv); $$('.modal-bg[data-dnm]').forEach(x => x.remove()); }
          else if (Date.now() - t0 > 20000) { clearInterval(iv); $$('[data-ok], #dna-rej, #dna-re', bg).forEach(x => { x.disabled = false; }); } }, 300); }, true));
    } finally { setTimeout(() => { if (S._dnBusy === id) S._dnBusy = null; }, 800); } }; }

// ======================================================================
//  N4. a PO opened from the Stores module shows only what the store needs (receipt, delivery note, GRN) —
//      no payment request / payment alert / e-mail to the supplier / supplier invoice buttons there
// ======================================================================
{ const base = openPo; openPo = async function (id) { await base(id);
    if (PAGES[S.page]?.g !== 'store') return;
    ['#po-prq', '#po-sal', '#po-mail', '#pw-inv', '#pi-add', '#pt-ed'].forEach(s => $(s)?.remove()); }; }

// ======================================================================
//  N2. the department head can REJECT a job instead of assigning it — with the reasons. It goes back to the
//      project manager (notice + project log); the PM fixes what is missing and sends it again.
// ======================================================================
Object.assign(JOB_ST, { rejected: L('مرفوضة من رئيس القسم — راجعت لمدير المشروع', 'Rejected by the head — back to the PM') });
Object.assign(JOB_CLS, { rejected: 'out' });
{ const base = assignJob; assignJob = function (j, stage) { base(j, stage);
    const bg = $$('.modal-bg').pop(); if (!bg || !$('#aj-ok', bg) || !isHead(stage) || !['unassigned', 'assigned'].includes(j.status)) return;
    $('#aj-ok', bg).insertAdjacentHTML('afterend', `<button class="btn red" id="aj-rej">⛔ ${L('رفض الشغلانة', 'Reject the job')}</button>`);
    $('#aj-rej', bg).onclick = async () => {
      const why = await prompt2(L('سبب الرفض (هيوصل لمدير المشروع) — مثلاً: ملفات العميل ناقصة، المعماري مش واضح، الأحمال مش موجودة', 'Reason (goes to the PM) — e.g. client files missing, unclear architecture, no loads'), '');
      if (!why || !why.trim()) return toast(L('لازم تكتب سبب الرفض', 'The reason is required'), true);
      const { error } = await S.sb.from('eng_jobs').update({ status: 'rejected', review_comments: `⛔ ${L('رفض', 'Rejected')} (${myName()}): ${why.trim()}`, assignee: null, assignee_name: null }).eq('id', j.id);
      if (error) return fail(error);
      await notify(['pm', 'dept:pm'], `⛔ ${j.project_no}: ${L(STAGES[stage].ar, STAGES[stage].en)} P${j.phase || 1} Rev${revS(j.rev)} — ${L('رئيس القسم رفض الشغلانة', 'the head rejected the job')}: ${why.trim()}`, { project_no: j.project_no, kind: 'pm' });
      await logEvent({ pcode: j.project_no }, 'order:' + stage + ':rejected', `${myName()}: ${why.trim()}`).catch(() => {});
      bg.remove(); toast(L('اترفضت ورجعت لمدير المشروع', 'Rejected — back to the PM')); refreshInbox(); go(S.page); }; }; }
// the PM sees the rejection with its reason and sends the job again after fixing what was missing
{ const base = pmJobs; pmJobs = function (el, p, stage, jobs, after) { base(el, p, stage, jobs, after);
    if (!can.pm()) return;
    const sorted = jobs.slice().sort((a, b) => (a.phase || 1) - (b.phase || 1) || b.id - a.id);
    $$('[data-jf]', el).forEach(b => { const j = sorted[Number(b.dataset.jf)]; if (!j || j.status !== 'rejected') return;
      b.insertAdjacentHTML('afterend', ` <button class="btn green sm" data-jre="${j.id}">↻ ${L('اتعدلت — ابعتها تاني لرئيس القسم', 'Fixed — send to the head again')}</button>`); });
    $$('[data-jre]', el).forEach(b => b.onclick = async () => { const j = sorted.find(x => String(x.id) === b.dataset.jre);
      const note = await prompt2(L('إيه اللي اتعدل؟ (هيوصل لرئيس القسم)', 'What was fixed? (goes to the head)'), ''); if (note == null) return;
      const { error } = await S.sb.from('eng_jobs').update({ status: 'unassigned', notes: [j.notes, note && `↻ ${note}`].filter(Boolean).join('\n') || null }).eq('id', j.id); if (error) return fail(error);
      await notify(['dept:' + stage], `↻ ${p.project_no}: ${L(STAGES[stage].ar, STAGES[stage].en)} P${j.phase || 1} Rev${revS(j.rev)} — ${L('مدير المشروع عدّل وبعتها تاني', 'the PM fixed it and sent it again')}${note ? ': ' + note : ''}`, { project_no: p.project_no, kind: stage === 'detailing' ? 'eng' : 'eng' });
      await logEvent({ pcode: p.project_no }, 'order:' + stage + ':resent', note || '').catch(() => {});
      toast(L('اتبعتت تاني ✔', 'Sent again ✔')); after ? after() : go(S.page); }); }; }

// ======================================================================
//  N3. Drive: (a) every project / RFQ code gets its Drive folder with all department folders (server every 15 min,
//      and right after login); (b) the old files that were on the server before the Drive was linked are copied to their
//      Drive folders (Settings, CEO) — the list shows the Drive copy only; (c) project files filtered by department
// ======================================================================
{ const base = listFiles; listFiles = async function (pcode) { const fs = await base(pcode);
    const mg = await fetchAll(() => S.sb.from('project_files').select('migrated_from').eq('pcode', pcode).not('migrated_from', 'is', null)).catch(() => []);
    if (!mg.length) return fs; const gone = new Set(mg.map(x => x.migrated_from)); return fs.filter(f => f.drive || !gone.has(f.path)); }; }
async function driveEnsureProjects(force) {
  if (!S.driveOn || ME().role === 'viewer') return; const k = 'drv_ens_' + (S.user?.id || ''), last = Number(localStorage.getItem(k) || 0);
  if (!force && Date.now() - last < 10 * 60000) return; try { localStorage.setItem(k, String(Date.now())); } catch (e) { /* */ }
  try { const r = await fnFetch('a=ensure_projects', { method: 'POST' }); return await r.json(); } catch (e) { console.warn('drive folders', e); }
}
{ const base = startInbox; startInbox = function () { base(); setTimeout(() => driveEnsureProjects(), 20000); }; }
// a new RFQ / project → its Drive folders a minute later (the server job also catches it within 15 min)
{ const base = refreshInbox; refreshInbox = async function (first) { const r = await base(first); if (!first) driveEnsureProjects(); return r; }; }
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return;
    const card = $$('#page .card').find(c => c.textContent.includes('جوجل درايف') || c.textContent.includes('Google Drive')); if (!card) return;
    card.insertAdjacentHTML('beforeend', `<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn ghost" id="st-dmk">📁 ${L('اعمل فولدرات كل المشاريع على الدرايف دلوقتي', 'Create all project folders on the Drive now')}</button>
      <button class="btn ghost" id="st-dmv">⇪ ${L('انقل الملفات القديمة اللي على السيرفر للدرايف', 'Copy the old server files to the Drive')}</button></div><div id="st-dlog" class="muted" style="margin-top:6px"></div>`);
    const log = t => { $('#st-dlog').textContent = t; };
    $('#st-dmk').onclick = async () => { const b = $('#st-dmk'); b.disabled = true; let n = 0;
      try { for (let i = 0; i < 60; i++) { const r = await fnFetch('a=ensure_projects', { method: 'POST' }); const j = await r.json(); if (j.error) throw new Error(j.error);
          n += (j.created || []).length; log(`${L('اتعمل', 'Created')} ${n} — ${L('فاضل', 'left')} ${j.left ?? 0}`); if (!j.left) break; }
        toast(L('فولدرات المشاريع جاهزة على الدرايف ✔', 'Project folders are ready on the Drive ✔')); } catch (e) { fail(e); } b.disabled = false; };
    $('#st-dmv').onclick = async () => { if (!(await confirmBox(L('هتتنسخ الملفات اللي اترفعت على السيرفر قبل ربط الدرايف لفولدراتها على الدرايف. النسخة اللي على السيرفر هتفضل زي ما هي احتياطي. تكمل؟', 'Files uploaded to the server before the Drive was linked are copied to their Drive folders. The server copy stays as a backup. Continue?')))) return;
      const b = $('#st-dmv'); b.disabled = true; let n = 0; const bad = [];
      try { for (let i = 0; i < 40; i++) { const r = await fnFetch('a=migrate_old', { method: 'POST' }); const j = await r.json(); if (j.error) throw new Error(j.error);
          n += (j.moved || []).length; bad.push(...(j.failed || [])); log(`${L('اتنقل', 'Copied')} ${n} — ${L('فاضل', 'left')} ${j.left ?? 0}${bad.length ? ' — ' + L('ما اتنقلش', 'failed') + ' ' + bad.length : ''}`);
          if (!j.left || (!(j.moved || []).length && (j.failed || []).length)) break; }
        if (bad.length) modal({ title: L('ملفات ما اتنقلتش', 'Files not copied'), body: `<ul class="ltr">${bad.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` }); else toast(L('اتنقلت كلها ✔', 'All copied ✔')); } catch (e) { fail(e); } b.disabled = false; }; }; }
// project files: a chip per department (Estimation, Design, Detailing, …) to show only that folder
{ const base = filesPanel; filesPanel = async function (el, pcode, o = {}) { const fs = await base(el, pcode, o); if (!fs || !fs.length) return fs;
    const cnt = {}; fs.forEach(f => { cnt[f.folder] = (cnt[f.folder] || 0) + 1; }); const keys = Object.keys(cnt); if (keys.length < 2) return fs;
    const tw = $('.tbl-wrap', el); if (!tw) return fs;
    tw.insertAdjacentHTML('beforebegin', `<div class="chips fp-chips" style="margin:6px 0">${[['', L('الكل', 'All'), fs.length], ...keys.map(k => [k, FOLDER_AR[k] || k, cnt[k]])].map(([k, t, n]) => `<button class="chip ${k ? '' : 'on'}" data-fpk="${esc(k)}">${esc(t)} <span class="muted">${n}</span></button>`).join('')}</div>`);
    const rows = $$('tbody tr', tw);
    $$('[data-fpk]', el).forEach(c => c.onclick = () => { $$('[data-fpk]', el).forEach(x => x.classList.toggle('on', x === c)); const k = c.dataset.fpk; el._fpShow?.(k);
      rows.forEach(tr => { const i = Number($('[data-dl]', tr)?.dataset.dl); tr.style.display = !k || fs[i]?.folder === k ? '' : 'none'; }); });
    return fs; }; }
Object.assign(FOLDER_AR, { design: L('التصميم', 'Design'), detailing: L('الديتيلنج', 'Detailing'), qa: L('الجودة', 'QA/QC'), procurement: L('المشتريات', 'Procurement'), fabrication: L('التصنيع', 'Fabrication'),
  installation: L('التركيب', 'Installation'), delivery: L('الشحن', 'Delivery'), accounts: L('الحسابات', 'Accounts') });

// ======================================================================
//  N5–N9, N11. supplier invoices: one invoice system, a GRN for every receipt, ONE "payable file" screen with everything
//  needed to approve (invoice PDF inside, PO + approvals, receipts / GRN / supplier DN, three-way match, payments),
//  two-step approval (accountant review → head of accounts final approval → posted), notices at each step.
// ======================================================================
NOTICE_MOD.vinv = 'acc';
NOTICE_OPEN.vinv = async n => { if (S.page !== 'acc_vendors') await go('acc_vendors'); return payableFile(Number(n.ref)); };
const canInvReview = () => isCEO() || hasR(['accountant']) || isHead('accounts');
const canInvFinal = () => isCEO() || headOf('accounts');
const PI2 = { pending: [L('مستنية مراجعة المحاسب', 'Waiting for the accountant review'), 'ret'], reviewed: [L('اتراجعت — مستنية اعتماد رئيس الحسابات', 'Reviewed — waiting for the head of accounts'), 'ret'],
  approved: [L('معتمدة نهائي — اتسجلت', 'Final approval — posted'), 'in'], rejected: [L('مرفوضة', 'Rejected'), 'out'] };
Object.assign(PI_ST, { reviewed: PI2.reviewed });

// a document shown INSIDE the screen: PDF pages (pdf.js, same files as OCR) or an image; anything else → download link
async function docPreview(el, path, { maxPages = 3 } = {}) {
  if (!el || !path) return; el.innerHTML = `<div class="muted">⏳ ${L('بيفتح الملف…', 'Opening the file…')}</div>`;
  try {
    const { blob, name } = await getBlob(path), type = mimeOf(name, blob.type);
    if (/pdf/.test(type)) {
      await loadScript('ocr/pdf.min.js'); const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = 'ocr/pdf.worker.min.js';
      const pdf = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise; el.innerHTML = '';
      const w = Math.max(320, (el.clientWidth || 640) - 8);
      for (let i = 1; i <= Math.min(pdf.numPages, maxPages); i++) { const pg = await pdf.getPage(i), vp0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: Math.min(2, w / vp0.width) * (window.devicePixelRatio > 1 ? 1.5 : 1) });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = '100%'; c.className = 'doc-pg'; el.appendChild(c); await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; }
      if (pdf.numPages > maxPages) el.insertAdjacentHTML('beforeend', `<div class="muted">+ ${pdf.numPages - maxPages} ${L('صفحة تانية — نزّل الملف', 'more pages — download the file')}</div>`);
    } else if (/^image\//.test(type)) { const url = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
      el.innerHTML = `<img src="${url}" alt="" style="width:100%;border-radius:6px">`; }
    else el.innerHTML = `<div class="muted">${esc(name)} — ${L('مش PDF ولا صورة', 'not a PDF or image')}</div>`;
    el.insertAdjacentHTML('beforeend', `<div style="margin-top:4px"><span class="link" data-dpdl>⬇ ${L('تحميل', 'Download')} ${esc(name)}</span>${drvA(path)}</div>`);
    $('[data-dpdl]', el).onclick = () => downloadPath(path, name);
  } catch (e) { el.innerHTML = `<div class="msg err">${L('الملف ما فتحش', 'The file did not open')}: ${esc(e.message || e)}</div>`; }
}

// GRN — goods receipt note for one receipt (store or site) on the RAFCO letterhead
async function printGRN(r, p) {
  if (!p) { const { data } = await S.sb.from('v_pos').select('*').eq('id', r.po_id).single(); p = data || {}; }
  const pl = await fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', r.po_id).order('sort')).catch(() => []);
  const e = v => esc(v ?? ''), ln = r.lines || [];
  await printPages(`<h2 class="doc-t">GOODS RECEIPT NOTE — إذن استلام</h2>
    <table class="qt terms pg-keep"><tbody><tr><td class="lbl">GRN No. رقم الإذن</td><td><b>${e(r.grn_no || '#' + r.id)}</b></td><td class="lbl">DATE التاريخ</td><td>${e(r.rcv_date || String(r.created_at).slice(0, 10))}</td></tr>
      <tr><td class="lbl">P.O No. أمر الشراء</td><td>${e(p.po_no)}</td><td class="lbl">SUPPLIER المورد</td><td>${e(p.supplier_name)}</td></tr>
      <tr><td class="lbl">PROJECT المشروع</td><td>${e(p.project_no)} — ${e(pname(p.project_no))}</td><td class="lbl">SUPPLIER DN إشعار المورد</td><td>${e(r.dn_no)}</td></tr>
      <tr><td class="lbl">RECEIVED AT مكان الاستلام</td><td>${r.site ? 'SITE — الموقع' : 'RAFCO STORE — المخزن'}</td><td class="lbl">STATUS</td><td>${r.full ? 'FULL — استلام كامل' : 'PARTIAL — استلام جزئي'}</td></tr></tbody></table>
    <table class="qt"><thead><tr><th>#</th><th>CODE</th><th>DESCRIPTION</th><th>UNIT</th><th>ORDERED</th><th>RECEIVED</th><th>HEAT No.</th></tr></thead><tbody>
      ${ln.map((x, i) => { const l = pl.find(y => y.id === x.id) || {}; return `<tr><td>${i + 1}</td><td>${e(x.code || l.code)}</td><td>${e(x.descr || l.descr)}</td><td>${e(x.unit || l.unit)}</td><td class="r">${fmt(l.qty)}</td><td class="r"><b>${fmt(x.qty)}</b></td><td>${e(x.heat)}</td></tr>`; }).join('')}</tbody></table>
    ${r.mtc_path ? `<p>📜 Mill test certificate (MTC) attached in the ERP — شهادة المطحنة مرفقة على البرنامج</p>` : ''}
    <div class="dn-sign"><div>Received by — المستلم<br><b>${e(r.by_name)}</b></div><div>Store keeper — أمين المخزن</div><div>QC — الجودة</div></div>`, `${p.project_no || 'PO'} GRN ${r.grn_no || r.id} ${p.po_no}.pdf`);
}

async function postVendorInvoice(p, v, lines, note) {
  await accLoad(); await reloadSuppliers();
  const sup = (S.suppliers || []).find(s => s.id === p.supplier_id) || {}, vat = nz(p.vat_pct ?? 15), T = p.pay_terms || [], t = v.term_idx != null ? T[v.term_idx] : null;
  let pt = ACC.partners.find(x => x.supplier_id === p.supplier_id) || ACC.partners.find(x => x.name.toLowerCase() === String(p.supplier_name || '').toLowerCase());
  if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: p.supplier_name || 'Supplier', kind: 'vendor', supplier_id: p.supplier_id, vat_no: sup.vat_no || null }).select().single(); if (error) throw error; ACC.partners.push(data); pt = data; }
  const acc = (accBy('501000') || {}).id, r2 = x => Math.round(x * 100) / 100;
  const D = { move_type: 'in_invoice', partner_id: pt.id, project_no: p.project_no || null, ref: `${p.po_no} / ${v.inv_no}`, move_date: v.inv_date || today(),
    lines: [{ label: `${p.po_no}${t ? ' — ' + fmt(t.pct, 2) + '% ' + (t.text || '') : ''}`, account_id: acc, qty: 1, price: Math.round(nz(v.amount) / (1 + vat / 100) * 1e6) / 1e6, tax: vat }] };
  const u = r2(D.lines[0].price), tx = r2(nz(v.amount) - u);
  const due = new Date(D.move_date); due.setDate(due.getDate() + nz(p.due_days)); D.due_date = due.toYMD();
  D.amount_tax = tx;   // the tax left after the net, so the payable is exactly the supplier's figure
  const jl = journalLines(D, false);
  const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'in_invoice' });
  const mv = await accPost({ name: nm, move_type: 'in_invoice', journal_id: ACC.jrn.find(j => j.type === 'purchase')?.id || null, move_date: D.move_date, due_date: D.due_date, partner_id: pt.id,
    project_no: D.project_no, ref: D.ref, lines: D.lines, amount_untaxed: u, amount_tax: tx, amount_total: r2(u + tx), attachment: v.path || null, po_id: p.id, state: 'posted' }, jl.map(l => ({ ...l, line_date: D.move_date })));
  await S.sb.from('po_invoices').update({ status: 'approved', move_id: mv.id, approved_by_name: myName(), approved_at: nowIso(), note: note || v.note || null }).eq('id', v.id);
  await S.sb.from('purchase_orders').update({ invoice_move_id: mv.id }).eq('id', p.id); await poInvSync(p.id);
  return { nm, due: D.due_date };
}

// the payable file: everything about one supplier invoice / PO in one screen
async function payableFile(poId, invId) {
  const [{ data: p }, lines, invs, rcs, mt] = await Promise.all([S.sb.from('v_pos').select('*').eq('id', poId).single(), fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', poId).order('sort')).catch(() => []),
    fetchAll(() => S.sb.from('po_invoices').select('*').eq('po_id', poId).order('id')).catch(() => []), fetchAll(() => S.sb.from('po_receipts').select('*').eq('po_id', poId).order('id')).catch(() => []),
    S.sb.rpc('po_match', { p_po: poId }).then(r => (r.data || [])[0] || {}).catch(() => ({}))]);
  if (!p) return toast(L('أمر الشراء مش موجود', 'PO not found'), true);
  const v = invs.find(x => x.id === invId) || invs.find(x => x.status === 'pending') || invs.find(x => x.status === 'reviewed') || invs[invs.length - 1] || null;
  const mvIds = invs.map(x => x.move_id).filter(Boolean);
  const [mvs, psl] = await Promise.all([mvIds.length ? fetchAll(() => S.sb.from('acc_moves').select('id,name,amount_total,amount_residual,due_date,state').in('id', mvIds)).catch(() => []) : [],
    fetchAll(() => S.sb.from('payment_sheet_lines').select('*').eq('po_id', poId)).catch(() => [])]);
  const shIds = [...new Set(psl.map(x => x.sheet_id))], shs = shIds.length ? await fetchAll(() => S.sb.from('payment_sheets').select('id,ps_no,status,sheet_date,decided_by_name,decided_at').in('id', shIds)).catch(() => []) : [];
  const ord = nz(mt.ordered ?? p.total), rec = nz(mt.received), inv = nz(mt.invoiced), pen = nz(mt.pending), T = p.pay_terms || [];
  const st = (ok, who, at, wait = L('لسه', 'not yet')) => ok ? `✔ <b>${esc(who || '')}</b> <span class="muted num">${esc(dtL(at))}</span>` : `<span class="muted">⏳ ${wait}</span>`;
  const diff = (a, b) => Math.abs(a - b) > 1;
  const m = modal({ wide: true, title: `🧾 ${p.supplier_name || ''} — ${p.po_no}${v ? ' — ' + L('فاتورة', 'Invoice') + ' ' + v.inv_no : ''}`, body: `
    <div class="kpis">${v ? `<div class="kpi"><div class="v num">${money(v.amount)}</div><div class="l">${L('الفاتورة دي شامل الضريبة', 'This invoice incl. VAT')}</div></div>` : ''}
      <div class="kpi"><div class="v num">${money(ord)}</div><div class="l">${L('أمر الشراء', 'Purchase order')}</div></div>
      <div class="kpi"><div class="v num ${rec && v && nz(v.amount) + inv > rec * 1.01 + 1 ? 'neg' : ''}">${money(rec)}</div><div class="l">${L('قيمة اللي اتستلم فعلاً', 'Value actually received')}</div></div>
      <div class="kpi"><div class="v num">${money(inv)}</div><div class="l">${L('فواتير اتعتمدت قبل كده', 'Approved before')}${pen ? ` — ${L('مستني', 'waiting')} ${money(pen)}` : ''}</div></div></div>
    ${v && (diff(nz(v.amount) + inv, ord) && nz(v.amount) + inv > ord) ? `<div class="msg err">⚠ ${L('الفواتير أكبر من أمر الشراء', 'Invoices exceed the PO')}: ${money(nz(v.amount) + inv)} > ${money(ord)}</div>` : ''}
    ${v && rec && nz(v.amount) + inv > rec * 1.01 + 1 ? `<div class="msg err">⚠ ${L('الفواتير أكبر من قيمة اللي اتستلم', 'Invoices exceed what was received')}: ${money(nz(v.amount) + inv)} > ${money(rec)}</div>` : ''}
    ${!rcs.length ? `<div class="msg err">⚠ ${L('مفيش استلام متسجل على أمر الشراء ده', 'No receipt recorded on this PO')}</div>` : ''}
    <div class="pf-cols">
      <div class="pf-l">
        <h3 class="sec">📄 ${L('أمر الشراء', 'Purchase order')} <span class="link" id="pf-po">${L('افتح PDF', 'Open PDF')}</span></h3>
        <table class="grid"><tbody>
          <tr><td>${L('أصدره', 'Issued by')}</td><td>${st(true, p.issued_by_name || '', p.created_at)}</td></tr>
          <tr><td>${L('اعتماد مدير المشتريات', 'Procurement manager')}</td><td>${st(!!p.appr1_at, p.appr1_by_name, p.appr1_at, p.appr1_at ? '' : L('مش مطلوب / لسه', 'not needed / not yet'))}</td></tr>
          <tr><td>${L('الاعتماد النهائي', 'Final approval')}</td><td>${st(!!(p.appr_at || p.approved_at), p.appr_by_name || '', p.appr_at || p.approved_at)}</td></tr>
          <tr><td>${L('شروط الدفع', 'Payment terms')}</td><td>${T.length ? T.map((t, i) => `${i + 1}. ${fmt(t.pct, 0)}% ${esc(t.text || '')}`).join(' — ') : esc(p.payment_terms || '')}${nz(p.due_days) ? ` — ${p.due_days} ${L('يوم', 'days')}` : ` — ${L('كاش — مستحق فوراً', 'cash — due immediately')}`}</td></tr></tbody></table>
        <div class="tbl-wrap" style="max-height:200px"><table class="grid"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('مطلوب', 'Ordered')}</th><th>${L('مستلم', 'Received')}</th><th>${L('سعر الوحدة', 'Unit price')}</th></tr></thead><tbody>
          ${lines.map(l => `<tr><td>${esc(l.descr || l.code || '')}</td><td class="num">${fmt(l.qty)}</td><td class="num ${nz(l.received) < nz(l.qty) - 1e-9 ? 'neg' : ''}">${fmt(l.received)}</td><td class="num">${money(l.unit_price)}</td></tr>`).join('')}</tbody></table></div>
        <h3 class="sec">📦 ${L('الاستلام', 'Receipts')} (${rcs.length})</h3>
        ${rcs.length ? `<table class="grid"><thead><tr><th>GRN</th><th>${L('التاريخ', 'Date')}</th><th>${L('مين استلم', 'Received by')}</th><th>${L('فين', 'Where')}</th><th>${L('إشعار المورد', 'Supplier DN')}</th><th></th></tr></thead><tbody>
          ${rcs.map((r, i) => `<tr><td class="ltr"><b>${esc(r.grn_no || '#' + r.id)}</b></td><td class="num">${esc(r.rcv_date || String(r.created_at).slice(0, 10))}</td><td>${esc(r.by_name || '')}</td><td>${r.site ? L('الموقع', 'Site') : L('المخزن', 'Store')}${r.full ? '' : ` <span class="pill ret">${L('جزئي', 'partial')}</span>`}</td>
            <td class="ltr">${esc(r.dn_no || '')}</td><td style="white-space:nowrap"><button class="btn ghost sm" data-grn="${i}">🖨 GRN</button>${r.dn_path || p.dn_path ? ` <button class="btn ghost sm" data-dnv="${i}">🚚 DN</button>` : ''}${r.mtc_path ? ` <button class="btn ghost sm" data-mtc="${i}">📜 MTC</button>${drvA(r.mtc_path)}` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
        <h3 class="sec">🧾 ${L('فواتير المورد', 'Supplier invoices')} (${invs.length})</h3>
        ${invs.length ? `<table class="grid"><thead><tr><th>${L('رقم', 'No.')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('رفعها', 'Uploaded')}</th><th>${L('مراجعة المحاسب', 'Accountant review')}</th><th>${L('الاعتماد النهائي', 'Final approval')}</th><th>${L('القيد', 'Entry')}</th></tr></thead><tbody>
          ${invs.map(x => { const mv = mvs.find(y => y.id === x.move_id); return `<tr class="${v && x.id === v.id ? 'sel' : ''}"><td class="ltr"><span class="link" data-inv="${x.id}"><b>${esc(x.inv_no)}</b></span> <span class="pill ${PI2[x.status]?.[1] || 'gray'}">${esc(PI2[x.status]?.[0] || x.status)}</span>${x.note ? `<div class="muted" style="font-size:11px">${esc(x.note)}</div>` : ''}</td><td class="num">${money(x.amount)}</td>
            <td>${esc(x.by_name || '')} <span class="muted num">${esc(String(x.created_at || '').slice(0, 10))}</span></td><td>${x.status === 'rejected' && !x.reviewed_at ? `<span class="neg">✖ ${esc(x.rejected_by_name || '')}</span>` : st(!!x.reviewed_at, x.reviewed_by_name, x.reviewed_at)}</td>
            <td>${x.status === 'rejected' && x.reviewed_at ? `<span class="neg">✖ ${esc(x.rejected_by_name || '')}</span>` : st(!!(x.approved_at || x.status === 'approved'), x.approved_by_name || (x.status === 'approved' ? L('(قبل الاعتماد على خطوتين)', '(before two-step)') : ''), x.approved_at)}</td>
            <td class="ltr">${mv ? `<b>${esc(mv.name)}</b> <span class="muted">${L('مستحق', 'due')} ${esc(mv.due_date || '')}${nz(mv.amount_residual) < nz(mv.amount_total) - 0.01 ? ' — ' + L('اتدفع', 'paid') + ' ' + money(nz(mv.amount_total) - nz(mv.amount_residual)) : ''}</span>` : ''}</td></tr>`; }).join('')}</tbody></table>` : `<div class="muted">${L('لسه مفيش فاتورة من المورد', 'No supplier invoice yet')}</div>`}
        ${psl.length ? `<h3 class="sec">💳 ${L('الدفع', 'Payments')}</h3><table class="grid"><thead><tr><th>${L('كشف الدفع', 'Payment sheet')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('القرار', 'Decision')}</th><th>${L('اتدفع', 'Paid')}</th></tr></thead><tbody>
          ${psl.map(x => { const sh = shs.find(y => y.id === x.sheet_id) || {}; return `<tr><td class="ltr">${esc(sh.ps_no || '')} <span class="muted">${esc(sh.sheet_date || '')}</span></td><td class="num">${money(x.approved_amount ?? x.amount)}</td><td>${esc(x.decision)}${sh.decided_by_name ? ' — ' + esc(sh.decided_by_name) : ''}</td><td>${x.paid_move_id ? '✔' : ''}</td></tr>`; }).join('')}</tbody></table>` : ''}
      </div>
      <div class="pf-r"><h3 class="sec">🧾 ${L('ملف الفاتورة', 'Invoice file')}</h3><div id="pf-iv" class="pf-doc">${v?.path ? '' : `<div class="muted">${L('مفيش ملف', 'No file')}</div>`}</div>
        <h3 class="sec">🚚 ${L('إشعار تسليم المورد', 'Supplier delivery note')}</h3><div id="pf-dn" class="pf-doc">${rcs.some(r => r.dn_path) || p.dn_path ? '' : `<div class="muted">${L('مفيش', 'None')}</div>`}</div></div></div>
    ${v && ['pending', 'reviewed'].includes(v.status) ? `<div class="field" style="margin-top:8px"><label>${L('ملاحظات (لو هترفض اكتب السبب)', 'Notes (reason if rejecting)')}</label><textarea id="pf-n" rows="2"></textarea></div>` : ''}`,
    foot: [v && v.status === 'pending' && canInvReview() ? `<button class="btn green" id="pf-rv">✔ ${L('تمت المراجعة — لرئيس الحسابات', 'Reviewed — to the head of accounts')}</button>` : '',
      v && v.status === 'reviewed' && canInvFinal() ? `<button class="btn green" id="pf-ok">✔ ${L('اعتماد نهائي — فاتورة مستحقة', 'Final approval — payable invoice')}</button>` : '',
      v && ['pending', 'reviewed'].includes(v.status) && (canInvReview() || canInvFinal()) ? `<button class="btn red" id="pf-x">✖ ${L('رفض — يرجع للمشتريات', 'Reject — back to procurement')}</button>` : ''].join('') });
  m.el.querySelector('.modal')?.classList.add('xwide');
  if (v?.path) docPreview($('#pf-iv', m.el), v.path);
  const dnp = (rcs.find(r => r.dn_path) || {}).dn_path || p.dn_path; if (dnp) docPreview($('#pf-dn', m.el), dnp, { maxPages: 1 });
  $('#pf-po', m.el).onclick = () => poPdf(p, lines);
  $$('[data-grn]', m.el).forEach(b => b.onclick = () => printGRN(rcs[Number(b.dataset.grn)], p));
  $$('[data-dnv]', m.el).forEach(b => b.onclick = () => docPreview($('#pf-dn', m.el), rcs[Number(b.dataset.dnv)].dn_path || p.dn_path, { maxPages: 1 }));
  $$('[data-mtc]', m.el).forEach(b => b.onclick = () => downloadPath(rcs[Number(b.dataset.mtc)].mtc_path));
  $$('[data-inv]', m.el).forEach(a => a.onclick = () => { m.close(); payableFile(poId, Number(a.dataset.inv)); });
  const note = () => ($('#pf-n', m.el)?.value || '').trim();
  const after = () => { m.close(); refreshInbox(); if (S.page && PAGES[S.page]?.g === 'acc') go(S.page); };
  if ($('#pf-rv', m.el)) $('#pf-rv', m.el).onclick = async () => { if (!(await poMatchCheck(p.id, v.amount))) return; const b = $('#pf-rv', m.el); b.disabled = true;
    try { const { error } = await S.sb.from('po_invoices').update({ status: 'reviewed', reviewed_by_name: myName(), reviewed_at: nowIso(), review_note: note() || null }).eq('id', v.id); if (error) throw error;
      await poInvSync(p.id);
      await notify(['dept:accounts', 'ceo'], `🧾 ${p.po_no} ${p.supplier_name || ''}: ${L('فاتورة', 'invoice')} ${v.inv_no} — ${money(v.amount)} — ${L('اتراجعت من', 'reviewed by')} ${myName()} — ${L('مستنية اعتمادك النهائي', 'waiting for your final approval')}`, { project_no: p.project_no, kind: 'vinv', ref: p.id });
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد اتراجعت', 'supplier invoice reviewed')} ${v.inv_no} (${myName()})`).catch(() => {});
      toast(L('اتبعتت لرئيس الحسابات للاعتماد النهائي ✔', 'Sent to the head of accounts for final approval ✔')); after(); } catch (e) { fail(e); b.disabled = false; } };
  if ($('#pf-ok', m.el)) $('#pf-ok', m.el).onclick = async () => { const b = $('#pf-ok', m.el); b.disabled = true;
    try { const r = await postVendorInvoice(p, v, lines, note());
      await notify(['accountant', 'procurement', 'dept:procurement'], `✔ ${p.po_no} ${p.supplier_name || ''}: ${L('فاتورة', 'invoice')} ${v.inv_no} ${L('اتعتمدت نهائي', 'finally approved')} → ${r.nm} — ${L('مستحقة', 'due')} ${r.due}`, { project_no: p.project_no, kind: 'vinv', ref: p.id });
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد اتعتمدت نهائي', 'supplier invoice finally approved')} ${v.inv_no} → ${r.nm} — ${L('مستحقة', 'due')} ${r.due}`).catch(() => {});
      toast(`✔ ${r.nm} — ${L('المورد ليه رصيد مستحق', 'the supplier now has a payable balance')}`); after(); } catch (e) { fail(e); b.disabled = false; } };
  if ($('#pf-x', m.el)) $('#pf-x', m.el).onclick = async () => { const n = note(); if (!n) return toast(L('اكتب سبب الرفض', 'Write the reason'), true);
    await S.sb.from('po_invoices').update({ status: 'rejected', note: n, rejected_by_name: myName(), rejected_at: nowIso() }).eq('id', v.id); await poInvSync(p.id);
    await notify(['procurement', 'dept:procurement'], `✖ ${p.po_no}: ${L('فاتورة المورد مرفوضة', 'supplier invoice rejected')} ${v.inv_no} — ${n}`, { project_no: p.project_no, kind: 'po', ref: p.id });
    await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد مرفوضة', 'supplier invoice rejected')} ${v.inv_no} — ${n}`).catch(() => {});
    toast(L('اترفضت ورجعت للمشتريات', 'Rejected — back to procurement')); after(); };
}
reviewVendorInvoice = (poId, invId) => payableFile(poId, invId);
// poInvSync: 'reviewed' still counts as waiting on the PO
poInvSync = async function (poId) { const iv = await fetchAll(() => S.sb.from('po_invoices').select('status').eq('po_id', poId)).catch(() => []);
  const st = iv.some(v => ['pending', 'reviewed'].includes(v.status)) ? 'pending' : iv.some(v => v.status === 'rejected') && !iv.some(v => v.status === 'approved') ? 'rejected' : iv.length ? 'approved' : 'none';
  await S.sb.from('purchase_orders').update({ invoice_status: st }).eq('id', poId); };

// accounts → vendor accounts: two lists — waiting for review / waiting for final approval
{ const base = pageAccounts; pageAccounts = async function (kind) { await base(kind); if (kind !== 'vendor') return;
    $('#vi-g2')?.closest('.card')?.remove(); $('#vi-g')?.closest('.card')?.remove();
    const pend = await fetchAll(() => S.sb.from('po_invoices').select('*').in('status', ['pending', 'reviewed']).order('id')).catch(() => []); if (!pend.length) return;
    const pos = await fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,supplier_name,total').in('id', [...new Set(pend.map(v => v.po_id))])).catch(() => []);
    const rows = pend.map(v => ({ ...v, ...(pos.find(p => p.id === v.po_id) || {}), id: v.id, st: v.status }));
    const mineFirst = canInvFinal() && !hasR(['accountant']) ? 'reviewed' : 'pending';
    $('#page .page-head')?.insertAdjacentHTML('afterend', `<div class="card"><h3 class="sec" style="margin-top:0">🧾 ${L('فواتير موردين وصلت', 'Supplier invoices received')}</h3>
      <div class="chips" style="margin-bottom:6px"><button class="chip" data-vt="pending">${L('مستنية مراجعة المحاسب', 'Waiting for the accountant')} (${rows.filter(r => r.st === 'pending').length})</button><button class="chip" data-vt="reviewed">${L('مستنية اعتماد رئيس الحسابات', 'Waiting for the head of accounts')} (${rows.filter(r => r.st === 'reviewed').length})</button></div><div id="vi-g3"></div></div>`);
    const show = st => { $$('[data-vt]').forEach(c => c.classList.toggle('on', c.dataset.vt === st));
      grid($('#vi-g3'), { rows: rows.filter(r => r.st === st), footer: true, onRow: r => payableFile(r.po_id, r.id), cols: [{ key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'inv_no', label: L('رقم الفاتورة', 'Invoice no.'), f: r => `<b class="ltr">${esc(r.inv_no || '')}</b>` },
        { key: 'inv_date', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(r.inv_date || '')}</span>` }, { key: 'po_no', label: 'PO', f: r => `<span class="ltr">${esc(r.po_no || '')}</span>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no || '')}</span>` },
        { key: 'amount', label: L('الفاتورة', 'Invoice'), num: true, sum: true }, { key: 'total', label: L('أمر الشراء', 'PO'), num: true }, { key: 'reviewed_by_name', label: L('راجعها', 'Reviewed by') }] }); };
    $$('[data-vt]').forEach(c => c.onclick = () => show(c.dataset.vt));
    show(rows.some(r => r.st === mineFirst) ? mineFirst : rows[0].st); }; }

// N6. one invoice system on the PO: the old single-invoice button is gone; "+ add invoice" only while the PO is not fully invoiced
{ const base = openPo; openPo = async function (id) { await base(id); $('#pw-inv')?.remove();
    const add = $('#pi-add'); if (!add) return;
    const [{ data: p }, invs] = await Promise.all([S.sb.from('v_pos').select('id,total,pay_terms,payment_terms').eq('id', id).single(), fetchAll(() => S.sb.from('po_invoices').select('amount,status').eq('po_id', id)).catch(() => [])]);
    const used = invs.filter(v => v.status !== 'rejected').reduce((a, v) => a + nz(v.amount), 0);
    if (p && used >= nz(p.total) - 1) add.replaceWith(Object.assign(document.createElement('span'), { className: 'pill in', textContent: '✔ ' + L('أمر الشراء متفوتر بالكامل', 'PO fully invoiced') }));
    const card = add.closest('.card') || $('#pi-add')?.closest('.card'); const b = card?.querySelector('b');
    if (p && !(p.pay_terms || []).length && b && /دفعات|instalments/.test(b.textContent)) b.textContent = '💳 ' + L('شروط الدفع', 'Payment terms');
    // the invoice file opens the payable file
    const ivLink = $('#pw-iv'); if (ivLink) { ivLink.title = L('افتح ملف المستحق', 'Open the payable file'); }
    $('#page .page-head')?.insertAdjacentHTML('beforeend', (can.acc() || isCEO()) && !$('#po-pf') ? `<button class="btn ghost" id="po-pf">📂 ${L('ملف المستحق', 'Payable file')}</button>` : '');
    $('#po-pf')?.addEventListener('click', () => payableFile(id)); }; }
// N5. receipts on the PO page: a GRN card (store, procurement, accounts)
{ const base = openPo; openPo = async function (id) { await base(id);
    const rcs = await fetchAll(() => S.sb.from('po_receipts').select('*').eq('po_id', id).order('id')).catch(() => []); if (!rcs.length || $('#po-grn')) return;
    const box = $('#page .kpis'); if (!box) return;
    box.insertAdjacentHTML('afterend', `<div class="card" id="po-grn" style="margin:6px 0"><b>📦 ${L('أذون الاستلام', 'Goods receipt notes')} (GRN)</b>
      <table class="lines" style="margin-top:6px"><thead><tr><th>GRN</th><th>${L('التاريخ', 'Date')}</th><th>${L('استلمها', 'Received by')}</th><th>${L('فين', 'Where')}</th><th>${L('إشعار المورد', 'Supplier DN')}</th><th></th></tr></thead><tbody>
      ${rcs.map((r, i) => `<tr><td class="ltr"><b>${esc(r.grn_no || '#' + r.id)}</b></td><td class="num">${esc(r.rcv_date || '')}</td><td>${esc(r.by_name || '')}</td><td>${r.site ? L('الموقع', 'Site') : L('المخزن', 'Store')}</td><td class="ltr">${esc(r.dn_no || '')}</td>
        <td><button class="btn ghost sm" data-pgrn="${i}">🖨 GRN</button>${r.dn_path ? ` <span class="link" data-pdn="${i}">🚚 DN</span>${drvA(r.dn_path)}` : ''}</td></tr>`).join('')}</tbody></table></div>`);
    $$('[data-pgrn]').forEach(b => b.onclick = () => printGRN(rcs[Number(b.dataset.pgrn)]));
    $$('[data-pdn]').forEach(b => b.onclick = () => downloadPath(rcs[Number(b.dataset.pdn)].dn_path)); }; }

// ======================================================================
//  N11–N12. KPI cards are filters: click a card → the table below shows only its rows (click again → all)
// ======================================================================
function kpiFilter(cards, apply, preds) {
  cards.forEach((c, i) => { if (!preds[i]) return; c.classList.add('kf'); c.title = L('دوس للفلترة — ودوس تاني للكل', 'Click to filter — click again for all');
    c.onclick = () => { const on = !c.classList.contains('on'); cards.forEach(x => x.classList.remove('on')); if (on) c.classList.add('on'); apply(on ? preds[i] : null); }; });
}
// supplier dues: buckets filter the instalments; a row opens its payable file
{ const base = pageSupDues; pageSupDues = async function () { await base();
    const P = $('#page'), cards = $$('.kpis .kpi', P); if (cards.length < 6) return;
    const dues = await supplierDues().catch(() => []); const tb = $$('table.grid', P).pop()?.querySelector('tbody'); if (!tb) return;
    const trs = $$('tr', tb).filter(tr => !tr.querySelector('td[colspan]'));
    trs.forEach((tr, i) => { const d = dues[i]; if (!d) return; tr.classList.add('pf-row'); tr.dataset.b = dueBucket(d);
      tr.addEventListener('click', e => { if (e.target.closest('button,.link,a')) return; payableFile(d.po.id); }); });
    const keys = ['over', 'today', 'week', 'month', 'later', 'wait'];
    kpiFilter(cards.slice(0, 6), k => trs.forEach(tr => { tr.style.display = !k || tr.dataset.b === k ? '' : 'none'; }), keys);
    $$('table.grid', P).pop()?.insertAdjacentHTML('beforebegin', `<p class="muted" style="font-size:12px">${L('دوس على أي كارت فوق يفلتر الجدول، ودوس على أي سطر يفتح ملف المستحق كامل (الاعتمادات، الاستلام، الإشعار، الفاتورة، الدفع).', 'Click a card to filter; click a row for the full payable file (approvals, receipt, delivery note, invoice, payments).')}</p>`); }; }
// shipping requests (fabrication / store / fleet / site): the status cards filter the list
{ const base = pageShip; pageShip = async function (scope) { await base(scope);
    const P = $('#page'), cards = $$('.kpis .kpi', P), g = $('#tr-g', P); if (!cards.length || !g) return;
    const GR = { requested: ['requested'], prod_ok: ['prod_ok', 'loading', 'dn_approval'], store_ok: ['store_ok', 'fleet'], rent_requested: ['rent_requested'], departed: ['departed', 'scheduled'], delivered: ['delivered'] };
    const order = ['requested', 'prod_ok', 'store_ok', 'rent_requested', 'departed', 'delivered'];
    const trs = await fetchAll(() => S.sb.from('transport_requests').select('id,status')).catch(() => []);
    cards.forEach((c, i) => { const k = order[i]; if (!k) return; const v = $('.v', c); if (v) v.textContent = fmt(trs.filter(t => GR[k].includes(t.status)).length);
      if (k === 'prod_ok' && trs.some(t => t.status === 'dn_approval')) $('.l', c)?.insertAdjacentHTML('beforeend', `<div class="muted" style="font-size:11px">${L('فيها الدليفري نوت المستنية الجودة والمصنع', 'incl. delivery notes waiting for QC & factory')}</div>`); });
    kpiFilter(cards.slice(0, 6), pred => { g._ext = pred; g._redraw?.(); }, order.map(k => t => GR[k].includes(t.status))); }; }
