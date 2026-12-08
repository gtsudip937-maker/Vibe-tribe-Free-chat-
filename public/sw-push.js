/* VIBE TRIBE Background Push & OS Notification Handler */
self.addEventListener('push', function (event) {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'VIBE TRIBE', body: event.data ? event.data.text() : 'New notification' };
  }

  const title = data.title || 'VIBE TRIBE';
  const body = data.body || 'Tap to view on VIBE TRIBE';
  const isCall = Boolean(data.isCall || data.category === 'call' || data.type === 'call');
  const tag = data.id ? 'vt-' + data.id : isCall ? 'vt-call' : 'vt-notif';
  const targetUrl = data.url || '/';

  const options = {
    body: body,
    icon: '/app-icon.png',
    badge: '/pwa-192x192.png',
    tag: tag,
    renotify: true,
    requireInteraction: isCall,
    vibrate: isCall ? [400, 150, 400, 150, 400] : [180, 80, 180],
    data: {
      url: targetUrl,
      category: data.category || 'social',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client && targetUrl && targetUrl !== '/') {
            client.navigate(targetUrl).catch(function () {});
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
