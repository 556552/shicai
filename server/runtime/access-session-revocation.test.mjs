import assert from 'node:assert/strict'
import test from 'node:test'
import { createAccessRepository } from '../domain/access.repository.mjs'

test('watch revocation database failures are returned instead of being reported as success', async () => {
  const databaseError = new Error('database unavailable')
  let memoryRevocations = 0
  const repository = createAccessRepository({
    revokeAccessSessions: () => {
      memoryRevocations += 1
      return { revokedCount: 1, message: 'browser revoked' }
    },
    withConfiguredConn: async () => { throw databaseError },
  })

  await assert.rejects(
    repository.revoke_access_sessions({ mode: 'session', sessionId: 'watch-session' }, {}),
    (error) => error === databaseError,
  )
  assert.equal(memoryRevocations, 0)
})

test('browser-only revocation remains available without a database adapter', async () => {
  const repository = createAccessRepository({
    revokeAccessSessions: () => ({ revokedCount: 1, message: 'browser revoked' }),
  })

  assert.deepEqual(
    await repository.revoke_access_sessions({ mode: 'all' }, {}),
    { revokedCount: 1, message: 'browser revoked' },
  )
})