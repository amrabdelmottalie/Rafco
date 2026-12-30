/* RAFCO ERP — nesting straight from the design (Amro, 30 Dec 2026: "add it from Design, for everything: connections, stiffeners, all of it").
   The parts come from the data that the design drawings are drawn from (the last drawing job of the approved design, else RAFCO-Frame's
   drawing data file). Nothing is typed (Amro, 30 Dec 2026): a plate that the drawings give no size for is listed, not entered by hand.
   Plates that the drawings work out from other sizes (stiffeners, backing strips, knee web) follow the drawing tool's rules. They are written as one DXF per plate and a part list,
   and handed to the nesting of Engineering as if they had been uploaded, so remnants, stock, splicing rules, PDF and purchase request work as there.
   Each part says where its size comes from: 'model' (written in the data), 'calc' (worked out as the drawings draw it), 'guess' (a count or cut
   that the data does not give). A part with no size is never invented.
   Preliminary: for quantity and early buying, not for cutting. No SQL. Loaded after design_show.js. */
'use strict';
const dnN = v => (Number.isFinite(Number(v)) ? Number(v) : 0), dnR = v => Math.round(v * 10) / 10;
const dnBarKgm = p => { let m = p.match(/^ROD(\d+(?:\.\d+)?)$/); if (m) return Math.PI * m[1] * m[1] / 4 * 7.85e-3; m = p.match(/^L(\d+)X(\d+)(?:X(\d+))?$/);
  if (m) { const a = +m[1], b = m[3] ? +m[2] : +m[1], t = m[3] ? +m[3] : +m[2]; return (a + b - t) * t * 7.85e-3; }
  m = p.match(/^SHS(\d+)X(\d+)X(\d+(?:\.\d+)?)$/); if (m) return 2 * (+m[1] + +m[2] - 2 * m[3]) * m[3] * 7.85e-3; return 0; };

