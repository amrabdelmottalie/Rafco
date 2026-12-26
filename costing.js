/* RAFCO ERP — Project costing — cost, hours, budget
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from hr.js ──
async function pcData(month) {
  const from = month + '-01', to = new Date(new Date(from).getFullYear(), new Date(from).getMonth() + 1, 1).toYMD();
  const [hrs, emps] = await Promise.all([fetchAll(() => S.sb.from('work_hours').select('*').gte('work_date', from).lt('work_date', to).order('work_date')),
    can.hr() || hasR(['accountant']) ? fetchAll(() => S.sb.from('employees').select('id,name,salary,profile_id,work_place')).catch(() => []) : Promise.resolve([])]);
  const rateOf = h => { const e = emps.find(x => (h.employee_id && x.id === h.employee_id) || (h.person_id && x.profile_id === h.person_id)); return e && e.salary ? nz(e.salary) / HOURS_MONTH : null; };
  hrs.forEach(h => { h.rate = rateOf(h); h.cost = h.rate === null ? null : h.rate * nz(h.hours); });
  return { hrs, emps, showCost: emps.length > 0 };
}
async function pagePcHours() {
  const month = S._pcm || today().slice(0, 7);
  const [{ hrs, showCost }, people] = await Promise.all([pcData(month), fetchAll(() => S.sb.from('v_people').select('*').eq('active', true).order('name')).catch(() => [])]);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('ساعات العمل', 'Work hours')}</h1><div class="grow"></div><button class="btn green" id="ph-new">+ ${L('تسجيل ساعات', 'Log hours')}</button></div>
    <div class="filters"><div><label>${L('الشهر', 'Month')}</label><input type="month" id="ph-m" value="${month}"></div><div><label>${L('المشروع', 'Project')}</label><select id="ph-p">${projOptions('')}</select></div>
      <div><label>${L('الشخص', 'Person')}</label><select id="ph-u"><option value="">${L('الكل', 'All')}</option>${[...new Set(hrs.map(h => h.person_name))].sort().map(n => `<option>${esc(n)}</option>`).join('')}</select></div></div><div id="ph-g"></div>
    <p class="muted">${L('ساعات المهندسين بتتسجل أوتوماتيك كل يوم من العداد. عمال المصنع والموقع من "ورقة اليوم"، وباقي الموظفين من "يومي".', 'Engineers’ hours are logged every day by the timer; workshop and site staff on the Day sheet, everyone else on My day.')}</p>`;
  const g = grid($('#ph-g'), { rows: [], footer: true, cols: [{ key: 'work_date', label: L('التاريخ', 'Date'), f: h => `<span class="num">${esc(h.work_date)}</span>` }, { key: 'person_name', label: L('الشخص', 'Person') },
    { key: 'project_no', label: L('المشروع', 'Project'), f: h => h.project_no ? `<span class="ltr">${esc(h.project_no)}</span>` : `<span class="pill gray">${L('أوفر هيد', 'Overhead')}</span>` }, { key: 'stage', label: L('المرحلة', 'Stage'), f: h => esc(STAGES[h.stage] ? L(STAGES[h.stage].ar, STAGES[h.stage].en) : posDeptName(h.stage) || '') },
    { key: 'hours', label: L('الساعات', 'Hours'), num: true, sum: true }].concat(showCost ? [{ key: 'cost', label: L('التكلفة SAR', 'Cost SAR'), num: true, sum: true }] : []).concat([{ key: 'note', label: L('ملاحظات', 'Notes') }]) });
  const filter = () => { const p = $('#ph-p').value, u = $('#ph-u').value; g.set(hrs.filter(h => (!p || h.project_no === p) && (!u || h.person_name === u))); };
  $('#ph-p').onchange = filter; $('#ph-u').onchange = filter; $('#ph-m').onchange = e => { S._pcm = e.target.value; go('pc_hours'); }; filter();
  $('#ph-new').onclick = () => {
    const m = modal({ title: L('تسجيل ساعات عمل', 'Log work hours'), body: `<div class="form-grid"><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="lh-d" value="${today()}"></div>
        <div class="field span2"><label>${L('الشخص', 'Person')}</label><select id="lh-e">${people.map(e => `<option value="${e.id}">${esc(e.name)} — ${esc(e.position || '')}</option>`).join('')}</select></div>
        <div class="field"><label>${L('المشروع', 'Project')}</label><select id="lh-p">${projOptions('', false)}</select></div>
        <div class="field"><label>${L('المرحلة', 'Stage')}</label><select id="lh-s">${Object.entries(STAGES).map(([k, s]) => `<option value="${k}">${L(s.ar, s.en)}</option>`).join('')}</select></div>
        <div class="field"><label>${L('الساعات', 'Hours')}</label><input type="number" id="lh-h" value="9" step="0.5"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="lh-n"></div></div>`,
      foot: `<button class="btn green" id="lh-ok">${L('حفظ', 'Save')}</button>` });
    $('#lh-ok', m.el).onclick = async () => { const e = people.find(x => String(x.id) === $('#lh-e', m.el).value); if (!e) return toast(L('اختار الشخص', 'Choose the person'), true);
      const { error } = await S.sb.from('work_hours').insert({ work_date: $('#lh-d', m.el).value, employee_id: e.id, person_id: e.profile_id || null, person_name: e.name, project_no: $('#lh-p', m.el).value || null,
        stage: $('#lh-s', m.el).value, hours: Number($('#lh-h', m.el).value) || 0, note: $('#lh-n', m.el).value.trim() || null }); if (error) return fail(error); m.close(); go('pc_hours'); };
  };
}
async function pagePcCost() {
  const month = S._pcm || today().slice(0, 7);
  const { hrs, emps, showCost } = await pcData(month);
  const byP = {}, byJ = {};
  hrs.forEach(h => { const p = byP[h.person_name] = byP[h.person_name] || { name: h.person_name, hours: 0, cost: 0, projects: new Set() }; p.hours += nz(h.hours); p.cost += nz(h.cost); if (h.project_no) p.projects.add(h.project_no);
    const k = h.project_no || '—'; const j = byJ[k] = byJ[k] || { project_no: k, hours: 0, cost: 0, people: new Set(), st: {} }; j.hours += nz(h.hours); j.cost += nz(h.cost); j.people.add(h.person_name); j.st[h.stage] = (j.st[h.stage] || 0) + nz(h.hours); });
  if (showCost) emps.forEach(e => { if (!byP[e.name] && e.salary) byP[e.name] = { name: e.name, hours: 0, cost: 0, projects: new Set() }; });
  $('#page').innerHTML = `<div class="page-head"><h1>${L('بروجكت / كوست كنترول', 'Project / Cost Control')}</h1><div class="grow"></div><input type="month" id="pc-m" value="${month}"></div>
    <div class="kpis"><div class="kpi"><div class="v num">${fmt(hrs.reduce((a, h) => a + nz(h.hours), 0))}</div><div class="l">${L('ساعات الشهر', 'Hours this month')}</div></div>
      ${showCost ? `<div class="kpi"><div class="v num">${money(hrs.reduce((a, h) => a + nz(h.cost), 0))}</div><div class="l">${L('تكلفة العمالة SAR', 'Labour cost SAR')}</div></div>` : ''}
      <div class="kpi"><div class="v num">${HOURS_MONTH}</div><div class="l">${L('ساعات الشهر المتاحة للفرد (9×6)', 'Available hours per person (9×6)')}</div></div></div>
    <h3 class="sec">${L('لكل شخص', 'Per person')}</h3><div id="pc-p"></div><h3 class="sec">${L('لكل مشروع', 'Per project')}</h3><div id="pc-j"></div>`;
  $('#pc-m').onchange = e => { S._pcm = e.target.value; go('pc_cost'); };
  grid($('#pc-p'), { rows: Object.values(byP).sort((a, b) => b.hours - a.hours), footer: true, cols: [{ key: 'name', label: L('الشخص', 'Person') }, { key: 'hours', label: L('الساعات', 'Hours'), num: true, sum: true },
    { key: 'util', label: L('الاستغلال', 'Utilisation'), f: p => pbar(p.hours / HOURS_MONTH * 100, 100) }, { key: 'free', label: L('ساعات فاضية / زيادة', 'Idle / overtime'), f: p => `<span class="num ${p.hours > HOURS_MONTH ? 'neg' : ''}">${fmt(HOURS_MONTH - p.hours)}</span>` },
    { key: 'np', label: L('عدد المشاريع', 'Projects'), f: p => `<span class="num">${p.projects.size}</span>` }].concat(showCost ? [{ key: 'cost', label: L('التكلفة SAR', 'Cost SAR'), num: true, sum: true }] : []) });
  grid($('#pc-j'), { rows: Object.values(byJ).sort((a, b) => b.hours - a.hours), footer: true, onRow: j => j.project_no !== '—' && openProject(j.project_no), cols: [
    { key: 'project_no', label: L('المشروع', 'Project'), f: j => `<b class="ltr">${esc(j.project_no)}</b> ${esc(pname(j.project_no))}` }, { key: 'hours', label: L('الساعات', 'Hours'), num: true, sum: true },
    { key: 'st', label: L('توزيع الساعات', 'By stage'), f: j => Object.entries(j.st).map(([s, h]) => `<span class="pill gray">${esc(STAGES[s] ? L(STAGES[s].ar, STAGES[s].en) : s)} ${fmt(h)}</span>`).join(' ') },
    { key: 'pp', label: L('الأشخاص', 'People'), f: j => `<span class="num">${j.people.size}</span>` }].concat(showCost ? [{ key: 'cost', label: L('تكلفة العمالة SAR', 'Labour cost SAR'), num: true, sum: true }] : []) });
}

// ── from plan.js ──
const avgRate = places => { const r = (RATES || []).filter(x => nz(x.rate) > 0 && (!places || places.includes(x.work_place))); return r.length ? r.reduce((a, x) => a + nz(x.rate), 0) / r.length : 0; };
const BUD_ITEMS = { design: [['labour', 'ساعات التصميم', 'Design hours']], detailing: [['labour', 'ساعات الديتيلنج', 'Detailing hours']],
  procurement: [['material', 'خامات (حديد، بلتات، مسامير…)', 'Material']],
  fabrication: [['consumables', 'مستهلكات', 'Consumables'], ['cutting', 'ساعات التقطيع', 'Cutting hours'], ['fabrication', 'ساعات التصنيع (تجميع ولحام)', 'Fabrication hours (fit-up & welding)'], ['blasting', 'ساعات السفع والدهان', 'Blasting & painting hours']],
  installation: [['labour', 'ساعات التركيب', 'Erection hours'], ['consumables', 'مستهلكات الموقع', 'Site consumables'], ['equipment', 'معدات (كرين، مان ليفت)', 'Equipment (crane, man-lift)']] };
async function pagePcBudget() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('بادجت المشاريع حسب الأقسام', 'Project budgets by department')}</h1></div><div id="pb"></div>`;
  await pickProject($('#pb'), async () => (S.projects || []).filter(p => /^P\d+$/.test(p.project_no) || p.rfq_id).map(p => ({ code: p.project_no, name: p.name })), pcBudgetProject, S._pick);
}
async function pcBudgetProject(code, el) {
  const [bud, A] = await Promise.all([fetchAll(() => S.sb.from('project_budgets').select('*').eq('project_no', code)).catch(() => []), pcActuals(code)]);
  const ed = hasR(['admin', 'pm', 'accountant']) || (ME().role === 'dept_head' && !ME().dept);
  const val = (d, i) => nz(bud.find(b => b.dept === d && b.item === i)?.amount);
  let gB = 0, gA = 0;
  el.innerHTML = `<div class="card"><table class="grid bud"><thead><tr><th>${L('القسم', 'Department')}</th><th>${L('البند', 'Item')}</th><th>${L('البادجت SAR', 'Budget SAR')}</th><th>${L('يعادل ساعات', '≈ hours')}</th><th>${L('الفعلي SAR', 'Actual SAR')}</th><th>${L('ساعات فعلية', 'Actual h')}</th><th>${L('المتبقي', 'Remaining')}</th><th></th></tr></thead><tbody>
    ${SCH_STAGES.map(d => BUD_ITEMS[d].map(([i, ar, en], k) => { const b = val(d, i), a = A[d + '|' + i] || { v: 0, h: 0 }; gB += b; gA += a.v;
      const ar0 = a.h ? a.v / a.h : avgRate(d === 'fabrication' ? ['factory'] : d === 'installation' ? ['installation', 'site'] : ['office']) || avgRate();
      return `<tr>${k === 0 ? `<td rowspan="${BUD_ITEMS[d].length}"><b>${esc(stName(d))}</b></td>` : ''}<td>${L(ar, en)}</td><td>${ed ? `<input type="number" data-b="${d}|${i}" value="${b || ''}" style="width:120px">` : `<span class="num">${money(b)}</span>`}</td>
        <td class="num">${/labour|cutting|fabrication|blasting/.test(i) && b && ar0 ? fmt(b / ar0, 0) + ' h' : ''}</td><td class="num">${money(a.v)}</td><td class="num">${a.h ? fmt(a.h) : ''}</td><td class="num ${b - a.v < 0 ? 'neg' : ''}">${b ? money(b - a.v) : ''}</td><td>${limPill(a.v, b)}</td></tr>`; }).join('')).join('')}
    <tr class="tot"><td colspan="2">${L('الإجمالي', 'Total')}</td><td class="num">${money(gB)}</td><td></td><td class="num">${money(gA)}</td><td></td><td class="num">${money(gB - gA)}</td><td>${limPill(gA, gB)}</td></tr></tbody></table>
    ${ed ? `<button class="btn green" id="pb-save" style="margin-top:10px">✔ ${L('حفظ البادجت', 'Save the budget')}</button>` : ''}
    <p class="muted">${L('الساعات بتتحول لفلوس من راتب كل شخص في HR (الراتب ÷ 234 ساعة). المشتريات من أوامر الشراء، والمستهلكات من أوامر شراء المستهلكات.', 'Hours turn into money from each person’s salary in HR (salary ÷ 234 h). Material from purchase orders, consumables from consumables POs.')}</p></div>`;
  if ($('#pb-save', el)) $('#pb-save', el).onclick = async () => {
    const recs = $$('[data-b]', el).map(x => { const [d, i] = x.dataset.b.split('|'); return { project_no: code, dept: d, item: i, amount: nz(x.value), updated_by_name: ME().full_name || null, updated_at: new Date().toISOString() }; });
    const { error } = await S.sb.from('project_budgets').upsert(recs, { onConflict: 'project_no,dept,item' }); if (error) return fail(error);
    await logEvent({ pcode: code }, 'note', L('بادجت المشروع اتحدّث: ', 'Project budget updated: ') + money(recs.reduce((a, r) => a + r.amount, 0)) + ' SAR'); toast(L('اتحفظ ✔', 'Saved ✔')); pcBudgetProject(code, el); };
}
