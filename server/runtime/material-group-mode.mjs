import { normalizeMaterialGroupMode } from '../../shared/materialHierarchy.mjs'

/** 调用方先锁定目标库；缩减能力不能让回收站内容或未结束的导入失去归属。 */
export async function assertMaterialGroupModeChange(conn, group, mode) {
  if (!normalizeMaterialGroupMode(mode)) throw new Error('素材库形式不正确')
  if (group.content_mode === mode || mode === 'mixed') return
  const id = Number(group.id)
  if (mode === 'direct') {
    const [children] = await conn.execute('SELECT id FROM material_groups WHERE parent_group_id = ? LIMIT 1 FOR UPDATE', [id])
    if (children.length) throw new Error('该库仍有子素材库（含归档或回收站），请先移出后再改为普通素材库')
  }
  if (mode === 'modules') {
    // 幂等回执可能已建立 RR 快照；锁后用当前读，必须看到刚完成写入的内容。
    const [items] = await conn.execute('SELECT id FROM material_items WHERE group_id = ? LIMIT 1 FOR UPDATE', [id])
    const [files] = await conn.execute('SELECT id FROM library_files WHERE group_id = ? LIMIT 1 FOR UPDATE', [id])
    if (items.length || files.length) throw new Error('该库仍有素材或原文件（含回收站），请先移出后再改为仅含子库')
    const [imports] = await conn.execute(`SELECT id FROM import_sessions WHERE target_group_id = ? AND deleted_at IS NULL
      AND status IN ('pending', 'preparing', 'queued', 'running', 'paused', 'failed') LIMIT 1 FOR UPDATE`, [id])
    const [pending] = await conn.execute(`SELECT i.id FROM import_items i INNER JOIN import_sessions s ON s.id = i.session_id
      WHERE i.target_group_id = ? AND i.status NOT IN ('saved', 'skipped') AND s.deleted_at IS NULL
      AND s.status IN ('pending', 'preparing', 'queued', 'running', 'paused', 'failed') LIMIT 1 FOR UPDATE`, [id])
    if (imports.length || pending.length) throw new Error('该库仍有未结束的导入，请先完成或取消导入')
  }
}