/** every part of the design: { plates, bars, out (not in the nesting, and why), counts (for the small parts) }. data = the drawing data files; mult = identical buildings */
function dnParts(data, mult = 1) {
  const P = new Map(), B = new Map(), out = [], C = { knees: 0 };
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
    const builtUp = (what, s, len, n, d0, d1, tw, from, cut = 0, cutF = 0) => {
      const o = s.outer_flange || {}, i = s.inner_flange || {};
      plate(what, 'FL', o.t, o.b, len, n, from, null, built); if (!cutF || len - cutF > 50) plate(what, 'FL', i.t, i.b, len - cutF, n, cutF ? 'calc' : from, null, built);   // none left, or a few mm: the knee's plate covers it
      const h0 = d0 - dnN(o.t) - dnN(i.t), h1 = d1 - dnN(o.t) - dnN(i.t), L1 = len - cut;
      if (L1 > (cut ? 50 : 1)) web(what, tw, h0, h0 + (h1 - h0) * L1 / len, L1, n, cut ? 'calc' : from);
    };
    const frames = d.frames || [], F = new Map(frames.map(f => [f.id, f])), grids = f => (f?.grids || []).length, allFrames = frames.reduce((a, f) => a + grids(f), 0);
    const bases = new Map((d.bases || []).map(b => [b.id, b]));
    const baseOf = (id, what, n) => { const b = bases.get(id); if (!b?.plate) return skip(`${what}: base`, 'size'); plate(`${b.id} base`, 'BP', b.plate.t, b.plate.b, b.plate.n, n, 'model', null, b.plate.grade || plateG); const w = b.anchors?.bottom?.washer; if (w) plate(`${b.id} washer`, 'WP', w.t, w.side, w.side, dnN(b.anchors.n) * n, 'model'); else C.noWasher = true; };
    /* the knee, as the drawing tool draws it: column top above the rafter's underside, the flange joint and, 200 below it, the web joint */
    const knee = c => { const beam = c.drawn_for?.beam || {}, col = c.drawn_for?.column || {}, ep = c.end_plate || {}, cap = c.column_cap;
      const top = dnN(beam.d) + (cap ? Math.max(0, dnN(ep.beyond_top)) : c.column_top_above_beam == null ? 150 : dnN(c.column_top_above_beam));
      const flange = c.flange_replacement_h ? top - dnN(c.flange_replacement_h) : -dnN(ep.beyond_bottom) - 40, webJoint = flange - 200;
      const repl = dnN(c.flange_replacement_t), back = repl ? 0 : dnN(c.backing_plate_t), inner = repl || dnN(col.tf), panel = dnN(c.web_panel_t) > dnN(col.tw);
      return { beam, col, cap, top, repl, back, inner, panel, webH: panel ? top - webJoint - (cap ? dnN(cap.t) : 0) : 0, webW: dnN(col.d) - dnN(col.tf) - inner - back, flangeL: repl ? top - flange : 0 }; };
    const cuts = new Map();   // frame|column → what the knee takes from the column's own plates
    for (const c of d.connections || []) if (c.type === 'knee') for (const l of c.locations || []) {
      const r = (F.get(l.frame)?.rafters || []).find(x => x.id === l.member), k = knee(c); if (r) cuts.set(`${l.frame}|${r.column}`, { web: k.webH, flange: k.flangeL }); }
    for (const f of frames) {
      const n = grids(f); if (!n) continue;
      for (const [kind, list] of [['col', f.columns || []], ['raf', f.rafters || []]]) for (const m of list) {
        const segs = m.segments || [], taken = kind === 'col' && cuts.get(`${f.id}|${m.id}`); let cut = taken ? taken.web : 0, cutF = taken ? taken.flange : 0;
        for (let k = segs.length - 1; k >= 0; k--) {        // from the top, so that the panel is taken off the upper pieces
          const s = segs[k], len = dnN(s.to_mm) - dnN(s.from_mm), what = `${f.id} ${m.id}`;
          if (!(s.outer_flange && s.inner_flange && dnN(s.web_t) && len > 0)) { skip(`${what}: ${s.section || s.profile || 'hot rolled / other'}`, 'section'); continue; }
          const here = Math.min(cut, len), hereF = Math.min(cutF, len); cut -= here; cutF -= hereF;
          builtUp(what, s, len, n, dnN(s.depth_start), dnN(s.depth_end), s.web_t, 'model', here, hereF);
        }
        if (kind === 'col') baseOf(m.base, `${f.id} ${m.id}`, n);
      }
      for (const e of f.end_wall_columns || []) {
        const sc = e.section || {}, w = sc.web || [], what = `${e.id}`, prof = d.geometry?.roof_profile || [], x = dnN(e.x);
        let h = 0; for (let k = 1; k < prof.length; k++) if (x >= prof[k - 1][0] - 1 && x <= prof[k][0] + 1) { h = prof[k - 1][1] + (prof[k][1] - prof[k - 1][1]) * (x - prof[k - 1][0]) / (prof[k][0] - prof[k - 1][0] || 1); break; }
        if (sc.outer_flange && w.length >= 2 && h > 0) builtUp(what, sc, h, n, dnN(w[0]), dnN(w.length > 2 ? w[1] : w[0]), w[w.length - 1], 'calc'); else skip(what, 'size');
        baseOf(e.base, what, n);
      }
    }
    for (const c of d.connections || []) {
      const what = `${c.id} ${c.type || ''}`.trim(), locs = c.locations || [], title = `${c.id} - ${c.title || c.type || ''}`;
      // a place on a frame counts once for each grid of that frame; a place in a floor plan counts once
      const n = locs.reduce((a, l) => a + (F.has(l.frame) ? grids(F.get(l.frame)) : 1), 0); if (!n) { skip(title, 'connection'); continue; }
      const P1 = (group, p, len, qty, from = 'model', label = what) => plate(label, group, p.t, p.b, len, qty, from, null, p.grade || plateG);
      let any = false; const has = p => { if (p) any = true; return p; };
      const ep = c.end_plate, per = c.type === 'splice' ? 2 : 1;
      if (has(ep)) P1('EP', ep, ep.h, n * per);
      if (has(c.other_side?.end_plate)) P1('EP', c.other_side.end_plate, c.other_side.end_plate.h, n);
      const r = c.rib; if (r && dnN(r.h) && dnN(r.l) && dnN(r.t)) plate(what, 'RIB', r.t, r.h, r.l, n * per * (r.side === 'both' ? 2 : 1), 'model', [[0, 0], [dnN(r.h), 0], [0, dnN(r.l)]]);
      if (has(c.shear_plate)) { P1('SP', c.shear_plate, c.shear_plate.h, n);
        const bm = c.drawn_for?.beam; if (bm && dnN(c.column_stiffener_t)) plate(what, 'ST', c.column_stiffener_t, (bm.bf - bm.tw) / 2, bm.d - dnN(bm.tfb ?? bm.tf) - dnN(bm.tft ?? bm.tf), n * 2, 'calc'); }
      if (has(c.fin_plate)) P1('FP', c.fin_plate, c.fin_plate.h, n);
      if (has(c.link_plate)) P1('FP', c.link_plate, c.link_plate.h, n);
      if (has(c.column_top_plate)) P1('CP', c.column_top_plate, c.column_top_plate.n, n);
      if (has(c.plate)) P1('CP', c.plate, c.plate.n, n);
      const bs = c.beam_stiffeners, bm = c.drawn_for?.beam; if (bs && bm) plate(what, 'ST', bs.t, bs.b, bm.d - dnN(bm.tfb ?? bm.tf) - dnN(bm.tft ?? bm.tf), n * 2 * (bs.at || []).length, 'calc');
      if (has(c.seat_plate)) { const l = locs[0], col = (F.get(l?.frame)?.columns || []).find(x => x.id === l.member), segs = col?.segments || [], step = segs.find((s, i) => i + 1 < segs.length && Math.abs(dnN(s.depth_end) - dnN(segs[i + 1].depth_start)) > 5);
        if (step) plate(what, 'CP', c.seat_plate.t, c.seat_plate.b, step.depth_end, n, 'calc'); else skip(title, 'size'); }
      if (c.gusset) skip(title, 'gusset');
      else if (!any) skip(title, 'connection');
      if (c.type !== 'knee') continue;
      C.knees += n * mult;
      const k = knee(c), { col, cap } = k;
      if (!col.d) continue;
      if (k.panel) plate(what, 'KW', c.web_panel_t, k.webW, k.webH, n, 'calc');
      if (k.repl) plate(what, 'FL', k.repl, c.flange_replacement_b || ep?.b, k.flangeL, n, 'calc');
      // both sides of the web, at the bottom flange of the rafter and, where no cap plate stands there, at its top flange
      if (dnN(c.column_stiffener_t)) plate(what, 'ST', c.column_stiffener_t, (col.bf - col.tw) / 2, col.d - col.tf - k.inner, n * (cap ? 2 : 4), 'calc');
      if (k.back && ep) plate(what, 'BK', k.back, (col.bf - col.tw) / 2 - 8, ep.h, n * 2, 'calc');
      if (cap) { plate(what, 'CP', cap.t, cap.b || col.bf, col.d, n, 'model'); const rb = cap.rib; if (rb && ep) plate(what, 'RIB', rb.t, ep.beyond_top, rb.l, n, 'calc', [[0, 0], [dnN(ep.beyond_top), 0], [0, dnN(rb.l)]]); }
      else C.noCap = true;
    }
    const sec = d.secondary || {};
    const cl = sec.purlins?.lap_detail?.cleat?.plate;      // [thickness, width, height], as the drawings write it
    if (cl?.length > 2) plate('purlins', 'CL', cl[0], cl[1], cl[2], dnN(sec.purlins.lines) * allFrames, 'calc'); else C.noPurlinCleat = true;
    C.noGirtCleat = true;
    const clip = sec.eave_purlin?.flange_brace?.column_end?.clip;
    if (clip?.length === 3) { const [t, a, b] = [...clip].map(Number).sort((x, y) => x - y); plate('eave brace', 'CL', t, a, b, 2 * allFrames, 'calc'); }
    for (const re of d.bracing?.rod_ends || []) { if (re.plate) skip(`${re.id || 'rod end'} (PL ${re.plate.t}x${re.plate.b}x${re.plate.h})`, 'count'); if (re.side_plates) skip(`${re.id || 'rod end'} side plates`, 'count'); }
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
        if (/^ROD/.test(prof) && nos && kg) { bar(name, prof, kg / (+nos[1] * kgm) * 1000, +nos[1], 'calc', rodG); continue; }
        const mm = each ? +each[1] * each[2] * 1000 : total ? total[1] * 1000 : kg / kgm * 1000;
        if (mm > 0) {
          const piece = /^flange brace/i.test(name) ? 1000 : /^sag rod/i.test(name) ? dnN(sec.purlins?.spacing) || 1500 : 6000, k = Math.max(1, Math.round(mm / piece));
          bar(name, prof, mm / k, k, 'guess', /^ROD/.test(prof) ? rodG : hot); continue;
        }
      }
      skip(`${name}${it.section && it.section !== '-' ? ` (${it.section})` : ''}`, /purlin|girt/i.test(name) && /^Z|^C\d/.test(s) ? 'coil' : /deck|concrete/i.test(name) ? 'other' : 'shape', kg);
    }
    for (const x of d.missing || []) if (/^connections\//.test(x.path || '')) skip(x.path.replace('connections/', ''), 'connection');
  }
  if (C.knees && C.noCap) skip('Column cap plate', 'undrawn');
  if (C.noWasher) skip('Anchor washer plate', 'undrawn');
  if (C.noPurlinCleat) skip('Purlin cleats', 'undrawn');
  if (C.noGirtCleat) skip('Girt cleats', 'undrawn');
  const seen = {}, mark = g => `${g}-${String(seen[g] = (seen[g] || 0) + 1).padStart(2, '0')}`;
  const order = ['FL', 'WEB', 'KW', 'EP', 'BP', 'RIB', 'ST', 'BK', 'CP', 'SP', 'FP', 'CL', 'WP'];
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
  RIB: ['ستيفنر الإند بليت والـ cap', 'End plate and cap stiffeners'], ST: ['ستيفنرات', 'Stiffeners'], BK: ['بليت خلف الفلانشة', 'Backing plates'], CP: ['Cap / seat plate', 'Cap and seat plates'],
  SP: ['شير بليت', 'Shear plates'], FP: ['Fin / link plate', 'Fin and link plates'], CL: ['كليتات', 'Cleats'], WP: ['ورد الأنكر', 'Anchor washer plates'] };
