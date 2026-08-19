import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { normalizeAppleMusicAction } from '../../scripts/local-automation-apple-music.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import {
  createLocalAutomationRepository,
  sweepExpiredLocalAutomationState,
} from '../domain/localautomation.repository.mjs'
import { runSchemaMigrations, validateSchemaMigrationImplementations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { changeResourcesForCommand } from './change-events.mjs'
import {
  isLocalAutomationManagedPlaylistName,
  LOCAL_AUTOMATION_DEVICE_OFFLINE_MS,
  normalizeLocalAutomationManagedPlaylistName,
  normalizeLocalAutomationPreview,
} from './local-automation.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

function command(name, payload) {
  return validateCommandPayload(name, payload)
}

function repositoryFor(connection, { readOnly = false } = {}) {
  return createLocalAutomationRepository({
    accessReadOnly: () => readOnly,
    actorLabel: () => '测试用户',
    withConfiguredConn: (handler) => handler(connection),
    withConfiguredReadConn: (handler) => handler(connection),
  })
}

async function pairedDevice(repository) {
  const pairingResult = await repository.create_local_automation_pairing(command('create_local_automation_pairing', {
    deviceLabel: '测试 Mac',
    platform: 'macos',
    capabilities: ['apple_music_catalog', 'apple_music_playlist'],
    expiresInMinutes: 10,
  }))
  const claimed = await repository.claim_local_automation_pairing(command('claim_local_automation_pairing', {
    pairingId: pairingResult.pairing.id,
    pairingCode: pairingResult.pairingCode,
    agentVersion: 'test-agent/1.0',
  }))
  return { ...claimed, pairing: pairingResult.pairing, pairingCode: pairingResult.pairingCode }
}

async function recipeFor(repository) {
  return repository.create_local_automation_recipe(command('create_local_automation_recipe', {
    name: '受管队列',
    recipeType: 'apple_music_queue',
    enabled: true,
    definition: {
      matchStrategy: 'best_match',
      maxTracks: 20,
      targetMode: 'managed_playlist',
      managedPlaylistName: '测试受管队列',
      queueMode: 'replace',
      startPlayback: true,
    },
  }))
}

test('local automation schema is implementation-hash stable', () => {
  validateSchemaMigrationImplementations(SCHEMA_MIGRATIONS)
})

test('local automation mutations publish their dedicated invalidation resource', () => {
  const resources = changeResourcesForCommand('agent_report_local_automation_job')
  assert.deepEqual(resources.map((resource) => resource.name), ['local-automation', 'analytics'])
})

test('server normalizes user playlist labels into the managed namespace', () => {
  assert.equal(normalizeLocalAutomationManagedPlaylistName('晚间播放'), '蓍蔡自动播放 - 晚间播放')
  assert.equal(normalizeLocalAutomationManagedPlaylistName('蓍蔡自动播放 - 晚间播放'), '蓍蔡自动播放 - 晚间播放')
  assert.equal(isLocalAutomationManagedPlaylistName('蓍蔡自动播放 - 晚间播放'), true)
  assert.equal(isLocalAutomationManagedPlaylistName('私人收藏'), false)
})

test('catalog IDs are preview metadata, not a claim that the local Music library resolved a track', () => {
  const [preview] = normalizeLocalAutomationPreview([
    { artist: '测试歌手', title: '测试歌曲', catalogId: 'catalog-track-001' },
  ], [{
    sourceIndex: 0,
    status: 'resolved',
    catalogId: 'catalog-track-001',
    manualReviewConfirmed: true,
  }])
  assert.equal(preview.catalogId, 'catalog-track-001')
  assert.equal(preview.status, 'unresolved')
  assert.equal(preview.manualReviewConfirmed, true)
  assert.match(preview.message, /仍需本机 Music 资料库确认/)
})

test('pairing contract does not retain an unused device public key', () => {
  const payload = command('claim_local_automation_pairing', {
    pairingId: 'pairing-macos-001',
    pairingCode: 'ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ12-3456',
    publicKey: 'legacy-key-is-ignored',
    agentVersion: 'test-agent/1.0',
  })
  assert.deepEqual(payload, {
    pairingId: 'pairing-macos-001',
    pairingCode: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456',
    agentVersion: 'test-agent/1.0',
  })
})

test('shared plan schema caps batches at the Apple Music adapter limit', () => {
  assert.throws(() => command('create_local_automation_plan', {
    recipeId: 1,
    deviceId: 'device_12345678',
    tracks: Array.from({ length: 101 }, (_value, index) => ({
      artist: `测试歌手 ${index}`,
      title: `测试歌曲 ${index}`,
    })),
  }), /歌曲列表 数量过多/)
})

test('strict recipes reject incomplete tracks before a plan can be approved', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = repositoryFor(connection)
    const recipe = await repository.create_local_automation_recipe(command('create_local_automation_recipe', {
      name: '严格匹配',
      recipeType: 'apple_music_playlist',
      enabled: true,
      definition: {
        matchStrategy: 'strict',
        defaultPlaylistName: '严格匹配',
        playlistMode: 'create_or_update',
      },
    }))
    const device = await pairedDevice(repository)
    await assert.rejects(
      () => repository.create_local_automation_plan(command('create_local_automation_plan', {
        recipeId: recipe.recipe.id,
        deviceId: device.device.id,
        dryRun: true,
        tracks: [{ artist: '测试歌手', title: '测试歌曲' }],
      })),
      /严格匹配需要为每首歌曲填写歌手和专辑/,
    )
  } finally {
    await connection.end()
  }
})

