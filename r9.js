/* RAFCO ERP 2.6 — round 8, batch 3 (store):
   23 custody register (manual + Excel) held by "المخزن الرئيسي — رافكو" until handed over; project returns / excess → RAFCO stock with the source project
   24 nesting remnants: coded (RM-PL / RM-BM), back to RAFCO stock, labels with QR, used first in the next nesting
   25 store in/out is a read-only log; additions only from PO receipts (auto code); issue only from fabrication material requests; transfers between projects; leftovers back
   26 shortages: persistent alert to fabrication + PM (⚠ on the project card) until a received PO covers it; "make PR"
   27 "sheeting has not arrived" alert from the site (no quantities) → procurement / PM / site, closed by PO + site receipt
   28 site receipt of a PO with the same seal as the delivery note (signature + biometric / password + mandatory GPS) → procurement attaches the supplier invoice
   29 the site asks the store for the remainder (bolts / fabricated items); not available → alert + "make PR for the rest"
   30 spare parts: a store of their own (codes, Excel, PR by the maintenance manager, PO receipt "into spare parts", issue to a machine = maintenance cost)
   31 manual opening stock is marked "رصيد افتتاحي" and the CEO can lock it per type */
'use strict';

const isFab = () => isCEO() || ME().role === 'fabrication' || (typeof isHead === 'function' && isHead('fabrication'));
let OLOCK = {};
async function loadOLock() { try { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'opening_lock').maybeSingle(); OLOCK = data?.value || {}; } catch (e) { OLOCK = {}; } return OLOCK; }
const projSel = (id, cur = '') => `<select id="${id}"><option value=""></option>${(S.projects || []).filter(p => /^P\d+$/.test(p.project_no)).map(p => `<option value="${esc(p.project_no)}" ${p.project_no === cur ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name || '')}</option>`).join('')}</select>`;
const lineTxt = l => [l.descr, l.type, l.grade, l.thk ? 't' + fmt(l.thk) : '', l.size, l.length ? 'L=' + fmt(l.length) + ' m' : ''].filter(Boolean).join(' ');
async function projBalance(pno) {   // balance per code inside one project
  const mv = await fetchAll(() => S.sb.from('movements').select('code,descr,qty_in,qty_out,qty_ret').eq('project_no', pno)).catch(() => []);
  const b = {}; mv.forEach(m => { if (!m.code) return; b[m.code] = (b[m.code] || 0) + nz(m.qty_in) - nz(m.qty_out) + nz(m.qty_ret); }); return b;
}

// ======================================================================
//  25. the in / out log is read-only
// ======================================================================
{ const ce = can.edit; can.edit = () => S.page !== 'moves' && ce(); }
{ const base = PAGES.moves?.r; if (base) PAGES.moves.r = async () => { await base(); $('#page .page-head')?.insertAdjacentHTML('afterend', `<div class="msg in">📒 ${L('السجل ده للقراءة بس — الإضافة بتتعمل من استلام أوامر الشراء، والصرف من طلبات صرف التصنيع، والتحويل والمرتجع من صفحة "طلبات صرف التصنيع".', 'Read-only log — additions come from PO receipts, issues from fabrication material requests, transfers and returns from the material-requests page.')}</div>`); }; }

