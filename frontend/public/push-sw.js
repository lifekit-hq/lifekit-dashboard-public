// Web push handlers, pulled into the app's service worker via importScripts. The backend's PushDispatcher sends
// { title, body, url, tag }: a task name, one line, and where a tap goes
// (a Lavish board or the fleet view). A newer push with the same tag (the
// same task or decision) replaces the older one.

const FLEET_VIEW = '/#fleet'

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  const options = {
    body: data.body || '',
    icon: '/icon-192.png',
    data: { url: data.url || FLEET_VIEW },
  }
  if (data.tag) Object.assign(options, { tag: data.tag, renotify: true })
  event.waitUntil(self.registration.showNotification(data.title || 'Lifekit', options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  event.waitUntil(openTarget(data.url || FLEET_VIEW))
})

// Only http(s) targets open; anything else lands on the fleet view. A page
// of this app that is already open is reused for its own URLs.
async function openTarget(raw) {
  let url
  try {
    url = new URL(raw, self.registration.scope)
  } catch {
    url = new URL(FLEET_VIEW, self.registration.scope)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') url = new URL(FLEET_VIEW, self.registration.scope)

  if (url.origin === self.location.origin) {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const win of windows) {
      try {
        const navigated = (await win.navigate(url.href)) || win
        return await navigated.focus()
      } catch {
        // Not controlled by this worker: fall through to a new window.
      }
    }
  }
  return self.clients.openWindow(url.href)
}
