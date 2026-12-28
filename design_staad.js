/* RAFCO ERP — round 42 (TRIAL, not released): the whole steel design in the Design section, checked by STAAD.
   No AI, except the reading of client files, which uses the AI function that Estimation already has.
   Loaded after r41.js and before nav.js. Needs st_jobs.sql. From a design job: RAFCO-Frame makes the model, STAAD checks it,
   a named engineer approves, and the sections go back to RAFCO-Frame. Estimation is not changed.
   The browser never talks to the STAAD PC: it writes a request in st_jobs, the STAAD station takes it and writes the result back. */
'use strict';

const ST_LIM = { bf: [125, 1000], tf: [4, 50], tw: [4, 25] };          // plate limits confirmed 2026-12-22, same list as the STAAD tool
// a request that got no answer: Chrome, Firefox and Safari each say it in their own words
const stNet = e => /Failed to fetch|Load failed|NetworkError|network request failed|network connection was lost|ERR_INTERNET|ERR_NETWORK/i.test(String(e?.message || e || ''));
const stWords = e => (stNet(e) ? errText(e) : e.message);
const ST_ALIVE = 3 * 60000, ST_POLL = 5000;
// has the form changed since the job? A field the job did not have counts only when it is not at its default (a newer engine adds fields); price rates do not change the model
// The mezzanine and attachments tables are text on the form and a list in the job (rf75Lists2Arr): both are compared as lists
const stVal = x => { const a = Array.isArray(x) ? x : typeof x === 'string' ? rf75Parse(x) : null; return a ? (a.length ? stKey(a) : '') : String(x ?? '').trim(); };
const stChanged = (form, job) => { const v = stVal, geo = k => { const x = form[k] ?? job[k]; return typeof x !== 'object' || Array.isArray(x); }; return !!job && (Object.keys(job).filter(geo).some(k => k in form && v(form[k]) !== v(job[k])) || Object.keys(form).filter(geo).some(k => !(k in job) && v(form[k]) !== v(rfDef(k)?.default))); };
const stRow = s => `<bdi dir="ltr">${esc(`${(s?.outer_flange || []).join('×')} / ${s?.web} / ${(s?.inner_flange || []).join('×')}`)}</bdi>`;   // HTML: outer flange / web / inner flange, mm
const stOver = a => (Array.isArray(a) ? a : []).filter(x => Number(x.staad) > Number(x.limit));   // deflection and sway over the limit
const stMust = r => (r?.notes || []).filter(x => x.level === 'must' && x.id !== 'DEMO');
// 'passed', 'open' (nothing fails, but something is not shown: an approver may close with a written reason) or 'failed'. The same rule as st_verdict() and st_closable() in st_jobs.sql
const ST_CLOSABLE = ['missing_cases', 'service_not_checked', 'proposals_open', 'bracing_unconfirmed'];
const ST_CODE = { unstable: L('التحليل مش مستقر', 'The analysis is unstable'), members: L('أعضاء فوق الحد', 'Members over the limit'), service: L('الترخيم أو الحركة الجانبية فوق الحد', 'Deflection or side sway over the limit'),
  bracing: L('شكالات فوق قدرتها (قضبان أو مواسير)', 'Bracing over its capacity (rods or struts)'), reduced_stiffness: L('التحليل ما استقرش بالجساءة المخفضة 0.8', 'The analysis did not converge at 0.8 stiffness'),
  bracing_unconfirmed: L('شكالات ناجحة في القوة المحورية بس، وفيه حاجة فيها مش مؤكدة', 'Struts that pass for axial force only, with something not confirmed'),
  members_not_checked: L('أعضاء في الموديل STAAD ما فحصهاش', 'Members of the model that STAAD did not check'), parts_not_modelled: L('أجزاء من المبنى مش في موديل STAAD', 'Parts of the building that are not in the STAAD model'),
  missing_cases: L('حالات تحميل ناقصة', 'Missing load cases'), service_not_checked: L('الترخيم والحركة الجانبية ما اتراجعوش', 'Deflection and side sway were not checked'), proposals_open: L('فيه قطاعات مقترحة لسه ما اتقررش فيها', 'Proposed sections are not decided yet'),
  changes_over: L('بالتعديلات المطلوبة المبنى بيعدّي الحد. غيّر الطلب', 'With the requested changes, the building goes over a limit. Change the request') };
const stTold = r => typeof r?.passed === 'boolean' && Array.isArray(r.blocked_by) && Array.isArray(r.failed_by);   // station 0.4.0 or later
const stOpen = r => [...new Set([...(Array.isArray(r?.blocked_by) ? r.blocked_by : []), ...(Array.isArray(r?.failed_by) ? r.failed_by : [])])];
const stVerdict = r => { if (r?.status !== 'ok' || !stTold(r) || r.failed_by.length || r.not_checked?.length || r.not_modelled?.length || r.summary?.over_limit !== 0 || stOver(r.service).length || !r.blocked_by.every(c => ST_CLOSABLE.includes(c))) return 'failed'; return r.blocked_by.length ? 'open' : r.passed ? 'passed' : 'failed'; };
const stClean = r => stVerdict(r) !== 'failed';
// struts that wind also bends: STAAD sees only their axial force, so the building closes only on RAFCO-Frame's own ratio for both (design.unbraced[]), 1.0 or less.
// It gives two: rf_ratio (the purlin may twist) and rf_ratio_held (it may not). The held one counts only when the station's result says so, with who decided it and when. The struts not proven; '?' when the station gave no lists. The same rule as st_bending_open()
const stUnbraced = (row, m) => (Array.isArray(row?.design?.unbraced) ? row.design.unbraced : []).filter(e => Array.isArray(e?.members) && e.members.some(x => String(x) === String(m)));
const stTwist = r => { const t = r?.strut_twist, full = x => typeof x === 'string' && !!x.trim(); return t && typeof t === 'object' && !Array.isArray(t) && t.held === true && full(t.decided_by) && full(t.decided_on) ? t : null; };      // the same rule as st_twist_held()
const stRf = (r, e) => (stTwist(r) && e.rf_ratio_held != null ? e.rf_ratio_held : e.rf_ratio);      // held but no such ratio: the stricter one
// STAAD changed the frames of a design: RAFCO-Frame's ratios came with its own earlier sections and prove nothing for the final ones. The building closes on a check of RAFCO-Frame's run on the final sections (design_final_check.js). The same rule as st_design_again()
const stAgain = row => row?.kind === 'design' && !!row.result?.blocked_by?.includes?.('bracing_unconfirmed') && !(syGroups(row).length && syGroups(row).every(g => sySame(g?.start, g?.final)));
// RAFCO-Frame's ratio of a strut belongs to the axial force it was made for. STAAD's force is the one that counts: where it is more than 2% larger, that is said beside the result and holds nothing, as decided.
// The ratio raised by the square of the forces is an estimate. Station 0.7.2 writes the forces in the row; for earlier ones they come from result.json
const ST_BRACE = new Map(), stNum = v => (typeof v === 'number' && isFinite(v) ? v : null), stVer072 = v => { const m = String(v ?? '').match(/^(\d{1,6})\.(\d{1,6})\.(\d{1,6})/), n = m && m.slice(1).map(Number); return !!n && (n[0] > 0 || n[1] > 7 || (n[1] === 7 && n[2] >= 2)); };
const stForceInRow = r => Array.isArray(r?.struts_force) || stVer072(r?.station_version) || (Array.isArray(r?.notes) && r.notes.some(n => n?.id === 'STRUT_AXIAL'));
async function stReadForces(row) {
  if (!row || ST_BRACE.has(row.id) || row.status !== 'done' || stForceInRow(row.result) || !row.result?.blocked_by?.includes?.('bracing_unconfirmed') || !row.result.struts_unconfirmed?.bending?.length || !row.files?.['result.json']) return;
  try { const { data, error } = await Promise.race([ST_FILES().download(row.files['result.json']), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 10000))]); if (error) throw error; const b = JSON.parse(await data.text()).bracing; ST_BRACE.set(row.id, Array.isArray(b) ? b : []); } catch (e) { console.warn('strut forces', e); }   // not read: said so, and read again the next time
}
const stForceMore = row => { const r = row?.result, l = r?.struts_unconfirmed?.bending; if (!Array.isArray(l) || !r.blocked_by?.includes?.('bracing_unconfirmed')) return [];
  const inRow = stForceInRow(r), all = inRow ? (Array.isArray(r.struts_force) ? r.struts_force : []).map(x => ({ m: x?.member, n: stNum(x?.demand_kN), f: stNum(x?.rf_axial_kN)})) : ST_BRACE.has(row.id) ? ST_BRACE.get(row.id).filter(b => b?.type === 'strut').map(b => ({ m: b.member, n: stNum(b.demand) })) : null;
  return l.flatMap(m => { const id = String(m); if (!all) return { member: id, why: 'unread' }; const mine = all.filter(x => String(x.m) === id), es = stUnbraced(row, m); if (!mine.length || !es.length) return { member: id, why: 'missing' }; let worst = null;
    for (const x of mine) for (const e of es) { const q = stNum(stRf(r, e)), fs = [stNum(e.rf_axial_kN), x.f].filter(v => v != null).map(Math.abs), f = Math.min(...fs), n = x.n == null ? null : Math.abs(x.n); let why = '';
      if (n == null || q == null || !fs.length || (inRow && x.f == null)) why = 'missing'; else if (n <= f * 1.02) continue; else why = 'more';
      const est = why === 'more' && f > 0 ? q * (n / f) ** 2 : null; if (!worst || why === 'missing' || (worst.why !== 'missing' && (est ?? Infinity) > (worst.est ?? Infinity))) worst = { member: id, why, staad: n, frame: fs.length ? f : null, ratio: q, est }; }
    return worst || []; }); };
const stForceLi = s => { const m = `${L('العضو', 'Member')} <span class="ltr">${esc(s.member)}</span>: `; if (s.why === 'missing') return `<li>${m}${L('القوة أو النسبة ناقصة، فما اتقارنتش', 'the force or the ratio is missing, so it was not compared')}</li>`;
  return `<li>${m}${L('قوته في STAAD', 'STAAD’s force is')} <b class="ltr">${esc(s.staad.toFixed(1))} kN</b>${L('، واتفحص مع عزم الرياح على', '; it was checked with wind bending for')} <span class="ltr">${esc(s.frame.toFixed(1))} kN</span>.${s.est == null ? '' : s.est > 1 ? ` <b>${L('بالتقدير نسبته حوالي', 'By estimate its ratio is about')} <span class="ltr">${esc(s.est.toFixed(2))}</span>${L('، يعني محتاج قطاع أكبر.', ', so it needs a larger section.')}</b>` : ` ${L('بالتقدير نسبته حوالي', 'By estimate its ratio is about')} <span class="ltr">${esc(s.est.toFixed(2))}</span>.`}</li>`; };
const stBendOpen = row => { if (stAgain(row)) return ['again']; const r = row?.result, l = r?.struts_unconfirmed?.bending; if (!Array.isArray(r?.blocked_by) || !r.blocked_by.includes('bracing_unconfirmed')) return []; if (!Array.isArray(l)) return ['?'];
  return l.filter(m => { const e = stUnbraced(row, m); return !e.length || !e.every(x => typeof stRf(r, x) === 'number' && stRf(r, x) >= 0 && stRf(r, x) <= 1); }).map(String); };
const stBendHtml = row => { if (stAgain(row)) return `<li id="st-again"><b>${L('STAAD غيّر القطاعات، ونسب الشكالات اللي من RAFCO-Frame محسوبة على القطاعات القديمة، فما ينفعش المبنى يتقفل بيها.', 'STAAD changed the sections, and RAFCO-Frame’s ratios for the struts are for the earlier ones, so the building cannot be closed on them.')}</b><br>${L('RAFCO-Frame يحسب على القطاعات النهائية، وSTAAD يفحص الموديل ده، والاعتماد يبقى على الفحص الأخير.', 'RAFCO-Frame calculates on the final sections, STAAD checks that model, and the approval is given on that last check.')}</li>`; const l = row?.result?.struts_unconfirmed?.bending, open = stBendOpen(row); if (open[0] === '?') return `<li><b>${L('المحطة ما بعتتش قايمة الشكالات، فالمبنى مش هينفع يتقفل. افحص تاني.', 'The station sent no list of the struts, so the building cannot be closed. Check again.')}</b></li>`; if (!l?.length) return '';
  const tw = stTwist(row.result), top = Math.max(...l.flatMap(m => stUnbraced(row, m).map(e => { const v = stRf(row.result, e); return typeof v === 'number' ? v : -1; })));
  return `<li>${top >= 0 ? `${L('أعلى نسبة للقوة المحورية مع الانحناء، من حساب RAFCO-Frame مش من STAAD', 'Highest ratio for axial force with bending, calculated by RAFCO-Frame and not by STAAD')}: <b class="ltr">${esc(top.toFixed(3))}</b><br>${tw ? `${L('محسوبة على إن المدادة ممنوعة من اللف. القرار من', 'Calculated with the purlin held against twist. Decided by')} ${esc(tw.decided_by)}، <span class="ltr">${esc(tw.decided_on)}</span>` : L('محسوبة على إن المدادة مش ممنوعة من اللف', 'Calculated with the purlin not held against twist')}` : L('RAFCO-Frame ما بعتش نسبة للقوة المحورية مع الانحناء', 'RAFCO-Frame sent no ratio for axial force with bending')}${open.length ? `<br><b>${L('المبنى مش هينفع يتقفل قبل ما النسبة تبقى موجودة و1.0 أو أقل للأعضاء', 'The building cannot be closed until the ratio is there and 1.0 or less for members')}: <span class="ltr">${open.map(esc).join(', ')}</span></b>` : ''}</li>`; };
