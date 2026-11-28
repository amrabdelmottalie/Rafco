/* RAFCO ERP — planning & cost control (notes 9, 10): PM schedule (Gantt) → days / hours per department, hour allocation to
   engineers, money budgets per department in Project / Cost Control, daily fabrication & installation logs (who worked how many
   hours on which piece) → daily progress, tons per day, labour cost against the budget. */
'use strict';
const H_DAY = 9;                                     // 9 h × 6 days (Friday off)
const workDays = (a, b) => { if (!a || !b) return 0; let n = 0; const d = new Date(a), e = new Date(b); if (e < d) return 0; for (; d <= e; d.setDate(d.getDate() + 1)) if (d.getDay() !== 5) n++; return n; };
const addWorkDays = (a, n) => { const d = new Date(a); let k = 1; while (k < n) { d.setDate(d.getDate() + 1); if (d.getDay() !== 5) k++; } return d.toISOString().slice(0, 10); };
let RATES = null;
let RATES_AT = 0;
async function loadRates() { if (RATES && Date.now() - RATES_AT < 60000) return RATES; try { const { data } = await S.sb.rpc('hour_rates'); RATES = data || []; } catch (e) { RATES = RATES || []; } RATES_AT = Date.now(); return RATES; }
const avgRate = places => { const r = (RATES || []).filter(x => nz(x.rate) > 0 && (!places || places.includes(x.work_place))); return r.length ? r.reduce((a, x) => a + nz(x.rate), 0) / r.length : 0; };
const rateOfUser = id => nz((RATES || []).find(r => r.profile_id === id)?.rate);
const rateOfEmp = id => nz((RATES || []).find(r => r.employee_id === id)?.rate);
const SCH_STAGES = ['design', 'detailing', 'procurement', 'fabrication', 'installation'];
const BUD_ITEMS = { design: [['labour', 'ساعات التصميم', 'Design hours']], detailing: [['labour', 'ساعات الديتيلنج', 'Detailing hours']],
  procurement: [['material', 'خامات (حديد، بلتات، مسامير…)', 'Material']],
  fabrication: [['consumables', 'مستهلكات', 'Consumables'], ['cutting', 'ساعات التقطيع', 'Cutting hours'], ['fabrication', 'ساعات التصنيع (تجميع ولحام)', 'Fabrication hours (fit-up & welding)'], ['blasting', 'ساعات السفع والدهان', 'Blasting & painting hours']],
  installation: [['labour', 'ساعات التركيب', 'Erection hours'], ['consumables', 'مستهلكات الموقع', 'Site consumables'], ['equipment', 'معدات (كرين، مان ليفت)', 'Equipment (crane, man-lift)']] };
const FAB_STAGE_ITEM = { cut: 'cutting', st_fab: 'fabrication', st_weld: 'fabrication', st_blast: 'blasting', st_paint: 'blasting', st_deliv: 'fabrication' };
const stName = s => L(STAGES[s].ar, STAGES[s].en);

