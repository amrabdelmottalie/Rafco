/* RAFCO ERP 2.10 — round 11: shortage alerts to the right people, every notice on the module dashboard, sub-contract PO fixes,
   variations (Revision 01 / 02 … of the same project), chat addressed to people (@mention) with a pop-up, RAFCO Mail 2 (fast cache,
   resizable panes, rich editor, signature with pictures, save attachments to a project, templates). */
'use strict';

// ======================================================================
//  N0. notices: each one belongs to the module of the person it is for (store → Store, procurement → Procurement, PM → PM …),
//      every open notice shows on top of that module (dashboard) — clicking opens the exact request
// ======================================================================
const ROLE_MOD = { hr: 'hr', accountant: 'acc', procurement: 'proc', storekeeper: 'store', installation: 'inst', fabrication: 'fab', pm: 'pm', sales: 'sales', engineering: 'eng', fleet: 'fleet', maintenance: 'mnt', qa: 'qa' };
const DEPT_MOD = { design: 'eng', detailing: 'eng', qa: 'qa', fleet: 'fleet', maintenance: 'mnt', procurement: 'proc', store: 'store', installation: 'inst', fabrication: 'fab', accounts: 'acc', hr: 'hr', sales: 'sales', pm: 'pm' };
function noticeMod(n) {
  const t = String(n.target || '');
  if (t.startsWith('dept:') && DEPT_MOD[t.slice(5)]) return DEPT_MOD[t.slice(5)];
  if (ROLE_MOD[t]) return ROLE_MOD[t];
  return NOTICE_MOD[n.kind] || 'pm';
}
{ const base = inboxCounts; inboxCounts = async function () { const out = await base();
    try { const ids = out.items.filter(i => i[3] === 'notice').map(i => i[4]);
      if (ids.length) { const ns = await fetchAll(() => S.sb.from('notices').select('id,target,kind').in('id', ids)); const by = Object.fromEntries(ns.map(n => [n.id, n]));
        out.items.forEach(i => { if (i[3] === 'notice' && by[i[4]]) i[0] = noticeMod(by[i[4]]); });
        for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length; } } catch (e) { console.warn(e); }
    return out; }; }
