/* RAFCO ERP — notes on a finished design, carried out by the stations, round after round. No AI: design_note_reader.js reads the words by fixed rules.
   One box under the STAAD result: write (one note on each line), attach pictures, send everything with one button. Notes made on members in the 3D review are in the same list and go with the same button.
     STAAD         member notes go as options.changes of a "check" on the model of the present sections. Only the kinds that every station that is on lists in info.accepts.changes.check
     RAFCO-Frame   purlin and girt spacing change the building data; RAFCO-Frame calculates again on the present sections, and STAAD checks that model
     engineer      everything else: connections, drawings, and what the reader did not understand. Never dropped, and always said
   A design whose final sections RAFCO-Frame has not calculated yet goes through RAFCO-Frame first, so STAAD always starts from the sections on the screen.
   Member numbers can differ between two models: they are found again by place (st3Where). What is not found is said, not guessed.
   The approval rules stay: an approved building is withdrawn first (approvers only), the new sections are approved as before, and the final check closes the building.
   st_jobs.note_round = {notes, lost, design} says which notes a request answers, and the STAAD design that the rounds started from (sfDesign follows it). Loaded after design_redo.js. */
'use strict';
let NR_TYPES = [];                                                        // the kinds of change the station takes now; design_review.js reads it for its wording
let NR_AUTO = 0, NR_ASK = null;                                           // the round approved on this page: its next two steps start by themselves. NR_ASK: the approval was pressed, and the server has not said yes yet
const NR_FIELD = { purlin_sp: L('المسافة بين المدادات', 'Purlin spacing'), girt_sp: L('المسافة بين الجيرتات', 'Girt spacing') }, NR_RANGE = [.3, 3], NR_PICS = 6, NR_MB = 10;
const NR_PLACE = { conn: L('وصلة', 'Connection'), draw: L('لوحة رسم', 'Drawing') };
const nrFieldTxt = c => `${esc(NR_FIELD[c.field] || c.field)}: <bdi dir="ltr">${esc(c.value)} m</bdi>`;
// "unbraced" only from stations after 0.9.1: they give such a result a blocking code of its own. Up to 0.9.1 STAAD only assumes the bracing, and the building could be closed on bracing that RAFCO-Frame's model does not have
const nrBrace = v => { const m = String(v ?? '').match(/^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/), n = m && m.slice(1).map(Number); return !!n && (n[0] - 0 || n[1] - 9 || n[2] - 1) > 0; };
const nrTakes = st => { const a = (st?.accepts || []).map(x => x?.changes?.check); return a.length && a.every(Array.isArray) ? Object.keys(ST3_CH).filter(t => t !== 'lighter' && a.every(x => x.includes(t)) && (t !== 'unbraced' || ((st.versions || []).length > 0 && st.versions.every(nrBrace)))) : []; };
const nrWho = (n, takes) => (n.kind === 'change' && n.change?.type === 'frame_field' ? 'frame' : n.kind === 'change' && takes.includes(n.change?.type) ? 'staad' : 'hand');

// ---------- reading ----------
/** purlin or girt spacing in one line: { field, value } in metres, or null. One number only, no question, no lower limit */
function nrSpacing(text) {
  const s = ' ' + String(text).toLowerCase().replace(/[\u064b-\u0652\u0640]/g, '').replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632).replace(/٫/g, '.').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2').replace(/(?:بدل|instead of)\s*\d+(?:\.\d+)?\s*(?:مم|سم|متر|م|mm|cm|m)?(?![a-z\u0621-\u064a])/g, ' ') + ' ';
  const wall = /جيرت|girt|مدادات?\s+(?:ال)?(?:حوائط|حيطان|حيطه|حائط|جنب|جوانب)/.test(s), roof = !wall && /مداده|مدادات|بيرلن|purlin/.test(s), both = /جيرت|girt/.test(s) && /مدادات?\s+(?:ال)?(?:سقف|رووف)|purlin|بيرلن/.test(s);
  if ((!wall && !roof) || both || /[?؟]/.test(s) || !/مساف|تباعد|spacing|every|@|كل\s*\d/.test(s)) return null;
  if (/اقل|يقل|تقل|علي الاقل|at least|minimum|\bmin\b|(?:^|\s)(?:مش|بلاش|لو|not|if)\s|قطاع|سمك|تخانه|section|thick|[zc]\d/.test(s)) return null;
  const n = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(مم|ملي|mm|سم|سنتي|cm|متر|امتار|م|m)?(?![a-z\u0621-\u064a\d])/g)], all = s.match(/\d+(?:\.\d+)?/g) || []; if (n.length !== 1 || all.length !== 1) return null;
  const v = Number(n[0][1]), u = n[0][2], m = /^(?:مم|ملي|mm)$/.test(u || '') ? v / 1000 : /^(?:سم|سنتي|cm)$/.test(u || '') ? v / 100 : u ? v : v <= 10 ? v : v >= 300 ? v / 1000 : NaN;
  return m >= NR_RANGE[0] && m <= NR_RANGE[1] ? { type: 'frame_field', field: wall ? 'girt_sp' : 'purlin_sp', value: +m.toFixed(3) } : null;
}
// "raise the flange to 16" is read as plates. A station that takes only a least thickness does the same with it when no plate would become thinner
function nrFit(c, M, ids, takes) {
  if (c.type !== 'plates' || takes.includes('plates') || !takes.includes('min_thickness')) return c;
  const v = [...new Set((c.sets || []).map(x => stKey({ bf: x.bf ?? null, a: x.tf_outer ?? null, b: x.tf_inner ?? null, w: x.tw ?? null })))]; if (v.length !== 1) return c;
  const { bf, a, b, w } = JSON.parse(v[0]); if (bf != null || a !== b || (a == null && w == null)) return c;
  return ids.every(id => { const t = M.E.get(id)?.t; return t && (a == null || (t.t1 <= a + .01 && t.t2 <= a + .01)) && (w == null || t.tw <= w + .01); }) ? { type: 'min_thickness', ...(a != null ? { flange: a } : {}), ...(w != null ? { web: w } : {}) } : c;
}
const NR_M = new Map();
async function nrModel(j) { const k = String(j.id); if (!NR_M.has(k)) { const [f, more] = stModels(j); if (!f || more) throw new Error(ST_ONE); NR_M.set(k, st3Read(await (f.path ? (await getBlob(f.path)).blob : await rfBlob(j.id, f.name)).text())); } return NR_M.get(k); }
function nrReadCtx(M) {
  const E = [...M.E.values()], xs = E.flatMap(e => [e.pa[0], e.pb[0]]), a = Math.min(...xs), b = Math.max(...xs);
  return { marked: [], limit: 1, members: E.map(e => { const g = M.map.get(e.id), x = (e.pa[0] + e.pb[0] - a - b) / 2; return { id: e.id, part: g ? (/^c/.test(g.group) ? 'c' : 'r') : e.t ? 'w' : 'b', side: !g || Math.abs(x) < (b - a) * .02 ? null : x < 0 ? 'l' : 'r', kind: g?.kind, gl: g?.gl ?? null, ratio: null, sec: e.t ? { d0: e.t.d0, d1: e.t.d1, bf1: e.t.b1, tf1: e.t.t1, tw: e.t.tw, bf2: e.t.b2, tf2: e.t.t2 } : null }; }) };
}
function nrPlaceOf(M, ids) {
  const g = ids.map(id => M.map.get(id)).filter(Boolean), gl = [...new Set(g.map(x => x.gl))].sort((a, b) => a - b), p = [...new Set(g.map(x => stGrp(x.group)))];
  return `${p.slice(0, 3).join(L('، ', ', ')) || L('أعضاء', 'Members')}${gl.length ? ` — ${gl.length > 4 ? `${gl.length} ${L('فريم', 'frames')}` : gl.map(x => 'GL' + x).join(', ')}` : ''} (${ids.length} ${L('عضو', 'members')})`.slice(0, 300);
}
/** each line: { text, rows: [note rows], asks, why }. A part that was not understood always leaves a row for the engineer */
function nrRead(text, M, rf, model, takes, place) {
  const X = M && !place ? nrReadCtx(M) : null;
  return String(text).split(/\n+/).map(t => t.trim()).filter(Boolean).map(line => {
    const row = (change, ids, at) => ({ model_id: model, kind: change ? 'change' : 'note', body: line, change, rf_job: rf, members: ids, place: at, spots: ids.map(id => M.map.get(id)).filter(Boolean).map(g => [g.gl, g.group, g.x0, g.x1]) }), hand = row(null, [], place ? NR_PLACE[place] : null);
    if (place) return { text: line, rows: [hand], asks: [], why: [] };
    const f = nrSpacing(line); if (f) return { text: line, rows: [row(f, [], NR_FIELD[f.field])], asks: [], why: [] };
    if (!X) return { text: line, rows: [hand], asks: [], why: [] };
    const o = stReadNote(line, X); if (o.asks.length) return { text: line, rows: [], asks: o.asks, why: o.why };
    const rows = o.items.map(i => row(nrFit(i.change, M, i.members, takes), i.members, nrPlaceOf(M, i.members)));
    return { text: line, rows: !rows.length || o.why.length || o.unknown.length ? [...rows, hand] : rows, asks: [], why: [...o.why, ...(o.unknown.length ? [`${L('كلمات ما أعرفهاش', 'Words not known')}: ${o.unknown.join(L('، ', ', '))}`] : [])] };
  });
}

