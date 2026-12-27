/* RAFCO ERP — design tab for RAFCO-Frame Engine 0.9.1 (note 9)
   Everything here switches on only when the engine reports version ≥ 0.9.1 (GET /health); with an older engine the tab stays as before.
   Saved with the estimation in estimations.inputs._rframe (no new table or column): fields, buildings, free model, mode, last summary. */
'use strict';
let RF_NEW = false, RF_FV = '';
const rfVer = v => { const p = String(v || '0').split(/[.\-+]/).slice(0, 3).map(x => parseInt(x, 10) || 0); while (p.length < 3) p.push(0); return p.reduce((a, x) => a * 1000 + x, 0); };   // 2.34: '1.0' = 1.0.0 (was 1000 < 0.9.x)
const RF_MIN = rfVer('0.9.1');
// fields of each extra building (the rest — loads, wind, seismic, limits — come from building 1)
const RF_BKEYS = ['span', 'length', 'bays', 'eave', 'slope', 'roof_type', 'low_side', 'start', 'base', 'ewc', 'int_cols', 'braced_bays', 'purlin_sp', 'girt_sp', 'block', 'block_h', 'roof', 'wall'];
const RF_META = new Set(['job', 'name', 'client', 'building', 'location', 'rev', 'base']);
const RF_GEO = new Set(RF_BKEYS.concat(['job', 'name', 'client', 'building', 'location', 'rev']));
const rfIsCrane = k => /^cr_/.test(k) || k === 'crane';
const RF_SEIS = ['Ss', 'S1', 'site', 'R', 'Ie', 'Cd'];
const RF_COMBO = { '2 adjacent': L('أقرب 2 كرين بيشتغلوا مع بعض (الأشهر)', 'The two nearest cranes work together (most common)'), All: L('كل الكرينات بتشتغل مع بعض', 'All cranes work together'), One: L('كرين واحد بس في المرة', 'Only one crane at a time') };

// raw POST that keeps the engine's error body (message + fix)
async function rfPostRaw(p, body) { const r = await fetch(RF_URL() + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); return { ok: r.ok, status: r.status, j }; }

{ const base = rfTab; rfTab = async function (el, ctx) {
    try { const h = await rfGet('/health'); RF_NEW = rfVer(h.version) >= RF_MIN; if (RF_FV !== h.version) { RF_FIELDS = null; RF_FV = h.version; } } catch (e) { RF_NEW = false; }
    return base(el, ctx); }; }

