/* RAFCO ERP — nesting for the detailing head (note 4): plates (DXF shapes / part-list plates on stock sheets)
   and hot-rolled profiles (cut lengths on 6 / 12 m bars, optional splicing vertical or 45°). PDF + purchase request. */
'use strict';

// ---------------- DXF (ASCII) → loops of points in mm ----------------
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
// shape → rotated to its smallest bounding rectangle, origin at 0,0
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

// ---------------- MaxRects bin packing (best short side fit, 90° rotation) ----------------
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

// ---------------- round 10: pair non-rectangular copies (trapezoids, tapered strips, stiffener triangles) rotated 180° ----------------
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
// rotate a piece's loops 90° inside its box: (x,y) → (y, w − x)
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
// composite placements → the two real pieces (each with its own outline; positions in the packing frame)
function unPair(parts) { const out = [];
  for (const x of parts) { const P = x.p.pair; if (!P) { out.push(x); continue; }
    if (!x.r) { out.push({ p: P.A, x: x.x, y: x.y, r: false }, { p: P.B, x: x.x + P.d, y: x.y, r: false }); }
    else { out.push({ p: P.A, x: x.x, y: x.y + P.d, r: true }, { p: P.B, x: x.x, y: x.y, r: true }); } }
  return out; }
// pieces [{id, mark, w, h, area, loops}] → sheets of one stock size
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

// ---------------- profiles: Tekla profile text → store type / size ----------------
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

// 1-D cutting: First-Fit-Decreasing on the longest stock, shrink bars to shorter stock, optional splice (1 joint per piece)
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

