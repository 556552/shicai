import { addMaterialGroupCategoryNameScope, addMaterialGroupHierarchy, repairSqliteMaterialGroupNames } from './material-hierarchy-schema.mjs'
import { createPersonalKnowledgeSchema } from './personal-knowledge-schema.mjs'
import { addMaterialCatalogTotals, installMaterialWriteTriggers, repairMaterialFulltext } from './material-catalog-totals.mjs'
import { addHistorySequenceProjection } from './history-sequence.mjs'
import { ensureDatabase as ensureDbSchema, withMigratedConnection, withMigratedReadConnection } from '../db/migrations.mjs'
import { parseJsonStringArray } from '../utils/json.mjs'
import { createAtomicMemoryCardSchema } from './atomic-memory-schema.mjs'
import { insertMaterialSourceArtifact } from './source-artifacts.mjs'
import { createLibraryFilesSchema } from './library-file-schema.mjs'
import { createLibraryFileReadSessionsSchema } from './library-file-read-sessions.mjs'
import { createClipboardSchema, createClipboardCollectorSchema } from './clipboard-schema.mjs'
import { createReliableRandomSchema } from './reliable-random-schema.mjs'
import { createCompetitionSchema } from './competition-schema.mjs'
import { createCompetitionCohortSchema } from './competition-cohort-schema.mjs'
import { createCompetitionTrendSchema } from './competition-trend-schema.mjs'
import { prepareCompetitionTrend, rebuildCompetitionTrends } from './competition-trend-storage.mjs'
import { addGenerationPresetRuleSnapshot } from './generation-preset-schema.mjs'
import { addActionCounterName, addMaterialGroupDescription } from './workspace-metadata-schema.mjs'

export const MEMORY_ALGORITHM_VERSION = 'personal-dsr-v1'

// 中文注释：窗口排序在 MySQL 8 与 SQLite 中语义一致，并通过双层派生表兼容 MySQL 的同表更新限制。
const REPAIR_DUPLICATE_MEMORY_REVIEWS_SQL = `
  UPDATE memory_reviews
  SET status = 'superseded', postponed_until = NULL
  WHERE id IN (
    SELECT id
    FROM (
      SELECT
        id,
        ROW_NUMBER() OVER (
          PARTITION BY plan_id
          ORDER BY COALESCE(postponed_until, due_at), stage, id
        ) AS row_number
      FROM memory_reviews
      WHERE status IN ('pending', 'postponed')
    ) ranked
    WHERE row_number > 1
  )
`

const REPAIR_DUPLICATE_MEMORY_REVIEWS_COMPATIBILITY_SQL = REPAIR_DUPLICATE_MEMORY_REVIEWS_SQL
  .replaceAll('row_number', 'review_rank')

async function repairDuplicateMemoryReviews(conn) {
  await conn.query(REPAIR_DUPLICATE_MEMORY_REVIEWS_SQL)
}

async function repairDuplicateMemoryReviewsCompatibility(conn) {
  await conn.query(REPAIR_DUPLICATE_MEMORY_REVIEWS_COMPATIBILITY_SQL)
}

async function createMutationRequestSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS mutation_requests (
      request_id VARCHAR(80) NOT NULL,
      command_name VARCHAR(80) NOT NULL,
      request_hash CHAR(64) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (request_id),
      KEY idx_mutation_requests_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

async function createTimerSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS timer_sessions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      revision INT UNSIGNED NOT NULL DEFAULT 1,
      client_session_id VARCHAR(80) NOT NULL,
      name VARCHAR(80) NOT NULL,
      note LONGTEXT NOT NULL,
      status VARCHAR(16) NOT NULL,
      target_duration_ms BIGINT UNSIGNED NULL,
      accumulated_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
      running_since_ms BIGINT UNSIGNED NULL,
      paused_since_ms BIGINT UNSIGNED NULL,
      started_at_ms BIGINT UNSIGNED NOT NULL,
      ended_at_ms BIGINT UNSIGNED NULL,
      context_module VARCHAR(40) NOT NULL,
      context_label VARCHAR(120) NOT NULL,
      deleted_at_ms BIGINT UNSIGNED NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      updated_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_timer_client_session (client_session_id),
      KEY idx_timer_history (deleted_at_ms, status, ended_at_ms, id),
      KEY idx_timer_updated (updated_at_ms, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS timer_runtime (
      id INT UNSIGNED NOT NULL,
      active_session_id BIGINT UNSIGNED NULL,
      notifications_enabled TINYINT(1) NOT NULL DEFAULT 0,
      updated_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      KEY idx_timer_runtime_active (active_session_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.execute(
    `INSERT IGNORE INTO timer_runtime (id, active_session_id, notifications_enabled, updated_at_ms)
     VALUES (1, NULL, 0, ?)`,
    [Date.now()],
  )
}

async function addTimerModes(conn) {
  await conn.query("ALTER TABLE timer_sessions ADD COLUMN timer_mode VARCHAR(16) NOT NULL DEFAULT 'countup'").catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error
  })
  // 旧实现有目标时一直显示累计值，无目标时无限累计；迁移必须保持这两种既有语义。
  await conn.query("UPDATE timer_sessions SET timer_mode = 'open_ended' WHERE target_duration_ms IS NULL")
}

async function addTimerCompletionAndFeedback(conn) {
  const addColumn = async (sql) => conn.query(sql).catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column name/i.test(`${error?.message ?? ''}`)) throw error
  })
  await addColumn("ALTER TABLE timer_sessions ADD COLUMN completion_policy VARCHAR(16) NOT NULL DEFAULT 'manual'")
  await addColumn('ALTER TABLE timer_runtime ADD COLUMN sound_enabled TINYINT(1) NOT NULL DEFAULT 0')
  await addColumn('ALTER TABLE timer_runtime ADD COLUMN haptics_enabled TINYINT(1) NOT NULL DEFAULT 0')
}

