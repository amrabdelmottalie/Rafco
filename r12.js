/* RAFCO ERP — round 10 (v2.9.0). Loads last (after r11.js / ocr.js). Overrides by reassignment, like the earlier rounds. */
'use strict';

// ======================================================================
//  P1. purchase orders: 2-step approval (procurement manager → CEO from 5,000), procurement gate per project,
//      CEO "allow release", substitutions waiting for the PM, chat on drafts, store/site context = receive + PDF only
// ======================================================================
PO_LIM = null;
poLimit = async function () { if (PO_LIM == null) { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'po_limits').maybeSingle(); PO_LIM = Number(data?.value?.ceo) || 5000; } return PO_LIM; };
const procMgrOnly = () => ME().role === 'dept_head' && ME().dept === 'procurement';
// categories that never wait for the PM to open procurement (store, maintenance, tools, RAFCO 1001, rentals)
const GATE_FREE = ['consumables', 'spare_parts', 'tools', 'apartment', 'vehicle_rent'];
const gateNeeded = p => !!p.project_no && p.project_no !== '1001' && !GATE_FREE.includes(p.category || '');
// the gate is the PM's "Procurement" stage order of the project (Start this stage = open procurement)
async function projGate(pno) { if (!pno) return null; const os = await fetchAll(() => S.sb.from('project_orders').select('id,status,created_at').eq('project_no', pno).eq('stage', 'procurement')).catch(() => []);
  const o = os.find(x => x.status !== 'cancelled'); return o ? { proc_open_at: o.created_at } : null; }
// the step a draft is waiting for: gate → substitution → procurement manager → CEO
async function poStep(p) {
  const lim = await poLimit(), net = nz(p.subtotal);
  if (gateNeeded(p) && !p.ceo_allow) { const g = await projGate(p.project_no); if (!g?.proc_open_at) return { k: 'gate', lim, net }; }
  const { count } = await S.sb.from('po_lines').select('id', { count: 'exact', head: true }).eq('po_id', p.id).eq('sub_status', 'pending');
  if (count) return { k: 'sub', lim, net, n: count };
  if (!p.appr1_at) return { k: 'proc', lim, net, two: net >= lim };
  return { k: 'ceo', lim, net };
}
const STEP_TXT = { gate: L('مستني مدير المشاريع يفتح المشتريات للمشروع', 'Waiting for the PM to open procurement for the project'), sub: L('مستني موافقة مدير المشروع على تبديل صنف', 'Waiting for the PM to approve a substituted item'),
  proc: L('مستني اعتماد مدير المشتريات', 'Waiting for the procurement manager'), ceo: L('مستني اعتماد السي إي أو (بعد مدير المشتريات)', 'Waiting for the CEO (after the procurement manager)') };
// is there an active procurement manager account? (until there is, the CEO also does step 1)
async function hasProcMgr() { if (S._hasPM == null) { const { count } = await S.sb.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'dept_head').eq('dept', 'procurement').eq('active', true); S._hasPM = !!count; } return S._hasPM; }
const canStep = st => st.k === 'proc' ? (procMgrOnly() || isAdm()) : st.k === 'ceo' ? isAdm() : false;

{ const base = openPo;
  openPo = async function (id) {
    const from = S.page; await base(id);
    const { data: p } = await S.sb.from('v_pos').select('*').eq('id', id).maybeSingle(); if (!p) return;
    const head = $('#page .page-head'); if (!head) return;
    // store / site: only Receive + PDF (+ back)
    if (PO_RECV_CTX.includes(from)) { $$('button, .pill', head).forEach(b => { if (!/^(pw-back|pw-rec|pw-rec2|pw-rec3|pw-pdf)$/.test(b.id || '') && b.tagName === 'BUTTON') b.remove(); }); }
    else if (p.status === 'draft') {
      // replace r11's one-step approval with the 2-step flow
      ['#pw-ok', '#pw-ret'].forEach(s => $(s)?.remove()); $$('.pill.ret', head).forEach(x => /✍/.test(x.textContent) && x.remove());
      const st = await poStep(p);
      head.insertAdjacentHTML('beforeend', `<span class="pill ret">✍ ${esc(STEP_TXT[st.k])}${st.k === 'proc' && st.two ? ' — ' + L('وبعده السي إي أو', 'then the CEO') : ''}</span>`);
      if (p.appr1_at) head.insertAdjacentHTML('beforeend', `<span class="pill in">✔ ${L('مدير المشتريات', 'Procurement mgr')}: ${esc(p.appr1_by_name || '')} ${esc(String(p.appr1_at).slice(0, 10))}</span>`);
      if (st.k === 'gate' && isAdm()) { head.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="pw-allow">🔓 ${L('السماح بالإصدار (CEO)', 'Allow release (CEO)')}</button>`);
        $('#pw-allow').onclick = async () => { if (!(await confirmBox(L('السماح بإصدار أمر الشراء ده من غير ما مدير المشاريع يفتح المشتريات؟', 'Allow this PO to be released without the PM opening procurement?')))) return;
          const { error } = await S.sb.from('purchase_orders').update({ ceo_allow: true, ceo_allow_by_name: myName() }).eq('id', id); if (error) return fail(error);
          await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('السي إي أو سمح بالإصدار قبل فتح المشتريات', 'CEO allowed the release before procurement opened')} — ${myName()}`); toast('✔'); openPo(id); }; }
      if (canStep(st)) {
        head.insertAdjacentHTML('beforeend', `<button class="btn green" id="pw-ok">✔ ${st.k === 'proc' ? (st.two ? L('اعتماد مدير المشتريات → للسي إي أو', 'Approve (procurement) → CEO') : L('اعتماد — Release', 'Approve — Release')) : L('اعتماد السي إي أو — Release', 'CEO approval — Release')}</button>
          <button class="btn red" id="pw-ret">↩ ${L('رجّعه للتعديل', 'Return for changes')}</button>`);
        $('#pw-ok').onclick = async () => {
          if (!(await confirmBox(`${L('اعتماد', 'Approve')} ${p.po_no} — ${money(st.net)} SAR ${L('بعد الخصم وقبل الضريبة', 'after discount, before VAT')}?`))) return;
          const now = new Date().toISOString();
          if (st.k === 'proc' && st.two) {
            const { error } = await S.sb.from('purchase_orders').update({ appr1_by_name: myName(), appr1_at: now, appr_need: 'ceo', appr_note: null }).eq('id', id); if (error) return fail(error);
            await notify(['ceo'], `✍ ${p.po_no} ${p.project_no || ''}: ${L('مدير المشتريات اعتمد — مستني اعتمادك', 'approved by procurement — waiting for your approval')} — ${money(st.net)} SAR`, { project_no: p.project_no, kind: 'po', ref: id });
            await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('اعتماد مدير المشتريات', 'procurement manager approval')} — ${myName()}`); toast(L('اتبعت للسي إي أو ✔', 'Sent to the CEO ✔')); refreshInbox(); return openPo(id); }
          const patch = { status: 'approved', approved_at: now, appr_by_name: myName(), appr_at: now, appr_note: null }; if (st.k === 'proc') Object.assign(patch, { appr1_by_name: myName(), appr1_at: now });
          const { error } = await S.sb.from('purchase_orders').update(patch).eq('id', id); if (error) return fail(error);
          await notify(['procurement', 'dept:procurement'], `✅ ${p.po_no}: Released — ${L('ابعته للمورد', 'send it to the supplier')}`, { project_no: p.project_no, kind: 'po', ref: id });
          await notify(p.deliver_to === 'site' ? ['dept:installation', 'installation'] : ['storekeeper', 'dept:store'], `📦 ${p.po_no} ${p.project_no || ''}: ${L('أمر شراء Released — هيوصل', 'PO released — on the way')}${p.eta ? ' ' + p.eta : ''}`, { project_no: p.project_no, kind: p.deliver_to === 'site' ? 'inst' : 'store' });
          await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: Released — ${myName()}`); toast('Released ✔'); refreshInbox(); openPo(id); };
        $('#pw-ret').onclick = async () => { const r = await prompt2(L('سبب الرجوع / المطلوب تعديله', 'Reason / what to change'), ''); if (!r) return;
          const { error } = await S.sb.from('purchase_orders').update({ appr_note: r, appr1_at: null, appr1_by_name: null }).eq('id', id); if (error) return fail(error);
          await notify(['procurement', 'dept:procurement'], `↩ ${p.po_no}: ${L('رجع للتعديل', 'returned for changes')} — ${r}`, { project_no: p.project_no, kind: 'po', ref: id }); toast(L('اترجع ✔', 'Returned ✔')); refreshInbox(); openPo(id); };
      }
      // 💬 chat on a draft waiting for approval (approver ⇄ procurement)
      head.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="pw-chat">💬 Chat</button>`);
      $('#pw-chat').onclick = () => openChat({ type: 'po', id, title: `${p.po_no} — ${p.supplier_name || ''}`, pno: p.project_no, to: ['procurement', 'dept:procurement', 'ceo'] });
    }
    // receipts in batches (partial receipts keep the PO on the way)
    const rc = await fetchAll(() => S.sb.from('po_receipts').select('*').eq('po_id', id).order('id')).catch(() => []);
    const left = nz(p.ordered_qty) - nz(p.received_qty);
    const box = $('#page .kpis');
    if (box && (rc.length || p.delivery_status === 'partial')) box.insertAdjacentHTML('afterend', `<div class="card" style="margin:6px 0"><b>📥 ${L('الاستلامات', 'Receipts')}</b>
      ${p.delivery_status === 'partial' ? ` <span class="pill ret">${L('استلام جزئي — متبقي', 'Partly received — left')} ${fmt(left)}</span>` : p.received_at ? ` <span class="pill in">✔ ${L('اتستلم بالكامل', 'Fully received')}</span>` : ''}
      <table class="lines" style="margin-top:6px"><thead><tr><th>#</th><th>${L('التاريخ', 'Date')}</th><th>DN</th><th>${L('البنود', 'Lines')}</th><th>${L('استلمها', 'By')}</th><th></th></tr></thead><tbody>
      ${rc.map((r, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(r.rcv_date || '')}</td><td class="ltr">${esc(r.dn_no || '')}</td><td class="ltr">${(r.lines || []).map(l => `${esc(l.code || l.descr || '')} × ${fmt(l.qty)}`).join('، ')}</td><td>${esc(r.by_name || '')}${r.site ? ' 🏗' : ''}</td><td>${r.dn_path ? `<span class="link" data-dnp="${esc(r.dn_path)}">🚚 DN</span>` : ''}</td></tr>`).join('') || `<tr><td colspan="6" class="muted">—</td></tr>`}</tbody></table></div>`);
    $$('[data-dnp]').forEach(a => a.onclick = () => downloadPath(a.dataset.dnp));
    // substitutions on this PO (waiting / approved / rejected)
    const subs = await fetchAll(() => S.sb.from('po_lines').select('*').eq('po_id', id).not('sub_status', 'is', null)).catch(() => []);
    if (box && subs.length) box.insertAdjacentHTML('afterend', `<div class="card" style="margin:6px 0"><b>⇄ ${L('تبديل أصناف', 'Substituted items')}</b><ul class="flist">${subs.map(l => `<li><span class="ltr">${esc(l.sub_from || '')}</span> → <b class="ltr">${esc(l.descr || l.code || '')}</b> — ${esc(l.sub_reason || '')} ${SUB_PILL(l.sub_status)}${l.sub_note ? ' — ' + esc(l.sub_note) : ''}</li>`).join('')}</ul></div>`);
    // multiple supplier invoices + payment terms (procurement side)
    if (!PO_RECV_CTX.includes(from)) await poInvoicesBox(p);
  }; }
const SUB_PILL = s => s === 'pending' ? `<span class="pill ret">${L('مستني مدير المشروع', 'waiting for the PM')}</span>` : s === 'approved' ? `<span class="pill in">${L('موافق', 'approved')}</span>` : s === 'rejected' ? `<span class="pill out">${L('مرفوض', 'rejected')}</span>` : '';

// inbox: the right approver at the right step (procurement manager first, the CEO only after him)
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base();
    try { out.items = out.items.filter(i => !(i[3] === 'po_open' && /✍/.test(i[2])));
      if (procMgrOnly() || isAdm()) { const pos = await fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,status,subtotal,supplier_name,appr1_at,ceo_allow,category').eq('status', 'draft'));
        for (const p of pos) { const st = await poStep(p);
          if ((st.k === 'proc' && (procMgrOnly() || (isAdm() && !(await hasProcMgr())))) || (st.k === 'ceo' && isAdm())) out.items.push(['proc', p.project_no || p.po_no, `✍ ${p.po_no} — ${p.supplier_name || ''} — ${money(p.subtotal)} SAR: ${st.k === 'ceo' ? L('اعتماد السي إي أو', 'CEO approval') : L('اعتماد مدير المشتريات', 'procurement approval')}`, 'po_open', p.id]); } }
      out.proc = out.items.filter(i => i[0] === 'proc').length; } catch (e) { console.warn(e); }
    return out; }; }

// settings: the limit (default 5,000)
{ const base = pageSettings; pageSettings = async function () { await base(); const c = $('#po-lim')?.closest('.card'); if (c) { const p = $('p.muted', c); if (p) p.textContent = L('أقل من الحد: مدير المشتريات بس → Released. من الحد وطالع: مدير المشتريات الأول وبعده السي إي أو. على المبلغ بعد الخصم وقبل الضريبة.', 'Under the limit: the procurement manager only → Released. At or above: the procurement manager first, then the CEO. After discount, before VAT.'); } }; }