// ---------- the form ----------
function rfFieldHtml(f, v, attr, dis) {
  const lab = `<label title="${esc(f.hint || '')}">${esc(L(f.ar, f.en))}${f.unit ? ` <span class="muted ltr">${esc(f.unit)}</span>` : ''}</label>`;
  if (String(f.kind).startsWith('l:')) { const o = f.kind.slice(2).split(','); return `<div class="ef" data-k="${f.key}">${lab}<select ${attr} ${dis}>${o.concat(o.includes(String(v)) || v === '' ? [] : [String(v)]).map(x => `<option value="${esc(x)}" ${String(x) === String(v) ? 'selected' : ''}>${esc(RF_OPT_LBL[f.key + '|' + x] || x)}</option>`).join('')}</select></div>`; }
  return `<div class="ef" data-k="${f.key}">${lab}<input ${attr} class="${f.kind === 'n' ? 'num' : 'ltr'}" value="${esc(v ?? '')}" placeholder="${esc(f.hint || '')}" ${dis}></div>`;
}
// A reading of the client's drawings gives words of its own ("Single slope", "S2", "5%", "15 m"). RAFCO-Frame's page takes a roof that doesn't begin with "Mono" for a gable and
// keeps its own values for a number it can't read, and the geometry card knows Gable and Mono only. So they are written the way RAFCO-Frame writes them
function rfPlain(f) {
  const o = { ...f }, s = k => String(o[k] ?? '').trim();
  if (s('roof_type')) o.roof_type = /mono|single|shed|lean|one[\s-]*slope/i.test(s('roof_type')) ? 'Mono' : /gable|double|dual|duo|pitch|two[\s-]*slope/i.test(s('roof_type')) ? 'Gable' : o.roof_type;
  if (s('low_side')) o.low_side = /^(r|s2)/i.test(s('low_side')) ? 'Right' : /^(l|s1)/i.test(s('low_side')) ? 'Left' : o.low_side;
  for (const k of ['span', 'length', 'eave']) { const m = s(k).match(/^([\d.]+)\s*(m|mm|meters?|metres?|م)\.?$/i); if (m) o[k] = String(/^mm$/i.test(m[2]) ? Number(m[1]) / 1000 : Number(m[1])); }
  { const v = s('slope'), n = v.match(/^([\d.]+)\s*%$/), r = v.match(/^([\d.]+)\s*(?:in|\/|:)\s*([\d.]+)$/i), d = v.match(/^([\d.]+)\s*(?:°|deg)/i), run = n ? 100 / n[1] : r ? r[2] / r[1] : d ? 1 / Math.tan(d[1] * Math.PI / 180) : 0; if (run > 0 && isFinite(run)) o.slope = '1:' + Math.round(run * 1000) / 1000; }
  if (s('bays')) o.bays = s('bays').replace(/(\d)\s*[x×*@]\s*(\d)/gi, '$1@$2').replace(/\s*(m|م)\b/gi, '').split(/\s*[,+;]\s*/).filter(Boolean).join(', ');
  return o;
}
const rfDef = k => (RF_FIELDS || []).find(f => f.key === k);
// 2.26 (engine 0.9.6): option captions, and the fields that only make sense when the building has walls
const RF_OPT_LBL = { 'enclosure|Open': L('مبنى مفتوح (من غير حوائط)', 'Open building (no walls)') };
const RF_WALL_ONLY = new Set(['girt_sp', 'wall', 'ewc', 'block', 'block_h']);
const RF_CLAD = ['panel_core', 'panel_density', 'skin_out', 'skin_in', 'skin_coat', 'skin_colour', 'cladding_acc'];
function rfVis(scope, get) {   // show only what applies
  const on = k => String(get(k) || '').trim(), yes = k => /^y/i.test(on(k));
  $$('.ef[data-k]', scope).forEach(d => { const k = d.dataset.k; let show = true;
    if (rfIsCrane(k) && k !== 'crane') show = yes('crane');
    if (k === 'cr_aisles') show = yes('crane') && !!on('int_cols');
    if (k === 'cr_gap' || k === 'cr_combo') show = yes('crane') && Number(on('cr_count') || 1) > 1;
    if (RF_SEIS.includes(k)) show = yes('seismic');
    if (k === 'low_side') show = /mono/i.test(on('roof_type'));
    if (k === 'block_h') show = yes('block');
    if (k === 'col_strut_levels' || k === 'strut_lines') show = Number(on('col_struts') || 0) > 0;   // engine 0.9.11
    if (k === 'floor_DL' || k === 'floor_LL') show = d.closest('.rf')?.dataset.mode === 'free';
    if (RF_WALL_ONLY.has(k) && /^open/i.test(on('enclosure'))) show = false;
    if (d.closest('.rf')?.dataset.mode === 'free' && !d.closest('.rf-bld') && ((RF_GEO.has(k) && !RF_META.has(k)) || rfIsCrane(k))) show = false;
    d.style.display = show ? '' : 'none'; });
  $$('.ef[data-k="cr_combo"]', scope).forEach(d => { const s = $('select', d); let h = $('.rf-why', d); if (!h) { h = document.createElement('div'); h.className = 'rf-why muted'; d.appendChild(h); } h.textContent = RF_COMBO[s?.value] || ''; });
}
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
    base(box, ctx, R, ro); if (!RF_NEW) return;
    const root = box.closest('.rf'); root.dataset.mode = R.mode || 'frame';
    $$('[data-rf]', box).forEach(i => { const d = i.closest('.ef'); if (d) d.dataset.k = i.dataset.rf; });
    const get = k => $(`[data-rf="${k}"]`, box)?.value, vis = () => { rfVis(box, get); $$('.rf-bld', box).forEach(c => rfVis(c, k => $(`[data-rfb="${k}"]`, c)?.value ?? get(k))); };
    // mode switch + extra buildings + free model
    box.insertAdjacentHTML('afterbegin', `<div class="chips rf-mode"><span class="chip ${root.dataset.mode !== 'free' ? 'on' : ''}" data-md="frame">🏭 ${L('مبنى / مباني جنب بعض', 'Building(s) side by side')}</span><span class="chip ${root.dataset.mode === 'free' ? 'on' : ''}" data-md="free">🧩 ${L('موديل حر (DXF)', 'Free model (DXF)')}</span>
      <span class="grow"></span><button class="btn ghost sm" id="rf-3d">🧊 ${L('معاينة 3D', '3D preview')}</button></div>`);
    const panels = $('.panels', box);
    panels.insertAdjacentHTML('afterend', `<div id="rf-blds"></div><div id="rf-free"></div>`);
    const blds = (R.buildings || []).map(x => ({ ...x })); box._blds = () => blds.map(rfClean);
    const drawB = () => { const el = $('#rf-blds', box); if (root.dataset.mode === 'free') { el.innerHTML = ''; return; }
      const keys = RF_BKEYS.concat((RF_FIELDS || []).filter(f => rfIsCrane(f.key)).map(f => f.key)).filter(k => rfDef(k));
      el.innerHTML = `${blds.map((b, i) => `<div class="panel rf-bld" data-bi="${i}"><h4>🏗 ${L('مبنى', 'Building')} ${i + 2} ${ro ? '' : `<span class="link neg" data-bx="${i}" style="float:inline-end">✕ ${L('شيل', 'Remove')}</span>`}</h4>
          <div class="efs">${keys.map(k => rfFieldHtml(rfDef(k), b[k] ?? (k === 'start' ? 0 : rfDef(k).default ?? ''), `data-rfb="${k}"`, ro ? 'disabled' : '')).join('')}</div></div>`).join('')}
        ${ro ? '' : `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:6px 0">${blds.length < 5 ? `<button class="btn ghost sm" id="rf-badd">➕ ${L('إضافة مبنى جنبه', 'Add a building beside it')}</button>` : `<span class="muted">${L('أقصى حاجة 6 مباني', 'Up to 6 buildings')}</span>`}
          ${blds.length ? `<label><input type="checkbox" id="rf-shc" ${R.shared_columns === false ? '' : 'checked'}> ${L('عمود مشترك بين المباني (إطار متعدد البحور)', 'Shared columns between buildings (multi-span frame)')}</label>` : ''}</div>
          ${blds.length ? `<div class="muted">${L('المباني بتترص بالعرض بالترتيب: خط A بتاع كل مبنى هو آخر خط في اللي قبله. "start" بيحرك المبنى على الطول. الأحمال والرياح والزلازل والحدود من المبنى الأول.', 'Buildings sit side by side in order: each one\'s grid A is the last grid of the one before. "start" moves it along the length. Loads, wind, seismic and limits come from building 1.')}</div>` : ''}`}`;
      $$('[data-rfb]', el).forEach(i => i.addEventListener('change', () => { blds[Number(i.closest('.rf-bld').dataset.bi)][i.dataset.rfb] = i.value.trim(); vis(); }));
      $$('[data-bx]', el).forEach(x => x.onclick = () => { blds.splice(Number(x.dataset.bx), 1); drawB(); vis(); });
      const ad = $('#rf-badd', el); if (ad) ad.onclick = () => { const b = {}; RF_BKEYS.forEach(k => { const v = get(k); if (v != null && k !== 'start') b[k] = v; }); b.start = 0; blds.push(b); drawB(); vis(); };
      vis(); };
    const drawF = () => { const free = R.free || null, el = $('#rf-free', box); if (root.dataset.mode !== 'free') { el.innerHTML = ''; $$('.panel', panels).forEach(p => { p.style.display = ''; }); return; }
      el.innerHTML = `<div class="panel wide"><h4>🧩 ${L('الموديل الحر', 'Free model')}</h4>
        <div class="muted">${L('ارفع DXF فيه خطوط الموديل (wire frame) بالإحداثيات الحقيقية (z لفوق). الأعمدة والكمرات والتربيط بتتعرف من الاتجاه، أو من اسم الطبقة لو فيه COL / BEAM / BRACE. أو ارسم في شاشة المعاينة 3D. الأبعاد من الموديل نفسه، والأحمال من الفورم.', 'Upload a DXF of the model lines (wire frame) in real coordinates (z up). Columns, beams and bracing are found from the direction, or from the layer name (COL / BEAM / BRACE). Or draw in the 3D preview. Dimensions come from the model, loads from the form.')}</div>
        ${ro ? '' : `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px"><label class="btn ghost sm">📐 ${L('ارفع DXF', 'Upload DXF')}<input type="file" id="rf-dxf" accept=".dxf" hidden></label>
          <label>${L('الوحدة', 'Units')} <select id="rf-un"><option value="auto">${L('أوتوماتيك', 'Auto')}</option><option value="m">m</option><option value="mm">mm</option></select></label>
          <label><input type="checkbox" id="rf-ac" ${free?.auto_connect ? 'checked' : ''}> ${L('اربط الأجزاء اللي مش واصلة لوحده', 'Connect loose parts automatically')}</label>${free ? `<span class="link neg" id="rf-fx">✕ ${L('امسح الموديل', 'Clear the model')}</span>` : ''}</div>`}
        <div id="rf-fi" style="margin-top:6px">${free ? `✔ <b>${free.nodes.length}</b> ${L('نقطة', 'nodes')} — <b>${free.mems.length}</b> ${L('عضو', 'members')} (${['column', 'beam', 'brace'].map(t => `${t}: ${free.mems.filter(m => m.type === t).length}`).join(' · ')})${free.src ? ` <span class="muted ltr">${esc(free.src)}</span>` : ''}` : `<span class="muted">${L('مفيش موديل لسه', 'No model yet')}</span>`}</div></div>`;
      $$('.panel', panels).forEach(p => { const ks = $$('[data-rf]', p).map(i => i.dataset.rf); p.style.display = ks.length && ks.every(k => (RF_GEO.has(k) && !RF_META.has(k)) || rfIsCrane(k)) ? 'none' : ''; });
      const fi = $('#rf-dxf', el); if (fi) fi.onchange = async () => { const f = fi.files[0]; if (!f) return; try { const m = rfDxfModel(await f.text(), $('#rf-un', el).value);
          if (m.nodes.length > 5000 || m.mems.length > 8000) return toast(L('الموديل أكبر من الحد: 5000 نقطة و 8000 عضو', 'Model too big: 5000 nodes and 8000 members max'), true);
          if (!m.mems.length) return toast(L('مفيش خطوط في الملف', 'No lines found in the file'), true);
          Object.assign(m, { src: f.name, auto_connect: $('#rf-ac', el).checked }); R.free = m; drawF(); } catch (e) { fail(e); } };
      const fx = $('#rf-fx', el); if (fx) fx.onclick = () => { delete R.free; drawF(); };
      const ac = $('#rf-ac', el); if (ac && free) ac.onchange = () => { free.auto_connect = ac.checked; };
      vis(); };
    $$('[data-md]', box).forEach(c => c.onclick = () => { root.dataset.mode = c.dataset.md; R.mode = c.dataset.md; $$('[data-md]', box).forEach(x => x.classList.toggle('on', x === c)); drawB(); drawF(); vis(); });
    $$('[data-rf]', box).forEach(i => i.addEventListener('change', vis));
    drawB(); drawF(); vis();
    // what the user types stays with the building, so that the 3D preview and the next opening show it
    if (!ro && !ctx.design) box.onchange = e => {
      if (!e.isTrusted || !e.target.matches('[data-rf],[data-rfb]')) return;
      const cur = ctx.est(); if (cur.status === 'approved') return;
      const R0 = cur.inputs?._rframe || {}, fields = { ...(R0.fields || {}), ...rfFields(box) };
      $$('[data-rf]', box).forEach(i => { if (!i.value.trim()) delete fields[i.dataset.rf]; });
      cur.inputs = { ...(cur.inputs || {}), _rframe: { ...R0, fields, ...(root.dataset.mode === 'free' ? {} : { buildings: blds.map(rfClean) }) } }; ctx.markDirty();
    };
    $('#rf-3d', box).onclick = () => { const f = rfFields(box), own = blds.map(rfClean); rfPreviewOpen(root.dataset.mode === 'free' ? [f] : [f, ...blds.map(b => ({ ...f, ...rfClean(b) }))], null, ro ? null : {
      fields: d => { let n = 0;
        Object.entries(d.fields || {}).forEach(([k, v]) => { const i = $(`[data-rf="${k}"]`, box); if (!i || v == null) return; const sv = rfTxt(v);
          if (i.tagName === 'SELECT' && ![...i.options].some(o => o.value === sv)) i.insertAdjacentHTML('beforeend', `<option>${esc(sv)}</option>`);
          if (i.value !== sv) { i.value = sv; n++; } });
        if (Array.isArray(d.buildings)) { blds.splice(0, blds.length, ...d.buildings.map((x, i) => Object.fromEntries(Object.entries(rfClean(x)).filter(([k, v]) => RF_BKEYS.includes(k) || own[i]?.[k] != null || rfTxt(v) !== rfTxt(f[k])))));      // what it only took over from building 1 keeps following building 1
          n++; drawB(); }
        if (d.free && Array.isArray(d.free.mems)) { R.free = { ...(R.free || {}), ...d.free, src: L('من المعاينة 3D', 'from the 3D preview') }; n++; drawF(); }
        vis(); const cur = ctx.est(); if (n) { cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), fields: rfFields(box), buildings: blds.map(rfClean), free: R.free || null } }; if (cur.status !== 'approved') ctx.markDirty(); } },
      job: d => { const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), fields: rfFields(box), buildings: blds.map(rfClean), job: d.id, at: new Date().toISOString() } };
        if (cur.status !== 'approved') ctx.markDirty(); if (d.status === 'error') $('#rf-run', root).innerHTML = `<div class="ai-box neg">⚠ ${esc(d.error || '')}</div>`; else rfPoll(root, ctx, d.id); } }); };
    if (ro) return;
    // our own "Design" — preview check, buildings / free model, keeps the engine's error help
    const go = $('#rf-go', box); const go2 = go.cloneNode(true); go2.disabled = false; go.replaceWith(go2);
    go2.onclick = async () => {
      const mode = root.dataset.mode, fields = rfFields(box), msg = $('#rf-run', root);
      if (mode === 'free') { Object.keys(fields).forEach(k => { if ((RF_GEO.has(k) && !RF_META.has(k)) || rfIsCrane(k)) delete fields[k]; }); if (!R.free?.mems?.length) return toast(L('ارفع الموديل الأول (DXF)', 'Upload the model first (DXF)'), true); }
      if (mode !== 'free') { const pv = await rfPostRaw('/preview', { fields }).catch(e => ({ ok: false, j: { error: e.message } }));
        if (!pv.ok) { msg.innerHTML = `<div class="ai-box neg">⚠ ${esc(pv.j.error || L('القيم فيها مشكلة', 'The values have a problem'))}</div>`; return; } }
      const opt = mode === 'free' ? { free: { nodes: R.free.nodes, mems: R.free.mems, ...(R.free.supports ? { supports: R.free.supports } : {}), ...(R.free.auto_connect ? { auto_connect: true } : {}) }, calcnote: $('#rf-cn', box).checked, analysis: true, ...(typeof rfExtraOpt === 'function' ? rfExtraOpt(box) : {}) }
        : { drawings: $('#rf-dw', box).checked, calcnote: $('#rf-cn', box).checked, ...(typeof rfExtraOpt === 'function' ? rfExtraOpt(box) : {}), ...(blds.length ? { buildings: blds.map(rfClean), shared_columns: $('#rf-shc', box)?.checked !== false } : {}) };
      const body = { fields, options: opt };
      if (JSON.stringify(body).length > 3e6) return toast(L('الطلب أكبر من 3 ميجا', 'The request is over 3 MB'), true);
      go2.disabled = true; const res = await rfPostRaw('/jobs', body).catch(e => ({ ok: false, j: { error: e.message } })); go2.disabled = false;
      if (!res.ok || !res.j.id) { msg.innerHTML = rfFixHtml(res.j); rfFixWire(root, ctx, box, R, res.j, () => { go2.disabled = false; go2.click(); }); return; }
      const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), fields, mode, buildings: mode === 'free' ? (cur.inputs?._rframe?.buildings || []) : blds.map(rfClean), shared_columns: $('#rf-shc', box)?.checked !== false, free: R.free || null, job: res.j.id, at: new Date().toISOString() } };
      if (cur.status !== 'approved') ctx.markDirty();
      rfPoll(root, ctx, res.j.id);
    };
  }; }
