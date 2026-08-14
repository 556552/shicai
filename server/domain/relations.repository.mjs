import {
  mutationRequestAlreadyApplied,
  mutationRequestHash,
  normalizeClientRequestId,
} from '../runtime/idempotency.mjs'
import { expectedRevision, revisionConflict } from '../runtime/revisions.mjs'
import { GRAPH_ENGINE, GRAPH_QUERY_MAX_NODES, neo4jGraphEnabled } from '../graph/config.mjs'
import { findNeo4jMaterialPath, loadNeo4jNeighborhood } from '../graph/graph-query.mjs'

function relationTypeFromRow(row) {
  return {
    key: `${row.type_key}`,
    forwardName: `${row.forward_name}`,
    reverseName: `${row.reverse_name}`,
    symmetric: Number(row.symmetric) !== 0,
    color: row.color ? `${row.color}` : null,
    enabled: Number(row.enabled) !== 0,
    sortOrder: Number(row.sort_order ?? 0),
  }
}

function materialNodeFromRow(row, prefix) {
  return {
    id: Number(row[`${prefix}_id`]),
    groupId: Number(row[`${prefix}_group_id`]),
    groupName: `${row[`${prefix}_group_name`] ?? ''}`,
    itemType: `${row[`${prefix}_item_type`] ?? 'text'}`,
    title: row[`${prefix}_title`] === null ? null : `${row[`${prefix}_title`]}`,
    valuePreview: `${row[`${prefix}_value`] ?? ''}`.slice(0, 240),
  }
}

function relationFromRow(row) {
  return {
    id: Number(row.id),
    revision: Number(row.revision ?? 1),
    sourceItemId: Number(row.source_item_id),
    targetItemId: Number(row.target_item_id),
    typeKey: `${row.type_key}`,
    context: `${row.context_text ?? ''}`,
    createdAt: `${row.created_at ?? ''}`,
    updatedAt: `${row.updated_at ?? ''}`,
    type: relationTypeFromRow(row),
    source: materialNodeFromRow(row, 'source'),
    target: materialNodeFromRow(row, 'target'),
  }
}

const RELATION_SELECT = `
  SELECT r.id, r.source_item_id, r.target_item_id, r.type_key, r.context_text, r.revision,
    r.created_at, r.updated_at,
    t.forward_name, t.reverse_name, t.symmetric, t.color, t.enabled, t.sort_order,
    source.id AS source_id, source.group_id AS source_group_id, source.item_type AS source_item_type,
    source.title AS source_title, source.value AS source_value, source_group.name AS source_group_name,
    target.id AS target_id, target.group_id AS target_group_id, target.item_type AS target_item_type,
    target.title AS target_title, target.value AS target_value, target_group.name AS target_group_name
  FROM material_relations r
  INNER JOIN material_relation_types t ON t.type_key = r.type_key
  INNER JOIN material_items source ON source.id = r.source_item_id AND source.deleted_at IS NULL
  INNER JOIN material_groups source_group ON source_group.id = source.group_id AND source_group.deleted_at IS NULL
  INNER JOIN material_items target ON target.id = r.target_item_id AND target.deleted_at IS NULL
  INNER JOIN material_groups target_group ON target_group.id = target.group_id AND target_group.deleted_at IS NULL`

