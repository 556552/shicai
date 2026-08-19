import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  AppleMusicAutomationError,
  executeManagedAppleMusicPlaylist,
  normalizeAppleMusicAction,
} from './local-automation-apple-music.mjs'

export const LOCAL_AUTOMATION_CONNECTOR_VERSION = '1.0.0'
export const LOCAL_AUTOMATION_KEYCHAIN_SERVICE = 'com.lishihe.random-token-studio.local-automation'
export const LOCAL_AUTOMATION_POLL_MIN_MS = 2_000
export const LOCAL_AUTOMATION_POLL_MAX_MS = 60_000
export const LOCAL_AUTOMATION_REQUEST_TIMEOUT_MS = 20_000

const MAX_AGENT_VERSION_LENGTH = 80
const MAX_PLAYLIST_NAME_LENGTH = 120
const MAX_TRACKS_PER_JOB = 100
const MAX_KEYCHAIN_OUTPUT_BYTES = 64 * 1024
const AGENT_COMMANDS = new Set([
  'claim_local_automation_pairing',
  'agent_heartbeat_local_automation_device',
  'agent_claim_local_automation_job',
  'agent_report_local_automation_job',
])
const SAFE_OPAQUE_ID = /^[A-Za-z0-9._:-]{8,80}$/
const SAFE_AGENT_TOKEN = /^[A-Za-z0-9_-]{24,200}$/
const SAFE_CATALOG_ID = /^[A-Za-z0-9._:-]{1,128}$/

export class LocalAutomationConnectorError extends Error {
  constructor(code, message, options = {}) {
    super(message, options)
    this.name = 'LocalAutomationConnectorError'
    this.code = code
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function connectorError(code, message, options) {
  return new LocalAutomationConnectorError(code, message, options)
}

function replaceControlCharacters(value) {
  return Array.from(value, (character) => {
    const code = character.charCodeAt(0)
    return code <= 31 || code === 127 ? ' ' : character
  }).join('')
}

function boundedText(value, label, maxLength, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw connectorError('invalid_input', `${label}不能为空`)
    return ''
  }
  if (typeof value !== 'string') throw connectorError('invalid_input', `${label}必须是文本`)
  const normalized = replaceControlCharacters(value).trim()
  if (required && !normalized) throw connectorError('invalid_input', `${label}不能为空`)
  if (normalized.length > maxLength) throw connectorError('invalid_input', `${label}过长`)
  return normalized
}

function opaqueId(value, label) {
  const normalized = boundedText(value, label, 80, { required: true })
  if (!SAFE_OPAQUE_ID.test(normalized)) throw connectorError('invalid_input', `${label}格式不正确`)
  return normalized
}

function runIdentifier(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return `${value}`
  if (typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0) {
    return value
  }
  return opaqueId(value, '执行编号')
}

function agentToken(value) {
  const normalized = boundedText(value, '设备令牌', 200, { required: true })
  if (!SAFE_AGENT_TOKEN.test(normalized)) throw connectorError('invalid_credential', '设备令牌格式不正确')
  return normalized
}

function catalogId(value) {
  const normalized = boundedText(value ?? '', 'Apple Music 曲目 ID', 128)
  return normalized && SAFE_CATALOG_ID.test(normalized) ? normalized : ''
}

function requestErrorMessage(body, fallback) {
  if (!isRecord(body) || typeof body.error !== 'string') return fallback
  return boundedText(body.error, '服务错误', 500) || fallback
}

function isLoopbackHost(hostname) {
  const normalized = `${hostname ?? ''}`.replace(/^\[|\]$/g, '').toLowerCase()
  return normalized === '127.0.0.1' || normalized === '::1' || normalized === 'localhost'
}

export function normalizeConnectorServerUrl(value) {
  const text = boundedText(value, '服务器地址', 2_000, { required: true })
  let url
  try {
    url = new URL(text)
  } catch {
    throw connectorError('invalid_server', '服务器地址无效')
  }
  if (!['https:', 'http:'].includes(url.protocol) || !url.hostname) {
    throw connectorError('invalid_server', '服务器地址必须使用 HTTP 或 HTTPS')
  }
  if (url.protocol !== 'https:' && !isLoopbackHost(url.hostname)) {
    throw connectorError('insecure_server', '非本机服务器必须使用 HTTPS')
  }
  if (url.username || url.password || url.search || url.hash) {
    throw connectorError('invalid_server', '服务器地址不能包含账号、查询参数或片段')
  }
  url.pathname = url.pathname.replace(/\/+$/, '') || '/'
  return url.toString().replace(/\/$/, '')
}

export function defaultLocalAutomationConfigPath(host = process.platform) {
  const supportDirectory = host === 'darwin'
    ? join(homedir(), 'Library', 'Application Support', 'Shicai')
    : join(homedir(), '.config', 'shicai')
  return join(supportDirectory, 'local-automation-connector.json')
}

function normalizeConfigPath(value) {
  return resolve(boundedText(value, '配置文件路径', 4_000, { required: true }))
}

export function normalizeLocalAutomationConnectorConfig(value) {
  if (!isRecord(value)) throw connectorError('invalid_config', '连接器配置格式无效')
  for (const secretField of ['agentToken', 'pairingCode']) {
    if (Object.hasOwn(value, secretField)) {
      throw connectorError('invalid_config', '连接器配置不能保存设备令牌或配对码')
    }
  }
  const version = Number(value.version ?? 1)
  if (version !== 1) throw connectorError('invalid_config', '连接器配置版本不受支持')
  return {
    version: 1,
    apiBase: normalizeConnectorServerUrl(value.apiBase),
    deviceId: opaqueId(value.deviceId, '设备编号'),
    agentVersion: boundedText(value.agentVersion ?? LOCAL_AUTOMATION_CONNECTOR_VERSION, '代理版本', MAX_AGENT_VERSION_LENGTH, { required: true }),
  }
}

export async function readLocalAutomationConnectorConfig(configPath = defaultLocalAutomationConfigPath()) {
  const target = normalizeConfigPath(configPath)
  let parsed
  try {
    parsed = JSON.parse(await readFile(target, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') throw connectorError('config_missing', '未找到连接器配置，请先完成配对')
    throw connectorError('invalid_config', '无法读取连接器配置')
  }
  return normalizeLocalAutomationConnectorConfig(parsed)
}

export async function writeLocalAutomationConnectorConfig(configPath, value) {
  const target = normalizeConfigPath(configPath)
  const config = normalizeLocalAutomationConnectorConfig(value)
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    })
    await rename(temporary, target)
    await chmod(target, 0o600)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw connectorError('config_write_failed', '无法安全保存连接器配置', { cause: error })
  }
  return config
}

