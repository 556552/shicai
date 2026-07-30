import {
  GRAPH_PROJECTION_BATCH_SIZE,
  GRAPH_SPACE,
  neo4jGraphEnabled,
} from './config.mjs'
import { executeGraphQuery } from './neo4j-client.mjs'
import { withConfiguredConn } from '../runtime/schema.mjs'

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
     SET edge.typeKey = $typeKey, edge.revision = $revision, edge.updatedAt = $updatedAt`,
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

async function rebuildProjection(conn) {
  await executeGraphQuery(
    `CREATE CONSTRAINT rts_material_space_item IF NOT EXISTS
     FOR (node:RTSMaterial) REQUIRE (node.space, node.itemId) IS UNIQUE`,
  )
  await executeGraphQuery(
    `CREATE INDEX rts_link_space_relation IF NOT EXISTS
     FOR ()-[edge:RTS_LINK]-() ON (edge.space, edge.relationId)`,
  )
  await executeGraphQuery(
    'MATCH (node:RTSMaterial {space: $space}) DETACH DELETE node',
    { space: GRAPH_SPACE },
  )
  let cursor = 0
  while (true) {
    const [rows] = await conn.execute(
      `SELECT id, source_item_id, target_item_id, type_key, revision, updated_at
       FROM material_relations
       WHERE id > ?
       ORDER BY id ASC
       LIMIT ?`,
      [cursor, GRAPH_PROJECTION_BATCH_SIZE],
    )
    if (!rows.length) break
    await projectRelationBatch(rows)
    cursor = Number(rows.at(-1).id)
  }
}

async function projectEvent(conn, event) {
  let payload
  try { payload = JSON.parse(event.payload_json || '{}') } catch { payload = {} }
  if (event.event_type === 'rebuild') return rebuildProjection(conn)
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
  if (!neo4jGraphEnabled()) return false
  return withConfiguredConn(async (conn) => {
    const [lockRows] = await conn.query("SELECT GET_LOCK('rts-graph-projection', 0) AS acquired")
    if (Number(lockRows[0]?.acquired ?? 0) !== 1) return false
    try {
      // 全局按 outbox ID 严格处理；较早事件退避时不越过它，避免旧事件覆盖新投影。
      const [events] = await conn.execute(
        `SELECT id, event_type, entity_key, payload_json, attempts,
           IF(next_attempt_at IS NULL OR next_attempt_at <= CURRENT_TIMESTAMP, 1, 0) AS due
         FROM graph_projection_outbox
         WHERE processed_at IS NULL
         ORDER BY id ASC
         LIMIT ?`,
        [GRAPH_PROJECTION_BATCH_SIZE],
      )
      if (!events.length || Number(events[0].due) !== 1) return false
      await conn.query("UPDATE graph_projection_state SET status = 'syncing', last_error = NULL WHERE id = 1")
      for (const event of events) {
        if (Number(event.due) !== 1) break
        try {
          await projectEvent(conn, event)
          await conn.execute(
            'UPDATE graph_projection_outbox SET processed_at = CURRENT_TIMESTAMP, last_error = NULL WHERE id = ?',
            [Number(event.id)],
          )
          await conn.execute(
            `UPDATE graph_projection_state
             SET status = 'ready', last_outbox_id = ?, last_success_at = CURRENT_TIMESTAMP,
               last_rebuild_at = IF(? = 'rebuild', CURRENT_TIMESTAMP, last_rebuild_at), last_error = NULL
             WHERE id = 1`,
            [Number(event.id), event.event_type],
          )
        } catch (error) {
          const attempts = Number(event.attempts ?? 0) + 1
          const message = errorMessage(error)
          await conn.execute(
            `UPDATE graph_projection_outbox
             SET attempts = ?, next_attempt_at = ?, last_error = ?
             WHERE id = ?`,
            [attempts, nextRetryAt(attempts), message, Number(event.id)],
          )
          await conn.execute(
            "UPDATE graph_projection_state SET status = 'error', last_error = ? WHERE id = 1",
            [message],
          )
          throw error
        }
      }
      await conn.query(
        `DELETE FROM graph_projection_outbox
         WHERE processed_at IS NOT NULL
           AND processed_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY)
         LIMIT 1000`,
      )
      return true
    } finally {
      await conn.query("SELECT RELEASE_LOCK('rts-graph-projection') AS released").catch(() => undefined)
    }
  })
}
