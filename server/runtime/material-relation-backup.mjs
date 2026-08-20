import { normalizeMaterialFieldSchema } from '../../shared/customFields.mjs'
import { jsonText, parseJsonObject } from '../utils/json.mjs'
import { restoreCustomFieldValuesFromBackup } from './custom-field-backup.mjs'

const DEFAULT_RELATION_TYPES = [
  { key: 'related', forwardName: '相关', reverseName: '相关', symmetric: true, color: '#6b7280', sortOrder: 10, learningRole: 'none' },
  { key: 'references', forwardName: '引用', reverseName: '被引用', symmetric: false, color: '#2563eb', sortOrder: 20, learningRole: 'path' },
  { key: 'supports', forwardName: '支持', reverseName: '被支持', symmetric: false, color: '#16a34a', sortOrder: 30, learningRole: 'path' },
  { key: 'contradicts', forwardName: '矛盾', reverseName: '矛盾', symmetric: true, color: '#dc2626', sortOrder: 40, learningRole: 'contradiction' },
  { key: 'derived_from', forwardName: '派生自', reverseName: '产生', symmetric: false, color: '#9333ea', sortOrder: 50, learningRole: 'path' },
]

export async function loadMaterialRelationBackup(conn, itemIdToBackupId) {
  const [typeRows] = await conn.query(
    `SELECT type_key, forward_name, reverse_name, symmetric, color, enabled, sort_order, learning_role
     FROM material_relation_types
     ORDER BY sort_order, type_key`,
  )
  const [relationRows] = await conn.query(
    `SELECT r.source_item_id, r.target_item_id, r.type_key, r.context_text, r.metadata_json
     FROM material_relations r
     INNER JOIN material_items source ON source.id = r.source_item_id AND source.deleted_at IS NULL
     INNER JOIN material_items target ON target.id = r.target_item_id AND target.deleted_at IS NULL
     ORDER BY r.id`,
  )
  return {
    materialRelationTypes: typeRows.map((type) => ({
      key: type.type_key,
      forwardName: type.forward_name,
      reverseName: type.reverse_name,
      symmetric: Number(type.symmetric) !== 0,
      color: type.color ?? null,
      enabled: Number(type.enabled) !== 0,
      sortOrder: Number(type.sort_order ?? 0),
      learningRole: ['path', 'contradiction'].includes(`${type.learning_role ?? ''}`) ? type.learning_role : 'none',
    })),
    materialRelations: relationRows.flatMap((relation) => {
      const sourceItemBackupId = itemIdToBackupId.get(Number(relation.source_item_id))
      const targetItemBackupId = itemIdToBackupId.get(Number(relation.target_item_id))
      if (!sourceItemBackupId || !targetItemBackupId) return []
      return [{
        sourceItemBackupId,
        targetItemBackupId,
        typeKey: relation.type_key,
        context: relation.context_text ?? '',
        metadata: parseJsonObject(relation.metadata_json),
      }]
    }),
  }
}

export async function resetMaterialRelationBackupData(conn) {
  await conn.query('DELETE FROM material_relations')
  await conn.query('DELETE FROM graph_projection_outbox')
  await conn.query('DELETE FROM material_relation_types')
  await conn.query(
    "UPDATE graph_projection_state SET status = 'idle', last_outbox_id = NULL, last_success_at = NULL, last_rebuild_at = NULL, last_error = NULL WHERE id = 1",
  )
}

export async function restoreMaterialRelationBackup(conn, backup, {
  itemKeyToId,
  pendingItemCustomFields,
  restoredFieldSchemas,
}) {
  const backupTypes = Array.isArray(backup.materialRelationTypes) && backup.materialRelationTypes.length
    ? backup.materialRelationTypes
    : DEFAULT_RELATION_TYPES
  const restoredTypeKeys = new Set()
  for (const type of backupTypes) {
    const key = `${type?.key ?? ''}`.trim().toLowerCase()
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(key) || restoredTypeKeys.has(key)) continue
    restoredTypeKeys.add(key)
    await conn.execute(
      `INSERT INTO material_relation_types
         (type_key, forward_name, reverse_name, symmetric, color, enabled, sort_order, learning_role)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        key,
        `${type.forwardName ?? key}`.trim().slice(0, 80) || key,
        `${type.reverseName ?? type.forwardName ?? key}`.trim().slice(0, 80) || key,
        type.symmetric ? 1 : 0,
        /^#[0-9a-f]{6}$/i.test(`${type.color ?? ''}`) ? type.color : null,
        type.enabled === false ? 0 : 1,
        Math.max(0, Math.min(100_000, Math.floor(Number(type.sortOrder) || 0))),
        ['path', 'contradiction'].includes(`${type.learningRole ?? ''}`) ? type.learningRole : 'none',
      ],
    )
  }
  if (!restoredTypeKeys.has('related')) {
    const related = DEFAULT_RELATION_TYPES[0]
    await conn.execute(
      `INSERT INTO material_relation_types
         (type_key, forward_name, reverse_name, symmetric, color, enabled, sort_order, learning_role)
       VALUES (?, ?, ?, 1, ?, 1, ?, 'none')`,
      [related.key, related.forwardName, related.reverseName, related.color, related.sortOrder],
    )
    restoredTypeKeys.add('related')
  }
  for (const relation of (Array.isArray(backup.materialRelations) ? backup.materialRelations : [])) {
    const sourceItemId = itemKeyToId.get(`${relation?.sourceItemBackupId ?? ''}`.trim())
    const targetItemId = itemKeyToId.get(`${relation?.targetItemBackupId ?? ''}`.trim())
    const typeKey = restoredTypeKeys.has(`${relation?.typeKey ?? ''}`) ? `${relation.typeKey}` : 'related'
    if (!sourceItemId || !targetItemId || sourceItemId === targetItemId) continue
    const symmetric = backupTypes.find((type) => type?.key === typeKey)?.symmetric || typeKey === 'related'
    await conn.execute(
      `INSERT IGNORE INTO material_relations
         (source_item_id, target_item_id, type_key, context_text, metadata_json)
       VALUES (?, ?, ?, ?, ?)`,
      [
        symmetric ? Math.min(sourceItemId, targetItemId) : sourceItemId,
        symmetric ? Math.max(sourceItemId, targetItemId) : targetItemId,
        typeKey,
        `${relation?.context ?? ''}`.trim().slice(0, 1000) || null,
        jsonText(relation?.metadata),
      ],
    )
  }
  // 兼容没有独立关系清单的旧备份：把关系型自定义字段补写为 related 边。
  for (const pending of pendingItemCustomFields) {
    const schema = restoredFieldSchemas.get(pending.groupId) ?? normalizeMaterialFieldSchema({})
    const values = restoreCustomFieldValuesFromBackup(pending.customFields, schema, itemKeyToId)
    for (const field of schema.fields.filter((entry) => entry.type === 'relation')) {
      for (const targetItemId of Array.isArray(values[field.id]) ? values[field.id] : []) {
        if (pending.itemId === Number(targetItemId)) continue
        await conn.execute(
          `INSERT IGNORE INTO material_relations
             (source_item_id, target_item_id, type_key, metadata_json)
           VALUES (?, ?, 'related', ?)`,
          [
            Math.min(pending.itemId, Number(targetItemId)),
            Math.max(pending.itemId, Number(targetItemId)),
            JSON.stringify({ migratedFrom: 'custom_field', fieldId: field.id, fieldName: field.name }),
          ],
        )
      }
    }
  }
  await conn.query(
    "INSERT INTO graph_projection_outbox (event_type, entity_key, payload_json) VALUES ('rebuild', 'material-graph', '{}')",
  )
}
