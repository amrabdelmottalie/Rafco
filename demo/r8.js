/* RAFCO ERP 2.5 — round 8, batch 2:
   2 the sales person is picked from HR and the order goes under that person's account
   3 every quotation released by Estimation goes to the CEO first (approve / return with notes / edit)
   5 Estimation can reject a new order with a comment → Sales revises, cancels or complains to the CEO
   6 Sales can edit the order until Estimation accepts it (every edit is logged and Estimation is told)
   11 the client's comments make a new revision that goes through the CEO again
   15 the payment schedule is entered by Sales with the contract; "near" alert at 80 % of the linked stage, due at 100 % */
'use strict';

// ---------------- stages ----------------
Object.assign(RFQ_ST, { quote_review: 'العرض عند المدير للاعتماد', est_rejected: 'الاستيميشن رفض الأوردر', complaint: 'شكوى عند المدير' });
Object.assign(RFQ_CLS, { quote_review: 'ret', est_rejected: 'out', complaint: 'ret' });
Object.assign(EN, { 'العرض عند المدير للاعتماد': 'Quotation with the CEO for approval', 'الاستيميشن رفض الأوردر': 'Rejected by Estimation', 'شكوى عند المدير': 'Complaint with the CEO' });
['quote_review', 'est_rejected', 'complaint'].forEach(s => { if (!OPEN_ST.includes(s)) OPEN_ST.push(s); });
if (!FLOW_STEPS.some(x => x[0] === 'quote_review')) FLOW_STEPS.splice(2, 0, ['quote_review', 'اعتماد المدير']);
{ const base = flowSteps; flowSteps = function (st) { return base({ est_rejected: 'new', complaint: 'new' }[st] || st); }; }
const rfqOwner = r => r.created_by ? ['user:' + r.created_by] : ['sales'];
async function lastEv(r, kinds) {
  const ev = await fetchAll(() => S.sb.from('rfq_events').select('kind,note,created_at,by_name').eq('pcode', r.pcode).in('kind', kinds).order('id', { ascending: false }).limit(1)).catch(() => []);
  return ev[0] || null;
}
const evLine = e => e ? ` <b>${esc(e.note || '')}</b> <span class="muted">(${esc(e.by_name || '')} — ${esc(String(e.created_at).slice(0, 10))})</span>` : '';

// ---------------- 2. the sales person comes from HR ----------------
let SALES_PEOPLE = null;
async function salesPeople() {
  if (SALES_PEOPLE) return SALES_PEOPLE;
  const ps = await fetchAll(() => S.sb.from('v_people').select('id,name,position,work_place,dept,profile_id,active,terminated_at')).catch(() => []);
  const isSales = p => /SALES|MARKETING|BUSINESS/i.test(p.position || '');
  SALES_PEOPLE = ps.filter(p => p.active !== false && !p.terminated_at && (isSales(p) || p.work_place === 'office' || /office|admin|sales/i.test(p.dept || '')))
    .sort((a, b) => (isSales(b) - isSales(a)) || String(a.name).localeCompare(String(b.name)));
  return SALES_PEOPLE;
}
async function wireSalesPicker() {
  const inp = $('#q-eng'); if (!inp || inp.dataset.r8) return; inp.dataset.r8 = '1';
  const ps = await salesPeople(); if (!$('#q-eng') || !ps.length) return;
  const cur = (S._salesPick ?? inp.value).trim(), dis = inp.disabled;
  const known = ps.some(p => p.name === cur);
  const sel = document.createElement('select'); sel.id = 'q-eng'; sel.dataset.r8 = '1'; sel.disabled = dis;
  sel.innerHTML = `<option value="">${L('— اختار —', '— choose —')}</option>` + (cur && !known ? `<option value="${esc(cur)}" selected>${esc(cur)} ${L('(اسم قديم — اختار من HR)', '(old name — pick from HR)')}</option>` : '')
    + ps.map(p => `<option value="${esc(p.name)}" ${p.name === cur ? 'selected' : ''}>${esc(p.name)}${p.position ? ' — ' + esc(p.position) : ''}${p.profile_id ? '' : ' ' + L('(من غير حساب)', '(no account)')}</option>`).join('');
  sel.onchange = () => { S._salesPick = sel.value; };
  inp.replaceWith(sel);
  const lab = sel.closest('.field')?.querySelector('label'); if (lab) lab.textContent = 'Sales Engineer / Person *';
  const hint = document.createElement('div'); hint.className = 'muted'; hint.style.fontSize = '12px';
  hint.textContent = L('الأوردر بيتسجل على حساب الشخص اللي تختاره', 'The order is recorded under the account of the person you pick'); sel.after(hint);
}
new MutationObserver(() => { const e = $('#q-eng'); if (e && e.tagName === 'INPUT' && !e.dataset.r8) wireSalesPicker(); }).observe(document.body, { childList: true, subtree: true });
// the save button: the sales person is required
document.addEventListener('click', ev => {
  if (ev.target?.id !== 'ch-save') return;
  const s = $('#q-eng'); if (s && s.tagName === 'SELECT' && !s.value) { ev.stopImmediatePropagation(); ev.preventDefault(); toast(L('اختار السيلز المسؤول عن الأوردر', 'Pick the sales person'), true); }
}, true);

