/* RAFCO ERP — the Detailing page of a job, with its notes, and the way to it from Design. Needs 52_detail_notes.sql (and 20_tekla_station.sql).
   One page per detailing job: the notes (typed, with pictures, or on a member in the 3D model of the approved design) and the doors to the job's files and to the Tekla model.
   With the tick "use AI" the words and screenshots go to the server function note-ai, which only words them clearly and finds the mark; nothing is recorded before a yes.
   Who sees it: the same people as the Detailing page. Nothing goes back to Design. Loaded after tekla_station.js, design_review.js and design_note_round.js, before nav.js. */
'use strict';
const DN_AI = 'detail_ai_on', DN_URL = new Map();
const DN_BUCKET = () => S.sb.storage.from('detail-notes');
/** the same rule as the sidebar: nothing here opens Detailing for somebody who does not have it */
const dnSees = () => !!PAGES.detail_work && modVisible('eng') && permCan('detail_work');

// ---------- the way in
const dnGo = id => { S._dn = id; go('detail_job'); };
/** from a design job (or anything with a project and a phase) to its detailing job */
async function dnOpen(from) {
  const { data, error } = await S.sb.from('eng_jobs').select('id,project_no,phase,rev,part,status,assignee_name').eq('project_no', from.project_no).eq('stage', 'detailing').order('id', { ascending: false }); if (error) return fail(error);
  const all = (data || []).filter(j => j.status !== 'cancelled'), same = all.filter(j => (j.phase || 1) === (from.phase || 1) && j.part !== 'erec'), list = same.length ? same : all;
  if (!list.length) { toast(L('لسه مفيش شغلانة ديتيلنج للمشروع ده', 'This project has no detailing job yet'), true); return false; }
  if (list.length === 1) { dnGo(list[0].id); return true; }
  const m = modal({ title: L('أنهي شغلانة ديتيلنج؟', 'Which detailing job?'), body: list.map(j => `<p><button class="btn ghost" data-dnj="${j.id}">Phase ${esc(j.phase || 1)} · Rev${esc(revS(j.rev))} ${esc(jobPartTxt(j.part))} — ${esc(j.assignee_name || '—')}</button></p>`).join('') });
  $$('[data-dnj]', m.el).forEach(b => b.onclick = () => { m.close(); dnGo(Number(b.dataset.dnj)); }); return true;
}
{ const base = openJob; openJob = async function (j, stage) { await base(j, stage); if (!j?.id || !dnSees() || (stage !== 'design' && stage !== 'detailing')) return;
    const { bg, foot } = lastModal(); if (!foot || $('#oj-dn', foot)) return;
    foot.insertAdjacentHTML('afterbegin', `<button class="btn" id="oj-dn">▤ ${stage === 'design' ? L('الديتيلنج', 'Detailing') : L('صفحة الديتيلنج والملاحظات', 'Detailing page and notes')}</button>`);
    $('#oj-dn', foot).onclick = async () => { if (stage === 'detailing') { bg.remove(); dnGo(j.id); } else if (await dnOpen(j)) bg.isConnected && bg.remove(); }; }; }
{ const base = pageEngWork; pageEngWork = async function (stage, tab) { await base(stage, tab); if (stage !== 'design' || !dnSees()) return;
    const bar = $('#page .ew-tabs'); if (!bar || $('#dn-tab', bar)) return; bar.insertAdjacentHTML('beforeend', `<a id="dn-tab">▤ ${L('الديتيلنج', 'Detailing')}</a>`); $('#dn-tab', bar).onclick = () => go('detail_work'); }; }
{ const base = pageStaadDesign; pageStaadDesign = async function (job, ...a) { const r = await base(job, ...a); const head = $('#sd-back')?.parentElement; if (!head || !dnSees() || $('#sd-dn')) return r;
    head.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="sd-dn">▤ ${L('الديتيلنج', 'Detailing')}</button>`); $('#sd-dn').onclick = () => dnOpen(job); return r; }; }
{ const base = pageTekla; pageTekla = async function (job, ...a) { const p = base(job, ...a); const head = $('#tk-page'); if (head && job && !a[1]) { head.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="tk-dn">📝 ${L('ملاحظات الديتيلنج', 'Detailing notes')}</button>`); $('#tk-dn').onclick = () => dnGo(job.id); } return p; }; }

