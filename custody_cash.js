/* RAFCO ERP — Cash custody module (العهد النقدية) — update 2.15.0
   Accounting issues a custody to any registered person. The module shows only to people with an open custody
   (and to accounting). The holder records each expense with its invoice photo and charges it to a project,
   a vehicle / machine or a department, then asks for settlement. The accountant approves or returns each line;
   approved lines become journal entries with the cost centre; the remainder is returned, topped up or kept. */
'use strict';

const CUST_TYPES = { material: ['خامات ومشتريات صغيرة', 'Materials / small purchases', '501000'], fuel: ['وقود', 'Fuel', '602900'], vehicle_repair: ['صيانة عربية', 'Vehicle repair', '602200'],
  machine_repair: ['صيانة ماكينة', 'Machine repair', '602300'], transport: ['نقل وتحميل', 'Transport & loading', '501400'], food: ['إعاشة وضيافة', 'Meals & hospitality', '603200'],
  govt: ['رسوم حكومية', 'Government fees', '603100'], injury: ['علاج عامل مصاب', 'Injured worker treatment', '602700'], fine: ['غرامة', 'Fine', '602600'], office: ['أدوات مكتبية', 'Office supplies', '602400'], other: ['أخرى', 'Other', '603100'] };
const custType = k => L((CUST_TYPES[k] || [k, k])[0], (CUST_TYPES[k] || [k, k])[1]);
const CUST_DEPTS = [['factory', 'المصنع', 'Factory'], ['site', 'المواقع / التركيب', 'Sites / erection'], ['office', 'المكتب والإدارة', 'Office & admin'], ['fleet', 'الحركة والنقل', 'Fleet'], ['store', 'المخازن', 'Store']];
const CUST_AGE = 15;
const custBal = c => nz(c.issued) - nz(c.spent) - nz(c.returned);
let CUST_MINE = [];

MODULES.cust = { ar: 'العهد النقدية', en: 'Cash custody', ico: '💵', color: '#047857', roles: ['accountant'], soon: [] };
// the module opens only for people who hold a custody
{ const base = loadMaster; loadMaster = async function () { await base(); await custRefreshMine(); }; }
async function custRefreshMine() {
  try { const { data } = await S.sb.from('cash_custody').select('*').eq('holder_profile', S.user.id).in('status', ['open', 'settling']).order('id'); CUST_MINE = data || []; } catch (e) { CUST_MINE = []; }
  const r = S.profile?.role; if (CUST_MINE.length && r && !MODULES.cust.roles.includes(r)) MODULES.cust.roles.push(r);
}

async function custLines(ids) { return ids.length ? fetchAll(() => S.sb.from('cash_custody_lines').select('*').in('custody_id', ids).order('exp_date')).catch(() => []) : []; }
async function custRefs() {
  if (!S._custRefs || Date.now() - S._custRefs.at > 120000) {
    const [veh, mac] = await Promise.all([fetchAll(() => S.sb.from('vehicles').select('id,plate,code,make_model').order('plate')).catch(() => []), fetchAll(() => S.sb.from('machines').select('id,code,name').order('name')).catch(() => [])]);
    const [ccs, rfq] = await Promise.all([ccCentres(true).catch(() => []), fetchAll(() => S.sb.from('v_rfqs').select('pcode,project_name,status').not('status', 'in', '(won,lost,cancelled)')).catch(() => [])]);
    S._custRefs = { veh, mac, ccs: ccs.filter(c => c.status === 'active'), rfq: rfq.filter(r => r.pcode && S.projMap[r.pcode] === undefined), at: Date.now() };
  }
  return S._custRefs;
}
const custTarget = (l, R) => l.target_kind === 'project' ? `<b class="ltr">${esc(l.project_no || '')}</b> ${esc(pname(l.project_no))}`
  : l.target_kind === 'vehicle' ? `🚚 ${esc((R.veh.find(v => v.id === l.vehicle_id) || {}).plate || '')}` : l.target_kind === 'machine' ? `⚙ ${esc((R.mac.find(v => v.id === l.machine_id) || {}).name || '')}`
  : `🏢 ${esc(ccName((CC_LIST || []).find(c => c.code === l.dept)) || L((CUST_DEPTS.find(d => d[0] === l.dept) || [, l.dept, l.dept])[1], (CUST_DEPTS.find(d => d[0] === l.dept) || [, , l.dept])[2]))}`;
const custCC = l => l.target_kind === 'vehicle' ? 'vehicle:' + l.vehicle_id : l.target_kind === 'machine' ? 'machine:' + l.machine_id : l.target_kind === 'dept' ? 'dept:' + l.dept : null;

