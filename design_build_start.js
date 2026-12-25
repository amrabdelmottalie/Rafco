/* RAFCO ERP — a model that STAAD built becomes the start of the design (after design_build.js).
   Two steps, each pressed by the engineer. 1: the steel lines, loads and answers of the built model are written on RAFCO-Frame's form, and the outside dimensions on the geometry card, where they are confirmed as always.
   2: RAFCO-Frame runs in "check" mode on the built sections. When it is ready the sections and dimensions that came back are compared with the built ones, and its own model goes to the normal STAAD check and approval.
   The built model holds frame axes already, so nothing is taken off a second time. Nothing is approved here, and what RAFCO-Frame cannot take as it was built is refused with the reason. */
'use strict';
const BS_NEAR = (a, b, d) => a != null && b != null && Math.abs(Number(a) - Number(b)) <= d, bsN = (v, d = 3) => String(Number(Number(v).toFixed(d)));
const BS_KIND = new Set(['end', 'interior', 'interior_e']), bsName = (k, g) => syName(`${k}-${g}`);

/** the built sections as options.editor takes them; every doubt is a reason not to go on */
function bsEditor(sec, fl, slope) {
  const bad = [], frames = {}, len = { col: fl.eave_m, raf: (fl.columns_x_m.at(-1) - fl.columns_x_m[0]) / 2 * Math.sqrt(1 + slope * slope) }, src = sec?.frames || {};
  for (const k of ['end', 'interior']) if (!src[k]) bad.push(`${syKind(k) || k}: ${L('مفيش قطاعات في النتيجة', 'no sections in the result')}`);
  for (const [k, groups] of Object.entries(src)) {
    if (!BS_KIND.has(k)) { bad.push(`${k}: ${L('RAFCO-Frame ما بياخدش النوع ده في مبنى عادي', 'RAFCO-Frame does not take this kind in a plain building')}`); continue; }
    for (const g of ['col', 'raf']) if (!groups[g]) bad.push(`${bsName(k, g)}: ${L('مفيش قطاعات في النتيجة', 'no sections in the result')}`);
    for (const [g, v] of Object.entries(groups)) {
      const nm = bsName(k, g), S = Array.isArray(v?.segs) ? v.segs : [], sp = (v?.splices || []).map(Number), say = t => bad.push(`${nm}: ${t}`);
      if (!(g in len)) { say(L('جزء مش معروف', 'an unknown part')); continue; }
      if (!S.length || S.some(s => !Array.isArray(s) || s.length !== 8 || !s.every(x => typeof x === 'number' && isFinite(x)))) { say(L('القطاع ناقص', 'the section is incomplete')); continue; }
      if (!BS_NEAR(S[0][0], 0, 0.001) || !BS_NEAR(S.at(-1)[1], len[g], 0.02)) say(`${L('طول القطاعات', 'the sections are')} ${bsN(S.at(-1)[1])} m ${L('وطول العضو على خط الحديد', 'long and the member on the steel line is')} ${bsN(len[g])} m`);
      S.forEach((s, i) => { const p = S[i - 1], [, , bf, to, ti, tw, d0, d1] = s;
        if (p && !BS_NEAR(p[1], s[0], 0.001)) say(L('فيه فراغ بين القطاعات', 'there is a gap between the sections'));
        if (p && !BS_NEAR(p[7], s[6], 0.21)) say(L('العمق مش متصل', 'the depth does not continue'));
        if (p && p[2] !== bf && !sp.some(x => BS_NEAR(x, s[0], 0.02))) say(L('عرض الفلانشة اتغير من غير splice', 'the flange width changes without a splice'));
        if (bf < ST_LIM.bf[0] || bf > ST_LIM.bf[1] || [to, ti].some(q => q < ST_LIM.tf[0] || q > ST_LIM.tf[1]) || tw < ST_LIM.tw[0] || tw > ST_LIM.tw[1] || Math.min(d0, d1) < SY_DEPTH[0] || Math.max(d0, d1) > SY_DEPTH[1]) say(L('بره حدود الألواح المعتمدة', 'outside the approved plate limits')); });
      (frames[k] ||= {})[g] = { splices: sp, segs: S.map(s => [...s]) };
    } }
  if (frames.interior && !frames.interior_e) frames.interior_e = structuredClone(frames.interior);     // without its own entry RAFCO-Frame would size the first and last interior frames itself
  const ewc = String(sec?.ewc || '').toLowerCase(); if (!/^[\d.]+x[\d.]+\/[\d.]+x[\d.]+\/[\d.]+x[\d.]+$/.test(ewc)) bad.push(`${ST_KIND.ewc}: ${L('القطاع ناقص', 'the section is incomplete')}`);
  return { bad: [...new Set(bad)], frames, ewc };
}

