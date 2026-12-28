/* RAFCO ERP — what of the building is not in the STAAD model.
   RAFCO-Frame writes some parts into the .std file only as loads, or not at all. STAAD then neither checks nor optimises them, and the 3D model cannot show them.
   This compares the parts on the form with the members of that very file, and names what is missing on the STAAD card and in the 3D review. That holds nothing.
   It also keeps a file with members that an old station would pass over in silence from being sent to it.
   A part counts as present when a RAFCO-MAP line carries its name (SP_PART), so the notice goes by itself, part by part, when RAFCO-Frame starts to write the members.
   Loaded after design_final_check.js. */
'use strict';
const SP_PART = [
  ['mezzanine', /^mezz/i, L('الميزانين (الكمر والأعمدة اللي في النص)', 'Mezzanine (beams and middle columns)')], ['stair', /^stair/i, L('السلم', 'Stair')],
  ['canopy', /^canop/i, L('الكانوبي', 'Canopy')], ['leanto', /^lean/i, L('اللين تو / الشيد', 'Lean-to / shed')], ['parapet', /^parapet/i, L('الباراپت', 'Parapet')], ['fascia', /^fascia/i, L('الفاشيا', 'Fascia')],
  // jack1, jack2... and jacksup are kinds of FRAMES, so only the full word is the beam itself
  ['jackbeam', /^jackbeam/i, L('الجاك بيم بدل العمود المتشال', 'Jack beam or truss at a removed column')], ['portal', /^portal/i, L('بورتال تربيط الحيطة', 'Portal frames of the wall bracing')], ['crane', /^crane/i, L('كمر الكرين', 'Crane runway beams')],
  ['storey', /^storey/i, L('الأدوار', 'Storeys')], ['free', /^free/i, L('الموديل الحر (DXF)', 'Free model (DXF)')]];
