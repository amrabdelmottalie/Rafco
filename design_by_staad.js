/* RAFCO ERP — in Design, STAAD makes the design (TRIAL, not released).
   One press: RAFCO-Frame writes the model of the building, STAAD chooses the lightest sections that pass and checks them in a last run, and a named approver closes the building.
   RAFCO-Frame's own sections are only the start and an indication: the screen compares them, and the estimation, with STAAD's result.
   This works only with a station that says it can design (st_engines.info.design). Until then the screens stay as they were: a check, proposals, and RAFCO-Frame again.
   Loaded after design_calc_note.js. Needs st_design.sql. The kind of request is chosen in design_staad.js (stKindNow). */
'use strict';
const SY_FRAME = /rigid frames|end wall columns/i;                       // the built-up steel in RAFCO-Frame's quantities: the same steel that STAAD designs
const syKg = v => `<span class="ltr">${esc(fmt(Math.round(v)))} kg</span>`, syPct = (a, b) => `<span class="ltr">${b - a > 0 ? '+' : ''}${esc((100 * (b - a) / a).toFixed(1))}%</span>`;
const sySec = s => `<bdi dir="ltr">${esc(`${s.bf_top}×${s.tf_top} / ${s.tw} / ${s.bf_bot}×${s.tf_bot}`)}<br><span class="muted">${L('العمق', 'depth')} ${esc(syR(s.d0) === syR(s.d1) ? syR(s.d0) : `${syR(s.d0)} → ${syR(s.d1)}`)}</span></bdi>`;
const syR = v => Math.round(Number(v) * 10) / 10;
const sySame = (a, b) => ['bf_top', 'tf_top', 'tw', 'bf_bot', 'tf_bot', 'd0', 'd1'].every(k => Math.abs(Number(a?.[k]) - Number(b?.[k])) < 0.21);
const SY_KIND = { ...ST_KIND, endwall: ST_KIND.ewc }, syKind = k => { const m = String(k).match(/^att(\d+)$/); return SY_KIND[k] || (m ? `${L('فريم عند ميزانين أو إضافة، رقم', 'Frame at a mezzanine or attachment, no.')} ${m[1]}` : ''); };
// "interior-raf-1" → typical interior frames, rafter, part 1
const syName = id => { if (/^endwall|^ewc/.test(id)) return SY_KIND.ewc; const m = String(id).match(/^(.+?)-([a-z]+\d*H?)(?:-(\d+))?$/i); return m && syKind(m[1]) ? `${syKind(m[1])} — ${m[2] === 'ewc' ? '' : stGrp(m[2])}${m[3] ? ` ${L('جزء', 'part')} ${m[3]}` : ''}`.replace(/ — $/, '') : String(id); };
// what the estimation had for this building: its data and the weight of its frames. Read again each time, so a new revision shows
async function syEstimation(ctx) {
  const e = ctx.est().inputs?._est; if (!e) return null;
  const [src, w] = await Promise.all([stEstimation(ctx.job), S.sb.rpc('st_estimation_weights', { p_job: ctx.job.id })]); if (src.error) throw src.error;
  const x = src.all.find(y => y.name === ctx.est().building && y.est.building === e.building && Number(y.est.rev) === Number(e.rev)) || src.all.filter(y => y.est.building === e.building && Number(y.est.rev) === Number(e.rev)).find((y, i, a) => a.length === 1);
  const q = (w.data || []).find(y => y.building === e.building && Number(y.rev) === Number(e.rev)), alone = src.all.filter(y => y.est.building === e.building && Number(y.est.rev) === Number(e.rev)).length === 1;
  const newer = Math.max(...src.all.filter(y => y.est.building === e.building).map(y => Number(y.est.rev)), Number(e.rev));
  const kg = alone && Array.isArray(q?.items) ? q.items.filter(i => SY_FRAME.test(i.item || '')).reduce((s, i) => s + Number(i.kg || 0), 0) : 0;
  return { e, R: x?.R || null, kg: kg > 0 ? kg : null, edited: !!e.edited, newer: newer > Number(e.rev) ? newer : null };
}
// the values that differ from the estimation, as the engineer reads them on the form. Prices are not part of it
function syDiff(now, est) {
  const T = ['mezzanine', 'attachments'], v = x => String(x ?? '').trim(), eq = (a, b) => v(a) === v(b) || (v(a) !== '' && v(b) !== '' && Number(v(a)) === Number(v(b))), at = (f, k) => (v(f?.[k]) === '' ? rfDef(k)?.default : f[k]);
  return [...new Set([...Object.keys(now || {}), ...Object.keys(est || {})])].filter(k => k !== 'rates' && !T.includes(k) && typeof (now?.[k] ?? est?.[k]) !== 'object' && !eq(at(now, k), at(est, k))).map(k => ({ name: rfDef(k) ? L(rfDef(k).ar, rfDef(k).en) : k, was: v(at(est, k)) || '—', now: v(at(now, k)) || '—' })).concat(T.filter(k => stVal(now?.[k]) !== stVal(est?.[k])).map(k => ({ name: L(rfDef(k)?.ar || k, rfDef(k)?.en || k), table: true })));
}
// the station's figures: from the lowest column base to the underside of the rafter at its lowest point
function syClear(row) {
  const D = row.result?.design || {}, n = v => (typeof v === 'number' && isFinite(v) ? v : null), a = n(D.clear_height_start_m), b = n(D.clear_height_final_m), want = Number(row.options?.depth?.clear_height_m) || null, m = v => `<b class="ltr">${esc(v.toFixed(2))} m</b>`; if (b == null) return '';
  return `<div id="sy-ch" style="margin:8px 0">${L('الارتفاع الصافي تحت الرافتر', 'Clear height under the rafter')}: ${m(b)}${a != null ? ` <span class="muted">${L('وكان في موديل RAFCO-Frame', 'and in the RAFCO-Frame model')}</span> ${m(a)}` : ''}${want && b < want - 0.001 ? ` <span class="pill out">${L('أقل من المطلوب', 'below the limit')} ${esc(want)} m</span>` : ''}</div>`;
}
const syMezz = f => { const x = f?.mezzanine, a = Array.isArray(x) ? x : rf75Parse(x); return a ? a.length > 0 : String(x ?? '').trim() !== ''; };
async function syCompare(box, ctx, j, row) {
  const el = $('#sy-cmp', box), D = row.result?.design; if (!el) return; let E = null, why = '';
  try { E = await syEstimation(ctx); } catch (e) { why = e.message; } if (!el.isConnected) return;
  const G = Array.isArray(D?.groups) ? D.groups : [], moved = G.filter(g => !sySame(g.start, g.final)), a = Number(D?.start_kg), b = Number(D?.final_kg), diff = E?.R ? syDiff(stFields(ctx, j), E.R.fields) : [], more = E?.R && stKey([E.R.buildings || [], E.R.openings || []]) !== stKey([ctx.est().inputs?._rframe?.buildings || [], ctx.est().inputs?._rframe?.openings || []]);
  const same = E?.R && !diff.length && !more;
  el.innerHTML = `<h4 style="margin-top:12px">${L('المقارنة مع RAFCO-Frame والاستيميشن', 'Compared with RAFCO-Frame and the estimation')} <span class="muted" style="font-weight:400">${L('للمتابعة بس، التصميم هو تصميم STAAD', 'for information only; the design is STAAD’s')}</span></h4>
    ${why ? `<div class="msg err">${L('بيانات الاستيميشن ما اتقرتش', 'The estimation could not be read')}: ${esc(why)}</div>` : !E ? `<div class="msg wait">${L('المبنى ده ما بدأش من الاستيميشن، فمفيش مقارنة معاه.', 'This building did not start from the estimation, so there is nothing to compare with it.')}</div>`
      : `<div class="msg ${same ? 'ok' : 'wait'}" id="sy-data"><b>${same ? L('بيانات المبنى هي هي بتاعة الاستيميشن', 'The building data is the same as in the estimation') : !E.R ? L('ما لقيناش الريفيجن اللي المبنى بدأ منها في الاستيميشن', 'The estimation revision that this building started from was not found') : L('بيانات المبنى مختلفة عن الاستيميشن', 'The building data differs from the estimation')}</b> <span class="ltr">${esc(E.e.building)} ${stRev(E.e.rev)}</span>
        ${diff.length ? `<ul style="margin:4px 0 0">${diff.map(x => `<li>${esc(x.name)}: ${x.table ? L('الجدول اتغير', 'the table was changed') : `${L('في الاستيميشن', 'estimation')} <bdi dir="ltr">${esc(x.was)}</bdi>، ${L('في الديزاين', 'design')} <b><bdi dir="ltr">${esc(x.now)}</bdi></b>`}</li>`).join('')}</ul>` : ''}${more ? `<div>${L('المباني الجانبية أو الفتحات اتغيرت.', 'The buildings beside it or the openings changed.')}</div>` : ''}
        ${E.newer ? `<div>${L('فيه ريفيجن أحدث في الاستيميشن', 'The estimation has a newer revision')}: <b class="ltr">${stRev(E.newer)}</b></div>` : ''}</div>`}
    <div class="tbl-wrap"><table class="erows" id="sy-kg"><thead><tr><th>${L('وزن الفريمات وأعمدة الحائط النهائي', 'Weight of frames and end wall columns')}</th><th></th><th>${L('STAAD عنه', 'STAAD against it')}</th></tr></thead><tbody>
      <tr><td><b>${L('تصميم STAAD', 'STAAD design')}</b></td><td><b>${syKg(b)}</b></td><td></td></tr>
      <tr><td>${L('RAFCO-Frame لنفس البيانات', 'RAFCO-Frame, same data')}</td><td>${syKg(a)}</td><td>${syPct(a, b)}</td></tr>
      ${E ? `<tr><td>${L('الاستيميشن', 'Estimation')}${E.edited ? ` <span class="muted">${L('(فيه قطاعات متعدلة بإيد)', '(some sections were changed by hand)')}</span>` : ''}</td><td>${E.kg ? syKg(E.kg) : `<span class="muted">${L('الوزن مش متسجل', 'no weight recorded')}</span>`}</td><td>${E.kg ? syPct(E.kg, b) : ''}</td></tr>` : ''}</tbody></table></div>
    ${syClear(row)}
    ${moved.length ? `<details id="sy-sec"><summary>${L('القطاعات اللي STAAD غيّرها عن RAFCO-Frame', 'Sections that STAAD changed from RAFCO-Frame')} (${moved.length} ${L('من', 'of')} ${G.length})</summary><div class="tbl-wrap"><table class="erows"><thead><tr><th>${L('الجزء', 'Part')}</th><th>RAFCO-Frame<br><span class="muted">${L('خارجية / ويب / داخلية، مم', 'outer / web / inner, mm')}</span></th><th>STAAD</th><th>${L('النسبة', 'Ratio')}</th></tr></thead><tbody>${moved.map(g => `<tr><td>${esc(syName(g.id))}</td><td>${sySec(g.start)}</td><td><b>${sySec(g.final)}</b></td><td class="ltr">${g.ratio == null ? '—' : esc(Number(g.ratio).toFixed(3))}</td></tr>`).join('')}</tbody></table></div></details>` : `<div class="muted">${L('STAAD ما غيّرش أي قطاع.', 'STAAD changed no section.')}</div>`}`;
}
// ---------- STAAD's final sections, written as RAFCO-Frame takes them ----------
// Every row of every part is given, depths too, so that RAFCO-Frame has nothing left to choose in the frames. A group "interior-raf-2" is row 2 of the typical interior rafter; d0 and d1 are the depths at the start and the end of the row.
// check: what must already be there. 'start' = RAFCO-Frame's own sections of the design that was sent, 'final' = after its run on STAAD's sections
const syGroups = row => (Array.isArray(row?.result?.design?.groups) ? row.result.design.groups : []);
function syEditor(sections, groups, check = 'start') {
  const errors = [], out = {}, all = sections?.frames || {}, by = new Map(groups.map(g => [String(g.id), g])), used = new Set(), near = (a, b, d) => Math.abs(Number(a) - Number(b)) < d, say = (n, x) => errors.push(`${n}: ${x}`); let ewc = '';
  if (!Object.keys(all).length) return { frames: {}, ewc, errors: [L('التصميم ده راجع من RAFCO-Frame من غير تفاصيل القطاعات', 'This design came back from RAFCO-Frame without its sections')] };
  const kinds = [...new Set([...Object.keys(all), ...groups.map(g => String(g.id).match(/^(.+)-(?:raf|col|r|c)(?:H|\d+)?-\d+$/)?.[1]).filter(Boolean)])];
  for (const k of kinds) { const src = all[k] || (k === 'interior_e' ? all.interior : null); if (!src) { say(syKind(k) || k, L('مش موجود في تصميم RAFCO-Frame', 'not in the RAFCO-Frame design')); continue; }
    for (const [gk, g] of Object.entries(src)) { const segs = [];
      g.segs.forEach((s, i) => { const id = `${k}-${gk}-${i + 1}`, nm = syName(id), x = by.get(id), f = x?.final, c = x?.[check]; if (!f) return say(nm, L('محطة STAAD ما بعتتش قطاعه', 'the STAAD station gave no section for it')); used.add(id);
        const v = ['bf_top', 'tf_top', 'tf_bot', 'tw', 'd0', 'd1', 'bf_bot'].map(q => Number(f[q])); if (!v.every(q => isFinite(q) && q > 0)) return say(nm, L('القطاع ناقص', 'the section is incomplete'));
        if (!near(v[0], v[6], 0.06)) return say(nm, L('RAFCO-Frame بياخد عرض واحد للفلانشتين', 'RAFCO-Frame takes one width for both flanges'));
        if (!c || ![s[2], s[3], s[4], s[5], s[6], s[7]].every((q, n) => near(q, [c.bf_top, c.tf_top, c.tf_bot, c.tw, c.d0, c.d1][n], 0.21))) return say(nm, check === 'start' ? L('القطاع اللي STAAD بدأ منه مش مطابق لتصميم RAFCO-Frame', 'the section STAAD started from is not the one in the RAFCO-Frame design') : L('RAFCO-Frame ما استخدمش قطاع STAAD', 'RAFCO-Frame did not use STAAD’s section'));
        if (v[0] < ST_LIM.bf[0] || v[0] > ST_LIM.bf[1] || [v[1], v[2]].some(q => q < ST_LIM.tf[0] || q > ST_LIM.tf[1]) || v[3] < ST_LIM.tw[0] || v[3] > ST_LIM.tw[1] || Math.max(v[4], v[5]) > SY_DEPTH[1]) return say(nm, L('بره حدود الألواح المعتمدة', 'outside the approved plate limits'));
        segs.push([s[0], s[1], v[0], v[1], v[2], v[3], syR(v[4]), near(v[4], v[5], 0.21) ? syR(v[4]) : syR(v[5])]); });
      if (segs.length !== g.segs.length) continue; const sp = [...(g.splices || [])];
      for (let i = 1; i < segs.length; i++) { const at = `${syName(`${k}-${gk}-${i + 1}`)}`; if (!near(segs[i - 1][7], segs[i][6], 0.21)) say(at, L('العمق مش متصل مع الجزء اللي قبله', 'the depth does not continue from the part before it')); else segs[i][6] = segs[i - 1][7]; if (segs[i - 1][2] !== segs[i][2] && !sp.some(x => near(x, segs[i][0], 0.02))) say(at, L('عرض الفلانشة اتغير من غير splice', 'the flange width changes without a splice')); }
      ((out[k] ||= {})[gk] = { splices: sp, segs }); } }
  const E = groups.filter(g => /^endwall|^ewc/.test(g.id)); for (const g of E) { used.add(String(g.id)); const f = g.final, w = f && `${syR(f.bf_top)}x${syR(f.tf_top)}/${syR(f.d0)}x${syR(f.tw)}/${syR(f.bf_bot)}x${syR(f.tf_bot)}`; if (!f || !near(f.d0, f.d1, 0.21)) say(syName(g.id), L('قطاع عمود الحائط النهائي ناقص أو متغير العمق', 'the end wall column section is incomplete or tapered')); else if (ewc && ewc !== w) say(syName(g.id), L('RAFCO-Frame بياخد قطاع واحد لأعمدة الحائط النهائي', 'RAFCO-Frame takes one end wall column section')); else ewc = w; }
  if (sections.ewc && !E.length) say(ST_KIND.ewc, L('محطة STAAD ما بعتتش قطاعه', 'the STAAD station gave no section for it'));
  if (check === 'final' && ewc && String(sections.ewc || '').toLowerCase() !== ewc) say(ST_KIND.ewc, L('RAFCO-Frame ما استخدمش قطاع STAAD', 'RAFCO-Frame did not use STAAD’s section'));
  for (const g of groups) if (!used.has(String(g.id))) say(String(g.id), L('مش موجود في تصميم RAFCO-Frame', 'not in the RAFCO-Frame design'));
  return { frames: out, ewc, errors: [...new Set(errors)] };
}
// RAFCO-Frame calculates connections, bases, anchors, purlins and girts on those sections. From this run come the drawings and its part of the note
async function syParts(root, ctx, j, row) {
  const ap = syEditor(j.result?.sections, syGroups(row)); if (ap.errors.length) throw new Error(ap.errors.slice(0, 4).join('\n'));
  const off = String(j.id).match(/^off:(\d+)$/); let opt = {};
  if (off) { const { data } = await S.sb.from('rf_jobs').select('options').eq('id', Number(off[1])).maybeSingle(); opt = data?.options || {}; } else opt = rfExtraOpt($('#rf-form', root));
  const shape = soShape(root, ctx), res = await rfPost('/jobs', { fields: stFields(ctx, j), options: { ...opt, drawings: false, calcnote: true, model3d: false, ifc: false, shop: false, staad: true, staad_code: '2016', ...(rfHas('1.0.9') ? { folder: 'design' } : {}), editor: { mode: 'check', frames: ap.frames, ...(ap.ewc ? { ewc: ap.ewc } : {}), source: 'STAAD design ' + row.id } } });
  const { error } = await S.sb.rpc('st_parts', { p_job: row.id, p_rf_job: String(res.id) }); if (error) throw error;
  const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), job: res.id, st_prev: stPrev(ctx, j, res.id), st_shape: { job: res.id, shape }, at: new Date().toISOString() } }; if (cur.status !== 'approved') ctx.markDirty();
  rfPoll(root, ctx, res.id);
}
// RAFCO-Frame can finish without these two files (its log then only says "skipped"), so the files are looked for, not the status of the run
const SY_FILES = [['design_data', L('ملف بيانات الرسم، فمفيش رسومات كاد للتصميم ده', 'the drawing data file, so there are no CAD drawings for this design')], ['calcnote_secondary', L('حسابات الوصلات والقواعد للنوتة، فالنوتة هتفضل مسودة', 'its part of the calculation note, so the note stays a draft')]];
const syMissing = j => SY_FILES.filter(([k]) => !(j.result?.files || []).some(f => f.kind === k)).map(x => x[1]);
const syWrong = (row, j) => (row?.kind === 'design' && String(row.rf_applied_job) === String(j.id) ? syEditor(j.result?.sections, syGroups(row), 'final').errors : []);
const SY_FORCE = L('قوى القواعد والوصلات من تحليل RAFCO-Frame مش من STAAD، وما اتقارنتش بردود أفعال STAAD.', 'The forces for bases and connections come from RAFCO-Frame’s own analysis, not from STAAD, and were not compared with STAAD’s reactions.');
const SY_WRONG = L('RAFCO-Frame رجّع قطاعات مختلفة عن قطاعات STAAD النهائية، فالرسومات والنوتة واقفين', 'RAFCO-Frame came back with sections that differ from STAAD’s final ones, so the drawings and the note are on hold');
{ const base = ddSource; ddSource = function (ctx, j, row) { return syWrong(row, j).length ? { hold: esc(SY_WRONG) } : base(ctx, j, row?.kind === 'design' ? { ...row, sections: null } : row); }; }   // the sections that were sent are not the final ones; syWrong has compared those

