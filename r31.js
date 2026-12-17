// ======================================================================
//  2.32.0
//   N56 — mail "link to project": every project, including RFQs still being priced (searchable)
//   N59 — supplier price history (every PO price per item / supplier / date)
// ======================================================================

// ---------- N56: all projects + RFQs ----------
let ALLPJ = null, ALLPJ_AT = 0;
async function allProjects(force) {
  if (ALLPJ && !force && Date.now() - ALLPJ_AT < 120000) return ALLPJ;
  const out = new Map();
  (S.projects || []).forEach(p => out.set(p.project_no, { code: p.project_no, name: p.name || '', job: p.job_no || '', kind: 'project' }));
  try {
    const rs = await fetchAll(() => S.sb.from('rfqs').select('pcode,job_no,project_name,status,clients(name)').order('id', { ascending: false }));
    rs.forEach(r => { if (!r.pcode) return; const ex = out.get(r.pcode);
      if (ex) { ex.job = ex.job || r.job_no || ''; if (!ex.name) ex.name = r.project_name || ''; return; }
      out.set(r.pcode, { code: r.pcode, name: r.project_name || '', job: r.job_no || '', client: r.clients?.name || '', kind: 'rfq', status: r.status }); });
  } catch (e) { console.warn('rfqs for mail', e); }
  ALLPJ = [...out.values()].sort((a, b) => String(b.code).localeCompare(String(a.code))); ALLPJ_AT = Date.now(); return ALLPJ;
}
const pjLabel = p => `${p.code}${p.job ? ' · ' + p.job : ''} — ${p.name || ''}${p.kind === 'rfq' ? ' (' + L('تسعير', 'pricing') + ')' : ''}`;
// replace a project <select> with the full list and put a search box in front of it
async function pjSelectUpgrade(sel, chosen) {
  if (!sel || sel.dataset.allpj) return; sel.dataset.allpj = '1';
  const list = await allProjects(), cur = chosen ?? sel.value, first = sel.options[0]?.outerHTML || '<option value=""></option>';
  const paint = q => { const t = String(q || '').trim().toLowerCase();
    sel.innerHTML = first + list.filter(p => !t || `${p.code} ${p.job} ${p.name} ${p.client || ''}`.toLowerCase().includes(t)).slice(0, 400)
      .map(p => `<option value="${esc(p.code)}" ${p.code === cur ? 'selected' : ''}>${esc(pjLabel(p))}</option>`).join(''); };
  paint('');
  const s = document.createElement('input'); s.type = 'search'; s.className = 'pj-q'; s.placeholder = '🔎 ' + L('دوّر على مشروع / جوب / عميل', 'Search project / job / client');
  s.style.cssText = 'max-width:200px;margin-inline-end:4px'; sel.before(s);
  s.oninput = () => { paint(s.value); if (sel.options.length === 2) sel.selectedIndex = 1; };
}
{ const base = mlOpen; mlOpen = async function (m, conv) { const r = await base(m, conv); try { await pjSelectUpgrade($('#mv-pj')); } catch (e) { console.warn(e); } return r; }; }
{ const base = mailOpen; mailOpen = async function (uid) { const r = await base(uid); try { await pjSelectUpgrade($('#mv-pj')); } catch (e) { console.warn(e); } return r; }; }
{ const base = mlSaveAtts; mlSaveAtts = function (src, pj) { const r = base(src, pj); setTimeout(() => { const s = $$('#sa-p').pop(); if (s) pjSelectUpgrade(s, pj).catch(console.warn); }, 0); return r; }; }
// the "guess" from the subject also knows RFQ codes and job numbers
{ const base = pjGuess; window.pjGuessAll = s => { const g = base(s); if (g) return g; const t = String(s || '').toLowerCase();
    return (ALLPJ || []).find(p => (p.job && t.includes(String(p.job).toLowerCase())) || (p.name && p.name.length > 4 && t.includes(p.name.toLowerCase())))?.code || ''; }; }

