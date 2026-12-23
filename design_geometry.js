/* RAFCO ERP — the building geometry in Design, confirmed before "Design in STAAD" (TRIAL, not released).
   The outside dimensions are the fixed reference: width and length from out of girt to out of girt, eave and ridge at the outside of the purlin, heights from the finished floor.
   RAFCO-Frame, and from it STAAD and the drawings, work on the steel line: the outer face of the column flange and the top of the rafter. This file works that line out and writes it on the form, so a girt or purlin of another depth moves the steel and not the outside.
   RAFCO-Frame (read from its 1.0.10): span is outer flange face to outer flange face, eave is the top of the rafter at that face, height 0 is the underside of the column = the TOP of the base plate, length is first to last frame axis. Side wall girts are always outside the flange; an open building has none.
   Kept with the building in _rframe.geo: no new table or column. Loaded after design_by_staad.js. Lengths and heights are in m, member depths and levels in mm. */
'use strict';
const GE_N = v => { const s = String(v ?? '').trim(); return s === '' || !isFinite(Number(s)) ? null : Number(s); }, geR = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const GE_KEYS = ['width', 'length', 'eave', 'ridge', 'clear', 'girt', 'gd', 'pd', 'end', 'level'];
const geOf = ctx => ctx.est().inputs?._rframe?.geo || {};
// rise over run: "1:10", "10%" or 0.1
function geSlope(v) { const s = String(v ?? '').trim(), m = s.match(/^([\d.]+)\s*:\s*([\d.]+)$/), p = s.match(/^([\d.]+)\s*%$/), n = m ? Number(m[1]) / Number(m[2]) : p ? Number(p[1]) / 100 : Number(s); return s && isFinite(n) && n > 0 && n < 1 ? n : null; }
// bays: a count ("4") or their widths ("6, 6, 7.5" or "3@6")
function geBays(v) { const s = String(v ?? '').trim(); if (/^\d+$/.test(s)) return { n: Number(s) }; const a = []; for (const t of s.split(/[,+\s]+/).filter(Boolean)) { const m = t.match(/^(\d+)[@x*]([\d.]+)$/i), w = Number(m ? m[2] : t), k = m ? Number(m[1]) : 1; if (!(w > 0) || k < 1 || k > 200) return {}; for (let i = 0; i < k; i++) a.push(w); } return a.length ? { n: a.length, sum: geR(a.reduce((x, y) => x + y, 0)) } : {}; }
const geDepth = t => { const m = String(t || '').match(/^\s*[ZC]\s*(\d+(?:\.\d+)?)/i); return m ? Number(m[1]) : null; };
const geOpen = f => /^open/i.test(f.enclosure || '');
// the depths RAFCO-Frame chose, and how far the outside of the end wall is from the first frame axis: its end wall girts sit in front of the end wall columns or of the end frame's flange + 4 mm, whichever is deeper
function geParts(s, open) {
  const gd = geDepth(s?.secondary?.['Wall girt']), pd = geDepth(s?.secondary?.['Roof purlin']), num = v => Number(String(v || '').match(/^\s*(\d+(?:\.\d+)?)/)?.[1]) || 0;
  const bf = Math.max(0, ...(s?.members || []).filter(m => /^end/i.test(m.frame || '') && /^col/i.test(m.member || '')).map(m => num(m.flange_top))), ew = (s?.geometry?.ewc || []).length ? num(String(s?.ewc?.label || '').split('/')[1]) : 0;
  return { gd: open ? null : gd, pd, end: !bf ? null : open ? bf / 2 : gd == null ? null : Math.max(ew, bf + 4) / 2 + gd };
}

