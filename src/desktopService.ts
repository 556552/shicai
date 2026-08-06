import { invoke } from '@tauri-apps/api/core'

const STARTUP_ATTEMPTS = 20
const RECONNECT_ATTEMPTS = 3
const DESKTOP_PROBE_TIMEOUT_MS = 5_000

type DesktopService = {
  accessToken: string
  baseUrl: string
  generation: number
}

type DesktopServiceStatus = {
  accessPassword: string
  baseUrl: string
  generation?: number
  phase?: string
  protocolVersion?: number
}

function requestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function recordString(value: unknown, key: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  const entry = (value as Record<string, unknown>)[key]
  return typeof entry === 'string' ? entry : ''
}

export async function fetchDesktopJson(url: string, init: RequestInit = {}) {
  const controller = new AbortController()
  const timeoutId = globalThis.setTimeout(() => controller.abort(), DESKTOP_PROBE_TIMEOUT_MS)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    const body: unknown = await response.json().catch((error) => {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      return null
    })
    return { body, response }
  } finally {
    globalThis.clearTimeout(timeoutId)
  }
}

export async function createDesktopServiceProof(secret: string, challenge: string) {
  if (!globalThis.crypto?.subtle || !/^[a-f0-9]{64}$/i.test(secret)) return ''
  const bytes = new Uint8Array(secret.match(/../g)?.map((value) => Number.parseInt(value, 16)) ?? [])
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    bytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(challenge),
  )
  return [...new Uint8Array(signature)].map((value) => value.toString(16).padStart(2, '0')).join('')
}

export async function resolveDesktopService(): Promise<DesktopService> {
  let lastError: unknown = null
  for (let reconnect = 0; reconnect < RECONNECT_ATTEMPTS; reconnect += 1) {
    let status: DesktopServiceStatus
    try {
      status = await invoke<DesktopServiceStatus>('local_service_status')
    } catch (error) {
      lastError = error
      if (reconnect + 1 >= RECONNECT_ATTEMPTS) throw error
      await restartDesktopService().catch(() => undefined)
      continue
    }
    const baseUrl = `${status?.baseUrl ?? ''}`.replace(/\/$/, '')
    const accessPassword = `${status?.accessPassword ?? ''}`
    let parsed: URL
    try {
      parsed = new URL(baseUrl)
    } catch {
      throw new Error('桌面本地服务返回了不安全的地址')
    }
    if (
      status?.phase !== 'ready'
      || status?.protocolVersion !== 1
      || parsed.protocol !== 'http:'
      || parsed.hostname !== '127.0.0.1'
      || !parsed.port
      || !/^[a-f0-9]{64}$/i.test(accessPassword)
    ) {
      throw new Error('桌面本地服务返回了不安全的地址')
    }
    for (let attempt = 1; attempt <= STARTUP_ATTEMPTS; attempt += 1) {
      try {
        const challenge = requestId()
        const health = await fetchDesktopJson(`${baseUrl}/api/health?challenge=${encodeURIComponent(challenge)}`, {
          cache: 'no-store',
          redirect: 'error',
        })
        const desktopProof = recordString(health.body, 'desktopProof')
        if (health.response.ok && desktopProof === await createDesktopServiceProof(accessPassword, challenge)) {
          const id = requestId()
          const authentication = await fetchDesktopJson(`${baseUrl}/api/verify_access`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-request-id': id },
            body: JSON.stringify({ password: accessPassword }),
            redirect: 'error',
          })
          const token = recordString(authentication.body, 'token')
          if (!authentication.response.ok || !token) throw new Error('桌面本地服务认证失败')
          return { accessToken: token, baseUrl, generation: Number(status.generation ?? 0) }
        }
      } catch (error) {
        lastError = error
        // sidecar 可能正处于 schema 初始化或一次自动重启中。
      }
      await new Promise((resolve) => window.setTimeout(resolve, Math.min(500, 80 + attempt * 15)))
    }
    if (reconnect + 1 < RECONNECT_ATTEMPTS) {
      await restartDesktopService().catch(() => undefined)
    }
  }
  throw new Error('桌面本地数据服务恢复失败，请重试', { cause: lastError })
}

export async function restartDesktopService() {
  await invoke('restart_local_service')
}
