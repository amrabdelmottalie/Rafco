/* RAFCO ERP 2.37 — N108: calls that always reach the other side
   1. the incoming-call channel is watched and opened again when it drops (sleep, network, server restart)
   2. the called device answers "ringing" (ack); the caller sends the ring again until it does; the answer ("join") is sent again until the connection starts
   3. a Windows / phone notification for an incoming call when the program is in the background; clicking it brings the program up
   4. a failed connection is restarted once (ICE restart) before giving up
   5. Settings (CEO): the TURN server that carries calls between different networks (office PC ↔ phone on 4G) */
'use strict';

// ---------- 1. watchdog on my incoming-call channel ----------
// 3.2.1: a phone that was locked comes back with a connection that looks alive and carries nothing. The channel is asked first (the server answers "ok");
// no answer = the whole connection is closed and opened again. Before, such a phone could miss every call for up to a minute.
function callChOpen() {
  const old = CALL.ch; try { if (old) S.sb.removeChannel(old); } catch (e) { /* */ }
  const ch = CALL.ch = S.sb.channel('call-' + S.user.id, { config: { broadcast: { self: false, ack: true } } })
    .on('broadcast', { event: 'sig' }, ({ payload }) => callSig(payload).catch(e => console.warn('call', e)));
  ch.subscribe(st => { if (CALL.ch !== ch) return;   // the word of a channel already replaced does not count
    CALL.chSt = st; if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(st) && !CALL.chFixT) CALL.chFixT = setTimeout(() => { CALL.chFixT = null; if (CALL.ch === ch && ch.state !== 'joined') callChCheck(true); }, 3000); });
}
function callChCheck(force) {
  if (!S.user?.id || !CALL.ch || ME()?.role === 'pending') return;
  const st = CALL.ch.state;   // joined | joining | closed | errored | leaving
  if (force || st === 'closed' || st === 'errored' || (st !== 'joined' && st !== 'joining')) { console.info('call channel →', st, '— reopening'); callChOpen(); }
  // channels to the other people (cached) are thrown away when they are not joined any more
  for (const [uid, ch] of Object.entries(CALL_CH)) if (ch.state !== 'joined' && ch.state !== 'joining') { try { S.sb.removeChannel(ch); } catch (e) { /* */ } delete CALL_CH[uid]; }
}
const callAlive = async () => { const ch = CALL.ch; if (ch?.state !== 'joined') return false;
  return await Promise.race([ch.send({ type: 'broadcast', event: 'sig', payload: { t: 'probe' } }).catch(() => 'error'), new Promise(r => setTimeout(r, 2000, 'late'))]) === 'ok'; };
async function callWake() {
  if (!S.user?.id || !CALL.ch || ME()?.role === 'pending' || CALL.waking) return; CALL.waking = true;
  try { if (await callAlive()) return;
    const rt = S.sb.realtime, rest = S.sb.getChannels().filter(c => c !== CALL.ch && !Object.values(CALL_CH).includes(c));
    console.info('call: the connection is dead — opening it again');
    await Promise.race([Promise.resolve(rt.disconnect()).catch(() => {}), new Promise(r => setTimeout(r, 3000))]);
    for (const c of rest) if (c.state === 'joined') try { c.channelAdapter.getChannel().trigger('phx_error'); } catch (e) { /* the notices come back by themselves with the next heartbeat */ }
    for (const uid of Object.keys(CALL_CH)) { try { S.sb.removeChannel(CALL_CH[uid]); } catch (e) { /* */ } delete CALL_CH[uid]; }
    rt.connect(); callChOpen(); return true;
  } finally { CALL.waking = false; } }
setInterval(() => callChCheck(false), 30000);
window.addEventListener('online', () => setTimeout(callWake, 1000));
document.addEventListener('visibilitychange', () => { if (!document.hidden) callWake(); });
window.addEventListener('pageshow', e => { if (e.persisted) callWake(); });
window.addEventListener('focus', () => callChCheck(false));
// after a long sleep the timers stop: a jump in the clock means the computer woke up
{ let last = Date.now(); setInterval(() => { const now = Date.now(); if (now - last > 25000) callWake(); last = now; }, 5000); }

// two signals to the same person at once wait for the same channel
{ const base = peerCh, soon = {}; peerCh = async function (uid) {
    if (soon[uid]) return soon[uid];
    const ch = CALL_CH[uid]; if (ch && ch.state !== 'joined') { try { S.sb.removeChannel(ch); } catch (e) { /* */ } delete CALL_CH[uid]; }
    if (CALL_CH[uid]) return CALL_CH[uid];
    soon[uid] = base(uid); try { return await soon[uid]; } finally { delete soon[uid]; } }; }

