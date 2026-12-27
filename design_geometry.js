/* RAFCO ERP — the geometry of a building in Design: the one place where its dimensions are typed. The rest of its data (loads, wind, seismic, crane, foundations...) stands under it, by group.
   The outside dimensions are the fixed reference: width and length from out of girt to out of girt, eave and ridge at the outside of the purlin, heights from the finished floor.
   RAFCO-Frame, and from it STAAD, the 3D preview and the drawings, work on the steel line: the outer face of the column flange and the top of the rafter. This file works that line out and writes it on RAFCO-Frame's form at once, so a girt or purlin of another depth moves the steel and not the outside.
   Both ways: a dimension that changes on the form from somewhere else (the 3D preview, a model read from files, a design note) moves the outside dimension that belongs to it. The last change wins, and the geometry has to be confirmed again.
   Buildings side by side: each has its own geometry. A side that is shared with the next building is measured to the line of the shared column, where there is no girt.
   RAFCO-Frame (read from its 1.0.10): span is outer flange face to outer flange face, eave is the top of the rafter at that face, height 0 is the underside of the column = the TOP of the base plate, length is first to last frame axis. Side wall girts are always outside the flange; an open building has none.
   Kept with the building in _rframe.geo (the other buildings in geo.more, their number in geo.n): no new table or column. Loaded after design_by_staad.js. Lengths and heights are in m, member depths and levels in mm. */
'use strict';
const GE_N = v => { const s = String(v ?? '').trim(); return s === '' || !isFinite(Number(s)) ? null : Number(s); }, geR = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const GE_KEYS = ['width', 'length', 'eave', 'ridge', 'clear', 'girt', 'gd', 'pd', 'end', 'level'];
const geOf = ctx => ctx.est().inputs?._rframe?.geo || {};
// rise over run: "1:10", "10%" or 0.1
function geSlope(v) { const s = String(v ?? '').trim(), m = s.match(/^([\d.]+)\s*:\s*([\d.]+)$/), p = s.match(/^([\d.]+)\s*%$/), n = m ? Number(m[1]) / Number(m[2]) : p ? Number(p[1]) / 100 : Number(s); return s && isFinite(n) && n > 0 && n < 1 ? n : null; }
// bays: a count ("4") or their widths ("6, 6, 7.5" or "3@6")
function geBays(v) { const s = String(v ?? '').trim().replace(/\s*[@x×*]\s*/gi, '@'); if (/^\d+$/.test(s)) return { n: Number(s) }; const a = []; for (const t of s.split(/[,+\s]+/).filter(Boolean)) { const m = t.match(/^(\d+)@([\d.]+)$/), w = Number(m ? m[2] : t), k = m ? Number(m[1]) : 1; if (!(w > 0) || k < 1 || k > 200) return {}; for (let i = 0; i < k; i++) a.push(w); } return a.length ? { n: a.length, sum: geR(a.reduce((x, y) => x + y, 0)) } : {}; }
const geDepth = t => { const m = String(t || '').match(/^\s*[ZC]\s*(\d+(?:\.\d+)?)/i); return m ? Number(m[1]) : null; };
const geOpen = f => /^open/i.test(f.enclosure || '');
// the depths RAFCO-Frame chose, and how far the outside of the end wall is from the first frame axis: its end wall girts sit in front of the end wall columns or of the end frame's flange + 4 mm, whichever is deeper
function geParts(s, open) {
  const gd = geDepth(s?.secondary?.['Wall girt']), pd = geDepth(s?.secondary?.['Roof purlin']), num = v => Number(String(v || '').match(/^\s*(\d+(?:\.\d+)?)/)?.[1]) || 0;
  const bf = Math.max(0, ...(s?.members || []).filter(m => /^end/i.test(m.frame || '') && /^col/i.test(m.member || '')).map(m => num(m.flange_top))), ew = (s?.geometry?.ewc || []).length ? num(String(s?.ewc?.label || '').split('/')[1]) : 0;
  return { gd: open ? null : gd, pd, end: !bf ? null : open ? bf / 2 : gd == null ? null : Math.max(ew, bf + 4) / 2 + gd };
}

// steel line <-> outside. s = slope, run = ridge to outside, k = purlin depth measured upright
const geIn = g => (g.girt === 'none' ? 0 : g.gd / 1000);
// how far the outside is from the steel at the left and the right side: nothing at a shared column. lo and hi: at the low and the high eave
const geSide = (g, mono) => { const i = geIn(g), s = g.sides ?? 'LR', l = s.includes('L') ? i : 0, r = s.includes('R') ? i : 0, flip = mono && g.low === 'R'; return { sum: l + r, lo: mono ? (flip ? r : l) : Math.max(l, r), hi: flip ? l : r }; };
const geRun = (g, mono) => { const e = geSide(g, mono); return mono ? g.width : (g.width - e.sum) / 2 + e.lo; };
// heights are to the mm, so a slope within 1 mm of the form's, or of a round one, is that slope
const geSnap = (s, run, was) => [was, 1 / Math.round(1 / s), 2 / Math.round(2 / s)].find(c => c != null && isFinite(c) && Math.abs(c - s) * run <= 0.0011) ?? s;
function geToSteel(g, mono) {
  const s = geSnap((g.ridge - g.eave) / geRun(g, mono), geRun(g, mono), g.slope0), k = g.pd / 1000 * Math.sqrt(1 + s * s), e = geSide(g, mono);
  return { span: geR(g.width - e.sum), eave: geR(g.eave + s * e.lo - k - g.level / 1000), slope: s, slopeText: '1:' + geR(1 / s, 3), length: geR(g.length - 2 * g.end / 1000), ridge: geR(g.ridge - k - g.level / 1000 - (mono ? s * e.hi : 0)) };
}
function geFromSteel(f, g, mono) {
  const span = GE_N(f.span), eave = GE_N(f.eave), s = geSlope(f.slope), len = GE_N(f.length), e = geSide(g, mono), out = {};
  if (span != null) out.width = geR(span + e.sum); if (len != null && g.end != null) out.length = geR(len + 2 * g.end / 1000);
  if (eave != null && s != null) { out.eave = geR(eave - s * e.lo + g.pd / 1000 * Math.sqrt(1 + s * s) + (g.level || 0) / 1000); if (out.width != null) out.ridge = geR(out.eave + s * geRun({ ...g, width: out.width }, mono)); }
  return out;
}

