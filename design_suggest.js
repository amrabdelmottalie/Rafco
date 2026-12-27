/* RAFCO ERP — when RAFCO-Frame comes out with another purlin or girt depth than the confirmed one, the screen offers ways to go on instead of only stopping (Amro, 27 Dec 2026).
   1. Keep the confirmed depth: RAFCO-Frame looks for the widest spacing at which it chooses that depth itself. Nothing changes until the engineer accepts what it found.
   2. Take RAFCO-Frame's depth and keep the outside dimensions (design_geometry.js).
   3. Send the model as it is (design_one_button.js).
   Every try is a full RAFCO-Frame run, so it starts on a press. The one that is accepted goes to STAAD as it is: RAFCO-Frame does not run again.
   Also, each with one press and nothing changed before it:
   - the form or the confirmed dimensions were changed after a design: what changed, and a way back to the values of the design or of the confirmation;
   - a run that STAAD could not analyse, or a design that cannot be drawn, made by an older version than the one that runs now: do it again on the present versions;
   - sections that STAAD has not checked: check them; a stair at an angle that is not drawn: the nearest one that is.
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
      done[i] = x; ok[i] = !geMoved(ctx, x) && !(dqPass(was) && !dqPass(x.result?.summary));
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

// ---------- back to the values of the design, or on with the new ones ----------
const sgName = k => { const f = rfDef(k); return f ? L(f.ar, f.en) : k; }, sgList = a => a.slice(0, 5).map(x => `${esc(x.t)}: <bdi dir="ltr">${esc(x.was)}</bdi> ${L('بقت', 'became')} <bdi dir="ltr">${esc(x.now)}</bdi>`).join(L('، ', ', ')) + (a.length > 5 ? '…' : '');
const sgShow = v => { const t = typeof v === 'object' ? '' : String(v ?? '').trim(); return !t || t.startsWith('[') ? L('(جدول أو فاضية)', '(table or empty)') : t; };
/** what the form says now against the design j, or null when nothing changed or the change is not one of values (another building beside it, an opening) */
function sgChanged(root, ctx, j) {
  const form = $('#rf-form', root); if (!ctx.ed || !form || !$('[data-rf]', form) || j?.status !== 'done') return null; const was = crSeat(stFields(ctx, j) || {}), now = rfFields(form);
  const d = soDiff(now, was).filter(k => $(`[data-rf="${k}"]`, form)); return d.length && !soMoved(root, ctx, j) ? d.map(k => ({ k, t: sgName(k), was: sgShow(was[k] ?? rfDef(k)?.default), now: sgShow(now[k] ?? rfDef(k)?.default) })) : null;
}
function sgBack(root, ctx, j) {
  const form = $('#rf-form', root), was = crSeat(stFields(ctx, j)), G = ctx.est().inputs?._rframe?.geo_was;
  for (const x of sgChanged(root, ctx, j) || []) { const i = $(`[data-rf="${x.k}"]`, form), v = was[x.k] ?? rfDef(x.k)?.default ?? ''; i.value = typeof v === 'object' ? JSON.stringify(v) : v; i.dispatchEvent(new Event('change', { bubbles: true })); }
  if (G?.ok?.steel && !geNo(root) && geSame(geForm(root), G.ok.steel)) sgGeoBack(root, ctx); else geSave(root, ctx);
  if (sgChanged(root, ctx, j)) toast(L('فيه خانات ما رجعتش، راجعها', 'Some boxes did not go back, check them'), true); else toast(L('رجعت بيانات التصميم', 'The values of the design are back'));
  return stPanel($('#st-box', root), root, ctx, j);
}
// ---------- the confirmed dimensions: kept whole at every confirmation, so that a change can be taken back ----------
const sgGeoList = () => [['width', L('العرض', 'Width')], ['length', L('الطول', 'Length')], ['eave', L('الإيف', 'Eave')], ['ridge', L('الريدج', 'Ridge')], ['gd', L('الجيرت', 'Girt')], ['pd', L('المدادة', 'Purlin')], ['end', L('محور أول فريم', 'First frame axis')], ['level', L('منسوب البيز بليت', 'Base plate level')]];
{ const base = geConfirm; geConfirm = function (root, ctx) {
    const at = geOf(ctx).ok?.at; base(root, ctx); const g = geOf(ctx); if (!g.ok || g.ok.at === at) return;
    const cur = ctx.est(); cur.inputs = { ...cur.inputs, _rframe: { ...cur.inputs._rframe, geo_was: structuredClone(g) } }; ctx.markDirty();
  }; }