// ---------- holder: my custody ----------
async function pageCustMine() {
  await custRefreshMine();
  const all = await fetchAll(() => S.sb.from('cash_custody').select('*').eq('holder_profile', S.user.id).order('id', { ascending: false })).catch(() => []);
  const lines = await custLines(all.map(c => c.id)), R = await custRefs();
  $('#page').innerHTML = `<div class="page-head"><h1>💵 ${L('عهدتي', 'My custody')}</h1></div><div id="cm"></div>`;
  if (!all.length) { $('#cm').innerHTML = `<div class="empty">${L('مفيش عهدة باسمك', 'No custody in your name')}</div>`; return; }
  $('#cm').innerHTML = all.map(c => { const ls = lines.filter(l => l.custody_id === c.id), pend = ls.filter(l => l.status !== 'approved').reduce((a, l) => a + nz(l.amount) + nz(l.vat), 0);
    return `<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h3 style="margin:0">${esc(c.cc_no || 'CC-' + c.id)} — ${esc(c.purpose || '')}</h3>${custPill(c)}<div class="grow"></div>
      ${c.status === 'open' ? `<button class="btn green sm" data-new="${c.id}">+ ${L('مصروف', 'Expense')}</button><button class="btn sm" data-settle="${c.id}">📤 ${L('اطلب تسوية', 'Request settlement')}</button>` : ''}</div>
      <div class="kpis" style="margin-top:10px"><div class="kpi"><div class="v num">${money(c.issued)}</div><div class="l">${L('المصروف لك', 'Issued to you')}</div></div>
        <div class="kpi"><div class="v num">${money(c.spent)}</div><div class="l">${L('اتسوّى (معتمد)', 'Settled (approved)')}</div></div><div class="kpi"><div class="v num">${money(pend)}</div><div class="l">${L('مصاريف لسه ما اتعتمدتش', 'Expenses not yet approved')}</div></div>
        <div class="kpi"><div class="v num ${custBal(c) - pend < 0 ? 'neg' : ''}">${money(custBal(c) - pend)}</div><div class="l">${L('المتبقي معاك', 'Left with you')}</div></div></div>
      <div data-g="${c.id}"></div></div>`; }).join('');
  all.forEach(c => grid($(`[data-g="${c.id}"]`), { rows: lines.filter(l => l.custody_id === c.id), footer: true, onRow: l => c.status === 'open' && l.status !== 'approved' ? custLineForm(c, l, pageCustMine) : custLineView(l), cols: custCols(R) }));
  $$('[data-new]').forEach(b => b.onclick = () => custLineForm(all.find(c => String(c.id) === b.dataset.new), null, pageCustMine));
  $$('[data-settle]').forEach(b => b.onclick = async () => { const c = all.find(x => String(x.id) === b.dataset.settle); const ls = lines.filter(l => l.custody_id === c.id && l.status !== 'approved');
    if (!ls.length) return toast(L('سجّل المصاريف الأول', 'Record the expenses first'), true);
    if (ls.some(l => !l.photo_path) && !(await confirmBox(L('في مصاريف من غير صورة فاتورة. تبعت برضه؟', 'Some expenses have no invoice photo. Send anyway?')))) return;
    const { error } = await S.sb.rpc('cc_request_settle', { p_id: c.id }); if (error) return fail(error);
    await notify('accountant', L(`طلب تسوية عهدة ${c.cc_no || 'CC-' + c.id} — ${c.holder_name} — ${money(ls.reduce((a, l) => a + nz(l.amount) + nz(l.vat), 0))} SAR`, `Custody settlement request ${c.cc_no || ''} — ${c.holder_name}`), { kind: 'cust', ref: c.id });
    toast(L('اتبعت للحسابات ✔', 'Sent to accounting ✔')); pageCustMine(); });
}
const CL_ST = { draft: ['مسودة', 'Draft', 'gray'], submitted: ['مستني الحسابات', 'Awaiting accounting', 'warn'], approved: ['اتعتمد ✔', 'Approved ✔', 'in'], returned: ['راجع ليك', 'Returned to you', 'out'] };
const custPill = c => { const age = Math.floor((Date.now() - new Date(c.last_settle_at || c.issued_at)) / 864e5);
  return c.status === 'closed' ? `<span class="pill gray">${L('مقفولة', 'Closed')}</span>` : c.status === 'settling' ? `<span class="pill warn">${L('في التسوية', 'Being settled')}</span>`
    : `<span class="pill ${age > CUST_AGE ? 'out' : 'in'}">${L('مفتوحة', 'Open')} — ${age} ${L('يوم', 'days')}</span>`; };
const custCols = R => [{ key: 'exp_date', label: L('التاريخ', 'Date'), f: l => `<span class="num">${esc(l.exp_date)}</span>` }, { key: 'exp_type', label: L('النوع', 'Type'), f: l => esc(custType(l.exp_type)) },
  { key: 'target', label: L('على', 'Charged to'), f: l => custTarget(l, R) }, { key: 'descr', label: L('البيان', 'Description'), f: l => esc([l.vendor, l.descr].filter(Boolean).join(' — ')) },
  { key: 'amount', label: 'SAR', num: true, sum: true }, { key: 'vat', label: L('ضريبة', 'VAT'), num: true, sum: true },
  { key: 'photo_path', label: '📷', f: l => l.photo_path ? '📷' : `<span class="neg">${L('مفيش', 'none')}</span>` },
  { key: 'status', label: L('الحالة', 'Status'), f: l => `<span class="pill ${CL_ST[l.status]?.[2] || ''}">${esc(L(CL_ST[l.status]?.[0] || l.status, CL_ST[l.status]?.[1] || l.status))}</span>${l.acc_note ? `<div class="muted">${esc(l.acc_note)}</div>` : ''}` }];