// ---------------- PM schedule (Gantt) inside the project screen ----------------
async function scheduleTab(B, code, prog) {
  const rows = await fetchAll(() => S.sb.from('project_schedule').select('*').eq('project_no', code).order('sort').order('id')).catch(() => []);
  const pm = can.pm(); const D = rows.length ? rows.map(r => ({ ...r })) : SCH_STAGES.map((st, i) => ({ stage: st, phase: null, title: '', start_date: '', end_date: '', days: '', hours: '', sort: i }));
  const draw = () => {
    const all = D.filter(r => r.start_date && r.end_date), t0 = all.length ? all.map(r => r.start_date).sort()[0] : today(), t1 = all.length ? all.map(r => r.end_date).sort().pop() : today();
    const span = Math.max(1, (new Date(t1) - new Date(t0)) / 864e5 + 1), pos = d => ((new Date(d) - new Date(t0)) / 864e5) / span * 100;
    const months = []; for (let d = new Date(t0.slice(0, 7) + '-01'); d <= new Date(t1); d.setMonth(d.getMonth() + 1)) months.push(d.toISOString().slice(0, 10));
    B.innerHTML = `<div class="card"><div style="display:flex;gap:10px;align-items:center"><h3 class="sec" style="margin:0">📅 ${L('الجدول الزمني للمشروع', 'Project schedule')}</h3><div class="grow"></div>
        ${pm ? `<button class="btn ghost sm" id="sc-add">+ ${L('بند / فيز', 'Row / phase')}</button><button class="btn green sm" id="sc-save">✔ ${L('حفظ وإبلاغ الأقسام', 'Save & notify departments')}</button>` : ''}</div>
      <p class="muted">${L('أيام العمل من السبت للخميس — 9 ساعات في اليوم. الساعات بتظهر لرئيس كل قسم كحد للمشروع، وتقدر تكتب الساعات بإيدك.', 'Working days Saturday–Thursday, 9 h a day. The hours show to each department head as the project limit; you can type the hours yourself.')}</p>
      <div class="tbl-wrap"><table class="lines sch-t"><thead><tr><th>${L('المرحلة', 'Stage')}</th><th>Phase</th><th>${L('البند', 'Item')}</th><th>${L('البداية', 'Start')}</th><th>${L('النهاية', 'Finish')}</th><th>${L('أيام عمل', 'Work days')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('بعد', 'After')}</th><th>${L('الإنجاز', 'Progress')}</th>${pm ? '<th></th>' : ''}</tr></thead><tbody>
      ${D.map((r, i) => `<tr><td><select data-r="${i}" data-k="stage" ${pm ? '' : 'disabled'}>${SCH_STAGES.map(s => `<option value="${s}" ${s === r.stage ? 'selected' : ''}>${esc(stName(s))}</option>`).join('')}</select></td>
        <td><input data-r="${i}" data-k="phase" value="${esc(r.phase ?? '')}" style="width:50px" class="ltr" ${pm ? '' : 'disabled'}></td><td><input data-r="${i}" data-k="title" value="${esc(r.title || '')}" ${pm ? '' : 'disabled'}></td>
        <td><input type="date" data-r="${i}" data-k="start_date" value="${esc(r.start_date || '')}" ${pm ? '' : 'disabled'}></td><td><input type="date" data-r="${i}" data-k="end_date" value="${esc(r.end_date || '')}" ${pm ? '' : 'disabled'}></td>
        <td><input data-r="${i}" data-k="days" value="${esc(r.days ?? '')}" style="width:60px" class="ltr" ${pm ? '' : 'disabled'}></td><td><input data-r="${i}" data-k="hours" value="${esc(r.hours ?? '')}" style="width:70px" class="ltr" ${pm ? '' : 'disabled'}></td>
        <td><select data-r="${i}" data-k="after" ${pm ? '' : 'disabled'}><option value=""></option>${D.map((x, j) => j !== i ? `<option value="${j}" ${String(r.after) === String(j) ? 'selected' : ''}>${j + 1}. ${esc(stName(x.stage))}${x.phase ? ' P' + x.phase : ''}</option>` : '').join('')}</select></td>
        <td>${pbar(prog?.[r.stage] || 0, 70)}</td>${pm ? `<td><span class="del-line" data-x="${i}">✕</span></td>` : ''}</tr>`).join('')}</tbody></table></div></div>
      <div class="card gantt"><div class="g-head">${months.map(mo => `<span style="left:${pos(mo)}%">${esc(mo.slice(0, 7))}</span>`).join('')}</div>
        ${D.map((r, i) => r.start_date && r.end_date ? `<div class="g-row"><div class="g-lab">${i + 1}. ${esc(stName(r.stage))}${r.phase ? ' P' + r.phase : ''} ${esc(r.title || '')}</div>
          <div class="g-track"><div class="g-bar" style="left:${pos(r.start_date)}%;width:${Math.max(0.8, pos(r.end_date) - pos(r.start_date) + 100 / span)}%"><i style="width:${Math.min(100, prog?.[r.stage] || 0)}%"></i><b>${fmt(r.days || workDays(r.start_date, r.end_date))}d</b></div>${today() >= t0 && today() <= t1 ? `<span class="g-now" style="left:${pos(today())}%"></span>` : ''}</div></div>` : '').join('')}</div>`;
    $$('[data-k]', B).forEach(x => x.onchange = () => { const r = D[Number(x.dataset.r)], k = x.dataset.k; r[k] = x.value;
      if (k === 'after' && x.value !== '' && D[Number(x.value)]?.end_date) { const d = new Date(D[Number(x.value)].end_date); d.setDate(d.getDate() + 1); if (d.getDay() === 5) d.setDate(d.getDate() + 1); r.start_date = d.toISOString().slice(0, 10); if (nz(r.days)) r.end_date = addWorkDays(r.start_date, nz(r.days)); }
      if (k === 'days' && r.start_date && nz(r.days)) r.end_date = addWorkDays(r.start_date, nz(r.days));
      if (['start_date', 'end_date'].includes(k) && r.start_date && r.end_date) r.days = workDays(r.start_date, r.end_date);
      if (k !== 'hours' && nz(r.days) && (!r._hEdited)) r.hours = nz(r.days) * H_DAY; if (k === 'hours') r._hEdited = true; draw(); });
    $$('[data-x]', B).forEach(x => x.onclick = () => { D.splice(Number(x.dataset.x), 1); draw(); });
    if ($('#sc-add', B)) $('#sc-add', B).onclick = () => { D.push({ stage: 'fabrication', phase: '', title: '', start_date: '', end_date: '', days: '', hours: '', sort: D.length }); draw(); };
    if ($('#sc-save', B)) $('#sc-save', B).onclick = async () => {
      await S.sb.from('project_schedule').delete().eq('project_no', code);
      const recs = D.filter(r => r.start_date || r.days).map((r, i) => ({ project_no: code, stage: r.stage, phase: r.phase === '' || r.phase == null ? null : Number(r.phase), title: r.title || null, start_date: r.start_date || null, end_date: r.end_date || null,
        days: nz(r.days) || workDays(r.start_date, r.end_date) || null, hours: nz(r.hours) || (nz(r.days) || workDays(r.start_date, r.end_date)) * H_DAY || null, sort: i, updated_by_name: ME().full_name || null }));
      if (recs.length) { const { error } = await S.sb.from('project_schedule').insert(recs); if (error) return fail(error); }
      await logEvent({ pcode: code }, 'note', L('الجدول الزمني اتحدّث: ', 'Schedule updated: ') + recs.map(r => `${stName(r.stage)}${r.phase ? ' P' + r.phase : ''} ${r.days || ''}d/${r.hours || ''}h`).join(' — '));
      toast(L('اتحفظ — الأقسام شايفة الأيام والساعات', 'Saved — departments now see their days & hours')); scheduleTab(B, code, prog); };
  };
  draw();
}

