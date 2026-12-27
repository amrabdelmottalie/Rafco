/* RAFCO ERP — when a STAAD run stops or fails: why, in plain words, what to do, and that sending the same file again will not help.
   The same facts go to RAFCO AI: a red mark and a card in the chat of the design screen, an answer without AI, and a note with every question
   sent to the AI, read fresh from st_jobs. Information only: approves nothing and blocks nothing. No SQL. Loaded after the other design files and ai.js. */
'use strict';

// Cases with gravity loads only, numbered as RAFCO-Frame writes them: D, C, Lr, 1.4(D+C), 1.2(D+C)+1.6Lr, D+C+Lr
const TR_GRAVITY = [1, 2, 3, 1001, 1002, 2001];
const trCases = r => (Array.isArray(r?.unstable_cases) ? r.unstable_cases : []).map(Number).filter(Number.isFinite);
const trStrip = h => { const d = document.createElement('div'); d.innerHTML = h; $$('details', d).forEach(x => x.remove()); return d.textContent.trim(); };
// null when nothing is wrong. again: may sending the same request again help?
function trWhy(row) {
  const r = row?.result || {}; if (!row) return null;
  if (row.status === 'error') return { title: L('STAAD ما كملش', 'STAAD did not finish'), why: trStrip(stWhy(row.error)), todo: '', again: null };
  if (row.status !== 'done') return null;
  if (r.status && r.status !== 'ok') {
    const c = trCases(r), g = c.length && c.every(x => TR_GRAVITY.includes(x));
    return { title: L('التصميم وقف: التحليل ما استقرش', 'The design stopped: the analysis did not converge'), again: false, cases: c,
      why: g ? L('الحالات اللي ما استقرتش حالات وزن من غير رياح. الغالب إن أسياخ الـ bracing بترتخي تحت الوزن لوحده، فمفيش حاجة ماسكة المبنى بالطول في التحليل. ده معناه إن الموديل محتاج يتظبط، ومش معناه إن القطاعات ضعيفة.', 'The cases that did not converge have gravity only, no wind. Most likely the bracing rods go slack under gravity alone, so nothing holds the building lengthwise in the analysis. The model needs correcting; it does not mean the sections are weak.')
        : L('المبنى ما ثبتش تحت الحالات دي. الغالب إن فيه bracing ناقص أو قاعدة أو نقطة مش مربوطة في الموديل.', 'The building did not stay stable under these cases. Most likely bracing is missing, or a base or joint is not connected in the model.'),
      todo: g ? L('ما تبعتش نفس التصميم تاني، هيدي نفس النتيجة. محتاج موديل بيمثّل الأسياخ مشدودة شد خفيف زي التركيب. بلّغ المسؤول عن محطة STAAD وRAFCO-Frame.', 'Do not send the same design again, the result will be the same. It needs a model with the rods snug tight, as erected. Tell whoever looks after the STAAD station and RAFCO-Frame.')
        : L('راجع أماكن الـ bracing في السقف والحوائط والقواعد، وصمّم تاني قبل ما تبعت.', 'Check the roof and wall bracing and the bases, then design again before sending.') };
  }
  if (stClean(r)) return null;
  const list = stOpen(r).map(c => ST_CODE[c] || String(c));
  return { title: L('المبنى مش ناجح في فحص STAAD', 'The building does not pass the STAAD check'), why: list.join(L('، ', ', ')) || L('السبب في ملاحظات المراجعة', 'The reason is in the review notes'), todo: L('راجع النقط دي في كارت STAAD، وعدّل التصميم قبل ما تبعت تاني.', 'Go through these points on the STAAD card and change the design before sending again.'), again: false };
}
const trNext = () => L('عشان كده مفيش قطاعات نهائية ولا رسومات للمبنى ده. الرسومات بتيجي بعد نجاح STAAD وحساب الوصلات والاعتماد.', 'So this building has no final sections and no drawings yet. Drawings come after STAAD passes, the connections are calculated and the design is approved.');
const trText = (name, t) => `⚠ ${name}: ${t.title}${t.cases?.length ? ` (${L('حالات', 'cases')} ${t.cases.join(', ')})` : ''}\n${t.why}${t.todo ? `\n${t.todo}` : ''}\n${trNext()}`;