// ---------- 2. ring ack + resend ----------
// the notice on a phone whose program is closed (64_call_push.sql, push-send, sw.js). Without them nothing happens and the call goes on as usual
const callPush = (uid, id, what) => { S.sb.rpc('call_push', { p_to: uid, p_call: id, p_what: what }).then(() => {}, () => {}); };
{ const base = peerDrop; peerDrop = function (uid, why) { const P = CALL.peers[uid]; if (why === 'no_answer' && P) callPush(uid, CALL.id, 'missed'); return base(uid); }; }
{ const base = callHangup; callHangup = function () { for (const [uid, P] of Object.entries(CALL.peers)) if (P.state === 'ringing') callPush(uid, CALL.id, 'missed'); return base(); }; }
{ const base = callEnd; callEnd = function (...a) { if (CALL.id) { CALL.over = [CALL.id, ...(CALL.over || [])].slice(0, 20); callNoticeOff(); } return base(...a); }; }
{ const base = callSig; callSig = async function (m) {
    if (m && m.t === 'ring' && CALL.over?.includes(m.callId)) return;   // a late ring of a call that ended here
    // two people call each other in the same moment: the call of the smaller id stands and the other side joins it, instead of "busy" on both
    if (m && m.to === S.user?.id && m.t === 'ring' && CALL.state === 'calling' && m.callId !== CALL.id) {
      if (!CALL.local) return;   // the microphone is still opening: the ring comes again
      if (CALL.peers[m.from]?.state === 'ringing' && Object.keys(CALL.peers).length === 1) {
        if (String(S.user.id) < String(m.from)) return;
        ringTone(false); CALL.id = m.callId; CALL.state = 'in'; CALL.peers[m.from].state = 'connecting'; peerPC(m.from); callDraw(); return callSend(m.from, { t: 'join' }).catch(() => {}); } }
    if (m && m.to === S.user?.id && m.t === 'ring' && (CALL.state === 'idle' || m.callId === CALL.id)) callSend(m.from, { t: 'ringack', callId: m.callId }).catch(() => {});
    if (m && m.to === S.user?.id && m.t === 'ringack') { const P = CALL.peers[m.from]; if (P && m.callId === CALL.id && !P.acked) { P.acked = true; callDraw(); } return; }
    return base(m); }; }
// 3.2.1: the ring is sent for as long as it rings, even after one device answered "ringing": a phone that is opened in the middle of the call rings too
{ const base = callInvite; callInvite = async function (uid, name) {
    const back = callWake();   // the caller's own connection may be the dead one
    await base(uid, name);
    const id = CALL.id; back.then(on => { const P = CALL.peers[uid]; if (on && P?.state === 'ringing' && !P.acked && CALL.id === id) callSend(uid, { t: 'ring', v: 2, video: CALL.video, members: callMembers() }).catch(() => {}); }, () => {});
    for (let i = 0; ; i++) {
      const P = CALL.peers[uid]; if (!P || P.state !== 'ringing' || CALL.id !== id) return;
      if (i % 5 === 0) callPush(uid, id, 'ring');   // the phone notice, every 10 seconds
      await new Promise(r => setTimeout(r, 2000));
      if (CALL.peers[uid] !== P || P.state !== 'ringing' || CALL.id !== id) return;
      if (i % 4 === 1 && !P.acked) { CALL_CH[uid] && (() => { try { S.sb.removeChannel(CALL_CH[uid]); } catch (e) { /* */ } delete CALL_CH[uid]; })(); }   // a stale channel: open a new one
      await callSend(uid, { t: 'ring', v: 2, video: CALL.video, members: callMembers() }).catch(() => {});
    }
  }; }
{ const base = callAccept; callAccept = async function (video) {
    await base(video);
    const id = CALL.id;
    for (let i = 0; i < 4; i++) {
      await new Promise(r => setTimeout(r, 3000));
      if (CALL.id !== id || CALL.state === 'idle') return;
      const wait = Object.entries(CALL.peers).filter(([, p]) => p.state !== 'connected' && !(p.pc && ['connected', 'connecting'].includes(p.pc.connectionState)) && !p.pc?.remoteDescription);
      if (!wait.length) return;
      for (const [uid, p] of wait) { await callSend(uid, { t: 'join' }).catch(() => {}); if (p.pc?.localDescription) await callSend(uid, { t: 'sdp', d: p.pc.localDescription.toJSON() }).catch(() => {}); }
    }
  }; }

// pressing "call" while that same person is ringing here is an answer
{ const base = callStart; callStart = async function (uid, name, video) { return CALL.state === 'ringing' && CALL.from === uid ? callAccept(video) : base(uid, name, video); }; }

