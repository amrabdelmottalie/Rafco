/* RAFCO ERP 2.20 — Communication module: everybody in the company in one place; call anyone at once (internal voice / video
   over the internet, no phone line), chat, phone and WhatsApp buttons next to every number in the program, and a call log
   (notes after each call, follow-ups, and the office switchboard's own log sent by the office computer).
   Built so the same screens run inside the Android / iPhone apps later (only the native ringing is added there). */
'use strict';

MODULES.comm = { ar: 'التواصل', en: 'Communication', ico: '📞', color: '#0369a1',
  roles: ['viewer', 'storekeeper', 'sales', 'procurement', 'engineering', 'pm', 'fabrication', 'installation', 'dept_head', 'engineer', 'hr', 'accountant', 'qa', 'maintenance', 'fleet', 'admin'], soon: [] };
Object.assign(EN, { 'التواصل': 'Communication', 'دليل الشركة': 'Company directory', 'سجل المكالمات': 'Call log' });

// ======================================================================
//  1. phone numbers anywhere in the program get 📞 (call) and WhatsApp buttons
// ======================================================================
const PH_RE = [/^(?:\+?966|00966|0)?5\d{8}$/, /^(?:\+?966|00966|0)1[1-7]\d{7}$/, /^(?:\+|00)[1-9]\d{9,13}$/, /^9200\d{5}$/, /^800\d{7}$/];
const phClean = t => String(t || '').replace(/[\s\-().‎‏]/g, '');
const isPhone = t => { const c = phClean(t); return c.length >= 9 && c.length <= 16 && PH_RE.some(r => r.test(c)); };
const phIntl = t => { let c = phClean(t).replace(/^\+/, '').replace(/^00/, ''); if (/^05\d{8}$/.test(c)) c = '966' + c.slice(1); else if (/^5\d{8}$/.test(c)) c = '966' + c; else if (/^01\d{7,8}$/.test(c)) c = '966' + c.slice(1); return c; };
const isDesktopApp = () => !!window.desktop;
function openUrl(u) { if (isDesktopApp()) return window.open(u); const a = document.createElement('a'); a.href = u; if (/^https?:/.test(u)) a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
const PH_SKIP = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'A', 'BUTTON', 'SCRIPT', 'STYLE', 'LABEL']);
function phDecorate(root) {
  if (!root || root.nodeType !== 1 || root.closest?.('#call-ov,.ph-act,[contenteditable]')) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => { const p = n.parentElement; if (!p || PH_SKIP.has(p.tagName) || p.closest('.ph-act,#call-ov,[contenteditable],.no-ph,.mi,.ml-body')) return NodeFilter.FILTER_REJECT;
    return isPhone(n.nodeValue.trim()) && !(p.nextSibling?.classList?.contains('ph-act')) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP; } });
  const list = []; let n; while ((n = w.nextNode())) list.push(n);
  for (const t of list) { const num = t.nodeValue.trim(), s = document.createElement('span'); s.className = 'ph-act'; s.dataset.num = num;
    s.innerHTML = `<a title="${L('اتصال', 'Call')}" data-ph="tel">📞</a><a title="WhatsApp" data-ph="wa" class="wa">🟢</a>`; t.parentElement.insertBefore(s, t.nextSibling); }
}
document.addEventListener('click', e => { const a = e.target.closest?.('.ph-act a[data-ph]'); if (!a) return; e.preventDefault(); e.stopPropagation();
  const num = a.parentElement.dataset.num, row = a.closest('tr'), first = row?.querySelector('td')?.innerText?.trim();
  const ctx = { number: num, contact_name: first && !isPhone(first) && !first.includes(num) ? first.slice(0, 80) : '', project_no: S.page === 'pmprojects' ? (S._curProj || null) : null };
  if (a.dataset.ph === 'wa') { openUrl('https://wa.me/' + phIntl(num)); callSave({ ...ctx, result: 'whatsapp', note: null }, true); return; }
  openUrl('tel:' + phClean(num)); callNote(ctx); }, true);
{ let tm = null; const mo = new MutationObserver(ms => { clearTimeout(tm); tm = setTimeout(() => { const seen = new Set(); ms.forEach(m => m.addedNodes.forEach(x => { if (x.nodeType === 1 && !seen.has(x)) { seen.add(x); phDecorate(x); } else if (x.nodeType === 3 && x.parentElement) phDecorate(x.parentElement); })); }, 250); });
  const start = () => { mo.observe(document.body, { childList: true, subtree: true }); phDecorate(document.body); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start); }
{ const base = openProject; openProject = async function (code) { S._curProj = code; return base(code); }; }

// after a phone call: result, note, follow-up date — saved on the client / project log
function callNote(ctx, after) {
  const m = modal({ title: `📞 ${L('مكالمة مع', 'Call with')} ${ctx.contact_name || ''} ${ctx.number || ''}`, body: `
    <p class="muted">${L('كلّم من التليفون، ولما تخلص اكتب اللي حصل هنا.', 'Make the call on the phone; when you finish, write what happened here.')}</p>
    <div class="form-grid"><div class="field span2"><label>${L('النتيجة', 'Result')}</label><div class="seg" id="cn-r">${[['answered', L('رد', 'Answered')], ['no_answer', L('مردّش', 'No answer')], ['busy', L('مشغول', 'Busy')], ['wrong', L('رقم غلط', 'Wrong number')]].map(([k, t], i) => `<label class="chk"><input type="radio" name="cn-r" value="${k}" ${i ? '' : 'checked'}> ${t}</label>`).join(' ')}</div></div>
      <div class="field"><label>${L('الشخص / الجهة', 'Person / company')}</label><input id="cn-c" value="${esc(ctx.contact_name || '')}"></div>
      <div class="field"><label>${L('المشروع', 'Project')}</label><select id="cn-p">${projOptions(ctx.project_no || '', false)}</select></div>
      <div class="field span2"><label>${L('ملخص المكالمة', 'Summary')}</label><textarea id="cn-n" rows="3"></textarea></div>
      <div class="field"><label>${L('تذكير متابعة يوم', 'Follow up on')}</label><input type="date" id="cn-f"></div></div>`,
    foot: `<button class="btn green" id="cn-ok">💾 ${L('حفظ في السجل', 'Save to the log')}</button>` });
  $('#cn-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim();
    const ok = await callSave({ number: ctx.number, contact_name: g('cn-c') || null, project_no: g('cn-p') || null, result: $('input[name=cn-r]:checked', m.el)?.value || 'answered', note: g('cn-n') || null, follow_up: g('cn-f') || null });
    if (ok) { m.close(); after && after(); } };
}
async function callSave(r, quiet) {
  const row = { source: 'app', direction: 'out', by_user: S.user?.id, by_name: myName(), number: r.number ? phClean(r.number) : null, contact_name: r.contact_name || null, project_no: r.project_no || null, result: r.result, note: r.note || null, follow_up: r.follow_up || null };
  const { error } = await S.sb.from('call_logs').insert(row); if (error) { if (!quiet) fail(error); return false; }
  if (!quiet) toast(L('اتسجلت المكالمة', 'Call saved')); return true;
}