test('manual review requires explicit per-track confirmation but never claims local resolution', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = repositoryFor(connection)
    const recipe = await repository.create_local_automation_recipe(command('create_local_automation_recipe', {
      name: '手动复核',
      recipeType: 'apple_music_playlist',
      enabled: true,
      definition: {
        matchStrategy: 'manual_review',
        defaultPlaylistName: '手动复核',
        playlistMode: 'create_or_update',
      },
    }))
    const device = await pairedDevice(repository)
    const tracks = [{ artist: '测试歌手', title: '测试歌曲', album: '测试专辑', catalogId: 'catalog-track-001' }]

    await assert.rejects(
      () => repository.create_local_automation_plan(command('create_local_automation_plan', {
        recipeId: recipe.recipe.id,
        deviceId: device.device.id,
        dryRun: true,
        tracks,
      })),
      /手动复核配方需要逐首确认目录候选/,
    )

    const planned = await repository.create_local_automation_plan(command('create_local_automation_plan', {
      recipeId: recipe.recipe.id,
      deviceId: device.device.id,
      dryRun: true,
      tracks,
      previews: [{
        sourceIndex: 0,
        status: 'resolved',
        catalogId: 'catalog-track-001',
        manualReviewConfirmed: true,
      }],
    }))
    assert.equal(planned.plan.preview[0].status, 'unresolved')
    assert.equal(planned.plan.preview[0].manualReviewConfirmed, true)
    assert.match(planned.plan.preview[0].message, /仍需本机 Music 资料库确认/)
    const approved = await repository.approve_local_automation_plan(command('approve_local_automation_plan', {
      planId: planned.plan.id,
    }))
    assert.equal(approved.run.status, 'queued')
  } finally {
    await connection.end()
  }
})

test('disabling or deleting a recipe cancels its unapproved plans before they can run', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = repositoryFor(connection)
    const created = await recipeFor(repository)
    const device = await pairedDevice(repository)
    const draft = await repository.create_local_automation_plan(command('create_local_automation_plan', {
      recipeId: created.recipe.id,
      deviceId: device.device.id,
      dryRun: true,
      tracks: [{ artist: '停用歌手', title: '停用歌曲' }],
    }))
    const disabled = await repository.update_local_automation_recipe(command('update_local_automation_recipe', {
      id: created.recipe.id,
      expectedRevision: created.recipe.revision,
      name: created.recipe.name,
      recipeType: created.recipe.recipeType,
      definition: created.recipe.definition,
      enabled: false,
    }))
    assert.equal(disabled.cancelledPlanCount, 1)
    await assert.rejects(
      () => repository.approve_local_automation_plan(command('approve_local_automation_plan', { planId: draft.plan.id })),
      /自动化计划当前不能批准/,
    )

    const enabled = await repository.update_local_automation_recipe(command('update_local_automation_recipe', {
      id: created.recipe.id,
      expectedRevision: disabled.recipe.revision,
      name: disabled.recipe.name,
      recipeType: disabled.recipe.recipeType,
      definition: disabled.recipe.definition,
      enabled: true,
    }))
    const awaiting = await repository.create_local_automation_plan(command('create_local_automation_plan', {
      recipeId: enabled.recipe.id,
      deviceId: device.device.id,
      dryRun: false,
      tracks: [{ artist: '删除歌手', title: '删除歌曲' }],
    }))
    const deleted = await repository.delete_local_automation_recipe(command('delete_local_automation_recipe', {
      id: enabled.recipe.id,
    }))
    assert.equal(deleted.cancelledPlanCount, 1)
    const state = await repository.load_local_automation_state()
    assert.equal(state.plans.find((plan) => plan.id === draft.plan.id)?.status, 'cancelled')
    assert.equal(state.plans.find((plan) => plan.id === awaiting.plan.id)?.status, 'cancelled')
  } finally {
    await connection.end()
  }
})