// steel line <-> outside. s = slope, run = ridge to outside, k = purlin depth measured upright
const geRun = (g, mono) => (mono ? g.width : g.width / 2);
const geIn = g => (g.girt === 'none' ? 0 : g.gd / 1000);
// heights are to the mm, so a slope within 1 mm of the form's, or of a round one, is that slope
const geSnap = (s, run, was) => [was, 1 / Math.round(1 / s), 2 / Math.round(2 / s)].find(c => c != null && isFinite(c) && Math.abs(c - s) * run <= 0.0011) ?? s;
function geToSteel(g, mono) {
  const s = geSnap((g.ridge - g.eave) / geRun(g, mono), geRun(g, mono), g.slope0), k = g.pd / 1000 * Math.sqrt(1 + s * s), i = geIn(g);
  return { span: geR(g.width - 2 * i), eave: geR(g.eave + s * i - k - g.level / 1000), slope: s, slopeText: '1:' + geR(1 / s, 3), length: geR(g.length - 2 * g.end / 1000), ridge: geR(g.ridge - k - g.level / 1000 - (mono ? s * i : 0)) };
}
function geFromSteel(f, g, mono) {
  const span = GE_N(f.span), eave = GE_N(f.eave), s = geSlope(f.slope), len = GE_N(f.length), i = geIn(g), out = {};
  if (span != null) out.width = geR(span + 2 * i); if (len != null && g.end != null) out.length = geR(len + 2 * g.end / 1000);
  if (eave != null && s != null) { out.eave = geR(eave - s * i + g.pd / 1000 * Math.sqrt(1 + s * s) + (g.level || 0) / 1000); if (out.width != null) out.ridge = geR(out.eave + s * geRun(out, mono)); }
  return out;
}