// ---------- how far STAAD may change the depths. Empty = up to the approved plate limits ----------
const SY_DEPTH = [250, 2000], SY_LIM = [['col', L('عمق الأعمدة', 'Column depth')], ['raf', L('عمق الرافتر', 'Rafter depth')]];
const syGeo = ctx => { const g = ctx.est().inputs?._rframe?.geo; return g && typeof g === 'object' && Object.keys(g).length ? { geometry: structuredClone(g) } : {}; };
const syDepth = ctx => ctx.est().inputs?._rframe?.st_depth || {};
function syDepthOpt(ctx) { const d = syDepth(ctx), o = {}, n = v => (String(v ?? '').trim() === '' ? null : Number(v)); if (d.keep) return { depth: { change: false } };
  for (const [k] of SY_LIM) if (n(d[k + '_min']) != null || n(d[k + '_max']) != null) o[k === 'col' ? 'column' : 'rafter'] = [n(d[k + '_min']), n(d[k + '_max'])];
  return { depth: { change: true, ...o, ...(d.shape ? { column_shape: d.shape } : {}), ...(n(d.clear) != null ? { clear_height_m: n(d.clear) } : {}) } }; }
function syDepthBad(ctx) { const d = syDepth(ctx); if (d.keep) return ''; const has = v => String(v ?? '').trim() !== '';
  for (const [k, t] of SY_LIM) { const a = d[k + '_min'], b = d[k + '_max']; if ([a, b].some(v => has(v) && !(Number(v) >= SY_DEPTH[0] && Number(v) <= SY_DEPTH[1]))) return `${t}: ${L('لازم يكون بين', 'must be between')} ${SY_DEPTH[0]} ${L('و', 'and')} ${SY_DEPTH[1]} mm`; if (has(a) && has(b) && Number(a) > Number(b)) return `${t}: ${L('الأقل أكبر من الأكبر', 'the minimum is above the maximum')}`; }
  return has(d.clear) && !(Number(d.clear) > 0) ? L('الارتفاع الصافي لازم يكون أكبر من صفر', 'The clear height must be more than zero') : ''; }
