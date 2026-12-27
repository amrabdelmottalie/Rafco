/* RAFCO ERP — RAFCO AI inside the app (order 2): a chat with the Salesman about the open order.
   It reads the order (charter, estimation, quotation) and its files, and its estimate proposal is applied with one button. */
'use strict';

const AI = { msgs: [], files: [], busy: false, step: '', rfqKey: null, filesOff: false, readSig: '', got: null };   // files: attached in this chat
function aiCtx() { return S.curRfq || null; }
// RAFCO AI shows in Estimation and Design (the estimator's and the design engineer's helper) — not in the other modules.
// Both places are for those who may see estimates (can.est); the server keeps its own rules on prices.
const aiAllowed = () => !!S.profile && can.est() && ['estim', 'design_work', 'std_design'].includes(S.page);
// the design job whose STAAD design screen is open: what is written there goes into the design, never into the estimation
const aiDesign = () => S.curRfq?.design || null;
function aiSync() {
  const ok = aiAllowed();
  if (ok && !$('#ai-fab')) aiInit();
  const f = $('#ai-fab'), c = $('#ai-chat'); if (!f) return;
  f.style.display = ok ? '' : 'none';
  if (!ok && c) c.classList.add('hidden');
}
function aiInit() {
  if (!aiAllowed() || $('#ai-fab')) return;
  const fab = document.createElement('button'); fab.id = 'ai-fab'; fab.type = 'button'; fab.title = 'RAFCO AI — Salesman'; fab.textContent = '✨';
  const box = document.createElement('div'); box.id = 'ai-chat'; box.className = 'hidden';
  box.innerHTML = `<div class="ac-h"><b>✨ RAFCO AI — ${L('السيلزمان', 'Salesman')}</b><span id="ac-new" title="${L('محادثة جديدة', 'New chat')}">⟲</span><span id="ac-x">✕</span></div>
    <div class="ac-ctx" id="ac-ctx"></div><div class="ac-body" id="ac-body"></div>
    <div class="ac-f"><div class="ac-quick"><button class="btn ghost sm" type="button" id="ac-att">📎 ${L('أرفق أي ملف', 'Attach any file')}</button><button class="btn ghost sm" type="button" id="ac-req">📋 ${L('متطلبات العميل', 'Client requirements')}</button><button class="btn ghost sm" type="button" id="ac-model">🧊 ${L('ارسم الموديل', 'Draw the model')}</button><input type="file" id="ac-pick" multiple hidden></div><div class="ac-chips" id="ac-chips"></div><textarea id="ac-in" placeholder="${L('اكتب لـ RAFCO AI… مثلاً: ادرس المشروع ده وقولي التفاصيل، أو: سعّر المبنى B01', 'Ask RAFCO AI… e.g. study this order, or: price building B01')}"></textarea>
      <div class="ac-row"><label id="ac-fl"><input type="checkbox" id="ac-files" checked> ${L('يستخدم ملفات الأوردر', 'use the order files')}</label><label title="${L('من غير علامة: البرنامج نفسه بيرد من البيانات المكتوبة، من غير AI ومن غير تكلفة', 'Unticked: the program itself answers from the typed data, no AI and no cost')}"><input type="checkbox" id="ac-useai"> Use AI</label><div class="grow"></div><button class="btn green sm" id="ac-send">${L('إرسال', 'Send')}</button></div></div>`;
  document.body.appendChild(fab); document.body.appendChild(box);
  fab.onclick = () => { box.classList.toggle('hidden'); if (!box.classList.contains('hidden')) { aiDraw(); $('#ac-in').focus(); } };
  $('#ac-x').onclick = () => box.classList.add('hidden');
  $('#ac-new').onclick = () => { if (AI.busy) return; AI.msgs = []; AI.files = []; AI.filesOff = false; AI.readSig = ''; aiDraw(); aiChips(); };
  // ticked by itself in every chat; the user clears it to leave the order files out of this chat
  $('#ac-files').addEventListener('change', e => { AI.filesOff = !e.target.checked; });
  $('#ac-send').onclick = aiSend;
  $('#ac-useai').checked = aiUseAi();
  $('#ac-useai').addEventListener('change', e => { try { localStorage.setItem('rafco_ai_off', e.target.checked ? '' : '1'); } catch (x) { /* */ } });
  $('#ac-att').onclick = () => $('#ac-pick').click();
  $('#ac-pick').onchange = e => { aiAddFiles([...e.target.files]); e.target.value = ''; };
  const quick = t => { if (AI.busy) return; $('#ac-in').value = t; aiSend(); };
  $('#ac-req').onclick = () => quick(L('طلّع متطلبات العميل من الملفات', 'List the client requirements from the files'));
  $('#ac-model').onclick = () => quick(L('ارسم الموديل', 'Draw the model'));
  box.addEventListener('dragover', e => { e.preventDefault(); });
  box.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files?.length) aiAddFiles([...e.dataTransfer.files]); });
  $('#ac-in').addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); aiAddFiles(f); } });
  $('#ac-in').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSend(); } });
}
function aiDraw() {
  const c = aiCtx(), key = c ? c.id : null;
  if (key !== AI.rfqKey) { if (AI.rfqKey != null) AI.files = []; AI.rfqKey = key; AI.msgs = []; AI.filesOff = false; AI.readSig = ''; AI.got = null; aiChips(); }          // a new order starts a new chat (files attached before any order was open stay)
  $('#ac-ctx').innerHTML = c ? `${L('الأوردر المفتوح', 'Open order')}: <b class="ltr">${esc(c.pcode || '')}</b> — ${esc(c.project_name || '')}` : L('مفيش أوردر مفتوح — افتح أوردر عشان RAFCO AI يشتغل عليه', 'No order open — open an order so RAFCO AI works on it');
  $('#ac-fl').style.display = c ? '' : 'none'; $('#ac-files').checked = !AI.filesOff;
  const B = $('#ac-body');
  B.innerHTML = (AI.msgs.length ? '' : `<div class="ac-m a">${L('أهلاً 👋 أنا RAFCO AI (السيلزمان). افتح أي أوردر واسأل، وأنا هرجع لملفاته لوحدي: "ادرس المشروع"، "سعّر المباني"، "إيه الناقص في الـ Charter؟"، أو اسألني أي حاجة عن الشغل.', 'Hi 👋 I am RAFCO AI (Salesman). Open an order and ask, I use its files by myself: "study the project", "price the buildings", "what is missing in the charter?" — or ask anything.')}</div>`) +
    AI.msgs.map((m, i) => `<div class="ac-m ${m.role === 'user' ? 'u' : m.err ? 'e' : 'a'}">${esc(m.content)}${m.proposal ? `<div style="margin-top:8px"><button class="btn green sm" data-ap="${i}">${L('طبّق الاقتراح على الاستيميشن', 'Apply to the estimation')}</button> <span class="muted">${(m.proposal.buildings || []).length} ${L('مبنى', 'buildings')}</span></div>` : ''}${m.model ? `${aiPicsHtml(m.model.model || {}, i)}<div style="margin-top:8px"><button class="btn green sm" data-md="${i}">🧊 ${L('افتح الموديل 3D', 'Open the 3D model')}</button>${c && !m.model.local && rfAiCanAdd(c) ? ` <button class="btn ghost sm" data-mb="${i}">➕ ${c?.design ? L('ضيف المباني في التصميم', 'Add the buildings to the design') : L('ضيف المباني في الاستيميشن', 'Add the buildings to the estimation')}</button>` : ''}</div>` : ''}${aiFilesHtml(m.files)}</div>`).join('') +
    (AI.busy ? `<div class="ac-m a" id="ac-step">… ${esc(AI.step || L('RAFCO AI بيفكر', 'RAFCO AI is thinking'))}</div>` : '');
  if (AI.busy && AI.reading) { const s = $('#ac-step', B); s.textContent = ''; s.appendChild(AI.reading.el); }
  $$('[data-ap]', B).forEach(b => b.onclick = () => {
    const m = AI.msgs[Number(b.dataset.ap)]; if (!c) return;
    if (!can.est()) return toast(L('التطبيق على الاستيميشن للمهندس المسعّر بس', 'Only the estimator can apply it'), true);
    S._chatProposal = { rfq: c.id, P: m.proposal }; openRfq(c.id, 'est');
  });
  $$('[data-pic]', B).forEach(f => f.onclick = () => { const [i, k] = f.dataset.pic.split(':').map(Number), m = AI.msgs[i]; if (!c || AI.busy) return; aiEditPicture(c, m, k); });
  $$('[data-mb]', B).forEach(b => b.onclick = async () => { const m = AI.msgs[Number(b.dataset.mb)]; if (!c) return; const row = await rfAiRow(c.id).catch(() => null) || m.model; if (c.design) return aiDesignApply(c, row, m).catch(fail); $('#ai-chat').classList.add('hidden'); rfAiAddBuildings(c, row); });
  $$('[data-md]', B).forEach(b => b.onclick = async () => { const m = AI.msgs[Number(b.dataset.md)]; if (!c) return; if (c.design) return aiDesign3d(); if (m.model.local) { $('#ai-chat').classList.add('hidden'); return rfAiShow3d(c, m.model.model.tabs[0][0]); } const row = await rfAiRow(c.id).catch(() => null) || m.model; $('#ai-chat').classList.add('hidden'); rfPreviewOpen([{}], [], null, { ai: row }); });
  B.scrollTop = B.scrollHeight;
}
// the client's requirements as one list, always in the same order, each with its source
const AI_REQ = `Read all the files of this request and write the CLIENT REQUIREMENTS in the language of the user, short lines, in this order:
1. The project: client, location, what is asked for (supply, fabrication, erection, design only).
2. Every building: use, width, length, clear or eave height, bays, slope, interior columns, mezzanine, cranes (capacity, count, hook height), canopies, openings.
3. Loads and codes: wind, live, collateral, seismic, exposure.
4. Roof and wall cladding, insulation, colours, block walls.
5. Materials, finishing, fire protection, standards and brands asked for.
6. Quantities given by the client (BOQ), delivery dates and commercial conditions.
7. CONTRADICTIONS between the files (both values and both files).
8. MISSING: what is needed for the design and the price and is in no file, as questions ready to send to the client.
After each value write its source in brackets: file and page, drawing view or cell. Never guess a value: what is in no file goes under MISSING only. Leave out a line of 1 to 6 that has nothing.`;
// "draw the model": asked for in words, in Arabic or English, and not refused in the same sentence
function aiWantsModel(t) {
  const s = String(t || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[\u064b-\u0652\u0640]/g, '');
  const model = '(?:ال)?(?:موديل|مودل|مجسم|نموذج)|3\\s*d|ثري دي|\\bmodel\\b';
  if (new RegExp(`(?:بلاش|من غير|بدون|ما|مت?)\\s*(?:ت|ا)?(?:رسم|عمل|طلع)\\S*ش?|(?:بلاش|من غير|بدون)\\s+(?:${model}|رسم)|(?:do not|don't|dont|without|no)\\s+(?:\\S+\\s+){0,2}(?:draw|model|3d)`).test(s)) return false;
  if (/^\s*(?:ازاي|ليه|كيف|هل|how|why|what)\b|^\s*(?:ازاي|ليه|كيف)\s/.test(s)) return false;
  return new RegExp(`(?:ارسم|رسم|ترسم|ارسمل|اعمل|تعمل|طلع|جهز|هات|ابني|تبني|انشئ|عايز|عاوز|محتاج)\\S*(?:\\s+\\S+){0,3}\\s+(?:${model})`).test(s)
    || /(?:^|\s)(?:و)?(?:ارسم|ترسم|ارسمه|ارسمها|ارسملي)(?:ه|ها|لي|لنا)?\s*(?:(?:لي|ده|دي)\s*)?(?:$|[.!؟?]|(?:ال)?(?:مبني|مباني|هنجر|مستودع|مشروع|منشا|مصنع|ورشه|ورشة))/.test(s)
    || /\b(?:draw|make|build|create|generate|prepare|give me)\b(?:\s+\S+){0,4}\s+(?:model|3d)\b|\bdraw\s+(?:it|this|the (?:building|warehouse|project))\b/.test(s);
}
function aiAddFiles(list) {
  for (const f of list) { if (AI.files.some(x => x.name === f.name && x.blob.size === f.size)) continue; if (f.size > 80 * 1048576) { toast(`${f.name}: ${L('أكبر من 80 ميجا', 'over 80 MB')}`, true); continue; } AI.files.push({ name: f.name, blob: f, sent: false }); }
  aiChips();
}
function aiChips() {
  const h = $('#ac-chips'); if (!h) return;
  h.innerHTML = AI.files.map((f, i) => `<span class="ac-chip">📎 <bdi>${esc(f.name)}</bdi>${f.bad ? ' ⚠' : f.sent ? ' ✓' : ''} <b data-cx="${i}" title="${L('شيله', 'Remove')}">✕</b></span>`).join('');
  $$('[data-cx]', h).forEach(b => b.onclick = () => { if (AI.busy) return; AI.files.splice(Number(b.dataset.cx), 1); aiChips(); });
}
const aiMarkSent = (fs, fl) => fs.forEach(f => { f.sent = true; f.bad = !!fl?.skipped?.some(x => x.name === f.name); });
const aiStep = t => { AI.step = t; const e = $('#ac-step'); if (e) e.textContent = `… ${t}`; };
// a line picture of a building from the model's own numbers: it shows also on a phone or a PC without RAFCO-Frame's engine
function aiModelSvg(b, ops = []) {
  const W = Number(b.span), L0 = Number(b.length), H = Number(b.eave); if (!(W > 0 && L0 > 0 && H > 0)) return '';
  const t = String(b.bays ?? '').trim(), sl = String(b.slope ?? ''), k = /:/.test(sl) ? 1 / Number(sl.split(':')[1]) : Number(sl) || 0;
  let ys = [0]; if (/^\d+$/.test(t)) ys = Array.from({ length: Math.min(60, Number(t)) + 1 }, (_, i) => i * L0 / Math.min(60, Number(t)));
  else for (const p of t.split(/[,+]/)) { const m = p.trim().match(/^(?:(\d+)\s*@\s*)?([\d.]+)$/); if (!m) continue; for (let i = 0; i < Math.min(60, Number(m[1] || 1)); i++) ys.push(ys[ys.length - 1] + Number(m[2])); }
  const single = /single|mono|shed/i.test(String(b.roof_type || b.shape || b.type || '')), top = x => H + k * (single ? x : Math.min(x, W - x));
  const cols = String(b.int_cols || '').split(',').map(Number).filter(x => x > 0 && x < W), P = (x, y, z) => [x * 0.87 + y * 0.8, x * 0.42 - y * 0.34 - z];
  const ln = (a, c, cls = '') => [P(...a), P(...c), cls], ls = [];
  for (const y of ys) { const e = y === ys[0] || y === ys[ys.length - 1] ? 'e' : ''; const r = single ? [0, W] : [0, W / 2, W]; ls.push(ln([0, y, 0], [0, y, H], e), ln([W, y, 0], [W, y, top(W)], e)); for (let i = 1; i < r.length; i++) ls.push(ln([r[i - 1], y, top(r[i - 1])], [r[i], y, top(r[i])], e)); cols.forEach(x => ls.push(ln([x, y, 0], [x, y, top(x)], 'c'))); }
  const Y = ys[ys.length - 1]; for (const [x, z] of [[0, 0], [W, 0], [0, H], [W, top(W)], ...(single ? [] : [[W / 2, top(W / 2)]])]) ls.push(ln([x, 0, z], [x, Y, z], z ? '' : 'g')); ls.push(ln([0, 0, 0], [W, 0, 0], 'g'), ln([0, Y, 0], [W, Y, 0], 'g'));
  for (const o of ops) { const m = String(o.wall || '').match(/([SE])([12])$/); if (!m) continue; const q = (d, z) => m[1] === 'S' ? [m[2] === '1' ? 0 : W, o.u + d, z] : [o.u + d, m[2] === '1' ? 0 : Y, z], z0 = Number(o.sill) || 0, c = [q(0, z0), q(0, z0 + Number(o.h)), q(o.w, z0 + Number(o.h)), q(o.w, z0)]; c.forEach((a, i) => ls.push(ln(a, c[(i + 1) % 4], o.type === 'win' ? 'w' : 'd'))); }
  const pt = ls.flatMap(l => [l[0], l[1]]), x0 = Math.min(...pt.map(p => p[0])), x1 = Math.max(...pt.map(p => p[0])), y0 = Math.min(...pt.map(p => p[1])), y1 = Math.max(...pt.map(p => p[1])), s = Math.min(290 / (x1 - x0), 170 / (y1 - y0)), X = p => (20 + (p[0] - x0) * s).toFixed(1), Q = p => (16 + (p[1] - y0) * s).toFixed(1);
  const C = { '': '#8a99b8', e: '#1f3160', c: '#c8102e', g: '#c9d1df', d: '#e07b00', w: '#0a9bd6' }, tx = (p, v, dx, dy) => `<text x="${(+X(p) + dx).toFixed(1)}" y="${(+Q(p) + dy).toFixed(1)}" font-size="11" fill="#1f3160" text-anchor="middle">${v}</text>`;
  return `<svg class="ac-svg" direction="ltr" viewBox="0 0 ${Math.ceil(40 + (x1 - x0) * s)} ${Math.ceil(40 + (y1 - y0) * s)}">${ls.map(([a, c, cl]) => `<line x1="${X(a)}" y1="${Q(a)}" x2="${X(c)}" y2="${Q(c)}" stroke="${C[cl]}" stroke-width="${cl === 'e' ? 1.8 : 1}"/>`).join('')}${tx(P(W / 2, 0, 0), `${W} m`, -14, 14)}${tx(P(W, Y / 2, 0), `${L0} m`, 12, 16)}${tx(P(0, 0, H / 2), `${H}`, -9, 4)}</svg>`;
}
// "15 rolling doors 4 × 4 m on side wall 1", counted per building, wall, kind and size
function aiOpeningsText(m) {
  const T = { door: L('باب', 'door'), rollup: L('باب رول', 'rolling door'), win: L('شباك', 'window'), open: L('فتحة', 'open bay') }, W = { S1: L('الجانبي A', 'side wall A'), S2: L('الجانبي التاني', 'other side wall'), E1: L('النهائي عند 1', 'end wall at 1'), E2: L('النهائي التاني', 'other end wall') }, by = new Map();
  for (const o of m.openings || []) { const [i, w] = String(o.wall).split(':'), k = `${i}|${w}|${o.type}`; if (!by.has(k)) by.set(k, []); by.get(k).push(o); }
  const range = v => { const a = Math.min(...v), b = Math.max(...v); return a === b ? `${a}` : `${a}-${b}`; };
  return [...by].map(([k, l]) => { const [i, w, t] = k.split('|'); return `• ${m.buildings?.[i]?.building || L('المبنى', 'Building')}, ${W[w]}: ${l.length} ${T[t] || t} ${range(l.map(o => o.w))} × ${range(l.map(o => o.h))} ${L('م', 'm')}`; }).join('\n');
}
// one line per building with what was read, for the answer under "draw the model"
function aiModelText(m) {
  const one = b => [`${b.building || L('المبنى', 'Building')}: ${b.span} × ${b.length} ${L('م', 'm')}`, `${L('ارتفاع', 'eave')} ${b.eave} ${L('م', 'm')}`, `${L('الباكيات', 'bays')} ${b.bays}`, `${L('الميل', 'slope')} ${b.slope}`, b.int_cols ? `${L('أعمدة داخلية عند', 'interior columns at')} ${b.int_cols} ${L('م', 'm')}` : '', Number(b.cr_count) > 0 ? `${L('أوناش', 'cranes')} ${b.cr_count}` : ''].filter(Boolean).join(L('، ', ', '));
  const u = m.uncertain || [], f = m.fields || {}, loads = [['DL', 'DL'], ['COLL', L('إضافي', 'collateral')], ['LR', L('حي', 'live')], ['V', L('رياح م/ث', 'wind m/s')], ['exposure', 'exposure']].filter(([k]) => f[k]).map(([k, t]) => `${t} ${f[k]}`).join(L('، ', ', '));
  const found = rfAiFound(m);
  return `${found ? found + '\n\n' : ''}🧊 ${L('ده اللي فهمته من الملفات:', 'This is what I understood from the files:')}\n${(m.buildings || []).map(b => '• ' + one(b)).join('\n')}${loads ? `\n${L('الأحمال من الملفات:', 'Loads from the files:')} ${loads}` : ''}${(m.openings || []).length ? `\n\n${L('الفتحات:', 'Openings:')}\n${aiOpeningsText(m)}` : `\n${L('مفيش فتحات اتقرت من الملفات.', 'No openings were read from the files.')}`}${u.length ? `\n\n⚠ ${L('راجع القيم دي قبل ما تعتمد عليه:', 'Check these values before you use it:')}\n${u.map(x => '• ' + x).join('\n')}` : ''}${(m.notes || []).length ? `\n\n${m.notes.join('\n')}` : ''}`;
}
async function aiSend() {
  const t = $('#ac-in').value.trim() || (AI.files.some(f => !f.sent) ? L('متطلبات العميل', 'Client requirements') : '') || (aiUseAi() ? '' : L('وريني المباني', 'Show me the buildings')); if (!t || AI.busy) return;
  if (!aiUseAi()) return aiLocalSend(t);
  const c = aiCtx(), M = AI.msgs, req = /متطلبات|requirements/i.test(t), draw = aiWantsModel(t), att = AI.files.slice();
  M.push({ role: 'user', content: t, ask: req ? `${t}\n\n${AI_REQ}` : t }); $('#ac-in').value = ''; AI.busy = true; AI.step = ''; aiDraw();
  // a failed answer keeps the files marked as not sent, so that the next message carries them again
  const say = x => M.push({ role: 'assistant', ...x });
  let chatOk = true;
  if (!draw || req) { try { await aiAnswer(c, t, req, att, M, say); } catch (e) { chatOk = false; say({ err: true, content: aiErrText(e) }); } }
  if (draw && chatOk) { try { await aiMakeModel(c, att, M, say); } catch (e) { say({ err: true, content: aiErrText(e) }); } }
  AI.busy = false; AI.step = ''; aiDraw(); aiChips();
}
function aiShowReading(c) {
  aiHideReading(); const at = $('#ac-step'), box = document.createElement('div'); AI.reading = aiReading(`${L('RAFCO AI بيقرا المشروع', 'RAFCO AI is reading the project')}${c?.pcode ? ' ' + c.pcode : ''}`, box);
  if (at) { at.textContent = ''; at.appendChild(AI.reading.el); at.scrollIntoView({ block: 'end' }); }
  return AI.reading;
}
function aiHideReading() { AI.reading?.done(); AI.reading = null; }
async function aiMakeModel(c, att, M, say) {
  if (!c) return say({ content: L('عشان أرسم الموديل وأحفظه، افتح الطلب الأول وبعدين اكتب "ارسم الموديل". الملفات اللي أرفقتها هتفضل معايا.', 'Open the order first so that the model is saved in it, then write "draw the model". The attached files stay here.') });
  const ask = M.filter(m => m.role === 'user').map(m => m.content).join('\n');
  const rd = aiShowReading(c);
  let x;
  try { x = await rfAiMake(c, { chat: true, manual: true, ask, reading: rd, items: att.map(f => ({ name: f.name, blob: f.blob })), got: AI.filesOff ? { items: [], failed: [] } : await aiOrderItems(await aiOrderList(c), rd.files) }); }
  finally { aiHideReading(); }
  if (!x?.row) return say({ content: `${x?.kept ? '' : '⚠ '}${x?.err || RF_AI_FAIL}`, files: x?.files });
  aiMarkSent(att, x.row.model.files);
  await aiAnswerModel(c, x.row, M);
}
async function aiAnswer(c, t, req, att, M, say) {
  let schema = [];
  if (c && can.est() && !req && /سعر|سعّر|تسعير|price|estimat|شيت|sheet|اقتراح|propos|املا|fill/i.test(t)) { try { await needEstLibs(); schema = estSchema(Est.create({})); } catch (e) { /* chat still works without the sheet */ } }
  // the files of the open order are used without being asked for. They go with the message when its words need them, or when the AI
  // answers that it needs them (AI_NEED); a message that needs no files, or was answered from what is already in the chat, stays cheap
  const o = c && !AI.filesOff ? await aiOrderList(c) : null, unread = !!o?.files.length && AI.readSig !== o.sig;
  const words = /ملف|رسوم|رسمة|درو[ءي]ن|اكسل|إكسل|bo?q|مواصف|spec|file|drawing|excel|sheet|pdf|(ا|إ|أ)?قر[اأىي]|ذاكر|ادرس|راجع|سعر|سعّر|تسعير|price|estimat|study|read|المشروع|المبنى|المباني|العميل|الكلاينت|client|project|building/i;
  const asks = /ملف|رسوم|رسمة|درو[ءي]ن|اكسل|إكسل|bo?q|مواصف|file|drawing|excel|pdf/i;
  const mine = att.filter(f => !f.sent || req || asks.test(t));
  const base = { rfq_id: c ? c.id : null, schema, messages: M.filter(m => !m.err && m.content).map(m => ({ role: m.role, content: m.ask || m.content })) };
  const later = [...new Set([...(o?.files || []).map(f => f.name), ...att.map(f => f.name)])].slice(0, 60);
  let withFiles = req || mine.length > 0 || (unread && words.test(t));
  if (!withFiles) {
    aiStep(L('RAFCO AI بيفكر', 'RAFCO AI is thinking'));
    const d = await aiChatRun({ ...base, read_files: false, ...(later.length ? { files_note: { later } } : {}) });
    if (!later.length || !AI_NEED.test(d.text || '')) return say({ content: (d.text || '').replace(AI_NEED, '').trim() || '—', proposal: d.proposal || null });
    withFiles = true;
  }
  // the files are read on this device first (ai_files.js), so that AutoCAD, Word, Excel … reach the AI as text and pictures
  const send = att, rd = o?.files.length || att.length ? aiShowReading(c) : null;
  let got, pk = null, body = [], fl, data;
  try {
    got = o ? await aiOrderItems(o, rd?.files) : { items: [], failed: [] }; const items = send.map(f => ({ name: f.name, blob: f.blob })).concat(got.items);
    if (items.length) { pk = await aiPack(items, { onProgress: rd?.read }); body = await aiBody(pk); }
    rd?.ai(); if (!rd) aiStep(L('RAFCO AI بيفكر', 'RAFCO AI is thinking'));
    fl = { read: pk?.read || [], skipped: (pk?.skipped || []).concat(got.failed) };
    data = await aiChatRun({ ...base, read_files: !!o?.files.length, ...(fl.read.length || fl.skipped.length ? { files: body, files_note: fl } : {}) });
  } finally { aiHideReading(); }
  const some = fl.read.length || fl.skipped.length;
  if (body.length && data.files_in == null && send.length) throw new Error(L('السيرفر لسه ما اتحدثش عشان يستقبل الملفات المرفقة', 'The server is not updated yet to take attached files'));
  const old = data.files_in == null && ((data.read || []).length || (data.skipped || []).length) ? `\n\n📎 ${L('قريت', 'Read')}: ${(data.read || []).join('، ') || '—'}${(data.skipped || []).length ? ` — ⚠ ${L('ما قدرتش أقرا', 'Could not read')}: ${data.skipped.join('، ')}` : ''}` : '';
  say({ content: ((data.text || '').replace(AI_NEED, '').trim() || '—') + old, proposal: data.proposal || null, files: data.files_in != null && some ? fl : null });
  aiMarkSent(send, fl); if (o && AI.msgs === M) AI.readSig = o.sig;
}
const AI_NEED = /\[\[READ_FILES\]\]/;
// the files of the open order: the list is asked for with every message (a new upload is noticed), the content is downloaded once
async function aiOrderList(c) {
  try { const files = rfAiFiles(await listFiles(c.pcode)); return { files, sig: c.id + '|' + files.map(f => `${f.name}:${f.size || ''}:${f.path}`).join('|') }; }
  catch (e) { console.warn(e); return { files: [], sig: '', bad: true }; }
}
async function aiOrderItems(o, say) {
  if (o.bad) return { items: [], failed: [{ name: L('ملفات الأوردر', 'The order files'), why: L('القائمة ما نزلتش من السيرفر. جرّب تاني', 'The list did not come from the server. Try again') }] };
  if (AI.got?.sig === o.sig) return AI.got;
  const g = await rfAiItems(o.files, say || ((i, n) => aiStep(`${L('بينزل ملفات الأوردر', 'Downloading the order files')} ${i}/${n}`)));
  if (!g.failed.length && g.items.reduce((a, x) => a + x.blob.size, 0) < 150 * 1048576) AI.got = { ...g, sig: o.sig };
  return g;
}
// 2.37.1: the chat runs as a background job on the server (ai_jobs) and the app polls for the answer,
// so a phone that drops a long request (mobile data, screen locked) still gets it
async function aiChatRun(body) {
  const { data, error } = await S.sb.functions.invoke('erp-chat', { body: { ...body, async: true } });
  if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) {} const er = new Error(msg); er.net = /Failed to send|fetch|network|Load failed/i.test(String(error.message)) && !error.context?.status; throw er; }
  if (data?.error) throw new Error(data.error);
  return data?.job_id ? aiJobWait(data.job_id) : data;  // an older server answered directly
}
// waits for a background job of the AI (chat, 3D model) and gives its result
async function aiJobWait(id) {
  const t0 = Date.now();
  while (Date.now() - t0 < 6 * 60 * 1000) {
    await new Promise(r => setTimeout(r, Date.now() - t0 < 20000 ? 2000 : 3500));
    const { data: j, error: e2 } = await S.sb.from('ai_jobs').select('status,result,error').eq('id', id).maybeSingle();
    if (e2) continue;                                  // a short network drop: keep waiting
    if (j?.status === 'done') return j.result || {};
    if (j?.status === 'error') throw new Error(j.error || 'error');
  }
  throw new Error('timeout');
}
function aiErrText(e) {
  const m = String(e?.message || e || '');
  if (e?.net || /Failed to send a request|Failed to fetch|Load failed|NetworkError|network/i.test(m)) return '⚠ ' + L('الاتصال بالسيرفر اتقطع قبل ما الرد يوصل (غالباً النت على الموبايل). ابعت الرسالة تاني — لو اتكررت جرّب واي فاي.', 'The connection dropped before the answer arrived (often mobile data). Send it again — if it repeats, try Wi-Fi.');
  if (/^timeout$/.test(m)) return '⚠ ' + L('RAFCO AI أخد وقت أطول من 6 دقايق ومارجعش رد. جرّب رسالة أقصر أو من غير قراية الملفات.', 'RAFCO AI took more than 6 minutes. Try a shorter message or without reading the files.');
  if (/Claude: .*(overloaded|529)/i.test(m)) return '⚠ ' + L('خدمة الذكاء الاصطناعي مشغولة دلوقتي. جرّب بعد دقيقة.', 'The AI service is busy now. Try again in a minute.');
  if (/Claude: .*(too long|too large|prompt is too long|413)/i.test(m)) return '⚠ ' + L('الرسالة أو الملفات أكبر من اللي RAFCO AI يقدر يقراه مرة واحدة. شيل علامة "يقرأ ملفات الأوردر" أو ابدأ محادثة جديدة.', 'The message or files are too large to read at once. Clear "read the order files" or start a new chat.');
  if (/WORKER_LIMIT|546|504|502|timed? ?out/i.test(m)) return '⚠ ' + L('السيرفر وقف قبل ما يخلص الرد. ابعت تاني.', 'The server stopped before finishing. Send again.');
  if (/لازم|ليس لديك|مفتاح/.test(m)) return '⚠ ' + m;
  return '⚠ ' + L('RAFCO AI ماقدرش يرد: ', 'RAFCO AI could not answer: ') + m;
}

