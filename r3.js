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
  if (opt.bytes) return window.desktop.pdfBytes();   // 1.6.0 shell: the PDF as bytes (uploaded by the app)
  if (opt.print) return window.desktop.print();
  const r = await window.desktop.pdf(String(name).replace(/[\\/:*?"<>|]+/g, '_'));
  if (r) toast(L('تم حفظ PDF', 'PDF saved'));
  return r;
}
// every letterhead document (PR, PO, nesting, statements, payment sheet, tax invoice…) goes through the page layout
printDoc = (inner, name, opt = {}) => printPages(inner, name, opt);

// delivery note on the letterhead

// store voucher (سند إضافة / صرف) — Arabic, on the letterhead, sent to the printer

// ======================================================================
//  2. Purchase requests: automatic weights for every plate / profile (note 7), RAFCO stock hints (12),
//     drafts that are edited before release (8), site / erection requests (13)
// ======================================================================
Object.assign(PRC, { equipment: { ar: 'معدات', en: 'Equipment', ico: '🏗', tag: 'Equipment' }, tools: { ar: 'عِدد وأدوات', en: 'Tools', ico: '🛠', tag: 'Tools' },
  material: { ar: 'ماتيريال ناقصة', en: 'Missing material', ico: '📦', tag: 'Material' } });
// what the person typed → the store's item (type / grade / thk mm / size / length m) so the weight always comes out
// size suggestions per profile type, from the section weights table
// RAFCO stock (project 1001) → hints while the request is written
// replaced later — see the newer version
// replaced later — see the newer version
// save / update a request (draft or released) + reservations of RAFCO stock
// open a saved request (draft) back in the form
// chooser: design / detailing get the 5 sheets; the site (installation) also gets equipment, tools and missing material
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
// purchase requests raised by the department: drafts can be edited / released / cancelled

// ---------- archives: ZIP (and ZIP inside ZIP) / RAR ----------

// ---------- nesting from the detailing files ----------
const NZ = { plates: { gap: 10, margin: 10, grade: 'S275', stock: [{ t: '', w: 1500, l: 6000 }, { t: '', w: 2000, l: 6000 }, { t: '', w: 1250, l: 2500 }] },
  bars: { kerf: 3, stocks: '12000, 6000', splice: false, spliceType: 'v', minSeg: 1000, grade: 'S275' } };
// the nesting result becomes a DRAFT purchase request that opens for editing; it reaches procurement only on Release

// ======================================================================
//  4. Fabrication & erection: who worked on every piece in every stage and for how many hours (notes 5, 6)
// ======================================================================
{ const i = FAB_ST.findIndex(x => x[0] === 'st_deliv'); if (i >= 0) FAB_ST.splice(i, 1); const b = FAB_ST.find(x => x[0] === 'st_blast'); if (b) b[2] = 'ساند بلاست'; }      // stages: fabrication, welding, sand blasting, painting → ready for shipping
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
var peopleList;   // replaced later — see the newer version
// the workers dialog: one or more people per role, hours each
// replaced later — see the newer version
// set a stage on a set of items; "yes" records the workers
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
  const asm = items.filter(i => i.kind === 'assembly').sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0)), parts = items.filter(i => i.kind === 'part');   // 2.36 (N103): priority pieces first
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
      <button class="btn green sm" data-sv="yes">✔ ${L('خلصت — مين اشتغل', 'Done — who worked')}</button><button class="btn ghost sm" data-sv="no">— No</button><button class="btn red sm" data-sv="hold">⏸ Hold</button><button class="btn ghost sm" data-sv="na" title="${L('القطعة دي مش هتعدي على المرحلة دي — هتروح للي بعدها على طول', 'These pieces skip this stage')}">🚫 ${L('إلغاء المرحلة (لا ينطبق)', 'Cancel stage (N/A)')}</button><button class="btn ghost sm" id="fw-naall" title="${L('بيلغي كل المراحل اللي لسه ما اتعملتش (لحام / ساند بلاست / دهان) مرة واحدة — والـ QC بيأكد الإلغاء في فحص ما قبل الشحن', 'Cancels every stage not done yet (welding / blasting / painting) at once — QC confirms it in the before-shipping check')}">🚫 ${L('إلغاء كل المراحل الباقية', 'Cancel all remaining stages')}</button>
      <label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث بالمارك', 'Search mark')}"><div class="grow"></div>
      <button class="btn green sm" id="fw-ship">🚚 Ready for shipping</button></div>` : ''}
    <div class="tbl-wrap"><table class="grid fab-t"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Main part')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th>${FAB_ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}<th>⏱ ${L('ساعات', 'Hours')}</th><th>${L('الحالة', 'Status')}</th></tr></thead><tbody>
    ${asm.map(i => `<tr data-iid="${i.id}" data-m="${esc(i.mark.toLowerCase())}" class="${i.ready_ship ? 'done-row' : ''}"><td>${can2 && !i.ready_ship ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}${phases.length > 1 ? ` <span class="pill gray">P${i.phase || 1}</span>` : ''}${i.rev_flag ? ` <span class="pill out" title="${esc(i.rev_flag)}">⚠ ${esc(i.rev_flag)}</span>` : ''}${i.priority ? ` <span class="pill prio" title="${esc((i.priority_by || '') + ' ' + String(i.priority_at || '').slice(0, 10) + (i.priority_note ? ' — ' + i.priority_note : ''))}">🔺 ${L('أولوية', 'Priority')}</span>` : ''}${i.ops_cancel?.stages?.length ? ` <span class="pill gray" title="${esc(L('اتلغت', 'Cancelled') + ': ' + i.ops_cancel.stages.map(STAGE_LBL).join('، '))}">🚫 ${i.ops_cancel.stages.length}</span>` : ''}</td>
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
  $('#fw-naall', B)?.addEventListener('click', async () => { const ids = $$('input[data-id]:checked', B).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد قطع', 'Select pieces'), true);
    const sel = asm.filter(i => ids.includes(i.id)), rest = FAB_ST.map(x => x[0]).filter(k => k !== 'st_fab'), todo = sel.map(i => ({ i, ks: rest.filter(k => i[k] !== 'yes' && i[k] !== 'na') })).filter(x => x.ks.length);
    if (!todo.length) return toast(L('مفيش مراحل باقية تتلغي للقطع دي', 'No remaining stages to cancel for these pieces'), true);
    const lst = [...new Set(todo.flatMap(x => x.ks))].map(STAGE_LBL).join('، ');
    if (!(await confirmBox(`🚫 ${L('إلغاء المراحل الباقية', 'Cancel the remaining stages')} (${lst}) ${L('لـ', 'for')} ${todo.length} ${L('قطعة؟ الـ QC هيأكد الإلغاء في فحص ما قبل الشحن.', 'pieces? QC confirms the cancellation in the before-shipping check.')}`))) return;
    try { for (const k of rest) { const its = todo.filter(x => x.ks.includes(k)).map(x => x.i); if (its.length) await setStage({ items: its, stage: k, val: 'na', dept: 'fabrication', pno }); }
      await logEvent({ pcode: pno }, 'note', `🚫 ${L('اتلغت المراحل الباقية', 'Remaining stages cancelled')} (${lst}) — ${todo.length} ${L('قطعة', 'pcs')} — ${myName()}`); again(); } catch (e) { fail(e); } });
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