const dnFrom = f => (f === 'cad' ? `<span class="pill in">${L('من الكاد', 'From CAD')}</span>` : f === 'rafco' ? `<span class="pill gray">${L('من الكاد بقاعدة رافكو', 'CAD, by RAFCO’s rule')}</span>` : f === 'rule' ? `<span class="pill ret">${L('الكاد حاسبها بقاعدة', 'CAD, by a drawing rule')}</span>` : f === 'model' ? `<span class="pill in">${L('مكتوب في اللوحات', 'Written on the drawings')}</span>` : f === 'calc' ? `<span class="pill gray">${L('زي ما اللوحة رسماه', 'As the drawings draw it')}</span>` : `<span class="pill ret">${L('مفروض', 'Assumed')}</span>`);
const DN_WHY = { size: ['مقاسه مش في بيانات اللوحات', 'its size is not in the drawing data'], section: ['قطاع هوت رولد أو مش ملحوم: مقاساته مش مكتوبة', 'hot rolled or not welded: no sizes given'],
  connection: ['الوصلة مش مرسوم لها بليتات بمقاس', 'no plate of this connection is drawn with a size'], gusset: ['الجاسيت مرسوم بتخانته بس', 'the gusset is drawn with its thickness only'], coil: ['كولد فورمد من كويل: ملوش نيستنج', 'cold formed from coil: not nested'],
  shape: ['شكله ومقاساته التفصيلية من الديتيلنج', 'its shape and sizes come from detailing'], other: ['مش من تقطيعنا', 'not cut by us'], count: ['مقاسه مرسوم بس عدده مش مكتوب', 'drawn with a size, but no number of pieces'],
  undrawn: ['مش مرسوم بمقاس في لوحات التصميم دي', 'not drawn with a size on these design drawings'] };