const rfClean = b => Object.fromEntries(Object.entries(b || {}).filter(([, v]) => String(v ?? '').trim() !== ''));
function rfFields(box) { const out = {}; $$('[data-rf]', box).forEach(i => { const d = i.closest('.ef'); const v = i.value.trim(); if (v !== '' && !(d && d.style.display === 'none' && !RF_GEO.has(i.dataset.rf))) out[i.dataset.rf] = v; }); return out; }

// ---------- engine error with the "connect the nodes" help ----------
function rfFixHtml(j) {
  const fx = j.fix || {}, ls = fx.links || [];
  return `<div class="ai-box"><b>⚠ ${esc(j.error || L('المحرك رجّع خطأ', 'The engine returned an error'))}</b>
    ${(fx.unstable || []).length ? `<div class="ltr muted">${L('نقط مش مربوطة', 'Unconnected nodes')}: ${esc(fx.unstable.slice(0, 60).join(', '))}${fx.unstable.length > 60 ? '…' : ''}</div>` : ''}
    ${ls.length ? `<table class="erows ltr" style="margin-top:6px"><thead><tr><th>#</th><th>${L('من', 'From')}</th><th>${L('إلى', 'To')}</th><th>L m</th><th>${L('النوع', 'Type')}</th><th>${L('السبب', 'Why')}</th></tr></thead><tbody>
      ${ls.map((l, i) => `<tr><td>${esc(l.id ?? i + 1)}</td><td>${esc(l.a?.id ?? '')} (${[l.a?.x, l.a?.y, l.a?.z].map(v => fmt(v, 2)).join(', ')})</td><td>${esc(l.b?.id ?? '')} (${[l.b?.x, l.b?.y, l.b?.z].map(v => fmt(v, 2)).join(', ')})</td><td class="num">${fmt(l.L, 2)}</td><td>${esc(l.type || '')}</td><td>${esc(l.why || '')}</td></tr>`).join('')}</tbody></table>
      <button class="btn" id="rf-link" style="margin-top:6px">🔗 ${L('ربط النودز وإعادة التصميم', 'Connect the nodes and design again')}</button>` : ''}</div>`;
}
function rfAddLinks(M, links) {
  const key = p => [p.x, p.y, p.z].map(v => Math.round(Number(v) * 1000)).join(','), at = new Map(M.nodes.map(n => [key(n), n.id])), ids = new Set(M.nodes.map(n => String(n.id)));
  let nid = M.nodes.reduce((a, n) => Math.max(a, Number(n.id) || 0), 0), mid = M.mems.reduce((a, m) => Math.max(a, Number(m.id) || 0), 0);
  const node = p => { if (p.id != null && ids.has(String(p.id))) return String(p.id); const k = key(p); if (at.has(k)) return String(at.get(k));
    const id = String(++nid); M.nodes.push({ id, x: Number(p.x), y: Number(p.y), z: Number(p.z) }); at.set(k, id); ids.add(id); return id; };
  for (const l of links || []) { const a = node(l.a || {}), b = node(l.b || {}); if (a !== b) M.mems.push({ id: String(++mid), a, b, type: l.type || 'beam', group: '' }); }
  return M;
}
function rfFixWire(root, ctx, box, R, j, rerun) {
  const b = $('#rf-link', root); if (!b) return;
  b.onclick = () => { if (!R.free) return toast(L('الربط للموديل الحر بس', 'Linking is for the free model only'), true); rfAddLinks(R.free, j.fix.links); toast(L('اتضافت الوصلات — بيعيد التصميم', 'Links added — designing again')); rerun(); };
}
// the job finished with an error: show the engine's fix suggestions
{ const base = rfPoll; rfPoll = async function (root, ctx, id) {
    await base(root, ctx, id); if (!RF_NEW) return;
    let j; try { j = await rfGet('/jobs/' + id); } catch (e) { return; }
    if (j.status === 'error' && j.fix) { const R = ctx.est().inputs?._rframe || {}; $('#rf-run', root).innerHTML = rfFixHtml(j); rfFixWire(root, ctx, $('#rf-form', root), R, j, () => { const g = $('#rf-go', root); if (g) { g.disabled = false; g.click(); } }); }
  }; }

