import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { writePrivateTextFileAtomic } from '../utils/private-files.mjs'
import {
  APP_CURRENT_VERSION,
  APP_LATEST_VERSION,
  APP_RELEASE_CHANNEL,
  APP_RELEASE_NOTES_URL,
  APP_UPDATE_MANIFEST_URL,
  APP_UPDATE_REQUEST_TIMEOUT_MS,
  RELEASE_UPDATE_POLL_MS,
  projectRoot,
  releaseCenterStatePath,
} from './config.mjs'

const RELEASE_STATE_VERSION = 1
const MAX_MANIFEST_BYTES = 1024 * 1024
const DEFAULT_POLICY = Object.freeze({
  automaticCheck: true,
  checkIntervalMinutes: 360,
  channel: 'stable',
  autoBackup: true,
  autoRollback: true,
  deferDays: 0,
  backupRetentionCount: 5,
  backupIncludeMedia: true,
})
let packageVersionPromise = null
let stateUpdateQueue = Promise.resolve()

function limitedText(value, maxLength = 500) {
  return `${value ?? ''}`.trim().slice(0, maxLength)
}

function validDateText(value) {
  const text = limitedText(value, 50)
  return text && Number.isFinite(Date.parse(text)) ? new Date(text).toISOString() : null
}

function safeHttpUrl(value) {
  const text = limitedText(value, 2048)
  if (!text) return null
  try {
    const url = new URL(text)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

function boundedInteger(value, fallback, min, max) {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback
}

function normalizePolicy(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    automaticCheck: source.automaticCheck !== false,
    checkIntervalMinutes: boundedInteger(source.checkIntervalMinutes, DEFAULT_POLICY.checkIntervalMinutes, 15, 10080),
    channel: source.channel === 'beta' ? 'beta' : 'stable',
    autoBackup: source.autoBackup !== false,
    autoRollback: source.autoRollback !== false,
    deferDays: boundedInteger(source.deferDays, DEFAULT_POLICY.deferDays, 0, 90),
    backupRetentionCount: boundedInteger(source.backupRetentionCount, DEFAULT_POLICY.backupRetentionCount, 1, 100),
    backupIncludeMedia: source.backupIncludeMedia !== false,
  }
}

function parseSemanticVersion(value) {
  const match = limitedText(value, 64).replace(/^v/i, '').match(
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/,
  )
  if (!match) return null
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4]?.split('.') ?? [],
  }
}

// 中文注释：通道比较需要识别预发布版本；稳定版在相同主版本下高于 beta/rc。
export function compareSemanticVersions(left, right) {
  const leftVersion = parseSemanticVersion(left)
  const rightVersion = parseSemanticVersion(right)
  if (!leftVersion || !rightVersion) return limitedText(left).localeCompare(limitedText(right))
  for (let index = 0; index < 3; index += 1) {
    const delta = leftVersion.core[index] - rightVersion.core[index]
    if (delta) return delta
  }
  if (!leftVersion.prerelease.length && !rightVersion.prerelease.length) return 0
  if (!leftVersion.prerelease.length) return 1
  if (!rightVersion.prerelease.length) return -1
  for (let index = 0; index < Math.max(leftVersion.prerelease.length, rightVersion.prerelease.length); index += 1) {
    const leftPart = leftVersion.prerelease[index]
    const rightPart = rightVersion.prerelease[index]
    if (leftPart === undefined) return -1
    if (rightPart === undefined) return 1
    if (leftPart === rightPart) continue
    const leftNumber = /^\d+$/.test(leftPart) ? Number(leftPart) : null
    const rightNumber = /^\d+$/.test(rightPart) ? Number(rightPart) : null
    if (leftNumber !== null && rightNumber !== null) return leftNumber - rightNumber
    if (leftNumber !== null) return -1
    if (rightNumber !== null) return 1
    return leftPart.localeCompare(rightPart)
  }
  return 0
}

function normalizedNotes(value) {
  if (Array.isArray(value)) return value.map((item) => limitedText(item, 1000)).filter(Boolean).slice(0, 50)
  const text = limitedText(value, 10000)
  return text ? text.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).slice(0, 50) : []
}

