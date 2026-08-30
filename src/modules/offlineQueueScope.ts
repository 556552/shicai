const OFFLINE_QUEUE_DATASET_GENERATION_KEY = 'random-token-studio:offline-queue-dataset-generation-v1'
const OFFLINE_QUEUE_AUTHENTICATION_ID_KEY = 'random-token-studio:offline-queue-authentication-id-v1'
const OFFLINE_QUEUE_DATASET_IDENTITY_KEY = 'random-token-studio:offline-queue-dataset-identity-v1'
const ACCESS_TOKEN_KEY = 'random-token-studio-access-token'
export const OFFLINE_QUEUE_SCOPE_CHANGED_EVENT = 'random-token-studio:offline-queue-scope-changed'
const OFFLINE_DATASET_REPLACEMENT_COMMANDS = new Set([
  'initialize_database',
  'restore_backup',
  'restore_backup_zip',
  'restore_managed_backup',
])

const runtimeEnvironment = import.meta.env as unknown as Record<string, unknown>
const configuredApiBase = runtimeEnvironment.VITE_API_BASE
const DEFAULT_API_BASE = typeof configuredApiBase === 'string' ? configuredApiBase : ''

let runtimeApiBase: string | null = null
let runtimeAccessToken: string | null = null
let runtimeAuthenticationId = ''
let runtimeDatasetIdentity: string | null = null
let volatileDatasetGeneration = ''
let lastObservedScope = ''

export type OfflineQueueIdentity = {
  apiBase: string
  authenticationId: string
  datasetIdentity: string
  datasetGeneration: string
}

export function createOfflineQueueScope(identity: OfflineQueueIdentity) {
  const backend = normalizeBackendIdentity(identity.apiBase)
  const authentication = identity.authenticationId || 'anonymous'
  return `offline-queue-v2|backend=${encodeURIComponent(backend)}|auth=${authentication}|database=${encodeURIComponent(identity.datasetIdentity)}|dataset=${identity.datasetGeneration}`
}

export function offlineQueueScope() {
  const scope = createOfflineQueueScope({
    apiBase: runtimeApiBase ?? DEFAULT_API_BASE,
    authenticationId: authenticationIdentity(runtimeAccessToken ?? storedAccessToken()),
    datasetIdentity: runtimeDatasetIdentity ?? storedDatasetIdentity(),
    datasetGeneration: readDatasetGeneration(),
  })
  lastObservedScope = scope
  return scope
}

export function configureOfflineQueueDatasetIdentity(config: Record<string, unknown>) {
  const previousScope = lastObservedScope
  const previousIdentity = runtimeDatasetIdentity ?? storedDatasetIdentity()
  const nextIdentity = publicDatasetIdentity(config)
  runtimeDatasetIdentity = nextIdentity
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_DATASET_IDENTITY_KEY, nextIdentity)
  } catch {
    // 本地存储不可用时，数据库身份只在当前页面内保持。
  }
  if (previousIdentity !== 'unconfirmed' && previousIdentity !== nextIdentity) {
    return rotateOfflineQueueDatasetScope()
  }
  const nextScope = offlineQueueScope()
  if (previousScope && previousScope !== nextScope) dispatchScopeChanged()
  return nextScope
}

export function configureOfflineQueueIdentity(apiBase: string, accessToken: string) {
  const previousScope = lastObservedScope
  const previousToken = runtimeAccessToken ?? storedAccessToken()
  if (accessToken !== previousToken) {
    runtimeAuthenticationId = accessToken ? createScopeId() : ''
    persistAuthenticationId(runtimeAuthenticationId)
  }
  runtimeApiBase = apiBase
  runtimeAccessToken = accessToken
  const nextScope = offlineQueueScope()
  if (previousScope && previousScope !== nextScope) dispatchScopeChanged()
  return nextScope
}

export function rotateOfflineQueueDatasetScope() {
  const generation = createScopeId()
  volatileDatasetGeneration = generation
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_DATASET_GENERATION_KEY, generation)
  } catch {
    // 本地存储不可用时，新代际仅在当前页面有效；刷新后仍会隔离旧队列，不会跨数据集自动重放。
  }
  const nextScope = offlineQueueScope()
  dispatchScopeChanged()
  return nextScope
}

