const CACHE_NAME = 'random-token-studio-v7'
const SCOPE_URL = new URL(self.registration.scope)
// 中文注释：是什么：将缓存资源路径归一到当前 Service Worker 作用域；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
const scopePath = (path) => new URL(path, SCOPE_URL).pathname
const CORE_ASSETS = [
  'favicon.svg',
  'manifest.webmanifest',
  'pwa-256.png',
  'pwa-512.png',
].map(scopePath)
const INDEX_CACHE_PATH = scopePath('index.html')
const API_PATHS = ['/api/', scopePath('api/')]

// 中文注释：是什么：预缓存核心静态资源并立即激活新版 Service Worker；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // 中文注释：是什么：处理核心资源缓存打开后的写入逻辑；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
      .then((cache) =>
        Promise.all(
          // 中文注释：是什么：处理单个核心资源预缓存逻辑；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
          CORE_ASSETS.map((asset) =>
            // 中文注释：是什么：忽略单个预缓存资源失败，避免阻断安装；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
            cache.add(asset).catch(() => undefined),
          ),
        ),
      ),
  )
  self.skipWaiting()
})

// 中文注释：是什么：清理旧缓存并接管已有页面；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // 中文注释：是什么：处理缓存名列表，删除非当前版本缓存；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
      .then((keys) =>
        Promise.all(
          keys
            // 中文注释：是什么：筛选需要删除的旧缓存名；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
            .filter((key) => key !== CACHE_NAME)
            // 中文注释：是什么：删除单个旧缓存；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
            .map((key) => caches.delete(key)),
        ),
      ),
  )
  self.clients.claim()
})

// 中文注释：是什么：为同源 GET 页面和静态资源提供网络优先缓存策略；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)

  // 中文注释：是什么：判断请求是否命中 API 路径，避免缓存接口响应；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
  const isApiRequest = API_PATHS.some((path) => url.pathname.startsWith(path))
  if (request.method !== 'GET' || url.origin !== self.location.origin || isApiRequest) {
    return
  }

  if (request.mode === 'navigate' || url.pathname === SCOPE_URL.pathname || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        // 中文注释：是什么：处理页面网络响应，并刷新离线首页缓存；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
        .then((response) => {
          if (response.ok) {
            const clone = response.clone()
            // 中文注释：是什么：写入最新首页响应缓存；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
            caches.open(CACHE_NAME).then((cache) => cache.put(INDEX_CACHE_PATH, clone))
          }
          return response
        })
        // 中文注释：是什么：页面网络失败时回退到缓存首页；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
        .catch(() =>
          // 中文注释：是什么：返回缓存首页或错误响应；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
          caches.match(INDEX_CACHE_PATH).then((cached) => cached ?? Response.error()),
        ),
    )
    return
  }

  event.respondWith(
    fetch(request)
        // 中文注释：是什么：处理静态资源网络响应，并写入运行时缓存；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
        .then((response) => {
          if (!response || response.status !== 200 || response.type === 'opaque') {
            return response
          }
          const clone = response.clone()
          // 中文注释：是什么：写入单个静态资源缓存；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
          return response
        })
        // 中文注释：是什么：静态资源网络失败时回退到对应缓存；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
        .catch(() =>
          // 中文注释：是什么：返回缓存资源或错误响应；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
          caches.match(request).then((cached) => cached ?? Response.error()),
        ),
  )
})