function syDepthBox(root, st) {
  const g = root._so, old = $('#sy-lim'); if (!g?.box.isConnected || !stDesigns(st) || root.dataset.mode === 'free') return old?.remove(); if (old && old._root === root) return; old?.remove();
  const { ctx } = g, d = syDepth(ctx), ro = ctx.ed ? '' : 'disabled', el = document.createElement('div'); el.id = 'sy-lim'; el._root = root; el.className = 'panel wide'; const num = (k, t, u) => `<div class="field"><label for="sy-${k}">${t} (${u})</label><input id="sy-${k}" data-syd="${k}" type="number" inputmode="decimal" value="${esc(d[k] ?? '')}" ${ro}></div>`;
  el.innerHTML = `<h4>${L('حدود العمق لتصميم STAAD', 'Depth limits for the STAAD design')}</h4><label class="chk"><input type="checkbox" data-syd="keep" ${d.keep ? 'checked' : ''} ${ro}> ${L('سيب الأعماق زي ما هي، وغيّر التخانات والعروض بس', 'Keep the depths; change thickness and width only')}</label>
    <div id="sy-lim-f" style="display:${d.keep ? 'none' : 'grid'};grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px">${SY_LIM.map(([k, t]) => num(k + '_min', `${t} — ${L('أقل', 'min')}`, 'mm') + num(k + '_max', `${t} — ${L('أكبر', 'max')}`, 'mm')).join('')}
      <div class="field"><label for="sy-shape">${L('شكل الأعمدة', 'Column shape')}</label><select id="sy-shape" data-syd="shape" ${ro}>${[['', L('STAAD يختار', 'STAAD chooses')], ['straight', L('عمق ثابت', 'Straight')], ['tapered', L('مسلوب', 'Tapered')]].map(([v, t]) => `<option value="${v}" ${(d.shape || '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>${num('clear', L('أقل ارتفاع صافي تحت الرافتر', 'Smallest clear height under the rafter'), 'm')}</div>
    <div class="muted" style="margin-top:6px">${L('كل الخانات اختيارية. الخانة الفاضية معناها إن STAAD يختار براحته في حدود الألواح المعتمدة، لحد عمق 2000 مم.', 'All boxes are optional. An empty box means that STAAD chooses freely within the approved plate limits, up to a depth of 2000 mm.')}</div><div id="sy-lim-e" role="alert"></div>`;
  g.box.after(el); const bad = () => { const t = syDepthBad(ctx); $('#sy-lim-e', el).innerHTML = t ? `<div class="msg err">${esc(t)}</div>` : ''; }; bad();
  $$('[data-syd]', el).forEach(i => i.oninput = () => { const cur = ctx.est(), k = i.dataset.syd, v = i.type === 'checkbox' ? i.checked : i.value.trim(), D = { ...syDepth(ctx), [k]: v }; for (const q of Object.keys(D)) if (D[q] === '' || D[q] === false) delete D[q];
    cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), st_depth: D } }; ctx.markDirty(); $('#sy-lim-f', el).style.display = D.keep ? 'none' : 'grid'; bad(); soDraw(root); });
}
{ const base = soStop; soStop = function (root, st) { return base(root, st) || (stDesigns(st) && root._so ? syDepthBad(root._so.ctx) : ''); }; }

{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!box.isConnected) return; let st, row; try { [st, row] = await Promise.all([stStation(), stLast(ctx)]); } catch (e) { return; }
    syQuiet(root, st); const id = String(j.id), first = String(row?.rf_job) === id, parts = !!row?.rf_applied_job && String(row.rf_applied_job) === id;
    if (!box.isConnected || row?.kind !== 'design' || !(first || parts) || row.status !== 'done') return;
    const h = $('.panel', box); if (!h || $('#sy-cmp', box)) return; const D = row.result?.design, again = () => stPanel(box, root, ctx, j), add = (cls, id2, html) => { const x = document.createElement('div'); x.className = 'msg ' + cls; x.id = id2; x.style.marginTop = '8px'; x.innerHTML = html; h.append(x); return x; };
    if (D?.groups?.length) { const files = [...$$('h4', h)].find(x => x.textContent.trim() === L('ملفات STAAD', 'STAAD files')), div = document.createElement('div'); div.id = 'sy-cmp'; if (files) files.before(div); else h.append(div); await syCompare(box, ctx, j, row); if (!h.isConnected) return; }
    if (D?.depth_note) add('wait', 'sy-dn', esc(D.depth_note));
    if (syMezz(stFields(ctx, j))) add('wait', 'sy-mz', L('المبنى فيه ميزانين: STAAD بياخد أحماله على أعمدة الفريم بس. كمر الميزانين وأعمدته اللي في النص مش في موديل STAAD، فما اتفحصوش وما اتغيروش هناك. تصميمهم من RAFCO-Frame.', 'This building has a mezzanine. STAAD only has its loads on the frame columns: the beams and middle columns of the mezzanine are not in the STAAD model, so they were neither checked nor changed there. Their design is from RAFCO-Frame.'));
    if (stKey(row.options?.depth || null) !== stKey(syDepthOpt(ctx).depth)) add('wait', 'sy-dc', L('حدود العمق اتغيرت بعد التصميم ده. عشان تتطبق، دوس "صمّم على STAAD" تاني.', 'The depth limits were changed after this design. To apply them, press "Design in STAAD" again.'));
    // what the approver must know before signing: said by the station, and what the program knows itself. It stays after the approval
    if (row.result?.status === 'ok') { const un = [...(Array.isArray(D?.unproven) ? D.unproven : []).map(String), ...(['rounds', 'time'].includes(D?.stopped) ? [L('البحث وقف قبل ما يخلص، فممكن يكون فيه قطاعات أخف.', 'The search stopped before it was finished, so there may be lighter sections.')] : []), ...(D?.editor_problem ? [String(D.editor_problem)] : []), ...(row.decision === 'pending' && !row.rf_applied_job ? [stAgain(row) ? L('الوصلات والقواعد والجوايط والمدادات لسه ما اتحسبتش على القطاعات دي. في المبنى ده بتتحسب قبل الاعتماد.', 'Connections, bases, anchors and purlins are not calculated on these sections yet. For this building that is done before the approval.') : L('الوصلات والقواعد والجوايط والمدادات لسه ما اتحسبتش على القطاعات دي. RAFCO-Frame بيحسبها بعد الاعتماد.', 'Connections, bases, anchors and purlins are not calculated on these sections yet. RAFCO-Frame does that after the approval.')] : []), SY_FORCE];
      const x = add('wait', 'sy-un', `<b>${row.decision === 'pending' ? L('لسه مش مثبت، راجعه قبل الاعتماد', 'Not proven yet: check it before approving') : L('لسه مش مثبت', 'Not proven yet')} (${un.length})</b><ul style="margin:4px 0 0">${un.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`), top = $('#st-err', box); if (top) top.before(x); }
    const recheck = stAgain(row); if (!(row.decision === 'approved' || (recheck && row.decision === 'pending')) || !stClean(row.result) || !row.files?.['final.std']) return;   // recheck: the run on the final sections comes before the approval
    if (!recheck) add('ok', 'sy-final', `${L('موديل STAAD النهائي جاهز، وهو ملف', 'The final STAAD model is ready: the file')} <b class="ltr">final.std</b> ${L('في ملفات STAAD فوق.', 'in the STAAD files above.')}`);
    if (parts) { const w = syWrong(row, j); if (w.length) { add('err', 'sy-wrong', `<b>${SY_WRONG}</b><ul>${w.slice(0, 8).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`); $('#sn-box', box)?.remove(); }
      else if (syMissing(j).length) { const again10 = rfHas('1.0.10'), form = $('#rf-form', root), moved = ctx.ed && !!form && !!$('[data-rf]', form) && (stChanged(rfFields(form), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j));
        const x = add('wait', 'sy-parts', `<b>${L('RAFCO-Frame خلّص الحساب على قطاعات STAAD النهائية، بس ناقص منه:', 'RAFCO-Frame finished on STAAD’s final sections, but this is missing:')}</b><ul>${syMissing(j).map(t => `<li>${esc(t)}</li>`).join('')}</ul>${again10 ? '' : L('الملفات دي بتيجي من RAFCO-Frame 1.0.10 أو أحدث.', 'These files come from RAFCO-Frame 1.0.10 or later.')}${ctx.ed && again10 && !moved ? `<button class="btn sm" id="sy-re">${L('احسب الوصلات والقواعد تاني', 'Calculate connections and bases again')}</button>` : ''}`), re = $('#sy-re', x);
        if (re) re.onclick = async () => { re.disabled = true; try { await syParts(root, ctx, await rfGet('/jobs/' + row.rf_job), row); } catch (e) { fail(e); again(); } }; }   // from the run that wrote the model, as the first time
      else if (!recheck) add('ok', 'sy-parts', L('RAFCO-Frame حسب الوصلات والقواعد والجوايط والمدادات على قطاعات STAAD النهائية. الرسومات وجزء RAFCO-Frame في النوتة بيطلعوا من الحساب ده.', 'RAFCO-Frame calculated the connections, bases, anchors and purlins on STAAD’s final sections. The drawings and its part of the note come from this calculation.'));
      if (recheck && !w.length) sfSend(h, root, ctx, j, row, again); return; }
    const state = row.rf_applied_job ? await stFrameState(row.rf_applied_job) : ''; if (!h.isConnected) return;
    const run = () => syParts(root, ctx, j, row), form = $('#rf-form', root), changed = ctx.ed && !!form && !!$('[data-rf]', form) && (stChanged(rfFields(form), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j)), ed = changed ? { errors: [] } : syEditor(j.result?.sections, syGroups(row));
    if (state && !['error', 'gone', 'cancelled'].includes(state)) { const x = add('in', 'sy-parts', `${state === 'done' ? L('حساب الوصلات والقواعد على قطاعات STAAD خلص.', 'The connections and bases were calculated on STAAD’s sections.') : L('RAFCO-Frame بيحسب الوصلات والقواعد والجوايط والمدادات على قطاعات STAAD.', 'RAFCO-Frame is calculating the connections, bases, anchors and purlins on STAAD’s sections.')} <button class="btn sm" id="sy-open">${L('افتحه', 'Open it')}</button>`);
      $('#sy-open', x).onclick = async () => { try { const cur = ctx.est(), n = await rfGet('/jobs/' + row.rf_applied_job); cur.inputs = { ...cur.inputs, _rframe: { ...cur.inputs?._rframe, job: row.rf_applied_job, st_prev: stPrev(ctx, j, row.rf_applied_job) } }; if (ctx.ed) ctx.markDirty(); if (n.status === 'done') rfResult(root, ctx, n); else await rfPoll(root, ctx, row.rf_applied_job); } catch (e) { fail(e); } }; return; }
    if (ed.errors.length) { add('err', 'sy-ederr', `<b>${L('قطاعات STAAD النهائية مش هينفع تتبعت لـ RAFCO-Frame', 'STAAD’s final sections cannot be sent to RAFCO-Frame')}</b><ul>${ed.errors.slice(0, 8).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`); return; }
    const x = add(state ? 'err' : 'in', 'sy-parts', `${state === 'error' ? L('RAFCO-Frame ما كملش حساب الوصلات والقواعد على قطاعات STAAD.', 'RAFCO-Frame did not finish the connections and bases on STAAD’s sections.') : state ? L('حساب الوصلات والقواعد اتبعت قبل كده، بس مش موجود على المحرك اللي هنا.', 'The connections and bases were sent before, but this engine does not have them.') : L('فاضل حساب الوصلات والقواعد والجوايط والمدادات على قطاعات STAAD النهائية. RAFCO-Frame مش هيغيّر الفريمات.', 'The connections, bases, anchors and purlins are still to be calculated on STAAD’s final sections. RAFCO-Frame does not change the frames.')}${ctx.ed && !changed ? ` <button class="btn sm" id="sy-go">${L('احسب الوصلات والقواعد', 'Calculate connections and bases')}</button>` : ''}`), go = $('#sy-go', x);
    if (go) { go.onclick = async () => { go.disabled = true; if (recheck) SF_NEXT = row.id; try { await run(); } catch (e) { fail(e); again(); } }; if (!state && SY_AUTO === row.id) { SY_AUTO = 0; go.click(); } }
  }; }
// one approval, and the connections start by themselves when the approver may edit the job; otherwise the engineer has the button
let SY_AUTO = 0;
// where STAAD designs, RAFCO-Frame's own button and answer step back: they stay reachable, but nobody takes them for the design
function syQuiet(root, st) {
  const on = stDesigns(st), go = $('#rf-go', root), out = $('#rf-out', root); if (go) go.style.display = on ? 'none' : '';
  if (!on || !out || $('#sy-rf', out)) return; const kids = [...out.children].filter(x => x.id !== 'st-box'); if (!kids.length) return;
  const d = document.createElement('details'); d.id = 'sy-rf'; d.innerHTML = `<summary>${L('حسابات RAFCO-Frame (للمقارنة بس، مش التصميم)', 'RAFCO-Frame’s figures (for comparison only, not the design)')}</summary>`; out.append(d); d.append(...kids);
}
{ const base = soDraw; soDraw = function (root) {
    base(root); const g = root._so; if (!g?.box.isConnected) return; syQuiet(root, g.st); syDepthBox(root, g.st); if (!stDesigns(g.st)) return;
    const t = $('[data-so-text]', g.box); if (t) t.textContent = L('راجع بيانات المبنى تحت ودوس الزرار مرة واحدة: STAAD بيصمّم المبنى ويختار أخف قطاعات ناجحة، وبيطلّع الموديل النهائي. RAFCO-Frame بيكتب الموديل بس، وأرقامه بتظهر للمقارنة. لو فيه موديل جاهز بنفس البيانات، بيروح لـ STAAD على طول.', 'Check the building data below and press once: STAAD designs the building, chooses the lightest sections that pass and gives the final model. RAFCO-Frame only writes the model; its figures are shown for comparison. A model that is already there for the same data goes straight to STAAD.');
  }; }

// ---------- in Design, RAFCO-Frame's own drawings, pictures and old calculation note are not made, shown or filed ----------
// The drawings come from RAFCO AutoCAD and the note from the note screen, both on STAAD's final sections. What those need still comes: the STAAD model, the drawing data and RAFCO-Frame's part of the note.
// A free model and a mezzanine on its own never go to STAAD, so for them RAFCO-Frame's files stay. Estimation is not touched.
const syOwn = root => !!root?._ctx?.design && !['free', 'mezz'].includes(root.dataset.mode);
{ const base = rfExtraOpt; rfExtraOpt = function (box) { const o = base(box), root = box?.closest?.('.rf'); if (!syOwn(root)) return o;
    return { ...o, drawings: false, calcnote: !stDesigns(root._so?.st), model3d: false, ifc: false, shop: false, ...(rfHas('0.9.12') ? { staad: true } : {}), ...(rfHas('1.0.8') ? { staad_code: '2016' } : {}) }; }; }   // calcnote: only where this run can be the last one, for RAFCO-Frame's part of the note
{ const base = rfForm; rfForm = function (box, ctx, R, ro) { base(box, ctx, R, ro); if (syOwn(box.closest('.rf'))) for (const id of ['dw', 'cn', 'm3', 'std', 'ifc', 'shop']) { const l = $('#rf-' + id, box)?.closest('label'); if (l) l.style.display = 'none'; } if (syOwn(box.closest('.rf'))) $$('.panel > .efs', box).forEach(e => { if (!e.children.length) e.parentElement.style.display = 'none'; }); }; }   // the engine's own section for its drawings has no box here
{ const base = rfResult; rfResult = function (root, ctx, j) { base(root, ctx, j); if (!syOwn(root)) return;
    const all = j.result.files.filter(f => f.kind !== 'results').concat(j.result.files.filter(f => f.kind === 'results')), out = $('#rf-out', root), panel = $('[data-rfd]', out)?.closest('.panel'); if (!panel) return;
    for (const a of $$('[data-rfd]', panel)) if (all[Number(a.dataset.rfd)]?.kind !== 'staad') { const tr = a.closest('tr'), c = $('[data-rfs]', tr); if (c) c.checked = false; tr.remove(); }
    const h = $('h4', panel); if (h) h.textContent = L('📄 ملفات الموديل من RAFCO-Frame', '📄 Model files from RAFCO-Frame'); $$('.muted', panel).forEach(x => { if (!x.closest('table')) x.remove(); });
    panel.insertAdjacentHTML('beforeend', `<div class="muted" id="sy-new" style="margin-top:6px">${L('رسومات التصميم بتطلع من RAFCO AutoCAD، والنوتة من خانة النوتة الحسابية، الاتنين بعد اعتماد نتيجة STAAD.', 'The design drawings come from RAFCO AutoCAD and the note from the calculation note box, both after the STAAD result is approved.')}</div>`); }; }
