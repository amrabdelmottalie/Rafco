/* RAFCO ERP — how close RAFCO-Frame is to STAAD, building by building (TRIAL, not released).
   A tab in Design. The list comes from the server (st_pairs, 25_st_pairs.sql), so every STAAD design is in it by itself. Weights first; no prices.
   Only approved buildings of real projects count. Ratios are compared only when both programs worked on the same sections; otherwise the difference is not RAFCO-Frame's mistake.
   Opening a building reads the station's result.json. The same reading, for the engine's developers, is in staad_lessons.py; tests/screen.test.mjs holds the two together.
   The download holds each lesson with the files behind it, without names and prices, so that the developers can find the reason of a difference: forces, lengths and loads are in the .std files.
   Nothing here changes a design, an approval or RAFCO-Frame. Loaded after design_ready_files.js. */
'use strict';
const LN_DIFF = 0.05, LN_KEYS = ['bf_top', 'tf_top', 'tw', 'bf_bot', 'tf_bot', 'd0', 'd1'], LN_NAMES = ['job', 'name', 'building', 'client', 'project', 'location', 'engineer', 'prepared_by', 'checked_by', 'rates'], LN_GOV = ['member', 'gl', 'x0', 'x1', 'load', 'combo', 'clause', 'ratio_file', 'growth'];
const lnNum = v => (typeof v === 'number' && Number.isFinite(v) ? v : null), lnR3 = v => Math.round(v * 1000) / 1000, lnList = v => (Array.isArray(v) ? v : []);
const lnSame = (a, b) => !!a && !!b && LN_KEYS.every(k => Math.abs((lnNum(a[k]) || 0) - (lnNum(b[k]) || 0)) < 0.5);
const lnDiff = (rf, st) => (rf == null || st == null ? null : lnR3(st - rf)), lnPick = (o, l) => Object.fromEntries(l.map(k => [k, o[k] ?? null]));
// for the screen only; a lesson holds the raw difference. unsafe: STAAD is higher, so RAFCO-Frame alone would have been too light
const lnVerdict = (l, d) => (!l.comparable ? 'sections changed' : d == null ? 'missing' : Math.abs(d) <= LN_DIFF ? 'same' : d > 0 ? 'unsafe' : 'heavy');
// RAFCO-Frame's 3D ratio for each grid line, from its remark in the .std
function ln3d(std) { const m = String(std || '').match(/^\* RAFCO-Frame check with the forces of this 3D model.*\r?\n((?:\*(?: *GL\S+ +[\d.]+)+ *\r?\n)+)/m); return m ? Object.fromEntries([...m[1].matchAll(/GL(\S+) +(\d+(?:\.\d+)?)/g)].map(x => [x[1], Number(x[2])])) : {}; }

