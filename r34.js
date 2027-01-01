// ======================================================================
//  r34.js — round 29 (2.33.0)
//  N64 an Estimation rejection goes to the CEO first (est_reject_review); Sales sees nothing until he confirms.
//  N63 mail ↔ project: "✉ الإيميلات" on every project / order, auto-link by job no. / code and by thread, a project
//      badge in the mail list; the link keeps enough (from, date, text, attachments) for the whole team to read it.
//  N67 bolts transferred from RAFCO stock count as "in the store" (r23.js / store.js / purchase_requests.js).
//  N68 erection package per phase: drawings + IFC → detailing head Release → PM approval → the site, as soon as the
//      installation order is open (database trigger); "📐 رسومات التركيب" tab on the site with the IFC viewer
//      (status colours, mark search, info card for members and bolts) and the AutoCAD viewer (N70).
//  N69 "🚚 الدليفري نوتس" tab on the site: every DN of the project, search by mark.
//  N71 project documents: auto-filled folders for PRs, POs, our DNs and invoices.
// ======================================================================

// ---------- N64 ----------
Object.defineProperty(RFQ_ST, 'est_reject_review', { enumerable: true, configurable: true,
  get() { return S.profile?.role === 'sales' ? RFQ_ST.new : 'الرفض عند المدير للتأكيد'; } });
{ const base = inboxCounts; inboxCounts = async function () { const out = await base();
    if (isCEO()) { const rs = await fetchAll(() => S.sb.from('rfqs').select('id,pcode,project_name').eq('status', 'est_reject_review')).catch(() => []);
      rs.forEach(r => out.items.push(['sales', r.pcode, `✖ ${L('الاستيميشن عايز يرفض الأوردر — أكد أو رجّعه', 'Estimation wants to reject the order — confirm or send it back')} — ${r.project_name || ''}`, 'rfq']));
      out.sales = out.items.filter(i => i[0] === 'sales').length; }
    return out; }; }

