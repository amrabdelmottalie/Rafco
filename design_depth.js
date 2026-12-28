/* RAFCO ERP — the purlin and girt depth of the geometry card goes to RAFCO-Frame (Amro, 27 Dec 2026: 200 mm purlins, right from the first run).
   RAFCO-Frame 1.0.11.16 lists purlin_depth and girt_depth in /fields; with an older engine nothing here acts. A confirmed depth that is on its list is held: RAFCO-Frame then chooses the thickness only.
   Another depth, or an open building's girts, stays AUTO. The depth is typed once, on the card, so its boxes on the form are out of sight while the card is in use.
   A design made before with AUTO is not touched: its card offers to hold the depth. When nothing passes at the held depth, RAFCO-Frame says so and the engineer chooses. No SQL. Loaded after design_suggest.js. */
'use strict';
const DP_KEYS = [['purlin_depth', 'pd', L('المدادات', 'purlins')], ['girt_depth', 'gd', L('الجيرتات', 'girts')]];
const dpList = k => String(rfDef(k)?.kind || '').replace(/^l:/, '').split(',').map(x => x.trim());
const dpOn = () => DP_KEYS.some(([k]) => rfDef(k));
/** the value of a depth box for the confirmed geometry t */
const dpWant = (k, g, t) => (g === 'gd' && t.girt === 'none' ? 'AUTO' : dpList(k).includes(String(Number(t[g]))) ? String(Number(t[g])) : 'AUTO');
function dpWrite(root, ctx, auto) {
  if (!dpOn() || geNo(root)) return; const t = geOf(ctx);
  for (const b of geAll(root)) for (const [k, g] of DP_KEYS) { const i = rfDef(k) && geBox(root, b, k), v = auto ? 'AUTO' : dpWant(k, g, t); if (i && i.value !== v) { i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); } }
  geSave(root, ctx);
}
// before the confirmation is stored, so that the values kept with it are the ones that are sent
{ const base = geConfirm; geConfirm = function (root, ctx) { const at = geOf(ctx).ok?.at; base(root, ctx); if (geOf(ctx).ok && geOf(ctx).ok.at !== at) { dpWrite(root, ctx); soDraw(root); } }; }
{ const base = geDraw; geDraw = function (root, ...a) { const r = base(root, ...a); if (dpOn()) { const hide = !geNo(root); for (const b of geAll(root)) for (const [k] of DP_KEYS) { const d = geBox(root, b, k)?.closest('.ef'); if (d) d.style.display = hide ? 'none' : ''; } } return r; }; }
/** what a held design was tried on: a depth that did not pass is not offered again until the geometry or a value of the form changes */
const dpTry = (ctx, j) => { const f = { ...(stFields(ctx, j) || {}) }, t = geOf(ctx); for (const [k] of DP_KEYS) delete f[k]; return stKey({ f, pd: t.pd, gd: t.gd }); };
/** the depths that the design j was held to */
const dpHeld = (ctx, j) => { const f = stFields(ctx, j) || {}; return DP_KEYS.filter(([k]) => /^\d+$/.test(String(f[k] ?? ''))).map(([k, , name]) => ({ k, name, mm: Number(f[k]) })); };
const dpWarn = j => (Array.isArray(j?.result?.summary?.warnings) ? j.result.summary.warnings : []).map(w => (typeof w === 'string' ? w : w?.text || '')).filter(w => /purlin|girt/i.test(w));
{ const base = sgPanel; sgPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); const el = $('#sg-box', box), m = geMoved(ctx, j), t = geOf(ctx); if (!el || !m || !dpOn() || $('#dp-hold', el)) return;
    const w = DP_KEYS.filter(([k, g]) => rfDef(k) && m.now[g] != null && Math.abs(m.now[g] - t[g]) > 0.5 && dpWant(k, g, t) !== 'AUTO'); if (!w.length || dpHeld(ctx, j).length || ctx.est().inputs?._rframe?.dp_no === dpTry(ctx, j)) return;
    const x = document.createElement('div'); x.className = 'sg-r'; x.style.marginTop = '12px';
    x.innerHTML = `<b>${L('ثبّت العمق اللي أكدته', 'Hold the confirmed depth')}: ${w.map(([, g, n]) => `${n} ${sgMm(t[g])}`).join(L(' و', ' and '))}</b><div>${L('المسافة تفضل زي ما هي، وRAFCO-Frame يختار التخانة بس ويصمّم تاني.', 'The spacing stays; RAFCO-Frame chooses the thickness only and designs again.')}</div><button class="btn sm" id="dp-hold" style="margin-top:6px">${L('ثبّت العمق وصمّم تاني', 'Hold the depth and design again')}</button>`;
    el.children[1].after(x); $('#sg-go', el)?.classList.add('ghost'); $('#dp-hold', x).onclick = () => { sgKeep(ctx, null); dpWrite(root, ctx); root._soTwice = null; soStart(root, ctx); };
  }; }
// nothing passes at the held depth: the design is not good, and the way on is the engineer's choice
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!box.isConnected || !ctx.ed || !root._so || !dpOn() || j?.status !== 'done' || dqPass(j.result?.summary) !== false) return; const held = dpHeld(ctx, j), w = dpWarn(j), p = $('.panel > h4', box); if (!held.length || !w.length || !p || $('#dp-no', box)) return;
    p.insertAdjacentHTML('afterend', `<div class="msg err" id="dp-no"><b>${L('العمق المتثبت ما نفعش', 'The held depth does not pass')}: ${held.map(h => `${h.name} ${sgMm(h.mm)}`).join(L(' و', ' and '))}</b>${dqStops(j).length ? '<br>' : `<ul style="margin:4px 0 0">${w.slice(0, 4).map(x => `<li><bdi dir="ltr">${esc(x)}</bdi></li>`).join('')}</ul>`}${L('قرّب المسافة من الفورم وصمّم تاني، أو سيب RAFCO-Frame يختار العمق، وساعتها هيعرض عليك المقاس الجديد قبل ما يتبعت.', 'Make the spacing closer on the form and design again, or let RAFCO-Frame choose the depth; it then shows you the new size before anything is sent.')}<br><button class="btn sm" id="dp-auto" style="margin-top:6px">${L('سيب RAFCO-Frame يختار العمق', 'Let RAFCO-Frame choose the depth')}</button></div>`);
    $('#dp-auto', box).onclick = () => { const no = dpTry(ctx, j), cur = ctx.est(); cur.inputs = { ...cur.inputs, _rframe: { ...cur.inputs._rframe, dp_no: no } }; ctx.markDirty(); dpWrite(root, ctx, true); root._soTwice = null; soStart(root, ctx); };
  }; }
