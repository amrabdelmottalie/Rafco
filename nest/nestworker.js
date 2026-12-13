/* RAFCO ERP 2.27 — true-shape plate nesting in a background worker (N37).
   Geometry and placement from SVGnest (MIT, Jack Qiao — see SVGNEST_LICENSE.txt): no-fit polygons (Minkowski for outer
   contacts, orbital NFP for holes so small parts go inside the holes of big ones), bottom-left placement, genetic search
   over the insertion order and the rotation of every part, for a given time.
   in : { cmd:'run', groups:[{ t, parts:[{uid, src, mark, poly:[[x,y]...], holes:[[[x,y]...]]}], rems:[{code,w,l}], stock:[{w,l}] }],
          gap, margin, rotations, time_s }
   out: progress {type:'progress', p, use} … then {type:'done', groups:[{ t, sheets:[{ w, l, rem, parts:[{uid, x, y, r}] }], bad:[uid] }]} */
importScripts('clipper.js', 'matrix.js', 'geometryutil.js', 'placementworker.js');
var global = { env: {} }; var DEADLINE = 0, START = 0, TOTAL = 1;
const P = a => a.map(([x, y]) => ({ x, y }));
function offset(poly, d) {   // grow (d>0) or shrink (d<0) a polygon, mm
  const sc = 1000, c = poly.map(p => ({ X: Math.round(p.x * sc), Y: Math.round(p.y * sc) })), co = new ClipperLib.ClipperOffset(2, 0.25 * sc), out = new ClipperLib.Paths();
  co.AddPath(c, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon); co.Execute(out, d * sc);
  if (!out.length) return null; let best = out[0]; for (const o of out) if (Math.abs(ClipperLib.Clipper.Area(o)) > Math.abs(ClipperLib.Clipper.Area(best))) best = o;
  return best.map(p => ({ x: p.X / sc, y: p.Y / sc }));
}
function clean(poly) { const sc = 1000, c = poly.map(p => ({ X: Math.round(p.x * sc), Y: Math.round(p.y * sc) })); const r = ClipperLib.Clipper.CleanPolygon(c, 0.3 * sc); return r.length >= 3 ? r.map(p => ({ x: p.X / sc, y: p.Y / sc })) : poly; }
function rot(poly, deg) { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), r = poly.map(p => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
  if (poly.children) { r.children = poly.children.map(h => rot(h, deg)); r.childNodes = r.children; } return r; }
