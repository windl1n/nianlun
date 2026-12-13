/* global VERSION, ASSETS */
const scope = new URL(self.registration.scope)
const prefix = 'nianlun:' + scope.pathname + ':'
const cacheName = prefix + VERSION
const known = new Set(ASSETS.map((key) => new URL(key, scope).href))
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await cache.addAll([...known].map((url) => new Request(url, { cache: 'reload' })))
    })(),
  )
})
self.addEventListener('message', (event) => {
  if (event.data === 'activate') event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const req = event.request,
    url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname))
    return
  const key =
    req.mode === 'navigate' &&
    (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html')
      ? new URL('index.html', scope).href
      : url.href
  if (!known.has(key)) return
  event.respondWith(
    caches
      .open(cacheName)
      .then((cache) => cache.match(key))
      .then((response) => response || fetch(req)),
  )
})