// the building data a job was designed with. The local engine does not return it, and the 3D preview can change the saved form after the design, so it is kept when the job starts.
const stFields = (ctx, j) => { const R = ctx.est().inputs?._rframe || {}; return j.fields || (String(R.job_fields?.id) === String(j.id) ? R.job_fields.fields : R.fields); };
{ const base = rfPoll; rfPoll = function (root, ctx, id) { const cur = ctx.est(), R = cur.inputs?._rframe; if (ctx.design && R && String(R.job_fields?.id) !== String(id)) cur.inputs = { ...cur.inputs, _rframe: { ...R, job_fields: { id, fields: { ...R.fields } } } }; return base(root, ctx, id); }; }
const ST_KIND = { interior: L('كل الفريمات الداخلية النمطية', 'All typical interior frames'), interior_e: L('أول وآخر فريم داخلي', 'First and last interior frames'), end: L('فريمات النهاية', 'End frames'), ewc: L('أعمدة الحائط النهائي', 'End wall columns') };
const stGrp = g => { const m = String(g || '').match(/^(col|raf|c|r)(H|\d+)?$/); return m ? `${m[1][0] === 'c' ? L('العمود', 'Column') : L('الرافتر', 'Rafter')}${m[2] === 'H' ? ' ' + L('العالي', '(high side)') : m[2] ? ' ' + (Number(m[2]) + 1) : ''}` : String(g || ''); };

// STAAD must check with the edition the design uses (EXPORT_SPEC rule E1)
{ const base = rfExtraOpt; rfExtraOpt = function (box) { const o = base(box); if (!box?.closest?.('.rf')?._ctx?.design) return o; o.pricing = false; if (o.staad && rfHas('1.0.8')) o.staad_code = '2016'; if (rfHas('1.0.9')) o.folder = 'design'; return o; }; }
// prices are not part of the design
{ const base = rfFields; rfFields = function (box) { const o = base(box); if (box?.closest?.('.rf')?._ctx?.design) delete o.rates; return o; }; }

// rf_jobs.est_id means an estimation; a design row has another id, so the office engine's job gets none
{ const base = rfTab; rfTab = function (el, ctx) { const p = base(el, ctx); if (ctx.design && RF_CTX === ctx) RF_CTX = { ...ctx, est: () => ({ ...ctx.est(), id: null }) }; return p; }; }

// Put the accepted proposals into the last design's sections.
// Returns only the groups that change, or the reasons why RAFCO-Frame would refuse them.
const stPiece = p => `${ST_KIND[p.frame_kind] || p.frame_kind} — ${stGrp(p.group)} ${p.x0}–${p.x1} m`;
// same content, any key order
const stKey = o => JSON.stringify(o, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
function stEwc(p) { const o = p.new, d = p.sections?.[0]?.new?.[0]; return `${o.outer_flange.join('x')}/${d}x${o.web}/${o.inner_flange.join('x')}`; }
function stApply(sections, proposals, ids) {
  const errors = [], ed = { frames: {} }, all = sections?.frames || {}, on = new Set(ids), near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.006, same = (a, b) => Math.abs(Number(a) - Number(b)) < 0.06;
  if (!Object.keys(all).length) return { ...ed, errors: [L('التصميم ده مش راجع معاه تفاصيل القطاعات، فمش هينفع تتبعت لـ RAFCO-Frame', 'This design came back without its sections, so they cannot be sent to RAFCO-Frame')] };
  for (const p of proposals) {
    if (!on.has(p.id)) continue;
    const nm = stPiece(p), say = t => errors.push(`${nm}: ${t}`), n = p.new || {}, o = p.old || {}, [bf, t1] = n.outer_flange || [], [bi, t2] = n.inner_flange || [];
    for (const q of p.linked || []) if (!on.has(q)) say(`${L('لازم يتعتمد معاه', 'must be accepted together with')} ${stPiece(proposals.find(x => x.id === q) || { frame_kind: q, group: '', x0: '', x1: '' })}`);
    if (![bf, t1, bi, t2, n.web].every(v => isFinite(v) && v > 0)) { say(L('القطاع الجديد ناقص', 'the new section is incomplete')); continue; }
    const out = (v, r) => v < r[0] || v > r[1];
    if (out(bf, ST_LIM.bf) || out(bi, ST_LIM.bf) || out(t1, ST_LIM.tf) || out(t2, ST_LIM.tf) || out(n.web, ST_LIM.tw)) say(L('بره حدود الألواح المعتمدة', 'outside the approved plate limits'));
    if (p.frame_kind === 'ewc') { ed.ewc = stEwc(p); continue; }
    if (bf !== bi) { say(L('RAFCO-Frame بياخد عرض واحد للفلانشتين', 'RAFCO-Frame takes one width for both flanges')); continue; }
    const src = all[p.frame_kind]?.[p.group]; if (!src) { say(L('مش موجود في التصميم', 'not in the design')); continue; }
    const f = ed.frames[p.frame_kind] = ed.frames[p.frame_kind] || {}, g = f[p.group] = f[p.group] || { splices: [...(src.splices || [])], segs: src.segs.map(s => [...s]) };
    const rows = src.segs.map((s, i) => i).filter(i => src.segs[i][0] > p.x0 - 0.006 && src.segs[i][1] < p.x1 + 0.006);
    if (!rows.length || !near(src.segs[rows[0]][0], p.x0) || !near(src.segs[rows.at(-1)][1], p.x1)) { say(L('القطعة مش موجودة في التصميم', 'no such piece in the design')); continue; }
    if (rows.some(i => { const s = src.segs[i]; return !same(s[2], o.outer_flange?.[0]) || !same(s[3], o.outer_flange?.[1]) || !same(s[4], o.inner_flange?.[1]) || !same(s[5], o.web); })) { say(L('القطاع القديم مش مطابق للتصميم الحالي', 'the old section does not match the current design')); continue; }
    for (const i of rows) { const s = src.segs[i]; g.segs[i] = [s[0], s[1], bf, t1, t2, n.web, s[6], s[7]]; }     // depths always stay
  }
  for (const [k, gs] of Object.entries(ed.frames)) for (const [gk, g] of Object.entries(gs)) for (let i = 1; i < g.segs.length; i++)
    if (g.segs[i - 1][2] !== g.segs[i][2] && !g.splices.some(x => near(x, g.segs[i][0]))) errors.push(`${ST_KIND[k] || k} — ${stGrp(gk)} ${L('عند', 'at')} ${g.segs[i][0]} m: ${L('عرض الفلانشة اتغير من غير splice', 'the flange width changes without a splice')}`);
  return { ...ed, errors: [...new Set(errors)] };
}

// From RAFCO-Frame 1.0.10 the crane sway limit is at the rail ("level": "rail", with "pairs" of joints). A station before 0.5.0 compares the joints directly, on the unsafe side.
// A test version of 0.5.0 and an unknown version count as older. The same rules as st_needs_rail() and st_reads_rail() in the database
const stNeedsRail = d => (Array.isArray(d?.limits) ? d.limits : []).some(l => l?.level === 'rail' || (l?.pairs != null && !(Array.isArray(l.pairs) && !l.pairs.length)));
const stRailVer = v => { const s = String(v ?? ''), m = s.match(/^(\d{1,6})\.(\d{1,6})\.(\d{1,6})/), n = m && m.slice(1).map(Number); return !!n && (s === '0.5.0' || n[0] > 0 || n[1] > 5 || (n[1] === 5 && n[2] > 0)); };
const stVer061 = v => { const m = String(v ?? '').match(/^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/), n = m && m.slice(1).map(Number); return !!n && (n[0] > 0 || n[1] > 6 || (n[1] === 6 && n[2] >= 1)); };   // checks the rafters against the code's limits when RAFCO-Frame gives none
const stRailText = st => `${L('الكرين في التصميم ده حد حركته محسوب عند القضيب، ومحطة STAAD لازم تكون نسخة 0.5.0 أو أحدث عشان تفحصه صح.', 'The crane sway limit of this design is at the rail. The STAAD station must be version 0.5.0 or later to check it correctly.')} ${st ? `${L('المحطة دلوقتي نسخة', 'The station is version')} ${st.railOld || st.version || '—'}. ${L('حدّثها وبعدين ابعت الفحص.', 'Update it, then send the check.')}` : L('لسه مفيش محطة متوصلة.', 'No station is connected yet.')}`;
async function stStation() {
  const { data, error } = await S.sb.from('st_engines').select('name,last_seen,version,busy,info').order('last_seen', { ascending: false }).limit(20); if (error) throw error;
  const a = (data || []).map(e => ({ ...e, on: Date.now() - new Date(e.last_seen).getTime() < ST_ALIVE })), e = a[0]; if (!e) return null;
  const old = (e.on ? a.filter(x => x.on) : [e]).find(x => !stRailVer(x.version));   // any station that is on may take the request
  return { ...e, accepts: (e.on ? a.filter(x => x.on) : [e]).map(x => x.info?.accepts), versions: (e.on ? a.filter(x => x.on) : [e]).map(x => x.version), designs: (e.on ? a.filter(x => x.on) : [e]).every(x => x.info?.design === true), rail: !old, railOld: old?.version || '' };
}
// the names come from the database, never from this file
async function stApproval() { const { data, error } = await S.sb.rpc('st_approval'); if (error) throw error; return { me: false, names: [], ...(data || {}) }; }
/** the newest request of the building. When the engineer went back to an earlier design (design_drawings.js), the newest finished one of the design that is open, so a later request of another design does not hide it. A request under way always comes first */
async function stLast(ctx) {
  const id = ctx.est().id, job = String(ctx.est().inputs?._rframe?.job ?? ''), q = () => S.sb.from('st_jobs').select('*').eq('model_id', id), top = async x => { const { data, error } = await x.order('id', { ascending: false }).limit(1); if (error) throw error; return (data || [])[0] || null; };
  const row = await top(q()); if (!row || !job || ['queued', 'running'].includes(row.status) || [row.rf_job, row.rf_applied_job].some(x => String(x) === job)) return row;
  return await top(q().eq('rf_job', job).eq('status', 'done')) || row;
}

// why the station stopped, in plain words; its own text stays below it
const ST_WHY = [[/station stopped/i, L('محطة STAAD وقفت في نص الفحص. ابعت الطلب تاني.', 'The STAAD station stopped during the check. Send the request again.')],
  [/SProStaad/i, L('برنامج STAAD مش موجود على جهاز المحطة. بلّغ المسؤول عن الجهاز.', 'STAAD was not found on the station PC. Tell the person who looks after it.')],
  [/did not check members/i, L('STAAD ما فحصش كل الأعضاء، فالنتيجة ما اتسجلتش.', 'STAAD did not check every member, so no result was recorded.')],
  [/did not converge/i, L('التحليل ما استقرش مع القطاعات المقترحة. راجع التثبيت والـ bracing.', 'The analysis did not converge with the proposed sections. Review the restraints and bracing.')],
  [/^STAAD reported/i, L('STAAD رفض الموديل. الأخطاء اللي طلعها مكتوبة تحت.', 'STAAD refused the model. Its errors are below.')],
  [/RAFCO-MAP|no joints|without a section|property line|CHECK CODE|PDELTA|not a built-up/i, L('ملف الموديل ناقص أو مش مفهوم. صمّم تاني بـ RAFCO-Frame، ولو اتكررت ابعتها من "ساعدنا نتحسّن".', 'The model file is incomplete or not understood. Design again with RAFCO-Frame; if it happens again, report it with "Help us improve".')],
  [/results text/i, L('ملف نتايج RAFCO-Frame مش بتاع الموديل ده. صمّم وابعت تاني.', 'The RAFCO-Frame results do not belong to this model. Design and send again.')],
  [/HTTP Error|urlopen|timed out/i, L('الاتصال بين المحطة وقاعدة البيانات قطع. ابعت الطلب تاني.', 'The station lost its connection to the database. Send the request again.')]];
const stWhy = t => { const s = String(t || ''), w = ST_WHY.find(([r]) => r.test(s)); return /[\u0600-\u06ff]/.test(s) ? esc(s) : `${esc(w ? w[1] : L('الفحص وقف بخطأ مش متوقع. ابعت تاني، ولو اتكرر ابعته من "ساعدنا نتحسّن".', 'The check stopped with an unexpected error. Send it again; if it happens again, report it with "Help us improve".'))}<details><summary>${L('نص الخطأ', 'Error text')}</summary><div class="ltr">${esc(s)}</div></details>`; };

// files to and from the station live in their own private bucket; the station never reads project-files or Google Drive
const ST_FILES = () => S.sb.storage.from('st-files');
async function stPut(pcode, name, blob) {
  const path = `${safeName(pcode)}/design/in/${crypto.randomUUID()}_${safeName(name)}`, { error } = await ST_FILES().upload(path, blob, { contentType: 'text/plain' });
  if (error) throw new Error(name + ': ' + error.message); return path;
}

// RAFCO-Frame's 3D STAAD models. Its 2D frames, and from 1.0.9 its design.json, have the same kind. The office engine keeps no view or format, so the name decides too
const stModels = j => (j.result?.files || []).filter(x => x.kind === 'staad' && x.view !== '2d' && x.format !== 'json' && !/\.json$|STAAD 2D FRAMES(?!.*STAAD 3D)/i.test(x.name || ''));
// design.json of the one building that is sent. RAFCO-Frame returns a list with one entry for each building, and the station reads one entry
const stDesignJson = (j, f) => { const d = [j.result?.design_json || []].flat(); return d.length === 1 && (!d[0].std_file || d[0].std_file === f.name) ? d[0] : null; };
// RAFCO-Frame on the engineer's own PC (seen with 1.0.9.1) can leave design_json out of its answer and give the same data only as the file "<model> - design.json"
const ST_DESIGN = new Map();
async function stDesign(j, f) {
  const d = stDesignJson(j, f); if (d) return d;
  const key = j.id + '|' + f.name; if (ST_DESIGN.has(key)) return ST_DESIGN.get(key);
  const x = (j.result?.files || []).filter(y => y.name === f.name.replace(/\.std$/i, '') + ' - design.json'); if (x.length !== 1) return null;
  let o; try { o = [JSON.parse(await (x[0].path ? (await getBlob(x[0].path)).blob : await rfBlob(j.id, x[0].name)).text())].flat(); }
  catch (e) { throw new Error(L('ملف حدود الترخيم (design.json) بتاع التصميم ده ما اتقراش، فما اتبعتش حاجة لـ STAAD. جرّب تاني، أو صمّم تاني.', 'The deflection limits file (design.json) of this design could not be read, so nothing was sent to STAAD. Try again, or design again.')); }
  const one = o.length === 1 && Array.isArray(o[0]?.limits) && (!o[0].std_file || o[0].std_file === f.name) ? o[0] : null; ST_DESIGN.set(key, one); return one;
}

// a station that can design (it chooses the sections itself, and checks them in a last run) says so; any station that is on may take the request
// the RAFCO-Frame job that the drawings and RAFCO-Frame's part of the note come from: for a design made by STAAD it is the run on STAAD's final sections, not the one that wrote the model
const stPartsJob = row => (row?.kind === 'design' ? row.rf_applied_job : row?.rf_job) || '';
const stDesigns = st => st?.designs === true, stKindNow = st => (stDesigns(st) ? 'design' : 'check');
async function stSend(ctx, j, kind, parent) {
  const est = ctx.est(), [f, more] = stModels(j); if (!f || more) throw new Error(ST_ONE);
  const design = await stDesign(j, f), st = await stStation(); if (stNeedsRail(design) && !st?.rail) throw new Error(stRailText(st));
  if (kind === 'design') { const bad = syDepthBad(ctx); if (bad) throw new Error(bad); }
  if (!st) throw new Error(L('محطة STAAD لسه ما اتوصلتش، فما اتبعتش حاجة', 'No STAAD station is connected yet, so nothing was sent'));   // the first request a new station takes must be its trial building, not one that was left waiting
  const blob = f.path ? (await getBlob(f.path)).blob : await rfBlob(j.id, f.name);   // no path: the file is still on this PC
  const path = await stPut(ctx.r.pcode, f.name, blob);
  const { error } = await S.sb.from('st_jobs').insert({ model_id: est.id, kind, parent_id: parent || null, rf_job: String(j.id),
    std_path: path, std_name: f.name, sections: j.result?.sections || null, design, options: kind === 'verify' ? { propose: false } : kind === 'design' ? { propose: true, optimise: true, ...syDepthOpt(ctx) } : { ...(ctx._stMore?.options || {}) }, ...(kind === 'design' ? syGeo(ctx) : {}), ...(kind === 'check' && ctx._stMore?.note_round ? { note_round: ctx._stMore.note_round } : {}) });   // _stMore: design_note_round.js
  if (error) throw new Error(/st_jobs_one_live|duplicate/.test(error.message) ? L('فيه طلب شغال للمبنى ده بالفعل', 'This building already has a running request') : error.message);
}

const ST_ONE = L('فحص STAAD بياخد مبنى واحد في كل طلب. اعمل كل مبنى لوحده من "مبنى جديد" فوق.', 'A STAAD check takes one building at a time. Make each building on its own with "New building" above.');
const stPrev = (ctx, j, to) => ({ to, job: j.id, job_fields: { id: j.id, fields: stFields(ctx, j) } });   // the way back if RAFCO-Frame fails
// RAFCO-Frame fills a group that is left out with the one of the interior frame. So every part of every frame goes with the approved ones, as it was designed
function stFull(sections, ap) {
  const all = sections?.frames || {}, frames = {}; let ewc = ap.ewc || String(sections?.ewc || '').toLowerCase();
  for (const [k, gs] of Object.entries(all)) for (const [g, v] of Object.entries(gs || {})) {
    if (!Array.isArray(v?.segs) || !v.segs.length) throw new Error(`${ST_KIND[k] || k} — ${stGrp(g)}: ${L('قطاعه مش راجع مع التصميم، فما اتبعتش حاجة. صمّم تاني.', 'its section did not come back with the design, so nothing was sent. Design again.')}`);
    (frames[k] ||= {})[g] = ap.frames[k]?.[g] || { splices: [...(v.splices || [])], segs: v.segs.map(s => [...s]) };
  }
  return { frames, ewc };
}
/** the parts that RAFCO-Frame says it changed by itself (result.changes): plates wider or thicker for a connection (from 1.0.11.19), splits and depths that suit the plates (from 1.0.11.20). STAAD then checks that model */
const ST_OWN = ['flange_replacement', 'plate_rules'];
const stListed = j => new Set((Array.isArray(j.result?.changes) ? j.result.changes : []).filter(c => ST_OWN.includes(c?.type) && c.frame && c.group).map(c => `${c.frame}|${c.group}`));
/** the parts that RAFCO-Frame did not keep as they were sent, and did not say so: want = {frames, ewc} */
function stDiffer(want, j) {
  const got = j.result?.sections || {}, own = stListed(j), bad = [], near = (a, b, d) => Math.abs(Number(a) - Number(b)) < d;
  for (const [k, gs] of Object.entries(want.frames)) for (const [g, v] of Object.entries(gs)) { const s = got.frames?.[k]?.[g]?.segs;
    if (Array.isArray(s) && s.length && own.has(`${k}|${g}`)) continue;
    if (!Array.isArray(s) || s.length !== v.segs.length || v.segs.some((x, i) => x.some((q, n) => !near(q, s[i]?.[n], n < 2 ? 0.02 : 0.21)))) bad.push(`${ST_KIND[k] || k} — ${stGrp(g)}`); }
  if (want.ewc && String(got.ewc || '').toLowerCase() !== want.ewc) bad.push(ST_KIND.ewc);
  return bad;
}
/** the parts that RAFCO-Frame did not keep as approved; before the final check */
function stNotKept(row, j) {
  let want; try { const ap = stApply(row.sections, row.result?.proposals || [], row.accepted || []); if (ap.errors.length) return [ap.errors[0]]; want = stFull(row.sections, ap); } catch (e) { return [e.message]; }
  return stDiffer(want, j);
}
// approved sections → a new RAFCO-Frame job that checks them with its connections, base plates, weights and drawings
async function stToFrame(root, ctx, j, row) {
  const ap = stApply(j.result?.sections, row.result?.proposals || [], row.accepted || []); if (ap.errors.length) throw new Error(ap.errors[0]);
  if (!row.editor) throw new Error(L('محطة STAAD لسه ما جهزتش القطاعات المعتمدة', 'The STAAD station has not prepared the approved sections yet'));
  if (stKey(row.editor.frames || {}) + (row.editor.ewc || '') !== stKey(ap.frames) + (ap.ewc || '')) throw new Error(L('القطاعات اللي جهزتها محطة STAAD مختلفة عن اللي هنا، فما اتبعتش حاجة', 'The sections prepared by the STAAD station differ from the ones here, so nothing was sent'));
  const full = stFull(j.result?.sections, ap), off = String(j.id).match(/^off:(\d+)$/); let opt = {};
  if (off) { const { data } = await S.sb.from('rf_jobs').select('options').eq('id', Number(off[1])).maybeSingle(); opt = data?.options || {}; }
  else opt = { ...rfExtraOpt($('#rf-form', root)), drawings: true, calcnote: true };
  const shape = soShape(root, ctx);                                      // as it is when it is sent, not when the engine has answered
  const res = await rfPost('/jobs', { fields: stFields(ctx, j), options: { ...opt, staad: true, staad_code: '2016', ...(rfHas('1.0.9') ? { folder: 'design' } : {}), editor: { mode: 'check', frames: full.frames, ...(full.ewc ? { ewc: full.ewc } : {}), ...dqHold(root, j), source: 'STAAD job ' + row.id } } });
  const { error } = await S.sb.rpc('st_applied', { p_job: row.id, p_rf_job: String(res.id) }); if (error) throw error;
  const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), job: res.id, st_prev: stPrev(ctx, j, res.id), st_shape: { job: res.id, shape }, at: new Date().toISOString() } }; if (cur.status !== 'approved') ctx.markDirty();
  rfPoll(root, ctx, res.id);
}