// ---------- store: purchase orders on the way + transfers from RAFCO stock ----------
PAGES.store_incoming = { t: 'أوامر شراء في الطريق', ico: '📦', r: () => pageStoreIncoming(), g: 'store' };

// ---------- accounts: supplier invoices to check against the PO and the delivery note (note 14) ----------
var reviewVendorInvoice;   // replaced later — see the newer version

// ---------- custody (العهد) in the store ----------
// replaced later — see the newer version
// replaced later — see the newer version
PAGES.store_custody = { t: 'العُهد', ico: '🧰', r: () => pageCustody(), g: 'store' };

// ======================================================================
//  6. Invoice requests from the PM (note 15) → accounts issues the tax invoice → sales has 30 days to collect,
//     then accounts collects (note 16); performance in HR
// ======================================================================
const MILESTONES = { design: L('بعد اعتماد التصميم', 'Design approval'), supply: L('عند التوريد', 'Supply / delivery'), fabrication: L('التصنيع', 'Fabrication'), erection: L('عند التركيب', 'Erection'), handover: L('التسليم النهائي', 'Final handover'), advance: L('دفعة مقدمة', 'Advance payment'), other: L('أخرى', 'Other') };
{ const base = openProject; openProject = async function (code, tab) {
    await base(code, tab === 'inv' ? 'design' : tab);
    const bar = $('.stage-tabs'); if (!bar || $('[data-st="inv"]', bar)) return;
    bar.insertAdjacentHTML('beforeend', `<a data-st="inv"><div class="t">🧾 ${L('طلب فاتورة / مستخلص', 'Invoice request')}</div></a>`);
    const a = $('[data-st="inv"]', bar), others = $$('a', bar).filter(x => x !== a);
    a.onclick = async () => { $$('a', bar).forEach(x => x.classList.toggle('active', x === a)); invoiceReqTab($('#pj-body'), code); };
    others.forEach(x => x.addEventListener('click', () => a.classList.remove('active')));
    if (tab === 'inv') a.onclick(); }; }
