import { randomBytes } from 'node:crypto'
import {
  GRAPH_PROJECTION_BATCH_SIZE,
  GRAPH_SPACE,
  neo4jGraphEnabled,
} from './config.mjs'
import { executeGraphQuery } from './neo4j-client.mjs'
import { withConfiguredConn } from '../runtime/schema.mjs'

let graphProjectionRunning = false

function errorMessage(error) {
  return `${error?.message ?? error ?? '未知错误'}`.slice(0, 1000)
}

function nextRetryAt(attempts) {
  const delayMs = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(10, Math.max(0, attempts))))
  return new Date(Date.now() + delayMs).toISOString().slice(0, 19).replace('T', ' ')
}

async function projectRelation(payload) {
  await executeGraphQuery(
    `OPTIONAL MATCH ()-[previous:RTS_LINK {space: $space, relationId: $relationId}]->()
     DELETE previous
     WITH 1 AS projection
     MERGE (source:RTSMaterial {space: $space, itemId: $sourceItemId})
     MERGE (target:RTSMaterial {space: $space, itemId: $targetItemId})
     MERGE (source)-[edge:RTS_LINK {space: $space, relationId: $relationId}]->(target)
     SET edge.typeKey = CASE WHEN coalesce(edge.revision, 0) <= $revision THEN $typeKey ELSE edge.typeKey END,
         edge.revision = CASE WHEN coalesce(edge.revision, 0) <= $revision THEN $revision ELSE edge.revision END,
         edge.updatedAt = CASE WHEN coalesce(edge.revision, 0) <= $revision THEN $updatedAt ELSE edge.updatedAt END`,
    {
      space: GRAPH_SPACE,
      relationId: Number(payload.relationId),
      sourceItemId: Number(payload.sourceItemId),
      targetItemId: Number(payload.targetItemId),
      typeKey: `${payload.typeKey ?? ''}`,
      revision: Number(payload.revision ?? 1),
      updatedAt: `${payload.updatedAt ?? new Date().toISOString()}`,
    },
  )
}

async function deleteRelation(payload) {
  await executeGraphQuery(
    `MATCH ()-[edge:RTS_LINK {space: $space, relationId: $relationId}]->()
     DELETE edge`,
    { space: GRAPH_SPACE, relationId: Number(payload.relationId) },
  )
}

async function projectRelationBatch(rows) {
  if (!rows.length) return
  // 中文注释：全量重建按批写入，避免大型关系图为每条边产生一次 Bolt 往返。
  await executeGraphQuery(
    `UNWIND $relations AS relation
     MERGE (source:RTSMaterial {space: $space, itemId: relation.sourceItemId})
     MERGE (target:RTSMaterial {space: $space, itemId: relation.targetItemId})
     MERGE (source)-[edge:RTS_LINK {space: $space, relationId: relation.relationId}]->(target)
     SET edge.typeKey = relation.typeKey,
       edge.revision = relation.revision,
       edge.updatedAt = relation.updatedAt`,
    {
      space: GRAPH_SPACE,
      relations: rows.map((row) => ({
        relationId: Number(row.id),
        sourceItemId: Number(row.source_item_id),
        targetItemId: Number(row.target_item_id),
        typeKey: `${row.type_key}`,
        revision: Number(row.revision ?? 1),
        updatedAt: `${row.updated_at ?? new Date().toISOString()}`,
      })),
    },
  )
}

async function rebuildProjection(assertLease) {
  await assertLease()
  await executeGraphQuery(
    `CREATE CONSTRAINT rts_material_space_item IF NOT EXISTS
     FOR (node:RTSMaterial) REQUIRE (node.space, node.itemId) IS UNIQUE`,
  )
  await assertLease()
  await executeGraphQuery(
    `CREATE INDEX rts_link_space_relation IF NOT EXISTS
     FOR ()-[edge:RTS_LINK]-() ON (edge.space, edge.relationId)`,
  )
  await assertLease()
  await executeGraphQuery(
    'MATCH (node:RTSMaterial {space: $space}) DETACH DELETE node',
    { space: GRAPH_SPACE },
  )
  let cursor = 0
  while (true) {
    const rows = await withConfiguredConn(async (conn) => {
      const [batch] = await conn.execute(
        `SELECT id, source_item_id, target_item_id, type_key, revision, updated_at
         FROM material_relations
         WHERE id > ?
         ORDER BY id ASC
         LIMIT ?`,
        [cursor, GRAPH_PROJECTION_BATCH_SIZE],
      )
      return batch
    })
    if (!rows.length) break
    await assertLease()
    await projectRelationBatch(rows)
    cursor = Number(rows.at(-1).id)
  }
}

async function projectEvent(event, assertLease) {
  let payload
  try { payload = JSON.parse(event.payload_json || '{}') } catch { payload = {} }
  if (event.event_type === 'rebuild') return rebuildProjection(assertLease)
  if (event.event_type === 'relation_upsert') return projectRelation(payload)
  if (event.event_type === 'relation_delete') return deleteRelation(payload)
  throw new Error(`未知图投影事件：${event.event_type}`)
}

