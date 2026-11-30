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
const MAIN_STORE = L('المخزن الرئيسي — رافكو', 'Main store — RAFCO');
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
async function loadRems() { S._rems = await fetchAll(() => S.sb.from('remnants').select('*').eq('status', 'in_stock')).catch(() => []); }
{ const b1 = nestPlatesUI; nestPlatesUI = function (pno, el, parts) { loadRems(); return b1(pno, el, parts); }; }
{ const b2 = nestBarsUI; nestBarsUI = function (pno, el, parts) { loadRems(); return b2(pno, el, parts); }; }
async function lastNest(pno) { const { data } = await S.sb.from('nest_runs').select('id').eq('project_no', pno).order('id', { ascending: false }).limit(1).maybeSingle(); return data?.id || null; }
async function saveRemnants(pno, used, fresh) {
  const nid = await lastNest(pno);
  for (const code of used) await S.sb.from('remnants').update({ status: 'used', used_project: pno, used_nest_id: nid, used_at: new Date().toISOString() }).eq('code', code).eq('status', 'in_stock');
  const rows = fresh.filter(x => x.length_mm > 0.5).map(x => ({ ...x, source_project: pno, source_nest_id: nid, created_by_name: myName() }));
  if (rows.length) { const { error } = await S.sb.from('remnants').insert(rows); if (error) return fail(error);
    await notify(['storekeeper'], `♻ ${pno}: ${rows.length} ${L('بواقي جديدة من النستنج راجعة لستوك رافكو — اطبع الليبل وعلّمها', 'new nesting remnants back to RAFCO stock — print the labels and mark them')}`, { project_no: pno, kind: 'remnant' }); }
  if (used.length || rows.length) toast(`♻ ${used.length ? used.length + ' ' + L('بواقي اتستخدمت', 'remnants used') : ''} ${rows.length ? rows.length + ' ' + L('بواقي جديدة اتسجلت', 'new remnants recorded') : ''}`);
}
{ const base = showPlateRes; showPlateRes = function (pno, el, res, st) {
    base(pno, el, res, st);
    const used = res.flatMap(g => g.sheets.filter(s => s.size.rem).map(s => s.size.rem));
    if (used.length) $('.card', el)?.insertAdjacentHTML('beforeend', `<div class="msg in">♻ ${L('اتستخدم من بواقي رافكو الأول', 'RAFCO remnants used first')}: <span class="ltr">${esc(used.join(', '))}</span></div>`);
    const b = $('#nr-pr', el); if (!b) return; const orig = b.onclick;
    b.onclick = async () => { await orig(); const fresh = [];
      res.forEach(g => g.sheets.forEach(s => { const gap = nz(st.gap), far = Math.max(0, ...s.parts.map(x => x.y + (x.r ? x.p.w : x.p.h))) + gap, rest = s.size.l - far;
        if (rest > 0.5) fresh.push({ kind: 'plate', thk: g.t, grade: st.grade, width_mm: s.size.w, length_mm: Math.round(rest), weight_kg: Math.round(s.size.w * rest * g.t * 7.85e-6 * 100) / 100, type: 'Plate / Sheet' }); }));
      await saveRemnants(pno, used, fresh); };
  }; }
{ const base = showBarRes; showBarRes = function (pno, el, res, st) {
    base(pno, el, res, st);
    const used = res.flatMap(r => (r.rems || []).map(b => b.rem));
    if (used.length) $('.card', el)?.insertAdjacentHTML('beforeend', `<div class="msg in">♻ ${L('اتستخدم من بواقي رافكو الأول', 'RAFCO remnants used first')}: ${res.filter(r => (r.rems || []).length).map(r => `<span class="ltr">${esc(r.k)}: ${r.rems.map(b => esc(b.rem) + ' (' + fmt(b.stock) + ')').join(', ')}</span>`).join(' — ')}</div>`);
    const b = $('#nr-pr', el); if (!b) return; const orig = b.onclick;
    b.onclick = async () => { await orig(); const fresh = [];
      res.forEach(r => r.bars.concat(r.rems || []).forEach(bar => { const rest = Math.round(bar.stock - bar.used); if (rest > 0.5) fresh.push({ kind: 'bar', profile_key: r.k, type: r.g.type, size: r.g.size == null ? null : String(r.g.size), thk: r.g.thk ?? null, grade: st.grade, length_mm: rest, weight_kg: Math.round(rest / 1000 * nz(r.g.kgm) * 100) / 100 }); }));
      await saveRemnants(pno, used, fresh); };
  }; }
