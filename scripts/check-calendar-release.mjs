import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

await import('./verify-calendar-fixtures.mjs')
await import('./check-calendar-reference.mjs')

const vitest = spawnSync(
  process.execPath,
  ['node_modules/vitest/vitest.mjs', 'run', 'src/calendar'],
  { stdio: 'inherit' },
)
assert.equal(vitest.status, 0, '历法 V1 测试未通过')
console.log('Calendar Engine V1 release gate passed.')
