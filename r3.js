/* RAFCO ERP — round 3 (v1.9.0). Loaded after every other module and overrides what it changes.
   Sections: print (A4 pages), detailing (nesting from ZIP / RAR, logs, revisions, files), fabrication & erection (workers + hours),
   sheeting on site, purchasing (weights, RAFCO stock, drafts, store receiving, vendor invoices, custody), invoice requests,
   collections (30 days), HR performance. */
'use strict';

// ======================================================================
//  1. Printing: every document is laid out as real A4 pages before printing (note 4)
//     – the page size is fixed (184 × 262 mm) so it fits inside the printable area of Electron, Chrome and Safari,
//       tables are split row by row with their header repeated, nothing is cut and no blank page is produced.
// ======================================================================
const PGS = { W: 184, H: 262, PAD: 4 };
const mmPx = v => v * 96 / 25.4;
async function waitImgs(root) { await Promise.all([...root.querySelectorAll('img')].map(i => i.complete && i.naturalWidth ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 4000); }))); }
function pgPaginate(src, avail) {
  const pages = [[]]; let used = 0;
  const cur = () => pages[pages.length - 1];
  const newPage = () => { if (cur().length) { pages.push([]); used = 0; } };
  const outer = el => { const cs = getComputedStyle(el); return el.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0); };
  const kids = [...src.children]; let lastEl = false, lastH = 0, lastTbl = null;
  for (let k = 0; k < kids.length; k++) {
    const el = kids[k];
    if (el.tagName === 'TABLE' && el.tBodies.length && !el.classList.contains('pg-keep')) {
      const cs = getComputedStyle(el), mt = parseFloat(cs.marginTop) || 0, mb = parseFloat(cs.marginBottom) || 0;
      const head = el.tHead, hh = head ? head.offsetHeight : 0;
      const rows = [...[...el.tBodies].flatMap(b => [...b.rows]).map(r => ({ r, f: false })), ...(el.tFoot ? [...el.tFoot.rows].map(r => ({ r, f: true })) : [])];
      let t = null; lastEl = false;
      const fIdx = rows.findIndex(x => x.f), lastB = (fIdx < 0 ? rows.length : fIdx) - 1;
      const fh = rows.filter(x => x.f).reduce((a, x) => a + x.r.offsetHeight, 0);     // totals stay together and with the last row
      for (let ri = 0; ri < rows.length; ri++) { const { r, f } = rows[ri];
        const h = r.offsetHeight, need = f ? (ri === fIdx ? fh : 0) : h + (ri === lastB ? fh : 0);
        if (!t || used + need > avail) {
          if (t || used + mt + hh + h > avail) newPage();
          t = el.cloneNode(false); t.style.marginBottom = '0'; if (head) t.appendChild(head.cloneNode(true)); t.appendChild(document.createElement('tbody'));
          t._hs = []; t._hh = mt + hh; cur().push(t); used += mt + hh;
        }
        let sec = f ? t.tFoot : t.tBodies[0]; if (!sec) sec = t.appendChild(document.createElement('tfoot'));
        const c = r.cloneNode(true); sec.appendChild(c); t._hs.push({ c, h, f }); used += h;
      }
      if (t) { t.style.marginBottom = mb + 'px'; used += mb; t._mb = mb; lastTbl = t; }
      continue;
    }
    const h = outer(el) + 1;
    if (h > avail) {                                   // taller than a page (big drawing) → its own page, scaled to fit
      newPage(); const s = avail / h, w = document.createElement('div');
      w.style.cssText = `height:${Math.floor((h - 1) * s)}px;overflow:hidden`; const c = el.cloneNode(true); c.style.transform = `scale(${s})`; c.style.transformOrigin = 'top left'; c.style.width = (100 / s) + '%';
      w.appendChild(c); cur().push(w); used = avail; continue;
    }
    const keepNext = /^H[1-4]$/.test(el.tagName) || el.classList.contains('keep-next');
    const keepPrev = ['sign2', 'sign3', 'dn-sign', 'keep-prev'].some(c => el.classList.contains(c));
    if (keepPrev && used + h > avail && lastEl && cur().length > 1 && lastH + h <= avail) { const prev = cur().pop(); pages.push([prev]); used = lastH; }   // signatures never sit alone on a page
    else if (keepPrev && used + h > avail && !lastEl && lastTbl && cur()[cur().length - 1] === lastTbl && lastTbl._hs.filter(x => !x.f).length > 3) {
      // the signatures take the last rows + totals of the table with them
      const T = lastTbl, body = T._hs.filter(x => !x.f), move = [...body.slice(-3), ...T._hs.filter(x => x.f)];
      const n = T.cloneNode(false); if (T.tHead) n.appendChild(T.tHead.cloneNode(true)); const nb = n.appendChild(document.createElement('tbody')); let nf = null;
      move.forEach(x => { if (x.f) { nf = nf || n.appendChild(document.createElement('tfoot')); nf.appendChild(x.c); } else nb.appendChild(x.c); });
      if (T.tFoot && !T.tFoot.rows.length) T.tFoot.remove(); pages.push([n]); used = T._hh + move.reduce((a, x) => a + x.h, 0) + (T._mb || 0); }
    else if (used + h > avail || (keepNext && kids[k + 1] && used + h + Math.min(90, outer(kids[k + 1])) > avail)) newPage();
    cur().push(el.cloneNode(true)); used += h; lastEl = true; lastH = h; lastTbl = null;
  }
  return pages.filter(p => p.length);
}
async function printPages(inner, name, opt = {}) {
  const lh = opt.lh !== false, cls = (opt.cls || '') + (opt.rtl ? ' rtl' : '');
  const headH = lh ? PGS.W * 289 / 1634 : 0, footH = lh ? PGS.W * 164 / 1664 : 0;
  const top = headH + (lh ? 3 : 0), bottom = footH + 6;
  const avail = mmPx(PGS.H - top - bottom - 2 * PGS.PAD) - 4;
  // measure with the same width and the same styles the page will have
  const ms = document.createElement('div'); ms.className = 'pgdoc pg-measure ' + cls; ms.style.width = (PGS.W - 2 * PGS.PAD) + 'mm';
  ms.innerHTML = inner; document.body.appendChild(ms);
  try {
    await waitImgs(ms);
    let src = ms, shell = null;
    if (ms.children.length === 1 && (ms.firstElementChild.classList.contains('tinv') || ms.firstElementChild.classList.contains('pg-flow'))) { shell = ms.firstElementChild; src = shell; }
    const pages = pgPaginate(src, avail);
    const pa = $('#print-area'); pa.innerHTML = '';
    pages.forEach((nodes, i) => {
      const pg = document.createElement('div'); pg.className = 'pgdoc-page';
      pg.innerHTML = `${lh ? `<img class="pg-bg" src="lh_bg.png"><img class="pg-head" src="lh_head.jpg"><img class="pg-foot" src="lh_foot.jpg">` : ''}
        ${opt.wm ? `<div class="pg-wm">${esc(opt.wm)}</div>` : ''}<div class="pg-body pgdoc ${cls}" style="top:${top}mm;bottom:${bottom}mm;padding:${PGS.PAD}mm"></div>${pages.length > 1 ? `<div class="pg-no" style="bottom:${footH + 1}mm">${i + 1} / ${pages.length}</div>` : ''}`;
      const body = pg.querySelector('.pg-body'); const box = shell ? body.appendChild(shell.cloneNode(false)) : body;
      nodes.forEach(n => box.appendChild(n)); pa.appendChild(pg);
    });
  } finally { ms.remove(); }
  await waitImgs($('#print-area'));
  document.body.classList.remove('printing-quote', 'printing-lh');
  document.documentElement.classList.add('printing-pg');
  if (opt.print) return window.desktop.print();
  const r = await window.desktop.pdf(String(name).replace(/[\\/:*?"<>|]+/g, '_'));
  if (r) toast(L('تم حفظ PDF', 'PDF saved'));
  return r;
}
// every letterhead document (PR, PO, nesting, statements, payment sheet, tax invoice…) goes through the page layout
printDoc = (inner, name, opt = {}) => printPages(inner, name, opt);

// delivery note on the letterhead
printDN = async function (dn, items) {
  if (!items) items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('dn_id', dn.id).order('mark').order('piece_no'));
  const g = {}; items.forEach(i => { const k = i.mark + '|' + (i.unit || ''); const x = g[k] = g[k] || { mark: i.mark, profile: i.profile, name: i.description, unit: i.kind === 'sheet' ? (i.unit || 'PCS') : 'PCS', qty: 0, w: 0 };
    x.qty += i.kind === 'sheet' ? nz(i.qty) : 1; x.w += nz(i.weight_kg) * (i.kind === 'sheet' ? nz(i.qty) : 1); });
  const rows = Object.values(g), e = v => esc(v ?? ''), d = new Date(dn.dn_date || Date.now());
  await printPages(`<h2 class="doc-t">DELIVERY NOTE — إشعار تسليم</h2>
    <table class="qt terms pg-keep"><tbody><tr><td class="lbl">DATE التاريخ</td><td>${e(d.toDateString())}</td><td class="lbl">SERIAL No. الرقم</td><td><b>${e(dn.dn_no)}</b></td></tr>
      <tr><td class="lbl">PROJECT المشروع</td><td>${e(dn.project_no)} — ${e(pname(dn.project_no))}</td><td class="lbl">Project P.O</td><td>${e(dn.po_ref)}</td></tr>
      <tr><td class="lbl">TO إلى</td><td colspan="3">${e(dn.to_place)}</td></tr></tbody></table>
    <table class="qt"><thead><tr><th>#</th><th>Part Mark</th><th>Profile</th><th>NAME</th><th>UNIT</th><th>QTY</th><th>Weight (kg)</th><th>NOTES</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${e(r.mark)}</td><td>${e(r.profile)}</td><td>${e(r.name)}</td><td>${e(r.unit)}</td><td class="r">${fmt(r.qty)}</td><td class="r">${fmt(r.w, 1)}</td><td></td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="5" class="r">TOTAL</td><td class="r">${fmt(rows.reduce((a, r) => a + r.qty, 0))}</td><td class="r">${fmt(rows.reduce((a, r) => a + r.w, 0), 1)}</td><td></td></tr></tfoot></table>
    <table class="qt terms pg-keep" style="width:60%;margin-top:10px"><tbody><tr><td class="lbl">DRIVER NAME</td><td>${e(dn.driver_name)}</td></tr><tr><td class="lbl">IQAMA NO</td><td>${e(dn.driver_iqama)}</td></tr>
      <tr><td class="lbl">TRUCK NO</td><td>${e(dn.truck_no)}</td></tr><tr><td class="lbl">CONTACT NO</td><td>${e(dn.driver_phone)}</td></tr></tbody></table>
    <div class="dn-sign"><div>Inventory Management</div><div>Production Management</div><div>QC Department</div><div>Received by</div><div>Received at site</div></div>`,
    `${dn.project_no} DELIVERY NOTE ${dn.dn_no}.pdf`);
};

// store voucher (سند إضافة / صرف) — Arabic, on the letterhead, sent to the printer
printVoucher = function (h, rows) {
  const k = rows.some(r => nz(r.qty_in)) ? 'سند إضافة مخزن' : rows.some(r => nz(r.qty_ret)) ? 'سند ارتجاع مخزن' : 'سند صرف مخزن';
  return printPages(`<h2 class="doc-t">${k} — ${esc(h.voucher || '')} <span class="muted">(${rows.length > 4 ? `${rows[0].id} … ${rows[rows.length - 1].id} — ${rows.length} ${L('بند', 'lines')}` : rows.map(r => r.id).join(', ')})</span></h2>
    <table class="qt terms pg-keep"><tbody><tr><td class="lbl">التاريخ</td><td>${esc(h.mv_date || '')}</td><td class="lbl">المشروع</td><td>${esc(h.project_no || '')} — ${esc(S.projMap?.[h.project_no] || '')}</td></tr>
      <tr><td class="lbl">PR</td><td>${esc(h.pr_no || '')}</td><td class="lbl">المورد</td><td>${esc(h.supplier || '')}</td></tr>
      <tr><td class="lbl">المخزن</td><td>${esc(h.store || '')}</td><td class="lbl">PO / INV — DN</td><td>${esc(h.po_inv || '')} ${esc(h.dn || '')}</td></tr></tbody></table>
    <table class="qt"><thead><tr><th>#</th><th>الكود</th><th>الوصف</th><th>وارد</th><th>منصرف</th><th>مرتجع</th><th>وزن القطعة kg</th><th>الوزن kg</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(r.code)}</td><td class="ltr">${esc(r.descr)}</td><td>${fmt(r.qty_in)}</td><td>${fmt(r.qty_out)}</td><td>${fmt(r.qty_ret)}</td><td>${fmt(r.unit_wt, 2)}</td><td>${fmt(nz(r.unit_wt) * (nz(r.qty_in) + nz(r.qty_out) + nz(r.qty_ret)), 1)}</td></tr>`).join('')}</tbody></table>
    <div class="sign3"><div>أمين المخزن<br>${esc(S.profile?.full_name || '')}</div><div>المستلم</div><div>الاعتماد</div></div>`, k + '.pdf', { rtl: true, print: true });
};

// ======================================================================
//  2. Purchase requests: automatic weights for every plate / profile (note 7), RAFCO stock hints (12),
//     drafts that are edited before release (8), site / erection requests (13)
// ======================================================================
Object.assign(PRC, { equipment: { ar: 'معدات', en: 'Equipment', ico: '🏗', tag: 'Equipment' }, tools: { ar: 'عِدد وأدوات', en: 'Tools', ico: '🛠', tag: 'Tools' },
  material: { ar: 'ماتيريال ناقصة', en: 'Missing material', ico: '📦', tag: 'Material' } });
Object.assign(PR_COLS, { equipment: [['item', 'Item'], ['spec', 'Specification / capacity'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty']],
  tools: [['item', 'Item'], ['spec', 'Specification'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty']], material: [['item', 'Item'], ['spec', 'Size / specification'], ['unit', 'Unit', PR_UNITS], ['qty', 'Qty']] });
const ROLLED2 = ['IPE', 'HEA', 'HEB', 'HEM', 'UC', 'UB', 'UPN'];
const numS = v => { const n = Number(String(v ?? '').replace(/,/g, '').trim()); return isFinite(n) ? n : NaN; };
// what the person typed → the store's item (type / grade / thk mm / size / length m) so the weight always comes out
function prNorm(cat, l) {
  let type = String(l.type || '').trim(), thk = String(l.thk ?? '').trim(), size = String(l.size ?? '').trim().replace(/\s+/g, '').replace(/[*×X]/g, 'x'), len = String(l.length ?? '').trim();
  const ln = numS(len); if (isFinite(ln) && ln > 50) len = String(ln / 1000);                       // length typed in mm
  if (cat === 'plates' || /plate|coil/i.test(type)) {
    const p = size.split('x').map(numS);
    if (p.length >= 2 && p.every(isFinite)) { size = String(p[0] > 20 ? p[0] / 1000 : p[0]); if (!len) len = String(p[1] > 50 ? p[1] / 1000 : p[1]); }
    else { const w = numS(size); if (isFinite(w) && w > 20) size = String(w / 1000); }
    if (!thk) { const m = String(l.size || '').match(/^(?:PL)?(\d+(?:\.\d+)?)$/i); }
    return { type: type || 'Plate / Sheet', grade: l.grade || '', thk, size, length: len };
  }
  const T = type.toUpperCase();
  if (ROLLED2.includes(T) || ROLLED2.some(r => size.toUpperCase().startsWith(r))) {
    let t2 = T, s2 = size.toUpperCase(); const pre = ROLLED2.find(r => s2.startsWith(r)); if (pre) { s2 = s2.slice(pre.length); if (!t2) t2 = pre; }
    if (t2 === 'UB') t2 = 'UC'; return { type: t2, grade: l.grade || '', thk: '', size: s2.toLowerCase(), length: len };
  }
  const parts = size.split('x').map(numS).filter(isFinite);
  if (/angle/i.test(type) && parts.length === 3 && !thk) return { type, grade: l.grade || '', thk: String(parts[2]), size: `${parts[0]}x${parts[1]}`, length: len };
  if (/shs|rhs|box|rect/i.test(type) && parts.length === 3 && !thk) return { type, grade: l.grade || '', thk: String(parts[2]), size: `${parts[0]}x${parts[1]}`, length: len };
  if (/pipe|chs/i.test(type) && parts.length === 2 && !thk) return { type, grade: l.grade || '', thk: String(parts[1]), size: String(parts[0]), length: len };
  if (/flat/i.test(type) && parts.length === 2 && !thk) return { type, grade: l.grade || '', thk: String(Math.min(...parts)), size: String(Math.max(...parts)), length: len };
  if (/round|rod/i.test(type) && !thk && parts.length === 1) return { type, grade: l.grade || '', thk: String(parts[0]), size: '', length: len };
  return { type, grade: l.grade || '', thk, size, length: len };
}
function secKgm(type, size) { const k = String(type) + String(size); const v = (S.sections || {})[k]; return v === undefined ? null : v; }
prCalc = function (cat, l, P = {}, sub) {
  if (cat === 'fasteners') return { code: fastCode(l), descr: fastDesc(l), unit_wt: fastWeight(l) };
  if (['consumables', 'equipment', 'tools', 'material'].includes(cat)) return { code: '', descr: [l.item, l.spec].filter(Boolean).join(' — '), unit_wt: null };
  if (cat === 'sheeting') { if (l.acc) return { code: '', descr: l.item || '', unit_wt: null }; return sheetLine(sub, P, l); }
  const it = prNorm(cat, l);
  let w = null;
  if (ROLLED2.includes(it.type)) { const k = secKgm(it.type, it.size); w = k == null || !isFinite(numS(it.length)) ? null : k * numS(it.length); }
  else w = Calc.unitWeight(it, S.sections || {});
  if (w != null && !(w > 0)) w = null;
  return { code: Calc.materialCode(it), descr: Calc.description(it), unit_wt: w == null ? null : Math.round(w * 1000) / 1000, norm: it };
};
// size suggestions per profile type, from the section weights table
function prListAttr(cat, k, l) {
  if (k !== 'size' || !['hot_rolled', 'plates'].includes(cat)) return '';
  const t = String(l.type || '').toUpperCase() === 'UB' ? 'UC' : String(l.type || '');
  const sizes = cat === 'plates' ? ['1.0', '1.25', '1.5', '2.0', '2.5'] : [...new Set((S.sectionRows || []).filter(s => s.type === t).map(s => s.size))];
  if (!sizes.length) return '';
  const id = 'dl-sz-' + (cat + t).replace(/[^a-z0-9]/gi, '');
  if (!document.getElementById(id)) { const d = document.createElement('datalist'); d.id = id; d.innerHTML = sizes.map(x => `<option value="${esc(x)}">`).join(''); document.body.appendChild(d); }
  return `list="${id}"`;
}
// RAFCO stock (project 1001) → hints while the request is written
const PRSTK = { at: 0, rows: [] };
async function prStockLoad() { if (Date.now() - PRSTK.at < 60000) return; try { PRSTK.rows = (await fetchAll(() => S.sb.from('v_stock').select('*'))).filter(r => nz(r.rafco_balance) > 0); PRSTK.at = Date.now(); } catch (e) { PRSTK.rows = []; } }
function prStockMatch(cat, l, c) {
  const R = PRSTK.rows; if (!R.length) return { exact: null, near: [] };
  if (cat === 'plates' || cat === 'hot_rolled') {
    const it = c.norm || prNorm(cat, l); if (!it.type) return { exact: null, near: [] };
    const exact = R.find(r => r.code && r.code === c.code) || null;
    const same = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();
    const near = R.filter(r => r !== exact && r.type === it.type && (cat === 'plates' ? (nz(r.thk) === nz(it.thk) || Math.abs(nz(r.thk) - nz(it.thk)) <= 2) : same(r.size, it.size) || (it.thk && nz(r.thk) === nz(it.thk) && same(r.size, it.size)))
      && (cat !== 'plates' || nz(r.size) * nz(r.length) >= nz(it.size) * nz(it.length) * 0.5)).slice(0, 4);
    return { exact, near };
  }
  if (cat === 'fasteners') { const exact = R.find(r => r.code && r.code === c.code) || null; const sz = String(l.size || '').toUpperCase();
    return { exact, near: sz ? R.filter(r => r !== exact && /bolt|nut|washer|screw|anchor|rod/i.test(r.descr || r.type || '') && String(r.descr || '').toUpperCase().includes(sz)).slice(0, 3) : [] }; }
  const words = String([l.item, l.spec].filter(Boolean).join(' ')).toLowerCase().split(/[^a-z0-9؀-ۿ.]+/).filter(w => w.length > 2);
  if (!words.length) return { exact: null, near: [] };
  const hits = R.map(r => ({ r, n: words.filter(w => String(r.descr || '').toLowerCase().includes(w)).length })).filter(x => x.n).sort((a, b) => b.n - a.n);
  return { exact: hits.length && hits[0].n === words.length ? hits[0].r : null, near: hits.filter(x => x.n < words.length).slice(0, 3).map(x => x.r) };
}
function prStockHint(cat, l, c) {
  if (!nz(l.qty)) return '';
  const { exact, near } = prStockMatch(cat, l, c);
  if (!l._stk || !nz(l.store_qty)) l._stk = exact || near[0] || null;
  const take = nz(l.store_qty);
  if (take) return `<span class="pill in">✔ ${fmt(take)} ${L('من الستوك', 'from stock')}</span><br><b class="num">${fmt(nz(l.qty) - take)}</b> ${L('شراء', 'to buy')} <span class="link" data-take="0">${L('تراجع', 'undo')}</span>`;
  if (exact) { const n = Math.min(nz(exact.rafco_balance), nz(l.qty)); l._stk = exact;
    return `<span class="pill ret" title="${esc(exact.descr || '')}">⚠ ${L('في الستوك', 'In stock')}: <b>${fmt(exact.rafco_balance)}</b></span><br><span class="link" data-take="${n}">${L('خد', 'Take')} ${fmt(n)} ${L('واطلب', '& buy')} ${fmt(nz(l.qty) - n)}</span>`; }
  if (near.length) { l._stk = near[0]; return `<span class="pill gray" title="${esc(near.map(r => `${r.descr} — ${fmt(r.rafco_balance)}`).join('\n'))}">≈ ${L('قريب في الستوك', 'Similar in stock')}: ${esc(near[0].descr || near[0].code)} (${fmt(near[0].rafco_balance)})</span>
      <br><span class="link" data-take="${Math.min(nz(near[0].rafco_balance), nz(l.qty))}">${L('استخدمه بداله', 'Use it instead')}</span>`; }
  return '';
}
// save / update a request (draft or released) + reservations of RAFCO stock
savePR = async function (hd0, rows) {
  const hd = { ...hd0 }, id = hd.id, status = hd.status || 'submitted'; delete hd.id; delete hd.status;
  if (status === 'submitted') hd.released_at = new Date().toISOString();
  let pr;
  if (id) { const { data, error } = await S.sb.from('purchase_requests').update({ ...hd, status }).eq('id', id).select().single(); if (error) throw error; pr = data;
    const { error: e0 } = await S.sb.from('pr_lines').delete().eq('pr_id', id); if (e0) throw e0; }
  else { const { data: no } = await S.sb.rpc('next_pr_no', { p_project: hd.project_no });
    const { data, error } = await S.sb.from('purchase_requests').insert({ ...hd, pr_no: no, status, requested_by_name: ME().full_name || ME().email }).select().single(); if (error) throw error; pr = data; }
  const no = pr.pr_no, rolled = ['plates', 'hot_rolled'].includes(hd.category);
  const recs = rows.map(({ l, c }, i) => { const n = rolled ? (c.norm || prNorm(hd.category, l)) : l; const a = { ...l }; delete a._stk;
    return { pr_id: pr.id, project_no: hd.project_no, pr_no: no, pr_date: today(), category: hd.category, sort: i,
      type: rolled ? n.type : prCatName(hd.category, hd.sub), grade: (rolled ? n.grade : l.grade) || null,
      thk: rolled && isFinite(numS(n.thk)) && n.thk !== '' ? numS(n.thk) : null, size: rolled ? (n.size || null) : (l.size != null && l.size !== '' ? String(l.size) : null),
      length: rolled ? (isFinite(numS(n.length)) && n.length !== '' ? numS(n.length) : null) : (isNumS(l.length_mm) ? Number(l.length_mm) / 1000 : null),
      ordered: nz(l.qty), store_qty: Math.min(nz(l.store_qty), nz(l.qty)), unit: l.unit || (hd.category === 'sheeting' ? 'PCS' : null), unit_wt: c.unit_wt ?? null, code: c.code || null, descr: c.descr || l.item || null, note: l.note || null,
      attrs: a, requested_by: pr.requested_by_name || ME().full_name || ME().email, source: hd.dept }; });
  for (let i = 0; i < recs.length; i += 300) { const { error: e2 } = await S.sb.from('pr_lines').insert(recs.slice(i, i + 300)); if (e2) { if (!id) await S.sb.from('purchase_requests').delete().eq('id', pr.id); throw e2; } }
  await S.sb.from('stock_reservations').delete().eq('pr_id', pr.id).eq('status', 'pending');
  if (status === 'submitted') { const rs = rows.filter(({ l }) => nz(l.store_qty) > 0 && l._stk).map(({ l }) => ({ pr_id: pr.id, project_no: hd.project_no, code: l._stk.code, descr: l._stk.descr, type: l._stk.type, grade: l._stk.grade,
      thk: l._stk.thk, size: l._stk.size, length: l._stk.length, unit_wt: l._stk.unit_wt, qty: Math.min(nz(l.store_qty), nz(l.qty)), status: 'pending', created_by_name: ME().full_name || null }));
    if (rs.length) await S.sb.from('stock_reservations').insert(rs); }
  await logEvent({ pcode: hd.project_no }, 'note', `${no} — ${prCatName(hd.category, hd.sub)} → ${status === 'draft' ? L('مسودة', 'draft') : L('المشتريات', 'procurement')}`);
  return pr;
};
// open a saved request (draft) back in the form
async function editPRDraft(id, after) {
  const { data: pr } = await S.sb.from('purchase_requests').select('*').eq('id', id).single();
  const lines = await fetchAll(() => S.sb.from('pr_lines').select('*').eq('pr_id', id).order('sort'));
  await prStockLoad();
  prForm({ ...pr, after }, lines.map(l => ({ ...(l.attrs || {}), qty: String(l.ordered), store_qty: nz(l.store_qty) })));
}
// chooser: design / detailing get the 5 sheets; the site (installation) also gets equipment, tools and missing material
prChooser = function (dept, project, opt = {}) {
  const site = dept === 'installation' || opt.site;
  const cats = Object.entries(PRC).filter(([k]) => site || !['equipment', 'tools', 'material'].includes(k));
  const m = modal({ title: `${L('طلب شراء جديد — اختار النوع', 'New purchase request — choose the type')}${site ? ' — ' + L('للموقع', 'for site') : ''}`, body: `<div class="pr-cats">
      ${cats.map(([k, c]) => `<a data-c="${k}"><span class="i">${c.ico}</span><b>${c.en}</b><span>${c.ar}</span></a>`).join('')}</div>
      <div id="prc-sub" style="display:none"><h3 class="sec">Sheeting</h3><div class="pr-cats">${Object.entries(SHEET_SUB).map(([k, [en, ar]]) => `<a data-s="${k}"><b>${en}</b><span>${ar}</span></a>`).join('')}
        <a data-s="tekla" class="tekla"><span class="i">⬆</span><b>${L('رفع إكسل تكلا', 'Upload Tekla Excel')}</b><span>${L('يقرا الساندويتش والميتال ديك والكوريجيتد أوتوماتيك', 'reads sandwich / metal deck / corrugated automatically')}</span></a></div></div>
      ${site ? `<p class="muted">${L('طلبات الموقع بتنزل على مخزن الموقع مباشرة، والعِدد والمعدات بتتسجل عهدة.', 'Site requests are delivered to the site store; tools and equipment are recorded as custody.')}</p>` : ''}` });
  const base = { dept, project_no: project, deliver_to: site ? 'site' : undefined };
  $$('[data-c]', m.el).forEach(a => a.onclick = async () => { const c = a.dataset.c; if (c === 'sheeting') { $('#prc-sub', m.el).style.display = ''; return; } m.close();
    if (c === 'equipment') { const r = await rentAsk(); if (!r) return; return prForm({ ...base, category: c, ...r }); }
    prStockLoad(); prForm({ ...base, category: c }); });
  $$('[data-s]', m.el).forEach(a => a.onclick = () => { m.close(); a.dataset.s === 'tekla' ? teklaSheetingImport(dept, project) : prForm({ ...base, category: 'sheeting', sub: a.dataset.s, deliver_to: 'site' }); });
};
function rentAsk() {
  return new Promise(res => { const m = modal({ title: L('المعدّة: شراء ولا إيجار؟', 'Equipment: buy or rent?'), body: `<div class="form-grid"><div class="field"><label>${L('النوع', 'Type')}</label><select id="ra-t"><option value="0">${L('شراء', 'Buy')}</option><option value="1">${L('إيجار', 'Rent')}</option></select></div>
      <div class="field"><label>${L('مدة الإيجار (يوم)', 'Rent period (days)')}</label><input type="number" id="ra-d" min="1"></div></div>`, foot: `<button class="btn green" id="ra-ok">${L('متابعة', 'Continue')}</button>` });
    let done = false; $('#ra-ok', m.el).onclick = () => { const rent = $('#ra-t', m.el).value === '1', d = Number($('#ra-d', m.el).value) || null; if (rent && !d) return toast(L('اكتب مدة الإيجار', 'Enter the rent period'), true); done = true; m.close(); res({ rent, rent_days: rent ? d : null }); };
    const x = $('.x', m.el); if (x) x.addEventListener('click', () => { if (!done) res(null); }); });
}

// ======================================================================
//  3. Design & detailing: tabs inside each module — work, log (auto from assignments), purchase requests,
//     nesting (detailing head) from a ZIP / RAR of DXFs + the part list (notes 1, 2, 8, 9)
// ======================================================================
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
const JOB_DONE = ['review', 'released', 'sent', 'approved', 'code_c'];
async function engLog(el, stage) {
  const jobs = await fetchAll(() => S.sb.from('eng_jobs').select('*').eq('stage', stage).order('id', { ascending: false }));
  const F = S._elf = S._elf || {};
  const engs = [...new Set(jobs.map(j => j.assignee_name).filter(Boolean))].sort(), projs = [...new Set(jobs.map(j => j.project_no))].sort();
  el.innerHTML = `<div class="filters"><div><label>${L('المشروع', 'Project')}</label><select id="el-p"><option value="">${L('الكل', 'All')}</option>${projs.map(p => `<option ${p === F.p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
      <div><label>${L('المهندس', 'Engineer')}</label><select id="el-e"><option value="">${L('الكل', 'All')}</option>${engs.map(p => `<option ${p === F.e ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
      <div><label>${L('الحالة', 'Status')}</label><select id="el-s"><option value="">${L('الكل', 'All')}</option><option value="open" ${F.s === 'open' ? 'selected' : ''}>${L('لسه شغّال', 'Open')}</option><option value="done" ${F.s === 'done' ? 'selected' : ''}>${L('خلص', 'Finished')}</option></select></div>
      <div class="grow"></div><button class="btn ghost" id="el-x">⬇ Excel</button></div><div id="el-k"></div><div id="el-g"></div>`;
  const cols = [{ key: 'project_no', label: L('رقم المشروع', 'Project No.'), f: j => `<b class="ltr">${esc(j.project_no)}</b>` }, { key: 'pn', label: L('المشروع', 'Project'), v: j => pname(j.project_no) },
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
// purchase requests raised by the department: drafts can be edited / released / cancelled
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

// ---------- archives: ZIP (and ZIP inside ZIP) / RAR ----------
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

// ---------- nesting from the detailing files ----------
const NZ = { plates: { gap: 10, margin: 10, grade: 'S275', stock: [{ t: '', w: 1500, l: 6000 }, { t: '', w: 2000, l: 6000 }, { t: '', w: 1250, l: 2500 }] },
  bars: { kerf: 3, stocks: '12000, 6000', splice: false, spliceType: 'v', minSeg: 1000, grade: 'S275' } };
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
      for (let k = 0; k < qty; k++) plates.push({ id: id++, mark: p.mark, t: pl.t, w: shape.w, h: shape.h, area: shape.area, loops: shape.loops });
      continue;
    }
    const pr = profParse(p.profile);
    if (pr) { let len = nz(p.length_mm);
      if (!len && d) { try { const sh = shapeFromLoops(dxfParse(new TextDecoder().decode(d.bytes))); len = Math.max(sh.w, sh.h); } catch (e) {} }
      if (!len) { other.push(p.mark + ' ' + (p.profile || '')); continue; }
      const g = bars[pr.key] = bars[pr.key] || { ...pr, pcs: [] }; for (let k = 0; k < qty; k++) g.pcs.push({ mark: p.mark, len }); continue; }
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
  const bres = Object.keys(bars).sort().map(k => { const g = bars[k], r = nestBars(g.pcs, stocks, { kerf: NZ.bars.kerf, splice: NZ.bars.splice, spliceType: NZ.bars.spliceType, minSeg: NZ.bars.minSeg, depth: g.depth });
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
        await nestDraftPR(pno, 'plates', run, sum.map(r => ({ type: 'Plate / Sheet', grade: NZ.plates.grade, thk: String(r.t), size: String(r.w / 1000), length: String(r.l / 1000), qty: String(r.n), unit: 'PC' }))); } catch (e) { fail(e); } }; }
  else P.innerHTML = `<div class="empty">${L('مفيش بلتات', 'No plates')}</div>`;
  if (res.bres.length) { showBarRes(pno, B, res.bres, NZ.bars);
    $('#nr-pr', B).onclick = async () => { try { const tot = res.bres.reduce((a, r) => a + r.kg, 0), lines = [];
        res.bres.forEach(r => Object.entries(r.cnt).forEach(([l, n]) => lines.push({ type: r.g.type, grade: NZ.bars.grade, thk: r.g.thk == null ? '' : String(r.g.thk), size: r.g.size, length: String(l / 1000), qty: String(n), unit: 'PC' })));
        const { data: run, error } = await S.sb.from('nest_runs').insert({ project_no: pno, kind: 'profiles', settings: { ...NZ.bars, src: res.src }, result: res.bres.map(r => ({ k: r.k, cnt: r.cnt, use: r.use, kg: r.kg })), total_weight: tot, created_by_name: ME().full_name }).select().single(); if (error) throw error;
        await nestDraftPR(pno, 'hot_rolled', run, lines); } catch (e) { fail(e); } }; }
  else B.innerHTML = `<div class="empty">${L('مفيش قطاعات هوت رولد', 'No hot-rolled profiles')}</div>`;
  if (!res.pres.length && res.bres.length) $('[data-nr="b"]', R).click();
}
// the nesting result becomes a DRAFT purchase request that opens for editing; it reaches procurement only on Release
async function nestDraftPR(pno, cat, run, lines) {
  await prStockLoad();
  const rows = lines.map(l => ({ l, c: prCalc(cat, l) }));
  const pr = await savePR({ project_no: pno, category: cat, sub: null, dept: 'detailing', required_date: null, note: L('من النستنج', 'From nesting') + ' #' + run.id, props: null,
    source_file: 'Nesting #' + run.id + (run.settings?.src ? ' — ' + run.settings.src : ''), nest_id: run.id, status: 'draft' }, rows);
  await S.sb.from('nest_runs').update({ pr_id: pr.id }).eq('id', run.id);
  toast(`${pr.pr_no} 💾 ${L('اتعمل مسودة — راجعها وعدّل قبل الـ Release', 'draft created — review and edit before release')}`);
  editPRDraft(pr.id, () => pageEngWork('detailing', 'prs'));
}

// ======================================================================
//  4. Fabrication & erection: who worked on every piece in every stage and for how many hours (notes 5, 6)
// ======================================================================
{ const i = FAB_ST.findIndex(x => x[0] === 'st_deliv'); if (i >= 0) FAB_ST.splice(i, 1); const b = FAB_ST.find(x => x[0] === 'st_blast'); if (b) b[2] = 'ساند بلاست'; }      // stages: fabrication, welding, sand blasting, painting → ready for shipping
fabProgress = function (items) {
  const parts = items.filter(i => i.kind === 'part'), asm = items.filter(i => i.kind === 'assembly'), n = FAB_ST.length;
  const wp = parts.reduce((a, i) => a + nz(i.weight_kg) * nz(i.qty), 0), wc = parts.filter(i => i.cut).reduce((a, i) => a + nz(i.weight_kg) * nz(i.qty), 0);
  const wa = asm.reduce((a, i) => a + nz(i.weight_kg), 0);
  const st = {}; FAB_ST.forEach(([k]) => { st[k] = wa ? asm.filter(i => i[k] === 'yes').reduce((a, i) => a + nz(i.weight_kg), 0) / wa * 100 : 0; });
  const asmDone = wa ? asm.reduce((a, i) => a + nz(i.weight_kg) * FAB_ST.filter(([k]) => i[k] === 'yes').length / n, 0) / wa : 0;
  const cutPct = wp ? wc / wp * 100 : 0, total = (wp ? cutPct * 0.10 : 0) + asmDone * (wp ? 90 : 100);
  return { total, cutPct, st, wp, wa, ready: asm.filter(i => i.ready_ship).length, asm: asm.length, parts: parts.length, hold: asm.filter(i => FAB_ST.some(([k]) => i[k] === 'hold')).length,
    readyPct: wa ? asm.filter(i => i.ready_ship).reduce((a, i) => a + nz(i.weight_kg), 0) / wa * 100 : 0 };
};
const itemW = i => nz(i.weight_kg) * (i.kind === 'sheet' || i.kind === 'part' ? nz(i.qty) || 1 : 1);
instProgress = function (items) {
  const its = items.filter(i => i.kind === 'assembly' || i.kind === 'sheet'), wa = its.reduce((a, i) => a + itemW(i), 0);
  const st = {}; INST_ST.forEach(([k]) => { st[k] = wa ? its.filter(i => i[k] === 'yes').reduce((a, i) => a + itemW(i), 0) / wa * 100 : 0; });
  const total = wa ? its.reduce((a, i) => a + itemW(i) * INST_ST.filter(([k]) => i[k] === 'yes').length / 3, 0) / wa * 100 : 0;
  return { total, st, onSite: its.filter(i => i.location === 'site').length, asm: its.length, missing: its.filter(i => i.received === 'missing').length };
};
const STAGE_ROLES = { cut: [['cutter', 'Cutter', 'كتر (القص)']], st_fab: [['fabricator', 'Fabricator', 'فابريكيتور'], ['helper', 'Helper', 'هيلبر']], st_weld: [['welder', 'Welder', 'لحام']],
  st_blast: [['blaster', 'Sand blaster', 'ساند بلاستر']], st_paint: [['painter', 'Painter', 'بينتر']], st_lift: [['rigger', 'Rigger / crane operator', 'ريجر / ونش']],
  st_torque: [['erector', 'Erector (bolting / torquing)', 'تركيب وربط']], st_handover: [['supervisor', 'Supervisor / QC', 'مشرف / جودة']], fix: [['fixer', 'Sheeting fixer', 'تركيب شيتنج']] };
const ROLE_LBL = Object.fromEntries(Object.values(STAGE_ROLES).flat().map(([k, en, ar]) => [k, L(ar, en)]));
const STAGE_LBL = k => ({ cut: L('القص', 'Cutting'), ...Object.fromEntries(FAB_ST.map(([s, en, ar]) => [s, L(ar, en)])), ...Object.fromEntries(INST_ST.map(([s, en, ar]) => [s, L(ar, en)])) })[k] || k;
async function peopleList() { if (!S._people || Date.now() - (S._peopleAt || 0) > 120000) { S._people = (await fetchAll(() => S.sb.from('v_people').select('*')).catch(() => [])).filter(p => p.active !== false); S._peopleAt = Date.now(); } return S._people; }
// the workers dialog: one or more people per role, hours each
async function workersModal({ title, stage, items, roles }) {
  const ppl = await peopleList(); roles = roles || STAGE_ROLES[stage] || [['worker', 'Worker', 'عامل']];
  const W = roles.map(([r]) => ({ role: r, name: '', hours: '' }));
  const tw = items.reduce((a, i) => a + itemW(i), 0);
  return new Promise(res => {
    const m = modal({ wide: true, title, body: `<p>${items.length} ${L('بند', 'items')} — <b class="num">${fmt(tw / 1000, 3)} t</b></p>
      <div class="form-grid"><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="wk-d" value="${today()}"></div></div>
      <table class="lines" id="wk-t"><thead><tr><th>${L('الوظيفة', 'Role')}</th><th>${L('الشخص', 'Person')}</th><th>${L('عدد الساعات', 'Hours')}</th><th></th></tr></thead><tbody></tbody></table>
      <button class="btn ghost sm" id="wk-add">+ ${L('شخص', 'Person')}</button>
      <datalist id="dl-ppl">${ppl.map(p => `<option value="${esc(p.name)}">${esc([p.emp_no, p.position].filter(Boolean).join(' — '))}</option>`).join('')}</datalist>
      <p class="muted">${L('الساعات بتتوزع على البنود حسب الوزن، وكل شخص بياخد نصيبه من الوزن حسب ساعاته. لو المرحلة اشتغل عليها أكتر من حد، زوّد سطر لكل واحد.', 'Hours are spread over the items by weight; each person is credited with weight in proportion to his hours. Add a line for every person who worked.')}</p>`,
      foot: `<button class="btn green" id="wk-ok">✔ ${L('تسجيل', 'Record')}</button>` });
    const tb = $('tbody', m.el);
    const draw = () => { tb.innerHTML = W.map((w, i) => `<tr><td><select data-w="${i}" data-k="role">${roles.concat(Object.values(STAGE_ROLES).flat().filter(r => !roles.some(x => x[0] === r[0]))).map(([k, en, ar]) => `<option value="${k}" ${k === w.role ? 'selected' : ''}>${esc(L(ar, en))}</option>`).join('')}</select></td>
        <td><input data-w="${i}" data-k="name" list="dl-ppl" value="${esc(w.name)}" placeholder="${L('اكتب أو اختار الاسم', 'Type or pick the name')}"></td><td><input data-w="${i}" data-k="hours" type="number" min="0" step="0.5" value="${esc(w.hours)}" style="width:90px"></td>
        <td><span class="del-line" data-wx="${i}">✕</span></td></tr>`).join('');
      $$('[data-w]', tb).forEach(x => x.oninput = x.onchange = () => { W[Number(x.dataset.w)][x.dataset.k] = x.value.trim(); });
      $$('[data-wx]', tb).forEach(x => x.onclick = () => { W.splice(Number(x.dataset.wx), 1); draw(); }); };
    draw(); $('#wk-add', m.el).onclick = () => { W.push({ role: W[W.length - 1]?.role || roles[0][0], name: '', hours: '' }); draw(); };
    let done = false;
    $('#wk-ok', m.el).onclick = () => { const ws = W.filter(w => w.name).map(w => ({ ...w, hours: nz(w.hours), employee_id: ppl.find(p => p.name === w.name)?.id || null }));
      if (!ws.length) return toast(L('اكتب مين اشتغل', 'Enter who worked'), true); if (ws.some(w => !(w.hours > 0))) return toast(L('اكتب عدد الساعات لكل شخص', 'Enter the hours for every person'), true);
      done = true; m.close(); res({ date: $('#wk-d', m.el).value || today(), workers: ws }); };
    const x = $('.x', m.el); if (x) x.addEventListener('click', () => { if (!done) res(null); });
  });
}
// set a stage on a set of items; "yes" records the workers
async function setStage({ items, stage, val, dept, pno, roles, title }) {
  const col = stage === 'cut' ? 'cut' : stage;
  if (val === 'yes') {
    const r = await workersModal({ title: title || `${STAGE_LBL(stage)} — ${pno}`, stage, items, roles }); if (!r) return false;
    const tw = items.reduce((a, i) => a + itemW(i), 0) || items.length, roleH = {}; r.workers.forEach(w => { roleH[w.role] = (roleH[w.role] || 0) + w.hours; });
    const recs = []; for (const i of items) { const sh = (itemW(i) || 1) / tw;
      for (const w of r.workers) recs.push({ item_id: i.id, project_no: pno, phase: i.phase || 1, dept, stage, role: w.role, employee_id: w.employee_id, person_name: w.name, hours: Math.round(w.hours * sh * 1000) / 1000,
        weight_kg: Math.round(itemW(i) * (roleH[w.role] ? w.hours / roleH[w.role] : 1) * 1000) / 1000, work_date: r.date, created_by_name: ME().full_name || null }); }
    await S.sb.from('stage_work').delete().in('item_id', items.map(i => i.id)).eq('stage', stage);
    for (let k = 0; k < recs.length; k += 400) { const { error } = await S.sb.from('stage_work').insert(recs.slice(k, k + 400)); if (error) throw error; }
    const at = r.date + 'T12:00:00.000Z';
    const patch = stage === 'cut' ? { cut: true, cut_at: at } : { [col]: 'yes', [col + '_at']: at }; patch.updated_at = new Date().toISOString();
    for (let k = 0; k < items.length; k += 300) { const { error } = await S.sb.from('fab_items').update(patch).in('id', items.slice(k, k + 300).map(i => i.id)); if (error) throw error; }
    return true;
  }
  const patch = stage === 'cut' ? { cut: false, cut_at: null } : { [col]: val, [col + '_at']: null }; patch.updated_at = new Date().toISOString();
  const { error } = await S.sb.from('fab_items').update(patch).in('id', items.map(i => i.id)); if (error) throw error;
  await S.sb.from('stage_work').delete().in('item_id', items.map(i => i.id)).eq('stage', stage);
  return true;
}
const workMap = rows => { const m = {}; rows.forEach(w => { const a = (m[w.item_id] = m[w.item_id] || {}); (a[w.stage] = a[w.stage] || []).push(w); }); return m; };
const shortName = n => String(n || '').split(/\s+/).slice(0, 2).join(' ');
const whoCell = ws => ws && ws.length ? `<div class="who">${[...new Map(ws.map(w => [w.person_name, w])).values()].map(w => esc(shortName(w.person_name))).join('، ')} · <b class="num">${fmt(ws.reduce((a, w) => a + nz(w.hours), 0), 1)}h</b></div>` : '';
const itemHours = (wm, id) => Object.values(wm[id] || {}).flat().reduce((a, w) => a + nz(w.hours), 0);

fabProject = async function (pno, el, kind = 'assembly') {
  const [items0, ords, work] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true).in('kind', ['assembly', 'part']).order('mark').order('piece_no')),
    fetchAll(() => S.sb.from('project_orders').select('*').eq('project_no', pno).eq('stage', 'fabrication').neq('status', 'cancelled').order('id', { ascending: false })),
    fetchAll(() => S.sb.from('stage_work').select('*').eq('project_no', pno).eq('dept', 'fabrication')).catch(() => [])]);
  const wm = workMap(work);
  const phases = [...new Set(items0.map(i => i.phase || 1))].sort((a, b) => a - b), fph = ((S._fph = S._fph || {})[pno]) || 'all';
  const items = fph === 'all' ? items0 : items0.filter(i => (i.phase || 1) === Number(fph));
  const ord = (fph === 'all' ? ords.find(o => ['started', 'issued'].includes(o.status)) || ords[0] : ords.find(o => (o.phase || 1) === Number(fph))) || null;
  const f = fabProgress(items), head = isHead('fabrication') || ME().role === 'fabrication';
  const started = ord && ['started', 'issued'].includes(ord.status);
  const asm = items.filter(i => i.kind === 'assembly'), parts = items.filter(i => i.kind === 'part');
  const hTot = work.filter(w => items.some(i => i.id === w.item_id)).reduce((a, w) => a + nz(w.hours), 0);
  el.innerHTML = `${!ord ? `<div class="msg wait">${L('مدير المشروع لسه ما بدأش أمر التصنيع للمشروع ده', 'The PM has not started the fabrication order yet')}</div>` : ord.status === 'hold' ? `<div class="msg err">⏸ ${L('أمر التصنيع عليه هولد', 'Fabrication order on hold')} — ${esc(ord.hold_reason || '')}</div>` : ''}
    <div class="card"><div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center"><b>${L('إجمالي التصنيع', 'Total')}: ${pbar(f.total, 160)}</b><span>${L('القص', 'Cutting')} ${pbar(f.cutPct, 70)}</span>
      ${FAB_ST.map(([k, en, ar]) => `<span>${L(ar, en)} ${pbar(f.st[k], 70)}</span>`).join('')}<span>🚚 ${L('جاهز للشحن', 'Ready')} ${pbar(f.readyPct, 70)}</span>
      <span class="muted">${f.ready}/${f.asm} ${L('قطعة', 'pcs')} — ⏱ <b class="num">${fmt(hTot, 1)}</b> ${L('ساعة عمل', 'man-hours')}</span></div></div>
    ${phases.length > 1 || ords.length > 1 ? `<div class="filters"><div><label>${L('أمر التصنيع (الفيز)', 'Fabrication order (phase)')}</label><select id="fw-ph"><option value="all">${L('كل الفيزات', 'All phases')}</option>${phases.map(x => { const o = ords.find(y => (y.phase || 1) === x);
      return `<option value="${x}" ${String(x) === String(fph) ? 'selected' : ''}>Phase ${x}${o ? ' — ' + esc(OST[o.status]) : ''}</option>`; }).join('')}</select></div></div>` : ''}
    <div class="tabs"><a data-k="assembly" class="${kind === 'assembly' ? 'active' : ''}">${L('الأسمبلي ليست', 'Assembly list')} (${asm.length})</a><a data-k="part" class="${kind === 'part' ? 'active' : ''}">${L('البارت ليست — القص', 'Part list — cutting')} (${parts.length})</a>
      <a data-k="files" class="${kind === 'files' ? 'active' : ''}">📁 ${L('ملفات الديتيلنج', 'Detailing files')}</a></div><div id="fw-b"></div>`;
  $$('.tabs a[data-k]', el).forEach(a => a.onclick = () => fabProject(pno, el, a.dataset.k));
  if ($('#fw-ph', el)) $('#fw-ph', el).onchange = e => { S._fph[pno] = e.target.value; fabProject(pno, el, kind); };
  const B = $('#fw-b', el), can2 = head && started, again = () => fabProject(pno, el, kind);
  if (kind === 'files') return projectFiles(B, pno, ['detailing', 'design']);
  if (kind === 'part') {
    B.innerHTML = `${can2 ? `<div class="bulk"><button class="btn green sm" data-bk="1">✔ ${L('اتقطع — مين قطع وكام ساعة', 'Cut — who and how many hours')}</button><button class="btn ghost sm" data-bk="0">↩ ${L('لم يتقطع', 'Not cut')}</button><label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث', 'Search')}"></div>` : ''}
      <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>PartPos</th><th>Profile</th><th>${L('العدد', 'No.')}</th><th>Material</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th><th>Cut</th></tr></thead><tbody>
      ${parts.map(i => `<tr data-iid="${i.id}" data-m="${esc(i.mark.toLowerCase())}"><td>${can2 ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr">${esc(i.mark)}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.qty)}</td><td>${esc(i.material || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(nz(i.weight_kg) * nz(i.qty), 1)}</td><td>${i.cut ? ynh('yes') : ynh('no')}${whoCell(wm[i.id]?.cut)}</td></tr>`).join('')}</tbody></table></div>`;
    if (can2) { $$('[data-bk]', B).forEach(b => b.onclick = async () => { const ids = $$('input[data-id]:checked', B).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد بنود', 'Select lines'), true);
        try { if (await setStage({ items: parts.filter(i => ids.includes(i.id)), stage: 'cut', val: b.dataset.bk === '1' ? 'yes' : 'no', dept: 'fabrication', pno, title: `${L('القص', 'Cutting')} — ${pno}` })) again(); } catch (e) { fail(e); } });
      wireSel(B); }
    return;
  }
  B.innerHTML = `${can2 ? `<div class="bulk"><select id="fw-st">${FAB_ST.map(([k, en, ar]) => `<option value="${k}">${L(ar, en)}</option>`).join('')}</select>
      <button class="btn green sm" data-sv="yes">✔ ${L('خلصت — مين اشتغل', 'Done — who worked')}</button><button class="btn ghost sm" data-sv="no">— No</button><button class="btn red sm" data-sv="hold">⏸ Hold</button><button class="btn ghost sm" data-sv="na" title="${L('القطعة دي مش هتعدي على المرحلة دي — هتروح للي بعدها على طول', 'These pieces skip this stage')}">🚫 ${L('إلغاء المرحلة (لا ينطبق)', 'Cancel stage (N/A)')}</button>
      <label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث بالمارك', 'Search mark')}"><div class="grow"></div>
      <button class="btn green sm" id="fw-ship">🚚 Ready for shipping</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid fab-t"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Main part')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th>${FAB_ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}<th>⏱ ${L('ساعات', 'Hours')}</th><th>${L('الحالة', 'Status')}</th></tr></thead><tbody>
    ${asm.map(i => `<tr data-iid="${i.id}" data-m="${esc(i.mark.toLowerCase())}" class="${i.ready_ship ? 'done-row' : ''}"><td>${can2 && !i.ready_ship ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}${phases.length > 1 ? ` <span class="pill gray">P${i.phase || 1}</span>` : ''}${i.rev_flag ? ` <span class="pill out" title="${esc(i.rev_flag)}">⚠ ${esc(i.rev_flag)}</span>` : ''}</td>
      <td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td>${FAB_ST.map(([k]) => `<td>${ynh(i[k])}${typeof qcCell === 'function' ? qcCell(i, k) : ''}${whoCell(wm[i.id]?.[k])}</td>`).join('')}
      <td class="num">${fmt(itemHours(wm, i.id), 1)}</td><td>${i.ready_ship ? `<span class="pill in">✔ ${L('خلصت', 'Finished')} — ${i.location === 'site' ? L('في الموقع', 'on site') : i.location === 'transit' ? L('في الطريق', 'in transit') : 'Ready for shipping'}</span>` : fabDone(i) ? `<span class="pill ret">${L('خلصت كل المراحل', 'All stages done')}</span>` : `<span class="muted" style="font-size:11px">${L('فاضل', 'Left')}: ${esc(fabLeft(i).join('، '))}</span>`}</td></tr>`).join('')}</tbody></table></div>`;
  if (!can2) return;
  wireSel(B);
  $$('[data-sv]', B).forEach(b => b.onclick = async () => { const ids = $$('input[data-id]:checked', B).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد قطع', 'Select pieces'), true);
    const k = $('#fw-st', B).value, sel = asm.filter(i => ids.includes(i.id));
    if (b.dataset.sv === 'na') { if (k === 'st_fab') return toast(L('مرحلة التجميع ما ينفعش تتلغي — اختار اللحام أو الساند بلاست أو الدهان', 'Assembly cannot be cancelled — choose welding, sand blasting or painting'), true);
      if (!(await confirmBox(`${L('إلغاء مرحلة', 'Cancel the stage')} "${STAGE_LBL(k)}" ${L('لـ', 'for')} ${sel.length} ${L('قطعة؟ هتعدي على المرحلة اللي بعدها على طول.', 'pieces? They go straight to the next stage.')}`))) return; }
    try { if (!(await setStage({ items: sel, stage: k, val: b.dataset.sv, dept: 'fabrication', pno, title: `${STAGE_LBL(k)} — ${pno} — ${sel.length} ${L('قطعة', 'pcs')}` }))) return;
      if (ord.status === 'issued') await S.sb.from('project_orders').update({ status: 'started', started_at: new Date().toISOString() }).eq('id', ord.id); again(); } catch (e) { fail(e); } });
  $('#fw-ship', B).onclick = async () => {
    const ids = $$('input[data-id]:checked', B).map(x => Number(x.dataset.id)); const sel = asm.filter(i => ids.includes(i.id));
    const okIds = sel.filter(fabDone).map(i => i.id), bad = sel.filter(i => !fabDone(i));
    if (!ids.length) return toast(L('حدد القطع الجاهزة', 'Select the finished pieces'), true);
    // Ready for shipping only when every stage is done or cancelled (N/A)
    const badTxt = bad.slice(0, 6).map(i => `${i.mark}-${i.piece_no || 1}: ${fabLeft(i).join('، ')}`).join(' | ') + (bad.length > 6 ? ' …' : '');
    if (!okIds.length) return toast(`${L('ولا قطعة خلصت كل مراحلها — لازم كل مرحلة تخلص أو تتلغي', 'No piece has finished all its stages — every stage must be done or cancelled')}: ${badTxt}`, true);
    if (bad.length && !(await confirmBox(`${bad.length} ${L('قطعة لسه فاضل لها مراحل ومش هتتعلّم جاهزة', 'pieces still have open stages and will not be marked ready')}: ${badTxt}\n\n${L('أعلّم الباقي', 'Mark the other')} ${okIds.length} ${L('جاهزين للشحن؟', 'ready for shipping?')}`))) return;
    const { error } = await S.sb.from('fab_items').update({ ready_ship: true, ready_at: new Date().toISOString(), location: 'store', updated_at: new Date().toISOString() }).in('id', okIds); if (error) return fail(error);
    await logEvent({ pcode: pno }, 'order:fabrication:ready', okIds.length + ' pcs → store');
    let closed = 0;
    for (const o of ords.filter(x => ['issued', 'started'].includes(x.status))) { const ph = o.phase || null;
      const left = items0.filter(i => i.kind === 'assembly' && !i.ready_ship && !okIds.includes(i.id) && (!ph || (i.phase || 1) === ph)).length;
      if (!left) { await S.sb.from('project_orders').update({ status: 'done', done_at: new Date().toISOString(), progress: 100 }).eq('id', o.id); closed++; } }
    toast(closed ? L('أمر التصنيع خلص بالكامل ✔ — اتبلغ مدير المشروع', 'Fabrication order complete ✔') : `${okIds.length} ${L('قطعة جاهزة للشحن ✔', 'pieces ready for shipping ✔')}`);
    refreshInbox(); again();
  };
};
// detailing / design files of a project, by phase and revision (note 9)
async function projectFiles(el, pno, stages = ['detailing', 'design']) {
  const jobs = await fetchAll(() => S.sb.from('eng_jobs').select('id,stage,phase,rev,status,client_code').eq('project_no', pno).in('stage', stages)).catch(() => []);
  const fs = jobs.length ? await fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', pno).in('job_id', jobs.map(j => j.id)).order('id')).catch(() => []) : [];
  if (!fs.length) { el.innerHTML = `<div class="empty">${L('لسه مفيش ملفات مرفوعة', 'No files yet')}</div>`; return; }
  const groups = []; for (const st of stages) { const js = jobs.filter(j => j.stage === st).sort((a, b) => (a.phase || 1) - (b.phase || 1) || b.rev - a.rev);
    for (const j of js) { const f = fs.filter(x => x.job_id === j.id); if (!f.length) continue; const latest = !js.some(o => (o.phase || 1) === (j.phase || 1) && o.rev > j.rev && fs.some(x => x.job_id === o.id)); groups.push({ j, f, latest }); } }
  el.innerHTML = groups.map((g, gi) => `<div class="card" style="margin-bottom:8px"><b>${esc(L(STAGES[g.j.stage].ar, STAGES[g.j.stage].en))} — Phase ${g.j.phase || 1} — Rev${revS(g.j.rev)}</b> ${g.latest ? `<span class="pill in">${L('الحالية', 'Current')}</span>` : `<span class="pill gray">${L('قديمة', 'Superseded')}</span>`}
    ${g.j.client_code ? `<span class="pill ${g.j.client_code === 'C' ? 'out' : 'in'}">Code ${g.j.client_code}</span>` : ''}${filesHtml(g.f, 'pg' + gi)}</div>`).join('');
  groups.forEach((g, gi) => wireFiles(el, g.f, 'pg' + gi));
}
// design engineers see the detailing files of the same project
{ const _oj = openJob; openJob = async function (j, stage) { await _oj(j, stage);
    return;   // round 10: "Detailing files of the project" removed from the design job
    const box = $$('.modal-bg').pop()?.querySelector('.modal-b'); if (!box) return;
    box.insertAdjacentHTML('beforeend', `<h3 class="sec">📁 ${L('ملفات الديتيلنج للمشروع', 'Detailing files of the project')}</h3><div id="oj-detf"></div>`); projectFiles($('#oj-detf', box), j.project_no, ['detailing']); }; }

// ---------- erection: assemblies + sheeting items (sandwich panel / corrugated / metal deck) ----------
pageInstWork = async function () {
  const dns = (await fetchAll(() => S.sb.from('delivery_notes').select('*').eq('status', 'issued').order('id'))).filter(Boolean);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('التركيب', 'Installation')}</h1><div class="grow"></div><button class="btn ghost" id="iw-pr">🛒 ${L('طلب شراء للموقع', 'Purchase request for site')}</button></div>
    ${dns.length ? `<div class="card"><h3 class="sec" style="margin-top:0">📥 ${L('شحنات وصلتك — سجّل الاستلام', 'Shipments to receive')} (${dns.length})</h3>${dns.map((d, i) => `<div class="dn-in"><b class="ltr">${esc(d.dn_no)}</b> — ${esc(d.project_no)} ${esc(pname(d.project_no))} — ${esc(d.driver_name || '')} ${esc(d.truck_no || '')} <button class="btn green sm" data-rc="${i}">${L('استلام', 'Receive')}</button></div>`).join('')}</div>` : ''}
    <div id="iw"></div>`;
  $$('[data-rc]').forEach(b => b.onclick = () => receiveDN(dns[Number(b.dataset.rc)]));
  $('#iw-pr').onclick = () => prChooser('installation', S._pick || null, { site: true });
  await pickProject($('#iw'), async () => { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no').in('kind', ['assembly', 'sheet']).eq('location', 'site'));
    return [...new Set(its.map(i => i.project_no))].map(c => ({ code: c, name: pname(c) })); }, instProject, S._pick);
};
instProject = async function (pno, el, tab = 'assembly') {
  const [items, work] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).in('kind', ['assembly', 'sheet']).order('mark').order('piece_no')),
    fetchAll(() => S.sb.from('stage_work').select('*').eq('project_no', pno).eq('dept', 'installation')).catch(() => [])]);
  const wm = workMap(work), t = instProgress(items), can2 = ['installation', 'admin', 'dept_head'].includes(ME().role);
  const subs = [...new Set(items.filter(i => i.kind === 'sheet').map(i => i.sheet_sub || 'sheeting'))];
  const TABS = [['assembly', L('الأسمبلي', 'Assemblies')], ...subs.map(s => [s, SHEET_SUB[s]?.[0] || 'Sheeting'])];
  if (!TABS.some(x => x[0] === tab)) tab = 'assembly';
  const list = tab === 'assembly' ? items.filter(i => i.kind === 'assembly' && i.location === 'site') : items.filter(i => i.kind === 'sheet' && (i.sheet_sub || 'sheeting') === tab && i.location === 'site');
  const sheet = tab !== 'assembly', stLbl = (k, en, ar) => sheet && k === 'st_torque' ? L('تثبيت', 'Fixing') : L(ar, en);
  const hTot = work.reduce((a, w) => a + nz(w.hours), 0);
  el.innerHTML = `<div class="card"><b>${L('إجمالي التركيب', 'Total')}: ${pbar(t.total, 160)}</b> ${INST_ST.map(([k, en, ar]) => `<span style="margin-inline-start:14px">${L(ar, en)} ${pbar(t.st[k], 70)}</span>`).join('')}
      <span class="muted" style="margin-inline-start:14px">${t.onSite}/${t.asm} ${L('في الموقع', 'on site')} — ⏱ <b class="num">${fmt(hTot, 1)}</b> ${L('ساعة عمل', 'man-hours')}</span>${t.missing ? ` <span class="pill out">${t.missing} ${L('ناقصة', 'missing')}</span>` : ''}</div>
    <div class="tabs">${TABS.map(([k, n]) => `<a data-it="${k}" class="${k === tab ? 'active' : ''}">${esc(n)} (${(k === 'assembly' ? items.filter(i => i.kind === 'assembly' && i.location === 'site') : items.filter(i => i.kind === 'sheet' && (i.sheet_sub || 'sheeting') === k)).length})</a>`).join('')}</div>
    ${can2 ? `<div class="bulk"><select id="iw-st">${INST_ST.map(([k, en, ar]) => `<option value="${k}">${stLbl(k, en, ar)}</option>`).join('')}</select><button class="btn green sm" data-sv="yes">✔ ${L('خلصت — مين اشتغل', 'Done — who worked')}</button><button class="btn ghost sm" data-sv="no">— ${L('لأ', 'No')}</button>
      <label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث', 'Search')}"></div>` : ''}
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>${sheet ? L('البند', 'Item') : 'Mark'}</th><th>${sheet ? L('المواصفة', 'Specification') : L('القطاع', 'Profile')}</th>${sheet ? `<th>${L('الكمية', 'Qty')}</th>` : ''}<th>${L('الوزن kg', 'Weight kg')}</th>
      ${INST_ST.map(([k, en, ar]) => `<th>${stLbl(k, en, ar)}</th>`).join('')}<th>⏱ ${L('ساعات', 'Hours')}</th></tr></thead><tbody>
    ${list.map(i => `<tr data-iid="${i.id}" data-m="${esc(String(i.mark || '').toLowerCase())}"><td>${can2 ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>${sheet ? '' : '-' + (i.piece_no || 1)}</td><td class="ltr">${esc(sheet ? i.description || i.profile || '' : i.profile || '')}</td>
      ${sheet ? `<td class="num">${fmt(i.qty)} ${esc(i.unit || '')}</td>` : ''}<td class="num">${fmt(itemW(i), 1)}</td>${INST_ST.map(([k]) => `<td>${ynh(i[k])}${whoCell(wm[i.id]?.[k])}</td>`).join('')}<td class="num">${fmt(itemHours(wm, i.id), 1)}</td></tr>`).join('')}</tbody></table></div>
    ${!list.length ? `<div class="empty">${sheet ? L('الشيتنج بيظهر هنا أول ما المخزن يستلمه في الموقع', 'Sheeting shows here once the store receives it at site') : L('لسه مفيش قطع في الموقع', 'Nothing on site yet')}</div>` : ''}`;
  $$('[data-it]', el).forEach(a => a.onclick = () => instProject(pno, el, a.dataset.it));
  if (!can2) return; wireSel(el);
  $$('[data-sv]', el).forEach(b => b.onclick = async () => { const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد بنود', 'Select items'), true);
    const k = $('#iw-st', el).value, sel = list.filter(i => ids.includes(i.id));
    if (b.dataset.sv === 'yes' && k !== 'st_lift') { const prevK = INST_ST[INST_ST.findIndex(x => x[0] === k) - 1][0]; const bad = sel.filter(i => i[prevK] !== 'yes');
      if (bad.length && !(await confirmBox(`${bad.length} ${L('بند لسه ما عداش على المرحلة اللي قبلها — تكمل؟', 'items have not passed the previous step — continue?')}`))) return; }
    try { if (!(await setStage({ items: sel, stage: k, val: b.dataset.sv, dept: 'installation', pno, roles: sheet && k === 'st_torque' ? STAGE_ROLES.fix : null, title: `${sheet && k === 'st_torque' ? L('تثبيت', 'Fixing') : STAGE_LBL(k)} — ${pno}` }))) return;
      const all = await fetchAll(() => S.sb.from('fab_items').select('st_handover').eq('project_no', pno).in('kind', ['assembly', 'sheet']));
      if (all.length && all.every(i => i.st_handover === 'yes')) { await S.sb.from('project_orders').update({ status: 'done', done_at: new Date().toISOString(), progress: 100 }).eq('project_no', pno).eq('stage', 'installation').in('status', ['issued', 'started']);
        await logEvent({ pcode: pno }, 'order:installation:done', ''); toast(L('التركيب خلص — اتسلم المشروع بالكامل ✔', 'Erection complete ✔')); }
      instProject(pno, el, tab); } catch (e) { fail(e); } });
};

// ======================================================================
//  5. Procurement → store → accounts (notes 6, 11, 12, 13, 14)
// ======================================================================
// procurement menu: dashboard, purchase requests, purchase orders, suppliers
delete PAGES.proc_orders; delete PAGES.po_docs; delete PAGES.pr;
const PO_OPEN = p => ['approved', 'sent', 'partial'].includes(p.delivery_status) || (['approved', 'sent'].includes(p.status) && p.delivery_status !== 'received');
pageProcDash = async function () {
  const [pos, prs] = await Promise.all([fetchAll(() => S.sb.from('v_pos').select('*').order('id', { ascending: false })), fetchAll(() => S.sb.from('purchase_requests').select('*').neq('status', 'cancelled').order('id', { ascending: false }))]);
  const open = prs.filter(r => ['submitted', 'partial'].includes(r.status)), ids = open.map(r => r.id);
  const ls = ids.length ? await fetchAll(() => S.sb.from('pr_lines').select('pr_id,ordered,store_qty,unit_wt').in('pr_id', ids)) : [];
  const wOf = id => ls.filter(l => l.pr_id === id).reduce((a, l) => a + Math.max(0, nz(l.ordered) - nz(l.store_qty)) * nz(l.unit_wt), 0);
  const age = r => Math.floor((Date.now() - new Date(r.released_at || r.created_at).getTime()) / 86400000);
  const stalled = open.filter(r => age(r) >= 3), remT = open.reduce((a, r) => a + wOf(r.id), 0) / 1000;
  const toApprove = pos.filter(p => p.status === 'draft'), transit = pos.filter(PO_OPEN), noInv = pos.filter(p => p.received_at && (!p.invoice_status || p.invoice_status === 'none' || p.invoice_status === 'rejected'));
  const mon = today().slice(0, 7), spend = pos.filter(p => !['draft', 'cancelled'].includes(p.status) && String(p.po_date).startsWith(mon)).reduce((a, p) => a + nz(p.total), 0);
  $('#page').innerHTML = `<div class="page-head"><h1>${L('لوحة المشتريات', 'Procurement dashboard')}</h1><div class="grow"></div>${can.proc() ? `<button class="btn green" id="pd-new">+ ${L('أمر شراء جديد', 'New purchase order')}</button>` : ''}</div>
    <div class="kpis"><div class="kpi"><div class="v">${open.length}</div><div class="l">${L('طلبات شراء جاية', 'Incoming purchase requests')}</div></div>
      <div class="kpi"><div class="v ${stalled.length ? 'neg' : ''}">${stalled.length}</div><div class="l">${L('طلبات متوقفة (3 أيام+)', 'Stalled requests (3+ days)')}</div></div>
      <div class="kpi"><div class="v num">${fmt(remT, 2)} t</div><div class="l">${L('أطنان لسه متشترتش', 'Tons still to buy')}</div></div>
      <div class="kpi"><div class="v">${toApprove.length}</div><div class="l">${L('أوامر شراء للاعتماد', 'POs to approve')}</div></div>
      <div class="kpi"><div class="v">${transit.length}</div><div class="l">${L('في الطريق للمخزن / الموقع', 'On the way')}</div></div>
      <div class="kpi"><div class="v ${noInv.length ? 'neg' : ''}">${noInv.length}</div><div class="l">${L('وصلت ومستنية فاتورة المورد', 'Received — supplier invoice needed')}</div></div>
      <div class="kpi"><div class="v num">${money(spend)}</div><div class="l">${L('مشتريات الشهر SAR', 'Spend this month SAR')}</div></div></div>
    <h3 class="sec">🛒 ${L('طلبات الشراء الجاية', 'Incoming purchase requests')}</h3><div id="pd-pr"></div>
    ${noInv.length ? `<h3 class="sec">🧾 ${L('وصلت — ارفع فاتورة المورد', 'Received — attach the supplier invoice')}</h3><div id="pd-inv"></div>` : ''}
    <h3 class="sec">${L('للاعتماد وفي الطريق', 'To approve and on the way')}</h3><div id="pd-open"></div>`;
  grid($('#pd-pr'), { rows: open, footer: false, onRow: r => openPR(r.id), cols: [{ key: 'pr_no', label: 'PR', f: r => `<b class="ltr">${esc(r.pr_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<span class="ltr">${esc(r.project_no)}</span> ${esc(pname(r.project_no))}` },
    { key: 'category', label: L('النوع', 'Type'), f: r => esc(prCatName(r.category, r.sub)) + (r.deliver_to === 'site' ? ` <span class="pill ret">${L('للموقع', 'site')}</span>` : '') }, { key: 'requested_by_name', label: L('طلبه', 'By') }, { key: 'dept', label: L('القسم', 'Dept'), f: r => esc(DEPTS[r.dept] || r.dept || '') },
    { key: 'w', label: L('الوزن t', 'Weight t'), num: true, v: r => Math.round(wOf(r.id)) / 1000 }, { key: 'age', label: L('من كام يوم', 'Days'), num: true, v: r => age(r), f: r => `<b class="num ${age(r) >= 3 ? 'neg' : ''}">${age(r)}</b>` }] });
  if (noInv.length) grid($('#pd-inv'), { cols: poCols(), rows: noInv, onRow: p => openPo(p.id), footer: false });
  grid($('#pd-open'), { cols: poCols(), rows: toApprove.concat(transit), onRow: p => openPo(p.id), footer: false });
  if (can.proc()) $('#pd-new').onclick = () => editPo(null);
};
{ const order = ['pdash', 'pr_requests', 'pos', 'suppliers']; const ent = Object.entries(PAGES); for (const k of Object.keys(PAGES)) delete PAGES[k];
  const firstProc = ent.findIndex(([, v]) => v.g === 'proc');
  ent.forEach(([k, v], i) => { if (i === firstProc) order.forEach(o => { const e = ent.find(x => x[0] === o); if (e) PAGES[o] = e[1]; }); if (!order.includes(k)) PAGES[k] = v; }); }
if (PAGES.pr_requests) PAGES.pr_requests.t = 'طلبات الشراء';

// PO screen: delivery note + supplier invoice (procurement), invoice status, receipt on site
const INV_ST = { none: [L('مفيش فاتورة', 'No invoice'), 'gray'], pending: [L('الفاتورة عند الحسابات للمراجعة', 'Invoice with accounts for review'), 'ret'], approved: [L('الفاتورة معتمدة', 'Invoice approved'), 'in'], rejected: [L('الفاتورة مرفوضة', 'Invoice rejected'), 'out'] };
{ const _op = openPo; openPo = async function (id) { await _op(id);
    const { data: p } = await S.sb.from('v_pos').select('*').eq('id', id).single(); if (!p) return;
    const head = $('#page .page-head'); if (!head) return;
    const proc = ['procurement', 'admin'].includes(ME().role), site = p.deliver_to === 'site';
    if (!$('#pw-rec') && site && ['installation'].includes(ME().role) && ['approved', 'sent'].includes(p.status) && p.delivery_status !== 'received') {
      head.insertAdjacentHTML('beforeend', `<button class="btn green" id="pw-rec2">${L('استلام في الموقع', 'Receive at site')}</button>`);
      const lines = await fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', id).order('sort')); $('#pw-rec2').onclick = () => receivePo(p, lines); }
    if ($('#pw-rec')) $('#pw-rec').textContent = site ? L('استلام في الموقع', 'Receive at site') : L('استلام في المخزن', 'Receive in store');
    if (proc && (p.received_at || nz(p.received_qty) > 0) && p.invoice_status !== 'approved') { head.insertAdjacentHTML('beforeend', `<button class="btn green" id="pw-inv">🧾 ${L('فاتورة المورد', 'Supplier invoice')}</button>`); $('#pw-inv').onclick = () => poInvoice(p); }
    const is = INV_ST[p.invoice_status || 'none'];
    $('#page .kpis')?.insertAdjacentHTML('afterend', `<div class="po-docs">${site ? `<span class="pill ret">🏗 ${L('التسليم على الموقع', 'Delivered to site')}${p.rent ? ' — ' + L('إيجار', 'rent') + ' ' + (p.rent_days || '') + ' ' + L('يوم', 'days') : ''}</span>` : ''}
      ${p.received_at ? `<span class="pill in">✔ ${L('وصلت', 'Received')} ${esc(String(p.received_at).slice(0, 10))} — ${esc(p.received_by_name || '')}</span>` : `<span class="pill gray">${L('لسه موصلتش', 'Not received yet')}</span>`}
      ${p.dn_path ? `<span class="link" id="pw-dn">🚚 ${L('إشعار تسليم المورد', 'Supplier delivery note')}</span>` : ''}
      ${p.invoice_path ? `<span class="link" id="pw-iv">🧾 ${L('الفاتورة', 'Invoice')} ${esc(p.invoice_no || '')} — ${money(p.invoice_amount)}</span>` : ''}
      <span class="pill ${is[1]}">${esc(is[0])}</span>${p.invoice_status === 'rejected' && p.invoice_note ? ` <span class="muted">— ${esc(p.invoice_note)}</span>` : ''}</div>`);
    if ($('#pw-dn')) $('#pw-dn').onclick = () => downloadPath(p.dn_path); if ($('#pw-iv')) $('#pw-iv').onclick = () => downloadPath(p.invoice_path); }; }
function poInvoice(p) {
  const m = modal({ title: `🧾 ${L('فاتورة المورد', 'Supplier invoice')} — ${p.po_no} — ${p.supplier_name || ''}`, body: `<div class="form-grid">
      <div class="field"><label>${L('رقم الفاتورة', 'Invoice no.')} *</label><input id="iv-n" value="${esc(p.invoice_no || '')}"></div><div class="field"><label>${L('تاريخ الفاتورة', 'Invoice date')} *</label><input type="date" id="iv-d" value="${esc(p.invoice_date || today())}"></div>
      <div class="field"><label>${L('الإجمالي شامل الضريبة', 'Total incl. VAT')} *</label><input type="number" step="0.01" id="iv-a" value="${esc(p.invoice_amount || '')}"><div class="muted" style="font-size:12px">${L('أمر الشراء', 'PO')}: ${money(p.total)}</div></div>
      <div class="field"><label>${L('ملف الفاتورة', 'Invoice file')} ${p.invoice_path ? '✔' : '*'}</label><input type="file" id="iv-f"></div></div>
      <p class="muted">${L('بعد الحفظ الفاتورة بتروح للحسابات (محاسب الموردين) يراجعها مع أمر الشراء وإشعار التسليم ويعتمدها.', 'After saving, the invoice goes to accounts to be checked against the PO and the delivery note and approved.')}</p>`,
    foot: `<button class="btn green" id="iv-ok">${L('إرسال للحسابات', 'Send to accounts')}</button>` });
  $('#iv-ok', m.el).onclick = async () => {
    const no = $('#iv-n', m.el).value.trim(), d = $('#iv-d', m.el).value, a = Number($('#iv-a', m.el).value), f = $('#iv-f', m.el).files[0];
    if (!no || !d || !(a > 0)) return toast(L('كمّل بيانات الفاتورة', 'Complete the invoice details'), true); if (!f && !p.invoice_path) return toast(L('ارفع ملف الفاتورة', 'Attach the invoice file'), true);
    try { const patch = { invoice_no: no, invoice_date: d, invoice_amount: a, invoice_status: 'pending', invoice_note: null, invoice_by_name: ME().full_name || null };
      if (f) patch.invoice_path = (await attachFiles(p.project_no || 'PO', 'procurement', [f], { kind: 'invoice' }))[0];
      const { error } = await S.sb.from('purchase_orders').update(patch).eq('id', p.id); if (error) throw error;
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد', 'supplier invoice')} ${no} → ${L('الحسابات', 'accounts')}`);
      m.close(); toast(L('اتبعتت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); openPo(p.id); } catch (e) { fail(e); } };
}
// receiving: the store keeper (or the site for site deliveries) confirms + attaches the supplier delivery note
receivePo = async function (p, lines) {
  const open = lines.filter(l => nz(l.qty) - nz(l.received) > 0), site = p.deliver_to === 'site';
  const { data: pr } = p.pr_id ? await S.sb.from('purchase_requests').select('*').eq('id', p.pr_id).maybeSingle() : { data: null };
  const m = modal({ wide: true, title: `${site ? L('استلام في الموقع', 'Receive at site') : L('استلام في المخزن', 'Receive in store')} — ${p.po_no}`,
    body: `<div class="form-grid"><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="r-date" value="${today()}"></div>
      <div class="field"><label>${L('رقم إشعار تسليم المورد', 'Supplier DN no.')} *</label><input id="r-dn"></div><div class="field"><label>${L('صورة / ملف إشعار التسليم', 'Delivery note photo / file')} *</label><input type="file" id="r-dnf"></div>
      <div class="field"><label>${L('المخزن', 'Store')}</label><input id="r-store" value="${esc(site ? (p.project_no || '') + ' SITE' : 'RAFCO ALJUBAIL')}"></div></div>
      <table class="lines"><thead><tr><th>${L('الكود', 'Code')}</th><th>${L('الوصف', 'Description')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('المستلم سابقاً', 'Received before')}</th><th style="width:110px">${L('كمية الاستلام', 'Receive now')}</th></tr></thead><tbody>
      ${open.map((l, i) => `<tr><td class="ltr">${esc(l.code || '')}</td><td class="ltr">${esc(l.descr || '')}</td><td class="num">${fmt(l.qty)} ${esc(l.unit)}</td><td class="num">${fmt(l.received)}</td><td><input data-i="${i}" class="ltr" value="${nz(l.qty) - nz(l.received)}"></td></tr>`).join('')}</tbody></table>
      <p class="muted">${site ? L('الاستلام بيتسجل على مخزن الموقع، والشيتنج بيتحول أوتوماتيك لبنود في التركيب، والعِدد والمعدات بتتسجل عهدة.', 'Received into the site store; sheeting becomes erection items; tools and equipment become custody.') : L('الاستلام بيعمل سند إضافة في حركة المخزن لكل صنف، مربوط بأمر الشراء والمشروع.', 'Receipt posts store movements linked to the PO and project.')}
        ${L('إشعار التسليم بيظهر عند المشتريات والحسابات.', 'The delivery note shows to procurement and accounts.')}</p>`,
    foot: `<button class="btn green" id="r-ok">${L('تأكيد الاستلام', 'Confirm receipt')}</button>` });
  $('#r-ok', m.el).onclick = async () => {
    const sup = (S.suppliers || []).find(s => s.id === p.supplier_id), dn = $('#r-dn', m.el).value.trim(), f = $('#r-dnf', m.el).files[0];
    const rows = open.map((l, i) => ({ l, q: Number($(`[data-i="${i}"]`, m.el).value) })).filter(x => x.q > 0);
    if (!dn) return toast(L('اكتب رقم إشعار التسليم', 'Enter the delivery note no.'), true); if (!f && !p.dn_path) return toast(L('ارفع صورة إشعار التسليم', 'Attach the delivery note'), true);
    if (rows.some(x => isNaN(x.q))) return toast(L('رقم غير صحيح', 'Invalid number'), true);
    if (!rows.length) return toast(L('اكتب كمية الاستلام', 'Enter the quantities'), true);
    if (rows.some(x => x.q > nz(x.l.qty) - nz(x.l.received) + 1e-9) && !(await confirmBox(L('في كمية أكبر من المتبقي في أمر الشراء. تكمل؟', 'Some quantity is more than what is left on the PO. Continue?')))) return;
    $('#r-ok', m.el).disabled = true;
    try {
      const perPiece = l => l.unit === 'pcs' ? nz(l.unit_price) : l.unit === 'kg' ? nz(l.unit_price) * nz(l.unit_wt) : l.unit === 't' ? nz(l.unit_price) * nz(l.unit_wt) / 1000 : nz(l.unit_price);
      const store = $('#r-store', m.el).value.trim() || null, d = $('#r-date', m.el).value || today();
      const ins = rows.map(({ l, q }) => ({ mv_date: d, voucher: 'اضافه', project_no: p.project_no, pr_no: p.pr_no, supplier: sup?.name || p.supplier_name || null, store, dn, po_inv: p.po_no, po_line_id: l.id,
        type: l.type, grade: l.grade, thk: l.thk, size: l.size, length: l.length, code: l.code, descr: l.descr, unit_wt: l.unit_wt, price: perPiece(l), qty_in: q, qty_out: 0, qty_ret: 0 }));
      const { error } = await S.sb.from('movements').insert(ins); if (error) throw error;
      // partial receipt: the PO is "received" only when every line is complete (round 10) — each batch is kept in po_receipts
      const full = lines.every(l => { const r = rows.find(x => x.l.id === l.id); return nz(l.received) + (r ? r.q : 0) >= nz(l.qty) - 1e-9; });
      const patch = full ? { received_at: new Date().toISOString(), received_by_name: ME().full_name || null } : {};
      let dnPath = null; if (f) dnPath = patch.dn_path = (await attachFiles(p.project_no || 'PO', 'procurement', [f], { kind: 'dn' }))[0];
      if (Object.keys(patch).length) await S.sb.from('purchase_orders').update(patch).eq('id', p.id);
      await S.sb.from('po_receipts').insert({ po_id: p.id, rcv_date: d, dn_no: dn, dn_path: dnPath, by_name: ME().full_name || null, site, full,
        lines: rows.map(({ l, q }) => ({ id: l.id, code: l.code, descr: l.descr, qty: q, unit: l.unit })) }).then(() => {}, () => {});
      const cat = p.category || pr?.category;
      if (cat === 'sheeting') {          // sheeting → erection items on site (note 6)
        const sub = pr?.sub || 'sheeting';
        const its = rows.map(({ l, q }, i) => ({ project_no: p.project_no, kind: 'sheet', sheet_sub: sub, mark: l.code || `${(SHEET_SUB[sub]?.[0] || 'SHEET').split(' ').map(w => w[0]).join('')}-${(l.sort ?? i) + 1}`, description: l.descr, profile: l.code || null,
          qty: q, unit: l.unit || 'PCS', weight_kg: l.unit_wt || null, approved: true, location: 'site', received: 'yes', po_line_id: l.id, phase: 1, rev: 0 }));
        const { error: e2 } = await S.sb.from('fab_items').insert(its); if (e2) throw e2;
        await logEvent({ pcode: p.project_no }, 'order:installation:received', `${p.po_no}: ${its.length} ${SHEET_SUB[sub]?.[0] || 'sheeting'} ${L('في الموقع', 'on site')}`);
      }
      if (['tools', 'equipment'].includes(cat)) {   // tools & equipment → custody, the store keeper hands them to a person
        const cs = rows.map(({ l, q }) => ({ active: true, condition: 'good', since: today(), name: l.descr || l.code || 'Item', category: cat === 'tools' ? 'tool' : 'equipment', code: l.code || null, qty: q, unit: l.unit || 'pcs', holder_type: 'stock',
          project_no: p.project_no, location: site ? (p.project_no + ' SITE') : 'RAFCO store', po_id: p.id, value: nz(l.unit_price) || null, notes: p.rent ? L('إيجار', 'Rented') + ' ' + (p.rent_days || '') + ' ' + L('يوم', 'days') + ' — ' + (p.supplier_name || '') : null }));
        const { data: cr, error: e3 } = await S.sb.from('custody_items').insert(cs).select(); if (e3) throw e3;
        await S.sb.from('custody_moves').insert((cr || []).map(c => ({ custody_id: c.id, action: 'in', to_name: c.location, project_no: c.project_no, qty: c.qty, notes: p.po_no, by_name: ME().full_name || null }))); }
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${full ? L('اتستلم بالكامل', 'fully received') : L('استلام جزئي', 'partial receipt')} — DN ${dn}`);
      m.close(); toast(full ? L('تم الاستلام بالكامل ✔', 'Fully received ✔') : L('استلام جزئي ✔ — أمر الشراء فاضل في الطريق لحد ما يكمل', 'Partial receipt ✔ — the PO stays on the way until complete')); refreshInbox(); openPo(p.id);
    } catch (e) { fail(e); $('#r-ok', m.el).disabled = false; }
  };
};

// ---------- store: purchase orders on the way + transfers from RAFCO stock ----------
async function pageStoreIncoming() {
  const [pos, rs] = await Promise.all([fetchAll(() => S.sb.from('v_pos').select('*').in('status', ['approved', 'sent']).order('id', { ascending: false })), fetchAll(() => S.sb.from('stock_reservations').select('*').eq('status', 'pending').order('id')).catch(() => [])]);
  const transit = pos.filter(p => p.delivery_status !== 'received');
  const canR = ['storekeeper', 'admin', 'installation'].includes(ME().role);
  $('#page').innerHTML = `<div class="page-head"><h1>📦 ${L('أوامر شراء في الطريق', 'Purchase orders on the way')}</h1></div>
    <p class="muted">${L('أول ما المشتريات تصدر أمر شراء بيظهر هنا. لما الماتيريال توصل دوس عليه وسجّل الاستلام وارفع إشعار تسليم المورد.', 'Every issued PO shows here. When the material arrives, open it, record the receipt and attach the supplier delivery note.')}</p><div id="si-g"></div>
    ${rs.length ? `<h3 class="sec">🏬 ${L('تحويلات من ستوك رافكو للمشاريع', 'Transfers from RAFCO stock to projects')} (${rs.length})</h3><div id="si-r"></div>` : ''}`;
  grid($('#si-g'), { rows: transit, footer: true, onRow: p => openPo(p.id), cols: [{ key: 'po_no', label: 'PO', f: p => `<b class="ltr">${esc(p.po_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no || '')}</span> ${esc(p.project_name || pname(p.project_no))}` },
    { key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'category', label: L('النوع', 'Type'), f: p => esc(prCatName(p.category || '', null)) }, { key: 'deliver_to', label: L('التسليم', 'Deliver to'), f: p => p.deliver_to === 'site' ? `<span class="pill ret">🏗 ${L('الموقع', 'Site')}</span>` : `<span class="pill gray">${L('المصنع', 'Factory')}</span>` },
    { key: 'eta', label: L('التوريد المتوقع', 'ETA'), f: p => `<span class="num ${(p.eta || p.required_date) && (p.eta || p.required_date) < today() ? 'neg' : ''}">${esc(p.eta || p.required_date || '')}</span>` },
    { key: 'weight_kg', label: L('الوزن t', 'Weight t'), num: true, sum: true, v: p => nz(p.weight_kg) / 1000 }, { key: 'delivery_status', label: L('الحالة', 'Status'), f: p => poPill(p.delivery_status) }] });
  if (rs.length) { grid($('#si-r'), { rows: rs, footer: false, cols: [{ key: 'project_no', label: L('للمشروع', 'To project'), f: r => `<b class="ltr">${esc(r.project_no)}</b> ${esc(pname(r.project_no))}` }, { key: 'descr', label: L('الصنف', 'Item'), f: r => `<span class="ltr">${esc(r.descr || r.code || '')}</span>` },
      { key: 'qty', label: L('الكمية', 'Qty'), num: true }, { key: 'created_by_name', label: L('طلبه', 'By') }, { key: 'x', label: '', f: (r, i) => canR ? `<button class="btn green sm" data-tr="${r.id}">✔ ${L('اتحول', 'Transferred')}</button>` : '' }] });
    $$('[data-tr]').forEach(b => b.onclick = async ev => { ev.stopPropagation(); const r = rs.find(x => x.id === Number(b.dataset.tr));
      if (!(await confirmBox(`${L('تحويل', 'Transfer')} ${fmt(r.qty)} × ${r.descr || r.code} ${L('من ستوك رافكو لمشروع', 'from RAFCO stock to project')} ${r.project_no}?`))) return;
      const base = { mv_date: today(), store: 'RAFCO ALJUBAIL', code: r.code, descr: r.descr, type: r.type, grade: r.grade, thk: r.thk, size: r.size, length: r.length, unit_wt: r.unit_wt, qty_ret: 0 };
      const { error } = await S.sb.from('movements').insert([{ ...base, voucher: 'صرف', project_no: '1001', qty_in: 0, qty_out: r.qty, note: L('تحويل لمشروع', 'Transfer to project') + ' ' + r.project_no },
        { ...base, voucher: 'اضافه', project_no: r.project_no, qty_in: r.qty, qty_out: 0, note: L('تحويل من ستوك رافكو', 'Transfer from RAFCO stock') }]); if (error) return fail(error);
      await S.sb.from('stock_reservations').update({ status: 'done', done_by_name: ME().full_name || null, done_at: new Date().toISOString() }).eq('id', r.id);
      toast(L('اتحول ✔', 'Transferred ✔')); refreshInbox(); pageStoreIncoming(); }); }
}
PAGES.store_incoming = { t: 'أوامر شراء في الطريق', ico: '📦', r: () => pageStoreIncoming(), g: 'store' };

// ---------- accounts: supplier invoices to check against the PO and the delivery note (note 14) ----------
{ const _pa = pageAccounts; pageAccounts = async function (kind) { await _pa(kind); if (kind !== 'vendor') return;
    const pend = await fetchAll(() => S.sb.from('v_pos').select('*').eq('invoice_status', 'pending').order('id')).catch(() => []);
    if (!pend.length) return;
    $('#page .page-head')?.insertAdjacentHTML('afterend', `<div class="card"><h3 class="sec" style="margin-top:0">🧾 ${L('فواتير موردين وصلت — راجعها واعتمدها', 'Supplier invoices received — check and approve')} (${pend.length})</h3><div id="vi-g"></div></div>`);
    grid($('#vi-g'), { rows: pend, footer: true, onRow: p => reviewVendorInvoice(p.id), cols: [{ key: 'supplier_name', label: L('المورد', 'Supplier') }, { key: 'invoice_no', label: L('رقم الفاتورة', 'Invoice no.'), f: p => `<b class="ltr">${esc(p.invoice_no || '')}</b>` },
      { key: 'invoice_date', label: L('التاريخ', 'Date'), f: p => `<span class="num">${esc(p.invoice_date || '')}</span>` }, { key: 'po_no', label: 'PO', f: p => `<span class="ltr">${esc(p.po_no)}</span>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: p => `<span class="ltr">${esc(p.project_no || '')}</span>` },
      { key: 'invoice_amount', label: L('الفاتورة', 'Invoice'), num: true, sum: true }, { key: 'total', label: L('أمر الشراء', 'PO'), num: true, sum: true },
      { key: 'd', label: '', f: p => Math.abs(nz(p.invoice_amount) - nz(p.total)) > 1 ? `<span class="pill out">≠ ${money(nz(p.invoice_amount) - nz(p.total))}</span>` : `<span class="pill in">=</span>` }] }); }; }
async function reviewVendorInvoice(id) {
  await accLoad(); await reloadSuppliers();
  const [{ data: p }, lines] = await Promise.all([S.sb.from('v_pos').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', id).order('sort'))]);
  const sup = (S.suppliers || []).find(s => s.id === p.supplier_id) || {}, vat = nz(p.vat_pct ?? 15);
  const recVal = lines.reduce((a, l) => a + Math.min(nz(l.received), nz(l.qty)) * nz(l.unit_price), 0) * (1 + vat / 100);
  const bad = v => `<b class="num neg">${v}</b>`;
  const m = modal({ wide: true, title: `🧾 ${p.supplier_name || ''} — ${L('فاتورة', 'Invoice')} ${p.invoice_no || ''} — ${p.po_no}`, body: `
    <div class="kpis"><div class="kpi"><div class="v num">${money(p.invoice_amount)}</div><div class="l">${L('الفاتورة شامل الضريبة', 'Invoice incl. VAT')}</div></div>
      <div class="kpi"><div class="v num">${Math.abs(nz(p.invoice_amount) - nz(p.total)) > 1 ? bad(money(p.total)) : money(p.total)}</div><div class="l">${L('أمر الشراء', 'Purchase order')}</div></div>
      <div class="kpi"><div class="v num">${Math.abs(nz(p.invoice_amount) - recVal) > 1 ? bad(money(recVal)) : money(recVal)}</div><div class="l">${L('قيمة اللي اتستلم فعلاً', 'Value actually received')}</div></div>
      <div class="kpi"><div class="v" style="font-size:14px">${esc(sup.vat_no || '—')}</div><div class="l">${L('الرقم الضريبي للمورد', 'Supplier VAT no.')}</div></div></div>
    <p>${L('شروط الدفع', 'Payment terms')}: <b>${esc(p.payment_terms || '—')}</b> — ${L('تاريخ الفاتورة', 'Invoice date')}: <b class="num">${esc(p.invoice_date || '')}</b> — ${L('رفعها', 'By')}: ${esc(p.invoice_by_name || '')}
      ${p.dn_path ? ` — <span class="link" id="vr-dn">🚚 ${L('إشعار التسليم', 'Delivery note')}</span>` : ` — <span class="pill out">${L('مفيش إشعار تسليم', 'No delivery note')}</span>`} ${p.invoice_path ? ` — <span class="link" id="vr-iv">🧾 ${L('ملف الفاتورة', 'Invoice file')}</span>` : ''} — <span class="link" id="vr-po">📄 ${L('أمر الشراء PDF', 'PO PDF')}</span></p>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('المطلوب', 'Ordered')}</th><th>${L('المستلم', 'Received')}</th><th>${L('سعر الوحدة', 'Unit price')}</th><th>${L('قيمة المستلم', 'Received value')}</th></tr></thead><tbody>
    ${lines.map(l => `<tr><td class="ltr">${esc(l.descr || l.code || '')}</td><td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td><td class="num">${nz(l.received) < nz(l.qty) ? bad(fmt(l.received)) : fmt(l.received)}</td><td class="num">${m2(l.unit_price)}</td><td class="num">${m2(Math.min(nz(l.received), nz(l.qty)) * nz(l.unit_price))}</td></tr>`).join('')}</tbody></table></div>
    <div class="field" style="margin-top:8px"><label>${L('ملاحظات (لو هترفض اكتب السبب)', 'Notes (reason if rejecting)')}</label><textarea id="vr-n" rows="2"></textarea></div>`,
    foot: `<button class="btn red" id="vr-x">✖ ${L('رفض — يرجع للمشتريات', 'Reject — back to procurement')}</button><button class="btn green" id="vr-ok">✔ Approve — ${L('فاتورة مستحقة', 'payable invoice')}</button>` });
  if ($('#vr-dn', m.el)) $('#vr-dn', m.el).onclick = () => downloadPath(p.dn_path); if ($('#vr-iv', m.el)) $('#vr-iv', m.el).onclick = () => downloadPath(p.invoice_path);
  $('#vr-po', m.el).onclick = () => poPdf(p, lines);
  $('#vr-x', m.el).onclick = async () => { const n = $('#vr-n', m.el).value.trim(); if (!n) return toast(L('اكتب سبب الرفض', 'Write the reason'), true);
    await S.sb.from('purchase_orders').update({ invoice_status: 'rejected', invoice_note: n }).eq('id', p.id); await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد مرفوضة', 'supplier invoice rejected')} — ${n}`);
    m.close(); toast(L('اترفضت ورجعت للمشتريات', 'Rejected — back to procurement')); refreshInbox(); go(S.page); };
  $('#vr-ok', m.el).onclick = async () => {
    $('#vr-ok', m.el).disabled = true;
    try {
      let pt = ACC.partners.find(x => x.supplier_id === p.supplier_id) || ACC.partners.find(x => x.name.toLowerCase() === String(p.supplier_name || '').toLowerCase());
      if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: p.supplier_name || 'Supplier', kind: 'vendor', supplier_id: p.supplier_id, vat_no: sup.vat_no || null }).select().single(); if (error) throw error; ACC.partners.push(data); pt = data; }
      const acc = (accBy('501000') || {}).id;
      const D = { move_type: 'in_invoice', partner_id: pt.id, project_no: p.project_no || null, ref: `${p.po_no} / ${p.invoice_no || ''}`, move_date: p.invoice_date || today(),
        lines: lines.map(l => { const q = nz(l.received) > 0 ? Math.min(nz(l.received), nz(l.qty)) : nz(l.qty); return { label: l.descr || l.code || '', account_id: acc, qty: q, price: nz(l.unit_price), tax: vat }; }).filter(l => l.qty) };
      const g = D.lines.reduce((a, l) => a + l.qty * l.price * (1 + l.tax / 100), 0), diff = nz(p.invoice_amount) - g;
      if (Math.abs(diff) > 0.01) D.lines.push({ label: L('فرق الفاتورة عن أمر الشراء', 'Invoice difference vs PO'), account_id: acc, qty: 1, price: Math.round(diff / (1 + vat / 100) * 1e6) / 1e6, tax: vat });
      const r2 = v => Math.round(v * 100) / 100, u = r2(D.lines.reduce((a, l) => a + l.qty * l.price, 0)), t = r2(D.lines.reduce((a, l) => a + l.qty * l.price * l.tax / 100, 0));
      const due = new Date(D.move_date); due.setDate(due.getDate() + nz(p.due_days)); D.due_date = due.toISOString().slice(0, 10);
      const jl = journalLines(D, false);
      const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'in_invoice' });
      const { data: mv, error } = await S.sb.from('acc_moves').insert({ name: nm, move_type: 'in_invoice', journal_id: ACC.jrn.find(j => j.type === 'purchase')?.id || null, move_date: D.move_date, due_date: D.due_date, partner_id: pt.id,
        project_no: D.project_no, ref: D.ref, lines: D.lines, amount_untaxed: u, amount_tax: t, amount_total: r2(u + t), attachment: p.invoice_path || null, po_id: p.id, state: 'posted' }).select().single(); if (error) throw error;
      const { error: e2 } = await S.sb.from('acc_lines').insert(jl.map(l => ({ ...l, move_id: mv.id, line_date: D.move_date }))); if (e2) throw e2;
      await S.sb.from('purchase_orders').update({ invoice_status: 'approved', invoice_move_id: mv.id, invoice_note: $('#vr-n', m.el).value.trim() || null }).eq('id', p.id);
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('فاتورة المورد اتعتمدت', 'supplier invoice approved')} → ${nm} — ${L('مستحقة', 'due')} ${D.due_date}`);
      m.close(); toast(`✔ ${nm} — ${L('المورد ليه رصيد مستحق', 'the supplier now has a payable balance')}`); refreshInbox(); go(S.page);
    } catch (e) { fail(e); $('#vr-ok', m.el).disabled = false; }
  };
}

// ---------- custody (العهد) in the store ----------
const CUS_CAT = { tool: L('عِدد وأدوات', 'Tools'), equipment: L('معدات', 'Equipment'), device: L('أجهزة', 'Devices'), vehicle: L('عربيات', 'Vehicles'), other: L('أخرى', 'Other') };
const CUS_COND = { good: L('سليمة', 'Good'), needs_repair: L('محتاجة صيانة', 'Needs repair'), damaged: L('تالفة', 'Damaged'), lost: L('مفقودة', 'Lost') };
async function pageCustody(view = 'items') {
  const [items, ppl] = await Promise.all([fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).order('id', { ascending: false })), peopleList()]);
  const canE = ['storekeeper', 'admin', 'installation', 'hr'].includes(ME().role);
  const F = S._cf = S._cf || { h: '', q: '' };
  const byP = {}; items.filter(i => i.holder_type === 'person').forEach(i => { const k = i.holder_name || '—'; (byP[k] = byP[k] || []).push(i); });
  $('#page').innerHTML = `<div class="page-head"><h1>🧰 ${L('العُهد', 'Custody')}</h1><div class="grow"></div>${canE ? `<button class="btn green" id="cu-new">+ ${L('عهدة جديدة', 'New item')}</button>` : ''}<button class="btn ghost" id="cu-dec">🖨 ${L('إقرار عهدة لشخص', 'Custody form for a person')}</button></div>
    <div class="kpis"><div class="kpi"><div class="v">${items.length}</div><div class="l">${L('صنف عهدة', 'custody items')}</div></div><div class="kpi"><div class="v">${items.filter(i => i.holder_type === 'person').length}</div><div class="l">${L('مع أشخاص', 'with people')}</div></div>
      <div class="kpi"><div class="v">${items.filter(i => i.holder_type === 'stock').length}</div><div class="l">${L('في ستوك رافكو / المخزن', 'in RAFCO stock')}</div></div><div class="kpi"><div class="v">${Object.keys(byP).length}</div><div class="l">${L('شخص عنده عهدة', 'people holding custody')}</div></div></div>
    <div class="tabs"><a data-cv="items" class="${view === 'items' ? 'active' : ''}">${L('كل العهد', 'All items')}</a><a data-cv="people" class="${view === 'people' ? 'active' : ''}">${L('حسب الشخص', 'By person')}</a></div>
    <div class="filters"><div><label>${L('مع مين', 'Held by')}</label><select id="cu-h"><option value="">${L('الكل', 'All')}</option><option value="stock" ${F.h === 'stock' ? 'selected' : ''}>${L('ستوك رافكو', 'RAFCO stock')}</option><option value="person" ${F.h === 'person' ? 'selected' : ''}>${L('أشخاص', 'People')}</option></select></div>
      <div><label>${L('بحث', 'Search')}</label><input type="search" id="cu-q" value="${esc(F.q)}"></div></div><div id="cu-g"></div>`;
  $$('[data-cv]').forEach(a => a.onclick = () => pageCustody(a.dataset.cv));
  const holder = i => i.holder_type === 'person' ? `👤 <b>${esc(i.holder_name || '')}</b>` : `🏬 ${L('ستوك', 'Stock')}${i.location ? ' — ' + esc(i.location) : ''}`;
  const draw = () => { F.h = $('#cu-h').value; F.q = $('#cu-q').value.trim().toLowerCase();
    const rows = items.filter(i => (!F.h || i.holder_type === F.h) && (!F.q || [i.name, i.code, i.holder_name, i.project_no].join(' ').toLowerCase().includes(F.q)));
    if (view === 'people') { const g = {}; rows.filter(i => i.holder_type === 'person').forEach(i => { const k = i.holder_name || '—'; const x = g[k] = g[k] || { name: k, n: 0, q: 0, v: 0, list: [] }; x.n++; x.q += nz(i.qty); x.v += nz(i.value) * nz(i.qty); x.list.push(i.name); });
      grid($('#cu-g'), { rows: Object.values(g), footer: true, onRow: r => custodyDeclaration(r.name), cols: [{ key: 'name', label: L('الشخص', 'Person') }, { key: 'n', label: L('أصناف', 'Items'), num: true, sum: true }, { key: 'v', label: L('القيمة التقريبية', 'Approx. value'), num: true, sum: true },
        { key: 'list', label: L('العهد', 'Custody'), f: r => esc(r.list.slice(0, 6).join('، ') + (r.list.length > 6 ? ' …' : '')) }] }); return; }
    grid($('#cu-g'), { rows, footer: true, onRow: i => canE && custodyItem(i), cols: [{ key: 'name', label: L('الصنف', 'Item') }, { key: 'category', label: L('النوع', 'Type'), f: i => esc(CUS_CAT[i.category] || i.category) },
      { key: 'code', label: L('الكود / السيريال', 'Code / serial'), f: i => `<span class="ltr">${esc(i.code || '')}</span>` }, { key: 'qty', label: L('الكمية', 'Qty'), num: true }, { key: 'holder_name', label: L('مع', 'Held by'), f: holder, v: i => i.holder_name || 'Stock' },
      { key: 'project_no', label: L('المشروع / الموقع', 'Project / site'), f: i => `<span class="ltr">${esc(i.project_no || '')}</span>` }, { key: 'since', label: L('من', 'Since'), f: i => `<span class="num">${esc(i.since || '')}</span>` },
      { key: 'condition', label: L('الحالة', 'Condition'), f: i => `<span class="pill ${i.condition === 'good' ? 'in' : 'out'}">${esc(CUS_COND[i.condition] || i.condition || '')}</span>` }] }); };
  $('#cu-h').onchange = draw; $('#cu-q').oninput = draw; draw();
  if ($('#cu-new')) $('#cu-new').onclick = () => custodyItem(null);
  $('#cu-dec').onclick = async () => { const n = await prompt2(L('اسم الشخص', 'Person name'), ''); if (n) custodyDeclaration(n); };
}
async function custodyItem(i) {
  const ppl = await peopleList(), mv = i ? await fetchAll(() => S.sb.from('custody_moves').select('*').eq('custody_id', i.id).order('id', { ascending: false })) : [];
  const ACT = { in: L('دخول', 'In'), assign: L('تسليم لشخص', 'Handed to'), transfer: L('نقل لشخص', 'Transferred'), return: L('رجوع للستوك', 'Returned'), damaged: L('تالفة', 'Damaged'), lost: L('مفقودة', 'Lost'), repair: L('صيانة', 'Repair') };
  const m = modal({ wide: true, title: i ? `🧰 ${i.name}` : L('عهدة جديدة', 'New custody item'), body: `<div class="form-grid">
      <div class="field span2"><label>${L('الصنف', 'Item')} *</label><input id="ci-n" value="${esc(i?.name || '')}"></div><div class="field"><label>${L('النوع', 'Type')}</label><select id="ci-c">${Object.entries(CUS_CAT).map(([k, v]) => `<option value="${k}" ${k === (i?.category || 'tool') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>${L('الكود / السيريال', 'Code / serial')}</label><input id="ci-s" value="${esc(i?.code || '')}"></div><div class="field"><label>${L('الكمية', 'Qty')}</label><input type="number" id="ci-q" value="${esc(i?.qty ?? 1)}"></div>
      <div class="field"><label>${L('القيمة للوحدة', 'Unit value')}</label><input type="number" id="ci-v" value="${esc(i?.value ?? '')}"></div><div class="field"><label>${L('الحالة', 'Condition')}</label><select id="ci-k">${Object.entries(CUS_COND).map(([k, v]) => `<option value="${k}" ${k === (i?.condition || 'good') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>${L('المشروع / الموقع', 'Project / site')}</label><input id="ci-p" value="${esc(i?.project_no || '')}"></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="ci-o" value="${esc(i?.notes || '')}"></div></div>
    ${i ? `<h3 class="sec">${L('مع مين دلوقتي', 'Held by now')}: ${i.holder_type === 'person' ? '👤 <b>' + esc(i.holder_name) + '</b>' : '🏬 ' + L('ستوك رافكو', 'RAFCO stock')}</h3>
      <div class="form-grid"><div class="field span2"><label>${L('تسليم / نقل لشخص', 'Hand over / transfer to')}</label><input id="ci-to" list="dl-ppl2" placeholder="${L('اسم الشخص', 'Person name')}"><datalist id="dl-ppl2">${ppl.map(p => `<option value="${esc(p.name)}">${esc(p.position || '')}</option>`).join('')}</datalist></div></div>
      <div class="nest-btns"><button class="btn green sm" id="ci-as">👤 ${L('تسليم', 'Hand over')}</button>${i.holder_type === 'person' ? `<button class="btn ghost sm" id="ci-rt">🏬 ${L('رجوع للستوك', 'Return to stock')}</button>` : ''}<button class="btn ghost sm" id="ci-rp">🔧 ${L('صيانة', 'Repair')}</button><button class="btn red sm" id="ci-dm">${L('تالفة', 'Damaged')}</button><button class="btn red sm" id="ci-ls">${L('مفقودة', 'Lost')}</button></div>
      <h3 class="sec">${L('الحركات', 'History')}</h3>${mv.length ? `<ul class="flist">${mv.map(x => `<li><span class="num">${esc(x.move_date)}</span> — <b>${esc(ACT[x.action] || x.action)}</b> ${x.from_name ? esc(x.from_name) + ' → ' : ''}${esc(x.to_name || '')} ${x.notes ? '— ' + esc(x.notes) : ''} <span class="muted">(${esc(x.by_name || '')})</span></li>`).join('')}</ul>` : `<div class="muted">—</div>`}` : `
      <div class="field"><label>${L('مع مين (فاضي = ستوك رافكو)', 'Held by (empty = RAFCO stock)')}</label><input id="ci-to" list="dl-ppl2"><datalist id="dl-ppl2">${ppl.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist></div>`}`,
    foot: `<button class="btn green" id="ci-ok">${L('حفظ', 'Save')}</button>` });
  const val = () => ({ name: $('#ci-n', m.el).value.trim(), category: $('#ci-c', m.el).value, code: $('#ci-s', m.el).value.trim() || null, qty: nz($('#ci-q', m.el).value) || 1, value: Number($('#ci-v', m.el).value) || null,
    condition: $('#ci-k', m.el).value, project_no: $('#ci-p', m.el).value.trim() || null, notes: $('#ci-o', m.el).value.trim() || null });
  const by = ME().full_name || null, after = () => { m.close(); pageCustody(); };
  $('#ci-ok', m.el).onclick = async () => { const v = val(); if (!v.name) return toast(L('اكتب الصنف', 'Enter the item'), true);
    if (i) { const { error } = await S.sb.from('custody_items').update(v).eq('id', i.id); if (error) return fail(error); return after(); }
    const to = $('#ci-to', m.el).value.trim(), p = ppl.find(x => x.name === to);
    const { data, error } = await S.sb.from('custody_items').insert({ ...v, active: true, since: today(), holder_type: to ? 'person' : 'stock', holder_name: to || null, employee_id: p?.id || null }).select().single(); if (error) return fail(error);
    await S.sb.from('custody_moves').insert({ custody_id: data.id, action: to ? 'assign' : 'in', to_name: to || L('ستوك رافكو', 'RAFCO stock'), employee_id: p?.id || null, qty: v.qty, by_name: by }); after(); };
  if (!i) return;
  const move = async (action, patch, to) => { const { error } = await S.sb.from('custody_items').update(patch).eq('id', i.id); if (error) return fail(error);
    await S.sb.from('custody_moves').insert({ custody_id: i.id, action, from_name: i.holder_type === 'person' ? i.holder_name : L('ستوك رافكو', 'RAFCO stock'), to_name: to || null, employee_id: patch.employee_id || null, project_no: i.project_no, qty: i.qty, by_name: by }); after(); };
  $('#ci-as', m.el).onclick = () => { const to = $('#ci-to', m.el).value.trim(); if (!to) return toast(L('اكتب اسم الشخص', 'Enter the person'), true); const p = ppl.find(x => x.name === to);
    move(i.holder_type === 'person' ? 'transfer' : 'assign', { holder_type: 'person', holder_name: to, employee_id: p?.id || null, since: today() }, to); };
  if ($('#ci-rt', m.el)) $('#ci-rt', m.el).onclick = () => move('return', { holder_type: 'stock', holder_name: null, employee_id: null, since: today() }, L('ستوك رافكو', 'RAFCO stock'));
  $('#ci-rp', m.el).onclick = () => move('repair', { condition: 'needs_repair' }, L('صيانة', 'Repair'));
  $('#ci-dm', m.el).onclick = async () => { if (await confirmBox(L('تسجيلها تالفة؟', 'Mark as damaged?'))) move('damaged', { condition: 'damaged' }); };
  $('#ci-ls', m.el).onclick = async () => { if (await confirmBox(L('تسجيلها مفقودة؟', 'Mark as lost?'))) move('lost', { condition: 'lost' }); };
}
async function custodyDeclaration(name) {
  const items = await fetchAll(() => S.sb.from('custody_items').select('*').eq('active', true).eq('holder_type', 'person').eq('holder_name', name).order('id'));
  if (!items.length) return toast(L('مفيش عهد مع الشخص ده', 'No custody with this person'), true);
  await printPages(`<h2 class="doc-t">إقرار استلام عهدة — Custody Acknowledgement</h2><p>أقر أنا / <b>${esc(name)}</b> بأنني استلمت العهدة الموضحة أدناه بحالة سليمة، وأتعهد بالمحافظة عليها وإعادتها عند الطلب أو عند انتهاء العمل.</p>
    <table class="qt"><thead><tr><th>#</th><th>الصنف</th><th>الكود / السيريال</th><th>الكمية</th><th>المشروع / الموقع</th><th>تاريخ الاستلام</th><th>الحالة</th></tr></thead><tbody>
    ${items.map((i, k) => `<tr><td>${k + 1}</td><td>${esc(i.name)}</td><td class="ltr">${esc(i.code || '')}</td><td>${fmt(i.qty)} ${esc(i.unit || '')}</td><td>${esc(i.project_no || i.location || '')}</td><td>${esc(i.since || '')}</td><td>${esc(CUS_COND[i.condition] || '')}</td></tr>`).join('')}</tbody></table>
    <div class="sign3"><div>المستلم<br>${esc(name)}</div><div>أمين المخزن</div><div>الاعتماد</div></div>`, `Custody_${name}.pdf`, { rtl: true });
}
PAGES.store_custody = { t: 'العُهد', ico: '🧰', r: () => pageCustody(), g: 'store' };

// ======================================================================
//  6. Invoice requests from the PM (note 15) → accounts issues the tax invoice → sales has 30 days to collect,
//     then accounts collects (note 16); performance in HR
// ======================================================================
const MILESTONES = { design: L('بعد اعتماد التصميم', 'Design approval'), supply: L('عند التوريد', 'Supply / delivery'), fabrication: L('التصنيع', 'Fabrication'), erection: L('عند التركيب', 'Erection'), handover: L('التسليم النهائي', 'Final handover'), advance: L('دفعة مقدمة', 'Advance payment'), other: L('أخرى', 'Other') };
const IR_ST = { requested: [L('عند الحسابات', 'With accounts'), 'ret'], issued: [L('الفاتورة اتصدرت', 'Invoice issued'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
{ const base = openProject; openProject = async function (code, tab) {
    await base(code, tab === 'inv' ? 'design' : tab);
    const bar = $('.stage-tabs'); if (!bar || $('[data-st="inv"]', bar)) return;
    bar.insertAdjacentHTML('beforeend', `<a data-st="inv"><div class="t">🧾 ${L('طلب فاتورة / مستخلص', 'Invoice request')}</div></a>`);
    const a = $('[data-st="inv"]', bar), others = $$('a', bar).filter(x => x !== a);
    a.onclick = async () => { $$('a', bar).forEach(x => x.classList.toggle('active', x === a)); invoiceReqTab($('#pj-body'), code); };
    others.forEach(x => x.addEventListener('click', () => a.classList.remove('active')));
    if (tab === 'inv') a.onclick(); }; }
async function invoiceReqTab(el, code) {
  const [{ data: p }, reqs, cols] = await Promise.all([S.sb.from('v_projects').select('*').eq('project_no', code).maybeSingle(), fetchAll(() => S.sb.from('invoice_requests').select('*').eq('project_no', code).order('id')),
    fetchAll(() => S.sb.from('collections').select('*').eq('project_no', code).order('id')).catch(() => [])]);
  const cv = nz(p?.contract_value), live = reqs.filter(r => r.status !== 'rejected'), pctUsed = cv ? live.reduce((a, r) => a + nz(r.amount), 0) / cv * 100 : live.reduce((a, r) => a + nz(r.pct), 0);
  const pm = can.pm();
  el.innerHTML = `<div class="card"><div class="kpis"><div class="kpi"><div class="v num">${money(cv)}</div><div class="l">${L('قيمة العقد (قبل الضريبة)', 'Contract value (before VAT)')}</div></div>
      <div class="kpi"><div class="v num">${fmt(pctUsed, 1)}%</div><div class="l">${L('اتطلب فواتير بيه', 'Already requested')}</div></div><div class="kpi"><div class="v num">${fmt(Math.max(0, 100 - pctUsed), 1)}%</div><div class="l">${L('فاضل من العقد', 'Remaining')}</div></div>
      <div class="kpi"><div class="v num">${money(cols.filter(c => c.status === 'collected').reduce((a, c) => a + nz(c.collected_amount), 0))}</div><div class="l">${L('اتحصّل', 'Collected')}</div></div></div>
    ${pm ? `<button class="btn green" id="ir-new">+ ${L('طلب فاتورة من الحسابات', 'Request an invoice from accounts')}</button>` : ''}</div><div id="ir-g"></div>`;
  grid($('#ir-g', el), { rows: reqs, footer: true, cols: [{ key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 10))}</span>` }, { key: 'milestone', label: L('المرحلة', 'Milestone'), f: r => esc(MILESTONES[r.milestone] || r.milestone) },
    { key: 'pct', label: '%', num: true }, { key: 'amount', label: L('القيمة', 'Amount'), num: true, sum: true }, { key: 'description', label: L('الأعمال', 'Work done') }, { key: 'requested_by_name', label: L('طلبه', 'By') },
    { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${IR_ST[r.status][1]}">${esc(IR_ST[r.status][0])}</span>${r.reject_reason ? ` <span class="muted">${esc(r.reject_reason)}</span>` : ''}` },
    { key: 'inv', label: L('الفاتورة / التحصيل', 'Invoice / collection'), f: r => { const c = cols.find(x => x.move_id === r.move_id); return c ? `<span class="ltr">${esc(c.inv_no || '')}</span> — ${collPill(c)}` : ''; } }] });
  if (pm) $('#ir-new', el).onclick = () => {
    const m = modal({ title: `🧾 ${L('طلب فاتورة', 'Invoice request')} — ${code}`, body: `<div class="form-grid">
        <div class="field"><label>${L('المرحلة', 'Milestone')}</label><select id="ir-m">${Object.entries(MILESTONES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="field"><label>${L('النسبة من العقد %', '% of the contract')}</label><input type="number" step="0.01" id="ir-p"></div>
        <div class="field"><label>${L('القيمة قبل الضريبة', 'Amount before VAT')}</label><input type="number" step="0.01" id="ir-a"></div>
        <div class="field span2"><label>${L('الأعمال اللي اتعملت', 'Work completed')}</label><textarea id="ir-d" rows="3"></textarea></div>
        <div class="field span2"><label>${L('المرفقات (المستخلص، شهادات الإنجاز، إشعارات التسليم…)', 'Attachments (progress claim, completion certificates, delivery notes…)')}</label><input type="file" id="ir-f" multiple></div></div>
        <p class="muted">${L('فاضل من العقد', 'Remaining of the contract')}: <b class="num">${fmt(Math.max(0, 100 - pctUsed), 1)}%</b> — ${money(Math.max(0, cv * (100 - pctUsed) / 100))} SAR</p>`, foot: `<button class="btn green" id="ir-ok">📤 ${L('إرسال للحسابات', 'Send to accounts')}</button>` });
    $('#ir-p', m.el).oninput = () => { if (cv) $('#ir-a', m.el).value = Math.round(cv * nz($('#ir-p', m.el).value)) / 100; };
    $('#ir-a', m.el).oninput = () => { if (cv) $('#ir-p', m.el).value = Math.round(nz($('#ir-a', m.el).value) / cv * 10000) / 100; };
    $('#ir-ok', m.el).onclick = async () => { const amt = Number($('#ir-a', m.el).value), pct = Number($('#ir-p', m.el).value) || null;
      if (!(amt > 0)) return toast(L('اكتب القيمة أو النسبة', 'Enter the amount or %'), true);
      if (pct && pctUsed + pct > 100.01 && !(await confirmBox(L('كده هتعدي 100% من العقد — تكمل؟', 'This goes beyond 100% of the contract — continue?')))) return;
      try { const { data: r, error } = await S.sb.from('invoice_requests').insert({ status: 'requested', project_no: code, milestone: $('#ir-m', m.el).value, pct, amount: amt, description: $('#ir-d', m.el).value.trim() || null, requested_by_name: ME().full_name || null }).select().single(); if (error) throw error;
        const fs = [...$('#ir-f', m.el).files]; if (fs.length) await attachFiles(code, 'accounts', fs, { job_id: r.id, kind: 'inv_request' });
        await logEvent({ pcode: code }, 'note', `${L('طلب فاتورة', 'Invoice request')} ${MILESTONES[r.milestone]} ${pct ? pct + '% — ' : ''}${money(amt)} → ${L('الحسابات', 'accounts')}`);
        m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); invoiceReqTab(el, code); } catch (e) { fail(e); } };
  };
}
// accounts: invoice requests → a draft tax invoice to review and post
async function pageInvReqs() {
  const reqs = await fetchAll(() => S.sb.from('invoice_requests').select('*').order('id', { ascending: false }));
  $('#page').innerHTML = `<div class="page-head"><h1>🧾 ${L('طلبات الفواتير من مديري المشاريع', 'Invoice requests from project managers')}</h1></div><div id="iq-g"></div>`;
  grid($('#iq-g'), { rows: reqs, footer: true, onRow: r => r.status === 'requested' && openInvReq(r), cols: [{ key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 10))}</span>` },
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<b class="ltr">${esc(r.project_no)}</b> ${esc(pname(r.project_no))}` }, { key: 'milestone', label: L('المرحلة', 'Milestone'), f: r => esc(MILESTONES[r.milestone] || r.milestone) },
    { key: 'pct', label: '%', num: true }, { key: 'amount', label: L('القيمة قبل الضريبة', 'Amount before VAT'), num: true, sum: true }, { key: 'requested_by_name', label: L('طلبه', 'By') },
    { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${IR_ST[r.status][1]}">${esc(IR_ST[r.status][0])}</span>` }, { key: 'x', label: '', f: r => r.status === 'requested' ? `<span class="link">${L('إصدار ›', 'Issue ›')}</span>` : '' }] });
}
async function openInvReq(r) {
  const fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', r.project_no).eq('kind', 'inv_request').eq('job_id', r.id)).catch(() => []);
  const m = modal({ title: `🧾 ${r.project_no} — ${MILESTONES[r.milestone] || r.milestone}`, body: `<p>${L('القيمة قبل الضريبة', 'Amount before VAT')}: <b class="num">${money(r.amount)}</b>${r.pct ? ` (${fmt(r.pct)}% ${L('من العقد', 'of the contract')})` : ''}</p>
      <p>${esc(r.description || '')}</p><h3 class="sec">${L('المرفقات', 'Attachments')}</h3>${filesHtml(fs)}
      <div class="field"><label>${L('سبب الرفض (لو هترفض)', 'Reason (if rejecting)')}</label><input id="iq-n"></div>`,
    foot: `<button class="btn red" id="iq-x">✖ ${L('رفض', 'Reject')}</button><button class="btn green" id="iq-ok">🧾 ${L('إصدار الفاتورة الضريبية', 'Issue the tax invoice')}</button>` });
  wireFiles(m.el, fs);
  $('#iq-x', m.el).onclick = async () => { const n = $('#iq-n', m.el).value.trim(); if (!n) return toast(L('اكتب السبب', 'Write the reason'), true);
    await S.sb.from('invoice_requests').update({ status: 'rejected', reject_reason: n, decided_by_name: ME().full_name || null, decided_at: new Date().toISOString() }).eq('id', r.id); m.close(); refreshInbox(); go(S.page); };
  $('#iq-ok', m.el).onclick = async () => {
    try { await accLoad();
      const { data: pj } = await S.sb.from('v_projects').select('*').eq('project_no', r.project_no).maybeSingle();
      let pt = ACC.partners.find(x => pj?.client_id && x.client_id === pj.client_id) || ACC.partners.find(x => x.name.toLowerCase() === String(pj?.client_name || '').toLowerCase());
      if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: pj?.client_name || r.project_no, kind: 'customer', client_id: pj?.client_id || null }).select().single(); if (error) throw error; ACC.partners.push(data); pt = data; }
      const due = new Date(); due.setDate(due.getDate() + 30);
      const lines = [{ label: `${pj?.name || r.project_no} — ${MILESTONES[r.milestone] || r.milestone}${r.pct ? ' (' + fmt(r.pct) + '%)' : ''}${r.description ? ' — ' + r.description : ''}`, account_id: (accBy('401000') || {}).id, qty: 1, price: nz(r.amount), tax: 15 }];
      const { data: mv, error } = await S.sb.from('acc_moves').insert({ move_type: 'out_invoice', journal_id: ACC.jrn.find(j => j.type === 'sale')?.id || null, move_date: today(), due_date: due.toISOString().slice(0, 10), partner_id: pt.id, project_no: r.project_no,
        ref: L('طلب فاتورة', 'Invoice request') + ' #' + r.id, lines, amount_untaxed: nz(r.amount), amount_tax: nz(r.amount) * 0.15, amount_total: nz(r.amount) * 1.15, state: 'draft' }).select().single(); if (error) throw error;
      await S.sb.from('invoice_requests').update({ move_id: mv.id }).eq('id', r.id);
      m.close(); toast(L('اتعملت مسودة الفاتورة — راجع الاستقطاعات ورحّلها', 'Draft invoice created — check deductions and post it'));
      editMove(mv, 'out_invoice');
    } catch (e) { fail(e); } };
}
// every posted customer invoice gets a 30-day collection with the sales person of the project
window.onInvoicePosted = async function (mv) {
  try {
    await S.sb.from('invoice_requests').update({ status: 'issued', decided_by_name: ME().full_name || null, decided_at: new Date().toISOString() }).eq('move_id', mv.id);
    const { data: ex } = await S.sb.from('collections').select('id').eq('move_id', mv.id).maybeSingle(); if (ex) return;
    const { data: pj } = mv.project_no ? await S.sb.from('projects').select('*').eq('project_no', mv.project_no).maybeSingle() : { data: null };
    const { data: rf } = pj?.rfq_id ? await S.sb.from('rfqs').select('created_by,created_by_name').eq('id', pj.rfq_id).maybeSingle() : { data: null };
    const d = new Date(mv.move_date || today()), due = new Date(d); due.setDate(due.getDate() + 30);
    const ptn = (window.ACC?.partners || []).find(x => x.id === mv.partner_id)?.name || null;
    await S.sb.from('collections').insert({ move_id: mv.id, inv_no: mv.name, project_no: mv.project_no, partner_name: ptn, inv_date: d.toISOString().slice(0, 10), amount: Math.round((nz(mv.amount_total) - nz(mv.retention) - nz(mv.advance)) * 100) / 100,
      due_date: due.toISOString().slice(0, 10), sales_id: rf?.created_by || null, sales_name: rf?.created_by_name || null, owner: rf?.created_by ? 'sales' : 'accounts', status: 'open' });
  } catch (e) { console.error(e); }
};
const daysLeft = c => Math.ceil((new Date(c.due_date).getTime() - new Date(today()).getTime()) / 86400000);
function collPill(c) {
  if (c.status === 'collected') return `<span class="pill in">✔ ${L('اتحصّلت', 'Collected')}${c.credited_to ? ' — ' + esc(c.credited_to) : ''}</span>`;
  if (c.status === 'claimed') return `<span class="pill ret">${L('مستني تأكيد الحسابات', 'Awaiting accounts confirmation')}</span>`;
  if (c.owner === 'accounts') return `<span class="pill out">${L('عند الحسابات للتحصيل', 'Accounts collecting')}</span>`;
  const n = daysLeft(c); return `<span class="pill ${n < 0 ? 'out' : n <= 7 ? 'ret' : 'in'}">${n < 0 ? L('متأخرة', 'Overdue') : L('فاضل', 'Left') + ' ' + n + ' ' + L('يوم', 'days')}</span>`;
}
async function collExpire() { try { await S.sb.from('collections').update({ owner: 'accounts' }).eq('owner', 'sales').eq('status', 'open').lt('due_date', today()); } catch (e) {} }
async function pageSalesCollect() {
  await collExpire();
  const all = await fetchAll(() => S.sb.from('collections').select('*').order('due_date'));
  const mine = isAdm() || ME().role === 'viewer' ? all : all.filter(c => c.sales_id === S.user.id);
  const open = mine.filter(c => c.owner === 'sales' && c.status !== 'collected'), done = mine.filter(c => c.status === 'collected' && c.credited_to && c.credited_to !== 'accounts');
  const yr = today().slice(0, 4);
  $('#page').innerHTML = `<div class="page-head"><h1>💰 ${L('تحصيل الفواتير', 'Invoice collection')}</h1><div class="grow"></div><span class="muted">${L('كل فاتورة ليها 30 يوم بس — بعدها بتتحول للحسابات ومتدخلش في رصيدك', 'Each invoice has 30 days only — after that it moves to accounts and is not credited to you')}</span></div>
    <div class="kpis"><div class="kpi"><div class="v num">${money(open.filter(c => c.status === 'open').reduce((a, c) => a + nz(c.amount), 0))}</div><div class="l">${L('مطلوب تحصيله', 'To collect')}</div></div>
      <div class="kpi"><div class="v num">${money(open.filter(c => c.status === 'claimed').reduce((a, c) => a + nz(c.claim_amount), 0))}</div><div class="l">${L('مستني تأكيد الحسابات', 'Awaiting confirmation')}</div></div>
      <div class="kpi"><div class="v num">${money(done.filter(c => String(c.collected_at || '').startsWith(yr)).reduce((a, c) => a + nz(c.collected_amount), 0))}</div><div class="l">${L('رصيدك المحصّل السنة دي', 'Your collected balance this year')}</div></div></div>
    <h3 class="sec">${L('فواتير لازم تتحصل', 'Invoices to collect')}</h3><div id="sc-o"></div><h3 class="sec">${L('اتحصّلت', 'Collected')}</h3><div id="sc-d"></div>`;
  const cols = [{ key: 'inv_no', label: L('الفاتورة', 'Invoice'), f: c => `<b class="ltr">${esc(c.inv_no || '')}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: c => `<span class="ltr">${esc(c.project_no || '')}</span> ${esc(pname(c.project_no))}` },
    { key: 'partner_name', label: L('العميل', 'Client') }, { key: 'inv_date', label: L('التاريخ', 'Date'), f: c => `<span class="num">${esc(c.inv_date)}</span>` }, { key: 'amount', label: L('المبلغ', 'Amount'), num: true, sum: true },
    ...(isAdm() ? [{ key: 'sales_name', label: L('السيلز', 'Sales') }] : []), { key: 'due_date', label: L('آخر ميعاد', 'Deadline'), f: c => `<span class="num">${esc(c.due_date)}</span> ${collPill(c)}` }];
  grid($('#sc-o'), { rows: open, footer: true, cols: cols.concat([{ key: 'x', label: '', f: c => c.status === 'open' && (c.sales_id === S.user.id || isAdm()) ? `<button class="btn green sm" data-cl="${c.id}">✔ ${L('حصّلت', 'Collected')}</button>` : (c.reject_note ? `<span class="muted">${esc(c.reject_note)}</span>` : '') }]) });
  grid($('#sc-d'), { rows: done, footer: true, cols: cols.slice(0, 4).concat([{ key: 'collected_amount', label: L('اتحصّل', 'Collected'), num: true, sum: true }, { key: 'collected_at', label: L('اتأكد', 'Confirmed'), f: c => `<span class="num">${esc(String(c.collected_at || '').slice(0, 10))}</span>` }]) });
  $$('[data-cl]').forEach(b => b.onclick = () => { const c = open.find(x => x.id === Number(b.dataset.cl));
    const m = modal({ title: `✔ ${L('تحصيل', 'Collection')} ${c.inv_no}`, body: `<div class="form-grid"><div class="field"><label>${L('المبلغ', 'Amount')}</label><input type="number" step="0.01" id="cl-a" value="${nz(c.amount)}"></div>
        <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="cl-d" value="${today()}"></div><div class="field"><label>${L('طريقة الدفع', 'Method')}</label><select id="cl-m"><option>${L('تحويل بنكي', 'Bank transfer')}</option><option>${L('شيك', 'Cheque')}</option><option>${L('كاش', 'Cash')}</option></select></div>
        <div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="cl-n"></div></div><p class="muted">${L('مدير الحسابات هيأكد إن الفلوس وصلت، وبعدها تدخل في رصيدك.', 'The accounts manager confirms the money arrived, then it is credited to you.')}</p>`,
      foot: `<button class="btn green" id="cl-ok">${L('إرسال للحسابات للتأكيد', 'Send to accounts to confirm')}</button>` });
    $('#cl-ok', m.el).onclick = async () => { const a = Number($('#cl-a', m.el).value); if (!(a > 0)) return toast(L('اكتب المبلغ', 'Enter the amount'), true);
      const { error } = await S.sb.from('collections').update({ status: 'claimed', claim_amount: a, claim_date: $('#cl-d', m.el).value, claim_method: $('#cl-m', m.el).value, claim_note: $('#cl-n', m.el).value.trim() || null, claimed_by_name: ME().full_name || null, reject_note: null }).eq('id', c.id);
      if (error) return fail(error); m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); pageSalesCollect(); }; });
}
async function collectPayment(c, amount, date, method) {
  await accLoad();
  const { data: mv } = await S.sb.from('acc_moves').select('*').eq('id', c.move_id).single();
  const jr = ACC.jrn.find(j => j.type === 'bank') || ACC.jrn.find(j => j.type === 'cash');
  const D = { move_type: 'in_payment', journal_id: jr?.id || null, partner_id: mv.partner_id, project_no: mv.project_no, ref: (mv.name || '') + (method ? ' — ' + method : ''), amount_total: amount };
  const { data: nm } = await S.sb.rpc('next_move_name', { p_type: 'in_payment' });
  const { data: pm, error } = await S.sb.from('acc_moves').insert({ name: nm, move_type: 'in_payment', journal_id: D.journal_id, move_date: date, partner_id: mv.partner_id, project_no: mv.project_no, ref: D.ref,
    amount_untaxed: amount, amount_tax: 0, amount_total: amount, state: 'posted' }).select().single(); if (error) throw error;
  const { error: e2 } = await S.sb.from('acc_lines').insert(journalLines(D, true).map(l => ({ ...l, move_id: pm.id, line_date: date }))); if (e2) throw e2;
  await applyPayment(mv.id, amount);
}
async function pageAccCollect() {
  await collExpire();
  const all = await fetchAll(() => S.sb.from('collections').select('*').order('due_date'));
  const claims = all.filter(c => c.status === 'claimed'), acc = all.filter(c => c.owner === 'accounts' && c.status === 'open'), withSales = all.filter(c => c.owner === 'sales' && c.status === 'open');
  $('#page').innerHTML = `<div class="page-head"><h1>💰 ${L('التحصيل', 'Collections')}</h1></div>
    <h3 class="sec">✔ ${L('السيلز بيقول حصّل — أكّد إن الفلوس وصلت', 'Sales report a collection — confirm the money arrived')} (${claims.length})</h3><div id="ac-c"></div>
    <h3 class="sec">⏰ ${L('عدّت 30 يوم — الحسابات هي اللي بتحصلها', 'Past 30 days — collected by accounts')} (${acc.length})</h3><div id="ac-a"></div>
    <h3 class="sec">${L('مع السيلز (جوه الـ 30 يوم)', 'With sales (within 30 days)')} (${withSales.length})</h3><div id="ac-s"></div>`;
  const base = [{ key: 'inv_no', label: L('الفاتورة', 'Invoice'), f: c => `<b class="ltr">${esc(c.inv_no || '')}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: c => `<span class="ltr">${esc(c.project_no || '')}</span>` },
    { key: 'partner_name', label: L('العميل', 'Client') }, { key: 'amount', label: L('المبلغ', 'Amount'), num: true, sum: true }, { key: 'sales_name', label: L('السيلز', 'Sales') }, { key: 'due_date', label: L('آخر ميعاد', 'Deadline'), f: c => `<span class="num">${esc(c.due_date)}</span> ${collPill(c)}` }];
  grid($('#ac-c'), { rows: claims, footer: true, cols: base.concat([{ key: 'claim_amount', label: L('اللي اتحصّل', 'Reported'), num: true }, { key: 'claim_date', label: L('في', 'On'), f: c => `<span class="num">${esc(c.claim_date || '')}</span> ${esc(c.claim_method || '')}` },
    { key: 'x', label: '', f: c => `<button class="btn green sm" data-ok="${c.id}">✔ ${L('الفلوس وصلت', 'Money received')}</button> <button class="btn red sm" data-no="${c.id}">✖</button>` }]) });
  grid($('#ac-a'), { rows: acc, footer: true, cols: base.concat([{ key: 'x', label: '', f: c => `<button class="btn green sm" data-ac="${c.id}">✔ ${L('تم التحصيل', 'Collected')}</button>` }]) });
  grid($('#ac-s'), { rows: withSales, footer: true, cols: base });
  const find = id => all.find(c => c.id === Number(id)), by = ME().full_name || null;
  $$('[data-ok]').forEach(b => b.onclick = async () => { const c = find(b.dataset.ok); if (!(await confirmBox(`${L('تأكيد إن', 'Confirm that')} ${money(c.claim_amount)} ${L('وصلت للحساب؟ هتدخل في رصيد', 'arrived? It will be credited to')} ${c.sales_name || ''}`))) return;
    try { await collectPayment(c, nz(c.claim_amount), c.claim_date || today(), c.claim_method);
      await S.sb.from('collections').update({ status: 'collected', collected_amount: c.claim_amount, collected_at: new Date().toISOString(), confirmed_by_name: by, credited_to: c.sales_name || 'sales' }).eq('id', c.id);
      toast('✔'); refreshInbox(); pageAccCollect(); } catch (e) { fail(e); } });
  $$('[data-no]').forEach(b => b.onclick = async () => { const c = find(b.dataset.no); const n = await prompt2(L('ليه؟ (الفلوس موصلتش…)', 'Why? (money not received…)'), ''); if (n === null) return;
    await S.sb.from('collections').update({ status: 'open', reject_note: n || L('الحسابات: الفلوس موصلتش', 'Accounts: money not received') }).eq('id', c.id); refreshInbox(); pageAccCollect(); });
  $$('[data-ac]').forEach(b => b.onclick = async () => { const c = find(b.dataset.ac); const a = await prompt2(L('المبلغ اللي اتحصّل', 'Amount collected'), String(nz(c.amount))); if (a === null) return;
    try { await collectPayment(c, nz(a), today(), null); await S.sb.from('collections').update({ status: 'collected', collected_amount: nz(a), collected_at: new Date().toISOString(), confirmed_by_name: by, credited_to: 'accounts' }).eq('id', c.id);
      toast('✔'); refreshInbox(); pageAccCollect(); } catch (e) { fail(e); } });
}
PAGES.sales_collect = { t: 'تحصيل الفواتير', ico: '💰', r: () => pageSalesCollect(), g: 'sales' };
PAGES.acc_invreq = { t: 'طلبات الفواتير', ico: '📝', r: () => pageInvReqs(), g: 'acc' };
PAGES.acc_collect = { t: 'التحصيل', ico: '💰', r: () => pageAccCollect(), g: 'acc' };

