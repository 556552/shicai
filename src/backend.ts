import { convertFileSrc, invoke } from '@tauri-apps/api/core'

type Payload = Record<string, unknown>

type ImportResult = {
  fileName: string
  content: string
}

export type BrowserFileReadOptions = {
  maxBytes?: number | null
  maxTotalBytes?: number | null
  label?: string
  validateFiles?: (files: File[]) => void
}

export type BinaryImportResult = {
  fileName: string
  content: ArrayBuffer
  type: string
}

const FILE_PICKER_CANCEL_DELAY_MS = 1200
const DEFAULT_BACKUP_RESTORE_MAX_BYTES = 600 * 1024 * 1024
const DEFAULT_JSON_BACKUP_RESTORE_MAX_BYTES = 80 * 1024 * 1024
export const DEFAULT_TEXT_IMPORT_MAX_BYTES = 8 * 1024 * 1024
export const DEFAULT_BINARY_IMPORT_MAX_BYTES = 128 * 1024 * 1024
export const BROWSER_BACKUP_RESTORE_MAX_BYTES =
  normalizeFileSizeLimit(import.meta.env.VITE_MAX_ZIP_RESTORE_BYTES) ?? DEFAULT_BACKUP_RESTORE_MAX_BYTES
export const BROWSER_JSON_BACKUP_RESTORE_MAX_BYTES =
  normalizeFileSizeLimit(import.meta.env.VITE_MAX_JSON_BODY_BYTES) ?? DEFAULT_JSON_BACKUP_RESTORE_MAX_BYTES

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown
  }
}

const API_BASE = import.meta.env.VITE_API_BASE?.replace(/\/$/, '') ?? ''
const ACCESS_TOKEN_KEY = 'random-token-studio-access-token'
const TAURI_ASSET_PREFIX = 'tauri-asset:'
const RETRYABLE_REQUEST_TIMEOUT_MS = 45_000
let accessToken = ''
const RETRYABLE_COMMANDS = new Set([
  'access_status',
  'load_analytics_report',
  'load_open_capabilities',
  'load_access_audit',
  'load_history',
  'load_history_page',
  'load_app_data',
  'load_config_templates',
  'load_history_detail',
  'load_history_result',
  'global_search',
  'load_material_page',
  'load_material_versions',
  'load_items_for_groups',
  'load_data_diagnostics',
  'export_diagnostic_bundle',
  'list_background_assets',
  'pick_background_asset',
  'load_operation_journal',
  'load_recycle_bin',
  'load_tag_center',
  'load_tag_suggestions',
  'list_auto_tag_rules',
  'generate_random_selection',
  'load_random_stats',
  'load_memory_timeline',
  'export_memory_reviews',
  'test_connection',
])

// 中文注释：是什么：authorizedHeaders 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 authorizedHeaders 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function authorizedHeaders(extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...extra }
  const token = savedAccessToken()
  if (token) {
    headers['x-access-token'] = token
  }
  return headers
}

// 中文注释：是什么：parseDownloadFileName 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseDownloadFileName 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function parseDownloadFileName(disposition: string | null, fallback: string) {
  const utf8Match = disposition?.match(/filename\*=UTF-8''([^;]+)/i)
  if (utf8Match?.[1]) return decodeURIComponent(utf8Match[1])
  const asciiMatch = disposition?.match(/filename="?([^";]+)"?/i)
  return asciiMatch?.[1] ? decodeURIComponent(asciiMatch[1]) : fallback
}

// 中文注释：是什么：requestId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function requestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

// 中文注释：是什么：sleep 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sleep 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function sleep(ms: number) {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

// 中文注释：是什么：requestTimeoutSignal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 requestTimeoutSignal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function requestTimeoutSignal(ms: number) {
  const controller = new AbortController()
  // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const timeoutId = window.setTimeout(() => controller.abort(), ms)
  return {
    signal: controller.signal,
    // 中文注释：是什么：cleanup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    cleanup: () => window.clearTimeout(timeoutId),
  }
}