// ======================================================================
//  2. internal calls (voice / video / screen) over the internet — WebRTC, signalling on the realtime channel "call-<user id>"
// ======================================================================
// 2.30 (N48 / N50): GROUP calls (mesh: every member connects to every other member, up to 6), "➕ add a person" during a call,
// speaker / earpiece (audio output) switch where the device allows it, a ring-back tone for the caller and a loud ring
// (+ vibration) for the callee — the sound is unlocked on the first touch / click, so browsers and phones do not mute it.
const CALL = { ch: null, peers: {}, id: null, video: false, state: 'idle', t0: 0, ringT: null, tone: null, local: null, screen: null, from: null, fromName: '', invited: {}, sink: '' };
const CALL_MAX = 6;
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
async function callInit() {
  if (!S.user?.id || CALL.ch || ME().role === 'pending') return;
  try { const t = (await S.sb.from('app_settings').select('value').eq('key', 'turn').maybeSingle()).data?.value; if (t) ICE.iceServers.push(...[].concat(typeof t === 'string' ? JSON.parse(t) : t)); } catch (e) { /* no TURN set */ }
  CALL.ch = S.sb.channel('call-' + S.user.id, { config: { broadcast: { self: false, ack: true } } }).on('broadcast', { event: 'sig' }, ({ payload }) => callSig(payload).catch(e => console.warn('call', e))).subscribe();
  const beat = () => S.sb.rpc('touch_seen').then(() => {}, () => {}); beat(); setInterval(beat, 60000);
}
const CALL_CH = {};
async function peerCh(uid) {
  if (CALL_CH[uid]) return CALL_CH[uid];
  const ch = S.sb.channel('call-' + uid, { config: { broadcast: { self: false } } });
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error(L('مش قادر أوصل للسيرفر', 'Cannot reach the server'))), 8000); ch.subscribe(st => { if (st === 'SUBSCRIBED') { clearTimeout(t); res(); } }); });
  return (CALL_CH[uid] = ch);
}
// 2.34.1 (N76): a signal to my OTHER devices signed in with the same account (broadcast self:false → not back to this one)
function callSelf(msg) { try { return CALL.ch?.send({ type: 'broadcast', event: 'sig', payload: { ...msg, to: S.user.id, from: S.user.id, fromName: myName(), callId: msg.callId || CALL.id } }); } catch (e) { /* */ } }
// the call id is read before waiting for the channel: "declined", "cancelled" and "left" are sent while this side is closing the call, and went out without it
async function callSend(uid, msg) { const callId = msg.callId || CALL.id, ch = await peerCh(uid); return ch.send({ type: 'broadcast', event: 'sig', payload: { ...msg, to: uid, from: S.user.id, fromName: myName(), callId } }); }

// ---------- sound: one AudioContext, unlocked by the first touch / click ----------
let CALL_AC = null;
const callAC = () => { try { if (!CALL_AC) CALL_AC = new (window.AudioContext || window.webkitAudioContext)(); if (CALL_AC.state === 'closed') { CALL_AC = null; return callAC(); }
  if (CALL_AC.state !== 'running') CALL_AC.resume().catch(() => {}); }   // an iPhone says 'interrupted' after a lock or a phone call, not 'suspended'
  catch (e) { CALL_AC = null; } return CALL_AC; };
['pointerdown', 'keydown', 'touchstart', 'touchend', 'click'].forEach(ev => document.addEventListener(ev, () => { callAC(); if (CALL.tone) CALL_AC?.resume().then(() => CALL.tone?.beep(), () => {}); }, { capture: true, passive: true }));
// kind: 'ring' (incoming — loud, two tones, vibration) | 'back' (ring-back for the caller — soft 425 Hz)
// iPhone: 'playback' rings even with the silent switch on; it must go back to 'auto' before the microphone opens
const callLoud = on => { try { if (navigator.audioSession) navigator.audioSession.type = on ? 'playback' : 'auto'; } catch (e) { /* */ } };
function ringTone(on, kind = 'ring') {
  if (!on) { if (CALL.tone) { clearInterval(CALL.tone.iv); try { navigator.vibrate?.(0); } catch (e) { /* */ } CALL.tone = null; } callLoud(false); return; }
  if (CALL.tone) return; if (kind === 'ring') callLoud(true); const ctx = callAC(); if (!ctx) return;
  let last = 0;
  const beep = () => { if (!['ringing', 'calling'].includes(CALL.state)) return ringTone(false);   // 2.34.1 (N76): never ring inside a call
    if (kind === 'ring') try { navigator.vibrate?.([400, 200, 400]); } catch (e) { /* */ }
    // 3.2.1: a phone nobody touched since the program opened keeps the sound shut: say so, and ring from the first touch on
    const shut = ctx.state !== 'running'; if (kind === 'ring') $('#call-ov .co-hush')?.classList.toggle('hidden', !shut);
    if (shut) { ctx.resume?.().catch(() => {}); return; }
    if (Date.now() - last < 900) return; last = Date.now();
    try { const t0 = ctx.currentTime;
      (kind === 'ring' ? [[440, 0], [480, 0], [440, .45], [480, .45]] : [[425, 0]]).forEach(([f, d]) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f;
        g.gain.setValueAtTime(kind === 'ring' ? 0.35 : 0.12, t0 + d); g.gain.setValueAtTime(0, t0 + d + (kind === 'ring' ? .4 : 1)); o.connect(g).connect(ctx.destination); o.start(t0 + d); o.stop(t0 + d + (kind === 'ring' ? .42 : 1.02)); }); } catch (e) { /* */ } };
  CALL.tone = { beep, iv: setInterval(beep, kind === 'ring' ? 2000 : 4000) }; beep();
  ctx.onstatechange = () => { if (ctx.state === 'running') CALL.tone?.beep(); };
}

