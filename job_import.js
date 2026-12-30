/* RAFCO ERP — "استورد تسعيرة جاهزة / Import a ready quotation": a job priced outside the program comes in as ONE file and is opened, edited and quoted
   like an order made inside. Reads: a job package (rafco.job.v1, a zip with rafco_job.json), a zip or a set of files without it (Estimate Weight Summary
   workbook, RAFCO-Frame job.json, RAFCO quotation in Word, STAAD, DXF, PDF), and hands the older Salesman package (rafco.quote.v1) to r42.js.
   - Nothing is written before the person confirms the preview; if a step fails, what this import opened is taken back.
   - Nothing is approved or released by an import: every row is a draft. Approvals made outside are written in the order's history, as text.
   - Prices are shown only to those who edit estimates (sqCanEdit). No new table or column: the record of the import is quote_docs.data._imp
     (rfqs.charter._imp when the package has no price at all).
   Loaded after r42.js. */
'use strict';

const JI_SCHEMA = 'rafco.job.v1', JI_MAX = 150 * 1048576;
const JI_DIR = { client: 'rfq', inquiry: 'rfq', rfq: 'rfq', estimate: 'estimation', estimation: 'estimation', design: 'design', staad: 'design', drawings: 'design', quotation: 'quotation', reference: 'quotation', images: 'quotation' };
const JI_FOLDER = { rfq: ['ملفات العميل', 'Client files'], estimation: ['الاستيميشن', 'Estimation'], design: ['التصميم', 'Design'], quotation: ['الكوتيشن', 'Quotation'] };
const JI_LINES = [['supply', 51], ['roof', 52], ['wall', 53], ['erection', 54], ['deck', 55]];
const jiS = v => (v == null || typeof v === 'object' ? '' : String(v).trim()), jiNum = v => { if (typeof v === 'number') return isFinite(v) ? v : null; const t = jiS(v).replace(/[,\s]/g, ''); return /^-?\d*\.?\d+$/.test(t) ? Number(t) : null; };
const jiObj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}), jiArr = v => (Array.isArray(v) ? v : []), jiBase = n => n.split('/').pop(), jiClose = (a, b, d = 0.01) => Math.abs((a || 0) - (b || 0)) <= d;
const jiList = v => jiArr(v).map(jiS).filter(Boolean);

// ---------------------------------------------------------------- the Estimate Weight Summary workbook ----------------------------------------------------------------
// The office workbook has more rows than the program's sheet, so cells are found by their labels, never by address.
// Returns { inputs, notes, lines, total, grand, calc } — or throws with the reason, and then the workbook is kept as an attachment only.
function jiSheet(u8, defaults) {
  let wb; try { wb = XLSX.read(u8, { type: 'array', cellFormula: true }); } catch (e) { throw new Error(L('الملف مش بيتفتح كإكسل', 'It does not open as Excel')); }
  const SM = wb.Sheets.SUMMARY, PR = wb.Sheets.PRICING; if (!SM || !PR) throw new Error(L('مش شيت Estimate Weight Summary (مفيهوش SUMMARY و PRICING)', 'Not an Estimate Weight Summary (no SUMMARY and PRICING sheets)'));
  const val = (ws, a) => { const c = ws[a]; return !c || c.t === 'e' || c.v === undefined ? null : c.v; }, s = a => val(SM, a), n = a => { const v = s(a); return typeof v === 'number' ? v : jiNum(v) || 0; };
  const last = XLSX.utils.decode_range(SM['!ref']).e.r + 1, txt = a => jiS(s(a));
  const row = (col, re, from = 1) => { for (let r = from; r <= last; r++) if (re.test(txt(col + r))) return r; throw new Error(L('صف مش موجود في الشيت', 'A row is missing in the sheet') + ': ' + re.source.replace(/[\\^$]/g, '')); };
  const label = { A8: /^width/i, A9: /^length/i, A10: /^height/i, A16: /^roof/i, A17: /^wall/i }; for (const [a, re] of Object.entries(label)) if (!re.test(txt(a))) throw new Error(L('ترتيب الشيت مختلف عن شيت رافكو', 'The sheet is laid out differently from RAFCO’s'));
  for (const [r, re] of [[51, /fabrication/i], [52, /roof/i], [53, /wall/i], [54, /erection/i], [56, /^total price$/i]]) if (!re.test(jiS(val(PR, 'B' + r)))) throw new Error(L('صفحة PRICING مختلفة عن شيت رافكو', 'The PRICING page differs from RAFCO’s'));
  if (typeof val(PR, 'D56') !== 'number') throw new Error(L('الشيت محفوظ من غير نتايج — افتحه في الإكسل واحفظه مرة وجرب تاني', 'The sheet was saved without results — open it in Excel, save it once and try again'));
  const I = {}, notes = [], set = (a, v) => { I['SUMMARY!' + a] = v === undefined ? null : v; };
  for (const a of ['B7', 'B8', 'B9', 'B10', 'B11', 'B12', 'B14', 'B16', 'B17', 'B18', 'H12', 'H13', 'H14']) set(a, s(a));
  // rows of weights: label, kg/m, n, L, weight. A row whose own formula gives another weight (for example "*0") keeps the weight, through its number
  const read = (a, b) => { const out = []; for (let r = a; r <= b; r++) { const x = { r, b: txt('B' + r), c: n('C' + r), d: n('D' + r), e: n('E' + r), f: n('F' + r), g: s('G' + r) }; if (x.f || (x.b && (x.c || x.d || x.e))) out.push(x); } return out; };
  const fit = x => { const w = x.c * x.d * x.e; if (jiClose(w, x.f)) return; if (x.c && x.e) x.d = x.f / (x.c * x.e); else { x.c = x.f; x.d = x.f ? 1 : 0; x.e = 1; } notes.push(L(`${x.b || 'صف ' + x.r}: العدد اتظبط علشان الوزن يفضل ${fmt(x.f, 1)} كجم زي الشيت`, `${x.b || 'Row ' + x.r}: its number was set so the weight stays ${fmt(x.f, 1)} kg as in the sheet`)); };
  const pack = (rows, max) => { if (rows.length <= max) return rows; const k = rows.slice(0, max - 1), t = rows.slice(max - 1), f = t.reduce((a, x) => a + x.f, 0); notes.push(L(`${t.length} صفوف اتجمعوا في صف واحد: ${t.map(x => x.b).join(' + ')}`, `${t.length} rows were joined in one: ${t.map(x => x.b).join(' + ')}`)); return [...k, { r: t[0].r, b: t.map(x => x.b).join(' + '), sec: t[0].b, c: f, d: 1, e: 1, f, g: null }]; };
  const rSteel = row('A', /^1\)/), rStrut = row('B', /^strut/i, rSteel), rConn = row('B', /^steel to steel/i, rStrut), rTot = row('B', /^total weight of steel/i, rConn);
  const steel = pack(read(rSteel + 1, rStrut - 1), 11); steel.forEach(fit);
  for (let i = 0; i < 11; i++) { const x = steel[i], r = 22 + i; set('B' + r, x ? x.b : ''); set('C' + r, x ? x.c : 0); set('D' + r, x ? x.d : 0); set('E' + r, x ? x.e : 1); set('G' + r, x && jiNum(x.g) != null ? jiNum(x.g) : 0); }
  set('D33', n('F' + rStrut) ? n('D' + rStrut) : 0); if (s('E' + rStrut)) set('E33', s('E' + rStrut));
  const base = steel.reduce((a, x) => a + x.f, 0) + n('F' + rStrut), pct = n('E' + rConn), kg = n('F' + rConn); set('E34', base ? (jiClose(pct * base, kg) ? pct : kg / base) : pct);
  if (base && !jiClose(pct * base, kg)) notes.push(L(`نسبة الوصلات ${fmt(pct * 100, 1)}% كانت على جزء من الحديد، فبقت ${fmt(kg / base * 100, 2)}% على الكل بنفس الوزن`, `Connections of ${fmt(pct * 100, 1)}% were on a part of the steel; now ${fmt(kg / base * 100, 2)}% of all of it, same weight`));
  const r2 = row('A', /^2\)/, rTot), h = row('B', /bracing rods/i, r2), v = row('B', /bracing rods/i, h + 1), sr = row('B', /^sag rods.*roof/i, v), sg = row('B', /^sag rods.*girt/i, sr);
  for (const [f, t, sag] of [[h, 38], [v, 39], [sr, 40, 1], [sg, 41, 1]]) { const d = n('C' + f) || 12, m = d * d / 162; set('C' + t, d); if (!sag) set('D' + t, 1); set('E' + t, n('F' + f) / (sag ? m : m * 1.05)); }
  const rP = row('A', /^3\).*purlin/i, sg), rG = row('A', /^3\).*girt/i, rP), rPt = row('B', /^total weight of purlins/i, rG), cold = [];
  for (const [a, b, t] of [[rP, rG - 1, 45], [rG, rPt - 1, 52]]) { const rows = pack(read(a, b).filter(x => x.f || x.d), 7); rows.forEach(fit); for (let i = 0; i < 7; i++) { const x = rows[i]; if (x) { set('B' + (t + i), x.sec || x.b); cold.push([t + i, x]); } set('D' + (t + i), x ? x.d : 0); set('E' + (t + i), x ? x.e : 0); } }
  const r4 = row('A', /^4\)/, rPt), rB = row('B', /^bolts weight/i, r4), rAt = row('B', /^total bolts/i, rB), all = n('F' + rTot) + n('F' + row('B', /^total weight of bracing/i, r2)) + n('F' + rPt), an = [];
  set('E62', all ? n('F' + rB) / all : 0); for (let r = rB; r < rAt; r++) if (/^anchor weight/i.test(txt('B' + r)) && n('F' + r)) an.push(r);
  if (an.length) { const a = an[0], t = an.reduce((x, r) => x + n('F' + r), 0); set('D64', n('D' + a)); set('E64', s('E' + a)); set('C64', n('C' + a) * t / n('F' + a)); if (an.length > 1) notes.push(L('الأنكورات بأكتر من مقاس اتجمعت على أول مقاس بنفس الوزن', 'Anchors of more than one size were joined on the first size, same weight')); } else set('C64', 0);
  const r5 = row('A', /^5\)/, rAt), r6 = row('A', /^6\)/, r5), rr = row('B', /^reduction/i, r5), wr = row('B', /^reduction/i, r6);
  set('C68', n('C' + (r5 + 1))); set('F68', n('F' + (r5 + 1)) || 1); set('H68', n('H' + (r5 + 1)) || 10); set('C69', n('C' + rr)); if (s('G' + rr)) set('G69', s('G' + rr)); set('I69', s('I' + rr));
  set('C73', n('C' + r6)); set('C74', n('C' + (r6 + 1))); set('B74', s('B' + (r6 + 1))); set('C75', n('C' + wr));
  const r7 = row('B', /^rain gutter/i, r6); set('B79', s('B' + r7)); set('F79', n('F' + r7)); if (!jiClose(n('C' + r7), n('F' + r7) * n('B9'))) set('C79', n('C' + r7)); set('C80', n('C' + (r7 + 1))); set('F80', n('F' + (r7 + 1)));
  const r8 = row('A', /^8\)/, r7); for (const [d, t] of [[0, 84], [1, 85], [2, 86]]) { set('C' + t, n('C' + (r8 + d))); if (d < 2) set('F' + t, s('F' + (r8 + d))); else set('B' + t, s('B' + (r8 + d))); }
  const r9 = row('A', /^9\)/, r8), r10 = row('A', /^10\)/, r9), r11 = row('A', /^11\)/, r10); set('B89', s('B' + r9)); set('C89', n('C' + r9)); set('B92', s('B' + r10)); set('C92', n('C' + r10)); set('B93', s('B' + (r10 + 1)));
  set('C96', s('C' + r11)); for (const [re, t] of [[/^length/i, 97], [/^width/i, 98], [/^no\. of flights/i, 99], [/^no\. of floors/i, 100], [/^type of steps/i, 101]]) set('C' + t, s('C' + row('B', re, r11)));
  set('F103', s('F' + row('B', /area$/i, row('B', /^steel weight/i, r11)))); set('C105', n('C' + row('A', /^qty\. of staircases/i, r11)));
  for (const k of ['B22', 'B23', 'B24', 'B25', 'B26', 'B27', 'B28', 'B29', 'B30', 'B31', 'B32']) if (I['SUMMARY!' + k] == null) set(k, '');
  // rates: the PRICING page has the same rows in both; a number typed over a formula in the price table stays as typed
  const T = EST_TEMPLATE.sheets.PRICING, inp = new Set(EST_TEMPLATE.inputs.PRICING);
  T.forEach((cells, i) => cells.forEach((t, c) => { const a = Est.colL(c) + (i + 1); if (i > 49 && i < 60) return; const w = PR[a], tf = typeof t === 'string' && t[0] === '=';
    if (inp.has(a)) { if (!tf || w) I['PRICING!' + a] = w && w.t !== 'e' && w.v !== undefined ? w.v : tf ? t : null; } else if (w && w.f == null && w.t === 'n' && (tf ? i < 48 : typeof t === 'number' && t !== w.v)) I['PRICING!' + a] = w.v; }));
  const cm = [55, 59].find(r => /^comm/i.test(jiS(val(PR, 'B' + r)))); I['PRICING!D59'] = cm ? jiNum(val(PR, 'D' + cm)) || 0 : 0;
  // the program's own standing rates must not change a price that was already given
  for (const k of Object.keys(defaults || {})) if (k.includes('!') && !(k in I)) { const [sh, a] = k.split('!'), p = Est.parse(a); I[k] = EST_TEMPLATE.sheets[sh]?.[p.row]?.[p.col] ?? null; }
  I._clad = 1; I._man = { C68: true, C73: true, C74: true, C75: true, F80: true };
  let eng = Est.create(I); const again = () => { eng = Est.create(I); };
  { let ch = false; for (const [r, x] of cold) if (!jiClose(eng.get('SUMMARY', 'F' + r), x.f)) { I['SUMMARY!C' + r] = x.c; ch = true; }
    const st = n('F' + rStrut), got = Number(eng.get('SUMMARY', 'F33')) || 0; if (st && !jiClose(st, got)) { if (got) I['SUMMARY!D33'] = n('D' + rStrut) * st / got; else I['SUMMARY!F33'] = st; ch = true; }
    { const w = n('F' + rAt) - n('F' + rB), g = Number(eng.get('SUMMARY', 'F64')) || 0; if (w && !jiClose(w, g, 0.0005)) { if (g) I['SUMMARY!C64'] = I['SUMMARY!C64'] * w / g; else I['SUMMARY!F64'] = w; ch = true; notes.push(L('عدد الأنكورات اتظبط علشان وزنها يفضل زي الشيت', 'The number of anchors was set so their weight stays as in the sheet')); } }
    for (const r of [43, 45, 46]) if (eng.get('PRICING', 'B' + r) == null && typeof val(PR, 'B' + r) === 'number') { I['PRICING!B' + r] = val(PR, 'B' + r); ch = true; }
    if (ch) again(); }
  const deck = /deck/i.test(jiS(val(PR, 'B55'))), lines = Object.fromEntries(JI_LINES.map(([k, r]) => [k, k === 'deck' && !deck ? 0 : jiNum(val(PR, 'F' + r)) || 0])), total = val(PR, 'D56'), auto = eng.results();
  // the price that was given outside is the price that comes in: where the program's sheet works out another one, the line is marked "edited" as if typed by hand
  const off = JI_LINES.map(([k]) => k).filter(k => !jiClose(auto[k].total, lines[k], 1));
  if (off.length || auto.total == null) { I._over = { lines: Object.fromEntries((auto.total == null ? JI_LINES.map(([k]) => k) : off).map(k => [k, lines[k]])) }; }
  if (!jiClose(Object.values(lines).reduce((a, x) => a + x, 0), total, 1)) { delete I._over; if (!jiClose(auto.total, total, 1)) I._over = { total }; }
  const R = Est.create(I).results(); if (R.total == null) throw new Error(L('الشيت اتقرا بس السعر ما اتحسبش في البرنامج', 'The sheet was read but the program could not work out its price'));
  return { inputs: I, results: R, notes, total, grand: jiNum(val(PR, 'D58')), auto: auto.total, head: { no: txt('C2'), rev: jiNum(s('C3')), location: txt('C4'), client: txt('C5'), project: txt('C6') } };
}

