const BUILD_ID = new URL(self.location.href).searchParams.get('build') || 'runtime'
// 构建时注入入口依赖及 HTML 摘要；开发模式不注册此 worker。
const SHELL_BUILD = { assets: [], indexSha256: '' }
const SHELL_CACHE_NAME = `random-token-studio-shell-${SHELL_BUILD.indexSha256 || BUILD_ID}`
const ASSET_CACHE_NAME = 'random-token-studio-assets-immutable-v1'
const RUNTIME_CACHE_NAME = `random-token-studio-runtime-${BUILD_ID}`
const MAX_ASSET_ENTRIES = 240
const MAX_RUNTIME_ENTRIES = 80
const MAX_ASSET_CACHE_BYTES = 96 * 1024 * 1024
const MAX_RUNTIME_CACHE_BYTES = 24 * 1024 * 1024
const snapshotByteLimit = (value, fallback, maximum) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.min(maximum, Math.max(1, Math.trunc(number))) : fallback
}
const MAX_OFFLINE_SNAPSHOT_BYTES = snapshotByteLimit(new URL(self.location.href).searchParams.get('snapshotBytes'), 5 * 1024 * 1024, 64 * 1024 * 1024)
const MAX_OFFLINE_SNAPSHOT_TOTAL_BYTES = snapshotByteLimit(new URL(self.location.href).searchParams.get('snapshotTotalBytes'), 64 * 1024 * 1024, 512 * 1024 * 1024)
const SCOPE_URL = new URL(self.registration.scope)
const scopePath = (path) => new URL(path, SCOPE_URL).pathname
const CORE_ASSETS = [
  'brand-mark.svg',
  'pwa-192.png',
  'manifest.webmanifest',
  'pwa-256.png',
  'pwa-maskable.png',
].map(scopePath)
const INDEX_CACHE_PATH = scopePath('index.html')
const SHELL_ASSET_PATHS = new Set(SHELL_BUILD.assets.map(scopePath))
const API_PATHS = ['/api/', scopePath('api/')]
const OFFLINE_DATABASE_NAME = 'random-token-studio-offline-v2'
const OFFLINE_DATABASE_VERSION = 6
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
    caches.open(SHELL_CACHE_NAME).then(async (cache) => {
      // 安装发生在首屏资源加载之后，必须主动保存同一构建的登录壳静态依赖。
      const entry = await fetch(INDEX_CACHE_PATH, { cache: 'no-store' })
      await validateShellEntry(entry)
      await Promise.all([...SHELL_ASSET_PATHS].map((asset) => cache.add(asset)))
      await cache.put(INDEX_CACHE_PATH, entry)
      // 图标等可选资源失败不能挡住安装；业务懒分包仍仅在访问时缓存。
      await Promise.all(
        CORE_ASSETS.map((asset) => cache.add(asset).catch(() => undefined)),
      )
      await self.skipWaiting()
    }),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        const shellCaches = keys.filter((key) => key.startsWith('random-token-studio-shell-'))
        const retainedShells = new Set(shellCaches.slice(-2))
        retainedShells.add(SHELL_CACHE_NAME)
        return Promise.all(keys
          .filter((key) => key.startsWith('random-token-studio-'))
          .filter((key) => key !== ASSET_CACHE_NAME && key !== RUNTIME_CACHE_NAME && !retainedShells.has(key))
          .map((key) => caches.delete(key)))
      }).then(() => self.clients.claim()),
  )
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
  const feedback = payload.kind === 'feedback-verification'
  const snoozeMinutes = Math.max(5, Math.min(1440, Number(payload.snoozeMinutes) || 120))
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: scopePath(payload.icon || 'pwa-192.png'),
    badge: scopePath(payload.badge || 'pwa-192.png'),
    tag: `${feedback ? 'feedback' : 'memory'}-reminder-${payload.deliveryKey || 'latest'}`,
    renotify: true,
    data: {
      kind: feedback ? 'feedback-verification' : 'memory-reminder',
      url: payload.url || (feedback ? './?feedback=1' : './?workspace=memory'),
      snoozeMinutes,
      actionToken: payload.actionToken || '',
    },
    actions: feedback
      ? [{ action: 'open-feedback', title: '开始验证' }]
      : [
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
  const fallback = new URL(data.kind === 'feedback-verification' ? './?feedback=1' : './?workspace=memory', SCOPE_URL)
  let targetUrl = fallback.href
  try {
    const target = new URL(data.url || fallback.href, SCOPE_URL)
    if (target.origin === SCOPE_URL.origin && target.protocol === SCOPE_URL.protocol) targetUrl = target.href
  } catch {
    // 无效推送地址只打开本站对应的工作区。
  }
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
      const strategy = networkFirstApiSnapshot(request, command)
      event.respondWith(strategy.response)
      event.waitUntil(strategy.background)
    }
    return
  }

  if (request.method !== 'GET') {
    return
  }

  if (request.mode === 'navigate' || url.pathname === SCOPE_URL.pathname || url.pathname.endsWith('.html')) {
    const strategy = networkFirstShell(request)
    event.respondWith(strategy.response)
    event.waitUntil(strategy.background)
    return
  }

  if (SHELL_ASSET_PATHS.has(url.pathname)) {
    // 启动依赖与 HTML 同库保留，不参与可选资源的 LRU 淘汰。
    // 安装与读取使用同一清单键，避免 crossorigin 请求的 Origin 被静态服务 Vary 拒绝匹配。
    event.respondWith(caches.open(SHELL_CACHE_NAME)
      .then((cache) => cache.match(url.pathname)).catch(() => null)
      .then((cached) => cached ?? fetch(request)))
    return
  }

  if (url.pathname.includes('/assets/')) {
    const strategy = cacheFirst(request, ASSET_CACHE_NAME, MAX_ASSET_ENTRIES, MAX_ASSET_CACHE_BYTES)
    event.respondWith(strategy.response)
    event.waitUntil(strategy.background)
    return
  }
  const strategy = staleWhileRevalidate(request, RUNTIME_CACHE_NAME, MAX_RUNTIME_ENTRIES, MAX_RUNTIME_CACHE_BYTES)
  event.respondWith(strategy.response)
  event.waitUntil(strategy.background)
})