function custLineView(l) { if (l.photo_path) openFileRow({ path: l.photo_path, name: l.photo_path.split('/').pop() }); }
async function custLineForm(c, l, done) {
  const R = await custRefs(), x = l || { exp_date: today(), target_kind: 'project', exp_type: 'material' };
  const m = modal({ title: l ? L('تعديل مصروف', 'Edit expense') : L('مصروف جديد من العهدة', 'New custody expense'), body: `<div class="form-grid">
    <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="cl-d" value="${esc(x.exp_date)}"></div>
    <div class="field"><label>${L('المبلغ SAR (قبل الضريبة)', 'Amount SAR (before VAT)')} *</label><input type="number" step="0.01" id="cl-a" value="${esc(x.amount ?? '')}"></div>
    <div class="field"><label>${L('الضريبة SAR', 'VAT SAR')}</label><input type="number" step="0.01" id="cl-v" value="${esc(x.vat ?? '')}" placeholder="0"></div>
    <div class="field"><label>${L('النوع', 'Type')}</label><select id="cl-t">${Object.keys(CUST_TYPES).map(k => `<option value="${k}" ${x.exp_type === k ? 'selected' : ''}>${esc(custType(k))}</option>`).join('')}</select></div>
    <div class="field"><label>${L('على حساب', 'Charged to')}</label><select id="cl-k">${[['project', L('مشروع', 'Project')], ['vehicle', L('عربية', 'Vehicle')], ['machine', L('ماكينة', 'Machine')], ['dept', L('مركز تكلفة غير مباشر', 'Indirect cost centre')]].map(([k, t]) => `<option value="${k}" ${x.target_kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="field span2" data-t="project"><label>${L('المشروع', 'Project')}</label><select id="cl-p">${projOptions(x.project_no || '', false)}${R.rfq?.length ? `<optgroup label="${L('قبل الترسية — على رقم الطلب', 'Before award — on the RFQ number')}">${R.rfq.map(r => `<option value="${esc(r.pcode)}" ${x.project_no === r.pcode ? 'selected' : ''}>${esc(r.pcode)} — ${esc(r.project_name || '')}</option>`).join('')}</optgroup>` : ''}</select></div>
    <div class="field span2" data-t="vehicle"><label>${L('العربية', 'Vehicle')}</label><select id="cl-veh"><option value=""></option>${R.veh.map(v => `<option value="${v.id}" ${x.vehicle_id === v.id ? 'selected' : ''}>${esc(v.plate || v.code)} ${esc(v.make_model || '')}</option>`).join('')}</select></div>
    <div class="field span2" data-t="machine"><label>${L('الماكينة', 'Machine')}</label><select id="cl-mac"><option value=""></option>${R.mac.map(v => `<option value="${v.id}" ${x.machine_id === v.id ? 'selected' : ''}>${esc(v.code || '')} ${esc(v.name)}</option>`).join('')}</select></div>
    <div class="field span2" data-t="dept"><label>${L('مركز التكلفة', 'Cost centre')}</label><select id="cl-dep">${R.ccs?.length ? Object.entries(CC_TYPES).map(([k, t]) => `<optgroup label="${L(t[0], t[1])}">${R.ccs.filter(c => c.ctype === k).map(c => `<option value="${esc(c.code)}" ${x.dept === c.code ? 'selected' : ''}>${esc(ccName(c))}</option>`).join('')}</optgroup>`).join('')
      : CUST_DEPTS.map(d => `<option value="${d[0]}" ${x.dept === d[0] ? 'selected' : ''}>${L(d[1], d[2])}</option>`).join('')}</select></div>
    <div class="field"><label>${L('المحل / المورد', 'Shop / vendor')}</label><input id="cl-vn" value="${esc(x.vendor || '')}"></div>
    <div class="field span2"><label>${L('البيان', 'Description')}</label><input id="cl-n" value="${esc(x.descr || '')}"></div>
    <div class="field span2"><label>📷 ${L('صورة الفاتورة', 'Invoice photo')} ${x.photo_path ? '✔' : ''}</label><input type="file" id="cl-f" accept="image/*,application/pdf" capture="environment"><div id="cl-pv" class="qc-thumbs"></div></div></div>`,
    foot: `<button class="btn green" id="cl-ok">${L('حفظ', 'Save')}</button>${l ? `<button class="btn ghost" id="cl-del">✕ ${L('حذف', 'Delete')}</button>` : ''}` });
  const v = id => $('#' + id, m.el).value;
  const vis = () => $$('[data-t]', m.el).forEach(d => d.style.display = d.dataset.t === v('cl-k') ? '' : 'none'); $('#cl-k', m.el).onchange = vis; vis();
  $('#cl-t', m.el).onchange = () => { const t = v('cl-t'); if (/vehicle|fuel|fine/.test(t)) $('#cl-k', m.el).value = 'vehicle'; else if (t === 'machine_repair') $('#cl-k', m.el).value = 'machine'; vis(); };
  $('#cl-f', m.el).onchange = e => { const f = e.target.files[0]; $('#cl-pv', m.el).innerHTML = f && /^image/.test(f.type) ? `<img src="${URL.createObjectURL(f)}">` : f ? esc(f.name) : ''; };
  $('#cl-ok', m.el).onclick = async () => {
    const k = v('cl-k'), rec = { custody_id: c.id, exp_date: v('cl-d'), amount: nz(v('cl-a')), vat: nz(v('cl-v')), exp_type: v('cl-t'), target_kind: k, project_no: k === 'project' ? v('cl-p') || null : null,
      vehicle_id: k === 'vehicle' ? Number(v('cl-veh')) || null : null, machine_id: k === 'machine' ? Number(v('cl-mac')) || null : null, dept: k === 'dept' ? v('cl-dep') : null, vendor: v('cl-vn').trim() || null, descr: v('cl-n').trim() || null, status: ccAcc() && c.holder_profile !== S.user.id ? 'submitted' : 'draft', by_name: myName() };
    if (!(rec.amount > 0)) return toast(L('اكتب المبلغ', 'Enter the amount'), true);
    if ((k === 'project' && !rec.project_no) || (k === 'vehicle' && !rec.vehicle_id) || (k === 'machine' && !rec.machine_id)) return toast(L('اختار المصروف على مين', 'Choose what the expense is charged to'), true);
    $('#cl-ok', m.el).disabled = true;
    try { const f = $('#cl-f', m.el).files[0]; if (f) rec.photo_path = await putFile(rec.project_no || 'CUSTODY', 'custody', `CC${c.id}_${rec.exp_date}_${Date.now() % 100000}_${f.name}`, f);
      const { error } = l ? await S.sb.from('cash_custody_lines').update(rec).eq('id', l.id) : await S.sb.from('cash_custody_lines').insert(rec); if (error) throw error; m.close(); done();
    } catch (e) { fail(e); $('#cl-ok', m.el).disabled = false; } };
  if (l) $('#cl-del', m.el).onclick = async () => { if (!(await confirmBox(L('تحذف المصروف؟', 'Delete the expense?')))) return; const { error } = await S.sb.from('cash_custody_lines').delete().eq('id', l.id); if (error) return fail(error); m.close(); done(); };
}

// ---------- accounting: all custodies ----------
async function pageCustAll() {
  const all = await fetchAll(() => S.sb.from('cash_custody').select('*').order('id', { ascending: false })).catch(() => []);
  const show = S._cuf === 'closed' ? all.filter(c => c.status === 'closed') : all.filter(c => c.status !== 'closed');
  const old = all.filter(c => c.status === 'open' && (Date.now() - new Date(c.last_settle_at || c.issued_at)) / 864e5 > CUST_AGE);
  const acc = ccAcc();
  $('#page').innerHTML = `<div class="page-head"><h1>💵 ${L('العهد النقدية', 'Cash custody')}</h1><div class="grow"></div>
      <select id="cu-f"><option value="">${L('المفتوحة', 'Open')}</option><option value="closed" ${S._cuf === 'closed' ? 'selected' : ''}>${L('المقفولة', 'Closed')}</option></select>${acc ? `<button class="btn green" id="cu-new">+ ${L('صرف عهدة', 'Issue custody')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v num">${all.filter(c => c.status !== 'closed').length}</div><div class="l">${L('عهد مفتوحة', 'Open custodies')}</div></div>
      <div class="kpi"><div class="v num">${money(all.filter(c => c.status !== 'closed').reduce((a, c) => a + custBal(c), 0))}</div><div class="l">${L('فلوس برة مع الناس', 'Cash held by people')}</div></div>
      <div class="kpi"><div class="v num ${old.length ? 'neg' : ''}">${old.length}</div><div class="l">${L(`عدّى عليها أكتر من ${CUST_AGE} يوم من غير تسوية`, `Over ${CUST_AGE} days without settlement`)}</div></div>
      <div class="kpi"><div class="v num">${all.filter(c => c.status === 'settling').length}</div><div class="l">${L('مستنية تسوية', 'Awaiting settlement')}</div></div></div><div id="cu-g"></div>`;
  $('#cu-f').onchange = e => { S._cuf = e.target.value; go('cust_all'); };
  grid($('#cu-g'), { rows: show, footer: true, onRow: c => custOpen(c), cols: [{ key: 'cc_no', label: L('رقم', 'No.'), f: c => `<b class="ltr">${esc(c.cc_no || 'CC-' + c.id)}</b>` }, { key: 'holder_name', label: L('صاحب العهدة', 'Holder') },
    { key: 'purpose', label: L('الغرض', 'Purpose') }, { key: 'issued_at', label: L('من', 'Since'), f: c => `<span class="num">${esc(c.issued_at)}</span>` }, { key: 'issued', label: L('المصروف', 'Issued'), num: true, sum: true },
    { key: 'spent', label: L('اتسوّى', 'Settled'), num: true, sum: true }, { key: 'bal', label: L('الرصيد معاه', 'Balance held'), f: c => `<span class="num">${money(custBal(c))}</span>` }, { key: 'status', label: L('الحالة', 'Status'), f: c => custPill(c) }] });
  if (acc) $('#cu-new').onclick = () => custIssue();
}
async function custPost(lines, ref, date) {
  if (!ACC.accs.length) await accLoad();
  const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'entry' });
  const tot = lines.reduce((a, l) => a + nz(l.debit), 0);
  const { data: mv, error } = await S.sb.from('acc_moves').insert({ move_type: 'entry', name: nm, journal_id: ACC.jrn.find(j => j.type === 'general')?.id, move_date: date || today(), ref, state: 'posted', amount_untaxed: tot, amount_total: tot, manual: true, created_by_name: myName() }).select().single();
  if (error) throw error;
  const { error: e2 } = await S.sb.from('acc_lines').insert(lines.map(l => ({ ...l, move_id: mv.id, line_date: date || today() }))); if (e2) throw e2;
  return mv;
}
const accIdOf = code => { const a = accBy(code); if (!a) throw new Error(L('الحساب مش موجود: ', 'Account missing: ') + code); return a.id; };
async function custIssue(c) {
  if (!ACC.accs.length) await accLoad(); const ppl = await peopleList();
  const m = modal({ title: c ? `${L('زيادة عهدة', 'Top up custody')} ${c.cc_no || ''} — ${c.holder_name}` : L('صرف عهدة نقدية', 'Issue cash custody'), body: `<div class="form-grid">
    ${c ? '' : `<div class="field span2"><label>${L('الشخص (من المسجلين)', 'Person (registered)')} *</label><select id="ci-e">${personOptions(ppl, '')}</select></div>
    <div class="field span2"><label>${L('الغرض', 'Purpose')}</label><input id="ci-p" placeholder="${L('مثلاً: مصاريف موقع P0012', 'e.g. site expenses P0012')}"></div>`}
    <div class="field"><label>${L('المبلغ SAR', 'Amount SAR')} *</label><input type="number" step="0.01" id="ci-a"></div>
    <div class="field"><label>${L('من', 'Paid from')}</label><select id="ci-f"><option value="101100">${L('الصندوق', 'Cash on hand')}</option><option value="101200">${L('البنك', 'Bank')}</option></select></div>
    <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="ci-d" value="${today()}"></div></div>
    <p class="muted">${L('بيتعمل قيد: من حـ/ العهد النقدية إلى حـ/ الصندوق أو البنك. موديول العهد بيظهر للشخص ده بس طول ما العهدة مفتوحة (لو ليه حساب على البرنامج).', 'Posts: Dr Cash custody / Cr Cash or Bank. The custody module shows to this person while the custody is open (if he has an account).')}</p>`,
    foot: `<button class="btn green" id="ci-ok">✔ ${L('اصرف', 'Issue')}</button>` });
  $('#ci-ok', m.el).onclick = async () => { const v = id => $('#' + id, m.el)?.value, amt = nz(v('ci-a')); if (!(amt > 0)) return toast(L('اكتب المبلغ', 'Enter the amount'), true);
    let cc = c; const p = c ? null : ppl.find(x => String(x.id) === v('ci-e')); if (!c && !p) return toast(L('اختار الشخص', 'Choose the person'), true);
    $('#ci-ok', m.el).disabled = true;
    try {
      if (!cc) { const { data, error } = await S.sb.from('cash_custody').insert({ holder_emp_id: p.id, holder_profile: p.profile_id || null, holder_name: p.name, purpose: v('ci-p').trim() || null, issued: 0, issued_at: v('ci-d'), by_name: myName() }).select().single(); if (error) throw error;
        cc = data; await S.sb.from('cash_custody').update({ cc_no: 'CC-' + String(cc.id).padStart(4, '0') }).eq('id', cc.id); cc.cc_no = 'CC-' + String(cc.id).padStart(4, '0'); }
      const lbl = `${L('عهدة', 'Custody')} ${cc.cc_no} — ${cc.holder_name}`;
      const mv = await custPost([{ account_id: accIdOf('104350'), label: lbl, debit: amt, credit: 0 }, { account_id: accIdOf(v('ci-f')), label: lbl, debit: 0, credit: amt }], cc.cc_no, v('ci-d'));
      const { error: e2 } = await S.sb.from('cash_custody_moves').insert({ custody_id: cc.id, kind: c ? 'topup' : 'issue', amount: amt, pay_from: v('ci-f'), move_id: mv.id, by_name: myName() }); if (e2) throw e2;
      const { error: e3 } = await S.sb.from('cash_custody').update({ issued: nz(cc.issued) + amt, status: 'open' }).eq('id', cc.id); if (e3) throw e3;
      if (cc.holder_profile) await notify('user:' + cc.holder_profile, L(`اتصرفلك عهدة ${money(amt)} SAR (${cc.cc_no}) — سجّل مصاريفك من موديول "العهد النقدية"`, `Custody of ${money(amt)} SAR issued to you (${cc.cc_no})`), { kind: 'cust', ref: cc.id });
      toast(L('اتصرفت ✔', 'Issued ✔')); m.close(); go('cust_all');
    } catch (e) { fail(e); $('#ci-ok', m.el).disabled = false; } };
}
async function custOpen(c) {
  const [lines, moves, R] = await Promise.all([custLines([c.id]), fetchAll(() => S.sb.from('cash_custody_moves').select('*').eq('custody_id', c.id).order('id')).catch(() => []), custRefs()]);
  const acc = ccAcc(), sub = lines.filter(l => l.status === 'submitted');
  const dec = {}; sub.forEach(l => dec[l.id] = 'ok');
  const m = modal({ wide: true, title: `💵 ${c.cc_no || 'CC-' + c.id} — ${c.holder_name}`, body: `<div class="kpis"><div class="kpi"><div class="v num">${money(c.issued)}</div><div class="l">${L('المصروف', 'Issued')}</div></div>
      <div class="kpi"><div class="v num">${money(c.spent)}</div><div class="l">${L('اتسوّى', 'Settled')}</div></div><div class="kpi"><div class="v num">${money(c.returned)}</div><div class="l">${L('رجع', 'Returned')}</div></div>
      <div class="kpi"><div class="v num">${money(custBal(c))}</div><div class="l">${L('الرصيد معاه', 'Balance held')}</div></div></div>
    <div id="co-l"></div>${acc && sub.length ? `<div id="co-sum" class="msg" style="margin-top:8px"></div>` : ''}
    <h4>${L('الحركات', 'Moves')}</h4><div class="muted">${moves.map(x => `${esc(dtShort(x.at))} — ${esc({ issue: L('صرف', 'Issue'), topup: L('زيادة', 'Top-up'), return: L('رد', 'Return'), carry: L('ترحيل رصيد', 'Balance kept') }[x.kind] || x.kind)} <b class="num">${money(x.amount)}</b> ${esc(x.by_name || '')}`).join('<br>') || '—'}</div>`,
    foot: acc ? `${c.status !== 'closed' ? `<button class="btn ghost" id="co-add">+ ${L('مصروف (نيابة عنه)', 'Expense (on his behalf)')}</button>` : ''}${sub.length ? `<button class="btn green" id="co-ok">✔ ${L('اعتمد التسوية', 'Approve settlement')}</button>` : ''}${c.status !== 'closed' ? `<button class="btn ghost" id="co-top">+ ${L('زيادة', 'Top up')}</button><button class="btn ghost" id="co-ret">↩ ${L('رد الباقي وقفل', 'Return remainder & close')}</button>` : ''}` : '' });
  const cols = custCols(R).concat(acc && sub.length ? [{ key: 'dec', label: L('القرار', 'Decision'), f: l => l.status === 'submitted' ? `<select data-dec="${l.id}"><option value="ok">✔ ${L('اعتماد', 'Approve')}</option><option value="ret">↩ ${L('رجّعه', 'Return')}</option></select><input data-note="${l.id}" placeholder="${L('سبب الرجوع', 'Reason')}" style="width:120px;display:none">` : '' }] : []);
  grid($('#co-l', m.el), { rows: lines, footer: true, onRow: l => custLineView(l), cols });
  const sumP = () => { const s = $('#co-sum', m.el); if (!s) return; const ok = sub.filter(l => dec[l.id] === 'ok'), t = ok.reduce((a, l) => a + nz(l.amount) + nz(l.vat), 0);
    s.innerHTML = `${L('هيتعتمد', 'To approve')}: <b>${ok.length}</b> ${L('سطر', 'lines')} = <b class="num">${money(t)}</b> SAR — ${L('الرصيد بعدها', 'balance after')} <b class="num ${custBal(c) - t < 0 ? 'neg' : ''}">${money(custBal(c) - t)}</b>
      ${custBal(c) - t < 0 ? `<br>${L('المصاريف أكبر من العهدة — الفرق هيتسجل زيادة عهدة (مستحق له).', 'Expenses exceed the custody — the difference is recorded as a top-up (owed to him).')}` : ''}`; };
  $$('[data-dec]', m.el).forEach(s => { s.onclick = e => e.stopPropagation(); s.onchange = () => { dec[s.dataset.dec] = s.value; $(`[data-note="${s.dataset.dec}"]`, m.el).style.display = s.value === 'ret' ? '' : 'none'; sumP(); }; });
  $$('[data-note]', m.el).forEach(s => s.onclick = e => e.stopPropagation()); sumP();
  if (!acc) return;
  const on = (id, fn) => { const b = $('#' + id, m.el); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { fail(e); b.disabled = false; } }; };
  on('co-ok', async () => {
    if (!ACC.accs.length) await accLoad();
    const ok = sub.filter(l => dec[l.id] === 'ok'), ret = sub.filter(l => dec[l.id] === 'ret');
    if (ret.some(l => !$(`[data-note="${l.id}"]`, m.el).value.trim())) return toast(L('اكتب سبب رجوع كل سطر', 'Write the reason for each returned line'), true);
    let mv = null;
    if (ok.length) {
      const jl = []; ok.forEach(l => { const lbl = `${c.cc_no} — ${custType(l.exp_type)}${l.vendor ? ' — ' + l.vendor : ''}${l.descr ? ' — ' + l.descr : ''}`;
        jl.push({ account_id: accIdOf((CUST_TYPES[l.exp_type] || CUST_TYPES.other)[2]), label: lbl, debit: nz(l.amount), credit: 0, project_no: l.target_kind === 'project' ? l.project_no : null, cost_center: custCC(l) });
        if (nz(l.vat)) jl.push({ account_id: accIdOf('104400'), label: 'VAT — ' + lbl, debit: nz(l.vat), credit: 0 }); });
      const t = jl.reduce((a, x) => a + x.debit, 0); jl.push({ account_id: accIdOf('104350'), label: `${L('تسوية عهدة', 'Custody settlement')} ${c.cc_no} — ${c.holder_name}`, debit: 0, credit: t });
      mv = await custPost(jl, c.cc_no);
      const { error } = await S.sb.from('cash_custody_lines').update({ status: 'approved', move_id: mv.id, acc_note: null }).in('id', ok.map(l => l.id)); if (error) throw error;
      // what isn't on a project becomes an expense to allocate (vehicle → trips, machine → tons, …)
      const kindOf = l => l.target_kind === 'vehicle' ? (l.exp_type === 'fine' ? 'fine' : 'vehicle') : l.target_kind === 'machine' ? 'machine' : l.exp_type === 'injury' ? 'injury' : l.exp_type === 'fine' ? 'fine' : l.dept === 'factory' ? 'factory' : 'admin';
      const ex = ok.filter(l => l.target_kind !== 'project').map(l => ({ src: 'custody', src_id: l.id, exp_date: l.exp_date, amount: nz(l.amount), kind: kindOf(l), vehicle_id: l.vehicle_id, machine_id: l.machine_id, employee_id: l.employee_id, dept: l.dept,
        descr: `${c.cc_no} ${c.holder_name} — ${custType(l.exp_type)}${l.descr ? ' — ' + l.descr : ''}`, by_name: myName() }));
      if (ex.length) { const { error: e4 } = await S.sb.from('expense_items').upsert(ex, { onConflict: 'src,src_id', ignoreDuplicates: true }); if (e4) throw e4; }
    }
    for (const l of ret) { const { error } = await S.sb.from('cash_custody_lines').update({ status: 'returned', acc_note: $(`[data-note="${l.id}"]`, m.el).value.trim() }).eq('id', l.id); if (error) throw error; }
    const spent = nz(c.spent) + ok.reduce((a, l) => a + nz(l.amount) + nz(l.vat), 0);
    let issued = nz(c.issued); if (spent > issued - nz(c.returned)) { const diff = spent - (issued - nz(c.returned));
      if (diff > 0.004) { const mv2 = await custPost([{ account_id: accIdOf('104350'), label: `${L('مستحق لصاحب العهدة', 'Owed to holder')} ${c.cc_no}`, debit: diff, credit: 0 }, { account_id: accIdOf('101100'), label: `${c.cc_no} — ${c.holder_name}`, debit: 0, credit: diff }], c.cc_no);
        await S.sb.from('cash_custody_moves').insert({ custody_id: c.id, kind: 'topup', amount: diff, pay_from: '101100', move_id: mv2.id, note: L('فرق المصاريف عن العهدة', 'Expenses above custody'), by_name: myName() }); issued += diff; } }
    const { error: e3 } = await S.sb.from('cash_custody').update({ spent, issued, status: 'open', last_settle_at: new Date().toISOString() }).eq('id', c.id); if (e3) throw e3;
    if (c.holder_profile) await notify('user:' + c.holder_profile, L(`تسوية عهدتك ${c.cc_no}: اتعتمد ${ok.length}${ret.length ? ` — رجع ليك ${ret.length} للتعديل` : ''}`, `Custody ${c.cc_no} settled: ${ok.length} approved${ret.length ? `, ${ret.length} returned` : ''}`), { kind: 'cust', ref: c.id });
    m.close(); toast(L('التسوية اتعتمدت ✔ — اختار: رد الباقي، زيادة، أو يفضل رصيد معاه', 'Settlement approved ✔ — next: return remainder, top up, or keep the balance'));
    custOpen({ ...c, spent, issued, status: 'open' });
  });
  on('co-top', async () => { m.close(); await custIssue(c); });
  on('co-add', async () => { m.close(); await custLineForm(c, null, () => custOpen(c)); });
  on('co-ret', async () => {
    if (lines.some(l => ['draft', 'submitted', 'returned'].includes(l.status))) return toast(L('في مصاريف لسه ما اتسوّتش — سوّيها أو احذفها الأول', 'Some expenses are not settled yet — settle or delete them first'), true);
    const bal = custBal(c);
    const m2 = modal({ title: L('رد الباقي وقفل العهدة', 'Return remainder & close'), body: `<p>${L('الباقي مع', 'Remainder with')} ${esc(c.holder_name)}: <b class="num">${money(bal)}</b> SAR</p>
      <div class="form-grid"><div class="field"><label>${L('رجع إلى', 'Returned to')}</label><select id="rr-f"><option value="101100">${L('الصندوق', 'Cash on hand')}</option><option value="101200">${L('البنك', 'Bank')}</option></select></div></div>`,
      foot: `<button class="btn green" id="rr-ok">✔ ${L('اقفل', 'Close')}</button>` });
    $('#rr-ok', m2.el).onclick = async () => { $('#rr-ok', m2.el).disabled = true;
      try { if (bal > 0.004) { const mv = await custPost([{ account_id: accIdOf($('#rr-f', m2.el).value), label: `${L('رد عهدة', 'Custody return')} ${c.cc_no} — ${c.holder_name}`, debit: bal, credit: 0 }, { account_id: accIdOf('104350'), label: `${L('رد عهدة', 'Custody return')} ${c.cc_no}`, debit: 0, credit: bal }], c.cc_no);
          await S.sb.from('cash_custody_moves').insert({ custody_id: c.id, kind: 'return', amount: bal, pay_from: $('#rr-f', m2.el).value, move_id: mv.id, by_name: myName() }); }
        const { error } = await S.sb.from('cash_custody').update({ returned: nz(c.returned) + Math.max(0, bal), status: 'closed', closed_at: new Date().toISOString() }).eq('id', c.id); if (error) throw error;
        if (c.holder_profile) await notify('user:' + c.holder_profile, L(`عهدتك ${c.cc_no} اتقفلت ✔`, `Your custody ${c.cc_no} is closed ✔`), { kind: 'cust', ref: c.id });
        m2.close(); m.close(); go('cust_all'); } catch (e) { fail(e); $('#rr-ok', m2.el).disabled = false; } };
  });
}

// ---------- registrations ----------
PAGES.cust_my = { t: 'عهدتي', ico: '💵', r: () => pageCustMine(), g: 'cust' };
PAGES.cust_all = { t: 'كل العهد (الحسابات)', ico: '🗂', r: () => pageCustAll(), g: 'cust' };
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'cust') return;
  CUST_MINE.filter(c => c.status === 'open' && (Date.now() - new Date(c.last_settle_at || c.issued_at)) / 864e5 > CUST_AGE).forEach(c => out.push({ txt: `⏰ ${L(`عهدتك ${c.cc_no} عدّى عليها أكتر من ${CUST_AGE} يوم — سجّل المصاريف واطلب تسوية`, `Your custody ${c.cc_no} is over ${CUST_AGE} days old — record expenses and request settlement`)}`, btn: L('افتح', 'Open'), cls: 'warn', fn: () => go('cust_my') }));
  if (!ccAcc()) return;
  const all = await q(() => fetchAll(() => S.sb.from('cash_custody').select('*').neq('status', 'closed'))) || [];
  const st = all.filter(c => c.status === 'settling'); if (st.length) out.push({ txt: `📤 <b>${st.length}</b> ${L('طلب تسوية عهدة مستني', 'custody settlements waiting')}: ${st.slice(0, 4).map(c => esc(c.holder_name)).join('، ')}`, btn: L('افتح', 'Open'), fn: () => go('cust_all') });
  const old = all.filter(c => c.status === 'open' && (Date.now() - new Date(c.last_settle_at || c.issued_at)) / 864e5 > CUST_AGE);
  if (old.length) out.push({ txt: `⏰ <b>${old.length}</b> ${L(`عهدة عدّى عليها أكتر من ${CUST_AGE} يوم من غير تسوية`, `custodies over ${CUST_AGE} days without settlement`)}: ${old.slice(0, 4).map(c => esc(c.holder_name)).join('، ')}`, btn: L('افتح', 'Open'), cls: 'warn', fn: () => go('cust_all') });
});
