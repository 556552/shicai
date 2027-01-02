import { downloadBlob } from './downloadBlob'
import { invoke } from '@tauri-apps/api/core'
import { ACCESS_TOKEN_STORAGE_KEY as ACCESS_TOKEN_KEY, readAccessToken } from './accessTokenStorage'
import {
  INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES,
  RETRYABLE_BACKEND_COMMAND_NAMES,
  type BackendCommandName,
} from './contracts/generatedCommands'
import { validateCommandPayload } from '../shared/commandSchemas.mjs'
import { validateCommandResponse } from './responseContracts'
import {
  cacheOfflineSnapshot,
  clearOfflineSnapshots,
  isOfflineSnapshotCommand,
  offlineSnapshotScope,
  readOfflineSnapshot,
  resetOfflineSnapshotScope,
  snapshotTimestamp,
} from './modules/offlineDatabase'
import {
  configureOfflineQueueIdentity,
  isOfflineDatasetReplacementCommand,
  offlineQueueScope,
  rotateOfflineQueueDatasetScope,
} from './modules/offlineQueueScope'
import { publishBackendInvalidation, type BackendInvalidationPayload } from './backendInvalidations'
import type { LibraryFileCapabilities, LibraryFileDetail, LibraryFileList, LibraryFileListQuery } from './libraryFileTypes'

type Payload = Record<string, unknown>
const ACCESS_REJECTED_EVENT = 'random-token-studio:access-rejected'

function serviceWorkerOwnsOfflineSnapshots() {
  return typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller)
}

export type BackendRequestOptions = {
  /** 恢复探测必须确认服务可达，不接受页面或 Worker 的缓存回退。 */
  networkOnly?: boolean
  preferCompleteSnapshot?: boolean
  keepalive?: boolean
  maxAttempts?: number
  offlineQueueScope?: string
  signal?: AbortSignal
  timeoutMs?: number
}

export function isBackendAbortError(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

export type BinaryImportAssetRequest = {
  sessionId: number
  clientItemId: string
  assetIndex: number
  fileName: string
  mimeType: string
  blob: Blob
  thumbnailMimeType?: string
  thumbnailBlob?: Blob
}

export type BinaryImportAssetBatchResult = {
  clientItemId: string
  assetIndex: number
  ok: boolean
  error?: string
  response?: unknown
}

export class BackendResponseError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown> | null

  constructor(
    message: string,
    options: {
      status: number
      code?: unknown
      details?: unknown
      cause?: unknown
    },
  ) {
    super(message, { cause: options.cause })
    this.name = 'BackendResponseError'
    this.status = options.status
    this.code = typeof options.code === 'string' ? options.code : ''
    this.details = options.details && typeof options.details === 'object' && !Array.isArray(options.details)
      ? options.details as Record<string, unknown>
      : null
  }
}

export function assertBackendRequestActive(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('已取消操作', 'AbortError')
}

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
const DEFAULT_BACKUP_RESTORE_MAX_BYTES = 160 * 1024 * 1024
const DEFAULT_JSON_BACKUP_RESTORE_MAX_BYTES = 24 * 1024 * 1024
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

// 按字段读取让 Vite 只内联所需配置，避免整个生产环境对象进入首屏。
const configuredApiBase: unknown = import.meta.env.VITE_API_BASE
const API_BASE = typeof configuredApiBase === 'string' ? configuredApiBase.replace(/\/$/, '') : ''
const ANALYTICS_ID_KEY = 'random-token-studio-analytics-id'
const CLIENT_ID_KEY = 'random-token-studio-client-id'
const RETRYABLE_REQUEST_TIMEOUT_MS = 45_000
const MUTATION_REQUEST_TIMEOUT_MS = 3 * 60_000
const LARGE_TRANSFER_TIMEOUT_MS = 10 * 60_000
const NATIVE_TAURI_COMMANDS = new Set<BackendCommandName>(['export_text_file', 'import_text_file', 'open_library_file_download'])
let accessToken = ''
let desktopApiBase = ''
let desktopApiBasePromise: Promise<string> | null = null
let desktopConnectionEpoch = 0
let desktopServiceGeneration = 0
let desktopServiceListenerPromise: Promise<void> | null = null
let analyticsId = ''
let clientId = ''
const RETRYABLE_COMMANDS = new Set<BackendCommandName>(RETRYABLE_BACKEND_COMMAND_NAMES)
const INVALIDATION_RESPONSE_COMMANDS = new Set<BackendCommandName>(INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES)

function authorizedHeaders(extra: Record<string, string> = {}) {
  const requestClientId = backendClientId()
  const headers: Record<string, string> = {
    'x-analytics-id': backendAnalyticsId(),
    'x-client-id': requestClientId,
    'x-offline-scope': offlineSnapshotScope(),
    'x-session-id': requestClientId,
    ...extra,
  }
  const token = savedAccessToken()
  if (token) {
    headers['x-access-token'] = token
  }
  return headers
}

export function backendClientId() {
  if (clientId) return clientId
  try {
    const saved = window.sessionStorage.getItem(CLIENT_ID_KEY)
    if (saved && /^[A-Za-z0-9._:-]{8,80}$/.test(saved)) {
      clientId = saved
      return clientId
    }
  } catch {
    // 浏览器禁用会话存储时，本次页面生命周期内仍复用同一标识。
  }
  clientId = globalThis.crypto?.randomUUID?.() ?? requestId()
  try {
    window.sessionStorage.setItem(CLIENT_ID_KEY, clientId)
  } catch {
    // 无持久化权限不影响 SSE 的同页去重。
  }
  return clientId
}

