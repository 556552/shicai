import { ensureDatabase as ensureDbSchema, withMigratedConnection } from '../db/migrations.mjs'
import { parseJsonStringArray } from '../utils/json.mjs'

export const MEMORY_ALGORITHM_VERSION = 'personal-dsr-v1'

// 中文注释：是什么：createFormalTagSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createFormalTagSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：迁移阶段独立重建标签索引；为什么：schema 层不能反向依赖 core 的运行时上下文；用处：formal_tag_index 迁移；目的：保持迁移可单独加载执行。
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
// 中文注释：是什么：createSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function createSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_groups (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      display_config_json LONGTEXT NULL,
      archived TINYINT(1) NOT NULL DEFAULT 0,
      archived_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_material_group_name (name),
      KEY idx_material_groups_archived (archived, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE material_groups ADD COLUMN display_config_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query("ALTER TABLE material_items ADD COLUMN item_type VARCHAR(20) NOT NULL DEFAULT 'text'")
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN title VARCHAR(200) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN content_hash CHAR(64) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN source_meta_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN import_session_id BIGINT UNSIGNED NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN client_request_id VARCHAR(80) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN client_request_hash CHAR(64) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN client_request_index INT UNSIGNED NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD COLUMN tags_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_content_hash (content_hash)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_import_session (import_session_id)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN result_name VARCHAR(160) NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN result_set TINYINT(1) NOT NULL DEFAULT 0')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn
    .query('ALTER TABLE generation_history ADD COLUMN result_payload LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN rule_snapshot LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE generation_history ADD COLUMN favorite TINYINT(1) NOT NULL DEFAULT 0')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  await conn.query(`
    CREATE TABLE IF NOT EXISTS generation_presets (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      count_requested INT UNSIGNED NOT NULL,
      allow_repeat TINYINT(1) NOT NULL,
      output_format VARCHAR(40) NOT NULL,
      include_index TINYINT(1) NOT NULL,
      output_template TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_generation_preset_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  await conn
    .query('ALTER TABLE generation_presets ADD COLUMN output_template TEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })

  await conn
    .query('ALTER TABLE quote_items ADD COLUMN pinned TINYINT(1) NOT NULL DEFAULT 0')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE quote_items ADD COLUMN tags_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE quote_items ADD COLUMN click_count BIGINT UNSIGNED NOT NULL DEFAULT 0')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  await conn
    .query('ALTER TABLE quote_items ADD COLUMN last_clicked_at TIMESTAMP NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (table, definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

  await conn.query(`
    UPDATE memory_reviews r
    INNER JOIN memory_reviews keep ON keep.plan_id = r.plan_id
      AND keep.status IN ('pending', 'postponed')
      AND r.status IN ('pending', 'postponed')
      AND (
        COALESCE(keep.postponed_until, keep.due_at) < COALESCE(r.postponed_until, r.due_at)
        OR (
          COALESCE(keep.postponed_until, keep.due_at) = COALESCE(r.postponed_until, r.due_at)
          AND keep.stage < r.stage
        )
        OR (
          COALESCE(keep.postponed_until, keep.due_at) = COALESCE(r.postponed_until, r.due_at)
          AND keep.stage = r.stage
          AND keep.id < r.id
        )
      )
    SET r.status = 'superseded', r.postponed_until = NULL
  `)

  await conn.execute('INSERT IGNORE INTO material_groups (name) VALUES (?)', ['默认素材库'])
  await conn.execute('INSERT IGNORE INTO quote_groups (name) VALUES (?)', ['默认语录库'])
}

// 中文注释：是什么：addBackupMetadataSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addBackupMetadataSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addBackupMetadataSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (table, definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE ${table} ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('material_items', 'tags_json LONGTEXT NULL')
  await addColumn('generation_history', 'rule_snapshot LONGTEXT NULL')
  await addColumn('generation_history', 'favorite TINYINT(1) NOT NULL DEFAULT 0')
  await addColumn('quote_items', 'tags_json LONGTEXT NULL')
}

// 中文注释：是什么：addFormalTagSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addFormalTagSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addFormalTagSchema(conn) {
  await createFormalTagSchema(conn)
  await rebuildTagIndex(conn)
}

// 中文注释：是什么：addDisplayConfigSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addDisplayConfigSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addDisplayConfigSchema(conn) {
  await conn
    .query('ALTER TABLE material_groups ADD COLUMN display_config_json LONGTEXT NULL')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
}

// 中文注释：是什么：addDisplayObservationSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addDisplayObservationSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：addComplexRequestSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addComplexRequestSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addComplexRequestSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE material_items ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('client_request_id VARCHAR(80) NULL')
  await addColumn('client_request_hash CHAR(64) NULL')
  await addColumn('client_request_index INT UNSIGNED NULL')
  await conn
    .query('ALTER TABLE material_items ADD UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
}

// 中文注释：是什么：addImportTaskSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addImportTaskSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addImportTaskSchema(conn) {
  await createSchema(conn)
}

// 中文注释：是什么：addImportStagingSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addImportStagingSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addImportStagingSchema(conn) {
  // 中文注释：是什么：addMaterialColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addMaterialColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addMaterialColumn = async (definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE material_items ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addMaterialColumn('source_meta_json LONGTEXT NULL')
  await addMaterialColumn('import_session_id BIGINT UNSIGNED NULL')
  await conn
    .query('ALTER TABLE material_items ADD KEY idx_material_items_import_session (import_session_id)')
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
  await createSchema(conn)
}

// 中文注释：是什么：addImportQueueSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addImportQueueSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addImportQueueSchema(conn) {
  // 中文注释：是什么：addSessionColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addSessionColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addSessionColumn = async (definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      if (error?.code !== 'ER_DUP_KEYNAME') throw error
    })
}

// 中文注释：是什么：addDataGovernanceSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addDataGovernanceSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addDataGovernanceSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (table, definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE ${table} ADD COLUMN ${definition}`).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  // 中文注释：是什么：addIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addIndex = async (table, definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
}