// ---------- N59: supplier price history ----------
// every PO line price is kept with its supplier and date (server view v_price_history); shown while writing a PO and from the price list
async function priceHistory(code, descr) {
  let q = S.sb.from('v_price_history').select('*').order('po_date', { ascending: false }).limit(60);
  q = code ? q.eq('code', code) : q.ilike('descr', `%${String(descr || '').slice(0, 40)}%`);
  const { data, error } = await q; if (error) throw error; return data || [];
}
function priceHistTable(rows) {
  if (!rows.length) return `<p class="muted">${L('مفيش أسعار سابقة للصنف ده', 'No earlier prices for this item')}</p>`;
  const best = Math.min(...rows.map(r => nz(r.price) || Infinity));
  return `<table class="lines"><thead><tr><th>${L('التاريخ', 'Date')}</th><th>${L('المورد', 'Supplier')}</th><th>PO</th><th>${L('الكمية', 'Qty')}</th><th>${L('الوحدة', 'Unit')}</th><th>${L('السعر', 'Price')}</th><th>${L('السعر / طن', 'Price / t')}</th></tr></thead><tbody>
    ${rows.map(r => `<tr${nz(r.price) === best ? ' style="background:#ecfdf3"' : ''}><td class="num">${esc(String(r.po_date || '').slice(0, 10))}</td><td>${esc(r.supplier || '')}</td><td class="ltr">${esc(r.po_no || '')}</td><td class="num">${fmt(r.qty, 2)}</td><td>${esc(r.unit || '')}</td><td class="num"><b>${m2(r.price)}</b></td><td class="num">${r.price_t ? m2(r.price_t) : ''}</td></tr>`).join('')}</tbody></table>
    <p class="muted" style="font-size:12px">${L('الأخضر = أقل سعر اتدفع', 'Green = the lowest price paid')}</p>`;
}
async function showPriceHistory(code, descr) {
  const m = modal({ wide: true, title: `💲 ${L('أسعار الصنف من الموردين', 'Item prices by supplier')} — ${code || descr || ''}`, body: '<div class="loading">…</div>' });
  const box = (m.el || document).querySelector('.modal-b') || $$('.modal-b').pop();
  try { box.innerHTML = priceHistTable(await priceHistory(code, descr)); } catch (e) { box.innerHTML = ''; fail(e); }
}
// a 💲 button on every line of a purchase-order form (shown when the row's price box gets focus)
document.addEventListener('focusin', e => {
  const inp = e.target; if (!(inp instanceof HTMLInputElement) || inp.type !== 'number') return;
  const tr = inp.closest('tr'), md = inp.closest('.modal'); if (!tr || !md || tr.querySelector('.ph-btn')) return;
  if (!/أمر شراء|Purchase order|purchase order/i.test(md.querySelector('.modal-h h3')?.textContent || '')) return;
  const rowInfo = () => { const c = tr.querySelector('[data-o="code"]')?.textContent?.trim() || '', d = tr.querySelector('[data-o="descr"]')?.textContent?.trim() || [...tr.children].map(td => td.textContent.trim()).filter(t => t && !/^\d+$/.test(t))[0] || ''; return { c, d }; };
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost sm ph-btn'; b.textContent = '💲'; b.title = L('أسعار الصنف السابقة من كل الموردين', 'Earlier prices of this item from every supplier');
  b.onclick = ev => { ev.preventDefault(); const { c, d } = rowInfo(); if (!c && !d) return toast(L('الصنف لسه مالوش كود أو وصف', 'The item has no code or description yet'), true); showPriceHistory(c, d); };
  inp.after(b);
}, true);
// the unit price list: click a row → its history
{ const base = pagePriceList; pagePriceList = async function () { await base();
    const g = $('#pl-g'); if (!g) return;
    g.addEventListener('click', e => { const tr = e.target.closest('tbody tr'); if (!tr) return; const code = tr.querySelector('b.ltr')?.textContent?.trim(); if (code) showPriceHistory(code); });
    $('#page .page-head h1')?.insertAdjacentHTML('afterend', `<span class="muted" style="margin-inline-start:8px">${L('دوس على أي صنف تشوف كل أسعاره من كل الموردين', 'Click an item to see all its prices from every supplier')}</span>`); }; }

// ---------- N58: every table can be grouped (pivot) and exported to Excel ----------
{ const base = grid; grid = function (container, opt) {
    const o = { ...opt }, uv = opt.onView;
    o.onView = rs => { container._rs = rs; if (uv) uv(rs); };
    const r = base(container, o);
    try { gtBar(container, opt.cols); } catch (e) { console.warn('grid bar', e); }
    return r; }; }
