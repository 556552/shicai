import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const url = new URL('./relations.repository.mjs', import.meta.url)
const source = process.env.PERF_TEST_BASELINE
  ? execFileSync('git', ['show', '7edf8e2d:server/domain/relations.repository.mjs'], { encoding: 'utf8' })
  : await readFile(url, 'utf8')
const dataUrl = (text) => `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
let boltQuery
// 用受控 Bolt 边界验证租约与投影水位，SQL 图回退仍执行真实 repository 代码。
const configUrl = dataUrl(`export const GRAPH_ENGINE = 'neo4j', GRAPH_QUERY_MAX_NODES = 1000; export const neo4jGraphEnabled = () => true`)
const queryUrl = dataUrl(`export const loadNeo4jNeighborhood = (...args) => globalThis.__graphLeaseTestQuery(...args); export const findNeo4jMaterialPath = loadNeo4jNeighborhood`)
const { createRelationsRepository } = await import(dataUrl(source.replace(/from '(\.\.?\/[^']+)'/g, (_match, relative) => {
  const dependency = relative.endsWith('/graph/config.mjs') ? configUrl : relative.endsWith('/graph/graph-query.mjs') ? queryUrl : new URL(relative, url).href
  return `from '${dependency}'`
})))

test('Bolt requests release SQL leases and validate dataset and completed projection changes', async (t) => {
  globalThis.__graphLeaseTestQuery = (...args) => boltQuery(...args)
  t.after(() => { delete globalThis.__graphLeaseTestQuery })
  for (const mutation of ['none', 'pending', 'completed', 'dataset']) {
    let leases = 0, watermark = 1, pending = 0, scope = 'first'
    const conn = { query: async (sql) => sql.includes('graph_projection_state')
      ? [[{ status: 'ready', pending, last_outbox_id: watermark, dataset_scope: scope }]] : [[]], execute: async () => [[]] }
    const withConnection = async (fn) => { leases++; try { return await fn(conn) } finally { leases-- } }
    const repo = createRelationsRepository({ withConfiguredConn: withConnection, withConfiguredReadConn: withConnection })
    boltQuery = async () => {
      assert.equal(leases, 0, 'Bolt 等待不能占用 SQL 租约')
      if (mutation === 'pending') pending++
      if (mutation === 'completed') watermark++
      if (mutation === 'dataset') scope = 'restored'
      return []
    }
    const result = await repo.load_material_graph({ itemId: 1, depth: 2, limit: 20 })
    assert.equal(result.engine, mutation === 'none' ? 'neo4j' : 'sql')
    assert.equal(leases, 0)
    if (mutation !== 'none') assert.match(result.fallbackReason, /数据已变化/)
  }
})