// 中文注释：是什么：addActiveGroupNameIndexes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addActiveGroupNameIndexes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addActiveGroupNameIndexes(conn) {
  // 中文注释：是什么：addGeneratedNameColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addGeneratedNameColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addGeneratedNameColumn = async (table) => {
    await conn
      .query(`ALTER TABLE ${table} ADD COLUMN active_name VARCHAR(120) GENERATED ALWAYS AS (CASE WHEN deleted_at IS NULL THEN name ELSE NULL END) STORED`)
      // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .catch((error) => {
        if (error?.code !== 'ER_DUP_FIELDNAME') throw error
      })
  }
  // 中文注释：是什么：dropIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 dropIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const dropIndex = async (table, indexName) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(`ALTER TABLE ${table} DROP INDEX ${indexName}`).catch((error) => {
      if (error?.code !== 'ER_CANT_DROP_FIELD_OR_KEY') throw error
    })
  }
  // 中文注释：是什么：addUniqueIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addUniqueIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addUniqueIndex = async (table, indexName) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：addScalePerformanceIndexes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addScalePerformanceIndexes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addScalePerformanceIndexes(conn) {
  // 中文注释：是什么：addIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addIndex = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：createRandomStatsSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createRandomStatsSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：createBackgroundAssetSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createBackgroundAssetSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  // 中文注释：是什么：addIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addIndex = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
  await addColumn('ALTER TABLE background_assets ADD COLUMN deleted_at TIMESTAMP NULL')
  await addColumn('ALTER TABLE background_assets ADD COLUMN deleted_by VARCHAR(120) NULL')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_enabled (enabled, weight, updated_at)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_content_hash (content_hash)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_deleted (deleted_at, updated_at)')
  await addIndex('ALTER TABLE background_assets ADD KEY idx_background_assets_thumbnail_path (thumbnail_path(191))')
}

// 中文注释：是什么：addThumbnailCacheSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addThumbnailCacheSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addThumbnailCacheSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }
  // 中文注释：是什么：addIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addIndex = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：addMaterialSourceMetaSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addMaterialSourceMetaSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addMaterialSourceMetaSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (sql) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME') throw error
    })
  }

  await addColumn('ALTER TABLE material_items ADD COLUMN source_meta_json LONGTEXT NULL')
  await addColumn('ALTER TABLE material_assets ADD COLUMN source_meta_json LONGTEXT NULL')
}

