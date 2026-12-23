/* RAFCO-Frame 1.0.10: what the crane level is measured to.
   Up to 1.0.9, cr_level is the level of the bracket (the seat of the runway beam). From 1.0.10, cr_level_ref says which level it is: "rail" or "seat".
   - New designs send "rail".
   - A design saved without cr_level_ref was made with the seat level. It is shown and sent as "seat", so its crane stays where it was.
   - An engine before 1.0.10 does not know the field and reads every level as the seat. A design with a rail level is never sent to it.
   Nothing here changes a saved level, and no table or column is new: the field is kept in _rframe.fields and _rframe.buildings like the others. */
'use strict';
const CR_REF = 'cr_level_ref', CR_MIN = '1.0.10';
const crSet = v => String(v ?? '').trim() !== '', crHas = b => /^y/i.test(String(b?.crane ?? '').trim()) || crSet(b?.cr_level);
const crSeat = b => (b && crHas(b) && !crSet(b[CR_REF]) ? { ...b, [CR_REF]: 'seat' } : b);
const crRail = (fields, buildings) => [fields, ...(buildings || [])].some(b => crHas(b) && b[CR_REF] === 'rail');
const crOld = v => rfVer(v) < rfVer(CR_MIN);
const crOldText = who => L(`التصميم ده منسوب الونش فيه لحد القضيب، و${who} مش بيفهم ده وهينزّل الونش. حدّث RAFCO-Frame لنسخة ${CR_MIN} أو أحدث قبل ما تصمّم.`, `The crane level of this design is the rail level. ${who} does not understand that and would put the crane too low. Update RAFCO-Frame to ${CR_MIN} or later before you design.`);
const crName = (v, name) => `RAFCO-Frame ${v}${name ? ` (${name})` : ''}`;

for (const t of [RF_OPT_LBL, RF75_LBL]) Object.assign(t, { [CR_REF + '|rail']: L('لحد قضيب الونش (Rail)', 'To the crane rail'), [CR_REF + '|seat']: L('لحد الكابولي (Seat)', 'To the bracket seat') });
RF75_F.push({ key: CR_REF, v: CR_MIN, after: 'cr_level', ar: 'منسوب الونش محسوب', en: 'Crane level is measured', kind: 'l:rail,seat', default: 'rail', hint: L('القضيب أعلى من الكابولي بارتفاع كمرة الونش', 'The rail is higher than the seat by the runway beam') });

// ---------- the form ----------
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
    if (!rfHas(CR_MIN)) {      // this engine has no such field: a run or a save from its form would turn the rail level into a seat level
      const stop = crRail(R.fields, R.buildings); base(box, ctx, R, ro || stop);
      if (stop) { box.insertAdjacentHTML('afterbegin', `<div class="msg err" id="cr-old">${esc(crOldText(crName(RF_FV)))}</div>`); const b = $('#rf-3d', box); if (b) b.disabled = true; }
      return;
    }
    const d = rfDef(CR_REF); if (d) d.default = 'rail';                                   // a new design, whatever the engine suggests
    const old = [R.fields, ...(R.buildings || [])].some(b => b && crSeat(b) !== b);
    const seat = { fields: crSeat(R.fields), buildings: (R.buildings || []).map(crSeat) };
    base(box, ctx, new Proxy(R, { get: (t, k) => (Object.hasOwn(seat, k) ? seat[k] : t[k]) }), ro);   // not a copy: the form keeps the mode and the free model in R itself
    if (old) box.insertAdjacentHTML('afterbegin', `<div class="msg wait" id="cr-old">${L('التصميم ده معمول قبل RAFCO-Frame 1.0.10، فمنسوب الونش فيه محسوب لحد الكابولي وفضل زي ما هو. لو هتغيّره لمنسوب القضيب، غيّر الرقم كمان.', 'This design was made before RAFCO-Frame 1.0.10, so its crane level is the bracket seat, and it stays as it was. If you change it to the rail, change the number too.')}</div>`);
    // an extra building keeps only the boxes that were touched, so a touched crane also stores what its level is measured to
    if (!ro) box.addEventListener('change', e => { const k = e.target.dataset?.rfb; if (!k || k === CR_REF || !rfIsCrane(k)) return; const s = $(`[data-rfb="${CR_REF}"]`, e.target.closest('.rf-bld')); if (s?.value) s.dispatchEvent(new Event('change')); });
  }; }