const geForm = root => { const o = {}; $$('#rf-form [data-rf]', root).forEach(i => { o[i.dataset.rf] = i.value.trim(); }); return o; };
// which buildings this screen can work out. The others keep today's way, and the card says so
function geSkip(root, f) {
  if (root.dataset.mode === 'free' || root.dataset.mode === 'mezz') return L('الشاشة دي للمبنى العادي بس، مش للموديل الحر ولا الميزانين لوحده.', 'This card is for a normal building, not for a free model or a mezzanine on its own.');
  if ($$('.rf-bld', root).length) return L('فيه أكتر من مبنى جنب بعض. الأبعاد الخارجية هنا لسه بتشتغل لمبنى واحد، فراجع الأبعاد في الفورم تحت بنفسك.', 'There are several buildings side by side. The outside dimensions here work for one building so far, so check the dimensions on the form below yourself.');
  if (!/^(gable|mono)/i.test(f.roof_type || 'Gable')) return L('نوع السقف ده لسه مش محسوب هنا، فراجع الأبعاد في الفورم تحت بنفسك.', 'This roof type is not worked out here yet, so check the dimensions on the form below yourself.');
  return '';
}
// the values on the card: what was typed, then what the design knows, then what the form says
function geValues(root, ctx) {
  const f = geForm(root), t = geOf(ctx), mono = /^mono/i.test(f.roof_type || ''), known = geParts(ctx.est().inputs?._rframe?.summary, geOpen(f)), g = { girt: geOpen(f) ? 'none' : 'out', end: GE_N(t.end) ?? known.end, level: GE_N(t.level) ?? 0, slope0: geSlope(f.slope) }, src = { end: GE_N(t.end) != null ? 'typed' : 'design' };
  const c0 = t.ok ? null : GE_N(ctx.est().inputs?._rframe?.st_depth?.clear); g.clear = t.clear != null ? GE_N(t.clear) : c0 == null ? null : geR(c0 + g.level / 1000);
  for (const k of ['gd', 'pd']) { g[k] = GE_N(t[k]) ?? known[k] ?? 200; src[k] = GE_N(t[k]) != null ? 'typed' : known[k] != null ? 'design' : 'assumed'; }
  const d = geFromSteel(f, g, mono); for (const k of ['width', 'length', 'eave', 'ridge']) { src[k] = GE_N(t[k]) != null ? 'typed' : 'form'; g[k] = GE_N(t[k]) ?? d[k] ?? null; }
  if (src.ridge === 'form' && g.width != null && g.eave != null && geSlope(f.slope)) g.ridge = geR(g.eave + geSlope(f.slope) * geRun(g, mono));      // the slope of the form stays until a ridge is typed
  return { g, src, f, mono };
}
function geBad({ g, f, mono }) {
  const need = [['width', L('العرض', 'the width')], ['eave', L('ارتفاع الإيف', 'the eave height')], ['ridge', L('ارتفاع الريدج', 'the ridge height')], ['end', L('المسافة من محور أول فريم لبرة الجيرت', 'the distance from the first frame axis to the outside of the girt')], ['length', L('الطول', 'the length')]].filter(([k]) => g[k] == null || g[k] === '');
  if (need.length) return `${L('ناقص', 'Missing')}: ${need.map(x => x[1]).join(L('، ', ', '))}`;
  if (![g.width, g.length, g.eave].every(v => v > 0) || g.gd < 0 || g.pd < 0 || g.end < 0 || g.gd > 600 || g.pd > 600) return L('فيه رقم مش منطقي', 'One of the numbers cannot be right');
  if (g.ridge <= g.eave) return L('الريدج لازم يكون أعلى من الإيف', 'The ridge must be higher than the eave');
  const x = geToSteel(g, mono); if (x.slope > 1 || x.slope < 0.02) return `${L('الميل طالع', 'The slope comes out as')} ${x.slopeText}، ${L('وده بره الحدود المقبولة من 1:50 لحد 1:1. راجع الإيف والريدج.', 'outside 1:50 to 1:1. Check the eave and the ridge.')}`;
  if (!(x.span > 0 && x.eave > 0 && x.length > 0)) return L('الأبعاد بعد خصم الجيرت والمدادة طالعة صفر أو أقل', 'Nothing is left after the girts and purlins are taken off');
  if (g.clear != null && !(g.clear > 0 && g.clear < g.eave)) return L('الكلير هايت لازم يكون أقل من الإيف', 'The clear height must be less than the eave height');
  const b = geBays(f.bays); if (b.sum != null && Math.abs(b.sum - x.length) > 0.002) return `${L('مجموع الباكيات في الفورم', 'The bays on the form add up to')} ${b.sum} m، ${L('والمفروض', 'and should be')} ${x.length} m`;
  return '';
}
const geKey = (g, f) => stKey({ ...Object.fromEntries(GE_KEYS.map(k => [k, g[k] ?? null])), roof: f.roof_type || '' });
const geSame = (f, x) => [['span', x.span], ['eave', x.eave], ['length', x.length]].every(([k, v]) => Math.abs((GE_N(f[k]) ?? -1) - v) < 0.0006) && Math.abs((geSlope(f.slope) ?? -1) - x.slope) < 1e-5;
// empty = confirmed, and the form still says the same
function geStop(root, ctx) {
  const v = geValues(root, ctx), ok = geOf(ctx).ok; if (geSkip(root, v.f)) return ''; const bad = geBad(v); if (bad) return `${L('كمّل جيومتري المبنى الأول', 'Complete the building geometry first')}. ${bad}.`;
  if (!ok) return L('أكّد جيومتري المبنى الأول من الكارت اللي فوق.', 'Confirm the building geometry first, on the card above.');
  if (ok.key !== geKey(v.g, v.f) || !geSame(v.f, geToSteel(v.g, v.mono))) return L('الأبعاد اتغيرت بعد التأكيد. أكّد الجيومتري تاني من الكارت اللي فوق.', 'The dimensions changed after they were confirmed. Confirm the geometry again on the card above.');
  return '';
}

