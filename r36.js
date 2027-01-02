/* RAFCO ERP 2.35 — notes N78–N102 (docs/PENDING_NOTES.md). Wrappers over the earlier files; each block says its note. */
'use strict';

// ======================================================================
//  N84: the "🛠 ساعدنا نتحسّن" button — a small round icon, see-through until hover, drag it anywhere (kept per user)
// ======================================================================
{ const base = fbButton; fbButton = function () { base(); const b = $('#fb-fab'); if (!b || b.dataset.n84) return; b.dataset.n84 = 1;
    const key = 'fb-pos-' + (S.user?.id || ''); let pos = null; try { pos = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { /* */ }
    const place = p => { if (!p) return; b.style.insetInlineEnd = 'auto'; b.style.bottom = 'auto'; b.style.left = Math.max(4, Math.min(innerWidth - 48, p.x)) + 'px'; b.style.top = Math.max(4, Math.min(innerHeight - 48, p.y)) + 'px'; };
    place(pos);
    let drag = null, moved = false;
    b.addEventListener('pointerdown', e => { drag = { dx: e.clientX - b.getBoundingClientRect().left, dy: e.clientY - b.getBoundingClientRect().top }; moved = false; try { b.setPointerCapture(e.pointerId); } catch (x) { /* */ } });
    b.addEventListener('pointermove', e => { if (!drag) return; const p = { x: e.clientX - drag.dx, y: e.clientY - drag.dy }; if (Math.abs(p.x - b.offsetLeft) + Math.abs(p.y - b.offsetTop) > 3) moved = true; if (moved) place(p); });
    b.addEventListener('pointerup', () => { if (drag && moved) { try { localStorage.setItem(key, JSON.stringify({ x: b.offsetLeft, y: b.offsetTop })); } catch (e) { /* */ } } drag = null; });
    b.addEventListener('click', e => { if (moved) { e.stopImmediatePropagation(); e.preventDefault(); moved = false; } }, true);
    b.title += ' — ' + L('تقدر تسحبه لأي مكان', 'drag it anywhere');
  }; }

// ======================================================================
//  N92: the same file chosen in two boxes of one submit → uploaded once (kept in the first box)
// ======================================================================
document.addEventListener('click', e => {
  const btn = e.target.closest?.('button'); if (!btn) return; const md = btn.closest('.modal-bg'); if (!md) return;
  const ins = $$('input[type=file][data-up]', md).filter(i => i.files?.length); if (ins.length < 2) return;
  const seen = new Set(); let n = 0;
  for (const i of ins) { const keep = [...i.files].filter(f => { const k = (f.webkitRelativePath ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name) + '|' + f.size; if (seen.has(k)) { n++; return false; } seen.add(k); return true; });
    if (keep.length !== i.files.length) { const dt = new DataTransfer(); keep.forEach(f => dt.items.add(f)); i.files = dt.files; } }
  if (n) toast(`${n} ${L('ملف مكرر في أكتر من خانة — هيترفع مرة واحدة بس', 'duplicate file(s) in more than one box — uploaded once')}`);
}, true);

// ======================================================================
//  N96 + N97: PO from a PR — "📦 خد من المخزن" per line, and the lowest price paid
// ======================================================================
const RF36_PO_RE = /أمر شراء من|Purchase order from/;
async function poTakeStock(pr, lines, stock, i) {
  const l = lines[i], need = Math.max(0, nz(l.ordered) - nz(l.store_qty)), have = nz(stock[l.code]), take = Math.min(have, need);
  if (!(take > 0)) return toast(L('مفيش كمية في المخزن', 'Nothing in stock'), true);
  const v = await prompt2(`📦 ${l.descr || l.code} — ${L('في المخزن', 'in store')} ${fmt(have)}، ${L('المطلوب', 'needed')} ${fmt(need)} — ${L('هتاخد كام من المخزن؟ (الباقي يتشتري)', 'how many from the store? (the rest is bought)')}`, String(take));
  if (v == null) return false; const q = Math.min(need, have, Math.max(0, nz(v))); if (!(q > 0)) return false;
  const { data: row } = await S.sb.from('v_stock').select('*').eq('code', l.code).limit(1).maybeSingle();
  const { error } = await S.sb.from('pr_lines').update({ store_qty: nz(l.store_qty) + q }).eq('id', l.id); if (error) throw error;
  await S.sb.from('stock_reservations').insert({ pr_id: pr.id, project_no: pr.project_no, code: l.code, descr: row?.descr || l.descr, type: row?.type || l.type || null, grade: row?.grade || l.grade || null,
    thk: row?.thk ?? l.thk ?? null, size: row?.size ?? l.size ?? null, length: row?.length ?? l.length ?? null, unit_wt: row?.unit_wt ?? l.unit_wt ?? null, qty: q, status: 'pending', created_by_name: myName() });
  await notify('storekeeper', `🏬 ${pr.pr_no} ${pr.project_no || ''}: ${L('من المخزن', 'from the store')} ${fmt(q)} × ${l.descr || l.code} — ${L('اصرفه / حوّله للمشروع', 'issue / transfer it to the project')}`, { project_no: pr.project_no, kind: 'store' });
  await notify(['pm', 'dept:fabrication'], `📦 ${pr.project_no || ''}: ${fmt(q)} × ${l.descr || l.code} ${L('جاهز من ستوك رافكو (مش هيتشتري)', 'ready from RAFCO stock (not bought)')}`, { project_no: pr.project_no, kind: 'store' });
  await logEvent({ pcode: pr.project_no }, 'note', `${pr.pr_no}: ${L('من المخزن', 'from the store')} ${fmt(q)} × ${l.descr || l.code}`);
  l.store_qty = nz(l.store_qty) + q; stock[l.code] = have - q; return true;
}
async function poLowestPrices(md) {
  const ins = $$('input[data-pr]', md).filter(x => String(x.value).trim() === ''); if (!ins.length) return toast(L('كل البنود ليها سعر', 'Every line already has a price'));
  const tk = toast(L('بجيب أقل سعر اتدفع…', 'Getting the lowest prices paid…')); const none = [];
  for (const x0 of ins) { const i = x0.dataset.pr, x = $(`input[data-pr="${i}"]`, md); if (!x || String(x.value).trim() !== '') continue; const tr = x.closest('tr');
    const code = tr?.dataset.code || '', descr = tr?.dataset.descr || tr?.children[1]?.textContent?.trim() || '';
    try { const rows = (await priceHistory(code, descr)).filter(r => nz(r.price) > 0); if (!rows.length) { none.push(descr || code); continue; }
      const best = rows.reduce((a, r) => nz(r.price) < nz(a.price) ? r : a); x.value = String(best.price); x.title = `${L('من أقل سعر سابق', 'from the lowest earlier price')}: ${best.supplier || ''} ${best.po_no || ''} ${String(best.po_date || '').slice(0, 10)}`; x.dispatchEvent(new Event('change')); }
    catch (e) { none.push(descr || code); } }
  tk?.remove?.(); toast(none.length ? `${L('ملهمش أسعار قبل كده', 'No earlier prices for')}: ${none.slice(0, 6).join('، ')}${none.length > 6 ? '…' : ''}` : L('اتحط أقل سعر اتدفع لكل البنود — تقدر تعدّله', 'The lowest price paid is in every line — editable'), !!none.length);
}
{ const base = prToPo; prToPo = async function (pr, lines, stock = {}) {
    const r = await base(pr, lines, stock); const md = $$('.modal-bg').pop(); if (!md || !RF36_PO_RE.test($('.modal-h', md)?.textContent || md.textContent.slice(0, 200))) return r;
    const tb = $('.tbl-wrap table.lines tbody', md); if (!tb) return r;
    const deco = () => { [...tb.children].forEach((tr, i) => { const l = lines[i]; if (!l) return; tr.dataset.code = l.code || ''; tr.dataset.descr = l.descr || '';
        const need = Math.max(0, nz(l.ordered) - nz(l.store_qty)); if (!(nz(stock[l.code]) > 0 && need > 0) || $('.n96-tk', tr)) return;
        const td = tr.children[1]; td?.insertAdjacentHTML('beforeend', ` <button type="button" class="btn ghost sm n96-tk" title="${esc(L('خد الكمية من مخزن رافكو بدل ما تتشتري', 'Take it from RAFCO stock instead of buying it'))}">📦 ${L('خد من المخزن', 'Take from store')}</button>`);
        $('.n96-tk', tr).onclick = async ev => { ev.preventDefault(); try { if (await poTakeStock(pr, lines, stock, i)) { md.remove(); prToPo(pr, lines, stock); } } catch (e) { fail(e); } }; }); };
    deco(); new MutationObserver(deco).observe(tb, { childList: true });
    const tw = $('.tbl-wrap', md); if (tw && !$('#n97-lo', md)) { tw.insertAdjacentHTML('beforebegin', `<div style="margin:6px 0"><button type="button" class="btn ghost sm" id="n97-lo">💲 ${L('أقل سعر اتدفع لكل البنود', 'Lowest price paid for every line')}</button> <span class="muted" style="font-size:12px">${L('بيملا البنود اللي سعرها فاضي بس — وكله يتعدّل بإيدك', 'fills only empty prices — all editable')}</span></div>`);
      $('#n97-lo', md).onclick = () => poLowestPrices(md).catch(fail); }
    return r; }; }
// the price-history window: click a row → that price goes into the line you came from
let N97_INP = null;
document.addEventListener('focusin', e => { const x = e.target; if (x instanceof HTMLInputElement && x.matches('[data-pr]')) N97_INP = x; }, true);
{ const base = showPriceHistory; showPriceHistory = async function (code, descr) {
    const inp = N97_INP && document.body.contains(N97_INP) ? N97_INP : null; await base(code, descr); if (!inp) return;
    const box = $$('.modal-b').pop(); const rows = $$('table.lines tbody tr', box); if (!rows.length) return;
    rows.forEach(tr => { const p = nz(String(tr.children[5]?.textContent || '').replace(/[^\d.]/g, '')); if (!(p > 0)) return; tr.style.cursor = 'pointer'; tr.title = L('دوس عشان تحط السعر ده في البند', 'Click to use this price in the line');
      if (tr.style.background) tr.children[5].insertAdjacentHTML('beforeend', ` <button type="button" class="btn green sm">${L('استخدم ده', 'Use it')}</button>`);
      tr.onclick = () => { if (!document.body.contains(inp)) return; inp.value = String(p); inp.dispatchEvent(new Event('change')); $$('.modal-bg').pop()?.remove(); toast(L('اتحط السعر — تقدر تعدّله', 'Price set — editable')); }; });
    box.insertAdjacentHTML('beforeend', `<p class="muted" style="font-size:12px">${L('دوس على أي صف عشان سعره يتحط في البند', 'Click any row to put its price in the line')}</p>`); }; }

// substitute: a clearer message when the description did not change
document.addEventListener('click', e => { const b = e.target.closest?.('#sb-ok'); if (!b) return; const md = b.closest('.modal-bg'), d = $('#sb-d', md), t = $('.modal-h', md)?.textContent || '';
  if (d && t.includes(d.value.trim()) && d.value.trim()) { e.stopImmediatePropagation(); e.preventDefault(); toast(L('البديل لازم يبقى صنف مختلف — لو الصنف نفسه موجود في المخزن استخدم "📦 خد من المخزن"', 'The substitute must be a different item — if this item is in the store use "📦 Take from store"'), true); } }, true);

// ======================================================================
//  N78: a call note can be put on ANY job — projects AND RFQs still in estimation (job no + client), with search
// ======================================================================
{ const base = callNote; callNote = function (ctx, after) { if (!ctx.project_no && S.page === 'rfq' && S.curRfq?.pcode) ctx = { ...ctx, project_no: S.curRfq.pcode };
    const r = base(ctx, after); const s = $$('#cn-p').pop(); if (s && typeof pjSelectUpgrade === 'function') pjSelectUpgrade(s, ctx.project_no || '').catch(console.warn); return r; }; }
// the calls of an RFQ, from its screen (projects already have the 📞 tab)
async function rfqCalls(code) {
  const m = modal({ wide: true, title: `📞 ${L('المكالمات', 'Calls')} — ${code}`, body: `<div style="margin-bottom:8px"><button class="btn ghost sm" id="rc-new">+ ${L('مكالمة', 'Call')}</button></div><div id="rc-g"><div class="loading">…</div></div>` });
  const draw = async () => callGrid($('#rc-g', m.el), await callRows(code));
  $('#rc-new', m.el).onclick = () => { const n = prompt2(L('رقم التليفون', 'Phone number'), ''); Promise.resolve(n).then(v => { if (v) callNote({ number: v, contact_name: '', project_no: code }, draw); }); };
  await draw();
}
{ const base = openRfq; openRfq = async function (id, tab) { await base(id, tab); const r = S.curRfq; const h = $('#page .page-head'); if (!r?.pcode || !h || $('#rcl-btn')) return;
    h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="rcl-btn">📞 ${L('المكالمات', 'Calls')}</button>`); $('#rcl-btn').onclick = () => rfqCalls(r.pcode); }; }

// ======================================================================
//  N85 + N86: project files "📑 من البرنامج" also hold the client comments log and the chats; a 💬 chat on every order
// ======================================================================
const N85_CODE = { A: L('Code A — معتمد نهائي', 'Code A — approved'), B: L('Code B — معتمد بملاحظات', 'Code B — approved with comments'), C: L('Code C — رجعت بملاحظات', 'Code C — returned with comments') };
async function commentsLogHtml(pno, stage) {
  const jobs = await fetchAll(() => S.sb.from('eng_jobs').select('*').eq('project_no', pno).eq('stage', stage).order('phase').order('rev')).catch(() => []);
  const ids = jobs.map(j => j.id), fs = ids.length ? await fetchAll(() => S.sb.from('project_files').select('job_id,name,kind').in('job_id', ids).in('kind', ['approval', 'client_comments'])).catch(() => []) : [];
  const rows = jobs.filter(j => j.client_code || j.client_comments).map(j => `<tr><td>P${j.phase || 1}${j.part ? ' ' + esc(j.part) : ''}</td><td>Rev${revS(j.rev)}</td><td>${esc(String(j.coded_at || '').slice(0, 10))}</td>
      <td><b>${esc(N85_CODE[j.client_code] || j.client_code || '—')}</b></td><td style="white-space:pre-wrap">${esc(j.client_comments || '')}</td><td>${fs.filter(f => f.job_id === j.id).map(f => esc(String(f.name).split('/').pop())).join('<br>') || '—'}</td></tr>`).join('');
  return `<h2 style="margin:0 0 6px">${L('سجل ملاحظات العميل', 'Client comments log')} — ${esc(pno)} — ${esc(L(STAGES[stage].ar, STAGES[stage].en))}</h2>
    <table class="pt"><thead><tr><th>Phase</th><th>Rev</th><th>${L('التاريخ', 'Date')}</th><th>${L('الكود', 'Code')}</th><th>${L('الملاحظات', 'Comments')}</th><th>${L('الملفات', 'Files')}</th></tr></thead><tbody>${rows || `<tr><td colspan="6">${L('لسه مفيش أكواد متسجلة', 'No codes recorded yet')}</td></tr>`}</tbody></table>`;
}
async function chatLogHtml(t) {
  const ms = await fetchAll(() => S.sb.from('chat_messages').select('*').eq('thread_id', t.id).order('id')).catch(() => []);
  return `<h2 style="margin:0 0 6px">💬 ${esc(t.title || t.ref_type)} — ${esc(t.project_no || '')}</h2><table class="pt"><tbody>${ms.map(m => `<tr><td class="num" style="white-space:nowrap">${esc(dtL(m.created_at))}</td><td><b>${esc(m.by_name || '')}</b></td><td style="white-space:pre-wrap">${esc(m.body || '📎')}</td></tr>`).join('') || `<tr><td>${L('مفيش رسايل', 'No messages')}</td></tr>`}</tbody></table>`;
}
{ const base = pdVirtual; pdVirtual = async function (pno) {
    const out = await base(pno), own = pdMyFolders(), see = k => !own || own.has(k);
    for (const st of ['design', 'detailing']) if (see(st) || see('pm') || isAdm() || can.pm?.()) {
      const n = (await S.sb.from('eng_jobs').select('id', { count: 'exact', head: true }).eq('project_no', pno).eq('stage', st).not('client_code', 'is', null)).count || 0;
      if (n) out.push({ v: 'ccl', folder: '📝 ' + L('سجل ملاحظات العميل', 'Client comments log'), no: L(STAGES[st].ar, STAGES[st].en), date: '', st: `${n} ${L('كود', 'codes')}`, open: async () => printDoc(await commentsLogHtml(pno, st), `${pno} - ${STAGES[st].en} - Client Comments Log`) }); }
    const ts = await fetchAll(() => S.sb.from('chat_threads').select('*').eq('project_no', pno).order('id')).catch(() => []);
    ts.forEach(t => out.push({ v: 'chat', folder: '💬 ' + L('المحادثات', 'Chats'), no: t.title || t.ref_type, date: String(t.created_at || '').slice(0, 10), st: t.locked ? '🔒' : '', open: async () => printDoc(await chatLogHtml(t), `${pno} - Chat - ${t.title || t.id}`) }));
    return out; }; }
const N86_TO = { design: ['dept:design'], detailing: ['dept:detailing'], procurement: ['procurement', 'dept:procurement'], fabrication: ['dept:fabrication', 'fabrication'], installation: ['dept:installation', 'installation'] };
{ const base = stageTab; stageTab = async function (B, p, stage, o, prog, after) { await base(B, p, stage, o, prog, after);
    if (!o?.id || $('[data-ochat]', B)) return; const head = $('.card', B); const grow = head && $('.grow', head); if (!grow) return;
    const title = `${L(STAGES[stage].ar, STAGES[stage].en)} — ${p.project_no}${o.title ? ' — ' + o.title : ''}`;
    grow.insertAdjacentHTML('afterend', `<button class="btn ghost" data-ochat title="${esc(L('محادثة على الأوردر ده مع القسم والمهندس المسؤول — بتتحفظ على المشروع', 'Chat on this order with the department and the engineer — kept on the project'))}">💬 ${L('محادثة الأوردر', 'Order chat')}<span class="n86-n"></span></button>`);
    $('[data-ochat]', B).onclick = async () => { const to = [...(N86_TO[stage] || [])]; const js = (prog?.jobs || []).filter(j => j.stage === stage && j.assignee && j.status !== 'cancelled').map(j => 'user:' + j.assignee); [...new Set(js)].forEach(x => to.push(x));
      openChat({ type: 'order', id: o.id, title: '📋 ' + title, pno: p.project_no, to }); };
    try { const { data: t } = await S.sb.from('chat_threads').select('id').eq('ref_type', 'order').eq('ref_id', String(o.id)).maybeSingle(); if (t) { const u = await chatUnread([t.id]); const n = u[t.id] || 0; if (n) $('.n86-n', B).innerHTML = ` <span class="pill out">${n}</span>`; } } catch (e) { /* */ }
  }; }

// ======================================================================
//  N90: the IFC of the SHOP detailing goes to the site when the PM approves it (like the erection package)
// ======================================================================
function n90Note(title) { return new Promise(res => { const m = modal({ title, body: `<div class="field"><label>${L('ملاحظة للموقع (اختياري)', 'Note to the site (optional)')}</label><input id="n90-n"></div>`,
    foot: `<button class="btn green" id="n90-ok">✔ ${L('اعتماد للتركيب', 'Approve for the site')}</button>`, onClose: () => res(null) });
  $('#n90-ok', m.el).onclick = () => { const v = $('#n90-n', m.el).value.trim(); m.el.remove(); res(v); }; }); }
// (also fixes the old one: an empty note used to cancel the approval)
pmErecOk = async function (p, j, after) {
  const n = await n90Note(`📐 ${p.project_no} — ${L('رسومات التركيب', 'Erection package')} P${j.phase || 1} Rev${revS(j.rev)}`); if (n === null) return;
  const { error } = await S.sb.from('eng_jobs').update({ status: 'approved', pm_ok_at: new Date().toISOString(), pm_ok_by_name: myName(), pm_note: n || null }).eq('id', j.id); if (error) return fail(error);
  await logEvent({ pcode: p.project_no }, 'order:detailing:approved', `📐 ${L('رسومات التركيب اتعتمدت للموقع', 'erection package approved for the site')} P${j.phase || 1} Rev${revS(j.rev)}${n ? ' — ' + n : ''}`);
  toast(L('اتعتمدت ✔ — بتوصل للموقع أول ما أمر التركيب يكون مفتوح', 'Approved ✔ — it reaches the site once the installation order is open')); refreshInbox(); if (after) after();
};
async function pmIfcOk(p, j, after) {
  const n = await n90Note(`🧊 ${p.project_no} — ${L('موديل IFC للتركيب', 'IFC model for the site')} P${j.phase || 1} Rev${revS(j.rev)}`); if (n === null) return;
  const { error } = await S.sb.from('eng_jobs').update({ pm_ok_at: new Date().toISOString(), pm_ok_by_name: myName(), pm_note: n || null }).eq('id', j.id); if (error) return fail(error);
  await logEvent({ pcode: p.project_no }, 'order:detailing:ifc_site', `🧊 IFC P${j.phase || 1} Rev${revS(j.rev)} ${L('اتعتمد للموقع', 'approved for the site')}${n ? ' — ' + n : ''}`);
  toast(L('اتعتمد ✔ — الموديل بيوصل للموقع في تاب رسومات التركيب', 'Approved ✔ — the model reaches the site in the erection tab')); refreshInbox(); if (after) after();
}
const n90Ifc = fs => fs.filter(f => f.kind === 'ifc' || VIEW_EXT(String(f.name || '').split('/').pop()) === 'ifc');
{ const base = pmJobs; pmJobs = function (el, p, stage, jobs, after) { base(el, p, stage, jobs, after);
    if (stage !== 'detailing' || !can.pm()) return;
    const cand = (jobs || []).filter(j => j.part !== 'erec' && !j.pm_ok_at && ['released', 'sent', 'approved'].includes(j.status));
    Promise.all(cand.map(async j => ({ j, n: n90Ifc(await jobFiles(j.id)).length }))).then(xs => { xs = xs.filter(x => x.n); if (!xs.length || !el.isConnected) return;
      el.insertAdjacentHTML('beforeend', `<div class="n90-box" style="margin-top:6px">${xs.map(({ j }) => `<button class="btn green sm" data-n90="${j.id}">🧊 ${L('اعتماد الـ IFC للتركيب', 'Approve the IFC for the site')} — P${j.phase || 1} Rev${revS(j.rev)}</button>`).join(' ')}</div>`);
      $$('[data-n90]', el).forEach(b => b.onclick = () => pmIfcOk(p, cand.find(j => j.id === Number(b.dataset.n90)), after)); }).catch(console.warn); }; }
{ const base = instErecTab; instErecTab = async function (pno, box) { await base(pno, box);
    const ok = (await S.sb.from('project_orders').select('id').eq('project_no', pno).eq('stage', 'installation').neq('status', 'cancelled').limit(1)).data?.length; if (!ok) return;
    const js = await fetchAll(() => S.sb.from('eng_jobs').select('*').eq('project_no', pno).eq('stage', 'detailing').neq('part', 'erec').not('pm_ok_at', 'is', null).order('phase').order('rev', { ascending: false })).catch(() => []);
    const js2 = js.concat(await fetchAll(() => S.sb.from('eng_jobs').select('*').eq('project_no', pno).eq('stage', 'detailing').is('part', null).not('pm_ok_at', 'is', null).order('phase').order('rev', { ascending: false })).catch(() => [])).sort((a, b) => (a.phase || 1) - (b.phase || 1) || nz(b.rev) - nz(a.rev));
    if (!js2.length) return; const phases = [...new Set(js2.map(j => j.phase || 1))].sort((a, b) => a - b); const files = {}; for (const j of js2) files[j.id] = n90Ifc(await jobFiles(j.id));
    if ($('.empty', box) && box.children.length === 1) box.innerHTML = '';
    box.insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">🧊 ${L('موديلات الديتيلنج (IFC)', 'Detailing models (IFC)')}</h3>${phases.map(ph => { const all = js2.filter(j => (j.phase || 1) === ph), cur = all[0];
        return `<div style="margin:6px 0"><b>Phase ${ph} — Rev${revS(cur.rev)}</b> <span class="pill in">${L('الساري', 'Current')}</span> ${(files[cur.id] || []).map((f, i) => `<button class="btn green sm" data-n90v="${cur.id}:${i}">🧊 ${L('افتح الموديل 3D', 'Open the 3D model')}</button>`).join(' ')}
          ${cur.pm_note ? `<span class="muted">💬 ${esc(cur.pm_note)}</span>` : ''}${all.length > 1 ? `<div class="muted" style="font-size:12px">${all.slice(1).map(o => `⛔ Rev${revS(o.rev)} ${L('ملغية', 'superseded')}`).join(' · ')}</div>` : ''}</div>`; }).join('')}</div>`);
    $$('[data-n90v]', box).forEach(b => b.onclick = () => { const [id, i] = b.dataset.n90v.split(':').map(Number); const f = files[id][i]; ifcView({ ...f, name: String(f.name).split('/').pop(), path: fileRef(f) }, { pno, job: js2.find(j => j.id === id) }); }); }; }