/** a finished build -> { bad, fields, geo, answer, frames, ewc }. fields: key -> [value, how an option of a list is recognised] */
function bsRead(row) {
  const B = row.options?.build || {}, r = row.result || {}, b = r.build || {}, fl = b.frame_lines || {}, sh = b.shape || {}, of = fl.offsets || {}, W = B.wind || {}, Q = B.loads || {}, M = B.limits || {}, bad = [], num = a => Array.isArray(a) && a.length > 0 && a.every(x => typeof x === 'number' && isFinite(x));
  if (r.status !== 'built') bad.push(L('مفيش موديل ناجح في الطلب ده', 'this request has no model that passed'));
  if (!num(fl.columns_x_m) || !num(fl.frames_z_m) || fl.frames_z_m.length < 3 || ![fl.eave_m, of.across_m, of.along_m, of.purlin_m, B.slope_percent, B.length_m, B.eave_height_m].every(x => typeof x === 'number' && x > 0) || !num(B.spans_m)) return { bad: [...bad, L('محاور الحديد مش كاملة في النتيجة', 'the steel lines are incomplete in the result')] };
  if (fl.columns_x_m.length !== 2) return { bad: [...bad, L('أكتر من بحر: الطريق لـ RAFCO-Frame لسه لبحر واحد بس', 'more than one span: the way to RAFCO-Frame is for one span so far')] };
  if (!num(fl.end_wall_columns_x_m)) bad.push(L('أماكن أعمدة الحائط النهائي مش في النتيجة', 'the result does not give the positions of the end wall columns'));
  if (!num(sh.braced_bays)) bad.push(L('باكيات الشكالات مش في النتيجة', 'the result does not give the braced bays'));
  const wants = [['loads.dead_wall', Q.dead_wall], ['wind.kd', W.kd], ['wind.kzt', W.kzt], ['wind.service_factor', W.service_factor]];
  for (const [k, v] of wants) if ((k === 'loads.dead_wall' || v != null) && !BS_NEAR(v, BD_FIXED[k], 1e-9)) bad.push(`${bdSay(BD_GROUPS.flatMap(x => x[1]).find(f => f.k === k))}: ${L('الموديل اتعمل بقيمة', 'the model was built with')} ${v ?? '—'}، ${L('وRAFCO-Frame ثابت على', 'and RAFCO-Frame has it fixed at')} ${BD_FIXED[k]}`);
  if (M.rafter_live_l_over > 180) bad.push(L('حد ترخيم الرافتر تحت الحي أشد من L/180، ومفيش خانة ليه في RAFCO-Frame، فالفحص اللي بعده هيبقى أسهل من المطلوب', 'the live load limit of the rafter is stricter than L/180 and RAFCO-Frame has no box for it, so the check that follows would be milder than asked'));
  const s = B.slope_percent / 100, z = fl.frames_z_m, x0 = fl.columns_x_m[0], span = fl.columns_x_m[1] - x0, length = z.at(-1) - z[0], width = bdSum(B.spans_m), E = bsEditor(r.sections, fl, s), g = { width, length: B.length_m, eave: B.eave_height_m, gd: of.across_m * 1000, pd: of.purlin_m * 1000, end: of.along_m * 1000, level: 0, girt: 'out' };
  // the station and our geometry card must work out the same steel line from the same outside
  const c = geToSteel({ ...g, ridge: g.eave + s * width / 2, slope0: s }, false);
  for (const [t, a, q] of [[L('البحر', 'span'), span, c.span], [L('الطول', 'length'), length, c.length], [L('الإيف', 'eave'), fl.eave_m, c.eave]]) if (!BS_NEAR(a, q, 0.0021)) bad.push(`${t}: ${L('خط الحديد في الموديل', 'the steel line of the model is')} ${bsN(a)} m، ${L('ومن الأبعاد الخارجية يطلع', 'and from the outside dimensions it is')} ${bsN(q)} m`);
  const fields = { roof_type: ['Gable', /^gable/i], span: [bsN(span)], length: [bsN(length)], bays: [z.slice(1).map((v, i) => bsN(v - z[i])).join(', ')], eave: [bsN(fl.eave_m)], slope: ['1:' + bsN(1 / s)],
    base: sh.base === 'fixed' ? ['Fixed', /^fix/i] : ['Pinned', /^pin/i], ewc: [(fl.end_wall_columns_x_m || []).map(v => bsN(v - x0)).join(', ')], braced_bays: [(sh.braced_bays || []).join(', ')],
    DL: [bsN(Q.dead_roof)], COLL: [bsN(Q.collateral)], LR: [bsN(Q.live_roof)], LR_purlin: [bsN(Q.live_purlin)], V: [bsN(W.speed_m_s)], exposure: [W.exposure, new RegExp('^' + (W.exposure || '-') + '$', 'i')], enclosure: W.enclosure === 'partially_enclosed' ? ['Partially enclosed', /^partial/i] : ['Enclosed', /^enclosed/i],
    drift: [bsN(M.eave_h_over || 60)], defl_roof: [bsN(M.rafter_total_l_over || 120)], defl_wind: [bsN(M.rafter_wind_l_over || 180)], member_type: ['Built-up', /^built/i] };
  if (!['pinned', 'fixed'].includes(sh.base)) bad.push(L('نوع القاعدة مش في النتيجة', 'the result does not give the base type'));
  const answer = { carries_rafter: 'carry', wind_only: 'wind' }[B.end_wall_columns]; if (!answer) bad.push(EW_ASK);
  return { bad: [...bad, ...E.bad], fields, geo: { ...Object.fromEntries(['width', 'length', 'eave'].map(k => [k, bsN(g[k])])), ridge: bsN(g.eave + s * width / 2), gd: bsN(g.gd), pd: bsN(g.pd), end: bsN(g.end, 1), level: 0 }, answer, frames: E.frames, ewc: E.ewc, span, length, z, eave: fl.eave_m, ew: (fl.end_wall_columns_x_m || []).map(v => v - x0), doors: B.openings || [], inset: { S: of.along_m, E: of.across_m }, live: M.rafter_live_l_over };
}

