/* RAFCO ERP — RAFCO AI inside the app (order 2): a chat with the Salesman about the open order.
   It reads the order (charter, estimation, quotation) and its files, and its estimate proposal is applied with one button. */
'use strict';

const AI = { msgs: [], files: [], busy: false, step: '', rfqKey: null, filesOff: false, readSig: '', got: null };   // files: attached in this chat
function aiCtx() { return S.curRfq || null; }
// RAFCO AI shows only in Estimation (the estimator's helper) — not in the other modules
const aiAllowed = () => !!S.profile && can.est() && S.page === 'estim';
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
      <div class="ac-row"><label id="ac-fl"><input type="checkbox" id="ac-files" checked> ${L('يستخدم ملفات الأوردر', 'use the order files')}</label><div class="grow"></div><button class="btn green sm" id="ac-send">${L('إرسال', 'Send')}</button></div></div>`;
  document.body.appendChild(fab); document.body.appendChild(box);
  fab.onclick = () => { box.classList.toggle('hidden'); if (!box.classList.contains('hidden')) { aiDraw(); $('#ac-in').focus(); } };
  $('#ac-x').onclick = () => box.classList.add('hidden');
  $('#ac-new').onclick = () => { if (AI.busy) return; AI.msgs = []; AI.files = []; AI.filesOff = false; AI.readSig = ''; aiDraw(); aiChips(); };
  // ticked by itself in every chat; the user clears it to leave the order files out of this chat
  $('#ac-files').addEventListener('change', e => { AI.filesOff = !e.target.checked; });
  $('#ac-send').onclick = aiSend;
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
    AI.msgs.map((m, i) => `<div class="ac-m ${m.role === 'user' ? 'u' : m.err ? 'e' : 'a'}">${esc(m.content)}${m.proposal ? `<div style="margin-top:8px"><button class="btn green sm" data-ap="${i}">${L('طبّق الاقتراح على الاستيميشن', 'Apply to the estimation')}</button> <span class="muted">${(m.proposal.buildings || []).length} ${L('مبنى', 'buildings')}</span></div>` : ''}${m.model ? `${(m.model.model?.buildings || []).slice(0, 4).map((b, i) => aiModelSvg(b, (m.model.model.openings || []).filter(o => parseInt(o.wall, 10) === i))).join('')}<div style="margin-top:8px"><button class="btn green sm" data-md="${i}">🧊 ${L('افتح الموديل 3D', 'Open the 3D model')}</button></div>` : ''}${aiFilesHtml(m.files)}</div>`).join('') +
    (AI.busy ? `<div class="ac-m a" id="ac-step">… ${esc(AI.step || L('RAFCO AI بيفكر', 'RAFCO AI is thinking'))}</div>` : '');
  $$('[data-ap]', B).forEach(b => b.onclick = () => {
    const m = AI.msgs[Number(b.dataset.ap)]; if (!c) return;
    if (!can.est()) return toast(L('التطبيق على الاستيميشن للمهندس المسعّر بس', 'Only the estimator can apply it'), true);
    S._chatProposal = { rfq: c.id, P: m.proposal }; openRfq(c.id, 'est');
  });
  $$('[data-md]', B).forEach(b => b.onclick = async () => { const m = AI.msgs[Number(b.dataset.md)]; if (!c) return; const row = await rfAiRow(c.id).catch(() => null) || m.model; $('#ai-chat').classList.add('hidden'); rfPreviewOpen([{}], [], null, { ai: row }); });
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
  return `🧊 ${L('الموديل اللي قريته:', 'The model I read:')}\n${(m.buildings || []).map(b => '• ' + one(b)).join('\n')}${loads ? `\n${L('الأحمال من الملفات:', 'Loads from the files:')} ${loads}` : ''}${(m.openings || []).length ? `\n\n${L('الفتحات:', 'Openings:')}\n${aiOpeningsText(m)}` : `\n${L('مفيش فتحات اتقرت من الملفات.', 'No openings were read from the files.')}`}${u.length ? `\n\n⚠ ${L('راجع القيم دي قبل ما تعتمد عليه:', 'Check these values before you use it:')}\n${u.map(x => '• ' + x).join('\n')}` : ''}${(m.notes || []).length ? `\n\n${m.notes.join('\n')}` : ''}`;
}
async function aiSend() {
  const t = $('#ac-in').value.trim() || (AI.files.some(f => !f.sent) ? L('متطلبات العميل', 'Client requirements') : ''); if (!t || AI.busy) return;
  const c = aiCtx(), M = AI.msgs, req = /متطلبات|requirements/i.test(t), draw = aiWantsModel(t), att = AI.files.slice();
  M.push({ role: 'user', content: t, ask: req ? `${t}\n\n${AI_REQ}` : t }); $('#ac-in').value = ''; AI.busy = true; AI.step = ''; aiDraw();
  // a failed answer keeps the files marked as not sent, so that the next message carries them again
  const say = x => M.push({ role: 'assistant', ...x });
  let chatOk = true;
  if (!draw || req) { try { await aiAnswer(c, t, req, att, M, say); } catch (e) { chatOk = false; say({ err: true, content: aiErrText(e) }); } }
  if (draw && chatOk) { try { await aiMakeModel(c, att, M, say); } catch (e) { say({ err: true, content: aiErrText(e) }); } }
  AI.busy = false; AI.step = ''; aiDraw(); aiChips();
}
async function aiMakeModel(c, att, M, say) {
  if (!c) return say({ content: L('عشان أرسم الموديل وأحفظه، افتح الطلب الأول وبعدين اكتب "ارسم الموديل". الملفات اللي أرفقتها هتفضل معايا.', 'Open the order first so that the model is saved in it, then write "draw the model". The attached files stay here.') });
  const ask = M.filter(m => m.role === 'user').map(m => m.content).join('\n');
  aiStep(L('بيقرا الملفات ويرسم الموديل (دقيقة أو اتنين)', 'Reading the files and making the model (a minute or two)'));
  const x = await rfAiMake(c, { chat: true, manual: true, ask, items: att.map(f => ({ name: f.name, blob: f.blob })), got: AI.filesOff ? { items: [], failed: [] } : await aiOrderItems(await aiOrderList(c)), read: () => aiStep(L('بيقرا الملفات ويرسم الموديل (دقيقة أو اتنين)', 'Reading the files and making the model (a minute or two)')) });
  if (!x?.row) return say({ content: `${x?.kept ? '' : '⚠ '}${x?.err || RF_AI_FAIL}`, files: x?.files });
  aiMarkSent(att, x.row.model.files);
  say({ content: aiModelText(x.row.model), files: x.row.model.files, model: x.row });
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
  const send = att, got = o ? await aiOrderItems(o) : { items: [], failed: [] }, items = send.map(f => ({ name: f.name, blob: f.blob })).concat(got.items);
  let pk = null, body = [];
  if (items.length) { pk = await aiPack(items, { onProgress: (i, n, name) => aiStep(`${L('بيقرا', 'Reading')} ${i}/${n}: ${name}`) }); body = await aiBody(pk); }
  aiStep(L('RAFCO AI بيفكر', 'RAFCO AI is thinking'));
  const fl = { read: pk?.read || [], skipped: (pk?.skipped || []).concat(got.failed) }, some = fl.read.length || fl.skipped.length;
  const data = await aiChatRun({ ...base, read_files: !!o?.files.length, ...(some ? { files: body, files_note: fl } : {}) });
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
async function aiOrderItems(o) {
  if (o.bad) return { items: [], failed: [{ name: L('ملفات الأوردر', 'The order files'), why: L('القائمة ما نزلتش من السيرفر. جرّب تاني', 'The list did not come from the server. Try again') }] };
  if (AI.got?.sig === o.sig) return AI.got;
  const g = await rfAiItems(o.files, (i, n) => aiStep(`${L('بينزل ملفات الأوردر', 'Downloading the order files')} ${i}/${n}`));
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