function normalizeRelease(value, fallbackChannel) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const version = limitedText(value.version, 64).replace(/^v/i, '')
  if (!parseSemanticVersion(version)) return null
  const channel = value.channel === 'beta' || fallbackChannel === 'beta' ? 'beta' : 'stable'
  const publishedAt = validDateText(value.publishedAt) ?? validDateText(value.generatedAt)
  return {
    version,
    channel,
    publishedAt,
    notes: normalizedNotes(value.notes ?? value.releaseNotes),
    notesUrl: safeHttpUrl(value.notesUrl ?? value.releaseNotesUrl),
    downloadUrl: safeHttpUrl(value.downloadUrl),
    sizeBytes: boundedInteger(value.sizeBytes ?? value.bytes, 0, 0, Number.MAX_SAFE_INTEGER),
    sha256: /^[a-f0-9]{64}$/i.test(limitedText(value.sha256, 64)) ? limitedText(value.sha256, 64).toLowerCase() : null,
    minimumClientVersion: limitedText(value.minimumClientVersion, 64) || null,
    maximumClientVersion: limitedText(value.maximumClientVersion, 64) || null,
    minimumCloudVersion: limitedText(value.minimumCloudVersion ?? value.minimumServerVersion, 64) || null,
    maximumCloudVersion: limitedText(value.maximumCloudVersion ?? value.maximumServerVersion, 64) || null,
    minimumSchemaVersion: boundedInteger(value.minimumSchemaVersion, 0, 0, Number.MAX_SAFE_INTEGER),
    targetSchemaVersion: boundedInteger(value.targetSchemaVersion, 0, 0, Number.MAX_SAFE_INTEGER),
    rollbackCompatible: value.rollbackCompatible !== false,
  }
}

export function normalizeReleaseManifest(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('更新清单必须是 JSON 对象')
  const channels = value.channels && typeof value.channels === 'object' && !Array.isArray(value.channels)
    ? value.channels
    : {}
  const stable = normalizeRelease(channels.stable ?? (value.channel === 'stable' ? value : null), 'stable')
  const beta = normalizeRelease(channels.beta ?? (value.channel === 'beta' ? value : null), 'beta')
  const legacy = !stable && !beta ? normalizeRelease(value.release ?? value, 'stable') : null
  const normalized = {
    schemaVersion: boundedInteger(value.schemaVersion, 1, 1, 100),
    generatedAt: validDateText(value.generatedAt),
    channels: {
      stable: stable ?? legacy,
      beta,
    },
  }
  if (!normalized.channels.stable && !normalized.channels.beta) throw new Error('更新清单没有有效的稳定版或测试版')
  return normalized
}

async function currentVersion() {
  if (APP_CURRENT_VERSION) return APP_CURRENT_VERSION
  if (!packageVersionPromise) {
    packageVersionPromise = readFile(path.join(projectRoot, 'package.json'), 'utf8')
      .then((content) => limitedText(JSON.parse(content).version, 64) || '0.0.0')
      .catch(() => '0.0.0')
  }
  return packageVersionPromise
}

function fallbackManifest() {
  if (!APP_LATEST_VERSION) return null
  const release = normalizeRelease({
    version: APP_LATEST_VERSION,
    channel: APP_RELEASE_CHANNEL,
    notesUrl: APP_RELEASE_NOTES_URL,
  }, APP_RELEASE_CHANNEL)
  return release ? {
    schemaVersion: 1,
    generatedAt: null,
    channels: {
      stable: release.channel === 'stable' ? release : null,
      beta: release.channel === 'beta' ? release : null,
    },
  } : null
}

async function readState() {
  try {
    const parsed = JSON.parse(await readFile(releaseCenterStatePath, 'utf8'))
    return {
      version: RELEASE_STATE_VERSION,
      policy: normalizePolicy(parsed.policy),
      cache: parsed.cache && typeof parsed.cache === 'object' && !Array.isArray(parsed.cache) ? parsed.cache : {},
    }
  } catch {
    return { version: RELEASE_STATE_VERSION, policy: { ...DEFAULT_POLICY }, cache: {} }
  }
}

async function updateState(updater) {
  const operation = stateUpdateQueue
    .catch(() => undefined)
    .then(async () => {
      const current = await readState()
      const value = await updater(current)
      const next = {
        version: RELEASE_STATE_VERSION,
        policy: normalizePolicy(value.policy),
        cache: value.cache && typeof value.cache === 'object' && !Array.isArray(value.cache) ? value.cache : {},
      }
      await writePrivateTextFileAtomic(releaseCenterStatePath, `${JSON.stringify(next, null, 2)}\n`)
      return next
    })
  stateUpdateQueue = operation.then(() => undefined, () => undefined)
  return operation
}

