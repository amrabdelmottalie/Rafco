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
const CALL = { ch: null, peers: {}, pc: null, local: null, screen: null, peer: null, peerName: '', id: null, video: false, state: 'idle', polite: false, making: false, ignore: false, t0: 0, ringT: null, tone: null, iceQ: [] };
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
async function callInit() {
  if (!S.user?.id || CALL.ch || ME().role === 'pending') return;
  try { const t = (await S.sb.from('app_settings').select('value').eq('key', 'turn').maybeSingle()).data?.value; if (t) ICE.iceServers.push(...[].concat(typeof t === 'string' ? JSON.parse(t) : t)); } catch (e) { /* no TURN set */ }
  CALL.ch = S.sb.channel('call-' + S.user.id, { config: { broadcast: { self: false } } }).on('broadcast', { event: 'sig' }, ({ payload }) => callSig(payload).catch(e => console.warn('call', e))).subscribe();
  const beat = () => S.sb.rpc('touch_seen').then(() => {}, () => {}); beat(); setInterval(beat, 60000);
}
async function peerCh(uid) {
  if (CALL.peers[uid]) return CALL.peers[uid];
  const ch = S.sb.channel('call-' + uid, { config: { broadcast: { self: false } } });
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error(L('مش قادر أوصل للسيرفر', 'Cannot reach the server'))), 8000); ch.subscribe(st => { if (st === 'SUBSCRIBED') { clearTimeout(t); res(); } }); });
  return (CALL.peers[uid] = ch);
}
async function callSend(uid, msg) { const ch = await peerCh(uid); return ch.send({ type: 'broadcast', event: 'sig', payload: { ...msg, to: uid, from: S.user.id, fromName: myName(), callId: msg.callId || CALL.id } }); }

function ringTone(on) {
  if (!on) { if (CALL.tone) { clearInterval(CALL.tone.iv); try { CALL.tone.ctx.close(); } catch (e) { /* */ } CALL.tone = null; } return; }
  if (CALL.tone) return; try { const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const beep = () => { [440, 480].forEach(f => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.value = 0.08; o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 1.2); }); };
    beep(); CALL.tone = { ctx, iv: setInterval(beep, 3000) }; } catch (e) { /* no audio */ }
}
function callUI(mode) {
  let ov = $('#call-ov'); if (!ov) { ov = document.createElement('div'); ov.id = 'call-ov'; document.body.appendChild(ov); }
  const ini = (CALL.peerName || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('');
  if (mode === 'incoming') ov.innerHTML = `<div class="co-card"><div class="co-av">${esc(ini)}</div><b>${esc(CALL.peerName)}</b><div class="muted">${CALL.video ? L('مكالمة فيديو', 'Video call') : L('مكالمة صوت', 'Voice call')} — ${L('بيتصل بيك', 'is calling you')}</div>
      <div class="co-btns"><button class="btn green" id="co-acc">📞 ${L('رد', 'Answer')}</button>${CALL.video ? `<button class="btn ghost" id="co-acc-a">🎙 ${L('رد صوت بس', 'Voice only')}</button>` : ''}<button class="btn red" id="co-dec">✖ ${L('رفض', 'Decline')}</button></div></div>`;
  else ov.innerHTML = `<div class="co-call"><video id="co-rv" autoplay playsinline></video><div class="co-av big" id="co-rav">${esc(ini)}</div><video id="co-lv" autoplay playsinline muted></video>
      <div class="co-top"><b>${esc(CALL.peerName)}</b> <span id="co-st" class="muted">${mode === 'calling' ? L('بيرن…', 'Ringing…') : L('بيوصل…', 'Connecting…')}</span> <span id="co-tm" class="num"></span></div>
      <div class="co-bar"><button class="btn ghost" id="co-mic" title="${L('الميكروفون', 'Microphone')}">🎙</button><button class="btn ghost" id="co-cam" title="${L('الكاميرا', 'Camera')}">📷</button>
        <button class="btn ghost" id="co-scr" title="${L('مشاركة الشاشة', 'Share screen')}">🖥</button><button class="btn red" id="co-end">☎ ${L('إنهاء', 'End')}</button></div></div>`;
  const b = id => $('#' + id, ov);
  if (mode === 'incoming') { b('co-acc').onclick = () => callAccept(CALL.video); if (b('co-acc-a')) b('co-acc-a').onclick = () => callAccept(false); b('co-dec').onclick = () => { callSend(CALL.peer, { t: 'decline' }); callEnd('declined', true); }; return; }
  b('co-end').onclick = () => { callSend(CALL.peer, { t: CALL.state === 'calling' ? 'cancel' : 'end' }).catch(() => {}); callEnd(CALL.state === 'calling' ? 'cancelled' : 'answered', true); };
  b('co-mic').onclick = e => { const t = CALL.local?.getAudioTracks()[0]; if (!t) return; t.enabled = !t.enabled; e.currentTarget.classList.toggle('off', !t.enabled); };
  b('co-cam').onclick = async e => { const t = CALL.local?.getVideoTracks()[0];
    if (t) { t.enabled = !t.enabled; e.currentTarget.classList.toggle('off', !t.enabled); return; }
    try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); const vt = s.getVideoTracks()[0]; CALL.local.addTrack(vt); CALL.pc?.addTrack(vt, CALL.local); $('#co-lv').srcObject = CALL.local; } catch (x) { toast(L('مش قادر أفتح الكاميرا', 'Cannot open the camera'), true); } };
  b('co-scr').onclick = async () => { if (!CALL.pc) return; if (CALL.screen) return scrStop();
    try { CALL.screen = await navigator.mediaDevices.getDisplayMedia({ video: true }); } catch (x) { return toast(isDesktopApp() ? L('مشاركة الشاشة شغالة من نسخة المتصفح، مش من برنامج الكمبيوتر', 'Screen sharing works from the browser version, not the desktop app') : L('ما اتشاركتش الشاشة', 'Screen not shared'), true); }
    const st = CALL.screen.getVideoTracks()[0], snd = CALL.pc.getSenders().find(s => s.track?.kind === 'video');
    if (snd) await snd.replaceTrack(st); else CALL.pc.addTrack(st, CALL.screen); st.onended = scrStop; $('#co-scr').classList.add('on'); };
  const lv = $('#co-lv', ov); if (CALL.local) lv.srcObject = CALL.local;
}
async function scrStop() { if (!CALL.screen) return; const cam = CALL.local?.getVideoTracks()[0], snd = CALL.pc?.getSenders().find(s => s.track?.kind === 'video');
  CALL.screen.getTracks().forEach(t => t.stop()); CALL.screen = null; if (snd) await snd.replaceTrack(cam || null).catch(() => {}); $('#co-scr')?.classList.remove('on'); }