// the state of a RAFCO-Frame job; "gone" when no engine knows it any more
async function stFrameState(id) { try { return (await rfGet('/jobs/' + id)).status || 'gone'; } catch (e) { return 'gone'; } }
// RAFCO-Frame failed on the approved sections: go back to the design they were approved on, so they can be sent again
async function stBack(ctx) {
  const cur = ctx.est(), R = cur.inputs?._rframe, b = R?.st_prev; if (!b || !ctx.ed || String(b.to) !== String(R.job)) return false;
  if ((await stFrameState(R.job)) !== 'error') return false;
  const { st_prev: _b, ...rest } = R; cur.inputs = { ...cur.inputs, _rframe: { ...rest, job: b.job, job_fields: b.job_fields } }; ctx.markDirty(); return true;
}
{ const base = rfPoll; rfPoll = async function (root, ctx, id) {
    await base(root, ctx, id); if (!ctx.design || !document.body.contains(root) || !(await stBack(ctx))) return;
    const why = $('#rf-run', root).innerHTML, j = await rfGet('/jobs/' + ctx.est().inputs._rframe.job).catch(() => null); if (j?.status === 'done') { rfResult(root, ctx, j); $('#rf-run', root).innerHTML = why; }
  }; }

// the members over the limit: from result.over (STAAD tool after 0.3.1), or else from the station's result.json
const ST_OVER = new Map();
async function stOverList(row) {
  if (ST_OVER.has(row.id)) return ST_OVER.get(row.id);
  const n = row.result?.summary?.over_limit, o = row.result?.over;
  if (Array.isArray(o) && o.length === n && o.every(m => m && m.member != null && isFinite(m.ratio))) return [...o].sort((a, b) => b.ratio - a.ratio);
  if (!row.files?.['result.json']) throw new Error(L('المحطة ما رفعتش الملف', 'The station did not upload') + ' result.json');
  const { data, error } = await ST_FILES().download(row.files['result.json']); if (error) throw error;
  const R = JSON.parse(await data.text()), lim = Number(R.options?.limit ?? 0.999), list = (R.members || []).filter(m => Number(m.ratio) > lim).sort((a, b) => b.ratio - a.ratio);
  if (list.length !== n) throw new Error(L('ملف النتيجة مختلف عن النتيجة المسجلة', 'The result file differs from the recorded result'));
  ST_OVER.set(row.id, list); return list;
}
async function stShowOver(box, row) {
  const el = $('#st-over', box); if (!el) return;
  try { const a = await stOverList(row); if (!el.isConnected) return;
    el.innerHTML = `<details ${(row.result.proposals || []).length ? '' : 'open'}><summary>${L('الأعضاء فوق الحد', 'Members over the limit')} (${a.length})</summary><div class="tbl-wrap" style="max-height:320px"><table class="erows"><thead><tr><th>${L('العضو', 'Member')}</th><th>GL</th><th>${L('مكانه', 'Where')}</th><th>${L('من–إلى', 'From–to')} (m)</th><th>${L('النسبة', 'Ratio')}</th><th>${L('البند', 'Clause')}</th><th>${L('الحالة', 'Combination')}</th></tr></thead><tbody>
      ${a.map(m => `<tr><td class="ltr">${esc(m.member)}</td><td class="ltr">${esc(m.gl ?? '')}</td><td>${esc(stGrp(m.group))}<br><span class="muted">${esc(ST_KIND[m.kind] || m.kind || '')}</span></td><td class="ltr">${esc(m.x0 ?? '')}–${esc(m.x1 ?? '')}</td><td class="ltr"><b>${esc(Number(m.ratio).toFixed(3))}</b></td><td class="ltr">${esc(m.clause || '')}</td><td class="ltr">${esc(m.combo || '')}</td></tr>`).join('')}</tbody></table></div></details>`;
  } catch (e) { if (el.isConnected) el.innerHTML = `<div class="msg err">${L('قايمة الأعضاء ما اتفتحتش', 'The list of members could not be opened')}: ${esc(e.message || e)}</div>`; }
}
// station 0.5.0: the struts that pass on something not confirmed, and what that is. The rows are only in result.json, not in the recorded result
const ST_LOOSE = new Map();
async function stShowLoose(box, row) {
  const el = $('#st-loose', box); if (!el) return;
  try {
    if (!ST_LOOSE.has(row.id)) { if (!row.files?.['result.json']) throw new Error(L('المحطة ما رفعتش الملف', 'The station did not upload') + ' result.json');
      const { data, error } = await ST_FILES().download(row.files['result.json']); if (error) throw error; ST_LOOSE.set(row.id, (JSON.parse(await data.text()).bracing || []).filter(b => b.type === 'strut' && b.unconfirmed?.length)); }
    const a = ST_LOOSE.get(row.id), of = k => a.filter(b => b.unconfirmed.includes(k)), nums = l => `<span class="ltr">${l.map(b => esc(b.member)).join(', ')}</span>`, by = new Map(), other = a.filter(b => b.unconfirmed.some(k => !['support', 'section', 'bending'].includes(k))); if (!el.isConnected) return;
    for (const b of of('support')) by.set(b.length_used, [...(by.get(b.length_used) || []), b]);
    el.innerHTML = `<ul>${[...by].map(([len, l]) => `<li>${L('ناجحة بس لو متثبتة كل', 'Pass only if held every')} <span class="ltr">${esc(len)} m</span>${L('، ومش مكتوب إيه اللي مثبّتها. الأعضاء', ', and what holds them is not given. Members')}: ${nums(l)}</li>`).join('')}${of('section').length ? `<li>${L('المحطة ما قدرتش تتأكد من القطاع: اسمه مش مكتوب، أو ما بتعرفش تفحصه (زي الـ Z الدبل)، فتحملها عندها ممكن يكون أعلى من الحقيقي. راجع نسبة RAFCO-Frame. الأعضاء', 'The station could not confirm the section: its name is not given, or the station cannot check it (such as a double Z), so its capacity there may be higher than the real one. See RAFCO-Frame’s ratio. Members')}: ${nums(of('section'))}</li>` : ''}${of('bending').length ? `<li>${L('عليها حمل رياح بيعمل انحناء، وSTAAD فحص القوة المحورية بس. الأعضاء', 'They also bend under wind load, and STAAD checked the axial force only. Members')}: ${nums(of('bending'))}</li>` : ''}${other.length ? `<li>${L('سبب تاني، مكتوب في ملاحظات المراجعة. الأعضاء', 'Another reason, given in the review notes. Members')}: ${nums(other)}</li>` : ''}</ul>`;
  } catch (e) { if (el.isConnected) el.innerHTML = `<div class="muted">${L('قايمة الشكالات ما اتفتحتش، والسبب في ملاحظات المراجعة', 'The list of struts could not be opened; the reason is in the review notes')}: ${esc(e.message || e)}</div>`; }
}
// From RAFCO-Frame 1.0.9 a limit comes with a key in place of a name, and the station names no frame for it
// frame kinds of this design that came without a rafter or a sway limit. A limit with no frame name covers every frame (RAFCO-Frame 1.0.9). Only a warning: it never holds the request
const stLimitGaps = d => {
  const L0 = Array.isArray(d?.limits) ? d.limits : []; if (!L0.length) return [];
  const kinds = part => [...new Set((Array.isArray(d.groups) ? d.groups : []).filter(g => g?.part === part).map(g => String(g.id ?? '').split('-').filter(x => !/^(\d+|raf|col[HL]?|[rc]\d+)$/i.test(x)).join('-')).filter(Boolean))];
  const gap = (part, items, name) => { const has = L0.filter(l => items.includes(l?.item)); if (has.some(l => !l.frame)) return null; const all = kinds(part), miss = all.filter(k => !has.some(l => l.frame === k)); return miss.length ? { name, frames: miss.length === all.length ? [] : miss } : has.length || all.length ? null : { name, frames: [] }; };
  return [gap('rafter', ['rafter_deflection', 'rafter_deflection_live', 'rafter_deflection_wind'], L('ترخيم الرافتر', 'rafter deflection')), gap('column', ['eave_drift', 'crane_sway'], L('الحركة الجانبية', 'side sway'))].filter(Boolean);
};
const stGapHtml = (d, st) => { const code = stVer061(st?.version), all = stLimitGaps(d), rafter = L('ترخيم الرافتر', 'rafter deflection'), def = code ? all.filter(x => x.name === rafter) : [], g = all.filter(x => !def.includes(x)), list = a => a.map(x => `• ${esc(x.name)}: ${esc(x.frames.length ? x.frames.map(k => syKind(k) || k).join(L('، ', ', ')) : L('كل الفريمات', 'all frames'))}`).join('<br>');
  return all.length ? `<div class="msg wait" id="st-lim">${L('RAFCO-Frame ما بعتش كل الحدود مع التصميم ده.', 'RAFCO-Frame did not give every limit with this design.')}${def.length ? `<br>${L('STAAD هيفحص بالحد الافتراضي من الكود', 'STAAD will use the code default')} (<bdi dir="ltr">${ST_CODE_LIM}</bdi>):<br>${list(def)}` : ''}${g.length ? `<br>${L('STAAD مش هيفحص:', 'STAAD will not check:')}<br>${list(g)}` : ''}<br>${L('ده تنبيه بس، والطلب بيتبعت عادي.', 'This is only a warning; the request can still be sent.')}</div>` : ''; };
