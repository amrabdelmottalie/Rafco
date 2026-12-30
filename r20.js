// ======================================================================
//  r20.js — round 24 (2.26), store documents
//  N26 material issue voucher (MIV): the store decides every requested line (approve / reject / short / from another
//      project) — nothing leaves the stock — then issues the MIV with its signature; production presses "استلمت"
//      and signs; only then the stock movements are posted.
//  N32 goods received note (GRN): a factory receipt waits for QC (accept / partial / reject per line) and is signed by
//      the store and QC before it enters the stock; a site receipt is signed by the site engineer / supervisor alone.
//  N34 consumables requests (open, no limit) charged to a project / the factory / a machine; new items are added
//      to the items catalog on the spot.
//  N26 "مستندات المخازن": every store document in one list (MIV, GRN, delivery notes, supplier deliveries, returns).
// ======================================================================
const SD_KIND = { miv: [L('مستند صرف', 'Material issue voucher'), 'MIV'], grn: [L('مستند استلام', 'Goods received note'), 'GRN'], ret: [L('مستند مرتجع', 'Return note'), 'RET'] };
const SD_ST = { wait_prod: [L('مستني استلام الإنتاج', 'Waiting for production'), 'ret'], wait_qc: [L('مستني فحص QC', 'Waiting for QC'), 'ret'], wait_store: [L('مستني استلام المخزن', 'Waiting for the store'), 'ret'],
  done: [L('اتوقّع واتنفّذ', 'Signed and posted'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
const GENERAL_PNO = '1001';
const sdOpenPath = p => p ? openFileRow({ path: p, name: String(p).split('/').pop().replace(/^[a-z0-9]+_/, '') }) : null;
async function sdNo(kind) { const { count } = await S.sb.from('store_docs').select('id', { count: 'exact', head: true }).eq('kind', kind); return `${SD_KIND[kind][1]}-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(4, '0')}`; }
const isProdMgr = () => isAdm() || isCEO() || isHead?.('fabrication') || isFab();

// ---------- one document: HTML (letterhead print / PDF / archive copy) ----------
async function storeDocHtml(d) {
  const D = d.data || {}, e = v => esc(v ?? ''), [s1, s2] = await Promise.all([signOf(d.s1_by).catch(() => null), signOf(d.s2_by).catch(() => null)]);
  const box = (t, sg, nm, at) => `<div class="sdb"><div class="sdb-t">${t}</div><div class="sdb-s">${sg ? `<img src="${e(sg)}" alt="">` : ''}</div><div class="sdb-n">${e(nm || '')}</div><div class="sdb-d">${e(at ? dtSign(at) : '')}</div></div>`;
  const R1 = { store: 'Store / المخازن', site: 'Site / الموقع', prod: 'Production / الإنتاج' }, R2 = { prod: 'Production — received / الإنتاج — استلم', qc: 'QC / الجودة', store: 'Store / المخازن' };
  let rows = '';
  if (d.kind === 'miv') rows = `<table class="sd-t"><thead><tr><th>#</th><th>Item / الصنف</th><th>Asked</th><th>Decision / القرار</th><th>Qty issued</th><th>Note</th></tr></thead><tbody>${(D.lines || []).map((l, i) => `<tr><td>${i + 1}</td><td class="ltr">${e(l.code || '')} ${e(l.txt || '')}</td><td class="num">${fmt(l.qty)} ${e(l.unit || '')}</td>
      <td>${l.dec === 'approve' ? '✔ Approved / موافقة' : l.dec === 'transfer' ? `⇄ From / من ${e(l.from)}` : l.dec === 'reject' ? '✖ Rejected / مرفوض' : e(l.dec)}</td><td class="num">${l.dec === 'reject' ? '—' : fmt(l.dq)}</td><td>${e(l.note || '')}</td></tr>`).join('')}</tbody></table>`;
  if (d.kind === 'grn') rows = `<table class="sd-t"><thead><tr><th>#</th><th>Item / الصنف</th><th>Delivered</th><th>Accepted</th><th>Rejected</th><th>Heat No.</th><th>QC Name</th><th>Note</th></tr></thead><tbody>${(D.lines || []).map((l, i) => `<tr><td>${i + 1}</td><td class="ltr">${e(l.code || '')} ${e(l.descr || '')}</td><td class="num">${fmt(l.qty)} ${e(l.unit || '')}</td>
      <td class="num">${l.acc == null ? '—' : fmt(l.acc)}</td><td class="num">${nz(l.rej) ? `<b>${fmt(l.rej)}</b>` : '—'}</td><td class="ltr">${e(l.heat || '')}</td><td>${e(l.qc_by || '')}</td><td>${e(l.note || '')}</td></tr>`).join('')}</tbody></table>`;
  if (d.kind === 'ret') rows = `<table class="sd-t"><thead><tr><th>#</th><th>Item / الصنف</th><th>Size</th><th>Qty</th><th>Note</th></tr></thead><tbody>${(D.lines || []).map((l, i) => `<tr><td>${i + 1}</td><td class="ltr">${e(l.code || '')} ${e(l.txt || '')}</td><td class="ltr">${e(l.size || '')}</td><td class="num">${fmt(l.qty)} ${e(l.unit || '')}</td><td>${e(l.note || '')}</td></tr>`).join('')}</tbody></table>`;
  const head = `<h2 class="sd-h">${e(SD_KIND[d.kind]?.[0])} — ${e(d.kind === 'miv' ? 'Material Issue Voucher' : d.kind === 'grn' ? 'Goods Received Note' : 'Return Note')}</h2>
    <table class="sd-i"><tr><td>No. / الرقم</td><td class="ltr"><b>${e(d.doc_no)}</b></td><td>Date / التاريخ</td><td class="ltr">${e(dtSign(d.created_at))}</td></tr>
      <tr><td>Project / المشروع</td><td class="ltr">${e(d.project_no || '')} ${e(pname(d.project_no) || '')}</td><td>Ref / المرجع</td><td class="ltr">${e(D.mr_no || D.po_no || '')}${D.dn ? ' — DN ' + e(D.dn) : ''}</td></tr>
      ${D.supplier ? `<tr><td>Supplier / المورد</td><td colspan="3">${e(D.supplier)}</td></tr>` : ''}${D.charge ? `<tr><td>Charged to / على حساب</td><td colspan="3">${e(D.charge)}</td></tr>` : ''}</table>`;
  const status = `<p class="sd-st">${e(SD_ST[d.status]?.[0] || d.status)}</p>`;
  return `<div class="sd-doc">${head}${rows}${D.ncr ? `<p><b>NCR / عدم مطابقة:</b> ${e(D.ncr)}</p>` : ''}${status}
    <div class="sd-sign">${box(R1[d.s1_role] || 'Store', s1?.sign, d.s1_name, d.s1_at)}${d.kind === 'grn' && D.site ? '' : box(R2[d.s2_role] || (d.kind === 'miv' ? R2.prod : d.kind === 'grn' ? R2.qc : R2.store), s2?.sign, d.s2_name, d.s2_at)}</div></div>`;
}
async function storeDocOpen(idOrDoc) {
  const d = typeof idOrDoc === 'object' ? idOrDoc : (await S.sb.from('store_docs').select('*').eq('id', idOrDoc).maybeSingle()).data; if (!d) return;
  const html = await storeDocHtml(d);
  const m = modal({ wide: true, title: `📄 ${d.doc_no} — ${SD_KIND[d.kind]?.[0] || d.kind}`, body: html,
    foot: `<button class="btn green" id="sd-pdf">🖨 ${L('PDF / طباعة', 'PDF / print')}</button>${d.kind === 'grn' && d.status === 'wait_qc' && canQC() ? `<button class="btn" id="sd-qc">🔍 ${L('افحص واعتمد', 'Inspect and approve')}</button>` : ''}
      ${d.kind === 'miv' && d.status === 'wait_prod' && isProdMgr() ? `<button class="btn" id="sd-rcv">✔ ${L('استلمت — وقّع', 'Received — sign')}</button>` : ''}${d.file_path ? `<button class="btn ghost" id="sd-f">📁 ${L('النسخة المحفوظة', 'Archived copy')}</button>${drvA(d.file_path)}` : ''}` });
  $('#sd-pdf', m.el).onclick = () => printDoc(html, `${d.doc_no}.pdf`);
  if ($('#sd-qc', m.el)) $('#sd-qc', m.el).onclick = () => { m.close(); grnQc(d); };
  if ($('#sd-rcv', m.el)) $('#sd-rcv', m.el).onclick = async () => { m.close(); await mivReceive(d); };
  if ($('#sd-f', m.el)) $('#sd-f', m.el).onclick = () => sdOpenPath(d.file_path);
}
// a self-contained copy of the signed document, kept with the project files (Store folder, also on the Drive)
async function storeDocArchive(d) {
  try { const html = await storeDocHtml(d);
    // desktop 1.6.0+: a real PDF on the letterhead; older desktops / the web: a self-contained HTML copy
    if (window.desktop?.pdfBytes) { try { const u8 = await printPages(html, `${d.doc_no}.pdf`, { bytes: true });
        if (u8 && u8.length) { const [p] = await attachFiles(d.project_no || 'STORE', 'store', [new File([u8], `${d.doc_no}.pdf`, { type: 'application/pdf' })], { kind: 'store_doc' });
          if (p) await S.sb.from('store_docs').update({ file_path: p }).eq('id', d.id); return; } } catch (e) { console.warn('pdf', e); } }
    const page = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(d.doc_no)}</title><style>${SD_CSS}body{font-family:Arial;margin:24px}</style></head><body>${html}</body></html>`;
    const f = new File([page], `${d.doc_no}.html`, { type: 'text/html' });
    const [path] = await attachFiles(d.project_no || 'STORE', 'store', [f], { kind: 'store_doc' });
    if (path) await S.sb.from('store_docs').update({ file_path: path }).eq('id', d.id); } catch (e) { console.warn('archive', e); }
}
const SD_CSS = `.sd-doc{font-size:13px}.sd-h{margin:0 0 8px;font-size:18px}.sd-i,.sd-t{width:100%;border-collapse:collapse;margin:6px 0}.sd-i td,.sd-t td,.sd-t th{border:1px solid #c9ced6;padding:4px 6px}
.sd-t th{background:#1f3864;color:#fff}.sd-i td:nth-child(odd){background:#f3f5f8;width:18%}.sd-st{font-weight:700}.sd-sign{display:flex;gap:16px;margin-top:16px}.sdb{flex:1;border:1px solid #c9ced6;border-radius:6px;padding:6px;text-align:center;min-height:120px}
.sdb-t{font-weight:700}.sdb-s{height:60px}.sdb-s img{max-height:60px;max-width:100%}.sdb-n{font-weight:600}.sdb-d{color:#666;font-size:12px}.ltr{direction:ltr}.num{text-align:right}`;
{ const st = document.createElement('style'); st.textContent = SD_CSS + `.mq-dec{white-space:nowrap}.mq-bar{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.mq-miv{margin:6px 0;padding:6px 10px;border:1px solid #c9ced6;border-radius:8px;background:#f8fafc}`; document.head.appendChild(st); }

// ---------- N26 material request: decisions → MIV → production receipt ----------
const lineLabel = l => `${l.code || ''} ${lineTxt(l)}`.trim();
openMatReq = async function (id, side) {
  const [{ data: r }, ls, docs] = await Promise.all([S.sb.from('mat_requests').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('mat_req_lines').select('*').eq('req_id', id).order('id')),
    fetchAll(() => S.sb.from('store_docs').select('*').eq('kind', 'miv').eq('ref_id', id).order('id')).catch(() => [])]); if (!r) return;
  const cons = r.kind === 'cons', st = side === 'store' && isStore(), fab = side === 'fab' && (isFab() || pmRole());
  const bal = cons ? Object.fromEntries((await fetchAll(() => S.sb.from('v_stock').select('code,balance')).catch(() => [])).map(x => [x.code, nz(x.balance)])) : await projBalance(r.project_no);
  const open = l => !['issued', 'cancelled'].includes(l.status) && !l.miv_id, undecided = ls.filter(l => open(l) && !l.dec && l.status !== 'short');
  const decTxt = l => l.miv_id && l.dec ? `<span class="pill ret">📄 ${L('في مستند صرف', 'on an MIV')}</span>` : l.dec === 'approve' ? `<span class="pill in">✔ ${fmt(l.dec_qty)}</span>` : l.dec === 'transfer' ? `<span class="pill in">⇄ ${esc(l.dec_from)} × ${fmt(l.dec_qty)}</span>`
    : l.dec === 'reject' ? `<span class="pill out">✖ ${esc(l.dec_note || '')}</span>` : '—';
  const charge = cons ? (r.charge_to === 'machine' ? L('ماكينة', 'Machine') + ' #' + (r.machine_id || '') : r.project_no === GENERAL_PNO ? L('المصنع عام', 'Factory (general)') : r.project_no) : '';
  const m = modal({ wide: true, title: `📤 ${r.mr_no || ''} — ${cons ? '📦 ' + L('مستهلكات', 'Consumables') + ' — ' + esc(charge) : r.project_no + ' ' + pname(r.project_no)}`,
    body: `<p class="muted">${L('طلبه', 'By')}: ${esc(r.requested_by_name || '')} — ${esc(String(r.created_at).slice(0, 10))}${r.note ? ' — ' + esc(r.note) : ''}</p>
    ${docs.map(d => `<div class="mq-miv">📄 <span class="link" data-sd="${d.id}"><b class="ltr">${esc(d.doc_no)}</b></span> — <span class="pill ${SD_ST[d.status]?.[1]}">${esc(SD_ST[d.status]?.[0] || d.status)}</span>
      ${d.status === 'wait_prod' && fab ? ` <button class="btn green sm" data-rcv="${d.id}">✔ ${L('استلمت — وقّع', 'Received — sign')}</button>` : ''}</div>`).join('')}
    ${st ? `<div class="mq-bar"><label class="chk"><input type="checkbox" id="mq-all"> ${L('تحديد الكل', 'Select all')}</label>
      <button class="btn green sm" id="mq-ap">✔ ${L('موافقة على المحدد', 'Approve selected')}</button><button class="btn red sm" id="mq-rj">✖ ${L('رفض المحدد', 'Reject selected')}</button>
      <button class="btn ghost sm" id="mq-sh">⚠ ${L('ناقص في المخزن', 'Short in store')}</button><button class="btn ghost sm" id="mq-un">↺ ${L('إلغاء القرار', 'Clear decision')}</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr>${st ? '<th></th>' : ''}<th>${L('الصنف', 'Item')}</th><th>${L('مطلوب', 'Asked')}</th><th>${L('اتصرف', 'Issued')}</th><th>${cons ? L('رصيد المخزن', 'Stock') : L('رصيد المشروع', 'Project stock')}</th>
      ${st ? `<th>${L('كمية الصرف', 'Qty to issue')}</th>` : ''}<th>${L('قرار المخزن', 'Store decision')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
    ${ls.map(l => { const left = nz(l.qty) - nz(l.issued), ok = open(l); return `<tr data-l="${l.id}">${st ? `<td>${ok ? `<input type="checkbox" data-ck="${l.id}">` : ''}</td>` : ''}<td class="ltr">${esc(lineLabel(l))}${l.from_project ? ` <span class="pill ret">⇄ ${esc(l.from_project)}</span>` : ''}</td>
      <td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td><td class="num">${fmt(l.issued)}</td><td class="num">${l.code ? fmt(bal[l.code] || 0) : '—'}</td>
      ${st ? `<td>${ok ? `<input type="number" step="0.01" data-dq="${l.id}" value="${l.dec_qty ?? Math.max(0, Math.min(left, l.code ? nz(bal[l.code]) : left))}" style="width:80px">` : ''}</td>` : ''}
      <td class="mq-dec">${decTxt(l)}</td><td><span class="pill ${ML_ST[l.status]?.[1]}">${esc(ML_ST[l.status]?.[0] || l.status)}</span>${l.short_note ? `<div class="muted">${esc(l.short_note)}</div>` : ''}</td>
      <td style="white-space:nowrap">${st && ok && l.code && !cons ? `<button class="btn ghost sm" data-tf="${l.id}">⇄ ${L('من مشروع تاني', 'From another project')}</button>` : ''}
        ${fab && l.status === 'short' && !l.pr_id ? `<button class="btn green sm" data-pr="${l.id}">🛒 ${L('اعمل طلب شراء', 'Make PR')}</button>` : ''}${l.pr_id ? ` <span class="pill gray">PR ✔</span>` : ''}
        ${fab && nz(l.issued) > 0 && !cons ? `<button class="btn ghost sm" data-rt="${l.id}">↩ ${L('رجّع بواقي', 'Return leftover')}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`,
    foot: st ? `<button class="btn green" id="mq-miv" ${ls.some(l => open(l) && l.dec) && !undecided.length ? '' : 'disabled'}>📄 ${L('إصدار مستند صرف (MIV)', 'Issue the MIV')}</button>
      <span class="muted">${undecided.length ? `${undecided.length} ${L('بند لسه من غير قرار', 'lines without a decision')}` : L('الصرف من الرصيد بيتم بعد ما الإنتاج يستلم ويوقّع', 'Stock is issued after production receives and signs')}</span>` : '' });
  addChat?.('matreq', r.id, `📤 ${r.mr_no || ''}`, r.project_no, ['storekeeper', 'fabrication']);
  const L1 = lid => ls.find(x => x.id === Number(lid)), reopen = () => { m.close(); openMatReq(id, side); };
  const sel = () => $$('[data-ck]:checked', m.el).map(x => L1(x.dataset.ck));
  $$('[data-sd]', m.el).forEach(a => a.onclick = () => storeDocOpen(Number(a.dataset.sd)));
  $$('[data-rcv]', m.el).forEach(b => b.onclick = async () => { const d = docs.find(x => x.id === Number(b.dataset.rcv)); m.close(); await mivReceive(d); });
  if (st) {
    $('#mq-all', m.el).onchange = e => $$('[data-ck]', m.el).forEach(x => { x.checked = e.target.checked; });
    const upd = async (rows, patch) => { for (const l of rows) { const { error } = await S.sb.from('mat_req_lines').update({ ...patch(l), dec_by: myName(), dec_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', l.id); if (error) return fail(error); } reopen(); };
    $('#mq-ap', m.el).onclick = () => { const rs = sel(); if (!rs.length) return toast(L('علّم البنود الأول', 'Select lines first'), true);
      for (const l of rs) { const q = nz($(`[data-dq="${l.id}"]`, m.el)?.value); if (!(q > 0)) return toast(`${lineLabel(l)}: ${L('اكتب كمية الصرف', 'enter the qty')}`, true);
        if (q > nz(l.qty) - nz(l.issued) + 1e-9) return toast(`${lineLabel(l)}: ${L('أكبر من المطلوب', 'more than asked')}`, true); }
      const over = rs.filter(l => l.code && nz($(`[data-dq="${l.id}"]`, m.el).value) > nz(bal[l.code]) + 1e-9);
      (over.length ? confirmBox(`${over.length} ${L('بند الكمية أكبر من الرصيد — تكمل؟', 'lines are more than the stock — continue?')}`) : Promise.resolve(true)).then(ok => { if (ok) upd(rs, l => ({ dec: 'approve', dec_qty: nz($(`[data-dq="${l.id}"]`, m.el).value), dec_from: null, dec_note: null, status: 'available' })); }); };
    $('#mq-rj', m.el).onclick = async () => { const rs = sel(); if (!rs.length) return toast(L('علّم البنود الأول', 'Select lines first'), true); const n = await prompt2(L('سبب الرفض *', 'Reject reason *'), ''); if (!n) return;
      upd(rs, () => ({ dec: 'reject', dec_qty: 0, dec_from: null, dec_note: n })); };
    $('#mq-sh', m.el).onclick = async () => { const rs = sel(); if (!rs.length) return toast(L('علّم البنود الأول', 'Select lines first'), true); const n = await prompt2(L('ملاحظة النقص (اختياري)', 'Shortage note (optional)')); if (n === null) return;
      await upd(rs, () => ({ status: 'short', short_at: new Date().toISOString(), short_note: n || null, covered_at: null, dec: null, dec_qty: null }));
      await notify(['fabrication', 'dept:fabrication', 'pm'], `⚠ ${r.project_no} ${r.mr_no}: ${L('ناقص في المخزن', 'short in the store')} — ${rs.map(lineLabel).slice(0, 6).join('، ')}${n ? ' — ' + n : ''}`, { project_no: r.project_no, kind: 'matreq_f', ref: r.id }); refreshInbox(); };
    $('#mq-un', m.el).onclick = () => { const rs = sel(); if (!rs.length) return toast(L('علّم البنود الأول', 'Select lines first'), true); upd(rs, () => ({ dec: null, dec_qty: null, dec_from: null, dec_note: null })); };
    $$('[data-tf]', m.el).forEach(b => b.onclick = () => decTransfer(r, L1(b.dataset.tf), reopen));
    $('#mq-miv', m.el).onclick = () => mivIssue(r, ls.filter(l => open(l) && l.dec), reopen);
  }
  $$('[data-pr]', m.el).forEach(b => b.onclick = () => { const l = L1(b.dataset.pr); m.close();
    const cat = cons ? 'consumables' : /plate|sheet|flat/i.test(l.type || l.descr || '') ? 'plates' : l.type ? 'hot_rolled' : 'consumables';
    prForm({ category: cat, dept: 'fabrication', project_no: r.project_no, note: `${r.mr_no} — ${L('نقص في المخزن', 'store shortage')}`, after: async pr => { if (pr) await S.sb.from('mat_req_lines').update({ pr_id: pr.id }).eq('id', l.id); } },
      [cat === 'consumables' ? { item: lineTxt(l) || l.descr || l.code, unit: l.unit || 'PCS', qty: String(nz(l.qty) - nz(l.issued)) } : { type: l.type, grade: l.grade, thk: l.thk == null ? '' : String(l.thk), size: l.size || '', length: l.length == null ? '' : String(l.length), qty: String(nz(l.qty) - nz(l.issued)), unit: 'PC' }]); });
  $$('[data-rt]', m.el).forEach(b => b.onclick = () => returnLeftover(r, L1(b.dataset.rt), reopen));
};
// the store picks another project's stock for a line — recorded as a decision, moved when production signs
async function decTransfer(r, l, after) {
  const mv = await fetchAll(() => S.sb.from('movements').select('project_no,qty_in,qty_out,qty_ret').eq('code', l.code)).catch(() => []);
  const by = {}; mv.forEach(x => { if (!x.project_no || x.project_no === r.project_no) return; by[x.project_no] = (by[x.project_no] || 0) + nz(x.qty_in) - nz(x.qty_out) + nz(x.qty_ret); });
  const src = Object.entries(by).filter(([, b]) => b > 1e-9); if (!src.length) return toast(L('الكود ده مش موجود في أي مشروع تاني', 'This code is not in stock on any other project'), true);
  const m = modal({ title: `⇄ ${L('من مشروع تاني', 'From another project')} — ${l.code}`, body: `<div class="form-grid"><div class="field span2"><label>${L('من مشروع', 'From project')}</label><select id="tf-p">${src.map(([p, b]) => `<option value="${esc(p)}">${esc(p)} — ${esc(p === GENERAL_PNO ? L('ستوك رافكو', 'RAFCO stock') : pname(p))} (${fmt(b)})</option>`).join('')}</select></div>
      <div class="field"><label>${L('الكمية', 'Qty')}</label><input type="number" id="tf-q" value="${nz(l.qty) - nz(l.issued)}"></div></div><p class="muted">${L('ده قرار بس — التحويل والصرف بيتسجلوا لما الإنتاج يستلم ويوقّع على مستند الصرف.', 'A decision only — the transfer and the issue are posted when production signs the MIV.')}</p>`,
    foot: `<button class="btn green" id="tf-ok">⇄ ${L('سجّل القرار', 'Save the decision')}</button>` });
  $('#tf-ok', m.el).onclick = async () => { const p = $('#tf-p', m.el).value, q = Number($('#tf-q', m.el).value); if (!(q > 0) || q > by[p] + 1e-9) return toast(L('الكمية أكبر من الموجود', 'More than available'), true);
    const { error } = await S.sb.from('mat_req_lines').update({ dec: 'transfer', dec_from: p, dec_qty: q, dec_note: null, dec_by: myName(), dec_at: new Date().toISOString(), status: 'available' }).eq('id', l.id); if (error) return fail(error);
    m.close(); after(); };
}
async function mivIssue(r, lines, after) {
  if (!lines.length) return; if (!(await confirmBox(`${L('إصدار مستند صرف بـ', 'Issue an MIV with')} ${lines.length} ${L('بند؟ هيتبعت للإنتاج يستلم ويوقّع', 'lines? It goes to production to receive and sign')}`))) return;
  const sign = await mySign(); if (!sign) return;
  try { const doc_no = await sdNo('miv'), cons = r.kind === 'cons';
    const { data: d, error } = await S.sb.from('store_docs').insert({ doc_no, kind: 'miv', project_no: r.project_no, ref_table: 'mat_requests', ref_id: r.id, status: 'wait_prod', created_by_name: myName(),
      s1_by: S.user.id, s1_name: myName(), s1_at: new Date().toISOString(), s1_role: 'store',
      data: { mr_no: r.mr_no, cons, charge: cons ? (r.project_no === GENERAL_PNO ? 'Factory (general)' : r.charge_to === 'machine' ? 'Machine #' + (r.machine_id || '') : r.project_no) : null,
        lines: lines.map(l => ({ id: l.id, code: l.code, txt: lineTxt(l) || l.descr || '', unit: l.unit, qty: nz(l.qty) - nz(l.issued), dec: l.dec, dq: nz(l.dec_qty), from: l.dec_from, note: l.dec_note })) } }).select().single(); if (error) throw error;
    for (const l of lines) await S.sb.from('mat_req_lines').update({ miv_id: d.id }).eq('id', l.id);
    await notify(['fabrication', 'dept:fabrication'], `📄 ${doc_no} — ${r.mr_no} ${r.project_no}: ${L('مستند صرف جاهز — استلم المواد ووقّع عليه علشان تتصرف', 'issue voucher ready — receive the material and sign it')}`, { project_no: r.project_no, kind: 'matreq_f', ref: r.id });
    await logEvent({ pcode: r.project_no }, 'note', `📄 ${doc_no} (${r.mr_no}) — ${L('مستند صرف اتصدر — مستني استلام الإنتاج', 'MIV issued — waiting for production')}`);
    toast(L('اتصدر مستند الصرف ✔ — مستني الإنتاج يستلم ويوقّع', 'MIV issued ✔ — waiting for production to sign')); refreshInbox(); after(); } catch (e) { fail(e); }
}
// production receives: signs, then every decision is posted to the stock
async function mivReceive(d) {
  if (!d || d.status !== 'wait_prod') return; if (!isProdMgr()) return toast(L('الاستلام لمدير / مشرف الإنتاج', 'Receipt is for the production manager'), true);
  if (!(await confirmBox(`${d.doc_no}: ${L('استلمت المواد اللي في المستند؟ بعد التوقيع الرصيد هيتخصم', 'received the material on this voucher? The stock is issued after you sign')}`))) return;
  const sign = await mySign(); if (!sign) return;
  try {
    const { data: cur } = await S.sb.from('store_docs').select('status').eq('id', d.id).single(); if (cur?.status !== 'wait_prod') return toast(L('المستند اتوقّع قبل كده', 'Already signed'), true);
    const { data: r } = await S.sb.from('mat_requests').select('*').eq('id', d.ref_id).single();
    const ls = await fetchAll(() => S.sb.from('mat_req_lines').select('*').eq('miv_id', d.id)); const pno = r.project_no;
    const base = l => ({ mv_date: today(), code: l.code, descr: l.descr, type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: l.length, unit_wt: l.unit_wt, qty_in: 0, qty_out: 0, qty_ret: 0, store: 'RAFCO ALJUBAIL' });
    const mv = [];
    for (const l of ls) { const q = nz(l.dec_qty);
      if (l.dec === 'transfer' && q > 0) mv.push({ ...base(l), voucher: 'صرف', project_no: l.dec_from, qty_out: q, note: `${L('تحويل لمشروع', 'Transfer to project')} ${pno} — ${d.doc_no}` }, { ...base(l), voucher: 'اضافه', project_no: pno, qty_in: q, note: `${L('تحويل من مشروع', 'Transfer from project')} ${l.dec_from} — ${d.doc_no}` });
      if ((l.dec === 'approve' || l.dec === 'transfer') && q > 0) mv.push({ ...base(l), voucher: 'صرف', project_no: pno, qty_out: q, note: `${d.doc_no} — ${r.mr_no} — ${r.kind === 'cons' ? L('صرف مستهلكات', 'consumables issued') + (r.charge_to === 'machine' ? ' (M#' + (r.machine_id || '') + ')' : '') : L('صرف للتصنيع', 'issued to fabrication')}` }); }
    if (mv.length) { const { error } = await S.sb.from('movements').insert(mv); if (error) throw error; }
    for (const l of ls) { const q = nz(l.dec_qty), iss = nz(l.issued) + (l.dec === 'reject' ? 0 : q);
      const patch = l.dec === 'reject' ? { status: 'cancelled', short_note: L('مرفوض', 'Rejected') + ': ' + (l.dec_note || '') } : { issued: iss, status: iss >= nz(l.qty) - 1e-9 ? 'issued' : 'pending', ...(l.dec === 'transfer' ? { from_project: l.dec_from } : {}) };
      await S.sb.from('mat_req_lines').update({ ...patch, dec: null, dec_qty: null, dec_from: null, miv_id: null, updated_at: new Date().toISOString(), by_name: myName() }).eq('id', l.id); }
    const xs = await fetchAll(() => S.sb.from('mat_req_lines').select('status').eq('req_id', r.id)); const live = xs.filter(x => x.status !== 'cancelled');
    await S.sb.from('mat_requests').update({ status: !live.length ? 'cancelled' : live.every(x => x.status === 'issued') ? 'done' : live.some(x => x.status === 'issued') ? 'partial' : 'open' }).eq('id', r.id);
    const done = { status: 'done', s2_by: S.user.id, s2_name: myName(), s2_at: new Date().toISOString(), s2_role: 'prod' };
    const { error: e2 } = await S.sb.from('store_docs').update(done).eq('id', d.id); if (e2) throw e2;
    for (const p of [...new Set(ls.filter(l => l.dec === 'transfer' && l.dec_from !== GENERAL_PNO).map(l => l.dec_from))]) await notify('pm', `⚠ ${p}: ${L('اتسحب من مخزن مشروعك لمشروع', 'taken from your project stock for')} ${pno} (${d.doc_no})`, { project_no: p, kind: 'pm' });
    await notify(['storekeeper'], `✔ ${d.doc_no}: ${L('الإنتاج استلم ووقّع — الصرف اتسجل', 'production received and signed — issue posted')}`, { project_no: pno, kind: 'matreq_s', ref: r.id });
    await logEvent({ pcode: pno }, 'note', `✔ ${d.doc_no}: ${L('الإنتاج استلم — اتصرف', 'received by production — issued')} (${myName()})`);
    storeDocArchive({ ...d, ...done });
    toast(L('اتوقّع — والصرف اتسجل في المخزن ✔', 'Signed — the issue is posted ✔')); refreshInbox(); storeDocOpen(d.id);
  } catch (e) { fail(e); }
}

// ---------- N34 consumables request ----------
async function newConsReq() {
  const [its, stk, mcs] = await Promise.all([itemsLoad(true), fetchAll(() => S.sb.from('v_stock').select('code,balance')).catch(() => []), fetchAll(() => S.sb.from('machines').select('id,code,name').order('code')).catch(() => [])]);
  const B = Object.fromEntries(stk.map(x => [x.code, nz(x.balance)])); let list = its.filter(i => i.category === 'consumable' && i.active !== false);
  const m = modal({ wide: true, title: '📦 ' + L('طلب صرف مستهلكات', 'Consumables request'), body: `<div class="form-grid">
      <div class="field"><label>${L('على حساب', 'Charged to')} *</label><select id="cq-c"><option value="project">${L('مشروع', 'A project')}</option><option value="general">${L('المصنع عام', 'Factory (general)')}</option><option value="machine">${L('ماكينة', 'A machine')}</option></select></div>
      <div class="field" id="cq-pw"><label>${L('المشروع', 'Project')}</label>${projSel('cq-p')}</div>
      <div class="field" id="cq-mw" style="display:none"><label>${L('الماكينة', 'Machine')}</label><select id="cq-m"><option value="">—</option>${mcs.map(x => `<option value="${x.id}">${esc(x.code || '')} ${esc(x.name || '')}</option>`).join('')}</select></div>
      <div class="field span2"><label>${L('بحث', 'Search')}</label><input id="cq-q" type="search" placeholder="${L('سلك، ديسك، غاز…', 'wire, disc, gas…')}"></div></div>
      <div class="mq-bar"><label class="chk"><input type="checkbox" id="cq-all"> ${L('تحديد الكل', 'Select all')}</label><button class="btn ghost sm" id="cq-new">➕ ${L('صنف جديد', 'New item')}</button></div>
      <div id="cq-l" class="tbl-wrap" style="max-height:360px"></div><div class="field"><label>${L('ملاحظات', 'Notes')}</label><input id="cq-n"></div>`, foot: `<button class="btn green" id="cq-ok">📤 ${L('إرسال للمخزن', 'Send to the store')}</button>` });
  const draw = () => { const q = $('#cq-q', m.el).value.trim().toLowerCase();
    $('#cq-l', m.el).innerHTML = list.length ? `<table class="grid"><thead><tr><th></th><th>${L('الكود', 'Code')}</th><th>${L('الصنف', 'Item')}</th><th>${L('الوحدة', 'Unit')}</th><th>${L('الرصيد', 'Stock')}</th><th>${L('اطلب', 'Request')}</th></tr></thead><tbody>
      ${list.map((i, k) => `<tr data-q="${esc([i.code, i.name, i.name_ar].join(' ').toLowerCase())}" style="${q && ![i.code, i.name, i.name_ar].join(' ').toLowerCase().includes(q) ? 'display:none' : ''}"><td><input type="checkbox" data-c="${k}"></td><td class="ltr">${esc(i.code || '')}</td><td>${esc(i.name || '')}${i.name_ar ? ' — ' + esc(i.name_ar) : ''}</td><td>${esc(i.unit || '')}</td>
        <td class="num">${nz(B[i.code]) > 0 ? fmt(B[i.code]) : `<span class="neg">${L('مش موجود', 'none')}</span>`}</td><td><input data-qq="${k}" type="number" step="0.01" value="1" style="width:80px"></td></tr>`).join('')}</tbody></table>` : `<div class="empty">${L('مفيش مستهلكات في الكتالوج — ضيف صنف جديد', 'No consumables in the catalog — add a new item')}</div>`; };
  draw(); $('#cq-q', m.el).oninput = () => { const q = $('#cq-q', m.el).value.trim().toLowerCase(); $$('tr[data-q]', m.el).forEach(tr => tr.style.display = !q || tr.dataset.q.includes(q) ? '' : 'none'); };
  $('#cq-all', m.el).onchange = e => $$('tr[data-q]', m.el).filter(tr => tr.style.display !== 'none').forEach(tr => { $('[data-c]', tr).checked = e.target.checked; });
  $('#cq-c', m.el).onchange = e => { $('#cq-pw', m.el).style.display = e.target.value === 'project' ? '' : 'none'; $('#cq-mw', m.el).style.display = e.target.value === 'machine' ? '' : 'none'; };
  $('#cq-new', m.el).onclick = async () => {
    const f = modal({ title: '➕ ' + L('صنف مستهلك جديد', 'New consumable item'), body: `<div class="form-grid"><div class="field span2"><label>${L('اسم الصنف', 'Item name')} *</label><input id="ni-n"><div id="ni-sim" class="muted"></div></div>
      <div class="field"><label>${L('الوحدة', 'Unit')} *</label><input id="ni-u" list="ni-ul" value="PCS"><datalist id="ni-ul">${['PCS', 'BOX', 'ROLL', 'KG', 'L', 'CYL', 'PKT', 'PAIR', 'M'].map(u => `<option value="${u}">`).join('')}</datalist></div>
      <div class="field"><label>${L('مواصفة (اختياري)', 'Spec (optional)')}</label><input id="ni-s"></div></div>`, foot: `<button class="btn green" id="ni-ok">✔ ${L('سجّل الصنف', 'Save the item')}</button>` });
    const norm = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    $('#ni-n', f.el).oninput = e => { const t = norm(e.target.value); if (t.length < 3) { $('#ni-sim', f.el).innerHTML = ''; return; }
      const sim = list.filter(i => { const a = norm(i.name + ' ' + (i.name_ar || '')); return t.split(' ').filter(w => w.length > 1).every(w => a.includes(w)) || a.includes(t); }).slice(0, 5);
      $('#ni-sim', f.el).innerHTML = sim.length ? `⚠ ${L('فيه أصناف شبهه', 'Similar items exist')}: ${sim.map(i => `<span class="link" data-pick="${i.id}">${esc(i.name)}</span>`).join('، ')}` : '';
      $$('[data-pick]', f.el).forEach(a => a.onclick = () => { const k = list.findIndex(i => i.id === Number(a.dataset.pick)); f.close(); const cb = $(`[data-c="${k}"]`, m.el); if (cb) { cb.checked = true; cb.closest('tr').style.display = ''; cb.scrollIntoView({ block: 'center' }); } }); };
    $('#ni-ok', f.el).onclick = async () => { const name = $('#ni-n', f.el).value.trim(), unit = $('#ni-u', f.el).value.trim(); if (!name || !unit) return toast(L('الاسم والوحدة مطلوبين', 'Name and unit are required'), true);
      const { data: it, error } = await S.sb.from('items').insert({ name, unit, category: 'consumable', note: $('#ni-s', f.el).value.trim() || null, active: true, created_by_name: myName() }).select().single(); if (error) return fail(error);
      ITEMS = null; list.unshift(it); f.close(); draw(); const cb = $('[data-c="0"]', m.el); if (cb) cb.checked = true; toast('✔ ' + (it.code || it.name)); };
  };
  $('#cq-ok', m.el).onclick = async () => { const c = $('#cq-c', m.el).value, p = c === 'project' ? $('#cq-p', m.el).value : GENERAL_PNO, mc = c === 'machine' ? Number($('#cq-m', m.el).value) || null : null;
    const sel = $$('[data-c]:checked', m.el).map(x => Number(x.dataset.c)).map(k => ({ i: list[k], q: Number($(`[data-qq="${k}"]`, m.el).value) })).filter(x => x.q > 0);
    if (!p) return toast(L('اختار المشروع', 'Choose the project'), true); if (c === 'machine' && !mc) return toast(L('اختار الماكينة', 'Choose the machine'), true); if (!sel.length) return toast(L('علّم الأصناف والكميات', 'Pick items and quantities'), true);
    try { const mr_no = await seqNo('mat_requests', 'MQ');
      const { data: r, error } = await S.sb.from('mat_requests').insert({ mr_no, project_no: p, kind: 'cons', charge_to: c, machine_id: mc, note: $('#cq-n', m.el).value.trim() || null, requested_by_name: myName() }).select().single(); if (error) throw error;
      const { error: e2 } = await S.sb.from('mat_req_lines').insert(sel.map(({ i, q }) => ({ req_id: r.id, src: 'item', code: i.code || null, descr: i.name, unit: i.unit || null, qty: q, by_name: myName() }))); if (e2) throw e2;
      await notify(['storekeeper'], `📦 ${mr_no}: ${L('طلب صرف مستهلكات', 'consumables request')} (${sel.length}) — ${c === 'general' ? L('المصنع عام', 'factory') : c === 'machine' ? L('ماكينة', 'machine') : p}`, { project_no: p, kind: 'matreq_s', ref: r.id });
      m.close(); toast(L('اتبعت للمخزن ✔', 'Sent to the store ✔')); refreshInbox(); pageMatReqs('fab'); } catch (e) { fail(e); } };
}
// "طلب صرف مستهلكات" next to "طلب صرف مواد", and the kind shown in the list
{ const base = pageMatReqs; pageMatReqs = async function (side) { await base(side);
    const h = $('#page .page-head'); if (side === 'fab' && isFab() && h && !$('#cq-btn')) { h.insertAdjacentHTML('beforeend', `<button class="btn" id="cq-btn">📦 ${L('طلب صرف مستهلكات', 'Consumables request')}</button>`); $('#cq-btn').onclick = () => newConsReq(); } }; }
// select-all in the material request form (N26)
{ const base = newMatReq; newMatReq = async function () { await base();
    const md = $$('.modal-bg').pop(); if (!md) return; const box = $('#nq-l', md);
    new MutationObserver(() => { const th = box.querySelector('thead th'); if (th && !th.querySelector('input')) { th.innerHTML = `<input type="checkbox" title="${L('تحديد الكل', 'Select all')}">`;
        th.firstChild.onchange = e => $$('tr[data-q]', box).filter(tr => tr.style.display !== 'none').forEach(tr => { const c = $('[data-c]', tr); if (c) c.checked = e.target.checked; }); } }).observe(box, { childList: true, subtree: true }); }; }

// ---------- N32 QC inspection of a factory receipt ----------
async function grnQc(d) {
  if (!d || d.status !== 'wait_qc') return; const D = d.data || {}; await qcTeamLoad();
  const m = modal({ wide: true, title: `🔍 ${d.doc_no} — ${D.po_no} — ${L('فحص استلام', 'Receipt inspection')}`, body: `<p>${esc(D.supplier || '')} — <span class="ltr">${esc(d.project_no || '')}</span> ${esc(pname(d.project_no) || '')} — DN ${esc(D.dn || '')} — ${L('استلمه', 'Received by')} ${esc(d.s1_name || '')}</p>
      <div class="mq-bar">${D.dn_path ? `<button class="btn ghost sm" data-of="${esc(D.dn_path)}">📄 ${L('إشعار التسليم', 'Delivery note')}</button>${drvA(D.dn_path)}` : ''}${D.mtc_path ? `<button class="btn ghost sm" data-of="${esc(D.mtc_path)}">📜 MTC</button>${drvA(D.mtc_path)}` : `<span class="pill out">${L('مفيش شهادة مطحنة MTC', 'No MTC')}</span>`}
        <button class="btn ghost sm" id="gq-allok">✔ ${L('قبول الكل', 'Accept all')}</button></div>
      ${qcNameField('gq-by', L('مين من الجودة استلم (للكل)', 'Who in Quality received (all lines)'))}
      <table class="lines"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('اتسلم', 'Delivered')}</th><th>Heat No.</th><th style="width:100px">${L('مقبول', 'Accepted')}</th><th style="width:100px">${L('مرفوض', 'Rejected')}</th><th>QC Name</th><th>${L('ملاحظة', 'Note')}</th></tr></thead><tbody>
      ${(D.lines || []).map((l, i) => `<tr><td class="ltr">${esc(l.code || '')} ${esc(l.descr || '')}</td><td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td><td><input data-h="${i}" class="ltr" value="${esc(l.heat || '')}" style="width:110px"></td>
        <td><input data-a="${i}" type="number" step="0.01" value="${l.qty}"></td><td><input data-r="${i}" type="number" step="0.01" value="0"></td><td><select data-by="${i}">${qcNameOpts()}</select></td><td><input data-n="${i}"></td></tr>`).join('')}</tbody></table>
      <div class="field"><label>📷 ${L('صور (اختياري)', 'Photos (optional)')}</label><input type="file" id="gq-ph" multiple accept="image/*"></div>
      <div class="field"><label>${L('تقرير عدم مطابقة / سبب الرفض (مطلوب لو فيه مرفوض)', 'NCR / reject reason (required when something is rejected)')}</label><textarea id="gq-ncr" rows="2"></textarea></div>`,
    foot: `<button class="btn green" id="gq-ok">✔ ${L('اعتمد ووقّع — يدخل المخزن', 'Approve and sign — into the stock')}</button>` });
  $$('[data-of]', m.el).forEach(b => b.onclick = () => sdOpenPath(b.dataset.of));
  qcNameBind(m.el); $('#gq-by', m.el).addEventListener('change', e => { if (e.target.value !== '+') $$('[data-by]', m.el).forEach(x => { x.value = e.target.value; }); });
  $$('[data-a]', m.el).forEach(x => x.oninput = () => { const i = x.dataset.a, q = nz(D.lines[i].qty); $(`[data-r="${i}"]`, m.el).value = Math.max(0, Math.round((q - nz(x.value)) * 1000) / 1000); });
  $('#gq-allok', m.el).onclick = () => (D.lines || []).forEach((l, i) => { $(`[data-a="${i}"]`, m.el).value = l.qty; $(`[data-r="${i}"]`, m.el).value = 0; });
  $('#gq-ok', m.el).onclick = async () => {
    const res = (D.lines || []).map((l, i) => ({ ...l, acc: nz($(`[data-a="${i}"]`, m.el).value), rej: nz($(`[data-r="${i}"]`, m.el).value), heat: $(`[data-h="${i}"]`, m.el).value.trim() || null, note: $(`[data-n="${i}"]`, m.el).value.trim() || null, qc_by: $(`[data-by="${i}"]`, m.el).value || null }));
    if (qcTeam().length && res.some(x => !x.qc_by || x.qc_by === '+')) return toast(L('اختار مين من الجودة استلم كل بند', 'Choose who in Quality received each line'), true);
    if (res.some(x => x.acc < 0 || x.rej < 0 || x.acc + x.rej > nz(x.qty) + 1e-9)) return toast(L('المقبول + المرفوض أكبر من اللي اتسلم', 'Accepted + rejected is more than delivered'), true);
    const ncr = $('#gq-ncr', m.el).value.trim(); if (res.some(x => x.rej > 0) && !ncr) return toast(L('اكتب سبب الرفض / تقرير عدم المطابقة', 'Write the reject reason / NCR'), true);
    const sign = await mySign(); if (!sign) return; $('#gq-ok', m.el).disabled = true;
    try {
      const { data: cur } = await S.sb.from('store_docs').select('status').eq('id', d.id).single(); if (cur?.status !== 'wait_qc') throw new Error(L('المستند اتفحص قبل كده', 'Already inspected'));
      const photos = []; for (const f of $('#gq-ph', m.el).files) photos.push(await putFile(d.project_no || 'PO', 'qa', `${d.doc_no}_${f.name}`, f));
      const { data: p } = await S.sb.from('v_pos').select('*').eq('id', d.ref_id).maybeSingle(); if (!p) throw new Error('PO');
      const pls = await fetchAll(() => S.sb.from('po_lines').select('*').eq('po_id', p.id));
      const acc = res.filter(x => x.acc > 0);
      if (acc.length) {
        const moves = acc.map(x => { const mv = (D.moves || []).find(v => v.po_line_id === x.line_id) || {}; return { ...mv, qty_in: x.acc, heat_no: x.heat || mv.heat_no || null, note: `${d.doc_no} — QC ✔` }; });
        const full = pls.every(l => nz(l.received) + nz(acc.find(x => x.line_id === l.id)?.acc) >= nz(l.qty) - 1e-9);
        const patch = { ...(D.patch || {}), ...(full ? { received_at: new Date().toISOString(), received_by_name: d.s1_name || null } : {}) }; if (!full) { delete patch.received_at; delete patch.received_by_name; }
        const receipt = { ...(D.receipt || {}), full, lines: acc.map(x => ({ id: x.line_id, code: x.code, descr: x.descr, qty: x.acc, unit: x.unit, heat: x.heat })) };
        const { error } = await S.sb.rpc('store_receive', { p_po_id: p.id, p_moves: moves, p_po_patch: patch, p_receipt: receipt }); if (error) throw error;
        const { data: pr } = p.pr_id ? await S.sb.from('purchase_requests').select('*').eq('id', p.pr_id).maybeSingle() : { data: null };
        await poRecvExtras(p, pr, acc.map(x => ({ l: pls.find(l => l.id === x.line_id) || {}, q: x.acc, heat: x.heat })), false);
      }
      const rejd = res.filter(x => x.rej > 0), allRej = !acc.length;
      const done = { status: allRej ? 'rejected' : 'done', s2_by: S.user.id, s2_name: myName(), s2_at: new Date().toISOString(), s2_role: 'qc', data: { ...D, lines: res, ncr: ncr || null, qc_photos: photos } };
      const { error: e2 } = await S.sb.from('store_docs').update(done).eq('id', d.id); if (e2) throw e2;
      if (rejd.length) await notify(['procurement', 'dept:procurement', 'accountant'], `✖ ${d.doc_no} — ${p.po_no} (${D.supplier || ''}): ${L('الجودة رفضت', 'QC rejected')} ${rejd.map(x => `${x.code || x.descr} × ${fmt(x.rej)}`).slice(0, 6).join('، ')} — ${ncr} — ${L('رجّعه للمورد / الفاتورة على المقبول بس', 'return to the supplier / invoice on the accepted qty only')}`, { project_no: d.project_no, kind: 'po', ref: p.id });
      await notify(['storekeeper'], `${allRej ? '✖' : '✔'} ${d.doc_no}: ${allRej ? L('الجودة رفضت الاستلام', 'QC rejected the delivery') : L('الجودة اعتمدت — دخل المخزن', 'QC approved — in stock')}`, { project_no: d.project_no, kind: 'store' });
      await logEvent({ pcode: d.project_no }, 'note', `🔍 ${d.doc_no} ${p.po_no}: QC — ${L('مقبول', 'accepted')} ${acc.length} / ${L('مرفوض', 'rejected')} ${rejd.length} (${myName()})`);
      storeDocArchive({ ...d, ...done }); m.close(); toast(L('اتعتمد ✔', 'Approved ✔')); refreshInbox(); storeDocOpen(d.id);
    } catch (e) { fail(e); $('#gq-ok', m.el).disabled = false; }
  };
}
PAGES.qc_grn = { t: 'استلامات مستنية فحص QC', ico: '📥', g: 'qa', r: async () => {
  const ds = await fetchAll(() => S.sb.from('store_docs').select('*').eq('kind', 'grn').order('id', { ascending: false })).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>📥 ${L('استلامات المخزن — فحص QC', 'Store receipts — QC inspection')}</h1></div><p class="muted">${L('أي خامة بتوصل المصنع على أمر شراء مش بتدخل الرصيد غير بعد فحص الجودة وتوقيعها.', 'Material delivered to the factory on a PO enters the stock only after QC inspects and signs.')}</p><div id="qg-g"></div>`;
  if (qaCan() && !posIs('viewer')) { $('#page .page-head').insertAdjacentHTML('beforeend', `<div class="grow"></div><button class="btn ghost" id="qg-t">👷 ${L('أسماء فريق الجودة', 'Quality team names')}</button>`); $('#qg-t').onclick = qcTeamEdit; }
  grid($('#qg-g'), { rows: ds, footer: false, onRow: d => d.status === 'wait_qc' && canQC() ? grnQc(d) : storeDocOpen(d), cols: [{ key: 'doc_no', label: L('الرقم', 'No.'), f: d => `<b class="ltr">${esc(d.doc_no)}</b>` },
    { key: 'po', label: 'PO', v: d => d.data?.po_no || '' }, { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'sup', label: L('المورد', 'Supplier'), v: d => d.data?.supplier || '' }, { key: 'by', label: L('استلمها من الجودة', 'Received by (QC)'), v: d => [...new Set((d.data?.lines || []).map(l => l.qc_by).filter(Boolean))].join('، ') },
    { key: 'status', label: L('الحالة', 'Status'), f: d => `<span class="pill ${SD_ST[d.status]?.[1]}">${esc(SD_ST[d.status]?.[0] || d.status)}</span>` }, { key: 'created_at', label: L('التاريخ', 'Date'), f: d => `<span class="num">${esc(String(d.created_at).slice(0, 10))}</span>` }] }); } };
if (typeof NOTICE_GO !== 'undefined') NOTICE_GO.grnqc = 'qc_grn'; if (typeof NOTICE_MOD !== 'undefined') NOTICE_MOD.grnqc = 'qa';

// ---------- "مستندات المخازن": every store document ----------
PAGES.store_docs = { t: 'مستندات المخازن', ico: '🗂', g: 'store', r: async () => {
  const [sd, dns, rc] = await Promise.all([fetchAll(() => S.sb.from('store_docs').select('*').order('id', { ascending: false })).catch(() => []),
    fetchAll(() => S.sb.from('delivery_notes').select('*').order('id', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('po_receipts').select('*').order('id', { ascending: false })).catch(() => [])]);
  const rows = sd.map(d => ({ t: d.kind, no: d.doc_no, pno: d.project_no, at: d.created_at, st: SD_ST[d.status]?.[0] || d.status, cls: SD_ST[d.status]?.[1], ref: d.data?.po_no || d.data?.mr_no || '', go: () => storeDocOpen(d) }))
    .concat(dns.map(d => ({ t: 'dn', no: d.dn_no, pno: d.project_no, at: d.issued_at || d.created_at, st: d.status === 'received' ? L('اتستلم في الموقع', 'Received at site') : L('في الطريق', 'In transit'), cls: d.status === 'received' ? 'in' : 'ret', ref: d.truck_no || '', go: () => printDN(d) })))
    .concat(rc.filter(x => !sd.some(d => d.kind === 'grn' && d.data?.dn && d.data.dn === x.dn_no)).map(x => ({ t: 'rcv', no: x.dn_no || '#' + x.id, pno: x.project_no || '', at: x.rcv_date || x.created_at, st: L('استلام قديم', 'Older receipt'), cls: 'gray', ref: x.po_no || '', go: () => sdOpenPath(x.dn_path) })));
  const T = { miv: L('صرف (MIV)', 'Issue (MIV)'), grn: L('استلام (GRN)', 'Receipt (GRN)'), ret: L('مرتجع', 'Return'), sdn: L('دليفري من المخزن للموقع (SDN)', 'Store delivery to site (SDN)'), dn: L('ديليفري نوت (للموقع)', 'Delivery note (to site)'), rcv: L('استلام من مورد (قبل 2.26)', 'Supplier delivery (before 2.26)') };
  $('#page').innerHTML = `<div class="page-head"><h1>🗂 ${L('مستندات المخازن', 'Store documents')}</h1></div>
    <div class="filters"><div><select id="sdc-t"><option value="">${L('كل الأنواع', 'All types')}</option>${Object.entries(T).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div><input id="sdc-p" placeholder="${L('المشروع', 'Project')}"></div><div><input type="date" id="sdc-f"></div><div><input type="date" id="sdc-to"></div><div><input type="search" id="sdc-q" placeholder="${L('بحث بالرقم', 'Search no.')}"></div></div><div id="sdc-g"></div>`;
  const draw = () => { const t = $('#sdc-t').value, p = $('#sdc-p').value.trim().toLowerCase(), f = $('#sdc-f').value, to = $('#sdc-to').value, q = $('#sdc-q').value.trim().toLowerCase();
    const rs = rows.filter(r => (!t || r.t === t) && (!p || String(r.pno || '').toLowerCase().includes(p)) && (!f || String(r.at).slice(0, 10) >= f) && (!to || String(r.at).slice(0, 10) <= to) && (!q || [r.no, r.ref].join(' ').toLowerCase().includes(q)));
    grid($('#sdc-g'), { rows: rs, footer: false, pageSize: 50, onRow: r => r.go?.(), cols: [{ key: 't', label: L('النوع', 'Type'), f: r => esc(T[r.t] || r.t) }, { key: 'no', label: L('الرقم', 'No.'), f: r => `<b class="ltr">${esc(r.no || '')}</b>` },
      { key: 'pno', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.pno || '')}</span> ${esc(pname(r.pno) || '')}` }, { key: 'ref', label: L('المرجع', 'Ref') },
      { key: 'st', label: L('الحالة', 'Status'), f: r => `<span class="pill ${r.cls || 'gray'}">${esc(r.st || '')}</span>` }, { key: 'at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.at || '').slice(0, 10))}</span>` }] }); };
  ['sdc-t', 'sdc-p', 'sdc-f', 'sdc-to', 'sdc-q'].forEach(k => $('#' + k).addEventListener('input', draw)); draw(); } };