// 中文注释：是什么：friendlyErrorMessage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 friendlyErrorMessage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function friendlyErrorMessage(message: string, status?: number, id?: string) {
  const suffix = id ? `（请求 ID：${id}）` : ''
  if (status === 401) return `登录已过期，请重新输入访问密码${suffix}`
  if (/AbortError|aborted|abort|timeout|超时/i.test(message)) {
    return `请求超时，请检查网络或稍后重试${suffix}`
  }
  if (/ECONNREFUSED|connect|ENOTFOUND|ETIMEDOUT|Access denied|ER_ACCESS_DENIED_ERROR/i.test(message)) {
    return `数据库连接失败，请检查 MySQL 地址、账号、密码和服务器网络${suffix}`
  }
  if (/请求内容过大|too large|payload/i.test(message)) {
    return `文件或备份过大，请分批处理或先清理图片后重试${suffix}`
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
    return `无法连接服务器，请检查网络后重试${suffix}`
  }
  return `${message || '操作失败'}${suffix}`
}

// 中文注释：是什么：removeLocalStorageItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 removeLocalStorageItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function removeLocalStorageItem(key: string) {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // 浏览器禁用本地存储时仍允许本次会话继续运行。
  }
}

// 中文注释：是什么：responseError 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 responseError 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function responseError(response: Response) {
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const body = await response.json().catch(() => null)
  if (response.status === 401) {
    clearAccessToken()
  }
  const id = response.headers.get('x-request-id') ?? body?.requestId ?? ''
  return new Error(friendlyErrorMessage(body?.error ?? '服务请求失败', response.status, id))
}

// 中文注释：是什么：isTauriRuntime 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isTauriRuntime 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function isTauriRuntime() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__)
}

// 中文注释：是什么：isBrowserRuntime 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isBrowserRuntime 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function isBrowserRuntime() {
  return !isTauriRuntime()
}