const bsBox = (root, k) => $(`#rf-form [data-rf="${k}"]`, root), bsNumLike = v => { const s = String(v ?? '').trim(); return /^[\d.]+$/.test(s) ? Number(s) : null; };
const bsPick = (i, [v, re]) => (i.tagName !== 'SELECT' ? v : [...i.options].find(o => (re ? re.test(o.value) : o.value === v))?.value);
/** the building's openings, measured from the steel lines of the built model; null when they are not the ones the model was built with */
function bsDoors(ctx, X, near) {
  const now = ctx.est().inputs?._rframe?.openings || []; if (now.length !== X.doors.length) return null;
  const out = now.map((o, i) => { const d = X.doors[i], m = String(o.wall || '0:S1').match(/^(?:0:)?([SE])([12])$/), u = m && bdSum([d.from_m, -X.inset[m[1]]]);
    return m && d.wall === { S1: 'left', S2: 'right', E1: 'front', E2: 'back' }[m[1] + m[2]] && BS_NEAR(Number(o.w), d.to_m - d.from_m, 0.002) && BS_NEAR(Number(o.h) + Number(o.sill || 0), d.height_m, 0.002) && BS_NEAR(Number(o.u || 0), u, near) ? { ...o, u } : null; });
  return out.includes(null) ? null : out;
}
const BS_DOORS = L('الفتحات في المبنى مش هي اللي الموديل اتعمل عليها. رجّعها زي ما كانت، أو اعمل موديل جديد.', 'The building’s openings are not the ones the model was built with. Put them back, or make a new model.');
/** what on the form keeps this model from being written there */
function bsForm(root, ctx, X, near) {
  const bad = []; if (!root || !$('#rf-go', root) || !bsBox(root, 'span')) return [L('فورم RAFCO-Frame مش مفتوح. اتأكد إن المحرك متصل.', 'RAFCO-Frame’s form is not open. Make sure its engine is connected.')];
  if (!['', 'frame'].includes(root.dataset.mode || '') || $$('.rf-bld', root).length) bad.push(L('الفورم لازم يكون على مبنى واحد عادي', 'the form must be on one normal building'));
  const f = rfFields($('#rf-form', root)), full = k => String(f[k] ?? '').trim() !== '';
  if (/^y/i.test(f.crane || '')) bad.push(L('فيه كرين في الفورم، والموديل اتعمل من غيره', 'the form has a crane, and the model was built without one'));
  if (syMezz(f)) bad.push(L('فيه ميزانين في الفورم، والموديل اتعمل من غيره', 'the form has a mezzanine, and the model was built without one'));
  for (const k of ['int_cols', 'jack_cols', 'attachments']) if (full(k) && !/^(none|no|-|\[\])$/i.test(f[k])) bad.push(`${rfDef(k) ? L(rfDef(k).ar, rfDef(k).en) : k}: ${L('مكتوبة في الفورم، ومش في الموديل', 'is on the form and not in the model')}`);
  for (const [k, v] of Object.entries(X.fields)) { const i = bsBox(root, k); if (k === 'member_type' && !i) continue; if (!i || bsPick(i, v) === undefined) bad.push(`${rfDef(k) ? L(rfDef(k).ar, rfDef(k).en) : k}: ${L('مفيش مكان للقيمة دي في فورم RAFCO-Frame', 'RAFCO-Frame’s form has no place for this value')} (${v[0]})`); }
  if (!bsDoors(ctx, X, near)) bad.push(BS_DOORS);
  if (!ewFields(root).length) bad.push(L('خانة نوع الإند وول مش موجودة في الفورم', 'the end wall type is not on the form'));
  return bad;
}
/** the boxes that no longer say what the model was built with */
const bsMoved = (root, X) => Object.entries(X.fields).filter(([k, v]) => { const i = bsBox(root, k); if (!i) return k !== 'member_type'; const a = i.value.trim(), b = String(bsPick(i, v)); if (a === b) return false; if (k === 'slope') return !BS_NEAR(geSlope(a), geSlope(b), 1e-5); return bsNumLike(a) == null || !BS_NEAR(bsNumLike(a), bsNumLike(b), 0.0006); }).map(([k]) => (rfDef(k) ? L(rfDef(k).ar, rfDef(k).en) : k));
const bsMine = ctx => ctx.est().inputs?._rframe?.build_from || null;