async function validateShellEntry(entry) {
  if (!entry.ok) throw new Error('离线入口下载失败')
  if (!SHELL_BUILD.indexSha256) return
  const digest = await crypto.subtle.digest('SHA-256', await entry.clone().arrayBuffer())
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (hex !== SHELL_BUILD.indexSha256) throw new Error('离线入口与当前构建不匹配')
}

function networkFirstShell(request) {
  return backgroundStrategy(async (runInBackground) => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 3000)
    try {
      const response = await fetch(request, { cache: 'no-store', signal: controller.signal })
      clearTimeout(timeout)
      // 浏览器可立即解析首批 HTML，离线副本交给当前导航事件在后台写完。
      const copy = response.ok ? response.clone() : null
      if (copy) {
        runInBackground(caches.open(SHELL_CACHE_NAME)
          .then(async (cache) => {
            // 发布切换期间的在线新入口照常返回，但不能覆盖旧 worker 的完整离线壳。
            await validateShellEntry(copy)
            await cache.put(INDEX_CACHE_PATH, copy)
          }))
      } else {
        runInBackground()
      }
      return response
    } catch {
      clearTimeout(timeout)
      runInBackground()
      return await caches.open(SHELL_CACHE_NAME).then((cache) => cache.match(INDEX_CACHE_PATH)).catch(() => null) ?? Response.error()
    }
  })
}

const cacheTrims = new Map()

function trimCache(cache, maxEntries, maxBytes, cacheName = cache) {
  const pending = cacheTrims.get(cacheName)
  if (pending) {
    pending.dirty = true
    return pending.promise
  }
  const task = { dirty: false }
  // 并行分包共用一次扫描；扫描期间有写入，再补扫一次以保持最终容量边界。
  task.promise = (async () => {
    try {
      do {
        task.dirty = false
        await trimCacheEntries(cache, maxEntries, maxBytes)
      } while (task.dirty)
    } finally {
      cacheTrims.delete(cacheName)
    }
  })()
  cacheTrims.set(cacheName, task)
  return task.promise
}

async function trimCacheEntries(cache, maxEntries, maxBytes) {
  const keys = await cache.keys()
  const sizes = await Promise.all(keys.map(async (key) => {
    const response = await cache.match(key)
    const headerLength = Number(response?.headers.get('content-length') ?? 0)
    if (Number.isFinite(headerLength) && headerLength > 0) return headerLength
    // 分块响应没有 Content-Length，按实际缓存体计算，否则字节上限不会生效。
    try {
      return (await response?.blob())?.size ?? 0
    } catch {
      return 0
    }
  }))
  let totalBytes = sizes.reduce((total, size) => total + size, 0)
  let removeCount = Math.max(0, keys.length - maxEntries)
  for (let index = 0; index < removeCount; index += 1) totalBytes -= sizes[index]
  while (removeCount < keys.length && totalBytes > maxBytes) {
    totalBytes -= sizes[removeCount]
    removeCount += 1
  }
  await Promise.all(keys.slice(0, removeCount).map((key) => cache.delete(key)))
}

