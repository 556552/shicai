import { createHmac } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { readFile } from 'node:fs/promises'
import { isIP } from 'node:net'
import { ensurePrivateFileMode, writePrivateTextFile } from '../utils/private-files.mjs'
import {
  OPEN_WEBHOOK_ALLOWED_HOSTS,
  OPEN_WEBHOOK_TIMEOUT_MS,
  openCapabilitiesPath,
} from './config.mjs'

const DEFAULT_WEBHOOK_EVENTS = ['*']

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
    !OPEN_WEBHOOK_ALLOWED_HOSTS.includes(parsed.hostname.toLowerCase())
  ) {
    throw new Error('Webhook 主机不在允许列表')
  }
  if (!OPEN_WEBHOOK_ALLOWED_HOSTS.length && webhookHostIsPrivate(parsed.hostname)) {
    throw new Error('Webhook 地址默认不允许指向本机或内网主机，请配置 OPEN_WEBHOOK_ALLOWED_HOSTS 后再使用')
  }
  parsed.hash = ''
  return parsed.toString()
}

function webhookHostIsPrivate(hostname) {
  const host = `${hostname ?? ''}`.replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '').toLowerCase()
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
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  )
}

async function assertWebhookTargetAllowed(url) {
  if (OPEN_WEBHOOK_ALLOWED_HOSTS.length) return
  const parsed = new URL(url)
  if (webhookHostIsPrivate(parsed.hostname)) {
    throw new Error('Webhook 地址默认不允许指向本机或内网主机，请配置 OPEN_WEBHOOK_ALLOWED_HOSTS 后再使用')
  }
  if (isIP(parsed.hostname)) return
  let addresses
  try {
    addresses = await lookup(parsed.hostname, { all: true, verbatim: true })
  } catch {
    throw new Error('Webhook 主机无法解析')
  }
  if (addresses.some((entry) => webhookHostIsPrivate(entry.address))) {
    throw new Error('Webhook 主机解析到本机或内网地址，请配置 OPEN_WEBHOOK_ALLOWED_HOSTS 后再使用')
  }
}

export async function loadOpenCapabilitySettings() {
  try {
    const settings = normalizeOpenCapabilitySettings(JSON.parse(await readFile(openCapabilitiesPath, 'utf8')))
    await ensurePrivateFileMode(openCapabilitiesPath)
    return settings
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    return normalizeOpenCapabilitySettings()
  }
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
  const normalized = await resolveOpenCapabilitySettings(settings)
  await writePrivateTextFile(openCapabilitiesPath, `${JSON.stringify(normalized, null, 2)}\n`)
  return normalized
}

function webhookAllowed(events, command) {
  if (events.includes('*') || events.includes(command)) return true
  return events.includes(`${command}`.split('_')[0] + ':*')
}

function webhookHeaders(settings, event, body) {
  const headers = {
    'content-type': 'application/json',
    'x-rts-event': event,
  }
  if (settings.webhook.secret) {
    headers['x-rts-signature'] = `sha256=${createHmac('sha256', settings.webhook.secret).update(body).digest('hex')}`
  }
  return headers
}

async function postOpenWebhook(settings, event, payload) {
  if (!settings.webhook.url) throw new Error('请先填写 Webhook 地址')
  await assertWebhookTargetAllowed(settings.webhook.url)
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), OPEN_WEBHOOK_TIMEOUT_MS)
  const body = JSON.stringify({
    event,
    sentAt: new Date().toISOString(),
    payload,
  })
  try {
    const response = await fetch(settings.webhook.url, {
      method: 'POST',
      headers: webhookHeaders(settings, event, body),
      body,
      signal: controller.signal,
      // 重定向目标不会继承上面的主机与 DNS 校验，Webhook 必须直接填写最终地址。
      redirect: 'manual',
    })
    if (response.status >= 300 && response.status < 400) {
      throw new Error('Webhook 地址不允许重定向，请填写最终地址')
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

export async function notifyOpenWebhook(command, payload) {
  const settings = await loadOpenCapabilitySettings()
  if (!settings.webhook.enabled || !settings.webhook.url || !webhookAllowed(settings.webhook.events, command)) {
    return { ok: true, skipped: true }
  }
  return postOpenWebhook(settings, command, payload)
}

export async function testOpenWebhook(settings) {
  const normalized = normalizeOpenCapabilitySettings(settings)
  if (!normalized.webhook.url) throw new Error('请先填写 Webhook 地址')
  return postOpenWebhook(normalized, 'test', {
    message: 'random-token-studio webhook test',
  })
}