function sgGeoBack(root, ctx) { const G = ctx.est().inputs?._rframe?.geo_was; if (!G) return; gePutGeo(ctx, structuredClone(G)); geWrite(root, ctx); geDraw(root, true); soDraw(root); }
{ const base = geDraw; geDraw = function (root, ...a) {
    const r = base(root, ...a), ctx = root._so?.ctx, el = $('#ge-out'); $('#sg-geo')?.remove(); const G = ctx?.ed && !geNo(root) ? ctx.est().inputs?._rframe?.geo_was : null; if (!el || !G || (G.n || 0) !== geBlds(root).length || !geStop(root, ctx)) return r;
    const { g } = geValues(root, ctx), d = sgGeoList().filter(([k]) => Math.abs(Number(g[k] ?? 0) - Number(G[k] ?? 0)) > 0.0005).map(([k, t]) => ({ t, was: G[k] ?? '—', now: g[k] ?? '—' }));
    el.insertAdjacentHTML('beforeend', `<div class="msg wait" id="sg-geo">${L('اتغير بعد التأكيد', 'Changed since the confirmation')}${d.length ? `: ${sgList(d)}` : ''}. ${L('لو التغيير مقصود، أكّد الجيومتري. لو لأ، ارجع.', 'If the change is meant, confirm the geometry. If not, go back.')}<br><button class="btn ghost sm" style="margin-top:6px">↺ ${L('رجّع الأبعاد اللي اتأكدت', 'Back to the confirmed dimensions')}</button></div>`);
    $('#sg-geo button').onclick = () => sgGeoBack(root, ctx); return r;
  }; }
{ const base = soDraw; soDraw = function (root) {
    base(root); const g = root._so, j = root._geJob; if (!g?.box.isConnected || !j) return; const d = sgChanged(root, g.ctx, j); if (!d) return;
    g.box.insertAdjacentHTML('beforeend', `<div class="muted" id="sg-chg" style="margin-top:8px">${L('اتغير عن آخر تصميم', 'Changed since the last design')}: ${sgList(d)}. ${L('الزرار اللي فوق هيصمّم بالجديد، أو', 'The button above designs with the new values, or')} <a class="link">↺ ${L('ارجع لبيانات التصميم', 'go back to the values of the design')}</a></div>`);
    $('#sg-chg a', g.box).onclick = () => { Promise.resolve(sgBack(root, g.ctx, j)).catch(fail); };
  }; }

// ---------- a run that stopped, made by versions that were replaced since ----------
const sgOldRf = j => !!j?.result?.version && !!RF_FV && !rfSameVer(j.result.version, RF_FV);
const sgAgain = (root, ctx, el, text) => { el.insertAdjacentHTML('beforeend', `<div class="sg-new" style="margin-top:8px">${text}<br><button class="btn sm" style="margin-top:6px">${L('صمّم تاني بالنسخ الحالية', 'Design again on the present versions')}</button></div>`); $('.sg-new button', el).onclick = () => { root._soTwice = null; soStart(root, ctx); root._so.box.scrollIntoView({ behavior: 'smooth' }); }; };
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); const w = box.isConnected && ctx.design && ctx.ed && root._so && $('#st-why', box); if (!w || $('.sg-new', w)) return; let row; try { row = await stLast(ctx); } catch (e) { return; }
    if (!w.isConnected || $('.sg-new', w) || row?.result?.status !== 'unstable') return; const st = root._so.st, a = sgOldRf(j) ? `RAFCO-Frame ${j.result.version} → ${RF_FV}` : '', b = st?.version && row.result.station_version && st.version !== row.result.station_version ? `STAAD ${row.result.station_version} → ${st.version}` : '';
    if (a || b) sgAgain(root, ctx, w, `<b>${L('الاقتراح', 'Suggestion')}:</b> ${L('البرامج اتحدثت بعد التشغيل ده', 'The programs were updated after this run')} (<bdi dir="ltr">${esc([a, b].filter(Boolean).join(', '))}</bdi>). ${L('الزرار ده بيعمل موديل جديد، مش نفس الملف القديم، ومش مضمون إن التحديث يحلها.', 'This makes a new model, not the same old file; the update may or may not solve it.')}`);
  }; }

// a file that did not come: the design made no STAAD model, or STAAD finished a design without its final model
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); const p = box.isConnected && ctx.design && ctx.ed && root._so && $('.panel', box); if (!p || $('.sg-new', box) || ctx.est().inputs?._rframe?.mode === 'free') return; let row; try { row = await stLast(ctx); } catch (e) { return; }
    if (!p.isConnected || $('.sg-new', box) || ['queued', 'running'].includes(row?.status)) return;
    const say = (id, t) => { const x = document.createElement('div'); x.className = 'msg in'; x.id = id; p.append(x); sgAgain(root, ctx, x, `<b>${L('الاقتراح', 'Suggestion')}:</b> ${t}`); };
    if (j?.status === 'done' && !stModels(j).length) say('sg-nostd', L('RAFCO-Frame يصمّم تاني ويطلّع موديل STAAD، وبعدها يتبعت لوحده.', 'RAFCO-Frame designs again and makes the STAAD model, which is then sent by itself.'));
    else if (row?.kind === 'design' && row.status === 'done' && String(row.rf_job) === String(j?.id) && stClean(row.result) && !row.files?.['final.std']) say('sg-nofinal', L('STAAD خلّص التصميم بس ملف الموديل النهائي (final.std) ما وصلش، ومن غيره الوصلات والرسومات واقفة. صمّم تاني عشان يطلع.', 'STAAD finished, but its final model (final.std) did not arrive, and the connections and drawings wait for it. Design again to get it.'));
  }; }

