/* RAFCO ERP — separate buildings in Design. Every separate building has its own model, 3D preview, design, STAAD check and drawings; only spans that share a column line are one model.
   Buildings of one type are designed once: their number is kept with the building (_rframe.count) and goes to the drawing program, which prints it on every sheet.
   RAFCO-Frame puts everything it gets in one model side by side, on shared columns. So when a building holds others beside it and nobody said that they are attached (_rframe.joined), it is asked before a preview or a design, and "separate" gives each its own building.
   No SQL. Loaded after the other design files and before nav.js. */
'use strict';
const sbCount = R => Math.min(500, Math.max(1, Math.round(Number(R?.count)) || 1));
const sbUnsure = R => !!R && !['free', 'mezz'].includes(R.mode) && (R.buildings || []).length > 0 && (!R.joined || R.shared_columns === false);
/** the same building under another name: every value, opening and attached span is equal */
function sbSame(R) {
  const bare = o => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => !['building', 'job', 'rev'].includes(k) && String(v ?? '').trim() !== '').map(([k, v]) => [k, typeof v === 'object' ? v : String(v)]));
  return stKey({ m: R?.mode === 'free' ? R.free || {} : 0, f: bare(R?.fields), b: (R?.buildings || []).map(bare), o: R?.openings || [], s: R?.shared_columns === false });
}
/** [{ building, R }] -> one of each type with its number: B01-1 … B01-4 become B01, 4 of them */
function sbTypes(list) {
  const out = []; for (const x of list) { const key = sbSame(x.R), t = out.find(y => y.key === key); if (t) { t.of.push(x); t.count += sbCount(x.R); } else out.push({ key, of: [x], count: sbCount(x.R) }); }
  const names = new Set(list.map(x => x.building));
  return out.map(t => { const x = t.of[0], cut = x.building.replace(/[-\s]\d+$/, ''), ok = t.of.length > 1 && cut && t.of.every(y => y.building.replace(/[-\s]\d+$/, '') === cut) && !names.has(cut); return { ...x, building: ok ? cut : x.building, count: t.count, of: t.of }; });
}

// ---------- the estimation prices every building by itself, Design makes one model of each type ----------
{ const base = stEstimation; stEstimation = async function (job) {
    const r = await base(job); if (!r.last?.length) return r;
    return { ...r, last: sbTypes(r.last.map(x => ({ ...x, building: x.name }))).map(({ building, count, of, ...x }) => ({ ...x, name: building, R: { ...x.R, ...(count > 1 ? { count } : {}) } })) }; }; }

// ---------- the box above the building ----------
async function sbPutCount(ctx, n) { const cur = ctx.est(), R = { ...(cur.inputs?._rframe || {}) }; if (n > 1) R.count = n; else delete R.count; cur.inputs = { ...cur.inputs, _rframe: R }; ctx.markDirty(); return ctx.save(); }
function sbChip(id, R) { const c = $(`[data-sdm="${id}"]`); if (!c) return; let s = $('[data-sbn]', c); const n = sbCount(R); if (n < 2) return s?.remove(); if (!s) { c.insertAdjacentHTML('beforeend', ' <span data-sbn dir="ltr"></span>'); s = $('[data-sbn]', c); } s.textContent = `× ${n}`; }
const sbSize = f => `<bdi dir="ltr">${esc(String(f?.span ?? '?'))} × ${esc(String(f?.length ?? '?'))} m</bdi>`;
const sbAsk = R => `<b>${L(`المبنى ده فيه ${R.buildings.length + 1} مباني في موديل واحد`, `This building holds ${R.buildings.length + 1} buildings in one model`)}:</b> ${[R.fields, ...R.buildings].map(sbSize).join(L('، ', ', '))}.
  <div>${L('RAFCO-Frame بيرصهم جنب بعض على أعمدة مشتركة. لو هما منفصلين، كل واحد لازم يكون له موديل ومعاينة وتصميم ولوحات لوحده.', 'RAFCO-Frame puts them side by side on shared columns. If they are separate, each needs its own model, preview, design and drawings.')}</div>`;