// ======================================================================
//  N82 (6): AutoCAD viewer runs on its own page (viewer/cad.html) — the app's CSP blocks the 'eval' its library needs
// ======================================================================
function cadFrame(container) {
  return new Promise((res, rej) => {
    const f = document.createElement('iframe'); f.src = 'viewer/cad.html'; f.style.cssText = 'border:0;width:100%;height:100%;display:block'; f.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    let n = 0; const wait = {}, on = {}; const lis = ev => { if (ev.source !== f.contentWindow) return; const d = ev.data || {}; if (!d.rcad) return;
      if (d.hello) return res(api); if (d.progress && on.progress) return on.progress(d.progress); if (d.measure && on.measure) return on.measure(d.measure);
      const w = wait[d.id]; if (!w) return; delete wait[d.id]; d.err ? w[1](new Error(d.err)) : w[0](d.data); };
    window.addEventListener('message', lis);
    const call = (op, a = {}, tr) => new Promise((ok, no) => { const id = ++n; wait[id] = [ok, no]; f.contentWindow.postMessage({ rcad: 1, id, op, ...a }, '*', tr || []); });
    const api = { call, on, frame: f, close: () => { window.removeEventListener('message', lis); f.remove(); } };
    setTimeout(() => rej(new Error(L('العارض ما فتحش', 'The viewer did not open'))), 20000);
    container.innerHTML = ''; container.appendChild(f);
  });
}
cadView = async function (row, ctx = {}) {
  const V = viewerShell(`📐 ${row.name}`);
  try { V.msg(L('بيحمّل العارض…', 'Loading the viewer…')); const bytes = await viewerBytes(row, V.msg);
    const host = document.createElement('div'); host.style.cssText = 'position:absolute;inset:0'; V.stage.appendChild(host);
    const F = await cadFrame(host); F.on.progress = t => V.msg(t); V.msg(L('بيفتح اللوحة…', 'Opening the drawing…'));
    const u8 = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes); const info = await F.call('open', { bytes: u8, name: row.name }); V.msg('');
    V.bg._dispose = () => { F.call('dispose').catch(() => {}); F.close(); };
    V.tools.innerHTML = `<input type="search" class="vw-q" placeholder="${L('دوّر في الكلام… RF5 أو C-3', 'Find text… RF5 or C-3')}"><button class="btn ghost sm vw-prev">‹</button><span class="vw-n muted"></span><button class="btn ghost sm vw-next">›</button>
      <button class="btn ghost sm vw-fit">⤢ ${L('الكل', 'Fit')}</button><button class="btn ghost sm vw-ms">📏 ${L('قياس', 'Measure')}</button><button class="btn ghost sm vw-ly">☰ ${L('الليرات', 'Layers')}</button>
      ${(info.layouts || []).length > 1 ? `<select class="vw-lo">${info.layouts.map(n => `<option>${esc(n)}</option>`).join('')}</select>` : ''}<button class="btn ghost sm vw-pdf">🖨 PDF</button><button class="btn ghost sm vw-dl">⬇ ${L('الأصلي', 'Original')}</button>${drvA(row.path || fileRef(row))}`;
    $('.vw-fit', V.tools).onclick = () => F.call('fit'); $('.vw-dl', V.tools).onclick = () => downloadPath(row.path, row.name);
    $('.vw-pdf', V.tools).onclick = async () => { const url = await F.call('snapshot'); printPages(`<div style="text-align:center"><img src="${url}" style="max-width:100%;max-height:250mm"></div>`, row.name.replace(/\.\w+$/, '') + '.pdf', { lh: false }); };
    $('.vw-lo', V.tools)?.addEventListener('change', e => F.call('layout', { name: e.target.value }));
    let n = 0, hi = 0; const goHit = () => { if (!n) { $('.vw-n', V.tools).textContent = L('مفيش', 'none'); return; } hi = (hi + n) % n; $('.vw-n', V.tools).textContent = `${hi + 1} / ${n}`; F.call('zoom', { i: hi }); };
    let qt; $('.vw-q', V.tools).oninput = e => { clearTimeout(qt); qt = setTimeout(async () => { const q = e.target.value.trim(); n = await F.call('find', { q }); hi = 0; if (q) goHit(); else $('.vw-n', V.tools).textContent = ''; }, 300); };
    $('.vw-prev', V.tools).onclick = () => { hi--; goHit(); }; $('.vw-next', V.tools).onclick = () => { hi++; goHit(); };
    F.on.measure = r => { V.card.innerHTML = `<div class="vw-ch"><b>📏 ${fmt(r.d, 1)}</b> <span class="muted">(Δx ${fmt(r.dx, 1)} — Δy ${fmt(r.dy, 1)})</span></div>`; V.card.classList.remove('hidden'); };
    $('.vw-ms', V.tools).onclick = async e => { const on = await F.call('measure'); e.target.classList.toggle('on', !!on); };
    $('.vw-ly', V.tools).onclick = async () => { const ls = await F.call('layers'); V.card.innerHTML = `<div class="vw-ch"><b>☰ ${L('الليرات', 'Layers')}</b><span class="grow"></span><span class="vw-cx">✕</span></div><div class="vw-ls">${ls.map((l, i) => `<label class="chk"><input type="checkbox" data-ly="${i}" ${l.on !== false ? 'checked' : ''}> ${esc(l.name)}</label>`).join('')}</div>`;
      V.card.classList.remove('hidden'); $('.vw-cx', V.card).onclick = () => V.card.classList.add('hidden'); $$('[data-ly]', V.card).forEach(c => c.onchange = () => F.call('layer', { name: ls[Number(c.dataset.ly)].name, on: c.checked })); };
  } catch (e) { V.msg('⚠ ' + (e.message || e) + ' — ' + L('تقدر تنزّل الملف الأصلي وتفتحه في أوتوكاد', 'you can download the original and open it in AutoCAD')); console.error(e);
    V.tools.innerHTML = `<button class="btn ghost sm">⬇ ${L('الأصلي', 'Original')}</button>${drvA(row.path || fileRef(row))}`; $('button', V.tools).onclick = () => downloadPath(row.path, row.name); }
};
// the engine's light 3D view (.glb) of a 3D model .dxf / .ifc
async function glbView(row, ctx = {}) {
  const V = viewerShell(`🧊 ${row.name}`);
  try { V.msg(L('بيحمّل العارض…', 'Loading the viewer…'));
    if (!window.RGlb) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'viewer/glbview.js'; s.onload = res; s.onerror = () => rej(new Error(L('العارض مش موجود في النسخة دي', 'The viewer is missing in this version'))); document.head.appendChild(s); });
    const bytes = await viewerBytes(row, V.msg); const v = await window.RGlb.open(V.stage, bytes); V.msg(''); V.bg._dispose = () => v.dispose();
    V.tools.innerHTML = `<button class="btn ghost sm vw-fit">⤢ ${L('الكل', 'Fit')}</button><button class="btn ghost sm vw-ly">☰ ${L('الليرات', 'Layers')}</button>${ctx.original ? `<button class="btn ghost sm vw-dl">⬇ ${L('الأصلي', 'Original')} (${esc(ctx.original.name.split('.').pop())})</button>` : ''}`;
    $('.vw-fit', V.tools).onclick = () => v.fit(); if (ctx.original) $('.vw-dl', V.tools).onclick = () => ctx.original.download();
    $('.vw-ly', V.tools).onclick = () => { const ls = v.layers(); V.card.innerHTML = `<div class="vw-ch"><b>☰ ${L('الليرات', 'Layers')}</b><span class="grow"></span><span class="vw-cx">✕</span></div><div class="vw-ls">${ls.map((l, i) => `<label class="chk"><input type="checkbox" data-ly="${i}" ${l.on ? 'checked' : ''}> ${esc(l.name)}${l.n ? ` <span class="muted">(${l.n})</span>` : ''}</label>`).join('')}</div>`;
      V.card.classList.remove('hidden'); $('.vw-cx', V.card).onclick = () => V.card.classList.add('hidden'); $$('[data-ly]', V.card).forEach(c => c.onchange = () => v.layer(ls[Number(c.dataset.ly)].name, c.checked)); };
  } catch (e) { V.msg('⚠ ' + (e.message || e)); console.error(e); }
}