export function localAutomationCredentialAccounts(config) {
  const normalized = normalizeLocalAutomationConnectorConfig(config)
  const fingerprint = createHash('sha256')
    .update(`${normalized.apiBase}\n${normalized.deviceId}`)
    .digest('hex')
    .slice(0, 40)
  return {
    agentToken: `agent-token:${fingerprint}`,
  }
}

function keychainAccount(value) {
  const normalized = boundedText(value, 'Keychain 账户', 180, { required: true })
  if (!/^[A-Za-z0-9:._-]+$/.test(normalized)) throw connectorError('invalid_credential', 'Keychain 账户格式无效')
  return normalized
}

function keychainSecret(value) {
  const normalized = `${value ?? ''}`
  if (!normalized || normalized.length > 8_000 || normalized.includes(String.fromCharCode(0))) {
    throw connectorError('invalid_credential', 'Keychain 凭据格式无效')
  }
  return normalized
}

function commandFailure(code, message, details = {}) {
  const error = connectorError(code, message)
  Object.assign(error, details)
  return error
}

async function runFixedCommand(executable, args, options = {}) {
  if (executable !== '/usr/bin/security') {
    throw connectorError('internal_error', '连接器拒绝执行未授权的本机命令')
  }
  if (!Array.isArray(args) || args.some((value) => typeof value !== 'string')) {
    throw connectorError('internal_error', '本机命令参数无效')
  }
  const timeoutMs = Math.max(1_000, Math.min(30_000, Number(options.timeoutMs) || 10_000))
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(executable, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (error) rejectCommand(error)
      else resolveCommand(value)
    }
    const timeout = setTimeout(() => {
      child.kill('SIGTERM')
      finish(commandFailure('keychain_timeout', '访问 macOS Keychain 超时'))
    }, timeoutMs)
    const append = (target, chunk) => {
      const next = target + chunk
      if (Buffer.byteLength(next, 'utf8') > MAX_KEYCHAIN_OUTPUT_BYTES) {
        child.kill('SIGTERM')
        finish(commandFailure('keychain_failed', 'macOS Keychain 返回内容超出限制'))
        return target
      }
      return next
    }
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { stdout = append(stdout, chunk) })
    child.stderr.on('data', (chunk) => { stderr = append(stderr, chunk) })
    child.once('error', () => finish(commandFailure('keychain_failed', '无法启动 macOS Keychain 服务')))
    child.once('close', (exitCode) => {
      if (exitCode === 0) {
        finish(null, { stdout: stdout.trim(), stderr: stderr.trim(), exitCode: 0 })
        return
      }
      // stderr 仅用于识别“项目不存在”，不能透传到用户界面或日志。
      finish(commandFailure('keychain_failed', '无法访问 macOS Keychain', {
        exitCode: Number(exitCode ?? -1),
        keychainDetail: stderr.slice(0, 500),
      }))
    })
  })
}