// the low side of a single slope: Right, or S2 as RAFCO AI writes it from a drawing
const geRight = v => /^(r|s2)/i.test(v || '');
const geBlds = root => $$('#rf-form .rf-bld', root);
// the form of building b (0 = the first). The others have their own dimensions and take the rest from the first
const geForm = (root, b = 0) => { const o = {}; $$('#rf-form [data-rf]', root).forEach(i => { o[i.dataset.rf] = i.value.trim(); }); if (b) $$('[data-rfb]', geBlds(root)[b - 1]).forEach(i => { o[i.dataset.rfb] = i.value.trim(); }); return o; };
const geBox = (root, b, k) => (b ? $(`[data-rfb="${k}"]`, geBlds(root)[b - 1]) : $(`#rf-form [data-rf="${k}"]`, root));
const geAll = root => [0, ...geBlds(root).map((_, i) => i + 1)], geNm = b => `${L('مبنى', 'Building')} ${b + 1}`;
// models that have no geometry of this kind. They keep RAFCO-Frame's own boxes, and the card says so
function geNo(root) {
  if (root.dataset.mode === 'free' || root.dataset.mode === 'mezz') return L('الأبعاد الخارجية للمبنى العادي بس، مش للموديل الحر ولا الميزانين لوحده.', 'The outside dimensions are for a normal building, not for a free model or a mezzanine on its own.');
  return geAll(root).some(b => !/^(gable|mono)/i.test(rfPlain({ roof_type: geForm(root, b).roof_type }).roof_type || 'Gable')) ? L('نوع السقف ده لسه مش محسوب هنا، فاكتب الأبعاد في خانات RAFCO-Frame تحت بنفسك.', 'This roof type is not worked out here yet, so enter the dimensions in RAFCO-Frame’s boxes below yourself.') : '';
}
// what the STAAD station builds from: one building only
const geSkip = root => geNo(root) || (geBlds(root).length ? L('فيه أكتر من مبنى جنب بعض، والمحطة بتبني مبنى واحد بس.', 'There are several buildings side by side, and the station builds one only.') : '');
const GE_DIM = ['width', 'length', 'eave', 'ridge'], GE_FORM = ['span', 'eave', 'slope', 'length'];
// what was typed for building b. Typed dimensions belong to a number of buildings: with another one, the sides they were measured to are not the same, and the form is right
function geTyped(root, ctx, b) { const t = geOf(ctx), n = geBlds(root).length, own = (b ? t.more?.[b - 1] : t) || {}, on = (t.n || 0) === n, o = {}; for (const k of ['gd', 'pd', 'end', 'level', 'clear']) if (k in t) o[k] = t[k]; if (on) for (const k of [...GE_DIM, 'slope', 'keep']) if (k in own) o[k] = own[k]; o.ok = on ? t.ok : null; return o; }
// the values on the card: what was typed, then what the design knows, then what the form says
function geValues(root, ctx, b = 0) {
  const f = geForm(root, b), t = geTyped(root, ctx, b), mono = /^mono/i.test(rfPlain({ roof_type: f.roof_type }).roof_type || ''), open = geOpen(f), n = geBlds(root).length, known = geParts(ctx.est().inputs?._rframe?.summary, open), slope = geSlope(t.slope) ?? geSlope(f.slope), g = { girt: open ? 'none' : 'out', level: GE_N(t.level) ?? 0, slope0: slope }, src = {};
  if (n) g.sides = (b ? '' : 'L') + (b === n ? 'R' : ''); if (mono && geRight(f.low_side)) g.low = 'R';
  const c0 = t.ok ? null : GE_N(ctx.est().inputs?._rframe?.st_depth?.clear); g.clear = t.clear != null ? GE_N(t.clear) : c0 == null ? null : geR(c0 + g.level / 1000);
  // assumed until a design says otherwise: 200 mm girts and purlins, and a 250 mm end wall column (an open building: a 200 mm flange). geMoved() holds the design when RAFCO-Frame comes out with others
  for (const k of ['gd', 'pd', 'end']) { g[k] = GE_N(t[k]) ?? known[k] ?? (k !== 'end' ? 200 : open ? 100 : g.gd + 125); src[k] = GE_N(t[k]) != null ? 'typed' : known[k] != null ? 'design' : 'assumed'; }
  const d = geFromSteel(f, g, mono); for (const k of GE_DIM) { src[k] = GE_N(t[k]) != null ? 'typed' : 'form'; g[k] = GE_N(t[k]) ?? d[k] ?? null; }
  if (src.ridge === 'form' && g.width != null && g.eave != null && slope) g.ridge = geR(g.eave + slope * geRun(g, mono));      // the slope stays until a ridge is typed
  return { g, src, f, mono, t };
}
function geBad({ g, f, mono }) {
  const need = [['width', L('العرض', 'the width')], ['eave', L('ارتفاع الإيف', 'the eave height')], ['ridge', L('ارتفاع الريدج', 'the ridge height')], ['end', L('المسافة من محور أول فريم لبرة الجيرت', 'the distance from the first frame axis to the outside of the girt')], ['length', L('الطول', 'the length')]].filter(([k]) => g[k] == null || g[k] === '');
  if (need.length) return `${L('ناقص', 'Missing')}: ${need.map(x => x[1]).join(L('، ', ', '))}`;
  if (![g.width, g.length, g.eave].every(v => v > 0) || g.gd < 0 || g.pd < 0 || g.end < 0 || g.gd > 600 || g.pd > 600) return L('فيه رقم مش منطقي', 'One of the numbers cannot be right');
  if (g.ridge <= g.eave) return L('الريدج لازم يكون أعلى من الإيف', 'The ridge must be higher than the eave');
  const x = geToSteel(g, mono); if (x.slope > 1 || x.slope < 0.02) return `${L('الميل طالع', 'The slope comes out as')} ${x.slopeText}، ${L('وده بره الحدود المقبولة من 1:50 لحد 1:1. راجع الإيف والريدج.', 'outside 1:50 to 1:1. Check the eave and the ridge.')}`;
  if (!(x.span > 0 && x.eave > 0 && x.length > 0)) return L('الأبعاد بعد خصم الجيرت والمدادة طالعة صفر أو أقل', 'Nothing is left after the girts and purlins are taken off');
  if (g.clear != null && !(g.clear > 0 && g.clear < g.eave)) return L('الكلير هايت لازم يكون أقل من الإيف', 'The clear height must be less than the eave height');
  const b = geBays(f.bays); if (b.sum != null && Math.abs(b.sum - x.length) > 0.002) return `${L('مجموع المسافات بين البواكي', 'The bay spacings add up to')} ${b.sum} m، ${L('والطول بين أول وآخر فريم', 'and first to last frame is')} ${x.length} m. ${L('عدّل المسافات، أو وزّعها بالتساوي.', 'Change the spacings, or make them equal.')}`;
  return '';
}
const geKey = (g, f) => stKey({ ...Object.fromEntries(GE_KEYS.map(k => [k, g[k] ?? null])), roof: f.roof_type || '' });
const geKeyAll = V => (V.length === 1 ? geKey(V[0].g, V[0].f) : stKey(V.map(v => geKey(v.g, v.f) + (v.mono ? v.g.low || 'L' : ''))));
const geDiff = (f, x, k) => (x[k] == null ? false : k === 'slope' ? Math.abs((geSlope(f.slope) ?? -1) - x.slope) >= 1e-5 : Math.abs((GE_N(f[k]) ?? -1) - x[k]) >= 0.0006);
const geSame = (f, x) => !GE_FORM.some(k => geDiff(f, x, k));
// the steel line as far as the card gives it: a missing length does not keep the width from the 3D preview
function gePart({ g, mono }) {
  const o = {}, at = (k, v) => { if (v > 0) o[k] = v; }, h = g.width > 0 && g.eave > 0 && g.ridge > g.eave && g.pd >= 0 && g.gd >= 0 ? geToSteel(g, mono) : null;
  if (g.width > 0 && g.gd >= 0) at('span', geR(g.width - geSide(g, mono).sum)); if (g.length > 0 && g.end >= 0) at('length', geR(g.length - 2 * g.end / 1000)); if (h && h.slope <= 1 && h.slope >= 0.02 && h.eave > 0) { o.eave = h.eave; o.slope = h.slope; o.slopeText = h.slopeText; } return o;
}
// empty = confirmed, and the form still says the same
function geStop(root, ctx) {
  if (geNo(root)) return ''; const V = geAll(root).map(b => geValues(root, ctx, b)), i = V.findIndex(geBad), ok = V[0].t.ok; if (i >= 0) return `${L('كمّل جيومتري المبنى الأول', 'Complete the building geometry first')}. ${V.length > 1 ? geNm(i) + ': ' : ''}${geBad(V[i])}.`;
  if (!ok) return L('أكّد جيومتري المبنى الأول من الكارت اللي فوق.', 'Confirm the building geometry first, on the card above.');
  if (ok.key !== geKeyAll(V) || V.some(v => !geSame(v.f, geToSteel(v.g, v.mono)))) return L('الأبعاد اتغيرت بعد التأكيد. أكّد الجيومتري تاني من الكارت اللي فوق.', 'The dimensions changed after they were confirmed. Confirm the geometry again on the card above.');
  return '';
}

