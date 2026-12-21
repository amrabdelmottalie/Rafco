/* RAFCO ERP — RAFCO AI inside the app (order 2): a chat with the Salesman about the open order.
   It reads the order (charter, estimation, quotation) and its files, and its estimate proposal is applied with one button. */
'use strict';

const AI = { msgs: [], busy: false, rfqKey: null, filesOff: false };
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
    <div class="ac-f"><textarea id="ac-in" placeholder="${L('اكتب لـ RAFCO AI… مثلاً: ادرس المشروع ده وقولي التفاصيل، أو: سعّر المبنى B01', 'Ask RAFCO AI… e.g. study this order, or: price building B01')}"></textarea>
      <div class="ac-row"><label id="ac-fl"><input type="checkbox" id="ac-files"> ${L('يقرأ ملفات الأوردر', 'read the order files')}</label><div class="grow"></div><button class="btn green sm" id="ac-send">${L('إرسال', 'Send')}</button></div></div>`;
  document.body.appendChild(fab); document.body.appendChild(box);
  fab.onclick = () => { box.classList.toggle('hidden'); if (!box.classList.contains('hidden')) { aiDraw(); $('#ac-in').focus(); } };
  $('#ac-x').onclick = () => box.classList.add('hidden');
  $('#ac-new').onclick = () => { AI.msgs = []; AI.filesOff = false; aiDraw(); };
  // 2.37.1: the user cleared the box himself → never tick it again by itself in this chat
  $('#ac-files').addEventListener('change', e => { AI.filesOff = !e.target.checked; });
  $('#ac-send').onclick = aiSend;
  $('#ac-in').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSend(); } });
}
function aiDraw() {
  const c = aiCtx(), key = c ? c.id : null;
  if (key !== AI.rfqKey) { AI.rfqKey = key; AI.msgs = []; AI.filesOff = false; }          // a new order starts a new chat
  $('#ac-ctx').innerHTML = c ? `${L('الأوردر المفتوح', 'Open order')}: <b class="ltr">${esc(c.pcode || '')}</b> — ${esc(c.project_name || '')}` : L('مفيش أوردر مفتوح — افتح أوردر عشان RAFCO AI يشتغل عليه', 'No order open — open an order so RAFCO AI works on it');
  $('#ac-fl').style.display = c ? '' : 'none';
  const B = $('#ac-body');
  B.innerHTML = (AI.msgs.length ? '' : `<div class="ac-m a">${L('أهلاً 👋 أنا RAFCO AI (السيلزمان). افتح أي أوردر وقولي: "ادرس المشروع"، "سعّر المباني"، "إيه الناقص في الـ Charter؟"، أو اسألني أي حاجة عن الشغل.', 'Hi 👋 I am RAFCO AI (Salesman). Open an order and ask: "study the project", "price the buildings", "what is missing in the charter?" — or ask anything.')}</div>`) +
    AI.msgs.map((m, i) => `<div class="ac-m ${m.role === 'user' ? 'u' : m.err ? 'e' : 'a'}">${esc(m.content)}${m.proposal ? `<div style="margin-top:8px"><button class="btn green sm" data-ap="${i}">${L('طبّق الاقتراح على الاستيميشن', 'Apply to the estimation')}</button> <span class="muted">${(m.proposal.buildings || []).length} ${L('مبنى', 'buildings')}</span></div>` : ''}</div>`).join('') +
    (AI.busy ? `<div class="ac-m a">… ${L('RAFCO AI بيفكر', 'RAFCO AI is thinking')}</div>` : '');
  $$('[data-ap]', B).forEach(b => b.onclick = () => {
    const m = AI.msgs[Number(b.dataset.ap)]; if (!c) return;
    if (!can.est()) return toast(L('التطبيق على الاستيميشن للمهندس المسعّر بس', 'Only the estimator can apply it'), true);
    S._chatProposal = { rfq: c.id, P: m.proposal }; openRfq(c.id, 'est');
  });
  B.scrollTop = B.scrollHeight;
}
async function aiSend() {
  const t = $('#ac-in').value.trim(); if (!t || AI.busy) return;
  const c = aiCtx();
  AI.msgs.push({ role: 'user', content: t }); $('#ac-in').value = ''; AI.busy = true; aiDraw();
  try {
    let schema = [];
    if (c && can.est() && /سعر|سعّر|تسعير|price|estimat|شيت|sheet|اقتراح|propos|املا|fill/i.test(t)) { try { await needEstLibs(); schema = estSchema(Est.create({})); } catch (e) { /* chat still works without the sheet */ } }
    // 2.37 (N106): asking it to read / study the files or drawings ticks the box by itself
    if (c && !AI.filesOff && /(ا|إ|أ)?قر[اأىي]|يقر|ذاكر|ادرس|شوف|افتح|ملف|رسوم|رسمة|درو[ءي]ن|اكسل|إكسل|bo?q|spec|مواصف|file|drawing|read|study|excel|sheet|pdf/i.test(t) && /ملف|رسوم|رسمة|درو[ءي]ن|اكسل|إكسل|bo?q|مواصف|file|drawing|excel|pdf|المشروع|الطلب|العميل|الكلاينت|client/i.test(t)) $('#ac-files').checked = true;
    const body = { rfq_id: c ? c.id : null, read_files: !!(c && $('#ac-files').checked), schema, messages: AI.msgs.filter(m => !m.err).map(m => ({ role: m.role, content: m.content })) };
    const data = await aiChatRun(body);
    const fr = (data.read || []).length || (data.skipped || []).length ? `\n\n📎 ${L('قريت', 'Read')}: ${(data.read || []).join('، ') || '—'}${(data.skipped || []).length ? ` — ⚠ ${L('ما قدرتش أقرا', 'Could not read')}: ${data.skipped.join('، ')}` : ''}` : '';
    AI.msgs.push({ role: 'assistant', content: ((data.text || '').trim() || '—') + fr, proposal: data.proposal || null });
    if (data.files_read) $('#ac-files').checked = false;   // the files were read once in this chat
  } catch (e) { AI.msgs.push({ role: 'assistant', err: true, content: aiErrText(e) }); }
  AI.busy = false; aiDraw();
}
// 2.37.1: the chat runs as a background job on the server (ai_jobs) and the app polls for the answer,
// so a phone that drops a long request (mobile data, screen locked) still gets it
async function aiChatRun(body) {
  const { data, error } = await S.sb.functions.invoke('erp-chat', { body: { ...body, async: true } });
  if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) {} const er = new Error(msg); er.net = /Failed to send|fetch|network|Load failed/i.test(String(error.message)) && !error.context?.status; throw er; }
  if (data?.error) throw new Error(data.error);
  if (!data?.job_id) return data;                       // an older server answered directly
  const t0 = Date.now();
  while (Date.now() - t0 < 6 * 60 * 1000) {
    await new Promise(r => setTimeout(r, Date.now() - t0 < 20000 ? 2000 : 3500));
    const { data: j, error: e2 } = await S.sb.from('ai_jobs').select('status,result,error').eq('id', data.job_id).maybeSingle();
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
