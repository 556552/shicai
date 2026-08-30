import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSqliteConnection } from '../db/sqlite.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import {
  createOpenWebhookDelivery,
  sendOpenWebhookDelivery,
} from './open-capabilities.mjs'
import {
  enqueueOpenWebhookAfterCommit,
  webhookDeliveryFailurePolicy,
  webhookRetryDelayMs,
  runWebhookDeliveryOnce,
} from './webhook-delivery.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

const settings = {
  webhook: {
    enabled: true,
    url: 'https://example.com/webhook',
    secret: 'test-secret',
    events: ['*'],
  },
}

test('webhook delivery keeps a stable event id, body and versioned signature', async () => {
  const delivery = createOpenWebhookDelivery(settings, 'add_items', { command: 'add_items' }, {
    eventId: '8c4f6c44-a246-4bba-965d-80cb7d304b6d',
    sentAt: '2026-07-30T08:00:00.000Z',
  })
  const body = JSON.parse(delivery.body)
  assert.equal(body.eventId, delivery.eventId)
  assert.equal(body.signatureVersion, 'v1')
  assert.equal(
    delivery.signature,
    `sha256=${createHmac('sha256', settings.webhook.secret).update(delivery.body).digest('hex')}`,
  )

  let request
  const result = await sendOpenWebhookDelivery(delivery, {
    attempt: 3,
    resolveTarget: async () => [{ address: '93.184.216.34', family: 4 }],
    sendRequest: async (url, headers, sentBody) => {
      request = { url, headers, body: sentBody }
      return { ok: true, status: 204, statusText: 'No Content' }
    },
  })
  assert.equal(result.ok, true)
  assert.equal(request.body, delivery.body)
  assert.equal(request.headers['x-rts-event-id'], delivery.eventId)
  assert.equal(request.headers['x-rts-signature-version'], 'v1')
  assert.equal(request.headers['x-rts-delivery-attempt'], '3')
  assert.equal(request.headers['x-rts-signature'], delivery.signature)
})

test('webhook retry policy uses bounded exponential backoff', () => {
  assert.equal(webhookRetryDelayMs(1, { baseMs: 1000, maxMs: 8000 }), 1000)
  assert.equal(webhookRetryDelayMs(2, { baseMs: 1000, maxMs: 8000 }), 2000)
  assert.equal(webhookRetryDelayMs(20, { baseMs: 1000, maxMs: 8000 }), 8000)

  assert.equal(webhookDeliveryFailurePolicy({
    attempt: 1,
    maxAttempts: 3,
    response: { status: 503 },
  }, { baseMs: 1000, maxMs: 8000 }).retryable, true)
  assert.equal(webhookDeliveryFailurePolicy({
    attempt: 1,
    maxAttempts: 3,
    response: { status: 400 },
  }).deadLetter, true)
  assert.equal(webhookDeliveryFailurePolicy({
    attempt: 3,
    maxAttempts: 3,
    response: { status: 503 },
  }).deadLetter, true)
})

test('a committed command stays successful when webhook enqueue fails', async () => {
  const audits = []
  const reportedErrors = []
  const result = await (async () => {
    const commandResult = { id: 42, message: 'saved' }
    audits.push({ command: 'add_items', status: 'ok' })
    const queued = await enqueueOpenWebhookAfterCommit('add_items', {
      command: 'add_items',
      requestId: 'request-after-commit',
    }, {
      enqueue: async () => { throw new Error('queue unavailable') },
      onError: async (error) => { reportedErrors.push(error) },
    })
    assert.deepEqual(queued, { ok: false, queued: false, error: 'queue unavailable' })
    return commandResult
  })()

  assert.deepEqual(result, { id: 42, message: 'saved' })
  assert.deepEqual(audits, [{ command: 'add_items', status: 'ok' }])
  assert.equal(reportedErrors.length, 1)
  assert.equal(reportedErrors[0].code, 'WEBHOOK_ENQUEUE_FAILED')
  assert.match(reportedErrors[0].message, /add_items.*queue unavailable/)
})

test('webhook delivery commands validate log filters and event ids', () => {
  assert.deepEqual(
    validateCommandPayload('load_webhook_deliveries', { status: 'dead_letter', limit: 20 }),
    { status: 'dead_letter', limit: 20 },
  )
  assert.throws(
    () => validateCommandPayload('load_webhook_deliveries', { status: 'unknown' }),
    /状态不支持/,
  )
  assert.deepEqual(
    validateCommandPayload('retry_webhook_delivery', {
      eventId: '8c4f6c44-a246-4bba-965d-80cb7d304b6d',
    }),
    { eventId: '8c4f6c44-a246-4bba-965d-80cb7d304b6d' },
  )
})

