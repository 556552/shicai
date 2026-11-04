import { materialLeafGroupSql } from '../runtime/material-hierarchy.mjs'
import { runDocumentTask } from '../runtime/document-task-client.mjs'
import { insertMaterialSourceArtifact } from '../runtime/source-artifacts.mjs'
import { ensureDerivedFromRelation } from '../runtime/relation-helpers.mjs'

const READING_INSIGHTS_VERSION = 'extractive-v1'

export function createReadingRepository(ctx) {
  const {
    createMemoryPlanForHistory,
    loadSettings,
    sha256,
    syncItemTags,
    withConfiguredConn,
  } = ctx

  const withReadConn = ctx.withConfiguredReadConn ?? withConfiguredConn
  const computeDocument = ctx.runDocumentTask ?? runDocumentTask

  const readingCommands = {
    async get_reading_workspace(payload) {
      return withConfiguredConn(async (conn) => loadReadingWorkspace(conn, Number(payload.itemId), sha256))
    },

    async save_reading_progress(payload) {
      return withConfiguredConn(async (conn) => {
        const itemId = Number(payload.itemId)
        // 进度保存只验证素材可读，不需要读取可能很长的正文。
        await assertReadableItem(conn, itemId, false)
        const progress = Math.max(0, Math.min(1, Number(payload.progress) || 0))
        const status = payload.status ?? (progress >= 0.98 ? 'read' : progress > 0 ? 'reading' : 'unread')
        await conn.execute(
          `INSERT INTO material_reading_states
             (item_id, status, progress, position_offset, position_label, last_read_at, completed_at)
           VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CASE WHEN ? = 'read' THEN CURRENT_TIMESTAMP ELSE NULL END)
           ON DUPLICATE KEY UPDATE
             status = VALUES(status),
             progress = VALUES(progress),
             position_offset = VALUES(position_offset),
             position_label = VALUES(position_label),
             last_read_at = CURRENT_TIMESTAMP,
             completed_at = CASE
               WHEN VALUES(status) = 'read' THEN COALESCE(completed_at, CURRENT_TIMESTAMP)
               ELSE NULL
             END,
             updated_at = CURRENT_TIMESTAMP`,
          [
            itemId,
            status,
            progress,
            Math.max(0, Math.floor(Number(payload.positionOffset) || 0)),
            `${payload.positionLabel ?? ''}`.trim().slice(0, 200) || null,
            status,
          ],
        )
        return { state: await loadReadingState(conn, itemId) }
      })
    },

    async save_reading_annotation(payload) {
      return withConfiguredConn(async (conn) => {
        const itemId = Number(payload.itemId)
        const item = await assertReadableItem(conn, itemId)
        const startOffset = Math.min(item.value.length, Math.max(0, Math.floor(Number(payload.startOffset) || 0)))
        const endOffset = payload.annotationType === 'bookmark'
          ? startOffset
          : Math.min(item.value.length, Math.max(startOffset, Math.floor(Number(payload.endOffset) || 0)))
        if (payload.annotationType !== 'bookmark' && endOffset <= startOffset) throw new Error('请先选择要标注的正文')
        const excerpt = payload.annotationType === 'bookmark' ? '' : item.value.slice(startOffset, endOffset)
        const values = [
          payload.annotationType,
          startOffset,
          endOffset,
          excerpt || null,
          `${payload.note ?? ''}`.trim().slice(0, 10_000) || null,
          `${payload.color ?? ''}`.trim().slice(0, 20) || null,
        ]
        let annotationId = Number(payload.id)
        if (annotationId) {
          const [result] = await conn.execute(
            `UPDATE material_reading_annotations
             SET annotation_type = ?, start_offset = ?, end_offset = ?, excerpt = ?, note = ?, color = ?,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND item_id = ?`,
            [...values, annotationId, itemId],
          )
          if (!Number(result.affectedRows ?? 0)) throw new Error('标注不存在')
        } else {
          const [result] = await conn.execute(
            `INSERT INTO material_reading_annotations
               (item_id, annotation_type, start_offset, end_offset, excerpt, note, color)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [itemId, ...values],
          )
          annotationId = Number(result.insertId)
        }
        return { annotation: await loadReadingAnnotation(conn, annotationId, itemId) }
      })
    },

    async delete_reading_annotation(payload) {
      return withConfiguredConn(async (conn) => {
        const [result] = await conn.execute(
          'DELETE FROM material_reading_annotations WHERE id = ? AND item_id = ?',
          [Number(payload.id), Number(payload.itemId)],
        )
        if (!Number(result.affectedRows ?? 0)) throw new Error('标注不存在')
        return { deletedCount: Number(result.affectedRows), message: '标注已删除' }
      })
    },

    async generate_reading_insights(payload) {
      const itemId = Number(payload.itemId)
      const prepared = await withReadConn(async (conn) => ({
        item: await assertReadableItem(conn, itemId), state: await loadReadingState(conn, itemId),
      }))
      const { item, state } = prepared
      const insightsHash = sha256(`${READING_INSIGHTS_VERSION}:${item.title ?? ''}:${item.value}`)
      if (!payload.force && state.insightsHash === insightsHash && (state.summary || state.reviewQuestions.length)) {
        return { summary: state.summary, reviewQuestions: state.reviewQuestions, generated: false }
      }
      // 长文分析在租约外执行；落库再次核对修订，旧任务不能覆盖用户的新正文。
      const insights = await computeDocument({ operation: 'reading-insights', source: item.value, title: item.title })
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [current] = await conn.execute(`SELECT i.revision FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id WHERE i.id = ? AND i.deleted_at IS NULL AND ${materialLeafGroupSql()} FOR UPDATE`, [itemId])
          if (!current.length || Number(current[0].revision) !== item.revision) throw new Error('阅读素材已变化，请重新生成摘要')
          await conn.execute(
            `INSERT INTO material_reading_states (item_id, summary, review_questions_json, insights_hash)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE summary = VALUES(summary), review_questions_json = VALUES(review_questions_json),
               insights_hash = VALUES(insights_hash), updated_at = CURRENT_TIMESTAMP`,
            [itemId, insights.summary || null, JSON.stringify(insights.questions), insightsHash],
          )
          await conn.commit()
        } catch (error) { await conn.rollback(); throw error }
        return { summary: insights.summary, reviewQuestions: insights.questions, generated: true }
      })
    },

    async create_material_from_reading_annotation(payload) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const annotation = await loadReadingAnnotationSource(conn, Number(payload.annotationId), { forUpdate: true })
          const existingId = await activeMaterialId(conn, annotation.createdMaterialItemId)
          if (existingId) {
            await conn.commit()
            return { itemId: existingId, created: false, message: '这条标注已经创建过素材' }
          }
          const requestedGroupId = Number(payload.targetGroupId)
          const targetGroupId = requestedGroupId > 0
            ? await activeGroupId(conn, requestedGroupId)
            : annotation.groupId
          if (!targetGroupId) throw new Error('目标素材库不存在')
          const value = annotationValue(annotation)
          const title = `${annotation.sourceTitle || '阅读摘录'} · 摘录`.slice(0, 200)
          const tags = ['阅读摘录']
          const sourceMeta = {
            sourceType: 'reading-annotation',
            readingAnnotationId: annotation.id,
            sourceItemId: annotation.itemId,
            sourceTitle: annotation.sourceTitle,
          }
          const [result] = await conn.execute(
            `INSERT INTO material_items
               (group_id, item_type, title, value, tags_json, enabled, weight, content_hash, source_meta_json)
             VALUES (?, 'text', ?, ?, ?, 1, 1, ?, ?)`,
            [
              targetGroupId,
              title,
              value,
              JSON.stringify(tags),
              sha256(`text:${value}`),
              JSON.stringify(sourceMeta),
            ],
          )
          const itemId = Number(result.insertId)
          await insertMaterialSourceArtifact(conn, itemId, null, value)
          await syncItemTags(conn, 'material', itemId, tags)
          await ensureDerivedFromRelation(conn, annotation.itemId, itemId)
          await conn.execute(
            'UPDATE material_reading_annotations SET created_material_item_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [itemId, annotation.id],
          )
          await conn.commit()
          return { itemId, created: true, message: '已从标注创建素材' }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async create_memory_card_from_reading_annotation(payload) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const annotation = await loadReadingAnnotationSource(conn, Number(payload.annotationId), { forUpdate: true })
          const existingId = await activeHistoryId(conn, annotation.createdHistoryId)
          if (existingId) {
            await conn.commit()
            return { historyId: existingId, created: false, message: '这条标注已经创建过记忆卡' }
          }
          const resultText = annotationValue(annotation)
          const [result] = await conn.execute(
            `INSERT INTO generation_history
               (group_id, source_label, result_name, result_set, count_requested, allow_repeat,
                output_format, include_index, result, result_payload, result_sequence_json, rule_snapshot)
             VALUES (?, ?, ?, 0, 1, 0, 'lines', 0, ?, ?, ?, ?)`,
            [
              annotation.groupId,
              '阅读标注',
              `${annotation.sourceTitle || '阅读内容'} · 记忆卡`.slice(0, 160),
              resultText,
              JSON.stringify({
                version: 2,
                sequence: [annotation.itemId],
                items: {
                  [annotation.itemId]: {
                    itemId: annotation.itemId,
                    itemType: 'text',
                    title: annotation.sourceTitle,
                    text: resultText,
                    assetIds: [],
                  },
                },
              }),
              JSON.stringify([annotation.itemId]),
              JSON.stringify({
                version: 1,
                source: 'reading-annotation',
                readingAnnotationId: annotation.id,
                tags: ['阅读标注'],
              }),
            ],
          )
          const historyId = Number(result.insertId)
          const settings = await loadSettings(conn)
          await createMemoryPlanForHistory(conn, historyId, settings.memoryDesiredRetention)
          await conn.execute(
            'UPDATE material_reading_annotations SET created_history_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [historyId, annotation.id],
          )
          await conn.commit()
          return { historyId, created: true, message: '已从标注创建记忆卡，10 分钟后进入复习' }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }

  return readingCommands
}

async function assertReadableItem(conn, itemId, includeContent = true) {
  const [rows] = await conn.execute(
    `SELECT ${includeContent ? 'i.id, i.revision, i.group_id, i.title, i.value' : 'i.id'}
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.id = ? AND i.deleted_at IS NULL AND ${materialLeafGroupSql()}`,
    [itemId],
  )
  if (!rows[0]) throw new Error('阅读素材不存在')
  if (!includeContent) return { id: Number(rows[0].id) }
  return {
    id: Number(rows[0].id),
    groupId: Number(rows[0].group_id),
    revision: Math.max(1, Number(rows[0].revision) || 1),
    title: rows[0].title,
    value: `${rows[0].value ?? ''}`,
  }
}

async function loadReadingWorkspace(conn, itemId, sha256) {
  const item = await assertReadableItem(conn, itemId)
  const [annotationRows] = await conn.execute(
    `${READING_ANNOTATION_SELECT_SQL}
     WHERE item_id = ?
     ORDER BY start_offset ASC, id ASC`,
    [itemId],
  )
  const state = await loadReadingState(conn, itemId)
  const currentInsightsHash = sha256(`${READING_INSIGHTS_VERSION}:${item.title ?? ''}:${item.value}`)
  return {
    itemId,
    textLength: item.value.length,
    insightsStale: item.value.trim().length >= 80 && state.insightsHash !== currentInsightsHash,
    state,
    annotations: annotationRows.map(mapReadingAnnotation),
  }
}

async function loadReadingState(conn, itemId) {
  const [rows] = await conn.execute(
    `SELECT item_id, status, progress, position_offset, position_label, summary,
       review_questions_json, insights_hash,
       DATE_FORMAT(last_read_at, '%Y-%m-%d %H:%i:%s') AS last_read_at,
       DATE_FORMAT(completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
       DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM material_reading_states WHERE item_id = ?`,
    [itemId],
  )
  const row = rows[0]
  if (!row) {
    return {
      status: 'unread',
      progress: 0,
      positionOffset: 0,
      positionLabel: '',
      summary: '',
      reviewQuestions: [],
      insightsHash: null,
      lastReadAt: null,
      completedAt: null,
      updatedAt: null,
    }
  }
  return {
    status: ['unread', 'reading', 'read'].includes(row.status) ? row.status : 'unread',
    progress: Math.max(0, Math.min(1, Number(row.progress) || 0)),
    positionOffset: Math.max(0, Number(row.position_offset) || 0),
    positionLabel: row.position_label ?? '',
    summary: row.summary ?? '',
    reviewQuestions: parseStringList(row.review_questions_json),
    insightsHash: row.insights_hash ?? null,
    lastReadAt: row.last_read_at ?? null,
    completedAt: row.completed_at ?? null,
    updatedAt: row.updated_at ?? null,
  }
}

const READING_ANNOTATION_SELECT_SQL = `
  SELECT id, item_id, annotation_type, start_offset, end_offset, excerpt, note, color,
    created_material_item_id, created_history_id,
    DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
    DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
  FROM material_reading_annotations
`

async function loadReadingAnnotation(conn, id, itemId) {
  const [rows] = await conn.execute(
    `${READING_ANNOTATION_SELECT_SQL} WHERE id = ? AND item_id = ?`,
    [id, itemId],
  )
  if (!rows[0]) throw new Error('标注不存在')
  return mapReadingAnnotation(rows[0])
}

function mapReadingAnnotation(row) {
  return {
    id: Number(row.id),
    itemId: Number(row.item_id),
    annotationType: row.annotation_type,
    startOffset: Math.max(0, Number(row.start_offset) || 0),
    endOffset: Math.max(0, Number(row.end_offset) || 0),
    excerpt: row.excerpt ?? '',
    note: row.note ?? '',
    color: row.color ?? '',
    createdMaterialItemId: row.created_material_item_id ? Number(row.created_material_item_id) : null,
    createdHistoryId: row.created_history_id ? Number(row.created_history_id) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function loadReadingAnnotationSource(conn, annotationId, options = {}) {
  const [rows] = await conn.execute(
    `SELECT a.id, a.item_id, a.excerpt, a.note, a.created_material_item_id, a.created_history_id,
       i.group_id, i.title
     FROM material_reading_annotations a
     INNER JOIN material_items i ON i.id = a.item_id AND i.deleted_at IS NULL
     INNER JOIN material_groups g ON g.id = i.group_id AND ${materialLeafGroupSql()}
     WHERE a.id = ?${options.forUpdate ? ' FOR UPDATE' : ''}`,
    [annotationId],
  )
  const row = rows[0]
  if (!row) throw new Error('标注不存在')
  if (!`${row.excerpt ?? ''}`.trim() && !`${row.note ?? ''}`.trim()) throw new Error('空书签不能创建素材或记忆卡')
  return {
    id: Number(row.id),
    itemId: Number(row.item_id),
    groupId: Number(row.group_id),
    sourceTitle: row.title,
    excerpt: row.excerpt ?? '',
    note: row.note ?? '',
    createdMaterialItemId: row.created_material_item_id ? Number(row.created_material_item_id) : null,
    createdHistoryId: row.created_history_id ? Number(row.created_history_id) : null,
  }
}

function annotationValue(annotation) {
  return [annotation.excerpt.trim(), annotation.note.trim() ? `批注：${annotation.note.trim()}` : '']
    .filter(Boolean)
    .join('\n\n')
}

async function activeGroupId(conn, groupId) {
  const [rows] = await conn.execute(
    `SELECT g.id FROM material_groups g WHERE g.id = ? AND ${materialLeafGroupSql()}`,
    [groupId],
  )
  return rows[0] ? Number(rows[0].id) : null
}

async function activeMaterialId(conn, itemId) {
  if (!itemId) return null
  const [rows] = await conn.execute('SELECT id FROM material_items WHERE id = ? AND deleted_at IS NULL', [itemId])
  return rows[0] ? Number(rows[0].id) : null
}

async function activeHistoryId(conn, historyId) {
  if (!historyId) return null
  const [rows] = await conn.execute('SELECT id FROM generation_history WHERE id = ? AND deleted_at IS NULL', [historyId])
  return rows[0] ? Number(rows[0].id) : null
}

function parseStringList(value) {
  try {
    const parsed = JSON.parse(value ?? '[]')
    return Array.isArray(parsed) ? parsed.map((item) => `${item}`).filter(Boolean).slice(0, 20) : []
  } catch {
    return []
  }
}