// ---------------- 6. Sales edits only until Estimation accepts ----------------
{ const base = editCharter;
  editCharter = async function (r) {
    if (r && S.profile?.role === 'sales' && !['new', 'est_rejected'].includes(r.status))
      return toast(L('الأوردر اتستلم من الاستيميشن — مينفعش يتعدل. لو في تغيير ابعته في المحادثة أو كلّم الاستيميشن.', 'Estimation has accepted the order — it cannot be edited now.'), true);
    S._salesPick = null; return base(r);
  }; }

// ---------------- actions in the order header ----------------
{ const base = flowActions;
  flowActions = function (r) {
    const eng = S.page === 'estim', ceo = S.profile?.role === 'admin', sales = can.sales() && !eng, est = can.est();
    const b = [];
    if (r.status === 'new' && est && eng) b.push(['est_reject', L('✖ رفض الأوردر', '✖ Reject the order'), 'red']);
    if (r.status === 'est_rejected' && sales) { b.push(['s_revise', L('✎ تعديل وإعادة إرسال', '✎ Revise & resend'), 'green']); b.push(['s_complain', L('📣 شكوى للمدير', '📣 Complain to the CEO'), 'ghost']); b.push(['s_cancel', L('إلغاء الأوردر', 'Cancel the order'), 'red']); }
    if (r.status === 'complaint' && ceo) { b.push(['c_back', L('↩ رجّعه للتسعير بملاحظتي', '↩ Back to pricing with my note'), 'green']); b.push(['c_agree', L('✔ موافق على الرفض', '✔ Agree with the rejection'), 'ghost']); }
    if (r.status === 'quote_review' && ceo) { b.push(['q_view', L('📄 شوف العرض', '📄 View the quotation'), 'ghost']); b.push(['q_ok', L('✔ اعتماد العرض', '✔ Approve'), 'green']);
      b.push(['q_back', L('↩ رجّعه بملاحظات', '↩ Return with notes'), 'ghost']); b.push(['q_edit', L('✎ تعديل العرض', '✎ Edit the quotation'), 'ghost']); }
    return base(r) + b.map(([k, t, c]) => `<button class="btn ${c}" data-fa="${k}">${t}</button>`).join('');
  }; }
{ const base = wireFlow;
  wireFlow = function (r) {
    base(r);
    const setSt = async (st, kind, note, after) => { const { error } = await S.sb.from('rfqs').update({ status: st }).eq('id', r.id); if (error) return fail(error);
      if (kind) await logEvent(r, kind, note || ''); if (after) await after(); refreshInbox(); openRfq(r.id); };
    const ask = async (t, need = true) => { const n = await prompt2(t); if (need && !n) { if (n !== null) toast(L('الكومنت إجباري', 'A comment is required'), true); return null; } return n; };
    const latestDoc = async () => (await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }).limit(1).maybeSingle()).data;
    const act = {
      est_reject: async () => { const n = await ask(L('سبب رفض الأوردر (هيروح للسيلز)', 'Why is the order rejected? (goes to Sales)')); if (!n) return;
        setSt('est_rejected', 'est:reject', n, () => notify(rfqOwner(r), `✖ ${r.pcode}: الاستيميشن رفض الأوردر — ${n}`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id })); },
      s_revise: () => editCharter(r),
      s_cancel: async () => { const n = await prompt2(L('سبب الإلغاء', 'Reason for cancelling')); if (n === null) return; setSt('cancelled', 'sales:cancel', n); },
      s_complain: async () => { const n = await ask(L('الشكوى للمدير — ليه شايف إن الأوردر يتسعّر؟', 'Your complaint to the CEO — why should it be priced?')); if (!n) return;
        setSt('complaint', 'sales:complaint', n, () => notify('ceo', `📣 ${r.pcode}: شكوى من السيلز على رفض الاستيميشن — ${n}`, { project_no: r.pcode, kind: 'rfq_c', ref: r.id })); },
      c_back: async () => { const n = await ask(L('ملاحظتك للاستيميشن', 'Your note to Estimation')); if (!n) return;
        setSt('new', 'ceo:back', n, () => notify(['engineering', ...rfqOwner(r)], `↩ ${r.pcode}: المدير رجّع الأوردر للتسعير — ${n}`, { project_no: r.pcode, kind: 'rfq_e', ref: r.id })); },
      c_agree: async () => { const n = await prompt2(L('ملاحظة للسيلز (اختياري)', 'Note to Sales (optional)')); if (n === null) return;
        setSt('est_rejected', 'ceo:agree', n || L('المدير موافق على الرفض', 'The CEO agrees with the rejection'), () => notify(rfqOwner(r), `✖ ${r.pcode}: المدير موافق على رفض الاستيميشن${n ? ' — ' + n : ''} — عدّل الأوردر أو الغيه`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id })); },
      q_view: async () => { const d = await latestDoc(); if (!d?.pdf_path && !d?.docx_path) return toast(L('مفيش ملف', 'No file'), true); downloadPath(d.pdf_path || d.docx_path); },
      q_ok: async () => { const d = await latestDoc(); if (!d) return toast(L('مفيش عرض', 'No quotation'), true);
        const n = await prompt2(L('ملاحظة للسيلز (اختياري)', 'Note to Sales (optional)')); if (n === null) return;
        const { error } = await S.sb.from('quote_docs').update({ approved_at: new Date().toISOString(), approved_by_name: myName(), ceo_note: n || null }).eq('id', d.id); if (error) return fail(error);
        setSt('quote_ready', 'ceo:approve', `Rev${revS(d.rev)}${n ? ' — ' + n : ''}`, () => notify(rfqOwner(r), `📄 ${r.pcode}: المدير اعتمد عرض السعر Rev${revS(d.rev)} — ابعته للعميل${n ? ' (' + n + ')' : ''}`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id })); },
      q_back: async () => { const n = await ask(L('ملاحظاتك على العرض (هترجع للاستيميشن)', 'Your notes on the quotation (back to Estimation)')); if (!n) return;
        const d = await latestDoc(); if (d) await S.sb.from('quote_docs').update({ ceo_note: n }).eq('id', d.id);
        setSt('estimating', 'ceo:return', n, () => notify('engineering', `↩ ${r.pcode}: المدير رجّع عرض السعر بملاحظات — ${n}`, { project_no: r.pcode, kind: 'rfq_e', ref: r.id })); },
      q_edit: () => { S._openQuoteDraft = r.id; S.page = 'estim'; openRfq(r.id, 'quotes'); }
    };
    $$('[data-fa]').forEach(x => { if (act[x.dataset.fa]) x.onclick = () => act[x.dataset.fa](); });
  }; }

