import { readNumberEnv } from '../utils/numbers.mjs'
import { runDocumentTask } from './document-task-client.mjs'
import { memoryReviewCsv } from './memory-review-csv.mjs'

const EXPORT_SOURCE = `FROM memory_review_logs l
          INNER JOIN memory_plans p ON p.id = l.plan_id
          INNER JOIN generation_history h ON h.id = l.history_id
          LEFT JOIN memory_cards c ON c.id = p.card_id
          LEFT JOIN material_groups g ON g.id = h.group_id
          WHERE l.undone = 0 AND h.deleted_at IS NULL`
const EXPORT_COLUMNS = `SELECT
            DATE_FORMAT(l.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
            COALESCE(g.name, h.source_label, '未分组') AS group_name,
            COALESCE(h.result_name, h.source_label, '生成历史') AS source_name,
            l.rating,
            l.previous_state,
            l.next_state,
            l.previous_lapse_count,
            p.lapse_count,
            DATE_FORMAT(l.next_due_at, '%Y-%m-%d %H:%i:%s') AS next_due_at,
            l.next_difficulty,
            l.next_stability_days,
            COALESCE(p.note, '') AS note,
            COALESCE(c.front, '') AS front,
            COALESCE(c.answer, h.result) AS answer,
            COALESCE(c.hint, '') AS hint,
            COALESCE(c.explanation, '') AS explanation`
const TEXT_COLUMNS = ["COALESCE(g.name, h.source_label, '未分组')", "COALESCE(h.result_name, h.source_label, '生成历史')",
  'l.rating', 'l.previous_state', 'l.next_state', "COALESCE(p.note, '')", "COALESCE(c.front, '')",
  'COALESCE(c.answer, h.result)', "COALESCE(c.hint, '')", "COALESCE(c.explanation, '')"]
// 小字段、日期和对象元数据计入固定余量；长正文按真实 UTF-8 字节计费，不依赖行数猜测。
const ROW_BYTES = `512 + ${TEXT_COLUMNS.map((column) => `COALESCE(OCTET_LENGTH(${column}), 0)`).join(' + ')}`
const PAGE_SIZE = 200

export function memoryReviewExportLimits() {
  return {
    maxItems: readNumberEnv('MEMORY_REVIEW_EXPORT_MAX_ITEMS', 50_000, { integer: true, min: 1, max: 1_000_000 }),
    maxBytes: readNumberEnv('MEMORY_REVIEW_EXPORT_MAX_BYTES', 24 * 1024 * 1024, { integer: true, min: 1024, max: 1024 * 1024 * 1024 }),
  }
}

async function snapshotReviews(conn, limits, signal) {
  signal?.throwIfAborted()
  await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
  await conn.beginTransaction()
  try {
    signal?.throwIfAborted()
    const [[size]] = await conn.query(`SELECT COUNT(*) AS total, COALESCE(SUM(${ROW_BYTES}), 0) AS total_bytes ${EXPORT_SOURCE}`)
    signal?.throwIfAborted()
    const total = Number(size.total)
    const bytes = Number(size.total_bytes)
    if (total > limits.maxItems || bytes > limits.maxBytes) throw new Error('复习导出超过当前服务容量上限，未读取完整正文')
    const rows = []
    let cursor
    // 同一一致性快照内按复习时间/主键分页；预算在正文读取前检查，不截断导出结果。
    while (rows.length < total) {
      signal?.throwIfAborted()
      const seek = cursor ? ' AND (l.reviewed_at < ? OR (l.reviewed_at = ? AND l.id < ?))' : ''
      const params = cursor ? [cursor.cursor_reviewed_at, cursor.cursor_reviewed_at, cursor.cursor_id, PAGE_SIZE] : [PAGE_SIZE]
      const [page] = await conn.query(`${EXPORT_COLUMNS}, l.id AS cursor_id,
        l.reviewed_at AS cursor_reviewed_at
        ${EXPORT_SOURCE}${seek} ORDER BY l.reviewed_at DESC, l.id DESC LIMIT ?`, params)
      signal?.throwIfAborted()
      if (!page.length || rows.length + page.length > total) throw new Error('复习导出快照已变化，请重试')
      rows.push(...page)
      cursor = page.at(-1)
    }
    signal?.throwIfAborted()
    await conn.commit()
    return { rows, bytes }
  } catch (error) { await conn.rollback(); throw error }
}

export async function exportMemoryReviews(withReadConn, { ratingLabel, runTask = runDocumentTask, limits = memoryReviewExportLimits(), signal }) {
  signal?.throwIfAborted()
  const { rows, bytes } = await withReadConn((conn) => snapshotReviews(conn, limits, signal))
  signal?.throwIfAborted()
  for (const row of rows) row.rating = ratingLabel(row.rating)
  const content = bytes >= 64 * 1024
    ? await runTask({ operation: 'memory-review-csv', rows, maxBytes: limits.maxBytes }, { signal })
    : memoryReviewCsv(rows, limits.maxBytes)
  const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  return { fileName: `memory-reviews-${stamp}.csv`, mimeType: 'text/csv;charset=utf-8', content }
}