// ---------- drawings ----------
const sgTurn = v => ((Math.round(Number(v) / 90) * 90) % 360 + 360) % 360;
/** the rows of the mezzanine table with every stair at the nearest angle that is drawn, or null */
function sgStairs(fields) { const x = fields?.mezzanine, a = Array.isArray(x) ? x : rf75Parse(x); if (!a) return null; const off = r => rf75Set(r.stair_rot) && isFinite(Number(r.stair_rot)) && Number(r.stair_rot) % 90 !== 0; return a.some(off) ? { was: a.filter(off).map(r => r.stair_rot), now: a.filter(off).map(r => sgTurn(r.stair_rot)), rows: a.map(r => (off(r) ? { ...r, stair_rot: sgTurn(r.stair_rot) } : r)) } : null; }
{ const base = ddPanel; ddPanel = async function (stBox, root, ctx, j) {
    await base(stBox, root, ctx, j); const el = stBox.isConnected && stBox.parentElement.querySelector('#dd-box'); if (!el || !ctx.ed || !root._so || $('.sg-dd', el)) return; let row, src; try { row = await stLast(ctx); if (!ddClosed(row, j)) return; src = ddSource(ctx, j, row); } catch (e) { return; } if (!el.isConnected || $('.sg-dd', el)) return;
    const add = html => { const x = document.createElement('div'); x.className = 'msg in sg-dd'; x.style.marginTop = '8px'; x.innerHTML = `<b>${L('الاقتراح', 'Suggestion')}:</b> ${html}`; (el.querySelector('.msg') || el.lastElementChild).after(x); return x; }, btn = t => `<br><button class="btn sm" style="margin-top:6px">${t}</button>`;
    if ($('#dd-hold', el) && ddChanged(root, ctx, j)) { const d = sgChanged(root, ctx, j); if (!d) return; const x = add(`${L('ارجع لبيانات التصميم المعتمد وكمّل الرسومات. اللي اتغير', 'Go back to the values of the approved design and go on with the drawings. Changed')}: ${sgList(d)}.${btn(`↺ ${L('ارجع لبيانات التصميم', 'Back to the values of the design')}`)}`); $('button', x).onclick = () => { Promise.resolve(sgBack(root, ctx, j)).then(() => { if (x.isConnected) ddPanel(stBox, root, ctx, j); }).catch(fail); }; return; }
    if (!src.why?.length) return; const en = src.why.map(w => w.en).join(' '), s = /stair is turned/.test(en) ? sgStairs(stFields(ctx, j)) : null;
    if (s) { const x = add(`${L('لف السلم على أقرب زاوية بتترسم', 'Turn the stair to the nearest angle that is drawn')} (<bdi dir="ltr">${esc(s.was.map((v, i) => `${v}° → ${s.now[i]}°`).join(', '))}</bdi>). ${L('ده بيغيّر مكان السلم، ومحتاج تصميم واعتماد جديد.', 'This moves the stair and needs a new design and approval.')}${btn(L('حط الزاوية دي في الفورم', 'Put this angle on the form'))}`);
      $('button', x).onclick = () => { const i = $('[data-rf="mezzanine"]', $('#rf-form', root)); if (!i) return toast(L('جدول الميزانين مش في الفورم', 'The mezzanine table is not on the form'), true); i.value = JSON.stringify(s.rows); i.dispatchEvent(new Event('change', { bubbles: true })); geSave(root, ctx); soDraw(root); root._so.box.scrollIntoView({ behavior: 'smooth' }); }; return; }
    if (/differ from the ones STAAD checked/.test(en)) { const x = add(`${L('STAAD يفحص القطاعات دي، وبعدها الاعتماد والرسومات.', 'STAAD checks these sections; the approval and the drawings follow.')}${btn(L('ابعتها لفحص STAAD', 'Send them to a STAAD check'))}`), b = $('button', x); b.onclick = async () => { b.disabled = true; try { await stSend(ctx, j, 'check', null); await stPanel(stBox, root, ctx, j); } catch (e) { b.disabled = false; fail(e); } }; return; }
    if (sgOldRf(j)) sgAgain(root, ctx, add(`${L('التصميم ده من نسخة أقدم من RAFCO-Frame', 'This design is from an older RAFCO-Frame')} (<bdi dir="ltr">${esc(j.result.version)} → ${esc(RF_FV)}</bdi>).`), L('النسخة الحالية ممكن تطلع بيانات رسم أكمل، ومش مضمون. محتاج اعتماد جديد.', 'The present version may give more complete drawing data; that is not certain. It needs a new approval.'));
  }; }
