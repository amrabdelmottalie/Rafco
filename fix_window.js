/* RAFCO ERP — the solution window (Amro, 29 Dec 2026): a problem is solved by the program itself, and when it can't be, one window asks: what happened, a few ways to go on, what each one does,
   and which one is recommended. One press and the work goes on.
   It is not a second way of solving anything. The cards of the design screen (design_suggest.js, design_fix_loop.js, design_trouble.js, design_one_step.js, the drawings) keep the rules and the buttons;
   FW_RULES reads which card is standing there and offers its buttons in the window. A card that is gone closes its window. "Later" leaves the card as it was and a line that opens the window again.
   By itself, once for the same data and the same versions, and never on an approved building, a design that is more than a day old, or a reader's screen:
   looking for a spacing that keeps the confirmed depth, a design that made no STAAD model or lost its final one, a run that STAAD could not analyse when a program was updated since, a STAAD design that stopped with an error.
   Whole program: a reading that fails because the connection dropped is tried again, and an expired sign-in is renewed and the request goes once more. Saving is never repeated by itself, because it may have arrived.
   No SQL. Loaded last, before boot.js: it wraps createClient. */
'use strict';
const FW = { on: true, win: null, later: new Set(), touched: new Set(), busy: false, n: 0 };
document.head.insertAdjacentHTML('beforeend', `<style>
.fw .modal{max-width:560px}.fw .modal-b:focus{outline:0}.fw-q{font-weight:700;font-size:16px;line-height:1.6}.fw-w{margin-top:6px;line-height:1.7;overflow-wrap:anywhere}
.fw-o{display:flex;gap:12px;align-items:flex-start;width:100%;text-align:start;font:inherit;color:inherit;background:transparent;border:1px solid var(--line,#d7dce6);border-radius:10px;padding:12px 14px;margin-top:10px;cursor:pointer;line-height:1.6}
.fw-o:hover,.fw-o:focus-visible{border-color:#2563eb;background:rgba(37,99,235,.06)}.fw-o.best{border:2px solid #2563eb}.fw-o:disabled{opacity:.55;cursor:default}
.fw-n{flex:none;width:26px;height:26px;border-radius:7px;background:rgba(127,127,127,.16);display:grid;place-items:center;font-weight:700}.fw-o.best .fw-n{background:#2563eb;color:#fff}
.fw-o span{min-width:0;overflow-wrap:anywhere}.fw-t{font-weight:700}.fw-b{display:inline-block;margin-inline-start:8px;padding:0 8px;border-radius:9px;background:#2563eb;color:#fff;font-size:11px;font-weight:700}
</style>`);

/** the window. opts: [{ t: what to choose, d: what happens, run }], best = index of the recommended one. Resolves to the index, or -1 for "later" */
function fwAsk({ q, why = '', opts, best = 0, title, later }) {
  return new Promise(res => {
    let got = false; const end = i => { if (!got) { got = true; res(i); } };
    const m = modal({ title: title || `🧩 ${L('اختار الحل', 'Choose the solution')}`, onClose: () => end(-1),
      body: `<div class="fw-q">${esc(q)}</div>${why ? `<div class="fw-w muted" style="white-space:pre-line">${esc(why)}</div>` : ''}
        ${opts.map((o, i) => `<button type="button" class="fw-o ${i === best ? 'best' : ''}" data-fw="${i}"><span class="fw-n">${i + 1}</span><span><span class="fw-t">${esc(o.t)}</span>${i === best ? `<span class="fw-b">${L('الأنسب', 'Recommended')}</span>` : ''}<br><span class="muted">${esc(o.d || '')}</span></span></button>`).join('')}`,
      foot: later === false ? '' : `<button class="btn ghost" data-fw-later>${L('بعدين', 'Later')}</button>` });
    m.el.classList.add('fw'); const b = $('.modal-b', m.el); b.tabIndex = -1; b.focus();                          // not on a choice: an Enter that was meant for the form must not choose
    m.el.setAttribute('role', 'dialog'); m.el.setAttribute('aria-modal', 'true');
    $$('[data-fw]', m.el).forEach(x => { x.onclick = () => { end(Number(x.dataset.fw)); m.el.remove(); }; }); const l = $('[data-fw-later]', m.el); if (l) l.onclick = m.close;
    if (later !== false) FW.win = { close: m.close, el: m.el };
  });
}