// ---------------------------------------------------------------- the RAFCO quotation in Word ----------------------------------------------------------------
const JI_BLD = [[/^frame type/i, 'frame_type'], [/^width module/i, 'width_module'], [/^width/i, 'width'], [/^roof slope/i, 'roof_slope'], [/^eave height/i, 'eave_height'], [/^length/i, 'length'], [/^bay spacing/i, 'bay_spacing'], [/^minimum thickness/i, 'min_thk'],
  [/^dead load/i, 'dead_load'], [/^collateral/i, 'collateral'], [/^roof live/i, 'live_load'], [/^seismic/i, 'seismic'], [/^wind speed/i, 'wind']];
function jiWord(u8) {
  let xml; try { xml = new PizZip(u8).file('word/document.xml').asText(); } catch (e) { return null; }
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', doc = new DOMParser().parseFromString(xml, 'application/xml'), body = doc.getElementsByTagNameNS(W, 'body')[0]; if (!body) return null;
  const kids = (e, t) => [...e.children].filter(x => x.localName === t), text = p => [...p.getElementsByTagNameNS(W, '*')].map(x => x.localName === 't' ? x.textContent : x.localName === 'br' || x.localName === 'tab' ? (x.localName === 'br' ? '\n' : ' ') : '').join('');
  const cell = c => [...c.getElementsByTagNameNS(W, 'p')].map(text).join('\n').trim(), tabs = [...body.getElementsByTagNameNS(W, 'tbl')].map(t => kids(t, 'tr').map(r => kids(r, 'tc').map(cell)));
  const P = [...body.getElementsByTagNameNS(W, 'p')].filter(p => { for (let e = p.parentElement; e && e !== body; e = e.parentElement) if (e.localName === 'tbl') return false; return true; }).map(p => text(p).replace(/\u00a0/g, ' ').trim()).filter(Boolean);
  const head = tabs.find(t => t.some(r => /^quotation ref/i.test(r[0] || ''))); if (!head) return null;
  const get = re => (head.find(r => re.test(r[0] || ''))?.[1] || '').replace(/^\s*:\s*/, '').trim(), D = {}, put = (k, v) => { if (v) D[k] = v; };
  put('ref', get(/^quotation ref/i)); put('project_title', get(/^project name/i)); put('date', get(/^date/i)); const rev = jiNum(get(/^rev/i));
  const at = re => P.findIndex(x => re.test(x)), after = re => { const i = at(re); return i < 0 ? '' : P[i].replace(re, '').trim(); }, between = (a, b) => { const i = at(a); if (i < 0) return []; const o = []; for (let k = i + 1; k < P.length && !b.test(P[k]); k++) o.push(P[k]); return o; };
  put('client', after(/^To:\s*/)); put('attn', after(/^Attn:\s*/)); put('location', after(/^Project Location:\s*/));
  { const t = between(/^Project:\s*$/, /^Section 1\b|^Section 2\b/).filter(x => !/^Lattice|3D view/i.test(x)); put('scope_title', t[0]); put('scope_subtitle', t[1]); }
  { const f = between(/^Section 2\b/, /^Section 3\b/); const c = f.find(x => /^cold formed/i.test(x)), m = f.filter(x => x !== c && !/^Primary Steel Members/i.test(x)); put('finish_cold', c); put('finish_main', m.join(' ')); }
  const d9 = between(/^Section 9\b/, /^Section 1\d\b|^Building description/i); put('supply_period', (d9.find(x => /^fabrication/i.test(x)) || '').replace(/^[^:]*:\s*/, '')); put('erection_period', (d9.find(x => /^erection/i.test(x)) || '').replace(/^[^:]*:\s*/, ''));
  { const m = /within\s+(.+?)\s+from\b/i.exec(between(/^Section 4\b/, /^Section 5\b/).join(' ')); if (m) D.supply_days = m[1]; }
  put('validity', between(/^Validity of this quotation/i, /^Please feel free/i)[0]);
  const pay = between(/^Payment\s*:/i, /^Validity of this quotation/i), notes = between(/^Section 1[01]\b.*price/i, /^Section 1\d\b/i); if (pay.length) D.payment = pay; if (notes.length) D.notes = notes;
  const pt = tabs.find(t => t.some(r => /^SI No/i.test(r[0] || '') && r.some(c => /price/i.test(c)))); let total = null;
  if (pt) { const items = []; for (const r of pt) { if (/^total\b.*sar|^total \(/i.test(r[0] || '') && total == null && !/with vat/i.test(r[0])) { total = jiNum(r[r.length - 1]); continue; } if (!/^\d+$/.test((r[0] || '').trim()) || r.length < 6) continue;
      const qty = jiNum(r[3]) ?? 1, amount = jiNum(r[5]) ?? 0, u = jiNum(r[4]); items.push({ desc: r[1], unit: r[2], qty, unit_price: u != null && jiClose(u * qty, amount, 0.02) ? u : qty ? amount / qty : amount, amount }); }
    if (items.length) D.items = items; }
  const blds = []; for (const t of tabs) { const m = /building parameters\s*[–-]?\s*(.*)$/i.exec((t[0]?.[0] || '').split('\n')[0]); if (!m) continue; const b = { name: m[1].trim() || 'B' + String(blds.length + 1).padStart(2, '0') };
    for (const r of t) r.forEach((c, i) => { const f = JI_BLD.find(([re]) => re.test(c)); if (f && r[i + 1] && !(f[1] in b)) b[f[1]] = r[i + 1]; }); blds.push(b); }
  if (blds.length) D.buildings = blds;
  return { D, rev, total };
}

// ---------------------------------------------------------------- the RAFCO-Frame inputs ----------------------------------------------------------------
// what the building tab keeps (inputs._rframe). The outside run's number is not kept: the office engine does not know it, so the design is run again from the same inputs
function jiModel(j) {
  j = jiObj(j); const o = jiObj(j.options), src = { ...o, ...j }, F = j.fields || (j.span != null && j.length != null ? j : null); if (!F || typeof F !== 'object') return null;
  const fields = {}; for (const [k, v] of Object.entries(F)) if (/^[\w.-]{1,40}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v)) fields[k] = String(v).slice(0, 500); if (!Object.keys(fields).length) return null;
  const M = { fields }; for (const k of ['buildings', 'openings']) if (jiArr(src[k]).length) M[k] = sqClone(src[k]); for (const k of ['free', 'mezz']) if (src[k] && typeof src[k] === 'object') M[k] = sqClone(src[k]);
  if (typeof src.shared_columns === 'boolean') M.shared_columns = src.shared_columns; M.mode = M.free ? 'free' : 'frame'; M.at = new Date().toISOString();
  return { M, edited: !!o.editor, building: jiS(fields.building), dims: { width: jiNum(fields.span), length: jiNum(fields.length), height: jiNum(fields.eave) } };
}

