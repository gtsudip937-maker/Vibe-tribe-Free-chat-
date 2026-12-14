/* VIBE TRIBE Background Push & OS Notification Handler */
self.addEventListener('install', function () {
  if (typeof self.skipWaiting === 'function') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', function (event) {
  if (self.clients && typeof self.clients.claim === 'function') {
    event.waitUntil(self.clients.claim());
  }
});

self.addEventListener('push', function (event) {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'VIBE TRIBE', body: event.data ? event.data.text() : 'New notification' };
  }

  const title = data.title || 'VIBE TRIBE';
  const body = data.body || 'Tap to view on VIBE TRIBE';
  const category = data.category || (data.type === 'call' ? 'call' : data.type === 'message' || data.type === 'group' ? 'message' : 'social');
  const isCall = Boolean(data.isCall || category === 'call' || data.type === 'call');
  const isMessage = category === 'message';
  const tag =
    data.tag ||
    (data.callId
      ? 'vt-call-' + data.callId
      : data.messageId
        ? 'vt-msg-' + data.messageId
        : data.id
          ? 'vt-' + data.id
          : isCall
            ? 'vt-call'
            : 'vt-notif');
  const targetUrl = data.url || '/';

  const options = {
    body: body,
    icon: '/app-icon.png',
    badge: '/pwa-192x192.png',
    tag: tag,
    renotify: true,
    requireInteraction: isCall,
    vibrate: isCall ? [500, 180, 500, 180, 500] : isMessage ? [220, 80, 220] : [160, 70, 160],
    data: {
      url: targetUrl,
      category: category,
      callId: data.callId || '',
      peerId: data.peerId || '',
      groupId: data.groupId || '',
    },
  };

  if (isCall) {
    options.actions = [
      { action: 'answer', title: 'Answer' },
      { action: 'open', title: 'Open Chat' },
    ];
  }

  event.waitUntil(
    self.registration.showNotification(title, options).catch(function () {
      const fallback = Object.assign({}, options);
      delete fallback.actions;
      return self.registration.showNotification(title, fallback);
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const notifData = event.notification.data || {};
  const targetUrl = notifData.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if ('focus' in client) {
          client.focus();
          try {
            client.postMessage({
              type: 'VT_NOTIFICATION_OPEN',
              url: targetUrl,
              action: event.action || 'open',
              callId: notifData.callId || '',
              peerId: notifData.peerId || '',
              groupId: notifData.groupId || '',
            });
          } catch {
            // Ignore postMessage errors
          }
          if ('navigate' in client && targetUrl && targetUrl !== '/' && !('postMessage' in client)) {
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

self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        try {
          clientList[i].postMessage({ type: 'VT_PUSH_RESUBSCRIBE' });
        } catch {
          // Ignore postMessage failure
        }
      }
    })
  );
});