/** one lesson, in the form of staad_lessons.py. row, res: the last request and its result.json; rf: { fields, summary } of the run it received; first: the design row before a last check; std: the text of the .std that row received */
function lnRead(row, res, rf, first, std) {
  if (row.status !== 'done' || res?.status !== 'ok' || res.demo === true) throw new Error('not a finished STAAD analysis');
  const D = row.design || {}, sum = rf?.summary || {}, S0 = row.kind === 'design' ? res.design : first?.result?.design, by = new Map(lnList(S0?.groups).map(g => [g.id, g])), own = new Map(lnList(first?.design?.groups).map(g => [g.id, lnNum(g.frame_ratio)])), mem = new Map(); if (Array.isArray(D)) throw new Error('several buildings in one design');
  for (const m of lnList(res.members)) if (lnNum(m.ratio) != null) mem.set(m.member, [...(mem.get(m.member) || []), m]);
  let exact = lnList(D.groups).length > 0;
  const groups = lnList(D.groups).map(g => {
    const s = by.get(g.id), start = s?.start || g.section || null, final = s?.final || g.section || null, changed = !start || !final || (S0 && !s) ? null : !lnSame(start, final); if (row.kind === 'design' && changed !== false) exact = false;   // one part changed: the forces moved in the others too
    const ms = lnList(g.members).flatMap(id => mem.get(id) || []), w = ms.reduce((a, m) => (a && a.ratio >= m.ratio ? a : m), null), full = ms.map(m => lnNum(m.ratio_file)).filter(v => v != null), mine = lnNum(g.frame_ratio);
    return { id: g.id, part: g.part ?? null, start, final, changed, x0: w?.x0 ?? null, x1: w?.x1 ?? null, splice_at_start: g.splice_at_start ?? null, splice_at_end: g.splice_at_end ?? null,
      rafco_frame: mine, rafco_frame_own_design: first ? own.get(g.id) ?? null : mine, staad: w ? w.ratio : null, staad_full_stiffness: full.length ? Math.max(...full) : null, diff: lnDiff(mine, w ? w.ratio : null), staad_governs: w ? lnPick(w, LN_GOV) : null }; });
  const sv = new Map(); for (const r of lnList(res.service)) { const st = lnNum(r.staad), lim = lnNum(r.limit), it = String(r.item || ''), k = it === 'eave_drift' ? 'drift' : it.startsWith('rafter_deflection') ? 'defl' : null; if (k && lim && st != null) sv.set(`${r.frame}|${k}`, Math.max(sv.get(`${r.frame}|${k}`) || 0, lnR3(st / lim))); }
  const service = [...sv].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, st]) => { const [frame, item] = k.split('|'); const v = lnNum(sum.serviceability?.[frame]?.[item]); return { frame, item, rafco_frame: v, staad: st, diff: lnDiff(v, st) }; });
  const a = lnNum(S0?.start_kg), b = lnNum(S0?.final_kg), why = { calc: [], start: [], weight: [] };
  if (!exact) why.calc.push('STAAD changed sections, so the two sets of ratios belong to different frames; a check on the final sections is needed');
  if (row.decision !== 'approved') for (const k in why) why[k].push('not approved');
  if (!S0) why.weight.push('a check, not a design: no weight search'); else { if (S0.stopped !== 'converged') why.weight.push('the search did not finish'); if (lnList(S0.unproven).some(t => String(t).includes('بره اشتراطات'))) why.weight.push('the first sections broke the plate rules, so part of the change is the rules'); }
  const missing = [!Object.keys(sum.serviceability || {}).length && 'sway and deflection', !lnList(sum.members).length && 'ratio of each member with its governing check', !lnList(res.reactions).some(r => lnNum(r.frame_fx) != null || lnNum(r.frame_fy) != null) && 'reactions', !rf?.fields && 'the input of the run'].filter(Boolean);
  return { form: 2, lesson: row.id, kind: row.kind, decision: row.decision, passed: res.passed ?? null, engine: D.engine ?? null, station: res.station_version ?? null, code: D.code ?? null,
    building: Object.fromEntries(Object.entries(rf?.fields || {}).filter(([k]) => !LN_NAMES.includes(k))),
    rafco_frame_run: first || row.kind === 'verify' ? "check of STAAD's sections" : 'own design', rafco_frame_ratio_basis: 'not stated by RAFCO-Frame: groups[].frame_ratio of design.json', rafco_frame_3d_by_line: ln3d(std), comparable: exact, groups, service,
    splices: Object.fromEntries(Object.entries(row.sections?.frames || {}).map(([k, f]) => [k, Object.fromEntries(Object.entries(f || {}).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v)).map(([p, v]) => [p, v.splices ?? null]))])),
    station_options: res.options ?? null, request_options: (S0 ? first || row : row).options ?? null, search: S0 ? lnPick(S0, ['rounds', 'stopped', 'depth_note', 'unproven', 'clear_height_start_m', 'clear_height_final_m']) : null,
    rafco_frame_members: lnList(sum.members).map(m => lnPick(m, ['frame', 'member', 'seg', 'x0', 'x1', 'uc', 'gov', 'kg'])),
    weight: { start_kg: a, final_kg: b, change_pct: a && b ? Math.round(1000 * (b - a) / a) / 10 : null }, use: Object.fromEntries(Object.entries(why).map(([k, v]) => [k, !v.length])), why_not: Object.fromEntries(Object.entries(why).filter(([, v]) => v.length)), rafco_frame_did_not_send: missing };
}
// the lesson, and what it was read from
async function lnLoad(p) {
  const one = async (t, id, cols) => { const { data, error } = await S.sb.from(t).select(cols).eq('id', id).maybeSingle(); if (error) throw error; return data; };
  const text = async path => { const { data, error } = await ST_FILES().download(path); if (error) throw error; return data.text(); };
  const row = await one('st_jobs', p.job, '*'); if (!row?.files?.['result.json']) throw new Error(L('ملف result.json مش موجود', 'result.json is missing'));
  const res = JSON.parse(await text(row.files['result.json'])), off = String(row.rf_job).match(/^off:(\d+)$/), first = p.design_job && p.design_job !== p.job ? await one('st_jobs', p.design_job, '*') : null;
  const rf = off ? await one('rf_jobs', Number(off[1]), 'fields,summary:result->summary').catch(() => null) : null;      // a run on an engineer's own PC is not on the server
  const std = await text(row.std_path).catch(() => null);
  return { row, res, rf, first, std, text, lesson: lnRead(row, res, rf, first, std) };
}

