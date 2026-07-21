const BUILD_ID = new URL(self.location.href).searchParams.get('build') || 'runtime'
const CACHE_NAME = `random-token-studio-${BUILD_ID}`
const SCOPE_URL = new URL(self.registration.scope)
const scopePath = (path) => new URL(path, SCOPE_URL).pathname
const CORE_ASSETS = [
  'brand-mark.svg',
  'pwa-192.png',
  'manifest.webmanifest',
  'pwa-256.png',
  'pwa-512.png',
].map(scopePath)
const INDEX_CACHE_PATH = scopePath('index.html')
const API_PATHS = ['/api/', scopePath('api/')]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          CORE_ASSETS.map((asset) =>
            cache.add(asset).catch(() => undefined),
          ),
        ),
      ),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      ),
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)

  const isApiRequest = API_PATHS.some((path) => url.pathname.startsWith(path))
  if (request.method !== 'GET' || url.origin !== self.location.origin || isApiRequest) {
    return
  }

  if (request.mode === 'navigate' || url.pathname === SCOPE_URL.pathname || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((response) => {
          if (response.ok) {
            const clone = response.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(INDEX_CACHE_PATH, clone))
          }
          return response
        })
        .catch(() =>
          caches.match(INDEX_CACHE_PATH).then((cached) => cached ?? Response.error()),
        ),
    )
    return
  }

  event.respondWith(
    fetch(request)
        .then((response) => {
          if (!response || response.status !== 200 || response.type === 'opaque') {
            return response
          }
          const clone = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
          return response
        })
        .catch(() =>
          caches.match(request).then((cached) => cached ?? Response.error()),
        ),
  )
})
