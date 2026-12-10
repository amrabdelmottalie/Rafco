/* RAFCO ERP 2.20 — round 15: "request equipment" right on the equipment screens, site work recorded only by the site team,
   delivery notes approved by the QC manager AND the factory manager (in parallel) after the store, before they leave. */
'use strict';

// ======================================================================
//  1. Request equipment — on the Installation > Equipment page and the project's Equipment tab
// ======================================================================
const canReqEquip = () => isCEO() || ['installation', 'pm', 'dept_head'].includes(ME().role);
{ const base = equipTab; equipTab = async function (el, pno, month) { await base(el, pno, month);
    if (!canReqEquip() || !pno || $('#eq-req', el)) return;
    const head = $('.card > div', el); if (!head) return;
    head.insertAdjacentHTML('beforeend', `<button class="btn green sm" id="eq-req">🏗 ${L('طلب معدّة', 'Request equipment')}</button>`);
    $('#eq-req', el).onclick = () => equipmentPR({ dept: 'installation', project_no: pno, deliver_to: 'site' }); }; }
{ const base = pageInstEquipment; pageInstEquipment = async function () { await base();
    if (!canReqEquip()) return; const h = $('#page .page-head'); if (!h || $('#ie-req')) return;
    h.insertAdjacentHTML('beforeend', `<div class="grow"></div><button class="btn green" id="ie-req">🏗 ${L('طلب معدّة', 'Request equipment')}</button>`);
    $('#ie-req').onclick = () => equipmentPR({ dept: 'installation', project_no: S._pick || null, deliver_to: 'site' }); }; }

// ======================================================================
//  2. Who worked on site: only the people registered on that site's team (not the whole HR list)
//     (the installation wrapper of setStage already puts the team in S._people; the newer peopleList reloaded all of HR)
// ======================================================================
{ const base = peopleList; peopleList = async function () { if (S._wmPno && Array.isArray(S._people)) return S._people; return base(); }; }

// ======================================================================
//  3. Delivery-note approval: store issues + signs -> QC manager and factory manager sign (any order) -> approved to leave
// ======================================================================
const canDnQc = () => isCEO() || ME().role === 'qa' || (ME().role === 'dept_head' && ME().dept === 'qa');
const canDnProd = () => isCEO() || ME().role === 'fabrication' || isHead('fabrication');
const DN_APR = { pending: [L('مستنية اعتماد', 'Waiting approval'), 'ret'], approved: [L('معتمدة للخروج', 'Approved to leave'), 'ok'], rejected: [L('مرفوضة — عند المخزن', 'Rejected — back to store'), 'out'] };
const dnPill = d => { const a = DN_APR[d.approval || 'approved'] || DN_APR.approved; return `<span class="pill ${a[1]}">${a[0]}</span>`; };
Object.assign(TR_ST, { dn_approval: [L('الدليفري نوت مستنية اعتماد الجودة ومدير المصنع', 'Delivery notes waiting for QC & factory approval'), 'ret'] });