// ---------------------------------------------------------------- the package ----------------------------------------------------------------
async function jiFiles(list) {   // → { files: {path: Uint8Array}, hash }
  if (list.reduce((a, f) => a + f.size, 0) > JI_MAX) throw new Error(L('الملفات أكبر من 150 ميجا', 'The files are bigger than 150 MB'));
  const files = {}, sums = []; const junk = /(^|\/)(\.|__MACOSX|Thumbs\.db|desktop\.ini|~\$)/i;
  for (const f of list) { const u = new Uint8Array(await f.arrayBuffer()), n = f.webkitRelativePath || f.name; sums.push(jiBase(n) + ':' + await sqHash(u));
    if (/\.zip$/i.test(f.name)) { await loadScript('quote_kit.js'); let e; try { e = window.RafcoQuoteKit.unzip(u); } catch (x) { throw new Error(L(`${f.name}: ملف مضغوط مش سليم`, `${f.name}: not a valid zip`)); } e.forEach(x => { if (!/\/$/.test(x.name) && x.data?.length && !junk.test(x.name)) files[x.name.replace(/\\/g, '/')] = x.data; }); }
    else if (!junk.test(n)) files[n] = u; }
  const ks = Object.keys(files); if (!ks.length) throw new Error(L('مفيش ملفات جوه', 'There are no files inside'));
  if (ks.every(k => k.includes('/')) && new Set(ks.map(k => k.split('/')[0])).size === 1 && !JI_DIR[ks[0].split('/')[0].toLowerCase()]) { const o = {}; ks.forEach(k => { o[k.split('/').slice(1).join('/')] = files[k]; }); return { files: o, hash: await sqHash(sums.sort().join('|')) }; }
  return { files, hash: await sqHash(sums.sort().join('|')) };
}
const jiJson = u => { try { return JSON.parse(new TextDecoder().decode(u).replace(/^\uFEFF/, '')); } catch (e) { return null; } };
function jiFolder(n) { const d = JI_DIR[n.includes('/') ? n.split('/')[0].toLowerCase() : '']; if (d) return d;
  if (/\.(std|anl|dxf|dwg|ifc|step|stp|json)$/i.test(n)) return 'design'; if (/\.xls[xm]?$/i.test(n)) return 'estimation'; return /quot|عرض|commercial/i.test(jiBase(n)) ? 'quotation' : /calc|design|draw|staad|sheet/i.test(jiBase(n)) ? 'design' : 'rfq'; }