// ======================================================================
//  N82: engine 1.0.1 — mezzanine beside the building, stairs, JSON tables, the preview's design result, glb views
// ======================================================================
if (typeof RF75_TBL !== 'undefined') {
  RF75_TBL.mezzanine.cols.splice(0, 0, ['where', L('المكان', 'Where'), 'l:frame,inside,beside', 'frame']);
  RF75_TBL.mezzanine.cols.push(['side', L('الجنب (برة)', 'Side (beside)'), 'l:,right,left,front,back', ''], ['gap', L('البعد عن المبنى م', 'Gap m'), 't', ''], ['offset', L('الإزاحة على الحيطة م', 'Offset m'), 't', ''],
    ['width', L('العرض م', 'Width m'), 't', ''], ['length', L('الطول م', 'Length m'), 't', ''], ['stair_type', L('نوع السلم', 'Stair type'), 'l:AUTO,Straight,L,U,3 flights', 'AUTO'], ['stair_w', L('عرض السلم م', 'Stair width m'), 't', '1.2']);
  RF75_TBL.mezzanine.note = L('المكان: frame = على أعمدة الفريم · inside = جوه المبنى بأعمدته · beside = برة جنب المبنى (الجنب + البعد + الإزاحة + العرض + الطول). المسافات العرضية من الحيطة A. السلم: خطوط الباكية زي 3-4 أو none.', 'Where: frame = on the frame columns · inside = inside the building, own columns · beside = outside next to the building (side + gap + offset + width + length). Cross distances from wall A. Stair: bay lines like 3-4, or none.');
  RF75_TBL.attachments.cols[0][2] = 'l:canopy,parapet,fascia,lean-to,leanto';
  RF75_MZ.push(['stair_type', L('نوع السلم', 'Stair type'), '', 'l:AUTO,Straight,L,U,3 flights', 'AUTO'], ['stair_w', L('عرض السلم', 'Stair width'), 'm', 'n', 1.2]);
}
const RF36_CHANGED = new Set();
window.addEventListener('message', async ev => { const d = ev.data || {}; if (d.type !== 'rafco-frame-result' || d.status !== 'done' || !d.id) return;
  let o = ''; try { o = new URL(RF_URL()).origin; } catch (e) { /* */ } if (o && ev.origin !== o && !(ev.origin === 'null' && $$('#rf-pv').some(f => f.contentWindow === ev.source))) return;      // the 3D preview is opened without the page's own storage, so it has no origin
  const root = $('.rf'), ctx = root?._ctx; if (!ctx) return; if (d.inputs_changed) RF36_CHANGED.add(String(d.id)); else RF36_CHANGED.delete(String(d.id));
  rf75Save(ctx, { job: d.id, at: d.at || new Date().toISOString(), edited: false, ...(d.kind === 'mezz' ? { mode: 'mezz' } : {}) });
  try { const j = await rfGet('/jobs/' + d.id); if (j?.status === 'done') rfResult(root, ctx, j); } catch (e) { console.warn(e); } });
{ const base = rfResult; rfResult = function (root, ctx, j) { base(root, ctx, j); if (!RF_NEW) return; const out = $('#rf-out', root); if (!out) return; const res = j.result || {}, s = res.summary || {};
    if (RF36_CHANGED.has(String(j.id))) { const a = $('#rf-apply', root); if (a) { a.disabled = true; a.title = L('البيانات اتغيرت بعد التصميم ده — صمّم تاني', 'Fields changed after this design — run it again'); }
      out.insertAdjacentHTML('afterbegin', `<div class="msg neg">⚠ ${L('البيانات اتغيرت في المعاينة بعد التصميم ده — صمّم تاني قبل ما تحط الأوزان في التسعير', 'The fields changed in the preview after this design — run it again before applying to pricing')}</div>`); }
    const mb = s.mezz_beside || []; if (mb.length) { const first = $('.rf75-card', out) || $('.ai-box', out);
      const html = `<div class="panel wide rf75-card"><h4>🪜 ${L('ميزانين جنب المبنى (برة)', 'Mezzanine beside the building')}</h4>${rf75T([L('المبنى', 'Building'), L('الصف', 'Row'), L('الجنب', 'Side'), L('البعد م', 'Gap m'), L('الإزاحة م', 'Offset m'), 'kg', L('السلم', 'Stair')],
        mb.map(x => `<tr><td>${esc(x.building ?? '')}</td><td>${esc(x.row ?? '')}</td><td>${esc(x.side || '')}</td><td class="num">${fmt(x.gap, 2)}</td><td class="num">${fmt(x.offset, 2)}</td><td class="num"><b>${fmt(x.total_kg)}</b></td><td>${x.mezzanine?.stair ? esc(`${x.mezzanine.stair.type || ''} ${x.mezzanine.stair.flights || ''}×`) : '—'}</td></tr>`))}
        <div class="muted">${L('وزنه بيتحسب لوحده — راجعه في التسعير كسطر مستقل.', 'Its weight counts on its own — check it in the pricing as its own line.')}</div></div>`;
      first ? first.insertAdjacentHTML('beforebegin', html) : out.insertAdjacentHTML('beforeend', html); }
    // stairs inside the mezzanine card
    const items = (s.mezzanine?.items || (s.mezzanine ? [s.mezzanine] : [])).filter(i => i && i.stair && typeof i.stair === 'object');
    if (items.length) $$('.rf75-card', out).find(c => /ميزانين|Mezzanine/.test(c.querySelector('h4')?.textContent || ''))?.insertAdjacentHTML('beforeend', rf75T([L('السلم', 'Stair'), L('النوع', 'Type'), L('القلبات', 'Flights'), L('الدرجات', 'Risers'), L('القايم / النايم mm', 'Riser / going mm'), L('العرض م', 'Width m'), L('الستيرنجر', 'Stringer'), L('كمرة البسطة', 'Landing beam'), L('العمود', 'Post'), 'UR', 'kg'],
      items.map(i => { const t = i.stair; return `<tr><td>${esc(i.tag || '')}</td><td>${esc(t.type || '')}</td><td class="num">${fmt(t.flights)}</td><td class="num">${fmt(t.risers)}</td><td class="num">${fmt(t.riser_mm)} / ${fmt(t.going_mm)}</td><td class="num">${fmt(t.width, 2)}</td><td class="ltr">${esc(t.stringer || '')}</td><td class="ltr">${esc(t.landing_beam || '')}</td><td class="ltr">${esc(t.post || '')}</td><td class="num">${rf75Ur(t.ur)}</td><td class="num">${fmt(t.kg)}</td></tr>`; })));
    // a 3D model .dxf / .ifc with a light view (.glb) opens in the 3D view; the original stays downloadable
    const files = (res.files || []).filter(f => f.kind !== 'results').concat((res.files || []).filter(f => f.kind === 'results'));
    $$('[data-rfd]', out).forEach(a => { const f = files[+a.dataset.rfd]; if (!f || !f.view) return; const td = a.closest('td'); $$('[data-rf75v]', td).forEach(x => x.remove());
      td.insertAdjacentHTML('beforeend', ` · <a class="link" data-glb>🧊 ${L('افتح 3D', 'Open 3D')}</a>`);
      $('[data-glb]', td).onclick = async () => { try { const b = await rfBlob(j.id, f.view); glbView({ name: f.view, _bytes: new Uint8Array(await b.arrayBuffer()) }, { original: { name: f.name, download: () => a.click() } }); } catch (e) { fail(e); } }; });
  }; }