async function openDnApprove(id, after) {
  const { data: d, error } = await S.sb.from('delivery_notes').select('*').eq('id', id).maybeSingle(); if (error || !d) return fail(error || L('مش لاقي الدليفري نوت', 'Delivery note not found'));
  const items = await fetchAll(() => S.sb.from('fab_items').select('id,mark,piece_no,profile,length_mm,weight_kg,kind,qty').eq('dn_id', d.id).order('mark').order('piece_no'));
  const { data: crt } = d.created_by ? await S.sb.from('profiles').select('full_name').eq('id', d.created_by).maybeSingle() : { data: null };
  const w = items.reduce((a, i) => a + nz(i.weight_kg) * (i.kind === 'sheet' ? nz(i.qty) || 1 : 1), 0);
  const st = (ok, who, at) => ok ? `✔ <b>${esc(who || '')}</b> <span class="muted num">${esc(dtL(at))}</span>` : `<span class="muted">⏳ ${L('لسه', 'not yet')}</span>`;
  const pend = d.approval === 'pending', rej = d.approval === 'rejected';
  const btns = [];
  if (pend && canDnQc() && !d.qc_ok_at) btns.push(`<button class="btn green" data-ok="qc">✔ ${L('اعتماد الجودة', 'QC approve')}</button>`);
  if (pend && canDnProd() && !d.prod_ok_at) btns.push(`<button class="btn green" data-ok="prod">✔ ${L('اعتماد مدير المصنع', 'Factory approve')}</button>`);
  if (pend && (canDnQc() || canDnProd())) btns.push(`<button class="btn ghost" id="dna-rej">⛔ ${L('رفض', 'Reject')}</button>`);
  if (rej && (isStore() || isCEO())) btns.push(`<button class="btn green" id="dna-re">↻ ${L('اتعدلت — ابعتها للاعتماد تاني', 'Fixed — send for approval again')}</button>`);
  btns.push(`<button class="btn ghost" id="dna-pr">🖨 ${L('طباعة', 'Print')}</button>`);
  const m = modal({ wide: true, title: `📝 DN ${d.dn_no} — ${d.project_no} ${pname(d.project_no)}`, body: `
    <div class="form-grid ro"><div><label>${L('الحالة', 'Status')}</label>${dnPill(d)}</div><div><label>${L('إلى', 'To')}</label>${esc(d.to_place || '')}</div>
      <div><label>${L('السواق / العربية', 'Driver / truck')}</label>${esc(d.driver_name || '')} — <span class="ltr">${esc(d.truck_no || '')}</span></div><div><label>${L('الكمية', 'Quantity')}</label>${items.length} ${L('قطعة', 'pcs')} — <b class="num">${fmt(w / 1000, 3)} t</b></div></div>
    ${rej ? `<div class="card" style="border-color:var(--red,#c8102e)"><b>⛔ ${L('سبب الرفض', 'Reason')}</b> (${esc(d.rejected_by_name || '')}): ${esc(d.reject_reason || '')}</div>` : ''}
    <table class="grid" style="margin:8px 0"><tbody>
      <tr><td>1. ${L('المخزن — أصدرها', 'Store — issued')}</td><td>${st(true, crt?.full_name, d.created_at)}</td></tr>
      <tr><td>2. ${L('مدير الجودة', 'QC manager')}</td><td>${st(!!d.qc_ok_at, d.qc_ok_name, d.qc_ok_at)}</td></tr>
      <tr><td>3. ${L('مدير المصنع', 'Factory manager')}</td><td>${st(!!d.prod_ok_at, d.prod_ok_name, d.prod_ok_at)}</td></tr></tbody></table>
    <p class="muted">${L('الجودة ومدير المصنع بيمضوا في نفس الوقت، بأي ترتيب. لما الاتنين يمضوا الدليفري نوت تبقى معتمدة والعربية تطلع.', 'QC and the factory manager sign at the same time, in any order. When both have signed the note is approved and the truck can leave.')}</p>
    <div class="tbl-wrap" style="max-height:260px"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن', 'Weight')}</th></tr></thead><tbody>
      ${items.map(i => `<tr><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td></tr>`).join('')}</tbody></table></div>`,
    foot: btns.join('') });
  const done = async (patch, msg) => { const { error: e } = await S.sb.from('delivery_notes').update(patch).eq('id', d.id); if (e) return fail(e);
    await logEvent({ pcode: d.project_no }, 'trip:dn', `DN ${d.dn_no}: ${msg} (${myName()})`).catch(() => {});
    toast('✔ ' + msg); m.close(); refreshInbox(); after ? after() : go(S.page); };
  $$('[data-ok]', m.el).forEach(b => b.onclick = async () => { if (!(await mySign())) return;
    const who = { by: S.user?.id || null, name: myName(), at: nowIso() };
    if (b.dataset.ok === 'qc') done({ qc_ok_by: who.by, qc_ok_name: who.name, qc_ok_at: who.at }, L('الجودة اعتمدت', 'QC approved'));
    else done({ prod_ok_by: who.by, prod_ok_name: who.name, prod_ok_at: who.at }, L('مدير المصنع اعتمد', 'Factory manager approved')); });
  const rj = $('#dna-rej', m.el); if (rj) rj.onclick = async () => { const r = await prompt2(L('سبب الرفض (هيوصل للمخزن)', 'Reason (goes to the store)'), ''); if (!r) return;
    done({ approval: 'rejected', reject_reason: r, rejected_by_name: myName() }, L('اترفضت ورجعت للمخزن', 'Rejected — back to the store')); };
  const re = $('#dna-re', m.el); if (re) re.onclick = () => done({ approval: 'pending' }, L('اتبعتت للاعتماد تاني', 'Sent for approval again'));
  $('#dna-pr', m.el).onclick = () => printDN(d, null);
}