const ST_ITEM = { eave_drift: L('حركة جانبية عند الـ eave', 'Eave side sway'), crane_sway: L('حركة جانبية عند قضيب الونش', 'Side sway at the crane rail'), rafter_deflection: L('ترخيم الرافتر الرأسي', 'Rafter vertical deflection'), rafter_deflection_live: L('ترخيم الرافتر، حمل حي', 'Rafter deflection, live load'), rafter_deflection_wind: L('ترخيم الرافتر، رياح', 'Rafter deflection, wind') };
// a building with a jack beam, checked by station 0.6.1 or older: the code default takes the span between the columns, not the shorter bay up to the jack, so such a row proves nothing. RAFCO-Frame's own limits are right
const stVer062 = v => { const m = String(v ?? '').match(/^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/), n = m && m.slice(1).map(Number); return !!n && (n[0] > 0 || n[1] > 6 || (n[1] === 6 && n[2] >= 2)); };
const stJackOld = (r, f, design) => !stVer062(r?.station_version) && ((!!stVal(f?.jack_cols) && !!stVal(f?.int_cols)) || (Array.isArray(design?.groups) ? design.groups : []).some(g => /^jack(sup|\d)/.test(g?.id)));
const stLoose = (x, jack) => jack && /^rafter_deflection/.test(x?.item) && /^code default/i.test(String(x?.limit_source ?? ''));
const stJackHtml = L('المبنى فيه جاك، وترخيم الرافتر تحت الحمل الحي ما اتفحصش: محطة STAAD دي بتاخد البحر من العمود للعمود مش لحد الجاك. محتاجة نسخة 0.6.2 أو أحدث.', 'This building has a jack beam, and the rafter deflection under live load was not checked: this STAAD station takes the span from column to column, not up to the jack. It needs version 0.6.2 or later.');
const ST_CODE_LIM = 'live L/180 · wind L/180 · dead + live L/120';
const stNotIn = r => { const a = Array.isArray(r?.not_included) ? r.not_included.filter(x => x && typeof x === 'object') : []; return a.length ? `<div class="msg wait" id="st-notin"><b>${L('مش داخل في الفحص ده', 'Not included in this check')}:</b> ${a.map(x => `${esc(x.id === 'seismic' ? L('الزلازل', 'seismic') : x.id || x.text || '')}${x.decided_by ? ` <span class="muted">${L('القرار من', 'decided by')} ${esc(x.decided_by)}${x.decided_on ? `، <span class="ltr">${esc(x.decided_on)}</span>` : ''}</span>` : ''}`).join(L('، ', ', '))}</div>` : ''; };
const stCodeLim = (r, jack) => { const a = (Array.isArray(r?.service) ? r.service : []).filter(x => !stLoose(x, jack) && /^code default/i.test(String(x?.limit_source ?? ''))), one = [...new Set(a.map(x => `${esc(stItem(x))} <b class="ltr">${esc(String(x.limit_source).match(/L\/\d+/)?.[0] || '')}</b>`))]; return one.length ? `<div class="msg wait" id="st-codelim">${L('RAFCO-Frame ما بعتش حدود للبنود دي، فـ STAAD فحصها بالحد الافتراضي من الكود', 'RAFCO-Frame gave no limit for these, so STAAD checked them against the code default')}: ${one.join(L('، ', ', '))}</div>` : ''; };
const stItem = x => ST_ITEM[x.item] || String(x.item ?? '—').replace(/_/g, ' '), stFrame = x => [ST_KIND[x.frame] || syKind(x.frame) || x.frame, x.span ? `${L('بحر', 'bay')} ${x.span}` : ''].filter(Boolean).join(' · ');
const stSvc = (a, t) => (a.length ? `<div class="msg err"><b>${t}</b><ul style="margin:4px 0 0">${a.map(x => `<li>${esc([stFrame(x), stItem(x)].filter(Boolean).join(' · '))} · <span class="ltr">GL ${esc(x.gl)}: <b>${esc(x.staad)} mm</b> > ${esc(x.limit)} mm</span></li>`).join('')}</ul></div>` : '');

// station 0.9.4: a finished result that had not arrived comes back for the same request without a new run
const stSentAgain = r => { const n = String(r?.sent_again_from ?? '').match(/\d+/)?.[0]; return n ? `<div class="msg in" id="st-sent">${L(`النتيجة دي كانت خلصت قبل كده في طلب ${n} وما وصلتش، فاتبعتت تاني من غير تشغيل جديد.`, `This result was finished earlier, in request ${n}, and did not arrive. It was sent again without a new run.`)}</div>` : ''; };
/** why the search for lighter sections ended, for a result that is there. A reason that nobody knows here is shown as it came */
function stStopped(why, error) {
  const s = String(why ?? ''); if (!s || ['converged', 'finished', 'no_solution', 'asked'].includes(s)) return '';
  if (s === 'error') return `${L('البحث وقف بسبب خطأ في المحطة. دي أفضل قطاعات STAAD قبلها قبل الخطأ، واتعمل لها الفحص الكامل. ممكن يكون فيه وزن أقل لو اتبعت تاني.', 'The search stopped because of an error in the station. These are the best sections STAAD had accepted before it, and they got the complete check. Sending it again may give a lower weight.')}${error ? ` ${L('سبب الوقوف', 'Reason')}: ${error}` : ''}`;
  if (['rounds', 'time'].includes(s)) return L('البحث وقف قبل ما يخلص، فممكن يكون فيه قطاعات أخف.', 'The search stopped before it was finished, so there may be lighter sections.');
  return `${L('البحث وقف، والسبب زي ما بعتته المحطة', 'The search stopped; the reason as the station gave it')}: ${s}`;
}

