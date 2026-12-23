/* RAFCO ERP 2.32 — RAFCO-Frame engine 0.9.9 → 0.9.12 (3D AutoCAD model, column struts, STAAD.Pro files)
   and rafco ai → RAFCO-Frame model → 3D preview (docs/ERP_PROMPT_ALL_engine_0.9.9-0.9.12.md). */
'use strict';

const rfHas = v => !!RF_FV && rfVer(RF_FV) >= rfVer(v);

// ---------- A + D: kinds of the new result files (internal: saved with the estimation, never in the client copy) ----------
Object.assign(RF_KIND, { model3d: L('موديل 3D (AutoCAD)', '3D Model (AutoCAD)'), staad: L('موديل STAAD Pro', 'STAAD.Pro model') });
function rfKindLabel(f) {
  if (f.kind === 'staad') return f.view === '2d' ? L('موديل STAAD Pro (فريمات 2D زي النوتة الحسابية)', 'STAAD.Pro frames (2D, as calc note)') : L('موديل STAAD Pro (3D للمبنى كله)', 'STAAD.Pro model (3D building)');
  if (f.kind === 'model3d') return RF_KIND.model3d + (f.format ? ` — ${String(f.format).toUpperCase()}` : '');
  return RF_KIND[f.kind] || f.kind;
}
// the options the job asks for, by engine version
function rfExtraOpt(box) {
  const o = {};
  if (rfHas('0.9.9')) o.model3d = $('#rf-m3', box)?.checked !== false;
  if (rfHas('0.9.12')) o.staad = !!$('#rf-std', box)?.checked;
  return o;
}
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
    base(box, ctx, R, ro);
    const rt = box.closest('.rf'); if (rt) rt._ctx = ctx;
    const cn = $('#rf-cn', box)?.closest('label'); if (!cn) return;
    const O = R.opts || {};
    let h = '';
    if (rfHas('0.9.9')) h += `<label><input type="checkbox" id="rf-m3" ${O.model3d === false ? '' : 'checked'} ${ro ? 'disabled' : ''}> ${L('اطلع موديل 3D', 'Make the 3D model')} (AutoCAD)</label>`;
    if (rfHas('0.9.12')) h += `<label><input type="checkbox" id="rf-std" ${O.staad ? 'checked' : ''} ${ro ? 'disabled' : ''}> ${L('اطلع موديل STAAD Pro', 'Make the STAAD.Pro model')}</label>`;
    if (h) cn.insertAdjacentHTML('afterend', h);
    $$('#rf-m3,#rf-std', box).forEach(c => c.addEventListener('change', () => { const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), opts: { ...((cur.inputs?._rframe || {}).opts || {}), model3d: $('#rf-m3', box)?.checked !== false, staad: !!$('#rf-std', box)?.checked } } }; if (cur.status !== 'approved') ctx.markDirty(); }));
    // E: make the model from the client files by hand too
    const b3 = $('#rf-3d', box);
    if (b3 && !ro && ctx.r?.id) { b3.insertAdjacentHTML('beforebegin', `<button class="btn ghost sm" id="rf-aim" title="${esc(L('rafco ai يقرا ملفات الكلاينت ويعمل موديل RAFCO-Frame تفتح عليه المعاينة 3D', 'rafco ai reads the client files and makes a RAFCO-Frame model for the 3D preview'))}">✨ ${L('موديل من ملفات العميل', 'Model from client files')}</button>`);
      $('#rf-aim', box).onclick = async e => { const b = e.currentTarget; b.disabled = true; try { await rfAiMake(ctx.r, { manual: true }); } finally { b.disabled = false; } }; }
  }; }

