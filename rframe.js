// 2.22.0: RAFCO-Frame design inside Estimation (beside Data / Pricing / BOQ). No AI.
// The design runs in the RAFCO-Frame Engine on the estimator's own PC (http://127.0.0.1:8765), started from start_engine.bat.
// It designs the frames and connections, fills the estimation cells (weights → pricing), and issues the proposal drawings
// (full with sections + client copy without sections, PDF + DXF) and the calculation note on RAFCO letterhead.
const RF_URL = () => (localStorage.getItem('rf_engine') || 'http://127.0.0.1:8765').replace(/\/$/, '');
let RF_FIELDS = null;
async function rfGet(p) { const r = await fetch(RF_URL() + p, { cache: 'no-store' }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || ('Engine ' + r.status));
  // "design_data" is the drawing data file of AutoCAD. The zip for the Tekla station has a kind of its own, whatever the engine calls it, so that the two are never mixed up
  if (Array.isArray(j.result?.files)) j.result.files.forEach(f => { if (/design-data[^/]*\.zip$/i.test(f.name || '')) f.kind = 'tekla_data'; }); return j; }
async function rfPost(p, body) { const r = await fetch(RF_URL() + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || ('Engine ' + r.status)); return j; }
async function rfBlob(job, name) { const r = await fetch(RF_URL() + `/jobs/${job}/files/${encodeURIComponent(name)}`, { cache: 'no-store' }); if (!r.ok) throw new Error(name + ': ' + r.status); return r.blob(); }
const RF_KIND = { drawings_client: L('رسومات البروبوزال — نسخة العميل (من غير سيكشنز)', 'Proposal drawings — client copy (no sections)'), drawings_full: L('رسومات البروبوزال — كاملة بالسيكشنز والتفاصيل (داخلي)', 'Proposal drawings — full, with sections and details (internal)'), calcnote: L('الكالكوليشن نوت', 'Calculation note'), results: L('ملف النتايج Excel', 'Results workbook'), tekla_data: L('بيانات التصميم لمحطة Tekla', 'Design data for the Tekla station') };

// ctx: { r, est() → current estimation row, eng, ed, blds, setCell(a1, v), save(quiet), markDirty(), redraw() }
async function rfTab(el, ctx) {
  // 2.23.1: design also runs on an APPROVED estimation (to review weights and drawings); only "apply to pricing" stays locked until a new revision
  const est = ctx.est(), R = (est.inputs || {})._rframe || {}, ro = !ctx.ed;
  el.innerHTML = `<div class="rf"><div id="rf-eng" class="muted">${L('بيدوّر على محرك RAFCO-Frame على الجهاز…', 'Looking for the RAFCO-Frame Engine on this PC…')}</div><div id="rf-form"></div><div id="rf-run"></div><div id="rf-out"></div></div>`;
  let health = null;
  try { health = await rfGet('/health'); if (!RF_FIELDS) RF_FIELDS = await rfGet('/fields'); } catch (e) { health = null; }
  const engBox = $('#rf-eng', el);
  if (!health) {
    engBox.className = 'ai-box';
    engBox.innerHTML = `<b>⚠ ${L('محرك RAFCO-Frame مش شغال على الجهاز ده', 'The RAFCO-Frame Engine is not running on this PC')}</b>
      <div style="margin-top:4px">${L('شغّل start_engine.bat من فولدر RAFCO-Frame Engine وسيب الشباك مفتوح، وبعدين اضغط "حاول تاني". التصميم بيشتغل على جهازك من غير إنترنت ومن غير AI.', 'Run start_engine.bat from the RAFCO-Frame Engine folder, keep its window open, then press Retry. The design runs on your PC, offline, with no AI.')}</div>
      <button class="btn ghost sm" id="rf-retry" style="margin-top:6px">↻ ${L('حاول تاني', 'Retry')}</button>`;
    $('#rf-retry', el).onclick = () => rfTab(el, ctx);
    if (R.summary) rfShowSaved(el, ctx, R);
    return;
  }
  engBox.innerHTML = `<span class="pill in">● ${L('المحرك شغال', 'Engine running')} v${esc(health.version)}</span>${R.at ? ` <span class="muted">${L('آخر تصميم', 'Last design')}: ${esc(new Date(R.at).toLocaleString())}</span>` : ''}${R.applied_at ? ` <span class="pill">${L('اتطبق على التسعير', 'Applied to pricing')} ${esc(new Date(R.applied_at).toLocaleDateString())}</span>` : ''}`;
  if (est.status === 'approved' && ctx.ed) engBox.insertAdjacentHTML('beforeend', ` <span class="pill">🔒 ${L('الاستيميشن معتمد — تقدر تصمّم وتراجع وتحفظ الرسومات، بس الأوزان مش هتتحط في التسعير غير في ريفيجن جديدة', 'Estimation approved — you can design, review and save the drawings; weights go to pricing only in a new revision')}</span>`);
  rfForm($('#rf-form', el), ctx, R, ro);
  if (R.job) { try { const j = await rfGet('/jobs/' + R.job); if (j.status === 'done') return rfResult(el, ctx, j); if (j.refused) $('#rf-run', el).innerHTML = `<div class="msg err">${esc(j.error)}</div>`; } catch (e) {} }
  if (R.summary) rfShowSaved(el, ctx, R);
}

