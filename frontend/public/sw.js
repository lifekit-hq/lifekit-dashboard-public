// The app's service worker: Angular's ngsw (precache of the build's own files, navigation fallback,
// update checks; see ngsw-config.json) plus the dashboard's web push handlers. Registered by
// provideServiceWorker in app.config.ts. ngsw's own push handler only shows a notification for a
// `notification` payload, so it does not double-fire with push-sw.js, which shows the backend's
// { title, body, url, tag }.
importScripts('./ngsw-worker.js', './push-sw.js');

// One-off migration cleanup of the old Workbox caches.
self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(keys.filter(key => key.startsWith('workbox-')).map(key => caches.delete(key)))
      )
  );
});
