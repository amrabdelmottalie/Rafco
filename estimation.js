/* RAFCO ERP — Engineering: built-in "Estimate Weight Summary" workbook (same formulas as RAFCO's Excel) */
'use strict';

// ---------------- number to words (used by the workbook and the quotation) ----------------
function numWords(n) {
  n = Math.round(Number(n) || 0);
  if (n === 0) return 'Zero';
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const t = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const h = x => { let s = ''; if (x >= 100) { s += a[Math.floor(x / 100)] + ' Hundred'; x %= 100; if (x) s += ' '; } if (x >= 20) { s += t[Math.floor(x / 10)]; if (x % 10) s += '-' + a[x % 10]; } else if (x) s += a[x]; return s; };
  const parts = []; const units = [[1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand']];
  for (const [v, w] of units) if (n >= v) { parts.push(h(Math.floor(n / v)) + ' ' + w); n %= v; }
  if (n) parts.push(h(n));
  return parts.join(', ');
}

// ---------------- engine ----------------
const Est = (() => {
  let reg = false;
  function plugin() {
    if (reg) return; reg = true;
    class Words extends HyperFormula.FunctionPlugin { numbertowords(ast, state) { return this.runFunction(ast.args, state, this.metadata('NUMBERTOWORDS'), n => numWords(n)); } }
    Words.implementedFunctions = { NUMBERTOWORDS: { method: 'numbertowords', parameters: [{ argumentType: HyperFormula.FunctionArgumentType.NUMBER }] } };
    HyperFormula.registerFunctionPlugin(Words, { enGB: { NUMBERTOWORDS: 'NUMBERTOWORDS' } });
  }
  const colN = s => [...s].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const colL = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const parse = a1 => { const m = /^([A-Z]+)(\d+)$/.exec(a1); return { col: colN(m[1]), row: Number(m[2]) - 1 }; };
  function create(overrides) {
    plugin();
    const T = EST_TEMPLATE;
    const sheets = {}; for (const n of ['SUMMARY', 'PRICING']) sheets[n] = T.sheets[n].map(r => r.slice());
    for (const [key, v] of Object.entries(overrides || {})) {
      const [sh, a1] = key.split('!'); const g = sheets[sh]; if (!g || !a1) continue; const p = parse(a1);
      while (g.length <= p.row) g.push([]); while (g[p.row].length <= p.col) g[p.row].push(null); g[p.row][p.col] = v;
    }
    // "NONE" is not in the sheet's table of transport, so its price came out as an error and the whole total stayed empty; and it was charged by the metre as if it were cladding
    { const P = sheets.PRICING, wrap = (a1, test) => { const p = parse(a1), f = P[p.row]?.[p.col]; if (typeof f === 'string' && f[0] === '=') P[p.row][p.col] = `=IF(${test},0,${f.slice(1)})`; };
      wrap('J24', 'B16="NONE"'); wrap('J27', 'B17="NONE"'); wrap('B18', 'B16="NONE"'); wrap('B19', 'AND(B17="NONE",SUMMARY!B74="NONE")'); }
    const hf = HyperFormula.buildEmpty({ licenseKey: 'gpl-v3' });
    for (const n of ['SUMMARY', 'PRICING']) hf.addSheet(n);
    const inline = [];
    for (const nm of T.names) { try { hf.addNamedExpression(nm.name, '=' + nm.ref); } catch (e) { inline.push(nm); } }
    for (const n of ['SUMMARY', 'PRICING']) {
      for (const row of sheets[n]) for (let i = 0; i < row.length; i++) {
        let v = row[i];
        if (typeof v === 'string' && v[0] === '=') { for (const nm of inline) v = v.replace(new RegExp('(^|[^A-Za-z0-9_!$.])' + nm.name + '(?![A-Za-z0-9_(])', 'gi'), '$1' + nm.ref); row[i] = v; }
      }
      hf.setSheetContent(hf.getSheetId(n), sheets[n]);
    }
    const sid = n => hf.getSheetId(n);
    const api = {
      hf, colL, parse, _over: JSON.parse(JSON.stringify((overrides || {})._over || {})),   // 2.16: final prices edited by hand (results box)
      get(sh, a1) { const p = parse(a1); const v = hf.getCellValue({ sheet: sid(sh), row: p.row, col: p.col }); return v && typeof v === 'object' && 'type' in v ? null : v; },
      raw(sh, a1) { const p = parse(a1); return hf.getCellSerialized({ sheet: sid(sh), row: p.row, col: p.col }); },
      isFormula(sh, a1) { const p = parse(a1); return hf.doesCellHaveFormula({ sheet: sid(sh), row: p.row, col: p.col }); },
      set(sh, a1, v) { const p = parse(a1); hf.setCellContents({ sheet: sid(sh), row: p.row, col: p.col }, [[v]]); },
      list(sh, range) { const [a, b] = range.split(':'); const p = parse(a), q = parse(b); const out = [];
        for (let r = p.row; r <= q.row; r++) for (let c = p.col; c <= q.col; c++) { const v = hf.getCellValue({ sheet: sid(sh), row: r, col: c }); if (v !== null && v !== '' && !(typeof v === 'object')) out.push(String(v)); }
        return [...new Set(out)]; },
      size(sh) { return hf.getSheetDimensions(sid(sh)); },
      results() {
        const g = (s, a) => api.get(s, a);
        const line = r => ({ label: g('PRICING', 'B' + r), rate: g('PRICING', 'D' + r), qty: g('PRICING', 'E' + r), total: g('PRICING', 'F' + r) });
        const res0 = {
          weight_m2: g('SUMMARY', 'H9'), weight_type: g('SUMMARY', 'H10'), area: g('SUMMARY', 'B15'),
          width: g('SUMMARY', 'B8'), length: g('SUMMARY', 'B9'), height: g('SUMMARY', 'B10'),
          steel_t: g('SUMMARY', 'F35'), rods_t: g('SUMMARY', 'F42'), purlins_t: g('SUMMARY', 'F59'), bolts_t: g('SUMMARY', 'F65'),
          roof_m2: g('SUMMARY', 'C70'), wall_m2: g('SUMMARY', 'C76'), flashing_t: g('SUMMARY', 'C81'),
          supply: line(51), roof: line(52), wall: line(53), erection: line(54), deck: line(55),
          total: g('PRICING', 'D56'), vat: g('PRICING', 'D57'), grand: g('PRICING', 'D58'),
          tonnage: g('PRICING', 'E51'), roof_type: g('SUMMARY', 'B16'), wall_type: g('SUMMARY', 'B17'),
          costs: api.costs()
        };
        return api.applyOver(res0);
      },
      // 2.16: hand-edited prices. A line price replaces that line; an edited Total (or Grand Total → Total = GT / 1.15)
      // spreads the difference over the other lines in proportion; VAT follows. The sheet's own figures stay in .auto
      applyOver(x) {
        const O = api._over || {}, LN = ['supply', 'roof', 'wall', 'erection', 'deck'], r2 = v => Math.round(v * 100) / 100;
        x.auto = { total: x.total, vat: x.vat, grand: x.grand }; LN.forEach(k => { x[k] = { ...x[k], auto: x[k].total }; });
        if (x.total == null) return x;
        const lo = O.lines || {}; let anyLine = false;
        LN.forEach(k => { if (lo[k] != null && lo[k] !== '' && isFinite(Number(lo[k]))) { x[k].total = Number(lo[k]); x[k].edited = true; anyLine = true; } });
        let sum = LN.reduce((a, k) => a + (Number(x[k].total) || 0), 0), total = sum, mode = anyLine ? 'lines' : null;
        if (O.grand != null && O.grand !== '' && isFinite(Number(O.grand))) { total = r2(Number(O.grand) / 1.15); mode = 'grand'; }
        else if (O.total != null && O.total !== '' && isFinite(Number(O.total))) { total = Number(O.total); mode = 'total'; }
        if (mode === 'grand' || mode === 'total') {
          const diff = total - sum, free = LN.filter(k => !x[k].edited && Number(x[k].total)), pool = (free.length ? free : LN.filter(k => Number(x[k].total)));
          const base = pool.reduce((a, k) => a + Number(x[k].total), 0);
          if (base) { let left = diff; pool.forEach((k, i) => { const d = i === pool.length - 1 ? left : r2(diff * Number(x[k].total) / base); left = r2(left - d); x[k].total = r2(Number(x[k].total) + d); x[k].spread = true; }); }
        }
        LN.forEach(k => { if (x[k].qty) x[k].rate = Number(x[k].total) / Number(x[k].qty); });
        if (!mode) { x.over = null; } else {
          x.total = r2(total); x.grand = mode === 'grand' ? Number(O.grand) : Math.round(x.total * 1.15); x.vat = r2(x.grand - x.total);
          x.over = { mode, total: mode === 'total', grand: mode === 'grand' };
        }
        // effective profit: price minus full cost (incl. overhead) minus the commission
        const c = x.costs || {}, cost = (c.mat || 0) + (c.fab || 0) + (c.paint || 0) + (c.trans || 0) + (c.erect || 0) + (c.overhead || 0), com = Number(api.get('PRICING', 'D59')) || 0;
        const comAmt = x.total * com / (1 + com); x.cost_full = cost; x.profit_amt = x.total - cost - comAmt; x.profit_pct = cost ? x.profit_amt / cost : null; x.profit_on_price = x.total ? x.profit_amt / x.total : null;
        return x;
      },
      // the sheet's cost table (PRICING rows 37–47, totals in row 48) — the project budget is seeded from it (2.15.0)
      costs() {
        const n = (c, r) => Number(api.get('PRICING', c + r)) || 0;
        const rows = [];
        let oh = 0;
        for (let r = 37; r <= 47; r++) {
          const grp = r <= 41;   // rows 37–41 share one money cell (E/J/S at row 37); their own split is in AA/AB/AC
          const base = n('E', r) + n('J', r) + n('S', r) + n('U', r) + n('V', r); oh += n('W', r) * base;
          rows.push({ row: r, label: String(api.get('PRICING', 'A' + r) || ''), w: n('C', r), scrap: n('D', r), rate: n('F', r), hours: n('F', r) * n('C', r), cons: n('I', r) * n('C', r),
            mat: grp ? n('AA', r) : n('E', r), fab: grp ? n('AB', r) : n('J', r), paint: grp ? n('AC', r) : n('S', r), trans: n('U', r), erect: n('V', r), oh: n('W', r), pr: n('X', r), supply: n('Y', r), erTot: n('Z', r) });
        }
        return { rows, hour_price: n('G', 37), mat: n('E', 48), fab: n('J', 48), paint: n('S', 48), trans: n('U', 48), erect: n('V', 48), overhead: oh, supply: n('Y', 48), erection: n('Z', 48) };
      }
    };
    return api;
  }
  return { create, colN, colL, parse };
})();

// keys of all input cells the user may change
let EST_INPUTS = null;
async function needEstLibs() {
  await loadScript('hyperformula.full.min.js');
  if (!window.EST_TEMPLATE) { // RAFCO rates are private: kept in the database, not in the public update files
    const { data, error } = await S.sb.from('app_settings').select('value').eq('key', 'est_template').maybeSingle();
    if (error) throw error; if (!data) throw new Error('شيت الاستيميشن مش متحمل على السيرفر');
    window.EST_TEMPLATE = data.value;
  }
  if (!EST_INPUTS) EST_INPUTS = { SUMMARY: new Set(EST_TEMPLATE.inputs.SUMMARY), PRICING: new Set(EST_TEMPLATE.inputs.PRICING) };
}

// ---------------- Engineering > Estimation list ----------------
PAGES.estim = { t: 'الاستيميشن والكوتيشن', ico: '∑', r: () => pageEstimList(), g: 'eng' };
{ const d = PAGES.design, t = PAGES.detailing; delete PAGES.design; delete PAGES.detailing; Object.assign(PAGES, { design: d, detailing: t }); }

// ---------------- Engineering > Estimation: inbox of orders ----------------

// ---------------- the estimate as panels (same cells & formulas as the Excel sheet) ----------------
// field: [cell, Arabic label, English label (also what RAFCO AI reads), kind] — kind: n number, t text, s select (sheet list), o output
// 2.29 (N39): cladding specification typed ONCE (estimation "المبنى" tab). The pricing choice
// (e.g. "sandwich panel 50 PIR - 0.5 mm") gives type, core, panel thickness and outer skin; the rest is in inputs._cspec.
let RF_CSPEC = null;   // set by the open estimation: () => the RAFCO-Frame cladding fields
const CSPEC_F = [['skin_colour', 'لون الصاج', 'Sheet colour', 'RAL 9002'], ['skin_coat', 'دهان الصاج', 'Sheet coating', 'Pre-painted (PE)'], ['skin_in', 'تخانة الصاج الداخلي mm', 'Inner skin mm', '0.4'],
  ['panel_density', 'كثافة العزل kg/m³', 'Insulation density kg/m³', '40'], ['cladding_acc', 'الملحقات', 'Accessories', 'ridge cap, trims, flashings, fasteners']];
function cladParse(v) {
  const s = String(v ?? '').trim(); if (!s || /^none$/i.test(s) || /^0$/.test(s)) return null;
  const m = s.match(/^(.*?)\s*-\s*([\d.]+)\s*mm$/i), name = (m ? m[1] : s).trim(), skin = m ? m[2] : '';
  if (/sandwich/i.test(name)) { const t = name.match(/(\d+)\s*(PIR|PU|EPS|ROCK\w*)?/i) || [];
    return { panel: 'Sandwich panel', ins_thk: t[1] || '', core: /rock/i.test(t[2] || '') ? 'Rockwool' : (t[2] || '').toUpperCase(), skin }; }
  if (/corrug/i.test(name)) return { panel: 'Corrugated sheet', core: /insul/i.test(name) ? 'Insulation' : '', ins_thk: '', skin };
  return { panel: name, core: '', ins_thk: '', skin };
}
function cladText(c) { return [c.panel, c.ins_thk && c.ins_thk + ' mm', c.core, c.skin && c.skin + ' mm ' + 'skin'].filter(Boolean).join(' — '); }
function cspecRF(get, C) {   // → RAFCO-Frame fields (engine 0.9.6 names)
  const r = cladParse(get('B16')) || cladParse(get('B17')) || cladParse(get('B74')), out = {};
  if (r) { if (r.core && r.core !== 'Insulation') out.panel_core = r.core; if (r.skin) out.skin_out = r.skin; }
  for (const [k] of CSPEC_F) if (String((C || {})[k] ?? '').trim()) out[k] = String(C[k]).trim();
  return out;
}
// the roof, walls and block wall of the sheet as RAFCO-Frame writes them; only what the sheet really says
const BLD_SHELL = ['B11', 'B16', 'B17', 'B74'];
function bldShell(get, blockSaid) {
  const t = a => String(get(a) ?? '').trim(), one = v => { const o = { roof: v }; rfAiClad(o); return o.roof; }, out = {};
  if (t('B16')) out.roof = one(t('B16'));
  const w = [t('B17'), t('B74')].filter(Boolean); if (w.length) out.wall = one(w.find(accOn) || 'none');
  const h = Number(get('B11')) || 0, e = Number(get('B10')) || 0;
  if (h > 0) { out.block = 'Yes'; out.block_h = String(e > 0 ? Math.min(h, e) : h); } else if (blockSaid) out.block = 'No';
  return out;
}
// a result on the screen that was designed with other values than the ones written now
const RF_CMP = [['span', 'العرض', 'Width'], ['length', 'الطول', 'Length'], ['eave', 'الارتفاع', 'Eave height'], ['roof', 'السقف', 'Roof'], ['wall', 'الحوائط', 'Walls'], ['block', 'حائط البلوك', 'Block wall'], ['block_h', 'ارتفاع البلوك', 'Block wall height']];
function rfDiff(el, form) {
  const old = $('#rf-diff', el); if (old) old.outerHTML = '';
  const F = ($('.rf', el) || el)._rfDone || el._rfDone, out = $('#rf-out', el); if (!F || !out?.innerHTML) return;
  const now = Object.fromEntries($$('[data-rf]', form).map(i => [i.dataset.rf, i.value.trim()])), yes = f => /^y/i.test(f.block || ''), eq = (a, b) => a === b || (a !== '' && b !== '' && Number(a) === Number(b));
  const d = RF_CMP.filter(([k]) => F[k] != null && now[k] != null && !(k === 'block_h' && !(yes(F) && yes(now))) && !eq(String(F[k]).trim(), now[k]));
  if (d.length) out.insertAdjacentHTML('beforebegin', `<div class="msg err" id="rf-diff">⚠ <b>${L('التصميم ده اتعمل بقيم غير المكتوبة دلوقتي. صمّم تاني قبل ما تسعّر بيه.', 'This design was made with other values than the ones written now. Design again before pricing with it.')}</b><ul>${d.map(([k, ar, en]) => `<li>${L(ar, en)}: ${L('في التصميم', 'in the design')} <bdi>${esc(F[k])}</bdi>، ${L('ودلوقتي', 'now')} <bdi>${esc(now[k])}</bdi></li>`).join('')}</ul></div>`);
}
// Cladding accessories from the building's dimensions. Lengths in m. Only flashing and gutter have a cell in the sheet (C80, F79);
// screws and sealant are in the sheet's consumables per m², so they are quantities for buying only.
const ACC_RATE = { lap: 5, sr: 3, sw: 3, fl: 4, tube: 10 };
const ACC_RATE_F = [['lap', 'ركوب وهالك الفلاشينج %', 'Flashing laps and waste %'], ['sr', 'مسامير السقف / م²', 'Roof screws / m²'], ['sw', 'مسامير الحوائط / م²', 'Wall screws / m²'], ['fl', 'مسامير الفلاشينج / م', 'Flashing screws / m'], ['tube', 'متر لكل أنبوبة سيليكون', 'm per sealant tube']];
const accOn = v => { const t = String(v ?? '').trim(); return !!t && !/^none$/i.test(t); };
function accCalc(g, doors, A) {
  const n = a => Number(g(a)) || 0, W = n('B8'), Lg = n('B9'), He = Math.max(0, n('B10') - n('B11')), sl = n('F68') / (n('H68') || 1), sf = Math.sqrt(1 + sl * sl);
  const ty = String(g('G69') ?? ''), mono = /MONO/i.test(ty), spans = /MULTI/i.test(ty) ? Math.max(1, Math.round(n('I69')) || 1) : 1;
  const roof = accOn(g('B16')), side = accOn(g('B17')), end = accOn(g('B74')), sand = /sandw/i.test(String(g('B16') ?? ''));
  const R = { ...ACC_RATE, ...(A?.rate || {}) }, over = A?.over || {}, out = [], m = v => fmt(v, 2);
  const add = (k, u, ar, en, how, q) => { const auto = u === 'm' ? Math.round(q * 10) / 10 : Math.ceil(q - 1e-6), ed = over[k] != null; if (auto || ed) out.push({ k, u, t: L(ar, en), how, auto, q: ed ? Number(over[k]) : auto, ed }); };
  const sum = f => out.filter(f).reduce((a, x) => a + x.q, 0);
  if (!(W && Lg) || !(roof || side || end)) return { lines: [], flash: 0, gut: 0, R };
  if (roof) {
    if (mono) add('ridge', 'm', 'فلاشينج الحافة العالية', 'High eave cap', m(Lg), Lg);
    else { add('ridge', 'm', 'غطا القمة (ريدج)', 'Ridge cap', `${spans} × ${m(Lg)}`, spans * Lg); if (sand) add('ridge_in', 'm', 'فلاشينج القمة من جوه', 'Inner ridge flashing', `${spans} × ${m(Lg)}`, spans * Lg); }
    add('rake', 'm', 'فلاشينج حافة الجملون', 'Gable edge (rake) trim', `2 × ${m(W)} × ${fmt(sf, 3)}`, 2 * W * sf);
    add('eave', 'm', 'فلاشينج حافة السقف الواطية', 'Low eave trim', `${mono ? 1 : 2} × ${m(Lg)}`, (mono ? 1 : 2) * Lg);
  }
  if ((side || end) && He) {
    add('corner', 'm', 'أركان الحوائط', 'Wall corners', mono ? `2 × ${m(He)} + 2 × ${m(He + W * sl)}` : `4 × ${m(He)}`, mono ? 2 * He + 2 * (He + W * sl) : 4 * He);
    const P = (side ? 2 * Lg : 0) + (end ? 2 * W : 0), dw = doors.filter(d => d.t !== 'window' && d.t !== 'louver').reduce((a, d) => a + nz(d.w) * nz(d.n), 0);
    add('base', 'm', 'فلاشينج أسفل الحوائط', 'Wall base trim', `${m(P)}${dw ? ` − ${m(dw)} ${L('أبواب', 'doors')}` : ''}`, Math.max(0, P - dw));
    const op = doors.reduce((a, d) => a + (d.t === 'window' || d.t === 'louver' ? 2 * (nz(d.w) + nz(d.h)) : nz(d.w) + 2 * nz(d.h)) * nz(d.n), 0);
    add('open', 'm', 'حوالين الأبواب والشبابيك', 'Around doors and windows', L('من جدول الأبواب والشبابيك', 'From the doors and windows table'), op);
  }
  const net = sum(x => x.u === 'm'); if (net) add('lap', 'm', 'ركوب وهالك', 'Laps and waste', `${m(net)} × ${fmt(R.lap, 1)}%`, net * R.lap / 100);
  const flash = Math.round(sum(x => x.u === 'm') * 10) / 10;
  if (roof) add('gutter', 'line', 'خطوط الجتر', 'Gutter lines', mono ? L('ناحية واحدة', 'One side') : spans > 1 ? `2 + ${spans - 1} ${L('بين الجملونات', 'valleys')}` : L('الناحيتين', 'Both sides'), mono ? 1 : spans + 1);
  const gut = out.find(x => x.k === 'gutter')?.q || 0, ra = n('C70'), wa = n('C76');
  add('sc_r', 'pc', 'مسامير السقف', 'Roof screws', `${m(ra)} m² × ${fmt(R.sr, 1)}`, ra * R.sr);
  add('sc_w', 'pc', 'مسامير الحوائط', 'Wall screws', `${m(wa)} m² × ${fmt(R.sw, 1)}`, wa * R.sw);
  add('sc_f', 'pc', 'مسامير الفلاشينج', 'Flashing screws', `${m(flash)} m × ${fmt(R.fl, 1)}`, flash * R.fl);
  if (Number(R.tube) > 0) add('seal', 'tube', 'سيليكون', 'Sealant', `${m(flash)} m ÷ ${fmt(R.tube, 1)}`, flash / R.tube);
  return { lines: out, flash, gut, R };
}
// what the sheet holds for an estimate: cladding chosen but no flashing length → the cladding price misses it
const accMissing = I => { const c = a => (I || {})['SUMMARY!' + a]; return (accOn(c('B16')) || accOn(c('B17'))) && !(Number(c('C80')) > 0); };
const EST_PANELS = [
  { t: 'بيانات المشروع', ico: '🗂', f: [['C6', 'اسم المشروع', 'Project name', 't'], ['C5', 'العميل', 'To (client)', 't'], ['C4', 'الموقع', 'Location', 's'], ['C2', 'رقم المشروع', 'Project number', 't'], ['C3', 'Rev', 'Rev', 'n'], ['C1', 'التاريخ', 'Date', 't']] },
  { t: 'أبعاد المبنى', ico: '📐', f: [['B7', 'نوع المشروع', 'Project type', 's'], ['B18', 'نوع الخامة', 'Material type', 's'], ['B8', 'العرض m', 'Width (m)', 'n'], ['B9', 'الطول m', 'Length (m)', 'n'], ['B10', 'الارتفاع m', 'Eave height (m)', 'n'],
    ['B11', 'ارتفاع حائط البلوك m', 'Block wall height (m)', 'n'], ['B12', 'عدد البايات', 'Number of bays', 'n'], ['H12', 'السعر شامل التركيب؟', 'Price includes erection?', 's'], ['H14', 'شامل التوريد؟', 'Includes supplying?', 's'],
    ['H13', 'Safety wise?', 'Safety wise?', 's'], ['B13', 'عدد الأعمدة', 'Qty of columns', 'o'], ['B14', 'بايات التربيط', 'Braced bays', 'o'], ['B15', 'مساحة المبنى m²', 'Project area m2', 'o']] },
  { t: 'الحديد الرئيسي', ico: '🏗', rows: { r: [22, 32], c: [['B', 'البند', 'item', 't'], ['C', 'kg/m أو kg', 'kg or kg/m', 'n'], ['D', 'العدد n', 'n', 'n'], ['E', 'الطول L', 'L (m)', 'n'], ['G', 'أعمدة/فريم', 'columns per frame', 'n'], ['F', 'الوزن kg', 'weight kg', 'o']] },
    f: [['D33', 'عدد الاستراتس في الباي', 'Struts per bay', 'n'], ['E33', 'قطاع الاسترات', 'Strut section', 's'], ['E34', 'نسبة الوصلات', 'Connections %', 'n'], ['F35', 'إجمالي الحديد t', 'Total steel (t)', 'o']] },
  { t: 'الرودز والتربيط', ico: '✖', rows: { r: [38, 41], c: [['B', 'البند', 'item', 'o'], ['C', 'القطر', 'diameter', 'n'], ['E', 'العدد/الطول', 'N', 'n'], ['F', 'الوزن kg', 'weight kg', 'o']] }, f: [['F42', 'إجمالي الرودز t', 'Total rods (t)', 'o']] },
  { t: 'البيرلين والجيرت', ico: '═', rows: { r: [45, 58], c: [['B', 'القطاع', 'section', 's'], ['C', 'kg/m', 'kg/m', 'o'], ['D', 'العدد', 'n', 'n'], ['E', 'الطول m', 'L (m)', 'n'], ['F', 'الوزن kg', 'weight kg', 'o']], split: 52, splitT: ['بيرلين السقف (45–51)', 'جيرت الحوائط (52–58)'] },
    f: [['F59', 'إجمالي البيرلين t', 'Total purlins (t)', 'o']] },
  { t: 'المسامير والأنكور', ico: '🔩', f: [['E62', 'نسبة المسامير', 'Bolts % of steel', 'n'], ['C64', 'عدد الأعمدة', 'Qty of columns (anchors)', 'n'], ['D64', 'قطر الأنكور', 'Anchor dia', 'n'], ['E64', 'نوع القاعدة', 'Base type', 's'], ['F65', 'المسامير والأنكور t', 'Bolts & anchors (t)', 'o']] },
  { t: 'التغطية', ico: '▦', f: [['B16', 'نوع تغطية السقف', 'Roof cladding type', 's'], ['C68', 'مساحة السقف m²', 'Roof area m2', 'n'], ['C69', 'خصم السقف m²', 'Roof reduction m2', 'n'], ['F68', 'الميل (1:x)', 'Slope rise', 'n'], ['H68', 'الميل x', 'Slope run', 'n'],
    ['G69', 'نوع المبنى', 'Type of building', 's'], ['C70', 'صافي السقف m²', 'Net roof area', 'o'], ['B17', 'تغطية الحوائط الجانبية', 'Wall cladding type', 's'], ['C73', 'مساحة الحوائط الجانبية m²', 'Side wall area m2', 'n'],
    ['B74', 'تغطية الحوائط الطرفية', 'End wall cladding type', 's'], ['C74', 'مساحة الحوائط الطرفية m²', 'End wall area m2', 'n'], ['C75', 'خصم الحوائط m²', 'Wall reduction m2', 'n'], ['C76', 'صافي الحوائط m²', 'Net wall area', 'o'],
    ['B79', 'الجتر', 'Gutter', 's'], ['F79', 'خطوط الجتر', 'Gutter lines', 'n'], ['F80', 'عدد الأبواب والشبابيك', 'Doors & windows qty', 'n'], ['C81', 'الفلاشينج t', 'Flashing (t)', 'o']] },
  { t: 'الميزانين', ico: '▤', f: [['C84', 'ميتال ديك m²', 'Metal deck area m2', 'n'], ['F84', 'سمك الديك mm', 'Deck thk', 's'], ['C85', 'شيكر بليت m²', 'Chequered plate m2', 'n'], ['F85', 'سمك الشيكر mm', 'Chequered thk', 's'],
    ['B86', 'الجريتنج', 'Grating type', 's'], ['C86', 'جريتنج m²', 'Grating area m2', 'n'], ['H84', 'وزن الديك kg', 'Deck weight', 'o'], ['H85', 'وزن الشيكر kg', 'Chequered weight', 'o']] },
  { t: 'سلالم ودرابزين', ico: '🪜', f: [['B89', 'نوع السلم البحري', 'Ladder type', 's'], ['C89', 'طول السلم m', 'Ladder length m', 'n'], ['B92', 'خامة الدرابزين', 'Handrail material', 's'], ['B93', 'نوع الدرابزين', 'Handrail type', 's'],
    ['C92', 'طول الدرابزين m', 'Handrail length m', 'n'], ['C96', 'نوع السلم', 'Stair type', 's'], ['C105', 'عدد السلالم', 'Qty of staircases', 'n'], ['C97', 'طول السلم m', 'Stair length', 'n'], ['C98', 'عرض السلم m', 'Stair width', 'n'],
    ['C99', 'قلبات لكل دور', 'Flights per floor', 's'], ['C100', 'عدد الأدوار', 'Floors', 'n'], ['C101', 'نوع الدرج', 'Type of steps', 's'], ['F103', 'سمك الدرج mm', 'Steps thk', 's'], ['C102', 'حديد السلالم t', 'Stair steel (t)', 'o']] }
];
function estSchema(eng) { // what RAFCO AI may fill (with the option lists of the choice cells)
  const out = [], seen = {};
  const add = (a1, label, k) => { const o = { cell: 'SUMMARY!' + a1, label, kind: k }; const dv = EST_TEMPLATE.dv.SUMMARY[a1];
    if (k === 's' && dv) { const key = dv.sheet + dv.range; o.options = seen[key] ? 'same as ' + seen[key] : eng.list(dv.sheet, dv.range); if (!seen[key]) seen[key] = o.cell; } out.push(o); };
  for (const p of EST_PANELS) {
    for (const [c, , en, k] of p.f || []) if (k !== 'o') add(c, en, k);
    if (p.rows) for (let r = p.rows.r[0]; r <= p.rows.r[1]; r++) for (const [col, , en, k] of p.rows.c) if (k !== 'o') add(col + r, `row ${r} ${en}`, k);
  }
  return out;
}

// ---------- RAFCO AI makes every building it finds in the files, and says how far each value can be trusted ----------
// sent with the estimator's note: the reading is not held to the building names of the charter any more
const aiFindRule = known => `FIND THE BUILDINGS YOURSELF. First study all the files together (drawings, pictures, handwriting, voice messages written as text, the charter) and decide how many separate buildings the client wants. The charter and the list "BUILDINGS TO PRICE" may name fewer: do not ask whether the others are needed, give every building the client asks for its own entry in "buildings" and in "specs.buildings".
- Names already in the order: ${known.length ? known.join(', ') : 'none'}. Use these names first, then go on B01, B02, B03 and so on.
- Identical buildings: one entry with "count" = how many there are (1 when there is one). Spans under one roof are one building, never several.
- A land or plot area is not a building area. Check that the buildings you propose fit on the land together when its size is known.
TELL WHAT HAPPENED, next to "buildings" in the same JSON, in simple Egyptian Arabic:
"client_says": ["..."]  every request of the client in the client's own words, each with its file; words from a voice message may be misheard: say so where the meaning is not certain.
"story": ["..."]  how you worked, step by step: what each file is and gave you, what you concluded from it, how you reached every size that no file states (with the arithmetic), and what does not fit together (for example a cladding in the charter that does not give the sound insulation the client asks for).
"options": ["..."]  other sizes or materials worth considering, each with what it gains and loses. Do not change what the charter asks for by yourself: write the value of the charter and put the better choice here.`;
// a correction in words: no files go with it, only what was read before
const AI_LIGHT_RULE = `The client files are NOT attached this time, on purpose: work from the PREVIOUS READING and the user's words. Never say that the files are missing. When the correction can't be done without a file, change nothing for it and say so in "questions".
In "buildings" give only the buildings that change, each under its own name from the PREVIOUS READING and without "count", and with its complete "info" list (the unchanged lines as they were). In "inputs" give only the cells that change. In "specs" give only the fields that change. In "questions" give the earlier questions that are still open. Leave out "client_says", "story" and "options". If nothing changes, answer with an empty "buildings" list.`;
// what this device knows about a job it started: a correction, and whether a 3D model was asked for
function aiNote(id, v) { try { if (v) localStorage.setItem('ai-note-' + id, JSON.stringify(v)); return JSON.parse(localStorage.getItem('ai-note-' + id)) || {}; } catch (e) { return {}; } }
// the quotation text read before stays where the correction says nothing about it
function aiSpecsOver(a, b) {
  if (!a || !b) return b || a || null;
  const full = v => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length), over = (x, y) => ({ ...x, ...Object.fromEntries(Object.entries(y).filter(([, v]) => full(v))) });
  const B = (a.buildings || []).map(x => { const n = (b.buildings || []).find(y => y.name === x.name); return n ? over(x, n) : x; });
  return { ...over(a, b), buildings: B.concat((b.buildings || []).filter(y => !B.some(x => x.name === y.name))) };
}
// Amro, 2 Jan 2027: the bay spacing is the program's to choose (rf_self_fix.js), it is never asked from the user
const AI_BAY_RULE = 'BAY SPACING: never ask the user for it, and do not count it as missing. If no file gives it, choose equal bays of about 6 to 6.5 m. If a file or the user says that the client insists on a spacing, keep it exactly and say so in "from".';
const AI_TRUST_RULE = `HOW FAR EACH VALUE CAN BE TRUSTED: add to every item of "buildings" a list "info" with everything you took or assumed for that building (use, area, width, length, eave height, bays, clear span or interior columns, slope, roof and wall cladding, insulation, loads, location, scope, mezzanine, cranes, openings):
"info":[{"item":"العرض","cell":"SUMMARY!B8","value":"40 م","trust":"sure|check|assumed|missing","from":"اسم الملف والمكان"}]
- "sure": written clearly in a file or in the charter, and no other file says otherwise.
- "check": heard in a voice message, unclear handwriting, measured or worked out from other numbers, or two files disagree (write both values).
- "assumed": in no file; you chose a usual value. Say in "from" why.
- "missing": needed for the price or the design, in no file, and left empty.
"cell" only when the value is written in a workbook cell; every geometry and cladding cell you fill must have its line. Write item, value and from in short Arabic. Write "summary", "questions" and "notes" in Arabic too.`;
const AI_TRUST = { sure: ['✔', 'in', () => L('موثوق', 'Confirmed')], check: ['⚠', 'warn', () => L('محتاج تأكيد', 'To be checked')], assumed: ['✎', 'out', () => L('افتراض من RAFCO AI', 'Assumed by RAFCO AI')], missing: ['?', 'gray', () => L('ناقص، اسأل العميل', 'Missing, ask the client')],
  wrong: ['✖', 'out', () => L('غلط', 'Wrong')] };   // "wrong" is said by a person only, never by RAFCO AI
const AI_GEO_CELLS = { B8: ['العرض', 'Width'], B9: ['الطول', 'Length'], B10: ['الارتفاع', 'Eave height'], B12: ['عدد البايات', 'Bays'], B16: ['تغطية السقف', 'Roof cladding'], B17: ['تغطية الحوائط', 'Wall cladding'] };
// the list of one building, put right: a value heard in a voice message is never "sure", and a value of the sheet without a source is named
function aiInfo(pb, kept) {   // kept: the list already went through applyProposal, the marks of a person in it stand
  const out = [];
  for (const x of Array.isArray(pb.info) ? pb.info.slice(0, 60) : []) {
    if (!x || typeof x !== 'object' || !String(x.item || '').trim()) continue;
    if (kept && x.set) { out.push(x); continue; }
    const from = String(x.from || ''), cell = /^(SUMMARY!)?[A-Z]{1,2}\d{1,3}$/.test(String(x.cell || '')) ? 'SUMMARY!' + String(x.cell).replace('SUMMARY!', '') : '';
    let trust = AI_TRUST[x.trust] && x.trust !== 'wrong' ? x.trust : 'check'; if (trust === 'sure' && (!from.trim() || /\.(ogg|opus|m4a|mp3|wav|aac|amr)\b|صوت|voice|audio/i.test(from))) trust = 'check';
    out.push({ item: String(x.item), cell, value: String(x.value ?? ''), trust, from });
  }
  for (const [c, t] of Object.entries(AI_GEO_CELLS)) { const k = 'SUMMARY!' + c, v = pb.inputs?.[k]; if (v == null || v === '' || v === 0 || out.some(x => x.cell === k)) continue;
    out.push({ item: L(...t), cell: k, value: String(v), trust: 'check', from: L('RAFCO AI ما كتبش جابها منين', 'RAFCO AI did not say where it came from') }); }
  const rank = Object.keys(AI_TRUST); return out.sort((a, b) => rank.indexOf(a.trust) - rank.indexOf(b.trust));
}
// "count": 2 → two buildings with the same data; the names of the order are used first
function aiExpand(P, known = []) {
  const list = P.buildings || [], used = new Set(list.map(b => b.name)), names = known.filter(n => n && !used.has(n)), out = [], specs = P.specs?.buildings || [], more = [];
  const next = () => { let x = names.shift(); for (let n = 1; !x; n++) { const t = 'B' + String(n).padStart(2, '0'); if (!used.has(t)) x = t; } used.add(x); return x; };
  for (const b of list) {
    if (!b.name) b.name = next();
    const { count, ...one } = b, n = Math.min(30, Math.max(1, Math.round(Number(count)) || 1)); out.push(one);
    for (let i = 1; i < n; i++) { const name = next(); out.push({ ...JSON.parse(JSON.stringify(one)), name, same_as: b.name }); const sp = specs.find(x => x.name === b.name); if (sp) more.push({ ...sp, name }); }
  }
  return { ...P, buildings: out, ...(P.specs ? { specs: { ...P.specs, buildings: specs.concat(more) } } : {}) };
}
// the answers of several jobs about the same building are one: first what was read, then the weights
function aiMerge(list) {
  const out = []; for (const b of list) { const o = out.find(x => x.name === b.name); if (o) { Object.assign(o, { ...b, inputs: { ...o.inputs, ...b.inputs }, info: b.info?.length ? b.info : o.info, same_as: o.same_as }); o.own = true; } else out.push({ ...b }); }
  for (const b of out) { const src = b.same_as && !b.own && out.find(x => x.name === b.same_as); if (src) Object.assign(b, { inputs: { ...src.inputs }, notes: src.notes, method: src.method, method_reason: src.method_reason }); delete b.own; }
  return out;
}
// what the client asks for, how RAFCO AI reached its values, and what else is possible
const aiTold = P => Object.fromEntries(['client_says', 'story', 'options'].map(k => [k, [].concat(P?.[k] || []).filter(x => typeof x === 'string' && x.trim()).slice(0, 40)]).filter(x => x[1].length));
function aiToldHtml(P, open) {
  const t = aiTold(P), T = [['client_says', '🗣', L('العميل بيقول إيه', 'What the client says')], ['story', '📖', L('إيه اللي حصل بالظبط', 'What happened, step by step')], ['options', '💡', L('بدايل تستاهل تتراجع', 'Other options to consider')]];
  return T.filter(([k]) => t[k]).map(([k, ico, name]) => `<details class="ai-bld" ${open ? 'open' : ''}><summary><b>${ico} ${name}</b></summary><ul>${t[k].map(x => `<li><bdi>${esc(x)}</bdi></li>`).join('')}</ul></details>`).join('');
}
const aiChanged = (x, e) => { if (!x.cell || !e) return false; const base = x.set && x.set.cell !== undefined ? x.set.cell : e?.proposal?.inputs?.[x.cell]; return base !== undefined && String(e.inputs?.[x.cell] ?? '') !== String(base ?? ''); };
// ---------- the estimator's own word on each value: right, to be checked, or wrong (with the right value) ----------
// x.set = { by, at, cell: what the sheet held when it was marked, was: what RAFCO AI had said }
const aiSameItem = (a, b) => a.cell && b.cell ? a.cell === b.cell : String(a.item).trim() === String(b.item).trim();
// a new reading does not lose what a person marked. found: a full reading of the files (a person's word wins over it, unless
// the same person asked for the change in the correction); otherwise (chat, pricing) a new value replaces the marked one
function aiKeepMarks(old, info, inputs, found) {
  const out = [...info], I = { ...inputs };
  for (const m of (old || []).filter(x => x.set)) {
    const i = out.findIndex(x => aiSameItem(x, m)), n = out[i], said = n && n.trust === 'sure' && /المستخدم|\buser\b/i.test(n.from);
    const inCell = m.cell && I[m.cell] !== undefined, same = inCell && m.set.cell !== undefined ? String(I[m.cell] ?? '') === String(m.set.cell ?? '') : n ? String(n.value).trim() === String(m.value).trim() : !inCell;
    if (!same && (said || m.trust !== 'sure' || !found)) continue;
    if (i >= 0) out[i] = m; else out.push(m);
    if (m.trust === 'sure' && m.cell && m.set.cell !== undefined) I[m.cell] = m.set.cell;
  }
  return { info: out, inputs: I };
}
const aiMarkRow = x => ({ item: x.item, cell: x.cell, value: x.value, trust: x.trust, from: x.set ? 'المستخدم' : x.from });
const aiMarksHint = ests => { const l = ests.filter(e => e.status !== 'approved').map(e => ({ name: e.building, checked: (e.proposal?.info || []).filter(x => x.set && !aiChanged(x, e)).map(aiMarkRow) })).filter(b => b.checked.length);
  return l.length ? `CHECKED BY THE USER, value by value. "sure": the user confirmed it, it wins over every file: keep it, with "trust":"sure" and "from":"المستخدم". "wrong": the user says this value is wrong: do not give it again; read the files again for the right one, and if no file has it give the line with "trust":"missing" and ask for it. "check": the user doubts it.\n${JSON.stringify(l)}` : ''; };
function aiInfoHtml(info, e, canSet) {
  if (!info?.length) return '';
  return `<div class="tbl-wrap"><table class="lines ai-info"><thead><tr><th>${L('المعلومة', 'Item')}</th><th>${L('القيمة', 'Value')}</th><th>${L('الثقة', 'Trust')}</th><th>${L('جت منين', 'Where from')}</th></tr></thead><tbody>${info.map((x, i) => { const t = AI_TRUST[x.trust] || AI_TRUST.check, ch = aiChanged(x, e), cls = ch ? 'gray' : t[1], txt = ch ? L('اتعدّلت بعد القراية', 'changed since the reading') : `${t[0]} ${t[2]()}`;
    return `<tr><td>${esc(x.item)}</td><td><bdi>${esc((ch ? e.inputs[x.cell] : x.value) || '—')}</bdi></td><td>${canSet ? `<button type="button" class="pill ${cls} ai-set" data-ais="${i}" title="${L('غيّر الثقة', 'Change the trust')}">${txt} ▾</button>` : `<span class="pill ${cls}">${txt}</span>`}</td><td class="muted"><bdi>${esc(x.from)}</bdi>${x.set && !ch ? `<div class="ai-by">👤 ${L('راجعها', 'Checked by')} <bdi>${esc(x.set.by || '')}</bdi>${x.set.was && String(x.set.was.value) !== String(x.value) ? ` · ${L('كانت', 'was')} <bdi>${esc(x.set.was.value || '—')}</bdi>` : ''}</div>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`;
}
const aiInfoCount = info => Object.keys(AI_TRUST).map(k => [k, (info || []).filter(x => x.trust === k).length]).filter(x => x[1]).map(([k, n]) => `<span class="pill ${AI_TRUST[k][1]}">${AI_TRUST[k][0]} ${n} ${AI_TRUST[k][2]()}</span>`).join(' ');

// a design never starts on what RAFCO AI understood before a person agreed to it
document.addEventListener('click', async e => {
  const b = e.target.closest?.('#rf-go'); if (!b || b._agreed) return;
  const est = b.closest('.rf')?._ctx?.est?.(), P = est?.proposal; if (!P?.info?.length || P.agreed) return;
  e.stopImmediatePropagation(); e.preventDefault();
  const open = P.info.filter(x => x.trust !== 'sure' && !aiChanged(x, est)).map(x => `${AI_TRUST[x.trust][0]} ${x.item}: ${x.value || '—'} (${AI_TRUST[x.trust][2]()})`);
  if (!(await confirmBox(`${L('راجعت معلومات المبنى ده وموافق يبدأ التصميم عليها؟', 'Did you review the data of this building, and may the design start on it?')}${open.length ? `\n\n${open.join('\n')}` : ''}`))) return;
  P.agreed = { by: myName(), at: new Date().toISOString() };
  if (est.id) await S.sb.from('estimations').update({ proposal: P }).eq('id', est.id);
  b._agreed = true; try { b.click(); } finally { b._agreed = false; }
}, true);

async function renderEstimation(B, r, blds) {
  B.innerHTML = '<div class="loading">جاري تحميل شيت الاستيميشن…</div>';
  await needEstLibs();
  const ed = ['engineering', 'admin'].includes(estRole()) || (S.profile.role === 'sales' && ['new', 'estimating'].includes(r.status));
  let ests = await fetchAll(() => S.sb.from('estimations').select('*').eq('rfq_id', r.id).order('building').order('id'));
  const defaults = (await S.sb.from('app_settings').select('value').eq('key', 'est_defaults').maybeSingle()).data?.value || {};
  let fixForm = null;   // the correction in words, kept while the screen is drawn again
  let cur = null, eng = null, dirty = false, view = 'bld';   // 2.29: one tab "المبنى" (data + RAFCO-Frame design)
  const client = (S.clients || []).find(c => c.id === r.client_id) || {};
  const chB = (r.charter?.buildings || []);
  function seed(bname) {
    const b = (blds || []).find(x => x.name === bname) || {};
    const T = EST_TEMPLATE, locs = T.sheets.SUMMARY.slice(21, 31).map(x => x[11]).filter(Boolean);
    const loc = locs.find(l => String(r.location || '').toLowerCase().includes(String(l).toLowerCase()));
    const s = { 'SUMMARY!C1': today(), 'SUMMARY!C2': r.pcode || r.job_no, 'SUMMARY!C3': 0, 'SUMMARY!C5': client.name || r.client_name || '', 'SUMMARY!C6': `${r.project_name || ''} - ${bname}` };
    if (loc) s['SUMMARY!C4'] = loc;
    if (b.width) s['SUMMARY!B8'] = Number(b.width); if (b.length) s['SUMMARY!B9'] = Number(b.length); if (b.eave_height) s['SUMMARY!B10'] = Number(b.eave_height);
    return s;
  }
  const fmtv = v => { if (v === null || v === undefined || v === '') return ''; if (typeof v === 'number') return Math.abs(v) >= 1000 ? fmt(v, 0) : fmt(v, Math.abs(v) < 10 ? 3 : 2); return esc(v); };
  const opts = a1 => { const dv = EST_TEMPLATE.dv.SUMMARY[a1]; return dv ? eng.list(dv.sheet, dv.range) : null; };
  function fieldHtml(c, ar, k) {
    const v = eng.get('SUMMARY', c);
    if (k === 'o') return `<div class="ef out"><label>${esc(ar)}</label><b data-v="${c}">${fmtv(v)}</b></div>`;
    const ro = ed && !['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].includes(c) ? '' : 'disabled';   // round 10: fields from Sales are read-only
    if (k === 's') { const o = opts(c) || []; const vs = v == null ? '' : String(v);
      return `<div class="ef"><label>${esc(ar)}</label><select data-a="${c}" ${ro}><option value=""></option>${o.concat(vs && !o.includes(vs) ? [vs] : []).map(x => `<option ${x === vs ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>`; }
    return `<div class="ef"><label>${esc(ar)}</label><input data-a="${c}" class="${k === 'n' ? 'num' : ''}" value="${esc(v ?? '')}" ${ro}></div>`;
  }
  function rowsHtml(p) {
    const { r: [a, b], c, split, splitT } = p.rows;
    const head = `<tr>${c.map(x => `<th>${esc(x[1])}</th>`).join('')}</tr>`;
    let body = '';
    for (let i = a; i <= b; i++) {
      if (split && (i === a || i === split)) body += `<tr class="grp"><td colspan="${c.length}">${esc(i === a ? splitT[0] : splitT[1])}</td></tr>`;
      body += `<tr>${c.map(([col, , , k]) => { const a1 = col + i, v = eng.get('SUMMARY', a1);
        if (k === 'o') return `<td class="num out" data-v="${a1}">${fmtv(v)}</td>`;
        if (k === 's') { const o = opts(a1) || []; const vs = v == null ? '' : String(v); return `<td><select data-a="${a1}" ${ed ? '' : 'disabled'}><option value=""></option>${o.concat(vs && !o.includes(vs) ? [vs] : []).map(x => `<option ${x === vs ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></td>`; }
        return `<td><input data-a="${a1}" class="${k === 'n' ? 'num' : ''}" value="${esc(v ?? '')}" ${ed ? '' : 'disabled'}></td>`; }).join('')}</tr>`;
    }
    return `<table class="erows"><thead>${head}</thead><tbody>${body}</tbody></table>`;
  }
  function resultsHtml() {
    const x = eng.results(), O = eng._over || {}, LN = ['supply', 'roof', 'wall', 'erection', 'deck'];
    const lines = LN.filter(k => nz(x[k].auto) || nz(x[k].total));
    const tag = (on, k) => on ? ` <span class="pill warn" title="${L('السعر الأوتوماتيك', 'Automatic price')}">${L('معدّل', 'edited')}</span>${k ? ` <span class="link" data-rr="${k}" title="${L('رجّع الأوتوماتيك', 'Back to automatic')}">↺</span>` : ''}` : '';
    const box = (k, v, on) => ed && x.total != null ? `<input class="num ro-in ${on ? 'ed' : ''}" data-ro="${k}" value="${v == null ? '' : Math.round(v * 100) / 100}">` : money(v);
    const lbl = l => esc(String(l.label || '').replace(/^TOTAL PRICE FOR /i, '').toLowerCase());
    return `<div class="res-card"><div class="res-big"><span>${fmt(x.tonnage, 2)}</span> t</div><div class="muted">${fmt(x.weight_m2, 1)} kg/m² — ${esc(x.weight_type || '')} — ${fmt(x.area, 0)} m²</div>
      <table class="res">${lines.map(k => `<tr><td>${lbl(x[k])}${tag(x[k].edited, 'l:' + k)}${x[k].spread && !x[k].edited ? ' <span class="muted" style="font-size:10px">≈</span>' : ''}</td><td class="num">${box('l:' + k, x[k].total, x[k].edited)}</td></tr>`).join('')}
      ${x.total == null ? `<tr><td colspan="2" style="color:#fca5a5">⚠ ${L('السعر مش محسوب — في خانة ناقصة (غالباً نوع التغطية أو الخامة)', 'Price not computed — a choice is missing (usually cladding or material type)')}</td></tr>` : ''}
      <tr class="t"><td>Total${tag(x.over?.total, 'total')}</td><td class="num">${box('total', x.total, x.over?.total)}</td></tr><tr><td>VAT 15%</td><td class="num">${money(x.vat)}</td></tr>
      <tr class="g"><td>Grand Total${tag(x.over?.grand, 'grand')}</td><td class="num">${box('grand', x.grand, x.over?.grand)}</td></tr></table>
      ${x.over ? `<div class="muted" style="font-size:11px">${L('الأوتوماتيك', 'Automatic')}: ${money(x.auto.total)} / ${money(x.auto.grand)} <span class="link" data-rr="all">↺ ${L('رجّع الكل', 'reset all')}</span></div>` : ''}
      ${x.profit_pct != null ? `<div class="res-profit ${x.profit_amt < 0 ? 'neg' : ''}">${L('الربح الفعلي', 'Effective profit')}: <b>${money(x.profit_amt)}</b> — <b>${fmt(x.profit_pct * 100, 1)}%</b> ${L('على التكلفة', 'on cost')} (${fmt(x.profit_on_price * 100, 1)}% ${L('من السعر', 'of price')})</div>` : ''}
      <div class="muted" style="font-size:11px;margin-top:6px">${fmt(x.steel_t, 2)} t ${L('حديد', 'steel')} • ${fmt(x.purlins_t, 2)} t ${L('بيرلين', 'purlins')} • ${fmt(x.rods_t, 2)} t ${L('رودز', 'rods')} • ${fmt(x.roof_m2, 0)} m² ${L('سقف', 'roof')} • ${fmt(x.wall_m2, 0)} m² ${L('حوائط', 'walls')}</div></div>`;
  }
  // 2.16: the final prices are edited here only (each edited value marked; ↺ back to automatic)
  function setOver(fn) { const O = JSON.parse(JSON.stringify(eng._over || {})); fn(O); if (O.lines && !Object.keys(O.lines).length) delete O.lines; eng._over = O;
    cur.inputs = { ...(cur.inputs || {}), _over: Object.keys(O).length ? O : null }; dirty = true; estKeep(); $('#ew-dirty', B).textContent = '● ' + L('تعديلات غير محفوظة', 'Unsaved changes');
    const rs = $('.est-sum', B); if (rs) rs.innerHTML = resultsHtml(); }
  if (B._estOff) B._estOff();
  const onRoChange = e => { const t = e.target; if (!t.dataset || !t.dataset.ro || !cur) return; const k = t.dataset.ro, v = t.value.replace(/,/g, '').trim(), n = v === '' ? null : Number(v);
    if (v !== '' && !isFinite(n)) return toast(L('اكتب رقم', 'Enter a number'), true);
    setOver(O => { if (k.startsWith('l:')) { O.lines = O.lines || {}; if (n == null) delete O.lines[k.slice(2)]; else O.lines[k.slice(2)] = n; }
      else if (k === 'total') { delete O.grand; if (n == null) delete O.total; else O.total = n; } else if (k === 'grand') { delete O.total; if (n == null) delete O.grand; else O.grand = n; } }); };
  const onRoClick = e => { const t = e.target.closest && e.target.closest('[data-rr]'); if (!t || !cur) return; const k = t.dataset.rr;
    setOver(O => { if (k === 'all') { delete O.lines; delete O.total; delete O.grand; } else if (k.startsWith('l:')) { if (O.lines) delete O.lines[k.slice(2)]; } else delete O[k]; }); };
  B.addEventListener('change', onRoChange); B.addEventListener('click', onRoClick); B._estOff = () => { B.removeEventListener('change', onRoChange); B.removeEventListener('click', onRoClick); };
  function draw() {
    const prop = cur?.status === 'proposed' ? cur.proposal : null;
    const allApproved = ests.length && ests.every(e => e.status === 'approved');
    B.innerHTML = `<div class="est-top">
        ${ests.map(e => `<button class="btn ${cur && cur.id === e.id ? '' : 'ghost'} sm" data-e="${e.id}">${esc(e.building)} ${e.status === 'approved' ? '✔' : e.status === 'proposed' ? '✨' : ''}</button>`).join('')}
        ${ed ? '<button class="btn ghost sm" id="ew-add">+ مبنى</button>' : ''}<div class="grow"></div>
        ${ed ? `<button class="btn ai" id="ew-ai">✨ RAFCO AI — ${L('ابدأ التسعير', 'Start pricing')}</button>` : ''}
        ${cur && ed ? `<button class="btn" id="ew-save">حفظ</button><button class="btn green" id="ew-ok">✔ ${L('موافق — جهّز الكوتيشن', 'Approve — prepare the quotation')}</button>` : ''}
        ${cur && cur.status === 'approved' && canUnapprove() ? `<button class="btn ghost sm" id="ew-unl" title="${L('يرجّع المبنى ده مسودة علشان تعدّل وتحط أوزان جديدة في التسعير', 'Back to draft so you can edit and apply new weights')}">🔓 ${L('فك الاعتماد', 'Unlock')}</button>` : ''}
        ${cur && ed && ests.length > 1 ? `<button class="btn ghost sm" id="ew-del" title="${L('حذف المبنى ده', 'Delete this building')}">✕ ${esc(cur.building)}</button>` : ''}
        <span class="muted" id="ew-dirty"></span></div>
      ${twinHtml()}
      ${typeof rrStrip === 'function' ? rrStrip(ests) || '<span id="rr-strip"></span>' : ''}
      ${allApproved ? `<div class="msg ok">✔ الاستيميشن معتمد — العرض في تاب "عروض الأسعار".</div>` : ''}
      ${prop ? `<div class="ai-box"><div style="display:flex;gap:8px;align-items:center"><b>✨ RAFCO AI اقترح التسعير ده — راجع القيم (عليها علامة ✨) وعدّل لو محتاج، ثم اضغط "موافق".</b><div class="grow"></div>
          <button class="btn ghost sm" id="ew-rej">رفض الاقتراح</button></div>
          ${prop.summary ? `<div class="ltr" style="white-space:pre-wrap;margin-top:6px">${esc(prop.summary)}</div>` : ''}${(prop.notes || []).length ? `<div class="ltr muted" style="margin-top:4px">${prop.notes.map(esc).join('<br>')}</div>` : ''}
          ${(prop.questions || []).length ? `<div style="margin-top:6px"><b>لازم تتأكد من:</b><ul class="ltr">${prop.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ul></div>` : ''}</div>` : ''}
      ${cur?.proposal?.info?.length ? `<details class="ai-box ai-bld" id="ew-info" ${prop ? 'open' : ''}><summary><b>📋 ${L('معلومات المبنى من الملفات', 'What was read for this building')}</b> ${aiInfoCount(cur.proposal.info.filter(x => !aiChanged(x, cur)))}</summary>${canMark() ? `<div class="muted ai-hint">${L('دوس على الثقة قدام أي معلومة عشان تقول صح أو محتاجة تأكيد أو غلط.', 'Press the trust of any item to say it is right, to be checked, or wrong.')}</div>` : ''}${aiInfoHtml(cur.proposal.info, cur, canMark())}${aiToldHtml(cur.proposal, false)}</details>` : ''}
      ${cur ? `<div class="est-wrap"><div class="est-main" id="ew-body"></div><div class="est-side" id="ew-res"></div></div>` : `<div class="empty">${ed ? 'اضغط "✨ RAFCO AI — ابدأ التسعير" يقرأ ملفات المشروع ويملا الشيت، أو "+ مبنى" تبدأ يدوي.' : 'لا يوجد استيميشن بعد'}</div>`}`;
    if (!B._rrOn) { B._rrOn = true; B.addEventListener('click', e => { const x = e.target.closest?.('[data-rr-open]'); if (x) RR.here?.open(x.dataset.rrOpen)?.catch?.(fail); }); }
    $$('[data-tw]', B).forEach(b => b.onclick = () => { b.disabled = true; copyTwin(ests[Number(b.dataset.tw)]).catch(fail).finally(() => { b.disabled = false; }); });
    if (typeof psDraw === 'function') psDraw(B, { r, ed, ests: () => ests, cur: () => cur, ask: () => askClaudeEstimate(false, true), form: () => { if (!fixForm) { fixForm = document.createElement('div'); fixForm.className = 'ps-words'; askClaudeEstimate(true, false, fixForm); } return fixForm; }, field: cellField, save: setValues, add: () => addBuilding(), approve, agree,
      calc: e => e === cur ? eng : Est.create({ ...defaults, ...(e.inputs || {}) }),
      open: async e => { if (dirty && !(ed && cur?.status !== 'approved' ? await save(true) : await confirmBox('في تعديلات مش محفوظة. تكمل؟'))) return false; open(e); return true; }, show: v => { if (view !== v) { view = v; draw(); } } });
    $$('[data-e]', B).forEach(b => b.onclick = async () => { if (dirty && !(await confirmBox('في تعديلات مش محفوظة. تكمل؟'))) return; open(ests.find(e => String(e.id) === b.dataset.e)); });
    if (ed) { $('#ew-add', B).onclick = addBuilding; $('#ew-ai', B).onclick = () => askClaudeEstimate(); aiPendingBanner(); }
    if (!cur) return;
    $$('[data-ais]', B).forEach(b => b.onclick = () => markInfo(Number(b.dataset.ais)));
    if (ed) { $('#ew-save', B).onclick = () => save(); $('#ew-ok', B).onclick = approve; const rj = $('#ew-rej', B); if (rj) rj.onclick = rejectProposal; }
    if ($('#ew-del', B)) $('#ew-del', B).onclick = del;
    if ($('#ew-unl', B)) $('#ew-unl', B).onclick = unapprove;
    // round 10: tabs at the bottom — SUMMARY / PRICING / BOQ (no side box)
    $('.est-wrap', B).insertAdjacentHTML('afterend', `<div class="est-tabs">${[['bld', L('🏗 المبنى', '🏗 Building')], ['pricing', L('💰 التسعير', '💰 Pricing')], ['boq', 'BOQ' + ((r.boq?.items || []).length ? ` (${r.boq.items.length})` : '')]].map(([k, t]) => `<a data-ev="${k}" class="${view === k ? 'active' : ''}">${t}</a>`).join('')}</div>`);
    $$('[data-ev]', B).forEach(a => a.onclick = () => { view = a.dataset.ev; draw(); });
    if (view === 'bld' || view === 'panels' || view === 'design') { view = 'bld'; drawBuilding(prop); } else if (view === 'boq') { if (typeof boqTab === 'function') boqTab($('#ew-body', B), r, ed); } else if (view === 'inst') { if (typeof instPlanTab === 'function') instPlanTab($('#ew-body', B), cur, ed, eng); }
    else drawPricing();
    $('#ew-res', B).remove(); $('.est-main', B).style.flex = '1';
    if (view !== 'boq' && view !== 'inst') $('#ew-body', B).insertAdjacentHTML('afterbegin', `<div class="est-sum">${resultsHtml()}</div>`);
  }
  // 2.29 (N39): ONE tab "المبنى" — the data & quantities panels and the RAFCO-Frame design together, with ONE copy of
  // the shared values: the dimensions are kept the same both ways, and the cladding specification is typed once here
  // (type / core / panel and skin thickness from the pricing choice, colour / coat / inner skin / density / accessories
  // in the cladding panel). The design, the prices and the quotation all read it from here.
  function setC(a1, v) { eng.set('SUMMARY', a1, v); cur.inputs = { ...(cur.inputs || {}), ['SUMMARY!' + a1]: v }; if (CLAD_DEP.includes(a1)) cladApply();
    const i = $(`[data-a="${a1}"]`, B); if (i && document.activeElement !== i) i.value = v ?? ''; }
  function drawBuilding(prop) {
    drawPanels(prop); cspecUI();
    if (typeof rfTab !== 'function') return;
    $('#ew-body', B).insertAdjacentHTML('beforeend', `<div class="bld-rf"><h3 class="bld-h">📐 ${L('التصميم بـ RAFCO-Frame', 'Design with RAFCO-Frame')}</h3>
      <div class="muted">${L('الأبعاد ومواصفة التغطية مكتوبة مرة واحدة بس فوق، والتصميم بياخدها منها. لو غيّرت بُعد هنا بيتغير فوق كمان.', 'Dimensions and the cladding specification are typed once above and the design takes them from there. A dimension changed here changes above too.')}</div><div id="bld-rf"></div></div>`);
    RF_CSPEC = () => cspecRF(k => eng.get('SUMMARY', k), (cur.inputs || {})._cspec);
    const el = $('#bld-rf', B);
    rfTab(el, { r, est: () => cur, eng, ed, blds, save, redraw: draw, markDirty, setCell: setC, unlock: unapprove, show: v => { view = v; draw(); $('.est-wrap', B)?.scrollIntoView({ block: 'start' }); } }).then(() => bldSync(el)).catch(e => console.warn(e));
  }
  const BLD_GEO = ['span', 'length', 'eave', 'bays', 'slope'], BLD_CELL = ['B8', 'B9', 'B10', 'B12', 'F68', 'H68'];
  function bldSync(el) {
    const form = $('#rf-form', el); if (!form || !$('[data-rf]', form)) return;
    // the cladding specification lives in the cladding panel → hide its copy in the design form
    $$('[data-rf]', form).forEach(i => { if (RF_CLAD.includes(i.dataset.rf)) { const d = i.closest('.ef'); if (d) { d.classList.add('cs-hide'); d.dataset.cspec = '1'; } } });
    $$('.panel', form).forEach(p => { const efs = $$('.ef', p); if (efs.length && efs.every(d => d.dataset.cspec)) p.classList.add('cs-hide'); });
    const rfIn = k => $(`[data-rf="${k}"]`, form);
    const toRF = () => { const g = a => { const v = Number(eng.get('SUMMARY', a)); return isFinite(v) && v > 0 ? v : null; };
      const set = (k, v) => { const i = rfIn(k); if (i && v != null && String(i.value).trim() !== String(v)) { i.value = String(v); i.dispatchEvent(new Event('change')); } };
      set('span', g('B8')); set('length', g('B9')); set('eave', g('B10'));
      const nb = g('B12'), bi = rfIn('bays'); if (bi && nb) { const cur0 = rfGeoCells({ bays: bi.value, length: rfIn('length')?.value }).find(x => x[0] === 'B12'); if (!cur0 || cur0[1] !== nb) set('bays', nb); }
      const si = rfIn('slope'), r1 = g('F68'), r2 = g('H68'); if (si && r1 && r2) { const now = rfGeoCells({ slope: si.value }); const same = now.length && now[0][1] === r1 && now[1][1] === r2;
        if (!same) set('slope', /:/.test(si.value) || !si.value.trim() ? `${r1}:${r2}` : Math.round(r1 / r2 * 10000) / 10000); }
      // the cladding and the block wall too: they used to stay at the engine's own defaults (75 mm panels, no block wall)
      const S0 = bldShell(a => eng.get('SUMMARY', a), (cur.inputs || {})['SUMMARY!B11'] != null);
      for (const k of ['block', 'block_h', 'roof', 'wall']) { const i = rfIn(k); if (!i || S0[k] == null) continue;
        if (i.tagName === 'SELECT' && ![...i.options].some(o => o.value === S0[k])) i.insertAdjacentHTML('beforeend', `<option value="${esc(S0[k])}">${esc(S0[k])}</option>`);
        set(k, S0[k]); i.disabled = true; i.title = L('من بيانات المبنى فوق', 'From the building data above'); }
      rfDiff(el, form); };
    toRF();
    const fromRF = () => { const f = {}; BLD_GEO.forEach(k => { const i = rfIn(k); if (i) f[k] = i.value.trim(); });
      let n = 0; for (const [a, v] of rfGeoCells(f)) if (String(eng.get('SUMMARY', a) ?? '') !== String(v)) { setC(a, v); n++; }
      if (n) { refreshVals(); markDirty(); } };
    BLD_GEO.forEach(k => rfIn(k)?.addEventListener('change', fromRF));
    if (!['B8', 'B9', 'B10'].every(a => Number(eng.get('SUMMARY', a)) > 0)) fromRF();   // an older estimate: the dimensions were only in the design
    $$('[data-a]', $('.panels', B)).forEach(i => { if (BLD_CELL.includes(i.dataset.a) || BLD_SHELL.includes(i.dataset.a)) i.addEventListener('change', () => setTimeout(toRF, 0)); });
  }
  // the extra cladding specification (quotation + design), stored with the estimate in inputs._cspec
  function cspecUI() {
    const anchor = $('[data-a="B17"]', B)?.closest('.panel'); if (!anchor) return;
    const C = (cur.inputs || {})._cspec || {}, dis = ed ? '' : 'disabled';
    const roof = cladParse(eng.get('SUMMARY', 'B16')), wall = cladParse(eng.get('SUMMARY', 'B17')) || cladParse(eng.get('SUMMARY', 'B74'));
    const line = (t, c) => c ? `${t}: <b class="ltr">${esc(cladText(c))}</b>` : '';
    anchor.insertAdjacentHTML('beforeend', `<div class="cspec"><h5>🎨 ${L('مواصفة التغطية — للتصميم والكوتيشن', 'Cladding specification — for the design and the quotation')}</h5>
      <div class="muted" id="cs-from">${[line(L('السقف', 'Roof'), roof), line(L('الحوائط', 'Walls'), wall)].filter(Boolean).join(' · ') || L('اختار نوع تغطية السقف والحوائط فوق (النوع والعزل وتخانة الصاج)', 'Choose the roof and wall cladding types above (type, core and skin thickness)')}</div>
      <div class="efs">${CSPEC_F.map(([k, ar, en, d]) => `<div class="ef"><label>${L(ar, en)}</label><input data-cs="${k}" class="ltr" value="${esc(C[k] ?? '')}" placeholder="${esc(d)}" ${dis}></div>`).join('')}</div></div>`);
    $$('[data-cs]', anchor).forEach(i => i.addEventListener('change', () => { const c = { ...((cur.inputs || {})._cspec || {}) }; const v = i.value.trim(); if (v) c[i.dataset.cs] = v; else delete c[i.dataset.cs];
      cur.inputs = { ...(cur.inputs || {}), _cspec: c }; markDirty(); }));
    ['B16', 'B17', 'B74'].forEach(a => $(`[data-a="${a}"]`, B)?.addEventListener('change', () => { const r0 = cladParse(eng.get('SUMMARY', 'B16')), w0 = cladParse(eng.get('SUMMARY', 'B17')) || cladParse(eng.get('SUMMARY', 'B74'));
      const e = $('#cs-from', B); if (e) e.innerHTML = [line(L('السقف', 'Roof'), r0), line(L('الحوائط', 'Walls'), w0)].filter(Boolean).join(' · ') || ''; }));
  }
  function drawPanels(prop) {
    const marked = new Set(Object.keys(prop?.inputs || {}).map(k => k.split('!')[1]));
    $('#ew-body', B).innerHTML = `<div class="panels">${EST_PANELS.map(p => `<div class="panel ${p.rows ? 'wide' : ''}"><h4>${p.ico} ${esc(p.t)}</h4>
        ${p.rows ? rowsHtml(p) : ''}<div class="efs">${(p.f || []).map(([c, ar, , k]) => fieldHtml(c, ar, k)).join('')}</div></div>`).join('')}</div>`;
    $$('[data-a]', B).forEach(el => { if (marked.has(el.dataset.a)) el.classList.add('ai-mark'); });
    wireInputs('SUMMARY');
    cladUI();
  }
  // 2.16: cladding areas from the building dimensions (roof with the slope, side walls, end walls gable / mono-slope)
  //       and the doors / windows table → wall deduction + count. Auto values stay editable ("edited by hand" + ↺).
  const CLAD = ['C68', 'C73', 'C74', 'C75', 'F80'], CLAD_DEP = ['B8', 'B9', 'B10', 'B11', 'F68', 'H68', 'G69', 'B16', 'B17', 'B74'];
  const CLAD_TYPE = { C68: 'B16', C73: 'B17', C74: 'B74', C75: 'B17', F80: 'B17' };   // an area is filled only when its cladding type is chosen
  const man = () => (cur.inputs || {})._man || {};
  function cladCalc() {
    const g = a => Number(eng.get('SUMMARY', a)) || 0, W = g('B8'), Lg = g('B9'), He = Math.max(0, g('B10') - g('B11')), rise = g('F68'), run = g('H68') || 1, sl = rise / run;
    const mono = /MONO/i.test(String(eng.get('SUMMARY', 'G69') || '')), doors = (cur.inputs || {})._doors || [];
    const r2 = v => Math.round(v * 100) / 100;
    return { C68: r2(W * Lg * Math.sqrt(1 + sl * sl)), C73: r2(2 * Lg * He), C74: r2(2 * (W * He + (mono ? W * W * sl / 2 : W * W * sl / 4))),
      C75: r2(doors.reduce((a, d) => a + nz(d.w) * nz(d.h) * nz(d.n), 0)), F80: doors.reduce((a, d) => a + nz(d.n), 0) };
  }
  function cladApply() {
    if (!cur || !(Number(eng.get('SUMMARY', 'B8')) && Number(eng.get('SUMMARY', 'B9')))) return false;
    const v = cladCalc(), M = man(); let ch = false;
    for (const c of CLAD) { if (M[c]) continue; if (!String(eng.get('SUMMARY', CLAD_TYPE[c]) ?? '').trim()) continue; if (c === 'C75' || c === 'F80') { if (!((cur.inputs || {})._doors || []).length) continue; }
      if (Number(eng.get('SUMMARY', c)) !== v[c]) { eng.set('SUMMARY', c, v[c]); cur.inputs = { ...(cur.inputs || {}), ['SUMMARY!' + c]: v[c] }; ch = true; } }
    return ch;
  }
  function cladMarks() {
    const M = man();
    CLAD.forEach(c => { const el = $(`[data-a="${c}"]`, B); if (!el) return; const f = el.closest('.ef'); if (!f) return; $('.cl-tag', f)?.remove();
      f.querySelector('label').insertAdjacentHTML('beforeend', M[c] ? ` <span class="cl-tag pill warn">${L('معدّل يدوي', 'edited by hand')} <span class="link" data-clr="${c}" title="${L('رجّع الأوتوماتيك', 'Back to automatic')}">↺</span></span>` : ` <span class="cl-tag muted" style="font-size:10px">⚙ ${L('أوتوماتيك', 'auto')}</span>`); });
    $$('[data-clr]', B).forEach(a => a.onclick = () => { const M2 = { ...man() }; delete M2[a.dataset.clr]; cur.inputs = { ...(cur.inputs || {}), _man: M2 }; cladApply(); refreshVals(); cladMarks(); markDirty(); });
  }
  function refreshVals() { $$('[data-a]', B).forEach(i => { if (document.activeElement !== i && i.tagName === 'INPUT') { const v = eng.get('SUMMARY', i.dataset.a); if (CLAD.includes(i.dataset.a)) i.value = v ?? ''; } });
    $$('[data-v]', B).forEach(td => { if (!/^[A-Z]+\d+$/.test(td.dataset.v)) return; td.innerHTML = fmtv(eng.get(view === 'pricing' ? 'PRICING' : 'SUMMARY', td.dataset.v)); });
    const rs = $('.est-sum', B); if (rs) rs.innerHTML = resultsHtml(); }
  function markDirty() { dirty = true; $('#ew-dirty', B).textContent = '● ' + L('تعديلات غير محفوظة', 'Unsaved changes'); estKeep(); }
  function cladUI() {
    const anchor = $('[data-a="C75"]', B)?.closest('.panel'); if (!anchor) return;
    if (!(cur.inputs || {})._clad) {   // an estimate from before 2.16: the values already typed count as typed by hand
      const M0 = {}; CLAD.forEach(c => { if (Number(eng.get('SUMMARY', c))) M0[c] = true; }); cur.inputs = { ...(cur.inputs || {}), _clad: 1, _man: { ...M0, ...man() } }; }
    if (ed && cur.status !== 'approved' && cladApply()) { refreshVals(); markDirty(); }
    const doors = (cur.inputs || {})._doors || [];
    anchor.insertAdjacentHTML('beforeend', `<div class="dw-box"><h4>🚪 ${L('الأبواب والشبابيك — الخصم من الحوائط', 'Doors & windows — wall deduction')}</h4>
      <table class="erows"><thead><tr><th>${L('النوع', 'Type')}</th><th>${L('العرض m', 'Width m')}</th><th>${L('الارتفاع m', 'Height m')}</th><th>${L('العدد', 'Qty')}</th><th>${L('المساحة m²', 'Area m²')}</th><th></th></tr></thead><tbody>
      ${doors.map((d, i) => `<tr><td><select data-dw="${i}" data-k="t" ${ed ? '' : 'disabled'}>${[['door', L('باب', 'Door')], ['rolling', L('باب رول', 'Rolling door')], ['window', L('شباك', 'Window')], ['louver', L('لوفر', 'Louver')]].map(([k, t]) => `<option value="${k}" ${d.t === k ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
        ${['w', 'h', 'n'].map(k => `<td><input class="num" data-dw="${i}" data-k="${k}" value="${esc(d[k] ?? '')}" ${ed ? '' : 'disabled'}></td>`).join('')}<td class="num">${fmt(nz(d.w) * nz(d.h) * nz(d.n), 2)}</td><td>${ed ? `<span class="del-line" data-dwx="${i}">✕</span>` : ''}</td></tr>`).join('')
        || `<tr><td colspan="6" class="muted">${L('مفيش — ضيف الأبواب والشبابيك والخصم والعدد بيتحسبوا لوحدهم', 'None — add doors and windows; the deduction and the count are worked out')}</td></tr>`}</tbody>
      <tfoot><tr><td colspan="3"></td><td class="num"><b>${fmt(doors.reduce((a, d) => a + nz(d.n), 0))}</b></td><td class="num"><b>${fmt(doors.reduce((a, d) => a + nz(d.w) * nz(d.h) * nz(d.n), 2), 2)}</b></td><td></td></tr></tfoot></table>
      ${ed ? `<button class="btn ghost sm" id="dw-add">+ ${L('باب / شباك', 'Door / window')}</button>` : ''}</div>`);
    const setDoors = ds => { cur.inputs = { ...(cur.inputs || {}), _doors: ds }; const M2 = { ...man() }; delete M2.C75; delete M2.F80; cur.inputs._man = M2; cladApply(); markDirty(); drawPanels(cur?.status === 'proposed' ? cur.proposal : null); };
    $('#dw-add', B)?.addEventListener('click', () => setDoors([...doors, { t: 'door', w: '', h: '', n: 1 }]));
    $$('[data-dwx]', B).forEach(x => x.onclick = () => setDoors(doors.filter((_, i) => i !== Number(x.dataset.dwx))));
    $$('[data-dw]', B).forEach(x => x.onchange = () => { const ds = doors.map(d => ({ ...d })), d = ds[Number(x.dataset.dw)], k = x.dataset.k; d[k] = k === 't' ? x.value : (x.value === '' ? '' : Number(x.value)); setDoors(ds); });
    cladMarks(); accUI();
  }
  function accUI() {
    const anchor = $('[data-a="C75"]', B)?.closest('.panel'); if (!anchor) return; $('.acc-box', anchor)?.remove();
    const g = a => eng.get('SUMMARY', a), A = (cur.inputs || {})._acc || {}, X = accCalc(g, (cur.inputs || {})._doors || [], A); if (!X.lines.length) return;
    const w = ed && cur.status !== 'approved', dis = w ? '' : 'disabled', now = Number(g('C80')) || 0, lines = Number(g('F79')) || 0, same = Math.abs(now - X.flash) < 0.06 && lines === X.gut;
    const unit = { m: L('م', 'm'), line: L('خط', 'lines'), pc: L('مسمار', 'pcs'), tube: L('أنبوبة', 'tubes') };
    const row = x => `<tr><td>${x.t}</td><td class="muted" dir="auto">${esc(x.how)}</td><td><input class="num ${x.ed ? 'ed' : ''}" data-ac="${x.k}" value="${esc(x.q)}" ${dis}>${x.ed ? ` <span class="muted">${fmt(x.auto, 1)}</span>${w ? ` <span class="link" data-acr="${x.k}" title="${L('رجّع الأوتوماتيك', 'Back to automatic')}">↺</span>` : ''}` : ''}</td><td>${unit[x.u]}</td></tr>`;
    const priced = X.lines.filter(x => x.u === 'm' || x.u === 'line'), buy = X.lines.filter(x => x.u === 'pc' || x.u === 'tube');
    const state = same && A.ok ? `<div class="msg ok" data-acs="ok">✔ ${L('اتراجعت ودخلت التسعير', 'Reviewed and in the price')}</div>`
      : `<div class="msg ${now ? 'wait' : 'err'}" data-acs="${now ? 'diff' : 'none'}">⚠ ${now ? L(`اللي في التسعير دلوقتي: فلاشينج ${fmt(now, 1)} م وجتر ${fmt(lines)} خط. الجدول ده مختلف أو لسه ما اتراجعش.`, `In the price now: ${fmt(now, 1)} m flashing and ${fmt(lines)} gutter lines. This table differs or is not reviewed yet.`) : L('الفلاشينج في التسعير دلوقتي صفر، فسعر التغطية مش شامله.', 'Flashing in the price is zero now, so the cladding price does not include it.')}</div>`;
    anchor.insertAdjacentHTML('beforeend', `<div class="dw-box acc-box"><h4>🔩 ${L('إكسسوارات التغطية — من مقاسات المبنى', 'Cladding accessories — from the building dimensions')}</h4>${state}
      ${['B45', 'B46'].some(c => (cur.inputs || {})['PRICING!' + c] != null) ? `<div class="msg wait" data-acs="typed">${L('سعر متر التغطية مكتوب بالإيد في التسعير، فالفلاشينج مش بيتضاف عليه لوحده.', 'The cladding price per m² was typed by hand in Pricing, so flashing is not added to it automatically.')}</div>` : ''}
      <table class="erows"><thead><tr><th>${L('البند', 'Item')}</th><th>${L('الحساب', 'How')}</th><th>${L('الكمية', 'Qty')}</th><th></th></tr></thead><tbody>
      <tr class="grp"><td colspan="4">${L('بيدخل في سعر التغطية', 'Goes into the cladding price')}</td></tr>${priced.map(row).join('')}
      <tr><td colspan="2"><b>${L('إجمالي الفلاشينج', 'Total flashing')}</b></td><td class="num"><b data-act>${fmt(X.flash, 1)}</b></td><td>${unit.m}</td></tr>
      ${buy.length ? `<tr class="grp"><td colspan="4">${L('كميات للشراء بس — سعرها داخل بند المستهلكات لكل م² في الشيت', 'For buying only — priced inside the sheet\'s consumables per m²')}</td></tr>${buy.map(row).join('')}` : ''}</tbody></table>
      <details><summary>${L('معدلات الحساب (افتراض، راجعها)', 'Rates used (assumed, please check)')}</summary><div class="efs">${ACC_RATE_F.map(([k, ar, en]) => `<div class="ef"><label>${L(ar, en)}</label><input class="num" data-acq="${k}" value="${esc(X.R[k])}" ${dis}></div>`).join('')}</div></details>
      ${w && !(same && A.ok) ? `<button class="btn green sm" id="ac-ok">✔ ${L('راجعتها — حطها في التسعير', 'Reviewed — put them in the price')}</button>` : ''}</div>`);
    if (!w) return;
    const put = fn => { const a = JSON.parse(JSON.stringify((cur.inputs || {})._acc || {})); fn(a); cur.inputs = { ...(cur.inputs || {}), _acc: a }; markDirty(); accUI(); };
    const num = x => { const v = x.value.trim(), q = Number(v); if (v !== '' && !(q >= 0)) { toast(L('اكتب رقم', 'Enter a number'), true); accUI(); return; } return v === '' ? null : q; };
    const set = (a, key, k, v) => { a[key] = { ...(a[key] || {}) }; if (v == null) delete a[key][k]; else a[key][k] = v; delete a.ok; };
    $$('[data-ac]', anchor).forEach(x => x.onchange = () => { const v = num(x); if (v !== undefined) put(a => set(a, 'over', x.dataset.ac, v)); });
    $$('[data-acr]', anchor).forEach(x => x.onclick = () => put(a => set(a, 'over', x.dataset.acr, null)));
    $$('[data-acq]', anchor).forEach(x => x.onchange = () => { const v = num(x); if (v !== undefined) put(a => set(a, 'rate', x.dataset.acq, v)); });
    if ($('#ac-ok', anchor)) $('#ac-ok', anchor).onclick = () => { for (const [c, v] of [['C80', X.flash], ['F79', X.gut]]) { eng.set('SUMMARY', c, v); cur.inputs = { ...(cur.inputs || {}), ['SUMMARY!' + c]: v }; }
      put(a => { a.ok = { at: new Date().toISOString(), by: S.user?.id || null }; }); const f = $('[data-a="F79"]', B); if (f) f.value = X.gut; refreshVals(); };
  }
  function wireInputs(sh) {
    $$('[data-a]', B).forEach(inp => inp.addEventListener('change', () => {
      const a1 = inp.dataset.a; const v = inp.value.trim(); const num = v !== '' && !isNaN(Number(v)) ? Number(v) : v;
      eng.set(sh, a1, num === '' ? null : num);
      cur.inputs = { ...(cur.inputs || {}), [sh + '!' + a1]: num === '' ? null : num };
      if (sh === 'SUMMARY' && CLAD.includes(a1)) { cur.inputs._man = { ...man(), [a1]: true }; cladMarks(); }
      if (sh === 'SUMMARY' && CLAD_DEP.includes(a1) && cladApply()) refreshVals();
      if (sh === 'SUMMARY' && $('[data-a="C75"]', B)) accUI();
      dirty = true; $('#ew-dirty', B).textContent = '● تعديلات غير محفوظة'; estKeep();
      $$('[data-v]', B).forEach(td => { td.innerHTML = fmtv(eng.get(sh, td.dataset.v)); });
      const rs = $('.est-sum', B); if (rs) rs.innerHTML = resultsHtml();
    }));
  }
  function drawSheet(sh) {
    const T = EST_TEMPLATE, maxRow = T.sheets[sh].length, maxCol = sh === 'SUMMARY' ? 9 : Math.max(...T.sheets[sh].map(x => x.length), ...[...EST_INPUTS[sh]].map(a => Est.parse(a).col + 1));
    const edit = ed;
    let html = `<div style="margin-bottom:6px"><span class="link" id="ew-pan">← رجوع للوحات</span> ${sh === 'PRICING' ? '<span class="muted">— أسعار الوحدات (التعديل هنا للمشروع ده بس؛ "حفظ الأسعار كافتراضية" للمدير)</span>' : ''}</div>
      <div class="tbl-wrap xl" style="max-height:calc(100vh - 330px)"><table class="xlsheet"><thead><tr><th></th>${Array.from({ length: maxCol }, (_, c) => `<th>${Est.colL(c)}</th>`).join('')}</tr></thead><tbody>`;
    for (let r0 = 0; r0 < maxRow; r0++) {
      const cells = []; let any = false;
      for (let c = 0; c < maxCol; c++) {
        const a1 = Est.colL(c) + (r0 + 1), isIn = EST_INPUTS[sh].has(a1), raw = (T.sheets[sh][r0] || [])[c];
        if (isIn) { any = true; const dv = T.dv[sh]?.[a1]; const v = eng.get(sh, a1);
          if (dv) { const o = eng.list(dv.sheet, dv.range); const vs = v == null ? '' : String(v);
            cells.push(`<td class="in"><select data-a="${a1}" ${edit ? '' : 'disabled'}><option value=""></option>${o.concat(vs && !o.includes(vs) ? [vs] : []).map(x => `<option ${x === vs ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></td>`);
          } else cells.push(`<td class="in"><input data-a="${a1}" value="${esc(v ?? '')}" ${edit ? '' : 'disabled'}></td>`);
        } else if (raw !== null && raw !== undefined && raw !== '') { any = true; cells.push(`<td class="${typeof raw === 'string' && raw[0] === '=' ? 'fx' : 'lbl'}" data-v="${a1}">${fmtv(eng.get(sh, a1))}</td>`); }
        else cells.push('<td></td>');
      }
      if (any) html += `<tr><th>${r0 + 1}</th>${cells.join('')}</tr>`;
    }
    $('#ew-body', B).innerHTML = html + '</tbody></table></div>';
    if ($('#ew-pan', B)) $('#ew-pan', B).onclick = () => { view = 'bld'; draw(); };
    wireInputs(sh);
  }
  // round 12: native pricing screens (no Excel grid) — the same PRICING cells, shown as cards with icons
  function drawPricing() {
    const sh = 'PRICING', IN = EST_INPUTS.PRICING, dvs = EST_TEMPLATE.dv.PRICING || {};
    const OVR = new Set(['B45', 'B46']);   // cladding price per m²: automatic from the cladding type, can be typed over (↺ back to automatic)
    const cell = (a1, k) => { const v = eng.get(sh, a1);
      if (OVR.has(a1) && ed) { const on = (cur.inputs || {})[sh + '!' + a1] != null; return `<input data-a="${a1}" class="num ${on ? 'ed' : ''}" value="${esc(v == null ? '' : Math.round(Number(v) * 100) / 100)}" title="${L('سعر المتر — بيتحسب من نوع التغطية، وتقدر تكتب سعرك', 'Price per m² — from the cladding type, or type your own')}">${on ? ` <span class="link" data-rst="${a1}" title="${L('رجّع السعر الأوتوماتيك', 'Back to the automatic price')}">↺</span>` : ''}`; }
      if (!IN.has(a1)) return `<b class="pv" data-v="${a1}">${fmtv(v)}</b>`;
      const dv = dvs[a1]; if (dv) { const o = eng.list(dv.sheet, dv.range); const vs = v == null ? '' : String(v);
        return `<select data-a="${a1}" ${ed ? '' : 'disabled'}><option value=""></option>${o.concat(vs && !o.includes(vs) ? [vs] : []).map(x => `<option ${x === vs ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`; }
      return `<input data-a="${a1}" class="num" value="${esc(v ?? '')}" ${ed ? '' : 'disabled'}>`; };
    const fld = (a1, ar, en, unit) => `<div class="ef"><label>${esc(L(ar, en))}${unit ? ` <span class="muted">(${unit})</span>` : ''}</label>${cell(a1)}</div>`;
    const card = (ico, ar, en, inner, wide) => `<div class="panel pcard ${wide ? 'wide' : ''}"><h4><span class="pico">${ico}</span> ${esc(L(ar, en))}</h4>${inner}</div>`;
    const ITEMS = [[37, 'قطاعات مدرفلة', 'Rolled sections'], [38, 'قطاعات مجمعة (Built-up)', 'Built-up'], [39, 'مسامير وأنكور', 'Bolts & anchors'], [40, 'درابزين', 'Handrails'], [41, 'سلالم / متنوعات', 'Ladders / misc'],
      [42, 'بيرلين وجيرت', 'Purlins & girts'], [43, 'جريتنج', 'Grating'], [44, 'شيكر بليت', 'Chequered plates'], [45, 'تغطية السقف', 'Roof cladding'], [46, 'تغطية الحوائط', 'Wall cladding'], [47, 'ميتال ديك', 'Metal deck']];
    const showAll = !!S._prAll, num = a => Number(eng.get(sh, a)) || 0;
    const rows = ITEMS.filter(([r]) => showAll || num('C' + r) > 0);
    const nm = (r, ar, en) => { const a = eng.get(sh, 'A' + r); const sub = typeof a === 'string' && a && [41, 43, 45, 46].includes(r) ? a.replace(/^(ROOF|WALL) Cladding Type - /i, '') : '';
      return esc(L(ar, en)) + (sub ? `<div class="muted ltr" style="font-size:11px;font-weight:400">${esc(sub.slice(0, 40))}</div>` : ''); };
    const items = `<div class="tbl-wrap"><table class="erows ptab"><thead><tr><th>${L('البند', 'Item')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('سعر الخامة / طن', 'Material price / t')}</th><th>${L('ساعات تصنيع / طن', 'Fab. hours / t')}</th>
        <th>${L('مستهلكات / طن', 'Consumables / t')}</th><th>${L('الدهان', 'Painting')}</th><th>${L('مكان النقل', 'Transport zone')}</th><th>${L('الخامة', 'Material')}</th><th>${L('التصنيع', 'Fabrication')}</th><th>${L('الدهان', 'Painting')}</th>
        <th>${L('توريد + تصنيع', 'Supply + fab.')}</th><th>${L('التركيب', 'Erection')}</th></tr></thead><tbody>
      ${rows.map(([r, ar, en]) => `<tr><td style="min-width:130px"><b>${nm(r, ar, en)}</b></td><td class="num">${cell('C' + r)}</td><td>${cell('B' + r)}</td><td>${IN.has('F' + r) ? cell('F' + r) : ''}</td><td>${IN.has('I' + r) ? cell('I' + r) : ''}</td>
        <td>${IN.has('K' + r) ? cell('K' + r) : ''}</td><td>${cell('T' + r)}</td><td class="num">${cell('E' + r)}</td><td class="num">${cell('J' + r)}</td><td class="num">${cell('S' + r)}</td><td class="num">${cell('Y' + r)}</td><td class="num">${cell('Z' + r)}</td></tr>`).join('')
        || `<tr><td colspan="12" class="muted">${L('مفيش كميات لسه — املا تاب المبنى الأول', 'No quantities yet — fill the Building tab first')}</td></tr>`}</tbody></table></div>
      <label class="chk" style="margin-top:6px"><input type="checkbox" id="pr-all" ${showAll ? 'checked' : ''}> ${L('اظهر كل البنود (حتى اللي كميتها صفر)', 'Show all items (incl. zero quantity)')}</label>`;
    const fire = `<table class="erows mini"><thead><tr><th></th><th>1 hr</th><th>1.5 hr</th><th>2 hr</th></tr></thead><tbody>${[[15, 'تقيل', 'Heavy'], [16, 'متوسط', 'Medium'], [17, 'خفيف', 'Light']].map(([r, ar, en]) =>
      `<tr><td>${L(ar, en)}</td><td>${cell('P' + r)}</td><td>${cell('Q' + r)}</td><td>${cell('R' + r)}</td></tr>`).join('')}</tbody></table>`;
    $('#ew-body', B).innerHTML = `<div class="ohp-bar"><b>${L('المصاريف العمومية والربح', 'Overhead & profit')}</b>${fld('Q22', 'المصاريف العمومية', 'Overhead', '0.135 = 13.5%')}${fld('Q23', 'نسبة الربح', 'Profit', '0.15 = 15%')}<span class="muted">${L('السعر النهائي بيتعدل من صندوق النتيجة', 'The final price is edited in the results box')}</span></div>
      <div class="msg">${L('💡 الأسعار هنا للمشروع ده بس. اختار الدهان ومكان النقل لكل بند، والنتيجة بتتحسب فوراً.', '💡 Prices here apply to this project only. Pick painting and transport per item; totals update instantly.')}</div>
      <div class="panels">
        ${card('📦', 'البنود والأسعار', 'Items & prices', items, true)}
        ${card('⚙️', 'إعدادات عامة', 'General', `<div class="efs">${fld('B12', 'نسبة الهالك', 'Scrap %', '0.05 = 5%')}${fld('G37', 'سعر ساعة التصنيع', 'Fabrication hour price', 'SAR')}${fld('D59', 'العمولة', 'Commission', '0.02 = 2%')}</div>`)}
        ${card('🎨', 'أسعار الدهان', 'Painting prices', `<div class="efs">${fld('J11', 'البرايمر / لتر', 'Primer / litre', 'SAR')}${fld('K11', 'تنر البرايمر', 'Primer thinner', 'SAR')}${fld('J12', 'الطبقة الوسطى / لتر', 'Intermediate / litre', 'SAR')}${fld('K12', 'تنر الوسطى', 'Intermediate thinner', 'SAR')}${fld('J13', 'الطبقة النهائية / لتر', 'Top coat / litre', 'SAR')}${fld('K13', 'تنر النهائية', 'Top coat thinner', 'SAR')}${fld('I16', 'مقاومة الحريق المطلوبة', 'Fire rating required')}</div>
          <div class="muted" style="margin:8px 0 4px">${L('سعر دهان الحريق / طن', 'Fire-rated paint price / t')}</div>${fire}`)}
        ${card('🚚', 'النقل', 'Transport', `<div class="efs">${fld('J21', 'نقلة حوالين الرياض', 'Trip around Riyadh', 'SAR')}${fld('J22', 'نقلة حوالين البحر الأحمر', 'Trip around Red Sea', 'SAR')}${fld('J23', 'نقلة حوالين الدمام', 'Trip around Dammam', 'SAR')}${fld('L21', 'أقصى حمولة للعربية', 'Max load per truck', 't')}</div>`)}
        ${card('🏗', 'التركيب', 'Erection', `<div class="efs">${fld('V36', 'المعدات', 'Equipment')}${fld('I8', 'طن — شامل المعدات', 'Per ton incl. equipment', 'SAR')}${fld('J8', 'م² — شامل المعدات', 'Per m² incl. equipment', 'SAR')}${fld('I9', 'طن — بدون معدات', 'Per ton excl. equipment', 'SAR')}${fld('J9', 'م² — بدون معدات', 'Per m² excl. equipment', 'SAR')}</div>`)}
        ${card('▦', 'أسعار الجريتنج / م²', 'Grating prices / m²', `<div class="efs">${fld('V24', 'Grating 50x3', 'Grating 50x3', 'SAR')}${fld('V25', 'Grating 30x3', 'Grating 30x3', 'SAR')}${fld('V26', 'Grating 30x5', 'Grating 30x5', 'SAR')}</div>`)}
        ${card('🧾', 'الإجمالي', 'Totals', `<table class="erows mini"><tbody>${[51, 52, 53, 54, 55].filter(r => num('F' + r)).map(r => `<tr><td>${esc(String(eng.get(sh, 'A' + r) || '').replace(/^TOTAL PRICE FOR /i, ''))}</td><td class="num">${fmt(num('D' + r), 0)} / ${esc(r === 52 || r === 53 || r === 55 ? 'm²' : 't')}</td><td class="num"><b data-v="F${r}">${fmtv(eng.get(sh, 'F' + r))}</b></td></tr>`).join('')}
          <tr class="t"><td>Total</td><td></td><td class="num"><b data-v="D56">${fmtv(eng.get(sh, 'D56'))}</b></td></tr><tr><td>VAT 15%</td><td></td><td class="num" data-v="D57">${fmtv(eng.get(sh, 'D57'))}</td></tr><tr class="g"><td>${L('الإجمالي شامل الضريبة', 'Total incl. VAT')}</td><td></td><td class="num"><b data-v="D58">${fmtv(eng.get(sh, 'D58'))}</b></td></tr></tbody></table>`)}
      </div>`;
    $('#pr-all', B).onchange = e => { S._prAll = e.target.checked; drawPricing(); const rs = $('.est-sum', B); if (!rs) $('#ew-body', B).insertAdjacentHTML('afterbegin', `<div class="est-sum">${resultsHtml()}</div>`); };
    wireInputs(sh);
    ['B45', 'B46'].forEach(a1 => { const i = $(`[data-a="${a1}"]`, B); if (i) i.addEventListener('change', () => setTimeout(() => { view = 'pricing'; draw(); }, 0)); });
    $$('[data-rst]', B).forEach(x => x.onclick = () => { const I2 = { ...(cur.inputs || {}) }; delete I2['PRICING!' + x.dataset.rst]; cur.inputs = I2; eng = Est.create({ ...defaults, ...I2 }); markDirty(); draw(); });
  }
  // 2.17: changes not saved yet are kept on this computer, so a closed window or a cut connection loses nothing
  const estKey = id => 'est_draft_' + id;
  let keepT = null;
  function estKeep() { if (!cur?.id) return; clearTimeout(keepT); keepT = setTimeout(() => { try { localStorage.setItem(estKey(cur.id), JSON.stringify({ inputs: cur.inputs, at: new Date().toISOString() })); } catch (e) { /* */ } }, 800); }
  function estDrop(id) { clearTimeout(keepT); try { localStorage.removeItem(estKey(id)); } catch (e) { /* */ } }
  function open(e) { cur = e; eng = Est.create({ ...defaults, ...(e.inputs || {}) }); dirty = false; draw();
    let k = null; try { k = JSON.parse(localStorage.getItem(estKey(e.id)) || 'null'); } catch (x) { /* */ }
    if (k && ed && (!e.updated_at || new Date(k.at) > new Date(e.updated_at)) && JSON.stringify(k.inputs) !== JSON.stringify(e.inputs)) {
      $('.est-top', B)?.insertAdjacentHTML('afterend', `<div class="msg wait" id="ew-kept">📝 ${L('فيه تعديلات على المبنى ده ما اتحفظتش', 'There are unsaved changes on this building')} (${esc(new Date(k.at).toLocaleString('en-GB'))}) — <span class="link" id="ew-kept-y">${L('رجّعها', 'Restore')}</span> · <span class="link" id="ew-kept-n">${L('امسحها', 'Discard')}</span></div>`);
      $('#ew-kept-y', B).onclick = () => { cur.inputs = k.inputs; eng = Est.create({ ...defaults, ...(k.inputs || {}) }); draw(); markDirty(); };
      $('#ew-kept-n', B).onclick = () => { estDrop(e.id); $('#ew-kept', B)?.remove(); }; } }
  async function ensureEstimating() { if (r.status === 'new') { await S.sb.from('rfqs').update({ status: 'estimating' }).eq('id', r.id); r.status = 'estimating'; refreshInbox(); } }
  async function addBuilding(name) {
    const names = ests.map(e => e.building); let n = 1; while (names.includes('B' + String(n).padStart(2, '0'))) n++;
    const bname = typeof name === 'string' ? name : await prompt2('اسم المبنى', (chB.find(b => !names.includes(b.name)) || {}).name || 'B' + String(n).padStart(2, '0'));
    if (!bname) return null;
    const inputs = seed(bname); const tmp = Est.create({ ...defaults, ...inputs });
    const { data, error } = await S.sb.from('estimations').insert({ rfq_id: r.id, building: bname, inputs, results: tmp.results() }).select().single();
    if (error) { fail(error); return null; }
    await ensureEstimating(); ests.push(data); if (typeof name !== 'string') open(data); return data;
  }
  async function save(quiet) {
    const res = eng.results();
    if (!(await editGuard('estimations', cur.id, cur.updated_at))) return false;
    const now = new Date().toISOString();
    const { error } = await S.sb.from('estimations').update({ inputs: cur.inputs, results: res, updated_at: now }).eq('id', cur.id);
    if (error) { fail(error); return false; } cur.results = res; cur.updated_at = now; estDrop(cur.id); dirty = false; if (!quiet) { toast('تم حفظ الاستيميشن'); draw(); } return true;
  }
  async function duplicate() {
    const bname = await prompt2('اسم النسخة', cur.building + '-R'); if (!bname) return;
    const { data, error } = await S.sb.from('estimations').insert({ rfq_id: r.id, building: bname, rev: cur.rev, inputs: cur.inputs, results: eng.results() }).select().single();
    if (error) return fail(error); ests.push(data); open(data);
  }
  async function del() {
    if (!(await confirmBox(`حذف استيميشن ${cur.building}؟`))) return;
    const { error } = await S.sb.from('estimations').delete().eq('id', cur.id); if (error) return fail(error);
    ests = ests.filter(e => e.id !== cur.id); cur = null; ests.length ? open(ests[0]) : draw();
  }
  async function saveDefaults() {
    const pr = Object.fromEntries(Object.entries(cur.inputs || {}).filter(([k]) => k.startsWith('PRICING!')));
    if (!Object.keys(pr).length) return toast('مفيش تعديلات في شيت التسعير', true);
    if (!(await confirmBox(`حفظ ${Object.keys(pr).length} تعديل في شيت التسعير كأسعار افتراضية لكل الاستيميشن الجديد؟`))) return;
    const { error } = await S.sb.from('app_settings').upsert({ key: 'est_defaults', value: { ...defaults, ...pr } }); if (error) return fail(error);
    toast('تم حفظ الأسعار الافتراضية');
  }
  function exportXl() {
    const wb = XLSX.utils.book_new();
    for (const sh of ['SUMMARY', 'PRICING']) {
      const ws = {}; const g = EST_TEMPLATE.sheets[sh]; let maxR = 0, maxC = 0;
      g.forEach((row, r0) => row.forEach((v, c) => {
        const a1 = Est.colL(c) + (r0 + 1), key = sh + '!' + a1, ov = (cur.inputs || {})[key] ?? defaults[key];
        const val = ov !== undefined ? ov : v; if (val === null || val === undefined || val === '') return;
        maxR = Math.max(maxR, r0); maxC = Math.max(maxC, c);
        if (typeof val === 'string' && val[0] === '=') { const cv = eng.get(sh, a1); ws[a1] = { f: val.slice(1), t: typeof cv === 'number' ? 'n' : 's', v: cv ?? '' }; }
        else ws[a1] = { t: typeof val === 'number' ? 'n' : 's', v: val };
      }));
      ws['!ref'] = 'A1:' + Est.colL(maxC) + (maxR + 1); XLSX.utils.book_append_sheet(wb, ws, sh);
    }
    wb.Workbook = { Names: EST_TEMPLATE.names.map(n => ({ Name: n.name, Ref: n.ref })) };
    XLSX.writeFile(wb, `${r.pcode || r.job_no} - ${cur.building} - Estimate Weight Summary - Rev ${String(cur.rev ?? 0).padStart(2, '0')}.xlsx`);
  }
  // apply a RAFCO AI proposal (from the ✨ button or from the chat) to every building as 'proposed'
  async function applyProposal(P, src = 'ai:estimate') {
    const kept = [];
    for (const pb of P.buildings || []) {
      let e = ests.find(x => x.building === pb.name);
      if (P.found && e?.status === 'approved') { kept.push(pb.name); continue; }   // found by itself: never over an approved building
      e = e || await addBuilding(pb.name); if (!e) continue;
      const mk = aiKeepMarks((e.proposal?.info || []).filter(x => !aiChanged(x, e)), pb.info?.length || P.found ? aiInfo(pb) : [], pb.inputs || {}, P.found); pb.info = mk.info; pb.inputs = mk.inputs;
      const inputs = P.fix ? { ...seed(pb.name), ...(e.inputs || {}), ...pb.inputs } : { ...(e.inputs || {}), ...seed(pb.name), ...pb.inputs }, was = P.fix ? e.proposal || {} : {};
      const basis = { ...(pb.inputs || {}) }; if (P.fix) for (const x of pb.info) if (x.cell && basis[x.cell] === undefined && inputs[x.cell] !== undefined) basis[x.cell] = inputs[x.cell];   // a value the correction kept is not "changed by hand"
      const res = Est.create({ ...defaults, ...inputs }).results();
      const proposal = { inputs: basis, prev: e.inputs || {}, summary: P.summary || was.summary, notes: pb.notes ? [pb.notes] : [], questions: P.questions || [], specs: P.fix ? aiSpecsOver(was.specs, P.specs) : P.specs || null, ...aiTold(was), ...aiTold(P), ...(pb.info.length ? { info: pb.info } : was.info ? { info: was.info } : {}), at: new Date().toISOString() };
      const { data: up, error: e2 } = await S.sb.from('estimations').update({ inputs, results: res, status: 'proposed', proposal, updated_at: new Date().toISOString() }).eq('id', e.id).select().single();
      if (e2) throw e2; Object.assign(e, up);
    }
    await ensureEstimating(); await logEvent(r, src, `${(P.buildings || []).length} buildings`);
    return kept;
  }
  // ---------- RAFCO AI: read the order + files, propose the estimate for every building ----------
  async function askClaudeEstimate(fix, steps, host) {
    fix = fix === true;   // a correction of what was understood: the same reading, with what was read before and the user's words over it
    const F = fix ? '#psf-' : '#ai-', over = () => typeof psOver === 'function' && PS.rfq === r.id && psOver() && (toast(psOverText(), true), true);
    if (!fix && over()) return;
    if (!fix && dirty && !(await confirmBox('في تعديلات مش محفوظة — RAFCO AI هيكتب فوقها. تكمل؟'))) return;
    const files = fix ? [] : await listFiles(r.pcode).catch(() => []);
    const names0 = [...new Set(chB.map(b => b.name).concat(ests.map(e => e.building)))];
    if (fix) host.innerHTML = `<label for="psf-h">✏ ${L('أو اكتب التعديل بالكلام، وRAFCO AI يعدّله في كل المباني', 'Or write the change in words, and RAFCO AI makes it in all the buildings')}</label>
        <textarea id="psf-h" rows="2" placeholder="${L('مثلاً: الصالة 36 × 56 والارتفاع 7 م، والحوائط روك وول 100 مم', 'e.g. each hall is 36 × 56, eave 7 m, walls 100 mm rockwool')}"></textarea>
        <div class="ps-wr"><button type="button" class="btn sm" id="psf-go">${L('عدّل', 'Change it')}</button>
        <details><summary>${L('محتاج يرجع لملفات؟', 'Does it need files?')}</summary><div class="field"><label>${L('ملفات جديدة من الجهاز', 'New files from this device')}</label><input type="file" id="psf-f" multiple></div>
        <label class="chk"><input type="checkbox" id="psf-re"> ${L('اقرا كل ملفات العميل من الأول كمان (أغلى بكتير)', 'Also read all the client files again (costs much more)')}</label></details></div><div id="psf-st"></div>`;
    const m = fix ? { el: host, close() { if (fixForm === host) fixForm = null; PS.draw?.(true); } } : modal({ title: '✨ RAFCO AI — ' + (r.pcode || ''), wide: true, body: `<p>RAFCO AI هيقرأ الـ Project Charter و${files.filter(f => f.folder === 'rfq').length} ملف من ملفات الطلب، ويعمل المباني ويملا بياناتها ومواصفاتها للكوتيشن. انت بتراجع وتوافق أو تعدل.</p>
        <div class="ai-modes">
          <label class="chk"><input type="radio" name="ai-m" value="quick" checked> <b>⚡ تسعير سريع</b> — يقدّر الأوزان والكميات من الرسومات ويملا الشيت</label>
          <label class="chk"><input type="radio" name="ai-m" value="frame"> <b>📐 تصميم كامل بـ RAFCO-Frame</b> — يملا بيانات المباني الأول، تراجعها وتصححها، والتصميم بيبدأ لما انت تضغط عليه بس</label>
          <label class="chk"><input type="radio" name="ai-m" value="data"> <b>📝 املا البيانات بس</b> — المباني ومواصفاتها من غير تسعير (لو انت عامل الدراسة بره) — أسرع وأرخص</label></div>
        <label class="chk"><input type="checkbox" id="ai-all" checked> <b>${L('يعمل كل المباني اللي يلاقيها في الملفات', 'Make every building found in the files')}</b> — ${L('حتى لو مش مكتوبة في الـ Charter. شيل العلامة لو عاوز المباني المكتوبة تحت بس', 'also those not in the charter. Untick for only the buildings written below')}</label>
        ${ests.some(e => e.status === 'approved') ? `<div class="msg wait">⚠ ${L('معتمد، فالقراية مش هتكتب فيه غير لما تفك اعتماده (هيظهرلك زرار بعد القراية)', 'Approved: the reading is not written in it until you unlock it (a button is shown after the reading)')}: <b class="ltr">${esc(ests.filter(e => e.status === 'approved').map(e => e.building).join(', '))}</b></div>` : ''}
        <label class="chk"><input type="checkbox" id="ai-3d" ${steps ? '' : 'checked'}> ${L('يعمل كمان موديل 3D من الرسومات — قراية تانية للملفات بتكلفة تانية', 'Also make a 3D model from the drawings: a second reading of the files, at a second cost')}</label>
        <div class="field"><label>${L('المباني المعروفة', 'Known buildings')}</label><input id="ai-b" class="ltr" value="${esc(names0.join(', '))}" placeholder="B01, B02"></div>
        <div class="field"><label>ملاحظة لـ RAFCO AI (اختياري) — مثلاً "استخدم 28 kg/m² للفريمات" أو "المبنى B02 بدون تغطية حوائط"</label><input id="ai-h"></div>
        <div class="field"><label>ملفات إضافية من الجهاز (اختياري)</label><input type="file" id="ai-f" multiple></div>
        <div class="muted" style="font-size:12px">أي نوع ملف: أوتوكاد، PDF، صور، إكسل، وورد، إيميلات، رسايل صوت، ZIP.</div>
        <div class="muted" style="font-size:12px">كل مبنى بيتسعّر لوحده في الخلفية — تقدر تقفل الشاشة دي وتكمل شغلك، والنتيجة بتتملي لوحدها أول ما تخلص.</div><div id="ai-st" style="margin-top:10px"></div>`,
      foot: `<button class="btn green" id="ai-go">ابدأ</button>` });
    $(F + 'go', m.el).onclick = async () => {
      if (fix && !$(F + 'h', m.el).value.trim()) return toast(L('اكتب التعديل الأول', 'Write the change first'), true);
      if (fix && (over() || (dirty && !(await save(true))))) return;   // a correction keeps what was typed by hand
      const st = $(F + 'st', m.el), mode = ($('[name="ai-m"]:checked', m.el) || {}).value || (fix ? 'data' : 'quick'); $(F + 'go', m.el).disabled = true;
      try {
        const light = fix && !$(F + 're', m.el).checked, no3d = fix || !$('#ai-3d', m.el)?.checked;   // light: the correction in words only, without the client files
        const extra = [...$(F + 'f', m.el).files], had = new Set(light && extra.length ? (await listFiles(r.pcode)).map(f => f.path || f.id || f.name) : []); if (extra.length) await uploadFiles(r.pcode, 'rfq', extra);
        let names = (fix ? aiKnown().join(',') : $('#ai-b', m.el).value).split(/[,،]+/).map(x => x.trim()).filter(Boolean); if (!names.length) names = [''];
        const all = fix || $('#ai-all', m.el).checked, known = names.filter(Boolean), note = $(F + 'h', m.el).value, before = ests.filter(e => fix || e.status !== 'approved').map(e => ({ name: e.building, inputs: Object.fromEntries(Object.entries(e.inputs || {}).filter(([k, v]) => /^SUMMARY!(B(7|8|9|1[0-278])|H1[24])$/.test(k) && v !== '' && v != null)), info: (e.proposal?.info || []).filter(x => !aiChanged(x, e)).map(aiMarkRow) })),
          hint = [fix ? `THIS IS A CORRECTION of your previous reading. What the user wrote wins over every file:\n${note}\nChange only what it asks for and what follows from it; keep every other value of the PREVIOUS READING, also those the user changed by hand. A change that names no building is for every building of the PREVIOUS READING: give each of them its own entry. A value the user gave has "trust":"sure" and "from":"المستخدم". ${light ? AI_LIGHT_RULE : 'Answer with all the buildings again.'}\n${light ? `EARLIER QUESTIONS: ${JSON.stringify([...new Set(ests.flatMap(e => e.proposal?.questions || []))])}\n` : ''}PREVIOUS READING: ${JSON.stringify(before)}` : note, aiMarksHint(ests), all && !light ? aiFindRule(known) : '', AI_BAY_RULE, AI_TRUST_RULE].filter(Boolean).join('\n\n'), schema = estSchema(eng || Est.create(defaults));
        // the order files, read on this device first: AutoCAD, Word, pictures inside Excel … (ai_files.js)
        st.innerHTML = ''; const rd = aiReading(`${L('RAFCO AI بيقرا المشروع', 'RAFCO AI is reading the project')} ${r.pcode || ''}`, st);
        let got, pk, body;
        if (light && !extra.length) { rd.done(); got = { failed: [] }; pk = { read: [], skipped: [] }; body = []; }
        else try { got = await rfAiItems(rfAiFiles((await listFiles(r.pcode).catch(() => [])).filter(f => !light || !had.has(f.path || f.id || f.name))), rd.files); pk = await aiPack(got.items, { onProgress: rd.read }); body = await aiBody(pk); } finally { rd.done(); }
        const fl = { read: pk.read, skipped: pk.skipped.concat(got.failed) };
        const jobs = []; jobs.files = fl;
        st.innerHTML = `<div class="loading">${fix ? L('RAFCO AI بيعدّل…', 'RAFCO AI is changing it…') : 'جاري التسعير… بيبدأ المباني'}</div>`;
        const start = async (nm, md, h) => {
          const { data, error } = await S.sb.functions.invoke('ai-estimate', { body: { rfq_id: r.id, buildings: nm ? [nm] : [], deep: !nm && !light, ...(fix ? { fix: true } : {}), hint: h, schema, mode: md, async: true, files: body, files_note: fl } });
          if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) {} throw new Error(msg); }
          if (data?.error) throw new Error(data.error);
          aiNote(data.job_id, { fix, no3d });
          jobs.push({ id: data.job_id, name: nm || (fix ? L('التعديل', 'The change') : L('كل المباني', 'All buildings')) }); jobs.fix = fix;
        };
        if (!all) for (const nm of names) await start(nm, mode === 'frame' ? 'data' : mode, hint);
        else {   // one reading finds the buildings; the quick price then goes building by building on what was found
          jobs.found = true; await start('', 'data', hint);
          if (mode === 'quick') jobs.next = async P => { for (const b of P.buildings) if (!b.same_as && ests.find(e => e.building === b.name)?.status !== 'approved') await start(b.name, 'quick', `${note}\n\nPRICE ONLY "${b.name}". Its data was already read from the files; keep these values: ${JSON.stringify(b.inputs || {})}. Write the notes and questions in Arabic.`); };
        }
        aiWatch(jobs, mode, st, m);
      } catch (e) { st.innerHTML = `<div class="msg err">${esc(e.message || e)}</div>`; $(F + 'go', m.el).disabled = false; }
    };
  }
  // follow the background jobs, then fill the sheet (also when the dialog was closed)
  function aiWatch(jobs, mode, st, m) {
    let ids = jobs.map(j => j.id).filter(Boolean), tries = 0;
    const tick = async () => {
      tries++;
      const rows = await fetchAll(() => S.sb.from('ai_jobs').select('*').in('id', ids)).catch(() => []);
      const done = rows.filter(x => x.status !== 'running');
      if (st && document.body.contains(st)) st.innerHTML = `<div class="ai-prog">${jobs.map(j => { const x = rows.find(y => y.id === j.id); return `<div>${x?.status === 'done' ? '✅' : x?.status === 'error' ? '❌' : '⏳'} <b class="ltr">${esc(j.name)}</b> ${x?.status === 'error' ? `<span class="neg">${esc(x.error || '')}</span>` : x?.status === 'done' ? L('خلص', 'done') : jobs.fix ? L('جاري…', 'working…') : L('جاري التسعير…', 'pricing…')}</div>`; }).join('')}</div>${aiFilesHtml(jobs.files)}`;
      if (done.length < ids.length && tries < 200) return setTimeout(tick, 5000);
      const ok = rows.filter(x => x.status === 'done' && x.result?.proposal && !x.applied);
      if (jobs.next && ok.length) {
        const go = jobs.next, P = aiExpand(JSON.parse(JSON.stringify(ok[0].result.proposal)), aiKnown()); jobs.next = null;
        try { await go(P); } catch (e) { toast(`${L('المباني اتقرت، بس التسعير ما بدأش', 'The buildings were read, but the pricing did not start')}: ${e.message || e}`, true); }
        ids = jobs.map(j => j.id).filter(Boolean); if (ids.length > done.length) { tries = 0; return setTimeout(tick, 5000); }
      }
      if (!ok.length) {   // 2.35 (N80): never silent — say why nothing was filled
        const errs = rows.filter(x => x.status === 'error').map(x => x.error || x.result?.error || '').filter(Boolean), why = errs.length ? errs.join(' — ') : (done.length < ids.length ? L('RAFCO AI لسه ما خلصش بعد 15 دقيقة', 'RAFCO AI has not finished after 15 minutes') : L('RAFCO AI ما رجّعش بيانات للمباني', 'RAFCO AI returned no building data'));
        if (st && document.body.contains(st)) { st.innerHTML = `<div class="msg err">⚠ ${esc(why)}</div>`; const again = m && $('#psf-go', m.el); if (again) again.disabled = false; } else modal({ title: '✨ RAFCO AI — ' + (r.pcode || ''), body: `<div class="msg err">⚠ ${esc(why)}</div><p class="muted">${L('جرّب تاني، أو شيل ملفات رافكو من فولدر الطلب وسيب ملفات العميل بس.', 'Try again, or remove RAFCO files from the RFQ folder and keep only the client files.')}</p>` });
        return; }
      const bad = rows.filter(x => x.status === 'error'); if (bad.length) toast(`⚠ ${L('ما كملش', 'Did not finish')}: ${bad.map(x => `${x.building || ''} ${x.error || ''}`.trim()).join(' — ')}`, true);
      await aiApplyJobs(ok, mode, jobs.found);
      if (typeof rfAiAfter === 'function' && !ok.some(x => aiNote(x.id).no3d)) rfAiAfter(r);   // 2.32: rafco ai also turns the client files into a RAFCO-Frame model
      if (m && document.body.contains(m.el)) m.close();
    };
    setTimeout(tick, 4000);
  }
  const aiKnown = () => [...new Set(chB.map(b => b.name).concat(ests.map(e => e.building)).filter(Boolean))];
  async function aiApplyJobs(rows, mode, found) {
    const P = { buildings: [], questions: [], summary: '', specs: null }; if (rows.length && rows.every(x => x.result?.fix || aiNote(x.id).fix)) P.fix = true;
    for (const x of [...rows].sort((a, b) => a.id - b.id)) { const p = aiExpand(x.result.proposal || {}, aiKnown()); if (!x.building) P.found = true;
      P.buildings.push(...(p.buildings || [])); P.questions.push(...(p.questions || [])); P.summary += (P.summary ? '\n' : '') + (p.summary || ''); for (const [k, v] of Object.entries(aiTold(p))) P[k] = (P[k] || []).concat(v);
      if (p.specs) { if (!P.specs) P.specs = { ...p.specs, buildings: [] }; P.specs.buildings.push(...(p.specs.buildings || [])); for (const k of ['mezz', 'ladders', 'fascia', 'extra_notes']) if ((p.specs[k] || []).length) P.specs[k] = (P.specs[k] || []).concat(p.specs[k]); } }
    P.buildings = aiMerge(P.buildings); P.questions = [...new Set(P.questions)];
    if (P.specs?.buildings) P.specs.buildings = [...new Map(P.specs.buildings.map(b => [b.name, b])).values()];
    const kept = await applyProposal(P, 'ai:' + mode);
    await S.sb.from('ai_jobs').update({ applied: true }).in('id', rows.map(x => x.id)); if (typeof PS !== 'undefined') PS.stale = true;
    const fr = P.buildings.filter(b => b.method === 'frame');
    toast(mode === 'data' ? 'RAFCO AI ملا بيانات المباني والمواصفات ✔' : 'RAFCO AI خلّص — راجع وعدل ثم اضغط موافق');
    if (fr.length && mode === 'quick') modal({ title: '📐 RAFCO AI بيقترح تصميم كامل', body: `<p>المباني دي محتاجة تصميم حقيقي بـ RAFCO-Frame بدل التقدير السريع:</p><ul>${fr.map(b => `<li><b class="ltr">${esc(b.name)}</b> — ${esc(b.method_reason || '')}</li>`).join('')}</ul>`,
      foot: `<button class="btn green" id="fr-go">📐 اطلب تصميم RAFCO-Frame</button>` }).el.querySelector('#fr-go').onclick = function () { this.closest('.modal-bg').remove(); salesmanRequest(); };
    open(ests.find(e => e.status === 'proposed') || ests[0]);
    if (P.found || found || P.buildings.some(b => b.info?.length)) aiFoundBox(P, kept);
  }
  // what RAFCO AI understood, building by building: each value, how far it can be trusted and where it came from
  function aiFoundBox(P, kept) {
    const n = P.buildings.length, extra = ests.map(e => e.building).filter(x => !P.buildings.some(b => b.name === x));
    const title = P.fix ? (n ? L('RAFCO AI عدّل البيانات', 'RAFCO AI corrected the data') : L('RAFCO AI ما غيّرش حاجة، شوف السبب تحت', 'RAFCO AI changed nothing, see why below')) : n === 1 ? L('RAFCO AI لقى مبنى واحد', 'RAFCO AI found one building') : n === 2 ? L('RAFCO AI لقى مبنيين', 'RAFCO AI found 2 buildings') : L(`RAFCO AI لقى ${n} مباني`, `RAFCO AI found ${n} buildings`);
    const md = modal({ wide: true, title: `🏢 ${title} — ${r.pcode || ''}`, body: `${kept?.length ? `<div class="msg neg" id="aif-kept">⚠ <b class="ltr">${esc(kept.join(', '))}</b>: ${L('القراية دي ما اتكتبتش فيه لأنه معتمد.', 'This reading was not written in it, because it is approved.')}${canUnapprove() ? ` <button type="button" class="btn sm" id="aif-unl">🔓 ${L('فك الاعتماد واكتب القراية فيه', 'Unlock it and write the reading in it')}</button>` : ` ${L('اطلب من مدير الاستيميشن يفك اعتماده.', 'Ask the head of estimation to unlock it.')}`}</div>` : ''}
      ${P.summary ? `<div class="ai-box" style="white-space:pre-wrap"><bdi>${esc(P.summary)}</bdi></div>` : ''}
      ${aiToldHtml(P, true)}
      ${P.found && !P.fix && extra.length ? `<div class="msg wait">${L('موجود في الاستيميشن ومش في القراية دي، راجعه', 'In the estimation but not in this reading, check it')}: <b class="ltr">${esc(extra.join(', '))}</b></div>` : ''}
      ${P.buildings.map(b => { const i = aiInfo(b, true); return `<details class="ai-bld" ${n < 4 ? 'open' : ''}><summary><b class="ltr">${esc(b.name)}</b>${b.same_as ? ` <span class="muted">${L('زي', 'same as')} <bdi>${esc(b.same_as)}</bdi></span>` : ''} ${aiInfoCount(i)}</summary>${b.same_as ? '' : aiInfoHtml(i)}</details>`; }).join('')}
      <div class="msg">📐 ${L('مفيش تصميم اتطلب. راجع المعلومات وعدّلها في خطوة "راجع الفهم"، ولما تبقى مظبوطة ابدأ التصميم بنفسك من كل مبنى بزرار "صمّم بـ RAFCO-Frame".', 'No design was requested. Review and correct the data first; when it is right, start the design yourself in each building with "Design with RAFCO-Frame".')}</div>
      ${P.questions.length ? `<div class="msg wait"><b>${L('أسئلة للعميل قبل الاعتماد:', 'Questions for the client before approval:')}</b><ul>${P.questions.map(q => `<li><bdi>${esc(q)}</bdi></li>`).join('')}</ul></div>` : ''}`,
      foot: `<button class="btn green" id="aif-ok">${L('تمام، أراجع المباني', 'OK, review the buildings')}</button>` });
    $('#aif-ok', md.el).onclick = () => md.close();
    const un = $('#aif-unl', md.el); if (un) un.onclick = async () => { un.disabled = true;
      try { const list = ests.filter(e => e.status === 'approved' && kept.includes(e.building)); if (list.length && (dirty && !(await save(true)) || !(await unlockEst(list, `${L('تفك الاعتماد وتكتب القراية في', 'Unlock and write the reading in')} ${kept.join(', ')}؟`)))) return;
        await applyProposal({ ...P, buildings: P.buildings.filter(b => kept.includes(b.name)) }); $('#aif-kept', md.el).outerHTML = `<div class="msg ok">✔ ${L('القراية اتكتبت في', 'The reading is written in')} <b class="ltr">${esc(kept.join(', '))}</b></div>`; open(ests.find(e => e.building === kept[0]) || cur);
      } catch (x) { fail(x); } finally { un.disabled = false; } };
  }
  // results that finished while the app was closed
  async function aiPendingBanner() {
    const rows = await fetchAll(() => S.sb.from('ai_jobs').select('*').eq('rfq_id', r.id).eq('applied', false).neq('status', 'error').order('id')).catch(() => []);
    if (!rows.length || !document.body.contains(B)) return;
    const run = rows.filter(x => x.status === 'running'), done = rows.filter(x => x.status === 'done');
    B.insertAdjacentHTML('afterbegin', `<div class="msg wait" id="ai-pend">✨ RAFCO AI: ${run.length ? `${run.length} ${L('مبنى لسه بيتسعّر', 'building(s) still pricing')}` : ''}${run.length && done.length ? ' — ' : ''}${done.length ? `${done.length} ${L('نتيجة جاهزة', 'result(s) ready')} <button class="btn green sm" id="ai-apply">${L('طبّق النتيجة', 'Apply')}</button>` : ''}</div>`);
    const b = $('#ai-apply', B); if (b) b.onclick = () => aiApplyJobs(done, done[0].mode || 'quick');
    if (run.length) aiWatch(run.map(x => ({ id: x.id, name: x.building || '' })), run[0].mode, null, null);
  }
  // ---------- a person's word on one value of the reading ----------
  const canMark = () => ed && cur?.status !== 'approved';
  // writes a value in a cell of an estimate, as if typed on the sheet (the areas of the cladding follow the dimensions)
  function putCell(e, key, v) {
    const c0 = cur, g0 = eng, a1 = key.replace('SUMMARY!', '');
    try { cur = e; eng = Est.create({ ...defaults, ...(e.inputs || {}) }); eng.set('SUMMARY', a1, v); cur.inputs = { ...(cur.inputs || {}), [key]: v };
      if (CLAD.includes(a1)) cur.inputs._man = { ...man(), [a1]: true };
      if (CLAD_DEP.includes(a1) && cur.inputs._clad) cladApply();
      return eng.results(); } finally { cur = c0; if (c0 !== e) eng = g0; }
  }
  // what one cell of the sheet takes: a number, a choice or a text. null: not typed here (C1-C6 come from Sales)
  let schemaOf = null;
  function cellField(key) {
    const a1 = String(key || '').replace('SUMMARY!', ''); if (!a1 || /^C[1-6]$/.test(a1)) return null;
    schemaOf = schemaOf || estSchema(eng || Est.create(defaults)); const f = schemaOf.find(c => c.cell === 'SUMMARY!' + a1); if (!f) return null;
    const dv = EST_TEMPLATE.dv.SUMMARY[a1], l = f.kind === 's' && dv ? (eng || Est.create(defaults)).list(dv.sheet, dv.range) : []; return { kind: f.kind, options: f.kind === 's' ? l : null };
  }
  // sets: [{ id, cell, i, value, ok }]: i = the line of the reading, ok = only "this is right". same: also in the buildings that hold the same value
  async function setValues(sets, same) {
    if (dirty && !(await save(true))) return false;
    const by = new Map(), put = (e, x) => by.set(e, (by.get(e) || []).concat(x)), key = c => c ? 'SUMMARY!' + String(c).replace('SUMMARY!', '') : '';
    for (const q of sets) {
      const e = ests.find(x => x.id === q.id); if (!e || e.status === 'approved') continue;
      const row = q.i != null ? e.proposal?.info?.[q.i] : (e.proposal?.info || []).find(x => x.cell === key(q.cell)), cell = row?.cell || key(q.cell), f = cellField(cell); let v = String(q.value ?? '').trim();
      if (!q.ok && f?.kind === 'n' && v !== '') { const d = v.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/٫/g, '.').replace(/[,٬]/g, '').match(/-?\d+(\.\d+)?/g) || [];
        if (d.length !== 1) { toast(`${row?.item || ''} ${e.building}: ${L('اكتب رقم واحد بس', 'write one number only')}`, true); return false; } v = Number(d[0]); }
      const x = { ok: q.ok, v: v === '' ? null : v, f, cell, item: row }; put(e, x);
      if (same && row) for (const t of ests) if (t !== e && t.status !== 'approved' && (t.proposal?.info || []).some(y => aiSameItem(y, row) && y.value === row.value && (!cell || String(t.inputs?.[cell] ?? '') === String(e.inputs?.[cell] ?? '')))) put(t, x);
    }
    for (const [e, list] of by) {
      if (!(await editGuard('estimations', e.id, e.updated_at))) return false;
      const was = { inputs: e.inputs, proposal: e.proposal }, P = e.proposal ? JSON.parse(JSON.stringify(e.proposal)) : null, up = { updated_at: new Date().toISOString() };
      for (const x of list) {
        const y = (P?.info || []).find(z => x.item ? aiSameItem(z, x.item) : z.cell === x.cell), now = x.cell ? e.inputs?.[x.cell] ?? null : undefined;
        if (y) { const old = { trust: y.trust, value: y.value, cell: was.proposal.inputs?.[x.cell] }; if (aiChanged(y, e)) y.value = String(now ?? '');
          y.set = { by: myName(), at: up.updated_at, was: y.set?.was || old, ...(x.cell ? { cell: x.ok || !x.f ? now : x.v } : {}) }; y.trust = x.ok || x.v !== null ? 'sure' : 'missing'; if (!x.ok) y.value = String(x.v ?? ''); }
        if (!x.ok && x.f) { up.results = putCell(e, x.cell, x.v); up.inputs = e.inputs; }
        if (!x.ok && P) delete P.agreed;   // the review and the design ask again
      }
      if (P) up.proposal = P;
      const { error } = await S.sb.from('estimations').update(up).eq('id', e.id);
      if (error) { Object.assign(e, was); if (e === cur) eng = Est.create({ ...defaults, ...(e.inputs || {}) }); fail(error); return false; }
      Object.assign(e, up); if (up.inputs) estDrop(e.id);
    }
    dirty = false; draw(); toast(L('اتحفظ', 'Saved')); return true;
  }
  function markInfo(i) {
    const e0 = cur, x = cur.proposal.info[i], a1 = x.cell.replace('SUMMARY!', ''), f = x.cell && !/^C[1-6]$/.test(a1) ? estSchema(eng).find(c => c.cell === x.cell) : null;   // C1-C6 come from Sales
    const ch = aiChanged(x, cur), shown = ch ? String(cur.inputs[x.cell] ?? '') : x.value, l = f?.kind === 's' ? opts(a1) : null, o = l?.length ? l : null;
    const twins = ests.filter(e => e !== cur && e.status !== 'approved' && (e.proposal?.info || []).some(y => aiSameItem(y, x) && y.value === x.value && (!x.cell || String(e.inputs?.[x.cell] ?? '') === String(cur.inputs?.[x.cell] ?? ''))));
    const rad = (k, t, d) => `<label class="chk"><input type="radio" name="ais" value="${k}" ${!ch && x.trust === k ? 'checked' : ''}> <b>${AI_TRUST[k][0]} ${t}</b> — ${d}</label>`;
    const m = modal({ title: x.item, body: `<p><b><bdi>${esc(shown || '—')}</bdi></b></p>${x.from ? `<p class="muted">${L('جت منين', 'Where from')}: <bdi>${esc(x.from)}</bdi></p>` : ''}
      <div class="ai-modes">${rad('sure', L('صح ومؤكدة', 'Right, confirmed'), L('القراية الجاية مش هتغيّرها', 'the next reading will not change it'))}${rad('check', L('محتاجة تأكيد', 'To be checked'), L('بتظهرلك قبل التصميم', 'shown to you before the design'))}${rad('wrong', L('الفهم ده غلط', 'Understood wrong'), L('اكتب الصح لو تعرفه', 'write the right value if you know it'))}</div>
      <div class="field" id="ais-f" hidden><label>${L('القيمة الصح (اختياري)', 'The right value (optional)')}</label>${o ? `<select id="ais-v"><option value=""></option>${o.map(t => `<option>${esc(t)}</option>`).join('')}</select>` : `<input id="ais-v" dir="auto" ${f?.kind === 'n' ? 'inputmode="decimal"' : ''}>`}
        <div class="muted">${f ? L('هتتكتب في الشيت والسعر هيتحسب عليها.', 'It is written in the sheet and the price follows it.') : L('المعلومة دي مالهاش خانة في الشيت. هتتسجل هنا وRAFCO AI هيمشي عليها في القراية الجاية، والسعر مش هيتغير.', 'This item has no field in the sheet. It is kept here and RAFCO AI follows it in the next reading; the price does not change.')}</div></div>
      ${twins.length ? `<label class="chk"><input type="checkbox" id="ais-t" checked> ${L('نفس الحاجة في', 'The same in')} <b class="ltr">${esc(twins.map(e => e.building).join(', '))}</b></label>` : ''}`,
      foot: `${x.set ? `<button class="btn ghost" id="ais-u">↺ ${L('رجّع كلام RAFCO AI', 'Back to what RAFCO AI said')}</button>` : ''}<button class="btn green" id="ais-ok">${L('احفظ', 'Save')}</button>` });
    const pick = () => $('[name="ais"]:checked', m.el)?.value, see = () => { $('#ais-f', m.el).hidden = pick() !== 'wrong'; }; $$('[name="ais"]', m.el).forEach(b => b.onchange = see); see();
    const store = async fn => {   // fn(row, estimate) changes the row and gives the new value of the cell, or undefined
      const list = [cur].concat($('#ais-t', m.el)?.checked ? twins : []); $$('button', m.el).forEach(b => b.disabled = true);
      try {
        for (const e of list) {
          if (!(await editGuard('estimations', e.id, e.updated_at))) break;
          const was = { inputs: e.inputs, proposal: e.proposal }, P = JSON.parse(JSON.stringify(e.proposal)), y = P.info.find(z => aiSameItem(z, x)), v = fn(y, e), up = { updated_at: new Date().toISOString() };
          if (v !== undefined && y.cell) { up.results = putCell(e, y.cell, v); up.inputs = e.inputs; if (y.set) y.set.cell = v; }
          if (y.trust !== 'sure' || v !== undefined) delete P.agreed;   // the design asks again
          up.proposal = P; const { error } = await S.sb.from('estimations').update(up).eq('id', e.id);
          if (error) { Object.assign(e, was); if (e === cur) eng = Est.create({ ...defaults, ...(e.inputs || {}) }); throw error; }
          Object.assign(e, up); if (up.inputs) { estDrop(e.id); if (e === cur) dirty = false; }
        }
        m.close(); if (cur === e0) { const un = dirty, y = $('#ew-info', B)?.open, top = B.scrollTop; draw(); if ($('#ew-info', B)) $('#ew-info', B).open = y; B.scrollTop = top; if (un) markDirty(); } toast(L('اتحفظ', 'Saved'));
      } catch (err) { $$('button', m.el).forEach(b => b.disabled = false); fail(err); }
    };
    const mark = (y, e, trust) => { const c = y.cell ? e.inputs?.[y.cell] ?? null : undefined; if (aiChanged(y, e)) y.value = String(c ?? '');
      y.set = { by: myName(), at: new Date().toISOString(), was: y.set?.was || { trust: y.trust, value: x.value, cell: e.proposal.inputs?.[y.cell] }, ...(y.cell ? { cell: c } : {}) }; y.trust = trust; };
    $('#ais-ok', m.el).onclick = () => {
      const k = pick(); if (!k) return toast(L('اختار الأول', 'Choose first'), true);
      const t = k === 'wrong' ? $('#ais-v', m.el).value.trim() : ''; if (!t) return store((y, e) => { mark(y, e, k); });
      let v = t; if (f?.kind === 'n') { const d = t.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/٫/g, '.').replace(/[,٬]/g, '').match(/-?\d+(\.\d+)?/g) || [];
        if (d.length !== 1) return toast(L('اكتب رقم واحد بس', 'Write one number only'), true); v = Number(d[0]); }
      store((y, e) => { mark(y, e, 'sure'); y.value = t; return f ? v : undefined; });
    };
    if (x.set) $('#ais-u', m.el).onclick = () => store((y, e) => { const w = y.set.was || {}, moved = f && y.cell && w.cell !== undefined && String(w.cell ?? '') !== String(e.inputs?.[y.cell] ?? ''); y.trust = w.trust || 'check'; y.value = w.value ?? y.value; delete y.set; return moved ? w.cell : undefined; });
  }
  async function rejectProposal() {
    if (!(await confirmBox('رفض اقتراح RAFCO AI والرجوع للقيم القديمة؟'))) return;
    const prev = cur.proposal?.prev || {}; const res = Est.create({ ...defaults, ...prev }).results();
    await S.sb.from('estimations').update({ inputs: prev, results: res, status: 'draft', proposal: null }).eq('id', cur.id);
    Object.assign(cur, { inputs: prev, results: res, status: 'draft', proposal: null }); open(cur);
  }
  async function salesmanRequest() {
    const n = await prompt2('طلب تصميم كامل من السيلزمان (RAFCO-Frame) — اكتب أي تعليمات', 'Design all buildings with RAFCO-Frame and fill the estimate'); if (n === null) return;
    const { error } = await S.sb.from('ai_requests').insert({ rfq_id: r.id, kind: 'design', note: n }); if (error) return fail(error);
    await ensureEstimating(); await logEvent(r, 'ai:salesman', n);
    modal({ title: 'تم تسجيل الطلب', body: `<p>الطلب اتسجل على <b class="ltr">${esc(r.pcode)}</b>. قول للسيلزمان في RAFCO AI: <b>"شغل السيلزمان على ${esc(r.pcode)}"</b> — هيصمم بـ RAFCO-Frame ويرجّع الأوزان والمواصفات هنا كاقتراح تراجعه وتوافق عليه.</p>` });
  }
  // ---------- unlock an approved estimation (estimation manager / CEO) ----------
  async function unapprove() { if (dirty && !(await save(true))) return; if (await unlockEst([cur], `${L('فك اعتماد استيميشن', 'Unlock the estimation of')} ${cur.building}؟`)) { toast(L('اتفك الاعتماد — عدّل وبعدين "موافق — جهّز الكوتيشن"', 'Unlocked — edit, then "Approve — prepare the quotation"')); open(cur); } }
  async function unlockEst(list, ask) {
    const docs = await fetchAll(() => S.sb.from('quote_docs').select('id,rev,released_at,status').eq('rfq_id', r.id).order('rev', { ascending: false })), last = docs[0], nm = list.map(e => e.building).join(', ');
    if (!(await confirmBox(`${ask}\n${last?.released_at ? L(`الكوتيشن Rev${last.rev} اتبعتت — لما توافق تاني هتطلع ريفيجن جديدة Rev${last.rev + 1}.`, `Quotation Rev${last.rev} was released — approving again makes Rev${last.rev + 1}.`) : last ? L(`الكوتيشن Rev${last.rev} لسه ما اتبعتتش — لما توافق تاني هتتحدث بنفس الريفيجن.`, `Quotation Rev${last.rev} is not released — approving again updates the same revision.`) : ''}`))) return false;
    for (const e of list) {
      const now = new Date().toISOString(), { error } = await S.sb.from('estimations').update({ status: 'draft', approved_by: null, approved_at: null, updated_at: now }).eq('id', e.id); if (error) { fail(error); return false; }
      e.status = 'draft'; e.updated_at = now; delete e.approved_at; }
    await logEvent(r, 'note', `🔓 ${L('فك اعتماد الاستيميشن', 'Estimation unlocked')} — ${nm} — ${myName()}`).catch(() => {});
    await notify(['sales', 'dept:sales', 'ceo'], `🔓 ${r.pcode} — ${nm}: ${L('الاستيميشن اتفك اعتماده للتعديل — الكوتيشن هتتحدث بعد الموافقة تاني', 'estimation unlocked for changes — the quotation is updated after it is approved again')}`, { project_no: r.pcode, kind: 'est' }).catch(() => {});
    return true;
  }
  // ---------- a building left without sizes beside one that has them (P0035: two halls, the reading filled one) ----------
  const sized = e => ['B8', 'B9', 'B10'].every(a => Number(e.inputs?.['SUMMARY!' + a]) > 0), noSize = e => ['B8', 'B9', 'B10'].every(a => !e.inputs?.['SUMMARY!' + a]);
  const twinOf = e => e && noSize(e) ? ests.find(x => x !== e && sized(x)) : null, dimsOf = e => ['B8', 'B9', 'B10'].map(a => e.inputs['SUMMARY!' + a]).join(' × ');
  function twinHtml() {
    if (!ed || (cur?.status === 'approved' && !canUnapprove() && !ests.some(e => e.status !== 'approved' && twinOf(e)))) return '';
    return ests.map((e, i) => { const t = twinOf(e); if (!t || (e.status === 'approved' && !canUnapprove())) return '';
      return `<div class="msg wait" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">⚠ <span><b class="ltr">${esc(e.building)}</b> ${L('مفيهوش مقاسات', 'has no sizes')}${e.status === 'approved' ? ` ${L('ومتعلّم معتمد، فالقراية ما كتبتش فيه', 'and is marked approved, so the reading wrote nothing in it')}` : ''}.</span>
        <button type="button" class="btn sm" data-tw="${i}">${e.status === 'approved' ? '🔓 ' : ''}${L(`زي ${esc(t.building)}؟ انقل بياناته`, `Same as ${esc(t.building)}? Copy its data`)} <span class="ltr">(${esc(dimsOf(t))})</span></button></div>`; }).join('');
  }
  // sizes, cladding and what was read. Weights, design and prices stay out: they are made for the building itself
  async function copyTwin(e) {
    if (dirty && !(await save(true))) return; const t = twinOf(e); if (!t) return;
    const ask = L(`تنقل بيانات ${t.building} (${dimsOf(t)}) لـ ${e.building}؟ المقاسات والتغطية والمعلومات بس، من غير أوزان ولا تصميم.`, `Copy the data of ${t.building} (${dimsOf(t)}) to ${e.building}? Sizes, cladding and information only, no weights and no design.`);
    if (!(e.status === 'approved' ? await unlockEst([e], `${ask}\n\n🔓 ${L(`${e.building} معتمد، فهيتفك اعتماده الأول.`, `${e.building} is approved, it is unlocked first.`)}`) : await confirmBox(ask))) return;
    if (!(await editGuard('estimations', e.id, e.updated_at))) return;
    const info = JSON.parse(JSON.stringify(t.proposal?.info || [])), cells = Object.keys(t.inputs).filter(k => (/^SUMMARY!(B(7|8|9|1\d|74)|H1[24]|C4)$/.test(k) || info.some(x => x.cell === k)) && !EST_WEIGHTS.test(k));
    const got = Object.fromEntries(cells.map(k => [k, t.inputs[k]])), inputs = { ...(e.inputs || {}), ...got }, now = new Date().toISOString();
    const { agreed, prev, specs, ...told } = t.proposal || {}, sp = specs?.buildings?.find(x => x.name === t.building), all = sp ? { ...specs, buildings: specs.buildings.filter(x => x.name !== e.building).concat({ ...JSON.parse(JSON.stringify(sp)), name: e.building }) } : specs;
    const base = Object.fromEntries(cells.map(k => [k, t.proposal?.inputs?.[k] ?? t.inputs[k]]));
    const up = { inputs, results: Est.create({ ...defaults, ...inputs }).results(), status: 'proposed', proposal: { ...told, inputs: base, info, prev: e.inputs || {}, ...(all ? { specs: all } : {}), at: now }, updated_at: now };
    const { error } = await S.sb.from('estimations').update(up).eq('id', e.id); if (error) return fail(error); Object.assign(e, up); estDrop(e.id);
    if (sp) { const p2 = { ...t.proposal, specs: all }, q = await S.sb.from('estimations').update({ proposal: p2 }).eq('id', t.id); if (q.error) fail(q.error); else t.proposal = p2; }   // the quotation text is taken from the first building
    await logEvent(r, 'note', `${e.building}: data copied from ${t.building} — ${myName()}`).catch(() => {});
    toast(L(`${e.building} بقى فيه بيانات ${t.building}. راجعه.`, `${e.building} now has the data of ${t.building}. Review it.`)); open(e);
  }
  // a building without any price beside priced ones: the quotation would list it and charge nothing for it
  // a design that is done with its weights not in the sheet, or an order with no price at all: asked before approving, and the person may go on without them
  function noWeightBox(list) {
    return new Promise(res => {
      const ready = e => !!e.inputs?._rframe?.job && !psSteel(e);
      const m = modal({ title: L('الأوزان مش في التسعير', 'The weights are not in the price'), onClose: () => res(false), body: `<div class="msg neg">⚠ ${L('لو وافقت دلوقتي المباني دي هتتعمد من غير وزن الحديد', 'If you approve now these buildings are approved without the weight of the steel')}:</div>
        <ul>${list.map((e, i) => `<li style="margin:6px 0"><b class="ltr">${esc(e.building)}</b>: ${ready(e) ? `${L('ليه تصميم وأوزانه لسه ما اتحطتش في التسعير', 'it has a design whose weights are not in the price yet')} <button type="button" class="btn sm" data-nw="${i}">📐 ${L('افتح التصميم وحط الأوزان', 'Open the design and put the weights in')}</button>` : L('مفيش أوزان ولا سعر', 'no weights and no price')}</li>`).join('')}</ul>`,
        foot: `<button class="btn ghost" data-nw-go>${L('وافق من غيرها', 'Approve without them')}</button>` });
      $$('[data-nw]', m.el).forEach(b => b.onclick = () => { const e = list[Number(b.dataset.nw)]; m.el.remove(); res(false); view = 'bld'; open(e); if (typeof rrScroll === 'function') rrScroll(); });
      $('[data-nw-go]', m.el).onclick = () => { m.el.remove(); res(true); };
    });
  }
  function noPriceBox(none) {
    const size = e => ['B8', 'B9', 'B10', 'B16', 'B17', 'B74'].map(a => String(e.inputs?.['SUMMARY!' + a] ?? '')).join('|');
    const rows = none.map(e => ({ e, src: ests.find(x => !none.includes(x) && estSteel(x) && size(x) === size(e)) }));
    const m = modal({ title: L('في مباني من غير سعر', 'Buildings without a price'), body: `<div class="msg neg">⚠ ${L('المباني دي مفيهاش أوزان ولا سعر، فالعرض كان هيكتبها للعميل من غير ما يحسب فلوسها', 'These buildings have no weights and no price: the quotation would list them without charging for them')}: <b class="ltr">${none.map(e => esc(e.building)).join(', ')}</b></div>
      ${rows.map(({ e, src }, i) => src ? `<div style="margin-top:8px"><button class="btn" data-np="${i}">${L(`حط أوزان ${esc(src.building)} في ${esc(e.building)}`, `Put the weights of ${esc(src.building)} in ${esc(e.building)}`)}</button> <span class="muted">${L('نفس المقاسات والتغطية', 'same size and cladding')}</span></div>` : '').join('')}
      <div class="muted" style="margin-top:8px">${L('لو المبنى مختلف صمّمه أو اكتب أوزانه، ولو مش داخل في العرض احذفه من الاستيميشن.', 'If the building is different, design it or type its weights; if it is not in the offer, delete it from the estimation.')}</div>`, foot: '' });
    $$('[data-np]', m.el).forEach(b => b.onclick = async () => {
      const { e, src } = rows[Number(b.dataset.np)]; b.disabled = true;
      try {
        const inputs = { ...e.inputs }; for (const k of Object.keys(inputs)) if (EST_WEIGHTS.test(k)) delete inputs[k];
        for (const [k, v] of Object.entries(src.inputs || {})) if (EST_WEIGHTS.test(k)) inputs[k] = v;
        if (!(await editGuard('estimations', e.id, e.updated_at))) { b.disabled = false; return; }
        const up = { inputs, results: Est.create({ ...defaults, ...inputs }).results(), updated_at: new Date().toISOString() };
        const { error } = await S.sb.from('estimations').update(up).eq('id', e.id); if (error) throw error;
        Object.assign(e, up); estDrop(e.id); await logEvent(r, 'note', `${e.building}: weights copied from ${src.building} — ${myName()}`).catch(() => {});
        m.el.remove(); toast(L(`اتحطت أوزان ${src.building} في ${e.building}. راجعه وبعدين وافق.`, `Weights of ${src.building} are in ${e.building}. Review it, then approve.`)); open(e);
      } catch (x) { b.disabled = false; fail(x); }
    });
  }
  // ---------- approve → quotation draft ----------
  // the person read what RAFCO AI understood and agrees to it
  async function agree() {
    if (dirty && !(await save(true))) return;
    const proposal = { ...(cur.proposal || {}), agreed: { by: myName(), at: new Date().toISOString() } };
    const { error } = await S.sb.from('estimations').update({ proposal }).eq('id', cur.id); if (error) return fail(error);
    cur.proposal = proposal; draw();
  }
  async function approve() {
    if (dirty && !(await save(true))) return;
    { const wait = estNoWeight(ests); if (wait.length && !(await noWeightBox(wait))) return; }
    { const none = estNoPrice(ests); if (none.length) return noPriceBox(none); }
    const guess = ests.map(e => [e.building, (e.proposal?.info || []).filter(x => x.trust === 'assumed' && !aiChanged(x, e)).map(x => x.item)]).filter(x => x[1].length);   // values RAFCO AI assumed and nobody changed
    const wrong = ests.map(e => [e.building, (e.proposal?.info || []).filter(x => x.trust === 'wrong' && !aiChanged(x, e)).map(x => x.item)]).filter(x => x[1].length);   // marked wrong, and the right value not given yet
    const noAcc = ests.filter(e => accMissing(e.inputs)).map(e => e.building);
    if (!(await confirmBox(`موافق على الاستيميشن (${ests.length} مبنى) وتجهيز الكوتيشن؟${noAcc.length ? `\n\n⚠ ${L('الفلاشينج صفر في المباني دي، فسعر التغطية مش شامله', 'Flashing is zero in these buildings, so the cladding price does not include it')}: ${noAcc.join('، ')}` : ''}${wrong.length ? `\n\n✖ ${L('القيم دي متعلّم عليها غلط ولسه ما اتصححتش', 'These values are marked wrong and not corrected yet')}:\n${wrong.map(([b, l]) => `${b}: ${l.join('، ')}`).join('\n')}` : ''}${guess.length ? `\n\n⚠ ${L('القيم دي افتراض من RAFCO AI ومش من العميل', 'These values were assumed by RAFCO AI, not given by the client')}:\n${guess.map(([b, l]) => `${b}: ${l.join('، ')}`).join('\n')}` : ''}`))) return;
    const now = new Date().toISOString();
    for (const e of ests) { const { error } = await S.sb.from('estimations').update({ status: 'approved', approved_by: S.user.id, approved_at: now }).eq('id', e.id); if (error) return fail(error); e.status = 'approved'; }
    await ensureEstimating();
    const fresh = await fetchAll(() => S.sb.from('estimations').select('*').eq('rfq_id', r.id).order('building'));
    const docs = await fetchAll(() => S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }));
    const last = docs[0];
    let target = last && !last.released_at && !last.data?._sq && !last.data?._wq ? last : null;   // N118: never write over a Salesman quotation, nor over an uploaded Word (quote_word.js)
    const specs = fresh.map(e => e.proposal?.specs).find(Boolean);
    const D = buildQuoteDraft(r, client, blds, fresh, null, last ? (target ? target.rev : last.rev + 1) : 0);
    if (last && !target) { // new revision keeps the texts of the last one, prices from the new estimate
      const keep = last.data || {}; for (const k of ['attn', 'scope_title', 'scope_subtitle', 'finish_cold', 'finish_main', 'supply_days', 'supply_period', 'erection_period', 'validity', 'notes', 'payment', 'mezz', 'ladders', 'fascia', 'fascia_remarks']) if (keep[k] !== undefined) D[k] = keep[k];
    }
    if (specs) applySpecs(D, specs);
    const row = { rfq_id: r.id, rev: Number(D.rev), data: D, total: D.items.reduce((a, i) => a + nz(i.amount), 0), updated_at: now };
    const { error } = target ? await S.sb.from('quote_docs').update(row).eq('id', target.id) : await S.sb.from('quote_docs').insert({ ...row, status: 'draft' });
    if (error) return fail(error);
    await logEvent(r, 'note', 'Estimation approved — quotation Rev' + D.rev + ' prepared');
    toast('تم — الكوتيشن جاهز للمراجعة والإصدار'); S._openQuoteDraft = r.id; openRfq(r.id, 'quotes');
  }
  if (S._chatProposal?.rfq === r.id && can.est()) {
    const P = S._chatProposal.P; S._chatProposal = null;
    try { await applyProposal(P, 'ai:chat'); toast(L('اقتراح RAFCO AI اتطبق — راجع وعدل ثم اضغط موافق', 'RAFCO AI proposal applied — review, edit, approve')); } catch (e) { fail(e); }
  }
  // designs that run or ended while the page was closed: design_reopen.js
  if (typeof rrEsts === 'function') {
    await rrEsts(r, ests).catch(e => console.warn(e));
    RR.here = { rfq: r.id, box: B, refresh: async () => { await rrEsts(r, ests); const x = $('#rr-strip', B), h = rrStrip(ests); if (x) x.outerHTML = h || '<span id="rr-strip"></span>'; PS?.draw?.(); },
      open: async id => { const e = ests.find(x => String(x.id) === String(id)); if (!e) return; if (e !== cur) { if (dirty && !(ed && cur?.status !== 'approved' ? await save(true) : await confirmBox('في تعديلات مش محفوظة. تكمل؟'))) return; view = 'bld'; open(e); } else if (view !== 'bld') { view = 'bld'; draw(); } rrScroll(); } };
  }
  const first = typeof rrFirst === 'function' ? rrFirst(ests) : null, asked = first && RR.go?.kind === 'e'; if (asked) RR.go = null;
  if (ests.length) open(first || ests.find(e => e.status === 'proposed') || ests[0]); else draw();
  if (asked) rrScroll();
}


// steel, rods, purlins, girts, bolts and base type of a building in the sheet
const EST_WEIGHTS = /^SUMMARY!(?:[B-E]|G)(?:2[2-9]|3\d|4\d|5[0-8]|6[0-4])$/;
const estSteel = e => nz(e.results?.supply?.total) > 0;
const estNoPrice = ests => { const p = e => ['supply', 'erection', 'roof', 'wall', 'deck'].some(k => nz(e.results?.[k]?.total) > 0); return ests.some(p) ? ests.filter(e => !p(e)) : []; };

// a design was made and its weights are not in the sheet; or nothing in the whole order has a price
const estPriced = e => ['supply', 'erection', 'roof', 'wall', 'deck'].some(k => nz(e.results?.[k]?.total) > 0);
const estNoWeight = ests => { const none = !ests.some(estPriced); return ests.filter(e => e.status !== 'approved' && ((!!e.inputs?._rframe?.job && !psSteel(e)) || (none && !estPriced(e)))); };

// small text prompt (modal)
function prompt2(label, value = '') {
  return new Promise(res => {
    const m = modal({ title: label, body: `<div class="field"><input id="p2" value="${esc(value)}"></div>`, foot: `<button class="btn green" id="p2ok">تم</button>`, onClose: () => res(null) });
    const ok = () => { const v = $('#p2', m.el).value.trim(); m.el.remove(); res(v || null); };
    $('#p2ok', m.el).onclick = ok; $('#p2', m.el).addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
  });
}

// 2.16: English UI for the estimate panels (the English labels are the sheet's own)
if (typeof EN !== 'undefined') {
  EST_PANELS.forEach(p => { (p.f || []).forEach(f => { if (!EN[f[1]]) EN[f[1]] = f[2]; }); (p.rows?.c || []).forEach(c => { if (!EN[c[1]]) EN[c[1]] = c[2][0].toUpperCase() + c[2].slice(1); }); });
  Object.assign(EN, { 'بيانات المشروع': 'Project data', 'أبعاد المبنى': 'Building dimensions', 'الحديد الرئيسي': 'Main steel', 'الرودز والتربيط': 'Rods & bracing', 'البيرلين والجيرت': 'Purlins & girts',
    'المسامير والأنكور': 'Bolts & anchors', 'التغطية': 'Cladding', 'الميزانين': 'Mezzanine', 'سلالم ودرابزين': 'Stairs & handrails', 'بيرلين السقف (45–51)': 'Roof purlins (45–51)', 'جيرت الحوائط (52–58)': 'Wall girts (52–58)',
    'أوردر': 'Order', 'تسعير': 'Estimating', 'اعتماد المدير': 'CEO approval', 'العرض جاهز': 'Quotation ready', 'اتبعت للعميل': 'Sent to client', 'موافقة العميل': 'Client approval', 'اعتماد العقد': 'Contract approval', 'مشروع': 'Project',
    'الاستيميشن معتمد — العرض في تاب "عروض الأسعار".': 'Estimate approved — the quotation is in the "Quotations" tab.' });
}
