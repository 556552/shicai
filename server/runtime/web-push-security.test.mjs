import assert from 'node:assert/strict'
import { createECDH, randomBytes } from 'node:crypto'
import dnsPromises from 'node:dns/promises'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import test, { after } from 'node:test'
import webPush from 'web-push'

const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-push-security-'))
process.env.APP_DATA_DIR = directory
process.env.BACKUP_DIR = path.join(directory, 'backups')
process.env.WEB_PUSH_ALLOWED_PORTS = '443,8443'
const vapid = webPush.generateVAPIDKeys()
process.env.WEB_PUSH_VAPID_PUBLIC_KEY = vapid.publicKey
process.env.WEB_PUSH_VAPID_PRIVATE_KEY = vapid.privateKey
after(() => rm(directory, { recursive: true, force: true }))
const { registerWebPushSubscription, sendWebPushNotification } = await import('./memory-notifications.mjs')
const { resolveWebPushEndpoint } = await import('./web-push-transport.mjs')
const { createNotificationsRepository } = await import('../domain/notifications.repository.mjs')
const ecdh = createECDH('prime256v1')
ecdh.generateKeys()
const subscription = (endpoint) => ({ endpoint, keys: {
  p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url'),
} })

function interceptHttps(t, inspect = () => undefined, statusCode = 201) {
  let requests = 0
  t.mock.method(https, 'request', (options, callback) => {
    requests++
    inspect(options)
    const request = new EventEmitter()
    request.write = () => true
    request.destroy = () => request
    request.end = () => queueMicrotask(() => {
      const response = new PassThrough()
      response.statusCode = statusCode
      response.headers = {}
      callback(response)
      response.end()
    })
    return request
  })
  return () => requests
}

test('Web Push registration rejects private IPv4/IPv6, URL credentials and unapproved ports before writing', async (t) => {
  for (const endpoint of [
    'https://127.0.0.1/push', 'https://10.0.0.1/push', 'https://169.254.169.254/push',
    'https://[::1]/push', 'https://[::ffff:127.0.0.1]/push', 'https://[fc00::1]/push',
    'https://localhost/push', 'https://user:password@8.8.8.8/push', 'https://8.8.8.8:9443/push',
    'http://8.8.8.8/push',
  ]) await t.test(endpoint, async () => {
    let writes = 0
    await assert.rejects(registerWebPushSubscription({ execute: async () => { writes++; return [{ affectedRows: 1 }] } }, subscription(endpoint)), /Web Push/)
    assert.equal(writes, 0)
  })
})

test('stored private Web Push subscriptions are revalidated before HTTPS transport', async (t) => {
  const requests = interceptHttps(t)
  await assert.rejects(sendWebPushNotification(subscription('https://127.0.0.1/push'), 'reminder'), /Web Push/)
  assert.equal(requests(), 0)
})

test('caller proxy and agent options cannot replace the validated Web Push transport', async (t) => {
  const requests = interceptHttps(t)
  const agent = new https.Agent()
  try {
    for (const options of [{ proxy: 'http://127.0.0.1:8080' }, { agent }]) {
      await assert.rejects(sendWebPushNotification(subscription('https://8.8.8.8/push'), 'reminder', options), /Web Push/)
    }
    assert.equal(requests(), 0)
  } finally { agent.destroy() }
})

function mockDns(t, handler) {
  const original = dnsPromises.lookup
  t.mock.method(dnsPromises, 'lookup', handler)
  syncBuiltinESMExports()
  t.after(() => { dnsPromises.lookup = original; syncBuiltinESMExports() })
}

test('DNS with any private IPv4/IPv6 result is rejected, including mixed public answers', async () => {
  for (const address of ['192.168.1.1', '::1', 'fe80::1', 'fc00::8.8.8.8', '::ffff:192.168.1.1']) {
    await assert.rejects(resolveWebPushEndpoint('https://push.audit.example/subscribe', {
      lookupHost: async () => [{ address: '8.8.8.8', family: 4 }, { address, family: address.includes(':') ? 6 : 4 }],
    }), /Web Push.*内网/)
  }
  await assert.rejects(resolveWebPushEndpoint('https://push.audit.example/subscribe', { lookupHost: async () => [] }), /公网地址/)
})

test('registration and delivery independently resolve DNS, rejecting a subscription that moves into a private network', async (t) => {
  let lookups = 0
  mockDns(t, async () => [{ address: ++lookups === 1 ? '8.8.8.8' : '127.0.0.1', family: 4 }])
  let writes = 0
  const entry = subscription('https://push.audit.example/subscribe')
  await registerWebPushSubscription({ execute: async () => { writes++; return [{ affectedRows: 1 }] } }, entry)
  const requests = interceptHttps(t)
  await assert.rejects(sendWebPushNotification(entry, 'reminder'), /Web Push.*内网/)
  assert.equal(writes, 1)
  assert.equal(lookups, 2)
  assert.equal(requests(), 0)
})

