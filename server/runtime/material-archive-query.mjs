/** 只读取一页显式归档的库；父库连带隐藏的模块随父库恢复，不重复列入归档清单。 */
export async function loadArchivedMaterialGroups(conn, { search = '', beforeId = null, limit = 30 } = {}) {
  const pageSize = Math.max(1, Math.min(100, Math.floor(Number(limit) || 30)))
  const where = ['g.deleted_at IS NULL', 'g.archived = 1', '(g.parent_group_id IS NULL OR (p.id IS NOT NULL AND p.deleted_at IS NULL))']
  const params = []
  if (beforeId != null) { where.push('g.id < ?'); params.push(Number(beforeId)) }
  const term = String(search).trim().slice(0, 200)
  if (term) {
    const pattern = `%${term.replace(/[=%_]/g, (value) => `=${value}`)}%`
    where.push("(g.name LIKE ? ESCAPE '=' OR p.name LIKE ? ESCAPE '=')")
    params.push(pattern, pattern)
  }
  const [rows] = await conn.query(`SELECT g.id, g.name, g.parent_group_id, g.content_mode, g.archived_at,
    p.name AS parent_name, p.archived AS parent_archived
    FROM material_groups g LEFT JOIN material_groups p ON p.id = g.parent_group_id
    WHERE ${where.join(' AND ')} ORDER BY g.id DESC LIMIT ?`, [...params, pageSize + 1])
  const hasMore = rows.length > pageSize
  const items = rows.slice(0, pageSize).map((row) => ({
    id: Number(row.id), name: row.name, parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id),
    parentName: row.parent_name ?? null, parentArchived: Boolean(Number(row.parent_archived)),
    contentMode: row.content_mode === 'modules' ? 'modules' : 'direct', archivedAt: row.archived_at ?? null,
  }))
  return { items, hasMore, nextBeforeId: hasMore ? items.at(-1).id : null }
}