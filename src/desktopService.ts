import { invoke } from '@tauri-apps/api/core'

const STARTUP_ATTEMPTS = 60

type DesktopService = {
  accessToken: string
  baseUrl: string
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
  const status = await invoke<{ accessPassword: string; baseUrl: string }>('local_service_status')
  const baseUrl = `${status?.baseUrl ?? ''}`.replace(/\/$/, '')
  const accessPassword = `${status?.accessPassword ?? ''}`
  const parsed = new URL(baseUrl)
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1' || !parsed.port || !/^[a-f0-9]{64}$/i.test(accessPassword)) {
    throw new Error('桌面本地服务返回了不安全的地址')
  }
  for (let attempt = 1; attempt <= STARTUP_ATTEMPTS; attempt += 1) {
    try {
      const challenge = requestId()
      const response = await fetch(`${baseUrl}/api/health?challenge=${encodeURIComponent(challenge)}`, {
        cache: 'no-store',
        redirect: 'error',
      })
      const healthBody: unknown = await response.json().catch(() => null)
      const desktopProof = recordString(healthBody, 'desktopProof')
      if (response.ok && desktopProof === await createDesktopServiceProof(accessPassword, challenge)) {
        const id = requestId()
        const authentication = await fetch(`${baseUrl}/api/verify_access`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-request-id': id },
          body: JSON.stringify({ password: accessPassword }),
          redirect: 'error',
        })
        const body: unknown = await authentication.json().catch(() => null)
        const token = recordString(body, 'token')
        if (!authentication.ok || !token) throw new Error('桌面本地服务认证失败')
        return { accessToken: token, baseUrl }
      }
    } catch {
      // sidecar 首次创建 SQLite schema 时可能还未开始监听。
    }
    await new Promise((resolve) => window.setTimeout(resolve, Math.min(500, 80 + attempt * 15)))
  }
  throw new Error('桌面本地数据服务启动超时，请重启应用')
}
