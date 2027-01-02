/* RAFCO ERP — round 10 (v2.9.0). Loads last (after r11.js / ocr.js). Overrides by reassignment, like the earlier rounds. */
'use strict';

// ======================================================================
//  P1. purchase orders: 2-step approval (procurement manager → CEO from 5,000), procurement gate per project,
//      CEO "allow release", substitutions waiting for the PM, chat on drafts, store/site context = receive + PDF only
// ======================================================================
PO_LIM = null;
poLimit = async function () { if (PO_LIM == null) { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'po_limits').maybeSingle(); PO_LIM = Number(data?.value?.ceo) || 5000; } return PO_LIM; };
const procMgrOnly = () => headOf('procurement');
// categories that never wait for the PM to open procurement (store, maintenance, tools, RAFCO 1001, rentals)
// the gate is the PM's "Procurement" stage order of the project (Start this stage = open procurement)
// the step a draft is waiting for: gate → substitution → procurement manager → CEO
// is there an active procurement manager account? (until there is, the CEO also does step 1)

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
      ${rc.map((r, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(r.rcv_date || '')}</td><td class="ltr">${esc(r.dn_no || '')}</td><td class="ltr">${(r.lines || []).map(l => `${esc(l.code || l.descr || '')} × ${fmt(l.qty)}`).join('، ')}</td><td>${esc(r.by_name || '')}${r.site ? ' 🏗' : ''}</td><td>${r.dn_path ? `<span class="link" data-dnp="${esc(r.dn_path)}">🚚 DN</span>${drvA(r.dn_path)}` : ''}</td></tr>`).join('') || `<tr><td colspan="6" class="muted">—</td></tr>`}</tbody></table></div>`);
    $$('[data-dnp]').forEach(a => a.onclick = () => downloadPath(a.dataset.dnp));
    // substitutions on this PO (waiting / approved / rejected)
    const subs = await fetchAll(() => S.sb.from('po_lines').select('*').eq('po_id', id).not('sub_status', 'is', null)).catch(() => []);
    if (box && subs.length) box.insertAdjacentHTML('afterend', `<div class="card" style="margin:6px 0"><b>⇄ ${L('تبديل أصناف', 'Substituted items')}</b><ul class="flist">${subs.map(l => `<li><span class="ltr">${esc(l.sub_from || '')}</span> → <b class="ltr">${esc(l.descr || l.code || '')}</b> — ${esc(l.sub_reason || '')} ${SUB_PILL(l.sub_status)}${l.sub_note ? ' — ' + esc(l.sub_note) : ''}</li>`).join('')}</ul></div>`);
    // multiple supplier invoices + payment terms (procurement side)
    if (!PO_RECV_CTX.includes(from)) await poInvoicesBox(p);
  }; }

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

// ======================================================================
//  P2. PO payment-terms lines (% + condition, total 100 %) and several supplier invoices per PO while it is open
// ======================================================================
// round 12: when each instalment becomes due (event + days, or a fixed date); old terms are read from their text
function termOn(t) {
  const tx = String(t?.text || ''); const dm = tx.match(/(\d+)\s*(?:days?|يوم)/i);
  const on = t?.on || (/advance|down\s*pay|مقدم/i.test(tx) ? 'po' : /deliver|receipt|arrival|توريد|استلام|وصول/i.test(tx) ? 'receipt' : 'invoice');
  return { on, days: t?.days != null ? Number(t.days) || 0 : dm ? Number(dm[1]) : 0, date: t?.date || null };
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
      ${v.path ? ` — <span class="link" id="vr-iv">🧾 ${L('ملف الفاتورة', 'Invoice file')}</span>${drvA(v.path)}` : ''} ${p.dn_path ? ` — <span class="link" id="vr-dn">🚚 ${L('إشعار التسليم', 'Delivery note')}</span>${drvA(p.dn_path)}` : ''} — <span class="link" id="vr-po">📄 ${L('أمر الشراء', 'PO')}</span></p>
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
  $('#vr-ok', m.el).onclick = async () => { if (!(await poMatchCheck(p.id, v.amount))) return; $('#vr-ok', m.el).disabled = true;
    try {
      let pt = ACC.partners.find(x => x.supplier_id === p.supplier_id) || ACC.partners.find(x => x.name.toLowerCase() === String(p.supplier_name || '').toLowerCase());
      if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: p.supplier_name || 'Supplier', kind: 'vendor', supplier_id: p.supplier_id, vat_no: sup.vat_no || null }).select().single(); if (error) throw error; ACC.partners.push(data); pt = data; }
      const acc = (accBy('501000') || {}).id, r2 = x => Math.round(x * 100) / 100;
      const D = { move_type: 'in_invoice', partner_id: pt.id, project_no: p.project_no || null, ref: `${p.po_no} / ${v.inv_no}`, move_date: v.inv_date || today(),
        lines: [{ label: `${p.po_no}${t ? ' — ' + fmt(t.pct, 2) + '% ' + (t.text || '') : ''}`, account_id: acc, qty: 1, price: Math.round(nz(v.amount) / (1 + vat / 100) * 1e6) / 1e6, tax: vat }] };
      const u = r2(D.lines[0].price), tx = r2(nz(v.amount) - u);
      const due = new Date(D.move_date); due.setDate(due.getDate() + nz(p.due_days)); D.due_date = due.toYMD();
      D.amount_tax = tx;   // the tax left after the net, so the payable is exactly the supplier's figure
      const jl = journalLines(D, false);
      const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'in_invoice' });
      const mv = await accPost({ name: nm, move_type: 'in_invoice', journal_id: ACC.jrn.find(j => j.type === 'purchase')?.id || null, move_date: D.move_date, due_date: D.due_date, partner_id: pt.id,
        project_no: D.project_no, ref: D.ref, lines: D.lines, amount_untaxed: u, amount_tax: tx, amount_total: r2(u + tx), attachment: v.path || null, po_id: p.id, state: 'posted' }, jl.map(l => ({ ...l, line_date: D.move_date })));
      await S.sb.from('po_invoices').update({ status: 'approved', move_id: mv.id, note: $('#vr-n', m.el).value.trim() || null }).eq('id', v.id);
      await S.sb.from('purchase_orders').update({ invoice_move_id: mv.id }).eq('id', p.id); await poInvSync(p.id);
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد اتعتمدت', 'supplier invoice approved')} ${v.inv_no} → ${nm} — ${L('مستحقة', 'due')} ${D.due_date}`);
      m.close(); toast(`✔ ${nm} — ${L('المورد ليه رصيد مستحق', 'the supplier now has a payable balance')}`); refreshInbox(); go(S.page);
    } catch (e) { fail(e); $('#vr-ok', m.el).disabled = false; } };
};

