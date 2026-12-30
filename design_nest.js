/* RAFCO ERP — nesting straight from the design (Amro, 30 Dec 2026: "add it from Design, for everything: connections, stiffeners, all of it").
   The parts come from RAFCO-Frame's drawing data file of the design (design_data). They are written as one DXF per plate and a part list,
   and handed to the nesting of Engineering as if they had been uploaded, so remnants, stock, splicing rules, PDF and purchase request work as there.
   Each part says where its size comes from: 'model' (in the file), 'calc' (worked out from sizes in the file), 'guess' (a count or cut that the file
   does not give). A part with no size in the file is never invented: the engineer types it, or it is listed as not included.
   Preliminary: for quantity and early buying, not for cutting. No SQL. Loaded after design_show.js. */
'use strict';
const DN_STD = [   // small parts that RAFCO-Frame gives no size for. qty = which count of the building it is filled with
  ['cap', 'بليت راس العمود (Cap plate)', 'Column cap plate', 'knees'], ['back', 'بليت خلف فلانشة العمود', 'Backing plate behind the column flange', 'backs'],
  ['washer', 'وردة الأنكر (Washer plate)', 'Anchor washer plate', 'anchors'], ['pcleat', 'كليت المدادة', 'Purlin cleat', 'pcleats'], ['gcleat', 'كليت الجيرت', 'Girt cleat', 'gcleats'],
  ['gusset', 'جاسيت التربيط (الرود)', 'Bracing rod gusset', 'rodEnds'], ['clip', 'كليت الـ Flange brace', 'Flange brace clip', 'braces'], ['ewhead', 'بليت راس عمود الحائط النهائي', 'End wall column head plate', 'ewcs'],
  ['other1', 'قطعة تانية 1', 'Other part 1', ''], ['other2', 'قطعة تانية 2', 'Other part 2', ''], ['other3', 'قطعة تانية 3', 'Other part 3', '']];
const dnN = v => (Number.isFinite(Number(v)) ? Number(v) : 0), dnR = v => Math.round(v * 10) / 10;
const dnBarKgm = p => { let m = p.match(/^ROD(\d+(?:\.\d+)?)$/); if (m) return Math.PI * m[1] * m[1] / 4 * 7.85e-3; m = p.match(/^L(\d+)X(\d+)(?:X(\d+))?$/);
  if (m) { const a = +m[1], b = m[3] ? +m[2] : +m[1], t = m[3] ? +m[3] : +m[2]; return (a + b - t) * t * 7.85e-3; }
  m = p.match(/^SHS(\d+)X(\d+)X(\d+(?:\.\d+)?)$/); if (m) return 2 * (+m[1] + +m[2] - 2 * m[3]) * m[3] * 7.85e-3; return 0; };