test('webhook worker persists successful attempts and permanent failures', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-webhook-worker-'))
  const connection = await createSqliteConnection({
    driver: 'sqlite',
    path: path.join(directory, 'worker.sqlite3'),
  })
  try {
    await SCHEMA_MIGRATIONS.find((entry) => entry.name === 'reliable_webhook_delivery').up(connection)
    const withConfiguredConn = (handler) => handler(connection)
    const successful = createOpenWebhookDelivery(settings, 'add_items', { command: 'add_items' })
    await connection.execute(
      `INSERT INTO webhook_deliveries
        (event_id, event_name, target_url, body_json, signature_version, signature, status,
         attempt_count, max_attempts, next_attempt_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 3, CURRENT_TIMESTAMP)`,
      [
        successful.eventId,
        successful.event,
        successful.targetUrl,
        successful.body,
        successful.signatureVersion,
        successful.signature,
      ],
    )
    assert.equal(await runWebhookDeliveryOnce({
      withConfiguredConn,
      resolveTarget: async () => [{ address: '93.184.216.34', family: 4 }],
      sendRequest: async () => ({ ok: true, status: 204, statusText: 'No Content' }),
    }), 1)
    const [[delivered]] = await connection.query(
      'SELECT status, attempt_count, last_http_status FROM webhook_deliveries WHERE event_id = ?',
      [successful.eventId],
    )
    assert.deepEqual(
      { status: delivered.status, attempts: Number(delivered.attempt_count), httpStatus: Number(delivered.last_http_status) },
      { status: 'delivered', attempts: 1, httpStatus: 204 },
    )

    const rejected = createOpenWebhookDelivery(settings, 'delete_item', { command: 'delete_item' })
    await connection.execute(
      `INSERT INTO webhook_deliveries
        (event_id, event_name, target_url, body_json, signature_version, signature, status,
         attempt_count, max_attempts, next_attempt_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 3, CURRENT_TIMESTAMP)`,
      [
        rejected.eventId,
        rejected.event,
        rejected.targetUrl,
        rejected.body,
        rejected.signatureVersion,
        rejected.signature,
      ],
    )
    assert.equal(await runWebhookDeliveryOnce({
      withConfiguredConn,
      resolveTarget: async () => [{ address: '93.184.216.34', family: 4 }],
      sendRequest: async () => ({ ok: false, status: 400, statusText: 'Bad Request' }),
    }), 1)
    const [[deadLetter]] = await connection.query(
      'SELECT status, attempt_count, last_http_status FROM webhook_deliveries WHERE event_id = ?',
      [rejected.eventId],
    )
    assert.deepEqual(
      { status: deadLetter.status, attempts: Number(deadLetter.attempt_count), httpStatus: Number(deadLetter.last_http_status) },
      { status: 'dead_letter', attempts: 1, httpStatus: 400 },
    )
    const [attempts] = await connection.query(
      'SELECT outcome FROM webhook_delivery_attempts WHERE event_id IN (?, ?) ORDER BY id',
      [successful.eventId, rejected.eventId],
    )
    assert.deepEqual(attempts.map((attempt) => attempt.outcome), ['delivered', 'dead_letter'])

    const transient = createOpenWebhookDelivery(settings, 'save_generation_history', { command: 'save_generation_history' })
    await connection.execute(
      `INSERT INTO webhook_deliveries
        (event_id, event_name, target_url, body_json, signature_version, signature, status,
         attempt_count, max_attempts, next_attempt_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 3, CURRENT_TIMESTAMP)`,
      [
        transient.eventId,
        transient.event,
        transient.targetUrl,
        transient.body,
        transient.signatureVersion,
        transient.signature,
      ],
    )
    const sentRequests = []
    assert.equal(await runWebhookDeliveryOnce({
      withConfiguredConn,
      resolveTarget: async () => [{ address: '93.184.216.34', family: 4 }],
      sendRequest: async (_url, headers, body) => {
        sentRequests.push({ headers, body })
        return { ok: false, status: 503, statusText: 'Unavailable' }
      },
    }), 1)
    const [[waitingRetry]] = await connection.query(
      'SELECT status, attempt_count, next_attempt_at FROM webhook_deliveries WHERE event_id = ?',
      [transient.eventId],
    )
    assert.equal(waitingRetry.status, 'retry')
    assert.equal(Number(waitingRetry.attempt_count), 1)
    assert.ok(waitingRetry.next_attempt_at)
    await connection.execute(
      'UPDATE webhook_deliveries SET next_attempt_at = CURRENT_TIMESTAMP WHERE event_id = ?',
      [transient.eventId],
    )
    assert.equal(await runWebhookDeliveryOnce({
      withConfiguredConn,
      resolveTarget: async () => [{ address: '93.184.216.34', family: 4 }],
      sendRequest: async (_url, headers, body) => {
        sentRequests.push({ headers, body })
        return { ok: true, status: 204, statusText: 'No Content' }
      },
    }), 1)
    assert.deepEqual(sentRequests.map((request) => request.headers['x-rts-delivery-attempt']), ['1', '2'])
    assert.ok(sentRequests.every((request) => request.headers['x-rts-event-id'] === transient.eventId))
    assert.ok(sentRequests.every((request) => request.body === transient.body))
    const [retryAttempts] = await connection.query(
      'SELECT outcome FROM webhook_delivery_attempts WHERE event_id = ? ORDER BY id',
      [transient.eventId],
    )
    assert.deepEqual(retryAttempts.map((attempt) => attempt.outcome), ['retry', 'delivered'])
  } finally {
    await connection.end()
    await rm(directory, { recursive: true, force: true })
  }
})
