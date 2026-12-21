/* RAFCO ERP 2.37 — N108: calls that always reach the other side
   1. the incoming-call channel is watched and opened again when it drops (sleep, network, server restart)
   2. the called device answers "ringing" (ack); the caller sends the ring again until it does; the answer ("join") is sent again until the connection starts
   3. a Windows / phone notification for an incoming call when the program is in the background; clicking it brings the program up
   4. a failed connection is restarted once (ICE restart) before giving up
   5. Settings (CEO): the TURN server that carries calls between different networks (office PC ↔ phone on 4G) */
'use strict';

// ---------- 1. watchdog on my incoming-call channel ----------
function callChOpen() {
  try { if (CALL.ch) S.sb.removeChannel(CALL.ch); } catch (e) { /* */ }
  CALL.ch = S.sb.channel('call-' + S.user.id, { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'sig' }, ({ payload }) => callSig(payload).catch(e => console.warn('call', e)))
    .subscribe(st => { CALL.chSt = st; if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(st) && !CALL.chFixT) CALL.chFixT = setTimeout(() => { CALL.chFixT = null; callChCheck(true); }, 3000); });
}
function callChCheck(force) {
  if (!S.user?.id || !CALL.ch || ME()?.role === 'pending') return;
  const st = CALL.ch.state;   // joined | joining | closed | errored | leaving
  if (force || st === 'closed' || st === 'errored' || (st !== 'joined' && st !== 'joining')) { console.info('call channel →', st, '— reopening'); callChOpen(); }
  // channels to the other people (cached) are thrown away when they are not joined any more
  for (const [uid, ch] of Object.entries(CALL_CH)) if (ch.state !== 'joined' && ch.state !== 'joining') { try { S.sb.removeChannel(ch); } catch (e) { /* */ } delete CALL_CH[uid]; }
}
setInterval(() => callChCheck(false), 30000);
window.addEventListener('online', () => setTimeout(() => callChCheck(true), 1500));
document.addEventListener('visibilitychange', () => { if (!document.hidden) callChCheck(false); });
window.addEventListener('focus', () => callChCheck(false));
// after a long sleep the timers stop: a jump in the clock means the computer woke up
{ let last = Date.now(); setInterval(() => { const now = Date.now(); if (now - last > 60000) callChCheck(true); last = now; }, 10000); }

{ const base = peerCh; peerCh = async function (uid) {
    const ch = CALL_CH[uid]; if (ch && ch.state !== 'joined') { try { S.sb.removeChannel(ch); } catch (e) { /* */ } delete CALL_CH[uid]; }
    return base(uid); }; }

// ---------- 2. ring ack + resend ----------
{ const base = callSig; callSig = async function (m) {
    if (m && m.to === S.user?.id && m.t === 'ring' && (CALL.state === 'idle' || m.callId === CALL.id)) callSend(m.from, { t: 'ringack', callId: m.callId }).catch(() => {});
    if (m && m.to === S.user?.id && m.t === 'ringack') { const P = CALL.peers[m.from]; if (P && m.callId === CALL.id) P.acked = true; return; }
    return base(m); }; }
{ const base = callInvite; callInvite = async function (uid, name) {
    await base(uid, name);
    const id = CALL.id;
    for (let i = 0; i < 4; i++) {
      await new Promise(r => setTimeout(r, 3000));
      const P = CALL.peers[uid]; if (!P || P.acked || P.state !== 'ringing' || CALL.id !== id) return;
      if (i === 1) { CALL_CH[uid] && (() => { try { S.sb.removeChannel(CALL_CH[uid]); } catch (e) { /* */ } delete CALL_CH[uid]; })(); }   // a stale channel: open a new one
      await callSend(uid, { t: 'ring', video: CALL.video, members: callMembers() }).catch(() => {});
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
      for (const [uid] of wait) await callSend(uid, { t: 'join' }).catch(() => {});
    }
  }; }

// ---------- 3. notification + bring the program up ----------
document.addEventListener('pointerdown', () => { try { if (window.Notification && Notification.permission === 'default' && S.user?.id) Notification.requestPermission().catch?.(() => {}); } catch (e) { /* */ } }, { once: true, capture: true });
let CALL_BLINK = null;
{ const base = callUI; callUI = function (mode, ...a) {
    const r = base(mode, ...a);
    if (mode === 'incoming') {
      try { if (window.Notification && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
        const n = new Notification('📞 ' + (CALL.fromName || 'RAFCO'), { body: L('بيتصل بيك — دوس هنا للرد', 'is calling you — click to answer'), requireInteraction: true, tag: 'rafco-call' });
        n.onclick = () => { try { window.focus(); } catch (e) { /* */ } n.close(); }; CALL.notif = n; } } catch (e) { /* */ }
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