// ---------------- page ----------------
async function pageNesting() {
  if (!isHead('detailing') && !isAdm()) { $('#page').innerHTML = `<div class="empty">${L('النستنج متاح لرئيس قسم الديتيلنج بس', 'Nesting is for the detailing head only')}</div>`; return; }
  $('#page').innerHTML = `<div class="page-head"><h1>${L('النستنج — بلتات وقطاعات', 'Nesting — plates & profiles')}</h1></div><div id="ns"></div>`;
  await pickProject($('#ns'), async () => { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no').eq('kind', 'part')).catch(() => []);
    const set = new Set(its.map(i => i.project_no)); (S.projects || []).filter(p => /^P\d+$/.test(p.project_no)).forEach(p => set.add(p.project_no));
    return [...set].sort().map(c => ({ code: c, name: pname(c) })); }, nestProject, S._pick);
}
async function nestProject(pno, el, kind = 'plates') {
  const parts = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'part').order('mark')).catch(() => []);
  const runs = await fetchAll(() => S.sb.from('nest_runs').select('id,kind,created_at,created_by_name,total_weight,pr_id').eq('project_no', pno).order('id', { ascending: false })).catch(() => []);
  el.innerHTML = `<div class="tabs"><a data-k="plates" class="${kind === 'plates' ? 'active' : ''}">▭ ${L('البلتات (DXF / البارت ليست)', 'Plates (DXF / part list)')}</a><a data-k="profiles" class="${kind === 'profiles' ? 'active' : ''}">⌶ ${L('القطاعات الهوت رولد', 'Hot-rolled profiles')}</a></div>
    <div id="nb"></div>${runs.length ? `<h3 class="sec">${L('نستنج سابق', 'Previous runs')}</h3><ul class="flist">${runs.map(r => `<li>${r.kind === 'plates' ? '▭' : '⌶'} <span class="num">${esc(String(r.created_at).slice(0, 16).replace('T', ' '))}</span> — ${esc(r.created_by_name || '')} — <b class="num">${fmt(nz(r.total_weight) / 1000, 3)} t</b> ${r.pr_id ? '✔ PR' : ''}</li>`).join('')}</ul>` : ''}`;
  $$('.tabs a', el).forEach(a => a.onclick = () => nestProject(pno, el, a.dataset.k));
  if (kind === 'plates') nestPlatesUI(pno, $('#nb', el), parts); else nestBarsUI(pno, $('#nb', el), parts);
}
const NEST = {};
function nestPlatesUI(pno, el, parts) {
  const st = NEST[pno + 'p'] = NEST[pno + 'p'] || { gap: 10, margin: 10, grade: 'S275', stock: [{ t: '', w: 1500, l: 6000 }, { t: '', w: 2000, l: 6000 }, { t: '', w: 1250, l: 2500 }], dxf: [], usePL: true };
  const pl = parts.map(p => ({ p, d: plateParse(p.profile) })).filter(x => x.d && nz(x.p.length_mm));
  el.innerHTML = `<div class="card"><div class="form-grid">
      <div class="field"><label>${L('المسافة بين القطع (Kerf + Gap) mm', 'Gap between parts (kerf + gap) mm')}</label><input type="number" id="np-g" value="${st.gap}"></div>
      <div class="field"><label>${L('هامش حواف اللوح mm', 'Sheet edge margin mm')}</label><input type="number" id="np-m" value="${st.margin}"></div>
      <div class="field"><label>${L('الرتبة', 'Grade')}</label><input id="np-gr" value="${esc(st.grade)}" list="dl-np-gr"><datalist id="dl-np-gr">${ST_GRADES.map(g => `<option value="${g}">`).join('')}</datalist></div></div>
    <h3 class="sec">${L('مقاسات ألواح الستوك', 'Stock sheet sizes')}</h3><table class="lines" id="np-st"><thead><tr><th>${L('التخانة mm (فاضي = كل التخانات)', 'Thickness mm (blank = all)')}</th><th>${L('العرض mm', 'Width mm')}</th><th>${L('الطول mm', 'Length mm')}</th><th></th></tr></thead><tbody></tbody></table>
    <button class="btn ghost sm" id="np-sa">+ ${L('مقاس', 'Size')}</button></div>
    <div class="card"><h3 class="sec" style="margin-top:0">${L('القطع', 'Parts')}</h3>
      <label class="chk"><input type="checkbox" id="np-pl" ${st.usePL ? 'checked' : ''}> ${L('بلتات البارت ليست (PL / FLT)', 'Part-list plates (PL / FLT)')} — <b>${pl.length}</b> ${L('بند', 'lines')}, <b>${fmt(pl.reduce((a, x) => a + nz(x.p.qty), 0))}</b> ${L('قطعة', 'pcs')}</label>
      <div class="field" style="margin-top:8px"><label>${L('ملفات DXF للبلتات (كل ملف = قطعة؛ اسم الملف = المارك)', 'Plate DXF files (one part per file; file name = mark)')}</label><input type="file" id="np-dxf" multiple accept=".dxf"></div>
      <div id="np-dl"></div></div>
    <button class="btn green" id="np-run">▶ ${L('تشغيل السولفر', 'Run the solver')}</button><div id="np-res"></div>`;
  const stb = $('#np-st tbody', el);
  const drawStock = () => { stb.innerHTML = st.stock.map((s, i) => `<tr><td><input data-s="${i}" data-k="t" value="${esc(s.t)}" class="ltr"></td><td><input data-s="${i}" data-k="w" value="${esc(s.w)}" class="ltr"></td><td><input data-s="${i}" data-k="l" value="${esc(s.l)}" class="ltr"></td><td><span class="del-line" data-x="${i}">✕</span></td></tr>`).join('');
    $$('[data-s]', stb).forEach(x => x.oninput = () => { st.stock[Number(x.dataset.s)][x.dataset.k] = x.value.trim(); }); $$('[data-x]', stb).forEach(x => x.onclick = () => { st.stock.splice(Number(x.dataset.x), 1); drawStock(); }); };
  drawStock(); $('#np-sa', el).onclick = () => { st.stock.push({ t: '', w: 1500, l: 6000 }); drawStock(); };
  const drawDxf = () => { $('#np-dl', el).innerHTML = st.dxf.length ? `<table class="grid"><thead><tr><th>${L('الملف / المارك', 'File / mark')}</th><th>${L('المقاس', 'Size')}</th><th>${L('التخانة mm', 'Thk mm')}</th><th>${L('العدد', 'Qty')}</th><th></th></tr></thead><tbody>
      ${st.dxf.map((d, i) => `<tr><td class="ltr">${esc(d.mark)}</td><td class="num">${fmt(d.w)} × ${fmt(d.h)}</td><td><input data-d="${i}" data-k="t" value="${esc(d.t || '')}" style="width:70px" class="ltr"></td><td><input data-d="${i}" data-k="qty" value="${esc(d.qty || 1)}" style="width:70px" class="ltr"></td><td><span class="del-line" data-dx="${i}">✕</span></td></tr>`).join('')}</tbody></table>` : '';
    $$('[data-d]', el).forEach(x => x.oninput = () => { st.dxf[Number(x.dataset.d)][x.dataset.k] = x.value.trim(); }); $$('[data-dx]', el).forEach(x => x.onclick = () => { st.dxf.splice(Number(x.dataset.dx), 1); drawDxf(); }); };
  drawDxf();
  $('#np-dxf', el).onchange = async e => { for (const f of e.target.files) { try { const loops = dxfParse(await f.text()); if (!loops.length) { toast(f.name + ': ' + L('مفيش أشكال', 'no shapes'), true); continue; }
        const sh = shapeFromLoops(loops), mark = f.name.replace(/\.dxf$/i, ''), lp = parts.find(p => p.mark.toLowerCase() === mark.toLowerCase()), d = lp ? plateParse(lp.profile) : null;
        const tm = mark.match(/(?:PL|T)(\d+(?:\.\d+)?)/i);
        st.dxf.push({ mark, ...sh, t: d?.t || (tm ? Number(tm[1]) : ''), qty: lp ? nz(lp.qty) : 1 }); } catch (er) { toast(f.name + ': ' + er.message, true); } }
    st.usePL = false; $('#np-pl', el).checked = false; e.target.value = ''; drawDxf(); };
  $('#np-pl', el).onchange = e => { st.usePL = e.target.checked; };
  $('#np-run', el).onclick = () => {
    st.gap = nz($('#np-g', el).value); st.margin = nz($('#np-m', el).value); st.grade = $('#np-gr', el).value.trim() || 'S275';
    const stock = st.stock.map(s => ({ t: s.t === '' ? null : Number(s.t), w: Number(s.w), l: Number(s.l) })).filter(s => s.w > 0 && s.l > 0).map(s => s.w > s.l ? { ...s, w: s.l, l: s.w } : s);
    if (!stock.length) return toast(L('اكتب مقاسات الستوك', 'Enter the stock sizes'), true);
    const pcs = []; let id = 0;
    const dxfMarks = new Set(st.dxf.map(d => d.mark.toLowerCase()));
    if (st.usePL) pl.forEach(({ p, d }) => { if (dxfMarks.has(p.mark.toLowerCase())) return; for (let k = 0; k < Math.max(1, Math.round(nz(p.qty))); k++) pcs.push({ id: id++, mark: p.mark, t: d.t, w: d.w, h: nz(p.length_mm), area: d.w * nz(p.length_mm), loops: null }); });
    st.dxf.forEach(d => { if (!nz(d.t)) return; for (let k = 0; k < Math.max(1, Math.round(nz(d.qty))); k++) pcs.push({ id: id++, mark: d.mark, t: Number(d.t), w: d.w, h: d.h, area: d.area, loops: d.loops }); });
    if (st.dxf.some(d => !nz(d.t))) toast(L('فيه ملفات DXF من غير تخانة — مش هتدخل النستنج', 'Some DXF files have no thickness — skipped'), true);
    if (!pcs.length) return toast(L('مفيش قطع للنستنج', 'No parts to nest'), true);
    $('#np-res', el).innerHTML = `<div class="muted">${L('جاري الحل…', 'Solving…')}</div>`;
    setTimeout(() => { const res = nestPlates(pcs, stock, st.gap, st.margin, (S._rems || []).filter(r => r.kind === 'plate')); showPlateRes(pno, $('#np-res', el), res, st); }, 30);
  };
}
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
  const rows = []; res.forEach(g => { const c = {}; g.sheets.filter(s => !s.size.rem).forEach(s => { const k = s.size.w + 'x' + s.size.l; c[k] = c[k] || { t: g.t, w: s.size.w, l: s.size.l, n: 0 }; c[k].n++; }); Object.values(c).forEach(x => rows.push({ ...x, kg: x.w * x.l * x.t * 7.85e-6 * x.n })); });
  return rows;
}
function showPlateRes(pno, el, res, st) {
  const sum = plateSummary(res), tot = sum.reduce((a, r) => a + r.kg, 0), bad = res.flatMap(g => g.bad);
  const useAvg = (() => { let a = 0, s = 0; res.forEach(g => g.sheets.forEach(x => { a += x.use * x.size.w * x.size.l; s += x.size.w * x.size.l; })); return s ? a / s * 100 : 0; })();
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">✔ ${L('نتيجة النستنج', 'Nesting result')} — ${L('استغلال', 'utilisation')} <b class="num">${fmt(useAvg, 1)}%</b></h3>
    ${bad.length ? `<div class="msg err">${L('قطع أكبر من كل مقاسات الستوك', 'Parts larger than every stock size')}: ${esc([...new Set(bad.map(b => b.mark + ' (t' + b.t + ')'))].join(', '))}</div>` : ''}
    <table class="grid"><thead><tr><th>${L('التخانة', 'Thk')}</th><th>${L('مقاس اللوح', 'Sheet')}</th><th>${L('عدد الألواح', 'Sheets')}</th><th>${L('الوزن kg', 'Weight kg')}</th></tr></thead><tbody>
      ${sum.map(r => `<tr><td class="num">${r.t} mm</td><td class="num">${r.w} × ${r.l}</td><td class="num"><b>${r.n}</b></td><td class="num">${fmt(r.kg, 1)}</td></tr>`).join('')}
      <tr class="tot"><td colspan="2">${L('الإجمالي', 'Total')}</td><td class="num">${sum.reduce((a, r) => a + r.n, 0)}</td><td class="num">${fmt(tot, 1)}</td></tr></tbody></table>
    <div class="nest-btns"><button class="btn ghost" id="nr-pdf">🖨 PDF ${L('النستنج', 'nesting')}</button><button class="btn green" id="nr-pr">🛒 ${L('تمام — اعمل طلب شراء', 'OK — raise the purchase request')}</button></div></div>
    ${res.map(g => g.sheets.map((s, i) => `<div class="card nest-sheet"><b>t = ${g.t} mm — ${s.size.w} × ${s.size.l} — #${i + 1}${s.size.rem ? ' — ♻ ' + esc(s.size.rem) : ''}</b> <span class="muted">${s.parts.length} ${L('قطعة', 'pcs')} — ${fmt(s.use * 100, 1)}%</span><div>${sheetSvg(s)}</div></div>`).join('')).join('')}`;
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
PAGES.nesting = { t: 'النستنج', ico: '◫', r: () => pageNesting(), g: 'eng' };
