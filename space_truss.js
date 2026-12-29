/* RAFCO ERP — SPACE TRUSS, RAFCO-Frame engine 1.0.11.22 (Rafco Frame's ERP_FIELDS_space_truss_1.0.11.22.md).
   A second kind of design in the estimation's RAFCO-Frame tab. It has its own boxes, request, result and saved data (inputs._sptruss),
   so nothing of the building design (inputs._rframe, its cells, its drawings) is read or written by it.
   It shows only when the engine that answers is 1.0.11.22 or later: an older one ignores options.space_truss and designs a building.
   No drawings, price, IFC, shop files, connections or editor for this type. Loaded after the other design files and before nav.js. */
'use strict';

const ST3_MIN = [1, 0, 11, 22];
// rfVer of rframe2.js reads three parts only
const st3Has = v => { const p = String(v || '').split(/[.\-+]/).map(x => parseInt(x, 10) || 0); for (let i = 0; i < 4; i++) if ((p[i] || 0) !== ST3_MIN[i]) return (p[i] || 0) > ST3_MIN[i]; return true; };
const ST3_META = ['name', 'job', 'client'];
const ST3_LOADS = ['DL', 'COLL', 'LR', 'V', 'exposure', 'enclosure', 'drift', 'seismic'];
// key, ar, en, unit, kind (n = number, t = text, l:.. = list), required, default, min, max
const ST3_F = [
  ['length', 'الطول الكلي (بالكانتليفر)', 'Total length (with cantilevers)', 'm', 'n', true, '', 3, 300],
  ['width', 'العرض الكلي (بالكانتليفر)', 'Total width (with cantilevers)', 'm', 'n', true, '', 3, 300],
  ['depth', 'الديبث (بين محاور الطبقتين)', 'Depth (between the two layers)', 'm', 'n', true, '', 0.3, 8],
  ['height', 'الارتفاع من الأرض لمحور الطبقة السفلى', 'Height to the bottom layer', 'm', 'n', true, '', 2, 40],
  ['cant_left', 'كانتليفر أول الطول', 'Cantilever, start of length', 'm', 'n', false, 0, 0, 60],
  ['cant_right', 'كانتليفر آخر الطول', 'Cantilever, end of length', 'm', 'n', false, 0, 0, 60],
  ['cant_front', 'كانتليفر أول العرض', 'Cantilever, start of width', 'm', 'n', false, 0, 0, 60],
  ['cant_back', 'كانتليفر آخر العرض', 'Cantilever, end of width', 'm', 'n', false, 0, 0, 60],
  ['bays_length', 'مسافات الأعمدة في الطول', 'Column spacings along the length', '', 't', false, 1],
  ['bays_width', 'مسافات الأعمدة في العرض', 'Column spacings along the width', '', 't', false, 1],
  ['module', 'الموديول (فاضي = الأخف)', 'Module (empty = lightest)', 'm', 'n', false, '', 0.5, 6],
  ['bearing', 'الأعمدة شايلة أنهي طبقة', 'Columns carry which layer', '', 'l:auto,bottom,top', false, 'auto'],
  ['member', 'قطاع أعضاء الشبكة', 'Grid member section', '', 'l:pipe,shs', false, 'pipe'],
  ['column_member', 'قطاع الأعمدة', 'Column section', '', 'l:pipe,shs', false, 'pipe'],
  ['sizes', 'أقصى عدد مقاسات للشبكة', 'Most section sizes in the grid', '', 'n', false, 4, 1, 12],
  ['defl', 'حد الترخيم: البحر على', 'Deflection limit: span over', '', 'n', false, 240, 100, 1000],
];
const ST3_GRID = new Set(['cant_left', 'cant_right', 'cant_front', 'cant_back', 'bays_length', 'bays_width']);      // columns typed by hand replace these
const ST3_LBL = { auto: L('أوتوماتيك', 'Auto'), bottom: L('السفلى', 'Bottom'), top: L('العليا', 'Top'), pipe: L('مواسير', 'Pipe'), shs: L('مربع SHS', 'SHS') };
const ST3_NODES = L('العُقد (nodes) مش متصممة، ووزنها مش داخل في الإجمالي.', 'The nodes are not designed, and their weight is not in the total.');
if (typeof RF_KIND === 'object') for (const [k, v] of [['view3d', L('موديل 3D للعرض', '3D view model')], ['reactions', L('ردود الأفعال (Excel)', 'Reactions (Excel)')]]) RF_KIND[k] = RF_KIND[k] || v;
if (typeof RF_KIND === 'object') RF_KIND.member_forces = L('قوى أطراف الأعضاء عند كل عقدة (Excel)', 'Member end forces at every node (Excel)');

