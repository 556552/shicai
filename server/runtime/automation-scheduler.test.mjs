import assert from 'node:assert/strict'
import test from 'node:test'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import {
  automationRetryDelayMs,
  normalizeAutomationTaskConfig,
  runAutomationSchedulerOnce,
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