async function pageRemnants() {
  const rs = await fetchAll(() => S.sb.from('remnants').select('*').order('id', { ascending: false })).catch(() => []);
  const RS = { in_stock: [L('في الستوك', 'In stock'), 'in'], reserved: [L('محجوزة', 'Reserved'), 'ret'], used: [L('اتستخدمت', 'Used'), 'gray'], scrap: [L('سكراب', 'Scrap'), 'out'] };
  const dim = x => x.kind === 'plate' ? `PL${fmt(x.thk)} — ${fmt(x.width_mm)} × ${fmt(x.length_mm)}` : `${x.profile_key || ''} — L ${fmt(x.length_mm)}`;
  $('#page').innerHTML = `<div class="page-head"><h1>♻ ${L('بواقي النستنج', 'Nesting remnants')}</h1><div class="grow"></div>${isStore() ? `<button class="btn ghost" id="rm-lb">🏷 ${L('اطبع ليبل اللي لسه متعلّمتش', 'Print labels for unmarked')}</button>` : ''}</div>
    <p class="muted">${L('كل باقي لوح أو قطاع من النستنج بياخد كود لوحده وبيرجع لستوك رافكو، والنستنج الجاي بيستخدمه الأول. اطبع الليبل (فيه QR) والزقه وعلّم "متعلّم".', 'Every plate / profile remnant gets its own code and goes back to RAFCO stock; the next nesting uses it first. Print the QR label, stick it and mark it.')}</p><div id="rm-g"></div>`;
  grid($('#rm-g'), { rows: rs, footer: true, cols: [{ key: 'code', label: L('الكود', 'Code'), f: x => `<b class="ltr">${esc(x.code)}</b>` }, { key: 'kind', label: L('النوع', 'Kind'), f: x => x.kind === 'plate' ? L('لوح', 'Plate') : L('قطاع', 'Profile') },
    { key: 'd', label: L('المقاس mm', 'Size mm'), f: x => `<span class="ltr">${esc(dim(x))}</span>` }, { key: 'weight_kg', label: L('الوزن kg', 'Weight kg'), num: true, sum: true },
    { key: 'source_project', label: L('من مشروع', 'From project'), f: x => `<span class="ltr">${esc(x.source_project || '')}</span>` }, { key: 'status', label: L('الحالة', 'Status'), f: x => `<span class="pill ${RS[x.status]?.[1]}">${esc(RS[x.status]?.[0] || x.status)}</span>${x.used_project ? ' → ' + esc(x.used_project) : ''}` },
    { key: 'labeled', label: L('متعلّم', 'Marked'), f: x => x.labeled ? `<span class="pill in">✔</span>` : (isStore() && x.status === 'in_stock' ? `<button class="btn green sm" data-lb="${x.id}">✔ ${L('اتعلّم', 'Marked')}</button>` : `<span class="pill out">—</span>`) }] });
  $$('[data-lb]').forEach(b => b.onclick = async ev => { ev.stopPropagation(); await S.sb.from('remnants').update({ labeled: true, labeled_at: new Date().toISOString(), labeled_by_name: myName() }).eq('id', Number(b.dataset.lb)); pageRemnants(); });
  if ($('#rm-lb')) $('#rm-lb').onclick = () => { const xs = rs.filter(x => !x.labeled && x.status === 'in_stock'); if (!xs.length) return toast(L('كله متعلّم', 'All marked'));
    printDoc(`<div class="rm-labels">${xs.map(x => `<div class="rm-lab"><div class="ti-qr">${qrSvg(`${x.code} | ${dim(x)} | ${x.grade || ''} | ${x.source_project || ''}`, 3)}</div><div><b class="ltr">${esc(x.code)}</b><div class="ltr">${esc(dim(x))}</div><div class="ltr">${esc(x.grade || '')} — ${fmt(x.weight_kg, 1)} kg</div><div>RAFCO — ${esc(x.source_project || '')}</div></div></div>`).join('')}</div>`, 'Remnant labels.pdf'); };
}

// ======================================================================
//  28. site receipt of a PO: signature + device / password + mandatory GPS, then the supplier invoice
// ======================================================================
function sealModal(title, lines) {
  return new Promise(res => { let done = false;
    const m = modal({ wide: true, title, body: `${lines}<h3 class="sec">✍ ${L('توقيع المستلم', 'Receiver signature')} — ${esc(ME().full_name || '')}</h3><div class="sig-wrap" id="ps-sig"><canvas></canvas><div class="sig-hint">${L('امضي هنا بصباعك', 'Sign here with your finger')}</div></div>
      <div style="margin-top:6px"><span class="link" id="ps-clr">${L('امسح التوقيع', 'Clear')}</span></div><p class="muted">${L('بعد التوقيع: بصمة / Face ID أو باسورد الحساب، والموقع الجغرافي إجباري.', 'After signing: fingerprint / Face ID or password; location is required.')}</p>`,
      foot: `<button class="btn green" id="ps-ok">✔ ${L('وقّع وكمّل الاستلام', 'Sign and continue')}</button>`, onClose: () => { if (!done) res(null); } });
    const pad = sigPad($('#ps-sig', m.el)); $('#ps-clr', m.el).onclick = () => pad.clear();
    $('#ps-ok', m.el).onclick = async () => { if (pad.empty()) return toast(L('امضي الأول', 'Sign first'), true); const b = $('#ps-ok', m.el); b.disabled = true;
      let how = await deviceVerify(); if (!how) how = await passwordVerify(); if (!how) { b.disabled = false; return toast(L('لازم تأكيد هويتك', 'Identity confirmation is required'), true); }
      const gps = await getGPS(); if (!gps) { b.disabled = false; return toast(L('الموقع الجغرافي إجباري — فعّل اللوكيشن وحاول تاني', 'Location is required — turn it on and try again'), true); }
      done = true; const sign = pad.data(); m.el.remove(); res({ how, gps, sign }); }; });
}
{ const base = receivePo; receivePo = async function (p, lines) {
    const cat = p.category; if (p.deliver_to !== 'site' || ['apartment', 'vehicle_rent'].includes(cat)) return base(p, lines);
    if (!(await siteCan(p.project_no))) return toast(L('الاستلام في الموقع للمهندس أو المشرف المتعيّن على المشروع بس', 'Only the engineer / supervisor assigned to this project can receive at site'), true);
    const open = lines.filter(l => nz(l.qty) - nz(l.received) > 0);
    const seal = await sealModal(`📥 ${L('استلام في الموقع', 'Receive at site')} — ${p.po_no}`, `<p>${esc(p.supplier_name || '')} — ${esc(p.project_no)} ${esc(pname(p.project_no))}</p><ul class="flist">${open.map(l => `<li class="ltr">${esc(l.code || '')} ${esc(l.descr || '')} — ${fmt(nz(l.qty) - nz(l.received))} ${esc(l.unit || '')}</li>`).join('')}</ul>`);
    if (!seal) return;
    await base(p, lines);
    const { data: p2 } = await S.sb.from('purchase_orders').select('*').eq('id', p.id).maybeSingle(); if (!p2) return;   // partial receipts are sealed too (round 10)
    const team = await teamOf(p.project_no), me = team.find(t => t.profile_id === S.user?.id && t.role !== 'worker');
    const patch = { recv_sign: seal.sign, recv_role: me ? TROLE[me.role] : (ROLE_AR[ME().role] || ME().role), recv_verified: seal.how, recv_lat: seal.gps.lat, recv_lng: seal.gps.lng, recv_acc: seal.gps.acc };
    await S.sb.from('purchase_orders').update(patch).eq('id', p.id);
    await notify(['procurement'], `🧾 ${p.po_no} ${p.project_no}: ${L('اتستلم في الموقع بالتوقيع — ارفع فاتورة المورد للحسابات', 'received at site and signed — attach the supplier invoice for accounts')}`, { project_no: p.project_no, kind: 'proc' });
    const at = new Date();
    printDoc(`<h2 class="doc-t">SITE RECEIPT — ${esc(p.po_no)}</h2><p>${esc(p.supplier_name || '')} — ${esc(p.project_no)} ${esc(pname(p.project_no))}</p>
      <table class="qt"><thead><tr><th>Code</th><th>Description</th><th>Qty</th><th>Unit</th></tr></thead><tbody>${open.map(l => `<tr><td>${esc(l.code || '')}</td><td>${esc(l.descr || '')}</td><td class="r">${fmt(nz(l.qty) - nz(l.received))}</td><td>${esc(l.unit || '')}</td></tr>`).join('')}</tbody></table>
      <div class="recv-seal pg-keep" style="margin-top:8px"><b>RECEIVED AT SITE — تم الاستلام في الموقع</b><table class="qt terms" style="margin-top:4px"><tbody>
      <tr><td rowspan="5" style="width:230px;text-align:center"><img src="${esc(seal.sign)}" alt="signature"></td><td class="lbl">NAME الاسم</td><td>${esc(ME().full_name || '')}</td></tr><tr><td class="lbl">POSITION الوظيفة</td><td>${esc(patch.recv_role || '')}</td></tr>
      <tr><td class="lbl">DATE / TIME</td><td>${esc(at.toLocaleDateString('en-GB') + ' ' + at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}</td></tr><tr><td class="lbl">VERIFIED</td><td>${esc(VERIF[seal.how] || '')}</td></tr>
      <tr><td class="lbl">GPS</td><td>${fmt(seal.gps.lat, 6)}, ${fmt(seal.gps.lng, 6)} (±${fmt(seal.gps.acc)} m)</td></tr></tbody></table></div>`, `${p.po_no} Site receipt - SIGNED.pdf`);
  }; }
