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

export async function resetClipboardDataset(conn) {
  await conn.execute("UPDATE clipboard_states SET scope_uid = ?, revision = 0, pending_count = 0, capture_enabled = 0, state_json = '{}' WHERE id = 1", [randomUUID()])
  await conn.query('DELETE FROM material_batch_receipts')
}