// ---------------- per-project limits for a department (time from the schedule, money from the budget) ----------------
async function deptLimits(stage) {
  await loadRates();
  const [sch, bud, alloc, wh, jobs] = await Promise.all([fetchAll(() => S.sb.from('project_schedule').select('*').eq('stage', stage)).catch(() => []),
    fetchAll(() => S.sb.from('project_budgets').select('*').eq('dept', stage)).catch(() => []), fetchAll(() => S.sb.from('hour_alloc').select('*').eq('stage', stage)).catch(() => []),
    fetchAll(() => S.sb.from('work_hours').select('project_no,hours,person_id,stage').eq('stage', stage)).catch(() => []), fetchAll(() => S.sb.from('eng_jobs').select('project_no,est_hours,assignee,status').eq('stage', stage).neq('status', 'cancelled')).catch(() => [])]);
  const codes = [...new Set([...sch.map(r => r.project_no), ...bud.map(r => r.project_no), ...alloc.map(r => r.project_no)])].sort();
  return codes.map(c => { const s = sch.filter(r => r.project_no === c), a = alloc.filter(r => r.project_no === c), w = wh.filter(r => r.project_no === c), est = jobs.filter(j => j.project_no === c);
    const limitH = s.reduce((x, r) => x + nz(r.hours), 0), days = s.reduce((x, r) => x + nz(r.days), 0), money = bud.filter(b => b.project_no === c).reduce((x, b) => x + nz(b.amount), 0);
    const allocH = a.reduce((x, r) => x + nz(r.hours), 0), allocC = a.reduce((x, r) => x + nz(r.hours) * rateOfUser(r.user_id), 0);
    const actH = w.reduce((x, r) => x + nz(r.hours), 0), actC = w.reduce((x, r) => x + nz(r.hours) * rateOfUser(r.person_id), 0);
    return { c, name: pname(c), limitH, days, start: s.map(r => r.start_date).filter(Boolean).sort()[0], end: s.map(r => r.end_date).filter(Boolean).sort().pop(), money, allocH, allocC, actH, actC, alloc: a, estH: est.reduce((x, j) => x + nz(j.est_hours), 0) }; });
}
const limPill = (v, lim) => !lim ? '' : v > lim + 0.01 ? `<span class="pill out">⛔ ${L('تخطّى الحد', 'over the limit')}</span>` : v >= lim * 0.85 ? `<span class="pill ret">${L('قرب من الحد', 'near the limit')}</span>` : `<span class="pill in">✅ ${L('جوه الحد', 'within')}</span>`;
async function deptLimitsCard(el, stage) {
  const rows = await deptLimits(stage); if (!rows.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">⏱ ${L('مشاريع القسم — الوقت والبادجت', 'Department projects — time & budget')}</h3><div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('المشروع', 'Project')}</th><th>${L('من — إلى', 'From — to')}</th><th>${L('أيام', 'Days')}</th>
    <th>${L('حد الساعات', 'Hour limit')}</th><th>${L('موزّع', 'Allocated')}</th><th>${L('فعلي', 'Actual')}</th><th>${L('الوقت', 'Time')}</th><th>${L('البادجت SAR', 'Budget SAR')}</th><th>${L('تكلفة الموزّع', 'Allocated cost')}</th><th>${L('التكلفة الفعلية', 'Actual cost')}</th><th>${L('الفلوس', 'Money')}</th><th></th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td><b class="ltr">${esc(r.c)}</b> ${esc(r.name)}</td><td class="num">${esc(r.start || '')} — ${esc(r.end || '')}</td><td class="num">${fmt(r.days)}</td><td class="num"><b>${fmt(r.limitH)}</b></td><td class="num">${fmt(r.allocH)}</td><td class="num">${fmt(r.actH)}</td>
      <td>${limPill(Math.max(r.allocH, r.actH), r.limitH)}<div>${pbar(r.limitH ? r.actH / r.limitH * 100 : 0, 70)}</div></td><td class="num">${r.money ? money(r.money) : '—'}</td><td class="num">${money(r.allocC)}</td><td class="num">${money(r.actC)}</td><td>${limPill(Math.max(r.allocC, r.actC), r.money)}</td>
      <td>${isHead(stage) ? `<button class="btn ghost sm" data-al="${i}">${L('توزيع الساعات', 'Distribute hours')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
  $$('[data-al]', el).forEach(b => b.onclick = () => allocHours(rows[Number(b.dataset.al)], stage, () => deptLimitsCard(el, stage)));
}
async function allocHours(r, stage, after) {
  await loadRates(); const us = (S._users || await fetchAll(() => S.sb.from('v_users').select('*')).catch(() => [])).filter(u => u.active !== false && ['engineer', 'engineering', 'dept_head', 'admin'].includes(u.role) && (!u.dept || u.dept === stage));
  const A = Object.fromEntries(r.alloc.map(a => [a.user_id, nz(a.hours)]));
  const m = modal({ wide: true, title: `${L('توزيع الساعات', 'Distribute hours')} — ${r.c} ${r.name} — ${stName(stage)}`, body: `
    <div class="kpis"><div class="kpi"><div class="v num">${fmt(r.limitH)}</div><div class="l">${L('ساعات المشروع (من الجدول الزمني)', 'Project hours (schedule)')}</div></div><div class="kpi"><div class="v num">${r.money ? money(r.money) : '—'}</div><div class="l">${L('بادجت القسم SAR', 'Department budget SAR')}</div></div></div>
    <table class="grid"><thead><tr><th>${L('المهندس', 'Engineer')}</th><th>${L('تكلفة الساعة', 'Hourly cost')}</th><th>${L('الساعات', 'Hours')}</th><th>${L('التكلفة', 'Cost')}</th></tr></thead><tbody>
    ${us.map(u => `<tr><td>${esc(u.full_name || '')}</td><td class="num">${rateOfUser(u.id) ? money(rateOfUser(u.id)) : `<span class="muted">${L('مش متسجل في HR', 'not in HR')}</span>`}</td><td><input type="number" min="0" step="0.5" data-u="${u.id}" value="${esc(A[u.id] || '')}" style="width:90px"></td><td class="num" data-c="${u.id}"></td></tr>`).join('')}</tbody></table>
    <div id="al-sum" class="pr-tot"></div>`, foot: `<button class="btn green" id="al-ok">${L('حفظ', 'Save')}</button>` });
  const calc = () => { let h = 0, c = 0; $$('[data-u]', m.el).forEach(x => { const v = nz(x.value), cc = v * rateOfUser(x.dataset.u); h += v; c += cc; $(`[data-c="${x.dataset.u}"]`, m.el).textContent = v ? money(cc) : ''; });
    $('#al-sum', m.el).innerHTML = `${L('الموزّع', 'Allocated')}: <b class="num">${fmt(h)} h</b> ${limPill(h, r.limitH)} — ${L('التكلفة', 'Cost')}: <b class="num">${money(c)}</b> ${limPill(c, r.money)}
      ${r.limitH ? ` — ${L('المتبقي', 'Remaining')}: <b class="num">${fmt(r.limitH - h)} h</b>` : ''}${r.money ? ` / <b class="num">${money(r.money - c)}</b>` : ''}`; };
  $$('[data-u]', m.el).forEach(x => x.oninput = calc); calc();
  $('#al-ok', m.el).onclick = async () => { await S.sb.from('hour_alloc').delete().eq('project_no', r.c).eq('stage', stage);
    const recs = $$('[data-u]', m.el).filter(x => nz(x.value) > 0).map(x => ({ project_no: r.c, stage, user_id: x.dataset.u, user_name: us.find(u => u.id === x.dataset.u)?.full_name || null, hours: nz(x.value) }));
    if (recs.length) { const { error } = await S.sb.from('hour_alloc').insert(recs); if (error) return fail(error); } m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); after(); };
}
// department work pages: add the limits card + cost hint when assigning
{ const base = pageEngWork; pageEngWork = async function (stage) { await base(stage); if (!isHead(stage) && !isAdm()) return; const d = document.createElement('div'); d.id = 'ew-lim'; $('#page .page-head').after(d); deptLimitsCard(d, stage); }; }
{ const base = assignJob; assignJob = function (j, stage) { base(j, stage); const m = $$('.modal-bg').pop(); if (!m || !$('#aj-u', m)) return;
    const box = document.createElement('div'); box.className = 'pr-tot'; $('#aj-h', m).closest('.form-grid').after(box);
    deptLimits(stage).then(rows => { const r = rows.find(x => x.c === j.project_no) || {};
      const upd = () => { const u = $('#aj-u', m).value, h = nz($('#aj-h', m).value), rt = rateOfUser(u), c = h * rt, usedH = nz(r.actH), usedC = nz(r.actC);
        box.innerHTML = `${L('تكلفة الساعات دي', 'Cost of these hours')}: <b class="num">${rt ? money(c) : L('المهندس مش متسجل في HR', 'engineer not in HR')}</b>
          ${r.limitH ? ` — ${L('حد ساعات المشروع', 'Project hour limit')} ${fmt(r.limitH)} (${L('متسجل', 'logged')} ${fmt(usedH)}) ${limPill(usedH + h, r.limitH)}` : ''}
          ${r.money ? ` — ${L('بادجت القسم', 'Dept budget')} ${money(r.money)} (${L('اتصرف', 'spent')} ${money(usedC)}) ${limPill(usedC + c, r.money)}` : ''}`; };
      $('#aj-u', m).onchange = upd; $('#aj-h', m).oninput = upd; upd(); }); }; }

// ---------------- Project / Cost Control: budgets per department ----------------
async function pagePcBudget() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('بادجت المشاريع حسب الأقسام', 'Project budgets by department')}</h1></div><div id="pb"></div>`;
  await pickProject($('#pb'), async () => (S.projects || []).filter(p => /^P\d+$/.test(p.project_no) || p.rfq_id).map(p => ({ code: p.project_no, name: p.name })), pcBudgetProject, S._pick);
}
async function pcActuals(code) {
  await loadRates();
  const [wh, wl, pos] = await Promise.all([fetchAll(() => S.sb.from('work_hours').select('*').eq('project_no', code)).catch(() => []), fetchAll(() => S.sb.from('work_logs').select('*').eq('project_no', code)).catch(() => []),
    fetchAll(() => S.sb.from('v_pos').select('*').eq('project_no', code).neq('status', 'cancelled')).catch(() => [])]);
  const A = {}; const add = (d, i, v, h = 0) => { const k = d + '|' + i; A[k] = A[k] || { v: 0, h: 0 }; A[k].v += v; A[k].h += h; };
  wh.forEach(w => add(w.stage, 'labour', nz(w.hours) * rateOfUser(w.person_id), nz(w.hours)));
  wl.forEach(w => { if (!nz(w.hours)) return; const it = w.dept === 'fabrication' ? (FAB_STAGE_ITEM[w.stage] || 'fabrication') : 'labour'; add(w.dept, it, nz(w.hours) * rateOfEmp(w.employee_id), nz(w.hours)); });
  pos.forEach(p => { if (p.category === 'consumables') add(p.pr_no && /inst/i.test(p.notes || '') ? 'installation' : 'fabrication', 'consumables', nz(p.subtotal)); else add('procurement', 'material', nz(p.subtotal)); });
  return A;
}
async function pcBudgetProject(code, el) {
  const [bud, A] = await Promise.all([fetchAll(() => S.sb.from('project_budgets').select('*').eq('project_no', code)).catch(() => []), pcActuals(code)]);
  const ed = ['admin', 'pm', 'accountant'].includes(ME().role) || (ME().role === 'dept_head' && !ME().dept);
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

// ---------------- daily logs: fabrication / installation supervisors ----------------
const LOG_ST = { fabrication: [['cut', 'قص (بارت)', 'Cutting (part)'], ...FAB_ST.map(([k, en, ar]) => [k, ar, en])], installation: INST_ST.map(([k, en, ar]) => [k, ar, en]) };
function earned(it, stage, hasParts) { if (stage === 'cut') return nz(it.weight_kg) * nz(it.qty || 1) * 0.10; if (FAB_ST.some(([k]) => k === stage)) return nz(it.weight_kg) * (hasParts ? 0.9 : 1) / 5; return nz(it.weight_kg) / 3; }
async function pageDaily(dept) {
  const canLog = isAdm() || ME().role === dept || isHead(dept);
  $('#page').innerHTML = `<div class="page-head"><h1>${dept === 'fabrication' ? L('التسجيل اليومي للتصنيع', 'Daily fabrication log') : L('التسجيل اليومي للتركيب', 'Daily installation log')}</h1></div>
    <div class="filters"><div><label>${L('اليوم', 'Day')}</label><input type="date" id="dl-d" value="${S._dld || today()}"></div><div><label>${L('المشروع', 'Project')}</label><select id="dl-p"><option value=""></option></select></div></div><div id="dl-b"></div>`;
  const its0 = await fetchAll(() => S.sb.from('fab_items').select('project_no').eq('approved', true).eq('kind', 'assembly').in('location', dept === 'fabrication' ? ['factory'] : ['site'])).catch(() => []);
  const ps = [...new Set(its0.map(i => i.project_no))].sort(); $('#dl-p').innerHTML = `<option value="">—</option>` + ps.map(c => `<option value="${esc(c)}" ${c === S._dlp ? 'selected' : ''}>${esc(c)} — ${esc(pname(c))}</option>`).join('');
  const load = async () => { S._dld = $('#dl-d').value; S._dlp = $('#dl-p').value; if (!S._dlp) { $('#dl-b').innerHTML = `<div class="empty">${L('اختار المشروع', 'Choose the project')}</div>`; return; } dailyProject(dept, S._dlp, S._dld, $('#dl-b'), canLog); };
  $('#dl-d').onchange = load; $('#dl-p').onchange = load; load();
}
async function dailyProject(dept, pno, day, el, canLog) {
  const [items, emps, logs] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true).order('mark').order('piece_no')),
    fetchAll(() => S.sb.from('v_people').select('*').eq('active', true)).catch(() => []), fetchAll(() => S.sb.from('work_logs').select('*').eq('project_no', pno).eq('dept', dept).eq('log_date', day).order('id')).catch(() => [])]);
  const wp = dept === 'fabrication' ? ['factory'] : ['installation', 'site'], people = emps.filter(e => wp.includes(e.work_place)).concat(emps.filter(e => !wp.includes(e.work_place) && e.work_place == null));
  const hasParts = items.some(i => i.kind === 'part');
  const pool = items.filter(i => dept === 'fabrication' ? (i.kind === 'part' || (i.kind === 'assembly' && !i.ready_ship)) : (i.kind === 'assembly' && i.location === 'site'));
  const stOpts = LOG_ST[dept];
  el.innerHTML = `${canLog ? `<div class="card"><h3 class="sec" style="margin-top:0">👷 ${L('العمال والساعات النهارده', 'Workers & hours today')}</h3>
      <div class="bulk"><label class="chk"><input type="checkbox" id="dl-wa"> ${L('الكل', 'All')}</label><input type="search" id="dl-wq" placeholder="${L('بحث', 'Search')}"><span>${L('ساعات لكل واحد', 'Hours each')}</span><input type="number" id="dl-h" value="9" style="width:70px"></div>
      <div class="dl-people">${people.map(e => `<label class="chk" data-n="${esc(String(e.name).toLowerCase())}"><input type="checkbox" data-e="${e.id}"> ${esc(e.name)} <span class="muted">${esc(e.position || '')}</span> <input type="number" class="dl-eh" data-eh="${e.id}" placeholder="9" style="width:55px"></label>`).join('') || `<span class="muted">${L('مفيش عمال متسجلين في HR بمكان الشغل ده', 'No workers registered in HR for this work place')}</span>`}</div></div>
    <div class="card"><h3 class="sec" style="margin-top:0">🔩 ${L('اشتغلوا على القطع دي', 'They worked on these pieces')}</h3>
      <div class="bulk"><span>${L('المرحلة', 'Stage')}</span><select id="dl-st">${stOpts.map(([k, ar, en]) => `<option value="${k}">${L(ar, en)}</option>`).join('')}</select><label class="chk"><input type="checkbox" id="dl-done" checked> ✔ ${L('المرحلة خلصت للقطع المحددة', 'stage finished for the selected pieces')}</label>
        <label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث بالمارك', 'Search mark')}"></div>
      <div class="tbl-wrap" style="max-height:360px"><table class="grid"><thead><tr><th></th><th>Mark</th><th>${L('النوع', 'Kind')}</th><th>${L('القطاع', 'Profile')}</th><th>${L('الوزن kg', 'Weight kg')}</th>${stOpts.map(([, ar, en]) => `<th>${L(ar, en)}</th>`).join('')}</tr></thead><tbody>
      ${pool.map(i => `<tr data-m="${esc(String(i.mark).toLowerCase())}"><td><input type="checkbox" data-id="${i.id}"></td><td class="ltr"><b>${esc(i.mark)}</b>${i.kind === 'assembly' ? '-' + (i.piece_no || 1) : ''}</td><td>${i.kind === 'part' ? 'Part' : 'Assembly'}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(nz(i.weight_kg) * (i.kind === 'part' ? nz(i.qty) : 1), 1)}</td>
        ${stOpts.map(([k]) => `<td>${k === 'cut' ? (i.kind === 'part' ? (i.cut ? '<span class="pill in">✔</span>' : '—') : '') : i.kind === 'assembly' ? ynh(i[k]) : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <button class="btn green" id="dl-save" style="margin-top:10px">✔ ${L('تسجيل', 'Record')}</button></div>` : ''}
    <div class="card"><h3 class="sec" style="margin-top:0">📋 ${L('المتسجل في اليوم ده', 'Recorded on this day')} — ${esc(day)}</h3>
      <p>${L('ساعات', 'Hours')}: <b class="num">${fmt(logs.reduce((a, l) => a + nz(l.hours), 0))}</b> — ${L('إنجاز بالوزن', 'Earned weight')}: <b class="num">${fmt(logs.reduce((a, l) => a + nz(l.weight_kg), 0) / 1000, 3)} t</b></p>
      <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('العامل', 'Worker')}</th><th>Mark</th><th>${L('المرحلة', 'Stage')}</th><th>${L('ساعات', 'Hours')}</th><th>${L('خلصت', 'Done')}</th><th>kg</th><th>${L('سجّله', 'By')}</th>${canLog ? '<th></th>' : ''}</tr></thead><tbody>
      ${logs.map(l => `<tr><td>${esc(l.employee_name || '—')}</td><td class="ltr">${esc(l.mark || '')}</td><td>${esc((stOpts.find(s => s[0] === l.stage) || [, l.stage, l.stage])[L(1, 2)] || l.stage || '')}</td><td class="num">${l.hours ? fmt(l.hours, 2) : ''}</td><td>${l.done ? '✔' : ''}</td><td class="num">${l.weight_kg ? fmt(l.weight_kg, 1) : ''}</td><td>${esc(l.created_by_name || '')}</td>${canLog ? `<td><span class="del-line" data-dl="${l.id}">✕</span></td>` : ''}</tr>`).join('') || `<tr><td colspan="8" class="empty">—</td></tr>`}</tbody></table></div></div>`;
  if (!canLog) return;
  wireSel(el);
  $('#dl-wa', el).onchange = e => $$('[data-e]', el).forEach(c => { if (c.closest('label').style.display !== 'none') c.checked = e.target.checked; });
  $('#dl-wq', el).oninput = e => { const v = e.target.value.trim().toLowerCase(); $$('.dl-people label', el).forEach(l => l.style.display = !v || l.dataset.n.includes(v) ? '' : 'none'); };
  $$('[data-dl]', el).forEach(x => x.onclick = async () => { if (!(await confirmBox(L('حذف السطر ده؟', 'Delete this line?')))) return; await S.sb.from('work_logs').delete().eq('id', Number(x.dataset.dl)); dailyProject(dept, pno, day, el, canLog); });
  $('#dl-save', el).onclick = async () => {
    const ws = $$('[data-e]:checked', el).map(c => { const e = people.find(p => String(p.id) === c.dataset.e); return { e, h: nz($(`[data-eh="${c.dataset.e}"]`, el).value) || nz($('#dl-h', el).value) }; });
    const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id)), sel = pool.filter(i => ids.includes(i.id)), stg = $('#dl-st', el).value, done = $('#dl-done', el).checked;
    if (!ws.length && !sel.length) return toast(L('حدد العمال والقطع', 'Select workers and pieces'), true);
    const targets = sel.filter(i => stg === 'cut' ? i.kind === 'part' : i.kind === 'assembly');
    const recs = [], by = ME().full_name || ME().email;
    for (const { e, h } of ws) { if (!targets.length) recs.push({ log_date: day, project_no: pno, dept, employee_id: e.id, employee_name: e.name, stage: stg, hours: h, created_by_name: by });
      else for (const it of targets) recs.push({ log_date: day, project_no: pno, dept, employee_id: e.id, employee_name: e.name, item_id: it.id, mark: it.mark + (it.kind === 'assembly' ? '-' + (it.piece_no || 1) : ''), stage: stg, hours: Math.round(h / targets.length * 100) / 100, created_by_name: by }); }
    if (done) for (const it of targets) { const already = stg === 'cut' ? it.cut : it[stg] === 'yes'; if (already) continue;
      recs.push({ log_date: day, project_no: pno, dept, item_id: it.id, mark: it.mark + (it.kind === 'assembly' ? '-' + (it.piece_no || 1) : ''), stage: stg, hours: 0, done: true, weight_kg: Math.round(earned(it, stg, hasParts) * 100) / 100, created_by_name: by }); }
    try {
      for (let i = 0; i < recs.length; i += 300) { const { error } = await S.sb.from('work_logs').insert(recs.slice(i, i + 300)); if (error) throw error; }
      if (done && targets.length) { const tid = targets.map(t => t.id); const patch = stg === 'cut' ? { cut: true } : { [stg]: 'yes' }; patch.updated_at = new Date().toISOString();
        for (let i = 0; i < tid.length; i += 300) { const { error } = await S.sb.from('fab_items').update(patch).in('id', tid.slice(i, i + 300)); if (error) throw error; }
        const { data: o } = await S.sb.from('project_orders').select('id').eq('project_no', pno).eq('stage', dept).eq('status', 'issued').limit(1).maybeSingle();
        if (o) await S.sb.from('project_orders').update({ status: 'started', started_at: new Date().toISOString() }).eq('id', o.id); }
      toast(`✔ ${recs.length} ${L('سطر', 'lines')}`); dailyProject(dept, pno, day, el, canLog);
    } catch (e) { fail(e); }
  };
}

