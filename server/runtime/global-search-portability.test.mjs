import assert from 'node:assert/strict'
import test from 'node:test'
import { createAccessRepository } from '../domain/access.repository.mjs'
import { historyLikePattern } from './history-helpers.mjs'

test('browser MySQL search keeps fulltext indexes while SQLite uses its portable path', async () => {
  const statements = []
  const connection = {
    driver: 'mysql',
    async query(sql) {
      statements.push(sql)
      return [[], []]
    },
  }
  const repository = createAccessRepository({
    historyLikePattern,
    withConfiguredConn: (handler) => handler(connection),
  })

  await repository.global_search({ query: 'portable search', limit: 8 })

  const source = statements.join('\n')
  assert.match(source, /MATCH\(title, value, tags_json, note\) AGAINST/)
  assert.match(source, /MATCH\(value, tags_json\) AGAINST/)
  assert.match(source, /MATCH\(result_name, source_label, result, rule_snapshot\) AGAINST/)
})

test('SQLite search routes large text entities through FTS5 row ids', async () => {
  const statements = []
  const connection = {
    driver: 'sqlite',
    async query(sql) {
      statements.push(sql)
      return [[], []]
    },
  }
  const repository = createAccessRepository({
    historyLikePattern,
    withConfiguredConn: (handler) => handler(connection),
  })

  await repository.global_search({ query: '全文搜索 关键词', limit: 8 })

  const source = statements.join('\n')
  assert.match(source, /material_items_fts MATCH \?/)
  assert.match(source, /quote_items_fts MATCH \?/)
  assert.match(source, /generation_history_fts MATCH \?/)
})
