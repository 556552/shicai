import { normalizeMaterialGroupMode } from '../../shared/materialHierarchy.mjs'
/** 只读取一页显式归档的库；父库连带隐藏的模块随父库恢复，不重复列入归档清单。 */
export async function loadArchivedMaterialGroups(conn, { search = '', beforeId = null, limit = 30 } = {}) {
  const pageSize = Math.max(1, Math.min(100, Math.floor(Number(limit) || 30)))
  const where = ['g.deleted_at IS NULL', 'g.archived = 1']
  const params = []
  if (beforeId != null) { where.push('g.id < ?'); params.push(Number(beforeId)) }
  const term = String(search).trim().slice(0, 200)
  if (term) {
    const pattern = `%${term.replace(/[=%_]/g, (value) => `=${value}`)}%`
    where.push("(g.name LIKE ? ESCAPE '=' OR p.name LIKE ? ESCAPE '=')")
    params.push(pattern, pattern)
  }
  const [rows] = await conn.query(`WITH RECURSIVE material_hierarchy_archives (id, content_mode, archived, blocking_archive_id) AS (
    SELECT id, content_mode, archived, CAST(NULL AS UNSIGNED) FROM material_groups WHERE parent_group_id IS NULL AND deleted_at IS NULL
    UNION SELECT child.id, child.content_mode, child.archived,
      COALESCE(parent.blocking_archive_id, CASE WHEN parent.archived = 1 THEN parent.id ELSE NULL END)
    FROM material_groups child INNER JOIN material_hierarchy_archives parent ON child.parent_group_id = parent.id
    WHERE child.deleted_at IS NULL AND parent.content_mode IN ('modules', 'mixed')
  ) SELECT g.id, g.name, g.parent_group_id, g.content_mode, g.archived_at,
    p.name AS parent_name, h.blocking_archive_id, blocked.name AS blocking_archive_name
    FROM material_groups g INNER JOIN material_hierarchy_archives h ON h.id = g.id
    LEFT JOIN material_groups p ON p.id = g.parent_group_id
    LEFT JOIN material_groups blocked ON blocked.id = h.blocking_archive_id
    WHERE ${where.join(' AND ')} ORDER BY g.id DESC LIMIT ?`, [...params, pageSize + 1])
  const hasMore = rows.length > pageSize
  const items = rows.slice(0, pageSize).map((row) => ({
    id: Number(row.id), name: row.name, parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id),
    parentName: row.parent_name ?? null, parentArchived: row.blocking_archive_id != null,
    restoreAncestorId: row.blocking_archive_id == null ? null : Number(row.blocking_archive_id), restoreAncestorName: row.blocking_archive_name ?? null,
    contentMode: normalizeMaterialGroupMode(row.content_mode), archivedAt: row.archived_at ?? null,
  }))
  return { items, hasMore, nextBeforeId: hasMore ? items.at(-1).id : null }
}