const sbButtons = `<button class="btn" data-sbs="split">${L('منفصلين: افصلهم', 'Separate: split them')}</button> <button class="btn ghost" data-sbs="join">${L('متصلين فعلًا على أعمدة مشتركة', 'Really attached, on shared columns')}</button>`;
function sbButtonsOn(el, ctx, done) {
  $$('[data-sbs]', el).forEach(b => b.onclick = async () => { $$('[data-sbs]', el).forEach(x => { x.disabled = true; });
    try { if (await (b.dataset.sbs === 'split' ? sbSplit(ctx) : sbJoin(ctx))) done?.(); } catch (e) { fail(e); } finally { $$('[data-sbs]', el).forEach(x => { x.disabled = false; }); } });
}
async function sbDraw(ctx) {
  const at = $('#sd-b'); if (!at || !ctx?.design) return; const R = ctx.est().inputs?._rframe || {}, me = ctx.est().id; let el = $('#sb-box');
  if (!el) { el = document.createElement('div'); el.id = 'sb-box'; el.className = 'panel wide'; el.style.marginBottom = '12px'; at.before(el); }
  sbChip(me, R);
  const n = sbCount(R); el.innerHTML = `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><label for="sb-n"><b>${L('عدد المباني المتشابهة من النوع ده', 'Identical buildings of this type')}</b></label><input id="sb-n" type="number" min="1" max="500" step="1" inputmode="numeric" style="width:90px" value="${n}" ${ctx.ed ? '' : 'disabled'}><span class="muted" id="sb-all"></span></div>
    <div id="sb-same"></div>${sbUnsure(R) ? `<div class="msg wait" id="sb-ask">${sbAsk(R)}${ctx.ed ? `<div style="margin-top:8px">${sbButtons}</div>` : ''}</div>` : ''}`;
  sbButtonsOn(el, ctx);
  $('#sb-n', el).onchange = async e => { const v = Number(e.target.value); if (!Number.isInteger(v) || v < 1 || v > 500) { e.target.value = sbCount(ctx.est().inputs?._rframe); return toast(L('اكتب عدد صحيح من 1 لحد 500', 'Enter a whole number from 1 to 500'), true); } await sbPutCount(ctx, v); sbDraw(ctx); };
  const { data } = await S.sb.from('design_models').select('id,building,inputs').eq('job_id', ctx.job.id).order('id'); if (!data || !el.isConnected || $('#sb-box') !== el) return;
  const rows = stLive(data).map(x => ({ id: x.id, building: x.building, R: x.id === me ? ctx.est().inputs?._rframe || {} : x.inputs?._rframe || {} })); rows.forEach(x => sbChip(x.id, x.R));
  const all = rows.reduce((s, x) => s + sbCount(x.R), 0); if (all > 1) $('#sb-all', el).innerHTML = `${L('في الشغلانة دي', 'In this job')}: ${rows.map(x => `<bdi dir="ltr">${esc(x.building)} × ${sbCount(x.R)}</bdi>`).join(L('، ', ', '))}. ${L('الإجمالي', 'In all')} ${all}`;
  const mine = rows.find(x => x.id === me), twins = mine?.R.fields?.span ? rows.filter(x => x.id !== me && sbSame(x.R) === sbSame(mine.R)) : [];
  if (ctx.ed && twins.length) { $('#sb-same', el).innerHTML = `<div class="msg in">${L('المباني دي زي المبنى ده بالظبط', 'These are exactly like this building')}: <bdi dir="ltr">${twins.map(x => esc(x.building)).join(', ')}</bdi> <button class="btn ghost sm" id="sb-merge">${L('خليهم نوع واحد بعدد', 'Make them one type with a number')} ${twins.reduce((s, x) => s + sbCount(x.R), sbCount(mine.R))}</button></div>`;
    $('#sb-merge', el).onclick = e => { e.target.disabled = true; sbMerge(ctx, twins).catch(fail).finally(() => { e.target.disabled = false; }); }; }
}
/** the twins leave the job the way "remove" does it, so nothing is lost; one with STAAD work of its own stays */
async function sbMerge(ctx, twins) {
  const { data: used, error } = await S.sb.from('st_jobs').select('model_id').in('model_id', twins.map(x => x.id)); if (error) throw error;
  const go = twins.filter(x => !(used || []).some(u => u.model_id === x.id)); if (!go.length) return toast(L('المباني دي عليها شغل STAAD، فمش هتتجمع', 'STAAD work exists on these buildings, so they stay'), true);
  if (!(await sbPutCount(ctx, sbCount(ctx.est().inputs?._rframe) + go.reduce((s, x) => s + sbCount(x.R), 0)))) return;
  for (const x of go) { const { data: now, error: e1 } = await S.sb.from('design_models').select('inputs').eq('id', x.id).single(); if (e1) throw e1; const { error: e2 } = await S.sb.from('design_models').update({ inputs: { ...(now.inputs || {}), removed: { at: new Date().toISOString(), by: S.profile?.full_name || '' } } }).eq('id', x.id); if (e2) throw e2; }
  if (go.length < twins.length) toast(L('مبنى عليه شغل STAAD فضل زي ما هو', 'A building with STAAD work was kept'), true);
  return pageStaadDesign(ctx.job, ctx.est().id);
}
async function sbJoin(ctx) { const cur = ctx.est(); cur.inputs = { ...cur.inputs, _rframe: { ...cur.inputs._rframe, joined: true, shared_columns: true } }; ctx.markDirty(); if (!(await ctx.save())) return false; await pageStaadDesign(ctx.job, cur.id); return true; }
/** each building beside the first becomes a building of the job, with its own openings. Loads and limits, which only the first had, are copied to all */
async function sbSplit(ctx) {
  if (!(await ctx.save())) return false; const cur = ctx.est(), R = cur.inputs?._rframe || {}, parts = stSplit(cur.building, { ...stTake(R), shared_columns: false }); if (parts.length < 2) return false;
  const { data: have, error } = await S.sb.from('design_models').select('id,building,inputs').eq('job_id', ctx.job.id); if (error) throw error;
  const taken = new Set(have.map(x => x.building)), name = (f, i) => { const own = String(f.building || '').trim(); if (own && own !== String(R.fields?.building || '').trim() && !taken.has(own)) return own.slice(0, 60); let k = i + 1; while (taken.has(`${cur.building}-${k}`)) k++; return `${cur.building}-${k}`; };
  const add = parts.slice(1).map((x, i) => { const building = name(R.buildings[i], i + 1); taken.add(building); const { shared_columns: _s, ...m } = x.R; return { job_id: ctx.job.id, building, inputs: stInputs({ ...m, fields: { ...m.fields, building } }) }; });
  const { error: e2 } = await S.sb.from('design_models').insert(add); if (e2) throw e2;
  // the last result was one connected model: it belongs to none of them. The confirmed geometry had a shared side, so it is confirmed again
  const { job: _j, summary: _u, at: _a, files: _f, job_fields: _jf, st_shape: _sh, shared_columns: _c, joined: _jo, geo, ...rest } = R, { more: _m, n: _n, ok: _o, ...g } = geo || {};
  cur.inputs = { ...cur.inputs, _rframe: { ...rest, fields: parts[0].R.fields, buildings: [], openings: parts[0].R.openings, ...(geo ? { geo: g } : {}) } }; ctx.markDirty(); if (!(await ctx.save())) return false;
  toast(`${L('كل مبنى بقى لوحده', 'Each building now stands on its own')}: ${[cur.building, ...add.map(x => x.building)].join(L('، ', ', '))}`); await pageStaadDesign(ctx.job, cur.id); return true;
}
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
    base(box, ctx, R, ro); if (!ctx.design) return; sbDraw(ctx).catch(e => console.warn('buildings', e));
    const B = $('#rf-blds', box.closest('.rf') || box); if (!B || ro) return; let n = (R.buildings || []).length;
    const label = () => { const b = $('#rf-badd', B), t = `➕ ${L('بحر متصل بنفس المبنى (عمود مشترك)', 'A span attached to this building (shared column)')}`; if (!b) return; if (b.textContent !== t) b.textContent = t; b.title = L('مبنى منفصل؟ ضيفه من "مبنى جديد" اللي فوق', 'A separate building? Add it with "New building" above');
      if (!b._sb) { b._sb = true; b.addEventListener('click', () => { const cur = ctx.est(); if (!(cur.inputs?._rframe?.buildings || []).length) cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), joined: true } }; }, true); } };
    label(); new MutationObserver(() => { label(); const k = $$('.rf-bld', B).length; if (k !== n) { n = k; setTimeout(() => { if (B.isConnected) sbDraw(ctx).catch(() => {}); }, 0); } }).observe(B, { childList: true, subtree: true });
    B.addEventListener('change', e => { if (e.target.id === 'rf-shc') setTimeout(() => sbDraw(ctx).catch(() => {}), 0); });
  }; }
