/* RAFCO ERP — shows a notice on the phone or the browser while the program is closed, and opens the right place when it is pressed.
   It keeps no copy of the program and touches no request, so a new version arrives as before. Registered by tekla_questions.js, only when a person turns the notices on. */
'use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch (x) { /* a notice without words */ }
  if (/^call(-|$)/.test(m.tag || '')) return e.waitUntil(callNotice(m));
  e.waitUntil(self.registration.showNotification(m.title || 'RAFCO ERP', { body: m.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: m.tag || 'rafco', renotify: true, dir: 'auto', data: { url: m.url || './' } }));
});
// a call from a colleague: comes again every few seconds while it rings, one notice in the same place. When the program is in front of the person it rings by itself
async function callNotice(m) {
  const missed = m.tag === 'call-missed', seen = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).some(w => w.visibilityState === 'visible');
  return self.registration.showNotification(m.title || 'RAFCO ERP', { body: m.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'call', renotify: !missed && !seen, silent: missed || seen, dir: 'auto',
    ...(missed || seen ? {} : { vibrate: [500, 250, 500, 250, 500, 250, 500], requireInteraction: true }), data: { url: m.url || './', what: missed ? 'missed' : 'ring' } });
}
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const to = new URL(e.notification.data?.url || './', self.registration.scope);
  if (!to.href.startsWith(self.registration.scope)) return;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async all => {
    const c = all.find(w => w.url.startsWith(self.registration.scope));
    if (!c) return self.clients.openWindow(to.href);
    try { await c.focus(); } catch (x) { /* the window stays where it is */ }
    c.postMessage({ rafco: 'open', url: to.href });
  }));
});