// ---------- the design screen ----------
const fwText = (el, drop = 'button,details,ul,.sg-new') => { if (!el) return ''; const d = el.cloneNode(true); $$(drop, d).forEach(x => x.remove()); $$('bdi[dir="ltr"],.ltr', d).forEach(x => { x.textContent = fxLtr(x.textContent); }); $$('br,div,li', d).forEach(x => x.after(' ')); return d.textContent.replace(/\s+/g, ' ').trim().slice(0, 420); };
const fwOwn = t => `\u2068${t}\u2069`;                                       // a name in another language keeps its own direction
const fwPress = (root, sel) => ({ on: !!$(sel, root) && !$(sel, root).disabled, run: () => $(sel, root)?.click() });
const fwGo = (root, sel, focus) => () => { const el = $(sel, root) || $('#rf-form', root); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (focus) $(sel, root)?.focus({ preventScroll: true }); };
const fwAgain = (root, ctx) => () => soStart(root, ctx);
const FW_EDIT = () => ({ t: L('راجع بيانات المبنى بنفسك', 'Go through the building data yourself'), d: L('الشاشة تروح للبيانات، ومفيش حاجة بتتبعت لحد ما تدوس.', 'The screen goes to the data. Nothing is sent until you press.') });
/** each rule: id, el (the card that stands there, or nothing), ask → { q, why, opts, best }, self → the press that the program may make alone, once. The first that fits is asked */
const FW_RULES = [
  // RAFCO-Frame came out with another purlin or girt depth than the confirmed one
  { id: 'depth', el: r => { const b = $('#sg-box', r); return b && !$('#sg-x', b) && ($('#sg-take', b) && !$('#sg-take', b).disabled) ? b : null; },
    self: r => $('#sg-go', r), say: () => L('المقاس طلع غير اللي اتأكد. البرنامج بيدوّر على مسافة تحافظ عليه.', 'The size came out different. The program is looking for a spacing that keeps it.'),
    ask: (r, c) => { const yes = $('#sg-yes', r), hit = $('#sg-hit', r), go = $('#sg-go', r), rows = $$('#sg-box .sg-r', r).map(x => fwText($('b', x))); return {
      q: L('مقاس المدادات أو الجيرتات طلع غير اللي أكدته. نكمّل إزاي؟', 'The purlins or girts came out with another size than you confirmed. How do we go on?'), why: fwText($('#sg-box > div', r)),
      opts: [yes && { t: L('طبّق المسافة اللي البرنامج لقاها', 'Use the spacing that the program found'), d: `${fwText(hit).replace(/^(الاقتراح|Suggestion): /, '')} ${L('المقاس يفضل زي ما أكدته، ويتبعت لـ STAAD.', 'The size stays as confirmed, and it goes to STAAD.')}`, run: () => yes.click() },
        go && { t: L('دوّر على مسافة تحافظ على المقاس', 'Look for a spacing that keeps the size'), d: L('RAFCO-Frame يجرّب كذا مسافة، وبعدها النافذة ترجع بالنتيجة.', 'RAFCO-Frame tries several spacings, and the window comes back with the result.'), run: () => go.click() },
        { t: rows.at(-2) || L('خد مقاس RAFCO-Frame', 'Take RAFCO-Frame’s size'), d: L('الأبعاد الخارجية ثابتة وخط الحديد يتحرك. بعدها تأكد الجيومتري وتصمّم تاني.', 'The outside dimensions stay and the steel line moves. Then you confirm the geometry and design again.'), run: () => $('#sg-take', r)?.click() },
        { t: L('ابعته لـ STAAD زي ما هو', 'Send it to STAAD as it is'), d: L('الأبعاد الخارجية هتتحرك عن اللي أكدته.', 'The outside dimensions move from what you confirmed.'), run: () => $('#sg-send', r)?.click() }] }; } },
  // a connection or member that does not pass, after the rounds that the loop makes by itself
  { id: 'fix', el: r => { const b = $('#fx-box', r); return b && !$('#fx-auto', b) && ($('#fx-go', b) || $('#fx-send', b)) ? b : null; },
    ask: (r, c, row) => { const b = $('#fx-box', r), go = fwPress(r, '#fx-go'), send = fwPress(r, '#fx-send'), items = (r._fx?.items || []).filter(x => $(`[data-fxi="${x.id}"]`, b)), held = nrApproved(row) ? ` ${L('المبنى معتمد، فهيسألك الأول قبل ما يسحب الاعتماد.', 'The building is approved, so it asks before the approval is withdrawn.')}` : '';
      if (!$('#fx-go', b)) return { q: fwText($('h4', b)).replace(/^🔧\s*/, '') + L('. نكمّل؟', '. Go on?'), why: fwText(b, 'button,h4'), opts: [{ t: fwText($('#fx-send', b), 'i').replace(/^✔\s*/, ''), d: L('STAAD يفحص القطاعات الموجودة دلوقتي.', 'STAAD checks the present sections.') + held, run: send.run }, { ...FW_EDIT(), run: fwGo(r, '#rf-form') }] };
      const open = items.filter(x => x.hold), bare = open.filter(x => x.at < 0), took = items.filter(x => x.on && x.at >= 0), name = x => `${fwOwn(x.title)}${x.ratio != null ? ` ${fxLtr(`(${Number(x.ratio).toFixed(2)})`)}` : ''}`, w = fwText($('#fx-sum', b));
      return { q: open.length > 1 ? L(`فيه ${open.length} حاجات ما نجحتش في التصميم. نعمل إيه؟`, `${open.length} items of the design do not pass. What do we do?`) : L('فيه حاجة ما نجحتش في التصميم. نعمل إيه؟', 'One item of the design does not pass. What do we do?'),
        why: open.slice(0, 5).map(x => `• ${name(x)}`).join('\n') + (bare.length ? `\n${L('مفيش مقترح جاهز لـ', 'No ready proposal for')}: ${bare.slice(0, 3).map(x => fwOwn(x.title)).join(L('، ', ', '))}` : ''),
        opts: [go.on && { t: L('اقبل التعديل المقترح', 'Accept the proposed change'), d: `${took.slice(0, 3).map(x => x.opts[x.at].text).filter(Boolean).map(fwOwn).join(L('، ', ', '))}${w ? `. ${w}` : ''}. ${L('RAFCO-Frame يعيد الحساب وبعدها STAAD يفحص.', 'RAFCO-Frame calculates again and STAAD then checks.')}${held}`, run: go.run },
          { t: L('عدّل القطاع بإيدك', 'Change the section yourself'), d: L('الكارت يفتح على اختيار الجزء والمقاسات.', 'The card opens at the choice of the part and its sizes.'), run: fwGo(r, '#fx-hand', true) },
          send.on && { t: L('ابعته لـ STAAD من غير تعديل', 'Send it to STAAD without a change'), d: L('STAAD بيحكم على الفريمات بس. الوصلة اللي ما نجحتش هتفضل محتاجة حل.', 'STAAD judges the frames only. A connection that fails still needs a solution.') + held, run: send.run },
          !nrApproved(row) && { t: L('صمّم المبنى من الأول', 'Design the building from the start'), d: L('كل القطاعات بتتختار من جديد، والتعديلات اللي اتعملت بتضيع.', 'Every section is chosen again, and the changes made so far are lost.'), run: fwAgain(r, c) }] }; } },
  // STAAD could not analyse the model
  { id: 'unstable', el: r => $('#st-why', r), self: r => $('#st-why .sg-new button', r), say: () => L('التحليل ما استقرش، والبرامج اتحدثت بعدها. البرنامج بيصمّم تاني بالنسخ الحالية.', 'The analysis did not converge, and the programs were updated since. The program designs again on the present versions.'),
    ask: (r, c, row) => { const t = trWhy(row) || {}, n = $('#st-why .sg-new button', r); return { q: L('STAAD ما قدرش يحلل المبنى ده. نعمل إيه؟', 'STAAD could not analyse this building. What do we do?'), why: t.why || fwText($('#st-why', r)),
      opts: [n && { t: L('صمّم تاني بالنسخ الحالية', 'Design again on the present versions'), d: L('البرامج اتحدثت بعد التشغيل ده. موديل جديد، ومش مضمون إنه يحلها.', 'The programs were updated after this run. A new model; it may or may not solve it.'), run: () => n.click() },
        { t: L('راجع الـ bracing والقواعد', 'Go through the bracing and the bases'), d: L('الشاشة تروح لبيانات المبنى. بعد التعديل صمّم تاني.', 'The screen goes to the building data. Design again after the change.'), run: fwGo(r, '#rf-form') },
        $('#ai-fab') && { t: L('اسأل RAFCO AI عن السبب', 'Ask RAFCO AI for the reason'), d: L('الشات يفتح ومعاه نتيجة التشغيل ده.', 'The chat opens with the result of this run.'), run: () => $('#ai-fab')?.click() }] }; } },
  // STAAD stopped with an error of its own
  { id: 'staad', el: (r, c, row) => (row?.status === 'error' && !$('#fx-box', r) && ($('#st-go', r) || row.kind === 'design') ? $('#st-box .panel', r) : null),
    self: (r, c, row) => (row.kind === 'design' && !row.note_round ? { click: fwAgain(r, c) } : null), say: () => L('STAAD وقف بخطأ. البرنامج بيبعت الطلب تاني لوحده مرة واحدة.', 'STAAD stopped with an error. The program sends the request once more by itself.'),
    ask: (r, c, row) => { const t = trWhy(row) || {}; return { q: L('STAAD ما كملش الشغل على المبنى ده. نعمل إيه؟', 'STAAD did not finish this building. What do we do?'), why: t.why || '',
      opts: [{ t: L('ابعته تاني', 'Send it again'), d: L('نفس البيانات. ينفع لو السبب كان في الجهاز أو الرخصة واتحل.', 'The same data. It helps when the reason was the computer or the licence and it was put right.'), run: $('#st-go', r) ? () => $('#st-go', r)?.click() : fwAgain(r, c) }, { ...FW_EDIT(), run: fwGo(r, '#rf-form') }] }; } },
  // a file that did not come
  { id: 'file', el: r => $('#sg-nostd,#sg-nofinal', r), self: r => $('#sg-nostd button,#sg-nofinal button', r), say: () => L('ملف موديل STAAD ما وصلش. البرنامج بيصمّم تاني لوحده عشان يطلع.', 'The STAAD model file did not arrive. The program designs again by itself to get it.'),
    ask: r => ({ q: L('ملف موديل STAAD ناقص، والوصلات والرسومات مستنياه. نعمل إيه؟', 'The STAAD model file is missing, and the connections and drawings wait for it. What do we do?'), why: '',
      opts: [{ t: L('صمّم تاني عشان الملف يطلع', 'Design again to get the file'), d: L('RAFCO-Frame وSTAAD يشتغلوا من الأول على نفس البيانات.', 'RAFCO-Frame and STAAD run from the start on the same data.'), run: () => $('#sg-nostd button,#sg-nofinal button', r)?.click() }, { ...FW_EDIT(), run: fwGo(r, '#rf-form') }] }) },
  // the answers of "Design in STAAD" that asked for a second press
  { id: 'twice', n: true, el: r => $('#fx-twice', r), ask: (r, c) => ({ q: L('المبنى ده عليه تعديلات. تصميم جديد هيضيّعها. نكمّل؟', 'This building has changes. A new design loses them. Go on?'), why: L('التعديلات اتعملت من "تصحيح التصميم" عشان الوصلات والأعضاء تنجح.', 'They were made with "Design correction" so that connections and members pass.'),
    opts: [{ t: L('سيب التعديلات زي ما هي', 'Keep the changes'), d: L('مفيش حاجة بتتبعت.', 'Nothing is sent.'), run: () => {} }, { t: L('صمّم من الأول', 'Design from the start'), d: L('STAAD يختار كل القطاعات من جديد والتعديلات تضيع.', 'STAAD chooses every section again and the changes are lost.'), run: fwAgain(r, c) }] }) },
  { id: 'same', n: true, el: r => $('#so-same', r), ask: (r, c) => ({ q: L('STAAD صمّم المبنى ده بنفس البيانات قبل كده. نعيده؟', 'STAAD has already done this building with the same data. Do it again?'), why: '',
    opts: [{ t: L('شوف النتيجة الموجودة', 'See the present result'), d: L('مفيش تشغيل جديد.', 'No new run.'), run: fwGo(r, '#st-box') }, { t: L('صمّم من الأول', 'Do it again from the start'), d: L('تشغيل كامل جديد على نفس البيانات.', 'A full new run on the same data.'), run: fwAgain(r, c) }] }) },
  { id: 'stop', n: true, el: r => $('#ob-same', r), ask: (r, c) => ({ q: L('ده نفس الموديل اللي STAAD وقف عليه. نعمل إيه؟', 'This is the model that STAAD could not analyse. What do we do?'), why: L('البيانات والبرامج زي ما هم من آخر مرة، فالغالب هيقف تاني.', 'The data and the programs are as they were, so it will most likely stop again.'),
    opts: [{ t: L('غيّر بيانات المبنى الأول', 'Change the building data first'), d: L('الشاشة تروح للبيانات. ابدأ بأماكن الـ bracing.', 'The screen goes to the data. Start with the bracing.'), run: fwGo(r, '#rf-form') }, { t: L('ابعته زي ما هو', 'Send it as it is'), d: L('نفس الموديل يروح لـ STAAD تاني.', 'The same model goes to STAAD again.'), run: fwAgain(r, c) }] }) },
  // it did not go out at all
  { id: 'unsent', n: true, el: r => (($('#so-why', r) || $('#so-say .msg.err', r)) && $('[data-so]', r) && !$('[data-so]', r).disabled ? $('#so-why', r) || $('#so-say .msg.err', r) : null),
    ask: (r, c) => { const why = fwText($('#rf-run .neg, #rf-run .msg.err', r)); return { q: L('المبنى ما اتبعتش لـ STAAD. نعمل إيه؟', 'The building did not go to STAAD. What do we do?'), why: [fwText($('#so-why', r) || $('#so-say .msg.err', r)), why].filter(Boolean).join('\n'),
      opts: [{ t: L('صلّح البيانات', 'Correct the data'), d: L('الشاشة تروح للمكان اللي فيه السبب.', 'The screen goes to where the reason is.'), run: fwGo(r, why ? '#rf-run' : '#rf-form') }, { t: L('جرّب تبعته تاني', 'Try to send it again'), d: L('نفس البيانات زي ما هي.', 'The same data as it is.'), run: fwAgain(r, c) }] }; } },
  // the design drawings are held
  { id: 'draw', el: r => $('#dd-box .sg-dd button', r)?.closest('.sg-dd'), ask: (r, c, row) => { const x = $('#dd-box .sg-dd', r), b = $('.sg-dd button', r), redo = !!$('.sg-new', x), text = fwText(x, 'button').replace(/^(الاقتراح|Suggestion): ?/, ''), held = redo && nrApproved(row);
    return { q: L('رسومات التصميم واقفة. نعمل إيه؟', 'The design drawings are held. What do we do?'), why: fwText($('#dd-box .msg', r)), best: held ? 1 : 0,        // a new design would replace an approved one, and may not solve it
      opts: [{ t: fwText(b, 'i').replace(/^↺\s*/, ''), d: text, run: () => b.click() }, { t: held ? L('سيب التصميم المعتمد زي ما هو', 'Keep the approved design') : L('سيبها وراجعها بنفسك', 'Leave them and look yourself'), d: L('مفيش حاجة بتتغير، والرسومات تفضل واقفة.', 'Nothing changes, and the drawings stay held.'), run: fwGo(r, '#dd-box') }] }; } },
  // the building was left with a change that was never designed: asked only when it is opened, not while somebody works on it
  { id: 'geo', first: true, el: r => $('#sg-geo', r), ask: r => ({ q: L('أبعاد المبنى اتغيرت بعد ما اتأكدت. أنهي أبعاد الصح؟', 'The dimensions changed after they were confirmed. Which ones are right?'), why: fwText($('#sg-geo', r), 'button,a'),
    opts: [{ t: L('رجّع الأبعاد اللي اتأكدت', 'Back to the confirmed dimensions'), d: L('اللي اتغير يرجع زي ما كان.', 'What changed goes back.'), run: () => $('#sg-geo button', r)?.click() }, { t: L('الأبعاد الجديدة هي الصح', 'The new ones are right'), d: L('الشاشة تروح لكارت الجيومتري عشان تأكدها.', 'The screen goes to the geometry card so that you confirm them.'), run: fwGo(r, '#ge-box') }] }) },
  { id: 'values', first: true, el: r => $('#sg-chg', r), ask: (r, c) => ({ q: L('بيانات المبنى اتغيرت عن آخر تصميم. نمشي على أنهي؟', 'The building data changed since the last design. Which do we follow?'), why: fwText($('#sg-chg', r), 'a').replace(/ (الزرار اللي فوق|The button above).*$/, ''),
    opts: [{ t: L('ارجع لبيانات التصميم', 'Back to the values of the design'), d: L('التصميم الموجود يفضل ماشي.', 'The present design stays valid.'), run: () => $('#sg-chg a', r)?.click() }, { t: L('صمّم بالبيانات الجديدة', 'Design with the new data'), d: L('RAFCO-Frame وSTAAD يشتغلوا على الجديد.', 'RAFCO-Frame and STAAD run on the new data.'), run: fwAgain(r, c) }] }) }
];
const fwHash = t => { let h = 5381; for (const c of String(t)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
const fwId = ctx => String(ctx.est().id ?? ctx.est().building ?? '');
/** a run is under way or being sent: nothing is asked */
const fwWorks = (root, ctx, row) => !!(root._soArmed || root._soBusy || root._fxBusy || soWish(ctx) || $('#rf-go', root)?.disabled || ['queued', 'running'].includes(row?.status));
/** the same data on the same versions: tried by itself once. Kept with the building, so closing the screen does not start it again */
const fwOnce = (rule, root, ctx) => { const R = ctx.est().inputs?._rframe || {}; return `${rule.id}|${RF_FV || ''}|${root._so?.st?.version || ''}|${fwHash(stKey(R.job_fields?.fields || R.fields || {}))}`; };
function fwMay(rule, root, ctx, row) { return !!rule.self && ctx.ed && FX_SELF.on && !nrApproved(row) && fxFresh(ctx, null) && !!root._so?.st?.on && !(ctx.est().inputs?._rframe?.fw || []).includes(fwOnce(rule, root, ctx)); }
const fwKeep = (ctx, key) => { const cur = ctx.est(), R = cur.inputs?._rframe || {}; cur.inputs = { ...(cur.inputs || {}), _rframe: { ...R, fw: [...(R.fw || []), key].slice(-20) } }; ctx.markDirty(); };
function fwLine(root, open) { let x = $('#fw-line', root.parentElement || root); if (!open) return x?.remove(); if (!x) { x = document.createElement('div'); x.id = 'fw-line'; x.className = 'msg wait'; root.before(x); x.innerHTML = `🧩 ${L('فيه مشكلة مستنية اختيارك.', 'A problem waits for your choice.')} <button class="btn sm" style="margin-inline-start:8px">${L('افتح الاختيارات', 'Open the choices')}</button>`; } $('button', x).onclick = open; }

async function fwScan() {
  const root = $$('.rf').find(r => r._ctx?.design && r._so && r.isConnected), ctx = root?._ctx;
  if (FW.win && !FW.win.el.isConnected) FW.win = null;
  if (!root || !ctx.ed) { if (FW.win?.key) FW.win.close(); return; }
  const row = root._fwRow; if (row === undefined) return;                                                     // the STAAD card has not been drawn yet
  const works = fwWorks(root, ctx, row), id = fwId(ctx), rule = works ? null : FW_RULES.find(r => !(r.first && FW.touched.has(id)) && r.el(root, ctx, row));
  const key = rule ? [id, rule.id, ctx.est().inputs?._rframe?.job, row?.id, row?.status, rule.n ? root._fwN || 0 : '', rule.id === 'depth' ? !!$('#sg-yes', root) || !!$('#sg-none', root) : ''].join('|') : '';
  if (FW.win?.key && FW.win.key !== key) { FW.win.quiet = true; FW.win.close(); FW.win = null; }                // solved, or it became another problem
  if (!rule) return fwLine(root, null); if (FW.win?.key === key) return;
  const press = fwMay(rule, root, ctx, row) ? rule.self(root, ctx, row) : null;
  if (press) { fwKeep(ctx, fwOnce(rule, root, ctx)); toast(`🔧 ${rule.say()}`); await press.click(); return; }
  if (FW.later.has(key)) return fwLine(root, () => { FW.later.delete(key); fwOpen(rule, key, root, ctx, row); });
  if ($('#modals .modal-bg') || document.hidden || Date.now() - (FW.typed || 0) < 4000) return;                 // not over another window, and not under somebody's typing
  return fwOpen(rule, key, root, ctx, row);
}
function fwOpen(rule, key, root, ctx, row) {
  fwLine(root, null); const a = rule.ask(root, ctx, row), opts = a.opts.filter(Boolean), p = fwAsk({ ...a, opts }), w = FW.win; w.key = key;
  p.then(async i => { if (w.quiet) return; FW.later.add(key); if (FW.win === w) FW.win = null; if (i < 0) return; FW.touched.add(fwId(ctx)); try { await opts[i].run(); } catch (e) { fail(e); } });
}
{ const base = stPanel; stPanel = async function (box, root, ctx, j) { const x = await base(box, root, ctx, j); if (ctx.design && ctx.ed) { try { root._fwRow = (await stLast(ctx)) || null; } catch (e) { /* the next drawing reads it */ } } return x; }; }
{ const base = soStart; soStart = async function (root, ctx) { root._fwN = (root._fwN || 0) + 1; return base(root, ctx); }; }
for (const t of ['input', 'change', 'click']) document.addEventListener(t, e => { const r = e.isTrusted && e.target.closest?.('.rf'); if (r?._ctx?.design) { FW.touched.add(fwId(r._ctx)); if (t !== 'click') FW.typed = Date.now(); } }, true);
const fwTick = async () => { if (!FW.on || FW.busy) return; FW.busy = true; try { await fwScan(); } catch (e) { console.warn('solution window', e); } finally { FW.busy = false; } };
setInterval(fwTick, 1200);

// ---------- the whole program ----------
// two people on the same quotation or estimate
editGuard = async function (table, id, loadedAt) {
  if (!id || !loadedAt) return true;
  try { const { data } = await S.sb.from(table).select('updated_at').eq('id', id).maybeSingle();
    if (data?.updated_at && new Date(data.updated_at) - new Date(loadedAt) > 1500) { const at = new Date(data.updated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      return (await fwAsk({ later: false, q: L(`حد تاني حفظ تعديل على ده الساعة ${at} بعد ما انت فتحته. نعمل إيه؟`, `Someone else saved a change to this at ${at}, after you opened it. What do we do?`),
        opts: [{ t: L('ما تحفظش، وسيب تعديله', 'Do not save, keep their change'), d: L('اللي كتبته يفضل قدامك على الشاشة. اقفل وافتح تاني تشوف تعديله.', 'What you wrote stays on the screen. Close and open again to see their change.') }, { t: L('احفظ تعديلي فوقه', 'Save mine over it'), d: L('تعديله هيضيع.', 'Their change is lost.') }] })) === 1; }
  } catch (e) { /* no check possible: save as before */ }
  return true;
};
let FW_CLIENT = null, FW_SIGN = false;
const FW_OLD = /JWT expired|PGRST30[13]|token (is|has) expired|invalid JWT/i, fwWait = ms => new Promise(r => setTimeout(r, ms));
async function fwFetch(url, init = {}) {
  const u = String(url?.url || url), read = /^(GET|HEAD)$/i.test(init.method || url?.method || 'GET'), auth = u.includes('/auth/v1/');
  let r; for (let i = 0; ; i++) {
    try { r = await fetch(url, init); if (!read || auth || i >= 2 || ![502, 503, 504].includes(r.status)) break; } catch (e) { if (!read || auth || i >= 2 || init.signal?.aborted || navigator.onLine === false) throw e; }
    await fwWait(700 * (i + 1) ** 2); if (init.signal?.aborted) return fetch(url, init); }
  if (r.status !== 401 || auth || !FW_CLIENT || !FW_OLD.test(await r.clone().text().catch(() => ''))) return r;
  // refused at the door, so nothing was done: renew the sign-in and send it once more
  const { data, error } = await FW_CLIENT.auth.refreshSession().catch(error => ({ error })), t = data?.session?.access_token;
  if (!t) { if (error && !/fetch|network|timeout/i.test(error.message || '')) fwSignIn(); return r; }
  const h = new Headers(init.headers || {}); h.set('Authorization', `Bearer ${t}`); return fetch(url, { ...init, headers: h });
}
async function fwSignIn() {
  if (FW_SIGN || !S.user) return; FW_SIGN = true;
  const i = await fwAsk({ later: false, q: L('الدخول بتاعك انتهى، والبرنامج ما قدرش يجدده لوحده. نعمل إيه؟', 'Your sign-in ended, and the program could not renew it by itself. What do we do?'),
    opts: [{ t: L('ادخل تاني دلوقتي', 'Sign in again now'), d: L('البرنامج يفتح من جديد على شاشة الدخول. اللي ما اتحفظش بيضيع.', 'The program opens again at the sign-in page. What is not saved is lost.') }, { t: L('استنى أنسخ اللي كتبته', 'Wait, I will copy what I wrote'), d: L('الشاشة تفضل زي ما هي، بس مفيش حاجة هتتحفظ غير لما تدخل تاني.', 'The screen stays, but nothing is saved until you sign in again.') }] });
  if (i === 0) return location.reload(); setTimeout(() => { FW_SIGN = false; }, 120000);
}
if (window.supabase?.createClient) { const cc = supabase.createClient.bind(supabase); supabase.createClient = (u, k, o = {}) => (FW_CLIENT = cc(u, k, { ...o, global: { ...(o.global || {}), fetch: fwFetch } })); }
