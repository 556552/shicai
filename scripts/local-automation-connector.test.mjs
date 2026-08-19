import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  LocalAutomationConnectorError,
  appleMusicAdapterPayloadForClaimedJob,
  executeClaimedLocalAutomationJob,
  localAutomationPollDelay,
  mapAppleMusicAdapterResult,
  normalizeConnectorServerUrl,
  normalizeLocalAutomationConnectorConfig,
  pairLocalAutomationConnector,
  runLocalAutomationConnector,
  runLocalAutomationConnectorOnce,
} from './local-automation-connector.mjs'

const TOKEN = 'a'.repeat(48)
const LEASE = 'b'.repeat(48)
const DEVICE_ID = 'device-macos-001'
const CONFIG = {
  version: 1,
  apiBase: 'https://automation.example.test',
  deviceId: DEVICE_ID,
  agentVersion: 'test-agent',
}

function memoryKeychain(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    async get(account) { return values.get(account) ?? null },
    async put(account, secret) { values.set(account, secret) },
    async delete(account) { values.delete(account) },
  }
}

function validJob(overrides = {}) {
  return {
    jobId: 'job-macos-001',
    runId: 'run-macos-001',
    action: 'apple_music.playlist',
    leaseToken: LEASE,
    cancelRequested: false,
    actionPayload: {
      operation: 'apple_music.playlist',
      runId: 'run-macos-001',
      jobId: 'job-macos-001',
      targetMode: 'managed_playlist',
      playlistName: '蓍蔡自动播放 - 批准的播放列表',
      mode: 'replace',
      matchStrategy: 'best_match',
      startPlayback: false,
      tracks: [
        { artist: 'Artist A', title: 'Track A', catalogId: 'catalog-a' },
        { artist: 'Artist B', title: 'Track B', catalogId: 'catalog-b' },
      ],
    },
    ...overrides,
  }
}

test('connector refuses insecure remote endpoints and plaintext secrets in config', () => {
  assert.equal(normalizeConnectorServerUrl('https://automation.example.test/'), 'https://automation.example.test')
  assert.equal(normalizeConnectorServerUrl('http://127.0.0.1:4174'), 'http://127.0.0.1:4174')
  assert.throws(
    () => normalizeConnectorServerUrl('http://automation.example.test'),
    (error) => error instanceof LocalAutomationConnectorError && error.code === 'insecure_server',
  )
  assert.throws(
    () => normalizeLocalAutomationConnectorConfig({ ...CONFIG, agentToken: TOKEN }),
    (error) => error instanceof LocalAutomationConnectorError && error.code === 'invalid_config',
  )
})