// procurement PO list: supplier-invoice column + "invoice not uploaded" filter (received POs without an invoice)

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
// the approver is told only when the draft is really at his step
poNotifyApprover = async function (po, need, net) {
  const st = await poStep({ ...po, subtotal: net }); if (st.k === 'gate') return notify(['procurement', 'dept:procurement'], `⏸ ${po.po_no} ${po.project_no || ''}: ${STEP_TXT.gate}`, { project_no: po.project_no, kind: 'po', ref: po.id });
  if (st.k !== 'proc') return;
  await notify(['dept:procurement'].concat(await hasProcMgr() ? [] : ['ceo']), `✍ ${po.po_no} ${po.project_no || ''}: ${L('أمر شراء Draft مستني اعتمادك', 'draft PO waiting for your approval')} — ${money(net)} SAR`, { project_no: po.project_no, kind: 'po', ref: po.id });
};
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base();
    try { if (hasR(['pm']) || isAdm()) { const ls = await fetchAll(() => S.sb.from('po_lines').select('po_id,descr,sub_from,purchase_orders!inner(po_no,project_no)').eq('sub_status', 'pending')).catch(() => []);
        const seen = new Set(); ls.forEach(l => { if (seen.has(l.po_id)) return; seen.add(l.po_id); out.items.push(['pm', l.purchase_orders?.project_no, `⇄ ${l.purchase_orders?.po_no}: ${L('تبديل صنف مستني موافقتك', 'item substitution waiting for you')} — ${l.sub_from} → ${l.descr}`, 'po_sub', l.po_id]); });
        out.pm = out.items.filter(i => i[0] === 'pm').length; } } catch (e) { console.warn(e); }
    return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'po_sub') return subReview(it[4]);
    if (it[3] === 'notice') { const { data: n } = await S.sb.from('notices').select('kind,ref').eq('id', it[4]).maybeSingle(); if (n?.kind === 'po_sub' && n.ref) { await S.sb.from('notices').update({ done: true, done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', it[4]); return subReview(Number(n.ref)); } }
    return ob(it); }; }
NOTICE_GO.po_sub = 'pmprojects'; 
// ======================================================================
//  P4. price list: last price kept automatically from every PO (server trigger) + Excel upload
// ======================================================================
PAGES.price_list = { t: 'قايمة الأسعار', ico: '💲', r: () => pagePriceList(), g: 'proc' };

// PM: "Start" on the Procurement stage = open procurement for the project (the gate for releasing its POs)

// ======================================================================
//  P5. PR: "something close in stock" → qty + Use it / Don't use (the requester decides; marked "substitute from stock")
// ======================================================================
document.addEventListener('click', e => { const b = e.target.closest?.('[data-nr]'); if (!b) return; const l = PRL[b.dataset.nr]; if (!l) return;
  if (b.dataset.act === 'use') { l._useNear = l._nearRow; l._noNear = false; }
  else if (b.dataset.act === 'no') { l._noNear = true; l._useNear = null; const q = b.closest('tr')?.querySelector('[data-k="qty"]'); setTimeout(() => q?.dispatchEvent(new Event('input')), 0); }
  else if (b.dataset.act === 'undo') { l._noNear = false; l._useNear = null; } }, true);

// ======================================================================
//  P6. PR form: project + requesting dept come from where it was opened (read-only); fasteners → "use the bolt list"
// ======================================================================

// ======================================================================
//  P7. paint library: attach the data sheet (PDF) → RAFCO AI fills the specs; paint systems (primer + mid + top) → paint PR
// ======================================================================
{ const base = aiRead; aiRead = async function (kind, items, hint) {   // + text files (Excel / CSV converted on the device)
    const txt = items.filter(x => /^text\//.test(x.blob.type || '') || /\.(txt|csv)$/i.test(x.name)); if (!txt.length) return base(kind, items, hint);
    const files = [];
    for (const x of items) { const type = /^text\//.test(x.blob.type || '') || /\.(txt|csv)$/i.test(x.name) ? 'text/plain' : mimeOf(x.name, x.blob.type); if (!/pdf|image\/|text\/plain/.test(type)) continue;
      files.push({ name: x.name, type, data: type === 'text/plain' ? btoa(unescape(encodeURIComponent(await x.blob.text()))) : await toB64(x.blob) }); }
    const { data, error } = await S.sb.functions.invoke('ai-read', { body: { kind, files, hint } });
    if (error) throw new Error(await aiReadErr(error));
    if (data?.error) throw new Error(data.error); return data?.result || { found: false }; }; }
// paint PR: pick a paint system → the coats fill in; litres from rate (or DFT + solids when there is no rate)

// ======================================================================
//  F1. folder viewer: browse a set of files as folders (paths from folder uploads), double-click to open, download (zip), Drive link
// ======================================================================
const OPENABLE = /\.(pdf|png|jpe?g|gif|webp|svg|txt|csv|html?)$/i;
async function openFileRow(row) {   // view in the app when the browser can show it, otherwise download (opens with the PC program)
  const nm = row.name.split('/').pop(), box = dlBox(nm);
  try { const b = await fileBlob(row, (g, t) => box.set(g, t));
    if (OPENABLE.test(nm)) { const t = /\.pdf$/i.test(nm) ? 'application/pdf' : b.type; const u = URL.createObjectURL(new Blob([b], { type: t })); const w = window.open(u, '_blank'); if (!w) { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.click(); } setTimeout(() => URL.revokeObjectURL(u), 300000); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nm; document.body.appendChild(a); a.click(); a.remove(); }
  } catch (e) { fail(e); } finally { box.close(); } }
// rows: [{name:'A/B/x.pdf', path|drive_id, created_at, uploaded_by_name, isNew}] ; opt: {title, zip, drive, fileLinks, newSince}
// opt.drive: the Drive folder address, or a function that gets it from the server; opt.fileLinks: "Drive" beside every file
// Drive links in the order's Folders tab (folder button + a link beside every file). The button needs the
// "folder" action in the server function drive-files; it answers with Drive's plain list of that one folder.
const DRIVE_LINKS = true;
const _drvFolder = {};
function driveFolderUrl(pcode, folder, job) {   // asked once per folder; an error is not kept, so opening the folder again tries again
  const k = pcode + '/' + folder + (job ? '/' + job : ''); if (_drvFolder[k]) return _drvFolder[k];
  return _drvFolder[k] = (async () => { const r = await fnFetch(`a=folder&pcode=${encodeURIComponent(pcode)}&folder=${encodeURIComponent(folder)}${job ? '&job=' + job : ''}${drvOnPc() ? '&names=1' : ''}`); const j = await r.json().catch(() => ({}));
    if (!r.ok || !/^https:\/\/drive\.google\.com\//.test(j.url || '')) throw new Error(j.error || 'Drive ' + r.status); if (Array.isArray(j.names)) drvNames[j.url] = j.names; return j.url; })().catch(e => { delete _drvFolder[k]; throw e; });
}
function folderViewer(el, rows, opt = {}) {
  el._fv = opt;
  rows = rows.filter(r => !isJunk(r));
  let cwd = opt.start || '', drv = typeof opt.drive === 'string' ? opt.drive : null, drvWhy = '';
  const drvBtn = () => !opt.drive ? '' : drv ? `<a class="btn ghost sm" data-fv="drive" href="${esc(drv)}" target="_blank" rel="noopener">🔗 Google Drive</a>`
    : `<button class="btn ghost sm" data-fv="drive" disabled title="${esc(drvWhy || L('بيجيب لينك الفولدر…', 'Getting the folder link…'))}">🔗 Google Drive</button>`;
  const draw = () => {
    const pre = cwd ? cwd + '/' : '', inDir = rows.filter(r => r.name.startsWith(pre));
    const dirs = [...new Set(inDir.map(r => r.name.slice(pre.length)).filter(n => n.includes('/')).map(n => n.split('/')[0]))].sort();
    const files = inDir.filter(r => !r.name.slice(pre.length).includes('/'));
    const isNew = r => opt.isNew ? opt.isNew(r) : !!(opt.newSince && String(r.created_at || '') > opt.newSince);
    const crumbs = [''].concat(cwd ? cwd.split('/') : []);
    el.innerHTML = `<div class="fv"><div class="fv-h"><span class="fv-crumbs">${crumbs.map((c, i) => `<span class="link" data-cd="${esc(crumbs.slice(1, i + 1).join('/'))}">${i ? esc(c) : '📁 ' + esc(opt.title || L('الملفات', 'Files'))}</span>`).join(' / ')}</span><div class="grow"></div>
        ${inDir.length ? `<button class="btn green sm" data-fv="zip" title="${L('كل الملفات اللي هنا وفي الفولدرات اللي جواه، في ملف ZIP واحد. الملف المرفوع أكتر من مرة بينزل مرة واحدة', 'All files here and in the folders inside, in one ZIP. A file uploaded several times is taken once')}">${allLabel(zipList(inDir).length)}${cwd ? ' — ' + esc(cwd.split('/').pop()) : ''}</button>` : ''}
        ${drvBtn()}</div>
      <div class="fv-list">${!dirs.length && !files.length ? `<div class="muted" style="padding:10px">${L('فاضي', 'Empty')}</div>` : ''}
        ${dirs.map(d => { const n = rows.filter(r => r.name.startsWith(pre + d + '/')); return `<div class="fv-i dir" data-dir="${esc(d)}">📁 <b>${esc(d)}</b> <span class="muted">${n.length}</span>${n.some(isNew) ? ' <span class="pill ret">New</span>' : ''}</div>`; }).join('')}
        ${files.map(r => `<div class="fv-i file" data-f="${rows.indexOf(r)}" title="${L('دبل كليك يفتح الملف', 'Double-click to open')}">${/\.pdf$/i.test(r.name) ? '📕' : /\.(xlsx?|csv)$/i.test(r.name) ? '📗' : /\.(docx?)$/i.test(r.name) ? '📘' : /\.(dwg|dxf|ifc|db1)$/i.test(r.name) ? '📐' : /\.(png|jpe?g|gif|webp)$/i.test(r.name) ? '🖼' : '📄'} <span class="ltr">${esc(r.name.slice(pre.length))}</span>${teklaTag(r)}
          ${isNew(r) ? '<span class="pill ret">New</span>' : ''} <span class="muted">${esc(r.uploaded_by_name || r.by || '')} ${esc(String(r.created_at || r.at || '').slice(0, 10))}</span><span class="grow"></span>${opt.fileLinks !== false && DRIVE_LINKS && driveUrl(r.path || fileRef(r)) ? `<a class="link drv-l" data-drv href="${esc(driveUrl(r.path || fileRef(r)))}" target="_blank" rel="noopener" title="${L('افتح الملف في Google Drive من غير تنزيل', 'Open the file in Google Drive without downloading')}">🔗 Drive</a> &nbsp; ` : ''}<span class="link" data-dl="${rows.indexOf(r)}">⬇</span></div>`).join('')}</div></div>`;
    $$('[data-cd]', el).forEach(a => a.onclick = () => { cwd = a.dataset.cd; draw(); });
    $$('[data-dir]', el).forEach(a => { a.ondblclick = a.onclick = () => { cwd = pre + a.dataset.dir; draw(); }; });
    $$('[data-f]', el).forEach(a => a.ondblclick = () => openFileRow(rows[Number(a.dataset.f)]));
    $$('[data-dl]', el).forEach(a => a.onclick = e => { e.stopPropagation(); const r = rows[Number(a.dataset.dl)]; downloadPath(r.path || fileRef(r), r.name.split('/').pop()); });
    wireAll($('[data-fv="zip"]', el), () => inDir.map(r => ({ ...r, name: r.name.slice(pre.length) })), () => `${(opt.zip || 'files')}${cwd ? '_' + cwd.replace(/\//g, '_') : ''}.zip`);
    $$('[data-drv]', el).forEach(a => a.ondblclick = e => e.stopPropagation());
  };
  draw();
  if (typeof opt.drive === 'function') opt.drive().then(u => { drv = u; }, e => { drvWhy = e.message; }).then(() => { const b = $('[data-fv="drive"]', el); if (b && el._fv === opt) b.outerHTML = drvBtn(); });
}
// a file input that takes a whole folder (sub-folders kept) — plus the usual single-file picker
const folderInput = (attrs = '') => `<input type="file" webkitdirectory directory multiple ${attrs}>`;

// ======================================================================
//  E1. engineers (design / detailing): Accept starts a working-hours timer (Sat–Thu 8–17 minus 12–13, Riyadh),
//      Finished stops it and opens the uploads; actual hours are automatic; one running job per engineer;
//      the manager can pause / resume and add estimated hours (logged); uploads by folder; review shows the folders
// ======================================================================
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
      // 2.19: design files — a whole folder (sub-folders kept) AND/OR separate files, side by side
      const sub = $(`[data-up="submission"]`, bg); if (sub) { sub.setAttribute('webkitdirectory', ''); sub.removeAttribute('multiple');
        const fld = sub.closest('.field'), lb = fld?.querySelector('label'); if (lb) lb.textContent = L('ملفات التصميم (رسومات، Calc note…) — فولدر كامل أو ملفات', 'Design files (drawings, calc note…) — a whole folder or files');
        sub.insertAdjacentHTML('beforebegin', `<div class="muted" style="font-size:12px">📁 ${L('فولدر', 'Folder')}</div>`);
        sub.insertAdjacentHTML('afterend', `<div class="muted" style="font-size:12px;margin-top:6px">📄 ${L('ملفات', 'Files')}</div><input type="file" data-up="submission" data-up2="1" multiple>`);
        const f2 = $('[data-up2]', fld); if (f2) f2.onchange = () => {}; }
      // submit: hours automatic (no typing), weight check first
      const sb = $('#oj-sub', foot); if (sb) { const nb = sb.cloneNode(true); sb.replaceWith(nb);
        nb.onclick = async () => {
          if (stage === 'detailing' && j.part === 'erec' && typeof erecSubmitCheck === 'function' && !(await erecSubmitCheck(j, bg))) return;
          if (stage === 'detailing' && j.part !== 'erec') { const fs = await jobFiles(j.id); if (!fs.some(f => f.kind === 'bolt_list') && !$('[data-up="bolt_list"]', bg)?.files.length) return toast(L('لازم ترفع البولت ليست (Bolt List) قبل ما تسلّم', 'Upload the Bolt List before submitting'), true);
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
// assembly vs part list weight

// ======================================================================
//  S1. sales: folder attach + BOQ read by RAFCO AI (stored on the order for the estimation BOQ tab)
// ======================================================================
document.addEventListener('change', e => { if (e.target?.id === 'q-dir') { const n = e.target.files.length, d = n ? (e.target.files[0].webkitRelativePath || '').split('/')[0] : ''; const s = $('#q-dirn'); if (s) s.textContent = n ? `📁 ${d} — ${n} ${L('ملف', 'files')}` : ''; } });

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
  // the folder the program made on the company Drive; if the files are not there, the link the salesman typed on the order
  const DF = { client: 'rfq', quote: 'quotation', contract: 'contract' };
  const typed = /^https?:\/\//i.test(r.drive_link || '') ? r.drive_link : null;   // typed by hand: only a web address becomes a link
  const drive = (k, rs) => !DRIVE_LINKS ? typed : rs.some(x => String(x.path).startsWith('gdrive:')) ? () => driveFolderUrl(r.pcode, DF[k]) : k === 'client' ? typed : null;
  B.innerHTML = `<div class="fv-tiles">${F.map(([k, t, rs]) => `<div class="card fv-tile" data-fk="${k}"><b>${t}</b><div class="muted">${rs.length} ${L('ملف', 'files')}${k === 'client' && rs.some(x => /^Rev\d+\//.test(x.name)) ? ' · Rev' : ''}</div></div>`).join('')}</div>
    ${canUp ? `<div style="margin:8px 0;display:flex;gap:8px;flex-wrap:wrap"><label class="btn ghost sm">⬆ ${L('رفع ملفات للعميل', 'Upload client files')}<input type="file" id="fv-up" multiple hidden></label><label class="btn ghost sm">📁 Attach folder<input type="file" id="fv-upd" webkitdirectory directory multiple hidden></label></div>` : ''}<div id="fv-b"></div>`;
  const open = k => { const [, t, rs] = F.find(x => x[0] === k); $$('.fv-tile', B).forEach(x => x.classList.toggle('active', x.dataset.fk === k));
    const lastRev = Math.max(0, ...client.map(x => Number((x.name.match(/^Rev(\d+)\//) || [])[1]) || 0));
    folderViewer($('#fv-b', B), rs, { title: t.replace(/^\S+\s/, ''), zip: `${r.pcode}_${k}`, drive: drive(k, rs), fileLinks: DRIVE_LINKS, isNew: k === 'client' && lastRev ? x => x.name.startsWith('Rev' + String(lastRev).padStart(2, '0') + '/') : null }); };
  $$('.fv-tile', B).forEach(x => { x.onclick = () => open(x.dataset.fk); x.ondblclick = () => open(x.dataset.fk); });
  open('client');
  const up = async fs => { if (!fs.length) return; toast(L('جاري الرفع…', 'Uploading…')); try { await attachFiles(r.pcode, 'rfq', fs, { kind: 'client' }); toast('✔'); rfqFolders(B, r, canUp); } catch (e) { fail(e); } };
  $('#fv-up', B)?.addEventListener('change', e => up([...e.target.files])); $('#fv-upd', B)?.addEventListener('change', e => up([...e.target.files]));
}
// "Client asked for revision": the revised files go to Client Files/RevNN (marked New for the estimator)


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
        ${ed ? `<label class="btn ghost sm">⬆ ${L('رفع / قراءة BOQ', 'Upload / read BOQ')}<input type="file" id="bq-up" accept=".xlsx,.xls,.csv,.pdf,.doc,.docx,.rtf,.odt,image/*" hidden></label><button class="btn ghost sm" id="bq-add">+ ${L('بند', 'Item')}</button><button class="btn green sm" id="bq-save">${L('حفظ', 'Save')}</button>` : ''}</div>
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
  // any kind of file: aiPack (ai_files.js) turns each one into what the AI reads and names what it could not read
  const ok = all.filter(x => !/^(desktop\.ini|thumbs\.db)$|\.(bak|dwl2?|log|shx|ctb)$/i.test(x.name)), out = []; let tot = 0;
  for (const f of ok) { if (out.length >= 25 || nz(f.size) > 80 * 1048576 || tot + nz(f.size) > maxMB * 1048576 * 4) continue; try { const { blob } = await getBlob(f.path); tot += blob.size; out.push({ blob, name: f.name.split('/').pop() }); } catch (e) { console.warn(e); } }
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
      <div class="muted" style="font-size:12px">${L('اتقرا', 'Read')} ${items.length} ${L('من', 'of')} ${total} ${L('ملف', 'files')}${skipped ? ` — ${skipped} ${L('اتسابوا (الحجم)', 'skipped (size)')}` : ''}</div>${aiFilesHtml(j?._files)}`, foot: '' });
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
PAGES.inbox.t = 'Inbox';

// ======================================================================
//  M1. PM: a due payment (Payment schedule "Due") → "⚠ invoice due — request it" next to the project name and on its card
// ======================================================================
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
  const { data: mv, error } = await S.sb.from('acc_moves').insert({ move_type: 'out_invoice', journal_id: ACC.jrn.find(j => j.type === 'sale')?.id || null, move_date: today(), due_date: due.toYMD(), partner_id: X.pt.id, project_no: r.project_no,
    ref: (pf ? pf.pi_no + ' → ' : '') + L('طلب فاتورة', 'Invoice request') + ' #' + r.id, lines: pf?.lines || X.lines, amount_untaxed: hal(r.amount), amount_tax: hal(nz(r.amount) * 0.15), amount_total: hal(hal(r.amount) + hal(nz(r.amount) * 0.15)), state: 'draft', po_ref: X.po, supply_ref: X.supply }).select().single(); if (error) throw error;
  await S.sb.from('invoice_requests').update({ move_id: mv.id }).eq('id', r.id);
  if (pf) await S.sb.from('proformas').update({ move_id: mv.id, converted_at: new Date().toISOString(), converted_by_name: myName() }).eq('id', pf.id);
  toast(L('اتعملت مسودة الفاتورة الضريبية — راجع ورحّلها', 'Draft tax invoice created — check and post it')); editMove(mv, 'out_invoice');
}
openInvReq = async function (r) {
  const fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', r.project_no).eq('kind', 'inv_request').eq('job_id', r.id)).catch(() => []);
  const { data: pf } = await S.sb.from('proformas').select('*').eq('ir_id', r.id).maybeSingle();
  // a request made before the fix can carry the schedule's amount, which has VAT in it already
  const { data: ps } = await S.sb.from('pay_schedule').select('amount').eq('ir_id', r.id).limit(1).maybeSingle(), twice = !['issued', 'rejected'].includes(r.status) && !r.move_id && nz(ps?.amount) > 0 && Math.abs(nz(ps.amount) - nz(r.amount)) < 0.01;
  const m = modal({ title: `🧾 ${r.project_no} — ${MILESTONES[r.milestone] || r.milestone}`, body: `<p>${L('القيمة قبل الضريبة', 'Amount before VAT')}: <b class="num">${money(r.amount)}</b>${r.pct ? ` (${fmt(r.pct)}% ${L('من العقد', 'of the contract')})` : ''}</p>
      <p>${esc(r.description || '')}</p>${pf ? `<div class="msg wait">📄 Proforma <b class="ltr">${esc(pf.pi_no)}</b> ${esc(String(pf.created_at).slice(0, 10))} <span class="link" id="iq-pfp">PDF</span></div>` : ''}${twice ? `<div class="msg err" id="iq-tw">⚠ ${L(`المبلغ ده هو مبلغ الدفعة شامل الضريبة، فالفاتورة هتتحسب عليها الضريبة مرتين، إلا لو قيمة العقد اتسجلت من الأول من غير ضريبة. الصح قبل الضريبة: ${money(noVat(r.amount))}.`, `This is the payment including VAT, so the invoice would add VAT twice, unless the contract value was entered without VAT. The right amount before VAT is ${money(noVat(r.amount))}.`)} ${pf ? L('الفاتورة المبدئية طلعت بالمبلغ ده: ارفض الطلب واطلبه من جديد.', 'The proforma has this amount: reject the request and make a new one.') : `<button class="btn sm" id="iq-fix">${L('صلّح المبلغ', 'Correct the amount')}</button>`}</div>` : ''}<h3 class="sec">${L('المرفقات', 'Attachments')}</h3>${filesHtml(fs)}
      <div class="field"><label>${L('سبب الرفض (لو هترفض)', 'Reason (if rejecting)')}</label><input id="iq-n"></div>`,
    foot: `<button class="btn red" id="iq-x">✖ ${L('رفض', 'Reject')}</button>${pf ? '' : `<button class="btn ghost" id="iq-pf">📄 ${L('إصدار فاتورة مبدئية (Proforma)', 'Issue the proforma invoice')}</button>`}<button class="btn green" id="iq-ok">🧾 ${pf ? 'Convert to tax invoice' : L('إصدار الفاتورة الضريبية', 'Issue the tax invoice')}</button>` });
  wireFiles(m.el, fs); $('#iq-pfp', m.el)?.addEventListener('click', () => printProforma(pf));
  $('#iq-fix', m.el)?.addEventListener('click', async e => { e.target.disabled = true; const { data, error } = await S.sb.from('invoice_requests').update({ amount: noVat(r.amount) }).eq('id', r.id).eq('amount', r.amount).select().maybeSingle(); if (error || !data) { e.target.disabled = false; return fail(error || new Error(L('الطلب اتغير، افتحه تاني', 'The request has changed, open it again'))); }
    await logEvent({ pcode: r.project_no }, 'note', `${L('مبلغ طلب الفاتورة اتصلّح لقبل الضريبة', 'Invoice request corrected to before VAT')}: ${money(r.amount)} → ${money(data.amount)}`); m.close(); go(S.page); openInvReq(data); });
  $('#iq-x', m.el).onclick = async () => { const n = $('#iq-n', m.el).value.trim(); if (!n) return toast(L('اكتب السبب', 'Write the reason'), true);
    await S.sb.from('invoice_requests').update({ status: 'rejected', reject_reason: n, decided_by_name: myName(), decided_at: new Date().toISOString() }).eq('id', r.id); m.close(); refreshInbox(); go(S.page); };
  $('#iq-ok', m.el).onclick = async () => { try { m.close(); await issueTaxFromRequest(r, pf); } catch (e) { fail(e); } };
  $('#iq-pf', m.el)?.addEventListener('click', async () => { try { const X = await irContext(r); const { data: no } = await S.sb.rpc('next_pi_no');
      const { data: p, error } = await S.sb.from('proformas').insert({ pi_no: no, ir_id: r.id, project_no: r.project_no, partner_id: X.pt.id, pi_date: today(), lines: X.lines, amount_untaxed: hal(r.amount), amount_tax: hal(nz(r.amount) * 0.15), amount_total: hal(hal(r.amount) + hal(nz(r.amount) * 0.15)), po_ref: X.po, supply_ref: X.supply, by_name: myName() }).select().single(); if (error) throw error;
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
// view-only invoice (same layout) + PDF — PM (payment schedule) and sales (collections)
async function invoiceView(moveId) {
  const { data: j, error } = await S.sb.rpc('invoice_view', { p_move: moveId }); const mv = j?.move; if (error || !mv) return toast(L('الفاتورة مش متاحة', 'The invoice is not available'), true);
  if (j.partner && !ACC.partners.some(p => p.id === j.partner.id)) ACC.partners.push(j.partner);
  let html = ''; const op = printDoc; printDoc = async inner => { html = inner; };
  try { await printTaxInvoice(mv); } finally { printDoc = op; }
  const m = modal({ wide: true, title: `🧾 ${mv.name}`, body: `<div class="inv-view">${html}</div>`, foot: `<button class="btn green" id="iv-pdf">⬇ PDF</button>` });
  $('#iv-pdf', m.el).onclick = () => printTaxInvoice(mv);
}
// the project "Money" tab: sales record payments from "Payment received" on their invoices (one place)

// ======================================================================
//  U1. Users: link every account to its HR employee; open a salesperson's work to another one (optional end date)
// ======================================================================

// ======================================================================
//  C1. accounts: no "Vendor bills" page (vendor accounts covers it; entries stay automatic), vendors are paid only through
//      the payment sheet; Customers & Vendors = two read-only tabs from Sales / Procurement; Journal entries = every entry
//      (automatic + manual) with its debit / credit lines; the chart of accounts opens the account ledger;
//      manual entries by the chief accountant only, posted at once and marked "Manual"
// ======================================================================
delete PAGES.acc_bills;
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
function qcCell(i, k) { const q = qcOf(i, k); if (!q) return i[k] === 'yes' ? `<div class="qc-p">QC …</div>` : '';
  return q.st === 'ok' ? `<div class="qc-ok" title="${esc(q.by + ' ' + dtShort(q.at))}">QC ✔ ${esc(shortName(q.by))}</div>` : `<div class="qc-rej" title="${esc(q.note || '')}">✖ ${L('مرفوضة من QC', 'Rejected by QC')}: ${esc(q.note || '')}</div>`; }
// fabrication: a stage cannot be done before the QC OK of the stage before it; ready for shipping needs the last stage checked
// "Ready for shipping" only with QC OK on the last done stage
{ const base = fabProject; fabProject = async function (pno, el, kind = 'assembly') { await base(pno, el, kind); const b = $('#fw-ship', el); if (!b) return;
    const items = await fetchAll(() => S.sb.from('fab_items').select('id,mark,piece_no,qc,st_fab,st_weld,st_blast,st_paint').eq('project_no', pno).eq('kind', 'assembly')).catch(() => []);
    b.addEventListener('click', e => { const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id));
      const bad = items.filter(i => ids.includes(i.id)).filter(i => { const last = ['st_paint', 'st_blast', 'st_weld', 'st_fab'].find(k => i[k] === 'yes'); return last && qcOf(i, last)?.st !== 'ok'; });
      if (bad.length) { e.stopImmediatePropagation(); toast(`${bad.length} ${L('قطعة مستنية QC OK على آخر مرحلة', 'pieces wait for QC OK on their last stage')}: ${bad.slice(0, 5).map(i => i.mark + '-' + (i.piece_no || 1)).join('، ')}`, true); } }, true); }; }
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
const mapsUrl = p => p?.site_map || (p?.site_lat != null ? `https://www.google.com/maps?q=${p.site_lat},${p.site_lng}` : '');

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
// Load by length: each band (and Bolts) opens to its pieces; the store ticks them while checking (saved on the request)
// each step of a shipping request is done from its own module: the CEO (who has every role) sees a step's buttons only in that module
// the DN: + the site location as a QR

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

// ======================================================================
//  K1. sub-contractors: PM request (details, files, chat) → procurement PR → PO (vendor = sub-contractor, instalments, approval) →
//      a stage in the project with manual progress → payment request with the signed statement → procurement OK → CEO OK → payable (vendor account)
// ======================================================================
PRC.subcontract = { ar: 'مقاول باطن', en: 'Sub-contractor', ico: '👷', tag: 'Subcontract' };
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
          ${ps.length ? `<table class="lines" style="margin-top:6px"><thead><tr><th>#</th><th>${L('الدفعة', 'Instalment')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('المستخلص', 'Statement')}</th><th>${L('الحالة', 'Status')}</th></tr></thead><tbody>${ps.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.term_text || '')}</td><td class="num">${money(x.amount)}</td><td>${x.file_path ? `<span class="link" data-spf="${esc(x.file_path)}">📎</span>${drvA(x.file_path)}` : ''}</td><td><span class="pill ${SP_ST[x.status]?.[1]}">${esc(SP_ST[x.status]?.[0])}</span>${x.note ? ' — ' + esc(x.note) : ''}</td></tr>`).join('')}</tbody></table>` : ''}` : ''}</div>`; }).join('') || `<div class="empty">${L('مفيش مقاولين باطن على المشروع', 'No sub-contractors on this project')}</div>`}`;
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
      // 2.22: the PM's request IS the PR — procurement makes the PO straight from it
      let pr = null; try { pr = await savePR({ category: 'subcontract', dept: 'pm', project_no: pno, note: `${sc_no} — ${t}` }, [{ l: { item: t, spec: sc, unit: 'LS', qty: '1', note: [$('#sc-d', m.el).value.trim(), $('#sc-sd', m.el).value].filter(Boolean).join(' — ') || null }, c: {} }]);
        await S.sb.from('subcon_requests').update({ status: 'pr', pr_id: pr.id }).eq('id', r.id); } catch (e) { console.warn('subcon PR', e); }
      await notify(['procurement', 'dept:procurement'], `👷 ${sc_no}${pr ? ' / ' + pr.pr_no : ''} ${pno}: ${L('مدير المشروع طالب مقاول باطن — اعمل أمر الشراء', 'the PM requests a sub-contractor — make the PO')} — ${t}`, { project_no: pno, kind: 'subcon', ref: r.id });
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
// replaced later — see the newer version
PAGES.subcon = { t: 'مقاولين الباطن', ico: '👷', r: () => pageSubcon(), g: 'proc' };
Object.assign(EN, { 'مقاولين الباطن': 'Sub-contractors', 'قايمة الأسعار': 'Price list' });
Object.assign(NOTICE_GO, { subcon: 'subcon', subcon_pay: 'subcon' }); // a released PO from a sub-contractor PR → the request becomes "PO" / "working" (on the PM screen)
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
// 2.16/2.17: a file counts as "inside the text" only if it is a picture the text uses — PDFs sent "inline" by Outlook were hidden
const mlInline = a => !!(a && a.inline && a.cid && /^image\//i.test(a.type || ''));
async function mailCall(a, body = {}) { const { data, error } = await S.sb.functions.invoke('mail', { body: { a, ...body } });
  if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) {} throw new Error(msg); } if (data?.error) throw new Error(data.error); return data; }
const MB = { folder: 'INBOX', page: 0, q: '', sel: null, folders: [] };
const fName = f => ({ '\\Inbox': 'Inbox', '\\Sent': 'Sent', '\\Drafts': 'Drafts', '\\Junk': 'Junk', '\\Trash': 'Trash', '\\Archive': 'Archive' }[f.special] || (f.path === 'INBOX' ? 'Inbox' : f.name));
const who = a => (a || []).map(x => x.name || x.address).join(', ');
// compose: new / reply / reply all / forward — prepared, the user edits and presses Send himself
var mailCompose;   // replaced later — see the newer version
PAGES.mail = { t: 'RAFCO Mail', ico: '✉', r: () => pageMail(), g: 'home' };
{ const base = buildNav; buildNav = function () { base(); const ib = $('#nav-links a[data-p="inbox"]'), ml = $('#nav-links a[data-p="mail"]'); if (ib && ml) ib.after(ml); else if (ib && !ml) { ib.insertAdjacentHTML('afterend', `<a data-p="mail" class="${S.page === 'mail' ? 'active' : ''}"><span class="ico">✉</span><span class="t">RAFCO Mail</span></a>`); $('#nav-links a[data-p="mail"]').onclick = () => go('mail'); } }; }

// ======================================================================
//  E2. Sales "Send to client": the quotation as a PDF — Reply on the client's project mail, or a New e-mail — prepared, not sent
// ======================================================================
// replaced later — see the newer version