// ---------------- banners: why the order is where it is ----------------
async function r8Banner(r) {
  const fromEng = S.page === 'estim';
  if (r.status === 'est_rejected') { const e = await lastEv(r, ['est:reject', 'ceo:agree']);
    return `<div class="msg err">✖ ${e?.kind === 'ceo:agree' ? L('المدير موافق على رفض الاستيميشن', 'The CEO agrees with the rejection') : L('الاستيميشن رفض الأوردر', 'Estimation rejected the order')}:${evLine(e)}
      ${fromEng ? '' : `<div class="muted" style="margin-top:4px">${L('عدّل الأوردر وابعته تاني، أو اشتكي للمدير، أو الغيه.', 'Revise and resend, complain to the CEO, or cancel.')}</div>`}</div>`; }
  if (r.status === 'complaint') { const e = await lastEv(r, ['sales:complaint']); return `<div class="msg wait">📣 ${L('شكوى السيلز عند المدير', 'Sales complaint with the CEO')}:${evLine(e)}</div>`; }
  if (r.status === 'quote_review') { const e = await lastEv(r, ['client:revise']);
    return `<div class="msg wait">⏳ ${L('عرض السعر عند المدير للاعتماد — بعد الاعتماد بيروح للسيلز', 'The quotation is with the CEO for approval — then it goes to Sales')}${e ? `<div style="margin-top:4px">↩ ${L('كومنتات العميل اللي اتعمل عليها الريفيجن', 'Client comments behind this revision')}:${evLine(e)}</div>` : ''}</div>`; }
  if (fromEng && ['new', 'estimating'].includes(r.status)) { const e = await lastEv(r, ['ceo:back', 'ceo:return', 'sales:edit', 'client:revise']);
    if (e?.kind === 'ceo:back' && r.status === 'new') return `<div class="msg wait">↩ ${L('المدير رجّع الأوردر للتسعير', 'The CEO sent the order back for pricing')}:${evLine(e)}</div>`;
    if (e?.kind === 'ceo:return') return `<div class="msg wait">↩ ${L('المدير رجّع العرض بملاحظات — عدّل وأصدر تاني', 'The CEO returned the quotation with notes — revise and release again')}:${evLine(e)}</div>`;
    if (e?.kind === 'sales:edit' && r.status === 'new') return `<div class="msg in">✎ ${L('السيلز عدّل الأوردر', 'Sales edited the order')}:${evLine(e)}</div>`; }
  return '';
}
{ const base = openRfq;
  openRfq = async function (id, tab) {
    await base(id, tab);
    try { const { data: r } = await S.sb.from('v_rfqs').select('*').eq('id', id).single(); if (!r) return;
      const h = await r8Banner(r); const fb = $('.flowbar'); if (h && fb && !$('#r8-ban')) fb.insertAdjacentHTML('afterend', `<div id="r8-ban">${h}</div>`);
      // Sales sees the "edit" button only while the order can still be edited
      if (S.profile?.role === 'sales' && !['new', 'est_rejected'].includes(r.status)) new MutationObserver((_, o) => { const b = $('#i-edch'); if (b) b.remove(); }).observe($('#w-body') || document.body, { childList: true, subtree: true });
    } catch (e) { console.warn(e); }
  }; }

