/* RAFCO ERP — a button beside every note of a STAAD result (Amro, 28 Dec 2026). The notes used to be a list that nothing on the screen could close.
   Three kinds, and which one a note is comes from its number, or its title when the station gives no number that is known here:
   - run: closed by a result only, never by hand. The button is the run that is there already (connections and bases, then STAAD's last check). A run that no station can do yet says so.
   - review: the engineer checks something outside STAAD and writes what was found. The name and the time are put by the server.
   - information: nothing to do. In a folded list, without buttons. A note that the station marks "must" is never put there.
   A review is a row of design_notes that is closed at once, with the number of the STAAD request and a mark of the note's own text in its place: a new result, or another text, asks again.
   Nothing here changes who may approve, or what an approval needs. No SQL. Loaded after design_weights.js. */
'use strict';
const nbMark = n => { let h = 5381; for (const c of `${n.id || ''}|${n.title || ''}|${n.evidence || ''}`) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
const NB_ROW = /^STAAD #(\d+) · ([\s\S]*) \[([a-z0-9]+)\]$/, nbRow = n => (n?.kind === 'note' && !n.parent_id ? String(n.place || '').match(NB_ROW) : null);
const nbPlace = (row, n) => `STAAD #${row.id} · ${String(n.title || n.id || '').slice(0, 200)} [${nbMark(n)}]`;
// they are answers to STAAD's notes, not notes for STAAD: the other lists, and the rounds of notes, do not take them
const nbAll = st3Notes;
{ const base = st3Notes; st3Notes = async function (model) { const a = await base(model), mine = new Set(a.filter(nbRow).map(n => n.id)); return a.filter(n => !mine.has(n.id) && !mine.has(n.parent_id)); }; }

const NB_INFO = new Set(['NOT_INCLUDED', 'OUTSIDE_MODEL', 'SERVICE_DEFAULT', 'STRUT_SUPPORT', 'LESSON_SHORT_PIECE', 'LESSON_NEAR_LIMIT', 'UNSTABLE_ALONE', 'LIVE_TIGHT']);
const NB_INFO_T = /^(الزلازل مش داخلة|جزء مش بيدخل موديل|حدود ترخيم الرافتر متاخدة من الكود|حالات تحميل ما استقرتش لوحدها|تثبيت الـ struts متاخد من كلام|حتة قصيرة أطوالها|أعضاء قريبة من 1)/;
const nbVer095 = v => { const m = String(v ?? '').match(/^(\d{1,6})\.(\d{1,6})\.(\d{1,6})/), n = m && m.slice(1).map(Number); return !!n && (n[0] > 0 || n[1] > 9 || (n[1] === 9 && n[2] >= 5)); };     // the station that checks a deflection of live load alone, and reads load titles ending in NZ-
const nbOver = r => Number(r?.summary?.over_limit) > 0 || stOver(r?.service).length > 0 || (r?.failed_by || []).length > 0;
function nbKind(n, r) {
  const t = String(n.title || ''), e = String(n.evidence || ''), must = n.level === 'must';
  if (n.id === 'STRUT_BENDING' || /^العزم على الـ struts/.test(t)) return 'bending';
  if (n.id === 'STRUT_BRACING' || /^الـ struts محسوبة على تثبيت/.test(t)) return 'hold';
  if (n.id === 'LESSON_OTHER_INPUT' || /^الـ output مش من نفس الملف/.test(t)) return 'output';
  if (n.id === 'SERVICE_PART' || /^حدود حركة أو ترخيم ما اتفحصتش/.test(t)) return 'service';
  if ((/^DESIGN_/.test(n.id || '') || /ما اتأكدتش في التصميم/.test(t)) && /^\s*الوصلات/.test(e)) return 'parts';
  if (!must && (NB_INFO.has(n.id) || NB_INFO_T.test(t))) return 'info';
  return must && (['OTHER', 'CHANGES_OVER'].includes(n.id) || (nbOver(r) && !/^رافتر الطرف|ما اتأكدتش في التصميم/.test(t) && !/^(END_WALL_SUPPORT|BRACING_NEEDED|DESIGN_\d+)$/.test(n.id || ''))) ? 'fix' : 'review';
}
/** highest of RAFCO-Frame's own ratios for axial force with bending; null when one is missing */
function nbTop(row) { const l = row?.result?.struts_unconfirmed?.bending; if (!Array.isArray(l) || !l.length) return null; const v = l.flatMap(m => { const e = stUnbraced(row, m); return e.length ? e.map(x => stNum(stRf(row.result, x))) : [null]; }); return v.includes(null) ? null : Math.max(...v); }
/** the connections of j are for the sections of this result, are all there and pass. Otherwise why not */
function nbParts(row, j) {
  const s = j.result?.summary, id = String(j.id), applied = String(row.rf_applied_job) === id, own = row.kind !== 'design' && String(row.rf_job) === id && !(row.accepted || []).length && !(row.result?.proposals || []).length;
  if (!applied && !own) return { ok: false, why: '' };
  if (s?.stage === 'members_only' || !(s?.connections || []).length) return { ok: false, why: L('RAFCO-Frame لسه ما حسبش الوصلات في الموديل ده.', 'RAFCO-Frame has not calculated the connections of this model yet.') };
  const u = s.connections.map(c => stNum(c.ur)), top = Math.max(...u.filter(v => v != null)), no = why => ({ ok: false, why });
  if (u.includes(null)) return no(L('فيه وصلة من غير نسبة.', 'A connection has no ratio.')); if (top > 1) return no(`${L('فيه وصلة فوق الحد، نسبتها', 'A connection is over the limit, its ratio is')} ${top.toFixed(2)}.`);
  if (!s.ok) return no(L('RAFCO-Frame بيقول إن التصميم ده مش ناجح.', 'RAFCO-Frame says that this design does not pass.')); if (applied && syWrong(row, j).length) return no(SY_WRONG);
  const m = syMissing(j); return m.length ? no(`${L('ناقص', 'Missing')}: ${m.join(L('، ', ', '))}.`) : { ok: true, top };
}
const nbBy = (n, x) => `${esc(n)}${x ? ` · <span class="ltr">${esc(new Date(x).toLocaleString())}</span>` : ''}`;
// the text for the drawings, for the engineer to correct: it goes to the client and the site
const nbHoldText = r => { const e = (r.notes || []).find(n => n.id === 'STRUT_SUPPORT' || /^تثبيت الـ struts متاخد/.test(n.title || ''))?.evidence || '', at = e.indexOf(':'); return (at < 0 ? 'STRUT PURLINS SHALL BE LATERALLY HELD AS REQUIRED BY THE DESIGN.' : `STRUT LATERAL SUPPORT, REQUIRED BY THE DESIGN: ${e.slice(at + 1).trim().replace(/[.\s]+$/, '').replace(/،/g, ';')}.`).slice(0, 1000); };

/** the reviews, newest last: closed rows only, so one that was taken back does not count */
const nbSeen = (all, row, n) => all.filter(x => x.status === 'closed' && nbRow(x)?.[1] === String(row.id) && nbRow(x)[3] === nbMark(n)).at(-1) || null;
const nbOld = (all, row, n) => all.filter(x => x.status === 'closed' && nbRow(x) && nbRow(x)[1] !== String(row.id) && nbRow(x)[2] === String(n.title || n.id || '').slice(0, 200)).at(-1) || null;
async function nbSave(model, row, n, text) {
  const { data, error } = await S.sb.from('design_notes').insert({ model_id: model, kind: 'note', body: text, members: [], spots: [], place: nbPlace(row, n), rf_job: String(row.rf_job) }).select('id'); if (error) throw error;
  const id = data?.[0]?.id, { error: e } = id ? await S.sb.rpc('st_note_close', { p_note: id, p_closed: true }) : { error: new Error(L('المراجعة ما اتسجلتش', 'The review was not recorded')) }; if (e) throw e;
}
function nbAsk(ctx, row, n, kind, before, done) {
  const hold = kind === 'hold', print = hold && ctx.ed;
  const m = modal({ title: L('راجعت الملاحظة', 'Note reviewed'), body: `<b>${esc(n.title)}</b><div class="muted" style="margin:4px 0">${esc(n.evidence || '')}</div><div style="margin-bottom:8px">${esc(n.action || '')}</div>
      <div class="ef"><label for="nb-t">${L('راجعت إيه ولقيت إيه', 'What was checked and what was found')}</label><textarea id="nb-t" rows="3" maxlength="1000">${esc(before?.body || '')}</textarea></div>${before ? `<div class="muted">${L('ده الكلام اللي اتكتب على نتيجة قبل كده، راجعه تاني.', 'This was written for an earlier result; check it again.')}</div>` : ''}
      ${print ? `<label class="chk" style="margin-top:8px"><input type="checkbox" id="nb-p"> ${L('اطبع التثبيت المطلوب على الرسومات', 'Print the required support on the drawings')}</label><div class="ef" id="nb-pf" style="display:none"><label for="nb-pt">${L('النص زي ما هيظهر للعميل والموقع', 'The text as the client and the site will read it')}</label><textarea id="nb-pt" rows="4" dir="ltr" maxlength="1000">${esc(nbHoldText(row.result))}</textarea></div>` : ''}`,
    foot: `<button class="btn" id="nb-ok">${L('سجّل المراجعة', 'Record the review')}</button>` }), ok = $('#nb-ok', m.el), t = $('#nb-t', m.el), p = $('#nb-p', m.el); t.focus(); if (p) p.onchange = () => { $('#nb-pf', m.el).style.display = p.checked ? '' : 'none'; };
  let printed = false;
  ok.onclick = async () => {
    const text = t.value.trim(), words = p?.checked ? $('#nb-pt', m.el).value.trim() : ''; if (!text) return t.focus(); if (p?.checked && !words) return $('#nb-pt', m.el).focus(); ok.disabled = true;
    try { if (words && !printed) { const { error } = await S.sb.from('design_notes').insert({ model_id: ctx.est().id, kind: 'change', body: words, members: [], spots: [], place: `${L('لوحة', 'Sheet')}: ${L('كل اللوحات', 'all sheets')}`, change: { type: 'sheet', sheet: null, title: null, rev: String(ctx.job?.rev ?? '0').padStart(2, '0'), print: true } }); if (error) throw error; printed = true; }
      await nbSave(ctx.est().id, row, n, text); m.close(); toast(L('اتسجلت ✔', 'Recorded ✔')); await done(); } catch (e) { ok.disabled = false; fail(e); }
  };
}

function nbDraw(box, root, ctx, j, row, ap, all, st) {
  const list = $('#st-notes', box), r = row.result || {}, notes = (r.notes || []).filter(x => x.id !== 'DEMO'); if (!list || !notes.length) return;
  const id = String(j.id), first = String(row.rf_job) === id, now = first || String(row.rf_applied_job) === id, form = $('#rf-form', root), moved = !!form && !!$('[data-rf]', form) && ctx.ed && (stChanged(rfFields(form), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j)), live = now && !moved, may = live && (!!ctx.ed || !!ap.me), again = () => stPanel(box, root, ctx, j);
  const step = (...ids) => ids.map(x => $(x, box)).find(b => b && !b.disabled), clean = stVerdict(r) !== 'failed', free = row.decision === 'pending';
  const waitWhy = !live ? L('النتيجة دي مش للتصميم الحالي.', 'This result is not for the current design.') : !clean && !stAgain(row) ? L('بييجي بعد ما الأعضاء والحدود تنجح.', 'Comes after the members and the limits pass.') : row.kind === 'design' && free && !stAgain(row) ? L('بيتفتح بعد اعتماد النتيجة.', 'Opens after the result is approved.') : ctx.ed ? L('مش متاح دلوقتي، والسبب مكتوب تحت.', 'Not available now; the reason is written below.') : L('محتاج المهندس بتاع التصميم.', 'Needs the engineer of this design.');
  const run = (b, words) => (b ? { btn: b.textContent.trim(), press: () => b.click() } : { why: words || waitWhy });
  // the same request again, for what a newer station can do. A design that STAAD changed gets it with its last check; one with notes needs the notes again
  const resend = words => { const f = step('#sy-go', '#sy-re', '#sf-go', '#sf-re'); if (f) return { ...run(f), hint: L('بيتحسب مع فحص STAAD الأخير.', 'It comes with STAAD’s last check.') };
    if (!(live && first && ctx.ed && free) || (row.note_round && !row.note_round.fix) || row.kind === 'verify') return { why: waitWhy };
    return { btn: words, press: async b => { b.disabled = true; try { await stSend(ctx, j, row.kind, null); } catch (e) { fail(e); } await again(); } }; };
  const must = notes.filter(n => n.level === 'must'), order = [...must, ...notes.filter(n => n.level !== 'must')].map(n => ({ n, k: nbKind(n, r) }));
  const item = ({ n, k }) => {
    const seen = nbSeen(all, row, n), rev = () => (seen ? { ok: true, say: `✔ ${L('راجعها', 'Reviewed by')} ${nbBy(seen.closed_by_name || seen.created_by_name || '', seen.closed_at || seen.created_at)}<br>${esc(seen.body)}`, back: may && free && seen.id } : may ? { review: L('راجعتها', 'I checked it') } : { why: L('محتاجة مراجعة المهندس.', 'Needs the engineer’s check.') });
    if (k === 'review') return rev();
    if (k === 'hold') { const x = rev(); if (x.review) { x.review = L('هيتنفذ في الموقع', 'It will be built'); if (ctx.ed && $('[data-rf="roof_fix"]', form || root)) x.clip = true; else x.hint = ctx.ed ? L('لو الصاج مش هيتربط في المدادات، محتاج تصميم جديد بخانة "ربط الصاج" في RAFCO-Frame.', 'If the sheeting will not be screwed to the purlins, a new design with RAFCO-Frame’s "roof fixing" box is needed.') : ''; } return x; }
    if (k === 'fix') { const b = $('#nr-text', box); return live && ctx.ed && b ? { btn: L('اكتب لـ STAAD يعمل إيه', 'Tell STAAD what to do'), press: () => { b.scrollIntoView({ behavior: 'smooth', block: 'center' }); b.focus(); }, hint: L('بتتقفل لما نتيجة جديدة تنجح.', 'Closes when a new result passes.') } : { why: L('بتتقفل لما نتيجة جديدة تنجح.', 'Closes when a new result passes.') }; }
    if (k === 'bending') { const top = nbTop(row); if (r.status === 'ok' && !stAgain(row) && !stBendOpen(row).length && top != null && top <= 1) return { ok: true, say: `✔ ${L('RAFCO-Frame حسب الضغط مع العزم على القطاعات دي، وأعلى نسبة', 'RAFCO-Frame calculated axial force with bending on these sections; the highest ratio is')} <b class="ltr">${esc(top.toFixed(3))}</b>` };
      return { ...run(step('#sy-go', '#sy-re', '#sf-go', '#sf-re')), hint: stAgain(row) ? L('RAFCO-Frame يحسب على القطاعات النهائية، وبعده فحص STAAD الأخير.', 'RAFCO-Frame calculates on the final sections, then STAAD makes its last check.') : top != null && top > 1 ? `${L('أعلى نسبة', 'Highest ratio')} ${top.toFixed(3)}. ${L('الشكالات محتاجة قطاع أكبر وتصميم جديد.', 'The struts need a larger section and a new design.')}` : '' }; }
    if (k === 'parts') { const p = nbParts(row, j); if (live && p.ok) return { ok: true, say: `✔ ${L('RAFCO-Frame حسب الوصلات والقواعد على القطاعات دي، وأعلى نسبة للوصلات', 'RAFCO-Frame calculated the connections and bases on these sections; the highest connection ratio is')} <b class="ltr">${esc(p.top.toFixed(2))}</b>` }; return { ...run(step('#sy-go', '#sy-re', '#sy-open'), p.why), hint: p.why }; }
    if (k === 'output') { const nz_ = /NZ\s?-\s*$/.test(String(n.evidence || '').trim());
      if (nz_ && !nbVer095(st?.version)) { const x = rev(); if (x.review) x.hint = L('الأرجح إنه إنذار غلط من المحطة في السطر اللي آخره NZ-، وهيختفي لما المحطة تتحدث. قارن السطر في ملف STAAD وسجّل اللي لقيته.', 'Most likely a false alarm of the station about the line ending in NZ-, gone when the station is updated. Compare the line in the STAAD file and record what you found.'); return x; }
      return resend(L('شغّل الملف تاني على STAAD', 'Run the file again in STAAD')); }
    if (k === 'service' && nbVer095(r.station_version)) return { why: L('المحطة حاولت تحسبه وما قدرتش. المعتمد يكتب السبب في ملاحظة الاعتماد.', 'The station tried and could not calculate it. The approver writes the reason in the approval note.') };
    if (k === 'service' && nbVer095(st?.version)) return resend(L('احسبه في STAAD', 'Calculate it in STAAD'));
    if (k === 'service') return { off: L('احسبه في STAAD', 'Calculate it in STAAD'), hint: L('محطة STAAD اللي شغالة لسه ما بتحسبش الحد ده، والزرار هيشتغل لما تتحدث. لحد وقتها المعتمد يكتب السبب في ملاحظة الاعتماد.', 'The present STAAD station cannot calculate this limit yet; the button will work once it is updated. Until then the approver writes the reason in the approval note.') };
    return {};
  };
  const act = order.filter(x => x.k !== 'info').map(x => ({ ...x, s: item(x) })), info = order.filter(x => x.k === 'info'), left = act.filter(x => !x.s.ok).length, el = document.createElement('div'); el.id = 'nb-box'; el.className = `msg ${left ? 'wait' : 'ok'}`;
  el.innerHTML = `${act.length ? `<b>${L('ملاحظات STAAD', 'STAAD’s notes')}: ${left ? `${L('فاضل', 'left')} ${left} ${L('من', 'of')} ${act.length}` : L('كلها مقفولة', 'all closed')}</b>` : ''}${act.map(({ n, s }, i) => `<div data-nb="${i}" style="border-top:1px solid var(--line);margin-top:8px;padding-top:8px"><b>${esc(n.title)}</b>${n.level === 'must' && !s.ok ? ` <span class="pill out">${L('لازم', 'Must')}</span>` : ''}${s.ok ? ` <span class="pill in">${L('مقفولة', 'Closed')}</span>` : ''}
      ${s.ok ? `<div>${s.say}</div>` : `<div class="muted">${esc(n.evidence || '')}</div><div>${esc(n.action || '')}</div>`}
      <div class="nb-act" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px">${s.btn ? `<button class="btn sm" data-nbgo>${esc(s.btn)}</button>` : ''}${s.off ? `<button class="btn sm" disabled>${esc(s.off)}</button>` : ''}${s.review ? `<button class="btn sm" data-nbrev>✔ ${esc(s.review)}</button>` : ''}${s.clip ? `<button class="btn ghost sm" data-nbclip>${L('مش هيتنفذ، صمّم من غيره', 'It will not, design without it')}</button>` : ''}${s.back ? `<a class="link" data-nbback>↺ ${L('افتحها تاني', 'Open it again')}</a>` : ''}</div>
      ${s.hint && !s.ok ? `<div class="muted" style="margin-top:4px">${esc(s.hint)}</div>` : ''}${s.why && s.why !== s.hint ? `<div class="muted" style="margin-top:4px">${esc(s.why)}</div>` : ''}</div>`).join('')}
    ${info.length ? `<details id="nb-info" style="margin-top:10px"><summary>${L('للمعلومية بس، مفيش مطلوب', 'For information, nothing to do')} (${info.length})</summary>${info.map(({ n }, i) => `<div style="margin-top:8px"><b>${esc(n.title)}</b><div class="muted">${esc(n.evidence || '')}</div><div>${esc(n.action || '')}</div><div data-nbi="${i}"></div></div>`).join('')}</details>` : ''}`;
  $('#st-must', box)?.remove(); list.replaceWith(el); box._nb = act; box._nbInfo = info.map(x => x.n);     // design_show.js puts its buttons beside them
  act.forEach(({ n, k, s }, i) => { const d = $(`[data-nb="${i}"]`, el), on = (q, f) => { const b = $(q, d); if (b) b.onclick = () => f(b); };
    on('[data-nbgo]', s.press); on('[data-nbrev]', () => nbAsk(ctx, row, n, k, nbOld(all, row, n), again)); on('[data-nbclip]', () => nbClip(root, ctx).catch(fail));
    on('[data-nbback]', async b => { b.onclick = null; const { error } = await S.sb.rpc('st_note_close', { p_note: s.back, p_closed: false }); if (error) fail(error); again().catch(fail); }); });
  const box2 = $('#st-note', box), said = act.filter(x => x.s.ok && nbSeen(all, row, x.n)).map(x => `${x.n.title}: ${nbSeen(all, row, x.n).body}`); if (!box2 || !said.length) return;
  const a = document.createElement('a'); a.className = 'link'; a.id = 'nb-copy'; a.textContent = L('حط مراجعات الملاحظات هنا', 'Put the reviews of the notes here'); a.onclick = () => { const t = [box2.value.trim(), ...said].filter(Boolean).join(' | '); box2.value = t.slice(0, 500); if (t.length > 500) toast(L('الكلام أطول من الخانة، كمّله بإيدك', 'Longer than the box; finish it by hand'), true); }; box2.after(a);
}
/** the sheeting does not hold the struts: RAFCO-Frame designs them without it, and STAAD again after it */
async function nbClip(root, ctx) {
  const i = $('[data-rf="roof_fix"]', $('#rf-form', root)); if (!i) return; if (i.value === 'clipped') return toast(L('التصميم ده معمول أصلًا على إن الصاج مش مربوط في المدادات', 'This design already takes the sheeting as not screwed to the purlins'), true);
  if (!await confirmBox(L('هيتعمل تصميم جديد على إن صاج السقف مش مثبّت الشكالات. الشكالات ممكن تتقل، والنتيجة الحالية هتبقى قديمة.\nتكمّل؟', 'A new design is made with the roof sheeting not holding the struts. The struts may become heavier, and the present result becomes out of date.\nGo on?'))) return;
  i.value = 'clipped'; if (i.value !== 'clipped') throw new Error(L('RAFCO-Frame اللي شغال مش عارف الاختيار ده', 'This RAFCO-Frame does not know this choice')); i.dispatchEvent(new Event('change', { bubbles: true })); geSave(root, ctx); soDraw(root); root._soTwice = null; root._so?.box.scrollIntoView({ behavior: 'smooth' }); await soStart(root, ctx);
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!ctx.design || !box.isConnected || !$('#st-notes', box)) return;
    let row, ap, all, st; try { [row, ap, all, st] = await Promise.all([stLast(ctx), stApproval(), nbAll(ctx.est().id), stStation()]); } catch (e) { return console.warn('note buttons', e); }     // the plain list stays
    if (box.isConnected && row?.status === 'done') nbDraw(box, root, ctx, j, row, ap, all, st);
  }; }