async function relationRowsByIds(conn, relationIds) {
  const ids = [...new Set(relationIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(',')
  const [rows] = await conn.query(
    `${RELATION_SELECT} WHERE r.id IN (${placeholders}) ORDER BY r.id`,
    ids,
  )
  return rows.map(relationFromRow)
}

async function materialNodesByIds(conn, itemIds) {
  const ids = [...new Set(itemIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(',')
  const [rows] = await conn.query(
    `SELECT i.id AS node_id, i.group_id AS node_group_id, i.item_type AS node_item_type,
       i.title AS node_title, i.value AS node_value, g.name AS node_group_name
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.id IN (${placeholders}) AND i.deleted_at IS NULL AND g.deleted_at IS NULL`,
    ids,
  )
  return rows.map((row) => materialNodeFromRow(row, 'node'))
}

async function sqlNeighborhood(conn, rootItemId, depth, limit) {
  const visited = new Set([Number(rootItemId)])
  const relationIds = new Set()
  let frontier = [Number(rootItemId)]
  for (let level = 0; level < depth && frontier.length && visited.size < limit; level += 1) {
    const placeholders = frontier.map(() => '?').join(',')
    const [rows] = await conn.query(
      `SELECT id, source_item_id, target_item_id
       FROM material_relations
       WHERE source_item_id IN (${placeholders}) OR target_item_id IN (${placeholders})
       ORDER BY id
       LIMIT ?`,
      [...frontier, ...frontier, Math.max(limit * 4, 40)],
    )
    const next = []
    for (const row of rows) {
      relationIds.add(Number(row.id))
      for (const id of [Number(row.source_item_id), Number(row.target_item_id)]) {
        if (visited.has(id) || visited.size >= limit) continue
        visited.add(id)
        next.push(id)
      }
    }
    frontier = next
  }
  return relationRowsByIds(conn, [...relationIds])
}

async function sqlShortestPath(conn, sourceItemId, targetItemId, maxDepth) {
  const sourceId = Number(sourceItemId)
  const targetId = Number(targetItemId)
  if (sourceId === targetId) return { itemIds: [sourceId], relationIds: [] }
  const parents = new Map([[sourceId, null]])
  let frontier = [sourceId]
  const edgeLimit = Math.max(1000, GRAPH_QUERY_MAX_NODES * 8)
  for (let depth = 0; depth < maxDepth && frontier.length && parents.size < GRAPH_QUERY_MAX_NODES; depth += 1) {
    // 中文注释：防止稠密连通图生成超大 IN 语句并一次载入所有边。
    if (frontier.length > 500) throw new Error('图关系过密，请缩小查询深度或使用 Neo4j 图引擎')
    const placeholders = frontier.map(() => '?').join(',')
    const [rows] = await conn.query(
      `SELECT id, source_item_id, target_item_id
       FROM material_relations
       WHERE source_item_id IN (${placeholders}) OR target_item_id IN (${placeholders})
       ORDER BY id
       LIMIT ?`,
      [...frontier, ...frontier, edgeLimit],
    )
    if (rows.length >= edgeLimit) throw new Error('图关系过密，请缩小查询深度或使用 Neo4j 图引擎')
    const frontierSet = new Set(frontier)
    const next = []
    for (const row of rows) {
      const source = Number(row.source_item_id)
      const target = Number(row.target_item_id)
      const current = frontierSet.has(source) ? source : target
      const neighbor = current === source ? target : source
      if (parents.has(neighbor) || parents.size >= GRAPH_QUERY_MAX_NODES) continue
      parents.set(neighbor, { itemId: current, relationId: Number(row.id) })
      if (neighbor === targetId) {
        const itemIds = [targetId]
        const relationIds = []
        let cursor = targetId
        while (cursor !== sourceId) {
          const parent = parents.get(cursor)
          if (!parent) return { itemIds: [], relationIds: [] }
          relationIds.unshift(parent.relationId)
          itemIds.unshift(parent.itemId)
          cursor = parent.itemId
        }
        return { itemIds, relationIds }
      }
      next.push(neighbor)
    }
    frontier = next
  }
  if (frontier.length && parents.size >= GRAPH_QUERY_MAX_NODES) {
    throw new Error(`图查询超过 ${GRAPH_QUERY_MAX_NODES} 个节点，请缩小范围`)
  }
  return { itemIds: [], relationIds: [] }
}

async function enqueueProjection(conn, eventType, entityKey, payload) {
  if (!neo4jGraphEnabled()) return
  await conn.execute(
    `INSERT INTO graph_projection_outbox (event_type, entity_key, payload_json)
     VALUES (?, ?, ?)`,
    [eventType, entityKey, JSON.stringify(payload ?? {})],
  )
}

async function graphProjectionReady(conn) {
  if (!neo4jGraphEnabled()) return false
  const [rows] = await conn.query(
    `SELECT s.status,
       EXISTS(SELECT 1 FROM graph_projection_outbox WHERE processed_at IS NULL LIMIT 1) AS pending
     FROM graph_projection_state s
     WHERE s.id = 1`,
  )
  return rows[0]?.status === 'ready' && Number(rows[0]?.pending ?? 0) === 0
}

async function activeItemExists(conn, itemId) {
  const [rows] = await conn.execute(
    `SELECT i.id
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.id = ? AND i.deleted_at IS NULL AND g.deleted_at IS NULL`,
    [Number(itemId)],
  )
  return rows.length > 0
}

export function createRelationsRepository(ctx) {
  const {
    actorLabel,
    withConfiguredConn,
    writeOperationJournal,
  } = ctx

  return {
    async list_material_relation_types(payload) {
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.query(
          `SELECT type_key, forward_name, reverse_name, symmetric, color, enabled, sort_order
           FROM material_relation_types
           ${payload.includeDisabled ? '' : 'WHERE enabled = 1'}
           ORDER BY sort_order, type_key`,
        )
        return rows.map(relationTypeFromRow)
      })
    },

    async save_material_relation_type(payload, req) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const key = `${payload.key}`.trim()
          const [beforeRows] = await conn.execute(
            'SELECT type_key, symmetric FROM material_relation_types WHERE type_key = ?',
            [key],
          )
          if (beforeRows.length) {
            await conn.execute(
              `UPDATE material_relation_types
               SET forward_name = ?, reverse_name = ?, symmetric = ?, color = ?, enabled = ?, sort_order = ?
               WHERE type_key = ?`,
              [
                payload.forwardName,
                payload.reverseName,
                payload.symmetric ? 1 : 0,
                payload.color || null,
                payload.enabled ? 1 : 0,
                payload.sortOrder,
                key,
              ],
            )
          } else {
            await conn.execute(
              `INSERT INTO material_relation_types
                 (type_key, forward_name, reverse_name, symmetric, color, enabled, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                key,
                payload.forwardName,
                payload.reverseName,
                payload.symmetric ? 1 : 0,
                payload.color || null,
                payload.enabled ? 1 : 0,
                payload.sortOrder,
              ],
            )
          }
          if (payload.symmetric && Number(beforeRows[0]?.symmetric ?? 1) === 0) {
            await conn.execute(
              `INSERT IGNORE INTO material_relations
                 (source_item_id, target_item_id, type_key, context_text, metadata_json, revision)
               SELECT target_item_id, source_item_id, type_key, context_text, metadata_json, revision + 1
               FROM material_relations
               WHERE type_key = ? AND source_item_id > target_item_id`,
              [key],
            )
            await conn.execute(
              'DELETE FROM material_relations WHERE type_key = ? AND source_item_id > target_item_id',
              [key],
            )
            await enqueueProjection(conn, 'rebuild', 'material-graph', {})
          }
          await writeOperationJournal(conn, {
            action: beforeRows.length ? 'update_material_relation_type' : 'create_material_relation_type',
            targetType: 'material_relation_type',
            targetId: 0,
            targetLabel: key,
            actorLabel: actorLabel(req, payload),
            summary: `已保存关系类型“${payload.forwardName}”`,
            payload: { key },
          })
          await conn.commit()
          return { key, message: '关系类型已保存' }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async delete_material_relation_type(payload, req) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [countRows] = await conn.execute(
            'SELECT COUNT(*) AS total FROM material_relations WHERE type_key = ?',
            [payload.key],
          )
          if (Number(countRows[0]?.total ?? 0) > 0) throw new Error('该关系类型仍在使用，不能删除')
          const [result] = await conn.execute(
            'DELETE FROM material_relation_types WHERE type_key = ?',
            [payload.key],
          )
          if (Number(result.affectedRows ?? 0) > 0) {
            await writeOperationJournal(conn, {
              action: 'delete_material_relation_type',
              targetType: 'material_relation_type',
              targetId: 0,
              targetLabel: payload.key,
              actorLabel: actorLabel(req, payload),
              summary: `已删除关系类型“${payload.key}”`,
              payload: { key: payload.key },
            })
          }
          await conn.commit()
          return { deletedCount: Number(result.affectedRows ?? 0), message: '关系类型已删除' }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async load_material_relations(payload) {
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute(
          `${RELATION_SELECT}
           WHERE r.source_item_id = ? OR r.target_item_id = ?
           ORDER BY r.updated_at DESC, r.id DESC
           LIMIT ?`,
          [payload.itemId, payload.itemId, payload.limit],
        )
        return rows.map(relationFromRow)
      })
    },

    async search_material_relation_targets(payload) {
      return withConfiguredConn(async (conn) => {
        const parameters = [payload.itemId]
        const conditions = ['i.id <> ?', 'i.deleted_at IS NULL', 'g.deleted_at IS NULL']
        if (payload.groupId) {
          conditions.push('i.group_id = ?')
          parameters.push(payload.groupId)
        }
        if (payload.searchTerm) {
          conditions.push("(COALESCE(i.title, '') LIKE ? ESCAPE '\\\\' OR i.value LIKE ? ESCAPE '\\\\')")
          const like = `%${payload.searchTerm.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
          parameters.push(like, like)
        }
        parameters.push(payload.limit)
        const [rows] = await conn.query(
          `SELECT i.id AS node_id, i.group_id AS node_group_id, i.item_type AS node_item_type,
             i.title AS node_title, i.value AS node_value, g.name AS node_group_name
           FROM material_items i
           INNER JOIN material_groups g ON g.id = i.group_id
           WHERE ${conditions.join(' AND ')}
           ORDER BY i.updated_at DESC, i.id DESC
           LIMIT ?`,
          parameters,
        )
        return rows.map((row) => materialNodeFromRow(row, 'node'))
      })
    },

    async save_material_relation(payload, req) {
      return withConfiguredConn(async (conn) => {
        const requestId = normalizeClientRequestId(payload.requestId)
        const requestHash = mutationRequestHash({
          id: payload.id ?? null,
          sourceItemId: payload.sourceItemId,
          targetItemId: payload.targetItemId,
          typeKey: payload.typeKey,
          context: payload.context,
          expectedRevision: payload.expectedRevision ?? null,
        })
        await conn.beginTransaction()
        try {
          if (await mutationRequestAlreadyApplied(conn, {
            requestId,
            commandName: 'save_material_relation',
            requestHash,
          })) {
            await conn.commit()
            return { id: Number(payload.id ?? 0), unchanged: true, message: '关系已保存' }
          }
          if (payload.sourceItemId === payload.targetItemId) throw new Error('素材不能关联自身')
          if (!(await activeItemExists(conn, payload.sourceItemId)) || !(await activeItemExists(conn, payload.targetItemId))) {
            throw new Error('来源素材或目标素材不存在')
          }
          const [typeRows] = await conn.execute(
            `SELECT type_key, symmetric
             FROM material_relation_types
             WHERE type_key = ? AND enabled = 1`,
            [payload.typeKey],
          )
          if (!typeRows.length) throw new Error('关系类型不存在或已停用')
          let sourceItemId = Number(payload.sourceItemId)
          let targetItemId = Number(payload.targetItemId)
          if (Number(typeRows[0].symmetric) !== 0 && sourceItemId > targetItemId) {
            [sourceItemId, targetItemId] = [targetItemId, sourceItemId]
          }
          let relationId = Number(payload.id ?? 0)
          let revision = 1
          if (relationId > 0) {
            const [rows] = await conn.execute(
              'SELECT revision FROM material_relations WHERE id = ?',
              [relationId],
            )
            if (!rows.length) throw new Error('关系不存在')
            const currentRevision = Number(rows[0].revision ?? 1)
            const requestedRevision = expectedRevision(payload.expectedRevision)
            if (requestedRevision !== null && requestedRevision !== currentRevision) {
              throw revisionConflict('素材关系', currentRevision)
            }
            revision = currentRevision + 1
            await conn.execute(
              `UPDATE material_relations
               SET source_item_id = ?, target_item_id = ?, type_key = ?, context_text = ?, revision = ?
               WHERE id = ?`,
              [sourceItemId, targetItemId, payload.typeKey, payload.context || null, revision, relationId],
            )
          } else {
            try {
              const [result] = await conn.execute(
                `INSERT INTO material_relations
                   (source_item_id, target_item_id, type_key, context_text)
                 VALUES (?, ?, ?, ?)`,
                [sourceItemId, targetItemId, payload.typeKey, payload.context || null],
              )
              relationId = Number(result.insertId)
            } catch (error) {
              if (error?.code === 'ER_DUP_ENTRY') throw new Error('这条素材关系已经存在', { cause: error })
              throw error
            }
          }
          await enqueueProjection(conn, 'relation_upsert', `relation:${relationId}`, {
            relationId,
            sourceItemId,
            targetItemId,
            typeKey: payload.typeKey,
            revision,
            updatedAt: new Date().toISOString(),
          })
          await writeOperationJournal(conn, {
            action: payload.id ? 'update_material_relation' : 'create_material_relation',
            targetType: 'material_relation',
            targetId: relationId,
            targetLabel: `${sourceItemId} → ${targetItemId}`,
            actorLabel: actorLabel(req, payload),
            summary: payload.id ? '已更新素材关系' : '已建立素材关系',
            payload: { relationId, sourceItemId, targetItemId, typeKey: payload.typeKey },
          })
          await conn.commit()
          return { id: relationId, revision, message: '关系已保存' }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async delete_material_relation(payload, req) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [rows] = await conn.execute(
            'SELECT id, revision, source_item_id, target_item_id, type_key FROM material_relations WHERE id = ?',
            [payload.id],
          )
          if (!rows.length) {
            await conn.commit()
            return { deletedCount: 0, message: '关系不存在或已删除' }
          }
          const relation = rows[0]
          const requestedRevision = expectedRevision(payload.expectedRevision)
          if (requestedRevision !== null && requestedRevision !== Number(relation.revision ?? 1)) {
            throw revisionConflict('素材关系', Number(relation.revision ?? 1))
          }
          await conn.execute('DELETE FROM material_relations WHERE id = ?', [payload.id])
          await enqueueProjection(conn, 'relation_delete', `relation:${payload.id}`, {
            relationId: Number(payload.id),
          })
          await writeOperationJournal(conn, {
            action: 'delete_material_relation',
            targetType: 'material_relation',
            targetId: Number(payload.id),
            targetLabel: `${relation.source_item_id} → ${relation.target_item_id}`,
            actorLabel: actorLabel(req, payload),
            summary: '已删除素材关系',
            payload: { relationId: Number(payload.id), typeKey: relation.type_key },
          })
          await conn.commit()
          return { deletedCount: 1, message: '关系已删除' }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async load_material_graph(payload) {
      return withConfiguredConn(async (conn) => {
        let engine = 'sql'
        let fallbackReason = null
        let relations
        if (await graphProjectionReady(conn)) {
          try {
            const projected = await loadNeo4jNeighborhood(payload.itemId, payload.depth, payload.limit)
            relations = await relationRowsByIds(conn, projected.map((edge) => edge.relationId))
            engine = 'neo4j'
          } catch (error) {
            fallbackReason = `${error?.message ?? error}`.slice(0, 240)
          }
        } else if (neo4jGraphEnabled()) {
          fallbackReason = 'Neo4j 投影仍在同步，已使用 SQL 最新数据'
        }
        relations ??= await sqlNeighborhood(conn, payload.itemId, payload.depth, payload.limit)
        const nodes = new Map()
        for (const relation of relations) {
          nodes.set(relation.source.id, relation.source)
          nodes.set(relation.target.id, relation.target)
        }
        if (!nodes.has(payload.itemId)) {
          const [root] = await materialNodesByIds(conn, [payload.itemId])
          if (root) nodes.set(root.id, root)
        }
        return {
          rootItemId: payload.itemId,
          engine,
          configuredEngine: GRAPH_ENGINE,
          fallbackReason,
          nodes: [...nodes.values()],
          edges: relations,
        }
      })
    },

    async find_material_relation_path(payload) {
      return withConfiguredConn(async (conn) => {
        let engine = 'sql'
        let path = null
        let fallbackReason = null
        if (await graphProjectionReady(conn)) {
          try {
            path = await findNeo4jMaterialPath(payload.sourceItemId, payload.targetItemId, payload.maxDepth)
            engine = 'neo4j'
          } catch (error) {
            fallbackReason = `${error?.message ?? error}`.slice(0, 240)
          }
        } else if (neo4jGraphEnabled()) {
          fallbackReason = 'Neo4j 投影仍在同步，已使用 SQL 最新数据'
        }
        path ??= await sqlShortestPath(conn, payload.sourceItemId, payload.targetItemId, payload.maxDepth)
        const relations = await relationRowsByIds(conn, path.relationIds)
        const nodes = new Map()
        for (const relation of relations) {
          nodes.set(relation.source.id, relation.source)
          nodes.set(relation.target.id, relation.target)
        }
        for (const node of await materialNodesByIds(conn, path.itemIds)) nodes.set(node.id, node)
        return {
          engine,
          fallbackReason,
          found: path.itemIds.length > 0,
          itemIds: path.itemIds,
          nodes: path.itemIds.map((id) => nodes.get(id)).filter(Boolean),
          edges: path.relationIds.map((id) => relations.find((relation) => relation.id === id)).filter(Boolean),
        }
      })
    },

    async graph_projection_status() {
      return withConfiguredConn(async (conn) => {
        const [stateRows] = await conn.query(
          `SELECT status, last_outbox_id, last_success_at, last_rebuild_at, last_error, updated_at
           FROM graph_projection_state WHERE id = 1`,
        )
        const [countRows] = await conn.query(
          `SELECT
             SUM(CASE WHEN processed_at IS NULL THEN 1 ELSE 0 END) AS pending,
             SUM(CASE WHEN processed_at IS NULL AND last_error IS NOT NULL THEN 1 ELSE 0 END) AS failed
           FROM graph_projection_outbox`,
        )
        const state = stateRows[0] ?? {}
        return {
          configuredEngine: GRAPH_ENGINE,
          enabled: neo4jGraphEnabled(),
          status: neo4jGraphEnabled() ? `${state.status ?? 'idle'}` : 'sql_only',
          pendingCount: Number(countRows[0]?.pending ?? 0),
          failedCount: Number(countRows[0]?.failed ?? 0),
          lastOutboxId: state.last_outbox_id === null ? null : Number(state.last_outbox_id),
          lastSuccessAt: state.last_success_at ?? null,
          lastRebuildAt: state.last_rebuild_at ?? null,
          lastError: state.last_error ?? null,
          updatedAt: state.updated_at ?? null,
        }
      })
    },

    async rebuild_graph_projection(payload, req) {
      return withConfiguredConn(async (conn) => {
        if (!neo4jGraphEnabled()) {
          return { queued: false, message: '当前使用 SQL 图引擎，无需重建 Neo4j 投影' }
        }
        await conn.beginTransaction()
        try {
          await conn.query(
            "DELETE FROM graph_projection_outbox WHERE processed_at IS NULL AND event_type = 'rebuild'",
          )
          await conn.query(
            "INSERT INTO graph_projection_outbox (event_type, entity_key, payload_json) VALUES ('rebuild', 'material-graph', '{}')",
          )
          await conn.query(
            "UPDATE graph_projection_state SET status = 'queued', last_error = NULL WHERE id = 1",
          )
          await writeOperationJournal(conn, {
            action: 'rebuild_graph_projection',
            targetType: 'material_graph',
            targetId: 0,
            targetLabel: 'Neo4j',
            actorLabel: actorLabel(req, payload),
            summary: '已安排重建 Neo4j 图投影',
            payload: {},
          })
          await conn.commit()
          return { queued: true, message: 'Neo4j 图投影已进入重建队列' }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }
}