export function backendAnalyticsId() {
  if (analyticsId) return analyticsId
  try {
    const saved = window.localStorage.getItem(ANALYTICS_ID_KEY) ?? window.localStorage.getItem(CLIENT_ID_KEY)
    if (saved && /^[A-Za-z0-9._:-]{8,80}$/.test(saved)) {
      analyticsId = saved
      window.localStorage.setItem(ANALYTICS_ID_KEY, analyticsId)
      window.localStorage.removeItem(CLIENT_ID_KEY)
      return analyticsId
    }
  } catch {
    // 浏览器禁用本地存储时，匿名留存会退化为本次页面生命周期。
  }
  analyticsId = globalThis.crypto?.randomUUID?.() ?? requestId()
  try {
    window.localStorage.setItem(ANALYTICS_ID_KEY, analyticsId)
  } catch {
    // 统计失败不能影响业务请求。
  }
  return analyticsId
}

export function parseDownloadFileName(disposition: string | null, fallback: string) {
  const utf8Match = disposition?.match(/filename\*=UTF-8''([^;]+)/i)
  const asciiMatch = disposition?.match(/filename="?([^";]+)"?/i)
  const encoded = utf8Match?.[1] ?? asciiMatch?.[1] ?? ''
  const decoded = safeDecodeURIComponent(encoded.replace(/^"|"$/g, '').trim())
  return safeDownloadFileName(decoded) || safeDownloadFileName(fallback) || 'download'
}

function safeDecodeURIComponent(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function safeDownloadFileName(value: string) {
  const baseName = `${value ?? ''}`.split(/[\\/]/).pop() ?? ''
  const safeName = Array.from(baseName, (character) => {
    const code = character.charCodeAt(0)
    return code <= 0x1F || code === 0x7F ? '' : character
  }).join('').trim()
  return safeName && safeName !== '.' && safeName !== '..' ? safeName.slice(0, 255) : ''
}

function requestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function requestTimeoutSignal(ms: number, externalSignal?: AbortSignal) {
  const controller = new AbortController()
  let didTimeout = false
  const timeoutId = window.setTimeout(() => {
    didTimeout = true
    controller.abort()
  }, ms)
  const abortFromExternal = () => controller.abort(externalSignal?.reason)
  if (externalSignal?.aborted) abortFromExternal()
  else externalSignal?.addEventListener('abort', abortFromExternal, { once: true })
  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    cleanup: () => {
      window.clearTimeout(timeoutId)
      externalSignal?.removeEventListener('abort', abortFromExternal)
    },
  }
}

function awaitWithRequestSignal<T>(promise: Promise<T>, signal: AbortSignal) {
  const requestError = (reason: unknown, fallback: string) => reason instanceof Error
    ? reason
    : new Error(typeof reason === 'string' && reason ? reason : fallback)
  if (signal.aborted) return Promise.reject(requestError(signal.reason, '请求已取消'))
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', handleAbort)
    const handleAbort = () => {
      cleanup()
      reject(requestError(signal.reason, '请求已取消'))
    }
    signal.addEventListener('abort', handleAbort, { once: true })
    void promise.then(
      (value) => { cleanup(); resolve(value) },
      (error: unknown) => { cleanup(); reject(requestError(error, '桌面服务连接失败')) },
    )
  })
}

function boundedRequestTimeoutMs(value: number | undefined, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.max(500, Math.min(LARGE_TRANSFER_TIMEOUT_MS, Math.trunc(value as number)))
}

function boundedRequestAttempts(value: number | undefined, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.max(1, Math.min(3, Math.trunc(value as number)))
}

function friendlyErrorMessage(message: string, status?: number, id?: string) {
  const suffix = id ? `（请求 ID：${id}）` : ''
  if (status === 401) return `登录已过期，请重新输入访问密码${suffix}`
  if (/AbortError|aborted|abort|timeout|超时/i.test(message)) {
    return `请求超时，请检查网络或稍后重试${suffix}`
  }
  if (/ECONNREFUSED|connect|ENOTFOUND|ETIMEDOUT|Access denied|ER_ACCESS_DENIED_ERROR/i.test(message)) {
    return `素材库暂时无法连接，请稍后重试或在系统设置检查连接${suffix}`
  }
  if (/请求内容过大|too large|payload/i.test(message)) {
    return `文件或备份过大，请分批处理或先清理图片后重试${suffix}`
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
    return `无法连接服务器，请检查网络后重试${suffix}`
  }
  return `${message || '操作失败'}${suffix}`
}

function removeLocalStorageItem(key: string) {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // 浏览器禁用本地存储时仍允许本次会话继续运行。
  }
}

function writeSessionStorageItem(key: string, value: string) {
  try {
    if (value) window.sessionStorage.setItem(key, value)
    else window.sessionStorage.removeItem(key)
  } catch {
    // 会话存储不可用时退回内存凭据，仍不把访问令牌写入长期存储。
  }
}

type ErrorResponseFields = {
  code?: unknown
  details?: unknown
  message: string
  requestId: string
}

async function readJsonBody(response: Response): Promise<unknown> {
  try {
    return await (response.json() as Promise<unknown>)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    return null
  }
}

function errorResponseFields(body: unknown): ErrorResponseFields {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { message: '服务请求失败', requestId: '' }
  }
  const record = body as Record<string, unknown>
  return {
    code: record.code,
    details: record.details,
    message: typeof record.error === 'string' ? record.error : '服务请求失败',
    requestId: typeof record.requestId === 'string' ? record.requestId : '',
  }
}

