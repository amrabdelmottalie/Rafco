/* RAFCO ERP — Engineering — estimation list, design/detailing work, nesting
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from estimation.js ──
async function pageEstimList() {
  const rows = await fetchAll(() => S.sb.from('v_rfqs').select('*').order('id', { ascending: false }));
  const box = (st, t, cls) => { const rs = rows.filter(r => st.includes(r.status)); return `<div class="kpi ${cls || ''}" data-st="${st.join(',')}" style="cursor:pointer"><div class="v">${rs.length}</div><div class="l">${t}</div></div>`; };
  $('#page').innerHTML = `<div class="page-head"><h1>الاستيميشن والكوتيشن</h1><div class="grow"></div>${estHead() ? `<button class="btn green" id="es-new">+ ${L('طلب تسعير جديد', 'New RFQ')}</button>` : `<span class="muted">${L('الأوردرات الجديدة بتيجي من المبيعات بس', 'New orders come from Sales only')}</span>`}</div>
    <div class="kpis">${box(['new'], 'أوردرات جديدة محتاجة تسعير', 'hot')}${box(['estimating'], 'جاري التسعير')}${box(['quote_ready'], 'عروض جاهزة عند السيلز')}
      ${box(['quoted', 'revised'], 'عروض عند العميل')}${box(['client_approved', 'contract_review', 'won'], 'موافقات / مشاريع')}</div>
    <div class="filters"><div><label>الحالة</label><select id="es-st"><option value="new,estimating">محتاج تسعير</option><option value="open">المفتوحة</option><option value="">الكل</option></select></div><div><label>بحث</label><input type="search" id="es-q"></div></div>
    <div id="es-grid"></div>`;
  const cols = [{ key: 'pcode', label: 'رقم المشروع', f: r => `<b class="ltr">${esc(r.pcode || '')}</b>` }, { key: 'created_by_name', label: 'أنشأه (السيلز)', f: r => esc(r.created_by_name || '') },
    { key: 'client_name', label: 'العميل' }, { key: 'project_name', label: 'المشروع' }, { key: 'scope', label: 'النطاق' },
    { key: 'due_date', label: 'موعد التسليم', f: r => `<span class="num ${r.due_date && r.due_date < today() && ['new', 'estimating'].includes(r.status) ? 'neg' : ''}">${esc(r.due_date || '')}</span>` },
    { key: 'status', label: 'الحالة', f: r => stPill(r.status) + (nz(r.est_proposed) ? ' <span class="pill ret">✨ مقترح RAFCO AI</span>' : '') },
    { key: 'est_count', label: 'مباني مسعّرة', num: true, sum: true }, { key: 'est_tons', label: 'الوزن t', num: true, sum: true }, { key: 'est_grand', label: 'السعر شامل الضريبة', num: true, sum: true }];
  const g = grid($('#es-grid'), { cols, rows: [], onRow: r => { S.page = 'estim'; openRfq(r.id, 'est'); } });
  const f = () => { const st = $('#es-st').value, q = $('#es-q').value.trim().toLowerCase();
    g.set(rows.filter(r => (!st || (st === 'open' ? OPEN_ST.includes(r.status) : st.split(',').includes(r.status))) && (!q || [r.pcode, r.created_by_name, r.client_name, r.project_name].some(v => String(v ?? '').toLowerCase().includes(q))))); };
  $('#es-st').onchange = f; $('#es-q').oninput = f; f();
  if ($('#es-new')) $('#es-new').onclick = () => { S._estNew = true; editCharter(null); };
  $$('.kpi[data-st]').forEach(k => k.onclick = () => { const o = [...$('#es-st').options].find(x => x.value === k.dataset.st); if (o) $('#es-st').value = k.dataset.st; else { $('#es-st').add(new Option(k.querySelector('.l').textContent, k.dataset.st)); $('#es-st').value = k.dataset.st; } f(); });
}

// ── from ops.js ──
const JOB_ST = { unassigned: L('مستني توزيع من رئيس القسم', 'Waiting for the head to assign'), assigned: L('اتوزع — مستني المهندس يستلم', 'Assigned — waiting for the engineer'),
  in_progress: L('جاري الشغل', 'In progress'), review: 'Issued for Review', returned: L('راجع للمهندس بكومنتات', 'Returned with comments'), released: 'Released — ' + L('جاهز يتبعت للعميل', 'ready to send to client'),
  sent: 'Released — Waiting for Client Approval', approved: L('معتمد', 'Approved'), code_c: 'Code C — ' + L('محتاج تعديل', 'revise & resubmit'), cancelled: L('ملغي', 'Cancelled') };
const JOB_CLS = { unassigned: 'gray', assigned: 'ret', in_progress: 'ret', review: 'ret', returned: 'out', released: 'in', sent: 'in', approved: 'in', code_c: 'out', cancelled: 'out' };
const JOB_LIVE = ['unassigned', 'assigned', 'in_progress', 'returned', 'review', 'code_c'];
const jobPill = j => {
  if (j.pm_hold && JOB_LIVE.includes(j.status)) return `<span class="pill out" title="${esc((j.pm_held_by_name || '') + ' ' + String(j.pm_held_at || '').slice(0, 10))}">⏸ ${L('هولد من مدير المشروع', 'On hold (PM)')}${j.pm_hold_reason ? ' — ' + esc(j.pm_hold_reason) : ''}</span>`;
  if (j.work_state === 'paused' && ['in_progress', 'returned'].includes(j.status)) return `<span class="pill out">⏸ ${L('متوقف', 'Paused')}${j.pause_reason ? ' — ' + esc(j.pause_reason) : ''}</span>`;
  return `<span class="pill ${JOB_CLS[j.status]}">${esc(j.status === 'approved' ? 'Code ' + j.client_code + (j.client_code === 'B' ? ' — ' + L('معتمد بملاحظات', 'approved with comments') : ' — ' + L('معتمد', 'approved')) : JOB_ST[j.status])}</span>`; };
// fabrication and erection detailing are two tasks of one order (same number, phase and rev): the lists must say which is which
const engPartCol = stage => stage === 'detailing' ? [{ key: 'part', label: L('الجزء', 'Part'), f: j => `<span style="white-space:nowrap">${jobPartTxt(j.part)}</span>`, v: j => jobPartTxt(j.part) }] : [];
async function pageEngWork(stage) {
  const [jobs, users] = await Promise.all([fetchAll(() => S.sb.from('eng_jobs').select('*').eq('stage', stage).neq('status', 'cancelled').order('id', { ascending: false })),
    fetchAll(() => S.sb.from('v_users').select('*')).catch(() => [])]);
  S._users = users;
  const head = isHead(stage), mine = jobs.filter(j => j.assignee === S.user.id && ['assigned', 'in_progress', 'returned'].includes(j.status));
  const wait = jobs.filter(j => j.status === 'unassigned'), review = jobs.filter(j => j.status === 'review');
  const T = L(STAGES[stage].ar, STAGES[stage].en);
  $('#page').innerHTML = `<div class="page-head"><h1>${T}</h1><div class="grow"></div><button class="btn ghost" id="ew-pr">🛒 ${L('طلب شراء', 'Purchase request')}</button></div>
    ${head ? `<div class="card"><h3 class="sec" style="margin-top:0">📥 ${L('مستني توزيع على مهندس', 'Waiting to be assigned')} (${wait.length})</h3><div id="ew-wait"></div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">🔍 ${L('للمراجعة (Issued for Review)', 'For review (Issued for Review)')} (${review.length})</h3><div id="ew-rev"></div></div>` : ''}
    <div class="card"><h3 class="sec" style="margin-top:0">👷 ${L('شغلي', 'My work')} (${mine.length})</h3><div id="ew-mine"></div></div>
    <h3 class="sec">${L('كل شغل القسم', 'All department work')}</h3><div id="ew-all"></div>`;
  const cols = [{ key: 'project_no', label: L('رقم المشروع', 'Project No.'), f: j => `<b class="ltr">${esc(j.project_no)}</b>` }, ...engPartCol(stage), { key: 'pn', label: L('المشروع', 'Project'), f: j => esc(pname(j.project_no)) },
    { key: 'phase', label: 'Phase', f: j => `<span class="ltr">P${j.phase || 1}</span>` }, { key: 'rev', label: 'Rev', f: j => `<span class="ltr">Rev${revS(j.rev)}</span>` }, { key: 'status', label: L('الحالة', 'Status'), f: j => jobPill(j) },
    { key: 'assignee_name', label: L('المهندس', 'Engineer') }, { key: 'est_hours', label: L('ساعات متوقعة', 'Est. h'), num: true }, { key: 'actual_hours', label: L('ساعات فعلية', 'Actual h'), num: true }];
  const tbl = (id, rows, onRow, extra = []) => { const el = $('#' + id); if (!el) return; if (!rows.length) { el.innerHTML = `<div class="muted">${L('لا يوجد', 'None')}</div>`; return; }
    grid(el, { rows, footer: false, onRow, cols: cols.concat(extra) }); };
  tbl('ew-wait', wait, j => assignJob(j, stage), [{ key: 'cc', label: '', f: j => j.client_comments ? `<span class="pill out">Code C — ${L('ملاحظات العميل', 'client comments')}</span>` : `<span class="link">${L('توزيع ›', 'Assign ›')}</span>` }]);
  tbl('ew-rev', review, j => openJob(j, stage), [{ key: 'x', label: '', f: () => `<span class="link">${L('مراجعة ›', 'Review ›')}</span>` }]);
  tbl('ew-mine', mine, j => openJob(j, stage), [{ key: 'x', label: '', f: j => `<span class="link">${j.status === 'assigned' ? L('استلام ›', 'Accept ›') : L('فتح ›', 'Open ›')}</span>` }]);
  tbl('ew-all', jobs, j => openJob(j, stage));
  $('#ew-pr').onclick = () => engPR(stage);
}

// ── from purch.js ──
var engPR = stage => prChooser(stage);

// ── from nest.js ──
function dxfParse(text) {
  const L2 = text.split(/\r?\n/), pairs = [];
  for (let i = 0; i + 1 < L2.length; i += 2) pairs.push([parseInt(L2[i].trim(), 10), L2[i + 1].trim()]);
  let i = pairs.findIndex(p => p[0] === 2 && p[1] === 'ENTITIES'); if (i < 0) i = 0;
  const loops = [], arcPts = (cx, cy, r, a0, a1) => { if (a1 < a0) a1 += 360; const n = Math.max(6, Math.ceil((a1 - a0) / 6)), out = [];
    for (let k = 0; k <= n; k++) { const a = (a0 + (a1 - a0) * k / n) * Math.PI / 180; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return out; };
  const bulgePts = (p, q, b) => { if (!b) return [q]; const th = 4 * Math.atan(b), dx = q[0] - p[0], dy = q[1] - p[1], c = Math.hypot(dx, dy); if (!c) return [q];
    const r = c / (2 * Math.sin(th / 2)), mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, h = r * Math.cos(th / 2), nx = -dy / c, ny = dx / c;
    const cx = mx + nx * h, cy = my + ny * h, a0 = Math.atan2(p[1] - cy, p[0] - cx), n = Math.max(4, Math.ceil(Math.abs(th) / (Math.PI / 30))), out = [];
    for (let k = 1; k <= n; k++) { const a = a0 + th * k / n; out.push([cx + Math.abs(r) * Math.cos(a), cy + Math.abs(r) * Math.sin(a)]); } return out; };
  const lines = [];
  for (; i < pairs.length; i++) {
    const [c, v] = pairs[i]; if (c !== 0) continue;
    if (v === 'ENDSEC') break;
    const ent = v, d = []; let j = i + 1; for (; j < pairs.length && pairs[j][0] !== 0; j++) d.push(pairs[j]);
    const g = k => { const x = d.find(p => p[0] === k); return x ? Number(x[1]) : 0; };
    if (ent === 'LINE') lines.push([[g(10), g(20)], [g(11), g(21)]]);
    else if (ent === 'CIRCLE') loops.push(arcPts(g(10), g(20), g(40), 0, 360));
    else if (ent === 'ARC') lines.push(arcPts(g(10), g(20), g(40), g(50), g(51)));
    else if (ent === 'LWPOLYLINE') { const closed = (g(70) & 1) === 1, pts = [], bul = []; let cur = null;
      for (const [k, val] of d) { if (k === 10) { cur = [Number(val), 0]; pts.push(cur); bul.push(0); } else if (k === 20 && cur) cur[1] = Number(val); else if (k === 42) bul[bul.length - 1] = Number(val); }
      const out = [pts[0]]; for (let k = 1; k < pts.length; k++) out.push(...bulgePts(pts[k - 1], pts[k], bul[k - 1])); if (closed && pts.length > 1) out.push(...bulgePts(pts[pts.length - 1], pts[0], bul[pts.length - 1]));
      (closed ? loops : lines).push(out); }
    else if (ent === 'POLYLINE') { const closed = (g(70) & 1) === 1, pts = []; let k = j;
      while (k < pairs.length && !(pairs[k][0] === 0 && pairs[k][1] === 'SEQEND')) { if (pairs[k][0] === 0 && pairs[k][1] === 'VERTEX') { const vd = []; let q = k + 1; for (; q < pairs.length && pairs[q][0] !== 0; q++) vd.push(pairs[q]);
          pts.push([Number((vd.find(p => p[0] === 10) || [0, 0])[1]), Number((vd.find(p => p[0] === 20) || [0, 0])[1])]); k = q; } else k++; }
      if (closed && pts.length) pts.push(pts[0]); (closed ? loops : lines).push(pts); j = k; }
    i = j - 1;
  }
  // join loose LINE / ARC pieces end-to-end into loops
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;
  const pool = lines.filter(l => l.length > 1);
  while (pool.length) { let cur = pool.shift().slice(), grew = true;
    while (grew) { grew = false; for (let k = 0; k < pool.length; k++) { const s = pool[k];
        if (near(cur[cur.length - 1], s[0])) cur.push(...s.slice(1)); else if (near(cur[cur.length - 1], s[s.length - 1])) cur.push(...s.slice(0, -1).reverse());
        else if (near(cur[0], s[s.length - 1])) cur = s.slice(0, -1).concat(cur); else if (near(cur[0], s[0])) cur = s.slice(1).reverse().concat(cur); else continue;
        pool.splice(k, 1); grew = true; break; } }
    loops.push(cur); }
  return loops.filter(l => l.length > 1);
}
const polyArea = p => Math.abs(p.reduce((a, q, k) => { const r = p[(k + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
function hull(pts) { const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1)); }
function shapeFromLoops(loops) {
  const all = loops.flat(), h = hull(all); let best = { a: 0, w: Infinity, h: 0, s: Infinity };
  for (let deg = 0; deg < 90; deg += 1) { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of h) { const X = x * c - y * s, Y = x * s + y * c; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
    const ar = (x1 - x0) * (y1 - y0); if (ar < best.s - 1e-6) best = { a, w: x1 - x0, h: y1 - y0, s: ar, x0, y0 }; }
  const c = Math.cos(best.a), s = Math.sin(best.a);
  const L2 = loops.map(l => l.map(([x, y]) => [Math.round((x * c - y * s - best.x0) * 10) / 10, Math.round((best.h - (x * s + y * c - best.y0)) * 10) / 10]));   // y flipped for the screen
  const outer = L2.reduce((a, l) => polyArea(l) > polyArea(a) ? l : a, L2[0]);
  const area = polyArea(outer) - L2.filter(l => l !== outer).reduce((a, l) => a + polyArea(l), 0);
  return { w: Math.round(best.w * 10) / 10, h: Math.round(best.h * 10) / 10, loops: L2, area: area > 0 ? area : best.w * best.h };
}
function maxRects(W, H) {
  const free = [{ x: 0, y: 0, w: W, h: H }], used = [];
  const fit = (w, h, rot) => { let best = null;
    for (const f of free) for (const [ww, hh, r] of rot ? [[w, h, false], [h, w, true]] : [[w, h, false]]) if (ww <= f.w + 1e-6 && hh <= f.h + 1e-6) {
      const ss = Math.min(f.w - ww, f.h - hh), ls = Math.max(f.w - ww, f.h - hh); if (!best || ss < best.ss || (ss === best.ss && ls < best.ls)) best = { x: f.x, y: f.y, w: ww, h: hh, r, ss, ls }; }
    return best; };
  const place = n => { for (let i = free.length - 1; i >= 0; i--) { const f = free[i];
      if (n.x >= f.x + f.w || n.x + n.w <= f.x || n.y >= f.y + f.h || n.y + n.h <= f.y) continue;
      free.splice(i, 1);
      if (n.x > f.x) free.push({ x: f.x, y: f.y, w: n.x - f.x, h: f.h }); if (n.x + n.w < f.x + f.w) free.push({ x: n.x + n.w, y: f.y, w: f.x + f.w - n.x - n.w, h: f.h });
      if (n.y > f.y) free.push({ x: f.x, y: f.y, w: f.w, h: n.y - f.y }); if (n.y + n.h < f.y + f.h) free.push({ x: f.x, y: n.y + n.h, w: f.w, h: f.y + f.h - n.y - n.h }); }
    for (let i = free.length - 1; i >= 0; i--) for (let j = free.length - 1; j >= 0; j--) { if (i === j || !free[i] || !free[j]) continue; const a = free[i], b = free[j];
      if (a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h) { free.splice(i, 1); break; } }
    used.push(n); };
  return { fit, place, used };
}
function segDist(a, b, c, d) {   // distance between segments ab and cd (0 if they cross)
  const cr = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cr(a, b, c), d2 = cr(a, b, d), d3 = cr(c, d, a), d4 = cr(c, d, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  const pd = (p, u, v) => { const dx = v[0] - u[0], dy = v[1] - u[1], L2 = dx * dx + dy * dy; let t = L2 ? ((p[0] - u[0]) * dx + (p[1] - u[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t)); const x = u[0] + t * dx - p[0], y = u[1] + t * dy - p[1]; return Math.sqrt(x * x + y * y); };
  return Math.min(pd(a, c, d), pd(b, c, d), pd(c, a, b), pd(d, a, b));
}
function inPoly(pt, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function polyGap(A, B) { if (inPoly(A[0], B) || inPoly(B[0], A)) return 0; let m = Infinity;
  for (let i = 0; i < A.length; i++) { const a = A[i], b = A[(i + 1) % A.length]; for (let j = 0; j < B.length; j++) { m = Math.min(m, segDist(a, b, B[j], B[(j + 1) % B.length])); if (m === 0) return 0; } } return m; }
const outerOf = p => (p.loops || []).reduce((a, l) => (!a || polyArea(l) > polyArea(a) ? l : a), null);
const rot90 = p => ({ ...p, w: p.h, h: p.w, loops: p.loops.map(l => l.map(([x, y]) => [y, Math.round((p.w - x) * 10) / 10])) });
const rot180 = p => ({ ...p, loops: p.loops.map(l => l.map(([x, y]) => [Math.round((p.w - x) * 10) / 10, Math.round((p.h - y) * 10) / 10])) });
function pairOf(p, gap, lim) {   // best 180° pair of two copies along x → composite or null
  let best = null;
  for (const q of [p, rot90(p)]) {
    if (!outerOf(q) || outerOf(q).length < 3) continue;
    const R = rot180(q), step = Math.max(1, q.w / 240);
    for (const [a, b] of [[q, R], [R, q]]) { const A = outerOf(a), B = outerOf(b);   // the 180° copy on either side
      for (let d = step; d <= q.w + gap + 1e-6; d += step) { const Bd = B.map(([x, y]) => [x + d, y]);
        if (polyGap(A, Bd) >= gap - 0.05) { const cw = d + q.w, save = 1 - cw * q.h / (2 * (q.w + gap) * (q.h + gap));
          const fits = !lim || ((cw + gap <= lim.W && q.h + gap <= lim.H) || (q.h + gap <= lim.W && cw + gap <= lim.H));
          if (fits && save > 0.04 && (!best || save > best.save)) best = { a, b, d, cw, save }; break; } } } }
  return best;
}
function prePair(ps, gap, lim) {
  const groups = {}; ps.forEach(p => { if (!p.loops || p.area / (p.w * p.h) > 0.93) return; const k = `${p.mark}|${p.w}|${p.h}`; (groups[k] = groups[k] || []).push(p); });
  const used = new Set(), out = [];
  for (const g of Object.values(groups)) { if (g.length < 2) continue; const pr = pairOf(g[0], gap, lim); if (!pr) continue;
    for (let i = 0; i + 1 < g.length; i += 2) { used.add(g[i]); used.add(g[i + 1]);
      out.push({ id: g[i].id + '+' + g[i + 1].id, mark: g[i].mark, t: g[i].t, w: Math.round(pr.cw * 10) / 10, h: pr.a.h, area: g[i].area + g[i + 1].area, pair: { A: { ...g[i], ...pr.a, id: g[i].id }, B: { ...g[i + 1], ...pr.b, id: g[i + 1].id }, d: pr.d },
        loops: pr.a.loops.concat(pr.b.loops.map(l => l.map(([x, y]) => [x + pr.d, y]))) }); } }
  return ps.filter(p => !used.has(p)).concat(out);
}
function unPair(parts) { const out = [];
  for (const x of parts) { const P = x.p.pair; if (!P) { out.push(x); continue; }
    if (!x.r) { out.push({ p: P.A, x: x.x, y: x.y, r: false }, { p: P.B, x: x.x + P.d, y: x.y, r: false }); }
    else { out.push({ p: P.A, x: x.x, y: x.y + P.d, r: true }, { p: P.B, x: x.x, y: x.y, r: true }); } }
  return out; }
function packSheets(pieces, S0, gap, margin) {
  const W = S0.w - 2 * margin + gap, H = S0.l - 2 * margin + gap, sheets = [], bad = [];
  const order = pieces.slice().sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h);
  for (const p of order) {
    const w = p.w + gap, h = p.h + gap;
    if (!((w <= W && h <= H) || (h <= W && w <= H))) { bad.push(p); continue; }
    let done = false;
    for (const s of sheets) { const f = s.bin.fit(w, h, true); if (f) { s.bin.place(f); s.parts.push({ p, x: f.x + margin, y: f.y + margin, r: f.r }); s.area += p.area; done = true; break; } }
    if (!done) { const bin = maxRects(W, H), f = bin.fit(w, h, true); bin.place(f); sheets.push({ bin, size: S0, parts: [{ p, x: f.x + margin, y: f.y + margin, r: f.r }], area: p.area }); }
  }
  return { sheets, bad };
}
function nestPlates(parts, stock, gap, margin, rems) {
  const byT = {}; parts.forEach(p => { (byT[p.t] = byT[p.t] || []).push(p); });
  const out = [];
  for (const [t, ps0] of Object.entries(byT)) {
    // round 8: RAFCO remnants of the same thickness are used first (largest first), one sheet each
    const big = stock.filter(s => !s.t || Number(s.t) === Number(t)).reduce((a, s) => ({ W: Math.max(a.W, Math.min(s.w, s.l) - 2 * margin), H: Math.max(a.H, Math.max(s.w, s.l) - 2 * margin) }), { W: 0, H: 0 });
    let ps = prePair(ps0, gap, big.W ? big : null); const remSheets = [];
    for (const R of (rems || []).filter(r => Number(r.thk) === Number(t) && r.width_mm > 0 && r.length_mm > 0).sort((a, b) => b.width_mm * b.length_mm - a.width_mm * a.length_mm)) {
      if (!ps.length) break; const S1 = { t: Number(t), w: Math.min(R.width_mm, R.length_mm), l: Math.max(R.width_mm, R.length_mm), rem: R.code };
      const r = packSheets(ps, S1, gap, margin); const sh = r.sheets[0]; if (!sh || !sh.parts.length) continue;
      const used = new Set(sh.parts.map(x => x.p)); ps = ps.filter(p => !used.has(p)); remSheets.push({ size: S1, parts: sh.parts, use: sh.area / (S1.w * S1.l) }); }
    if (!ps.length) { out.push({ t: Number(t), sheets: remSheets, bad: [] }); continue; }   // (pairs are expanded at the end)
    const sizes = stock.filter(s => !s.t || Number(s.t) === Number(t)); let best = null;
    for (const S0 of sizes) { const r = packSheets(ps, S0, gap, margin); if (r.bad.length) { if (!best) best = { ...r, S0, cost: Infinity }; continue; }
      const cost = r.sheets.length * S0.w * S0.l; if (!best || cost < best.cost) best = { ...r, S0, cost }; }
    if (!best) { out.push({ t: Number(t), sheets: remSheets, bad: ps }); continue; }
    // last sheet: try a smaller stock size
    if (best.sheets.length && isFinite(best.cost)) { const last = best.sheets[best.sheets.length - 1];
      for (const S1 of sizes.filter(s => s.w * s.l < best.S0.w * best.S0.l).sort((a, b) => a.w * a.l - b.w * b.l)) { const r = packSheets(last.parts.map(x => x.p), S1, gap, margin);
        if (!r.bad.length && r.sheets.length === 1) { best.sheets[best.sheets.length - 1] = r.sheets[0]; break; } } }
    out.push({ t: Number(t), sheets: remSheets.concat(best.sheets.map(s => ({ size: s.size, parts: s.parts, use: s.area / (s.size.w * s.size.l) }))), bad: best.bad });
  }
  out.forEach(g => { g.sheets.forEach(s => { s.parts = unPair(s.parts); }); g.bad = g.bad.flatMap(p => p.pair ? [p.pair.A, p.pair.B] : [p]); });
  return out.sort((a, b) => a.t - b.t);
}
function profParse(txt) {
  const p = String(txt || '').toUpperCase().replace(/\s+/g, ''); let m;
  const R = (type, size, thk, depth) => { const it = { type, grade: '', thk: thk ?? '', size, length: 1 }; const kgm = Calc.unitWeight(it, S.sections || {}); return { type, size: String(size), thk: thk ?? null, depth: depth || 0, kgm: kgm || 0, key: `${type} ${size}${thk ? ' t' + thk : ''}` }; };
  if ((m = p.match(/^(IPE|HEA|HEB|HEM|UPN|UC|UB)(\d+(?:X\d+)?)/))) return R(m[1] === 'UB' ? 'UC' : m[1], m[2].toLowerCase(), null, Number(m[2]));
  if ((m = p.match(/^(?:HE)(\d+)([ABM])$/))) return R('HE' + m[2], m[1], null, Number(m[1]));
  if ((m = p.match(/^SHS(\d+(?:\.\d+)?)[*X](\d+(?:\.\d+)?)$/))) return R('SHS / Box Tube', `${m[1]}x${m[1]}`, Number(m[2]), Number(m[1]));
  if ((m = p.match(/^(?:SHS|RHS)(\d+(?:\.\d+)?)[*X](\d+(?:\.\d+)?)[*X](\d+(?:\.\d+)?)$/))) return m[1] === m[2] ? R('SHS / Box Tube', `${m[1]}x${m[2]}`, Number(m[3]), Number(m[1])) : R('RHS / Rect Tube', `${m[1]}x${m[2]}`, Number(m[3]), Math.max(Number(m[1]), Number(m[2])));
  if ((m = p.match(/^L(\d+(?:\.\d+)?)[*X](\d+(?:\.\d+)?)(?:[*X](\d+(?:\.\d+)?))?$/))) return m[3] ? R('Angle (L)', `${m[1]}x${m[2]}`, Number(m[3]), Math.max(Number(m[1]), Number(m[2]))) : R('Angle (L)', `${m[1]}x${m[1]}`, Number(m[2]), Number(m[1]));
  if ((m = p.match(/^(?:CHS|PIPE|D)(\d+(?:\.\d+)?)[*X](\d+(?:\.\d+)?)$/))) return R('Pipe / CHS', m[1], Number(m[2]), Number(m[1]));
  if ((m = p.match(/^(?:ROD|RB|D)(\d+(?:\.\d+)?)$/))) return R('Round Bar / Rod', '', Number(m[1]), Number(m[1]));
  if ((m = p.match(/^(?:FB|FL|FLAT)(\d+(?:\.\d+)?)[*X](\d+(?:\.\d+)?)$/))) return R('Flat Bar', String(Math.max(Number(m[1]), Number(m[2]))), Math.min(Number(m[1]), Number(m[2])), Math.max(Number(m[1]), Number(m[2])));
  return null;
}
const plateParse = txt => { const m = String(txt || '').toUpperCase().replace(/\s+/g, '').match(/^(?:PL|FLT|PLT|BPL)(\d+(?:\.\d+)?)[*X](\d+(?:\.\d+)?)$/); return m ? { t: Number(m[1]), w: Number(m[2]) } : null; };
function nestBars(pieces, stocks, o) {
  const kerf = nz(o.kerf), maxS = Math.max(...stocks), bad = [], allow = o.splice ? (o.spliceType === '45' ? nz(o.depth) : 0) + kerf : 0;
  const bars = (o.rems || []).map(r => ({ stock: nz(r.length_mm), used: 0, cuts: [], rem: r.code })).filter(b => b.stock > 0);   // round 8: remnants first
  const list = pieces.slice().sort((a, b) => b.len - a.len);
  const room = b => b.stock - b.used;
  const put = (b, cut) => { b.cuts.push(cut); b.used += cut.len + kerf; };
  for (const pc of list) {
    if (pc.len + kerf <= maxS) {
      let bb = null; for (const b of bars) if (room(b) >= pc.len + kerf - 1e-6 && (!bb || (b.rem && !bb.rem) || (!!b.rem === !!bb.rem && room(b) < room(bb)))) bb = b;   // remnants first
      if (!bb && o.splice) { // try to finish an open bar and splice the rest
        let sb = null; for (const b of bars) { const r = room(b) - kerf; if (r >= o.minSeg && pc.len - r + allow >= o.minSeg && (!sb || room(b) > room(sb))) sb = b; }
        if (sb && room(sb) >= o.minSeg + kerf) { const a = room(sb) - kerf, rest = pc.len - a + allow; put(sb, { mark: pc.mark, len: a, splice: 1 });
          let b2 = null; for (const b of bars) if (b !== sb && room(b) >= rest + kerf && (!b2 || room(b) < room(b2))) b2 = b;
          if (!b2) { b2 = { stock: maxS, used: 0, cuts: [] }; bars.push(b2); } put(b2, { mark: pc.mark, len: rest, splice: 2 }); continue; } }
      if (!bb) { bb = { stock: maxS, used: 0, cuts: [] }; bars.push(bb); } put(bb, { mark: pc.mark, len: pc.len });
    } else if (o.splice) { // longer than the longest bar → full bars + remainder, each joint adds the allowance
      let rest = pc.len, k = 0; while (rest > 0) { const take = Math.min(rest + (k ? allow : 0), maxS - kerf); const b = { stock: maxS, used: 0, cuts: [] }; bars.push(b); put(b, { mark: pc.mark, len: take, splice: k + 1 }); rest -= take - (k ? allow : 0); k++; if (k > 20) break; }
    } else bad.push(pc);
  }
  for (const b of bars) { if (b.rem) continue; const fit = stocks.filter(s => s >= b.used - 1e-6).sort((a, b2) => a - b2)[0]; if (fit) b.stock = fit; }
  return { bars: bars.filter(b => !b.rem), rems: bars.filter(b => b.rem && b.cuts.length), bad };
}
const NEST = {};
function nestBarsUI(pno, el, parts) {
  const st = NEST[pno + 'b'] = NEST[pno + 'b'] || { kerf: 3, stocks: '12000, 6000', splice: false, spliceType: 'v', minSeg: 1000, grade: 'S275', extra: [] };
  const groups = {}, skipped = [];
  parts.forEach(p => { if (plateParse(p.profile)) return; const d = profParse(p.profile); if (!d || !nz(p.length_mm)) { if (p.profile) skipped.push(p.profile); return; }
    const g = groups[d.key] = groups[d.key] || { ...d, pcs: [] }; for (let k = 0; k < Math.max(1, Math.round(nz(p.qty))); k++) g.pcs.push({ mark: p.mark, len: nz(p.length_mm) }); });
  const keys = Object.keys(groups).sort();
  el.innerHTML = `<div class="card"><div class="form-grid">
      <div class="field"><label>${L('أطوال الستوك mm', 'Stock lengths mm')}</label><input id="nb-s" value="${esc(st.stocks)}" class="ltr"></div>
      <div class="field"><label>${L('سُمك القطع (Kerf) mm', 'Saw kerf mm')}</label><input type="number" id="nb-k" value="${st.kerf}"></div>
      <div class="field"><label>${L('الرتبة', 'Grade')}</label><input id="nb-gr" value="${esc(st.grade)}" list="dl-nb-gr"><datalist id="dl-nb-gr">${ST_GRADES.map(g => `<option value="${g}">`).join('')}</datalist></div>
      <div class="field"><label>${L('مسموح بالتوصيل؟', 'Splicing allowed?')}</label><select id="nb-sp"><option value="0">${L('لا', 'No')}</option><option value="1" ${st.splice ? 'selected' : ''}>${L('نعم', 'Yes')}</option></select></div>
      <div class="field"><label>${L('نوع التوصيل', 'Splice type')}</label><select id="nb-st"><option value="v">${L('رأسي (Vertical)', 'Vertical')}</option><option value="45" ${st.spliceType === '45' ? 'selected' : ''}>${L('على زاوية 45°', '45° bevel')}</option></select></div>
      <div class="field"><label>${L('أقل طول حتة في التوصيل mm', 'Minimum spliced piece mm')}</label><input type="number" id="nb-min" value="${st.minSeg}"></div></div>
    <p class="muted">${L('مع التوصيل 45° البرنامج بيزوّد طول يساوي عمق القطاع عند كل وصلة.', 'With 45° splices the depth of the section is added at every joint.')}</p></div>
    <div class="card"><h3 class="sec" style="margin-top:0">${L('القطاعات من البارت ليست', 'Profiles from the part list')}</h3>
      ${keys.length ? `<table class="grid"><thead><tr><th></th><th>${L('القطاع', 'Profile')}</th><th>${L('عدد القطع', 'Pieces')}</th><th>${L('الطول الكلي m', 'Total m')}</th><th>kg/m</th></tr></thead><tbody>
      ${keys.map((k, i) => `<tr><td><input type="checkbox" data-g="${esc(k)}" checked></td><td class="ltr">${esc(k)}</td><td class="num">${groups[k].pcs.length}</td><td class="num">${fmt(groups[k].pcs.reduce((a, p) => a + p.len, 0) / 1000, 2)}</td><td class="num">${fmt(groups[k].kgm, 2)}</td></tr>`).join('')}</tbody></table>`
        : `<div class="muted">${L('مفيش قطاعات في البارت ليست بتاع المشروع ده — ارفعها من الديتيلنج الأول', 'No profiles in this project’s part list yet — upload it from detailing first')}</div>`}
      ${skipped.length ? `<p class="muted">${L('اتسابت (بيرلين / كولد فورم أو قطاع مش معروف)', 'Skipped (purlins / cold-formed / unknown)')}: ${esc([...new Set(skipped)].slice(0, 30).join(', '))}</p>` : ''}</div>
    <button class="btn green" id="nb-run" ${keys.length ? '' : 'disabled'}>▶ ${L('تشغيل السولفر', 'Run the solver')}</button><div id="nb-res"></div>`;
  $('#nb-run', el).onclick = () => {
    Object.assign(st, { stocks: $('#nb-s', el).value, kerf: nz($('#nb-k', el).value), splice: $('#nb-sp', el).value === '1', spliceType: $('#nb-st', el).value, minSeg: nz($('#nb-min', el).value), grade: $('#nb-gr', el).value.trim() || 'S275' });
    const stocks = st.stocks.split(/[,\s،]+/).map(Number).filter(n => n > 0); if (!stocks.length) return toast(L('اكتب أطوال الستوك', 'Enter the stock lengths'), true);
    const sel = $$('[data-g]', el).filter(c => c.checked).map(c => c.dataset.g);
    const res = sel.map(k => { const g = groups[k], r = nestBars(g.pcs, stocks, { kerf: st.kerf, splice: st.splice, spliceType: st.spliceType, minSeg: st.minSeg, depth: g.depth, rems: (S._rems || []).filter(x => x.kind === 'bar' && x.profile_key === k) });
      const cnt = {}; r.bars.forEach(b => { cnt[b.stock] = (cnt[b.stock] || 0) + 1; });
      const used = r.bars.reduce((a, b) => a + b.cuts.reduce((x, c) => x + c.len, 0), 0), stockL = r.bars.reduce((a, b) => a + b.stock, 0);
      return { k, g, ...r, cnt, use: stockL ? used / stockL : 0, kg: stockL / 1000 * g.kgm }; });
    showBarRes(pno, $('#nb-res', el), res, st);
  };
}

// ── from plan.js ──
{ const base = pageEngWork; pageEngWork = async function (stage) { await base(stage); if (!isHead(stage) && !isAdm()) return; const d = document.createElement('div'); d.id = 'ew-lim'; $('#page .page-head').after(d); deptLimitsCard(d, stage); }; }

// ── from r3.js ──
const _pageEngWork = pageEngWork;
pageEngWork = async function (stage, tab) {
  S._ewTab = S._ewTab || {}; tab = tab || S._ewTab[stage] || 'work'; S._ewTab[stage] = tab;
  const head = isHead(stage), T = L(STAGES[stage].ar, STAGES[stage].en);
  const tabs = [['work', '👷 ' + L('الشغل', 'Work')], ['log', '📒 ' + (stage === 'design' ? L('سجل التصميم', 'Design log') : L('سجل الديتيلنج', 'Detailing log'))], ['prs', '🛒 ' + L('طلبات الشراء', 'Purchase requests')]];
  if (stage === 'detailing') tabs.splice(2, 0, ['nest', '◫ ' + L('النستنج', 'Nesting')], ['paint', '🎨 ' + L('الدهانات', 'Paints')]);
  if (!tabs.some(t => t[0] === tab)) tab = 'work';
  const bar = `<div class="tabs ew-tabs">${tabs.map(([k, t]) => `<a data-ew="${k}" class="${k === tab ? 'active' : ''}">${t}</a>`).join('')}</div>`;
  if (tab === 'work') { await _pageEngWork(stage); $('#page .page-head')?.insertAdjacentHTML('afterend', bar); }
  else { $('#page').innerHTML = `<div class="page-head"><h1>${T}</h1><div class="grow"></div><button class="btn ghost" id="ew-pr">🛒 ${L('طلب شراء', 'Purchase request')}</button></div>${bar}<div id="ew-b"></div>`;
    $('#ew-pr').onclick = () => prChooser(stage);
    if (tab === 'log') await engLog($('#ew-b'), stage); else if (tab === 'nest') await nestZipUI($('#ew-b')); else if (tab === 'paint') await paintLibrary($('#ew-b')); else await deptPRs($('#ew-b'), stage); }
  $$('[data-ew]').forEach(a => a.onclick = () => pageEngWork(stage, a.dataset.ew));
};
async function engLog(el, stage) {
  const jobs = await fetchAll(() => S.sb.from('eng_jobs').select('*').eq('stage', stage).order('id', { ascending: false }));
  const F = S._elf = S._elf || {};
  const engs = [...new Set(jobs.map(j => j.assignee_name).filter(Boolean))].sort(), projs = [...new Set(jobs.map(j => j.project_no))].sort();
  el.innerHTML = `<div class="filters"><div><label>${L('المشروع', 'Project')}</label><select id="el-p"><option value="">${L('الكل', 'All')}</option>${projs.map(p => `<option ${p === F.p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
      <div><label>${L('المهندس', 'Engineer')}</label><select id="el-e"><option value="">${L('الكل', 'All')}</option>${engs.map(p => `<option ${p === F.e ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
      <div><label>${L('الحالة', 'Status')}</label><select id="el-s"><option value="">${L('الكل', 'All')}</option><option value="open" ${F.s === 'open' ? 'selected' : ''}>${L('لسه شغّال', 'Open')}</option><option value="done" ${F.s === 'done' ? 'selected' : ''}>${L('خلص', 'Finished')}</option></select></div>
      <div class="grow"></div><button class="btn ghost" id="el-x">⬇ Excel</button></div><div id="el-k"></div><div id="el-g"></div>`;
  const cols = [{ key: 'project_no', label: L('رقم المشروع', 'Project No.'), f: j => `<b class="ltr">${esc(j.project_no)}</b>` }, ...engPartCol(stage), { key: 'pn', label: L('المشروع', 'Project'), v: j => pname(j.project_no) },
    { key: 'phase', label: 'Phase', f: j => `<span class="ltr">P${j.phase || 1}</span>`, v: j => 'P' + (j.phase || 1) }, { key: 'rev', label: 'Rev', f: j => `<span class="ltr">Rev${revS(j.rev)}</span>`, v: j => 'Rev' + revS(j.rev) },
    { key: 'assignee_name', label: L('اتوزع على', 'Assigned to'), v: j => j.assignee_name || '—' }, { key: 'assigned_at', label: L('تاريخ التوزيع', 'Assigned'), v: j => String(j.assigned_at || '').slice(0, 10) },
    { key: 'status', label: L('الحالة', 'Status'), f: j => jobPill(j), v: j => j.status === 'approved' ? 'Code ' + j.client_code : (JOB_ST[j.status] || j.status) },
    { key: 'done', label: L('خلص؟', 'Finished?'), f: j => JOB_DONE.includes(j.status) ? `<span class="pill in">✔ ${esc(String(j.submitted_at || '').slice(0, 10))}</span>` : `<span class="pill gray">${L('لأ', 'No')}</span>`, v: j => JOB_DONE.includes(j.status) ? String(j.submitted_at || '').slice(0, 10) || 'Yes' : 'No' },
    { key: 'est_hours', label: L('ساعات متوقعة', 'Est. h'), num: true, sum: true }, { key: 'actual_hours', label: L('ساعات فعلية', 'Actual h'), num: true, sum: true },
    { key: 'released_at', label: 'Released', v: j => String(j.released_at || '').slice(0, 10) }, { key: 'sent_at', label: L('اتبعت للعميل', 'Sent'), v: j => String(j.sent_at || '').slice(0, 10) },
    { key: 'client_code', label: L('كود العميل', 'Client code'), v: j => j.client_code ? 'Code ' + j.client_code : '' }];
  const g = grid($('#el-g', el), { rows: [], footer: true, onRow: j => openJob(j, stage), cols });
  const apply = () => { F.p = $('#el-p', el).value; F.e = $('#el-e', el).value; F.s = $('#el-s', el).value;
    const rows = jobs.filter(j => (!F.p || j.project_no === F.p) && (!F.e || j.assignee_name === F.e) && (!F.s || (F.s === 'done') === JOB_DONE.includes(j.status)) && j.status !== 'cancelled');
    g.set(rows); const est = rows.reduce((a, j) => a + nz(j.est_hours), 0), act = rows.reduce((a, j) => a + nz(j.actual_hours), 0);
    $('#el-k', el).innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${rows.length}</div><div class="l">${L('شغلانة', 'jobs')}</div></div><div class="kpi"><div class="v num">${rows.filter(j => JOB_DONE.includes(j.status)).length}</div><div class="l">${L('خلصت', 'finished')}</div></div>
      <div class="kpi"><div class="v num">${fmt(est)} h</div><div class="l">${L('ساعات متوقعة', 'estimated hours')}</div></div><div class="kpi"><div class="v num ${act > est && est ? 'neg' : ''}">${fmt(act)} h</div><div class="l">${L('ساعات فعلية', 'actual hours')}</div></div></div>`;
    $('#el-x', el).onclick = () => exportXlsx(rows, cols.map(c => ({ ...c, x: c.v || (r => r[c.key]) })), stage === 'design' ? 'Design_Log' : 'Detailing_Log'); };
  ['el-p', 'el-e', 'el-s'].forEach(id => $('#' + id, el).onchange = apply); apply();
}
async function deptPRs(el, dept) {
  const prs = await fetchAll(() => S.sb.from('purchase_requests').select('*').eq('dept', dept).order('id', { ascending: false }));
  const ls = prs.length ? await fetchAll(() => S.sb.from('pr_lines').select('pr_id,ordered,unit_wt').in('pr_id', prs.map(p => p.id))) : [];
  const agg = {}; ls.forEach(l => { const a = agg[l.pr_id] = agg[l.pr_id] || { n: 0, w: 0 }; a.n++; a.w += nz(l.ordered) * nz(l.unit_wt); });
  const drafts = prs.filter(p => p.status === 'draft');
  el.innerHTML = `${drafts.length ? `<div class="card"><h3 class="sec" style="margin-top:0">💾 ${L('مسودات — راجعها وعدّل فيها وبعدين Release', 'Drafts — review, edit, then release')} (${drafts.length})</h3><div id="dp-d"></div></div>` : ''}<h3 class="sec">${L('كل الطلبات', 'All requests')}</h3><div id="dp-a"></div>`;
  const cols = [{ key: 'pr_no', label: 'PR', f: r => `<b class="ltr">${esc(r.pr_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span> ${esc(pname(r.project_no))}` },
    { key: 'category', label: L('النوع', 'Type'), f: r => esc(prCatName(r.category, r.sub)) }, { key: 'source_file', label: L('المصدر', 'Source'), f: r => esc(r.source_file || '') },
    { key: 'n', label: L('البنود', 'Lines'), num: true, v: r => agg[r.id]?.n || 0 }, { key: 'w', label: L('الوزن kg', 'Weight kg'), num: true, v: r => Math.round(agg[r.id]?.w || 0) },
    { key: 'requested_by_name', label: L('طلبه', 'By') }, { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${PR_CLS[r.status]}">${esc(PR_ST[r.status])}</span>` }];
  if (drafts.length) grid($('#dp-d', el), { rows: drafts, footer: false, onRow: r => editPRDraft(r.id, () => go(S.page)), cols: cols.concat([{ key: 'x', label: '', f: () => `<span class="link">${L('فتح وتعديل ›', 'Open & edit ›')}</span>` }]) });
  grid($('#dp-a', el), { rows: prs.filter(p => p.status !== 'draft'), footer: false, onRow: r => openPR(r.id), cols });
}
async function unpackBytes(name, buf, depth = 0) {
  const zip = buf[0] === 0x50 && buf[1] === 0x4b, rar = buf[0] === 0x52 && buf[1] === 0x61 && buf[2] === 0x72 && buf[3] === 0x21;
  const out = [], push = async (n, b) => { if (depth < 3 && /\.(zip|rar)$/i.test(n)) out.push(...await unpackBytes(n, b, depth + 1)); else out.push({ name: n, bytes: b }); };
  if (zip) { await loadScript('pizzip.min.js'); const z = new PizZip(buf); for (const [n, f] of Object.entries(z.files)) if (!f.dir) await push(n, f.asUint8Array()); return out; }
  if (rar) { await loadScript('unrar_wasm.js'); await loadScript('unrar.min.js');
    const bin = atob(window.UNRAR_WASM), wasm = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) wasm[i] = bin.charCodeAt(i);
    const ex = await Unrar.createExtractorFromData({ data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), wasmBinary: wasm.buffer });
    const { files } = ex.extract(); for (const f of [...files]) { if (f.fileHeader.flags.directory || !f.extraction) continue; await push(f.fileHeader.name, f.extraction); } return out; }
  if (/\.(7z)$/i.test(name)) throw new Error(L('ملفات 7z مش مدعومة — اضغطها ZIP أو RAR', '7z is not supported — use ZIP or RAR'));
  return [{ name, bytes: buf }];
}
const stemOf = n => String(n).split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
const markKey = s => String(s || '').toUpperCase().replace(/\s+/g, '').replace(/[^A-Z0-9.\-_]/g, '');
async function nestZipUI(el) {
  const projs = (S.projects || []).filter(p => /^P\d+$/.test(p.project_no) || p.rfq_id);
  const P = NZ.plates, B = NZ.bars;
  el.innerHTML = `<div class="card"><div class="form-grid">
      <div class="field span2"><label>${L('المشروع', 'Project')} *</label><select id="nz-p"><option value=""></option>${projs.map(p => `<option value="${esc(p.project_no)}" ${p.project_no === NZ.pno ? 'selected' : ''}>${esc(p.project_no)} — ${esc(p.name || '')}</option>`).join('')}</select></div>
      <div class="field span2"><label>📦 ${L('ملف مضغوط فيه ملفات الـ DXF (ZIP أو RAR) — والبارت ليست لو جواه', 'Archive with the DXF files (ZIP or RAR) — and the part list if it is inside')} *</label><input type="file" id="nz-z" accept=".zip,.rar"></div>
      <div class="field span2"><label>📋 ${L('البارت ليست (Excel) — لو مش جوه الملف المضغوط', 'Part list (Excel) — if it is not in the archive')}</label><input type="file" id="nz-pl" accept=".xlsx,.xls,.csv">
        <div class="muted" style="font-size:12px">${L('لو مفيش، البرنامج بياخد آخر بارت ليست اترفعت على المشروع في الديتيلنج.', 'If none, the last part list uploaded to the project in detailing is used.')}</div></div></div></div>
    <details class="card"><summary><b>⚙ ${L('إعدادات البلتات', 'Plate settings')}</b> — ${L('مقاسات الستوك والمسافات', 'stock sizes and gaps')}</summary><div class="form-grid" style="margin-top:8px">
      <div class="field"><label>${L('المسافة بين القطع mm', 'Gap mm')}</label><input type="number" id="nz-g" value="${P.gap}"></div><div class="field"><label>${L('هامش الحواف mm', 'Edge margin mm')}</label><input type="number" id="nz-m" value="${P.margin}"></div>
      <div class="field"><label>${L('الرتبة', 'Grade')}</label><input id="nz-gr" value="${esc(P.grade)}"></div>
      <div class="field span2"><label>${L('مقاسات ألواح الستوك mm (عرض×طول، ممكن تحدد تخانة: 10:1500x6000)', 'Stock sheets mm (width×length, optional thickness: 10:1500x6000)')}</label><input id="nz-st" class="ltr" value="${esc(P.stock.map(s => (s.t ? s.t + ':' : '') + s.w + 'x' + s.l).join(', '))}"></div></div></details>
    <details class="card"><summary><b>⚙ ${L('إعدادات الهوت رولد', 'Hot-rolled settings')}</b> — ${L('أطوال الأعواد والتوصيل', 'bar lengths and splicing')}</summary><div class="form-grid" style="margin-top:8px">
      <div class="field"><label>${L('أطوال الستوك mm', 'Stock lengths mm')}</label><input id="nz-bs" class="ltr" value="${esc(B.stocks)}"></div><div class="field"><label>Kerf mm</label><input type="number" id="nz-k" value="${B.kerf}"></div>
      <div class="field"><label>${L('بالتوصيل؟', 'Splicing?')}</label><select id="nz-sp"><option value="0">${L('من غير توصيل', 'No splicing')}</option><option value="1" ${B.splice ? 'selected' : ''}>${L('بالتوصيل', 'With splicing')}</option></select></div>
      <div class="field"><label>${L('نوع التوصيل', 'Splice type')}</label><select id="nz-st2"><option value="v">${L('رأسي', 'Vertical')}</option><option value="45" ${B.spliceType === '45' ? 'selected' : ''}>45°</option></select></div>
      <div class="field"><label>${L('أقل حتة في التوصيل mm', 'Min spliced piece mm')}</label><input type="number" id="nz-min" value="${B.minSeg}"></div><div class="field"><label>${L('الرتبة', 'Grade')}</label><input id="nz-bg" value="${esc(B.grade)}"></div></div></details>
    <button class="btn green" id="nz-go">▶ ${L('اقرا الملفات واعمل النستنج', 'Read the files and nest')}</button><div id="nz-r"></div>`;
  $('#nz-go', el).onclick = async () => {
    const pno = $('#nz-p', el).value, f = $('#nz-z', el).files[0], plf = $('#nz-pl', el).files[0]; NZ.pno = pno;
    if (!pno) return toast(L('اختار المشروع', 'Choose the project'), true); if (!f && !plf) return toast(L('ارفع الملف المضغوط', 'Upload the archive'), true);
    Object.assign(P, { gap: nz($('#nz-g', el).value), margin: nz($('#nz-m', el).value), grade: $('#nz-gr', el).value.trim() || 'S275',
      stock: $('#nz-st', el).value.split(/[,،;]+/).map(x => { const m = x.trim().match(/^(?:(\d+(?:\.\d+)?)\s*:)?\s*(\d+)\s*[x×*]\s*(\d+)$/i); return m ? { t: m[1] || '', w: Number(m[2]), l: Number(m[3]) } : null; }).filter(Boolean) });
    Object.assign(B, { stocks: $('#nz-bs', el).value, kerf: nz($('#nz-k', el).value), splice: $('#nz-sp', el).value === '1', spliceType: $('#nz-st2', el).value, minSeg: nz($('#nz-min', el).value), grade: $('#nz-bg', el).value.trim() || 'S275' });
    const R = $('#nz-r', el); R.innerHTML = `<div class="muted">${L('جاري فك الملف وقراية الـ DXF…', 'Unpacking and reading the DXF files…')}</div>`;
    try { await needXlsx(); const res = await nestFromFiles(pno, f, plf); nestZipShow(pno, R, res); } catch (e) { R.innerHTML = ''; fail(e); }
  };
}
async function nestFromFiles(pno, archive, plFile) {
  const entries = archive ? await unpackBytes(archive.name, new Uint8Array(await archive.arrayBuffer())) : [];
  const dxfs = entries.filter(e => /\.dxf$/i.test(e.name)), sheets = entries.filter(e => /\.(xlsx|xls|csv)$/i.test(e.name));
  let parts = null, plSrc = '';
  const tryPL = async (blob, nm) => { try { const rows = await parseTekla(blob, 'part_list'); if (rows.length) { parts = rows; plSrc = nm; } } catch (e) {} };
  if (plFile) await tryPL(plFile, plFile.name);
  for (const s of sheets) { if (parts) break; await tryPL(new Blob([s.bytes]), stemOf(s.name)); }
  if (!parts) { const its = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'part')).catch(() => []);
    if (its.length) { const mx = Math.max(...its.map(i => nz(i.rev))); parts = its.filter(i => nz(i.rev) === mx); plSrc = L('البارت ليست المرفوعة على المشروع', 'project part list'); } }
  parts = parts || [];
  const dmap = new Map(); for (const d of dxfs) dmap.set(markKey(stemOf(d.name)), d);
  const dxfFor = mark => { const k = markKey(mark); if (dmap.has(k)) return dmap.get(k);
    for (const [kk, d] of dmap) if (kk.endsWith('-' + k) || kk.endsWith('_' + k) || kk.startsWith(k + '-') || kk.startsWith(k + '_') || kk.replace(/^0+/, '') === k.replace(/^0+/, '')) return d; return null; };
  const used = new Set(), plates = [], bars = {}, other = [], noShape = [];
  let id = 0;
  for (const p of parts) {
    const qty = Math.max(1, Math.round(nz(p.qty))), pl = plateParse(p.profile), d = dxfFor(p.mark);
    if (d) used.add(d);
    if (pl) {
      let shape = null; if (d) { try { const loops = dxfParse(new TextDecoder().decode(d.bytes)); if (loops.length) shape = shapeFromLoops(loops); } catch (e) {} }
      if (!shape) { if (!nz(p.length_mm)) { noShape.push(p.mark); continue; } shape = { w: pl.w, h: nz(p.length_mm), area: pl.w * nz(p.length_mm), loops: null }; if (d) noShape.push(p.mark); }
      const gr = typeof gradeNorm === 'function' ? gradeNorm(p.material) : ''; for (let k = 0; k < qty; k++) plates.push({ id: id++, mark: p.mark, t: pl.t, g: gr, w: shape.w, h: shape.h, area: shape.area, loops: shape.loops });
      continue;
    }
    const pr = profParse(p.profile);
    if (pr) { let len = nz(p.length_mm);
      if (!len && d) { try { const sh = shapeFromLoops(dxfParse(new TextDecoder().decode(d.bytes))); len = Math.max(sh.w, sh.h); } catch (e) {} }
      if (!len) { other.push(p.mark + ' ' + (p.profile || '')); continue; }
      const gr = typeof gradeNorm === 'function' ? gradeNorm(p.material) : '', bk = pr.key + (gr ? ` [${gr}]` : ''); const g = bars[bk] = bars[bk] || { ...pr, grade: gr, pcs: [] }; for (let k = 0; k < qty; k++) g.pcs.push({ mark: p.mark, len }); continue; }
    other.push(p.mark + ' ' + (p.profile || ''));
  }
  // DXF files that are not in the part list: plates with the thickness in the name (…PL10… / …T10…), one piece each
  const lone = dxfs.filter(d => !used.has(d));
  const loneSkipped = [];
  for (const d of lone) { const tm = stemOf(d.name).match(/(?:PL|T|THK)[-_ ]?(\d+(?:\.\d+)?)/i);
    if (!tm) { loneSkipped.push(stemOf(d.name)); continue; }
    try { const loops = dxfParse(new TextDecoder().decode(d.bytes)); if (!loops.length) { loneSkipped.push(stemOf(d.name)); continue; } const sh = shapeFromLoops(loops);
      plates.push({ id: id++, mark: stemOf(d.name), t: Number(tm[1]), w: sh.w, h: sh.h, area: sh.area, loops: sh.loops }); } catch (e) { loneSkipped.push(stemOf(d.name)); } }
  const stock = NZ.plates.stock.map(s => ({ t: s.t === '' ? null : Number(s.t), w: Number(s.w), l: Number(s.l) })).filter(s => s.w > 0 && s.l > 0).map(s => s.w > s.l ? { ...s, w: s.l, l: s.w } : s);
  const pres = plates.length ? nestPlates(plates, stock, NZ.plates.gap, NZ.plates.margin) : [];
  const stocks = NZ.bars.stocks.split(/[,\s،]+/).map(Number).filter(n => n > 0);
  const bres = Object.keys(bars).sort().map(k => { const g = bars[k], r = nestBars(g.pcs, stocks, { key: g.key, kerf: NZ.bars.kerf, splice: NZ.bars.splice, spliceType: NZ.bars.spliceType, minSeg: NZ.bars.minSeg, depth: g.depth });
    const cnt = {}; r.bars.forEach(b => { cnt[b.stock] = (cnt[b.stock] || 0) + 1; });
    const usedL = r.bars.reduce((a, b) => a + b.cuts.reduce((x, c) => x + c.len, 0), 0), stockL = r.bars.reduce((a, b) => a + b.stock, 0);
    return { k, g, ...r, cnt, use: stockL ? usedL / stockL : 0, kg: stockL / 1000 * g.kgm }; });
  return { pres, bres, info: { dxf: dxfs.length, parts: parts.length, plSrc, plates: plates.length, barPcs: Object.values(bars).reduce((a, g) => a + g.pcs.length, 0), other, noShape, loneSkipped, matched: used.size }, src: archive?.name || plFile?.name || '' };
}
function nestZipShow(pno, R, res) {
  const I = res.info;
  R.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">📦 ${L('قراية الملفات', 'Files read')}</h3>
      <div>${L('ملفات DXF', 'DXF files')}: <b>${I.dxf}</b> (${L('اتربط منها بالبارت ليست', 'matched to the part list')} <b>${I.matched}</b>) — ${L('البارت ليست', 'Part list')}: <b>${I.parts}</b> ${L('بند', 'lines')} <span class="muted">(${esc(I.plSrc || L('مفيش', 'none'))})</span></div>
      <div>▭ ${L('بلتات', 'Plates')}: <b>${I.plates}</b> ${L('قطعة', 'pcs')} — ⌶ ${L('هوت رولد', 'Hot rolled')}: <b>${I.barPcs}</b> ${L('قطعة', 'pcs')}</div>
      ${I.other.length ? `<div class="muted">${L('اتسابت (بيرلين / كولد فورم / مش معروفة)', 'Skipped (purlins / cold-formed / unknown)')}: ${esc(I.other.slice(0, 25).join(', '))}${I.other.length > 25 ? ' …' : ''}</div>` : ''}
      ${I.noShape.length ? `<div class="muted">${L('بلتات من غير شكل DXF (اتحسبت مستطيل من البارت ليست)', 'Plates without a DXF shape (taken as rectangles)')}: ${esc(I.noShape.slice(0, 25).join(', '))}</div>` : ''}
      ${I.loneSkipped.length ? `<div class="msg err">${L('ملفات DXF مش في البارت ليست ومفيش تخانة في اسمها — مدخلتش', 'DXF files not in the part list and no thickness in the name — skipped')}: ${esc(I.loneSkipped.slice(0, 25).join(', '))}</div>` : ''}</div>
    <div class="tabs"><a data-nr="p" class="active">▭ ${L('البلتات', 'Plates')}</a><a data-nr="b">⌶ ${L('الهوت رولد', 'Hot rolled')}</a></div><div id="nr-p"></div><div id="nr-b" style="display:none"></div>`;
  $$('[data-nr]', R).forEach(a => a.onclick = () => { $$('[data-nr]', R).forEach(x => x.classList.toggle('active', x === a)); $('#nr-p', R).style.display = a.dataset.nr === 'p' ? '' : 'none'; $('#nr-b', R).style.display = a.dataset.nr === 'b' ? '' : 'none'; });
  const P = $('#nr-p', R), B = $('#nr-b', R);
  if (res.pres.length) { showPlateRes(pno, P, res.pres, NZ.plates);
    $('#nr-pr', P).onclick = async () => { try { const sum = plateSummary(res.pres), tot = sum.reduce((a, r) => a + r.kg, 0);
        const { data: run, error } = await S.sb.from('nest_runs').insert({ project_no: pno, kind: 'plates', settings: { ...NZ.plates, src: res.src }, result: { summary: sum }, total_weight: tot, created_by_name: ME().full_name }).select().single(); if (error) throw error;
        await nestDraftPR(pno, 'plates', run, sum.map(r => ({ type: 'Plate / Sheet', grade: r.grade || NZ.plates.grade, thk: String(r.t), size: String(r.w / 1000), length: String(r.l / 1000), qty: String(r.n), unit: 'PC' }))); } catch (e) { fail(e); } }; }
  else P.innerHTML = `<div class="empty">${L('مفيش بلتات', 'No plates')}</div>`;
  if (res.bres.length) { showBarRes(pno, B, res.bres, NZ.bars);
    $('#nr-pr', B).onclick = async () => { try { const tot = res.bres.reduce((a, r) => a + r.kg, 0), lines = [];
        res.bres.forEach(r => Object.entries(r.cnt).forEach(([l, n]) => lines.push({ type: r.g.type, grade: r.g.grade || NZ.bars.grade, thk: r.g.thk == null ? '' : String(r.g.thk), size: r.g.size, length: String(l / 1000), qty: String(n), unit: 'PC' })));
        const { data: run, error } = await S.sb.from('nest_runs').insert({ project_no: pno, kind: 'profiles', settings: { ...NZ.bars, src: res.src }, result: res.bres.map(r => ({ k: r.k, cnt: r.cnt, use: r.use, kg: r.kg })), total_weight: tot, created_by_name: ME().full_name }).select().single(); if (error) throw error;
        await nestDraftPR(pno, 'hot_rolled', run, lines); } catch (e) { fail(e); } }; }
  else B.innerHTML = `<div class="empty">${L('مفيش قطاعات هوت رولد', 'No hot-rolled profiles')}</div>`;
  if (!res.pres.length && res.bres.length) $('[data-nr="b"]', R).click();
}
{ // place new pages next to their module's first page
  const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; const i = e.indexOf(it); e.splice(i, 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('fab_dash', 'fab_work'); place('inst_dash', 'inst_work'); place('store_incoming', 'moves'); place('store_custody', 'store_incoming'); place('acc_invreq', 'acc_customers'); place('acc_collect', 'acc_invreq'); place('sales_collect', 'rfqs');
}

// ── from r4a.js ──
async function paintLibrary(el) {
  const rows = await fetchAll(() => S.sb.from('paint_library').select('*').order('coat').order('name')).catch(() => []);
  (el || $('#page')).innerHTML = `<div class="page-head"><h${el ? 3 : 1}${el ? ' class="sec"' : ''}>🎨 ${L('مكتبة الدهانات', 'Paint library')}</h${el ? 3 : 1}><div class="grow"></div><button class="btn green" id="pl-new">+ ${L('دهان', 'Paint')}</button></div>
    <p class="muted">${L('الكمية باللتر = المساحة ÷ معدل الفرد (م²/لتر) × (1 + الهالك).', 'Litres = area ÷ spreading rate (m²/l) × (1 + waste).')}</p><div id="pl-g"></div>`;
  const edit = r => { const m = modal({ title: r ? r.name : L('دهان جديد', 'New paint'), body: `<div class="form-grid"><div class="field span2"><label>${L('الاسم', 'Name')} *</label><input id="p-n" value="${esc(r?.name || '')}"></div>
      <div class="field"><label>${L('الطبقة', 'Coat')}</label><select id="p-c">${Object.entries(COATS).map(([k, v]) => `<option value="${k}" ${k === r?.coat ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>${L('معدل الفرد م²/لتر', 'Spreading rate m²/l')} *</label><input type="number" step="0.01" id="p-r" value="${esc(r?.rate_m2_l || '')}"></div>
      <div class="field"><label>${L('الهالك %', 'Waste %')}</label><input type="number" id="p-w" value="${esc(r ? nz(r.waste_pct) * 100 : 15)}"></div><div class="field"><label>DFT µm</label><input type="number" id="p-d" value="${esc(r?.dft_um || '')}"></div>
      <div class="field span2"><label>${L('المواصفة', 'Specification')}</label><input id="p-s" value="${esc(r?.spec || '')}"></div></div>`, foot: `${r ? `<button class="btn red" id="p-x">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="p-ok">${L('حفظ', 'Save')}</button>` });
    $('#p-ok', m.el).onclick = async () => { const row = { name: $('#p-n', m.el).value.trim(), coat: $('#p-c', m.el).value, rate_m2_l: Number($('#p-r', m.el).value), waste_pct: nz($('#p-w', m.el).value) / 100, dft_um: Number($('#p-d', m.el).value) || null, spec: $('#p-s', m.el).value.trim() || null };
      if (!row.name || !(row.rate_m2_l > 0)) return toast(L('الاسم ومعدل الفرد مطلوبين', 'Name and rate required'), true);
      const { error } = r ? await S.sb.from('paint_library').update(row).eq('id', r.id) : await S.sb.from('paint_library').insert(row); if (error) return fail(error); m.close(); paintLibrary(el); };
    if (r) $('#p-x', m.el).onclick = async () => { await S.sb.from('paint_library').delete().eq('id', r.id); m.close(); paintLibrary(el); }; };
  grid($('#pl-g'), { rows, footer: false, onRow: edit, cols: [{ key: 'coat', label: L('الطبقة', 'Coat'), f: r => esc(COATS[r.coat] || r.coat) }, { key: 'name', label: L('الاسم', 'Name') }, { key: 'spec', label: L('المواصفة', 'Spec') },
    { key: 'rate_m2_l', label: 'm²/l', num: true }, { key: 'waste_pct', label: L('الهالك', 'Waste'), f: r => fmt(nz(r.waste_pct) * 100, 0) + '%' }, { key: 'dft_um', label: 'DFT µm', num: true }] });
  $('#pl-new').onclick = () => edit(null);
}

// ── from r4f.js ──
{ const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; e.splice(e.indexOf(it), 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('hr_monthly', 'hr_emps'); place('hr_daily', 'hr_monthly'); place('hr_att', 'hr_daily'); place('hr_payroll', 'hr_att'); place('hr_law', 'hr_payroll'); place('hr_alerts', 'hr_law');
  place('inst_incoming', 'inst_work'); place('inst_trips', 'inst_incoming'); place('inst_equipment', 'inst_trips'); place('inst_dues', 'inst_equipment');
  place('paint_lib', 'detail_work'); place('ceo_revert', 'users'); place('acc_dues', 'acc_paysheets'); place('acc_payroll', 'acc_dues'); }

// ── from r5.js ──
{ const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; e.splice(e.indexOf(it), 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('fab_ship', 'fab_work'); place('store_ship', 'store_fab'); place('fleet_drivers', 'fleet_vehicles'); place('fleet_alerts', 'fleet_drivers'); place('hr_company_docs', 'hr_alerts'); }

// ── from r5b.js ──
{ const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; e.splice(e.indexOf(it), 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('inst_team', 'inst_work'); place('inst_att', 'inst_team'); place('inst_att_ok', 'inst_att'); }

// ── from r6.js ──
{ const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; e.splice(e.indexOf(it), 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('inst_missing', 'inst_att_ok'); place('acc_bank', 'acc_paysheets'); place('acc_receipts', 'acc_bank'); place('hr_dues', 'hr_payroll'); place('hr_warn', 'hr_alerts'); }

// ── from r9.js ──
async function loadRems() { S._rems = await fetchAll(() => S.sb.from('remnants').select('*').eq('status', 'in_stock')).catch(() => []); }
{ const b2 = nestBarsUI; nestBarsUI = function (pno, el, parts) { loadRems(); return b2(pno, el, parts); }; }

// ── from r12.js ──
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
        ${r?.datasheet_path ? `<span class="link" id="p-dso">📎 ${L('الداتا شيت المحفوظ', 'saved data sheet')}</span>${drvA(r.datasheet_path)}` : ''}<button class="btn green sm" type="button" id="p-ai">✨ ${L('اقرأ بـ RAFCO AI واملا', 'Read with RAFCO AI and fill')}</button><span class="muted" id="p-st"></span></div>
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

/* ── Engineering work — job timer, review, weight check, drawing zips, nesting results ── */

