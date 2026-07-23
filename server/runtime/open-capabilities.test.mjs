import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createPinnedLookup,
  normalizeOpenCapabilitySettings,
  webhookHostIsPrivate,
} from './open-capabilities.mjs'

test('open webhook rejects local, private and reserved targets', () => {
  for (const hostname of [
    'localhost.',
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '192.0.2.1',
    '198.51.100.1',
    '203.0.113.1',
    '[::1]',
    '[fc00::1]',
  ]) {
    assert.equal(webhookHostIsPrivate(hostname), true, hostname)
    assert.throws(
      () => normalizeOpenCapabilitySettings({ webhook: { url: `http://${hostname}/hook` } }),
      /不允许指向本机或内网主机/,
    )
  }
})

test('open webhook accepts a public IPv6 literal during normalization', () => {
  const settings = normalizeOpenCapabilitySettings({
    webhook: { enabled: true, url: 'https://[2606:4700:4700::1111]/hook' },
  })
  assert.equal(settings.webhook.url, 'https://[2606:4700:4700::1111]/hook')
})

test('pinned webhook lookup never resolves outside the validated address set', async () => {
  const lookup = createPinnedLookup([
    { address: '203.0.114.10', family: 4 },
    { address: '2001:4860:4860::8888', family: 6 },
  ])
  const ipv4 = await new Promise((resolve, reject) => {
    lookup('changed.example', { family: 4 }, (error, address, family) => {
      if (error) reject(error)
      else resolve({ address, family })
    })
  })
  const all = await new Promise((resolve, reject) => {
    lookup('changed.example', { all: true }, (error, addresses) => {
      if (error) reject(error)
      else resolve(addresses)
    })
  })

  assert.deepEqual(ipv4, { address: '203.0.114.10', family: 4 })
  assert.deepEqual(all, [
    { address: '203.0.114.10', family: 4 },
    { address: '2001:4860:4860::8888', family: 6 },
  ])
})