// ======================================================================
//  7. Production dashboards (note 10) and staff performance in HR (note 16)
// ======================================================================
const DCOL = ['#1f3160', '#c8102e', '#2a9d8f', '#e9a03b', '#6d4c9f', '#3d7ea6', '#8a5a44', '#5b8c3a'];
function barChart(series, labels, { unit = 't', h = 200 } = {}) {   // grouped bars: series = [{name, color, vals[]}]
  const W = 780, n = labels.length, g = series.length, mx = Math.max(0.1, ...series.flatMap(s => s.vals));
  const bw = W / Math.max(1, n), iw = Math.max(1, (bw - 4) / Math.max(1, g));
  return `<svg viewBox="0 0 ${W} ${h + 34}" class="out-chart">${[0, .25, .5, .75, 1].map(f => `<line x1="0" x2="${W}" y1="${h - f * h}" y2="${h - f * h}" stroke="#e3e7ef"/><text x="2" y="${h - f * h - 2}" font-size="10" fill="#667">${fmt(mx * f, mx < 5 ? 2 : 1)} ${unit}</text>`).join('')}
    ${labels.map((lb, i) => series.map((s, k) => { const v = s.vals[i] || 0; if (!v) return ''; const hh = v / mx * h; return `<rect x="${i * bw + 2 + k * iw}" y="${h - hh}" width="${Math.max(1, iw - 1)}" height="${hh}" fill="${s.color}"><title>${esc(lb)} — ${esc(s.name)}: ${fmt(v, 2)} ${unit}</title></rect>`; }).join('')
      + (i % Math.ceil(n / 12) === 0 ? `<text x="${i * bw + bw / 2}" y="${h + 14}" font-size="9" text-anchor="middle" fill="#667">${esc(String(lb).slice(5) || lb)}</text>` : '')).join('')}</svg>
    <div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)} — <b class="num">${fmt(s.vals.reduce((a, v) => a + v, 0), 2)} ${unit}</b></span>`).join('')}</div>`;
}
function hbars(rows, unit = '') { const mx = Math.max(0.0001, ...rows.map(r => r.v));
  return `<div class="hbars">${rows.map((r, i) => `<div class="hb"><span class="hb-l">${esc(r.label)}</span><span class="hb-t"><i style="width:${r.v / mx * 100}%;background:${r.color || DCOL[i % DCOL.length]}"></i></span><b class="num">${fmt(r.v, r.v < 10 ? 2 : 0)} ${unit}</b>${r.note ? ` <span class="muted">${esc(r.note)}</span>` : ''}</div>`).join('')}</div>`; }
const dayList = (f, t) => { const out = []; for (let d = new Date(f); d <= new Date(t); d.setDate(d.getDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; };
async function pageProdDash(dept = 'fabrication') {
  const F = (S._pd = S._pd || {})[dept] = S._pd[dept] || { from: (d => { d.setDate(d.getDate() - 29); return d.toISOString().slice(0, 10); })(new Date()), to: today(), p: '', role: '' };
  const fab = dept === 'fabrication', STG = fab ? [...FAB_ST, ['ready', 'Ready for shipping', 'جاهز للشحن']] : INST_ST;
  const [items, work] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('approved', true).in('kind', fab ? ['assembly'] : ['assembly', 'sheet'])),
    fetchAll(() => S.sb.from('stage_work').select('*').eq('dept', dept).gte('work_date', F.from).lte('work_date', F.to)).catch(() => [])]);
  const projs = [...new Set(items.map(i => i.project_no))].sort();
  const its = items.filter(i => !F.p || i.project_no === F.p), wk = work.filter(w => !F.p || w.project_no === F.p);
  const at = (i, k) => k === 'ready' ? (i.ready_ship ? i.ready_at : null) : (i[k] === 'yes' ? i[k + '_at'] : null);
  const days = dayList(F.from, F.to), td = today();
  const series = STG.map(([k, en, ar], n) => ({ name: L(ar, en), color: DCOL[n], vals: days.map(d => its.filter(i => String(at(i, k) || '').slice(0, 10) === d).reduce((a, i) => a + itemW(i), 0) / 1000) }));
  const sumDay = d => STG.map(([k]) => its.filter(i => String(at(i, k) || '').slice(0, 10) === d).reduce((a, i) => a + itemW(i), 0) / 1000);
  const tday = sumDay(td);
  // per project progress
  const byP = projs.filter(p => !F.p || p === F.p).map(p => { const x = items.filter(i => i.project_no === p), w = x.reduce((a, i) => a + itemW(i), 0);
    const r = { p, w }; STG.forEach(([k]) => { r[k] = w ? x.filter(i => at(i, k)).reduce((a, i) => a + itemW(i), 0) / w * 100 : 0; }); r.h = work.filter(q => q.project_no === p).reduce((a, q) => a + nz(q.hours), 0); return r; });
  // people: per role averages and per person
  const per = {}; wk.forEach(w => { const k = w.role + '|' + w.person_name; const x = per[k] = per[k] || { role: w.role, name: w.person_name, h: 0, t: 0, days: new Set() }; x.h += nz(w.hours); x.t += nz(w.weight_kg) / 1000; x.days.add(w.work_date); });
  const people = Object.values(per).map(x => ({ ...x, d: x.days.size, tpd: x.days.size ? x.t / x.days.size : 0, tph: x.h ? x.t / x.h : 0 }));
  const roles = [...new Set(people.map(x => x.role))];
  const roleAvg = Object.fromEntries(roles.map(r => { const ps = people.filter(x => x.role === r); return [r, { n: ps.length, h: ps.reduce((a, x) => a + x.h, 0), t: ps.reduce((a, x) => a + x.t, 0), tpd: ps.reduce((a, x) => a + x.tpd, 0) / ps.length, tph: ps.reduce((a, x) => a + x.tph, 0) / ps.length }]; }));
  const T = fab ? L('لوحة التصنيع', 'Fabrication dashboard') : L('لوحة التركيب', 'Erection dashboard');
  $('#page').innerHTML = `<div class="page-head"><h1>📊 ${T}</h1></div>
    <div class="filters"><div><label>${L('المشروع', 'Project')}</label><select id="pd-p"><option value="">${L('كل المشاريع', 'All projects')}</option>${projs.map(p => `<option value="${esc(p)}" ${p === F.p ? 'selected' : ''}>${esc(p)} — ${esc(pname(p))}</option>`).join('')}</select></div>
      <div><label>${L('من', 'From')}</label><input type="date" id="pd-f" value="${F.from}"></div><div><label>${L('إلى', 'To')}</label><input type="date" id="pd-t" value="${F.to}"></div>
      <div><label>&nbsp;</label><div><button class="btn ghost sm" data-rg="7">7 ${L('أيام', 'days')}</button> <button class="btn ghost sm" data-rg="30">30</button> <button class="btn ghost sm" data-rg="m">${L('الشهر ده', 'This month')}</button> <button class="btn ghost sm" data-rg="y">${L('السنة', 'Year')}</button></div></div></div>
    <div class="kpis">${STG.map(([k, en, ar], n) => `<div class="kpi"><div class="v num" style="color:${DCOL[n]}">${fmt(tday[n], 2)} t</div><div class="l">${L(ar, en)} — ${L('النهاردة', 'today')}</div></div>`).join('')}
      ${STG.map(([k, en, ar], n) => `<div class="kpi"><div class="v num">${fmt(series[n].vals.reduce((a, v) => a + v, 0), 2)} t</div><div class="l">${L(ar, en)} — ${L('الفترة', 'period')} (${L('متوسط', 'avg')} ${fmt(series[n].vals.reduce((a, v) => a + v, 0) / Math.max(1, series[n].vals.filter(v => v > 0).length), 2)} t/${L('يوم', 'day')})</div></div>`).join('')}</div>
    <div class="card"><h3 class="sec" style="margin-top:0">${L('الأطنان في اليوم لكل مرحلة', 'Tons per day by stage')}</h3>${barChart(series, days)}</div>
    <div class="card"><h3 class="sec" style="margin-top:0">${L('نسب الإنجاز في كل مشروع', 'Progress per project')}</h3><div id="pd-pj"></div></div>
    <div class="card"><h3 class="sec" style="margin-top:0">👷 ${L('معدلات الأشخاص', 'People rates')} — ${L('الفترة', 'period')}</h3>
      <div class="kpis">${roles.map(r => `<div class="kpi"><div class="v num">${roleAvg[r].n} × ${fmt(roleAvg[r].tpd, 2)} t</div><div class="l">${esc(ROLE_LBL[r] || r)} — ${L('متوسط الفرد في اليوم', 'avg per person per day')} · ${fmt(roleAvg[r].tph * 1000, 0)} kg/h</div></div>`).join('') || `<div class="muted">${L('لسه مفيش ساعات متسجلة في الفترة دي', 'No hours recorded in this period')}</div>`}</div>
      ${roles.length ? `<div class="filters"><div><label>${L('الوظيفة', 'Role')}</label><select id="pd-r">${roles.map(r => `<option value="${r}" ${r === F.role ? 'selected' : ''}>${esc(ROLE_LBL[r] || r)}</option>`).join('')}</select></div></div><div id="pd-pp"></div>` : ''}</div>`;
  grid($('#pd-pj'), { rows: byP, footer: false, onRow: r => { S._pick = r.p; go(fab ? 'fab_work' : 'inst_work'); }, cols: [{ key: 'p', label: L('المشروع', 'Project'), f: r => `<b class="ltr">${esc(r.p)}</b> ${esc(pname(r.p))}` }, { key: 'w', label: L('الوزن t', 'Weight t'), num: true, v: r => r.w / 1000 },
    ...STG.map(([k, en, ar]) => ({ key: k, label: L(ar, en), v: r => r[k], f: r => pbar(r[k], 70) })), { key: 'h', label: '⏱ ' + L('ساعات', 'Hours'), num: true }] });
  const drawP = () => { const r = $('#pd-r')?.value; if (!r) return; F.role = r; const ps = people.filter(x => x.role === r).sort((a, b) => b.tpd - a.tpd), av = roleAvg[r];
    $('#pd-pp').innerHTML = hbars(ps.map(x => ({ label: x.name, v: x.tpd, note: `${fmt(x.h, 1)} h · ${fmt(x.t, 2)} t · ${x.d} ${L('يوم', 'days')} · ${av.tpd ? (x.tpd >= av.tpd ? '▲ ' : '▼ ') + fmt(x.tpd / av.tpd * 100, 0) + '% ' + L('من المتوسط', 'of avg') : ''}`, color: x.tpd >= av.tpd ? '#2a9d8f' : '#c8102e' })), 't/' + L('يوم', 'day')); };
  if ($('#pd-r')) { $('#pd-r').onchange = drawP; drawP(); }
  const re = () => pageProdDash(dept);
  $('#pd-p').onchange = e => { F.p = e.target.value; re(); }; $('#pd-f').onchange = e => { F.from = e.target.value; re(); }; $('#pd-t').onchange = e => { F.to = e.target.value; re(); };
  $$('[data-rg]').forEach(b => b.onclick = () => { const d = new Date(); F.to = today(); if (b.dataset.rg === 'm') F.from = today().slice(0, 8) + '01'; else if (b.dataset.rg === 'y') F.from = today().slice(0, 5) + '01-01'; else { d.setDate(d.getDate() - Number(b.dataset.rg) + 1); F.from = d.toISOString().slice(0, 10); } re(); });
}
PAGES.fab_dash = { t: 'لوحة التصنيع', ico: '📊', r: () => pageProdDash('fabrication'), g: 'fab' };
PAGES.inst_dash = { t: 'لوحة التركيب', ico: '📊', r: () => pageProdDash('installation'), g: 'inst' };
if (PAGES.pm_output) PAGES.pm_output.r = () => pageProdDash('fabrication');
delete PAGES.fab_daily; delete PAGES.inst_daily;

// ---------- HR: what every department and every person produced ----------
async function pageHrPerf(dept = 'sales') {
  const F = S._hp = S._hp || { from: today().slice(0, 5) + '01-01', to: today() };
  const DPS = [['sales', L('السيلز', 'Sales')], ['design', L('التصميم', 'Design')], ['detailing', L('الديتيلنج', 'Detailing')], ['fabrication', L('التصنيع', 'Fabrication')], ['installation', L('التركيب', 'Installation')]];
  $('#page').innerHTML = `<div class="page-head"><h1>📈 ${L('أداء الأقسام والموظفين', 'Department & staff performance')}</h1></div>
    <div class="tabs">${DPS.map(([k, t]) => `<a data-hp="${k}" class="${k === dept ? 'active' : ''}">${t}</a>`).join('')}</div>
    <div class="filters"><div><label>${L('من', 'From')}</label><input type="date" id="hp-f" value="${F.from}"></div><div><label>${L('إلى', 'To')}</label><input type="date" id="hp-t" value="${F.to}"></div>
      <div><label>&nbsp;</label><div><button class="btn ghost sm" data-hr="m">${L('الشهر ده', 'This month')}</button> <button class="btn ghost sm" data-hr="q">${L('آخر 3 شهور', 'Last 3 months')}</button> <button class="btn ghost sm" data-hr="y">${L('السنة دي', 'This year')}</button></div></div></div><div id="hp-b"><div class="muted">…</div></div>`;
  $$('[data-hp]').forEach(a => a.onclick = () => pageHrPerf(a.dataset.hp));
  $('#hp-f').onchange = e => { F.from = e.target.value; pageHrPerf(dept); }; $('#hp-t').onchange = e => { F.to = e.target.value; pageHrPerf(dept); };
  $$('[data-hr]').forEach(b => b.onclick = () => { F.to = today(); const d = new Date(); if (b.dataset.hr === 'm') F.from = today().slice(0, 8) + '01'; else if (b.dataset.hr === 'y') F.from = today().slice(0, 5) + '01-01'; else { d.setMonth(d.getMonth() - 3); F.from = d.toISOString().slice(0, 10); } pageHrPerf(dept); });
  const B = $('#hp-b'), inR = v => { const s = String(v || '').slice(0, 10); return s && s >= F.from && s <= F.to; };
  const q = async fn => { try { return await fn(); } catch (e) { return []; } };
  if (dept === 'sales') {
    const [cols, rfqs, cons] = await Promise.all([q(() => fetchAll(() => S.sb.from('collections').select('*'))), q(() => fetchAll(() => S.sb.from('rfqs').select('id,created_by_name,status,created_at'))), q(() => fetchAll(() => S.sb.from('contracts').select('rfq_id,value,status,decided_at,submitted_at')))]);
    const P = {}; const get = n => P[n] = P[n] || { name: n, col: 0, con: 0, ncon: 0, rfq: 0, open: 0, lost: 0 };
    rfqs.filter(r => inR(r.created_at) && r.created_by_name).forEach(r => { get(r.created_by_name).rfq++; });
    cons.filter(c => c.status === 'approved' && inR(c.decided_at || c.submitted_at)).forEach(c => { const r = rfqs.find(x => x.id === c.rfq_id); if (r?.created_by_name) { const x = get(r.created_by_name); x.con += nz(c.value); x.ncon++; } });
    cols.forEach(c => { if (c.status === 'collected' && inR(c.collected_at) && c.credited_to && c.credited_to !== 'accounts') get(c.credited_to).col += nz(c.collected_amount);
      if (c.status !== 'collected' && c.owner === 'sales' && c.sales_name) get(c.sales_name).open += nz(c.amount);
      if (c.owner === 'accounts' && c.sales_name && inR(c.due_date)) get(c.sales_name).lost += nz(c.amount); });
    const rows = Object.values(P), accCol = cols.filter(c => c.status === 'collected' && c.credited_to === 'accounts' && inR(c.collected_at)).reduce((a, c) => a + nz(c.collected_amount), 0);
    B.innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.col, 0))}</div><div class="l">${L('حصّله السيلز', 'Collected by sales')}</div></div><div class="kpi"><div class="v num">${money(accCol)}</div><div class="l">${L('حصّلته الحسابات (بعد 30 يوم)', 'Collected by accounts (after 30 days)')}</div></div>
        <div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.con, 0))}</div><div class="l">${L('عقود اتمضت', 'Contracts won')}</div></div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">💰 ${L('التحصيل لكل سيلز', 'Collected per sales person')}</h3>${hbars(rows.map(r => ({ label: r.name, v: r.col })), 'SAR')}</div>
      <div class="card"><h3 class="sec" style="margin-top:0">📑 ${L('العقود لكل سيلز', 'Contracts per sales person')}</h3>${hbars(rows.map(r => ({ label: r.name, v: r.con, note: r.ncon + ' ' + L('عقد', 'contracts') })), 'SAR')}</div><div id="hp-g"></div>`;
    grid($('#hp-g'), { rows, footer: true, cols: [{ key: 'name', label: L('السيلز', 'Sales') }, { key: 'rfq', label: L('أوردرات جديدة', 'New RFQs'), num: true, sum: true }, { key: 'ncon', label: L('عقود', 'Contracts'), num: true, sum: true }, { key: 'con', label: L('قيمة العقود', 'Contract value'), num: true, sum: true },
      { key: 'col', label: L('حصّل', 'Collected'), num: true, sum: true }, { key: 'open', label: L('لسه عليه', 'Still to collect'), num: true, sum: true }, { key: 'lost', label: L('راحت للحسابات', 'Went to accounts'), num: true, sum: true }] });
    return;
  }
  if (dept === 'design' || dept === 'detailing') {
    const jobs = (await q(() => fetchAll(() => S.sb.from('eng_jobs').select('*').eq('stage', dept)))).filter(j => j.assignee_name);
    const fin = jobs.filter(j => inR(j.submitted_at)), P = {};
    let tons = {}; if (dept === 'detailing') { const its = await q(() => fetchAll(() => S.sb.from('fab_items').select('job_id,weight_kg').eq('kind', 'assembly'))); its.forEach(i => { tons[i.job_id] = (tons[i.job_id] || 0) + nz(i.weight_kg) / 1000; }); }
    fin.forEach(j => { const x = P[j.assignee_name] = P[j.assignee_name] || { name: j.assignee_name, n: 0, est: 0, act: 0, a: 0, b: 0, c: 0, t: 0 }; x.n++; x.est += nz(j.est_hours); x.act += nz(j.actual_hours); x.t += tons[j.id] || 0;
      if (j.client_code === 'A') x.a++; else if (j.client_code === 'B') x.b++; else if (j.client_code === 'C' || j.status === 'code_c') x.c++; });
    jobs.filter(j => !JOB_DONE.includes(j.status) && j.status !== 'cancelled').forEach(j => { const x = P[j.assignee_name] = P[j.assignee_name] || { name: j.assignee_name, n: 0, est: 0, act: 0, a: 0, b: 0, c: 0, t: 0 }; x.open = (x.open || 0) + 1; });
    const rows = Object.values(P).map(x => ({ ...x, eff: x.act ? x.est / x.act * 100 : 0 }));
    B.innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${fin.length}</div><div class="l">${L('شغلانة خلصت', 'jobs finished')}</div></div><div class="kpi"><div class="v num">${fmt(rows.reduce((a, r) => a + r.act, 0))} h</div><div class="l">${L('ساعات فعلية', 'actual hours')}</div></div>
      ${dept === 'detailing' ? `<div class="kpi"><div class="v num">${fmt(rows.reduce((a, r) => a + r.t, 0), 2)} t</div><div class="l">${L('أطنان اتعمل لها ديتيلنج', 'tons detailed')}</div></div>` : ''}</div>
      <div class="card"><h3 class="sec" style="margin-top:0">⏱ ${L('الساعات لكل مهندس', 'Hours per engineer')}</h3>${hbars(rows.map(r => ({ label: r.name, v: r.act, note: `${r.n} ${L('شغلانة', 'jobs')} · ${L('الكفاءة', 'efficiency')} ${fmt(r.eff, 0)}%` })), 'h')}</div>
      ${dept === 'detailing' ? `<div class="card"><h3 class="sec" style="margin-top:0">⚖ ${L('الأطنان لكل مهندس', 'Tons per engineer')}</h3>${hbars(rows.map(r => ({ label: r.name, v: r.t, note: r.act ? fmt(r.t / r.act * 1000, 0) + ' kg/h' : '' })), 't')}</div>` : ''}<div id="hp-g"></div>`;
    grid($('#hp-g'), { rows, footer: true, cols: [{ key: 'name', label: L('المهندس', 'Engineer') }, { key: 'n', label: L('خلص', 'Finished'), num: true, sum: true }, { key: 'open', label: L('شغّال', 'Open'), num: true, sum: true }, { key: 'est', label: L('ساعات متوقعة', 'Est. h'), num: true, sum: true },
      { key: 'act', label: L('ساعات فعلية', 'Actual h'), num: true, sum: true }, { key: 'eff', label: L('الكفاءة %', 'Efficiency %'), num: true }, ...(dept === 'detailing' ? [{ key: 't', label: L('أطنان', 'Tons'), num: true, sum: true }] : []),
      { key: 'a', label: 'Code A', num: true, sum: true }, { key: 'b', label: 'Code B', num: true, sum: true }, { key: 'c', label: 'Code C', num: true, sum: true }] });
    return;
  }
  const wk = await q(() => fetchAll(() => S.sb.from('stage_work').select('*').eq('dept', dept).gte('work_date', F.from).lte('work_date', F.to)));
  const P = {}; wk.forEach(w => { const x = P[w.person_name] = P[w.person_name] || { name: w.person_name, roles: new Set(), h: 0, t: 0, days: new Set() }; x.roles.add(w.role); x.h += nz(w.hours); x.t += nz(w.weight_kg) / 1000; x.days.add(w.work_date); });
  const rows = Object.values(P).map(x => ({ name: x.name, role: [...x.roles].map(r => ROLE_LBL[r] || r).join('، '), h: x.h, t: x.t, d: x.days.size, tpd: x.days.size ? x.t / x.days.size : 0, kph: x.h ? x.t * 1000 / x.h : 0 }));
  B.innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${rows.length}</div><div class="l">${L('شخص اشتغل', 'people worked')}</div></div><div class="kpi"><div class="v num">${fmt(rows.reduce((a, r) => a + r.h, 0))} h</div><div class="l">${L('ساعات عمل', 'man-hours')}</div></div>
      <div class="kpi"><div class="v num">${fmt(rows.reduce((a, r) => a + r.t, 0), 2)} t</div><div class="l">${L('أطنان (نصيب الأشخاص)', 'tons credited')}</div></div></div>
    <div class="card"><h3 class="sec" style="margin-top:0">⚖ ${L('الإنتاج لكل شخص (طن في اليوم)', 'Output per person (t/day)')}</h3>${hbars(rows.sort((a, b) => b.tpd - a.tpd).map(r => ({ label: r.name, v: r.tpd, note: `${r.role} · ${fmt(r.h, 1)} h · ${fmt(r.kph, 0)} kg/h` })), 't/' + L('يوم', 'day'))}</div><div id="hp-g"></div>`;
  grid($('#hp-g'), { rows, footer: true, cols: [{ key: 'name', label: L('الاسم', 'Name') }, { key: 'role', label: L('الوظيفة', 'Role') }, { key: 'd', label: L('أيام', 'Days'), num: true }, { key: 'h', label: L('ساعات', 'Hours'), num: true, sum: true },
    { key: 't', label: L('أطنان', 'Tons'), num: true, sum: true }, { key: 'tpd', label: L('طن / يوم', 't / day'), num: true }, { key: 'kph', label: 'kg / h', num: true }] });
}
PAGES.hr_perf = { t: 'أداء الموظفين', ico: '📈', r: () => pageHrPerf(), g: 'hr' };