// ── from nest.js ──
function sheetSvg(s, wpx = 520) {
  const W = s.size.l, H = s.size.w, k = wpx / W;
  return `<svg viewBox="0 0 ${W} ${H}" width="${wpx}" height="${Math.round(H * k)}" class="nest-svg"><rect x="0" y="0" width="${W}" height="${H}" fill="#f4f6fa" stroke="#14213d" stroke-width="${2 / k}"/>
    ${s.parts.map(({ p, x, y, r }) => { const w = r ? p.h : p.w, h = r ? p.w : p.h;   // sheet drawn landscape: X along length
      const tx = y, ty = x, ww = h, hh = w;
      const body = p.loops ? p.loops.map(l => `<polyline fill="${l === p.loops[0] ? '#c9d6f2' : 'none'}" stroke="#1f3160" stroke-width="${1 / k}" points="${l.map(([px, py]) => { const X = r ? py : px, Y = r ? p.w - px : py; return `${(tx + Y).toFixed(1)},${(ty + X).toFixed(1)}`; }).join(' ')}"/>`).join('')
        : `<rect x="${tx}" y="${ty}" width="${ww}" height="${hh}" fill="#c9d6f2" stroke="#1f3160" stroke-width="${1 / k}"/>`;
      const fs = Math.max(20, Math.min(ww, hh) / 3, 12 / k);
      return body + (Math.min(ww, hh) * k > 9 ? `<text x="${tx + ww / 2}" y="${ty + hh / 2}" font-size="${Math.min(fs, 120)}" text-anchor="middle" dominant-baseline="middle" fill="#14213d">${esc(p.mark)}</text>` : ''); }).join('')}</svg>`;
}
function plateSummary(res) {
  const rows = []; res.forEach(g => { const c = {}; g.sheets.filter(s => !s.size.rem).forEach(s => { const k = s.size.w + 'x' + s.size.l; c[k] = c[k] || { t: g.t, grade: g.grade || '', w: s.size.w, l: s.size.l, n: 0 }; c[k].n++; }); Object.values(c).forEach(x => rows.push({ ...x, kg: x.w * x.l * x.t * 7.85e-6 * x.n })); });
  return rows;
}
function showPlateRes(pno, el, res, st) {
  const sum = plateSummary(res), tot = sum.reduce((a, r) => a + r.kg, 0), bad = res.flatMap(g => g.bad);
  const useAvg = (() => { let a = 0, s = 0; res.forEach(g => g.sheets.forEach(x => { a += x.use * x.size.w * x.size.l; s += x.size.w * x.size.l; })); return s ? a / s * 100 : 0; })();
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">✔ ${L('نتيجة النستنج', 'Nesting result')} — ${L('استغلال', 'utilisation')} <b class="num">${fmt(useAvg, 1)}%</b></h3>
    ${bad.length ? `<div class="msg err">${L('قطع أكبر من كل مقاسات الستوك', 'Parts larger than every stock size')}: ${esc([...new Set(bad.map(b => b.mark + ' (t' + b.t + ')'))].join(', '))}</div>` : ''}
    <table class="grid"><thead><tr><th>${L('التخانة', 'Thk')}</th><th>${L('مقاس اللوح', 'Sheet')}</th><th>${L('عدد الألواح', 'Sheets')}</th><th>${L('الوزن kg', 'Weight kg')}</th></tr></thead><tbody>
      ${sum.map(r => `<tr><td class="num">${r.t} mm${r.grade ? ` <span class="pill gray">${esc(r.grade)}</span>` : ''}</td><td class="num">${r.w} × ${r.l}</td><td class="num"><b>${r.n}</b></td><td class="num">${fmt(r.kg, 1)}</td></tr>`).join('')}
      <tr class="tot"><td colspan="2">${L('الإجمالي', 'Total')}</td><td class="num">${sum.reduce((a, r) => a + r.n, 0)}</td><td class="num">${fmt(tot, 1)}</td></tr></tbody></table>
    <div class="nest-btns"><button class="btn ghost" id="nr-pdf">🖨 PDF ${L('النستنج', 'nesting')}</button><button class="btn green" id="nr-pr">🛒 ${L('تمام — اعمل طلب شراء', 'OK — raise the purchase request')}</button></div></div>
    ${res.map(g => g.sheets.map((s, i) => `<div class="card nest-sheet"><b>t = ${g.t} mm${g.grade ? ' — ' + esc(g.grade) : ''} — ${s.size.w} × ${s.size.l} — #${i + 1}${s.size.rem ? ' — ♻ ' + esc(s.size.rem) : ''}${s.size.hi ? ' — ⬆ ' + L('جريد أعلى', 'higher grade') + ' ' + esc(s.size.hi) : ''}</b> <span class="muted">${s.parts.length} ${L('قطعة', 'pcs')} — ${fmt(s.use * 100, 1)}%</span><div>${sheetSvg(s)}</div></div>`).join('')).join('')}`;
  const save = async () => { const { data, error } = await S.sb.from('nest_runs').insert({ project_no: pno, kind: 'plates', settings: { gap: st.gap, margin: st.margin, grade: st.grade, stock: st.stock },
      result: { summary: sum, sheets: res.map(g => ({ t: g.t, sheets: g.sheets.map(s => ({ size: s.size, use: s.use, parts: s.parts.map(x => ({ m: x.p.mark, x: x.x, y: x.y, r: x.r, w: x.p.w, h: x.p.h })) })) })) }, total_weight: tot, created_by_name: ME().full_name }).select().single(); if (error) throw error; return data; };
  $('#nr-pdf', el).onclick = () => printDoc(`<h2 class="doc-t">PLATE NESTING — ${esc(pno)} ${esc(pname(pno))}</h2>
      <table class="qt"><thead><tr><th>Thk (mm)</th><th>Sheet (mm)</th><th>Qty</th><th>Weight (kg)</th></tr></thead><tbody>${sum.map(r => `<tr><td>${r.t}</td><td>${r.w} × ${r.l}</td><td class="r">${r.n}</td><td class="r">${fmt(r.kg, 1)}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="2">TOTAL — utilisation ${fmt(useAvg, 1)}%</td><td class="r">${sum.reduce((a, r) => a + r.n, 0)}</td><td class="r">${fmt(tot, 1)}</td></tr></tfoot></table>
      ${res.map(g => g.sheets.map((s, i) => `<div class="nest-p"><b>t = ${g.t} mm — ${s.size.w} × ${s.size.l} — Sheet ${i + 1}/${g.sheets.length}</b> (${s.parts.length} pcs, ${fmt(s.use * 100, 1)}%)<br>${sheetSvg(s, 680)}
        <div class="nest-l">${Object.entries(s.parts.reduce((a, x) => { a[x.p.mark] = (a[x.p.mark] || 0) + 1; return a; }, {})).map(([k, v]) => `${esc(k)} ×${v}`).join(' · ')}</div></div>`).join('')).join('')}`, `${pno} Plate nesting.pdf`);
  $('#nr-pr', el).onclick = async () => { try { const run = await save();
      prForm({ category: 'plates', dept: 'detailing', project_no: pno, nest_id: run.id, source_file: 'Nesting #' + run.id, note: L('من النستنج', 'From nesting') + ' #' + run.id,
        after: async pr => { await S.sb.from('nest_runs').update({ pr_id: pr.id }).eq('id', run.id); } },
        sum.map(r => ({ type: 'Plate / Sheet', grade: st.grade, thk: String(r.t), size: String(r.w / 1000), length: String(r.l / 1000), qty: String(r.n), unit: 'PC' }))); } catch (e) { fail(e); } };
}
function barSvg(b, wpx = 600) {
  const k = wpx / b.stock; let x = 0;
  return `<svg viewBox="0 0 ${b.stock} 120" width="${wpx}" height="26" class="nest-svg" preserveAspectRatio="none"><rect x="0" y="0" width="${b.stock}" height="120" fill="#f4f6fa" stroke="#14213d" stroke-width="${2 / k}"/>
    ${b.cuts.map(c => { const r = `<rect x="${x}" y="0" width="${c.len}" height="120" fill="${c.splice ? '#f6d6a8' : '#c9d6f2'}" stroke="#1f3160" stroke-width="${1.5 / k}"/>`; x += c.len; return r; }).join('')}</svg>
    <div class="bar-l">${b.cuts.map(c => `${esc(c.mark)} ${fmt(c.len)}${c.splice ? ' ✂' + c.splice : ''}`).join(' | ')} <span class="muted">— ${L('فاضل', 'waste')} ${fmt(Math.max(0, b.stock - b.used))}</span></div>`;
}
function showBarRes(pno, el, res, st) {
  const tot = res.reduce((a, r) => a + r.kg, 0), bad = res.flatMap(r => r.bad.map(b => r.k + ' ' + b.mark));
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">✔ ${L('نتيجة النستنج', 'Nesting result')} ${st.splice ? `<span class="pill ret">${L('بتوصيل', 'with splices')} ${st.spliceType === '45' ? '45°' : L('رأسي', 'vertical')}</span>` : ''}</h3>
    ${bad.length ? `<div class="msg err">${L('قطع أطول من أطول عود والتوصيل مش مسموح', 'Pieces longer than the longest bar and splicing is off')}: ${esc(bad.slice(0, 20).join(', '))}</div>` : ''}
    <table class="grid"><thead><tr><th>${L('القطاع', 'Profile')}</th><th>${L('الأعواد المطلوبة', 'Bars required')}</th><th>${L('استغلال', 'Use')}</th><th>${L('الوزن kg', 'Weight kg')}</th></tr></thead><tbody>
      ${res.map(r => `<tr><td class="ltr">${esc(r.k)}</td><td class="num">${Object.entries(r.cnt).sort((a, b) => b[0] - a[0]).map(([l, n]) => `<b>${n}</b> × ${fmt(l / 1000, 1)} m`).join(' + ')}</td><td class="num">${fmt(r.use * 100, 1)}%</td><td class="num">${fmt(r.kg, 1)}</td></tr>`).join('')}
      <tr class="tot"><td colspan="3">${L('الإجمالي', 'Total')}</td><td class="num">${fmt(tot, 1)}</td></tr></tbody></table>
    <div class="nest-btns"><button class="btn ghost" id="nr-pdf">🖨 PDF ${L('النستنج', 'nesting')}</button><button class="btn green" id="nr-pr">🛒 ${L('تمام — اعمل طلب شراء', 'OK — raise the purchase request')}</button></div></div>
    ${res.map(r => `<div class="card"><b class="ltr">${esc(r.k)}</b><div>${r.bars.map(b => `<div class="bar-row"><span class="num">${fmt(b.stock / 1000, 1)} m</span>${barSvg(b)}</div>`).join('')}</div></div>`).join('')}`;
  const save = async () => { const { data, error } = await S.sb.from('nest_runs').insert({ project_no: pno, kind: 'profiles', settings: { kerf: st.kerf, stocks: st.stocks, splice: st.splice, spliceType: st.spliceType, minSeg: st.minSeg, grade: st.grade },
      result: res.map(r => ({ k: r.k, cnt: r.cnt, use: r.use, kg: r.kg, bars: r.bars })), total_weight: tot, created_by_name: ME().full_name }).select().single(); if (error) throw error; return data; };
  $('#nr-pdf', el).onclick = () => printDoc(`<h2 class="doc-t">PROFILE CUTTING PLAN — ${esc(pno)} ${esc(pname(pno))}</h2>
      <p>Kerf ${st.kerf} mm — ${st.splice ? `Splicing allowed (${st.spliceType === '45' ? '45° bevel' : 'vertical'}, min piece ${st.minSeg} mm)` : 'No splicing'}</p>
      <table class="qt"><thead><tr><th>Profile</th><th>Bars</th><th>Utilisation</th><th>Weight (kg)</th></tr></thead><tbody>${res.map(r => `<tr><td>${esc(r.k)}</td><td>${Object.entries(r.cnt).sort((a, b) => b[0] - a[0]).map(([l, n]) => `${n} × ${fmt(l / 1000, 1)} m`).join(' + ')}</td><td class="r">${fmt(r.use * 100, 1)}%</td><td class="r">${fmt(r.kg, 1)}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="3">TOTAL</td><td class="r">${fmt(tot, 1)}</td></tr></tfoot></table>
      ${res.map(r => `<div class="nest-p"><b>${esc(r.k)}</b>${r.bars.map((b, i) => `<div class="bar-row"><span>${i + 1}. ${fmt(b.stock / 1000, 1)} m</span>${barSvg(b, 640)}</div>`).join('')}</div>`).join('')}`, `${pno} Profile cutting plan.pdf`);
  $('#nr-pr', el).onclick = async () => { try { const run = await save(); const lines = [];
      res.forEach(r => Object.entries(r.cnt).forEach(([l, n]) => lines.push({ type: r.g.type, grade: st.grade, thk: r.g.thk == null ? '' : String(r.g.thk), size: r.g.size, length: String(l / 1000), qty: String(n), unit: 'PC' })));
      prForm({ category: 'hot_rolled', dept: 'detailing', project_no: pno, nest_id: run.id, source_file: 'Nesting #' + run.id, note: L('من النستنج', 'From nesting') + ' #' + run.id,
        after: async pr => { await S.sb.from('nest_runs').update({ pr_id: pr.id }).eq('id', run.id); } }, lines); } catch (e) { fail(e); } };
}

// ── from r9.js ──
async function lastNest(pno) { const { data } = await S.sb.from('nest_runs').select('id').eq('project_no', pno).order('id', { ascending: false }).limit(1).maybeSingle(); return data?.id || null; }
{ const base = showPlateRes; showPlateRes = function (pno, el, res, st) {
    base(pno, el, res, st);
    const used = res.flatMap(g => g.sheets.filter(s => s.size.rem).map(s => s.size.rem));
    if (used.length) $('.card', el)?.insertAdjacentHTML('beforeend', `<div class="msg in">♻ ${L('اتستخدم من بواقي رافكو الأول', 'RAFCO remnants used first')}: <span class="ltr">${esc(used.join(', '))}</span></div>`);
    const b = $('#nr-pr', el); if (!b) return; const orig = b.onclick;
    b.onclick = async () => { await orig(); const fresh = [];
      res.forEach(g => g.sheets.forEach(s => { const gap = nz(st.gap), far = Math.max(0, ...s.parts.map(x => x.y + (x.r ? x.p.w : x.p.h))) + gap, rest = s.size.l - far;
        if (rest > 0.5) fresh.push({ kind: 'plate', thk: g.t, grade: st.grade, width_mm: s.size.w, length_mm: Math.round(rest), weight_kg: Math.round(s.size.w * rest * g.t * 7.85e-6 * 100) / 100, type: 'Plate / Sheet' }); }));
      await saveRemnants(pno, used, fresh); };
  }; }
{ const base = showBarRes; showBarRes = function (pno, el, res, st) {
    base(pno, el, res, st);
    const used = res.flatMap(r => (r.rems || []).map(b => b.rem));
    if (used.length) $('.card', el)?.insertAdjacentHTML('beforeend', `<div class="msg in">♻ ${L('اتستخدم من بواقي رافكو الأول', 'RAFCO remnants used first')}: ${res.filter(r => (r.rems || []).length).map(r => `<span class="ltr">${esc(r.k)}: ${r.rems.map(b => esc(b.rem) + ' (' + fmt(b.stock) + ')').join(', ')}</span>`).join(' — ')}</div>`);
    const b = $('#nr-pr', el); if (!b) return; const orig = b.onclick;
    b.onclick = async () => { await orig(); const fresh = [];
      res.forEach(r => r.bars.concat(r.rems || []).forEach(bar => { const rest = Math.round(bar.stock - bar.used); if (rest > 0.5) fresh.push({ kind: 'bar', profile_key: r.k, type: r.g.type, size: r.g.size == null ? null : String(r.g.size), thk: r.g.thk ?? null, grade: st.grade, length_mm: rest, weight_kg: Math.round(rest / 1000 * nz(r.g.kgm) * 100) / 100 }); }));
      await saveRemnants(pno, used, fresh); };
  }; }

// ── from r12.js ──
async function fileBlob(row, onProg) { const ref = row.path || fileRef(row);
  if (String(ref).startsWith('gdrive:')) return (await driveBlob(ref.slice(7), onProg)).blob;
  const { data, error } = await PF().download(ref); if (error) throw error; return data; }
// what goes into a ZIP: a file uploaded several times (same name and size) once, its newest copy;
// different files under one name all go in, as "name (2).pdf" — inside a ZIP the last one would silently replace the others
function zipList(rows) {
  const at = r => String(r.created_at || r.at || ''), one = new Map(), keep = [];
  rows.filter(r => !isJunk(r) && !isTeklaData(r)).forEach(r => { const k = r.size ? r.name + '|' + r.size : null, i = k ? one.get(k) : undefined;
    if (i === undefined) { if (k) one.set(k, keep.length); keep.push(r); } else if (at(r) > at(keep[i])) keep[i] = r; });
  const used = new Set(); return keep.map(r => { let n = r.name; for (let i = 2; used.has(n.toLowerCase()); i++) n = r.name.replace(/(\.[^./]*)?$/, (m, e) => ` (${i})${e || ''}`); used.add(n.toLowerCase()); return { ...r, name: n }; });
}
async function zipRows(rows, zipName) {
  if (!rows.length) return toast(L('مفيش ملفات', 'No files'), true);
  const list = zipList(rows), all = list.every(r => Number(r.size)) ? list.reduce((a, r) => a + Number(r.size), 0) : 0; let done = 0; const bad = [];
  const box = dlBox(L('بيجهز الملفات', 'Preparing files'));
  try { const z = new PizZip(); for (const [i, r] of list.entries()) { const show = (g, t) => box.set(all ? done + g : g, all || t, `${i + 1} / ${list.length}`); show(0, 0);
      try { const b = await fileBlob(r, show); done += b.size; z.file(r.name, new Uint8Array(await b.arrayBuffer())); } catch (e) { console.warn(r.name, e); bad.push({ name: r.name, e }); } }
    if (bad.length === list.length) throw bad[0].e;   // nothing arrived: no empty ZIP
    const b = z.generate({ type: 'blob', compression: 'STORE' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = zipName; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    if (bad.length) zipMissing(bad, list.length); }
  catch (e) { fail(e); } finally { box.close(); } }
// one file that does not come down doesn't stop the others, but it is always named: a ZIP that is short must not look whole
function zipMissing(bad, n) {
  modal({ title: '⚠ ' + L('فيه ملفات ما نزلتش', 'Some files did not download'), body: `<div class="msg warn">${L(`نزل ${n - bad.length} من ${n} ملف. الملفات دي مش جوه الـ ZIP:`, `${n - bad.length} of ${n} files came down. These are not in the ZIP:`)}</div>
    <ul>${bad.map(b => `<li><b class="ltr">${esc(b.name)}</b> <span class="muted">— ${esc(String(b.e?.message || b.e || '').slice(0, 160))}</span></li>`).join('')}</ul>` });
}
// "Download all" button: the files it takes are asked for at the click. app.js switches a button off while it works,
// but only up to its own time limit; _zip keeps a second click from starting a long download again
const allLabel = n => `⬇ ${L('تحميل الكل', 'Download all')} (${n})`;
function wireAll(b, rows, zipName) { if (b) b.onclick = async () => { if (b._zip) return; b._zip = true; try { await needZip(); await zipRows(rows(), zipName()); } catch (e) { fail(e); } finally { b._zip = false; } }; }
async function needZip() { if (window.PizZip) return; await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'pizzip.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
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
async function jobReview(el, j, fs) {
  const grp = { model: 'Tekla Model', drawings: 'Drawings', assembly_list: 'Assembly List', part_list: 'Part List', bolt_list: 'Bolt List', reports: 'Other Files', erection: L('رسومات التركيب', 'Erection drawings'), ifc: '🧊 IFC', submission: L('ملفات التسليم', 'Submission') };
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
      B.innerHTML = `<div class="muted">${rows.map(r => `<span class="link" data-o="${rows.indexOf(r)}">📗 ${esc(r.name)}</span>${drvA(fileRef(r))}`).join(' · ')}</div>
        <div class="tbl-wrap" style="max-height:340px"><table class="grid"><thead><tr><th>Mark</th><th>${kind === 'bolt' ? 'Description' : 'Profile'}</th><th>Qty</th>${kind === 'bolt' ? '' : '<th>Length</th><th>Wt/pc kg</th><th>Wt kg</th>'}</tr></thead><tbody>
        ${L2.map(x => `<tr><td class="ltr"><b>${esc(x.mark)}</b></td><td class="ltr">${esc(kind === 'bolt' ? x.description || '' : x.profile || '')}</td><td class="num">${fmt(x.n)}</td>${kind === 'bolt' ? '' : `<td class="num">${fmt(x.length_mm)}</td><td class="num">${fmt(x.weight_kg, 1)}</td><td class="num">${fmt(nz(x.weight_kg) * x.n, 1)}</td>`}</tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="2">${L('الإجمالي', 'Total')} (${L2.length})</td><td class="num">${fmt(L2.reduce((a, x) => a + x.n, 0))}</td>${kind === 'bolt' ? '' : `<td></td><td></td><td class="num"><b>${fmt(tw / 1000, 3)} t</b></td>`}</tr></tfoot></table></div>`;
      $$('[data-o]', B).forEach(a => a.onclick = () => downloadPath(fileRef(rows[Number(a.dataset.o)]), rows[Number(a.dataset.o)].name));
    } else folderViewer(B, rows.map(r => ({ ...r })), { title: grp[k] || k, zip: `${j.project_no}_${k}`,
      // the Drive folder of this phase and revision; only when a file here is on the Drive
      drive: rows.some(x => String(fileRef(x)).startsWith('gdrive:')) && ['design', 'detailing'].includes(j.stage) ? () => driveFolderUrl(j.project_no, j.stage, j.id) : null }); };
  $$('[data-jr]', el).forEach(a => a.onclick = () => show(a.dataset.jr)); if (kinds.length) show(kinds[0]);
}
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
async function revisionFiles(r) {
  const reg = await fetchAll(() => S.sb.from('project_files').select('name').eq('pcode', r.pcode).eq('folder', 'rfq')).catch(() => []);
  const n = Math.max(0, ...reg.map(f => Number((f.name.match(/^Rev(\d+)\//) || [])[1]) || 0)) + 1, rev = 'Rev' + String(n).padStart(2, '0');
  return { rev, put: async files => { for (const f of files) f._rel = `${rev}/${f.webkitRelativePath || f.name}`; await attachFiles(r.pcode, 'rfq', files, { kind: 'client_rev' }); } };
}