function keychainItemMissing(error) {
  return error instanceof LocalAutomationConnectorError
    && (error.exitCode === 44 || /could not be found|item not found/i.test(`${error.keychainDetail ?? ''}`))
}

export function createMacKeychainStore(options = {}) {
  const host = options.platform ?? process.platform
  if (host !== 'darwin') {
    throw connectorError('unsupported_platform', '本机 Apple Music 连接器仅支持 macOS')
  }
  const service = boundedText(options.service ?? LOCAL_AUTOMATION_KEYCHAIN_SERVICE, 'Keychain 服务名', 180, { required: true })
  const run = options.runCommand ?? runFixedCommand
  return {
    async get(account) {
      try {
        const result = await run('/usr/bin/security', [
          'find-generic-password', '-a', keychainAccount(account), '-s', service, '-w',
        ])
        return keychainSecret(result.stdout)
      } catch (error) {
        if (keychainItemMissing(error)) return null
        throw connectorError('keychain_failed', '无法读取 macOS Keychain 凭据', { cause: error })
      }
    },
    async put(account, secret) {
      // security 是唯一允许的连接器子进程；不使用 shell，也不会记录参数或凭据。
      await run('/usr/bin/security', [
        'add-generic-password', '-U', '-a', keychainAccount(account), '-s', service, '-w', keychainSecret(secret),
      ])
    },
    async delete(account) {
      try {
        await run('/usr/bin/security', [
          'delete-generic-password', '-a', keychainAccount(account), '-s', service,
        ])
      } catch (error) {
        if (!keychainItemMissing(error)) {
          throw connectorError('keychain_failed', '无法移除 macOS Keychain 凭据', { cause: error })
        }
      }
    },
  }
}

function endpointForCommand(apiBase, command) {
  if (!AGENT_COMMANDS.has(command)) throw connectorError('internal_error', '连接器拒绝调用未授权的服务命令')
  const base = new URL(normalizeConnectorServerUrl(apiBase))
  const basePath = base.pathname.replace(/\/+$/, '')
  base.pathname = `${basePath}/api/${encodeURIComponent(command)}`
  return base.toString()
}

