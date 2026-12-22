// Only here for chat notifications: pressing one brings the room back to the front.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((pages) => pages[0]?.focus()));
});
