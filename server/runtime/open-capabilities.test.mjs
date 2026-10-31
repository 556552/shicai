import assert from 'node:assert/strict'
import test from 'node:test'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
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

test('concurrent webhook edits retain a rotated secret and failed saves keep committed settings', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-webhook-save-'))
  try {
    const script = `
      import assert from 'node:assert/strict'
      import { mkdir, readFile, rename, rm } from 'node:fs/promises'
      process.env.APP_DATA_DIR = ${JSON.stringify(directory)}
      process.env.OPEN_CAPABILITIES_CACHE_MS = '60000'
      const settings = await import(${JSON.stringify(new URL('./open-capabilities.mjs', import.meta.url).href)})
      const target = ${JSON.stringify(path.join(directory, 'open-capabilities.json'))}
      const webhook = { enabled: false, url: 'https://example.com/hook', secret: 'old-test-secret' }
      await settings.saveOpenCapabilitySettings({ webhook })
      // 表单只改地址并保留已配置密钥时，不能覆盖先提交的密钥轮换。
      const [, edited] = await Promise.all([
        settings.saveOpenCapabilitySettings({ webhook: { ...webhook, secret: 'new-test-secret' } }),
        settings.saveOpenCapabilitySettings({ webhook: { ...webhook, url: 'https://example.com/edited', secret: '', secretConfigured: true } }),
      ])
      assert.equal(edited.webhook.secret, 'new-test-secret')
      assert.deepEqual(JSON.parse(await readFile(target, 'utf8')), edited)
      await rename(target, target + '.before')
      await mkdir(target)
      await assert.rejects(settings.saveOpenCapabilitySettings({ webhook }))
      assert.deepEqual(await settings.loadOpenCapabilitySettings(), edited)
      await rm(target, { recursive: true })
      await rename(target + '.before', target)
      const retried = await settings.saveOpenCapabilitySettings({ webhook: { ...edited.webhook, secret: '', secretConfigured: true } })
      assert.equal(retried.webhook.secret, 'new-test-secret')
      assert.deepEqual(JSON.parse(await readFile(target, 'utf8')), retried)
    `
    await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script])
  } finally { await rm(directory, { recursive: true, force: true }) }
})
