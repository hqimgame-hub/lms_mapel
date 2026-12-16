self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
    if (!event.data) return;

    let payload = {
        title: 'Notifikasi LMS',
        body: 'Ada pembaruan baru di LMS Anda.',
        url: '/student',
        tag: 'lms-notification',
    };

    try {
        const parsed = event.data.json();
        payload = { ...payload, ...parsed };
    } catch {
        payload.body = event.data.text() || payload.body;
    }

    event.waitUntil(
        self.registration.showNotification(payload.title, {
            body: payload.body,
            icon: '/images/logo-light.png',
            badge: '/favicon.ico',
            tag: payload.tag || 'lms-notification',
            renotify: true,
            data: { url: payload.url || '/student' },
        })
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const targetUrl = event.notification?.data?.url || '/student';

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
                if ('focus' in client) {
                    if (client.url.includes(targetUrl)) {
                        return client.focus();
                    }
                }
            }
            if (self.clients.openWindow) {
                return self.clients.openWindow(targetUrl);
            }
        })
    );
});