// ======================================================================
//  8. Menus, inbox, labels
// ======================================================================
delete PAGES.nesting; delete PAGES.design; delete PAGES.detailing;
{ // place new pages next to their module's first page
  const place = (key, after) => { const e = Object.entries(PAGES), it = e.find(x => x[0] === key); if (!it) return; const i = e.indexOf(it); e.splice(i, 1); const j = e.findIndex(x => x[0] === after); e.splice(j >= 0 ? j + 1 : e.length, 0, it); for (const k of Object.keys(PAGES)) delete PAGES[k]; e.forEach(([k, v]) => { PAGES[k] = v; }); };
  place('fab_dash', 'fab_work'); place('inst_dash', 'inst_work'); place('store_incoming', 'moves'); place('store_custody', 'store_incoming'); place('acc_invreq', 'acc_customers'); place('acc_collect', 'acc_invreq'); place('sales_collect', 'rfqs');
}
Object.assign(EN, { 'أوامر شراء في الطريق': 'POs on the way', 'العُهد': 'Custody', 'لوحة التصنيع': 'Fabrication dashboard', 'لوحة التركيب': 'Erection dashboard', 'تحصيل الفواتير': 'Collections', 'طلبات الفواتير': 'Invoice requests',
  'التحصيل': 'Collections', 'أداء الموظفين': 'Staff performance', 'طلبات الشراء': 'Purchase requests' });
