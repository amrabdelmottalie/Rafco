/* RAFCO ERP 2.0 — round 4, part B: QA/QC module (note 6), Maintenance module (note 7),
   store custody with signed forms and monthly checks (note 24), factory machines as custody (note 25). */
'use strict';
Object.assign(ROLE_AR, { qa: 'مدير الجودة QA/QC', maintenance: 'مدير الصيانة', fleet: 'مسؤول التحركات' });
Object.assign(EN, { 'مدير الجودة QA/QC': 'QA/QC manager', 'مدير الصيانة': 'Maintenance manager', 'مسؤول التحركات': 'Fleet head', 'الجودة QA/QC': 'QA / QC', 'الصيانة': 'Maintenance', 'التحركات': 'Fleet' });
Object.assign(DEPTS, { qa: 'الجودة QA/QC', maintenance: 'الصيانة', fleet: 'التحركات' });
MODULES.qa = { ar: 'الجودة QA/QC', en: 'QA / QC', ico: '🧪', color: '#0369a1', roles: ['qa', 'pm'], soon: [] };
MODULES.mnt = { ar: 'الصيانة', en: 'Maintenance', ico: '🔧', color: '#4d7c0f', roles: ['maintenance', 'storekeeper'], soon: [] };
const qaCan = () => ['qa', 'admin'].includes(ME().role);

// ======================================================================
//  B1. QA / QC
// ======================================================================
const QA_KINDS = { material: ['Material Submittal', 'تقديم المواد'], technical: ['Technical Submittal', 'التقديم الفني'], method: ['Method Statement', 'طريقة التنفيذ'], itp: ['ITP — Inspection & Test Plan', 'خطة الفحص والاختبار'], finishing: ['Finishing system (galvanizing / painting)', 'نظام التشطيب (جلفنة / دهان)'] };
const QA_ST = { required: [L('مطلوب', 'Required'), 'gray'], in_progress: [L('شغالين عليه', 'In progress'), 'ret'], ready: [L('جاهز — عند مدير المشروع', 'Ready — with the PM'), 'ret'], sent: [L('اتبعت للعميل', 'Sent to client'), 'ret'],
  A: ['Code A', 'in'], B: ['Code B', 'in'], C: [L('Code C — ريفيجن جديدة', 'Code C — new revision'), 'out'], not_needed: [L('مش مطلوب', 'Not needed'), 'gray'] };
const qaLabel = k => L(QA_KINDS[k]?.[1] || k, QA_KINDS[k]?.[0] || k);
const qaLast = docs => { const m = {}; docs.forEach(d => { if (!m[d.kind] || d.rev > m[d.kind].rev || (d.rev === m[d.kind].rev && d.id > m[d.kind].id)) m[d.kind] = d; }); return m; };
// the reference bar shown on top of a project in detailing / fabrication
async function qaBar(pno) {
  const docs = await fetchAll(() => S.sb.from('qa_docs').select('*').eq('project_no', pno).order('id')).catch(() => []); if (!docs.length) return '';
  const last = Object.values(qaLast(docs)).filter(d => d.status !== 'not_needed');
  const fin = last.find(d => d.kind === 'finishing')?.finishing;
  return `<div class="qa-bar"><b>🧪 QA/QC</b>${last.map(d => `<span class="pill ${QA_ST[d.status][1]}" data-qad="${d.id}" style="cursor:pointer">${esc(QA_KINDS[d.kind]?.[0].split(' —')[0] || d.kind)} Rev${d.rev}: ${esc(QA_ST[d.status][0])}</span>`).join('')}
    ${fin ? `<span class="muted">${esc(fin.system === 'galvanizing' ? 'Galvanizing' : 'Painting')} ${esc(fin.type || '')}${fin.total_dft ? ' — DFT ' + esc(fin.total_dft) + ' µm' : ''}</span>` : ''}</div>`;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-qad]'); if (!b) return; S.sb.from('qa_docs').select('*').eq('id', Number(b.dataset.qad)).single().then(({ data }) => data && qaDocModal(data, () => {}, true)); });