// ---------- the download: files without names and prices ----------
const LN_DROP = new Set([...LN_NAMES, 'job_no', 'jobno', 'pcode', 'project_no', 'std_file', 'std_name', 'decided_by', 'decided_by_name', 'created_by', 'created_by_name', 'files', 'estimate', 'note']);
const lnClean = v => (Array.isArray(v) ? v.map(lnClean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !LN_DROP.has(k)).map(([k, x]) => [k, lnClean(x)])) : v);
/** the names of a project, longest first. A short one, or one without a letter, could stand for something else and is not searched for */
function lnNames(x) {
  const n = x.row.design?.note || {}, f = x.rf?.fields || {}, pr = S.projMap?.[x.row.pcode] || {}, all = [x.row.pcode, n.project, n.client, n.location, n.checked_by, f.job, f.name, f.client, f.project, f.location, pr.name, pr.client, pr.client_name, pr.location].map(v => String(v ?? '').trim());
  return [...new Set(all)].filter(v => v.length >= 4 && /\p{L}/u.test(v)).sort((a, b) => b.length - a.length);
}
const lnEsc = v => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), lnHide = (t, names) => names.reduce((s, n) => s.replace(new RegExp(lnEsc(n), 'giu'), '***'), t);
// in a .std only remarks and titles are changed: a project called "Steel" must not touch the word in a command
const lnStd = (t, names) => t.replace(/^START JOB INFORMATION[\s\S]*?^END JOB INFORMATION/m, 'START JOB INFORMATION\nENGINEER DATE 01-Jan-26\nEND JOB INFORMATION').replace(/^\* Job .*(\r?\n)/gm, '').split('\n').map(l => { const i = /^\s*\*/.test(l) ? 0 : l.search(/\bTITLE\b/); return i < 0 ? l : l.slice(0, i) + lnHide(l.slice(i), names); }).join('\n');
const LN_STD = /^(steel|concrete|frame|space|truss|roof|wind|load|live|dead|member|material|design|title|type|time|date|name)$/i;   // STAAD's own words: in a command they are not the project's name
/** [[file name, text]] of one lesson, and what could not be read */
async function lnFiles(x) {
  const names = lnNames(x), js = v => lnHide(JSON.stringify(lnClean(v), null, 1), names), out = [], missing = [], add = async (name, fn) => { try { const t = await fn(); if (t == null) throw new Error('missing'); out.push([name, t]); } catch (e) { missing.push(name); } }, std = async path => (path ? lnStd(await x.text(path), names) : null);
  const pack = async (d, r, res) => {
    await add(`${d}/rafco_frame.std`, async () => (r === x.row && x.std != null ? lnStd(x.std, names) : std(r.std_path))); await add(`${d}/rafco_frame_design.json`, async () => (r.design ? js(r.design) : null));
    await add(`${d}/rafco_frame_sections.json`, async () => (r.sections ? js(r.sections) : null)); await add(`${d}/staad_final.std`, () => std(r.files?.['final.std'])); await add(`${d}/staad_result.json`, async () => js(res || JSON.parse(await x.text(r.files['result.json'])))); };
  if (x.first) await pack('1_design', x.first); await pack(x.first ? '2_check_of_final_sections' : '1_' + x.row.kind, x.row, x.res); await add('rafco_frame_run.json', async () => (x.rf ? js({ fields: x.rf.fields, summary: x.rf.summary }) : null));
  const left = out.filter(([f, t]) => names.some(n => !(/\.std$/.test(f) && LN_STD.test(n)) && new RegExp(lnEsc(n), 'iu').test(t))).map(([f]) => f);
  return { files: out, missing, left, lesson: { ...JSON.parse(lnHide(JSON.stringify(x.lesson), names)), files: out.map(f => f[0]), files_missing: missing, names: left.length ? 'may remain in: ' + left.join(', ') : 'removed' } };
}