// ======================================================================
//  N83: back on the design tab while the engine is still designing → "still designing…" and the result shows when it ends
// ======================================================================
{ const base = rfTab; rfTab = async function (el, ctx) { await base(el, ctx); if (!RF_NEW) return; const R = ctx.est().inputs?._rframe || {}; if (!R.job) return;
    try { const j = await rfGet('/jobs/' + R.job); if (j && ['queued', 'running'].includes(j.status)) { const root = $('.rf', el) || el; toast(L('⏳ التصميم لسه شغال على المحرك — النتيجة هتظهر هنا أول ما يخلص', '⏳ The engine is still designing — the result shows here when it ends')); rfPoll(root, ctx, R.job); } } catch (e) { /* engine off */ } }; }

// ======================================================================
//  N80: RAFCO AI reads Word (.docx) and Excel / CSV files too — as text next to the PDFs and images
// ======================================================================
async function aiFileText(x) {
  const n = x.name || '';
  if (/\.docx$/i.test(n)) { await needZip(); const z = new PizZip(new Uint8Array(await x.blob.arrayBuffer())); const xml = z.file('word/document.xml')?.asText() || '';
    return xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n').trim(); }
  if (/\.(xlsx?|csv)$/i.test(n)) { await needXlsx(); const wb = XLSX.read(new Uint8Array(await x.blob.arrayBuffer()), { type: 'array' });
    return wb.SheetNames.slice(0, 6).map(sn => `## ${sn}\n` + XLSX.utils.sheet_to_csv(wb.Sheets[sn]).split('\n').filter(l => l.replace(/,/g, '').trim()).slice(0, 400).join('\n')).join('\n\n'); }
  return '';
}
{ const base = aiRead; aiRead = async function (kind, items, hint) {
    const media = [], texts = [];
    for (const x of items || []) { if (/\.(docx|xlsx?|csv)$/i.test(x.name || '')) { try { const t = await aiFileText(x); if (t) texts.push(`===== FILE: ${x.name} =====\n${t.slice(0, 60000)}`); } catch (e) { console.warn(x.name, e); } } else media.push(x); }
    if (!texts.length) return base(kind, items, hint);
    const h = [hint || '', 'CLIENT FILES AS TEXT (Word / Excel):', texts.join('\n\n').slice(0, 150000)].filter(Boolean).join('\n\n');
    if (!media.length) { const blob = new Blob([texts.join('\n\n')], { type: 'text/plain' }); try { const pdf = await textToPdfBlob(texts.join('\n\n')); if (pdf) media.push({ blob: pdf, name: 'client_text.pdf' }); } catch (e) { /* */ } if (!media.length) return { found: false, notes: 'unsupported' }; }
    return base(kind, media, h); }; }
// a Word / Excel-only RFQ still needs one file for the AI call: a plain PDF of the text (jsPDF-free, minimal PDF writer)
async function textToPdfBlob(txt) {
  const lines = txt.replace(/[^\x20-\x7E\n\t]/g, '?').split('\n').flatMap(l => l.match(/.{1,110}/g) || ['']).slice(0, 3000), per = 70, pages = [];
  for (let i = 0; i < lines.length; i += per) pages.push(lines.slice(i, i + per));
  const esc2 = s => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); const objs = []; const add = s => { objs.push(s); return objs.length; };
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'); const kids = []; const pagesId = objs.length + 1 + pages.length * 2; 
  for (const pg of pages) { const st = 'BT /F1 9 Tf 30 810 Td 11 TL ' + pg.map(l => `(${esc2(l)}) '`).join(' ') + ' ET'; const c = add(`<< /Length ${st.length} >>\nstream\n${st}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${c} 0 R >>`)); }
  add(`<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`); const cat = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  let out = '%PDF-1.4\n'; const xref = []; objs.forEach((o, i) => { xref.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xs = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + xref.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${xs}\n%%EOF`;
  return new Blob([out], { type: 'application/pdf' });
}

// ======================================================================
//  N102: the production material request comes from the plan — nesting first, else the part list (+8 %), else the PO / PR lines
// ======================================================================
// a PO / PR line is a plate, a hot-rolled profile, or something else (consumables, paint…) that the plan never replaces
const mqIsPl = c => /plate|sheet|\bpl\s?\d/i.test(`${c.type || ''} ${c.descr || ''}`);
const mqIsProf = c => !mqIsPl(c) && /beam|channel|angle|tube|pipe|hollow|shs|rhs|chs|\bipe|\bhe[abm]\b|\bupn|\bunp|\bw\d|\bc\d|\bl\d|round bar|rod|flat bar|section|profile|purlin/i.test(`${c.type || ''} ${c.descr || ''} ${c.code || ''}`);
// 2.35.1: the plan replaces only what it covers (plates / profiles) — consumables and anything not nested stay as they are
function mqMerge(cand, src) { if (!src || !src.lines.length) return cand; const cv = src.cover || { pl: true, pr: true };
  const used = new Set(src.lines.map(l => l.po_line_id || ('pr' + l.pr_line_id)).filter(x => x && x !== 'prundefined'));
  const keep = cand.filter(c => !((cv.pl && mqIsPl(c)) || (cv.pr && mqIsProf(c))) && !used.has(c.po_line_id || ('pr' + c.pr_line_id)));
  return src.lines.concat(keep); }
async function mqPlanLines(pno, cand, done) {
  const asked = c => c.po_line_id ? done.filter(x => x.po_line_id === c.po_line_id).reduce((a, x) => a + nz(x.qty), 0) : c.pr_line_id ? done.filter(x => x.pr_line_id === c.pr_line_id).reduce((a, x) => a + nz(x.qty), 0) : 0;
  const near = (a, b) => Math.abs(nz(a) - nz(b)) < 1e-6 || (nz(a) && Math.abs(nz(a) - nz(b)) / nz(a) < 0.02);
  const isPl = c => /plate|sheet/i.test(`${c.type || ''} ${c.descr || ''}`);
  const link = (pick, extra) => { const c = cand.find(pick); return c ? { src: c.src, po_line_id: c.po_line_id, pr_line_id: c.pr_line_id, code: c.code, ref: c.ref, got: c.got, ...extra } : { src: extra.src || 'plan', got: 0, ...extra }; };
  const runs = await fetchAll(() => S.sb.from('nest_runs').select('id,kind,settings,result,created_at').eq('project_no', pno).order('id', { ascending: false })).catch(() => []);
  const rp = runs.find(r => r.kind === 'plates' && r.result?.summary?.length), rb = runs.find(r => r.kind === 'profiles' && (Array.isArray(r.result) ? r.result : r.result?.bars || []).length);
  if (rp || rb) { const out = [];
    (rp?.result.summary || []).forEach(r => { const g = r.grade || rp.settings?.grade || '', w = nz(r.w) / 1000, l = nz(r.l) / 1000;
      const x = link(c => isPl(c) && near(c.thk, r.t) && near(c.size, w) && near(c.length, l), { src: 'nest', type: 'Plate / Sheet', grade: g, thk: r.t, size: String(w), length: l, unit: 'PC', total: nz(r.n), descr: `PL${r.t} ${fmt(r.w)}×${fmt(r.l)} — ✂ NEST #${rp.id}` });
      x.left = nz(r.n) - asked(x); out.push(x); });
    (rb ? (Array.isArray(rb.result) ? rb.result : rb.result.bars) : []).forEach(r => { const kg0 = String(r.k || '').match(/\[([^\]]+)\]$/), ks = String(r.k || '').replace(/\s*\[[^\]]+\]$/, ''), km = ks.match(/^(.*?) (\S*) t([\d.]+)$/) || ks.match(/^(.*\S) (\S+)()$/), pr = km ? { type: km[1].trim(), size: km[2], thk: km[3] ? Number(km[3]) : null } : null;
      Object.entries(r.cnt || {}).forEach(([len, n]) => { const L2 = nz(len) / 1000;
        const x = link(c => !isPl(c) && pr && String(c.type || '') === pr.type && String(c.size || '') === pr.size && near(c.length, L2), { src: 'nest', type: pr?.type || '', grade: kg0?.[1] || rb.settings?.grade || '', thk: pr?.thk ?? null, size: pr?.size || '', length: L2, unit: 'PC', total: nz(n), descr: `${r.k} L${fmt(L2, 2)} m — ✂ NEST #${rb.id}` });
        x.left = nz(n) - asked(x); out.push(x); }); });
    return { kind: 'nest', lines: out, cover: { pl: !!rp, pr: !!rb } }; }
  // no nesting → the part list (latest revision) as an estimate, +8 % waste
  const its = await fetchAll(() => S.sb.from('fab_items').select('profile,material,qty,length_mm,weight_kg,rev').eq('project_no', pno).eq('kind', 'part')).catch(() => []);
  if (!its.length) return { kind: 'po', lines: [] };
  const mx = Math.max(...its.map(i => nz(i.rev))), parts = its.filter(i => nz(i.rev) === mx), pl = {}, bars = {};
  for (const p of parts) { const q = Math.max(1, nz(p.qty)), g = String(p.material || '').trim(), a = plateParse(p.profile);
    if (a) { const k = a.t + '|' + g; const kg = nz(p.weight_kg) ? nz(p.weight_kg) * q : a.t * a.w * nz(p.length_mm) * 7.85e-6 * q; (pl[k] = pl[k] || { t: a.t, g, kg: 0 }).kg += kg; continue; }
    const b = profParse(p.profile); if (b && nz(p.length_mm)) { const k = b.key + '|' + g; (bars[k] = bars[k] || { ...b, g, m: 0, kg: 0 }); bars[k].m += nz(p.length_mm) / 1000 * q; bars[k].kg += nz(p.weight_kg) * q; } }
  const W = 1.08, out = [];
  Object.values(pl).forEach(r => { const kg = Math.ceil(r.kg * W); const x = link(c => isPl(c) && near(c.thk, r.t), { src: 'est', type: 'Plate / Sheet', grade: r.g, thk: r.t, size: '', length: null, unit: 'KG', total: kg, descr: `PL${r.t} — ${L('تقديري — من غير نستنج', 'estimate — no nesting')} (${fmt(r.kg)} kg + 8%)` });
    x.unit = 'KG'; x.left = kg - (x.po_line_id || x.pr_line_id ? 0 : 0); out.push(x); });
  Object.values(bars).forEach(r => { const n = Math.ceil(r.m * W / 12); const x = link(c => !isPl(c) && String(c.type || '') === r.type && String(c.size || '') === r.size, { src: 'est', type: r.type, grade: r.g, thk: r.thk, size: r.size, length: 12, unit: 'PC', total: n, descr: `${r.key} — ${fmt(r.m, 1)} m + 8% → ${n} × 12 m — ${L('تقديري — من غير نستنج', 'estimate — no nesting')}` });
    x.length = 12; x.unit = 'PC'; x.left = n; out.push(x); });
  return { kind: 'est', lines: out, cover: { pl: Object.keys(pl).length > 0, pr: Object.keys(bars).length > 0 } };
}