// columns typed as one "x, y" on each line (or the JSON list [[x, y], ..])
function st3Columns(text) {
  const t = String(text || '').trim(); if (!t) return null;
  const bad = () => new Error(L('أماكن الأعمدة: اكتب كل عمود في سطر، الأول x وبعده y، زي 3, 0', 'Columns: one on each line, x then y, like 3, 0'));
  let rows;
  if (t.startsWith('[')) { try { rows = JSON.parse(t); } catch (e) { throw bad(); } }
  else rows = t.split(/[\n;]+/).map(s => s.trim()).filter(Boolean).map(s => s.split(/[\s,،]+/).filter(Boolean).map(Number));
  if (!Array.isArray(rows) || rows.some(r => !Array.isArray(r) || r.length !== 2 || r.some(n => typeof n !== 'number' || !isFinite(n)))) throw bad();
  if (rows.length < 3) throw new Error(L('أماكن الأعمدة: ٣ أعمدة على الأقل ومش على خط واحد', 'Columns: at least 3, not on one line'));
  return rows;
}

// the request from what is typed: { fields, options }. A wrong box throws, with .key = the box
function st3Request(v) {
  const no = (key, msg) => Object.assign(new Error(msg), { key });
  let columns = null; try { columns = st3Columns(v.columns); } catch (e) { throw Object.assign(e, { key: 'columns' }); }
  const st = {};
  for (const [k, ar, en, , kind, req, , min, max] of ST3_F) {
    if (columns && ST3_GRID.has(k)) continue;
    const s = String(v.st?.[k] ?? '').trim(), name = L(ar, en);
    if (s === '') { if (req) throw no(k, `${name}: ${L('مطلوب', 'required')}`); continue; }
    if (kind === 'n') { const n = Number(s); if (!isFinite(n) || n < min || n > max) throw no(k, `${name}: ${L(`من ${min} لـ ${max}`, `from ${min} to ${max}`)}`); st[k] = n; }
    else if (k.startsWith('bays_')) { const x = s.replace(/\s+/g, ''); if (!/^\d+(\.\d+)?([+,]\d+(\.\d+)?)*$/.test(x)) throw no(k, `${name}: ${L('اكتب عدد البايات (2) أو المسافات (15+15)', 'write the number of bays (2) or the spacings (15+15)')}`); st[k] = /^\d+$/.test(x) ? Number(x) : x; }
    else st[k] = s;
  }
  if (columns) st.columns = columns;
  const fields = {};
  for (const [k, val] of Object.entries(v.fields || {})) { const s = String(val ?? '').trim(); if (s !== '') fields[k] = s; }
  if (!/^y/i.test(fields.seismic || '')) for (const k of RF_SEIS) delete fields[k];
  return { fields, options: { space_truss: st, staad: !!v.staad } };
}

const st3Saved = ctx => ctx.est().inputs?._sptruss || {};
function st3Keep(ctx, patch) {
  const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _sptruss: { ...(cur.inputs?._sptruss || {}), ...patch } };
  if (ctx.ed && cur.status !== 'approved') ctx.markDirty();
}

// the switch above the building form
function st3Install(root, ctx) {
  if (ctx.design || !root || $('#st3-sw', root)) return;
  const R = st3Saved(ctx), ok = st3Has(RF_FV); if (!ok && !R.summary) return;
  const anchor = $('#rf-form', root); if (!anchor) return;
  anchor.insertAdjacentHTML('beforebegin', `<div class="chips rf-mode" id="st3-sw"><span class="chip" data-st3="0">🏭 ${L('مبنى', 'Building')}</span><span class="chip" data-st3="1">🕸 Space Truss</span></div><div id="st3-box"></div>`);
  let drawn = false;
  const show = on => {
    root.classList.toggle('st3-on', on); $$('[data-st3]', root).forEach(c => c.classList.toggle('on', (c.dataset.st3 === '1') === on));
    if (on && !drawn) { drawn = true; st3Draw($('#st3-box', root), ctx, ok); }
  };
  $$('[data-st3]', root).forEach(c => c.onclick = () => { const on = c.dataset.st3 === '1'; if (ctx.ed && !!st3Saved(ctx).on !== on) st3Keep(ctx, { on }); show(on); });
  show(!!R.on);
}

