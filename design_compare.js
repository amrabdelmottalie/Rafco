/* RAFCO ERP — RAFCO-Frame's answer on the same sections, beside STAAD's, before anybody approves.
   Two lists that mean different things:
   - what STAAD does not check at all (connections, bases, mezzanine, jack beam, parts nobody designed): STAAD's approval proves nothing for them;
   - frame ratios and side sway: STAAD designs the frames and RAFCO-Frame's figures are only information, but a large difference must be explained.
   Both are warnings; nothing is held. */

const CP_FAR = 1.0, cpNum = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** what RAFCO-Frame's run says is over the limit. { frames: [[name, ratio]], sway: [[name, what, ratio]], said: [text] } STAAD checks these too; { joints: [[name, ratio]], other: [text] } it does not. A warning that is not plainly about a frame counts as not checked by STAAD. */
const CP_FRAME = /^\s*((end|interior|main|typical|all)\b.*\bframes?\b|frames?\b)/i, CP_PART = /mezz|\bMZ\d|\bC\d+\b|connection|anchor|base plate|purlin|girt|jack|canopy|stair|bracing rod/i;
const cpBad = t => /> ?1\.0/.test(t) || (/ratio|drift|stress|\bUR\b|\bUC\b|D\/C/i.test(t) && /(^|[^\d.])(1\.(?!0+\b)\d+|[2-9]\.\d+)\b/.test(t));
function cpOver(sum) {
  const list = v => (Array.isArray(v) ? v : []).filter(x => x && typeof x === 'object'), top = new Map();
  for (const m of list(sum?.members)) { const u = cpNum(m.uc), k = String(m.frame ?? ''); if (u != null && u > CP_FAR && u > (top.get(k) || 0)) top.set(k, u); }
  const ew = cpNum(sum?.ewc?.uc); if (ew > CP_FAR) top.set(L('أعمدة الحائط النهائي', 'end wall columns'), ew);
  const sway = Object.entries(sum?.serviceability && typeof sum.serviceability === 'object' ? sum.serviceability : {}).flatMap(([k, s]) => [['drift', L('الحركة الجانبية', 'side sway')], ['defl', L('ترخيم الرافتر', 'rafter deflection')]].filter(([q]) => cpNum(s?.[q]) > CP_FAR).map(([q, t]) => [syKind(k) || k, t, s[q]]));
  const joints = [...list(sum?.connections).map(c => [String(c.name ?? ''), cpNum(c.ur)]), ...list(sum?.jack?.beams).map(b => [String(b.tag ?? ''), cpNum(b.ur)])].filter(([, u]) => u > CP_FAR);
  // a run that needs a review: every warning counts, whatever its words. Otherwise only those that name a ratio over 1.0
  const all = (Array.isArray(sum?.warnings) ? sum.warnings : []).map(pdText).filter(t => t && (sum?.ok === false || /> ?1\.0/.test(t)) && !joints.some(([n]) => n && t.includes(n)));
  const own = t => CP_FRAME.test(t) && !CP_PART.test(t);
  const rest = all.filter(t => !own(t)), said = all.filter(own), end3 = said.some(t => /3D/i.test(t)), isEnd = k => /^end/i.test(k);
  // only the end frames' own 2D figures: a warning from RAFCO-Frame's 3D check is a real difference and gets no such explanation
  return { frames: [...top], sway, said, joints, other: rest.filter(cpBad), notes: rest.filter(t => !cpBad(t)), ends: sum?.end_frame_basis === '3d_shared' || !end3 && ([...top.keys()].some(isEnd) || Object.entries(sum?.serviceability || {}).some(([k, s]) => isEnd(k) && cpNum(s?.drift) > CP_FAR)) };
}
/** what nobody has designed: RAFCO-Frame's own list in its drawing data, and what its version does not design: the head of the end wall columns unless the run lists that connection, the stair connections before 1.0.11.7 */
const CP_DATA = new Map();
async function cpUndesigned(ctx, j) {
  const out = [], s = j.result.summary || {}, F = stFields(ctx, j) || {}, f = (j.result.files || []).find(x => x.kind === 'design_data'), str = v => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v));
  if (f) { if (!CP_DATA.has(j.id)) { const b = f.path ? (await getBlob(f.path)).blob : await rfBlob(j.id, f.name); CP_DATA.set(j.id, JSON.parse(await b.text())); }
    for (const m of Array.isArray(CP_DATA.get(j.id)?.missing) ? CP_DATA.get(j.id).missing : []) if (/not designed/i.test(m?.why || '')) out.push(/end_wall_columns.*head/.test(m.path || '') ? CP_HEAD : `${m.path}: ${m.why}`); }
  const old = v => rf75Old(j.result.version, v), heads = (Array.isArray(s.connections) ? s.connections : []).some(c => /(end ?wall|ewc).*head|head.*(end ?wall|ewc)/i.test(String(c?.name ?? '')));
  if (old('1.0.12') && !heads && (s.geometry?.ewc || []).length) out.push(CP_HEAD);
  if (old('1.0.11.7') && /stair/i.test(str(F.mezzanine)) && !/"stair":(""|null|"no")(?![^]*"stair":"[^"n])/i.test(str(F.mezzanine))) out.push(L('وصلات السلم', 'Stair connections'));
  return [...new Set(out)];
}
const CP_HEAD = L('وصلة راس عمود الحائط النهائي', 'Head connection of the end wall columns');
// Decided for all buildings: an end frame may count on its neighbour through the roof bracing, so the 3D result governs, on one condition
const CP_BRACE = `<div class="msg in" id="cp-brace" style="margin-top:8px"><b>${L('الفريم الطرفي', 'The end frame')}:</b> ${L('حساب RAFCO-Frame هنا للفريم الطرفي لوحده (2D). في الموديل الـ 3D الفريم ده ساند على الفريم اللي جنبه عن طريق تربيط السقف، والـ 3D هو الحاكم. فالنسبة دي معلومة مش عيب، طالما فحص STAAD ناجح.', 'RAFCO-Frame calculated the end frame here on its own (2D). In the 3D model it leans on the frame next to it through the roof bracing, and the 3D result governs. So this ratio is information and not a fault, as long as STAAD’s check passes.')}
  <br><b>${L('الشرط', 'The condition')}:</b> ${L('تربيط السقف في أول باكية وآخر باكية يتصمم على القوة دي ويتركب كامل. STAAD بيفحص شد الأسياخ نفسها بس. نهايات الأسياخ ووصلاتها لازم مهندس يراجعها.', 'the roof bracing of the first and last bay is designed for that force and built complete. STAAD checks only the tension in the rods themselves. An engineer must check the rod ends and their connections.')}</div>`;