function bsFill(root, ctx, row, X) {
  for (const [k, v] of Object.entries(X.fields)) { const i = bsBox(root, k); if (!i) continue; const t = bsPick(i, v); if (i.value !== t) { i.value = t; i.dispatchEvent(new Event('change', { bubbles: true })); } }
  ewSet(root, ctx, X.answer);
  const cur = ctx.est(), { st_auto: _a, ...R } = cur.inputs?._rframe || {}, B = row.options.build, { clear: _c, ...lim } = R.st_depth || {}, doors = bsDoors(ctx, X, 0.5);
  cur.inputs = { ...cur.inputs, _rframe: { ...R, mode: 'frame', fields: { ...(R.fields || {}), ...rfFields($('#rf-form', root)) }, geo: { ...X.geo, ...(B.clear_height_m ? { clear: bsN(B.clear_height_m) } : {}) }, st_depth: B.clear_height_m ? { ...lim, clear: bsN(B.clear_height_m) } : lim, ...(doors?.length ? { openings: doors } : {}), build_from: { id: row.id, at: new Date().toISOString() } } };
  ctx.markDirty(); geDraw(root, true); soDraw(root);
}
async function bsRun(root, ctx, row, X) {
  const gone = bsMoved(root, X); if (gone.length) throw new Error(`${L('اتغيرت في الفورم بعد ما بيانات الموديل اتنقلت، والقطاعات متعملة على القيم الأصلية', 'Changed on the form after the model’s data was written, and the sections belong to the original values')}: ${gone.join(L('، ', ', '))}`);
  const bad = bsForm(root, ctx, X, 0.002), stop = bad.length ? bad.join(' · ') : ewAnswer(ctx, root)?.answer !== X.answer ? EW_ASK : geStop(root, ctx); if (stop) throw new Error(stop);
  const last = await stLast(ctx); if (last && ['queued', 'running'].includes(last.status)) throw new Error(L('فيه فحص STAAD شغال للمبنى ده. استناه يخلص.', 'A STAAD check of this building is under way. Wait for it.'));
  const shape = soShape(root, ctx), fields = rfFields($('#rf-form', root)), open = ctx.est().inputs?._rframe?.openings || [];
  const res = await rfPost('/jobs', { fields, options: { ...(open.length ? { openings: open } : {}), drawings: false, calcnote: true, model3d: false, ifc: false, shop: false, staad: true, staad_code: '2016', ...(rfHas('1.0.9') ? { folder: 'design' } : {}), editor: { mode: 'check', frames: X.frames, ewc: X.ewc, source: 'STAAD build ' + row.id } } });
  if (!res?.id) throw new Error(L('RAFCO-Frame ما بدأش', 'RAFCO-Frame did not start'));
  const cur = ctx.est(), { st_prev: _p, st_auto: _a, ...R } = cur.inputs?._rframe || {}; root._soShape = shape;
  cur.inputs = { ...cur.inputs, _rframe: { ...R, fields, job: res.id, job_fields: { id: res.id, fields }, st_shape: { job: res.id, shape }, build_from: { id: row.id, job: res.id, at: new Date().toISOString() }, at: new Date().toISOString() } }; ctx.markDirty(); rfPoll(root, ctx, res.id);
}