/** CAD's own parts file (schema rafco-nesting-parts 1.0, from the drawing tool): when the drawings wrote one, every plate and bar is its, nothing is
    worked out here. Quantities are for one building (times buildings[].quantity, else the number on the screen). basis 'drawing_rule' waits for an
    engineer, `holds` (free text, not tied to a mark) keeps the whole set back until a person has read them and ticked what stays out, and `missing` is shown, never filled in. */
function dnCad(cad, mult = 1) {
  const plates = [], bars = [], out = [], used = new Set(), many = (cad.buildings || []).length > 1;
  const times = id => { const b = (cad.buildings || []).find(x => x.id === id) || (many ? null : cad.buildings?.[0]); return Math.round(dnN(b?.quantity)) || mult; };
  const mark = c => { const base = `${many && c.building ? `${c.building}-` : ''}${c.mark || 'CAD'}`.replace(/[^\w.-]+/g, '-'); let m = base; for (let k = 2; used.has(m); k++) m = `${base}-${k}`; used.add(m); return m; };
  const where = c => [...new Set((c.locations || []).map(l => [l.frame, l.member].filter(Boolean).join(' ')).filter(Boolean))];
  const from = c => (c.basis === 'given' ? 'cad' : c.basis === 'rafco_rule' ? 'rafco' : 'rule');   // an unknown basis waits for the engineer too
  const label = c => [c.building, c.mark, c.name].filter(Boolean).join(' ');
  for (const c of cad.parts || []) {
    const raw = (c.outline || []).map(([x, y]) => [dnN(x), dnN(y)]);
    if (raw.length > 3 && String(raw[0]) === String(raw[raw.length - 1])) raw.pop();
    const w = dnN(c.box?.[0]), len = dnN(c.box?.[1]), t = dnN(c.t), qty = Math.round(dnN(c.qty)) * times(c.building);
    if (!(raw.length > 2 && t > 0 && w > 0 && len > 0 && qty > 0)) { out.push({ what: label(c), why: 'size', kg: 0 }); continue; }
    plates.push({ group: `CAD:${c.name || c.code || 'part'}`, mark: mark(c), t, w, len, pts: raw, qty, grade: c.grade || 'GRADE-NOT-GIVEN', from: from(c), noHoles: c.holes == null, what: where(c) });
  }
  for (const c of cad.bars || []) {
    const len = dnN(c.cut_length), qty = Math.round(dnN(c.qty)) * times(c.building);
    if (!(c.profile && len > 0 && qty > 0)) { out.push({ what: label(c), why: 'size', kg: 0 }); continue; }
    bars.push({ mark: mark(c), profile: String(c.profile), len, qty, grade: c.grade || 'GRADE-NOT-GIVEN', from: from(c), what: where(c) });
  }
  for (const m of cad.missing || []) out.push({ what: [m.building, m.ref, m.code, m.name].filter(Boolean).join(' '), why: 'cad', note: [m.why, m.who].filter(Boolean).join(' · '), kg: 0 });
  for (const n of cad.not_included || []) out.push({ what: typeof n === 'string' ? n : [n.ref, n.name || n.part].filter(Boolean).join(' '), why: 'cad', note: (typeof n === 'object' && n.why) || L('مش في ملف القطع', 'not in the parts file'), kg: 0 });
  return { plates, bars, out, counts: {}, holds: (cad.holds || []).map(String) };
}

