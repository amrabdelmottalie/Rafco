/* RAFCO ERP — is the model that STAAD passed still the right one after RAFCO-Frame's run on STAAD's final sections? (TRIAL, not released)
   When STAAD changes a depth, places and loads that hang on that depth move too: the offset of a stepped column, the lever of a crane bracket or of a mezzanine beam.
   RAFCO-Frame writes them anew in the run that calculates the connections. This compares that run's STAAD file with final.std. When they differ, the drawings and the note
   are on hold, and the engineer sends the corrected model to STAAD. That check is a request of its own ('check' on that run), so its approval opens the drawings and the note.
   Loads that come from the building's weight only (seismic, notional) never hold anything: an increase is said on the screen.
   Also: a building with a crane goes to STAAD as a design only when design.json lists the crane, because only then does the station keep the column depths that the crane loads were written for;
   and the approver is told about loads that the station leaves as they were written.
   Loaded after design_geometry.js. No SQL: the comparison is made in the browser, the server does not know it. */
'use strict';
const SM_POS = 0.002, SM_TOL = 0.01, SM_MIN = 0.02;                       // 2 mm; 1 % and at least 0.02 kN, kN·m or kN/m, for the rounding in the files
const smNear = (a, b) => Math.abs(a - b) <= Math.max(SM_MIN, SM_TOL * Math.max(Math.abs(a), Math.abs(b)));

// the loads of a .std: load cases with the loads on joints and members, in kN and m
function smLoads(text) {
  const LEN = { METER: 1, METRE: 1, MMS: .001, MM: .001, CM: .01 }, FOR = { KN: 1, NEWTON: .001 }, out = new Map(); let len = 1, frc = 1, mode = '', cur = null, buf = '';
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (raw[0] === '*') continue; const s = raw.trim(); if (/(^|\s)-$/.test(s)) { buf += s.slice(0, -1).trim() + ' '; continue; }
    const l = (buf + s).trim(); buf = ''; if (!l) continue; let m;
    if (l.startsWith('UNIT ')) { for (const w of l.split(/\s+/).slice(1)) { if (LEN[w]) len = LEN[w]; else if (FOR[w]) frc = FOR[w]; else throw new Error('unit ' + w); } continue; }
    if (/^LOAD (LIST|COMB)/.test(l) || /^(PDELTA|PERFORM|PARAMETER|FINISH)\b/.test(l)) { cur = null; continue; }
    if ((m = l.match(/^LOAD (\d+)\b(?:\s+LOADTYPE\s+(.*?))?(?:\s+TITLE\s+(.*))?$/))) { cur = { id: +m[1], type: m[2] || '', title: m[3] || '', joint: [], member: [], other: [] }; out.set(cur.id, cur); mode = ''; continue; }
    if (!cur) continue;
    if (l === 'JOINT LOAD' || l === 'MEMBER LOAD' || l === 'REPEAT LOAD') { mode = l[0]; continue; }
    if (mode === 'R') { cur.other.push(l); continue; }
    m = l.match(/^([\d TO]+?)\s+(?!TO\b)([A-Z].*)$/); const ids = m && st3Ids(m[1].split(/\s+/)), q = m && m[2].split(/\s+/);
    if (m && mode === 'J' && q.length % 2 === 0 && q.every((x, i) => (i % 2 ? isFinite(+x) : /^[FM][XYZ]$/.test(x)))) for (const id of ids) for (let i = 0; i < q.length; i += 2) cur.joint.push([id, q[i], +q[i + 1] * frc * (q[i][0] === 'M' ? len : 1)]);
    else if (m && mode === 'M' && /^(UNI|CON|UMOM|CMOM|LIN|TRAP)$/.test(q[0]) && q.slice(2).every(x => isFinite(+x))) for (const id of ids) cur.member.push([id, `${q[0]} ${q[1]}`, q.slice(2).map(Number), len === 1 && frc === 1]);
    else cur.other.push(l);
  }
  return out;
}

