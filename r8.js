/* RAFCO ERP 2.5 — round 8, batch 2:
   2 the sales person is picked from HR and the order goes under that person's account
   3 every quotation released by Estimation goes to the CEO first (approve / return with notes / edit)
   5 Estimation can reject a new order with a comment → Sales revises, cancels or complains to the CEO
   6 Sales can edit the order until Estimation accepts it (every edit is logged and Estimation is told)
   11 the client's comments make a new revision that goes through the CEO again
   15 the payment schedule is entered by Sales with the contract; "near" alert at 80 % of the linked stage, due at 100 % */
'use strict';

// ---------------- stages ----------------
Object.assign(RFQ_CLS, { quote_review: 'ret', est_rejected: 'out', complaint: 'ret', est_reject_review: 'ret' });
Object.assign(EN, { 'العرض عند المدير للاعتماد': 'Quotation with the CEO for approval', 'الاستيميشن رفض الأوردر': 'Rejected by Estimation', 'شكوى عند المدير': 'Complaint with the CEO' });
['quote_review', 'est_rejected', 'complaint', 'est_reject_review'].forEach(s => { if (!OPEN_ST.includes(s)) OPEN_ST.push(s); });
if (!FLOW_STEPS.some(x => x[0] === 'quote_review')) FLOW_STEPS.splice(2, 0, ['quote_review', 'اعتماد المدير']);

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

// ---------------- actions in the order header ----------------

// ---------------- banners: why the order is where it is ----------------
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

// ---------------- 15. near (80 %) and due (100 %) by the progress of the linked stage ----------------
// the PM only views the schedule (no add / edit / delete); Sales and the CEO keep the edit buttons
