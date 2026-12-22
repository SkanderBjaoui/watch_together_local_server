/**
 * System notifications. Browsers only offer them over HTTPS or on localhost,
 * and phones only show one that comes through a service worker.
 */
const supported = () => typeof Notification !== 'undefined' && 'serviceWorker' in navigator;

/** Asks permission; call from a button press, or the browser may refuse to ask. */
export function allowNotifications() {
  if (!supported()) return;
  void navigator.serviceWorker.register('/sw.js');
  if (Notification.permission === 'default') void Notification.requestPermission();
}

export async function notify(title: string, body: string) {
  if (!supported() || Notification.permission !== 'granted') return;
  const worker = await navigator.serviceWorker.ready;
  await worker.showNotification(title, { body });
}