const gePutGeo = (ctx, geo) => { for (const o of [geo, ...(geo.more || [])]) for (const k of Object.keys(o)) if (o[k] == null || (o[k] === '' && k !== 'clear')) delete o[k]; const cur = ctx.est(); cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), geo } }; ctx.markDirty(); };
// an emptied clear height stays empty; another emptied box goes back to what the form says
const geSet = (ctx, patch) => gePutGeo(ctx, { ...geOf(ctx), ...patch });
/** keeps what was typed for every building, with a change for building b. all = every dimension as it stands on the card, for a confirmation: from then on the outside is what stays */
function geHold(root, ctx, b, patch = {}, all) {
  const t = geOf(ctx), V = geAll(root).map(q => geValues(root, ctx, q)), own = V.map((v, i) => ({ ...Object.fromEntries(GE_DIM.map(k => [k, all ? v.g[k] : v.t[k]])), slope: v.t.slope, keep: v.t.keep, ...(i === b ? patch : {}) })), { more: _m, n: _n, ...rest } = t; for (const k of GE_DIM) delete rest[k];
  gePutGeo(ctx, { ...rest, ...own[0], ...(own.length > 1 ? { n: own.length - 1, more: own.slice(1) } : {}) });
}
/** one box of the card was changed. What was typed or confirmed stays, what was read from the form stays on the form, and of the ridge and the slope the one that was typed last stays */
function geEdit(root, ctx, b, k, val) {
  if (!GE_DIM.includes(k) && k !== 'slope') { geHold(root, ctx, b); return geSet(ctx, { [k]: val }); }
  const { g, t, mono } = geValues(root, ctx, b), p = { [k]: val, ...(k === 'ridge' ? { keep: 'ridge', slope: null } : k === 'slope' ? { keep: 'slope' } : {}) }, n = GE_N(val), s = k === 'slope' ? geSlope(val) : g.slope0, now = { ...g, ...(k !== 'slope' && n != null ? { [k]: n } : {}) };
  if (k !== 'ridge' && k !== 'length' && (k === 'slope' || t.keep !== 'ridge') && t.ridge != null && s && now.width > 0 && now.eave != null) p.ridge = geR(now.eave + s * geRun(now, mono));
  geHold(root, ctx, b, p);
}
/** the form is kept with the building as it is typed, so nothing is lost when the page is left. The data of a design that was made before stay with that design */
function geSave(root, ctx) {
  const form = $('#rf-form', root), cur = ctx.est(), R = cur.inputs?._rframe || {}; if (!ctx.ed || !form || !$('[data-rf]', form)) return;
  const fields = { ...(R.fields || {}), ...rfFields(form) }; for (const i of $$('[data-rf]', form)) if (!i.value.trim()) delete fields[i.dataset.rf];
  const now = { fields, ...(['free', 'mezz'].includes(root.dataset.mode) || !form._blds ? {} : { buildings: form._blds(), ...($('#rf-shc', form) ? { shared_columns: $('#rf-shc', form).checked } : {}) }) };
  if (Object.keys(now).every(k => stKey(now[k]) === stKey(R[k] ?? (k === 'buildings' ? [] : null)))) return;
  cur.inputs = { ...cur.inputs, _rframe: { ...R, ...(R.job && String(R.job_fields?.id) !== String(R.job) ? { job_fields: { id: R.job, fields: { ...(R.fields || {}) } } } : {}), ...now } }; ctx.markDirty();
}
const geSeen = root => geAll(root).map(b => { const f = geForm(root, b); return [GE_N(f.span), GE_N(f.eave), geSlope(f.slope), GE_N(f.length)].join('|'); });
/** card -> form: the steel line of every building */
function geWrite(root, ctx) {
  if (!ctx.ed || geNo(root)) return; root._geBusy = true;
  try { for (const b of geAll(root)) { const v = geValues(root, ctx, b), x = gePart(v); for (const k of GE_FORM) { const i = geBox(root, b, k); if (i && geDiff(v.f, x, k)) { i.value = k === 'slope' ? x.slopeText : x[k]; i.dispatchEvent(new Event('change', { bubbles: true })); } } } } finally { root._geBusy = false; }
  root._geSeen = geSeen(root); geSave(root, ctx);
}
/** form -> card: a dimension that somebody else changed on the form is right, and the typed one is let go */
function geFollow(root, ctx) {
  const now = geSeen(root), was = root._geSeen; if (!ctx.ed || geNo(root)) { root._geSeen = now; return; }
  const t = geOf(ctx), n = now.length - 1, V = geAll(root).map(b => geValues(root, ctx, b)), first = !was && t.ok && (t.n || 0) === n && t.ok.key === geKeyAll(V);          // opened: the card is as it was confirmed, so the form was changed later
  root._geSeen = now; if (!was && !first) return; if (was && was.length === now.length && was.every((x, i) => x === now[i]) || (t.n || 0) !== n) return;
  const drop = V.map((v, b) => { const x = gePart(v), a = was?.[b]?.split('|'), c = now[b].split('|'), d = GE_FORM.filter((k, i) => (!a || a[i] !== c[i]) && geDiff(v.f, x, k)), out = []; if (d.includes('span')) out.push('width'); if (d.includes('length')) out.push('length'); if (d.includes('eave') || d.includes('slope')) out.push('eave', 'ridge', 'slope', 'keep'); else if (d.includes('span') && v.t.keep !== 'ridge') out.push('ridge'); return out; });
  if (!drop.some(d => d.length)) return; const cut = (o, d) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !d.includes(k)));
  gePutGeo(ctx, { ...cut(t, drop[0]), ...(t.more ? { more: t.more.map((o, i) => cut(o, drop[i + 1])) } : {}) });
}
function geConfirm(root, ctx) {
  const V = geAll(root).map(b => geValues(root, ctx, b)), i = V.findIndex(geBad); if (i >= 0) return toast((V.length > 1 ? geNm(i) + ': ' : '') + geBad(V[i]), true);
  geHold(root, ctx, 0, {}, true); geWrite(root, ctx); const { g, f, mono } = V[0], x = geToSteel(g, mono), W = geAll(root).map(b => geValues(root, ctx, b));
  const cur = ctx.est(), R = cur.inputs?._rframe || {}, { clear: _c, ...lim } = R.st_depth || {}, clear = g.clear == null ? null : geR(g.clear - g.level / 1000);      // the station measures from the column base
  cur.inputs = { ...cur.inputs, _rframe: { ...R, st_depth: clear == null ? lim : { ...lim, clear: String(clear) } } };
  geSet(ctx, { gd: g.gd, pd: g.pd, end: g.end, level: g.level, clear: g.clear, girt: g.girt, ok: { by: ME()?.full_name || '', at: new Date().toISOString(), key: geKeyAll(W), steel: x, ...(V.length > 1 ? { more: V.slice(1).map(v => geToSteel(v.g, v.mono)) } : {}), from: { girt: g.girt, height: 'FFL', axis: 'outer column flange', column_base: 'top of base plate', steel_line: 'outer column flange / top of rafter', ...(V.length > 1 ? { shared_side: 'line of the shared column' } : {}) } } });
  geDraw(root, true); soDraw(root);
}