// ---------- N63 mail ↔ project ----------
const JOBNO_RE = /\b\d{2}\.\d{3}\.\d{4}\b/g, PCODE_RE = /\bP\d{4}\b/g;
async function mailCodeOf(subject) {
  const t = String(subject || ''); const pj = await allProjects().catch(() => []); const list = Array.isArray(pj) ? pj : [...(pj?.values?.() || [])];
  for (const m of t.match(PCODE_RE) || []) if (list.some(p => p.code === m)) return m;
  for (const m of t.match(JOBNO_RE) || []) { const p = list.find(x => x.job && String(x.job).includes(m)); if (p) return p.code; }
  return null;
}
const ML_LK = { mids: new Map(), tk: new Map() };   // message id → project, thread key → project
async function mailLinkRow(m, pno, auto) {
  let snippet = null, atts = null, to = null;
  try { const { data } = await S.sb.from('mail_msgs').select('body_text,body_html,atts,to_list').eq('user_id', S.user.id).eq('folder', m.folder).eq('uid', m.uid).maybeSingle();
    const txt = data?.body_text || String(data?.body_html || '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
    snippet = txt ? txt.replace(/\s+\n/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, 4000) : null;
    atts = (data?.atts || []).filter(a => !a.inline && !a.cid).map(a => ({ name: a.name, size: a.size })); to = (data?.to_list || m.to_list || []).map(x => x.name || x.address).join(', '); } catch (e) { /* */ }
  return { user_id: S.user.id, message_id: m.mid || `${m.folder}:${m.uid}`, project_no: pno, subject: m.subject, direction: isSentF(m.folder) ? 'out' : 'in',
    addr: m.from_addr || (m.from?.[0]?.address) || '', from_name: m.from_name || (m.from?.[0]?.name) || '', folder: m.folder, uid: m.uid, mail_date: m.date || null, tkey: m.tkey || null,
    to_text: to, snippet, atts, auto: !!auto, linked_by_name: myName() };
}
async function mailAutoLink(items) {
  if (!items?.length) return;
  const mids = items.map(m => m.mid).filter(Boolean), tks = [...new Set(items.map(m => m.tkey).filter(Boolean))];
  for (let i = 0; i < mids.length; i += 150) { const { data } = await S.sb.from('mail_links').select('message_id,project_no').in('message_id', mids.slice(i, i + 150)); (data || []).forEach(x => ML_LK.mids.set(x.message_id, x.project_no)); }
  for (let i = 0; i < tks.length; i += 150) { const { data } = await S.sb.from('mail_links').select('tkey,project_no').in('tkey', tks.slice(i, i + 150)); (data || []).forEach(x => x.tkey && ML_LK.tk.set(x.tkey, x.project_no)); }
  const add = [];
  for (const m of items) { if (!m.mid || ML_LK.mids.has(m.mid)) continue;
    const p = (m.tkey && ML_LK.tk.get(m.tkey)) || await mailCodeOf(m.subject); if (!p) continue;
    ML_LK.mids.set(m.mid, p); add.push(m.mid); add.push(p);
    try { await S.sb.from('mail_links').upsert(await mailLinkRow(m, p, true), { onConflict: 'message_id,project_no', ignoreDuplicates: true }); if (m.tkey) ML_LK.tk.set(m.tkey, p); } catch (e) { /* */ } }
  if (add.length) mlDraw();
}
{ const base = mlList; mlList = async function (...a) { await base(...a); try { await mailAutoLink(ML.items || []); } catch (e) { console.warn('mail auto-link', e); } }; }
{ const base = mlDraw; mlDraw = function (...a) { base(...a);
    $$('#ml-l [data-mu]').forEach(d => { const m = (ML.items || []).find(x => x.uid === Number(d.dataset.mu)); const p = m && (ML_LK.mids.get(m.mid) || (m.tkey && ML_LK.tk.get(m.tkey)));
      if (p && !$('.ml-pj', d)) $('.mi-s', d)?.insertAdjacentHTML('afterbegin', `<span class="pill ml-pj ltr" title="${esc(pname(p) || '')}">📁 ${esc(p)}</span> `); }); }; }
// a manual link from the reader keeps the same full record
{ const base = mlOpen; mlOpen = async function (m, conv) { await base(m, conv);
    const b = $('#mv-link'); if (!b || b._r34) return; b._r34 = true; const nb = b.cloneNode(true); b.replaceWith(nb); nb._r34 = true;
    nb.onclick = async () => { const p = $('#mv-pj')?.value; if (!p) return toast(L('اختار المشروع', 'Choose the project'), true); const S0 = ML.sel;
      try { const row = await mailLinkRow({ ...S0, from_addr: S0.from?.[0]?.address, from_name: S0.from?.[0]?.name, tkey: m.tkey }, p, false);
        const { error } = await S.sb.from('mail_links').upsert(row, { onConflict: 'message_id,project_no' }); if (error) throw error;
        ML_LK.mids.set(row.message_id, p); if (m.tkey) ML_LK.tk.set(m.tkey, p);
        await logEvent({ pcode: p }, 'note', `✉ ${S0.subject} — ${(S0.from?.[0] || {}).name || (S0.from?.[0] || {}).address || ''}`); toast(L('اتربطت بالمشروع ✔ — والردود الجاية هتتربط لوحدها', 'Linked ✔ — replies will link by themselves')); mlDraw();
      } catch (e) { fail(e); } }; }; }
async function projectMails(code) {
  const m = modal({ wide: true, title: `✉ ${L('الإيميلات', 'E-mails')} — ${code} ${pname(code) || ''}`, body: '<div id="pm-ml"><div class="loading">…</div></div>' });
  const el = $('#pm-ml', m.el);
  // pick up this user's mails about the project that were never listed in the mail screen
  try { const pj = (await allProjects()).find?.(x => x.code === code) || null; const keys = [code, pj?.job].filter(Boolean);
    for (const k of keys) { const { data } = await S.sb.from('mail_msgs').select('folder,uid,mid,subject,from_name,from_addr,to_list,date,tkey').eq('user_id', S.user.id).ilike('subject', `%${k}%`).limit(200); await mailAutoLink(data || []); } } catch (e) { /* no mailbox */ }
  const rows = await fetchAll(() => S.sb.from('mail_links').select('*').eq('project_no', code).order('mail_date', { ascending: false, nullsFirst: false })).catch(() => []);
  if (!rows.length) { el.innerHTML = `<div class="empty">${L('مفيش إيميلات مربوطة بالمشروع ده لسه. أي إيميل في عنوانه رقم الجوب أو كود المشروع بيتربط لوحده، والردود على إيميل مربوط بتتربط معاه.', 'No e-mails linked yet. Any mail with the job no. or project code in its subject links by itself, and replies follow their thread.')}</div>`; return; }
  el.innerHTML = `<input type="search" id="pm-mq" placeholder="${L('بحث', 'Search')}" style="width:100%;margin-bottom:8px"><div class="tbl-wrap" style="max-height:60vh"><table class="grid"><thead><tr><th></th><th>${L('التاريخ', 'Date')}</th><th>${L('من / إلى', 'From / to')}</th><th>${L('الموضوع', 'Subject')}</th><th>📎</th><th>${L('ربط', 'Link')}</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr data-ml="${i}" style="cursor:pointer" data-q="${esc(`${r.subject || ''} ${r.from_name || ''} ${r.addr || ''} ${r.to_text || ''}`.toLowerCase())}"><td>${r.direction === 'out' ? '📤' : '📥'}</td><td class="num">${esc(String(r.mail_date || r.created_at || '').slice(0, 16).replace('T', ' '))}</td>
      <td>${esc(r.direction === 'out' ? (r.to_text || '') : (r.from_name || r.addr || ''))}</td><td>${esc(r.subject || '')}</td><td>${(r.atts || []).length || ''}</td><td class="muted" style="font-size:12px">${r.auto ? '🤖 ' + L('أوتوماتيك', 'auto') : '🔗 ' + esc(r.linked_by_name || '')}</td></tr>`).join('')}</tbody></table></div>`;
  $('#pm-mq', el).oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('[data-ml]', el).forEach(tr => { tr.style.display = !q || tr.dataset.q.includes(q) ? '' : 'none'; }); };
  $$('[data-ml]', el).forEach(tr => tr.onclick = () => { const r = rows[Number(tr.dataset.ml)];
    const mine = r.user_id === S.user.id && r.folder && r.uid;
    const v = modal({ wide: true, title: r.subject || '(no subject)', body: `<div class="muted">${r.direction === 'out' ? '📤 ' + L('إلى', 'To') + ': ' + esc(r.to_text || '') : '📥 ' + L('من', 'From') + ': ' + esc(r.from_name || '') + ' &lt;' + esc(r.addr || '') + '&gt;'} — ${esc(String(r.mail_date || '').slice(0, 16).replace('T', ' '))}</div>
      ${(r.atts || []).length ? `<div class="mv-att">${r.atts.map(a => `<span class="pill gray">📎 ${esc(a.name)}</span>`).join(' ')}</div>` : ''}
      <pre style="white-space:pre-wrap;font-family:inherit;max-height:55vh;overflow:auto;background:var(--bg2,#f6f6f6);padding:10px;border-radius:8px">${esc(r.snippet || L('(النص مش متسجل)', '(no text saved)'))}</pre>`,
      foot: mine ? `<button class="btn green" id="pm-mo">✉ ${L('افتحه في الإيميل', 'Open in mail')}</button>` : '' });
    $('#pm-mo', v.el)?.addEventListener('click', async () => { v.close(); m.close(); await go('mail'); setTimeout(() => { try { mlOpen({ folder: r.folder, uid: r.uid, mid: r.message_id, subject: r.subject, tkey: r.tkey }); } catch (e) { /* */ } }, 600); }); });
}
{ const base = openProject; openProject = async function (code, ...a) { await base(code, ...a);
    const h = $('#page .page-head'); if (!h || $('#pml-btn')) return; h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="pml-btn">✉ ${L('الإيميلات', 'E-mails')}</button>`); $('#pml-btn').onclick = () => projectMails(code); }; }
{ const base = openRfq; openRfq = async function (id, tab) { await base(id, tab); const r = S.curRfq; const h = $('#page .page-head'); if (!r?.pcode || !h || $('#pml-btn')) return;
    h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="pml-btn">✉ ${L('الإيميلات', 'E-mails')}</button>`); $('#pml-btn').onclick = () => projectMails(r.pcode); }; }

// ---------- N68 erection package ----------
async function ifcHasMarks(file) {
  const CH = 8 * 1048576, re = /ASSEMBLY_POS|Assembly\/Cast unit Mark|Assembly mark|Cast unit Mark|IFCELEMENTASSEMBLY/i;
  for (let o = 0; o < file.size; o += CH - 256) { const t = await file.slice(o, Math.min(file.size, o + CH)).text(); if (re.test(t)) return true; }
  return false;
}
const IFC_HINT = () => L('في Tekla: File ← Export ← IFC — علّم Assemblies و Bolts، واختار Property sets = Default (فيها Tekla Common و Tekla Assembly)، وصدّر الفيز ده.', 'In Tekla: File → Export → IFC — tick Assemblies and Bolts, Property sets = Default (Tekla Common + Tekla Assembly), export this phase.');
async function erecSubmitCheck(j, bg) {
  const fs = await jobFiles(j.id), inIfc = $('[data-up="ifc"]', bg), inEr = $('[data-up="erection"]', bg);
  if (!fs.some(f => f.kind === 'erection') && !inEr?.files.length) { toast(L('ارفع فولدر رسومات التركيب (PDF + أوتوكاد) الأول', 'Upload the erection drawings folder first'), true); return false; }
  if (!fs.some(f => f.kind === 'ifc') && !inIfc?.files.length) { toast(L('موديل IFC إجباري مع رسومات التركيب', 'The IFC model is required with the erection drawings'), true); return false; }
  if (inIfc?.files[0]) { const ok = await ifcHasMarks(inIfc.files[0]); if (!ok) { modal({ title: '⚠ ' + L('موديل IFC من غير ماركات', 'IFC model without marks'), body: `<p>${L('الملف ده مفيهوش Assembly marks، فالموقع مش هيعرف يدوّر بالمارك ولا يلوّن حسب الحالة.', 'This file has no assembly marks, so the site cannot search by mark or colour by status.')}</p><p class="msg wait">${IFC_HINT()}</p>` }); return false; } }
  return true;
}
async function pmErecOk(p, j, after) {
  const n = await prompt2(L('ملاحظة للموقع (اختياري)', 'Note to the site (optional)')); if (n === null) return;
  const { error } = await S.sb.from('eng_jobs').update({ status: 'approved', pm_ok_at: new Date().toISOString(), pm_ok_by_name: myName(), pm_note: n || null }).eq('id', j.id); if (error) return fail(error);
  await logEvent({ pcode: p.project_no }, 'order:detailing:approved', `📐 ${L('رسومات التركيب اتعتمدت للموقع', 'erection package approved for the site')} P${j.phase || 1} Rev${revS(j.rev)}${n ? ' — ' + n : ''}`);
  const { data: o } = await S.sb.from('project_orders').select('id').eq('project_no', p.project_no).eq('stage', 'installation').neq('status', 'cancelled').limit(1);
  toast((o || []).length ? L('اتعتمدت ✔ — اتصدرت للموقع', 'Approved ✔ — issued to the site') : L('اتعتمدت ✔ — هتتصدر للموقع لوحدها أول ما أمر التركيب يتفتح', 'Approved ✔ — it reaches the site as soon as the installation order opens'));
  refreshInbox(); if (after) after();
}
// the PM sees who on site received each package
{ const base = pmJobs; pmJobs = function (el, p, stage, jobs, after) { base(el, p, stage, jobs, after);
    const ej = (jobs || []).filter(j => stage === 'detailing' && j.part === 'erec' && j.pm_ok_at); if (!ej.length) return;
    S.sb.from('erec_acks').select('job_id,name,at').in('job_id', ej.map(j => j.id)).then(({ data }) => { if (!el.isConnected) return;
      el.insertAdjacentHTML('beforeend', `<div class="muted" style="margin-top:6px">${ej.map(j => { const a = (data || []).filter(x => x.job_id === j.id);
        return `📐 P${j.phase || 1} Rev${revS(j.rev)}: ${a.length ? '✔ ' + L('استلم', 'received by') + ' ' + a.map(x => `${esc(x.name)} <span class="num">${esc(String(x.at).slice(0, 16).replace('T', ' '))}</span>`).join('، ') : L('لسه محدش في الموقع أكد الاستلام', 'nobody on site confirmed yet')}`; }).join('<br>')}</div>`); }); }; }
async function erecPackages(pno) {
  const [jobs, ord] = await Promise.all([fetchAll(() => S.sb.from('eng_jobs').select('*').eq('project_no', pno).eq('stage', 'detailing').eq('part', 'erec').not('pm_ok_at', 'is', null).order('phase').order('rev', { ascending: false })).catch(() => []),
    S.sb.from('project_orders').select('id').eq('project_no', pno).eq('stage', 'installation').neq('status', 'cancelled').limit(1).then(x => (x.data || []).length > 0, () => false)]);
  return { jobs, open: ord };
}
const VIEW_EXT = n => { const e = String(n || '').toLowerCase().split('.').pop(); return ['ifc', 'ifczip'].includes(e) ? 'ifc' : ['dwg', 'dxf'].includes(e) ? 'cad' : e === 'pdf' ? 'pdf' : ''; };
async function openFileView(row, ctx = {}) {
  const k = VIEW_EXT(row.name);
  if (k === 'ifc') return ifcView(row, ctx);
  if (k === 'cad') return cadView(row, ctx);
  if (k === 'pdf') { try { const b = await fileBlob(row); const u = URL.createObjectURL(new Blob([b], { type: 'application/pdf' })); if (window.desktop?.openUrl) window.desktop.openUrl(u); else window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 600000); } catch (e) { fail(e); } return; }
  return downloadPath(row.path || fileRef(row), row.name);
}
async function instErecTab(pno, box) {
  box.innerHTML = '<div class="loading">…</div>';
  const { jobs, open } = await erecPackages(pno);
  if (!open) { box.innerHTML = `<div class="empty">${L('رسومات التركيب بتظهر هنا أول ما أمر التركيب للمشروع يتفتح ومدير المشروع يعتمدها.', 'Erection drawings show here once the installation order is open and the PM approved them.')}</div>`; return; }
  if (!jobs.length) { box.innerHTML = `<div class="empty">${L('لسه مفيش رسومات تركيب معتمدة للمشروع ده.', 'No approved erection package yet.')}</div>`; return; }
  const acks = (await S.sb.from('erec_acks').select('*').in('job_id', jobs.map(j => j.id))).data || [];
  const phases = [...new Set(jobs.map(j => j.phase || 1))].sort((a, b) => a - b);
  const files = {}; for (const j of jobs) files[j.id] = await jobFiles(j.id);
  box.innerHTML = phases.map(ph => { const js = jobs.filter(j => (j.phase || 1) === ph); const cur = js[0];
    const fs = files[cur.id] || [], ifc = fs.filter(f => f.kind === 'ifc'), dr = fs.filter(f => f.kind === 'erection'), my = acks.find(a => a.job_id === cur.id && a.user_id === S.user.id);
    return `<div class="card erec-ph"><h3 class="sec" style="margin-top:0">Phase ${ph} — <span class="ltr">Rev${revS(cur.rev)}</span> <span class="pill in">${L('الساري', 'Current')}</span>
        <span class="muted" style="font-size:12px">${L('اتعتمد', 'Approved')} ${esc(String(cur.pm_ok_at).slice(0, 10))} — ${esc(cur.pm_ok_by_name || '')}</span></h3>
      ${cur.pm_note ? `<div class="msg wait">💬 ${esc(cur.pm_note)}</div>` : ''}
      <div class="erec-btns">${ifc.map((f, i) => `<button class="btn green" data-ifc="${cur.id}:${i}">🧊 ${L('افتح الموديل 3D', 'Open the 3D model')}</button>`).join('')}
        <button class="btn ghost" data-zip="${cur.id}">⬇ ${L('الفولدر كله', 'Whole folder')}</button>
        ${my ? `<span class="pill in">✔ ${L('استلمت', 'Received')} ${esc(String(my.at).slice(0, 16).replace('T', ' '))}</span>` : `<button class="btn green" data-ack="${cur.id}">✔ ${L('استلمت', 'I received it')}</button>`}</div>
      <div class="erec-files">${dr.map((f, i) => `<div class="erec-f" data-f="${cur.id}:${i}"><span>${VIEW_EXT(f.name) === 'pdf' ? '📄' : VIEW_EXT(f.name) === 'cad' ? '📐' : '📎'}</span><span class="ltr">${esc(f.name)}</span>${drvA(fileRef(f))}</div>`).join('') || `<div class="muted">${L('مفيش لوحات', 'No drawings')}</div>`}</div>
      ${js.length > 1 ? `<details><summary class="muted">${L('ريفيجنات قديمة', 'Older revisions')} (${js.length - 1})</summary>${js.slice(1).map(o => `<div class="muted">⛔ Rev${revS(o.rev)} — ${L('ملغية — ما تشتغلش بيها', 'superseded — do not use')}</div>`).join('')}</details>` : ''}
      <div class="muted" style="font-size:12px;margin-top:6px">${L('استلم', 'Received by')}: ${acks.filter(a => a.job_id === cur.id).map(a => esc(a.name)).join('، ') || '—'}</div></div>`; }).join('');
  const fileOf = v => { const [id, i] = v.split(':').map(Number); return { job: jobs.find(j => j.id === id), f: files[id] }; };
  $$('[data-f]', box).forEach(d => d.onclick = () => { const [id, i] = d.dataset.f.split(':').map(Number); const f = (files[id] || []).filter(x => x.kind === 'erection')[i]; openFileView({ ...f, path: fileRef(f) }, { pno, job: jobs.find(j => j.id === id) }); });
  $$('[data-ifc]', box).forEach(b => b.onclick = () => { const [id, i] = b.dataset.ifc.split(':').map(Number); const f = (files[id] || []).filter(x => x.kind === 'ifc')[i]; ifcView({ ...f, path: fileRef(f) }, { pno, job: jobs.find(j => j.id === id) }); });
  $$('[data-zip]', box).forEach(b => b.onclick = async () => { const id = Number(b.dataset.zip); const j = jobs.find(x => x.id === id); await needZip(); zipRows((files[id] || []).filter(f => ['erection', 'ifc'].includes(f.kind)).map(f => ({ ...f, path: fileRef(f) })), `${pno}_Erection_P${j.phase || 1}_Rev${revS(j.rev)}.zip`); });
  $$('[data-ack]', box).forEach(b => b.onclick = async () => { const id = Number(b.dataset.ack); const j = jobs.find(x => x.id === id);
    const { error } = await S.sb.from('erec_acks').upsert({ job_id: id, project_no: pno, rev: j.rev, user_id: S.user.id, name: myName(), role: ME().role }, { onConflict: 'job_id,user_id' }); if (error) return fail(error);
    await notify('pm', `✔ ${pno}: ${myName()} ${L('استلم رسومات التركيب', 'received the erection package')} P${j.phase || 1} Rev${revS(j.rev)}`, { project_no: pno, kind: 'erec' }); toast(L('اتسجل ✔', 'Recorded ✔')); instErecTab(pno, box); });
}

// ---------- N69 delivery notes on the site ----------
async function instDnTab(pno, box) {
  box.innerHTML = '<div class="loading">…</div>';
  const [dns, its] = await Promise.all([fetchAll(() => S.sb.from('delivery_notes').select('*').eq('project_no', pno).order('id', { ascending: false })).catch(() => []),
    fetchAll(() => S.sb.from('fab_items').select('id,mark,piece_no,dn_id,kind,qty,weight_kg,phase').eq('project_no', pno).not('dn_id', 'is', null)).catch(() => [])]);
  if (!dns.length) { box.innerHTML = `<div class="empty">${L('لسه مفيش دليفري نوتس للمشروع ده', 'No delivery notes yet')}</div>`; return; }
  const by = {}; its.forEach(i => { (by[i.dn_id] = by[i.dn_id] || []).push(i); });
  const ph = d => [...new Set((by[d.id] || []).map(i => i.phase).filter(Boolean))].join(', ');
  const phases = [...new Set(its.map(i => i.phase).filter(Boolean))].sort();
  const st = d => d.status === 'received' ? (d.recv_partial ? ['ret', L('اتستلمت ناقصة', 'Received — partial')] : ['in', L('اتستلمت', 'Received')]) : ['ret', L('في الطريق', 'On the way')];
  box.innerHTML = `<div class="bulk"><input type="search" id="dn-q" placeholder="${L('دوّر بالمارك — القطعة دي جت في أنهي دليفري؟', 'Search by mark — which DN brought it?')}" style="flex:1">
      ${phases.length ? `<select id="dn-ph"><option value="">${L('كل الفيزات', 'All phases')}</option>${phases.map(p => `<option>${esc(p)}</option>`).join('')}</select>` : ''}</div>
    <div id="dn-hit"></div>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>DN</th><th>${L('التاريخ', 'Date')}</th><th>Phase</th><th>${L('الحالة', 'Status')}</th><th>${L('استلمها', 'Received by')}</th><th>${L('قطع', 'Pieces')}</th><th>${L('الوزن t', 'Weight t')}</th><th></th></tr></thead><tbody>
    ${dns.map((d, i) => { const xs = by[d.id] || [], s = st(d); return `<tr data-dn="${i}" data-ph="${esc(ph(d))}"><td class="ltr"><b>${esc(d.dn_no)}</b></td><td class="num">${esc(d.dn_date || '')}</td><td>${esc(ph(d))}</td><td><span class="pill ${s[0]}">${s[1]}</span></td>
      <td>${esc(d.recv_name || '')} <span class="num muted">${esc(String(d.recv_at || '').slice(0, 16).replace('T', ' '))}</span></td><td class="num">${fmt(xs.reduce((a, x) => a + (x.kind === 'sheet' ? 1 : 1), 0))}</td>
      <td class="num">${fmt(xs.reduce((a, x) => a + nz(x.weight_kg) * (x.kind === 'sheet' || x.kind === 'bolt' ? nz(x.qty) || 1 : 1), 0) / 1000, 2)}</td>
      <td style="white-space:nowrap"><button class="btn ghost sm" data-pr="${i}">🖨 ${L('الدليفري نوت', 'DN')}</button>${d.signed_path ? ` <button class="btn ghost sm" data-sg="${i}">✍ ${L('الموقّعة', 'Signed')}</button>${drvA(d.signed_path)}` : ''} <button class="btn ghost sm" data-it="${i}">📋 ${L('القطع', 'Items')}</button></td></tr>`; }).join('')}</tbody></table></div>`;
  $('#dn-q', box).oninput = e => { const q = e.target.value.trim().toUpperCase(); const hit = $('#dn-hit', box); if (q.length < 2) { hit.innerHTML = ''; return; }
    const xs = its.filter(i => String(i.mark || '').toUpperCase().includes(q)).slice(0, 60);
    hit.innerHTML = xs.length ? `<div class="msg wait">${xs.map(i => { const d = dns.find(x => x.id === i.dn_id); return `<span class="ltr"><b>${esc(i.mark)}</b>${i.piece_no ? '-' + i.piece_no : ''}</span> → <b class="ltr">${esc(d?.dn_no || '?')}</b> ${esc(d?.dn_date || '')}`; }).join('<br>')}</div>` : `<div class="muted">${L('مش لاقي المارك ده على أي دليفري نوت', 'This mark is on no delivery note')}</div>`; };
  $('#dn-ph', box)?.addEventListener('change', e => $$('[data-dn]', box).forEach(tr => { tr.style.display = !e.target.value || tr.dataset.ph.split(', ').includes(e.target.value) ? '' : 'none'; }));
  $$('[data-pr]', box).forEach(b => b.onclick = () => printDN(dns[Number(b.dataset.pr)]));
  $$('[data-sg]', box).forEach(b => b.onclick = () => downloadPath(dns[Number(b.dataset.sg)].signed_path));
  $$('[data-it]', box).forEach(b => b.onclick = async () => { const d = dns[Number(b.dataset.it)]; const xs = await fetchAll(() => S.sb.from('fab_items').select('*').eq('dn_id', d.id).order('mark').order('piece_no'));
    modal({ wide: true, title: `${d.dn_no} — ${L('القطع', 'Items')}`, body: `<div class="tbl-wrap" style="max-height:60vh"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع / المواصفة', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('الوزن kg', 'Weight kg')}</th></tr></thead><tbody>
      ${xs.map(i => `<tr><td class="ltr"><b>${esc(i.mark)}</b>${i.kind === 'assembly' ? '-' + (i.piece_no || 1) : ''}</td><td class="ltr">${esc(i.profile || i.description || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.kind === 'assembly' ? 1 : i.qty)}</td><td class="num">${fmt(nz(i.weight_kg) * (i.kind === 'assembly' ? 1 : nz(i.qty) || 1), 1)}</td></tr>`).join('')}</tbody></table></div>` }); });
}
// both tabs on the installation project screen
{ const base = instProject; instProject = async function (pno, el, tab) {
    const mine = tab === 'dn' || tab === 'erec';
    await base(pno, el, mine ? 'assembly' : tab);
    const tabs = $('.tabs', el); if (!tabs) return;
    if (!$('[data-it="erec"]', tabs)) tabs.insertAdjacentHTML('beforeend', `<a data-it="erec">📐 ${L('رسومات التركيب', 'Erection drawings')}</a><a data-it="dn">🚚 ${L('الدليفري نوتس', 'Delivery notes')}</a>`);
    $$('[data-it="erec"],[data-it="dn"]', tabs).forEach(a => a.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); instProject(pno, el, a.dataset.it); });
    if (!mine) return;
    $$('[data-it]', tabs).forEach(a => a.classList.toggle('active', a.dataset.it === tab));
    let n = tabs.nextElementSibling; while (n) { const nx = n.nextElementSibling; n.remove(); n = nx; }
    const box = document.createElement('div'); box.id = 'inst-x'; tabs.after(box);
    if (tab === 'dn') await instDnTab(pno, box); else await instErecTab(pno, box); }; }

// ---------- N68 / N70 viewers (bundles load on first use) ----------
async function needViewer(kind) {
  const src = kind === 'ifc' ? 'viewer/ifcview.js' : 'viewer/cadview.js', key = kind === 'ifc' ? 'RIfc' : 'RCad';
  if (window[key]) return window[key];
  await new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(L('العارض مش موجود في النسخة دي', 'The viewer is missing in this version'))); document.head.appendChild(s); });
  return window[key];
}
const VW_CACHE = 'rafco-viewer-files';
async function viewerBytes(row, onProg) {
  const key = 'https://cache.rafco/' + encodeURIComponent(row.path || fileRef(row)) + '?' + (row.size || '') + (row.created_at || '');
  try { const c = await caches.open(VW_CACHE); const hit = await c.match(key); if (hit) return new Uint8Array(await hit.arrayBuffer());
    onProg && onProg(L('بينزّل الملف أول مرة…', 'Downloading the file (first time)…')); const b = await fileBlob(row); const u8 = new Uint8Array(await b.arrayBuffer());
    try { await c.put(key, new Response(u8)); } catch (e) { /* quota */ } return u8; }
  catch (e) { const b = await fileBlob(row); return new Uint8Array(await b.arrayBuffer()); }
}
function viewerShell(title) {
  const bg = document.createElement('div'); bg.className = 'vw-bg';
  bg.innerHTML = `<div class="vw"><div class="vw-top"><b class="vw-t">${esc(title)}</b><div class="grow"></div><span class="vw-x" title="${L('قفل', 'Close')}">✕</span></div>
    <div class="vw-tools"></div><div class="vw-stage"><div class="vw-msg">…</div></div><div class="vw-card hidden"></div><div class="vw-legend hidden"></div></div>`;
  document.body.appendChild(bg); const close = () => { try { bg._dispose && bg._dispose(); } catch (e) { /* */ } bg.remove(); };
  $('.vw-x', bg).onclick = close; bg._esc = e => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', bg._esc, { once: true });
  return { bg, stage: $('.vw-stage', bg), tools: $('.vw-tools', bg), card: $('.vw-card', bg), legend: $('.vw-legend', bg), msg: t => { const m = $('.vw-msg', bg); if (m) { m.textContent = t; m.style.display = t ? '' : 'none'; } }, close };
}
const IFC_ST = [['factory', '#9AA3AF', L('لسه في المصنع', 'Still in the factory')], ['site', '#F2C94C', L('وصل الموقع', 'Arrived on site')], ['lift', '#2F80ED', L('اتركب (رفع)', 'Erected (lifted)')], ['done', '#27AE60', L('اتربط واتسلّم', 'Torqued & handed over')]];
const itemSt = i => i.st_handover === 'yes' || (i.st_torque === 'yes' && i.st_lift === 'yes') ? 'done' : i.st_lift === 'yes' ? 'lift' : i.location === 'site' ? 'site' : 'factory';
async function ifcView(row, ctx = {}) {
  const pno = ctx.pno || row.pcode, job = ctx.job; const V = viewerShell(`🧊 ${pno} — ${row.name}${job ? ` — P${job.phase || 1} Rev${revS(job.rev)}` : ''}`);
  try { V.msg(L('بيحمّل العارض…', 'Loading the viewer…')); const RIfc = await needViewer('ifc');
    const bytes = await viewerBytes(row, V.msg); V.msg(L('بيفتح الموديل…', 'Opening the model…'));
    const [items, dns, pins] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).in('kind', ['assembly', 'bolt'])).catch(() => []),
      fetchAll(() => S.sb.from('delivery_notes').select('id,dn_no,dn_date,recv_name,recv_at,status').eq('project_no', pno)).catch(() => []),
      job ? fetchAll(() => S.sb.from('ifc_pins').select('*').eq('job_id', job.id)).catch(() => []) : []]);
    const asm = items.filter(i => i.kind === 'assembly'), byMark = {}; asm.forEach(i => { const k = String(i.mark || '').trim().toUpperCase(); (byMark[k] = byMark[k] || []).push(i); });
    const dnOf = id => dns.find(d => d.id === id);
    const statusOfMark = mk => { const xs = byMark[String(mk || '').trim().toUpperCase()] || []; if (!xs.length) return null; const c = { factory: 0, site: 0, lift: 0, done: 0 }; xs.forEach(i => c[itemSt(i)]++);
      const order = ['done', 'lift', 'site', 'factory']; const top = order.find(k => c[k] === xs.length) || order.find(k => c[k] > 0); return { st: top, partial: c[top] !== xs.length, c, n: xs.length }; };
    // 2.35 (N91): colour by production stage / QC / site — production & QC per piece, the mark shows its least advanced piece (striped when mixed)
    const PROD = [['none', '#D1D5DB', L('لسه ما بدأش', 'Not started')], ['st_fab', '#A78BFA', L('تجميع', 'Fit-up')], ['st_weld', '#F59E0B', L('لحام', 'Welding')], ['st_blast', '#FB923C', L('سانڤ بلاست', 'Blasting')], ['st_paint', '#3B82F6', L('دهان', 'Painting')], ['qcok', '#10B981', L('عدّى الجودة', 'QC passed')], ['st_deliv', '#065F46', L('اتورّد', 'Delivered')]];
    const QCS = [['none', '#D1D5DB', L('لسه ما اتفحصش', 'Not inspected')], ['ok', '#10B981', L('عدّى الفحص', 'Passed')], ['rej', '#DC2626', L('اترفض / NCR', 'Rejected / NCR')]];
    const prodOf = i => { if (i.st_deliv === 'yes' || i.dn_id || i.location === 'site') return 'st_deliv'; const q = i.qc || {}; if (q.ship?.st === 'ok') return 'qcok';
      for (const k of ['st_paint', 'st_blast', 'st_weld', 'st_fab']) if (i[k] === 'yes') return k; return 'none'; };
    const qcOf = i => { const v = Object.values(i.qc || {}); return v.some(x => x?.st === 'rej') ? 'rej' : v.some(x => x?.st === 'ok') ? 'ok' : 'none'; };
    const aggOf = (mk, fn, order) => { const xs = byMark[String(mk || '').trim().toUpperCase()] || []; if (!xs.length) return null; const c = {}; xs.forEach(i => { const k = fn(i); c[k] = (c[k] || 0) + 1; });
      const ks = Object.keys(c), st = order === 'worst' ? (ks.includes('rej') ? 'rej' : ks.includes('none') && ks.length === 1 ? 'none' : ks.includes('ok') ? 'ok' : 'none') : PROD.map(x => x[0]).find(k => c[k]);
      return { st, partial: ks.length > 1, c, n: xs.length }; };
    let MODE = hasR(['installation']) ? 'site' : 'prod';
    const MODES = { prod: { list: PROD, of: mk => aggOf(mk, prodOf) }, qc: { list: QCS, of: mk => aggOf(mk, qcOf, 'worst') }, site: { list: IFC_ST, of: mk => statusOfMark(mk) } };
    // 2.36 (N103): priority colour + picking pieces to send as priority to fabrication
    const PRIO = [['none', '#D1D5DB', L('عادي', 'Normal')], ['prio', '#EC4899', L('أولوية', 'Priority')], ['done', '#10B981', L('أولوية — خلصت', 'Priority — done')]];
    MODES.prio = { list: PRIO, of: mk => { const xs = byMark[String(mk || '').trim().toUpperCase()] || []; if (!xs.length) return null; const p = xs.filter(i => i.priority); if (!p.length) return { st: 'none', n: xs.length, c: {} };
      return { st: p.every(i => i.ready_ship || i.dn_id) ? 'done' : 'prio', partial: p.length !== xs.length, n: xs.length, c: {} }; } };
    const picked = new Set(); let pickOn = false; const PICK_C = '#06B6D4';
    const legendOf = () => { if (!MODE) return ''; const M = MODES[MODE], cnt = {}; Object.keys(byMark).forEach(mk => { const s = M.of(mk); if (s) cnt[s.st] = (cnt[s.st] || 0) + 1; });
      return M.list.map(([k, c, t]) => `<span><i style="background:${c}"></i>${t} <b class="num">${cnt[k] || 0}</b></span>`).join('') + `<span><i class="vw-part"></i>${L('مخطط = القطع مش كلها في نفس المرحلة', 'Striped = pieces in different stages')}</span>`; };
    const viewer = await RIfc.open(V.stage, bytes, { onProgress: V.msg });
    V.bg._dispose = () => viewer.dispose(); V.msg('');
    const color = on => { if (on === true) on = MODE; else if (on === false) on = ''; MODE = on || ''; const M = MODES[MODE];
      viewer.colorBy(M || picked.size ? (el => { if (picked.size && el.mark && picked.has(String(el.mark).trim().toUpperCase())) return PICK_C; if (!M) return null; const pin = pins.find(p => p.ifc_guid === el.guid); if (pin && MODE === 'site') { const it = items.find(i => i.id === pin.item_id); return it ? IFC_ST.find(s => s[0] === itemSt(it))[1] : null; }
        const s = el.mark && M.of(el.mark); return s ? (M.list.find(x => x[0] === s.st) || [])[1] || null : null; }) : null);
      V.legend.innerHTML = legendOf(); V.legend.classList.toggle('hidden', !M); };
    V.legend.innerHTML = IFC_ST.map(([k, c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('') + `<span><i class="vw-part"></i>${L('جزئي — مثلاً 3 من 5', 'Partial — e.g. 3 of 5')}</span>`;
    V.tools.innerHTML = `<input type="search" class="vw-q" placeholder="${L('دوّر بالمارك… RF5', 'Search a mark… RF5')}"><button class="btn ghost sm vw-prev">‹</button><span class="vw-n muted"></span><button class="btn ghost sm vw-next">›</button>
      <select class="vw-mode sm" title="${L('لوّن الموديل بـ', 'Colour the model by')}"><option value="prod">🎨 ${L('التصنيع', 'Fabrication')}</option><option value="qc">🎨 ${L('الجودة QC', 'QC')}</option><option value="site">🎨 ${L('الموقع', 'Site')}</option><option value="prio">🎨 🔺 ${L('الأولوية', 'Priority')}</option><option value="">${L('من غير ألوان', 'No colours')}</option></select>
      <select class="vw-ph sm"><option value="">${L('كل الفيزات', 'All phases')}</option>${[...new Set(asm.map(i => i.phase || 1))].sort((a, b) => a - b).map(p => `<option value="${p}">Phase ${p}</option>`).join('')}</select><button class="btn ghost sm vw-fit">⤢ ${L('الكل', 'Fit')}</button>
      <button class="btn ghost sm vw-dl">⬇ IFC</button>${drvA(row.path || fileRef(row))}
      ${hasR(['admin', 'pm', 'dept_head', 'engineering']) || isCEO() ? `<span class="vw-pk"><button class="btn ghost sm vw-pick" title="${L('دوس على القطع في الموديل عشان تعلّم عليها', 'Click pieces in the model to mark them')}">✅ ${L('تعليم قطع', 'Mark pieces')}</button><button class="btn ghost sm vw-flt">🎯 ${L('اختيار بالفلتر', 'Pick by filter')}</button><b class="vw-pn num"></b><button class="btn red sm vw-prio hidden">📣 ${L('إشعار أولوية للتصنيع', 'Priority notice to fabrication')}</button></span>` : ''}`;
    $('.vw-mode', V.tools).value = MODE; color(MODE); $('.vw-mode', V.tools).onchange = e => color(e.target.value);
    $('.vw-ph', V.tools).onchange = e => { const ph = e.target.value; if (!ph) { viewer.isolate(null); return; } const ids = viewer.elements().filter(el => (byMark[String(el.mark || '').toUpperCase()] || []).some(i => String(i.phase || 1) === ph)).map(el => el.id); viewer.isolate(ids.length ? ids : null); if (!ids.length) toast(L('مفيش قطع للفيز ده في الموديل', 'No pieces of this phase in the model'), true); };
    $('.vw-fit', V.tools).onclick = () => { viewer.isolate(null); viewer.fit(); };
    $('.vw-dl', V.tools).onclick = () => downloadPath(row.path, row.name);
    let hits = [], hi = 0; const goHit = () => { if (!hits.length) { $('.vw-n', V.tools).textContent = L('مفيش', 'none'); viewer.isolate(null); return; } hi = (hi + hits.length) % hits.length; $('.vw-n', V.tools).textContent = `${hi + 1} / ${hits.length}`; viewer.isolate(hits.map(h => h.id), hits[hi].id); showCard(hits[hi]); };
    const doSearch = q => { q = String(q || '').trim().toUpperCase(); if (!q) { hits = []; $('.vw-n', V.tools).textContent = ''; viewer.isolate(null); V.card.classList.add('hidden'); return; }
      hits = viewer.elements().filter(e => String(e.mark || '').toUpperCase() === q); if (!hits.length) hits = viewer.elements().filter(e => String(e.mark || '').toUpperCase().includes(q) || String(e.part || '').toUpperCase() === q); hi = 0; goHit(); };
    let qt; $('.vw-q', V.tools).oninput = e => { clearTimeout(qt); qt = setTimeout(() => doSearch(e.target.value), 250); };
    $('.vw-prev', V.tools).onclick = () => { hi--; goHit(); }; $('.vw-next', V.tools).onclick = () => { hi++; goHit(); };
    const row2 = (k, v) => v === undefined || v === null || v === '' ? '' : `<tr><td class="muted">${k}</td><td class="ltr">${esc(String(v))}</td></tr>`;
    const showCard = el => { if (!el) { V.card.classList.add('hidden'); return; }
      const isBolt = el.bolt, mk = el.mark, xs = byMark[String(mk || '').toUpperCase()] || [], pin = pins.find(p => p.ifc_guid === el.guid), it = pin ? items.find(i => i.id === pin.item_id) : xs[0];
      const s = statusOfMark(mk), stx = s ? IFC_ST.find(x => x[0] === (pin && it ? itemSt(it) : s.st)) : null, dn = it?.dn_id ? dnOf(it.dn_id) : null;
      const bl = isBolt ? items.filter(i => i.kind === 'bolt' && (boltKey(`${i.mark} ${i.description || ''}`) || '') === (boltKey(`${el.name || ''} ${el.props?.Size || ''} ${el.props?.Length || ''}`) || '#')) : [];
      V.card.innerHTML = `<div class="vw-ch"><b class="ltr">${esc(isBolt ? (el.name || 'Bolt') : (mk || el.name || el.type))}</b>${stx ? ` <span class="pill" style="background:${stx[1]};color:#111">${stx[2]}${s?.partial && !pin ? ` — ${s.c[s.st]} ${L('من', 'of')} ${s.n}` : ''}</span>` : ''}<span class="grow"></span><span class="vw-cx">✕</span></div>
        <table class="vw-tb">${isBolt ? row2(L('المقاس', 'Size'), el.props?.Size || el.props?.Diameter) + row2(L('الطول', 'Length'), el.props?.Length) + row2(L('الجريد', 'Grade'), el.props?.Grade || el.props?.Standard) + row2(L('العدد في المجموعة', 'Count in the group'), el.props?.['Bolt count'] || el.props?.Count)
            + (bl.length ? row2(L('البولت ليست', 'Bolt list'), bl.map(b => `${b.mark} × ${fmt(b.qty)}`).join('، ')) + row2(L('دليفري نوت', 'DN'), [...new Set(bl.map(b => dnOf(b.dn_id)?.dn_no).filter(Boolean))].join('، ') || L('لسه ما اتشحنتش', 'not shipped yet')) : '')
          : row2('Assembly mark', mk) + row2('Part mark', el.part) + row2(L('رقم القطعة', 'Piece'), it?.piece_no) + row2(L('البروفايل', 'Profile'), it?.profile || el.props?.Profile) + row2(L('الطول mm', 'Length mm'), it?.length_mm ?? el.props?.Length)
            + row2(L('الوزن kg', 'Weight kg'), it?.weight_kg != null ? fmt(it.weight_kg, 1) + (xs.length > 1 ? ` (${L('الإجمالي', 'total')} ${fmt(xs.reduce((a, x) => a + nz(x.weight_kg), 0), 1)} × ${xs.length})` : '') : el.props?.Weight)
            + row2(L('المادة', 'Material'), it?.grade || el.props?.Material) + row2(L('التشطيب', 'Finish'), it?.finish || el.props?.Finish) + row2('Phase', it?.phase || el.props?.Phase)
            + row2(L('التصنيع', 'Fabrication'), it ? FAB_ST.map(([k, en, ar]) => `${L(ar, en)} ${it[k] === 'yes' ? '✔' + (it[k + '_at'] ? ' ' + String(it[k + '_at']).slice(5, 10) : '') : it[k] === 'na' ? '—' : '·'}`).join(' · ') + (xs.length > 1 ? ` (${xs.length} ${L('قطع', 'pcs')})` : '') : '')
            + row2('QC', it ? (Object.entries(it.qc || {}).map(([k, v]) => `${k} ${v?.st === 'ok' ? '✔' : v?.st === 'rej' ? '✖ ' + (v.note || '') : '·'} ${v?.by ? '(' + v.by + ' ' + String(v.at || '').slice(5, 10) + ')' : ''}`).join(' · ') || L('لسه ما اتفحصش', 'not inspected yet')) : '')
            + row2(L('دليفري نوت', 'DN'), dn ? `${dn.dn_no} — ${dn.dn_date || ''}${dn.recv_name ? ' — ' + L('استلمها', 'received by') + ' ' + dn.recv_name + ' ' + String(dn.recv_at || '').slice(0, 16).replace('T', ' ') : ''}` : (it ? L('لسه ما اتشحنتش', 'not shipped yet') : ''))
            + row2(L('التركيب', 'Erection'), it ? INST_ST.map(([k, en, ar]) => `${L(ar, en)} ${it[k] === 'yes' ? '✔' : '—'}`).join(' · ') : '')}</table>
        ${!it && !isBolt ? `<div class="muted">${L('المارك ده مش في ليستة الديتيلنج في البرنامج', 'This mark is not in the detailing list in the ERP')}</div>` : ''}
        <div class="vw-cb">${dn ? `<button class="btn ghost sm vw-dn">🖨 ${L('افتح الدليفري نوت', 'Open the DN')}</button>` : ''}${!isBolt && xs.length > 1 && job && hasR(['installation', 'admin', 'dept_head']) ? `<select class="vw-pin"><option value="">📌 ${L('دي أنهي قطعة؟', 'Which piece is this?')}</option>${xs.map(x => `<option value="${x.id}" ${pin?.item_id === x.id ? 'selected' : ''}>${esc(x.mark)}-${x.piece_no || 1} (${IFC_ST.find(s2 => s2[0] === itemSt(x))[2]})</option>`).join('')}</select>` : ''}</div>`;
      V.card.classList.remove('hidden'); $('.vw-cx', V.card).onclick = () => { V.card.classList.add('hidden'); viewer.select(null); };
      $('.vw-dn', V.card)?.addEventListener('click', () => printDN(dn));
      $('.vw-pin', V.card)?.addEventListener('change', async e => { const id = Number(e.target.value); if (!id) return;
        const { error } = await S.sb.from('ifc_pins').upsert({ project_no: pno, job_id: job.id, ifc_guid: el.guid, item_id: id, by_name: myName() }, { onConflict: 'job_id,ifc_guid' }); if (error) return fail(error);
        const old = pins.findIndex(p => p.ifc_guid === el.guid); if (old >= 0) pins.splice(old, 1); pins.push({ ifc_guid: el.guid, item_id: id }); color($('.vw-col', V.tools).checked); showCard(el); toast('📌 ✔'); }); };
    const partCard = pr => { const e = pr.entry, xs = byMark[String(e.mark || '').toUpperCase()] || [], it = xs[0], dn = it?.dn_id ? dnOf(it.dn_id) : null;
      const pl = items.filter(i => i.kind === 'part' && String(i.mark || '').toUpperCase() === String(pr.mark || '').toUpperCase());
      V.card.innerHTML = `<div class="vw-ch"><b class="ltr">${esc(pr.mark || pr.name || pr.type)}</b> <span class="pill gray">${L('بروفايل', 'Profile')}</span><span class="grow"></span><span class="vw-cx">✕</span></div>
        <table class="vw-tb">${row2('Part mark', pr.mark) + row2(L('البروفايل', 'Profile'), pl[0]?.profile || pr.profile) + row2(L('المادة', 'Material'), pl[0]?.grade || pr.material) + row2(L('الطول mm', 'Length mm'), pl[0]?.length_mm ?? (pr.length ? '≈ ' + fmt(pr.length) : ''))
          + row2(L('الوزن kg', 'Weight kg'), pl[0]?.weight_kg != null ? fmt(pl[0].weight_kg, 1) : '') + row2(L('العدد في البارت ليست', 'Qty in the part list'), pl.length ? fmt(pl.reduce((a, x) => a + nz(x.qty || 1), 0)) : '')
          + row2(L('جزء من الأسمبلي', 'Belongs to assembly'), e.mark) + row2(L('دليفري نوت الأسمبلي', 'Assembly DN'), dn ? `${dn.dn_no} — ${dn.dn_date || ''}` : (it ? L('لسه ما اتشحنتش', 'not shipped yet') : ''))}</table>`;
      V.card.classList.remove('hidden'); $('.vw-cx', V.card).onclick = () => { V.card.classList.add('hidden'); viewer.selectPart(null); }; };
    let mode = 'assembly';
    V.tools.insertAdjacentHTML('afterbegin', `<span class="chips vw-mode">${[['assembly', L('أسمبلي', 'Assembly')], ['part', L('بروفايل', 'Profile')], ['bolt', L('مسمار', 'Bolt')]].map(([k, t]) => `<span class="chip ${k === mode ? 'on' : ''}" data-m="${k}">${t}</span>`).join('')}</span>`);
    $$('.vw-mode .chip', V.tools).forEach(c => c.onclick = () => { mode = c.dataset.m; $$('.vw-mode .chip', V.tools).forEach(x => x.classList.toggle('on', x === c)); viewer.setMode(mode); V.card.classList.add('hidden'); });
    const pickUi = () => { const n = picked.size, w = [...picked].reduce((a, mk) => a + (byMark[mk] || []).reduce((b, i) => b + nz(i.weight_kg), 0), 0);
      const pn = $('.vw-pn', V.tools); if (pn) pn.textContent = n ? `${n} ${L('مارك', 'marks')} · ${fmt(w / 1000, 2)} t` : ''; $('.vw-prio', V.tools)?.classList.toggle('hidden', !n); color(MODE); };
    $('.vw-pick', V.tools)?.addEventListener('click', e => { pickOn = !pickOn; e.target.classList.toggle('vw-pick-on', pickOn); toast(pickOn ? L('دوس على القطع تعلّم عليها / تشيل العلامة', 'Click pieces to mark / unmark them') : L('وقفت التعليم', 'Marking off')); });
    $('.vw-flt', V.tools)?.addEventListener('click', () => {
      const marks = [...new Set(viewer.elements().map(e => String(e.mark || '').trim().toUpperCase()).filter(Boolean))];
      const pre = {}; marks.forEach(mk => { const k = (mk.match(/^[A-Z]+/) || [''])[0]; if (k) pre[k] = (pre[k] || 0) + 1; });
      const profOf = mk => (byMark[mk] || [])[0]?.profile || '', profs = [...new Set(marks.map(profOf).filter(Boolean))].sort();
      const phs = [...new Set(asm.map(i => i.phase || 1))].sort((a, b) => a - b);
      V.card.innerHTML = `<div class="vw-ch"><b>🎯 ${L('اختيار بالفلتر', 'Pick by filter')}</b><span class="grow"></span><span class="vw-cx">✕</span></div><div class="vw-fl">
        <div class="muted">${L('المارك بيبدأ بـ', 'Mark starts with')}</div><div class="chips">${Object.entries(pre).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span class="chip" data-pre="${esc(k)}">${esc(k)} <b class="num">${n}</b></span>`).join('')}</div>
        <div class="row"><input class="vw-ftx ltr" placeholder="${L('أو اكتب: C أو RF أو RF1…', 'or type: C, RF, RF1…')}" style="width:150px">
          <select class="vw-fpr"><option value="">${L('كل القطاعات', 'All profiles')}</option>${profs.map(p => `<option>${esc(p)}</option>`).join('')}</select>
          <select class="vw-fph"><option value="">${L('كل الفيزات', 'All phases')}</option>${phs.map(p => `<option value="${p}">Phase ${p}</option>`).join('')}</select></div>
        <div class="row"><button class="btn green sm vw-fadd">＋ ${L('ضيف للاختيار', 'Add')}</button><button class="btn ghost sm vw-frm">－ ${L('شيل', 'Remove')}</button><button class="btn ghost sm vw-fclr">✕ ${L('امسح الاختيار', 'Clear')}</button><span class="vw-fn muted"></span></div></div>`;
      V.card.classList.remove('hidden'); $('.vw-cx', V.card).onclick = () => V.card.classList.add('hidden');
      $$('[data-pre]', V.card).forEach(c => c.onclick = () => c.classList.toggle('on'));
      const match = () => { const ps = $$('[data-pre].on', V.card).map(c => c.dataset.pre), tx = $('.vw-ftx', V.card).value.trim().toUpperCase(), pr = $('.vw-fpr', V.card).value, ph = $('.vw-fph', V.card).value;
        return marks.filter(mk => (!ps.length || ps.includes((mk.match(/^[A-Z]+/) || [''])[0])) && (!tx || mk.startsWith(tx)) && (!pr || profOf(mk) === pr) && (!ph || (byMark[mk] || []).some(i => String(i.phase || 1) === ph))); };
      const upd = () => { $('.vw-fn', V.card).textContent = `${L('بيطابق', 'Matches')} ${match().length}`; };
      ['.vw-ftx', '.vw-fpr', '.vw-fph'].forEach(q => $(q, V.card).addEventListener('input', upd)); $$('[data-pre]', V.card).forEach(c => c.addEventListener('click', upd)); upd();
      $('.vw-fadd', V.card).onclick = () => { match().forEach(mk => picked.add(mk)); pickUi(); };
      $('.vw-frm', V.card).onclick = () => { match().forEach(mk => picked.delete(mk)); pickUi(); };
      $('.vw-fclr', V.card).onclick = () => { picked.clear(); pickUi(); }; });
    $('.vw-prio', V.tools)?.addEventListener('click', async () => { const mks = [...picked], its = mks.flatMap(mk => byMark[mk] || []).filter(i => !i.ready_ship && !i.dn_id);
      if (!its.length) return toast(L('القطع دي خلصت تصنيع أو اتشحنت — أو مش في الأسمبلي ليست', 'These pieces are finished / shipped — or not in the assembly list'), true);
      const w = its.reduce((a, i) => a + nz(i.weight_kg), 0);
      const note = await new Promise(res => { let d = false; const fin = v => { if (!d) { d = true; res(v); } };
        const m = modal({ title: `📣 ${L('أولوية للتصنيع', 'Priority to fabrication')} — ${pno}`, body: `<p><b>${mks.length}</b> ${L('مارك', 'marks')} — <b>${its.length}</b> ${L('قطعة', 'pcs')} — <b class="num">${fmt(w / 1000, 2)} t</b></p><p class="ltr muted">${esc(mks.join('، '))}</p>
          <div class="field"><label>${L('ملاحظة للتصنيع (اختياري)', 'Note to fabrication (optional)')}</label><textarea id="pr-n" rows="2"></textarea></div>`, foot: `<button class="btn red" id="pr-ok">📣 ${L('ابعت الإشعار', 'Send the notice')}</button>`, onClose: () => fin(null) });
        $('#pr-ok', m.el).onclick = () => { const v = $('#pr-n', m.el).value.trim(); fin(v); m.close(); }; }); if (note === null) return;
      const at = new Date().toISOString(), patch = { priority: true, priority_at: at, priority_by: myName(), priority_note: note || null };
      for (let k = 0; k < its.length; k += 300) { const { error } = await S.sb.from('fab_items').update(patch).in('id', its.slice(k, k + 300).map(i => i.id)); if (error) return fail(error); }
      its.forEach(i => Object.assign(i, patch));
      await notify(['fabrication', 'dept:fabrication'], `🔺 ${pno}: ${L('أولوية من مدير المشروع', 'Priority from the project manager')} — ${mks.slice(0, 15).join('، ')}${mks.length > 15 ? ' …' : ''} (${its.length} ${L('قطعة', 'pcs')} · ${fmt(w / 1000, 2)} t)${note ? ' — ' + note : ''}`, { project_no: pno, kind: 'fab' });
      await logEvent({ pcode: pno }, 'note', `🔺 ${L('أولوية للتصنيع', 'Priority to fabrication')}: ${mks.join('، ')} — ${its.length} ${L('قطعة', 'pcs')} (${myName()})${note ? ' — ' + note : ''}`);
      picked.clear(); pickUi(); const ms = $('select.vw-mode', V.tools); if (ms) ms.value = 'prio'; color('prio'); toast(L('اتبعت للتصنيع ✔ — القطع دي بقت أولوية', 'Sent to fabrication ✔ — these pieces are now priority')); });
    viewer.onPick(r => { if (pickOn && r && r.kind !== 'part' && r.entry?.mark) { const mk = String(r.entry.mark).trim().toUpperCase(); picked.has(mk) ? picked.delete(mk) : picked.add(mk); pickUi(); return; }
      if (!r) { viewer.select(null); V.card.classList.add('hidden'); return; }
      if (r.kind === 'part') { viewer.selectPart(r.part.id); partCard(r.part); } else { viewer.select(r.entry.id); showCard(r.entry); } });
  } catch (e) { V.msg('⚠ ' + (e.message || e)); console.error(e); }
}
async function cadView(row, ctx = {}) {
  const V = viewerShell(`📐 ${row.name}`);
  try { V.msg(L('بيحمّل العارض…', 'Loading the viewer…')); const RCad = await needViewer('cad');
    const bytes = await viewerBytes(row, V.msg); V.msg(L('بيفتح اللوحة…', 'Opening the drawing…'));
    const v = await RCad.open(V.stage, bytes, { name: row.name, onProgress: V.msg }); V.bg._dispose = () => v.dispose(); V.msg('');
    V.tools.innerHTML = `<input type="search" class="vw-q" placeholder="${L('دوّر في الكلام… RF5 أو C-3', 'Find text… RF5 or C-3')}"><button class="btn ghost sm vw-prev">‹</button><span class="vw-n muted"></span><button class="btn ghost sm vw-next">›</button>
      <button class="btn ghost sm vw-fit">⤢ ${L('الكل', 'Fit')}</button><button class="btn ghost sm vw-ms">📏 ${L('قياس', 'Measure')}</button><button class="btn ghost sm vw-ly">☰ ${L('الليرات', 'Layers')}</button>
      ${v.layouts().length > 1 ? `<select class="vw-lo">${v.layouts().map(n => `<option>${esc(n)}</option>`).join('')}</select>` : ''}<button class="btn ghost sm vw-pdf">🖨 PDF</button><button class="btn ghost sm vw-dl">⬇ ${L('الأصلي', 'Original')}</button>${drvA(row.path || fileRef(row))}`;
    $('.vw-fit', V.tools).onclick = () => v.fit(); $('.vw-dl', V.tools).onclick = () => downloadPath(row.path, row.name);
    $('.vw-pdf', V.tools).onclick = () => { const url = v.snapshot(); printPages(`<div style="text-align:center"><img src="${url}" style="max-width:100%;max-height:250mm"></div>`, row.name.replace(/\.\w+$/, '') + '.pdf', { lh: false }); };
    $('.vw-lo', V.tools)?.addEventListener('change', e => v.layout(e.target.value));
    let hits = [], hi = 0; const goHit = () => { if (!hits.length) { $('.vw-n', V.tools).textContent = L('مفيش', 'none'); return; } hi = (hi + hits.length) % hits.length; $('.vw-n', V.tools).textContent = `${hi + 1} / ${hits.length}`; v.zoomTo(hits[hi]); };
    let qt; $('.vw-q', V.tools).oninput = e => { clearTimeout(qt); qt = setTimeout(() => { const q = e.target.value.trim(); hits = q ? v.find(q) : []; hi = 0; if (q) goHit(); else $('.vw-n', V.tools).textContent = ''; }, 300); };
    $('.vw-prev', V.tools).onclick = () => { hi--; goHit(); }; $('.vw-next', V.tools).onclick = () => { hi++; goHit(); };
    $('.vw-ms', V.tools).onclick = e => { const on = v.measure(r => { V.card.innerHTML = `<div class="vw-ch"><b>📏 ${fmt(r.d, 1)}</b> <span class="muted">(Δx ${fmt(r.dx, 1)} — Δy ${fmt(r.dy, 1)})</span></div>`; V.card.classList.remove('hidden'); }); e.target.classList.toggle('green', on); if (!on) V.card.classList.add('hidden'); };
    $('.vw-ly', V.tools).onclick = () => { const ls = v.layers(); V.card.innerHTML = `<div class="vw-ch"><b>☰ ${L('الليرات', 'Layers')}</b><span class="grow"></span><span class="vw-cx">✕</span></div><div class="vw-ls">${ls.map((l, i) => `<label class="chk"><input type="checkbox" data-ly="${i}" ${l.on ? 'checked' : ''}> <i style="display:inline-block;width:10px;height:10px;background:${l.color}"></i> ${esc(l.name)}</label>`).join('')}</div>`;
      V.card.classList.remove('hidden'); $('.vw-cx', V.card).onclick = () => V.card.classList.add('hidden'); $$('[data-ly]', V.card).forEach(c => c.onchange = () => v.layer(ls[Number(c.dataset.ly)].name, c.checked)); };
  } catch (e) { V.msg('⚠ ' + (e.message || e) + ' — ' + L('تقدر تنزّل الملف الأصلي وتفتحه في أوتوكاد', 'you can download the original and open it in AutoCAD')); console.error(e);
    V.tools.innerHTML = `<button class="btn ghost sm">⬇ ${L('الأصلي', 'Original')}</button>${drvA(row.path || fileRef(row))}`; $('button', V.tools).onclick = () => downloadPath(row.path, row.name); }
}
// IFC / CAD files anywhere (folder viewer double-click) open in the viewers
{ const base = openFileRow; openFileRow = function (r, ...a) { const k = VIEW_EXT(String(r?.name || '').split('/').pop());
    if (k === 'ifc' || k === 'cad') return openFileView({ ...r, name: String(r.name).split('/').pop(), path: r.path || fileRef(r) }, { pno: r.pcode });
    return base(r, ...a); }; }