// ---------- results: several buildings / zones, free model ----------
{ const base = rfResult; rfResult = function (root, ctx, j) {
    const res = j.result || {}, s = res.summary || {};
    if (!res.estimate && Array.isArray(res.estimates) && res.estimates.length) res.estimate = res.estimates[0];
    const noEst = !res.estimate; if (noEst) res.estimate = [];
    res.files = res.files || [];
    base(root, ctx, j); if (!RF_NEW) return;
    const out = $('#rf-out', root);
    if (noEst) $('#rf-apply', root)?.closest('.panel')?.remove();
    const extra = [];
    if (res.note) extra.push(`<div class="msg wait">ℹ ${esc(res.note)}</div>`);
    if ((res.buildings || []).length > 1 || nz(s.n_buildings) > 1) {
      extra.push(`<div class="panel wide"><h4>🏗 ${L('المباني / المناطق', 'Buildings / zones')} — ${fmt(s.n_buildings || res.buildings.length)}${(s.zones || []).length ? ` · ${s.zones.length} ${L('منطقة', 'zones')}` : ''}</h4>
        <table class="erows"><thead><tr><th>#</th><th>${L('المبنى / المنطقة', 'Building / zone')}</th><th>kg</th><th>kg/m²</th><th>${L('المساحة m²', 'Area m²')}</th><th>OK</th></tr></thead><tbody>
        ${(res.buildings || []).map((b, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(b.name || b.zone || b.building || '')}</td><td class="num">${fmt(b.total_kg)}</td><td class="num">${fmt(b.kg_m2, 1)}</td><td class="num">${fmt(b.area, 1)}</td><td>${b.ok === false ? '⚠' : '✔'}</td></tr>`).join('')}
        <tr><td colspan="2"><b>${L('إجمالي الجوب', 'Job total')}</b></td><td class="num"><b>${fmt(s.total_kg)}</b></td><td class="num">${fmt(s.kg_m2, 1)}</td><td class="num">${fmt(s.area, 1)}</td><td>${s.ok ? '✔' : '⚠'}</td></tr></tbody></table>
        <div class="muted">${L('"حط الأوزان في التسعير" بيحط أرقام المبنى الأول في الاستيميشن دي. باقي المباني ليها أرقامها في الجدول — كل مبنى يتسعّر في الاستيميشن بتاعته.', '"Apply to pricing" puts building 1 into this estimation. The other buildings have their own figures above — price each in its own estimation.')}</div></div>`); }
    const an = (res.analysis || [])[0];
    if (an && (an.members || []).length) {
      const ms = an.members.slice().sort((a, b) => nz(b.uc) - nz(a.uc));
      extra.push(`<div class="panel wide"><h4>📊 ${L('الأعضاء (الأعلى UC الأول)', 'Members (highest UC first)')} — ${ms.length}</h4><div class="tbl-wrap" style="max-height:320px"><table class="erows ltr"><thead><tr><th>ID</th><th>${L('النوع', 'Type')}</th><th>${L('القطاع', 'Section')}</th><th>UC</th><th>Combo</th></tr></thead><tbody>
        ${ms.slice(0, 400).map(m => `<tr><td>${esc(m.id)}</td><td>${esc(m.type || '')}</td><td>${esc(m.section || m.sec || '')}</td><td class="num" style="${nz(m.uc) > 1 ? 'color:#c00;font-weight:bold' : ''}">${fmt(m.uc, 3)}</td><td>${esc(m.combo || m.comb || '')}</td></tr>`).join('')}</tbody></table></div>
        ${(s.notes || []).length ? `<ul class="muted ltr">${s.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div>`); }
    if ((res.links || []).length) extra.push(`<div class="msg ok">🔗 ${L('المحرك ربط لوحده', 'The engine connected')} ${res.links.length} ${L('وصلة', 'link(s)')}</div>`);
    if (res.fix && (res.fix.links || []).length) extra.push(rfFixHtml({ error: L('فيه أعضاء اتسابت برة التصميم لأنها مش واصلة لركيزة', 'Some members were left out because they do not reach a support'), fix: res.fix }));
    if (extra.length) out.insertAdjacentHTML('afterbegin', extra.join(''));
    const R = ctx.est().inputs?._rframe; if (res.fix) rfFixWire(root, ctx, $('#rf-form', root), R || {}, { fix: res.fix }, () => { const g = $('#rf-go', root); if (g) { g.disabled = false; g.click(); } });
    // keep the job summary (zones / buildings) with the estimation
    if (R && ctx.ed) R.summary = { ...(R.summary || {}), ...s, buildings: res.buildings || undefined };
  }; }