function checkedManifest(cache) {
  try {
    return cache.manifest ? normalizeReleaseManifest(cache.manifest) : fallbackManifest()
  } catch {
    return fallbackManifest()
  }
}

async function fetchManifest(fetchImpl = fetch) {
  if (!APP_UPDATE_MANIFEST_URL) {
    const manifest = fallbackManifest()
    if (manifest) return manifest
    throw new Error('未配置 APP_UPDATE_MANIFEST_URL')
  }
  let url
  try {
    url = new URL(APP_UPDATE_MANIFEST_URL)
  } catch {
    throw new Error('APP_UPDATE_MANIFEST_URL 不是有效地址')
  }
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !localHttp && process.env.NODE_ENV === 'production') {
    throw new Error('生产环境更新清单必须使用 HTTPS')
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('更新清单只支持 HTTP 或 HTTPS')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), APP_UPDATE_REQUEST_TIMEOUT_MS)
  try {
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
    })
    if (process.env.NODE_ENV === 'production' && new URL(response.url || url).protocol !== 'https:') {
      throw new Error('生产环境更新清单重定向后必须保持 HTTPS')
    }
    if (!response.ok) {
      await response.body?.cancel?.().catch(() => undefined)
      throw new Error(`更新清单请求失败（HTTP ${response.status}）`)
    }
    const declaredBytes = Number(response.headers.get('content-length') ?? 0)
    if (declaredBytes > MAX_MANIFEST_BYTES) {
      await response.body?.cancel?.().catch(() => undefined)
      throw new Error('更新清单超过 1 MiB')
    }
    const reader = response.body?.getReader?.()
    if (!reader) {
      const text = await response.text()
      if (Buffer.byteLength(text) > MAX_MANIFEST_BYTES) throw new Error('更新清单超过 1 MiB')
      return normalizeReleaseManifest(JSON.parse(text))
    }
    const chunks = []
    let received = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
      if (received > MAX_MANIFEST_BYTES) {
        await reader.cancel()
        throw new Error('更新清单超过 1 MiB')
      }
      chunks.push(value)
    }
    const bytes = new Uint8Array(received)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    return normalizeReleaseManifest(JSON.parse(new TextDecoder().decode(bytes)))
  } finally {
    clearTimeout(timeout)
  }
}

function selectedRelease(manifest, channel) {
  if (!manifest) return null
  return channel === 'beta'
    ? manifest.channels.beta ?? manifest.channels.stable
    : manifest.channels.stable
}

function compatibilityReport(release, cloudVersion, clientVersion) {
  const effectiveClientVersion = parseSemanticVersion(clientVersion) ? clientVersion : cloudVersion
  if (!release) {
    return {
      status: 'unknown',
      clientVersion: effectiveClientVersion,
      cloudVersion,
      message: '没有可用于兼容判断的发布信息',
    }
  }
  if (release.minimumClientVersion && compareSemanticVersions(effectiveClientVersion, release.minimumClientVersion) < 0) {
    return {
      status: 'client_upgrade_required',
      clientVersion: effectiveClientVersion,
      cloudVersion,
      message: `客户端至少需要 ${release.minimumClientVersion}，当前为 ${effectiveClientVersion}`,
    }
  }
  if (release.maximumClientVersion && compareSemanticVersions(effectiveClientVersion, release.maximumClientVersion) > 0) {
    return {
      status: 'cloud_upgrade_required',
      clientVersion: effectiveClientVersion,
      cloudVersion,
      message: `当前客户端需要更高版本云端，兼容上限为 ${release.maximumClientVersion}`,
    }
  }
  if (release.minimumCloudVersion && compareSemanticVersions(cloudVersion, release.minimumCloudVersion) < 0) {
    return {
      status: 'cloud_upgrade_required',
      clientVersion: effectiveClientVersion,
      cloudVersion,
      message: `云端至少需要 ${release.minimumCloudVersion}，当前为 ${cloudVersion}`,
    }
  }
  if (release.maximumCloudVersion && compareSemanticVersions(cloudVersion, release.maximumCloudVersion) > 0) {
    return {
      status: 'client_upgrade_required',
      clientVersion: effectiveClientVersion,
      cloudVersion,
      message: `发布版本仅兼容 ${release.maximumCloudVersion} 及以下云端`,
    }
  }
  return {
    status: 'compatible',
    clientVersion: effectiveClientVersion,
    cloudVersion,
    message: '云端与客户端版本兼容',
  }
}

