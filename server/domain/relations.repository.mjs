import {
  mutationRequestAlreadyApplied,
  mutationRequestHash,
  normalizeClientRequestId,
} from '../runtime/idempotency.mjs'
import { expectedRevision, revisionConflict } from '../runtime/revisions.mjs'
import { loadRelationHealth, loadRelationSuggestions } from '../runtime/material-relation-suggestions.mjs'
import { GRAPH_ENGINE, GRAPH_QUERY_MAX_NODES, neo4jGraphEnabled } from '../graph/config.mjs'
import { findNeo4jMaterialPath, loadNeo4jNeighborhood } from '../graph/graph-query.mjs'
import {
  filterGraphRelations,
  graphFromRelations,
  loadGroupGraphRelations,
  loadLearningPlan,
  loadRelationSummary,
  loadRelationsForItem,
  materialNodeFromRow,
  materialNodesByIds,
  refreshRelationFieldValues,
  relationRowsByIds,
  relationTypeFromRow,
} from '../runtime/relation-helpers.mjs'

// 遍历阶段即过滤失效端点，避免先找到经过回收站的路径、再在展示时丢失节点。
const ACTIVE_GRAPH_EDGES_SQL = `SELECT r.id, r.source_item_id, r.target_item_id
  FROM material_relations r
  INNER JOIN material_items source ON source.id = r.source_item_id AND source.deleted_at IS NULL
  INNER JOIN material_groups source_group ON source_group.id = source.group_id AND source_group.deleted_at IS NULL
  INNER JOIN material_items target ON target.id = r.target_item_id AND target.deleted_at IS NULL
  INNER JOIN material_groups target_group ON target_group.id = target.group_id AND target_group.deleted_at IS NULL`

async function projectedNeighborhoodRelations(conn, projected, limit) {
  const relations = await relationRowsByIds(conn, projected.map((edge) => edge.relationId))
  // Neo4j 限制的是路径数；两个图谱入口均退回有界 SQL 遍历，避免截断出断开的图。
  const nodes = new Set(relations.flatMap((relation) => [relation.sourceItemId, relation.targetItemId]))
  if (nodes.size > limit) throw new Error('图投影超过节点预算，已使用 SQL 有界遍历')
  return relations
}

async function sqlNeighborhood(conn, rootItemId, depth, limit) {
  const visited = new Set([Number(rootItemId)])
  const relationIds = new Set()
  let frontier = [Number(rootItemId)]
  for (let level = 0; level < depth && frontier.length && visited.size < limit; level += 1) {
    const placeholders = frontier.map(() => '?').join(',')
    const [rows] = await conn.query(
      `${ACTIVE_GRAPH_EDGES_SQL}
       WHERE r.source_item_id IN (${placeholders}) OR r.target_item_id IN (${placeholders})
       ORDER BY r.id
       LIMIT ?`,
      [...frontier, ...frontier, Math.max(limit * 4, 40)],
    )
    const next = []
    for (const row of rows) {
      for (const id of [Number(row.source_item_id), Number(row.target_item_id)]) {
        if (visited.has(id) || visited.size >= limit) continue
        visited.add(id)
        next.push(id)
      }
      // 只返回已纳入节点预算的边，否则一层星形关系就能绕过 limit。
      if (visited.has(Number(row.source_item_id)) && visited.has(Number(row.target_item_id))) {
        relationIds.add(Number(row.id))
      }
    }
    frontier = next
  }
  return relationRowsByIds(conn, [...relationIds])
}