// ---------------- output chart: tons per day by project (PM) ----------------
async function outputChart(el, dept, days = 30, pno = null) {
  const from = new Date(); from.setDate(from.getDate() - days + 1); const f0 = from.toISOString().slice(0, 10);
  let q = S.sb.from('work_logs').select('log_date,project_no,weight_kg,hours').eq('dept', dept).gte('log_date', f0); if (pno) q = q.eq('project_no', pno);
  const logs = await fetchAll(() => q).catch(() => []);
  const dates = []; for (let d = new Date(f0); d <= new Date(today()); d.setDate(d.getDate() + 1)) dates.push(d.toISOString().slice(0, 10));
  const projs = [...new Set(logs.map(l => l.project_no))].sort(), COL = ['#1f3160', '#c8102e', '#2a9d8f', '#e9a03b', '#6d4c9f', '#3d7ea6', '#8a5a44', '#5b8c3a'];
  const by = {}; logs.forEach(l => { const k = l.log_date + '|' + l.project_no; by[k] = (by[k] || 0) + nz(l.weight_kg) / 1000; });
  const tot = d => projs.reduce((a, p) => a + (by[d + '|' + p] || 0), 0), mx = Math.max(0.5, ...dates.map(tot));
  const W = 760, H = 220, bw = W / dates.length;
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">📊 ${dept === 'fabrication' ? L('طن مُصنّع في اليوم', 'Tons fabricated per day') : L('طن مُركّب في اليوم', 'Tons erected per day')} — ${L('آخر', 'last')} ${days} ${L('يوم', 'days')}</h3>
    ${logs.length ? `<svg viewBox="0 0 ${W} ${H + 40}" class="out-chart">${[0, .25, .5, .75, 1].map(f => `<line x1="0" x2="${W}" y1="${H - f * H}" y2="${H - f * H}" stroke="#e3e7ef"/><text x="2" y="${H - f * H - 2}" font-size="10" fill="#667">${fmt(mx * f, 1)} t</text>`).join('')}
      ${dates.map((d, i) => { let y = H; return projs.map((p, k) => { const v = by[d + '|' + p] || 0; if (!v) return ''; const h = v / mx * H; y -= h; return `<rect x="${i * bw + 2}" y="${y}" width="${Math.max(1, bw - 4)}" height="${h}" fill="${COL[k % COL.length]}"><title>${d} ${p}: ${fmt(v, 2)} t</title></rect>`; }).join('')
        + (i % Math.ceil(dates.length / 10) === 0 ? `<text x="${i * bw + bw / 2}" y="${H + 14}" font-size="9" text-anchor="middle" fill="#667">${d.slice(5)}</text>` : ''); }).join('')}</svg>
      <div class="legend">${projs.map((p, k) => `<span><i style="background:${COL[k % COL.length]}"></i>${esc(p)} ${esc(pname(p))} — <b class="num">${fmt(logs.filter(l => l.project_no === p).reduce((a, l) => a + nz(l.weight_kg), 0) / 1000, 2)} t</b></span>`).join('')}</div>
      <p class="muted">${L('المتوسط', 'Average')}: <b class="num">${fmt(dates.reduce((a, d) => a + tot(d), 0) / dates.filter(d => tot(d) > 0).length || 0, 2)} t</b> ${L('في يوم الشغل', 'per working day')} — ${L('ساعات', 'Hours')}: <b class="num">${fmt(logs.reduce((a, l) => a + nz(l.hours), 0))}</b></p>`
      : `<div class="muted">${L('لسه مفيش تسجيل يومي', 'No daily logs yet')}</div>`}</div>`;
}
async function pageOutput() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('إنتاجية المصنع والموقع', 'Factory & site output')}</h1><div class="grow"></div><select id="po-d"><option value="30">30 ${L('يوم', 'days')}</option><option value="14">14</option><option value="60">60</option><option value="90">90</option></select></div><div id="po-f"></div><div id="po-i"></div>`;
  const run = () => { const d = Number($('#po-d').value); outputChart($('#po-f'), 'fabrication', d); outputChart($('#po-i'), 'installation', d); }; $('#po-d').onchange = run; run();
}
// PM project screen: per-phase fabrication progress + daily chart; schedule tab
{ const base = pmFab; pmFab = function (el, prog) { base(el, prog);
    const ph = [...new Set(prog.items.map(i => i.phase || 1))].sort((a, b) => a - b);
    if (ph.length > 1) el.insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">${L('أوامر التصنيع حسب الفيز', 'Fabrication orders by phase')}</h3><table class="grid"><tbody>${ph.map(x => { const f = fabProgress(prog.items.filter(i => (i.phase || 1) === x));
      return `<tr><td><b>Phase ${x}</b></td><td>${pbar(f.total, 200)}</td><td class="num">${fmt(f.wa / 1000, 2)} t</td><td>${f.ready}/${f.asm} ${L('جاهزة', 'ready')}</td></tr>`; }).join('')}</tbody></table></div>`);
    const d = document.createElement('div'); el.appendChild(d); const pn = prog.items[0]?.project_no; if (pn) outputChart(d, 'fabrication', 30, pn); }; }
{ const base = pmInst; pmInst = async function (el, p, prog) { await base(el, p, prog); const d = document.createElement('div'); el.appendChild(d); outputChart(d, 'installation', 30, p.project_no); }; }
{ const base = openProject; openProject = async function (code, tab) {
    await base(code, tab === 'sch' ? 'design' : tab);
    const bar = $('.stage-tabs'); if (!bar || $('[data-st="sch"]', bar)) return;
    bar.insertAdjacentHTML('beforeend', `<a data-st="sch"><div class="t">📅 ${L('الجدول الزمني', 'Schedule')}</div></a>`);
    const a = $('[data-st="sch"]', bar), others = $$('a', bar).filter(x => x !== a);
    a.onclick = async () => { $$('a', bar).forEach(x => x.classList.toggle('active', x === a)); const prog = await stageProgress(code); scheduleTab($('#pj-body'), code, prog); };
    others.forEach(x => x.addEventListener('click', () => a.classList.remove('active')));
    if (tab === 'sch') a.onclick(); }; }

PAGES.fab_daily = { t: 'التسجيل اليومي', ico: '🗓', r: () => pageDaily('fabrication'), g: 'fab' };
PAGES.inst_daily = { t: 'التسجيل اليومي للتركيب', ico: '🗓', r: () => pageDaily('installation'), g: 'inst' };
PAGES.pm_output = { t: 'الإنتاجية (طن / يوم)', ico: '📊', r: () => pageOutput(), g: 'pm' };
PAGES.pc_budget = { t: 'بادجت المشاريع', ico: '💰', r: () => pagePcBudget(), g: 'pc' };
Object.assign(EN, { 'التسجيل اليومي': 'Daily log', 'التسجيل اليومي للتركيب': 'Daily erection log', 'الإنتاجية (طن / يوم)': 'Output (t / day)', 'بادجت المشاريع': 'Project budgets', 'النستنج': 'Nesting', 'طلبات الشراء من الأقسام': 'Department purchase requests' });
MODULES.pc.roles = [...new Set([...MODULES.pc.roles, 'admin'])];