// what a notice opens: the request itself when we know it
const NOTICE_OPEN = {
  sitereq: async n => { const { data } = await S.sb.from('site_requests').select('*').eq('id', Number(n.ref)).maybeSingle(); if (data) { await go(SR_PAGE()); return openSiteReq(data); } },
  subcon: async n => { if (!n.ref) return go('subcon'); const { data } = await S.sb.from('subcon_requests').select('*').eq('id', Number(n.ref)).maybeSingle(); if (data) { if (PAGES.subcon && (can.proc?.() || isCEO())) await go('subcon'); return openSubcon(data); } },
  variation: async n => openProject(n.project_no, 'var'),
  chat_m: async n => chatJump(n.ref),
};
{ const base = openByCode; openByCode = async function (it) { const [, , , kind, x] = it;
    if (kind === 'notice') { const { data: n } = await S.sb.from('notices').select('*').eq('id', x).maybeSingle();
      if (n && NOTICE_OPEN[n.kind] && (n.ref || n.project_no)) { await S.sb.from('notices').update({ done: true, done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', x); refreshInbox(); try { await NOTICE_OPEN[n.kind](n); return; } catch (e) { console.warn(e); } } }
    return base(it); }; }
// every open notice of this module on top of the module page (so nothing waits unseen)
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  const ns = await q(() => fetchAll(() => S.sb.from('notices').select('*').eq('done', false).in('target', myTargets()).order('id', { ascending: false }).limit(200)));
  const mine = ns.filter(n => noticeMod(n) === g && !['chat_m', 'sitereq', 'variation'].includes(n.kind)); if (!mine.length) return;
  mine.slice(0, 8).forEach(n => out.push({ txt: `🔔 ${n.project_no ? `<b class="ltr">${esc(n.project_no)}</b> — ` : ''}${esc(n.msg)} <span class="muted">${esc(n.created_by_name || '')} · ${esc(dtShort(n.created_at))}</span>`, btn: L('افتح', 'Open'), fn: () => openByCode([g, n.project_no || '—', n.msg, 'notice', n.id]) }));
  if (mine.length > 8) out.push({ txt: `+ ${mine.length - 8} ${L('تنبيه تاني', 'more notices')}`, btn: L('صندوق الوارد', 'Inbox'), cls: 'warn', fn: () => go('inbox') });
});

// ======================================================================
//  N3. site shortage alerts — only alerts (never a PR / PO): purchase items → procurement + PM; store items (fabricated, bolts) → store + PM.
//      Answered by sending the material; the site can repeat the alert (counted and logged)
// ======================================================================
const SR_CAT = { sheeting: L('شيتنج (صاج)', 'Sheeting'), sandwich: L('ساندويتش بانل', 'Sandwich panel'), other: L('صنف تاني من المشتريات', 'Other purchased item') };
Object.assign(SR_ST, { sent: [L('اتبعت للموقع', 'Sent to site'), 'in'], store: [L('عند المخزن', 'With the store'), 'ret'], short: [L('مش متوفر في المخزن — مدير المشروع يتابع', 'Not in store — PM follows up'), 'out'] });
const srPurchase = r => r.kind === 'purchase' || r.kind === 'sheeting';
const srTargets = r => srPurchase(r) ? ['procurement', 'dept:procurement', 'pm'] : ['storekeeper', 'pm'];
const srOpen = r => !['closed', 'cancelled'].includes(r.status);
const isProcU = () => isCEO() || ME().role === 'procurement' || (typeof isHead === 'function' && isHead('procurement'));
const isInstU = () => isCEO() || ME().role === 'installation' || (typeof isHead === 'function' && isHead('installation'));
const SR_PAGE = () => { const r = ME().role; return r === 'storekeeper' ? 'store_sitereq' : r === 'procurement' ? 'proc_sitereq' : r === 'installation' ? 'inst_sitereq' : r === 'pm' ? 'pm_sitereq' : (PAGES[S.page]?.g === 'inst' ? 'inst_sitereq' : 'pm_sitereq'); };
const srWhat = r => srPurchase(r) ? `⚠ ${L('مشتريات ناقصة', 'Purchase shortage')} — ${esc(SR_CAT[r.cat || (r.kind === 'sheeting' ? 'sheeting' : 'other')] || '')}` : `📦 ${L('ناقص من المخزن', 'Store shortage')}`;
pageSiteReqs = async function (side) {
  side = side || 'inst';
  let rs = await fetchAll(() => S.sb.from('site_requests').select('*').order('id', { ascending: false })).catch(() => []);
  if (side === 'store') rs = rs.filter(r => !srPurchase(r)); if (side === 'proc') rs = rs.filter(srPurchase);
  const inst = side === 'inst' && isInstU();
  $('#page').innerHTML = `<div class="page-head"><h1>🏗 ${L('تنبيهات نقص المواقع', 'Site shortage alerts')}</h1><div class="grow"></div>
      ${inst ? `<button class="btn red" id="sr-pa">⚠ ${L('مشتريات ناقصة (شيتنج / ساندويتش بانل / …)', 'Purchase items missing (sheeting / sandwich panel / …)')}</button><button class="btn green" id="sr-rm">📦 ${L('ناقص من المخزن (فابريكيتد / بولتس)', 'Missing from the store (fabricated / bolts)')}</button>` : ''}</div>
    <p class="muted">${L('ده تنبيه بس — مش طلب شراء ولا أمر شراء. الرد عليه إن المادة تتبعت للموقع. لو اتأخر، التركيبات تبعت تنبيه تاني وبيتعد.', 'An alert only — never a PR or a PO. It is answered by sending the material. If it is late, installation sends it again (counted).')}</p>
    <div class="filters"><div><label>${L('الحالة', 'Status')}</label><select id="sr-f"><option value="open">${L('المفتوحة', 'Open')}</option><option value="">${L('الكل', 'All')}</option></select></div></div><div id="sr-g"></div>`;
  const draw = () => { const f = $('#sr-f').value; grid($('#sr-g'), { rows: rs.filter(r => !f || srOpen(r)), footer: false, onRow: r => openSiteReq(r), cols: [{ key: 'sr_no', label: L('الرقم', 'No.'), f: r => `<b class="ltr">${esc(r.sr_no || '#' + r.id)}</b>` },
    { key: 'kind', label: L('النوع', 'Kind'), f: r => srWhat(r) }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span> ${esc(pname(r.project_no))}` },
    { key: 'alert_count', label: L('عدد التنبيهات', 'Alerts'), num: true, f: r => `<b class="num ${nz(r.alert_count) > 1 ? 'neg' : ''}">${nz(r.alert_count) || 1}</b>` },
    { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${SR_ST[r.status]?.[1]}">${esc(SR_ST[r.status]?.[0] || r.status)}</span>` },
    { key: 'requested_by_name', label: L('طلبه', 'By') }, { key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 10))}</span>` }] }); };
  $('#sr-f').onchange = draw; draw();
  $('#sr-pa')?.addEventListener('click', () => newPurchaseAlert()); $('#sr-rm')?.addEventListener('click', () => newRemainder());
};
async function newPurchaseAlert() {
  const m = modal({ wide: true, title: '⚠ ' + L('مشتريات ناقصة في الموقع', 'Purchase items missing at site'), body: `<div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')} *</label>${projSel('pa-p')}</div>
      <div class="field span2"><label>${L('الصنف', 'Item')} *</label><div class="chks">${Object.entries(SR_CAT).map(([k, t], i) => `<label class="chk"><input type="radio" name="pa-c" value="${k}" ${i ? '' : 'checked'}> ${esc(t)}</label>`).join('')}</div></div></div>
    <table class="lines"><thead><tr><th>${L('الوصف (اختياري)', 'Description (optional)')}</th><th style="width:110px">${L('الكمية', 'Qty')}</th><th style="width:90px">${L('الوحدة', 'Unit')}</th><th></th></tr></thead><tbody id="pa-b"></tbody></table>
    <button class="btn ghost sm" id="pa-add">+ ${L('بند', 'Line')}</button><div class="field"><label>${L('ملاحظة', 'Note')}</label><input id="pa-n"></div>`,
    foot: `<button class="btn red" id="pa-ok">⚠ ${L('ابعت التنبيه للمشتريات ومدير المشروع', 'Alert procurement and the PM')}</button>` });
  const rows = [{ descr: '', qty: '', unit: 'PCS' }];
  const draw = () => { $('#pa-b', m.el).innerHTML = rows.map((r, i) => `<tr><td><input data-r="${i}" data-k="descr" value="${esc(r.descr)}"></td><td><input data-r="${i}" data-k="qty" class="ltr" value="${esc(r.qty)}"></td><td><input data-r="${i}" data-k="unit" value="${esc(r.unit)}"></td><td><span class="del-line" data-x="${i}">✕</span></td></tr>`).join('');
    $$('[data-r]', m.el).forEach(x => x.oninput = () => { rows[Number(x.dataset.r)][x.dataset.k] = x.value; }); $$('[data-x]', m.el).forEach(x => x.onclick = () => { rows.splice(Number(x.dataset.x), 1); draw(); }); };
  draw(); $('#pa-add', m.el).onclick = () => { rows.push({ descr: '', qty: '', unit: 'PCS' }); draw(); };
  $('#pa-ok', m.el).onclick = async () => { const p = $('#pa-p', m.el).value, cat = $('[name="pa-c"]:checked', m.el).value; if (!p) return toast(L('اختار المشروع', 'Choose the project'), true);
    const ls = rows.filter(r => r.descr.trim()).map(r => ({ descr: r.descr.trim(), qty: Number(r.qty) || null, unit: r.unit || 'PCS' }));
    const { data: pr } = cat === 'sheeting' ? await S.sb.from('purchase_requests').select('id,pr_no').eq('project_no', p).eq('category', 'sheeting').neq('status', 'cancelled').order('id', { ascending: false }).limit(1).maybeSingle() : { data: null };
    try { const sr_no = await seqNo('site_requests', 'SR'); const note = $('#pa-n', m.el).value.trim() || null;
      const { data: r, error } = await S.sb.from('site_requests').insert({ sr_no, kind: 'purchase', cat, project_no: p, lines: ls, status: 'open', pr_id: pr?.id || null, note, requested_by_name: myName(), alert_log: [{ at: new Date().toISOString(), by: myName(), note }] }).select().single(); if (error) throw error;
      await notify(srTargets(r), `⚠ ${sr_no} ${p}: ${L('مشتريات ناقصة في الموقع', 'purchase items missing at site')} — ${SR_CAT[cat]}${ls.length ? ' (' + ls.map(l => l.descr).join('، ').slice(0, 80) + ')' : ''}`, { project_no: p, kind: 'sitereq', ref: r.id });
      await logEvent({ pcode: p }, 'note', `⚠ ${sr_no}: ${SR_CAT[cat]} — ${L('تنبيه نقص من الموقع', 'site shortage alert')} (${myName()})`);
      m.close(); toast(L('اتبعت ✔', 'Sent ✔')); refreshInbox(); pageSiteReqs('inst'); } catch (e) { fail(e); } };
}
// the store alert (round 10 form) also tells the PM, and starts the alert log
{ const base = newRemainder; newRemainder = async function () { await base(); const { foot } = lastModal(); const b = foot && $('#nr-ok', foot); if (!b) return; const on = b.onclick;
    b.onclick = async () => { const before = (await S.sb.from('site_requests').select('id').order('id', { ascending: false }).limit(1).maybeSingle()).data?.id || 0; await on();
      const { data: r } = await S.sb.from('site_requests').select('*').gt('id', before).eq('kind', 'remainder').order('id', { ascending: false }).limit(1).maybeSingle();
      if (r && !(r.alert_log || []).length) await S.sb.from('site_requests').update({ alert_log: [{ at: new Date().toISOString(), by: myName(), note: r.note || null }] }).eq('id', r.id); }; }; }
openSiteReq = async function (r) {
  const { data: fresh } = await S.sb.from('site_requests').select('*').eq('id', r.id).maybeSingle(); r = fresh || r;
  const inst = isInstU(), store = isStore(), proc = isProcU(), pur = srPurchase(r), open = srOpen(r);
  const log = (r.alert_log || []);
  const m = modal({ wide: true, title: `${pur ? '⚠' : '📦'} ${r.sr_no || ''} — ${r.project_no} ${pname(r.project_no)}`, body: `<p>${srWhat(r)} — <span class="pill ${SR_ST[r.status]?.[1]}">${esc(SR_ST[r.status]?.[0] || r.status)}</span> — ${L('طلبه', 'By')}: <b>${esc(r.requested_by_name || '')}</b> — ${esc(String(r.created_at).slice(0, 10))}
      — ${L('عدد التنبيهات', 'Alerts')}: <b class="num ${nz(r.alert_count) > 1 ? 'neg' : ''}">${nz(r.alert_count) || 1}</b></p>${r.note ? `<p class="muted">${esc(r.note)}</p>` : ''}
    ${(r.lines || []).length ? `<table class="grid"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('الكمية', 'Qty')}</th></tr></thead><tbody>${(r.lines || []).map(l => `<tr><td class="ltr">${esc(l.descr)}</td><td class="num">${l.qty == null ? '' : fmt(l.qty)} ${esc(l.unit || '')}</td></tr>`).join('')}</tbody></table>` : ''}
    ${r.sent_note || r.sent_at ? `<p>🚚 ${L('اتبعت', 'Sent')}: ${esc(r.sent_note || '')} <span class="muted">${esc(r.sent_by_name || '')} ${esc(String(r.sent_at || '').slice(0, 16).replace('T', ' '))}</span></p>` : ''}${r.store_note ? `<p class="muted">${L('المخزن', 'Store')}: ${esc(r.store_note)}</p>` : ''}
    ${log.length ? `<h3 class="sec">🔔 ${L('سجل التنبيهات', 'Alert log')}</h3><table class="grid"><thead><tr><th>#</th><th>${L('التاريخ', 'Date')}</th><th>${L('من', 'By')}</th><th>${L('ملاحظة', 'Note')}</th></tr></thead><tbody>${log.map((x, i) => `<tr><td>${i + 1}</td><td class="num">${esc(String(x.at).slice(0, 16).replace('T', ' '))}</td><td>${esc(x.by || '')}</td><td>${esc(x.note || '')}</td></tr>`).join('')}</tbody></table>` : ''}`,
    foot: `${inst && open && r.status !== 'sent' ? `<button class="btn red" id="sr-again">🔁 ${L('ابعت تنبيه تاني', 'Send the alert again')}</button>` : ''}
      ${open && r.status !== 'sent' && ((pur && proc) || (!pur && store)) ? `<button class="btn green" id="sr-sent">🚚 ${L('المادة اتبعت للموقع', 'Material sent to site')}</button>` : ''}
      ${open && !pur && store && r.status === 'store' ? `<button class="btn ghost" id="sr-no">✖ ${L('مش متوفر في المخزن', 'Not in the store')}</button>` : ''}
      ${inst && ['sent', 'available'].includes(r.status) ? `<button class="btn green" id="sr-rc">✔ ${L('استلمت في الموقع', 'Received at site')}</button>` : ''}
      ${(inst || isCEO()) && open ? `<button class="btn ghost" id="sr-x">${L('إلغاء التنبيه', 'Cancel the alert')}</button>` : ''}` });
  addChat?.('sitereq', r.id, `${r.sr_no || ''}`, r.project_no, srTargets(r).concat(['dept:installation']));
  const upd = async (patch, msg, to) => { const { error } = await S.sb.from('site_requests').update(patch).eq('id', r.id); if (error) return fail(error); if (msg) await notify(to, msg, { project_no: r.project_no, kind: 'sitereq', ref: r.id });
    await logEvent({ pcode: r.project_no }, 'note', `${r.sr_no}: ${msg || patch.status} (${myName()})`); m.close(); refreshInbox(); go(S.page); };
  $('#sr-again', m.el)?.addEventListener('click', async () => { const n = await prompt2(L('ملاحظة مع التنبيه (اختياري)', 'Note with the alert (optional)'), ''); if (n === null) return; const c = nz(r.alert_count || 1) + 1;
    upd({ alert_count: c, alert_log: log.concat([{ at: new Date().toISOString(), by: myName(), note: n || null }]) }, `🔁 ${r.sr_no} ${r.project_no}: ${L('تنبيه رقم', 'alert no.')} ${c} — ${pur ? L('المشتريات الناقصة لسه ماوصلتش الموقع', 'the missing purchase items still have not reached the site') : L('النواقص من المخزن لسه ماوصلتش', 'the store shortage still has not arrived')}${n ? ' — ' + n : ''}`, srTargets(r)); });
  $('#sr-sent', m.el)?.addEventListener('click', async () => { const n = await prompt2(L('اتبعت إزاي؟ (رقم الدليفري نوت / أمر الشراء / العربية …)', 'Sent how? (DN / PO no. / vehicle …)'), ''); if (n === null) return;
    upd({ status: 'sent', sent_note: n || null, sent_by_name: myName(), sent_at: new Date().toISOString() }, `🚚 ${r.sr_no} ${r.project_no}: ${L('المادة اتبعت للموقع', 'the material was sent to site')}${n ? ' — ' + n : ''}`, ['dept:installation', 'installation', 'pm']); });
  $('#sr-no', m.el)?.addEventListener('click', async () => { const n = await prompt2(L('ملاحظة (اختياري)', 'Note (optional)'), ''); if (n === null) return;
    upd({ status: 'short', store_note: n || null }, `⚠ ${r.sr_no} ${r.project_no}: ${L('المخزن: مش متوفر — مدير المشروع يتابع مع المكتب الفني', 'store: not available — the PM follows up with the technical office')}${n ? ' — ' + n : ''}`, ['pm', 'dept:installation', 'installation']); });
  $('#sr-rc', m.el)?.addEventListener('click', () => upd({ status: 'closed', closed_at: new Date().toISOString() }, `✔ ${r.sr_no} ${r.project_no}: ${L('الموقع استلم', 'received at site')}`, srTargets(r)));
  $('#sr-x', m.el)?.addEventListener('click', () => upd({ status: 'cancelled' }));
};
Object.assign(PAGES, { pm_sitereq: { t: 'تنبيهات نقص المواقع', ico: '🏗', r: () => pageSiteReqs('pm'), g: 'pm' } });
if (PAGES.inst_sitereq) PAGES.inst_sitereq.t = 'تنبيهات نقص المواقع'; if (PAGES.store_sitereq) PAGES.store_sitereq.t = 'تنبيهات نقص المواقع'; if (PAGES.proc_sitereq) PAGES.proc_sitereq.t = 'تنبيهات نقص المواقع';
Object.assign(EN, { 'تنبيهات نقص المواقع': 'Site shortage alerts' });
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (!['store', 'proc', 'pm'].includes(g)) return; if (g === 'store' && !isStore()) return; if (g === 'proc' && !isProcU()) return; if (g === 'pm' && !pmRole()) return;
  let rs = await q(() => fetchAll(() => S.sb.from('site_requests').select('*').not('status', 'in', '(closed,cancelled,sent)').order('id')));
  if (g === 'store') rs = rs.filter(r => !srPurchase(r) && ['store', 'short', 'open'].includes(r.status)); if (g === 'proc') rs = rs.filter(srPurchase);
  rs.forEach(r => out.push({ txt: `${srWhat(r)} — <b class="ltr">${esc(r.sr_no || '')}</b> ${esc(r.project_no)} ${esc(pname(r.project_no))}${nz(r.alert_count) > 1 ? ` — <b class="neg">🔁 ${L('تنبيه رقم', 'alert no.')} ${r.alert_count}</b>` : ''}`, btn: L('افتح', 'Open'), cls: nz(r.alert_count) > 1 ? 'warn' : '', fn: () => openSiteReq(r) }));
});

// ======================================================================
//  N8. sub-contractors: free-text lines are complete lines (the "Complete every line" bug), the PO opens right after the PR
//      (same PO editor: Terms & Conditions, discount, instalments, Draft → Released)
// ======================================================================
{ const base = prCalc; prCalc = function (cat, l, P = {}, sub) {
    const free = cat === 'subcontract' || (!['fasteners', 'plates', 'hot_rolled', 'sheeting'].includes(cat) && (PR_COLS[cat] || []).some(c => c[0] === 'item'));
    if (free) return { code: '', descr: [l.item, l.spec].filter(Boolean).join(' — '), unit_wt: null };
    return base(cat, l, P, sub); }; }
openSubcon = async function (r) {
  const fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('job_id', -3000000 - r.id)).catch(() => []);
  const m = modal({ wide: true, title: `👷 ${r.sc_no} — ${r.project_no} — ${r.title}`, body: `<p><span class="pill ${SC_ST[r.status]?.[1]}">${esc(SC_ST[r.status]?.[0] || r.status)}</span> ${L('طلبه', 'By')}: <b>${esc(r.requested_by_name || '')}</b></p><p>${esc(r.scope || '')}</p>
      <p class="muted">${L('المدة', 'Duration')}: ${esc(r.duration || '—')} — ${esc(r.location || '')} — ${L('يبدأ', 'Start')}: ${esc(r.start_date || '—')}</p><div id="scf"></div>`,
    foot: `<button class="btn ghost" id="sc-ch">💬 Chat</button>${(can.proc() || isProcU()) && r.status === 'requested' ? `<button class="btn green" id="sc-pr">🛒 ${L('اعمل أمر الشراء للمقاول', 'Make the sub-contract PO')}</button>` : ''}${r.po_id ? `<button class="btn ghost" id="sc-po">📄 PO</button>` : ''}` });
  if (fs.length) folderViewer($('#scf', m.el), fs.map(f => ({ ...f })), { title: L('ملفات الطلب', 'Request files'), zip: r.sc_no });
  $('#sc-ch', m.el).onclick = () => openChat({ type: 'subcon', id: r.id, title: `👷 ${r.sc_no} — ${r.title}`, pno: r.project_no });
  $('#sc-po', m.el)?.addEventListener('click', () => { m.close(); openPo(r.po_id); });
  $('#sc-pr', m.el)?.addEventListener('click', () => { m.close(); prForm({ category: 'subcontract', dept: 'pm', project_no: r.project_no, note: `${r.sc_no} — ${r.title}`, after: async pr => { if (!pr) return;
      await S.sb.from('subcon_requests').update({ status: 'pr', pr_id: pr.id }).eq('id', r.id);
      if (pr.status !== 'draft') try { const { pr: p2, lines } = await prLoad(pr.id); await prToPo(p2, lines); } catch (e) { fail(e); } } }, [{ item: r.title, spec: r.scope, unit: 'LS', qty: '1' }]); });
};

// ======================================================================
//  N6. chats: every message is addressed to somebody (@mention, account holders only); the person gets it open in front of him
// ======================================================================
async function chatPeople() { if (!S._cppl || Date.now() - (S._cpplAt || 0) > 300000) { const { data } = await S.sb.rpc('chat_people'); S._cppl = (data || []).filter(p => p.id !== S.user?.id); S._cpplAt = Date.now(); } return S._cppl; }
{ const base = openChat; openChat = async function (ctx) { await base(ctx); CHAT.ment = new Map(); const f = $('#cp-f'); if (!f) return;
    f.insertAdjacentHTML('afterbegin', `<div class="cp-to"><span class="muted">${L('إلى', 'To')}:</span> <span id="cp-chips"></span><span class="muted" id="cp-hint">${L('اكتب @ واختار الشخص — لازم', 'type @ and pick the person — required')}</span></div><div class="cp-dd" id="cp-dd" style="display:none"></div>`);
    $('#cp-in').placeholder = L('@الاسم … اكتب رسالتك', '@name … write your message');
    const ppl = await chatPeople(), dd = $('#cp-dd'), inp = $('#cp-in');
    const chips = () => { $('#cp-chips').innerHTML = [...CHAT.ment.values()].map(p => `<span class="pill in">@${esc(p.name)} <span class="x" data-cm="${p.id}">✕</span></span>`).join(' '); $('#cp-hint').style.display = CHAT.ment.size ? 'none' : '';
      $$('[data-cm]').forEach(x => x.onclick = () => { CHAT.ment.delete(x.dataset.cm); chips(); }); };
    const pick = p => { CHAT.ment.set(p.id, p); const v = inp.value, i = inp.selectionStart, s = v.slice(0, i).replace(/@([^\s@]*)$/, '@' + p.name.split(' ')[0] + ' '); inp.value = s + v.slice(i); dd.style.display = 'none'; chips(); inp.focus(); };
    inp.addEventListener('input', () => { const mt = /@([^\s@]*)$/.exec(inp.value.slice(0, inp.selectionStart)); if (!mt) { dd.style.display = 'none'; return; }
      const k = mt[1].toLowerCase(), hit = ppl.filter(p => !k || String(p.name).toLowerCase().includes(k) || String(ROLE_AR[p.role] || p.role).toLowerCase().includes(k)).slice(0, 8);
      dd.innerHTML = hit.map((p, i) => `<a data-pi="${i}"><b>${esc(p.name)}</b> <span class="muted">${esc(ROLE_AR[p.role] || p.role || '')}${p.dept ? ' — ' + esc(DEPTS[p.dept] || p.dept) : ''}</span></a>`).join('') || `<div class="muted">${L('مفيش حد بالاسم ده عنده حساب', 'Nobody with an account by that name')}</div>`;
      dd.style.display = ''; $$('[data-pi]', dd).forEach(a => a.onmousedown = e => { e.preventDefault(); pick(hit[Number(a.dataset.pi)]); }); });
    inp.addEventListener('blur', () => setTimeout(() => { dd.style.display = 'none'; }, 150));
    // a reply: the last person who wrote to me is suggested
    try { const { data: lm } = await S.sb.from('chat_messages').select('by,by_name').eq('thread_id', CHAT.t.id).eq('sys', false).neq('by', S.user.id).order('id', { ascending: false }).limit(1).maybeSingle();
      const p = lm && ppl.find(x => x.id === lm.by); if (p) { CHAT.ment.set(p.id, p); chips(); } } catch (e) { /* */ }
  }; }
chatSend = async function () {
  const t = CHAT.t; if (!t || t.locked) return;
  const body = $('#cp-in').value.trim(), fl = [...$('#cp-file').files]; if (!body && !fl.length) return;
  const to = [...(CHAT.ment || new Map()).values()]; if (!to.length) { toast(L('الرسالة لازم تكون موجهة لشخص — اكتب @ واختار اسمه', 'A message must be addressed to someone — type @ and pick a name'), true); $('#cp-in').focus(); return; }
  const b = $('#cp-send'); b.disabled = true;
  try {
    let files = null; if (fl.length) { const ps = await attachFiles(t.project_no || 'CHAT', 'chat', fl, { kind: 'chat' }); files = ps.map((p, i) => ({ path: p, name: fl[i].name })); }
    const { data: msg, error } = await S.sb.from('chat_messages').insert({ thread_id: t.id, body: body || null, files, by: S.user.id, by_name: myName(), mentions: to.map(p => p.id) }).select().single(); if (error) throw error;
    $('#cp-in').value = ''; $('#cp-file').value = ''; $('#cp-fn').textContent = '';
    await notify(to.map(p => 'user:' + p.id), `💬 ${myName()} → ${t.title || ''}: ${(body || '📎').slice(0, 140)}`, { project_no: t.project_no, kind: 'chat_m', ref: `${t.ref_type}|${t.ref_id}|${t.id}|${msg.id}` });
    await chatLoad(true);
  } catch (e) { fail(e); }
  b.disabled = false;
};
// open what a chat belongs to, then the chat itself
const CHAT_OPENERS = {
  po: id => openPo(Number(id)), subcon: async id => { const { data } = await S.sb.from('subcon_requests').select('*').eq('id', Number(id)).maybeSingle(); if (data) openSubcon(data); },
  sitereq: async id => { const { data } = await S.sb.from('site_requests').select('*').eq('id', Number(id)).maybeSingle(); if (data) openSiteReq(data); },
  missing: id => typeof openMissing === 'function' && openMissing(Number(id)), dues: id => typeof openDues === 'function' && openDues(Number(id)), machine: id => typeof machinePage === 'function' && machinePage(Number(id)) };
async function chatJump(ref) {
  const [type, id, tid] = String(ref || '').split('|'); const { data: t } = tid ? await S.sb.from('chat_threads').select('*').eq('id', Number(tid)).maybeSingle() : { data: null };
  try { if (CHAT_OPENERS[type]) await CHAT_OPENERS[type](id); else if (t?.project_no && S.projects.some(p => p.project_no === t.project_no)) await openProject(t.project_no); } catch (e) { console.warn(e); }
  openChat({ type, id, title: t?.title || '', pno: t?.project_no || null });
}
const POPQ = { shown: new Set(), busy: false };
async function mentionPopups() {
  if (!S.user?.id || POPQ.busy || $('.mpop-bg')) return;
  const { data } = await S.sb.from('notices').select('*').eq('target', 'user:' + S.user.id).eq('kind', 'chat_m').eq('done', false).order('id').limit(20);
  const ns = (data || []).filter(n => !POPQ.shown.has(n.id)); if (!ns.length) return;
  POPQ.busy = true; const n = ns[0]; POPQ.shown.add(n.id);
  const [type, id, tid, mid] = String(n.ref || '').split('|');
  const [{ data: t }, { data: msg }] = await Promise.all([S.sb.from('chat_threads').select('*').eq('id', Number(tid)).maybeSingle(), S.sb.from('chat_messages').select('*').eq('id', Number(mid)).maybeSingle()]);
  const bg = document.createElement('div'); bg.className = 'mpop-bg'; document.body.appendChild(bg);
  bg.innerHTML = `<div class="mpop"><div class="mp-h">💬 ${L('رسالة ليك', 'A message for you')} — <b>${esc(msg?.by_name || n.created_by_name || '')}</b><span class="muted"> · ${esc(dtShort(n.created_at))}</span>${ns.length > 1 ? `<span class="pill out">+${ns.length - 1}</span>` : ''}</div>
    <div class="mp-ctx">🔗 ${esc(t?.title || type)}${t?.project_no ? ` — <b class="ltr">${esc(t.project_no)}</b> ${esc(pname(t.project_no))}` : ''}</div>
    <div class="mp-b">${esc(msg?.body || n.msg)}${(msg?.files || []).length ? `<div>${msg.files.map(f => `📎 ${esc(f.name)}`).join(' ')}</div>` : ''}</div>
    <div class="mp-f"><button class="btn ghost" id="mp-ok">✔ ${L('تمام، اتقرت', 'OK, read')}</button><button class="btn green" id="mp-go">↗ ${L('افتح الموضوع ورد', 'Open & reply')}</button></div></div>`;
  const done = async () => { await S.sb.from('notices').update({ done: true, done_by_name: myName(), done_at: new Date().toISOString(), shown: true }).eq('id', n.id); bg.remove(); POPQ.busy = false; refreshInbox(); setTimeout(mentionPopups, 300); };
  $('#mp-ok', bg).onclick = done; $('#mp-go', bg).onclick = async () => { await done(); chatJump(n.ref); };
  try { navigator.vibrate?.(200); } catch (e) { /* */ }
}
{ const base = startInbox; startInbox = function () { base(); clearInterval(S._mpT); S._mpT = setInterval(() => mentionPopups().catch(() => {}), 15000); setTimeout(() => mentionPopups().catch(() => {}), 2500);
    try { S._mpCh?.unsubscribe(); S._mpCh = S.sb.channel('mpop-' + S.user.id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notices', filter: `target=eq.user:${S.user.id}` }, () => setTimeout(() => mentionPopups().catch(() => {}), 400)).subscribe(); } catch (e) { console.warn(e); } }; }

// ======================================================================
//  N4. variations: Sales opens "Variation" on an approved project at any stage → an order of the same project (P0009-V01 = Revision 01)
//      → estimation → quotation → client → contract (for the part, or a full revised contract) → it opens inside the same project
//      for the PM: new phase or a revision of a phase, extra schedule, design / detailing orders again
// ======================================================================
const varLabel = r => r?.var_of ? `${r.var_of} — Revision ${String(r.var_no || 1).padStart(2, '0')}` : (r?.pcode || '');
async function newVariation(r) {
  if (!(await confirmBox(`${L('فتح Variation جديدة على المشروع', 'Open a new variation on project')} ${r.pcode}؟ ${L('(العميل بعت تعديل / شغل إضافي)', '(client modification / extra work)')}`))) return;
  const { data: pcode, error } = await S.sb.rpc('next_var_pcode', { p_parent: r.pcode }); if (error) return fail(error);
  const var_no = Number(String(pcode).split('-V').pop()) || 1;
  editCharter({ pcode, var_of: r.pcode, var_no, client_id: r.client_id, project_name: r.project_name, location: r.location, end_user: r.end_user, engineer: r.engineer, charter: r.charter, received_date: today(), notes: `Variation — Revision ${String(var_no).padStart(2, '0')}: ` });
}
{ const base = wireFlow; wireFlow = function (r) { base(r);
    const ob = $('[data-fa="open_proj"]'); if (ob && r.var_of) ob.onclick = () => openProject(r.var_of, 'var');
    if (r.status === 'won' && !r.var_of && can.sales() && S.page !== 'estim' && !$('[data-fa="variation"]')) { (ob || $('[data-fa]'))?.insertAdjacentHTML('afterend', `<button class="btn ghost" data-fa="variation">🔁 ${L('Variation — تعديل / شغل إضافي', 'Variation — change / extra work')}</button>`);
      $('[data-fa="variation"]')?.addEventListener('click', () => newVariation(r)); } }; }
{ const base = openRfq; openRfq = async function (id, tab) { await base(id, tab); const r = S.curRfq || (S.rfqs || []).find(x => x.id === id);
    let row = r; if (!row || row.var_of === undefined) { const { data } = await S.sb.from('rfqs').select('id,pcode,var_of,var_no,status').eq('id', id).maybeSingle(); row = data; }
    if (row?.var_of && $('#page .page-head') && !$('.var-pill')) $('#page .page-head h1')?.insertAdjacentHTML('beforeend', ` <span class="pill ret var-pill">🔁 Variation — ${esc(varLabel(row))}</span>`);
    if (row?.status === 'won' && !row.var_of && !$('[data-fa="variation"]') && can.sales() && S.page !== 'estim') { const full = (await S.sb.from('rfqs').select('*').eq('id', id).maybeSingle()).data; if (full) wireFlow(full); } }; }
// the project: "Variations" tab for the PM
async function varTab(el, code) {
  const [vs, rf] = await Promise.all([fetchAll(() => S.sb.from('project_variations').select('*').eq('project_no', code).order('var_no')).catch(() => []), fetchAll(() => S.sb.from('rfqs').select('id,pcode,var_no,status,notes,project_name').eq('var_of', code).order('var_no')).catch(() => [])]);
  const pm = pmRole(); const VS = { new: [L('جديدة — مستنية مدير المشروع', 'New — waiting for the PM'), 'out'], planned: [L('اتخطّطت — الأوامر طالعة', 'Planned — orders issued'), 'in'], done: [L('خلصت', 'Done'), 'gray'], cancelled: [L('ملغية', 'Cancelled'), 'gray'] };
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">🔁 ${L('التعديلات (Variations) على المشروع', 'Variations on this project')}</h3>
    <p class="muted">${L('السيلز بيفتح الـ Variation من الأوردر، وبعد ما العقد يتعمد بتظهر هنا. حوّلها لفيز جديدة أو ريفيجن على فيز موجودة، وزوّد الجدول الزمني، وأصدر أوامر التصميم والديتيلنج.', 'Sales opens a variation from the order; once its contract is approved it appears here. Make it a new phase or a revision of a phase, extend the schedule and issue the design and detailing orders.')}</p></div>
    ${rf.filter(x => !vs.some(v => v.rfq_id === x.id)).map(x => `<div class="card"><b class="ltr">${esc(x.pcode)}</b> — Revision ${String(x.var_no).padStart(2, '0')} <span class="pill gray">${esc(RFQ_ST[x.status] || x.status)}</span> <span class="link" data-rq="${x.id}">${L('افتح الأوردر', 'Open the order')}</span><div class="muted">${esc(x.notes || '')}</div></div>`).join('')}
    ${vs.map(v => `<div class="card ${v.status === 'new' ? 'warn-card' : ''}"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>🔁 Revision ${String(v.var_no).padStart(2, '0')}</b> <span class="pill ${VS[v.status]?.[1]}">${esc(VS[v.status]?.[0] || v.status)}</span>
        <span>${v.full_rev ? L('عقد معدّل كامل', 'Full revised contract') : L('عقد للجزء الإضافي', 'Contract for the extra part')}: <b class="num">${money(v.value)}</b></span><div class="grow"></div><span class="link" data-rq="${v.rfq_id}">${L('الأوردر والملفات', 'Order & files')}</span></div>
      <div class="muted">${esc(v.title || '')}</div>
      ${v.status !== 'new' ? `<div>${v.mode === 'rev' ? L('ريفيجن على الفيز', 'Revision of phase') : L('فيز جديدة', 'New phase')} <b>P${v.phase}</b>${v.plan_note ? ' — ' + esc(v.plan_note) : ''} <span class="muted">${esc(v.planned_by_name || '')}</span></div>` : ''}
      ${pm && v.status !== 'done' && v.status !== 'cancelled' ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${v.status === 'new' ? `<button class="btn green sm" data-vp="${v.id}">🧭 ${L('حوّلها لفيز / ريفيجن', 'Make it a phase / revision')}</button>` : `
        <button class="btn ghost sm" data-vo="${v.id}|design">📐 ${L('أمر تصميم', 'Design order')}</button><button class="btn ghost sm" data-vo="${v.id}|detailing">🧩 ${L('أمر ديتيلنج', 'Detailing order')}</button>
        <button class="btn ghost sm" data-vs="1">📅 ${L('الجدول الزمني', 'Schedule')}</button><button class="btn ghost sm" data-vd="${v.id}">✔ ${L('خلصت', 'Done')}</button>`}</div>` : ''}</div>`).join('') || (rf.length ? '' : `<div class="empty">${L('مفيش Variations على المشروع', 'No variations on this project')}</div>`)}`;
  $$('[data-rq]', el).forEach(a => a.onclick = () => openRfq(Number(a.dataset.rq)));
  $$('[data-vs]', el).forEach(b => b.onclick = () => openProject(code, 'sch'));
  $$('[data-vd]', el).forEach(b => b.onclick = async () => { await S.sb.from('project_variations').update({ status: 'done' }).eq('id', Number(b.dataset.vd)); varTab(el, code); });
  $$('[data-vp]', el).forEach(b => b.onclick = async () => { const v = vs.find(x => x.id === Number(b.dataset.vp));
    const ph = await fetchAll(() => S.sb.from('project_orders').select('phase').eq('project_no', code).in('stage', ['design', 'detailing']).neq('status', 'cancelled')).catch(() => []);
    const phases = [...new Set(ph.map(x => nz(x.phase || 1)))].sort((a, b) => a - b), nx = Math.max(0, ...phases) + 1;
    const m = modal({ title: `🧭 Revision ${String(v.var_no).padStart(2, '0')} — ${code}`, body: `<div class="chks col"><label class="chk"><input type="radio" name="vm" value="new" checked> ${L('فيز جديدة', 'A new phase')} — <b>P${nx}</b></label>
        <label class="chk"><input type="radio" name="vm" value="rev" ${phases.length ? '' : 'disabled'}> ${L('ريفيجن على فيز موجودة', 'A revision of an existing phase')}: <select id="vm-p">${phases.map(p => `<option value="${p}">P${p}</option>`).join('')}</select></label></div>
        <div class="field"><label>${L('ملاحظة للفريق', 'Note for the team')}</label><input id="vm-n" value="${esc(v.title || '')}"></div>`, foot: `<button class="btn green" id="vm-ok">✔ ${L('حفظ', 'Save')}</button>` });
    $('#vm-ok', m.el).onclick = async () => { const mode = $('[name="vm"]:checked', m.el).value, phase = mode === 'new' ? nx : Number($('#vm-p', m.el).value);
      const { error } = await S.sb.from('project_variations').update({ status: 'planned', mode, phase, plan_note: $('#vm-n', m.el).value.trim() || null, planned_by_name: myName(), planned_at: new Date().toISOString() }).eq('id', v.id); if (error) return fail(error);
      await logEvent({ pcode: code }, 'note', `🔁 Revision ${String(v.var_no).padStart(2, '0')} → ${mode === 'new' ? L('فيز جديدة', 'new phase') : L('ريفيجن على', 'revision of')} P${phase} (${myName()})`); m.close(); varTab(el, code); }; });
  $$('[data-vo]', el).forEach(b => b.onclick = async () => { const [vid, stage] = b.dataset.vo.split('|'), v = vs.find(x => x.id === Number(vid));
    const { data: p } = await S.sb.from('v_projects').select('*').eq('project_no', code).maybeSingle(); issueOrder(p || { project_no: code }, stage);
    setTimeout(() => { const ph = $('#io-ph'), n = $('#io-n'), t = $('#io-t'); if (ph) { ph.value = v.phase; ph.dispatchEvent(new Event('input')); } if (n) n.value = `Variation — Revision ${String(v.var_no).padStart(2, '0')}${v.plan_note ? ': ' + v.plan_note : ''}`; if (t) t.value += ` — Variation Rev${String(v.var_no).padStart(2, '0')}`; }, 900); });
}
addProjTab('var', () => '🔁 ' + L('التعديلات (Variations)', 'Variations'), (el, code) => varTab(el, code));
Object.assign(NOTICE_GO, { variation: 'pmprojects' }); Object.assign(NOTICE_MOD, { variation: 'pm' });
MOD_ALERT_HOOKS.push(async (g, out, q) => { if (g !== 'pm' || !pmRole()) return;
  const vs = await q(() => fetchAll(() => S.sb.from('project_variations').select('*').eq('status', 'new')));
  vs.forEach(v => out.push({ txt: `🔁 <b class="ltr">${esc(v.project_no)}</b> ${esc(pname(v.project_no))}: Revision ${String(v.var_no).padStart(2, '0')} — ${L('عقد جديد اتعمد — حوّلها لفيز وأصدر الأوامر', 'a new contract was approved — make it a phase and issue the orders')}`, btn: L('افتح', 'Open'), fn: () => openProject(v.project_no, 'var') })); });

// ======================================================================
//  N5 + N1. RAFCO Mail 2: the mailbox is kept on our server (instant lists, search), sync in the background,
//  resizable / collapsible panes, conversations, rich editor with pictures and tables, signature with pictures,
//  attachments saved to a project folder, ready templates — all sent mails logged on the project
// ======================================================================
const ML = { folder: 'INBOX', q: '', items: [], n: 0, conv: false, sel: null, linked: false, timer: null, more: true };
const mlLay = () => { try { return JSON.parse(localStorage.getItem('rafcoMailLayout') || '{}'); } catch (e) { return {}; } };
const mlSave = o => { try { localStorage.setItem('rafcoMailLayout', JSON.stringify({ ...mlLay(), ...o })); } catch (e) { /* */ } };
const isSentF = f => /sent/i.test(f || '') || (ML.fs || []).find(x => x.folder === f)?.special === '\\Sent';
const fLabel = f => ({ '\\Inbox': 'Inbox', '\\Sent': 'Sent', '\\Drafts': 'Drafts', '\\Junk': 'Junk / Spam', '\\Trash': 'Trash', '\\Archive': 'Archive' }[f.special] || (f.folder === 'INBOX' ? 'Inbox' : /spam/i.test(f.folder) ? 'Spam' : f.name || String(f.folder).split(/[./]/).pop()));
const fIco = f => ({ '\\Inbox': '📥', '\\Sent': '📤', '\\Drafts': '📝', '\\Junk': '🚫', '\\Trash': '🗑', '\\Archive': '🗄' }[f.special] || (/spam/i.test(f.folder) ? '🚫' : '📁'));
async function mlSync(folder, quiet) { try { await mailCall('sync', { folder: folder || ML.folder }); } catch (e) { if (!quiet) console.warn(e); return false; } return true; }
pageMail = async function () {
  clearInterval(ML.timer);
  $('#page').innerHTML = `<div class="page-head mlh"><h1>✉ RAFCO Mail</h1><div class="grow"></div><span id="ml-acc" class="muted"></span></div><div id="ml"><div class="loading">…</div></div>`;
  let st; try { st = await mailCall('status'); } catch (e) { $('#ml').innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  if (!st.linked) return mailSetup(st);
  ML.linked = true; S._mailSig = st.signature || ''; MB.selfAddr = st.email; ML.email = st.email;
  $('#ml-acc').innerHTML = `${esc(st.email)} · <span class="link" id="ml-sig">✍ ${L('التوقيع', 'Signature')}</span> · <span class="link" id="ml-un">${L('فك الربط', 'Unlink')}</span>`;
  $('#ml-sig').onclick = () => mlSignature(); $('#ml-un').onclick = async () => { if (await confirmBox(L('فك ربط الإيميل من البرنامج؟', 'Unlink the mailbox from the ERP?'))) { await mailCall('unlink'); ML.linked = false; pageMail(); } };
  const lay = mlLay(); ML.conv = !!lay.conv;
  $('#ml').innerHTML = `<div class="mail2 ${lay.nofold ? 'nofold' : ''}" id="ml2" style="--fw:${lay.fw || 210}px;--lw:${lay.lw || 400}px">
    <div class="mf2" id="ml-f"></div><div class="mres" data-r="fw"></div>
    <div class="ml2"><div class="ml-bar"><button class="btn ghost sm" id="ml-fold" title="${L('الفولدرات', 'Folders')}">☰</button><button class="btn green sm" id="ml-new">✉ ${L('رسالة جديدة', 'New mail')}</button>
        <input type="search" id="ml-q" placeholder="🔍 ${L('بحث (الموضوع / المرسل)', 'Search (subject / sender)')}" value="${esc(ML.q)}"><button class="btn ghost sm" id="ml-sync" title="${L('تحديث', 'Refresh')}">⟳</button>
        <label class="chk sm" title="${L('تجميع المحادثات', 'Group conversations')}"><input type="checkbox" id="ml-cv" ${ML.conv ? 'checked' : ''}> 💬</label></div>
      <div class="ml-st muted" id="ml-st"></div><div class="ml-list" id="ml-l"></div></div><div class="mres" data-r="lw"></div>
    <div class="mv2" id="ml-v"><div class="empty">${L('اختار رسالة', 'Select a message')}</div></div></div>`;
  mlResizers(); $('#ml-new').onclick = () => mailCompose({});
  $('#ml-fold').onclick = () => { const w = $('#ml2'); w.classList.toggle('nofold'); mlSave({ nofold: w.classList.contains('nofold') }); };
  $('#ml-cv').onchange = e => { ML.conv = e.target.checked; mlSave({ conv: ML.conv }); mlList(true); };
  let qt; $('#ml-q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { ML.q = e.target.value.trim(); mlList(true); }, 250); });
  $('#ml-sync').onclick = async () => { $('#ml-st').textContent = L('بيحدّث…', 'Refreshing…'); await mlSync(ML.folder); await mlFolders(); await mlList(true); $('#ml-st').textContent = ''; };
  await mlFolders(); await mlList(true);
  $('#ml-st').textContent = L('بيجيب الجديد…', 'Getting new mail…');
  mlSync(ML.folder).then(async ok => { if (S.page !== 'mail') return; $('#ml-st').textContent = ok ? '' : L('السيرفر مش بيرد دلوقتي — ده آخر نسخة محفوظة', 'The mail server is not answering — this is the last saved copy'); await mlFolders(); await mlList(true, true); });
  ML.timer = setInterval(async () => { if (S.page !== 'mail') return clearInterval(ML.timer); if (await mlSync(ML.folder, true)) { await mlFolders(); await mlList(true, true); } }, 60000);
};
function mlResizers() {
  $$('.mres').forEach(h => h.onmousedown = e => { e.preventDefault(); const w = $('#ml2'), k = h.dataset.r, x0 = e.clientX, v0 = parseInt(getComputedStyle(w).getPropertyValue('--' + k)) || 300, rtl = getComputedStyle(w).direction === 'rtl';
    const mv = ev => { const d = (ev.clientX - x0) * (rtl ? -1 : 1); w.style.setProperty('--' + k, Math.max(k === 'fw' ? 140 : 260, Math.min(700, v0 + d)) + 'px'); };
    const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); mlSave({ [k]: parseInt(w.style.getPropertyValue('--' + k)) }); };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); });
}
async function mlFolders() {
  const fs = await fetchAll(() => S.sb.from('mail_fstate').select('*').eq('user_id', S.user.id)).catch(() => []); ML.fs = fs.length ? fs : [{ folder: 'INBOX', special: '\\Inbox', unseen: 0 }];
  const order = f => ['\\Inbox', '\\Sent', '\\Drafts', '\\Junk', '\\Trash'].indexOf(f.folder === 'INBOX' ? '\\Inbox' : f.special) + 1 || (/spam/i.test(f.folder) ? 4 : 9);
  ML.fs.sort((a, b) => order(a) - order(b) || String(a.folder).localeCompare(b.folder));
  const el = $('#ml-f'); if (!el) return;
  el.innerHTML = ML.fs.map(f => `<a data-mf="${esc(f.folder)}" class="${f.folder === ML.folder ? 'active' : ''}"><span>${fIco(f)} ${esc(fLabel(f))}</span>${f.unseen ? `<b>${f.unseen}</b>` : ''}</a>`).join('');
  $$('[data-mf]', el).forEach(a => a.onclick = async () => { ML.folder = a.dataset.mf; ML.q = ''; $('#ml-q').value = ''; $$('[data-mf]', el).forEach(x => x.classList.toggle('active', x === a)); if ($('#ml2')?.classList.contains('mob')) $('#ml2').classList.add('nofold');
    await mlList(true); mlSync(ML.folder, true).then(async () => { await mlFolders(); await mlList(true, true); }); });
  mlBadge();
}
const ML_COLS = 'folder,uid,mid,subject,from_name,from_addr,to_list,date,seen,flagged,answered,att,tkey';
async function mlList(reset, keep) {
  const el = $('#ml-l'); if (!el) return; if (reset) { if (!keep) { ML.items = []; el.scrollTop = 0; } ML.n = 0; ML.more = true; }
  const per = 120, from = reset ? 0 : ML.items.length;
  let b = S.sb.from('mail_msgs').select(ML_COLS).eq('user_id', S.user.id).eq('folder', ML.folder).order('date', { ascending: false }).range(from, from + per - 1);
  if (ML.q) { const k = ML.q.replace(/[%,()]/g, ' '); b = b.or(`subject.ilike.%${k}%,from_name.ilike.%${k}%,from_addr.ilike.%${k}%`); }
  const { data, error } = await b; if (error) { el.innerHTML = `<div class="msg err">${esc(error.message)}</div>`; return; }
  ML.items = reset ? (data || []) : ML.items.concat(data || []); ML.more = (data || []).length === per;
  mlDraw();
}
function mlDraw() {
  const el = $('#ml-l'); if (!el) return; const sent = isSentF(ML.folder);
  let rows = ML.items; if (ML.conv) { const g = new Map(); rows.forEach(m => { const k = m.tkey || m.uid; if (!g.has(k)) g.set(k, { ...m, n: 1, unseen: m.seen ? 0 : 1 }); else { const x = g.get(k); x.n++; if (!m.seen) x.unseen++; } }); rows = [...g.values()]; }
  const who2 = m => sent ? 'To: ' + (m.to_list || []).map(x => x.name || x.address).join(', ') : (m.from_name || m.from_addr || '');
  el.innerHTML = rows.map(m => `<div class="mi2 ${m.seen && !m.unseen ? '' : 'unread'} ${ML.sel && ML.sel.uid === m.uid ? 'active' : ''}" data-mu="${m.uid}"><div class="mi-a"><b>${esc(who2(m))}</b>${m.n > 1 ? ` <span class="pill gray">${m.n}</span>` : ''}<span class="mi-d">${esc(dtShort(m.date))}</span></div>
      <div class="mi-s">${m.flagged ? '🚩 ' : ''}${m.att ? '📎 ' : ''}${m.answered ? '↩ ' : ''}${esc(m.subject || '(no subject)')}</div></div>`).join('')
    + (ML.more ? `<div class="mi-more"><span class="link" id="ml-mr">${L('المزيد…', 'More…')}</span></div>` : `<div class="mi-more"><span class="link" id="ml-old">⤓ ${L('هات الرسايل الأقدم من السيرفر', 'Load older mails from the server')}</span></div>`)
    + (!rows.length ? `<div class="empty">${ML.q ? L('مفيش نتايج في المحفوظ — ', 'No results in the saved copy — ') + `<span class="link" id="ml-deep">${L('دوّر على السيرفر', 'search the server')}</span>` : L('مفيش رسايل', 'No messages')}</div>` : '');
  $$('[data-mu]', el).forEach(d => d.onclick = () => { const m = ML.items.find(x => x.uid === Number(d.dataset.mu)); $$('.mi2', el).forEach(x => x.classList.toggle('active', x === d)); d.classList.remove('unread'); mlOpen(m); });
  $('#ml-mr', el)?.addEventListener('click', () => mlList(false));
  $('#ml-old', el)?.addEventListener('click', async e => { e.target.textContent = L('بيجيب…', 'Loading…'); const min = Math.min(...ML.items.map(x => x.uid)); try { await mailCall('more', { folder: ML.folder, before: isFinite(min) ? min : undefined, n: 300 }); } catch (x) { fail(x); } mlList(true, true); });
  $('#ml-deep', el)?.addEventListener('click', async () => { try { const r = await mailCall('list', { folder: ML.folder, q: ML.q, per: 100 }); ML.items = (r.items || []).map(m => ({ folder: ML.folder, uid: m.uid, subject: m.subject, from_name: m.from[0]?.name, from_addr: m.from[0]?.address, to_list: m.to, date: m.date, seen: m.seen, flagged: m.flagged, att: m.att })); ML.more = false; mlDraw(); } catch (x) { fail(x); } });
  el.onscroll = () => { if (ML.more && !ML._ld && el.scrollTop + el.clientHeight > el.scrollHeight - 200) { ML._ld = true; mlList(false).finally(() => { ML._ld = false; }); } };
}
async function mlBody(m) {
  const { data: c } = await S.sb.from('mail_msgs').select('*').eq('user_id', S.user.id).eq('folder', m.folder || ML.folder).eq('uid', m.uid).maybeSingle();
  if (c && (c.body_html || c.body_text) && c.atts) { if (!c.seen) { mailCall('flag', { folder: c.folder, uid: c.uid, flag: 'seen', on: true }).then(mlFolders).catch(() => {}); c.seen = true; }
    return { ...c, html: c.body_html, text: c.body_text, attachments: c.atts || [], from: [{ name: c.from_name, address: c.from_addr }], to: c.to_list || [], cc: c.cc_list || [], references: c.refs }; }
  const g = await mailCall('get', { folder: m.folder || ML.folder, uid: m.uid }); mlFolders(); return { ...g, folder: m.folder || ML.folder, uid: m.uid, subject: g.subject, mid: g.mid };
}
const pjGuess = s => { const t = String(s || ''); const hit = /\bP\d{4}(?:-V\d{2})?\b/.exec(t)?.[0]; if (hit) return hit.split('-V')[0]; const p = (S.projects || []).find(x => x.name && x.name.length > 4 && t.toLowerCase().includes(String(x.name).toLowerCase())); return p?.project_no || ''; };
async function mlOpen(m, conv) {
  const v = $('#ml-v'); v.innerHTML = '<div class="loading">…</div>'; $('#ml2')?.classList.add('reading');
  try {
    let thread = [m]; if (ML.conv && m.tkey) { const { data } = await S.sb.from('mail_msgs').select(ML_COLS).eq('user_id', S.user.id).eq('tkey', m.tkey).order('date', { ascending: true }).limit(30); if ((data || []).length > 1) thread = data; }
    const last = thread[thread.length - 1]; const b = await mlBody(last); MB.sel = ML.sel = { ...b, folder: last.folder, uid: last.uid };
    const guess = pjGuess(b.subject);
    v.innerHTML = `<div class="mv-bar"><button class="btn ghost sm mv-back">‹ ${L('رجوع', 'Back')}</button><button class="btn ghost sm" data-ma="reply">↩ Reply</button><button class="btn ghost sm" data-ma="all">↩↩ Reply all</button><button class="btn ghost sm" data-ma="fwd">↪ Forward</button>
        <button class="btn ghost sm" data-ma="unread" title="${L('مش مقروء', 'Unread')}">✉</button><button class="btn ghost sm" data-ma="flag" title="Flag">🚩</button><button class="btn ghost sm" data-ma="spam" title="${L('سبام', 'Spam')}">🚫</button><button class="btn red sm" data-ma="del" title="${L('مسح', 'Delete')}">🗑</button>
        <select id="mv-to"><option value="">${L('نقل لـ…', 'Move to…')}</option>${(ML.fs || []).filter(f => f.folder !== b.folder).map(f => `<option value="${esc(f.folder)}">${esc(fLabel(f))}</option>`).join('')}</select>
        <button class="btn ghost sm" data-ma="full" title="${L('ملء الشاشة', 'Full screen')}">⛶</button></div>
      <h3 class="mv-s">${esc(b.subject || '(no subject)')}</h3>
      <div class="mv-pj">📁 <select id="mv-pj"><option value="">${L('اربط بمشروع…', 'Link to a project…')}</option>${(S.projects || []).map(p => `<option value="${esc(p.project_no)}" ${p.project_no === guess ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name || '')}</option>`).join('')}</select>
        <button class="btn ghost sm" id="mv-link">🔗 ${L('اربط', 'Link')}</button>${(b.attachments || []).some(a => !a.inline) ? `<button class="btn green sm" id="mv-save">💾 ${L('احفظ المرفقات على المشروع', 'Save attachments to the project')}</button>` : ''}</div>
      ${thread.length > 1 ? `<div class="mv-th">${thread.slice(0, -1).map((t, i) => `<div class="mv-old" data-ti="${i}"><b>${esc(t.from_name || t.from_addr || '')}</b> <span class="muted">${esc(dtShort(t.date))}</span> — <span class="muted">${esc(t.subject || '')}</span></div>`).join('')}</div>` : ''}
      <div class="mv-hd"><b>${esc((b.from[0] || {}).name || '')}</b> &lt;${esc((b.from[0] || {}).address || '')}&gt; <span class="muted">— ${esc(dtShort(b.date))}</span><br><span class="muted">To: ${esc((b.to || []).map(x => x.name || x.address).join(', '))}${(b.cc || []).length ? ' · Cc: ' + esc(b.cc.map(x => x.name || x.address).join(', ')) : ''}</span></div>
      ${(b.attachments || []).filter(a => !a.inline).length ? `<div class="mv-att">${b.attachments.filter(a => !a.inline).map(a => `<span class="pill gray link" data-at="${a.i}">📎 ${esc(a.name)} <span class="muted">${fmt(a.size / 1024, 0)} KB</span></span>`).join(' ')}</div>` : ''}
      <iframe id="mv-b" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>`;
    const fr = $('#mv-b', v); fr.srcdoc = `<base target="_blank"><style>body{font-family:Segoe UI,Tahoma,Arial;font-size:14px;margin:12px;color:#111;word-wrap:break-word}img{max-width:100%;height:auto}</style>` + (b.html || `<pre style="white-space:pre-wrap;font-family:inherit">${esc(b.text || '')}</pre>`);
    fr.onload = () => { try { fr.style.height = Math.max(300, fr.contentDocument.body.scrollHeight + 40) + 'px'; } catch (e) { /* */ } };
    $$('.mv-old', v).forEach(d => d.onclick = () => { ML.conv = false; mlOpen(thread[Number(d.dataset.ti)]); ML.conv = !!mlLay().conv; });
    $('.mv-back', v).onclick = () => { $('#ml2')?.classList.remove('reading', 'full'); };
    $$('[data-at]', v).forEach(a => a.onclick = async () => { try { const x = await mailCall('att', { folder: ML.sel.folder, uid: ML.sel.uid, i: Number(a.dataset.at) }); const bl = new Blob([Uint8Array.from(atob(x.data), c => c.charCodeAt(0))], { type: x.type });
      const u = URL.createObjectURL(bl); const k = document.createElement('a'); k.href = u; k.download = x.name; document.body.appendChild(k); k.click(); k.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { fail(e); } });
    const S0 = ML.sel, act = async a => { try {
      if (a === 'full') return $('#ml2').classList.toggle('full');
      if (['reply', 'all', 'fwd'].includes(a)) return mailCompose({ mode: a, src: { ...S0, from: S0.from || [], to: S0.to || [], cc: S0.cc || [], attachments: S0.attachments || [] } });
      if (a === 'unread') await mailCall('flag', { folder: S0.folder, uid: S0.uid, flag: 'seen', on: false });
      if (a === 'flag') await mailCall('flag', { folder: S0.folder, uid: S0.uid, flag: 'flagged', on: !m.flagged });
      if (a === 'spam') { const j = (ML.fs || []).find(f => f.special === '\\Junk') || (ML.fs || []).find(f => /spam|junk/i.test(f.folder)); if (!j) return toast(L('مفيش فولدر سبام', 'No spam folder'), true); await mailCall('move', { folder: S0.folder, uid: S0.uid, to: j.folder }); v.innerHTML = ''; }
      if (a === 'del') { if (!(await confirmBox(L('مسح الرسالة؟', 'Delete the message?')))) return; await mailCall('delete', { folder: S0.folder, uid: S0.uid }); v.innerHTML = ''; }
      toast('✔'); await mlFolders(); await mlList(true, true); } catch (e) { fail(e); } };
    $$('[data-ma]', v).forEach(x => x.onclick = () => act(x.dataset.ma));
    $('#mv-to', v).onchange = async e => { if (!e.target.value) return; try { await mailCall('move', { folder: S0.folder, uid: S0.uid, to: e.target.value }); v.innerHTML = ''; await mlFolders(); await mlList(true, true); } catch (x) { fail(x); } };
    $('#mv-link', v).onclick = async () => { const p = $('#mv-pj', v).value; if (!p) return toast(L('اختار المشروع', 'Choose the project'), true);
      await S.sb.from('mail_links').insert({ user_id: S.user.id, message_id: S0.mid, project_no: p, subject: S0.subject, direction: isSentF(S0.folder) ? 'out' : 'in', addr: (S0.from[0] || {}).address || '' });
      await logEvent({ pcode: p }, 'note', `✉ ${S0.subject} — ${(S0.from[0] || {}).name || (S0.from[0] || {}).address || ''}`); toast(L('اتربطت بالمشروع ✔', 'Linked to the project ✔')); };
    $('#mv-save', v)?.addEventListener('click', () => mlSaveAtts(S0, $('#mv-pj', v).value));
  } catch (e) { v.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; }
}
const ML_DEST = [['rfq', L('ملفات العميل (Client Files)', 'Client Files')], ['quotation', L('الكوتيشن', 'Quotation')], ['contract', L('العقد / أمر الشراء من العميل', 'Contract / client PO')], ['procurement', L('المشتريات (عروض الموردين / أوامر الشراء)', 'Procurement (supplier offers / POs)')],
  ['design', L('التصميم', 'Design')], ['detailing', L('الديتيلنج', 'Detailing')], ['qa', 'QA / QC'], ['accounts', L('الحسابات (فواتير)', 'Accounts (invoices)')], ['project', L('عام على المشروع', 'General — project')]];
function mlSaveAtts(src, pj) {
  const atts = (src.attachments || []).filter(a => !a.inline);
  const m = modal({ title: `💾 ${L('احفظ المرفقات على مشروع', 'Save attachments to a project')}`, body: `<div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')} *</label><select id="sa-p"><option value=""></option>${(S.projects || []).map(p => `<option value="${esc(p.project_no)}" ${p.project_no === pj ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name || '')}</option>`).join('')}</select></div>
      <div class="field span2"><label>${L('الفولدر', 'Folder')} *</label><select id="sa-f">${ML_DEST.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></div></div>
      <div class="chks col">${atts.map(a => `<label class="chk"><input type="checkbox" data-sa="${a.i}" checked> 📎 ${esc(a.name)} <span class="muted">${fmt(a.size / 1024, 0)} KB</span></label>`).join('')}</div>`, foot: `<button class="btn green" id="sa-ok">💾 ${L('حفظ', 'Save')}</button>` });
  $('#sa-ok', m.el).onclick = async () => { const p = $('#sa-p', m.el).value, f = $('#sa-f', m.el).value, ids = $$('[data-sa]', m.el).filter(x => x.checked).map(x => Number(x.dataset.sa)); if (!p || !ids.length) return toast(L('اختار المشروع والملفات', 'Choose the project and the files'), true);
    const b = $('#sa-ok', m.el); b.disabled = true; b.textContent = L('بيحفظ…', 'Saving…');
    try { const files = []; for (const i of ids) { const x = await mailCall('att', { folder: src.folder, uid: src.uid, i }); files.push(new File([Uint8Array.from(atob(x.data), c => c.charCodeAt(0))], x.name || `file-${i}`, { type: x.type || 'application/octet-stream' })); }
      await attachFiles(p, f, files, { kind: f === 'rfq' ? 'client' : 'mail' });
      await S.sb.from('mail_links').insert({ user_id: S.user.id, message_id: src.mid, project_no: p, subject: src.subject, direction: 'in', addr: (src.from[0] || {}).address || '' });
      await logEvent({ pcode: p }, 'note', `✉ ${L('مرفقات إيميل اتحفظت', 'mail attachments saved')} (${files.length}) → ${ML_DEST.find(x => x[0] === f)[1]} — ${src.subject}`);
      m.close(); toast(`✔ ${files.length} ${L('ملف اتحفظ على', 'files saved to')} ${p}`); } catch (e) { fail(e); b.disabled = false; b.textContent = '💾'; } };
}
// rich editor (compose + signature): toolbar, pictures (resized), tables, paste / drop
function richBar(id) {
  const B = [['bold', '<b>B</b>'], ['italic', '<i>I</i>'], ['underline', '<u>U</u>'], ['strikeThrough', '<s>S</s>'], ['|'], ['fontSize', 'A±'], ['foreColor', '🎨'], ['hiliteColor', '🖍'], ['|'],
    ['insertUnorderedList', '•'], ['insertOrderedList', '1.'], ['justifyLeft', '⇤'], ['justifyCenter', '↔'], ['justifyRight', '⇥'], ['|'], ['createLink', '🔗'], ['img', '🖼'], ['table', '▦'], ['removeFormat', '⌫']];
  return `<div class="rbar" data-for="${id}">${B.map(([c, t]) => c === '|' ? '<span class="rsep"></span>' : `<button type="button" data-rc="${c}" title="${c}">${t}</button>`).join('')}<input type="file" accept="image/*" hidden data-rimg></div>`;
}
async function imgData(file, max = 900) {
  const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
  const im = await new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = url; });
  const s = Math.min(1, max / im.width), c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return /png|gif/.test(file.type) && c.width * c.height < 400000 ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85);
}
function richWire(root, ed, { maxImg = 900, onFiles } = {}) {
  const bar = $('.rbar', root), fi = $('[data-rimg]', bar);
  $$('[data-rc]', bar).forEach(b => b.onmousedown = e => e.preventDefault());
  $$('[data-rc]', bar).forEach(b => b.onclick = async () => { ed.focus(); const c = b.dataset.rc;
    if (c === 'img') return fi.click();
    if (c === 'table') { const r = Number(await prompt2(L('عدد الصفوف', 'Rows'), '3')) || 3, k = Number(await prompt2(L('عدد الأعمدة', 'Columns'), '3')) || 3; ed.focus();
      return document.execCommand('insertHTML', false, `<table style="border-collapse:collapse;min-width:300px">${Array.from({ length: r }, (_, i) => `<tr>${Array.from({ length: k }, () => `<td style="border:1px solid #999;padding:4px 8px">${i ? '&nbsp;' : '<b>&nbsp;</b>'}</td>`).join('')}</tr>`).join('')}</table><br>`); }
    if (c === 'createLink') { const u = await prompt2('URL', 'https://'); ed.focus(); if (u) document.execCommand('createLink', false, u); return; }
    if (c === 'fontSize') { const z = await prompt2(L('حجم الخط (1 صغير … 7 كبير)', 'Font size (1 small … 7 big)'), '3'); ed.focus(); if (z) document.execCommand('fontSize', false, z); return; }
    if (c === 'foreColor' || c === 'hiliteColor') { const z = await prompt2(L('اللون (اسم أو #كود)', 'Colour (name or #code)'), c === 'foreColor' ? '#0f3d7a' : '#fff59d'); ed.focus(); if (z) document.execCommand(c, false, z); return; }
    document.execCommand(c, false, null); });
  fi.onchange = async () => { const f = fi.files[0]; fi.value = ''; if (!f) return; ed.focus(); document.execCommand('insertHTML', false, `<img src="${await imgData(f, maxImg)}" style="max-width:100%">`); };
  ed.addEventListener('paste', async e => { const it = [...(e.clipboardData?.items || [])].find(x => x.type.startsWith('image/')); if (!it) return; e.preventDefault(); document.execCommand('insertHTML', false, `<img src="${await imgData(it.getAsFile(), maxImg)}" style="max-width:100%">`); });
  root.addEventListener('dragover', e => { e.preventDefault(); root.classList.add('drop'); }); root.addEventListener('dragleave', () => root.classList.remove('drop'));
  root.addEventListener('drop', async e => { e.preventDefault(); root.classList.remove('drop'); const fs = [...(e.dataTransfer?.files || [])]; if (!fs.length) return;
    if (onFiles) return onFiles(fs); for (const f of fs.filter(x => x.type.startsWith('image/'))) document.execCommand('insertHTML', false, `<img src="${await imgData(f, maxImg)}" style="max-width:100%">`); });
}
const sigHtml = s => !s ? '' : /<[a-z]/i.test(s) ? s : esc(s).replace(/\n/g, '<br>');
function mlSignature() {
  const m = modal({ wide: true, title: '✍ ' + L('التوقيع', 'Signature'), body: `<p class="muted">${L('اكتب التوقيع وضيف صورة (لوجو / توقيع / كارت) بزرار 🖼 أو اسحبها هنا. الصورة بتتصغّر أوتوماتيك.', 'Write the signature and add a picture (logo / signature / card) with 🖼 or drop it here. Pictures are resized automatically.')}</p>
      <div class="redit">${richBar('sg')}<div id="sg" class="rarea" contenteditable="true" dir="auto">${sigHtml(S._mailSig)}</div></div>`, foot: `<button class="btn green" id="sg-ok">${L('حفظ', 'Save')}</button>` });
  const ed = $('#sg', m.el); richWire($('.redit', m.el), ed, { maxImg: 480 });
  $('#sg-ok', m.el).onclick = async () => { const h = ed.innerHTML.trim(); if (h.length > 900000) return toast(L('التوقيع كبير قوي — صغّر الصور', 'The signature is too big — use smaller pictures'), true);
    try { await mailCall('signature', { signature: h }); S._mailSig = h; m.close(); toast('✔'); } catch (e) { fail(e); } };
}
// templates (Sales / Procurement / Accounts) — they fill the subject and the body; the user edits and sends
const ML_TPL = {
  general: [L('رسالة عادية', 'Plain message'), () => ({ subject: '', html: 'Dear Sir,<br><br><br><br>Best regards,' })],
  followup: [L('متابعة عرض سعر', 'Quotation follow-up'), (p) => ({ subject: `Follow-up — RAFCO Quotation ${p || ''}`, html: `Dear Sir,<br><br>Kindly let us know your feedback on our quotation${p ? ' for project <b>' + esc(p) + '</b>' : ''}. We remain at your disposal for any clarification.<br><br>Best regards,` })],
  rfq_sup: [L('طلب عرض سعر من مورد', 'Request for quotation to a supplier'), (p) => ({ subject: `Request for Quotation — RAFCO${p ? ' — ' + p : ''}`, html: 'Dear Sir,<br><br>Kindly send us your best price and delivery time for the items below / attached:<br><br><table style="border-collapse:collapse"><tr><td style="border:1px solid #999;padding:4px 8px"><b>Item</b></td><td style="border:1px solid #999;padding:4px 8px"><b>Qty</b></td><td style="border:1px solid #999;padding:4px 8px"><b>Unit</b></td></tr><tr><td style="border:1px solid #999;padding:4px 8px">&nbsp;</td><td style="border:1px solid #999;padding:4px 8px">&nbsp;</td><td style="border:1px solid #999;padding:4px 8px">&nbsp;</td></tr></table><br>Best regards,' })],
  invoice: [L('فاتورة للعميل', 'Invoice to the client'), (p) => ({ subject: `RAFCO Invoice${p ? ' — ' + p : ''}`, html: 'Dear Sir,<br><br>Please find attached our invoice. Kindly arrange the payment as per the agreed terms.<br><br>Best regards,' })] };