const gtTxt = (r, c) => { const v = c.v ? c.v(r) : r[c.key]; if (c.num) return nz(v); const h = c.f ? String(c.f(r) ?? '') : ''; const t = h ? h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : ''; return t || String(v ?? ''); };
function gtBar(container, cols) {
  if (!container || !container.parentNode || container.closest('.modal-b') && !container.closest('.wide')) return;
  let bar = container.previousElementSibling; if (bar && bar.classList?.contains('gt-bar')) { bar._cols = cols; return; }
  bar = document.createElement('div'); bar.className = 'gt-bar'; bar._cols = cols;
  bar.innerHTML = `<button class="btn ghost sm" data-gt="pv">📊 ${L('تجميع', 'Group')}</button><button class="btn ghost sm" data-gt="xl">⬇ Excel</button>`;
  container.before(bar);
  const useCols = () => (bar._cols || []).filter(c => c.label && c.key !== 'x' && c.key !== '_');
  bar.querySelector('[data-gt="xl"]').onclick = () => {
    const cs = useCols(), rs = container._rs || [];
    const aoa = [cs.map(c => c.label), ...rs.map(r => cs.map(c => gtTxt(r, c)))];
    const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Data');
    const t = (document.querySelector('#page .page-head h1')?.textContent || 'RAFCO').replace(/[^\p{L}\p{N} ._()\-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'RAFCO';
    XLSX.writeFile(wb, `${t} ${today()}.xlsx`); };
  bar.querySelector('[data-gt="pv"]').onclick = () => gtPivot(container, useCols());
}
function gtPivot(container, cs) {
  const rs = container._rs || [], dims = cs.filter(c => !c.num), meas = cs.filter(c => c.num);
  if (!dims.length) return toast(L('الجدول ده مافيهوش عمود أجمّع عليه', 'This table has no column to group by'), true);
  const m = modal({ wide: true, title: `📊 ${L('تجميع', 'Group')} — ${rs.length} ${L('سجل', 'rows')}`, body: `<div class="filters"><div><label>${L('جمّع حسب', 'Group by')}</label><select id="pv-d">${dims.map((c, i) => `<option value="${i}">${esc(c.label)}</option>`).join('')}</select></div>
    <div><label>${L('وبعدين حسب (اختياري)', 'Then by (optional)')}</label><select id="pv-d2"><option value="">—</option>${dims.map((c, i) => `<option value="${i}">${esc(c.label)}</option>`).join('')}</select></div></div><div id="pv-o"></div>`,
    foot: `<button class="btn ghost" id="pv-x">⬇ Excel</button>` });
  let last = [];
  const draw = () => { const d = dims[+$('#pv-d', m.el).value], d2v = $('#pv-d2', m.el).value, d2 = d2v === '' ? null : dims[+d2v];
    const g = new Map(); rs.forEach(r => { const k = gtTxt(r, d) || '—', k2 = d2 ? (gtTxt(r, d2) || '—') : ''; const id = k + '\u0001' + k2;
      if (!g.has(id)) g.set(id, { k, k2, n: 0, s: meas.map(() => 0) }); const x = g.get(id); x.n++; meas.forEach((c, i) => x.s[i] += nz(gtTxt(r, c))); });
    last = [...g.values()].sort((a, b) => (b.s[0] ?? b.n) - (a.s[0] ?? a.n));
    const tot = meas.map((c, i) => last.reduce((a, x) => a + x.s[i], 0));
    $('#pv-o', m.el).innerHTML = `<div class="tbl-wrap"><table class="lines"><thead><tr><th>${esc(d.label)}</th>${d2 ? `<th>${esc(d2.label)}</th>` : ''}<th>${L('العدد', 'Count')}</th>${meas.map(c => `<th>${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${last.map(x => `<tr><td>${esc(x.k)}</td>${d2 ? `<td>${esc(x.k2)}</td>` : ''}<td class="num">${x.n}</td>${x.s.map(v => `<td class="num">${fmt(v)}</td>`).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td${d2 ? ' colspan="2"' : ''}>${L('الإجمالي', 'Total')}</td><td class="num">${rs.length}</td>${tot.map(v => `<td class="num">${fmt(v)}</td>`).join('')}</tr></tfoot></table></div>`; };
  $('#pv-d', m.el).onchange = draw; $('#pv-d2', m.el).onchange = draw; draw();
  $('#pv-x', m.el).onclick = () => { const d = dims[+$('#pv-d', m.el).value], d2v = $('#pv-d2', m.el).value, d2 = d2v === '' ? null : dims[+d2v];
    const aoa = [[d.label, ...(d2 ? [d2.label] : []), L('العدد', 'Count'), ...meas.map(c => c.label)], ...last.map(x => [x.k, ...(d2 ? [x.k2] : []), x.n, ...x.s])];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Pivot'); XLSX.writeFile(wb, `Pivot ${today()}.xlsx`); };
}
