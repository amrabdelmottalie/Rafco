/* RAFCO ERP — the order of the design runs (Amro, 27 Dec 2026):
   1. RAFCO-Frame designs and optimises everything, purlins and girts too, without connections.
   2. STAAD designs or checks the frames.
   3. RAFCO-Frame calculates the connections and bases on STAAD's frames. The purlins and girts of the first run go with it and are not chosen again.
   What does not pass comes back with RAFCO-Frame's own suggestions (result.suggestions). The engineer ticks and accepts; nothing is applied before that.
   Works with RAFCO-Frame 1.0.11.16, known by the depth fields that came with it. With an older engine nothing here acts. The correction run with STAAD's axial forces waits for a station that gives them.
   No SQL. Loaded after design_depth.js. dqPass and dqHold are used by the files before it, when they run. */
'use strict';
const DQ_ONLY = 'members_only', dqOnly = s => s?.stage === DQ_ONLY;
/** did the design pass? A run without connections is never "ok" as a whole, so its members count */
const dqPass = s => (dqOnly(s) ? s.members_ok : s?.ok);
const dqOwn = root => dpOn() && !!root && root.dataset.mode !== 'free' && root.dataset.mode !== 'mezz';
/** the purlins and girts of the design j, for the run that must keep them. One building only: RAFCO-Frame does not take them for more */
const dqHold = (root, j) => (dqOwn(root) && !geBlds(root).length && j.result?.sections?.secondary ? { secondary: structuredClone(j.result.sections.secondary) } : {});

// the first run is without connections, but only where STAAD designs: there another run with connections always follows
{ const base = rfExtraOpt; rfExtraOpt = function (box) { const o = base(box), root = box?.closest?.('.rf'); return root?._ctx?.design && root._soArmed && dqOwn(root) && stDesigns(root._so?.st) ? { ...o, connections: false } : o; }; }
// a run on given frames is the one that calculates them. Its options are copied from the first run, so the "no connections" must not come along
{ const base = rfPost; rfPost = function (path, body, ...a) { if (path === '/jobs' && body?.options?.connections === false && body.options.editor?.frames) { const { connections: _c, ...o } = body.options; body = { ...body, options: o }; } return base(path, body, ...a); }; }
{ const base = rfSummaryHtml; rfSummaryHtml = function (s) {
    if (!dqOnly(s)) return base(s); const w = (s.warnings || []).filter(x => !/^Members only:/i.test(x)), { connections: _c, ...rest } = s;
    return `<div class="msg ${s.members_ok ? 'in' : 'err'}" id="dq-only">${s.members_ok ? L('القطاعات والمدادات ناجحة.', 'The sections and purlins pass.') : L('فيه قطاعات أو مدادات ما نجحتش.', 'Some sections or purlins do not pass.')} ${L('الوصلات والقواعد بتتحسب في الآخر، على قطاعات STAAD.', 'Connections and bases are calculated last, on STAAD’s sections.')}</div>${base({ ...rest, ok: s.members_ok, warnings: w })}`;
  }; }
{ const base = soDraw; soDraw = function (root) {
    base(root); const g = root._so, t = g?.box.isConnected && dqOwn(root) && stDesigns(g.st) && $('[data-so-text]', g.box); if (!t) return;
    t.textContent = L('راجع بيانات المبنى فوق ودوس الزرار مرة واحدة: RAFCO-Frame بيصمّم الفريمات والمدادات من غير وصلات، وSTAAD بيختار أخف قطاعات ناجحة للفريمات، وبعدها RAFCO-Frame بيحسب الوصلات والقواعد عليها والمدادات تفضل زي ما هي.', 'Check the building data above and press once: RAFCO-Frame designs the frames and purlins without connections, STAAD chooses the lightest frame sections that pass, and then RAFCO-Frame calculates the connections and bases on them. The purlins stay as they were.');
  }; }

// ---------- the purlins of the last run are the ones of the first ----------
const dqList = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
/** what RAFCO-Frame did not keep as it was given */
const dqKept = j => dqList(j?.result?.summary?.secondary_check).filter(x => x.used && x.section && String(x.used) !== String(x.section) && !x.changed_to).map(x => `${x.name || x.line}: ${x.section} → ${x.used}`);
{ const base = syWrong; syWrong = (row, j) => [...base(row, j), ...(row?.kind === 'design' && String(row.rf_applied_job) === String(j.id) ? dqKept(j) : [])]; }

