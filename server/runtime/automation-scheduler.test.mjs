import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import {
  automationRetryDelayMs,
  normalizeAutomationTaskConfig,
  resolveDirectoryImportTarget,
  runAutomationSchedulerOnce,
  withAutomationHeartbeat,
} from './automation-scheduler.mjs'

test('automation task configuration is bounded and keeps task-specific fields', () => {
  assert.deepEqual(
    normalizeAutomationTaskConfig('generate', {
      enabled: true,
      intervalMinutes: 0,
      maxRetries: 99,
      generationCount: 20_000,
      generationTargetGroupId: '8',
      generationAllowRepeat: true,
      generationCustomFieldFilterText: '难度=困难',
    }),
    {
      kind: 'generate',
      enabled: true,
      intervalMinutes: 1,
      maxRetries: 10,
      nextRunAt: null,
      lastRunAt: null,
      lastStatus: 'idle',
      lastMessage: '',
      historyRetentionDays: undefined,
      directoryPath: undefined,
      directoryTargetGroupId: undefined,
      directoryArchivePath: undefined,
      directoryErrorPath: undefined,
      directoryStableSeconds: undefined,
      directoryRulesJson: undefined,
      generationCount: 10_000,
      generationTargetGroupId: 8,
      generationAllowRepeat: true,
      generationCustomFieldFilterText: '难度=困难',
      backupRetentionCount: undefined,
      backupIncludeMedia: undefined,
      backupPreviewBeforeRestore: undefined,
    },
  )
})

test('automation retry delay uses bounded exponential backoff', () => {
  assert.equal(automationRetryDelayMs(1) > 0, true)
  assert.equal(automationRetryDelayMs(2), automationRetryDelayMs(1) * 2)
  assert.equal(automationRetryDelayMs(100), automationRetryDelayMs(99))
})

test('automation scheduler stays read-only when no task is due', async () => {
  let reads = 0
  const changed = await runAutomationSchedulerOnce({}, {
    withConfiguredReadConn: (handler) => handler({
      query: async () => {
        reads += 1
        return [[{ ready: 0 }]]
      },
    }),
  })
  assert.equal(changed, false)
  assert.equal(reads, 1)
})

test('long-running automation renews its database lease and stops heartbeat after completion', async () => {
  const updates = []
  const withConfiguredConn = async (handler) => handler({
    execute: async (sql, params) => {
      updates.push({ sql, params })
      return [{ affectedRows: 1 }]
    },
  })
  await withAutomationHeartbeat(
    { kind: 'backup', workerId: 'automation-test-worker' },
    () => new Promise((resolve) => setTimeout(resolve, 24)),
    { heartbeatMs: 5, withConfiguredConn },
  )
  assert.ok(updates.length >= 2)
  assert.ok(updates.every(({ sql }) => /last_status = 'running' AND locked_by = \?/.test(sql)))
  assert.ok(updates.every(({ params }) => params[0] === 'backup' && params[1] === 'automation-test-worker'))
  const completedCount = updates.length
  await new Promise((resolve) => setTimeout(resolve, 12))
  assert.equal(updates.length, completedCount)
})

test('backup policy keeps media and restore preview switches on the server task', () => {
  const task = normalizeAutomationTaskConfig('backup', {
    enabled: true,
    intervalMinutes: 120,
    backupRetentionCount: 6,
    backupIncludeMedia: false,
    backupPreviewBeforeRestore: false,
  })
  assert.equal(task.intervalMinutes, 120)
  assert.equal(task.backupRetentionCount, 6)
  assert.equal(task.backupIncludeMedia, false)
  assert.equal(task.backupPreviewBeforeRestore, false)
})

test('directory import targets are checked again after resolving symbolic links', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-directory-target-'))
  const allowedDirectory = path.join(directory, 'allowed')
  const outsideDirectory = path.join(directory, 'outside')
  try {
    await mkdir(allowedDirectory)
    await mkdir(outsideDirectory)
    await symlink(outsideDirectory, path.join(allowedDirectory, 'archive'))
    const allowedRoot = await realpath(allowedDirectory)

    await assert.rejects(
      resolveDirectoryImportTarget(allowedDirectory, 'archive', '.archive', [allowedRoot]),
      /不在允许范围内/,
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('automation command schemas reject unsupported kinds and normalize patches', () => {
  assert.throws(
    () => validateCommandPayload('run_automation_task', { kind: 'unknown' }),
    /自动化任务类型/,
  )
  assert.deepEqual(
    validateCommandPayload('update_automation_task', {
      kind: 'history_cleanup',
      patch: { enabled: 'true', intervalMinutes: '60', historyRetentionDays: '30', maxRetries: '2' },
    }),
    {
      kind: 'history_cleanup',
      patch: {
        enabled: true,
        intervalMinutes: 60,
        maxRetries: 2,
        historyRetentionDays: 30,
        directoryPath: undefined,
        directoryTargetGroupId: undefined,
        directoryArchivePath: undefined,
        directoryErrorPath: undefined,
        directoryStableSeconds: undefined,
        directoryRulesJson: undefined,
        generationCount: undefined,
        generationTargetGroupId: undefined,
        generationAllowRepeat: undefined,
        generationCustomFieldFilterText: undefined,
        backupRetentionCount: undefined,
        backupIncludeMedia: undefined,
        backupPreviewBeforeRestore: undefined,
      },
    },
  )
})


test('automation refuses work after ownership is lost, including between task stages', async () => {
  let owned = false
  let effects = 0
  const options = { heartbeatMs: 5, withConfiguredConn: (fn) => fn({
    execute: async (sql) => /SELECT/.test(sql) ? [[]] : [{ affectedRows: owned ? 1 : 0 }],
  }) }
  await assert.rejects(withAutomationHeartbeat({ kind: 'generate' }, async () => { effects += 1 }, options), /租约已变化/)
  assert.equal(effects, 0)
  owned = true
  await assert.rejects(withAutomationHeartbeat({ kind: 'generate' }, async (lease) => {
    effects += 1
    owned = false
    await lease.check()
    effects += 1
  }, options), /租约已变化/)
  assert.equal(effects, 1)
})
