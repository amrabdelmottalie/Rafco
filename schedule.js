/* RAFCO ERP — Planning — work days, rates, schedule / Gantt, department limits
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from plan.js ──
const H_DAY = 9;
const workDays = (a, b) => { if (!a || !b) return 0; let n = 0; const d = new Date(a), e = new Date(b); if (e < d) return 0; for (; d <= e; d.setDate(d.getDate() + 1)) if (d.getDay() !== 5) n++; return n; };
let RATES = null;
let RATES_AT = 0;
async function loadRates() { if (RATES && Date.now() - RATES_AT < 60000) return RATES; try { const { data } = await S.sb.rpc('hour_rates'); RATES = data || []; } catch (e) { RATES = RATES || []; } RATES_AT = Date.now(); return RATES; }
const rateOfUser = id => nz((RATES || []).find(r => r.profile_id === id)?.rate);
const rateOfEmp = id => nz((RATES || []).find(r => r.employee_id === id)?.rate);
const FAB_STAGE_ITEM = { cut: 'cutting', st_fab: 'fabrication', st_weld: 'fabrication', st_blast: 'blasting', st_paint: 'blasting', st_deliv: 'fabrication' };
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

// ── from r4e.js ──
{ const base = pcActuals; pcActuals = async function (code) { const A = await base(code); try { const { eq, cost } = await equipData(code); const v = eq.reduce((a, e) => a + cost(e), 0); if (v) { const k = 'installation|equipment'; A[k] = A[k] || { v: 0, h: 0 }; A[k].v += v; } } catch (e) {} return A; }; }

// ── from r10.js ──
const isWD = d => d.getUTCDay() !== 5;
const nextWD = s => { const d = SD(s); while (!isWD(d)) d.setUTCDate(d.getUTCDate() + 1); return SS(d); };
function wdIdx(base, s) { const b = SD(base), t = SD(nextWD(s)); let n = 0; const d = new Date(b);
  if (t >= b) { while (d < t) { d.setUTCDate(d.getUTCDate() + 1); if (isWD(d)) n++; } } else { while (d > t) { d.setUTCDate(d.getUTCDate() - 1); if (isWD(d)) n--; } } return n; }
function wdDate(base, i) { const d = SD(base); let n = 0; const st = i >= 0 ? 1 : -1; while (n !== i) { d.setUTCDate(d.getUTCDate() + st); if (isWD(d)) n += st; } return SS(d); }
const uidNew = () => Math.random().toString(36).slice(2, 10);
function schCompute(D, prog) {
  const n = D.length;
  D.forEach((r, i) => { r.is_summary = i < n - 1 && nz(D[i + 1].level) > nz(r.level); r.dur = r.is_summary ? r.dur : Math.max(0, Math.round(nz(r.dur))); });
  const kids = i => { const out = []; for (let j = i + 1; j < n && nz(D[j].level) > nz(D[i].level); j++) if (!D[j].is_summary) out.push(j); return out; };
  const byUid = Object.fromEntries(D.map((r, i) => [r.uid, i]));
  const starts = D.filter(r => !r.is_summary && r.start).map(r => r.start).sort();
  const base = nextWD(starts[0] || today());
  D.forEach(r => { if (!r.is_summary) { r._s = wdIdx(base, r.start || base); r._f = r._s + Math.max(0, r.dur - 1); } });
  const sumUp = () => D.forEach((r, i) => { if (!r.is_summary) return; const k = kids(i); if (!k.length) { r._s = r._f = 0; return; } r._s = Math.min(...k.map(j => D[j]._s)); r._f = Math.max(...k.map(j => D[j]._f)); });
  sumUp();
  for (let pass = 0; pass < n + 3; pass++) { let ch = false;
    D.forEach(r => { if (r.is_summary || !(r.preds || []).length) return; let s = -1e9;
      for (const p of r.preds) { const P = D[byUid[p.uid]]; if (!P || P === r) continue; const lag = Math.round(nz(p.lag)), dur = Math.max(1, r.dur);
        if (p.type === 'SS') s = Math.max(s, P._s + lag); else if (p.type === 'FF') s = Math.max(s, P._f + lag - dur + 1); else if (p.type === 'SF') s = Math.max(s, P._s + lag - dur + 1); else s = Math.max(s, P._f + 1 + lag); }
      if (s > -1e9 && s !== r._s) { r._s = s; r._f = s + Math.max(0, r.dur - 1); ch = true; } });
    sumUp(); if (!ch) break; }
  // backward pass → total float → critical path (leaf tasks)
  const leaves = D.filter(r => !r.is_summary), pf = leaves.length ? Math.max(...leaves.map(r => r._f)) : 0;
  leaves.forEach(r => { r._lf = pf; });
  for (let pass = 0; pass < n + 3; pass++) { let ch = false;
    leaves.forEach(S2 => (S2.preds || []).forEach(p => { const P = D[byUid[p.uid]]; if (!P || P.is_summary) return; const lag = Math.round(nz(p.lag)), ls = S2._lf - Math.max(0, S2.dur - 1), dP = Math.max(0, P.dur - 1);
      let lf = p.type === 'SS' ? ls - lag + dP : p.type === 'FF' ? S2._lf - lag : p.type === 'SF' ? S2._lf - lag + dP : ls - 1 - lag;
      if (lf < P._lf) { P._lf = lf; ch = true; } }));
    if (!ch) break; }
  const ti = wdIdx(base, today());
  D.forEach((r, i) => { r.start = wdDate(base, r._s); r.finish = wdDate(base, r._f); if (r.is_summary) r.dur = r._f - r._s + 1;
    r.float = r.is_summary ? null : r._lf - r._f; r.critical = !r.is_summary && r.float <= 0;
    if (!r.is_summary) r.pctNow = r.stage && prog && prog[r.stage] != null ? Math.min(100, nz(prog[r.stage])) : nz(r.pct); });
  D.forEach((r, i) => { if (!r.is_summary) return; const k = kids(i), w = k.reduce((a, j) => a + Math.max(1, D[j].dur), 0); r.pctNow = w ? k.reduce((a, j) => a + D[j].pctNow * Math.max(1, D[j].dur), 0) / w : 0; });
  D.forEach(r => { const exp = Math.max(0, Math.min(1, (ti - r._s + 1) / Math.max(1, r._f - r._s + 1))) * 100;
    r.status = r.pctNow >= 99.9 ? 'g' : ti > r._f ? 'r' : r.pctNow + 30 < exp ? 'r' : r.pctNow + 10 < exp ? 'y' : 'g'; });
  return { base, finish: wdDate(base, pf) };
}
const predTxt = (r, D) => (r.preds || []).map(p => { const j = D.findIndex(x => x.uid === p.uid); return j < 0 ? '' : `${j + 1}${p.type && p.type !== 'FS' ? p.type : (nz(p.lag) ? 'FS' : '')}${nz(p.lag) ? (p.lag > 0 ? '+' : '') + p.lag : ''}`; }).filter(Boolean).join(', ');
function predParse(txt, D, self) {
  return String(txt || '').split(/[,،;\s]+/).filter(Boolean).map(t => { const m = t.toUpperCase().match(/^(\d+)(FS|SS|FF|SF)?([+-]\d+)?$/); if (!m) return null;
    const r = D[Number(m[1]) - 1]; if (!r || r === self) return null; return { uid: r.uid, type: m[2] || 'FS', lag: m[3] ? Number(m[3]) : 0 }; }).filter(Boolean);
}
const ST_COL = { g: '#16a34a', y: '#eab308', r: '#dc2626' };
function ganttSvg(D, { zoom = 'week', rowH = 26, headH = 40, width = null, showLinks = true } = {}) {
  const rows = D.filter(r => r.start && r.finish); if (!rows.length) return '';
  const dates = rows.flatMap(r => [r.start, r.finish, r.bl_start, r.bl_end].filter(Boolean)).sort();
  const t0 = SD(dates[0]); t0.setUTCDate(t0.getUTCDate() - 2); const t1 = SD(dates.at(-1)); t1.setUTCDate(t1.getUTCDate() + 6);
  const days = Math.round((t1 - t0) / 864e5) + 1;
  const ppd = width ? width / days : ({ day: 26, week: 8, month: 2.6 }[zoom] || 8), W = Math.max(200, days * ppd), H = headH + D.length * rowH;
  const x = s => (SD(s) - t0) / 864e5 * ppd, yR = i => headH + i * rowH;
  let g = `<svg xmlns="http://www.w3.org/2000/svg" class="gantt-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, sans-serif" font-size="10">
    <rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`;
  // header: months + weeks / days
  for (let d = new Date(t0); d <= t1; d.setUTCDate(d.getUTCDate() + 1)) { const xi = (d - t0) / 864e5 * ppd;
    if (d.getUTCDate() === 1 || +d === +t0) g += `<line x1="${xi}" y1="0" x2="${xi}" y2="${H}" stroke="#c8cdd8"/><text x="${xi + 3}" y="13" fill="#14213d" font-weight="bold">${d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}</text>`;
    if (ppd >= 14) { if (!isWD(d)) g += `<rect x="${xi}" y="${headH}" width="${ppd}" height="${H - headH}" fill="#f3f4f6"/>`; g += `<text x="${xi + ppd / 2}" y="32" text-anchor="middle" fill="#556">${d.getUTCDate()}</text>`; }
    else if (d.getUTCDay() === 6 && ppd * 7 >= 26) g += `<line x1="${xi}" y1="20" x2="${xi}" y2="${H}" stroke="#eef0f4"/><text x="${xi + 2}" y="32" fill="#778">${d.getUTCDate()}/${d.getUTCMonth() + 1}</text>`; }
  g += `<line x1="0" y1="${headH}" x2="${W}" y2="${headH}" stroke="#14213d"/>`;
  D.forEach((r, i) => { if (i % 2) g += `<rect x="0" y="${yR(i)}" width="${W}" height="${rowH}" fill="#fafbfd"/>`; });
  // links
  if (showLinks) D.forEach((r, i) => (r.preds || []).forEach(p => { const j = D.findIndex(z => z.uid === p.uid); if (j < 0 || !D[j].start || !r.start) return; const P = D[j];
    const fromX = ['SS', 'SF'].includes(p.type) ? x(P.start) : x(P.finish) + ppd, toX = ['FF', 'SF'].includes(p.type) ? x(r.finish) + ppd : x(r.start);
    const y1 = yR(j) + rowH / 2, y2 = yR(i) + rowH / 2, mx = Math.max(fromX + 6, Math.min(toX - 6, fromX + 6)), col = r.critical && P.critical ? '#7f1d1d' : '#64748b';
    g += `<path d="M${fromX},${y1} H${mx} V${y2} H${toX}" fill="none" stroke="${col}" stroke-width="1"/><path d="M${toX},${y2} l-5,-3 v6 z" fill="${col}"/>`; }));
  // bars
  D.forEach((r, i) => { if (!r.start || !r.finish) return; const x1 = x(r.start), x2 = x(r.finish) + ppd, y = yR(i), c = ST_COL[r.status] || '#16a34a';
    if (r.bl_start && r.bl_end) g += `<rect x="${x(r.bl_start)}" y="${y + rowH - 7}" width="${Math.max(2, x(r.bl_end) + ppd - x(r.bl_start))}" height="4" fill="#9ca3af"/>`;
    if (r.is_summary) g += `<path d="M${x1},${y + 7} H${x2} V${y + 15} l-4,-4 H${x1 + 4} l-4,4 Z" fill="#14213d"/>`;
    else if (!r.dur) g += `<path d="M${x1},${y + 5} l7,8 l-7,8 l-7,-8 Z" fill="${c}" stroke="#14213d"/>`;
    else g += `<rect x="${x1}" y="${y + 5}" width="${Math.max(2, x2 - x1)}" height="${rowH - 12}" rx="3" fill="${c}" fill-opacity="0.35" stroke="${r.critical ? '#7f1d1d' : c}" stroke-width="${r.critical ? 2 : 1}"/>
      <rect x="${x1}" y="${y + 5}" width="${Math.max(0, (x2 - x1) * nz(r.pctNow) / 100)}" height="${rowH - 12}" rx="3" fill="${c}"/>`;
    g += `<text x="${x2 + 4}" y="${y + rowH / 2 + 3}" fill="#334">${fmt(r.pctNow || 0, 0)}%${r.critical ? ' ⚑' : ''}</text>`; });
  const tx = x(today()); if (tx >= 0 && tx <= W) g += `<line x1="${tx}" y1="${headH - 4}" x2="${tx}" y2="${H}" stroke="#dc2626" stroke-dasharray="4 3" stroke-width="1.5"/><text x="${tx + 3}" y="${headH - 6}" fill="#dc2626">${L('النهاردة', 'Today')}</text>`;
  return g + '</svg>';
}
async function scheduleTab(B, code, prog) {
  const rows = await fetchAll(() => S.sb.from('project_schedule').select('*').eq('project_no', code).order('sort').order('id')).catch(() => []);
  const pm = can.pm(); let zoom = S._gzoom || 'week';
  const D = rows.length ? rows.map(r => ({ uid: r.uid || uidNew(), level: nz(r.level), title: r.title || '', stage: r.stage || '', dur: nz(r.days) || workDays(r.start_date, r.end_date) || 1, start: r.start_date || '', preds: r.preds || [],
      hours: r.hours ?? '', pct: r.pct ?? '', bl_start: r.bl_start, bl_end: r.bl_end, _hEdited: r.hours != null && nz(r.days) && r.hours !== nz(r.days) * H_DAY }))
    : SCH_STAGES.map(st => ({ uid: uidNew(), level: 0, title: stName(st), stage: st, dur: 10, start: '', preds: [], hours: '', pct: '' }));
  if (!rows.length) D.forEach((r, i) => { if (i) r.preds = [{ uid: D[i - 1].uid, type: 'FS', lag: 0 }]; });
  const draw = () => {
    const info = schCompute(D, prog); const dis = pm ? '' : 'disabled';
    B.innerHTML = `<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><h3 class="sec" style="margin:0">📅 ${L('الجدول الزمني للمشروع', 'Project schedule')}</h3>
        <span class="muted">${L('البداية', 'Start')} <b class="num">${esc(info.base)}</b> — ${L('النهاية', 'Finish')} <b class="num">${esc(info.finish)}</b></span><div class="grow"></div>
        ${pm ? `<button class="btn ghost sm" id="sc-add">+ ${L('مهمة', 'Task')}</button><button class="btn ghost sm" id="sc-bl">📌 ${L('حفظ Baseline', 'Set baseline')}</button><button class="btn green sm" id="sc-save">✔ ${L('حفظ وإبلاغ الأقسام', 'Save & notify departments')}</button>` : ''}
        <button class="btn ghost sm" id="sc-pdf">🖨 PDF</button></div>
      <p class="muted">${L('زي MS Project: المدة بأيام العمل (السبت للخميس)، والتواريخ بتتحسب لوحدها من السابق (FS / SS / FF / SF + تأخير، مثلاً 2FS+3). ⇥ تخلي المهمة فرعية. النسبة بتيجي من إنجاز القسم. ⚑ = المسار الحرج.', 'Like MS Project: durations in working days (Sat–Thu), dates follow the predecessors (FS / SS / FF / SF + lag, e.g. 2FS+3). ⇥ makes a subtask. % comes from the department progress. ⚑ = critical path.')}</p>
      <div class="tbl-wrap"><table class="lines sch-t2"><thead><tr><th>ID</th><th style="min-width:220px">${L('المهمة', 'Task')}</th><th>${L('القسم', 'Dept')}</th><th>${L('المدة (يوم)', 'Duration (d)')}</th><th>${L('البداية', 'Start')}</th><th>${L('النهاية', 'Finish')}</th><th>${L('السابق', 'Predecessors')}</th><th>${L('ساعات', 'Hours')}</th><th>%</th><th>Baseline</th>${pm ? '<th></th>' : ''}</tr></thead><tbody>
      ${D.map((r, i) => `<tr class="${r.is_summary ? 'sch-sum' : ''} ${r.critical ? 'sch-crit' : ''}"><td class="num">${i + 1}</td>
        <td><div style="display:flex;align-items:center;padding-inline-start:${nz(r.level) * 18}px"><span class="sch-dot" style="background:${ST_COL[r.status]}"></span><input data-r="${i}" data-k="title" value="${esc(r.title)}" ${dis} style="${r.is_summary ? 'font-weight:700' : ''}"></div></td>
        <td>${r.is_summary ? '' : `<select data-r="${i}" data-k="stage" ${dis}><option value="">—</option>${SCH_STAGES.map(s => `<option value="${s}" ${s === r.stage ? 'selected' : ''}>${esc(stName(s))}</option>`).join('')}</select>`}</td>
        <td>${r.is_summary ? `<b class="num">${r.dur}</b>` : `<input data-r="${i}" data-k="dur" value="${r.dur}" style="width:55px" class="ltr" ${dis}>`}</td>
        <td>${r.is_summary || (r.preds || []).length ? `<span class="num">${esc(r.start)}</span>` : `<input type="date" data-r="${i}" data-k="start" value="${esc(r.start)}" ${dis}>`}</td><td class="num">${esc(r.finish)}</td>
        <td>${r.is_summary ? '' : `<input data-r="${i}" data-k="preds" value="${esc(predTxt(r, D))}" style="width:80px" class="ltr" ${dis} placeholder="2FS+1">`}</td>
        <td>${r.is_summary ? '' : `<input data-r="${i}" data-k="hours" value="${esc(r.hours === '' ? (r.dur * H_DAY) : r.hours)}" style="width:60px" class="ltr" ${dis}>`}</td>
        <td>${r.is_summary || r.stage ? `<span class="num">${fmt(r.pctNow, 0)}%</span>` : `<input data-r="${i}" data-k="pct" value="${esc(r.pct)}" style="width:45px" class="ltr" ${dis}>`}</td>
        <td class="num muted" style="font-size:11px">${r.bl_start ? `${esc(r.bl_start)} → ${esc(r.bl_end || '')}${r.finish > (r.bl_end || r.finish) ? ` <b class="neg">+${wdIdx(r.bl_end, r.finish)}d</b>` : ''}` : ''}</td>
        ${pm ? `<td style="white-space:nowrap"><span class="link" data-a="out" data-i="${i}" title="${L('رجّعها مستوى', 'Outdent')}">⇤</span> <span class="link" data-a="in" data-i="${i}" title="${L('مهمة فرعية', 'Indent')}">⇥</span> <span class="link" data-a="up" data-i="${i}">↑</span> <span class="link" data-a="dn" data-i="${i}">↓</span> <span class="link" data-a="add" data-i="${i}">+</span> <span class="del-line" data-a="del" data-i="${i}">✕</span></td>` : ''}</tr>`).join('')}</tbody></table></div></div>
      <div class="card"><div style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><b>📊 Gantt</b><div class="grow"></div>${['day', 'week', 'month'].map(z => `<button class="btn ${z === zoom ? 'green' : 'ghost'} sm" data-z="${z}">${{ day: L('يوم', 'Day'), week: L('أسبوع', 'Week'), month: L('شهر', 'Month') }[z]}</button>`).join('')}</div>
        <div class="gantt2"><div class="g2-names">${D.map((r, i) => `<div class="g2-n ${r.is_summary ? 'sum' : ''}" style="padding-inline-start:${nz(r.level) * 12 + 4}px">${i + 1}. ${esc(r.title || stName(r.stage || 'design'))}</div>`).join('')}</div><div class="g2-chart">${ganttSvg(D, { zoom })}</div></div>
        <div class="muted" style="font-size:12px;margin-top:4px"><span style="color:${ST_COL.g}">■</span> ${L('ماشي', 'On track')} <span style="color:${ST_COL.y}">■</span> ${L('متأخر شوية', 'Slightly behind')} <span style="color:${ST_COL.r}">■</span> ${L('متأخر', 'Late')} — <span style="color:#9ca3af">▬</span> Baseline — ⚑ ${L('حرج', 'critical')}</div></div>`;
    $$('[data-k]', B).forEach(x => x.onchange = () => { const r = D[Number(x.dataset.r)], k = x.dataset.k;
      if (k === 'preds') r.preds = predParse(x.value, D, r); else if (k === 'dur') { r.dur = Math.max(0, Math.round(nz(x.value))); if (!r._hEdited) r.hours = ''; }
      else if (k === 'hours') { r.hours = x.value; r._hEdited = true; } else r[k] = x.value; draw(); });
    $$('[data-a]', B).forEach(x => x.onclick = () => { const i = Number(x.dataset.i), r = D[i], a = x.dataset.a;
      if (a === 'in' && i > 0 && nz(r.level) <= nz(D[i - 1].level)) r.level = nz(r.level) + 1; if (a === 'out' && nz(r.level) > 0) r.level--;
      if (a === 'up' && i > 0) [D[i - 1], D[i]] = [D[i], D[i - 1]]; if (a === 'dn' && i < D.length - 1) [D[i + 1], D[i]] = [D[i], D[i + 1]];
      if (a === 'add') D.splice(i + 1, 0, { uid: uidNew(), level: nz(r.level), title: '', stage: r.stage || '', dur: 5, start: '', preds: [{ uid: r.uid, type: 'FS', lag: 0 }], hours: '', pct: '' });
      if (a === 'del') { D.splice(i, 1); D.forEach(z => { z.preds = (z.preds || []).filter(p => p.uid !== r.uid); }); } draw(); });
    $$('[data-z]', B).forEach(b => b.onclick = () => { zoom = S._gzoom = b.dataset.z; draw(); });
    if ($('#sc-add', B)) $('#sc-add', B).onclick = () => { const last = D.at(-1); D.push({ uid: uidNew(), level: 0, title: '', stage: '', dur: 5, start: '', preds: last ? [{ uid: last.uid, type: 'FS', lag: 0 }] : [], hours: '', pct: '' }); draw(); };
    if ($('#sc-bl', B)) $('#sc-bl', B).onclick = async () => { if (!(await confirmBox(L('حفظ التواريخ الحالية كـ Baseline؟', 'Save the current dates as the baseline?')))) return; D.forEach(r => { r.bl_start = r.start; r.bl_end = r.finish; }); draw(); toast(L('اتعمل Baseline — احفظ الجدول', 'Baseline set — save the schedule')); };
    if ($('#sc-save', B)) $('#sc-save', B).onclick = async () => {
      const recs = D.map((r, i) => ({ project_no: code, uid: r.uid, level: nz(r.level), stage: r.is_summary ? null : (r.stage || null), phase: null, title: r.title || null, start_date: r.start || null, end_date: r.finish || null,
        days: r.dur || null, hours: r.is_summary ? null : (nz(r.hours) || r.dur * H_DAY || null), preds: r.preds || [], bl_start: r.bl_start || null, bl_end: r.bl_end || null, pct: r.pct === '' ? null : nz(r.pct),
        is_summary: !!r.is_summary, critical: !!r.critical, sort: i, updated_by_name: myName() }));
      const { error: e1 } = await S.sb.from('project_schedule').delete().eq('project_no', code); if (e1) return fail(e1);
      if (recs.length) { const { error } = await S.sb.from('project_schedule').insert(recs); if (error) return fail(error); }
      await logEvent({ pcode: code }, 'note', L('الجدول الزمني اتحدّث', 'Schedule updated') + ` — ${info.base} → ${info.finish}`);
      const depts = [...new Set(recs.filter(r => r.stage).map(r => r.stage))]; if (depts.length) await notify(depts.flatMap(s => STAGES[s]?.role || []).concat(depts.map(s => 'dept:' + s)), `📅 ${code}: ${L('الجدول الزمني اتحدّث — شوف الأيام والساعات بتاعة قسمك', 'the schedule was updated — check your department days and hours')}`, { project_no: code, kind: 'pm' });
      toast(L('اتحفظ — الأقسام شايفة الأيام والساعات', 'Saved — departments now see their days & hours')); scheduleTab(B, code, prog); };
    $('#sc-pdf', B).onclick = () => schedulePdf(code, D, info);
  };
  draw();
}
async function schedulePdf(code, D, info) {
  const m = modal({ title: '🖨 ' + L('طباعة الجدول الزمني', 'Print the schedule'), body: `<div class="form-grid"><div class="field"><label>${L('المقاس', 'Size')}</label><select id="sp-sz"><option value="A3">A3 landscape</option><option value="A4">A4 landscape</option></select></div></div>`,
    foot: `<button class="btn green" id="sp-ok">🖨 PDF</button>` });
  $('#sp-ok', m.el).onclick = async () => { const sz = $('#sp-sz', m.el).value; m.close();
    const pageW = sz === 'A3' ? 420 : 297, mm = 3.78, tableW = sz === 'A3' ? 150 : 120, chartW = (pageW - 16 - tableW - 4) * mm, rowH = 18;
    const tbl = `<table class="sp-t"><thead><tr><th>ID</th><th>${L('المهمة', 'Task')}</th><th>${L('المدة', 'Dur.')}</th><th>${L('البداية', 'Start')}</th><th>${L('النهاية', 'Finish')}</th><th>%</th></tr></thead><tbody>
      ${D.map((r, i) => `<tr style="height:${rowH}px;${r.is_summary ? 'font-weight:700' : ''}${r.critical ? ';color:#7f1d1d' : ''}"><td>${i + 1}</td><td style="padding-left:${nz(r.level) * 10 + 3}px">${esc(r.title || stName(r.stage || 'design'))}</td><td>${r.dur}d</td><td>${esc(r.start)}</td><td>${esc(r.finish)}</td><td>${fmt(r.pctNow, 0)}%</td></tr>`).join('')}</tbody></table>`;
    const html = `<div class="sp-doc"><div class="sp-h"><img src="logo.png" alt="RAFCO"><div><h2>PROJECT SCHEDULE — ${esc(code)} ${esc(pname(code))}</h2><div>${esc(info.base)} → ${esc(info.finish)} — ${L('طبع', 'Printed')} ${esc(today())} — Working days Sat–Thu — ⚑ critical path</div></div></div>
      <div class="sp-body"><div style="width:${tableW}mm">${tbl}</div><div>${ganttSvg(D, { width: chartW, rowH, headH: 40 })}</div></div></div>`;
    const st = document.createElement('style'); st.id = 'sp-page'; st.textContent = `@page { size: ${sz} landscape; margin: 8mm; } .sp-t thead tr { height: 40px; }`; document.head.appendChild(st);
    $('#print-area').innerHTML = html; document.documentElement.classList.add('printing-pg', 'printing-sched');
    try { await waitImgs($('#print-area')); const r = await window.desktop.pdf(`${code} Project schedule.pdf`); if (r) toast(L('تم حفظ PDF', 'PDF saved')); }
    finally { document.documentElement.classList.remove('printing-pg', 'printing-sched'); st.remove(); } };
}
async function loadHolds() { try { const os = await fetchAll(() => S.sb.from('project_orders').select('project_no,stage,hold_reason,held_by_name,held_at').eq('status', 'hold')); const h = {};
    os.forEach(o => { (h[o.project_no] = h[o.project_no] || {})[o.stage] = o; }); S._holds = h; } catch (e) { /* */ } return S._holds; }
const heldOf = (pno, stage) => S._holds?.[pno]?.[stage] || null;