// ---------- the call screen ----------
const callIni = n => String(n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('');
function callUI(mode) {
  let ov = $('#call-ov'); if (!ov) { ov = document.createElement('div'); ov.id = 'call-ov'; document.body.appendChild(ov); }
  if (mode === 'incoming') { const others = Object.values(CALL.invited || {}).filter(n => n && n !== CALL.fromName);
    ov.innerHTML = `<div class="co-card"><div class="co-av">${esc(callIni(CALL.fromName))}</div><b>${esc(CALL.fromName)}</b><div class="muted">${CALL.video ? L('مكالمة فيديو', 'Video call') : L('مكالمة صوت', 'Voice call')} — ${L('بيتصل بيك', 'is calling you')}${others.length ? ` <br>${L('مع', 'with')} ${esc(others.join('، '))}` : ''}</div>
      <div class="co-hush hidden">🔇 ${L('المس الشاشة علشان تسمع الرنة', 'Touch the screen to hear the ring')}</div><div class="co-btns"><button class="btn green" id="co-acc">📞 ${L('رد', 'Answer')}</button>${CALL.video ? `<button class="btn ghost" id="co-acc-a">🎙 ${L('رد صوت بس', 'Voice only')}</button>` : ''}<button class="btn red" id="co-dec">✖ ${L('رفض', 'Decline')}</button></div></div>`;
    $('#co-acc', ov).onclick = () => callAccept(CALL.video); if ($('#co-acc-a', ov)) $('#co-acc-a', ov).onclick = () => callAccept(false);
    $('#co-dec', ov).onclick = () => { callSend(CALL.from, { t: 'decline' }).catch(() => {}); callSelf({ t: 'taken', how: 'declined' }); callEnd('declined', true); }; return; }
  ov.innerHTML = `<div class="co-call"><div class="co-grid" id="co-g"></div><video id="co-lv" autoplay playsinline muted></video>
      <div class="co-top"><b id="co-names"></b> <span id="co-st" class="muted">${mode === 'calling' ? L('بيتصل…', 'Calling…') : L('بيوصل…', 'Connecting…')}</span> <span id="co-tm" class="num"></span></div>
      <div class="co-bar"><button class="btn ghost" id="co-mic" title="${L('الميكروفون', 'Microphone')}">🎙</button><button class="btn ghost" id="co-cam" title="${L('الكاميرا', 'Camera')}">📷</button><button class="btn ghost" id="co-flip" style="display:none" title="${L('اقلب الكاميرا (أمامية / خلفية)', 'Flip camera (front / back)')}">🔄</button>
        <button class="btn ghost" id="co-scr" title="${L('مشاركة الشاشة', 'Share screen')}">🖥</button><button class="btn ghost" id="co-spk" title="${L('السماعة', 'Speaker / earpiece')}">🔊</button>
        <button class="btn ghost" id="co-add" title="${L('ضيف حد للمكالمة', 'Add a person')}">➕</button><button class="btn red" id="co-end">☎ ${L('إنهاء', 'End')}</button></div></div>`;
  const b = id => $('#' + id, ov);
  b('co-end').onclick = () => callHangup();
  b('co-mic').onclick = e => { const t = CALL.local?.getAudioTracks()[0]; if (!t) return; t.enabled = !t.enabled; e.currentTarget.classList.toggle('off', !t.enabled); };
  b('co-cam').onclick = async e => { const t = CALL.local?.getVideoTracks()[0];
    if (t) { t.enabled = !t.enabled; e.currentTarget.classList.toggle('off', !t.enabled); return; }
    try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); const vt = s.getVideoTracks()[0]; CALL.local.addTrack(vt); Object.values(CALL.peers).forEach(p => p.pc?.addTrack(vt, CALL.local)); $('#co-lv').srcObject = CALL.local; } catch (x) { toast(L('مش قادر أفتح الكاميرا', 'Cannot open the camera'), true); } };
  b('co-scr').onclick = async () => { if (CALL.screen) return scrStop();
    try { CALL.screen = await navigator.mediaDevices.getDisplayMedia({ video: true }); } catch (x) { return toast(isDesktopApp() ? L('مشاركة الشاشة شغالة من نسخة المتصفح، مش من برنامج الكمبيوتر', 'Screen sharing works from the browser version, not the desktop app') : L('ما اتشاركتش الشاشة', 'Screen not shared'), true); }
    const st = CALL.screen.getVideoTracks()[0];
    for (const p of Object.values(CALL.peers)) { if (!p.pc) continue; const snd = p.pc.getSenders().find(s => s.track?.kind === 'video'); if (snd) await snd.replaceTrack(st); else p.pc.addTrack(st, CALL.screen); }
    st.onended = scrStop; $('#co-scr').classList.add('on'); };
  b('co-spk').onclick = () => callSpeaker();
  b('co-flip').onclick = () => callFlip();
  navigator.mediaDevices?.enumerateDevices?.().then(ds => { if (ds.filter(d => d.kind === 'videoinput').length > 1) { const f = $('#co-flip'); if (f) f.style.display = ''; } }).catch(() => {});
  b('co-add').onclick = () => callAddPick();
  const lv = $('#co-lv', ov); if (CALL.local) lv.srcObject = CALL.local;
  callDraw();
}
// one tile per member (video, or the initials while there is no picture)
function callDraw() {
  const g = $('#co-g'); if (!g) return; const ps = Object.entries(CALL.peers);
  g.className = 'co-grid n' + Math.max(1, ps.length);
  ps.forEach(([uid, p]) => { let t = g.querySelector(`[data-u="${uid}"]`);
    if (!t) { g.insertAdjacentHTML('beforeend', `<div class="co-tile" data-u="${uid}"><video autoplay playsinline></video><div class="co-av big">${esc(callIni(p.name))}</div><span class="co-nm">${esc(p.name || '')}</span><span class="co-ps muted"></span></div>`); t = g.querySelector(`[data-u="${uid}"]`);
      if (CALL.sink) { const v = $('video', t); v.setSinkId?.(CALL.sink).catch(() => {}); } }
    const v = $('video', t); if (p.stream && v.srcObject !== p.stream) v.srcObject = p.stream;
    const hasV = !!p.stream?.getVideoTracks().some(x => x.readyState === 'live' && !x.muted); $('.co-av', t).classList.toggle('hide', hasV);
    $('.co-ps', t).textContent = p.state === 'connected' ? '' : p.state === 'ringing' ? (p.acked ? L('بيرن عنده…', 'Ringing…') : L('بيحاول يوصل لجهازه…', 'Reaching the device…')) : L('بيوصل…', 'Connecting…'); });
  [...g.children].forEach(t => { if (!CALL.peers[t.dataset.u]) t.remove(); });
  const nm = $('#co-names'); if (nm) nm.textContent = ps.map(([, p]) => p.name).filter(Boolean).join('، ');
}
async function scrStop() { if (!CALL.screen) return; const cam = CALL.local?.getVideoTracks()[0];
  CALL.screen.getTracks().forEach(t => t.stop()); CALL.screen = null;
  for (const p of Object.values(CALL.peers)) { const snd = p.pc?.getSenders().find(s => s.track?.kind === 'video'); if (snd) await snd.replaceTrack(cam || null).catch(() => {}); }
  $('#co-scr')?.classList.remove('on'); }
