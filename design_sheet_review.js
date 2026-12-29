/* RAFCO ERP — the tab "Drawings" of a design job: the drawings of the building sheet by sheet inside the program, with the notes of each sheet beside it.
   The person writes on a sheet (and can mark a place on it). RAFCO AI reads the notes together with the picture of the sheet and the list of what can be moved on it (server function note-ai, stage "sheet"),
   says what it understood, and after one yes the requests go to the drawing PC with the next draft, in the same rows and the same file block as design_sheet_notes.js.
   A note is a row of design_notes: the words {type: 'sheet', sheet, mark: [x, y, w, h] in mm}; what the AI made of it are rows of their own, change.from = id of the note. What no request can do is a reply under the note that begins with SV_AI.
   A request holds only while its row is open, so a solved note is closed and its requests stay open.
   Standing rules (drawing_rules, 59_drawing_rules.sql): with a change, the ERP asks for it by itself on every sheet of that kind, on every building, once (change.rule = id). Without one, the drawing program has to learn it: the list goes to the AutoCAD project as a file.
   The AI's answer is checked here against what was offered; nothing is recorded or sent before the yes. Loaded after design_sheet_move.js and design_note_ai.js. */
'use strict';
const SV_AI = '🤖 ', SV_KINDS = new Set('general-notes open-points revision-notes key-plan welding-map 3d-view frame plan deck purlins elevation section stair side-wall end-wall side-wall-sheeting end-wall-sheeting column-base-plan roof-framing-plan roof-purlins-plan roof-sheeting-plan connections bases-anchor-bolts column-reactions cut'.split(' '));
let SV = null;                                                            // the open view, one at a time
/** frame:F1, B1:frame:F1, connections/2 -> frame, frame, connections. In a file of several buildings the building comes first */
const svKind = id => { const p = String(id ?? '').replace(/\/\d+$/, '').split(':'), k = SV_KINDS.has(p[0]) || p.length === 1 ? p[0] : p[1]; return /^[a-z0-9-]{2,40}$/.test(k || '') ? k : null; };
const svWords = n => dsIs(n) && !n.parent_id && !n.change.from && !n.change.rule && !dsHas(n.change) && !!(n.body || '').trim();
const svRead = (n, all) => all.some(r => r.change?.from === n.id || (r.parent_id === n.id && r.body.startsWith(SV_AI)));
const svCanon = c => stKey({ hidden: !!c.hidden, scale: c.scale || null, hide_dimensions: [...(c.hide_dimensions || [])].sort() });

// ---------- the standing rules ----------
const svRules = async () => fetchAll(() => S.sb.from('drawing_rules').select('*').order('id'));
/** the rows that the rules ask for on this list of sheets. One that was made before, even if it was cancelled on this building, is not made again */
function svRuleRows(rules, list, notes, acc, model, rev) {
  const out = [];
  for (const r of rules) if (r.state === 'on' && r.change) for (const s of list) {
    if (svKind(s.id) !== r.sheet_kind || notes.some(n => n.change?.rule === r.id && n.change.sheet === s.id)) continue;
    const mine = notes.filter(n => dsIs(n) && n.status === 'open' && n.change.sheet === s.id), c = {};      // what a person asked on this very sheet counts more
    if (r.change.hidden && acc.has('hidden') && !DS_FIXED.test(s.id) && !s.hidden) c.hidden = true;
    if (r.change.scale && acc.has('scale') && /^1:\d+$/.test(s.scale || '') && s.scale !== `1:${r.change.scale}` && !mine.some(n => n.change.scale)) c.scale = r.change.scale;
    const d = (acc.has('hide_dimensions') && r.change.hide_dimensions || []).filter(g => !mine.some(n => n.change.hide_dimensions?.includes(g))); if (d.length) c.hide_dimensions = d;
    if (dsHas(c)) { const title = dsTitle(s).slice(0, 200); out.push(svRow(model, { type: 'sheet', sheet: s.id, title, rev, rule: r.id, say: r.body.slice(0, 400), ...c }, '', title)); }
  }
  return out;
}
const svRow = (model, change, body, title, parent = null) => ({ model_id: model, parent_id: parent, kind: change ? 'change' : 'note', body, change, members: [], spots: [], place: parent ? null : `${L('لوحة', 'Sheet')}: ${title}`.slice(0, 300) });
/** orders the next draft with everything that is recorded. Throws the reason when it cannot */
async function svOrder(root) {
  const [ctx, j] = root?._dsArg || []; if (!ctx) throw new Error(L('الملاحظات اتسجلت. عشان تتبعت لمحطة الرسم افتح تابة التصميم واستنى صندوق رسومات التصميم يظهر، وبعدها ارجع دوس ابعت.', 'The notes are recorded. To send them to the drawing station open the Design tab, wait for the box of the design drawings, then come back and press Send.'));
  if (ddChanged(root, ctx, j)) throw new Error(DD_CHANGED);
  const row = await stLast(ctx); if (!ddClosed(row, j)) throw new Error(L('الملاحظات اتسجلت، بس التصميم المفتوح لسه ما اتفحصش على STAAD واتعتمد، فما ينفعش يترسم دلوقتي.', 'The notes are recorded, but the open design is not checked in STAAD and approved yet, so it cannot be drawn now.'));
  await pdTool(); const src = ddSource(ctx, j, row); if (!src.design) throw new Error(pdWhy(src.why));
  const { error } = await S.sb.rpc('draw_order_design', { p_st_job: row.id, p_design: await src.design() }); if (error) throw ddWords(error);
}
/** the first draft of a building gives the list of its sheets; the rules are then asked for and it is drawn once more. Never on approved drawings */
const SV_DONE = new Set();
{ const base = dsDraw; dsDraw = async function (dd, root, ctx, j) {
  await base(dd, root, ctx, j); if (!dd.isConnected || !(await ddFlag())) return;
  try { const row = await stLast(ctx); if (!ddClosed(row, j)) return;
    const { data, error } = await S.sb.from('draw_jobs').select('id,status,approves,result').eq('st_job', row.id).eq('options->>kind', 'design').order('id', { ascending: false }).limit(10); if (error) throw error;
    const draft = (data || []).find(d => !d.approves && d.status !== 'cancelled'); if (draft?.status !== 'done' || !Array.isArray(draft.result?.sheet_list) || data.some(d => d.approves === draft.id && d.status !== 'cancelled') || SV_DONE.has(draft.id)) return;
    if (!ctx.ed && !(await stApproval()).me) return; SV_DONE.add(draft.id);
    const model = ctx.est().id, [rules, notes, acc] = await Promise.all([svRules(), dsAll(model), pdTool().then(dsAccepts)]); if (!acc) return;
    const rows = svRuleRows(rules, draft.result.sheet_list, notes, acc, model, String(ctx.job?.rev ?? '0').padStart(2, '0')); if (!rows.length) return;
    const { error: e } = await S.sb.from('design_notes').insert(rows); if (e) throw e; await svOrder(root); toast(L('قواعد الرسم الثابتة اتطبقت، والمسودة بتترسم بيها', 'The standing drawing rules are applied and the draft is being drawn with them'));
    if (dd.isConnected) await ddPanel(dd.parentElement.querySelector('#st-box'), root, ctx, j);
  } catch (e) { console.warn('drawing rules', e); }
}; }