// ---------- E: rafco ai → RAFCO-Frame model ----------
const RF_AI_FAIL = L('rafco ai ماقدرش يطلع موديل من الملفات دي', 'rafco ai could not make a model from these files');
function rfAiCheck(m) {
  if (!m || typeof m !== 'object') return 'the answer is not a JSON object';
  if (!Array.isArray(m.buildings) || !m.buildings.length) return '"buildings" must have at least one item';
  const num = v => Number.isFinite(Number(v)) && Number(v) > 0;
  for (let i = 0; i < m.buildings.length; i++) { const b = m.buildings[i] || {}, w = `building ${i + 1}`;
    for (const k of ['span', 'length', 'eave']) if (!num(b[k])) return `${w}: "${k}" must be a number > 0`;
    const by = String(b.bays ?? '').trim(); if (!(/^\d+$/.test(by) && Number(by) >= 1) && !/^\s*\d+\s*@\s*[\d.]+/.test(by)) return `${w}: "bays" must be a whole number >= 1 or a text like "10@7.5, 6"`;
    const sl = String(b.slope ?? '').trim(); if (!/^1\s*:\s*[\d.]+$/.test(sl) && !(Number(sl) > 0 && Number(sl) < 1)) return `${w}: "slope" must be like "1:10" or a number between 0 and 1`;
    if (b.cr_count != null && b.cr_count !== '' && !(Number.isInteger(Number(b.cr_count)) && Number(b.cr_count) >= 0 && Number(b.cr_count) <= 3)) return `${w}: "cr_count" must be 0 to 3`;
  }
  return '';
}
function rfAiTidy(m) {   // numbered building names when they repeat; lists everywhere
  const out = { ...m, buildings: m.buildings.map(b => ({ ...b })), openings: Array.isArray(m.openings) ? m.openings : [], uncertain: [].concat(m.uncertain || []), notes: [].concat(m.notes || []) };
  out.sources = Array.isArray(m.sources) ? m.sources : m.sources && typeof m.sources === 'object' ? Object.entries(m.sources).map(([item, v]) => typeof v === 'object' ? { item, ...v } : { item, value: '', from: String(v) }) : [];
  const names = out.buildings.map(b => String(b.building || '').trim());
  if (out.buildings.length > 1 && (new Set(names).size < names.length || names.some(n => !n))) out.buildings.forEach((b, i) => { b.building = `B${String(i + 1).padStart(2, '0')}`; });
  out.buildings.forEach(b => { if (b.cr_count != null && b.cr_count !== '') b.cr_count = String(b.cr_count); if (Number(b.cr_count) > 0 && !b.crane) b.crane = 'Yes'; rfAiClad(b); });
  return out;
}
// 2.37 (N107): the cladding as RAFCO-Frame writes it ("sandwich panel 50 mm") + the panel fields (core, skins …),
// so a free text like "50 mm PIR sandwich panel" never falls back to the engine default (75 mm)
function rfAiClad(b) {
  for (const k of ['roof', 'wall']) {
    const v = String(b[k] ?? '').trim(); if (!v) continue;
    if (/^(none|no|-|0)$/i.test(v)) { b[k] = 'none'; continue; }
    const core = (v.match(/\b(PIR|PUR|PU|ROCK\s*WOOL|ROCKWOOL|ROCKWALL|EPS|MINERAL\s*WOOL)\b/i) || [])[1];
    if (core && !b.panel_core) b.panel_core = /rock|mineral/i.test(core) ? 'Rockwool' : /pur?$/i.test(core) && !/pir/i.test(core) ? 'PU' : core.toUpperCase();
    const skin = (v.match(/[-–]\s*([\d.]+)\s*mm\s*$/i) || v.match(/([\d.]+)\s*mm\s*(?:skin|sheet|steel)/i) || [])[1];
    if (skin && !b.skin_out && Number(skin) < 2) b.skin_out = Number(skin);
    if (/sandwich|insulat|panel|PIR|PU\b|rock/i.test(v)) { const t = (v.replace(/[-–]\s*[\d.]+\s*mm\s*$/i, '').match(/(\d{2,3})\s*(?:mm)?/) || [])[1]; b[k] = t ? `sandwich panel ${t} mm` : 'sandwich panel 50 mm'; }
    else if (/single|skin|corrug|trapez|sheet/i.test(v)) { const t = (v.match(/([\d.]+)\s*mm/) || [])[1]; b[k] = t ? `single skin ${t} mm` : 'single skin 0.5 mm'; }
  }
  for (const k of ['panel_density', 'skin_out', 'skin_in']) if (b[k] != null && b[k] !== '' && Number.isFinite(Number(b[k]))) b[k] = Number(b[k]);
  return b;
}
// 2.37 (N107): empty cladding cells of the estimation get the client's cladding (B16 roof, B17 wall, the rest in _cspec) — never over a value
async function rfAiCladToEst(r, m) {
  const { data: ests } = await S.sb.from('estimations').select('id,building,inputs,status').eq('rfq_id', r.id); if (!ests?.length) return;
  const txt = (b, k) => { const v = String(b[k] || ''); const t = (v.match(/(\d[\d.]*)\s*mm/) || [])[1];
    if (/^sandwich/i.test(v)) return `sandwich panel ${t || 50} ${b.panel_core || 'PIR'} - ${b.skin_out || 0.5} mm`;
    if (/^single/i.test(v)) return `single skin - ${t || 0.5} mm`; return ''; };
  for (const e of ests) {
    if (e.status === 'approved') continue;
    const b = m.buildings.find(x => String(x.building || '') === e.building) || m.buildings[0]; if (!b) continue;
    const I = { ...(e.inputs || {}) }; let ch = false;
    for (const [cell, k] of [['SUMMARY!B16', 'roof'], ['SUMMARY!B17', 'wall']]) { const v = txt(b, k); if (v && !String(I[cell] ?? '').trim()) { I[cell] = v; ch = true; } }
    const C = { ...(I._cspec || {}) };
    for (const k of ['skin_colour', 'skin_coat', 'skin_in', 'panel_density', 'cladding_acc']) if (b[k] != null && b[k] !== '' && !String(C[k] ?? '').trim()) { C[k] = String(b[k]); ch = true; }
    if (!ch) continue; I._cspec = C;
    await S.sb.from('estimations').update({ inputs: I, updated_at: new Date().toISOString() }).eq('id', e.id);
  }
}
async function rfAiRow(rfqId) { const { data } = await S.sb.from('rf_ai_models').select('*').eq('rfq_id', rfqId).maybeSingle(); return data || null; }
// the client files rafco ai reads: one copy of each file (same name and size = uploaded again; the list is newest first), 12 at most
function rfAiFiles(all) {
  const seen = new Set();
  return all.filter(f => f.folder === 'rfq' && /\.(pdf|png|jpe?g|webp|xlsx?|csv|docx)$/i.test(f.name) && !/^desktop\.ini$/i.test(f.name) && !/^RAFCO[_ -]/i.test(f.name))
    .filter(f => { if (!Number(f.size)) return true; const k = `${f.name}|${Number(f.size)}`; return !seen.has(k) && !!seen.add(k); }).slice(0, 12);
}
async function rfAiMake(r, o = {}) {
  if (!r?.id || !r.pcode) return;
  const old = await rfAiRow(r.id).catch(() => null);
  if (old?.status === 'edited' && !(await confirmBox(L('فيه موديل rafco ai اتعدل في المعاينة 3D. تستبدله بقراية جديدة من ملفات العميل؟', 'There is a rafco ai model that was edited in the 3D preview. Replace it with a new reading of the client files?')))) return;
  const files = rfAiFiles(await listFiles(r.pcode).catch(() => []));
  if (!files.length) { if (o.manual) toast(L('مفيش ملفات عميل (PDF / صور) في فولدر الطلب', 'No client files (PDF / images) in the RFQ folder'), true); return; }
  const tk = toast(`✨ rafco ai ${L('بيعمل موديل 3D من', 'is making a 3D model from')} ${files.length} ${L('ملف…', 'files…')}`);
  try {
    const items = []; for (const f of files) { try { items.push(await getBlob(f.path)); } catch (e) { console.warn(f.name, e); } }
    const hint0 = `${r.pcode} ${r.project_name || ''}`.trim();
    let m = null, err = '';
    for (let t = 0; t < 2 && !m; t++) {
      const j = await aiRead('rf_model', items, t ? `${hint0}\nYour previous answer was rejected: ${err}. Fix it and answer with the full JSON again.` : hint0).catch(e => ({ _e: e.message }));
      if (j?._e) { err = j._e; if (/صلاحية|kind\?/.test(err)) break; continue; }
      err = rfAiCheck(j); if (!err) m = rfAiTidy(j);
    }
    if (!m) { console.warn('rf_model:', err); if (!o.manual) return toast(RF_AI_FAIL, true);   // 2.35 (N80): a box that stays, with the reason
      return modal({ title: '✨ rafco ai — ' + r.pcode, body: `<div class="msg err">⚠ ${esc(RF_AI_FAIL)}</div><p><b>${L('السبب', 'Reason')}:</b> <span class="ltr">${esc(err || L('مش معروف', 'unknown'))}</span></p><p class="muted">${L('الملفات اللي اتقرت', 'Files read')}: ${files.map(f => esc(f.name)).join(' · ')}</p>` }); }
    const row = { rfq_id: r.id, job_no: r.pcode, revision: (old?.revision ?? -1) + 1, model: m, status: 'new', updated_at: new Date().toISOString() };
    const { error } = await S.sb.from('rf_ai_models').upsert(row, { onConflict: 'rfq_id' }); if (error) throw error;
    rfAiCladToEst(r, m).catch(e => console.warn('clad → est', e));
    toast(`✨ ${L('rafco ai عمل موديل', 'rafco ai made a model')}: ${m.buildings.length} ${L('مبنى', 'buildings')}${m.uncertain.length ? ` — ${m.uncertain.length} ${L('قيمة محتاجة مراجعة', 'values to check')}` : ''}. ${L('افتح المعاينة 3D من تاب RAFCO-Frame', 'Open the 3D preview from the RAFCO-Frame tab')}`);
  } catch (e) { fail(e); } finally { tk?.remove?.(); }
}
window.rfAiAfter = r => rfAiMake(r).catch(e => console.warn('rf_model', e));