// ---------- the notes
const dnList = job => fetchAll(() => S.sb.from('detail_notes').select('*').eq('eng_job', job).order('id'));
const dnClose = (id, closed) => S.sb.rpc('detail_note_close', { p_note: id, p_closed: closed });
async function dnUpload(files) {
  const paths = []; for (const f of files) { if (!f._p) { const p = `${S.user.id}/${crypto.randomUUID()}.${{ 'image/png': 'png', 'image/webp': 'webp' }[f.type] || 'jpg'}`, { error } = await DN_BUCKET().upload(p, f, { contentType: f.type }); if (error) throw error; f._p = p; } paths.push([f._p, f.name.slice(0, 200)]); }
  return paths;
}
const dnAttach = async (ids, paths) => { if (!paths.length) return; const { error } = await S.sb.from('detail_note_pics').insert(ids.flatMap(id => paths.map(([path, name]) => ({ note_id: id, path, name })))); if (error) throw error; };
/** first the pictures: when one fails, nothing was recorded and the words are still there */
async function dnSave(job, rows, files) {
  const paths = await dnUpload(files);
  const { data, error } = await S.sb.from('detail_notes').insert(rows.map(r => ({ eng_job: job, ...r }))).select('id'); if (error) throw error;
  try { await dnAttach(data.map(n => n.id), paths); } catch (e) { throw new Error(`${L('الملاحظة اتسجلت من غير الصورة', 'The note was recorded without its picture')}: ${errText(e)}`); }
}
async function dnPic(img, path) { try { if (!DN_URL.has(path)) { const { data, error } = await DN_BUCKET().download(path); if (error) throw error; DN_URL.set(path, URL.createObjectURL(data)); } img.src = DN_URL.get(path); } catch (e) { img.replaceWith(Object.assign(document.createElement('span'), { className: 'muted', textContent: L('الصورة ما اتفتحتش', 'The picture could not be opened') })); } }
function dnShow(path, name) { const m = modal({ wide: true, title: name || L('صورة', 'Picture'), body: '<img alt="" style="max-width:100%;display:block;margin:auto">' }); dnPic($('img', m.el), path); }

/** the AI only words the notes clearly and reads the mark: what it cannot tell comes back as a question */
async function dnAsk(job, lines, files) {
  const { data: items } = await S.sb.from('fab_items').select('mark').eq('job_id', job.id).limit(1000);
  const catalog = { stage: 'detailing', project: job.project_no, phase: job.phase || 1, marks: [...new Set((items || []).map(i => i.mark).filter(Boolean))].slice(0, 600) };
  const pictures = await Promise.all(files.slice(0, 6).map(aiPic));
  const { data, error } = await S.sb.functions.invoke('note-ai', { body: { text: lines.join('\n'), catalog, pictures } });
  if (error) { let m = null; try { m = (await error.context.json())?.error; } catch (e) { /* not JSON */ } throw new Error(m || error.message); }
  if (data?.error || !Array.isArray(data?.actions)) throw new Error(data?.error || L('رد مش مفهوم', 'an answer that cannot be read'));
  return data.actions.filter(a => a && (a.kind === 'detail' || a.kind === 'question'));
}
/** the rows to record from the AI's answer: the person's own words stay, and what was understood stands beside them. A line the AI said nothing about is kept as written */
function dnRows(actions, lines, mark) {
  const L0 = lines.length ? lines : [''], rows = [], asks = [];
  L0.forEach((line, i) => { const mine = actions.filter(a => a.note === i || L0.length === 1), say = mine.filter(a => a.kind === 'detail');
    mine.filter(a => a.kind === 'question').forEach(a => asks.push(String(a.say || '').slice(0, 400)));
    for (const a of say.length ? say : [null]) { const s = String(a?.say || '').trim().slice(0, 2000);
      rows.push({ body: (line || s || L('ملاحظة بالصورة', 'Note in the picture')).slice(0, 4000), ai_text: s && s !== line ? s : null, mark: (mark || String(a?.mark || '')).trim().slice(0, 120) || null }); } });
  return { rows, asks };
}

