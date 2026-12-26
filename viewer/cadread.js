// RAFCO ERP — reads a drawing (DWG / DXF) for RAFCO AI inside viewer/cad.html: every text, level and dimension with its place, block counts, and clear pictures
// of each view. The numbers come from the drawing's own data, so the reading never depends on how small they look in a picture.
(function () {
  const T_SKIP = new Set(['XLINE', 'RAY', 'VIEWPORT', 'WIPEOUT', 'ATTDEF']);
  const UNITS = { 1: 'inches', 2: 'feet', 4: 'mm', 5: 'cm', 6: 'm' };
  const r = v => Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 1000) / 1000;
  const hx = h => String.fromCodePoint(parseInt(h, 16) || 32);
  // what a person sees: no font / colour codes
  const plain = s => String(s ?? '').replace(/\\U\+([0-9A-Fa-f]{4})/g, (m, h) => hx(h)).replace(/%%c/gi, 'Ø').replace(/%%d/gi, '°').replace(/%%p/gi, '±').replace(/%%[uo]/gi, '')
    .replace(/\\\\/g, '\u0001').replace(/\\P|\\N|\\X/g, ' / ').replace(/\\~/g, ' ').replace(/\\S([^;]*);/g, (m, a) => a.replace(/[#^]/g, '/')).replace(/\\[ACcFfHhQTWp][^;\\{}]*;/g, '').replace(/\\[LlOoKk]/g, '').replace(/[{}]/g, '').replace(/\u0001/g, '\\').replace(/\s+/g, ' ').trim();
  // the angle comes in radians from the library
  function measured(e, lfac) {
    const a = e.subDefinitionPoint1, b = e.subDefinitionPoint2; if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    if (e.subclassMarker === 'AcDbAlignedDimension') return Math.hypot(dx, dy) * lfac;
    if (e.subclassMarker === 'AcDbRotatedDimension') return Math.abs(dx * Math.cos(e.rotationAngle || 0) + dy * Math.sin(e.rotationAngle || 0)) * lfac;
    return null;
  }
  const mul = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  function insertM(m, e, base) {
    const c = Math.cos(e.rotation || 0), s = Math.sin(e.rotation || 0), sx = e.xScale ?? 1, sy = e.yScale ?? 1, p = e.insertionPoint || { x: 0, y: 0 }, b = base || { x: 0, y: 0 };
    const l = [c * sx, s * sx, -s * sy, c * sy, 0, 0]; l[4] = p.x - (l[0] * b.x + l[2] * b.y); l[5] = p.y - (l[1] * b.x + l[3] * b.y);
    const o = mul(m, l[4], l[5]); return [m[0] * l[0] + m[2] * l[1], m[1] * l[0] + m[3] * l[1], m[0] * l[2] + m[2] * l[3], m[1] * l[2] + m[3] * l[3], o[0], o[1]];
  }
  function collect(db) {
    const recs = db.tables?.BLOCK_RECORD?.entries || [], byName = new Map(recs.map(b => [b.name, b])), byH = new Map(recs.map(b => [String(b.handle), b]));
    const styles = new Map((db.tables?.DIMSTYLE?.entries || []).map(s => [s.name, s])), hidden = new Set((db.tables?.LAYER?.entries || []).filter(l => l.off || l.frozen).map(l => l.name));
    const texts = [], attrs = [], dims = [], blocks = {}, seen = new Set(); let budget = 60000;
    const put = (m, x, y, h, t, top) => { t = plain(t); if (!t) return; const [X, Y] = mul(m, x, y), H = (h || 0) * Math.hypot(m[2], m[3]), k = `${t}|${r(X)}|${r(Y)}`; if (seen.has(k)) return; seen.add(k); texts.push({ x: X, y: Y, h: H, t, top }); };
    const blockText = b => (b?.entities || []).filter(x => x.type === 'TEXT' || x.type === 'MTEXT').map(x => plain(x.text)).filter(Boolean).join(' ');
    const walk = (list, m, depth, top) => { for (const e of list || []) {
      if (budget-- <= 0) return; if (e.isVisible === false || hidden.has(e.layer)) continue; const T = top ?? String(e.handle);
      if (e.type === 'TEXT') { const p = (e.halign || e.valign) && (e.endPoint?.x || e.endPoint?.y) ? e.endPoint : e.startPoint; if (p) put(m, p.x, p.y, e.textHeight, e.text, T); }
      else if (e.type === 'MTEXT') put(m, e.insertionPoint.x, e.insertionPoint.y, e.textHeight, e.text, T);
      else if (e.type === 'MULTILEADER') { const t = e.textContent?.text ?? e.textContent ?? e.text, p = e.textAnchor || e.contentBasePosition; if (typeof t === 'string' && p) put(m, p.x, p.y, e.textHeight, t, T); }
      else if (e.type === 'TOLERANCE') { if (e.text && e.insertionPoint) put(m, e.insertionPoint.x, e.insertionPoint.y, 0, e.text, T); }
      else if (e.type === 'DIMENSION') { const st = styles.get(e.styleName), own = plain(e.text), shown = blockText(byName.get(e.name)), v = measured(e, st?.DIMLFAC > 0 ? st.DIMLFAC : 1), p = e.textPoint || e.definitionPoint;
        const show = shown || (own && own !== '<>' ? own : v != null ? String(r(v)) : ''); if (!show || !p) continue; const c = mul(m, p.x, p.y), a = e.subDefinitionPoint1 && mul(m, e.subDefinitionPoint1.x, e.subDefinitionPoint1.y), b = e.subDefinitionPoint2 && mul(m, e.subDefinitionPoint2.x, e.subDefinitionPoint2.y);
        // a number typed by hand over the real length: both go to the reader
        const n = own && !own.includes('<>') ? Number((show.replace(/[,\s]/g, '').match(/\d+(\.\d+)?/) || [])[0]) : NaN, off = v && Number.isFinite(n) && n > 0 && Math.min(...[1, 10, 100, 1000, .1, .01, .001].map(k => Math.abs(n * k - v) / v)) > .01;
        dims.push({ x: c[0], y: c[1], t: show, a, b, off: off ? r(v) : null, h: (st?.DIMTXT || 0) * (st?.DIMSCALE || 1), top: T }); }
      else if (e.type === 'ACAD_TABLE') { const b = byH.get(String(e.blockRecordHandle)); if (b && depth < 4) walk(b.entities, insertM(m, { insertionPoint: e.startPoint }, null), depth + 1, T); }
      else if (e.type === 'INSERT') { const b = byName.get(e.name); if (!depth && e.name && !/^\*/.test(e.name)) blocks[e.name] = (blocks[e.name] || 0) + 1;
        (e.attribs || []).forEach(a => { const q = a.text || {}; if (q.text) { const mid = (q.halign || q.valign) && (q.endPoint?.x || q.endPoint?.y), p = mid ? q.endPoint : q.startPoint; if (p) { put(m, p.x, p.y, q.textHeight, q.text, T); if (!depth) attrs.push({ x: p.x, y: p.y, h: q.textHeight, t: plain(q.text), mid: mid && [1, 4].includes(q.halign) }); } } });
        if (b && depth < 4) walk(b.entities, insertM(m, e, b.basePoint), depth + 1, T); }
    } };
    const space = {}; for (const b of recs) if (/^\*(Model|Paper)_Space/i.test(b.name)) space[String(b.handle)] = /model/i.test(b.name) ? 'model' : 'paper';
    const model = [], paper = []; for (const e of db.entities || []) (space[String(e.ownerBlockRecordSoftId)] === 'paper' ? paper : model).push(e);
    walk(model, [1, 0, 0, 1, 0, 0], 0); const nT = texts.length, nD = dims.length;
    walk(paper, [1, 0, 0, 1, 0, 0], 0); recs.filter(b => /^\*Paper_Space/i.test(b.name)).forEach(b => walk((b.entities || []).filter(e => !paper.includes(e)), [1, 0, 0, 1, 0, 0], 0));
    return { texts: texts.slice(0, nT), dims: dims.slice(0, nD), ptexts: texts.slice(nT), pdims: dims.slice(nD), blocks, model, paper, hidden, attrs };
  }
  // the views of the sheet: split at the wide empty strips, again and again
  function split(boxes, lim) {
    const out = []; const ext = bs => bs.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const cut = (bs, d) => { const e = ext(bs), big = Math.max(e[2] - e[0], e[3] - e[1]); let best = null;
      for (const ax of [0, 1]) { const s = bs.slice().sort((p, q) => p[ax] - q[ax]); let end = s[0][ax + 2]; for (const b of s) { if (b[ax] - end > (best?.g || big * .07)) best = { g: b[ax] - end, ax, at: (b[ax] + end) / 2 }; end = Math.max(end, b[ax + 2]); } }
      if (!best || d > 9) return out.push({ box: e, n: bs.length }); cut(bs.filter(b => b[best.ax] < best.at), d + 1); cut(bs.filter(b => b[best.ax] >= best.at), d + 1); };
    if (boxes.length) cut(boxes, 0); return out.sort((a, b) => b.n - a.n).slice(0, lim);
  }
  // every door, window and column symbol with its size and place: a picture of a whole site is too small to count them
  const SYM = /door|window|glazed|shutter|roller|louv|column|باب|شباك|نافذة/i, NOT = /mullion|tree|frame|barrier|schranke|schedule|tag/i;
  function symbols(model, box) {
    const groups = new Map(), seen = new Set();
    for (const e of model) { if (e.type !== 'INSERT' || !e.name) continue; const b = box.get(String(e.handle)); if (!b) continue;
      const name = e.name.replace(/[-_ ](\d{5,}|V\d+)([-_ ].*)?$/i, ''); if (!SYM.test(`${name} ${e.layer || ''}`) || NOT.test(name)) continue;
      const w = b[2] - b[0], h = b[3] - b[1], x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2, flat = w >= h, size = `${r(Math.round(Math.max(w, h) * 100) / 100)} x ${r(Math.round(Math.min(w, h) * 100) / 100)}`;
      const k = `${name}|${size}|${r(Math.round(x * 2) / 2)}|${r(Math.round(y * 2) / 2)}`; if (seen.has(k)) continue; seen.add(k);
      const g = `${name}, ${size}, ${flat ? 'along x' : 'along y'}`; if (!groups.has(g)) groups.set(g, { flat, rows: new Map(), n: 0 });
      const G = groups.get(g), at = r(Math.round((flat ? y : x) * 10) / 10); if (!G.rows.has(at)) G.rows.set(at, []); G.rows.get(at).push(r(Math.round((flat ? x : y) * 100) / 100)); G.n++; }
    return [...groups].sort((a, b) => b[1].n - a[1].n).map(([g, G]) => `${g} (${G.n}): ` + [...G.rows].sort((a, b) => b[0] - a[0]).map(([at, l]) => `${G.flat ? 'y' : 'x'}=${at}: ${G.flat ? 'x' : 'y'} ${l.sort((a, b) => a - b).join(', ')}`).join('; '));
  }
  // white / pale lines (made for a black screen) → dark on white paper; filled areas → light, so the text over them stays readable
  function ink(svg) {
    const dark = c => { const m = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(c || ''); if (!m) return c; let v = m.slice(1).map(Number); const l = (.3 * v[0] + .59 * v[1] + .11 * v[2]) / 255; if (l > .9) return 'rgb(0,0,0)'; if (l > .45) v = v.map(x => Math.round(x * .45 / l)); return `rgb(${v.join(',')})`; };
    svg.querySelectorAll('[stroke],[fill]').forEach(n => { for (const k of ['stroke', 'fill']) { const c = n.getAttribute(k); if (c && c !== 'none') n.setAttribute(k, dark(c)); }
      if ((n.getAttribute('fill') || 'none') !== 'none' && !/^text$/i.test(n.tagName) && !n.querySelector('text') && n.querySelector('path,polygon')) n.setAttribute('fill-opacity', '.25'); });
  }
  async function shot(svg, box, W, H) {
    const c = svg.cloneNode(true); c.setAttribute('viewBox', `${box[0]} ${box[1]} ${box[2] - box[0]} ${box[3] - box[1]}`); c.setAttribute('width', W); c.setAttribute('height', H); c.removeAttribute('style'); c.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const st = document.createElementNS('http://www.w3.org/2000/svg', 'style'); st.textContent = 'line,path,circle,ellipse,polyline,polygon,rect{vector-effect:non-scaling-stroke;stroke-width:1.3px}text{font-family:Arial,sans-serif;stroke:none}'; c.insertBefore(st, c.firstChild);
    const u = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(c)], { type: 'image/svg+xml' }));
    try { const im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error('picture')); im.src = u; }); const k = document.createElement('canvas'); k.width = W; k.height = H; const g = k.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(im, 0, 0, W, H);
      const b = await new Promise(ok => k.toBlob(ok, 'image/png')); return new Uint8Array(await b.arrayBuffer()); } finally { URL.revokeObjectURL(u); }
  }
  const size = (w, h, edge, mp) => { const k = Math.min(edge / Math.max(w, h), Math.sqrt(mp / (w * h))); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };

  window.RCadRead = async function (v, o = {}) {
    const edge = o.edge || 2400, mp = o.mp || 3.6e6, maxPics = o.pics || 8, maxCh = o.chars || 60000;
    const db = v.db(), svg = v.svg(), D = collect(db), un = UNITS[db.header?.INSUNITS] || '';
    const top = [...svg.children].find(x => x.tagName === 'g' && x.getAttribute('transform') === 'matrix(1,0,0,-1,0,0)') || null, root = top && ([...top.children].find(g => /^\*Model_Space$/i.test(g.id)) || top);
    if (top && root !== top) [...top.children].forEach(g => { if (g !== root) g.style.display = 'none'; });
    const skip = new Set([...D.model, ...D.paper].filter(e => T_SKIP.has(e.type) || e.isVisible === false || D.hidden.has(e.layer)).map(e => String(e.handle))), paper = new Set(D.paper.map(e => String(e.handle)));
    const boxes = [], at = new Map(); if (root) for (const g of [...root.children]) { if (skip.has(g.id) || paper.has(g.id)) { g.style.display = 'none'; continue; }
      let b; try { b = g.getBBox(); } catch (e) { continue; } if (!b || !Number.isFinite(b.x + b.y + b.width + b.height) || (!b.width && !b.height)) continue; const q = [b.x, b.y, b.x + b.width, b.y + b.height]; boxes.push(q); at.set(g.id, q); }
    const views = split(boxes, 40), all = D.texts.concat(D.dims), inBox = (q, b) => q.x >= b[0] - 1e-6 && q.x <= b[2] + 1e-6 && q.y >= b[1] - 1e-6 && q.y <= b[3] + 1e-6;
    // a view with writing is worth more than a view of lines only
    views.forEach(w => { const p = Math.max(w.box[2] - w.box[0], w.box[3] - w.box[1]) * .02; w.box = [w.box[0] - p, w.box[1] - p, w.box[2] + p, w.box[3] + p]; w.q = all.filter(q => inBox(q, w.box)); }); views.sort((a, b) => (b.q.length * 5 + b.n) - (a.q.length * 5 + a.n));
    const out = [], L = []; let left = maxCh; const add = s => { if (left <= 0) return false; left -= s.length + 1; L.push(left > 0 ? s : s.slice(0, Math.max(0, s.length + left))); return left > 0; };
    add(`DRAWING UNITS: ${un ? un + ' (as set in the file; check it against the written dimensions)' : 'not set in the file; judge from the written dimensions'}. x runs right, y runs up. Coordinates are drawing units.`);
    const bl = Object.entries(D.blocks).sort((a, b) => b[1] - a[1]).slice(0, 40); if (bl.length) add('BLOCKS (symbols) placed: ' + bl.map(([n, c]) => `${n} ×${c}`).join(', '));
    const lines = q => q.slice().sort((a, b) => b.y - a.y || a.x - b.x).map(t => t.a !== undefined || t.off !== undefined ? `DIM "${t.t}" at (${r(t.x)}, ${r(t.y)})${t.a && t.b ? ` between (${r(t.a[0])}, ${r(t.a[1])}) and (${r(t.b[0])}, ${r(t.b[1])})` : ''}${t.off ? ` [typed by hand; the drawn length is ${t.off}]` : ''}` : `TEXT "${t.t}" at (${r(t.x)}, ${r(t.y)})`);
    const sym = symbols(D.model, at); if (sym.length) { let room = 14000; add('DOOR, WINDOW AND COLUMN SYMBOLS (size = the symbol with its swing; centres in drawing units):'); for (const s of sym) { if (room <= 0) break; add(s.slice(0, room)); room -= s.length; } }
    const done = new Set(); let full = true, vn = 0; const pics = [];
    if (root && !o.textOnly) { ink(svg);
      // grid names and other block values: the converter leaves them out of the picture
      for (const a of D.attrs.slice(0, 3000)) { const t = document.createElementNS('http://www.w3.org/2000/svg', 'text'); t.setAttribute('transform', `translate(${a.x},${a.y}) scale(1,-1)`); t.setAttribute('font-size', a.h || 1); t.setAttribute('fill', '#000'); if (a.mid) { t.setAttribute('text-anchor', 'middle'); t.setAttribute('y', (a.h || 1) * .35); } t.textContent = a.t; root.appendChild(t); } }
    for (const w of views) { const q = w.q.filter(t => !done.has(t)); q.forEach(t => done.add(t)); if (!q.length && w.n < 4) continue; vn++;
      add(`\nVIEW ${vn}: x ${r(w.box[0])} to ${r(w.box[2])}, y ${r(w.box[1])} to ${r(w.box[3])}, ${w.n} objects`); for (const s of lines(q)) if (!add(s)) { full = false; break; }
      const bw = w.box[2] - w.box[0], bh = w.box[3] - w.box[1]; if (!(bw > 0 && bh > 0)) continue; const [W, H] = size(bw, bh, edge, mp), hs = w.q.map(t => t.h).filter(h => h > 0).sort((a, b) => a - b), px = hs.length ? hs[Math.floor(hs.length / 4)] * W / bw : 99;
      pics.push({ n: vn, box: w.box, W, H, small: px < 9 }); }
    const rest = all.filter(t => !done.has(t)); if (rest.length) { add('\nOUTSIDE THE VIEWS:'); for (const s of lines(rest)) if (!add(s)) { full = false; break; } }
    if (D.ptexts.length || D.pdims.length) { add('\nSHEET LAYOUTS (title block, notes; paper units):'); for (const s of lines(D.ptexts.concat(D.pdims))) if (!add(s)) { full = false; break; } }
    let skippedPics = 0; if (root && !o.textOnly) { const plan = []; pics.forEach(p => plan.push([`view ${p.n}`, p.box, p.W, p.H]));
      // small writing: the view again in four larger quarters
      pics.filter(p => p.small).slice(0, 2).forEach(p => { const [a, b, c, d] = p.box, mx = (a + c) / 2, my = (b + d) / 2, ox = (c - a) * .03, oy = (d - b) * .03; [['top left', [a, my - oy, mx + ox, d]], ['top right', [mx - ox, my - oy, c, d]], ['bottom left', [a, b, mx + ox, my + oy]], ['bottom right', [mx - ox, b, c, my + oy]]].forEach(([n, x]) => plan.push([`view ${p.n}, ${n} quarter enlarged`, x, ...size(x[2] - x[0], x[3] - x[1], edge, mp)])); });
      for (const [n, b, W, H] of plan) { if (out.length >= maxPics) { skippedPics++; continue; } if (o.onProgress) o.onProgress(`${out.length + 1} / ${Math.min(plan.length, maxPics)}`); try { out.push({ name: n, bytes: await shot(svg, [b[0], -b[3], b[2], -b[1]], W, H) }); } catch (e) { skippedPics++; } } }
    return { text: L.join('\n'), pics: out, views: vn, texts: D.texts.length + D.ptexts.length, dims: D.dims.length + D.pdims.length, full, skippedPics };
  };
})();