const geM = v => `<bdi dir="ltr">${v == null ? '—' : esc(Number(v).toFixed(3).replace(/0$/, ''))} m</bdi>`;
// clear height under the rafter at the inner face of the knee, from FFL, with the depths of the last RAFCO-Frame design: gable only, the lowest of the frames. Depths are overall
function geClear(g, x, j, mono) {
  if (mono) return null; const c = Math.sqrt(1 + x.slope * x.slope), a = [];
  for (const G of Object.values(j?.result?.sections?.frames || {})) { const col = (G.col || G.c0)?.segs?.at(-1), D = Number(col?.[7]) / 1000, at = D * c, q = G.raf?.segs?.find(v => at >= v[0] && at <= v[1]); if (!(D > 0) || !q) continue;
    a.push(x.eave + D * x.slope - (q[6] + (q[7] - q[6]) * (at - q[0]) / (q[1] - q[0])) / 1000 * c + g.level / 1000); }
  return a.length ? geR(Math.min(...a)) : null;
}
// a section through the building: grey = outside line, blue = steel line
function geSketch(g, mono, low, open) {
  const S = g.sides ?? 'LR', W = 560, y0 = 190, x1 = 90, x2 = W - 90, i = open || !S.includes('L') ? 0 : 12, ir = open || !S.includes('R') ? 0 : 12, top = 88, ry = 52, flip = mono && geRight(low), a = mono ? (flip ? ry : top) : top, b = mono ? (flip ? top : ry) : top;
  const roof = (p, q, dy) => mono ? `${p},${a + dy} ${q},${b + dy}` : `${p},${a + dy} ${W / 2},${ry + dy} ${q},${b + dy}`, t = (x, y, s, an = 'middle') => `<text x="${x}" y="${y}" text-anchor="${an}" font-size="12" fill="currentColor">${esc(s)}</text>`, m = v => (v == null ? '?' : Number(v).toFixed(3).replace(/0$/, '') + ' m');
  const ex = flip ? x2 : x1, sg = flip ? 1 : -1, rx = mono ? (flip ? x1 : x2) : W / 2;
  return `<svg viewBox="0 0 ${W} 240" role="img" aria-label="${L('قطاع في المبنى بالأبعاد الخارجية', 'Section through the building with the outside dimensions')}" style="width:100%;max-width:560px;display:block;margin:8px auto;direction:ltr">
    <polyline points="${x1},${y0} ${roof(x1, x2, 0)} ${x2},${y0}" fill="none" stroke="#8a94a3" stroke-width="2"/><polyline points="${x1 + i},${y0} ${roof(x1 + i, x2 - ir, 13)} ${x2 - ir},${y0}" fill="none" stroke="#1f6feb" stroke-width="3"/>
    <line x1="40" x2="${W - 40}" y1="${y0}" y2="${y0}" stroke="currentColor"/>${t(W - 38, y0 - 5, 'FFL', 'end')}
    <path d="M${x1} ${y0 + 8}V${y0 + 26}M${x2} ${y0 + 8}V${y0 + 26}M${x1} ${y0 + 20}H${x2}" stroke="currentColor" fill="none"/>${t(W / 2, y0 + 38, `${S === 'LR' ? (open ? 'OUT TO OUT OF COLUMN' : 'OUT TO OUT OF GIRT') : S ? (open ? 'OUT OF COLUMN TO SHARED LINE' : 'OUT OF GIRT TO SHARED LINE') : 'SHARED LINE TO SHARED LINE'}  ${m(g.width)}`)}
    <path d="M${ex + sg * 6} ${top}h${sg * 26}m${-sg * 6} 0V${y0}" stroke="currentColor" fill="none"/>${t(ex + sg * 34, 140, 'EAVE', flip ? 'start' : 'end')}${t(ex + sg * 34, 155, m(g.eave), flip ? 'start' : 'end')}
    <path d="M${rx} ${ry - 4}v-16" stroke="currentColor" stroke-dasharray="3 3"/>${t(mono ? rx + sg * -4 : rx, 26, `${mono ? 'HIGH EAVE' : 'RIDGE'} ${m(g.ridge)}`, mono ? (flip ? 'start' : 'end') : 'middle')}
    ${g.clear == null ? '' : `<path d="M${flip ? x2 - 60 : x1 + 60} 118V${y0}" stroke="#2f9e44"/>${t(flip ? x2 - 68 : x1 + 68, 160, `CLEAR ${m(g.clear)}`, flip ? 'end' : 'start')}`}</svg>`;
}

