/* RAFCO ERP — the files that are already made for a design job, offered beside the upload fields.
   The engineer ticks STAAD's files, the CAD drawings or the calculation note, and they join the job's files without a download and an upload.
   Each file says which check it is from and if it is approved; one that is not approved carries DRAFT in its name, so it stays marked wherever it is sent.
   A result that no longer belongs to the building (a newer check, changed data, sent back, not passed) is not offered, and the reason shows.
   Nothing new in the database: st_jobs, draw_jobs, rf_jobs and project_files as they are. Loaded after the other design files and before nav.js, last around openJob. */
'use strict';
const DR_KIND = { st: 'st_jobs', draw: 'draw_jobs', note: 'calc_note' };
// STAAD's files, in the order they show. result.json is for the program only
const DR_ST = [['final.std', L('الموديل النهائي', 'Final model')], ['corrected.std', L('الموديل اللي STAAD فحصه', 'The model that STAAD checked')], ['final.ANL', L('نتايج التحليل', 'Analysis output')], ['reactions.csv', L('ردود الأفعال على القواعد', 'Base reactions')], ['notes.md', L('ملاحظات الفحص', 'Notes of the check')]];
const DR_MARK = ' - DRAFT', drSafe = s => String(s || '').replace(/[\\/:*?"<>|]+/g, '_').trim();
const drName = (name, draft) => { const m = String(name).match(/^(.*?)(\.[A-Za-z0-9]{1,6})?$/); return draft && !/\bDRAFT\b/i.test(name) ? m[1] + DR_MARK + (m[2] || '') : String(name); };

/** the saved building differs from the one of its last design. The same test as stChanged() and soMoved(), on what is saved instead of the open form */
function drChanged(R) {
  if (String(R.job_fields?.id) === String(R.job) && stChanged(R.fields || {}, crSeat(R.job_fields.fields))) return true;
  if (!R.st_shape || String(R.st_shape.job) !== String(R.job)) return false;
  let s; try { s = JSON.parse(R.st_shape.shape); } catch (e) { return false; }
  const was = Object.keys(s.b || {}).sort((a, b) => a - b).map(k => s.b[k]), now = R.mode === 'free' ? [] : R.buildings || [], v = (b, k) => String(b?.[k] ?? '').trim() || String(rfDef(k)?.default ?? '');
  return (R.mode || 'frame') !== s.mode || stKey(R.openings || []) !== stKey(s.openings || []) || was.length !== now.length || was.some((b, i) => Object.keys(b).some(k => v(now[i], k) !== b[k])) || (now.length > 0 && (R.shared_columns !== false) !== s.shared);
}

/** where the last STAAD request of a building stands: { ok, approved, why }. why = the reason that nothing is offered, or that it is still a draft */
function drState(model, row) {
  const R = model.inputs?._rframe || {}, no = (ar, en) => ({ ok: false, why: L(ar, en) });
  if (!row) return no('لسه ما اتفحصش على STAAD.', 'Not checked in STAAD yet.');
  if (['queued', 'running'].includes(row.status)) return no('STAAD شغال على المبنى دلوقتي. الملفات هتظهر لما يخلص.', 'STAAD is working on this building now. The files show when it finishes.');
  if (row.status !== 'done') return no('آخر طلب لـ STAAD ما كملش.', 'The last STAAD request did not finish.');
  if (String(row.result?.demo) === 'true') return no('النتيجة دي بيانات تجريبية.', 'This result is sample data.');
  if (![row.rf_job, row.kind === 'design' ? row.rf_applied_job : null].some(x => x && String(x) === String(R.job))) return no('آخر فحص STAAD لتصميم أقدم من التصميم الحالي. افحص تاني.', 'The last STAAD check is of an older design than the present one. Check again.');
  if (drChanged(R)) return no('بيانات المبنى اتغيرت بعد الفحص. صمّم وافحص تاني.', 'The building data changed after the check. Design and check again.');
  if (row.decision === 'rejected') return no('المعتمد رجّع التصميم ده.', 'The approver sent this design back.');
  const again = stAgain(row), clean = stClean(row.result) && (again || !stBendOpen(row).length);
  if (!clean) return no('المبنى مش ناجح في آخر فحص STAAD.', 'The building does not pass the last STAAD check.');
  if (row.decision === 'partial' || (row.accepted || []).length) return no('القطاعات المعتمدة لسه بتتطبق. الملفات هتظهر بعد الفحص النهائي.', 'The approved sections are still being applied. The files show after the final check.');
  if (again) return { ok: true, approved: false, why: L('STAAD غيّر القطاعات، ولسه الفحص الأخير واعتماده.', 'STAAD changed the sections; the last check and its approval are still to come.') };
  return row.decision === 'approved' ? { ok: true, approved: true } : { ok: true, approved: false, why: L('مستني الاعتماد.', 'Waiting for approval.') };
}

/** everything that is made for the buildings of a job, read fresh each time */
async function drRead(job) {
  const get = async q => { const { data, error } = await q; if (error) throw error; return data || []; }, soft = q => get(q).catch(e => { console.warn('ready files', e); return e; });
  const models = stLive(await get(S.sb.from('design_models').select('id,building,inputs').eq('job_id', job.id).order('id'))); if (!models.length) return { models: [], items: [], lines: [], has: [], old: [] };
  const [rows, has] = await Promise.all([get(S.sb.from('st_jobs').select('id,model_id,kind,status,decision,accepted,result,files,design,rf_job,rf_applied_job,finished_at').in('model_id', models.map(m => m.id)).neq('status', 'cancelled').order('id', { ascending: false })), jobFiles(job.id)]);
  const last = models.map(m => ({ m, row: rows.find(r => r.model_id === m.id) })).map(x => ({ ...x, st: drState(x.m, x.row) })), ids = last.filter(x => x.st.approved).map(x => x.row.id);
  const [draws, notes] = ids.length ? await Promise.all([soft(S.sb.from('draw_jobs').select('id,st_job,status,approves,result,finished_at').in('st_job', ids).eq('options->>kind', 'design').neq('status', 'cancelled').order('id', { ascending: false })),
    soft(S.sb.from('rf_jobs').select('id,status,options,result,updated_at').in('options->staad_note->>source', ids.map(i => 'st_' + i)).neq('status', 'cancelled').order('id', { ascending: false }))]) : [[], []];
  const items = [], lines = [], add = (m, src, ref, name, path, label, approved, at) => { const n = drName(name, !approved); items.push({ key: `${src}|${ref}|${path}`, model: m.id, src, ref, path, name: n, label, approved, at, in: has.some(f => f.ref_table === DR_KIND[src] && String(f.ref_id) === String(ref) && f.name === n) }); };
  for (const { m, row, st } of last) {
    const say = t => lines.push({ model: m.id, text: t }), b = drSafe(m.building); if (st.why) say(st.why); if (!st.ok) continue;
    const old = !stRailVer(row.result?.station_version), F = row.files || {};
    for (const [f, t] of DR_ST) if (F[f] && !(f === 'corrected.std' && F['final.std']) && !(f === 'reactions.csv' && old)) add(m, 'st', row.id, `${b} - STAAD ${row.id} - ${f}`, F[f], t, st.approved, row.finished_at);
    if (!st.approved) continue;
    // the drawings: the approved set of the newest draft, or else that draft (as on the STAAD screen). They must come from the RAFCO-Frame run that the building has now
    if (draws instanceof Error) say(`${L('رسومات الكاد ما اتقرتش', 'The CAD drawings could not be read')}: ${errText(draws)}`);
    else if (String(stPartsJob(row)) === String(m.inputs?._rframe?.job)) {
      const mine = draws.filter(d => d.st_job === row.id), draft = mine.find(d => !d.approves), set = draft && mine.find(d => d.approves === draft.id && d.status === 'done' && d.result?.draft === false), d = set || draft;
      if (!d) say(L('رسومات الكاد لسه ما اتطلبتش.', 'The CAD drawings were not ordered yet.')); else if (['queued', 'running'].includes(d.status)) say(L('رسومات الكاد لسه بتترسم.', 'The CAD drawings are still being drawn.')); else if (d.status !== 'done') say(L('رسومات الكاد ما اترسمتش. السبب في شاشة "التصميم على STAAD".', 'The CAD drawings were not made. The reason is on the "STAAD design" screen.'));
      else for (const f of (d.result?.files || []).filter(x => ['pdf', 'zip'].includes(x.kind))) add(m, 'draw', d.id, f.name, f.path, f.kind === 'pdf' ? L('رسومات الكاد PDF', 'CAD drawings, PDF') : L('ملفات أوتوكاد (ZIP)', 'AutoCAD files (ZIP)'), !!set, d.finished_at);
    }
    if (notes instanceof Error) say(`${L('النوتة الحسابية ما اتقرتش', 'The calculation note could not be read')}: ${errText(notes)}`);
    else { const n = notes.find(x => x.options?.staad_note?.source === snSource(row)), f = n?.status === 'done' && !snOld(n, row) && snPdfOf(n); if (f) add(m, 'note', n.id, `${b} - STAAD ${row.id} - ${drSafe(f.name)}`, f.path, L('النوتة الحسابية', 'Calculation note'), n.result?.summary?.ok !== false, n.updated_at); }
  }
  // files that were taken before, and are no longer what the building has
  const gone = has.filter(f => Object.values(DR_KIND).includes(f.ref_table) && !items.some(x => x.in && f.ref_table === DR_KIND[x.src] && String(f.ref_id) === String(x.ref) && f.name === x.name)).filter(f => !/ - (SUPERSEDED|WITHDRAWN)\./.test(f.name));
  // a set of drawings that the server itself put here is current as long as its building still has that check
  const okDraw = new Set(draws instanceof Error ? has.filter(f => f.ref_table === DR_KIND.draw).map(f => String(f.ref_id)) : draws.filter(d => d.result?.draft === false && items.some(x => x.src === 'draw' && x.approved && x.ref === d.id)).map(d => String(d.id)));
  return { models, items, lines, has, old: gone.filter(f => !(f.ref_table === DR_KIND.draw && okDraw.has(String(f.ref_id))) && !(f.ref_table === DR_KIND.note && notes instanceof Error)) };
}

const drBlob = async x => { if (x.src === 'st') return snGet(x.path); return (await getBlob(x.path)).blob; };
/** puts the ticked files into the job. The state is read again first: a file that is out of date by now is not taken */
async function drTake(job, keys) {
  const now = await drRead(job), pick = keys.map(k => now.items.find(x => x.key === k.key && x.name === k.name)); if (pick.some(x => !x)) throw new Error(L('حالة الملفات اتغيرت دلوقتي. راجع القايمة واختار تاني.', 'The files changed just now. Look at the list and pick again.'));
  const todo = pick.filter(x => !x.in), box = document.createElement('div'); box.className = 'up-prog'; document.body.appendChild(box);
  try { for (const [i, x] of todo.entries()) { box.innerHTML = `⏫ ${L('بينضاف للشغلانة', 'Adding to the job')} ${i + 1} / ${todo.length}<br><span class="ltr">${esc(x.name)}</span>`;
    try { const b = await drBlob(x); await attachFiles(job.project_no, 'design', [new File([b], x.name, { type: b.type })], { job_id: job.id, kind: ST_FILE_KIND, ref_table: DR_KIND[x.src], ref_id: x.ref }); } catch (e) { const why = errText(e); throw new Error(why.startsWith(x.name) ? why : `${x.name}: ${why}`); } } }
  finally { box.remove(); }
  return todo.length;
}

function drHtml(d) {
  const row = x => `<label class="chk" style="padding:4px 0;margin:0;flex-wrap:nowrap;align-items:flex-start;${x.in ? 'opacity:.7' : ''}"><input type="checkbox" style="width:auto;flex:none;margin-top:4px" data-dr="${esc(x.key)}" ${x.in ? 'disabled' : ''}><span class="pill ${x.approved ? 'in' : 'ret'}" style="flex:none">${x.approved ? L('معتمد', 'Approved') : L('مسودة DRAFT', 'DRAFT')}</span><span style="min-width:0;overflow-wrap:anywhere">${esc(x.label)} <bdi class="muted" dir="ltr">${esc(x.name)}</bdi>${x.in ? ` <b>✔ ${L('موجود في الملفات', 'already in the files')}</b>` : ''}</span></label>`;
  return d.models.map(m => { const its = d.items.filter(x => x.model === m.id), at = its.find(x => x.src === 'st'); return `<div data-drm="${m.id}" style="margin-top:8px"><b><bdi>${esc(m.building)}</bdi></b>${at ? ` <span class="muted">${L('فحص STAAD رقم', 'STAAD check no.')} ${esc(at.ref)} · <span class="ltr">${esc(dtL(at.at))}</span></span>` : ''}
    ${d.lines.filter(x => x.model === m.id).map(x => `<div class="muted">${esc(x.text)}</div>`).join('')}${its.map(row).join('')}</div>`; }).join('');
}

{ const base = openJob; openJob = async function (j, stage) {
    await base(j, stage); if (stage !== 'design' || !j?.id) return;
    const { bg, body, foot } = lastModal(); if (!bg || !body || $('#dr-box,#dr-old', bg)) return;
    const up = $('#oj-up', bg), open = !!up && up.style.display !== 'none';                          // the same moment as the upload fields: the engineer's own job, after "Finished"
    let d; try { d = await drRead(j); } catch (e) { if (open) up.insertAdjacentHTML('beforebegin', `<div class="msg err" id="dr-box">${L('الملفات الجاهزة ما اتقرتش', 'The ready files could not be read')}: ${esc(errText(e))}</div>`); return; } if (!bg.isConnected) return;
    const warn = () => { $('#dr-old', bg)?.remove(); if (d.old.length) $('#oj-files', bg)?.insertAdjacentHTML('beforebegin', `<div class="msg wait" id="dr-old"><b>${L('ملفات هنا ما بقتش آخر نسخة', 'Files here that are no longer the latest')}</b><ul style="margin:4px 0 0">${d.old.map(f => `<li class="ltr">${esc(f.name)}</li>`).join('')}</ul></div>`); };
    warn(); if (!open || !d.models.length) return;
    const box = document.createElement('div'); box.id = 'dr-box'; box.className = 'panel'; box.style.cssText = 'margin:12px 0;min-width:0'; up.before(box);
    const marked = () => $$('[data-dr]:checked', box).map(c => d.items.find(x => x.key === c.dataset.dr)).filter(Boolean);
    const draw = () => { const keep = new Set(marked().map(x => x.key)); box.innerHTML = `<b>📎 ${L('أو خد الملفات الجاهزة من STAAD والكاد', 'Or take the ready files from STAAD and CAD')}</b>${drHtml(d)}${d.items.some(x => !x.in) ? `<button type="button" class="btn ghost sm" id="dr-go" style="margin-top:8px" disabled></button>` : ''}`;
      $$('[data-dr]', box).forEach(c => { c.checked = !c.disabled && keep.has(c.dataset.dr); c.onchange = count; }); const g = $('#dr-go', box); if (g) g.onclick = () => take(null); count(); };
    const count = () => { const g = $('#dr-go', box), n = marked().length; if (g) { g.disabled = !n || busy; g.textContent = `📎 ${L('ضيف المختار لملفات الشغلانة', 'Add the ticked files to the job')}${n ? ` (${n})` : ''}`; } };
    let busy = false;
    const reopen = async () => { const { data, error } = await S.sb.from('eng_jobs').select('*').eq('id', j.id).single(); if (error) return fail(error); bg.remove(); openJob(data, stage); };
    // next = the button that was pressed with files still ticked: they are added first, then it goes on by itself
    const take = async next => { if (busy) return; busy = true; count(); let n = 0;
      try { n = await drTake(j, marked()); } catch (e) { fail(e); try { d = await drRead(j); } catch (x) { /* the list stays as it was */ } busy = false; if (bg.isConnected) { draw(); warn(); } return; }
      busy = false; if (!bg.isConnected) return; toast(`${L('اتضاف لملفات الشغلانة', 'Added to the job files')}: ${n}`);
      const local = $$('[data-up]', bg).some(i => i.files.length); $$('[data-dr]', box).forEach(c => { c.checked = false; });
      if (next?.id === 'oj-sub' || local) return (next || up).click(); await reopen(); };
    bg.addEventListener('click', e => { const b = e.target.closest?.('#oj-sub,#oj-up'); if (!b || (!busy && !marked().length)) return; e.stopImmediatePropagation(); e.preventDefault(); take(b); }, true);
    draw();
  }; }
