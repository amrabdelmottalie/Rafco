/* RAFCO ERP 2.16 — cost centres screen.
   Direct centres = projects (they come only from Sales / the signed contract).
   Indirect centres ("مراكز التكلفة غير المباشرة") in 3 types; the accountant asks, the CEO opens.
   Before award: spending on an RFQ number moves with it to the project if we win, else it is bid cost under Sales. */
const CC_TYPES = { prod: ['خدمات إنتاجية', 'Production services'], admin: ['خدمات إدارية', 'Administrative services'], sell: ['بيع وتسويق', 'Selling & marketing'] };
const CC_STS = { pending: ['مستني موافقة المدير', 'Waiting for the CEO', 'warn'], active: ['شغال', 'Active', 'in'], rejected: ['مرفوض', 'Rejected', 'ret'], inactive: ['موقوف', 'Inactive', 'gray'] };
let CC_LIST = null;
async function ccCentres(force) { if (!CC_LIST || force) CC_LIST = await fetchAll(() => S.sb.from('cost_centers').select('*').order('ctype').order('id')).catch(() => []); return CC_LIST; }
const ccName = c => c ? L(c.name, c.name_en || c.name) : '';
function ccTabs(cur) {
  return `<div class="tabs" style="margin-bottom:10px">${[['proj', L('المباشرة — المشاريع', 'Direct — projects')], ['ind', L('مراكز التكلفة غير المباشرة', 'Indirect cost centres')], ['pre', L('قبل الترسية (على رقم الطلب)', 'Before award (on the RFQ number)')]]
    .map(([k, t]) => `<a data-cct="${k}" class="${k === cur ? 'active' : ''}">${t}</a>`).join('')}</div>`;
}
document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('[data-cct]'); if (!a) return;
  const k = a.dataset.cct; (k === 'proj' ? pageCostCentres() : k === 'ind' ? pageCcIndirect() : pageCcPreAward()).catch(fail); });

// where a non-project expense line sits
const ccOfLine = cc => { cc = String(cc || ''); if (cc.startsWith('dept:')) return cc.slice(5); if (cc.startsWith('vehicle:')) return 'fleet'; if (cc.startsWith('machine:')) return 'maintenance'; return null; };

