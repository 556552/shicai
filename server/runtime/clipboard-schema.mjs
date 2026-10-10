import { randomUUID } from 'node:crypto'

export async function createClipboardSchema(conn) {
  // 单数据库共享访问门禁对应一个工作区；持久 UUID 隔离数据库切换和完整恢复。
  await conn.query(`
    CREATE TABLE IF NOT EXISTS clipboard_states (
      id INT UNSIGNED NOT NULL,
      scope_uid VARCHAR(64) NOT NULL,
      revision BIGINT UNSIGNED NOT NULL DEFAULT 0,
      pending_count INT UNSIGNED NOT NULL DEFAULT 0,
      capture_enabled TINYINT(1) NOT NULL DEFAULT 0,
      state_json LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.execute(
    "INSERT IGNORE INTO clipboard_states (id, scope_uid, revision, pending_count, state_json) VALUES (1, ?, 0, 0, '{}')",
    [randomUUID()],
  )
  await conn.query(`
    CREATE TABLE IF NOT EXISTS material_batch_receipts (
      request_id VARCHAR(80) NOT NULL,
      request_hash CHAR(64) NOT NULL,
      result_json LONGTEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (request_id),
      KEY idx_material_batch_receipts_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

// 新迁移独立建表，保留已经发布的 v77 函数及其实现哈希。
export async function createClipboardCollectorSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS clipboard_collector_devices (
      id VARCHAR(36) NOT NULL,
      scope_uid VARCHAR(64) NOT NULL,
      label VARCHAR(160) NOT NULL,
      platform VARCHAR(40) NOT NULL,
      agent_version VARCHAR(80) NOT NULL,
      status VARCHAR(20) NOT NULL,
      access_token_hash CHAR(64) NULL,
      refresh_token_hash CHAR(64) NULL,
      access_expires_at_ms BIGINT UNSIGNED NOT NULL,
      refresh_expires_at_ms BIGINT UNSIGNED NOT NULL,
      paired_at_ms BIGINT UNSIGNED NOT NULL,
      last_seen_at_ms BIGINT UNSIGNED NOT NULL,
      revoked_at_ms BIGINT UNSIGNED NULL,
      PRIMARY KEY (id),
      KEY idx_clipboard_collector_devices_scope (scope_uid, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS clipboard_collector_pairings (
      id VARCHAR(36) NOT NULL,
      scope_uid VARCHAR(64) NOT NULL,
      label VARCHAR(160) NOT NULL,
      platform VARCHAR(40) NOT NULL,
      code_hash CHAR(64) NOT NULL,
      expires_at_ms BIGINT UNSIGNED NOT NULL,
      claim_hash CHAR(64) NULL,
      device_id VARCHAR(36) NULL,
      PRIMARY KEY (id),
      KEY idx_clipboard_collector_pairings_expiry (expires_at_ms)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS clipboard_capture_events (
      scope_uid VARCHAR(64) NOT NULL,
      device_id VARCHAR(36) NOT NULL,
      event_id VARCHAR(36) NOT NULL,
      capture_hash CHAR(64) NOT NULL,
      record_id VARCHAR(120) NOT NULL,
      received_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (scope_uid, device_id, event_id),
      KEY idx_clipboard_capture_events_retention (received_at_ms)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS clipboard_ingest_receipts (
      scope_uid VARCHAR(64) NOT NULL,
      device_id VARCHAR(36) NOT NULL,
      batch_id VARCHAR(36) NOT NULL,
      request_hash CHAR(64) NOT NULL,
      result_json LONGTEXT NOT NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (scope_uid, device_id, batch_id),
      KEY idx_clipboard_ingest_receipts_retention (created_at_ms)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

export async function resetClipboardDataset(conn) {
  await conn.execute("UPDATE clipboard_states SET scope_uid = ?, revision = 0, pending_count = 0, capture_enabled = 0, state_json = '{}' WHERE id = 1", [randomUUID()])
  await conn.query('DELETE FROM material_batch_receipts')
  // 数据集恢复撤销采集凭据，旧本机队列必须显式重新配对，不能误写新数据。
  await conn.query("UPDATE clipboard_collector_devices SET status = 'revoked', access_token_hash = NULL, refresh_token_hash = NULL")
  await conn.query('DELETE FROM clipboard_collector_pairings')
  await conn.query('DELETE FROM clipboard_capture_events')
  await conn.query('DELETE FROM clipboard_ingest_receipts')
}