// 中文注释：是什么：backendResourceUrl 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backendResourceUrl 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function backendResourceUrl(path: unknown) {
  if (typeof path !== 'string' || !path) return ''
  if (path.startsWith(TAURI_ASSET_PREFIX)) {
    const filePath = path.slice(TAURI_ASSET_PREFIX.length)
    return isTauriRuntime() && filePath ? convertFileSrc(filePath) : ''
  }
  if (/^(data:|blob:|https?:|file:)/i.test(path)) return path
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${API_BASE}${normalized}`
}

// 中文注释：是什么：savedAccessToken 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 savedAccessToken 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function savedAccessToken() {
  return accessToken
}

// 中文注释：是什么：saveAccessToken 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 saveAccessToken 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function saveAccessToken(token: string) {
  accessToken = token
  removeLocalStorageItem(ACCESS_TOKEN_KEY)
}

// 中文注释：是什么：clearAccessToken 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clearAccessToken 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function clearAccessToken() {
  accessToken = ''
  removeLocalStorageItem(ACCESS_TOKEN_KEY)
}

// 中文注释：是什么：callBackend 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 callBackend 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function callBackend<T>(command: string, payload: Payload = {}) {
  if (isTauriRuntime()) {
    return invoke<T>(command, payload)
  }

  const id = requestId()
  const headers = authorizedHeaders({
    'content-type': 'application/json',
    'x-request-id': id,
  })
  const retryable = RETRYABLE_COMMANDS.has(command)
  const maxAttempts = retryable ? 3 : 1

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response: Response
    const timeout = retryable ? requestTimeoutSignal(RETRYABLE_REQUEST_TIMEOUT_MS) : null
    try {
      response = await fetch(`${API_BASE}/api/${command}`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(payload),
        signal: timeout?.signal,
      })
    } catch (error) {
      if (attempt < maxAttempts) {
        await sleep(350 * attempt)
        continue
      }
      const errorText = error instanceof Error ? `${error.name}: ${error.message}` : ''
      throw new Error(friendlyErrorMessage(errorText, undefined, id), {
        cause: error,
      })
    } finally {
      timeout?.cleanup()
    }

    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      if (response.status === 401) {
        clearAccessToken()
      }
      if (response.status >= 500 && attempt < maxAttempts) {
        await sleep(350 * attempt)
        continue
      }
      const responseId = response.headers.get('x-request-id') ?? body?.requestId ?? id
      throw new Error(friendlyErrorMessage(body?.error ?? '服务请求失败', response.status, responseId))
    }
    return body as T
  }
  throw new Error(friendlyErrorMessage('服务请求失败', undefined, id))
}

// 中文注释：是什么：downloadBackupZipFromBrowser 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 downloadBackupZipFromBrowser 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function downloadBackupZipFromBrowser() {
  const id = requestId()
  const response = await fetch(`${API_BASE}/api/download_backup_zip`, {
    method: 'GET',
    headers: authorizedHeaders({ 'x-request-id': id }),
    credentials: 'include',
  })
  if (!response.ok) {
    throw await responseError(response)
  }

  const blob = await response.blob()
  const fileName = parseDownloadFileName(
    response.headers.get('content-disposition'),
    'random-token-backup.zip',
  )
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
  return {
    fileName,
    assetBytes: Number(response.headers.get('x-backup-asset-bytes') ?? 0),
    warningCount: Number(response.headers.get('x-backup-warning-count') ?? 0),
  }
}

// 中文注释：是什么：restoreBackupZipFromBrowser 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restoreBackupZipFromBrowser 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function restoreBackupZipFromBrowser<T>(content: ArrayBuffer) {
  const id = requestId()
  const response = await fetch(`${API_BASE}/api/restore_backup_zip`, {
    method: 'POST',
    headers: authorizedHeaders({
      'content-type': 'application/zip',
      'x-request-id': id,
    }),
    credentials: 'include',
    body: content,
  })
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401) {
      clearAccessToken()
    }
    const responseId = response.headers.get('x-request-id') ?? body?.requestId ?? id
    throw new Error(friendlyErrorMessage(body?.error ?? '服务请求失败', response.status, responseId))
  }
  return body as T
}

// 中文注释：是什么：loadOpsStatusFromBrowser 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadOpsStatusFromBrowser 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function loadOpsStatusFromBrowser<T>() {
  const id = requestId()
  const response = await fetch(`${API_BASE}/api/ops_status`, {
    method: 'GET',
    headers: authorizedHeaders({ 'x-request-id': id }),
    credentials: 'include',
  })
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401) {
      clearAccessToken()
    }
    const responseId = response.headers.get('x-request-id') ?? body?.requestId ?? id
    throw new Error(friendlyErrorMessage(body?.error ?? '服务请求失败', response.status, responseId))
  }
  return body as T
}

// 中文注释：是什么：pickTextFileFromBrowser 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pickTextFileFromBrowser 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function pickTextFileFromBrowser(
  accept = '.txt,.csv,.json,text/plain,text/csv,application/json',
  options: BrowserFileReadOptions = {},
): Promise<ImportResult | null> {
  return pickFileFromBrowser(
    accept,
    // 中文注释：是什么：pickFileFromBrowser 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 pickFileFromBrowser 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    async (file) => ({
      fileName: file.name,
      content: await file.text(),
    }),
    withFileReadDefaults(options, DEFAULT_TEXT_IMPORT_MAX_BYTES),
  )
}

// 中文注释：是什么：pickBinaryFileFromBrowser 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pickBinaryFileFromBrowser 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function pickBinaryFileFromBrowser(
  accept = '.zip,application/zip,application/x-zip-compressed',
  options: BrowserFileReadOptions = {},
): Promise<BinaryImportResult | null> {
  return pickFileFromBrowser(
    accept,
    // 中文注释：是什么：pickFileFromBrowser 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 pickFileFromBrowser 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    async (file) => ({
      fileName: file.name,
      content: await file.arrayBuffer(),
      type: file.type,
    }),
    withFileReadDefaults(options, DEFAULT_BINARY_IMPORT_MAX_BYTES),
  )
}

// 中文注释：是什么：pickBinaryFilesFromBrowser 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pickBinaryFilesFromBrowser 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function pickBinaryFilesFromBrowser(
  accept = '.zip,application/zip,application/x-zip-compressed',
  options: BrowserFileReadOptions = {},
): Promise<BinaryImportResult[]> {
  return pickFilesFromBrowser(
    accept,
    // 中文注释：是什么：pickFilesFromBrowser 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 pickFilesFromBrowser 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    async (file) => ({
      fileName: file.name,
      content: await file.arrayBuffer(),
      type: file.type,
    }),
    true,
    withFileReadDefaults(options, DEFAULT_BINARY_IMPORT_MAX_BYTES),
  )
}

// 中文注释：是什么：pickFileFromBrowser 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pickFileFromBrowser 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pickFileFromBrowser<T>(
  accept: string,
  readFile: (file: File) => Promise<T>,
  options: BrowserFileReadOptions = {},
): Promise<T | null> {
  // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return pickFilesFromBrowser(accept, readFile, false, options).then((files) => files[0] ?? null)
}

// 中文注释：是什么：pickFilesFromBrowser 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pickFilesFromBrowser 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pickFilesFromBrowser<T>(
  accept: string,
  readFile: (file: File) => Promise<T>,
  multiple = true,
  options: BrowserFileReadOptions = {},
): Promise<T[]> {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return new Promise((resolve, reject) => {
    let settled = false
    let cancelTimer: number | null = null
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.dataset.browserFilePicker = 'true'
    input.style.position = 'fixed'
    input.style.left = '-10000px'
    input.style.top = '0'
    input.style.width = '1px'
    input.style.height = '1px'
    input.style.opacity = '0'
    input.style.pointerEvents = 'none'

    // 中文注释：是什么：cleanup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const cleanup = () => {
      if (cancelTimer !== null) {
        window.clearTimeout(cancelTimer)
        cancelTimer = null
      }
      window.removeEventListener('focus', handleFocus)
      input.remove()
    }

    // 中文注释：是什么：settle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 settle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const settle = (value: T[]) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }

    // 中文注释：是什么：fail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 fail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const fail = (error: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }

    // 中文注释：是什么：scheduleCancelCheck 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scheduleCancelCheck 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const scheduleCancelCheck = () => {
      if (cancelTimer !== null) window.clearTimeout(cancelTimer)
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      cancelTimer = window.setTimeout(() => {
        if (!input.files?.length) settle([])
      }, FILE_PICKER_CANCEL_DELAY_MS)
    }

    // 中文注释：是什么：handleFocus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleFocus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const handleFocus = () => {
      scheduleCancelCheck()
    }

    // 中文注释：是什么：addEventListener 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addEventListener 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    input.addEventListener('change', async () => {
      if (cancelTimer !== null) {
        window.clearTimeout(cancelTimer)
        cancelTimer = null
      }
      const files = Array.from(input.files ?? [])
      if (!files.length) {
        settle([])
        return
      }

      try {
        assertBrowserFileSizeLimits(files, options)
        const values: T[] = []
        for (const file of files) {
          values.push(await readFile(file))
        }
        settle(values)
      } catch (error) {
        fail(error)
      }
    })
    input.addEventListener('cancel', scheduleCancelCheck)

    document.body.appendChild(input)
    window.addEventListener('focus', handleFocus)
    input.click()
  })
}

// 中文注释：是什么：withFileReadDefaults 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 withFileReadDefaults 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function withFileReadDefaults(options: BrowserFileReadOptions, maxBytes: number): BrowserFileReadOptions {
  const resolvedMaxBytes = Object.prototype.hasOwnProperty.call(options, 'maxBytes')
    ? normalizeFileSizeLimit(options.maxBytes)
    : maxBytes
  return {
    ...options,
    maxBytes: resolvedMaxBytes,
  }
}

// 中文注释：是什么：assertBrowserFileSizeLimits 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertBrowserFileSizeLimits 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertBrowserFileSizeLimits(files: File[], options: BrowserFileReadOptions) {
  const maxBytes = normalizeFileSizeLimit(options.maxBytes)
  const maxTotalBytes = normalizeFileSizeLimit(options.maxTotalBytes)
  const label = options.label?.trim() || '文件'
  if (maxBytes) {
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const oversized = files.find((file) => file.size > maxBytes)
    if (oversized) {
      throw new Error(
        `${label}过大：${oversized.name} ${formatBrowserFileSize(oversized.size)}，单个上限 ${formatBrowserFileSize(maxBytes)}`,
      )
    }
  }
  if (maxTotalBytes) {
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
    if (totalBytes > maxTotalBytes) {
      throw new Error(`${label}总大小 ${formatBrowserFileSize(totalBytes)} 超过上限 ${formatBrowserFileSize(maxTotalBytes)}，请分批导入`)
    }
  }
  options.validateFiles?.(files)
}

// 中文注释：是什么：normalizeFileSizeLimit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFileSizeLimit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFileSizeLimit(value: unknown) {
  const size = Number(value)
  return Number.isFinite(size) && size > 0 ? Math.floor(size) : undefined
}

// 中文注释：是什么：formatBrowserFileSize 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatBrowserFileSize 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function formatBrowserFileSize(size: number) {
  if (size < 1024) return `${size} B`
  const units = ['KB', 'MB', 'GB']
  let value = size / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`
}

// 中文注释：是什么：downloadTextFileFromBrowser 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 downloadTextFileFromBrowser 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