// after any receipt: shortages covered, site requests closed, spare parts placed
{ const base = receivePo; receivePo = async function (p, lines) {
    const before = (await S.sb.from('purchase_orders').select('received_at').eq('id', p.id).maybeSingle()).data?.received_at;
    await base(p, lines);
    const { data: p2 } = await S.sb.from('purchase_orders').select('received_at,category,pr_id').eq('id', p.id).maybeSingle(); if (!p2?.received_at || p2.received_at === before) return;
    try { await afterReceipt({ ...p, ...p2 }, lines); } catch (e) { console.warn(e); }
  }; }
async function afterReceipt(p, lines) {
  const pno = p.project_no;
  // 26: shortages of this project covered by this PO
  const sh = pno ? await fetchAll(() => S.sb.from('mat_req_lines').select('*, mat_requests!inner(project_no,mr_no,id)').eq('status', 'short').eq('mat_requests.project_no', pno)).catch(() => []) : [];
  const ids = new Set(lines.map(l => l.id)), codes = new Set(lines.map(l => l.code).filter(Boolean));
  const cov = sh.filter(l => (l.po_line_id && ids.has(l.po_line_id)) || (l.code && codes.has(l.code)) || (l.pr_id && l.pr_id === p.pr_id) || (l.pr_line_id && lines.some(x => x.pr_line_id === l.pr_line_id)));
  for (const l of cov) await S.sb.from('mat_req_lines').update({ status: 'available', covered_at: new Date().toISOString() }).eq('id', l.id);
  if (cov.length) await notify(['fabrication', 'dept:fabrication', 'storekeeper', 'pm'], `✔ ${pno} ${p.po_no}: ${L('وصل الناقص', 'the shortage arrived')} (${cov.length}) — ${L('اصرفه', 'issue it')}`, { project_no: pno, kind: 'matreq_s', ref: cov[0].mat_requests?.id });
  // 27 / 29: site requests closed by the receipt
  const srs = pno ? await fetchAll(() => S.sb.from('site_requests').select('*').eq('project_no', pno).in('status', ['open', 'po', 'short'])).catch(() => []) : [];
  for (const r of srs) { if ((r.pr_id && r.pr_id === p.pr_id) || (r.kind === 'sheeting' && p.category === 'sheeting' && p.deliver_to === 'site')) {
    await S.sb.from('site_requests').update({ status: 'closed', po_id: p.id, closed_at: new Date().toISOString() }).eq('id', r.id);
    await notify(['pm', 'procurement', 'dept:installation'], `✔ ${r.sr_no} ${pno}: ${r.kind === 'sheeting' ? L('الشيتنج وصل الموقع', 'sheeting arrived at site') : L('الباقي وصل الموقع', 'the remainder arrived at site')}`, { project_no: pno, kind: 'sitereq', ref: r.id }); } }
  // 30: spare parts → "into spare parts"
  if (p.category === 'spare_parts') sparePlace(p, lines);
}