test('invalid public agent credentials are rejected before a writer transaction', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  let writerCalls = 0
  const repository = createLocalAutomationRepository({
    actorLabel: () => '测试用户',
    withConfiguredConn: (handler) => {
      writerCalls += 1
      return handler(connection)
    },
    withConfiguredReadConn: (handler) => handler(connection),
  })
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const pendingPairing = await repository.create_local_automation_pairing(command('create_local_automation_pairing', {
      deviceLabel: '未领取 Mac',
      platform: 'macos',
      capabilities: ['apple_music_playlist'],
      expiresInMinutes: 10,
    }))
    const recipe = await recipeFor(repository)
    const device = await pairedDevice(repository)
    const beforeIdlePolls = writerCalls
    const idleHeartbeat = await repository.agent_heartbeat_local_automation_device(command('agent_heartbeat_local_automation_device', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
      agentVersion: 'test-agent/1.0',
    }))
    const idleClaim = await repository.agent_claim_local_automation_job(command('agent_claim_local_automation_job', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
    }))
    assert.equal(idleHeartbeat.changed, false)
    assert.equal(idleClaim.job, null)
    assert.equal(writerCalls, beforeIdlePolls)
    const planned = await repository.create_local_automation_plan(command('create_local_automation_plan', {
      recipeId: recipe.recipe.id,
      deviceId: device.device.id,
      dryRun: false,
      tracks: [{ artist: '认证歌手', title: '认证歌曲' }],
    }))
    await repository.approve_local_automation_plan(command('approve_local_automation_plan', { planId: planned.plan.id }))
    const job = await repository.agent_claim_local_automation_job(command('agent_claim_local_automation_job', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
    }))
    const beforeInvalidRequests = writerCalls

    await assert.rejects(
      () => repository.claim_local_automation_pairing(command('claim_local_automation_pairing', {
        pairingId: pendingPairing.pairing.id,
        pairingCode: 'BAD-CODE-0000',
      })),
      /配对信息无效或已过期/,
    )
    await assert.rejects(
      () => repository.agent_heartbeat_local_automation_device(command('agent_heartbeat_local_automation_device', {
        deviceId: device.device.id,
        agentToken: 'x'.repeat(32),
      })),
      /设备身份验证失败/,
    )
    await assert.rejects(
      () => repository.agent_claim_local_automation_job(command('agent_claim_local_automation_job', {
        deviceId: device.device.id,
        agentToken: 'x'.repeat(32),
      })),
      /设备身份验证失败/,
    )
    await assert.rejects(
      () => repository.agent_report_local_automation_job(command('agent_report_local_automation_job', {
        deviceId: device.device.id,
        agentToken: device.agentToken,
        jobId: job.jobId,
        leaseToken: 'z'.repeat(32),
        status: 'running',
        itemResults: [],
      })),
      /任务租约无效或已过期/,
    )
    assert.equal(writerCalls, beforeInvalidRequests)
  } finally {
    await connection.end()
  }
})