mailCompose = function ({ mode, src, to = '', subject = '', html = '', files = [], project_no = null, title, cc = '' } = {}) {
  const me = (MB.selfAddr || '').toLowerCase(), q = src ? `<br><br><div style="border-inline-start:2px solid #ccc;padding-inline-start:8px;color:#555">${L('في', 'On')} ${esc(dtShort(src.date))} ${esc((src.from || []).map(x => x.name || x.address).join(', '))} ${L('كتب', 'wrote')}:<br>${src.html || esc(src.text || '').replace(/\n/g, '<br>')}</div>` : '';
  if (mode === 'reply') { to = (src.from[0] || {}).address || ''; subject = /^re:/i.test(src.subject) ? src.subject : 'Re: ' + src.subject; }
  if (mode === 'all') { to = [src.from[0]?.address, ...(src.to || []).map(x => x.address)].filter(a => a && a.toLowerCase() !== me).join(', '); cc = (src.cc || []).map(x => x.address).filter(a => a && a.toLowerCase() !== me).join(', '); subject = /^re:/i.test(src.subject) ? src.subject : 'Re: ' + src.subject; }
  if (mode === 'fwd') { subject = /^fw/i.test(src.subject) ? src.subject : 'Fw: ' + src.subject; }
  const F = [...files], pj = project_no || pjGuess(subject);
  const m = modal({ wide: true, title: title || '✉ ' + (mode === 'fwd' ? 'Forward' : mode ? 'Reply' : L('رسالة جديدة', 'New mail')), body: `<div class="mc2"><div class="form-grid">
      <div class="field span2"><label>To *</label><input id="mc-to" class="ltr" value="${esc(to)}" list="mc-dl" placeholder="name@company.com, …"></div><div class="field"><label>Cc</label><input id="mc-cc" class="ltr" value="${esc(cc)}" list="mc-dl"></div><div class="field"><label>Bcc</label><input id="mc-bcc" class="ltr" list="mc-dl"></div>
      <div class="field span2"><label>Subject</label><input id="mc-s" value="${esc(subject)}"></div>
      ${mode ? '' : `<div class="field"><label>${L('قالب', 'Template')}</label><select id="mc-tp"><option value=""></option>${Object.entries(ML_TPL).map(([k, [t]]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></div>`}
      <div class="field"><label>📁 ${L('سجّله على مشروع', 'Log it on a project')}</label><select id="mc-pj"><option value=""></option>${(S.projects || []).map(p => `<option value="${esc(p.project_no)}" ${p.project_no === pj ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name || '')}</option>`).join('')}</select></div></div>
      <div class="redit">${richBar('mc-b')}<div id="mc-b" class="rarea" contenteditable="true" dir="auto">${html}<br>${S._mailSig ? '<div class="sig">--<br>' + sigHtml(S._mailSig) + '</div>' : ''}${q}</div></div>
      <div class="mc-att"><label class="btn ghost sm">📎 ${L('إرفاق', 'Attach')}<input type="file" id="mc-f" multiple hidden></label> <span class="muted">${L('أو اسحب الملفات هنا', 'or drop files here')}</span> <span id="mc-fl"></span></div><datalist id="mc-dl"></datalist></div>`,
    foot: `<button class="btn ghost" id="mc-fs" title="${L('ملء الشاشة', 'Full screen')}">⛶</button><div class="grow"></div><button class="btn green" id="mc-go">📤 Send</button>` });
  const ed = $('#mc-b', m.el), drawF = () => { $('#mc-fl', m.el).innerHTML = F.map((f, i) => `<span class="pill gray">📎 ${esc(f.name)} <span class="x" data-fx="${i}">✕</span></span>`).join(' '); $$('[data-fx]', m.el).forEach(x => x.onclick = () => { F.splice(Number(x.dataset.fx), 1); drawF(); }); }; drawF();
  richWire($('.mc2', m.el), ed, { onFiles: fs => { F.push(...fs); drawF(); } });
  $('#mc-f', m.el).onchange = e => { F.push(...e.target.files); drawF(); };
  $('#mc-fs', m.el).onclick = () => m.el.classList.toggle('mc-full');
  $('#mc-tp', m.el)?.addEventListener('change', e => { const t = ML_TPL[e.target.value]; if (!t) return; const x = t[1]($('#mc-pj', m.el).value); if (!$('#mc-s', m.el).value) $('#mc-s', m.el).value = x.subject; const sig = $('.sig', ed); ed.innerHTML = x.html + '<br>' + (sig ? sig.outerHTML : ''); });
  // address suggestions: clients, suppliers and the people I wrote to
  S.sb.from('mail_msgs').select('from_name,from_addr').eq('user_id', S.user.id).order('date', { ascending: false }).limit(400).then(({ data }) => {
    const set = new Map(); (data || []).forEach(x => { if (x.from_addr && !set.has(x.from_addr)) set.set(x.from_addr, x.from_name); }); (S.clients || []).forEach(c => c.email && set.set(c.email, c.name)); (S.suppliers || []).forEach(c => c.email && set.set(c.email, c.name));
    $('#mc-dl', m.el).innerHTML = [...set].slice(0, 600).map(([a, n]) => `<option value="${esc(a)}">${esc(n || '')}</option>`).join(''); });
  const split = v => v.split(/[,;]/).map(s => s.trim()).filter(Boolean);
  $('#mc-go', m.el).onclick = async () => { const to2 = split($('#mc-to', m.el).value); if (!to2.length) return toast(L('اكتب المرسل إليه', 'Enter the recipient'), true);
    const b = $('#mc-go', m.el); b.disabled = true; b.textContent = L('بيبعت…', 'Sending…');
    try { const atts = []; for (const f of F) atts.push({ name: f.name, type: f.type, data: await toB64(f) });
      // pictures inside the text go as inline attachments (cid:) so every mail program shows them
      const tmp = document.createElement('div'); tmp.innerHTML = ed.innerHTML; let k = 0;
      $$('img[src^="data:"]', tmp).forEach(im => { const mt = /^data:([^;]+);base64,(.*)$/.exec(im.getAttribute('src')); if (!mt) return; const cid = `img${Date.now()}${k++}@rafco`; atts.push({ name: `image${k}.${mt[1].split('/')[1] || 'png'}`, type: mt[1], data: mt[2], cid }); im.setAttribute('src', 'cid:' + cid); });
      if (mode === 'fwd') for (const a of (src.attachments || []).filter(x => !x.inline)) { const x = await mailCall('att', { folder: src.folder || ML.folder, uid: src.uid, i: a.i }); atts.push({ name: x.name, type: x.type, data: x.data }); }
      const p2 = $('#mc-pj', m.el).value || null;
      const r = await mailCall('send', { to: to2, cc: split($('#mc-cc', m.el).value), bcc: split($('#mc-bcc', m.el).value), subject: $('#mc-s', m.el).value, html: `<div style="font-family:Segoe UI,Tahoma,Arial;font-size:14px">${tmp.innerHTML}</div>`,
        in_reply_to: src && mode !== 'fwd' ? src.mid : undefined, references: src && mode !== 'fwd' ? [].concat(src.references || [], src.mid || []).filter(Boolean) : undefined, attachments: atts, project_no: p2 || undefined });
      if (p2) await logEvent({ pcode: p2 }, 'note', `✉ ${L('اتبعت', 'sent')}: ${$('#mc-s', m.el).value} → ${to2.join(', ')}`);
      m.close(); toast(L('اتبعت ✔', 'Sent ✔')); if ($('#ml-l')) { mlSync(ML.folder, true).then(async () => { await mlFolders(); await mlList(true, true); }); } return r; } catch (e) { fail(e); b.disabled = false; b.textContent = '📤 Send'; } };
  return m;
};
// the unread count of the Inbox on the menu; a quiet sync every 3 minutes
async function mlBadge() { if (!S.user?.id) return; const { data } = await S.sb.from('mail_fstate').select('unseen').eq('user_id', S.user.id).eq('folder', 'INBOX').maybeSingle();
  const a = $('#nav-links a[data-p="mail"] .t'); if (a) a.innerHTML = 'RAFCO Mail' + (data?.unseen ? ` <span class="badge in-nav">${data.unseen}</span>` : ''); }
{ const base = buildNav; buildNav = function () { base(); mlBadge().catch(() => {}); }; }
{ const base = startInbox; startInbox = function () { base(); clearInterval(S._mlT);
    const bg = async () => { if (S.page === 'mail' || document.hidden) return; try { const { data } = await S.sb.from('mail_fstate').select('folder').eq('user_id', S.user.id).limit(1); if (!(data || []).length) return; await mailCall('sync', { folder: 'INBOX' }); mlBadge(); } catch (e) { /* not linked / offline */ } };
    S._mlT = setInterval(bg, 180000); setTimeout(bg, 8000); }; }
// Procurement: "✉ E-mail the supplier" on a PO — the PO as a table in the mail, logged on the project
{ const base = openPo; openPo = async function (id) { await base(id); const h = $('#page .page-head'); if (!h || $('#po-mail', h) || !(can.proc?.() || isProcU())) return;
    h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="po-mail">✉ ${L('ابعت للمورد', 'E-mail the supplier')}</button>`);
    $('#po-mail', h).onclick = async () => { const [{ data: p }, ls] = await Promise.all([S.sb.from('v_pos').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('po_lines').select('*').eq('po_id', id).order('id')).catch(() => [])]);
      if (p.status === 'draft') return toast(L('أمر الشراء لسه Draft — لازم يتعمد الأول', 'The PO is still a draft — it must be released first'), true);
      await reloadSuppliers?.(); const sup = (S.suppliers || []).find(s => s.id === p.supplier_id) || {};
      const td = 'style="border:1px solid #999;padding:4px 8px"', body = `Dear ${esc(sup.contact_person || 'Sir')},<br><br>Please find below our purchase order <b>${esc(p.po_no)}</b> for project <b>${esc(p.project_no)} — ${esc(p.project_name || pname(p.project_no))}</b>.<br><br>
        <table style="border-collapse:collapse"><tr><td ${td}><b>#</b></td><td ${td}><b>Description</b></td><td ${td}><b>Qty</b></td><td ${td}><b>Unit</b></td><td ${td}><b>Unit price</b></td><td ${td}><b>Total</b></td></tr>
        ${ls.map((l, i) => `<tr><td ${td}>${i + 1}</td><td ${td}>${esc(l.descr || l.code || '')}</td><td ${td}>${fmt(l.qty)}</td><td ${td}>${esc(l.unit || '')}</td><td ${td}>${money(l.unit_price)}</td><td ${td}>${money(nz(l.qty) * nz(l.unit_price))}</td></tr>`).join('')}
        <tr><td ${td} colspan="5"><b>Total incl. VAT (SAR)</b></td><td ${td}><b>${money(p.total)}</b></td></tr></table><br>${p.delivery_place ? `Delivery to: <b>${esc(p.delivery_place)}</b><br>` : ''}${p.eta || p.required_date ? `Required by: <b>${esc(p.eta || p.required_date)}</b><br>` : ''}${p.payment_terms ? `Payment terms: ${esc(p.payment_terms)}<br>` : ''}<br>Kindly confirm the order and the delivery date.<br><br>Best regards,`;
      let st; try { st = await mailCall('status'); } catch (e) { return fail(e); } if (!st.linked) { toast(L('اربط إيميلك الأول من RAFCO Mail', 'Link your e-mail first in RAFCO Mail'), true); return go('mail'); }
      MB.selfAddr = st.email; S._mailSig = st.signature || '';
      mailCompose({ to: sup.email || '', subject: `Purchase Order ${p.po_no} — RAFCO — ${p.project_no}`, html: body, project_no: p.project_no, title: `✉ ${p.po_no} → ${sup.name || p.supplier_name || ''}` }); }; }; }