export function evaluateReleaseState({
  policy,
  manifest,
  current,
  clientVersion = '',
  clientPlatform = '',
  checkedAt = null,
  firstSeenAt = null,
  error = '',
  now = Date.now(),
}) {
  const normalizedPolicy = normalizePolicy(policy)
  const release = selectedRelease(manifest, normalizedPolicy.channel)
  const detected = Boolean(release && compareSemanticVersions(current, release.version) < 0)
  const publishedAtMs = Date.parse(release?.publishedAt ?? firstSeenAt ?? '')
  const deferredUntil = detected && normalizedPolicy.deferDays > 0 && Number.isFinite(publishedAtMs)
    ? new Date(publishedAtMs + normalizedPolicy.deferDays * 86400000).toISOString()
    : null
  const deferred = Boolean(deferredUntil && Date.parse(deferredUntil) > now)
  const compatibility = compatibilityReport(release, current, clientVersion)
  const blocked = !['compatible', 'unknown'].includes(compatibility.status)
  const available = detected && !deferred && !blocked
  const message = error
    ? `更新检查失败：${error}`
    : !release
      ? `“${normalizedPolicy.channel === 'beta' ? '测试版' : '稳定版'}”通道暂无发布`
      : deferred
        ? `已发现 ${release.version}，管理员延迟至 ${deferredUntil.slice(0, 10)}`
        : blocked
          ? compatibility.message
          : available
            ? `发现可用更新 ${release.version}`
            : `当前已是${normalizedPolicy.channel === 'beta' ? '测试' : '稳定'}通道最新版本`
  return {
    policy: normalizedPolicy,
    currentVersion: current,
    currentChannel: APP_RELEASE_CHANNEL,
    clientPlatform: limitedText(clientPlatform, 40) || 'web',
    release,
    update: { detected, available, deferred, deferredUntil, message },
    compatibility,
    check: {
      configured: Boolean(APP_UPDATE_MANIFEST_URL || APP_LATEST_VERSION),
      source: APP_UPDATE_MANIFEST_URL ? 'manifest' : APP_LATEST_VERSION ? 'environment' : 'none',
      manifestUrlConfigured: Boolean(APP_UPDATE_MANIFEST_URL),
      checkedAt,
      error: limitedText(error, 500) || null,
    },
  }
}

async function centerFromState(state, client = {}) {
  const manifest = checkedManifest(state.cache)
  const release = selectedRelease(manifest, state.policy.channel)
  const firstSeenAt = validDateText(state.cache.firstSeen?.[`${state.policy.channel}:${release?.version ?? ''}`])
  return evaluateReleaseState({
    policy: state.policy,
    manifest,
    current: await currentVersion(),
    clientVersion: client.clientVersion,
    clientPlatform: client.clientPlatform,
    checkedAt: validDateText(state.cache.checkedAt),
    firstSeenAt,
    error: state.cache.error,
  })
}

function checkDue(state) {
  if (!state.policy.automaticCheck || (!APP_UPDATE_MANIFEST_URL && !APP_LATEST_VERSION)) return false
  const checkedAtMs = Date.parse(state.cache.checkedAt ?? '')
  return !Number.isFinite(checkedAtMs)
    || Date.now() - checkedAtMs >= state.policy.checkIntervalMinutes * 60000
}

export async function loadReleaseCenter(client = {}) {
  let state = await readState()
  if (checkDue(state)) state = await refreshReleaseCenter(client).then((result) => result.state)
  return centerFromState(state, client)
}

// 中文注释：健康检查只读本地缓存，避免远端更新源延迟影响容器存活探针。
export async function loadReleaseCenterCached(client = {}) {
  return centerFromState(await readState(), client)
}