// ---------- pictures of what RAFCO AI understood: a plan and the four faces, to scale, from the model's own numbers ----------
const aiNums = t => { const out = []; for (const p of String(t ?? '').split(/[,+]/)) { const m = p.trim().match(/^(?:(\d+)\s*@\s*)?([\d.]+)$/); if (m) for (let i = 0; i < Math.min(80, Number(m[1] || 1)); i++) out.push(Number(m[2])); } return out; };
function aiBayLines(b) {
  const L0 = Number(b.length), t = String(b.bays ?? '').trim(); if (/^\d+$/.test(t)) { const n = Math.max(1, Math.min(80, Number(t))); return Array.from({ length: n + 1 }, (_, i) => i * L0 / n); }
  const ys = [0]; for (const d of aiNums(t)) ys.push(ys[ys.length - 1] + d); return ys.length > 1 ? ys : [0, L0];
}
const aiCols = (s, W) => String(s ?? '').split(',').map(Number).filter(x => x > 0 && x < W);
const aiR = v => Math.round(v * 100) / 100;
const AI_OC = { door: '#e07b00', rollup: '#7b2ff7', win: '#0a9bd6', open: '#2e7d4f' };
const aiSvgWrap = (w, h, body, sx) => `<svg xmlns="http://www.w3.org/2000/svg" data-sx="${sx}" class="ac-svg" direction="ltr" viewBox="0 0 ${w} ${h}" font-family="Arial, sans-serif"><rect x="0" y="0" width="${w}" height="${h}" fill="#fff"/>${body}</svg>`;
const aiLn = (x1, y1, x2, y2, c, w = 1, dash = '', more = '') => `<line ${more} x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const aiTx = (x, y, v, size = 11, c = '#1f3160', anchor = 'middle') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" fill="${c}" text-anchor="${anchor}">${esc(v)}</text>`;
function aiPlanSvg(b, ops) {
  const W = Number(b.span), L0 = Number(b.length), ys = aiBayLines(b), Lg = ys[ys.length - 1] || L0, s = Math.min(520 / Lg, 300 / W), X = v => 40 + v * s, Y = v => 30 + v * s;
  let o = '';
  ys.forEach((y, i) => { o += aiLn(X(y), Y(0) - 6, X(y), Y(W) + 4, '#8a99b8'); if (ys.length <= 31 || i % 2 === 0) o += aiTx(X(y), Y(0) - 10, i + 1, 9); });
  ys.slice(1).forEach((y, i) => { if ((y - ys[i]) * s > 22) o += aiTx(X((y + ys[i]) / 2), Y(W) + 14, aiR(y - ys[i]), 9, '#5a6478'); });
  o += aiLn(X(0), Y(0), X(Lg), Y(0), '#1f3160', 2) + aiLn(X(0), Y(W), X(Lg), Y(W), '#1f3160', 2) + aiLn(X(0), Y(0), X(0), Y(W), '#1f3160', 2) + aiLn(X(Lg), Y(0), X(Lg), Y(W), '#1f3160', 2);
  for (const c of aiCols(b.int_cols, W)) { o += aiLn(X(0), Y(c), X(Lg), Y(c), '#c8102e', .8, '4 3') + ys.map(y => `<circle cx="${X(y).toFixed(1)}" cy="${Y(c).toFixed(1)}" r="2.6" fill="#c8102e"/>`).join('') + aiTx(X(Lg) + 4, Y(c) + 3, `${aiR(c)}`, 9, '#c8102e', 'start'); }
  for (const q of ops) { const w = String(q.wall).split(':')[1], col = AI_OC[q.type] || '#e07b00', u = Number(q.u), v = u + Number(q.w);
    const tag = `data-op="${q._i}" data-ax="${w[0] === 'S' ? 'x' : 'y'}"`;
    o += w[0] === 'S' ? aiLn(X(u), Y(w === 'S1' ? 0 : W), X(v), Y(w === 'S1' ? 0 : W), col, 7, '', tag) : aiLn(X(w === 'E1' ? 0 : Lg), Y(u), X(w === 'E1' ? 0 : Lg), Y(v), col, 7, '', tag); }
  const bottom = Y(W) + 34, right = X(Lg) + 40;
  o += aiTx(X(Lg / 2), bottom, `${aiR(Lg)} m`, 12) + aiTx(14, Y(W / 2), `${W} m`, 12) + aiTx(X(0) - 6, Y(0) + 4, 'S1', 9, '#5a6478', 'end') + aiTx(X(0) - 6, Y(W), 'S2', 9, '#5a6478', 'end');
  return aiSvgWrap(Math.ceil(right), Math.ceil(bottom + 8), o, s);
}
function aiElevSvg(b, ops, face) {
  const side = face[0] === 'S', W = Number(b.span), H = Number(b.eave), sl = String(b.slope ?? ''), k = /:/.test(sl) ? 1 / Number(sl.split(':')[1]) : Number(sl) || 0;
  const ys = aiBayLines(b), len = side ? (ys[ys.length - 1] || Number(b.length)) : W, mono = /single|mono|shed/i.test(String(b.roof_type || ''));
  const top = x => H + k * (mono ? x : Math.min(x, W - x)), ridge = mono ? top(W) : top(W / 2), sx = 520 / len, sy = Math.min(Math.max(sx, 90 / ridge), 190 / ridge);
  const X = v => 36 + v * sx, Y = z => 16 + (ridge - z) * sy, roof = side ? (face === 'S2' && mono ? top(W) : H) : null;
  let o = aiLn(X(0), Y(0), X(len), Y(0), '#8a99b8', 1.5);
  if (side) { ys.forEach(y => { o += aiLn(X(y), Y(0), X(y), Y(roof), '#c9d1df'); }); o += aiLn(X(0), Y(roof), X(len), Y(roof), '#1f3160', 2) + aiLn(X(0), Y(0), X(0), Y(roof), '#1f3160', 2) + aiLn(X(len), Y(0), X(len), Y(roof), '#1f3160', 2); }
  else { const pts = mono ? [0, W] : [0, W / 2, W]; o += aiLn(X(0), Y(0), X(0), Y(top(0)), '#1f3160', 2) + aiLn(X(W), Y(0), X(W), Y(top(W)), '#1f3160', 2) + pts.slice(1).map((x, i) => aiLn(X(pts[i]), Y(top(pts[i])), X(x), Y(top(x)), '#1f3160', 2)).join('');
    for (const c of aiCols(b.ewc, W)) o += aiLn(X(c), Y(0), X(c), Y(top(c)), '#c9d1df', 1);
    for (const c of aiCols(b.int_cols, W)) o += aiLn(X(c), Y(0), X(c), Y(top(c)), '#c8102e', 1.2, '4 3'); }
  for (const q of ops.filter(q => String(q.wall).endsWith(face))) { const u = Number(q.u), z = Number(q.sill) || 0, h = Number(q.h);
    o += `<rect data-op="${q._i}" data-ax="x" x="${X(u).toFixed(1)}" y="${Y(z + h).toFixed(1)}" width="${Math.max(1.5, Number(q.w) * sx).toFixed(1)}" height="${(h * sy).toFixed(1)}" fill="${AI_OC[q.type] || '#e07b00'}" fill-opacity=".25" stroke="${AI_OC[q.type] || '#e07b00'}"/>`; }
  o += aiTx(X(len / 2), Y(0) + 15, `${aiR(len)} m`, 12) + aiTx(X(0) - 4, Y((side ? roof : H) / 2), `${aiR(side ? roof : H)}`, 11, '#1f3160', 'end') + (side ? '' : aiTx(X(mono ? len : len / 2), Y(ridge) - 4, `${aiR(ridge)}`, 10));
  return aiSvgWrap(Math.ceil(X(len) + 16), Math.ceil(Y(0) + 24), o, sx);
}
// every picture of a model, one set for each separate building; a tap on one opens the marking
function aiPicList(m) {
  const out = [], g = rfAiGroups(m), T = { S1: L('الواجهة الجانبية S1', 'Side wall S1'), S2: L('الواجهة الجانبية S2', 'Side wall S2'), E1: L('الواجهة النهائية E1', 'End wall E1'), E2: L('الواجهة النهائية E2', 'End wall E2') };
  for (const x of g) x.idx.forEach((i, k) => {
    const b = m.buildings[i]; if (!(Number(b.span) > 0 && Number(b.length) > 0 && Number(b.eave) > 0)) return;
    const ops = (m.openings || []).map((o, n) => ({ ...o, _i: n })).filter(o => parseInt(o.wall, 10) === i), name = `${x.name}${x.idx.length > 1 ? ` (${L('بحر', 'span')} ${k + 1})` : ''}${x.count > 1 ? ` ×${x.count}` : ''}`;
    const at = face => ({ i, face });
    out.push({ ...at('3d'), title: `${name} — ${L('3D', '3D')}`, svg: aiModelSvg(b, ops) }, { ...at('plan'), title: `${name} — ${L('المسقط (من فوق)', 'Plan')}`, svg: aiPlanSvg(b, ops) });
    for (const f of ['S1', 'S2', 'E1', 'E2']) if (f === 'S1' || f === 'E1' || ops.some(o => String(o.wall).endsWith(f))) out.push({ ...at(f), title: `${name} — ${T[f]}`, svg: aiElevSvg(b, ops, f) });
  });
  return out;
}
function aiPicsHtml(m, i) {
  return `<div class="ac-pics">${aiPicList(m).map((p, k) => `<figure data-pic="${i}:${k}" role="button" tabindex="0"><figcaption>${esc(p.title)} <span>✏</span></figcaption>${p.svg}</figure>`).join('')}
    <div class="muted">${L('غلط في حاجة؟ دوس على الصورة وعدّلها بإيدك، من غير AI.', 'Something wrong? Tap the picture and change it by hand, no AI.')}</div></div>`;
}
// the picture large, a red pen and a box to write in. send(note, png) gets the marked picture
async function aiMarkPicture(p, send) {
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(p.svg.replace('<svg ', p.svg.includes('xmlns=') ? '<svg ' : '<svg xmlns="http://www.w3.org/2000/svg" '));
  const vb = p.svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/), vw = Number(vb?.[1] || 600), vh = Number(vb?.[2] || 400), k = Math.min(1400 / vw, 1000 / vh);
  img.width = Math.round(vw * k); img.height = Math.round(vh * k);
  try { await img.decode(); } catch (e) { return fail(e); }
  const md = modal({ wide: true, title: `✏ ${p.title}`, body: `<canvas id="am-c" style="width:100%;border:1px solid #c9d1df;border-radius:8px;touch-action:none;cursor:crosshair;background:#fff"></canvas>
      <div style="display:flex;gap:8px;margin:6px 0"><button class="btn ghost sm" id="am-u">↶ ${L('امسح آخر خط', 'Undo')}</button><span class="muted">${L('ارسم دايرة أو خط على الغلط', 'Draw a circle or a line on what is wrong')}</span></div>
      <textarea id="am-t" rows="3" style="width:100%" placeholder="${L('اكتب التصليح، مثلاً: الباب ده يبقى 5 × 4.5، أو الباكيات 6 مش 8', 'Write the correction, for example: this door is 5 × 4.5')}"></textarea>`,
    foot: `<button class="btn green" id="am-ok">📤 ${L('ابعت التصليح', 'Send the correction')}</button>` });
  const chat = $('#ai-chat'); chat?.classList.add('hidden');   // the chat lies over the boxes: out of the way while marking
  const obs = new MutationObserver(() => { if (!document.body.contains(md.el)) { obs.disconnect(); chat?.classList.remove('hidden'); } }); obs.observe(document.body, { childList: true, subtree: true });
  const c = $('#am-c', md.el), x = c.getContext('2d'), lines = []; c.width = img.width; c.height = img.height;
  const draw = () => { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); x.strokeStyle = '#ff1f1f'; x.lineWidth = 5; x.lineCap = x.lineJoin = 'round'; for (const l of lines) { x.beginPath(); l.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke(); } };
  const at = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  let cur = null; draw();
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); cur = [at(e)]; lines.push(cur); };
  c.onpointermove = e => { if (cur) { cur.push(at(e)); draw(); } };
  c.onpointerup = c.onpointercancel = () => { cur = null; };
  $('#am-u', md.el).onclick = () => { lines.pop(); draw(); };
  $('#am-ok', md.el).onclick = () => {
    const note = $('#am-t', md.el).value.trim(); if (!note && !lines.length) return toast(L('علّم على الصورة أو اكتب التصليح', 'Mark the picture or write the correction'), true);
    c.toBlob(b => { md.close(); send(note || L('صلّح اللي متعلّم بالأحمر', 'Correct what is marked in red'), b); }, 'image/png');
  };
}
// one round of correction: the previous model, the marked picture and the words go back; the client files are not sent again
async function aiCorrect(c, row, title, note, png) {
  if (AI.busy) return toast(L('استنى لما الرد اللي قبله يخلص', 'Wait for the answer before it'), true);
  const M = AI.msgs, say = x => M.push({ role: 'assistant', ...x });
  M.push({ role: 'user', content: `✏ ${L('تصليح على', 'Correction on')} ${title}: ${note}` }); AI.busy = true; AI.step = ''; $('#ai-chat')?.classList.remove('hidden'); aiDraw();
  try {
    const rd = aiShowReading(c); let x;
    try { x = await rfAiMake(c, { chat: true, manual: true, ask: `${title}: ${note}`, prev: row.model, items: [{ name: 'marked_correction.png', blob: png }], got: { items: [], failed: [] }, reading: rd }); }
    finally { aiHideReading(); }
    if (!x?.row) say({ content: `⚠ ${x?.err || RF_AI_FAIL}` }); else await aiAnswerModel(c, x.row, M);
  } catch (e) { say({ err: true, content: aiErrText(e) }); }
  AI.busy = false; AI.step = ''; aiDraw();
}
// the answer with a model: what was understood with its pictures, written into the program, and the 3D preview opened
async function aiAnswerModel(c, row, M) {
  const msg = { role: 'assistant', content: aiModelText(row.model), files: row.model.files, model: row };
  M.push(msg);
  if (c.design) return aiDesignApply(c, row, msg);
  if (!rfAiCanAdd(c)) return;
  aiStep(L('بيكتب المباني ويفتح المعاينة 3D', 'Writing the buildings and opening the 3D preview')); aiDraw();
  const chat = $('#ai-chat'); chat?.classList.add('hidden');   // the preview opens over the order
  const back = () => { chat?.classList.remove('hidden'); aiDraw(); };
  let done;
  try { done = await rfAiAddBuildings(c, row, { auto: true }); } catch (e) { back(); throw e; }
  if (done?.added) msg.content += `\n\n✔ ${L(`كتبت ${done.added} مبنى في الاستيميشن`, `${done.added} buildings written into the estimation`)}${done.extra?.length ? `. ${L('المباني دي موجودة من قبل ومش في القراية دي، راجعها', 'These were there already and are not in this reading, check them')}: ${done.extra.join(', ')}` : ''}`;
  else if (done?.asked) msg.content += `\n\n${L('فيه بيانات مكتوبة أو متعدلة بإيدك، فما غيرتش حاجة. اختار من النافذة اللي اتفتحت.', 'Some data was typed or changed by hand, so nothing was changed. Choose in the window that opened.')}`;
  // the pictures come back when the 3D preview (or the box that asks) is closed
  const open = () => document.querySelector('.rf-pv-modal, #rfadd-ok');
  for (let i = 0; i < 25 && done?.added && !open(); i++) await new Promise(res => setTimeout(res, 200));
  if (!open()) return back();
  const obs = new MutationObserver(() => { if (!open()) { obs.disconnect(); back(); } }); obs.observe(document.body, { childList: true, subtree: true });
}