async function pageCcIndirect() {
  await accLoad(); const cs = await ccCentres(true), yr = today().slice(0, 4), mo = today().slice(0, 7);
  const ls = await fetchAll(() => S.sb.from('acc_lines').select('account_id,debit,credit,cost_center,line_date').not('cost_center', 'is', null)).catch(() => []);
  const T = id => ACC.accs.find(a => a.id === id)?.type || '';
  const sum = (code, f) => ls.filter(l => ccOfLine(l.cost_center) === code && String(T(l.account_id)).startsWith('expense') && f(String(l.line_date || ''))).reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0);
  const ceo = isCEO(), acc = S.profile?.role === 'accountant';
  $('#page').innerHTML = `<div class="page-head"><h1>${L('مراكز التكلفة', 'Cost centres')}</h1><div class="grow"></div>${ceo || acc ? `<button class="btn green" id="cci-new">+ ${ceo ? L('مركز تكلفة غير مباشر', 'Indirect cost centre') : L('طلب فتح مركز تكلفة', 'Request a cost centre')}</button>` : ''}</div>${ccTabs('ind')}
    ${Object.entries(CC_TYPES).map(([k, [ar, en]]) => `<h3 class="sec">${L(ar, en)}</h3><div id="cci-${k}"></div>`).join('')}
    <p class="muted">${L('المشاريع هي مراكز التكلفة المباشرة وبتتفتح لوحدها من المبيعات/العقد — المحاسب ما يفتحش مركز تكلفة مشروع. المراكز غير المباشرة المحاسب يطلبها والمدير يوافق.', 'Projects are the direct cost centres and open by themselves from Sales / the contract — the accountant cannot open a project centre. Indirect centres: the accountant asks, the CEO approves.')}</p>`;
  for (const k of Object.keys(CC_TYPES)) {
    const rows = cs.filter(c => c.ctype === k).map(c => ({ ...c, nm: ccName(c), m: sum(c.code, d => d.startsWith(mo)), y: sum(c.code, d => d.startsWith(yr)) }));
    grid($('#cci-' + k), { rows, footer: true, cols: [{ key: 'nm', label: L('المركز', 'Centre'), f: r => `<b>${esc(r.nm)}</b> <span class="muted ltr">${esc(r.code)}</span>` },
      { key: 'status', label: L('الحالة', 'Status'), f: r => { const s = CC_STS[r.status] || [r.status, r.status, 'gray']; return `<span class="pill ${s[2]}">${L(s[0], s[1])}</span>` + (ceo && r.status === 'pending' ? ` <button class="btn green sm" data-cca="${r.id}">✔ ${L('موافق', 'Approve')}</button> <button class="btn ghost sm" data-ccr="${r.id}">✖</button>` : ''); } },
      { key: 'm', label: L('مصروف الشهر', 'This month'), num: true, sum: true }, { key: 'y', label: L('مصروف السنة', 'This year'), num: true, sum: true },
      { key: 'requested_by_name', label: L('طلبه', 'Requested by') }, { key: 'note', label: L('ملاحظة', 'Note') }] });
  }
  const decide = async (id, st) => { const c = cs.find(x => x.id === Number(id)); const { error } = await S.sb.from('cost_centers').update({ status: st, decided_by_name: myName(), decided_at: new Date().toISOString() }).eq('id', c.id); if (error) return fail(error);
    if (c.requested_by) await notify('user:' + c.requested_by, `🎯 ${L('مركز التكلفة', 'Cost centre')} "${c.name}" ${st === 'active' ? L('اتفتح ✔', 'opened ✔') : L('اترفض', 'rejected')}`, { kind: 'cc_new', ref: c.code });
    toast('✔'); pageCcIndirect(); };
  $$('[data-cca]').forEach(b => b.onclick = () => decide(b.dataset.cca, 'active'));
  $$('[data-ccr]').forEach(b => b.onclick = () => decide(b.dataset.ccr, 'rejected'));
  const nb = $('#cci-new'); if (nb) nb.onclick = () => {
    const m = modal({ title: L('مركز تكلفة غير مباشر', 'Indirect cost centre'), body: `<div class="form-grid"><div class="field span2"><label>${L('الاسم بالعربي', 'Arabic name')} *</label><input id="cn-n"></div>
        <div class="field span2"><label>${L('الاسم بالإنجليزي', 'English name')}</label><input id="cn-e" class="ltr"></div>
        <div class="field span2"><label>${L('النوع', 'Type')} *</label><select id="cn-t">${Object.entries(CC_TYPES).map(([k, v]) => `<option value="${k}">${L(v[0], v[1])}</option>`).join('')}</select></div>
        <div class="field span2"><label>${L('السبب / ملاحظة', 'Reason / note')}</label><input id="cn-o"></div></div>
        ${ceo ? '' : `<div class="msg wait">${L('هيتبعت للمدير يوافق قبل ما يتستخدم', 'It goes to the CEO for approval before it can be used')}</div>`}`,
      foot: `<button class="btn green" id="cn-ok">✔ ${ceo ? L('افتح', 'Open') : L('ابعت للمدير', 'Send to the CEO')}</button>` });
    $('#cn-ok', m.el).onclick = async () => { const n = $('#cn-n', m.el).value.trim(); if (!n) return toast(L('اكتب الاسم', 'Enter the name'), true);
      const en = $('#cn-e', m.el).value.trim(), code = (en || 'cc').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) + '_' + Date.now().toString(36).slice(-4);
      const { error } = await S.sb.from('cost_centers').insert({ code, name: n, name_en: en || null, ctype: $('#cn-t', m.el).value, note: $('#cn-o', m.el).value.trim() || null, status: ceo ? 'active' : 'pending', requested_by_name: myName() });
      if (error) return fail(error); m.close(); toast(ceo ? L('اتفتح ✔', 'Opened ✔') : L('اتبعت للمدير ✔', 'Sent to the CEO ✔')); pageCcIndirect(); };
  };
}