// the message for the preview: the estimation's own fields + building 1 of the model; buildings 2.. beside it
function rfAiMsg(f, row) {
  const m = row.model || {};
  return { type: 'rafco-frame-preview', fields: { ...f, ...(m.fields || {}), ...(m.buildings?.[0] || {}) }, buildings: (m.buildings || []).slice(1), openings: m.openings || [] };
}
function rfAiBar(row) {
  const m = row.model || {}, u = m.uncertain || [], n = m.notes || [];
  return `<div class="ai-box rf-aibar"><b>✨ ${L('الموديل ده rafco ai قراه من ملفات الكلاينت. راجع القيم دي:', 'rafco ai read this model from the client files. Check these values:')}</b>
    ${u.length ? `<ul>${u.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${n.length ? `<div class="muted">${n.map(esc).join(' · ')}</div>` : ''}
    ${(m.sources || []).length ? `<button class="btn ghost sm" data-rfsrc>📑 ${L('مصادر القيم', 'Where the values came from')}</button>` : ''}
    <span class="muted" style="float:inline-end">${row.status === 'edited' ? L('النسخة المعدلة', 'edited version') : ''} Rev ${row.revision ?? 0}</span></div>`;
}
function rfAiSources(row) {
  const s = row.model?.sources || [];
  modal({ wide: true, title: `📑 ${L('مصادر القيم', 'Where the values came from')}`, body: `<div class="tbl-wrap"><table class="lines"><thead><tr><th>${L('القيمة', 'Item')}</th><th>${L('الرقم', 'Value')}</th><th>${L('من', 'From')}</th></tr></thead>
    <tbody>${s.map(x => `<tr><td>${esc(x.item || '')}</td><td class="ltr">${esc(x.value ?? '')}</td><td>${esc(x.from || '')}</td></tr>`).join('')}</tbody></table></div>` });
}
async function rfAiSaveEdit(row, d) {
  const m = { ...(row.model || {}) };
  if (Array.isArray(d.buildings) && d.buildings.length) m.buildings = d.buildings.map(x => rfClean(x));
  else if (d.fields) m.buildings = [{ ...(m.buildings?.[0] || {}), ...rfClean(d.fields) }, ...(m.buildings || []).slice(1)];
  if (Array.isArray(d.openings)) m.openings = d.openings;
  row.model = m; row.status = 'edited';
  const { error } = await S.sb.from('rf_ai_models').update({ model: m, status: 'edited', updated_at: new Date().toISOString() }).eq('id', row.id); if (error) console.warn(error);
}

// the 3D preview: open on the rafco ai model when the RFQ has one (frame mode)
{ const base = rfPreviewOpen; rfPreviewOpen = function (buildings, openings, on, x) {
    const row = x?.ai; if (!row) return base(buildings, openings, on);
    const raw = rfAiMsg(buildings[0] || {}, row);
    const on2 = { ...(on || {}), fields: d => { if (on?.fields) on.fields(d); rfAiSaveEdit(row, d); } };
    base(buildings, raw.openings, on2, raw);   // the model's own message: fields + buildings 2..
    const md = [...$$('.rf-pv-modal')].pop(); if (!md) return;
    const f = $('#rf-pv', md);
    f.insertAdjacentHTML('beforebegin', rfAiBar(row));
    const sb = $('[data-rfsrc]', md); if (sb) sb.onclick = () => rfAiSources(row);
    if (row.status === 'new') S.sb.from('rf_ai_models').update({ status: 'opened', updated_at: new Date().toISOString() }).eq('id', row.id).then(() => { row.status = 'opened'; });
  }; }
// hook the 🧊 button of the RAFCO-Frame tab: look up the model first
document.addEventListener('click', async e => {
  const b = e.target.closest('#rf-3d'); if (!b || b._rfai) return;
  const root = b.closest('.rf'); if (!root || root.dataset.mode === 'free') return;
  const ctx = root._ctx; if (!ctx?.r?.id) return;
  e.stopImmediatePropagation(); e.preventDefault();
  const row = await rfAiRow(ctx.r.id).catch(() => null);
  if (!row) { b._rfai = true; b.click(); b._rfai = false; return; }
  const keep = rfPreviewOpen; rfPreviewOpen = (bl, op, on) => { rfPreviewOpen = keep; return keep(bl, op, on, { ai: row }); };
  b._rfai = true; try { b.click(); } finally { b._rfai = false; rfPreviewOpen = keep; }
}, true);