function responseInvalidation(body: unknown): BackendInvalidationPayload | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const response = (body as Record<string, unknown>).response
  if (!response || typeof response !== 'object' || Array.isArray(response)) return null
  const responseRecord = response as Record<string, unknown>
  const change = responseRecord.change
  if (responseRecord.mode !== 'invalidation' || !change || typeof change !== 'object' || Array.isArray(change)) return null
  return change
}

async function responseError(response: Response, assertActive: () => void, signal: AbortSignal) {
  assertActive()
  const fields = errorResponseFields(await awaitWithRequestSignal(readJsonBody(response), signal))
  // 错误响应体也可能迟到；确认请求身份后才允许调用方处理登录失效。
  assertActive()
  const id = response.headers.get('x-request-id') ?? fields.requestId
  return new BackendResponseError(
    friendlyErrorMessage(fields.message, response.status, id),
    {
      status: response.status,
      code: fields.code,
      details: fields.details,
    },
  )
}

export function isTauriRuntime() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__)
}

export function isBrowserRuntime() {
  return !isTauriRuntime()
}

export function backendResourceUrl(path: unknown, usage?: 'image') {
  if (typeof path !== 'string' || !path) return ''
  if (isBrowserRuntime()) {
    // 浏览器会把反斜杠和部分控制字符归一化，先拒绝能改写来源的路径。
    if (path !== path.trim() || /[\\\p{Cc}]/u.test(path) || path.startsWith('//')) return ''
    // 仅素材图片展示允许 SVG，普通文件、下载地址不能把 SVG 当文档打开。
    if (usage === 'image' && /^data:image\/svg\+xml[;,]/i.test(path)) return path
    if (/^data:/i.test(path)) return /^data:(?:image\/(?:png|jpe?g|gif|webp|avif|bmp)|(?:audio|video)\/[\w.+-]+)[;,]/i.test(path) ? path : ''
    if (/^[a-z][\w+.-]*:/i.test(path) && !/^(?:blob:|https?:\/\/)/i.test(path)) return ''
  }
  if (/^(data:|blob:|https?:|file:)/i.test(path)) return path
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${runtimeApiBase()}${normalized}`
}

export function libraryFileResourceUrl(path: string) {
  return backendResourceUrl(path)
}

export function listLibraryFiles(query: LibraryFileListQuery, options?: BackendRequestOptions) {
  return callBackend<LibraryFileList>('list_library_files', { ...query }, options)
}

export function getLibraryFile(id: number, options?: BackendRequestOptions & { readSession?: string }) {
  const { readSession, ...requestOptions } = options ?? {}
  return callBackend<LibraryFileDetail>('get_library_file', { id, ...(readSession ? { readSession } : {}) }, requestOptions)
}

export function loadLibraryFileCapabilities(options?: BackendRequestOptions) {
  return callBackend<LibraryFileCapabilities>('load_library_file_capabilities', {}, options)
}

export function deleteLibraryFile(id: number) {
  return callBackend<{ message: string }>('delete_library_file', { id })
}

export function restoreLibraryFile(id: number) {
  return callBackend<{ message: string }>('restore_library_file', { id })
}

export function moveLibraryFile(id: number, groupId: number) {
  return callBackend<{ message: string }>('move_library_file', { id, groupId })
}

export function updateLibraryFileDirectories(id: number, directories: string[]) {
  return callBackend<{ message: string }>('update_library_file_directories', { id, directories })
}

export function retryLibraryFilePreview(id: number) {
  return callBackend<{ message: string }>('retry_library_file_preview', { id })
}

/** 文件传输按需加载，避免把上传进度和大文件下载逻辑带入业务首屏。 */
export async function uploadLibraryFile(file: File, options: Parameters<typeof import('./libraryFileTransport').uploadLibraryFile>[1]) {
  return (await import('./libraryFileTransport')).uploadLibraryFile(file, options)
}

export async function fetchLibraryFileResource(path: string, signal?: AbortSignal) {
  return (await import('./libraryFileTransport')).fetchLibraryFileResource(path, signal)
}

export async function fetchBackendResource(path: string, signal?: AbortSignal) {
  return (await import('./libraryFileTransport')).fetchBackendResource(path, signal)
}

export async function downloadLibraryFileResource(path: string, fileName: string) {
  return (await import('./libraryFileTransport')).downloadLibraryFileResource(path, fileName)
}

export async function openLibraryFileDownload(url: string): Promise<void> {
  return callBackend<void>('open_library_file_download', { url })
}

export async function libraryFileRequestContext(signal?: AbortSignal) {
  const assertActive = captureDirectRequestGuard(signal)
  const apiBase = await resolveApiBase()
  assertActive()
  return {
    apiBase, assertActive, headers: authorizedHeaders(), requestId: requestId(),
    timeoutMs: LARGE_TRANSFER_TIMEOUT_MS, rejectAccess: rejectDirectRequestAccess,
    formatError: friendlyErrorMessage,
    publishInvalidation(body: unknown) {
      const invalidation = responseInvalidation(body)
      if (invalidation) publishBackendInvalidation(invalidation)
    },
  }
}

export function savedAccessToken() {
  accessToken ||= isBrowserRuntime() ? readAccessToken() : window.__RTS_ACCESS_TOKEN__ ?? ''
  configureOfflineQueueIdentity(runtimeApiBase(), accessToken)
  return accessToken
}

export function saveAccessToken(token: string) {
  const previousToken = savedAccessToken()
  if (token !== previousToken) resetOfflineSnapshotScope()
  accessToken = token
  if (isBrowserRuntime()) {
    delete window.__RTS_ACCESS_TOKEN__
    writeSessionStorageItem(ACCESS_TOKEN_KEY, token)
  } else window.__RTS_ACCESS_TOKEN__ = token
  removeLocalStorageItem(ACCESS_TOKEN_KEY)
  configureOfflineQueueIdentity(runtimeApiBase(), token)
}

export function clearAccessToken() {
  configureOfflineQueueIdentity(runtimeApiBase(), '')
  accessToken = ''
  delete window.__RTS_ACCESS_TOKEN__
  writeSessionStorageItem(ACCESS_TOKEN_KEY, '')
  removeLocalStorageItem(ACCESS_TOKEN_KEY)
}

function rejectCurrentAccess() {
  clearAccessToken()
  invalidateOfflineDatasetScope()
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(ACCESS_REJECTED_EVENT))
  }
}

function invalidateDesktopServiceConnection(generation = 0) {
  desktopConnectionEpoch += 1
  accessToken = ''
  desktopApiBase = ''
  desktopApiBasePromise = null
  desktopServiceGeneration = generation
}

export async function callBackend<T>(command: BackendCommandName, payload: Payload = {}, options: BackendRequestOptions = {}) {
  const validatedPayload = validateCommandPayload(command, payload)
  if (isBrowserRuntime()) savedAccessToken()
  assertOfflineQueueRequestScope(options.offlineQueueScope)
  // 覆盖式数据库操作即使超时也可能已在服务端完成，必须在发请求前隔离旧队列。
  if (isOfflineDatasetReplacementCommand(command)) invalidateOfflineDatasetScope()
  const requestScope = isBrowserRuntime() ? offlineQueueScope() : options.offlineQueueScope
  // 仅首屏允许用完整副本代替分批响应。筛选查询和联网探测仍保持原语义。
  const readCached = async () => {
    if (options.preferCompleteSnapshot && command === 'load_app_data' && validatedPayload.deferResources) {
      const full = validateCommandPayload(command, { ...validatedPayload, deferResources: false })
      const cached = await readOfflineSnapshot<T>(command, full)
      if (cached !== null) return cached
    }
    return readOfflineSnapshot<T>(command, validatedPayload)
  }
  // 请求发出时固定快照隔离 ID，避免旧会话的迟到响应写进新会话。
  const snapshotScope = isBrowserRuntime() && isOfflineSnapshotCommand(command) ? offlineSnapshotScope() : ''
  const snapshotAt = snapshotScope ? snapshotTimestamp() : undefined
  assertBackendRequestActive(options.signal)
  if (isTauriRuntime() && NATIVE_TAURI_COMMANDS.has(command)) {
    return validateCommandResponse<T>(command, await invoke<T>(command, validatedPayload))
  }
  if (
    isBrowserRuntime()
    && isOfflineSnapshotCommand(command)
    && typeof navigator !== 'undefined'
    && !options.networkOnly
    && !navigator.onLine
  ) {
    const cached = await readCached()
    assertOfflineQueueRequestScope(requestScope)
    if (cached !== null) return validateCommandResponse<T>(command, cached, 'offline-snapshot')
  }
  const id = requestId()
  const retryable = RETRYABLE_COMMANDS.has(command)
  const invalidationResponse = INVALIDATION_RESPONSE_COMMANDS.has(command)
  const maxAttempts = retryable ? boundedRequestAttempts(options.maxAttempts, 3) : 1

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response: Response
    let body: unknown
    const timeout = requestTimeoutSignal(
      boundedRequestTimeoutMs(
        options.timeoutMs,
        retryable ? RETRYABLE_REQUEST_TIMEOUT_MS : MUTATION_REQUEST_TIMEOUT_MS,
      ),
      options.signal,
    )
    try {
      // 中文注释：截止时间覆盖桌面 sidecar 握手，避免服务恢复流程卡住时请求永久停在 fetch 之前。
      const apiBase = await awaitWithRequestSignal(resolveApiBase(), timeout.signal)
      assertBackendRequestActive(options.signal)
      assertOfflineQueueRequestScope(requestScope)
      response = await fetch(`${apiBase}/api/${command}`, {
        method: 'POST',
        headers: authorizedHeaders({
          'content-type': 'application/json',
          'x-request-id': id,
          ...(snapshotScope && snapshotAt ? { 'x-offline-scope': snapshotScope, 'x-offline-start': snapshotAt } : {}),
          ...(invalidationResponse ? { 'x-response-mode': 'invalidation' } : {}),
        }),
        credentials: 'include',
        keepalive: options.keepalive === true,
        body: JSON.stringify(validatedPayload),
        signal: timeout.signal,
      })
      // 中文注释：截止时间必须覆盖响应体读取；只限制 fetch 响应头会让半开连接永久卡住 JSON 解析。
      if (response.headers.get('x-offline-cache') === 'hit') {
        if (options.networkOnly) throw new TypeError('服务尚未恢复')
        // 旧 Worker 可能只命中网络响应键，本机编辑生成的完整快照可能更新。
        if (command === 'load_app_data') {
          const cached = await readCached().catch(() => null)
          assertBackendRequestActive(options.signal)
          assertOfflineQueueRequestScope(requestScope)
          if (cached !== null) return validateCommandResponse<T>(command, cached, 'offline-snapshot')
        }
      }
      body = await readJsonBody(response)
      assertOfflineQueueRequestScope(requestScope)
    } catch (error) {
      assertBackendRequestActive(options.signal)
      assertOfflineQueueRequestScope(requestScope)
      if (isTauriRuntime()) invalidateDesktopServiceConnection()
      if (!retryable && timeout.timedOut()) {
        throw new Error(`等待服务器确认操作结果超时；操作可能已经完成，请先刷新数据后再决定是否重试（请求 ID：${id}）`, {
          cause: error,
        })
      }
      if (attempt < maxAttempts) {
        await sleep(350 * attempt)
        continue
      }
      if (!options.networkOnly && isBrowserRuntime() && isOfflineSnapshotCommand(command)) {
        const cached = await readCached().catch(() => null)
        assertOfflineQueueRequestScope(requestScope)
        if (cached !== null) return validateCommandResponse<T>(command, cached, 'offline-snapshot')
      }
      const errorText = error instanceof Error ? `${error.name}: ${error.message}` : ''
      throw new Error(friendlyErrorMessage(errorText, undefined, id), {
        cause: error,
      })
    } finally {
      timeout.cleanup()
    }

    if (!response.ok) {
      const fields = errorResponseFields(body)
      if (response.status === 401) {
        rejectCurrentAccess()
        if (isTauriRuntime()) {
          invalidateDesktopServiceConnection()
          if (attempt < maxAttempts) {
            await sleep(350 * attempt)
            continue
          }
        }
      }
      if (response.status >= 500 && attempt < maxAttempts) {
        await sleep(350 * attempt)
        continue
      }
      const responseId = (response.headers.get('x-request-id') ?? fields.requestId) || id
      throw new BackendResponseError(
        friendlyErrorMessage(fields.message, response.status, responseId),
        {
          status: response.status,
          code: fields.code,
          details: fields.details,
        },
      )
    }
    // 中文注释：核心命令的响应结构在此做轻量校验（见 responseContracts.ts），未注册命令保持 as T 透传。
    const validated = validateCommandResponse<T>(command, body, response.headers.get('x-request-id') ?? id)
    const invalidation = responseInvalidation(body)
    if (invalidation) publishBackendInvalidation(invalidation)
    assertOfflineQueueRequestScope(requestScope)
    // 已受 Service Worker 控制时由其缓存网络响应，避免同一 JSON 在主线程再次解析和写入。
    if (isBrowserRuntime() && isOfflineSnapshotCommand(command) && !serviceWorkerOwnsOfflineSnapshots()) {
      // 可选落盘不能延迟成功响应；继续使用发请求时固定的隔离 ID。
      window.setTimeout(() => {
        void cacheOfflineSnapshot(command, validatedPayload, validated, snapshotScope, snapshotAt).catch(() => undefined)
      }, 0)
    }
    return validated
  }
  throw new Error(friendlyErrorMessage('服务请求失败', undefined, id))
}

export async function stageImportItemAssetBinary<T>(payload: BinaryImportAssetRequest) {
  const assertActive = captureDirectRequestGuard()
  const id = requestId()
  const thumbnailSize = payload.thumbnailBlob?.size ?? 0
  const timeout = requestTimeoutSignal(LARGE_TRANSFER_TIMEOUT_MS)
  try {
    const apiBase = await awaitWithRequestSignal(resolveApiBase(), timeout.signal)
    assertActive()
    const response = await fetch(`${apiBase}/api/stage_import_item_asset_binary`, {
      method: 'POST',
      headers: authorizedHeaders({
        'content-type': 'application/octet-stream',
        'x-request-id': id,
        'x-response-mode': 'invalidation',
        'x-import-session-id': String(payload.sessionId),
        'x-import-client-item-id': encodeURIComponent(payload.clientItemId),
        'x-import-asset-index': String(payload.assetIndex),
        'x-import-file-name': encodeURIComponent(payload.fileName),
        'x-import-mime-type': payload.mimeType,
        'x-import-file-size': String(payload.blob.size),
        'x-import-thumbnail-mime-type': payload.thumbnailMimeType ?? '',
        'x-import-thumbnail-size': String(thumbnailSize),
      }),
      credentials: 'include',
      body: new Blob([payload.blob, ...(payload.thumbnailBlob ? [payload.thumbnailBlob] : [])]),
      signal: timeout.signal,
    })
    assertActive()
    const body = await awaitWithRequestSignal(readJsonBody(response), timeout.signal)
    assertActive()
    if (!response.ok) {
      if (response.status === 401) rejectDirectRequestAccess()
      const fields = errorResponseFields(body)
      throw new BackendResponseError(
        friendlyErrorMessage(fields.message, response.status, response.headers.get('x-request-id') ?? id),
        { status: response.status, code: fields.code, details: fields.details },
      )
    }
    const invalidation = responseInvalidation(body)
    if (invalidation) publishBackendInvalidation(invalidation)
    assertActive()
    return body as T
  } catch (error) {
    if (error instanceof BackendResponseError) throw error
    assertActive()
    if (isTauriRuntime()) invalidateDesktopServiceConnection()
    if (timeout.timedOut()) {
      throw new Error(`等待导入素材结果超时；操作可能已经完成，请先刷新数据后再决定是否重试（请求 ID：${id}）`, { cause: error })
    }
    throw error
  } finally {
    timeout.cleanup()
  }
}

// 批量请求保留单图接口的认证、超时和失效通知；旧服务端可由调用方回退单图。
export async function stageImportItemAssetsBinary(payloads: BinaryImportAssetRequest[]): Promise<BinaryImportAssetBatchResult[]> {
  const assertActive = captureDirectRequestGuard()
  const id = requestId()
  const timeout = requestTimeoutSignal(LARGE_TRANSFER_TIMEOUT_MS)
  try {
    const apiBase = await awaitWithRequestSignal(resolveApiBase(), timeout.signal)
    assertActive()
    const items = payloads.map((payload) => ({
      clientItemId: payload.clientItemId, assetIndex: payload.assetIndex, fileName: payload.fileName,
      mimeType: payload.mimeType, fileSize: payload.blob.size,
      thumbnailMimeType: payload.thumbnailMimeType ?? '', thumbnailSize: payload.thumbnailBlob?.size ?? 0,
    }))
    const response = await fetch(`${apiBase}/api/stage_import_item_assets_binary`, {
      method: 'POST',
      headers: authorizedHeaders({
        'content-type': 'application/octet-stream', 'x-request-id': id, 'x-response-mode': 'invalidation',
        'x-import-batch': encodeURIComponent(JSON.stringify({ sessionId: payloads[0]?.sessionId, items })),
      }),
      credentials: 'include',
      body: new Blob(payloads.flatMap((payload) => [payload.blob, ...(payload.thumbnailBlob ? [payload.thumbnailBlob] : [])])),
      signal: timeout.signal,
    })
    assertActive()
    const body = await awaitWithRequestSignal(readJsonBody(response), timeout.signal)
    assertActive()
    if (!response.ok) {
      if (response.status === 401) rejectDirectRequestAccess()
      const fields = errorResponseFields(body)
      throw new BackendResponseError(
        friendlyErrorMessage(fields.message, response.status, response.headers.get('x-request-id') ?? id),
        { status: response.status, code: fields.code, details: fields.details },
      )
    }
    const invalidation = responseInvalidation(body)
    if (invalidation) publishBackendInvalidation(invalidation)
    assertActive()
    if (!body || typeof body !== 'object' || !Array.isArray((body as { results?: unknown }).results)) throw new Error('导入素材批量响应无效')
    const results = (body as { results: BinaryImportAssetBatchResult[] }).results
    if (!results.length || results.length > payloads.length || results.some((result, index) =>
      !result || result.clientItemId !== payloads[index].clientItemId || result.assetIndex !== payloads[index].assetIndex ||
      typeof result.ok !== 'boolean' || (!result.ok && index !== results.length - 1)) ||
      (results.length < payloads.length && results[results.length - 1].ok)) throw new Error('导入素材批量响应不完整')
    for (const result of results) {
      const itemInvalidation = result.ok ? responseInvalidation({ response: result.response }) : null
      if (itemInvalidation) publishBackendInvalidation(itemInvalidation)
    }
    return results
  } catch (error) {
    if (error instanceof BackendResponseError) throw error
    assertActive()
    if (isTauriRuntime()) invalidateDesktopServiceConnection()
    if (timeout.timedOut()) {
      throw new Error(`等待导入素材结果超时；操作可能已经完成，请先刷新数据后再决定是否重试（请求 ID：${id}）`, { cause: error })
    }
    throw error
  } finally {
    timeout.cleanup()
  }
}

export async function downloadBackupZipFromBrowser() {
  const assertActive = captureDirectRequestGuard()
  const id = requestId()
  const timeout = requestTimeoutSignal(LARGE_TRANSFER_TIMEOUT_MS)
  let response: Response
  let blob: Blob | undefined
  let failure: BackendResponseError | undefined
  try {
    const apiBase = await awaitWithRequestSignal(resolveApiBase(), timeout.signal)
    assertActive()
    response = await fetch(`${apiBase}/api/download_backup_zip`, {
      method: 'POST',
      headers: authorizedHeaders({ 'x-request-id': id }),
      credentials: 'include',
      signal: timeout.signal,
    })
    assertActive()
    if (!response.ok) failure = await responseError(response, assertActive, timeout.signal)
    else blob = await awaitWithRequestSignal(response.blob(), timeout.signal)
    assertActive()
  } catch (error) {
    assertActive()
    if (isTauriRuntime()) invalidateDesktopServiceConnection()
    if (timeout.timedOut()) {
      throw new Error(`备份下载超时，请检查网络后重试（请求 ID：${id}）`, {
        cause: error,
      })
    }
    throw error
  } finally {
    timeout.cleanup()
  }
  if (failure) {
    if (response.status === 401) rejectDirectRequestAccess()
    throw failure
  }
  if (!blob) throw new Error('服务器未返回备份文件')
  const fileName = parseDownloadFileName(response.headers.get('content-disposition'), 'random-token-backup.zip')
  downloadBlob(blob, fileName)
  return {
    fileName,
    assetBytes: Number(response.headers.get('x-backup-asset-bytes') ?? 0),
    warningCount: Number(response.headers.get('x-backup-warning-count') ?? 0),
  }
}

export async function restoreBackupZipFromBrowser<T>(content: ArrayBuffer | Blob) {
  // 上传失败或超时无法证明服务端没有完成恢复，先切断旧数据集的自动重放资格。
  invalidateOfflineDatasetScope()
  const assertActive = captureDirectRequestGuard()
  const id = requestId()
  const timeout = requestTimeoutSignal(LARGE_TRANSFER_TIMEOUT_MS)
  let response: Response
  let body: unknown
  try {
    const apiBase = await awaitWithRequestSignal(resolveApiBase(), timeout.signal)
    assertActive()
    response = await fetch(`${apiBase}/api/restore_backup_zip`, {
      method: 'POST',
      headers: authorizedHeaders({
        'content-type': 'application/zip',
        'x-request-id': id,
      }),
      credentials: 'include',
      body: content,
      signal: timeout.signal,
    })
    assertActive()
    body = await awaitWithRequestSignal(readJsonBody(response), timeout.signal)
    assertActive()
  } catch (error) {
    assertActive()
    if (isTauriRuntime()) invalidateDesktopServiceConnection()
    if (timeout.timedOut()) {
      throw new Error(`等待备份恢复结果超时；恢复可能已经完成，请先刷新数据后再决定是否重试（请求 ID：${id}）`, {
        cause: error,
      })
    }
    throw error
  } finally {
    timeout.cleanup()
  }
  if (!response.ok) {
    if (response.status === 401) {
      rejectDirectRequestAccess()
    }
    const fields = errorResponseFields(body)
    const responseId = (response.headers.get('x-request-id') ?? fields.requestId) || id
    throw new Error(friendlyErrorMessage(fields.message, response.status, responseId))
  }
  return body as T
}

export async function loadOpsStatusFromBrowser<T>() {
  const assertActive = captureDirectRequestGuard()
  const id = requestId()
  const timeout = requestTimeoutSignal(RETRYABLE_REQUEST_TIMEOUT_MS)
  let response: Response
  let body: unknown
  try {
    const apiBase = await awaitWithRequestSignal(resolveApiBase(), timeout.signal)
    assertActive()
    response = await fetch(`${apiBase}/api/ops_status`, {
      method: 'GET',
      headers: authorizedHeaders({ 'x-request-id': id }),
      credentials: 'include',
      signal: timeout.signal,
    })
    assertActive()
    body = await awaitWithRequestSignal(readJsonBody(response), timeout.signal)
    assertActive()
  } catch (error) {
    assertActive()
    if (isTauriRuntime()) invalidateDesktopServiceConnection()
    throw error
  } finally {
    timeout.cleanup()
  }
  if (!response.ok) {
    if (response.status === 401) {
      rejectDirectRequestAccess()
    }
    const fields = errorResponseFields(body)
    const responseId = (response.headers.get('x-request-id') ?? fields.requestId) || id
    throw new Error(friendlyErrorMessage(fields.message, response.status, responseId))
  }
  return body as T
}

export async function openServerEventStream(signal: AbortSignal, lastEventId = 0) {
  const assertActive = captureDirectRequestGuard(signal)
  assertActive()
  const apiBase = await awaitWithRequestSignal(resolveApiBase(), signal)
  assertActive()
  const response = await fetch(`${apiBase}/api/events`, {
    method: 'GET',
    headers: authorizedHeaders({
      accept: 'text/event-stream',
      ...(lastEventId > 0 ? { 'last-event-id': String(lastEventId) } : {}),
    }),
    credentials: 'include',
    cache: 'no-store',
    signal,
  })
  try {
    assertActive()
    if (!response.ok) {
      const error = await responseError(response, assertActive, signal)
      if (response.status === 401) rejectDirectRequestAccess()
      throw error
    }
    if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
      throw new Error('服务器未返回有效的实时变更流')
    }
    return response.body
  } catch (error) {
    // 不把旧会话或已取消请求的响应流交给订阅者，并及时释放连接。
    void response.body?.cancel().catch(() => undefined)
    throw error
  }
}

function runtimeApiBase() {
  return desktopApiBase || API_BASE
}

function assertOfflineQueueRequestScope(expectedScope?: string) {
  if (expectedScope && expectedScope !== offlineQueueScope()) {
    throw new DOMException('离线队列作用域已变化，已停止旧队列同步', 'AbortError')
  }
}

function captureBrowserRequestScope() {
  if (!isBrowserRuntime()) return ''
  savedAccessToken()
  return offlineQueueScope()
}

// 直接传输与事件流复用同一身份保护，覆盖响应头、响应体及桌面服务换代。
function captureDirectRequestGuard(signal?: AbortSignal) {
  const requestScope = captureBrowserRequestScope()
  const connectionEpoch = desktopConnectionEpoch
  const desktop = isTauriRuntime()
  return () => {
    assertBackendRequestActive(signal)
    assertOfflineQueueRequestScope(requestScope)
    if (desktop && connectionEpoch !== desktopConnectionEpoch) {
      throw new DOMException('桌面服务连接已更新', 'AbortError')
    }
  }
}

function rejectDirectRequestAccess() {
  rejectCurrentAccess()
  if (isTauriRuntime()) invalidateDesktopServiceConnection()
}

function invalidateOfflineDatasetScope() {
  resetOfflineSnapshotScope()
  rotateOfflineQueueDatasetScope()
  void clearOfflineSnapshots().catch(() => undefined)
}

async function resolveApiBase() {
  if (!isTauriRuntime()) return API_BASE
  if (!desktopServiceListenerPromise) {
    desktopServiceListenerPromise = observeDesktopService().catch(() => {
      desktopServiceListenerPromise = null
    })
  }
  if (!desktopApiBasePromise) desktopApiBasePromise = loadDesktopService(desktopConnectionEpoch)
  return desktopApiBasePromise
}

async function loadDesktopService(connectionEpoch: number) {
  try {
    const { resolveDesktopService } = await import('./desktopService')
    const service = await resolveDesktopService()
    if (connectionEpoch !== desktopConnectionEpoch) {
      throw new DOMException('桌面服务连接已更新', 'AbortError')
    }
    accessToken = service.accessToken
    desktopApiBase = service.baseUrl
    configureOfflineQueueIdentity(desktopApiBase, accessToken)
    desktopServiceGeneration = service.generation
    return service.baseUrl
  } catch (error) {
    if (connectionEpoch === desktopConnectionEpoch) desktopApiBasePromise = null
    throw error
  }
}

async function observeDesktopService() {
  const { listen } = await import('@tauri-apps/api/event')
  await listen<{
    phase?: string
    baseUrl?: string
    generation?: number
  }>('shicai://service-status', ({ payload }) => {
    const generation = Number(payload?.generation ?? 0)
    const serviceChanged =
      payload?.phase !== 'ready'
      || (desktopServiceGeneration > 0 && generation !== desktopServiceGeneration)
      || (desktopApiBase && payload?.baseUrl && payload.baseUrl !== desktopApiBase)
    if (!serviceChanged) return
    // sidecar 重启后旧 token 与端口都不可复用，下一次请求会重新握手认证。
    invalidateDesktopServiceConnection(generation)
  })
}

export async function pickTextFileFromBrowser(
  accept = '.txt,.csv,.json,text/plain,text/csv,application/json',
  options: BrowserFileReadOptions = {},
): Promise<ImportResult | null> {
  return pickFileFromBrowser(
    accept,
    async (file) => ({
      fileName: file.name,
      content: await file.text(),
    }),
    withFileReadDefaults(options, DEFAULT_TEXT_IMPORT_MAX_BYTES),
  )
}

export async function pickBinaryFileFromBrowser(
  accept = '.zip,application/zip,application/x-zip-compressed',
  options: BrowserFileReadOptions = {},
): Promise<BinaryImportResult | null> {
  return pickFileFromBrowser(
    accept,
    async (file) => ({
      fileName: file.name,
      content: await file.arrayBuffer(),
      type: file.type,
    }),
    withFileReadDefaults(options, DEFAULT_BINARY_IMPORT_MAX_BYTES),
  )
}

export async function pickBinaryFilesFromBrowser(
  accept = '.zip,application/zip,application/x-zip-compressed',
  options: BrowserFileReadOptions = {},
): Promise<BinaryImportResult[]> {
  return openFilesFromBrowser(
    accept,
    async (file) => ({
      fileName: file.name,
      content: await file.arrayBuffer(),
      type: file.type,
    }),
    true,
    withFileReadDefaults(options, DEFAULT_BINARY_IMPORT_MAX_BYTES),
  )
}

export async function pickBrowserFiles(
  accept = '',
  options: BrowserFileReadOptions = {},
): Promise<File[]> {
  return openFilesFromBrowser(accept, (file) => Promise.resolve(file), true, options)
}

function pickFileFromBrowser<T>(
  accept: string,
  readFile: (file: File) => Promise<T>,
  options: BrowserFileReadOptions = {},
): Promise<T | null> {
  return openFilesFromBrowser(accept, readFile, false, options).then((files) => files[0] ?? null)
}

function openFilesFromBrowser<T>(
  accept: string,
  readFile: (file: File) => Promise<T>,
  multiple = true,
  options: BrowserFileReadOptions = {},
): Promise<T[]> {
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

    const cleanup = () => {
      if (cancelTimer !== null) {
        window.clearTimeout(cancelTimer)
        cancelTimer = null
      }
      window.removeEventListener('focus', handleFocus)
      input.remove()
    }

    const settle = (value: T[]) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }

    const fail = (error: unknown) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error instanceof Error ? error : new Error(typeof error === 'string' ? error : '无法读取所选文件'))
    }

    const scheduleCancelCheck = () => {
      if (cancelTimer !== null) window.clearTimeout(cancelTimer)
      cancelTimer = window.setTimeout(() => {
        if (!input.files?.length) settle([])
      }, FILE_PICKER_CANCEL_DELAY_MS)
    }

    const handleFocus = () => {
      scheduleCancelCheck()
    }

    const readSelectedFiles = async () => {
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
    }
    input.addEventListener('change', () => { void readSelectedFiles() })
    input.addEventListener('cancel', scheduleCancelCheck)

    document.body.appendChild(input)
    window.addEventListener('focus', handleFocus)
    input.click()
  })
}

function withFileReadDefaults(options: BrowserFileReadOptions, maxBytes: number): BrowserFileReadOptions {
  const resolvedMaxBytes = Object.prototype.hasOwnProperty.call(options, 'maxBytes')
    ? normalizeFileSizeLimit(options.maxBytes)
    : maxBytes
  return {
    ...options,
    maxBytes: resolvedMaxBytes,
  }
}

function assertBrowserFileSizeLimits(files: File[], options: BrowserFileReadOptions) {
  const maxBytes = normalizeFileSizeLimit(options.maxBytes)
  const maxTotalBytes = normalizeFileSizeLimit(options.maxTotalBytes)
  const label = options.label?.trim() || '文件'
  if (maxBytes) {
    const oversized = files.find((file) => file.size > maxBytes)
    if (oversized) {
      throw new Error(
        `${label}过大：${oversized.name} ${formatBrowserFileSize(oversized.size)}，单个上限 ${formatBrowserFileSize(maxBytes)}`,
      )
    }
  }
  if (maxTotalBytes) {
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
    if (totalBytes > maxTotalBytes) {
      throw new Error(`${label}总大小 ${formatBrowserFileSize(totalBytes)} 超过上限 ${formatBrowserFileSize(maxTotalBytes)}，请分批导入`)
    }
  }
  options.validateFiles?.(files)
}

function normalizeFileSizeLimit(value: unknown) {
  const size = Number(value)
  return Number.isFinite(size) && size > 0 ? Math.floor(size) : undefined
}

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

export function downloadTextFileFromBrowser(fileName: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType })
  downloadBlob(blob, fileName)
  return fileName
}