const GE_SAY = { form: L('محسوب من خط الحديد', 'worked out from the steel line'), design: L('من آخر تصميم', 'from the last design'), assumed: L('مفترض، وبيتراجع بعد التصميم', 'assumed, checked after the design') };
const geField = (b, k, t, u, ro) => `<div class="field"><label for="ge-${k}${b ? '-' + b : ''}">${t}${u ? ` (${u})` : ''}</label><input id="ge-${k}${b ? '-' + b : ''}" data-ge="${k}" data-gb="${b}" ${k === 'slope' ? 'dir="ltr"' : 'type="number" step="any" inputmode="decimal"'} ${ro}><div class="muted" data-gs="${k}" style="font-size:12px"></div></div>`;
// the number of bays and the spacings between the frames: two views of RAFCO-Frame's one box
const geBayBoxes = (b, ro) => `<div class="field"><label for="ge-bn${b ? '-' + b : ''}">${L('عدد البواكي', 'Number of bays')}</label><input id="ge-bn${b ? '-' + b : ''}" data-gy="n" data-gb="${b}" type="number" min="1" step="1" inputmode="numeric" ${ro}></div>
  <div class="field"><label for="ge-bs${b ? '-' + b : ''}">${L('المسافات بين البواكي (m)', 'Bay spacings (m)')}</label><input id="ge-bs${b ? '-' + b : ''}" data-gy="s" data-gb="${b}" dir="ltr" autocomplete="off" ${ro}><div class="muted" data-gys style="font-size:12px"></div></div>`;