async function sqlShortestPath(conn, sourceItemId, targetItemId, maxDepth) {
  const sourceId = Number(sourceItemId)
  const targetId = Number(targetItemId)
  if (sourceId === targetId) return { itemIds: await activeItemExists(conn, sourceId) ? [sourceId] : [], relationIds: [] }
  const parents = new Map([[sourceId, null]])
  let frontier = [sourceId]
  const edgeLimit = Math.max(1000, GRAPH_QUERY_MAX_NODES * 8)
  for (let depth = 0; depth < maxDepth && frontier.length && parents.size < GRAPH_QUERY_MAX_NODES; depth += 1) {
    // 中文注释：防止稠密连通图生成超大 IN 语句并一次载入所有边。
    if (frontier.length > 500) throw new Error('图关系过密，请缩小查询深度或使用 Neo4j 图引擎')
    const placeholders = frontier.map(() => '?').join(',')
    const [rows] = await conn.query(
      `${ACTIVE_GRAPH_EDGES_SQL}
       WHERE r.source_item_id IN (${placeholders}) OR r.target_item_id IN (${placeholders})
       ORDER BY r.id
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

async function graphProjectionVersion(conn) {
  if (!neo4jGraphEnabled()) return null
  const [rows] = await conn.query(
    `SELECT s.status, s.last_outbox_id,
       (SELECT scope_uid FROM clipboard_states WHERE id = 1) AS dataset_scope,
       EXISTS(SELECT 1 FROM graph_projection_outbox WHERE processed_at IS NULL LIMIT 1) AS pending
     FROM graph_projection_state s
     WHERE s.id = 1`,
  )
  return rows[0]?.status === 'ready' && Number(rows[0]?.pending ?? 0) === 0
    ? JSON.stringify([rows[0].dataset_scope, rows[0].last_outbox_id]) : null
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
    withConfiguredReadConn,
    writeOperationJournal,
  } = ctx

  const withReadConn = withConfiguredReadConn ?? withConfiguredConn
  const graphQueries = ('graphQueries' in ctx ? ctx.graphQueries : null) ?? {
    enabled: neo4jGraphEnabled, ready: graphProjectionVersion,
    neighborhood: loadNeo4jNeighborhood, path: findNeo4jMaterialPath,
  }
  const projectGraph = async (query) => {
    if (!graphQueries.enabled()) return { projected: null, engine: 'sql', fallbackReason: null }
    const version = await withReadConn(graphQueries.ready)
    if (!version) {
      return { projected: null, engine: 'sql', fallbackReason: 'Neo4j 投影仍在同步，已使用 SQL 最新数据' }
    }
    // 远程图查询可能等待超时；等待期间释放本地读写连接。
    try { return { projected: await query(), engine: 'neo4j', fallbackReason: null, version } }
    catch (error) { return { projected: null, engine: 'sql', fallbackReason: `${error?.message ?? error}`.slice(0, 240) } }
  }

  const validateProjection = async (conn, projection) => {
    if (projection.engine !== 'neo4j' || await graphQueries.ready(conn) === projection.version) return projection
    // 已处理的 outbox 水位或恢复后的数据集标识变化，也必须回退到当前 SQL 数据。
    return { projected: null, engine: 'sql', fallbackReason: '查询期间图数据已变化，已使用 SQL 最新数据' }
  }

  return {
    async list_material_relation_types(payload) {
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.query(
          `SELECT type_key, forward_name, reverse_name, symmetric, color, enabled, sort_order, learning_role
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
               SET forward_name = ?, reverse_name = ?, symmetric = ?, color = ?, enabled = ?, sort_order = ?, learning_role = ?
               WHERE type_key = ?`,
              [
                payload.forwardName,
                payload.reverseName,
                payload.symmetric ? 1 : 0,
                payload.color || null,
                payload.enabled ? 1 : 0,
                payload.sortOrder,
                payload.learningRole,
                key,
              ],
            )
          } else {
            await conn.execute(
              `INSERT INTO material_relation_types
                 (type_key, forward_name, reverse_name, symmetric, color, enabled, sort_order, learning_role)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                key,
                payload.forwardName,
                payload.reverseName,
                payload.symmetric ? 1 : 0,
                payload.color || null,
                payload.enabled ? 1 : 0,
                payload.sortOrder,
                payload.learningRole,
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
      return withConfiguredConn((conn) => loadRelationsForItem(conn, payload.itemId, payload.limit))
    },

    async load_material_relation_suggestions(payload) {
      return loadRelationSuggestions(withReadConn, payload)
    },

    async load_material_relation_health(payload) {
      return withReadConn((conn) => loadRelationHealth(conn, payload))
    },

    async load_material_relation_summary(payload) {
      return withConfiguredConn((conn) => loadRelationSummary(conn, payload.itemId))
    },

    async load_material_relation_learning_plan(payload) {
      return withConfiguredConn((conn) => loadLearningPlan(conn, payload.itemId, payload.strategy))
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
          const affectedItemIds = [sourceItemId, targetItemId]
          if (relationId > 0) {
            const [rows] = await conn.execute(
              'SELECT revision, source_item_id, target_item_id FROM material_relations WHERE id = ? FOR UPDATE',
              [relationId],
            )
            if (!rows.length) throw new Error('关系不存在')
            // 中文注释：端点变更还要刷新旧素材，版本检查的行锁保持到提交以避免并发覆盖。
            affectedItemIds.push(Number(rows[0].source_item_id), Number(rows[0].target_item_id))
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
          await refreshRelationFieldValues(conn, affectedItemIds)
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
            'SELECT id, revision, source_item_id, target_item_id, type_key FROM material_relations WHERE id = ? FOR UPDATE',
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
          await refreshRelationFieldValues(conn, [relation.source_item_id, relation.target_item_id])
          await conn.commit()
          return { deletedCount: 1, message: '关系已删除' }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async load_material_graph(payload) {
      let projection = await projectGraph(() => graphQueries.neighborhood(payload.itemId, payload.depth, payload.limit))
      return withReadConn(async (conn) => {
        projection = await validateProjection(conn, projection)
        let { engine, fallbackReason } = projection
        let relations
        if (projection.projected) {
          try {
            relations = await projectedNeighborhoodRelations(conn, projection.projected, payload.limit)
          }
          catch (error) { engine = 'sql'; fallbackReason = `${error?.message ?? error}`.slice(0, 240) }
        }
        relations ??= await sqlNeighborhood(conn, payload.itemId, payload.depth, payload.limit)
        relations = filterGraphRelations(relations, {
          typeKeys: payload.typeKeys,
          groupId: payload.groupId,
        })
        const extraNodes = await materialNodesByIds(conn, [payload.itemId])
        return {
          ...graphFromRelations(payload.itemId, relations, extraNodes, payload.limit),
          engine,
          configuredEngine: GRAPH_ENGINE,
          fallbackReason,
        }
      })
    },

    async find_material_relation_path(payload) {
      let projection = await projectGraph(() => graphQueries.path(payload.sourceItemId, payload.targetItemId, payload.maxDepth))
      return withReadConn(async (conn) => {
        projection = await validateProjection(conn, projection)
        const { engine, fallbackReason } = projection
        let path = projection.projected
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

    async load_material_group_graph(payload) {
      const rootItemId = payload.rootItemId || payload.itemId || 0
      let projection = rootItemId
        ? await projectGraph(() => graphQueries.neighborhood(rootItemId, payload.depth, payload.limit))
        : { projected: null, engine: 'sql', fallbackReason: null }
      return withReadConn(async (conn) => {
        projection = await validateProjection(conn, projection)
        let { engine, fallbackReason } = projection
        let relations
        if (projection.projected) {
          try { relations = await projectedNeighborhoodRelations(conn, projection.projected, payload.limit) }
          catch (error) { engine = 'sql'; fallbackReason = `${error?.message ?? error}`.slice(0, 240) }
        }
        if (!relations && rootItemId) {
          relations = await sqlNeighborhood(conn, rootItemId, payload.depth, payload.limit)
        }
        relations ??= await loadGroupGraphRelations(conn, {
          groupId: payload.groupId,
          typeKeys: payload.typeKeys,
          limit: payload.limit,
        })
        relations = filterGraphRelations(relations, {
          typeKeys: payload.typeKeys,
          groupId: payload.groupId,
        })
        const extraNodes = rootItemId ? await materialNodesByIds(conn, [rootItemId]) : []
        return {
          ...graphFromRelations(rootItemId || extraNodes[0]?.id || 0, relations, extraNodes, payload.limit),
          engine,
          configuredEngine: GRAPH_ENGINE,
          fallbackReason,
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