// a saved table (mezzanine, attachments) is a list; in the form's box it is written as text
const rfTxt = v => (Array.isArray(v) ? (v.length ? (v.some(x => x && typeof x === 'object') ? JSON.stringify(v) : v.join(', ')) : '') : v && typeof v === 'object' ? JSON.stringify(v) : String(v ?? ''));
function rfPrefill(ctx, R) {
  const r = ctx.r, est = ctx.est(), b = (ctx.blds || []).find(x => x.name === est.building) || {};
  const cell = a => ctx.eng.get('SUMMARY', a), n = v => { const x = Number(String(v ?? '').replace(/[^\d.]/g, '')); return isFinite(x) && x > 0 ? x : null; };
  const f = { job: r.pcode || r.job_no || '', name: r.project_name || '', client: ((S.clients || []).find(c => c.id === r.client_id) || {}).name || r.client_name || '',
    building: est.building || '', location: r.location || '', rev: String(est.rev ?? '00').padStart(2, '0') };
  const W = n(b.width) || n(cell('B8')), Lg = n(b.length) || n(cell('B9')), H = n(b.eave_height) || n(cell('B10'));
  if (W) f.span = W; if (H) f.eave = H; if (Lg) f.length = Lg;
  const bs = String(b.bay_spacing ?? '').trim();
  if (/[@,+]/.test(bs)) f.bays = bs;
  else if (n(bs) && Lg && Math.abs(Math.round(Lg / n(bs)) * n(bs) - Lg) < 0.05) f.bays = `${Math.round(Lg / n(bs))}@${n(bs)}`;
  else if (Lg && n(cell('B12'))) { const k = Math.round(n(cell('B12'))); f.bays = `${k}@${Math.round(Lg / k * 1000) / 1000}`; }
  if (String(b.roof_slope ?? '').trim()) f.slope = String(b.roof_slope).trim();
  const V = n(b.wind_speed); if (V && V < 90) f.V = V;
  return { ...f, ...(R.fields || {}) };
}

