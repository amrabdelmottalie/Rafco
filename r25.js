// ======================================================================
//  r25.js — round 25 (2.27), N37 true-shape plate nesting inside the ERP
//  The rectangle nesting runs first (fast). Then the real DXF outlines are nested in a background worker
//  (nest/nestworker.js — SVGnest geometry, MIT): parts inside the holes of other parts, rotations 0/90/180/270,
//  remnants first, every stock size. The result with less steel bought is kept; the screen says how much it saved.
//  The result has the same shape as before (sheets → parts with x, y and their outline), so saving, reservations,
//  the PR and the cutting screen do not change.
// ======================================================================
// 2.28: off by default — on P0016 (3930 mostly strip plates) it took ~5 min and came out 2.6 t WORSE than rectangles.
// The detailer turns it on per run for jobs with complex parts (gussets, holes, curved plates); capped to ~45 s.
const NZ_TS = { on: false, time: 45 };
function tsRun(groups, opt, onProg) {
  return new Promise((res0, rej) => { let w, res = res0;
    try { w = new Worker(new URL('nest/nestworker.js', location.href).href); } catch (e) { return rej(e); }
    const stop = () => { try { w.terminate(); } catch (e) { /* */ } };
    w.onmessage = e => { const m = e.data; if (m.type === 'progress') onProg?.(m); if (m.type === 'done') { stop(); res(m.groups); } };
    w.onerror = e => { stop(); rej(new Error(e.message || 'nest worker')); };
    tsRun.stop = () => { stop(); rej(new Error('stopped')); };
    const hard = setTimeout(() => { stop(); rej(new Error('timeout')); }, ((opt.time_s || 45) + 40) * 1000); const r0 = res; res = v => { clearTimeout(hard); r0(v); };
    w.postMessage({ cmd: 'run', groups, ...opt }); });
}
// parts of the rectangle result → worker input (one entry per piece, outline in the part's own frame)
function tsInput(pres, stock, rems) {
  const parts = {}, shapes = new Map(); let uid = 0, src = 0; const byUid = {};
  for (const g of pres) for (const p of g.sheets.flatMap(s => s.parts.map(x => x.p)).concat(g.bad || [])) {
    const outer = (p.loops && p.loops.length ? p.loops.reduce((a, l) => (!a || polyArea(l) > polyArea(a) ? l : a), null) : null) || [[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]];
    const holes = (p.loops || []).filter(l => l !== outer && l.length >= 3);
    const k = `${p.mark}|${p.w}|${p.h}`; if (!shapes.has(k)) shapes.set(k, src++);
    const u = uid++; byUid[u] = p; (parts[g.t] = parts[g.t] || []).push({ uid: u, src: shapes.get(k), mark: p.mark, poly: outer.map(([x, y]) => [x, y]), holes }); }
  const groups = Object.entries(parts).map(([t, ps]) => ({ t: Number(t), parts: ps, rems: (rems || []).filter(r => Number(r.thk) === Number(t)).map(r => ({ code: r.code, w: Math.min(r.width_mm, r.length_mm), l: Math.max(r.width_mm, r.length_mm) })),
    stock: stock.filter(s => !s.t || Number(s.t) === Number(t)).map(s => ({ w: s.w, l: s.l })) }));
  return { groups, byUid };
}
// worker output → the ERP layout (bounding box at x, y; the outline turned and moved into it)
function tsOutput(out, byUid, gap, margin) {
  const d = margin - gap / 2;
  return out.map(G => ({ t: G.t, bad: (G.bad || []).map(u => byUid[u]),
    sheets: G.sheets.map(S0 => { let area = 0; const parts = S0.parts.map(({ uid, x, y, r }) => { const p = byUid[uid], a = r * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
        const L0 = p.loops && p.loops.length ? p.loops : [[[0, 0], [p.w, 0], [p.w, p.h], [0, p.h], [0, 0]]];
        const L1 = L0.map(l => l.map(([px, py]) => [px * c - py * s + x + d, px * s + py * c + y + d])), all = L1.flat();
        const bx = Math.min(...all.map(q => q[0])), by = Math.min(...all.map(q => q[1])), ex = Math.max(...all.map(q => q[0])), ey = Math.max(...all.map(q => q[1]));
        area += p.area || p.w * p.h;
        return { p: { ...p, w: Math.round((ex - bx) * 10) / 10, h: Math.round((ey - by) * 10) / 10, loops: L1.map(l => l.map(([px, py]) => [Math.round((px - bx) * 10) / 10, Math.round((py - by) * 10) / 10])), turn: r }, x: Math.round(bx * 10) / 10, y: Math.round(by * 10) / 10, r: false }; });
      return { size: { t: G.t, w: S0.w, l: S0.l, ...(S0.rem ? { rem: S0.rem } : {}) }, parts, use: area / (S0.w * S0.l) }; }) })).sort((a, b) => a.t - b.t);
}
{ const base = nestFromFiles; nestFromFiles = async function (...a) {
    const res = await base(...a); if (!NZ_TS.on || typeof Worker === 'undefined' || !res.pres?.length || !res.pres.some(g => g.sheets.some(s => s.parts.some(x => x.p.loops)))) return res;
    const stock = NZ.plates.stock.map(s => ({ t: s.t === '' ? null : Number(s.t), w: Number(s.w), l: Number(s.l) })).filter(s => s.w > 0 && s.l > 0).map(s => s.w > s.l ? { ...s, w: s.l, l: s.w } : s);
    const rems = (NZ._prem || []).map(x => ({ ...x, code: x.src === 'stk' ? x.code + '#' + (x.n || 0) : x.code }));
    const { groups, byUid } = tsInput(res.pres, stock, rems);
    const box = document.createElement('div'); box.className = 'ts-prog'; box.innerHTML = `🧩 ${L('نستنج بالشكل الحقيقي للقطع…', 'True-shape nesting…')} <b class="num" id="ts-p">0%</b> <button class="btn ghost sm" id="ts-stop">${L('وقّف وخد النستنج العادي', 'Stop — keep the normal nesting')}</button>`; document.body.appendChild(box);
    $('#ts-stop', box).onclick = () => tsRun.stop?.();
    try { const out = await tsRun(groups, { gap: nz(NZ.plates.gap), margin: nz(NZ.plates.margin), rotations: 4, time_s: NZ_TS.time }, m => { const e = $('#ts-p', box); if (e) e.textContent = Math.round(m.p * 100) + '%'; });
      const ts = tsOutput(out, byUid, nz(NZ.plates.gap), nz(NZ.plates.margin));
      const kg = rs => plateSummary(rs).reduce((s, r) => s + r.kg, 0), a = kg(res.pres), b = kg(ts), badA = res.pres.reduce((s, g) => s + (g.bad || []).length, 0), badB = ts.reduce((s, g) => s + g.bad.length, 0);
      res.ts = { rect: a, shape: b, used: badB <= badA && b < a - 1e-6 };
      if (res.ts.used) res.pres = ts;
    } catch (e) { if (e.message !== 'stopped') console.warn('true-shape', e); res.ts = { err: e.message }; } finally { box.remove(); }
    return res; }; }
{ const base = nestZipShow; nestZipShow = function (pno, R, res) { base(pno, R, res);
    const t = res.ts; if (!t || t.err) return;
    R.insertAdjacentHTML('afterbegin', `<div class="msg ${t.used ? 'in' : ''}">🧩 ${L('بالشكل الحقيقي', 'True shape')}: <b class="num">${fmt(t.shape / 1000, 2)} t</b> — ${L('بالمستطيلات', 'as rectangles')}: <b class="num">${fmt(t.rect / 1000, 2)} t</b>
      ${t.used ? `— ${L('اتاخد الشكل الحقيقي، وفّر', 'true shape used, saved')} <b class="num">${fmt((t.rect - t.shape) / 1000, 2)} t</b> (${fmt((t.rect - t.shape) / t.rect * 100, 1)}%)` : `— ${L('المستطيلات طلعت أحسن أو زي بعض، فاتسابت', 'rectangles were as good or better — kept')}`}</div>`); }; }
{ const st = document.createElement('style'); st.textContent = `.ts-prog{position:fixed;bottom:18px;inset-inline-start:18px;z-index:9999;background:#fff;border:1px solid #c9ced6;border-radius:10px;padding:10px 14px;box-shadow:0 6px 20px rgba(0,0,0,.15)}`; document.head.appendChild(st); }

{ const base = nestZipUI; nestZipUI = async function (el) { await base(el);
    const u = $('#nz-use', el); if (!u || $('#nz-ts', el)) return;
    u.insertAdjacentHTML('beforeend', `<div style="margin-top:6px"><label class="chk"><input type="checkbox" id="nz-ts" ${NZ_TS.on ? 'checked' : ''}> 🧩 ${L('جرّب الشكل الحقيقي للقطع', 'Try true-shape nesting')}</label>
      <span class="muted">${L('للقطع المعقدة بس (جاسيت، فتحات، مقوّس) — بياخد لحد دقيقة زيادة، وبياخد الأوفر من الطريقتين', 'complex parts only (gussets, holes, curves) — up to a minute more; the cheaper result is kept')}</span></div>`);
    $('#nz-ts', el).onchange = e => { NZ_TS.on = e.target.checked; }; }; }