MODULES.store.roles = [...new Set([...MODULES.store.roles, 'installation'])];
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base(); const q = async fn => { try { return await fn(); } catch (e) { return []; } };
    const role = ME().role, adm = isAdm();
    if (adm || ['storekeeper', 'installation'].includes(role)) {
      const pos = await q(() => fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,deliver_to,delivery_status,status,eta').in('status', ['approved', 'sent'])));
      pos.filter(p => p.delivery_status !== 'received' && (role !== 'installation' || p.deliver_to === 'site')).forEach(p => out.items.push(['store', p.project_no || p.po_no, `${p.po_no} — ${p.deliver_to === 'site' ? L('في الطريق للموقع', 'on the way to site') : L('في الطريق للمخزن', 'on the way to the store')}${p.eta ? ' — ' + p.eta : ''}`, 'po', p.id]));
      (await q(() => fetchAll(() => S.sb.from('stock_reservations').select('id,project_no,descr,qty').eq('status', 'pending')))).forEach(r => out.items.push(['store', r.project_no, `${L('حوّل من ستوك رافكو', 'Transfer from RAFCO stock')}: ${fmt(r.qty)} × ${r.descr || ''}`, 'resv', r.id])); }
    if (adm || role === 'procurement') {
      const pos = await q(() => fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,received_at,invoice_status,invoice_note').not('received_at', 'is', null)));
      pos.filter(p => !p.invoice_status || p.invoice_status === 'none' || p.invoice_status === 'rejected').forEach(p => out.items.push(['proc', p.project_no || p.po_no, `${p.po_no} — ${p.invoice_status === 'rejected' ? L('الحسابات رفضت فاتورة المورد', 'accounts rejected the supplier invoice') + (p.invoice_note ? ': ' + p.invoice_note : '') : L('وصلت — ارفع فاتورة المورد', 'received — attach the supplier invoice')}`, 'po', p.id])); }
    if (adm || role === 'accountant') {
      (await q(() => fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,supplier_name,invoice_no').eq('invoice_status', 'pending')))).forEach(p => out.items.push(['acc', p.project_no || p.po_no, `${L('فاتورة مورد للمراجعة', 'Supplier invoice to check')}: ${p.supplier_name || ''} ${p.invoice_no || ''} (${p.po_no})`, 'vinv', p.id]));
      (await q(() => fetchAll(() => S.sb.from('invoice_requests').select('id,project_no,milestone,amount').eq('status', 'requested')))).forEach(r => out.items.push(['acc', r.project_no, `${L('طلب فاتورة', 'Invoice request')}: ${MILESTONES[r.milestone] || ''} — ${money(r.amount)}`, 'invreq', r.id]));
      const cs = await q(() => fetchAll(() => S.sb.from('collections').select('id,inv_no,project_no,status,owner,due_date').neq('status', 'collected')));
      cs.filter(c => c.status === 'claimed').forEach(c => out.items.push(['acc', c.project_no, `${c.inv_no}: ${L('السيلز حصّل — أكّد', 'sales collected — confirm')}`, 'coll', 'acc']));
      cs.filter(c => c.status === 'open' && (c.owner === 'accounts' || c.due_date < today())).forEach(c => out.items.push(['acc', c.project_no, `${c.inv_no}: ${L('عدّت 30 يوم — الحسابات تحصّلها', 'past 30 days — accounts to collect')}`, 'coll', 'acc'])); }
    if (role === 'sales' || adm) {
      const cs = await q(() => fetchAll(() => S.sb.from('collections').select('*').eq('owner', 'sales').eq('status', 'open')));
      cs.filter(c => (adm || c.sales_id === S.user.id) && c.due_date >= today()).forEach(c => out.items.push(['sales', c.project_no, `${c.inv_no} — ${money(c.amount)}: ${L('لازم تتحصل — فاضل', 'to collect — days left:')} ${daysLeft(c)} ${L('يوم', '')}`, 'coll', 'sales'])); }
    if (isHead('detailing') || isHead('design')) (await q(() => fetchAll(() => S.sb.from('purchase_requests').select('id,pr_no,project_no,dept,source_file').eq('status', 'draft')))).filter(r => isHead(r.dept)).forEach(r => out.items.push(['eng', r.project_no, `${r.pr_no} — ${L('مسودة طلب شراء — راجعها واعمل Release', 'draft purchase request — review and release')}${r.source_file ? ' (' + r.source_file + ')' : ''}`, 'prdraft', r.id]));
    for (const k of ['sales', 'eng', 'pm', 'fab', 'inst', 'proc', 'acc', 'store']) out[k] = out.items.filter(i => i[0] === k).length;
    return out; };
  const ob = openByCode;
  openByCode = async function (it) { const [, , , kind, x] = it;
    if (kind === 'po') { await go(['storekeeper', 'installation'].includes(ME().role) ? 'store_incoming' : 'pdash'); return openPo(x); }
    if (kind === 'resv') return go('store_incoming');
    if (kind === 'vinv') { await go('acc_vendors'); return reviewVendorInvoice(x); }
    if (kind === 'invreq') { await go('acc_invreq'); const { data } = await S.sb.from('invoice_requests').select('*').eq('id', x).single(); return data && openInvReq(data); }
    if (kind === 'coll') return go(x === 'sales' ? 'sales_collect' : 'acc_collect');
    if (kind === 'prdraft') { await go('detail_work'); return editPRDraft(x, () => go(S.page)); }
    return ob(it); };
}