const geGrid = h => `<div class="ge-grid">${h}</div>`;
function geDims(b, { g, mono }, open, ro) {
  const S = g.sides ?? 'LR', out = open ? L('برة العمود', 'out of column') : L('برة الجيرت', 'out of girt'), W = S === 'LR' ? (open ? L('العرض من برة العمود لبرة العمود', 'Width, out to out of columns') : L('العرض من برة الجيرت لبرة الجيرت', 'Width, out of girt to out of girt')) : S ? `${L('العرض من', 'Width,')} ${out} ${L('لخط العمود المشترك', 'to the shared column line')}` : L('العرض بين خطين الأعمدة المشتركة', 'Width between the shared column lines');
  return geGrid(geField(b, 'width', W, 'm', ro) + geField(b, 'length', open ? L('الطول من برة أول فريم لبرة آخر فريم', 'Length, out to out of end frames') : L('الطول من برة الجيرت لبرة الجيرت', 'Length, out of girt to out of girt'), 'm', ro) + geField(b, 'eave', mono ? L('الإيف الواطي، لبرة المدادة', 'Low eave, outside of purlin') : L('ارتفاع الإيف، لبرة المدادة', 'Eave height, outside of purlin'), 'm', ro) + geField(b, 'ridge', mono ? L('الإيف العالي، لبرة المدادة', 'High eave, outside of purlin') : L('ارتفاع الريدج، لبرة المدادة', 'Ridge height, outside of purlin'), 'm', ro) + geField(b, 'slope', L('ميل السقف', 'Roof slope'), '', ro) + geBayBoxes(b, ro) + (b ? '' : geField(0, 'clear', L('الكلير هايت عند الركبة، لو مطلوب', 'Clear height under the rafter at the knee, if required'), 'm', ro)));
}
const geSteelText = x => `${L('البحر', 'span')} ${geM(x.span)} · ${L('الإيف', 'eave')} ${geM(x.eave)} · ${L('الميل', 'slope')} <bdi dir="ltr">${esc(x.slopeText)}</bdi> · ${L('الطول بين أول وآخر فريم', 'first to last frame')} ${geM(x.length)}`;
/** what was typed in one of the two bay boxes -> RAFCO-Frame's box. A number alone = equal bays; null = it cannot be read */
function geBayText(k, val, len) {
  const s = val.trim(); if (k === 'n') return /^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= 200 ? String(Number(s)) : null;
  if (/^[\d.]+$/.test(s)) { const w = Number(s), n = Math.round(len / w); return !(w > 0) || !(n >= 1 && n <= 200) ? null : Math.abs(n * w - len) <= 0.002 ? String(n) : `${n}@${w}`; }      // one spacing: every bay
  return geBays(s).sum == null ? null : s.replace(/\s*[@x×*]\s*/gi, '@').split(/[,+\s]+/).filter(Boolean).join(', ');
}
const geEven = (y, len) => (len ? `${y.n}@${geR(len / y.n)}` : '');
function geBayFill(root, el, v, all) {
  const y = geBays(v.f.bays), len = gePart(v).length, even = y.n && y.sum == null;
  for (const i of $$('[data-gy]', el)) if (i !== document.activeElement || all) i.value = i.dataset.gy === 'n' ? y.n ?? '' : even ? geEven(y, len) : String(v.f.bays ?? '');
  const s = $('[data-gys]', el); if (!s) return; s.innerHTML = even ? L('متساوية، محسوبة من الطول', 'equal, worked out from the length') : `${y.sum ? `${L('مجموعها', 'add up to')} ${geM(y.sum)}. ` : ''}${root._so.ctx.ed && y.n ? `<a href="#" data-gye>${L('وزّعها بالتساوي', 'Make them equal')}</a>` : ''}`;
  const a = $('[data-gye]', s); if (a) a.onclick = e => { e.preventDefault(); geBayPut(root, Number($('[data-gy]', el).dataset.gb), String(y.n)); };
}
function geBayPut(root, b, text) {
  const i = geBox(root, b, 'bays'); if (!i) return; if (i.value !== text) { i.value = text; i.dispatchEvent(new Event('change', { bubbles: true })); }
  geDraw(root); soDraw(root); geBayFill(root, b ? $('.ge-one', geBlds(root)[b - 1]) : $('#ge-top', root), geValues(root, root._so.ctx, b), true);
}
function geBayTyped(root, ctx, el, i) {
  const b = Number(i.dataset.gb), k = i.dataset.gy, v = geValues(root, ctx, b), len = gePart(v).length, y = geBays(v.f.bays), val = i.value.trim(), text = val === '' ? String(y.n || '') : geBayText(k, val, len);
  if (!text) { toast(k === 'n' ? L('اكتب عدد البواكي رقم صحيح من 1 لحد 200', 'Enter the number of bays, a whole number from 1 to 200') : L('اكتب المسافات بالمتر كده: 7.85, 9@7.7, 7.85', 'Enter the spacings in m like this: 7.85, 9@7.7, 7.85'), true); return geBayFill(root, el, v, true); }
  if (val !== '' && (k === 'n' ? Number(text) === y.n : y.n && y.sum == null && text === geEven(y, len))) return geBayFill(root, el, v, true);      // left as it was
  geBayPut(root, b, text);
}
function geWire(root, ctx, el) {
  $$('[data-gy]', el).forEach(i => { i.onchange = () => geBayTyped(root, ctx, el, i); });
  $$('[data-ge]', el).forEach(i => { const b = Number(i.dataset.gb), k = i.dataset.ge; i.oninput = () => { geEdit(root, ctx, b, k, i.value.trim()); geDraw(root); soDraw(root); };
    i.onchange = () => { geWrite(root, ctx); if (k === 'slope' && geSlope(i.value)) geHold(root, ctx, b, { slope: null }); geDraw(root); }; });
}
function geFill(el, v, all) {
  const { g, src, t } = v, s = g.width > 0 && g.ridge > g.eave ? geToSteel(g, v.mono).slopeText : v.f.slope;
  for (const i of $$('[data-ge]', el)) { const k = i.dataset.ge; if (i !== document.activeElement || all) i.value = (k === 'slope' ? t.slope ?? s : g[k]) ?? t[k] ?? ''; }
  for (const x of $$('[data-gs]', el)) { const k = x.dataset.gs; x.textContent = g[k] == null ? '' : GE_SAY[src[k]] || ''; }
}
/** the card stands at the top of the form and holds everything about the building: its dimensions, RAFCO-Frame's groups under them, then the buildings beside it */
function geCard(root) {
  const form = $('#rf-form', root); let el = $('#ge-box', form); if (el) return el; const P = $('.panels', form); if (!P) return null;
  el = document.createElement('div'); el.id = 'ge-box'; el.className = 'panel wide'; el.innerHTML = `<div id="ge-top"></div><h5 class="ge-h">${L('مواصفات المبنى', 'Building specifications')}</h5>`; P.before(el); el.append(P, ...['#rf-blds', '#rf-free'].map(s => $(s, form)).filter(Boolean));
  const own = $('[data-rf="span"]', P)?.closest('.panel'); if (own) own.style.order = -1; return el;
}
function geDraw(root, all) {
  const g0 = root._so, form = $('#rf-form', root); if (!g0?.box.isConnected || !form || !$('[data-rf]', form)) return; const { ctx } = g0, card = geCard(root); if (!card) return;
  for (const x of [g0.box, $('#bd-box')]) if (x && x.previousElementSibling !== form && !(x === g0.box && x.previousElementSibling?.id === 'bd-box' && x.parentElement === root)) form.after(x);      // the geometry comes first, then what is done with it
  geFollow(root, ctx); const no = geNo(root), el = $('#ge-top', card), ro = ctx.ed ? '' : 'disabled', T = `<h4>${L('جيومتري المبنى', 'Building geometry')} <span id="ge-pill" style="float:inline-end"></span></h4>`;
  card.classList.toggle('ge-on', !no); if (no) { el._sig = ''; el.innerHTML = `${T}<div class="msg wait" id="ge-skip">${esc(no)}</div>`; $$('.ge-one', card).forEach(x => x.remove()); return; }
  const V = geAll(root).map(b => geValues(root, ctx, b)), many = V.length > 1, v = V[0], { g, f, mono, t: typed } = v, open = geOpen(f), sig = [mono, open, g.sides].join();
  if (all || el._sig !== sig) {
    el._sig = sig; el.innerHTML = `${T}<div>${L('اكتب الأبعاد هنا مرة واحدة. الأبعاد الخارجية هي المرجع الثابت، والبرنامج بيحسب منها خط الحديد وبيحدّث معاينة 3D والتصميم.', 'Enter the dimensions here, once. The outside dimensions are the fixed reference; the program works out the steel line from them and updates the 3D preview and the design.')}</div><h5 class="ge-h">${L('الأبعاد الخارجية', 'Outside dimensions')}<span id="ge-nm"></span></h5><div id="ge-sk"></div>${geDims(0, v, open, ro)}
      <h5 class="ge-h">${L('الجيرت والمدادة والمناسيب', 'Girts, purlins and levels')}</h5>${geGrid((open ? '' : geField(0, 'gd', L('عمق الجيرت (برة فلانشة العمود)', 'Girt depth (outside the column flange)'), 'mm', ro)) + geField(0, 'pd', L('عمق المدادة', 'Purlin depth'), 'mm', ro) + geField(0, 'end', open ? L('من محور أول فريم لبرة الفريم', 'First frame axis to the outside of the frame') : L('من محور أول فريم لبرة جيرت الإند وول', 'First frame axis to the outside of the end wall girt'), 'mm', ro) + geField(0, 'level', L('منسوب وش البيز بليت من فوق', 'Level of the top of the base plate'), 'mm', ro))}
      <div class="muted" id="ge-rec" style="margin-top:6px">${L('الأكس على البيز بليت: على وش العمود من برة، في كل الفريمات.', 'Axis on the base plate: the outer face of the column, in every frame.')} <span id="ge-ax"></span></div>
      <div class="muted" style="margin-top:6px">${L('كل الارتفاعات من الـ FFL ±0.00.', 'All heights are from FFL ±0.00.')}</div><div class="muted" id="ge-op" style="margin-top:6px"></div><div id="ge-cl"></div><div id="ge-out"></div>${ctx.ed ? `<div style="margin-top:10px"><button class="btn green" id="ge-ok">✔ ${L('أكّد الجيومتري', 'Confirm the geometry')}</button></div>` : ''}`;
    geWire(root, ctx, el); const b = $('#ge-ok', el); if (b) b.onclick = () => geConfirm(root, ctx);
  }
  geFill(el, v, all); geBayFill(root, el, v, all); $('#ge-nm', el).textContent = many ? ` — ${geNm(0)}` : ''; $('#ge-sk', el).innerHTML = geSketch(g, mono, f.low_side, open);
  const ops = (ctx.est().inputs?._rframe?.openings || []).length; $('#ge-op', el).textContent = ops ? `${L('الأبواب والشبابيك والفتحات', 'Doors, windows and openings')}: ${ops}. ${L('بتتضاف وتتعدل من معاينة 3D.', 'They are added and changed in the 3D preview.')}` : '';
  // the buildings beside it: each has its own geometry, above its own boxes
  geBlds(root).forEach((p, i) => { const b = i + 1, w = V[b], s = [w.mono, open, w.g.sides].join(); let o = $('.ge-one', p); if (!o) { o = document.createElement('div'); o.className = 'ge-one'; $('h4', p).after(o); }
    if (all || o._sig !== s) { o._sig = s; o.innerHTML = `<h5 class="ge-h">${L('الأبعاد الخارجية', 'Outside dimensions')} — ${geNm(b)}</h5><div class="ge-sk"></div>${geDims(b, w, open, ro)}<div class="ge-say"></div>`; geWire(root, ctx, o); }
    geFill(o, w, all); geBayFill(root, o, w, all); $('.ge-sk', o).innerHTML = geSketch({ ...w.g, clear: null }, w.mono, w.f.low_side, open); const bad = geBad(w); $('.ge-say', o).innerHTML = bad ? `<div class="msg wait">${esc(bad)}</div>` : `<div class="muted">${L('خط الحديد', 'Steel line')}: ${geSteelText(geToSteel(w.g, w.mono))}</div>`; });

  const bad = geBad(v), x = bad ? null : geToSteel(g, mono), stop = geStop(root, ctx), ok = typed.ok; $('#ge-pill', el).innerHTML = stop ? `<span class="pill out">${L('محتاج تأكيد', 'Needs confirming')}</span>` : `<span class="pill in">${L('متأكد', 'Confirmed')} · ${esc(ok.by || '')} · <bdi dir="ltr">${esc(String(ok.at).slice(0, 10))}</bdi></span>`;
  $('#ge-ax', el).innerHTML = x ? `${L('المسافة بين أول وآخر أكس', 'First to last axis')}: ${geM(x.span)}` : '';
  const cl = x && !many ? geClear(g, x, root._geJob, mono) : null, low = cl != null && g.clear != null && cl < g.clear - 0.0005;
  $('#ge-cl', el).innerHTML = cl == null ? '' : `<div class="${low ? 'msg wait' : 'muted'}" id="ge-knee">${L('الكلير هايت عند الركبة بأعماق آخر تصميم من RAFCO-Frame، قبل STAAD', 'Clear height at the knee with the depths of the last RAFCO-Frame design, before STAAD')}: ${geM(cl)}${low ? `. ${L('أقل من المطلوب', 'Less than required')} (${geM(g.clear)})` : ''}</div>`;
  $('#ge-out', el).innerHTML = bad ? `<div class="msg wait" id="ge-bad">${esc(bad)}</div>` : `<div class="msg ${stop ? 'wait' : 'ok'}" id="ge-steel">${L('خط الحديد في RAFCO-Frame ومعاينة 3D', 'The steel line in RAFCO-Frame and the 3D preview')}: ${geSteelText(x)}${stop && many ? `<br>${esc(stop)}` : ''}</div>
    ${g.level && ['crane', 'mezzanine', 'openings'].some(k => k === 'openings' ? ops : k === 'crane' ? /^y/i.test(f.crane || '') : syMezz(f)) ? `<div class="msg wait" id="ge-lv">${L('منسوب وش البيز بليت مش صفر: مناسيب الكرين والميزانين والفتحات في الفورم بتتحسب من أسفل العمود مش من الـ FFL. راجعها.', 'The base plate is not at zero: crane, mezzanine and opening levels on the form count from the column base, not from FFL. Check them.')}</div>` : ''}`;
  const ge = $('#ge-ok', el); if (ge) ge.style.display = !bad && !stop ? 'none' : '', ge.disabled = V.some(geBad); gePv(root);
}