// an emptied clear height stays empty; another emptied box goes back to what the form says
function geSet(ctx, patch) { const cur = ctx.est(), geo = { ...geOf(ctx), ...patch }; for (const k of Object.keys(geo)) if (geo[k] == null || (geo[k] === '' && k !== 'clear')) delete geo[k]; cur.inputs = { ...(cur.inputs || {}), _rframe: { ...(cur.inputs?._rframe || {}), geo } }; ctx.markDirty(); }
function geConfirm(root, ctx) {
  const v = geValues(root, ctx), bad = geBad(v); if (bad) return toast(bad, true); const { g, f, mono } = v, x = geToSteel(g, mono);
  const put = (k, t) => { const i = $(`#rf-form [data-rf="${k}"]`, root); if (i && i.value !== String(t)) { i.value = t; i.dispatchEvent(new Event('change', { bubbles: true })); } };
  put('span', x.span); put('eave', x.eave); put('length', x.length); if (Math.abs((geSlope(f.slope) ?? -1) - x.slope) > 1e-5) put('slope', x.slopeText);
  const cur = ctx.est(), R = cur.inputs?._rframe || {}, { clear: _c, ...lim } = R.st_depth || {}, clear = g.clear == null ? null : geR(g.clear - g.level / 1000);      // the station measures from the column base
  cur.inputs = { ...cur.inputs, _rframe: { ...R, fields: { ...(R.fields || {}), ...rfFields($('#rf-form', root)) }, st_depth: clear == null ? lim : { ...lim, clear: String(clear) } } };
  geSet(ctx, { ...Object.fromEntries(GE_KEYS.map(k => [k, g[k]])), ok: { by: ME()?.full_name || '', at: new Date().toISOString(), key: geKey(g, f), steel: x, from: { girt: g.girt, height: 'FFL', axis: 'outer column flange', column_base: 'top of base plate', steel_line: 'outer column flange / top of rafter' } } });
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
  const W = 560, y0 = 190, x1 = 90, x2 = W - 90, i = open ? 0 : 12, top = 88, ry = 52, flip = mono && /^r/i.test(low || ''), a = mono ? (flip ? ry : top) : top, b = mono ? (flip ? top : ry) : top;
  const roof = (p, q, dy) => mono ? `${p},${a + dy} ${q},${b + dy}` : `${p},${a + dy} ${W / 2},${ry + dy} ${q},${b + dy}`, t = (x, y, s, an = 'middle') => `<text x="${x}" y="${y}" text-anchor="${an}" font-size="12" fill="currentColor">${esc(s)}</text>`, m = v => (v == null ? '?' : Number(v).toFixed(3).replace(/0$/, '') + ' m');
  const ex = flip ? x2 : x1, sg = flip ? 1 : -1, rx = mono ? (flip ? x1 : x2) : W / 2;
  return `<svg viewBox="0 0 ${W} 240" role="img" aria-label="${L('قطاع في المبنى بالأبعاد الخارجية', 'Section through the building with the outside dimensions')}" style="width:100%;max-width:560px;display:block;margin:8px auto;direction:ltr">
    <polyline points="${x1},${y0} ${roof(x1, x2, 0)} ${x2},${y0}" fill="none" stroke="#8a94a3" stroke-width="2"/><polyline points="${x1 + i},${y0} ${roof(x1 + i, x2 - i, 13)} ${x2 - i},${y0}" fill="none" stroke="#1f6feb" stroke-width="3"/>
    <line x1="40" x2="${W - 40}" y1="${y0}" y2="${y0}" stroke="currentColor"/>${t(W - 38, y0 - 5, 'FFL', 'end')}
    <path d="M${x1} ${y0 + 8}V${y0 + 26}M${x2} ${y0 + 8}V${y0 + 26}M${x1} ${y0 + 20}H${x2}" stroke="currentColor" fill="none"/>${t(W / 2, y0 + 38, `${open ? 'OUT TO OUT OF COLUMN' : 'OUT TO OUT OF GIRT'}  ${m(g.width)}`)}
    <path d="M${ex + sg * 6} ${top}h${sg * 26}m${-sg * 6} 0V${y0}" stroke="currentColor" fill="none"/>${t(ex + sg * 34, 140, 'EAVE', flip ? 'start' : 'end')}${t(ex + sg * 34, 155, m(g.eave), flip ? 'start' : 'end')}
    <path d="M${rx} ${ry - 4}v-16" stroke="currentColor" stroke-dasharray="3 3"/>${t(mono ? rx + sg * -4 : rx, 26, `${mono ? 'HIGH EAVE' : 'RIDGE'} ${m(g.ridge)}`, mono ? (flip ? 'start' : 'end') : 'middle')}
    ${g.clear == null ? '' : `<path d="M${flip ? x2 - 60 : x1 + 60} 118V${y0}" stroke="#2f9e44"/>${t(flip ? x2 - 68 : x1 + 68, 160, `CLEAR ${m(g.clear)}`, flip ? 'end' : 'start')}`}</svg>`;
}