function minkowski(A, B) {
  const sc = 1e7, Ac = A.map(p => ({ X: p.x * sc, Y: p.y * sc })), Bc = B.map(p => ({ X: -p.x * sc, Y: -p.y * sc }));
  const sol = ClipperLib.Clipper.MinkowskiSum(Ac, Bc, true); let n = null, la = null;
  for (const s of sol) { const q = s.map(p => ({ x: p.X / sc, y: p.Y / sc })), a = GeometryUtil.polygonArea(q); if (la === null || la > a) { n = q; la = a; } }
  return n ? [n.map(p => ({ x: p.x + B[0].x, y: p.y + B[0].y }))] : null;
}
function nfpPair(A, B, inside) {   // A, B already rotated
  let nfp;
  if (inside) { nfp = GeometryUtil.isRectangle(A, 0.001) ? GeometryUtil.noFitPolygonRectangle(A, B) : GeometryUtil.noFitPolygon(A, B, true, false);
    if (nfp) nfp.forEach(n => { if (GeometryUtil.polygonArea(n) > 0) n.reverse(); }); return nfp && nfp.length ? nfp : null; }
  nfp = minkowski(A, B); if (!nfp || !nfp.length) return null;
  nfp.forEach((n, i) => { if (GeometryUtil.polygonArea(n) > 0) n.reverse(); if (i > 0 && GeometryUtil.pointInPolygon(n[0], nfp[0]) && GeometryUtil.polygonArea(n) < 0) n.reverse(); });
  if (A.childNodes && A.childNodes.length) { const Bb = GeometryUtil.getPolygonBounds(B);
    for (const h of A.childNodes) { const Hb = GeometryUtil.getPolygonBounds(h); if (Hb.width > Bb.width && Hb.height > Bb.height) { const c = GeometryUtil.noFitPolygon(h, B, true, false);
        if (c) c.forEach(x => { if (GeometryUtil.polygonArea(x) < 0) x.reverse(); nfp.push(x); }); } } }
  return nfp;
}
// one layout of the parts (given order + rotations) on copies of one bin; NFPs cached by shape (src) and rotation
function layout(bin, parts, order, rots, cache) {
  const key = (a, b, inside, ra, rb) => JSON.stringify({ A: a, B: b, inside, Arotation: ra, Brotation: rb });
  const list = order.map((i, k) => { const p = parts[i]; const q = p.shape.slice(0); q.children = p.shape.children; q.childNodes = p.shape.children; q.id = p.src; q.uid = p.uid; q.source = p.src; q.rotation = rots[k]; return q; });
  // NFPs are made on demand inside the placement (only parts that meet on the same sheet), with a hard time limit
  const w = new PlacementWorker(bin, list, list.map(x => x.id), rots, { clipperScale: 10000000 }, cache); global.env.self = w;
  w.getNfp = (A, B, inside) => { try { return nfpPair(A, B, inside); } catch (e) { return null; } }; w.deadline = DEADLINE;
  return w.placePaths(list.slice(0));
}
function rectBin(w, l, gap, margin) { const W = w - 2 * margin + gap, L = l - 2 * margin + gap; const b = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: L }, { x: 0, y: L }]; b.id = -1; return b; }
function search(bin, parts, ms, rotations, onBest) {
  // genetic search (SVGnest): population 10, mutation 10 %, start from the biggest area first
  const cache = {}, n = parts.length, angles = Array.from({ length: rotations }, (_, i) => i * 360 / rotations), bb = GeometryUtil.getPolygonBounds(bin);
  const fits = (p, a) => { const r = GeometryUtil.getPolygonBounds(rot(p.shape, a)); return r.width <= bb.width + 1e-6 && r.height <= bb.height + 1e-6; };
  const rndA = p => { const s = angles.slice().sort(() => Math.random() - 0.5); return s.find(a => fits(p, a)) ?? 0; };
  const adam = { o: parts.map((_, i) => i).sort((a, b) => Math.abs(GeometryUtil.polygonArea(parts[b].shape)) - Math.abs(GeometryUtil.polygonArea(parts[a].shape))), r: null }; adam.r = adam.o.map(i => fits(parts[i], 0) ? 0 : rndA(parts[i]));
  const mutate = g => { const c = { o: g.o.slice(), r: g.r.slice() }; for (let i = 0; i < n; i++) { if (Math.random() < 0.1 && i + 1 < n) { [c.o[i], c.o[i + 1]] = [c.o[i + 1], c.o[i]]; [c.r[i], c.r[i + 1]] = [c.r[i + 1], c.r[i]]; } if (Math.random() < 0.1) c.r[i] = rndA(parts[c.o[i]]); } return c; };
  const mate = (m, f) => { const cut = Math.round(Math.min(Math.max(Math.random(), 0.1), 0.9) * (n - 1)), a = { o: m.o.slice(0, cut), r: m.r.slice(0, cut) };
    f.o.forEach((x, i) => { if (!a.o.includes(x)) { a.o.push(x); a.r.push(f.r[i]); } }); return a; };
  let pop = [adam]; while (pop.length < 10) pop.push(mutate(adam));
  const t0 = Date.now(); let best = null, evals = 0; DEADLINE = t0 + ms;
  const evalG = g => { if (g.f != null) return; const r = layout(bin, parts, g.o, g.r, cache); g.f = r ? r.fitness : 1e9; g.res = r; evals++; postMessage({ type: 'progress', p: Math.min(0.99, (Date.now() - START) / TOTAL) }); if (r && (!best || r.fitness < best.fitness)) { best = r; onBest?.(r); } };
  DEADLINE = t0 + Math.max(ms, 20000); evalG(pop[0]); DEADLINE = t0 + ms;
  while (Date.now() - t0 < ms && n > 1) {
    for (const g of pop) { evalG(g); if (Date.now() - t0 >= ms) break; }
    pop.sort((a, b) => (a.f ?? 1e9) - (b.f ?? 1e9));
    const next = [pop[0]]; const pick = () => { const w = pop.map((_, i) => 1 / (i + 1)), s = w.reduce((a, x) => a + x, 0); let r = Math.random() * s; for (let i = 0; i < pop.length; i++) { r -= w[i]; if (r <= 0) return pop[i]; } return pop[0]; };
    while (next.length < 10) { const c = mate(pick(), pick()); next.push(Math.random() < 0.5 ? mutate(c) : c); } pop = next;
  }
  return best;
}
onmessage = e => {
  const M = e.data; if (M.cmd !== 'run') return;
  const gap = +M.gap || 0, margin = +M.margin || 0, rotations = M.rotations || 4, out = []; START = Date.now(); TOTAL = (M.time_s || 60) * 1000;
  const total = M.groups.reduce((a, g) => a + g.parts.length, 0) || 1; let doneN = 0;
  for (const G of M.groups) {
    // parts grown by half the gap; holes shrunk by half the gap
    let parts = G.parts.map(p => { let o = offset(P(p.poly), gap / 2) || P(p.poly); o = clean(o); if (GeometryUtil.polygonArea(o) > 0) o.reverse();
      const holes = (p.holes || []).map(h => offset(P(h), -gap / 2)).filter(h => h && h.length >= 3 && Math.abs(GeometryUtil.polygonArea(h)) > 400).map(h => { if (GeometryUtil.polygonArea(h) < 0) h.reverse(); return clean(h); });
      o.children = holes; return { uid: p.uid, src: p.src, shape: o }; });
    const res = { t: G.t, sheets: [], bad: [] }, share = (M.time_s || 60) * 1000 * (G.parts.length / total);
    // 1) remnants first, biggest first, one sheet each
    const remEnd = Date.now() + share / 3;
    for (const R of (G.rems || []).slice().sort((a, b) => b.w * b.l - a.w * a.l)) { if (!parts.length || Date.now() > remEnd) break;
      const r = search(rectBin(R.w, R.l, gap, margin), parts, Math.max(300, Math.min(4000, remEnd - Date.now())), rotations); const pl = r?.placements?.[0]; if (!pl || !pl.length) continue;
      const used = new Set(pl.map(x => x.uid)); res.sheets.push({ w: R.w, l: R.l, rem: R.code, parts: pl.map(x => ({ uid: x.uid, x: x.x, y: x.y, r: x.rotation })) }); parts = parts.filter(p => !used.has(p.uid)); }
    // 2) every stock size, the least bought area wins; the last sheet tries a smaller size
    if (parts.length) { let best = null; const sizes = G.stock.length ? G.stock : [{ w: 1500, l: 6000 }];
      for (const S0 of sizes) { const bin = rectBin(S0.w, S0.l, gap, margin);
        const r = search(bin, parts, share / sizes.length, rotations, b => postMessage({ type: 'progress', p: Math.min(0.99, (doneN + parts.length * 0.5) / total), sheets: b.placements.length }));
        if (!r) continue; const cost = r.placements.length * S0.w * S0.l + r.paths.length * 1e12; if (!best || cost < best.cost) best = { r, S0, cost }; }
      if (best) { const pls = best.r.placements;
        pls.forEach((pl, i) => { let S1 = best.S0;
          if (i === pls.length - 1) for (const s of sizes.filter(s => s.w * s.l < best.S0.w * best.S0.l).sort((a, b) => a.w * a.l - b.w * b.l)) { const ps = parts.filter(p => pl.some(x => x.uid === p.uid)), r2 = search(rectBin(s.w, s.l, gap, margin), ps, 1500, rotations);
            if (r2 && r2.placements.length === 1 && !r2.paths.length) { res.sheets.push({ w: s.w, l: s.l, rem: null, parts: r2.placements[0].map(x => ({ uid: x.uid, x: x.x, y: x.y, r: x.rotation })) }); S1 = null; break; } }
          if (S1) res.sheets.push({ w: S1.w, l: S1.l, rem: null, parts: pl.map(x => ({ uid: x.uid, x: x.x, y: x.y, r: x.rotation })) }); });
        res.bad = best.r.paths.map(p => p.uid); } else res.bad = parts.map(p => p.uid); }
    doneN += G.parts.length; postMessage({ type: 'progress', p: doneN / total }); out.push(res);
  }
  postMessage({ type: 'done', groups: out });
};
