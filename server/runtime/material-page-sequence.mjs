/** 中文注释：先固定有界页面，再按涉及的组各排名一次；同一语句保证正文与序号使用同一读快照。 */
export function materialPageWithSequenceNumbers(pageSql, orderBy = '', driver) {
  // 仅对本页开窗。靠前的 ID 从头顺数，靠后的由事务总数倒推，避免置顶旧项拖入整个库。
  // 缺汇总时按页内库补算。总数随窗口传递，避免 MySQL 8.0.29 重读分组临时表时异常退出。
  if (driver === 'mysql') return `WITH material_page AS (${pageSql}),
    page_groups AS (
      SELECT DISTINCT g.group_id,
        COALESCE(c.item_count, (SELECT COUNT(*) FROM material_items m
          WHERE m.group_id = g.group_id AND m.deleted_at IS NULL)) AS item_count,
        (SELECT m.id FROM material_items m FORCE INDEX (idx_material_items_group_id)
         WHERE m.group_id = g.group_id ORDER BY m.id LIMIT 1) AS first_id,
        (SELECT m.id FROM material_items m FORCE INDEX (idx_material_items_group_id)
         WHERE m.group_id = g.group_id ORDER BY m.id DESC LIMIT 1) AS last_id
      FROM (SELECT DISTINCT group_id FROM material_page) g
      LEFT JOIN material_catalog_totals c ON c.group_id = g.group_id
    ),
    page_sides AS (
      SELECT p.group_id, p.id, g.item_count, g.first_id, g.last_id, p.id - g.first_id <= g.last_id - p.id AS forward
      FROM material_page p JOIN page_groups g ON p.group_id = g.group_id
    ),
    page_edges AS (
      SELECT id, group_id, item_count, first_id, last_id, forward, LAG(id) OVER (
        PARTITION BY group_id, forward ORDER BY IF(forward, id, NULL), id DESC
      ) AS adjacent FROM page_sides
    ),
    intervals AS (
      SELECT DISTINCT group_id, id,
        IF(forward, COALESCE(adjacent + 1, first_id), id + 1) AS lo,
        IF(forward, id - 1, COALESCE(adjacent - 1, last_id)) AS hi
      FROM page_edges
    ),
    page_gaps AS (
      SELECT r.id, COUNT(*) AS missing
      FROM intervals r STRAIGHT_JOIN material_items gap FORCE INDEX (PRIMARY)
        ON gap.id BETWEEN r.lo AND r.hi AND gap.group_id = r.group_id AND gap.deleted_at IS NULL
      WHERE r.lo <= r.hi GROUP BY r.id
    ),
    material_sequence AS (
      SELECT e.id, e.item_count, e.forward, SUM(COALESCE(g.missing, 0) + 1) OVER (
        PARTITION BY e.group_id, e.forward ORDER BY IF(e.forward, e.id, NULL), e.id DESC
      ) AS through_row FROM page_edges e LEFT JOIN page_gaps g ON g.id = e.id
    )
    SELECT i.*, IF(s.forward, s.through_row, s.item_count + 1 - s.through_row) AS sequence_number
    FROM material_page i
    INNER JOIN material_sequence s ON s.id = i.id
    ${orderBy ? `ORDER BY ${orderBy}` : ''}`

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