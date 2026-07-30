const BUILD_ID = new URL(self.location.href).searchParams.get('build') || 'runtime'
const CACHE_NAME = `random-token-studio-${BUILD_ID}`
const SCOPE_URL = new URL(self.registration.scope)
const scopePath = (path) => new URL(path, SCOPE_URL).pathname
const CORE_ASSETS = [
  'brand-mark.svg',
  'pwa-192.png',
  'manifest.webmanifest',
  'pwa-256.png',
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

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data?.json() ?? {}
  } catch {
    payload = { body: event.data?.text() ?? '有复习内容到期' }
  }
  const title = `${payload.title ?? '蓍蔡复习提醒'}`
  const body = `${payload.body ?? '有复习内容到期'}`
  const snoozeMinutes = Math.max(5, Math.min(1440, Number(payload.snoozeMinutes) || 120))
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: scopePath(payload.icon || 'pwa-192.png'),
    badge: scopePath(payload.badge || 'pwa-192.png'),
    tag: `memory-reminder-${payload.deliveryKey || 'latest'}`,
    renotify: true,
    data: {
      kind: 'memory-reminder',
      url: payload.url || './?workspace=memory',
      snoozeMinutes,
      actionToken: payload.actionToken || '',
    },
    actions: [
      { action: 'open-memory', title: '开始复习' },
      { action: 'snooze-memory', title: `稍后 ${snoozeMinutes} 分钟` },
    ],
  }))
})

self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data ?? {}
  event.notification.close()
  if (event.action === 'snooze-memory') {
    event.waitUntil(fetch(new URL('api/memory_notification_action', SCOPE_URL), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: data.actionToken || '' }),
    }).catch(() => undefined))
    return
  }
  const targetUrl = new URL(data.url || './?workspace=memory', SCOPE_URL).toString()
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const current = windows[0]
      if (current) {
        if ('navigate' in current) await current.navigate(targetUrl)
        return current.focus()
      }
      return clients.openWindow(targetUrl)
    }),
  )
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
