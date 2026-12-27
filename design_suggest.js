/* RAFCO ERP — when RAFCO-Frame comes out with another purlin or girt depth than the confirmed one, the screen offers ways to go on instead of only stopping (Amro, 27 Dec 2026).
   1. Keep the confirmed depth: RAFCO-Frame looks for the widest spacing at which it chooses that depth itself. Nothing changes until the engineer accepts what it found.
   2. Take RAFCO-Frame's depth and keep the outside dimensions (design_geometry.js).
   3. Send the model as it is (design_one_button.js).
   Every try is a full RAFCO-Frame run, so it starts on a press. The one that is accepted goes to STAAD as it is: RAFCO-Frame does not run again.
   The tries are kept with the building (_rframe.sg), so a screen that was closed goes on where it was. No SQL. Loaded after design_one_button.js. */
'use strict';
const SG_STEP = 0.1, SG_MIN = 1, SG_MAX = 5, SG_MS = 4000;
const sgMm = v => `<bdi dir="ltr">${esc(v)} mm</bdi>`, sgM = v => `<bdi dir="ltr">${esc(v)} m</bdi>`;
const SG_POST = new Map();                                                // a screen that is drawn again waits for the same request, so a step is sent once
const sgState = (ctx, j) => { const s = ctx.est().inputs?._rframe?.sg; return s && String(s.job) === String(j.id) ? s : null; };
const sgKeep = (ctx, s) => { const cur = ctx.est(), { sg: _s, ...R } = cur.inputs?._rframe || {}; cur.inputs = { ...(cur.inputs || {}), _rframe: s ? { ...R, sg: s } : R }; ctx.markDirty(); };
/** what a closer spacing can bring back: [{ key, name, want, now, from, sec }], and how many steps there are. Empty when the depth came out smaller, or another size moved too */
function sgPlan(ctx, j, fields) {
  const t = geOf(ctx), s = j.result?.summary, now = geParts(s, t.girt === 'none'), out = [];
  const add = (key, name, want, got, sec) => { if (got == null || Math.abs(got - want) <= 0.5) return true; const from = Number(fields[key] || rfDef(key)?.default); if (got < want || !(from > SG_MIN)) return false; out.push({ key, name, want, now: got, from, sec }); return true; };
  if (!add('purlin_sp', L('المدادات', 'purlins'), t.pd, now.pd, 'Roof purlin')) return { list: [], n: 0 };
  if (t.girt !== 'none' && !add('girt_sp', L('الجيرتات', 'girts'), t.gd, now.gd, 'Wall girt')) return { list: [], n: 0 };
  const n = out.length ? Math.min(SG_MAX, ...out.map(x => Math.floor((x.from - SG_MIN) / SG_STEP + 1e-6))) : 0; return { list: n ? out : [], n };
}
const sgAt = (p, i) => Object.fromEntries(p.list.map(x => [x.key, +(x.from - i * SG_STEP).toFixed(3)]));
/** the next step to try, halving what is left; 0 = finished. ok[i] is true or false for a step that was tried */
function sgNext(n, ok) { let lo = 0, hi = n + 1; for (let i = 1; i <= n; i++) { if (ok[i] === false) lo = Math.max(lo, i); if (ok[i] === true) hi = Math.min(hi, i); } return hi - lo > 1 ? Math.floor((lo + hi) / 2) : 0; }
const sgBest = ok => Math.min(...Object.keys(ok).filter(i => ok[i]).map(Number), Infinity);
// lines that carry axial force can have another depth than the rest; they are named, because they do not lie flush with it
const sgOdd = (s, want) => (s?.quantities || []).filter(q => /purlin|eave|roof strut/i.test(q.item || '') && geDepth(q.section) != null && Math.abs(geDepth(q.section) - want) > 0.5).map(q => `${q.item}: ${String(q.section).split(' ')[0]}`);