/** RAFCO-Frame's answer against the built model: [] = the same frames, end wall columns and steel lines */
function bsDiff(j, X) {
  const out = [], sec = j.result?.sections, g = j.result?.summary?.geometry; if (!sec?.frames || !Object.keys(sec.frames).length) return [L('RAFCO-Frame ما رجّعش القطاعات، فمفيش مقارنة', 'RAFCO-Frame sent no sections back, so nothing can be compared')];
  for (const k of new Set([...Object.keys(X.frames), ...Object.keys(sec.frames)])) { const a = X.frames[k], b = sec.frames[k]; if (!b && k === 'interior_e') continue; if (!a || !b) { out.push(`${syKind(k) || k}: ${b ? L('زيادة عن الموديل', 'not in the built model') : L('مش موجود', 'missing')}`); continue; }
    for (const q of new Set([...Object.keys(a), ...Object.keys(b)])) { const u = a[q]?.segs, v = b[q]?.segs, sp = (x, y) => x.length === y.length && x.every((t, i) => BS_NEAR(t, y[i], 0.02)); if (b[q]?.hot_rolled || !u || !v || u.length !== v.length || !sp(a[q].splices || [], (b[q].splices || []).map(Number)) || u.some((s, i) => s.some((t, n) => !BS_NEAR(t, v[i][n], n < 2 ? 0.02 : 0.21)))) out.push(`${bsName(k, q)}: ${L('القطاع اتغير', 'the section changed')}`); } }
  if (String(sec.ewc || '').toLowerCase() !== X.ewc) out.push(`${ST_KIND.ewc}: ${X.ewc} ${L('بقى', 'became')} ${sec.ewc || '—'}`);
  if (!g) out.push(L('RAFCO-Frame ما رجّعش الأبعاد، فمفيش مقارنة ليها', 'RAFCO-Frame sent no dimensions back, so they cannot be compared'));
  else { const same = (t, a, b) => { if (!BS_NEAR(a, b, 0.002)) out.push(`${t}: ${bsN(a)} ${L('بقى', 'became')} ${b == null ? '—' : bsN(b)}`); }, list = (t, a, b) => { if (!Array.isArray(b) || a.length !== b.length || a.some((x, i) => !BS_NEAR(x, b[i], 0.01))) out.push(`${t}: ${a.map(x => bsN(x)).join(' + ')} ${L('بقى', 'became')} ${Array.isArray(b) ? b.map(x => bsN(x)).join(' + ') : '—'}`); };
    same(L('البحر', 'Span'), X.span, g.span); same(L('الطول', 'Length'), X.length, g.length); same(L('الإيف', 'Eave'), X.eave, g.eave); list(L('الباكيات', 'Bays'), X.z.slice(1).map((v, i) => v - X.z[i]), g.bays); list(L('أماكن أعمدة الحائط النهائي', 'End wall column positions'), X.ew, g.ewc); }
  return out;
}