function cpHtml(row, o, struts, bare, unread) {
  const n = v => `<b class="ltr">${esc(Number(v).toFixed(2))}</b>`, li = a => `<ul style="margin:4px 0 0">${a.join('')}</ul>`, max = cpNum(row.result?.summary?.max_ratio), en = t => `<li><span class="ltr">${esc(t)}</span></li>`;
  const un = o.joints.length || o.other.length || o.notes.length || bare.length || struts.length, diff = o.frames.length || o.sway.length || o.said.length;
  return `${un ? `<div class="msg err" id="cp-un" style="margin-top:8px"><b>${L('اعتماد STAAD مش بيغطي الحاجات دي', 'STAAD’s approval does not cover these')}</b>
      ${o.joints.length || o.other.length ? `<div style="margin-top:6px"><b>${L('فوق المسموح في RAFCO-Frame، لازم تتصلح', 'Over the limit in RAFCO-Frame; they must be fixed')}</b>${li([...o.joints.map(([k, u]) => `<li><span class="ltr">${esc(k)}</span>: ${n(u)}</li>`), ...o.other.map(en)])}</div>` : ''}
      ${struts.length ? `<div style="margin-top:6px" id="cp-struts"><b>${L('شكالات قوتها في STAAD أعلى من القوة اللي اتفحصت عليها مع عزم الرياح. الفحص ده ما اتعادش، فدي مش نتيجة ناجحة', 'Struts with a larger force in STAAD than the one they were checked for with wind bending. That check was not repeated, so this is not a pass')}</b>${li(struts.map(stForceLi))}</div>` : ''}
      ${o.notes.length ? `<div style="margin-top:6px" id="cp-notes"><b>${L('ملاحظات RAFCO-Frame على التشغيلة دي، راجعها', 'RAFCO-Frame’s remarks on this run; read them')}</b>${li(o.notes.map(en))}</div>` : ''}
      ${bare.length ? `<div style="margin-top:6px" id="cp-bare"><b>${L('ما حدش صممها، ولازم مهندس يصممها بإيده', 'Not designed by any program; an engineer must design them')}</b>${li(bare.map(t => `<li>${esc(t)}</li>`))}</div>` : ''}</div>` : ''}
    ${diff ? `<div class="msg wait" id="cp-diff" style="margin-top:8px"><b>${L('RAFCO-Frame وSTAAD مختلفين على نفس القطاعات', 'RAFCO-Frame and STAAD disagree on the same sections')}</b><br>${L('STAAD أعلى نسبة عنده', 'The highest ratio in STAAD is')} ${max == null ? '—' : n(max)}${L('، وRAFCO-Frame طلّع فوق المسموح:', ', and RAFCO-Frame found over the limit:')}
      ${li([...o.frames.map(([k, u]) => `<li>${L('فريم', 'Frame')} <span class="ltr">${esc(k)}</span>: ${n(u)}</li>`), ...o.sway.map(([k, t, u]) => `<li>${esc(k)} · ${esc(t)}: ${n(u)} ${L('من المسموح', 'of the limit')}</li>`), ...o.said.map(en)])}
      ${L('الفريمات تصميم STAAD، ودي مقارنة بس. لكن فرق كبير ممكن يكون معناه إن الموديلين مش زي بعض. اعرف السبب قبل ما تعتمد.', 'STAAD designs the frames, and this is only a comparison. But a large difference can mean that the two models are not alike. Find the reason before you approve.')}</div>` : ''}
    ${o.ends && diff ? CP_BRACE : ''}
    ${unread.length ? `<div class="msg wait" id="cp-unread" style="margin-top:8px">${L('المقارنة دي ناقصة، فيه ملف ما اتقراش', 'This comparison is not complete; a file could not be read')}: ${esc(unread.join(' · '))}</div>` : ''}`;
}
/** why each strut is there: RAFCO-Frame's own list, from the version that sends it */
const cpWhy = s => { const l = (Array.isArray(s?.struts) ? s.struts : []).filter(x => x && typeof x === 'object'); return !l.length ? '' : `<details id="cp-why" style="margin-top:8px"><summary><b>${L('الاسترات اتحطت ليه', 'Why each strut was added')}</b> (${l.length})</summary><table class="erows ltr"><thead><tr><th>${L('المكان', 'Place')}</th><th>${L('القطاع', 'Section')}</th><th>kN</th><th>${L('النسبة', 'Ratio')}</th><th>${L('السبب', 'Reason')}</th></tr></thead><tbody>${l.map(x => `<tr><td>${esc([x.line, x.gl ?? x.bay].filter(v => v != null).join(' / '))}</td><td>${esc(x.section ?? '')}</td><td>${esc(x.axial_kN ?? '')}</td><td>${esc(x.ratio ?? '')}</td><td>${esc(x.reason ?? '')}</td></tr>`).join('')}</tbody></table></details>`; };
const cpSame = row => syGroups(row).length > 0 && syGroups(row).every(g => sySame(g?.start, g?.final));
/** RAFCO-Frame's findings for the sections of this check, or null when its run is not on them */
async function cpGather(ctx, j, row) {
    const id = String(j.id); if (row?.status !== 'done' || row.result?.status !== 'ok') return null;
    // RAFCO-Frame's run on STAAD's final sections, or the run that STAAD checked when no section changed since. Never the run from before STAAD changed them
    const after = String(row.rf_applied_job) === id && !(row.accepted || []).length; if (!after && !(String(row.rf_job) === id && (row.kind !== 'design' || cpSame(row)))) return null;
    const o = cpOver(j.result.summary), unread = []; let struts = [], bare = [];
    if (row.kind !== 'design' || cpSame(row)) { await stReadForces(row); const l = stForceMore(row); struts = l.filter(s => s.why !== 'unread'); if (struts.length < l.length) unread.push('result.json'); }
    try { bare = await cpUndesigned(ctx, j); } catch (e) { unread.push('design_data: ' + (e.message || e)); }
    return { o, struts, bare, unread };
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) {
  await base(box, root, ctx, j); if (!ctx.design || !box.isConnected || !j?.result) return;
  try {
    const row = await stLast(ctx), g = await cpGather(ctx, j, row); if (!g) return; const { o, struts, bare, unread } = g;
    const h = $('.panel', box), html = (cpHtml(row, o, struts, bare, unread) + cpWhy(j.result.summary)).trim(); if (!h || !html || !box.isConnected || $('#cp-box', box)) return;
    const x = document.createElement('div'); x.id = 'cp-box'; x.innerHTML = html; const at = $('#st-err', box); if (at) at.before(x); else h.append(x);
  } catch (e) { console.warn('compare', e); }
}; }
