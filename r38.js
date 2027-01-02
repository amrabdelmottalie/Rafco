// RAFCO ERP 2.37 — round 38: RAFCO-Frame Office Engine 1.0.2 — nesting-aware design (N105)
// The design-time nesting belongs to the DESIGN only (least steel to buy). It is not sent to purchasing, PRs, material requests or
// the ERP nesting runs, and pricing stays on the design weights (his decision 2026-12-20).

// ---------- 1. fields (all optional, switched on when the engine reports 1.0.2) ----------
RF75_SEC.nest = { ar: 'النستنج في التصميم (أقل حديد يتشرى)', en: 'Nesting in the design (least steel to buy)' };
RF75_F.push(
  { key: 'nesting', v: '1.0.2', sec: 'nest', ar: 'صمّم وانت واخد النستنج في اعتبارك', en: 'Design with nesting', kind: 'l:Yes,No', default: 'Yes', hint: L('بعد التصميم المحرك بيعمل نستنج للألواح ويعدّل القطاعات / الوصلات عشان يقل الحديد المشترى — كل قواعد رافكو زي ما هي', 'After the design the engine nests the plates and adjusts sections / splices so less steel is bought — RAFCO rules unchanged') },
  { key: 'nest_stock', v: '1.0.2', sec: 'nest', ar: 'مقاسات الألواح (عرض × طول مم)', en: 'Stock plate sizes (w × l mm)', kind: 't', default: '1500x6000, 2000x6000, 1500x12000, 2000x12000', hint: L('من مقاسات نستنج البرنامج — تقدر تعدلها. لتخانة معينة: 10:1500x6000', 'From the ERP nesting sizes — editable. For one thickness: 10:1500x6000') },
  { key: 'nest_gap', v: '1.0.2', sec: 'nest', ar: 'المسافة بين القطع', en: 'Cutting gap', unit: 'mm', kind: 'n', default: 10 },
  { key: 'nest_margin', v: '1.0.2', sec: 'nest', ar: 'هامش حرف اللوح', en: 'Sheet edge margin', unit: 'mm', kind: 'n', default: 5, hint: L('الطول المفيد = طول اللوح − 2 × الهامش', 'Usable length = sheet − 2 × margin') },
  { key: 'nest_end', v: '1.0.2', sec: 'nest', ar: 'زيادة طرف القطعة (للإند بليت)', en: 'End allowance per piece end', unit: 'mm', kind: 'n', default: 20 },
  { key: 'nest_remnants', v: '1.0.2', sec: 'nest', ar: 'البواقي المتاحة في المخزن', en: 'Remnants in stock', kind: 't', default: '', hint: '10x1500x3000 S355 R-12; 12x2000x2500 S275 R-15' });
{ const base = rfVis; rfVis = function (scope, get) { base(scope, get);
    const off = /^n/i.test(String(get('nesting') || ''));
    $$('.ef[data-k]', scope).forEach(d => { if (/^nest_/.test(d.dataset.k) && off) d.style.display = 'none'; }); }; }

// ERP data for the defaults: plate sizes = the latest ERP nesting run's stock, remnants = plate remnants in stock
async function rf102Defaults() {
  if (S._rf102d && Date.now() - S._rf102d.at < 300000) return S._rf102d;
  let stock = '', rems = '';
  try { const { data } = await S.sb.from('nest_runs').select('settings').eq('kind', 'plates').order('id', { ascending: false }).limit(20);
    const st = (data || []).map(r => r.settings?.stock).find(x => Array.isArray(x) && x.length);
    if (st) stock = st.map(x => `${x.t ? x.t + ':' : ''}${nz(x.w)}x${nz(x.l)}`).join(', '); } catch (e) { /* */ }
  try { const rs = await fetchAll(() => S.sb.from('remnants').select('code,thk,width_mm,length_mm,grade,status').eq('status', 'in_stock'));
    rems = rs.filter(r => nz(r.thk) && nz(r.width_mm) && nz(r.length_mm)).map(r => `${nz(r.thk)}x${nz(r.width_mm)}x${nz(r.length_mm)}${r.grade ? ' ' + String(r.grade).replace(/\s+/g, '') : ''}${r.code ? ' ' + String(r.code).replace(/\s+/g, '') : ''}`).join('; '); } catch (e) { /* */ }
  return (S._rf102d = { stock, rems, at: Date.now() });
}
// fill the empty stock / remnants boxes from the ERP (always editable by hand; a value already typed is kept)
{ const base = rfTab; rfTab = async function (el, ctx) { await base(el, ctx); if (!rfHas('1.0.2')) return;
    try { const d = await rf102Defaults(), root = $('.rf', el) || el, R = ctx.est().inputs?._rframe || {}, saved = R.fields || {};
      const fill = (k, v) => { const inp = $(`[data-rf="${k}"]`, root); if (!inp || !v) return;
        const def = (RF75_F.find(f => f.key === k) || {}).default || '';
        if (saved[k] != null && String(saved[k]).trim() !== '' && String(saved[k]).trim() !== String(def)) return;   // the engineer's own value wins
        if (!inp.value.trim() || inp.value.trim() === String(def)) { inp.value = v; inp.title = L('من البرنامج — تقدر تعدله', 'From the ERP — editable'); inp.dispatchEvent(new Event('input', { bubbles: true })); } };
      fill('nest_stock', d.stock); fill('nest_remnants', d.rems); } catch (e) { console.warn('rf102 defaults', e); } }; }

