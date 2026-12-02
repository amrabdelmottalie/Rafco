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
var qaDocModal;   // replaced later — see the newer version
// replaced later — see the newer version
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
// note 25: every factory machine is custody on the maintenance manager (signed form + monthly check)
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
const holderKey = i => i.housing_id ? 'housing:' + i.housing_id : i.employee_id ? 'emp:' + i.employee_id : null;
const monthNow = () => today().slice(0, 7);
// monthly check for one person: verify every item, log changes / damage, alert the CEO on damage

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