// ======================================================================
//  25 / 26. fabrication material requests
// ======================================================================
const ML_ST = { pending: [L('مستني المخزن', 'Waiting for the store'), 'gray'], available: [L('متوفر', 'Available'), 'in'], short: [L('⚠ ناقص', '⚠ Short'), 'out'], issued: [L('اتصرف', 'Issued'), 'in'], cancelled: [L('ملغي', 'Cancelled'), 'gray'] };
const MQ_ST = { open: [L('مفتوح', 'Open'), 'ret'], partial: [L('اتصرف جزء', 'Partly issued'), 'ret'], done: [L('اتصرف', 'Issued'), 'in'], cancelled: [L('ملغي', 'Cancelled'), 'gray'] };
async function pageMatReqs(side) {
  const [rs, ls] = await Promise.all([fetchAll(() => S.sb.from('mat_requests').select('*').order('id', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('mat_req_lines').select('id,req_id,status')).catch(() => [])]);
  const n = (id, st) => ls.filter(l => l.req_id === id && (!st || l.status === st)).length;
  $('#page').innerHTML = `<div class="page-head"><h1>📤 ${side === 'store' ? L('طلبات صرف التصنيع', 'Fabrication material requests') : L('طلبات صرف المواد', 'Material requests')}</h1><div class="grow"></div>
      ${side === 'fab' && isFab() ? `<button class="btn green" id="mq-new">+ ${L('طلب صرف مواد', 'New material request')}</button>` : ''}
      ${side === 'store' && isStore() ? `<button class="btn ghost" id="mq-ret">♻ ${L('زيادة / مرتجع مشروع ← ستوك رافكو', 'Project excess / return → RAFCO stock')}</button>` : ''}</div>
    <p class="muted">${side === 'store' ? L('الصرف من المخزن بيتعمل من هنا بس: علّم كل بند متوفر واصرفه، أو ناقص (بيروح تنبيه للتصنيع ومدير المشروع لحد ما أمر شراء يوصل)، أو حوّله من مشروع تاني.', 'Issuing is done only from here: issue what is available, mark what is short (fabrication and the PM are alerted until a PO arrives) or transfer it from another project.')
      : L('الطلب بيتعمل من بنود أوامر الشراء بتاعة المشروع (أو طلبات الشراء لو لسه مفيش أمر شراء). البواقي بترجع للمخزن بنفس الكود أو بكود جديد لو المقاس اتغير.', 'Requests are built from the project PO lines (or PR lines when there is no PO yet). Leftovers go back with the same code, or a new code when the size changed.')}</p><div id="mq-g"></div>`;
  grid($('#mq-g'), { rows: rs, footer: false, onRow: r => openMatReq(r.id, side), cols: [{ key: 'mr_no', label: L('الرقم', 'No.'), f: r => `<b class="ltr">${esc(r.mr_no || '#' + r.id)}</b>` },
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span> ${esc(pname(r.project_no))}` }, { key: 'n', label: L('بنود', 'Lines'), num: true, v: r => n(r.id) },
    { key: 'sh', label: L('ناقص', 'Short'), num: true, v: r => n(r.id, 'short'), f: r => n(r.id, 'short') ? `<b class="neg">${n(r.id, 'short')}</b>` : '' },
    { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${MQ_ST[r.status]?.[1]}">${esc(MQ_ST[r.status]?.[0] || r.status)}</span>` }, { key: 'requested_by_name', label: L('طلبه', 'By') },
    { key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 10))}</span>` }] });
  if ($('#mq-new')) $('#mq-new').onclick = () => newMatReq();
  if ($('#mq-ret')) $('#mq-ret').onclick = () => projectExcess();
}
async function newMatReq() {
  const m = modal({ wide: true, title: '📤 ' + L('طلب صرف مواد للتصنيع', 'Material request for fabrication'), body: `<div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')} *</label>${projSel('nq-p')}</div>
      <div class="field span2"><label>${L('بحث', 'Search')}</label><input id="nq-q" type="search"></div></div><div id="nq-l" class="tbl-wrap" style="max-height:360px"></div>
      <div class="field"><label>${L('ملاحظات', 'Notes')}</label><input id="nq-n"></div>`, foot: `<button class="btn green" id="nq-ok">📤 ${L('إرسال للمخزن', 'Send to the store')}</button>` });
  let cand = [];
  $('#nq-p', m.el).onchange = async () => { const p = $('#nq-p', m.el).value; if (!p) return; $('#nq-l', m.el).innerHTML = '<div class="loading">…</div>';
    const pos = await fetchAll(() => S.sb.from('purchase_orders').select('id,po_no,status').eq('project_no', p)).catch(() => []);
    const pol = pos.length ? await fetchAll(() => S.sb.from('v_po_lines').select('*').in('po_id', pos.filter(x => x.status !== 'cancelled').map(x => x.id))).catch(() => []) : [];
    const prs = await fetchAll(() => S.sb.from('purchase_requests').select('id,pr_no,category,status').eq('project_no', p).neq('status', 'cancelled')).catch(() => []);
    const prl = prs.length ? await fetchAll(() => S.sb.from('pr_lines').select('*').in('pr_id', prs.filter(x => ['plates', 'hot_rolled', 'consumables', 'fasteners'].includes(x.category)).map(x => x.id))).catch(() => []) : [];
    const usedPr = new Set(pol.map(l => l.pr_line_id).filter(Boolean));
    const done = await fetchAll(() => S.sb.from('mat_req_lines').select('po_line_id,pr_line_id,qty,status').neq('status', 'cancelled')).catch(() => []);
    const asked = (k, id) => done.filter(x => x[k] === id).reduce((a, x) => a + nz(x.qty), 0);
    cand = pol.map(l => ({ src: 'po', po_line_id: l.id, code: l.code, descr: l.descr, type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: l.length, unit_wt: l.unit_wt, unit: l.unit, total: nz(l.qty), got: nz(l.received), left: nz(l.qty) - asked('po_line_id', l.id), ref: pos.find(x => x.id === l.po_id)?.po_no }))
      .concat(prl.filter(l => !usedPr.has(l.id)).map(l => ({ src: 'pr', pr_line_id: l.id, code: l.code, descr: l.descr || l.item, type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: l.length, unit_wt: l.unit_wt, unit: l.unit, total: nz(l.ordered ?? l.qty), got: 0, left: nz(l.ordered ?? l.qty) - asked('pr_line_id', l.id), ref: prs.find(x => x.id === l.pr_id)?.pr_no })));
    // 2.35 (N101): no bolts / nuts / washers / anchors in a production material request — the site gets them
    const BOLT = /\b(bolts?|nuts?|washers?|anchors?|studs?|fasteners?|hsfg|tc bolt)\b|مسامير|مسمار|صواميل|صامولة|وردة|انكور|أنكور/i;
    cand = cand.filter(c => !/fasten/i.test(String(c.type || '')) && !BOLT.test(`${c.code || ''} ${c.descr || ''} ${c.type || ''}`));
    prl.forEach(l => { const pr = prs.find(x => x.id === l.pr_id); if (pr?.category === 'fasteners') cand = cand.filter(c => c.pr_line_id !== l.id); });
    // 2.35 (N102): the request comes from the nesting plan; no nesting → an estimate from the part list (+8 % waste); none → the PO / PR lines
    const src0 = await mqPlanLines(p, cand, done).catch(e => { console.warn(e); return null; });
    const nOther = cand.length; if (src0 && src0.lines.length) cand = mqMerge(cand, src0);
    const SRC_T = { nest: '✂ ' + L('من النستنج المعتمد', 'From the approved nesting'), est: '📋 ' + L('تقديري — من البارت ليست من غير نستنج (+8% هالك)', 'Estimate — from the part list without nesting (+8% waste)'), po: '🧾 ' + L('من أوامر / طلبات الشراء (مفيش نستنج ولا بارت ليست)', 'From the POs / PRs (no nesting, no part list)') };
    $('#nq-src', m.el)?.remove(); $('#nq-l', m.el).insertAdjacentHTML('beforebegin', `<div id="nq-src" class="msg ${src0?.kind === 'est' ? 'wait' : 'ok'}" style="margin:6px 0">${SRC_T[src0?.lines.length ? src0.kind : 'po']}${src0?.lines.length ? ' — ' + L('الصاج / القطاعات من الخطة، وباقي الخامات (المستهلكات وغيرها) من أوامر وطلبات الشراء', 'plates / profiles from the plan; the other materials (consumables etc.) from the POs / PRs') : ''}</div>`);
    $('#nq-l', m.el).innerHTML = cand.length ? `<table class="grid"><thead><tr><th></th><th>${L('المرجع', 'Ref')}</th><th>${L('الصنف', 'Item')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('وصل', 'Received')}</th><th>${L('اطلب', 'Request')}</th></tr></thead><tbody>
      ${cand.map((c, i) => `<tr data-q="${esc(lineTxt(c).toLowerCase() + ' ' + String(c.code || '').toLowerCase())}"><td><input type="checkbox" data-c="${i}"></td><td class="ltr">${esc(c.ref || '')}${c.src === 'pr' ? ' <span class="pill gray">PR</span>' : ''}</td>
        <td class="ltr">${esc(c.code || '')} ${esc(lineTxt(c))}</td><td class="num">${fmt(c.total)} ${esc(c.unit || '')}</td><td class="num">${c.src === 'po' ? fmt(c.got) : '—'}</td><td><input data-qq="${i}" value="${Math.max(0, c.left)}" style="width:80px" class="ltr"></td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">${L('مفيش أوامر شراء أو طلبات شراء مواد للمشروع ده', 'No POs or material PRs for this project')}</div>`; };
  $('#nq-q', m.el).oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('tr[data-q]', m.el).forEach(tr => tr.style.display = !q || tr.dataset.q.includes(q) ? '' : 'none'); };
  $('#nq-ok', m.el).onclick = async () => { const p = $('#nq-p', m.el).value; const sel = $$('[data-c]:checked', m.el).map(x => Number(x.dataset.c)).map(i => ({ ...cand[i], qty: Number($(`[data-qq="${i}"]`, m.el).value) })).filter(x => x.qty > 0);
    if (!p || !sel.length) return toast(L('اختار المشروع والبنود والكميات', 'Pick the project, lines and quantities'), true);
    try { const mr_no = await seqNo('mat_requests', 'MQ');
      const { data: r, error } = await S.sb.from('mat_requests').insert({ mr_no, project_no: p, note: $('#nq-n', m.el).value.trim() || null, requested_by_name: myName() }).select().single(); if (error) throw error;
      const { error: e2 } = await S.sb.from('mat_req_lines').insert(sel.map(x => ({ req_id: r.id, src: x.src, po_line_id: x.po_line_id || null, pr_line_id: x.pr_line_id || null, code: x.code || null, descr: x.descr || null, type: x.type || null, grade: x.grade || null,
        thk: x.thk === '' || x.thk == null ? null : Number(x.thk) || null, size: x.size == null ? null : String(x.size), length: x.length === '' || x.length == null ? null : Number(x.length) || null, unit_wt: x.unit_wt || null, unit: x.unit || null, qty: x.qty, by_name: myName() }))); if (e2) throw e2;
      await notify(['storekeeper'], `📤 ${mr_no} — ${p}: ${L('طلب صرف مواد من التصنيع', 'material request from fabrication')} (${sel.length})`, { project_no: p, kind: 'matreq_s', ref: r.id });
      m.close(); toast(L('اتبعت للمخزن ✔', 'Sent to the store ✔')); refreshInbox(); pageMatReqs('fab'); } catch (e) { fail(e); } };
}
async function openMatReq(id, side) {
  const [{ data: r }, ls] = await Promise.all([S.sb.from('mat_requests').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('mat_req_lines').select('*').eq('req_id', id).order('id'))]); if (!r) return;
  const bal = await projBalance(r.project_no), st = side === 'store' && isStore(), fab = side === 'fab' && (isFab() || pmRole());
  const m = modal({ wide: true, title: `📤 ${r.mr_no || ''} — ${r.project_no} ${pname(r.project_no)}`, body: `<p class="muted">${L('طلبه', 'By')}: ${esc(r.requested_by_name || '')} — ${esc(String(r.created_at).slice(0, 10))}${r.note ? ' — ' + esc(r.note) : ''}</p>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('مطلوب', 'Asked')}</th><th>${L('اتصرف', 'Issued')}</th><th>${L('رصيد المشروع', 'Project stock')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
    ${ls.map(l => `<tr><td class="ltr">${esc(l.code || '')} ${esc(lineTxt(l))}${l.from_project ? ` <span class="pill ret">⇄ ${esc(l.from_project)}</span>` : ''}</td><td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td><td class="num">${fmt(l.issued)}</td>
      <td class="num">${l.code ? fmt(bal[l.code] || 0) : '—'}</td><td><span class="pill ${ML_ST[l.status]?.[1]}">${esc(ML_ST[l.status]?.[0] || l.status)}</span>${l.short_note ? `<div class="muted">${esc(l.short_note)}</div>` : ''}</td>
      <td style="white-space:nowrap">${st && !['issued', 'cancelled'].includes(l.status) ? `<button class="btn green sm" data-is="${l.id}">📤 ${L('صرف', 'Issue')}</button> <button class="btn red sm" data-sh="${l.id}">✖ ${L('ناقص', 'Short')}</button> <button class="btn ghost sm" data-tf="${l.id}">⇄ ${L('من مشروع تاني', 'From another project')}</button>` : ''}
        ${fab && l.status === 'short' && !l.pr_id ? `<button class="btn green sm" data-pr="${l.id}">🛒 ${L('اعمل طلب شراء', 'Make PR')}</button>` : ''}${l.pr_id ? ` <span class="pill gray">PR ✔</span>` : ''}
        ${fab && nz(l.issued) > 0 ? `<button class="btn ghost sm" data-rt="${l.id}">↩ ${L('رجّع بواقي', 'Return leftover')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` });
  addChat?.('matreq', r.id, `📤 ${r.mr_no || ''}`, r.project_no, ['storekeeper', 'fabrication']);
  const L1 = lid => ls.find(x => x.id === Number(lid)), reopen = () => { m.close(); openMatReq(id, side); };
  const refreshReq = async () => { const xs = await fetchAll(() => S.sb.from('mat_req_lines').select('status').eq('req_id', id)); const live = xs.filter(x => x.status !== 'cancelled');
    const st2 = live.every(x => x.status === 'issued') ? 'done' : live.some(x => x.status === 'issued') ? 'partial' : 'open'; await S.sb.from('mat_requests').update({ status: st2 }).eq('id', id); };
  const mv = (l, extra) => ({ mv_date: today(), code: l.code, descr: l.descr, type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: l.length, unit_wt: l.unit_wt, qty_in: 0, qty_out: 0, qty_ret: 0, store: 'RAFCO ALJUBAIL', ...extra });
  $$('[data-is]', m.el).forEach(b => b.onclick = async () => { const l = L1(b.dataset.is), left = nz(l.qty) - nz(l.issued);
    const q = Number(await prompt2(`${L('كمية الصرف', 'Qty to issue')} — ${l.code || ''} ${lineTxt(l)}`, String(Math.max(0, Math.min(left, l.code ? nz(bal[l.code]) : left))))); if (!(q > 0)) return;
    if (l.code && q > nz(bal[l.code]) + 1e-9 && !(await confirmBox(L('الكمية أكبر من رصيد المشروع — تكمل؟', 'More than the project stock — continue?')))) return;
    const { error } = await S.sb.from('movements').insert(mv(l, { voucher: 'صرف', project_no: r.project_no, qty_out: q, note: `${r.mr_no} — ${L('صرف للتصنيع', 'issued to fabrication')}` })); if (error) return fail(error);
    const iss = nz(l.issued) + q; await S.sb.from('mat_req_lines').update({ issued: iss, status: iss >= nz(l.qty) - 1e-9 ? 'issued' : 'available', updated_at: new Date().toISOString(), by_name: myName() }).eq('id', l.id);
    await refreshReq(); await notify(['fabrication', 'dept:fabrication'], `📤 ${r.mr_no} ${r.project_no}: ${L('اتصرف', 'issued')} ${fmt(q)} × ${l.code || lineTxt(l)}`, { project_no: r.project_no, kind: 'matreq_f', ref: r.id }); refreshInbox(); reopen(); });
  $$('[data-sh]', m.el).forEach(b => b.onclick = async () => { const l = L1(b.dataset.sh); const n = await prompt2(L('ملاحظة النقص (اختياري)', 'Shortage note (optional)')); if (n === null) return;
    await S.sb.from('mat_req_lines').update({ status: 'short', short_at: new Date().toISOString(), short_note: n || null, covered_at: null, by_name: myName() }).eq('id', l.id);
    await notify(['fabrication', 'dept:fabrication', 'pm'], `⚠ ${r.project_no} ${r.mr_no}: ${L('ناقص في المخزن', 'short in the store')} — ${l.code || ''} ${lineTxt(l)} (${fmt(nz(l.qty) - nz(l.issued))})${n ? ' — ' + n : ''}`, { project_no: r.project_no, kind: 'matreq_f', ref: r.id }); refreshInbox(); reopen(); });
  $$('[data-tf]', m.el).forEach(b => b.onclick = () => transferFrom(r, L1(b.dataset.tf), reopen));
  $$('[data-pr]', m.el).forEach(b => b.onclick = () => { const l = L1(b.dataset.pr); m.close();
    const cat = /plate|sheet|flat/i.test(l.type || l.descr || '') ? 'plates' : l.type ? 'hot_rolled' : 'consumables';
    prForm({ category: cat, dept: 'fabrication', project_no: r.project_no, note: `${r.mr_no} — ${L('نقص في المخزن', 'store shortage')}`, after: async pr => { if (pr) await S.sb.from('mat_req_lines').update({ pr_id: pr.id }).eq('id', l.id); } },
      [cat === 'consumables' ? { item: lineTxt(l) || l.code, unit: l.unit || 'PCS', qty: String(nz(l.qty) - nz(l.issued)) } : { type: l.type, grade: l.grade, thk: l.thk == null ? '' : String(l.thk), size: l.size || '', length: l.length == null ? '' : String(l.length), qty: String(nz(l.qty) - nz(l.issued)), unit: 'PC' }]); });
  $$('[data-rt]', m.el).forEach(b => b.onclick = () => returnLeftover(r, L1(b.dataset.rt), reopen));
}
async function transferFrom(r, l, after) {
  if (!l.code) return toast(L('البند ده من غير كود — مينفعش يتحول', 'This line has no code'), true);
  const mv = await fetchAll(() => S.sb.from('movements').select('project_no,qty_in,qty_out,qty_ret').eq('code', l.code)).catch(() => []);
  const by = {}; mv.forEach(x => { if (!x.project_no || x.project_no === r.project_no) return; by[x.project_no] = (by[x.project_no] || 0) + nz(x.qty_in) - nz(x.qty_out) + nz(x.qty_ret); });
  const src = Object.entries(by).filter(([, b]) => b > 1e-9);
  if (!src.length) return toast(L('الكود ده مش موجود في أي مشروع تاني', 'This code is not in stock on any other project'), true);
  const m = modal({ title: `⇄ ${L('تحويل من مشروع تاني', 'Transfer from another project')} — ${l.code}`, body: `<div class="form-grid"><div class="field span2"><label>${L('من مشروع', 'From project')}</label><select id="tf-p">${src.map(([p, b]) => `<option value="${esc(p)}">${esc(p)} — ${esc(p === '1001' ? MAIN_STORE : pname(p))} (${fmt(b)})</option>`).join('')}</select></div>
      <div class="field"><label>${L('الكمية', 'Qty')}</label><input type="number" id="tf-q" value="${nz(l.qty) - nz(l.issued)}"></div></div><p class="muted">${L('بيتسجل صرف من المشروع التاني وإضافة لمشروعك، ومدير المشروع التاني بيوصله تنبيه بالعجز.', 'A transfer out of the other project and into yours is recorded; the other PM is alerted about the shortfall.')}</p>`,
    foot: `<button class="btn green" id="tf-ok">⇄ ${L('حوّل', 'Transfer')}</button>` });
  $('#tf-ok', m.el).onclick = async () => { const p = $('#tf-p', m.el).value, q = Number($('#tf-q', m.el).value), b = by[p]; if (!(q > 0) || q > b + 1e-9) return toast(L('الكمية أكبر من الموجود', 'More than available'), true);
    const base = { mv_date: today(), code: l.code, descr: l.descr, type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: l.length, unit_wt: l.unit_wt, qty_ret: 0, store: 'RAFCO ALJUBAIL' };
    const { error } = await S.sb.from('movements').insert([{ ...base, voucher: 'صرف', project_no: p, qty_in: 0, qty_out: q, note: `${L('تحويل لمشروع', 'Transfer to project')} ${r.project_no} — ${r.mr_no}` },
      { ...base, voucher: 'اضافه', project_no: r.project_no, qty_in: q, qty_out: 0, note: `${L('تحويل من مشروع', 'Transfer from project')} ${p}` }]); if (error) return fail(error);
    await S.sb.from('mat_req_lines').update({ from_project: p, status: 'available', by_name: myName() }).eq('id', l.id);
    await logEvent({ pcode: r.project_no }, 'note', `⇄ ${fmt(q)} × ${l.code} ${L('من', 'from')} ${p}`); if (p !== '1001') await logEvent({ pcode: p }, 'note', `⇄ ${fmt(q)} × ${l.code} ${L('اتحول لـ', 'moved to')} ${r.project_no}`);
    if (p !== '1001') await notify('pm', `⚠ ${p}: ${L('اتسحب من مخزن مشروعك', 'taken from your project stock')} ${fmt(q)} × ${l.code} ${lineTxt(l)} ${L('لمشروع', 'for project')} ${r.project_no} — ${L('مشروعك بقى عنده عجز في الصنف ده', 'your project is now short of this item')}`, { project_no: p, kind: 'pm' });
    m.close(); toast(L('اتحول ✔ — اصرفه دلوقتي', 'Transferred ✔ — now issue it')); after(); };
}
async function returnLeftover(r, l, after) {
  const m = modal({ title: `↩ ${L('رجوع بواقي للمخزن', 'Return leftover')} — ${l.code || ''}`, body: `<p class="ltr">${esc(lineTxt(l))}</p><div class="form-grid"><div class="field"><label>${L('العدد', 'Qty')}</label><input type="number" id="rl-q" value="1"></div>
      <div class="field"><label>${L('الطول الجديد m (لو اتقص)', 'New length m (if cut)')}</label><input type="number" step="0.001" id="rl-l" placeholder="${esc(l.length ?? '')}"></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="rl-n"></div></div><p class="muted">${L('نفس المقاس = نفس الكود. لو الطول اتغير بيطلع كود جديد بالطول الجديد.', 'Same size = same code; a changed length gets a new code.')}</p>`,
    foot: `<button class="btn green" id="rl-ok">↩ ${L('رجّع', 'Return')}</button>` });
  $('#rl-ok', m.el).onclick = async () => { const q = Number($('#rl-q', m.el).value), nl = Number($('#rl-l', m.el).value) || null; if (!(q > 0)) return;
    const changed = nl && Math.abs(nl - nz(l.length)) > 1e-6, code = changed ? `${l.code || 'MT'}-L${Math.round(nl * 1000)}` : l.code;
    const { error } = await S.sb.from('movements').insert({ mv_date: today(), voucher: 'ارتجاع', project_no: r.project_no, code, descr: (l.descr || '') + (changed ? ` (L=${nl} m)` : ''), type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: changed ? nl : l.length,
      unit_wt: changed && l.unit_wt && l.length ? nz(l.unit_wt) / nz(l.length) * nl : l.unit_wt, qty_in: 0, qty_out: 0, qty_ret: q, store: 'RAFCO ALJUBAIL', note: `${r.mr_no} — ${L('بواقي من التصنيع', 'leftover from fabrication')} ${$('#rl-n', m.el).value.trim()}`.trim() }); if (error) return fail(error);
    await notify(['storekeeper'], `↩ ${r.project_no}: ${L('بواقي راجعة من التصنيع', 'leftover back from fabrication')} ${fmt(q)} × ${code}`, { project_no: r.project_no, kind: 'matreq_s', ref: r.id });
    m.close(); toast(L('اترجعت ✔', 'Returned ✔')); after(); };
}
// 23. project returns / excess material → RAFCO stock (the source project is recorded)
async function projectExcess() {
  const m = modal({ wide: true, title: '♻ ' + L('زيادة / مرتجع مشروع ← ستوك رافكو', 'Project excess / return → RAFCO stock'), body: `<div class="form-grid"><div class="field span2"><label>${L('من مشروع', 'From project')}</label>${projSel('px-p')}</div></div><div id="px-l"></div>`,
    foot: `<button class="btn green" id="px-ok">♻ ${L('حوّل لستوك رافكو', 'Move to RAFCO stock')}</button>` });
  let rows = [];
  $('#px-p', m.el).onchange = async () => { const p = $('#px-p', m.el).value; if (!p) return; const mv = await fetchAll(() => S.sb.from('movements').select('*').eq('project_no', p)).catch(() => []);
    const by = {}; mv.forEach(x => { if (!x.code) return; const o = by[x.code] = by[x.code] || { ...x, bal: 0 }; o.bal += nz(x.qty_in) - nz(x.qty_out) + nz(x.qty_ret); });
    rows = Object.values(by).filter(x => x.bal > 1e-9);
    $('#px-l', m.el).innerHTML = rows.length ? `<table class="grid"><thead><tr><th>${L('الكود', 'Code')}</th><th>${L('الصنف', 'Item')}</th><th>${L('الرصيد', 'Balance')}</th><th>${L('يتحول', 'Move')}</th></tr></thead><tbody>
      ${rows.map((x, i) => `<tr><td class="ltr">${esc(x.code)}</td><td class="ltr">${esc(lineTxt(x))}</td><td class="num">${fmt(x.bal)}</td><td><input data-x="${i}" value="0" style="width:80px" class="ltr"></td></tr>`).join('')}</tbody></table>` : `<div class="empty">${L('مفيش رصيد للمشروع ده', 'No stock on this project')}</div>`; };
  $('#px-ok', m.el).onclick = async () => { const p = $('#px-p', m.el).value; const sel = rows.map((x, i) => ({ x, q: Number($(`[data-x="${i}"]`, m.el)?.value) })).filter(o => o.q > 0); if (!p || !sel.length) return toast(L('اكتب الكميات', 'Enter quantities'), true);
    if (sel.some(o => o.q > o.x.bal + 1e-9)) return toast(L('كمية أكبر من الرصيد', 'More than the balance'), true);
    const ins = []; sel.forEach(({ x, q }) => { const b = { mv_date: today(), code: x.code, descr: x.descr, type: x.type, grade: x.grade, thk: x.thk, size: x.size, length: x.length, unit_wt: x.unit_wt, price: x.price, qty_ret: 0, store: 'RAFCO ALJUBAIL' };
      ins.push({ ...b, voucher: 'صرف', project_no: p, qty_in: 0, qty_out: q, note: L('زيادة مشروع اتحولت لستوك رافكو', 'project excess moved to RAFCO stock') }, { ...b, voucher: 'اضافه', project_no: '1001', qty_in: q, qty_out: 0, note: `${L('زيادة / مرتجع من مشروع', 'excess / return from project')} ${p}` }); });
    const { error } = await S.sb.from('movements').insert(ins); if (error) return fail(error);
    await logEvent({ pcode: p }, 'note', `♻ ${sel.length} ${L('صنف اتحول لستوك رافكو', 'items moved to RAFCO stock')}`); m.close(); toast(L('اتحولت لستوك رافكو ✔', 'Moved to RAFCO stock ✔')); };
}

// ======================================================================
//  24. nesting remnants
// ======================================================================
{ const b1 = nestPlatesUI; nestPlatesUI = function (pno, el, parts) { loadRems(); return b1(pno, el, parts); }; }

// ======================================================================
//  28. site receipt of a PO: signature + device / password + mandatory GPS, then the supplier invoice
// ======================================================================
// after any receipt: shortages covered, site requests closed, spare parts placed

// ======================================================================
//  27 / 29. site requests
// ======================================================================
const SR_ST = { open: [L('مفتوح', 'Open'), 'out'], store: [L('عند المخزن', 'With the store'), 'ret'], available: [L('متوفر — هيتشحن', 'Available — shipping'), 'in'], short: [L('مش متوفر', 'Not available'), 'out'], po: [L('اتعمل طلب شراء', 'PR / PO raised'), 'ret'], closed: [L('اتقفل', 'Closed'), 'gray'], cancelled: [L('ملغي', 'Cancelled'), 'gray'] };
var pageSiteReqs;   // replaced later — see the newer version
async function newSheetingAlert() {
  const m = modal({ title: '⚠ ' + L('الشيتنج ما وصلش الموقع', 'Sheeting has not arrived at site'), body: `<div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')} *</label>${projSel('ns-p')}</div><div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="ns-n"></div></div>
    <p class="muted">${L('مش محتاج كميات — البرنامج بيربطه بطلب الشيتنج اللي طالع من الديتيلنج.', 'No quantities needed — it is linked to the sheeting PR from detailing.')}</p>`, foot: `<button class="btn red" id="ns-ok">⚠ ${L('ابعت التنبيه', 'Send the alert')}</button>` });
  $('#ns-ok', m.el).onclick = async () => { const p = $('#ns-p', m.el).value; if (!p) return toast(L('اختار المشروع', 'Choose the project'), true);
    const { data: pr } = await S.sb.from('purchase_requests').select('id,pr_no').eq('project_no', p).eq('category', 'sheeting').neq('status', 'cancelled').order('id', { ascending: false }).limit(1).maybeSingle();
    const { data: po } = pr ? await S.sb.from('purchase_orders').select('id,po_no,status').eq('pr_id', pr.id).neq('status', 'cancelled').limit(1).maybeSingle() : { data: null };
    try { const sr_no = await seqNo('site_requests', 'SR');
      const { data: r, error } = await S.sb.from('site_requests').insert({ sr_no, kind: 'sheeting', project_no: p, status: po ? 'po' : 'open', pr_id: pr?.id || null, po_id: po?.id || null, note: $('#ns-n', m.el).value.trim() || null, requested_by_name: myName() }).select().single(); if (error) throw error;
      await notify(['procurement', 'pm', 'dept:installation'], `⚠ ${sr_no} ${p}: ${L('الشيتنج ما وصلش الموقع', 'sheeting has not arrived at site')}${pr ? ' — ' + pr.pr_no : ' — ' + L('مفيش طلب شراء شيتنج من الديتيلنج!', 'no sheeting PR from detailing!')}${po ? ' — ' + po.po_no : ''}`, { project_no: p, kind: 'sitereq', ref: r.id });
      m.close(); toast(L('اتبعت ✔', 'Sent ✔')); refreshInbox(); pageSiteReqs('inst'); } catch (e) { fail(e); } };
}
var newRemainder;   // replaced later — see the newer version
var openSiteReq;   // replaced later — see the newer version

// ======================================================================
//  30 / 31. spare parts store + opening-stock lock
// ======================================================================
// PO receipt of spare parts → "into spare parts"
// only the maintenance manager raises spare-parts PRs
// generic Excel import (first sheet, header row)
function xlImport(title, cols, save) {
  const m = modal({ title: '📥 ' + title, body: `<p class="muted">${L('أول صف عناوين الأعمدة', 'First row = column headers')}: <span class="ltr">${esc(cols)}</span></p><input type="file" id="xi-f" accept=".xlsx,.xls,.csv"><div id="xi-p"></div>`, foot: `<button class="btn green" id="xi-ok" disabled>📥 ${L('استيراد', 'Import')}</button>` });
  let rows = [];
  $('#xi-f', m.el).onchange = async e => { const f = e.target.files[0]; if (!f) return; await needXlsx(); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
    rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' }).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [String(k).trim().toLowerCase().replace(/\s+/g, '_'), typeof v === 'string' ? v.trim() : v]))).filter(r => r.name);
    $('#xi-p', m.el).innerHTML = `<p>${rows.length} ${L('صف', 'rows')}</p>`; $('#xi-ok', m.el).disabled = !rows.length; };
  $('#xi-ok', m.el).onclick = async () => { $('#xi-ok', m.el).disabled = true; try { await save(rows); m.close(); toast(`${rows.length} ✔`); } catch (e) { fail(e); $('#xi-ok', m.el).disabled = false; } };
}

// ---------- 23 / 31. custody: register (manual + Excel), main store label, opening lock ----------
new MutationObserver(() => { const g = $('#cu-g'); if (!g) return; $$('td', g).forEach(td => { if (td.childNodes[0]?.nodeType === 3 && /^🏬 (ستوك|Stock)/.test(td.textContent) && !td.dataset.r9) { td.dataset.r9 = '1'; td.innerHTML = td.innerHTML.replace(/🏬 (ستوك|Stock)/, '🏬 ' + MAIN_STORE); } }); })
  .observe(document.body, { childList: true, subtree: true });
// the CEO locks the opening stock per type (settings)

// ======================================================================
//  pages, inbox, ⚠ on project cards
// ======================================================================
Object.assign(PAGES, {
  fab_matreq: { t: 'طلبات صرف المواد', ico: '📤', r: () => pageMatReqs('fab'), g: 'fab' },
  store_matreq: { t: 'طلبات صرف التصنيع', ico: '📤', r: () => pageMatReqs('store'), g: 'store' },
  store_remnants: { t: 'بواقي النستنج', ico: '♻', r: () => pageRemnants(), g: 'store' },
  store_sitereq: { t: 'طلبات الموقع', ico: '🏗', r: () => pageSiteReqs('store'), g: 'store' },
  inst_sitereq: { t: 'طلبات الموقع (شيتنج / باقي)', ico: '🏗', r: () => pageSiteReqs('inst'), g: 'inst' },
  proc_sitereq: { t: 'تنبيهات المواقع', ico: '🏗', r: () => pageSiteReqs('proc'), g: 'proc' } });
if (PAGES.store_parts) { PAGES.store_parts.r = () => pageStoreParts2(); PAGES.store_parts.t = 'مخزن قطع الغيار'; }
if (PAGES.moves) PAGES.moves.t = 'سجل الوارد والمنصرف';
Object.assign(NOTICE_GO, { matreq_s: 'store_matreq', matreq_f: 'fab_matreq', remnant: 'store_remnants', sitereq: 'inst_sitereq' });
Object.assign(EN, { 'طلبات صرف المواد': 'Material requests', 'طلبات صرف التصنيع': 'Fabrication material requests', 'بواقي النستنج': 'Nesting remnants', 'طلبات الموقع': 'Site requests',
  'طلبات الموقع (شيتنج / باقي)': 'Site requests (sheeting / remainder)', 'تنبيهات المواقع': 'Site alerts', 'مخزن قطع الغيار': 'Spare parts store', 'سجل الوارد والمنصرف': 'In / out log' });
S._shortSet = new Set();
{ const base = inboxCounts;
  inboxCounts = async function () {
    const out = await base(); const role = ME().role, adm = isCEO(); const q = async fn => { try { return await fn(); } catch (e) { return []; } };
    const sh = await q(() => fetchAll(() => S.sb.from('mat_req_lines').select('id,code,descr,qty,issued,mat_requests!inner(project_no,mr_no)').eq('status', 'short')));
    sh.forEach(l => { l.mat_requests = l.mat_requests || {}; }); S._shortSet = new Set(sh.map(l => l.mat_requests.project_no).filter(Boolean));
    if (adm || isFab() || role === 'pm') sh.forEach(l => out.items.push([role === 'pm' ? 'pm' : 'fab', l.mat_requests.project_no, `⚠ ${L('ناقص في المخزن', 'Short in the store')}: ${l.code || ''} ${l.descr || ''} (${fmt(nz(l.qty) - nz(l.issued))}) — ${l.mat_requests.mr_no}`, 'notice_mq', l.id]));
    if (adm || isStore()) { (await q(() => fetchAll(() => S.sb.from('mat_req_lines').select('id,mat_requests!inner(project_no,mr_no)').eq('status', 'pending')))).forEach(l => (l.mat_requests = l.mat_requests || {}) && out.items.push(['store', l.mat_requests.project_no, `📤 ${L('بند صرف مستني المخزن', 'Material line waiting for the store')} — ${l.mat_requests.mr_no}`, 'notice_mq', l.id]));
      const un = await q(() => fetchAll(() => S.sb.from('remnants').select('id').eq('status', 'in_stock').eq('labeled', false))); if (un.length) out.items.push(['store', '—', `♻ ${un.length} ${L('بواقي نستنج محتاجة ليبل', 'nesting remnants need a label')}`, 'go', 'store_remnants']); }
    const srs = await q(() => fetchAll(() => S.sb.from('site_requests').select('*').in('status', ['open', 'store', 'short', 'po', 'available'])));
    srs.forEach(r => { const t = `${r.kind === 'sheeting' ? '⚠ ' + L('الشيتنج ما وصلش', 'Sheeting not arrived') : '📦 ' + L('باقي من المخزن', 'Remainder from the store')} — ${SR_ST[r.status]?.[0] || r.status} (${r.sr_no || ''})`;
      if (r.status === 'store' && (adm || isStore())) out.items.push(['store', r.project_no, t, 'notice_sr', r.id]);
      if (['open', 'short', 'po'].includes(r.status)) { if (adm || role === 'procurement') out.items.push(['proc', r.project_no, t, 'notice_sr', r.id]); if (role === 'pm') out.items.push(['pm', r.project_no, t, 'notice_sr', r.id]);
        if (role === 'installation') out.items.push(['inst', r.project_no, t, 'notice_sr', r.id]); } });
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length;
    return out; };
  const ob = openByCode;
  openByCode = async function (it) {
    if (it[3] === 'go') return go(it[4]);
    if (it[3] === 'notice_mq') { const { data: l } = await S.sb.from('mat_req_lines').select('req_id').eq('id', it[4]).maybeSingle(); if (l) return openMatReq(l.req_id, it[0] === 'store' ? 'store' : 'fab'); return; }
    if (it[3] === 'notice_sr') { const { data: r } = await S.sb.from('site_requests').select('*').eq('id', it[4]).maybeSingle(); if (r) return openSiteReq(r); return; }
    return ob(it);
  }; }
new MutationObserver(() => { $$('.pcard[data-pc]').forEach(c => { if (c.dataset.r9 || !S._shortSet?.has(c.dataset.pc)) return; c.dataset.r9 = '1'; $('.pc-no', c)?.insertAdjacentHTML('beforeend', ` <span class="pill out" title="${esc(L('مواد ناقصة في المخزن', 'Material short in the store'))}">⚠</span>`); }); })
  .observe(document.body, { childList: true, subtree: true });