function st3Draw(box, ctx, engineOk) {
  const R = st3Saved(ctx), ro = !ctx.ed || !engineOk, dis = ro ? 'disabled' : '', est = ctx.est();
  const F = { ...rfPrefill(ctx, {}), ...(R.inputs?.fields || {}) }, V = R.inputs?.st || {};
  const own = (k, val, attr) => { const d = typeof rfDef === 'function' && rfDef(k);
    if (d) return rfFieldHtml(d, val ?? d.default ?? '', `${attr}="${k}"`, dis);
    return `<div class="ef" data-k="${k}"><label>${esc(k)}</label><input ${attr}="${k}" class="ltr" value="${esc(val ?? '')}" ${dis}></div>`; };
  const truss = ([k, ar, en, unit, kind, req, def]) => { const v = String(V[k] ?? def ?? ''), lab = `<label>${esc(L(ar, en))}${req ? ' <b class="neg">*</b>' : ''}${unit ? ` <span class="muted ltr">${unit}</span>` : ''}</label>`;
    const ctl = kind.startsWith('l:') ? `<select data-st3f="${k}" ${dis}>${kind.slice(2).split(',').map(o => `<option value="${o}" ${o === v ? 'selected' : ''}>${esc(ST3_LBL[o] || o)}</option>`).join('')}</select>`
      : `<input data-st3f="${k}" class="${kind === 'n' ? 'num' : 'ltr'}" value="${esc(v)}" ${dis}>`;
    return `<div class="ef" data-k="${k}">${lab}${ctl}</div>`; };
  const pick = keys => ST3_F.filter(f => keys.includes(f[0])).map(truss).join('');
  const panel = (h, inner) => `<div class="panel"><h4>${h}</h4><div class="efs">${inner}</div></div>`;
  box.innerHTML = `<div class="msg wait" id="st3-nodes">⚠ ${ST3_NODES} ${L('ومفيش رسومات ولا تسعير ولا وصلات للنوع ده.', 'This type also has no drawings, price or connections.')}</div>
    ${engineOk ? '' : `<div class="msg err">${L('المحرك المتصل دلوقتي أقدم من 1.0.11.22، فالأرقام للعرض بس.', 'The connected engine is older than 1.0.11.22, so this is shown only.')}</div>`}
    <div class="panels">
      ${panel(`📐 ${L('الأبعاد', 'Size')}`, pick(['length', 'width', 'depth', 'height']))}
      <div class="panel"><h4>🏛 ${L('الأعمدة والكانتليفر', 'Columns and cantilevers')}</h4><div class="efs">${pick([...ST3_GRID])}</div>
        <div class="muted">${L('x مع الطول و y مع العرض من ركن السقف. المسافات مجموعها = الطول (أو العرض) ناقص الكانتليفرين. اكتب عدد البايات (2) أو المسافات (15+15).', 'x runs along the length, y along the width, from a roof corner. Spacings add up to the length (or width) less the two cantilevers. Write the number of bays (2) or the spacings (15+15).')}</div>
        <label style="display:block;margin-top:6px">${L('أو أماكن الأعمدة بالإحداثيات (كل عمود في سطر: x, y) — بتلغي الكانتليفر والمسافات اللي فوق', 'Or column positions (one per line: x, y) — replaces the cantilevers and spacings above')}</label>
        <textarea data-st3cols class="ltr" rows="4" style="width:100%" placeholder="3, 3&#10;18, 3&#10;33, 21" ${dis}>${esc(R.inputs?.columns || '')}</textarea></div>
      ${panel(`🕸 ${L('الشبكة', 'Grid')}`, pick(['module', 'bearing', 'member', 'column_member', 'sizes', 'defl']))}
      ${panel(`🗂 ${L('المشروع', 'Project')}`, ST3_META.map(k => own(k, F[k], 'data-st3p')).join(''))}
      ${panel(`🌬 ${L('الأحمال', 'Loads')}`, ST3_LOADS.concat(RF_SEIS).map(k => own(k, F[k], 'data-st3p')).join(''))}
    </div>
    ${ro ? '' : `<div style="display:flex;gap:10px;align-items:center;margin:8px 0;flex-wrap:wrap"><label><input type="checkbox" id="st3-std" ${R.inputs?.staad ? 'checked' : ''}> ${L('اطلع موديل STAAD Pro', 'Make the STAAD.Pro model')}</label>
      <div class="grow"></div><button class="btn" id="st3-go">▶ ${L('صمّم الـ Space Truss', 'Design the space truss')}</button></div>`}
    <div id="st3-run"></div><div id="st3-out"></div>`;
  const values = () => ({ st: Object.fromEntries($$('[data-st3f]', box).map(i => [i.dataset.st3f, i.value.trim()])), fields: Object.fromEntries($$('[data-st3p]', box).map(i => [i.dataset.st3p, i.value.trim()])),
    columns: $('[data-st3cols]', box).value, staad: !!$('#st3-std', box)?.checked });
  const vis = () => {
    const byHand = !!$('[data-st3cols]', box).value.trim(); $$('[data-st3f]', box).forEach(i => { if (ST3_GRID.has(i.dataset.st3f)) i.disabled = ro || byHand; });
    const q = /^y/i.test($('[data-st3p="seismic"]', box)?.value || ''); $$('[data-st3p]', box).forEach(i => { if (RF_SEIS.includes(i.dataset.st3p)) i.closest('.ef').style.display = q ? '' : 'none'; });
  };
  box.onchange = () => { vis(); if (!ro) st3Keep(ctx, { inputs: values() }); };
  vis();
  if (!ro) $('#st3-go', box).onclick = async () => {
    const run = $('#st3-run', box), typed = values();
    $$('.st3-bad', box).forEach(x => x.classList.remove('st3-bad'));
    let id;                                                // app.js keeps the button closed while this runs: don't disable it here, it would stay disabled
    try { const body = st3Request(typed); const res = await rfPost('/jobs', body); if (!res?.id) throw new Error(res?.error || L('المحرك رجّع خطأ', 'The engine returned an error')); id = res.id; }
    catch (e) { return st3Error(box, e); }
    run.innerHTML = ''; st3Keep(ctx, { on: true, inputs: typed, job: id, at: new Date().toISOString(), summary: null, reactions: null, files: [] });
    st3Poll(box, ctx, id);
  };
  if (R.summary) st3Result(box, ctx, { summary: R.summary, reactions: R.reactions }, null);
  if (R.job) st3Poll(box, ctx, R.job, true);
}

