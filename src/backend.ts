import { invoke } from '@tauri-apps/api/core'

type Payload = Record<string, unknown>

type ImportResult = {
  fileName: string
  content: string
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown
  }
}

const API_BASE = import.meta.env.VITE_API_BASE?.replace(/\/$/, '') ?? ''
const ACCESS_TOKEN_KEY = 'random-token-studio-access-token'

export function isTauriRuntime() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__)
}

export function isBrowserRuntime() {
  return !isTauriRuntime()
}

export function savedAccessToken() {
  return window.localStorage.getItem(ACCESS_TOKEN_KEY) ?? ''
}

export function saveAccessToken(token: string) {
  window.localStorage.setItem(ACCESS_TOKEN_KEY, token)
}

export function clearAccessToken() {
  window.localStorage.removeItem(ACCESS_TOKEN_KEY)
}

export async function callBackend<T>(command: string, payload: Payload = {}) {
  if (isTauriRuntime()) {
    return invoke<T>(command, payload)
  }

  const headers: Record<string, string> = {
    'content-type': 'application/json',
  }
  const token = savedAccessToken()
  if (token) {
    headers['x-access-token'] = token
  }

  const response = await fetch(`${API_BASE}/api/${command}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })

  const body = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401) {
      clearAccessToken()
    }
    throw new Error(body?.error ?? '服务请求失败')
  }
  return body as T
}

export async function pickTextFileFromBrowser(
  accept = '.txt,.csv,.json,text/plain,text/csv,application/json',
): Promise<ImportResult | null> {
  return new Promise((resolve, reject) => {
    let settled = false
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept

    const settle = (value: ImportResult | null) => {
      if (settled) return
      settled = true
      window.removeEventListener('focus', handleFocus)
      resolve(value)
    }

    const handleFocus = () => {
      window.setTimeout(() => {
        if (!input.files?.length) {
          settle(null)
        }
      }, 300)
    }

    input.addEventListener('change', async () => {
      const file = input.files?.[0]
      if (!file) {
        settle(null)
        return
      }

      try {
        settle({
          fileName: file.name,
          content: await file.text(),
        })
      } catch (error) {
        reject(error)
      }
    })

    window.addEventListener('focus', handleFocus)
    input.click()
  })
}

export function downloadTextFileFromBrowser(fileName: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
  return fileName
}
