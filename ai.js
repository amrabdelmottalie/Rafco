/* RAFCO ERP — RAFCO AI inside the app (order 2): a chat with the Salesman about the open order.
   It reads the order (charter, estimation, quotation) and its files, and its estimate proposal is applied with one button. */
'use strict';

const AI = { msgs: [], busy: false, rfqKey: null };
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
  $('#ac-new').onclick = () => { AI.msgs = []; aiDraw(); };
  $('#ac-send').onclick = aiSend;
  $('#ac-in').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSend(); } });
}
function aiDraw() {
  const c = aiCtx(), key = c ? c.id : null;
  if (key !== AI.rfqKey) { AI.rfqKey = key; AI.msgs = []; }          // a new order starts a new chat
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
    if (c && /(ا|إ|أ)?قر[اأىي]|يقر|ذاكر|ادرس|شوف|افتح|ملف|رسوم|رسمة|درو[ءي]ن|اكسل|إكسل|bo?q|spec|مواصف|file|drawing|read|study|excel|sheet|pdf/i.test(t) && /ملف|رسوم|رسمة|درو[ءي]ن|اكسل|إكسل|bo?q|مواصف|file|drawing|excel|pdf|المشروع|الطلب|العميل|الكلاينت|client/i.test(t)) $('#ac-files').checked = true;
    const body = { rfq_id: c ? c.id : null, read_files: !!(c && $('#ac-files').checked), schema, messages: AI.msgs.filter(m => !m.err).map(m => ({ role: m.role, content: m.content })) };
    const { data, error } = await S.sb.functions.invoke('erp-chat', { body });
    if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) {} throw new Error(msg); }
    if (data?.error) throw new Error(data.error);
    const fr = (data.read || []).length || (data.skipped || []).length ? `\n\n📎 ${L('قريت', 'Read')}: ${(data.read || []).join('، ') || '—'}${(data.skipped || []).length ? ` — ⚠ ${L('ما قدرتش أقرا', 'Could not read')}: ${data.skipped.join('، ')}` : ''}` : '';
    AI.msgs.push({ role: 'assistant', content: ((data.text || '').trim() || '—') + fr, proposal: data.proposal || null });
    if (data.files_read) $('#ac-files').checked = false;   // the files were read once in this chat
  } catch (e) { AI.msgs.push({ role: 'assistant', err: true, content: String(e.message || e) }); }
  AI.busy = false; aiDraw();
}