async function createActionCounterSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS action_counters (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      scope_type VARCHAR(40) NOT NULL,
      scope_key VARCHAR(120) NOT NULL,
      note LONGTEXT NOT NULL,
      action_words_json LONGTEXT NOT NULL,
      effect_preset VARCHAR(20) NOT NULL DEFAULT 'float',
      animation_enabled TINYINT(1) NOT NULL DEFAULT 1,
      haptic_enabled TINYINT(1) NOT NULL DEFAULT 0,
      click_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
      last_clicked_at_ms BIGINT UNSIGNED NULL,
      config_revision INT UNSIGNED NOT NULL DEFAULT 0,
      counter_epoch INT UNSIGNED NOT NULL DEFAULT 1,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      updated_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_action_counter_scope (scope_type, scope_key),
      KEY idx_action_counter_updated (updated_at_ms, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

async function createLocalAutomationSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS local_automation_recipes (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      revision INT UNSIGNED NOT NULL DEFAULT 1,
      name VARCHAR(120) NOT NULL,
      recipe_type VARCHAR(48) NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      definition_json LONGTEXT NOT NULL,
      created_by VARCHAR(160) NOT NULL DEFAULT '',
      deleted_at_ms BIGINT UNSIGNED NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      updated_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      KEY idx_local_automation_recipes_active (deleted_at_ms, enabled, updated_at_ms, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS local_automation_devices (
      id VARCHAR(80) NOT NULL,
      label VARCHAR(120) NOT NULL,
      platform VARCHAR(32) NOT NULL DEFAULT 'unknown',
      capabilities_json LONGTEXT NOT NULL,
      public_key VARCHAR(512) NOT NULL,
      agent_token_hash CHAR(64) NULL,
      agent_version VARCHAR(80) NOT NULL DEFAULT '',
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      paired_at_ms BIGINT UNSIGNED NOT NULL,
      last_seen_at_ms BIGINT UNSIGNED NULL,
      revoked_at_ms BIGINT UNSIGNED NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      updated_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      KEY idx_local_automation_devices_status (status, last_seen_at_ms, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS local_automation_pairings (
      id VARCHAR(80) NOT NULL,
      device_label VARCHAR(120) NOT NULL,
      platform VARCHAR(32) NOT NULL DEFAULT 'unknown',
      capabilities_json LONGTEXT NOT NULL,
      pairing_code_hash CHAR(64) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      expires_at_ms BIGINT UNSIGNED NOT NULL,
      device_id VARCHAR(80) NULL,
      claimed_at_ms BIGINT UNSIGNED NULL,
      created_by VARCHAR(160) NOT NULL DEFAULT '',
      created_at_ms BIGINT UNSIGNED NOT NULL,
      updated_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      KEY idx_local_automation_pairings_expiry (status, expires_at_ms),
      KEY idx_local_automation_pairings_device (device_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS local_automation_plans (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      recipe_id BIGINT UNSIGNED NULL,
      recipe_snapshot_json LONGTEXT NOT NULL,
      device_id VARCHAR(80) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'draft',
      status_message VARCHAR(1000) NOT NULL DEFAULT '',
      dry_run TINYINT(1) NOT NULL DEFAULT 1,
      input_json LONGTEXT NOT NULL,
      preview_json LONGTEXT NOT NULL,
      action_kind VARCHAR(80) NOT NULL,
      action_payload_json LONGTEXT NOT NULL,
      expires_at_ms BIGINT UNSIGNED NOT NULL,
      created_by VARCHAR(160) NOT NULL DEFAULT '',
      approved_by VARCHAR(160) NOT NULL DEFAULT '',
      approved_at_ms BIGINT UNSIGNED NULL,
      cancelled_at_ms BIGINT UNSIGNED NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      updated_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      KEY idx_local_automation_plans_device (device_id, status, updated_at_ms, id),
      KEY idx_local_automation_plans_expiry (status, expires_at_ms, id),
      KEY idx_local_automation_plans_recipe (recipe_id, updated_at_ms, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS local_automation_runs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      plan_id BIGINT UNSIGNED NOT NULL,
      device_id VARCHAR(80) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'queued',
      status_message VARCHAR(1000) NOT NULL DEFAULT '',
      action_kind VARCHAR(80) NOT NULL,
      action_payload_json LONGTEXT NOT NULL,
      completed_at_ms BIGINT UNSIGNED NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      updated_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_local_automation_run_plan (plan_id),
      KEY idx_local_automation_runs_device (device_id, status, updated_at_ms, id),
      KEY idx_local_automation_runs_status (status, updated_at_ms, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS local_automation_jobs (
      id VARCHAR(80) NOT NULL,
      run_id BIGINT UNSIGNED NOT NULL,
      device_id VARCHAR(80) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'queued',
      status_message VARCHAR(1000) NOT NULL DEFAULT '',
      action_kind VARCHAR(80) NOT NULL,
      action_payload_json LONGTEXT NOT NULL,
      lease_token_hash CHAR(64) NULL,
      lease_expires_at_ms BIGINT UNSIGNED NULL,
      claimed_at_ms BIGINT UNSIGNED NULL,
      cancel_requested_at_ms BIGINT UNSIGNED NULL,
      item_results_json LONGTEXT NOT NULL,
      completed_at_ms BIGINT UNSIGNED NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      updated_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_local_automation_job_run (run_id),
      KEY idx_local_automation_jobs_claim (device_id, status, created_at_ms, id),
      KEY idx_local_automation_jobs_lease (device_id, status, lease_expires_at_ms),
      KEY idx_local_automation_jobs_run (run_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS local_automation_events (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      entity_type VARCHAR(32) NOT NULL,
      entity_id VARCHAR(80) NOT NULL,
      event_type VARCHAR(48) NOT NULL,
      actor VARCHAR(160) NOT NULL DEFAULT 'system',
      details_json LONGTEXT NOT NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (id),
      KEY idx_local_automation_events_entity (entity_type, entity_id, created_at_ms, id),
      KEY idx_local_automation_events_created (created_at_ms, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

async function createWorkflowLauncherSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS workflow_instances (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      workflow_key VARCHAR(80) NOT NULL,
      workflow_version INT UNSIGNED NOT NULL DEFAULT 1,
      name VARCHAR(120) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'ready',
      current_step VARCHAR(40) NOT NULL DEFAULT 'ready',
      group_id BIGINT UNSIGNED NULL,
      content_mode VARCHAR(24) NOT NULL DEFAULT 'sample',
      installed_item_ids_json LONGTEXT NOT NULL,
      setup_json LONGTEXT NOT NULL,
      effective_config_json LONGTEXT NOT NULL,
      definition_snapshot_json LONGTEXT NOT NULL,
      install_request_id VARCHAR(80) NOT NULL,
      completed_at TIMESTAMP NULL,
      archived_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_workflow_install_request (install_request_id),
      KEY idx_workflow_instances_status (status, updated_at, id),
      KEY idx_workflow_instances_group (group_id, id),
      CONSTRAINT fk_workflow_instances_group
        FOREIGN KEY (group_id)
        REFERENCES material_groups(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS workflow_launcher_preferences (
      id INT UNSIGNED NOT NULL,
      launcher_mode VARCHAR(24) NOT NULL DEFAULT 'first-run',
      onboarding_version INT UNSIGNED NOT NULL DEFAULT 0,
      dismissed_at TIMESTAMP NULL,
      completed_at TIMESTAMP NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(
    `INSERT IGNORE INTO workflow_launcher_preferences
      (id, launcher_mode, onboarding_version)
     VALUES (1, 'first-run', 0)`,
  )
}

async function createResourceChangeEventSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS resource_change_events (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      instance_id VARCHAR(80) NOT NULL,
      command_name VARCHAR(100) NOT NULL,
      resources_json LONGTEXT NOT NULL,
      source_client_id VARCHAR(80) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_resource_change_events_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

async function createMaterialSourceArtifactSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_source_artifacts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      item_id BIGINT UNSIGNED NOT NULL,
      revision BIGINT UNSIGNED NOT NULL,
      schema_version INT UNSIGNED NOT NULL DEFAULT 1,
      source_kind VARCHAR(32) NOT NULL,
      primary_mime_type VARCHAR(200) NOT NULL,
      manifest_sha256 CHAR(64) NOT NULL,
      byte_length BIGINT UNSIGNED NOT NULL DEFAULT 0,
      captured_at DATETIME(3) NULL,
      artifact_json LONGTEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_material_source_artifact_revision (item_id, revision),
      KEY idx_material_source_artifacts_item (item_id, id),
      CONSTRAINT fk_material_source_artifacts_item
        FOREIGN KEY (item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query('ALTER TABLE import_items ADD COLUMN source_artifact_json LONGTEXT NULL').catch((error) => {
    if (error?.code === 'ER_DUP_FIELDNAME' || error?.code === 'ER_NO_SUCH_TABLE' || /no such table:\s*import_items/i.test(`${error?.message ?? ''}`)) return
    throw error
  })
}

async function backfillMaterialSourceArtifacts(conn) {
  const optionalRows = async (sql) => conn.query(sql).then(([rows]) => rows).catch((error) => {
    if (error?.code === 'ER_NO_SUCH_TABLE' || /no such table/i.test(`${error?.message ?? ''}`)) return []
    throw error
  })
  const rows = await optionalRows(`
    SELECT i.id, i.value
    FROM material_items i
    WHERE NOT EXISTS (
      SELECT 1 FROM material_source_artifacts a WHERE a.item_id = i.id
    )
    ORDER BY i.id ASC
  `)
  if (!rows.length) return
  const assetRows = await optionalRows(`
    SELECT a.item_id, a.file_name, a.mime_type, a.file_size, a.content_hash, a.sort_order
    FROM material_assets a
    WHERE NOT EXISTS (
      SELECT 1 FROM material_source_artifacts source_artifact WHERE source_artifact.item_id = a.item_id
    )
    ORDER BY a.item_id ASC, a.sort_order ASC, a.id ASC
  `)
  const assetsByItemId = new Map()
  for (const asset of assetRows) {
    const itemId = Number(asset.item_id)
    const current = assetsByItemId.get(itemId) ?? []
    current.push(asset)
    assetsByItemId.set(itemId, current)
  }
  // 已有库无法追溯升级前的剪贴板 MIME 数据，但必须把当前正文固化为不可变的无损基线。
  for (const row of rows) {
    const itemId = Number(row.id)
    await insertMaterialSourceArtifact(conn, itemId, null, `${row.value ?? ''}`, assetsByItemId.get(itemId) ?? [])
  }
}

async function createFormalTagSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS tags (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(64) NOT NULL,
      color VARCHAR(20) NULL,
      group_name VARCHAR(64) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_tags_name (name),
      KEY idx_tags_group_name (group_name, name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS item_tags (
      target_type VARCHAR(20) NOT NULL,
      item_id BIGINT UNSIGNED NOT NULL,
      tag_id BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (target_type, item_id, tag_id),
      KEY idx_item_tags_tag_id (tag_id),
      KEY idx_item_tags_target (target_type, item_id),
      CONSTRAINT fk_item_tags_tag
        FOREIGN KEY (tag_id)
        REFERENCES tags(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS auto_tag_rules (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      source_type VARCHAR(20) NOT NULL DEFAULT 'all',
      match_mode VARCHAR(20) NOT NULL DEFAULT 'contains',
      pattern VARCHAR(240) NULL,
      target_tags_json LONGTEXT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      priority INT NOT NULL DEFAULT 100,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_auto_tag_rules_enabled (enabled, source_type, priority, id),
      KEY idx_auto_tag_rules_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：配置模板统一承接随机、展示和导入策略，避免三类配置继续分散到不同入口。
async function createConfigTemplateSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS config_templates (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      template_type VARCHAR(20) NOT NULL,
      name VARCHAR(120) NOT NULL,
      description VARCHAR(500) NULL,
      config_json LONGTEXT NOT NULL,
      source_group_id BIGINT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_config_templates_type_name (template_type, name),
      KEY idx_config_templates_type_updated (template_type, updated_at),
      KEY idx_config_templates_source_group (source_group_id),
      CONSTRAINT fk_config_templates_source_group
        FOREIGN KEY (source_group_id)
        REFERENCES material_groups(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

function extractTagsForMigration(...parts) {
  const tags = new Set()
  const pattern = /(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g
  for (const part of parts) {
    const text = `${part ?? ''}`
    let match = pattern.exec(text)
    while (match) {
      tags.add(match[2].toLowerCase())
      match = pattern.exec(text)
    }
    pattern.lastIndex = 0
  }
  return [...tags].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
}

function normalizeTagsForMigration(tags, ...fallbackParts) {
  const values = Array.isArray(tags)
    ? tags.map((tag) => `${tag}`.trim().toLowerCase()).filter(Boolean)
    : []
  return values.length ? [...new Set(values)].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN')) : extractTagsForMigration(...fallbackParts)
}

async function tagIdForMigration(conn, tag) {
  await conn.execute('INSERT IGNORE INTO tags (name) VALUES (?)', [tag])
  const [rows] = await conn.execute('SELECT id FROM tags WHERE name = ? LIMIT 1', [tag])
  return Number(rows[0]?.id)
}

async function syncItemTagsForMigration(conn, targetType, itemId, tags) {
  const normalized = normalizeTagsForMigration(tags)
  await conn.execute('DELETE FROM item_tags WHERE target_type = ? AND item_id = ?', [targetType, itemId])
  for (const tag of normalized) {
    const id = await tagIdForMigration(conn, tag)
    if (!id) continue
    await conn.execute(
      'INSERT IGNORE INTO item_tags (target_type, item_id, tag_id) VALUES (?, ?, ?)',
      [targetType, itemId, id],
    )
  }
}

async function syncMaterialGroupTagsForMigration(conn, groupId) {
  await conn.execute(
    `DELETE FROM item_tags
     WHERE target_type = 'material'
       AND item_id IN (SELECT id FROM material_items WHERE group_id = ?)`,
    [groupId],
  )
  const [rows] = await conn.execute(
    'SELECT id, title, value, tags_json FROM material_items WHERE group_id = ? AND deleted_at IS NULL',
    [groupId],
  )
  for (const row of rows) {
    await syncItemTagsForMigration(
      conn,
      'material',
      Number(row.id),
      normalizeTagsForMigration(parseJsonStringArray(row.tags_json), row.title, row.value),
    )
  }
}

async function syncQuoteGroupTagsForMigration(conn, groupId) {
  await conn.execute(
    `DELETE FROM item_tags
     WHERE target_type = 'quote'
       AND item_id IN (SELECT id FROM quote_items WHERE group_id = ?)`,
    [groupId],
  )
  const [rows] = await conn.execute(
    'SELECT id, value, tags_json FROM quote_items WHERE group_id = ? AND deleted_at IS NULL',
    [groupId],
  )
  for (const row of rows) {
    await syncItemTagsForMigration(
      conn,
      'quote',
      Number(row.id),
      normalizeTagsForMigration(parseJsonStringArray(row.tags_json), row.value),
    )
  }
}

async function rebuildTagIndex(conn) {
  await conn.query('DELETE FROM item_tags')
  const [materialRows] = await conn.query(`
    SELECT DISTINCT i.group_id
    FROM material_items i
    INNER JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
    WHERE i.deleted_at IS NULL
  `)
  for (const row of materialRows) {
    await syncMaterialGroupTagsForMigration(conn, Number(row.group_id))
  }
  const [quoteRows] = await conn.query(`
    SELECT DISTINCT q.group_id
    FROM quote_items q
    INNER JOIN quote_groups g ON g.id = q.group_id AND g.deleted_at IS NULL
    WHERE q.deleted_at IS NULL
  `)
  for (const row of quoteRows) {
    await syncQuoteGroupTagsForMigration(conn, Number(row.group_id))
  }
}
export async function createSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_categories (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_material_category_name (name),
      KEY idx_material_categories_sort (sort_order, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_groups (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      category_id BIGINT UNSIGNED NULL,
      sort_order INT NOT NULL DEFAULT 0,
      display_config_json LONGTEXT NULL,
      archived TINYINT(1) NOT NULL DEFAULT 0,
      archived_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_material_group_name (name),
      KEY idx_material_groups_archived (archived, id),
      KEY idx_material_groups_category (category_id, sort_order, id),
      CONSTRAINT fk_material_groups_category
        FOREIGN KEY (category_id)
        REFERENCES material_categories(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE material_groups ADD COLUMN display_config_json LONGTEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_groups ADD COLUMN archived TINYINT(1) NOT NULL DEFAULT 0')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_groups ADD COLUMN archived_at TIMESTAMP NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_groups ADD KEY idx_material_groups_archived (archived, id)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NOT NULL,
      item_type VARCHAR(20) NOT NULL DEFAULT 'text',
      title VARCHAR(200) NULL,
      value LONGTEXT NOT NULL,
      tags_json LONGTEXT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      weight DOUBLE NOT NULL DEFAULT 1,
      content_hash CHAR(64) NULL,
      note TEXT NULL,
      favorite TINYINT(1) NOT NULL DEFAULT 0,
      pinned TINYINT(1) NOT NULL DEFAULT 0,
      source_meta_json LONGTEXT NULL,
      import_session_id BIGINT UNSIGNED NULL,
      client_request_id VARCHAR(80) NULL,
      client_request_hash CHAR(64) NULL,
      client_request_index INT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_material_items_group_id (group_id),
      KEY idx_material_items_type (item_type),
      KEY idx_material_items_content_hash (content_hash),
      KEY idx_material_items_import_session (import_session_id),
      KEY idx_material_items_favorite (favorite, updated_at, id),
      KEY idx_material_items_pinned (pinned, updated_at, id),
      UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index),
      CONSTRAINT fk_material_items_group
        FOREIGN KEY (group_id)
        REFERENCES material_groups(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS display_observations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_type VARCHAR(40) NOT NULL,
      item_key VARCHAR(160) NULL,
      kind VARCHAR(40) NULL,
      preferred_mode VARCHAR(40) NULL,
      layout_hint VARCHAR(40) NULL,
      quality_score INT NULL,
      risk_flags_json LONGTEXT NULL,
      rules_json LONGTEXT NULL,
      diagnostics_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_display_observations_event_type (event_type),
      KEY idx_display_observations_created_at (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE material_items ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query("ALTER TABLE material_items ADD COLUMN item_type VARCHAR(20) NOT NULL DEFAULT 'text'")
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN title VARCHAR(200) NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN content_hash CHAR(64) NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN source_meta_json LONGTEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN import_session_id BIGINT UNSIGNED NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN client_request_id VARCHAR(80) NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN client_request_hash CHAR(64) NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN client_request_index INT UNSIGNED NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN tags_json LONGTEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN note TEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN favorite TINYINT(1) NOT NULL DEFAULT 0')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN pinned TINYINT(1) NOT NULL DEFAULT 0')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_type (item_type)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_content_hash (content_hash)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_import_session (import_session_id)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_favorite (favorite, updated_at, id)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_pinned (pinned, updated_at, id)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      item_id BIGINT UNSIGNED NOT NULL,
      asset_type VARCHAR(20) NOT NULL DEFAULT 'image',
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NULL,
      source_meta_json LONGTEXT NULL,
      thumbnail_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      sort_order INT UNSIGNED NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_material_assets_item_id (item_id),
      KEY idx_material_assets_content_hash (content_hash),
      KEY idx_material_assets_thumbnail_path (thumbnail_path(191)),
      CONSTRAINT fk_material_assets_item
        FOREIGN KEY (item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS background_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      title VARCHAR(200) NULL,
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NULL,
      thumbnail_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      palette_json LONGTEXT NULL,
      tags_json LONGTEXT NULL,
      weight DOUBLE NOT NULL DEFAULT 1,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      motion_preset VARCHAR(20) NOT NULL DEFAULT 'soft',
      deleted_at TIMESTAMP NULL,
      deleted_by VARCHAR(120) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_background_assets_enabled (enabled, weight, updated_at),
      KEY idx_background_assets_content_hash (content_hash),
      KEY idx_background_assets_deleted (deleted_at, updated_at),
      KEY idx_background_assets_thumbnail_path (thumbnail_path(191))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS import_sessions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      session_key VARCHAR(80) NOT NULL,
      target_group_id BIGINT UNSIGNED NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'pending',
      source_type VARCHAR(24) NOT NULL DEFAULT 'document',
      source_file_name VARCHAR(255) NULL,
      source_file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      source_file_hash CHAR(64) NULL,
      config_json LONGTEXT NULL,
      target_policy_json LONGTEXT NULL,
      priority INT UNSIGNED NOT NULL DEFAULT 0,
      locked_by VARCHAR(80) NULL,
      locked_at TIMESTAMP NULL,
      heartbeat_at TIMESTAMP NULL,
      pause_requested TINYINT(1) NOT NULL DEFAULT 0,
      cancel_requested TINYINT(1) NOT NULL DEFAULT 0,
      next_retry_at TIMESTAMP NULL,
      retry_count INT UNSIGNED NOT NULL DEFAULT 0,
      total_count INT UNSIGNED NOT NULL DEFAULT 0,
      prepared_count INT UNSIGNED NOT NULL DEFAULT 0,
      uploaded_count INT UNSIGNED NOT NULL DEFAULT 0,
      saved_count INT UNSIGNED NOT NULL DEFAULT 0,
      skipped_count INT UNSIGNED NOT NULL DEFAULT 0,
      failed_count INT UNSIGNED NOT NULL DEFAULT 0,
      estimated_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
      checkpoint_json LONGTEXT NULL,
      error_message TEXT NULL,
      started_at TIMESTAMP NULL,
      completed_at TIMESTAMP NULL,
      deleted_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_import_sessions_key (session_key),
      KEY idx_import_sessions_status (status),
      KEY idx_import_sessions_queue (status, priority, updated_at),
      KEY idx_import_sessions_target_group (target_group_id),
      KEY idx_import_sessions_created_at (created_at),
      CONSTRAINT fk_import_sessions_group
        FOREIGN KEY (target_group_id)
        REFERENCES material_groups(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS import_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      session_id BIGINT UNSIGNED NOT NULL,
      client_item_id VARCHAR(120) NOT NULL,
      target_group_id BIGINT UNSIGNED NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'draft',
      item_type VARCHAR(24) NOT NULL DEFAULT 'text',
      title VARCHAR(200) NULL,
      text_preview TEXT NULL,
      text_content LONGTEXT NULL,
      tags_json LONGTEXT NULL,
      source_meta_json LONGTEXT NULL,
      content_hash CHAR(64) NULL,
      perceptual_hash VARCHAR(80) NULL,
      image_width INT UNSIGNED NULL,
      image_height INT UNSIGNED NULL,
      original_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      compressed_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      staging_file_path VARCHAR(512) NULL,
      material_item_id BIGINT UNSIGNED NULL,
      error_message TEXT NULL,
      retry_count INT UNSIGNED NOT NULL DEFAULT 0,
      sort_order INT UNSIGNED NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_import_items_client (session_id, client_item_id),
      KEY idx_import_items_session_status (session_id, status),
      KEY idx_import_items_material (material_item_id),
      CONSTRAINT fk_import_items_session
        FOREIGN KEY (session_id)
        REFERENCES import_sessions(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_import_items_material
        FOREIGN KEY (material_item_id)
        REFERENCES material_items(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS import_item_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      session_id BIGINT UNSIGNED NOT NULL,
      item_id BIGINT UNSIGNED NOT NULL,
      client_item_id VARCHAR(120) NOT NULL,
      asset_index INT UNSIGNED NOT NULL DEFAULT 0,
      file_name VARCHAR(255) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NULL,
      staging_file_path VARCHAR(512) NOT NULL,
      thumbnail_staging_file_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      image_width INT UNSIGNED NULL,
      image_height INT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_import_item_asset (session_id, client_item_id, asset_index),
      KEY idx_import_item_assets_item (item_id),
      KEY idx_import_item_assets_hash (content_hash),
      CONSTRAINT fk_import_item_assets_session
        FOREIGN KEY (session_id)
        REFERENCES import_sessions(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_import_item_assets_item
        FOREIGN KEY (item_id)
        REFERENCES import_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS import_audit_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      session_id BIGINT UNSIGNED NOT NULL,
      item_id BIGINT UNSIGNED NULL,
      actor_label VARCHAR(120) NULL,
      action VARCHAR(40) NOT NULL,
      from_status VARCHAR(24) NULL,
      to_status VARCHAR(24) NULL,
      payload_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_import_audit_session (session_id),
      KEY idx_import_audit_created_at (created_at),
      CONSTRAINT fk_import_audit_session
        FOREIGN KEY (session_id)
        REFERENCES import_sessions(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_import_audit_item
        FOREIGN KEY (item_id)
        REFERENCES import_items(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query("UPDATE material_items SET item_type = 'text' WHERE item_type IS NULL OR item_type = ''")
  await conn.query(
    "UPDATE material_items SET content_hash = SHA2(CONCAT('text:', value), 256) WHERE content_hash IS NULL OR content_hash = ''",
  )

  await conn.query(`
    CREATE TABLE IF NOT EXISTS generation_history (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NULL,
      source_label VARCHAR(120) NULL,
      result_name VARCHAR(160) NULL,
      result_set TINYINT(1) NOT NULL DEFAULT 0,
      count_requested INT UNSIGNED NOT NULL,
      allow_repeat TINYINT(1) NOT NULL,
      output_format VARCHAR(40) NOT NULL,
      include_index TINYINT(1) NOT NULL,
      result LONGTEXT NOT NULL,
      result_payload LONGTEXT NULL,
      rule_snapshot LONGTEXT NULL,
      favorite TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_generation_history_created_at (created_at),
      KEY idx_generation_history_group_id (group_id),
      CONSTRAINT fk_generation_history_group
        FOREIGN KEY (group_id)
        REFERENCES material_groups(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE generation_history ADD COLUMN source_label VARCHAR(120) NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN result_name VARCHAR(160) NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN result_set TINYINT(1) NOT NULL DEFAULT 0')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn
    .query('ALTER TABLE generation_history ADD COLUMN result_payload LONGTEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN rule_snapshot LONGTEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN favorite TINYINT(1) NOT NULL DEFAULT 0')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn.query(`
    CREATE TABLE IF NOT EXISTS generation_history_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      history_id BIGINT UNSIGNED NOT NULL,
      source_item_id BIGINT UNSIGNED NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      thumbnail_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      sort_order INT UNSIGNED NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_generation_history_assets_history_id (history_id),
      KEY idx_generation_history_assets_file_path (file_path(191)),
      KEY idx_generation_history_assets_thumbnail_path (thumbnail_path(191)),
      CONSTRAINT fk_generation_history_assets_history
        FOREIGN KEY (history_id)
        REFERENCES generation_history(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await createRandomStatsSchema(conn)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key VARCHAR(80) NOT NULL,
      setting_value TEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (setting_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await createMutationRequestSchema(conn)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS generation_presets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      count_requested INT UNSIGNED NOT NULL,
      allow_repeat TINYINT(1) NOT NULL,
      output_format VARCHAR(40) NOT NULL,
      include_index TINYINT(1) NOT NULL,
      output_template TEXT NOT NULL,
      source_scope_json TEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_generation_preset_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE generation_presets ADD COLUMN output_template TEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await createConfigTemplateSchema(conn)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS quote_groups (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_quote_group_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS quote_items (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NOT NULL,
      value TEXT NOT NULL,
      tags_json LONGTEXT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      weight DOUBLE NOT NULL DEFAULT 1,
      pinned TINYINT(1) NOT NULL DEFAULT 0,
      click_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
      last_clicked_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_quote_items_group_id (group_id),
      CONSTRAINT fk_quote_items_group
        FOREIGN KEY (group_id)
        REFERENCES quote_groups(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE quote_items ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn
    .query('ALTER TABLE quote_items ADD COLUMN pinned TINYINT(1) NOT NULL DEFAULT 0')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE quote_items ADD COLUMN tags_json LONGTEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE quote_items ADD COLUMN click_count BIGINT UNSIGNED NOT NULL DEFAULT 0')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE quote_items ADD COLUMN last_clicked_at TIMESTAMP NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await createFormalTagSchema(conn)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_plans (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      history_id BIGINT UNSIGNED NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      note TEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_plan_history (history_id),
      CONSTRAINT fk_memory_plan_history
        FOREIGN KEY (history_id)
        REFERENCES generation_history(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_reviews (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      plan_id BIGINT UNSIGNED NOT NULL,
      history_id BIGINT UNSIGNED NOT NULL,
      stage INT UNSIGNED NOT NULL,
      interval_minutes INT UNSIGNED NOT NULL,
      interval_label VARCHAR(40) NOT NULL,
      due_at DATETIME NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      reviewed_at DATETIME NULL,
      postponed_until DATETIME NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_review_stage (plan_id, stage),
      KEY idx_memory_reviews_due (status, due_at),
      KEY idx_memory_reviews_history (history_id),
      CONSTRAINT fk_memory_review_plan
        FOREIGN KEY (plan_id)
        REFERENCES memory_plans(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_memory_review_history
        FOREIGN KEY (history_id)
        REFERENCES generation_history(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  const addColumn = async (table, definition) => {
    await conn.query(`ALTER TABLE ${table} ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('memory_plans', "state VARCHAR(20) NOT NULL DEFAULT 'learning'")
  await addColumn('memory_plans', 'difficulty DOUBLE NOT NULL DEFAULT 5')
  await addColumn('memory_plans', 'stability_days DOUBLE NOT NULL DEFAULT 1')
  await addColumn('memory_plans', 'desired_retention DOUBLE NOT NULL DEFAULT 0.9')
  await addColumn('memory_plans', 'review_count INT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('memory_plans', 'lapse_count INT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('memory_plans', 'last_reviewed_at DATETIME NULL')
  await addColumn('memory_plans', 'due_at DATETIME NULL')
  await addColumn('memory_plans', 'note TEXT NULL')
  await addColumn(
    'memory_plans',
    `algorithm_version VARCHAR(40) NOT NULL DEFAULT '${MEMORY_ALGORITHM_VERSION}'`,
  )

  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_review_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      request_id VARCHAR(64) NOT NULL,
      plan_id BIGINT UNSIGNED NOT NULL,
      review_id BIGINT UNSIGNED NULL,
      next_review_id BIGINT UNSIGNED NULL,
      history_id BIGINT UNSIGNED NOT NULL,
      rating VARCHAR(12) NOT NULL,
      elapsed_days DOUBLE NOT NULL,
      previous_state VARCHAR(20) NOT NULL,
      previous_difficulty DOUBLE NOT NULL,
      previous_stability_days DOUBLE NOT NULL,
      previous_review_count INT UNSIGNED NOT NULL,
      previous_lapse_count INT UNSIGNED NOT NULL,
      previous_due_at DATETIME NULL,
      next_state VARCHAR(20) NOT NULL,
      next_difficulty DOUBLE NOT NULL,
      next_stability_days DOUBLE NOT NULL,
      next_due_at DATETIME NOT NULL,
      undone TINYINT(1) NOT NULL DEFAULT 0,
      reviewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_review_request (request_id),
      KEY idx_memory_logs_plan (plan_id, reviewed_at),
      CONSTRAINT fk_memory_log_plan
        FOREIGN KEY (plan_id) REFERENCES memory_plans(id) ON DELETE CASCADE,
      CONSTRAINT fk_memory_log_history
        FOREIGN KEY (history_id) REFERENCES generation_history(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query('ALTER TABLE memory_review_logs DROP INDEX uniq_memory_review_log_review').catch((error) => {
    if (error?.code !== 'ER_CANT_DROP_FIELD_OR_KEY') throw error
  })

  await conn.query(`
    UPDATE memory_plans p
    SET p.due_at = (
      SELECT MIN(COALESCE(r.postponed_until, r.due_at))
      FROM memory_reviews r
      WHERE r.plan_id = p.id AND r.status IN ('pending', 'postponed')
    )
    WHERE p.due_at IS NULL
  `)
  await conn.execute('INSERT IGNORE INTO material_groups (name) VALUES (?)', ['默认素材库'])
  await conn.execute('INSERT IGNORE INTO quote_groups (name) VALUES (?)', ['默认语录库'])
}

async function addBackupMetadataSchema(conn) {
  const addColumn = async (table, definition) => {
    await conn.query(`ALTER TABLE ${table} ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('material_items', 'tags_json LONGTEXT NULL')
  await addColumn('generation_history', 'rule_snapshot LONGTEXT NULL')
  await addColumn('generation_history', 'favorite TINYINT(1) NOT NULL DEFAULT 0')
  await addColumn('quote_items', 'tags_json LONGTEXT NULL')
}

async function addFormalTagSchema(conn) {
  await createFormalTagSchema(conn)
}

async function addDisplayConfigSchema(conn) {
  await conn
    .query('ALTER TABLE material_groups ADD COLUMN display_config_json LONGTEXT NULL')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
}

async function addDisplayObservationSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS display_observations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_type VARCHAR(40) NOT NULL,
      item_key VARCHAR(160) NULL,
      kind VARCHAR(40) NULL,
      preferred_mode VARCHAR(40) NULL,
      layout_hint VARCHAR(40) NULL,
      quality_score INT NULL,
      risk_flags_json LONGTEXT NULL,
      rules_json LONGTEXT NULL,
      diagnostics_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_display_observations_event_type (event_type),
      KEY idx_display_observations_created_at (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

async function addComplexRequestSchema(conn) {
  const addColumn = async (definition) => {
    await conn.query(`ALTER TABLE material_items ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('client_request_id VARCHAR(80) NULL')
  await addColumn('client_request_hash CHAR(64) NULL')
  await addColumn('client_request_index INT UNSIGNED NULL')
  await conn
    .query('ALTER TABLE material_items ADD UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
}

async function addImportTaskSchema(conn) {
  await createSchema(conn)
}

async function addImportStagingSchema(conn) {
  const addMaterialColumn = async (definition) => {
    await conn.query(`ALTER TABLE material_items ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addMaterialColumn('source_meta_json LONGTEXT NULL')
  await addMaterialColumn('import_session_id BIGINT UNSIGNED NULL')
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_import_session (import_session_id)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await createSchema(conn)
}

async function addImportQueueSchema(conn) {
  const addSessionColumn = async (definition) => {
    await conn.query(`ALTER TABLE import_sessions ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  await addSessionColumn('priority INT UNSIGNED NOT NULL DEFAULT 0')
  await addSessionColumn('locked_by VARCHAR(80) NULL')
  await addSessionColumn('locked_at TIMESTAMP NULL')
  await addSessionColumn('heartbeat_at TIMESTAMP NULL')
  await addSessionColumn('pause_requested TINYINT(1) NOT NULL DEFAULT 0')
  await addSessionColumn('cancel_requested TINYINT(1) NOT NULL DEFAULT 0')
  await addSessionColumn('next_retry_at TIMESTAMP NULL')
  await addSessionColumn('retry_count INT UNSIGNED NOT NULL DEFAULT 0')
  await conn
    .query('ALTER TABLE import_sessions ADD KEY idx_import_sessions_queue (status, priority, updated_at)')
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
}

async function addDataGovernanceSchema(conn) {
  const addColumn = async (table, definition) => {
    await conn.query(`ALTER TABLE ${table} ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  const addIndex = async (table, definition) => {
    await conn.query(`ALTER TABLE ${table} ADD ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  for (const table of ['material_groups', 'material_items', 'quote_groups', 'quote_items', 'generation_history']) {
    await addColumn(table, 'deleted_at TIMESTAMP NULL')
    await addColumn(table, 'deleted_by VARCHAR(120) NULL')
    await addIndex(table, `KEY idx_${table}_deleted_at (deleted_at)`)
  }

  await conn.query(`
    CREATE TABLE IF NOT EXISTS operation_journal (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      operation_key VARCHAR(80) NOT NULL,
      action VARCHAR(60) NOT NULL,
      target_type VARCHAR(40) NOT NULL,
      actor_label VARCHAR(120) NULL,
      reversible TINYINT(1) NOT NULL DEFAULT 1,
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      summary VARCHAR(240) NULL,
      payload_json LONGTEXT NULL,
      before_json LONGTEXT NULL,
      after_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      undone_at TIMESTAMP NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_operation_key (operation_key),
      KEY idx_operation_status (status, created_at),
      KEY idx_operation_action (action, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS data_versions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      target_type VARCHAR(40) NOT NULL,
      target_id BIGINT UNSIGNED NOT NULL,
      action VARCHAR(60) NOT NULL,
      operation_key VARCHAR(80) NULL,
      actor_label VARCHAR(120) NULL,
      before_json LONGTEXT NULL,
      after_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_data_versions_target (target_type, target_id, created_at),
      KEY idx_data_versions_operation (operation_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(`
    CREATE TABLE IF NOT EXISTS media_consistency_reports (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      status VARCHAR(20) NOT NULL,
      referenced_file_count INT UNSIGNED NOT NULL DEFAULT 0,
      checked_file_count INT UNSIGNED NOT NULL DEFAULT 0,
      missing_count INT UNSIGNED NOT NULL DEFAULT 0,
      orphan_count INT UNSIGNED NOT NULL DEFAULT 0,
      report_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_media_reports_created_at (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  // 软删除字段在本迁移中补齐后，标签索引重建查询才具备完整字段契约。
  await rebuildTagIndex(conn)
}

async function addActiveGroupNameIndexes(conn) {
  const addGeneratedNameColumn = async (table) => {
    await conn
      .query(`ALTER TABLE ${table} ADD COLUMN active_name VARCHAR(120) GENERATED ALWAYS AS (CASE WHEN deleted_at IS NULL THEN name ELSE NULL END) STORED`)
      .catch((error) => {
        if (error?.code !== 'ER_DUP_FIELDNAME') throw error
      })
  }
  const dropIndex = async (table, indexName) => {
    await conn.query(`ALTER TABLE ${table} DROP INDEX ${indexName}`).catch((error) => {
      if (error?.code !== 'ER_CANT_DROP_FIELD_OR_KEY') throw error
    })
  }
  const addUniqueIndex = async (table, indexName) => {
    await conn.query(`ALTER TABLE ${table} ADD UNIQUE KEY ${indexName} (active_name)`).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addGeneratedNameColumn('material_groups')
  await dropIndex('material_groups', 'uniq_material_group_name')
  await addUniqueIndex('material_groups', 'uniq_material_group_active_name')
  await addGeneratedNameColumn('quote_groups')
  await dropIndex('quote_groups', 'uniq_quote_group_name')
  await addUniqueIndex('quote_groups', 'uniq_quote_group_active_name')
}

async function addScalePerformanceIndexes(conn) {
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_group_updated (group_id, updated_at, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_group_created (group_id, created_at, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_group_weight (group_id, weight, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_group_type_enabled (group_id, item_type, enabled, id)')
  await addIndex('ALTER TABLE generation_history ADD KEY idx_generation_history_group_created (group_id, created_at, id)')
  await addIndex('ALTER TABLE generation_history ADD KEY idx_generation_history_favorite_created (favorite, created_at, id)')
  await addIndex('ALTER TABLE generation_history ADD KEY idx_generation_history_count_created (count_requested, created_at, id)')
  await addIndex('ALTER TABLE item_tags ADD KEY idx_item_tags_type_tag_item (target_type, tag_id, item_id)')
}

// 中文注释：统计报表按时间窗口和排行聚合，补充组合索引以降低大素材库扫描成本。
async function addAnalyticsReportingIndexes(conn) {
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_deleted_created (deleted_at, created_at, id)')
  await addIndex('ALTER TABLE import_sessions ADD KEY idx_import_sessions_deleted_created_status (deleted_at, created_at, status)')
  await addIndex('ALTER TABLE generation_history ADD KEY idx_generation_history_deleted_created (deleted_at, created_at, id)')
  await addIndex('ALTER TABLE memory_review_logs ADD KEY idx_memory_logs_undone_reviewed (undone, reviewed_at, history_id)')
  await addIndex('ALTER TABLE quote_items ADD KEY idx_quote_items_deleted_clicks (deleted_at, click_count, last_clicked_at, id)')
  await addIndex('ALTER TABLE random_item_stats ADD KEY idx_random_item_stats_hits (hit_count, last_hit_at, item_id)')
}

async function createRandomStatsSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS random_item_stats (
      item_id BIGINT UNSIGNED NOT NULL,
      group_id BIGINT UNSIGNED NULL,
      unique_key VARCHAR(191) NULL,
      hit_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
      miss_rounds INT UNSIGNED NOT NULL DEFAULT 0,
      last_hit_history_id BIGINT UNSIGNED NULL,
      last_hit_at TIMESTAMP NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (item_id),
      KEY idx_random_item_stats_group (group_id),
      KEY idx_random_item_stats_unique_key (unique_key),
      KEY idx_random_item_stats_last_hit (last_hit_history_id),
      CONSTRAINT fk_random_item_stats_item
        FOREIGN KEY (item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_random_item_stats_history
        FOREIGN KEY (last_hit_history_id)
        REFERENCES generation_history(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

async function createBackgroundAssetSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS background_assets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      title VARCHAR(200) NULL,
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NULL,
      thumbnail_path VARCHAR(512) NULL,
      thumbnail_mime_type VARCHAR(120) NULL,
      thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      palette_json LONGTEXT NULL,
      tags_json LONGTEXT NULL,
      weight DOUBLE NOT NULL DEFAULT 1,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      motion_preset VARCHAR(20) NOT NULL DEFAULT 'soft',
      deleted_at TIMESTAMP NULL,
      deleted_by VARCHAR(120) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_background_assets_enabled (enabled, weight, updated_at),
      KEY idx_background_assets_content_hash (content_hash),
      KEY idx_background_assets_deleted (deleted_at, updated_at),
      KEY idx_background_assets_thumbnail_path (thumbnail_path(191))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  const addColumn = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addColumn('ALTER TABLE background_assets ADD COLUMN thumbnail_path VARCHAR(512) NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN thumbnail_mime_type VARCHAR(120) NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('ALTER TABLE background_assets ADD COLUMN palette_json LONGTEXT NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN tags_json LONGTEXT NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1')
  await addColumn('ALTER TABLE background_assets ADD COLUMN enabled TINYINT(1) NOT NULL DEFAULT 1')
  await addColumn("ALTER TABLE background_assets ADD COLUMN motion_preset VARCHAR(20) NOT NULL DEFAULT 'soft'")
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_enabled (enabled, weight, updated_at)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_content_hash (content_hash)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_thumbnail_path (thumbnail_path(191))')
  await addBackgroundAssetSoftDeleteSchema(conn)
}

async function addThumbnailCacheSchema(conn) {
  const addColumn = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addColumn('ALTER TABLE material_assets ADD COLUMN thumbnail_path VARCHAR(512) NULL')
  await addColumn('ALTER TABLE material_assets ADD COLUMN thumbnail_mime_type VARCHAR(120) NULL')
  await addColumn('ALTER TABLE material_assets ADD COLUMN thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('ALTER TABLE material_assets ADD COLUMN source_meta_json LONGTEXT NULL')
  await addIndex('ALTER TABLE material_assets ADD KEY idx_material_assets_thumbnail_path (thumbnail_path(191))')
  await addColumn('ALTER TABLE generation_history_assets ADD COLUMN thumbnail_path VARCHAR(512) NULL')
  await addColumn('ALTER TABLE generation_history_assets ADD COLUMN thumbnail_mime_type VARCHAR(120) NULL')
  await addColumn('ALTER TABLE generation_history_assets ADD COLUMN thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0')
  await addIndex('ALTER TABLE generation_history_assets ADD KEY idx_generation_history_assets_thumbnail_path (thumbnail_path(191))')
  await addColumn('ALTER TABLE import_item_assets ADD COLUMN thumbnail_staging_file_path VARCHAR(512) NULL')
  await addColumn('ALTER TABLE import_item_assets ADD COLUMN thumbnail_mime_type VARCHAR(120) NULL')
  await addColumn('ALTER TABLE import_item_assets ADD COLUMN thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0')
}

async function addMaterialSourceMetaSchema(conn) {
  const addColumn = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('ALTER TABLE material_items ADD COLUMN source_meta_json LONGTEXT NULL')
  await addColumn('ALTER TABLE material_assets ADD COLUMN source_meta_json LONGTEXT NULL')
}

async function addLongMaterialTextSchema(conn) {
  await conn.query('ALTER TABLE material_items MODIFY COLUMN value LONGTEXT NOT NULL')
  await conn.query('ALTER TABLE import_items ADD COLUMN text_content LONGTEXT NULL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error
  })
  await conn.query(`
    UPDATE import_items
    SET text_content = text_preview
    WHERE text_content IS NULL
      AND text_preview IS NOT NULL
  `)
}

async function addQuoteClickStatsSchema(conn) {
  const addColumn = async (definition) => {
    await conn.query(`ALTER TABLE quote_items ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('click_count BIGINT UNSIGNED NOT NULL DEFAULT 0')
  await addColumn('last_clicked_at TIMESTAMP NULL')
}

// 中文注释：素材库管理扩展列集中迁移，已有部署启动时自动补齐。
async function addMaterialLibraryManagementSchema(conn) {
  const addColumn = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addColumn('ALTER TABLE material_groups ADD COLUMN archived TINYINT(1) NOT NULL DEFAULT 0')
  await addColumn('ALTER TABLE material_groups ADD COLUMN archived_at TIMESTAMP NULL')
  await addColumn('ALTER TABLE material_items ADD COLUMN note TEXT NULL')
  await addColumn('ALTER TABLE material_items ADD COLUMN favorite TINYINT(1) NOT NULL DEFAULT 0')
  await addColumn('ALTER TABLE material_items ADD COLUMN pinned TINYINT(1) NOT NULL DEFAULT 0')
  await addIndex('ALTER TABLE material_groups ADD KEY idx_material_groups_archived (archived, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_favorite (favorite, updated_at, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_pinned (pinned, updated_at, id)')
}

// 中文注释：标签元信息和自动打标签规则集中迁移，保持既有数据库可渐进升级。
async function addTagManagementSchema(conn) {
  const addColumn = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addColumn('ALTER TABLE tags ADD COLUMN color VARCHAR(20) NULL')
  await addColumn('ALTER TABLE tags ADD COLUMN group_name VARCHAR(64) NULL')
  await addIndex('ALTER TABLE tags ADD KEY idx_tags_group_name (group_name, name)')
  await conn.query(`
    CREATE TABLE IF NOT EXISTS auto_tag_rules (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      source_type VARCHAR(20) NOT NULL DEFAULT 'all',
      match_mode VARCHAR(20) NOT NULL DEFAULT 'contains',
      pattern VARCHAR(240) NULL,
      target_tags_json LONGTEXT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      priority INT NOT NULL DEFAULT 100,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_auto_tag_rules_enabled (enabled, source_type, priority, id),
      KEY idx_auto_tag_rules_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：复习备注字段单独迁移，保证旧库升级后可直接保存卡片备注。
async function addMemoryReviewManagementSchema(conn) {
  await conn.query('ALTER TABLE memory_plans ADD COLUMN note TEXT NULL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error
  })
}

// 中文注释：配置模板中心独立迁移，旧库升级后即可复用随机、展示和导入策略。
async function addConfigTemplateCenterSchema(conn) {
  await createConfigTemplateSchema(conn)
}

// 中文注释：全局搜索使用 MySQL 全文索引做首轮命中，拼音和模糊匹配在业务层小范围补偿。
async function addSearchFulltextSchema(conn) {
  const addColumn = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  const addFulltext = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addColumn('ALTER TABLE generation_history ADD COLUMN source_label VARCHAR(120) NULL')
  await addColumn('ALTER TABLE generation_history ADD COLUMN result_name VARCHAR(160) NULL')
  await addColumn('ALTER TABLE generation_history ADD COLUMN result_set TINYINT(1) NOT NULL DEFAULT 0')
  await addColumn('ALTER TABLE generation_history ADD COLUMN result_payload LONGTEXT NULL')
  await addFulltext('ALTER TABLE material_items ADD FULLTEXT KEY ftx_material_global_search (title, value, tags_json, note)')
  await addFulltext('ALTER TABLE quote_items ADD FULLTEXT KEY ftx_quote_global_search (value, tags_json)')
  await addFulltext('ALTER TABLE generation_history ADD FULLTEXT KEY ftx_history_global_search (result_name, source_label, result, rule_snapshot)')
}

async function addBackgroundAssetSoftDeleteSchema(conn) {
  const addColumn = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  }

  await addColumn('ALTER TABLE background_assets ADD COLUMN deleted_at TIMESTAMP NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN deleted_by VARCHAR(120) NULL')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_deleted (deleted_at, updated_at)')
}

// 中文注释：背景图片可以认领点击特效编排里的某一拍——effect_beat 记第几拍（1 起算，
// NULL 表示不参与），effect_scene 可选地覆盖该拍原本的分镜。绑定跟着资产走，
// 图片进回收站时绑定自然一起失效，不需要额外的清理任务。
async function addBackgroundEffectBindingSchema(conn) {
  // 中文注释：与 restoreSqliteInlineIndexes 同理——从旧版本一路升级的库在本迁移时点
  // 可能还没有 background_assets（例如仅含 v27 核心形状），缺表时跳过即可，
  // 建表路径随后会带上这两列。SQLite 缺表错误无 MySQL 码映射，按报错文案识别。
  const alterTable = async (sql, duplicateCode) => {
    await conn.query(sql).catch((error) => {
      if (error?.code === duplicateCode) return
      const message = `${error?.message ?? ''}`
      if (error?.code === 'ER_NO_SUCH_TABLE' || /no such table/i.test(message)) return
      throw error
    })
  }

  await alterTable('ALTER TABLE background_assets ADD COLUMN effect_beat INT UNSIGNED NULL', 'ER_DUP_FIELDNAME')
  await alterTable('ALTER TABLE background_assets ADD COLUMN effect_scene VARCHAR(32) NULL', 'ER_DUP_FIELDNAME')
  // 取某一拍的候选图是热路径（每次点击特效都要查），按拍号加权排序建索引。
  await alterTable(
    'ALTER TABLE background_assets ADD KEY idx_background_assets_effect_beat (effect_beat, deleted_at, weight, id)',
    'ER_DUP_KEYNAME',
  )
}

// 中文注释：素材库大类只维护上层整理关系，不改变素材库和素材本身的归属。
async function addMaterialCategorySchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_categories (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_material_category_name (name),
      KEY idx_material_categories_sort (sort_order, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query('ALTER TABLE material_groups ADD COLUMN category_id BIGINT UNSIGNED NULL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error
  })
  await conn.query('ALTER TABLE material_groups ADD COLUMN sort_order INT NOT NULL DEFAULT 0').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error
  })
  await conn.query('ALTER TABLE material_groups ADD KEY idx_material_groups_category (category_id, sort_order, id)').catch((error) => {
    if (error?.code !== 'ER_DUP_KEYNAME') throw error
  })
  if (conn.driver !== 'sqlite') {
    await conn.query(`
      ALTER TABLE material_groups
      ADD CONSTRAINT fk_material_groups_category
      FOREIGN KEY (category_id) REFERENCES material_categories(id) ON DELETE SET NULL
    `).catch((error) => {
      if (!['ER_FK_DUP_NAME', 'ER_DUP_KEYNAME'].includes(error?.code)) throw error
    })
  }
}

// 中文注释：v1-v29 已发布，禁止改写其名称、指纹或实现；历史修正必须追加新版本。
// 中文注释：生成范围属于可迁移设置，旧库必须补齐预设快照字段。
async function addGenerationSourceScopeSchema(conn) {
  await conn.query('ALTER TABLE generation_presets ADD COLUMN source_scope_json TEXT NULL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error
  })
}

// 中文注释：只升级素材库显示配置；素材正文保持原样，由新版渲染器兼容历史 Markdown/公式。
async function upgradeMaterialRichContentDisplayConfig(conn) {
  const [rows] = await conn.query('SELECT id, display_config_json FROM material_groups')
  for (const row of rows) {
    let source = {}
    try {
      const parsed = JSON.parse(row.display_config_json || '{}')
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) source = parsed
    } catch {
      source = {}
    }
    if (Number(source.version ?? 0) >= 5) continue
    const markdown = source.markdown && typeof source.markdown === 'object' && !Array.isArray(source.markdown)
      ? source.markdown
      : {}
    const configuredLimit = Number(markdown.maxRenderChars)
    const maxRenderChars = !Number.isFinite(configuredLimit) || configuredLimit === 30_000
      ? 500_000
      : Math.max(1_000, Math.min(2_000_000, Math.floor(configuredLimit)))
    await conn.execute('UPDATE material_groups SET display_config_json = ? WHERE id = ?', [
      JSON.stringify({ ...source, version: 5, markdown: { ...markdown, maxRenderChars } }),
      row.id,
    ])
  }
}

// 中文注释：分类树只新增父级关系，现有分类全部保留为根节点；旧迁移保持冻结不做原地修改。
async function addMaterialCategoryHierarchySchema(conn) {
  if (conn.driver === 'sqlite') {
    // SQLite 把表级 UNIQUE 生成为不可删除的自动索引，因此需无损重建分类表。
    const [tableRows] = await conn.query("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'material_categories'")
    if (!tableRows.length) {
      await conn.query(`
        CREATE TABLE material_categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          parent_id INTEGER NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (parent_id) REFERENCES material_categories(id) ON DELETE RESTRICT
        )
      `)
      await conn.query('CREATE INDEX IF NOT EXISTS idx_material_categories_sort ON material_categories (sort_order, id)')
      await conn.query('CREATE INDEX IF NOT EXISTS idx_material_categories_parent ON material_categories (parent_id, sort_order, id)')
      return
    }
    await conn.query('PRAGMA defer_foreign_keys = ON')
    await conn.query('PRAGMA legacy_alter_table = ON')
    try {
      await conn.query('ALTER TABLE material_categories RENAME TO material_categories_v30')
      await conn.query(`
        CREATE TABLE material_categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          parent_id INTEGER NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (parent_id) REFERENCES material_categories(id) ON DELETE RESTRICT
        )
      `)
      await conn.query(`
        INSERT INTO material_categories (id, name, parent_id, sort_order, created_at, updated_at)
        SELECT id, name, NULL, sort_order, created_at, updated_at FROM material_categories_v30
      `)
      // SQLite 会在重命名父表时同步改写素材库外键；恢复其目标后再删除旧表。
      const [schemaVersionRows] = await conn.query('PRAGMA schema_version')
      const schemaVersion = Number(schemaVersionRows[0]?.schema_version ?? 0)
      await conn.query('PRAGMA writable_schema = ON')
      await conn.query(`
        UPDATE sqlite_schema
        SET sql = REPLACE(sql, 'material_categories_v30', 'material_categories')
        WHERE type = 'table' AND name <> 'material_categories_v30' AND sql LIKE '%material_categories_v30%'
      `)
      await conn.query('PRAGMA writable_schema = OFF')
      await conn.query(`PRAGMA schema_version = ${schemaVersion + 1}`)
      await conn.query('DROP TABLE material_categories_v30')
      await conn.query('CREATE INDEX IF NOT EXISTS idx_material_categories_sort ON material_categories (sort_order, id)')
      await conn.query('CREATE INDEX IF NOT EXISTS idx_material_categories_parent ON material_categories (parent_id, sort_order, id)')
    } finally {
      await conn.query('PRAGMA legacy_alter_table = OFF')
    }
    return
  }

  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_categories (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      parent_id BIGINT UNSIGNED NULL,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_material_categories_sort (sort_order, id),
      KEY idx_material_categories_parent (parent_id, sort_order, id),
      CONSTRAINT fk_material_categories_parent FOREIGN KEY (parent_id) REFERENCES material_categories(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query('ALTER TABLE material_categories ADD COLUMN parent_id BIGINT UNSIGNED NULL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME') throw error
  })
  await conn.query('ALTER TABLE material_categories DROP INDEX uniq_material_category_name').catch((error) => {
    if (!['ER_CANT_DROP_FIELD_OR_KEY', 'ER_KEY_DOES_NOT_EXITS'].includes(error?.code)) throw error
  })
  await conn.query('ALTER TABLE material_categories ADD KEY idx_material_categories_parent (parent_id, sort_order, id)').catch((error) => {
    if (error?.code !== 'ER_DUP_KEYNAME') throw error
  })
  await conn.query(`
    ALTER TABLE material_categories
    ADD CONSTRAINT fk_material_categories_parent
    FOREIGN KEY (parent_id) REFERENCES material_categories(id) ON DELETE RESTRICT
  `).catch((error) => {
    if (!['ER_FK_DUP_NAME', 'ER_DUP_KEYNAME'].includes(error?.code)) throw error
  })
}

async function addMaterialCategorySiblingUniqueAndGraphLease(conn) {
  const ignore = (codes) => (error) => {
    if (!codes.includes(error?.code) && !/duplicate column|duplicate key/i.test(`${error?.message ?? ''}`)) throw error
  }
  if (conn.driver === 'mysql') {
    await conn.query(`
      ALTER TABLE material_categories
      ADD COLUMN parent_key BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(parent_id, 0)) STORED
    `).catch(ignore(['ER_DUP_FIELDNAME']))
    const [duplicates] = await conn.query(`
      SELECT 1 AS found
      FROM material_categories
      GROUP BY IFNULL(parent_id, 0), name
      HAVING COUNT(*) > 1
      LIMIT 1
    `)
    if (!duplicates.length) {
      await conn.query(`
        ALTER TABLE material_categories
        ADD UNIQUE KEY uniq_material_category_sibling (parent_key, name)
      `).catch(ignore(['ER_DUP_KEYNAME']))
    } else {
      console.warn('[schema] 同级分类存在重名，跳过唯一约束')
    }
    await conn.query('ALTER TABLE graph_projection_outbox ADD COLUMN owner_token VARCHAR(80) NULL').catch(ignore(['ER_DUP_FIELDNAME']))
    await conn.query('ALTER TABLE graph_projection_outbox ADD COLUMN claim_revision BIGINT UNSIGNED NULL').catch(ignore(['ER_DUP_FIELDNAME']))
    return
  }
  await conn.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_material_category_sibling
    ON material_categories (IFNULL(parent_id, 0), name)
  `).catch((error) => {
    console.warn(`[schema] 无法为桌面库补齐同级分类唯一索引：${error?.message ?? error}`)
  })
}

async function repairCategorySiblingUnique(conn) {
  const [rows] = await conn.query('SELECT id, name, parent_id FROM material_categories ORDER BY id ASC')
  const seen = new Set()
  for (const row of rows) {
    const parentKey = Number(row.parent_id) || 0
    const original = `${row.name ?? ''}`
    let name = original
    let key = `${parentKey}\0${name}`
    if (!seen.has(key)) {
      seen.add(key)
      continue
    }
    let suffix = 2
    while (seen.has(key)) {
      const marker = ` (${suffix})`
      name = `${original.slice(0, Math.max(0, 120 - marker.length))}${marker}`
      key = `${parentKey}\0${name}`
      suffix += 1
      if (suffix > 10000) throw new Error(`同级分类「${original}」无法自动改名`)
    }
    await conn.execute('UPDATE material_categories SET name = ? WHERE id = ?', [name, row.id])
    seen.add(key)
  }
  if (conn.driver === 'mysql') {
    await conn.query(`
      ALTER TABLE material_categories
      ADD COLUMN parent_key BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(parent_id, 0)) STORED
    `).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column/i.test(`${error?.message ?? ''}`)) throw error
    })
    await conn.query(`
      ALTER TABLE material_categories
      ADD UNIQUE KEY uniq_material_category_sibling (parent_key, name)
    `).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
    return
  }
  await conn.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_material_category_sibling
    ON material_categories (IFNULL(parent_id, 0), name)
  `)
}

// 每个已发布版本独立冻结依赖；追加新迁移不得改变旧版本的依赖集合与实现哈希。
const EMPTY_MIGRATION_DEPENDENCIES = Object.freeze([])
const BASELINE_MIGRATION_DEPENDENCIES = Object.freeze([
  MEMORY_ALGORITHM_VERSION,
  createRandomStatsSchema,
  createMutationRequestSchema,
  createConfigTemplateSchema,
  createFormalTagSchema,
])
const IMPORT_SCHEMA_MIGRATION_DEPENDENCIES = Object.freeze([
  createSchema,
  ...BASELINE_MIGRATION_DEPENDENCIES,
])
const TAG_REBUILD_MIGRATION_DEPENDENCIES = Object.freeze([
  rebuildTagIndex,
  syncMaterialGroupTagsForMigration,
  syncQuoteGroupTagsForMigration,
  syncItemTagsForMigration,
  normalizeTagsForMigration,
  extractTagsForMigration,
  tagIdForMigration,
  parseJsonStringArray,
])
const SCHEMA_MIGRATION_IMPLEMENTATION_DEPENDENCIES = Object.freeze({
  1: BASELINE_MIGRATION_DEPENDENCIES,
  3: Object.freeze([createFormalTagSchema]),
  7: IMPORT_SCHEMA_MIGRATION_DEPENDENCIES,
  8: IMPORT_SCHEMA_MIGRATION_DEPENDENCIES,
  10: TAG_REBUILD_MIGRATION_DEPENDENCIES,
  14: Object.freeze([addBackgroundAssetSoftDeleteSchema]),
  22: Object.freeze([createConfigTemplateSchema]),
  29: Object.freeze([REPAIR_DUPLICATE_MEMORY_REVIEWS_SQL]),
  59: Object.freeze([insertMaterialSourceArtifact]),
  81: Object.freeze([prepareCompetitionTrend, rebuildCompetitionTrends]),
  87: Object.freeze([repairSqliteMaterialGroupNames]),
  93: Object.freeze([installMaterialWriteTriggers]),
})

// 中文注释：SQLite 方言翻译此前把建表内联 KEY 全部剥除，桌面默认形态长期缺失这批索引
// （20k 素材候选窗实测 2468ms→18ms，137 倍差距；外键列无索引还使删除触发子表全扫）。
// 翻译层已改为收集转换（db/sqlite.mjs createTableSql），本迁移为已有库补齐同一清单：
// MySQL 端这些索引已随建表存在，吞掉 ER_DUP_KEYNAME 即为幂等；SQLite 端经 alterIndexSql
// 翻成 CREATE INDEX IF NOT EXISTS。清单与各 CREATE TABLE 的内联 KEY 一一对应（FULLTEXT 除外）。
// 另：三个"伪全文索引"（v23 在 SQLite 被翻成复制全文的 B-tree）查询用不上、写放大严重，
// 仅在 SQLite 端删除——MySQL 端它们是真全文索引，必须保留。
async function restoreSqliteInlineIndexes(conn) {
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      if (error?.code === 'ER_DUP_KEYNAME') return
      // 中文注释：从旧版本一路升级的库在本迁移时点可能还没有全部表/列（如仅含 v27 核心形状）；
      // 索引仅是优化项——缺失的表列随后由建表翻译层或 ensure 路径连同内联 KEY 补齐，跳过等效。
      // SQLite 缺表/缺列错误无 MySQL 码映射，按报错文案识别。
      const message = `${error?.message ?? ''}`
      if (error?.code === 'ER_NO_SUCH_TABLE' || /no such table/i.test(message)) return
      if (error?.code === 'ER_BAD_FIELD_ERROR' || /no such column/i.test(message)) return
      throw error
    })
  }

  await addIndex('ALTER TABLE mutation_requests ADD KEY idx_mutation_requests_created (created_at)')
  await addIndex('ALTER TABLE tags ADD KEY idx_tags_group_name (group_name, name)')
  await addIndex('ALTER TABLE item_tags ADD KEY idx_item_tags_tag_id (tag_id)')
  await addIndex('ALTER TABLE item_tags ADD KEY idx_item_tags_target (target_type, item_id)')
  await addIndex('ALTER TABLE auto_tag_rules ADD KEY idx_auto_tag_rules_enabled (enabled, source_type, priority, id)')
  await addIndex('ALTER TABLE auto_tag_rules ADD KEY idx_auto_tag_rules_name (name)')
  await addIndex('ALTER TABLE config_templates ADD KEY idx_config_templates_type_updated (template_type, updated_at)')
  await addIndex('ALTER TABLE config_templates ADD KEY idx_config_templates_source_group (source_group_id)')
  await addIndex('ALTER TABLE material_categories ADD KEY idx_material_categories_sort (sort_order, id)')
  await addIndex('ALTER TABLE material_categories ADD KEY idx_material_categories_parent (parent_id, sort_order, id)')
  await addIndex('ALTER TABLE material_groups ADD KEY idx_material_groups_archived (archived, id)')
  await addIndex('ALTER TABLE material_groups ADD KEY idx_material_groups_category (category_id, sort_order, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_group_id (group_id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_type (item_type)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_content_hash (content_hash)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_import_session (import_session_id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_favorite (favorite, updated_at, id)')
  await addIndex('ALTER TABLE material_items ADD KEY idx_material_items_pinned (pinned, updated_at, id)')
  await addIndex('ALTER TABLE display_observations ADD KEY idx_display_observations_event_type (event_type)')
  await addIndex('ALTER TABLE display_observations ADD KEY idx_display_observations_created_at (created_at)')
  await addIndex('ALTER TABLE material_assets ADD KEY idx_material_assets_item_id (item_id)')
  await addIndex('ALTER TABLE material_assets ADD KEY idx_material_assets_content_hash (content_hash)')
  await addIndex('ALTER TABLE material_assets ADD KEY idx_material_assets_thumbnail_path (thumbnail_path(191))')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_enabled (enabled, weight, updated_at)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_content_hash (content_hash)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_deleted (deleted_at, updated_at)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_thumbnail_path (thumbnail_path(191))')
  await addIndex('ALTER TABLE import_sessions ADD KEY idx_import_sessions_status (status)')
  await addIndex('ALTER TABLE import_sessions ADD KEY idx_import_sessions_queue (status, priority, updated_at)')
  await addIndex('ALTER TABLE import_sessions ADD KEY idx_import_sessions_target_group (target_group_id)')
  await addIndex('ALTER TABLE import_sessions ADD KEY idx_import_sessions_created_at (created_at)')
  await addIndex('ALTER TABLE import_items ADD KEY idx_import_items_session_status (session_id, status)')
  await addIndex('ALTER TABLE import_items ADD KEY idx_import_items_material (material_item_id)')
  await addIndex('ALTER TABLE import_item_assets ADD KEY idx_import_item_assets_item (item_id)')
  await addIndex('ALTER TABLE import_item_assets ADD KEY idx_import_item_assets_hash (content_hash)')
  await addIndex('ALTER TABLE import_audit_logs ADD KEY idx_import_audit_session (session_id)')
  await addIndex('ALTER TABLE import_audit_logs ADD KEY idx_import_audit_created_at (created_at)')
  await addIndex('ALTER TABLE generation_history ADD KEY idx_generation_history_created_at (created_at)')
  await addIndex('ALTER TABLE generation_history ADD KEY idx_generation_history_group_id (group_id)')
  await addIndex('ALTER TABLE generation_history_assets ADD KEY idx_generation_history_assets_history_id (history_id)')
  await addIndex('ALTER TABLE generation_history_assets ADD KEY idx_generation_history_assets_file_path (file_path(191))')
  await addIndex('ALTER TABLE generation_history_assets ADD KEY idx_generation_history_assets_thumbnail_path (thumbnail_path(191))')
  await addIndex('ALTER TABLE quote_items ADD KEY idx_quote_items_group_id (group_id)')
  await addIndex('ALTER TABLE memory_reviews ADD KEY idx_memory_reviews_due (status, due_at)')
  await addIndex('ALTER TABLE memory_reviews ADD KEY idx_memory_reviews_history (history_id)')
  await addIndex('ALTER TABLE memory_review_logs ADD KEY idx_memory_logs_plan (plan_id, reviewed_at)')
  await addIndex('ALTER TABLE operation_journal ADD KEY idx_operation_status (status, created_at)')
  await addIndex('ALTER TABLE operation_journal ADD KEY idx_operation_action (action, created_at)')
  await addIndex('ALTER TABLE data_versions ADD KEY idx_data_versions_target (target_type, target_id, created_at)')
  await addIndex('ALTER TABLE data_versions ADD KEY idx_data_versions_operation (operation_key)')
  await addIndex('ALTER TABLE media_consistency_reports ADD KEY idx_media_reports_created_at (created_at)')
  await addIndex('ALTER TABLE random_item_stats ADD KEY idx_random_item_stats_group (group_id)')
  await addIndex('ALTER TABLE random_item_stats ADD KEY idx_random_item_stats_unique_key (unique_key)')
  await addIndex('ALTER TABLE random_item_stats ADD KEY idx_random_item_stats_last_hit (last_hit_history_id)')

  if (conn.driver === 'sqlite') {
    await conn.query('DROP INDEX IF EXISTS ftx_material_global_search')
    await conn.query('DROP INDEX IF EXISTS ftx_quote_global_search')
    await conn.query('DROP INDEX IF EXISTS ftx_history_global_search')
  }
}

async function addGovernanceRetentionIndexes(conn) {
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      const message = `${error?.message ?? ''}`
      if (error?.code === 'ER_DUP_KEYNAME' || error?.code === 'ER_NO_SUCH_TABLE' || /no such table/i.test(message)) return
      throw error
    })
  }
  await addIndex('ALTER TABLE operation_journal ADD KEY idx_operation_created (created_at, id)')
  await addIndex('ALTER TABLE data_versions ADD KEY idx_data_versions_created (created_at, id)')
}

async function createSqliteFullTextSearch(conn) {
  if (conn.driver !== 'sqlite') return
  const definitions = [
    {
      source: 'material_items',
      fts: 'material_items_fts',
      columns: ['title', 'value', 'tags_json', 'note'],
    },
    {
      source: 'quote_items',
      fts: 'quote_items_fts',
      columns: ['value', 'tags_json'],
    },
    {
      source: 'generation_history',
      fts: 'generation_history_fts',
      columns: ['result_name', 'source_label', 'result', 'rule_snapshot'],
    },
  ]
  for (const definition of definitions) {
    const [tables] = await conn.query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
      [definition.source],
    )
    if (!tables.length) continue
    const columns = definition.columns.join(', ')
    const newColumns = definition.columns.map((column) => `new.${column}`).join(', ')
    const oldColumns = definition.columns.map((column) => `old.${column}`).join(', ')
    await conn.query(
      `CREATE VIRTUAL TABLE IF NOT EXISTS ${definition.fts}
       USING fts5(${columns}, content='${definition.source}', content_rowid='id', tokenize='trigram case_sensitive 0')`,
    )
    await conn.query(
      `CREATE TRIGGER IF NOT EXISTS ${definition.fts}_insert AFTER INSERT ON ${definition.source} BEGIN
         INSERT INTO ${definition.fts}(rowid, ${columns}) VALUES (new.id, ${newColumns});
       END`,
    )
    await conn.query(
      `CREATE TRIGGER IF NOT EXISTS ${definition.fts}_delete AFTER DELETE ON ${definition.source} BEGIN
         INSERT INTO ${definition.fts}(${definition.fts}, rowid, ${columns}) VALUES ('delete', old.id, ${oldColumns});
       END`,
    )
    await conn.query(
      `CREATE TRIGGER IF NOT EXISTS ${definition.fts}_update AFTER UPDATE ON ${definition.source} BEGIN
         INSERT INTO ${definition.fts}(${definition.fts}, rowid, ${columns}) VALUES ('delete', old.id, ${oldColumns});
         INSERT INTO ${definition.fts}(rowid, ${columns}) VALUES (new.id, ${newColumns});
       END`,
    )
    await conn.query(`INSERT INTO ${definition.fts}(${definition.fts}) VALUES ('rebuild')`)
  }
}

// 中文注释：任务配置、租约、重试游标与运行流水统一落库，服务进程重启后可继续调度。
async function createAutomationSchedulerSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS automation_tasks (
      kind VARCHAR(40) NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 0,
      interval_minutes INT UNSIGNED NOT NULL DEFAULT 1440,
      max_retries INT UNSIGNED NOT NULL DEFAULT 3,
      next_run_at TIMESTAMP NULL,
      next_retry_at TIMESTAMP NULL,
      last_run_at TIMESTAMP NULL,
      last_status VARCHAR(20) NOT NULL DEFAULT 'idle',
      last_message VARCHAR(500) NOT NULL DEFAULT '',
      retry_count INT UNSIGNED NOT NULL DEFAULT 0,
      locked_by VARCHAR(120) NULL,
      locked_at TIMESTAMP NULL,
      queued_trigger VARCHAR(20) NULL,
      pending_event TINYINT(1) NOT NULL DEFAULT 0,
      last_event_id BIGINT UNSIGNED NULL,
      config_json LONGTEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (kind),
      KEY idx_automation_tasks_due (enabled, next_run_at),
      KEY idx_automation_tasks_retry (enabled, next_retry_at),
      KEY idx_automation_tasks_lock (last_status, locked_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS automation_run_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      task_kind VARCHAR(40) NOT NULL,
      trigger_source VARCHAR(20) NOT NULL,
      attempt INT UNSIGNED NOT NULL DEFAULT 1,
      status VARCHAR(20) NOT NULL,
      started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TIMESTAMP NULL,
      message VARCHAR(1000) NOT NULL DEFAULT '',
      details_json LONGTEXT NULL,
      PRIMARY KEY (id),
      KEY idx_automation_runs_task (task_kind, started_at),
      KEY idx_automation_runs_status (status, started_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS automation_import_files (
      file_key CHAR(64) NOT NULL,
      task_kind VARCHAR(40) NOT NULL,
      file_path VARCHAR(1000) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      modified_at VARCHAR(40) NULL,
      status VARCHAR(20) NOT NULL,
      message VARCHAR(500) NOT NULL DEFAULT '',
      imported_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (file_key),
      KEY idx_automation_import_status (task_kind, status, updated_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：Web Push 订阅是设备级运行数据，不写入应用设置，也不随业务备份跨设备复制。
async function createMemoryPushSubscriptionSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_push_subscriptions (
      endpoint_hash CHAR(64) NOT NULL,
      endpoint LONGTEXT NOT NULL,
      p256dh VARCHAR(512) NOT NULL,
      auth_secret VARCHAR(512) NOT NULL,
      expiration_time VARCHAR(40) NULL,
      user_agent VARCHAR(500) NOT NULL DEFAULT '',
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      failure_count INT UNSIGNED NOT NULL DEFAULT 0,
      last_delivery_key VARCHAR(160) NULL,
      last_success_at TIMESTAMP NULL,
      last_error VARCHAR(500) NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (endpoint_hash),
      KEY idx_memory_push_enabled (enabled, updated_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

async function addMemoryPushSubscriptionTimeZone(conn) {
  await conn.query("ALTER TABLE memory_push_subscriptions ADD COLUMN time_zone VARCHAR(100) NOT NULL DEFAULT ''")
}

// 中文注释：Webhook 事件与每次网络尝试分表持久化，支持进程重启恢复、退避和死信审计。
async function createWebhookDeliverySchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      event_id CHAR(36) NOT NULL,
      event_name VARCHAR(80) NOT NULL,
      target_url VARCHAR(2048) NOT NULL,
      body_json LONGTEXT NOT NULL,
      signature_version VARCHAR(20) NOT NULL,
      signature VARCHAR(160) NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
      max_attempts INT UNSIGNED NOT NULL DEFAULT 8,
      next_attempt_at TIMESTAMP NULL,
      locked_by VARCHAR(120) NULL,
      locked_at TIMESTAMP NULL,
      last_http_status INT NULL,
      last_error VARCHAR(2000) NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      delivered_at TIMESTAMP NULL,
      dead_lettered_at TIMESTAMP NULL,
      PRIMARY KEY (event_id),
      KEY idx_webhook_deliveries_queue (status, next_attempt_at, created_at),
      KEY idx_webhook_deliveries_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS webhook_delivery_attempts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_id CHAR(36) NOT NULL,
      attempt_number INT UNSIGNED NOT NULL,
      outcome VARCHAR(20) NOT NULL,
      http_status INT NULL,
      duration_ms INT UNSIGNED NULL,
      error_message VARCHAR(2000) NOT NULL DEFAULT '',
      started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TIMESTAMP NULL,
      next_attempt_at TIMESTAMP NULL,
      PRIMARY KEY (id),
      KEY idx_webhook_attempts_event (event_id, id),
      KEY idx_webhook_attempts_outcome (outcome, started_at),
      CONSTRAINT fk_webhook_attempts_delivery
        FOREIGN KEY (event_id)
        REFERENCES webhook_deliveries(event_id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：字段定义属于素材库、字段值属于素材；JSON 双层模型避免公共产品为每个业务字段动态改表。
async function createMaterialCustomFieldSchema(conn) {
  await conn.query('ALTER TABLE material_groups ADD COLUMN field_schema_json LONGTEXT NULL')
  await conn.query('ALTER TABLE material_items ADD COLUMN custom_fields_json LONGTEXT NULL')
}

// 中文注释：不完整旧库也应能记录 v39；存在的表补列，缺失表留给后续完整建库路径处理。
async function createMaterialCustomFieldSchemaCompatibility(conn) {
  const addColumn = async (table, column) => {
    await conn.query(`ALTER TABLE ${table} ADD COLUMN ${column} LONGTEXT NULL`).catch((error) => {
      const message = `${error?.message ?? ''}`
      if (error?.code === 'ER_DUP_FIELDNAME' || /duplicate column/i.test(message)) return
      if (error?.code === 'ER_NO_SUCH_TABLE' || /no such table|doesn't exist/i.test(message)) return
      throw error
    })
  }
  await addColumn('material_groups', 'field_schema_json')
  await addColumn('material_items', 'custom_fields_json')
}

// 中文注释：离线写入使用实体 revision 做乐观锁；独立列避免依赖数据库时间精度或客户端时钟。
async function addOfflineEntityRevisions(conn) {
  await conn.query('ALTER TABLE material_items ADD COLUMN revision BIGINT UNSIGNED NOT NULL DEFAULT 1')
  await conn.query('ALTER TABLE quote_items ADD COLUMN revision BIGINT UNSIGNED NOT NULL DEFAULT 1')
  await conn.query('ALTER TABLE generation_history ADD COLUMN revision BIGINT UNSIGNED NOT NULL DEFAULT 1')
}

// 中文注释：保留已发布 v37 的原始实现；仅为不完整旧库或部分执行后的恢复路径提供幂等兼容。
async function addOfflineEntityRevisionsCompatibility(conn) {
  const addColumn = async (table) => {
    await conn.query(`ALTER TABLE ${table} ADD COLUMN revision BIGINT UNSIGNED NOT NULL DEFAULT 1`).catch((error) => {
      const message = `${error?.message ?? ''}`
      if (error?.code === 'ER_DUP_FIELDNAME' || /duplicate column/i.test(message)) return
      if (error?.code === 'ER_NO_SUCH_TABLE' || /no such table|doesn't exist/i.test(message)) return
      throw error
    })
  }
  await addColumn('material_items')
  await addColumn('quote_items')
  await addColumn('generation_history')
}

// 中文注释：智能集合只持久化规则，不复制素材；规则查询始终作用于当前素材和随机/复习统计。
async function createSmartViewSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS smart_views (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      description VARCHAR(500) NULL,
      rule_json LONGTEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_smart_views_name (name),
      KEY idx_smart_views_updated (updated_at, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：对象版本使用 target_key 兼容字符串主键，来源设备与对象名称用于审计和检索。
async function addFullObjectVersionMetadata(conn) {
  await conn.query('ALTER TABLE data_versions ADD COLUMN target_key VARCHAR(160) NULL')
  await conn.query('ALTER TABLE data_versions ADD COLUMN target_label VARCHAR(160) NULL')
  await conn.query('ALTER TABLE data_versions ADD COLUMN source_device VARCHAR(500) NULL')
  await conn.query('UPDATE data_versions SET target_key = CAST(target_id AS CHAR) WHERE target_key IS NULL')
  await conn.query('ALTER TABLE data_versions ADD KEY idx_data_versions_key (target_type, target_key, created_at)')
}

// 中文注释：v40 的兼容路径允许精简旧库缺少版本表，并能继续完成曾被中断的部分列升级。
async function addFullObjectVersionMetadataCompatibility(conn) {
  const optionalQuery = async (sql) => {
    await conn.query(sql).catch((error) => {
      const message = `${error?.message ?? ''}`
      if (['ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME'].includes(error?.code) || /duplicate column|already exists/i.test(message)) return
      if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error?.code) || /no such table|no such column|doesn't exist/i.test(message)) return
      throw error
    })
  }
  await optionalQuery('ALTER TABLE data_versions ADD COLUMN target_key VARCHAR(160) NULL')
  await optionalQuery('ALTER TABLE data_versions ADD COLUMN target_label VARCHAR(160) NULL')
  await optionalQuery('ALTER TABLE data_versions ADD COLUMN source_device VARCHAR(500) NULL')
  await optionalQuery('UPDATE data_versions SET target_key = CAST(target_id AS CHAR) WHERE target_key IS NULL')
  await optionalQuery('ALTER TABLE data_versions ADD KEY idx_data_versions_key (target_type, target_key, created_at)')
}

// 中文注释：阅读状态与标注独立于素材正文，既能跨设备恢复位置，也不会让频繁进度写入制造素材版本。
async function createMaterialReadingSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_reading_states (
      item_id BIGINT UNSIGNED NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'unread',
      progress DOUBLE NOT NULL DEFAULT 0,
      position_offset BIGINT UNSIGNED NOT NULL DEFAULT 0,
      position_label VARCHAR(200) NULL,
      summary LONGTEXT NULL,
      review_questions_json LONGTEXT NULL,
      insights_hash CHAR(64) NULL,
      last_read_at TIMESTAMP NULL,
      completed_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (item_id),
      KEY idx_material_reading_status (status, last_read_at, item_id),
      CONSTRAINT fk_material_reading_item
        FOREIGN KEY (item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_reading_annotations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      item_id BIGINT UNSIGNED NOT NULL,
      annotation_type VARCHAR(20) NOT NULL,
      start_offset BIGINT UNSIGNED NOT NULL DEFAULT 0,
      end_offset BIGINT UNSIGNED NOT NULL DEFAULT 0,
      excerpt LONGTEXT NULL,
      note TEXT NULL,
      color VARCHAR(20) NULL,
      created_material_item_id BIGINT UNSIGNED NULL,
      created_history_id BIGINT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_reading_annotations_item (item_id, start_offset, id),
      KEY idx_reading_annotations_material (created_material_item_id),
      KEY idx_reading_annotations_history (created_history_id),
      CONSTRAINT fk_reading_annotation_item
        FOREIGN KEY (item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：学习会话保存可恢复流程，学习记录保存可分析行为；两者只引用来源 ID，不复制素材正文。
async function createLearningWorkspaceSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS learning_sessions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      method_id VARCHAR(80) NOT NULL,
      method_version INT UNSIGNED NOT NULL DEFAULT 1,
      source_type VARCHAR(20) NOT NULL DEFAULT 'manual',
      source_id BIGINT UNSIGNED NULL,
      source_title VARCHAR(240) NOT NULL,
      goal VARCHAR(20) NOT NULL DEFAULT 'understand',
      duration_minutes INT UNSIGNED NOT NULL DEFAULT 15,
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      current_step INT UNSIGNED NOT NULL DEFAULT 0,
      steps_json LONGTEXT NOT NULL,
      started_at TIMESTAMP NULL,
      completed_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_learning_sessions_status (status, updated_at, id),
      KEY idx_learning_sessions_source (source_type, source_id, updated_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS learning_attempts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      session_id BIGINT UNSIGNED NOT NULL,
      step_key VARCHAR(64) NOT NULL,
      action_type VARCHAR(20) NOT NULL,
      object_type VARCHAR(20) NOT NULL DEFAULT 'manual',
      object_id BIGINT UNSIGNED NULL,
      response_text LONGTEXT NULL,
      score DOUBLE NULL,
      confidence TINYINT UNSIGNED NULL,
      used_hint TINYINT(1) NOT NULL DEFAULT 0,
      error_type VARCHAR(32) NULL,
      duration_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
      feedback_json LONGTEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_learning_attempts_session (session_id, id),
      KEY idx_learning_attempts_error (error_type, created_at),
      KEY idx_learning_attempts_object (object_type, object_id, created_at),
      CONSTRAINT fk_learning_attempt_session
        FOREIGN KEY (session_id)
        REFERENCES learning_sessions(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：复习计划直接挂在已完成会话上，避免复制学习内容，并用后继会话标记完成状态。
async function addAdaptiveLearningReviewSchedule(conn) {
  await conn.query('ALTER TABLE learning_sessions ADD COLUMN next_review_at DATETIME NULL')
  await conn.query('ALTER TABLE learning_sessions ADD COLUMN review_interval_days INT UNSIGNED NULL')
  await conn.query('ALTER TABLE learning_sessions ADD COLUMN reviewed_by_session_id BIGINT UNSIGNED NULL')
  await conn.query('ALTER TABLE learning_sessions ADD KEY idx_learning_sessions_review (status, next_review_at, reviewed_by_session_id)')
}

// 中文注释：跨设备反馈只保存结构化信号，不复制素材正文、生成正文、文件路径或凭据。
async function createFeedbackPersistenceSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS feedback_preferences (
      id TINYINT UNSIGNED NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      prompt_after_generation TINYINT(1) NOT NULL DEFAULT 1,
      capture_system_notices TINYINT(1) NOT NULL DEFAULT 1,
      retention_days INT UNSIGNED NOT NULL DEFAULT 180,
      events_cleared_at DATETIME(3) NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS feedback_events (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_uid VARCHAR(120) NOT NULL,
      context VARCHAR(20) NOT NULL,
      phase VARCHAR(20) NOT NULL,
      source VARCHAR(20) NOT NULL,
      loop_uid VARCHAR(120) NULL,
      label VARCHAR(240) NOT NULL,
      value VARCHAR(120) NOT NULL DEFAULT '',
      reason VARCHAR(120) NULL,
      note VARCHAR(500) NULL,
      meta_json LONGTEXT NULL,
      created_at DATETIME NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uk_feedback_events_uid (event_uid),
      KEY idx_feedback_events_created (created_at, id),
      KEY idx_feedback_events_loop (loop_uid, created_at, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

async function upgradeFeedbackTrainingSystem(conn) {
  const preferenceColumns = [
    'coach_enabled TINYINT(1) NOT NULL DEFAULT 1',
    "coaching_mode VARCHAR(20) NOT NULL DEFAULT 'balanced'",
    'training_reminders TINYINT(1) NOT NULL DEFAULT 0',
    'quiet_hours_start TINYINT UNSIGNED NOT NULL DEFAULT 22',
    'quiet_hours_end TINYINT UNSIGNED NOT NULL DEFAULT 8',
    'sensitive_mode TINYINT(1) NOT NULL DEFAULT 0',
  ]
  for (const definition of preferenceColumns) {
    await conn.query(`ALTER TABLE feedback_preferences ADD COLUMN ${definition}`).catch((error) => {
      const message = `${error?.message ?? ''}`
      if (error?.code === 'ER_DUP_FIELDNAME' || /duplicate column|already exists/i.test(message)) return
      throw error
    })
  }
}

// 中文注释：已发布迁移保持不变，新反馈策略通过独立迁移增量升级。
async function addFeedbackAdaptivePolicySchema(conn) {
  const columns = [
    'adaptive_interventions_enabled TINYINT(1) NOT NULL DEFAULT 1',
    'fade_out_enabled TINYINT(1) NOT NULL DEFAULT 1',
    'research_mode_enabled TINYINT(1) NOT NULL DEFAULT 0',
  ]
  for (const definition of columns) {
    await conn.query(`ALTER TABLE feedback_preferences ADD COLUMN ${definition}`).catch((error) => {
      const message = `${error?.message ?? ''}`
      if (error?.code === 'ER_DUP_FIELDNAME' || /duplicate column|already exists/i.test(message)) return
      throw error
    })
  }
}

// 中文注释：研究设计与实验性干预必须由用户显式配置，不能借用普通提醒开关隐式授权。
async function addFeedbackResearchGovernanceSchema(conn) {
  const columns = [
    'allow_experimental_interventions TINYINT(1) NOT NULL DEFAULT 0',
    "research_design VARCHAR(30) NOT NULL DEFAULT 'off'",
  ]
  for (const definition of columns) {
    await conn.query(`ALTER TABLE feedback_preferences ADD COLUMN ${definition}`).catch((error) => {
      const message = `${error?.message ?? ''}`
      if (error?.code === 'ER_DUP_FIELDNAME' || /duplicate column|already exists/i.test(message)) return
      throw error
    })
  }
}

async function createFeedbackWatchDeviceSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS feedback_watch_devices (
      device_uid VARCHAR(120) NOT NULL,
      device_name VARCHAR(120) NOT NULL DEFAULT 'Apple Watch',
      session_uid VARCHAR(80) NOT NULL,
      token_hash CHAR(64) NOT NULL,
      issued_at DATETIME(3) NOT NULL,
      expires_at DATETIME(3) NOT NULL,
      revoked_at DATETIME(3) NULL,
      last_seen_at DATETIME(3) NULL,
      last_transport VARCHAR(20) NULL,
      last_pending_count INT UNSIGNED NOT NULL DEFAULT 0,
      last_retry_count INT UNSIGNED NOT NULL DEFAULT 0,
      oldest_pending_at DATETIME(3) NULL,
      sync_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
      PRIMARY KEY (device_uid),
      UNIQUE KEY uk_feedback_watch_session (session_uid),
      KEY idx_feedback_watch_active (revoked_at, expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：大归档先按传输 ID 暂存，最终分块到达后再在同一事务中恢复，避免产生半导入状态。
async function createFeedbackArchiveImportSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS feedback_archive_import_chunks (
      transfer_uid VARCHAR(120) NOT NULL,
      chunk_index INT UNSIGNED NOT NULL,
      import_mode VARCHAR(12) NOT NULL,
      archive_json LONGTEXT NOT NULL,
      is_final TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (transfer_uid, chunk_index),
      KEY idx_feedback_archive_chunks_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：送达账本只保存订阅哈希、闭环 ID 与技术状态，不复制反馈正文或 Push 凭据。
async function createFeedbackNotificationDeliverySchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS feedback_notification_deliveries (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      endpoint_hash CHAR(64) NOT NULL,
      delivery_key VARCHAR(255) NOT NULL,
      loop_uid VARCHAR(120) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
      last_attempt_at DATETIME NULL,
      next_attempt_at DATETIME NULL,
      delivered_at DATETIME NULL,
      last_error VARCHAR(500) NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uk_feedback_notification_delivery (endpoint_hash, delivery_key),
      KEY idx_feedback_notification_retry (status, next_attempt_at),
      KEY idx_feedback_notification_budget (endpoint_hash, delivered_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 键集分页的索引顺序与稳定 ORDER BY 元组一致，避免深页回表后再排序。
async function addCursorPaginationIndexes(conn) {
  const optionalDdl = async (sql) => conn.query(sql).catch((error) => {
    const message = `${error?.message ?? ''}`
    if (
      ['ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME', 'ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error?.code) ||
      /duplicate column|already exists|no such table|no such column/i.test(message)
    ) return
    throw error
  })
  await optionalDdl('ALTER TABLE generation_history ADD COLUMN result_length INT GENERATED ALWAYS AS (CHAR_LENGTH(result)) VIRTUAL')
  await optionalDdl("ALTER TABLE background_assets ADD COLUMN display_title VARCHAR(255) GENERATED ALWAYS AS (COALESCE(NULLIF(title, ''), file_name)) VIRTUAL")
  const indexes = [
    'ALTER TABLE material_items ADD KEY idx_material_cursor_updated (group_id, deleted_at, pinned, favorite, updated_at, id)',
    'ALTER TABLE material_items ADD KEY idx_material_cursor_created (group_id, deleted_at, pinned, favorite, created_at, id)',
    'ALTER TABLE material_items ADD KEY idx_material_cursor_weight (group_id, deleted_at, pinned, favorite, weight, updated_at, id)',
    'ALTER TABLE material_items ADD KEY idx_material_cursor_type (group_id, deleted_at, pinned, favorite, item_type, updated_at, id)',
    'ALTER TABLE material_items ADD KEY idx_material_cache_version (updated_at, id)',
    'ALTER TABLE material_groups ADD KEY idx_material_group_cache_version (updated_at, id)',
    'ALTER TABLE random_item_stats ADD KEY idx_random_stats_cache_version (updated_at, last_hit_history_id)',
    'ALTER TABLE generation_history ADD KEY idx_history_cursor_created (group_id, deleted_at, created_at, id)',
    'ALTER TABLE generation_history ADD KEY idx_history_cursor_count (group_id, deleted_at, count_requested, created_at, id)',
    'ALTER TABLE generation_history ADD KEY idx_history_cursor_length (group_id, deleted_at, result_length, created_at, id)',
    'ALTER TABLE generation_history ADD KEY idx_history_cursor_all_created (deleted_at, created_at, id)',
    'ALTER TABLE generation_history ADD KEY idx_history_cursor_all_count (deleted_at, count_requested, created_at, id)',
    'ALTER TABLE generation_history ADD KEY idx_history_cursor_all_length (deleted_at, result_length, created_at, id)',
    'ALTER TABLE generation_history ADD KEY idx_history_cursor_favorite (favorite, deleted_at, created_at, id)',
    'ALTER TABLE quote_items ADD KEY idx_quote_cursor_updated (group_id, deleted_at, updated_at, id)',
    'ALTER TABLE quote_items ADD KEY idx_quote_cursor_created (group_id, deleted_at, created_at, id)',
    'ALTER TABLE quote_items ADD KEY idx_quote_cursor_weight (group_id, deleted_at, weight, updated_at, id)',
    'ALTER TABLE quote_items ADD KEY idx_quote_cursor_pinned (group_id, deleted_at, pinned, updated_at, id)',
    'ALTER TABLE background_assets ADD KEY idx_background_cursor_updated (deleted_at, updated_at, id)',
    'ALTER TABLE background_assets ADD KEY idx_background_cursor_created (deleted_at, created_at, id)',
    'ALTER TABLE background_assets ADD KEY idx_background_cursor_weight (deleted_at, weight, updated_at, id)',
    'ALTER TABLE background_assets ADD KEY idx_background_cursor_title (deleted_at, display_title, id)',
  ]
  for (const sql of indexes) await optionalDdl(sql)
}

// 中文注释：覆盖记忆待复习排序与媒体回收引用检查，两种数据库方言共用同一迁移。
async function addHotPathPerformanceIndexes(conn) {
  const addIndex = async (sql) => {
    await conn.query(sql).catch((error) => {
      const message = `${error?.message ?? ''}`
      if (error?.code === 'ER_DUP_KEYNAME' || error?.code === 'ER_NO_SUCH_TABLE' || /no such table/i.test(message)) return
      throw error
    })
  }
  await addIndex('ALTER TABLE memory_reviews ADD KEY idx_memory_reviews_active_plan_due (status, plan_id, due_at, id)')
  await addIndex('ALTER TABLE memory_plans ADD KEY idx_memory_plans_enabled_lapse (enabled, lapse_count, id)')
  await addIndex('ALTER TABLE material_assets ADD KEY idx_material_assets_file_path (file_path(191))')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_file_path (file_path(191))')
}

// 中文注释：自定义字段保持产品级动态 Schema，同时把搜索与可检索值投影到通用类型化索引，
// 避免每次搜索、筛选、排序和分组都重复扫描并解析 material_items 的大字段。
async function createMaterialCustomFieldIndexSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_custom_field_index_state (
      material_id BIGINT UNSIGNED NOT NULL,
      group_id BIGINT UNSIGNED NOT NULL,
      material_revision BIGINT UNSIGNED NOT NULL,
      search_text LONGTEXT NOT NULL,
      indexed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (material_id),
      KEY idx_custom_field_index_state_group (group_id, material_id),
      CONSTRAINT fk_custom_field_index_state_material
        FOREIGN KEY (material_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_custom_field_index (
      material_id BIGINT UNSIGNED NOT NULL,
      group_id BIGINT UNSIGNED NOT NULL,
      field_id VARCHAR(80) NOT NULL,
      ordinal INT UNSIGNED NOT NULL DEFAULT 0,
      normalized_text VARCHAR(1000) NOT NULL,
      value_number DOUBLE NULL,
      PRIMARY KEY (material_id, field_id, ordinal),
      KEY idx_custom_field_text (group_id, field_id, normalized_text(191), material_id),
      KEY idx_custom_field_number (group_id, field_id, value_number, material_id),
      CONSTRAINT fk_custom_field_index_material
        FOREIGN KEY (material_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 中文注释：SQL 表是关系事实源；图投影队列只承接可丢弃、可重建的 Neo4j 加速数据。
async function createMaterialRelationGraphSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_relation_types (
      type_key VARCHAR(64) NOT NULL,
      forward_name VARCHAR(80) NOT NULL,
      reverse_name VARCHAR(80) NOT NULL,
      symmetric TINYINT(1) NOT NULL DEFAULT 0,
      color VARCHAR(20) NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (type_key),
      KEY idx_material_relation_types_order (enabled, sort_order, type_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_relations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      source_item_id BIGINT UNSIGNED NOT NULL,
      target_item_id BIGINT UNSIGNED NOT NULL,
      type_key VARCHAR(64) NOT NULL,
      context_text VARCHAR(1000) NULL,
      metadata_json LONGTEXT NULL,
      revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_material_relation (source_item_id, target_item_id, type_key),
      KEY idx_material_relations_source (source_item_id, type_key, id),
      KEY idx_material_relations_target (target_item_id, type_key, id),
      KEY idx_material_relations_type (type_key, id),
      CONSTRAINT fk_material_relations_source
        FOREIGN KEY (source_item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_material_relations_target
        FOREIGN KEY (target_item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_material_relations_type
        FOREIGN KEY (type_key)
        REFERENCES material_relation_types(type_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS graph_projection_outbox (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_type VARCHAR(40) NOT NULL,
      entity_key VARCHAR(160) NOT NULL,
      payload_json LONGTEXT NULL,
      attempts INT UNSIGNED NOT NULL DEFAULT 0,
      next_attempt_at TIMESTAMP NULL,
      processed_at TIMESTAMP NULL,
      last_error VARCHAR(1000) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_graph_outbox_pending (processed_at, next_attempt_at, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS graph_projection_state (
      id TINYINT UNSIGNED NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'idle',
      last_outbox_id BIGINT UNSIGNED NULL,
      last_success_at TIMESTAMP NULL,
      last_rebuild_at TIMESTAMP NULL,
      last_error VARCHAR(1000) NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  const defaultTypes = [
    ['related', '相关', '相关', 1, '#6b7280', 10],
    ['references', '引用', '被引用', 0, '#2563eb', 20],
    ['supports', '支持', '被支持', 0, '#16a34a', 30],
    ['contradicts', '矛盾', '矛盾', 1, '#dc2626', 40],
    ['derived_from', '派生自', '产生', 0, '#9333ea', 50],
  ]
  for (const type of defaultTypes) {
    await conn.execute(
      `INSERT IGNORE INTO material_relation_types
         (type_key, forward_name, reverse_name, symmetric, color, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      type,
    )
  }
  await conn.query("INSERT IGNORE INTO graph_projection_state (id, status) VALUES (1, 'idle')")

  // 旧“关系”自定义字段只保存素材 ID；迁移为通用 related 边，并保留原字段来源便于审计。
  const [groupRows] = await conn.query(
    'SELECT id, field_schema_json FROM material_groups',
  )
  const relationFieldsByGroup = new Map()
  for (const group of groupRows) {
    let schema
    try { schema = JSON.parse(group.field_schema_json || '{}') } catch { schema = {} }
    const fields = Array.isArray(schema?.fields)
      ? schema.fields.filter((field) => field?.type === 'relation' && field?.id)
      : []
    if (fields.length) relationFieldsByGroup.set(Number(group.id), fields)
  }
  if (relationFieldsByGroup.size) {
    const [columns] = await conn.query('PRAGMA table_info(material_items)')
    const hasDeletedAt = Array.isArray(columns) && columns.some((col) => col.name === 'deleted_at')
    const whereClause = hasDeletedAt
      ? 'WHERE deleted_at IS NULL AND custom_fields_json IS NOT NULL'
      : 'WHERE custom_fields_json IS NOT NULL'
    const [itemRows] = await conn.query(
      `SELECT id, group_id, custom_fields_json
       FROM material_items
       ${whereClause}`,
    )
    const activeIds = new Set(itemRows.map((item) => Number(item.id)))
    for (const item of itemRows) {
      const fields = relationFieldsByGroup.get(Number(item.group_id)) ?? []
      if (!fields.length) continue
      let values
      try { values = JSON.parse(item.custom_fields_json || '{}') } catch { values = {} }
      for (const field of fields) {
        const targets = Array.isArray(values?.[field.id]) ? values[field.id] : []
        for (const rawTargetId of targets) {
          const itemId = Number(item.id)
          const targetId = Number(rawTargetId)
          if (!activeIds.has(targetId) || itemId === targetId) continue
          const sourceId = Math.min(itemId, targetId)
          const canonicalTargetId = Math.max(itemId, targetId)
          await conn.execute(
            `INSERT IGNORE INTO material_relations
               (source_item_id, target_item_id, type_key, metadata_json)
             VALUES (?, ?, 'related', ?)`,
            [sourceId, canonicalTargetId, JSON.stringify({
              migratedFrom: 'custom_field',
              fieldId: `${field.id}`.slice(0, 64),
              fieldName: `${field.name ?? ''}`.slice(0, 80),
            })],
          )
        }
      }
    }
  }
  await conn.query(
    `INSERT INTO graph_projection_outbox (event_type, entity_key, payload_json)
     VALUES ('rebuild', 'material-graph', '{}')`,
  )
}

// 中文注释：已发布 v46 保留原实现；MySQL 在旧关系字段回填处拒绝 PRAGMA 后走此幂等兼容路径。
async function createMaterialRelationGraphSchemaCompatibility(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_relation_types (
      type_key VARCHAR(64) NOT NULL,
      forward_name VARCHAR(80) NOT NULL,
      reverse_name VARCHAR(80) NOT NULL,
      symmetric TINYINT(1) NOT NULL DEFAULT 0,
      color VARCHAR(20) NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (type_key),
      KEY idx_material_relation_types_order (enabled, sort_order, type_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_relations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      source_item_id BIGINT UNSIGNED NOT NULL,
      target_item_id BIGINT UNSIGNED NOT NULL,
      type_key VARCHAR(64) NOT NULL,
      context_text VARCHAR(1000) NULL,
      metadata_json LONGTEXT NULL,
      revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_material_relation (source_item_id, target_item_id, type_key),
      KEY idx_material_relations_source (source_item_id, type_key, id),
      KEY idx_material_relations_target (target_item_id, type_key, id),
      KEY idx_material_relations_type (type_key, id),
      CONSTRAINT fk_material_relations_source
        FOREIGN KEY (source_item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_material_relations_target
        FOREIGN KEY (target_item_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_material_relations_type
        FOREIGN KEY (type_key)
        REFERENCES material_relation_types(type_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS graph_projection_outbox (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      event_type VARCHAR(40) NOT NULL,
      entity_key VARCHAR(160) NOT NULL,
      payload_json LONGTEXT NULL,
      attempts INT UNSIGNED NOT NULL DEFAULT 0,
      next_attempt_at TIMESTAMP NULL,
      processed_at TIMESTAMP NULL,
      last_error VARCHAR(1000) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_graph_outbox_pending (processed_at, next_attempt_at, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS graph_projection_state (
      id TINYINT UNSIGNED NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'idle',
      last_outbox_id BIGINT UNSIGNED NULL,
      last_success_at TIMESTAMP NULL,
      last_rebuild_at TIMESTAMP NULL,
      last_error VARCHAR(1000) NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn.query(
    `INSERT IGNORE INTO material_relation_types
       (type_key, forward_name, reverse_name, symmetric, color, sort_order)
     VALUES ?`,
    [[
      ['related', '相关', '相关', 1, '#6b7280', 10],
      ['references', '引用', '被引用', 0, '#2563eb', 20],
      ['supports', '支持', '被支持', 0, '#16a34a', 30],
      ['contradicts', '矛盾', '矛盾', 1, '#dc2626', 40],
      ['derived_from', '派生自', '产生', 0, '#9333ea', 50],
    ]],
  )
  await conn.query("INSERT IGNORE INTO graph_projection_state (id, status) VALUES (1, 'idle')")

  const writeRelationBatch = async (candidates) => {
    if (!candidates.length) return
    const targetIds = [...new Set(candidates.map((candidate) => candidate.targetId))]
    const [targetRows] = await conn.query(
      `SELECT id FROM material_items
       WHERE deleted_at IS NULL AND id IN (${targetIds.map(() => '?').join(',')})`,
      targetIds,
    )
    const activeTargetIds = new Set(targetRows.map((row) => Number(row.id)))
    const valuesByKey = new Map()
    for (const candidate of candidates) {
      if (!activeTargetIds.has(candidate.targetId)) continue
      const sourceId = Math.min(candidate.itemId, candidate.targetId)
      const targetId = Math.max(candidate.itemId, candidate.targetId)
      const key = `${sourceId}:${targetId}:related`
      if (!valuesByKey.has(key)) {
        valuesByKey.set(key, [sourceId, targetId, 'related', candidate.metadataJson])
      }
    }
    if (!valuesByKey.size) return
    await conn.query(
      `INSERT IGNORE INTO material_relations
         (source_item_id, target_item_id, type_key, metadata_json)
       VALUES ?`,
      [[...valuesByKey.values()]],
    )
  }

  let cursor = 0
  const relationFieldsByGroup = new Map()
  while (true) {
    const [itemRows] = await conn.query(
      `SELECT i.id, i.group_id, i.custom_fields_json
       FROM material_items i
       WHERE i.id > ? AND i.deleted_at IS NULL AND i.custom_fields_json IS NOT NULL
       ORDER BY i.id ASC
       LIMIT 200`,
      [cursor],
    )
    if (!itemRows.length) break
    const missingGroupIds = [...new Set(itemRows
      .map((item) => Number(item.group_id))
      .filter((groupId) => Number.isSafeInteger(groupId) && groupId > 0 && !relationFieldsByGroup.has(groupId)))]
    if (missingGroupIds.length) {
      const [groupRows] = await conn.query(
        `SELECT id, field_schema_json FROM material_groups
         WHERE id IN (${missingGroupIds.map(() => '?').join(',')})`,
        missingGroupIds,
      )
      const loadedGroupIds = new Set()
      for (const group of groupRows) {
        const groupId = Number(group.id)
        const schemaText = typeof group.field_schema_json === 'string' ? group.field_schema_json : ''
        if (Buffer.byteLength(schemaText, 'utf8') > 1024 * 1024) {
          throw new Error(`v46 素材组 ${groupId} 的字段结构超过 1MB`)
        }
        let schema
        try { schema = JSON.parse(schemaText || '{}') } catch { schema = {} }
        const fields = Array.isArray(schema?.fields)
          ? schema.fields.filter((field) => field?.type === 'relation' && field?.id)
          : []
        if (fields.length > 200) throw new Error(`v46 素材组 ${groupId} 的关系字段超过 200 个`)
        relationFieldsByGroup.set(groupId, fields)
        loadedGroupIds.add(groupId)
      }
      for (const groupId of missingGroupIds) {
        if (!loadedGroupIds.has(groupId)) relationFieldsByGroup.set(groupId, [])
      }
    }
    const candidates = []
    for (const item of itemRows) {
      const itemId = Number(item.id)
      const valuesText = typeof item.custom_fields_json === 'string' ? item.custom_fields_json : ''
      if (Buffer.byteLength(valuesText, 'utf8') > 4 * 1024 * 1024) {
        throw new Error(`v46 素材 ${itemId} 的自定义字段超过 4MB`)
      }
      let values
      try { values = JSON.parse(valuesText || '{}') } catch { values = {} }
      const fields = relationFieldsByGroup.get(Number(item.group_id)) ?? []
      let relationTargetCount = 0
      for (const field of fields) {
        const targets = Array.isArray(values?.[field.id]) ? values[field.id] : []
        relationTargetCount += targets.length
        if (relationTargetCount > 1_000) throw new Error(`v46 素材 ${itemId} 的关系目标超过 1000 个`)
        for (const rawTargetId of targets) {
          const targetId = Number(rawTargetId)
          if (!Number.isSafeInteger(targetId) || targetId <= 0 || itemId === targetId) continue
          candidates.push({
            itemId,
            targetId,
            metadataJson: JSON.stringify({
              migratedFrom: 'custom_field',
              fieldId: `${field.id}`.slice(0, 64),
              fieldName: `${field.name ?? ''}`.slice(0, 80),
            }),
          })
          if (candidates.length === 250) {
            await writeRelationBatch(candidates)
            candidates.length = 0
          }
        }
      }
    }
    await writeRelationBatch(candidates)
    const nextCursor = Number(itemRows[itemRows.length - 1]?.id)
    if (!Number.isSafeInteger(nextCursor) || nextCursor <= cursor) {
      throw new Error('v46 关系迁移游标未前进')
    }
    cursor = nextCursor
    if (itemRows.length < 200) break
  }

  await conn.query(
    `INSERT INTO graph_projection_outbox (event_type, entity_key, payload_json)
     SELECT 'rebuild', 'material-graph', '{}'
     WHERE NOT EXISTS (
       SELECT 1 FROM graph_projection_outbox
       WHERE event_type = 'rebuild' AND entity_key = 'material-graph' AND processed_at IS NULL
     )`,
  )
}

// 中文注释：学习角色做成类型上的可配置项，避免学习闭环写死 references/supports 等 key。
// 旧自定义字段回填改为按主键游标分批，兼容 MySQL，不再使用 SQLite 专用 PRAGMA。
async function upgradeMaterialRelationLearningAndBackfill(conn) {
  await conn.query(
    "ALTER TABLE material_relation_types ADD COLUMN learning_role VARCHAR(20) NOT NULL DEFAULT 'none'",
  ).catch((error) => {
    if (!/duplicate column|existing column/i.test(`${error?.message ?? ''}`)) throw error
  })
  await conn.execute(
    "UPDATE material_relation_types SET learning_role = 'path' WHERE type_key IN ('references', 'supports', 'derived_from') AND learning_role = 'none'",
  )
  await conn.execute(
    "UPDATE material_relation_types SET learning_role = 'contradiction' WHERE type_key = 'contradicts' AND learning_role = 'none'",
  )
  const [groupRows] = await conn.query('SELECT id, field_schema_json FROM material_groups')
  const relationFieldsByGroup = new Map()
  for (const group of groupRows) {
    let schema
    try { schema = JSON.parse(group.field_schema_json || '{}') } catch { schema = {} }
    const fields = Array.isArray(schema?.fields)
      ? schema.fields.filter((field) => field?.type === 'relation' && field?.id)
      : []
    if (fields.length) relationFieldsByGroup.set(Number(group.id), fields)
  }
  if (!relationFieldsByGroup.size) return
  let cursor = 0
  while (true) {
    const [itemRows] = await conn.query(
      `SELECT id, group_id, custom_fields_json
       FROM material_items
       WHERE id > ? AND deleted_at IS NULL AND custom_fields_json IS NOT NULL
       ORDER BY id ASC
       LIMIT 200`,
      [cursor],
    )
    if (!itemRows.length) break
    for (const item of itemRows) {
      cursor = Number(item.id)
      const fields = relationFieldsByGroup.get(Number(item.group_id)) ?? []
      if (!fields.length) continue
      let values
      try { values = JSON.parse(item.custom_fields_json || '{}') } catch { values = {} }
      for (const field of fields) {
        const targets = Array.isArray(values?.[field.id]) ? values[field.id] : []
        const typeKey = `${field.relationTypeKey ?? 'related'}`
        for (const rawTargetId of targets) {
          const itemId = Number(item.id)
          const targetId = Number(rawTargetId)
          if (!Number.isSafeInteger(targetId) || targetId <= 0 || itemId === targetId) continue
          const sourceId = Math.min(itemId, targetId)
          const canonicalTargetId = Math.max(itemId, targetId)
          await conn.execute(
            `INSERT IGNORE INTO material_relations
               (source_item_id, target_item_id, type_key, metadata_json)
             VALUES (?, ?, ?, ?)`,
            [sourceId, canonicalTargetId, /^[a-z][a-z0-9_-]{0,63}$/.test(typeKey) ? typeKey : 'related', JSON.stringify({
              migratedFrom: 'custom_field',
              fieldId: `${field.id}`.slice(0, 64),
              fieldName: `${field.name ?? ''}`.slice(0, 80),
            })],
          ).catch(() => undefined)
        }
      }
    }
    if (itemRows.length < 200) break
  }
}

// 中文注释：v71 已发布且旧实现可能吞掉部分回填错误；新迁移有界、幂等地修复现有库。
async function repairMaterialRelationLearningBackfill(conn) {
  const tableExists = async (tableName) => {
    const [rows] = conn.driver === 'sqlite'
      ? await conn.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1", [tableName])
      : await conn.query(
          'SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1',
          [tableName],
        )
    return rows.length > 0
  }
  // 中文注释：精简旧库夹具或异常半初始化库可能尚未具备关系图依赖表；修复迁移不能把可选投影当成核心数据表。
  if (!await tableExists('material_relation_types') || !await tableExists('material_items') || !await tableExists('material_groups')) return

  await conn.query(
    "ALTER TABLE material_relation_types ADD COLUMN learning_role VARCHAR(20) NOT NULL DEFAULT 'none'",
  ).catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column|existing column/i.test(`${error?.message ?? ''}`)) throw error
  })
  await conn.execute(
    "UPDATE material_relation_types SET learning_role = 'path' WHERE type_key IN ('references', 'supports', 'derived_from') AND learning_role = 'none'",
  )
  await conn.execute(
    "UPDATE material_relation_types SET learning_role = 'contradiction' WHERE type_key = 'contradicts' AND learning_role = 'none'",
  )

  const writeRelationBatch = async (candidates) => {
    if (!candidates.length) return
    const targetIds = [...new Set(candidates.map((candidate) => candidate.targetId))]
    const typeKeys = [...new Set(candidates.map((candidate) => candidate.typeKey))]
    const [targetRows] = await conn.query(
      `SELECT id FROM material_items
       WHERE deleted_at IS NULL AND id IN (${targetIds.map(() => '?').join(',')})`,
      targetIds,
    )
    const [typeRows] = await conn.query(
      `SELECT type_key FROM material_relation_types
       WHERE type_key IN (${typeKeys.map(() => '?').join(',')})`,
      typeKeys,
    )
    const activeTargetIds = new Set(targetRows.map((row) => Number(row.id)))
    const existingTypeKeys = new Set(typeRows.map((row) => `${row.type_key}`))
    const valuesByKey = new Map()
    for (const candidate of candidates) {
      // 旧自定义字段可能引用已删除素材或已删除关系类型；这些明确的脏引用不阻断整体升级。
      if (!activeTargetIds.has(candidate.targetId) || !existingTypeKeys.has(candidate.typeKey)) continue
      const sourceId = Math.min(candidate.itemId, candidate.targetId)
      const targetId = Math.max(candidate.itemId, candidate.targetId)
      const key = `${sourceId}:${targetId}:${candidate.typeKey}`
      if (!valuesByKey.has(key)) {
        valuesByKey.set(key, [sourceId, targetId, candidate.typeKey, candidate.metadataJson])
      }
    }
    if (!valuesByKey.size) return
    // 仅把唯一键冲突视为幂等命中；连接、死锁、权限和外键竞态错误必须中止迁移。
    await conn.query(
      `INSERT INTO material_relations
         (source_item_id, target_item_id, type_key, metadata_json)
       VALUES ?
       ON DUPLICATE KEY UPDATE id = id`,
      [[...valuesByKey.values()]],
    )
  }

  let cursor = 0
  while (true) {
    const [itemRows] = await conn.query(
      `SELECT id, group_id, custom_fields_json
       FROM material_items
       WHERE id > ? AND deleted_at IS NULL AND custom_fields_json IS NOT NULL
       ORDER BY id ASC
       LIMIT 200`,
      [cursor],
    )
    if (!itemRows.length) break
    const groupIds = [...new Set(itemRows.map((item) => Number(item.group_id))
      .filter((groupId) => Number.isSafeInteger(groupId) && groupId > 0))]
    const [groupRows] = groupIds.length
      ? await conn.query(
          `SELECT id, field_schema_json FROM material_groups
           WHERE id IN (${groupIds.map(() => '?').join(',')})`,
          groupIds,
        )
      : [[]]
    const relationFieldsByGroup = new Map()
    for (const group of groupRows) {
      const groupId = Number(group.id)
      const schemaText = typeof group.field_schema_json === 'string' ? group.field_schema_json : ''
      if (Buffer.byteLength(schemaText, 'utf8') > 1024 * 1024) {
        throw new Error(`v73 素材组 ${groupId} 的字段结构超过 1MB`)
      }
      let schema
      try { schema = JSON.parse(schemaText || '{}') } catch { schema = {} }
      const fields = Array.isArray(schema?.fields)
        ? schema.fields.filter((field) => field?.type === 'relation' && field?.id)
        : []
      if (fields.length > 200) throw new Error(`v73 素材组 ${groupId} 的关系字段超过 200 个`)
      if (fields.length) relationFieldsByGroup.set(groupId, fields)
    }
    const candidates = []
    for (const item of itemRows) {
      const itemId = Number(item.id)
      const fields = relationFieldsByGroup.get(Number(item.group_id)) ?? []
      if (!fields.length) continue
      const valuesText = typeof item.custom_fields_json === 'string' ? item.custom_fields_json : ''
      if (Buffer.byteLength(valuesText, 'utf8') > 4 * 1024 * 1024) {
        throw new Error(`v73 素材 ${itemId} 的自定义字段超过 4MB`)
      }
      let values
      try { values = JSON.parse(valuesText || '{}') } catch { values = {} }
      let relationTargetCount = 0
      for (const field of fields) {
        const targets = Array.isArray(values?.[field.id]) ? values[field.id] : []
        const typeKey = `${field.relationTypeKey ?? 'related'}`
        relationTargetCount += targets.length
        if (relationTargetCount > 1_000) throw new Error(`v73 素材 ${itemId} 的关系目标超过 1000 个`)
        for (const rawTargetId of targets) {
          const targetId = Number(rawTargetId)
          if (!Number.isSafeInteger(targetId) || targetId <= 0 || itemId === targetId) continue
          candidates.push({
            itemId,
            targetId,
            typeKey: /^[a-z][a-z0-9_-]{0,63}$/.test(typeKey) ? typeKey : 'related',
            metadataJson: JSON.stringify({
              migratedFrom: 'custom_field',
              fieldId: `${field.id}`.slice(0, 64),
              fieldName: `${field.name ?? ''}`.slice(0, 80),
            }),
          })
          if (candidates.length === 250) {
            await writeRelationBatch(candidates)
            candidates.length = 0
          }
        }
      }
    }
    await writeRelationBatch(candidates)
    const nextCursor = Number(itemRows[itemRows.length - 1]?.id)
    if (!Number.isSafeInteger(nextCursor) || nextCursor <= cursor) {
      throw new Error('v73 关系迁移游标未前进')
    }
    cursor = nextCursor
    if (itemRows.length < 200) break
  }
}

// 中文注释：业务表仍是唯一事实源；全文、分块和模型向量均为可删除、可按 revision 重建的检索投影。
async function createHybridSearchSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS search_documents (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      document_key VARCHAR(160) NOT NULL,
      source_type VARCHAR(24) NOT NULL,
      source_id BIGINT UNSIGNED NOT NULL,
      source_revision BIGINT UNSIGNED NOT NULL,
      context_version VARCHAR(64) NOT NULL DEFAULT '',
      group_id BIGINT UNSIGNED NULL,
      title VARCHAR(500) NOT NULL,
      search_text LONGTEXT NOT NULL,
      metadata_json LONGTEXT NOT NULL,
      content_hash CHAR(64) NOT NULL,
      document_version VARCHAR(80) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_search_document_key (document_key),
      UNIQUE KEY uniq_search_document_source (source_type, source_id),
      KEY idx_search_documents_group (source_type, group_id, source_id),
      KEY idx_search_documents_revision (source_type, source_revision, source_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS search_chunks (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      document_id BIGINT UNSIGNED NOT NULL,
      chunk_key VARCHAR(240) NOT NULL,
      ordinal INT UNSIGNED NOT NULL,
      heading VARCHAR(500) NULL,
      chunk_text LONGTEXT NOT NULL,
      embedding_text LONGTEXT NOT NULL,
      start_offset BIGINT UNSIGNED NOT NULL DEFAULT 0,
      end_offset BIGINT UNSIGNED NOT NULL DEFAULT 0,
      token_count INT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_search_chunk_key (chunk_key),
      KEY idx_search_chunks_document (document_id, ordinal, id),
      CONSTRAINT fk_search_chunks_document
        FOREIGN KEY (document_id)
        REFERENCES search_documents(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS search_chunk_embeddings (
      chunk_id BIGINT UNSIGNED NOT NULL,
      model_key VARCHAR(240) NOT NULL,
      dimensions INT UNSIGNED NOT NULL,
      vector_blob LONGBLOB NOT NULL,
      content_hash CHAR(64) NOT NULL,
      embedded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (chunk_id, model_key),
      KEY idx_search_embeddings_model (model_key, chunk_id),
      CONSTRAINT fk_search_embeddings_chunk
        FOREIGN KEY (chunk_id)
        REFERENCES search_chunks(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS search_index_status (
      id TINYINT UNSIGNED NOT NULL,
      index_uid VARCHAR(64) NOT NULL DEFAULT '',
      status VARCHAR(20) NOT NULL DEFAULT 'idle',
      document_version VARCHAR(80) NOT NULL DEFAULT '',
      active_model_key VARCHAR(240) NOT NULL DEFAULT '',
      generation BIGINT UNSIGNED NOT NULL DEFAULT 0,
      pending_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
      last_success_at TIMESTAMP NULL,
      last_error VARCHAR(1000) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query("INSERT IGNORE INTO search_index_status (id) VALUES (1)")

  if (conn.driver === 'mysql') {
    const definitions = [
      ['material_items', 'ftx_material_global_search', 'title, value, tags_json, note'],
      ['quote_items', 'ftx_quote_global_search', 'value, tags_json'],
      ['generation_history', 'ftx_history_global_search', 'result_name, source_label, result, rule_snapshot'],
    ]
    for (const [table, index, columns] of definitions) {
      // MySQL 默认解析器不能可靠切分中文；重建为内置 ngram parser 后仍保留英文和精确词召回。
      await conn.query(`ALTER TABLE ${table} DROP INDEX ${index}, ADD FULLTEXT KEY ${index} (${columns}) WITH PARSER ngram`)
    }
  }
}

// 中文注释：分组轮次把“所有未命中素材 +1”的 O(N) 写入换成一次分组递增；条目新增/换组时
// 由触发器记录当时基线，避免新素材继承加入素材库之前的未命中轮次。
async function addRandomStatsRoundSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS random_group_stats (
      group_id BIGINT UNSIGNED NOT NULL,
      current_round BIGINT UNSIGNED NOT NULL DEFAULT 0,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (group_id),
      CONSTRAINT fk_random_group_stats_group
        FOREIGN KEY (group_id)
        REFERENCES material_groups(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  const hasTable = async (name) => {
    const [rows] = conn.driver === 'sqlite'
      ? await conn.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1", [name])
      : await conn.query(
          'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1',
          [name],
        )
    return rows.length > 0
  }
  // 极早期预览库可能只登记了迁移元数据而没有业务表；保持升级可继续，正式基线库均进入下方转换。
  if (!await hasTable('random_item_stats') || !await hasTable('material_items')) return
  await conn.query('ALTER TABLE random_item_stats ADD COLUMN last_hit_round BIGINT UNSIGNED NOT NULL DEFAULT 0').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column/i.test(`${error?.message ?? ''}`)) throw error
  })
  const [groups] = await conn.query('SELECT id FROM material_groups')
  for (const row of groups) {
    await conn.execute(
      `INSERT INTO random_group_stats (group_id, current_round)
       SELECT ?, COALESCE(MAX(miss_rounds), 0) FROM random_item_stats WHERE group_id = ?
       ON DUPLICATE KEY UPDATE current_round = VALUES(current_round)`,
      [row.id, row.id],
    )
  }
  await conn.query(
    `UPDATE random_item_stats
     SET last_hit_round = GREATEST(0, COALESCE((
       SELECT current_round FROM random_group_stats WHERE group_id = random_item_stats.group_id
     ), 0) - miss_rounds)`,
  )
  await conn.query(
    `INSERT INTO random_item_stats (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_round)
     SELECT i.id, i.group_id,
       COALESCE(NULLIF(i.content_hash, ''), SUBSTR(CONCAT(i.item_type, ':', i.value), 1, 191)),
       0, 0, COALESCE(g.current_round, 0)
     FROM material_items i
     LEFT JOIN random_group_stats g ON g.group_id = i.group_id
     WHERE NOT EXISTS (SELECT 1 FROM random_item_stats s WHERE s.item_id = i.id)`,
  )

  await conn.query('DROP TRIGGER IF EXISTS random_stats_item_insert')
  await conn.query('DROP TRIGGER IF EXISTS random_stats_item_update')
  if (conn.driver === 'sqlite') {
    await conn.query(`
      CREATE TRIGGER random_stats_item_insert AFTER INSERT ON material_items BEGIN
        INSERT OR IGNORE INTO random_item_stats
          (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_round)
        VALUES (
          new.id, new.group_id,
          COALESCE(NULLIF(new.content_hash, ''), SUBSTR(CONCAT(new.item_type, ':', new.value), 1, 191)),
          0, 0, COALESCE((SELECT current_round FROM random_group_stats WHERE group_id = new.group_id), 0)
        );
      END
    `)
    await conn.query(`
      CREATE TRIGGER random_stats_item_update
      AFTER UPDATE OF group_id, content_hash, item_type, value ON material_items BEGIN
        UPDATE random_item_stats
        SET group_id = new.group_id,
            unique_key = COALESCE(NULLIF(new.content_hash, ''), SUBSTR(CONCAT(new.item_type, ':', new.value), 1, 191)),
            last_hit_round = CASE WHEN old.group_id IS new.group_id THEN last_hit_round ELSE
              COALESCE((SELECT current_round FROM random_group_stats WHERE group_id = new.group_id), 0) END
        WHERE item_id = new.id;
      END
    `)
    return
  }
  await conn.query(`
    CREATE TRIGGER random_stats_item_insert AFTER INSERT ON material_items FOR EACH ROW
    INSERT IGNORE INTO random_item_stats
      (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_round)
    VALUES (
      NEW.id, NEW.group_id,
      COALESCE(NULLIF(NEW.content_hash, ''), SUBSTR(CONCAT(NEW.item_type, ':', NEW.value), 1, 191)),
      0, 0, COALESCE((SELECT current_round FROM random_group_stats WHERE group_id = NEW.group_id), 0)
    )
  `)
  await conn.query(`
    CREATE TRIGGER random_stats_item_update AFTER UPDATE ON material_items FOR EACH ROW
    BEGIN
      IF NOT (OLD.group_id <=> NEW.group_id)
         OR NOT (OLD.content_hash <=> NEW.content_hash)
         OR NOT (OLD.item_type <=> NEW.item_type)
         OR NOT (OLD.value <=> NEW.value) THEN
        UPDATE random_item_stats
        SET group_id = NEW.group_id,
            unique_key = COALESCE(NULLIF(NEW.content_hash, ''), SUBSTR(CONCAT(NEW.item_type, ':', NEW.value), 1, 191)),
            last_hit_round = IF(OLD.group_id <=> NEW.group_id, last_hit_round,
              COALESCE((SELECT current_round FROM random_group_stats WHERE group_id = NEW.group_id), 0))
        WHERE item_id = NEW.id;
      END IF;
    END
  `)
}

// 中文注释：普通搜索投影由素材写入触发器实时维护，查询无需先抢写连接同步自定义字段索引。
async function addMaterialPageFullTextSchema(conn) {
  const [materialTables] = conn.driver === 'sqlite'
    ? await conn.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'material_items' LIMIT 1")
    : await conn.query(
        "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_items' LIMIT 1",
      )
  if (!materialTables.length) return
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_page_search_projection (
      material_id BIGINT UNSIGNED NOT NULL,
      group_id BIGINT UNSIGNED NOT NULL,
      search_text LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (material_id),
      KEY idx_material_page_search_group (group_id, material_id),
      CONSTRAINT fk_material_page_search_item
        FOREIGN KEY (material_id)
        REFERENCES material_items(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    INSERT INTO material_page_search_projection (material_id, group_id, search_text)
    SELECT id, group_id, LOWER(CONCAT(
      COALESCE(value, ''), '\n␞\n', COALESCE(title, ''), '\n␞\n', item_type, '\n␞\n',
      COALESCE(source_meta_json, ''), '\n␞\n', COALESCE(custom_fields_json, ''), '\n␞\n',
      COALESCE(import_session_id, 0)
    ))
    FROM material_items
    WHERE 1 = 1
    ON DUPLICATE KEY UPDATE
      group_id = VALUES(group_id), search_text = VALUES(search_text), updated_at = CURRENT_TIMESTAMP
  `)
  await conn.query('DROP TRIGGER IF EXISTS material_page_search_item_insert')
  await conn.query('DROP TRIGGER IF EXISTS material_page_search_item_update')
  if (conn.driver === 'mysql') {
    await conn.query(`
      CREATE TRIGGER material_page_search_item_insert AFTER INSERT ON material_items FOR EACH ROW
      INSERT INTO material_page_search_projection (material_id, group_id, search_text)
      VALUES (NEW.id, NEW.group_id, LOWER(CONCAT(
        COALESCE(NEW.value, ''), '\n␞\n', COALESCE(NEW.title, ''), '\n␞\n', NEW.item_type, '\n␞\n',
        COALESCE(NEW.source_meta_json, ''), '\n␞\n', COALESCE(NEW.custom_fields_json, ''), '\n␞\n',
        COALESCE(NEW.import_session_id, 0)
      )))
      ON DUPLICATE KEY UPDATE
        group_id = VALUES(group_id), search_text = VALUES(search_text), updated_at = CURRENT_TIMESTAMP
    `)
    await conn.query(`
      CREATE TRIGGER material_page_search_item_update AFTER UPDATE ON material_items FOR EACH ROW
      INSERT INTO material_page_search_projection (material_id, group_id, search_text)
      VALUES (NEW.id, NEW.group_id, LOWER(CONCAT(
        COALESCE(NEW.value, ''), '\n␞\n', COALESCE(NEW.title, ''), '\n␞\n', NEW.item_type, '\n␞\n',
        COALESCE(NEW.source_meta_json, ''), '\n␞\n', COALESCE(NEW.custom_fields_json, ''), '\n␞\n',
        COALESCE(NEW.import_session_id, 0)
      )))
      ON DUPLICATE KEY UPDATE
        group_id = VALUES(group_id), search_text = VALUES(search_text), updated_at = CURRENT_TIMESTAMP
    `)
    await conn.query(
      'ALTER TABLE material_page_search_projection ADD FULLTEXT KEY ftx_material_page_search (search_text) WITH PARSER ngram',
    ).catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME' && !/duplicate key|already exists/i.test(`${error?.message ?? ''}`)) throw error
    })
    return
  }
  await conn.query(`
    CREATE TRIGGER material_page_search_item_insert AFTER INSERT ON material_items BEGIN
      INSERT INTO material_page_search_projection (material_id, group_id, search_text)
      VALUES (new.id, new.group_id, LOWER(CONCAT(
        COALESCE(new.value, ''), '\n␞\n', COALESCE(new.title, ''), '\n␞\n', new.item_type, '\n␞\n',
        COALESCE(new.source_meta_json, ''), '\n␞\n', COALESCE(new.custom_fields_json, ''), '\n␞\n',
        COALESCE(new.import_session_id, 0)
      )))
      ON CONFLICT(material_id) DO UPDATE SET
        group_id = excluded.group_id, search_text = excluded.search_text, updated_at = CURRENT_TIMESTAMP;
    END
  `)
  await conn.query(`
    CREATE TRIGGER material_page_search_item_update
    AFTER UPDATE OF group_id, item_type, title, value, source_meta_json, custom_fields_json, import_session_id
    ON material_items BEGIN
      INSERT INTO material_page_search_projection (material_id, group_id, search_text)
      VALUES (new.id, new.group_id, LOWER(CONCAT(
        COALESCE(new.value, ''), '\n␞\n', COALESCE(new.title, ''), '\n␞\n', new.item_type, '\n␞\n',
        COALESCE(new.source_meta_json, ''), '\n␞\n', COALESCE(new.custom_fields_json, ''), '\n␞\n',
        COALESCE(new.import_session_id, 0)
      )))
      ON CONFLICT(material_id) DO UPDATE SET
        group_id = excluded.group_id, search_text = excluded.search_text, updated_at = CURRENT_TIMESTAMP;
    END
  `)
  await conn.query(`
    CREATE VIRTUAL TABLE IF NOT EXISTS material_page_search_fts
    USING fts5(search_text, content='material_page_search_projection', content_rowid='material_id', tokenize='trigram case_sensitive 0')
  `)
  await conn.query(`
    CREATE TRIGGER IF NOT EXISTS material_page_search_fts_insert
    AFTER INSERT ON material_page_search_projection BEGIN
      INSERT INTO material_page_search_fts(rowid, search_text) VALUES (new.material_id, new.search_text);
    END
  `)
  await conn.query(`
    CREATE TRIGGER IF NOT EXISTS material_page_search_fts_delete
    AFTER DELETE ON material_page_search_projection BEGIN
      INSERT INTO material_page_search_fts(material_page_search_fts, rowid, search_text)
      VALUES ('delete', old.material_id, old.search_text);
    END
  `)
  await conn.query(`
    CREATE TRIGGER IF NOT EXISTS material_page_search_fts_update
    AFTER UPDATE ON material_page_search_projection BEGIN
      INSERT INTO material_page_search_fts(material_page_search_fts, rowid, search_text)
      VALUES ('delete', old.material_id, old.search_text);
      INSERT INTO material_page_search_fts(rowid, search_text) VALUES (new.material_id, new.search_text);
    END
  `)
  await conn.query("INSERT INTO material_page_search_fts(material_page_search_fts) VALUES ('rebuild')")
}

// 中文注释：旧默认每次抽签都弹出价值问卷。改为选择加入；用户仍可在反馈中心打开。
async function optOutFeedbackPromptAfterGeneration(conn) {
  await conn.query('UPDATE feedback_preferences SET prompt_after_generation = 0 WHERE prompt_after_generation <> 0')
}

async function addCompleteCustomFieldIndexValues(conn) {
  // 追加完整筛选值，保留既有短列的排序与前缀索引；空hash让历史截断索引按批重建。
  for (const sql of [
    'ALTER TABLE material_custom_field_index ADD COLUMN normalized_value LONGTEXT NULL',
    "ALTER TABLE material_custom_field_index_state ADD COLUMN schema_hash CHAR(64) NOT NULL DEFAULT ''",
  ]) {
    await conn.query(sql).catch((error) => {
      // MySQL DDL会隐式提交，允许进程中断后重试已经完成的单列升级。
      if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column/i.test(`${error?.message ?? ''}`)) throw error
    })
  }
}

export const SCHEMA_MIGRATIONS = Object.freeze([
  {
    version: 1,
    name: 'baseline_schema',
    fingerprint: 'schema-v01-20260721-r1',
    implementationHash: '32545fd010964b7c240260f0d955896c74386decc1b3cb20fc65dd0c1ffced83',
    up: createSchema,
  },
  {
    version: 2,
    name: 'backup_metadata_fields',
    fingerprint: 'schema-v02-20260721-r1',
    implementationHash: 'f6fa8114e02c9e3756842424aad6b06cbe8893e9d77b2e3b997b1b7b2f344723',
    up: addBackupMetadataSchema,
  },
  {
    version: 3,
    name: 'formal_tag_index',
    fingerprint: 'schema-v03-20260721-r1',
    implementationHash: '00ff15f2a24ef883ee7596b4332cb108628d6d5b9a02d315bece233a0737eb33',
    up: addFormalTagSchema,
  },
  {
    version: 4,
    name: 'material_group_display_config',
    fingerprint: 'schema-v04-20260721-r1',
    implementationHash: 'a7fe7bbb49dfced14e7b90a1bb6963212de7b6c220d6849993a2c67b343c978a',
    up: addDisplayConfigSchema,
  },
  {
    version: 5,
    name: 'complex_material_request_keys',
    fingerprint: 'schema-v05-20260721-r1',
    implementationHash: 'd65505580199eb8aef182bfdd203aa55cb323f0065fe18971c02c0bc5949d910',
    up: addComplexRequestSchema,
  },
  {
    version: 6,
    name: 'display_observations',
    fingerprint: 'schema-v06-20260721-r1',
    implementationHash: '496ff003f87ccbcc4249b8d7ba69048828a397928ab403d13d8c7a67581bad54',
    up: addDisplayObservationSchema,
  },
  {
    version: 7,
    name: 'import_task_schema',
    fingerprint: 'schema-v07-20260721-r1',
    implementationHash: '56abd449461077b00b98c3868000410422a9ec6f2adbe10e87136407e4601a11',
    up: addImportTaskSchema,
  },
  {
    version: 8,
    name: 'import_staging_assets',
    fingerprint: 'schema-v08-20260721-r1',
    implementationHash: '663f6bd38f5d0a1c22fa0f2365ca3d0d0f2012d7fdfb5c3457a5859749be5c59',
    up: addImportStagingSchema,
  },
  {
    version: 9,
    name: 'import_queue_controls',
    fingerprint: 'schema-v09-20260721-r1',
    implementationHash: 'dd05c2c49be1b01750a48b85f2cd62c880f92bdaacae74e1d83dfec6e0f4c7b5',
    up: addImportQueueSchema,
  },
  {
    version: 10,
    name: 'data_governance',
    fingerprint: 'schema-v10-20260721-r1',
    implementationHash: 'c50f4eb3da4a21001025077ef1817f9c65ea2123ad89e1313cb4e1ed148f6d24',
    up: addDataGovernanceSchema,
  },
  {
    version: 11,
    name: 'scale_performance_indexes',
    fingerprint: 'schema-v11-20260721-r1',
    implementationHash: 'af15967f911c9c35a7ff8eb39e5213c1716ad9839b0e5c20a30f67fea2f224a7',
    up: addScalePerformanceIndexes,
  },
  {
    version: 12,
    name: 'random_item_stats',
    fingerprint: 'schema-v12-20260721-r1',
    implementationHash: '979cb5947fbbc3b0620b70e6d2c80e41f51a17a4be7b4698244f60b17522c5e0',
    up: createRandomStatsSchema,
  },
  {
    version: 13,
    name: 'thumbnail_cache_assets',
    fingerprint: 'schema-v13-20260721-r1',
    implementationHash: '64618c1ae2c9fd6d6caf8a468b657e906aeab112ce13a714f7355453e2caf431',
    up: addThumbnailCacheSchema,
  },
  {
    version: 14,
    name: 'background_asset_library',
    fingerprint: 'schema-v14-20260721-r1',
    implementationHash: '161cbb4bedf2a7ed0f503527a76fc2ea0e517fbb3c3681a89609f84ac6a21fc7',
    up: createBackgroundAssetSchema,
  },
  {
    version: 15,
    name: 'material_source_meta_columns',
    fingerprint: 'schema-v15-20260721-r1',
    implementationHash: '2a9694473d62e373f221feea3574bcb3446fd7019bcd8f2144ee8c0d01105f49',
    up: addMaterialSourceMetaSchema,
  },
  {
    version: 16,
    name: 'long_material_text_content',
    fingerprint: 'schema-v16-20260721-r1',
    implementationHash: 'e6c0353be402d051d721a264bd32cf42ee140ecaa590b4e138d534f6f0dded01',
    up: addLongMaterialTextSchema,
  },
  {
    version: 17,
    name: 'quote_click_stats',
    fingerprint: 'schema-v17-20260721-r1',
    implementationHash: '42379bed1fce4a4bb4fc14f34a442ee724756d90d2e503e8d4339533d5d6bc16',
    up: addQuoteClickStatsSchema,
  },
  {
    version: 18,
    name: 'active_group_name_indexes',
    fingerprint: 'schema-v18-20260721-r1',
    implementationHash: 'abf6084d8719e56f5e865ae482ad69f08318380b90922bbe011d8af3e6d0b460',
    up: addActiveGroupNameIndexes,
  },
  {
    version: 19,
    name: 'material_library_management',
    fingerprint: 'schema-v19-20260721-r1',
    implementationHash: '363d39f37551bc7b9650faf2c03d80d71c208f6d6c96778a039288bc638f9b65',
    up: addMaterialLibraryManagementSchema,
  },
  {
    version: 20,
    name: 'tag_management',
    fingerprint: 'schema-v20-20260721-r1',
    implementationHash: '3da3f8765cfad43591a2c25d30e264ac86352c785a0a95762ee944984d3177ff',
    up: addTagManagementSchema,
  },
  {
    version: 21,
    name: 'memory_review_management',
    fingerprint: 'schema-v21-20260721-r1',
    implementationHash: 'b64d4a633d384126d0aad71567ed6195fe2a40f182ecb1fb74010bdfb96e4a37',
    up: addMemoryReviewManagementSchema,
  },
  {
    version: 22,
    name: 'config_template_center',
    fingerprint: 'schema-v22-20260721-r1',
    implementationHash: '4d166fbc053d199c0e4251b5d873c43904630158c4b8189ad982223e62f8a922',
    up: addConfigTemplateCenterSchema,
  },
  {
    version: 23,
    name: 'search_fulltext_indexes',
    fingerprint: 'schema-v23-20260721-r1',
    implementationHash: 'd2542972db0081f1ff63109fdba5d3449c5a159e423b0236f6341a6fe91ce18c',
    up: addSearchFulltextSchema,
  },
  {
    version: 24,
    name: 'analytics_reporting_indexes',
    fingerprint: 'schema-v24-20260721-r1',
    implementationHash: '3ded3c0365fc3cf6d45b432008401fca0e0c8a352aabf0a9f1e0775221afc62d',
    up: addAnalyticsReportingIndexes,
  },
  {
    version: 25,
    name: 'background_asset_soft_delete',
    fingerprint: 'schema-v25-20260721-r1',
    implementationHash: '3b669a7534bf32fc17f70ea5c1eb5f4e2b270033e9fd5f5706de4ff88847775e',
    up: addBackgroundAssetSoftDeleteSchema,
  },
  {
    version: 26,
    name: 'mutation_request_idempotency',
    fingerprint: 'schema-v26-20260721-r1',
    implementationHash: '314d95d6997f480dd089be1859a3c62cd25f27175c62cb24a47cd4cf45232e8e',
    up: createMutationRequestSchema,
  },
  {
    version: 27,
    name: 'material_library_categories',
    fingerprint: 'schema-v27-20260721-r1',
    implementationHash: 'b31417475b245702fa2dfb7368df516fd61d6a5c6e684d1d4cd9cefa4cc644b3',
    up: addMaterialCategorySchema,
  },
  {
    version: 28,
    name: 'generation_source_scope',
    fingerprint: 'schema-v28-20260721-r1',
    implementationHash: 'eb3d0389e048c80ddd12153b356c14ad4c98d25e238a4a6edd277762e5cb3d58',
    up: addGenerationSourceScopeSchema,
  },
  {
    version: 29,
    name: 'repair_duplicate_memory_reviews',
    fingerprint: 'schema-v29-20260721-r1',
    implementationHash: '6d9adfd9cece46955e1c5c7616107341b92aa665ea8796668ff89c70543e32bd',
    up: repairDuplicateMemoryReviews,
    compatibilityHash: '24e4827e54d4b02508d14a12c0a84383b88136346a22e940828f2b7ca973e14b',
    compatibilityUp: repairDuplicateMemoryReviewsCompatibility,
  },
  {
    version: 30,
    name: 'material_rich_content_display',
    fingerprint: 'schema-v30-20260722-r1',
    implementationHash: '9b96b0db981bc805a6c026f06283faeb6614599a1724489f49487ec4b645af2b',
    up: upgradeMaterialRichContentDisplayConfig,
  },
  {
    version: 31,
    name: 'material_category_hierarchy',
    fingerprint: 'schema-v31-20260722-r1',
    implementationHash: '6e30ecf42723b7c2a3a3ad78534ab68eaa27b45e5da339ebc7803115fa63a6ca',
    up: addMaterialCategoryHierarchySchema,
  },
  {
    version: 32,
    name: 'restore_sqlite_inline_indexes',
    fingerprint: 'schema-v32-20260726-r1',
    implementationHash: '5332342e49a1127fc9da0c3bc7cfe11612c638b2f082f4e907e4f6ad454d10cb',
    up: restoreSqliteInlineIndexes,
  },
  {
    version: 33,
    name: 'persistent_automation_scheduler',
    fingerprint: 'schema-v33-20260730-r1',
    implementationHash: 'd0bb8bc397cfbbf854549faade56c29bcbe6b5313f9b164b678ce70f01fcceab',
    up: createAutomationSchedulerSchema,
  },
  {
    version: 34,
    name: 'memory_push_subscriptions',
    fingerprint: 'schema-v34-20260730-r1',
    implementationHash: '6999993f9e15f78ba88e2583d520993fd7b2df10c9193ffcb0c1d8fe2ec91110',
    up: createMemoryPushSubscriptionSchema,
  },
  {
    version: 35,
    name: 'memory_push_subscription_time_zone',
    fingerprint: 'schema-v35-20260730-r1',
    implementationHash: '259fc0896f93f83679818a9dc8676a191366b323082fd893a9385b9ce22ee432',
    up: addMemoryPushSubscriptionTimeZone,
  },
  {
    version: 36,
    name: 'reliable_webhook_delivery',
    fingerprint: 'schema-v36-20260730-r1',
    implementationHash: '9c1560f8c443c5680de4897a9e0eec48eade7fc28c461d2ddf73ced1c8554358',
    up: createWebhookDeliverySchema,
  },
  {
    version: 37,
    name: 'offline_entity_revisions',
    fingerprint: 'schema-v37-20260730-r1',
    implementationHash: '0a0704993057e2704b5f9df25fd4c5afb9ae227a4804dbe5b789b46bb610bfa9',
    up: addOfflineEntityRevisions,
    compatibilityHash: '7d632353257b15ac1b8554393bd17c922f372f6262f63fdd5d94f899b5a92fca',
    compatibilityUp: addOfflineEntityRevisionsCompatibility,
  },
  {
    version: 38,
    name: 'smart_views',
    fingerprint: 'schema-v38-20260730-r1',
    implementationHash: '58a8ab91c00dcadc85d4e816dd04dde9407ff0d02a427710a2be7cfb52067c2e',
    up: createSmartViewSchema,
  },
  {
    version: 39,
    name: 'material_custom_fields',
    fingerprint: 'schema-v39-20260730-r1',
    implementationHash: 'dace2be37075709576f3def5065a52df124279fdceefc0b816203de395ffd79f',
    up: createMaterialCustomFieldSchema,
    compatibilityHash: '2dd8e4c1a0692b593877c7d1ee8438f94f912608c1b75070b66b3973b8333ec0',
    compatibilityUp: createMaterialCustomFieldSchemaCompatibility,
  },
  {
    version: 40,
    name: 'full_object_version_metadata',
    fingerprint: 'schema-v40-20260730-r1',
    implementationHash: '478912acf91825fec728c90cb3c27b07c67f44508564504aa7e0b4d1f97b3711',
    up: addFullObjectVersionMetadata,
    compatibilityHash: 'de6e82f8dd76c9ea3e2d83076e0ca1b79498fc16e4c74d2987ef466c714f4af5',
    compatibilityUp: addFullObjectVersionMetadataCompatibility,
  },
  {
    version: 41,
    name: 'atomic_memory_cards',
    fingerprint: 'schema-v41-20260730-r1',
    implementationHash: '22451a64cd580ca5c9eb4621bdbfc60349807efb538eb26b16f03c8b300bf6ed',
    up: createAtomicMemoryCardSchema,
  },
  {
    version: 42,
    name: 'material_reading_workspace',
    fingerprint: 'schema-v42-20260730-r1',
    implementationHash: '55cb8c31933efa5cd2e2e8edaca6977c1552f4cae17579779af23bd8f3920ef6',
    up: createMaterialReadingSchema,
  },
  {
    version: 43,
    name: 'learning_workspace',
    fingerprint: 'schema-v43-20260730-r1',
    implementationHash: 'ae11bb119b2a06e45ed73b8e3e8f2c5a0b51d6ede0fa692b2cc9635c8237858e',
    up: createLearningWorkspaceSchema,
  },
  {
    version: 44,
    name: 'adaptive_learning_review_schedule',
    fingerprint: 'schema-v44-20260730-r1',
    implementationHash: '22c351abbc60e278a3f6311804b3b2b2a4a177ee0b6145a0bb6356f4104e110d',
    up: addAdaptiveLearningReviewSchedule,
  },
  {
    version: 45,
    name: 'feedback_persistence',
    fingerprint: 'schema-v45-20260730-r1',
    implementationHash: '3644c89045c02961fe161ab0fcd716f7727634932e5555b666b6cb42ecad9aa4',
    up: createFeedbackPersistenceSchema,
  },
  {
    version: 46,
    name: 'material_relation_graph',
    fingerprint: 'schema-v46-20260730-r1',
    implementationHash: '2ed95dc1eea4842bb68f459a7af3d47cd4104a4f88510c402e0865de912f01f0',
    up: createMaterialRelationGraphSchema,
    compatibilityHash: '2fcc14993909b9a709123f4624b014d3c4fbb9a90bf997853c14b44d9d0b138a',
    compatibilityUp: createMaterialRelationGraphSchemaCompatibility,
  },
  {
    version: 47,
    name: 'governance_retention_indexes',
    fingerprint: 'schema-v47-20260801-r1',
    implementationHash: 'cca95c8a6a27106bd0d63d2d084a0bad76da6d6dc188cf42d647a097a99a8d81',
    up: addGovernanceRetentionIndexes,
  },
  {
    version: 48,
    name: 'sqlite_full_text_search',
    fingerprint: 'schema-v48-20260801-r1',
    implementationHash: 'b843c9d3cbae58e5971062f0f1db81543b15e0938ae4dbe7d287ed480d9606a9',
    up: createSqliteFullTextSearch,
  },
  {
    version: 49,
    name: 'feedback_training_intelligence',
    fingerprint: 'schema-v49-20260802-r1',
    implementationHash: '5bc306b6d191958a6bf10c011c345ee4bdb28e9a7cc7048be2847b94cf58aa7c',
    up: upgradeFeedbackTrainingSystem,
  },
  {
    version: 50,
    name: 'material_custom_field_query_index',
    fingerprint: 'schema-v50-20260806-r1',
    implementationHash: '53e7032c8aff40f3226f786848db9ade241b462cedb8760974b7299e76c6fd18',
    up: createMaterialCustomFieldIndexSchema,
  },
  {
    version: 51,
    name: 'feedback_watch_device_sessions',
    fingerprint: 'schema-v51-20260809-r1',
    implementationHash: 'dff63bd161bab969ff66cb5f50c588de813b9032a514c0d81500589ed4d52feb',
    up: createFeedbackWatchDeviceSchema,
  },
  {
    version: 52,
    name: 'feedback_archive_atomic_import',
    fingerprint: 'schema-v52-20260809-r1',
    implementationHash: '0718a736c8e2fd21394e1d7afb4d6523808a6d054bf6300509fda689b2d3072c',
    up: createFeedbackArchiveImportSchema,
  },
  {
    version: 53,
    name: 'feedback_notification_delivery_ledger',
    fingerprint: 'schema-v53-20260809-r1',
    implementationHash: '12922900bc214975e184bbc19d5831f3ed672b46b72db9ef5b3910695f37b6bb',
    up: createFeedbackNotificationDeliverySchema,
  },
  {
    version: 54,
    name: 'cursor_pagination_indexes',
    fingerprint: 'schema-v54-20260809-r1',
    implementationHash: '8170b1ebc73775850a1b700e84642a5c93dda8fc7db95988cc373c4800c6e695',
    up: addCursorPaginationIndexes,
  },
  {
    version: 55,
    name: 'feedback_adaptive_policy',
    fingerprint: 'schema-v55-20260809-r1',
    implementationHash: 'c6b792bc417c6ab602169ba8d0a8c34d3c847f63916f91de18f5915faf489cf0',
    up: addFeedbackAdaptivePolicySchema,
  },
  {
    version: 56,
    name: 'feedback_research_governance',
    fingerprint: 'schema-v56-20260809-r1',
    implementationHash: '098acac3ae298f573bb3e25784bc84537c028a881bc20f141c39da399ce64d85',
    up: addFeedbackResearchGovernanceSchema,
  },
  {
    version: 57,
    name: 'shared_resource_change_events',
    fingerprint: 'schema-v57-20260809-r1',
    implementationHash: 'e7670efc9c0e3fce96f5868b5a8cc783f152612eb2944174c9d981fda0480cd4',
    up: createResourceChangeEventSchema,
  },
  {
    version: 58,
    name: 'lossless_material_source_artifacts',
    fingerprint: 'schema-v58-20260810-r1',
    implementationHash: '9d491b70f21b56a117fdc1faccb6fb8b3e5759c483fa8da9173ee5cd9487ab4b',
    up: createMaterialSourceArtifactSchema,
  },
  {
    version: 59,
    name: 'backfill_material_source_artifacts',
    fingerprint: 'schema-v59-20260810-r1',
    implementationHash: '380ca0b045652a977ceea9270b0cee41417ceb1f7acd2d2745a77169e9eda4a3',
    up: backfillMaterialSourceArtifacts,
  },
  {
    version: 60,
    name: 'workflow_launcher_instances',
    fingerprint: 'schema-v60-20260810-r1',
    implementationHash: '73e6d6059df5e7b40678532ab4de1ef5da1a1cac45c2101975be7c2ac73145d2',
    up: createWorkflowLauncherSchema,
  },
  {
    version: 61,
    name: 'hot_path_performance_indexes',
    fingerprint: 'schema-v61-20260811-r1',
    implementationHash: '2e094dd268fb1bedeac27a7f071476d7a7530e686d85a850fd9f595bf9820427',
    up: addHotPathPerformanceIndexes,
  },
  {
    version: 62,
    name: 'hybrid_model_search',
    fingerprint: 'schema-v62-20260811-r1',
    implementationHash: '56ef4adf92d78fce22805069bad4045726044d3485c2dfe7302195f9a1c6f1b2',
    up: createHybridSearchSchema,
  },
  {
    version: 63,
    name: 'random_stats_group_rounds',
    fingerprint: 'schema-v63-20260813-r1',
    implementationHash: '27cb7fa6b0966505272f15307726b33f4afb9f4efb6be1b1895f59dbefb04d38',
    up: addRandomStatsRoundSchema,
  },
  {
    version: 64,
    name: 'material_page_full_text_search',
    fingerprint: 'schema-v64-20260813-r1',
    implementationHash: '04f874399dae248b273549b78858c9bf0f55e468d847f8c418acaab571417bac',
    up: addMaterialPageFullTextSchema,
  },
  {
    version: 65,
    name: 'named_timer_sessions',
    fingerprint: 'schema-v65-20260814-r1',
    implementationHash: '4ad3e8b6fd974ea420f2c836db5d7a8866c37bf07f072fd9101d24852714e2f9',
    up: createTimerSchema,
  },
  {
    version: 66,
    name: 'scoped_action_counters',
    fingerprint: 'schema-v66-20260814-r1',
    implementationHash: '70a5554d0ed8d36db9345e8b09d4f1f53a82b364430b7127cdf337a78a5f1d4a',
    up: createActionCounterSchema,
  },
  {
    version: 67,
    name: 'explicit_timer_modes',
    fingerprint: 'schema-v67-20260815-r1',
    implementationHash: '77b45d434c188b1cb564dff16ebde2a2eeb9e9e003f66a5a4f86af112a426985',
    up: addTimerModes,
  },
  {
    version: 68,
    name: 'timer_completion_and_feedback',
    fingerprint: 'schema-v68-20260815-r1',
    implementationHash: '9c567fe09f4b2ee78c6a3c624531447b1cff7806a264ac5c940af28937d5fc3d',
    up: addTimerCompletionAndFeedback,
  },
  {
    version: 69,
    name: 'local_automation_agents',
    fingerprint: 'schema-v69-20260818-r1',
    implementationHash: 'd802130d910987e19968bbf69b504995a366fc2eabb56041c6fd962af156fd7f',
    up: createLocalAutomationSchema,
  },
  {
    version: 70,
    name: 'background_effect_bindings',
    fingerprint: 'schema-v70-20260819-r1',
    implementationHash: 'be227799b932429fa3bc47a13c00d6db73806f9e0c233c75082d87c996862e1d',
    up: addBackgroundEffectBindingSchema,
  },
  {
    version: 71,
    name: 'material_relation_learning_backfill',
    fingerprint: 'schema-v71-20260820-r1',
    implementationHash: '65b110a84219f2c3f723d129db6f3e36b8e0dad99dd820b4b5c9b82383f5ce80',
    up: upgradeMaterialRelationLearningAndBackfill,
  },
  {
    version: 72,
    name: 'feedback_prompt_after_generation_opt_in',
    fingerprint: 'schema-v72-20260828-r1',
    implementationHash: '910eeb837354c85dc70b8a3921931cb95ca8a0f4c1dc68d8e29b21e205a9f668',
    up: optOutFeedbackPromptAfterGeneration,
  },
  {
    version: 73,
    name: 'repair_material_relation_learning_backfill',
    fingerprint: 'schema-v73-20260830-r1',
    implementationHash: 'c99901870715caa0d445d255e7045afb0ffa2c5854acf2b8a8cf01f193606949',
    up: repairMaterialRelationLearningBackfill,
  },
  {
    version: 74,
    name: 'category_sibling_unique_and_graph_lease',
    fingerprint: 'schema-v74-20260908-r1',
    implementationHash: '4eec3e35408fc5e3f840baad54cc562b533e8b5f0433cd92e9391b92fa136ba6',
    up: addMaterialCategorySiblingUniqueAndGraphLease,
  },
  {
    version: 75,
    name: 'original_library_files_and_preview_resources',
    fingerprint: 'schema-v75-20261007-r1',
    implementationHash: 'cf0d5848639d208d2cf0f343bca6a976a1aef4492da65b6d1c185f3543052020',
    up: createLibraryFilesSchema,
  },
  {
    version: 76,
    name: 'renewable_library_file_read_sessions',
    fingerprint: 'schema-v76-20261007-r1',
    implementationHash: 'ae6940187c54cb0b07cf0fa879589a7ab355d27a4d9183f29b4333b403074fbe',
    up: createLibraryFileReadSessionsSchema,
  },
  {
    version: 77,
    name: 'shared_clipboard_state_and_batch_receipts',
    fingerprint: 'schema-v77-20261010-r1',
    implementationHash: '9b127e4141af32540dcf202fd58fa1447547744ddd6c9aca0f01ec6c47ecd739',
    up: createClipboardSchema,
  },
  {
    version: 78,
    name: 'persistent_clipboard_collector_devices_and_receipts',
    fingerprint: 'schema-v78-20261011-r1',
    implementationHash: '2d1351a1a4ed660a03374c76eddae318684a17385327b06eab9a5ad9aa5998e5',
    up: createClipboardCollectorSchema,
  },
  {
    version: 79,
    name: 'immutable_simulated_competition_runs',
    fingerprint: 'schema-v79-20261024-r1',
    implementationHash: '5d878a82684eb09bb408c62469d3cd75fd8abf9415987f71938bbe6e33f2b445',
    up: createCompetitionSchema,
  },
  {
    version: 80,
    name: 'continuous_competition_cohorts',
    fingerprint: 'schema-v80-20261024-r1',
    implementationHash: '989a90d7b5aa1331029f566fc0ff12a7abecfe527f9e782dfe4f3858ef015d0e',
    up: createCompetitionCohortSchema,
  },
  {
    version: 81,
    name: 'indexed_competition_trend_projections',
    fingerprint: 'schema-v81-20261024-r1',
    implementationHash: 'e10f68a3855e25f4ef645880504f895dd096a3a8ace4cf6a6f15a0248bec60d7',
    up: createCompetitionTrendSchema,
  },
  {
    version: 82,
    name: 'named_action_counters',
    fingerprint: 'schema-v82-20261026-r1',
    implementationHash: 'fd7313ed6ca96d45f3f6879ab6cc44e8ef4dd51925577e41d28dbb2e0f969541',
    up: addActionCounterName,
  },
  {
    version: 83,
    name: 'material_group_descriptions',
    fingerprint: 'schema-v83-20261026-r1',
    implementationHash: 'dba408a955f4f8800a1786c0e4686b8c4d573ff97236e164573e4448284cf32b',
    up: addMaterialGroupDescription,
  },
  {
    version: 84,
    name: 'history_sequence_projection',
    fingerprint: 'schema-v84-20261028-r1',
    implementationHash: '610b022f81ff762892c4e37eada237ed41b2f56dc66a23f62830be13ced32511',
    up: addHistorySequenceProjection,
  },
  {
    version: 85,
    name: 'custom_field_full_text_and_schema_revision',
    fingerprint: 'schema-v85-20261101-r1',
    implementationHash: '3ac0c7c77735cb33c17d4c982d3a98244e2f4906fa5ad3f2b999cf9c1d8371ff',
    up: addCompleteCustomFieldIndexValues,
  },
  {
    version: 86,
    name: 'personal_knowledge_collections',
    fingerprint: 'schema-v86-20261101-r1',
    implementationHash: '5f9f9a0985b81a74adeabd9d70fe77aebc68b5921e8375d79051d52d5b938472',
    up: createPersonalKnowledgeSchema,
  },
  {
    version: 87,
    name: 'optional_material_module_libraries',
    fingerprint: 'schema-v87-20261104-r1',
    implementationHash: '9c50db69a4c134e12fe3890cad08705e51012fa7dc45e6ed256bdf7fd782b212',
    up: addMaterialGroupHierarchy,
  },
  {
    version: 88,
    name: 'complete_generation_preset_rule_snapshot',
    fingerprint: 'schema-v88-20261107-r1',
    implementationHash: '642b5785feac51ce4e9afa72ac2c27fca4de6a86096c8594ee31941746732115',
    up: addGenerationPresetRuleSnapshot,
  },
  {
    version: 89,
    name: 'transactional_reliable_random_sessions',
    fingerprint: 'schema-v89-20261110-r1',
    implementationHash: 'c64d2dea7852f2632cfc59e70cd154848dab5d5d358559d22a3bcdf321f43eac',
    up: createReliableRandomSchema,
  },
  {
    version: 90,
    name: 'repair_category_sibling_unique',
    fingerprint: 'schema-v90-20261114-r1',
    implementationHash: 'a5ef12764aee406bf700bb1577c78b345c298137989c60fcd59c05e5fee43834',
    up: repairCategorySiblingUnique,
  },
  {
    version: 91,
    name: 'material_group_category_name_scope',
    fingerprint: 'schema-v91-20261115-r1',
    implementationHash: '2267bdbf61ce8b37ff9c3fb2aa6176c2c336edaec5897a505707af278182d275',
    up: addMaterialGroupCategoryNameScope,
  },
  {
    version: 92,
    name: 'transactional_material_catalog_totals',
    fingerprint: 'schema-v92-20270101-r1',
    implementationHash: '21918b58a92323771bcbe8f61af7982419573b7fbc07ca8732d9272e4138eec5',
    up: addMaterialCatalogTotals,
  },
  {
    version: 93,
    name: 'repair_material_fulltext_writes',
    fingerprint: 'schema-v93-20270102-r1',
    implementationHash: '78d7125c4200997e2955e5be23b6470dada39f194ddf8c3016801fdc729d2918',
    up: repairMaterialFulltext,
  },
].map((migration) => Object.freeze({
  ...migration,
  implementationDependencies: SCHEMA_MIGRATION_IMPLEMENTATION_DEPENDENCIES[migration.version]
    ?? EMPTY_MIGRATION_DEPENDENCIES,
})))

export async function ensureDatabase(config) {
  return ensureDbSchema(config, SCHEMA_MIGRATIONS)
}

export async function withConfiguredConn(handler) {
  return withMigratedConnection(SCHEMA_MIGRATIONS, handler)
}

export async function withConfiguredReadConn(handler) {
  return withMigratedReadConnection(SCHEMA_MIGRATIONS, handler)
}