export async function enqueueGraphRebuildIfNeeded() {
  if (!neo4jGraphEnabled()) return false
  return withConfiguredConn(async (conn) => {
    const [stateRows] = await conn.query(
      'SELECT last_success_at FROM graph_projection_state WHERE id = 1',
    )
    const [pendingRows] = await conn.query(
      "SELECT id FROM graph_projection_outbox WHERE processed_at IS NULL AND event_type = 'rebuild' LIMIT 1",
    )
    if (pendingRows.length) return false
    const lastSuccessAt = stateRows[0]?.last_success_at ?? null
    const [changedRows] = await conn.execute(
      `SELECT id
       FROM operation_journal
       WHERE action IN (
         'create_material_relation',
         'update_material_relation',
         'delete_material_relation',
         'create_material_relation_type',
         'update_material_relation_type',
         'delete_material_relation_type',
         'restore_backup'
       )
         AND (? IS NULL OR created_at > ?)
       LIMIT 1`,
      [lastSuccessAt, lastSuccessAt],
    )
    if (lastSuccessAt && !changedRows.length) return false
    await conn.query(
      "INSERT INTO graph_projection_outbox (event_type, entity_key, payload_json) VALUES ('rebuild', 'material-graph', '{}')",
    )
    return true
  })
}

export async function runGraphProjectionOnce() {
  if (!neo4jGraphEnabled() || graphProjectionRunning) return false
  graphProjectionRunning = true
  try {
    const events = await withConfiguredConn(async (conn) => {
      const [lockRows] = await conn.query("SELECT GET_LOCK('rts-graph-projection', 0) AS acquired")
      if (Number(lockRows[0]?.acquired ?? 0) !== 1) return []
      try {
        const [rows] = await conn.execute(
          `SELECT id, event_type, entity_key, payload_json, attempts,
             IF(next_attempt_at IS NULL OR next_attempt_at <= CURRENT_TIMESTAMP, 1, 0) AS due
           FROM graph_projection_outbox
           WHERE processed_at IS NULL
           ORDER BY id ASC
           LIMIT ?`,
          [GRAPH_PROJECTION_BATCH_SIZE],
        )
        const firstDeferred = rows.findIndex((row) => Number(row.due) !== 1)
        const dueRows = rows.slice(0, firstDeferred < 0 ? rows.length : firstDeferred)
        if (!dueRows.length) return []
        const ids = dueRows.map((event) => Number(event.id))
        const ownerToken = randomBytes(16).toString('hex')
        // 先领取再释放 SQL 连接，Bolt 网络期间不占用写连接。
        await conn.execute(
          `UPDATE graph_projection_outbox
           SET next_attempt_at = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE),
               owner_token = ?
           WHERE id IN (${ids.map(() => '?').join(',')}) AND processed_at IS NULL`,
          [ownerToken, ...ids],
        )
        await conn.query("UPDATE graph_projection_state SET status = 'syncing', last_error = NULL WHERE id = 1")
        return dueRows.map((event) => ({ ...event, ownerToken }))
      } finally {
        await conn.query("SELECT RELEASE_LOCK('rts-graph-projection') AS released").catch(() => undefined)
      }
    })
    if (!events.length) return false
    for (const event of events) {
      try {
        // 中文注释：批次可能超过初始租期；每个事件及重建分批前续租，失去所有权后停止旧执行者。
        const assertLease = async () => {
          const [renewed] = await withConfiguredConn((conn) => conn.execute(
            `UPDATE graph_projection_outbox
             SET next_attempt_at = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE)
             WHERE id = ? AND owner_token = ? AND processed_at IS NULL`,
            [Number(event.id), event.ownerToken],
          ))
          if (!Number(renewed.affectedRows ?? 0)) throw new Error('图投影租约已失效')
        }
        await assertLease()
        await projectEvent(event, assertLease)
        const confirmed = await withConfiguredConn(async (conn) => {
          const [confirm] = await conn.execute(
            `UPDATE graph_projection_outbox
             SET processed_at = CURRENT_TIMESTAMP, last_error = NULL, owner_token = NULL
             WHERE id = ? AND owner_token = ? AND processed_at IS NULL`,
            [Number(event.id), event.ownerToken],
          )
          if (!Number(confirm.affectedRows ?? 0)) return false
          await conn.execute(
            `UPDATE graph_projection_state
             SET status = 'ready', last_outbox_id = ?, last_success_at = CURRENT_TIMESTAMP,
               last_rebuild_at = IF(? = 'rebuild', CURRENT_TIMESTAMP, last_rebuild_at), last_error = NULL
             WHERE id = 1`,
            [Number(event.id), event.event_type],
          )
          return true
        })
        if (!confirmed) return false
      } catch (error) {
        const attempts = Number(event.attempts ?? 0) + 1
        const message = errorMessage(error)
        const recorded = await withConfiguredConn(async (conn) => {
          const [failure] = await conn.execute(
            `UPDATE graph_projection_outbox SET attempts = ?, next_attempt_at = ?, last_error = ?
             WHERE id = ? AND owner_token = ? AND processed_at IS NULL`,
            [attempts, nextRetryAt(attempts), message, Number(event.id), event.ownerToken],
          )
          if (!Number(failure.affectedRows ?? 0)) return false
          await conn.execute("UPDATE graph_projection_state SET status = 'error', last_error = ? WHERE id = 1", [message])
          return true
        })
        if (!recorded) return false
        throw error
      }
    }
    await withConfiguredConn((conn) => conn.query(
      `DELETE FROM graph_projection_outbox
       WHERE processed_at IS NOT NULL AND processed_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY)
       LIMIT 1000`,
    ))
    return true
  } finally {
    graphProjectionRunning = false
  }
}