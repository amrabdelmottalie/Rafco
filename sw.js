/* RAFCO ERP — shows a notice on the phone or the browser while the program is closed, and opens the right place when it is pressed.
   It keeps no copy of the program and touches no request, so a new version arrives as before. Registered by tekla_questions.js, only when a person turns the notices on. */
'use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch (x) { /* a notice without words */ }
  e.waitUntil(self.registration.showNotification(m.title || 'RAFCO ERP', { body: m.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: m.tag || 'rafco', renotify: true, dir: 'auto', data: { url: m.url || './' } }));
});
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