// ======================================================================
//  27 / 29. site requests
// ======================================================================
const SR_ST = { open: [L('مفتوح', 'Open'), 'out'], store: [L('عند المخزن', 'With the store'), 'ret'], available: [L('متوفر — هيتشحن', 'Available — shipping'), 'in'], short: [L('مش متوفر', 'Not available'), 'out'], po: [L('اتعمل طلب شراء', 'PR / PO raised'), 'ret'], closed: [L('اتقفل', 'Closed'), 'gray'], cancelled: [L('ملغي', 'Cancelled'), 'gray'] };
async function pageSiteReqs(side) {
  const rs = await fetchAll(() => S.sb.from('site_requests').select('*').order('id', { ascending: false })).catch(() => []);
  const inst = isCEO() || ME().role === 'installation' || (typeof isHead === 'function' && isHead('installation'));
  $('#page').innerHTML = `<div class="page-head"><h1>🏗 ${L('طلبات الموقع', 'Site requests')}</h1><div class="grow"></div>
      ${side === 'inst' && inst ? `<button class="btn red" id="sr-sh">⚠ ${L('الشيتنج ما وصلش', 'Sheeting has not arrived')}</button><button class="btn green" id="sr-rm">📦 ${L('طلب الباقي من المخزن', 'Ask the store for the remainder')}</button>` : ''}</div>
    <p class="muted">${L('"الشيتنج ما وصلش" من غير كميات — بيروح للمشتريات ومدير المشروع والموقع ويتقفل لما أمر الشراء يتعمل ويتستلم في الموقع. "طلب الباقي" (بولتس / قطع مصنعة) بيروح للمخزن، ولو مش متوفر بيطلع زرار طلب شراء للباقي.', '"Sheeting has not arrived" needs no quantities — it goes to procurement, the PM and the site and closes when the PO is issued and received at site. "Remainder" requests go to the store; when not available a "PR for the rest" button appears.')}</p><div id="sr-g"></div>`;
  grid($('#sr-g'), { rows: rs, footer: false, onRow: r => openSiteReq(r), cols: [{ key: 'sr_no', label: L('الرقم', 'No.'), f: r => `<b class="ltr">${esc(r.sr_no || '#' + r.id)}</b>` },
    { key: 'kind', label: L('النوع', 'Kind'), f: r => r.kind === 'sheeting' ? '⚠ ' + L('الشيتنج ما وصلش', 'Sheeting not arrived') : '📦 ' + L('باقي من المخزن', 'Remainder from the store') },
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span> ${esc(pname(r.project_no))}` }, { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${SR_ST[r.status]?.[1]}">${esc(SR_ST[r.status]?.[0] || r.status)}</span>` },
    { key: 'requested_by_name', label: L('طلبه', 'By') }, { key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 10))}</span>` }] });
  if ($('#sr-sh')) $('#sr-sh').onclick = () => newSheetingAlert();
  if ($('#sr-rm')) $('#sr-rm').onclick = () => newRemainder();
}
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
async function newRemainder() {
  const m = modal({ wide: true, title: '📦 ' + L('طلب الباقي من المخزن', 'Remainder from the store'), body: `<div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')} *</label>${projSel('nr-p')}</div></div>
    <table class="lines"><thead><tr><th>${L('الصنف (بولتس / قطعة مصنعة)', 'Item (bolts / fabricated)')}</th><th style="width:110px">${L('الكمية الباقية', 'Remaining qty')}</th><th style="width:90px">${L('الوحدة', 'Unit')}</th><th></th></tr></thead><tbody id="nr-b"></tbody></table>
    <button class="btn ghost sm" id="nr-add">+ ${L('بند', 'Line')}</button><datalist id="nr-dl"></datalist><div class="field"><label>${L('ملاحظة', 'Note')}</label><input id="nr-n"></div>`, foot: `<button class="btn green" id="nr-ok">📤 ${L('ابعت للمخزن', 'Send to the store')}</button>` });
  const rows = [{ descr: '', qty: '', unit: 'PCS' }];
  const draw = () => { $('#nr-b', m.el).innerHTML = rows.map((r, i) => `<tr><td><input data-r="${i}" data-k="descr" list="nr-dl" value="${esc(r.descr)}" class="ltr"></td><td><input data-r="${i}" data-k="qty" value="${esc(r.qty)}" class="ltr"></td><td><input data-r="${i}" data-k="unit" value="${esc(r.unit)}"></td><td><span class="del-line" data-x="${i}">✕</span></td></tr>`).join('');
    $$('[data-r]', m.el).forEach(x => x.oninput = () => { rows[Number(x.dataset.r)][x.dataset.k] = x.value; }); $$('[data-x]', m.el).forEach(x => x.onclick = () => { rows.splice(Number(x.dataset.x), 1); draw(); }); };
  draw(); $('#nr-add', m.el).onclick = () => { rows.push({ descr: '', qty: '', unit: 'PCS' }); draw(); };
  $('#nr-p', m.el).onchange = async () => { const p = $('#nr-p', m.el).value; const its = await fetchAll(() => S.sb.from('fab_items').select('mark,profile,kind').eq('project_no', p).eq('approved', true).in('kind', ['bolt', 'assembly'])).catch(() => []);
    $('#nr-dl', m.el).innerHTML = [...new Set(its.map(i => `${i.mark}${i.profile ? ' — ' + i.profile : ''}`))].slice(0, 500).map(v => `<option value="${esc(v)}">`).join(''); };
  $('#nr-ok', m.el).onclick = async () => { const p = $('#nr-p', m.el).value, ls = rows.filter(r => r.descr.trim() && Number(r.qty) > 0).map(r => ({ descr: r.descr.trim(), qty: Number(r.qty), unit: r.unit || 'PCS' }));
    if (!p || !ls.length) return toast(L('اختار المشروع واكتب البنود والكميات', 'Choose the project and enter the lines'), true);
    try { const sr_no = await seqNo('site_requests', 'SR');
      const { data: r, error } = await S.sb.from('site_requests').insert({ sr_no, kind: 'remainder', project_no: p, lines: ls, status: 'store', note: $('#nr-n', m.el).value.trim() || null, requested_by_name: myName() }).select().single(); if (error) throw error;
      await notify(['storekeeper'], `📦 ${sr_no} ${p}: ${L('الموقع طالب الباقي من المخزن', 'the site asks for the remainder')} (${ls.length})`, { project_no: p, kind: 'sitereq', ref: r.id });
      m.close(); toast(L('اتبعت للمخزن ✔', 'Sent to the store ✔')); refreshInbox(); pageSiteReqs('inst'); } catch (e) { fail(e); } };
}
async function openSiteReq(r) {
  const inst = isCEO() || ME().role === 'installation' || (typeof isHead === 'function' && isHead('installation')), pm = pmRole(), proc = ['procurement', 'admin'].includes(ME().role);
  const { data: pr } = r.pr_id ? await S.sb.from('purchase_requests').select('id,pr_no,status').eq('id', r.pr_id).maybeSingle() : { data: null };
  const { data: po } = r.po_id ? await S.sb.from('purchase_orders').select('id,po_no,status,received_at').eq('id', r.po_id).maybeSingle()
    : r.pr_id ? await S.sb.from('purchase_orders').select('id,po_no,status,received_at').eq('pr_id', r.pr_id).neq('status', 'cancelled').limit(1).maybeSingle() : { data: null };
  if (po && r.status === 'open') { await S.sb.from('site_requests').update({ status: 'po', po_id: po.id }).eq('id', r.id); r.status = 'po'; }
  const m = modal({ wide: true, title: `${r.kind === 'sheeting' ? '⚠' : '📦'} ${r.sr_no || ''} — ${r.project_no} ${pname(r.project_no)}`, body: `<p><span class="pill ${SR_ST[r.status]?.[1]}">${esc(SR_ST[r.status]?.[0] || r.status)}</span> ${L('طلبه', 'By')}: ${esc(r.requested_by_name || '')} — ${esc(String(r.created_at).slice(0, 10))}${r.note ? ' — ' + esc(r.note) : ''}</p>
    ${r.kind === 'remainder' ? `<table class="grid"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('الكمية', 'Qty')}</th></tr></thead><tbody>${(r.lines || []).map(l => `<tr><td class="ltr">${esc(l.descr)}</td><td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td></tr>`).join('')}</tbody></table>` : ''}
    <p>${pr ? `PR: <b class="ltr">${esc(pr.pr_no)}</b> ` : r.kind === 'sheeting' ? `<span class="pill out">${L('مفيش طلب شراء شيتنج من الديتيلنج', 'no sheeting PR from detailing')}</span> ` : ''}${po ? `PO: <b class="ltr">${esc(po.po_no)}</b> ${po.received_at ? '✔' : ''}` : ''}</p>${r.store_note ? `<p class="muted">${L('المخزن', 'Store')}: ${esc(r.store_note)}</p>` : ''}`,
    foot: `${isStore() && r.status === 'store' ? `<button class="btn green" id="so-av">✔ ${L('متوفر — هيتشحن', 'Available — will ship')}</button><button class="btn red" id="so-no">✖ ${L('مش متوفر', 'Not available')}</button>` : ''}
      ${(pm || proc || inst) && r.status === 'short' && !r.pr_id ? `<button class="btn green" id="so-pr">🛒 ${L('اعمل طلب شراء للباقي', 'Make a PR for the rest')}</button>` : ''}
      ${inst && r.status === 'available' ? `<button class="btn green" id="so-rc">✔ ${L('استلمت', 'Received')}</button>` : ''}${(inst || isCEO()) && !['closed', 'cancelled'].includes(r.status) ? `<button class="btn ghost" id="so-x">${L('إلغاء', 'Cancel')}</button>` : ''}` });
  addChat?.('sitereq', r.id, `${r.sr_no || ''}`, r.project_no, ['storekeeper', 'procurement', 'dept:installation']);
  const upd = async (patch, msg, to) => { await S.sb.from('site_requests').update(patch).eq('id', r.id); if (msg) await notify(to, msg, { project_no: r.project_no, kind: 'sitereq', ref: r.id }); m.close(); refreshInbox(); go(S.page); };
  $('#so-av', m.el)?.addEventListener('click', () => upd({ status: 'available' }, `✔ ${r.sr_no} ${r.project_no}: ${L('المخزن: الباقي متوفر وهيتشحن', 'store: the remainder is available and will ship')}`, ['dept:installation', 'installation', 'pm']));
  $('#so-no', m.el)?.addEventListener('click', async () => { const n = await prompt2(L('ملاحظة (اختياري)', 'Note (optional)')); if (n === null) return;
    upd({ status: 'short', store_note: n || null }, `⚠ ${r.sr_no} ${r.project_no}: ${L('الباقي مش متوفر في المخزن — اعملوا طلب شراء للباقي', 'the remainder is not in the store — raise a PR for the rest')}${n ? ' — ' + n : ''}`, ['pm', 'procurement', 'dept:installation', 'installation']); });
  $('#so-pr', m.el)?.addEventListener('click', () => { m.close(); prForm({ category: 'consumables', dept: 'installation', project_no: r.project_no, deliver_to: 'site', note: `${r.sr_no} — ${L('الباقي من الموقع', 'remainder for the site')}`,
    after: async x => { if (x) { await S.sb.from('site_requests').update({ status: 'po', pr_id: x.id }).eq('id', r.id); refreshInbox(); } } }, (r.lines || []).map(l => ({ item: l.descr, unit: l.unit || 'PCS', qty: String(l.qty) }))); });
  $('#so-rc', m.el)?.addEventListener('click', () => upd({ status: 'closed', closed_at: new Date().toISOString() }, `✔ ${r.sr_no} ${r.project_no}: ${L('الموقع استلم الباقي', 'the site received the remainder')}`, ['storekeeper', 'pm']));
  $('#so-x', m.el)?.addEventListener('click', () => upd({ status: 'cancelled' }));
}

// ======================================================================
//  30 / 31. spare parts store + opening-stock lock
// ======================================================================
async function pageStoreParts2(view) {
  view = view || S._spv || 'parts'; S._spv = view; await loadOLock();
  if (view === 'machines') { await pageStoreParts(); $('#page .page-head')?.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="sp-back">⚙ ${L('مخزن قطع الغيار', 'Spare parts store')}</button>`); $('#sp-back').onclick = () => pageStoreParts2('parts'); return; }
  const ps = await fetchAll(() => S.sb.from('v_spare_stock').select('*').eq('active', true).order('code')).catch(() => []);
  const ed = isStore() || mntCan(), locked = !!OLOCK.spare;
  $('#page').innerHTML = `<div class="page-head"><h1>⚙ ${L('مخزن قطع الغيار', 'Spare parts store')}</h1><div class="grow"></div>
      ${ed ? `<button class="btn green" id="sp-new">+ ${L('قطعة غيار', 'Spare part')}</button>${locked ? '' : `<button class="btn ghost" id="sp-xl">📥 ${L('استيراد Excel (رصيد افتتاحي)', 'Import Excel (opening stock)')}</button>`}` : ''}
      ${mntCan() ? `<button class="btn ghost" id="sp-pr">🛒 ${L('طلب شراء قطع غيار', 'Spare parts PR')}</button>` : ''}<button class="btn ghost" id="sp-m">🏭 ${L('حسب الماكينة (القديم)', 'By machine (old)')}</button></div>
    <p class="muted">${L('مخزن مستقل لقطع الغيار من غير ما يكون ليها ماكينة. الإضافة: يدوي كرصيد افتتاحي (لحد ما المدير يقفله من الإعدادات) أو من استلام أوامر الشراء ("تسكين على قطع الغيار"). الصرف لماكينة بيتحسب على تكلفة صيانتها. طلب الشراء من مدير الصيانة بس.', 'A store of its own. Additions: manual as opening stock (until the CEO locks it) or from PO receipts. Issuing to a machine adds to its maintenance cost. Only the maintenance manager raises the PR.')}</p>
    ${locked ? `<div class="msg wait">🔒 ${L('الرصيد الافتتاحي مقفول — الإضافة من استلام أوامر الشراء بس', 'Opening stock is locked — additions only from PO receipts')}</div>` : ''}<div id="sp-g"></div>`;
  grid($('#sp-g'), { rows: ps, footer: true, onRow: x => sparePart(x), cols: [{ key: 'code', label: L('الكود', 'Code'), f: x => `<b class="ltr">${esc(x.code)}</b>` }, { key: 'name', label: L('القطعة', 'Part') }, { key: 'part_no', label: L('رقم القطعة', 'Part no.'), f: x => `<span class="ltr">${esc(x.part_no || '')}</span>` },
    { key: 'unit', label: L('الوحدة', 'Unit') }, { key: 'balance', label: L('الرصيد', 'Balance'), num: true, f: x => `<b class="num ${x.min_qty != null && nz(x.balance) <= nz(x.min_qty) ? 'neg' : ''}">${fmt(x.balance)}</b>` }, { key: 'unit_cost', label: L('سعر الوحدة', 'Unit cost'), num: true },
    { key: 'location', label: L('المكان', 'Location') }, { key: 'opening', label: '', f: x => x.opening ? `<span class="pill gray">${L('رصيد افتتاحي', 'Opening stock')}</span>` : '' }] });
  $('#sp-m').onclick = () => pageStoreParts2('machines');
  if ($('#sp-new')) $('#sp-new').onclick = () => sparePart(null);
  if ($('#sp-pr')) $('#sp-pr').onclick = () => prForm({ category: 'spare_parts', dept: 'maintenance', project_no: 'MNT' }, [{ unit: 'PCS' }]);
  if ($('#sp-xl')) $('#sp-xl').onclick = () => xlImport(L('استيراد قطع الغيار', 'Import spare parts'), 'name, part_no, brand, unit, qty, unit_cost, min_qty, location', async rows => {
    for (const r of rows) { const { data: p, error } = await S.sb.from('spare_parts').insert({ name: r.name, part_no: r.part_no || null, brand: r.brand || null, unit: r.unit || 'PCS', unit_cost: Number(r.unit_cost) || null, min_qty: Number(r.min_qty) || null, location: r.location || null, opening: true, created_by_name: myName() }).select().single(); if (error) throw error;
      if (Number(r.qty) > 0) await S.sb.from('spare_moves').insert({ part_id: p.id, kind: 'in', qty: Number(r.qty), unit_cost: Number(r.unit_cost) || null, opening: true, note: L('رصيد افتتاحي', 'Opening stock'), by_name: myName() }); }
    pageStoreParts2('parts'); });
}
async function sparePart(x) {
  await loadOLock(); const locked = !!OLOCK.spare, ed = isStore() || mntCan();
  const [mv, ms] = await Promise.all([x ? fetchAll(() => S.sb.from('spare_moves').select('*').eq('part_id', x.id).order('id', { ascending: false })) : [], fetchAll(() => S.sb.from('machines').select('id,code,name').eq('active', true).order('code')).catch(() => [])]);
  const m = modal({ wide: true, title: x ? `⚙ ${x.code} — ${x.name}` : L('قطعة غيار جديدة', 'New spare part'), body: `<div class="form-grid"><div class="field span2"><label>${L('القطعة', 'Part')} *</label><input id="pp-n" value="${esc(x?.name || '')}"></div>
      <div class="field"><label>${L('رقم القطعة', 'Part no.')}</label><input id="pp-pn" value="${esc(x?.part_no || '')}"></div><div class="field"><label>${L('الماركة', 'Brand')}</label><input id="pp-b" value="${esc(x?.brand || '')}"></div>
      <div class="field"><label>${L('الوحدة', 'Unit')}</label><input id="pp-u" value="${esc(x?.unit || 'PCS')}"></div><div class="field"><label>${L('حد أدنى', 'Min qty')}</label><input type="number" id="pp-min" value="${esc(x?.min_qty ?? '')}"></div>
      <div class="field"><label>${L('المكان', 'Location')}</label><input id="pp-l" value="${esc(x?.location || '')}"></div><div class="field"><label>${L('سعر الوحدة', 'Unit cost')}</label><input type="number" step="0.01" id="pp-c" value="${esc(x?.unit_cost ?? '')}"></div>
      ${!x && !locked ? `<div class="field"><label>${L('رصيد افتتاحي', 'Opening qty')}</label><input type="number" id="pp-q"></div>` : ''}</div>
    ${x ? `<p>${L('الرصيد', 'Balance')}: <b class="num">${fmt(x.balance)}</b> ${esc(x.unit || '')}</p><h3 class="sec">${L('الحركات', 'History')}</h3><ul class="flist">${mv.map(v => `<li><span class="num">${esc(String(v.created_at).slice(0, 10))}</span> — <b>${v.kind === 'in' ? L('دخل', 'In') : v.kind === 'issue' ? L('اتصرف', 'Issued') : L('تسوية', 'Adjust')}</b> ${fmt(v.qty)}${v.machine_id ? ' → ' + esc((ms.find(q => q.id === v.machine_id) || {}).code || '') : ''}${v.opening ? ' — ' + L('رصيد افتتاحي', 'opening') : ''} ${v.note ? '— ' + esc(v.note) : ''} <span class="muted">${esc(v.by_name || '')}</span></li>`).join('')}</ul>` : ''}`,
    foot: ed ? `<button class="btn green" id="pp-ok">${L('حفظ', 'Save')}</button>${x && !locked ? `<button class="btn ghost" id="pp-in">+ ${L('رصيد افتتاحي', 'Opening stock')}</button>` : ''}${x && nz(x.balance) > 0 ? `<button class="btn green" id="pp-out">📤 ${L('صرف لماكينة', 'Issue to a machine')}</button>` : ''}` : '' });
  const done = () => { m.close(); pageStoreParts2('parts'); };
  $('#pp-ok', m.el)?.addEventListener('click', async () => { const g = id => $('#' + id, m.el)?.value.trim(); if (!g('pp-n')) return toast(L('اكتب اسم القطعة', 'Enter the part name'), true);
    const row = { name: g('pp-n'), part_no: g('pp-pn') || null, brand: g('pp-b') || null, unit: g('pp-u') || 'PCS', min_qty: Number(g('pp-min')) || null, location: g('pp-l') || null, unit_cost: Number(g('pp-c')) || null };
    if (x) { const { error } = await S.sb.from('spare_parts').update(row).eq('id', x.id); if (error) return fail(error); return done(); }
    const { data: p, error } = await S.sb.from('spare_parts').insert({ ...row, opening: Number(g('pp-q')) > 0, created_by_name: myName() }).select().single(); if (error) return fail(error);
    if (Number(g('pp-q')) > 0) await S.sb.from('spare_moves').insert({ part_id: p.id, kind: 'in', qty: Number(g('pp-q')), unit_cost: row.unit_cost, opening: true, note: L('رصيد افتتاحي', 'Opening stock'), by_name: myName() }); done(); });
  $('#pp-in', m.el)?.addEventListener('click', async () => { const q = Number(await prompt2(L('كمية الرصيد الافتتاحي', 'Opening qty'))); if (!(q > 0)) return;
    const { error } = await S.sb.from('spare_moves').insert({ part_id: x.id, kind: 'in', qty: q, unit_cost: x.unit_cost, opening: true, note: L('رصيد افتتاحي', 'Opening stock'), by_name: myName() }); if (error) return fail(error);
    await S.sb.from('spare_parts').update({ opening: true }).eq('id', x.id); done(); });
  $('#pp-out', m.el)?.addEventListener('click', () => { const f = modal({ title: `📤 ${x.code} — ${x.name}`, body: `<div class="form-grid"><div class="field span2"><label>${L('الماكينة', 'Machine')} *</label><select id="po-m"><option value=""></option>${ms.map(q => `<option value="${q.id}">${esc(q.code)} — ${esc(q.name)}</option>`).join('')}</select></div>
      <div class="field"><label>${L('الكمية', 'Qty')}</label><input type="number" id="po-q" value="1"></div><div class="field"><label>${L('سعر الوحدة', 'Unit cost')}</label><input type="number" step="0.01" id="po-c" value="${esc(x.unit_cost ?? '')}"></div></div>`, foot: `<button class="btn green" id="po-ok">📤 ${L('صرف', 'Issue')}</button>` });
    $('#po-ok', f.el).onclick = async () => { const mid = Number($('#po-m', f.el).value), q = Number($('#po-q', f.el).value), c = Number($('#po-c', f.el).value) || null; if (!mid || !(q > 0) || q > nz(x.balance) + 1e-9) return toast(L('اختار الماكينة والكمية (مش أكتر من الرصيد)', 'Pick the machine and a qty within the balance'), true);
      const { error } = await S.sb.from('spare_moves').insert({ part_id: x.id, kind: 'issue', qty: q, unit_cost: c, machine_id: mid, by_name: myName() }); if (error) return fail(error);
      await S.sb.from('machine_parts').insert({ machine_id: mid, kind: 'issue', item: `${x.code} ${x.name}`, qty: q, unit: x.unit || null, unit_cost: c, note: L('من مخزن قطع الغيار', 'from the spare parts store'), by_name: myName() });
      await S.sb.from('machine_logs').insert({ machine_id: mid, kind: 'parts', parts: `${x.code} ${x.name} × ${q}`, cost: c ? Math.round(c * q * 100) / 100 : null, comment: L('صرف قطع غيار من المخزن', 'Spare parts issued from the store'), by_name: myName() });
      f.close(); toast(L('اتصرفت ✔ — اتحسبت على تكلفة صيانة الماكينة', 'Issued ✔ — added to the machine maintenance cost')); done(); }; });
}
// PO receipt of spare parts → "into spare parts"
async function sparePlace(p, lines) {
  const ps = await fetchAll(() => S.sb.from('spare_parts').select('id,code,name,part_no').eq('active', true).order('code')).catch(() => []);
  const ls = lines.filter(l => nz(l.qty) > 0);
  const m = modal({ wide: true, title: `⚙ ${L('تسكين على قطع الغيار', 'Place into spare parts')} — ${p.po_no}`, body: `<p class="muted">${L('اختار لكل بند القطعة اللي في المخزن أو "قطعة جديدة".', 'Pick the stock part for each line, or "new part".')}</p>
    <table class="grid"><thead><tr><th>${L('البند', 'Line')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('القطعة', 'Part')}</th></tr></thead><tbody>
    ${ls.map((l, i) => `<tr><td class="ltr">${esc(l.descr || l.code || '')}</td><td><input data-q="${i}" value="${nz(l.received) || nz(l.qty)}" style="width:80px" class="ltr"></td><td><select data-p="${i}"><option value="new">+ ${L('قطعة جديدة', 'New part')}</option>${ps.map(x => `<option value="${x.id}" ${String(x.name).toLowerCase() === String(l.descr || '').toLowerCase() ? 'selected' : ''}>${esc(x.code)} — ${esc(x.name)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>`,
    foot: `<button class="btn green" id="sl-ok">⚙ ${L('سكّن', 'Place')}</button>` });
  $('#sl-ok', m.el).onclick = async () => { try { for (const [i, l] of ls.entries()) { const q = Number($(`[data-q="${i}"]`, m.el).value); if (!(q > 0)) continue; let pid = $(`[data-p="${i}"]`, m.el).value;
        if (pid === 'new') { const { data, error } = await S.sb.from('spare_parts').insert({ name: l.descr || l.code || 'Part', unit: l.unit || 'PCS', unit_cost: nz(l.unit_price) || null, created_by_name: myName() }).select().single(); if (error) throw error; pid = data.id; }
        const { error } = await S.sb.from('spare_moves').insert({ part_id: Number(pid), kind: 'in', qty: q, unit_cost: nz(l.unit_price) || null, po_id: p.id, pr_line_id: l.pr_line_id || null, note: p.po_no, by_name: myName() }); if (error) throw error; }
      m.close(); toast(L('اتسكنت على قطع الغيار ✔', 'Placed into spare parts ✔')); } catch (e) { fail(e); } };
}
// only the maintenance manager raises spare-parts PRs
{ const base = prForm; prForm = function (h, lines) { if (h?.category === 'spare_parts' && !mntCan()) return toast(L('طلب شراء قطع الغيار من مدير الصيانة بس', 'Only the maintenance manager raises spare-parts PRs'), true); return base(h, lines); }; }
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
{ const base = pageCustody; pageCustody = async function (view) {
    await loadOLock(); await base(view);
    const canE = ['storekeeper', 'admin'].includes(ME().role), lockAll = OLOCK.tools && OLOCK.devices;
    if (lockAll) $('#cu-new')?.remove();
    if (canE && !lockAll) $('#page .page-head')?.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="cu-xl">📥 ${L('استيراد Excel', 'Import Excel')}</button>`);
    if (OLOCK.tools || OLOCK.devices) $('#page .page-head')?.insertAdjacentHTML('afterend', `<div class="msg wait">🔒 ${L('الرصيد الافتتاحي مقفول لـ', 'Opening stock locked for')}: ${[OLOCK.tools && L('العِدد', 'tools'), OLOCK.devices && L('الأجهزة', 'devices')].filter(Boolean).join('، ')} — ${L('الإضافة من استلام أوامر الشراء بس', 'additions only from PO receipts')}</div>`);
    $('#cu-xl')?.addEventListener('click', () => xlImport(L('استيراد العهد (رصيد افتتاحي)', 'Import custody (opening stock)'), 'name, category (tool/device/equipment), code, qty, unit, brand, value', async rows => {
      const ok = rows.filter(r => !((r.category || 'tool') === 'tool' && OLOCK.tools) && !(r.category === 'device' && OLOCK.devices));
      const ins = ok.map(r => ({ name: r.name, category: r.category || 'tool', code: r.code ? String(r.code) : null, qty: Number(r.qty) || 1, unit: r.unit || 'pcs', brand: r.brand || null, value: Number(r.value) || null, holder_type: 'stock', location: MAIN_STORE, condition: 'good', active: true, opening: true, since: today() }));
      for (let k = 0; k < ins.length; k += 300) { const { data, error } = await S.sb.from('custody_items').insert(ins.slice(k, k + 300)).select(); if (error) throw error;
        await S.sb.from('custody_moves').insert(data.map(c => ({ custody_id: c.id, action: 'in', to_name: MAIN_STORE, qty: c.qty, notes: L('رصيد افتتاحي — Excel', 'Opening stock — Excel'), by_name: myName() }))); }
      pageCustody(); }));
  }; }
new MutationObserver(() => { const g = $('#cu-g'); if (!g) return; $$('td', g).forEach(td => { if (td.childNodes[0]?.nodeType === 3 && /^🏬 (ستوك|Stock)/.test(td.textContent) && !td.dataset.r9) { td.dataset.r9 = '1'; td.innerHTML = td.innerHTML.replace(/🏬 (ستوك|Stock)/, '🏬 ' + MAIN_STORE); } }); })
  .observe(document.body, { childList: true, subtree: true });
// the CEO locks the opening stock per type (settings)
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return; await loadOLock();
    $('#page').insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">🔒 ${L('قفل الرصيد الافتتاحي', 'Lock the opening stock')}</h3><p class="muted">${L('بعد القفل الإدخال اليدوي بيتقفل والإضافة بتبقى من استلام أوامر الشراء بس. اللي اتدخل قبل كده متعلّم "رصيد افتتاحي".', 'After locking, manual entry stops and additions come only from PO receipts. Earlier entries stay marked "opening stock".')}</p>
      ${[['spare', L('قطع الغيار', 'Spare parts')], ['tools', L('العِدد', 'Tools')], ['devices', L('الأجهزة', 'Devices')]].map(([k, t]) => `<label class="chk"><input type="checkbox" data-ol="${k}" ${OLOCK[k] ? 'checked' : ''}> ${t}</label>`).join(' ')}</div>`);
    $$('[data-ol]').forEach(c => c.onchange = async () => { OLOCK[c.dataset.ol] = c.checked; const { error } = await S.sb.from('app_settings').upsert({ key: 'opening_lock', value: OLOCK }); if (error) return fail(error); toast(c.checked ? L('اتقفل 🔒', 'Locked 🔒') : L('اتفتح', 'Unlocked')); }); }; }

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
Object.assign(NOTICE_MOD, { matreq_s: 'store', matreq_f: 'fab', remnant: 'store', sitereq: 'inst' });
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