// ---------- 3. notification + bring the program up ----------
document.addEventListener('pointerdown', () => { try { if (window.Notification && Notification.permission === 'default' && S.user?.id) Notification.requestPermission().catch?.(() => {}); } catch (e) { /* */ } }, { once: true, capture: true });
let CALL_BLINK = null;
const callSW = async () => { try { return (await navigator.serviceWorker?.getRegistration('./')) || null; } catch (e) { return null; } };
async function callNoticeSW() { const r = await callSW(); if (!r?.active || CALL.state !== 'ringing') return;
  r.showNotification('📞 ' + (CALL.fromName || 'RAFCO'), { body: L('بيتصل بيك — دوس هنا للرد', 'is calling you — click to answer'), icon: 'icon-192.png', tag: 'call', renotify: true, requireInteraction: true, vibrate: [500, 250, 500, 250, 500], data: { url: './' } }).catch(() => {}); }
async function callNoticeOff() { try { for (const n of await (await callSW())?.getNotifications({ tag: 'call' }) || []) if (n.data?.what !== 'missed') n.close(); } catch (e) { /* */ } }
{ const base = callUI; callUI = function (mode, ...a) {
    const r = base(mode, ...a);
    if (mode === 'incoming') {
      try { if (window.Notification && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
        const n = new Notification('📞 ' + (CALL.fromName || 'RAFCO'), { body: L('بيتصل بيك — دوس هنا للرد', 'is calling you — click to answer'), requireInteraction: true, tag: 'rafco-call' });
        n.onclick = () => { try { window.focus(); } catch (e) { /* */ } n.close(); }; CALL.notif = n; } }
      catch (e) { callNoticeSW(); }   // phones refuse new Notification(): only the service worker may show one
      try { window.focus(); } catch (e) { /* */ }
      const t0 = document.title; clearInterval(CALL_BLINK); let on = false;
      CALL_BLINK = setInterval(() => { if (CALL.state !== 'ringing') { clearInterval(CALL_BLINK); document.title = t0; try { CALL.notif?.close(); } catch (e) { /* */ } return; } on = !on; document.title = on ? '📞 ' + (CALL.fromName || '') : t0; }, 900);
    }
    return r; }; }

// ---------- 4. ICE restart once before giving up ----------
{ const base = peerPC; peerPC = function (uid) {
    const pc = base(uid); if (!pc || pc._r39) return pc; pc._r39 = true;
    const P = CALL.peers[uid], h = pc.onconnectionstatechange;
    pc.onconnectionstatechange = ev => {
      if (pc.connectionState === 'failed' && P && !P.restarted && typeof pc.restartIce === 'function') {
        P.restarted = true; console.info('call: ICE restart', uid);
        try { pc.restartIce(); } catch (e) { return h?.(ev); }
        const st = $('#co-st'); if (st && !CALL.t0) st.textContent = L('بيعيد الاتصال…', 'Reconnecting…');
        setTimeout(() => { if (pc.connectionState !== 'connected' && CALL.peers[uid]?.pc === pc) h?.(ev); }, 12000);
        return;
      }
      return h?.(ev);
    };
    return pc; }; }