function rfForm(box, ctx, R, ro) {
  const est = ctx.est(), b = (ctx.blds || []).find(x => x.name === est.building) || {}, F = rfPrefill(ctx, R);
  const hint = [['dead_load', L('الميت', 'Dead')], ['live_load', L('الحي', 'Live')], ['collateral', L('الإضافي', 'Collateral')], ['crane', L('الأوناش', 'Crane')], ['frame_type', L('نوع الفريم', 'Frame')], ['spans', L('البحور', 'Spans')]]
    .filter(([k]) => String(b[k] ?? '').trim()).map(([k, t]) => `${t}: ${esc(b[k])}`).join(' · ');
  let html = '', open = false;
  for (const f of RF_FIELDS) {
    if (f.section) { if (open) html += '</div></div>'; html += `<div class="panel"><h4>${esc(L(f.ar, f.en))}</h4><div class="efs">`; open = true; continue; }
    if (f.key === 'drawings') continue;
    const v = rfTxt(F[f.key] ?? f.default), dis = ro ? 'disabled' : '';
    const lab = `<label title="${esc(f.hint || '')}">${esc(L(f.ar, f.en))}${f.unit ? ` <span class="muted ltr">${esc(f.unit)}</span>` : ''}</label>`;
    if (String(f.kind).startsWith('l:')) { const o = f.kind.slice(2).split(','); html += `<div class="ef">${lab}<select data-rf="${f.key}" ${dis}>${o.concat(o.includes(String(v)) ? [] : [String(v)]).map(x => `<option ${String(x) === String(v) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>`; }
    else html += `<div class="ef">${lab}<input data-rf="${f.key}" class="${f.kind === 'n' ? 'num' : 'ltr'}" value="${esc(v ?? '')}" placeholder="${esc(f.hint || '')}" ${dis}></div>`;
  }
  if (open) html += '</div></div>';
  box.innerHTML = `${hint ? `<div class="muted" style="margin:4px 0">${L('من بيانات المبنى في المبيعات', 'From the building data in Sales')}: ${hint}</div>` : ''}
    <div class="panels">${html}</div>
    ${ro ? '' : `<div style="display:flex;gap:10px;align-items:center;margin:8px 0;flex-wrap:wrap">
      <label><input type="checkbox" id="rf-dw" checked> ${L('رسومات البروبوزال (PDF + DXF)', 'Proposal drawings (PDF + DXF)')}</label>
      <label><input type="checkbox" id="rf-cn" checked> ${L('الكالكوليشن نوت', 'Calculation note')}</label>
      <div class="grow"></div><button class="btn" id="rf-go">▶ ${L('صمّم بـ RAFCO-Frame', 'Design with RAFCO-Frame')}</button></div>`}`;
  if (ro) return;
  $('#rf-go', box).onclick = async () => {
    const fields = {}; $$('[data-rf]', box).forEach(i => { const v = i.value.trim(); if (v !== '') fields[i.dataset.rf] = v; });
    let job; try { job = await rfPost('/jobs', { fields, options: { drawings: $('#rf-dw', box).checked, calcnote: $('#rf-cn', box).checked, ...(typeof rfExtraOpt === 'function' ? rfExtraOpt(box) : {}) } }); } catch (e) { return toast(e.message, true); }
    const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), fields, job: job.id, at: new Date().toISOString() } }; if (cur.status !== 'approved') ctx.markDirty();
    rfPoll(box.closest('.rf'), ctx, job.id);
  };
}

async function rfPoll(root, ctx, id) {
  const run = $('#rf-run', root), go = $('#rf-go', root); if (go) go.disabled = true;
  $('#rf-out', root).innerHTML = ''; let lost = 0;
  for (;;) {
    if (!document.body.contains(root)) return;
    let j; try { j = await rfGet('/jobs/' + id); } catch (e) {
      if (ctx.design && stNet(e) && ++lost <= 24) { run.innerHTML = `<div class="ai-box" data-rf-lost>${L('الاتصال قطع. RAFCO-Frame مكمل لوحده، والشاشة بتحاول تتصل تاني.', 'The connection dropped. RAFCO-Frame goes on by itself, and the screen is trying to connect again.')}</div>`; await new Promise(res => setTimeout(res, 5000)); continue; }   // two minutes; after that as before
      run.innerHTML = `<div class="ai-box">${esc(ctx.design ? stWords(e) : e.message)}</div>`; if (go) go.disabled = false; return; }
    lost = 0;
    run.innerHTML = `<div class="ai-box"><b>${j.status === 'queued' ? '⏳ ' + L('الطلب مستني دوره، والتصميم لسه ما بدأش', 'Waiting for its turn, the design has not started yet') : j.status === 'running' ? '⏳ ' + L('بيصمّم… (الوقت حسب المبنى: من دقايق لحوالي نص ساعة، ومع الكرين ممكن أكتر، لأن البرنامج بيدوّر على تصميم أخف كمان)', 'Designing… (the time depends on the building: from minutes to about half an hour, and longer with a crane, because it also looks for a lighter design)') : j.status === 'error' ? '⚠ ' + esc(j.error) : '✓ ' + L('خلص', 'Done')}</b>
      <pre class="ltr" style="max-height:160px;overflow:auto;font-size:11px;margin:6px 0 0">${esc((j.log || []).slice(-12).join('\n'))}</pre></div>`;
    if (j.status === 'done') { if (go) go.disabled = false; run.innerHTML = ''; return rfResult(root, ctx, j); }
    if (j.status === 'error') { if (go) go.disabled = false; return; }
    await new Promise(res => setTimeout(res, 2000));
  }
}

function rfSummaryHtml(s) {
  const t = (h, rows) => `<table class="erows"><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
  return `<div class="ai-box"><b>${s.ok ? '✅ ' + L('التصميم مقفول — كل العناصر UC ≤ 1', 'Design OK — all members UC ≤ 1') : '⚠ ' + L('محتاج مراجعة مهندس قبل التسعير', 'Needs an engineer\'s review before pricing')}</b>
      ${(s.warnings || []).length ? `<ul class="ltr">${s.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      <div style="display:flex;gap:18px;margin-top:6px;flex-wrap:wrap"><span>${L('إجمالي الحديد بدون الوصلات', 'Steel excl. connections')}: <b>${fmt(s.total_kg)} kg</b></span><span>${fmt(s.kg_m2, 1)} kg/m²</span>
      <span>${L('الوصلات', 'Connections')}: ${Math.round((s.conn_pct || 0) * 100)}%</span><span>${L('المساحة', 'Area')}: ${fmt(s.area, 1)} m²</span></div></div>
    ${(s.buildings || []).length > 1 ? s.buildings.map((b, i) => `<h4 class="rf-each">🏢 ${rfEachName(b, i)}</h4>${rfTablesHtml(b, t)}`).join('') : rfTablesHtml(s, t)}`;
}

// with several buildings the summary holds the tables of the first one only, so each building shows its own
const rfEachName = (b, i) => b.zone?.buildings ? `${L('المباني', 'Buildings')} ${esc([].concat(b.zone.buildings).join(' + '))}` : `${L('مبنى', 'Building')} ${esc(b.name || b.building || i + 1)}`;
function rfTablesHtml(s, t) {
  return `${s.members ? `<div class="panel wide"><h4>🏗 ${L('قطاعات الإطارات', 'Frame sections')}</h4>${t([L('الإطار', 'Frame'), L('العضو', 'Member'), L('من–إلى m', 'From–to m'), L('فلانشة علوية', 'Top flange'), L('الويب', 'Web'), L('فلانشة سفلية', 'Bottom flange'), 'UC', L('الحاكم', 'Governs'), 'kg'],
      s.members.map(u => `<tr><td>${esc(u.frame)}</td><td>${esc(u.member)} ${esc(u.seg)}</td><td class="ltr">${u.x0}–${u.x1}</td><td class="ltr">${esc(u.flange_top)}</td><td class="ltr">${esc(u.web)}</td><td class="ltr">${esc(u.flange_bot)}</td><td class="num" style="${u.uc > 1 ? 'color:#c00;font-weight:bold' : ''}">${u.uc}</td><td class="ltr">${esc(u.gov)}</td><td class="num">${fmt(u.kg)}</td></tr>`))}</div>` : ''}
    ${s.quantities ? `<div class="panel wide"><h4>⚖ ${L('الكميات', 'Quantities')}</h4>${t([L('البند', 'Item'), L('القطاع', 'Section'), L('العدد / الطول', 'Qty / length'), 'kg'],
      s.quantities.map(q => `<tr><td class="ltr">${esc(q.item)}</td><td class="ltr">${esc(q.section)}</td><td class="ltr">${esc(q.qty)}</td><td class="num">${fmt(q.kg)}</td></tr>`).concat([`<tr><td colspan="3"><b>TOTAL</b></td><td class="num"><b>${fmt(s.total_kg)}</b></td></tr>`]))}</div>` : ''}
    ${s.connections ? `<div class="panel wide"><h4>🔩 ${L('الوصلات', 'Connections')}</h4>${t([L('الوصلة', 'Connection'), L('النوع', 'Type'), 'UR'], s.connections.map(c => `<tr><td class="ltr">${esc(c.name)}</td><td class="ltr">${esc(c.type)}</td><td class="num">${c.ur}</td></tr>`)
      .concat(s.ewc ? [`<tr><td class="ltr">End wall column</td><td class="ltr">${esc(s.ewc.label)}</td><td class="num">${s.ewc.uc}</td></tr>`] : []))}</div>` : ''}`;
}

function rfShowSaved(root, ctx, R) {
  $('#rf-out', root).innerHTML = `<h4>${L('آخر تصميم محفوظ مع الاستيميشن', 'Last design saved with this estimate')}</h4>${rfSummaryHtml(R.summary)}${rfSavedFiles(R)}`;
}
function rfSavedFiles(R) {
  if (!(R.files || []).length) return '';
  return `<div class="panel wide"><h4>📁 ${L('الملفات المحفوظة في فولدر المشروع (estimation)', 'Files saved to the project folder (estimation)')}</h4><ul class="ltr">${R.files.map(f => `<li>${esc(f.name)} <span class="muted">${esc(RF_KIND[f.kind] || '')}</span></li>`).join('')}</ul></div>`;
}

// cells the design owns: main steel rows 22–32, rods 38–41, purlins and girts 45–58, connections %, columns, base type
function rfCells(estimate) {
  const set = new Map(estimate.map(x => [x.cell.split('!')[1], x.value]));
  for (let i = 22; i <= 32; i++) if (!set.has('C' + i)) set.set('C' + i, 0);
  for (let i = 39; i <= 41; i++) if (!set.has('E' + i)) set.set('E' + i, 0);
  for (let i = 45; i <= 58; i++) if (!set.has('D' + i)) set.set('D' + i, 0);
  return set;
}

// The engine writes its main items into the estimate, and leaves others only in the table of quantities (frames of the braced bays, thicker strut lines,
// end wall bracing, sag rods): they are steel to be paid too. Adds what is missing to free rows; an item whose name is in the sheet already is not added again.
function rfExtraCells(res, cells, kgm) {
  const out = { add: [], left: [] }, Q = (res.buildings || []).length > 1 ? [] : res.summary?.quantities || [];   // several buildings in one job: the table is not of this building alone
  const has = new Set(), row = (a, b, c) => { for (let i = a; i <= b; i++) if (!nz(cells.get(c + i))) return i; return null; };
  for (let i = 22; i <= 32; i++) if (nz(cells.get('C' + i))) has.add(String(cells.get('B' + i) || '').trim());
  const own = { roof: row(46, 51, 'D') === 46 && [47, 48, 49, 50, 51].every(i => !nz(cells.get('D' + i))), wall: [54, 55, 56, 57, 58].every(i => !nz(cells.get('D' + i))) };   // an engine that fills these rows itself has counted them
  let rods = 0, rodItems = [];
  for (const q of Q) {
    const t = String(q.item || '').trim(), kg = nz(q.kg); if (kg < 1 || has.has(t) || /^(knee|back-up)/i.test(t) || /^(roof purlins|side wall girts|end wall girts)$/i.test(t)) continue;   // plates are in the connections %
    if (/^(mezzanine|stair)/i.test(t)) { out.left.push({ t, kg }); continue; }
    if (/x-bracing|^sag rod/i.test(t)) { rods += kg; rodItems.push(t); continue; }
    if (/extra thickness/i.test(t)) {
      const wall = /girt/i.test(t); if (!own[wall ? 'wall' : 'roof']) continue;
      const sec = cells.get(wall ? 'B52' : 'B45'), w = sec ? nz(kgm(sec)) : 0, i = wall ? row(54, 58, 'D') : row(46, 51, 'D');
      if (w && i) { cells.set('B' + i, sec); cells.set('D' + i, 1); cells.set('E' + i, Math.round(kg / w * 10) / 10); out.add.push({ t, kg }); } else out.left.push({ t, kg }); continue; }
    if (/frame|column|rafter|strut|beam|brace/i.test(t)) {
      const i = row(22, 32, 'C'); if (!i) { out.left.push({ t, kg }); continue; }
      cells.set('B' + i, t); cells.set('C' + i, kg); cells.set('D' + i, 1); cells.set('E' + i, 1); out.add.push({ t, kg }); continue; }
    out.left.push({ t, kg });
  }
  const m = 0.006165 * nz(cells.get('C38')) ** 2, short = rods - m * nz(cells.get('E38')) * (nz(cells.get('D38')) || 1);
  if (rods && m && short > Math.max(5, rods * 0.01)) { cells.set('E38', Math.round((nz(cells.get('E38')) + short / m) * 10) / 10); out.add.push({ t: L('رودز وساج رود ما كانتش محسوبة', 'Rods and sag rods not counted before'), kg: Math.round(short) }); }
  else if (rods && !m) out.left.push({ t: rodItems.join(', '), kg: rods });
  return out;
}

// 2.23.2: the building dimensions of the design go to the estimation too (width, length, eave, bays, slope),
// so the area, kg/m² and cladding areas are computed — before only the weights went and the price stayed empty.
function rfBays(t) {
  const out = []; for (const part of String(t || '').split(/[+,]/)) { const p = part.trim(); if (!p) continue;
    const m = p.match(/^(\d+)\s*@\s*([\d.]+)$/); if (m) { for (let i = 0; i < +m[1]; i++) out.push(+m[2]); } else if (isFinite(+p) && +p > 0) out.push(+p); else return []; }
  return out;
}
function rfGeoCells(fields) {
  const f = fields || {}, num = v => { const x = Number(String(v ?? '').trim()); return isFinite(x) && x > 0 ? x : null; }, out = [];
  // engine ≥ 0.9.1: "bays" is the number of bays and "length" the building length; older: bay spacings (10@7 / 6.5, 7, 7)
  const bt = String(f.bays ?? '').trim(), count = /^\d+$/.test(bt) && (num(f.length) || +bt <= 30) ? +bt : null;
  const bays = count ? [] : rfBays(bt), L = num(f.length) || (bays.length ? Math.round(bays.reduce((a, b) => a + b, 0) * 1000) / 1000 : null), nb = count || bays.length;
  if (num(f.span)) out.push(['B8', num(f.span)]); if (L) out.push(['B9', L]); if (num(f.eave)) out.push(['B10', num(f.eave)]); if (nb) out.push(['B12', nb]);
  const sl = String(f.slope ?? '').trim(), m = sl.match(/^([\d.]+)\s*:\s*([\d.]+)$/);
  if (m && +m[1] > 0 && +m[2] > 0) { out.push(['F68', +m[1]]); out.push(['H68', +m[2]]); }
  else if (num(sl) && num(sl) < 1) { out.push(['F68', 1]); out.push(['H68', Math.round(1 / num(sl) * 100) / 100]); }
  return out;
}

function rfResult(root, ctx, j) {
  const res = j.result, s = res.summary, est = ctx.est(), ro = !ctx.ed, locked = est.status === 'approved';
  const R = (est.inputs || {})._rframe || {};
  const files = res.files.filter(f => f.kind !== 'results').concat(res.files.filter(f => f.kind === 'results'));
  $('#rf-out', root).innerHTML = `${rfSummaryHtml({ ...s, buildings: res.buildings })}
    <div class="panel wide"><h4>💰 ${L('التسعير', 'Pricing')}</h4>
      <div class="muted">${L('الأوزان والكميات دي هتتحط في خانات الاستيميشن (الحديد الرئيسي، الوصلات، الرودز، البيرلين والجيرت، الأعمدة ونوع القاعدة)، وتراجعها في تاب التسعير قبل ما توافق.', 'These weights and quantities go into the estimation cells (main steel, connections, rods, purlins and girts, columns and base type); review them in Pricing before approving.')}</div>
      ${ro || locked ? '' : `<button class="btn" id="rf-apply" style="margin-top:6px">💰 ${L('حط الأوزان في التسعير', 'Apply to pricing')}</button>`}</div>
    <div class="panel wide"><h4>📄 ${L('رسومات البروبوزال والكالكوليشن نوت', 'Proposal drawings and calculation note')}</h4>
      <table class="erows"><thead><tr>${ro ? '' : '<th></th>'}<th>${L('الملف', 'File')}</th><th>${L('النوع', 'Kind')}</th><th></th></tr></thead><tbody>
      ${files.map((f, i) => `<tr>${ro ? '' : `<td><input type="checkbox" data-rfs="${i}" ${['results', 'tekla_data'].includes(f.kind) ? '' : 'checked'}></td>`}<td class="ltr">${esc(f.name)}</td><td>${esc(typeof rfKindLabel === 'function' ? rfKindLabel(f) : RF_KIND[f.kind] || f.kind)}</td><td><a class="link" data-rfd="${i}">⬇ ${L('تحميل', 'Download')}</a></td></tr>`).join('')}</tbody></table>
      <div class="muted" style="margin-top:4px">${L('نسخة العميل من غير سيكشنز ولا تفاصيل وصلات — دي اللي تتبعت مع الكوتيشن. النسخة الكاملة داخلية.', 'The client copy has no sections or connection details — that one goes with the quotation. The full set is internal.')}</div>
      ${ro ? '' : `<button class="btn ghost" id="rf-save" style="margin-top:6px">📁 ${L('احفظ المختار في فولدر المشروع', 'Save selected to the project folder')}</button>`}</div>
    ${rfSavedFiles(R)}`;
  $$('[data-rfd]', root).forEach(a => a.onclick = async () => {
    const f = files[Number(a.dataset.rfd)]; try { const b = await rfBlob(j.id, f.name); const u = URL.createObjectURL(b); const x = document.createElement('a'); x.href = u; x.download = f.name; x.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); } catch (e) { fail(e); } });
  if (ro) return;
  const keep = () => { const cur = ctx.est(); const R2 = cur.inputs?._rframe || {}; cur.inputs = { ...(cur.inputs || {}), _rframe: { ...R2, job: j.id, fields: j.fields || R2.fields, summary: { ...s, members: s.members, quantities: s.quantities, connections: s.connections, buildings: res.buildings || undefined } } }; return cur.inputs._rframe; };
  if ($('#rf-apply', root)) $('#rf-apply', root).onclick = async () => {
    const cells = rfCells(res.estimate), eng = ctx.eng, more = rfExtraCells(res, cells, sec => Est.create({ 'SUMMARY!B45': sec }).get('SUMMARY', 'C45'));
    for (const [a, v] of rfGeoCells(j.fields || R.fields)) cells.set(a, v);
    const ch = [...cells].filter(([a, v]) => String(eng.get('SUMMARY', a) ?? '') !== String(v ?? ''));
    if (!ch.length) return toast(L('الخانات فيها نفس القيم بالفعل', 'The cells already hold these values'));
    const ok = await new Promise(res => {
      const m = modal({ title: L('حط الأوزان في التسعير', 'Apply to pricing'), onClose: () => res(false),
        body: `${s.ok === false ? `<div class="msg neg">⚠ ${L('التصميم ده فيه أعضاء مش آمنة (النسبة أعلى من 1)، فالوزن هيتغير لما يتصلح. ما تبعتش عرض بيه.', 'This design has members that fail (ratio above 1), so the weight will change once it is corrected. Do not send a quotation with it.')}</div>` : ''}
          ${more.add.length ? `<div class="msg wait">${L('بنود من جدول كميات التصميم اتضافت للتسعير', 'Items of the design quantities added to the price')}:<ul class="ltr">${more.add.map(x => `<li>${esc(x.t)}: <b>${fmt(x.kg)}</b> kg</li>`).join('')}</ul></div>` : ''}
          ${more.left.length ? `<div class="msg neg">⚠ ${L('البنود دي مش داخلة في التسعير، ضيفها بإيدك', 'These items are not in the price, add them by hand')}:<ul class="ltr">${more.left.map(x => `<li>${esc(x.t)}: <b>${fmt(x.kg)}</b> kg</li>`).join('')}</ul></div>` : ''}
          <div>${L('هيتغير', 'Will change')} ${ch.length} ${L('خانة في الاستيميشن', 'estimation cells')}:</div><table class="erows ltr" style="margin-top:6px"><thead><tr><th>${L('الخانة', 'Cell')}</th><th>${L('دلوقتي', 'Now')}</th><th>${L('الجديد', 'New')}</th></tr></thead><tbody>
          ${ch.map(([a, v]) => `<tr><td>${esc(a)}</td><td>${esc(eng.get('SUMMARY', a) ?? '—')}</td><td><b>${esc(v)}</b></td></tr>`).join('')}</tbody></table>`,
        foot: `<button class="btn" data-y>${L('طبّق واحفظ', 'Apply and save')}</button><button class="btn ghost" data-n>${L('إلغاء', 'Cancel')}</button>` });
      $('[data-y]', m.el).onclick = () => { m.el.remove(); res(true); }; $('[data-n]', m.el).onclick = () => { m.el.remove(); res(false); };
    });
    if (!ok) return;
    ch.filter(([a]) => !/^(F68|H68)$/.test(a)).forEach(([a, v]) => ctx.setCell(a, v)); ch.filter(([a]) => /^(F68|H68)$/.test(a)).forEach(([a, v]) => ctx.setCell(a, v));
    const R3 = keep(); R3.applied_at = new Date().toISOString(); R3.applied_kg = s.total_kg;
    const need = [['B7', L('نوع المشروع', 'project type')], ['B18', L('نوع الخامة', 'material type')], ['B16', L('تغطية السقف', 'roof cladding')], ['B17', L('تغطية الحوائط', 'wall cladding')]]
      .filter(([a]) => !String(eng.get('SUMMARY', a) ?? '').trim()).map(x => x[1]);
    ctx.markDirty(); if (await ctx.save(true)) { toast(L('اتحطت الأوزان وأبعاد المبنى في التسعير واتحفظت', 'Weights and building dimensions applied and saved') + (need.length ? ' — ' + L('عشان السعر يطلع اختار: ', 'to get the price choose: ') + need.join('، ') : ''), !!need.length); ctx.redraw(); }
  };
  $('#rf-save', root).onclick = async () => {
    const pick = $$('[data-rfs]', root).filter(c => c.checked).map(c => files[Number(c.dataset.rfs)]);
    if (!pick.length) return toast(L('اختار ملف واحد على الأقل', 'Pick at least one file'), true);
    if (!ctx.r.pcode) return toast(L('المشروع ملوش كود لسه', 'The project has no code yet'), true);
    const btn = $('#rf-save', root); btn.disabled = true;
    try {
      const fl = []; for (const f of pick) { const b = await rfBlob(j.id, f.name); fl.push(new File([b], f.name, { type: b.type })); }
      const { ok, failed } = await attachFilesSafe(ctx.r.pcode, 'estimation', fl);
      const R4 = keep(); R4.files = [...(R4.files || []).filter(x => !ok.includes(x.name)), ...pick.filter(f => ok.includes(f.name)).map(f => ({ name: f.name, kind: f.kind, at: new Date().toISOString() }))];
      if (!locked) { ctx.markDirty(); await ctx.save(true); }
      if (failed.length) toast(L('ملفات ما اترفعتش: ', 'Not uploaded: ') + failed.map(x => x.name).join(', '), true); else toast(L('اتحفظ في فولدر المشروع', 'Saved to the project folder'));
      rfResult(root, ctx, j);
    } catch (e) { fail(e); } finally { btn.disabled = false; }
  };
}