// ---------- changing a picture by hand: numbers, buttons and dragging. No AI and no cost ----------
const AI_OT = () => ({ door: L('باب', 'Door'), rollup: L('باب رول', 'Rolling door'), win: L('شباك', 'Window'), open: L('فتحة', 'Open bay') });
const AI_NEW = { door: { w: 1, h: 2.1, sill: 0 }, rollup: { w: 4, h: 4, sill: 0 }, win: { w: 1.5, h: 1.2, sill: 1 } };
// what is wrong with a changed model, in words; '' when it can be saved
function aiEditCheck(m) {
  const err = rfAiCheck(m); if (err) return err;
  for (const [i, b] of m.buildings.entries()) {
    const ys = aiBayLines(b), t = String(b.bays).trim();
    if (!/^\d+$/.test(t) && Math.abs(ys[ys.length - 1] - Number(b.length)) > 0.05) return L(`مجموع الباكيات ${aiR(ys[ys.length - 1])} م ومش زي الطول ${b.length} م`, `The bays add up to ${aiR(ys[ys.length - 1])} m, the length is ${b.length} m`);
    for (const o of (m.openings || []).filter(o => parseInt(o.wall, 10) === i)) {
      const w = String(o.wall).split(':')[1], wall = Number(w[0] === 'S' ? b.length : b.span);
      if (!(Number(o.w) > 0 && Number(o.h) > 0 && Number(o.u) >= 0 && Number(o.u) + Number(o.w) <= wall + 0.05)) return L(`في ${AI_OT()[o.type] || o.type} على ${w} بره الحيطة (طولها ${wall} م)`, `An opening on ${w} is outside the wall (${wall} m)`);
    }
  }
  return '';
}
function aiEditPicture(c, msg, k) {
  const row = msg.model, m = JSON.parse(JSON.stringify(row.model)), first = aiPicList(m)[k]; if (!first) return;
  const { i, face } = first, b = m.buildings[i], g = rfAiGroups(m).find(x => x.idx.includes(i)), head = m.buildings[g.idx[0]];
  const faces = ['S1', 'S2', 'E1', 'E2'], onFace = () => (m.openings || []).map((o, n) => ({ o, n })).filter(x => parseInt(x.o.wall, 10) === i && (faces.includes(face) ? String(x.o.wall).endsWith(face) : true));
  const chat = $('#ai-chat'); chat?.classList.add('hidden');
  const num = (key, label, v) => `<label style="display:flex;flex-direction:column;font-size:12px">${label}<input class="ltr" data-f="${key}" value="${esc(v ?? '')}" style="width:100%"></label>`;
  const md = modal({ wide: true, title: `✏ ${first.title}`, body: `
    <div id="ae-pic" style="touch-action:none;border:1px solid #c9d1df;border-radius:8px;background:#fff;padding:4px"></div>
    <div class="muted">${L('اسحب أي باب أو شباك بالماوس أو بصباعك عشان تحركه.', 'Drag a door or a window to move it.')}</div>
    <div id="ae-say" class="neg" role="status"></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:6px;margin:6px 0">
      ${num('span', L('العرض م', 'Width m'), b.span)}${num('length', L('الطول م', 'Length m'), b.length)}${num('eave', L('الارتفاع م', 'Eave m'), b.eave)}${num('bays', L('الباكيات', 'Bays'), b.bays)}${num('slope', L('الميل', 'Slope'), b.slope)}${num('int_cols', L('أعمدة داخلية عند', 'Interior columns at'), b.int_cols)}${row.local ? '' : num('count', L('عدد المباني زي ده', 'Identical buildings'), head.count || 1)}</div>
    <div id="ae-ops"></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${Object.entries({ door: AI_OT().door, rollup: AI_OT().rollup, win: AI_OT().win }).map(([t, n]) => `<button class="btn ghost sm" data-add="${t}">➕ ${n}</button>`).join('')}
      ${faces.includes(face) ? '' : `<select id="ae-face" aria-label="${L('على حيطة', 'On wall')}">${faces.map(f => `<option>${f}</option>`).join('')}</select>`}</div>`,
    foot: `<button class="btn ghost" id="ae-ai" style="margin-inline-end:auto">${L('اكتبه لـ RAFCO AI بدل ما تعدّل', 'Write it to RAFCO AI instead')}</button><button class="btn ghost" id="ae-save">${L('احفظ', 'Save')}</button><button class="btn green" id="ae-3d">${L('احفظ وافتح 3D', 'Save and open 3D')}</button>` });
  const obs = new MutationObserver(() => { if (!document.body.contains(md.el)) { obs.disconnect(); if (!document.querySelector('.modal-bg')) chat?.classList.remove('hidden'); } }); obs.observe(document.body, { childList: true, subtree: true });
  const pic = $('#ae-pic', md.el); $('.modal-f', md.el).style.flexWrap = 'wrap';
  const draw = () => {
    const p = aiPicList(m).find(x => x.i === i && x.face === face) || first; pic.innerHTML = p.svg;
    const s = $('svg', pic); s.style.cssText = 'width:100%;max-width:none;height:auto;max-height:46vh;display:block';
    $$('[data-op]', s).forEach(el => { el.style.cursor = 'move'; el.style.pointerEvents = 'all'; });
    $('#ae-say', md.el).textContent = aiEditCheck(m);
  };
  const list = () => {
    $('#ae-ops', md.el).innerHTML = onFace().length ? `<div class="tbl-wrap"><table class="erows"><thead><tr><th>${L('النوع', 'Type')}</th><th>${L('الحيطة', 'Wall')}</th><th>${L('من الأول م', 'From start m')}</th><th>${L('العرض', 'Width')}</th><th>${L('الارتفاع', 'Height')}</th><th>${L('عن الأرض', 'Sill')}</th><th></th></tr></thead><tbody>${onFace().map(({ o, n }) => `<tr data-row="${n}">
      <td><select data-o="type">${Object.entries(AI_OT()).map(([t, x]) => `<option value="${t}" ${o.type === t ? 'selected' : ''}>${x}</option>`).join('')}</select></td><td class="ltr">${esc(String(o.wall).split(':')[1])}</td>
      ${['u', 'w', 'h', 'sill'].map(key => `<td><input class="num" data-o="${key}" value="${esc(o[key] ?? 0)}" style="width:64px"></td>`).join('')}<td><button class="btn ghost sm" data-del="${n}" title="${L('امسح', 'Delete')}">✕</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="muted">${L('مفيش فتحات هنا', 'No openings here')}</div>`;
    $$('[data-o]', md.el).forEach(el => el.onchange = () => { const o = m.openings[Number(el.closest('[data-row]').dataset.row)], key = el.dataset.o; o[key] = key === 'type' ? el.value : Number(String(el.value).replace(',', '.')); if (key === 'type') o.open = el.value === 'open'; draw(); });
    $$('[data-del]', md.el).forEach(el => el.onclick = () => { m.openings.splice(Number(el.dataset.del), 1); list(); draw(); });
  };
  $$('[data-f]', md.el).forEach(el => el.onchange = () => {
    const key = el.dataset.f, v = el.value.trim();
    if (key === 'count') head.count = Math.min(30, Math.max(1, Math.round(Number(v)) || 1));
    else if (key === 'bays') { b.bays = /^\d+$/.test(v) ? Number(v) : v; const s = aiNums(v).reduce((a, x) => a + x, 0); if (!/^\d+$/.test(v) && s > 0) { b.length = aiR(s); $('[data-f="length"]', md.el).value = b.length; } }
    else b[key] = ['span', 'length', 'eave'].includes(key) ? Number(v.replace(',', '.')) : v;
    draw();
  });
  $$('[data-add]', md.el).forEach(el => el.onclick = () => {
    const w = faces.includes(face) ? face : $('#ae-face', md.el).value, t = el.dataset.add, size = AI_NEW[t], len = Number(w[0] === 'S' ? b.length : b.span);
    (m.openings = m.openings || []).push({ wall: `${i}:${w}`, type: t, u: aiR(Math.max(0, (len - size.w) / 2)), ...size }); list(); draw();
  });
  // dragging: only the movement matters, turned into metres with the picture's own scale
  pic.onpointerdown = e => {
    const el = e.target.closest('[data-op]'); if (!el) return; e.preventDefault();
    const n = Number(el.dataset.op), ax = el.dataset.ax, o = m.openings[n], s = $('svg', pic), sc = s.getScreenCTM().a * Number(s.dataset.sx), x0 = ax === 'x' ? e.clientX : e.clientY, u0 = Number(o.u);
    const wall = Number(String(o.wall).split(':')[1][0] === 'S' ? b.length : b.span);
    const move = ev => { o.u = Math.round(Math.min(Math.max(0, u0 + ((ax === 'x' ? ev.clientX : ev.clientY) - x0) / sc), Math.max(0, wall - Number(o.w))) * 20) / 20; draw(); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); list(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  if (row.local) $('#ae-ai', md.el).remove();
  const save = async show => {
    const bad = aiEditCheck(m); if (bad) return toast(bad, true);
    if (row.local) { try { await aiLocalSave(c, msg, m, g); } catch (e) { return fail(e); } md.close(); aiDraw(); if (show) { chat?.classList.add('hidden'); if (c.design) await aiDesign3d(); else { await rfAiShow3d(c, m.tabs[rfAiGroups(m).findIndex(x => x.idx.includes(i))][0]); aiBackWhenClosed(chat); } } return; }
    const next = { ...row, model: rfAiTidy(m), status: 'edited', revision: (row.revision ?? 0) + 1 };
    next.model.files = row.model.files; next.model.sources = row.model.sources || [];
    const { error } = await S.sb.from('rf_ai_models').upsert({ rfq_id: c.id, job_no: c.pcode, revision: next.revision, model: next.model, status: 'edited', updated_at: new Date().toISOString() }, { onConflict: 'rfq_id' }); if (error) return fail(error);
    msg.model = next; msg.content = aiModelText(next.model); md.close();
    if (c.design) { chat?.classList.remove('hidden'); return aiDesignApply(c, next, msg, { show }).catch(fail); }
    if (!rfAiCanAdd(c)) return aiDraw();
    const done = await rfAiAddBuildings(c, next, { auto: true, show });
    if (done?.added) msg.content += `\n\n✔ ${L(`التعديل اتكتب في ${done.added} مبنى`, `Written into ${done.added} buildings`)}${done.extra?.length ? `. ${L('المباني دي موجودة من قبل ومش في الموديل ده، راجعها', 'These were there already and are not in this model, check them')}: ${done.extra.join(', ')}` : ''}`;
    aiDraw();
    const open = () => document.querySelector('.modal-bg'), back = () => chat?.classList.remove('hidden');
    if (done?.added && show) { chat?.classList.add('hidden'); for (let t = 0; t < 25 && !open(); t++) await new Promise(res => setTimeout(res, 200)); }
    if (!open()) return back();
    chat?.classList.add('hidden'); const o2 = new MutationObserver(() => { if (!open()) { o2.disconnect(); back(); } }); o2.observe(document.body, { childList: true, subtree: true });
  };
  $('#ae-save', md.el).onclick = () => save(false);
  $('#ae-3d', md.el).onclick = () => save(true);
  if (!row.local) $('#ae-ai', md.el).onclick = () => { const p = aiPicList(m).find(x => x.i === i && x.face === face) || first; md.close(); aiMarkPicture(p, (note, png) => aiCorrect(c, msg.model, p.title, note, png)); };
  list(); draw();
}
// the pictures of a saved reading, put into the chat again (after the program was closed, or from the 3D preview)
function aiShowPictures(c, row) {
  if (!$('#ai-chat')) return toast(L('الصور بتفتح من شاشة الاستيميشن', 'The pictures open from the Estimation screen'), true);
  if (AI.rfqKey !== c.id) { AI.rfqKey = c.id; AI.msgs = []; }
  AI.msgs.push({ role: 'assistant', content: aiModelText(row.model), files: row.model.files, model: row });
  $('#ai-chat').classList.remove('hidden'); aiDraw();
}

// ---------- "Use AI" unticked: the program itself answers, from the data typed in the estimation. No AI, no cost ----------
function aiUseAi() { try { return localStorage.getItem('rafco_ai_off') !== '1'; } catch (e) { return true; } }
function aiBackWhenClosed(chat) {
  const open = () => document.querySelector('.modal-bg'), back = () => chat?.classList.remove('hidden');
  if (!open()) return back();
  const o = new MutationObserver(() => { if (!open()) { o.disconnect(); back(); } }); o.observe(document.body, { childList: true, subtree: true });
}
// one estimation building as the pictures need it; null while it has no dimensions
function aiLocalOne(e) {
  const I = e.inputs || {}, R = I._rframe || {}, f = R.fields || {}, cell = a => Number(I['SUMMARY!' + a]) > 0 ? Number(I['SUMMARY!' + a]) : 0;
  const one = (x, main) => {
    const span = (main && cell('B8')) || Number(x.span), length = (main && cell('B9')) || Number(x.length), eave = (main && cell('B10')) || Number(x.eave);
    if (!(span > 0 && length > 0 && eave > 0)) return null;
    let bays = x.bays || (main && cell('B12')) || Math.max(1, Math.round(length / 8));
    if (!/^\d+$/.test(String(bays))) { const s = aiNums(bays).reduce((a, v) => a + v, 0); if (Math.abs(s - length) > 0.05) bays = (main && cell('B12')) || Math.max(1, Math.round(length / 8)); }
    const slope = x.slope || (main && cell('F68') && cell('H68') ? `${cell('F68')}:${cell('H68')}` : '1:10');
    return { span, length, eave, bays, slope, int_cols: x.int_cols || '', roof_type: x.roof_type || '', ewc: x.ewc || '' };
  };
  const main = one(f, true); if (!main) return null;
  const extra = (R.buildings || []).map(x => one({ ...f, ...x }, false)).filter(Boolean);
  return { buildings: [main, ...extra], openings: (R.openings || []).map(o => ({ ...o, wall: /:/.test(o.wall) ? o.wall : `0:${o.wall}` })) };
}
// buildings that are exactly alike are drawn once, and a change goes into all of them
function aiLocalModel(ests) {
  const same = new Map();
  for (const e of ests) { const x = aiLocalOne(e); if (!x) continue; const k = JSON.stringify(x); if (!same.has(k)) same.set(k, { x, tabs: [] }); same.get(k).tabs.push(e.building); }
  const m = { buildings: [], openings: [], fields: {}, uncertain: [], notes: [], sources: [], tabs: [] };
  for (const { x, tabs } of same.values()) {
    const base = m.buildings.length, name = tabs.length > 1 ? `${tabs[0]} … ${tabs[tabs.length - 1]}` : tabs[0];
    x.buildings.forEach((b, k) => m.buildings.push({ ...b, building: name, attached: k > 0, count: tabs.length }));
    m.openings.push(...x.openings.map(o => { const [i, w] = String(o.wall).split(':'); return { ...o, wall: `${base + Number(i)}:${w}` }; }));
    m.tabs.push(tabs);
  }
  return m;
}
const aiLocalEsts = c => c.design ? aiDesignRows(c.design).then(a => stLive(a).map(x => ({ ...x, status: 'design' })))
  : fetchAll(() => S.sb.from('estimations').select('*').eq('rfq_id', c.id).order('building').order('id'));
const aiLocalText = m => `🏗 ${L('ده المكتوب في البرنامج دلوقتي (من غير AI):', 'This is what is written in the program now (no AI):')}\n${m.tabs.map((t, k) => { const b = m.buildings[rfAiGroups(m)[k].idx[0]]; return `• ${t.join('، ')}: ${b.span} × ${b.length} ${L('م', 'm')}، ${L('ارتفاع', 'eave')} ${b.eave}، ${L('الباكيات', 'bays')} ${b.bays}`; }).join('\n')}`;
async function aiLocalSend(t) {
  const c = aiCtx(), M = AI.msgs; M.push({ role: 'user', content: t }); $('#ac-in').value = '';
  const say = content => { M.push({ role: 'assistant', content }); aiDraw(); };
  if (!c) return say(L('افتح الأوردر الأول.', 'Open the order first.'));
  try {
    const m = aiLocalModel(await aiLocalEsts(c));
    if (!m.buildings.length && c.design) return say(L('مفيش مبنى مكتوبة مقاساته في شغلانة التصميم دي. اكتب العرض والطول والارتفاع، أو علّم Use AI عشان يقرا ملفات العميل.', 'No building of this design job has its dimensions typed yet. Type them, or tick Use AI to read the client files.'));
    if (!m.buildings.length) return say(L('مفيش مبنى مكتوبة مقاساته في الاستيميشن. اكتب العرض والطول والارتفاع، أو علّم Use AI عشان يقرا ملفات العميل.', 'No building has its dimensions typed yet. Type them, or tick Use AI to read the client files.'));
    const asked = t !== L('وريني المباني', 'Show me the buildings') && !aiWantsModel(t);
    M.push({ role: 'assistant', content: `${asked ? L('من غير Use AI مش بفهم الكلام الحر ولا بقرا ملفات. عدّل بإيدك من الصور.\n\n', 'Without Use AI I do not understand free writing or read files. Change it by hand on the pictures.\n\n') : ''}${aiLocalText(m)}`, model: { local: true, model: m } });
    aiDraw();
  } catch (e) { say(aiErrText(e)); }
}
// a hand change on a picture of typed data is written into those buildings, as if it was typed
async function aiLocalSave(c, msg, m, g) {
  const k = rfAiGroups(m).findIndex(x => x.idx.includes(g.idx[0])), group = rfAiGroups(m)[k], tabs = m.tabs[k];
  if (!rfAiCanAdd(c)) throw new Error(L('التعديل للمهندس المسعّر بس', 'Only the estimator can change it'));
  if (c.design && !stEditable(c.design)) throw new Error(L('للعرض بس. التعديل للمهندس المستلم الشغلانة.', 'View only. The assigned engineer can change it.'));
  if (!c.design) await needEstLibs();
  const ests = await aiLocalEsts(c), defaults = (await S.sb.from('app_settings').select('value').eq('key', 'est_defaults').maybeSingle()).data?.value || {};
  const mine = ests.filter(e => tabs.includes(e.building)), no = mine.filter(e => e.status === 'approved' || localStorage.getItem('est_draft_' + e.id));
  if (no.length) throw new Error(`${no.map(e => e.building).join('، ')}: ${L('معتمد أو فيه تعديلات مش محفوظة. احفظها أو فك الاعتماد الأول.', 'approved, or has changes not saved. Save them or unlock first.')}`);
  const vals = b => ({ span: String(b.span), length: String(b.length), eave: String(b.eave), bays: String(b.bays), slope: String(b.slope), int_cols: String(b.int_cols || '') });
  for (const e of mine) {
    const R = e.inputs?._rframe || {}, [first, ...rest] = group.idx.map(i => m.buildings[i]), fields = { ...(R.fields || {}), ...vals(first) };
    const openings = (m.openings || []).flatMap(o => { const [i, w] = String(o.wall).split(':'), n = group.idx.indexOf(Number(i)); return n < 0 ? [] : [{ ...o, wall: `${n}:${w}`, open: o.type === 'open' ? true : !!o.open }]; });
    const inputs = { ...(e.inputs || {}), _rframe: { ...R, mode: R.mode || 'frame', fields, buildings: rest.map((b, n) => ({ ...(R.buildings?.[n] || {}), ...vals(b) })), openings } };
    if (c.design) { const { error: e1 } = await S.sb.from('design_models').update({ inputs }).eq('id', e.id); if (e1) throw e1; continue; }
    for (const [cell, v] of rfGeoCells(fields)) inputs['SUMMARY!' + cell] = v;
    const { error } = await S.sb.from('estimations').update({ inputs, results: Est.create({ ...defaults, ...inputs }).results(), updated_at: new Date().toISOString() }).eq('id', e.id); if (error) throw error;
  }
  const next = aiLocalModel(await aiLocalEsts(c));
  msg.model = { local: true, model: next }; msg.content = `${aiLocalText(next)}\n\n✔ ${L('اتحفظ في', 'Saved into')} ${tabs.join('، ')}`;
  toast(L('التعديل اتحفظ', 'The change is saved'));
  if (c.design) { if (aiDesign()?.id === c.design.id) await pageStaadDesign(c.design, mine[0]?.id); }
  else if (S.curRfq?.id === c.id) await openRfq(c.id, 'est');
}

// ---------- RAFCO AI on the STAAD design screen ----------
// called by the screen when it opens: the chat then works on the order of this design job
function aiDesignOpen(job, r) {
  S.curRfq = r?.id ? { id: r.id, pcode: r.pcode, project_name: r.project_name, client_id: r.client_id, client_name: r.client_name, design: job } : null;
  aiSync(); if ($('#ai-chat') && !$('#ai-chat').classList.contains('hidden')) aiDraw();
}
const aiDesignRows = async job => { const { data, error } = await S.sb.from('design_models').select('id,building,inputs').eq('job_id', job.id).order('id'); if (error) throw error; return data || []; };
// still as the chat wrote it? The screen adds its own values beside them, so only what was written is compared
const aiSame = (was, now) => was === null || typeof was !== 'object' ? String(was) === String(now) : !!now && typeof now === 'object' && Object.keys(was).every(k => aiSame(was[k], now[k]));
// what a reading (or a hand change on its pictures) says goes into the design job: one building per separate type.
// A building that has data is changed only when this chat wrote that data and nobody touched it since.
async function aiDesignApply(c, row, msg, o = {}) {
  const job = c.design, say = t => { msg.content += `\n\n${t}`; aiDraw(); };
  if (!stEditable(job)) return say(L('الشغلانة للعرض بس، فما كتبتش حاجة.', 'View only, so nothing was written.'));
  const m = row.model, blds = m.buildings.map((b, i) => rfClean(rfAiStrip(i ? b : { ...(m.fields || {}), ...b })));
  const part = g => ({ mode: 'frame', fields: blds[g.idx[0]], ...(g.count > 1 ? { count: g.count } : {}), ...(g.idx.length > 1 ? { joined: true } : {}), buildings: g.idx.slice(1).map(i => blds[i]), openings: (m.openings || []).flatMap(x => { const [i, w] = String(x.wall).split(':'), k = g.idx.indexOf(Number(i)); return k < 0 ? [] : [{ ...x, wall: `${k}:${w}`, open: x.type === 'open' ? true : !!x.open }]; }) });
  const all = await aiDesignRows(job), have = stLive(all), done = [], kept = []; AI.wrote = AI.wrote || {};
  for (const g of rfAiGroups(m)) {
    const e = have.find(x => x.building === g.name), key = `${job.id}|${g.name}`;
    const free = e && (!e.inputs?._rframe?.job && (!Object.keys(e.inputs?._rframe?.fields || {}).length || (AI.wrote[key] && aiSame(AI.wrote[key], e.inputs._rframe))));
    if ((e && !free) || (!e && stPartOf(g.name, [...have.map(x => x.building), ...rfAiGroups(m).map(x => x.name)]))) { kept.push(g.name); continue; }
    const inputs = e ? { ...e.inputs, _rframe: { ...(e.inputs?._rframe || {}), ...part(g) } } : stInputs(part(g));
    const old = e || all.find(x => x.building === g.name);          // a removed one of this name takes the new values
    const q = old ? S.sb.from('design_models').update({ inputs }).eq('id', old.id) : S.sb.from('design_models').insert({ job_id: job.id, building: g.name, inputs });
    const { data, error } = await q.select('id,inputs').single(); if (error) throw error;
    AI.wrote[key] = part(g); done.push({ id: data.id, name: g.name });
  }
  if (done.length) msg.content += `\n\n✔ ${L('كتبت في التصميم', 'Written into the design')}: ${done.map(x => x.name).join('، ')}`;
  if (kept.length) msg.content += `\n\n⚠ ${L('المباني دي فيها بيانات من قبل فما غيرتهاش', 'These already have data and were not changed')}: ${kept.join('، ')}`;
  if (done.length && aiDesign()?.id === job.id) { await pageStaadDesign(job, done[0].id); if (o.show !== false) await aiDesign3d(); }
  aiDraw();
}
// opens the 3D preview of the building on the screen; the chat steps aside until it is closed
async function aiDesign3d() {
  const until = async (f, ms) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { const x = f(); if (x) return x; await new Promise(res => setTimeout(res, 200)); } return null; };
  const btn = await until(() => $('#rf-3d'), 15000); if (!btn) return;          // without the engine on this PC there is no button
  const chat = $('#ai-chat'), open = () => document.querySelector('.rf-pv-modal'), back = () => { chat?.classList.remove('hidden'); aiDraw(); };
  chat?.classList.add('hidden'); btn.click();
  if (!await until(open, 8000)) return back();
  const obs = new MutationObserver(() => { if (!open()) { obs.disconnect(); back(); } }); obs.observe(document.body, { childList: true, subtree: true });
}