// speaker / earpiece: the audio outputs the device gives to the browser (Chrome on PC and most Android phones; iPhone web does not allow it)
async function callSpeaker() {
  const vids = $$('#co-g video'); if (!vids.length) return;
  if (!('setSinkId' in HTMLMediaElement.prototype)) return toast(L('الجهاز ده مش بيسمح للبرنامج يغيّر السماعة — غيّرها من زرار الصوت في الموبايل أو من إعدادات الصوت', 'This device does not let the program switch the speaker — use the phone\'s own audio button or sound settings'), true);
  let outs = []; try { outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput'); } catch (e) { /* */ }
  if (outs.length < 2) return toast(L('مفيش غير سماعة واحدة متاحة للبرنامج على الجهاز ده', 'Only one audio output is available to the program on this device'), true);
  const m = modal({ title: `🔊 ${L('الصوت يطلع من', 'Play the sound on')}`, body: outs.map((d, i) => `<div><label class="chk"><input type="radio" name="spk" value="${i}" ${d.deviceId === CALL.sink || (!CALL.sink && d.deviceId === 'default') ? 'checked' : ''}> ${esc(d.label || (L('سماعة', 'Output') + ' ' + (i + 1)))}</label></div>`).join(''),
    foot: `<button class="btn green" id="spk-ok">✔</button>` });
  $('#spk-ok', m.el).onclick = async () => { const d = outs[Number($('[name="spk"]:checked', m.el)?.value)]; if (!d) return m.close(); CALL.sink = d.deviceId;
    for (const v of $$('#co-g video')) await v.setSinkId(d.deviceId).catch(() => {}); m.close(); };
}
// 2.34.1 (N77): flip between the front and the back camera during the call (phones open one camera at a time: stop the old one first)
async function callFlip() {
  const old = CALL.local?.getVideoTracks()[0]; if (!old) return toast(L('افتح الكاميرا الأول', 'Turn the camera on first'), true);
  const was = old.enabled, set = old.getSettings?.() || {}, want = (CALL.facing || set.facingMode || 'user') === 'environment' ? 'user' : 'environment';
  let cams = []; try { cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch (e) { /* */ }
  const next = cams.length > 1 ? cams[(cams.findIndex(d => d.deviceId === set.deviceId) + 1) % cams.length] : null;
  const btn = $('#co-flip'); if (btn) btn.disabled = true;
  old.stop();
  const tries = [{ facingMode: { exact: want } }, ...(next ? [{ deviceId: { exact: next.deviceId } }] : []), { facingMode: want }];
  let nt = null; for (const v of tries) { try { nt = (await navigator.mediaDevices.getUserMedia({ video: { ...v, width: { ideal: 1280 }, height: { ideal: 720 } } })).getVideoTracks()[0]; if (nt) break; } catch (e) { /* next */ } }
  if (!nt) { try { nt = (await navigator.mediaDevices.getUserMedia({ video: set.deviceId ? { deviceId: { exact: set.deviceId } } : true })).getVideoTracks()[0]; } catch (e) { /* */ } toast(L('مش قادر أفتح الكاميرا التانية', 'Cannot open the other camera'), true); }
  if (nt) { nt.enabled = was; CALL.local.removeTrack(old); CALL.local.addTrack(nt); CALL.facing = nt.getSettings?.().facingMode || want;
    if (!CALL.screen) for (const p of Object.values(CALL.peers)) { const snd = p.pc?.getSenders().find(x => x.track?.kind === 'video' || x.track === old); if (snd) await snd.replaceTrack(nt).catch(() => {}); }
    const lv = $('#co-lv'); if (lv) { lv.srcObject = CALL.local; lv.style.transform = CALL.facing === 'environment' ? 'none' : ''; } }
  if (btn) btn.disabled = false;
}
async function getMedia(video) {
  try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false }); }
  catch (e) { if (video) { toast(L('الكاميرا مش متاحة — هتكمل صوت بس', 'No camera — continuing with voice only'), true); return getMedia(false); }
    throw new Error(L('محتاج تسمح للبرنامج يستخدم الميكروفون', 'Allow the program to use the microphone')); }
}
// ---------- one peer connection per member (perfect negotiation; the smaller user id is the "polite" side) ----------
function peerAdd(uid, name, state = 'connecting') { if (!CALL.peers[uid]) CALL.peers[uid] = { name, state, pc: null, iceQ: [], making: false, ignore: false, polite: String(S.user.id) < String(uid), stream: null }; else if (name) CALL.peers[uid].name = name; return CALL.peers[uid]; }
// this side answers the other's first offer; if none comes in time, it makes its own
function peerWait(uid, ms) { const P = CALL.peers[uid]; P.wait = true; setTimeout(() => { if (CALL.peers[uid] === P && P.wait && P.pc && !P.pc.remoteDescription) { P.wait = false; P.pc.onnegotiationneeded(); } }, ms); }
function peerPC(uid) {
  const P = CALL.peers[uid]; if (!P) return null; if (P.pc) return P.pc;
  const pc = new RTCPeerConnection(ICE); P.pc = pc;
  pc.onicecandidate = e => { if (e.candidate) callSend(uid, { t: 'ice', c: e.candidate.toJSON() }).catch(() => {}); };
  pc.ontrack = e => { P.stream = e.streams[0] || new MediaStream([e.track]); e.track.onunmute = () => callDraw(); e.track.onended = () => callDraw(); callDraw(); };
  pc.onnegotiationneeded = async () => { if (P.wait && !pc.remoteDescription) return; try { P.making = true; await pc.setLocalDescription(); await callSend(uid, { t: 'sdp', d: pc.localDescription.toJSON() }); } catch (e) { console.warn(e); } finally { P.making = false; } };
  pc.onconnectionstatechange = () => { const s = pc.connectionState;
    if (s === 'connected') { P.state = 'connected'; ringTone(false); if (CALL.state !== 'in') CALL.state = 'in';
      if (!CALL.t0) { CALL.t0 = Date.now(); const st = $('#co-st'); if (st) st.textContent = ''; CALL.tick = setInterval(() => { const x = Math.floor((Date.now() - CALL.t0) / 1000), el = $('#co-tm'); if (el) el.textContent = `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; }, 1000); } }
    if (s === 'failed') { toast(`${P.name || ''}: ${L('الاتصال ما نجحش — غالباً الشبكة بتمنع المكالمات المباشرة', 'could not connect — the network blocks direct calls')}`, true); peerDrop(uid); }
    callDraw(); };
  CALL.local?.getTracks().forEach(t => pc.addTrack(t, CALL.local));
  return pc;
}
function peerDrop(uid) { const P = CALL.peers[uid]; if (!P) return; try { P.pc?.close(); } catch (e) { /* */ } delete CALL.peers[uid]; callDraw();
  if (!Object.keys(CALL.peers).length && CALL.state !== 'idle') { toast(L('المكالمة خلصت', 'Call ended')); callEnd('answered', true); } }
const callMembers = () => [{ id: S.user.id, name: myName() }, ...Object.entries(CALL.peers).filter(([, p]) => p.state === 'connected' || p.state === 'connecting').map(([id, p]) => ({ id, name: p.name }))];

// ---------- start / ring / add / accept ----------
async function callStart(uid, name, video) {
  if (CALL.state !== 'idle') return toast(L('انت في مكالمة دلوقتي', 'You are already in a call'), true);
  if (!window.RTCPeerConnection || !navigator.mediaDevices) return toast(L('الجهاز ده ما بيدعمش المكالمات', 'This device does not support calls'), true);
  callAC();
  Object.assign(CALL, { id: 'c' + Date.now() + Math.random().toString(36).slice(2, 7), video, state: 'calling', t0: 0, peers: {}, invited: {} });
  try { CALL.local = await getMedia(video); } catch (e) { CALL.state = 'idle'; return toast(e.message, true); }
  callUI('calling'); await callInvite(uid, name);
}
async function callInvite(uid, name) {
  if (Object.keys(CALL.peers).length >= CALL_MAX - 1) return toast(L('أقصى عدد في المكالمة', 'Maximum members') + ' ' + CALL_MAX, true);
  if (CALL.peers[uid]) return toast(L('موجود في المكالمة بالفعل', 'Already in the call'), true);
  peerAdd(uid, name, 'ringing'); CALL.invited[uid] = name; callDraw(); if (CALL.state === 'calling') ringTone(true, 'back');
  try { await callSend(uid, { t: 'ring', v: 2, video: CALL.video, members: callMembers() }); } catch (e) { toast(e.message, true); peerDrop(uid); return; }
  setTimeout(() => { const P = CALL.peers[uid]; if (!P || P.state !== 'ringing') return; callSend(uid, { t: 'cancel' }).catch(() => {});
    notify('user:' + uid, `📞 ${L('مكالمة فايتة من', 'Missed call from')} ${myName()}`, { kind: 'call_missed', ref: S.user.id }); toast(`${name || ''}: ${P.acked ? L('مردّش', 'No answer') : L('ما وصلتش لجهازه — البرنامج مش مفتوح عنده', 'The call did not reach a device — the program is not open there')}`, true); peerDrop(uid, 'no_answer'); }, 60000);
}
async function callAddPick() {
  const ppl = (await fetchAll(() => S.sb.from('profiles').select('id,full_name,email,role,last_seen').neq('role', 'pending').order('full_name')).catch(() => [])).filter(p => p.id !== S.user.id && !CALL.peers[p.id]);
  const on = p => p.last_seen && Date.now() - new Date(p.last_seen).getTime() < 3 * 60e3;
  const m = modal({ title: `➕ ${L('ضيف حد للمكالمة', 'Add a person to the call')}`, body: `<input id="ca-q" placeholder="${L('بحث بالاسم', 'Search by name')}" style="width:100%;margin-bottom:6px"><div id="ca-l" style="max-height:50vh;overflow:auto"></div>` });
  const draw = () => { const q = $('#ca-q', m.el).value.trim().toLowerCase();
    $('#ca-l', m.el).innerHTML = ppl.filter(p => !q || String(p.full_name || p.email).toLowerCase().includes(q)).sort((a, b) => on(b) - on(a)).map(p => `<div class="ca-r" data-ca="${p.id}" style="padding:6px;border-bottom:1px solid #eee;cursor:pointer">${on(p) ? '🟢' : '⚪'} ${esc(p.full_name || p.email)}</div>`).join('') || `<div class="muted">${L('مفيش حد', 'Nobody')}</div>`;
    $$('[data-ca]', m.el).forEach(r => r.onclick = () => { const p = ppl.find(x => x.id === r.dataset.ca); m.close(); callInvite(p.id, p.full_name || p.email); }); };
  $('#ca-q', m.el).oninput = draw; draw();
}
async function callAccept(video) {
  ringTone(false); clearTimeout(CALL.ringT); callSelf({ t: 'taken', how: 'answered' }); callNoticeOff();
  try { CALL.local = await getMedia(video); } catch (e) { toast(e.message, true); callSend(CALL.from, { t: 'decline' }).catch(() => {}); return callEnd('declined', false); }
  CALL.state = 'in'; CALL.video = video; callUI('connected');
  // connect to everyone already in the call (the inviter included); each side starts its own connection
  for (const mb of CALL.members || []) { if (mb.id === S.user.id) continue; peerAdd(mb.id, mb.name, 'connecting'); await callSend(mb.id, { t: 'join' }).catch(() => {}); if (!CALL.first) peerWait(mb.id, 4000); peerPC(mb.id); }   // "I joined" goes first: the offer that follows needs a place there
  callDraw();
}
function callHangup() { Object.keys(CALL.peers).forEach(uid => callSend(uid, { t: CALL.peers[uid].state === 'ringing' ? 'cancel' : 'leave' }).catch(() => {})); callEnd(CALL.t0 ? 'answered' : 'cancelled', true); }

// ---------- signals ----------
async function callSig(m) {
  if (!m || m.to !== S.user?.id) return;
  if (m.t === 'ring') {
    if (CALL.state !== 'idle') { if (m.callId !== CALL.id) callSend(m.from, { t: 'busy', callId: m.callId }).catch(() => {}); return; }
    Object.assign(CALL, { id: m.callId, from: m.from, fromName: m.fromName || '', video: !!m.video, state: 'ringing', t0: 0, peers: {}, members: m.members || [{ id: m.from, name: m.fromName }], invited: Object.fromEntries((m.members || []).map(x => [x.id, x.name])) });
    CALL.first = m.v === 2;   // a caller on an older version always offers first: let it
    callUI('incoming'); ringTone(true, 'ring');
    // 2.37 (N108): the notification is shown by callUI('incoming') in r39.js
    CALL.ringT = setTimeout(() => { if (CALL.state === 'ringing') callEnd('missed', false); }, 65000); return; }
  if (m.t === 'taken') { if (m.from === S.user.id && CALL.state === 'ringing' && m.callId === CALL.id) { toast(m.how === 'declined' ? L('المكالمة اترفضت من جهاز تاني', 'The call was declined on another device') : L('اترد على المكالمة من جهاز تاني', 'The call was answered on another device')); callEnd('elsewhere', false); } return; }
  if (m.callId !== CALL.id) return;
  if (m.t === 'cancel') { if (CALL.state === 'ringing' && m.from === CALL.from) { toast(`📞 ${L('مكالمة فايتة من', 'Missed call from')} ${m.fromName || ''}`, true); callEnd('missed', false); } return; }
  if (m.t === 'busy') { toast(`${m.fromName || ''}: ${L('مشغول في مكالمة تانية', 'busy on another call')}`, true); return peerDrop(m.from); }
  if (m.t === 'decline') { toast(`${m.fromName || ''}: ${L('رفض المكالمة', 'declined the call')}`, true); return peerDrop(m.from); }
  if (m.t === 'leave' || m.t === 'end') { if (CALL.peers[m.from]) { toast(`${m.fromName || ''} ${L('خرج من المكالمة', 'left the call')}`); peerDrop(m.from); } return; }
  if (m.t === 'join') {   // someone answered (my invitation or another member's) — connect to him
    if (CALL.state === 'idle' || CALL.state === 'ringing') return;
    const P = peerAdd(m.from, m.fromName, 'connecting'); if (P.state === 'ringing') P.state = 'connecting';
    if (CALL.state === 'calling') CALL.state = 'in'; ringTone(false); const st = $('#co-st'); if (st && !CALL.t0) st.textContent = L('بيوصل…', 'Connecting…'); const had = P.pc;
    // 3.2.1: the one who joined makes the first offer and this side answers. When both offered at once the link sometimes stayed silent (seen in group calls)
    if (!had) peerWait(m.from, 6000);
    const pc = peerPC(m.from); if (had && pc.localDescription && !pc.remoteDescription) callSend(m.from, { t: 'sdp', d: pc.localDescription.toJSON() }).catch(() => {}); callDraw(); return; }   // asked again: the offer was lost on the way
  if (m.t === 'sdp' && CALL.state === 'in' && !CALL.peers[m.from]) peerAdd(m.from, m.fromName, 'connecting');   // 3.2.1: a third person's offer that came before their "I joined" was thrown away, and the two never heard each other
  const P = CALL.peers[m.from]; const pc = P && peerPC(m.from); if (!pc) return;
  if (m.t === 'sdp') { const d = m.d, collision = d.type === 'offer' && (P.making || pc.signalingState !== 'stable'); P.ignore = !P.polite && collision; if (P.ignore) return;
    await pc.setRemoteDescription(d); for (const c of P.iceQ.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    if (d.type === 'offer') { await pc.setLocalDescription(); await callSend(m.from, { t: 'sdp', d: pc.localDescription.toJSON() }); } return; }
  if (m.t === 'ice') { if (!pc.remoteDescription) { P.iceQ.push(m.c); return; } try { await pc.addIceCandidate(m.c); } catch (e) { if (!P.ignore) console.warn(e); } }
}
function callEnd(result, iLog) {
  const dur = CALL.t0 ? Math.round((Date.now() - CALL.t0) / 1000) : 0, names = Object.values(CALL.peers).map(p => p.name).concat(CALL.state === 'ringing' ? [CALL.fromName] : []).filter(Boolean).join('، ');
  ringTone(false); clearTimeout(CALL.ringT); clearInterval(CALL.tick);
  Object.values(CALL.peers).forEach(p => { try { p.pc?.close(); } catch (e) { /* */ } }); [CALL.local, CALL.screen].forEach(s => s?.getTracks().forEach(t => t.stop()));
  Object.assign(CALL, { peers: {}, local: null, screen: null, state: 'idle', t0: 0, id: null, from: null, members: [], invited: {} });
  $('#call-ov')?.remove();
  if (iLog) S.sb.from('call_logs').insert({ source: 'internal', direction: 'internal', by_user: S.user?.id, by_name: myName(), contact_name: names, duration_s: dur || null, result }).then(() => {}, () => {});
}
{ const st = document.createElement('style'); st.textContent = `#call-ov .co-grid{position:absolute;inset:0 0 64px 0;display:grid;gap:6px;padding:6px;grid-template-columns:1fr}#call-ov .co-grid.n2{grid-template-columns:1fr 1fr}#call-ov .co-grid.n3,#call-ov .co-grid.n4{grid-template-columns:1fr 1fr}#call-ov .co-grid.n5,#call-ov .co-grid.n6{grid-template-columns:1fr 1fr 1fr}
#call-ov .co-tile{position:relative;background:#0b1220;border-radius:10px;overflow:hidden;min-height:120px}#call-ov .co-tile video{width:100%;height:100%;object-fit:contain}#call-ov .co-nm{position:absolute;bottom:6px;inset-inline-start:8px;color:#fff;font-weight:600;text-shadow:0 1px 2px #000}#call-ov .co-ps{position:absolute;top:6px;inset-inline-start:8px;color:#cbd5e1}
#call-ov .co-tile .co-av.big{width:90px;height:90px;font-size:32px}`; document.head.appendChild(st); }

// ======================================================================
//  3. Company directory — everyone, online status, call / video / chat / phone / WhatsApp
// ======================================================================
const CD_ROLE = { admin: L('المدير', 'CEO'), sales: L('مبيعات', 'Sales'), procurement: L('مشتريات', 'Procurement'), storekeeper: L('مخازن', 'Store'), engineering: L('هندسة', 'Engineering'), engineer: L('مهندس', 'Engineer'), pm: L('إدارة مشاريع', 'Project management'),
  fabrication: L('تصنيع', 'Fabrication'), installation: L('تركيب', 'Installation'), dept_head: L('رئيس قسم', 'Head of department'), hr: 'HR', accountant: L('حسابات', 'Accounts'), qa: L('جودة', 'Quality'), maintenance: L('صيانة', 'Maintenance'), fleet: L('حركة', 'Fleet'), viewer: L('متابعة', 'Viewer') };
async function pageCommDir() {
  const ppl = (await fetchAll(() => S.sb.from('profiles').select('id,full_name,email,role,dept,phone,last_seen,active').eq('active', true).neq('role', 'pending').order('full_name'))).filter(p => p.id !== S.user?.id);
  const on = p => !!p.last_seen && Date.now() - new Date(p.last_seen).getTime() < 150000;
  $('#page').innerHTML = `<div class="page-head"><h1>📞 ${L('دليل الشركة', 'Company directory')}</h1><div class="grow"></div><input id="cd-q" placeholder="${L('دوّر باسم أو قسم…', 'Search a name or department…')}" style="max-width:260px"></div>
    <div class="card" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>📱 ${L('رقم موبايلي', 'My mobile')}</b><input id="cd-me" class="ltr no-ph" style="max-width:180px" value="${esc(ME().phone || '')}" placeholder="05xxxxxxxx"><button class="btn ghost sm" id="cd-me-s">${L('حفظ', 'Save')}</button>
      <span class="muted">${L('المكالمات هنا على النت ببلاش، من غير خط تليفون. الموبايل اللي بتكتبه بيظهر لزمايلك علشان يكلموك عليه أو واتساب.', 'Calls here go over the internet for free, no phone line. The mobile you enter is shown to colleagues for calls or WhatsApp.')}</span></div>
    <div class="cd-grid" id="cd-g"></div>`;
  const draw = () => { const q = $('#cd-q').value.trim().toLowerCase();
    const rows = ppl.filter(p => !q || [p.full_name, p.email, CD_ROLE[p.role], p.dept].join(' ').toLowerCase().includes(q)).sort((a, b) => (on(b) - on(a)) || String(a.full_name).localeCompare(String(b.full_name)));
    $('#cd-g').innerHTML = rows.map(p => `<div class="cd-card"><div class="cd-h"><span class="cd-av">${esc(String(p.full_name || p.email || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join(''))}<i class="${on(p) ? 'on' : ''}"></i></span>
        <div><b>${esc(p.full_name || p.email)}</b><div class="muted">${esc(CD_ROLE[p.role] || p.role)}${p.dept ? ' — ' + esc(p.dept) : ''}${on(p) ? ` · <span style="color:#15803d">${L('متصل', 'online')}</span>` : ''}</div>${p.phone ? `<div class="ltr no-ph muted">${esc(p.phone)}</div>` : ''}</div></div>
      <div class="cd-b"><button class="btn green sm" data-cv="${p.id}">📞 ${L('صوت', 'Voice')}</button><button class="btn ghost sm" data-cvv="${p.id}">🎥 ${L('فيديو', 'Video')}</button><button class="btn ghost sm" data-chat="${p.id}">💬</button>
        ${p.phone ? `<button class="btn ghost sm" data-tel="${esc(p.phone)}" title="${L('اتصال بالموبايل', 'Call the mobile')}">📱</button><button class="btn ghost sm" data-wa="${esc(p.phone)}" title="WhatsApp">🟢</button>` : ''}</div></div>`).join('') || `<div class="empty">${L('مفيش حد', 'Nobody')}</div>`;
    const P = id => ppl.find(x => x.id === id);
    $$('[data-cv]').forEach(b => b.onclick = () => callStart(b.dataset.cv, P(b.dataset.cv).full_name, false));
    $$('[data-cvv]').forEach(b => b.onclick = () => callStart(b.dataset.cvv, P(b.dataset.cvv).full_name, true));
    $$('[data-chat]').forEach(b => b.onclick = () => { const p = P(b.dataset.chat); openChat({ type: 'dm', id: [S.user.id, p.id].sort().join('_'), title: `${myName()} ↔ ${p.full_name}` }); });
    $$('[data-tel]').forEach(b => b.onclick = () => openUrl('tel:' + phClean(b.dataset.tel)));
    $$('[data-wa]').forEach(b => b.onclick = () => openUrl('https://wa.me/' + phIntl(b.dataset.wa))); };
  $('#cd-q').oninput = draw; draw();
  $('#cd-me-s').onclick = async () => { const v = $('#cd-me').value.trim(); if (v && !isPhone(v)) return toast(L('الرقم مش مظبوط', 'The number is not valid'), true);
    const { error } = await S.sb.rpc('set_my_phone', { p: v }); if (error) return fail(error); if (S.profile) S.profile.phone = v || null; toast(L('اتحفظ', 'Saved')); };
  try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch (e) { /* */ }
}

// ======================================================================
//  4. Call log — notes after phone calls, internal calls, and the office switchboard (PBX) log
// ======================================================================
const CALL_RES = { answered: L('رد', 'Answered'), no_answer: L('مردّش', 'No answer'), busy: L('مشغول', 'Busy'), wrong: L('رقم غلط', 'Wrong number'), whatsapp: 'WhatsApp', missed: L('فايتة', 'Missed'), declined: L('رفض', 'Declined'), cancelled: L('اتلغت', 'Cancelled'), failed: L('ما وصلتش', 'Failed') };
const CALL_SRC = { app: L('من البرنامج', 'From the ERP'), pbx: L('سنترال المكتب', 'Office switchboard'), internal: L('مكالمة داخلية', 'Internal call') };
const durTxt = s => s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
async function callRows(pno) {
  let q = () => { let x = S.sb.from('call_logs').select('*').order('call_at', { ascending: false }).limit(1000); if (pno) x = x.eq('project_no', pno); return x; };
  const rows = await fetchAll(q).catch(() => []);
  const book = await callBook(); rows.forEach(r => { if (!r.contact_name && r.number) r.contact_name = book[phIntl(r.number)] || ''; }); return rows;
}
async function callBook() {   // phone number -> name, from clients, suppliers, contacts, HR and the directory
  if (S._cbook && Date.now() - S._cbookAt < 300000) return S._cbook; const b = {};
  const add = (n, name) => { if (n && name && isPhone(n)) b[phIntl(n)] = name; };
  const take = async (t, cols, f) => { try { (await fetchAll(() => S.sb.from(t).select(cols))).forEach(f); } catch (e) { /* table / column not there */ } };
  await Promise.all([take('clients', 'name,phone', r => add(r.phone, r.name)), take('suppliers', 'name,phone', r => add(r.phone, r.name)),
    take('profiles', 'full_name,phone', r => add(r.phone, r.full_name)), take('v_people', 'name,phone', r => add(r.phone, r.name))]);
  S._cbook = b; S._cbookAt = Date.now(); return b;
}
function callGrid(el, rows) {
  grid(el, { rows, cols: [
    { key: 'call_at', label: L('الوقت', 'Time'), f: r => `<span class="num">${esc(dtL(r.call_at))}</span>` },
    { key: 'source', label: L('النوع', 'Kind'), f: r => esc(CALL_SRC[r.source] || r.source) + (r.direction === 'in' ? ' ⬅' : r.direction === 'out' ? ' ➡' : '') },
    { key: 'by_name', label: L('مين', 'By'), f: r => esc(r.by_name || (r.ext ? L('تحويلة', 'Ext') + ' ' + r.ext : '')) },
    { key: 'contact_name', label: L('مع', 'With'), f: r => `${esc(r.contact_name || '')} <span class="ltr no-ph muted">${esc(r.number || '')}</span>` },
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => r.project_no ? `<span class="ltr">${esc(r.project_no)}</span>` : '' },
    { key: 'result', label: L('النتيجة', 'Result'), f: r => esc(CALL_RES[r.result] || r.result || '') },
    { key: 'duration_s', label: L('المدة', 'Duration'), f: r => `<span class="num">${durTxt(r.duration_s)}</span>` },
    { key: 'note', label: L('الملخص', 'Summary'), f: r => esc(r.note || '') },
    { key: 'follow_up', label: L('متابعة', 'Follow-up'), f: r => r.follow_up ? (r.follow_done ? `✔ <span class="num">${esc(r.follow_up)}</span>` : `<span class="pill ${r.follow_up <= today() ? 'out' : 'ret'}">${esc(r.follow_up)}</span> ${r.by_user === S.user?.id ? `<span class="link" data-fd="${r.id}">${L('تم', 'Done')}</span>` : ''}`) : '' }] });
  el.addEventListener('click', async e => { const x = e.target.closest('[data-fd]'); if (!x) return; e.stopPropagation(); const { error } = await S.sb.from('call_logs').update({ follow_done: true }).eq('id', Number(x.dataset.fd)); if (error) return fail(error); x.outerHTML = '✔'; refreshInbox(); });
}
async function pageCommLog() {
  $('#page').innerHTML = `<div class="page-head"><h1>🗂 ${L('سجل المكالمات', 'Call log')}</h1><div class="grow"></div><select id="cl-s"><option value="">${L('الكل', 'All')}</option>${Object.entries(CALL_SRC).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    <button class="btn green" id="cl-new">+ ${L('ملاحظة مكالمة', 'Call note')}</button></div><div id="cl-g"></div>`;
  const all = await callRows(); const draw = () => { const s = $('#cl-s').value; callGrid($('#cl-g'), all.filter(r => !s || r.source === s)); };
  $('#cl-s').onchange = draw; draw();
  $('#cl-new').onclick = () => { const n = prompt2(L('رقم التليفون', 'Phone number'), ''); Promise.resolve(n).then(v => { if (v) callNote({ number: v, contact_name: '', project_no: null }, () => go('comm_log')); }); };
}
Object.assign(PAGES, { comm_dir: { t: 'دليل الشركة', ico: '📞', r: () => pageCommDir(), g: 'comm' }, comm_log: { t: 'سجل المكالمات', ico: '🗂', r: () => pageCommLog(), g: 'comm' } });
addProjTab('calls', () => '📞 ' + L('المكالمات', 'Calls'), async (el, code) => { el.innerHTML = `<div style="margin-bottom:8px"><button class="btn ghost sm" id="pc-new">+ ${L('ملاحظة مكالمة', 'Call note')}</button></div><div id="pc-g"></div>`;
  callGrid($('#pc-g', el), await callRows(code));
  $('#pc-new', el).onclick = async () => { const v = await prompt2(L('رقم التليفون', 'Phone number'), ''); if (v) callNote({ number: v, project_no: code }, () => go(S.page)); }; });
NOTICE_GO.call_missed = () => 'comm_dir';

// follow-ups that are due show in my inbox
{ const base = inboxCounts; inboxCounts = async function () { const out = await base();
    try { const fu = await fetchAll(() => S.sb.from('call_logs').select('id,contact_name,number,project_no,follow_up,note').eq('by_user', S.user?.id).eq('follow_done', false).lte('follow_up', today()));
      fu.forEach(r => out.items.push(['comm', r.project_no, `📞 ${L('متابعة مكالمة', 'Call follow-up')}: ${r.contact_name || r.number || ''}${r.note ? ' — ' + r.note.slice(0, 60) : ''}`, 'callfu', r.id]));
      out.comm = out.items.filter(i => i[0] === 'comm').length; } catch (e) { /* call_logs not there yet */ }
    return out; };
  const ob = openByCode; openByCode = async function (it) { if (it[3] === 'callfu') return go('comm_log'); return ob(it); }; }

// start listening for calls once signed in
{ const iv = setInterval(() => { if (S.user?.id && S.sb && S.profile) { clearInterval(iv); callInit().catch(e => console.warn('call init', e)); } }, 1000); }