// what differs between the model that STAAD passed (a) and the one RAFCO-Frame writes for the same sections (b)
function smDiff(ta, tb) {
  const A = st3Read(ta), B = st3Read(tb), hold = [], note = [], to = new Map(), left = new Set(B.J.keys()), dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), mm = v => `${Math.round(v * 1000)} mm`;
  for (const [i, p] of A.J) { const n = left.has(i) && dist(p, B.J.get(i)) <= SM_POS ? i : [...left].find(k => dist(p, B.J.get(k)) <= SM_POS); if (n != null) { to.set(i, n); left.delete(n); } }
  const moved = [...A.J.keys()].filter(i => !to.has(i)); let far = 0, gone = 0; for (const i of moved) if (left.has(i)) { far = Math.max(far, dist(A.J.get(i), B.J.get(i))); to.set(i, i); left.delete(i); } else gone++;
  if (moved.length - gone) hold.push(`${L('أماكن نقط في الموديل اتحركت، زي محور العمود المتدرج أو كابولي الونش', 'Points of the model moved, such as the axis of a stepped column or a crane bracket')}: ${moved.length - gone}، ${L('لحد', 'by up to')} ${mm(far)}`);
  if (gone || left.size || A.E.size !== B.E.size) { hold.push(L('تقسيم الموديل نفسه مختلف: نقط أو أعضاء زادت أو نقصت', 'The layout of the model itself differs: joints or members were added or removed')); return { hold, note }; }
  const ek = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`), eb = new Map([...B.E.values()].map(e => [ek(e.a, e.b), e.id])), em = new Map([...A.E.values()].map(e => [e.id, eb.get(ek(to.get(e.a), to.get(e.b)))]));
  if ([...em.values()].some(x => x == null)) { hold.push(L('توصيل الأعضاء ببعض اتغير', 'The members are connected differently')); return { hold, note }; }
  if ([...A.J.keys()].some(i => (A.sup.get(i) || '') !== (B.sup.get(to.get(i)) || ''))) hold.push(L('تثبيت القواعد اتغير', 'The supports changed'));
  const LA = smLoads(ta), LB = smLoads(tb), name = c => `${c.id} ${c.title}`.trim();
  const sum = (c, map) => { const o = new Map(); for (const [i, k, v] of c.joint) { const id = `${map ? map.get(i) : i} ${k}`; o.set(id, (o.get(id) || 0) + v); } return o; };
  const mem = (c, map) => { const o = new Map(); for (const [i, k, v] of c.member) { const id = `${map ? map.get(i) : i} ${k}`; (o.get(id) || o.set(id, []).get(id)).push(v); } for (const v of o.values()) v.sort((x, y) => { for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; }); return o; };
  for (const id of new Set([...LA.keys(), ...LB.keys()])) {
    const a = LA.get(id), b = LB.get(id); if (!a || !b) { hold.push(`${L('حالة تحميل زادت أو نقصت', 'A load case was added or removed')}: <bdi dir="ltr">${esc(name(a || b))}</bdi>`); continue; }
    if ([a, b].some(c => c.member.some(x => !x[3]))) throw new Error('member loads in other units');
    const ja = sum(a, to), jb = sum(b), ma = mem(a, em), mb = mem(b), tag = c => `<bdi dir="ltr">${esc(name(c))}</bdi>`;
    if (/seismic/i.test(a.type) || /\bnotional\b/i.test(a.title)) { const t = o => [...o.values()].reduce((s, v) => s + Math.abs(v), 0), x = t(ja), y = t(jb); if (y > x && !smNear(x, y)) note.push(`${tag(a)}: <bdi dir="ltr">${x.toFixed(2)} → ${y.toFixed(2)} kN</bdi>`); continue; }
    const dj = [...new Set([...ja.keys(), ...jb.keys()])].filter(k => !smNear(ja.get(k) || 0, jb.get(k) || 0)).sort((p, q) => Math.abs((jb.get(q) || 0) - (ja.get(q) || 0)) - Math.abs((jb.get(p) || 0) - (ja.get(p) || 0)));
    const dm = [...new Set([...ma.keys(), ...mb.keys()])].filter(k => { const x = ma.get(k) || [], y = mb.get(k) || []; return x.length !== y.length || x.some((v, i) => v.length !== y[i].length || v.some((n, h) => !smNear(n, y[i][h]))); });
    if (dj.length) { const k = dj[0], u = k.split(' ')[1][0] === 'M' ? 'kN·m' : 'kN'; hold.push(`${tag(a)}: ${dj.length} ${L('حمل على النقط، أكبر فرق', 'joint loads, the largest')} <bdi dir="ltr">${(ja.get(k) || 0).toFixed(2)} → ${(jb.get(k) || 0).toFixed(2)} ${u}</bdi>`); }
    if (dm.length) hold.push(`${tag(a)}: ${dm.length} ${L('حمل على الأعضاء اتغير', 'member loads changed')}`);
    if (stKey([...a.other].sort()) !== stKey([...b.other].sort())) hold.push(`${tag(a)}: ${L('معاملات أو أحمال تانية اتغيرت', 'factors or other loads changed')}`);
  }
  return { hold, note };
}

const SM_SEEN = new Map(), smKey = (row, j) => `${row.id}|${j.id}`;
const smMine = (row, j) => row?.kind === 'design' && row.status === 'done' && row.decision === 'approved' && !!row.rf_applied_job && String(row.rf_applied_job) === String(j.id);
async function smLook(row, j) {
  const k = smKey(row, j); if (SM_SEEN.has(k) && !SM_SEEN.get(k).error) return SM_SEEN.get(k); let v;
  try { const [f, more] = stModels(j); if (!f || more) throw new Error(L('الحساب ده مفيهوش ملف STAAD واحد', 'this run does not have one STAAD file'));
    const [a, b] = await Promise.all([snGet(row.files['final.std']), f.path ? getBlob(f.path).then(x => x.blob) : rfBlob(j.id, f.name)]); v = smDiff(await a.text(), await b.text()); }
  catch (e) { v = { hold: [], note: [], error: stWords(e) || String(e) }; }
  SM_SEEN.set(k, v); return v;
}
const SM_HOLD = L('الرسومات والنوتة واقفين: موديل STAAD اللي نجح مش مطابق لحساب RAFCO-Frame على القطاعات النهائية. التفاصيل في خانة STAAD.', 'The drawings and the note are on hold: the model that STAAD passed does not match RAFCO-Frame’s run on the final sections. The details are in the STAAD box.');
const SM_UNREAD = L('الرسومات والنوتة واقفين: لسه ما اتقارنش موديل STAAD بحساب RAFCO-Frame الأخير.', 'The drawings and the note are on hold: STAAD’s model has not been compared with RAFCO-Frame’s last run yet.');
const smStop = (row, j) => { if (stAgain(row)) return SF_HOLD; if (!smMine(row, j)) return ''; const v = SM_SEEN.get(smKey(row, j)); return !v || v.error ? SM_UNREAD : v.hold.length ? SM_HOLD : ''; };
{ const base = ddSource; ddSource = function (ctx, j, row) { const t = smStop(row, j); return t ? { hold: esc(t) } : base(ctx, j, row); }; }
{ const base = snPanel; snPanel = async function (box, root, ctx, j, row) { const t = smStop(row, j); if (t) { box.innerHTML = `<div class="msg wait" id="sm-note">${esc(t)}</div>`; return; } return base(box, root, ctx, j, row); }; }

{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    let row = null, v = null; if (ctx.design) try { row = await stLast(ctx); if (smMine(row, j)) v = await smLook(row, j); } catch (e) { v = null; }   // before the drawings and the note are drawn: they ask smStop()
    await base(box, root, ctx, j); if (!v || !box.isConnected || $('#sm-box', box)) return;
    const h = $('.panel', box); if (!h || (!v.error && !v.hold.length && !v.note.length)) return; const again = () => stPanel(box, root, ctx, j), x = document.createElement('div'); x.id = 'sm-box'; x.style.marginTop = '8px';
    const list = a => `<ul style="margin:4px 0 0">${a.slice(0, 8).map(t => `<li>${t}</li>`).join('')}${a.length > 8 ? `<li>${L('وكمان', 'and')} ${a.length - 8} ${L('فرق', 'more')}</li>` : ''}</ul>`;
    if (v.error || v.hold.length) $('#sy-parts.ok', box)?.remove();                                                                                        // it says that the drawings come from this run
    const form = $('#rf-form', root), changed = !!form && !!$('[data-rf]', form) && (stChanged(rfFields(form), crSeat(stFields(ctx, j))) || soMoved(root, ctx, j));
    if (v.error) { x.className = 'msg err'; x.innerHTML = `${esc(SM_UNREAD)}<div class="ltr">${esc(v.error)}</div><button class="btn sm" id="sm-re">${L('جرّب تاني', 'Try again')}</button>`; }
    else if (v.hold.length) { x.className = 'msg err'; x.innerHTML = `<b>${L('STAAD لازم يفحص الموديل المصحح قبل الرسومات والنوتة', 'STAAD must check the corrected model before the drawings and the note')}</b><div>${L('القطاعات النهائية غيّرت أماكن أو أحمال في الموديل، والموديل اللي STAAD نجّحه كان بالقيم القديمة:', 'The final sections changed places or loads in the model, and the model that STAAD passed had the earlier values:')}</div>${list(v.hold)}${ctx.ed ? changed ? `<div>${L('بيانات المبنى اتغيرت، فلازم تصميم جديد.', 'The building data changed, so a new design is needed.')}</div>` : `<button class="btn sm" id="sm-go">${L('ابعت الموديل المصحح لـ STAAD', 'Send the corrected model to STAAD')}</button> <span class="muted">${L('بنفس القطاعات. لما ينجح ويتعتمد، الرسومات والنوتة يتفتحوا.', 'With the same sections. When it passes and is approved, the drawings and the note open.')}</span>` : ''}`; }
    if (v.note.length) x.insertAdjacentHTML('beforeend', `<div class="${v.hold.length || v.error ? '' : 'msg wait'}" id="sm-w">${L('أحمال مرتبطة بوزن المبنى زادت عن اللي STAAD فحص بيها. ده للعلم، ومش بيوقف حاجة:', 'Loads that follow the building’s weight are now higher than in STAAD’s check. For information; it holds nothing:')}${list(v.note)}</div>`);
    h.append(x);
    const re = $('#sm-re', x), go = $('#sm-go', x); if (re) re.onclick = () => { re.disabled = true; again().catch(fail); };
    if (go) go.onclick = async () => { go.disabled = true; try { await stSend(ctx, j, 'check', null); } catch (e) { fail(e); } again().catch(fail); };
  }; }

// ---------- before the design is sent, and what the approver must know ----------
// The station recomputes no load. With design.cranes[] filled it keeps every column depth, so the crane's lever and seat stay right; without it the depths could move away from the crane loads.
const smCrane = (ctx, j, std) => /^y/i.test(String(stFields(ctx, j)?.crane ?? '').trim()) || [...smLoads(std).values()].some(c => /^C[VH]\d|\bcrane\b/i.test(c.title));
{ const base = stSend; stSend = async function (ctx, j, kind, parent) {
    if (kind === 'design') { const [f, more] = stModels(j); if (f && !more) { const d = await stDesign(j, f);
      if (!(Array.isArray(d?.cranes) && d.cranes.length) && smCrane(ctx, j, await (f.path ? (await getBlob(f.path)).blob : await rfBlob(j.id, f.name)).text()))
        throw new Error(L('المبنى فيه ونش، بس بيانات الونش مش موجودة في ملف RAFCO-Frame (design.json)، فما اتبعتش حاجة لـ STAAD. من غيرها STAAD ممكن يغيّر عمق الأعمدة وأحمال الونش تفضل على العمق القديم. صمّم تاني بـ RAFCO-Frame 1.0.10 أو أحدث.', 'The building has a crane, but RAFCO-Frame’s file (design.json) does not list it, so nothing was sent to STAAD. Without it STAAD could change the column depths while the crane loads stay on the old depth. Design again with RAFCO-Frame 1.0.10 or later.')); } }
    return base(ctx, j, kind, parent);
  }; }
const SM_ARM = 600;                                                       // mm: the station's own limit for a column that carries a mezzanine load, whose lever is written as 0.35 m
function smTell(ctx, j, row) {
  const D = row.result?.design, out = [], a = Number(D?.start_kg), b = Number(D?.final_kg);
  if (a > 0 && b > a) out.push(L('التصميم النهائي أتقل من الموديل اللي بدأ منه، بس أحمال الزلازل والأحمال الافتراضية (notional) فضلت محسوبة على الوزن القديم، فهي أقل شوية من الحقيقي.', 'The final design is heavier than the model it started from, but the seismic and notional loads stayed as calculated for the earlier weight, so they are slightly low.'));
  if (syMezz(stFields(ctx, j))) { const deep = syGroups(row).filter(g => /-(col|c\d*)H?-\d+$/.test(String(g.id)) && Math.max(Number(g.final?.d0) || 0, Number(g.final?.d1) || 0) > SM_ARM);
    if (deep.length) out.push(`${L('فيه أعمدة أعمق من 600 مم في مبنى فيه ميزانين. عزم حمل الميزانين في الموديل محسوب بذراع ثابت 0.35 م، فممكن يكون أقل من الحقيقي على الأعمدة دي', 'Some columns are deeper than 600 mm in a building with a mezzanine. The moment of the mezzanine load is written with a fixed lever of 0.35 m, so it can be low on these columns')}: ${deep.slice(0, 4).map(g => esc(syName(g.id))).join('، ')}`); }
  return out;
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
    await base(box, root, ctx, j); if (!ctx.design || !box.isConnected || $('#sm-tell', box)) return; let row; try { row = await stLast(ctx); } catch (e) { return; }
    if (row?.kind !== 'design' || row.status !== 'done' || row.result?.status !== 'ok' || ![row.rf_job, row.rf_applied_job].some(x => x && String(x) === String(j.id)) || !box.isConnected) return;
    const t = smTell(ctx, j, row), h = $('.panel', box); if (!t.length || !h || $('#sm-tell', box)) return; const x = document.createElement('div'); x.id = 'sm-tell'; x.className = 'msg wait'; x.style.marginTop = '8px'; x.innerHTML = `<b>${L('أحمال ما اتحدثتش مع القطاعات النهائية', 'Loads that were not updated for the final sections')}</b><ul style="margin:4px 0 0">${t.map(y => `<li>${y}</li>`).join('')}</ul>`;
    const top = $('#st-err', box); if (top) top.before(x); else h.append(x);
  }; }