async function pageDnApprove() {
  $('#page').innerHTML = `<div class="page-head"><h1>📝 ${L('اعتماد الدليفري نوت', 'Delivery-note approval')}</h1></div>
    <p class="muted">${L('بعد ما المخزن يصدر الدليفري نوت، مدير الجودة ومدير المصنع يمضوا عليها في نفس الوقت. العربية ما تطلعش غير لما الاتنين يمضوا.', 'After the store issues a delivery note, the QC manager and the factory manager sign it at the same time. The truck leaves only when both have signed.')}</p><div id="dna-g"></div>`;
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const rows = (await fetchAll(() => S.sb.from('delivery_notes').select('*').or(`approval.neq.approved,approved_at.gte.${since}`).order('id', { ascending: false }))).filter(Boolean);
  const mine = d => d.approval === 'pending' && ((canDnQc() && !d.qc_ok_at) || (canDnProd() && !d.prod_ok_at));
  rows.sort((a, b) => (mine(b) - mine(a)) || (b.id - a.id));
  grid($('#dna-g'), { rows, onRow: d => openDnApprove(d.id), cols: [
    { key: 'dn_no', label: 'DN', f: d => `${mine(d) ? '🔴 ' : ''}<b class="ltr">${esc(d.dn_no)}</b>` },
    { key: 'project_no', label: L('المشروع', 'Project'), f: d => `<span class="ltr">${esc(d.project_no)}</span> ${esc(pname(d.project_no))}` },
    { key: 'created_at', label: L('صدرت', 'Issued'), f: d => `<span class="num">${esc(dtL(d.created_at))}</span>` },
    { key: 'qc_ok_name', label: L('الجودة', 'QC'), f: d => d.qc_ok_at ? '✔ ' + esc(d.qc_ok_name || '') : '⏳' },
    { key: 'prod_ok_name', label: L('مدير المصنع', 'Factory'), f: d => d.prod_ok_at ? '✔ ' + esc(d.prod_ok_name || '') : '⏳' },
    { key: 'approval', label: L('الحالة', 'Status'), f: d => dnPill(d) }] });
  if (S._dnOpen) { const id = S._dnOpen; S._dnOpen = null; openDnApprove(id); }
}
Object.assign(PAGES, { qa_dn: { t: 'اعتماد الدليفري نوت', ico: '📝', r: () => pageDnApprove(), g: 'qa' }, fab_dn: { t: 'اعتماد الدليفري نوت', ico: '📝', r: () => pageDnApprove(), g: 'fab' },
  store_dn: { t: 'اعتماد الدليفري نوت', ico: '📝', r: () => pageDnApprove(), g: 'store' } });
Object.assign(EN, { 'اعتماد الدليفري نوت': 'Delivery-note approval' });
NOTICE_GO.dn_ok = n => { S._dnOpen = Number(n?.ref) || null; return canDnQc() && !isCEO() ? 'qa_dn' : canDnProd() && !isCEO() ? 'fab_dn' : isStore() && !isCEO() ? 'store_dn' : 'qa_dn'; };

// the site cannot receive a note that is not approved yet
{ const base = receiveDN; receiveDN = async function (d) {
    if (d.status !== 'received' && d.approval && d.approval !== 'approved') return toast(L('الدليفري نوت دي لسه ما اتعمدتش من الجودة ومدير المصنع', 'This delivery note is not approved by QC and the factory manager yet'), true);
    return base(d); }; }

// the printout says clearly when a note is not approved
{ const base = printDN; printDN = async function (dn, items) {
    if (!dn || !dn.approval || dn.approval === 'approved') return base(dn, items);
    const warn = `<div class="dn-wait pg-keep">⚠ ${dn.approval === 'rejected' ? 'REJECTED — مرفوضة' : 'NOT APPROVED YET — مستنية اعتماد الجودة ومدير المصنع'} — ${'DO NOT DISPATCH — ممنوع الخروج'}</div>`;
    const op = printPages; printPages = (inner, name, opt) => { printPages = op; return op(inner.replace('</h2>', '</h2>' + warn), name.replace('.pdf', ' - NOT APPROVED.pdf'), opt); };
    try { return await base(dn, items); } finally { printPages = op; } }; }