async function sgRun(ctx, j, fields, p, i) {
  const off = String(j.id).match(/^off:(\d+)$/); let opt = {};
  if (off) { const { data, error } = await S.sb.from('rf_jobs').select('options').eq('id', Number(off[1])).maybeSingle(); if (error) throw error; opt = data?.options || {}; }
  else { const o = ctx.est().inputs?._rframe?.openings; if (o?.length) opt = { openings: o }; }
  if (opt.editor) throw new Error(L('التصميم ده على قطاعات متثبتة، فمينفعش ندوّر له على مسافة تانية.', 'This design is on fixed sections, so another spacing cannot be looked for.'));
  const res = await rfPost('/jobs', { fields: { ...fields, ...sgAt(p, i) }, options: { ...opt, drawings: false, calcnote: false, model3d: false, ifc: false, shop: false, staad: true, staad_code: '2016', ...(rfHas('1.0.9') ? { folder: 'design' } : {}) } }); return res.id;
}
function sgAccept(root, ctx, x, set) {
  const form = $('#rf-form', root); for (const [k, v] of Object.entries(set)) { const i = $(`[data-rf="${k}"]`, form); if (!i) throw new Error(L('خانة المسافة مش موجودة في الفورم', 'The spacing box is not on the form')); i.value = v; }
  const cur = ctx.est(), { st_prev: _p, st_auto: _a, sg: _s, ...R } = cur.inputs?._rframe || {}, f = rfFields(form);
  cur.inputs = { ...(cur.inputs || {}), _rframe: { ...R, job: x.id, fields: f, job_fields: { id: x.id, fields: f }, summary: x.result.summary, st_shape: { job: x.id, shape: soShape(root, ctx) }, at: new Date().toISOString() } }; ctx.markDirty();
  return soStart(root, ctx);
}