function geDraw(root, all) {
  const g0 = root._so, form = $('#rf-form', root); if (!g0?.box.isConnected || !form || !$('[data-rf]', form)) return; const { ctx } = g0; let el = $('#ge-box');
  if (el && el._root !== root) { el.remove(); el = null; } if (!el) { el = document.createElement('div'); el.id = 'ge-box'; el.className = 'panel wide'; el._root = root; g0.box.before(el); all = true; }
  const v = geValues(root, ctx), { g, src, f, mono } = v, skip = geSkip(root, f), open = geOpen(f), ro = ctx.ed ? '' : 'disabled', T = `<h4>${L('جيومتري المبنى', 'Building geometry')} <span id="ge-pill" style="float:inline-end"></span></h4>`;
  if (skip) { el._full = false; el.innerHTML = `${T}<div class="msg wait" id="ge-skip">${esc(skip)}</div>`; return; }
  if (all || !el._full || el._mono !== mono || el._open !== open) {
    el._full = true; el._mono = mono; el._open = open; const box = (k, t, u) => `<div class="field"><label for="ge-${k}">${t}${u ? ` (${u})` : ''}</label><input id="ge-${k}" data-ge="${k}" type="number" step="any" inputmode="decimal" ${ro}><div class="muted" data-gs="${k}" style="font-size:12px"></div></div>`, grid = h => `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;margin-top:8px">${h}</div>`;
    el.innerHTML = `${T}<div>${L('الأبعاد الخارجية هي المرجع الثابت. راجعها وأكّدها قبل ما STAAD يصمم، والبرنامج بيحسب منها خط الحديد.', 'The outside dimensions are the fixed reference. Check and confirm them before STAAD designs; the program works out the steel line from them.')}</div><div id="ge-sk"></div>
      ${grid(box('width', open ? L('العرض من برة العمود لبرة العمود', 'Width, out to out of columns') : L('العرض من برة الجيرت لبرة الجيرت', 'Width, out of girt to out of girt'), 'm') + box('length', open ? L('الطول من برة أول فريم لبرة آخر فريم', 'Length, out to out of end frames') : L('الطول من برة الجيرت لبرة الجيرت', 'Length, out of girt to out of girt'), 'm') + box('eave', mono ? L('الإيف الواطي، لبرة المدادة', 'Low eave, outside of purlin') : L('ارتفاع الإيف، لبرة المدادة', 'Eave height, outside of purlin'), 'm') + box('ridge', mono ? L('الإيف العالي، لبرة المدادة', 'High eave, outside of purlin') : L('ارتفاع الريدج، لبرة المدادة', 'Ridge height, outside of purlin'), 'm') + box('clear', L('الكلير هايت عند الركبة، لو مطلوب', 'Clear height under the rafter at the knee, if required'), 'm'))}
      ${grid((open ? '' : box('gd', L('عمق الجيرت (برة فلانشة العمود)', 'Girt depth (outside the column flange)'), 'mm')) + box('pd', L('عمق المدادة', 'Purlin depth'), 'mm') + box('end', open ? L('من محور أول فريم لبرة الفريم', 'First frame axis to the outside of the frame') : L('من محور أول فريم لبرة جيرت الإند وول', 'First frame axis to the outside of the end wall girt'), 'mm') + box('level', L('منسوب وش البيز بليت من فوق', 'Level of the top of the base plate'), 'mm'))}
      <div class="muted" id="ge-rec" style="margin-top:6px">${L('الأكس على البيز بليت: على وش العمود من برة، في كل الفريمات.', 'Axis on the base plate: the outer face of the column, in every frame.')} <span id="ge-ax"></span></div>
      <div class="muted" style="margin-top:6px">${L('كل الارتفاعات من الـ FFL ±0.00.', 'All heights are from FFL ±0.00.')}</div><div id="ge-cl"></div><div id="ge-out"></div>${ctx.ed ? `<div style="margin-top:10px"><button class="btn green" id="ge-ok">✔ ${L('أكّد الجيومتري', 'Confirm the geometry')}</button></div>` : ''}`;
    $$('[data-ge]', el).forEach(i => { i[i.tagName === 'SELECT' ? 'onchange' : 'oninput'] = () => { geSet(ctx, { [i.dataset.ge]: i.value.trim() }); geDraw(root); soDraw(root); }; });
    const b = $('#ge-ok', el); if (b) b.onclick = () => geConfirm(root, ctx);
  }
  const typed = geOf(ctx); for (const i of $$('[data-ge]', el)) { const k = i.dataset.ge; if (i !== document.activeElement || all) i.value = g[k] ?? typed[k] ?? ''; }
  const SAY = { form: L('محسوب من الفورم', 'worked out from the form'), design: L('من آخر تصميم', 'from the last design'), assumed: L('مفترض، وبيتراجع بعد التصميم', 'assumed, checked after the design') };
  for (const s of $$('[data-gs]', el)) { const k = s.dataset.gs; s.textContent = g[k] == null ? '' : SAY[src[k]] || ''; }

  $('#ge-sk', el).innerHTML = geSketch(g, mono, f.low_side, open);
  const bad = geBad(v), x = bad ? null : geToSteel(g, mono), stop = geStop(root, ctx), ok = typed.ok, b = geBays(f.bays); $('#ge-pill', el).innerHTML = stop ? `<span class="pill out">${L('محتاج تأكيد', 'Needs confirming')}</span>` : `<span class="pill in">${L('متأكد', 'Confirmed')} · ${esc(ok.by || '')} · <bdi dir="ltr">${esc(String(ok.at).slice(0, 10))}</bdi></span>`;
  $('#ge-ax', el).innerHTML = x ? `${L('المسافة بين أول وآخر أكس', 'First to last axis')}: ${geM(x.span)}` : '';
  const cl = x ? geClear(g, x, root._geJob, mono) : null, low = cl != null && g.clear != null && cl < g.clear - 0.0005;
  $('#ge-cl', el).innerHTML = cl == null ? '' : `<div class="${low ? 'msg wait' : 'muted'}" id="ge-knee">${L('الكلير هايت عند الركبة بأعماق آخر تصميم من RAFCO-Frame، قبل STAAD', 'Clear height at the knee with the depths of the last RAFCO-Frame design, before STAAD')}: ${geM(cl)}${low ? `. ${L('أقل من المطلوب', 'Less than required')} (${geM(g.clear)})` : ''}</div>`;
  $('#ge-out', el).innerHTML = bad ? `<div class="msg wait" id="ge-bad">${esc(bad)}</div>` : `<div class="msg ${stop ? 'wait' : 'ok'}" id="ge-steel">${stop ? L('لما تأكّد، ده اللي هيتكتب في فورم RAFCO-Frame (خط الحديد)', 'When you confirm, this goes on the RAFCO-Frame form (steel line)') : L('المكتوب في فورم RAFCO-Frame (خط الحديد)', 'On the RAFCO-Frame form (steel line)')}: ${L('البحر', 'span')} ${geM(x.span)} · ${L('الإيف', 'eave')} ${geM(x.eave)} · ${L('الميل', 'slope')} <bdi dir="ltr">${esc(x.slopeText)}</bdi> · ${L('الطول بين أول وآخر فريم', 'first to last frame')} ${geM(x.length)}${b.n && b.sum == null ? ` (${esc(b.n)} ${L('باكيات', 'bays')} × ${geM(x.length / b.n)})` : ''}</div>
    ${g.level && ['crane', 'mezzanine', 'openings'].some(k => k === 'openings' ? (ctx.est().inputs?._rframe?.openings || []).length : k === 'crane' ? /^y/i.test(f.crane || '') : syMezz(f)) ? `<div class="msg wait" id="ge-lv">${L('منسوب وش البيز بليت مش صفر: مناسيب الكرين والميزانين والفتحات في الفورم بتتحسب من أسفل العمود مش من الـ FFL. راجعها.', 'The base plate is not at zero: crane, mezzanine and opening levels on the form count from the column base, not from FFL. Check them.')}</div>` : ''}`;
  const ge = $('#ge-ok', el); if (ge) ge.style.display = !bad && !stop ? 'none' : '', ge.disabled = !!bad;
}