// ---------- the tab ----------
{ const base = pageStaadDesign; pageStaadDesign = async function (job, ...a) {
  SV?.stop(); const r = await base(job, ...a), el = $('#sd-b'), model = Number($('[data-sdm].on')?.dataset.sdm); if (!el || !model || $('#sv-tabs')) return r;
  el.insertAdjacentHTML('beforebegin', `<div class="tabs" id="sv-tabs"><a data-sv="d" class="active" tabindex="0" role="button">🏗 ${L('التصميم', 'Design')}</a><a data-sv="s" tabindex="0" role="button">📐 ${L('اللوحات لوحة لوحة', 'Drawings, sheet by sheet')}</a></div>`);
  const box = document.createElement('div'); box.id = 'sv-b'; box.hidden = true; el.after(box);
  const show = on => { $$('#sv-tabs a').forEach(x => x.classList.toggle('active', x.dataset.sv === (on ? 's' : 'd'))); el.style.display = on ? 'none' : ''; box.hidden = !on; SV?.stop(); if (on) svOpen(box, job, model, el).catch(e => { box.innerHTML = `<div class="msg err" dir="auto">${L('اللوحات ما اتفتحتش', 'The drawings did not open')}: ${esc(errText(e))}</div>`; }); };
  $$('#sv-tabs a').forEach(x => { x.onclick = () => show(x.dataset.sv === 's'); x.onkeydown = e => { if (e.key === 'Enter') show(x.dataset.sv === 's'); }; });
  return r;
}; }

const SV_W = 2600;
async function svPdf(path) {
  const { blob } = await getBlob(path); await loadScript('ocr/pdf.min.js'); const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = 'ocr/pdf.worker.min.js';
  return lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
}
/** one page as a canvas, with its size in mm */
async function svPage(doc, no) {
  const pg = await doc.getPage(Number(no)), v = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: SV_W / v.width }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
  await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; return { c, W: v.width * DM_MM, H: v.height * DM_MM };
}
const svBlob = (c, q = .85) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('picture'))), 'image/jpeg', q));
/** the marked place with some of the sheet around it and a red frame. m = [x, y, w, h] in mm from the lower left corner */
function svCrop({ c, W, H }, m) {
  const k = c.width / W, pad = 18, x = Math.max(0, m[0] - pad), y = Math.max(0, m[1] - pad), w = Math.min(W, m[0] + m[2] + pad) - x, h = Math.min(H, m[1] + m[3] + pad) - y, o = document.createElement('canvas'); o.width = Math.round(w * k); o.height = Math.round(h * k);
  const g = o.getContext('2d'); g.drawImage(c, x * k, c.height - (y + h) * k, w * k, h * k, 0, 0, o.width, o.height); g.strokeStyle = '#c8102e'; g.lineWidth = 4; g.strokeRect((m[0] - x) * k, (y + h - m[1] - m[3]) * k, m[2] * k, m[3] * k); return o;
}