// ---------- the 3D preview: opens on what the card says, and what is changed in it comes back to the card ----------
const gePv = root => { const n = $('#ge-pvn'); if (n) { const x = gePart(geValues(root, root._so.ctx)), g = geValues(root, root._so.ctx).g; n.innerHTML = `${L('المعاينة بتعرض خط الحديد', 'The preview shows the steel line')}: ${L('البحر', 'span')} ${geM(x.span)} ${L('والإيف', 'and eave')} ${geM(x.eave)}. ${L('ومن برة: العرض', 'Outside: width')} ${geM(g.width)} ${L('والإيف', 'and eave')} ${geM(g.eave)}.`; } };
// the preview answers with the values it was given; a last digit that it rounded is not a change
function geNear(o, was) { const r = { ...o }; for (const k of GE_FORM) { const a = k === 'slope' ? geSlope(o?.[k]) : GE_N(o?.[k]), b = k === 'slope' ? geSlope(was?.[k]) : GE_N(was?.[k]); if (a != null && b != null && Math.abs(a - b) < (k === 'slope' ? 2e-4 : 0.005)) r[k] = was[k]; } return r; }
{ const base = rfPreviewOpen; rfPreviewOpen = function (buildings, openings, on, x) {
    const root = $('.rf'), ctx = root?._ctx; if (!ctx?.design || !root._so || x?.ai || !on?.fields) return base(buildings, openings, on, x);
    const r = base(buildings, openings, { ...on, fields: d => { if (!root.isConnected) return; const now = geForm(root), more = geBlds(root).map((_, i) => geForm(root, i + 1)); on.fields({ ...d, ...(d.fields ? { fields: geNear(d.fields, now) } : {}), ...(Array.isArray(d.buildings) ? { buildings: d.buildings.map((b, i) => geNear(b, more[i])) } : {}) }); geSave(root, ctx); soDraw(root); } }, x);
    Promise.resolve(r).then(() => { const f = $$('.rf-pv').pop(); if (!f || geNo(root) || $('#ge-pvn')) return; (f.closest('.rf-pv-w') || f).insertAdjacentHTML('beforebegin', '<div class="muted" id="ge-pvn" style="margin-bottom:4px"></div>'); gePv(root); }); return r; }; }     // the window opens after a look at the engine
{ const base = rfForm; rfForm = function (box, ctx, R, ro) {
    if (ctx.design && !R.job) { if (R.fields) Object.assign(R.fields, rfPlain(R.fields)); (R.buildings || []).forEach(b => Object.assign(b, rfPlain(b))); }      // saved from an earlier reading in other words
    base(box, ctx, R, ro); const root = box.closest('.rf'); if (!ctx.design || !root) return; root._geSeen = null; if (ro || root._geOn) return; root._geOn = true;
    root.addEventListener('click', e => { if (e.target.closest('#rf-3d')) geWrite(root, ctx); }, true);
    const keep = () => { if (!root._geBusy) geSave(root, ctx); };
    root.addEventListener('change', e => { if (e.target.matches?.('#rf-form [data-rf],#rf-form [data-rfb],#rf-shc')) keep(); });
    root.addEventListener('click', e => { if (e.target.closest('[data-bx],#rf-badd')) keep(); });
  }; }