// the STAAD card: the reason right under the red line
{ const base = stResultHtml; stResultHtml = function (row, can) {
  const h = base(row, can), r = row?.result || {}; if (!r.status || r.status === 'ok' || r.demo) return h;
  const t = trWhy(row); if (!t) return h;
  return `<div class="msg err" id="st-why"><b>${esc(t.title)}</b>${t.cases.length ? ` <span class="ltr">(${esc(t.cases.join(', '))})</span>` : ''}<br><b>${L('ليه؟', 'Why?')}</b> ${esc(t.why)}<br><b>${L('المطلوب:', 'What to do:')}</b> ${esc(t.todo)}<br>${esc(trNext())}</div>${h}`;
}; }

// ---------- RAFCO AI ----------
const TR = { job: null, at: 0, rows: [] };
// the last STAAD request of every building of the design job. Only the parts that explain it, not the whole result
async function trRead(job) {
  const models = stLive(await aiDesignRows(job)); if (!models.length) return [];
  const { data, error } = await S.sb.from('st_jobs').select('id,model_id,kind,status,error,decision,finished_at,rs:result->status,unstable_cases:result->unstable_cases,failed_by:result->failed_by,blocked_by:result->blocked_by,passed:result->passed,service:result->service,not_checked:result->not_checked,not_modelled:result->not_modelled,summary:result->summary,notes:result->notes,version:result->station_version,demo:result->demo')
    .in('model_id', models.map(m => m.id)).order('id', { ascending: false }).limit(60); if (error) throw error;
  return models.map(m => { const x = (data || []).find(d => d.model_id === m.id); return { name: m.building, row: x ? { ...x, result: { ...x, status: x.rs } } : null }; });
}
async function trLoad(job, max = 15000) {
  if (!job) return []; if (TR.job === job.id && Date.now() - TR.at < max) return TR.rows;
  const rows = await trRead(job); Object.assign(TR, { job: job.id, at: Date.now(), rows }); trMark(); return rows;
}
const trBad = () => aiDesign() && TR.job === aiDesign().id ? TR.rows.map(x => ({ ...x, t: trWhy(x.row) })).filter(x => x.t) : [];
function trMark() {
  const bad = trBad(), f = $('#ai-fab'), B = $('#ac-body');
  if (f) { $('#ai-fab-bad')?.remove(); if (bad.length) { const s = document.createElement('span'); s.id = 'ai-fab-bad'; s.style.cssText = 'position:absolute;top:2px;inset-inline-end:2px;width:14px;height:14px;border-radius:50%;background:#ffb300;border:2px solid #fff'; f.appendChild(s); } f.title = bad.length ? L('RAFCO AI: فيه تصميم واقف', 'RAFCO AI: a design has stopped') : 'RAFCO AI — Salesman'; }
  if (B) { $('#ac-trouble', B)?.remove(); if (bad.length) { const d = document.createElement('div'); d.id = 'ac-trouble'; d.className = 'ac-m e'; d.textContent = bad.map(x => trText(x.name, x.t)).join('\n\n'); B.prepend(d); } }
}
{ const base = aiDraw; aiDraw = function () { base(); trMark(); }; }
{ const base = aiDesignOpen; aiDesignOpen = function (job, r) { base(job, r); TR.at = 0; trMark(); trLoad(aiDesign()).catch(e => console.warn(e)); }; }
{ const base = stPanel; stPanel = async function (...a) { const x = await base(...a); trLoad(aiDesign()).catch(e => console.warn(e)); return x; }; }

