/* global VERSION, ASSETS, INTEGRITY */
const scope = new URL(self.registration.scope)
const prefix = 'nianlun:' + scope.pathname + ':'
const cacheName = prefix + VERSION
const known = new Set(ASSETS.map((key) => new URL(key, scope).href))
function populate(cache) {
  return cache.addAll(
    [...known].map(
      (url, i) => new Request(url, { cache: 'reload', redirect: 'error', integrity: INTEGRITY[i] }),
    ),
  )
}
async function verify(repair) {
  const cache = await caches.open(cacheName)
  const available = new Set((await cache.keys()).map((request) => request.url))
  if ([...known].every((url) => available.has(url))) return true
  if (!repair) return false
  // A failed repair must leave any still-usable resources intact.
  await populate(cache)
  return true
}
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      // Reject mixed deployments (for example an old CDN index and new JS).
      // addAll is atomic. A failed install leaves the previous worker active.
      try {
        await populate(cache)
      } catch (error) {
        await caches.delete(cacheName)
        throw error
      }
    })(),
  )
})
self.addEventListener('message', (event) => {
  if (event.data === 'activate') event.waitUntil(self.skipWaiting())
  if ((event.data === 'verify' || event.data === 'repair') && event.ports[0]) {
    event.waitUntil(
      verify(event.data === 'repair')
        .catch(() => false)
        .then((ok) => event.ports[0].postMessage(ok)),
    )
  }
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
      .catch(() => undefined)
      .then((response) => response || fetch(req)),
  )
})
