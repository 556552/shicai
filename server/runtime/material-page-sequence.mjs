/** 中文注释：先固定有界页面，再按涉及的组各排名一次；同一语句保证正文与序号使用同一读快照。 */
export function materialPageWithSequenceNumbers(pageSql, orderBy = '') {
  // 页前的有效条目只计数，排序窗口仅覆盖页内最小至最大 ID；间隙内被筛掉的素材仍占序号。
  return `WITH material_page AS (${pageSql}),
    material_page_bounds AS (
      SELECT group_id, MIN(id) AS min_id, MAX(id) AS max_id FROM material_page GROUP BY group_id
    ),
    material_offset AS (
      SELECT /*+ JOIN_ORDER(bounds, earlier) JOIN_INDEX(earlier idx_material_cursor_created) */ bounds.group_id,
        COUNT(earlier.id) AS preceding_count
      FROM material_page_bounds bounds
      LEFT JOIN material_items earlier ON earlier.group_id = bounds.group_id
        AND earlier.deleted_at IS NULL AND earlier.id < bounds.min_id
      GROUP BY bounds.group_id
    ),
    material_sequence AS (
      SELECT /*+ JOIN_ORDER(bounds, ranked) JOIN_INDEX(ranked idx_material_cursor_created) */ ranked.id,
        ROW_NUMBER() OVER (PARTITION BY ranked.group_id ORDER BY ranked.id) AS sequence_number
      FROM material_page_bounds bounds
      INNER JOIN material_items ranked ON ranked.group_id = bounds.group_id
      WHERE ranked.deleted_at IS NULL AND ranked.id BETWEEN bounds.min_id AND bounds.max_id
    )
    SELECT i.*, material_sequence.sequence_number + material_offset.preceding_count AS sequence_number
    FROM material_page i
    INNER JOIN material_sequence ON material_sequence.id = i.id
    INNER JOIN material_offset ON material_offset.group_id = i.group_id
    ${orderBy ? `ORDER BY ${orderBy}` : ''}`
}