function dnBox(el, job, may) {
  el.innerHTML = `<div class="panel wide" id="dn-box" style="margin-top:12px"><h4>📝 ${L('ملاحظاتك على الديتيلنج', 'Your notes on the detailing')}</h4><div id="dn-list"><div class="muted">…</div></div>
    ${may ? `<div style="margin-top:12px"><div class="ef"><label for="dn-text">${L('اكتب ملاحظاتك، كل ملاحظة في سطر', 'Write your notes, one on each line')}</label><textarea id="dn-text" rows="4" maxlength="4000" style="width:100%;box-sizing:border-box"></textarea></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px"><input id="dn-mark" class="ltr" maxlength="120" style="width:auto" placeholder="${L('المارك أو رقم اللوحة', 'Mark or sheet')}" aria-label="${L('المارك أو رقم اللوحة', 'Mark or sheet')}">
      <label class="btn ghost sm" style="cursor:pointer">📎 ${L('أضف صورة', 'Add a picture')}<input id="dn-file" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></label><span class="muted">${L('أو الصق الاسكرين شوت بـ Ctrl+V', 'or paste a screenshot with Ctrl+V')}</span>
      <label class="chk" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="dn-ai" style="width:auto" ${localStorage.getItem(DN_AI) === '1' ? 'checked' : ''}> ${L('استخدم الذكاء الاصطناعي', 'Use AI')}</label><button class="btn sm" id="dn-add">${L('سجّل', 'Record')}</button></div>
    <div id="dn-3d" style="margin-top:8px"></div><div id="dn-pics" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"></div><div id="dn-read" aria-live="polite"></div></div>` : ''}</div>`;
  let files = [];
  const draw = async () => {
    const notes = await dnList(job.id), top = notes.filter(n => !n.parent_id).sort((a, b) => (a.status === b.status ? b.id - a.id : a.status === 'open' ? -1 : 1)); let pics = [];
    if (top.length) { const { data, error } = await S.sb.from('detail_note_pics').select('note_id,path,name').in('note_id', top.map(n => n.id)).order('id'); if (error) throw error; pics = data || []; }
    if (!el.isConnected) return; const box = $('#dn-list', el), typed = new Map($$('[data-dnr]', box).map(i => [i.dataset.dnr, i.value]));
    box.innerHTML = top.map(n => { const o = n.status === 'open'; return `<div data-dnn="${n.id}" style="padding:8px 0;border-bottom:1px solid #e6eaf1"><div><span class="pill ${o ? 'ret' : 'in'}">${o ? L('مفتوحة', 'Open') : L('اتقفلت', 'Closed')}</span>${n.mark ? ` <b class="ltr">${esc(n.mark)}</b>` : ''}${n.place ? ` <span class="muted">${esc(n.place)}</span>` : ''}</div>
      <div dir="auto" style="white-space:pre-line">${esc(n.body)}</div>${n.ai_text ? `<div class="muted" dir="auto">← ${esc(n.ai_text)}</div>` : ''}<div class="muted" style="font-size:12px">${esc(n.created_by_name || '')} · ${esc(dtL(n.created_at))}${o ? '' : ` · ${L('قفلها', 'closed by')} ${esc(n.closed_by_name || '')}`}</div>
      ${notes.filter(r => r.parent_id === n.id).map(r => `<div style="margin-top:6px;padding-inline-start:10px;border-inline-start:3px solid #d9dfe8"><span dir="auto">${esc(r.body)}</span> <span class="muted">${esc(r.created_by_name || '')}</span></div>`).join('')}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center">${pics.filter(p => p.note_id === n.id).map(p => `<button class="btn ghost sm" data-dnp="${esc(p.path)}" title="${esc(p.name || '')}" style="padding:2px"><img alt="${esc(p.name || L('صورة', 'Picture'))}" style="height:56px;display:block"></button>`).join('')}
        ${may && o ? `<input data-dnr="${n.id}" maxlength="4000" style="flex:1;min-width:140px" placeholder="${L('اكتب رد', 'Write a reply')}" aria-label="${L('رد', 'Reply')}"><button class="btn ghost sm" data-dnz="${n.id}">${L('رد', 'Reply')}</button>` : ''}
        ${may && (n.created_by === S.user.id || isAdm() || isHead('detailing')) ? `<button class="btn ghost sm" data-dnc="${n.id}">${o ? L('اقفلها', 'Close') : L('افتحها تاني', 'Open again')}</button>` : ''}</div></div>`; }).join('') || `<div class="muted">${L('لسه مفيش ملاحظات.', 'No notes yet.')}</div>`;
    $$('[data-dnr]', box).forEach(i => { i.value = typed.get(i.dataset.dnr) || ''; });
    $$('[data-dnp]', box).forEach(b => { dnPic($('img', b), b.dataset.dnp); b.onclick = () => dnShow(b.dataset.dnp, b.title); });
    const on = (q, fn) => $$(q, box).forEach(b => b.onclick = async () => { try { await fn(b); } catch (e) { fail(e); } });
    on('[data-dnz]', async b => { const id = Number(b.dataset.dnz), body = $(`[data-dnr="${id}"]`, box).value.trim(); if (!body) return $(`[data-dnr="${id}"]`, box).focus(); const { error } = await S.sb.from('detail_notes').insert({ eng_job: job.id, parent_id: id, body }); if (error) throw error; $(`[data-dnr="${id}"]`, box).value = ''; await draw(); });
    on('[data-dnc]', async b => { const n = top.find(x => x.id === Number(b.dataset.dnc)), { error } = await dnClose(n.id, n.status === 'open'); if (error) throw error; await draw(); });
  };
  const start = () => draw().catch(e => { console.error(e); if (el.isConnected) $('#dn-list', el).innerHTML = `<div class="msg err">${L('الملاحظات ما اتفتحتش', 'The notes could not be opened')}: ${esc(errText(e))}</div>`; });
  if (!may) return start();
  const pics = $('#dn-pics', el), paint = () => { pics.innerHTML = files.map((f, i) => `<span style="position:relative"><img alt="${esc(f.name)}" src="${f._u ||= URL.createObjectURL(f)}" style="height:70px;border:1px solid #d9dfe8;border-radius:6px"><button class="btn ghost sm" data-dnx="${i}" aria-label="${L('شيل الصورة', 'Remove the picture')}" style="position:absolute;top:2px;inset-inline-end:2px;padding:0 6px">×</button></span>`).join(''); $$('[data-dnx]', pics).forEach(b => b.onclick = () => { files.splice(Number(b.dataset.dnx), 1); paint(); }); };
  const take = list => { files.push(...nrPicsOk(list, files.length)); paint(); };
  $('#dn-file', el).onchange = e => { take([...e.target.files]); e.target.value = ''; };
  $('#dn-text', el).addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); take(f); } });
  $('#dn-ai', el).onchange = e => localStorage.setItem(DN_AI, e.target.checked ? '1' : '0');
  const done = async msg => { $('#dn-text', el).value = ''; $('#dn-mark', el).value = ''; $('#dn-read', el).innerHTML = ''; files = []; paint(); toast(msg); await draw(); };
  $('#dn-add', el).onclick = async () => { const rd = $('#dn-read', el); try {
    const lines = $('#dn-text', el).value.split(/\n+/).map(t => t.trim()).filter(Boolean), mark = $('#dn-mark', el).value.trim(); if (!lines.length && !files.length) throw new Error(L('اكتب الملاحظة أو ضيف صورة الأول', 'Write the note or add a picture first'));
    const plain = () => (lines.length ? lines : [L('ملاحظة بالصورة', 'Note in the picture')]).map(body => ({ body, mark: mark || null }));
    if (!$('#dn-ai', el).checked) { await dnSave(job.id, plain(), files); return await done(L('اتسجلت ✔', 'Recorded ✔')); }
    rd.innerHTML = `<div class="msg wait" style="margin-top:8px">${L('الذكاء الاصطناعي بيقرا ملاحظاتك...', 'The AI is reading your notes...')}</div>`;
    let R; try { R = dnRows(await dnAsk(job, lines, files), lines, mark); }
    catch (e) { rd.innerHTML = `<div class="msg err" style="margin-top:8px">${L('الذكاء الاصطناعي ما ردش', 'The AI did not answer')}: ${esc(errText(e))} <button class="btn ghost sm" id="dn-plain">${L('سجّلها زي ما هي', 'Record as written')}</button></div>`; $('#dn-plain', el).onclick = async () => { try { await dnSave(job.id, plain(), files); await done(L('اتسجلت ✔', 'Recorded ✔')); } catch (er) { fail(er); } }; return; }
    rd.innerHTML = `<div class="msg wait" style="margin-top:8px"><b>${L('فهمت كده', 'Understood as')}</b><ul style="margin:6px 0">${R.rows.map(r => `<li><span dir="auto">${esc(r.body)}</span>${r.mark ? ` <b class="ltr">${esc(r.mark)}</b>` : ''}${r.ai_text ? `<div class="muted" dir="auto">← ${esc(r.ai_text)}</div>` : ''}</li>`).join('')}</ul>${R.asks.map(q => `<div><b dir="auto">${esc(q)}</b></div>`).join('')}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn sm" id="dn-yes">${L('أيوه، سجّلها', 'Yes, record')}</button><button class="btn ghost sm" id="dn-plain">${L('لأ، سجّل كلامي زي ما هو', 'No, record my words as written')}</button></div>${R.asks.length ? `<div class="muted" style="margin-top:4px">${L('ممكن ترد على السؤال في الكلام فوق وتدوس سجّل تاني.', 'You can answer the question in the words above and press Record again.')}</div>` : ''}</div>`;
    const yes = rows => async () => { try { await dnSave(job.id, rows, files); await done(L('اتسجلت ✔', 'Recorded ✔')); } catch (e) { fail(e); } };
    $('#dn-yes', el).onclick = yes(R.rows); $('#dn-plain', el).onclick = yes(plain());
  } catch (e) { rd.innerHTML = ''; fail(e); } };
  $('#dn-text', el).oninput = () => { $('#dn-read', el).innerHTML = ''; };
  dn3d($('#dn-3d', el), job, draw);
  return start();
}
/** 3D: the model of the approved design, for whoever the server lets read it (the assigned detailer, the head of Detailing, the manager) */
async function dn3d(el, job, changed) {
  let list = []; try { const { data, error } = await S.sb.rpc('tk_sources', { p_eng_job: job.id }); if (error) throw error; list = (data || []).filter(x => x.std_path); } catch (e) { return; }
  if (!el.isConnected || !list.length) return;
  el.innerHTML = `${list.map((x, i) => `<button class="btn ghost sm" data-dn3="${i}">🧊 ${L('علّم على العضو في الـ 3D', 'Mark the member in 3D')}${list.length > 1 ? ` — ${esc(x.building)}` : ''}</button>`).join(' ')} <span class="muted">${L('موديل الديزاين المعتمد', 'the approved design model')}</span>`;
  $$('[data-dn3]', el).forEach(b => b.onclick = async () => { const x = list[Number(b.dataset.dn3)]; b.disabled = true; try {
    const { data, error } = await ST_FILES().download(x.std_path); if (error) throw error;
    st3Open({ std: await data.text(), result: null, title: `${x.building || ''} Rev ${x.revision}`, notes: { plain: true, model: null, rf: x.std_path, ap: { me: isAdm() || isHead('detailing') }, tab: 'v', changed: () => changed().catch(fail),
      list: async () => (await dnList(job.id)).filter(n => !n.model || n.model === x.std_path).map(n => ({ ...n, kind: 'note', rf_job: n.model || '', members: n.model ? n.members : [] })),
      add: rows => S.sb.from('detail_notes').insert(rows.map(r => ({ eng_job: job.id, body: r.body, place: r.place, model: x.std_path, members: r.members, spots: r.spots }))),
      reply: (id, body) => S.sb.from('detail_notes').insert({ eng_job: job.id, parent_id: id, body }), close: dnClose } });
  } catch (e) { fail(e); } finally { b.disabled = false; } });
}
/** return the drawings to the station: the open notes that name a mark or a sheet fill the rows, to be checked and sent by the person */
async function dnFill(el, j, row) {
  if (!j.eng_job) return; const { data, error } = await S.sb.from('detail_notes').select('body,ai_text,mark').eq('eng_job', j.eng_job).eq('status', 'open').is('parent_id', null).order('id'); if (error || !data?.length) return;
  const named = data.filter(n => n.mark); if (!named.length || !el.isConnected) return;
  $('#tk-rows', el).insertAdjacentHTML('beforebegin', `<button class="btn ghost sm" id="tk-notes">📝 ${L('هات ملاحظات الديتيلنج المفتوحة', 'Bring the open detailing notes')} (${named.length})</button>`);
  $('#tk-notes', el).onclick = e => { e.currentTarget.remove(); for (const n of named) { let r = $$('[data-tkr]', el).find(x => !$('[data-m]', x).value && !$('[data-c]', x).value); if (!r) { $('#tk-rows', el).insertAdjacentHTML('beforeend', row()); r = $$('[data-tkr]', el).at(-1); } $('[data-m]', r).value = n.mark; $('[data-c]', r).value = (n.ai_text || n.body).replace(/\s+/g, ' ').slice(0, 1000); } };
}