// ---------- sending ----------
const NR_BUCKET = () => S.sb.storage.from('design-notes');
/** changes for the station on model M, and the notes whose members are not in it */
function nrChanges(M, notes, rf) {
  const changes = [], lost = [];
  for (const n of notes) { const ids = st3Where(M, n, rf), moved = String(n.rf_job) !== String(rf); if (!ids.length || (moved && n.change.sets)) lost.push(n.id); else changes.push({ id: n.id, members: ids, change: n.change }); }
  return { changes, lost };
}
// STAAD strengthens other members only when the spacing changed the loads; with member notes alone it does what was asked and nothing else
async function nrDesign(ctx, row) {
  for (let r = row, i = 0; r && i < 20; i++) { if (r.kind === 'design') return r.id; const d = await sfDesign(ctx, r); if (d) return d.id; if (!r.parent_id) return null; const { data, error } = await S.sb.from('st_jobs').select('*').eq('id', r.parent_id).maybeSingle(); if (error) throw error; r = data; }
  return null;
}
async function nrSend(ctx, j, notes, takes, design, own) {                    // own: what RAFCO-Frame changed by itself, in words, kept with the check
 
  const { changes, lost } = nrChanges(await nrModel(j), notes.filter(n => nrWho(n, takes) === 'staad'), j.id), frame = notes.some(n => nrWho(n, takes) === 'frame');
  if (!changes.length && !frame) throw new Error(L('أماكن الملاحظات دي مش موجودة في الموديل الحالي. اكتبها من جديد.', 'The places of these notes are not in the present model. Write them again.'));
  ctx._stMore = { options: { propose: frame, ...(changes.length ? { changes } : {}) }, note_round: { notes: notes.map(n => n.id), lost, design, ...(own?.length ? { own: own.slice(0, 40) } : {}) } };
  try { await stSend(ctx, j, 'check', null); } finally { delete ctx._stMore; }
}
/** the sections on the screen as RAFCO-Frame's editor takes them: STAAD's final ones when RAFCO-Frame has not calculated them yet */
function nrSections(j, row) {
  const ap = row.kind === 'design' && String(row.rf_applied_job) !== String(j.id) ? syEditor(j.result?.sections, syGroups(row)) : stFull(j.result?.sections, { frames: {}, ewc: '' });
  if (ap.errors?.length) throw new Error(ap.errors.slice(0, 4).join('\n')); return { frames: ap.frames, ewc: ap.ewc || '' };
}
async function nrFrame(root, ctx, j, row, notes, takes, design) {
  const form = $('#rf-form', root), set = {}; for (const n of notes) if (nrWho(n, takes) === 'frame') set[n.change.field] = String(n.change.value);
  const ap = nrSections(j, row), was = {}; for (const k of Object.keys(set)) was[k] = String(stFields(ctx, j)?.[k] ?? '');
  const off = String(j.id).match(/^off:(\d+)$/); let opt = rfExtraOpt(form);
  if (off) { const { data, error } = await S.sb.from('rf_jobs').select('options').eq('id', Number(off[1])).maybeSingle(); if (error) throw error; opt = data?.options || {}; }
  const fields = { ...stFields(ctx, j), ...set }, cur = ctx.est(), res = await rfPost('/jobs', { fields, options: { ...opt, drawings: false, calcnote: true, model3d: false, ifc: false, shop: false, staad: true, staad_code: '2016', ...(rfHas('1.0.9') ? { folder: 'design' } : {}), editor: { mode: 'check', frames: ap.frames, ...(ap.ewc ? { ewc: ap.ewc } : {}), ...(Object.keys(set).length ? {} : dqHold(root, j)), source: 'Design notes ' + notes.map(n => n.id).join(',') } } });
  for (const [k, v] of Object.entries(set)) { const i = $(`[data-rf="${k}"]`, form); if (i) i.value = v; }
  const R = cur.inputs?._rframe || {}; cur.inputs = { ...cur.inputs, _rframe: { ...R, fields: { ...(R.fields || {}), ...fields }, job: res.id, st_prev: stPrev(ctx, j, res.id), st_shape: { job: res.id, shape: soShape(root, ctx) }, note_round: { job: res.id, notes: notes.map(n => n.id), design, sent: ap, set, was, at: new Date().toISOString() }, at: new Date().toISOString() } }; ctx.markDirty();
  rfPoll(root, ctx, res.id).catch(fail);
}
const nrPending = ctx => ctx.est().inputs?._rframe?.note_round;
const nrClear = ctx => { const cur = ctx.est(), { note_round: _n, ...R } = cur.inputs?._rframe || {}; cur.inputs = { ...cur.inputs, _rframe: R }; ctx.markDirty(); };
// RAFCO-Frame failed: stBack() has gone back to the earlier design, so the building data the notes changed go back too. A value that somebody changed since stays
function nrRestore(root, ctx, N) {
  const form = $('#rf-form', root), cur = ctx.est(), R = cur.inputs?._rframe || {}, f = { ...(R.fields || {}) };
  for (const [k, v] of Object.entries(N.set || {})) { if (String(f[k]) === String(v)) f[k] = N.was[k]; const i = form && $(`[data-rf="${k}"]`, form); if (i && String(i.value) === String(v)) i.value = N.was[k]; }
  cur.inputs = { ...cur.inputs, _rframe: { ...R, fields: f } }; ctx.markDirty();
}
/** before an approval is withdrawn: everything that the request needs, tried without changing anything */
async function nrReady(j, row, first) {
  const st = await stStation(); if (!st?.on) throw new Error(L('محطة STAAD مش متصلة دلوقتي. الاعتماد زي ما هو، وما اتبعتش حاجة.', 'The STAAD station is not connected now. The approval stands and nothing was sent.'));
  const [f, more] = stModels(j); if (!f || more) throw new Error(ST_ONE); if (stNeedsRail(await stDesign(j, f)) && !st.rail) throw new Error(stRailText(st)); await nrModel(j);
  if (first) { nrSections(j, row); try { await rfGet('/health'); } catch (e) { throw new Error(`${L('RAFCO-Frame مش بيرد دلوقتي. الاعتماد زي ما هو، وما اتبعتش حاجة', 'RAFCO-Frame does not answer now. The approval stands and nothing was sent')}: ${errText(e)}`); } }
}
/** why the notes cannot go now; empty = they can */
function nrStop(root, ctx, j, row, ap) {
  const form = $('#rf-form', root), mine = row && [row.rf_job, row.rf_applied_job].some(x => x && String(x) === String(j.id)), took = (row?.accepted || []).length > 0;
  if (row && ['queued', 'running'].includes(row.status)) return L('فيه طلب شغال على STAAD للمبنى ده. استناه يخلص.', 'A STAAD request of this building is under way. Wait for it.');
  if (nrPending(ctx)) return L('RAFCO-Frame شغال على ملاحظاتك.', 'RAFCO-Frame is working on your notes.');
  if (!ctx.ed) return L('شغلانة التصميم مقفولة للتعديل دلوقتي، فالملاحظات بتتسجل بس ما بتتبعتش. رجّعها للتنفيذ الأول.', 'The design job is closed for changes now, so notes are recorded but not sent. Return it to work first.');
  if (!mine) return L('الملاحظات بتتبعت على تصميم اتفحص على STAAD. صمّم المبنى الأول.', 'Notes go out on a design that STAAD has checked. Design the building first.');
  if (form && $('[data-rf]', form) && (stChanged(rfFields(form), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j))) return L('بيانات المبنى اتغيرت بعد التصميم. صمّم تاني الأول.', 'The building data changed after the design. Design again first.');
  if (row.kind === 'design' && String(row.rf_applied_job) !== String(j.id) && row.status !== 'done') return L('تصميم STAAD ما كملش، فمفيش قطاعات تتبعت عليها الملاحظات.', 'The STAAD design did not finish, so there are no sections to send the notes on.');
  if (row.kind !== 'design' && String(row.rf_job) === String(j.id)) {
    if (row.status === 'done' && row.decision === 'pending' && (row.result?.proposals || []).length) return L('اعتمد القطاعات المقترحة أو رجّعها الأول، وبعدها ابعت ملاحظات جديدة.', 'Approve the proposed sections or send them back first, then send new notes.');
    if (took) return L('القطاعات المعتمدة لسه ما رجعتش من RAFCO-Frame.', 'The approved sections are not back from RAFCO-Frame yet.');
  }
  if (nrApproved(row) && !ap.me) return `${L('المبنى معتمد. الملاحظات عليه بيبعتها', 'The building is approved. Notes on it are sent by')}: ${ap.names.join(L(' أو ', ' or '))}`;
  return '';
}
const nrApproved = row => row?.status === 'done' && row.decision === 'approved' && !(row.accepted || []).length;
async function nrGo(root, ctx, j, row, ap, notes, takes) {
  const by = {}; for (const n of notes) if (nrWho(n, takes) === 'frame') { if (by[n.change.field] != null && by[n.change.field] !== n.change.value) throw new Error(`${NR_FIELD[n.change.field]}: ${L('فيه ملاحظتين بقيمتين مختلفتين. علّم على واحدة بس.', 'two notes give different values. Tick only one.')}`); if (!rfDef(n.change.field)) throw new Error(`${NR_FIELD[n.change.field]}: ${L('نسخة RAFCO-Frame المتصلة ما فيهاش الخانة دي', 'the connected RAFCO-Frame has no such field')}`); by[n.change.field] = n.change.value; }
  const staad = notes.filter(n => nrWho(n, takes) === 'staad'), first = Object.keys(by).length > 0 || (row.kind === 'design' && String(row.rf_applied_job) !== String(j.id));
  if (staad.length && /^hot/i.test(String(stFields(ctx, j)?.member_type ?? '').trim())) throw new Error(L('المبنى hot rolled، وSTAAD ما بيغيّرش قطاعاته من الملاحظات لسه.', 'The building is hot rolled, and STAAD does not change its sections from notes yet.'));
  if (staad.length) { const { lost } = nrChanges(await nrModel(j), staad, j.id); if (lost.length) throw new Error(`${L('أماكن الملاحظات دي مش موجودة في الموديل الحالي. اقفلها واكتبها من جديد', 'The places of these notes are not in the present model. Close them and write them again')}: ${lost.map(i => staad.find(n => n.id === i).body.slice(0, 60)).join(' · ')}`); }
  const design = await nrDesign(ctx, row), held = nrApproved(row);
  if (held) {
    await nrReady(j, row, first);
    if (!await confirmBox(L('المبنى معتمد. لو بعت الملاحظات، الاعتماد هيتسحب والرسومات والنوتة هيقفوا لحد اعتماد جديد. مفيش ملف بيتمسح. تبعت؟', 'The building is approved. Sending the notes withdraws the approval, and its drawings and note stop until a new one. No file is deleted. Send?'))) return false;
    const { error } = await S.sb.rpc('st_withdraw', { p_job: row.id, p_note: `${RD_TAG} ${notes.map(n => '• ' + (n.body || '').replace(/[•\n]/g, ' ').slice(0, 200)).join(' ')}`.slice(0, 1500) }); if (error) throw error;
  }
  try { if (first) await nrFrame(root, ctx, j, row, notes, takes, design); else await nrSend(ctx, j, notes, takes, design); }
  catch (e) { throw held ? new Error(`${L('الاعتماد اتسحب، بس الملاحظات ما اتبعتتش. هي متسجلة، ابعتها تاني', 'The approval was withdrawn, but the notes were not sent. They are recorded; send them again')}: ${errText(e)}`) : e; }
  return true;
}

