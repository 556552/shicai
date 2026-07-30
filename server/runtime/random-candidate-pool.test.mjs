import assert from 'node:assert/strict'
import test from 'node:test'
import { createRandomRepository } from '../domain/random.repository.mjs'
import { generateRandomSelection } from '../random-engine.mjs'

test('ephemeral candidate pools use server random without opening the database', async () => {
  const commands = createRandomRepository({
    generateRandomSelection,
    normalizeRandomPreviousPayload: (value) => value ?? {},
    normalizeRandomRulePayload: (value) => ({ ...value, engine: 'server' }),
    withConfiguredConn: () => {
      throw new Error('ephemeral candidates must not open the database')
    },
  })

  const result = await commands.generate_random_selection({
    candidates: [
      { id: 'a', value: '第一段', weight: 1, enabled: true, uniqueKey: 'a', item: { id: 'a' } },
      { id: 'b', value: '第二段', weight: 1, enabled: true, uniqueKey: 'b', item: { id: 'b' } },
    ],
    compact: true,
    previous: {},
    rule: { count: 4, allowRepeat: true, seed: 'server-seed', weightMode: 'equal' },
  })

  assert.equal(result.itemIds.length, 4)
  assert.equal(result.meta.engine, 'server')
  assert.equal('selections' in result, false)
  assert.equal('values' in result, false)
})