/** every part of the design: { plates, bars, out (not in the nesting, and why), counts (for the small parts) }. data = the drawing data files; mult = identical buildings */
function dnParts(data, mult = 1) {
  const P = new Map(), B = new Map(), out = [], C = { knees: 0, backs: 0, backT: 0, anchors: 0, pcleats: 0, gcleats: 0, rodEnds: 0, braces: 0, ewcs: 0 };
  const skip = (what, why, kg) => { if (!out.some(o => o.what === what && o.why === why)) out.push({ what, why, kg: kg ? kg * mult : 0 }); };
  for (const d of data || []) {
    const G = d.materials || {}, built = G.built_up || 'A572 Gr.50', plateG = G.plates || built, hot = G.hot_rolled || 'A36', rodG = G.rods || hot;
    const plate = (what, group, t, w, len, qty, from, pts, grade = plateG) => {
      t = dnN(t); w = dnR(dnN(w)); len = dnR(dnN(len)); qty = Math.round(dnN(qty) * mult);
      if (!(t > 0 && w > 0 && len > 0)) return skip(what, 'size'); if (!(qty > 0)) return;
      const key = [group, t, grade, from, len, pts ? JSON.stringify(pts) : w].join('|'), x = P.get(key);
      if (x) { x.qty += qty; x.what.add(what); } else P.set(key, { group, t, w, len, qty, from, pts: pts || null, grade, what: new Set([what]) });
    };
    const bar = (what, profile, len, qty, from, grade) => {
      len = Math.round(dnN(len)); qty = Math.round(dnN(qty) * mult); if (!(len > 0 && qty > 0)) return;
      const key = [profile, len, grade, from].join('|'), x = B.get(key);
      if (x) { x.qty += qty; x.what.add(what); } else B.set(key, { profile, len, qty, from, grade, what: new Set([what]) });
    };
    /* a web that narrows or widens is a trapezoid; two copies turned 180° share a strip */
    const web = (what, t, h0, h1, len, qty, from) => {
      const a = dnR(Math.max(h0, h1)), b = dnR(Math.min(h0, h1)); len = dnR(len); if (!(a > 0 && b > 0)) return skip(what, 'size');
      plate(what, 'WEB', t, a, len, qty, from, a - b > 0.5 ? [[0, 0], [a, 0], [b, len], [0, len]] : null, built);
    };
    const builtUp = (what, s, len, n, d0, d1, tw, from, cut = 0) => {
      const o = s.outer_flange || {}, i = s.inner_flange || {};
      plate(what, 'FL', o.t, o.b, len, n, from, null, built); plate(what, 'FL', i.t, i.b, len, n, from, null, built);
      const h0 = d0 - dnN(o.t) - dnN(i.t), h1 = d1 - dnN(o.t) - dnN(i.t), L1 = len - cut;
      if (L1 > 1) web(what, tw, h0, h0 + (h1 - h0) * L1 / len, L1, n, cut ? 'calc' : from);
    };
    const frames = d.frames || [], F = new Map(frames.map(f => [f.id, f])), grids = f => (f?.grids || []).length, allFrames = frames.reduce((a, f) => a + grids(f), 0);
    const bases = new Map((d.bases || []).map(b => [b.id, b]));
    const baseOf = (id, what, n) => { const b = bases.get(id); if (!b?.plate) return skip(`${what}: base`, 'size'); plate(`${b.id} base`, 'BP', b.plate.t, b.plate.b, b.plate.n, n, 'model', null, b.plate.grade || plateG); C.anchors += dnN(b.anchors?.n) * n * mult; };
    // the knee panel replaces the top of the column web with a thicker plate of the height of the rafter
    const panel = new Map();   // frame|column → height
    for (const c of d.connections || []) if (c.type === 'knee' && dnN(c.web_panel_t) > dnN(c.drawn_for?.column?.tw)) for (const l of c.locations || []) {
      const r = (F.get(l.frame)?.rafters || []).find(x => x.id === l.member); if (r && dnN(c.drawn_for?.beam?.d)) panel.set(`${l.frame}|${r.column}`, dnN(c.drawn_for.beam.d)); }
    for (const f of frames) {
      const n = grids(f); if (!n) continue;
      for (const [kind, list] of [['col', f.columns || []], ['raf', f.rafters || []]]) for (const m of list) {
        const segs = m.segments || []; let cut = kind === 'col' ? panel.get(`${f.id}|${m.id}`) || 0 : 0;
        for (let k = segs.length - 1; k >= 0; k--) {        // from the top, so that the panel is taken off the upper pieces
          const s = segs[k], len = dnN(s.to_mm) - dnN(s.from_mm), what = `${f.id} ${m.id}`;
          if (!(s.outer_flange && s.inner_flange && dnN(s.web_t) && len > 0)) { skip(`${what}: ${s.section || s.profile || 'hot rolled / other'}`, 'section'); continue; }
          const here = Math.min(cut, len); cut -= here;
          builtUp(what, s, len, n, dnN(s.depth_start), dnN(s.depth_end), s.web_t, 'model', here);
        }
        if (kind === 'col') baseOf(m.base, `${f.id} ${m.id}`, n);
      }
      for (const e of f.end_wall_columns || []) {
        const sc = e.section || {}, w = sc.web || [], what = `${e.id}`, prof = d.geometry?.roof_profile || [], x = dnN(e.x);
        let h = 0; for (let k = 1; k < prof.length; k++) if (x >= prof[k - 1][0] - 1 && x <= prof[k][0] + 1) { h = prof[k - 1][1] + (prof[k][1] - prof[k - 1][1]) * (x - prof[k - 1][0]) / (prof[k][0] - prof[k - 1][0] || 1); break; }
        C.ewcs += n * mult;
        if (sc.outer_flange && w.length >= 2 && h > 0) builtUp(what, sc, h, n, dnN(w[0]), dnN(w.length > 2 ? w[1] : w[0]), w[w.length - 1], 'calc'); else skip(what, 'size');
        baseOf(e.base, what, n);
      }
    }
    for (const c of d.connections || []) {
      const what = `${c.id} ${c.type || ''}`.trim(), ep = c.end_plate, per = c.type === 'splice' ? 2 : 1;
      const n = (c.locations || []).reduce((a, l) => a + grids(F.get(l.frame)), 0);
      if (!ep || !n) { skip(`${c.id} - ${c.title || c.type || ''}`, 'connection'); continue; }
      plate(what, 'EP', ep.t, ep.b, ep.h, n * per, 'model', null, ep.grade || plateG);
      const r = c.rib; if (r && dnN(r.h) && dnN(r.l) && dnN(r.t)) plate(what, 'RIB', r.t, r.h, r.l, n * per * (r.side === 'both' ? 2 : 1), 'model', [[0, 0], [dnN(r.h), 0], [0, dnN(r.l)]]);
      if (c.type !== 'knee') continue;
      C.knees += n * mult;
      const col = c.drawn_for?.column, beam = c.drawn_for?.beam;
      if (col && beam && dnN(c.web_panel_t) > dnN(col.tw)) plate(what, 'KW', c.web_panel_t, col.d - 2 * col.tf, beam.d, n, 'calc');
      if (col && dnN(c.column_stiffener_t)) plate(what, 'ST', c.column_stiffener_t, (col.bf - col.tw) / 2, col.d - 2 * col.tf, n * 2, 'guess');
      if (dnN(c.backing_plate_t)) { C.backs += n * mult; C.backT = Math.max(C.backT, dnN(c.backing_plate_t)); }
    }
    const sec = d.secondary || {};
    C.pcleats += dnN(sec.purlins?.lines) * allFrames * mult; C.gcleats += dnN(sec.girts?.lines_per_side) * 2 * allFrames * mult;
    // what is only in the weights table: mezzanine and other built-up members, rods, angles, hot rolled
    for (const it of d.weights?.items || []) {
      const name = String(it.item || ''), s = String(it.section || '').toUpperCase().replace(/\s+/g, ''), q = String(it.qty || ''), kg = dnN(it.kg);
      if (/built-uptapered/i.test(s) || /^end wall columns/i.test(name) || /^knee web plates/i.test(name)) continue;
      const each = q.match(/(\d+)\s*nos\s*x\s*([\d.]+)\s*m/i), total = !each && q.match(/^([\d.]+)\s*m\b/i), nos = !each && q.match(/^(\d+)\s*nos/i);
      const cuts = (len, max) => { const k = Math.max(1, Math.ceil(len / max)); return [k, len / k]; };
      const bu = s.match(/^BU(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)$/);
      if (bu && (each || total)) {
        const [, b, tf, dw, tw] = bu.map(Number), [k, len] = each ? [+each[1], each[2] * 1000] : cuts(total[1] * 1000, 5900);
        builtUp(name, { outer_flange: { b, t: tf }, inner_flange: { b, t: tf } }, len, k, dw, dw, tw, each ? 'calc' : 'guess'); continue;
      }
      const prof = s.replace(/^ROD(\d+)MM$/, 'ROD$1'), kgm = dnBarKgm(prof);
      if (kgm) {
        if (/^ROD/.test(prof) && nos && kg) { C.rodEnds += 2 * +nos[1] * mult; bar(name, prof, kg / (+nos[1] * kgm) * 1000, +nos[1], 'calc', rodG); continue; }
        const mm = each ? +each[1] * each[2] * 1000 : total ? total[1] * 1000 : kg / kgm * 1000;
        if (mm > 0) {
          const piece = /^flange brace/i.test(name) ? 1000 : /^sag rod/i.test(name) ? dnN(sec.purlins?.spacing) || 1500 : 6000, k = Math.max(1, Math.round(mm / piece));
          if (/^flange brace/i.test(name)) C.braces += k * mult;
          bar(name, prof, mm / k, k, 'guess', /^ROD/.test(prof) ? rodG : hot); continue;
        }
      }
      skip(`${name}${it.section && it.section !== '-' ? ` (${it.section})` : ''}`, /purlin|girt/i.test(name) && /^Z|^C\d/.test(s) ? 'coil' : /deck|concrete/i.test(name) ? 'other' : 'shape', kg);
    }
    for (const x of d.missing || []) if (/^connections\//.test(x.path || '')) skip(x.path.replace('connections/', ''), 'connection');
  }
  const seen = {}, mark = g => `${g}-${String(seen[g] = (seen[g] || 0) + 1).padStart(2, '0')}`;
  const order = ['FL', 'WEB', 'KW', 'EP', 'BP', 'RIB', 'ST', 'X'];
  const plates = [...P.values()].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.t - b.t || b.len - a.len).map(p => ({ ...p, mark: mark(p.group), what: [...p.what] }));
  const bars = [...B.values()].map(b => ({ ...b, mark: mark(b.profile.replace(/[^A-Z0-9]/gi, '')), what: [...b.what] }));
  return { plates, bars, out, counts: C };
}
const dnArea = p => (!p.pts ? p.w * p.len : Math.abs(p.pts.reduce((a, q, k) => { const r = p.pts[(k + 1) % p.pts.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2);
const dnKg = p => dnArea(p) * p.t * 7.85e-6 * p.qty;
const dnDxf = p => { const pts = p.pts || [[0, 0], [p.w, 0], [p.w, p.len], [0, p.len]];
  return ['0', 'SECTION', '2', 'ENTITIES', '0', 'LWPOLYLINE', '90', String(pts.length), '70', '1', ...pts.flatMap(([x, y]) => ['10', String(x), '20', String(y)]), '0', 'ENDSEC', '0', 'EOF', ''].join('\n'); };
/** the archive that the nesting reads: one DXF per plate and the part list */
async function dnZip(plates, bars) {
  await needXlsx(); await loadScript('pizzip.min.js');
  const rows = [['PartPos', 'Profile', 'No.', 'Material', 'Length', 'Area', 'Weight']];
  for (const p of plates) rows.push([p.mark, `PL${p.t}*${p.w}`, p.qty, p.grade, p.len, '', dnR(dnKg(p) / p.qty)]);
  for (const b of bars) rows.push([b.mark, b.profile, b.qty, b.grade, b.len, '', dnR(dnBarKgm(b.profile) * b.len / 1000)]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Part list');
  const z = new PizZip(); z.file('part_list.xlsx', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })));
  for (const p of plates) z.file(`DXF/${p.mark}.dxf`, dnDxf(p));
  return z.generate({ type: 'uint8array', compression: 'DEFLATE' });
}

const DN_NAMES = { FL: ['فلانشات', 'Flanges'], WEB: ['ويبات', 'Webs'], KW: ['ويب الركبة (بانل)', 'Knee web panels'], EP: ['إند بليت', 'End plates'], BP: ['بيز بليت', 'Base plates'],
  RIB: ['ستيفنر الإند بليت', 'End plate stiffeners'], ST: ['ستيفنر العمود', 'Column stiffeners'], X: ['قطع صغيرة (مقاساتك)', 'Small parts (your sizes)'] };
const dnFrom = f => (f === 'model' ? `<span class="pill in">${L('من الموديل', 'From the model')}</span>` : f === 'calc' ? `<span class="pill gray">${L('محسوب', 'Worked out')}</span>` : f === 'typed' ? `<span class="pill gray">${L('مكتوب', 'Typed')}</span>` : `<span class="pill ret">${L('مفروض', 'Assumed')}</span>`);
const DN_WHY = { size: ['مقاسه مش في ملف التصميم', 'its size is not in the design file'], section: ['قطاع هوت رولد أو مش ملحوم: مقاساته مش في الملف', 'hot rolled or not welded: no sizes in the file'],
  connection: ['RAFCO-Frame صمّم الوصلة وما صدّرش مقاساتها: تترسم في الديتيلنج', 'designed by RAFCO-Frame but its sizes are not exported: from detailing'], coil: ['كولد فورمد من كويل: ملوش نيستنج', 'cold formed from coil: not nested'],
  shape: ['شكله ومقاساته التفصيلية من الديتيلنج', 'its shape and sizes come from detailing'], other: ['مش من تقطيعنا', 'not cut by us'] };
const dnStdRead = () => { try { return JSON.parse(localStorage.getItem('rafco_nest_std') || '{}') || {}; } catch (e) { return {}; } };

async function dnOpen(ctx, j, old) {
  let data; try { data = await vwData(j); } catch (e) { return fail(e); }
  if (!data.length) return toast(L('التصميم ده مفيهوش ملف رسم (design data) من RAFCO-Frame، فمفيش مقاسات تتاخد منه', 'This design has no drawing data file from RAFCO-Frame, so there are no sizes to take'), true);
  const DED = 15, pno = ctx.r.pcode, typed = {}, std = dnStdRead(); let mult = typeof sbCount === 'function' ? sbCount(ctx.est().inputs?._rframe) : 1, parts;
  const m = modal({ wide: true, title: `${L('نيستنج من التصميم', 'Nesting from the design')} — ${pno || ''} ${ctx.est().building || ''}`, body: `
    <div class="msg wait">${L('نيستنج <b>مبدئي</b> لحساب الألواح والهالك والشرا بدري، مش للقص: أطوال الموديل ما اتخصمش منها تخانات ولا تجهيز لحام. القص من ملفات الديتيلنج.', 'A <b>preliminary</b> nesting for plate quantities, waste and early buying, not for cutting: model lengths are not reduced for thicknesses or weld preparation. Cut from the detailing files.')}</div>
    ${old ? `<div class="msg err">${L('الوصلات في الملف ده على قطاعات ما قبل تصميم STAAD. احسب الوصلات والقواعد الأول عشان المقاسات تبقى النهائية.', 'This file is for the sections before STAAD’s design. Calculate connections and bases first to get the final sizes.')}</div>` : ''}
    <div class="ef"><label for="dn-mult">${L('عدد المباني المتطابقة', 'Identical buildings')}</label><input type="number" id="dn-mult" min="1" max="500" value="${mult}" style="width:90px"></div>
    <div class="ef"><label for="dn-ded">${L('خصم من طول كل فلانشة وويب mm', 'Taken off each flange and web length, mm')}</label><input type="number" id="dn-ded" min="0" max="50" value="${DED}" style="width:90px"></div>
    <p class="muted">${L('من غير الخصم قطعتين 3000 مم مش بيطلعوا من لوح 6 متر (بسبب هامش الحرف ومسافة القطع)، فالهالك بيطلع أكبر من الحقيقة.', 'Without it two 3000 mm pieces do not come out of a 6 m sheet (edge margin and cutting gap), and the waste comes out higher than it is.')}</p>
    <div id="dn-list"></div>
    <details class="card"><summary><b>✎ ${L('قطع صغيرة RAFCO-Frame ما بيديش مقاسها', 'Small parts that RAFCO-Frame gives no size for')}</b> — ${L('اكتب المقاس عشان تدخل (بيتحفظ على الجهاز ده)', 'type a size to include it (kept on this computer)')}</summary>
      <table class="lines" id="dn-std"><thead><tr><th>${L('القطعة', 'Part')}</th><th>${L('التخانة', 'Thk')}</th><th>${L('العرض', 'Width')}</th><th>${L('الطول', 'Length')}</th><th>${L('العدد', 'Qty')}</th></tr></thead><tbody></tbody></table></details>
    <div id="dn-out"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0"><button class="btn green" id="dn-go">▶ ${L('جهّز النستنج', 'Prepare the nesting')}</button><button class="btn ghost" id="dn-dl">⬇ DXF + ${L('البارت ليست', 'part list')}</button></div>
    <div id="dn-nest"></div>` });
  const el = m.el;
  const extras = () => DN_STD.map(([id, ar, en, count]) => { const v = typed[id] || std[id] || {}, qty = typed[id]?.qty ?? (count ? parts.counts[count] : '') , t = v.t || (id === 'back' ? parts.counts.backT || '' : '');
    return { id, ar, en, t, w: v.w || '', h: v.h || '', qty }; });
  let ded = DED; const cut = p => { if (!ded || !['FL', 'WEB'].includes(p.group) || p.len <= ded * 4) return p; const len = dnR(p.len - ded); return { ...p, len, pts: p.pts && p.pts.map(([x, y]) => [x, y > 0 ? len : 0]) }; };
  const allPlates = () => parts.plates.map(cut).concat(extras().filter(x => dnN(x.t) > 0 && dnN(x.w) > 0 && dnN(x.h) > 0 && dnN(x.qty) > 0)
    .map((x, i) => ({ mark: `X-${String(i + 1).padStart(2, '0')}`, group: 'X', t: dnN(x.t), w: dnN(x.w), len: dnN(x.h), qty: Math.round(dnN(x.qty)), from: 'typed', pts: null, grade: data[0].materials?.plates || 'A572 Gr.50', what: [L(x.ar, x.en)] })));
  const list = () => {
    const pl = allPlates(), groups = {}; pl.forEach(p => { (groups[p.group] = groups[p.group] || []).push(p); });
    const kg = pl.reduce((a, p) => a + dnKg(p), 0);
    $('#dn-list', el).innerHTML = `<p><b>${L('البلتات', 'Plates')}: <span class="num">${fmt(pl.reduce((a, p) => a + p.qty, 0))}</span> ${L('قطعة', 'pcs')}, <span class="num">${fmt(kg / 1000, 2)}</span> t</b>${parts.bars.length ? ` · ${L('قطاعات ورودز', 'Bars and rods')}: <span class="num">${fmt(parts.bars.reduce((a, b) => a + b.qty, 0))}</span> ${L('قطعة', 'pcs')}` : ''}</p>
      ${Object.entries(groups).map(([g, list]) => `<details class="card"><summary><b>${L(...DN_NAMES[g])}</b> — <span class="num">${fmt(list.reduce((a, p) => a + p.qty, 0))}</span> ${L('قطعة', 'pcs')}, <span class="num">${fmt(list.reduce((a, p) => a + dnKg(p), 0))}</span> kg ${[...new Set(list.map(p => p.from))].map(dnFrom).join(' ')}</summary>
        <div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>t × ${L('عرض', 'W')} × ${L('طول', 'L')} mm</th><th>${L('العدد', 'Qty')}</th><th>${L('مكانها', 'Where')}</th><th></th></tr></thead><tbody>${list.map(p => `<tr><td class="ltr">${p.mark}</td><td class="ltr">${p.t} × ${p.pts && p.group === 'WEB' ? `${p.w}→${p.pts[2][0]}` : p.w} × ${p.len}${p.group === 'RIB' ? ' ◺' : ''}</td><td class="num">${p.qty}</td><td class="ltr">${esc(p.what.slice(0, 4).join(', '))}${p.what.length > 4 ? '…' : ''}</td><td>${dnFrom(p.from)}</td></tr>`).join('')}</tbody></table></div></details>`).join('')}
      ${parts.bars.length ? `<details class="card"><summary><b>${L('قطاعات ورودز', 'Bars and rods')}</b></summary><div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')} mm</th><th>${L('العدد', 'Qty')}</th><th>${L('مكانها', 'Where')}</th><th></th></tr></thead><tbody>${parts.bars.map(b => `<tr><td class="ltr">${b.mark}</td><td class="ltr">${b.profile}</td><td class="num">${b.len}</td><td class="num">${b.qty}</td><td>${esc(b.what.join(', '))}</td><td>${dnFrom(b.from)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
      ${pl.some(p => p.group === 'ST') ? `<p class="muted">${L('ستيفنر العمود: التخانة من الموديل، والعدد مفروض قطعتين لكل ركبة.', 'Column stiffeners: the thickness is from the model; two pieces per knee are assumed.')}</p>` : ''}`;
    $('#dn-nest', el).innerHTML = '';
  };
  const stdTable = () => {
    $('#dn-std tbody', el).innerHTML = extras().map(x => `<tr><td>${L(x.ar, x.en)}</td>${['t', 'w', 'h', 'qty'].map(k => `<td><input data-x="${x.id}" data-k="${k}" value="${esc(x[k])}" class="ltr" style="width:75px" inputmode="decimal"></td>`).join('')}</tr>`).join('');
    $$('[data-x]', el).forEach(i => i.onchange = () => { const id = i.dataset.x, v = typed[id] = typed[id] || { ...(std[id] || {}) }; v[i.dataset.k] = i.value.trim();
      if (i.dataset.k !== 'qty') { std[id] = { ...(std[id] || {}), [i.dataset.k]: i.value.trim() }; try { localStorage.setItem('rafco_nest_std', JSON.stringify(std)); } catch (e) {} } list(); });
  };
  const build = () => {
    parts = dnParts(data, mult); stdTable(); list();
    $('#dn-out', el).innerHTML = parts.out.length ? `<details class="card" open><summary><b>⚠ ${L('مش داخل في النستنج', 'Not in the nesting')}</b> (${parts.out.length})</summary><ul>${parts.out.map(o => `<li><bdi>${esc(o.what)}</bdi>${o.kg ? ` <span class="num">${fmt(o.kg)} kg</span>` : ''}: ${L(...DN_WHY[o.why])}</li>`).join('')}</ul></details>` : '';
  };
  build();
  $('#dn-mult', el).onchange = e => { mult = Math.min(500, Math.max(1, Math.round(dnN(e.target.value)) || 1)); e.target.value = mult; Object.values(typed).forEach(v => delete v.qty); build(); };
  $('#dn-ded', el).onchange = e => { ded = Math.min(50, Math.max(0, dnN(e.target.value))); e.target.value = ded; list(); };
  const name = () => `${pno || 'design'}_nesting_from_design.zip`;
  $('#dn-dl', el).onclick = async () => { try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await dnZip(allPlates(), parts.bars)], { type: 'application/zip' })); a.download = name(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } catch (e) { fail(e); } };
  $('#dn-go', el).onclick = async () => {
    try {
      if (!allPlates().length) return toast(L('مفيش قطع للنستنج', 'No parts to nest'), true);
      const file = new File([await dnZip(allPlates(), parts.bars)], name()), box = $('#dn-nest', el);
      await nestZipUI(box);
      const sel = $('#nz-p', box); if (pno) { if (![...sel.options].some(o => o.value === pno)) sel.add(new Option(pno, pno)); sel.value = pno; sel.dispatchEvent(new Event('change')); }
      const dt = new DataTransfer(); dt.items.add(file); $('#nz-z', box).files = dt.files;
      // pieces longer than a 6 m sheet (end wall columns, mostly) need a 12 m sheet or a splice: the 12 m sizes are offered for this run
      const st = $('#nz-st', box), long = allPlates().some(p => p.len > 5980); if (long && st && !/12000/.test(st.value)) st.value += ', 1500x12000, 2000x12000';
      if (long) box.insertAdjacentHTML('afterbegin', `<div class="msg wait">${L('فيه قطع أطول من 6 متر، فاتضاف لوحين 12 متر في «إعدادات البلتات». لو مش هتشتري 12 متر امسحهم.', 'Some pieces are longer than 6 m, so two 12 m sheets were added under “Plate settings”. Delete them if you will not buy 12 m.')}</div>`);
      box.insertAdjacentHTML('afterbegin', `<div class="msg ok">${L('ملف التصميم اتحط في النستنج. راجع مقاسات الألواح ودوس «اقرا الملفات واعمل النستنج».', 'The design’s parts are in the nesting. Check the stock sizes and press “Read the files and nest”.')}</div>`);
      box.scrollIntoView({ block: 'start' });
    } catch (e) { fail(e); }
  };
}

{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j);
    if (!ctx.design || !box.isConnected || j?.status === 'error' || !(j?.result?.files || []).some(f => f.kind === 'design_data') || $('#dn-open', box)) return;
    let row = null; try { row = await stLast(ctx); } catch (e) {} if (!box.isConnected || $('#dn-open', box)) return;
    const old = row?.kind === 'design' && String(row.rf_applied_job) !== String(j.id), b = document.createElement('button'); b.className = 'btn ghost'; b.id = 'dn-open'; b.textContent = `◫ ${L('نيستنج من التصميم', 'Nesting from the design')}`; b.onclick = () => dnOpen(ctx, j, old).catch(fail);
    const bar = $('#vw-all', box)?.parentElement || $('#st-nt', box)?.parentElement || $('.panel', box) || box; bar.append(b);
  }; }