// ---------- what came of each note ----------
async function nrRounds(model) { const { data, error } = await S.sb.from('st_jobs').select('id,kind,parent_id,status,decision,accepted,note_round,changes:result->changes,blocked:result->blocked_by').eq('model_id', model).order('id'); if (error) throw error; return data || []; }
/** { k: new | busy | wait | done | no | hand, t } */
function nrState(n, rounds, takes, ctx, j) {
  const who = nrWho(n, takes), r = [...rounds].reverse().find(x => x.note_round?.notes?.includes(n.id));
  if (nrPending(ctx)?.notes?.includes(n.id)) return { k: 'busy', t: L('RAFCO-Frame شغال عليها', 'RAFCO-Frame is working on it') };
  if (!r) return who === 'hand' ? { k: 'hand', t: n.kind === 'change' ? L('STAAD لسه ما بينفذش النوع ده لوحده، فالمهندس ينفذه', 'STAAD does not carry out this kind by itself yet, so an engineer does') : L('عند المهندس', 'With the engineer') } : { k: 'new', t: L('لسه ما اتبعتتش', 'Not sent yet') };
  if (['queued', 'running'].includes(r.status)) return { k: 'busy', t: L('STAAD شغال عليها', 'STAAD is working on it') };
  if (r.status !== 'done') return { k: 'no', t: L('الطلب ما كملش. ابعتها تاني.', 'The request did not finish. Send it again.') };
  if (n.change?.type === 'frame_field') { const v = Number(stFields(ctx, j)?.[n.change.field]); if (v !== n.change.value) return { k: 'no', t: L('مش مطبقة في التصميم الحالي', 'Not in the present design') }; }
  else { if (r.note_round.lost?.includes(n.id)) return { k: 'no', t: L('ما اتبعتتش: مكانها مش موجود في الموديل الجديد', 'Not sent: its place is not in the new model') };
    const c = (Array.isArray(r.changes) ? r.changes : []).find(x => Number(x?.id) === n.id); if (!c) return { k: 'no', t: L('STAAD ما ردش على الملاحظة دي', 'STAAD gave no answer to this note') };
    if (c.applied !== true) return { k: 'no', t: `${L('STAAD ما نفذهاش', 'STAAD did not carry it out')}: ${c.reason || L('من غير سبب', 'no reason given')}` };
    const m = (c.members || []).length, asked = (n.members || []).length; r.more = c.type === 'unbraced' ? L('لازم مهندس يضيف التثبيت ده في RAFCO-Frame', 'An engineer must add this bracing in RAFCO-Frame') : '';
    r.wide = m > asked ? `${L('التعديل شمل', 'The change covers')} ${m} ${L('عضو بدل', 'members instead of')} ${asked}${L('، عشان الفريمات المتشابهة ليها نفس القطاع', ', because similar frames share a section')}` : ''; r.rule = (Array.isArray(c.breaks) ? c.breaks : []).map(b => b?.text).filter(Boolean).map(t => `<span class="pill out">${L('ضد قاعدة', 'Breaks a rule')}</span> ${esc(t)}`).join('<br>');
    const far = (Array.isArray(c.over) ? c.over : []).length, side = !far && Array.isArray(c.over) && (r.blocked || []).includes('changes_over');      // the member that goes over can be a neighbour of the one that was changed
    r.over = far ? `<span class="pill out">${L('عدّى الحد', 'Over the limit')}</span> ${far} ${L('عضو بعد التعديل', 'members after the change')}${Number(c.ratio_after) ? ` (<bdi dir="ltr">${fmt(c.ratio_after)}</bdi>)` : ''}` : side ? `<span class="pill out">${L('المبنى عدّى الحد', 'The building goes over a limit')}</span> ${L('في عضو تاني بعد التعديلات المطلوبة', 'at another member after the requested changes')}` : ''; r.kg = Number(c.delta_kg) ? `<bdi dir="ltr">${c.delta_kg > 0 ? '+' : ''}${fmt(c.delta_kg)} kg</bdi>` : ''; }
  const extra = n.change?.type === 'frame_field' ? '' : [r.over, r.wide, r.kg, r.more, r.rule].filter(Boolean).join(' · '), say = (k, t) => ({ k, t, extra });
  // closed by this check or by a later one of the same sections. A new design chooses every section again, so an earlier member request no longer holds
  const later = rounds.filter(x => x.id > r.id), again = later.some(x => x.kind === 'design' && x.status === 'done'), closed = later.some(x => x.status === 'done' && x.decision === 'approved' && !(x.accepted || []).length);
  if (again && n.change?.type !== 'frame_field') return say('no', L('المبنى اتصمّم من جديد بعدها. ابعتها تاني', 'The building was designed again after it. Send it again'));
  if (r.decision === 'partial') return say('wait', L('اتنفذت، واتعتمد جزء من القطاعات بس. راجعها', 'Carried out, but only part of the sections was approved. Check it'));
  if (closed && r.decision !== 'rejected') return say('done', L('اتنفذت واتعتمدت', 'Carried out and approved'));
  if (r.decision === 'rejected' && !(n.change?.type === 'frame_field' && closed)) return say('no', L('اتنفذت، بس النتيجة رجعت من غير اعتماد', 'Carried out, but the result was sent back'));
  if (r.decision === 'pending') return say('wait', L('اتنفذت، ومستنية الاعتماد', 'Carried out, waiting for approval'));
  if (!(r.accepted || []).length) return say('done', L('اتنفذت واتعتمدت', 'Carried out and approved'));
  return closed ? say('done', L('اتنفذت واتعتمدت', 'Carried out and approved')) : say('wait', L('القطاعات اتعمدت، وناقص الفحص النهائي', 'The sections are approved; the final check is left'));
}