export async function requestLocalAutomationApi(apiBase, command, payload, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  if (typeof fetchImpl !== 'function') throw connectorError('network_unavailable', '当前 Node 运行时不支持网络请求')
  const controller = new AbortController()
  const timeoutMs = Math.max(1_000, Math.min(60_000, Number(options.timeoutMs) || LOCAL_AUTOMATION_REQUEST_TIMEOUT_MS))
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  let response
  let body
  try {
    response = await fetchImpl(endpointForCommand(apiBase, command), {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      headers: {
        'content-type': 'application/json',
        'x-request-id': randomUUID(),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    body = await response.json().catch(() => null)
  } catch (error) {
    if (controller.signal.aborted) throw connectorError('network_timeout', '连接自动化服务超时')
    throw connectorError('network_failed', '无法连接自动化服务', { cause: error })
  } finally {
    clearTimeout(timeout)
  }
  if (!response.ok) {
    throw connectorError('server_rejected', requestErrorMessage(body, '自动化服务拒绝了本机连接器请求'))
  }
  if (!isRecord(body)) throw connectorError('invalid_response', '自动化服务返回了无效响应')
  return body
}

function pairingCode(value) {
  const normalized = boundedText(value, '配对码', 80, { required: true }).replaceAll('-', '').toUpperCase()
  if (!/^[A-Z0-9_]{24,80}$/.test(normalized)) throw connectorError('invalid_input', '配对码格式不正确')
  return normalized
}

function pairingResponse(value) {
  if (!isRecord(value) || !isRecord(value.device)) {
    throw connectorError('invalid_response', '自动化服务未返回已配对设备')
  }
  return {
    device: {
      id: opaqueId(value.device.id, '设备编号'),
      label: boundedText(value.device.label ?? '', '设备名称', 120) || '未命名设备',
      platform: boundedText(value.device.platform ?? '', '设备平台', 40),
      capabilities: Array.isArray(value.device.capabilities)
        ? value.device.capabilities.filter((entry) => typeof entry === 'string').slice(0, 12)
        : [],
    },
    agentToken: agentToken(value.agentToken),
  }
}

export async function pairLocalAutomationConnector(options = {}) {
  const apiBase = normalizeConnectorServerUrl(options.apiBase ?? options.server)
  const pairingId = opaqueId(options.pairingId, '配对编号')
  const code = pairingCode(options.pairingCode)
  const version = boundedText(options.agentVersion ?? LOCAL_AUTOMATION_CONNECTOR_VERSION, '代理版本', MAX_AGENT_VERSION_LENGTH, { required: true })
  const configPath = normalizeConfigPath(options.configPath ?? defaultLocalAutomationConfigPath())
  const keychain = options.keychain ?? createMacKeychainStore(options)
  const request = options.request ?? requestLocalAutomationApi

  const response = pairingResponse(await request(apiBase, 'claim_local_automation_pairing', {
    pairingId,
    pairingCode: code,
    agentVersion: version,
  }))
  const config = {
    version: 1,
    apiBase,
    deviceId: response.device.id,
    agentVersion: version,
  }
  const accounts = localAutomationCredentialAccounts(config)
  let tokenSaved = false
  try {
    await keychain.put(accounts.agentToken, response.agentToken)
    tokenSaved = true
    await writeLocalAutomationConnectorConfig(configPath, config)
  } catch (error) {
    if (tokenSaved) await keychain.delete(accounts.agentToken).catch(() => undefined)
    throw connectorError('pairing_persist_failed', '设备已完成服务端配对，但无法安全保存本机凭据；请在系统中撤销该设备后重新配对', { cause: error })
  }
  return {
    apiBase,
    configPath,
    device: response.device,
  }
}

async function loadAgentToken(config, keychain) {
  const accounts = localAutomationCredentialAccounts(config)
  const token = await keychain.get(accounts.agentToken)
  if (!token) throw connectorError('credential_missing', '未找到设备令牌，请重新完成本机配对')
  return agentToken(token)
}

function claimedJobFromResponse(value) {
  if (!isRecord(value)) throw connectorError('invalid_response', '自动化服务返回了无效领取结果')
  if (Object.hasOwn(value, 'job')) {
    if (value.job === null) return null
    if (!isRecord(value.job)) throw connectorError('invalid_response', '自动化服务返回了无效任务')
    return value.job
  }
  if (Object.hasOwn(value, 'jobId')) return value
  throw connectorError('invalid_response', '自动化服务未返回任务状态')
}

function rawJobTracks(job) {
  const tracks = isRecord(job?.actionPayload) && Array.isArray(job.actionPayload.tracks)
    ? job.actionPayload.tracks
    : []
  return tracks.slice(0, MAX_TRACKS_PER_JOB)
}

function failedItemResults(job, message) {
  return rawJobTracks(job).map((track, sourceIndex) => ({
    sourceIndex,
    status: 'failed',
    ...(catalogId(track?.catalogId) ? { catalogId: catalogId(track.catalogId) } : {}),
    message,
  }))
}

function cancelledReport(job, message) {
  return {
    status: 'cancelled',
    itemResults: [],
    message,
    job,
  }
}

function reportableJob(job) {
  if (!isRecord(job)) throw connectorError('invalid_response', '自动化服务返回了无效任务')
  return {
    jobId: opaqueId(job.jobId, '任务编号'),
    // 服务端运行记录使用正整数 ID；Apple Music 的稳定运行标识来自 actionPayload.runId/jobId。
    runId: runIdentifier(job.runId),
    action: boundedText(job.action, '任务动作', 120, { required: true }),
    actionPayload: isRecord(job.actionPayload) ? job.actionPayload : null,
    leaseToken: agentToken(job.leaseToken),
    cancelRequested: job.cancelRequested === true,
  }
}

export function appleMusicAdapterPayloadForClaimedJob(value) {
  const job = reportableJob(value)
  if (job.action === 'apple_music.player.enqueue') {
    throw connectorError('unsupported_action', 'macOS Music 连接器不支持修改当前播放队列；请改用受管播放列表')
  }
  if (job.action !== 'apple_music.playlist') {
    throw connectorError('unsupported_action', '本机连接器拒绝未授权的自动化动作')
  }
  const payload = job.actionPayload
  if (!payload || payload.operation !== 'apple_music.playlist' || payload.targetMode !== 'managed_playlist') {
    throw connectorError('invalid_job', '自动化任务不符合受管播放列表执行策略')
  }
  const tracks = rawJobTracks(job)
  if (!tracks.length || !Array.isArray(payload.tracks) || payload.tracks.length > MAX_TRACKS_PER_JOB) {
    throw connectorError('invalid_job', `受管播放列表任务必须包含 1 到 ${MAX_TRACKS_PER_JOB} 首歌曲`)
  }
  const playlistName = boundedText(payload.playlistName ?? '', '播放列表名称', MAX_PLAYLIST_NAME_LENGTH)
  const adapterPayload = normalizeAppleMusicAction({
    operation: payload.operation,
    target: payload.targetMode,
    mode: payload.mode,
    matchStrategy: payload.matchStrategy,
    runId: payload.runId ?? payload.jobId ?? job.runId,
    ...(playlistName ? { playlistName } : {}),
    startPlayback: payload.startPlayback === true,
    tracks,
  })
  return { job, adapterPayload }
}

function itemStatusForAdapterStatus(status) {
  if (status === 'added' || status === 'already_present') return 'succeeded'
  if (status === 'missing' || status === 'ambiguous') return 'unresolved'
  if (status === 'not_applied') return 'skipped'
  return 'failed'
}

function itemMessageForStatus(status, adapterStatus) {
  if (status === 'succeeded') return '已加入受管播放列表'
  if (adapterStatus === 'not_applied') return '因同批歌曲未完成本机解析，未改动受管播放列表'
  if (adapterStatus === 'ambiguous') return '本机 Music 资料库存在多个匹配项；请在歌曲清单中补充专辑'
  if (status === 'unresolved') return '本机 Music 资料库中未找到匹配曲目'
  return 'Music 未能处理该曲目'
}

export function mapAppleMusicAdapterResult(result, tracks) {
  const sourceTracks = Array.isArray(tracks) ? tracks.slice(0, MAX_TRACKS_PER_JOB) : []
  const rawResults = Array.isArray(result?.results) ? result.results : []
  const byIndex = new Map()
  for (const entry of rawResults) {
    const index = Number(entry?.index)
    if (Number.isInteger(index) && index >= 0 && index < sourceTracks.length && !byIndex.has(index)) {
      byIndex.set(index, entry)
    }
  }
  const itemResults = sourceTracks.map((track, sourceIndex) => {
    const entry = byIndex.get(sourceIndex)
    const status = itemStatusForAdapterStatus(entry?.status)
    const resolvedCatalogId = catalogId(entry?.catalogId) || catalogId(track?.catalogId)
    return {
      sourceIndex,
      status,
      ...(resolvedCatalogId ? { catalogId: resolvedCatalogId } : {}),
      message: itemMessageForStatus(status, entry?.status),
    }
  })
  const succeeded = itemResults.filter((entry) => entry.status === 'succeeded').length
  const failures = itemResults.filter((entry) => entry.status === 'failed').length
  const unresolved = itemResults.filter((entry) => entry.status === 'unresolved').length
  const skipped = itemResults.filter((entry) => entry.status === 'skipped').length
  const playbackFailed = result?.playback === 'failed'
  const replacePreflightFailed = result?.replacePreflightFailed === true
  const status = replacePreflightFailed
    ? 'failed'
    : failures || playbackFailed
      ? (succeeded > 0 || unresolved > 0 ? 'partial' : 'failed')
      : (unresolved > 0 ? 'partial' : 'completed')
  const parts = [`已处理 ${sourceTracks.length} 首歌曲`, `成功 ${succeeded} 首`]
  if (unresolved) parts.push(`未匹配 ${unresolved} 首`)
  if (skipped) parts.push(`未执行 ${skipped} 首`)
  if (failures) parts.push(`失败 ${failures} 首`)
  if (playbackFailed) parts.push('播放未启动')
  if (replacePreflightFailed) parts.push('replace 预检失败，未改动受管播放列表')
  return { status, itemResults, message: parts.join('；') }
}

function safeAdapterFailureMessage(error) {
  if (error instanceof AppleMusicAutomationError) {
    if (error.code === 'unsupported_platform') return '当前设备不支持 macOS Music 自动化'
    if (error.code === 'timeout') return 'Music 自动化操作超时'
    if (error.code === 'adapter_unavailable') return '无法启动 macOS Music 自动化组件'
  }
  return 'macOS Music 未能完成本机自动化操作'
}

async function agentCommand(config, token, command, payload, options = {}) {
  const request = options.request ?? requestLocalAutomationApi
  return request(config.apiBase, command, {
    deviceId: config.deviceId,
    agentToken: token,
    ...payload,
  }, options)
}

async function reportClaimedJob(config, token, job, report, options = {}) {
  return agentCommand(config, token, 'agent_report_local_automation_job', {
    jobId: job.jobId,
    leaseToken: job.leaseToken,
    status: report.status,
    itemResults: report.itemResults,
    message: boundedText(report.message ?? '', '任务说明', 1_000),
  }, options)
}

export async function executeClaimedLocalAutomationJob(configValue, tokenValue, claimedJob, options = {}) {
  const config = normalizeLocalAutomationConnectorConfig(configValue)
  const token = agentToken(tokenValue)
  let job
  try {
    job = reportableJob(claimedJob)
  } catch (error) {
    throw connectorError('invalid_job', '自动化服务返回了无法安全回报的任务', { cause: error })
  }
  if (job.cancelRequested) {
    return reportClaimedJob(config, token, job, cancelledReport(job, '任务已在本机执行前取消'), options)
  }

  let prepared
  try {
    prepared = appleMusicAdapterPayloadForClaimedJob(job)
  } catch (error) {
    const message = error instanceof LocalAutomationConnectorError
      ? error.message
      : '自动化任务不符合本机安全执行策略'
    const itemResults = failedItemResults(job, message)
    if (!itemResults.length) {
      return reportClaimedJob(config, token, job, cancelledReport(job, '任务格式无效，未执行任何本机操作'), options)
    }
    return reportClaimedJob(config, token, job, { status: 'failed', itemResults, message }, options)
  }

  const running = await reportClaimedJob(config, token, job, {
    status: 'running',
    itemResults: [],
    message: 'macOS Music 适配器正在执行',
  }, options)
  if (running?.cancelRequested === true || running?.status === 'cancelled') {
    return reportClaimedJob(config, token, job, cancelledReport(job, '任务已在本机执行前取消'), options)
  }

  const executeAdapter = options.executeAdapter ?? executeManagedAppleMusicPlaylist
  try {
    const result = await executeAdapter(prepared.adapterPayload)
    const report = mapAppleMusicAdapterResult(result, prepared.adapterPayload.tracks)
    return reportClaimedJob(config, token, job, report, options)
  } catch (error) {
    const message = safeAdapterFailureMessage(error)
    return reportClaimedJob(config, token, job, {
      status: 'failed',
      itemResults: failedItemResults(job, message),
      message,
    }, options)
  }
}

export async function runLocalAutomationConnectorOnce(options = {}) {
  const config = options.config
    ? normalizeLocalAutomationConnectorConfig(options.config)
    : await readLocalAutomationConnectorConfig(options.configPath ?? defaultLocalAutomationConfigPath())
  const keychain = options.keychain ?? createMacKeychainStore(options)
  const token = await loadAgentToken(config, keychain)
  const heartbeat = await agentCommand(config, token, 'agent_heartbeat_local_automation_device', {
    agentVersion: config.agentVersion,
  }, options)
  if (heartbeat.ok !== true) throw connectorError('invalid_response', '自动化服务未确认本机连接器心跳')
  const claimed = claimedJobFromResponse(await agentCommand(
    config,
    token,
    'agent_claim_local_automation_job',
    {},
    options,
  ))
  if (!claimed) return { kind: 'idle', heartbeat }
  const result = await executeClaimedLocalAutomationJob(config, token, claimed, options)
  return { kind: 'job', jobId: opaqueId(claimed.jobId, '任务编号'), result }
}

export function localAutomationPollDelay(failureCount, options = {}) {
  const minimum = Math.max(500, Math.min(60_000, Number(options.pollMinMs) || LOCAL_AUTOMATION_POLL_MIN_MS))
  const maximum = Math.max(minimum, Math.min(5 * 60_000, Number(options.pollMaxMs) || LOCAL_AUTOMATION_POLL_MAX_MS))
  const failures = Math.max(0, Math.min(12, Math.floor(Number(failureCount) || 0)))
  return Math.min(maximum, minimum * (2 ** failures))
}

function waitForPoll(milliseconds, signal) {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolveWait) => {
    const timeout = setTimeout(cleanup, milliseconds)
    const abort = () => cleanup()
    function cleanup() {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
      resolveWait()
    }
    signal?.addEventListener('abort', abort, { once: true })
  })
}

export async function runLocalAutomationConnector(options = {}) {
  if (options.once === true) return runLocalAutomationConnectorOnce(options)
  const signal = options.signal
  const wait = options.wait ?? waitForPoll
  const onCycle = options.onCycle ?? (() => undefined)
  const onError = options.onError ?? (() => undefined)
  const maxCycles = Number.isInteger(options.maxCycles) ? Math.max(1, options.maxCycles) : Number.POSITIVE_INFINITY
  let failures = 0
  let cycles = 0
  while (!signal?.aborted && cycles < maxCycles) {
    let result = null
    try {
      result = await runLocalAutomationConnectorOnce(options)
      failures = 0
      onCycle(result)
    } catch (error) {
      failures += 1
      onError(error)
    }
    cycles += 1
    if (signal?.aborted || cycles >= maxCycles) break
    await wait(localAutomationPollDelay(failures, options), signal, result)
  }
  return { cycles, aborted: Boolean(signal?.aborted) }
}

export function parseLocalAutomationConnectorArgs(argv) {
  const values = [...argv]
  const command = values[0] && !values[0].startsWith('--') ? values.shift() : 'run'
  if (!['pair', 'run'].includes(command)) throw connectorError('invalid_input', '用法仅支持 pair 或 run')
  const options = { command }
  const permitted = command === 'pair'
    ? new Set(['--server', '--pairing-id', '--pairing-code', '--agent-version', '--config'])
    : new Set(['--once', '--agent-version', '--config', '--poll-min-ms', '--poll-max-ms'])
  for (let index = 0; index < values.length; index += 1) {
    const key = values[index]
    if (!permitted.has(key)) throw connectorError('invalid_input', `不支持的参数：${key}`)
    if (key === '--once') {
      options.once = true
      continue
    }
    const value = values[index + 1]
    if (value === undefined || value.startsWith('--')) throw connectorError('invalid_input', `${key}需要一个值`)
    index += 1
    if (key === '--server') options.apiBase = value
    if (key === '--pairing-id') options.pairingId = value
    if (key === '--pairing-code') options.pairingCode = value
    if (key === '--agent-version') options.agentVersion = value
    if (key === '--config') options.configPath = value
    if (key === '--poll-min-ms') options.pollMinMs = Number(value)
    if (key === '--poll-max-ms') options.pollMaxMs = Number(value)
  }
  return options
}

function printableError(error) {
  if (error instanceof LocalAutomationConnectorError || error instanceof AppleMusicAutomationError) return error.message
  return '本机自动化连接器发生未预期错误'
}

export async function runLocalAutomationConnectorCli(argv = process.argv.slice(2), options = {}) {
  const parsed = parseLocalAutomationConnectorArgs(argv)
  const write = options.write ?? ((line) => process.stdout.write(`${line}\n`))
  if (parsed.command === 'pair') {
    const result = await pairLocalAutomationConnector({ ...options, ...parsed })
    write(`已配对设备：${result.device.label}（${result.device.id}）`)
    write(`连接器配置：${result.configPath}`)
    return result
  }
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    const result = await runLocalAutomationConnector({
      ...options,
      ...parsed,
      signal: controller.signal,
      onCycle: (cycle) => {
        if (cycle.kind === 'job') write(`已完成本机自动化任务：${cycle.jobId}`)
      },
      onError: (error) => write(`本机自动化连接器：${printableError(error)}`),
    })
    if (parsed.once && result?.kind === 'idle') write('当前没有待执行的本机自动化任务')
    return result
  } finally {
    process.removeListener('SIGINT', stop)
    process.removeListener('SIGTERM', stop)
  }
}

const invokedAsScript = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (invokedAsScript) {
  runLocalAutomationConnectorCli().catch((error) => {
    process.stderr.write(`${printableError(error)}\n`)
    process.exitCode = 1
  })
}