const bsList = a => `<ul style="margin:4px 0 0">${a.map(t => `<li dir="auto">${esc(t)}</li>`).join('')}</ul>`;
{ const base = bdWire; bdWire = function (box, ctx, row) {
    base(box, ctx, row); if (row?.status !== 'done' || row.result?.status !== 'built' || !ctx.ed || $('#bd-form', box)) return;
    let X; try { X = bsRead(row); } catch (e) { X = { bad: [stWords(e)] }; } const mine = bsMine(ctx), step = String(mine?.id) === String(row.id) ? (mine.job && String(mine.job) === String(ctx.est().inputs?._rframe?.job) ? 3 : 2) : 1, el = document.createElement('div'); el.id = 'bs-box'; el.className = 'panel wide'; el.style.marginTop = '12px';
    const T = `<h4>${L('ابدأ التصميم بالموديل ده', 'Start the design with this model')}</h4>`; $('#bd-open', box)?.before(el); if (!el.isConnected) box.append(el);
    if (X.bad.length) { el.innerHTML = `${T}<div class="msg err" id="bs-bad"><b>${L('الموديل ده ما ينفعش يتنقل لـ RAFCO-Frame', 'This model cannot go to RAFCO-Frame')}</b>${bsList(X.bad)}</div>`; return; }
    const notes = [...(X.live && X.live < 180 ? [L('حد ترخيم الرافتر تحت الحي مالوش خانة في RAFCO-Frame، فالفحص هياخد حد الكود L/180.', 'RAFCO-Frame has no box for the live load limit of the rafter, so the check takes the code’s L/180.')] : [])];
    el.innerHTML = `${T}${step === 3 ? `<div class="msg in" id="bs-on">${L('RAFCO-Frame اشتغل على قطاعات الموديل ده. المقارنة وإرسال فحص STAAD تحت الفورم.', 'RAFCO-Frame ran on the sections of this model. The comparison and the STAAD check are below the form.')}</div>`
      : `<ol style="margin:4px 0 8px;padding-inline-start:20px"><li${step === 1 ? ' style="font-weight:700"' : ''}>${L('انقل المقاسات والأحمال للفورم', 'Write the dimensions and loads on the form')}${step === 2 ? ' ✔' : ''}</li><li${step === 2 ? ' style="font-weight:700"' : ''}>${L('أكّد جيومتري المبنى من الكارت بتاعها، وبعدها شغّل RAFCO-Frame على قطاعات الموديل', 'Confirm the building geometry on its card, then run RAFCO-Frame on the sections of the model')}</li><li>${L('راجع المقارنة وابعت لفحص STAAD، والاعتماد بعده زي العادي', 'Review the comparison and send it to the STAAD check; approval follows as usual')}</li></ol>`}
      ${notes.length && step < 3 ? `<div class="msg wait" id="bs-note">${bsList(notes)}</div>` : ''}<div id="bs-err" role="alert"></div>${step === 1 ? `<button class="btn green" id="bs-fill">1 · ${L('انقل بيانات الموديل', 'Write the model’s data')}</button>` : `<button class="btn ${step === 2 ? 'green' : 'ghost'}" id="bs-run">${step === 2 ? '2 · ' : ''}${step === 2 ? L('شغّل RAFCO-Frame على القطاعات دي', 'Run RAFCO-Frame on these sections') : L('شغّله تاني', 'Run it again')}</button> <button class="btn ghost" id="bs-fill">${L('انقل البيانات من الأول', 'Write the data again')}</button>`}`;
    const er = a => { $('#bs-err', el).innerHTML = a.length ? `<div class="msg err">${bsList(a)}</div>` : ''; }, root = () => $('.rf'), again = () => bdDraw(box, ctx);
    $('#bs-fill', el).onclick = async () => { const r = root(), bad = ctx.est().status === 'approved' ? [L('المبنى معتمد. اسحب الاعتماد الأول.', 'The building is approved. Withdraw the approval first.')] : bsForm(r, ctx, X, 0.5); er(bad); if (bad.length) return;
      if (!await confirmBox(L('مقاسات وأحمال المبنى في الفورم وكارت الجيومتري هتتبدل ببيانات الموديل ده. نكمل؟', 'The building’s dimensions and loads on the form and the geometry card will be replaced with the data of this model. Go on?')) || !r.isConnected) return; bsFill(r, ctx, row, X); again(); };
    const go = $('#bs-run', el); if (go) go.onclick = async () => { er([]); try { if (ctx.est().status === 'approved') throw new Error(L('المبنى معتمد. اسحب الاعتماد الأول.', 'The building is approved. Withdraw the approval first.')); await bsRun(root(), ctx, row, X); again(); } catch (e) { er([stWords(e)]); } };          // app.js itself keeps a button closed while its work runs
  }; }

