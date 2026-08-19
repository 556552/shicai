import assert from 'node:assert/strict'
import test from 'node:test'
import { createLocalAutomationPublicAgentRateLimiter } from './local-automation-rate-limit.mjs'

test('public local automation agent endpoints are rate limited per IP and command', () => {
  const limiter = createLocalAutomationPublicAgentRateLimiter({ limit: 2, windowMs: 1_000, maxBuckets: 64 })
  limiter.check('agent_heartbeat_local_automation_device', '192.0.2.1', 0)
  limiter.check('agent_heartbeat_local_automation_device', '192.0.2.1', 1)
  assert.throws(
    () => limiter.check('agent_heartbeat_local_automation_device', '192.0.2.1', 2),
    (error) => error?.statusCode === 429 && error?.code === 'LOCAL_AUTOMATION_RATE_LIMITED',
  )
  limiter.check('agent_claim_local_automation_job', '192.0.2.1', 2)
  limiter.check('agent_heartbeat_local_automation_device', '192.0.2.1', 1_000)
})

test('the limiter leaves ordinary authenticated command names alone', () => {
  const limiter = createLocalAutomationPublicAgentRateLimiter({ limit: 1 })
  limiter.check('create_local_automation_plan', '192.0.2.2', 0)
  limiter.check('create_local_automation_plan', '192.0.2.2', 1)
  assert.equal(limiter.size(), 0)
})