export function isOfflineDatasetReplacementCommand(command: unknown) {
  return typeof command === 'string' && OFFLINE_DATASET_REPLACEMENT_COMMANDS.has(command)
}

function readDatasetGeneration() {
  try {
    const stored = window.localStorage.getItem(OFFLINE_QUEUE_DATASET_GENERATION_KEY)
    if (validScopeId(stored)) {
      volatileDatasetGeneration = stored
      return stored
    }
  } catch {
    // 浏览器禁用本地存储时退化到页面生命周期内的随机代际。
  }
  if (!volatileDatasetGeneration) volatileDatasetGeneration = createScopeId()
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_DATASET_GENERATION_KEY, volatileDatasetGeneration)
  } catch {
    // optional
  }
  return volatileDatasetGeneration
}

function storedDatasetIdentity() {
  try {
    const stored = window.localStorage.getItem(OFFLINE_QUEUE_DATASET_IDENTITY_KEY)
    if (stored) return stored
  } catch {
    // optional
  }
  return 'unconfirmed'
}

function publicDatasetIdentity(config: Record<string, unknown>) {
  return JSON.stringify([
    primitiveText(config.driver).trim().toLowerCase(),
    primitiveText(config.host).trim().toLowerCase(),
    Math.max(0, Math.trunc(Number(primitiveText(config.port)) || 0)),
    primitiveText(config.database).trim(),
    primitiveText(config.path).trim(),
  ])
}

function primitiveText(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : ''
}

function storedAccessToken() {
  if (typeof window === 'undefined') return ''
  const globalToken = window.__RTS_ACCESS_TOKEN__
  if (typeof globalToken === 'string' && globalToken) return globalToken
  try {
    return window.sessionStorage.getItem(ACCESS_TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

function authenticationIdentity(accessToken: string) {
  if (!accessToken) return 'anonymous'
  if (runtimeAuthenticationId) return runtimeAuthenticationId
  try {
    const stored = window.sessionStorage.getItem(OFFLINE_QUEUE_AUTHENTICATION_ID_KEY)
    if (validScopeId(stored)) return (runtimeAuthenticationId = stored)
  } catch {
    // 浏览器禁用会话存储时使用当前页面生命周期内的随机认证身份。
  }
  runtimeAuthenticationId = createScopeId()
  persistAuthenticationId(runtimeAuthenticationId)
  return runtimeAuthenticationId
}

function persistAuthenticationId(authenticationId: string) {
  try {
    if (authenticationId) window.sessionStorage.setItem(OFFLINE_QUEUE_AUTHENTICATION_ID_KEY, authenticationId)
    else window.sessionStorage.removeItem(OFFLINE_QUEUE_AUTHENTICATION_ID_KEY)
  } catch {
    // optional
  }
}

function normalizeBackendIdentity(apiBase: string) {
  const fallbackOrigin = typeof window !== 'undefined' && typeof window.location?.origin === 'string'
    ? window.location.origin
    : 'same-origin'
  try {
    const url = new URL(apiBase || '/', `${fallbackOrigin}/`)
    const path = url.pathname.replace(/\/$/, '')
    return `${url.origin}${path}`
  } catch {
    return apiBase.trim().replace(/\/$/, '') || fallbackOrigin
  }
}

function validScopeId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{8,100}$/.test(value)
}

function createScopeId() {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

function dispatchScopeChanged() {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  window.dispatchEvent(new Event(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT))
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (![OFFLINE_QUEUE_DATASET_GENERATION_KEY, OFFLINE_QUEUE_DATASET_IDENTITY_KEY].includes(event.key ?? '')) return
    if (event.key === OFFLINE_QUEUE_DATASET_GENERATION_KEY) volatileDatasetGeneration = ''
    if (event.key === OFFLINE_QUEUE_DATASET_IDENTITY_KEY) runtimeDatasetIdentity = null
    const previousScope = lastObservedScope
    const nextScope = offlineQueueScope()
    if (previousScope && previousScope !== nextScope) dispatchScopeChanged()
  })
}