const bsRow = async id => { const { data, error } = await S.sb.from('st_builds').select('*').eq('id', id).maybeSingle(); if (error) throw error; return data; };
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); const m = bsMine(ctx); if (!ctx.design || !box.isConnected || String(m?.job) !== String(j.id) || j.status !== 'done' || $('#bs-cmp', box)) return;
    let row, last, X; try { [row, last] = await Promise.all([bsRow(m.id), stLast(ctx)]); if (!row) return; X = bsRead(row); } catch (e) { console.warn('built model', e); return; }
    const h = $('.panel', box); if (!h || !h.isConnected || $('#bs-cmp', box)) return;
    const d = X.bad.length ? X.bad : bsDiff(j, X), sent = String(last?.rf_job) === String(j.id), a = Number(row.result.build.weight?.total_kg), b = Number(j.result?.summary?.total_kg), form = $('#rf-form', root), old = !!form && !!$('[data-rf]', form) && (stChanged(rfFields(form), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j)), x = document.createElement('div'); x.id = 'bs-cmp'; x.style.marginTop = '8px';
    x.innerHTML = `<div class="msg ${d.length ? 'err' : 'ok'}"><b>${d.length ? L('حساب RAFCO-Frame مش مطابق للموديل اللي STAAD عمله', 'RAFCO-Frame’s run does not match the model that STAAD built') : L('RAFCO-Frame احتفظ بقطاعات الفريمات وأعمدة الحائط النهائي ومحاور الحديد زي ما STAAD عملها', 'RAFCO-Frame kept the frame sections, end wall columns and steel lines as STAAD built them')}</b>${d.length ? `${bsList(d)}<div>${L('ما تبعتوش كأنه الموديل اللي STAAD عمله. صلّح السبب وشغّله تاني، أو صمّم بـ "صمّم على STAAD".', 'Do not send it as the model that STAAD built. Correct the cause and run it again, or use "Design in STAAD".')}</div>` : ''}</div>
      <table class="erows" id="bs-kg" style="margin-top:8px"><thead><tr><th>${L('الوزن الكلي', 'Total weight')}</th><th>kg</th></tr></thead><tbody><tr><td>${L('موديل STAAD', 'STAAD’s model')}</td><td class="ltr">${bdN(a)}</td></tr><tr><td>RAFCO-Frame</td><td class="ltr">${bdN(b)}${a > 0 && b > 0 ? ` (${b >= a ? '+' : ''}${bdN((b - a) / a * 100, 1)}%)` : ''}</td></tr></tbody></table>
      <div class="muted">${L('RAFCO-Frame صمم المدادات والجيرتات والشكالات والوصلات والقواعد من الأول، ووصلات موديل STAAD كانت تقدير، فالفرق ده طبيعي.', 'RAFCO-Frame designed the purlins, girts, bracing, connections and bases again, and STAAD’s model had only a rough figure for connections, so a difference is expected.')}</div>
      ${!d.length && !sent ? (old ? `<div class="msg wait">${L('بيانات المبنى اتغيرت بعد الحساب ده.', 'The building data changed after this run.')}</div>` : ctx.ed ? `<button class="btn green" id="bs-send" style="margin-top:8px">3 · ${L('ابعت لفحص STAAD', 'Send to the STAAD check')}</button>` : '') : ''}`;
    h.append(x); const go = $('#bs-send', x); if (go) go.onclick = async () => { go.disabled = true; try { await stSend(ctx, j, 'check', null); } catch (e) { fail(e); } stPanel(box, root, ctx, j).catch(fail); };
  }; }