// ---------- 3D preview served by the engine ----------
// The page of the engine (read from 1.0.11.13) keeps a memory of its own in the browser. Its first opening ends on a sample free model, that is remembered for every
// building after it, and on a free model it draws nothing of what we send. So for a building it is opened without that memory (sandbox without the page's own storage).
// It still starts on a sample, posts that before it has read ours, and drops a message with the same outline as what it shows.
// So what is written in the program is marked, nothing is taken from the page before it answers with that mark, and then only what is really changed there comes back.
const RF_PV_OWN = ['job', 'name', 'client', 'location'], RF_PV_LOADS = ['DL', 'COLL', 'LR', 'LR_purlin', 'V', 'exposure', 'enclosure', 'seismic', 'Ss', 'S1', 'site', 'R', 'Ie', 'Cd', 'drift', 'defl_roof', 'defl_wind', 'member_type', 'hr_grade', 'bu_grade', 'fdn', 'fdn_qa', 'fdn_depth', 'fdn_fc', 'fdn_fy', 'fdn_cover', 'fdn_types', 'fdn_ties'];
let RF_PV_MARK = Math.floor(Math.random() * 900);
/** The page draws NOTHING of a building whose block wall reaches the eave (it wants half a metre under it), and leaves its last drawing on the screen, which is its own sample.
 * A wall of full height is an ordinary building here, so the picture gets the highest wall it can draw. What is written in the program stays, and a line says so */