// ---------- 2. result: the nesting card(s) ----------
Object.assign(RF_KIND, { nesting: L('خطة النستنج والقص (من التصميم)', 'Nesting / cutting plan (design)') });
// pieces as long as the sheet itself, left out by less than half a millimetre of rounding (RAFCO-Frame 1.0.11.25: 6000.01 mm on 6000): not a fault of the design, but the steel to buy lacks them
function rf102Round(N) {
  const U = N.unplaced || [], m = 2 * nz(N.margin), S = (N.stock || []).map(x => { const a = String(x).match(/^(?:([\d.]+):)?([\d.]+)x([\d.]+)$/i); return a && { t: a[1] ? +a[1] : null, w: +a[2] - m, l: +a[3] - m }; }).filter(Boolean);
  const fit = u => S.some(s => (s.t == null || s.t === nz(u.t)) && ((u.h <= s.l + 0.5 && u.w <= s.w + 0.5) || (u.h <= s.w + 0.5 && u.w <= s.l + 0.5)));
  if (!U.length || !S.length || !U.every(fit)) return '';
  const kg = U.reduce((a, u) => a + nz(u.t) * nz(u.w) * nz(u.h) * 7.85e-6, 0), by = {}; U.forEach(u => { const k = `${u.t}×${fmt(u.w)}×${fmt(u.h)}`; by[k] = (by[k] || 0) + 1; });
  return `<div class="msg wait" data-rf102-round>${L(`${U.length} قطعة طولها قد طول اللوح بالظبط، وRAFCO-Frame سابهم برة بسبب فرق تقريب أقل من نص ملي. ده مش عيب في التصميم، بس "الحديد المشترى" فوق ناقصه القطع دي (حوالي ${fmt(kg / 1000, 2)} طن) لحد ما RAFCO-Frame يتصلح.`, `${U.length} pieces are exactly as long as the sheet, and RAFCO-Frame left them out over less than half a millimetre of rounding. The design is not at fault, but "Plate steel to buy" above lacks them (about ${fmt(kg / 1000, 2)} t) until RAFCO-Frame is corrected.`)} <bdi class="ltr">${esc(Object.entries(by).map(([k, n]) => `${n} × (${k})`).join(', '))}</bdi></div>`;
}
const rfT = (n, d = 0) => fmt(nz(n) / 1000, d || 2);
function rf102Card(N, ctx, jobId, bi, title) {
  if (!N || N.on === false) return '';
  const b4 = N.before || null, ch = N.changes || [], bars = N.bars || null;
  const pct = v => `${fmt(nz(v), 1)}%`;
  const kpi = (lbl, v, cls = '') => `<div class="rf102-k ${cls}"><div class="muted">${lbl}</div><b class="num">${v}</b></div>`;
  return `<div class="panel wide rf75-card rf102" data-rf102="${bi ?? ''}"><h4>✂ ${L('النستنج في التصميم', 'Nesting in the design')}${title ? ' — ' + esc(title) : ''}${N.edited ? ` <span class="pill wait">${L('اتعدل على شاشة النستنج', 'Edited on the nesting screen')}</span>` : ''}</h4>
    <div class="rf102-kpis">
      ${kpi(L('الحديد المشترى (ألواح)', 'Plate steel to buy'), rfT(N.bought_kg) + ' t')}
      ${kpi(L('وزن القطع', 'Parts weight'), rfT(N.parts_kg) + ' t')}
      ${kpi(L('الهالك', 'Waste'), `${rfT(N.waste_kg)} t — ${pct(N.waste_pct)}`, nz(N.waste_pct) > 15 ? 'neg' : 'pos')}
      ${kpi(L('عدد الألواح', 'Sheets'), fmt(N.n_sheets || (N.sheets || []).length))}
      ${b4 ? kpi(L('اتوفر من الحديد المشترى', 'Steel to buy saved'), `${rfT(N.saved_bought_kg ?? (nz(b4.bought_kg) - nz(N.bought_kg)))} t`, 'pos') : ''}
      ${b4 && nz(N.added_parts_kg) ? kpi(L('زيادة في وزن القطع', 'Added parts weight'), `${rfT(N.added_parts_kg)} t`) : ''}
    </div>
    ${b4 ? `<div class="muted">${L('قبل النستنج', 'Before nesting')}: ${rfT(b4.bought_kg)} t ${L('مشترى', 'bought')} · ${L('هالك', 'waste')} ${pct(b4.waste_pct)} · ${fmt(b4.sheets)} ${L('لوح', 'sheets')}</div>` : ''}
    ${rf75T([L('التخانة', 'Thk'), L('الجريد', 'Grade'), L('ألواح', 'Sheets'), L('مشترى t', 'Bought t'), L('قطع t', 'Parts t'), L('هالك', 'Waste'), L('ما دخلتش', 'Unplaced')],
      (N.rows || []).map(r => `<tr><td class="num">${fmt(r.t)} mm</td><td>${esc(r.grade || '')}</td><td class="num">${fmt(r.sheets)}</td><td class="num">${rfT(r.bought_kg)}</td><td class="num">${rfT(r.parts_kg)}</td><td class="num ${nz(r.waste_pct) > 15 ? 'neg' : ''}">${pct(r.waste_pct)}</td><td class="num ${nz(r.unplaced) ? 'neg' : ''}">${fmt(r.unplaced || 0)}</td></tr>`))}
    ${rf102Round(N)}${(N.unplaced || []).length && !rf102Round(N) ? `<div class="msg err">⚠ ${L('قطع مش داخلة في أي لوح', 'Pieces that fit no sheet')}: ${esc(N.unplaced.slice(0, 12).map(u => `${u.mark} (${u.t}×${fmt(u.w)}×${fmt(u.h)})`).join('، '))}${N.unplaced.length > 12 ? ' …' : ''}</div>` : ''}
    ${ch.length ? `<details open><summary><b>🔧 ${L('التعديلات اللي المحرك عملها في التصميم عشان يقلل الهالك', 'What the engine changed in the design to cut the waste')} (${ch.length})</b></summary>
      ${rf75T([L('الفريم', 'Frame'), L('العضو', 'Member'), L('القطعة', 'Piece'), L('التعديل', 'Change'), L('من', 'From'), L('إلى', 'To'), L('المشترى', 'Bought'), L('القطع', 'Parts')],
        ch.map(c => `<tr><td>${esc(c.frame ?? '')}</td><td>${esc(c.member ?? '')}</td><td>${esc(c.piece ?? '')}</td><td>${esc(c.what ?? '')}</td><td class="ltr">${esc(c.frm ?? '')}</td><td class="ltr"><b>${esc(c.to ?? '')}</b></td><td class="num">${c.bought_kg != null ? fmt(c.bought_kg) + ' kg' : ''}</td><td class="num">${c.parts_kg != null ? fmt(c.parts_kg) + ' kg' : ''}</td></tr>`))}</details>` : ''}
    ${bars && (bars.rows || []).length ? `<details><summary><b>📏 ${L('القطاعات الهوت رولد', 'Hot rolled bars')}</b> — ${rfT(bars.bought_kg)} t ${L('مشترى', 'bought')} · ${L('هالك', 'waste')} ${pct(bars.waste_pct)}</summary>
      ${rf75T([L('القطاع', 'Section'), L('عدد العيدان', 'Bars'), L('الأطوال', 'Lengths'), L('مشترى t', 'Bought t'), L('قطع t', 'Parts t'), L('هالك', 'Waste')],
        bars.rows.map(r => `<tr><td class="ltr">${esc(r.section || '')}</td><td class="num">${fmt(r.bars)}</td><td class="ltr">${esc(Array.isArray(r.lengths) ? r.lengths.join(', ') : (r.lengths ?? ''))}</td><td class="num">${rfT(r.bought_kg)}</td><td class="num">${rfT(r.parts_kg)}</td><td class="num">${pct(r.waste_pct)}</td></tr>`))}</details>` : ''}
    ${(N.advice || []).length ? `<details><summary>💡 ${L('اقتراحات', 'Advice')} (${N.advice.length})</summary><ul class="ltr">${N.advice.slice(0, 30).map(a => `<li>${esc(a)}</li>`).join('')}</ul></details>` : ''}
    ${(N.rem_used || []).length ? `<div class="muted">♻ ${L('بواقي اتستخدمت', 'Remnants used')}: ${esc(N.rem_used.map(r => typeof r === 'string' ? r : (r.rem || r.code || '')).join('، '))}</div>` : ''}
    <div class="muted">${L('النستنج ده للتصميم بس (أقل حديد يتشرى) — مش بيروح للمشتريات ولا طلبات الصرف، والتسعير على أوزان التصميم زي ما هو.', 'This nesting is for the design only (least steel to buy) — it does not go to purchasing or material requests; pricing stays on the design weights.')}</div>
    ${jobId ? `<button class="btn ghost sm" data-rf102o="${bi ?? ''}" style="margin-top:6px">✂ ${L('افتح شاشة النستنج', 'Open the nesting screen')}</button>` : ''}</div>`;
}
function rf102Screen(root, ctx, jobId, bi) {
  const url = `${RF_URL()}/nesting?job=${encodeURIComponent(jobId)}${bi != null && bi !== '' ? '&building=' + encodeURIComponent(bi) : ''}`;
  const m = modal({ wide: true, title: `✂ ${L('النستنج — RAFCO-Frame', 'Nesting — RAFCO-Frame')}`, body: `<iframe class="rf-pv" id="rf102-f" src="${esc(url)}"></iframe>
    <div class="muted" style="margin-top:4px">${L('غيّر المقاسات / البواقي واعمل نستنج تاني — التصميم مش بيتعاد. "حفظ" بيحدّث ملفات خطة القص والنتيجة هنا.', 'Change sizes / remnants and re-nest — the design is not run again. "Save" updates the cutting-plan files and the result here.')}</div>` });
  m.el.classList.add('rf-pv-modal');
  const f = $('#rf102-f', m.el); let saved = false;
  const lis = ev => { if (ev.source !== f.contentWindow) return; const d = ev.data || {}; if (d.type !== 'rafco-frame-nesting') return;
    let o = ''; try { o = new URL(RF_URL()).origin; } catch (e) { /* */ } if (o && ev.origin !== o) return;
    saved = true; rf102Store(root, ctx, String(d.job || jobId), d.building, d.nesting); };
  window.addEventListener('message', lis);
  const obs = new MutationObserver(() => { if (!document.body.contains(f)) { window.removeEventListener('message', lis); obs.disconnect(); if (!saved) rf102Refresh(root, ctx, jobId); } }); obs.observe(document.body, { childList: true, subtree: true });
}
// the engineer saved on the nesting screen → keep it with the estimation (replaces the earlier one) and show it
function rf102Store(root, ctx, jobId, bi, N) {
  if (!N) return rf102Refresh(root, ctx, jobId);
  const R = ctx.est().inputs?._rframe || {}, all = { ...(R.nesting || {}) }; all[bi != null && bi !== '' ? 'b' + bi : 'main'] = { ...N, job: jobId, at: new Date().toISOString() };
  if (ctx.ed !== false) rf75Save(ctx, { nesting: all });
  toast(L('النستنج الجديد اتحفظ على الاستيميشن ✔', 'The new nesting is saved on the estimation ✔'));
  rf102Refresh(root, ctx, jobId);
}
async function rf102Refresh(root, ctx, jobId) { try { const j = await rfGet('/jobs/' + jobId); if (j?.status === 'done') rfResult(root, ctx, j); } catch (e) { /* engine off — the stored copy stays */ } }
{ const base = rfResult; rfResult = function (root, ctx, j) { base(root, ctx, j); try {
    const out = $('#rf-out', root); if (!out || !j?.result) return; const res = j.result, s = res.summary || {};
    const R = ctx.est().inputs?._rframe || {}, kept = R.nesting || {};
    const pick = (N, key) => { const k = kept[key]; return k && String(k.job) === String(j.id) && (!N || !N.edited || new Date(k.at) > new Date(N.at || 0)) ? k : N; };
    const cards = []; const main = pick(s.nesting, 'main'); if (main) cards.push(rf102Card(main, ctx, j.id, '', ''));
    (res.buildings || []).forEach((b, i) => { const N = pick(b?.nesting || b?.summary?.nesting, 'b' + i); if (N) cards.push(rf102Card(N, ctx, j.id, i, b.name || b.tag || `${L('مبنى', 'Building')} ${i + 1}`)); });
    if (!cards.length) return;
    const anchor = $$('.panel.wide', out).find(p => /التسعير|Pricing/.test(p.querySelector('h4')?.textContent || ''));
    anchor ? anchor.insertAdjacentHTML('beforebegin', cards.join('')) : out.insertAdjacentHTML('afterbegin', cards.join(''));
    $$('[data-rf102o]', out).forEach(b => b.onclick = () => rf102Screen(root, ctx, j.id, b.dataset.rf102o));
  } catch (e) { console.warn('rf102 card', e); } }; }
