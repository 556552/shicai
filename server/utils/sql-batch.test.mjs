import assert from 'node:assert/strict'
import test from 'node:test'
import { loadAutoIncrementStep } from './sql-batch.mjs'

test('loadAutoIncrementStep respects the current MySQL session and safely defaults elsewhere', async () => {
  let queries = 0
  const mysqlStep = await loadAutoIncrementStep({
    driver: 'mysql',
    query: async (sql) => {
      queries += 1
      assert.equal(sql, 'SELECT @@auto_increment_increment AS value')
      return [[{ value: 3 }], []]
    },
  })
  assert.equal(mysqlStep, 3)
  assert.equal(queries, 1)

  assert.equal(await loadAutoIncrementStep({ driver: 'sqlite' }), 1)
})