// ---------------- inbox ----------------
Object.assign(NOTICE_MOD, { rfq_s: 'sales', rfq_e: 'eng', rfq_c: 'sales' });
{ const base = inboxCounts;
  inboxCounts = async function () {
    const out = await base(); const role = S.profile.role, adm = role === 'admin';
    if (adm || role === 'sales') {
      const rs = await fetchAll(() => S.sb.from('rfqs').select('id,pcode,status,project_name,created_by').in('status', ['quote_review', 'est_rejected', 'complaint'])).catch(() => []);
      rs.forEach(r => {
        if (r.status === 'quote_review' && adm) out.items.push(['sales', r.pcode, `📄 ${L('عرض سعر مستني اعتمادك', 'Quotation waiting for your approval')} — ${r.project_name || ''}`, 'rfq']);
        if (r.status === 'complaint' && adm) out.items.push(['sales', r.pcode, `📣 ${L('شكوى من السيلز على رفض الاستيميشن', 'Sales complaint about an Estimation rejection')} — ${r.project_name || ''}`, 'rfq']);
        if (r.status === 'est_rejected' && (adm || !r.created_by || r.created_by === S.user?.id)) out.items.push(['sales', r.pcode, `✖ ${L('الاستيميشن رفض الأوردر — عدّل أو اشتكي أو الغي', 'Rejected by Estimation — revise, complain or cancel')} — ${r.project_name || ''}`, 'rfq']);
      });
      if (adm) { const ps = await fetchAll(() => S.sb.from('pay_schedule').select('id,project_no,seq,event,amount').eq('status', 'near')).catch(() => []);
        ps.forEach(p => out.items.push(['pm', p.project_no, `⏳ ${L('دفعة', 'Payment')} ${p.seq} (${PAY_EV[p.event] || p.event}) ${L('قربت تستحق', 'is getting close')}: ${money(p.amount)}`, 'paysched', p.project_no])); }
    }
    if (role === 'pm') { const ps = await fetchAll(() => S.sb.from('pay_schedule').select('id,project_no,seq,event,amount').eq('status', 'near')).catch(() => []);
      ps.forEach(p => out.items.push(['pm', p.project_no, `⏳ ${L('دفعة', 'Payment')} ${p.seq} (${PAY_EV[p.event] || p.event}) ${L('قربت تستحق', 'is getting close')}: ${money(p.amount)}`, 'paysched', p.project_no])); }
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length;
    return out;
  };
  const ob = openByCode;
  openByCode = async function (it) {
    if (it[3] === 'notice') { const { data: n } = await S.sb.from('notices').select('*').eq('id', it[4]).maybeSingle();
      if (n && ['rfq_s', 'rfq_e', 'rfq_c'].includes(n.kind) && n.ref) {
        await S.sb.from('notices').update({ done: true, done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', n.id); refreshInbox();
        S.page = n.kind === 'rfq_e' ? 'estim' : 'rfqs'; return openRfq(Number(n.ref), n.kind === 'rfq_e' ? 'est' : 'info'); } }
    return ob(it);
  }; }

// ---------------- 15. the contract goes with its payment schedule (Sales, mandatory) ----------------
submitContract = function (r) {
  let rows = [], src = 'manual';
  const m = modal({ wide: true, title: L('رفع العقد للاعتماد — ', 'Contract for approval — ') + r.pcode, body: `<div class="form-grid">
      <div class="field"><label>${L('قيمة العقد SAR (شامل الضريبة) *', 'Contract value SAR (incl. VAT) *')}</label><input id="ct-v" class="ltr" value="${esc(r.doc_total ? Math.round(r.doc_total * 1.15 * 100) / 100 : '')}"></div>
      <div class="field"><label>${L('رقم أمر الشراء / العقد', 'PO / contract no.')}</label><input id="ct-po" class="ltr"></div>
      <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="ct-d" value="${today()}"></div>
      <div class="field span2"><label>${L('ملف العقد / PO *', 'Contract / PO file *')}</label><input type="file" id="ct-f" multiple></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="ct-n"></div></div>
    <h3 class="sec">💰 ${L('جدول الدفعات (إجباري)', 'Payment schedule (required)')}</h3>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px"><button class="btn ghost sm" id="ct-ai">✨ ${L('اقرأ الجدول من العقد بـ RAFCO AI', 'Read it from the contract with RAFCO AI')}</button>
      <button class="btn ghost sm" id="ct-add">+ ${L('دفعة', 'Payment')}</button><span class="muted" id="ct-st"></span></div>
    <div id="ct-rows"></div>
    <p class="muted" style="font-size:12px">${L('كل دفعة مربوطة بمرحلة: مدير المشروع بيجيله تنبيه "قربت" لما المرحلة توصل 80% و"مستحقة" عند 100% بزرار طلب الفاتورة. مدير المشروع بيشوف الجدول بس من غير تعديل.', 'Each payment is linked to a stage: the PM gets a "close" alert at 80 % and "due" at 100 % with the invoice-request button. The PM can only view the schedule.')}</p>`,
    foot: `<button class="btn green" id="ct-ok">${L('إرسال للاعتماد', 'Send for approval')}</button>` });
  const cv = () => nz($('#ct-v', m.el).value);
  const draw = () => {
    const tp = rows.reduce((a, x) => a + nz(x.pct), 0);
    $('#ct-rows', m.el).innerHTML = `<table class="grid"><thead><tr><th>#</th><th>${L('الوصف', 'Description')}</th><th>%</th><th>${L('القيمة', 'Amount')}</th><th>${L('مربوطة بـ', 'Linked to')}</th><th></th></tr></thead><tbody>
      ${rows.map((x, i) => `<tr><td class="num">${i + 1}</td><td><input data-k="description" data-i="${i}" value="${esc(x.description || '')}"></td>
        <td><input type="number" step="0.01" data-k="pct" data-i="${i}" value="${esc(x.pct ?? '')}" style="width:80px"></td><td><input type="number" step="0.01" data-k="amount" data-i="${i}" value="${esc(x.amount ?? '')}" style="width:120px"></td>
        <td><select data-k="event" data-i="${i}">${Object.entries(PAY_EV).map(([k, v]) => `<option value="${k}" ${k === x.event ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><span class="del-line" data-del="${i}">✕</span></td></tr>`).join('') || `<tr><td colspan="6" class="empty">${L('ادخل الدفعات أو خلي RAFCO AI يقراها من العقد', 'Enter the payments or let RAFCO AI read them')}</td></tr>`}</tbody>
      ${rows.length ? `<tfoot><tr class="tot"><td colspan="2"></td><td class="num ${Math.abs(tp - 100) > 0.5 ? 'neg' : ''}">${fmt(tp, 1)}%</td><td class="num">${money(rows.reduce((a, x) => a + nz(x.amount), 0))}</td><td colspan="2"></td></tr></tfoot>` : ''}</table>`;
    $$('[data-k]', m.el).forEach(e => e.onchange = () => { const x = rows[Number(e.dataset.i)], k = e.dataset.k; x[k] = ['pct', 'amount'].includes(k) ? (e.value === '' ? null : Number(e.value)) : e.value;
      if (k === 'pct' && cv()) x.amount = Math.round(cv() * nz(x.pct)) / 100; if (k === 'amount' && cv()) x.pct = Math.round(nz(x.amount) / cv() * 10000) / 100; draw(); });
    $$('[data-del]', m.el).forEach(e => e.onclick = () => { rows.splice(Number(e.dataset.del), 1); draw(); });
  };
  draw();
  $('#ct-add', m.el).onclick = () => { rows.push({ description: '', pct: null, amount: null, event: rows.length ? 'supply' : 'contract' }); draw(); };
  $('#ct-ai', m.el).onclick = async () => {
    const f = $('#ct-f', m.el).files[0]; if (!f) return toast(L('اختار ملف العقد الأول', 'Choose the contract file first'), true);
    const st = $('#ct-st', m.el), b = $('#ct-ai', m.el); b.disabled = true; st.textContent = L('RAFCO AI بيقرا العقد…', 'RAFCO AI is reading…');
    try { const x = await aiRead('payment_schedule', [{ blob: f, name: f.name }], `Project ${r.pcode}, contract value ${cv() || ''}`);
      if (!x.found || !(x.payments || []).length) throw new Error(x.notes || L('مالقيتش جدول دفعات في الملف', 'No payment schedule found'));
      const v = cv() || nz(x.contract_value); if (!cv() && v) $('#ct-v', m.el).value = v;
      rows = x.payments.map(p => ({ description: p.description || '', pct: p.pct ?? (v && p.amount ? Math.round(p.amount / v * 10000) / 100 : null), amount: p.amount ?? (v && p.pct ? Math.round(v * p.pct) / 100 : null), event: PAY_EV[p.event] ? p.event : 'other' }));
      src = 'ai'; st.textContent = L('✔ اتقرا — راجع النسب والمراحل', '✔ Read — review the % and stages'); draw();
    } catch (e) { st.textContent = '✖ ' + (e.message || e); } finally { b.disabled = false; }
  };
  $('#ct-ok', m.el).onclick = async () => {
    const v = cv(), fs = [...$('#ct-f', m.el).files], tp = rows.reduce((a, x) => a + nz(x.pct), 0);
    if (!TEST_MODE() && (!v || !fs.length)) return toast(L('القيمة وملف العقد مطلوبين', 'Value and file are required'), true);
    if (!rows.length) return toast(L('جدول الدفعات إجباري', 'The payment schedule is required'), true);
    if (rows.some(x => !nz(x.pct) && !nz(x.amount))) return toast(L('كل دفعة لازم ليها نسبة أو قيمة', 'Every payment needs a % or an amount'), true);
    if (Math.abs(tp - 100) > 0.5 && !(TEST_MODE() && await confirmBox(`${L('مجموع النسب', 'Total %')} = ${fmt(tp, 1)}% — ${L('تيست: تكمل برضه؟', 'test: continue?')}`))) return toast(`${L('مجموع النسب لازم يبقى 100% — دلوقتي', 'The total must be 100 % — now')} ${fmt(tp, 1)}%`, true);
    $('#ct-ok', m.el).disabled = true;
    try {
      const paths = fs.length ? await uploadFiles(r.pcode, 'contract', fs) : [null];
      const { error } = await S.sb.from('contracts').insert({ rfq_id: r.id, pcode: r.pcode, value: v, po_no: $('#ct-po', m.el).value.trim() || null, po_date: $('#ct-d', m.el).value || null, file_path: paths[0], notes: $('#ct-n', m.el).value.trim() || null, schedule_status: 'confirmed' });
      if (error) throw error;
      await S.sb.from('pay_schedule').delete().eq('project_no', r.pcode).eq('status', 'waiting');   // a re-submitted contract replaces the old schedule
      const { error: e2 } = await S.sb.from('pay_schedule').insert(rows.map((x, i) => ({ project_no: r.pcode, seq: i + 1, description: x.description || null, pct: x.pct, amount: x.amount ?? (v && x.pct ? Math.round(v * x.pct) / 100 : null), event: x.event, status: 'waiting', source: src, confirmed_by_name: myName() })));
      if (e2) throw e2;
      await S.sb.from('rfqs').update({ status: 'contract_review' }).eq('id', r.id);
      await logEvent(r, 'note', `${L('العقد اتبعت للاعتماد مع جدول دفعات', 'Contract sent for approval with a payment schedule of')} ${rows.length} ${L('دفعات', 'payments')}`);
      await notify('ceo', `📑 ${r.pcode}: ${L('عقد بانتظار اعتمادك', 'contract awaiting your approval')} — ${money(v)}`, { project_no: r.pcode, kind: 'rfq_c', ref: r.id });
      m.close(); toast(L('اتبعت للاعتماد', 'Sent for approval')); refreshInbox(); openRfq(r.id);
    } catch (e) { fail(e); $('#ct-ok', m.el).disabled = false; }
  };
};

// ---------------- 15. near (80 %) and due (100 %) by the progress of the linked stage ----------------
PS_ST2.near = [L('قربت (80%)', 'Close (80 %)'), 'ret'];
async function payPct(pno) {
  const [ev, pr] = await Promise.all([payEvents(pno), stageProgress(pno).catch(() => ({}))]);
  const cap = v => Math.min(99, nz(v));
  return { contract: ev.contract ? 100 : 0, design_ab: ev.design_ab ? 100 : cap(pr.design), shop_ab: ev.shop_ab ? 100 : cap(pr.detailing),
    supply: nz(pr.fabrication) >= 99.9 ? 100 : cap(pr.fabrication), erection: nz(pr.installation) >= 99.9 ? 100 : cap(pr.installation),
    handover: ev.handover ? 100 : cap(pr.installation), other: 0 };
}
paySchedCheck = async function (pno, rows) {
  rows = rows || await fetchAll(() => S.sb.from('pay_schedule').select('*').eq('project_no', pno).order('seq')).catch(() => []);
  const w = rows.filter(r => ['waiting', 'near'].includes(r.status) && r.confirmed_by_name);
  if (w.length) { const pc = await payPct(pno);
    for (const r of w) { const p = nz(pc[r.event]), lab = `${L('الدفعة', 'Payment')} ${r.seq} (${PAY_EV[r.event] || r.event}) ${r.pct ? r.pct + '% — ' : ''}${money(r.amount)}`;
      if (p >= 99.9) { await S.sb.from('pay_schedule').update({ status: 'due', due_at: new Date().toISOString() }).eq('id', r.id); r.status = 'due';
        await notify(['pm', 'sales'], `💰 ${pno}: ${lab} — ${L('بقت مستحقة، اطلب الفاتورة', 'is now due — request the invoice')}`, { project_no: pno, kind: 'pm' }); }
      else if (p >= 80 && r.status === 'waiting') { await S.sb.from('pay_schedule').update({ status: 'near', near_at: new Date().toISOString() }).eq('id', r.id); r.status = 'near';
        await notify(['pm', 'sales'], `⏳ ${pno}: ${lab} — ${L('قربت تستحق', 'is getting close')} (${fmt(p, 0)}%)`, { project_no: pno, kind: 'pm' }); } } }
  const irs = await fetchAll(() => S.sb.from('invoice_requests').select('id,status,move_id').eq('project_no', pno)).catch(() => []), cols = await fetchAll(() => S.sb.from('collections').select('move_id,status').eq('project_no', pno)).catch(() => []);
  for (const r of rows.filter(x => x.ir_id)) { const ir = irs.find(i => i.id === r.ir_id); if (!ir) continue; const c = cols.find(x => x.move_id === ir.move_id);
    const st = c?.status === 'collected' ? 'collected' : ir.status === 'issued' ? 'invoiced' : ir.status === 'rejected' ? 'due' : 'requested';
    if (st !== r.status) { await S.sb.from('pay_schedule').update({ status: st }).eq('id', r.id); r.status = st; } }
  return rows;
};
// the PM only views the schedule (no add / edit / delete); Sales and the CEO keep the edit buttons
{ const base = paySchedTab;
  paySchedTab = async function (el, pno) {
    await base(el, pno);
    if (!(can.sales() || isCEO())) { ['#ps-add', '#ps-ai', '#ps-cf'].forEach(s => $(s, el)?.remove()); $$('[data-pse],[data-psd]', el).forEach(x => x.remove()); }
  }; }