function backgroundStrategy(operation) {
  let finish
  const background = new Promise((resolve) => { finish = resolve })
  // 缓存是可选副作用；后台失败既不能污染网络响应，也不能留下未处理的拒绝。
  const response = operation((task) => Promise.resolve(task).catch(() => undefined).finally(finish)).catch((error) => {
    finish()
    throw error
  })
  return { background, response }
}

function cacheFirst(request, cacheName, maxEntries, maxBytes) {
  return backgroundStrategy(async (runInBackground) => {
    const cache = await caches.open(cacheName).catch(() => null)
    if (!cache) {
      runInBackground()
      return fetch(request)
    }
    const cached = await cache.match(request).catch(() => null)
    if (cached) {
      // put 覆盖会将条目移至队尾；写入失败时仍保留已有离线副本。
      const lruCopy = cached.clone()
      runInBackground(cache.put(request, lruCopy))
      return cached
    }
    const response = await fetch(request)
    runInBackground(response.ok && response.type !== 'opaque'
      ? cache.put(request, response.clone()).then(() => trimCache(cache, maxEntries, maxBytes, cacheName))
      : undefined)
    return response
  })
}

function staleWhileRevalidate(request, cacheName, maxEntries, maxBytes) {
  return backgroundStrategy(async (runInBackground) => {
    const cache = await caches.open(cacheName).catch(() => null)
    if (!cache) {
      runInBackground()
      return fetch(request)
    }
    const cached = await cache.match(request).catch(() => null)
    const update = fetch(request).catch(() => null)
    runInBackground(update.then(async (response) => {
      if (response?.ok && response.type !== 'opaque') {
        await cache.put(request, response.clone())
        await trimCache(cache, maxEntries, maxBytes, cacheName)
      }
    }))
    return cached ?? await update ?? Response.error()
  })
}

let lastSnapshotTime = 0
function snapshotStartedAt(request) {
  const stamp = request.headers.get('x-offline-start')
  if (stamp && Number.isFinite(Date.parse(stamp))) return new Date(stamp).toISOString()
  // 兼容仍由旧页面发出的请求。
  lastSnapshotTime = Math.max(Date.now(), lastSnapshotTime + 1)
  return new Date(lastSnapshotTime).toISOString()
}

function networkFirstApiSnapshot(request, command) {
  const started = snapshotStartedAt(request)
  return backgroundStrategy(async (runInBackground) => {
    try {
      const response = await fetch(request.clone())
      const contentLength = Number(response.headers.get('content-length') ?? 0)
      runInBackground(response.ok && (!contentLength || contentLength <= MAX_OFFLINE_SNAPSHOT_BYTES)
        ? writeApiSnapshot(request, command, response.clone(), started).catch(() => undefined)
        : undefined)
      // 中文注释：服务端明确返回错误时必须原样交给客户端，不能用旧快照掩盖数据或迁移故障。
      return response
    } catch {
      runInBackground()
      const cached = await readApiSnapshot(request, command).catch(() => null)
      if (!cached) return Response.error()
      return new Response(JSON.stringify(cached.data), {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'x-offline-cache': 'hit',
          'x-offline-saved-at': cached.savedAt,
        },
      })
    }
  })
}

async function writeApiSnapshot(request, command, response, savedAt = snapshotStartedAt(request)) {
  const [payloadText, responseText] = await Promise.all([
    request.clone().text(),
    boundedResponseText(response, MAX_OFFLINE_SNAPSHOT_BYTES),
  ])
  if (responseText === null) return
  const data = JSON.parse(responseText)
  // 数据库异常的空响应仍为 HTTP 200，只向当前请求报告，保留已有数据。
  if (command === 'load_app_data' && data?.status?.ok === false) return
  const payload = JSON.parse(payloadText || '{}')
  if (command === 'load_app_data' && !payload.deferResources && data?.deferredResources?.length) return
  const record = { key: offlineSnapshotKey(request, command, payload), command, payload, data, savedAt }
  const byteSize = new TextEncoder().encode(JSON.stringify(record)).byteLength + 32
  if (byteSize > Math.min(MAX_OFFLINE_SNAPSHOT_BYTES, MAX_OFFLINE_SNAPSHOT_TOTAL_BYTES)) return
  const db = await openOfflineDatabase()
  try {
    const transaction = db.transaction(OFFLINE_SNAPSHOT_STORE, 'readwrite')
    const store = transaction.objectStore(OFFLINE_SNAPSHOT_STORE)
    const newer = await requestResult(store.index('savedAt').getAllKeys(IDBKeyRange.lowerBound(savedAt)))
    if (newer.includes(record.key)) return
    store.put({ ...record, byteSize })
    await trimOfflineSnapshots(store)
    await transactionDone(transaction)
  } finally {
    db.close()
  }
}