// ---------- RAFCO-Frame's suggestions ----------
const dqSet = (o, path, v) => { const k = path.split('.'); let at = o; for (const x of k.slice(0, -1)) at = at[x] && typeof at[x] === 'object' ? at[x] : (at[x] = {}); at[k.at(-1)] = v; };
const DQ_PATH = /^(options\.editor|fields)(\.(?!__proto__|constructor|prototype)\w+)+$/;
/** a change that can be sent, not a sentence to read */
const dqCan = q => DQ_PATH.test(q?.change?.path || '') && q.change.value !== undefined;
const dqStops = j => dqList(j?.result?.suggestions);
/** a pipe beside a line: what is still missing with it (asked by Rafco Frame) */
const dqPipe = q => /^(CHS|PIPE)/i.test(String(q?.change?.value?.section ?? q?.change?.value ?? '')) ? `<div class="muted dq-pipe">⚠ ${L('الماسورة دي مش بتظهر في الرسومات، ووصلة طرفها لسه ما بتتصممش. لازم مهندس يكمّلهم.', 'This pipe is not shown on the drawings, and its end connection is not designed yet. An engineer must complete both.')}</div>` : '';
const dqRatio = v => (isFinite(Number(v)) && v != null ? Number(v).toFixed(2) : '—');
/** the request of the design j again, with the changes that were accepted */
function dqBody(body, picks) { const b = structuredClone(body); b.options ||= {}; for (const q of picks) dqSet(b, q.change.path, structuredClone(q.change.value)); return b; }
async function dqAgain(root, ctx, j, row, picks) {
  if (row?.kind === 'design' && String(row.rf_applied_job) === String(j.id)) return syParts(root, ctx, await rfGet('/jobs/' + row.rf_job), row, b => dqBody(b, picks));   // the last run: from the run that wrote the model, as the first time
  const off = String(j.id).match(/^off:(\d+)$/); let opt = rfExtraOpt($('#rf-form', root));
  if (off) { const { data, error } = await S.sb.from('rf_jobs').select('options').eq('id', Number(off[1])).maybeSingle(); if (error) throw error; opt = data?.options || {}; }
  const fields = stFields(ctx, j), body = dqBody({ fields, options: { ...opt, staad: true, staad_code: '2016' } }, picks), form = $('#rf-form', root), shape = soShape(root, ctx);
  const res = await rfPost('/jobs', body); for (const q of picks) if (q.change.path.startsWith('fields.')) { const i = $(`[data-rf="${q.change.path.slice(7)}"]`, form); if (i) i.value = q.change.value; }
  const cur = ctx.est(), { st_prev: _p, sg: _s, ...R } = cur.inputs?._rframe || {}; cur.inputs = { ...cur.inputs, _rframe: { ...R, job: res.id, fields: body.fields, job_fields: { id: res.id, fields: body.fields }, at: new Date().toISOString() } }; ctx.markDirty();
  soSet(ctx, { job: res.id, at: new Date().toISOString(), shape }); const c = ctx.est(); c.inputs = { ...c.inputs, _rframe: { ...c.inputs._rframe, st_shape: { job: res.id, shape } } }; ctx.markDirty(); soSay(root, SO_RUN('')); rfPoll(root, ctx, res.id).catch(fail);
}
function dqHtml(stops, can) {
  return stops.map((s, i) => { const list = dqList(s.suggestions); return `<div class="dq-s" style="margin-top:10px"><b>${s.building > 1 ? `${L('مبنى', 'Building')} ${esc(s.building)}: ` : ''}<bdi dir="ltr">${esc(s.name || s.stop)}</bdi></b> <span class="pill out ltr">${esc(dqRatio(s.ratio))}</span><div class="muted"><bdi dir="ltr">${esc(s.reason || '')}</bdi></div>
    ${list.map((q, n) => { const d = Math.round(Number(q.delta_kg)), more = `${q.ratio_after != null ? ` · ${L('النسبة', 'ratio')} <bdi dir="ltr">${esc(dqRatio(q.ratio_before ?? s.ratio))} → ${esc(dqRatio(q.ratio_after))}</bdi>` : ''}${q.delta_kg != null && isFinite(d) ? ` · <bdi dir="ltr">${d > 0 ? '+' : ''}${esc(fmt(d))} kg</bdi>` : ''}${q.tried ? '' : ` · <b>${L('محتاج تجربة', 'not tried yet')}</b>`}`;
      return dqCan(q) && can ? `<label style="display:block;margin-top:6px"><input type="checkbox" data-dq="${i}:${n}"> <bdi dir="ltr">${esc(q.text || '')}</bdi>${more}</label>${dqPipe(q)}` : `<div style="margin-top:6px">• <bdi dir="ltr">${esc(q.text || '')}</bdi>${more}</div>`; }).join('') || `<div>${L('RAFCO-Frame ما لقاش حل مضمون.', 'RAFCO-Frame found no sure solution.')}</div>`}${s.note ? `<div class="muted"><bdi dir="ltr">${esc(s.note)}</bdi></div>` : ''}</div>`; }).join('');
}
// lines that STAAD does not see. When they fail, the model does not go to STAAD by itself: a heavier line changes the loads. Frames that fail are STAAD's work, so they hold nothing
const dqHeld = j => dqOnly(j?.result?.summary) && dqStops(j).some(s => dqList(s.suggestions).some(q => /^options\.editor\.secondary\./.test(q?.change?.path || '')) || /purlin|girt|strut/i.test(`${s.stop} ${s.name}`));
{ const base = soSend; soSend = async function (root, ctx, j, a) { return dqOwn(root) && dqHeld(j) ? L('فيه مدادات أو جيرتات ما نجحتش، فالموديل ما اتبعتش لـ STAAD. اختار من اقتراحات RAFCO-Frame اللي تحت.', 'Some purlins or girts do not pass, so the model was not sent to STAAD. Choose from RAFCO-Frame’s suggestions below.') : base(root, ctx, j, a); }; }
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!box.isConnected || !ctx.design || !root._so || j?.status !== 'done' || $('#dq-box', box)) return; const stops = dqStops(j), h = $('.panel > h4', box); if (!stops.length || !h) return;
    let row; try { row = await stLast(ctx); } catch (e) { return; } if (!box.isConnected || $('#dq-box', box)) return; const live = ['queued', 'running'].includes(row?.status), form = $('#rf-form', root), moved = !!form && !!$('[data-rf]', form) && (soDiff(rfFields(form), crSeat(stFields(ctx, j))).length > 0 || soMoved(root, ctx, j));
    const last = row?.kind === 'design' && String(row.rf_applied_job) === String(j.id), mine = last || !row || String(row.rf_job) !== String(j.id), can = ctx.ed && !live && !moved && mine && (!last || row.decision === 'approved' || stAgain(row)), el = document.createElement('div'), any = can && stops.some(s => dqList(s.suggestions).some(dqCan)); el.id = 'dq-box'; el.className = 'msg wait';
    el.innerHTML = `<b>${L('اقتراحات RAFCO-Frame للي ما نجحش', 'RAFCO-Frame’s suggestions for what does not pass')}</b>${dqHtml(stops, can)}${any ? `<div style="margin-top:10px">${L('علّم اللي توافق عليه. RAFCO-Frame هيعيد الحساب بيه، ومفيش حاجة بتتغير قبلها.', 'Tick what you accept. RAFCO-Frame calculates again with it; nothing changes before that.')}</div><button class="btn sm" id="dq-go" style="margin-top:6px" disabled>${L('طبّق المختار واحسب تاني', 'Apply the chosen and calculate again')}</button>` : ''}
      ${can && !last && dqHeld(j) && stModels(j).length === 1 ? ` <button class="btn ghost sm" id="dq-send" style="margin-top:6px">${L('ابعت الموديل لـ STAAD زي ما هو', 'Send the model to STAAD as it is')}</button>` : ''}${moved ? `<div style="margin-top:8px">${L('بيانات المبنى اتغيرت، فالاقتراحات دي للتصميم اللي قبلها.', 'The building data changed, so these belong to the design before it.')}</div>` : ''}`;
    h.insertAdjacentElement('afterend', el); const go = $('#dq-go', el), pick = () => $$('[data-dq]:checked', el).map(c => { const [i, n] = c.dataset.dq.split(':').map(Number); return dqList(stops[i].suggestions)[n]; });
    $$('[data-dq]', el).forEach(c => { c.onchange = () => { if (c.checked) $$('[data-dq]', el).forEach(o => { if (o !== c && o.dataset.dq.split(':')[0] === c.dataset.dq.split(':')[0]) o.checked = false; }); if (go) go.disabled = !pick().length; }; });
    if (go) go.onclick = async () => { const p = pick(); if (!p.length) return; go.disabled = true; try { await dqAgain(root, ctx, j, row, p); } catch (e) { go.disabled = false; fail(e); } };
    const as = $('#dq-send', el); if (as) as.onclick = async () => { as.disabled = true; root._soWhy = null; try { await stSend(ctx, j, stKindNow(root._so.st), null); await stPanel(box, root, ctx, j); } catch (e) { as.disabled = false; fail(e); } };
  }; }