async function svOpen(box, job, model, designEl) {
  const V = SV = { live: true, at: null, doc: null, docId: null, R: new Map(), pics: [], mark: null, tick: 0, stop() { V.live = false; clearTimeout(V.t); document.removeEventListener('keydown', V.key); V.doc?.destroy(); V.doc = null; if (SV === V) SV = null; } }, on = () => V.live && box.isConnected;
  const root = () => $('.rf', designEl), rev = String(job.rev ?? '0').padStart(2, '0');
  box.innerHTML = `<div class="muted">${L('بيفتح اللوحات...', 'Opening the drawings...')}</div>`;

  async function load() {
    const [{ jobs, issued }, tool, ap, notes, rules] = await Promise.all([dsIssued(model), pdTool(), stApproval(), dsAll(model), svRules()]);
    const { data, error } = jobs.length ? await S.sb.from('draw_jobs').select('id,st_job,status,approves,result,created_at,revision:design->revision').in('st_job', jobs).eq('options->>kind', 'design').order('id', { ascending: false }).limit(30) : { data: [] }; if (error) throw error;
    const acc = await dsAccepts(tool), drafts = (data || []).filter(d => !d.approves && d.status !== 'cancelled'), pdf = d => (d.result?.files || []).find(f => f.kind === 'pdf'), shown = drafts.find(d => d.status === 'done' && Array.isArray(d.result?.sheet_list) && pdf(d));
    const ids = notes.map(n => n.id), pics = ids.length ? await S.sb.from('design_note_pics').select('note_id,path,name').in('note_id', ids).order('id') : { data: [] }; if (pics.error) throw pics.error;
    Object.assign(V, { issued, acc, ap, may: stEditable(job) || ap.me, notes, rules, latest: drafts[0], shown, picRows: pics.data || [], list: shown?.result.sheet_list || [], drawn: shown ? await dsDesign(shown.id) : null, was: !!shown && (data || []).some(d => d.approves === shown.id && d.status === 'done' && d.result?.draft === false) });
    if (shown && V.docId !== shown.id) {
      const it = shown.result.files.find(f => f.kind === 'items'), [doc, items] = await Promise.all([svPdf(pdf(shown).path), it ? getBlob(it.path).then(b => b.blob.text()).then(JSON.parse).catch(() => null) : null]);
      if (!on()) return doc.destroy(); V.doc?.destroy(); Object.assign(V, { doc, docId: shown.id, items: items || {}, page: null });
    }
    if (!V.list.some(s => s.id === V.at)) V.at = (V.list.find(s => s.no != null && !DS_FIXED.test(s.id)) || V.list[0])?.id ?? null;
  }
  const okKey = () => 'sv_ok_' + V.docId, okSet = () => { try { return new Set(JSON.parse(localStorage.getItem(okKey())) || []); } catch (e) { return new Set(); } };
  const setOk = (id, yes) => { const s = okSet(); yes ? s.add(id) : s.delete(id); try { localStorage.setItem(okKey(), JSON.stringify([...s])); } catch (e) { /* only a tick */ } };
  const words = id => V.notes.filter(n => svWords(n) && n.status === 'open' && (id === undefined || (n.change.sheet ?? null) === id)), unread = () => words().filter(n => n.change.sheet && V.list.some(s => s.id === n.change.sheet) && !svRead(n, V.notes)), sheet = () => V.list.find(s => s.id === V.at);

  function frame() {
    if (!V.shown) { const busy = V.latest && pdOpen(V.latest); box.innerHTML = `<div class="msg wait" id="sv-none">${busy ? L('الرسومات بتترسم دلوقتي، وهتظهر هنا لوحدها أول ما تخلص.', 'The drawings are being drawn now and appear here by themselves.') : L('لسه مفيش رسومات للمبنى ده. الرسومات بتطلع من تابة التصميم بعد ما فحص STAAD يتعتمد، وبعدها هتتفتح هنا لوحة لوحة.', 'This building has no drawings yet. They are made in the Design tab after the STAAD check is approved, and then open here sheet by sheet.')}</div><div id="sv-rules"></div>`; rulesBox(); return; }
    box.innerHTML = `<div id="sv-busy"></div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><button class="btn ghost" id="sv-prev">${L('→ السابقة', '← Previous')}</button><select id="sv-sel" style="flex:1;min-width:180px;max-width:520px" aria-label="${L('اللوحة', 'Sheet')}"></select><button class="btn" id="sv-next">${L('التالية ←', 'Next →')}</button><button class="btn ghost sm" id="sv-in" aria-label="${L('كبّر', 'Zoom in')}">➕</button><button class="btn ghost sm" id="sv-out" aria-label="${L('صغّر', 'Zoom out')}">➖</button></div>
      <div class="chips" id="sv-chips" style="margin-bottom:8px;max-height:76px;overflow:auto"></div>
      <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start"><div style="flex:3 1 560px;min-width:0"><div id="sv-view" dir="ltr" style="overflow:auto;max-height:78vh;border:1px solid var(--line);background:#eef1f6"><div id="sv-page" style="position:relative;width:100%"></div></div></div>
        <div style="flex:1 1 290px;min-width:0" class="panel"><h4 id="sv-h" dir="auto"></h4><div id="sv-old"></div><div id="sv-list"></div>
          <div id="sv-form"><div class="ef" style="margin-top:10px"><label for="sv-text">${L('ملاحظتك على اللوحة دي', 'Your note on this sheet')}</label><textarea id="sv-text" rows="4" maxlength="1000" style="width:100%;box-sizing:border-box" placeholder="${L('مثال: رقم 7000 راكب على الكلام اللي جنبه', 'Example: the number 7000 lies on the text beside it')}"></textarea></div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0"><button class="btn ghost sm" id="sv-mark" aria-pressed="false">🔴 ${L('علّم على المكان', 'Mark the place')}</button><label class="btn ghost sm" style="cursor:pointer">📎 ${L('صورة', 'Picture')}<input id="sv-file" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></label></div><div class="muted" id="sv-pics"></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="sv-add">${L('سجّل الملاحظة', 'Record the note')}</button><button class="btn ghost" id="sv-ok">✔ ${L('سليمة، اللي بعدها', 'Fine, next one')}</button></div></div></div></div>
      <div id="sv-ai" style="margin-top:12px"></div><div id="sv-rules" style="margin-top:12px"></div>`;
    const step = d => { const i = V.list.findIndex(s => s.id === V.at) + d; if (V.list[i]) goTo(V.list[i].id); };
    $('#sv-prev', box).onclick = () => step(-1); $('#sv-next', box).onclick = () => step(1); $('#sv-sel', box).onchange = e => goTo(e.target.value);
    V.zoom = 1; const view = $('#sv-view', box), zoom = k => { const p = $('#sv-page', box), cx = (view.scrollLeft + view.clientWidth / 2) / p.clientWidth, cy = (view.scrollTop + view.clientHeight / 2) / p.clientHeight; V.zoom = Math.min(8, Math.max(1, V.zoom * k)); p.style.width = `${V.zoom * 100}%`; view.scrollLeft = cx * p.clientWidth - view.clientWidth / 2; view.scrollTop = cy * p.clientHeight - view.clientHeight / 2; };
    $('#sv-in', box).onclick = () => zoom(1.5); $('#sv-out', box).onclick = () => zoom(1 / 1.5);
    const take = l => { V.pics.push(...nrPicsOk(l, V.pics.length + (V.mark ? 1 : 0))); picsTxt(); }; $('#sv-file', box).onchange = e => { take([...e.target.files]); e.target.value = ''; }; $('#sv-text', box).addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); take(f); } });
    $('#sv-mark', box).onclick = () => { V.marking = !V.marking; markUi(); }; $('#sv-add', box).onclick = act(async () => { if (!pending()) { $('#sv-text', box).focus(); throw new Error(L('اكتب الملاحظة الأول', 'Write the note first')); } await save(); paint(); });
    $('#sv-ok', box).onclick = act(async () => { if (pending()) await save(); else setOk(V.at, true); const i = V.list.findIndex(s => s.id === V.at); if (V.list[i + 1]) await goTo(V.list[i + 1].id); else { paint(); toast(L('دي آخر لوحة', 'This is the last sheet')); } });
    $('#sv-form', box).hidden = !V.may; paint(); draw();
  }
  /** app.js already closes a pressed button until its work is done. Recording and closing notes go one after the other, no press is lost; of the longer work (reading, sending) one at a time */
  let line = Promise.resolve(), working = false; const act = fn => () => (line = line.then(fn).catch(fail)), big = fn => async () => { if (working) return; working = true; try { await line; await fn(); } catch (x) { fail(x); } finally { working = false; } };
  const pending = () => !!($('#sv-text', box)?.value.trim() || V.pics.length || V.mark);
  const picsTxt = () => { const e = $('#sv-pics', box); if (e) e.innerHTML = [V.mark ? `🔴 ${L('المكان متعلّم', 'the place is marked')}` : '', V.pics.length ? `📎 ${V.pics.length}` : ''].filter(Boolean).join(' · ') + (V.mark || V.pics.length ? ` <a class="link" id="sv-nopic">${L('شيلهم', 'remove')}</a>` : ''); const x = $('#sv-nopic', box); if (x) x.onclick = () => { V.mark = null; V.pics = []; picsTxt(); marks(); }; };
  /** leaving a sheet records what was written on it, so nothing is lost on the way */
  async function goTo(id) { try { if (pending()) await save(); } catch (e) { $('#sv-sel', box).value = V.at; return fail(e); } if (!on()) return; V.at = id; V.marking = false; paint(); draw(); }
  /** the form is emptied at once, so a second press or the next sheet never records the same words twice; when recording fails the words come back */
  async function save() {
    const s = sheet(), T = $('#sv-text', box), body = T.value.trim(), title = dsTitle(s).slice(0, 200), mark = V.mark, pics = V.pics, P = V.page; T.value = ''; V.pics = []; V.mark = null; V.marking = false; picsTxt();
    let paths, id;
    try {
      const files = [...pics]; if (mark && P) files.unshift(new File([await svBlob(svCrop(P, mark))], `${L('مكان الملاحظة', 'marked place')} ${s.no}.jpg`, { type: 'image/jpeg' })); paths = await nrUpload(files);
      const { data, error } = await S.sb.from('design_notes').insert([svRow(model, { type: 'sheet', sheet: s.id, title, rev, ...(mark ? { mark } : {}) }, body || L('ملاحظة بالصورة', 'Note in the picture'), title)]).select('id'); if (error) throw error; id = data[0].id;
    } catch (e) { if (V.at === s.id) { T.value = [body, T.value].filter(Boolean).join('\n'); V.pics = [...pics, ...V.pics]; V.mark ||= mark; picsTxt(); marks(); } throw e; }
    setOk(s.id, false); toast(L('اتسجلت ✔', 'Recorded ✔')); if (paths.length) try { await nrAttach([id], paths); } catch (e) { fail(new Error(`${L('الملاحظة اتسجلت من غير الصورة', 'The note was recorded without its picture')}: ${errText(e)}`)); }
    await again();
  }
  const again = async () => { const n = V.notes = await dsAll(model); const ids = n.map(x => x.id); if (ids.length) { const { data } = await S.sb.from('design_note_pics').select('note_id,path,name').in('note_id', ids).order('id'); V.picRows = data || []; } };

  // ---------- the sheet ----------
  async function draw() {
    const my = ++V.tick, s = sheet(), page = $('#sv-page', box); if (!s || !page) return; V.page = null;
    if (s.no == null) { page.innerHTML = `<div class="muted" style="padding:24px" dir="auto">${L('اللوحة دي مخفية من الرسومات بطلب منك.', 'This sheet is left out of the set by request.')}</div>`; return; }
    if (!page.firstChild) page.innerHTML = `<div class="muted" style="padding:24px">${L('بيفتح اللوحة...', 'Opening the sheet...')}</div>`; else page.style.opacity = .5;
    try { const P = await svPage(V.doc, s.no); if (my !== V.tick || !on()) return; V.page = P; P.c.style.cssText = 'width:100%;display:block'; page.replaceChildren(P.c); marks(); drag(P); } catch (e) { if (my === V.tick && on()) page.innerHTML = `<div class="msg err" dir="auto">${L('اللوحة ما اتفتحتش', 'The sheet did not open')}: ${esc(errText(e))}</div>`; } finally { page.style.opacity = ''; markUi(); }
  }
  /** the marked places of the open notes, with the number each note has in the list */
  function marks() {
    const page = $('#sv-page', box); if (!V.page || !page) return; $$('.sv-m', page).forEach(x => x.remove()); const { W, H } = V.page;
    const put = (m, t, hot) => { const d = document.createElement('div'); d.className = 'sv-m'; d.style.cssText = `position:absolute;pointer-events:none;box-sizing:border-box;border:2px ${hot ? 'dashed' : 'solid'} #c8102e;left:${m[0] / W * 100}%;bottom:${m[1] / H * 100}%;width:${m[2] / W * 100}%;height:${m[3] / H * 100}%`; if (t) { const b = document.createElement('span'); b.textContent = t; b.style.cssText = 'position:absolute;top:-22px;left:-2px;background:#c8102e;color:#fff;border-radius:9px;padding:0 7px;font-size:12px;line-height:19px'; d.append(b); } page.append(d); return d; };
    words(V.at).forEach((n, i) => { const m = n.change.mark; if (Array.isArray(m) && m.length === 4 && m.every(Number.isFinite)) put(m, String(i + 1)); }); if (V.mark) put(V.mark, '', true);
  }
  const markUi = () => { const b = $('#sv-mark', box), p = $('#sv-page', box); if (!b) return; b.setAttribute('aria-pressed', !!V.marking); b.classList.toggle('ghost', !V.marking); b.textContent = '🔴 ' + (V.marking ? L('ارسم مربع على المكان', 'Draw a box on the place') : L('علّم على المكان', 'Mark the place')); p.style.cursor = V.marking ? 'crosshair' : ''; p.style.touchAction = V.marking ? 'none' : ''; };
  function drag({ W, H }) {
    const page = $('#sv-page', box); let a = null; const at = e => { const r = page.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * W, (1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))) * H]; };
    const to = e => { const b = at(e), r = v => Math.round(v * 10) / 10; V.mark = [r(Math.min(a[0], b[0])), r(Math.min(a[1], b[1])), r(Math.abs(a[0] - b[0])), r(Math.abs(a[1] - b[1]))]; marks(); };
    page.onpointerdown = e => { if (!V.marking || e.button) return; e.preventDefault(); a = at(e); page.setPointerCapture(e.pointerId); }; page.onpointermove = e => { if (a) to(e); };
    page.onpointerup = e => { if (!a) return; to(e); a = null; if (V.mark[2] < 1.5 || V.mark[3] < 1.5) V.mark = null; else { V.marking = false; $('#sv-text', box).focus({ preventScroll: true }); } marks(); markUi(); picsTxt(); }; page.onpointercancel = () => { a = null; };
  }

  // ---------- the notes of the sheet ----------
  function paint() {
    if (!V.shown || !$('#sv-sel', box)) return; const s = sheet(), good = okSet(), i = V.list.indexOf(s), name = q => `${q.no ?? '—'} · ${dsTitle(q)}`;
    $('#sv-sel', box).innerHTML = V.list.map(q => `<option value="${esc(q.id)}">${esc(name(q))}</option>`).join(''); $('#sv-sel', box).value = V.at; $('#sv-prev', box).disabled = i <= 0; $('#sv-next', box).disabled = i >= V.list.length - 1;
    $('#sv-chips', box).innerHTML = V.list.map(q => { const n = words(q.id).length; return `<button class="chip ${q.id === V.at ? 'on' : ''}" data-svs="${esc(q.id)}" title="${esc(dsTitle(q))}" aria-label="${esc(name(q))}">${q.no ?? '—'}${n ? ` 📝${n}` : good.has(q.id) ? ' ✔' : ''}</button>`; }).join(''); $$('[data-svs]', box).forEach(b => b.onclick = () => goTo(b.dataset.svs));
    $('#sv-h', box).textContent = `${L('لوحة', 'Sheet')} ${s.no ?? '—'} ${L('من', 'of')} ${V.list.filter(q => q.no != null).length} · ${dsTitle(s)}`;
    const learn = V.rules.filter(r => !r.change && r.state === 'on' && r.sheet_kind === svKind(s.id)); $('#sv-old', box).innerHTML = learn.length ? `<details class="msg wait"><summary>${L('غلطات قديمة راجعها هنا', 'Earlier mistakes to check here')} (${learn.length})</summary><ul style="margin:4px 0 0">${learn.map(r => `<li dir="auto">${esc(r.body)}</li>`).join('')}</ul></details>` : '';
    const own = n => n.created_by === S.user.id || V.ap.me, st = n => dsState(n, V.notes, V.latest, V.latest?.id === V.shown.id ? V.drawn : V.nextDrawn, V.acc).map(q => `<div><span class="pill ${DS_PILL[q.k]}">${esc(q.t)}</span>${q.why ? ` <span class="muted" dir="auto">${esc(q.why)}</span>` : ''}</div>`).join('');
    const req = n => `<div style="margin-top:4px;padding-inline-start:8px;border-inline-start:3px solid #d9dfe8">${n.change.say ? `<div dir="auto">${esc(n.change.say)}</div>` : ''}${st(n)}${V.may && own(n) ? `<a class="link" data-svx="${n.id}">${L('الغي الطلب', 'Cancel the request')}</a>` : ''}</div>`;
    const list = words(V.at), loose = V.notes.filter(n => dsIs(n) && n.status === 'open' && n.change.sheet === V.at && dsHas(n.change) && !list.some(w => w.id === n.change.from));
    $('#sv-list', box).innerHTML = list.map((n, k) => `<div data-svn="${n.id}" style="padding:8px 0;border-bottom:1px solid #e6eaf1"><div dir="auto" style="white-space:pre-line"><b>${k + 1}.</b> ${esc(n.body)}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${V.picRows.filter(p => p.note_id === n.id).map(p => `<button class="btn ghost sm" data-svp="${esc(p.path)}" title="${esc(p.name || '')}" style="padding:2px"><img alt="${esc(p.name || L('صورة', 'Picture'))}" style="height:52px;display:block"></button>`).join('')}</div>
        ${V.notes.filter(r => r.parent_id === n.id).map(r => `<div class="muted" dir="auto" style="margin-top:4px">${esc(r.body)}</div>`).join('')}${V.notes.filter(r => r.change?.from === n.id && r.status === 'open').map(req).join('')}
        ${svRead(n, V.notes) ? '' : `<span class="pill gray">${L('لسه ما اتبعتتش', 'Not sent yet')}</span>`} ${V.may && own(n) ? `<a class="link" data-svc="${n.id}">${svRead(n, V.notes) ? L('✔ اتحلت', '✔ Solved') : L('امسحها', 'Remove')}</a>` : ''}</div>`).join('') + loose.map(req).join('') || `<div class="muted">${L('مفيش ملاحظات على اللوحة دي.', 'No notes on this sheet.')}</div>`;
    $$('[data-svp]', box).forEach(b => { nrPic($('img', b), b.dataset.svp); b.onclick = () => nrShow(b.dataset.svp, b.title); });
    const close = id => async () => { const { error } = await S.sb.rpc('st_note_close', { p_note: Number(id), p_closed: true }); if (error) throw error; V.R.delete(Number(id)); await again(); paint(); marks(); };
    $$('[data-svc]', box).forEach(b => b.onclick = act(close(b.dataset.svc))); $$('[data-svx]', box).forEach(b => b.onclick = act(close(b.dataset.svx)));
    marks(); picsTxt(); busyBox(); aiBox(); rulesBox();
  }
  function busyBox() {
    const e = $('#sv-busy', box), l = V.latest; if (!e) return;
    e.innerHTML = l && pdOpen(l) ? `<div class="msg wait">⏳ ${L('المحطة بترسم المسودة الجديدة. هتتبدّل هنا لوحدها أول ما تخلص.', 'The station is drawing the new draft. It replaces this one here by itself.')}</div>` : l && l.id !== V.shown.id ? `<div class="msg err">${L('المسودة الأخيرة ما كملتش، فاللي قدامك هي اللي قبلها.', 'The last draft did not finish, so this is the one before it.')} <span dir="auto">${esc(pdText(l.result?.error || ''))}</span></div>` : V.was ? `<div class="msg ok">${L('الرسومات دي معتمدة. أي تعديل محتاج اعتماد جديد.', 'These drawings are approved. Any change needs a new approval.')}</div>` : '';
  }

  // ---------- RAFCO AI ----------
  /** what the AI may choose from for one sheet, and the pictures in the order that it is told */
  async function ask(s, notes) {
    const P = s.id === V.at && V.page ? V.page : await svPage(V.doc, s.no), pictures = [{ type: 'image/jpeg', data: await toB64(await svBlob(small(P.c))) }], told = ['the whole sheet'], kind = svKind(s.id), g = V.acc?.has('sections') && !V.drawn.set ? V.drawn.grids : null;
    for (const [i, n] of notes.entries()) for (const p of V.picRows.filter(q => q.note_id === n.id)) { if (pictures.length >= 6) break; const { data, error } = await NR_BUCKET().download(p.path); if (error) throw error; pictures.push(await aiPic(data)); told.push(`note ${i}: ${n.change.mark && p === V.picRows.find(q => q.note_id === n.id) ? 'the marked place' : 'attached picture'}`); }
    const items = V.acc?.has('move') ? (V.items[s.id] || []).filter(q => q?.id) : [], text = notes.map(n => [n.body, ...V.notes.filter(r => r.parent_id === n.id).map(r => r.body.startsWith(SV_AI) ? `(you asked: ${r.body.slice(SV_AI.length)})` : `(answer: ${r.body})`)].join(' ').replace(/\s*\n\s*/g, ' ; ')).join('\n');
    V.size = [P.W, P.H]; const catalog = { stage: 'sheet', sheet: { id: s.id, title: dsTitle(s), scale: s.scale, no: s.no }, page_mm: [Math.round(P.W), Math.round(P.H)], pictures: told, marks: notes.flatMap((n, i) => (n.change.mark ? [{ note: i, box: n.change.mark }] : [])), requests: DS_BASE.filter(k => V.acc?.has(k) && !(k === 'hidden' && DS_FIXED.test(s.id)) && !(k === 'scale' && !/^1:\d+$/.test(s.scale || ''))), scales: DS_SCALES, dimension_groups: DS_DIM,
      items: items.slice(0, 400).map(q => ({ id: q.id, kind: q.kind, text: q.text, box: [q.x, q.y, q.w, q.h] })), ...(g ? { grids: { across: g.long.map(q => q.name), along: g.cross.map(q => q.name) } } : {}), rules: V.rules.filter(r => r.sheet_kind === kind && ['on', 'wait'].includes(r.state)).map(r => r.body) };
    const { data, error } = await S.sb.functions.invoke('note-ai', { body: { text, catalog, pictures } }); if (error) throw new Error(await aiReadErr(error)); if (data?.error || !Array.isArray(data?.actions)) throw new Error(data?.error || L('رد مش مفهوم', 'an answer that cannot be read'));
    return data.actions;
  }
  const small = c => { const o = document.createElement('canvas'), k = Math.min(1, AI_PIC / Math.max(c.width, c.height)); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k); const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height); return o; };
  /** one action of the AI against what was offered: { row } a request, { hand } something for the program or the engineer, { ask } a question */
  function check(a, s, n) {
    const say = String(a.say || '').trim().slice(0, 400), title = dsTitle(s).slice(0, 200), base = { type: 'sheet', sheet: s.id, title, rev, from: n.id, say }, rule = a.always && String(a.rule || '').trim().slice(0, 1000), acc = V.acc || new Set(), hand = who => ({ hand: who, say, rule: who === 'program' ? rule : '' });
    if (a.kind === 'question') return { ask: say }; if (a.kind === 'engineer') return hand('engineer'); if (a.kind === 'program') return hand('program');
    if (a.kind === 'sheet') { const d = [...new Set(a.hide_dimensions || [])], c = { ...(a.hidden ? { hidden: true } : {}), ...(a.scale ? { scale: a.scale } : {}), ...(d.length ? { hide_dimensions: d } : {}) };
      if (!dsHas(c) || (c.hidden && (!acc.has('hidden') || DS_FIXED.test(s.id))) || (c.scale && (!acc.has('scale') || !DS_SCALES.includes(c.scale) || !/^1:\d+$/.test(s.scale || ''))) || (d.length && (!acc.has('hide_dimensions') || !d.every(k => Object.hasOwn(DS_DIM, k))))) return hand('program');
      return { row: svRow(model, { ...base, ...c }, '', title), say, rule, change: c }; }
    if (a.kind === 'move') { const it = acc.has('move') && (V.items[s.id] || []).find(q => String(q.id) === a.item), P = V.size || [420, 297]; if (!it || !Number.isFinite(a.dx) || !Number.isFinite(a.dy)) return hand('program');
      const q = { ...it, dx: it.dx || 0, dy: it.dy || 0 }, to = dmClamp(q, q.dx + a.dx, q.dy + a.dy, P[0], P[1]); if (to.dx === q.dx && to.dy === q.dy) return hand('program');
      return { row: svRow(model, { ...base, move: [{ item: String(it.id), ...to, ...(it.text && String(it.text).length <= 300 ? { text: String(it.text) } : {}) }] }, '', title), say, rule }; }
    if (a.kind === 'section') { const dir = a.direction === 'across' ? 'long' : 'cross', l = (acc.has('sections') && !V.drawn.set && V.drawn.grids[dir]) || [], g = l.find(q => q.name === String(a.grid)), at = g && Math.round(g.at + a.metres_after * 1000), A = l.map(q => q.at); if (!g || !Number.isFinite(at) || at < Math.min(...A) || at > Math.max(...A)) return hand('program');
      const o = l.find(q => Math.abs(q.at - at) < 1), section = o ? { [dir === 'long' ? 'grid' : 'cross_grid']: o.name } : { [dir === 'long' ? 'along' : 'across']: Math.round(at - l[0].at) }, t = `${L('قطاع إضافي', 'Extra section')} ${dsCutName(section)}`.slice(0, 200); return { row: svRow(model, { ...base, sheet: null, title: t, section }, '', t), say, rule: '' }; }
    return hand('engineer');
  }
  async function read(only) {
    const todo = unread().filter(n => (only ? only === n.id : !V.R.has(n.id))), by = new Map(); for (const n of todo) by.set(n.change.sheet, [...(by.get(n.change.sheet) || []), n]);
    const parts = [...by].flatMap(([id, l]) => { const o = []; for (let i = 0; i < l.length; i += 3) o.push([id, l.slice(i, i + 3)]); return o; }); let k = 0;                       // three notes at a time: the server takes 4000 letters and 6 pictures
    for (const [id, l] of parts) { const s = V.list.find(q => q.id === id); V.say = `${L('RAFCO AI بيقرا لوحة', 'RAFCO AI is reading sheet')} ${s.no ?? '—'} (${++k}/${parts.length})...`; aiBox(); let acts;
      try { if (s.no == null) throw new Error(L('اللوحة مخفية', 'the sheet is left out')); acts = await ask(s, l); } catch (e) { V.say = ''; if (on()) aiBox(); throw new Error(`${L('RAFCO AI ما قراش لوحة', 'RAFCO AI did not read sheet')} ${s.no ?? '—'}: ${errText(e)}`); } if (!on()) return;
      l.forEach((n, i) => { const o = acts.filter(a => a && (l.length === 1 || a.note === i)).map(a => check(a, s, n)); V.R.set(n.id, o.length ? o : [{ hand: 'engineer', say: L('ما فهمتش الملاحظة دي، المهندس يراجعها', 'This note was not understood, an engineer has to look at it') }]); }); }
    V.say = ''; if (on()) aiBox();
  }
  const WHO = { program: L('محتاجة تعديل في برنامج الرسم نفسه', 'needs a change in the drawing program itself'), engineer: L('ده تعديل في التصميم، المهندس يعمله في تابة التصميم', 'a change of the design: the engineer makes it in the Design tab') };
  function aiBox() {
    const e = $('#sv-ai', box); if (!e || !V.may) return; const wait = unread(), R = wait.filter(n => V.R.has(n.id)), fresh = wait.length - R.length, busy = V.latest && pdOpen(V.latest), stuck = !wait.length && !busy && V.latest?.id === V.shown.id && V.acc && dsWanted(V.notes, V.issued, { no: rev }, V.acc, V.drawn?.set) !== V.drawn?.form;
    if (V.say) { e.innerHTML = `<div class="msg wait" role="status">🤖 ${esc(V.say)}</div>`; return; }
    const typed = new Map($$('[data-sva]', e).map(i => [i.dataset.sva, i.value])), off = new Set($$('[data-svq]', e).filter(c => !c.checked).map(c => c.dataset.svq)), asks = R.filter(n => V.R.get(n.id).some(x => x.ask)), ready = R.length - asks.length, NO = n => V.list.find(s => s.id === n.change.sheet);
    e.innerHTML = (R.length ? `<div class="panel wide" id="sv-under"><h4>🤖 ${L('RAFCO AI فهم كده', 'RAFCO AI understood')}</h4>${R.map(n => `<div style="padding:8px 0;border-bottom:1px solid #e6eaf1"><div dir="auto"><b>${L('لوحة', 'Sheet')} ${NO(n).no ?? '—'}</b>: ${esc(n.body)}</div>
        ${V.R.get(n.id).map((x, i) => x.ask ? `<div class="msg err" style="margin-top:6px"><div dir="auto">❓ ${esc(x.ask)}</div><div style="display:flex;gap:6px;margin-top:6px"><input data-sva="${n.id}" maxlength="500" style="flex:1;min-width:0" aria-label="${L('إجابتك', 'Your answer')}"><button class="btn sm" data-svr="${n.id}">${L('جاوب', 'Answer')}</button></div></div>`
          : `<div style="margin-top:4px;padding-inline-start:10px">${x.row ? `<label class="chk"><input type="checkbox" data-svq="${n.id}|${i}" checked> <span dir="auto">${esc(x.say)}</span></label>` : `<div dir="auto">← ${esc(x.say)} <span class="muted">(${WHO[x.hand]})</span></div>`}${x.rule ? `<label class="chk"><input type="checkbox" data-svq="${n.id}|${i}|r" checked> <span dir="auto">📌 ${L('قاعدة لكل المباني الجاية', 'A rule for all later buildings')}: ${esc(x.rule)}</span></label>` : ''}</div>`).join('')}</div>`).join('')}
        ${asks.length ? `<div class="muted" style="margin-top:6px">${L('الملاحظات اللي عليها سؤال هتستنى إجابتك، والباقي يتبعت عادي.', 'Notes with a question wait for your answer; the others can go.')}</div>` : ''}${V.was ? `<div class="msg wait">${L('الرسومات دي معتمدة. المسودة الجديدة هتحتاج اعتماد جديد.', 'These drawings are approved. The new draft needs a new approval.')}</div>` : ''}</div>` : '')
      + `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px">${fresh || pending() ? `<button class="btn ${ready ? 'ghost' : ''}" id="sv-read">🤖 ${L('خلصت، خلّي RAFCO AI يقرا الملاحظات', 'Done: let RAFCO AI read the notes')} (${fresh})</button>` : ''}${ready ? `<button class="btn" id="sv-send" ${busy ? 'disabled' : ''}>▶ ${L('أيوه، ابعت للمحطة تعدّل', 'Yes, send to the station')} (${ready})</button>` : ''}${stuck && !R.length ? `<button class="btn" id="sv-draw">▶ ${L('ارسم المسودة بالطلبات المسجلة', 'Draw the draft with the recorded requests')}</button>` : ''}
        ${busy && ready ? `<span class="muted">${L('استنى المسودة اللي بتترسم تخلص.', 'Wait for the draft that is being drawn.')}</span>` : ''}${fresh ? `<span class="muted">${L('كلامك وصورة اللوحة بيتبعتوا لخدمة Claude.', 'Your words and the picture of the sheet are sent to the Claude service.')}</span>` : ''}</div>`;
    $$('[data-sva]', e).forEach(i => { i.value = typed.get(i.dataset.sva) || ''; }); $$('[data-svq]', e).forEach(c => { if (off.has(c.dataset.svq)) c.checked = false; });
    const b = (q, fn) => { const x = $(q, e); if (x) x.onclick = big(fn); }; b('#sv-read', async () => { if (pending()) await save(); await read(); paint(); }); b('#sv-send', send); b('#sv-draw', async () => { await svOrder(root()); await watch(); });
    $$('[data-svr]', e).forEach(x => x.onclick = big(async () => { const id = Number(x.dataset.svr), t = $(`[data-sva="${id}"]`, e).value.trim(); if (!t) return $(`[data-sva="${id}"]`, e).focus();
      const q = V.R.get(id).filter(r => r.ask).map(r => r.ask).join(' '), { error } = await S.sb.from('design_notes').insert([svRow(model, null, `${L('سؤال', 'Question')}: ${q}\n${L('الإجابة', 'Answer')}: ${t}`.slice(0, 4000), '', id)]); if (error) throw error; await again(); await read(id); paint(); }));
  }
  async function send() {
    const e = $('#sv-ai', box), on2 = k => $(`[data-svq="${k}"]`, e)?.checked, L1 = unread().filter(n => V.R.has(n.id) && !V.R.get(n.id).some(x => x.ask)), rows = [], rules = [], have = new Set(V.rules.filter(r => r.state !== 'off').map(r => stKey([r.sheet_kind, r.change ? svCanon(r.change) : r.body])));
    if (V.was && !await confirmBox(L('الرسومات معتمدة. المسودة الجديدة محتاجة اعتماد جديد، والمعتمدة فاضلة زي ما هي لحد ساعتها. تكمّل؟', 'The drawings are approved. The new draft needs a new approval; the approved set stays until then. Go on?'))) return;
    for (const n of L1) { let any = false; V.R.get(n.id).forEach((x, i) => { const go = x.row ? on2(`${n.id}|${i}`) : true, kind = svKind(n.change.sheet);
        if (x.row && go) rows.push(x.row); else if (x.hand) rows.push(svRow(model, null, `${SV_AI}${x.say} (${WHO[x.hand]})`, '', n.id)); any = any || go;
        if (go && x.rule && kind && on2(`${n.id}|${i}|r`)) { const r = { sheet_kind: kind, body: x.rule, change: x.change || null, note_id: n.id }, k = stKey([kind, r.change ? svCanon(r.change) : r.body]); if (!have.has(k)) { have.add(k); rules.push(r); } } });
      if (!any) rows.push(svRow(model, null, SV_AI + L('الطلب اتشال منك قبل الإرسال', 'You took the request off before sending'), '', n.id)); }
    const told = L1.flatMap(n => V.R.get(n.id).filter(x => x.hand === 'program').map(x => [n, x])); const { error } = await S.sb.from('design_notes').insert(rows); if (error) throw error; L1.forEach(n => V.R.delete(n.id)); await again(); paint();
    if (rules.length) { const { error: e2 } = await S.sb.from('drawing_rules').insert(rules); if (e2) fail(new Error(`${L('القاعدة الثابتة ما اتسجلتش', 'The standing rule was not recorded')}: ${errText(e2)}`)); V.rules = await svRules(); paint(); }
    for (const [n, x] of told) await rptNote(n.id, x.say, x.rule);      // straight to the developer of the drawing program (station_reports.js)
    if (told.length && $('#rpt-box')) rptDraw($('#rpt-box'), job, model).catch(e => console.warn(e));
    if (!rows.some(r => r.change)) return toast(L('اتسجلت. مفيش حاجة تتعدل بالرسم دلوقتي', 'Recorded. Nothing to draw again now'));
    await svOrder(root()); toast(L('اتبعتت للمحطة، والمسودة بتترسم', 'Sent to the station: the draft is being drawn')); await watch();
  }
  /** follows the drawing until it is done, then shows the new sheets on the same sheet */
  async function watch() {
    clearTimeout(V.t); await load(); if (!on()) return; const open = V.latest && pdOpen(V.latest); if (open && V.latest.id !== V.shown?.id) V.nextDrawn = await dsDesign(V.latest.id); if (!on()) return;
    const same = $('#sv-sel', box) && V.shown; if (same) { const now = V.docId; if (now !== V.painted) { V.painted = now; paint(); draw(); } else paint(); } else { V.painted = V.docId; frame(); }
    if (open) V.t = setTimeout(() => watch().catch(e => { console.warn('drawings', e); if (on()) V.t = setTimeout(() => watch().catch(() => {}), 15000); }), 5000);
  }

  // ---------- the rules on the screen ----------
  function rulesBox() {
    const e = $('#sv-rules', box); if (!e || !V.rules.length) return e && (e.innerHTML = ''); const T = { on: L('شغالة', 'On'), wait: L('مستنية المعتمِد', 'Waits for an approver'), off: L('موقوفة', 'Off'), fixed: L('البرنامج اتعلمها', 'The program knows it') }, open = $('details', e)?.open;
    e.innerHTML = `<details class="panel wide" ${open ? 'open' : ''}><summary><b>📌 ${L('قواعد الرسم الثابتة: اللي اتصلح مرة ما يتكررش', 'Standing drawing rules: what was corrected once does not come back')} (${V.rules.filter(r => r.state === 'on').length})</b></summary>
      ${V.rules.map(r => `<div style="padding:8px 0;border-bottom:1px solid #e6eaf1"><span class="pill ${{ on: 'in', wait: 'ret' }[r.state] || 'gray'}">${T[r.state]}</span> <span class="ltr muted">${esc(r.sheet_kind)}</span> <span dir="auto">${esc(r.body)}</span><div class="muted">${r.change ? L('البرنامج بيطلبها لوحده على كل مبنى', 'The ERP asks for it by itself on every building') : r.state === 'fixed' ? esc(r.fixed_in || '') : L('مستنية تعديل في برنامج الرسم، ولحد ساعتها بتظهر تذكير على اللوحة', 'Waits for a change in the drawing program; until then it is a reminder on the sheet')} · ${esc(r.created_by_name || '')}</div>
        ${V.ap.me ? `<div style="display:flex;gap:10px">${r.state === 'on' ? `<a class="link" data-svt="${r.id}|off">${L('وقّفها', 'Turn off')}</a>` : `<a class="link" data-svt="${r.id}|on">${L('شغّلها', 'Turn on')}</a>`}${!r.change && r.state === 'on' ? `<a class="link" data-svt="${r.id}|fixed">${L('البرنامج اتعلمها', 'The program knows it now')}</a>` : ''}</div>` : ''}</div>`).join('')}
      ${V.rules.some(r => !r.change && r.state === 'on') ? `<button class="btn ghost sm" id="sv-exp" style="margin-top:8px">⬇ ${L('ملف الغلطات لمشروع الأوتوكاد', 'File of the mistakes for the AutoCAD project')}</button>` : ''}</details>`;
    $$('[data-svt]', e).forEach(b => b.onclick = act(async () => { const [id, state] = b.dataset.svt.split('|'); const { data, error } = await S.sb.from('drawing_rules').update({ state, fixed_in: state === 'fixed' ? pdText(PD.tool).slice(0, 60) || null : null }).eq('id', Number(id)).select('id'); if (error) throw error; if (!data?.length) throw new Error(L('مالكش صلاحية للخطوة دي.', 'You are not allowed to do this.')); V.rules = await svRules(); rulesBox(); }));
    const x = $('#sv-exp', e); if (x) x.onclick = () => { const out = { form: 'rafco-drawing-lessons/1', made: new Date().toISOString(), tool_version: PD.tool || null, lessons: V.rules.filter(r => !r.change && r.state === 'on').map(r => { const n = V.notes.find(q => q.id === r.note_id); return { id: r.id, sheet_kind: r.sheet_kind, rule: r.body, ...(n ? { note: n.body, project: job.project_no, sheet: n.change?.sheet, mark_mm: n.change?.mark || null } : {}) }; }) };
      const u = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' })), a = document.createElement('a'); a.href = u; a.download = `drawing-lessons-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000); };
  }
  V.key = e => { if (!on() || box.hidden || $('.modal-bg') || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return; const n = document.documentElement.dir === 'ltr' ? 'ArrowRight' : 'ArrowLeft', p = n === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight'; if (e.key === n) $('#sv-next', box)?.click(); else if (e.key === p) $('#sv-prev', box)?.click(); };
  document.addEventListener('keydown', V.key); await watch();
}