// 2.34.2 (N89): file lists (job / phase "الملفات") open an IFC in the 3D viewer instead of downloading it
{ const base = wireFiles; wireFiles = function (el, rows, key = 'pf') { base(el, rows, key);
    $$(`[data-${key}]`, el).forEach(a => { const f = rows[Number(a.dataset[key])]; if (!f || VIEW_EXT(String(f.name || '').split('/').pop()) !== 'ifc') return;
      a.onclick = () => openFileView({ ...f, name: String(f.name).split('/').pop(), path: f.path || fileRef(f) }, { pno: f.pcode || f.project_no });
      a.insertAdjacentHTML('afterend', ` <span class="link" data-ifcdl title="${esc(L('تنزيل الملف الأصلي', 'Download the original'))}">⬇</span>`);
      a.nextElementSibling.onclick = () => downloadPath(fileRef(f), f.name); }); }; }
// ---------- N71 project documents: PRs, POs, DNs, invoices ----------
async function capturePdf(fn, name) {
  let html = '', nm = name, o = {}; const op = printDoc, opp = printPages;
  printDoc = async (inner, n, opt) => { html = inner; nm = n || nm; o = opt || {}; }; printPages = async (inner, n, opt) => { html = inner; nm = n || nm; o = opt || {}; };
  try { await fn(); } finally { printDoc = op; printPages = opp; }
  if (!html || !window.desktop?.pdfBytes) return null;
  nm = String(nm || 'document').replace(/[\\/:*?"<>|]+/g, '-'); if (!/\.pdf$/i.test(nm)) nm += '.pdf';
  const u8 = await opp(html, nm, { ...o, bytes: true }); return u8 && u8.length ? { name: nm, u8 } : null;
}
async function pdVirtual(pno) {
  const own = pdMyFolders(), see = k => !own || own.has(k);
  const out = [];
  if (see('procurement') || see('store')) {
    const prs = await fetchAll(() => S.sb.from('purchase_requests').select('*').eq('project_no', pno).order('id')).catch(() => []);
    prs.forEach(p => out.push({ v: 'pr', folder: '🛒 ' + L('طلبات الشراء', 'Purchase requests'), no: p.pr_no, date: String(p.released_at || p.created_at || '').slice(0, 10), st: PR_ST?.[p.status] || p.status, open: async () => { const ls = await fetchAll(() => S.sb.from('pr_lines').select('*').eq('pr_id', p.id).order('sort')); return prPdf(p, ls); } }));
    const pos = await fetchAll(() => S.sb.from('v_pos').select('*').eq('project_no', pno).order('id')).catch(() => []);
    pos.forEach(p => out.push({ v: 'po', folder: '📄 ' + L('أوامر الشراء', 'Purchase orders'), no: p.po_no, date: String(p.po_date || p.created_at || '').slice(0, 10), st: `${p.supplier_name || ''} — ${p.status || ''}`, open: async () => { const ls = await fetchAll(() => S.sb.from('po_lines').select('*').eq('po_id', p.id).order('id')); return poPdf(p, ls); } }));
  }
  if (see('delivery') || see('installation') || see('store')) {
    const dns = await fetchAll(() => S.sb.from('delivery_notes').select('*').eq('project_no', pno).order('id')).catch(() => []);
    dns.forEach(d => out.push({ v: 'dn', folder: '🚚 ' + L('الدليفري نوتس', 'Delivery notes'), no: d.dn_no, date: d.dn_date || '', st: d.status === 'received' ? L('اتستلمت', 'Received') : L('في الطريق', 'On the way'), open: () => printDN(d) }));
  }
  if (see('accounts')) {
    const ivs = await fetchAll(() => S.sb.from('acc_moves').select('*').eq('project_no', pno).in('move_type', ['out_invoice', 'out_refund']).order('id')).catch(() => []);
    ivs.forEach(mv => out.push({ v: 'inv', folder: '🧾 ' + L('الفواتير', 'Invoices'), no: mv.name || ('#' + mv.id), date: mv.move_date || '', st: mv.state || '', open: async () => { if (typeof accLoad === 'function' && !ACC.partners?.length) await accLoad(); return printTaxInvoice(mv); } }));
  }
  return out;
}
{ const base = projectDocs; projectDocs = async function (pno, el) { await base(pno, el);
    const host = el || $$('.modal-bg').pop()?.querySelector('#pd-b'); if (!host) return;
    const vs = await pdVirtual(pno).catch(() => []); if (!vs.length) return;
    const groups = [...new Set(vs.map(v => v.folder))];
    host.insertAdjacentHTML('beforeend', `<div class="pd-virt"><h3 class="sec">📑 ${L('من البرنامج', 'From the ERP')}</h3>${groups.map(g => `<details><summary><b>${esc(g)}</b> <span class="muted">(${vs.filter(v => v.folder === g).length})</span></summary>
        <table class="grid"><tbody>${vs.map((v, i) => v.folder === g ? `<tr data-pv="${i}" style="cursor:pointer"><td class="ltr"><b>${esc(v.no)}</b></td><td class="num">${esc(v.date)}</td><td>${esc(v.st || '')}</td><td>🖨 PDF</td></tr>` : '').join('')}</tbody></table></details>`).join('')}
      ${window.desktop?.pdfBytes ? `<button class="btn ghost sm" id="pd-vzip">⬇ ${L('نزّلهم كلهم PDF في ZIP', 'Download them all as PDF (ZIP)')}</button>` : ''}</div>`);
    $$('[data-pv]', host).forEach(tr => tr.onclick = async () => { try { await vs[Number(tr.dataset.pv)].open(); } catch (e) { fail(e); } });
    $('#pd-vzip', host)?.addEventListener('click', async e => { const b = e.target; b.disabled = true; await needZip(); const z = new PizZip(); let n = 0;
      for (const v of vs) { b.textContent = `${++n} / ${vs.length}…`; try { const r = await capturePdf(v.open, `${v.no}.pdf`); if (r) z.file(`${v.folder.replace(/^\S+\s/, '')}/${r.name}`, r.u8); } catch (x) { console.warn(x); } }
      const blob = z.generate({ type: 'blob', compression: 'STORE' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${pno}_ERP_documents.zip`; document.body.appendChild(a); a.click(); a.remove(); b.disabled = false; b.textContent = '✔'; }); }; }

// ======================================================================
//  N65 background uploads — one queue for the whole app (IndexedDB keeps the files until they are up, so the
//  upload goes on after a restart); the user keeps working; a step that needs the files waits for them.
// ======================================================================
const UPQ = { db: null, busy: false, groups: [], cur: null, BIG: 15 * 1048576 };
function upqDb() { if (UPQ.db) return Promise.resolve(UPQ.db);
  return new Promise((res, rej) => { const r = indexedDB.open('rafco-upq', 1); r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('g')) d.createObjectStore('g', { keyPath: 'gid' }); if (!d.objectStoreNames.contains('f')) d.createObjectStore('f', { keyPath: 'fid' }); };
    r.onsuccess = () => { UPQ.db = r.result; res(UPQ.db); }; r.onerror = () => rej(r.error); }); }
async function upqTx(store, mode, fn) { const d = await upqDb(); return new Promise((res, rej) => { const t = d.transaction(store, mode), s = t.objectStore(store); let out; Promise.resolve(fn(s)).then(v => { out = v; }); t.oncomplete = () => res(out); t.onerror = () => rej(t.error); }); }
const idbReq = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function upqLoad() { const d = await upqDb(); const gs = await idbReq(d.transaction('g').objectStore('g').getAll()); UPQ.groups = gs.filter(g => g.uid === S.user?.id); return UPQ.groups; }
// files → queue; meta: { label, then: { kind, ...args } } — "then" runs when the whole group is up
async function upqAdd(pcode, folder, files, extra = {}, meta = {}) {
  const gid = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), list = [...files];
  const g = { gid, uid: S.user.id, pcode, folder, extra, label: meta.label || `${pcode} — ${folder}`, then: meta.then || null, total: list.length, bytes: list.reduce((a, f) => a + (f.size || 0), 0), done: 0, failed: [], at: Date.now(), srv: null };
  // the status row comes first: another open window can take the group as soon as it is in the queue
  try { const { data } = await S.sb.from('upload_jobs').insert({ gid, pcode, folder, job_id: extra.job_id || null, label: g.label, total: g.total, bytes: g.bytes, by_name: myName() }).select('id').single(); g.srv = data?.id || null; } catch (e) { /* status row is a nicety */ }
  const d = await upqDb();
  await new Promise((res, rej) => { const t = d.transaction(['g', 'f'], 'readwrite'); t.objectStore('g').put(g);
    list.forEach((f, i) => t.objectStore('f').put({ fid: gid + ':' + i, gid, i, name: f._rel || f.webkitRelativePath || f.name, type: f.type, blob: f, state: 'wait', tries: 0 }));
    t.oncomplete = res; t.onerror = () => rej(t.error); });
  UPQ.groups.push(g); upqPanel(); upqRun(); return g;
}
// The queue is one for all windows of the program on this computer. Only one window uploads (it holds the lock); the others show the progress
// and take over when it is closed. Two windows used to take the same file, and every file went up twice (Amro, 31 Dec).
async function upqRun() {
  if (UPQ.busy || !S.user) return; UPQ.busy = true; let show = 0;
  try { if (!navigator.locks) return await upqWork();
    show = setInterval(() => { if (!UPQ.cur) upqLoad().then(upqPanel, () => {}); }, 3000);
    let mine = false;
    try { await navigator.locks.request('rafco-upq', () => { mine = true; clearInterval(show); return upqWork(); }); }
    catch (e) { if (mine) throw e; clearInterval(show); await upqWork(); } }   // no locks here: as before
  finally { clearInterval(show); UPQ.busy = false; UPQ.cur = null; upqPanel(); }
}
// a file that was started before (window closed half way, answer lost) may be up already: use it, don't send it again
async function upqAlready(g, f) {
  const { data } = await S.sb.from('project_files').select('id,drive_id').eq('pcode', g.pcode).eq('folder', g.folder).eq('name', f.name).eq('size', f.blob.size).gte('created_at', new Date(f.sent - 60000).toISOString()).limit(1);
  if (!data?.length) return false;
  if (Object.keys(g.extra || {}).length) await S.sb.from('project_files').update(g.extra).eq('id', data[0].id);
  return true;
}
async function upqWork() {
  for (;;) { await upqLoad(); const g = UPQ.groups.find(x => x.done + x.failed.length < x.total && !x.paused); if (!g) break;
      const d = await upqDb(); const fs = (await idbReq(d.transaction('f').objectStore('f').getAll())).filter(f => f.gid === g.gid && f.state === 'wait').sort((a, b) => a.i - b.i);
      if (!fs.length) { g.done = g.total - g.failed.length; await upqTx('g', 'readwrite', s => s.put(g)); continue; }
      const f = fs[0]; UPQ.cur = { g, f }; upqPanel();
      try { const file = new File([f.blob], f.name.split('/').pop(), { type: f.type || f.blob.type }); file._rel = f.name;
        if (!(f.sent && await upqAlready(g, f))) { if (!f.sent) { f.sent = Date.now(); await upqTx('f', 'readwrite', s => s.put(f)); }
          await attachFiles(g.pcode, g.folder, [file], g.extra); }
        f.state = 'ok'; g.done++; }
      catch (e) { f.tries++; if (f.tries >= 3) { f.state = 'bad'; g.failed.push({ name: f.name, error: String(e.message || e) }); } else await new Promise(r => setTimeout(r, 2000 * f.tries)); }
      await new Promise((res, rej) => { const t = d.transaction(['g', 'f'], 'readwrite'); if (f.state === 'ok') t.objectStore('f').delete(f.fid); else t.objectStore('f').put(f); t.objectStore('g').put(g); t.oncomplete = res; t.onerror = () => rej(t.error); });
      if (g.srv) S.sb.from('upload_jobs').update({ done: g.done, failed: g.failed.length, updated_at: new Date().toISOString() }).eq('id', g.srv).then(() => {}, () => {});
      if (g.done + g.failed.length >= g.total) await upqFinish(g); upqPanel(); }
}
async function upqFinish(g) {
  if (g.srv) await S.sb.from('upload_jobs').update({ status: g.failed.length ? 'failed' : 'done', done: g.done, failed: g.failed.length, updated_at: new Date().toISOString() }).eq('id', g.srv).then(() => {}, () => {});
  if (!g.failed.length) { try { if (g.then && UPQ_THEN[g.then.kind]) await UPQ_THEN[g.then.kind](g.then, g); } catch (e) { console.warn('upq then', e); notify('user:' + S.user.id, '⚠ ' + g.label + ': ' + (e.message || e)); }
    toast(`✔ ${L('اترفع', 'Uploaded')}: ${g.label}`);
    const d = await upqDb(); await new Promise(res => { const t = d.transaction('g', 'readwrite'); t.objectStore('g').delete(g.gid); t.oncomplete = res; t.onerror = res; }); UPQ.groups = UPQ.groups.filter(x => x.gid !== g.gid); }
  else toast(`⚠ ${g.failed.length} ${L('ملف ما اترفعش', 'files failed')} — ${g.label}`, true);
}
const UPQ_THEN = {
  // detailing / design: "Issued for Review" after the files are up
  job_submit: async (t) => { const { data: j } = await S.sb.from('eng_jobs').select('*').eq('id', t.job_id).single(); if (!j || !['in_progress', 'returned'].includes(j.status)) return;
    const { error } = await S.sb.from('eng_jobs').update({ status: 'review', actual_hours: t.hours, submitted_at: new Date().toISOString() }).eq('id', j.id); if (error) throw error;
    await S.sb.from('work_hours').insert({ person_id: j.assignee || S.user.id, person_name: j.assignee_name || myName(), project_no: j.project_no, stage: t.stage, job_id: j.id, hours: t.hours, note: 'Rev' + revS(j.rev) + ' (auto)' });
    await logEvent({ pcode: j.project_no }, 'order:' + t.stage + ':review', t.hours + ' h'); toast('Issued for Review ✔ — ' + j.project_no); refreshInbox(); },
};
async function upqPending(filter) { await upqLoad().catch(() => []); return UPQ.groups.filter(g => g.done + g.failed.length < g.total && (!filter || filter(g))); }
function upqPanel() {
  let p = $('#upq'); const act = UPQ.groups.filter(g => g.done + g.failed.length < g.total || g.failed.length);
  if (!act.length) { p?.remove(); return; }
  if (!p) { p = document.createElement('div'); p.id = 'upq'; document.body.appendChild(p); }
  const pct = g => Math.round(100 * (g.done + g.failed.length) / Math.max(1, g.total));
  p.innerHTML = `<div class="upq-h">⬆ ${L('بيترفع', 'Uploading')} <span class="grow"></span><span class="upq-min">–</span></div>${act.map(g => `<div class="upq-g"><div><b>${esc(g.label)}</b> <span class="muted">${g.done}/${g.total} · ${(g.bytes / 1048576).toFixed(0)} MB</span></div>
      <div class="upq-bar"><i style="width:${pct(g)}%"></i></div>${UPQ.cur?.g.gid === g.gid ? `<div class="muted ltr" style="font-size:11px">${esc(UPQ.cur.f.name)}</div>` : ''}
      ${g.failed.length ? `<div class="neg" style="font-size:12px">⚠ ${g.failed.length} ${L('فشلوا', 'failed')} <span class="link" data-ur="${g.gid}">${L('حاول تاني', 'Retry')}</span> · <span class="link" data-ux="${g.gid}">${L('شيلهم', 'Drop')}</span></div>` : `<span class="link muted" data-uc="${g.gid}" style="font-size:12px">${L('إلغاء', 'Cancel')}</span>`}</div>`).join('')}`;
  $('.upq-min', p).onclick = () => p.classList.toggle('min');
  const drop = async (gid, onlyBad) => { const d = await upqDb(); const fs = (await idbReq(d.transaction('f').objectStore('f').getAll())).filter(f => f.gid === gid && (!onlyBad || f.state === 'bad'));
    await new Promise(res => { const t = d.transaction(['f', 'g'], 'readwrite'); fs.forEach(f => t.objectStore('f').delete(f.fid)); const g = UPQ.groups.find(x => x.gid === gid); if (g) { if (onlyBad) { g.total -= g.failed.length; g.failed = []; t.objectStore('g').put(g); } else t.objectStore('g').delete(gid); } t.oncomplete = res; t.onerror = res; });
    const g = UPQ.groups.find(x => x.gid === gid); if (g?.srv) S.sb.from('upload_jobs').update({ status: onlyBad ? 'done' : 'cancelled', updated_at: new Date().toISOString() }).eq('id', g.srv).then(() => {}, () => {});
    await upqLoad(); upqPanel(); };
  $$('[data-uc]', p).forEach(a => a.onclick = async () => { if (await confirmBox(L('تلغي رفع الملفات دي؟', 'Cancel this upload?'))) drop(a.dataset.uc); });
  $$('[data-ux]', p).forEach(a => a.onclick = () => drop(a.dataset.ux, true));
  $$('[data-ur]', p).forEach(a => a.onclick = async () => { const d = await upqDb(); const fs = (await idbReq(d.transaction('f').objectStore('f').getAll())).filter(f => f.gid === a.dataset.ur && f.state === 'bad');
    await new Promise(res => { const t = d.transaction(['f', 'g'], 'readwrite'); fs.forEach(f => { f.state = 'wait'; f.tries = 0; t.objectStore('f').put(f); }); const g = UPQ.groups.find(x => x.gid === a.dataset.ur); if (g) { g.failed = []; t.objectStore('g').put(g); } t.oncomplete = res; t.onerror = res; }); upqRun(); });
}
// closing while files are going up: ask (desktop: an in-app question; web: the browser's own)
let UPQ_CLOSE_OK = false;
window.addEventListener('beforeunload', e => { if (UPQ_CLOSE_OK) return; const act = UPQ.groups.some(g => g.done + g.failed.length < g.total); if (!act) return;
  e.preventDefault(); e.returnValue = '';
  if (window.desktop) setTimeout(async () => { if (await confirmBox(L('فيه ملفات لسه بتترفع. لو قفلت دلوقتي الرفع هيقف ويكمل لوحده لما تفتح البرنامج تاني. تقفل؟', 'Files are still uploading. If you close now they continue when you open the ERP again. Close?'))) { UPQ_CLOSE_OK = true; window.close(); } }, 50); });
// start / resume after login
{ const base = loadMaster; loadMaster = async function (...a) { const r = await base(...a); setTimeout(() => { upqLoad().then(gs => { if (gs.some(g => g.done + g.failed.length < g.total)) { toast(L('بيكمّل رفع الملفات اللي ما خلصتش', 'Resuming unfinished uploads')); upqRun(); } upqPanel(); }).catch(() => {}); }, 1500); return r; }; }
// big uploads go to the queue: the Sales order (and every attachFilesSafe), the files panels
{ const base = attachFilesSafe; attachFilesSafe = async function (pcode, folder, files, extra = {}) { const list = [...files], size = list.reduce((a, f) => a + (f.size || 0), 0);
    if (size < UPQ.BIG && list.length <= 8) return base(pcode, folder, list, extra);
    await upqAdd(pcode, folder, list, extra, { label: `${pcode} — ${FOLDER_AR?.[folder] || folder} (${list.length})` });
    toast(L('الملفات بتترفع في الخلفية — كمّل شغلك عادي', 'Files are uploading in the background — carry on')); return { ok: list.map(f => f.name), failed: [], queued: true }; }; }
{ const base = uploadFiles; uploadFiles = async function (pcode, folder, files) { const list = [...files], size = list.reduce((a, f) => a + (f.size || 0), 0);
    if (size < UPQ.BIG && list.length <= 8) return base(pcode, folder, list);
    await upqAdd(pcode, folder, list, {}, { label: `${pcode} — ${FOLDER_AR?.[folder] || folder} (${list.length})` }); toast(L('الملفات بتترفع في الخلفية — كمّل شغلك عادي', 'Files are uploading in the background — carry on')); return list.map(() => null); }; }
// the receiver sees that files are still on their way (Estimation on the order, the reviewer on the job)
async function upqRemote(pcode, jobId) { let q = S.sb.from('upload_jobs').select('*').eq('status', 'active').eq('pcode', pcode); if (jobId) q = q.eq('job_id', jobId);
  const { data } = await q.then(x => x, () => ({ data: [] })); return (data || []).filter(u => Date.now() - new Date(u.updated_at || u.created_at).getTime() < 3 * 86400000); }
{ const base = openRfq; openRfq = async function (id, tab) { await base(id, tab); const r = S.curRfq; if (!r?.pcode) return;
    const u = await upqRemote(r.pcode); if (!u.length || $('#upq-rm')) return;
    $('#page .flowbar')?.insertAdjacentHTML('afterend', `<div class="msg wait" id="upq-rm">⏳ ${L('ملفات العميل لسه بتترفع', 'Client files are still uploading')}: ${u.map(x => `${esc(x.by_name || '')} — ${x.done}/${x.total}`).join(' · ')}</div>`); }; }
{ const base = openJob; openJob = async function (j, stage) { await base(j, stage); const u = await upqRemote(j.project_no, j.id); if (!u.length) return;
    const b = lastModal().body; b?.insertAdjacentHTML('afterbegin', `<div class="msg wait">⏳ ${L('ملفات لسه بتترفع على الشغل ده', 'Files are still uploading for this job')}: ${u.map(x => `${x.done}/${x.total}`).join(' · ')}</div>`); }; }
// detailing / design "Issued for Review": big folders go to the queue and the job is issued when they are up
{ const base = openJob; openJob = async function (j, stage) { await base(j, stage); const { bg, foot } = lastModal(); const sb = foot && $('#oj-sub', foot); if (!sb || !bg) return;
    sb.addEventListener('click', async ev => {
      const ups = $$('[data-up]', bg).filter(i => i.files.length && !['assembly_list', 'part_list', 'bolt_list'].includes(i.dataset.up));
      const size = ups.reduce((a, i) => a + [...i.files].reduce((x, f) => x + f.size, 0), 0);
      const mine = await upqPending(g => g.extra?.job_id === j.id);
      if (mine.length && !ups.length) { ev.stopImmediatePropagation(); ev.preventDefault(); return toast(L('الملفات لسه بتترفع — هيتسلّم Issued for Review لوحده أول ما تخلص', 'Files are still uploading — it is issued for review by itself when they finish'), true); }
      if (size < UPQ.BIG) return;   // small: the normal way
      ev.stopImmediatePropagation(); ev.preventDefault();
      if (stage === 'detailing' && j.part === 'erec' && !(await erecSubmitCheck(j, bg))) return;
      if (stage === 'detailing' && j.part !== 'erec') { const fs = await jobFiles(j.id); if (!fs.some(f => f.kind === 'bolt_list') && !$('[data-up="bolt_list"]', bg)?.files.length) return toast(L('لازم ترفع البولت ليست (Bolt List) قبل ما تسلّم', 'Upload the Bolt List before submitting'), true);
        if (typeof weightCheck === 'function' && !(await weightCheck(j, bg))) return; }
      sb.disabled = true;
      try { // lists first (they are parsed into items), then everything else in the background
        const lists = $$('[data-up]', bg).filter(i => i.files.length && ['assembly_list', 'part_list', 'bolt_list'].includes(i.dataset.up));
        for (const inp of lists) { await attachFiles(j.project_no, stage, [...inp.files], { job_id: j.id, kind: inp.dataset.up }); await needXlsx(); const k = inp.dataset.up;
          let rows = k === 'bolt_list' ? await parseBoltList(inp.files[0]) : await parseTekla(inp.files[0], k); if (k === 'assembly_list') { const t = rows._total; rows = rows.filter(r => r.kind !== 'bolt'); rows._total = t; } await importItems(j, k, rows); }
        const hours = Math.round(nz(j.work_secs) / 36) / 100;
        for (const [n, inp] of ups.entries()) await upqAdd(j.project_no, stage, [...inp.files], { job_id: j.id, kind: inp.dataset.up },
          { label: `${j.project_no} — ${KIND_AR[inp.dataset.up] || inp.dataset.up} (${inp.files.length})`, then: n === ups.length - 1 ? { kind: 'job_submit', job_id: j.id, stage, hours } : null });
        bg.remove(); toast(L('الملفات بتترفع في الخلفية — هيتسلّم Issued for Review لوحده أول ما تخلص', 'Uploading in the background — it is issued for review by itself when the files are up'));
      } catch (e) { fail(e); sb.disabled = false; } }, true); }; }

// ======================================================================
//  N66 "ساعدنا نتحسّن 🛠" — problems & suggestions about the ERP itself (switch: app_settings.feedback_on)
// ======================================================================
const FB = { on: false, errs: [] };
const fbVer = () => (($('#ver')?.textContent || '').match(/v([\d.]+)/) || [])[1] || (window.UI_VERSION || '');
window.addEventListener('error', e => { FB.errs.push({ t: new Date().toISOString(), m: String(e.message || e.error || '').slice(0, 300), p: S.page }); FB.errs = FB.errs.slice(-10); });
window.addEventListener('unhandledrejection', e => { FB.errs.push({ t: new Date().toISOString(), m: String(e.reason?.message || e.reason || '').slice(0, 300), p: S.page }); FB.errs = FB.errs.slice(-10); });
{ const base = fail; fail = function (e, ...a) { try { FB.errs.push({ t: new Date().toISOString(), m: String(e?.message || e || '').slice(0, 300), p: S.page }); FB.errs = FB.errs.slice(-10); } catch (x) { /* */ } return base(e, ...a); }; }
const FB_ST = { new: ['ret', L('جديدة', 'New')], seen: ['gray', L('اتشافت', 'Seen')], in_progress: ['ret', L('بنشتغل عليها', 'In progress')], done: ['in', L('اتحلّت', 'Done')], rejected: ['out', L('مش هتتعمل', 'Not planned')] };
async function fbLoadFlag() { try { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'feedback_on').maybeSingle(); FB.on = data?.value === true || data?.value === 'true'; } catch (e) { FB.on = false; } fbButton(); }
function fbButton() { let b = $('#fb-fab'); const show = FB.on && S.user && ME().role !== 'pending';
  if (!show) { b?.remove(); return; } if (b) return;
  b = document.createElement('button'); b.id = 'fb-fab'; b.title = L('ساعدنا نتحسّن — مشكلة أو اقتراح على البرنامج', 'Help us improve — a problem or a suggestion'); b.innerHTML = `🛠 <span>${L('ساعدنا نتحسّن', 'Help us improve')}</span>`; document.body.appendChild(b); b.onclick = () => fbOpen(); }
async function fbShot() {   // a picture of the screen as it is now (without our own panels)
  try { if (window.desktop?.capturePage) { const u8 = await window.desktop.capturePage(); if (u8) return new Blob([u8], { type: 'image/png' }); } } catch (e) { /* */ }
  try { if (!window.html2canvas) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'viewer/html2canvas.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    const c = await html2canvas(document.body, { scale: Math.min(1.5, window.devicePixelRatio || 1), logging: false, useCORS: true, ignoreElements: el => ['fb-fab', 'upq'].includes(el.id) || el.classList?.contains('modal-bg') });
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85)); } catch (e) { console.warn('shot', e); return null; }
}
async function fbOpen() {
  const page = S.page, title = PAGES[page]?.t || document.title, shot0 = await fbShot(); let shot = shot0;
  const m = modal({ wide: true, title: `🛠 ${L('ساعدنا نتحسّن', 'Help us improve')}`, body: `<p class="muted">${L('شفت مشكلة في البرنامج أو عندك فكرة تخليه أحسن؟ اكتبها هنا — بتوصل للمدير على طول، وهتعرف حصل فيها إيه.', 'Found a problem or have an idea? Write it here — it goes straight to the CEO and you will see what happens to it.')}</p>
    <div class="chips fb-k"><span class="chip on" data-k="problem">🐞 ${L('مشكلة', 'Problem')}</span><span class="chip" data-k="suggestion">💡 ${L('اقتراح', 'Suggestion')}</span></div>
    <div class="field"><textarea id="fb-t" rows="5" placeholder="${L('اكتب اللي حصل أو فكرتك… (إيه اللي عملته، وإيه اللي كنت متوقعه)', 'What happened or your idea… (what you did and what you expected)')}"></textarea></div>
    <div class="fb-shot"><div class="fb-img">${shot ? `<img id="fb-i">` : `<div class="muted">${L('مفيش صورة', 'No picture')}</div>`}</div>
      <div class="fb-sa"><label class="chk"><input type="checkbox" id="fb-use" ${shot ? 'checked' : ''}> ${L('ابعت صورة الشاشة', 'Send the screenshot')}</label>
      <label class="btn ghost sm">📎 ${L('صورة تانية', 'Another picture')}<input type="file" id="fb-f" accept="image/*" hidden></label><div class="muted" style="font-size:12px">${L('أو الصق صورة هنا (Ctrl+V)', 'or paste a picture (Ctrl+V)')}</div></div></div>
    <div class="muted" style="font-size:12px">${L('بيتبعت معاها تلقائي', 'Sent with it automatically')}: ${esc(title)} — ${esc(ME().full_name || '')} (${esc(ROLE_AR?.[ME().role] || ME().role)}) — v${esc(fbVer())}</div>
    <h3 class="sec">${L('اللي بعته قبل كده', 'What you sent before')}</h3><div id="fb-mine"><div class="loading">…</div></div>`,
    foot: `<button class="btn green" id="fb-ok">📨 ${L('ابعت', 'Send')}</button>` });
  let kind = 'problem'; $$('.fb-k .chip', m.el).forEach(c => c.onclick = () => { kind = c.dataset.k; $$('.fb-k .chip', m.el).forEach(x => x.classList.toggle('on', x === c)); });
  const paint = () => { const i = $('#fb-i', m.el) || ($('.fb-img', m.el).innerHTML = '<img id="fb-i">', $('#fb-i', m.el)); if (shot) { i.src = URL.createObjectURL(shot); $('#fb-use', m.el).checked = true; } };
  if (shot) paint();
  $('#fb-f', m.el).onchange = e => { if (e.target.files[0]) { shot = e.target.files[0]; paint(); } };
  m.el.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(x => /^image\//.test(x.type)); if (f) { shot = f; paint(); } });
  $('#fb-ok', m.el).onclick = async () => { const body = $('#fb-t', m.el).value.trim(); if (body.length < 3) return toast(L('اكتب المشكلة أو الاقتراح', 'Write the problem or suggestion'), true);
    const b = $('#fb-ok', m.el); b.disabled = true;
    try { const { data, error } = await S.sb.from('feedback').insert({ kind, body, page, page_title: title, app_ver: fbVer() || null, platform: window.desktop ? 'desktop' : (/Mobi/i.test(navigator.userAgent) ? 'mobile-web' : 'web'), errors: FB.errs.slice(-5),
        user_id: S.user.id, user_name: ME().full_name || ME().email, role: ME().role, dept: ME().dept || null }).select().single(); if (error) throw error;
      if (shot && $('#fb-use', m.el).checked) { const path = `${S.user.id}/${data.id}.${/png/.test(shot.type) ? 'png' : 'jpg'}`;
        const { error: e2 } = await S.sb.storage.from('feedback').upload(path, shot, { upsert: true, contentType: shot.type || 'image/jpeg' }); if (!e2) await S.sb.rpc('fb_set_shot', { p_id: data.id, p_path: path }).then(() => {}, () => {}); }   // the writer has no right to change an entry directly
      await notify('ceo', `🛠 ${kind === 'problem' ? L('مشكلة', 'Problem') : L('اقتراح', 'Suggestion')} ${L('من', 'from')} ${ME().full_name || ''} #${data.id}`, { kind: 'fb', ref: data.id });
      m.close(); toast(L('وصلت ✔ — شكراً، هتلاقي ردنا هنا', 'Sent ✔ — thank you, the answer shows here'));
    } catch (e) { fail(e); b.disabled = false; } };
  const { data: mine } = await S.sb.from('feedback').select('*').eq('user_id', S.user.id).order('id', { ascending: false }).limit(50); const un = await fbUnread(mine || []).catch(() => ({}));
  $('#fb-mine', m.el).innerHTML = (mine || []).length ? (mine || []).map(f => `<div class="fb-row" data-fm="${f.id}" style="cursor:pointer"><span class="pill ${FB_ST[f.status || 'new'][0]}">${FB_ST[f.status || 'new'][1]}</span> <b>${f.kind === 'problem' ? '🐞' : '💡'}</b> ${esc(f.body.slice(0, 140))} <span class="muted num">${esc(String(f.created_at).slice(0, 10))}</span>${fbNew(un[f.id])} <span class="link">${L('افتح الشات', 'Open the chat')}</span>${f.ceo_note ? `<div class="msg wait">💬 ${esc(f.ceo_note)}</div>` : ''}</div>`).join('') : `<div class="muted">${L('لسه ما بعتش حاجة', 'Nothing yet')}</div>`;
  $$('[data-fm]', m.el).forEach(d => d.onclick = () => { m.close(); fbOpenOne(mine.find(f => f.id === Number(d.dataset.fm))); });
}
PAGES.feedback = { t: 'ساعدنا نتحسّن', ico: '🛠', g: 'admin', admin: true, r: async () => pageFeedback() };
async function pageFeedback(st = '') {
  const { data: on } = await S.sb.from('app_settings').select('value').eq('key', 'feedback_on').maybeSingle(); const isOn = on?.value === true || on?.value === 'true';
  const { data: all, error } = await S.sb.from('feedback').select('*').order('id', { ascending: false }); if (error) return fail(error);
  const un = await fbUnread(all).catch(() => ({})), rows = all.filter(r => !st || (st === 'unread' ? un[r.id] : r.status === st));
  $('#page').innerHTML = `<div class="page-head"><h1>🛠 ${L('ساعدنا نتحسّن', 'Help us improve')}</h1><div class="grow"></div>
      <label class="chk" style="font-size:15px"><input type="checkbox" id="fb-on" ${isOn ? 'checked' : ''}> ${L('الزرار ظاهر لكل الموظفين', 'The button is visible to everyone')}</label></div>
    <div class="msg ${isOn ? 'in' : 'wait'}">${isOn ? L('مفتوح — كل الموظفين شايفين زرار "🛠 ساعدنا نتحسّن"', 'On — everyone sees the "🛠 Help us improve" button') : L('مقفول — محدش شايف الزرار. افتحه بعد السيمينار.', 'Off — nobody sees the button. Turn it on after the seminar.')}</div>
    <div class="chips">${[['', L('الكل', 'All')], ['unread', '💬 ' + L('رسايل مقرتهاش', 'Unread messages')], ...Object.entries(FB_ST).map(([k, v]) => [k, v[1]])].map(([k, t]) => `<span class="chip ${k === st ? 'on' : ''}" data-fs="${k}">${t} ${k ? `(${all.filter(r => k === 'unread' ? un[r.id] : r.status === k).length})` : ''}</span>`).join('')}</div>
    <div id="fb-g"></div>`;
  $('#fb-on').onchange = async e => { const { error } = await S.sb.from('app_settings').upsert({ key: 'feedback_on', value: e.target.checked, updated_at: new Date().toISOString() }); if (error) return fail(error); FB.on = e.target.checked; fbButton(); pageFeedback(st); };
  $$('[data-fs]').forEach(c => c.onclick = () => pageFeedback(c.dataset.fs));
  grid($('#fb-g'), { rows, footer: false, onRow: r => fbOpenOne(r, () => pageFeedback(st)), cols: [{ key: 'id', label: '#', num: true }, { key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 16).replace('T', ' '))}</span>` },
    { key: 'kind', label: L('النوع', 'Type'), f: r => r.kind === 'problem' ? '🐞 ' + L('مشكلة', 'Problem') : '💡 ' + L('اقتراح', 'Suggestion') }, { key: 'user_name', label: L('من', 'From') }, { key: 'role', label: L('الدور', 'Role'), f: r => esc(ROLE_AR?.[r.role] || r.role || '') },
    { key: 'page_title', label: L('الصفحة', 'Page') }, { key: 'body', label: L('الكلام', 'Text'), f: r => esc(String(r.body).slice(0, 120)) + fbNew(un[r.id]) }, { key: 'shot_path', label: '📷', f: r => r.shot_path ? '📷' : '' },
    { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${FB_ST[r.status || 'new'][0]}">${FB_ST[r.status || 'new'][1]}</span>` }] });
}
// the picture of an entry; older ones were uploaded without being linked, so look for the file by the number of the entry
async function fbPic(path) { if (!path) return ''; const { data } = await S.sb.storage.from('feedback').download(path).then(x => x, () => ({})); return data ? URL.createObjectURL(data) : ''; }
async function fbShotUrl(r) { if (r.shot_path) return fbPic(r.shot_path);
  try { const { data } = await S.sb.storage.from('feedback').list(r.user_id, { search: r.id + '.' }); const f = (data || []).find(x => new RegExp(`^${r.id}\\.(png|jpg)$`).test(x.name)); return f ? fbPic(`${r.user_id}/${f.name}`) : ''; } catch (e) { return ''; } }
// messages the other side wrote and this user has not opened: { entry: count }
async function fbUnread(rows) { const by = {}; if (!rows.length) return by;
  const { data } = await S.sb.from('feedback_msgs').select('id,fb_id,from_ceo').in('fb_id', rows.map(r => r.id)).order('id', { ascending: false }).limit(1000);
  (data || []).forEach(m => { const r = rows.find(x => x.id === m.fb_id), mine = r.user_id === S.user.id; if (mine === m.from_ceo && m.id > nz(mine ? r.writer_seen : r.ceo_seen)) by[r.id] = (by[r.id] || 0) + 1; }); return by; }
const fbNew = n => n ? ` <span class="pill out fb-new">💬 ${n} ${L('جديد', 'new')}</span>` : '';
// how many answers wait for this user, on the round button
async function fbBadge() { const b = $('#fb-fab'); if (!b || !S.user) return;
  try { const { data } = await S.sb.from('feedback').select('id,user_id,writer_seen').eq('user_id', S.user.id).order('id', { ascending: false }).limit(50); const n = Object.values(await fbUnread(data || [])).reduce((a, x) => a + x, 0);
    let i = $('#fb-n'); b.classList.toggle('has-new', !!n); if (!n) return i?.remove(); if (!i) { i = document.createElement('b'); i.id = 'fb-n'; b.appendChild(i); } i.textContent = n; } catch (e) { console.warn('fb badge', e); } }
// one entry: its full text and picture, and the chat between its writer and the CEO
async function fbOpenOne(r, after) {
  const boss = isCEO(), mine = r.user_id === S.user.id, img = await fbShotUrl(r);
  if (boss && r.status === 'new') { await S.sb.from('feedback').update({ status: 'seen', updated_at: new Date().toISOString() }).eq('id', r.id); r.status = 'seen'; }
  let timer = null, last = 0, pic = null; const urls = {};
  const m = modal({ wide: true, title: `🛠 #${r.id} — ${r.user_name || ''}`, onClose: () => { clearInterval(timer); fbBadge(); after && after(); }, body: `<div class="muted">${esc(r.page_title || r.page || '')} — v${esc(r.app_ver || '')} — ${esc(r.platform || '')} — ${esc(dtShort(r.created_at))}${boss ? '' : ` <span class="pill ${FB_ST[r.status || 'new'][0]}">${FB_ST[r.status || 'new'][1]}</span>`}</div>
      <p dir="auto" class="fb-body">${esc(r.body)}</p>${img ? `<img src="${img}" class="fb-pic" id="fo-img" title="${L('دوس عليها تكبر', 'Click to enlarge')}">` : ''}
      ${boss && (r.errors || []).length ? `<details><summary class="muted">${L('أخطاء البرنامج قبلها', 'App errors before it')}</summary><pre class="ltr" style="white-space:pre-wrap;font-size:12px">${esc(r.errors.map(e => `${e.t} [${e.p}] ${e.m}`).join('\n'))}</pre></details>` : ''}
      ${boss ? `<div class="field" style="max-width:260px;margin-top:8px"><label>${L('الحالة', 'Status')}</label><select id="fo-s">${Object.entries(FB_ST).map(([k, v]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${v[1]}</option>`).join('')}</select></div>` : ''}
      <h3 class="sec">💬 ${L('الشات', 'Chat')} <span class="muted" style="font-size:12px;font-weight:400">${L('بين صاحب الرسالة والمدير بس', 'between the writer and the CEO only')}</span></h3>
      <div class="fb-chat" id="fo-c"></div>
      <div class="fb-say"><textarea id="fo-t" rows="2" dir="auto" maxlength="8000" placeholder="${L('اكتب رسالتك… (Ctrl+Enter يبعت)', 'Write a message… (Ctrl+Enter sends)')}"></textarea>
        <label class="btn ghost sm">📎 ${L('صورة', 'Picture')}<input type="file" id="fo-f" accept="image/png,image/jpeg" hidden></label><button class="btn green" id="fo-send">📨 ${L('ابعت', 'Send')}</button></div><div class="muted" id="fo-fn"></div>` });
  const box = $('#fo-c', m.el), big = u => { const v = modal({ wide: true, title: `#${r.id}`, body: '<img style="max-width:100%">' }); $('img', v.el).src = u; };
  if (img) $('#fo-img', m.el).onclick = () => big(img);
  const bubble = (me, who, at, text, id) => `<div class="fb-m ${me ? 'me' : ''}"><div class="fb-mh">${esc(who)} · ${esc(dtShort(at))}</div><div dir="auto" class="fb-mt">${esc(text)}</div>${id ? `<img class="fb-pic" data-mp="${id}" alt="📷">` : ''}</div>`;
  const load = async first => {
    const { data, error } = await S.sb.from('feedback_msgs').select('*').eq('fb_id', r.id).order('id'); if (error) { if (first) fail(error); return; }
    if (!document.body.contains(box)) return clearInterval(timer);
    const top = data.length ? data[data.length - 1].id : 0; if (!first && top === last) return;
    const low = first || box.scrollHeight - box.scrollTop - box.clientHeight < 60; last = top;
    box.innerHTML = (r.ceo_note ? bubble(boss && !mine, L('رد المدير', 'CEO'), r.updated_at, r.ceo_note) : '') + data.map(x => bubble(x.user_id === S.user.id, x.from_ceo ? `${x.user_name || ''} (CEO)` : x.user_name || '', x.created_at, x.body, x.file_path ? x.id : 0)).join('') || `<div class="muted">${L('لسه مفيش رسايل', 'No messages yet')}</div>`;
    for (const x of data.filter(y => y.file_path)) { const i = $(`[data-mp="${x.id}"]`, box); urls[x.id] = urls[x.id] || await fbPic(x.file_path); if (urls[x.id]) { i.src = urls[x.id]; i.onclick = () => big(urls[x.id]); } }
    if (low) box.scrollTop = box.scrollHeight;
    if (top) await S.sb.rpc('fb_read', { p_id: r.id, p_msg: top }).then(() => {}, () => {}); };
  const name = () => { $('#fo-fn', m.el).textContent = pic ? `📎 ${pic.name || L('صورة', 'Picture')}` : ''; };
  $('#fo-f', m.el).onchange = e => { pic = e.target.files[0] || null; name(); };
  m.el.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(x => /^image\/(png|jpeg)$/.test(x.type)); if (f) { pic = f; name(); } });
  const send = async () => { const t = $('#fo-t', m.el), body = t.value.trim(); if (!body && !pic) return toast(L('اكتب الرسالة', 'Write the message'), true);
    try { let file_path = null; if (pic) { file_path = `${S.user.id}/m${r.id}_${Date.now()}.${/png/.test(pic.type) ? 'png' : 'jpg'}`; const { error: e1 } = await S.sb.storage.from('feedback').upload(file_path, pic, { contentType: pic.type }); if (e1) throw e1; }
      const { error } = await S.sb.from('feedback_msgs').insert({ fb_id: r.id, user_id: S.user.id, body, file_path }); if (error) throw error;
      t.value = ''; pic = null; $('#fo-f', m.el).value = ''; name(); box.scrollTop = box.scrollHeight; await load(); } catch (e) { fail(e); } };
  $('#fo-send', m.el).onclick = send; $('#fo-t', m.el).onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.repeat) { e.preventDefault(); $('#fo-send', m.el).click(); } };
  if (boss) $('#fo-s', m.el).onchange = async e => { const st = e.target.value; const { error } = await S.sb.from('feedback').update({ status: st, updated_at: new Date().toISOString() }).eq('id', r.id); if (error) { e.target.value = r.status; return fail(error); }
    r.status = st; toast('✔'); if (r.user_id && !mine) await notify('user:' + r.user_id, `🛠 ${L('ملاحظتك على البرنامج', 'Your note on the ERP')} #${r.id}: ${FB_ST[st][1]}`, { kind: 'fb', ref: r.id }); };
  await load(true); timer = setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 7000);
}
// a notice about an entry opens the entry itself
NOTICE_OPEN.fb = async n => { const { data } = await S.sb.from('feedback').select('*').eq('id', Number(n.ref)).maybeSingle(); if (!data) return toast(L('الرسالة مش موجودة', 'The entry was not found'), true);
  if (isCEO() && S.page !== 'feedback') await go('feedback'); return fbOpenOne(data, () => { if (S.page === 'feedback') pageFeedback(); }); };
{ const base = loadMaster; loadMaster = async function (...a) { const r = await base(...a); fbLoadFlag().then(fbBadge); clearInterval(S._fbT); S._fbT = setInterval(() => { if (!document.hidden) fbBadge(); }, 60000); return r; }; }