// ======================================================================
//  N100: fabrication starts only after the store issued the material (a material request with issued lines);
//        the CEO can open it for a project / phase with a reason
// ======================================================================
async function fabMatGate(pno, phases) {
  const rq = await fetchAll(() => S.sb.from('mat_requests').select('id,status').eq('project_no', pno).neq('status', 'cancelled')).catch(() => null);
  if (rq === null) return { ok: true };   // can't check → don't block the work
  if (rq.length) { const ls = await fetchAll(() => S.sb.from('mat_req_lines').select('issued,status').in('req_id', rq.map(r => r.id))).catch(() => []); if (ls.some(l => nz(l.issued) > 0 || l.status === 'issued')) return { ok: true }; }
  // a phase that already started fabrication before this rule (2.35) stays open
  const st = await S.sb.from('fab_items').select('id').eq('project_no', pno).in('phase', phases).or('cut.eq.true,st_fab.eq.yes').limit(1).then(x => x.data || [], () => []);
  if (st.length) return { ok: true, old: true };
  const ov = await fetchAll(() => S.sb.from('fab_gate_override').select('phase').eq('project_no', pno)).catch(() => []);
  if (ov.some(o => o.phase == null || phases.includes(Number(o.phase)))) return { ok: true, over: true };
  return { ok: false, asked: rq.length };
}
{ const base = setStage; setStage = async function (o) {
    if (o && o.val === 'yes' && ['cut', 'st_fab'].includes(o.stage) && o.dept !== 'installation' && o.pno) {
      const ph = [...new Set((o.items || []).map(i => Number(i.phase || 1)))], g = await fabMatGate(o.pno, ph);
      if (!g.ok) { const m = modal({ title: '🔒 ' + L('التصنيع مقفول لحد صرف الخامة', 'Fabrication is locked until the material is issued'),
          body: `<div class="msg wait">${g.asked ? L('طلب صرف الخامة اتعمل بس المخزن لسه ما صرفش — أول ما يصرف تقدر تبدأ.', 'The material request is made but the store has not issued it yet — you can start once it is issued.') : L('لازم يتعمل طلب صرف الخامة للمشروع ده والمخزن يصرفه قبل ما التصنيع يبدأ.', 'A material request must be made for this project and issued by the store before fabrication starts.')}</div>
            <p class="ltr">${esc(o.pno)} — ${L('فيز', 'Phase')} ${ph.join(', ')}</p>`,
          foot: `${!g.asked ? `<button class="btn" id="fg-mq">📤 ${L('اعمل طلب صرف خامة', 'Make a material request')}</button>` : ''}${isAdm() ? `<button class="btn red" id="fg-ov">🔓 ${L('افتحه استثناء (المدير)', 'Open as an exception (CEO)')}</button>` : ''}` });
        $('#fg-mq', m.el)?.addEventListener('click', () => { m.close(); newMatReq().then(() => { const s = $('#nq-p'); if (s) { s.value = o.pno; s.dispatchEvent(new Event('change')); } }); });
        $('#fg-ov', m.el)?.addEventListener('click', async () => { const why = await prompt2(L('سبب فتح التصنيع قبل صرف الخامة', 'Reason to open fabrication before the material is issued'), ''); if (!why) return;
          const rows = ph.map(p => ({ project_no: o.pno, phase: p, reason: why, by_name: myName() })); const { error } = await S.sb.from('fab_gate_override').insert(rows); if (error) return fail(error);
          logEvent?.({ pcode: o.pno }, 'note', `🔓 ${L('التصنيع اتفتح قبل صرف الخامة', 'Fabrication opened before the material issue')} — ${L('فيز', 'Phase')} ${ph.join(', ')}: ${why}`); m.close(); toast(L('اتفتح ✔ — جرّب تاني', 'Opened ✔ — try again')); });
        return false; } }
    return base(o); }; }