async function trimOfflineSnapshots(store) {
  const sizes = new Map()
  let bytes = 0
  await new Promise((resolve, reject) => {
    const request = store.index('byteSize').openKeyCursor()
    request.onerror = () => reject(request.error ?? new Error('离线快照字节统计失败'))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) { resolve(); return }
      const size = Number(cursor.key)
      sizes.set(cursor.primaryKey, size); bytes += size
      cursor.continue()
    }
  })
  if (sizes.size <= MAX_OFFLINE_SNAPSHOTS && bytes <= MAX_OFFLINE_SNAPSHOT_TOTAL_BYTES) return
  await new Promise((resolve, reject) => {
    const request = store.index('savedAt').openKeyCursor()
    request.onerror = () => reject(request.error ?? new Error('离线快照淘汰失败'))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor || (sizes.size <= MAX_OFFLINE_SNAPSHOTS && bytes <= MAX_OFFLINE_SNAPSHOT_TOTAL_BYTES)) { resolve(); return }
      bytes -= sizes.get(cursor.primaryKey) ?? 0
      sizes.delete(cursor.primaryKey)
      store.delete(cursor.primaryKey)
      cursor.continue()
    }
  })
}

async function boundedResponseText(response, maxBytes) {
  if (!response.body?.getReader) {
    const text = await response.text()
    return new TextEncoder().encode(text).byteLength <= maxBytes ? text : null
  }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) return new Blob(chunks).text()
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
}

async function readApiSnapshot(request, command) {
  const payload = JSON.parse(await request.clone().text() || '{}')
  const db = await openOfflineDatabase()
  try {
    const transaction = db.transaction(OFFLINE_SNAPSHOT_STORE, 'readonly')
    const store = transaction.objectStore(OFFLINE_SNAPSHOT_STORE)
    let record = await requestResult(store.get(offlineSnapshotKey(request, command, payload)))
    if (record?.redirectKey) {
      // AppData 去重快照只跟随同作用域、同命令的一跳引用，失效目标按缓存未命中处理。
      const scope = request.headers.get('x-offline-scope') || 'sessionless'
      record = typeof record.redirectKey === 'string' && record.redirectKey.startsWith(`${scope}:${command}:`)
        ? await requestResult(store.get(record.redirectKey))
        : null
    }
    await transactionDone(transaction)
    if (command === 'load_app_data' && (record?.data?.status?.ok === false || (!payload.deferResources && record?.data?.deferredResources?.length))) return null
    return record?.redirectKey || record?.data === undefined ? null : record
  } finally {
    db.close()
  }
}

function offlineSnapshotKey(request, command, payload) {
  const scope = request.headers.get('x-offline-scope') || 'sessionless'
  return `${scope}:${command}:${JSON.stringify(payload)}`
}

function openOfflineDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DATABASE_NAME, OFFLINE_DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(OFFLINE_SNAPSHOT_STORE)) {
        const snapshots = db.createObjectStore(OFFLINE_SNAPSHOT_STORE, { keyPath: 'key' })
        snapshots.createIndex('savedAt', 'savedAt')
        snapshots.createIndex('command', 'command')
        snapshots.createIndex('byteSize', 'byteSize')
      } else {
        const snapshots = request.transaction?.objectStore(OFFLINE_SNAPSHOT_STORE)
        if (snapshots && !snapshots.indexNames.contains('savedAt')) snapshots.createIndex('savedAt', 'savedAt')
        if (snapshots && !snapshots.indexNames.contains('command')) snapshots.createIndex('command', 'command')
        if (snapshots && !snapshots.indexNames.contains('byteSize')) {
          // 只清理缺少字节元数据的旧 API 缓存，离线编辑 queue 永远不参与淘汰。
          snapshots.clear()
          snapshots.createIndex('byteSize', 'byteSize')
        }
      }
      if (!db.objectStoreNames.contains('queue')) {
        const queue = db.createObjectStore('queue', { keyPath: 'id' })
        queue.createIndex('createdAt', 'createdAt')
        queue.createIndex('entityKey', 'entityKey')
        queue.createIndex('compactKey', 'compactKey')
        queue.createIndex('scope', 'scope')
      } else {
        const queue = request.transaction?.objectStore('queue')
        if (queue && !queue.indexNames.contains('createdAt')) queue.createIndex('createdAt', 'createdAt')
        if (queue && !queue.indexNames.contains('entityKey')) queue.createIndex('entityKey', 'entityKey')
        if (queue && !queue.indexNames.contains('compactKey')) queue.createIndex('compactKey', 'compactKey')
        if (queue && !queue.indexNames.contains('scope')) queue.createIndex('scope', 'scope')
      }
    }
    let settled = false
    request.onsuccess = () => {
      if (settled) {
        request.result.close()
        return
      }
      settled = true
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      settled = true
      reject(new Error('IndexedDB 升级被旧页面阻塞'))
    }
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