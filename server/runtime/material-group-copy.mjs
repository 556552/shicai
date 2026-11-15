import { MAX_JSON_BODY_BYTES } from './config.mjs'
import { SQL_BATCH_SIZE, loadAutoIncrementStep } from '../utils/sql-batch.mjs'
import { normalizeTags } from './tags.mjs'
import { parseJsonStringArray } from '../utils/json.mjs'

// 每批只保留当前正文；附件与来源历史在数据库内复制，不把全库工件展开到 Node。
export async function copyMaterialGroupItems(conn, sourceGroupId, targetGroupId, syncItemTagsBatch, maxBytes = MAX_JSON_BODY_BYTES) {
  const targets = sourceGroupId instanceof Map ? sourceGroupId : new Map([[Number(sourceGroupId), targetGroupId]])
  const sourceIds = [...targets.keys()]
  if (!sourceIds.length) return []
  const groupMarks = sourceIds.map(() => '?').join(',')
  const copiedIds = []
  const step = await loadAutoIncrementStep(conn)
  let lastId = 0
  while (true) {
    const [sizes] = await conn.query(
      `SELECT id, OCTET_LENGTH(value) + OCTET_LENGTH(COALESCE(title, ''))
         + OCTET_LENGTH(COALESCE(tags_json, '')) + OCTET_LENGTH(COALESCE(source_meta_json, ''))
         + OCTET_LENGTH(COALESCE(custom_fields_json, '')) + OCTET_LENGTH(COALESCE(note, '')) + 256 AS body_bytes
       FROM material_items WHERE group_id IN (${groupMarks}) AND deleted_at IS NULL AND id > ?
       ORDER BY id ASC LIMIT ${SQL_BATCH_SIZE}`, [...sourceIds, lastId],
    )
    if (!sizes.length) break
    let endId = lastId
    let bytes = 0
    for (const row of sizes) {
      const size = Number(row.body_bytes) || 0
      // 单条大记录单独处理；多条正文合计沿用请求体预算，避免 200 条长文同时驻留。
      if (endId > lastId && bytes + size > maxBytes) break
      bytes += size
      endId = Number(row.id)
    }
    const [items] = await conn.query(
      `SELECT id, group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
              source_meta_json, custom_fields_json, import_session_id, note, favorite, pinned
       FROM material_items WHERE group_id IN (${groupMarks}) AND deleted_at IS NULL AND id > ? AND id <= ?
       ORDER BY id ASC LIMIT ${SQL_BATCH_SIZE}`,
      [...sourceIds, lastId, endId],
    )
    if (!items.length) break
    const [result] = await conn.query(
      `INSERT INTO material_items
        (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
         source_meta_json, custom_fields_json, import_session_id, note, favorite, pinned)
       VALUES ?`,
      [items.map((item) => [targets.get(Number(item.group_id)), item.item_type, item.title, item.value, item.tags_json,
        Number(item.enabled) !== 0 ? 1 : 0, Number(item.weight ?? 1), item.content_hash,
        item.source_meta_json, item.custom_fields_json, item.import_session_id, item.note,
        Number(item.favorite ?? 0) !== 0 ? 1 : 0, Number(item.pinned ?? 0) !== 0 ? 1 : 0])],
    )
    const firstId = Number(result.insertId ?? 0)
    if (!firstId || Number(result.affectedRows) !== items.length) throw new Error('复制素材后无法确定新记录编号')
    const mapping = items.map((item, index) => [Number(item.id), firstId + index * step])
    copiedIds.push(...mapping.map((entry) => entry[1]))
    const cases = mapping.map(() => 'WHEN ? THEN ?').join(' ')
    const placeholders = mapping.map(() => '?').join(',')
    const params = [...mapping.flat(), ...mapping.map((entry) => entry[0])]
    await conn.query(
      `INSERT INTO material_assets
        (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
         source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
       SELECT CASE item_id ${cases} END, asset_type, file_name, file_path, mime_type,
         COALESCE(file_size, 0), content_hash, source_meta_json, thumbnail_path, thumbnail_mime_type,
         COALESCE(thumbnail_size, 0), COALESCE(sort_order, 0)
       FROM material_assets WHERE item_id IN (${placeholders}) ORDER BY item_id, sort_order, id`, params,
    )
    await conn.query(
      `INSERT INTO material_source_artifacts
        (item_id, revision, schema_version, source_kind, primary_mime_type, manifest_sha256,
         byte_length, captured_at, artifact_json, created_at)
       SELECT CASE item_id ${cases} END, revision, schema_version, source_kind, primary_mime_type,
         manifest_sha256, byte_length, captured_at, artifact_json, created_at
       FROM material_source_artifacts WHERE item_id IN (${placeholders}) ORDER BY item_id, revision, id`, params,
    )
    await syncItemTagsBatch(conn, items.map((item, index) => ({
      targetType: 'material', itemId: mapping[index][1],
      tags: normalizeTags(parseJsonStringArray(item.tags_json), item.title, item.value),
    })))
    lastId = Number(items.at(-1).id)
  }
  return copiedIds
}