const TR_KIND = { design: 'STAAD design', check: 'STAAD check', verify: 'final STAAD check', build: 'new STAAD model' };
function trFacts(rows) {
  const one = ({ name, row }) => {
    if (!row) return `- ${name}: never sent to STAAD.`;
    const t = trWhy(row), r = row.result, notes = (Array.isArray(r.notes) ? r.notes : []).slice(0, 8).map(n => `${n.level === 'must' ? 'MUST: ' : ''}${n.title}. ${n.evidence || ''} ${n.action || ''}`.slice(0, 400));
    return `- ${name}: ${TR_KIND[row.kind] || row.kind}, request ${row.id}, ${row.status}${row.finished_at ? ` at ${row.finished_at}` : ''}, decision ${row.decision || 'none'}${r.summary?.max_ratio != null ? `, highest ratio ${r.summary.max_ratio}` : ''}.${t ? ` PROBLEM: ${t.title}. ${t.cases?.length ? `Cases ${t.cases.join(', ')}. ` : ''}${t.why} ${t.todo}` : row.status === 'done' ? ' No failure in this run.' : ''}${notes.length ? `\n  Station notes: ${notes.join(' | ')}` : ''}`;
  };
  return `DESIGN RUNS (read from the ERP now; the last STAAD request of each building of this design job):\n${rows.map(one).join('\n')}\nUse this when the question is about the design, why it stopped, or missing drawings: say the problem first, then the reason, then what to do. Never say that a stopped or failed design is finished, never give member ratios for it, and never advise sending the same request again when the reason above says it will not help. "Most likely" reasons stay "most likely". Drawings come only after STAAD passes, RAFCO-Frame calculates the connections on the final sections, and the design is approved.`.slice(0, 7000);
}
// every question from the design screen goes with the state of the runs; if it can't be read, the question still goes and the AI is told so
{ const base = aiChatRun; aiChatRun = async function (body) {
  const job = aiDesign(), m = body?.messages; if (!job || !m?.length || m[m.length - 1].role !== 'user') return base(body);
  let note; try { note = trFacts(await trLoad(job, 0)); } catch (e) { console.warn(e); note = 'DESIGN RUNS: could not be read just now. If asked about the design, say so; do not guess.'; }
  return base({ ...body, messages: [...m.slice(0, -1), { ...m[m.length - 1], content: `<app_note>\n${note}\n</app_note>\n\n${m[m.length - 1].content}` }] });
}; }
// without "Use AI": a question about the run is answered from the same facts, at no cost
const TR_ASK = /ليه|وقف|واقف|مشكل|فشل|استقر|ما?خلص|حصل ا?يه|درو+ي?نج|رسومات|why|fail|stop|problem|wrong|unstable|converge|drawings/i;
{ const base = aiLocalSend; aiLocalSend = async function (t) {
  const job = aiDesign(); if (!job || !TR_ASK.test(t) || aiWantsModel(t)) return base(t);
  const M = AI.msgs; M.push({ role: 'user', content: t }); $('#ac-in').value = '';
  try {
    const rows = await trLoad(job, 0), live = x => ['queued', 'running'].includes(x.row?.status);
    M.push({ role: 'assistant', content: rows.map(x => { const w = trWhy(x.row); return w ? trText(x.name, w) : `• ${x.name}: ${!x.row ? L('لسه ما اتبعتش لـ STAAD، فمفيش رسومات تصميم', 'not sent to STAAD yet, so no design drawings') : live(x) ? L('شغال على STAAD دلوقتي أو في الطابور', 'running on STAAD now, or waiting') : x.row.status === 'done' ? L('آخر تشغيل على STAAD خلص من غير فشل. راجع الاعتماد في كارت STAAD', 'the last STAAD run finished without a failure. See the approval on the STAAD card') : L('آخر طلب اتلغى', 'the last request was cancelled')}`; }).join('\n\n') || L('مفيش مباني في الشغلانة دي.', 'This job has no buildings.') });
  } catch (e) { M.push({ role: 'assistant', err: true, content: aiErrText(e) }); }
  aiDraw();
}; }