async function qaPanel(el, pno) {
  const [{ data: p }, docs] = await Promise.all([S.sb.from('projects').select('*').eq('project_no', pno).maybeSingle(), fetchAll(() => S.sb.from('qa_docs').select('*').eq('project_no', pno).order('kind').order('rev'))]);
  const pm = can.pm(), qa = qaCan(), last = qaLast(docs), redraw = () => qaPanel(el, pno);
  if (!p?.qa_started_at) { el.innerHTML = `<div class="card"><p>${L('مرحلة الجودة لسه ما بدأتش للمشروع ده.', 'The QA/QC stage has not started for this project.')}</p>
      ${pm ? `<button class="btn green" id="qa-st">▶ ${L('ابدأ QA — بلّغ مدير الجودة', 'Start QA — notify the QA manager')}</button>` : ''}</div>`;
    const b = $('#qa-st', el); if (b) b.onclick = async () => { const { error } = await S.sb.from('projects').update({ qa_started_at: new Date().toISOString() }).eq('project_no', pno); if (error) return fail(error);
      await logEvent({ pcode: pno }, 'qa:started', ''); await notify('qa', `🧪 ${pno} — ${pname(pno)}: ${L('مدير المشروع بدأ مرحلة الجودة — حدد المستندات المطلوبة', 'the PM started QA/QC — choose the required documents')}`, { project_no: pno, kind: 'qa' }); redraw(); };
    return; }
  el.innerHTML = `<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>🧪 QA/QC</b><span class="muted">${L('بدأت', 'Started')} ${esc(String(p.qa_started_at).slice(0, 10))}</span><div class="grow"></div>
      ${qa ? `<button class="btn ghost sm" id="qa-pick">☑ ${L('المستندات المطلوبة', 'Required documents')}</button>` : ''}</div>
      ${!docs.length ? `<div class="msg wait">${L('مدير الجودة لسه ما حددش المستندات المطلوبة.', 'The QA manager has not chosen the required documents yet.')}</div>` : ''}
    <table class="grid"><thead><tr><th>${L('المستند', 'Document')}</th><th>Rev</th><th>${L('الحالة', 'Status')}</th><th>${L('أعدّه', 'Prepared by')}</th><th>${L('اتبعت', 'Sent')}</th><th></th></tr></thead><tbody>
    ${Object.values(last).sort((a, b) => Object.keys(QA_KINDS).indexOf(a.kind) - Object.keys(QA_KINDS).indexOf(b.kind)).map(d => `<tr data-qd="${d.id}" style="cursor:pointer"><td><b>${esc(qaLabel(d.kind))}</b>${d.title ? ' — ' + esc(d.title) : ''}</td><td class="num">${d.rev}</td>
      <td><span class="pill ${QA_ST[d.status][1]}">${esc(QA_ST[d.status][0])}</span></td><td>${esc(d.prepared_by_name || '')}</td><td class="num">${esc(String(d.sent_at || '').slice(0, 10))}</td><td class="link">${L('فتح', 'Open')}</td></tr>`).join('')}</tbody></table></div>`;
  $$('[data-qd]', el).forEach(tr => tr.onclick = () => qaDocModal(docs.find(d => d.id === Number(tr.dataset.qd)), redraw));
  const pk = $('#qa-pick', el); if (pk) pk.onclick = () => { const m = modal({ title: L('المستندات المطلوبة للمشروع', 'Documents required for the project'), body: Object.entries(QA_KINDS).map(([k]) => `<div><label class="chk"><input type="checkbox" data-k="${k}" ${last[k] && last[k].status !== 'not_needed' ? 'checked' : ''}> ${esc(qaLabel(k))}</label></div>`).join(''),
    foot: `<button class="btn green" id="qk-ok">${L('حفظ', 'Save')}</button>` });
    $('#qk-ok', m.el).onclick = async () => { for (const x of $$('[data-k]', m.el)) { const k = x.dataset.k, d = last[k];
        if (x.checked && !d) await S.sb.from('qa_docs').insert({ project_no: pno, kind: k, rev: 0, status: 'required' });
        else if (x.checked && d?.status === 'not_needed') await S.sb.from('qa_docs').update({ status: 'required' }).eq('id', d.id);
        else if (!x.checked && d && ['required', 'in_progress'].includes(d.status)) await S.sb.from('qa_docs').update({ status: 'not_needed' }).eq('id', d.id); }
      m.close(); redraw(); }; };
}
function finishingForm(f) {
  f = f || { system: 'painting', type: '', coats: [{ coat: 'Primer', product: '', dft: '' }, { coat: 'Top coat', product: '', dft: '' }] };
  return `<div class="form-grid"><div class="field"><label>${L('النظام', 'System')}</label><select id="fn-s"><option value="painting">Painting</option><option value="galvanizing" ${f.system === 'galvanizing' ? 'selected' : ''}>Hot-dip galvanizing</option><option value="duplex" ${f.system === 'duplex' ? 'selected' : ''}>Galvanizing + painting</option></select></div>
    <div class="field span2"><label>${L('النوع / المواصفة', 'Type / standard')}</label><input id="fn-t" value="${esc(f.type || '')}" placeholder="e.g. ISO 12944 C4-H / ASTM A123"></div></div>
    <table class="lines"><thead><tr><th>${L('الطبقة', 'Coat')}</th><th>${L('المنتج', 'Product')}</th><th>DFT µm</th><th></th></tr></thead><tbody id="fn-c">${(f.coats || []).map((c, i) => `<tr><td><input data-fc="${i}:coat" value="${esc(c.coat)}"></td><td><input data-fc="${i}:product" value="${esc(c.product || '')}"></td><td><input type="number" data-fc="${i}:dft" value="${esc(c.dft || '')}" style="width:90px"></td><td><span class="del-line" data-fx="${i}">✕</span></td></tr>`).join('')}</tbody></table>
    <button class="btn ghost sm" id="fn-add">+ ${L('طبقة', 'Coat')}</button> <b>${L('إجمالي الـ DFT', 'Total DFT')}: <span id="fn-tot" class="num">${fmt((f.coats || []).reduce((a, c) => a + nz(c.dft), 0), 0)}</span> µm</b>`;
}
function finishingRead(el, cur) {
  const coats = []; $$('[data-fc]', el).forEach(x => { const [i, k] = x.dataset.fc.split(':'); (coats[i] = coats[i] || {})[k] = x.value.trim(); });
  const c = coats.filter(x => x && (x.coat || x.product)); return { system: $('#fn-s', el).value, type: $('#fn-t', el).value.trim(), coats: c, total_dft: c.reduce((a, x) => a + nz(x.dft), 0) };
}
async function qaDocModal(d, after, view) {
  const fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('kind', 'qa').eq('job_id', d.id).order('id')).catch(() => []);
  const qa = qaCan() && !view, pm = can.pm() && !view;
  const m = modal({ wide: true, title: `🧪 ${qaLabel(d.kind)} — ${d.project_no} — Rev${d.rev}`, body: `<p><span class="pill ${QA_ST[d.status][1]}">${esc(QA_ST[d.status][0])}</span> ${d.prepared_by_name ? '— ' + esc(d.prepared_by_name) : ''}</p>
      <div class="form-grid"><div class="field span2"><label>${L('العنوان', 'Title')}</label><input id="qd-t" value="${esc(d.title || '')}" ${qa ? '' : 'disabled'}></div></div>
      ${d.kind === 'finishing' ? `<h3 class="sec">${L('نظام التشطيب', 'Finishing system')}</h3><div id="qd-fin">${finishingForm(d.finishing)}</div>` : ''}
      <h3 class="sec">${L('الملفات', 'Files')}</h3><div id="qd-f">${filesHtml(fs, 'qf')}</div>${qa && ['required', 'in_progress', 'ready'].includes(d.status) ? `<input type="file" id="qd-up" multiple>` : ''}
      ${d.client_comments ? `<div class="msg wait">${L('كومنتات العميل', 'Client comments')}: ${esc(d.client_comments)}</div>` : ''}
      <div class="field"><label>${L('ملاحظات', 'Notes')}</label><textarea id="qd-n" rows="2" ${qa || pm ? '' : 'disabled'}>${esc(d.notes || '')}</textarea></div>`,
    foot: `${qa && ['required', 'in_progress'].includes(d.status) ? `<button class="btn ghost" id="qd-save">${L('حفظ', 'Save')}</button><button class="btn green" id="qd-ready">✔ ${L('جاهز — ابعته لمدير المشروع', 'Ready — send to the PM')}</button>` : ''}
      ${pm && d.status === 'ready' ? `<button class="btn green" id="qd-sent">📤 ${L('اتبعت للعميل', 'Sent to client')}</button>` : ''}
      ${pm && d.status === 'sent' ? ['A', 'B', 'C'].map(c => `<button class="btn ${c === 'C' ? 'red' : 'green'}" data-code="${c}">Code ${c}</button>`).join('') : ''}${isCEO() ? ceoBtn('qa_docs', d.id) : ''}` });
  wireFiles(m.el, fs, 'qf');
  const fin = $('#qd-fin', m.el); if (fin) { const rd = () => { $('#fn-tot', m.el).textContent = fmt(finishingRead(m.el).total_dft, 0); };
    fin.addEventListener('input', rd);
    fin.addEventListener('click', e => { if (e.target.closest('#fn-add')) { const f = finishingRead(m.el); f.coats.push({ coat: '', product: '', dft: '' }); fin.innerHTML = finishingForm(f); return; }
      const x = e.target.closest('[data-fx]'); if (!x) return; const f = finishingRead(m.el); f.coats.splice(Number(x.dataset.fx), 1); fin.innerHTML = finishingForm(f); }); }
  const save = async (extra = {}) => { const patch = { title: $('#qd-t', m.el).value.trim() || null, notes: $('#qd-n', m.el).value.trim() || null, ...extra };
    if (fin && qa) patch.finishing = finishingRead(m.el);
    const up = $('#qd-up', m.el); if (up && up.files.length) await attachFiles(d.project_no, 'qa', [...up.files], { kind: 'qa', job_id: d.id });
    const { error } = await S.sb.from('qa_docs').update(patch).eq('id', d.id); if (error) throw error; };
  const on = (s, f) => { const b = $(s, m.el); if (b) b.onclick = async () => { try { await f(); m.close(); refreshInbox(); after(); } catch (e) { fail(e); } }; };
  on('#qd-save', () => save({ status: d.status === 'required' ? 'in_progress' : d.status, prepared_by_name: myName() }));
  on('#qd-ready', async () => { if (!fs.length && !($('#qd-up', m.el)?.files.length) && d.kind !== 'finishing') throw new Error(L('ارفع ملف المستند', 'Attach the document file'));
    await save({ status: 'ready', prepared_by_name: myName() }); await logEvent({ pcode: d.project_no }, 'qa:ready', `${qaLabel(d.kind)} Rev${d.rev}`);
    await notify('pm', `🧪 ${d.project_no}: ${qaLabel(d.kind)} Rev${d.rev} ${L('جاهز — ابعته للعميل', 'is ready — send it to the client')}`, { project_no: d.project_no, kind: 'pm' }); });
  on('#qd-sent', async () => { await save({ status: 'sent', sent_at: new Date().toISOString() }); await logEvent({ pcode: d.project_no }, 'qa:sent', `${qaLabel(d.kind)} Rev${d.rev}`); });
  $$('[data-code]', m.el).forEach(b => b.onclick = async () => { const c = b.dataset.code; let cm = '';
    if (c !== 'A') { cm = await prompt2(L('كومنتات العميل', 'Client comments'), ''); if (cm === null) return; }
    try { await S.sb.from('qa_docs').update({ status: c, coded_at: new Date().toISOString(), client_comments: cm || null }).eq('id', d.id);
      if (c === 'C') await S.sb.from('qa_docs').insert({ project_no: d.project_no, kind: d.kind, rev: d.rev + 1, status: 'in_progress', title: d.title, finishing: d.finishing });
      await logEvent({ pcode: d.project_no }, 'qa:code', `${qaLabel(d.kind)} Rev${d.rev}: Code ${c}${cm ? ' — ' + cm : ''}`);
      await notify('qa', `🧪 ${d.project_no}: ${qaLabel(d.kind)} Rev${d.rev} — Code ${c}${c === 'C' ? ' — ' + L('اعمل ريفيجن جديدة', 'issue a new revision') : ''}`, { project_no: d.project_no, kind: 'qa' });
      m.close(); refreshInbox(); after(); } catch (e) { fail(e); } });
}
async function pageQaProjects() {
  const [ps, docs] = await Promise.all([fetchAll(() => S.sb.from('projects').select('project_no,name,qa_started_at,status').not('qa_started_at', 'is', null).order('project_no')).catch(() => []), fetchAll(() => S.sb.from('qa_docs').select('*')).catch(() => [])]);
  $('#page').innerHTML = `<div class="page-head"><h1>🧪 ${L('مشاريع الجودة QA/QC', 'QA / QC projects')}</h1></div><div id="qp-g"></div><div id="qp-b" style="margin-top:12px"></div>`;
  const st = pno => { const l = Object.values(qaLast(docs.filter(d => d.project_no === pno))).filter(d => d.status !== 'not_needed'); return { n: l.length, ok: l.filter(d => ['A', 'B'].includes(d.status)).length, wait: l.filter(d => ['required', 'in_progress'].includes(d.status)).length, c: l.filter(d => d.status === 'C').length }; };
  grid($('#qp-g'), { rows: ps, footer: false, onRow: p => qaPanel($('#qp-b'), p.project_no), cols: [{ key: 'project_no', label: L('المشروع', 'Project'), f: p => `<b class="ltr">${esc(p.project_no)}</b> ${esc(p.name)}` },
    { key: 'qa_started_at', label: L('بدأت', 'Started'), f: p => `<span class="num">${esc(String(p.qa_started_at).slice(0, 10))}</span>` }, { key: 'n', label: L('المستندات', 'Documents'), num: true, v: p => st(p.project_no).n },
    { key: 'ok', label: L('معتمد A/B', 'Approved A/B'), num: true, v: p => st(p.project_no).ok }, { key: 'w', label: L('لسه بيتعمل', 'To prepare'), num: true, v: p => st(p.project_no).wait }] });
}
async function pageQaLib() {
  const docs = await fetchAll(() => S.sb.from('qa_docs').select('*').order('id', { ascending: false })).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>📄 ${L('كل مستندات الجودة', 'All QA documents')}</h1></div><div id="ql-g"></div>`;
  grid($('#ql-g'), { rows: docs, footer: false, onRow: d => qaDocModal(d, pageQaLib), cols: [{ key: 'project_no', label: L('المشروع', 'Project'), f: d => `<b class="ltr">${esc(d.project_no)}</b>` }, { key: 'kind', label: L('المستند', 'Document'), f: d => esc(qaLabel(d.kind)) },
    { key: 'rev', label: 'Rev', num: true }, { key: 'status', label: L('الحالة', 'Status'), f: d => `<span class="pill ${QA_ST[d.status][1]}">${esc(QA_ST[d.status][0])}</span>` }, { key: 'prepared_by_name', label: L('أعدّه', 'By') }] });
}
Object.assign(PAGES, { qa_projects: { t: 'مشاريع الجودة', ico: '🧪', r: () => pageQaProjects(), g: 'qa' }, qa_docs: { t: 'المستندات', ico: '📄', r: () => pageQaLib(), g: 'qa' } });
// PM project screen: QA/QC tab
const PROJ_TABS = [];
function addProjTab(key, label, render) { PROJ_TABS.push({ key, label, render }); }
{ const base = openProject; openProject = async function (code, tab) {
    const mine = PROJ_TABS.find(t => t.key === tab); await base(code, mine ? 'design' : tab);
    const bar = $('.stage-tabs'); if (!bar) return;
    for (const t of PROJ_TABS) { if ($(`[data-st="${t.key}"]`, bar)) continue; bar.insertAdjacentHTML('beforeend', `<a data-st="${t.key}"><div class="t">${t.label()}</div></a>`);
      const a = $(`[data-st="${t.key}"]`, bar); a.onclick = async () => { $$('a', bar).forEach(x => x.classList.toggle('active', x === a)); try { await t.render($('#pj-body'), code); } catch (e) { fail(e); } }; }
    $$('a', bar).forEach(x => x.addEventListener('click', () => $$('a', bar).forEach(y => { if (y !== x) y.classList.remove('active'); })));
    if (mine) $(`[data-st="${mine.key}"]`, bar).onclick(); }; }
addProjTab('qa', () => '🧪 QA/QC', (el, code) => qaPanel(el, code));
// reference bar on top of the project in fabrication and detailing
{ const base = fabProject; fabProject = async function (pno, el, ...a) { await base(pno, el, ...a); const h = await qaBar(pno); if (h) el.insertAdjacentHTML('afterbegin', h); }; }
{ const _oj = openJob; openJob = async function (j, stage) { const r = await _oj(j, stage); if (j?.project_no) { const h = await qaBar(j.project_no); const b = lastModal().body; if (h && b) b.insertAdjacentHTML('afterbegin', h); } return r; }; }

// ======================================================================
//  B2. Maintenance: machines & cranes, periodic service, repairs (note 7)
// ======================================================================
const MC_ST = { working: [L('شغالة', 'Working'), 'in'], down: [L('عطلانة', 'Broken down'), 'out'], repair: [L('في الصيانة', 'Under repair'), 'ret'], stopped: [L('متوقفة', 'Stopped'), 'gray'] };
const MC_LOG = { preventive: L('صيانة دورية', 'Preventive'), repair: L('إصلاح', 'Repair'), breakdown: L('عطل', 'Breakdown'), inspection: L('فحص', 'Inspection') };
const mntCan = () => ['maintenance', 'admin'].includes(ME().role);
const addDays = (d, n) => { if (!d || !n) return null; const x = new Date(d); x.setDate(x.getDate() + Number(n)); return x.toISOString().slice(0, 10); };
const dueCls = d => !d ? 'gray' : d < today() ? 'out' : daysTo(d) <= 7 ? 'ret' : 'in';
async function nextCode(prefix, table) { let data = null; try { ({ data } = await S.sb.rpc('next_code', { p_prefix: prefix, p_table: table })); } catch (e) { data = null; }
  if (data && /^[A-Z]+-\d+$/.test(data)) return data;
  const rows = await fetchAll(() => S.sb.from(table).select('code')).catch(() => []); const n = rows.map(r => Number(String(r.code || '').replace(/\D/g, '')) || 0).filter((x, i) => String(rows[i].code || '').startsWith(prefix)); return `${prefix}-${String((n.length ? Math.max(...n) : 0) + 1).padStart(3, '0')}`; }
async function pageMntDash() {
  const ms = await fetchAll(() => S.sb.from('machines').select('*').eq('active', true).order('code')).catch(() => []);
  const over = ms.filter(m => m.next_due && m.next_due < today()), due = ms.filter(m => m.next_due && m.next_due >= today() && daysTo(m.next_due) <= 7), down = ms.filter(m => ['down', 'repair'].includes(m.status));
  const { data: st } = await S.sb.from('app_settings').select('value').eq('key', 'mnt_manager').maybeSingle(); const ppl = await peopleList();
  $('#page').innerHTML = `<div class="page-head"><h1>🔧 ${L('لوحة الصيانة', 'Maintenance dashboard')}</h1></div>
    <div class="kpis"><div class="kpi"><div class="v num">${ms.length}</div><div class="l">${L('ماكينة وونش', 'machines & cranes')}</div></div><div class="kpi"><div class="v num neg">${over.length}</div><div class="l">${L('صيانة متأخرة', 'service overdue')}</div></div>
      <div class="kpi"><div class="v num">${due.length}</div><div class="l">${L('مستحقة خلال 7 أيام', 'due within 7 days')}</div></div><div class="kpi"><div class="v num neg">${down.length}</div><div class="l">${L('عطلانة / في الصيانة', 'down / under repair')}</div></div></div>
    <div class="card"><div class="form-grid"><div class="field span2"><label>${L('مدير الصيانة (العهدة بتاعة الماكينات بتتسجل عليه)', 'Maintenance manager (machines are his custody)')}</label><select id="md-mgr" ${isCEO() || mntCan() || ME().role === 'storekeeper' ? '' : 'disabled'}>${personOptions(ppl, st?.value?.emp_id)}</select></div></div></div>
    <h3 class="sec">⚠ ${L('محتاجة اهتمام', 'Needs attention')}</h3><div id="md-g"></div>`;
  $('#md-mgr').onchange = async e => { const id = Number(e.target.value) || null; await S.sb.from('app_settings').upsert({ key: 'mnt_manager', value: { emp_id: id, name: personName(ppl, id) } }); toast(L('اتحفظ', 'Saved')); };
  grid($('#md-g'), { rows: [...new Set([...over, ...down, ...due])], footer: false, onRow: m => machinePage(m.id), cols: machineCols() });
}
const machineCols = () => [{ key: 'code', label: L('الكود', 'Code'), f: m => `<b class="ltr">${esc(m.code || '')}</b>` }, { key: 'name', label: L('الماكينة', 'Machine') }, { key: 'kind', label: L('النوع', 'Type'), f: m => m.kind === 'crane' ? L('ونش', 'Crane') : L('ماكينة', 'Machine') },
  { key: 'location', label: L('المكان', 'Location') }, { key: 'status', label: L('الحالة', 'Status'), f: m => `<span class="pill ${MC_ST[m.status]?.[1] || 'gray'}">${esc(MC_ST[m.status]?.[0] || m.status)}</span>` },
  { key: 'last_service', label: L('آخر صيانة', 'Last service'), f: m => `<span class="num">${esc(m.last_service || '')}</span>` }, { key: 'next_due', label: L('الصيانة الجاية', 'Next due'), f: m => m.next_due ? `<span class="pill ${dueCls(m.next_due)}">${esc(m.next_due)}</span>` : '' }];
async function pageMachines() {
  const ms = await fetchAll(() => S.sb.from('machines').select('*').order('code')).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>🏭 ${L('الماكينات والأوناش', 'Machines & cranes')}</h1><div class="grow"></div>${mntCan() ? `<button class="btn green" id="mc-new">+ ${L('ماكينة / ونش', 'Machine / crane')}</button>` : ''}</div>
    <div class="filters"><div><label>${L('النوع', 'Type')}</label><select id="mc-k"><option value="">${L('الكل', 'All')}</option><option value="machine">${L('ماكينات', 'Machines')}</option><option value="crane">${L('أوناش', 'Cranes')}</option></select></div>
      <div><label>${L('الحالة', 'Status')}</label><select id="mc-s"><option value="">${L('الكل', 'All')}</option>${Object.entries(MC_ST).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select></div><div><label>${L('بحث', 'Search')}</label><input id="mc-q" type="search"></div></div><div id="mc-g"></div>`;
  const g = grid($('#mc-g'), { rows: [], footer: true, onRow: m => machinePage(m.id), cols: machineCols() });
  const f = () => { const k = $('#mc-k').value, s = $('#mc-s').value, q = $('#mc-q').value.trim().toLowerCase(); g.set(ms.filter(m => m.active !== false && (!k || m.kind === k) && (!s || m.status === s) && (!q || [m.code, m.name, m.brand, m.model, m.serial_no, m.location].join(' ').toLowerCase().includes(q)))); };
  ['mc-k', 'mc-s'].forEach(id => $('#' + id).onchange = f); $('#mc-q').oninput = f; f();
  if ($('#mc-new')) $('#mc-new').onclick = () => editMachine(null);
}
function editMachine(mc) {
  const v = k => esc(mc?.[k] ?? '');
  const m = modal({ wide: true, title: mc ? `${mc.code} — ${mc.name}` : L('ماكينة / ونش جديد', 'New machine / crane'), body: `<div class="form-grid">
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="m-k" ${mc ? 'disabled' : ''}><option value="machine">${L('ماكينة', 'Machine')} (MC-)</option><option value="crane" ${mc?.kind === 'crane' ? 'selected' : ''}>${L('ونش', 'Crane')} (CR-)</option></select></div>
      <div class="field span2"><label>${L('الاسم', 'Name')} *</label><input id="m-n" value="${v('name')}"></div><div class="field"><label>${L('الماركة', 'Brand')}</label><input id="m-b" value="${v('brand')}"></div>
      <div class="field"><label>${L('الموديل', 'Model')}</label><input id="m-m" value="${v('model')}"></div><div class="field"><label>${L('السيريال', 'Serial no.')}</label><input id="m-sn" value="${v('serial_no')}"></div>
      <div class="field"><label>${L('القدرة / الحمولة', 'Capacity')}</label><input id="m-c" value="${v('capacity')}"></div><div class="field"><label>${L('المكان', 'Location')}</label><input id="m-l" value="${v('location')}"></div>
      <div class="field"><label>${L('سنة الصنع', 'Year')}</label><input type="number" id="m-y" value="${v('year')}"></div><div class="field"><label>${L('الحالة', 'Status')}</label><select id="m-s">${Object.entries(MC_ST).map(([k, x]) => `<option value="${k}" ${k === (mc?.status || 'working') ? 'selected' : ''}>${x[0]}</option>`).join('')}</select></div>
      <div class="field"><label>${L('الصيانة الدورية كل (يوم)', 'Service every (days)')}</label><input type="number" id="m-i" value="${v('interval_days')}"></div><div class="field"><label>${L('آخر صيانة', 'Last service')}</label><input type="date" id="m-ls" value="${v('last_service')}"></div>
      <div class="field"><label>${L('الصورة', 'Photo')}</label><input type="file" id="m-ph" accept="image/*"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="m-o" value="${v('notes')}"></div></div>
      <p class="muted">${L('الصيانة الجاية = آخر صيانة + الفترة (بتتحسب أوتوماتيك).', 'Next due = last service + interval (automatic).')}</p>`,
    foot: `<button class="btn green" id="m-ok">${L('حفظ', 'Save')}</button>` });
  $('#m-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim() || null;
    const row = { name: g('m-n'), brand: g('m-b'), model: g('m-m'), serial_no: g('m-sn'), capacity: g('m-c'), location: g('m-l'), year: Number(g('m-y')) || null, status: g('m-s'), interval_days: Number(g('m-i')) || null, last_service: g('m-ls'), notes: g('m-o') };
    if (!row.name) return toast(L('الاسم مطلوب', 'Name required'), true); row.next_due = addDays(row.last_service || today(), row.interval_days);
    try { const ph = $('#m-ph', m.el).files[0]; if (ph) row.photo_path = (await attachFiles('MNT', 'maintenance', [ph], { kind: 'photo' }))[0];
      let saved;
      if (mc) { const { data, error } = await S.sb.from('machines').update(row).eq('id', mc.id).select().single(); if (error) throw error; saved = data; }
      else { const kind = $('#m-k', m.el).value; row.kind = kind; row.code = await nextCode(kind === 'crane' ? 'CR' : 'MC', 'machines'); row.active = true;
        const { data, error } = await S.sb.from('machines').insert(row).select().single(); if (error) throw error; saved = data; await machineToCustody(saved); }
      m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); if (S.page === 'mnt_machines') pageMachines(); else go(S.page);
    } catch (e) { fail(e); } };
}
// note 25: every factory machine is custody on the maintenance manager (signed form + monthly check)
async function machineToCustody(mc) {
  const { data: st } = await S.sb.from('app_settings').select('value').eq('key', 'mnt_manager').maybeSingle(); const mgr = st?.value;
  const { data: ci } = await S.sb.from('custody_items').insert({ name: `${mc.code} — ${mc.name}`, category: 'machine', code: mc.serial_no || mc.code, qty: 1, unit: 'pcs', condition: mc.status === 'working' ? 'good' : 'needs_repair', machine_id: mc.id,
    holder_type: mgr?.emp_id ? 'person' : 'stock', employee_id: mgr?.emp_id || null, holder_name: mgr?.name || null, location: mc.location || 'RAFCO factory', since: today(), active: true, brand: mc.brand || null }).select().single();
  if (ci) await S.sb.from('custody_moves').insert({ custody_id: ci.id, action: mgr?.emp_id ? 'assign' : 'in', to_name: mgr?.name || L('ستوك رافكو', 'RAFCO stock'), employee_id: mgr?.emp_id || null, qty: 1, notes: L('ماكينة جديدة من الصيانة', 'new machine from maintenance'), by_name: myName() });
  if (ci && mgr?.emp_id) await custodyFormNew({ key: 'emp:' + mgr.emp_id, name: mgr.name, employee_id: mgr.emp_id }, 'assign');
  else await notify('storekeeper', `🔧 ${mc.code}: ${L('ماكينة جديدة — سجّلها عهدة على مدير الصيانة', 'new machine — record it as custody on the maintenance manager')}`, { kind: 'custody' });
}
async function machinePage(id) {
  const [{ data: mc }, logs] = await Promise.all([S.sb.from('machines').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('machine_logs').select('*').eq('machine_id', id).order('log_date', { ascending: false }))]);
  const cost = logs.reduce((a, l) => a + nz(l.cost), 0);
  const m = modal({ wide: true, title: `🏭 ${mc.code} — ${mc.name}`, body: `<div class="kpis"><div class="kpi"><div class="v"><span class="pill ${MC_ST[mc.status]?.[1]}">${esc(MC_ST[mc.status]?.[0] || mc.status)}</span></div><div class="l">${L('الحالة', 'Status')}</div></div>
      <div class="kpi"><div class="v num">${esc(mc.last_service || '—')}</div><div class="l">${L('آخر صيانة', 'Last service')}</div></div><div class="kpi"><div class="v">${mc.next_due ? `<span class="pill ${dueCls(mc.next_due)}">${esc(mc.next_due)}</span>` : '—'}</div><div class="l">${L('الصيانة الجاية', 'Next due')}</div></div>
      <div class="kpi"><div class="v num">${money(cost)}</div><div class="l">${L('تكلفة الصيانة', 'Maintenance cost')}</div></div></div>
    <div class="form-grid ro"><div><label>${L('الماركة / الموديل', 'Brand / model')}</label>${esc([mc.brand, mc.model].filter(Boolean).join(' '))}</div><div><label>${L('السيريال', 'Serial')}</label><span class="ltr">${esc(mc.serial_no || '')}</span></div>
      <div><label>${L('القدرة', 'Capacity')}</label>${esc(mc.capacity || '')}</div><div><label>${L('المكان', 'Location')}</label>${esc(mc.location || '')}</div><div><label>${L('كل', 'Every')}</label>${esc(mc.interval_days || '—')} ${L('يوم', 'days')}</div></div>
    ${mc.photo_path ? `<p><span class="link" id="mp-ph">📷 ${L('الصورة', 'Photo')}</span></p>` : ''}
    <h3 class="sec">${L('السجل الكامل', 'Full history')}</h3><table class="grid"><thead><tr><th>${L('التاريخ', 'Date')}</th><th>${L('النوع', 'Type')}</th><th>${L('بواسطة', 'By')}</th><th>${L('قطع الغيار', 'Parts')}</th><th>${L('التكلفة', 'Cost')}</th><th>${L('تعليق', 'Comment')}</th></tr></thead><tbody>
    ${logs.map(l => `<tr><td class="num">${esc(l.log_date)}</td><td>${esc(MC_LOG[l.kind] || l.kind)}</td><td>${esc(l.done_by || '')}</td><td>${esc(l.parts || '')}</td><td class="num">${money(l.cost)}</td><td>${esc(l.comment || '')}</td></tr>`).join('') || `<tr><td colspan="6" class="empty">${L('مفيش', 'None')}</td></tr>`}</tbody></table>`,
    foot: mntCan() ? `<button class="btn ghost" id="mp-ed">✎ ${L('تعديل', 'Edit')}</button><button class="btn red" id="mp-br">⚠ ${L('بلاغ عطل', 'Report breakdown')}</button><button class="btn green" id="mp-log">+ ${L('تسجيل صيانة / إصلاح', 'Log service / repair')}</button>` : (ME().role !== 'viewer' ? `<button class="btn red" id="mp-br">⚠ ${L('بلاغ عطل', 'Report breakdown')}</button>` : '') });
  if ($('#mp-ph', m.el)) $('#mp-ph', m.el).onclick = () => downloadPath(mc.photo_path);
  if ($('#mp-ed', m.el)) $('#mp-ed', m.el).onclick = () => { m.close(); editMachine(mc); };
  if ($('#mp-br', m.el)) $('#mp-br', m.el).onclick = async () => { const n = await prompt2(L('وصف العطل', 'Breakdown description'), ''); if (n === null) return;
    await S.sb.from('machine_logs').insert({ machine_id: id, kind: 'breakdown', comment: n, status_after: 'down', by_name: myName() }); await S.sb.from('machines').update({ status: 'down' }).eq('id', id);
    await S.sb.from('custody_items').update({ condition: 'needs_repair' }).eq('machine_id', id);
    await notify('maintenance', `⚠ ${mc.code} ${mc.name}: ${L('عطل', 'breakdown')} — ${n}`, { kind: 'mnt' }); m.close(); refreshInbox(); machinePage(id); };
  if ($('#mp-log', m.el)) $('#mp-log', m.el).onclick = () => { const f = modal({ title: `${mc.code} — ${L('تسجيل', 'Log')}`, body: `<div class="form-grid"><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="l-d" value="${today()}"></div>
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="l-k">${Object.entries(MC_LOG).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div><div class="field"><label>${L('اتعمل بواسطة', 'Done by')}</label><input id="l-b"></div>
      <div class="field span2"><label>${L('قطع الغيار', 'Parts')}</label><input id="l-p"></div><div class="field"><label>${L('التكلفة', 'Cost')}</label><input type="number" id="l-c"></div>
      <div class="field"><label>${L('الحالة بعدها', 'Status after')}</label><select id="l-s">${Object.entries(MC_ST).map(([k, x]) => `<option value="${k}">${x[0]}</option>`).join('')}</select></div><div class="field span2"><label>${L('تعليق', 'Comment')}</label><input id="l-o"></div></div>`,
      foot: `<button class="btn green" id="l-ok">${L('حفظ', 'Save')}</button>` });
    $('#l-ok', f.el).onclick = async () => { const g = k => $('#' + k, f.el).value.trim() || null, row = { machine_id: id, log_date: g('l-d') || today(), kind: g('l-k'), done_by: g('l-b'), parts: g('l-p'), cost: Number(g('l-c')) || null, comment: g('l-o'), status_after: g('l-s'), by_name: myName() };
      const { error } = await S.sb.from('machine_logs').insert(row); if (error) return fail(error);
      const patch = { status: row.status_after }; if (['preventive', 'inspection'].includes(row.kind)) { patch.last_service = row.log_date; patch.next_due = addDays(row.log_date, mc.interval_days); }
      await S.sb.from('machines').update(patch).eq('id', id); await S.sb.from('custody_items').update({ condition: row.status_after === 'working' ? 'good' : 'needs_repair' }).eq('machine_id', id);
      f.close(); m.close(); machinePage(id); }; };
}
Object.assign(PAGES, { mnt_dash: { t: 'لوحة الصيانة', ico: '📊', r: () => pageMntDash(), g: 'mnt' }, mnt_machines: { t: 'الماكينات والأوناش', ico: '🏭', r: () => pageMachines(), g: 'mnt' } });