function stResultHtml(row, can) {
  const r = row.result || {}, s = r.summary || {}, ps = r.proposals || [], acc = new Set(row.accepted || []), n3 = v => (v == null ? '—' : Number(v).toFixed(3)), ok = r.status === 'ok', verdict = !stAgain(row) && stBendOpen(row).length ? 'failed' : stVerdict(r), pass = verdict === 'passed', points = stOpen(r), over = Number(s.over_limit), bad = stOver(r.service), must = stMust(r), svc = (r.service || []).length > 0, left = r.proposal_check?.over_limit || [], notes = (r.notes || []).filter(x => x.id !== 'DEMO');
  const files = Object.keys(row.files || {});
  return `${r.demo ? `<div class="msg wait">${L('بيانات تجريبية: القطاعات المقترحة تقديرية وSTAAD ما فحصهاش. مش لتصميم حقيقي.', 'Sample data: the proposed sections are estimates that STAAD did not check. Not for a real design.')}</div>` : ''}${stSentAgain(r)}
    <div class="msg ${verdict === 'failed' ? 'err' : !pass || must.length || !svc ? 'wait' : 'ok'}">${!ok ? `<b>${L('التحليل ما استقرش، والنتيجة مش صالحة للاعتماد', 'The analysis did not converge, so the result cannot be approved')}</b>`
      : `<b>${pass ? L('المبنى ناجح في فحص STAAD', 'The building passes the STAAD check') : verdict === 'open' || !stTold(r) ? L('مش مؤكد إن المبنى ناجح', 'It is not proven that the building passes') : L('المبنى لسه مش ناجح في فحص STAAD', 'The building does not pass the STAAD check yet')}</b><br>${over === 0 ? L('نسب الأعضاء كلها في الحدود', 'All member ratios are within the limit') : `${esc(s.over_limit)} ${L('عضو فوق الحد من', 'members over the limit, of')} ${esc(s.checked)}`} · ${L('أعلى نسبة', 'highest ratio')} <b class="ltr">${n3(s.max_ratio)}</b>
      ${!stTold(r) && !r.demo ? `<br>${L('محطة STAAD دي نسخة قديمة وما بتقولش إذا كان المبنى ناجح. حدّثها وافحص تاني.', 'This STAAD station is an old version that does not say if the building passes. Update it and check again.')}` : ''}
      ${verdict === 'failed' && stTold(r) && over === 0 && !bad.length && !points.length ? `<br>${L('السبب مكتوب في ملف notes.md تحت.', 'The reason is in the file notes.md below.')}` : ''}`}</div>
    ${stSvc(bad, L('الترخيم أو الحركة الجانبية فوق الحد', 'Deflection or side sway over the limit'))}${stSvc(stOver(r.proposal_check?.service), L('حتى بعد القطاعات المقترحة، الترخيم أو الحركة الجانبية فوق الحد', 'Even with the proposed sections, deflection or side sway is over the limit'))}
    ${ok && over > 0 ? `<div id="st-over" style="margin-top:8px"></div>` : ''}
    ${ok ? stNotIn(r) + stCodeLim(r, stJackOld(r, null, row.design)) + (stJackOld(r, null, row.design) ? `<div class="msg err" id="st-jack">${stJackHtml}</div>` : '') : ''}
    ${svc || !ok ? '' : `<div class="msg wait">${L('الترخيم والحركة الجانبية ما اتراجعوش في الفحص ده، ولا اتقارنت النتيجة بـ RAFCO-Frame.', 'This check did not cover deflection and side sway, and was not compared with RAFCO-Frame.')}</div>`}
    ${ok && points.length ? `<div class="msg ${verdict === 'failed' ? 'err' : 'wait'}"><b>${L('نقط مفتوحة', 'Open points')} (${points.length})</b><ul style="margin:4px 0 0">${points.map(c => `<li>${esc(ST_CODE[c] || String(c))}${ST_CLOSABLE.includes(c) && !(r.failed_by || []).includes(c) ? ` <span class="muted">${c === 'proposals_open' ? '' : L('(ما اتثبتش)', '(not shown)')}</span>` : ` <b>${L('(فشل، لازم يتصلح)', '(failure, must be fixed)')}</b>`}${c === 'missing_cases' && Array.isArray(r.missing_cases) ? `<ul>${r.missing_cases.map(m => `<li>${esc(m?.title || m?.id || '')}${m?.text ? ` <span class="muted">${esc(m.text)}</span>` : ''}</li>`).join('')}</ul>` : ''}${c === 'bracing_unconfirmed' ? `<ul>${stBendHtml(row)}</ul><div id="st-loose"></div>` : ''}</li>`).join('')}</ul>${verdict === 'open' && !ps.length && !stAgain(row) ? `<div style="margin-top:4px">${L('المعتمد يقدر يقفل المبنى بسبب مكتوب لكل نقطة.', 'An approver may close the building with a written reason for each point.')}</div>` : ''}</div>` : ''}
    ${must.length ? `<div class="msg wait" id="st-must"><b>${L('نقط لازم تتحل', 'Points that must be handled')} (${must.length})</b><ul style="margin:4px 0 0">${must.map(x => `<li>${esc(x.title)}</li>`).join('')}</ul></div>` : ''}
    ${notes.length ? `<details id="st-notes" style="margin-top:8px" ${must.length ? 'open' : ''}><summary>${L('ملاحظات المراجعة', 'Review notes')} (${notes.length})</summary>${[...must, ...notes.filter(x => x.level !== 'must')].map(x => `<div style="margin-top:8px"><b>${esc(x.title)}</b>${x.level === 'must' ? ` <span class="pill out">${L('لازم', 'Must')}</span>` : ''}<div class="muted">${esc(x.evidence || '')}</div><div>${esc(x.action || '')}</div></div>`).join('')}</details>` : ''}
    ${ps.length ? `<h4 style="margin-top:12px">${L('القطاعات المقترحة', 'Proposed sections')} <span class="muted" style="font-weight:400">${L('فلانشة خارجية / ويب / فلانشة داخلية، مم', 'outer flange / web / inner flange, mm')}</span></h4><div class="tbl-wrap"><table class="erows"><thead><tr><th></th><th>${L('هيتغير فين', 'Applies to')}</th><th>${L('من–إلى', 'From–to')} (m)</th><th>${L('دلوقتي', 'Now')}</th><th>${L('المقترح', 'Proposed')}</th><th>${L('النسبة', 'Ratio')}</th><th>${L('فرق الوزن', 'Weight change')} (kg)</th></tr></thead><tbody>
      ${ps.map(p => `<tr><td><input type="checkbox" data-stp="${esc(p.id)}" aria-label="${esc(stPiece(p))}" ${row.decision === 'pending' ? 'checked' : acc.has(p.id) ? 'checked' : ''} ${can ? '' : 'disabled'}></td><td><b>${esc(stGrp(p.group))}</b><br><span class="muted">${esc(ST_KIND[p.frame_kind] || p.frame_kind)}</span></td><td class="ltr">${esc(p.x0)}–${esc(p.x1)}</td>
        <td>${stRow(p.old)}</td><td><b>${stRow(p.new)}</b>${p.verified || r.demo ? '' : `<br><span class="pill ret">${L('STAAD ما أكدهاش', 'Not confirmed by STAAD')}</span>`}</td><td class="ltr">${n3(p.ratio_before)} → <b>${n3(p.ratio_after)}</b></td><td class="num ltr">${nz(p.delta_kg) > 0 ? '+' : ''}${fmt(p.delta_kg)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${ps.length && r.editor_problem ? `<div class="msg err"><b>${L('المقترحات دي كلها مع بعض مش هينفع ترجع لـ RAFCO-Frame', 'These proposals, all together, cannot go back to RAFCO-Frame')}</b><br><span class="ltr">${esc(r.editor_problem)}</span></div>` : ''}
    ${left.length ? `<div class="msg err">${L('أعضاء لسه من غير حل', 'Members still without a solution')}: <span class="ltr">${left.slice(0, 30).map(esc).join(', ')}</span></div>` : ''}
    ${files.length ? `<h4 style="margin-top:12px">${L('ملفات STAAD', 'STAAD files')}</h4><ul>${files.map((f, i) => f === 'reactions.csv' && !stRailVer(r.station_version) ? '' : `<li><a class="link ltr" data-stf="${i}">⬇ ${esc(f)}</a></li>`).join('')}</ul>` : ''}`;
}

async function stPanel(box, root, ctx, j) {
  const models = stModels(j), std = models.length === 1 ? models[0] : null, est = ctx.est(), can = !!ctx.ed;
  let row, st, ap, notes; try { [row, st, ap, notes] = await Promise.all([stLast(ctx), stStation(), stApproval(), st3Notes(est.id)]); } catch (e) { if (stNet(e)) throw e; box.innerHTML = `<div class="panel wide"><h4>${L('فحص STAAD', 'STAAD check')}</h4><div class="msg err">${esc(e.message)}</div></div>`; return; }   // no connection: design_connection.js keeps the card and tries again
  let design = null, unread = ''; if (std && can) try { design = await stDesign(j, std); } catch (e) { unread = e.message; }
  if (!document.body.contains(box)) return;
  if (row?.status === 'running' && Date.now() - new Date(row.updated_at).getTime() > 10 * 60000) { const { data: n } = await S.sb.rpc('st_release_stuck'); if (n) return stPanel(box, root, ctx, j); }
  const sent = row?.rf_applied_job && String(row.rf_job) === String(j.id) ? await stFrameState(row.rf_applied_job) : ''; if (!document.body.contains(box)) return;
  const live = row && ['queued', 'running'].includes(row.status), byStaad = row?.kind === 'design', applied = row && !byStaad && String(row.rf_applied_job) === String(j.id), mine = row && (String(row.rf_job) === String(j.id) || (byStaad && String(row.rf_applied_job) === String(j.id)));
  const moved = () => { const form = $('#rf-form', root); return can && !!form && !!$('[data-rf]', form) && (stChanged(rfFields(form), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j)); }, changed = moved(), old = row && !live && (!mine || changed);
  const r = row?.result, clean = stClean(r) && !stBendOpen(row).length, closed = mine && row.status === 'done' && clean && row.decision === 'approved' && !(row.accepted || []).length;
  const waits = mine && !changed && !r?.demo && row.status === 'done' && row.decision === 'pending' && r?.status === 'ok' && ((r.proposals || []).length > 0 || clean), decide = waits && ap.me;
  const redo = mine && row.kind === 'verify' && ['error', 'cancelled'].includes(row.status);   // the final check did not run: send it again as a final check
  const station = !st ? L('محطة STAAD لسه ما اتوصلتش', 'No STAAD station is connected yet') : st.on ? `${L('محطة STAAD شغالة', 'STAAD station is running')} (${esc(st.name)})` : `${L('محطة STAAD مقفولة، آخر ظهور', 'STAAD station is off, last seen')} ${esc(new Date(st.last_seen).toLocaleString())}`;
  const ready = can && mine && !changed && ['approved', 'partial'].includes(row.decision) && (row.accepted || []).length && (!row.rf_applied_job || sent === 'error' || sent === 'gone');   // approved, and not sent back yet or RAFCO-Frame failed on it
  const late = ready && !row.editor && !row.editor_problem && Date.now() - new Date(row.decided_at).getTime() > 10 * 60000;
  const noRail = !!std && !live && !st?.rail && stNeedsRail(design);   // the station would check the crane on the unsafe side
  let h = '';
  if (noRail) h += `<div class="msg err" id="st-rail">${esc(stRailText(st))}</div>`;
  if (!std) h += `<div class="msg wait">${models.length > 1 ? ST_ONE : ctx.est().inputs?._rframe?.mode === 'free' ? L('الموديل الحر (DXF) لسه مالوش ملف STAAD من RAFCO-Frame. التصميم شغال، وفحص STAAD هييجي بعد نسخة 1.0.9.', 'RAFCO-Frame makes no STAAD file for a free model (DXF) yet. Design works; the STAAD check comes after version 1.0.9.') : L('التصميم ده اتعمل من غير موديل STAAD. علّم على "اطلع موديل STAAD Pro" وصمّم تاني.', 'This design has no STAAD model. Tick "Make the STAAD.Pro model" and design again.')}</div>`;
  if (live) h += `<div class="msg in"><b>${row.status === 'queued' ? L('في الطابور', 'Waiting in the queue') : row.kind === 'design' ? L('STAAD بيصمّم المبنى ويختار القطاعات', 'STAAD is designing the building and choosing the sections') : L('STAAD بيفحص الموديل', 'STAAD is checking the model')}</b>${(row.log || []).length ? `<pre class="ltr" style="max-height:120px;overflow:auto;font-size:11px;margin:6px 0 0">${esc(row.log.slice(-8).join('\n'))}</pre>` : ''}</div>`;
  if (row?.status === 'queued' && st?.on && st.info?.waiting === 'memory') h += `<div class="msg wait">${L('جهاز المحطة الميموري الفاضية فيه مش مكفية، فالطلب مستني. اقفل البرامج التقيلة على الجهاز، والفحص هيبدأ لوحده.', 'The station PC is short of free memory, so the request is waiting. Close the heavy programs on it, and the check starts by itself.')}</div>`;
  if (old && row.status !== 'cancelled' && !applied) h += `<div class="msg wait">${changed ? L('بيانات المبنى اتغيرت بعد التصميم، فنتيجة STAAD قديمة. صمّم تاني الأول.', 'The building data changed after the design, so the STAAD result is out of date. Design again first.') : L('النتيجة دي لتصميم أقدم. ابعت التصميم الحالي للفحص.', 'This result belongs to an older design. Send the current one to be checked.')}</div>`;
  if (changed && !row && std) h += `<div class="msg wait">${L('بيانات المبنى اتغيرت بعد التصميم. صمّم تاني، وبعدها ابعته لـ STAAD.', 'The building data changed after the design. Design again, then send it to STAAD.')}</div>`;
  const lost = applied ? stNotKept(row, j) : [];
  if (lost.length) h += `<div class="msg err" id="st-lost"><b>${L('RAFCO-Frame ما احتفظش بالقطاعات زي ما اتعمدت، فالفحص النهائي واقف', 'RAFCO-Frame did not keep the sections as approved, so the final check is on hold')}</b><ul style="margin:4px 0 0">${lost.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${L('صمّم المبنى تاني وابعته لـ STAAD من الأول.', 'Design the building again and send it to STAAD from the start.')}</div>`;
  else if (applied) h += `<div class="msg in">${L('RAFCO-Frame طبّق القطاعات المعتمدة. فاضل الفحص النهائي على STAAD.', 'RAFCO-Frame applied the approved sections. The final STAAD check is left.')}</div>`;
  if (row?.status === 'error') h += `<div class="msg err"><b>${L('STAAD ما كملش الفحص', 'STAAD did not finish the check')}</b><br>${stWhy(row.error)}</div>`;
  if (row?.status === 'done' && !applied) h += stResultHtml(row, decide);
  if (row && row.decision !== 'pending' && !applied) h += `<div class="msg ${row.decision === 'rejected' ? 'err' : 'ok'}">${{ approved: L('اتعتمد كله', 'All approved'), partial: L('اتعتمد جزء', 'Partly approved'), rejected: L('رجع للمهندس', 'Sent back') }[row.decision]} — ${esc(row.decided_by_name || '')} · ${esc(row.decided_at ? new Date(row.decided_at).toLocaleString() : '')}${row.decision_note ? `<br>${esc(row.decision_note)}` : ''}</div>`;
  if (ready && row.editor_problem) h += `<div class="msg err"><b>${L('القطاعات المعتمدة مش هينفع ترجع لـ RAFCO-Frame زي ما هي. افحص تاني، واعتمد كل المقترحات أو اختيار تاني.', 'The approved sections cannot go back to RAFCO-Frame as they are. Check again, and approve all the proposals or another selection.')}</b><br><span class="ltr">${esc(row.editor_problem)}</span></div>`;
  else if (ready && !row.editor) h += `<div class="msg wait">${late ? L('محطة STAAD ما جهزتش القطاعات المعتمدة من أكتر من 10 دقايق. اتأكد إنها شغالة، أو افحص تاني.', 'The STAAD station has not prepared the approved sections for more than 10 minutes. Make sure it is running, or check again.') : L('مستنيين محطة STAAD تجهز القطاعات المعتمدة لـ RAFCO-Frame.', 'Waiting for the STAAD station to prepare the approved sections for RAFCO-Frame.')}</div>`;
  if (byStaad) { /* design_by_staad.js says where the run on the final sections is */ }
  else if (sent === 'error') h += `<div class="msg err">${L('RAFCO-Frame ما كملش التصميم بالقطاعات المعتمدة. تقدر تبعتها تاني من غير اعتماد جديد.', 'RAFCO-Frame did not finish the design with the approved sections. You can send them again without a new approval.')}</div>`;
  else if (sent === 'gone') h += `<div class="msg wait">${L('القطاعات المعتمدة اتبعتت قبل كده، بس التصميم ده مش موجود على المحرك اللي هنا. لو مش شغال على جهاز تاني، ابعتها تاني.', 'The approved sections were sent before, but this engine does not have that design. If it is not on another PC, send them again.')}</div>`;
  else if (sent) h += `<div class="msg in">${L('القطاعات المعتمدة اتبعتت لـ RAFCO-Frame.', 'The approved sections were sent to RAFCO-Frame.')}</div>`;
  if (closed) h += `<div class="msg ok"><b>${L('فحص STAAD للمبنى ده خلص واتعتمد.', 'The STAAD check of this building is finished and approved.')}</b></div>`;
  if (waits && !ap.me) h += `<div class="msg wait">${ap.names.length ? `${L('مستني اعتماد', 'Waiting for approval by')}: <b>${ap.names.map(esc).join(L(' أو ', ' or '))}</b>` : L('لسه ما اتحددش مين يعتمد القطاعات', 'No approver has been set yet')}</div>`;
  const open = notes.filter(n => !n.parent_id && n.status === 'open').length;
  if (decide && open) h += `<div class="msg wait">${L('فيه ملاحظات لسه مفتوحة', 'Notes still open')}: ${open}</div>`;
  if (decide) h += `<div id="st-err"></div><div class="ef" style="margin-top:8px"><label for="st-note">${L('ملاحظة الاعتماد، أو سبب الرجوع', 'Approval note, or the reason for sending back')}</label><input id="st-note" maxlength="500"></div>`;
  const b = [];
  if (decide) b.push(`<button class="btn" id="st-ok">${(r.proposals || []).length ? L('اعتمد المختار', 'Approve selected') : L('اعتمد النتيجة', 'Approve the result')}</button><button class="btn ghost" id="st-no">${L('رجّع التصميم بالسبب', 'Send back with the reason')}</button>`);
  if (ready && row.editor) b.push(`<button class="btn" id="st-rf">${sent ? L('ابعت القطاعات تاني لـ RAFCO-Frame', 'Send the sections to RAFCO-Frame again') : L('ابعت القطاعات لـ RAFCO-Frame', 'Send the sections to RAFCO-Frame')}</button>`);
  if (sent && !ready && !byStaad) b.push(`<button class="btn" id="st-op">${L('افتح التصميم بالقطاعات المعتمدة', 'Open the design with the approved sections')}</button>`);
  if (can && std && st && !noRail && !live && !changed && !waits && !closed && !lost.length && !(mine && row.decision === 'pending' && row.status === 'done' && stAgain(row) && stClean(r)) && !b.length) b.push(`<button class="btn" id="st-go">${applied || redo ? L('الفحص النهائي على STAAD', 'Final STAAD check') : stDesigns(st) ? L('صمّم على STAAD', 'Design in STAAD') : mine ? L('افحص تاني على STAAD', 'Check again in STAAD') : L('افحص على STAAD', 'Check in STAAD')}</button>`);
  const see = row?.status === 'done' && row.files?.['corrected.std'] && row.files?.['result.json'], cur3 = std && (!see || !mine);   // 3D review (r43.js)
  if (see) b.push(`<button class="btn ghost" id="st-3d">🧊 ${L('راجع موديل STAAD 3D', 'Review the STAAD model in 3D')}</button>`);
  if (see || std) b.push(`<button class="btn ghost" id="st-nt">💬 ${L('الملاحظات', 'Notes')}${open ? ` (${open})` : ''}</button>`);
  if (cur3) b.push(`<button class="btn ghost" id="st-3c">🧊 ${L('شوف موديل التصميم الحالي 3D', 'See the current design model in 3D')}</button>`);
  if (can && live && row.status === 'queued') b.push(`<button class="btn ghost" id="st-x">${L('إلغاء الطلب', 'Cancel the request')}</button>`);
  if (b.some(x => x.includes('id="st-go"'))) h += unread ? `<div class="msg err" id="st-lim">${esc(unread)}</div>` : design?.limits?.length ? stGapHtml(design, st) : stVer061(st?.version) ? `<div class="msg wait" id="st-lim">${L('RAFCO-Frame ما طلعش حدود الترخيم والحركة مع التصميم ده. STAAD هيفحص ترخيم الرافتر بالحد الافتراضي من الكود', 'RAFCO-Frame gave no deflection and sway limits with this design. STAAD will check the rafter deflection against the code default')} (<bdi dir="ltr">${ST_CODE_LIM}</bdi>)، ${L('ومش هيفحص الحركة الجانبية.', 'and will not check side sway.')}</div>` : `<div class="msg wait" id="st-lim">${L('RAFCO-Frame ما طلعش حدود الترخيم والحركة مع التصميم ده. STAAD هيفحص المقاومة بس، ومش هيفحص الترخيم.', 'RAFCO-Frame gave no deflection and sway limits with this design. STAAD will check strength, but not deflection.')}</div>`;
  else if (live) h += stGapHtml(row.design, st);   // one press sends by itself, so the same warning stays while STAAD works
  box.innerHTML = `<div class="panel wide"><h4>${L('فحص STAAD', 'STAAD check')} <span class="pill ${st?.on ? 'in' : 'gray'}" style="float:inline-end">${station}</span></h4>${h}${b.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">${b.join('')}</div>` : ''}</div>`;

  const again = () => stPanel(box, root, ctx, j), act = (id, fn) => { const x = $(id, box); if (x) x.onclick = async () => { try { await fn(); } catch (e) { fail(e); } }; };
  const rpc = async (n, a) => { const { error } = await S.sb.rpc(n, a); if (error) throw error; };
  const picked = () => $$('[data-stp]', box).filter(c => c.checked).map(c => c.dataset.stp);
  if (decide) {
    const check = () => { const ids = picked(), e = ids.length ? stApply(j.result?.sections, row.result.proposals, ids).errors : [];
      $('#st-err', box).innerHTML = e.length ? `<div class="msg err">${e.slice(0, 6).map(esc).join('<br>')}</div>` : ''; $('#st-ok', box).disabled = (!ids.length && (r.proposals || []).length > 0) || e.length > 0; };
    $$('[data-stp]', box).forEach(c => c.onchange = check); check();
  }
  act('#st-go', async () => { if (moved()) return again(); if (!ctx.r.pcode) throw new Error(L('المشروع ملوش كود لسه', 'The project has no code yet')); await stSend(ctx, j, applied || redo ? 'verify' : stKindNow(st), applied ? row.id : redo ? row.parent_id : null); await again(); });
  const old3 = old || applied ? L('ده موديل آخر فحص، مش التصميم الحالي.', 'This is the model of the last check, not the current design.') : '', view = (last, tab) => (last ? st3Checked(row, est.building, old3, { model: est.id, rf: String(row.rf_job), ap, tab, changed: again, fields: stFields(ctx, j) }) : st3Design(j, est.building, { model: est.id, rf: String(j.id), ap, tab, changed: again, fields: stFields(ctx, j) }));
  act('#st-3d', () => view(true)); act('#st-3c', () => view(false)); act('#st-nt', () => view(!!see && (mine || !std), 'n'));
  act('#st-x', async () => { await rpc('st_cancel', { p_job: row.id }); await again(); });
  act('#st-ok', async () => { if (stOpen(r).includes('changes_over')) throw new Error(L('التعديلات المطلوبة بتخلّي المبنى يعدّي الحد، فمش هينفع تتعمد. اكتب السبب ورجّعها، وبعدها ابعت ملاحظة معدّلة.', 'The requested changes put the building over a limit, so they cannot be approved. Write the reason and send it back, then send a changed note.')); if (!(r.proposals || []).length && (stVerdict(r) === 'open' || stMust(r).length || !(r.service || []).length || stJackOld(r, null, row.design)) && !$('#st-note', box).value.trim()) { $('#st-note', box).focus(); throw new Error(stVerdict(r) === 'open' ? L('فيه نقط مفتوحة. اكتب سبب قفل المبنى بيها.', 'There are open points. Write the reason for closing the building with them.') : stMust(r).length ? L('اكتب النقط اللي لازم تتحل اتعمل فيها إيه', 'Write how the points that must be handled were handled') : L('الترخيم والحركة الجانبية ما اتراجعوش. اكتب سبب الاعتماد.', 'Deflection and side sway were not checked. Write the reason for approving.')); } await rpc('st_decide', { p_job: row.id, p_decision: 'approved', p_accepted: picked(), p_note: $('#st-note', box).value.trim() || null }); if (byStaad) SY_AUTO = row.id; await again(); });
  act('#st-no', async () => { if (!$('#st-note', box).value.trim()) { $('#st-note', box).focus(); throw new Error(L('اكتب سبب الرجوع الأول', 'Write the reason first')); } await rpc('st_decide', { p_job: row.id, p_decision: 'rejected', p_accepted: [], p_note: $('#st-note', box).value.trim() || null }); await again(); });
  act('#st-rf', () => moved() ? again() : stToFrame(root, ctx, j, row));
  act('#st-op', async () => { const cur = ctx.est(), n = await rfGet('/jobs/' + row.rf_applied_job); cur.inputs = { ...cur.inputs, _rframe: { ...cur.inputs?._rframe, job: row.rf_applied_job, st_prev: stPrev(ctx, j, row.rf_applied_job) } }; if (ctx.ed) ctx.markDirty(); if (n.status === 'done') rfResult(root, ctx, n); else await rfPoll(root, ctx, row.rf_applied_job); });
  if (row?.status === 'done' && !applied) { stShowOver(box, row); stShowLoose(box, row); }
  $$('[data-stf]', box).forEach(a => a.onclick = async () => { try { const nm = Object.keys(row.files)[Number(a.dataset.stf)], { data: blob, error } = await ST_FILES().download(row.files[nm]); if (error) throw error; const u = URL.createObjectURL(blob), x = document.createElement('a'); x.href = u; x.download = nm; x.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); } catch (e) { fail(e); } });
  if (live || (ready && !row.editor && !row.editor_problem && !late)) setTimeout(() => { if (document.body.contains(box)) again(); }, ST_POLL);
}

// ---------- the design screen: opened from a design job ----------
const ST_FILE_KIND = 'submission';                                       // the kind the design job already uses, so review shows the files
const stEditable = j => ['in_progress', 'returned'].includes(j.status) && (j.assignee === S.user.id || isHead('design'));   // isHead: admins, the heads of Design and of Estimation
async function stCtx(job, model, onSaved) {
  const { data: rfq } = await S.sb.from('v_rfqs').select('id,project_name,client_name,client_id,location').eq('pcode', job.project_no).limit(1).maybeSingle();
  const cur = { id: model.id, building: model.building, rev: job.rev, status: 'design', inputs: model.inputs || {} };
  let at = model.updated_at, dirty = false, timer = 0, chain = Promise.resolve(true), lost = false;
  const write = async () => {
    if (!dirty || lost) return !lost; dirty = false;
    const { data, error } = await S.sb.from('design_models').update({ inputs: cur.inputs }).eq('id', cur.id).eq('updated_at', at).select('updated_at');
    if (error) { dirty = true; onSaved(L('ما اتحفظش', 'Not saved') + ': ' + error.message, true); return false; }
    if (!data?.length) { lost = true; onSaved(L('حد تاني عدّل المبنى ده. افتحه من جديد قبل ما تكمل.', 'Someone else changed this building. Open it again before you go on.'), true); return false; }
    at = data[0].updated_at; onSaved(L('اتحفظ', 'Saved')); return true;
  };
  const save = () => { clearTimeout(timer); return (chain = chain.then(write, write)); };
  return { design: true, job, r: { id: rfq?.id ?? '', pcode: job.project_no, project_name: rfq?.project_name || pname(job.project_no), client_id: rfq?.client_id, client_name: rfq?.client_name, location: rfq?.location },
    est: () => cur, ed: stEditable(job), blds: [], eng: { get: () => null }, setCell() {}, redraw() {}, save,
    markDirty() { if (!stEditable(job)) return; dirty = true; clearTimeout(timer); timer = setTimeout(save, 800); } };
}

// ---------- Design starts from Estimation ----------
// Only the inputs are copied. The estimation is never written, and a change in Design stays in Design.
const stTake = R => { const { fields, mode, buildings, free, mezz, openings, shared_columns } = R || {}; return JSON.parse(JSON.stringify({ fields, mode, buildings, free, mezz, openings, shared_columns })); };
// Buildings beside each other with their own columns are separate buildings, and STAAD takes one at a time. With shared columns they are one frame and stay together.
// Loads, wind, seismic and limits come from building 1; the RF_BKEYS and the cranes belong to each building.
function stSplit(name, R) {
  const more = R.mode === 'free' || R.shared_columns !== false ? [] : R.buildings || []; if (!more.length) return [{ name, R }];
  const own = k => RF_BKEYS.includes(k) || rfIsCrane(k), common = Object.fromEntries(Object.entries(R.fields).filter(([k]) => !own(k)));
  const doors = i => (R.openings || []).filter(o => Number(String(o.wall ?? '0:').split(':')[0]) === i).map(o => ({ ...o, wall: String(o.wall ?? '0:').replace(/^\d+/, '0') }));
  return [R.fields, ...more].map((f, i) => { const { start, ...rest } = f; return { name: `${name}-${i + 1}`, R: { ...R, fields: i ? { ...common, ...rest } : f, buildings: [], openings: doors(i) } }; });
}
// newest revision first. stErr: the estimation could not be read; bare: buildings that were priced without RAFCO-Frame
async function stEstimation(job) {
  let { data, error } = await S.sb.rpc('st_estimation_models', { p_job: job.id });
  if (error && /PGRST202|42883/.test(error.code || '')) {      // the function is not on this server: read as this account may
    const q = await S.sb.from('rfqs').select('id').eq('pcode', job.project_no); error = q.error; data = [];
    if (q.data?.length) { const e = await S.sb.from('estimations').select('building,rev,status,created_at,updated_at,inputs').in('rfq_id', q.data.map(x => x.id)).order('rev', { ascending: false }).order('id', { ascending: false }).limit(100); error = e.error;
      data = (e.data || []).map(x => ({ building: x.building, rev: x.rev, status: x.status, updated_at: x.updated_at || x.created_at, edited: !!x.inputs?._rframe?.edited, model: x.inputs?._rframe?.fields ? stTake(x.inputs._rframe) : null })); }
  }
  const all = data || [], seen = new Set(), last = all.filter(x => !seen.has(x.building) && seen.add(x.building));   // the last revision of each building
  const open = a => a.filter(x => x.model).flatMap(x => stSplit(x.building, x.model).map(y => ({ ...y, est: { building: x.building, rev: x.rev ?? 0, status: x.status, at: x.updated_at, edited: !!x.edited } })));
  return { error, all: open(all), last: open(last), bare: last.filter(x => !x.model).map(x => x.building) };
}
const stRev = v => 'Rev' + String(v ?? 0).padStart(2, '0');
// "B02 span 1 (grid A-D)" beside a building "B02" is a part of it
const stPartOf = (name, names) => [...names].some(n => name.startsWith(n + ' ') && /span|grid|bay|بحر/i.test(name.slice(n.length)));
const stLive = rows => (rows || []).filter(m => !m.inputs?.removed);
// removes a building from the screen. Refused once STAAD work exists on it.
async function stRemove(job, model, leave) {
  if (!stEditable(job)) return toast(L('للعرض بس', 'View only'), true);
  const { data: jobs, error } = await S.sb.from('st_jobs').select('id').eq('model_id', model.id).limit(1); if (error) return fail(error);
  if (jobs?.length) return toast(L('المبنى ده عليه شغل STAAD، فمش هيتمسح', 'STAAD work exists on this building, so it cannot be removed'), true);
  const m = modal({ title: L('مسح مبنى', 'Remove a building'), body: `<p>${L('تمسح المبنى', 'Remove the building')} <b class="ltr">${esc(model.building)}</b> ${L('من شغلانة التصميم دي؟', 'from this design job?')}</p>`,
    foot: `<button class="btn" id="sd-del-ok">${L('امسح', 'Remove')}</button>` });
  $('#sd-del-ok', m.el).onclick = async e => {
    e.target.disabled = true; await leave();
    const { data: now, error: e1 } = await S.sb.from('design_models').select('inputs').eq('id', model.id).maybeSingle(); if (e1) return fail(e1);
    const { error: e2 } = await S.sb.from('design_models').update({ inputs: { ...(now?.inputs || {}), removed: { at: new Date().toISOString(), by: S.profile?.full_name || '' } } }).eq('id', model.id); if (e2) return fail(e2);
    m.close(); toast(L('المبنى اتمسح', 'The building is removed')); pageStaadDesign(job);
  };
}
const stInputs = (R, est) => ({ _rframe: { ...R, opts: { model3d: true, staad: true } }, ...(est ? { _est: { ...est, copied: new Date().toISOString() } } : {}) });
const stEarlier = async job => ((await S.sb.from('design_models').select('id,job_id,building,inputs').eq('project_no', job.project_no).neq('job_id', job.id).order('id', { ascending: false }).limit(50)).data || []).filter(m => m.inputs?._rframe?.fields && !m.inputs.removed);
// The first time a design job is opened: its buildings come from the last revision of the estimation. Returns what to tell the engineer when nothing came.
async function stFromEstimation(job) {
  if ((await stEarlier(job)).length) return L('المشروع ده ليه تصميم سابق، فما جبناش بيانات الاستيميشن لوحدها. من "مبنى جديد" اختار تبدأ من التصميم السابق أو من الاستيميشن.', 'This project has an earlier design, so nothing was brought from the estimation by itself. Under "New building", start from the earlier design or from the estimation.');
  const { error, last, bare } = await stEstimation(job); if (error) return L('بيانات الاستيميشن ما اتقرتش: ', 'The estimation could not be read: ') + error.message;
  if (!last.length) return bare.length ? L('الاستيميشن بتاع المشروع ده مفيهوش بيانات RAFCO-Frame. ابدأ من "مبنى جديد".', 'The estimation of this project has no RAFCO-Frame data. Start with "New building".')
    : L('ما لقيناش استيميشن للمشروع ده تقدر تشوفه. ابدأ من "مبنى جديد".', 'No estimation that you can see was found for this project. Start with "New building".');
  // two engineers may open the job together: a building that is already there stays as it is
  const { error: e2 } = await S.sb.from('design_models').upsert(last.map(x => ({ job_id: job.id, building: x.name, inputs: stInputs(x.R, x.est) })), { onConflict: 'job_id,building', ignoreDuplicates: true });
  if (e2) return L('بيانات الاستيميشن ما اتحفظتش في الديزاين: ', 'The estimation data could not be saved in Design: ') + e2.message;
  toast(L(`جبنا ${last.length} مبنى من الاستيميشن كبداية للتصميم`, `${last.length} building(s) brought from the estimation as a start`));
  return bare.length ? L('مباني من غير بيانات RAFCO-Frame في الاستيميشن: ', 'Buildings without RAFCO-Frame data in the estimation: ') + bare.join(', ') : '';
}
const stEstNote = m => { const e = m.inputs?._est; if (!e) return ''; const n = m.inputs?._rframe?.buildings?.length || 0;
  return `<div class="msg in" id="sd-est"><b>${L('بداية التصميم من الاستيميشن', 'Started from the estimation')}: <span class="ltr">${esc(e.building)} ${stRev(e.rev)}</span></b>${e.status === 'approved' ? '' : ` · ${L('الاستيميشن ده لسه ما اتعتمدش', 'this estimation is not approved yet')}`}<br>${L('دي بيانات أولية: عدّلها أو سيبها زي ما هي، وبعدين صمّم وابعت لـ STAAD. أي تعديل هنا مش بيغير الاستيميشن.', 'These are starting values: change them or leave them, then design and send to STAAD. Nothing you change here changes the estimation.')}
    ${e.edited ? `<br>${L('قطاعات اتعدلت بإيد في الاستيميشن. التعديل ده ما اتنقلش، وRAFCO-Frame هيختار القطاعات من جديد.', 'Sections were changed by hand in the estimation. That change was not copied, and RAFCO-Frame will choose the sections again.')}` : ''}${n && m.inputs._rframe.mode !== 'free' && m.inputs._rframe.shared_columns !== false ? `<br>${L(`${n + 1} مباني بأعمدة مشتركة، فنزلوا كموديل واحد.`, `${n + 1} buildings with shared columns, so they came as one model.`)}` : ''}</div>`; };

// where a new building can start from: earlier design of the same project, or the RAFCO-Frame data of its estimation
async function stSources(job) {
  const [ms, es] = await Promise.all([stEarlier(job), stEstimation(job)]);
  return [...ms.map(m => ({ name: m.building, label: `${L('تصميم سابق', 'Earlier design')} — ${m.building} (#${m.job_id})`, R: stTake(m.inputs._rframe) })),
    ...es.all.map(x => ({ ...x, label: `${L('الاستيميشن', 'Estimation')} — ${x.name} ${stRev(x.est.rev)}` }))];
}

// Read the model from the client's files (Design). It reuses the readers of r32.js but keeps the result in this building only:
// it never touches rf_ai_models or estimations, which belong to Estimation. The designer checks the values before they go into the form.
async function stFromFiles(ctx, box) {
  const { job } = ctx, files = rfAiFiles(await listFiles(job.project_no));
  if (!files.length) return toast(L('مفيش ملفات عميل في فولدر الطلب', 'No client files in the RFQ folder'), true);
  const rd = aiReading(`${L('RAFCO AI بيقرا المشروع', 'RAFCO AI is reading the project')} ${job.project_no}`), skipped = [];
  let m = null, err = '', fl = null;
  try {
    const items = []; for (const [i, f] of files.entries()) { rd.files(i + 1, files.length); try { items.push(await getBlob(f.path)); } catch (e) { skipped.push(f.name); } }
    if (items.length) await aiPack(items, { onProgress: rd.read });
    if (!items.length) err = L('الملفات ما اتفتحتش', 'The files could not be opened');
    const hint0 = `${job.project_no}\n\n${RF_AI_RULES}`;
    for (let t = 0; t < 2 && !m && items.length; t++) {
      rd.ai(t > 0);
      const j = await aiRead('rf_model', items, t ? `${hint0}\nYour previous answer was rejected: ${err}. Fix it and answer with the full JSON again.` : hint0).catch(e => ({ _e: e.message }));
      if (j?._e) { err = j._e; if (/صلاحية|kind\?/.test(err)) break; continue; }
      fl = j?._files; if (j?.found === false && !j.buildings) { err = String(j.notes || ''); if (err || !fl?.files.length) break; continue; }
      err = rfAiCheck(j); if (!err) m = rfAiTidy(j);
    }
  } finally { rd.done(); }
  if (!m) return modal({ title: L('موديل من ملفات العميل', 'Model from client files'), body: `<div class="msg err">${esc(RF_AI_FAIL)}</div><p><b>${L('السبب', 'Reason')}:</b> <span class="ltr">${esc(err || L('مش معروف', 'unknown'))}</span></p>${aiFilesHtml(fl)}` });
  if (!box.isConnected) return toast(L('اتقفلت شاشة المبنى قبل ما القراية تخلص. افتحه واقرا تاني.', 'The building was closed before the reading ended. Open it and read again.'), true);
  const blds = m.buildings.map((b, i) => rfClean(rfAiStrip(i ? b : { ...(m.fields || {}), ...b }))), lost = new Set(), groups = rfAiGroups(m), found = rfAiFound(m);
  const row = (i, k, v) => { const d = rfDef(k); if (!d && k !== 'building') lost.add(k); return `<tr><td>${i + 1}</td><td>${esc(d ? L(d.ar, d.en) : k)}</td><td class="ltr">${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</td></tr>`; };
  const rows = blds.flatMap((b, i) => Object.entries(b).map(([k, v]) => row(i, k, v))).join(''), list = a => `<ul>${a.map(x => `<li>${esc(typeof x === 'object' ? JSON.stringify(x) : x)}</li>`).join('')}</ul>`;
  const md = modal({ wide: true, title: L('راجع القيم اللي اتقرت من ملفات العميل', 'Check the values read from the client files'), body: `
    ${found ? `<div class="ai-box" style="white-space:pre-wrap"><b>${esc(found)}</b>${groups.length > 1 ? '\n' + L('كل نوع هيتضاف مبنى لوحده في الشغلانة دي.', 'Each type is added as its own building in this job.') : ''}</div>` : ''}
    ${m.uncertain.length ? `<div class="msg wait"><b>${L('قيم مش مؤكدة', 'Uncertain values')}</b>${list(m.uncertain)}</div>` : ''}
    ${lost.size ? `<div class="msg wait">${L('القيم دي مالهاش خانة في الفورم ومش هتتنقل', 'These have no field in the form and will not be carried over')}: <span class="ltr">${esc([...lost].join(', '))}</span></div>` : ''}
    ${skipped.length ? `<div class="msg err">${L('ملفات ما اتفتحتش', 'Files that could not be opened')}: ${esc(skipped.join(', '))}</div>` : ''}${aiFilesHtml(fl)}
    <div class="tbl-wrap"><table class="erows"><thead><tr><th>${L('مبنى', 'Building')}</th><th>${L('القيمة', 'Item')}</th><th>${L('الرقم', 'Value')}</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${m.openings.length ? `<p>${L('الفتحات', 'Openings')}: ${m.openings.length}</p>` : ''}${m.notes.length ? list(m.notes) : ''}
    ${m.sources.length ? `<details><summary>${L('مصادر القيم', 'Where the values came from')}</summary>${list(m.sources.map(x => [x.item, x.value, x.from].filter(Boolean).join(' · ')))}</details>` : ''}
    <p class="muted">${L('القيم دي هتتحط مكان اللي في الفورم، وتقدر تعدلها في RAFCO-Frame قبل التصميم.', 'These replace the values in the form. You can still change them in RAFCO-Frame before the design.')}</p>`,
    foot: `<button class="btn" id="sf-ok">${L('راجعت القيم، حطها في RAFCO-Frame', 'I checked the values, put them in RAFCO-Frame')}</button>` });
  $('#sf-ok', md.el).onclick = async () => {
    const root = box.closest('.rf'), cur = ctx.est(); if (!root?.isConnected) return md.close();
    const { job: _j, summary: _s, at: _a, free: _f, ...R } = cur.inputs?._rframe || {};   // the old result does not belong to the new values
    const { _est: _e, ...I } = cur.inputs || {}; $('#sd-est')?.remove();   // these values no longer come from the estimation
    // one separate building (with its attached spans) per building of the design job
    const part = g => ({ mode: 'frame', fields: blds[g.idx[0]], ...(g.count > 1 ? { count: g.count } : {}), ...(g.idx.length > 1 ? { joined: true } : {}), buildings: g.idx.slice(1).map(i => blds[i]), openings: m.openings.flatMap(x => { const [i, w] = String(x.wall).split(':'), k = g.idx.indexOf(Number(i)); return k < 0 ? [] : [{ ...x, wall: `${k}:${w}`, open: x.type === 'open' ? true : !!x.open }]; }) });
    const first = part(groups[0]);
    cur.inputs = { ...I, _rframe: { ...R, ...first, fields: { ...(R.fields || {}), ...first.fields } } };
    ctx.markDirty(); md.close(); if (!(await ctx.save())) return;
    if (groups.length > 1) {
      const { data: have, error } = await S.sb.from('design_models').select('id,building,inputs').eq('job_id', job.id); if (error) return fail(error);
      const names = new Set(stLive(have).map(x => x.building)), known = [...names, ...groups.map(x => x.name)], add = groups.slice(1).filter(g => !names.has(g.name) && !stPartOf(g.name, known));
      const part2 = groups.slice(1).filter(g => !names.has(g.name) && stPartOf(g.name, known)); if (part2.length) toast(`${L('دي شكلها جزء من مبنى موجود فما اتضافتش', 'These look like part of a building that is there, so they were not added')}: ${part2.map(g => g.name).join('، ')}`, true);
      const gone = g => have.find(x => x.building === g.name), fresh = add.filter(g => !gone(g));   // a removed one of this name takes the new values
      for (const g of add.filter(gone)) { const { error: e3 } = await S.sb.from('design_models').update({ inputs: stInputs(part(g)) }).eq('id', gone(g).id); if (e3) return fail(e3); }
      if (fresh.length) { const { error: e2 } = await S.sb.from('design_models').insert(fresh.map(g => ({ job_id: job.id, building: g.name, inputs: stInputs(part(g)) }))); if (e2) return fail(e2); }
      if (add.length < groups.length - 1) toast(L('فيه مبنى بنفس الاسم موجود من قبل، وسيبته زي ما هو', 'A building with the same name was there already and was kept as it is'));
      return pageStaadDesign(job, cur.id || undefined);
    }
    await rfTab(root.parentElement, ctx);
  };
}

async function pageStaadDesign(job, modelId, start) {
  const read = () => S.sb.from('design_models').select('*').eq('job_id', job.id).order('id'), ed = stEditable(job); let { data: models, error } = await read(), say = ''; if (error) return fail(error);
  if (ed && !models.length) { say = await stFromEstimation(job); ({ data: models, error } = await read()); if (error) return fail(error); }
  const every = models; models = stLive(every);
  const cur = models.find(m => m.id === modelId) || models[0];
  $('#page').innerHTML = `<div class="page-head"><button class="btn ghost" id="sd-back">${L('رجوع للتصميم', 'Back to Design')}</button><h1>${L('التصميم على STAAD', 'STAAD design')} <span class="ltr">${esc(job.project_no)}</span></h1><div class="grow"></div><span class="muted" id="sd-save" role="status"></span></div>
    <div class="muted">${esc(pname(job.project_no))} · <span class="ltr">Phase ${esc(job.phase || 1)} · Rev${esc(String(job.rev ?? 0).padStart(2, '0'))}</span> · ${esc(job.assignee_name || '')}</div>
    ${ed ? '' : `<div class="msg wait">${L('للعرض بس. التعديل للمهندس المستلم الشغلانة وهي شغالة.', 'View only. The assigned engineer can edit while the job is in progress.')}</div>`}
    <div class="chips" style="margin:10px 0">${models.map(m => `<span style="display:inline-flex;align-items:center;gap:2px;margin-inline-end:8px"><button class="chip ${m.id === cur?.id ? 'on' : ''}" data-sdm="${m.id}">${esc(m.building)}</button>${ed ? `<button class="btn ghost sm" data-sdx="${m.id}" title="${L('امسح المبنى', 'Remove the building')}" aria-label="${L('امسح المبنى', 'Remove the building')} ${esc(m.building)}">✕</button>` : ''}</span>`).join('')}${ed ? `<button class="btn ghost sm" id="sd-new">+ ${L('مبنى جديد', 'New building')}</button>` : ''}</div>
    ${say ? `<div class="msg wait" id="sd-say">${esc(say)}</div>` : ''}${cur ? stEstNote(cur) : ''}
    <div id="sd-b">${cur ? '' : `<div class="muted">${L('لسه مفيش مباني في الشغلانة دي.', 'This job has no buildings yet.')}</div>`}</div>`;
  let ctx = null;
  const leave = async fn => { if (ctx && ctx.ed) await ctx.save(); fn(); };
  $('#sd-back').onclick = () => leave(() => go('design_work'));
  $$('[data-sdm]').forEach(b => b.onclick = () => leave(() => pageStaadDesign(job, Number(b.dataset.sdm))));
  if (ed) $('#sd-new').onclick = () => leave(() => stNewBuilding(job, every));
  $$('[data-sdx]').forEach(b => b.onclick = () => stRemove(job, models.find(m => m.id === Number(b.dataset.sdx)), () => leave(() => {})));
  if (!cur) { const { data: r } = await S.sb.from('v_rfqs').select('id,project_name,client_name,client_id').eq('pcode', job.project_no).limit(1).maybeSingle(); if ($('#sd-b')) aiDesignOpen(job, r && { ...r, pcode: job.project_no }); return; }
  ctx = await stCtx(job, cur, (t, bad) => { const x = $('#sd-save'); if (x) { x.textContent = t; x.className = bad ? 'neg' : 'muted'; } });
  if ($('#sd-b')) aiDesignOpen(job, ctx.r);
  const el = $('#sd-b'); if (el) { await stBack(ctx); await rfTab(el, ctx); }
  if (start === 'files') $('#rf-aim', el)?.click();
}

async function stNewBuilding(job, models) {
  const src = await stSources(job);
  const m = modal({ title: L('مبنى جديد', 'New building'), body: `<div class="field"><label for="sd-n">${L('اسم المبنى', 'Building name')}</label><input id="sd-n" maxlength="60" value="${esc('B' + String(stLive(models).length + 1).padStart(2, '0'))}"></div>
    <div class="field"><label for="sd-s">${L('ابدأ من', 'Start from')}</label><select id="sd-s"><optgroup label="${L('موديل جديد', 'New model')}"><option value="draw">${L('ارسم الموديل في RAFCO-Frame', 'Build it in RAFCO-Frame')}</option><option value="dxf">${L('استورد DXF', 'Import a DXF')}</option><option value="files">${L('اقرا الموديل من ملفات العميل', 'Read it from the client files')}</option></optgroup>${src.length ? `<optgroup label="${L('نسخة من موديل موجود', 'Copy of an existing model')}">${src.map((x, i) => `<option value="${i}">${esc(x.label)}</option>`).join('')}</optgroup>` : ''}</select><div class="muted" id="sd-h"></div></div>`,
    foot: `<button class="btn" id="sd-ok">${L('أضف المبنى', 'Add building')}</button>` });
  $('#sd-s', m.el).onchange = e => { const v = e.target.value, x = src[Number(v)]; if (x) $('#sd-n', m.el).value = x.name;
    $('#sd-h', m.el).textContent = v === 'dxf' ? L('RAFCO-Frame بيصمم موديل الـ DXF، بس لسه مش بيطلع له ملف STAAD.', 'RAFCO-Frame designs a DXF model, but does not make its STAAD file yet.') : v === 'files' ? L('بيبعت ملفات الطلب لخدمة ذكاء اصطناعي بره الشركة، وبعدها تراجع القيم.', 'Sends the request files to an AI service outside the company. You then check the values.') : ''; };
  $('#sd-ok', m.el).onclick = async e => { const name = $('#sd-n', m.el).value.trim(), v = $('#sd-s', m.el).value; if (!name) return toast(L('اكتب اسم المبنى', 'Enter the building name'), true);
    if (stLive(models).some(x => x.building === name)) return toast(L('فيه مبنى بنفس الاسم', 'A building has this name already'), true);
    const R = src[Number(v)]?.R || (v === 'dxf' ? { mode: 'free' } : {});
    const old = models.find(x => x.building === name), t = S.sb.from('design_models'), row = { inputs: stInputs(R, src[Number(v)]?.est) };
    const { data, error } = await (old ? t.update(row).eq('id', old.id) : t.insert({ job_id: job.id, building: name, ...row })).select('id').single();
    if (error) return fail(error); m.close(); pageStaadDesign(job, data.id, v); };
}

{ const base = openJob; openJob = async function (j, stage) {
    await base(j, stage); if (stage !== 'design') return;
    const { bg, foot } = lastModal(); if (!foot || $('#oj-st', foot)) return;
    foot.insertAdjacentHTML('afterbegin', `<button class="btn" id="oj-st">${L('التصميم على STAAD', 'STAAD design')}</button>`);
    $('#oj-st', foot).onclick = async () => { const { data, error } = await S.sb.from('eng_jobs').select('*').eq('id', j.id).single(); if (error) return fail(error); bg.remove(); pageStaadDesign(data); };
  }; }

// RAFCO-Frame's own screens were written for Estimation: in Design there is no pricing, and files go to the design job
const stTidy = root => { $$('.rf75-rhost,#rf-apply,#rf75-alt', root).forEach(x => (x.closest('.panel') || x).remove()); $$('.panel h4', root).forEach(h => { if (h.textContent.trim().startsWith('💰')) h.closest('.panel').remove(); }); };
{ const base = rfForm; rfForm = function (box, ctx, R, ro) { base(box, ctx, R, ro); if (ctx.design) { box.closest('.rf')._ctx = ctx; stTidy(box);
  const d3 = $('#rf-3d', box); if (d3) d3._rfai = true;   // r32 would open and save the reading that Estimation keeps for this request
  $('#rf-aim', box)?.remove(); if (ro || !d3) return;
  d3.insertAdjacentHTML('beforebegin', `<button class="btn ghost sm" id="rf-aim">${L('موديل من ملفات العميل', 'Model from client files')}</button>`);
  $('#rf-aim', box).onclick = async e => { const b = e.currentTarget; b.disabled = true; try { await stFromFiles(ctx, box); } catch (x) { fail(x); } finally { b.disabled = false; } }; } }; }
{ const base = rfShowSaved; rfShowSaved = function (root, ctx, R) { base(root, ctx, R); if (!ctx.design) return; const h = $('#rf-out > h4', root); if (h) h.textContent = L('آخر تصميم محفوظ', 'Last saved design'); }; }
{ const base = rfResult; rfResult = function (root, ctx, j) {
    base(root, ctx, j); if (!ctx.design) return;
    const out = $('#rf-out', root); if (!out) return; stTidy(out);
    const sv = $('#rf-save', out);
    if (sv) { const nb = sv.cloneNode(true); sv.replaceWith(nb); nb.onclick = async () => {
      const all = j.result.files.filter(f => f.kind !== 'results').concat(j.result.files.filter(f => f.kind === 'results')), pick = $$('[data-rfs]', out).filter(c => c.checked).map(c => all[Number(c.dataset.rfs)]);
      if (!pick.length) return toast(L('اختار ملف واحد على الأقل', 'Pick at least one file'), true);
      try { const fl = []; for (const f of pick) { const b = await rfBlob(j.id, f.name); fl.push(new File([b], f.name, { type: b.type })); }
        const { failed } = await attachFilesSafe(ctx.job.project_no, 'design', fl, { job_id: ctx.job.id, kind: ST_FILE_KIND });
        if (failed.length) toast(L('ملفات ما اترفعتش: ', 'Not uploaded: ') + failed.map(x => x.name).join(', '), true); else toast(L('اتحفظ في ملفات الشغلانة', 'Saved to the job files')); } catch (e) { fail(e); } }; }
    const box = document.createElement('div'); box.id = 'st-box'; out.prepend(box); if (RF_NEW) stPanel(box, root, ctx, j);
  }; }

// a notice in the inbox opens the building it is about (ref = design job : building)
PAGES.std_design = { t: L('التصميم على STAAD', 'STAAD design'), ico: '🧊', g: 'eng', sub: 'design_work', permAs: 'design_work', r: async () => { const [job, model] = String(S._std || '').split(':').map(Number); if (!job) return go('design_work');
  const { data, error } = await S.sb.from('eng_jobs').select('*').eq('id', job).maybeSingle(); if (error) return fail(error); if (!data) { toast(L('الشغلانة دي مش موجودة', 'This job no longer exists'), true); return go('design_work'); } return pageStaadDesign(data, model); } };
NOTICE_GO.std = n => { S._std = n.ref; return 'std_design'; }; NOTICE_MOD.std = 'eng';