/** the data the design drawings were last drawn from (with CAD's parts file, when they wrote one), else RAFCO-Frame's drawing data files */
async function dnCadFile(job) {
  const f = (job.result?.files || []).find(q => q.kind === 'parts'); if (!f) return null;
  const { data: fs } = await S.sb.from('project_files').select('name,drive_id').eq('ref_table', 'draw_jobs').eq('ref_id', job.id);
  const r = (fs || []).find(q => /parts\.json$/i.test(q.name)), cad = JSON.parse(await (await getBlob(r ? fileRef(r) : f.path)).blob.text());
  if (cad.schema !== 'rafco-nesting-parts') throw new Error(L('ملف قطع الكاد شكله مش معروف', 'CAD’s parts file has an unknown form'));
  return cad;
}
async function dnSource(ctx, j) {
  try {
    const { data: st } = await S.sb.from('st_jobs').select('id').eq('model_id', ctx.est().id).eq('decision', 'approved').order('id', { ascending: false }).limit(1);
    if (st?.length) { const { data } = await S.sb.from('draw_jobs').select('id,design,result').eq('st_job', st[0].id).eq('options->>kind', 'design').eq('status', 'done').order('id', { ascending: false }).limit(1);
      const d = data?.[0]; if (d?.design?.frames?.length) return { data: [d.design], drawn: true, cad: await dnCadFile(d) }; }
  } catch (e) { console.warn('drawing data', e); toast(L('ما قدرتش أقرا بيانات الرسومات، فالمقاسات من ملف RAFCO-Frame: ', 'The drawings’ data could not be read, so the sizes are from RAFCO-Frame’s file: ') + (e.message || e), true); }
  return { data: await vwData(j), drawn: false };
}