function rfPvFit(b, i, notes) {
  if (!/^y/i.test(String(b.block ?? '').trim())) return; b.block = 'Yes'; const h = Number(b.block_h), e = Number(b.eave), top = Number((e - 0.51).toFixed(3));
  if (h > 0 && top > 0 && h >= e - 0.5) { b.block_h = String(top); notes.push({ k: 'block_h', b: i, sent: String(h), shown: String(top) }); }
}
/** why the page would refuse to draw it: the same checks as its own, so that the reason stands on the screen in place of another building */
function rfPvWhy(sent) {
  const out = [], n = v => parseFloat(v), slope = v => { const m = String(v).match(/^([\d.]+)\s*[:/]\s*([\d.]+)$/), x = m ? m[1] / m[2] : n(v); return x < 1 ? x : 1 / x; };
  [sent.fields, ...(sent.buildings || []).map(b => ({ ...sent.fields, ...b }))].forEach((f, i) => { const bad = (k, w) => out.push({ k, b: i, sent: String(f[k] ?? ''), why: w }), has = k => String(f[k] ?? '').trim() !== '';
    for (const k of ['span', 'length', 'eave']) if (!(n(f[k]) > 0)) bad(k, L('لازم رقم أكبر من صفر', 'must be a number above zero'));
    if (has('slope') && !(slope(f.slope) > 0 && slope(f.slope) < 1)) bad('slope', L('لازم زي 1:20', 'must be like 1:20'));
    if (has('bays') && !(/^\d+$/.test(String(f.bays).trim()) ? Number(f.bays) > 0 : rfBays(f.bays).length && rfBays(f.bays).every(x => x > 0))) bad('bays', L('مش مكتوبة صح', 'not written correctly'));
    for (const k of ['purlin_sp', 'girt_sp']) if (has(k) && !(n(f[k]) >= 0.5)) bad(k, L('لازم 0.5 م أو أكتر', 'must be 0.5 m or more'));
    if (f.block === 'Yes' && has('block_h') && !(n(f.block_h) > 0 && n(f.block_h) < n(f.eave) - 0.5)) bad('block_h', L('لازم أقل من الإيف بنص متر', 'must be half a metre under the eave'));
    if (/^y/i.test(String(f.crane ?? ''))) for (const k of ['cr_cap', 'cr_level', 'cr_eout']) if (has(k) && !isFinite(n(f[k]))) bad(k, L('لازم رقم', 'must be a number')); });
  return out;
}
/** ours -> the message. The mark is a millionth of a metre on the height of the block wall: the page compares that box, and nothing is drawn differently */
function rfPvMsg(m, raw) {
  const all = (m.fields ? [m.fields, ...(m.buildings || [])] : m.buildings?.length ? m.buildings : [{}]).map(rfPlain), f = all[0], notes = [];
  all.forEach((b, i) => rfPvFit(b, i, notes));
  if (!raw) { for (const k of RF_PV_OWN) if (String(f[k] ?? '').trim() === '') f[k] = ' '; for (const k of RF_PV_LOADS) if (String(f[k] ?? '').trim() === '' && String(rfDef(k)?.default ?? '') !== '') f[k] = String(rfDef(k).default); }      // an empty box would keep the value of the last building
  RF_PV_MARK = RF_PV_MARK % 999 + 1; const h = Number(f.block_h), mark = Number(((String(f.block_h ?? '').trim() !== '' && isFinite(h) ? h : 3) + RF_PV_MARK * 1e-6).toFixed(6));
  return { mark, notes, msg: { ...m, fields: { ...f, block_h: String(mark) }, buildings: all.slice(1) } };
}
const rfPvSame = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** what changed in the page between two of its answers. rows = the side buildings as the program has them */
function rfPvDiff(last, d, rows) {
  const ch = (a, b) => Object.fromEntries(Object.entries(b || {}).filter(([k, v]) => v != null && rfTxt(v) !== rfTxt(a?.[k]))), out = { type: d.type }, f = ch(last.fields, d.fields), A = last.buildings || [], B = d.buildings || [];
  if (Object.keys(f).length) out.fields = f;
  if (Array.isArray(d.buildings) && !rfPvSame(A, B)) out.buildings = B.map((b, i) => (B.length >= A.length && A[i] && rows[i] ? { ...rows[i], ...ch(A[i], b) } : b));
  for (const k of ['openings', 'free']) if (d[k] && !rfPvSame(last[k], d[k])) out[k] = d[k];
  return Object.keys(out).length > 1 ? out : null;
}
/** which of the values that were sent does the page not show? Compared with its own answer, so a value can never stay behind without a word */
const RF_PV_SHOWN = [...RF_BKEYS.filter(k => !['start', 'block_h', 'roof', 'wall'].includes(k)), ...RF_PV_LOADS, 'wall_bracing', 'int_col_top'];
function rfPvMissed(sent, d) {
  const num = v => (/^-?[\d.]+$/.test(v) ? Number(v) : null), txt = v => String(v ?? '').trim(), slope = v => { const m = v.match(/^([\d.]+)\s*:\s*([\d.]+)$/); return m ? m[1] / m[2] : Number(v); };
  const same = (k, a, b) => (k === 'slope' ? Math.abs(slope(a) - slope(b)) < 1e-4 : k === 'roof_type' ? /^mono/i.test(a) === /^mono/i.test(b) : k === 'bays' && num(a) == null && num(b) == null ? String(rfBays(a)) === String(rfBays(b)) : num(a) != null && num(b) != null ? Math.abs(num(a) - num(b)) < 0.006 : a.toLowerCase().replace(/\s+/g, '') === b.toLowerCase().replace(/\s+/g, ''));
  const one = (s, e, main) => RF_PV_SHOWN.filter(k => (main || RF_BKEYS.includes(k)) && txt(s[k]) !== '' && e && e[k] !== undefined && !(k === 'low_side' && !/^mono/i.test(txt(s.roof_type))) && !same(k, txt(s[k]), txt(e[k]))).map(k => ({ k, sent: txt(s[k]), shown: txt(e[k]) }));
  return [sent.fields, ...(sent.buildings || [])].flatMap((s, i) => { const e = i ? d.buildings?.[i - 1] : d.fields; return e ? one(s, e, !i).map(x => ({ ...x, b: i })) : [{ k: 'building', sent: String(i + 1), shown: '', b: i }]; })
    .concat((sent.openings || []).length === (d.openings || []).length || !Array.isArray(d.openings) ? [] : [{ k: 'openings', sent: String((sent.openings || []).length), shown: String(d.openings.length), b: 0 }]);
}
/** the line above the preview, and the cover over it: the page starts on a sample, and a sample must never stand where the building should be */
function rfPvState(m, cur, d) {
  const el = $('#rf-pv-state', m.el), cover = $('#rf-pv-cover', m.el); if (!el) return; const sent = cur.msg, lr = x => `<bdi dir="ltr">${esc(x)}</bdi>`;
  const name = x => { const f = rfDef(x.k); return `${esc(f ? L(f.ar, f.en) : { building: L('مبنى', 'Building'), openings: L('عدد الفتحات', 'Openings') }[x.k] || x.k)}${x.b ? ` (${L('مبنى', 'building')} ${x.b + 1})` : ''}`; };
  const why = rfPvWhy(sent); if (!d || why.length) {      // with such a value it may answer all the same, and what it draws is not the building
    el.className = 'msg err'; if (cover) cover.textContent = L('المبنى ما اترسمش. السبب مكتوب فوق.', 'The building was not drawn. The reason is written above.');
    el.innerHTML = why.length ? `<b>${L('المعاينة ما قدرتش ترسم المبنى. صلّح دي', 'The preview could not draw the building. Correct this')}:</b> ${why.map(x => `${name(x)} ${lr(x.sent || '—')}: ${esc(x.why)}`).join(L('، ', ', '))}`
      : `<b>${L('المعاينة ما ردتش على البرنامج', 'The preview did not answer the program')}.</b> ${L('اتأكد إن محرك RAFCO-Frame شغال على الجهاز، واقفلها وافتحها تاني.', 'Check that the RAFCO-Frame engine runs on this PC, then close it and open it again.')}`; return; }
  cover?.remove(); const miss = rfPvMissed(sent, d), f = d.fields || {}, notes = cur.notes.map(x => `${name(x)}: ${L('المكتوب', 'written')} ${lr(x.sent)}، ${L('والمعاينة بترسمه', 'and the preview draws')} ${lr(x.shown)} ${L('لأنها مش بترسم بلوك واصل للإيف. المكتوب عندك ما اتغيرش', 'because it draws no block wall up to the eave. What you wrote is unchanged')}`);
  [sent.fields, ...(sent.buildings || [])].forEach((s, i) => { const e = i ? d.buildings?.[i - 1] : d.fields, cut = ['roof', 'wall'].filter(k => String(s[k] ?? '').trim() && e?.[k] != null && String(s[k]).trim() !== String(e[k]).trim()); if (cut.length === 2 && cut.every(k => /^(none|no)$/i.test(String(s[k]).trim()))) notes.push(`${L('مكتوب من غير كسوة، والمعاينة دايمًا بترسم كسوة', 'Written without cladding, and the preview always draws it')}${i ? ` (${L('مبنى', 'building')} ${i + 1})` : ''}`); else for (const k of cut) notes.push(`${name({ k, b: i })}: ${L('المكتوب', 'written')} ${lr(s[k])}، ${L('والمعاينة بترسم', 'and the preview draws')} ${lr(e[k])}`);
    const y = rfBays(s.bays), sum = y.reduce((a, b) => a + b, 0); if (!/^\d+$/.test(String(s.bays ?? '').trim()) && sum > 0 && Math.abs(sum - Number(s.length)) > 0.006) miss.push({ k: 'length', b: i, sent: String(s.length), shown: `${Number(sum.toFixed(3))} (${L('مجموع البواكي', 'sum of the bays')})` }); });
  el.className = miss.length ? 'msg err' : 'msg ok';
  el.innerHTML = (miss.length ? `<b>${L('المعاينة ما أخدتش القيم دي زي ما هي مكتوبة', 'The preview did not take these values as they are written')}:</b> ${miss.map(x => `${name(x)}: ${lr(x.sent)} ${L('والمعاينة بتعرض', 'but it shows')} ${lr(x.shown || '—')}`).join(L('، ', ', '))}`
    : `✔ ${L('المعاينة بتعرض المكتوب في البرنامج', 'The preview shows what is written in the program')}: ${lr(`${f.span} × ${f.length} × ${f.eave} m`)} · ${L('البواكي', 'bays')} ${lr(f.bays)} · ${L('الميل', 'slope')} ${lr(f.slope)} · ${/^mono/i.test(f.roof_type) ? L('ميل واحد', 'single slope') : L('جمالون', 'gable')}`)
    + notes.map(x => `<div class="muted">${x}.</div>`).join('');
}
/** The page is 1 MB and the engine writes it in one go: on some PCs the end of it is cut off (seen on the office PC, 27 Dec 2026, in more than half of the downloads), and the end is the part
 * that listens to us. So the program downloads it itself, tries again at once when it stalls, and keeps the whole page for this version of the engine */