async function sgPanel(box, root, ctx, j) {
  const go = $('#st-go', box), m = geMoved(ctx, j), form = $('#rf-form', root), fields = rfFields(form), same = !soDiff(fields, crSeat(stFields(ctx, j))).length && !soMoved(root, ctx, j);
  const p = same && !geBlds(root).length ? sgPlan(ctx, j, fields) : { list: [], n: 0 }, el = document.createElement('div'); el.id = 'sg-box'; el.className = 'msg wait'; $('.panel > h4', box).insertAdjacentElement('afterend', el); $('#so-why', box)?.remove(); $('#ge-mv')?.remove();
  const now = p.list.map(x => `${x.name} ${sgMm(x.now)}`).join(L(' و', ' and ')), want = p.list.map(x => `${x.name} ${sgMm(x.want)}`).join(L(' و', ' and '));
  const row = (id, title, text, btn, main) => `<div class="sg-r" style="margin-top:12px"><b>${title}</b><div>${text}</div><button class="btn sm ${main ? '' : 'ghost'}" id="${id}" style="margin-top:6px">${btn}</button></div>`;
  el.innerHTML = `<div>${esc(m.text)}</div><div style="margin-top:6px"><b>${L('اختار تكمّل إزاي:', 'Choose how to go on:')}</b></div>
    ${p.n ? `<div class="sg-r" style="margin-top:12px"><b>${L('سيب المقاس زي ما أكدته', 'Keep the confirmed size')}: ${want}</b><div id="sg-find"></div></div>` : ''}
    ${row('sg-take', L('خد مقاس RAFCO-Frame', 'Take RAFCO-Frame’s size') + (now ? `: ${now}` : ''), L('الأبعاد الخارجية تفضل ثابتة وخط الحديد هو اللي يتحرك. بعدها أكّد الجيومتري وصمّم تاني.', 'The outside dimensions stay and the steel line moves. Then confirm the geometry and design again.'), L('خد المقاس الجديد', 'Take the new size'))}
    ${row('sg-send', L('ابعته لـ STAAD زي ما هو', 'Send it to STAAD as it is'), L('الأبعاد الخارجية هتتحرك عن اللي أكدته.', 'The outside dimensions move from what you confirmed.'), L('ابعته زي ما هو', 'Send it as it is'))}`;
  go.style.display = 'none'; $('#sg-send', el).onclick = () => { $$('button', el).forEach(b => { b.disabled = true; }); go.click(); };
  $('#sg-take', el).onclick = () => { sgKeep(ctx, null); el.remove(); geHold(root, ctx, 0); geSet(ctx, Object.fromEntries(['gd', 'pd', 'end'].filter(k => m.now[k] != null).map(k => [k, m.now[k]]))); geWrite(root, ctx); geDraw(root, true); soDraw(root); $('#ge-box')?.scrollIntoView({ behavior: 'smooth' }); };
  const f = $('#sg-find', el); if (!f) return;
  const names = i => { const a = sgAt(p, i); return p.list.map(x => `${x.name} ${L('كل', 'every')} ${sgM(a[x.key])}`).join(L(' و', ' and ')); };
  const offer = (say = '') => { f.innerHTML = `${say}${L('RAFCO-Frame يقرّب المسافة ويدوّر على أوسع مسافة يختار عندها المقاس ده بنفسه', 'RAFCO-Frame closes the spacing and looks for the widest one at which it chooses this size itself')} (${L('دلوقتي', 'now')} ${p.list.map(x => sgM(x.from)).join(' / ')}${L('، ومش أقل من', ', not below')} ${sgM(Object.values(sgAt(p, p.n))[0])}). ${L('كل تجربة تصميم كامل وبتاخد وقتها، ومفيش حاجة بتتغير غير لما توافق.', 'Every try is a full design and takes its time. Nothing changes until you accept.')}<br><button class="btn sm" id="sg-go" style="margin-top:6px">${L('دوّر على مسافة تنفع', 'Look for a spacing that works')}</button>`; $('#sg-go', f).onclick = () => { sgKeep(ctx, { job: j.id, tries: {} }); loop().catch(stop); }; };
  const stop = e => { if (el.isConnected) { sgKeep(ctx, null); offer(`<div class="msg err">${esc(stWords(e))}</div>`); } };
  const loop = async () => {
    const ok = {}, done = {}, was = j.result?.summary, end = () => !el.isConnected || !sgState(ctx, j);
    for (;;) {
      const i = sgNext(p.n, ok); if (!i) break; const s = sgState(ctx, j); if (!s) return; let id = s.tries[i];
      f.innerHTML = `${L('RAFCO-Frame بيجرّب', 'RAFCO-Frame is trying')} ${names(i)}…<div class="muted" id="sg-w"></div><button class="btn ghost sm" id="sg-x" style="margin-top:6px">${L('وقّف البحث', 'Stop looking')}</button>`; $('#sg-x', f).onclick = () => { sgKeep(ctx, null); offer(); };
      if (!id) { const key = `${j.id}|${i}`; if (!SG_POST.has(key)) SG_POST.set(key, sgRun(ctx, j, fields, p, i).finally(() => SG_POST.delete(key))); id = await SG_POST.get(key); const c = sgState(ctx, j); if (!c) return; sgKeep(ctx, { ...c, tries: { ...c.tries, [i]: id } }); }
      let x; for (;;) { if (end()) return; try { x = await rfGet('/jobs/' + id); } catch (e) { if (!stNet(e)) throw e; } if (end()) return; if (x && ['done', 'error'].includes(x.status)) break; const w = $('#sg-w', f); if (w) w.textContent = x?.status === 'queued' ? (x.log || []).slice(-1)[0] || '' : ''; await new Promise(r => setTimeout(r, SG_MS)); }
      if (x.status === 'error') throw new Error(`RAFCO-Frame: ${x.error || ''}`);
      done[i] = x; ok[i] = !geMoved(ctx, x) && !(was?.ok && !x.result?.summary?.ok);
    }
    const b = sgBest(ok); if (!isFinite(b)) { f.innerHTML = `<div id="sg-none">${L('RAFCO-Frame ما لقاش مسافة تنفع مع المقاس ده لحد', 'RAFCO-Frame found no spacing that works with this size, down to')} ${names(p.n)}. ${L('اختار واحد من الاتنين اللي تحت.', 'Choose one of the two below.')}</div>`; return; }
    const x = done[b], s = x.result.summary, a = Number(was?.total_kg), k = Number(s.total_kg), d = Math.round(k - a), odd = p.list.some(q => q.key === 'purlin_sp') ? sgOdd(s, geOf(ctx).pd) : [];
    f.innerHTML = `<div id="sg-hit">${L('الاقتراح', 'Suggestion')}: <b>${names(b)}</b>، ${p.list.map(q => `<bdi dir="ltr">${esc(s.secondary?.[q.sec] || '')}</bdi>`).join(' / ')}.${a > 0 && k > 0 ? ` ${L('وزن المبنى', 'Building weight')} <bdi dir="ltr">${esc(fmt(Math.round(k)))} kg (${d > 0 ? '+' : ''}${esc(fmt(d))})</bdi>.` : ''}
      ${odd.length ? `<div id="sg-odd">⚠ ${L('خطوط عمقها لسه مختلف عن المدادات، راجعها', 'Lines whose depth still differs from the purlins, check them')}: <bdi dir="ltr">${odd.map(esc).join('; ')}</bdi></div>` : ''}</div><button class="btn sm" id="sg-yes" style="margin-top:6px">${L('موافق، طبّقه وابعته لـ STAAD', 'Accept, apply it and send to STAAD')}</button>`;
    $('#sg-yes', f).onclick = async e => { e.target.disabled = true; try { await sgAccept(root, ctx, x, sgAt(p, b)); } catch (err) { e.target.disabled = false; fail(err); } };
  };
  if (sgState(ctx, j)) loop().catch(stop); else offer();
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!box.isConnected || !ctx.design || !ctx.ed || !root._so || $('#sg-box', box)) return;
    if ($('#st-go', box)?.dataset.moved && $('.panel > h4', box)) await sgPanel(box, root, ctx, j);
  }; }