// ---------- models read by rafco ai: the drawing's level may be either one ----------
const CR_AI = L('منسوب الونش: القراية مش بتحدد هو لحد القضيب ولا الكابولي، فمحسوب لحد الكابولي. راجعه من الرسومات.', 'Crane level: the reading does not say if it is the rail or the bracket seat, so it is taken as the seat. Check it on the drawings.');
const crAi = m => { const b = (m.buildings || []).map((x, i) => (i ? crSeat(x) : crHas({ ...(m.fields || {}), ...x }) && !crSet(x[CR_REF] ?? m.fields?.[CR_REF]) ? { ...x, [CR_REF]: 'seat' } : x)), hit = b.some((x, i) => x !== m.buildings[i]); return hit ? { ...m, buildings: b, uncertain: [...new Set([...[].concat(m.uncertain || []), CR_AI])] } : m; };
{ const base = rfAiTidy; rfAiTidy = m => { const t = base(m); return rfHas(CR_MIN) ? crAi(t) : t; }; }
{ const base = rfPreviewOpen; rfPreviewOpen = function (buildings, openings, on, x) {
    const R = $('.rf')?._ctx?.est?.().inputs?._rframe || {};
    if (!rfHas(CR_MIN)) return crRail(R.fields, R.buildings) || crRail(buildings[0], buildings.slice(1)) || crRail(x?.ai?.model?.fields, x?.ai?.model?.buildings) ? toast(crOldText(crName(RF_FV)), true) : base(buildings, openings, on, x);
    if (x?.ai) x = { ...x, ai: Object.assign(x.ai, { model: crAi(x.ai.model || {}) }) };
    // a building that comes back without the field is still what it was when it was sent
    const back = on?.fields && (d => on.fields(Array.isArray(d.buildings) ? { ...d, buildings: d.buildings.map((b, i) => (crHas(b) && !crSet(b[CR_REF]) && crSet(buildings[i + 1]?.[CR_REF]) ? { ...b, [CR_REF]: buildings[i + 1][CR_REF] } : b)) } : d));
    return base(buildings, openings, back ? { ...on, fields: back } : on, x); }; }

// ---------- the last gate: whatever screen sends it, a rail level never leaves for an older engine ----------
{ const inner = window.fetch; window.fetch = async function (input, init) {
    let root = ''; try { root = RF_URL(); } catch (e) { /* */ }
    const url = typeof input === 'string' ? input : input?.url || '';
    if (root && url.startsWith(root + '/') && /^\/(jobs|preview|render3d)$/.test(url.slice(root.length).split('?')[0]) && typeof init?.body === 'string' && init.body.includes(CR_REF)) {
      let b = {}; try { b = JSON.parse(init.body); } catch (e) { /* */ }
      if (crRail(b.fields, b.options?.buildings)) {
        const h = await inner.call(window, root + '/health').then(r => r.json()).catch(() => null); let who = h && crOld(h.version) ? crName(h.version, h.office) : '';
        // any office engine that is on may take the request from the queue, not only the newest one
        if (h?.office && !who) { const { data } = await S.sb.from('rf_engines').select('name,version,last_seen').gte('last_seen', new Date(Date.now() - 3 * 60000).toISOString()); const e = (data || []).find(x => crOld(x.version)); if (e) who = crName(e.version, e.name); }
        if (who) return new Response(JSON.stringify({ error: crOldText(who) }), { status: 409, headers: { 'content-type': 'application/json' } });
      }
    }
    return inner.call(window, input, init); }; }
// an office PC that was off when the request was sent can still come back with an older engine: its result is not used
{ const base = rfResult; rfResult = function (root, ctx, j) {
    const R = ctx.est().inputs?._rframe || {}, v = j.result?.version || (/^off:/.test(String(j.id)) ? '0' : '');
    if (!v || !crOld(v) || !crRail(j.fields || R.fields, j.options?.buildings || R.buildings)) return base(root, ctx, j);
    const out = $('#rf-out', root); if (out) out.innerHTML = `<div class="msg err" id="cr-bad">${L('النتيجة دي ما ينفعش تتاخد: محرك أقدم من', 'This result cannot be used: it was designed by an engine before')} ${CR_MIN}${v === '0' ? '' : ` (${esc(v)})`} ${L('هو اللي عملها، وقرا منسوب القضيب كأنه منسوب الكابولي. حدّث RAFCO-Frame على جهاز المكتب وصمّم تاني.', 'which read the rail level as the bracket seat. Update RAFCO-Frame on the office PC and design again.')}</div>`;
  }; }
