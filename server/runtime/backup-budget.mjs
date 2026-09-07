import { formatBytes } from '../utils/numbers.mjs'
import { MAX_BACKUP_SOURCE_BYTES } from './config.mjs'

export async function assertBackupSourceBudget(conn, assetMode) {
  const sources = [
    `SELECT COUNT(*) * 1024 + COALESCE(SUM(OCTET_LENGTH(config_json)), 0) AS bytes FROM config_templates`,
    `SELECT COUNT(*) * 1024 + COALESCE(SUM(OCTET_LENGTH(COALESCE(target_tags_json, ''))), 0) AS bytes FROM auto_tag_rules`,
    `SELECT COUNT(*) * 1024 AS bytes FROM tags`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(title, '')) + OCTET_LENGTH(COALESCE(value, ''))
      + OCTET_LENGTH(COALESCE(tags_json, '')) + OCTET_LENGTH(COALESCE(note, ''))
      + OCTET_LENGTH(COALESCE(source_meta_json, '')) + OCTET_LENGTH(COALESCE(custom_fields_json, ''))), 0) AS bytes
     FROM material_items WHERE deleted_at IS NULL`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(name, '')) + OCTET_LENGTH(COALESCE(display_config_json, ''))
      + OCTET_LENGTH(COALESCE(field_schema_json, ''))), 0) AS bytes FROM material_groups WHERE deleted_at IS NULL`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(source_label, '')) + OCTET_LENGTH(COALESCE(result_name, ''))
      + OCTET_LENGTH(COALESCE(result, '')) + OCTET_LENGTH(COALESCE(result_payload, ''))
      + OCTET_LENGTH(COALESCE(rule_snapshot, ''))), 0) AS bytes FROM generation_history WHERE deleted_at IS NULL`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(q.value, '')) + OCTET_LENGTH(COALESCE(q.tags_json, ''))), 0) AS bytes
     FROM quote_items q
     INNER JOIN quote_groups g ON g.id = q.group_id
     WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(front, '')) + OCTET_LENGTH(COALESCE(answer, ''))
      + OCTET_LENGTH(COALESCE(hint, '')) + OCTET_LENGTH(COALESCE(explanation, ''))
      + OCTET_LENGTH(COALESCE(snapshot_json, ''))), 0) AS bytes FROM memory_cards`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(source_title, '')) + OCTET_LENGTH(COALESCE(goal, ''))
      + OCTET_LENGTH(COALESCE(steps_json, ''))), 0) AS bytes FROM learning_sessions`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(response_text, ''))
      + OCTET_LENGTH(COALESCE(feedback_json, ''))), 0) AS bytes FROM learning_attempts`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(label, '')) + OCTET_LENGTH(COALESCE(value, ''))
      + OCTET_LENGTH(COALESCE(reason, '')) + OCTET_LENGTH(COALESCE(note, ''))
      + OCTET_LENGTH(COALESCE(meta_json, ''))), 0) AS bytes FROM feedback_events`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(name, '')) + OCTET_LENGTH(COALESCE(description, ''))
      + OCTET_LENGTH(COALESCE(rule_json, ''))), 0) AS bytes FROM smart_views`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(name, '')) + OCTET_LENGTH(COALESCE(output_template, ''))
      + OCTET_LENGTH(COALESCE(source_scope_json, ''))), 0) AS bytes FROM generation_presets`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(name, '')) + OCTET_LENGTH(COALESCE(note, ''))
      + OCTET_LENGTH(COALESCE(context_label, ''))), 0) AS bytes FROM timer_sessions`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(note, ''))
      + OCTET_LENGTH(COALESCE(action_words_json, ''))), 0) AS bytes FROM action_counters`,
  ]
  sources.push(assetMode === 'path'
    ? `SELECT COALESCE(SUM(OCTET_LENGTH(COALESCE(a.artifact_json, ''))), 0) AS bytes
       FROM material_source_artifacts a
       WHERE NOT EXISTS (
         SELECT 1 FROM material_source_artifacts newer
         WHERE newer.item_id = a.item_id AND newer.revision > a.revision
       )`
    : `SELECT COALESCE(SUM(OCTET_LENGTH(COALESCE(artifact_json, ''))), 0) AS bytes FROM material_source_artifacts`)
  const [rows] = await conn.query(`SELECT COALESCE(SUM(bytes), 0) AS estimated_bytes FROM (${sources.join(' UNION ALL ')}) backup_sources`)
  const estimatedBytes = Number(rows[0]?.estimated_bytes ?? 0)
  if (estimatedBytes > MAX_BACKUP_SOURCE_BYTES) {
    throw new Error(`备份文本与结构数据超过 ${formatBytes(MAX_BACKUP_SOURCE_BYTES)}，请分批导出或调整 MAX_BACKUP_SOURCE_BYTES`)
  }
}
