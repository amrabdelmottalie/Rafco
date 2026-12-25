/* RAFCO ERP — "New model from STAAD": compare layouts in RAFCO-Frame before the building goes to STAAD.
   Two ticks for each building, off by default: bay spacing, and pinned or fixed bases. Only the manager sets them (st_layout_set), and the server refuses a request that does not follow them.
   No tick: straight to STAAD. With a tick RAFCO-Frame designs each layout, the lightest STEEL that passes goes to STAAD, and the request keeps the whole table (st_builds.layouts).
   Loaded after design_build.js, which calls the bl... functions. */
const BL_MIN = '1.0.11.7';                                      // options.compare_spacing and compare_base; an older engine must never get them
const blHas = () => { const n = v => { const p = String(v || '0').split('.').map(x => parseInt(x, 10) || 0); return [0, 1, 2, 3].map(i => p[i] || 0); }, a = n(RF_FV), b = n(BL_MIN), i = [0, 1, 2, 3].find(k => a[k] !== b[k]); return !!RF_FV && (i === undefined || a[i] > b[i]); };
const BL_WAIT = 4000, BL_NONE = { spacing: false, base: false };
const BL_WHY = { over: L('مش ناجح في RAFCO-Frame', 'does not pass in RAFCO-Frame'), base: L('نوع القاعدة مش معروف', 'the base type is not known'), other: L('بيانات الشكل مش مطابقة للمبنى، أو ناقصها جزء منه', 'its data does not match the building, or leaves out a part of it'), length: L('طول المبنى مش هو هو', 'not the same building length'), weight: L('من غير وزن', 'no weight') };
const blOn = c => !!(c?.spacing || c?.base);
const blLoad = async id => { const { data, error } = await S.sb.from('st_layouts').select('spacing,base').eq('model_id', id).maybeSingle(); if (error) throw error; return data || BL_NONE; };
/** what on the building keeps RAFCO-Frame from trying other bays */
const blStops = (c, b, typed) => (!blOn(c) ? [] : [[!blHas(), L(`مقارنة الأشكال محتاجة RAFCO-Frame ${BL_MIN} أو أحدث، واللي شغال ${RF_FV || '—'}. حدّثه، أو شيل العلامة`, `comparing layouts needs RAFCO-Frame ${BL_MIN} or later, and this one is ${RF_FV || '—'}. Update it, or clear the tick`)], [c.spacing && typed, L('مقارنة المسافات مش هتنفع وباكيات الشكالات مكتوبة بإيدك. اكتب AUTO', 'The spacing cannot be compared while the braced bays are typed. Write AUTO')]].filter(x => x[0]).map(x => x[1]));