const lnCounts = p => p.state === 'final' && !p.not_real, lnWhole = p => lnCounts(p) && p.rf_kg > 0 && p.staad_kg > 0 && p.stopped === 'converged' && !p.old_rules, lnEst = p => lnCounts(p) && p.est_kg > 0 && p.staad_kg > 0 && Array.isArray(p.est_changed) && !p.est_changed.length;
const lnPct = (a, b) => { if (!(a > 0 && b > 0)) return '—'; const v = 100 * (a - b) / b; return `<b class="ltr">${v > 0 ? '+' : ''}${esc(v.toFixed(1))}%</b>`; }, lnKg = v => (v > 0 ? syKg(v) : '<span class="muted">—</span>');
const LN_STATE = { final: L('معتمد', 'Approved'), working: L('شغال', 'Running'), waiting: L('مستني اعتماد', 'Waiting for approval'), failed: L('ما نجحش', 'Did not pass'), rejected: L('مرفوض أو اتسحب', 'Rejected or withdrawn'), error: L('ما كملش', 'Did not finish') };
/** the difference of the whole: large buildings weigh more, and a plus does not hide a minus */
function lnSum(l, k) { const a = l.reduce((s, p) => s + p[k], 0), b = l.reduce((s, p) => s + p.staad_kg, 0), far = l.map(p => 100 * (p[k] - p.staad_kg) / p.staad_kg); return l.length ? { n: l.length, a, b, lo: Math.min(...far), hi: Math.max(...far) } : null; }