test('real web-push retains VAPID/encryption and uses the pinned agent for public self-hosted HTTPS', async (t) => {
  let lookups = 0
  mockDns(t, async () => [{ address: ++lookups === 1 ? '8.8.8.8' : '127.0.0.1', family: 4 }])
  let destroyed = false
  const requests = interceptHttps(t, (options) => {
    assert.equal(options.hostname, 'push.audit.example')
    assert.equal(options.port, '8443')
    assert.equal(options.path, '/custom/push?subscription=fixture')
    assert.equal(options.method, 'POST')
    assert.match(options.headers.Authorization, /^vapid /)
    assert.equal(options.headers['Content-Encoding'], 'aes128gcm')
    assert.equal(options.headers.TTL, 60)
    assert.equal(options.headers.Urgency, 'low')
    assert.ok(options.agent instanceof https.Agent)
    assert.notEqual(options.agent.options.rejectUnauthorized, false)
    options.agent.options.lookup('push.audit.example', { all: true }, (error, addresses) => {
      assert.ifError(error)
      assert.deepEqual(addresses, [{ address: '8.8.8.8', family: 4 }])
    })
    const destroy = options.agent.destroy.bind(options.agent)
    options.agent.destroy = () => { destroyed = true; destroy() }
  })
  const result = await sendWebPushNotification(subscription('https://push.audit.example:8443/custom/push?subscription=fixture'), 'reminder', { TTL: 60, urgency: 'low' })
  assert.equal(result.statusCode, 201)
  assert.equal(lookups, 1, 'transport must use the validated addresses without resolving again')
  assert.equal(requests(), 1)
  assert.equal(destroyed, true)
})

test('public IPv6 subscriptions remain usable and redirects/failures do not retain the agent', async (t) => {
  let writes = 0
  const entry = subscription('https://[2606:4700:4700::1111]/push')
  await registerWebPushSubscription({ execute: async () => { writes++; return [{ affectedRows: 1 }] } }, entry)
  assert.equal(writes, 1)
  for (const statusCode of [302, 503]) await t.test(String(statusCode), async (subtest) => {
    let destroyed = false
    const requests = interceptHttps(subtest, (options) => {
      assert.equal(options.hostname, '2606:4700:4700::1111')
      const destroy = options.agent.destroy.bind(options.agent)
      options.agent.destroy = () => { destroyed = true; destroy() }
    }, statusCode)
    await assert.rejects(sendWebPushNotification(entry, 'reminder'), { statusCode })
    assert.equal(requests(), 1)
    assert.equal(destroyed, true)
  })
})

test('DNS resolution is bounded even when the resolver never returns', async () => {
  await assert.rejects(resolveWebPushEndpoint('https://push.audit.example/subscribe', {
    timeoutMs: 5, lookupHost: () => new Promise(() => undefined),
  }), { statusCode: 504 })
})

test('slow registration DNS resolution does not hold the repository database lease', async (t) => {
  let resumeDns
  let startedDns
  const resolving = new Promise((resolve) => { startedDns = resolve })
  const ready = new Promise((resolve) => { resumeDns = resolve })
  let leased = false
  let leases = 0
  let writes = 0
  mockDns(t, async () => { startedDns(); await ready; assert.equal(leased, false); return [{ address: '8.8.8.8', family: 4 }] })
  const repository = createNotificationsRepository({
    registerWebPushSubscription,
    withConfiguredConn: async (handler) => {
      leased = true
      leases++
      try { return await handler({ execute: async () => { writes++; return [{ affectedRows: 1 }] } }) }
      finally { leased = false }
    },
    updateAutomationTask: async () => { assert.equal(leased, false) },
  })
  const pending = repository.register_web_push_subscription({ subscription: subscription('https://push.audit.example/subscribe') }, {})
  try {
    await resolving
    assert.equal(leased, false)
    assert.equal(leases, 0)
    resumeDns()
    assert.deepEqual(await pending, { enabled: true })
    assert.equal(leases, 1)
    assert.equal(writes, 1)
  } finally { resumeDns(); await pending.catch(() => undefined) }
})

test('default Web Push ports allow HTTPS 443 and reject other ports unless configured', async () => {
  const previous = process.env.WEB_PUSH_ALLOWED_PORTS
  delete process.env.WEB_PUSH_ALLOWED_PORTS
  let defaults
  try { defaults = await import('./web-push-transport.mjs?default-port-test') }
  finally { process.env.WEB_PUSH_ALLOWED_PORTS = previous }
  assert.equal((await defaults.resolveWebPushEndpoint('https://8.8.8.8/push')).url.port, '')
  await assert.rejects(defaults.resolveWebPushEndpoint('https://8.8.8.8:8443/push'), /端口/)
})