test('local automation persists an approved managed-playlist job without leaking agent credentials', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = repositoryFor(connection)
    const recipe = await recipeFor(repository)
    const device = await pairedDevice(repository)

    await repository.agent_heartbeat_local_automation_device(command('agent_heartbeat_local_automation_device', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
      agentVersion: 'test-agent/1.1',
    }))
    const idleHeartbeat = await repository.agent_heartbeat_local_automation_device(command('agent_heartbeat_local_automation_device', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
      agentVersion: 'test-agent/1.1',
    }))
    assert.equal(idleHeartbeat.changed, false)
    await assert.rejects(
      () => repository.claim_local_automation_pairing(command('claim_local_automation_pairing', {
        pairingId: device.pairing.id,
        pairingCode: device.pairingCode,
      })),
      /配对信息无效或已过期/,
    )

    const planned = await repository.create_local_automation_plan(command('create_local_automation_plan', {
      recipeId: recipe.recipe.id,
      deviceId: device.device.id,
      dryRun: true,
      target: { targetMode: 'managed_playlist', playlistName: '晚间播放' },
      tracks: [{ artist: '测试歌手', title: '测试歌曲' }],
    }))
    assert.equal(planned.plan.input.target.targetMode, 'managed_playlist')
    assert.equal(planned.plan.status, 'draft')
    assert.equal(planned.plan.preview[0].status, 'unresolved')
    assert.equal(planned.plan.previewSummary.unresolved, 1)
    assert.equal(planned.plan.actionPayload.targetMode, 'managed_playlist')

    const approved = await repository.approve_local_automation_plan(command('approve_local_automation_plan', {
      planId: planned.plan.id,
    }))
    assert.equal(approved.plan.status, 'queued')
    assert.equal(approved.run.status, 'queued')

    const job = await repository.agent_claim_local_automation_job(command('agent_claim_local_automation_job', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
    }))
    assert.equal(job.action, 'apple_music.playlist')
    assert.equal(job.actionPayload.targetMode, 'managed_playlist')
    assert.equal(job.actionPayload.playlistName, '蓍蔡自动播放 - 晚间播放')
    assert.equal(job.actionPayload.playlistLabel, '晚间播放')
    assert.ok(job.leaseToken)
    // Agent 可将动作载荷直接交给固定 AppleScript 适配器，不需要拼接或重解释用户文本。
    assert.deepEqual(normalizeAppleMusicAction(job.actionPayload), {
      matchStrategy: 'best_match',
      mode: 'replace',
      playlistName: '蓍蔡自动播放 - 晚间播放',
      runId: job.jobId,
      startPlayback: true,
      tracks: [{ title: '测试歌曲', artist: '测试歌手', album: '', catalogId: '' }],
    })

    const running = await repository.agent_report_local_automation_job(command('agent_report_local_automation_job', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
      jobId: job.jobId,
      leaseToken: job.leaseToken,
      status: 'running',
      itemResults: [],
      message: '正在解析曲目',
    }))
    assert.equal(running.status, 'running')
    assert.ok(running.leaseExpiresAt)

    const completed = await repository.agent_report_local_automation_job(command('agent_report_local_automation_job', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
      jobId: job.jobId,
      leaseToken: job.leaseToken,
      status: 'partial',
      itemResults: [{ sourceIndex: 0, status: 'unresolved', message: '当前地区不可用' }],
      message: '已完成，部分歌曲不可用',
    }))
    assert.equal(completed.status, 'partial')

    const state = await repository.load_local_automation_state()
    assert.equal(state.recipes.length, 1)
    assert.equal(state.devices[0].agentVersion, 'test-agent/1.1')
    assert.equal(state.plans[0].status, 'partial')
    assert.equal(state.runs[0].status, 'partial')
    assert.equal(state.runs[0].job.itemResults[0].status, 'unresolved')
    assert.equal(JSON.stringify(state).includes(device.agentToken), false)
    assert.equal(JSON.stringify(state).includes(job.leaseToken), false)

    await assert.rejects(
      () => repository.agent_claim_local_automation_job(command('agent_claim_local_automation_job', {
        deviceId: device.device.id,
        agentToken: 'x'.repeat(32),
      })),
      /设备身份验证失败/,
    )
  } finally {
    await connection.end()
  }
})

test('local automation cancellation is observable by a leased agent and queue target cannot be requested', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = repositoryFor(connection)
    const recipe = await recipeFor(repository)
    const device = await pairedDevice(repository)
    const planned = await repository.create_local_automation_plan(command('create_local_automation_plan', {
      recipeId: recipe.recipe.id,
      deviceId: device.device.id,
      dryRun: false,
      tracks: [{ artist: '测试歌手', title: '测试歌曲' }],
    }))
    assert.equal(planned.plan.status, 'awaiting_approval')
    assert.equal(planned.plan.input.target.targetMode, 'managed_playlist')
    const approved = await repository.approve_local_automation_plan(command('approve_local_automation_plan', {
      planId: planned.plan.id,
    }))
    const job = await repository.agent_claim_local_automation_job(command('agent_claim_local_automation_job', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
    }))
    const cancelled = await repository.cancel_local_automation_run(command('cancel_local_automation_run', {
      runId: approved.run.id,
      reason: '测试取消',
    }))
    assert.equal(cancelled.run.status, 'cancelled')
    const acknowledgement = await repository.agent_report_local_automation_job(command('agent_report_local_automation_job', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
      jobId: job.jobId,
      leaseToken: job.leaseToken,
      status: 'running',
      itemResults: [],
    }))
    assert.equal(acknowledgement.status, 'cancelled')
    assert.equal(acknowledgement.cancelRequested, true)
    assert.throws(
      () => command('create_local_automation_plan', {
        recipeId: recipe.recipe.id,
        deviceId: device.device.id,
        tracks: [{ artist: '测试歌手', title: '测试歌曲' }],
        target: { targetMode: 'current_queue' },
      }),
      /执行目标模式 不支持/,
    )
  } finally {
    await connection.end()
  }
})