// ======================================================================
//  P2. PO payment-terms lines (% + condition, total 100 %) and several supplier invoices per PO while it is open
// ======================================================================
// round 12: when each instalment becomes due (event + days, or a fixed date); old terms are read from their text
const TERM_ON = { po: L('اعتماد أمر الشراء (مقدم)', 'PO approval (advance)'), receipt: L('الاستلام في المخزن / الموقع', 'Receipt in store / site'), invoice: L('فاتورة المورد', 'Supplier invoice'), date: L('تاريخ محدد', 'Fixed date') };
function termOn(t) {
  const tx = String(t?.text || ''); const dm = tx.match(/(\d+)\s*(?:days?|يوم)/i);
  const on = t?.on || (/advance|down\s*pay|مقدم/i.test(tx) ? 'po' : /deliver|receipt|arrival|توريد|استلام|وصول/i.test(tx) ? 'receipt' : 'invoice');
  return { on, days: t?.days != null ? Number(t.days) || 0 : dm ? Number(dm[1]) : 0, date: t?.date || null };
}
const termsSum = t => (t || []).reduce((a, x) => a + nz(x.pct), 0);
const PI_ST = { pending: [L('عند الحسابات للمراجعة', 'With accounts for review'), 'ret'], approved: [L('معتمدة', 'Approved'), 'in'], rejected: [L('مرفوضة', 'Rejected'), 'out'] };
async function poInvoicesBox(p) {
  const box = $('#page .kpis'); if (!box) return;
  const invs = await fetchAll(() => S.sb.from('po_invoices').select('*').eq('po_id', p.id).order('id')).catch(() => []);
  const T = p.pay_terms || [], proc = can.proc(), open = !['closed', 'cancelled'].includes(p.status);
  const card = document.createElement('div'); card.className = 'card'; card.style.margin = '6px 0';
  card.innerHTML = `<b>💳 ${L('شروط الدفع (دفعات)', 'Payment terms (instalments)')}</b>
    ${T.length ? `<table class="lines" style="margin-top:6px"><thead><tr><th>#</th><th>%</th><th>${L('المبلغ', 'Amount')}</th><th>${L('الشرط', 'Condition')}</th><th>${L('الفواتير', 'Invoices')}</th></tr></thead><tbody>
      ${T.map((t, i) => { const iv = invs.filter(v => Number(v.term_idx) === i); return `<tr><td>${i + 1}</td><td class="num">${fmt(t.pct, 2)}%</td><td class="num">${money(nz(p.total) * nz(t.pct) / 100)}</td><td dir="auto">${esc(t.text || '')}</td><td>${iv.map(v => `<span class="pill ${PI_ST[v.status]?.[1] || 'gray'}">${esc(v.inv_no)}</span>`).join(' ') || '—'}</td></tr>`; }).join('')}
      <tr><td></td><td class="num"><b>${fmt(termsSum(T), 2)}%</b></td><td colspan="3"></td></tr></tbody></table>` : `<span class="muted"> — ${esc(p.payment_terms || '')}</span>`}
    ${proc && p.status === 'draft' ? ` <button class="btn ghost sm" id="pt-ed">✎ ${L('تعديل الدفعات', 'Edit instalments')}</button>` : ''}
    <div style="margin-top:10px"><b>🧾 ${L('فواتير المورد', 'Supplier invoices')}</b> (${invs.length}) ${proc && open && p.status !== 'draft' ? `<button class="btn green sm" id="pi-add">+ ${L('إضافة فاتورة', 'Add invoice')}</button>` : ''}</div>
    ${invs.length ? `<table class="lines" style="margin-top:6px"><thead><tr><th>${L('رقم', 'No.')}</th><th>${L('التاريخ', 'Date')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('الدفعة', 'Instalment')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
      ${invs.map(v => `<tr><td class="ltr"><b>${esc(v.inv_no)}</b></td><td class="ltr">${esc(v.inv_date || '')}</td><td class="num">${money(v.amount)}</td><td>${v.term_idx != null && T[v.term_idx] ? `${Number(v.term_idx) + 1}. ${esc(T[v.term_idx].text || '')}` : '—'}</td>
        <td><span class="pill ${PI_ST[v.status]?.[1] || 'gray'}">${esc(PI_ST[v.status]?.[0] || v.status)}</span>${v.note ? ' — ' + esc(v.note) : ''}</td><td>${v.path ? `<span class="link" data-piv="${esc(v.path)}">📎</span>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}`;
  box.after(card);
  $$('[data-piv]', card).forEach(a => a.onclick = () => downloadPath(a.dataset.piv));
  $('#pw-inv')?.remove();   // the old single-invoice button
  if ($('#pt-ed', card)) $('#pt-ed', card).onclick = () => editPayTerms(p);
  if ($('#pi-add', card)) $('#pi-add', card).onclick = () => addPoInvoice(p, T, invs);
}
function payTermsEditor(el, T) {
  const draw = () => { el.innerHTML = `<table class="lines"><thead><tr><th style="width:80px">%</th><th>${L('الشرط / الوصف', 'Condition / description')}</th><th style="width:170px">${L('بيستحق عند', 'Due on')}</th><th style="width:150px">${L('بعد كام يوم / التاريخ', 'Days after / date')}</th><th></th></tr></thead><tbody>
      ${T.map((t, i) => `<tr><td><input class="ltr" data-tp="${i}" value="${esc(t.pct ?? '')}"></td><td><input dir="auto" data-tt="${i}" value="${esc(t.text || '')}" placeholder="${L('مثلاً: 10% Advance / 30% on delivery of 50%', 'e.g. 10% Advance / 30% on delivery of 50%')}"></td>
        <td><select data-ton="${i}">${Object.entries(TERM_ON).map(([k, v]) => `<option value="${k}" ${termOn(t).on === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td>${termOn(t).on === 'date' ? `<input type="date" data-tdt="${i}" value="${esc(t.date || '')}">` : `<input type="number" min="0" class="ltr" data-tdy="${i}" value="${termOn(t).days}" title="${L('عدد الأيام بعد الحدث', 'Days after the event')}">`}</td><td><span class="x" data-tx="${i}">✕</span></td></tr>`).join('')}</tbody></table>
    <div style="display:flex;gap:8px;align-items:center;margin-top:6px"><button class="btn ghost sm" type="button" id="tp-add">+ Add line</button><button class="btn ghost sm" type="button" id="tp-n30">Net 30</button><button class="btn ghost sm" type="button" id="tp-adv">100% Advance</button>
      <div class="grow"></div><b id="tp-sum"></b></div>`;
    const sum = () => { const s = termsSum(T); $('#tp-sum', el).innerHTML = `${L('المجموع', 'Total')}: <span class="${Math.abs(s - 100) < 0.01 ? 'pos' : 'neg'}">${fmt(s, 2)}%</span>`; };
    $$('[data-tp]', el).forEach(i => i.oninput = () => { T[i.dataset.tp].pct = Number(i.value) || 0; sum(); });
    $$('[data-tt]', el).forEach(i => i.oninput = () => { T[i.dataset.tt].text = i.value; });
    $$('[data-tx]', el).forEach(x => x.onclick = () => { T.splice(Number(x.dataset.tx), 1); draw(); });
    $$('[data-ton]', el).forEach(x => x.onchange = () => { const t = T[x.dataset.ton]; const o = termOn(t); t.on = x.value; t.days = o.days; draw(); });
    $$('[data-tdy]', el).forEach(x => x.oninput = () => { const t = T[x.dataset.tdy]; t.on = termOn(t).on; t.days = Number(x.value) || 0; });
    $$('[data-tdt]', el).forEach(x => x.onchange = () => { const t = T[x.dataset.tdt]; t.on = 'date'; t.date = x.value; });
    $('#tp-add', el).onclick = () => { T.push({ pct: Math.max(0, 100 - termsSum(T)), text: '' }); draw(); };
    $('#tp-n30', el).onclick = () => { T.splice(0, T.length, { pct: 100, text: 'Net 30 days from invoice', on: 'invoice', days: 30 }); draw(); };
    $('#tp-adv', el).onclick = () => { T.splice(0, T.length, { pct: 100, text: '100% Advance', on: 'po', days: 0 }); draw(); };
    sum(); };
  draw();
}
function editPayTerms(p) {
  const T = JSON.parse(JSON.stringify(p.pay_terms || []));
  const m = modal({ title: `💳 ${L('شروط الدفع', 'Payment terms')} — ${p.po_no}`, body: `<div id="pt-x"></div>`, foot: `<button class="btn green" id="pt-ok">${L('حفظ', 'Save')}</button>` });
  payTermsEditor($('#pt-x', m.el), T);
  $('#pt-ok', m.el).onclick = async () => { const L2 = T.filter(t => nz(t.pct) > 0 || (t.text || '').trim());
    if (L2.length && Math.abs(termsSum(L2) - 100) > 0.01) return toast(L('مجموع النسب لازم يبقى 100%', 'The percentages must total 100%'), true);
    const { error } = await S.sb.from('purchase_orders').update({ pay_terms: L2, payment_terms: L2.map(t => `${fmt(t.pct, 0)}% ${t.text || ''}`.trim()).join(' / ') || p.payment_terms }).eq('id', p.id); if (error) return fail(error);
    m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); openPo(p.id); };
}
function addPoInvoice(p, T, invs) {
  const used = invs.filter(v => v.status !== 'rejected').reduce((a, v) => a + nz(v.amount), 0);
  const m = modal({ title: `🧾 ${L('فاتورة مورد', 'Supplier invoice')} — ${p.po_no} — ${p.supplier_name || ''}`, body: `<div class="form-grid">
      <div class="field"><label>${L('رقم الفاتورة', 'Invoice no.')} *</label><input id="iv-n"></div><div class="field"><label>${L('تاريخ الفاتورة', 'Invoice date')} *</label><input type="date" id="iv-d" value="${today()}"></div>
      ${T.length ? `<div class="field span2"><label>${L('الدفعة من جدول الدفعات', 'Instalment')} *</label><select id="iv-t">${T.map((t, i) => `<option value="${i}">${i + 1}. ${fmt(t.pct, 2)}% — ${esc(t.text || '')} — ${money(nz(p.total) * nz(t.pct) / 100)}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label>${L('المبلغ شامل الضريبة', 'Amount incl. VAT')} *</label><input type="number" step="0.01" id="iv-a"><div class="muted" style="font-size:12px">${L('أمر الشراء', 'PO')}: ${money(p.total)} — ${L('اتفوتر قبل كده', 'invoiced before')}: ${money(used)}</div></div>
      <div class="field"><label>${L('ملف الفاتورة', 'Invoice file')} *</label><input type="file" id="iv-f"></div></div>
      <p class="muted">${L('كل فاتورة بتروح للحسابات تتراجع لوحدها. تقدر تضيف فواتير تانية طول ما أمر الشراء مفتوح.', 'Each invoice goes to accounts for its own review. You can add more while the PO is open.')}</p>`,
    foot: `<button class="btn green" id="iv-ok">${L('إرسال للحسابات', 'Send to accounts')}</button>` });
  const setAmt = () => { const i = $('#iv-t', m.el)?.value; if (i != null && T[i]) $('#iv-a', m.el).value = Math.round(nz(p.total) * nz(T[i].pct)) / 100; };
  $('#iv-t', m.el)?.addEventListener('change', setAmt); setAmt();
  $('#iv-ok', m.el).onclick = async () => {
    const no = $('#iv-n', m.el).value.trim(), d = $('#iv-d', m.el).value, a = Number($('#iv-a', m.el).value), f = $('#iv-f', m.el).files[0], ti = $('#iv-t', m.el)?.value;
    if (!no || !d || !(a > 0)) return toast(L('كمّل بيانات الفاتورة', 'Complete the invoice details'), true); if (!f) return toast(L('ارفع ملف الفاتورة', 'Attach the invoice file'), true);
    if (used + a > nz(p.total) + 1 && !(await confirmBox(L('مجموع الفواتير هيعدّي قيمة أمر الشراء. تكمل؟', 'The invoices will exceed the PO value. Continue?')))) return;
    $('#iv-ok', m.el).disabled = true;
    try { const path = (await attachFiles(p.project_no || 'PO', 'procurement', [f], { kind: 'invoice' }))[0];
      const { error } = await S.sb.from('po_invoices').insert({ po_id: p.id, inv_no: no, inv_date: d, amount: a, path, term_idx: ti == null ? null : Number(ti), status: 'pending', by_name: myName() }); if (error) throw error;
      await S.sb.from('purchase_orders').update({ invoice_status: 'pending', invoice_no: no, invoice_date: d, invoice_amount: a, invoice_path: path, invoice_by_name: myName() }).eq('id', p.id);
      await notify(['accountant', 'dept:accounts'], `🧾 ${p.po_no} ${p.supplier_name || ''}: ${L('فاتورة مورد للمراجعة', 'supplier invoice to review')} ${no} — ${money(a)}`, { project_no: p.project_no, kind: 'acc' });
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد', 'supplier invoice')} ${no} → ${L('الحسابات', 'accounts')}`);
      m.close(); toast(L('اتبعتت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); openPo(p.id); } catch (e) { fail(e); $('#iv-ok', m.el).disabled = false; } };
}
// PO status of the invoices = the worst open one (pending > rejected > approved)
async function poInvSync(poId) { const iv = await fetchAll(() => S.sb.from('po_invoices').select('status').eq('po_id', poId)).catch(() => []);
  const st = iv.some(v => v.status === 'pending') ? 'pending' : iv.some(v => v.status === 'rejected') ? 'rejected' : iv.length ? 'approved' : 'none';
  await S.sb.from('purchase_orders').update({ invoice_status: st }).eq('id', poId); }
// accounts: one row per supplier invoice; approval posts that invoice only
reviewVendorInvoice = async function (poId, invId) {
  await accLoad(); await reloadSuppliers();
  const invs = await fetchAll(() => S.sb.from('po_invoices').select('*').eq('po_id', poId).eq('status', 'pending').order('id'));
  const v = invs.find(x => x.id === invId) || invs[0]; if (!v) return toast(L('مفيش فاتورة مستنية', 'No pending invoice'), true);
  const [{ data: p }, lines] = await Promise.all([S.sb.from('v_pos').select('*').eq('id', poId).single(), fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', poId).order('sort'))]);
  const sup = (S.suppliers || []).find(s => s.id === p.supplier_id) || {}, vat = nz(p.vat_pct ?? 15), T = p.pay_terms || [], t = v.term_idx != null ? T[v.term_idx] : null;
  const recVal = lines.reduce((a, l) => a + Math.min(nz(l.received), nz(l.qty)) * nz(l.unit_price), 0) * (1 + vat / 100) * (1 - nz(p.discount_pct) / 100);
  const prevOk = (await fetchAll(() => S.sb.from('po_invoices').select('amount').eq('po_id', poId).eq('status', 'approved')).catch(() => [])).reduce((a, x) => a + nz(x.amount), 0);
  const m = modal({ wide: true, title: `🧾 ${p.supplier_name || ''} — ${L('فاتورة', 'Invoice')} ${v.inv_no} — ${p.po_no}`, body: `
    <div class="kpis"><div class="kpi"><div class="v num">${money(v.amount)}</div><div class="l">${L('الفاتورة شامل الضريبة', 'Invoice incl. VAT')}</div></div>
      <div class="kpi"><div class="v num">${money(p.total)}</div><div class="l">${L('أمر الشراء', 'Purchase order')}</div></div>
      <div class="kpi"><div class="v num">${money(prevOk)}</div><div class="l">${L('فواتير اتعتمدت قبل كده', 'Approved before')}</div></div>
      <div class="kpi"><div class="v num">${money(recVal)}</div><div class="l">${L('قيمة اللي اتستلم فعلاً', 'Value actually received')}</div></div></div>
    <p>${t ? `${L('الدفعة', 'Instalment')}: <b>${fmt(t.pct, 2)}% — ${esc(t.text || '')}</b> (${money(nz(p.total) * nz(t.pct) / 100)}) — ` : ''}${L('تاريخ الفاتورة', 'Invoice date')}: <b class="num">${esc(v.inv_date || '')}</b> — ${L('رفعها', 'By')}: ${esc(v.by_name || '')} — ${L('الرقم الضريبي', 'VAT no.')}: ${esc(sup.vat_no || '—')}
      ${v.path ? ` — <span class="link" id="vr-iv">🧾 ${L('ملف الفاتورة', 'Invoice file')}</span>` : ''} ${p.dn_path ? ` — <span class="link" id="vr-dn">🚚 ${L('إشعار التسليم', 'Delivery note')}</span>` : ''} — <span class="link" id="vr-po">📄 ${L('أمر الشراء', 'PO')}</span></p>
    ${prevOk + nz(v.amount) > nz(p.total) + 1 ? `<div class="msg err">⚠ ${L('مجموع الفواتير أكبر من أمر الشراء', 'Invoices exceed the PO value')}</div>` : ''}
    <div class="field" style="margin-top:8px"><label>${L('ملاحظات (لو هترفض اكتب السبب)', 'Notes (reason if rejecting)')}</label><textarea id="vr-n" rows="2"></textarea></div>`,
    foot: `<button class="btn red" id="vr-x">✖ ${L('رفض — يرجع للمشتريات', 'Reject — back to procurement')}</button><button class="btn green" id="vr-ok">✔ Approve — ${L('فاتورة مستحقة', 'payable invoice')}</button>` });
  if ($('#vr-dn', m.el)) $('#vr-dn', m.el).onclick = () => downloadPath(p.dn_path); if ($('#vr-iv', m.el)) $('#vr-iv', m.el).onclick = () => downloadPath(v.path);
  $('#vr-po', m.el).onclick = () => poPdf(p, lines);
  $('#vr-x', m.el).onclick = async () => { const n = $('#vr-n', m.el).value.trim(); if (!n) return toast(L('اكتب سبب الرفض', 'Write the reason'), true);
    await S.sb.from('po_invoices').update({ status: 'rejected', note: n }).eq('id', v.id); await poInvSync(p.id);
    await notify(['procurement', 'dept:procurement'], `✖ ${p.po_no}: ${L('فاتورة المورد مرفوضة', 'supplier invoice rejected')} ${v.inv_no} — ${n}`, { project_no: p.project_no, kind: 'po', ref: p.id });
    await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد مرفوضة', 'supplier invoice rejected')} ${v.inv_no} — ${n}`);
    m.close(); toast(L('اترفضت ورجعت للمشتريات', 'Rejected — back to procurement')); refreshInbox(); go(S.page); };
  $('#vr-ok', m.el).onclick = async () => { $('#vr-ok', m.el).disabled = true;
    try {
      let pt = ACC.partners.find(x => x.supplier_id === p.supplier_id) || ACC.partners.find(x => x.name.toLowerCase() === String(p.supplier_name || '').toLowerCase());
      if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: p.supplier_name || 'Supplier', kind: 'vendor', supplier_id: p.supplier_id, vat_no: sup.vat_no || null }).select().single(); if (error) throw error; ACC.partners.push(data); pt = data; }
      const acc = (accBy('501000') || {}).id, r2 = x => Math.round(x * 100) / 100;
      const D = { move_type: 'in_invoice', partner_id: pt.id, project_no: p.project_no || null, ref: `${p.po_no} / ${v.inv_no}`, move_date: v.inv_date || today(),
        lines: [{ label: `${p.po_no}${t ? ' — ' + fmt(t.pct, 2) + '% ' + (t.text || '') : ''}`, account_id: acc, qty: 1, price: Math.round(nz(v.amount) / (1 + vat / 100) * 1e6) / 1e6, tax: vat }] };
      const u = r2(D.lines[0].price), tx = r2(nz(v.amount) - u);
      const due = new Date(D.move_date); due.setDate(due.getDate() + nz(p.due_days)); D.due_date = due.toISOString().slice(0, 10);
      const jl = journalLines(D, false);
      const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'in_invoice' });
      const { data: mv, error } = await S.sb.from('acc_moves').insert({ name: nm, move_type: 'in_invoice', journal_id: ACC.jrn.find(j => j.type === 'purchase')?.id || null, move_date: D.move_date, due_date: D.due_date, partner_id: pt.id,
        project_no: D.project_no, ref: D.ref, lines: D.lines, amount_untaxed: u, amount_tax: tx, amount_total: r2(u + tx), attachment: v.path || null, po_id: p.id, state: 'posted' }).select().single(); if (error) throw error;
      const { error: e2 } = await S.sb.from('acc_lines').insert(jl.map(l => ({ ...l, move_id: mv.id, line_date: D.move_date }))); if (e2) throw e2;
      await S.sb.from('po_invoices').update({ status: 'approved', move_id: mv.id, note: $('#vr-n', m.el).value.trim() || null }).eq('id', v.id);
      await S.sb.from('purchase_orders').update({ invoice_move_id: mv.id }).eq('id', p.id); await poInvSync(p.id);
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد اتعتمدت', 'supplier invoice approved')} ${v.inv_no} → ${nm} — ${L('مستحقة', 'due')} ${D.due_date}`);
      m.close(); toast(`✔ ${nm} — ${L('المورد ليه رصيد مستحق', 'the supplier now has a payable balance')}`); refreshInbox(); go(S.page);
    } catch (e) { fail(e); $('#vr-ok', m.el).disabled = false; } };
};
{ const _pa = pageAccounts; pageAccounts = async function (kind) { await _pa(kind); if (kind !== 'vendor') return;
    $('#vi-g')?.closest('.card')?.remove();
    const pend = await fetchAll(() => S.sb.from('po_invoices').select('*').eq('status', 'pending').order('id')).catch(() => []); if (!pend.length) return;
    const pos = await fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,supplier_name,total').in('id', [...new Set(pend.map(v => v.po_id))])).catch(() => []);
    const rows = pend.map(v => ({ ...v, ...(pos.find(p => p.id === v.po_id) || {}), id: v.id }));
    $('#page .page-head')?.insertAdjacentHTML('afterend', `<div class="card"><h3 class="sec" style="margin-top:0">🧾 ${L('فواتير موردين وصلت — راجعها واعتمدها', 'Supplier invoices received — check and approve')} (${rows.length})</h3><div id="vi-g2"></div></div>`);
    grid($('#vi-g2'), { rows, footer: true, onRow: r => reviewVendorInvoice(r.po_id, r.id), cols: [{ key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'inv_no', label: L('رقم الفاتورة', 'Invoice no.'), f: r => `<b class="ltr">${esc(r.inv_no || '')}</b>` },
      { key: 'inv_date', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(r.inv_date || '')}</span>` }, { key: 'po_no', label: 'PO', f: r => `<span class="ltr">${esc(r.po_no || '')}</span>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no || '')}</span>` },
      { key: 'amount', label: L('الفاتورة', 'Invoice'), num: true, sum: true }, { key: 'total', label: L('أمر الشراء', 'PO'), num: true }] }); }; }

// procurement PO list: supplier-invoice column + "invoice not uploaded" filter (received POs without an invoice)
{ const base = pagePOs; pagePOs = async function () { await base();
    const invs = await fetchAll(() => S.sb.from('po_invoices').select('po_id,status')).catch(() => []);
    const st = id => { const v = invs.filter(x => x.po_id === id); return !v.length ? 'none' : v.some(x => x.status === 'pending') ? 'pending' : v.some(x => x.status === 'rejected') ? 'rejected' : 'approved'; };
    const head = $('#page .page-head'); if (!head || $('#po-invf')) return;
    head.insertAdjacentHTML('beforeend', `<select id="po-invf"><option value="">${L('فاتورة المورد: الكل', 'Supplier invoice: all')}</option><option value="none">${L('الفاتورة: مترفعتش', 'Invoice: not uploaded')}</option><option value="pending">${L('عند الحسابات', 'With accounts')}</option><option value="approved">${L('معتمدة', 'Approved')}</option><option value="rejected">${L('مرفوضة', 'Rejected')}</option></select>`);
    const pg = S.page; let ob; const decorate = () => { if (S.page !== pg || !$('#po-invf')) { ob?.disconnect(); return; } const tb = $('#page table.grid'); if (!tb) return;
      const th = $('thead tr', tb); if (th && !$('.th-inv', th)) th.insertAdjacentHTML('beforeend', `<th class="th-inv">${L('فاتورة المورد', 'Supplier invoice')}</th>`);
      $$('tbody tr', tb).forEach(tr => { if ($('.td-inv', tr)) return; const no = (tr.textContent.match(/PO-[\w-]+/) || [])[0];
        const p = (S._poRows || []).find(x => x.po_no === no); const s = p ? (p.received_at || nz(p.received_qty) > 0 ? st(p.id) : (st(p.id) === 'none' ? '' : st(p.id))) : '';
        tr.dataset.inv = s; tr.insertAdjacentHTML('beforeend', `<td class="td-inv">${s ? `<span class="pill ${s === 'none' ? 'out' : INV_ST[s]?.[1] || 'gray'}">${s === 'none' ? L('مترفعتش', 'Not uploaded') : esc(INV_ST[s]?.[0] || s)}</span>` : ''}</td>`); });
      const f = $('#po-invf').value; $$('tbody tr', tb).forEach(tr => { if (f) tr.style.display = tr.dataset.inv === f ? '' : 'none'; }); };
    S._poRows = await fetchAll(() => S.sb.from('v_pos').select('id,po_no,received_at,received_qty')).catch(() => []);
    $('#po-invf').onchange = () => { $$('#page tbody tr').forEach(tr => tr.style.display = ''); decorate(); };
    ob = new MutationObserver(() => decorate()); ob.observe($('#page'), { childList: true, subtree: true }); decorate(); }; }

// ======================================================================
//  P3. substitution in PR → PO: procurement proposes, the PM approves / rejects; the PO stays Draft until then
// ======================================================================
function subLine(d, redraw) {
  if (d.sub) { d.sub = null; return redraw(); }
  const m = modal({ title: `⇄ Substitute — ${d.l.descr || d.l.code || ''}`, body: `<div class="form-grid"><div class="field span2"><label>${L('الصنف البديل (الوصف)', 'Substitute item (description)')} *</label><input id="sb-d" class="ltr" value="${esc(d.l.descr || '')}"></div>
      <div class="field"><label>${L('الكود (لو فيه)', 'Code (if any)')}</label><input id="sb-c" class="ltr"></div><div class="field"><label>${L('وزن القطعة kg (لو اتغير)', 'Unit weight kg (if changed)')}</label><input id="sb-w" class="ltr" value="${esc(d.l.unit_wt ?? '')}"></div>
      <div class="field span2"><label>${L('السبب', 'Reason')} *</label><input id="sb-r" placeholder="${L('مثلاً: 10 mm مش متوفرة في السوق — 12 mm متاحة', 'e.g. 10 mm not available — 12 mm in stock at the supplier')}"></div></div>
      <p class="muted">${L('البند هيتعلّم "مستني موافقة مدير المشروع" وأمر الشراء يفضل Draft لحد ما يوافق.', 'The line is marked "waiting for the PM" and the PO stays Draft until he approves.')}</p>`, foot: `<button class="btn green" id="sb-ok">${L('تمام', 'OK')}</button>` });
  $('#sb-ok', m.el).onclick = () => { const ds = $('#sb-d', m.el).value.trim(), r = $('#sb-r', m.el).value.trim(); if (!ds || !r || ds === (d.l.descr || '')) return toast(L('اكتب الصنف البديل والسبب', 'Enter the substitute and the reason'), true);
    d.sub = { descr: ds, code: $('#sb-c', m.el).value.trim() || null, reason: r }; const w = Number($('#sb-w', m.el).value); if (w > 0) d.l = { ...d.l, unit_wt: w }; m.close(); redraw(); };
}
async function subReview(poId) {
  const { data: p } = await S.sb.from('v_pos').select('*').eq('id', poId).maybeSingle(); if (!p) return;
  const ls = await fetchAll(() => S.sb.from('po_lines').select('*').eq('po_id', poId).eq('sub_status', 'pending'));
  if (!ls.length) return toast(L('مفيش تبديل مستني', 'No substitution waiting'));
  const m = modal({ wide: true, title: `⇄ ${p.po_no} — ${p.pr_no || ''} — ${L('تبديل أصناف', 'Substituted items')}`, body: `<p>${esc(p.supplier_name || '')} — <span class="ltr">${esc(p.project_no || '')}</span> ${esc(pname(p.project_no))}</p>
    <table class="lines"><thead><tr><th>${L('الأصلي', 'Original')}</th><th>${L('البديل', 'Substitute')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('السبب', 'Reason')}</th><th>${L('طلبه', 'By')}</th><th></th></tr></thead><tbody>
    ${ls.map(l => `<tr><td class="ltr">${esc(l.sub_from || '')}</td><td class="ltr"><b>${esc(l.descr || '')}</b></td><td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td><td>${esc(l.sub_reason || '')}</td><td>${esc(l.sub_by_name || '')}</td>
      <td style="white-space:nowrap"><button class="btn green sm" data-ok="${l.id}">✔ Approve</button> <button class="btn red sm" data-no="${l.id}">✖ Reject</button></td></tr>`).join('')}</tbody></table>`, foot: '' });
  const act = async (id, ok) => { const l = ls.find(x => x.id === id); const note = ok ? '' : await prompt2(L('سبب الرفض / تعليق', 'Reason / comment'), ''); if (!ok && !note) return;
    const patch = ok ? { sub_status: 'approved', sub_note: null, sub_dec_by: myName() } : { sub_status: 'rejected', sub_note: note, sub_dec_by: myName(), descr: l.sub_from };
    const { error } = await S.sb.from('po_lines').update(patch).eq('id', id); if (error) return fail(error);
    await logEvent({ pcode: p.project_no }, 'note', `⇄ ${p.po_no}: ${l.sub_from} → ${l.descr} — ${ok ? L('موافقة مدير المشروع', 'approved by the PM') : L('رفض مدير المشروع', 'rejected by the PM') + ': ' + note} (${myName()})`);
    await notify(['procurement', 'dept:procurement'], `⇄ ${p.po_no}: ${l.sub_from} → ${l.descr} — ${ok ? '✔ ' + L('مدير المشروع وافق', 'PM approved') : '✖ ' + L('مدير المشروع رفض — رجع للصنف الأصلي أو دوّر على بديل تاني', 'PM rejected — back to the original or find another substitute') + ': ' + note}`, { project_no: p.project_no, kind: 'po', ref: p.id });
    const left = (await fetchAll(() => S.sb.from('po_lines').select('id').eq('po_id', poId).eq('sub_status', 'pending'))).length;
    if (!left) { const st = await poStep(p); if (st.k === 'proc') await poNotifyApprover(p, 'proc', st.net); }
    m.close(); toast('✔'); refreshInbox(); if (left) subReview(poId); };
  $$('[data-ok]', m.el).forEach(b => b.onclick = () => act(Number(b.dataset.ok), true)); $$('[data-no]', m.el).forEach(b => b.onclick = () => act(Number(b.dataset.no), false));
}
// the approver is told only when the draft is really at his step
poNotifyApprover = async function (po, need, net) {
  const st = await poStep({ ...po, subtotal: net }); if (st.k === 'gate') return notify(['procurement', 'dept:procurement'], `⏸ ${po.po_no} ${po.project_no || ''}: ${STEP_TXT.gate}`, { project_no: po.project_no, kind: 'po', ref: po.id });
  if (st.k !== 'proc') return;
  await notify(['dept:procurement'].concat(await hasProcMgr() ? [] : ['ceo']), `✍ ${po.po_no} ${po.project_no || ''}: ${L('أمر شراء Draft مستني اعتمادك', 'draft PO waiting for your approval')} — ${money(net)} SAR`, { project_no: po.project_no, kind: 'po', ref: po.id });
};
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base();
    try { if (ME().role === 'pm' || isAdm()) { const ls = await fetchAll(() => S.sb.from('po_lines').select('po_id,descr,sub_from,purchase_orders!inner(po_no,project_no)').eq('sub_status', 'pending')).catch(() => []);
        const seen = new Set(); ls.forEach(l => { if (seen.has(l.po_id)) return; seen.add(l.po_id); out.items.push(['pm', l.purchase_orders?.project_no, `⇄ ${l.purchase_orders?.po_no}: ${L('تبديل صنف مستني موافقتك', 'item substitution waiting for you')} — ${l.sub_from} → ${l.descr}`, 'po_sub', l.po_id]); });
        out.pm = out.items.filter(i => i[0] === 'pm').length; } } catch (e) { console.warn(e); }
    return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'po_sub') return subReview(it[4]);
    if (it[3] === 'notice') { const { data: n } = await S.sb.from('notices').select('kind,ref').eq('id', it[4]).maybeSingle(); if (n?.kind === 'po_sub' && n.ref) { await S.sb.from('notices').update({ done: true, done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', it[4]); return subReview(Number(n.ref)); } }
    return ob(it); }; }
NOTICE_GO.po_sub = 'pmprojects'; NOTICE_MOD.po_sub = 'pm';

// ======================================================================
//  P4. price list: last price kept automatically from every PO (server trigger) + Excel upload
// ======================================================================
async function pagePriceList() {
  const rows = await fetchAll(() => S.sb.from('price_list').select('*').order('code')).catch(() => []); await reloadSuppliers();
  const sn = id => (S.suppliers || []).find(s => s.id === id)?.name || '';
  $('#page').innerHTML = `<div class="page-head"><h1>💲 ${L('قايمة أسعار الوحدات', 'Unit price list')}</h1><div class="grow"></div>
      <button class="btn ghost" id="pl-tpl">⬇ ${L('نموذج Excel', 'Excel template')}</button><label class="btn green">⬆ ${L('رفع Excel بالأسعار', 'Upload prices (Excel)')}<input type="file" id="pl-up" accept=".xlsx,.xls,.csv" hidden></label></div>
    <p class="muted">${L('آخر سعر لكل صنف بيتحفظ أوتوماتيك من كل أمر شراء. رفع الإكسل بيحدّث الأسعار (الكود + الوحدة + السعر، واختياري: المورد والسعر بالطن). في تحويل طلب الشراء لأمر شراء السعر بينزل لوحده (سعر المورد المختار الأول، وإلا السعر العام) وتقدر تعدّله.', 'The last price of every item is kept automatically from each PO. Uploading Excel updates the prices (code + unit + price; optional supplier and price per ton). In PR → PO the price fills in by itself (the chosen supplier first, else the general price) and can be changed.')}</p>
    <input type="search" id="pl-q" placeholder="${L('بحث', 'Search')}" style="max-width:280px"><div id="pl-g"></div>`;
  const draw = () => { const v = $('#pl-q').value.trim().toLowerCase(); grid($('#pl-g'), { rows: rows.filter(r => !v || `${r.code} ${r.descr} ${sn(r.supplier_id)}`.toLowerCase().includes(v)), footer: false, cols: [
    { key: 'code', label: L('الكود', 'Code'), f: r => `<b class="ltr">${esc(r.code)}</b>` }, { key: 'descr', label: L('الوصف', 'Description'), f: r => `<span class="ltr">${esc(r.descr || '')}</span>` }, { key: 'unit', label: L('الوحدة', 'Unit') },
    { key: 'price', label: L('السعر', 'Price'), num: true, f: r => `<span class="num">${m2(r.price)}</span>` }, { key: 'price_t', label: L('السعر / طن', 'Price / t'), num: true },
    { key: 'supplier_id', label: L('المورد', 'Supplier'), f: r => esc(sn(r.supplier_id) || L('عام', 'General')) }, { key: 'source', label: L('المصدر', 'Source'), f: r => r.source === 'excel' ? 'Excel' : esc(r.po_no || 'PO') },
    { key: 'updated_at', label: L('آخر تحديث', 'Updated'), f: r => `<span class="num">${esc(String(r.updated_at || '').slice(0, 10))}</span>` }] }); };
  $('#pl-q').oninput = draw; draw();
  $('#pl-tpl').onclick = () => { const ws = XLSX.utils.aoa_to_sheet([['Code', 'Description', 'Unit', 'Price', 'Price per ton', 'Supplier']].concat(rows.map(r => [r.code, r.descr, r.unit, r.price, r.price_t, sn(r.supplier_id)]))); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Prices'); XLSX.writeFile(wb, 'RAFCO_Price_List.xlsx'); };
  $('#pl-up').onchange = async e => { const f = e.target.files[0]; if (!f) return;
    try { const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }), aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      const hi = aoa.findIndex(r => r.some(c => /^code|كود/i.test(String(c).trim()))); if (hi < 0) throw new Error(L('مش لاقي عمود Code', 'No Code column'));
      const H = aoa[hi].map(c => String(c).trim().toLowerCase()), col = re => H.findIndex(h => re.test(h));
      const cC = col(/^code|كود/), cD = col(/desc|وصف/), cU = col(/^unit|وحدة/), cP = col(/^price$|^unit price|سعر الوحدة|^السعر$/), cT = col(/ton|طن/), cS = col(/supplier|مورد/);
      const out = aoa.slice(hi + 1).filter(r => String(r[cC] || '').trim()).map(r => { const s = cS >= 0 ? String(r[cS] || '').trim() : ''; const sup = s ? (S.suppliers || []).find(x => x.name.toLowerCase() === s.toLowerCase()) : null;
        return { code: String(r[cC]).trim(), descr: cD >= 0 ? String(r[cD] || '').trim() || null : null, unit: cU >= 0 ? String(r[cU] || '').trim() || null : null, price: cP >= 0 ? Number(r[cP]) || 0 : 0, price_t: cT >= 0 ? Number(r[cT]) || null : null, supplier_id: sup?.id || null, source: 'excel', updated_at: new Date().toISOString() }; })
        .filter(r => r.price > 0 || r.price_t > 0);
      if (!out.length) throw new Error(L('مفيش أسعار في الملف', 'No prices in the file'));
      for (let i = 0; i < out.length; i += 500) { const { error } = await S.sb.rpc('price_list_upsert', { p_rows: out.slice(i, i + 500) }); if (error) throw error; }
      toast(`✔ ${out.length} ${L('سعر اتحدث', 'prices updated')}`); pagePriceList(); } catch (er) { fail(er); } };
}
PAGES.price_list = { t: 'قايمة الأسعار', ico: '💲', r: () => pagePriceList(), g: 'proc' };

// PM: "Start" on the Procurement stage = open procurement for the project (the gate for releasing its POs)
{ const base = stageControls; stageControls = function (p, stage, o, pm) { let h = base(p, stage, o, pm);
    if (stage === 'procurement') { h = h.replace(`▶ ${L('ابدأ المرحلة', 'Start this stage')}`, `🔓 ${L('افتح المشتريات للمشروع', 'Open procurement for the project')}`);
      if (!o || o.status === 'cancelled') h += ` <span class="muted" style="font-size:12px">${L('قبل الفتح: أوامر الشراء بتتعمل Draft بس ومش بتتعتمد (ما عدا المستهلكات والصيانة والعِدد).', 'Before opening: POs can only be drafts and cannot be approved (except consumables, maintenance and tools).')}</span>`; }
    return h; }; }

// ======================================================================
//  P5. PR: "something close in stock" → qty + Use it / Don't use (the requester decides; marked "substitute from stock")
// ======================================================================
const PRL = {}; let PRL_N = 0;
document.addEventListener('click', e => { const b = e.target.closest?.('[data-nr]'); if (!b) return; const l = PRL[b.dataset.nr]; if (!l) return;
  if (b.dataset.act === 'use') { l._useNear = l._nearRow; l._noNear = false; }
  else if (b.dataset.act === 'no') { l._noNear = true; l._useNear = null; const q = b.closest('tr')?.querySelector('[data-k="qty"]'); setTimeout(() => q?.dispatchEvent(new Event('input')), 0); }
  else if (b.dataset.act === 'undo') { l._noNear = false; l._useNear = null; } }, true);
{ const base = prStockHint; prStockHint = function (cat, l, c) {
    if (!nz(l.qty)) return '';
    l._hid = l._hid || ++PRL_N; PRL[l._hid] = l;
    const { exact, near } = prStockMatch(cat, l, c), nr = near.find(r => nz(r.rafco_balance) > 0);
    if (nz(l.store_qty) && l._useNear) { l._stk = l._useNear; const tag = `${L('بديل من الستوك', 'Substitute from stock')}: ${l._useNear.descr || l._useNear.code}`;
      if (!String(l.note || '').includes(tag)) l.note = [String(l.note || '').replace(/(بديل من الستوك|Substitute from stock): [^—]*/g, '').trim(), tag].filter(Boolean).join(' — ');
      return `<span class="pill in" title="${esc(l._useNear.descr || '')}">⇄ ${fmt(nz(l.store_qty))} ${L('بديل من الستوك', 'substitute from stock')}: ${esc(l._useNear.descr || l._useNear.code)}</span><br><b class="num">${fmt(nz(l.qty) - nz(l.store_qty))}</b> ${L('شراء', 'to buy')} <span class="link" data-take="0" data-nr="${l._hid}" data-act="undo">${L('تراجع', 'undo')}</span>`; }
    if (!nz(l.store_qty) && l.note && /(بديل من الستوك|Substitute from stock)/.test(l.note)) l.note = String(l.note).replace(/\s*—?\s*(بديل من الستوك|Substitute from stock): [^—]*/g, '').trim();
    const h = base(cat, l, c);
    if (exact || nz(l.store_qty) || !nr) return h;
    if (l._noNear) return `<span class="pill gray">✖ ${L('مش هستخدم البديل — هيتطلب شراء', 'Not using the close item — to buy')}</span> <span class="link" data-nr="${l._hid}" data-act="undo" data-take="0">${L('تراجع', 'undo')}</span>`;
    l._nearRow = nr; const n = Math.min(nz(nr.rafco_balance), nz(l.qty));
    return `<span class="pill ret" title="${esc(near.map(r => `${r.descr} — ${fmt(r.rafco_balance)}`).join('\n'))}">≈ ${L('في الستوك حاجة قريبة (مش نفس المواصفة)', 'Something close in stock (not the same spec)')}: <b class="ltr">${esc(nr.descr || nr.code)}</b> — ${L('في الستوك', 'in stock')} <b>${fmt(nr.rafco_balance)}</b></span><br>
      <button type="button" class="btn green sm" data-take="${n}" data-nr="${l._hid}" data-act="use">✔ Use it (${fmt(n)})</button> <button type="button" class="btn ghost sm" data-nr="${l._hid}" data-act="no">✖ Don't use</button>`;
  }; }

// ======================================================================
//  P6. PR form: project + requesting dept come from where it was opened (read-only); fasteners → "use the bolt list"
// ======================================================================
{ const base = prForm;
  prForm = function (h, lines) {
    const m = base(h, lines); if (!m?.el) return m;
    if (h.project_no) { const s = $('#pf-p', m.el); if (s) { s.disabled = true; s.title = L('من المكان اللي فاتح منه', 'from where you opened it'); } }
    if (h.dept) { const s = $('#pf-dept', m.el); if (s) { s.value = h.dept; s.disabled = true; } }
    if (h.category === 'fasteners' && !(lines || []).length) {
      $('.pr-lines', m.el)?.closest('.tbl-wrap')?.insertAdjacentHTML('beforebegin', `<div style="margin:6px 0"><button class="btn green sm" type="button" id="pf-bl">🔩 ${L('استخدم البولت ليست للمشروع', 'Use the project bolt list')}</button> <span class="muted" id="pf-bls"></span></div>`);
      $('#pf-bl', m.el).onclick = async () => { const pno = $('#pf-p', m.el).value; if (!pno) return toast(L('اختار المشروع الأول', 'Choose the project first'), true);
        const jobs = await fetchAll(() => S.sb.from('eng_jobs').select('id,phase,rev,status').eq('project_no', pno).eq('stage', 'detailing').in('status', DET_OK)).catch(() => []);
        if (!jobs.length) return toast(L('البولت ليست بتتاح بعد موافقة مدير الديتيلنج (Release)', 'The bolt list is available after the detailing manager releases the job'), true);
        const bolts = await fetchAll(() => S.sb.from('fab_items').select('mark,description,qty,job_id').in('job_id', jobs.map(j => j.id)).eq('kind', 'bolt')).catch(() => []);
        if (!bolts.length) return toast(L('مفيش بولت ليست مرفوعة على المشروع', 'No bolt list uploaded for this project'), true);
        const rows = bolts.map(b => boltToFast(`${b.mark} ${b.description || ''}`.trim(), nz(b.qty)));
        m.close(); prStockLoad(); prForm({ ...h, project_no: pno, note: [h.note, `Bolt list — ${pno} (${jobs.map(j => 'Ph' + (j.phase || 1) + ' Rev' + revS(j.rev)).join(', ')})`].filter(Boolean).join(' — ') }, rows); };
    }
    return m;
  }; }

// ======================================================================
//  P7. paint library: attach the data sheet (PDF) → RAFCO AI fills the specs; paint systems (primer + mid + top) → paint PR
// ======================================================================
{ const base = aiRead; aiRead = async function (kind, items, hint) {   // + text files (Excel / CSV converted on the device)
    const txt = items.filter(x => /^text\//.test(x.blob.type || '') || /\.(txt|csv)$/i.test(x.name)); if (!txt.length) return base(kind, items, hint);
    const files = [];
    for (const x of items) { const type = /^text\//.test(x.blob.type || '') || /\.(txt|csv)$/i.test(x.name) ? 'text/plain' : mimeOf(x.name, x.blob.type); if (!/pdf|image\/|text\/plain/.test(type)) continue;
      files.push({ name: x.name, type, data: type === 'text/plain' ? btoa(unescape(encodeURIComponent(await x.blob.text()))) : await toB64(x.blob) }); }
    const { data, error } = await S.sb.functions.invoke('ai-read', { body: { kind, files, hint } });
    if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) {} throw new Error(msg); }
    if (data?.error) throw new Error(data.error); return data?.result || { found: false }; }; }
const PAINT_X = [['manufacturer', L('المورد / المصنع', 'Manufacturer')], ['generic_type', L('النوع', 'Generic type')], ['solids_pct', L('Solids by volume %', 'Solids by volume %')], ['wft_um', 'WFT µm'],
  ['thinner', 'Thinner'], ['thinner_pct', L('نسبة الثنر %', 'Thinner %')], ['dry_touch', L('جفاف لمس', 'Touch dry')], ['dry_hard', L('جفاف تام', 'Hard dry')], ['recoat_min', L('إعادة الدهان (أقل)', 'Recoat min')], ['recoat_max', L('إعادة الدهان (أقصى)', 'Recoat max')],
  ['pot_life', 'Pot life'], ['colours', L('الألوان', 'Colours')], ['pack_size', L('التعبئة', 'Pack size')]];
paintLibrary = async function (el) {
  const [rows, sys] = await Promise.all([fetchAll(() => S.sb.from('paint_library').select('*').order('coat').order('name')).catch(() => []), fetchAll(() => S.sb.from('paint_systems').select('*').order('name')).catch(() => [])]);
  const host = el || $('#page');
  host.innerHTML = `<div class="page-head"><h3 class="sec">🎨 ${L('مكتبة الدهانات', 'Paint library')}</h3><div class="grow"></div><button class="btn ghost" id="ps-new">+ ${L('Paint system', 'Paint system')}</button><button class="btn green" id="pl-new">+ Paint</button></div>
    <p class="muted">${L('ارفع الداتا شيت (PDF) و RAFCO AI يملا المواصفات. اللتر = المساحة ÷ معدل الفرد × (1 + الهالك)، أو من الـ DFT والـ Solids.', 'Attach the data sheet (PDF) and RAFCO AI fills the specs. Litres = area ÷ spreading rate × (1 + waste), or from DFT and solids.')}</p><div id="pl-g"></div>
    <h3 class="sec">🧪 Paint systems</h3><div id="ps-g"></div>`;
  const edit = r => { const X = { ...(r?.props || {}) };
    const m = modal({ wide: true, title: r ? r.name : L('دهان جديد', 'New paint'), body: `<div class="msg wait" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">📄 ${L('الداتا شيت (PDF)', 'Data sheet (PDF)')} <input type="file" id="p-ds" accept=".pdf,image/*">
        ${r?.datasheet_path ? `<span class="link" id="p-dso">📎 ${L('الداتا شيت المحفوظ', 'saved data sheet')}</span>` : ''}<button class="btn green sm" type="button" id="p-ai">✨ ${L('اقرأ بـ RAFCO AI واملا', 'Read with RAFCO AI and fill')}</button><span class="muted" id="p-st"></span></div>
      <div class="form-grid"><div class="field span2"><label>${L('الاسم', 'Name')} *</label><input id="p-n" value="${esc(r?.name || '')}"></div>
      <div class="field"><label>${L('الطبقة', 'Coat')}</label><select id="p-c">${Object.entries(COATS).map(([k, v]) => `<option value="${k}" ${k === r?.coat ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>DFT µm</label><input type="number" id="p-d" value="${esc(r?.dft_um || '')}"></div>
      <div class="field"><label>${L('معدل الفرد النظري م²/لتر', 'Theoretical rate m²/l')} *</label><input type="number" step="0.01" id="p-r" value="${esc(r?.rate_m2_l || '')}"></div>
      <div class="field"><label>${L('الهالك %', 'Waste %')}</label><input type="number" id="p-w" value="${esc(r ? nz(r.waste_pct) * 100 : 30)}"></div>
      <div class="field"><label>${L('المعدل العملي م²/لتر', 'Practical rate m²/l')}</label><input id="p-pr" disabled></div>
      ${PAINT_X.map(([k, lb]) => `<div class="field"><label>${lb}</label><input data-x="${k}" value="${esc(X[k] ?? '')}"></div>`).join('')}
      <div class="field span2"><label>${L('المواصفة', 'Specification')}</label><input id="p-s" value="${esc(r?.spec || '')}"></div></div>`, foot: `${r ? `<button class="btn red" id="p-x">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="p-ok">${L('حفظ', 'Save')}</button>` });
    const prc = () => { const rt = nz($('#p-r', m.el).value), w = nz($('#p-w', m.el).value) / 100; $('#p-pr', m.el).value = rt ? fmt(rt / (1 + w), 2) : ''; };
    ['#p-r', '#p-w'].forEach(s => $(s, m.el).oninput = prc); prc();
    $('#p-dso', m.el)?.addEventListener('click', () => downloadPath(r.datasheet_path));
    $('#p-ai', m.el).onclick = async () => { const f = $('#p-ds', m.el).files[0]; let it = f ? { blob: f, name: f.name } : r?.datasheet_path ? await getBlob(r.datasheet_path) : null;
      if (!it) return toast(L('ارفع الداتا شيت الأول', 'Attach the data sheet first'), true);
      $('#p-st', m.el).textContent = '… RAFCO AI'; $('#p-ai', m.el).disabled = true;
      try { const j = await aiRead('paint_datasheet', [it]); if (!j?.found) throw new Error(j?.notes || L('مش قادر يقرا الداتا شيت', 'Could not read the data sheet'));
        const set = (s, v) => { if (v != null && v !== '') $(s, m.el).value = v; };
        set('#p-n', j.name); if (j.coat && COATS[j.coat]) $('#p-c', m.el).value = j.coat; set('#p-d', j.dft_um);
        set('#p-r', j.rate_theo_m2_l || (j.solids_pct && j.dft_um ? Math.round(10 * j.solids_pct / j.dft_um * 100) / 100 : null)); if (j.waste_pct != null) set('#p-w', j.waste_pct); set('#p-s', j.spec);
        PAINT_X.forEach(([k]) => { if (j[k] != null && j[k] !== '') $(`[data-x="${k}"]`, m.el).value = j[k]; }); prc();
        $('#p-st', m.el).textContent = '✔ ' + L('راجع وبعدين Save', 'review, then Save') + (j.notes ? ' — ' + j.notes : ''); } catch (e) { $('#p-st', m.el).textContent = '✖ ' + (e.message || e); }
      $('#p-ai', m.el).disabled = false; };
    $('#p-ok', m.el).onclick = async () => { const props = {}; $$('[data-x]', m.el).forEach(i => { if (i.value.trim()) props[i.dataset.x] = i.value.trim(); });
      const row = { name: $('#p-n', m.el).value.trim(), coat: $('#p-c', m.el).value, rate_m2_l: Number($('#p-r', m.el).value), waste_pct: nz($('#p-w', m.el).value) / 100, dft_um: Number($('#p-d', m.el).value) || null, spec: $('#p-s', m.el).value.trim() || null, props, solids_pct: Number(props.solids_pct) || null };
      if (!row.name || !(row.rate_m2_l > 0)) return toast(L('الاسم ومعدل الفرد مطلوبين', 'Name and rate required'), true);
      try { const f = $('#p-ds', m.el).files[0]; if (f) row.datasheet_path = (await attachFiles('PAINT', 'detailing', [f], { kind: 'paint_ds' }))[0];
        const { error } = r ? await S.sb.from('paint_library').update(row).eq('id', r.id) : await S.sb.from('paint_library').insert(row); if (error) throw error; m.close(); paintLibrary(el); } catch (e) { fail(e); } };
    if (r) $('#p-x', m.el).onclick = async () => { if (!(await confirmBox(L('حذف الدهان؟', 'Delete this paint?')))) return; await S.sb.from('paint_library').delete().eq('id', r.id); m.close(); paintLibrary(el); }; };
  grid($('#pl-g', host), { rows, footer: false, onRow: edit, cols: [{ key: 'coat', label: L('الطبقة', 'Coat'), f: r => esc(COATS[r.coat] || r.coat) }, { key: 'name', label: L('الاسم', 'Name') }, { key: 'spec', label: L('المواصفة', 'Spec') },
    { key: 'solids_pct', label: 'Solids %', num: true }, { key: 'rate_m2_l', label: 'm²/l', num: true }, { key: 'waste_pct', label: L('الهالك', 'Waste'), f: r => fmt(nz(r.waste_pct) * 100, 0) + '%' }, { key: 'dft_um', label: 'DFT µm', num: true },
    { key: 'ds', label: '📄', f: r => r.datasheet_path ? '📎' : '' }] });
  const editSys = s => { const C = JSON.parse(JSON.stringify(s?.coats || [{ coat: 'primer' }, { coat: 'mid' }, { coat: 'top' }]));
    const m = modal({ title: s ? s.name : 'Paint system', body: `<div class="form-grid"><div class="field span2"><label>${L('الاسم', 'Name')} *</label><input id="sy-n" value="${esc(s?.name || '')}" placeholder="e.g. C3 — Epoxy 75 + Epoxy MIO 100 + PU 50"></div></div>
      <table class="lines"><thead><tr><th>${L('الطبقة', 'Coat')}</th><th>${L('الدهان', 'Paint')}</th><th>DFT µm</th></tr></thead><tbody>${['primer', 'mid', 'top'].map(k => { const c = C.find(x => x.coat === k) || {}; return `<tr><td>${COATS[k]}</td>
        <td><select data-sp="${k}"><option value="">—</option>${rows.filter(x => x.coat === k).map(x => `<option value="${x.id}" ${x.id === c.paint_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></td><td><input type="number" data-sd="${k}" value="${esc(c.dft_um || '')}" style="width:80px"></td></tr>`; }).join('')}</tbody></table>`,
      foot: `${s ? `<button class="btn red" id="sy-x">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="sy-ok">${L('حفظ', 'Save')}</button>` });
    $$('[data-sp]', m.el).forEach(x => x.onchange = () => { const p = rows.find(r => r.id === Number(x.value)); if (p && !$(`[data-sd="${x.dataset.sp}"]`, m.el).value) $(`[data-sd="${x.dataset.sp}"]`, m.el).value = p.dft_um || ''; });
    $('#sy-ok', m.el).onclick = async () => { const name = $('#sy-n', m.el).value.trim(); const coats = ['primer', 'mid', 'top'].map(k => ({ coat: k, paint_id: Number($(`[data-sp="${k}"]`, m.el).value) || null, dft_um: Number($(`[data-sd="${k}"]`, m.el).value) || null })).filter(c => c.paint_id);
      if (!name || !coats.length) return toast(L('الاسم وطبقة واحدة على الأقل', 'Name and at least one coat'), true);
      const { error } = s ? await S.sb.from('paint_systems').update({ name, coats }).eq('id', s.id) : await S.sb.from('paint_systems').insert({ name, coats }); if (error) return fail(error); m.close(); paintLibrary(el); };
    if (s) $('#sy-x', m.el).onclick = async () => { await S.sb.from('paint_systems').delete().eq('id', s.id); m.close(); paintLibrary(el); }; };
  grid($('#ps-g', host), { rows: sys, footer: false, onRow: editSys, cols: [{ key: 'name', label: L('الاسم', 'Name') }, { key: 'coats', label: L('الطبقات', 'Coats'), f: s => (s.coats || []).map(c => `${COATS[c.coat]}: ${esc(rows.find(r => r.id === c.paint_id)?.name || '?')} ${c.dft_um ? c.dft_um + ' µm' : ''}`).join(' + ') }] });
  $('#pl-new', host).onclick = () => edit(null); $('#ps-new', host).onclick = () => editSys(null);
};
// paint PR: pick a paint system → the coats fill in; litres from rate (or DFT + solids when there is no rate)
{ const base = paintPR; paintPR = async function (dept, pno) { await base(dept, pno); const { body } = lastModal(); if (!body || !$('#pp-a', body)) return;
    const [sys, lib] = await Promise.all([fetchAll(() => S.sb.from('paint_systems').select('*').order('name')).catch(() => []), fetchAll(() => S.sb.from('paint_library').select('*')).catch(() => [])]);
    const a = $('#pp-a', body); a.closest('.field').insertAdjacentHTML('afterend', `<div class="field"><label>Paint system</label><select id="pp-sys"><option value="">—</option>${sys.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>`);
    a.closest('.field').querySelector('label').insertAdjacentHTML('beforeend', ` <span class="muted" style="font-size:11px">(${L('تقدر تعدّلها', 'editable')})</span>`);
    if (!nz(a.value)) a.insertAdjacentHTML('afterend', `<div class="muted" style="font-size:12px;color:#b45309">⚠ ${L('المساحة صفر — الأسمبلي ليست المرفوعة مفيهاش عمود Area مقروء. اكتبها بإيدك أو ارفع الأسمبلي ليست تاني.', 'Area is zero — the uploaded assembly list has no readable Area column. Type it or re-upload the list.')}</div>`);
    $('#pp-sys', body).onchange = () => { const s = sys.find(x => x.id === Number($('#pp-sys', body).value)); if (!s) return;
      Object.keys(COATS).forEach(k => { const c = (s.coats || []).find(x => x.coat === k), on = $(`[data-on="${k}"]`, body); if (on) on.checked = !!c;
        if (c) { const sel = $(`[data-pk="${k}"]`, body); sel.value = c.paint_id; const p = lib.find(x => x.id === c.paint_id);
          const rate = p ? (c.dft_um && p.solids_pct ? Math.round(10 * p.solids_pct / c.dft_um * 100) / 100 : p.rate_m2_l) : ''; $(`[data-rt="${k}"]`, body).value = rate; $(`[data-ws="${k}"]`, body).value = p ? nz(p.waste_pct) * 100 : 30; } });
      a.dispatchEvent(new Event('input')); }; }; }

// ======================================================================
//  F1. folder viewer: browse a set of files as folders (paths from folder uploads), double-click to open, download (zip), Drive link
// ======================================================================
const OPENABLE = /\.(pdf|png|jpe?g|gif|webp|svg|txt|csv|html?)$/i;
async function fileBlob(row) { const ref = row.path || fileRef(row);
  if (String(ref).startsWith('gdrive:')) { const r = await fnFetch('a=download&id=' + encodeURIComponent(ref.slice(7))); if (!r.ok) throw new Error('Drive ' + r.status); return r.blob(); }
  const { data, error } = await PF().download(ref); if (error) throw error; return data; }
async function openFileRow(row) {   // view in the app when the browser can show it, otherwise download (opens with the PC program)
  try { const b = await fileBlob(row), nm = row.name.split('/').pop();
    if (OPENABLE.test(nm)) { const t = /\.pdf$/i.test(nm) ? 'application/pdf' : b.type; const u = URL.createObjectURL(new Blob([b], { type: t })); const w = window.open(u, '_blank'); if (!w) { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.click(); } setTimeout(() => URL.revokeObjectURL(u), 300000); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nm; document.body.appendChild(a); a.click(); a.remove(); }
  } catch (e) { fail(e); } }
async function zipRows(rows, zipName) {
  if (!rows.length) return toast(L('مفيش ملفات', 'No files'), true);
  toast(`${L('بيجهز', 'Preparing')} ${rows.length} ${L('ملف…', 'files…')}`);
  try { const z = new PizZip(); for (const r of rows) z.file(r.name, new Uint8Array(await (await fileBlob(r)).arrayBuffer()));
    const b = z.generate({ type: 'blob', compression: 'STORE' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = zipName; document.body.appendChild(a); a.click(); a.remove(); }
  catch (e) { fail(e); } }
async function needZip() { if (window.PizZip) return; await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'pizzip.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
// rows: [{name:'A/B/x.pdf', path|drive_id, created_at, uploaded_by_name, isNew}] ; opt: {title, zip, drive, newSince}
function folderViewer(el, rows, opt = {}) {
  let cwd = opt.start || '';
  const draw = () => {
    const pre = cwd ? cwd + '/' : '', inDir = rows.filter(r => r.name.startsWith(pre));
    const dirs = [...new Set(inDir.map(r => r.name.slice(pre.length)).filter(n => n.includes('/')).map(n => n.split('/')[0]))].sort();
    const files = inDir.filter(r => !r.name.slice(pre.length).includes('/'));
    const isNew = r => opt.isNew ? opt.isNew(r) : !!(opt.newSince && String(r.created_at || '') > opt.newSince);
    const crumbs = [''].concat(cwd ? cwd.split('/') : []);
    el.innerHTML = `<div class="fv"><div class="fv-h"><span class="fv-crumbs">${crumbs.map((c, i) => `<span class="link" data-cd="${esc(crumbs.slice(1, i + 1).join('/'))}">${i ? esc(c) : '📁 ' + esc(opt.title || L('الملفات', 'Files'))}</span>`).join(' / ')}</span><div class="grow"></div>
        <button class="btn ghost sm" data-fv="zip">⬇ Download${cwd ? ` (${esc(cwd.split('/').pop())})` : ''}</button>
        <button class="btn ghost sm" data-fv="drive" ${opt.drive ? '' : 'disabled title="' + L('Google Drive لسه مش مربوط — الملفات على سيرفر البرنامج', 'Google Drive is not linked yet — the files are on the ERP server') + '"'}>🔗 Google Drive</button></div>
      <div class="fv-list">${!dirs.length && !files.length ? `<div class="muted" style="padding:10px">${L('فاضي', 'Empty')}</div>` : ''}
        ${dirs.map(d => { const n = rows.filter(r => r.name.startsWith(pre + d + '/')); return `<div class="fv-i dir" data-dir="${esc(d)}">📁 <b>${esc(d)}</b> <span class="muted">${n.length}</span>${n.some(isNew) ? ' <span class="pill ret">New</span>' : ''}</div>`; }).join('')}
        ${files.map(r => `<div class="fv-i file" data-f="${rows.indexOf(r)}" title="${L('دبل كليك يفتح الملف', 'Double-click to open')}">${/\.pdf$/i.test(r.name) ? '📕' : /\.(xlsx?|csv)$/i.test(r.name) ? '📗' : /\.(docx?)$/i.test(r.name) ? '📘' : /\.(dwg|dxf|ifc|db1)$/i.test(r.name) ? '📐' : /\.(png|jpe?g|gif|webp)$/i.test(r.name) ? '🖼' : '📄'} <span class="ltr">${esc(r.name.slice(pre.length))}</span>
          ${isNew(r) ? '<span class="pill ret">New</span>' : ''} <span class="muted">${esc(r.uploaded_by_name || r.by || '')} ${esc(String(r.created_at || r.at || '').slice(0, 10))}</span><span class="grow"></span><span class="link" data-dl="${rows.indexOf(r)}">⬇</span></div>`).join('')}</div></div>`;
    $$('[data-cd]', el).forEach(a => a.onclick = () => { cwd = a.dataset.cd; draw(); });
    $$('[data-dir]', el).forEach(a => { a.ondblclick = a.onclick = () => { cwd = pre + a.dataset.dir; draw(); }; });
    $$('[data-f]', el).forEach(a => a.ondblclick = () => openFileRow(rows[Number(a.dataset.f)]));
    $$('[data-dl]', el).forEach(a => a.onclick = e => { e.stopPropagation(); const r = rows[Number(a.dataset.dl)]; downloadPath(r.path || fileRef(r), r.name.split('/').pop()); });
    $('[data-fv="zip"]', el).onclick = async () => { await needZip(); zipRows(inDir.map(r => ({ ...r, name: r.name.slice(pre.length) })), `${(opt.zip || 'files')}${cwd ? '_' + cwd.replace(/\//g, '_') : ''}.zip`); };
    const dv = $('[data-fv="drive"]', el); if (dv && opt.drive) dv.onclick = () => window.open(opt.drive, '_blank');
  };
  draw();
}
// a file input that takes a whole folder (sub-folders kept) — plus the usual single-file picker
const folderInput = (attrs = '') => `<input type="file" webkitdirectory directory multiple ${attrs}>`;

// ======================================================================
//  E1. engineers (design / detailing): Accept starts a working-hours timer (Sat–Thu 8–17 minus 12–13, Riyadh),
//      Finished stops it and opens the uploads; actual hours are automatic; one running job per engineer;
//      the manager can pause / resume and add estimated hours (logged); uploads by folder; review shows the folders
// ======================================================================
function workSecs(from, to) {   // working seconds between two instants, Riyadh time (UTC+3)
  const a = new Date(from).getTime(), b = new Date(to).getTime(); if (!(b > a)) return 0;
  const H = 3600e3, off = 3 * H; let sum = 0;
  const d0 = Math.floor((a + off) / (24 * H)), d1 = Math.floor((b + off) / (24 * H));
  for (let d = d0; d <= d1; d++) { const dow = (new Date(d * 24 * H).getUTCDay()); if (dow === 5) continue;   // Friday off
    for (const [s, e] of [[8, 12], [13, 17]]) { const S0 = d * 24 * H - off + s * H, E0 = d * 24 * H - off + e * H; sum += Math.max(0, Math.min(b, E0) - Math.max(a, S0)); } }
  return sum / 1000;
}
const jobSecs = j => nz(j.work_secs) + (j.work_state === 'running' && j.seg_start ? workSecs(j.seg_start, new Date()) : 0);
const hhmm = s => { const m = Math.floor(s / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const WSTATE = { running: ['in', '⏱ ' + L('شغال', 'Running')], paused: ['out', '⏸ ' + L('متوقف', 'Paused')], finished: ['ret', '🏁 ' + L('خلص — بيرفع الملفات', 'Finished — uploading')] };
async function myRunningJob(uid, except) { const { data } = await S.sb.from('eng_jobs').select('id,project_no,stage').eq('assignee', uid).eq('work_state', 'running').neq('id', except || 0).limit(1); return data?.[0] || null; }
const DET_FOLDER = ['model', 'drawings', 'reports'];
{ const base = openJob; openJob = async function (j, stage) {
    const { data: fresh } = await S.sb.from('eng_jobs').select('*').eq('id', j.id).maybeSingle(); if (fresh) j = fresh;
    await base(j, stage);
    const { bg, body, foot } = lastModal(); if (!body || !foot) return;
    const head = isHead(stage), mine = j.assignee === S.user.id || isAdm(), open = ['in_progress', 'returned'].includes(j.status);
    const reopen = async () => { const { data } = await S.sb.from('eng_jobs').select('*').eq('id', j.id).single(); bg.remove(); openJob(data, stage); };
    // ---- timer line ----
    const secs = jobSecs(j), est = nz(j.est_hours) * 3600, over = est && secs > est;
    body.insertAdjacentHTML('afterbegin', `<div class="card job-timer"><b>⏱ ${L('ساعات الشغل', 'Work hours')}:</b> <b class="num ${over ? 'neg' : 'pos'}" id="jt-v">${hhmm(secs)}</b> / ${fmt(j.est_hours || 0)} h ${L('متوقع', 'estimated')}
      ${j.work_state ? `<span class="pill ${WSTATE[j.work_state][0]}">${WSTATE[j.work_state][1]}</span>` : ''}${j.pause_reason && j.work_state === 'paused' ? ` <span class="muted">— ${esc(j.pause_reason)}</span>` : ''}
      <div class="muted" style="font-size:12px">${L('العداد بيحسب ساعات الدوام بس: السبت للخميس 8 ص – 5 م من غير البريك 12–1.', 'Counts office hours only: Sat–Thu 8 am – 5 pm, minus the 12–1 break.')}</div>
      ${(j.est_log || []).length ? `<div class="muted" style="font-size:12px">${(j.est_log || []).map(x => `+${fmt(x.h)} h — ${esc(x.by)} ${esc(String(x.at).slice(0, 10))}${x.reason ? ' — ' + esc(x.reason) : ''}`).join(' · ')}</div>` : ''}</div>`);
    if (j.work_state === 'running') { const t = setInterval(() => { const v = $('#jt-v', body); if (!v) return clearInterval(t); v.textContent = hhmm(jobSecs(j)); }, 30000); }
    // ---- Accept = start the timer (one running job per engineer) ----
    const acc = $('#oj-acc', foot); if (acc) acc.onclick = async () => { const other = await myRunningJob(j.assignee, j.id);
      if (other) return toast(`${L('عندك شغلانة شغالة', 'You already have a running job')}: ${other.project_no} — ${L('مديرك لازم يوقفها (Pause) الأول', 'your manager must pause it first')}`, true);
      const now = new Date().toISOString(); const { error } = await S.sb.from('eng_jobs').update({ status: 'in_progress', accepted_at: now, work_state: 'running', seg_start: now }).eq('id', j.id); if (error) return fail(error);
      await logEvent({ pcode: j.project_no }, 'order:' + stage + ':accepted', ME().full_name); refreshInbox(); reopen(); };
    // ---- while working: uploads closed until "Finished" ----
    if (open && j.work_state !== 'finished') {
      $$('.det-up, [data-up], #oj-up, #oj-sub, #oj-parse', bg).forEach(x => (x.closest('.field') || x).style.display = 'none'); $('.det-up', bg)?.style.setProperty('display', 'none');
      if (mine && j.work_state !== 'paused') {
        if (j.work_state !== 'running') foot.insertAdjacentHTML('afterbegin', `<button class="btn green" id="jt-go">▶ ${L('ابدأ الشغل (العداد)', 'Start work (timer)')}</button>`);
        else foot.insertAdjacentHTML('afterbegin', `<button class="btn green" id="jt-fin">🏁 Finished</button>`); }
      if (mine && j.work_state === 'paused') foot.insertAdjacentHTML('afterbegin', `<span class="muted">⏸ ${L('المدير موقف الشغلانة دي', 'Your manager paused this job')}</span>`);
    }
    if (open && j.work_state === 'finished' && mine) {
      foot.insertAdjacentHTML('afterbegin', `<button class="btn ghost" id="jt-back">↺ ${L('رجّع العداد (لسه مخلصتش)', 'Resume the timer (not finished)')}</button>`);
      // folder pickers for model / drawings / other files
      DET_FOLDER.forEach(k => { const i = $(`[data-up="${k}"]`, bg); if (i) { i.setAttribute('webkitdirectory', ''); i.setAttribute('directory', ''); i.removeAttribute('accept'); const lb = i.closest('.field')?.querySelector('label'); if (lb) lb.textContent = { model: 'Tekla Model (' + L('فولدر', 'folder') + ')', drawings: 'Drawings (' + L('فولدر', 'folder') + ')', reports: 'Other Files — DXF, IFC, reports… (' + L('فولدر', 'folder') + ')' }[k]; } });
      const sub = $(`[data-up="submission"]`, bg); if (sub) { sub.setAttribute('webkitdirectory', ''); sub.closest('.field')?.querySelector('label')?.insertAdjacentHTML('beforeend', ` (${L('فولدر', 'folder')})`); }
      // submit: hours automatic (no typing), weight check first
      const sb = $('#oj-sub', foot); if (sb) { const nb = sb.cloneNode(true); sb.replaceWith(nb);
        nb.onclick = async () => {
          if (stage === 'detailing') { const fs = await jobFiles(j.id); if (!fs.some(f => f.kind === 'bolt_list') && !$('[data-up="bolt_list"]', bg)?.files.length) return toast(L('لازم ترفع البولت ليست (Bolt List) قبل ما تسلّم', 'Upload the Bolt List before submitting'), true);
            if (!(await weightCheck(j, bg))) return; }
          nb.disabled = true;
          try { const ups = $$('[data-up]', bg).filter(i => i.files.length);
            for (const inp of ups) await attachFiles(j.project_no, stage, [...inp.files], { job_id: j.id, kind: inp.dataset.up });
            if (ups.some(i => ['assembly_list', 'part_list', 'bolt_list'].includes(i.dataset.up))) { await needXlsx(); for (const inp of ups) { const k = inp.dataset.up; if (!['assembly_list', 'part_list', 'bolt_list'].includes(k)) continue;
              let rows = k === 'bolt_list' ? await parseBoltList(inp.files[0]) : await parseTekla(inp.files[0], k); if (k === 'assembly_list') { const t = rows._total; rows = rows.filter(r => r.kind !== 'bolt'); rows._total = t; } await importItems(j, k, rows); } }
            const fs2 = await jobFiles(j.id); if (!fs2.length) { nb.disabled = false; return toast(L('لازم ترفع ملفات الشغل الأول', 'Upload the work files first'), true); }
            const hours = Math.round(nz(j.work_secs) / 36) / 100;
            const { error } = await S.sb.from('eng_jobs').update({ status: 'review', actual_hours: hours, submitted_at: new Date().toISOString() }).eq('id', j.id); if (error) throw error;
            await S.sb.from('work_hours').insert({ person_id: j.assignee || S.user.id, person_name: j.assignee_name || myName(), project_no: j.project_no, stage, job_id: j.id, hours, note: 'Rev' + revS(j.rev) + ' (auto)' });
            await logEvent({ pcode: j.project_no }, 'order:' + stage + ':review', hours + ' h'); bg.remove(); toast('Issued for Review ✔'); refreshInbox(); go(S.page);
          } catch (e) { fail(e); nb.disabled = false; } }; }
    }
    $('#jt-go', foot)?.addEventListener('click', async () => { const other = await myRunningJob(j.assignee, j.id); if (other) return toast(`${L('عندك شغلانة شغالة', 'You already have a running job')}: ${other.project_no}`, true);
      const { error } = await S.sb.from('eng_jobs').update({ work_state: 'running', seg_start: new Date().toISOString() }).eq('id', j.id); if (error) return fail(error); reopen(); });
    $('#jt-fin', foot)?.addEventListener('click', async () => { if (!(await confirmBox(L('خلصت الشغل؟ العداد هيقف وتتفتح خانات رفع الملفات.', 'Finished? The timer stops and the uploads open.')))) return;
      const add = j.seg_start ? workSecs(j.seg_start, new Date()) : 0; const { error } = await S.sb.from('eng_jobs').update({ work_state: 'finished', work_secs: nz(j.work_secs) + add, seg_start: null, finished_at: new Date().toISOString() }).eq('id', j.id); if (error) return fail(error);
      await logEvent({ pcode: j.project_no }, 'note', `${stage}: Finished — ${hhmm(nz(j.work_secs) + add)} h`); reopen(); });
    $('#jt-back', foot)?.addEventListener('click', async () => { const other = await myRunningJob(j.assignee, j.id); if (other) return toast(`${L('عندك شغلانة شغالة', 'You already have a running job')}: ${other.project_no}`, true);
      const { error } = await S.sb.from('eng_jobs').update({ work_state: 'running', seg_start: new Date().toISOString() }).eq('id', j.id); if (error) return fail(error); reopen(); });
    // ---- the manager: pause / resume, add estimated hours ----
    if (head && open) {
      if (j.work_state === 'running') foot.insertAdjacentHTML('afterbegin', `<button class="btn ghost" id="jt-pause">⏸ Pause</button>`);
      if (j.work_state === 'paused') foot.insertAdjacentHTML('afterbegin', `<button class="btn green" id="jt-res">▶ Resume</button>`);
    }
    if (head && !['released', 'sent', 'approved', 'cancelled'].includes(j.status)) foot.insertAdjacentHTML('afterbegin', `<button class="btn ghost" id="jt-est">+ ${L('ساعات متوقعة', 'Est. hours')}</button>`);
    $('#jt-pause', foot)?.addEventListener('click', async () => { const r = await prompt2(L('سبب الإيقاف (مثلاً: شغلانة مستعجلة)', 'Pause reason (e.g. urgent job)'), ''); if (!r) return;
      const add = j.seg_start ? workSecs(j.seg_start, new Date()) : 0; const { error } = await S.sb.from('eng_jobs').update({ work_state: 'paused', work_secs: nz(j.work_secs) + add, seg_start: null, pause_reason: r }).eq('id', j.id); if (error) return fail(error);
      if (j.assignee) await notify('user:' + j.assignee, `⏸ ${j.project_no}: ${L('مديرك وقف الشغلانة دي', 'your manager paused this job')} — ${r}`, { project_no: j.project_no, kind: 'eng' });
      await logEvent({ pcode: j.project_no }, 'note', `${stage}: Pause — ${r} (${myName()})`); reopen(); });
    $('#jt-res', foot)?.addEventListener('click', async () => { const other = await myRunningJob(j.assignee, j.id);
      if (other && !(await confirmBox(`${L('المهندس عنده شغلانة شغالة', 'The engineer has a running job')}: ${other.project_no}. ${L('أوقفها وكمّل دي؟', 'Pause it and resume this one?')}`))) return;
      if (other) { const { data: o } = await S.sb.from('eng_jobs').select('*').eq('id', other.id).single(); await S.sb.from('eng_jobs').update({ work_state: 'paused', work_secs: nz(o.work_secs) + (o.seg_start ? workSecs(o.seg_start, new Date()) : 0), seg_start: null, pause_reason: L('اتوقفت عشان شغلانة تانية', 'paused for another job') }).eq('id', other.id); }
      const { error } = await S.sb.from('eng_jobs').update({ work_state: 'running', seg_start: new Date().toISOString(), pause_reason: null }).eq('id', j.id); if (error) return fail(error);
      if (j.assignee) await notify('user:' + j.assignee, `▶ ${j.project_no}: ${L('كمّل الشغلانة دي', 'resume this job')}`, { project_no: j.project_no, kind: 'eng' }); reopen(); });
    $('#jt-est', foot)?.addEventListener('click', async () => { const m = modal({ title: L('زيادة الساعات المتوقعة', 'Add estimated hours'), body: `<div class="form-grid"><div class="field"><label>${L('ساعات', 'Hours')} *</label><input type="number" id="je-h" value="10"></div><div class="field span2"><label>${L('السبب', 'Reason')}</label><input id="je-r"></div></div>`, foot: `<button class="btn green" id="je-ok">${L('حفظ', 'Save')}</button>` });
      $('#je-ok', m.el).onclick = async () => { const h = Number($('#je-h', m.el).value); if (!h) return toast(L('اكتب الساعات', 'Enter the hours'), true);
        const log = (j.est_log || []).concat([{ h, by: myName(), at: new Date().toISOString(), reason: $('#je-r', m.el).value.trim() || null }]);
        const { error } = await S.sb.from('eng_jobs').update({ est_hours: nz(j.est_hours) + h, est_log: log }).eq('id', j.id); if (error) return fail(error);
        await logEvent({ pcode: j.project_no }, 'note', `${stage}: ${L('الساعات المتوقعة', 'estimated hours')} +${h} → ${nz(j.est_hours) + h} h (${myName()})`); m.close(); reopen(); }; });
    // ---- the uploaded work as folders (review by the manager / PM) ----
    const fs = await jobFiles(j.id); if (fs.length && (head || can.pm() || !open)) { const fl = $('#oj-files', bg); if (fl) { fl.innerHTML = ''; await jobReview(fl, j, fs); } }
  }; }
// the detailing review: every upload, lists as tables (Assembly / Part / Bolt), folders browsable + download all
async function jobReview(el, j, fs) {
  const grp = { model: 'Tekla Model', drawings: 'Drawings', assembly_list: 'Assembly List', part_list: 'Part List', bolt_list: 'Bolt List', reports: 'Other Files', submission: L('ملفات التسليم', 'Submission') };
  const kinds = Object.keys(grp).filter(k => fs.some(f => f.kind === k)).concat([...new Set(fs.map(f => f.kind))].filter(k => !grp[k]));
  el.innerHTML = `<div class="tabs jr-tabs">${kinds.map((k, i) => `<a data-jr="${k}" class="${i ? '' : 'active'}">${esc(grp[k] || KIND_AR[k] || k || L('ملفات', 'Files'))} <span class="muted">${fs.filter(f => f.kind === k).length}</span></a>`).join('')}
    <a data-jr="__all">⬇ ${L('الفولدر كله', 'Whole folder')}</a></div><div id="jr-b"></div>`;
  const show = async k => { $$('[data-jr]', el).forEach(a => a.classList.toggle('active', a.dataset.jr === k)); const B = $('#jr-b', el);
    if (k === '__all') { await needZip(); return zipRows(fs.map(f => ({ ...f, name: (grp[f.kind] || f.kind || 'files') + '/' + f.name })), `${j.project_no}_${j.stage}_Rev${revS(j.rev)}.zip`); }
    const rows = fs.filter(f => f.kind === k);
    if (['assembly_list', 'part_list', 'bolt_list'].includes(k)) { const kind = { assembly_list: 'assembly', part_list: 'part', bolt_list: 'bolt' }[k];
      const its = await fetchAll(() => S.sb.from('fab_items').select('mark,profile,description,qty,length_mm,weight_kg,area_m2').eq('job_id', j.id).eq('kind', kind)).catch(() => []);
      const ag = {}; its.forEach(i => { const x = ag[i.mark] = ag[i.mark] || { ...i, n: 0 }; x.n += kind === 'part' || kind === 'bolt' ? nz(i.qty) || 1 : 1; });
      const L2 = Object.values(ag), tw = L2.reduce((a, x) => a + nz(x.weight_kg) * x.n, 0);
      B.innerHTML = `<div class="muted">${rows.map(r => `<span class="link" data-o="${rows.indexOf(r)}">📗 ${esc(r.name)}</span>`).join(' · ')}</div>
        <div class="tbl-wrap" style="max-height:340px"><table class="grid"><thead><tr><th>Mark</th><th>${kind === 'bolt' ? 'Description' : 'Profile'}</th><th>Qty</th>${kind === 'bolt' ? '' : '<th>Length</th><th>Wt/pc kg</th><th>Wt kg</th>'}</tr></thead><tbody>
        ${L2.map(x => `<tr><td class="ltr"><b>${esc(x.mark)}</b></td><td class="ltr">${esc(kind === 'bolt' ? x.description || '' : x.profile || '')}</td><td class="num">${fmt(x.n)}</td>${kind === 'bolt' ? '' : `<td class="num">${fmt(x.length_mm)}</td><td class="num">${fmt(x.weight_kg, 1)}</td><td class="num">${fmt(nz(x.weight_kg) * x.n, 1)}</td>`}</tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2">${L('الإجمالي', 'Total')} (${L2.length})</td><td class="num">${fmt(L2.reduce((a, x) => a + x.n, 0))}</td>${kind === 'bolt' ? '' : `<td></td><td></td><td class="num"><b>${fmt(tw / 1000, 3)} t</b></td>`}</tr></tfoot></table></div>`;
      $$('[data-o]', B).forEach(a => a.onclick = () => downloadPath(fileRef(rows[Number(a.dataset.o)]), rows[Number(a.dataset.o)].name));
    } else folderViewer(B, rows.map(r => ({ ...r })), { title: grp[k] || k, zip: `${j.project_no}_${k}` }); };
  $$('[data-jr]', el).forEach(a => a.onclick = () => show(a.dataset.jr)); if (kinds.length) show(kinds[0]);
}
// assembly vs part list weight
async function weightCheck(j, bg) {
  let wa = 0, wp = 0; const pick = async (k, kind) => { const inp = $(`[data-up="${k}"]`, bg);
    if (inp?.files.length) { await needXlsx(); const rows = await parseTekla(inp.files[0], k); return rows.filter(r => r.kind === kind).reduce((a, r) => a + nz(r.weight_kg) * (nz(r.qty) || 1), 0); }
    const its = await fetchAll(() => S.sb.from('fab_items').select('weight_kg,qty,kind').eq('job_id', j.id).eq('kind', kind)).catch(() => []);
    return its.reduce((a, i) => a + nz(i.weight_kg) * (kind === 'part' ? nz(i.qty) || 1 : 1), 0); };
  try { wa = await pick('assembly_list', 'assembly'); wp = await pick('part_list', 'part'); } catch (e) { return true; }
  if (!wa || !wp || Math.abs(wa - wp) / Math.max(wa, wp) < 0.0005) return true;
  return await new Promise(res => { const m = modal({ title: '⚠ ' + L('الأوزان مش واحدة', 'The weights differ'), body: `<p style="font-size:15px">خد بالك: الأوزان مش واحدة (الأسمبلي <b class="num">${fmt(wa / 1000, 3)}</b> طن — البارت <b class="num">${fmt(wp / 1000, 3)}</b> طن). ممكن ترجع تشيك مرة تانية.</p>`,
      foot: `<button class="btn ghost" id="wc-back">↩ ارجع أشيك</button><button class="btn green" id="wc-go">كمّل عادي ›</button>` });
    $('#wc-back', m.el).onclick = () => { m.close(); res(false); }; $('#wc-go', m.el).onclick = () => { m.close(); res(true); }; });
}

// ======================================================================
//  S1. sales: folder attach + BOQ read by RAFCO AI (stored on the order for the estimation BOQ tab)
// ======================================================================
document.addEventListener('change', e => { if (e.target?.id === 'q-dir') { const n = e.target.files.length, d = n ? (e.target.files[0].webkitRelativePath || '').split('/')[0] : ''; const s = $('#q-dirn'); if (s) s.textContent = n ? `📁 ${d} — ${n} ${L('ملف', 'files')}` : ''; } });
async function boqText(file) {   // Excel / CSV → text the AI can read (all sheets)
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return null; await needXlsx();
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return wb.SheetNames.map(n => `### ${n}\n` + XLSX.utils.sheet_to_csv(wb.Sheets[n], { blankrows: false })).join('\n\n');
}
async function boqRead(row, file) {
  toast(L('RAFCO AI بيقرا الـ BOQ…', 'RAFCO AI is reading the BOQ…'));
  try { const t = await boqText(file); const it = t ? { blob: new Blob([t], { type: 'text/plain' }), name: file.name.replace(/\.\w+$/, '.txt') } : { blob: file, name: file.name };
    const j = await aiRead('boq', [it], `${row.pcode} ${row.project_name || ''}`);
    const items = (j?.items || []).map((x, i) => ({ ...x, i: i + 1, rate: null }));
    const { error } = await S.sb.from('rfqs').update({ boq: { file: file.name, read_at: new Date().toISOString(), currency: j?.currency || 'SAR', notes: j?.notes || null, items } }).eq('id', row.id); if (error) throw error;
    toast(`✔ BOQ: ${items.length} ${L('بند اتقرا', 'items read')}`); await logEvent(row, 'note', `BOQ ${file.name}: ${items.length} ${L('بند', 'items')} (RAFCO AI)`);
  } catch (e) { toast(L('ماقدرش يقرا الـ BOQ', 'Could not read the BOQ') + ': ' + (e.message || e), true); }
}

// ======================================================================
//  S2. order "Folders": Client Files (with RevNN folders + New), Quotation, Contract — browse, open, download, Drive link
// ======================================================================
async function rfqFolders(B, r, canUp) {
  const [reg, legacy, docs, cons] = await Promise.all([fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', r.pcode).in('folder', ['rfq', 'quotation', 'contract'])).catch(() => []),
    listFiles(r.pcode).catch(() => []), fetchAll(() => S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev')).catch(() => []),
    fetchAll(() => S.sb.from('contracts').select('*').eq('rfq_id', r.id).order('id')).catch(() => [])]);
  const regPaths = new Set(reg.map(f => fileRef(f))), seen = new Set();
  const rows = f => reg.filter(x => x.folder === f).map(x => ({ ...x, path: fileRef(x) }))
    .concat(legacy.filter(x => x.folder === f && !regPaths.has(x.path)).map(x => ({ name: x.name, path: x.path, created_at: x.at, uploaded_by_name: x.by })))
    .filter(x => { const k = x.path; if (seen.has(k)) return false; seen.add(k); return true; });
  const quoteRows = rows('quotation').concat(docs.flatMap(d => [d.docx_path, d.pdf_path].filter(Boolean).filter(p => !seen.has(p)).map(p => { seen.add(p); return { name: `Rev${revS(d.rev)}/${p.split('/').pop().replace(/^[a-z0-9]+_/, '')}`, path: p, created_at: d.released_at || d.created_at, uploaded_by_name: d.approved_by_name || '' }; })));
  const conRows = rows('contract').concat(cons.filter(c => c.file_path && !seen.has(c.file_path)).map(c => ({ name: c.file_path.split('/').pop().replace(/^[a-z0-9]+_/, ''), path: c.file_path, created_at: c.created_at })));
  const client = rows('rfq'), lastSeen = S._fvSeen?.[r.pcode] || null;
  const F = [['client', '📂 Client Files', client], ['quote', '📄 Quotation', quoteRows], ['contract', '📑 Contract', conRows]];
  const drive = r.drive_link || null;
  B.innerHTML = `<div class="fv-tiles">${F.map(([k, t, rs]) => `<div class="card fv-tile" data-fk="${k}"><b>${t}</b><div class="muted">${rs.length} ${L('ملف', 'files')}${k === 'client' && rs.some(x => /^Rev\d+\//.test(x.name)) ? ' · Rev' : ''}</div></div>`).join('')}</div>
    ${canUp ? `<div style="margin:8px 0;display:flex;gap:8px;flex-wrap:wrap"><label class="btn ghost sm">⬆ ${L('رفع ملفات للعميل', 'Upload client files')}<input type="file" id="fv-up" multiple hidden></label><label class="btn ghost sm">📁 Attach folder<input type="file" id="fv-upd" webkitdirectory directory multiple hidden></label></div>` : ''}<div id="fv-b"></div>`;
  const open = k => { const [, t, rs] = F.find(x => x[0] === k); $$('.fv-tile', B).forEach(x => x.classList.toggle('active', x.dataset.fk === k));
    const lastRev = Math.max(0, ...client.map(x => Number((x.name.match(/^Rev(\d+)\//) || [])[1]) || 0));
    folderViewer($('#fv-b', B), rs, { title: t.replace(/^\S+\s/, ''), zip: `${r.pcode}_${k}`, drive, isNew: k === 'client' && lastRev ? x => x.name.startsWith('Rev' + String(lastRev).padStart(2, '0') + '/') : null }); };
  $$('.fv-tile', B).forEach(x => { x.onclick = () => open(x.dataset.fk); x.ondblclick = () => open(x.dataset.fk); });
  open('client');
  const up = async fs => { if (!fs.length) return; toast(L('جاري الرفع…', 'Uploading…')); try { await attachFiles(r.pcode, 'rfq', fs, { kind: 'client' }); toast('✔'); rfqFolders(B, r, canUp); } catch (e) { fail(e); } };
  $('#fv-up', B)?.addEventListener('change', e => up([...e.target.files])); $('#fv-upd', B)?.addEventListener('change', e => up([...e.target.files]));
}
// "Client asked for revision": the revised files go to Client Files/RevNN (marked New for the estimator)
async function revisionFiles(r) {
  const reg = await fetchAll(() => S.sb.from('project_files').select('name').eq('pcode', r.pcode).eq('folder', 'rfq')).catch(() => []);
  const n = Math.max(0, ...reg.map(f => Number((f.name.match(/^Rev(\d+)\//) || [])[1]) || 0)) + 1, rev = 'Rev' + String(n).padStart(2, '0');
  return { rev, put: async files => { for (const f of files) f._rel = `${rev}/${f.webkitRelativePath || f.name}`; await attachFiles(r.pcode, 'rfq', files, { kind: 'client_rev' }); } };
}

{ const base = wireFlow; wireFlow = function (r) { base(r);
    const b = $('[data-fa="revise"]'); if (!b) return;
    b.onclick = () => { const m = modal({ title: L('العميل طلب تعديل', 'Client asked for revision') + ' — ' + r.pcode, body: `<div class="field"><label>${L('الكومنتات / التعديل المطلوب', 'Comments / requested changes')} *</label><textarea id="rv-n" rows="4"></textarea></div>
        <div class="field"><label>📁 Revised files (${L('من العميل', 'from the client')})</label><div class="up-row"><input type="file" id="rv-f" multiple><label class="btn ghost sm">📁 Attach folder<input type="file" id="rv-d" webkitdirectory directory multiple hidden></label></div>
        <div class="muted" style="font-size:12px">${L('بتتحفظ في Folders › Client Files › RevNN وبتظهر للاستيميشن كـ New', 'Saved in Folders › Client Files › RevNN, shown to Estimation as New')}</div></div>`, foot: `<button class="btn green" id="rv-ok">${L('إرسال للاستيميشن', 'Send to Estimation')}</button>` });
      $('#rv-ok', m.el).onclick = async () => { const n = $('#rv-n', m.el).value.trim(); if (!n) return toast(L('الكومنت إجباري', 'A comment is required'), true);
        const fs = [...$('#rv-f', m.el).files, ...$('#rv-d', m.el).files]; $('#rv-ok', m.el).disabled = true;
        try { let tag = ''; if (fs.length) { const rv = await revisionFiles(r); await rv.put(fs); tag = ` — 📁 Folders › Client Files › ${rv.rev} (${fs.length})`; }
          await logEvent(r, 'client:revise', n + tag); const { error } = await S.sb.from('rfqs').update({ status: 'estimating' }).eq('id', r.id); if (error) throw error;
          await notify(['engineering', 'dept:estimation'], `↩ ${r.pcode}: ${L('العميل طلب تعديل', 'client asked for revision')} — ${n}${tag}`, { project_no: r.pcode, kind: 'rfq_e', ref: r.id });
          m.close(); refreshInbox(); openRfq(r.id); } catch (e) { fail(e); $('#rv-ok', m.el).disabled = false; } }; }; }; }

// ======================================================================
//  S3. estimation BOQ tab: the client's BOQ items (read by RAFCO AI) like a sheet, unit rates typed per item; pricing mode
// ======================================================================
async function boqTab(el, r, ed) {
  const { data: fr } = await S.sb.from('rfqs').select('boq').eq('id', r.id).maybeSingle(); const Q = r.boq = fr?.boq || r.boq || { items: [] };
  const I = Q.items || [];
  const tot = () => I.reduce((a, x) => a + nz(x.qty) * nz(x.rate), 0);
  const draw = () => { let sec = null;
    el.innerHTML = `<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>📋 BOQ</b> ${Q.file ? `<span class="muted ltr">${esc(Q.file)}</span>` : ''}<div class="grow"></div>
        <label>${L('طريقة التسعير في الكوتيشن', 'Quotation pricing')}: <select id="bq-mode" ${ed ? '' : 'disabled'}><option value="normal" ${Q.mode !== 'boq' ? 'selected' : ''}>${L('بطريقتي (بنود من عندي)', 'My own items')}</option><option value="boq" ${Q.mode === 'boq' ? 'selected' : ''}>${L('على الـ BOQ (بنود العميل)', 'On the client BOQ')}</option></select></label>
        ${ed ? `<label class="btn ghost sm">⬆ ${L('رفع / قراءة BOQ', 'Upload / read BOQ')}<input type="file" id="bq-up" accept=".xlsx,.xls,.csv,.pdf" hidden></label><button class="btn ghost sm" id="bq-add">+ ${L('بند', 'Item')}</button><button class="btn green sm" id="bq-save">${L('حفظ', 'Save')}</button>` : ''}</div>
      ${Q.notes ? `<div class="muted" style="font-size:12px">RAFCO AI: ${esc(Q.notes)}</div>` : ''}
      <div class="tbl-wrap xl" style="max-height:calc(100vh - 360px)"><table class="xlsheet boq"><thead><tr><th>#</th><th>Ref</th><th>Description</th><th>Unit</th><th>Qty</th><th>Unit rate (SAR)</th><th>Amount (SAR)</th>${ed ? '<th></th>' : ''}</tr></thead><tbody>
      ${I.map((x, i) => { const h = x.section && x.section !== sec ? (sec = x.section, `<tr class="grp"><td colspan="${ed ? 8 : 7}">${esc(x.section)}</td></tr>`) : ''; return h + `<tr><td>${i + 1}</td>
        <td><input data-b="${i}.ref" value="${esc(x.ref || '')}" style="width:60px" ${ed ? '' : 'disabled'}></td><td><textarea data-b="${i}.description" rows="2" style="min-width:320px" ${ed ? '' : 'disabled'}>${esc(x.description || '')}</textarea></td>
        <td><input data-b="${i}.unit" value="${esc(x.unit || '')}" style="width:60px" ${ed ? '' : 'disabled'}></td><td><input data-b="${i}.qty" class="num" value="${esc(x.qty ?? '')}" style="width:80px" ${ed ? '' : 'disabled'}></td>
        <td class="in"><input data-b="${i}.rate" class="num" value="${esc(x.rate ?? '')}" style="width:100px" ${ed ? '' : 'disabled'}></td><td class="num" data-am="${i}">${money(nz(x.qty) * nz(x.rate))}</td>${ed ? `<td><span class="del-line" data-bx="${i}">✕</span></td>` : ''}</tr>`; }).join('') || `<tr><td colspan="8" class="muted">${L('مفيش BOQ — السيلز يرفعها مع الأوردر أو ارفعها من هنا', 'No BOQ — Sales attach it with the order, or upload it here')}</td></tr>`}</tbody>
      <tfoot><tr><td colspan="6" class="r"><b>Total (excl. VAT)</b></td><td class="num"><b id="bq-t">${money(tot())}</b></td>${ed ? '<td></td>' : ''}</tr></tfoot></table></div></div>`;
    $$('[data-b]', el).forEach(x => x.oninput = () => { const [i, k] = x.dataset.b.split('.'); I[i][k] = ['qty', 'rate'].includes(k) ? (x.value === '' ? null : Number(x.value)) : x.value; if (['qty', 'rate'].includes(k)) { $(`[data-am="${i}"]`, el).textContent = money(nz(I[i].qty) * nz(I[i].rate)); $('#bq-t', el).textContent = money(tot()); } });
    $$('[data-bx]', el).forEach(x => x.onclick = () => { I.splice(Number(x.dataset.bx), 1); draw(); });
    if (!ed) return;
    $('#bq-add', el).onclick = () => { I.push({ i: I.length + 1, description: '', unit: '', qty: null, rate: null }); draw(); };
    $('#bq-save', el).onclick = save;
    $('#bq-mode', el).onchange = () => { Q.mode = $('#bq-mode', el).value; save(); };
    $('#bq-up', el).onchange = async e => { const f = e.target.files[0]; if (!f) return; await attachFiles(r.pcode, 'rfq', [f], { kind: 'boq' }); await boqRead(r, f); boqTab(el, r, ed); };
  };
  const save = async () => { Q.items = I; const { error } = await S.sb.from('rfqs').update({ boq: Q }).eq('id', r.id); if (error) return fail(error); toast(L('اتحفظ ✔', 'Saved ✔')); };
  draw();
}

// ======================================================================
//  S4. quotation: "Check specs by RAFCO AI" (client files vs. the specs written by the estimator — red notes, Apply / Ignore)
//      and the full preview (details, buildings, prices table, notes, payment) like the Word
// ======================================================================
async function clientFileItems(r, maxMB = 18) {   // client files the AI can read (PDF, images, Excel/CSV → text)
  const reg = await fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', r.pcode).eq('folder', 'rfq').order('id', { ascending: false })).catch(() => []);
  const legacy = (await listFiles(r.pcode).catch(() => [])).filter(x => x.folder === 'rfq');
  const all = reg.map(x => ({ name: x.name, path: fileRef(x), size: x.size })).concat(legacy.filter(x => !reg.some(y => fileRef(y) === x.path)).map(x => ({ name: x.name, path: x.path, size: x.size })));
  const ok = all.filter(x => /\.(pdf|png|jpe?g|webp|xlsx?|csv)$/i.test(x.name)), out = []; let tot = 0;
  for (const f of ok) { if (out.length >= 10 || tot + nz(f.size) > maxMB * 1048576) continue; try { const { blob } = await getBlob(f.path); tot += blob.size;
      if (/\.(xlsx?|csv)$/i.test(f.name)) { await needXlsx(); const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' }); out.push({ blob: new Blob([wb.SheetNames.map(n => `### ${n}\n` + XLSX.utils.sheet_to_csv(wb.Sheets[n], { blankrows: false })).join('\n\n')], { type: 'text/plain' }), name: f.name + '.txt' }); }
      else out.push({ blob, name: f.name.split('/').pop() }); } catch (e) { console.warn(e); } }
  return { items: out, total: all.length, skipped: ok.length - out.length };
}
async function specCheck(D, r, after) {
  const fields = {}; ['project_title', 'location', 'scope_title', 'scope_subtitle', 'finish_cold', 'finish_main'].forEach(k => { fields[k] = D[k] ?? ''; });
  D.buildings.forEach(b => QB_FIELDS.forEach(([k, l]) => { if (k !== '§' && k !== 'name') fields[`${b.name}.${k}`] = `${b[k] ?? ''}   (${l})`; }));
  const m = modal({ title: '✨ Check specs by RAFCO AI — ' + r.pcode, body: `<div class="loading">${L('RAFCO AI بيقرا ملفات العميل ويقارنها بمواصفاتك…', 'RAFCO AI is reading the client files and comparing them with your specs…')}</div>`, foot: '' });
  try { const { items, total, skipped } = await clientFileItems(r); if (!items.length) throw new Error(L('مفيش ملفات عميل تتقري (PDF / صور / Excel) في Client Files', 'No readable client files (PDF / images / Excel) in Client Files'));
    const j = await aiRead('spec_check', items, 'ESTIMATE FIELDS (key: value):\n' + JSON.stringify(fields, null, 1));
    D._chk = (j?.notes || []).filter(n => n.key && fields[n.key] !== undefined).map(n => ({ ...n, st: 'open' }));
    m.close(); after();
    modal({ title: '✨ RAFCO AI', body: `<p>${D._chk.length ? `${D._chk.length} ${L('ملاحظة بالأحمر تحت الخانات — طبّق أو تجاهل', 'notes in red under the fields — Apply or Ignore')}` : '✔ ' + L('مفيش اختلافات واضحة بين مواصفاتك وملفات العميل', 'No clear differences between your specs and the client files')}</p>
      ${(j?.missing || []).length ? `<b>${L('حاجات في ملفات العميل مالهاش خانة', 'Client requirements with no field')}:</b><ul class="ltr">${j.missing.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${j?.summary ? `<div class="muted ltr">${esc(j.summary)}</div>` : ''}
      <div class="muted" style="font-size:12px">${L('اتقرا', 'Read')} ${items.length} ${L('من', 'of')} ${total} ${L('ملف', 'files')}${skipped ? ` — ${skipped} ${L('اتسابوا (الحجم)', 'skipped (size)')}` : ''}</div>`, foot: '' });
  } catch (e) { $('.modal-b', m.el).innerHTML = `<div class="msg err">${esc(e.message || e)}</div>`; }
}
function chkMarks(D, B, bi, ed, redraw) {
  const b = D.buildings[bi];
  (D._chk || []).filter(n => n.st === 'open').forEach((n, i) => {
    const [a, k] = n.key.includes('.') ? n.key.split('.') : [null, n.key]; if (a && a !== b?.name) return;
    const el = $(`[data-p="${a ? 'b.' + k : k}"]`, B); if (!el) return;
    el.classList.add('chk-bad');
    el.closest('.field')?.insertAdjacentHTML('beforeend', `<div class="chk-note" dir="rtl">⚠ ${esc(n.message_ar || n.message_en || '')}${n.source ? ` <span class="muted">(${esc(n.source)})</span>` : ''}
      ${ed ? `<div>${n.apply != null ? `<button class="btn green sm" data-ck="${D._chk.indexOf(n)}" data-a="1">${L('طبّق', 'Apply')}: <span class="ltr">${esc(n.apply)}</span></button>` : ''} <button class="btn ghost sm" data-ck="${D._chk.indexOf(n)}" data-a="0">${L('تجاهل', 'Ignore')}</button></div>` : ''}</div>`); });
  if (!ed) return;
  $$('[data-ck]', B).forEach(x => x.onclick = () => { const n = D._chk[Number(x.dataset.ck)]; if (x.dataset.a === '1') { const [a, k] = n.key.includes('.') ? n.key.split('.') : [null, n.key];
      if (a) { const bb = D.buildings.find(q => q.name === a); if (bb) bb[k] = String(n.apply); } else D[k] = String(n.apply); }
    n.st = x.dataset.a === '1' ? 'applied' : 'ignored'; redraw(); });
}
function quotePreviewHtml(D) {
  const e = v => esc(v ?? ''), t = (D.items || []).reduce((a, i) => a + nz(i.amount), 0), br = v => e(v).replace(/\n/g, '<br>');
  const kv = rows => `<table class="qt"><tbody>${rows.map(([k, v]) => `<tr><td class="lbl" style="width:200px">${e(k)}</td><td>${br(v)}</td></tr>`).join('')}</tbody></table>`;
  return `<div class="qprev" dir="ltr"><h2 class="doc-t">QUOTATION</h2>
    ${kv([['Ref', `RAFCO_Quotation_${D.ref} — Rev${D.rev}`], ['Date', D.date], ['Client', D.client], ['Attn', D.attn], ['Project', D.project_title], ['Location', D.location], ['Scope', `${D.scope_title} ${D.scope_subtitle || ''}`],
      ['Finishing — cold formed', D.finish_cold], ['Finishing — main members', D.finish_main], ['Fabrication & supply time', D.supply_period], ['Erection time', D.erection_period], ['Validity', D.validity]])}
    <h3>10) Building description</h3><div class="qp-b">${(D.buildings || []).map(b => `<div><b>${e(b.name)}</b>${kv(QB_FIELDS.filter(([k]) => k !== '§' && k !== 'name' && String(b[k] ?? '').trim()).map(([k, l]) => [l, b[k]]))}</div>`).join('')}</div>
    ${Object.entries(QT_SUB).filter(([k]) => (D[k] || []).length).map(([k, s]) => `<h3>${s.t}</h3><table class="qt"><thead><tr><th>#</th>${s.cols.map(c => `<th>${e(c[1])}</th>`).join('')}</tr></thead><tbody>${D[k].map((x, i) => `<tr><td>${i + 1}</td>${s.cols.map(c => `<td>${e(x[c[0]])}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('')}
    <h3>11) Prices</h3><table class="qt"><thead><tr><th>#</th><th>Description</th><th>Unit</th><th>Qty</th><th>Price / Unit</th><th>Total Price (SAR)</th></tr></thead><tbody>
      ${(D.items || []).map((it, i) => `<tr><td class="c">${i + 1}</td><td>${br(it.desc)}</td><td class="c">${e(it.unit)}</td><td class="r">${e(it.qty)}</td><td class="r">${nz(it.unit_price) ? n2(it.unit_price) : ''}</td><td class="r">${n2(it.amount)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5" class="r">TOTAL (SAR)</td><td class="r">${n2(t)}</td></tr><tr><td colspan="5" class="r">VAT 15% (SAR)</td><td class="r">${n2(t * 0.15)}</td></tr><tr class="tot"><td colspan="5" class="r">Total with VAT 15% (SAR)</td><td class="r"><b>${n2(t * 1.15)}</b></td></tr></tfoot></table>
    <p><i>Only / ${e(numWords(t * 1.15))} SAR</i></p>
    <h3>Notes</h3><ol>${(D.notes || []).map(x => `<li>${e(x)}</li>`).join('')}</ol><h3>Payment terms</h3><ol>${(D.payment || []).map(x => `<li>${e(x)}</li>`).join('')}</ol></div>`;
}
function quotePreview(D, r, extra = '') { modal({ wide: true, title: `👁 RAFCO_Quotation_${D.ref || r?.pcode || ''} — Rev${D.rev}`, body: quotePreviewHtml(D) + extra, foot: '' }); }
{ const base = wireFlow; wireFlow = function (r) { base(r); const b = $('[data-fa="q_view"]'); if (!b) return;
    b.onclick = async () => { const { data: d } = await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }).limit(1).maybeSingle(); if (!d?.data) return toast(L('مفيش عرض', 'No quotation'), true);
      quotePreview(d.data, r); const { foot } = lastModal(); if (foot && (d.docx_path || d.pdf_path)) { foot.innerHTML = `${d.docx_path ? '<button class="btn ghost" id="qv-w">Word</button>' : ''}${d.pdf_path ? '<button class="btn ghost" id="qv-p">PDF</button>' : ''}`;
        $('#qv-w', foot)?.addEventListener('click', () => downloadPath(d.docx_path)); $('#qv-p', foot)?.addEventListener('click', () => downloadPath(d.pdf_path)); } }; }; }

// ======================================================================
//  I1. Inbox: date & time of every item, newest first ("Inbox" in English everywhere)
// ======================================================================
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base();
    try { const ids = out.items.filter(i => i[3] === 'notice').map(i => i[4]);
      const T = {}; for (let k = 0; k < ids.length; k += 200) (await fetchAll(() => S.sb.from('notices').select('id,created_at').in('id', ids.slice(k, k + 200)))).forEach(n => { T[n.id] = n.created_at; });
      out.items.forEach(i => { if (i[3] === 'notice') i[5] = T[i[4]] || null; });
      out.items.sort((a, b) => String(b[5] || '9999').localeCompare(String(a[5] || '9999'))); } catch (e) { console.warn(e); }
    return out; }; }
const dtShort = s => { if (!s) return ''; const d = new Date(s); return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
pageInbox = async function () {
  await refreshInbox(true);
  const mn = k => k === 'admin' ? 'CEO' : MODULES[k] ? L(MODULES[k].ar, MODULES[k].en) : k;
  $('#page').innerHTML = `<div class="page-head"><h1>Inbox</h1></div>
    ${INBOX.items.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('التاريخ والوقت', 'Date & time')}</th><th>${L('القسم', 'Module')}</th><th>${L('رقم المشروع', 'Project No.')}</th><th>${L('المطلوب', 'To do')}</th></tr></thead><tbody>
    ${INBOX.items.map((i, k) => `<tr data-k="${k}" style="cursor:pointer"><td class="num" style="white-space:nowrap">${i[5] ? esc(dtShort(i[5])) : `<span class="pill ret">${L('مفتوح', 'Open')}</span>`}</td><td>${esc(mn(i[0]))}</td><td><b class="ltr">${esc(i[1])}</b></td><td>${i[3] === 'notice' ? '🔔 ' : ''}${esc(i[2])}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty">${L('مفيش حاجة مستنياك ✔', 'Nothing waiting for you ✔')}</div>`}`;
  $$('tr[data-k]').forEach(tr => tr.onclick = () => openByCode(INBOX.items[Number(tr.dataset.k)]));
};
PAGES.inbox.t = 'Inbox';
{ const base = paintBadges; paintBadges = function () { base(); const ib = $('#nav-links a[data-p="inbox"] .t'); if (ib) ib.innerHTML = 'Inbox' + (INBOX.items?.length ? ` <span class="badge in-nav">${INBOX.items.length}</span>` : ''); }; }

// ======================================================================
//  M1. PM: a due payment (Payment schedule "Due") → "⚠ invoice due — request it" next to the project name and on its card
// ======================================================================
async function loadDue(force) { if (force || !S._dueAt || Date.now() - S._dueAt > 60000) { const ps = await fetchAll(() => S.sb.from('pay_schedule').select('project_no,seq,status').eq('status', 'due')).catch(() => []);
    S._due = {}; ps.forEach(p => { (S._due[p.project_no] = S._due[p.project_no] || []).push(p.seq); }); S._dueAt = Date.now(); } return S._due; }
{ const base = openProject; openProject = async function (code, tab) { await base(code, tab);
    try { const d = (await loadDue(true))[code]; const h = $('#page .page-head'); if (d && h && !$('#pj-due') && (can.pm() || isCEO())) {
        h.querySelector('h1:last-of-type')?.insertAdjacentHTML('afterend', `<span class="pill out due-pill" id="pj-due" style="cursor:pointer">⚠ ${L('في فاتورة مستحقة — اطلبها', 'Invoice due — request it')} (${L('دفعة', 'payment')} ${d.join(', ')})</span>`);
        $('#pj-due').onclick = () => openProject(code, 'pay'); } } catch (e) { console.warn(e); } }; }
new MutationObserver(() => { if (!S._due || !/^pm/.test(S.page || '') || !(can.pm() || isCEO())) return; $$('.pcard[data-pc]').forEach(c => { const d = S._due[c.dataset.pc]; if (!d || c.dataset.due) return; c.dataset.due = '1';
  $('.pc-no', c)?.insertAdjacentHTML('beforeend', ` <span class="pill out" title="${L('فاتورة مستحقة — اطلبها', 'Invoice due — request it')}">⚠ ${L('فاتورة مستحقة', 'Invoice due')}</span>`); }); }).observe(document.body, { childList: true, subtree: true });
{ const base = inboxCounts; inboxCounts = async function () { const out = await base(); try { await loadDue(); } catch (e) {} return out; }; }

// ======================================================================
//  A1. invoices: proforma (PI-…, no ZATCA QR, not posted) → "Convert to tax invoice"; Customer PO + supply reference filled automatically;
//      view-only invoice + PDF for the PM and the salesperson; sales "Payment received" with the slip (one place) → accounts confirm → bank + Paid + PM
// ======================================================================
async function irContext(r) {   // project, client partner, contract PO, the schedule line of this request
  await accLoad();
  const { data: pj } = await S.sb.from('v_projects').select('*').eq('project_no', r.project_no).maybeSingle();
  const { data: con } = await S.sb.from('contracts').select('po_no,po_date').eq('pcode', r.project_no).eq('status', 'approved').order('id', { ascending: false }).limit(1).maybeSingle();
  const { data: ps } = await S.sb.from('pay_schedule').select('seq,description,pct,event').eq('ir_id', r.id).maybeSingle();
  let pt = ACC.partners.find(x => pj?.client_id && x.client_id === pj.client_id) || ACC.partners.find(x => x.name.toLowerCase() === String(pj?.client_name || '').toLowerCase());
  if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: pj?.client_name || r.project_no, kind: 'customer', client_id: pj?.client_id || null }).select().single(); if (error) throw error; ACC.partners.push(data); pt = data; }
  const supply = ps ? `Payment ${ps.seq} — ${ps.description || MILESTONES[r.milestone] || r.milestone}${ps.pct ? ' ' + fmt(ps.pct) + '%' : ''}` : `${MILESTONES[r.milestone] || r.milestone}${r.pct ? ' ' + fmt(r.pct) + '%' : ''}`;
  const lines = [{ label: `${pj?.name || r.project_no} — ${MILESTONES[r.milestone] || r.milestone}${r.pct ? ' (' + fmt(r.pct) + '%)' : ''}${r.description ? ' — ' + r.description : ''}`, account_id: (accBy('401000') || {}).id, qty: 1, price: nz(r.amount), tax: 15 }];
  return { pj, pt, po: con?.po_no || null, supply, lines };
}
async function issueTaxFromRequest(r, pf) {
  const X = await irContext(r), due = new Date(); due.setDate(due.getDate() + 30);
  const { data: mv, error } = await S.sb.from('acc_moves').insert({ move_type: 'out_invoice', journal_id: ACC.jrn.find(j => j.type === 'sale')?.id || null, move_date: today(), due_date: due.toISOString().slice(0, 10), partner_id: X.pt.id, project_no: r.project_no,
    ref: (pf ? pf.pi_no + ' → ' : '') + L('طلب فاتورة', 'Invoice request') + ' #' + r.id, lines: pf?.lines || X.lines, amount_untaxed: nz(r.amount), amount_tax: nz(r.amount) * 0.15, amount_total: nz(r.amount) * 1.15, state: 'draft', po_ref: X.po, supply_ref: X.supply }).select().single(); if (error) throw error;
  await S.sb.from('invoice_requests').update({ move_id: mv.id }).eq('id', r.id);
  if (pf) await S.sb.from('proformas').update({ move_id: mv.id, converted_at: new Date().toISOString(), converted_by_name: myName() }).eq('id', pf.id);
  toast(L('اتعملت مسودة الفاتورة الضريبية — راجع ورحّلها', 'Draft tax invoice created — check and post it')); editMove(mv, 'out_invoice');
}
openInvReq = async function (r) {
  const fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', r.project_no).eq('kind', 'inv_request').eq('job_id', r.id)).catch(() => []);
  const { data: pf } = await S.sb.from('proformas').select('*').eq('ir_id', r.id).maybeSingle();
  const m = modal({ title: `🧾 ${r.project_no} — ${MILESTONES[r.milestone] || r.milestone}`, body: `<p>${L('القيمة قبل الضريبة', 'Amount before VAT')}: <b class="num">${money(r.amount)}</b>${r.pct ? ` (${fmt(r.pct)}% ${L('من العقد', 'of the contract')})` : ''}</p>
      <p>${esc(r.description || '')}</p>${pf ? `<div class="msg wait">📄 Proforma <b class="ltr">${esc(pf.pi_no)}</b> ${esc(String(pf.created_at).slice(0, 10))} <span class="link" id="iq-pfp">PDF</span></div>` : ''}<h3 class="sec">${L('المرفقات', 'Attachments')}</h3>${filesHtml(fs)}
      <div class="field"><label>${L('سبب الرفض (لو هترفض)', 'Reason (if rejecting)')}</label><input id="iq-n"></div>`,
    foot: `<button class="btn red" id="iq-x">✖ ${L('رفض', 'Reject')}</button>${pf ? '' : `<button class="btn ghost" id="iq-pf">📄 ${L('إصدار فاتورة مبدئية (Proforma)', 'Issue the proforma invoice')}</button>`}<button class="btn green" id="iq-ok">🧾 ${pf ? 'Convert to tax invoice' : L('إصدار الفاتورة الضريبية', 'Issue the tax invoice')}</button>` });
  wireFiles(m.el, fs); $('#iq-pfp', m.el)?.addEventListener('click', () => printProforma(pf));
  $('#iq-x', m.el).onclick = async () => { const n = $('#iq-n', m.el).value.trim(); if (!n) return toast(L('اكتب السبب', 'Write the reason'), true);
    await S.sb.from('invoice_requests').update({ status: 'rejected', reject_reason: n, decided_by_name: myName(), decided_at: new Date().toISOString() }).eq('id', r.id); m.close(); refreshInbox(); go(S.page); };
  $('#iq-ok', m.el).onclick = async () => { try { m.close(); await issueTaxFromRequest(r, pf); } catch (e) { fail(e); } };
  $('#iq-pf', m.el)?.addEventListener('click', async () => { try { const X = await irContext(r); const { data: no } = await S.sb.rpc('next_pi_no');
      const { data: p, error } = await S.sb.from('proformas').insert({ pi_no: no, ir_id: r.id, project_no: r.project_no, partner_id: X.pt.id, pi_date: today(), lines: X.lines, amount_untaxed: nz(r.amount), amount_tax: nz(r.amount) * 0.15, amount_total: nz(r.amount) * 1.15, po_ref: X.po, supply_ref: X.supply, by_name: myName() }).select().single(); if (error) throw error;
      await S.sb.from('invoice_requests').update({ status: 'proforma' }).eq('id', r.id);
      await logEvent({ pcode: r.project_no }, 'note', `Proforma ${no} — ${money(nz(r.amount) * 1.15)}`); await notify(['pm'], `📄 ${r.project_no}: Proforma ${no} ${L('اتصدرت', 'issued')} — ${money(nz(r.amount) * 1.15)}`, { project_no: r.project_no, kind: 'pm' });
      m.close(); toast('Proforma ' + no + ' ✔'); printProforma(p); refreshInbox(); go(S.page); } catch (e) { fail(e); } });
};
async function printProforma(p) {
  const co = await companyInfo(); if (!ACC.partners.length) await accLoad(); const pt = ACC.partners.find(x => x.id === p.partner_id) || {}, e = v => esc(v ?? ''), n2b = v => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  await printDoc(`<h2 class="doc-t">PROFORMA INVOICE — فاتورة مبدئية</h2>
    <table class="qt meta2"><tbody><tr><td class="lbl">Customer / العميل</td><td><b>${e(pt.name_ar || pt.name)}</b>${pt.vat_no ? '<br>VAT No.: ' + e(pt.vat_no) : ''}</td><td class="lbl">PI No.</td><td><b>${e(p.pi_no)}</b></td></tr>
      <tr><td class="lbl">Project / المشروع</td><td>${e(p.project_no)} – ${e(pname(p.project_no))}</td><td class="lbl">Date</td><td>${e(p.pi_date)}</td></tr>
      <tr><td class="lbl">Customer PO / أمر الشراء</td><td>${e(p.po_ref)}</td><td class="lbl">Supply ref.</td><td>${e(p.supply_ref)}</td></tr></tbody></table>
    <table class="qt po-lines"><thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Price</th><th>Amount (SAR)</th></tr></thead><tbody>${(p.lines || []).map((l, i) => `<tr><td class="c">${i + 1}</td><td>${e(l.label)}</td><td class="r">${n2b(l.qty)}</td><td class="r">${n2b(l.price)}</td><td class="r">${n2b(nz(l.qty) * nz(l.price))}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="4" class="r">Total excl. VAT</td><td class="r">${n2b(p.amount_untaxed)}</td></tr><tr><td colspan="4" class="r">VAT 15%</td><td class="r">${n2b(p.amount_tax)}</td></tr><tr class="tot"><td colspan="4" class="r">Total (SAR)</td><td class="r">${n2b(p.amount_total)}</td></tr></tfoot></table>
    <p>${e(amountWordsAr(nz(p.amount_total)))}</p>
    <p class="muted" style="font-size:11px">This is a proforma invoice for payment request only — not a tax invoice. A tax invoice will be issued on payment. — فاتورة مبدئية لطلب الدفع فقط وليست فاتورة ضريبية.</p>
    <p style="font-size:11px">${e(co.name_en || 'RAFCO')} — VAT No ${e(co.vat)} — C.R ${e(co.cr)}</p>`, `${p.pi_no} - ${String(pt.name || '').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`);
}
// invoice requests list: proformas waiting to be converted
{ const base = pageInvReqs; pageInvReqs = async function () { await base(); const ps = await fetchAll(() => S.sb.from('proformas').select('*').is('move_id', null).order('id', { ascending: false })).catch(() => []); if (!ps.length) return;
    $('#iq-g').insertAdjacentHTML('beforebegin', `<div class="card"><h3 class="sec" style="margin-top:0">📄 Proforma — ${L('تتحول لفاتورة ضريبية لما الفلوس تتحصل', 'convert to a tax invoice when paid')} (${ps.length})</h3><div id="pf-g"></div></div>`);
    grid($('#pf-g'), { rows: ps, footer: true, cols: [{ key: 'pi_no', label: 'PI', f: p => `<b class="ltr">${esc(p.pi_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no)}</span>` }, { key: 'pi_date', label: L('التاريخ', 'Date') },
      { key: 'amount_total', label: L('الإجمالي', 'Total'), num: true, sum: true }, { key: 'x', label: '', f: p => `<span class="link" data-pfp="${p.id}">PDF</span> · <button class="btn green sm" data-pfc="${p.id}">Convert to tax invoice</button>` }] });
    $$('[data-pfp]').forEach(a => a.onclick = () => printProforma(ps.find(p => p.id === Number(a.dataset.pfp))));
    $$('[data-pfc]').forEach(b => b.onclick = async () => { const p = ps.find(x => x.id === Number(b.dataset.pfc)); const { data: r } = await S.sb.from('invoice_requests').select('*').eq('id', p.ir_id).single();
      if (!(await confirmBox(`Convert ${p.pi_no} → ${L('فاتورة ضريبية بنفس البيانات؟', 'tax invoice with the same data?')}`))) return; try { await issueTaxFromRequest(r, p); } catch (e) { fail(e); } }); }; }
IR_ST.proforma = [L('Proforma صدرت', 'Proforma issued'), 'ret'];
// view-only invoice (same layout) + PDF — PM (payment schedule) and sales (collections)
async function invoiceView(moveId) {
  const { data: j, error } = await S.sb.rpc('invoice_view', { p_move: moveId }); const mv = j?.move; if (error || !mv) return toast(L('الفاتورة مش متاحة', 'The invoice is not available'), true);
  if (j.partner && !ACC.partners.some(p => p.id === j.partner.id)) ACC.partners.push(j.partner);
  let html = ''; const op = printDoc; printDoc = async inner => { html = inner; };
  try { await printTaxInvoice(mv); } finally { printDoc = op; }
  const m = modal({ wide: true, title: `🧾 ${mv.name}`, body: `<div class="inv-view">${html}</div>`, foot: `<button class="btn green" id="iv-pdf">⬇ PDF</button>` });
  $('#iv-pdf', m.el).onclick = () => printTaxInvoice(mv);
}
{ const base = paySchedTab; paySchedTab = async function (el, pno) { await base(el, pno);
    // simpler: a list of the project invoices under the schedule
    const iv = ((await S.sb.rpc('project_invoices', { p_project: pno })).data || []);
    if (iv.length) { el.insertAdjacentHTML('beforeend', `<div class="card"><b>🧾 ${L('الفواتير', 'Invoices')}</b> ${iv.map(v => `<span class="link ltr" data-ivw="${v.id}" style="margin-inline-start:10px">${esc(v.name)} — ${money(v.amount_total)}${nz(v.amount_paid) >= nz(v.amount_total) - 0.01 ? ' ✔ Paid' : ''}</span>`).join('')}</div>`);
      $$('[data-ivw]', el).forEach(a => a.onclick = () => invoiceView(Number(a.dataset.ivw))); } }; }
{ const base = pageSalesCollect; pageSalesCollect = async function () { await base();
    const all = await fetchAll(() => S.sb.from('collections').select('*')).catch(() => []);
    $$('#sc-o tbody tr, #sc-d tbody tr').forEach(tr => { const no = tr.querySelector('b.ltr')?.textContent; const c = all.find(x => x.inv_no === no); if (!c?.move_id) return;
      const cell = tr.querySelector('td'); cell.insertAdjacentHTML('beforeend', ` <span class="link" data-ivw="${c.move_id}" title="${L('عرض الفاتورة', 'View invoice')}">👁</span>`); });
    $$('[data-ivw]').forEach(a => a.onclick = e => { e.stopPropagation(); invoiceView(Number(a.dataset.ivw)); });
    // "Payment received" with the bank slip (required)
    $$('[data-cl]').forEach(b => { b.textContent = '💰 Payment received'; b.onclick = () => { const c = all.find(x => x.id === Number(b.dataset.cl));
      const m = modal({ title: `💰 Payment received — ${c.inv_no}`, body: `<div class="form-grid"><div class="field"><label>${L('المبلغ', 'Amount')} *</label><input type="number" step="0.01" id="cl-a" value="${nz(c.amount)}"></div>
          <div class="field"><label>${L('التاريخ', 'Date')} *</label><input type="date" id="cl-d" value="${today()}" max="${today()}"></div><div class="field"><label>${L('طريقة الدفع', 'Method')}</label><select id="cl-m"><option>${L('تحويل بنكي', 'Bank transfer')}</option><option>${L('شيك', 'Cheque')}</option></select></div>
          <div class="field span2"><label>${L('سليب البنك / صورة التحويل', 'Bank slip / transfer image')} *</label><input type="file" id="cl-f" accept="image/*,application/pdf"></div><div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="cl-n"></div></div>
          <p class="muted">${L('بتروح للحسابات (Collections) — أول ما المحاسب يأكد إنها وصلت البنك: رصيد البنك بيتحرك والفاتورة Paid ومدير المشروع بيوصله.', 'Goes to accounts (Collections) — once confirmed in the bank: the bank balance moves, the invoice is Paid and the PM is told.')}</p>`,
        foot: `<button class="btn green" id="cl-ok">${L('إرسال للحسابات', 'Send to accounts')}</button>` });
      $('#cl-ok', m.el).onclick = async () => { const a = Number($('#cl-a', m.el).value), f = $('#cl-f', m.el).files[0]; if (!(a > 0)) return toast(L('اكتب المبلغ', 'Enter the amount'), true); if (!f) return toast(L('ارفع سليب البنك', 'Attach the bank slip'), true);
        try { const slip = (await attachFiles(c.project_no || 'ACC', 'accounts', [f], { kind: 'receipt' }))[0];
          const { error } = await S.sb.from('collections').update({ status: 'claimed', claim_amount: a, claim_date: $('#cl-d', m.el).value, claim_method: $('#cl-m', m.el).value, claim_note: $('#cl-n', m.el).value.trim() || null, claimed_by_name: myName(), reject_note: null, slip_path: slip }).eq('id', c.id); if (error) throw error;
          await notify(['accountant', 'dept:accounts'], `💰 ${c.inv_no} ${c.project_no || ''}: ${L('السيلز بيقول الدفعة وصلت', 'sales report the payment arrived')} ${money(a)} — ${L('أكّد من البنك', 'confirm in the bank')}`, { project_no: c.project_no, kind: 'coll' });
          m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); pageSalesCollect(); } catch (e) { fail(e); } }; }; }); }; }
{ const base = pageAccCollect; pageAccCollect = async function () { await base();
    const all = await fetchAll(() => S.sb.from('collections').select('id,slip_path,inv_no,project_no')).catch(() => []);
    $$('[data-ok]').forEach(b => { const c = all.find(x => x.id === Number(b.dataset.ok)); if (c?.slip_path) b.insertAdjacentHTML('beforebegin', `<span class="link" data-slip="${esc(c.slip_path)}">🧾 ${L('السليب', 'Slip')}</span> `);
      b.textContent = '✔ ' + L('وصلت البنك', 'In the bank');
      b.addEventListener('click', () => setTimeout(async () => { const { data: x } = await S.sb.from('collections').select('status,collected_amount,project_no,inv_no').eq('id', c.id).maybeSingle();
        if (x?.status === 'collected') await notify(['pm'], `✔ ${x.project_no}: ${L('الدفعة اتحصّلت ووصلت البنك', 'payment collected and in the bank')} — ${x.inv_no} ${money(x.collected_amount)}`, { project_no: x.project_no, kind: 'pm' }); }, 2500)); });
    $$('[data-slip]').forEach(a => a.onclick = () => downloadPath(a.dataset.slip)); }; }
// the project "Money" tab: sales record payments from "Payment received" on their invoices (one place)
{ const base = projMoney; projMoney = async function (el, pno) { await base(el, pno); const b = $('#pmo-new', el); if (b && ME().role === 'sales') { b.textContent = '💰 Payment received'; b.onclick = () => go('sales_collect'); } }; }

// ======================================================================
//  U1. Users: link every account to its HR employee; open a salesperson's work to another one (optional end date)
// ======================================================================
{ const base = pageUsers; pageUsers = async function () { await base(); if (!isCEO()) return;
    const [emps, acc] = await Promise.all([fetchAll(() => S.sb.from('employees').select('id,name,emp_no,profile_id,active').order('name')).catch(() => []), fetchAll(() => S.sb.from('sales_access').select('*')).catch(() => [])]);
    const users = await fetchAll(() => S.sb.from('profiles').select('id,full_name,email,role')).catch(() => []);
    const th = $('#page table.grid thead tr'); if (!th) return; th.insertAdjacentHTML('beforeend', `<th>${L('موظف HR', 'HR employee')}</th><th>${L('يشوف شغل', 'Sees work of')}</th>`);
    $$('#page tr[data-id]').forEach(tr => { const id = tr.dataset.id, u = users.find(x => x.id === id) || {}, me = emps.find(e => e.profile_id === id);
      const ga = acc.filter(a => a.grantee === id);
      tr.insertAdjacentHTML('beforeend', `<td><select class="u-emp" style="max-width:220px"><option value="">—</option>${emps.filter(e => e.active !== false && (!e.profile_id || e.profile_id === id)).map(e => `<option value="${e.id}" ${me?.id === e.id ? 'selected' : ''}>${esc(e.name)}${e.emp_no ? ' — ' + esc(e.emp_no) : ''}</option>`).join('')}</select></td>
        <td>${u.role === 'sales' ? `${ga.map(a => `<span class="pill gray">${esc(users.find(x => x.id === a.owner)?.full_name || '?')}${a.until ? ' → ' + esc(a.until) : ''} <span class="x" data-ga="${a.id}">✕</span></span>`).join(' ')} <span class="link u-ga">+ ${L('افتح شغل سيلز', 'Open a salesperson’s work')}</span>` : ''}</td>`);
      $('.u-emp', tr).onchange = async e => { const v = Number(e.target.value) || null;
        if (me) await S.sb.from('employees').update({ profile_id: null }).eq('id', me.id);
        if (v) { const { error } = await S.sb.from('employees').update({ profile_id: id }).eq('id', v); if (error) return fail(error); }
        toast(L('اتربط ✔', 'Linked ✔')); S._pplAll = null; pageUsers(); };
      $$('[data-ga]', tr).forEach(x => x.onclick = async () => { await S.sb.from('sales_access').delete().eq('id', Number(x.dataset.ga)); pageUsers(); });
      $('.u-ga', tr)?.addEventListener('click', () => { const m = modal({ title: `${L('يشوف شغل', 'Sees the work of')} — ${u.full_name || u.email}`, body: `<div class="form-grid"><div class="field span2"><label>${L('السيلز', 'Salesperson')}</label><select id="ga-o">${users.filter(x => x.role === 'sales' && x.id !== id).map(x => `<option value="${x.id}">${esc(x.full_name || x.email)}</option>`).join('')}</select></div>
          <div class="field"><label>${L('لحد (اختياري)', 'Until (optional)')}</label><input type="date" id="ga-u"></div></div><p class="muted">${L('مثلاً واحد نازل أجازة: زميله يشوف أوردراته وكوتيشناته وفواتيره لحد التاريخ ده.', 'e.g. someone on leave: a colleague sees his orders, quotations and invoices until this date.')}</p>`, foot: `<button class="btn green" id="ga-ok">${L('حفظ', 'Save')}</button>` });
        $('#ga-ok', m.el).onclick = async () => { const o = $('#ga-o', m.el).value; if (!o) return; const { error } = await S.sb.from('sales_access').insert({ grantee: id, owner: o, until: $('#ga-u', m.el).value || null, by_name: myName() }); if (error) return fail(error); m.close(); pageUsers(); }; }); }); }; }

// ======================================================================
//  C1. accounts: no "Vendor bills" page (vendor accounts covers it; entries stay automatic), vendors are paid only through
//      the payment sheet; Customers & Vendors = two read-only tabs from Sales / Procurement; Journal entries = every entry
//      (automatic + manual) with its debit / credit lines; the chart of accounts opens the account ledger;
//      manual entries by the chief accountant only, posted at once and marked "Manual"
// ======================================================================
delete PAGES.acc_bills;
{ const base = pageAccDash; pageAccDash = async function () { await base(); $('#ad-bill')?.remove(); }; }
{ const base = pageMoves2; pageMoves2 = async function (types, title) { if (types.includes('entry')) return pageJournal(); await base(types, title); $('[data-nm="out_payment"]')?.remove(); $('[data-nm="in_invoice"]')?.remove(); }; }
pagePartners = async function (tab = 'customer') {
  const [cl, sp] = await Promise.all([fetchAll(() => S.sb.from('clients').select('*').order('name')).catch(() => []), fetchAll(() => S.sb.from('suppliers').select('*').order('name')).catch(() => [])]);
  try { await accLoad(); const have = new Set(ACC.partners.map(p => String(p.name).toLowerCase()));   // keep the ledger partners in step (silent)
    const add = cl.filter(c => !have.has(String(c.name).toLowerCase())).map(c => ({ name: c.name, kind: 'customer', client_id: c.id })).concat(sp.filter(s => !have.has(String(s.name).toLowerCase())).map(s => ({ name: s.name, kind: 'vendor', supplier_id: s.id, vat_no: s.vat_no || null })));
    if (add.length && ['admin', 'accountant'].includes(ME().role)) await S.sb.from('acc_partners').insert(add); } catch (e) { console.warn(e); }
  $('#page').innerHTML = `<div class="page-head"><h1>${L('العملاء والموردين', 'Customers & Vendors')}</h1></div>
    <div class="tabs"><a data-pt="customer" class="${tab === 'customer' ? 'active' : ''}">👤 Customers (${cl.length})</a><a data-pt="vendor" class="${tab === 'vendor' ? 'active' : ''}">🏭 Vendors (${sp.length})</a></div>
    <p class="muted">${L('للاطلاع بس — العملاء بيتضافوا ويتعدلوا من السيلز، والموردين ومقاولين الباطن من المشتريات.', 'View only — customers are added and edited by Sales, vendors and sub-contractors by Procurement.')}</p><div id="pa-g"></div>`;
  $$('[data-pt]').forEach(a => a.onclick = () => pagePartners(a.dataset.pt));
  const v = x => esc(x ?? '');
  grid($('#pa-g'), { rows: tab === 'customer' ? cl : sp, footer: false, cols: [{ key: 'name', label: L('الاسم', 'Name'), f: r => `<b>${v(r.name)}</b>${r.name_ar ? ' — ' + v(r.name_ar) : ''}` }, { key: 'vat_no', label: L('الرقم الضريبي', 'VAT No.') },
    { key: 'cr_no', label: 'C.R' }, { key: 'contact_person', label: L('المسؤول', 'Contact') }, { key: 'phone', label: L('التليفون', 'Phone') }, { key: 'email', label: 'E-mail' }, { key: 'address', label: L('العنوان', 'Address'), f: r => v(r.address || r.city || '') }] });
};
const chiefAcc = () => isAdm() || (ME().role === 'dept_head' && ME().dept === 'accounts');
async function pageJournal() {
  await accLoad();
  const [moves, lines] = await Promise.all([fetchAll(() => S.sb.from('acc_moves').select('id,name,move_type,move_date,ref,project_no,partner_id,state,manual,amount_total,created_by_name').neq('state', 'cancel').order('move_date', { ascending: false }).order('id', { ascending: false })),
    fetchAll(() => S.sb.from('acc_lines').select('move_id,account_id,label,debit,credit,project_no'))]);
  const by = {}; lines.forEach(l => { (by[l.move_id] = by[l.move_id] || []).push(l); });
  const acc = id => ACC.accs.find(a => a.id === id), pn = id => ACC.partners.find(p => p.id === id)?.name || '';
  $('#page').innerHTML = `<div class="page-head"><h1>📒 ${L('قيود اليومية', 'Journal entries')}</h1><div class="grow"></div>${chiefAcc() ? `<button class="btn green" id="je-new">+ ${L('قيد يدوي', 'Manual entry')}</button>` : ''}</div>
    <p class="muted">${L('كل القيود: اللي البرنامج عملها أوتوماتيك (فواتير، تحصيل، صرف، رواتب…) + اليدوي. القيد اليدوي للحالات اللي مالهاش عملية في البرنامج بس (إهلاك، رسوم بنكية، أرصدة افتتاحية، قروض، تصحيح، قفل السنة) — رئيس الحسابات بس.', 'Every entry: automatic (invoices, collections, payments, payroll…) + manual. Manual entries only for what has no operation in the ERP (depreciation, bank charges, opening balances, loans, corrections, year closing) — chief accountant only.')}</p>
    <div class="filters"><div><label>${L('النوع', 'Type')}</label><select id="je-k"><option value="">${L('الكل', 'All')}</option><option value="auto">${L('أوتوماتيك', 'Automatic')}</option><option value="manual">${L('يدوي', 'Manual')}</option></select></div>
      <div><label>${L('الحساب', 'Account')}</label><select id="je-a"><option value=""></option>${ACC.accs.map(a => `<option value="${a.id}">${esc(a.code)} — ${esc(L(a.name_ar || a.name, a.name))}</option>`).join('')}</select></div>
      <div><label>${L('المشروع', 'Project')}</label><select id="je-p">${projOptions('')}</select></div><div><label>${L('من', 'From')}</label><input type="date" id="je-f"></div><div><label>${L('إلى', 'To')}</label><input type="date" id="je-t"></div>
      <div><label>${L('بحث', 'Search')}</label><input type="search" id="je-q"></div></div><div id="je-l"></div>`;
  const isMan = m => m.move_type === 'entry' || m.manual;
  const draw = () => { const k = $('#je-k').value, a = Number($('#je-a').value) || null, p = $('#je-p').value, f = $('#je-f').value, t = $('#je-t').value, q = $('#je-q').value.trim().toLowerCase();
    const rows = moves.filter(m => (!k || (k === 'manual' ? isMan(m) : !isMan(m))) && (!a || (by[m.id] || []).some(l => l.account_id === a)) && (!p || m.project_no === p || (by[m.id] || []).some(l => l.project_no === p))
      && (!f || m.move_date >= f) && (!t || m.move_date <= t) && (!q || [m.name, m.ref, pn(m.partner_id)].some(x => String(x || '').toLowerCase().includes(q)))).slice(0, 400);
    $('#je-l').innerHTML = rows.map(m => { const ls = by[m.id] || [], d = ls.reduce((s, l) => s + nz(l.debit), 0); return `<div class="card je">
      <div class="je-h"><b class="ltr">${esc(m.name || '—')}</b> <span class="num">${esc(m.move_date)}</span> <span class="pill ${isMan(m) ? 'ret' : 'gray'}">${isMan(m) ? '✍ ' + L('يدوي', 'Manual') : '⚙ ' + esc(MT[m.move_type] || m.move_type)}</span> ${esc(m.ref || '')} ${m.partner_id ? '— ' + esc(pn(m.partner_id)) : ''} ${m.project_no ? `<span class="ltr muted">${esc(m.project_no)}</span>` : ''}<span class="grow"></span><span class="link" data-mv="${m.id}">${L('فتح', 'Open')}</span></div>
      <table class="lines"><thead><tr><th>${L('الحساب', 'Account')}</th><th>${L('البيان', 'Label')}</th><th>${L('مدين', 'Debit')}</th><th>${L('دائن', 'Credit')}</th></tr></thead><tbody>
      ${ls.map(l => `<tr><td><span class="link" data-led="${l.account_id}">${esc(acc(l.account_id)?.code || '')} ${esc(L(acc(l.account_id)?.name_ar || acc(l.account_id)?.name || '', acc(l.account_id)?.name || ''))}</span></td><td>${esc(l.label || '')}</td><td class="num">${nz(l.debit) ? money(l.debit) : ''}</td><td class="num">${nz(l.credit) ? money(l.credit) : ''}</td></tr>`).join('')}
      <tr class="tot"><td colspan="2"></td><td class="num">${money(d)}</td><td class="num">${money(ls.reduce((s, l) => s + nz(l.credit), 0))}</td></tr></tbody></table></div>`; }).join('') || `<div class="empty">—</div>`;
    $$('[data-mv]').forEach(x => x.onclick = () => editMove(moves.find(m => m.id === Number(x.dataset.mv))));
    $$('[data-led]').forEach(x => x.onclick = () => accLedger(Number(x.dataset.led))); };
  ['je-k', 'je-a', 'je-p', 'je-f', 'je-t'].forEach(i => $('#' + i).onchange = draw); $('#je-q').oninput = draw; draw();
  $('#je-new')?.addEventListener('click', () => editMove(null, 'entry'));
}
async function accLedger(accId) {
  await accLoad(); const a = ACC.accs.find(x => x.id === accId); if (!a) return;
  const [ls, mv] = await Promise.all([fetchAll(() => S.sb.from('acc_lines').select('*').eq('account_id', accId).order('line_date').order('id')), fetchAll(() => S.sb.from('acc_moves').select('id,name,ref,move_type'))]);
  const M = Object.fromEntries(mv.map(m => [m.id, m])); let run = 0;
  const rows = ls.map(l => { run += nz(l.debit) - nz(l.credit); return { ...l, run, mv: M[l.move_id] }; });
  $('#page').innerHTML = `<div class="page-head"><span class="link" id="lg-b">→ ${L('دليل الحسابات', 'Chart of accounts')}</span><h1 class="ltr">${esc(a.code)}</h1><h1>— ${esc(L(a.name_ar || a.name, a.name))}</h1><div class="grow"></div><b>${L('الرصيد', 'Balance')}: <span class="num">${money(run)}</span></b></div><div id="lg-g"></div>`;
  $('#lg-b').onclick = () => go('acc_coa');
  grid($('#lg-g'), { rows: rows.slice().reverse(), footer: true, onRow: r => r.mv && editMove(r.mv), cols: [{ key: 'line_date', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(r.line_date || '')}</span>` }, { key: 'mv', label: L('القيد', 'Entry'), f: r => `<b class="ltr">${esc(r.mv?.name || '')}</b>` },
    { key: 'label', label: L('البيان', 'Label'), f: r => esc(r.label || r.mv?.ref || '') }, { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'debit', label: L('مدين', 'Debit'), num: true, sum: true }, { key: 'credit', label: L('دائن', 'Credit'), num: true, sum: true },
    { key: 'run', label: L('الرصيد', 'Balance'), num: true, f: r => `<span class="num">${money(r.run)}</span>` }] });
}
{ const base = pageCoA; pageCoA = async function () { await base(); const rows = ACC.accs; $$('#ca-g tbody tr').forEach((tr, i) => { tr.onclick = null; }); const g = $('#ca-g');
    g.addEventListener('click', e => { const tr = e.target.closest('tbody tr'); if (!tr) return; e.stopImmediatePropagation(); const code = tr.querySelector('b.ltr')?.textContent; const a = rows.find(x => x.code === code); if (a) accLedger(a.id); }, true);
    $('#page .page-head')?.insertAdjacentHTML('beforeend', `<span class="muted" style="font-size:12px">${L('دوس على أي حساب يفتح كشف الحساب', 'Click an account to open its ledger')}</span>`); }; }
// manual entries: chief accountant only, posted right away (no CEO approval), marked "manual"
{ const base = editMove; editMove = async function (mv, type) { const t = mv?.move_type || type;
    if (t === 'entry' && !mv && !chiefAcc()) return toast(L('القيد اليدوي لرئيس الحسابات بس', 'Manual entries are for the chief accountant only'), true);
    return base(mv, type); }; }

// ======================================================================
//  T1. piece tables (fabrication / QC / installation / transport): a filter on every column, "Select all (filtered)", counter
//      text: "BR" contains, "BR*" starts with · numbers: "6000-12000", ">6000", "<3000"
// ======================================================================
function colFilter(tb) {
  if (tb.dataset.flt) return; const body = tb.tBodies[0]; if (!body || !body.querySelector('input[data-id]')) return; tb.dataset.flt = '1';
  const ths = [...tb.tHead.rows[0].cells]; const host = tb.closest('.tbl-wrap') || tb;
  const fr = document.createElement('tr'); fr.className = 'flt-row';
  fr.innerHTML = ths.map((th, i) => i === 0 ? `<th><button type="button" class="btn ghost sm flt-x" title="${L('مسح الفلاتر', 'Clear filters')}">✕</button></th>` : `<th><input class="flt" data-c="${i}" placeholder="${/mark|partpos|البند|البولت/i.test(th.textContent) ? 'BR* / BR' : /length|الطول|weight|الوزن|kg|qty|العدد/i.test(th.textContent) ? '6000-12000' : '…'}"></th>`).join('');
  tb.tHead.appendChild(fr);
  const bar = document.createElement('div'); bar.className = 'flt-bar'; bar.innerHTML = `<button type="button" class="btn ghost sm flt-all">☑ Select all (filtered)</button> <span class="muted flt-n"></span>`;
  host.parentNode.insertBefore(bar, host);
  const scope = tb.closest('.card, #fw-b, #page') || document;
  const q = scope.querySelector('#fw-q');
  const test = (txt, f) => { f = f.trim(); if (!f) return true; const n = Number(String(txt).replace(/[^\d.\-]/g, '')), raw = String(txt).trim().toLowerCase();
    let m; if ((m = f.match(/^(-?[\d.]+)\s*-\s*(-?[\d.]+)$/))) return n >= Number(m[1]) && n <= Number(m[2]);
    if ((m = f.match(/^([<>]=?)\s*(-?[\d.]+)$/))) return m[1] === '>' ? n > Number(m[2]) : m[1] === '<' ? n < Number(m[2]) : m[1] === '>=' ? n >= Number(m[2]) : n <= Number(m[2]);
    f = f.toLowerCase(); return f.endsWith('*') ? raw.startsWith(f.slice(0, -1)) : raw.includes(f); };
  const rows = () => [...body.rows].filter(r => r.querySelector('td'));
  const apply = () => { const F = $$('.flt', fr).map(i => [Number(i.dataset.c), i.value]); const qv = (q?.value || '').trim().toLowerCase();
    rows().forEach(r => { const ok = F.every(([c, v]) => test(r.cells[c]?.textContent || '', v)) && (!qv || (r.dataset.m || r.textContent.toLowerCase()).includes(qv)); r.style.display = ok ? '' : 'none'; if (!ok) { const cb = r.querySelector('input[data-id]'); if (cb) cb.checked = false; } }); count(); };
  const count = () => { const vis = rows().filter(r => r.style.display !== 'none'), sel = body.querySelectorAll('input[data-id]:checked').length; $('.flt-n', bar).textContent = `${L('محدد', 'Selected')} ${sel} ${L('من', 'of')} ${vis.length} ${L('ظاهر', 'shown')} (${rows().length})`; };
  $$('.flt', fr).forEach(i => i.oninput = apply); if (q) q.oninput = apply;
  $('.flt-x', fr).onclick = () => { $$('.flt', fr).forEach(i => { i.value = ''; }); if (q) q.value = ''; apply(); };
  $('.flt-all', bar).onclick = () => { const vis = rows().filter(r => r.style.display !== 'none'); const all = vis.every(r => r.querySelector('input[data-id]')?.checked); vis.forEach(r => { const cb = r.querySelector('input[data-id]'); if (cb) cb.checked = !all; }); count(); };
  body.addEventListener('change', count); count();
}
new MutationObserver(() => { $$('#page table.grid, #page table.lines, .modal table.grid').forEach(t => { if (!t.dataset.flt && t.tHead && t.tBodies[0]?.querySelector('input[data-id]')) colFilter(t); }); }).observe(document.body, { childList: true, subtree: true });

// ======================================================================
//  Q1. QA/QC: a check after every fabrication stage — Cutting, Fabrication (fit-up), Welding, Sand blasting, Painting, Before shipping.
//      OK / Reject (reason) with the engineer's name + time; each QC engineer logs in himself; the next stage waits for QC OK;
//      a rejected piece goes back to production marked "rejected by QC"
// ======================================================================
const QC_ST = [['cut', 'Check cutting', 'فحص القص'], ['st_fab', 'Check fabrication', 'فحص التجميع'], ['st_weld', 'Check welding', 'فحص اللحام'], ['st_blast', 'Check blasting', 'فحص الساند بلاست'], ['st_paint', 'Check painting', 'فحص الدهان'], ['ship', 'Check before shipping', 'فحص قبل الشحن']];
const canQC = () => isAdm() || ME().role === 'qa' || ME().dept === 'qa';
const qcOf = (i, k) => (i.qc || {})[k] || null;
function qcCell(i, k) { const q = qcOf(i, k); if (!q) return i[k] === 'yes' ? `<div class="qc-p">QC …</div>` : '';
  return q.st === 'ok' ? `<div class="qc-ok" title="${esc(q.by + ' ' + dtShort(q.at))}">QC ✔ ${esc(shortName(q.by))}</div>` : `<div class="qc-rej" title="${esc(q.note || '')}">✖ ${L('مرفوضة من QC', 'Rejected by QC')}: ${esc(q.note || '')}</div>`; }
// fabrication: a stage cannot be done before the QC OK of the stage before it; ready for shipping needs the last stage checked
const QC_PREV = { st_weld: 'st_fab', st_blast: 'st_weld', st_paint: 'st_blast' };
function qcBlocked(i, k) { let p = QC_PREV[k]; while (p && i[p] === 'na') p = QC_PREV[p]; if (!p) return null; if (i[p] !== 'yes') return null; const q = qcOf(i, p); return q?.st === 'ok' ? null : p; }
{ const base = setStage; setStage = async function (o) {
    if (o.dept === 'fabrication' && o.val === 'yes' && QC_PREV[o.stage]) { const bad = o.items.filter(i => qcBlocked(i, o.stage));
      if (bad.length) { toast(`${bad.length} ${L('قطعة مستنية QC OK على المرحلة اللي قبلها', 'pieces are waiting for QC OK on the previous stage')}: ${bad.slice(0, 5).map(i => i.mark + '-' + (i.piece_no || 1)).join('، ')}`, true); return false; } }
    const r = await base(o);
    if (r && o.dept === 'fabrication' && o.val === 'yes') await notify(['qa', 'dept:qa'], `🔍 ${o.pno}: ${o.items.length} ${L('قطعة خلصت', 'pieces finished')} ${STAGE_LBL(o.stage === 'cut' ? 'cut' : o.stage)} — ${L('مستنية QC', 'waiting for QC')}`, { project_no: o.pno, kind: 'qa' });
    return r; }; }
// "Ready for shipping" only with QC OK on the last done stage
{ const base = fabProject; fabProject = async function (pno, el, kind = 'assembly') { await base(pno, el, kind); const b = $('#fw-ship', el); if (!b) return;
    const items = await fetchAll(() => S.sb.from('fab_items').select('id,mark,piece_no,qc,st_fab,st_weld,st_blast,st_paint').eq('project_no', pno).eq('kind', 'assembly')).catch(() => []);
    b.addEventListener('click', e => { const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id));
      const bad = items.filter(i => ids.includes(i.id)).filter(i => { const last = ['st_paint', 'st_blast', 'st_weld', 'st_fab'].find(k => i[k] === 'yes'); return last && qcOf(i, last)?.st !== 'ok'; });
      if (bad.length) { e.stopImmediatePropagation(); toast(`${bad.length} ${L('قطعة مستنية QC OK على آخر مرحلة', 'pieces wait for QC OK on their last stage')}: ${bad.slice(0, 5).map(i => i.mark + '-' + (i.piece_no || 1)).join('، ')}`, true); } }, true); }; }
async function pageQC() {
  $('#page').innerHTML = `<div class="page-head"><h1>🔍 QC — ${L('فحص مراحل التصنيع', 'Fabrication stage checks')}</h1></div><div id="qc"></div>`;
  await pickProject($('#qc'), async () => { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no').eq('approved', true).eq('kind', 'assembly')); return [...new Set(its.map(i => i.project_no))].map(c => ({ code: c, name: pname(c) })); }, qcProject, S._qcPick);
}
async function qcProject(pno, el, kind = 'assembly') {
  S._qcPick = pno;
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true).eq('kind', kind === 'part' ? 'part' : 'assembly').order('mark').order('piece_no'));
  const ST = kind === 'part' ? QC_ST.slice(0, 1) : QC_ST.slice(1), done = (i, k) => k === 'cut' ? !!i.cut : k === 'ship' ? !!i.ready_ship : i[k] === 'yes';
  const wait = items.filter(i => ST.some(([k]) => done(i, k) && !qcOf(i, k))).length, rej = items.filter(i => ST.some(([k]) => qcOf(i, k)?.st === 'rej')).length;
  el.innerHTML = `<div class="card"><b>${pno} — ${esc(pname(pno))}</b> <span class="pill ret">${L('مستني فحص', 'Waiting for QC')}: ${wait}</span> <span class="pill out">${L('مرفوض', 'Rejected')}: ${rej}</span></div>
    <div class="tabs"><a data-qk="assembly" class="${kind !== 'part' ? 'active' : ''}">${L('الأسمبلي', 'Assemblies')}</a><a data-qk="part" class="${kind === 'part' ? 'active' : ''}">${L('البارت — القص', 'Parts — cutting')}</a></div>
    ${canQC() ? `<div class="bulk"><select id="qc-s">${ST.map(([k, en, ar]) => `<option value="${k}">${L(ar, en)}</option>`).join('')}</select><button class="btn green sm" data-qv="ok">✔ QC OK</button><button class="btn red sm" data-qv="rej">✖ Reject</button>
      <label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث بالمارك', 'Search mark')}"></div>` : ''}
    <div class="tbl-wrap"><table class="grid qc-t"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th>${ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}</tr></thead><tbody>
    ${items.map(i => `<tr data-iid="${i.id}" data-m="${esc(String(i.mark).toLowerCase())}"><td>${canQC() ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>${kind === 'part' ? '' : '-' + (i.piece_no || 1)}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td>
      ${ST.map(([k]) => { const q = qcOf(i, k); return `<td>${done(i, k) ? `<span class="pill gray">${L('اتعمل', 'Done')}</span>` : i[k] === 'na' ? '<span class="muted">N/A</span>' : '<span class="muted">—</span>'} ${q ? (q.st === 'ok' ? `<div class="qc-ok">✔ ${esc(shortName(q.by))} <span class="muted">${esc(dtShort(q.at))}</span></div>` : `<div class="qc-rej">✖ ${esc(q.note || '')} — ${esc(shortName(q.by))} <span class="muted">${esc(dtShort(q.at))}</span></div>`) : done(i, k) ? '<div class="qc-p">QC …</div>' : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
  $$('[data-qk]', el).forEach(a => a.onclick = () => qcProject(pno, el, a.dataset.qk));
  if (!canQC()) return;
  const all = $('#fw-all', el); all.onchange = () => $$('tbody tr', el).filter(tr => tr.style.display !== 'none').forEach(tr => { const c = $('input[data-id]', tr); if (c) c.checked = all.checked; });
  $$('[data-qv]', el).forEach(b => b.onclick = async () => { const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد قطع', 'Select pieces'), true);
    const k = $('#qc-s', el).value, sel = items.filter(i => ids.includes(i.id)), notDone = sel.filter(i => !done(i, k));
    if (notDone.length) return toast(`${notDone.length} ${L('قطعة المرحلة دي لسه ماتعملتش في الإنتاج', 'pieces have not done this stage in production yet')}`, true);
    // the check form: note (required on reject) + photos of the problem; date and time are set automatically
    const form = await qcCheckForm(b.dataset.qv, sel, k); if (!form) return; const note = form.note || null;
    const rec = { st: b.dataset.qv, by: myName(), at: new Date().toISOString(), note };
    let photos = []; try { for (const f of form.files) photos.push(await putFile(pno, 'qa', `QC_${k}_${today()}_${f.name}`, f)); } catch (e) { return fail(e); }
    if (photos.length) rec.photos = photos.length;
    try { for (const i of sel) { const qc = { ...(i.qc || {}), [k]: rec }; const patch = { qc, updated_at: new Date().toISOString() };
        if (rec.st === 'rej') { if (k === 'cut') Object.assign(patch, { cut: false, cut_at: null }); else if (k === 'ship') Object.assign(patch, { ready_ship: false, ready_at: null, location: 'factory' }); else Object.assign(patch, { [k]: 'no', [k + '_at']: null }); }
        const { error } = await S.sb.from('fab_items').update(patch).eq('id', i.id); if (error) throw error; }
      // the permanent record of every check (the item keeps only the latest one)
      const hist = sel.map(i => ({ item_id: i.id, project_no: pno, mark: i.mark, piece_no: i.piece_no || null, kind: i.kind || kind, stage: k, result: rec.st, note, photos, checked_by: S.user.id, checked_by_name: myName(), checked_at: rec.at }));
      for (let x = 0; x < hist.length; x += 300) { const { error } = await S.sb.from('qc_checks').insert(hist.slice(x, x + 300)); if (error) throw error; }
      const lbl = L(QC_ST.find(x => x[0] === k)[2], QC_ST.find(x => x[0] === k)[1]);
      await logEvent({ pcode: pno }, 'note', `QC ${lbl}: ${rec.st === 'ok' ? 'OK' : 'Reject — ' + note} — ${sel.length} ${L('قطعة', 'pcs')} (${myName()})`);
      if (rec.st === 'rej') await notify(['fabrication', 'dept:fabrication'], `✖ QC ${pno}: ${sel.length} ${L('قطعة مرفوضة', 'pieces rejected')} (${lbl}) — ${note} — ${L('اعمل الشغل تاني', 'rework them')}`, { project_no: pno, kind: 'fab' });
      toast('✔'); qcProject(pno, el, kind); } catch (e) { fail(e); } });
}
PAGES.qc_work = { t: 'فحص مراحل التصنيع QC', ico: '🔍', r: () => pageQC(), g: 'qa' };
Object.assign(EN, { 'فحص مراحل التصنيع QC': 'QC stage checks' });
{ const base = inboxCounts; inboxCounts = async function () { const out = await base();
    try { if (canQC() && ME().role !== 'admin') { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no,qc,cut,st_fab,st_weld,st_blast,st_paint,ready_ship,kind').eq('approved', true).in('kind', ['assembly', 'part'])).catch(() => []);
        const P = {}; its.forEach(i => { const ks = i.kind === 'part' ? [['cut', !!i.cut]] : [['st_fab', i.st_fab === 'yes'], ['st_weld', i.st_weld === 'yes'], ['st_blast', i.st_blast === 'yes'], ['st_paint', i.st_paint === 'yes'], ['ship', !!i.ready_ship]];
          if (ks.some(([k, d]) => d && !qcOf(i, k))) P[i.project_no] = (P[i.project_no] || 0) + 1; });
        Object.entries(P).forEach(([p, n]) => out.items.push(['qa', p, `🔍 ${n} ${L('قطعة مستنية فحص QC', 'pieces waiting for QC')}`, 'qc', p])); out.qa = out.items.filter(i => i[0] === 'qa').length; } } catch (e) { console.warn(e); }
    return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'qc') { S._qcPick = it[4]; return go('qc_work'); } return ob(it); }; }

// ======================================================================
//  N1. installation order: site hours belong to the installation manager (not the PM); the PM pastes the Google Maps link
//      of the site (coordinates taken from it) + "open on the map"
// ======================================================================
function mapsLL(url) { const s = String(url || ''); let m = s.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || s.match(/^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null; }
const mapsUrl = p => p?.site_map || (p?.site_lat != null ? `https://www.google.com/maps?q=${p.site_lat},${p.site_lng}` : '');
{ const base = issueOrder; issueOrder = function (p, stage) { const r = base(p, stage); if (stage !== 'installation') return r;
    try { const box = lastModal().bg; if (!box) return r;
      ['#io-sf', '#io-st', '#io-sg', '#io-so'].forEach(s => { const f = $(s, box)?.closest('.field'); if (f) f.style.display = 'none'; });
      $$('.field', box).forEach(f => { if (/مواعيد الموقع|Site hours|الوردية 9|9 working hours/i.test(f.textContent) && !f.querySelector('#io-ll')) f.style.display = 'none'; });
      const ll = $('#io-ll', box); if (ll) { ll.closest('.field').style.display = 'none';
        ll.closest('.field').insertAdjacentHTML('afterend', `<div class="field span2"><label>📍 ${L('لينك الموقع على Google Maps', 'Site location — Google Maps link')}</label><div style="display:flex;gap:6px"><input id="io-map" class="ltr" style="flex:1" placeholder="https://maps.app.goo.gl/… / https://www.google.com/maps/@26.43,50.10" value="${esc(p.site_map || '')}"><button type="button" class="btn ghost sm" id="io-mo">🗺 ${L('افتح', 'Open')}</button></div><div class="muted" id="io-mll" style="font-size:12px"></div></div>`);
        const upd = () => { const g = mapsLL($('#io-map', box).value); ll.value = g ? `${g.lat}, ${g.lng}` : ''; $('#io-mll', box).textContent = g ? `✔ ${g.lat}, ${g.lng}` : ($('#io-map', box).value ? L('اللينك المختصر بيتحفظ زي ما هو — الإحداثيات بتتسجل من أول حضور في الموقع', 'Short link kept as is — coordinates come from the first site attendance') : ''); };
        $('#io-map', box).oninput = upd; upd(); $('#io-mo', box).onclick = () => { const v = $('#io-map', box).value.trim(); if (v) window.open(v, '_blank'); };
        $('#io-ok', box)?.addEventListener('click', async () => { const v = $('#io-map', box).value.trim(); if (v) await S.sb.from('projects').update({ site_map: v }).eq('project_no', p.project_no); }, true); }
    } catch (e) { console.warn(e); }
    return r; }; }

// ======================================================================
//  N2. site team: engineer / supervisor lists = people with an app account only (+ search); the screen locks after saving,
//      "Modify" for the installation manager; the site hours are set here by the installation manager
// ======================================================================
{ const base = teamEditor; teamEditor = async function (pno, el, unlocked) { await base(pno, el);
    const team = await teamOf(pno), saved = team.some(t => t.role !== 'worker'), ed = instMgr();
    ['#tm-e', '#tm-s'].forEach(s => { const sel = $(s, el); if (!sel) return; $$('option', sel).forEach(o => { if (o.disabled && !o.selected) o.remove(); });
      const q = document.createElement('input'); q.type = 'search'; q.placeholder = L('بحث بالاسم', 'Search name'); q.className = 'tm-sq'; sel.parentNode.insertBefore(q, sel);
      const all = [...sel.options].map(o => o.cloneNode(true)); q.oninput = () => { const v = q.value.trim().toLowerCase(), cur = sel.value; sel.innerHTML = ''; all.filter(o => o.value === 'none' || o.value === cur || o.textContent.toLowerCase().includes(v)).forEach(o => sel.appendChild(o.cloneNode(true))); sel.value = cur; }; });
    $$('#tm-e option, #tm-s option', el).length;
    const card = $('.card', el);
    const { data: P } = await S.sb.from('projects').select('site_hours,site_map,site_lat,site_lng').eq('project_no', pno).maybeSingle(); const sh = { ...SH_DEF, ...(P?.site_hours || {}) };
    card.insertAdjacentHTML('beforeend', `<h3 class="sec">⏰ ${L('مواعيد الموقع', 'Site hours')}${mapsUrl(P) ? ` <a class="link" href="${esc(mapsUrl(P))}" target="_blank">🗺 ${L('الموقع على الخريطة', 'Site on the map')}</a>` : ''}</h3>
      <div class="form-grid"><div class="field"><label>${L('الشغل من', 'Work from')}</label><input type="time" id="th-f" value="${esc(sh.from)}"></div><div class="field"><label>${L('لحد', 'Until')}</label><input type="time" id="th-t" value="${esc(sh.to)}"></div>
        <div class="field"><label>${L('السماحية لحد', 'Grace until')}</label><input type="time" id="th-g" value="${esc(sh.grace)}"></div><div class="field"><label>${L('الأوفر تايم من', 'Overtime from')}</label><input type="time" id="th-o" value="${esc(sh.ot_from)}"></div></div>`);
    const okB = $('#tm-ok', el);
    if (okB) okB.addEventListener('click', async () => { await S.sb.from('projects').update({ site_hours: { from: $('#th-f', el).value || SH_DEF.from, to: $('#th-t', el).value || SH_DEF.to, grace: $('#th-g', el).value || SH_DEF.grace, ot_from: $('#th-o', el).value || SH_DEF.ot_from } }).eq('project_no', pno); }, true);
    if (saved && !unlocked) { $$('input, select', card).forEach(x => { x.disabled = true; }); okB?.closest('div')?.insertAdjacentHTML('beforebegin', `<div class="msg ok">🔒 ${L('الفريق متسجل — للعرض بس', 'Team saved — view only')}</div>`);
      if (okB) { okB.style.display = 'none'; if (ed) { okB.insertAdjacentHTML('afterend', `<button class="btn ghost" id="tm-mod">✎ Modify</button>`); $('#tm-mod', el).onclick = () => teamEditor(pno, el, true); } } }
  }; }

// ======================================================================
//  X1. transport: bolts out of the assemblies table → "Bolts to ship" with their supply status (only bolts received at the factory ship);
//      the request carries the site Location (Google Maps link from the installation order, editable, QR on the DN);
//      "Load by length" rows open to the pieces (and a Bolts row) — the store ticks them while checking;
//      fleet picks vehicles + drivers only (company vehicle: papers come from HR / the vehicle file);
//      then the store loads each vehicle itself and issues its delivery note
// ======================================================================
Object.assign(TR_ST, { loading: [L('عند المخزن — التحميل على العربيات', 'With the store — loading the vehicles'), 'ret'] });
async function boltSupply(pno, bolts) {   // per bolt line: not requested / PR / PO / received at the factory (qty)
  const [prl, mv] = await Promise.all([fetchAll(() => S.sb.from('pr_lines').select('id,code,pr_no,pr_id,ordered').eq('project_no', pno).eq('category', 'fasteners')).catch(() => []),
    fetchAll(() => S.sb.from('movements').select('code,qty_in').eq('project_no', pno).gt('qty_in', 0)).catch(() => [])]);
  const pol = prl.length ? await fetchAll(() => S.sb.from('po_lines').select('pr_line_id,po_id,purchase_orders!inner(po_no,status)').in('pr_line_id', prl.map(l => l.id))).catch(() => []) : [];
  return bolts.map(b => { const f = boltToFast(`${b.mark} ${b.description || ''}`.trim(), nz(b.qty)), code = fastCode(f);
    const pl = prl.filter(l => l.code && l.code === code), rec = mv.filter(x => x.code && x.code === code).reduce((a, x) => a + nz(x.qty_in), 0), po = pol.find(x => pl.some(l => l.id === x.pr_line_id));
    const st = rec > 0 ? ['rec', `✔ ${L('اتوردت المصنع', 'At the factory')} ${fmt(rec)}`, 'in'] : po ? ['po', `PO ${po.purchase_orders?.po_no || ''}`, 'ret'] : pl.length ? ['pr', `PR ${pl[0].pr_no}`, 'ret'] : ['none', L('لسه مااتطلبتش', 'Not requested yet'), 'out'];
    return { ...b, code, rec, st }; });
}
transportTab = async function (el, pno) {
  const [items, trs, { data: P }] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).in('kind', ['assembly', 'bolt']).eq('approved', true).order('mark').order('piece_no')).catch(() => []),
    fetchAll(() => S.sb.from('transport_requests').select('*').eq('project_no', pno).order('id', { ascending: false })).catch(() => []), S.sb.from('projects').select('site_map,site_lat,site_lng').eq('project_no', pno).maybeSingle()]);
  const busy = new Set(trs.filter(t => !['cancelled', 'delivered'].includes(t.status)).flatMap(t => t.item_ids || []));
  const asm = items.filter(i => i.kind === 'assembly'), bolts0 = items.filter(i => i.kind === 'bolt'), bolts = await boltSupply(pno, bolts0);
  const st = i => i.location === 'site' ? ['🏗 ' + L('في الموقع', 'On site'), 'in'] : i.location === 'transit' ? ['🚚 ' + L('في الطريق', 'In transit'), 'ret'] : i.ready_ship ? [busy.has(i.id) ? L('في طلب نقل', 'In a transport request') : L('جاهز للشحن', 'Ready for shipping'), busy.has(i.id) ? 'ret' : 'in'] : [L('في التصنيع', 'In fabrication'), 'gray'];
  const pm = can.pm(), ready = asm.filter(i => i.ready_ship && !['site', 'transit'].includes(i.location) && !busy.has(i.id)), bReady = bolts.filter(b => b.st[0] === 'rec' && !['site', 'transit'].includes(b.location) && !busy.has(b.id));
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">🚚 ${L('طلبات النقل', 'Transport requests')}</h3><div id="tt-g"></div></div>
    <div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>${L('حالة الأسمبليات', 'Assemblies status')}</b><span class="muted">${asm.length} ${L('قطعة', 'pcs')} — ${ready.length} ${L('جاهزة للشحن', 'ready for shipping')}</span><div class="grow"></div>
      ${pm && (ready.length || bReady.length) ? `<button class="btn green sm" id="tt-req">🚚 ${L('طلب نقل للمحدد', 'Request transport for the selected')}</button>` : ''}</div>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th>${FAB_ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}<th>${L('الحالة', 'Status')}</th></tr></thead><tbody>
    ${asm.map(i => { const s = st(i); return `<tr data-m="${esc(String(i.mark).toLowerCase())}"><td>${pm && ready.includes(i) ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td>${FAB_ST.map(([k]) => `<td>${ynh(i[k])}</td>`).join('')}<td><span class="pill ${s[1]}">${esc(s[0])}</span></td></tr>`; }).join('')}</tbody></table></div></div>
    <div class="card"><b>🔩 Bolts to ship</b> <span class="muted">${L('البولتس مالهاش مراحل تصنيع — بتتشحن مع نفس طلب النقل. اللي اتوردت المصنع بس هي اللي تتحدد.', 'Bolts have no fabrication stages — they ship with the same request. Only bolts received at the factory can be selected.')}</span>
      <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>${L('الصنف', 'Item')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('التوريد', 'Supply')}</th><th>${L('الشحن', 'Shipping')}</th></tr></thead><tbody>
      ${bolts.map(b => `<tr><td>${pm && bReady.includes(b) ? `<input type="checkbox" data-bid="${b.id}">` : ''}</td><td class="ltr">${esc(b.mark)}</td><td class="num">${fmt(b.qty)}</td><td><span class="pill ${b.st[2]}">${esc(b.st[1])}</span></td><td>${b.location === 'site' ? '🏗 ' + L('في الموقع', 'On site') : b.location === 'transit' ? '🚚 ' + L('في الطريق', 'In transit') : busy.has(b.id) ? L('في طلب نقل', 'In a request') : '—'}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">${L('مفيش بولت ليست', 'No bolt list')}</td></tr>`}</tbody></table></div></div>`;
  grid($('#tt-g', el), { rows: trs, footer: false, onRow: t => openTrip(t.id, () => transportTab(el, pno)), cols: trCols() });
  const rq = $('#tt-req', el); if (rq) rq.onclick = () => { const ids = $$('[data-id]:checked', el).map(x => Number(x.dataset.id)), bids = $$('[data-bid]:checked', el).map(x => Number(x.dataset.bid));
    if (!ids.length && !bids.length) return toast(L('حدد القطع', 'Select pieces'), true); const sel = asm.filter(i => ids.includes(i.id)), w = sel.reduce((a, i) => a + nz(i.weight_kg), 0);
    const m = modal({ title: `🚚 ${L('طلب نقل', 'Transport request')} — ${pno}`, body: `<p>${sel.length} ${L('قطعة', 'pcs')}${bids.length ? ` + ${bids.length} ${L('بند بولتس', 'bolt lines')}` : ''} — <b class="num">${fmt(w / 1000, 3)} t</b></p><div class="form-grid"><div class="field span2"><label>${L('الوجهة', 'Destination')}</label><input id="tq-d" value="${esc(pname(pno) + ' — SITE')}"></div>
        <div class="field span2"><label>📍 Location (Google Maps)</label><div style="display:flex;gap:6px"><input id="tq-l" class="ltr" style="flex:1" value="${esc(mapsUrl(P))}" placeholder="https://maps.app.goo.gl/…"><button type="button" class="btn ghost sm" id="tq-lo">🗺 ${L('افتح على الخريطة', 'Open on the map')}</button></div></div>
        <div class="field"><label>${L('مطلوب يوصل', 'Needed on')}</label><input type="date" id="tq-n" value="${today()}"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="tq-x"></div></div>`, foot: `<button class="btn green" id="tq-ok">📤 ${L('إرسال للإنتاج', 'Send to production')}</button>` });
    $('#tq-lo', m.el).onclick = () => { const v = $('#tq-l', m.el).value.trim(); if (v) window.open(v, '_blank'); };
    $('#tq-ok', m.el).onclick = async () => { try { const { count } = await S.sb.from('transport_requests').select('id', { count: 'exact', head: true });
        const { data: t, error } = await S.sb.from('transport_requests').insert({ tr_no: `TR-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(4, '0')}`, project_no: pno, item_ids: ids.concat(bids), items_text: [...new Set(sel.map(i => i.mark))].join(', ').slice(0, 900), weight_kg: Math.round(w * 10) / 10,
          destination: $('#tq-d', m.el).value.trim() || null, location_url: $('#tq-l', m.el).value.trim() || null, needed_date: $('#tq-n', m.el).value || null, notes: $('#tq-x', m.el).value.trim() || null, status: 'requested', requested_by_name: myName() }).select().single(); if (error) throw error;
        if (bids.length) await S.sb.from('fab_items').update({ ready_ship: true, location: 'store' }).in('id', bids);
        await logEvent({ pcode: pno }, 'trip:requested', `${t.tr_no} — ${sel.length} pcs${bids.length ? ' + ' + bids.length + ' bolts' : ''}`);
        await notify(['fabrication', 'dept:fabrication'], `🚚 ${t.tr_no} ${pno}: ${L('مدير المشروع طالب شحن', 'the PM requests shipping')} ${sel.length} ${L('قطعة', 'pcs')} — ${L('مطلوب موافقة الإنتاج', 'production approval needed')}`, { project_no: pno, kind: 'fab_ship', ref: t.id });
        m.close(); toast(`✔ ${t.tr_no}`); refreshInbox(); transportTab(el, pno); } catch (e) { fail(e); } }; };
};
// Load by length: each band (and Bolts) opens to its pieces; the store ticks them while checking (saved on the request)
function lenTable(items, t, canTick) { const s = lenSummary(items.filter(i => i.kind !== 'bolt')), b = items.filter(i => i.kind === 'bolt'), C = new Set((t.checked || []).map(Number));
  const rowsOf = (its, kind) => `<table class="lines"><thead><tr><th>✓</th><th>Mark</th><th>${kind === 'bolt' ? L('الصنف', 'Item') : 'Profile'}</th>${kind === 'bolt' ? `<th>${L('الكمية', 'Qty')}</th>` : '<th>Length</th><th>Weight kg</th>'}</tr></thead><tbody>
    ${its.map(i => `<tr><td><input type="checkbox" data-ck="${i.id}" ${C.has(i.id) ? 'checked' : ''} ${canTick ? '' : 'disabled'}></td><td class="ltr"><b>${esc(i.mark)}</b>${kind === 'bolt' ? '' : '-' + (i.piece_no || 1)}</td><td class="ltr">${esc(kind === 'bolt' ? (i.description || '') : (i.profile || ''))}</td>${kind === 'bolt' ? `<td class="num">${fmt(i.qty)}</td>` : `<td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td>`}</tr>`).join('')}</tbody></table>`;
  return `<table class="grid ls"><thead><tr><th>${L('الطول', 'Length')}</th><th>${L('عدد القطع', 'Pieces')}</th><th>${L('الوزن', 'Weight')}</th><th>${L('اتشيك', 'Checked')}</th></tr></thead><tbody>
    ${s.rows.map((r, i) => `<tr class="ls-r" data-lr="${i}" style="cursor:pointer"><td>▸ ${r.n}</td><td class="num">${fmt(r.c)}</td><td class="num">${fmt(r.w / 1000, 3)} t</td><td class="num">${r.its.filter(x => C.has(x.id)).length}/${r.c}</td></tr><tr class="hidden" id="lr-${i}"><td colspan="4">${rowsOf(r.its, 'a')}</td></tr>`).join('')}
    ${b.length ? `<tr class="ls-r" data-lr="b" style="cursor:pointer"><td>▸ Bolts</td><td class="num">${fmt(b.length)} ${L('بند', 'lines')}</td><td></td><td class="num">${b.filter(x => C.has(x.id)).length}/${b.length}</td></tr><tr class="hidden" id="lr-b"><td colspan="4">${rowsOf(b, 'bolt')}</td></tr>` : ''}</tbody>
    <tfoot><tr class="tot"><td>${L('الإجمالي', 'Total')}</td><td class="num">${fmt(s.c)}</td><td class="num">${fmt(s.w / 1000, 3)} t</td><td class="num">${items.filter(x => C.has(x.id)).length}/${items.length}</td></tr></tfoot></table>`; }
function wireLenTable(el, t, after) { $$('[data-lr]', el).forEach(r => r.onclick = () => $('#lr-' + r.dataset.lr, el).classList.toggle('hidden'));
  $$('[data-ck]', el).forEach(c => c.onchange = async () => { const C = new Set((t.checked || []).map(Number)); c.checked ? C.add(Number(c.dataset.ck)) : C.delete(Number(c.dataset.ck)); t.checked = [...C];
    await S.sb.from('transport_requests').update({ checked: t.checked }).eq('id', t.id); after && after(); }); }
// each step of a shipping request is done from its own module: the CEO (who has every role) sees a step's buttons only in that module
const inMod = g => ME().role !== 'admin' || PAGES[S.page]?.g === g;
openTrip = async function (id, after) {
  const [{ data: t }, tvs] = await Promise.all([S.sb.from('transport_requests').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('trip_vehicles').select('*').eq('tr_id', id).order('seq')).catch(() => [])]);
  if (!t) return toast(L('الطلب مش موجود', 'Request not found'), true);
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').in('id', (t.item_ids || []).length ? t.item_ids : [0]).order('mark').order('piece_no')).catch(() => []);
  const st = TR_ST[t.status] || [t.status, 'gray'], s = lenSummary(items.filter(i => i.kind !== 'bolt'));
  const loadedTo = {}; tvs.forEach(v => (v.item_ids || []).forEach(x => { loadedTo[x] = v; }));
  const step = (ok, lbl, who, at) => `<div class="tl-s ${ok ? 'ok' : ''}"><b>${ok ? '✔' : '○'} ${lbl}</b>${who ? `<span>${esc(who)}</span>` : ''}${at ? `<span class="num muted">${esc(dtL(at))}</span>` : ''}</div>`;
  const m = modal({ wide: true, title: `🚚 ${t.tr_no || ''} — ${t.project_no} — ${st[0]}`, body: `
      <div class="tl-steps">${step(true, L('طلب مدير المشروع', 'PM request'), t.requested_by_name, t.created_at)}${step(!!t.prod_by_name, L('موافقة الإنتاج', 'Production OK'), t.prod_by_name, t.prod_at)}
        ${step(!!t.store_by_name, L('المخزن — العربيات المطلوبة', 'Store — vehicles needed'), t.store_by_name, t.store_at)}${step(!!t.fleet_by_name, L('الحركة — العربيات والسواقين', 'Fleet — vehicles & drivers'), t.fleet_by_name, t.fleet_at)}
        ${step(!!t.issued_at, L('المخزن — التحميل والدليفري نوت', 'Store — loading & DNs'), t.load_by_name, t.issued_at)}${step(t.status === 'delivered', L('الاستلام في الموقع', 'Received at site'), '', t.delivered_at)}</div>
      <div class="form-grid ro"><div><label>${L('الوجهة', 'Destination')}</label>${esc(t.destination || '')}</div><div><label>${L('مطلوب يوصل', 'Needed on')}</label>${esc(t.needed_date || '')}</div>
        <div><label>${L('الكمية', 'Quantity')}</label>${fmt(items.filter(i => i.kind !== 'bolt').length)} ${L('قطعة', 'pcs')} — <b class="num">${fmt(s.w / 1000, 3)} t</b>${items.some(i => i.kind === 'bolt') ? ` + ${items.filter(i => i.kind === 'bolt').length} Bolts` : ''}</div><div><label>${L('العربيات المقترحة', 'Proposed vehicles')}</label>${esc(vplanTxt(t) || '—')}</div>
        ${t.location_url ? `<div class="span2"><label>📍 Location</label><a class="link ltr" href="${esc(t.location_url)}" target="_blank">🗺 ${L('افتح على الخريطة', 'Open on the map')}</a></div>` : ''}</div>
      ${t.notes ? `<p>📝 ${esc(t.notes)}</p>` : ''}${t.store_note ? `<p>📦 ${L('ملاحظة المخازن', 'Store note')}: ${esc(t.store_note)}</p>` : ''}
      <details ${['prod_ok', 'loading'].includes(t.status) ? 'open' : ''}><summary><b>📏 ${L('التحميلة حسب الطول', 'Load by length')}</b> <span class="muted">${L('دوس على أي سطر يفتح القطع', 'click a row to see its pieces')}</span></summary><div id="tp-len">${lenTable(items, t, isStore() && ['prod_ok', 'store_ok', 'loading'].includes(t.status))}</div></details>
      ${tvs.length ? `<h3 class="sec">🚛 ${L('العربيات', 'Vehicles')}</h3>${tvs.map(v => `<div class="veh-ro"><b>${v.seq}. ${esc(VTYPES[v.vtype] || v.vtype || '')} — ${esc(v.plate || '')}</b> ${v.rented ? `<span class="pill gray">${L('من برا', 'external')}</span>` : ''}
          <span>${esc(v.driver_name || '')}</span> <span class="muted">${fmt((v.item_ids || []).length)} ${L('قطعة', 'pcs')}</span>${v.dn_id ? ` <button class="btn ghost sm" data-dn="${v.dn_id}">🖨 ${L('الدليفري نوت', 'Delivery note')}</button>` : ''}</div>`).join('')}` : ''}
      <div id="tp-act"></div>`, foot: `${isCEO() ? ceoBtn('transport_requests', id) : ''}` });
  wireLenTable($('#tp-len', m.el), t);
  $$('[data-dn]', m.el).forEach(b => b.onclick = async () => { const { data: dn } = await S.sb.from('delivery_notes').select('*').eq('id', Number(b.dataset.dn)).single(); if (dn) printDN(dn); });
  const A = $('#tp-act', m.el);
  const done = async (patch, ev, msg, who, kind) => { const { error } = await S.sb.from('transport_requests').update(patch).eq('id', id); if (error) return fail(error);
    if (ev) await logEvent({ pcode: t.project_no }, 'trip:' + ev, `${t.tr_no} ${msg || ''}`); if (who) await notify(who, `🚚 ${t.tr_no} ${t.project_no}: ${msg}`, { project_no: t.project_no, kind: kind || 'fleet', ref: id });
    m.close(); refreshInbox(); after ? after() : go(S.page); };
  // 1. production
  if (t.status === 'requested' && isProd() && inMod('fab')) { A.innerHTML = `<div class="act-box"><b>${L('مطلوب موافقتك على شحن الكمية دي', 'Your approval is needed to ship this load')}</b><div><button class="btn green" id="tp-p">✔ ${L('موافقة الإنتاج', 'Production OK')}</button> <button class="btn red" id="tp-px">✖ ${L('رفض', 'Reject')}</button></div></div>`;
    $('#tp-p', A).onclick = () => done({ status: 'prod_ok', prod_by_name: myName(), prod_at: nowIso() }, 'prod_ok', L('الإنتاج وافق — مطلوب مراجعة التحميلة وتحديد العربيات', 'production OK — review the load and choose the vehicles'), 'storekeeper', 'store_ship');
    $('#tp-px', A).onclick = async () => { const n = await prompt2(L('سبب الرفض', 'Reason'), ''); if (n) done({ status: 'cancelled', notes: (t.notes ? t.notes + ' — ' : '') + n }, 'cancelled', L('الإنتاج رفض', 'production rejected') + ': ' + n, 'pm', 'pm'); }; }
  // 2. store: vehicle types + numbers
  if (t.status === 'prod_ok' && isStore() && inMod('store')) {
    const plan = (t.vehicle_plan && t.vehicle_plan.length ? t.vehicle_plan : [{ vtype: nz(s.longest?.length_mm) > 9000 ? 'trailer' : 'truck', n: Math.max(1, Math.ceil(s.w / 25000)) }]).map(x => ({ ...x }));
    const draw = () => { $('#vp-rows', A).innerHTML = plan.map((x, i) => `<div class="vp-row"><select data-vp="${i}" data-k="vtype">${SHIP_VT.map(k => `<option value="${k}" ${k === x.vtype ? 'selected' : ''}>${VTYPES[k]}</option>`).join('')}</select>
        <input type="number" min="1" step="1" data-vp="${i}" data-k="n" value="${x.n}" style="width:80px"> <span class="del-line" data-vpx="${i}">✕</span></div>`).join('');
      $$('[data-vp]', A).forEach(e => e.onchange = e.oninput = () => { const x = plan[Number(e.dataset.vp)]; x[e.dataset.k] = e.dataset.k === 'n' ? Math.max(0, Math.round(nz(e.value))) : e.value; });
      $$('[data-vpx]', A).forEach(e => e.onclick = () => { plan.splice(Number(e.dataset.vpx), 1); draw(); }); };
    A.innerHTML = `<div class="act-box"><b>🚛 ${L('العربيات اللي محتاجها من الحركة — النوع والعدد', 'Vehicles you need from fleet — type and number')}</b><div id="vp-rows"></div>
      <button class="btn ghost sm" id="vp-add">+ ${L('نوع تاني', 'Another type')}</button><div class="field"><label>${L('ملاحظة للحركة (اختياري)', 'Note for fleet (optional)')}</label><input id="vp-n" value="${esc(t.store_note || '')}"></div>
      <div><button class="btn green" id="vp-ok">✔ ${L('موافقة — ابعت لمدير الحركة', 'OK — send to fleet')}</button> <button class="btn red" id="vp-x">✖ ${L('رجّع للإنتاج', 'Return to production')}</button></div></div>`;
    draw(); $('#vp-add', A).onclick = () => { plan.push({ vtype: 'truck', n: 1 }); draw(); };
    $('#vp-ok', A).onclick = () => { const p = plan.filter(x => x.n > 0); if (!p.length) return toast(L('حدد نوع وعدد العربيات', 'Choose the vehicle types and numbers'), true);
      done({ status: 'store_ok', vehicle_plan: p, vtype: p[0].vtype, store_note: $('#vp-n', A).value.trim() || null, store_by_name: myName(), store_at: nowIso() }, 'store', `${L('مطلوب', 'needed')}: ${p.map(x => `${x.n} × ${VTYPES[x.vtype]}`).join(' + ')}`, 'fleet', 'fleet'); };
    $('#vp-x', A).onclick = async () => { const n = await prompt2(L('السبب', 'Reason'), ''); if (n) done({ status: 'requested', prod_by_name: null, prod_at: null, notes: (t.notes ? t.notes + ' — ' : '') + L('المخازن', 'Store') + ': ' + n }, 'store_back', n, ['fabrication', 'dept:fabrication'], 'fab_ship'); }; }
  // 3. fleet: vehicles + drivers only
  if (['store_ok', 'fleet'].includes(t.status) && isFleet() && inMod('fleet')) await fleetPick(A, t, done);
  // 4. store: load each vehicle and issue its delivery note
  if (t.status === 'loading' && isStore() && inMod('store')) storeLoad(A, t, items, tvs, loadedTo, m, after);
  if (t.status === 'departed' && isInst() && inMod('inst')) A.innerHTML = `<div class="act-box"><b>📥 ${L('الاستلام بيتسجل من الدليفري نوت — كل عربية لوحدها', 'Receive each vehicle from its delivery note')}</b>
      <div>${tvs.filter(v => v.dn_id).map(v => `<button class="btn green sm" data-rcv="${v.dn_id}">📥 ${esc(v.plate || '')}</button>`).join(' ')}</div></div>`;
  $$('[data-rcv]', A).forEach(b => b.onclick = async () => { const { data: dn } = await S.sb.from('delivery_notes').select('*').eq('id', Number(b.dataset.rcv)).single(); if (dn?.status === 'received') return toast(L('اتستلم قبل كده', 'Already received')); m.close(); receiveDN(dn); });
};
async function fleetPick(A, t, done) {
  const [vs, drs] = await Promise.all([fetchAll(() => S.sb.from('vehicles').select('*').eq('active', true).order('code')).catch(() => []), fetchAll(() => S.sb.from('drivers').select('*').eq('active', true).order('name')).catch(() => [])]);
  const plan = (t.vehicle_plan && t.vehicle_plan.length ? t.vehicle_plan : [{ vtype: t.vtype || 'truck', n: 1 }]).flatMap(x => Array.from({ length: Math.max(1, x.n) }, () => x.vtype));
  const V = plan.map((vt, i) => ({ seq: i + 1, vtype: vt, src: t.rent ? 'ext' : 'own', vehicle_id: '', driver: '', plate: t.rent && i === 0 ? (t.rent_vehicle || '') : '', reg_no: '', make_model: '', driver_name: t.rent && i === 0 ? (t.rent_driver || '') : '', phone: '', iqama_no: '', licence_no: '', licence_expiry: '', files: {} }));
  const dOk = d => !d.licence_expiry || d.licence_expiry >= today();
  const draw = () => { A.innerHTML = `<div class="act-box"><b>🚛 ${L('العربيات والسواقين', 'Vehicles and drivers')}</b> <span class="muted">${L('عربية الشركة: اختار العربية والسواق بس — الاستمارة والإقامة والرخصة موجودين في ملفاتهم (HR / العربيات). التحميل على كل عربية بيحدده المخزن بعد كده.', 'Company vehicle: pick the vehicle and the driver only — their papers are on file (HR / vehicles). The store decides what each vehicle carries next.')}</span>
      ${V.map((v, i) => `<div class="veh" data-vi="${i}"><div class="veh-h"><b>${L('عربية', 'Vehicle')} ${i + 1}</b> — ${VTYPES[v.vtype] || ''} <select data-f="src"><option value="own" ${v.src === 'own' ? 'selected' : ''}>${L('عربية الشركة', 'Company vehicle')}</option><option value="ext" ${v.src === 'ext' ? 'selected' : ''}>${L('عربية من برا / إيجار', 'External / rented')}</option></select> ${V.length > 1 ? `<span class="del-line" data-vx="${i}">✕</span>` : ''}</div>
        <div class="form-grid">${v.src === 'own' ? `<div class="field span2"><label>${L('العربية', 'Vehicle')} *</label><select data-f="vehicle_id"><option value=""></option>${vs.map(x => `<option value="${x.id}" ${String(x.id) === String(v.vehicle_id) ? 'selected' : ''} ${['repair', 'stopped'].includes(x.status) ? 'disabled' : ''}>${esc(x.code || '')} — ${esc(x.plate || '')} — ${esc(VTYPES[x.vtype] || '')}${x.status === 'on_trip' ? ' (' + L('في رحلة', 'on a trip') + ')' : ''}</option>`).join('')}</select></div>
            <div class="field span2"><label>${L('السواق', 'Driver')} *</label><select data-f="driver"><option value=""></option>${drs.filter(d => !d.external).map(d => `<option value="${d.id}" ${String(d.id) === String(v.driver) ? 'selected' : ''} ${dOk(d) ? '' : 'disabled'}>${esc(d.name)}${dOk(d) ? '' : ' — ' + L('الرخصة منتهية', 'licence expired')}</option>`).join('')}</select></div>`
          : `<div class="field"><label>${L('النوع', 'Type')}</label><select data-f="vtype">${SHIP_VT.map(k => `<option value="${k}" ${k === v.vtype ? 'selected' : ''}>${VTYPES[k]}</option>`).join('')}</select></div><div class="field"><label>${L('رقم اللوحة', 'Plate')} *</label><input data-f="plate" value="${esc(v.plate)}"></div>
            <div class="field"><label>${L('رقم الاستمارة', 'Registration no.')} *</label><input data-f="reg_no" value="${esc(v.reg_no)}"></div><div class="field"><label>${L('الموديل', 'Make / model')}</label><input data-f="make_model" value="${esc(v.make_model)}"></div>
            <div class="field"><label>${L('صورة الاستمارة', 'Registration copy')} *</label><input type="file" accept="image/*,application/pdf" data-file="registration"></div><div class="field"><label>${L('صورة العربية', 'Vehicle photo')} *</label><input type="file" accept="image/*" data-file="vehicle_photo"></div>
            <div class="field"><label>${L('اسم السواق', 'Driver name')} *</label><input data-f="driver_name" value="${esc(v.driver_name)}"></div><div class="field"><label>${L('الجوال', 'Mobile')}</label><input data-f="phone" value="${esc(v.phone)}"></div>
            <div class="field"><label>${L('رقم الإقامة / الهوية', 'Iqama / ID no.')} *</label><input data-f="iqama_no" value="${esc(v.iqama_no)}"></div><div class="field"><label>${L('رقم الرخصة', 'Licence no.')} *</label><input data-f="licence_no" value="${esc(v.licence_no)}"></div>
            <div class="field"><label>${L('انتهاء الرخصة', 'Licence expiry')}</label><input type="date" data-f="licence_expiry" value="${esc(v.licence_expiry)}"></div>
            <div class="field"><label>${L('صورة الإقامة', 'Iqama copy')} *</label><input type="file" accept="image/*,application/pdf" data-file="iqama"></div><div class="field"><label>${L('صورة الرخصة', 'Licence copy')} *</label><input type="file" accept="image/*,application/pdf" data-file="licence"></div>`}</div></div>`).join('')}
      <button class="btn ghost sm" id="fl-add">+ ${L('عربية كمان', 'Another vehicle')}</button>
      <div class="form-grid"><div class="field"><label>${L('ميعاد الحركة', 'Departure')}</label><input type="datetime-local" id="fl-dt" value="${esc(S._flDt || localIso(new Date(Date.now() + 36e5)))}"></div><div class="field"><label>${L('الوصول المتوقع', 'ETA')}</label><input type="datetime-local" id="fl-eta" value="${esc(S._flEta || '')}"></div></div>
      <div><button class="btn green" id="fl-ok">✔ ${L('تأكيد — للمخزن يحمّل', 'Confirm — to the store for loading')}</button></div></div>`;
    $$('.veh', A).forEach(box => { const v = V[Number(box.dataset.vi)]; $$('[data-f]', box).forEach(e => { e.onchange = () => { v[e.dataset.f] = e.value; if (['src', 'vtype'].includes(e.dataset.f)) { keep(); draw(); } }; if (e.tagName === 'INPUT') e.oninput = () => { v[e.dataset.f] = e.value; }; });
      $$('[data-file]', box).forEach(e => e.onchange = () => { v.files[e.dataset.file] = e.files; }); });
    $$('[data-vx]', A).forEach(e => e.onclick = () => { keep(); V.splice(Number(e.dataset.vx), 1); draw(); });
    $('#fl-add', A).onclick = () => { keep(); V.push({ seq: V.length + 1, vtype: V[V.length - 1]?.vtype || 'truck', src: 'own', vehicle_id: '', driver: '', files: {} }); draw(); };
    $('#fl-ok', A).onclick = () => { keep(); save(); }; };
  const keep = () => { S._flDt = $('#fl-dt', A)?.value || S._flDt; S._flEta = $('#fl-eta', A)?.value || S._flEta; };
  const save = async () => { const dt = S._flDt, eta = S._flEta; if (!dt || !eta) return toast(L('اكتب ميعاد الحركة والوصول المتوقع', 'Enter departure and ETA'), true);
    for (const [i, v] of V.entries()) { const n = `${L('عربية', 'Vehicle')} ${i + 1}: `, up = k => v.files[k]?.length;
      if (v.src === 'own') { if (!v.vehicle_id) return toast(n + L('اختار العربية', 'choose the vehicle'), true); if (!v.driver) return toast(n + L('اختار السواق', 'choose the driver'), true); }
      else { if (!v.plate || !v.reg_no || !v.driver_name || !v.iqama_no || !v.licence_no) return toast(n + L('كمّل بيانات العربية والسواق', 'complete the vehicle and driver data'), true); if (!up('registration') || !up('vehicle_photo') || !up('iqama') || !up('licence')) return toast(n + L('ارفع صور الاستمارة والعربية والإقامة والرخصة', 'upload the registration, vehicle, iqama and licence copies'), true); } }
    const btn = $('#fl-ok', A); btn.disabled = true;
    try { await S.sb.from('trip_vehicles').delete().eq('tr_id', t.id).is('dn_id', null);
      for (const [i, v] of V.entries()) { const veh = v.src === 'own' ? vs.find(y => String(y.id) === String(v.vehicle_id)) : null; let drv = v.src === 'own' ? drs.find(d => String(d.id) === String(v.driver)) : null;
        if (!drv) { const { data, error } = await S.sb.from('drivers').insert({ name: v.driver_name, phone: v.phone || null, iqama_no: v.iqama_no, licence_no: v.licence_no, licence_expiry: v.licence_expiry || null, external: true, active: true, updated_by_name: myName() }).select().single(); if (error) throw error; drv = data;
          await putRefFiles('drivers', drv.id, 'iqama', v.files.iqama); await putRefFiles('drivers', drv.id, 'licence', v.files.licence); }
        const row = { tr_id: t.id, seq: i + 1, vehicle_id: veh?.id || null, rented: !veh, vtype: veh?.vtype || v.vtype, plate: veh?.plate || v.plate, make_model: veh?.make_model || v.make_model || null, reg_no: veh?.reg_no || v.reg_no || null, reg_expiry: veh?.reg_expiry || null,
          driver_id: drv.id, driver_name: drv.name, iqama_no: drv.iqama_no || null, licence_no: drv.licence_no || null, licence_expiry: drv.licence_expiry || null, phone: drv.phone || null, item_ids: [] };
        const { data: tv, error: e1 } = await S.sb.from('trip_vehicles').insert(row).select().single(); if (e1) throw e1;
        if (!veh) { await putRefFiles('trip_vehicles', tv.id, 'registration', v.files.registration); await putRefFiles('trip_vehicles', tv.id, 'vehicle_photo', v.files.vehicle_photo); } }
      S._flDt = S._flEta = null;
      await done({ status: 'loading', fleet_by_name: myName(), fleet_at: nowIso(), depart_at: new Date(dt).toISOString(), eta: new Date(eta).toISOString() }, 'fleet', `${V.length} ${L('عربية جاهزة — حمّل وحدد كل عربية شايلة إيه', 'vehicles ready — load and set what each one carries')}`, ['storekeeper', 'dept:store'], 'store_ship');
    } catch (e) { fail(e); btn.disabled = false; } };
  draw();
}
function storeLoad(A, t, items, tvs, loadedTo, m, after) {
  const free = () => items.filter(i => !loadedTo[i.id] || !(loadedTo[i.id].item_ids || []).includes(i.id));
  let cur = tvs.find(v => !v.dn_id)?.id || tvs[0]?.id;
  const draw = () => { const v = tvs.find(x => x.id === cur), fr = items.filter(i => !Object.values(tvs).some(x => (x.item_ids || []).includes(i.id))), on = items.filter(i => (v?.item_ids || []).includes(i.id));
    A.innerHTML = `<div class="act-box"><b>📦 ${L('التحميل — حدد كل عربية شايلة إيه (ممكن بعد التحميل عشان تأكد اللي اتحمل فعلاً)', 'Loading — set what each vehicle carries (can be after loading, to confirm what was loaded)')}</b>
      <div class="tabs">${tvs.map(x => `<a data-tv="${x.id}" class="${x.id === cur ? 'active' : ''}">${x.seq}. ${esc(x.plate || '')} — ${esc(x.driver_name || '')} (${(x.item_ids || []).length})${x.dn_id ? ' ✔ DN' : ''}</a>`).join('')}</div>
      ${v ? `<div class="grid2"><div><h4>${L('على العربية دي', 'On this vehicle')} (${on.length}) — <span class="num">${fmt(on.filter(i => i.kind !== 'bolt').reduce((a, i) => a + nz(i.weight_kg), 0) / 1000, 3)} t</span></h4>
          <div class="tbl-wrap" style="max-height:300px"><table class="grid"><thead><tr><th></th><th>Mark</th><th>Profile</th><th>Length</th><th>kg</th></tr></thead><tbody>${on.map(i => `<tr><td>${v.dn_id ? '' : `<span class="del-line" data-off="${i.id}">✕</span>`}</td><td class="ltr"><b>${esc(i.mark)}</b>${i.kind === 'bolt' ? '' : '-' + (i.piece_no || 1)}</td><td class="ltr">${esc(i.kind === 'bolt' ? 'Bolts ×' + fmt(i.qty) : i.profile || '')}</td><td class="num">${i.kind === 'bolt' ? '' : fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td></tr>`).join('')}</tbody></table></div>
          ${v.dn_id ? `<div class="msg ok">✔ ${L('الدليفري نوت طلع', 'Delivery note issued')}</div>` : `<button class="btn green" id="ld-dn" ${on.length ? '' : 'disabled'}>🖨 ${L('اطلع الدليفري نوت للعربية دي', 'Issue the delivery note for this vehicle')}</button>`}</div>
        <div><h4>${L('لسه ما اتحملش', 'Not loaded yet')} (${fr.length})</h4>${v.dn_id ? '' : `<div class="tbl-wrap" style="max-height:300px"><table class="grid"><thead><tr><th></th><th>Mark</th><th>Profile</th><th>Length</th><th>kg</th></tr></thead><tbody>
          ${fr.map(i => { const qok = i.kind !== 'assembly' || qcOf(i, 'ship')?.st === 'ok'; return `<tr data-m="${esc(String(i.mark).toLowerCase())}"><td>${qok ? `<input type="checkbox" data-id="${i.id}">` : `<span class="pill ret" title="${L('مستنية QC — فحص قبل الشحن', 'waiting for QC — check before shipping')}">QC</span>`}</td><td class="ltr"><b>${esc(i.mark)}</b>${i.kind === 'bolt' ? '' : '-' + (i.piece_no || 1)}</td><td class="ltr">${esc(i.kind === 'bolt' ? 'Bolts ×' + fmt(i.qty) : i.profile || '')}</td><td class="num">${i.kind === 'bolt' ? '' : fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td></tr>`; }).join('')}</tbody></table></div>
          <button class="btn green sm" id="ld-on" ${fr.length ? '' : 'disabled'}>⬅ ${L('حمّل المحدد على العربية', 'Load the selected on this vehicle')}</button>`}</div></div>` : ''}
      ${tvs.every(x => x.dn_id) || !items.length ? '' : `<div style="margin-top:8px">${fr.length && tvs.some(x => x.dn_id) ? `<button class="btn ghost sm" id="ld-defer">⏭ ${L('أجّل الباقي (يرجع جاهز للشحن)', 'Postpone the rest (back to ready)')} (${fr.length})</button>` : ''}</div>`}</div>`;
    $$('[data-tv]', A).forEach(a => a.onclick = () => { cur = Number(a.dataset.tv); draw(); });
    const setIds = async ids => { v.item_ids = ids; const { error } = await S.sb.from('trip_vehicles').update({ item_ids: ids }).eq('id', v.id); if (error) fail(error); draw(); };
    $$('[data-off]', A).forEach(x => x.onclick = () => setIds((v.item_ids || []).filter(i => i !== Number(x.dataset.off))));
    $('#ld-on', A)?.addEventListener('click', () => { const ids = $$('[data-id]:checked', A).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد قطع', 'Select pieces'), true); setIds([...(v.item_ids || []), ...ids]); });
    $('#ld-dn', A)?.addEventListener('click', async () => { if (!(await confirmBox(`${L('إصدار الدليفري نوت لـ', 'Issue the delivery note for')} ${v.plate} — ${on.length} ${L('بند', 'items')}؟`))) return;
      try { const { data: no } = await S.sb.rpc('next_dn_no');
        const { data: dn, error } = await S.sb.from('delivery_notes').insert({ dn_no: no || ('DN-' + Date.now()), project_no: t.project_no, to_place: t.destination, driver_name: v.driver_name, driver_iqama: v.iqama_no || null, truck_no: v.plate, driver_phone: v.phone || null,
          vehicle_desc: [VTYPES[v.vtype], v.make_model].filter(Boolean).join(' — '), reg_no: v.reg_no, licence_no: v.licence_no || null, eta: t.eta || null, tr_id: t.id, trip_vehicle_id: v.id, notes: t.tr_no, status: 'issued', location_url: t.location_url || null }).select().single(); if (error) throw error;
        await S.sb.from('trip_vehicles').update({ dn_id: dn.id }).eq('id', v.id); v.dn_id = dn.id;
        const ids = v.item_ids || []; for (let k = 0; k < ids.length; k += 300) { const { error: e2 } = await S.sb.from('fab_items').update({ location: 'transit', dn_id: dn.id, updated_at: nowIso() }).in('id', ids.slice(k, k + 300)); if (e2) throw e2; }
        if (v.vehicle_id) await S.sb.from('vehicles').update({ status: 'on_trip' }).eq('id', v.vehicle_id);
        await logEvent({ pcode: t.project_no }, 'trip:dn', `${t.tr_no} — DN ${dn.dn_no} — ${v.plate} — ${ids.length}`);
        const left = items.filter(i => !tvs.some(x => (x.item_ids || []).includes(i.id))).length;
        const allOut = tvs.every(x => x.dn_id) && !left;
        if (allOut) { await S.sb.from('transport_requests').update({ status: 'departed', issued_at: nowIso(), load_by_name: myName() }).eq('id', t.id);
          await logEvent({ pcode: t.project_no }, 'trip:departed', `${t.tr_no} — ${L('التحميل خلص وكل الدليفري نوت طلعت', 'loading done, all delivery notes issued')} (${myName()})`);
          await notify(['installation', 'pm', 'fleet'], `🚚 ${t.tr_no} ${t.project_no}: ${L('المخزن خلّص التحميل', 'the store finished loading')} — ${tvs.length} ${L('دليفري نوت طلع — الشحنة في الطريق', 'delivery notes issued — on the way')}`, { project_no: t.project_no, kind: 'inst_ship', ref: t.id }); }
        else await notify(['installation', 'fleet'], `🚚 ${t.tr_no} ${t.project_no}: DN ${dn.dn_no} — ${v.plate} ${L('اتحملت وطلعت', 'loaded and left')}`, { project_no: t.project_no, kind: 'inst_ship', ref: t.id });
        printDN(dn); refreshInbox();
        // show the new state right away: the trip window reopens with the step ticked
        m.close(); await openTrip(t.id, after);
        if (allOut) modal({ title: '✔ ' + L('الشحنة خرجت', 'Shipment dispatched'), body: `<p>${L('التحميل خلص وكل الدليفري نوت طلعت.', 'Loading is done and all delivery notes are issued.')} <b class="ltr">${esc(t.tr_no)}</b></p><p class="muted">${L('اتبلغ مدير المشروع والتركيبات والحركة — الشحنة دلوقتي "في الطريق" ومستنية الاستلام في الموقع.', 'The PM, installation and fleet were notified — the shipment is now "on the way", waiting to be received at site.')}</p>` });
        else toast(`✔ DN ${dn.dn_no} — ${L('كمّل العربيات الباقية', 'carry on with the other vehicles')}`);
      } catch (e) { fail(e); } });
    $('#ld-defer', A)?.addEventListener('click', async () => { const fr2 = items.filter(i => !tvs.some(x => (x.item_ids || []).includes(i.id))); if (!(await confirmBox(`${fr2.length} ${L('بند هيترجع جاهز للشحن في طلب نقل جديد. تكمل؟', 'items go back to ready for a new request. Continue?')}`))) return;
      const keepIds = (t.item_ids || []).filter(x => !fr2.some(i => i.id === x)); const all = tvs.every(x => x.dn_id);
      await S.sb.from('transport_requests').update({ item_ids: keepIds, ...(all ? { status: 'departed', issued_at: nowIso(), load_by_name: myName() } : {}) }).eq('id', t.id);
      await logEvent({ pcode: t.project_no }, 'note', `${t.tr_no}: ${fr2.length} ${L('بند اتأجل', 'items postponed')}`); m.close(); refreshInbox(); after ? after() : go(S.page); });
  };
  draw();
}
// the DN: + the site location as a QR
{ const base = printDN; printDN = async function (dn, items) { let loc = dn.location_url; if (!loc && dn.tr_id) { const { data } = await S.sb.from('transport_requests').select('location_url').eq('id', dn.tr_id).maybeSingle(); loc = data?.location_url; }
    if (!loc) return base(dn, items); const op = printPages;
    printPages = (inner, name, opt) => { printPages = op; return op(inner.replace('<div class="dn-sign">', `<div class="dn-loc pg-keep"><div class="ti-qr">${qrSvg(loc, 2)}</div><div><b>📍 SITE LOCATION — موقع التسليم</b><br><span class="ltr" style="font-size:9px">${esc(loc)}</span></div></div><div class="dn-sign">`), name, opt); };
    try { return await base(dn, items); } finally { printPages = op; } }; }

// ======================================================================
//  R1. site → store "Missing material": Bolts and Fabricated items in separate sections (picked from the project),
//      a mandatory reason: ① arrived and lost at site · ② arrived on a signed DN and lost (choose the DN) · ③ not sent yet — expedite
// ======================================================================
const MM_WHY = { lost: L('وصلت وضاعت في الموقع', 'Arrived and lost at site'), lost_dn: L('وصلت بدليفري نوت موقّعة وضاعت في الموقع', 'Arrived on a signed delivery note and lost at site'), not_sent: L('لسه المخزن مابعتهاش — استعجال', 'Not sent by the store yet — expedite') };
newRemainder = async function () {
  const m = modal({ wide: true, title: '📦 ' + L('مواد ناقصة — طلب من المخزن', 'Missing material — request from the store'), body: `<div class="form-grid"><div class="field span2"><label>${L('المشروع', 'Project')} *</label>${projSel('nr-p')}</div></div>
    <h3 class="sec">🔩 Bolts</h3><table class="lines"><thead><tr><th>${L('البولت (من البولت ليست)', 'Bolt (from the bolt list)')}</th><th style="width:110px">${L('الكمية', 'Qty')}</th><th></th></tr></thead><tbody id="nr-bb"></tbody></table><button class="btn ghost sm" id="nr-ba">+ Bolt</button>
    <h3 class="sec">🏗 Fabricated items</h3><table class="lines"><thead><tr><th>Mark</th><th style="width:110px">${L('العدد', 'Qty')}</th><th></th></tr></thead><tbody id="nr-fb"></tbody></table><button class="btn ghost sm" id="nr-fa">+ Mark</button>
    <h3 class="sec">❓ ${L('السبب', 'Reason')} *</h3><div class="chks col">${Object.entries(MM_WHY).map(([k, t]) => `<label class="chk"><input type="radio" name="nr-w" value="${k}"> ${esc(t)}</label>`).join('')}</div>
    <div class="field" id="nr-dnw" style="display:none"><label>${L('رقم الدليفري نوت الموقّعة', 'Signed delivery note no.')} *</label><select id="nr-dn"></select></div>
    <div class="field"><label>${L('ملاحظة', 'Note')}</label><input id="nr-n"></div>`, foot: `<button class="btn green" id="nr-ok">📤 ${L('ابعت للمخزن', 'Send to the store')}</button>` });
  const B = [{ id: '', qty: '' }], F = [{ id: '', qty: '' }]; let bolts = [], marks = [], dns = [];
  const draw = () => { $('#nr-bb', m.el).innerHTML = B.map((r, i) => `<tr><td><select data-b="${i}" data-k="id"><option value=""></option>${bolts.map(b => `<option value="${b.id}" ${String(b.id) === String(r.id) ? 'selected' : ''}>${esc(b.mark)} — ${fmt(b.qty)}</option>`).join('')}</select></td><td><input data-b="${i}" data-k="qty" class="ltr" value="${esc(r.qty)}"></td><td><span class="del-line" data-bx="${i}">✕</span></td></tr>`).join('');
    $('#nr-fb', m.el).innerHTML = F.map((r, i) => `<tr><td><select data-f="${i}" data-k="id"><option value=""></option>${marks.map(x => `<option value="${esc(x.mark)}" ${x.mark === r.id ? 'selected' : ''}>${esc(x.mark)} — ${esc(x.profile || '')} (${x.n})</option>`).join('')}</select></td><td><input data-f="${i}" data-k="qty" class="ltr" value="${esc(r.qty)}"></td><td><span class="del-line" data-fx="${i}">✕</span></td></tr>`).join('');
    $$('[data-b]', m.el).forEach(x => x.oninput = x.onchange = () => { B[Number(x.dataset.b)][x.dataset.k] = x.value; }); $$('[data-f]', m.el).forEach(x => x.oninput = x.onchange = () => { F[Number(x.dataset.f)][x.dataset.k] = x.value; });
    $$('[data-bx]', m.el).forEach(x => x.onclick = () => { B.splice(Number(x.dataset.bx), 1); draw(); }); $$('[data-fx]', m.el).forEach(x => x.onclick = () => { F.splice(Number(x.dataset.fx), 1); draw(); }); };
  draw(); $('#nr-ba', m.el).onclick = () => { B.push({ id: '', qty: '' }); draw(); }; $('#nr-fa', m.el).onclick = () => { F.push({ id: '', qty: '' }); draw(); };
  $('#nr-p', m.el).onchange = async () => { const p = $('#nr-p', m.el).value; const its = await fetchAll(() => S.sb.from('fab_items').select('id,mark,profile,kind,qty,description').eq('project_no', p).eq('approved', true).in('kind', ['bolt', 'assembly'])).catch(() => []);
    bolts = its.filter(i => i.kind === 'bolt'); const mm = {}; its.filter(i => i.kind === 'assembly').forEach(i => { const x = mm[i.mark] = mm[i.mark] || { mark: i.mark, profile: i.profile, n: 0 }; x.n++; }); marks = Object.values(mm).sort((a, b) => a.mark.localeCompare(b.mark));
    dns = await fetchAll(() => S.sb.from('delivery_notes').select('id,dn_no,status,dn_date').eq('project_no', p).order('id', { ascending: false })).catch(() => []);
    $('#nr-dn', m.el).innerHTML = `<option value=""></option>` + dns.filter(d => d.status === 'received').map(d => `<option value="${d.id}">${esc(d.dn_no)} — ${esc(String(d.dn_date || '').slice(0, 10))}</option>`).join(''); draw(); };
  $$('[name="nr-w"]', m.el).forEach(r => r.onchange = () => { $('#nr-dnw', m.el).style.display = $('[name="nr-w"]:checked', m.el)?.value === 'lost_dn' ? '' : 'none'; });
  $('#nr-ok', m.el).onclick = async () => { const p = $('#nr-p', m.el).value, why = $('[name="nr-w"]:checked', m.el)?.value, dn = Number($('#nr-dn', m.el).value) || null;
    const ls = B.filter(r => r.id && Number(r.qty) > 0).map(r => { const b = bolts.find(x => String(x.id) === String(r.id)); return { kind: 'bolt', item_id: b.id, descr: b.mark, qty: Number(r.qty), unit: 'PCS' }; })
      .concat(F.filter(r => r.id && Number(r.qty) > 0).map(r => ({ kind: 'fab', mark: r.id, descr: r.id + (marks.find(x => x.mark === r.id)?.profile ? ' — ' + marks.find(x => x.mark === r.id).profile : ''), qty: Number(r.qty), unit: 'PCS' })));
    if (!p || !ls.length) return toast(L('اختار المشروع واكتب البنود والكميات', 'Choose the project and enter the lines'), true);
    if (!why) return toast(L('اختار السبب', 'Choose the reason'), true); if (why === 'lost_dn' && !dn) return toast(L('اختار الدليفري نوت', 'Choose the delivery note'), true);
    try { const sr_no = await seqNo('site_requests', 'SR'); const dnNo = dns.find(d => d.id === dn)?.dn_no || null;
      const { data: r, error } = await S.sb.from('site_requests').insert({ sr_no, kind: 'remainder', project_no: p, lines: ls, status: 'store', reason: why, dn_id: dn, note: [MM_WHY[why] + (dnNo ? ' — DN ' + dnNo : ''), $('#nr-n', m.el).value.trim()].filter(Boolean).join(' — '), requested_by_name: myName() }).select().single(); if (error) throw error;
      await notify(['storekeeper', 'pm'], `📦 ${sr_no} ${p}: ${L('مواد ناقصة', 'missing material')} (${ls.length}) — ${MM_WHY[why]}${dnNo ? ' — DN ' + dnNo : ''}`, { project_no: p, kind: 'sitereq', ref: r.id });
      m.close(); toast(L('اتبعت للمخزن ✔', 'Sent to the store ✔')); refreshInbox(); pageSiteReqs('inst'); } catch (e) { fail(e); } };
};
{ const base = pageSiteReqs; pageSiteReqs = async function (side) { await base(side); const b = $('#sr-rm'); if (b) b.textContent = '📦 ' + L('مواد ناقصة — طلب من المخزن', 'Missing material — request from the store'); }; }

// ======================================================================
//  K1. sub-contractors: PM request (details, files, chat) → procurement PR → PO (vendor = sub-contractor, instalments, approval) →
//      a stage in the project with manual progress → payment request with the signed statement → procurement OK → CEO OK → payable (vendor account)
// ======================================================================
PRC.subcontract = { ar: 'مقاول باطن', en: 'Sub-contractor', ico: '👷', tag: 'Subcontract' };
PR_COLS.subcontract = [['item', 'Scope of work'], ['spec', 'Details'], ['unit', 'Unit', ['LS', 'm2', 'm', 't', 'day', 'pcs']], ['qty', 'Qty'], ['note', 'Note']];
const SC_ST = { requested: [L('عند المشتريات', 'With procurement'), 'ret'], pr: [L('طلب شراء', 'PR raised'), 'ret'], po: [L('أمر شراء', 'PO'), 'ret'], working: [L('شغال', 'Working'), 'in'], done: [L('خلص', 'Done'), 'in'], cancelled: [L('ملغي', 'Cancelled'), 'gray'] };
const SP_ST = { proc: [L('عند المشتريات', 'With procurement'), 'ret'], ceo: [L('عند السي إي أو', 'With the CEO'), 'ret'], approved: [L('اتعتمد — مستحق في الحسابات', 'Approved — payable in accounts'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
async function subconTab(el, pno) {
  const [rs, pays] = await Promise.all([fetchAll(() => S.sb.from('subcon_requests').select('*').eq('project_no', pno).order('id')).catch(() => []), fetchAll(() => S.sb.from('subcon_payments').select('*').eq('project_no', pno).order('id')).catch(() => [])]);
  const pos = rs.some(r => r.po_id) ? await fetchAll(() => S.sb.from('v_pos').select('*').in('id', rs.map(r => r.po_id).filter(Boolean))).catch(() => []) : [];
  const pm = can.pm() || isCEO();
  el.innerHTML = `<div class="card"><div style="display:flex;gap:8px;align-items:center"><h3 class="sec" style="margin:0">👷 ${L('مقاولين الباطن', 'Sub-contractors')}</h3><div class="grow"></div>${pm ? `<button class="btn green" id="sc-new">+ ${L('اطلب مقاول باطن من المشتريات', 'Request a sub-contractor from procurement')}</button>` : ''}</div></div>
    ${rs.map(r => { const po = pos.find(p => p.id === r.po_id), ps = pays.filter(x => x.sc_id === r.id), paid = ps.filter(x => x.status === 'approved').reduce((a, x) => a + nz(x.amount), 0);
      return `<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b class="ltr">${esc(r.sc_no)}</b> <b>${esc(r.title)}</b> <span class="pill ${SC_ST[r.status]?.[1]}">${esc(SC_ST[r.status]?.[0] || r.status)}</span>${po ? ` — <span class="link" data-po="${po.id}">${esc(po.po_no)}</span> ${esc(po.supplier_name || '')} — ${money(po.total)}` : ''}<div class="grow"></div>
          <button class="btn ghost sm" data-sch="${r.id}">💬 Chat</button></div>
        <div class="muted">${esc(r.scope || '')}${r.duration ? ' — ' + L('المدة', 'Duration') + ': ' + esc(r.duration) : ''}${r.location ? ' — ' + esc(r.location) : ''}</div>
        ${po && po.status !== 'draft' ? `<div style="margin-top:6px"><b>${L('نسبة الإنجاز', 'Progress')}:</b> ${pbar(nz(r.progress), 160)} ${pm ? `<button class="btn ghost sm" data-scp="${r.id}">✎ ${L('تحديث', 'Update')}</button>` : ''}
          <span style="margin-inline-start:12px">${L('اتصرف/مستحق', 'Approved')}: <b class="num">${money(paid)}</b> / ${money(po.total)}</span> ${pm ? `<button class="btn green sm" data-scpay="${r.id}">💰 ${L('طلب دفعة', 'Payment request')}</button>` : ''}</div>
          ${ps.length ? `<table class="lines" style="margin-top:6px"><thead><tr><th>#</th><th>${L('الدفعة', 'Instalment')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('المستخلص', 'Statement')}</th><th>${L('الحالة', 'Status')}</th></tr></thead><tbody>${ps.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.term_text || '')}</td><td class="num">${money(x.amount)}</td><td>${x.file_path ? `<span class="link" data-spf="${esc(x.file_path)}">📎</span>` : ''}</td><td><span class="pill ${SP_ST[x.status]?.[1]}">${esc(SP_ST[x.status]?.[0])}</span>${x.note ? ' — ' + esc(x.note) : ''}</td></tr>`).join('')}</tbody></table>` : ''}` : ''}</div>`; }).join('') || `<div class="empty">${L('مفيش مقاولين باطن على المشروع', 'No sub-contractors on this project')}</div>`}`;
  $('#sc-new', el)?.addEventListener('click', () => subconRequest(pno, () => subconTab(el, pno)));
  $$('[data-po]', el).forEach(a => a.onclick = () => openPo(Number(a.dataset.po)));
  $$('[data-spf]', el).forEach(a => a.onclick = () => downloadPath(a.dataset.spf));
  $$('[data-sch]', el).forEach(b => b.onclick = () => { const r = rs.find(x => x.id === Number(b.dataset.sch)); openChat({ type: 'subcon', id: r.id, title: `👷 ${r.sc_no} — ${r.title}`, pno, to: ['procurement', 'dept:procurement', 'pm'] }); });
  $$('[data-scp]', el).forEach(b => b.onclick = async () => { const r = rs.find(x => x.id === Number(b.dataset.scp)); const v = await prompt2(L('نسبة الإنجاز %', 'Progress %'), String(nz(r.progress))); if (v === null) return; const p = Math.max(0, Math.min(100, Number(v) || 0));
    const { error } = await S.sb.from('subcon_requests').update({ progress: p, status: p >= 100 ? 'done' : 'working', progress_log: (r.progress_log || []).concat([{ p, by: myName(), at: new Date().toISOString() }]) }).eq('id', r.id); if (error) return fail(error);
    await logEvent({ pcode: pno }, 'note', `👷 ${r.sc_no}: ${L('الإنجاز', 'progress')} ${p}% (${myName()})`); subconTab(el, pno); });
  $$('[data-scpay]', el).forEach(b => b.onclick = () => { const r = rs.find(x => x.id === Number(b.dataset.scpay)), po = pos.find(p => p.id === r.po_id); subconPayReq(r, po, () => subconTab(el, pno)); });
}
function subconRequest(pno, after) {
  const m = modal({ wide: true, title: `👷 ${L('طلب مقاول باطن', 'Sub-contractor request')} — ${pno}`, body: `<div class="form-grid"><div class="field span2"><label>${L('العنوان', 'Title')} *</label><input id="sc-t" placeholder="${L('مثلاً: تركيب الساندويتش بانل / أعمال الخرسانة', 'e.g. sandwich panel erection / concrete works')}"></div>
      <div class="field span2"><label>${L('نطاق الشغل', 'Scope of work')} *</label><textarea id="sc-s" rows="4"></textarea></div><div class="field"><label>${L('المدة', 'Duration')}</label><input id="sc-d"></div><div class="field"><label>${L('المكان', 'Location')}</label><input id="sc-l" value="${esc(pname(pno))} — SITE"></div>
      <div class="field"><label>${L('مطلوب يبدأ', 'Start needed')}</label><input type="date" id="sc-sd"></div><div class="field span2"><label>📁 ${L('ملفات (رسومات، BOQ…)', 'Files (drawings, BOQ…)')}</label><div class="up-row"><input type="file" id="sc-f" multiple><label class="btn ghost sm">📁 Attach folder<input type="file" id="sc-fd" webkitdirectory directory multiple hidden></label></div></div></div>`,
    foot: `<button class="btn green" id="sc-ok">📤 ${L('إرسال للمشتريات', 'Send to procurement')}</button>` });
  $('#sc-ok', m.el).onclick = async () => { const t = $('#sc-t', m.el).value.trim(), sc = $('#sc-s', m.el).value.trim(); if (!t || !sc) return toast(L('اكتب العنوان ونطاق الشغل', 'Enter the title and scope'), true);
    $('#sc-ok', m.el).disabled = true;
    try { const sc_no = await seqNo('subcon_requests', 'SC');
      const { data: r, error } = await S.sb.from('subcon_requests').insert({ sc_no, project_no: pno, title: t, scope: sc, duration: $('#sc-d', m.el).value.trim() || null, location: $('#sc-l', m.el).value.trim() || null, start_date: $('#sc-sd', m.el).value || null, status: 'requested', requested_by_name: myName() }).select().single(); if (error) throw error;
      const fs = [...$('#sc-f', m.el).files, ...$('#sc-fd', m.el).files]; if (fs.length) await attachFiles(pno, 'subcon', fs, { kind: 'subcon', job_id: -3000000 - r.id });
      await notify(['procurement', 'dept:procurement'], `👷 ${sc_no} ${pno}: ${L('مدير المشروع طالب مقاول باطن', 'the PM requests a sub-contractor')} — ${t}`, { project_no: pno, kind: 'subcon', ref: r.id });
      await logEvent({ pcode: pno }, 'note', `👷 ${sc_no}: ${t} → ${L('المشتريات', 'procurement')}`); m.close(); toast('✔ ' + sc_no); after && after(); } catch (e) { fail(e); $('#sc-ok', m.el).disabled = false; } };
}
function subconPayReq(r, po, after) { const T = po?.pay_terms || [];
  const m = modal({ title: `💰 ${L('طلب دفعة مقاول', 'Sub-contractor payment request')} — ${r.sc_no}`, body: `<div class="form-grid">${T.length ? `<div class="field span2"><label>${L('الدفعة من جدول الدفعات', 'Instalment')}</label><select id="sp-t">${T.map((t, i) => `<option value="${i}">${i + 1}. ${fmt(t.pct, 2)}% — ${esc(t.text || '')} — ${money(nz(po.total) * nz(t.pct) / 100)}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label>${L('المبلغ شامل الضريبة', 'Amount incl. VAT')} *</label><input type="number" step="0.01" id="sp-a"></div><div class="field"><label class="chk"><input type="checkbox" id="sp-due" checked> ${L('مستحقة', 'Due')}</label></div>
      <div class="field span2"><label>${L('المستخلص / الفاتورة موقّع من الموقع', 'Statement / invoice signed by the site')} *</label><input type="file" id="sp-f" accept="image/*,application/pdf"></div><div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="sp-n"></div></div>`,
    foot: `<button class="btn green" id="sp-ok">📤 ${L('للمشتريات', 'To procurement')}</button>` });
  const set = () => { const i = $('#sp-t', m.el)?.value; if (i != null && T[i]) $('#sp-a', m.el).value = Math.round(nz(po.total) * nz(T[i].pct)) / 100; }; $('#sp-t', m.el)?.addEventListener('change', set); set();
  $('#sp-ok', m.el).onclick = async () => { const a = Number($('#sp-a', m.el).value), f = $('#sp-f', m.el).files[0], ti = $('#sp-t', m.el)?.value; if (!(a > 0) || !f) return toast(L('اكتب المبلغ وارفع المستخلص الموقّع', 'Enter the amount and attach the signed statement'), true);
    if (!$('#sp-due', m.el).checked) return toast(L('الدفعة لسه مش مستحقة', 'The instalment is not due yet'), true);
    try { const path = (await attachFiles(r.project_no, 'subcon', [f], { kind: 'subcon_statement' }))[0];
      const { error } = await S.sb.from('subcon_payments').insert({ sc_id: r.id, po_id: po.id, project_no: r.project_no, term_idx: ti == null ? null : Number(ti), term_text: ti != null && T[ti] ? `${fmt(T[ti].pct, 2)}% ${T[ti].text || ''}` : null, amount: a, file_path: path, status: 'proc', note: $('#sp-n', m.el).value.trim() || null, by_name: myName() }); if (error) throw error;
      await notify(['procurement', 'dept:procurement'], `💰 ${r.sc_no} ${r.project_no}: ${L('طلب دفعة مقاول', 'sub-contractor payment request')} ${money(a)} — ${L('راجع ووافق', 'review and OK')}`, { project_no: r.project_no, kind: 'subcon_pay' });
      m.close(); toast('✔'); after && after(); } catch (e) { fail(e); } }; }
addProjTab('subcon', () => '👷 ' + L('مقاولين الباطن', 'Sub-contractors'), (el, code) => subconTab(el, code));
// procurement / CEO: requests and payment approvals
async function pageSubcon() {
  const [rs, ps] = await Promise.all([fetchAll(() => S.sb.from('subcon_requests').select('*').order('id', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('subcon_payments').select('*').in('status', ['proc', 'ceo']).order('id')).catch(() => [])]);
  const proc = can.proc() || procMgrOnly();
  $('#page').innerHTML = `<div class="page-head"><h1>👷 ${L('مقاولين الباطن', 'Sub-contractors')}</h1></div>
    ${ps.length ? `<div class="card"><h3 class="sec" style="margin-top:0">💰 ${L('طلبات دفعات', 'Payment requests')} (${ps.length})</h3><div id="sp-g"></div></div>` : ''}<div id="sc-g"></div>`;
  grid($('#sc-g'), { rows: rs, footer: false, onRow: r => openSubcon(r), cols: [{ key: 'sc_no', label: L('الرقم', 'No.'), f: r => `<b class="ltr">${esc(r.sc_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span> ${esc(pname(r.project_no))}` },
    { key: 'title', label: L('الشغل', 'Work') }, { key: 'progress', label: '%', num: true }, { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${SC_ST[r.status]?.[1]}">${esc(SC_ST[r.status]?.[0] || r.status)}</span>` }, { key: 'requested_by_name', label: L('طلبه', 'By') }] });
  if (ps.length) grid($('#sp-g'), { rows: ps, footer: true, cols: [{ key: 'project_no', label: L('المشروع', 'Project') }, { key: 'term_text', label: L('الدفعة', 'Instalment') }, { key: 'amount', label: L('المبلغ', 'Amount'), num: true, sum: true },
    { key: 'f', label: '📎', f: x => `<span class="link" data-spf="${esc(x.file_path)}">📎</span>` }, { key: 'status', label: L('الحالة', 'Status'), f: x => `<span class="pill ${SP_ST[x.status][1]}">${esc(SP_ST[x.status][0])}</span>` },
    { key: 'x', label: '', f: x => (x.status === 'proc' && proc) || (x.status === 'ceo' && isCEO()) ? `<button class="btn green sm" data-spok="${x.id}">✔ ${x.status === 'ceo' ? L('اعتماد — اصرف', 'Approve — pay') : 'OK'}</button> <button class="btn red sm" data-spno="${x.id}">✖</button>` : '' }] });
  $$('[data-spf]').forEach(a => a.onclick = () => downloadPath(a.dataset.spf));
  $$('[data-spno]').forEach(b => b.onclick = async () => { const n = await prompt2(L('سبب الرفض', 'Reason'), ''); if (!n) return; await S.sb.from('subcon_payments').update({ status: 'rejected', note: n }).eq('id', Number(b.dataset.spno)); pageSubcon(); });
  $$('[data-spok]').forEach(b => b.onclick = async () => { const x = ps.find(y => y.id === Number(b.dataset.spok));
    try { if (x.status === 'proc') { await S.sb.from('subcon_payments').update({ status: 'ceo', proc_by_name: myName(), proc_at: new Date().toISOString() }).eq('id', x.id); await notify(['ceo'], `💰 ${x.project_no}: ${L('دفعة مقاول باطن مستنية اعتمادك', 'sub-contractor payment waiting for you')} ${money(x.amount)}`, { project_no: x.project_no, kind: 'subcon_pay' }); }
      else { await accLoad(); const { data: po } = await S.sb.from('v_pos').select('*').eq('id', x.po_id).single(); await reloadSuppliers(); const sup = (S.suppliers || []).find(s => s.id === po.supplier_id) || {};
        let pt = ACC.partners.find(p => p.supplier_id === po.supplier_id); if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: po.supplier_name || 'Sub-contractor', kind: 'vendor', supplier_id: po.supplier_id, vat_no: sup.vat_no || null }).select().single(); if (error) throw error; ACC.partners.push(data); pt = data; }
        const vat = nz(po.vat_pct ?? 15), u = Math.round(nz(x.amount) / (1 + vat / 100) * 100) / 100, D = { move_type: 'in_invoice', partner_id: pt.id, project_no: x.project_no, ref: `${po.po_no} — ${x.term_text || 'Sub-contractor'}`, move_date: today(), lines: [{ label: `${po.po_no} — ${x.term_text || ''}`, account_id: (accBy('501000') || {}).id, qty: 1, price: u, tax: vat }] };
        const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'in_invoice' });
        const { data: mv, error } = await S.sb.from('acc_moves').insert({ name: nm, move_type: 'in_invoice', journal_id: ACC.jrn.find(j => j.type === 'purchase')?.id || null, move_date: D.move_date, due_date: D.move_date, partner_id: pt.id, project_no: x.project_no, ref: D.ref, lines: D.lines, amount_untaxed: u, amount_tax: Math.round((nz(x.amount) - u) * 100) / 100, amount_total: nz(x.amount), attachment: x.file_path, po_id: po.id, state: 'posted' }).select().single(); if (error) throw error;
        const { error: e2 } = await S.sb.from('acc_lines').insert(journalLines(D, false).map(l => ({ ...l, move_id: mv.id, line_date: D.move_date }))); if (e2) throw e2;
        await S.sb.from('subcon_payments').update({ status: 'approved', ceo_by_name: myName(), ceo_at: new Date().toISOString(), move_id: mv.id }).eq('id', x.id);
        await notify(['accountant', 'dept:accounts', 'pm'], `💰 ${x.project_no}: ${L('دفعة مقاول باطن اتعتمدت — مستحقة', 'sub-contractor payment approved — payable')} ${money(x.amount)} → ${po.supplier_name || ''}`, { project_no: x.project_no, kind: 'acc' }); }
      await logEvent({ pcode: x.project_no }, 'note', `💰 ${L('دفعة مقاول', 'sub-contractor payment')} ${money(x.amount)} — ${x.status === 'proc' ? 'OK ' + L('المشتريات', 'procurement') : L('اعتماد السي إي أو', 'CEO approval')} (${myName()})`);
      toast('✔'); refreshInbox(); pageSubcon(); } catch (e) { fail(e); } });
}
async function openSubcon(r) {
  const fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('job_id', -3000000 - r.id)).catch(() => []);
  const m = modal({ wide: true, title: `👷 ${r.sc_no} — ${r.project_no} — ${r.title}`, body: `<p>${esc(r.scope || '')}</p><p class="muted">${L('المدة', 'Duration')}: ${esc(r.duration || '—')} — ${esc(r.location || '')} — ${L('يبدأ', 'Start')}: ${esc(r.start_date || '—')}</p><div id="scf"></div>`,
    foot: `<button class="btn ghost" id="sc-ch">💬 Chat</button>${can.proc() && r.status === 'requested' ? `<button class="btn green" id="sc-pr">🛒 ${L('اعمل طلب شراء → أمر شراء', 'Raise the PR → PO')}</button>` : ''}` });
  if (fs.length) folderViewer($('#scf', m.el), fs.map(f => ({ ...f })), { title: L('ملفات الطلب', 'Request files'), zip: r.sc_no });
  $('#sc-ch', m.el).onclick = () => openChat({ type: 'subcon', id: r.id, title: `👷 ${r.sc_no} — ${r.title}`, pno: r.project_no, to: ['pm', 'procurement', 'dept:procurement'] });
  $('#sc-pr', m.el)?.addEventListener('click', () => { m.close(); prForm({ category: 'subcontract', dept: 'pm', project_no: r.project_no, note: `${r.sc_no} — ${r.title}`, after: async pr => { if (!pr) return; await S.sb.from('subcon_requests').update({ status: 'pr', pr_id: pr.id }).eq('id', r.id); } }, [{ item: r.title, spec: r.scope, unit: 'LS', qty: '1' }]); });
}
PAGES.subcon = { t: 'مقاولين الباطن', ico: '👷', r: () => pageSubcon(), g: 'proc' };
Object.assign(EN, { 'مقاولين الباطن': 'Sub-contractors', 'قايمة الأسعار': 'Price list' });
Object.assign(NOTICE_GO, { subcon: 'subcon', subcon_pay: 'subcon' }); Object.assign(NOTICE_MOD, { subcon: 'proc', subcon_pay: 'proc' });
// a released PO from a sub-contractor PR → the request becomes "PO" / "working" (on the PM screen)
{ const base = openPo; openPo = async function (id) { await base(id); try { const { data: p } = await S.sb.from('purchase_orders').select('id,pr_id,status,category').eq('id', id).maybeSingle();
      if (p?.pr_id) { const { data: sr } = await S.sb.from('subcon_requests').select('id,status,po_id').eq('pr_id', p.pr_id).maybeSingle(); if (sr && sr.po_id !== p.id) await S.sb.from('subcon_requests').update({ po_id: p.id, status: p.status === 'draft' ? 'po' : 'working' }).eq('id', sr.id);
        else if (sr && p.status !== 'draft' && sr.status === 'po') await S.sb.from('subcon_requests').update({ status: 'working' }).eq('id', sr.id); } } catch (e) { console.warn(e); } }; }

// ======================================================================
//  L1. English module: Arabic words left on English screens
// ======================================================================
Object.assign(EN, { 'صندوق الوارد': 'Inbox', 'الاعتمادات': 'Approvals', 'طلبات الموقع': 'Site requests', 'مقاولين الباطن': 'Sub-contractors', 'قايمة الأسعار': 'Price list', 'الإعدادات': 'Settings',
  'تغيير كلمة المرور': 'Change Password', 'تسجيل الخروج': 'Sign out', 'المستخدمين': 'Users', 'سجل التعديلات': 'Audit Log', 'الملفات': 'Folders', 'السجل': 'History', 'عروض الأسعار': 'Quotation', 'الاستيميشن': 'Estimation',
  'فواتير الموردين': 'Vendor bills', 'قيود اليومية': 'Journal entries', 'دليل الحسابات': 'Chart of accounts', 'العملاء والموردين': 'Customers & Vendors', 'طلبات الفواتير': 'Invoice requests', 'تحصيل الفواتير': 'Invoice collection',
  'الدفعات المحصّلة': 'Collected payments', 'رصيد البنك': 'Bank balance', 'البيمنت شيت': 'Payment sheet', 'حسابات العملاء': 'Customer accounts', 'حسابات الموردين': 'Vendor accounts', 'المدفوعات': 'Payments', 'لوحة الحسابات': 'Accounts dashboard',
  'مراكز التكلفة': 'Cost centres', 'التقارير المالية': 'Financial reports', 'مسير الرواتب': 'Payroll', 'مستحقات العمالة اليومية': 'Daily labour dues', 'الرسائل': 'Messages', 'المحادثات': 'Chats', 'مشاريع الجودة': 'QA projects' });

// ======================================================================
//  E1. RAFCO Mail (under Inbox): the company mailbox inside the ERP — folders, read, reply / reply all / forward, new mail (To/CC/BCC),
//      attachments, search, read / unread, flag, move, delete, signature, link a mail to a project
// ======================================================================
async function mailCall(a, body = {}) { const { data, error } = await S.sb.functions.invoke('mail', { body: { a, ...body } });
  if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) {} throw new Error(msg); } if (data?.error) throw new Error(data.error); return data; }
const MB = { folder: 'INBOX', page: 0, q: '', sel: null, folders: [] };
const fName = f => ({ '\\Inbox': 'Inbox', '\\Sent': 'Sent', '\\Drafts': 'Drafts', '\\Junk': 'Junk', '\\Trash': 'Trash', '\\Archive': 'Archive' }[f.special] || (f.path === 'INBOX' ? 'Inbox' : f.name));
const who = a => (a || []).map(x => x.name || x.address).join(', ');
async function pageMail() {
  $('#page').innerHTML = `<div class="page-head"><h1>✉ RAFCO Mail</h1><div class="grow"></div><span id="ml-acc" class="muted"></span></div><div id="ml"><div class="loading">…</div></div>`;
  let st; try { st = await mailCall('status'); } catch (e) { $('#ml').innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
  if (!st.linked) return mailSetup(st);
  $('#ml-acc').innerHTML = `${esc(st.email)} · <span class="link" id="ml-sig">✍ ${L('التوقيع', 'Signature')}</span> · <span class="link" id="ml-un">${L('فك الربط', 'Unlink')}</span>`;
  $('#ml-sig').onclick = () => { const m = modal({ title: '✍ Signature', body: `<textarea id="sg" rows="6" style="width:100%">${esc(st.signature || '')}</textarea>`, foot: `<button class="btn green" id="sg-ok">${L('حفظ', 'Save')}</button>` });
    $('#sg-ok', m.el).onclick = async () => { try { await mailCall('signature', { signature: $('#sg', m.el).value }); st.signature = $('#sg', m.el).value; m.close(); toast('✔'); } catch (e) { fail(e); } }; };
  $('#ml-un').onclick = async () => { if (await confirmBox(L('فك ربط الإيميل من البرنامج؟', 'Unlink the mailbox from the ERP?'))) { await mailCall('unlink'); pageMail(); } };
  S._mailSig = st.signature || ''; MB.selfAddr = st.email;
  $('#ml').innerHTML = `<div class="mail"><div class="mf" id="ml-f"></div><div class="ml"><div style="display:flex;gap:6px;padding:6px"><button class="btn green sm" id="ml-new">✉ New mail</button><input type="search" id="ml-q" placeholder="${L('بحث', 'Search')}" style="flex:1" value="${esc(MB.q)}"></div><div id="ml-l"></div></div><div class="mv" id="ml-v"><div class="empty">${L('اختار رسالة', 'Select a message')}</div></div></div>`;
  $('#ml-new').onclick = () => mailCompose({});
  $('#ml-q').addEventListener('keydown', e => { if (e.key === 'Enter') { MB.q = e.target.value.trim(); MB.page = 0; mailList(); } });
  await mailFolders(); await mailList();
}
function mailSetup(st) {
  $('#ml').innerHTML = `<div class="card" style="max-width:560px"><h3 class="sec" style="margin-top:0">🔗 ${L('اربط إيميل الشركة', 'Link your company e-mail')}</h3>
    <p class="muted">${L('مرة واحدة بس. الباسورد بتكتبه إنت، وبيتحفظ مشفّر على السيرفر ومحدش يقدر يشوفه.', 'Once only. You type your password; it is stored encrypted on the server and nobody can read it.')}</p>
    <div class="form-grid"><div class="field span2"><label>E-mail *</label><input id="ms-e" class="ltr" value="${esc(st.suggest || '')}" placeholder="name@rafcosteel-sa.com"></div><div class="field span2"><label>Password *</label><input id="ms-p" type="password" autocomplete="current-password"></div>
      <details class="span2"><summary class="muted">${L('إعدادات متقدمة', 'Advanced')}</summary><div class="form-grid"><div class="field"><label>IMAP</label><input id="ms-ih" class="ltr" value="${esc(st.defaults.imap_host)}"></div><div class="field"><label>Port</label><input id="ms-ip" value="${st.defaults.imap_port}"></div>
        <div class="field"><label>SMTP</label><input id="ms-sh" class="ltr" value="${esc(st.defaults.smtp_host)}"></div><div class="field"><label>Port</label><input id="ms-sp" value="${st.defaults.smtp_port}"></div></div></details></div>
    <button class="btn green" id="ms-ok">🔗 ${L('اربط', 'Link')}</button> <span class="muted" id="ms-st"></span></div>`;
  $('#ms-ok').onclick = async () => { const b = $('#ms-ok'); b.disabled = true; $('#ms-st').textContent = L('بيجرب الدخول…', 'Testing the login…');
    try { await mailCall('setup', { email: $('#ms-e').value.trim(), password: $('#ms-p').value, imap_host: $('#ms-ih').value.trim(), imap_port: Number($('#ms-ip').value), smtp_host: $('#ms-sh').value.trim(), smtp_port: Number($('#ms-sp').value) }); $('#ms-p').value = ''; toast(L('اتربط ✔', 'Linked ✔')); pageMail(); }
    catch (e) { $('#ms-st').textContent = '✖ ' + (/AUTH/.test(e.message) ? L('الإيميل أو الباسورد غلط', 'Wrong e-mail or password') : e.message); b.disabled = false; } };
}
async function mailFolders() { try { MB.folders = (await mailCall('folders')).folders || []; } catch (e) { MB.folders = [{ path: 'INBOX', name: 'Inbox', unseen: 0 }]; }
  const order = f => ['\\Inbox', '\\Sent', '\\Drafts', '\\Junk', '\\Trash'].indexOf(f.path === 'INBOX' ? '\\Inbox' : f.special) + 1 || 9;
  MB.folders.sort((a, b) => order(a) - order(b) || a.path.localeCompare(b.path));
  $('#ml-f').innerHTML = MB.folders.map(f => `<a data-mf="${esc(f.path)}" class="${f.path === MB.folder ? 'active' : ''}"><span>${esc(fName(f))}</span>${f.unseen ? `<b>${f.unseen}</b>` : ''}</a>`).join('');
  $$('[data-mf]').forEach(a => a.onclick = () => { MB.folder = a.dataset.mf; MB.page = 0; MB.q = ''; $('#ml-q').value = ''; $$('[data-mf]').forEach(x => x.classList.toggle('active', x === a)); mailList(); }); }
async function mailList() {
  const el = $('#ml-l'); el.innerHTML = '<div class="loading">…</div>';
  try { const r = await mailCall('list', { folder: MB.folder, page: MB.page, q: MB.q || undefined }); MB.items = r.items || [];
    el.innerHTML = MB.items.map(m => `<div class="mi ${m.seen ? '' : 'unread'}" data-mu="${m.uid}"><div style="display:flex;gap:6px"><b style="flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${esc(/sent/i.test(MB.folder) ? 'To: ' + who(m.to) : who(m.from))}</b><span class="muted" style="font-size:11px">${esc(dtShort(m.date))}</span></div>
      <div class="s">${m.flagged ? '🚩 ' : ''}${m.att ? '📎 ' : ''}${esc(m.subject || '(no subject)')}</div></div>`).join('') + `<div style="display:flex;justify-content:space-between;padding:6px">${MB.page ? '<span class="link" id="ml-pv">‹ ' + L('الأحدث', 'Newer') + '</span>' : '<span></span>'}<span class="muted">${r.total || 0}</span>${(MB.page + 1) * 50 < (r.total || 0) ? '<span class="link" id="ml-nx">' + L('الأقدم', 'Older') + ' ›</span>' : '<span></span>'}</div>`;
    $$('[data-mu]', el).forEach(d => d.onclick = () => { $$('.mi', el).forEach(x => x.classList.toggle('active', x === d)); d.classList.remove('unread'); mailOpen(Number(d.dataset.mu)); });
    $('#ml-pv')?.addEventListener('click', () => { MB.page--; mailList(); }); $('#ml-nx')?.addEventListener('click', () => { MB.page++; mailList(); });
  } catch (e) { el.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; } }
async function mailOpen(uid) {
  const v = $('#ml-v'); v.innerHTML = '<div class="loading">…</div>';
  try { const m = await mailCall('get', { folder: MB.folder, uid }); MB.sel = m;
    const projs = (S.projects || []).map(p => p.project_no);
    v.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px"><button class="btn ghost sm" data-ma="reply">↩ Reply</button><button class="btn ghost sm" data-ma="all">↩↩ Reply all</button><button class="btn ghost sm" data-ma="fwd">↪ Forward</button>
        <button class="btn ghost sm" data-ma="unread">✉ ${L('مش مقروء', 'Unread')}</button><button class="btn ghost sm" data-ma="flag">🚩 Flag</button><select id="mv-to"><option value="">${L('نقل لـ…', 'Move to…')}</option>${MB.folders.filter(f => f.path !== MB.folder).map(f => `<option value="${esc(f.path)}">${esc(fName(f))}</option>`).join('')}</select>
        <button class="btn red sm" data-ma="del">🗑</button><select id="mv-pj"><option value="">📁 ${L('اربط بمشروع', 'Link to project')}</option>${projs.map(p => `<option>${esc(p)}</option>`).join('')}</select></div>
      <h3 style="margin:4px 0">${esc(m.subject || '(no subject)')}</h3><div class="muted">From: <b>${esc(who(m.from))}</b> &lt;${esc((m.from[0] || {}).address || '')}&gt; — ${esc(dtShort(m.date))}<br>To: ${esc(who(m.to))}${m.cc?.length ? '<br>Cc: ' + esc(who(m.cc)) : ''}</div>
      ${m.attachments.filter(a => !a.inline).length ? `<div style="margin:8px 0">${m.attachments.filter(a => !a.inline).map(a => `<span class="pill gray link" data-at="${a.i}">📎 ${esc(a.name)} (${fmt(a.size / 1024, 0)} KB)</span>`).join(' ')}</div>` : ''}
      <iframe id="mv-b" sandbox="allow-popups" style="width:100%;height:60vh;border:1px solid var(--line);border-radius:6px;background:#fff"></iframe>`;
    $('#mv-b', v).srcdoc = m.html ? m.html : `<pre style="white-space:pre-wrap;font-family:Segoe UI,Arial">${esc(m.text || '')}</pre>`;
    $$('[data-at]', v).forEach(a => a.onclick = async () => { try { const x = await mailCall('att', { folder: MB.folder, uid, i: Number(a.dataset.at) }); const bl = new Blob([Uint8Array.from(atob(x.data), c => c.charCodeAt(0))], { type: x.type });
      const u = URL.createObjectURL(bl); const k = document.createElement('a'); k.href = u; k.download = x.name; document.body.appendChild(k); k.click(); k.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { fail(e); } });
    const act = async (a) => { try {
      if (a === 'reply' || a === 'all' || a === 'fwd') return mailCompose({ mode: a, src: m });
      if (a === 'unread') await mailCall('flag', { folder: MB.folder, uid, flag: 'seen', on: false });
      if (a === 'flag') await mailCall('flag', { folder: MB.folder, uid, flag: 'flagged', on: true });
      if (a === 'del') { if (!(await confirmBox(L('مسح الرسالة؟', 'Delete the message?')))) return; await mailCall('delete', { folder: MB.folder, uid }); v.innerHTML = ''; }
      toast('✔'); mailList(); mailFolders(); } catch (e) { fail(e); } };
    $$('[data-ma]', v).forEach(b => b.onclick = () => act(b.dataset.ma));
    $('#mv-to', v).onchange = async e => { if (!e.target.value) return; try { await mailCall('move', { folder: MB.folder, uid, to: e.target.value }); v.innerHTML = ''; mailList(); mailFolders(); } catch (x) { fail(x); } };
    $('#mv-pj', v).onchange = async e => { if (!e.target.value) return; await S.sb.from('mail_links').insert({ user_id: S.user.id, message_id: m.mid, project_no: e.target.value, subject: m.subject, direction: 'in', addr: (m.from[0] || {}).address || '' });
      await logEvent({ pcode: e.target.value }, 'note', `✉ ${m.subject} — ${who(m.from)}`); toast(L('اتربطت بالمشروع ✔', 'Linked to the project ✔')); };
  } catch (e) { v.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; } }
// compose: new / reply / reply all / forward — prepared, the user edits and presses Send himself
function mailCompose({ mode, src, to = '', subject = '', html = '', files = [], project_no = null, title } = {}) {
  const me = (MB.selfAddr || '').toLowerCase(), q = src ? `<br><br><div style="border-inline-start:2px solid #ccc;padding-inline-start:8px;color:#555">${L('في', 'On')} ${esc(dtShort(src.date))} ${esc(who(src.from))} ${L('كتب', 'wrote')}:<br>${src.html || esc(src.text || '').replace(/\n/g, '<br>')}</div>` : '';
  if (mode === 'reply') { to = (src.from[0] || {}).address || ''; subject = /^re:/i.test(src.subject) ? src.subject : 'Re: ' + src.subject; }
  if (mode === 'all') { to = [src.from[0]?.address, ...src.to.map(x => x.address)].filter(a => a && a.toLowerCase() !== me).join(', '); subject = /^re:/i.test(src.subject) ? src.subject : 'Re: ' + src.subject; }
  if (mode === 'fwd') { subject = /^fw/i.test(src.subject) ? src.subject : 'Fw: ' + src.subject; }
  const F = [...files];
  const m = modal({ wide: true, title: title || '✉ ' + (mode === 'fwd' ? 'Forward' : mode ? 'Reply' : 'New mail'), body: `<div class="form-grid"><div class="field span2"><label>To *</label><input id="mc-to" class="ltr" value="${esc(to)}"></div><div class="field"><label>Cc</label><input id="mc-cc" class="ltr" value="${esc(mode === 'all' ? src.cc.map(x => x.address).filter(a => a.toLowerCase() !== me).join(', ') : '')}"></div><div class="field"><label>Bcc</label><input id="mc-bcc" class="ltr"></div>
      <div class="field span2"><label>Subject</label><input id="mc-s" value="${esc(subject)}"></div></div>
      <div id="mc-b" contenteditable="true" dir="auto" style="min-height:220px;border:1px solid var(--line);border-radius:6px;padding:10px;background:#fff">${html}<br>${S._mailSig ? '<div>--<br>' + esc(S._mailSig).replace(/\n/g, '<br>') + '</div>' : ''}${q}</div>
      <div style="margin-top:6px"><label class="btn ghost sm">📎 ${L('إرفاق', 'Attach')}<input type="file" id="mc-f" multiple hidden></label> <span id="mc-fl"></span></div>`, foot: `<button class="btn green" id="mc-go">📤 Send</button>` });
  const drawF = () => { $('#mc-fl', m.el).innerHTML = F.map((f, i) => `<span class="pill gray">📎 ${esc(f.name)} <span class="x" data-fx="${i}">✕</span></span>`).join(' '); $$('[data-fx]', m.el).forEach(x => x.onclick = () => { F.splice(Number(x.dataset.fx), 1); drawF(); }); }; drawF();
  $('#mc-f', m.el).onchange = e => { F.push(...e.target.files); drawF(); };
  $('#mc-go', m.el).onclick = async () => { const to2 = $('#mc-to', m.el).value.split(/[,;]/).map(s => s.trim()).filter(Boolean); if (!to2.length) return toast(L('اكتب المرسل إليه', 'Enter the recipient'), true);
    const b = $('#mc-go', m.el); b.disabled = true; b.textContent = L('بيبعت…', 'Sending…');
    try { const atts = []; for (const f of F) atts.push({ name: f.name, type: f.type, data: await toB64(f) });
      if (mode === 'fwd') for (const a of src.attachments.filter(x => !x.inline)) { const x = await mailCall('att', { folder: MB.folder, uid: src.uid, i: a.i }); atts.push({ name: x.name, type: x.type, data: x.data }); }
      const r = await mailCall('send', { to: to2, cc: $('#mc-cc', m.el).value.split(/[,;]/).map(s => s.trim()).filter(Boolean), bcc: $('#mc-bcc', m.el).value.split(/[,;]/).map(s => s.trim()).filter(Boolean), subject: $('#mc-s', m.el).value, html: $('#mc-b', m.el).innerHTML,
        in_reply_to: src && mode !== 'fwd' ? src.mid : undefined, references: src && mode !== 'fwd' ? [].concat(src.references || [], src.mid || []).filter(Boolean) : undefined, attachments: atts, project_no: project_no || undefined });
      if (project_no) await logEvent({ pcode: project_no }, 'note', `✉ ${L('اتبعت', 'sent')}: ${$('#mc-s', m.el).value} → ${to2.join(', ')}`);
      m.close(); toast(L('اتبعت ✔', 'Sent ✔')); if ($('#ml-l')) { mailList(); mailFolders(); } return r; } catch (e) { fail(e); b.disabled = false; b.textContent = '📤 Send'; } };
  return m;
}
PAGES.mail = { t: 'RAFCO Mail', ico: '✉', r: () => pageMail(), g: 'home' };
{ const base = buildNav; buildNav = function () { base(); const ib = $('#nav-links a[data-p="inbox"]'), ml = $('#nav-links a[data-p="mail"]'); if (ib && ml) ib.after(ml); else if (ib && !ml) { ib.insertAdjacentHTML('afterend', `<a data-p="mail" class="${S.page === 'mail' ? 'active' : ''}"><span class="ico">✉</span><span class="t">RAFCO Mail</span></a>`); $('#nav-links a[data-p="mail"]').onclick = () => go('mail'); } }; }

// ======================================================================
//  E2. Sales "Send to client": the quotation as a PDF — Reply on the client's project mail, or a New e-mail — prepared, not sent
// ======================================================================
async function sendToClient(r) {
  const { data: d } = await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
  if (!d?.pdf_path) return toast(L('مفيش PDF للكوتيشن — بيتعمل من برنامج الكمبيوتر (الإصدار) أول ما يتفتح', 'No quotation PDF yet — it is made by the desktop program on release'), true);
  let st; try { st = await mailCall('status'); } catch (e) { return fail(e); } if (!st.linked) { toast(L('اربط إيميلك الأول من RAFCO Mail', 'Link your e-mail first in RAFCO Mail'), true); return go('mail'); }
  MB.selfAddr = st.email; S._mailSig = st.signature || '';
  const client = (S.clients || []).find(c => c.id === r.client_id) || {}, email = client.email || '';
  const { blob } = await getBlob(d.pdf_path); const pdf = new File([blob], `RAFCO_Quotation_${r.pcode}_Rev${revS(d.rev)}.pdf`, { type: 'application/pdf' });
  const m = modal({ title: `📤 Send to client — ${r.pcode} — Rev${revS(d.rev)}`, body: `<p>${L('الكوتيشن هيتبعت PDF', 'The quotation goes as a PDF')}: <b class="ltr">${esc(pdf.name)}</b></p><div class="field"><label>${L('إيميل العميل', 'Client e-mail')}</label><input id="sc-e" class="ltr" value="${esc(email)}"></div>
      <div class="chks col"><label class="chk"><input type="radio" name="sc-m" value="reply" checked> ↩ ${L('Reply على إيميل قديم للعميل عن المشروع', 'Reply on an earlier client mail about the project')}</label><label class="chk"><input type="radio" name="sc-m" value="new"> ✉ ${L('إيميل جديد', 'New e-mail')}</label></div><div id="sc-th"></div>`, foot: `<button class="btn green" id="sc-go">${L('جهّز الإيميل ›', 'Prepare the e-mail ›')}</button>` });
  let th = [];
  const load = async () => { const e = $('#sc-e', m.el).value.trim(); if (!e || $('[name="sc-m"]:checked', m.el).value !== 'reply') return $('#sc-th', m.el).innerHTML = '';
    $('#sc-th', m.el).innerHTML = '<div class="loading">…</div>'; try { th = (await mailCall('thread', { address: e, words: `${r.pcode} ${r.project_name || ''}` })).items || [];
      $('#sc-th', m.el).innerHTML = th.length ? th.map((x, i) => `<label class="chk"><input type="radio" name="sc-t" value="${i}" ${i ? '' : 'checked'}> <b>${esc(x.subject || '(no subject)')}</b> <span class="muted">${esc(dtShort(x.date))} — ${esc(x.folder === 'INBOX' ? who(x.from) : 'To: ' + who(x.to))}</span></label>`).join('<br>') : `<div class="muted">${L('مفيش إيميلات من العميل ده — اختار إيميل جديد', 'No mails from this client — choose a new e-mail')}</div>`; } catch (er) { $('#sc-th', m.el).innerHTML = `<div class="msg err">${esc(er.message)}</div>`; } };
  $$('[name="sc-m"]', m.el).forEach(x => x.onchange = load); $('#sc-e', m.el).onchange = load; load();
  $('#sc-go', m.el).onclick = async () => { const to = $('#sc-e', m.el).value.trim(), mode = $('[name="sc-m"]:checked', m.el).value, ti = Number($('[name="sc-t"]:checked', m.el)?.value);
    const body = `Dear ${esc(client.contact_person || 'Sir')},<br><br>Please find attached our quotation <b>RAFCO_Quotation_${esc(r.pcode)} Rev${revS(d.rev)}</b> for <b>${esc(r.project_name || '')}</b>.<br>We remain at your disposal for any clarification.<br><br>Best regards,`;
    m.close();
    if (mode === 'reply' && th[ti]) { MB.folder = th[ti].folder; const src = await mailCall('get', { folder: th[ti].folder, uid: th[ti].uid, peek: true }); mailCompose({ mode: 'reply', src, html: body, files: [pdf], project_no: r.pcode, title: `↩ Reply — ${r.pcode}` }); if (to) setTimeout(() => { const i = $('#mc-to'); if (i && !i.value) i.value = to; }, 50); }
    else mailCompose({ to, subject: `RAFCO Quotation ${r.pcode} Rev${revS(d.rev)} — ${r.project_name || ''}`, html: body, files: [pdf], project_no: r.pcode, title: `✉ New — ${r.pcode}` });
    await S.sb.from('quote_docs').update({ status: 'sent' }).eq('id', d.id); };
}
{ const base = wireFlow; wireFlow = function (r) { base(r); const b = $('[data-fa="sent"]'); if (b && can.sales()) b.insertAdjacentHTML('beforebegin', `<button class="btn green" data-fa="mail_client">✉ Send to client</button>`); const mb = $('[data-fa="mail_client"]'); if (mb) mb.onclick = () => sendToClient(r); }; }