export async function refreshReleaseCenter(client = {}, { fetchImpl } = {}) {
  const checkedAt = new Date().toISOString()
  try {
    const manifest = await fetchManifest(fetchImpl)
    const next = await updateState((current) => {
      const firstSeen = current.cache.firstSeen && typeof current.cache.firstSeen === 'object' && !Array.isArray(current.cache.firstSeen)
        ? { ...current.cache.firstSeen }
        : {}
      for (const channel of ['stable', 'beta']) {
        const release = manifest.channels[channel]
        if (release && !validDateText(firstSeen[`${channel}:${release.version}`])) {
          firstSeen[`${channel}:${release.version}`] = checkedAt
        }
      }
      const retainedFirstSeen = Object.fromEntries(
        Object.entries(firstSeen)
          .filter(([, value]) => validDateText(value))
          .sort((left, right) => Date.parse(`${right[1]}`) - Date.parse(`${left[1]}`))
          .slice(0, 40),
      )
      return {
        ...current,
        cache: { manifest, checkedAt, error: null, firstSeen: retainedFirstSeen },
      }
    })
    return { state: next, center: await centerFromState(next, client) }
  } catch (error) {
    const message = error instanceof Error ? error.message : '更新检查失败'
    const next = await updateState((current) => ({
      ...current,
      cache: { ...current.cache, checkedAt, error: message },
    }))
    return { state: next, center: await centerFromState(next, client) }
  }
}

export async function saveReleasePolicy(policy, client = {}) {
  const next = await updateState((current) => ({ ...current, policy: normalizePolicy(policy) }))
  if (next.policy.automaticCheck && checkDue(next)) {
    return (await refreshReleaseCenter(client)).center
  }
  return centerFromState(next, client)
}

export function buildReleasePreflight(center, ops) {
  const release = center.release
  const requiredBytes = Math.max(512 * 1024 * 1024, Number(release?.sizeBytes ?? 0) * 2)
  const checks = [
    {
      code: 'release',
      status: center.update.available ? 'pass' : 'blocked',
      label: '发布可用性',
      message: center.update.message,
    },
    {
      code: 'compatibility',
      status: center.compatibility.status === 'compatible' ? 'pass' : 'blocked',
      label: '版本兼容',
      message: center.compatibility.message,
    },
    {
      code: 'database',
      status: ops?.database?.ok ? 'pass' : 'blocked',
      label: '数据库连接',
      message: ops?.database?.ok ? '数据库连接正常' : ops?.database?.message ?? '数据库不可用',
    },
    {
      code: 'migration',
      status: !ops?.migration?.ok
        ? 'blocked'
        : release?.minimumSchemaVersion > Number(ops.migration.currentVersion ?? 0)
          ? 'blocked'
          : 'pass',
      label: '数据迁移',
      message: !ops?.migration?.ok
        ? `存在 ${ops?.migration?.pendingCount ?? 0} 个未完成迁移`
        : release?.minimumSchemaVersion > Number(ops.migration.currentVersion ?? 0)
          ? `当前数据库 v${ops.migration.currentVersion}，发布至少需要 v${release.minimumSchemaVersion}`
          : `当前数据库 v${ops?.migration?.currentVersion ?? 0}，目标 v${release?.targetSchemaVersion || ops?.migration?.latestVersion || 0}`,
    },
    {
      code: 'disk',
      status: Number(ops?.disk?.freeBytes ?? 0) >= requiredBytes ? 'pass' : 'blocked',
      label: '磁盘空间',
      message: `升级至少预留 ${requiredBytes} 字节，当前可用 ${Number(ops?.disk?.freeBytes ?? 0)} 字节`,
    },
    {
      code: 'backup',
      status: center.policy.autoBackup ? 'pass' : 'warning',
      label: '更新前备份',
      message: center.policy.autoBackup ? '准备升级时将生成并校验完整备份' : '自动备份已关闭',
    },
    {
      code: 'rollback',
      status: center.policy.autoRollback && release?.rollbackCompatible !== false ? 'pass' : 'warning',
      label: '失败回滚',
      message: !center.policy.autoRollback
        ? '失败自动回滚已关闭'
        : release?.rollbackCompatible === false
          ? '该版本包含不可逆迁移，失败时需按备份恢复'
          : '发布失败时保留自动回滚点',
    },
  ]
  return {
    ok: checks.every((check) => check.status !== 'blocked'),
    checkedAt: new Date().toISOString(),
    targetVersion: release?.version ?? null,
    checks,
  }
}

export async function refreshReleaseCenterIfDue() {
  const state = await readState()
  if (!checkDue(state)) return false
  await refreshReleaseCenter()
  return true
}

export { DEFAULT_POLICY, RELEASE_UPDATE_POLL_MS }