const RF_PV_PAGE = { key: '', html: '', job: null };
const rfPvDb = (mode, fn) => new Promise((res, rej) => { const q = indexedDB.open('rafco-preview', 1); q.onupgradeneeded = () => q.result.createObjectStore('page'); q.onerror = () => rej(q.error);
  q.onsuccess = () => { const db = q.result, tx = db.transaction('page', mode), r = fn(tx.objectStore('page')); tx.oncomplete = () => { db.close(); res(r.result); }; tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); }; }; });
async function rfPvGet(url) {      // one download: given up when nothing more has come for a second
  const c = new AbortController(); let t; const wait = ms => { clearTimeout(t); t = setTimeout(() => c.abort(), ms); };
  try { wait(4000); const r = await fetch(url, { cache: 'no-store', signal: c.signal }); if (!r.ok || !r.body) return ''; const want = Number(r.headers.get('content-length')) || 0, rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { wait(1000); const x = await rd.read(); if (x.done) break; parts.push(x.value); got += x.value.length; }
    const html = await new Blob(parts).text(); return (!want || got >= want) && html.includes('rafco-frame-preview') && html.includes('</script>') ? html : '';
  } catch (e) { return ''; } finally { clearTimeout(t); }
}
function rfPvPage() {
  const url = RF_URL(); if (RF_PV_PAGE.job?.url === url) return RF_PV_PAGE.job.p;
  const p = (async () => {
    const h = await fetch(url + '/health', { cache: 'no-store' }).then(r => r.json()).catch(() => null), key = h?.version ? `${url}|${h.version}` : ''; if (key && RF_PV_PAGE.key === key) return RF_PV_PAGE.html;
    let html = ''; const kept = key ? await rfPvDb('readonly', s => s.get('last')).catch(() => null) : null; if (kept?.key === key && kept?.html) html = kept.html;
    for (let i = 0; i < 12 && !html; i++) html = (await Promise.all([0, 1, 2, 3].map(() => rfPvGet(url + '/preview3d')))).find(Boolean) || '';
    if (html && key) { RF_PV_PAGE.key = key; RF_PV_PAGE.html = html; if (kept?.key !== key) rfPvDb('readwrite', s => s.put({ key, html }, 'last')).catch(() => {}); }
    return html;
  })().finally(() => { RF_PV_PAGE.job = null; });
  RF_PV_PAGE.job = { url, p }; return p;
}
/** the page works out the engine's address from its own, and here it has none */
const rfPvText = html => { const u = JSON.stringify(RF_URL()).replace(/</g, '\\u003c'); return html.replace(/const ENG = \(location\.protocol[^\n]*/, () => `const ENG = ${u};`).replace(/location\.origin \+ '\/jobs\/'/g, () => "ENG + '/jobs/'"); };
function rfPreviewOpen(buildings, openings, on, raw) {
  // inside the app: the desktop shell sends window.open to the outside browser, where the form data cannot reach the page
  const src = raw || { type: 'rafco-frame-preview', fields: buildings[0] || {}, buildings: buildings.slice(1), ...(openings ? { openings } : {}) }, root = $('.rf'), plain = !['free', 'mezz'].includes(root?.dataset.mode);
  const cur = rfPvMsg(src, raw), old = new Set(); let last = null, rows = src.buildings || [], at = Date.now(), heard = 0;
  const m = modal({ wide: true, title: `🧊 ${L('معاينة 3D — RAFCO-Frame', '3D preview — RAFCO-Frame')}`, body: `<div class="msg in" id="rf-pv-state" role="status" style="margin-bottom:6px">${L('بنبعت أرقام المبنى للمعاينة…', 'Sending the building to the preview…')}</div><div class="rf-pv-w">${plain ? `<div id="rf-pv-cover">${L('بنحمّل المعاينة…', 'Loading the preview…')}</div>` : ''}<iframe id="rf-pv" class="rf-pv" ${plain ? '' : `src="${esc(RF_URL())}/preview3d"`} allow="clipboard-write *; fullscreen *"${plain ? ' sandbox="allow-scripts allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox"' : ''}></iframe></div>
    <div class="muted" style="margin-top:4px">${L('لو الشاشة فاضية: اتأكد إن المحرك شغال. وتقدر تاخد صورة من المعاينة (Win+Shift+S) وتلصقها في الكوتيشن.', 'If it stays empty, check that the engine is running. You can take a screenshot of the preview (Win+Shift+S) and paste it into the quotation.')}</div>` });
  m.el.classList.add('rf-pv-modal');
  const f = $('#rf-pv', m.el), send = () => { try { f.contentWindow.postMessage(cur.msg, '*'); } catch (e) { /* */ } };
  let host = false, tries = 0, late = 0; const silent = () => { clearTimeout(late); late = setTimeout(() => { if (!last && f.isConnected && plain) rfPvState(m, cur, null); }, 7000); };
  f.addEventListener('load', () => { if (!f.getAttribute('src')) return; if (host) { host = false; f.contentWindow.postMessage({ type: 'rf-preview-page', html: rfPvText(host_html) }, '*'); return; }
    [0, 600, 1500, 3000].forEach(t => setTimeout(() => { if (!last) send(); }, t)); silent(); });      // once it has answered, sending again would undo what is being changed there
  let host_html = ''; const direct = () => { if (!f.isConnected || heard) return; if (tries++ >= 12) return plain && rfPvState(m, cur, null); if (plain || tries > 1) f.src = `${RF_URL()}/preview3d`; setTimeout(direct, 4000); };      // the engine cuts the end of the page off: ask again
  if (!plain) { $('#rf-pv-state', m.el)?.remove(); direct(); }
  else rfPvPage().then(html => { if (!f.isConnected) return; if (!html) return direct(); host_html = html; host = true; f.src = 'rf_preview.html'; });
  const near = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-7, geo = d => ['span', 'length', 'eave'].every(k => cur.msg.fields[k] == null || Math.abs(Number(d.fields?.[k]) - Number(cur.msg.fields[k])) < 0.006);
  const ours = d => (d.fields?.block_h == null ? geo(d) : near(d.fields.block_h, cur.mark));
  const take = d => { if (d.buildings) rows = d.buildings; if (d.openings) rfOpeningsKeep(d); on?.fields?.(d); };
  const answer = d => {
    if (!last) {
      if (!ours(d)) return heard < 6 ? send() : 0;      // its sample: it can read now, so no waiting for the rest of the page
      last = d; if (plain) rfPvState(m, cur, d); if (Date.now() - at < 3500) return; last = { ...cur.msg, fields: { ...cur.msg.fields, ...(d.fields?.roof != null ? { roof: d.fields.roof, wall: d.fields.wall } : {}) }, openings: cur.msg.openings || [] };      // it could not read our values at first: somebody put them right there
    }
    const x = rfPvDiff(last, d, rows); last = d; if (x) { $('#rf-pv-state', m.el)?.remove(); take(x); }      // changed there: the line spoke of the opening
  };
  // N13: what is changed inside the preview comes back to the form (engine sends rafco-frame-fields / -job / -close)
  let origin = ''; try { origin = new URL(RF_URL()).origin; } catch (e) { /* */ }
  const lis = ev => { if (ev.source !== f.contentWindow || (origin && ev.origin !== (plain ? 'null' : origin))) return; const d = ev.data || {}; if (!heard++) at = Date.now();
    if (d.type === 'rafco-frame-fields') answer(d);
    else if (d.type === 'rafco-frame-job' && d.id) { if (!last || (root?._ctx?.design && Date.now() - at < 6000)) old.add(d.id); if (!old.has(d.id)) on?.job?.(d); }      // on opening it shows its last design again: that is not a design of this building
    else if (d.type === 'rafco-frame-close') m.close(); };
  window.addEventListener('message', lis);
  const obs = new MutationObserver(() => { if (!document.body.contains(f)) { window.removeEventListener('message', lis); obs.disconnect(); } }); obs.observe(document.body, { childList: true, subtree: true });
}

// ---------- DXF (wire frame) → nodes / members ----------
function rfDxfModel(text, unit) {
  const L2 = text.split(/\r?\n/); const ents = []; let i = 0, inEnt = false;
  while (i < L2.length - 1) { const code = L2[i].trim(), val = L2[i + 1].trim(); i += 2;
    if (code === '2' && val === 'ENTITIES') inEnt = true; if (code === '0' && val === 'ENDSEC') inEnt = false;
    if (!inEnt) continue;
    if (code === '0') ents.push({ t: val, g: [] }); else if (ents.length) ents[ents.length - 1].g.push([+code, val]); }
  const segs = []; let poly = null;
  const gv = (e, c) => { const x = e.g.find(p => p[0] === c); return x ? x[1] : null; };
  for (const e of ents) {
    const layer = gv(e, 8) || '';
    if (e.t === 'LINE') segs.push({ a: [+gv(e, 10), +gv(e, 20), +(gv(e, 30) || 0)], b: [+gv(e, 11), +gv(e, 21), +(gv(e, 31) || 0)], layer });
    else if (e.t === 'LWPOLYLINE') { const z = +(gv(e, 38) || 0), pts = []; let x = null; e.g.forEach(([c, v]) => { if (c === 10) x = +v; if (c === 20 && x != null) { pts.push([x, +v, z]); x = null; } });
      const closed = (+(gv(e, 70) || 0) & 1) === 1; for (let k = 1; k < pts.length; k++) segs.push({ a: pts[k - 1], b: pts[k], layer }); if (closed && pts.length > 2) segs.push({ a: pts[pts.length - 1], b: pts[0], layer }); }
    else if (e.t === 'POLYLINE') poly = { layer, pts: [], closed: (+(gv(e, 70) || 0) & 1) === 1 };
    else if (e.t === 'VERTEX' && poly) poly.pts.push([+gv(e, 10), +gv(e, 20), +(gv(e, 30) || 0)]);
    else if (e.t === 'SEQEND' && poly) { for (let k = 1; k < poly.pts.length; k++) segs.push({ a: poly.pts[k - 1], b: poly.pts[k], layer: poly.layer }); if (poly.closed && poly.pts.length > 2) segs.push({ a: poly.pts[poly.pts.length - 1], b: poly.pts[0], layer: poly.layer }); poly = null; } }
  const mx = segs.reduce((a, s) => Math.max(a, ...s.a.map(Math.abs), ...s.b.map(Math.abs)), 0);
  const k = unit === 'mm' || (unit === 'auto' && mx > 500) ? 0.001 : 1;
  const nodes = [], at = new Map(), key = p => p.map(v => Math.round(v * k * 1000)).join(',');
  const node = p => { const kk = key(p); if (at.has(kk)) return at.get(kk); const id = String(nodes.length + 1); nodes.push({ id, x: Math.round(p[0] * k * 1000) / 1000, y: Math.round(p[1] * k * 1000) / 1000, z: Math.round(p[2] * k * 1000) / 1000 }); at.set(kk, id); return id; };
  const mems = [], seen = new Set();
  for (const s of segs) { if (![...s.a, ...s.b].every(isFinite)) continue; const a = node(s.a), b = node(s.b); if (a === b) continue; const sk = a < b ? a + '|' + b : b + '|' + a; if (seen.has(sk)) continue; seen.add(sk);
    const dx = (s.b[0] - s.a[0]) * k, dy = (s.b[1] - s.a[1]) * k, dz = (s.b[2] - s.a[2]) * k, len = Math.hypot(dx, dy, dz) || 1, ly = s.layer.toUpperCase();
    const type = /BRAC|BR\b|X-?BR/.test(ly) ? 'brace' : /COL/.test(ly) ? 'column' : /BEAM|RAFT|GIRD|JOIST/.test(ly) ? 'beam' : Math.abs(dz) / len > 0.9 ? 'column' : Math.abs(dz) / len < 0.1 ? 'beam' : 'brace';
    mems.push({ id: String(mems.length + 1), a, b, type, group: /^(0|DEFPOINTS)$/i.test(s.layer) ? '' : s.layer }); }
  return { nodes, mems };
}