async function getMedia(video) {
  try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false }); }
  catch (e) { if (video) { toast(L('الكاميرا مش متاحة — هتكمل صوت بس', 'No camera — continuing with voice only'), true); return getMedia(false); }
    throw new Error(L('محتاج تسمح للبرنامج يستخدم الميكروفون', 'Allow the program to use the microphone')); }
}
function makePC() {
  const pc = new RTCPeerConnection(ICE); CALL.pc = pc; CALL.iceQ = [];
  pc.onicecandidate = e => { if (e.candidate) callSend(CALL.peer, { t: 'ice', c: e.candidate.toJSON() }).catch(() => {}); };
  pc.ontrack = e => { const rv = $('#co-rv'); if (!rv) return; rv.srcObject = e.streams[0] || new MediaStream([e.track]); const hasV = () => rv.srcObject.getVideoTracks().some(t => t.readyState === 'live');
    $('#co-rav')?.classList.toggle('hide', hasV()); e.track.onunmute = () => $('#co-rav')?.classList.toggle('hide', hasV()); };
  pc.onnegotiationneeded = async () => { try { CALL.making = true; await pc.setLocalDescription(); await callSend(CALL.peer, { t: 'sdp', d: pc.localDescription.toJSON() }); } catch (e) { console.warn(e); } finally { CALL.making = false; } };
  pc.onconnectionstatechange = () => { const s = pc.connectionState;
    if (s === 'connected' && !CALL.t0) { CALL.t0 = Date.now(); const st = $('#co-st'); if (st) st.textContent = ''; CALL.tick = setInterval(() => { const x = Math.floor((Date.now() - CALL.t0) / 1000), el = $('#co-tm'); if (el) el.textContent = `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; }, 1000); }
    if (s === 'failed') { toast(L('الاتصال ما نجحش — غالباً شبكة أحد الطرفين بتمنع المكالمات المباشرة', 'The call could not connect — one of the networks blocks direct calls'), true); callSend(CALL.peer, { t: 'end' }).catch(() => {}); callEnd('failed', true); } };
  CALL.local.getTracks().forEach(t => pc.addTrack(t, CALL.local));
  return pc;
}
async function callStart(uid, name, video) {
  if (CALL.state !== 'idle') return toast(L('انت في مكالمة دلوقتي', 'You are already in a call'), true);
  if (!window.RTCPeerConnection || !navigator.mediaDevices) return toast(L('الجهاز ده ما بيدعمش المكالمات', 'This device does not support calls'), true);
  Object.assign(CALL, { peer: uid, peerName: name, video, id: 'c' + Date.now() + Math.random().toString(36).slice(2, 7), state: 'calling', polite: false, t0: 0 });
  try { CALL.local = await getMedia(video); } catch (e) { CALL.state = 'idle'; return toast(e.message, true); }
  callUI('calling');
  try { await callSend(uid, { t: 'ring', video }); } catch (e) { toast(e.message, true); return callEnd('failed', false); }
  CALL.ringT = setTimeout(() => { if (CALL.state !== 'calling') return; callSend(uid, { t: 'cancel' }).catch(() => {});
    notify('user:' + uid, `📞 ${L('مكالمة فايتة من', 'Missed call from')} ${myName()}`, { kind: 'call_missed', ref: S.user.id }); toast(L('مردّش', 'No answer'), true); callEnd('no_answer', true); }, 40000);
}
async function callAccept(video) {
  ringTone(false); clearTimeout(CALL.ringT);
  try { CALL.local = await getMedia(video); } catch (e) { toast(e.message, true); callSend(CALL.peer, { t: 'decline' }).catch(() => {}); return callEnd('declined', false); }
  CALL.state = 'connecting'; CALL.polite = true; callUI('connected'); makePC(); await callSend(CALL.peer, { t: 'accept' });
}
async function callSig(m) {
  if (!m || m.to !== S.user?.id) return;
  if (m.t === 'ring') { if (CALL.state !== 'idle') return callSend(m.from, { t: 'busy', callId: m.callId });
    Object.assign(CALL, { peer: m.from, peerName: m.fromName || '', video: !!m.video, id: m.callId, state: 'ringing', t0: 0 }); callUI('incoming'); ringTone(true);
    try { if (document.hidden && window.Notification && Notification.permission === 'granted') new Notification('📞 ' + (m.fromName || ''), { body: L('بيتصل بيك على RAFCO', 'is calling you on RAFCO') }); } catch (e) { /* */ }
    CALL.ringT = setTimeout(() => { if (CALL.state === 'ringing') callEnd('missed', false); }, 45000); return; }
  if (m.callId !== CALL.id || m.from !== CALL.peer) return;
  if (m.t === 'cancel') { if (CALL.state === 'ringing') { toast(`📞 ${L('مكالمة فايتة من', 'Missed call from')} ${m.fromName || ''}`, true); callEnd('missed', false); } return; }
  if (m.t === 'busy') { toast(L('مشغول في مكالمة تانية', 'Busy on another call'), true); return callEnd('busy', true); }
  if (m.t === 'decline') { toast(L('رفض المكالمة', 'Declined the call'), true); return callEnd('declined', true); }
  if (m.t === 'end') { toast(L('المكالمة خلصت', 'Call ended')); return callEnd('answered', CALL.polite === false); }
  if (m.t === 'accept' && CALL.state === 'calling') { clearTimeout(CALL.ringT); CALL.state = 'connecting'; const st = $('#co-st'); if (st) st.textContent = L('بيوصل…', 'Connecting…'); makePC(); return; }
  const pc = CALL.pc; if (!pc) return;
  if (m.t === 'sdp') { const d = m.d, collision = d.type === 'offer' && (CALL.making || pc.signalingState !== 'stable'); CALL.ignore = !CALL.polite && collision; if (CALL.ignore) return;
    await pc.setRemoteDescription(d); for (const c of CALL.iceQ.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    if (d.type === 'offer') { await pc.setLocalDescription(); await callSend(CALL.peer, { t: 'sdp', d: pc.localDescription.toJSON() }); } return; }
  if (m.t === 'ice') { if (!pc.remoteDescription) { CALL.iceQ.push(m.c); return; } try { await pc.addIceCandidate(m.c); } catch (e) { if (!CALL.ignore) console.warn(e); } }
}
function callEnd(result, iLog) {
  const dur = CALL.t0 ? Math.round((Date.now() - CALL.t0) / 1000) : 0, peer = CALL.peerName;
  ringTone(false); clearTimeout(CALL.ringT); clearInterval(CALL.tick);
  try { CALL.pc?.close(); } catch (e) { /* */ } [CALL.local, CALL.screen].forEach(s => s?.getTracks().forEach(t => t.stop()));
  Object.assign(CALL, { pc: null, local: null, screen: null, state: 'idle', t0: 0, iceQ: [], making: false, ignore: false });
  $('#call-ov')?.remove();
  if (iLog) S.sb.from('call_logs').insert({ source: 'internal', direction: 'internal', by_user: S.user?.id, by_name: myName(), contact_name: peer, duration_s: dur || null, result }).then(() => {}, () => {});
}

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
{ let tries = 0; const iv = setInterval(() => { if (S.user?.id && S.sb && S.profile) { clearInterval(iv); callInit().catch(e => console.warn('call init', e)); } else if (++tries > 600) clearInterval(iv); }, 1000); }
