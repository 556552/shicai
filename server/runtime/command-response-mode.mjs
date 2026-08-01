import { AsyncLocalStorage } from 'node:async_hooks'

const commandResponseContext = new AsyncLocalStorage()

function requestHeader(req, name) {
  const value = req?.headers?.[name]
  return `${Array.isArray(value) ? value[0] : value ?? ''}`.trim().toLowerCase()
}

export function requestedCommandResponseMode(req) {
  return requestHeader(req, 'x-response-mode') === 'invalidation' ? 'invalidation' : 'full'
}

export function withCommandResponseMode(mode, callback) {
  return commandResponseContext.run({ mode: mode === 'invalidation' ? 'invalidation' : 'full' }, callback)
}

export function invalidationResponseRequested() {
  return commandResponseContext.getStore()?.mode === 'invalidation'
}

export function invalidationResponse(result, change) {
  if (!invalidationResponseRequested() || !change || !result || typeof result !== 'object' || Array.isArray(result)) {
    return result
  }
  // 中文注释：V2 写响应不携带完整 AppData；资源版本既驱动当前页面刷新，也能补偿 SSE 断线窗口。
  return {
    ...result,
    data: undefined,
    response: {
      mode: 'invalidation',
      change,
    },
  }
}