// ======================================================================
//  B3. Store custody: people from HR, signed forms, mandatory monthly check (note 24)
// ======================================================================
Object.assign(CUS_CAT, { machine: L('ماكينات المصنع', 'Factory machines'), appliance: L('أجهزة سكن', 'Housing appliances') });
const holderKey = i => i.housing_id ? 'housing:' + i.housing_id : i.employee_id ? 'emp:' + i.employee_id : null;
const monthNow = () => today().slice(0, 7);
async function custodyFormNew(h, kind, changes) {
  const items = await fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).eq('holder_type', 'person').eq('employee_id', h.employee_id)).catch(() => []);
  const { data, error } = await S.sb.from('custody_forms').insert({ holder_key: h.key, holder_name: h.name, employee_id: h.employee_id, kind, month: kind === 'monthly' ? monthNow() : null, status: 'pending_sign', changes: changes || null,
    items: items.map(i => ({ id: i.id, name: i.name, code: i.code, qty: i.qty, unit: i.unit, condition: i.condition, project_no: i.project_no, since: i.since, housing_id: i.housing_id })), by_name: myName() }).select().single();
  if (error) throw error; return data;
}
async function custodyFormPrint(f) {
  const its = f.items || [];
  await printPages(`<h2 class="doc-t">${f.kind === 'monthly' ? 'جرد العهدة الشهري — Monthly Custody Check' : 'إقرار استلام عهدة — Custody Acknowledgement'}</h2>
    <p>${f.kind === 'monthly' ? `جرد شهر <b>${esc(f.month || '')}</b> — ` : ''}أقر أنا / <b>${esc(f.holder_name || '')}</b> بأن العهدة الموضحة أدناه في حوزتي بالحالة المذكورة، وأتعهد بالمحافظة عليها وإعادتها عند الطلب أو عند انتهاء العمل.</p>
    <table class="qt"><thead><tr><th>#</th><th>الصنف</th><th>الكود / السيريال</th><th>الكمية</th><th>المشروع / السكن</th><th>من</th><th>الحالة</th></tr></thead><tbody>
    ${its.map((i, k) => `<tr><td>${k + 1}</td><td>${esc(i.name)}</td><td class="ltr">${esc(i.code || '')}</td><td>${fmt(i.qty)} ${esc(i.unit || '')}</td><td>${esc(i.project_no || (i.housing_id ? 'سكن #' + i.housing_id : ''))}</td><td>${esc(i.since || '')}</td><td>${esc(CUS_COND[i.condition] || '')}</td></tr>`).join('')}</tbody></table>
    ${f.changes ? `<p><b>التغييرات / التلفيات:</b> ${esc(f.changes)}</p>` : ''}
    <p class="muted">Form #${f.id} — ${esc(String(f.created_at || '').slice(0, 10))} — ${esc(f.by_name || '')}</p>
    <div class="sign3"><div>المستلم<br>${esc(f.holder_name || '')}</div><div>أمين المخزن</div><div>الاعتماد</div></div>`, `Custody_${f.holder_name}_${f.id}.pdf`, { rtl: true });
}
async function custodyFormSign(f, after) {
  const m = modal({ title: `✍ ${L('رفع النسخة الموقعة', 'Upload the signed copy')} — ${f.holder_name}`, body: `<p>${f.kind === 'monthly' ? L('جرد شهري', 'Monthly check') + ' ' + esc(f.month || '') : L('تسليم عهدة', 'Custody hand-over')} — ${(f.items || []).length} ${L('صنف', 'items')}</p><input type="file" id="cs-f" accept=".pdf,image/*">`,
    foot: `<button class="btn ghost" id="cs-pr">🖨 ${L('طباعة النموذج', 'Print the form')}</button><button class="btn green" id="cs-ok">✔ ${L('رفع الموقّع', 'Upload signed')}</button>` });
  $('#cs-pr', m.el).onclick = () => custodyFormPrint(f);
  $('#cs-ok', m.el).onclick = async () => { const x = $('#cs-f', m.el).files[0]; if (!x) return toast(L('اختار الملف الموقّع', 'Choose the signed file'), true);
    try { const p = (await attachFiles('STORE', 'store', [x], { kind: 'custody_signed', job_id: f.id }))[0];
      await S.sb.from('custody_forms').update({ status: 'signed', signed_path: p, signed_at: new Date().toISOString() }).eq('id', f.id); m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); after && after(); } catch (e) { fail(e); } };
}
// monthly check for one person: verify every item, log changes / damage, alert the CEO on damage
async function custodyCheck(h, after) {
  const items = await fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).eq('holder_type', 'person').eq('employee_id', h.employee_id).order('id'));
  const m = modal({ wide: true, title: `☑ ${L('جرد العهدة الشهري', 'Monthly custody check')} — ${h.name} — ${monthNow()}`, body: `<table class="lines"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('الكمية الموجودة', 'Qty found')}</th><th>${L('الحالة', 'Condition')}</th><th>${L('ملاحظة', 'Note')}</th></tr></thead><tbody>
      ${items.map((i, k) => `<tr><td>${esc(i.name)} <span class="ltr muted">${esc(i.code || '')}</span></td><td class="num">${fmt(i.qty)}</td><td><input type="number" data-cq="${k}" value="${nz(i.qty)}" style="width:80px"></td>
        <td><select data-cc="${k}">${Object.entries(CUS_COND).map(([c, v]) => `<option value="${c}" ${c === i.condition ? 'selected' : ''}>${v}</option>`).join('')}</select></td><td><input data-cn="${k}"></td></tr>`).join('')}</tbody></table>`,
    foot: `<button class="btn green" id="cc-ok">✔ ${L('حفظ الجرد واطبع النموذج', 'Save the check & print the form')}</button>` });
  $('#cc-ok', m.el).onclick = async () => { const ch = [], dmg = [];
    try { for (const [k, i] of items.entries()) { const q = nz($(`[data-cq="${k}"]`, m.el).value), c = $(`[data-cc="${k}"]`, m.el).value, n = $(`[data-cn="${k}"]`, m.el).value.trim();
        if (q !== nz(i.qty) || c !== i.condition || n) { ch.push(`${i.name}: ${q !== nz(i.qty) ? `${fmt(i.qty)}→${fmt(q)} ` : ''}${c !== i.condition ? CUS_COND[c] : ''} ${n}`.trim());
          await S.sb.from('custody_items').update({ qty: q, condition: c }).eq('id', i.id);
          await S.sb.from('custody_moves').insert({ custody_id: i.id, action: c === 'lost' ? 'lost' : c === 'damaged' ? 'damaged' : 'check', from_name: h.name, to_name: h.name, employee_id: h.employee_id, qty: q, notes: `${L('جرد شهري', 'monthly check')} ${monthNow()} ${n}`.trim(), by_name: myName() });
          if (['damaged', 'lost'].includes(c) || q < nz(i.qty)) dmg.push(i.name); } }
      const f = await custodyFormNew(h, 'monthly', ch.join(' — ') || null);
      if (dmg.length) await notify('ceo', `🧰 ${L('جرد عهدة', 'Custody check')} ${h.name}: ${L('تلف / نقص في', 'damage / shortage in')} ${dmg.join('، ')}`, { kind: 'custody' });
      m.close(); await custodyFormPrint(f); toast(L('اطبع النموذج ووقّعه وارفعه من "مستني توقيع"', 'Print, sign and upload it from "Pending signature"')); after && after(); } catch (e) { fail(e); } };
}
pageCustody = async function (view) {
  view = view || S._cuv || 'items'; S._cuv = view;
  const [items0, ppl, forms, hs] = await Promise.all([fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).order('id', { ascending: false })), peopleList(),
    fetchAll(() => S.sb.from('custody_forms').select('*').order('id', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('housings').select('id,name')).catch(() => [])]);
  // round 8: vehicles belong to fleet, housing to HR — not shown in the store custody; machines are read-only here (held by the maintenance manager)
  const items = items0.filter(i => i.category !== 'vehicle' && !i.housing_id && i.category !== 'housing');
  const canE = ['storekeeper', 'admin'].includes(ME().role);
  const holders = {}; items.filter(i => i.holder_type === 'person' && i.employee_id).forEach(i => { const k = 'emp:' + i.employee_id; (holders[k] = holders[k] || { key: k, employee_id: i.employee_id, name: i.holder_name || personName(ppl, i.employee_id), items: [] }).items.push(i); });
  const lastCheck = k => forms.filter(f => f.holder_key === k && f.kind === 'monthly' && f.status === 'signed').sort((a, b) => b.id - a.id)[0];
  const overdue = Object.values(holders).filter(h => { const c = lastCheck(h.key); return !c || daysTo(String(c.signed_at || c.created_at).slice(0, 10)) < -31; });
  const pend = forms.filter(f => f.status === 'pending_sign');
  const hn = Object.fromEntries(hs.map(h => [h.id, h.name]));
  $('#page').innerHTML = `<div class="page-head"><h1>🧰 ${L('العُهد', 'Custody')}</h1><div class="grow"></div>${canE ? `<button class="btn green" id="cu-new">+ ${L('عهدة جديدة', 'New item')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v num">${items.length}</div><div class="l">${L('صنف عهدة', 'custody items')}</div></div><div class="kpi"><div class="v num">${Object.keys(holders).length}</div><div class="l">${L('شخص عنده عهدة', 'people holding custody')}</div></div>
      <div class="kpi" data-cv="sign" style="cursor:pointer"><div class="v num ${pend.length ? 'neg' : ''}">${pend.length}</div><div class="l">${L('مستني توقيع', 'pending signature')}</div></div><div class="kpi" data-cv="check" style="cursor:pointer"><div class="v num ${overdue.length ? 'neg' : ''}">${overdue.length}</div><div class="l">${L('جرد شهري متأخر', 'monthly checks overdue')}</div></div></div>
    <div class="tabs">${[['items', L('كل العهد', 'All items')], ['people', L('حسب الشخص', 'By person')], ['sign', L('مستني توقيع', 'Pending signature')], ['check', L('الجرد الشهري', 'Monthly checks')], ['machines', L('ماكينات المصنع', 'Factory machines')]].map(([k, t]) => `<a data-cv="${k}" class="${k === view ? 'active' : ''}">${t}</a>`).join('')}</div><div id="cu-g"></div>`;
  $$('[data-cv]').forEach(a => a.onclick = () => pageCustody(a.dataset.cv));
  const holder = i => i.holder_type === 'person' ? `👤 <b>${esc(i.holder_name || personName(ppl, i.employee_id))}</b>${i.housing_id ? ' — 🏠 ' + esc(hn[i.housing_id] || '') : ''}` : `🏬 ${L('ستوك', 'Stock')}${i.location ? ' — ' + esc(i.location) : ''}`;
  const G = $('#cu-g'), redraw = () => pageCustody(view);
  if (view === 'items' || view === 'machines') {
    const rows = items.filter(i => view === 'machines' ? i.category === 'machine' : true);
    grid(G, { rows, footer: true, onRow: i => canE && i.category !== 'machine' && custodyItem(i), cols: [{ key: 'name', label: L('الصنف', 'Item') }, { key: 'category', label: L('النوع', 'Type'), f: i => esc(CUS_CAT[i.category] || i.category) },
      { key: 'code', label: L('الكود / السيريال', 'Code / serial'), f: i => `<span class="ltr">${esc(i.code || '')}</span>` }, { key: 'qty', label: L('الكمية', 'Qty'), num: true }, { key: 'holder_name', label: L('مع', 'Held by'), f: holder, v: i => i.holder_name || 'Stock' },
      { key: 'project_no', label: L('المشروع / الموقع', 'Project / site'), f: i => `<span class="ltr">${esc(i.project_no || '')}</span>` }, { key: 'since', label: L('من', 'Since'), f: i => `<span class="num">${esc(i.since || '')}</span>` },
      { key: 'condition', label: L('الحالة', 'Condition'), f: i => `<span class="pill ${i.condition === 'good' ? 'in' : 'out'}">${esc(CUS_COND[i.condition] || i.condition || '')}</span>` }] }); }
  if (view === 'people' || view === 'check') {
    const rows = Object.values(holders).map(h => ({ ...h, n: h.items.length, last: lastCheck(h.key) }));
    grid(G, { rows: view === 'check' ? rows.sort((a, b) => (a.last ? 1 : 0) - (b.last ? 1 : 0)) : rows, footer: false, cols: [{ key: 'name', label: L('الشخص', 'Person'), f: h => `<b>${esc(h.name)}</b>` }, { key: 'n', label: L('أصناف', 'Items'), num: true },
      { key: 'last', label: L('آخر جرد موقّع', 'Last signed check'), f: h => h.last ? `<span class="num">${esc(String(h.last.signed_at || '').slice(0, 10))}</span>` : `<span class="pill out">${L('مفيش', 'none')}</span>` },
      { key: 'od', label: '', f: h => overdue.includes(holders[h.key]) ? `<span class="pill out">⚠ ${L('متأخر', 'overdue')}</span>` : `<span class="pill in">✔</span>` },
      { key: 'x', label: '', f: h => `<button class="btn ghost sm" data-hp="${h.key}">🖨 ${L('النموذج', 'Form')}</button> ${canE ? `<button class="btn green sm" data-hc="${h.key}">☑ ${L('جرد شهري', 'Monthly check')}</button>` : ''}` }] });
    $$('[data-hp]', G).forEach(b => b.onclick = async () => { const h = holders[b.dataset.hp]; const f = await custodyFormNew(h, 'assign'); await custodyFormPrint(f); redraw(); });
    $$('[data-hc]', G).forEach(b => b.onclick = () => custodyCheck(holders[b.dataset.hc], redraw)); }
  if (view === 'sign') grid(G, { rows: pend, footer: false, onRow: f => custodyFormSign(f, redraw), cols: [{ key: 'created_at', label: L('التاريخ', 'Date'), f: f => `<span class="num">${esc(String(f.created_at).slice(0, 10))}</span>` }, { key: 'holder_name', label: L('الشخص', 'Person') },
    { key: 'kind', label: L('النوع', 'Type'), f: f => f.kind === 'monthly' ? L('جرد شهري', 'Monthly check') + ' ' + esc(f.month || '') : L('تسليم', 'Hand-over') }, { key: 'n', label: L('أصناف', 'Items'), num: true, v: f => (f.items || []).length }, { key: 'changes', label: L('تغييرات', 'Changes') }] });
  if ($('#cu-new')) $('#cu-new').onclick = () => custodyItem(null);
};
custodyItem = async function (i, opt = {}) {
  const ppl = await peopleList(), mv = i ? await fetchAll(() => S.sb.from('custody_moves').select('*').eq('custody_id', i.id).order('id', { ascending: false })) : [];
  const hs = await fetchAll(() => S.sb.from('housings').select('id,name,supervisor_id')).catch(() => []);
  const ACT = { in: L('دخول', 'In'), assign: L('تسليم لشخص', 'Handed to'), transfer: L('نقل لشخص', 'Transferred'), return: L('رجوع للستوك', 'Returned'), damaged: L('تالفة', 'Damaged'), lost: L('مفقودة', 'Lost'), repair: L('صيانة', 'Repair'), check: L('جرد', 'Check') };
  const cur = i || { category: opt.category || 'tool', qty: 1, condition: 'good', housing_id: opt.housing_id || null };
  const m = modal({ wide: true, title: i ? `🧰 ${i.name}` : L('عهدة جديدة', 'New custody item'), body: `<div class="form-grid">
      <div class="field span2"><label>${L('الصنف', 'Item')} *</label><input id="ci-n" value="${esc(cur.name || '')}"></div><div class="field"><label>${L('النوع', 'Type')}</label><select id="ci-c">${Object.entries(CUS_CAT).map(([k, v]) => `<option value="${k}" ${k === cur.category ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>${L('الماركة', 'Brand')}</label><input id="ci-b" value="${esc(cur.brand || '')}"></div><div class="field"><label>${L('الكود / السيريال', 'Code / serial')}</label><input id="ci-s" value="${esc(cur.code || '')}"></div><div class="field"><label>${L('الكمية', 'Qty')}</label><input type="number" id="ci-q" value="${esc(cur.qty ?? 1)}"></div>
      <div class="field"><label>${L('القيمة للوحدة', 'Unit value')}</label><input type="number" id="ci-v" value="${esc(cur.value ?? '')}"></div><div class="field"><label>${L('الحالة', 'Condition')}</label><select id="ci-k">${Object.entries(CUS_COND).map(([k, v]) => `<option value="${k}" ${k === cur.condition ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>${L('المشروع / الموقع', 'Project / site')}</label><input id="ci-p" value="${esc(cur.project_no || '')}"></div><div class="field"><label>${L('السكن (لأجهزة السكن)', 'Housing (for appliances)')}</label><select id="ci-h"><option value=""></option>${hs.map(h => `<option value="${h.id}" ${h.id === cur.housing_id ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('صورة', 'Photo')}</label><input type="file" id="ci-ph" accept="image/*"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="ci-o" value="${esc(cur.notes || '')}"></div></div>
    <h3 class="sec">${i ? L('مع مين دلوقتي', 'Held by now') + ': ' + (i.holder_type === 'person' ? '👤 <b>' + esc(i.holder_name || '') + '</b>' : '🏬 ' + L('ستوك رافكو', 'RAFCO stock')) : L('تسليم لـ (فاضي = ستوك رافكو)', 'Hand to (empty = RAFCO stock)')}</h3>
    <div class="form-grid"><div class="field span2"><label>${L('الشخص (من HR)', 'Person (from HR)')}</label><select id="ci-to">${personOptions(ppl, opt.employee_id || '')}</select></div></div>
    ${i ? `<div class="nest-btns"><button class="btn green sm" id="ci-as">👤 ${L('تسليم / نقل', 'Hand over / transfer')}</button>${i.holder_type === 'person' ? `<button class="btn ghost sm" id="ci-rt">🏬 ${L('رجوع للستوك', 'Return to stock')}</button>` : ''}<button class="btn ghost sm" id="ci-rp">🔧 ${L('صيانة', 'Repair')}</button><button class="btn ghost sm" id="ci-dm">⚠ ${L('تالفة', 'Damaged')}</button><button class="btn ghost sm" id="ci-ls">✖ ${L('مفقودة', 'Lost')}</button></div>
      <h3 class="sec">${L('الحركات', 'History')}</h3>${mv.length ? `<ul class="flist">${mv.map(x => `<li><span class="num">${esc(x.move_date)}</span> — <b>${esc(ACT[x.action] || x.action)}</b> ${x.from_name ? esc(x.from_name) + ' → ' : ''}${esc(x.to_name || '')} ${x.notes ? '— ' + esc(x.notes) : ''} <span class="muted">${esc(x.by_name || '')}</span></li>`).join('')}</ul>` : ''}` : ''}`,
    foot: `<button class="btn green" id="ci-ok">${L('حفظ', 'Save')}</button>` });
  const val = async () => { const v = { name: $('#ci-n', m.el).value.trim(), category: $('#ci-c', m.el).value, brand: $('#ci-b', m.el).value.trim() || null, code: $('#ci-s', m.el).value.trim() || null, qty: nz($('#ci-q', m.el).value) || 1, value: Number($('#ci-v', m.el).value) || null,
    condition: $('#ci-k', m.el).value, project_no: $('#ci-p', m.el).value.trim() || null, housing_id: Number($('#ci-h', m.el).value) || null, notes: $('#ci-o', m.el).value.trim() || null };
    const ph = $('#ci-ph', m.el).files[0]; if (ph) v.photo_path = (await attachFiles('STORE', 'store', [ph], { kind: 'photo' }))[0]; return v; };
  const by = myName(), after = () => { m.close(); opt.after ? opt.after() : pageCustody(); };
  const sign = async (empId, name) => { const f = await custodyFormNew({ key: 'emp:' + empId, name, employee_id: empId }, 'assign'); toast(L('اطبع إقرار العهدة ووقّعه وارفعه', 'Print the custody form, sign it and upload it')); await custodyFormPrint(f); };
  $('#ci-ok', m.el).onclick = async () => { try { const v = await val(); if (!v.name) return toast(L('اكتب الصنف', 'Enter the item'), true);
      if (i) { const { error } = await S.sb.from('custody_items').update(v).eq('id', i.id); if (error) throw error; return after(); }
      const to = Number($('#ci-to', m.el).value) || null, nm = personName(ppl, to);
      const { data, error } = await S.sb.from('custody_items').insert({ ...v, active: true, since: today(), holder_type: to ? 'person' : 'stock', holder_name: nm || null, employee_id: to }).select().single(); if (error) throw error;
      await S.sb.from('custody_moves').insert({ custody_id: data.id, action: to ? 'assign' : 'in', to_name: nm || L('ستوك رافكو', 'RAFCO stock'), employee_id: to, qty: v.qty, by_name: by });
      if (to) await sign(to, nm); after(); } catch (e) { fail(e); } };
  if (!i) return;
  const move = async (action, patch, to) => { const { error } = await S.sb.from('custody_items').update(patch).eq('id', i.id); if (error) return fail(error);
    await S.sb.from('custody_moves').insert({ custody_id: i.id, action, from_name: i.holder_type === 'person' ? i.holder_name : L('ستوك رافكو', 'RAFCO stock'), to_name: to || null, employee_id: patch.employee_id || null, project_no: i.project_no, qty: i.qty, by_name: by });
    if (['damaged', 'lost'].includes(action)) await notify('ceo', `🧰 ${i.name}: ${action === 'lost' ? L('مفقودة', 'lost') : L('تالفة', 'damaged')} — ${i.holder_name || ''}`, { kind: 'custody' });
    if (patch.employee_id) await sign(patch.employee_id, to); after(); };
  $('#ci-as', m.el).onclick = () => { const to = Number($('#ci-to', m.el).value) || null; if (!to) return toast(L('اختار الشخص', 'Pick the person'), true); const nm = personName(ppl, to);
    move(i.holder_type === 'person' ? 'transfer' : 'assign', { holder_type: 'person', holder_name: nm, employee_id: to, since: today() }, nm); };
  if ($('#ci-rt', m.el)) $('#ci-rt', m.el).onclick = () => move('return', { holder_type: 'stock', holder_name: null, employee_id: null, since: today() }, L('ستوك رافكو', 'RAFCO stock'));
  $('#ci-rp', m.el).onclick = () => move('repair', { condition: 'needs_repair' }, L('صيانة', 'Repair'));
  $('#ci-dm', m.el).onclick = async () => { if (await confirmBox(L('تسجيلها تالفة؟', 'Mark as damaged?'))) move('damaged', { condition: 'damaged' }); };
  $('#ci-ls', m.el).onclick = async () => { if (await confirmBox(L('تسجيلها مفقودة؟', 'Mark as lost?'))) move('lost', { condition: 'lost' }); };
};
custodyDeclaration = async function (name) { const ppl = await peopleList(); const p = ppl.find(x => x.name === name); if (!p) return toast(L('الشخص مش في HR', 'Not in HR'), true); const f = await custodyFormNew({ key: 'emp:' + p.id, name, employee_id: p.id }, 'assign'); await custodyFormPrint(f); };

// ======================================================================
//  B4. inbox: QA, maintenance, custody signatures / monthly checks
// ======================================================================
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base(); const q = async fn => { try { return await fn(); } catch (e) { return []; } }; const role = ME().role, adm = isCEO();
    if (adm || role === 'qa') (await q(() => fetchAll(() => S.sb.from('qa_docs').select('id,project_no,kind,rev,status').in('status', ['required', 'in_progress', 'pm_ok', 'sent'])))).forEach(d => out.items.push(['qa', d.project_no, `${qaLabel(d.kind)} Rev${d.rev}: ${d.status === 'pm_ok' ? '📤 ' + L('مدير المشروع وافق — ابعته للعميل', 'PM approved — send it to the client') : d.status === 'sent' ? L('سجّل كود العميل وارفق الاعتماد', 'record the client code and attach the approval') : QA_ST[d.status][0]}`, 'qadoc', d.id]));
    if (adm || role === 'pm') (await q(() => fetchAll(() => S.sb.from('qa_docs').select('id,project_no,kind,rev,status').in('status', ['ready'])))).forEach(d => out.items.push(['pm', d.project_no, `🧪 ${qaLabel(d.kind)} Rev${d.rev}: ${L('مستني موافقتك عشان الجودة تبعته للعميل', 'waiting for your OK so QC sends it to the client')}`, 'qadoc', d.id]));
    if (adm || role === 'maintenance') { const ms = await q(() => fetchAll(() => S.sb.from('machines').select('id,code,name,status,next_due').eq('active', true)));
      ms.filter(m => (m.next_due && daysTo(m.next_due) <= 7) || ['down', 'repair'].includes(m.status)).forEach(m => out.items.push(['mnt', m.code, `${m.name}: ${['down', 'repair'].includes(m.status) ? MC_ST[m.status][0] : m.next_due < today() ? L('الصيانة متأخرة من', 'service overdue since') + ' ' + m.next_due : L('صيانة مستحقة', 'service due') + ' ' + m.next_due}`, 'machine', m.id])); }
    if (adm || role === 'storekeeper') { const fs = await q(() => fetchAll(() => S.sb.from('custody_forms').select('id,holder_name,kind,status,holder_key,signed_at,created_at')));
      fs.filter(f => f.status === 'pending_sign').forEach(f => out.items.push(['store', '—', `✍ ${f.holder_name}: ${L('نموذج عهدة مستني التوقيع والرفع', 'custody form waiting for signature')}`, 'cforms', f.id]));
      const its = await q(() => fetchAll(() => S.sb.from('custody_items').select('employee_id,holder_name').eq('active', true).eq('holder_type', 'person')));
      const hk = [...new Map(its.filter(i => i.employee_id).map(i => ['emp:' + i.employee_id, i.holder_name])).entries()];
      hk.filter(([k]) => { const c = fs.filter(f => f.holder_key === k && f.kind === 'monthly' && f.status === 'signed').sort((a, b) => b.id - a.id)[0]; return !c || daysTo(String(c.signed_at || c.created_at).slice(0, 10)) < -31; })
        .forEach(([k, n]) => out.items.push(['store', '—', `☑ ${n}: ${L('الجرد الشهري للعهدة متأخر', 'monthly custody check overdue')}`, 'ccheck', k])); }
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length;
    return out; };
  const ob = openByCode;
  openByCode = async function (it) { const [, , , kind, x] = it;
    if (kind === 'qadoc') { const { data } = await S.sb.from('qa_docs').select('*').eq('id', x).single(); if (ME().role === 'pm') await openProject(data.project_no, 'qa'); else await go('qa_projects'); return qaDocModal(data, () => go(S.page)); }
    if (kind === 'machine') { await go('mnt_dash'); return machinePage(x); }
    if (kind === 'cforms') { S._cuv = 'sign'; return go('store_custody'); }
    if (kind === 'ccheck') { S._cuv = 'check'; return go('store_custody'); }
    return ob(it); };
}
