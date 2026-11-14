import { createHmac, randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { readFile } from 'node:fs/promises'
import { request as requestHttp } from 'node:http'
import { request as requestHttps } from 'node:https'
import { isIP } from 'node:net'
import { ensurePrivateFileMode, writePrivateTextFileAtomic } from '../utils/private-files.mjs'
import {
  OPEN_CAPABILITIES_CACHE_MS,
  OPEN_WEBHOOK_ALLOWED_HOSTS,
  OPEN_WEBHOOK_TIMEOUT_MS,
  openCapabilitiesPath,
} from './config.mjs'

const DEFAULT_WEBHOOK_EVENTS = ['*']
export const OPEN_WEBHOOK_SIGNATURE_VERSION = 'v1'
let settingsCache = null
let settingsCacheExpiresAt = 0
let settingsLoadPromise = null
let settingsWriteQueue = Promise.resolve()
let settingsRevision = 0

function normalizedWebhookHostname(hostname) {
  return `${hostname ?? ''}`.replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '').toLowerCase()
}

export function normalizeOpenCapabilitySettings(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const webhook = source.webhook && typeof source.webhook === 'object' && !Array.isArray(source.webhook)
    ? source.webhook
    : {}
  const events = Array.isArray(webhook.events)
    ? webhook.events.map((entry) => `${entry}`.trim()).filter(Boolean)
    : DEFAULT_WEBHOOK_EVENTS
  return {
    webhook: {
      enabled: Boolean(webhook.enabled),
      url: normalizeWebhookUrl(webhook.url),
      secret: `${webhook.secret ?? ''}`.trim().slice(0, 240),
      events: events.length ? [...new Set(events)].slice(0, 80) : DEFAULT_WEBHOOK_EVENTS,
    },
  }
}

function normalizeWebhookUrl(value) {
  const url = `${value ?? ''}`.trim()
  if (!url) return ''
  if (url.length > 2048) throw new Error('Webhook 地址过长')
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('Webhook 地址格式不正确')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Webhook 地址仅支持 HTTP/HTTPS')
  }
  if (parsed.username || parsed.password) {
    throw new Error('Webhook 地址不能包含用户名或密码')
  }
  if (
    OPEN_WEBHOOK_ALLOWED_HOSTS.length &&
    !OPEN_WEBHOOK_ALLOWED_HOSTS.includes(normalizedWebhookHostname(parsed.hostname))
  ) {
    throw new Error('Webhook 主机不在允许列表')
  }
  if (!OPEN_WEBHOOK_ALLOWED_HOSTS.length && webhookHostIsPrivate(parsed.hostname)) {
    throw new Error('Webhook 地址默认不允许指向本机或内网主机，请配置 OPEN_WEBHOOK_ALLOWED_HOSTS 后再使用')
  }
  parsed.hash = ''
  return parsed.toString()
}

export function webhookHostIsPrivate(hostname) {
  const host = normalizedWebhookHostname(hostname)
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return true
  const version = isIP(host)
  if (version === 4) return ipv4IsPrivate(host)
  if (version === 6) {
    if (host === '::' || host === '::1') return true
    const mappedIpv4 = ipv4FromMappedIpv6(host)
    if (mappedIpv4) return ipv4IsPrivate(mappedIpv4)
    const firstGroup = Number.parseInt(host.split(':', 1)[0] || '0', 16)
    return (
      (firstGroup & 0xfe00) === 0xfc00 ||
      (firstGroup & 0xffc0) === 0xfe80 ||
      (firstGroup & 0xffc0) === 0xfec0 ||
      (firstGroup & 0xff00) === 0xff00
    )
  }
  return false
}