/** proposed sections against the building's depth limits and the notes that earlier rounds carried out: STAAD does not get those again */
function nrBreaks(ctx, row, rounds, notes, M) {
  const P = (row?.result?.proposals || []), d = syDepth(ctx), lim = v => (String(v ?? '').trim() === '' ? null : Number(v)), o = [], dep = p => Math.max(0, ...(p.sections || []).flatMap(s => (Array.isArray(s?.new) ? [s.new[0], s.new[2]] : []).map(Number).filter(isFinite))), low = p => Math.min(...(p.sections || []).flatMap(s => (Array.isArray(s?.new) ? [s.new[0], s.new[2]] : []).map(Number).filter(v => v > 0)));
  const again = Math.max(0, ...rounds.filter(r => r.kind === 'design' && r.status === 'done').map(r => r.id)), old = rounds.filter(r => r.id < row?.id && r.id > again && r.note_round && r.decision !== 'rejected').flatMap(r => (Array.isArray(r.changes) ? r.changes : []).filter(c => c?.applied === true).map(c => notes.find(n => n.id === Number(c.id)))).filter(n => n?.change);
  for (const p of P) { const k = /^c/.test(p.group) ? 'col' : /^r/.test(p.group) ? 'raf' : '', a = lim(d[k + '_min']), b = lim(d[k + '_max']), D = dep(p), say = t => o.push(`${stPiece(p)}: ${t}`);
    if (k && D && ((b != null && D > b + .5) || (a != null && low(p) < a - .5))) say(`${L('العمق بره حدود المبنى', 'the depth is outside the limits of the building')} (${Math.round(D)} mm)`);
    for (const n of old) { const c = n.change, q = p.new || {}, t = [q.outer_flange?.[1], q.inner_flange?.[1]].map(Number); if (!st3Where(M, n, row.rf_job).some(m => (p.members || []).includes(m))) continue;
      if (c.type === 'keep' || (c.type === 'max_depth' && D > c.mm + .5) || (c.type === 'min_thickness' && ((c.flange != null && t.some(v => v < c.flange - .01)) || (c.web != null && Number(q.web) < c.web - .01)))) say(`${L('عكس ملاحظة سابقة', 'against an earlier note')}: ${(n.body || '').slice(0, 80) || L('طلب تعديل', 'change request')}`); } }
  return o;
}

