import assert from 'node:assert/strict'
import test from 'node:test'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import {
  automationRetryDelayMs,
  normalizeAutomationTaskConfig,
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
      generationCount: 10_000,
      generationTargetGroupId: 8,
      generationAllowRepeat: true,
      backupRetentionCount: undefined,
    },
  )
})

test('automation retry delay uses bounded exponential backoff', () => {
  assert.equal(automationRetryDelayMs(1) > 0, true)
  assert.equal(automationRetryDelayMs(2), automationRetryDelayMs(1) * 2)
  assert.equal(automationRetryDelayMs(100), automationRetryDelayMs(99))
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
        generationCount: undefined,
        generationTargetGroupId: undefined,
        generationAllowRepeat: undefined,
        backupRetentionCount: undefined,
      },
    },
  )
})