// spending on an RFQ number before the contract
async function pageCcPreAward() {
  await accLoad();
  const [ls, cl, rf] = await Promise.all([fetchAll(() => S.sb.from('acc_lines').select('account_id,debit,credit,project_no').not('project_no', 'is', null)).catch(() => []),
    fetchAll(() => S.sb.from('cash_custody_lines').select('project_no,amount,status').not('project_no', 'is', null).in('status', ['draft', 'submitted'])).catch(() => []),
    fetchAll(() => S.sb.from('v_rfqs').select('id,pcode,project_name,client_name,status')).catch(() => [])]);
  const T = id => ACC.accs.find(a => a.id === id)?.type || '';
  const codes = [...new Set([...ls.map(l => l.project_no), ...cl.map(l => l.project_no)])].filter(c => S.projMap[c] === undefined);
  const rows = codes.map(c => { const r = rf.find(x => x.pcode === c) || {}; const st = r.status || '';
    const where = st === 'won' ? L('اتنقلت للمشروع', 'Moved to the project') : ['lost', 'cancelled'].includes(st) ? L('تكاليف عطاءات — المبيعات', 'Bid costs — Sales') : L('على رقم الطلب لحد الترسية', 'On the RFQ number until award');
    return { c, name: r.project_name || '', client: r.client_name || '', st: (RFQ_ST?.[st] || st), where, lost: ['lost', 'cancelled'].includes(st),
      posted: ls.filter(l => l.project_no === c && String(T(l.account_id)).startsWith('expense')).reduce((a, l) => a + nz(l.debit) - nz(l.credit), 0), pend: cl.filter(l => l.project_no === c).reduce((a, l) => a + nz(l.amount), 0) }; });
  $('#page').innerHTML = `<div class="page-head"><h1>${L('مراكز التكلفة', 'Cost centres')}</h1></div>${ccTabs('pre')}
    <div class="kpis"><div class="kpi"><div class="v num">${money(rows.filter(r => !r.lost).reduce((a, r) => a + r.posted + r.pend, 0))}</div><div class="l">${L('مصروف على طلبات مفتوحة', 'Spent on open RFQs')}</div></div>
      <div class="kpi"><div class="v num neg">${money(rows.filter(r => r.lost).reduce((a, r) => a + r.posted + r.pend, 0))}</div><div class="l">${L('تكاليف عطاءات (ما اترستش)', 'Bid costs (not awarded)')}</div></div></div><div id="ccp-g"></div>
    <p class="muted">${L('أي مصروف قبل العقد بيتسجل على رقم الطلب (نفس رقم المشروع). لو اترسى بيبقى من تكلفة المشروع لوحده، ولو ما اترساش بيتحسب تكاليف عطاءات على المبيعات.', 'Spending before the contract is charged on the RFQ number (the same number as the project). If awarded it becomes project cost by itself; if not, it counts as bid cost under Sales.')}</p>`;
  grid($('#ccp-g'), { rows, footer: true, cols: [{ key: 'c', label: L('رقم الطلب', 'RFQ no.'), f: r => `<b class="ltr">${esc(r.c)}</b> ${esc(r.name)}` }, { key: 'client', label: L('العميل', 'Client') }, { key: 'st', label: L('حالة الطلب', 'RFQ status') },
    { key: 'posted', label: L('مرحّل', 'Posted'), num: true, sum: true }, { key: 'pend', label: L('عهد لسه ما اتعتمدتش', 'Custody not yet approved'), num: true, sum: true }, { key: 'where', label: L('بيروح فين', 'Goes to'), f: r => `<span class="pill ${r.lost ? 'ret' : 'in'}">${esc(r.where)}</span>` }] });
}

if (typeof EN !== 'undefined') Object.assign(EN, { 'الشارع': 'Street', 'الحي': 'District', 'رقم المبنى': 'Building no.', 'الرمز البريدي': 'Postal code', 'الرقم الإضافي': 'Additional no.' });