// accounts: invoice requests → a draft tax invoice to review and post
var openInvReq;   // replaced later — see the newer version
// every posted customer invoice gets a 30-day collection with the sales person of the project
window.onInvoicePosted = async function (mv) {
  try {
    await S.sb.from('invoice_requests').update({ status: 'issued', decided_by_name: ME().full_name || null, decided_at: new Date().toISOString() }).eq('move_id', mv.id);
    const { data: ex } = await S.sb.from('collections').select('id').eq('move_id', mv.id).maybeSingle(); if (ex) return;
    const { data: pj } = mv.project_no ? await S.sb.from('projects').select('*').eq('project_no', mv.project_no).maybeSingle() : { data: null };
    const { data: rf } = pj?.rfq_id ? await S.sb.from('rfqs').select('created_by,created_by_name').eq('id', pj.rfq_id).maybeSingle() : { data: null };
    const d = new Date(mv.move_date || today()), due = new Date(d); due.setDate(due.getDate() + 30);
    const ptn = (window.ACC?.partners || []).find(x => x.id === mv.partner_id)?.name || null;
    await S.sb.from('collections').insert({ move_id: mv.id, inv_no: mv.name, project_no: mv.project_no, partner_name: ptn, inv_date: d.toYMD(), amount: Math.round((nz(mv.amount_total) - nz(mv.retention) - nz(mv.advance)) * 100) / 100,
      due_date: due.toYMD(), sales_id: rf?.created_by || null, sales_name: rf?.created_by_name || null, owner: rf?.created_by ? 'sales' : 'accounts', status: 'open' });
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
const dayList = (f, t) => { const out = []; for (let d = new Date(f); d <= new Date(t); d.setDate(d.getDate() + 1)) out.push(d.toYMD()); return out; };
async function pageProdDash(dept = 'fabrication') {
  const F = (S._pd = S._pd || {})[dept] = S._pd[dept] || { from: (d => { d.setDate(d.getDate() - 29); return d.toYMD(); })(new Date()), to: today(), p: '', role: '' };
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
  $$('[data-rg]').forEach(b => b.onclick = () => { const d = new Date(); F.to = today(); if (b.dataset.rg === 'm') F.from = today().slice(0, 8) + '01'; else if (b.dataset.rg === 'y') F.from = today().slice(0, 5) + '01-01'; else { d.setDate(d.getDate() - Number(b.dataset.rg) + 1); F.from = d.toYMD(); } re(); });
}
PAGES.fab_dash = { t: 'لوحة التصنيع', ico: '📊', r: () => pageProdDash('fabrication'), g: 'fab' };
PAGES.inst_dash = { t: 'لوحة التركيب', ico: '📊', r: () => pageProdDash('installation'), g: 'inst' };
if (PAGES.pm_output) PAGES.pm_output.r = () => pageProdDash('fabrication');
delete PAGES.fab_daily; delete PAGES.inst_daily;

// ---------- HR: what every department and every person produced ----------
PAGES.hr_perf = { t: 'أداء الموظفين', ico: '📈', r: () => pageHrPerf(), g: 'hr' };

// ======================================================================
//  8. Menus, inbox, labels
// ======================================================================
delete PAGES.nesting; delete PAGES.design; delete PAGES.detailing;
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