// the engine's message begins with space_truss.<key> for a wrong input: that box is marked
function st3Error(box, e) {
  const key = e.key || String(e.message || '').match(/space_truss\.(\w+)/)?.[1], el = key && (key === 'columns' ? $('[data-st3cols]', box) : $(`[data-st3f="${key}"]`, box));
  if (el) { el.classList.add('st3-bad'); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  $('#st3-run', box).innerHTML = `<div class="ai-box neg">⚠ ${esc(e.message || e)}</div>`;
}

async function st3Poll(box, ctx, id, again) {
  const run = $('#st3-run', box), busy = on => { const b = $('#st3-go', box); if (b) b.disabled = on; };
  let lost = 0;
  for (;;) {
    if (!document.body.contains(box) || String(st3Saved(ctx).job) !== String(id)) return;
    let j; try { j = await rfGet('/jobs/' + id); } catch (e) {
      if (again) return;                                   // an old job of another PC's engine: the saved summary stays
      if (++lost <= 24) { run.innerHTML = `<div class="ai-box">${L('الاتصال قطع. RAFCO-Frame مكمل لوحده، والشاشة بتحاول تتصل تاني.', 'The connection dropped. RAFCO-Frame carries on by itself, and the screen is reconnecting.')}</div>`; await new Promise(r => setTimeout(r, 5000)); continue; }
      busy(false); run.innerHTML = `<div class="ai-box neg">⚠ ${esc(e.message)}</div>`; return; }
    lost = 0;
    if (j.status === 'done') {
      busy(false); run.innerHTML = '';
      if (!j.result?.space_truss) { run.innerHTML = `<div class="ai-box neg">⚠ ${L('الطلب ده اتعمل على محرك قديم ما يعرفش الـ Space Truss، فالنتيجة مش معتمدة. حدّث RAFCO-Frame على جهاز المكتب لـ 1.0.11.22 وصمّم تاني.', 'An older engine that does not know space trusses took this request, so its result is not used. Update RAFCO-Frame on the office PC to 1.0.11.22 and design again.')}</div>`; return; }
      const res = j.result, reactions = res.analysis?.[0]?.reactions || null;
      if (!again) st3Keep(ctx, { summary: res.summary, reactions });
      return st3Result(box, ctx, { ...res, reactions }, j);
    }
    if (j.status === 'error') { busy(false); return st3Error(box, new Error(j.error || L('التصميم وقف بخطأ', 'The design stopped with an error'))); }
    busy(true);
    run.innerHTML = `<div class="ai-box"><b>${j.status === 'queued' ? '⏳ ' + L('الطلب مستني دوره، والتصميم لسه ما بدأش', 'Waiting for its turn, the design has not started yet') : '⚙ ' + L('بيصمّم…', 'Designing…')}</b><pre class="ltr" style="max-height:160px;overflow:auto;font-size:11px;margin:6px 0 0">${esc((j.log || []).slice(-12).join('\n'))}</pre></div>`;
    await new Promise(r => setTimeout(r, 2000));
  }
}

const st3Cell = v => (v == null ? '' : typeof v === 'number' ? fmt(v, Number.isInteger(v) ? 0 : 2) : typeof v === 'object' ? esc(JSON.stringify(v)) : esc(v));
function st3Table(title, rows, cols) {
  if (!rows?.length) return '';
  const k = cols || [...new Set(rows.flatMap(r => Object.keys(r || {})))];
  return `<div class="panel wide"><h4>${title}</h4><div class="tbl-wrap" style="max-height:320px"><table class="erows ltr"><thead><tr>${k.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${k.map(x => `<td>${st3Cell(r?.[x])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}
function st3SummaryHtml(s) {
  const item = (ar, en, v, d, unit) => (v == null || v === '' ? '' : `<span>${L(ar, en)}: <b>${typeof v === 'number' ? fmt(v, d || 0) : esc(v)}</b>${unit ? ' ' + unit : ''}</span>`);
  return `<div class="ai-box"><b>${s.ok ? '✅ ' + L('التصميم مقفول — كل العناصر UC ≤ 1', 'Design OK — all members UC ≤ 1') : '⚠ ' + L('محتاج مراجعة مهندس', 'Needs an engineer’s review')}</b>
    ${(s.warnings || []).length ? `<ul class="ltr">${s.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    <div style="display:flex;gap:18px;margin-top:6px;flex-wrap:wrap">${item('إجمالي الوزن من غير العُقد', 'Total weight without nodes', s.total_kg, 0, 'kg')}${item('الشبكة', 'Grid', s.grid_kg, 0, 'kg')}${item('الأعمدة', 'Columns', s.column_kg, 0, 'kg')}
      ${item('المساحة', 'Area', s.area, 1, 'm²')}${item('وزن المتر', 'Per m²', s.kg_m2, 1, 'kg/m²')}${item('الموديول', 'Module', s.module, 2, 'm')}${item('الطبقة الشايلة', 'Bearing layer', s.bearing)}
      ${item('العُقد', 'Nodes', s.nodes)}${item('الأعضاء', 'Members', s.members)}${item('عدد الأعمدة', 'Columns', s.columns)}${item('طول العمود', 'Column height', s.column_height, 2, 'm')}${item('qh', 'qh', s.qh, 2)}</div>
    ${(s.notes || []).length ? `<ul class="muted ltr">${s.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div>
    <div class="msg wait">⚠ ${ST3_NODES}</div>`;
}

// res: the engine's result (or what was saved), j: the job while the engine still answers for it
function st3Result(box, ctx, res, j) {
  const s = res.summary || {}, out = $('#st3-out', box), ro = !ctx.ed, R = st3Saved(ctx);
  const files = j ? (res.files || []).filter(f => f.kind !== 'results').concat((res.files || []).filter(f => f.kind === 'results')) : [];
  const re = res.reactions, reactions = Array.isArray(re) ? re : Object.entries(re || {}).map(([support, v]) => ({ support, ...v }));
  const members = (res.analysis?.[0]?.members || []).slice().sort((a, b) => Number(b.uc) - Number(a.uc)).slice(0, 400);
  out.innerHTML = `${st3SummaryHtml(s)}
    ${st3Table(`⚖ ${L('الكميات (من غير العُقد)', 'Quantities (without nodes)')}`, s.quantities)}
    ${st3Table(`⬇ ${L('ردود الأفعال (أكبر قيم مضروبة، kN و kN.m)', 'Reactions (largest factored, kN and kN.m)')}`, reactions)}
    ${st3Table(`📊 ${L('الأعضاء (الأعلى UC الأول)', 'Members (highest UC first)')}`, members, members.length ? ['id', 'type', 'group', 'sec', 'L', 'uc', 'combo', 'Nc_kN', 'Nt_kN', 'klr'] : null)}
    ${files.length ? `<div class="panel wide"><h4>📄 ${L('ملفات التصميم', 'Design files')}</h4><table class="erows"><thead><tr>${ro ? '' : '<th></th>'}<th>${L('الملف', 'File')}</th><th>${L('النوع', 'Kind')}</th><th></th></tr></thead><tbody>
      ${files.map((f, i) => `<tr>${ro ? '' : `<td><input type="checkbox" data-st3s="${i}" ${f.kind === 'results' ? '' : 'checked'}></td>`}<td class="ltr">${esc(f.name)}</td><td>${esc(typeof rfKindLabel === 'function' ? rfKindLabel(f) : f.kind)}</td>
        <td><a class="link" data-st3d="${i}">⬇ ${L('تنزيل', 'Download')}</a>${/\.glb$/i.test(f.view || f.name) ? ` · <a class="link" data-st3v="${i}">🧊 ${L('افتح 3D', 'Open 3D')}</a>` : ''}</td></tr>`).join('')}</tbody></table>
      ${ro ? '' : `<button class="btn ghost" id="st3-save" style="margin-top:6px">📁 ${L('احفظ المختار في فولدر المشروع', 'Save selected to the project folder')}</button>`}</div>` : ''}
    ${rfSavedFiles(R)}`;
  const download = async f => { try { const b = await rfBlob(j.id, f.name), u = URL.createObjectURL(b), x = document.createElement('a'); x.href = u; x.download = f.name; x.click(); setTimeout(() => URL.revokeObjectURL(u), 30000); } catch (e) { fail(e); } };
  $$('[data-st3d]', out).forEach(a => a.onclick = () => download(files[+a.dataset.st3d]));
  $$('[data-st3v]', out).forEach(a => a.onclick = async () => { const f = files[+a.dataset.st3v], name = f.view || f.name; try { const b = await rfBlob(j.id, name); glbView({ name, _bytes: new Uint8Array(await b.arrayBuffer()) }, { original: { name: f.name, download: () => download(f) } }); } catch (e) { fail(e); } });
  const save = $('#st3-save', out); if (save) save.onclick = async () => {
    const pick = $$('[data-st3s]', out).filter(c => c.checked).map(c => files[+c.dataset.st3s]);
    if (!pick.length) return toast(L('اختار ملف واحد على الأقل', 'Pick at least one file'), true);
    if (!ctx.r.pcode) return toast(L('المشروع ملوش كود لسه', 'The project has no code yet'), true);
    save.disabled = true;
    try {
      const fl = []; for (const f of pick) { const b = await rfBlob(j.id, f.name); fl.push(new File([b], f.name, { type: b.type })); }
      const { ok, failed } = await attachFilesSafe(ctx.r.pcode, 'estimation', fl);
      st3Keep(ctx, { files: [...(st3Saved(ctx).files || []).filter(x => !ok.includes(x.name)), ...pick.filter(f => ok.includes(f.name)).map(f => ({ name: f.name, kind: f.kind, at: new Date().toISOString() }))] });
      if (ctx.est().status !== 'approved') await ctx.save(true);
      if (failed.length) toast(L('ملفات ما اترفعتش: ', 'Not uploaded: ') + failed.map(x => x.name).join(', '), true); else toast(L('اتحفظ في فولدر المشروع', 'Saved to the project folder'));
      st3Result(box, ctx, res, j);
    } catch (e) { fail(e); } finally { save.disabled = false; }
  };
}

{ const base = rfForm; rfForm = function (box, ctx, R, ro) { const out = base(box, ctx, R, ro); st3Install(box.closest('.rf'), ctx); return out; }; }
// with no engine the form is never built: a saved space truss is still shown
{ const base = rfTab; rfTab = async function (el, ctx) {
  await base(el, ctx);
  const root = $('.rf', el); if (root && st3Saved(ctx).summary) st3Install(root, ctx);
}; }
