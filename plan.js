/* RAFCO ERP — planning & cost control (notes 9, 10): PM schedule (Gantt) → days / hours per department, hour allocation to
   engineers, money budgets per department in Project / Cost Control, daily fabrication & installation logs (who worked how many
   hours on which piece) → daily progress, tons per day, labour cost against the budget. */
'use strict';
// 9 h × 6 days (Friday off)
const addWorkDays = (a, n) => { const d = new Date(a); let k = 1; while (k < n) { d.setDate(d.getDate() + 1); if (d.getDay() !== 5) k++; } return d.toYMD(); };
const SCH_STAGES = ['design', 'detailing', 'procurement', 'fabrication', 'installation'];
const stName = s => L(STAGES[s].ar, STAGES[s].en);

// ---------------- PM schedule (Gantt) inside the project screen ----------------
// replaced later — see the newer version

// ---------------- per-project limits for a department (time from the schedule, money from the budget) ----------------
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
{ const base = assignJob; assignJob = function (j, stage) { base(j, stage); const m = $$('.modal-bg').pop(); if (!m || !$('#aj-u', m)) return;
    const box = document.createElement('div'); box.className = 'pr-tot'; $('#aj-h', m).closest('.form-grid').after(box);
    deptLimits(stage).then(rows => { const r = rows.find(x => x.c === j.project_no) || {};
      const upd = () => { const u = $('#aj-u', m).value, h = nz($('#aj-h', m).value), rt = rateOfUser(u), c = h * rt, usedH = nz(r.actH), usedC = nz(r.actC);
        box.innerHTML = `${L('تكلفة الساعات دي', 'Cost of these hours')}: <b class="num">${rt ? money(c) : L('المهندس مش متسجل في HR', 'engineer not in HR')}</b>
          ${r.limitH ? ` — ${L('حد ساعات المشروع', 'Project hour limit')} ${fmt(r.limitH)} (${L('متسجل', 'logged')} ${fmt(usedH)}) ${limPill(usedH + h, r.limitH)}` : ''}
          ${r.money ? ` — ${L('بادجت القسم', 'Dept budget')} ${money(r.money)} (${L('اتصرف', 'spent')} ${money(usedC)}) ${limPill(usedC + c, r.money)}` : ''}`; };
      $('#aj-u', m).onchange = upd; $('#aj-h', m).oninput = upd; upd(); }); }; }

// ---------------- Project / Cost Control: budgets per department ----------------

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
  const wp = dept === 'fabrication' ? ['factory'] : ['installation', 'site'], people = emps.filter(e => wp.includes(e.work_place)).concat(emps.filter(e => !wp.includes(e.work_place) && (e.work_place == null || (dept === 'fabrication' && e.emp_type === 'daily'))));   // 2.26 (N20): daily workers can work in the factory too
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
async function pageOutput() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('إنتاجية المصنع والموقع', 'Factory & site output')}</h1><div class="grow"></div><select id="po-d"><option value="30">30 ${L('يوم', 'days')}</option><option value="14">14</option><option value="60">60</option><option value="90">90</option></select></div><div id="po-f"></div><div id="po-i"></div>`;
  const run = () => { const d = Number($('#po-d').value); outputChart($('#po-f'), 'fabrication', d); outputChart($('#po-i'), 'installation', d); }; $('#po-d').onchange = run; run();
}
// PM project screen: per-phase fabrication progress + daily chart; schedule tab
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
