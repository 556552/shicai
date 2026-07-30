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
const OFFLINE_DATABASE_NAME = 'random-token-studio-offline-v2'
const OFFLINE_DATABASE_VERSION = 1
const OFFLINE_SNAPSHOT_STORE = 'snapshots'
const MAX_OFFLINE_SNAPSHOTS = Math.min(
  1000,
  Math.max(20, Number(new URL(self.location.href).searchParams.get('snapshots')) || 120),
)
const API_SNAPSHOT_COMMANDS = new Set([
  'load_app_data',
  'load_config_templates',
  'load_history',
  'load_history_detail',
  'load_history_page',
  'load_history_result',
  'load_items_for_groups',
  'load_material_page',
  'load_quote_page',
  'load_tag_center',
  'load_tag_suggestions',
])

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
  if (url.origin !== self.location.origin) {
    return
  }

  if (isApiRequest) {
    const command = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf('/') + 1))
    if (request.method === 'POST' && API_SNAPSHOT_COMMANDS.has(command)) {
      event.respondWith(networkFirstApiSnapshot(request, command))
    }
    return
  }

  if (request.method !== 'GET') {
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

async function networkFirstApiSnapshot(request, command) {
  let response
  try {
    response = await fetch(request.clone())
    if (response.ok) {
      await writeApiSnapshot(request, command, response.clone()).catch(() => undefined)
      return response
    }
    if (response.status < 500) return response
  } catch {
    response = null
  }
  const cached = await readApiSnapshot(request, command).catch(() => null)
  if (!cached) return response ?? Response.error()
  return new Response(JSON.stringify(cached.data), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'x-offline-cache': 'hit',
      'x-offline-saved-at': cached.savedAt,
    },
  })
}

async function writeApiSnapshot(request, command, response) {
  const [payloadText, data] = await Promise.all([
    request.clone().text(),
    response.json(),
  ])
  const payload = JSON.parse(payloadText || '{}')
  const db = await openOfflineDatabase()
  const transaction = db.transaction(OFFLINE_SNAPSHOT_STORE, 'readwrite')
  const store = transaction.objectStore(OFFLINE_SNAPSHOT_STORE)
  store.put({
    key: `${command}:${JSON.stringify(payload)}`,
    command,
    payload,
    data,
    savedAt: new Date().toISOString(),
  })
  const records = await requestResult(store.getAll())
  records
    .sort((left, right) => right.savedAt.localeCompare(left.savedAt))
    .slice(MAX_OFFLINE_SNAPSHOTS)
    .forEach((record) => store.delete(record.key))
  await transactionDone(transaction)
}

async function readApiSnapshot(request, command) {
  const payload = JSON.parse(await request.clone().text() || '{}')
  const db = await openOfflineDatabase()
  const transaction = db.transaction(OFFLINE_SNAPSHOT_STORE, 'readonly')
  const record = await requestResult(
    transaction.objectStore(OFFLINE_SNAPSHOT_STORE).get(`${command}:${JSON.stringify(payload)}`),
  )
  await transactionDone(transaction)
  return record ?? null
}

function openOfflineDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DATABASE_NAME, OFFLINE_DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(OFFLINE_SNAPSHOT_STORE)) {
        const snapshots = db.createObjectStore(OFFLINE_SNAPSHOT_STORE, { keyPath: 'key' })
        snapshots.createIndex('savedAt', 'savedAt')
      }
      if (!db.objectStoreNames.contains('queue')) {
        const queue = db.createObjectStore('queue', { keyPath: 'id' })
        queue.createIndex('createdAt', 'createdAt')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
    transaction.onerror = () => reject(transaction.error)
  })
}
