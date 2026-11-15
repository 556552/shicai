import { loadMaterialGroupSubtree, materialLeafGroupSql, usableMaterialGroupSql, validateMaterialGroupParent } from './material-hierarchy.mjs'
import { loadObjectVersionSnapshot } from './object-versions.mjs'
import { normalizeMaterialGroupDescription } from '../../shared/materialGroupDescription.mjs'
import { copyMaterialGroupItems } from './material-group-copy.mjs'
import { copyLibraryFilesForGroup } from './library-file-backup.mjs'
import { cancelImportSessionsForUnavailableGroup } from './import-group-lifecycle.mjs'
import { withNamedLock } from '../utils/named-lock.mjs'
import { loadCreatedMaterialAppData, withMaterialCreationReceipt, withMaterialCommandReceipt } from './material-creation-receipts.mjs'
import { chunk, loadAutoIncrementStep, SQL_BATCH_SIZE, updateColumnById } from '../utils/sql-batch.mjs'

import { randomUUID } from 'node:crypto'
import { assertMaterialGroupModeChange } from './material-group-mode.mjs'

const nameError = (error) => error?.code === 'ER_DUP_ENTRY' ? new Error('同级素材库名称已存在') : error

/** 层级写操作串行验证父级与内容能力，普通库继续复用原素材写入及复制实现。 */
export function createMaterialGroupHierarchyCommands(ctx) {
  const { actorLabel, appData, nonEmptyName,
    sourceDeviceLabel, syncItemTagsBatch, withConfiguredConn, writeDataVersion, writeOperationJournal } = ctx
  const mutate = (handler) => withConfiguredConn((conn) => withNamedLock(conn, 'rts-material-group-hierarchy', 15, async () => {
    await conn.beginTransaction()
    try { const result = await handler(conn); await conn.commit(); return result }
    catch (error) { await conn.rollback().catch(() => undefined); throw nameError(error) }
  }))
  const version = async (conn, id, action, before, req, payload) => {
    const after = await loadObjectVersionSnapshot(conn, 'material_group', id)
    await writeDataVersion(conn, 'material_group', id, action, before, after, null, actorLabel(req, payload), {
      sourceDevice: sourceDeviceLabel(req, payload), targetKey: id, targetLabel: after?.name ?? before?.name,
    })
  }
  const assertCategory = async (conn, id) => {
    if (id === null) return
    const [rows] = await conn.execute('SELECT id FROM material_categories WHERE id = ?', [id])
    if (!rows.length) throw new Error('目标分类不存在')
  }
  const tree = async (conn, id) => {
    const rows = await loadMaterialGroupSubtree(conn, id, { forUpdate: true, columns: 'g.id, g.parent_group_id, g.name, g.content_mode, g.category_id, g.archived' })
    const root = rows.find((row) => Number(row.id) === id)
    if (!root) throw new Error('素材库不存在')
    return { root, ids: rows.map((row) => Number(row.id)) }
  }
  const fallbackLeaf = async (conn, excludedIds) => {
    const [rows] = await conn.query(`SELECT g.id FROM material_groups g WHERE ${materialLeafGroupSql()} AND g.id NOT IN (${excludedIds.map(() => '?').join(',')}) ORDER BY g.id LIMIT 1 FOR UPDATE`, excludedIds)
    return rows[0] ? Number(rows[0].id) : null
  }
  const replaceRemovedDefault = async (conn, ids, fallbackId) => {
    // 只更新仍指向本次归档或删除范围的默认库，避免回写其他设备刚保存的偏好。
    await conn.execute(`UPDATE app_settings SET setting_value = ? WHERE setting_key = 'default_group_id' AND setting_value IN (${ids.map(() => '?').join(',')})`, [String(fallbackId), ...ids.map(String)])
  }
  return {
    async create_group(payload, req) {
      const name = nonEmptyName(payload.name, '素材库名称')
      const contentMode = payload.contentMode ?? 'direct'
      const parentGroupId = payload.parentGroupId == null ? null : Number(payload.parentGroupId)
      const categoryId = parentGroupId === null ? (payload.categoryId ?? null) : null
      const description = normalizeMaterialGroupDescription(payload.description) || null
      const id = await mutate((conn) => withMaterialCreationReceipt(conn, 'create_group', payload.requestId, { name, description, categoryId, parentGroupId, contentMode }, async () => {
        await validateMaterialGroupParent(conn, parentGroupId, contentMode)
        await assertCategory(conn, categoryId)
        const [result] = await conn.execute('INSERT INTO material_groups (name, description, category_id, parent_group_id, content_mode) VALUES (?, ?, ?, ?, ?)', [name, description, categoryId, parentGroupId, contentMode])
        const groupId = Number(result.insertId)
        await version(conn, groupId, 'create_group', null, req, payload)
        return groupId
      }))
      return { message: `已创建素材库：${name}`, groupId: id, data: await loadCreatedMaterialAppData(() => appData(id)) }
    },
    async set_group_content_mode(payload, req) {
      const id = Number(payload.id)
      const result = await mutate((conn) => withMaterialCommandReceipt(conn, 'set_group_content_mode', payload.requestId,
        { id, contentMode: payload.contentMode, expectedContentMode: payload.expectedContentMode }, async () => {
          const { root } = await tree(conn, id)
          if (payload.expectedContentMode && payload.expectedContentMode !== root.content_mode) throw new Error('素材库形式已变化，请刷新后重试')
          const before = await loadObjectVersionSnapshot(conn, 'material_group', id)
          await assertMaterialGroupModeChange(conn, root, payload.contentMode)
          await conn.execute('UPDATE material_groups SET content_mode = ? WHERE id = ?', [payload.contentMode, id])
          await version(conn, id, 'set_group_content_mode', before, req, payload)
          return { groupId: id, message: '素材库形式已更新' }
        }))
      return { ...result, data: await loadCreatedMaterialAppData(() => appData(id)) }
    },
    async move_material_group(payload, req) {
      const id = Number(payload.id)
      await mutate((conn) => withMaterialCommandReceipt(conn, 'move_material_group', payload.requestId, { id, parentGroupId: payload.parentGroupId, categoryId: payload.categoryId }, async () => {
        const { root } = await tree(conn, id)
        const parentGroupId = payload.parentGroupId == null ? null : Number(payload.parentGroupId)
        await validateMaterialGroupParent(conn, parentGroupId, root.content_mode, id)
        const before = await loadObjectVersionSnapshot(conn, 'material_group', id)
        const categoryId = parentGroupId === null ? (Object.hasOwn(payload, 'categoryId') ? payload.categoryId : (root.parent_group_id === null ? root.category_id : null)) : null
        await assertCategory(conn, categoryId)
        await conn.execute('UPDATE material_groups SET parent_group_id = ?, category_id = ?, sort_order = 0 WHERE id = ?', [parentGroupId, categoryId, id])
        await version(conn, id, 'move_material_group', before, req, payload)
        await writeOperationJournal(conn, { action: 'move_material_group', targetType: 'material_group', actorLabel: actorLabel(req, payload), reversible: false, summary: `移动素材库：${root.name}`, payload: { id, parentGroupId, categoryId } })
        return { groupId: id }
      }))
      return { message: '素材库位置已更新', data: await appData(id) }
    },
    async archive_group(payload, req) {
      const id = Number(payload.id), archived = payload.archived !== false
      const fallback = await mutate(async (conn) => {
        const { root, ids } = await tree(conn, id)
        // 先恢复父库，避免子库取消归档后仍不可用却显示成功。
        if (!archived && root.parent_group_id != null) await validateMaterialGroupParent(conn, Number(root.parent_group_id), root.content_mode, id)
        const before = await loadObjectVersionSnapshot(conn, 'material_group', id)
        const fallbackId = archived ? await fallbackLeaf(conn, ids) : id
        if (archived && !fallbackId) throw new Error('至少需要保留一个未归档的可用素材库')
        await conn.execute('UPDATE material_groups SET archived = ?, archived_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id = ?', [archived ? 1 : 0, archived ? 1 : 0, id])
        if (archived) {
          await replaceRemovedDefault(conn, ids, fallbackId)
          await cancelImportSessionsForUnavailableGroup(conn, ids, '目标素材库或其父库已归档')
        }
        await version(conn, id, archived ? 'archive_group' : 'unarchive_group', before, req, payload)
        await writeOperationJournal(conn, { action: archived ? 'archive_group' : 'unarchive_group', targetType: 'material_group', actorLabel: actorLabel(req, payload), reversible: false, summary: `${archived ? '归档' : '取消归档'}素材库：${root.name}`, payload: { groupId: id, archived } })
        return fallbackId
      })
      return { message: archived ? '素材库已归档' : '素材库已取消归档', data: await appData(fallback) }
    },
    async delete_group(payload, req) {
      const id = Number(payload.id)
      const fallback = await mutate(async (conn) => {
        const { root, ids } = await tree(conn, id)
        const fallbackId = await fallbackLeaf(conn, ids)
        if (!fallbackId) throw new Error('至少需要保留一个可用素材库')
        const before = await loadObjectVersionSnapshot(conn, 'material_group', id)
        const actor = actorLabel(req, payload)
        // 仅本轮仍有效的模块被标记，恢复父库不会恢复此前单独删除的模块。
        for (const batch of chunk(ids.filter((childId) => childId !== id), SQL_BATCH_SIZE)) {
          await conn.query(`UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?, deleted_with_parent_id = ? WHERE id IN (${batch.map(() => '?').join(',')}) AND deleted_at IS NULL`, [actor, id, ...batch])
        }
        await conn.execute('UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?, deleted_with_parent_id = NULL WHERE id = ?', [actor, id])
        await replaceRemovedDefault(conn, ids, fallbackId)
        await cancelImportSessionsForUnavailableGroup(conn, ids, '目标素材库或其父库已删除')
        await version(conn, id, 'delete_group', before, req, payload)
        await writeOperationJournal(conn, { action: 'delete_group', targetType: 'material_group', actorLabel: actor, summary: `删除素材库：${root.name}`, before: { groupIds: ids, groups: [root] }, after: { deletedAt: new Date().toISOString() } })
        return fallbackId
      })
      return { message: '素材库已移入回收站', data: await appData(fallback) }
    },
    async copy_group(payload, req) {
      const id = Number(payload.id)
      const copied = await mutate((conn) => withMaterialCommandReceipt(conn, 'copy_group', payload.requestId, { id, name: payload.name }, async () => {
        const [rows] = await conn.execute(`SELECT g.* FROM material_groups g WHERE g.id = ? AND ${usableMaterialGroupSql()} FOR UPDATE`, [id])
        if (!rows.length) throw new Error('素材库不存在')
        const source = rows[0]
        const parentId = source.parent_group_id == null ? null : Number(source.parent_group_id)
        // 根库只与同目录比较副本名称；子库只与同父库比较。
        const [siblings] = await conn.execute('SELECT name FROM material_groups WHERE name_scope = ? AND name_category_scope = ? AND deleted_at IS NULL', [parentId ?? 0, parentId === null ? (source.category_id ?? 0) : 0])
        const names = new Set(siblings.map((row) => row.name))
        let name = `${payload.name ?? ''}`.trim(), index = 1
        if (!name) {
          do { const suffix = index === 1 ? ' 副本' : ` 副本 ${index}`; name = source.name.slice(0, 120 - suffix.length) + suffix; index += 1 } while (names.has(name))
        } else name = nonEmptyName(name, '素材库名称')
        const columns = 'name, description, category_id, parent_group_id, content_mode, sort_order, display_config_json, field_schema_json, archived, archived_at'
        const values = (group, parent, groupName) => [groupName, group.description, parent == null ? group.category_id : null, parent, group.content_mode, group.sort_order, group.display_config_json, group.field_schema_json, group.archived, group.archived_at]
        const [inserted] = await conn.execute(`INSERT INTO material_groups (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, values(source, parentId, name))
        const groupId = Number(inserted.insertId)
        const mapping = [[id, groupId]]
        // 全树元数据分批插入临时唯一名，再批量回填父 ID/原名；SQL 次数不随树深度增长。
        const descendants = (await loadMaterialGroupSubtree(conn, id, { forUpdate: true, columns: 'g.id, g.parent_group_id, g.name' })).filter((group) => Number(group.id) !== id)
        const step = await loadAutoIncrementStep(conn)
        const copyKey = randomUUID()
        for (const batch of chunk(descendants, SQL_BATCH_SIZE)) {
          const [records] = await conn.query(`SELECT * FROM material_groups WHERE id IN (${batch.map(() => '?').join(',')}) ORDER BY id FOR UPDATE`, batch.map((group) => Number(group.id)))
          const [result] = await conn.query(`INSERT INTO material_groups (${columns}) VALUES ?`, [records.map((group) => values(group, groupId, `${copyKey}-${group.id}`))])
          if (Number(result.affectedRows) !== batch.length) throw new Error('复制素材库后无法确定新编号')
          mapping.push(...batch.map((group, offset) => [Number(group.id), Number(result.insertId) + offset * step]))
        }
        const byId = new Map(mapping)
        await updateColumnById(conn, { table: 'material_groups', column: 'parent_group_id',
          entries: descendants.map((group) => [byId.get(Number(group.id)), byId.get(Number(group.parent_group_id))]) })
        await updateColumnById(conn, { table: 'material_groups', column: 'name',
          entries: descendants.map((group) => [byId.get(Number(group.id)), group.name]) })
        let itemCount = 0, fileCount = 0
        // 正文与原文件按映射批次/主键/字节预算复制，空节点不会各发一组 SQL。
        for (const batch of chunk(mapping, SQL_BATCH_SIZE)) {
          const targets = new Map(batch)
          itemCount += (await copyMaterialGroupItems(conn, targets, null, syncItemTagsBatch)).length
          fileCount += await copyLibraryFilesForGroup(conn, targets)
        }
        await version(conn, groupId, 'copy_group', null, req, payload)
        await writeOperationJournal(conn, { action: 'copy_group', targetType: 'material_group', actorLabel: actorLabel(req, payload), summary: `复制素材库：${source.name} -> ${name}`, before: { groupId: id }, after: { groupId, itemCount, fileCount, moduleCount: mapping.length - 1 } })
        return { groupId, name }
      }))
      return { message: `已复制素材库：${copied.name}`, groupId: copied.groupId, data: await appData(copied.groupId) }
    },
  }
}