function blHtml(c) {
  const me = isCEO(), off = !blHas(), box = (k, t) => `<label class="chk" style="display:block;margin-top:4px"><input type="checkbox" data-bl="${k}" ${c[k] ? 'checked' : ''} ${me && (!off || c[k]) ? '' : 'disabled'}> ${t}</label>`;
  if (!me && !blOn(c)) return '';
  return `<div id="bl-opt" style="margin-top:12px"><b>${L('قبل ما يتبعت لـ STAAD', 'Before it goes to STAAD')}</b>
    ${box('spacing', L('قارن المسافات بين الفريمات', 'Compare the bay spacing'))}
    ${box('base', L('قارن القاعدة المفصلية بالثابتة', 'Compare pinned with fixed bases'))}
    ${off ? `<div class="muted" id="bl-old">${L(`مقفولين لحد ما RAFCO-Frame ${BL_MIN} ينزل. اللي شغال دلوقتي`, `Closed until RAFCO-Frame ${BL_MIN} is installed. Running now:`)} <span class="ltr">${esc(RF_FV || '—')}</span></div>` : ''}
    <div class="muted">${blOn(c) ? L('RAFCO-Frame هيقارن الأول، والأخف في الحديد هو اللي هيتبعت لوحده. سيب الصفحة مفتوحة لحد ما يخلص.', 'RAFCO-Frame compares first, and the layout with the lightest steel is sent by itself. Keep this page open until it ends.') : L('من غير علامة، المبنى بيتبعت لـ STAAD على طول زي ما هو.', 'Without a tick the building goes straight to STAAD as it is.')}</div></div>`;
}
const blBase = v => (/^pin/i.test(v || '') ? 'pinned' : /^fix/i.test(v || '') ? 'fixed' : ''), BL_BASES = { pinned: L('مفصلية', 'Pinned'), fixed: L('ثابتة', 'Fixed') };
/** more = the close layouts that may still be sent */
const blTable = (l, more) => { const rows = Array.isArray(l?.rows) ? l.rows : []; if (!rows.length) return ''; const best = rows.find(r => r.sent)?.kg, bases = new Set(rows.map(r => r.base)).size > 1, close = rows.some(r => r.close && !r.sent);
  return `<div id="bl-rows"><h5 style="margin:12px 0 6px">${L('الأشكال اللي RAFCO-Frame قارنها، بوزن الحديد', 'Layouts that RAFCO-Frame compared, by steel weight')} (${rows.length})</h5><div class="tbl-wrap"><table class="erows"><thead><tr><th>${L('الباكيات (محاور الحديد)', 'Bays (steel lines)')}</th><th>${L('القاعدة', 'Base')}</th><th>kg</th><th>${L('الفرق', 'Difference')}</th><th>${L('النتيجة', 'Outcome')}</th></tr></thead><tbody>${rows.map((r, i) => `<tr${r.sent ? ' style="font-weight:700"' : ''}><td class="ltr">${esc((r.bays || []).join(' + ') || r.label || '—')}</td><td>${esc(BL_BASES[r.base] || '—')}</td><td class="ltr">${bdN(r.kg)}</td><td class="ltr">${r.sent || !best || typeof r.kg !== 'number' ? '' : (r.kg >= best ? '+' : '') + bdN(r.kg - best)}</td><td>${r.sent ? `✔ ${L('ده اللي اتبعت لـ STAAD', 'This one was sent to STAAD')}` : r.why ? esc(BL_WHY[r.why] || r.why) : r.close ? `${L('قريب من الأخف', 'Close to the lightest')}${more ? ` <button class="btn sm" data-bl-more="${i}">${L('ابعته هو كمان', 'Send this one too')}</button>` : ''}` : L('ناجح، وأتقل', 'Passes, heavier')}${r.current ? ` · ${L('الشكل الأصلي', 'as entered')}` : ''}${r.error ? `<br><span class="muted" dir="auto">${esc(r.error)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <div class="muted">${L('الوزن = الحديد وبليتات الوصلات والقواعد، من غير الجوايط والخرسانة وحديد التسليح. والقاعدة الثابتة خرسانتها غالبًا أكتر.', 'Weight = steel, connection plates and base plates, without anchors, concrete and rebar. Fixed bases usually need more concrete.')}${close && more ? ` ${L('الأشكال القريبة تتجرب على STAAD واحد ورا التاني، لأن حسابه ممكن يفرق شوية.', 'Close layouts can be tried in STAAD one after the other, because its result can differ a little.')}` : ''}</div></div>`; };

/** RAFCO-Frame's result.layouts -> the rows that are kept. Only a layout that passes and keeps the building as it is can be sent; the lightest is marked, and at the same weight the entered one stays */
function blPick(l, b, axes, steel) {
  const block = id => (Array.isArray(l.buildings) ? l.buildings : []).find(x => String(x.layout) === id), mm = (x, m) => Math.abs(Number(x) - m * 1000) < 3;
  const strange = k => !!k && (!mm(k.width, steel.span) || !mm(k.length, steel.length) || !mm(k.eave, steel.eave) || (k.not_included || []).some(x => !/opening/i.test(JSON.stringify(x))));     // openings are sent from the building itself
  const near = (x, y) => Math.abs(x - y) < 0.003, len = bdSum(axes), num = a => (Array.isArray(a) && a.length && a.every(x => typeof x === 'number' && x > 0) ? a : null), inset = b.bays_m[0] - axes[0], tail = b.bays_m.at(-1) - axes.at(-1), final = (l.final || []).map(String);
  const rows = l.rows.map(v => { const bays = num(v.bays) || bdList(v.bays ?? v.fields?.bays), kg = Number(v.total_kg), base = blBase(v.base ?? v.fields?.base), n = bays?.length;
    const why = v.ok !== true ? 'over' : !bays || n < 2 || !near(bdSum(bays), len) ? 'length' : !base ? 'base' : !(kg > 0) ? 'weight' : strange(block(String(v.id))) ? 'other' : '';
    return { id: String(v.id ?? ''), label: String(v.label ?? '').slice(0, 80), bays: bays || [], base, kg: kg > 0 ? kg : null, current: String(v.id) === String(l.current), ...(v.error ? { error: String(v.error).slice(0, 200) } : {}),
      ...(why ? { why } : { close: final.includes(String(v.id)), send: { bays_m: bays.map((x, i) => bdSum([x, i ? 0 : inset, i === n - 1 ? tail : 0])), base } }) }; });     // the station's bays reach the outside of the end walls
  const best = rows.filter(r => r.send).sort((x, y) => x.kg - y.kg || y.current - x.current)[0]; if (best) best.sent = true; return { rows, send: best?.send || null };
}
/** runs the comparison, or goes on with one that was started for the same data. Returns null when it was stopped or the page was left */
async function blRun(box, ctx, root, x, c) {
  if (!blHas()) throw new Error(blStops(c, {}, false)[0]);
  const key = JSON.stringify([x.options.build, c]), old = ctx.est().inputs?._build?.cmp, keep = o => { const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _build: { ...(cur.inputs?._build || {}), cmp: o } }; ctx.markDirty(); }, say = t => { const e = $('#bd-err', box); if (e) e.innerHTML = t; };
  let id = old?.key === key ? old.job : null, stop = false; const open = ctx.est().inputs?._rframe?.openings || [];
  if (!id) { const res = await rfPost('/jobs', { fields: rfFields($('#rf-form', root)), options: { ...(open.length ? { openings: open } : {}), compare_spacing: !!c.spacing, compare_base: !!c.base, drawings: false, calcnote: false, model3d: false, ifc: false, shop: false } }); id = res?.id; if (!id) throw new Error(L('RAFCO-Frame ما بدأش', 'RAFCO-Frame did not start')); keep({ key, job: id }); }
  say(`<div class="msg in" id="bl-live" style="margin-top:10px"><b>${L('RAFCO-Frame بيقارن الأشكال. الوقت بيختلف حسب المبنى وعدد الأشكال', 'RAFCO-Frame is comparing the layouts. The time depends on the building and the number of layouts')}</b><br>${L('هيتبعت لـ STAAD لوحده لما يخلص. لو قفلت الصفحة، ادخل ودوس الزرار تاني وهيكمل من نفس المقارنة.', 'It goes to STAAD by itself at the end. If you leave this page, come back and press the button again: it goes on with the same comparison.')}<br><button class="btn ghost sm" id="bl-stop" style="margin-top:6px">■ ${L('ما تبعتش', 'Do not send')}</button></div>`);
  $('#bl-stop', box).onclick = () => { stop = true; say(''); };
  for (;;) {
    await new Promise(r => setTimeout(r, BL_WAIT)); if (stop || !$('#bl-live', box)?.isConnected) return null;
    let j; try { j = await rfGet('/jobs/' + id); } catch (e) { if (stNet(e)) continue; keep(null); throw e; }
    if (['queued', 'running'].includes(j.status)) continue;
    const l = j.result?.layouts; if (j.status !== 'done' || l?.status !== 'done' || !Array.isArray(l.rows) || !l.rows.length) { keep(null); const w = l?.reason || j.error || j.result?.error || ''; throw new Error(`${L('RAFCO-Frame ما قارنش الأشكال، فمفيش حاجة اتبعتت', 'RAFCO-Frame did not compare the layouts, so nothing was sent')}${w ? `: ${w}` : ''}`); }
    return { ...blPick(l, x.options.build, x.axes, x.steel), job: id };
  }
}
/** the building as it was sent, apart from the layout, is still the building on the form */
const blSame = (x, row) => { const { bays_m: _a, base: _b, building: _c, ...old } = row.options?.build || {}, { bays_m: _d, base: _e, building: _f, ...now } = x.options?.build || {}; return !x.bad.length && stKey(old) === stKey(now); };
function blMore(box, ctx, row) {
  $$('[data-bl-more]', box).forEach(b => b.onclick = async () => {
    const r = row.layouts.rows[Number(b.dataset.blMore)], x = bdTake($('.rf'), ctx, box._takes, bdMins(ctx), box._cmp); if (!r?.send) return;
    if (!blSame(x, row)) return toast(L('بيانات المبنى اتغيرت بعد المقارنة، فالجدول ده قديم. قارن من الأول.', 'The building’s data changed after the comparison, so this table is out of date. Compare again.'), true);
    if (!await confirmBox(L('الشكل ده هيتبعت لـ STAAD كطلب جديد، وممكن ياخد ساعات. نكمل؟', 'This layout goes to STAAD as a new request, and it can take hours. Go on?'))) return;
    const { error } = await S.sb.from('st_builds').insert({ model_id: ctx.est().id, options: { ...row.options, build: { ...row.options.build, ...r.send } }, layouts: { ...row.layouts, rows: row.layouts.rows.map(q => { const { sent: _s, ...z } = q; return q === r ? { ...z, sent: true } : z; }) } });
    if (error) return fail(blWords(error)); bdDraw(box, ctx);
  });
}
const blWords = e => (/layout comparison/.test(e.message) ? new Error(L('اختيار مقارنة الأشكال اتغير. راجع وابعت تاني.', 'The choice to compare layouts has changed. Review and send again.')) : e);
function blWire(box, ctx) {
  $$('[data-bl]', box).forEach(i => i.onchange = async () => { const o = { ...box._cmp, [i.dataset.bl]: i.checked }; i.disabled = true;
    const { error } = await S.sb.rpc('st_layout_set', { p_model: ctx.est().id, p_spacing: !!o.spacing, p_base: !!o.base }); if (error) fail(error); bdDraw(box, ctx); });
}