// RAFCO-Frame chooses the girts and purlins itself. Another depth than the confirmed one means that the outside is no longer where it was confirmed
function geMoved(ctx, j) {
  const t = geOf(ctx), now = geParts(j?.result?.summary, t.girt === 'none'), out = []; if (!t.ok) return null;
  if (t.girt !== 'none' && now.gd != null && Math.abs(now.gd - t.gd) > 0.5) out.push([L('الجيرت', 'girt'), t.gd, now.gd]); if (now.pd != null && Math.abs(now.pd - t.pd) > 0.5) out.push([L('المدادة', 'purlin'), t.pd, now.pd]); if (now.end != null && Math.abs(now.end - t.end) > 0.5) out.push([L('المسافة من محور أول فريم لبرة الإند وول', 'the distance from the first frame axis to the outside of the end wall'), t.end, now.end]);
  return out.length ? { now, text: `${L('RAFCO-Frame طلّع مقاس غير اللي الجيومتري اتأكدت عليه', 'RAFCO-Frame came out with another size than the geometry was confirmed with')}: ${out.map(([n, a, b]) => `${n} ${b} mm ${L('بدل', 'instead of')} ${a} mm`).join(L('، ', ', '))}. ${L('الأبعاد الخارجية كده هتتحرك.', 'The outside dimensions would move.')}` } : null;
}
{ const base = soStop; soStop = function (root, st) { return base(root, st) || (root._so?.ctx.ed ? geStop(root, root._so.ctx) : ''); }; }
{ const base = soDraw; soDraw = function (root) { geDraw(root); base(root); const c = $('#sy-clear'), g = root._so; if (c && g && !geNo(root)) { c.readOnly = true; c.title = L('بيتكتب من كارت الجيومتري', 'Comes from the geometry card'); c.value = g.ctx.est().inputs?._rframe?.st_depth?.clear ?? ''; } }; }
// not sent by itself with depths that move the outside. The engineer can still send it on purpose
{ const base = soSend; soSend = async function (root, ctx, j, a) { const m = geNo(root) ? null : geMoved(ctx, j); return m ? `${m.text} ${L('ما اتبعتش لـ STAAD. خد المقاس الجديد من كارت الجيومتري وصمّم تاني.', 'It was not sent to STAAD. Take the new size on the geometry card and design again.')}` : base(root, ctx, j, a); }; }
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    root._geJob = j; await base(box, root, ctx, j); if (!root.isConnected || !root._so) return; geDraw(root); $('#ge-mv')?.remove(); const el = $('#ge-box'), m = el && !$('#ge-skip', el) && geMoved(ctx, j); if (!m) return;
    const d = document.createElement('div'); d.className = 'msg err'; d.id = 'ge-mv'; d.innerHTML = `${esc(m.text)}${ctx.ed ? ` <button class="btn sm" id="ge-take">${L('خد المقاس الجديد وثبّت الأبعاد الخارجية', 'Take the new size and keep the outside dimensions')}</button>` : ''}`; el.append(d);
    const b = $('#ge-take', d); if (b) b.onclick = () => { d.remove(); geHold(root, ctx, 0); geSet(ctx, { ...(m.now.gd != null ? { gd: m.now.gd } : {}), ...(m.now.pd != null ? { pd: m.now.pd } : {}), ...(m.now.end != null ? { end: m.now.end } : {}) }); geWrite(root, ctx); geDraw(root, true); soDraw(root); };
  }; }