async function dnOpen(ctx, j, old) {
  let data, drawn, cad; try { ({ data, drawn, cad } = await dnSource(ctx, j)); } catch (e) { return fail(e); }
  if (!data.length) return toast(L('التصميم ده مفيهوش ملف رسم (design data) من RAFCO-Frame، فمفيش مقاسات تتاخد منه', 'This design has no drawing data file from RAFCO-Frame, so there are no sizes to take'), true);
  const DED = cad ? 0 : 15, pno = ctx.r.pcode; let mult = typeof sbCount === 'function' ? sbCount(ctx.est().inputs?._rframe) : 1, parts;
  const m = modal({ wide: true, title: `${L('نيستنج من التصميم', 'Nesting from the design')} — ${pno || ''} ${ctx.est().building || ''}`, body: `
    <div class="msg wait">${L('نيستنج <b>مبدئي</b> لحساب الألواح والهالك والشرا بدري، مش للقص: أطوال الموديل ما اتخصمش منها تخانات ولا تجهيز لحام. القص من ملفات الديتيلنج.', 'A <b>preliminary</b> nesting for plate quantities, waste and early buying, not for cutting: model lengths are not reduced for thicknesses or weld preparation. Cut from the detailing files.')}</div>
    <p class="muted">${drawn ? L('المقاسات من آخر لوحات ديزاين اترسمت للمبنى ده.', 'Sizes from the design drawings last drawn for this building.') : L('لسه مفيش لوحات ديزاين مرسومة للمبنى ده، فالمقاسات من ملف رسم RAFCO-Frame اللي اللوحات بتترسم منه.', 'No design drawings yet for this building, so the sizes come from RAFCO-Frame’s drawing data, which the drawings are drawn from.')}</p>
    ${old && !drawn ? `<div class="msg err">${L('الوصلات في الملف ده على قطاعات ما قبل تصميم STAAD. احسب الوصلات والقواعد الأول عشان المقاسات تبقى النهائية.', 'This file is for the sections before STAAD’s design. Calculate connections and bases first to get the final sizes.')}</div>` : ''}
    <div class="ef"><label for="dn-mult">${L('عدد المباني المتطابقة', 'Identical buildings')}</label><input type="number" id="dn-mult" min="1" max="500" value="${mult}" style="width:90px"></div>
    <div class="ef"><label for="dn-ded">${L('خصم من طول كل فلانشة وويب mm', 'Taken off each flange and web length, mm')}</label><input type="number" id="dn-ded" min="0" max="50" value="${DED}" style="width:90px"></div>
    <p class="muted">${L('من غير الخصم قطعتين 3000 مم مش بيطلعوا من لوح 6 متر (بسبب هامش الحرف ومسافة القطع)، فالهالك بيطلع أكبر من الحقيقة.', 'Without it two 3000 mm pieces do not come out of a 6 m sheet (edge margin and cutting gap), and the waste comes out higher than it is.')}</p>
    ${cad ? `<div class="msg ok">${L('كل المقاسات من ملف القطع اللي الكاد طلعه مع اللوحات، زي ما هي.', 'Every size comes from the parts file CAD wrote with the drawings, as it is.')}</div>${cad.stamp === 'ISSUED FOR APPROVAL' ? '' : `<div class="msg err">${L('اللوحات دي لسه مش ISSUED FOR APPROVAL: ما تتقصش منها.', 'These drawings are not ISSUED FOR APPROVAL yet: do not cut from them.')} <bdi>${esc(cad.stamp || '')}</bdi></div>`}` : `<div class="msg wait">${L('الكاد لسه ما طلعش ملف قطع للمبنى ده، فالمقاسات من بيانات اللوحات.', 'CAD has not written a parts file for this building yet, so the sizes come from the drawing data.')}</div>`}
    <div id="dn-rule"></div>
    <div id="dn-list"></div>
    <div id="dn-out"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0"><button class="btn green" id="dn-go">▶ ${L('جهّز النستنج', 'Prepare the nesting')}</button><button class="btn ghost" id="dn-dl">⬇ DXF + ${L('البارت ليست', 'part list')}</button></div>
    <div id="dn-nest"></div>` });
  const el = m.el;
  let ded = DED; const cut = p => { if (!ded || !['FL', 'WEB'].includes(p.group) || p.len <= ded * 4) return p; const len = dnR(p.len - ded); return { ...p, len, pts: p.pts && p.pts.map(([x, y]) => [x, y > 0 ? len : 0]) }; };
  let accept = false, reviewed = false; const keptOut = new Set();   // CAD's holds are free text: a person reads them and ticks the pieces that stay out
  const waits = () => !!parts.holds?.length && !reviewed, goes = p => !waits() && !keptOut.has(p.mark) && (p.from !== 'rule' || accept);
  const allPlates = () => parts.plates.filter(goes).map(cut), allBars = () => parts.bars.filter(goes);
  const tick = p => (parts.holds?.length ? `<input type="checkbox" data-out="${esc(p.mark)}" ${keptOut.has(p.mark) ? 'checked' : ''} title="${L('سيبها بره النستنج', 'Keep out of the nesting')}"> ` : '');
  const gname = g => (g.startsWith('CAD:') ? esc(g.slice(4)) : L(...DN_NAMES[g]));
  const list = () => {
    const pl = parts.plates.map(cut), groups = {}; pl.forEach(p => { (groups[p.group] = groups[p.group] || []).push(p); });
    const inNest = allPlates(), kg = inNest.reduce((a, p) => a + dnKg(p), 0);
    $('#dn-list', el).innerHTML = `<p><b>${L('البلتات', 'Plates')}: <span class="num">${fmt(inNest.reduce((a, p) => a + p.qty, 0))}</span> ${L('قطعة', 'pcs')}, <span class="num">${fmt(kg / 1000, 2)}</span> t</b>${parts.bars.length ? ` · ${L('قطاعات ورودز', 'Bars and rods')}: <span class="num">${fmt(allBars().reduce((a, b) => a + b.qty, 0))}</span> ${L('قطعة', 'pcs')}` : ''}</p>
      ${Object.entries(groups).map(([g, list]) => `<details class="card"><summary><b>${gname(g)}</b> — <span class="num">${fmt(list.reduce((a, p) => a + p.qty, 0))}</span> ${L('قطعة', 'pcs')}, <span class="num">${fmt(list.reduce((a, p) => a + dnKg(p), 0))}</span> kg ${[...new Set(list.map(p => p.from))].map(dnFrom).join(' ')}</summary>
        <div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>t × ${L('عرض', 'W')} × ${L('طول', 'L')} mm</th><th>${L('العدد', 'Qty')}</th><th>${L('مكانها', 'Where')}</th><th></th></tr></thead><tbody>${list.map(p => `<tr><td class="ltr">${tick(p)}${p.mark}</td><td class="ltr">${p.t} × ${p.pts && p.group === 'WEB' ? `${p.w}→${p.pts[2][0]}` : p.w} × ${p.len}${p.group === 'RIB' ? ' ◺' : ''}</td><td class="num">${p.qty}</td><td class="ltr">${esc(p.what.slice(0, 4).join(', '))}${p.what.length > 4 ? '…' : ''}</td><td>${dnFrom(p.from)}</td></tr>`).join('')}</tbody></table></div></details>`).join('')}
      ${parts.bars.length ? `<details class="card"><summary><b>${L('قطاعات ورودز', 'Bars and rods')}</b></summary><div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')} mm</th><th>${L('العدد', 'Qty')}</th><th>${L('مكانها', 'Where')}</th><th></th></tr></thead><tbody>${parts.bars.map(b => `<tr><td class="ltr">${tick(b)}${b.mark}</td><td class="ltr">${b.profile}</td><td class="num">${b.len}</td><td class="num">${b.qty}</td><td>${esc(b.what.join(', '))}</td><td>${dnFrom(b.from)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
`;
    const held = [...pl, ...parts.bars].filter(p => p.from === 'rule'), n = held.reduce((a, p) => a + p.qty, 0);
    $('#dn-rule', el).innerHTML = n ? `<div class="msg ${accept ? 'ok' : 'err'}"><label><input type="checkbox" id="dn-acc" ${accept ? 'checked' : ''}> ${L(`المهندس راجع وقبل <b>${n}</b> قطعة الكاد حاسبها بقاعدة الرسم (مش مكتوبة في التصميم). من غير القبول مش داخلة في النستنج.`, `An engineer has checked and accepts the <b>${n}</b> pieces CAD worked out by a drawing rule (not written in the design). Without this they are not nested.`)}</label></div>` : '';
    if (n) $('#dn-acc', el).onchange = e => { accept = e.target.checked; list(); };
    if (parts.holds?.length) {
      $('#dn-rule', el).insertAdjacentHTML('afterbegin', `<div class="msg ${reviewed ? 'ok' : 'err'}"><b>${L('الكاد موقف الاعتماد على الحاجات دي:', 'CAD holds the approval on these:')}</b><ul>${parts.holds.map(h => `<li><bdi>${esc(h)}</bdi></li>`).join('')}</ul><label><input type="checkbox" id="dn-rev" ${reviewed ? 'checked' : ''}> ${L('قريتها وعلّمت على القطع اللي تفضل بره (المربع جنب كل ماركة). من غير العلامة دي مفيش حاجة بتدخل النستنج.', 'I have read them and ticked the pieces that stay out (the box beside each mark). Until then nothing is nested.')}</label></div>`);
      $('#dn-rev', el).onchange = e => { reviewed = e.target.checked; list(); };
      $$('[data-out]', el).forEach(x => x.onchange = () => { x.checked ? keptOut.add(x.dataset.out) : keptOut.delete(x.dataset.out); const open = $$('#dn-list details', el).map(d => d.open); list(); $$('#dn-list details', el).forEach((d, i) => { d.open = open[i]; }); });
    }
    const bare = inNest.filter(p => p.noHoles).reduce((a, p) => a + p.qty, 0);
    if (cad) $('#dn-list', el).insertAdjacentHTML('beforeend', `<p class="muted">${L('ملفات الـ DXF هنا فيها الشكل الخارجي بس من غير تقوب.', 'The DXF files here hold outlines only, without holes.')}${bare ? ` ${L(`تقوب <b>${bare}</b> قطعة مش محسوبة في ملف الكاد: التخريم من لوحات الشوب.`, `The holes of <b>${bare}</b> pieces are not worked out in CAD’s file: drill from the shop drawings.`)}` : ''}</p>`);
    $('#dn-nest', el).innerHTML = '';
  };
  const build = () => {
    parts = cad ? null : dnParts(data, mult); if (cad) parts = dnCad(cad, mult); accept = false; reviewed = false; keptOut.clear(); list();
    $('#dn-out', el).innerHTML = parts.out.length ? `<details class="card" open><summary><b>⚠ ${L('مش داخل في النستنج', 'Not in the nesting')}</b> (${parts.out.length})</summary><ul>${parts.out.map(o => `<li><bdi>${esc(o.what)}</bdi>${o.kg ? ` <span class="num">${fmt(o.kg)} kg</span>` : ''}: ${o.why === 'cad' ? esc(o.note) : L(...DN_WHY[o.why])}</li>`).join('')}</ul></details>` : '';
  };
  build();
  $('#dn-mult', el).onchange = e => { mult = Math.min(500, Math.max(1, Math.round(dnN(e.target.value)) || 1)); e.target.value = mult; build(); };
  $('#dn-ded', el).onchange = e => { ded = Math.min(50, Math.max(0, dnN(e.target.value))); e.target.value = ded; list(); };
  const name = () => `${pno || 'design'}_nesting_from_design.zip`;
  $('#dn-dl', el).onclick = async () => { if (waits()) return toast(L('اقرا ملاحظات الكاد وعلّم عليها الأول', 'Read CAD’s holds and tick the box first'), true); try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await dnZip(allPlates(), allBars())], { type: 'application/zip' })); a.download = name(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } catch (e) { fail(e); } };
  $('#dn-go', el).onclick = async () => {
    try {
      if (!allPlates().length) return toast(L('مفيش قطع للنستنج', 'No parts to nest'), true);
      const file = new File([await dnZip(allPlates(), allBars())], name()), box = $('#dn-nest', el);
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
