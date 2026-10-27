/** 中文注释：先固定有界页面，再按涉及的组各排名一次；同一语句保证正文与序号使用同一读快照。 */
export function materialPageWithSequenceNumbers(pageSql, orderBy = '') {
  // MySQL 按小范围表驱动组索引，避免优化器先扫描其他素材库；桌面 SQLite 忽略优化提示。
  return `WITH material_page AS (${pageSql}),
    material_page_bounds AS (
      SELECT group_id, MAX(id) AS max_id FROM material_page GROUP BY group_id
    ),
    material_sequence AS (
      SELECT /*+ JOIN_ORDER(bounds, ranked) JOIN_INDEX(ranked idx_material_cursor_created) */ ranked.id,
        ROW_NUMBER() OVER (PARTITION BY ranked.group_id ORDER BY ranked.id) AS sequence_number
      FROM material_page_bounds bounds
      INNER JOIN material_items ranked ON ranked.group_id = bounds.group_id
      WHERE ranked.deleted_at IS NULL AND ranked.id <= bounds.max_id
    )
    SELECT i.*, material_sequence.sequence_number
    FROM material_page i
    INNER JOIN material_sequence ON material_sequence.id = i.id
    ${orderBy ? `ORDER BY ${orderBy}` : ''}`
}