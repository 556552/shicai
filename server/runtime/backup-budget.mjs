import { formatBytes } from '../utils/numbers.mjs'
import { MAX_BACKUP_ARTIFACT_SNAPSHOT_BYTES, MAX_BACKUP_SOURCE_BYTES } from './config.mjs'
import { libraryFileOwnerGroupIdsSql } from './library-file-backup.mjs'

export async function assertBackupSourceBudget(conn, assetMode) {
  const sources = [
    `SELECT COUNT(*) * 768 + COALESCE(SUM(OCTET_LENGTH(name) + OCTET_LENGTH(config_json) + OCTET_LENGTH(state_json)), 0) AS bytes FROM reliable_random_sessions`,
    `SELECT COUNT(*) * 768 + COALESCE(SUM(OCTET_LENGTH(snapshot_json) + OCTET_LENGTH(result_json)), 0) AS bytes FROM reliable_random_draws`,
    `SELECT COUNT(*) * 256 + COALESCE(SUM(OCTET_LENGTH(entries_json)), 0) AS bytes FROM personal_knowledge_collections`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(cohort_uid) + OCTET_LENGTH(config_json)), 0) AS bytes FROM competition_cohorts`,
    // 预算覆盖装配时读取的每个集合，媒体二进制另由 MAX_BACKUP_ASSET_BYTES 限制。
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(request_id) + OCTET_LENGTH(request_hash)
      + OCTET_LENGTH(title) + OCTET_LENGTH(report_json)), 0) AS bytes
     FROM competition_runs WHERE deleted_at_ms IS NULL`,
    ...(assetMode === 'omit' ? [] : [
    `SELECT COUNT(*) * 768 + COALESCE(SUM(OCTET_LENGTH(file_name) + OCTET_LENGTH(relative_path)
      + OCTET_LENGTH(COALESCE(metadata_json, '')) + OCTET_LENGTH(COALESCE(outline_json, ''))
      + OCTET_LENGTH(file_path) + OCTET_LENGTH(COALESCE(preview_path, ''))
      + OCTET_LENGTH(COALESCE(preview_error, ''))), 0) AS bytes FROM library_files`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(file_name) + OCTET_LENGTH(relative_path)
      + OCTET_LENGTH(file_path)), 0) AS bytes FROM library_file_resources`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(g.name) + OCTET_LENGTH(COALESCE(g.description, '')) + OCTET_LENGTH(COALESCE(g.display_config_json, ''))
      + OCTET_LENGTH(COALESCE(g.field_schema_json, ''))), 0) AS bytes FROM material_groups g
      WHERE g.id IN (${libraryFileOwnerGroupIdsSql})`,
    ]),
    `SELECT COUNT(*) * 256 + COALESCE(SUM(OCTET_LENGTH(setting_key) + OCTET_LENGTH(COALESCE(setting_value, ''))), 0) AS bytes FROM app_settings`,
    `SELECT COUNT(*) * 1024 + COALESCE(SUM(OCTET_LENGTH(config_json) + OCTET_LENGTH(COALESCE(name, ''))
      + OCTET_LENGTH(COALESCE(description, ''))), 0) AS bytes FROM config_templates`,
    `SELECT COUNT(*) * 1024 + COALESCE(SUM(OCTET_LENGTH(COALESCE(target_tags_json, '')) + OCTET_LENGTH(COALESCE(pattern, '')) + OCTET_LENGTH(COALESCE(name, ''))), 0) AS bytes FROM auto_tag_rules`,
    `SELECT COUNT(*) * 1024 AS bytes FROM tags`,
    `SELECT COUNT(*) * 256 + COALESCE(SUM(OCTET_LENGTH(name)), 0) AS bytes FROM material_categories`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(s.position_label, '')) + OCTET_LENGTH(COALESCE(s.summary, ''))
      + OCTET_LENGTH(COALESCE(s.review_questions_json, ''))), 0) AS bytes
     FROM material_reading_states s
     INNER JOIN material_items i ON i.id = s.item_id
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(a.excerpt, '')) + OCTET_LENGTH(COALESCE(a.note, ''))), 0) AS bytes
     FROM material_reading_annotations a
     INNER JOIN material_items i ON i.id = a.item_id
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(forward_name) + OCTET_LENGTH(reverse_name)), 0) AS bytes FROM material_relation_types`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(r.context_text, '')) + OCTET_LENGTH(COALESCE(r.metadata_json, ''))), 0) AS bytes
     FROM material_relations r
     INNER JOIN material_items source ON source.id = r.source_item_id AND source.deleted_at IS NULL
     INNER JOIN material_items target ON target.id = r.target_item_id AND target.deleted_at IS NULL`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(a.file_name, '')) + OCTET_LENGTH(COALESCE(a.file_path, ''))
      + OCTET_LENGTH(COALESCE(a.thumbnail_path, ''))), 0) AS bytes
     FROM material_assets a
     INNER JOIN material_items i ON i.id = a.item_id
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(a.file_name, '')) + OCTET_LENGTH(COALESCE(a.file_path, ''))
      + OCTET_LENGTH(COALESCE(a.thumbnail_path, ''))), 0) AS bytes
     FROM generation_history_assets a
     INNER JOIN generation_history h ON h.id = a.history_id WHERE h.deleted_at IS NULL`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(title, '')) + OCTET_LENGTH(COALESCE(file_name, ''))
      + OCTET_LENGTH(COALESCE(file_path, '')) + OCTET_LENGTH(COALESCE(thumbnail_path, ''))
      + OCTET_LENGTH(COALESCE(palette_json, '')) + OCTET_LENGTH(COALESCE(tags_json, ''))), 0) AS bytes
     FROM background_assets WHERE deleted_at IS NULL`,
    `SELECT COUNT(*) * 256 + COALESCE(SUM(OCTET_LENGTH(name)), 0) AS bytes FROM quote_groups WHERE deleted_at IS NULL`,
    `SELECT COUNT(*) * 768 AS bytes FROM memory_plans p
     INNER JOIN generation_history h ON h.id = p.history_id WHERE h.deleted_at IS NULL`,
    `SELECT COUNT(*) * 512 AS bytes FROM memory_reviews r
     INNER JOIN generation_history h ON h.id = r.history_id WHERE h.deleted_at IS NULL`,
    `SELECT COUNT(*) * 1024 AS bytes FROM memory_review_logs l
     INNER JOIN generation_history h ON h.id = l.history_id WHERE h.deleted_at IS NULL`,
    `SELECT COUNT(*) * 1024 AS bytes FROM feedback_preferences WHERE id = 1`,
    `SELECT COUNT(*) * 128 AS bytes FROM timer_runtime WHERE id = 1`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(name, '')) + OCTET_LENGTH(COALESCE(installed_item_ids_json, ''))
      + OCTET_LENGTH(COALESCE(setup_json, '')) + OCTET_LENGTH(COALESCE(effective_config_json, ''))
      + OCTET_LENGTH(COALESCE(definition_snapshot_json, ''))), 0) AS bytes FROM workflow_instances`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(name) + OCTET_LENGTH(definition_json)), 0) AS bytes
     FROM local_automation_recipes WHERE deleted_at_ms IS NULL AND enabled <> 0`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(title, '')) + OCTET_LENGTH(COALESCE(value, ''))
      + OCTET_LENGTH(COALESCE(tags_json, '')) + OCTET_LENGTH(COALESCE(note, ''))
      + OCTET_LENGTH(COALESCE(source_meta_json, '')) + OCTET_LENGTH(COALESCE(custom_fields_json, ''))), 0) AS bytes
     FROM material_items WHERE deleted_at IS NULL`,
    `SELECT COUNT(*) * 512 + COALESCE(SUM(OCTET_LENGTH(COALESCE(name, '')) + OCTET_LENGTH(COALESCE(description, '')) + OCTET_LENGTH(COALESCE(display_config_json, ''))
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
      + OCTET_LENGTH(COALESCE(source_scope_json, '')) + OCTET_LENGTH(COALESCE(rule_snapshot_json, ''))), 0) AS bytes FROM generation_presets`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(name, '')) + OCTET_LENGTH(COALESCE(note, ''))
      + OCTET_LENGTH(COALESCE(context_label, ''))), 0) AS bytes FROM timer_sessions`,
    `SELECT COUNT(*) * 384 + COALESCE(SUM(OCTET_LENGTH(COALESCE(name, '')) + OCTET_LENGTH(COALESCE(note, ''))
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
  // ZIP 仍为全部历史修订保留路径、哈希等引用清单，只有正文驻留量按最新修订计算。
  sources.push('SELECT COUNT(*) * 384 AS bytes FROM material_source_artifacts')
  const artifactBytes = assetMode === 'path'
    ? ', (SELECT COALESCE(SUM(OCTET_LENGTH(artifact_json)), 0) FROM material_source_artifacts) AS artifact_bytes' : ''
  const [rows] = await conn.query(`SELECT COALESCE(SUM(bytes), 0) AS estimated_bytes${artifactBytes} FROM (${sources.join(' UNION ALL ')}) backup_sources`)
  if (assetMode === 'path') {
    // ZIP 历史工件在快照内暂存，离开连接后归档；独立预算不再只计算最新修订。
    if (Number(rows[0]?.artifact_bytes ?? 0) > MAX_BACKUP_ARTIFACT_SNAPSHOT_BYTES) {
      throw new Error(`备份历史来源超过 ${formatBytes(MAX_BACKUP_ARTIFACT_SNAPSHOT_BYTES)}，请调整 MAX_BACKUP_ARTIFACT_SNAPSHOT_BYTES 或分批导出`)
    }
  }
  const estimatedBytes = Number(rows[0]?.estimated_bytes ?? 0)
  if (estimatedBytes > MAX_BACKUP_SOURCE_BYTES) {
    throw new Error(`备份文本与结构数据超过 ${formatBytes(MAX_BACKUP_SOURCE_BYTES)}，请分批导出或调整 MAX_BACKUP_SOURCE_BYTES`)
  }
}