async function jiRead(list) {
  const { files, hash } = await jiFiles(list), names = Object.keys(files);
  for (const n of names) if (/(^|\/)project\.json$/.test(n) && jiJson(files[n])?.schema === SQ_SCHEMA) return { salesman: true };
  await needEstLibs(); await loadScript('pizzip.min.js');
  const { data: dv, error } = await S.sb.from('app_settings').select('value').eq('key', 'est_defaults').maybeSingle(); if (error) throw error; const defaults = dv?.value || {};
  let man = null, mn = names.find(n => jiBase(n) === 'rafco_job.json');
  if (mn) { man = jiJson(files[mn]); if (!man || man.schema !== JI_SCHEMA) throw new Error(L(`ملف rafco_job.json مش مكتوب صح (لازم schema يكون ${JI_SCHEMA})`, `rafco_job.json is not valid (its schema must be ${JI_SCHEMA})`)); }
  if (typeof jeTake === 'function') { const e = await jeTake({ files, hash, man, mn }); if (e) return e; }   // design or detailing for a project: job_import_eng.js
  { const cur = jiS(jiObj(man?.quotation).currency).toUpperCase(); if (cur && cur !== 'SAR') throw new Error(L(`أسعار الملف بالـ ${cur}، والبرنامج بيشتغل بالريال بس. حوّلها لريال، واكتب السعر الأصلي وسعر التحويل في الملاحظات`, `The prices are in ${cur}; the program works in SAR only. Convert them, and write the original price and the rate in the notes`)); }
  const M = jiObj(man), J = jiObj(M.job), C = jiObj(M.client), Q = jiObj(M.quotation), state = {}, warn = [], blds = [], say = (n, ok, why) => { state[n] = [ok, why]; };
  const root = mn ? mn.slice(0, -'rafco_job.json'.length) : '', find = n => { const k = root + jiS(n).replace(/^\.?\//, ''); return files[k] ? k : null; };
  // 1) the buildings the manifest names, 2) whatever else is recognised in the files
  const seen = new Set([mn]), auto = (re, base) => { const m = /\bB\d{1,2}\b/i.exec(re) || /(?:^|[_\s-])(B\d{1,2})(?=[_\s.-]|$)/i.exec(base); return m ? (m[1] || m[0]).toUpperCase() : ''; };
  const addSheet = (b, n) => { seen.add(n); try { b.est = jiSheet(files[n], defaults); b.sheet = n; say(n, 1, L('اتقرا كله، وهيتعدل جوه الاستيميشن', 'Read in full; edited in the Estimation')); } catch (e) { say(n, 0, L('مرفق بس', 'attachment only') + ': ' + errText(e)); b.why = errText(e); } };
  const addModel = (b, m, n) => { b.model = m; if (n) { seen.add(n); say(n, 1, L('مدخلات RAFCO-Frame، هتتعدل وتشتغل من جوه البرنامج', 'RAFCO-Frame inputs; edited and run inside the program')); } if (m.edited) warn.push(L('الموديل كان فيه قطاعات متعدلة بإيد في المحرر. دي ما بتتنقلش، والتصميم هيختارها من جديد', 'The model had sections changed by hand in the editor. These do not come along; the design chooses them again')); };
  for (const x of jiArr(M.buildings).map(jiObj)) { const b = { name: jiS(x.name), given: x }, e = jiObj(x.estimate), wbk = jiS(x.workbook || e.workbook);
    if (wbk) { const n = find(wbk); if (n) addSheet(b, n); else warn.push(L(`الشيت ${wbk} مكتوب في الملف ومش موجود`, `The workbook ${wbk} is named but is not there`)); }
    const mf = jiS(typeof x.rframe === 'string' ? x.rframe : ''); if (mf) { const n = find(mf), m = n && jiModel(jiJson(files[n])); if (m) addModel(b, m, n); else warn.push(L(`موديل ${mf} مش موجود أو مش مقروء`, `The model ${mf} is missing or not readable`)); } else if (x.rframe) { const m = jiModel(x.rframe); if (m) addModel(b, m); }
    blds.push(b); }
  const listed = blds.length;
  for (const n of names) { if (seen.has(n) || !/\.xls[xm]$/i.test(n)) continue; if (listed) continue; const b = { name: '' }; addSheet(b, n); if (b.est) { b.name = auto(b.est.head.project, jiBase(n)); blds.push(b); } }
  const models = []; for (const n of names) { if (seen.has(n) || !/\.json$/i.test(n) || jiBase(n) === '_job.json') continue; const m = jiModel(jiJson(files[n])); if (m && !listed) models.push([m, n]); }
  for (const [m, n] of models) { let b = blds.find(x => !x.model && m.building && x.name.toUpperCase() === m.building.toUpperCase()); if (!b) { const free = blds.filter(x => !x.model); b = free.length === 1 && models.length === 1 ? free[0] : null; } if (!b) { b = { name: m.building }; blds.push(b); } addModel(b, m, n); }
  { const used = new Set(); blds.forEach((b, i) => { let k = b.name || 'B' + String(i + 1).padStart(2, '0'), t = k, j = 2; while (used.has(t.toLowerCase())) t = `${k}-${j++}`; used.add(t.toLowerCase()); b.name = t; }); }
  let W = null; for (const n of names) if (/\.docx$/i.test(n)) { const w = jiWord(files[n]); if (w && (!W || (w.rev ?? 0) > (W.rev ?? 0) || (!W.D.items && w.D.items))) { W = { ...w, n }; } }
  if (W) say(W.n, 1, L('بياناته وأسعاره دخلت الكوتيشن، والملف نفسه مرفق', 'Its data and prices fill the quotation; the file itself is attached'));
  const why = n => /\.pdf$/i.test(n) ? L('مرفق بس: الـ PDF بيتقري بالعين، مفيهوش بيانات تتعدل', 'attachment only: a PDF has no data that can be edited') : /\.(std|anl)$/i.test(n) ? L('مرفق: ملف STAAD بيتعمل من جديد من موديل المبنى جوه البرنامج', 'attached: inside the program the STAAD file is made again from the building’s model')
    : /\.(dxf|dwg)$/i.test(n) ? L('مرفق: الرسمة بتتعمل من جديد بعد التصميم جوه البرنامج', 'attached: the drawing is made again after the design inside the program') : L('مرفق', 'attached');
  // files: [{ path, for: 'internal' | 'client' }]: an internal file never lands beside the client's quotation
  const marks = {}; for (const x of jiArr(M.files).map(jiObj)) if (jiS(x.path) && x.for === 'internal') { const k = jiS(x.path).replace(/^\.?\//, ''); marks[k.toLowerCase()] = jiFolder(k) === 'quotation' ? { folder: 'estimation', internal: true } : { internal: true }; }
  const out = names.filter(n => n !== mn).map(n => ({ name: root && n.startsWith(root) ? n.slice(root.length) : n, key: n, size: files[n].length, ok: !!state[n]?.[0], why: state[n]?.[1] || why(n) })).map(f => ({ ...f, folder: jiFolder(f.name), ...jiObj(marks[f.name.toLowerCase()]) }));
  const D = { ...(W?.D || {}) }, qk = [...Object.keys(QT_DEF), 'attn', 'date', 'project_title', 'location', 'ref']; for (const k of qk) if (jiS(Q[k])) D[k] = jiS(Q[k]); if (jiList(Q.notes).length) D.notes = jiList(Q.notes); if (jiList(Q.payment).length) D.payment = jiList(Q.payment);
  if (jiArr(Q.items).length) { D.items = jiArr(Q.items).map(jiObj).map(i => { const qty = jiNum(i.qty) ?? 1, a = jiNum(i.amount), u = jiNum(i.unit_price); return { desc: jiS(i.desc || i.description), unit: jiS(i.unit) || 'No.', qty, unit_price: u ?? (qty ? (a || 0) / qty : 0), amount: a ?? sqR2(qty * (u || 0)) }; }).filter(i => i.desc); }
  if (jiArr(Q.buildings).length) D.buildings = jiArr(Q.buildings).map(jiObj);
  if (/^\d{4}-\d\d-\d\d$/.test(D.date || '')) D.date = dotDate(D.date);
  const opts = jiArr(Q.options).map(jiObj).filter(o => jiS(o.title)).map(o => `Option: ${jiS(o.title)}${jiNum(o.amount) == null ? '' : ` = SAR ${n2(jiNum(o.amount))} excluding VAT`}${jiS(o.text) ? ` (${jiS(o.text)})` : ''}`);
  const h = blds.find(b => b.est)?.est.head || {}, est = blds.reduce((a, b) => a + (b.est?.results.total || 0), 0), agreed = jiNum(Q.agreed_total);
  if (agreed > 0 && D.items) { const sum = hal(D.items.reduce((a, i) => a + nz(i.amount), 0)); if (!jiClose(sum, agreed, 0.05)) warn.push(L(`مجموع بنود الكوتيشن (${n2(sum)}) غير السعر المتفق عليه (${n2(agreed)}). البنود هي اللي هتدخل`, `The quotation's lines add up to ${n2(sum)}, not the agreed price ${n2(agreed)}. The lines come in`)); }
  const qt = D.items ? hal(D.items.reduce((a, i) => a + nz(i.amount), 0)) : agreed > 0 && est ? agreed : null;
  if (W?.total != null && D.items && !jiArr(Q.items).length && !jiClose(qt, W.total, 0.05)) warn.push(L(`مجموع بنود الكوتيشن (${n2(qt)}) مش هو الإجمالي المكتوب فيها (${n2(W.total)})`, `The quotation's lines add up to ${n2(qt)}, but it says ${n2(W.total)}`));
  if (qt != null && est && !jiClose(qt, est, 1)) warn.push(L(`الكوتيشن (${n2(qt)}) غير الاستيميشن (${n2(est)}) بفرق ${n2(qt - est)}. الاتنين هيدخلوا زي ما هما`, `The quotation (${n2(qt)}) differs from the estimate (${n2(est)}) by ${n2(qt - est)}. Both come in as they are`));
  if (!blds.some(b => b.est) && !D.items) warn.push(L('مفيش أسعار مقروءة في الملف: الأوردر هيتفتح بالمرفقات، والتسعير يتعمل من جوه البرنامج', 'No readable prices: the order opens with the attachments and is priced inside the program'));
  if (!blds.some(b => b.model)) warn.push(L('مفيش مدخلات RAFCO-Frame في الملف (job.json): التصميم مش هيبقى قابل للتعديل لحد ما يتعمل من جوه البرنامج', 'No RAFCO-Frame inputs in the file (job.json): the design cannot be edited until it is made inside the program'));
  const DS = jiObj(M.design), by = { 'rafco-frame': 'RAFCO-Frame', staad: 'STAAD', script: L('سكريبت حساب', 'a calculation script'), hand: L('حساب يدوي', 'hand calculation'), none: L('مفيش تصميم، أوزان تقديرية', 'no design, estimated weights') }[jiS(DS.by).toLowerCase()] || jiS(DS.by);
  const told = [...(by ? [L(`التصميم بره: ${by}`, `Design outside: ${by}`) + (typeof DS.staad_run === 'boolean' ? DS.staad_run ? L('، واتشغل على STAAD', ', run in STAAD') : L('، وما اتشغلش على STAAD', ', not run in STAAD') : '')] : []), ...jiArr(M.revisions).map(jiObj).map(x => [x.rev == null ? '' : 'Rev' + revS(jiNum(x.rev) || 0), jiS(x.date), jiS(x.status)].filter(Boolean).join(' — ')).filter(Boolean)];
  const links = jiArr(M.links).map(jiObj).filter(x => /^https:\/\/[^\s]+$/.test(jiS(x.url))).map(x => `${jiS(x.title) || L('لينك', 'Link')}: ${jiS(x.url)}`), assumed = jiList(M.assumed).map(t => L('افتراض محتاج تأكيد العميل', 'Assumed, the client must confirm') + ': ' + t);
  const final = Q.final !== false && !(W?.total != null && D.items && !jiArr(Q.items).length && !jiClose(qt, W.total, 0.05));
  return { hash, files, list: out, opts, final, word_n: W?.n || null, agreed: !D.items && agreed > 0 && est ? agreed : null, gap: !!(agreed > 0 && D.items && !jiClose(qt, agreed, 0.05)), blds, D, est, total: qt ?? (est || null), warn, charter: jiObj(M.charter), history: jiArr(M.history).map(x => (typeof x === 'string' ? x : [x?.date, x?.by, x?.text].map(jiS).filter(Boolean).join(' — '))).filter(Boolean).concat(told).slice(0, 50), open: [...jiList(M.open_points), ...assumed], links,
    job: { no: jiS(J.no) || jiS(D.ref) || h.no || '', rev: jiNum(J.rev) ?? W?.rev ?? h.rev ?? 0, date: /^\d{4}-\d\d-\d\d$/.test(jiS(J.date)) ? jiS(J.date) : '', project: jiS(J.project_name) || jiS(D.project_title) || h.project || '', location: jiS(J.location) || jiS(D.location) || h.location || '', end_user: jiS(J.end_user), engineer: jiS(J.engineer), due: /^\d{4}-\d\d-\d\d$/.test(jiS(J.due_date)) ? jiS(J.due_date) : '', notes: jiS(J.notes), erp_no: /^P\d{4,}/.test(jiS(J.erp_no)) ? jiS(J.erp_no) : '' },
    client: { ...Object.fromEntries(['name_ar', 'vat_no', 'cr_no', 'contact_person', 'phone', 'email', 'city'].map(k => [k, jiS(C[k])]).filter(x => x[1])), name: jiS(C.name) || jiS(D.client) || h.client || '' } };
}

// 09.58.1226 and 09.058.1226 are the same job
const jiNos = no => { const m = /^(\d{1,2})\.(\d{1,4})((?:\.\d+)?)$/.exec(no); if (!m) return [no]; const a = String(+m[1]), b = String(+m[2]); return [...new Set([no, ...[a, a.padStart(2, '0')].flatMap(x => [b, b.padStart(2, '0'), b.padStart(3, '0')].map(y => `${x}.${y}${m[3]}`))])]; };

// ---------------------------------------------------------------- the client ----------------------------------------------------------------
const jiName = s => jiS(s).toLowerCase().normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640\u0300-\u036f]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ')
  .split(' ').filter(w => w && !/^(co|company|ltd|llc|limited|est|establishment|for|and|the|of|al|شركه|موسسه|مؤسسه|المحدوده|ذات|مسيوليه|و)$/.test(w)).join(' ');
function jiClients(c) {   // → { same: client | null, near: [clients] }
  const list = (S.clients || []).filter(x => x.active !== false), dig = s => jiS(s).replace(/\D/g, ''), id = (a, b) => dig(a).length > 5 && dig(a) === dig(b), nm = [c.name, c.name_ar].map(jiName).filter(Boolean), of = x => [x.name, x.name_ar].map(jiName).filter(Boolean);
  const same = list.find(x => id(c.vat_no, x.vat_no) || id(c.cr_no, x.cr_no)) || list.find(x => of(x).some(a => nm.includes(a))) || null;
  const like = (a, b) => { const A = new Set(a.split(' ')), B = new Set(b.split(' ')), k = [...A].filter(w => B.has(w)).length; return k / Math.min(A.size, B.size) >= 0.6 && k / Math.max(A.size, B.size) >= 0.34; };
  return { same, near: list.filter(x => x !== same && of(x).some(a => nm.some(b => like(a, b)))).slice(0, 8) };
}

// ---------------------------------------------------------------- the rows ----------------------------------------------------------------
const jiMm = m => (jiNum(m) ? Math.round(jiNum(m) * 1000).toLocaleString('en-US') : '');
const jiDims = b => { const g = jiObj(b.given), r = b.est?.results, d = b.model?.dims || {}; return { width: jiNum(g.width) || r?.width || d.width || null, length: jiNum(g.length) || r?.length || d.length || null, height: jiNum(g.eave_height) || r?.height || d.height || null }; };
// RAFCO-Frame's "5" for a 30 m building is five bays; the order says 5@6
const jiBays = (v, len) => { const t = jiS(v), k = jiNum(t); return !t || /[@,+]/.test(t) || !k || !len ? t : `${k}@${Math.round(len / k * 1000) / 1000}`; };
function jiCharter(P) {
  const C = newCharter(), G = P.charter, F = P.blds.map(b => b.est?.results), any = F.some(Boolean), on = v => !!v && !/^none$/i.test(String(v)), D = P.D;
  if (any) { C.wp.roof = F.some(x => x && on(x.roof_type)); C.wp.wall = F.some(x => x && on(x.wall_type) && nz(x.wall_m2)); C.scope.installation = F.some(x => nz(x?.erection?.total) > 0); }
  else if (D.items) { const t = D.items.map(i => i.desc).join('\n'); C.wp.roof = /roof/i.test(t); C.wp.wall = /wall/i.test(t); C.scope.installation = /\berection|installation/i.test(t.replace(/excl[^\n]*/gi, '')); }
  for (const k of ['wp', 'scope', 'std']) for (const [a, v] of Object.entries(jiObj(G[k]))) if (a in C[k]) C[k][a] = !!v;
  C.painting = jiS(G.painting) || jiS(D.finish_main) || C.painting; C.notes = jiS(G.notes);
  if (P.blds.length) C.buildings = P.blds.map((b, i) => { const g = { ...jiObj(jiArr(G.buildings)[i]), ...jiObj(b.given) }, d = jiDims(b), q = jiArr(D.buildings).find(x => x.name === b.name) || (P.blds.length === 1 ? jiArr(D.buildings)[0] : null) || {}, f = b.model?.M.fields || {}, r = b.est?.results || {}, clad = v => (on(v) ? String(v) : on(v) === false && b.est ? 'None' : '');
    const o = { ...newCharter().buildings[0], name: b.name, width: jiMm(d.width), length: jiMm(d.length), eave_height: jiMm(d.height) }, put = (k, ...v) => { const x = v.map(jiS).find(Boolean); if (x) o[k] = x; };
    put('main_frames', g.main_frames, q.frame_type); put('width_module', g.width_module, q.width_module); put('roof_slope', g.roof_slope, q.roof_slope, f.slope); put('bay_spacing', g.bay_spacing, jiBays(f.bays, d.length), q.bay_spacing); put('end_frames', g.end_frames, f.endwall); put('roof_cladding', g.roof_cladding, clad(r.roof_type), f.roof); put('wall_cladding', g.wall_cladding, clad(r.wall_type), f.wall);
    for (const k of ['hz_area', 'base_level', 'endwall_cols', 'int_bracing', 'ext_bracing']) put(k, g[k]); return o; });
  else if (jiArr(G.buildings).length) C.buildings = jiArr(G.buildings).map((g, i) => ({ name: `B${String(i + 1).padStart(2, '0')}`, ...Object.fromEntries(CH_BLD.map(([k]) => [k, jiS(jiObj(g)[k])])), ...(jiS(jiObj(g).name) ? { name: jiS(g.name) } : {}) }));
  else C.buildings = [{ name: 'B01', main_frames: 'As per quotation' }];
  // the program's own cladding text (a 5 cm sandwich panel) is for a new order typed by hand: it must not stand on a job whose file didn't say it
  const def = newCharter().buildings[0]; for (const b of C.buildings) for (const [k, w] of [['roof_cladding', 'roof'], ['wall_cladding', 'wall']]) if (!b[k] || b[k] === def[k]) b[k] = C.wp[w] ? 'As per quotation' : 'Not included';
  return C;
}
function jiInputs(P, b, r, client) {   // the same head cells as a building added inside the program (estimation.js seed)
  const d = jiDims(b), I = { ...(b.est?.inputs || {}), 'SUMMARY!C1': today(), 'SUMMARY!C2': r.pcode || r.job_no, 'SUMMARY!C3': P.job.rev || 0, 'SUMMARY!C5': client || '', 'SUMMARY!C6': `${r.project_name || ''} - ${b.name}` };
  const locs = EST_TEMPLATE.sheets.SUMMARY.slice(21, 31).map(x => x[11]).filter(Boolean), loc = locs.find(l => String(r.location || '').toLowerCase().includes(String(l).toLowerCase())); if (loc) I['SUMMARY!C4'] = loc;
  if (!b.est) for (const [a, v] of [['B8', d.width], ['B9', d.length], ['B10', d.height]]) if (v) I['SUMMARY!' + a] = v;
  if (b.model) { const M = sqClone(b.model.M); if ('job' in M.fields) M.fields.job = r.pcode || r.job_no; I._rframe = M; }
  return I;
}
function jiQuote(P, r, client, blds, ests, rev) {
  S._impQ = null; const W = P.D, D = buildQuoteDraft(r, client, blds, ests, null, rev);
  for (const k of [...Object.keys(QT_DEF), 'attn', 'project_title', 'location', 'date', 'notes', 'payment']) if (W[k] && W[k].length) D[k] = sqClone(W[k]);
  D.ref = P.fresh ? r.pcode : W.ref || P.outNo || D.ref;   // a number that belongs to another order is not printed
  if (W.items) D.items = sqClone(W.items);
  else for (const k of ['roof', 'wall']) { const i = D.items.find(x => x._k === k), t = ests.reduce((x, e) => x + nz(e.results?.[k]?.total), 0); if (i && t && i.qty) { i.amount = t; i.unit_price = t / i.qty; } }   // whole m2 in the text, the given price in the amount
  if (P.agreed && !W.items) { const p = D.items.filter(i => nz(i.amount)), sum = p.reduce((a, i) => a + nz(i.amount), 0); let left = hal(P.agreed); p.forEach((i, k) => { i.amount = k === p.length - 1 ? hal(left) : hal(i.amount * P.agreed / sum); left -= i.amount; i.unit_price = i.qty ? i.amount / i.qty : i.amount; }); }   // the agreed price, shared over the lines
  if (P.opts?.length) D.notes = [...(D.notes || []), ...P.opts];
  if (W.buildings) W.buildings.forEach((q, i) => { let b = D.buildings.find(x => x.name === q.name) || (W.buildings.length === D.buildings.length ? D.buildings[i] : null); if (!b) { b = { ...QT_BLD, name: q.name, width: '', length: '', eave_height: '', width_module: '', bay_spacing: '' }; D.buildings.push(b); }
    for (const [k, v] of Object.entries(q)) if (k !== 'name' && jiS(v) && (k in QT_BLD || ['width', 'length', 'eave_height', 'width_module', 'bay_spacing'].includes(k))) b[k] = jiS(v); });
  else if (P.word && !blds.some(b => b.length)) D.buildings = [];
  return D;
}
const jiRec = P => ({ v: 1, hash: P.hash, no: P.outNo, at: new Date().toISOString(), by: myName(), files: P.list.map(f => ({ ...(f.internal ? { internal: true } : {}), name: f.name, folder: f.folder, size: f.size, ok: f.ok, why: f.why, path: null })) });

// sends what is not up yet; each finished file is recorded at once, so choosing the same file again continues
async function jiUpload(r, store, P, say) {
  const todo = store.rec.files.filter(f => !f.path); let k = 0;
  for (const f of todo) { const src = P.list.find(x => x.name === f.name); if (!src) continue; k++; say(`${L('بيرفع', 'Uploading')} ${k} / ${todo.length}: ${f.name}`);
    const file = new File([P.files[src.key]], f.name.split('/').slice(JI_DIR[f.name.split('/')[0].toLowerCase()] ? 1 : 0).join(' - '), { type: mimeOf(jiBase(f.name), '') || 'application/octet-stream' });
    f.path = (await attachFiles(r.pcode, f.folder, [file], { kind: f.folder === 'rfq' ? 'client' : 'imported' }))[0]; await store.save(); }
}
function jiStore(r, doc) { return doc ? { rec: doc.data._imp, save: async () => { const { error } = await S.sb.from('quote_docs').update({ data: doc.data }).eq('id', doc.id); if (error) throw error; } }
  : { rec: r.charter._imp, save: async () => { const { error } = await S.sb.from('rfqs').update({ charter: r.charter }).eq('id', r.id); if (error) throw error; } }; }

// a finished price: a quotation with its price, and the client's own copy of it (Word, PDF or both) in the file. Then the order comes in as Estimation leaves it after
// "issue the quotation": waiting for the CEO. Anything unclear (which copy is the client's, a price that doesn't add up, "final": false) stays "being priced"
function jiReady(P) {
  if (!P.D.items && !P.agreed || !(P.total > 0) || P.gap || P.final === false) return null;
  const own = P.list.filter(f => f.folder === 'quotation' && !f.internal), stem = f => jiBase(f.name).replace(/\.\w+$/, '').toLowerCase(), ar = f => /arabic|عرب|[_\-\s]ar(?=[_\-\s.]|$)/i.test(jiBase(f.name));
  const of = re => { const l = own.filter(f => re.test(f.name)), k = l.filter(f => /quot|عرض|offer/i.test(jiBase(f.name))), a = k.length ? k : l, en = a.filter(f => !ar(f)); return en.length ? en : a; };
  const ws = of(/\.docx$/i), ps = of(/\.pdf$/i), word = ws.find(f => f.key === P.word_n) || (ws.length === 1 ? ws[0] : null); if (ws.length && !word) return null;
  const pdf = word ? ps.find(f => stem(f) === stem(word)) || null : ps.length === 1 ? ps[0] : null;   // a PDF with another name beside the Word may be another offer: the program makes the PDF from the Word
  return word || pdf ? { word: word?.name || null, pdf: pdf?.name || null } : null;
}
// after every file is up: the same steps as "issue the quotation" (quote.js), with the attached copy as the client's. Never approves, whoever imports
async function jiPriced(r, doc, P) {
  const k = doc && jiReady(P), at = n => (n && doc.data._imp.files.find(f => f.name === n)?.path) || null; if (!k || ['won', 'lost', 'cancelled', 'contract_review'].includes(r.status)) return false;
  const w = at(k.word), p = at(k.pdf); if ((k.word && !w) || (k.pdf && !p)) return false;
  const { data, error } = await S.sb.from('quote_docs').update({ docx_path: w, pdf_path: p, released_at: new Date().toISOString() }).eq('id', doc.id).is('released_at', null).select('id'); if (error) throw error; if (!data?.length) return false;
  { const { error: e } = await S.sb.from('quote_docs').update({ status: 'superseded' }).eq('rfq_id', r.id).lt('rev', doc.rev).in('status', ['draft', 'sent']); if (e) throw e; }
  { const { error: e } = await S.sb.from('rfqs').update({ status: 'quote_review' }).eq('id', r.id); if (e) throw e; }
  await logEvent(r, 'note', L(`الكوتيشن Rev${revS(doc.rev)} متسعرة بره البرنامج — مستنية اعتماد المدير. نسخة العميل هي الملف المرفق`, `Quotation Rev${revS(doc.rev)} was priced outside the program — waiting for the CEO approval. The client's copy is the attached file`));
  if (S.profile?.role !== 'admin' && typeof notify === 'function') await notify('ceo', `📄 ${r.pcode}: عرض سعر Rev${revS(doc.rev)} دخل متسعر من بره — مستني اعتمادك`, { project_no: r.pcode, kind: 'rfq_c', ref: r.id });
  return true;
}

// writes everything as drafts; on failure takes back what it opened. target: null = new order, or the order that gets a new revision
async function jiWrite(P, target, say) {
  const undo = [], add = async (t, row) => { const { data, error } = await S.sb.from(t).insert(row).select().single(); if (error) throw error; undo.push([t, data.id]); return data; };
  const chk = q => q.then(({ data, error }) => { if (error) throw error; return data; });
  try {
    let cl, r; say(L('بيسجّل البيانات…', 'Saving…'));
    if (target) { r = target; cl = (S.clients || []).find(c => c.id === r.client_id) || {}; }
    else {
      if (P.job.no) { const hit = await chk(S.sb.from('rfqs').select('id,pcode').eq('job_no', P.job.no)); if (hit.length) throw new Error(L(`رقم ${P.job.no} اتسجل دلوقتي على ${hit[0].pcode}. اختار الملف تاني`, `${P.job.no} was just taken by ${hit[0].pcode}. Choose the file again`)); }
      cl = P.clientId === 'new' ? await add('clients', { ...P.client, name: P.client.name.trim(), ...(P.client.contact_person || !P.D.attn ? {} : { contact_person: P.D.attn }) }) : (S.clients || []).find(c => String(c.id) === String(P.clientId)); if (!cl) throw new Error(L('اختار العميل', 'Choose the client'));
      const C = jiCharter(P), J = P.job; const hasQ = P.blds.some(b => b.est) || P.D.items; if (!hasQ) C._imp = jiRec(P);
      r = await add('rfqs', { ...(J.no ? { job_no: J.no } : {}), ...(P.pcode ? { pcode: P.pcode } : {}), client_id: cl.id, project_name: J.project, location: J.location, received_date: J.date || today(), due_date: J.due || null, engineer: J.engineer || null, end_user: J.end_user || null, charter: C,
        scope: [C.wp.steel && 'Steel Skeleton', C.wp.roof && 'Roof cladding', C.wp.wall && 'Wall cladding'].filter(Boolean).join(' + '), source: 'Outside quotation', notes: [J.notes, P.open.length && L('نقط مفتوحة', 'Open points') + ':\n- ' + P.open.join('\n- '), P.links?.length && P.links.join('\n')].filter(Boolean).join('\n\n') || null, status: 'estimating' });
      if (!r.pcode) r = { ...r, ...(await chk(S.sb.from('rfqs').select('*').eq('id', r.id).single())) };
    }
    const ebs = [], ests = [];
    for (const [i, b] of P.blds.entries()) {
      const c = jiCharter(P).buildings[i], eb = { rfq_id: r.id, name: b.name, sort: i, width: mmToM(c.width), length: mmToM(c.length), eave_height: mmToM(c.eave_height), spans: c.width_module, bay_spacing: c.bay_spacing, roof_slope: c.roof_slope, frame_type: c.main_frames, end_walls: c.wall_cladding, side_walls: c.wall_cladding };
      { const g = jiObj(b.given), B = jiObj(g.design_basis), put = (k, v) => { if (jiS(v)) eb[k] = jiS(v); }; for (const k of ['dead_load', 'live_load', 'collateral', 'wind_speed']) put(k, B[k]); put('crane', g.crane);
        put('notes', [jiS(g.notes), ['code', 'exposure', 'seismic', 'snow', 'mezzanine_load'].filter(k => jiS(B[k])).map(k => `${k.replace('_', ' ')}: ${jiS(B[k])}`).join(', ')].filter(Boolean).join('\n')); }
      ebs.push(target ? eb : await add('est_buildings', eb));
      if (!b.est && !b.model) continue; const I = jiInputs(P, b, r, cl.name), e = { rfq_id: r.id, building: b.name, inputs: I, results: Est.create(b.est ? I : { ...P.defaults, ...I }).results() };
      if (target) { if (b.est) ests.push(e); } else { const row = await add('estimations', e); if (b.est) ests.push(row); }
    }
    let doc = null;
    if (ests.length || P.D.items) { const D = jiQuote(P, r, cl, ebs, ests, P.job.rev); D._imp = { ...jiRec(P), est: P.est || null };
      doc = await add('quote_docs', { rfq_id: r.id, rev: P.job.rev, status: 'draft', updated_at: new Date().toISOString(), total: hal((D.items || []).reduce((a, i) => a + nz(i.amount), 0)), data: D }); }
    const ev = async t => { const { error } = await logEvent(r, 'note', t); if (error) throw error; };
    await ev(`📦 ${L('تسعيرة اتعملت بره البرنامج واتستوردت', 'Priced outside the program and imported')}${P.outNo ? ' — ' + P.outNo : ''} Rev${revS(P.job.rev)} — ${myName()}`);
    for (const t of P.history) await ev(`🕘 ${L('حصل بره البرنامج (للعلم، مش اعتماد)', 'Outside the program (for information, not an approval)')}: ${t.slice(0, 500)}`);
    if (cl && P.clientId === 'new' && !target) reloadClients().catch(() => {});
    return { r, doc };
  } catch (e) {
    // the server answers "done" with no rows when a person may not delete a row (the Estimation head: orders and clients), so the deleted rows are asked for
    const left = []; for (const [t, id] of undo.reverse()) { const { data, error } = await S.sb.from(t).delete().eq('id', id).select('id').then(x => x, x => ({ error: x })); if (!error && data?.length) continue;
      if (t === 'rfqs') { const o = (await S.sb.from(t).select('pcode').eq('id', id).maybeSingle().then(x => x, () => ({}))).data; await S.sb.from(t).update({ status: 'cancelled', job_no: o?.pcode, notes: L('استيراد ما كملش', 'Import not finished') }).eq('id', id).then(x => x, () => {}); left.push(L(`الأوردر ${o?.pcode || ''} (بقى ملغي)`, `order ${o?.pcode || ''} (now cancelled)`)); }   // its outside number is free again
      else left.push(t === 'clients' ? L('العميل الجديد (متسجل، والملف هيتربط بيه المرة الجاية)', 'the new client (registered; the file links to it next time)') : t); }
    if (left.length) e = new Error(errText(e) + ' — ' + L('وفيه حاجات ما عرفناش نشيلها', 'and some of it could not be taken back') + ': ' + left.join('، ')); throw e;
  }
}

// ---------------------------------------------------------------- the window ----------------------------------------------------------------
function jiImport() {
  if (!sqCanEdit()) return toast(L('الاستيراد للاستيميشن بس', 'Import is for Estimation only'), true);
  let P = null, target = null, resume = null, clash = null, busy = false, turn = 0;
  const m = modal({ wide: true, title: '📦 ' + L('استورد تسعيرة جاهزة', 'Import a ready quotation'), foot: `<button class="btn green" id="ji-go" disabled>${L('تمام، اعمل الأوردر', 'Confirm and create the order')}</button><span class="muted" id="ji-miss"></span>`,
    body: `<p>${L('اختار الملف المجمّع (ZIP)، أو اختار ملفات التسعيرة كلها مع بعض: شيت الاستيميشن، الكوتيشن Word، وملف job.json بتاع RAFCO-Frame. مفيش حاجة هتتسجل قبل ما تراجع وتأكد.', 'Choose the one file (ZIP), or all the files of the quotation together: the estimate workbook, the Word quotation and RAFCO-Frame’s job.json. Nothing is saved before you review and confirm.')}</p><input type="file" id="ji-f" multiple><div id="ji-st" style="margin-top:12px"></div>` });
  if (can.admin()) { const a = document.createElement('span'); a.className = 'link'; a.id = 'ji-key'; a.textContent = '🔑 ' + L('مفتاح الإدخال من الشات', 'Key for importing from the chat'); a.onclick = jiKey; m.el.querySelector('#ji-st').before(a); }
  const st = h => { $('#ji-st', m.el).innerHTML = h; }, go = $('#ji-go', m.el), v = id => ($('#' + id, m.el)?.value || '').trim(), err = t => st(`<div class="msg err" id="ji-err">✖ ${esc(t)}</div>`);
  const look = async no => { for (const [c, v] of [['job_no', jiNos(no)], ['pcode', [no, P?.job.erp_no].filter(Boolean)]]) { const { data, error } = await S.sb.from('rfqs').select('*').in(c, v); if (error) throw error; if (data[0]) return data.find(x => x[c] === no) || data[0]; } const { data, error } = await S.sb.from('projects').select('project_no,name').eq('project_no', no).maybeSingle(); if (error) throw error; return data ? { project: true, pcode: data.project_no, project_name: data.name } : null; };
  const miss = () => { const o = []; if (!P) return ['']; if (!v('ji-proj') && !target) o.push(L('اسم المشروع', 'project name')); if (!v('ji-loc') && !target) o.push(L('الموقع', 'location')); if (!target && !v('ji-cl')) o.push(L('العميل', 'client')); if (!target && v('ji-cl') === 'new' && !v('ji-cn')) o.push(L('اسم العميل الجديد', 'new client’s name')); if (clash && !$('[name=ji-c]:checked', m.el)) o.push(L('هنعمل إيه في الرقم المكرر', 'what to do about the number')); return o; };
  const ready = () => { const o = miss(); go.disabled = busy || !P || !!o.length; $('#ji-miss', m.el).textContent = P && o.length ? L('ناقص: ', 'Missing: ') + o.join('، ') : ''; };
  const number = async () => {   // the number line under the field, and the choice when it is taken
    const my = ++turn, no = v('ji-no').replace(/["\\,()]/g, ''), box = $('#ji-nb', m.el); clash = target = null; go.disabled = true; box.innerHTML = `<div class="loading">…</div>`; const x = no || P.job.erp_no ? await look(no) : null; if (my !== turn || !P) return;
    P.job.no = P.outNo = no; P.fresh = false; P.pcode = /^P\d{4,}$/.test(no) && !x ? no : null; $('#ji-new', m.el).style.display = '';
    if (!x) box.innerHTML = `<div class="muted">${no ? P.pcode ? L(`الأوردر هياخد نفس الرقم ${no}`, `The order takes the same number, ${no}`) : L(`الرقم ${esc(no)} فاضي وهيتسجل على الأوردر، والبرنامج هيديله كمان رقم P من عنده`, `${esc(no)} is free and is kept on the order; the program also gives its own P number`) : L('من غير رقم خارجي: البرنامج هيدي رقم من عنده', 'No outside number: the program gives its own')}</div>`;
    else { clash = x; const add = !x.project && !['won', 'lost', 'cancelled'].includes(x.status); let rv = P.rev0;
      if (add) { const { data, error } = await S.sb.from('quote_docs').select('rev').eq('rfq_id', x.id); if (error) throw error; if (my !== turn) return; const used = data.map(d => Number(d.rev)); if (used.includes(rv)) rv = Math.max(...used) + 1; }
      box.innerHTML = `<div class="msg wait" id="ji-clash">⚠ ${L(`الرقم ${esc(no || x.pcode)} مستخدم قبل كده: ${esc(x.pcode)}${x.job_no && x.job_no !== no && x.job_no !== x.pcode ? ' (' + esc(x.job_no) + ')' : ''} — ${esc(x.project_name || '')}. مش هنكتب فوقه. اختار:`, `${esc(no || x.pcode)} is already used: ${esc(x.pcode)}${x.job_no && x.job_no !== no && x.job_no !== x.pcode ? ' (' + esc(x.job_no) + ')' : ''} — ${esc(x.project_name || '')}. It is not overwritten. Choose:`)}
        <label class="chk" style="display:block"><input type="radio" name="ji-c" value="new"> ${L('ده شغل تاني: افتح أوردر جديد برقم جديد من البرنامج', 'Another job: open a new order with a new number from the program')}</label>
        ${add && P.total != null ? `<label class="chk" style="display:block"><input type="radio" name="ji-c" value="rev"> ${L(`نفس الشغل: ضيف الكوتيشن كريفيجن Rev${revS(rv)} على ${esc(x.pcode)} (الاستيميشن والتصميم اللي هناك ما بيتغيروش، والملفات بتتحفظ مرفقات)`, `The same job: add the quotation as Rev${revS(rv)} on ${esc(x.pcode)} (its estimate and design stay as they are; the files are attached)`)}</label>` : ''}</div>`;
      $$('[name=ji-c]', box).forEach(i => i.onchange = () => { target = i.value === 'rev' ? x : null; P.job.no = ''; P.fresh = !target; P.job.rev = target ? rv : P.rev0; $('#ji-new', m.el).style.display = target ? 'none' : ''; go.textContent = target ? L('تمام، ضيف الريفيجن', 'Confirm and add the revision') : L('تمام، اعمل الأوردر', 'Confirm and create the order'); ready(); }); }
    go.textContent = L('تمام، اعمل الأوردر', 'Confirm and create the order'); P.job.rev = P.rev0; ready(); };
  const show = () => {
    const k = jiClients(P.client), J = P.job, pill = (ok, t) => `<span class="pill ${ok ? 'in' : 'gray'}">${t}</span>`, ed = L('يتعدل جوه البرنامج', 'editable inside'), at = L('مرفق', 'attachment');
    const cand = k.same ? '' : k.near.length ? `<div class="msg wait" id="ji-near">${L('فيه عميل متسجل باسم قريب. اختاره لو هو نفسه، أو اختار "عميل جديد"', 'A client with a similar name exists. Choose it if it is the same one, or choose "New client"')}: <b>${k.near.map(c => esc(c.name)).join('، ')}</b></div>` : '';
    st(`<div id="ji-new"><h3 class="sec">${L('العميل والأوردر', 'Client and order')}</h3><div class="form-grid">
        <div class="field span2"><label>${L('العميل', 'Client')} *</label><select id="ji-cl"><option value="">${L('— اختار —', '— choose —')}</option><option value="new">+ ${L('عميل جديد', 'New client')}</option>${k.near.length ? `<optgroup label="${L('أسماء قريبة', 'Similar names')}">${k.near.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</optgroup>` : ''}<optgroup label="${L('كل العملاء', 'All clients')}">${clientOptions(k.same?.id).replace('<option value=""></option>', '')}</optgroup></select>${k.same ? `<div class="muted" id="ji-same">✔ ${L('العميل متسجل قبل كده، والأوردر هيتربط بيه', 'Already registered; the order is linked to them')}</div>` : ''}</div>
        <div class="field span2" id="ji-cnf"><label>${L('اسم العميل الجديد', 'New client’s name')} *</label><input id="ji-cn" value="${esc(P.client.name)}"></div>
        <div class="field span2"><label>${L('اسم المشروع', 'Project name')} *</label><input id="ji-proj" value="${esc(J.project)}"></div><div class="field"><label>${L('الموقع', 'Location')} *</label><input id="ji-loc" value="${esc(J.location)}"></div></div>${cand}</div>
      <div class="form-grid"><div class="field"><label>${L('رقم التسعيرة بره', 'Outside quotation no.')}</label><input id="ji-no" class="ltr" value="${esc(J.no)}"></div></div><div id="ji-nb"></div>
      ${P.blds.length ? `<h3 class="sec">${L('المباني', 'Buildings')}</h3><div class="tbl-wrap"><table class="lines" id="ji-b"><thead><tr><th>${L('المبنى', 'Building')}</th><th>${L('المقاس م', 'Size m')}</th><th>${L('الوزن t', 'Weight t')}</th><th>${L('قبل الضريبة', 'Before VAT')}</th><th>${L('الاستيميشن', 'Estimate')}</th><th>RAFCO-Frame</th></tr></thead><tbody>
        ${P.blds.map(b => { const d = jiDims(b), r = b.est?.results; return `<tr><td class="ltr"><b>${esc(b.name)}</b></td><td class="ltr">${[d.width, d.length, d.height].map(x => (x ? fmt(x, 2) : '؟')).join(' × ')}</td><td class="num">${r ? fmt(r.tonnage, 2) : ''}</td><td class="num">${r ? n2(r.total) : ''}</td><td>${b.est ? pill(1, ed) : pill(0, b.sheet || b.why ? at : L('مش موجود', 'none'))}</td><td>${b.model ? pill(1, ed) : pill(0, L('مش موجود', 'none'))}</td></tr>
          ${r && !jiClose(b.est.auto, b.est.total, 1) ? `<tr><td colspan="6" class="muted">⚠ ${b.est.auto == null ? L('شيت البرنامج ما قدرش يحسب السعر ده لوحده', 'The program’s sheet cannot work out this price by itself') : L(`شيت البرنامج بيحسبها ${n2(b.est.auto)}`, `The program’s sheet gives ${n2(b.est.auto)}`)}. ${L(`سعرك ${n2(b.est.total)} هيفضل زي ما هو، ومتعلّم عليه "معدّل"`, `Your price ${n2(b.est.total)} stays, marked "edited"`)}</td></tr>` : ''}${(b.est?.notes || []).length ? `<tr><td colspan="6"><details class="muted"><summary>${L('اتظبط في القراية', 'Adjusted while reading')} (${b.est.notes.length})</summary>${b.est.notes.map(esc).join('<br>')}</details></td></tr>` : ''}`; }).join('')}</tbody></table></div>` : ''}
      ${P.total != null ? `<h3 class="sec">${L('الكوتيشن', 'Quotation')}</h3><table class="res" id="ji-q"><tr><td>Rev</td><td class="ltr">${revS(P.rev0)}</td></tr>${P.D.items ? P.D.items.map(i => `<tr><td class="ltr" style="text-align:start">${esc(i.desc.split('\n')[0].slice(0, 110))}</td><td class="num">${n2(i.amount)}</td></tr>`).join('') : ''}<tr class="t"><td>${L('قبل الضريبة', 'Before VAT')}</td><td class="num" id="ji-t">${n2(P.total)}</td></tr><tr class="t"><td>${L('شامل الضريبة', 'With VAT')}</td><td class="num">${n2(hal(P.total + hal(P.total * 0.15)))}</td></tr></table>` : ''}
      ${P.warn.length ? `<div class="msg wait" id="ji-warn">${P.warn.map(w => '⚠ ' + esc(w)).join('<br>')}</div>` : ''}${P.open.length ? `<div class="msg wait">☑ ${L('نقط مفتوحة هتتكتب في ملاحظات الأوردر', 'Open points, written in the order’s notes')}:<br>${P.open.map(esc).join('<br>')}</div>` : ''}${P.history.length ? `<div class="msg in" id="ji-hist">🕘 ${L('هيتكتب في التاريخ للعلم بس، ومش بيعتمد حاجة في البرنامج', 'Written in the history for information only; it approves nothing here')}:<br>${P.history.map(esc).join('<br>')}</div>` : ''}
      <h3 class="sec">${L('الملفات', 'Files')} (${P.list.length})</h3><div class="tbl-wrap" style="max-height:260px;overflow:auto"><table class="lines" id="ji-fl"><tbody>${P.list.map(f => `<tr><td class="ltr" style="text-align:start">${esc(f.name)}</td><td>${L(...JI_FOLDER[f.folder])}</td><td>${pill(f.ok, f.ok ? ed : at)}</td><td class="muted">${esc(f.why)}</td></tr>`).join('')}</tbody></table></div>
      <div class="msg in" id="ji-as">${jiReady(P) ? L(`التسعيرة خلصانة: الأوردر هيدخل بحالة "${RFQ_ST.quote_review}"، ونسخة العميل هي: `, 'The price is finished: the order comes in as "waiting for the CEO approval", and the client’s copy is: ') + `<span class="ltr">${Object.values(jiReady(P)).filter(Boolean).map(n => esc(jiBase(n))).join(' + ')}</span>. ` + L('مفيش حاجة بتتعتمد لوحدها.', 'Nothing is approved by itself.') : L('كله هيدخل مسودة: مفيش استيميشن هيتعتمد ولا كوتيشن هتصدر لوحدها.', 'Everything comes in as a draft: no estimate is approved and no quotation is released by itself.')}</div>`);
    const sel = $('#ji-cl', m.el), nf = () => { $('#ji-cnf', m.el).style.display = sel.value === 'new' ? '' : 'none'; ready(); }; if (!k.same && !k.near.length) sel.value = 'new'; sel.onchange = nf; nf();
    ['ji-cn', 'ji-proj', 'ji-loc'].forEach(i => { $('#' + i, m.el).oninput = ready; }); $('#ji-no', m.el).onchange = () => number().catch(e => err(errText(e))); return number();
  };
  $('#ji-f', m.el).onchange = async e => {
    const fs = [...e.target.files], my = ++turn; P = target = resume = clash = null; ready(); if (!fs.length) return st(''); st(`<div class="loading">${L('بيقرا الملف…', 'Reading the file…')}</div>`);
    try {
      const x = await jiRead(fs); if (my !== turn) return;
      if (x.eng) { m.close(); return jeImport(x); }
      if (x.salesman) { m.close(); sqImport(); const f = $('#sq-f'), d = new DataTransfer(); d.items.add(fs[0]); f.files = d.files; return f.dispatchEvent(new Event('change')); }
      const one = q => q.then(({ data, error }) => { if (error) throw error; return data?.[0] || null; }); let d = await one(S.sb.from('quote_docs').select('*').eq('data->_imp->>hash', x.hash).limit(1)), r = d ? await one(S.sb.from('rfqs').select('*').eq('id', d.rfq_id)) : await one(S.sb.from('rfqs').select('*').eq('charter->_imp->>hash', x.hash).limit(1)); if (my !== turn) return;
      if (r) { const s0 = jiStore(r, d); if (s0.rec.files.every(f => f.path)) return st(`<div class="msg err" id="ji-err">✖ ${L(`الملف ده دخل قبل كده على ${esc(r.pcode)}.`, `This file is already in, on ${esc(r.pcode)}.`)}</div>`);
        P = x; resume = { r, doc: d }; go.textContent = L('كمّل الرفع', 'Continue the upload'); go.disabled = false; return st(`<div class="msg wait" id="ji-res">${L(`الملف ده دخل على ${esc(r.pcode)}، بس ${s0.rec.files.filter(f => !f.path).length} ملف ما اترفعوش. هنكمّل الباقي بس.`, `This file is in on ${esc(r.pcode)}, but ${s0.rec.files.filter(f => !f.path).length} files were not uploaded. Only these are sent.`)}</div>`); }
      if (!sqCanCreate()) return err(L('فتح أوردر جديد لرئيس الاستيميشن أو المدير بس', 'Only the Estimation head or the CEO can open a new order'));
      await reloadClients(); if (my !== turn) return; P = x; P.word = x.list.some(f => f.ok && /\.docx$/i.test(f.name)); P.rev0 = Math.max(0, Math.round(x.job.rev || 0)); P.job.rev = P.rev0; await show();
    } catch (er) { if (my === turn) err(errText(er)); }
  };
  // the click handler returns nothing: the program's one-press guard (app.js) would leave a button locked that is already locked here
  go.onclick = () => { run(); };
  async function run() {
    if (busy || !P || (!resume && miss().length)) return; busy = true; go.disabled = true; $('#ji-f', m.el).disabled = true; const say = t => { $('#ji-miss', m.el).textContent = t; };
    try {
      let x = resume;
      if (!x) { P.clientId = v('ji-cl'); P.job.project = v('ji-proj'); P.job.location = v('ji-loc'); if (P.clientId === 'new') { P.client.name = v('ji-cn'); await reloadClients(); const k = jiClients(P.client); if (k.same && !target) { $('#ji-cl', m.el).innerHTML = `<option value="new"></option>${clientOptions(k.same.id).replace('<option value=""></option>', '')}`; $('#ji-cnf', m.el).style.display = 'none'; throw new Error(L(`العميل "${k.same.name}" متسجل قبل كده. اخترناه بدل ما يتكرر، راجعه وأكد تاني`, `"${k.same.name}" is already registered. It is chosen instead of a duplicate; check it and confirm again`)); } }
        P.defaults = (await S.sb.from('app_settings').select('value').eq('key', 'est_defaults').maybeSingle()).data?.value || {}; x = await jiWrite(P, target, say); resume = x; }
      let left = null, late = null; try { await jiUpload(x.r, jiStore(x.r, x.doc), P, say); } catch (e) { left = e; }
      if (!left) try { await jiPriced(x.r, x.doc, P); } catch (e) { late = e; }
      m.close(); refreshInbox(); S.page = 'estim'; await openRfq(x.r.id, target ? 'quotes' : 'est');
      if (left) fail(new Error(L('البيانات دخلت، بس رفع الملفات ما كملش. اختار نفس الملف تاني وهيكمّل الباقي', 'The data is in, but the upload did not finish. Choose the same file again to continue') + ' (' + errText(left) + ')')); else if (late) fail(new Error(L('الأوردر دخل بكل ملفاته، بس حالته فضلت "جاري التسعير". أصدر الكوتيشن من شاشتها', 'The order is in with all its files, but it still says "being priced". Issue the quotation from its screen') + ' (' + errText(late) + ')')); else toast(L(`✔ الأوردر جاهز: ${x.r.pcode}`, `✔ The order is ready: ${x.r.pcode}`));
    } catch (e) { busy = false; $('#ji-f', m.el).disabled = false; say(''); fail(e); ready(); $('#ji-miss', m.el).textContent = '✖ ' + (/متسجل قبل كده|already registered|ما عرفناش نشيلها|could not be taken back/.test(errText(e)) ? '' : L('ما دخلش حاجة: ', 'Nothing was imported: ')) + errText(e); }
  }
}

// the key that lets Claude put a file sent in the chat into the program (33_import_from_chat.sql). Shown once; the server keeps only its fingerprint
async function jiKey() {
  const rpc = f => S.sb.rpc(f).then(({ data, error }) => { if (error) throw error; return data; }); let i; try { i = await rpc('import_key_info'); } catch (e) { return fail(e); }
  const m = modal({ title: '🔑 ' + L('مفتاح الإدخال من الشات', 'Key for importing from the chat'), body: `<p>${L('بيخلي Claude يدخل التسعيرة اللي بتبعتها في الشات من غير ما تفتح البرنامج. بيفتح أوردر ومسودات بس، وما يقدرش يعتمد أو يمسح أو يغيّر حاجة موجودة.', 'It lets Claude enter a quotation you send in the chat without opening the program. It opens an order and drafts only; it cannot approve, delete or change anything that exists.')}</p>
      <p id="jk-i">${i ? L(`فيه مفتاح شغال من ${esc(String(i.made_at).slice(0, 10))}، ودخّل ${i.uses} مرة${i.last_used ? '، آخرها ' + esc(String(i.last_used).slice(0, 10)) : ''}.`, `A key is on since ${esc(String(i.made_at).slice(0, 10))}; used ${i.uses} times.`) : L('مفيش مفتاح شغال.', 'No key is on.')}</p><div id="jk-k"></div>`,
    foot: `<button class="btn green" id="jk-new">${i ? L('اعمل مفتاح جديد (القديم يقف)', 'Make a new key (the old one stops)') : L('اعمل مفتاح', 'Make a key')}</button>${i ? `<button class="btn red" id="jk-off">${L('اقفل المفتاح', 'Switch it off')}</button>` : ''}` });
  $('#jk-new', m.el).onclick = async () => { try { const k = await rpc('import_key_new'); $('#jk-i', m.el).textContent = ''; $('#jk-new', m.el).remove(); $('#jk-off', m.el)?.remove();
    $('#jk-k', m.el).innerHTML = `<div class="msg wait">${L('انسخه دلوقتي: مش هيظهر تاني. حطه في إعدادات بيئة Claude بس، وماتبعتوش في أي شات.', 'Copy it now: it is not shown again. Put it only in the Claude environment settings, never in a chat.')}</div><input class="ltr" id="jk-v" readonly style="width:100%" value="${esc(k)}"><button class="btn" id="jk-c" style="margin-top:8px">${L('نسخ', 'Copy')}</button>`;
    $('#jk-c', m.el).onclick = async () => { const f = $('#jk-v', m.el); f.select(); try { await navigator.clipboard.writeText(f.value); } catch (e) { document.execCommand('copy'); } toast(L('اتنسخ', 'Copied')); }; } catch (e) { fail(e); } };
  if (i) $('#jk-off', m.el).onclick = async () => { try { await rpc('import_key_off'); m.close(); toast(L('المفتاح اتقفل', 'The key is off')); } catch (e) { fail(e); } };
}

// ---------------------------------------------------------------- where it shows ----------------------------------------------------------------
{ const base = pageEstimList; pageEstimList = async function (...a) { await base(...a); const b = $('#sq-imp'); if (!b) return; b.textContent = '📦 ' + L('استورد تسعيرة جاهزة', 'Import a ready quotation'); b.onclick = jiImport; }; }
const jiCard = (B, rec) => { const n = rec.files.filter(f => !f.path).length;
  B.insertAdjacentHTML('beforeend', `<details class="card" id="ji-card" style="margin-top:12px" ${n ? 'open' : ''}><summary>📦 ${L('اتستورد من بره', 'Imported')} ${rec.no ? `<b class="ltr">${esc(rec.no)}</b>` : ''} — ${esc(rec.by || '')} ${esc(String(rec.at || '').slice(0, 10))} — ${rec.files.length} ${L('ملف', 'files')}</summary>
    ${n ? `<div class="msg err">⚠ ${n} ${L('ملف ما اترفعوش. اختار نفس الملف من "استورد تسعيرة جاهزة" وهيكمّلوا', 'files were not uploaded. Choose the same file in "Import a ready quotation" to continue')}</div>` : ''}${rec.files.map((f, i) => `<div>${f.path ? `<span class="link ltr" data-ji="${i}">${esc(f.name)}</span>${drvA(f.path)}` : `<span class="ltr">${esc(f.name)}</span>`} <span class="muted">— ${L(...(JI_FOLDER[f.folder] || ['', '']))}</span></div>`).join('')}</details>`);
  $$('[data-ji]', B).forEach(a => { a.onclick = () => downloadPath(rec.files[Number(a.dataset.ji)].path); }); };
{ const base = renderEstimation; renderEstimation = async function (B, r, blds) {
    const { data } = await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }), d = (data || []).find(x => x.data?._imp); S._impQ = d ? { rfq: r.id, D: d.data } : null;
    await base(B, r, blds); const rec = d?.data._imp || r.charter?._imp; if (rec?.files && sqCanEdit()) { $('#ji-card')?.parentElement.remove(); const box = document.createElement('div'); B.after(box); jiCard(box, rec); $$('.tabs a').forEach(a => a.addEventListener('click', () => box.remove(), { once: true })); } }; }
// approving the estimate prepares the quotation again: the imported one keeps its texts, and its price lines too as long as the estimate's price is the imported one
{ const base = buildQuoteDraft; buildQuoteDraft = function (r, client, blds, ests, prev, rev) {
    const D = base(r, client, blds, ests, prev, rev); if (prev) { delete D._imp; return D; } const I = S._impQ; if (!I || I.rfq !== r.id) return D;
    const sum = ests.reduce((a, e) => a + nz(e.results?.total), 0), same = I.D._imp.est != null && jiClose(sum, I.D._imp.est, 1), keep = sqClone(I.D);
    if (same) return { ...D, ...keep, rev: D.rev }; const std = /fabricat|suppl|roof|wall|erection|deck/i;
    const { items = [], buildings, rev: _r, date: _d, ...txt } = keep; return { ...D, ...txt, items: [...D.items, ...items.filter(i => !std.test(i.desc))] }; }; }
