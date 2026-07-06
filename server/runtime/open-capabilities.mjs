import { createHmac } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { openCapabilitiesPath } from './config.mjs'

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
      url: `${webhook.url ?? ''}`.trim(),
      secret: `${webhook.secret ?? ''}`.trim(),
      events: events.length ? [...new Set(events)].slice(0, 80) : DEFAULT_WEBHOOK_EVENTS,
    },
  }
}

export async function loadOpenCapabilitySettings() {
  try {
    return normalizeOpenCapabilitySettings(JSON.parse(await readFile(openCapabilitiesPath, 'utf8')))
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    return normalizeOpenCapabilitySettings()
  }
}

export async function saveOpenCapabilitySettings(settings) {
  const normalized = normalizeOpenCapabilitySettings(settings)
  await mkdir(path.dirname(openCapabilitiesPath), { recursive: true })
  await writeFile(openCapabilitiesPath, `${JSON.stringify(normalized, null, 2)}\n`)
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
  const body = JSON.stringify({
    event,
    sentAt: new Date().toISOString(),
    payload,
  })
  const response = await fetch(settings.webhook.url, {
    method: 'POST',
    headers: webhookHeaders(settings, event, body),
    body,
  })
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    message: response.ok ? 'Webhook 回调已发送' : `Webhook 返回 ${response.status}`,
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