test('terminal agent reports cover every track and device revocation terminates its outstanding job', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = repositoryFor(connection)
    const recipe = await recipeFor(repository)
    const device = await pairedDevice(repository)
    const unapproved = await repository.create_local_automation_plan(command('create_local_automation_plan', {
      recipeId: recipe.recipe.id,
      deviceId: device.device.id,
      dryRun: true,
      tracks: [{ artist: '草稿歌手', title: '草稿歌曲' }],
    }))
    const planned = await repository.create_local_automation_plan(command('create_local_automation_plan', {
      recipeId: recipe.recipe.id,
      deviceId: device.device.id,
      dryRun: false,
      tracks: [
        { artist: '测试歌手 A', title: '测试歌曲 A' },
        { artist: '测试歌手 B', title: '测试歌曲 B' },
      ],
    }))
    await repository.approve_local_automation_plan(command('approve_local_automation_plan', { planId: planned.plan.id }))
    const job = await repository.agent_claim_local_automation_job(command('agent_claim_local_automation_job', {
      deviceId: device.device.id,
      agentToken: device.agentToken,
    }))

    await assert.rejects(
      () => repository.agent_report_local_automation_job(command('agent_report_local_automation_job', {
        deviceId: device.device.id,
        agentToken: device.agentToken,
        jobId: job.jobId,
        leaseToken: job.leaseToken,
        status: 'completed',
        itemResults: [{ sourceIndex: 0, status: 'succeeded' }],
      })),
      /任务租约无效或已过期/,
    )

    await repository.revoke_local_automation_device(command('revoke_local_automation_device', {
      deviceId: device.device.id,
    }))
    const state = await repository.load_local_automation_state()
    assert.equal(state.runs[0].status, 'cancelled')
    assert.equal(state.runs[0].job.status, 'cancelled')
    assert.equal(state.plans.find((plan) => plan.id === unapproved.plan.id)?.status, 'cancelled')
    await assert.rejects(
      () => repository.agent_report_local_automation_job(command('agent_report_local_automation_job', {
        deviceId: device.device.id,
        agentToken: device.agentToken,
        jobId: job.jobId,
        leaseToken: job.leaseToken,
        status: 'cancelled',
        itemResults: [],
      })),
      /设备身份验证失败/,
    )
  } finally {
    await connection.end()
  }
})

test('background sweep terminalizes expired queued work and load state derives stale devices as offline', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = repositoryFor(connection)
    const recipe = await recipeFor(repository)
    const device = await pairedDevice(repository)
    const planned = await repository.create_local_automation_plan(command('create_local_automation_plan', {
      recipeId: recipe.recipe.id,
      deviceId: device.device.id,
      dryRun: false,
      tracks: [{ artist: '过期歌手', title: '过期歌曲' }],
    }))
    await repository.approve_local_automation_plan(command('approve_local_automation_plan', { planId: planned.plan.id }))
    const now = Date.now()
    await connection.execute(
      'UPDATE local_automation_plans SET expires_at_ms = ? WHERE id = ?',
      [now - 1, planned.plan.id],
    )
    await connection.execute(
      'UPDATE local_automation_devices SET last_seen_at_ms = ? WHERE id = ?',
      [now - LOCAL_AUTOMATION_DEVICE_OFFLINE_MS - 1, device.device.id],
    )
    const [deviceRows] = await connection.execute(
      'SELECT last_seen_at_ms FROM local_automation_devices WHERE id = ?',
      [device.device.id],
    )
    assert.equal(Number(deviceRows[0].last_seen_at_ms), now - LOCAL_AUTOMATION_DEVICE_OFFLINE_MS - 1)

    const sweep = await sweepExpiredLocalAutomationState({
      withConfiguredConn: (handler) => handler(connection),
      now,
    })
    assert.deepEqual(sweep, { changed: true, expiredPlanCount: 1, requeuedLeaseCount: 0 })
    const state = await repository.load_local_automation_state()
    assert.equal(state.devices[0].status, 'offline')
    assert.equal(state.plans[0].status, 'cancelled')
    assert.equal(state.runs[0].status, 'cancelled')
    assert.equal(state.runs[0].job.status, 'cancelled')
  } finally {
    await connection.end()
  }
})