// RAFCO-Frame chooses the girts and purlins itself. Another depth than the confirmed one means that the outside is no longer where it was confirmed
function geMoved(ctx, j) {
  const t = geOf(ctx), now = geParts(j?.result?.summary, t.girt === 'none'), out = []; if (!t.ok) return null;
  if (t.girt !== 'none' && now.gd != null && Math.abs(now.gd - t.gd) > 0.5) out.push([L('الجيرت', 'girt'), t.gd, now.gd]); if (now.pd != null && Math.abs(now.pd - t.pd) > 0.5) out.push([L('المدادة', 'purlin'), t.pd, now.pd]); if (now.end != null && Math.abs(now.end - t.end) > 0.5) out.push([L('المسافة من محور أول فريم لبرة الإند وول', 'the distance from the first frame axis to the outside of the end wall'), t.end, now.end]);
  return out.length ? { now, text: `${L('RAFCO-Frame طلّع مقاس غير اللي الجيومتري اتأكدت عليه', 'RAFCO-Frame came out with another size than the geometry was confirmed with')}: ${out.map(([n, a, b]) => `${n} ${b} mm ${L('بدل', 'instead of')} ${a} mm`).join(L('، ', ', '))}. ${L('الأبعاد الخارجية كده هتتحرك.', 'The outside dimensions would move.')}` } : null;
}
{ const base = soStop; soStop = function (root, st) { return base(root, st) || (root._so?.ctx.ed ? geStop(root, root._so.ctx) : ''); }; }
{ const base = soDraw; soDraw = function (root) { geDraw(root); base(root); const c = $('#sy-clear'), g = root._so; if (c && g && !geSkip(root, geForm(root))) { c.readOnly = true; c.title = L('بيتكتب من كارت الجيومتري', 'Comes from the geometry card'); c.value = g.ctx.est().inputs?._rframe?.st_depth?.clear ?? ''; } }; }
// not sent by itself with depths that move the outside. The engineer can still send it on purpose
{ const base = soSend; soSend = async function (root, ctx, j, a) { const m = geSkip(root, geForm(root)) ? null : geMoved(ctx, j); return m ? `${m.text} ${L('ما اتبعتش لـ STAAD. خد المقاس الجديد من كارت الجيومتري وصمّم تاني.', 'It was not sent to STAAD. Take the new size on the geometry card and design again.')}` : base(root, ctx, j, a); }; }
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    root._geJob = j; await base(box, root, ctx, j); if (!root.isConnected || !root._so) return; geDraw(root); $('#ge-mv')?.remove(); const el = $('#ge-box'), m = el && !$('#ge-skip', el) && geMoved(ctx, j); if (!m) return;
    const d = document.createElement('div'); d.className = 'msg err'; d.id = 'ge-mv'; d.innerHTML = `${esc(m.text)}${ctx.ed ? ` <button class="btn sm" id="ge-take">${L('خد المقاس الجديد وثبّت الأبعاد الخارجية', 'Take the new size and keep the outside dimensions')}</button>` : ''}`; el.append(d);
    const b = $('#ge-take', d); if (b) b.onclick = () => { d.remove(); geSet(ctx, { ...(m.now.gd != null ? { gd: m.now.gd } : {}), ...(m.now.pd != null ? { pd: m.now.pd } : {}), ...(m.now.end != null ? { end: m.now.end } : {}) }); geDraw(root, true); soDraw(root); };
  }; }