// ======================================================================
//  N88: uploads go to the background queue sooner (any upload of 2 MB+ or more than 3 files; files panels always)
// ======================================================================
UPQ.SOON = 2 * 1048576;
{ const base = attachFilesSafe; attachFilesSafe = async function (pcode, folder, files, extra = {}) { const list = [...files], size = list.reduce((a, f) => a + (f.size || 0), 0);
    if (size < UPQ.SOON && list.length <= 3) return base(pcode, folder, list, extra);
    await upqAdd(pcode, folder, list, extra, { label: `${pcode} — ${FOLDER_AR?.[folder] || folder} (${list.length})` });
    toast(L('الملفات بتترفع في الخلفية — كمّل شغلك عادي', 'Files are uploading in the background — carry on')); return { ok: list.map(f => f.name), failed: [], queued: true }; }; }
{ const base = uploadFiles; uploadFiles = async function (pcode, folder, files, o = {}) { const list = [...files];
    if (!o.bg) return base(pcode, folder, list);   // the caller needs the stored paths right away (contract, AI reading…)
    await upqAdd(pcode, folder, list, {}, { label: `${pcode} — ${FOLDER_AR?.[folder] || folder} (${list.length})` }); toast(L('الملفات بتترفع في الخلفية — كمّل شغلك عادي', 'Files are uploading in the background — carry on')); return list.map(() => null); }; }