async function pageLearn(el) {
  el.innerHTML = `<div class="muted">${L('بيتحمّل…', 'Loading…')}</div>`; const { data, error } = await S.sb.rpc('st_pairs'); if (!el.isConnected) return; if (error) { el.innerHTML = `<div class="msg err">${esc(errText(error))}</div>`; return; }
  const P = lnList(data), E = lnSum(P.filter(lnEst), 'est_kg'), W = lnSum(P.filter(lnWhole), 'rf_kg'), real = P.filter(lnCounts), eng = [...new Set(P.filter(lnWhole).map(p => p.engine || '—'))], sg = v => `<bdi dir="ltr">${v > 0 ? '+' : ''}${esc(v.toFixed(1))}%</bdi>`;
  const line = (id, t, x) => `<tr id="${id}"><td>${t}</td><td>${x ? x.n : 0}</td><td>${x ? syKg(x.a) : '—'}</td><td>${x ? syKg(x.b) : '—'}</td><td>${x ? lnPct(x.a, x.b) : '—'}</td><td>${x ? `${sg(x.lo)} ${L('لـ', 'to')} ${sg(x.hi)}` : '—'}</td></tr>`;
  el.innerHTML = `<h3 style="margin:12px 0 4px">${L('RAFCO-Frame قريب من STAAD قد إيه؟', 'How close is RAFCO-Frame to STAAD?')}</h3>
    <div class="muted">${L('وزن الفريمات وأعمدة الحائط النهائي بس. الزيادة معناها إن RAFCO-Frame أتقل من STAAD، والناقص معناه إنه أخف.', 'Frames and end wall columns only. A plus means RAFCO-Frame is heavier than STAAD, a minus that it is lighter.')}</div>
    ${real.length ? '' : `<div class="msg wait" id="ln-none">${L('لسه مفيش تصميم معتمد من STAAD على مشروع حقيقي، فمفيش رقم نحكم بيه. أول مبنى يتعتمد هيظهر هنا لوحده.', 'No STAAD design of a real project is approved yet, so there is no figure to judge by. The first approved building appears here by itself.')}</div>`}
    <div class="tbl-wrap"><table class="erows" id="ln-sum"><thead><tr><th></th><th>${L('مباني', 'Buildings')}</th><th>RAFCO-Frame</th><th>STAAD</th><th>${L('الفرق', 'Difference')}</th><th>${L('من أقل لأعلى مبنى', 'Lowest to highest building')}</th></tr></thead><tbody>
      ${line('ln-est', L('<b>الاستيميشن</b>، والمبنى ما اتغيرش بعده', '<b>Estimation</b>, building not changed since'), E)}${line('ln-rf', L('<b>RAFCO-Frame في التصميم</b>، نفس البيانات', '<b>RAFCO-Frame in Design</b>, same data'), W)}
      ${eng.length > 1 ? eng.map(v => line('', `<span class="muted ltr">${esc(v)}</span>`, lnSum(P.filter(p => lnWhole(p) && (p.engine || '—') === v), 'rf_kg'))).join('') : ''}</tbody></table></div>
    <h4 style="margin-top:14px">${L('كل المباني اللي راحت STAAD', 'Every building that went to STAAD')} <span class="muted" style="font-weight:400">(${P.length})</span> ${real.length ? `<button class="btn ghost sm" id="ln-out">${L('نزّل الدروس بملفاتها لمطورين RAFCO-Frame', 'Download the lessons and their files for RAFCO-Frame’s developers')}</button>` : ''}</h4>
    <div class="tbl-wrap"><table class="erows" id="ln-all"><thead><tr><th>${L('المبنى', 'Building')}</th><th>${L('الحالة', 'State')}</th><th>${L('الاستيميشن', 'Estimation')}</th><th>${L('RAFCO-Frame', 'RAFCO-Frame')}</th><th>STAAD</th><th>${L('الاستيميشن عن STAAD', 'Estimation against STAAD')}</th><th>${L('RAFCO-Frame عن STAAD', 'RAFCO-Frame against STAAD')}</th><th></th></tr></thead><tbody>
    ${P.map((p, i) => { const note = [p.not_real && `${L('مش محسوب', 'Not counted')}: ${p.not_real}`, p.state === 'final' && lnList(p.open).length && L('اتعتمد وفيه نقط مفتوحة بسبب مكتوب', 'approved with open points and a written reason'), lnList(p.est_changed).length && `${L('اتغير بعد الاستيميشن', 'changed after the estimation')}: ${p.est_changed.map(k => { const d = rfDef(k); return d ? L(d.ar, d.en) : k; }).join('، ')}`, p.old_rules && L('أول قطاعات كانت بره اشتراطات الألواح، فالفرق مش كله من الحساب', 'the first sections broke the plate rules, so the difference is not all calculation'), p.staad_kg > 0 && p.stopped !== 'converged' && L('بحث STAAD ما خلصش', 'STAAD’s search did not finish')].filter(Boolean);
      return `<tr data-ln="${i}" ${lnCounts(p) ? '' : 'class="muted"'}><td><b class="ltr">${esc(p.project_no)}</b> ${esc(p.building || '')}<br><span class="muted ltr">${esc(String(p.at || '').slice(0, 10))} · ${esc(p.engine || '')}</span>${note.map(t => `<div class="muted">${esc(t)}</div>`).join('')}</td><td>${LN_STATE[p.state] || esc(p.state)}</td><td>${lnKg(p.est_kg)}</td><td>${lnKg(p.rf_kg)}</td><td>${lnKg(p.staad_kg)}</td><td>${lnPct(p.est_kg, p.staad_kg)}</td><td>${lnPct(p.rf_kg, p.staad_kg)}</td>
        <td>${['working', 'error'].includes(p.state) ? '' : `<button class="btn ghost sm" data-ln-open="${i}">${L('التفاصيل', 'Details')}</button>`}${isCEO() ? ` <button class="btn ghost sm" data-ln-mark="${i}">${p.not_real ? L('احسبه', 'Count it') : L('مش حقيقي', 'Not real')}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`;
  $$('[data-ln-open]', el).forEach(b => b.onclick = async () => { b.disabled = true; try { lnShow(P[b.dataset.lnOpen], (await lnLoad(P[b.dataset.lnOpen])).lesson); } catch (e) { fail(e); } b.disabled = false; });
  $$('[data-ln-mark]', el).forEach(b => b.onclick = () => lnMark(P[b.dataset.lnMark], () => pageLearn(el)));
  const out = $('#ln-out', el); if (out) out.onclick = async () => { out.disabled = true; const bad = [], left = []; let n = 0;
    try { await needZip(); const z = new PizZip();
      for (const p of real) try { const f = await lnFiles(await lnLoad(p)), d = `lesson_${f.lesson.lesson}/`; z.file(d + 'lesson.json', JSON.stringify(f.lesson, null, 1)); f.files.forEach(([name, t]) => z.file(d + name, t)); n++; if (f.left.length) left.push(p.project_no); if (f.missing.length) bad.push(`${p.project_no} ${p.building}: ${f.missing.join(', ')}`); } catch (e) { bad.push(`${p.project_no} ${p.building}: ${e.message || e}`); }
      if (n) snSave(z.generate({ type: 'blob', compression: 'DEFLATE' }), 'RAFCO-Frame lessons.zip');
      if (left.length) modal({ title: L('راجع الملفات قبل ما تبعتها', 'Check the files before you send them'), body: `<div class="msg err" id="ln-left">${L('ممكن يكون لسه فيها اسم المشروع أو العميل', 'A project or client name may still be in them')}: <span class="ltr">${esc(left.join(', '))}</span></div>` });
      if (bad.length) toast(`${L('ما اتقراش', 'Not read')}: ${bad.join(' · ')}`, true); } catch (e) { fail(e); } out.disabled = false; };
}
async function lnMark(p, again) {
  const save = async why => { const { error } = await S.sb.rpc('st_pair_mark', { p_project: p.project_no, p_reason: why }); if (error) { fail(error); return false; } again(); return true; };
  if (p.not_real) { await save(''); return; }
  const m = modal({ title: `${p.project_no}: ${L('مش مشروع حقيقي', 'not a real project')}`, body: `<label>${L('السبب', 'Reason')}<input id="ln-why" maxlength="300"></label><div class="muted">${L('كل مباني المشروع بتخرج من الحساب، ومفيش حاجة بتتمسح.', 'All buildings of the project leave the figures; nothing is deleted.')}</div>`, foot: `<button class="btn" id="ln-ok">${L('احفظ', 'Save')}</button>` });
  $('#ln-ok', m.el).onclick = async () => { const v = $('#ln-why', m.el).value.trim(); if (!v) return toast(L('اكتب السبب', 'Write the reason'), true); if (await save(v)) m.close(); };
}
function lnShow(p, l) {
  const n = v => (v == null ? '—' : `<span class="ltr">${esc(Number(v).toFixed(2))}</span>`), V = { same: ['in', L('زي بعض', 'Same')], heavy: ['warn', L('RAFCO-Frame متحفظ', 'RAFCO-Frame is cautious')], unsafe: ['out', L('RAFCO-Frame أقل من STAAD', 'RAFCO-Frame is below STAAD')], missing: ['gray', L('رقم ناقص', 'Figure missing')], 'sections changed': ['gray', L('القطاع اتغير', 'Other sections')] }, pill = v => `<span class="pill ${V[v][0]}">${V[v][1]}</span>`;
  const M = { 'sway and deflection': L('الحركة الجانبية والترخيم', 'sway and deflection'), 'ratio of each member with its governing check': L('نسبة كل عضو والحالة الحاكمة', 'each member’s ratio and governing check'), reactions: L('ردود الأفعال', 'reactions'), 'the input of the run': L('بيانات المبنى (التصميم اتعمل على جهاز المهندس)', 'the building data (designed on the engineer’s own PC)') };
  modal({ wide: true, title: `${p.project_no} ${p.building || ''} · RAFCO-Frame / STAAD`, body: `${l.use.calc ? '' : `<div class="msg wait" id="ln-why-not">${l.why_not.calc.includes('not approved') && l.why_not.calc.length === 1 ? L('النتيجة مش معتمدة، فالمقارنة للعرض بس.', 'The result is not approved, so this comparison is only for information.') : L('STAAD غيّر قطاعات، فالنسب هنا لفريمين مختلفين ومينفعش نحكم بيها على حساب RAFCO-Frame. المقارنة بتبقى صح بعد فحص القطاعات النهائية.', 'STAAD changed sections, so these ratios belong to two different frames and say nothing about RAFCO-Frame’s calculation. A check of the final sections makes them comparable.')}</div>`}
    <div class="tbl-wrap"><table class="erows" id="ln-g"><thead><tr><th>${L('الجزء', 'Part')}</th><th>${L('قطاع RAFCO-Frame', 'RAFCO-Frame section')}</th><th>${L('قطاع STAAD', 'STAAD section')}</th><th>${L('نسبة RAFCO-Frame', 'RAFCO-Frame ratio')}</th><th>${L('نسبة STAAD', 'STAAD ratio')}</th><th></th><th>${L('الحاكم في STAAD', 'Governs in STAAD')}</th></tr></thead><tbody>
    ${l.groups.map(g => `<tr><td>${esc(syName(g.id))}</td><td>${g.start ? sySec(g.start) : '—'}</td><td>${g.changed ? `<b>${sySec(g.final)}</b>` : g.changed === false ? L('زي ما هو', 'unchanged') : '—'}</td><td>${n(g.rafco_frame)}</td><td>${n(g.staad)}</td><td>${pill(lnVerdict(l, g.diff))}</td><td class="muted ltr">${esc([g.staad_governs?.gl != null && `GL${g.staad_governs.gl}`, g.staad_governs?.combo, g.staad_governs?.clause].filter(Boolean).join(' · '))}</td></tr>`).join('')}
    ${l.service.map(s => `<tr><td>${esc(syKind(s.frame) || s.frame)} — ${s.item === 'drift' ? L('الحركة الجانبية من المسموح', 'side sway over its limit') : L('ترخيم الرافتر من المسموح', 'rafter deflection over its limit')}</td><td></td><td></td><td>${n(s.rafco_frame)}</td><td>${n(s.staad)}</td><td>${pill(lnVerdict(l, s.diff))}</td><td></td></tr>`).join('')}</tbody></table></div>
    ${l.rafco_frame_did_not_send.length ? `<div class="muted" id="ln-miss" style="margin-top:8px">${L('ناقص من ناحية RAFCO-Frame', 'Missing on RAFCO-Frame’s side')}: ${l.rafco_frame_did_not_send.map(k => esc(M[k] || k)).join('، ')}</div>` : ''}` });
}
{ const base = pageEngWork; pageEngWork = async function (stage, tab) {
  const on = stage === 'design' && (tab || S._ewTab?.design) === 'learn'; await base(stage, on ? 'log' : tab); if (stage !== 'design') return; const bar = $('#page .ew-tabs'); if (!bar || $('[data-ew="learn"]', bar)) return;
  const a = document.createElement('a'); a.dataset.ew = 'learn'; a.textContent = '⚖ ' + L('RAFCO-Frame وSTAAD', 'RAFCO-Frame and STAAD'); a.onclick = () => pageEngWork('design', 'learn'); bar.append(a);
  if (!on) return; S._ewTab.design = 'learn'; $$('a', bar).forEach(x => x.classList.toggle('active', x === a)); const el = $('#ew-b'); if (el) await pageLearn(el);
}; }