// asked before a preview or a design is made of them as one
document.addEventListener('click', e => {
  const b = e.target.closest?.('#rf-3d,#rf-go,[data-so],#so-low'), root = b?.closest('.rf'), ctx = root?._ctx; if (!ctx?.design || !ctx.ed || b.disabled || !sbUnsure(ctx.est().inputs?._rframe)) return;
  e.preventDefault(); e.stopImmediatePropagation(); if ($('#sb-m')) return;
  const m = modal({ title: L('مباني منفصلة ولا متصلة؟', 'Separate or attached?'), body: `<div id="sb-m">${sbAsk(ctx.est().inputs._rframe)}</div>`, foot: sbButtons }); sbButtonsOn(m.el, ctx, () => m.close());
}, true);

// ---------- the number goes to the drawings ----------
/* project.quantity and project.building_types: read by the drawing program from the version after c0c11c85fa2a. That one and the earlier ones refuse a field they don't know, and print QUANTITY 1 */
const SB_OLD_TOOLS = [...DD_OLD_TOOLS_5, 'f42413effba2', '2bdc704fb0a9', 'c0c11c85fa2a'], sbTool = v => !!pdText(v) && !SB_OLD_TOOLS.includes(pdText(v));
function sbQuantity(d, building, types) {
  const me = types.find(t => t.name === building); if (!me || !sbTool(PD.tool)) return d;
  d.project = { ...d.project, quantity: me.quantity, ...(types.length > 1 ? { building_types: types.map(t => ({ name: t.name, quantity: t.quantity, ...(t === me ? { this: true } : {}) })) } : {}) }; return d;
}
{ const base = ddSource; ddSource = function (ctx, j, row) { const r = base(ctx, j, row); if (!r.design) return r;
    return { ...r, design: async () => { const d = await r.design(); if (!sbTool(PD.tool)) return d; const { data, error } = await S.sb.from('design_models').select('id,building,inputs').eq('job_id', ctx.job.id).order('id'); if (error) throw error;
      return sbQuantity(d, ctx.est().building, stLive(data).map(x => ({ name: x.building, quantity: sbCount(x.id === ctx.est().id ? ctx.est().inputs?._rframe : x.inputs?._rframe) }))); } }; }; }