// ======================================================================
//  N95: nesting by thickness AND grade (from the part list material); a remnant / stock sheet of the same or a higher grade can be used ("higher grade")
// ======================================================================
const GRADE_RANK = g => { const s = String(g || '').toUpperCase().replace(/\s+/g, '');
  if (!s) return 0; if (/S460|GR\.?65|A572-?65/.test(s)) return 5; if (/S420|GR\.?60|A572-?60/.test(s)) return 4; if (/S355|A572|GR\.?50|ST52|SM490|A992|Q355|Q345/.test(s)) return 3;
  if (/S275|ST44|A283|Q275/.test(s)) return 2; if (/S235|A36|ST37|SS400|Q235|S195/.test(s)) return 1; return 0; };
function gradeNorm(m) { const s = String(m || '').toUpperCase().replace(/\s+/g, ' ').trim(); if (!s) return '';
  const k = s.match(/S\d{3}[A-Z0-9]*|A572(?: ?GR\.? ?\d+)?|A36|A992|A283|SS400|ST ?\d{2}|Q\d{3}|SM\d{3}/); return k ? k[0].replace(/\s+/g, '') : s.slice(0, 20); }
{ const base = nestPlates; nestPlates = function (parts, stock, gap, margin, rems) {
    const grades = [...new Set(parts.map(p => p.g || ''))]; if (grades.length <= 1 && !grades[0]) return base(parts, stock, gap, margin, rems);
    let pool = (rems && rems.length ? rems : (NZ._prem || []).map(x => ({ ...x, code: x.src === 'stk' ? x.code + '#' + (x.n || 0) : x.code }))).slice();
    const out = [];
    for (const g of grades.sort((a, b) => GRADE_RANK(b) - GRADE_RANK(a))) {   // higher grades first, so they get their own grade before a lower grade can take a higher sheet
      const rk = GRADE_RANK(g), ok = pool.filter(r => !r.grade || !g || GRADE_RANK(r.grade) === 0 || rk === 0 || GRADE_RANK(r.grade) >= rk);
      ok.sort((a, b) => GRADE_RANK(a.grade) - GRADE_RANK(b.grade));   // the closest grade first
      const res = base(parts.filter(p => (p.g || '') === g), stock, gap, margin, ok.length ? ok : [{ thk: -1, width_mm: 0, length_mm: 0, code: '' }]);
      res.forEach(x => { x.grade = g; x.sheets.forEach(s => { if (!s.size.rem) return; const r = pool.find(q => q.code === s.size.rem); if (r && r.grade && g && GRADE_RANK(r.grade) > rk && rk) s.size.hi = r.grade; pool = pool.filter(q => q.code !== s.size.rem); }); });
      out.push(...res); }
    return out.sort((a, b) => a.t - b.t || GRADE_RANK(a.grade) - GRADE_RANK(b.grade)); }; }