// 中文注释：是什么：addLongMaterialTextSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addLongMaterialTextSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addLongMaterialTextSchema(conn) {
  await conn.query('ALTER TABLE material_items MODIFY COLUMN value LONGTEXT NOT NULL')
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：addQuoteClickStatsSchema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addQuoteClickStatsSchema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function addQuoteClickStatsSchema(conn) {
  // 中文注释：是什么：addColumn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addColumn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const addColumn = async (definition) => {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

export const SCHEMA_MIGRATIONS = [
  {
    version: 1,
    name: 'baseline_schema',
    up: createSchema,
  },
  {
    version: 2,
    name: 'backup_metadata_fields',
    up: addBackupMetadataSchema,
  },
  {
    version: 3,
    name: 'formal_tag_index',
    up: addFormalTagSchema,
  },
  {
    version: 4,
    name: 'material_group_display_config',
    up: addDisplayConfigSchema,
  },
  {
    version: 5,
    name: 'complex_material_request_keys',
    up: addComplexRequestSchema,
  },
  {
    version: 6,
    name: 'display_observations',
    up: addDisplayObservationSchema,
  },
  {
    version: 7,
    name: 'import_task_schema',
    up: addImportTaskSchema,
  },
  {
    version: 8,
    name: 'import_staging_assets',
    up: addImportStagingSchema,
  },
  {
    version: 9,
    name: 'import_queue_controls',
    up: addImportQueueSchema,
  },
  {
    version: 10,
    name: 'data_governance',
    up: addDataGovernanceSchema,
  },
  {
    version: 11,
    name: 'scale_performance_indexes',
    up: addScalePerformanceIndexes,
  },
  {
    version: 12,
    name: 'random_item_stats',
    up: createRandomStatsSchema,
  },
  {
    version: 13,
    name: 'thumbnail_cache_assets',
    up: addThumbnailCacheSchema,
  },
  {
    version: 14,
    name: 'background_asset_library',
    up: createBackgroundAssetSchema,
  },
  {
    version: 15,
    name: 'material_source_meta_columns',
    up: addMaterialSourceMetaSchema,
  },
  {
    version: 16,
    name: 'long_material_text_content',
    up: addLongMaterialTextSchema,
  },
  {
    version: 17,
    name: 'quote_click_stats',
    up: addQuoteClickStatsSchema,
  },
  {
    version: 18,
    name: 'active_group_name_indexes',
    up: addActiveGroupNameIndexes,
  },
  {
    version: 19,
    name: 'material_library_management',
    up: addMaterialLibraryManagementSchema,
  },
  {
    version: 20,
    name: 'tag_management',
    up: addTagManagementSchema,
  },
  {
    version: 21,
    name: 'memory_review_management',
    up: addMemoryReviewManagementSchema,
  },
  {
    version: 22,
    name: 'config_template_center',
    up: addConfigTemplateCenterSchema,
  },
  {
    version: 23,
    name: 'search_fulltext_indexes',
    up: addSearchFulltextSchema,
  },
  {
    version: 24,
    name: 'analytics_reporting_indexes',
    up: addAnalyticsReportingIndexes,
  },
]

// 中文注释：是什么：按当前 schema 迁移初始化数据库；为什么：建表定义集中在 schema 层，配置、建库和迁移调度交给 db 基础层；用处：initialize_database 命令；目的：让业务入口不直接关心数据库初始化细节。
export async function ensureDatabase(config) {
  return ensureDbSchema(config, SCHEMA_MIGRATIONS)
}

// 中文注释：是什么：打开已迁移连接的业务包装；为什么：命令只传入回调，连接配置和迁移交给 db 基础层；用处：所有数据库命令；目的：减少 domain 与数据库基础设施的耦合。
export async function withConfiguredConn(handler) {
  return withMigratedConnection(SCHEMA_MIGRATIONS, handler)
}