test('pairing writes only non-secret configuration and puts credentials in Keychain', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-connector-test-'))
  const configPath = path.join(directory, 'connector.json')
  const keychain = memoryKeychain()
  const requests = []
  try {
    const paired = await pairLocalAutomationConnector({
      apiBase: CONFIG.apiBase,
      pairingId: 'pairing-macos-001',
      pairingCode: 'ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ12-3456',
      agentVersion: CONFIG.agentVersion,
      configPath,
      keychain,
      request: async (apiBase, command, payload) => {
        requests.push({ apiBase, command, payload })
        return {
          device: { id: DEVICE_ID, label: 'Mac Studio', platform: 'macos', capabilities: ['apple_music_playlist'] },
          agentToken: TOKEN,
        }
      },
    })
    const configText = await readFile(configPath, 'utf8')
    const saved = JSON.parse(configText)
    assert.deepEqual(saved, CONFIG)
    assert.equal(configText.includes(TOKEN), false)
    assert.equal(requests[0].command, 'claim_local_automation_pairing')
    assert.deepEqual(requests[0].payload, {
      pairingId: 'pairing-macos-001',
      pairingCode: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456',
      agentVersion: CONFIG.agentVersion,
    })
    assert.equal(keychain.values.has([...keychain.values.keys()].find((key) => key.startsWith('agent-token:'))), true)
    assert.equal([...keychain.values.values()].includes(TOKEN), true)
    assert.equal(keychain.values.size, 1)
    assert.equal(paired.device.id, DEVICE_ID)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('connector maps the fixed managed-playlist adapter result into a report', async () => {
  const reports = []
  const received = []
  const response = await executeClaimedLocalAutomationJob(CONFIG, TOKEN, validJob(), {
    request: async (_apiBase, command, payload) => {
      assert.equal(command, 'agent_report_local_automation_job')
      reports.push(payload)
      return { accepted: true }
    },
    executeAdapter: async (payload) => {
      received.push(payload)
      return {
        playback: 'not_requested',
        results: [
          { index: 0, catalogId: 'catalog-a', status: 'added' },
          { index: 1, catalogId: 'catalog-b', status: 'missing' },
        ],
      }
    },
  })
  assert.equal(response.accepted, true)
  assert.deepEqual(received[0], {
    mode: 'replace',
    matchStrategy: 'best_match',
    playlistName: '蓍蔡自动播放 - 批准的播放列表',
    runId: 'run-macos-001',
    startPlayback: false,
    tracks: [
      { title: 'Track A', artist: 'Artist A', album: '', catalogId: 'catalog-a' },
      { title: 'Track B', artist: 'Artist B', album: '', catalogId: 'catalog-b' },
    ],
  })
  assert.equal(reports[0].status, 'running')
  assert.equal(reports[1].status, 'partial')
  assert.deepEqual(reports[1].itemResults.map((item) => item.status), ['succeeded', 'unresolved'])
})

test('connector reports a failed replace preflight without mislabeling safe non-mutation as an execution failure', () => {
  const report = mapAppleMusicAdapterResult({
    replacePreflightFailed: true,
    playback: 'not_requested',
    results: [
      { index: 0, status: 'missing' },
      { index: 1, status: 'not_applied' },
    ],
  }, [
    { title: 'Missing', artist: 'Artist A', catalogId: 'catalog-a' },
    { title: 'Resolved', artist: 'Artist B', catalogId: 'catalog-b' },
  ])
  assert.equal(report.status, 'failed')
  assert.deepEqual(report.itemResults.map((item) => item.status), ['unresolved', 'skipped'])
  assert.match(report.itemResults[1].message, /未改动受管播放列表/)
  assert.match(report.message, /预检失败/)
})

test('connector explicitly reports current-queue work as failed without invoking an adapter', async () => {
  const reports = []
  const job = validJob({ action: 'apple_music.player.enqueue' })
  await executeClaimedLocalAutomationJob(CONFIG, TOKEN, job, {
    request: async (_apiBase, _command, payload) => {
      reports.push(payload)
      return { accepted: true }
    },
    executeAdapter: async () => assert.fail('the adapter must not run for current-queue work'),
  })
  assert.equal(reports.length, 1)
  assert.equal(reports[0].status, 'failed')
  assert.match(reports[0].message, /当前播放队列/)
  assert.deepEqual(reports[0].itemResults.map((item) => item.status), ['failed', 'failed'])
})

test('claimed jobs are passed to the adapter only when the fixed action shape is valid', () => {
  const prepared = appleMusicAdapterPayloadForClaimedJob(validJob({ runId: 42 }))
  assert.equal(prepared.adapterPayload.playlistName, '蓍蔡自动播放 - 批准的播放列表')
  assert.equal(prepared.adapterPayload.runId, 'run-macos-001')
  assert.throws(
    () => appleMusicAdapterPayloadForClaimedJob(validJob({
      action: 'shell.exec',
      actionPayload: { tracks: [{ artist: 'A', title: 'B' }] },
    })),
    (error) => error instanceof LocalAutomationConnectorError && error.code === 'unsupported_action',
  )
})

test('--once heartbeats then exits cleanly when there is no job', async () => {
  const keychain = memoryKeychain({ 'agent-token:test': TOKEN })
  const calls = []
  const result = await runLocalAutomationConnectorOnce({
    config: CONFIG,
    keychain: {
      async get() { return TOKEN },
      async put() { assert.fail('unexpected write') },
      async delete() { assert.fail('unexpected delete') },
    },
    request: async (_apiBase, command, payload) => {
      calls.push({ command, payload })
      if (command === 'agent_heartbeat_local_automation_device') return { ok: true, serverTime: '2026-08-18T00:00:00.000Z' }
      if (command === 'agent_claim_local_automation_job') return { job: null }
      assert.fail(`unexpected command: ${command}`)
    },
  })
  assert.equal(result.kind, 'idle')
  assert.deepEqual(calls.map((call) => call.command), [
    'agent_heartbeat_local_automation_device',
    'agent_claim_local_automation_job',
  ])
  assert.equal(keychain.values.size, 1)
})

test('long-running connector backs off after failures and returns to its bounded base poll', async () => {
  const delays = []
  let attempts = 0
  const result = await runLocalAutomationConnector({
    config: CONFIG,
    keychain: { async get() { return TOKEN } },
    maxCycles: 3,
    pollMinMs: 1_000,
    pollMaxMs: 4_000,
    wait: async (delay) => { delays.push(delay) },
    request: async (_apiBase, command) => {
      if (command === 'agent_heartbeat_local_automation_device') {
        attempts += 1
        if (attempts === 1) throw new Error('offline')
        return { ok: true }
      }
      return { job: null }
    },
  })
  assert.equal(result.cycles, 3)
  assert.deepEqual(delays, [2_000, 1_000])
  assert.equal(localAutomationPollDelay(8, { pollMinMs: 1_000, pollMaxMs: 4_000 }), 4_000)
})