// ======================================================================
//  N72: the files that go with the quotation to the client — the estimator picks them at release (default: the
//       client copies = proposal drawings without sections + client calc note), the CEO can change them, Sales
//       sees them and "Send to client" attaches exactly those. Each revision keeps its own set.
// ======================================================================
const QCF_CLIENT = /drawings?_client|calcnote_client|client[ _-]?copy|نسخة العميل|without[ _-]?sections|no[ _-]?sections|بدون[ _-]?قطاعات/i;
async function qcfDoc(r) { const { data } = await S.sb.from('quote_docs').select('id,rev,data').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle(); return data; }
async function qcfAll(r) { return (await listFiles(r.pcode).catch(() => [])).filter(f => !isTeklaData(f) && ['estimation', 'quotation'].includes(f.folder) && !/^RAFCO_Quotation_/i.test(f.name) && !/^desktop\.ini$/i.test(f.name)); }
const qcfCanEdit = () => isCEO() || estRole() === 'engineering';
async function qcfPick(r, o = {}) {
  const d = await qcfDoc(r); if (!d) return toast(L('مفيش كوتيشن متصدرة', 'No released quotation'), true);
  const all = await qcfAll(r), saved = d.data?._client_files; const on = f => saved ? saved.includes(f.path) : QCF_CLIENT.test(f.name); const ro = !qcfCanEdit();
  const m = modal({ wide: true, title: `📎 ${L('مرفقات للعميل مع الكوتيشن', 'Files for the client with the quotation')} — ${r.pcode} Rev${revS(d.rev)}`,
    body: `${o.first ? `<div class="msg ok">${L('اختار الملفات اللي هتروح للسيلز مع الكوتيشن عشان تتبعت للعميل.', 'Pick the files that go to Sales with the quotation for the client.')}</div>` : ''}
      ${!saved ? `<p class="muted">${L('متعلّم افتراضيًا: نسخ العميل (رسومات من غير قطاعات + كالكوليشن نوت العميل).', 'Ticked by default: the client copies (drawings without sections + client calc note).')}</p>` : ''}
      ${all.length ? `<div class="ct-pick">${all.map((f, i) => `<label class="chk"><input type="checkbox" data-qcf="${i}" ${on(f) ? 'checked' : ''} ${ro ? 'disabled' : ''}> <span class="ltr">${esc(f.name)}</span> <span class="muted">${esc(FOLDER_AR[f.folder] || f.folder)}${f.size ? ' · ' + fmt(f.size / 1048576, 1) + ' MB' : ''}</span>${QCF_CLIENT.test(f.name) ? ` <span class="pill in">${L('نسخة العميل', 'Client copy')}</span>` : ''}</label>`).join('')}</div>` : `<div class="empty">${L('مفيش ملفات في فولدر الاستيميشن — احفظ ملفات RAFCO-Frame الأول', 'No files in the estimation folder — save the RAFCO-Frame files first')}</div>`}`,
    foot: ro ? '' : `<button class="btn green" id="qcf-ok">✔ ${L('حفظ', 'Save')}</button>` });
  $('#qcf-ok', m.el)?.addEventListener('click', async () => { const pick = $$('[data-qcf]', m.el).filter(c => c.checked).map(c => all[Number(c.dataset.qcf)].path);
    const { data: now } = await S.sb.from('quote_docs').select('data').eq('id', d.id).single(); const { error } = await S.sb.from('quote_docs').update({ data: { ...(now?.data || {}), _client_files: pick } }).eq('id', d.id); if (error) return fail(error);
    await logEvent(r, 'note', `📎 ${L('مرفقات للعميل', 'Client files')} Rev${revS(d.rev)}: ${pick.length} — ${myName()}`); m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); const b = $('#qcf-btn'); if (b) b.textContent = `📎 ${L('مرفقات للعميل', 'Client files')} (${pick.length})`; });
}
{ const base = quoteFilesBox; quoteFilesBox = async function (el, r) { await base(el, r); const box = $('.q-files', el); if (!box || $('#qcf-btn', box)) return; const d = await qcfDoc(r); if (!d) return;
    const n = d.data?._client_files ? d.data._client_files.length : null;
    box.insertAdjacentHTML('beforeend', ` <button class="btn ghost sm" id="qcf-btn">📎 ${L('مرفقات للعميل', 'Client files')}${n != null ? ` (${n})` : ''}</button>`); $('#qcf-btn', box).onclick = () => qcfPick(r); }; }
// right after the estimator releases the quotation: pick the client files
{ const base = notify; notify = async function (target, msg, o = {}) { const out = await base(target, msg, o);
    if (['rfq_c', 'rfq_s'].includes(o?.kind) && o.ref && /عرض.*سعر.*Rev|عرض السعر Rev/.test(String(msg || '')) && /صدر من الاستيميشن|جاهز — ابعته للعميل/.test(String(msg || '')) && qcfCanEdit() && !S._qcfAsked?.[o.ref + msg]) {
      (S._qcfAsked = S._qcfAsked || {})[o.ref + msg] = 1; setTimeout(async () => { const { data: r } = await S.sb.from('rfqs').select('id,pcode').eq('id', o.ref).maybeSingle(); if (r) qcfPick(r, { first: true }).catch(() => {}); }, 1200); }
    return out; }; }
// "Send to client" attaches the chosen set (pre-ticked); the other estimation files are offered unticked
{ const base = composeToClient; composeToClient = async function (o = {}) {
    if (o.dept === 'commercial' && /^RAFCO Quotation /.test(o.subject || '') && !o.fileChoices) { try { const r = (S.curRfq?.pcode === o.pno ? S.curRfq : null) || (await S.sb.from('rfqs').select('id,pcode').eq('pcode', o.pno).maybeSingle()).data;
        if (r) { const d = await qcfDoc(r), all = await qcfAll(r), saved = d?.data?._client_files; if (all.length) o = { ...o, fileChoices: all.map(f => ({ name: f.name, path: f.path, size: f.size, on: saved ? saved.includes(f.path) : QCF_CLIENT.test(f.name) })) };
          const qp = await qpChoices(r.id);   // the quality papers that are ready for this order (qa_before_contract.js)
          if (qp.length) { const c = [...(o.fileChoices || []), ...qp], sent = o.onSent; o = { ...o, fileChoices: c, onSent: async x => { if (sent) await sent(x); await qpSent(c); } }; } } } catch (e) { console.warn('qcf', e); } }
    return base(o); }; }