// ---------- the box ----------
const NR_PILL = { new: 'gray', busy: 'ret', wait: 'ret', done: 'in', no: 'out', hand: 'gray' }, NR_NAME = { staad: 'STAAD', frame: 'RAFCO-Frame', hand: L('المهندس', 'Engineer') }, NR_URL = new Map();
async function nrPic(img, path) { try { if (!NR_URL.has(path)) { const { data, error } = await NR_BUCKET().download(path); if (error) throw error; NR_URL.set(path, URL.createObjectURL(data)); } img.src = NR_URL.get(path); } catch (e) { img.replaceWith(Object.assign(document.createElement('span'), { className: 'muted', textContent: L('الصورة ما اتفتحتش', 'The picture could not be opened') })); } }
function nrShow(path, name) { const m = modal({ wide: true, title: name || L('صورة', 'Picture'), body: '<img alt="" style="max-width:100%;display:block;margin:auto">' }); nrPic($('img', m.el), path); }
function nrMake(root) {                                                   // made once for each open building, so a repaint does not wipe what is being written
  const x = document.createElement('div'); x.id = 'nr-box'; x.className = 'panel wide'; x.style.marginTop = '12px'; x._pics = [];
  x.innerHTML = `<h4>📝 ${L('ملاحظاتك على التصميم', 'Your notes on the design')}</h4><div id="nr-list"></div>
    <div id="nr-form" style="margin-top:12px"><div class="ef"><label for="nr-text">${L('اكتب ملاحظاتك، كل ملاحظة في سطر', 'Write your notes, one on each line')}</label><textarea id="nr-text" rows="4" maxlength="4000" style="width:100%;box-sizing:border-box" placeholder="${L('عمق كل الأعمدة ما يزيدش عن 800\nالمسافة بين المدادات 1.2 م\nوصلة الركبة محتاجة مراجعة', 'depth of all columns no more than 800\npurlin spacing 1.2 m\nthe knee connection needs a review')}"></textarea></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px"><select id="nr-place" style="width:auto" aria-label="${L('الملاحظة على', 'The note is on')}"><option value="">${L('على المبنى', 'On the building')}</option>${Object.entries(NR_PLACE).map(([k, t]) => `<option value="${k}">${L('على', 'On a')} ${esc(t.toLowerCase())}</option>`).join('')}</select>
      <label class="btn ghost sm" style="cursor:pointer">📎 ${L('أضف صورة', 'Add a picture')}<input id="nr-file" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></label><span class="muted">${L('أو الصق الاسكرين شوت بـ Ctrl+V', 'or paste a screenshot with Ctrl+V')}</span><button class="btn sm" id="nr-add">${L('سجّل', 'Record')}</button></div>
    <div id="nr-3d" style="margin-top:8px" hidden><button class="btn ghost sm" id="nr-3dgo">🧊 ${L('أو علّم على العضو في الـ 3D', 'Or mark the member in the 3D model')}</button> <span class="muted">${L('الملاحظة بتنزل هنا في نفس القايمة', 'the note comes into this same list')}</span></div>
    <div id="nr-pics" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"></div><div id="nr-read" aria-live="polite"></div></div><div id="nr-send" style="margin-top:12px"></div>`;
  const pics = $('#nr-pics', x), paint = () => { pics.innerHTML = x._pics.map((f, i) => `<span style="position:relative"><img alt="${esc(f.name)}" src="${f._u ||= URL.createObjectURL(f)}" style="height:70px;border:1px solid #d9dfe8;border-radius:6px"><button class="btn ghost sm" data-npx="${i}" aria-label="${L('شيل الصورة', 'Remove the picture')}" style="position:absolute;top:2px;inset-inline-end:2px;padding:0 6px">×</button></span>`).join(''); $$('[data-npx]', pics).forEach(b => b.onclick = () => { x._pics.splice(Number(b.dataset.npx), 1); paint(); }); };
  x._paint = paint; const take = list => { x._pics.push(...nrPicsOk(list, x._pics.length)); paint(); };
  $('#nr-file', x).onchange = e => { take([...e.target.files]); e.target.value = ''; }; $('#nr-text', x).addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); take(f); } }); $('#nr-text', x).oninput = () => { $('#nr-read', x).innerHTML = ''; };
  root._nr = x; return x;
}
/** the pictures that may be added to `have` others; says why the rest may not */
function nrPicsOk(list, have) {
  const o = []; for (const f of list) { if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { fail(new Error(L('الصور PNG أو JPG بس', 'Pictures must be PNG or JPG'))); continue; } if (f.size > NR_MB * 1048576) { fail(new Error(`${L('الصورة أكبر من', 'The picture is larger than')} ${NR_MB} MB`)); continue; } if (have + o.length >= NR_PICS) { fail(new Error(`${L('أقصى عدد صور', 'At most')} ${NR_PICS}`)); break; } o.push(f); }
  return o;
}
async function nrUpload(files) {
  const paths = []; for (const f of files) { if (!f._p) { const p = `${S.user.id}/${crypto.randomUUID()}.${{ 'image/png': 'png', 'image/webp': 'webp' }[f.type] || 'jpg'}`, { error } = await NR_BUCKET().upload(p, f, { contentType: f.type }); if (error) throw error; f._p = p; } paths.push([f._p, f.name.slice(0, 200)]); }
  return paths;
}
async function nrAttach(ids, paths) { const { error } = await S.sb.from('design_note_pics').insert(ids.flatMap(id => paths.map(([path, name]) => ({ note_id: id, path, name })))); if (error) throw error; }
async function nrSave(x, rows, model, rf) {
  const paths = await nrUpload(x._pics);                                  // first the pictures: when one fails, nothing was recorded and the words are still there
  const { data, error } = await S.sb.from('design_notes').insert(rows.length ? rows : [{ model_id: model, kind: 'note', body: L('ملاحظة بالصورة', 'Note in the picture'), rf_job: rf, change: null, members: [], spots: [], place: null }]).select('id'); if (error) throw error;
  $('#nr-text', x).value = ''; $('#nr-read', x).innerHTML = ''; x._pics = []; x._paint();
  if (paths.length) try { await nrAttach(data.map(n => n.id), paths); } catch (e) { throw new Error(`${L('الملاحظة اتسجلت من غير الصورة', 'The note was recorded without its picture')}: ${errText(e)}`); }
}
async function nrDraw(box, root, ctx, j, row, st, ap) {
  const model = ctx.est().id, takes = NR_TYPES, [notes, rounds] = await Promise.all([st3Notes(model), nrRounds(model)]), top = notes.filter(n => !n.parent_id), last = [...rounds].reverse().find(r => r.note_round)?.note_round?.notes || [], shown = top.filter(n => n.status === 'open' || last.includes(n.id)); let pics = [];
  if (shown.length) { const { data, error } = await S.sb.from('design_note_pics').select('note_id,path,name').in('note_id', shown.map(n => n.id)).order('id'); if (error) throw error; pics = data || []; }
  if (!box.isConnected) return; const x = root._nr || nrMake(root), act = x.contains(document.activeElement) ? document.activeElement : null, keep = new Map($$('[data-nrs]', x).map(i => [Number(i.dataset.nrs), i.checked])), again = () => stPanel(box, root, ctx, j).catch(fail);
  const T = shown.map(n => ({ n, who: nrWho(n, takes), s: nrState(n, rounds, takes, ctx, j) })), can = t => t.n.status === 'open' && t.who !== 'hand' && ['new', 'no'].includes(t.s.k);
  $('#nr-list', x).innerHTML = T.map(({ n, who, s }, i) => `<div data-nrn="${n.id}" style="display:flex;gap:8px;align-items:flex-start;padding:8px 0;border-bottom:1px solid #e6eaf1">${can(T[i]) ? `<input type="checkbox" data-nrs="${n.id}" aria-label="${L('ابعت الملاحظة دي', 'Send this note')}" ${(keep.get(n.id) ?? s.k === 'new') ? 'checked' : ''}>` : ''}<div style="flex:1;min-width:0"><div dir="auto" style="white-space:pre-line">${esc(n.body)}</div>
      ${n.kind === 'change' ? `<div class="muted">${st3ChTxt(n.change)}${(n.members || []).length ? ` · ${esc(n.place || '')}` : ''}</div>` : n.place ? `<div class="muted">${esc(n.place)}</div>` : ''}
      <div style="margin-top:4px"><span class="pill gray">${NR_NAME[who]}</span> <span class="pill ${NR_PILL[s.k]}" data-nrk="${s.k}">${esc(s.t)}</span>${s.extra ? `<div class="muted">${s.extra}</div>` : ''}</div>
      ${notes.filter(r => r.parent_id === n.id).map(r => `<div style="margin-top:6px;padding-inline-start:10px;border-inline-start:3px solid #d9dfe8"><span dir="auto">${esc(r.body)}</span> <span class="muted">${esc(r.created_by_name || '')}</span></div>`).join('')}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${pics.filter(p => p.note_id === n.id).map(p => `<button class="btn ghost sm" data-nrp="${esc(p.path)}" title="${esc(p.name || '')}" style="padding:2px"><img alt="${esc(p.name || L('صورة', 'Picture'))}" style="height:56px;display:block"></button>`).join('')}${n.status === 'open' && n.created_by === S.user.id && s.k !== 'busy' ? `<label class="btn ghost sm" style="cursor:pointer">📎 ${L('صورة', 'Picture')}<input type="file" data-nrq="${n.id}" accept="image/png,image/jpeg,image/webp" multiple hidden></label>` : ''}</div></div>
      ${n.status === 'open' && (n.created_by === S.user.id || ap.me) && s.k !== 'busy' ? `<button class="btn ghost sm" data-nrc="${n.id}">${L('اقفلها', 'Close')}</button>` : n.status === 'closed' ? `<span class="muted">${L('اتقفلت', 'Closed')}</span>` : ''}</div>`).join('') || `<div class="muted">${L('لسه مفيش ملاحظات.', 'No notes yet.')}</div>`;
  $$('[data-nrp]', x).forEach(b => { nrPic($('img', b), b.dataset.nrp); b.onclick = () => nrShow(b.dataset.nrp, b.title); });
  $$('[data-nrc]', x).forEach(b => b.onclick = async () => { const { error } = await S.sb.rpc('st_note_close', { p_note: Number(b.dataset.nrc), p_closed: true }); if (error) fail(error); again(); });
  // a picture on a note that is already recorded, such as one made in the 3D review
  $$('[data-nrq]', x).forEach(i => i.onchange = async () => { try { const id = Number(i.dataset.nrq), f = nrPicsOk([...i.files], pics.filter(p => p.note_id === id).length); i.value = ''; if (f.length) await nrAttach([id], await nrUpload(f)); } catch (e) { fail(e); } again(); });
  const three = $('#st-3c', box) || $('#st-3d', box); $('#nr-3d', x).hidden = !three; $('#nr-3dgo', x).onclick = () => three?.click();   // the present design first; the last check when it is the present one
  // writing: what was understood is shown before anything is recorded
  const model0 = async () => { try { return await nrModel(j); } catch (e) { return null; } }, rd = $('#nr-read', x), read = async () => {
    const text = $('#nr-text', x).value.trim(), place = $('#nr-place', x).value; if (!text && !x._pics.length) throw new Error(L('اكتب الملاحظة أو ضيف صورة الأول', 'Write the note or add a picture first')); if (!text) { await nrSave(x, [], model, String(j.id)); return again(); }
    const R = nrRead(text, await model0(), String(j.id), model, takes, place), rows = R.flatMap(r => r.rows), asks = R.flatMap((r, i) => r.asks.map(a => ({ ...a, i })));
    if (!asks.length && rows.every(r => r.kind === 'note') && !R.some(r => r.why.length)) { await nrSave(x, rows, model, String(j.id)); toast(L('اتسجلت، وهتروح للمهندس ✔', 'Recorded for the engineer ✔')); return again(); }
    rd.innerHTML = `<div class="msg wait" style="margin-top:8px"><b>${L('فهمت كده', 'Understood as')}</b><ul style="margin:6px 0">${R.map(r => `<li><span dir="auto">${esc(r.text)}</span>${r.rows.map(q => `<div class="muted">← ${NR_NAME[nrWho(q, takes)]}: ${q.kind === 'change' ? `${st3ChTxt(q.change)}${q.members.length ? ` · ${esc(q.place)}` : ''}` : L('هتتساب للمهندس زي ما هي', 'left for the engineer as written')}</div>`).join('')}${r.why.map(w => `<div class="muted">${esc(w)}</div>`).join('')}</li>`).join('')}</ul>
      ${asks.map((a, k) => `<div style="margin-top:6px"><b>${esc(a.q)}</b> ${a.opts.map((o, y) => `<button class="btn ghost sm" data-nro="${k},${y}">${esc(o.t)}</button>`).join(' ')}${a.num ? ` <input data-nrv="${k}" inputmode="decimal" size="6" style="width:auto" aria-label="${esc(a.q)}"> <button class="btn ghost sm" data-nrm="${k}">${L('تمام', 'OK')}</button>` : ''}</div>`).join('')}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${asks.length ? '' : `<button class="btn sm" id="nr-yes">${L('أيوه، سجّلها', 'Yes, record')}</button>`}<button class="btn ghost sm" id="nr-hand">${L('لأ، سيبها كلها للمهندس', 'No, leave them all for the engineer')}</button></div><div class="muted" style="margin-top:4px">${L('أو صحّح الكلام فوق ودوس سجّل تاني.', 'Or correct the words above and press Record again.')}</div></div>`;
    const swap = (i, t) => { const a = text.split(/\n+/).map(v => v.trim()).filter(Boolean); a[i] = t; $('#nr-text', x).value = a.join('\n'); return read(); }, on = (q, fn) => $$(q, rd).forEach(b => b.onclick = async () => { try { await fn(b); } catch (e) { fail(e); } });
    on('#nr-yes', async () => { await nrSave(x, rows, model, String(j.id)); again(); }); on('#nr-hand', async () => { await nrSave(x, R.map(r => ({ model_id: model, kind: 'note', body: r.text, change: null, rf_job: String(j.id), members: [], spots: [], place: place ? NR_PLACE[place] : null })), model, String(j.id)); again(); });
    on('[data-nro]', b => { const [k, y] = b.dataset.nro.split(',').map(Number); return swap(asks[k].i, asks[k].opts[y].text); });
    on('[data-nrm]', b => { const k = Number(b.dataset.nrm), v = $(`[data-nrv="${k}"]`, rd).value.trim().replace(',', '.'); if (!/^\d+(\.\d+)?$/.test(v)) throw new Error(L('اكتب رقم', 'Enter a number')); return swap(asks[k].i, asks[k].num.text.replace('%', v)); });
  };
  const add = $('#nr-add', x); add.onclick = async () => { try { await read(); } catch (e) { fail(e); } };               // app.js holds a button while its work runs
  // sending
  const send = $('#nr-send', x), stop = nrStop(root, ctx, j, row, ap), some = T.some(can), held = !takes.length && T.some(t => t.n.status === 'open' && t.n.kind === 'change' && t.n.change.type !== 'frame_field');
  const extra = row?.note_round && !row.note_round.fix && row.status === 'done' ? (row.result?.proposals || []).filter(p => !(row.result?.changes || []).some(c => c?.applied === true && (c.members || []).some(m => (p.members || []).includes(m)))).length : 0;
  let against = []; if (row?.note_round && row.status === 'done' && row.decision === 'pending' && String(row.rf_job) === String(j.id) && (row.result?.proposals || []).length) against = nrBreaks(ctx, row, rounds, notes, await nrModel(j));
  send.innerHTML = `${against.length ? `<div class="msg err" id="nr-against"><b>${L('راجع قبل الاعتماد: قطاعات مقترحة عكس اللي طلبته قبل كده', 'Check before approving: proposed sections against what you asked for before')}</b><ul style="margin:4px 0 0">${against.slice(0, 8).map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}${root._nrSay ? `<div class="msg err" id="nr-say">${esc(root._nrSay)}</div>` : ''}${extra ? `<div class="msg wait" id="nr-extra">${L('فيه قطاعات مقترحة ما طلبتهاش، عددها', 'Some proposed sections were not asked for in your notes')}: ${extra}. ${L('STAAD قوّاها لأن الأحمال اتغيرت.', 'STAAD strengthened them because the loads changed.')}</div>` : ''}${held ? `<div class="msg wait" id="nr-held">${L('محطة STAAD الحالية لسه ما بتعلنش إنها بتنفذ ملاحظات القطاعات، فالمهندس ينفذها لحد ما المحطة تتحدث.', 'The present STAAD station does not say that it carries out section notes, so an engineer does until it is updated.')}</div>` : ''}
    ${some ? stop ? `<div class="msg wait" id="nr-stop">${esc(stop)}</div>` : `<button class="btn" id="nr-go">▶ ${L('ابعت الملاحظات للتنفيذ', 'Send the notes to be carried out')} <span id="nr-n"></span></button>` : ''}`;
  const go = $('#nr-go', send), pick = () => T.filter(can).map(t => t.n).filter(n => $(`[data-nrs="${n.id}"]`, x)?.checked), cnt = () => { if (!go) return; const p = pick(); $('#nr-n', go).textContent = `(${p.length})`; go.disabled = !p.length; }; $$('[data-nrs]', x).forEach(i => i.onchange = cnt); cnt();
  if (go) go.onclick = async () => { root._nrSay = ''; let sent = false; try { sent = await nrGo(root, ctx, j, row, ap, pick(), takes); } catch (e) { root._nrSay = errText(e); } if (!nrPending(ctx) || !sent) again(); };
  const at = $('.panel', box); if (at && x.previousElementSibling !== at) { const s = act && 'selectionStart' in act ? [act.selectionStart, act.selectionEnd] : null; at.after(x); if (act?.isConnected) { act.focus({ preventScroll: true }); if (s && s[0] != null) act.setSelectionRange(...s); } }
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
  const N = ctx.design && ctx.ed && nrPending(ctx);
  if (N && j?.result && String(N.job) === String(j.id) && !root._nrBusy) {                         // RAFCO-Frame is ready with the notes: its model goes to STAAD, once
    root._nrBusy = true; nrClear(ctx);
    try { if (Date.now() - new Date(N.at).getTime() > SO_AGE) throw new Error(L('حساب RAFCO-Frame فات عليه أكتر من يوم، فما اتبعتش لوحده. راجعه وابعت الملاحظات تاني.', 'The RAFCO-Frame run is more than a day old, so it was not sent by itself. Check it and send the notes again.'));
      const bad = N.sent ? stDiffer(N.sent, j) : []; if (bad.length) throw new Error(`${L('RAFCO-Frame رجّع قطاعات غير اللي اتبعتت له، فما اتبعتش حاجة لـ STAAD. الأجزاء', 'RAFCO-Frame came back with other sections than it was sent, so nothing went to STAAD. Parts')}: ${bad.slice(0, 6).join('، ')}`);
      const last = await stLast(ctx); if (String(last?.rf_job) !== String(j.id)) { NR_TYPES = nrTakes(await stStation()); const all = await st3Notes(ctx.est().id); await nrSend(ctx, j, all.filter(n => N.notes.includes(n.id)), NR_TYPES, N.design ?? null, N.sent ? fxSelf(N.sent, j) : []); } }
    catch (e) { root._nrSay = errText(e); } finally { root._nrBusy = false; }
  } else if (N && j && String(N.job) !== String(j.id)) {                                          // "gone" can be a lost connection, so it ends the wait only after a day
    const s = await stFrameState(N.job); if (['error', 'cancelled'].includes(s) || (s === 'gone' && Date.now() - new Date(N.at).getTime() > SO_AGE)) { nrClear(ctx); nrRestore(root, ctx, N); root._nrSay = L('RAFCO-Frame ما كملش الحساب على ملاحظاتك، والتصميم رجع زي ما كان. ابعت الملاحظات تاني، ولو اتكررت راجع بيانات المبنى.', 'RAFCO-Frame did not finish with your notes, and the earlier design is back. Send the notes again; if it happens again, check the building data.'); }
  }
  await base(box, root, ctx, j); if (!ctx.design || !box.isConnected || !j?.result) return;
  try {
    const [row, st, ap] = await Promise.all([stLast(ctx), stStation(), stApproval()]); if (!box.isConnected) return; NR_TYPES = nrTakes(st);
    // approved here: the sections go to RAFCO-Frame and its model to the final check without two more buttons
    if (row?.note_round) { const ok = $('#st-ok', box); if (ok) ok.addEventListener('click', () => { NR_ASK = { id: row.id, at: Date.now() }; }, true); }
    if (NR_ASK && row && NR_ASK.id === row.id && ['approved', 'partial'].includes(row.decision)) { if (Date.now() - NR_ASK.at < 60000) NR_AUTO = row.id; NR_ASK = null; }
    if (NR_AUTO && row?.id === NR_AUTO) { const rf = $('#st-rf', box), go = $('#st-go', box); if (rf && !row.rf_applied_job && root._nrRf !== row.id) { root._nrRf = row.id; rf.click(); } else if (go && String(row.rf_applied_job) === String(j.id)) { NR_AUTO = 0; go.click(); } }
    await nrDraw(box, root, ctx, j, row, st, ap);
  } catch (e) { if (stNet(e)) return; console.error(e); if (box.isConnected && !$('#nr-err', box)) $('.panel', box)?.insertAdjacentHTML('afterend', `<div class="msg err" id="nr-err">${L('خانة الملاحظات ما اتفتحتش', 'The notes box could not be opened')}: ${esc(errText(e))}</div>`); }
}; }