// Estimation has a row for every building. The proposal drawings of one say how many are exactly like it
{ const base = pdOrder; pdOrder = async function (ctx, j, design) {
    return base(ctx, j, async () => { const d = await design(); if (ctx.design || !sbTool(PD.tool) || d?.schema !== 'rafco-design') return d; const me = ctx.est();
      const { data, error } = await S.sb.from('estimations').select('id,building,rev,inputs').eq('rfq_id', ctx.r.id).order('id'); if (error) { console.warn('quantity', error); return d; }
      const last = new Map(); for (const x of data || []) { const was = last.get(x.building); if (x.id === me.id || (was?.id !== me.id && (!was || (x.rev ?? 0) >= (was.rev ?? 0)))) last.set(x.building, x.id === me.id ? me : x); }
      const rows = [...last.values()].filter(x => x.inputs?._rframe?.fields?.span).map(x => ({ building: x.building, R: x.inputs._rframe })), types = sbTypes(rows).map(t => ({ name: t.building, quantity: t.count, has: t.of.some(x => x.building === me.building) })), mine = types.find(t => t.has);
      return mine ? sbQuantity(d, mine.name, types) : d; }); }; }
{ const base = ddPanel; ddPanel = async function (stBox, root, ctx, j) {
    await base(stBox, root, ctx, j); const el = stBox.parentElement?.querySelector('#dd-box'); if (!el || !$('#dd-go,#dd-ok,#dd-x', el)) return;
    const n = sbCount(ctx.est().inputs?._rframe), row = await stLast(ctx); if (!row || !el.isConnected) return; let text = '';
    if (!sbTool(PD.tool)) { if (n > 1) text = L(`نسخة برنامج الرسم الحالية بتكتب الكمية 1 على اللوحات. عدد المباني (${n}) هيتكتب لوحده من النسخة الجاية.`, `The present version of the drawing program prints QUANTITY 1 on the sheets. The number of buildings (${n}) is printed from its next version.`); }
    else { const { data } = await S.sb.from('draw_jobs').select('id,q:design->project->quantity').eq('st_job', row.id).eq('options->>kind', 'design').is('approves', null).neq('status', 'cancelled').order('id', { ascending: false }).limit(1), d = data?.[0]; if (!el.isConnected) return;
      if (d && Number(d.q || 1) !== n) { text = L(`الرسومات دي مطلوبة لعدد ${d.q || 1} مبنى، والمكتوب دلوقتي ${n}. ارسمها تاني قبل الاعتماد.`, `These drawings were ordered for ${d.q || 1} building(s), and ${n} is written now. Draw them again before the approval.`); $('#dd-ok', el)?.remove(); } }
    $('#sb-dd', el)?.remove(); if (text) $('h4', el).insertAdjacentHTML('afterend', `<div class="msg wait" id="sb-dd">${text}</div>`); }; }