function ipv4FromMappedIpv6(host) {
  if (!host.startsWith('::ffff:')) return ''
  const suffix = host.slice('::ffff:'.length)
  if (suffix.includes('.')) return suffix
  const parts = suffix.split(':').filter(Boolean)
  if (parts.length < 2) return ''
  const high = Number.parseInt(parts[parts.length - 2], 16)
  const low = Number.parseInt(parts[parts.length - 1], 16)
  if (!Number.isInteger(high) || !Number.isInteger(low) || high < 0 || high > 0xffff || low < 0 || low > 0xffff) {
    return ''
  }
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`
}

function ipv4IsPrivate(value) {
  const parts = value.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b] = parts
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && parts[2] === 0) ||
    (a === 192 && b === 0 && parts[2] === 2) ||
    (a === 192 && b === 88 && parts[2] === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && parts[2] === 100) ||
    (a === 203 && b === 0 && parts[2] === 113) ||
    a >= 224
  )
}

async function assertWebhookTargetAllowed(url) {
  const parsed = new URL(url)
  const hostname = normalizedWebhookHostname(parsed.hostname)
  const allowlisted = OPEN_WEBHOOK_ALLOWED_HOSTS.includes(hostname)
  if (OPEN_WEBHOOK_ALLOWED_HOSTS.length && !allowlisted) {
    throw new Error('Webhook 主机不在允许列表')
  }
  const literalFamily = isIP(hostname)
  if (webhookHostIsPrivate(hostname)) {
    if (!allowlisted || !literalFamily) {
      throw new Error('Webhook 地址默认不允许指向本机或内网主机。内网目标请把字面量 IP 写入 OPEN_WEBHOOK_ALLOWED_HOSTS')
    }
    return [{ address: hostname, family: literalFamily }]
  }
  if (literalFamily) return [{ address: hostname, family: literalFamily }]
  let addresses
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true })
  } catch {
    throw new Error('Webhook 主机无法解析')
  }
  if (!addresses.length) throw new Error('Webhook 主机无法解析')
  if (addresses.some((entry) => webhookHostIsPrivate(entry.address))) {
    // 允许列表里的域名仍要钉住本次解析；解析到内网默认拒绝，避免保存后 DNS 改指向元数据地址。
    if (allowlisted && /^(1|true|yes)$/i.test(process.env.OPEN_WEBHOOK_ALLOW_PRIVATE_DNS ?? '')) return addresses
    throw new Error('Webhook 主机解析到本机或内网地址')
  }
  return addresses
}

export function createPinnedLookup(addresses) {
  const pinned = addresses.map((entry) => ({
    address: entry.address,
    family: Number(entry.family),
  }))
  return (_hostname, options, callback) => {
    const family = typeof options === 'object' ? Number(options.family ?? 0) : Number(options ?? 0)
    const candidates = family ? pinned.filter((entry) => entry.family === family) : pinned
    if (!candidates.length) {
      callback(new Error('Webhook 主机没有可用的已校验地址'))
      return
    }
    if (typeof options === 'object' && options.all) {
      callback(null, candidates)
      return
    }
    callback(null, candidates[0].address, candidates[0].family)
  }
}

function sendWebhookRequest(url, headers, body, signal, addresses) {
  const parsed = new URL(url)
  const transport = parsed.protocol === 'https:' ? requestHttps : requestHttp
  return new Promise((resolve, reject) => {
    const request = transport(parsed, {
      method: 'POST',
      headers: {
        ...headers,
        'content-length': Buffer.byteLength(body),
      },
      signal,
      // 将连接固定到刚刚通过校验的 DNS 结果，避免校验后重新解析到内网地址。
      ...(addresses ? { lookup: createPinnedLookup(addresses) } : {}),
    }, (response) => {
      response.once('error', reject)
      response.once('end', () => {
        resolve({
          ok: response.statusCode >= 200 && response.statusCode < 300,
          status: response.statusCode ?? 0,
          statusText: response.statusMessage ?? '',
        })
      })
      response.resume()
    })
    request.once('error', reject)
    request.end(body)
  })
}

async function readOpenCapabilitySettings() {
  try {
    const settings = normalizeOpenCapabilitySettings(JSON.parse(await readFile(openCapabilitiesPath, 'utf8')))
    await ensurePrivateFileMode(openCapabilitiesPath)
    return settings
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    return normalizeOpenCapabilitySettings()
  }
}

export async function loadOpenCapabilitySettings() {
  if (settingsCache && Date.now() < settingsCacheExpiresAt) return settingsCache
  if (!settingsLoadPromise) {
    const revision = settingsRevision
    settingsLoadPromise = readOpenCapabilitySettings().then((settings) => {
      // 较早启动的读盘不能在保存完成后把缓存回退到旧密钥。
      if (revision !== settingsRevision) return settingsCache
      settingsCache = settings
      settingsCacheExpiresAt = Date.now() + OPEN_CAPABILITIES_CACHE_MS
      return settings
    }).finally(() => {
      settingsLoadPromise = null
    })
  }
  return settingsLoadPromise
}

export function publicOpenCapabilitySettings(settings) {
  const normalized = normalizeOpenCapabilitySettings(settings)
  return {
    ...normalized,
    webhook: {
      ...normalized.webhook,
      secret: '',
      secretConfigured: Boolean(normalized.webhook.secret),
    },
  }
}

export function resolveOpenCapabilitySettingsWithCurrent(settings, currentSettings) {
  const current = normalizeOpenCapabilitySettings(currentSettings)
  const source = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {}
  const webhook = source.webhook && typeof source.webhook === 'object' && !Array.isArray(source.webhook)
    ? source.webhook
    : {}
  const secret = `${webhook.secret ?? ''}`.trim()
  return normalizeOpenCapabilitySettings({
    ...source,
    webhook: {
      ...webhook,
      secret: secret || (webhook.secretConfigured ? current.webhook.secret : ''),
    },
  })
}

export async function resolveOpenCapabilitySettings(settings) {
  return resolveOpenCapabilitySettingsWithCurrent(settings, await loadOpenCapabilitySettings())
}

export async function saveOpenCapabilitySettings(settings) {
  const pending = settingsWriteQueue.then(async () => {
    // 密钥保留逻辑在写队列内读取最新配置，原子替换避免并发写入或读到半份 JSON。
    const normalized = resolveOpenCapabilitySettingsWithCurrent(settings, await readOpenCapabilitySettings())
    await writePrivateTextFileAtomic(openCapabilitiesPath, `${JSON.stringify(normalized, null, 2)}\n`)
    settingsCache = normalized
    settingsCacheExpiresAt = Date.now() + OPEN_CAPABILITIES_CACHE_MS
    settingsRevision += 1
    return normalized
  })
  settingsWriteQueue = pending.catch(() => undefined)
  return pending
}

export function webhookAllowed(events, command) {
  if (events.includes('*') || events.includes(command)) return true
  return events.includes(`${command}`.split('_')[0] + ':*')
}

function webhookHeaders(delivery, attempt = 1) {
  const headers = {
    'content-type': 'application/json',
    'x-rts-event': delivery.event,
    'x-rts-event-id': delivery.eventId,
    'x-rts-signature-version': delivery.signatureVersion,
    'x-rts-delivery-attempt': `${attempt}`,
  }
  if (delivery.signature) headers['x-rts-signature'] = delivery.signature
  return headers
}

export function createOpenWebhookDelivery(settings, event, payload, options = {}) {
  if (!settings.webhook.url) throw new Error('请先填写 Webhook 地址')
  const eventId = options.eventId ?? randomUUID()
  const sentAt = options.sentAt ?? new Date().toISOString()
  const body = JSON.stringify({
    eventId,
    event,
    sentAt,
    signatureVersion: OPEN_WEBHOOK_SIGNATURE_VERSION,
    payload,
  })
  return {
    eventId,
    event,
    sentAt,
    targetUrl: settings.webhook.url,
    body,
    signatureVersion: OPEN_WEBHOOK_SIGNATURE_VERSION,
    signature: settings.webhook.secret
      ? `sha256=${createHmac('sha256', settings.webhook.secret).update(body).digest('hex')}`
      : '',
  }
}

export async function sendOpenWebhookDelivery(delivery, options = {}) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), OPEN_WEBHOOK_TIMEOUT_MS)
  try {
    const addresses = await Promise.race([
      (options.resolveTarget ?? assertWebhookTargetAllowed)(delivery.targetUrl),
      new Promise((_, reject) => {
        controller.signal.addEventListener('abort', () => {
          const error = new Error('Webhook 请求超时')
          error.name = 'AbortError'
          reject(error)
        }, { once: true })
      }),
    ])
    const response = await (options.sendRequest ?? sendWebhookRequest)(
      delivery.targetUrl,
      webhookHeaders(delivery, options.attempt),
      delivery.body,
      controller.signal,
      addresses,
    )
    if (response.status >= 300 && response.status < 400) {
      const error = new Error('Webhook 地址不允许重定向，请填写最终地址')
      error.webhookPermanent = true
      throw error
    }
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      message: response.ok ? 'Webhook 回调已发送' : `Webhook 返回 ${response.status}`,
    }
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Webhook 请求超时', { cause: error })
    throw error
  } finally {
    clearTimeout(timeoutId)
  }
}

export async function testOpenWebhook(settings, options) {
  const normalized = normalizeOpenCapabilitySettings(settings)
  if (!normalized.webhook.url) throw new Error('请先填写 Webhook 地址')
  const delivery = createOpenWebhookDelivery(normalized, 'test', {
    message: 'random-token-studio webhook test',
  })
  return sendOpenWebhookDelivery(delivery, options)
}