const SP_WEAK = ['jackbeam', 'portal', 'crane'];               // these are in the file, but only as members that STAAD does not check in full (RAFCO-Frame 1.0.10)
const spName = p => (SP_PART.find(([, re]) => re.test(String(p)))?.[2]) || ({ frame: L('الفريمات', 'Frames'), endwall: ST_KIND.ewc })[p] || String(p ?? '—');
// the parts that the building has, from its data. The tables are a list, or text as the engine reads it
function spHas(f) {
  const t = v => String(v ?? '').trim(), rows = k => (Array.isArray(f?.[k]) ? f[k] : rf75Parse(f?.[k]) || rf75TextRows(k, f?.[k])), o = new Set();
  if (syMezz(f)) { o.add('mezzanine'); if (rows('mezzanine').some(r => !/^(none|no|0)$/i.test(t(r?.stair)))) o.add('stair'); }      // an empty box: RAFCO-Frame places one
  for (const r of rows('attachments')) { const p = SP_PART.find(([, re]) => re.test(t(r?.type))); if (p && p[0] !== 'leanto') o.add(p[0]); }          // a lean-to is in the file as one more bay of the frames
  if (t(f?.jack_cols) && t(f?.int_cols)) o.add('jackbeam'); if (/^portal/i.test(t(f?.wall_bracing))) o.add('portal'); if (/^y/i.test(t(f?.crane))) o.add('crane'); return o;
}
// list: parts that no member is named after; odd: members of the model that have no name, so it cannot be told for sure
function spMissing(M, f) {
  const names = [...M.map.values()], has = spHas(f), odd = [...M.E.keys()].filter(id => !M.map.has(id) && !M.tens.has(id) && !M.truss.has(id)).length;
  const l = SP_PART.filter(([k, re]) => has.has(k) && !names.some(g => re.test(g.kind) || (!SP_WEAK.includes(k) && re.test(g.group))));
  return { odd, list: l.filter(x => !SP_WEAK.includes(x[0])).map(x => x[2]), weak: l.filter(x => SP_WEAK.includes(x[0])).map(x => x[2]) };
}
const spUl = a => `<ul style="margin:4px 0 0">${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
const spHtml = v => (v.list.length ? spGone(v) : '') + (v.weak.length ? `<div><b>${L('أجزاء STAAD ما بيفحصهاش كلها', 'Parts that STAAD does not check in full')}</b>${spUl(v.weak)}${L('دي في الموديل للتحليل بس. تصميمهم من RAFCO-Frame.', 'They are in the model for the analysis only. Their design is from RAFCO-Frame.')}</div>` : '');
const spGone = v => `<b>${v.odd ? L('أجزاء ما قدرناش نتأكد إنها في موديل STAAD', 'Parts that could not be found for sure in the STAAD model') : L('أجزاء من المبنى مش أعضاء في موديل STAAD', 'Parts of the building that are not members of the STAAD model')}</b><ul style="margin:4px 0 0">${v.list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${v.odd ? '' : L('عشان كده مش ظاهرين في الموديل 3D، وSTAAD ما بيفحصهمش وما بيوفرش فيهم. تصميمهم من RAFCO-Frame.', 'So the 3D model does not show them, and STAAD neither checks nor optimises them. Their design is from RAFCO-Frame.')}`;
const SP_SMALL = L('المدادات والجيرت والوصلات والقواعد كمان مش في الموديل كأعضاء، وحسابهم من RAFCO-Frame.', 'Purlins, girts, connections and bases are not in the model as members either; RAFCO-Frame calculates them.');

{ const base = st3Open; st3Open = function (o) {
    const r = base(o); if (!o.notes?.fields) return r; const el = $$('.modal.st3-m').at(-1), chips = el && $('[role="tablist"]', el); if (!chips) return r;
    const v = spMissing(st3Read(o.std), o.notes.fields); chips.insertAdjacentHTML('beforebegin', v.list.length || v.weak.length ? `<div class="msg wait" id="sp-3d">${spHtml(v)}<div class="muted">${SP_SMALL}</div></div>` : `<div class="muted" id="sp-3d">${SP_SMALL}</div>`);
    return r;
  }; }

// from 0.6.2 the station says it itself: what it checked and designed, what it did not, and what is not in the model
const a2 = l => (Array.isArray(l) ? l.reduce((n, x) => n + (Array.isArray(x?.members) ? x.members.length : Number(x?.members) || 1), 0) : 0);        // a list of numbers, or of { members }
const spTold = r => ['parts', 'not_checked', 'not_modelled'].some(k => Array.isArray(r?.[k]));
function spStation(r) {
  const a = k => (Array.isArray(r[k]) ? r[k] : []).filter(x => x && typeof x === 'object'), bad = [['not_checked', L('STAAD ما فحصش', 'STAAD did not check')], ['not_modelled', L('مش في موديل STAAD', 'Not in the STAAD model')]].filter(([k]) => a(k).length);
  const chk = x => ({ full: L('اتفحص كله', 'Checked in full'), strength: L('مقاومة بس، مش كل الفحوصات', 'Strength only, not every check') })[x.checked] || L('ما اتفحصش', 'Not checked');
  return `${bad.length ? `<div class="msg err" id="sp-bad"><b>${L('المبنى مش هينفع يتقفل قبل ما الأجزاء دي تتفحص', 'The building cannot be closed before these parts are checked')}</b>${bad.map(([k, t]) => `<div>${t}:</div><ul style="margin:4px 0 0">${a(k).map(x => `<li>${esc(spName(x.part))}${x.text ? ` <span class="muted">${esc(x.text)}</span>` : ''}</li>`).join('')}</ul>`).join('')}</div>` : ''}
    ${a('parts').length ? `<div class="tbl-wrap"><table class="erows" id="sp-parts"><thead><tr><th>${L('الجزء', 'Part')}</th><th>${L('الأعضاء', 'Members')}</th><th>${L('الفحص', 'Check')}</th><th>${L('التصميم', 'Design')}</th></tr></thead><tbody>${a('parts').map(x => `<tr><td>${esc(spName(x.part))}</td><td class="num">${esc(x.members ?? '—')}</td><td>${chk(x)}</td><td>${x.designed === true ? L('STAAD اختار قطاعاته', 'STAAD chose its sections') : L('اتفحص بس، القطاعات زي ما جت', 'Checked only, sections as they came')}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${a2(r.analysis_only) ? `<div class="muted" id="sp-ana">${L('أعضاء للتحليل بس، ومش محتاجة فحص', 'Members for the analysis only, no check needed')}: ${a2(r.analysis_only)}</div>` : ''}
    ${r.complete?.confirmed === false ? `<div class="muted">${L('RAFCO-Frame ما بعتش كشف بكل أجزاء المبنى، فممكن يكون فيه جزء ناقص والمحطة ما تعرفش بيه.', 'RAFCO-Frame sent no list of all the parts, so a part could be missing without the station knowing.')}</div>` : ''}`;
}
// the same on the card, where the approver signs. The file of a request never changes, so it is read once
const SP_SEEN = new Map();
async function spRow(row) {
  if (!SP_SEEN.has(row.id)) { const { data, error } = await ST_FILES().download(row.std_path); if (error) throw error; SP_SEEN.set(row.id, st3Read(await data.text())); }
  return SP_SEEN.get(row.id);
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!ctx.design || !box.isConnected) return; const f = stFields(ctx, j); let v, told = '';
    try { const row = await stLast(ctx); if (row?.status !== 'done' || ![row.rf_job, row.rf_applied_job].some(x => x && String(x) === String(j.id))) return; if (spTold(row.result)) told = spStation(row.result); if (!spHas(f).size && !told) return; v = spHas(f).size && !(row.result?.not_modelled || []).length ? spMissing(await spRow(row), f) : { odd: 0, list: [], weak: [] }; }
    catch (e) { if (stNet(e)) throw e; v = { odd: 1, list: SP_PART.filter(([k]) => spHas(f).has(k)).map(x => x[2]), weak: [] }; }                  // the file cannot be read: say that it is not known
    let st = null; try { st = await stStation(); } catch (e) { /* the notice stays without the line about the station */ } const n = v.list.length + v.weak.length, h = $('.panel', box); if (!h || !(n || told) || $('#sp-box', box)) return; const x = document.createElement('div'), top = $('#st-err', box); x.id = 'sp-box'; x.className = n ? 'msg wait' : ''; x.style.marginTop = '8px'; x.innerHTML = told + spHtml(v) + (st && n && !v.odd && spKnows(st) ? `<div><b>${SP_BLOCK}</b></div>` : ''); if (top) top.before(x); else h.append(x);
  }; }

// new sections of other parts (result.design.other_groups) cannot go back to RAFCO-Frame yet: the run on the final sections would leave them as they were
{ const base = syParts; syParts = async function (root, ctx, j, row, ...more) {
    if ((row.result?.design?.other_groups || []).some(g => stKey(g?.start) !== stKey(g?.final))) throw new Error(L('STAAD غيّر قطاعات في أجزاء غير الفريمات، والبرنامج لسه ما بيقدرش يرجّعها لـ RAFCO-Frame.', 'STAAD changed sections in parts other than the frames, and the program cannot send those back to RAFCO-Frame yet.'));
    return base(root, ctx, j, row, ...more);
  }; }

// ---------- a file with members that the station does not know ----------
// A station before 0.6.2 says nothing about a member that it does not check, so a building could pass with one. From 0.6.2 a station names every unchecked member and lists
// the parts that it checks and designs in full (st_engines.info.accepts). A file with a new part goes only where every station that may take it lists that part.
const spKnows = st => { const a = st?.accepts || []; return a.length > 0 && a.every(x => Array.isArray(x?.check) && Array.isArray(x?.design)); };
// accepts.design_with: parts that may be in the file of a design. STAAD sizes the frames, and only checks these. 0.7.1 does so without publishing the list
const spWith = (x, v) => (Array.isArray(x.design_with) ? x.design_with : String(v || '').split('-')[0] === '0.7.1' ? ['mezzanine', 'stair'] : []);
const spTakes = (st, kind, part) => spKnows(st) && st.accepts.every((x, i) => (kind === 'design' ? [...x.design, ...spWith(x, st.versions?.[i])] : x.check).includes(part));
function spNew(text) {
  const M = st3Read(text), names = SP_PART.filter(([, re]) => [...M.map.values()].some(g => re.test(g.kind))).map(x => x[0]);
  const loose = [...M.E.keys()].filter(id => !M.map.has(id) && !M.tens.has(id) && !M.truss.has(id) && !M.check.has(id)); return { names, loose, plates: /^\s*ELEMENT INCIDENCES/m.test(text) };
}
// what a station with the list refuses before STAAD starts: said here, before RAFCO-Frame runs for nothing
// Hot rolled frames never go to a design, whatever the station: up to RAFCO-Frame 1.0.10.1 design.json gives them as plates without a word, and STAAD would put welded plates in place of the profile. A check may go.
// "AUTO" is known only from the finished design: its sections, its list of choices, or (later versions) design.json
const spHot = (j, design) => { const r = j?.result || {}; return Object.values(r.sections?.frames || {}).some(k => Object.values(k || {}).some(g => g?.hot_rolled)) || (r.summary?.member_choice || []).some(c => c?.type === 'hot') || /^hot/i.test(String(r.summary?.member_type || '')) || (design?.groups || []).some(g => g?.section === 'hot_rolled'); };
const SP_HOT = L('STAAD لسه ما بيصممش فريمات هوت رولد (كان هيستبدلها بألواح ملحومة)، فما اتبعتش حاجة. لو ينفع بلت أب، غيّر "نوع القطاعات" لـ "بلت أب" وصمّم تاني.', 'STAAD does not design hot rolled frames yet (it would replace them with welded plates), so nothing was sent. If built-up is possible, change "Member type" to "Built-up" and design again.');
const spStop = (st, f, kind) => { if (kind !== 'design') return ''; const t = k => String(f?.[k] ?? '').trim(); if (/^hot/i.test(t('member_type'))) return SP_HOT; if (!spKnows(st)) return '';
  if (t('jack_cols') && t('int_cols')) return L('STAAD لسه ما بيصممش مبنى فيه عمود متشال وفريم واقف على جاك.', 'STAAD does not design a building with a removed column and a frame standing on a jack beam yet.');
  return ''; };
{ const base = soStop; soStop = function (root, st) { const form = $('#rf-form', root); return base(root, st) || (form && $('[data-rf]', form) && stDesigns(st) ? spStop(st, rfFields(form), 'design') : ''); }; }
{ const base = stSend; stSend = async function (ctx, j, kind, parent) {
    const [f, more] = stModels(j);
    const F = stFields(ctx, j), known = SP_WEAK.some(k => spHas(F).has(k));           // a portal, a jack beam: such members were sent before too, and the card names them
    if (kind === 'design') { const why = spStop(await stStation(), F, kind) || (f && !more && spHot(j, await stDesign(j, f)) ? SP_HOT : ''); if (why) throw new Error(why); }
    if (f && !more) { const x = spNew(await (f.path ? (await getBlob(f.path)).blob : await rfBlob(j.id, f.name)).text());
      const st = await stStation(), no = x.names.filter(p => !spTakes(st, kind, p)), old = !spKnows(st) && ((x.loose.length > 0 && !known) || x.plates);
      if (no.length || old) throw new Error(`${L('الموديل ده فيه أجزاء محطة STAAD الحالية لسه ما بتدعمهاش، فما اتبعتش حاجة', 'This model has parts that the present STAAD station does not support yet, so nothing was sent')}: ${[...no.map(spName), ...(old && x.loose.length ? [`${L('أعضاء من غير فحص', 'unchecked members')} ${x.loose.slice(0, 8).join(', ')}`] : []), ...(old && x.plates ? [L('ألواح', 'plates')] : [])].join(L('، ', ', '))}`); }
    return base(ctx, j, kind, parent);
  }; }
// from 0.6.2 a building with a missing part cannot pass: said before the engineer presses
const SP_BLOCK = L('محطة STAAD الحالية مش هتنجّح المبنى طول ما الأجزاء دي مش أعضاء كاملة في الموديل. ده بيتحل لما RAFCO-Frame يبعتها كأعضاء.', 'The present STAAD station will not pass the building while these parts are not full members of the model. That is solved when RAFCO-Frame sends them as members.');
{ const base = soDraw; soDraw = function (root) {
    base(root); const g = root._so, form = $('#rf-form', root); if (!g?.box.isConnected || !g.st || !form || !$('[data-rf]', form) || ['free', 'mezz'].includes(root.dataset.mode) || !spKnows(g.st)) return;
    const has = spHas(rfFields(form)), l = SP_PART.filter(([k]) => has.has(k)).map(x => x[2]); if (!l.length || $('#so-stop', g.box)) return;
    const x = document.createElement('div'); x.id = 'sp-pre'; x.className = 'msg wait'; x.innerHTML = `${L('لو RAFCO-Frame ما بعتش الأجزاء دي كأعضاء، محطة STAAD مش هتنجّح المبنى', 'If RAFCO-Frame does not send these parts as members, the STAAD station will not pass the building')}:<ul style="margin:4px 0 0">${l.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`; g.box.append(x);
  }; }