// ---------- the page
async function pageDetailJob() {
  if (!S._dn) return go('detail_work');
  const { data: job, error } = await S.sb.from('eng_jobs').select('*').eq('id', S._dn).maybeSingle(); if (error) return fail(error); if (!job || job.stage !== 'detailing') { toast(L('الشغلانة دي مش موجودة', 'This job no longer exists'), true); return go('detail_work'); }
  const tk = job.part !== 'erec' && (isAdm() || await tkFlag());
  let design = null; if (PAGES.design_work && permCan('design_work')) { const { data } = await S.sb.from('eng_jobs').select('*').eq('project_no', job.project_no).eq('stage', 'design').order('id', { ascending: false }); design = (data || []).find(d => d.status !== 'cancelled' && (d.phase || 1) === (job.phase || 1)) || null; }
  const { data: may } = await S.sb.rpc('detail_note_can');
  if (S.page !== 'detail_job' || S._dn !== job.id) return;
  $('#page').innerHTML = `<div class="page-head"><button class="btn ghost" id="dn-back">${L('رجوع للديتيلنج', 'Back to Detailing')}</button><h1>${L('الديتيلنج', 'Detailing')} <span class="ltr">${esc(job.project_no)}</span></h1><div class="grow"></div>
      <button class="btn ghost" id="dn-job">📁 ${L('الشغلانة والملفات', 'The job and its files')}</button>${design ? `<button class="btn ghost" id="dn-design">📐 ${L('التصميم', 'Design')}</button>` : ''}</div>
    <div class="muted">${esc(pname(job.project_no))} · <span class="ltr">Phase ${esc(job.phase || 1)} · Rev${esc(revS(job.rev))}</span> ${esc(jobPartTxt(job.part))} · ${esc(job.assignee_name || '')}</div><div id="dn-station"></div><div id="dn-notes"></div>`;
  $('#dn-back').onclick = () => go('detail_work'); $('#dn-job').onclick = () => openJob(job, 'detailing');
  if (tk) { const focus = S._tkFocus; S._tkFocus = null; pageTekla(job, focus, $('#dn-station')).catch(fail); }      // not awaited: the notes do not wait for the station
  if (design) $('#dn-design').onclick = () => openJob(design, 'design');
  await dnBox($('#dn-notes'), job, may === true);
}
PAGES.detail_job = { t: L('ديتيلنج المشروع', 'Project detailing'), ico: '▤', g: 'eng', sub: 'detail_work', permAs: 'detail_work', r: () => pageDetailJob() };
NOTICE_GO.detn = n => { S._dn = Number(n.ref); return 'detail_job'; }; NOTICE_MOD.detn = 'eng';
