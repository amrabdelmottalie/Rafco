/* RAFCO ERP — the question window of the Tekla station, the rules that answers become, and notices on the phone. Needs 62_tekla_questions.sql and the server function push-send.
   Every open question that the person may answer, from all jobs, in one window: first the ones that stop the work, then the others together. One press answers.
   A notice on the phone or the inbox opens the same window. Loaded after tekla_station.js and detail_notes.js, before nav.js. */
'use strict';
const TQ = { win: null };
const tqRules = async () => { const { data, error } = await S.sb.from('tk_rules').select('id,rule_key,pcode,question,label,answer_text,by_name,created_at').is('ended_at', null).order('id', { ascending: false }).limit(200); if (error) throw error; return data; };
/** the window. `job`: its questions come first. `after`: the page behind, when an answer was recorded */
async function tqOpen(job, after) {
  TQ.win?.close();
  const m = modal({ wide: true, title: L('أسئلة محطة Tekla', 'Questions of the Tekla station'), body: `<div id="tq-body"><div class="muted">${L('جاري التحميل...', 'Loading...')}</div></div><div id="tq-push"></div><details id="tq-rules"><summary>${L('القواعد المتسجلة', 'Recorded rules')}</summary><div></div></details>`, onClose: () => { if (TQ.win === m) TQ.win = null; } }); TQ.win = m;
  const el = $('#tq-body', m.el), decides = isAdm() || isHead('detailing'); let key = '';
  const draw = async force => {
    const qs = await tkRpc('tk_questions', {}); if (!el.isConnected) return; const k = JSON.stringify(qs); if (!force && (k === key || $$('[data-tkt]', el).some(t => t.value))) return; key = k;
    const first = a => [...a].sort((x, y) => (y.job_id === job) - (x.job_id === job) || x.job_id - y.job_id || x.id - y.id), stop = first(qs.filter(q => q.blocks)), rest = first(qs.filter(q => !q.blocks));
    const list = a => { let last = null; return `<ul class="tq-list">${a.map(q => { const h = q.job_id === last ? '' : `<h4>${esc(q.building || L('مبنى', 'Building'))} <span class="muted">${q.test ? L('تجربة', 'test') : `<span class="ltr">${esc(q.pcode)}</span> ${esc(q.project || '')}`} <span class="ltr">#${q.job_id}</span></span></h4>`; last = q.job_id; return h + tkItem({ ...q, kind: 'question' }, true, q.may_all); }).join('')}</ul>`; };
    const typed = $$('[data-tki]', el).map(w => [w.dataset.tki, $('[data-tkt]', w)?.value]).filter(x => x[1]);      // one answer must not wipe what is being written in another
    el.innerHTML = !qs.length ? `<div class="msg ok" id="tq-none">✔ ${L('مفيش أسئلة مفتوحة.', 'No open questions.')}</div>` : `${stop.length ? `<h3>⛔ ${L('موقفة الشغل', 'The work waits for these')} (${stop.length})</h3>${list(stop)}` : ''}
      ${rest.length ? `<h3>${L('مش موقفة الشغل', 'These do not stop the work')} (${rest.length})</h3><div class="muted">${L('المحطة مكملة بترشيحها. لو اخترت غيره، تقدر تعمل الخطوة تاني بإجابتك.', 'The station goes on with its suggestion. If you choose otherwise, the step can be made again with your answer.')}</div>${rest.length > 1 ? `<p><button class="btn" id="tq-all">✔ ${L('وافق على ترشيح المحطة في الكل', 'Accept every suggestion')} (${rest.length})</button></p>` : ''}${list(rest)}` : ''}`;
    const done = async () => { toast(L('إجابتك اتسجلت ✔', 'Your answer is recorded ✔')); await draw(true); refreshInbox(); if (after) await after(); if ($('#tq-rules', m.el).open) await rules(); };
    tkBind(el, qs, done);
    for (const [id, v] of typed) { const t = $(`[data-tki="${id}"] [data-tkt]`, el); if (t) t.value = v; }
    const all = $('#tq-all', el); if (all) all.onclick = async () => { if (!(await confirmBox(`${L('توافق على ترشيح المحطة في كل الأسئلة اللي مش موقفة الشغل؟ كل إجابة للمشروع بتاعها بس.', 'Accept the suggestion in every question that does not stop the work? Each answer is for its own project only.')} (${rest.length})`))) return;
      all.disabled = true; try { for (const q of rest) await tkRpc('tk_answer', { p_item: q.id, p_option: q.recommended, p_text: null }); await done(); } catch (e) { fail(tkWords(e)); await draw(true); } };
  };
  const rules = async () => { const box = $('#tq-rules > div', m.el), rs = await tqRules(); box.innerHTML = rs.length ? `<table class="tk-tab"><thead><tr><th>${L('السؤال', 'Question')}</th><th>${L('الإجابة', 'Answer')}</th><th>${L('لإيه', 'For')}</th><th>${L('مين', 'By')}</th><th></th></tr></thead><tbody>${rs.map(r => `<tr><td dir="auto">${esc(r.question.length > 160 ? r.question.slice(0, 160) + '…' : r.question)}</td><td dir="auto"><b>${esc([r.label, r.answer_text].filter(Boolean).join(' — '))}</b></td><td>${r.pcode ? `<span class="ltr">${esc(r.pcode)}</span>` : L('كل المشاريع', 'All projects')}</td><td>${esc(r.by_name || '')}<div class="muted ltr">${esc(dtL(r.created_at))}</div></td><td>${decides ? `<button class="btn ghost sm" data-tqx="${r.id}">${L('وقّفها', 'End it')}</button>` : ''}</td></tr>`).join('')}</tbody></table>` : `<div class="muted">${L('لسه مفيش قواعد. بتتسجل من إجاباتك.', 'No rules yet. They come from your answers.')}</div>`;
    $$('[data-tqx]', box).forEach(b => b.onclick = async () => { if (!(await confirmBox(L('توقف القاعدة دي؟ المحطة هترجع تسأل في المرة الجاية.', 'End this rule? The station asks again next time.')))) return; try { await tkRpc('tk_rule_end', { p_rule: Number(b.dataset.tqx) }); await rules(); } catch (e) { fail(tkWords(e)); } }); };
  $('#tq-rules', m.el).ontoggle = e => { if (e.currentTarget.open) rules().catch(fail); };
  pnBox($('#tq-push', m.el)).catch(e => console.warn('push', e));
  try { await draw(true); } catch (e) { el.innerHTML = `<div class="msg err">${esc(tkWords(e).message)}</div>`; }
  const loop = () => setTimeout(async () => { if (!el.isConnected) return; if (!document.hidden) await draw().catch(e => console.warn('questions', e)); loop(); }, 10000); loop();
}
/** what a notice of the station opens: the window while something is asked, else the job */
async function tqFrom(id) {
  const qs = await tkRpc('tk_questions', {}).catch(() => []); if (qs.some(q => q.job_id === id)) return tqOpen(id);
  const { data } = await S.sb.from('tk_jobs').select('id,eng_job,test').eq('id', id).maybeSingle(); if (data) return tkGo({ job: data.eng_job, test: data.test, focus: data.id });
  toast(L('الطلب ده مش موجود أو مش مفتوح ليك', 'This request does not exist or is not open to you'), true);
}
NOTICE_OPEN.tekla = n => tqFrom(Number(n.ref));

// ---------- notices on this phone or browser, while the program is closed (Web Push). They come from the server function push-send
const PN_ME = 'push_user', pnReg = () => navigator.serviceWorker.getRegistration('./').then(r => (r && new URL(r.scope).pathname === new URL('./', location.href).pathname ? r : null));
const pnRaw = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const pnCan = () => !!window.IS_WEB && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function pnSave(sub) { const k = sub.toJSON().keys, { error } = await S.sb.rpc('push_save', { p_endpoint: sub.endpoint, p_p256dh: k.p256dh, p_auth: k.auth, p_device: navigator.userAgent }); if (error) throw error; localStorage.setItem(PN_ME, S.user.id); }
async function pnOn() {
  if (await Notification.requestPermission() !== 'granted') return false;       // first of all: a phone asks only straight after a press
  await navigator.serviceWorker.register('sw.js'); const reg = await navigator.serviceWorker.ready;
  const { data, error } = await S.sb.functions.invoke('push-send', { method: 'GET' }); if (error || !data?.key) throw new Error(L('السيرفر ما ردش بمفتاح الإشعارات. جرّب تاني.', 'The server did not give the key for notices. Try again.'));
  const old = await reg.pushManager.getSubscription(); if (old) await old.unsubscribe();
  await pnSave(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pnRaw(data.key) })); return true;
}
async function pnOff() { localStorage.removeItem(PN_ME); const sub = await (await pnReg())?.pushManager.getSubscription(); if (!sub) return; await S.sb.rpc('push_drop', { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
async function pnBox(el) {
  const say = t => { el.innerHTML = `<div class="muted" style="margin:10px 0">🔔 ${t}</div>`; }, apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (!window.IS_WEB) return say(L('عشان الإشعار يوصل موبايلك: افتح البرنامج من متصفح الموبايل، وفعّله من النافذة دي هناك.', 'For notices on your phone: open the program in the phone browser and turn them on in this window there.'));
  if (apple && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches) return say(L('على الآيفون: من زرار المشاركة اختار "إضافة إلى الشاشة الرئيسية"، وافتح البرنامج من الأيقونة، وفعّل الإشعارات من هنا.', 'On an iPhone: use Share, then "Add to Home Screen", open the program from its icon, and turn the notices on here.'));
  if (!pnCan()) return say(L('المتصفح ده مش بيدعم الإشعارات.', 'This browser does not support notices.'));
  if (Notification.permission === 'denied') return say(L('الإشعارات مقفولة للبرنامج في إعدادات المتصفح. افتحها من هناك الأول.', 'Notices are blocked for the program in the browser settings. Allow them there first.'));
  const on = localStorage.getItem(PN_ME) === S.user.id && Notification.permission === 'granted' && !!(await (await pnReg())?.pushManager.getSubscription());
  el.innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0">🔔 ${on ? L('الإشعارات شغالة على الجهاز ده.', 'Notices are on for this device.') : L('خلي الجهاز ده يرن لما حد يكلمك والبرنامج مقفول، ويوصلك إشعار لما محطة Tekla تسأل أو تخلص خطوة.', 'Let this device ring when someone calls and the program is closed, and get a notice when the Tekla station asks or finishes a step.')} <button class="btn ${on ? 'ghost' : ''} sm" id="pn-b">${on ? L('اقفلها', 'Turn off') : L('فعّل الإشعارات', 'Turn on')}</button></div>`;
  $('#pn-b', el).onclick = async e => { const b = e.currentTarget; b.disabled = true; try { if (on) await pnOff(); else if (await pnOn()) toast(L('الإشعارات اشتغلت ✔', 'Notices are on ✔')); await pnBox(el); } catch (x) { b.disabled = false; fail(x); } };
}
/** ./?tk=<request>: the place that a notice opens */
const pnGo = url => { const id = Number(new URL(url, location.href).searchParams.get('tk')); if (Number.isSafeInteger(id) && id > 0 && S.user) tqFrom(id).catch(fail); };
if (window.IS_WEB && 'serviceWorker' in navigator) navigator.serviceWorker.onmessage = e => { if (e.data?.rafco === 'open') pnGo(e.data.url); };
{ const base = startInbox; startInbox = function () { base(); const u = new URL(location.href);
    if (u.searchParams.has('tk')) { const from = u.href; u.searchParams.delete('tk'); history.replaceState(null, '', u); pnGo(from); }
    if (pnCan() && localStorage.getItem(PN_ME) === S.user.id && Notification.permission === 'granted') pnReg().then(r => r?.pushManager.getSubscription()).then(s => s && pnSave(s)).catch(e => console.warn('push', e)); }; }
// whoever signs out takes the notices along: the next person on this phone does not get them
{ const b = $('#btn-out'), base = b?.onclick; if (base) b.onclick = async e => { if (localStorage.getItem(PN_ME)) await Promise.race([pnOff().catch(x => console.warn('push', x)), new Promise(r => setTimeout(r, 4000))]); return base.call(b, e); }; }