// ---------- 5. Settings: TURN server ----------
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return;
    const { data } = await S.sb.from('app_settings').select('value').eq('key', 'turn').maybeSingle();
    let t = data?.value; try { if (typeof t === 'string') t = JSON.parse(t); } catch (e) { t = null; }
    const T = [].concat(t || [])[0] || {};
    $('#page').insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">📞 ${L('سيرفر المكالمات (TURN)', 'Call relay server (TURN)')}</h3>
      <p class="muted">${L('بيوصّل صوت وصورة المكالمات لما الطرفين على شبكات مختلفة (كمبيوتر المكتب ↔ موبايل على 4G). من غيره المكالمة ساعات بتعلق. البيانات من حساب خدمة TURN — اكتبها بنفسك.', 'Carries call audio / video when the two sides are on different networks (office PC ↔ phone on 4G). Without it calls sometimes hang. The data comes from your TURN service account — type it yourself.')}</p>
      <div class="form-grid"><div class="field span2"><label>${L('عناوين السيرفر (كل واحد في سطر)', 'Server URLs (one per line)')}</label><textarea id="tn-u" class="ltr" rows="3" placeholder="turn:global.relay.metered.ca:80&#10;turns:global.relay.metered.ca:443?transport=tcp">${esc([].concat(T.urls || []).join('\n'))}</textarea></div>
      <div class="field"><label>Username</label><input id="tn-n" class="ltr" value="${esc(T.username || '')}" autocomplete="off"></div>
      <div class="field"><label>Credential</label><input id="tn-c" class="ltr" type="password" value="${T.credential ? '••••••••' : ''}" autocomplete="new-password"></div></div>
      <div style="display:flex;gap:8px"><button class="btn green" id="tn-ok">${L('حفظ', 'Save')}</button>${t ? `<button class="btn ghost" id="tn-x">${L('شيل', 'Remove')}</button>` : ''}<span class="muted" id="tn-st">${t ? '✔ ' + L('متضاف', 'set') : L('مش متضاف', 'not set')}</span></div></div>`);
    $('#tn-ok').onclick = async () => {
      const urls = $('#tn-u').value.split(/\s*\n\s*/).map(x => x.trim()).filter(Boolean);
      if (!urls.length || urls.some(u => !/^turns?:/i.test(u))) return toast(L('العنوان لازم يبدأ بـ turn: أو turns:', 'Each URL must start with turn: or turns:'), true);
      const c = $('#tn-c').value, cred = c === '••••••••' ? T.credential : c;
      const v = [{ urls, username: $('#tn-n').value.trim(), credential: cred || '' }];
      const { error } = await S.sb.from('app_settings').upsert({ key: 'turn', value: v }); if (error) return fail(error);
      toast(L('اتحفظ ✔ — بيشتغل من أول ما البرنامج يتفتح من جديد', 'Saved ✔ — used from the next start of the program'));
      ICE.iceServers = ICE.iceServers.filter(s => !/^turns?:/i.test([].concat(s.urls)[0] || '')).concat(v); $('#tn-st').textContent = '✔ ' + L('متضاف', 'set'); };
    $('#tn-x') && ($('#tn-x').onclick = async () => { if (!(await confirmBox(L('تشيل سيرفر المكالمات؟', 'Remove the call relay server?')))) return;
      const { error } = await S.sb.from('app_settings').delete().eq('key', 'turn'); if (error) return fail(error); toast(L('اتشال', 'Removed')); go('settings'); });
  }; }

// ---------- 6. ringing on this phone while the program is closed ----------
// the switch itself (pnBox, pnCan, pnOn) is in tekla_questions.js: one switch for calls and for the station's questions
const callPnAsk = async () => { try { return pnCan() && matchMedia('(pointer: coarse)').matches && Notification.permission !== 'denied' && !(localStorage.getItem(PN_ME) === S.user.id && Notification.permission === 'granted' && (await (await pnReg())?.pushManager.getSubscription())); } catch (e) { return false; } };
{ const base = pageCommDir; pageCommDir = async function (...a) { const r = await base(...a); const g = $('#cd-g'); if (g && typeof pnBox === 'function') { const d = document.createElement('div'); d.className = 'card'; d.id = 'cd-push'; g.before(d); pnBox(d).catch(e => console.warn('push', e)); } return r; }; }
async function callAskOnce() {
  const K = 'call_push_later'; if (Number(localStorage.getItem(K) || 0) > Date.now() || !(await callPnAsk()) || $('#call-ask')) return;
  const { data, error } = await S.sb.functions.invoke('push-send', { method: 'GET' }).catch(e => ({ error: e })); if (error || !data?.key) return;   // the server is not ready: do not offer what will not work
  const b = document.createElement('div'); b.id = 'call-ask'; b.innerHTML = `<span>📞 ${L('خلي الموبايل يرن لما زميلك يكلمك والبرنامج مقفول', 'Let this phone ring when a colleague calls and the program is closed')}</span> <button class="btn green sm" id="ck-y">${L('فعّل', 'Turn on')}</button> <button class="btn ghost sm" id="ck-n">${L('بعدين', 'Later')}</button>`;
  document.body.appendChild(b); const off = d => { localStorage.setItem(K, String(Date.now() + d * 864e5)); b.remove(); };
  $('#ck-n', b).onclick = () => off(3);
  $('#ck-y', b).onclick = async e => { e.currentTarget.disabled = true; try { if (await pnOn()) { toast(L('تمام، الموبايل هيرن ✔', 'Done, this phone will ring ✔')); b.remove(); } else off(3); } catch (x) { fail(x); off(1); } };
}
{ const base = startInbox; startInbox = function () { base(); setTimeout(() => callAskOnce().catch(() => {}), 6000); }; }
{ const st = document.createElement('style'); st.textContent = '#call-ask{position:fixed;bottom:calc(12px + env(safe-area-inset-bottom));inset-inline:12px;z-index:60;background:#fff;color:#0f172a;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 6px 24px #0003;padding:10px 12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}#call-ask span{flex:1 1 180px}#call-ov .co-hush{margin:10px 0;padding:8px 10px;border-radius:8px;background:#fef3c7;color:#92400e;font-weight:600}'; document.head.appendChild(st); }
