// 中文注释：历史保留一次生成的完整来源，卡片层把每个结果项拆成独立、可编辑且可冻结的学习对象。
export async function createAtomicMemoryCardSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS memory_cards (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      history_id BIGINT UNSIGNED NOT NULL,
      source_item_id BIGINT UNSIGNED NULL,
      item_key VARCHAR(80) NOT NULL,
      position INT UNSIGNED NOT NULL DEFAULT 0,
      front TEXT NOT NULL,
      answer LONGTEXT NOT NULL,
      hint TEXT NULL,
      explanation LONGTEXT NULL,
      snapshot_json LONGTEXT NULL,
      source_revision BIGINT UNSIGNED NULL,
      source_checked_revision BIGINT UNSIGNED NULL,
      source_hash VARCHAR(64) NULL,
      source_checked_hash VARCHAR(64) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_card_item (history_id, item_key),
      KEY idx_memory_cards_history_position (history_id, position, id),
      KEY idx_memory_cards_source (source_item_id),
      CONSTRAINT fk_memory_card_history
        FOREIGN KEY (history_id) REFERENCES generation_history(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  if (conn.driver !== 'sqlite') {
    await conn.query('ALTER TABLE memory_plans DROP INDEX uniq_memory_plan_history')
    await conn.query('ALTER TABLE memory_plans ADD COLUMN card_id BIGINT UNSIGNED NULL')
    await conn.query('ALTER TABLE memory_plans ADD UNIQUE KEY uniq_memory_plan_card (card_id)')
    await conn.query(`
      ALTER TABLE memory_plans
      ADD CONSTRAINT fk_memory_plan_card
      FOREIGN KEY (card_id) REFERENCES memory_cards(id) ON DELETE CASCADE
    `)
    return
  }

  const [planTables] = await conn.query(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'memory_plans'",
  )
  // 中文注释：极旧或曾中断初始化的 SQLite 可能没有记忆表，后续基础架构修复负责补表。
  if (!planTables.length) return

  // 中文注释：SQLite 的旧 UNIQUE(history_id) 是内联约束，需重建三张关联表才能安全移除。
  await conn.query(`
    CREATE TABLE memory_plans_atomic (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      history_id BIGINT UNSIGNED NOT NULL,
      card_id BIGINT UNSIGNED NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      note TEXT NULL,
      state VARCHAR(20) NOT NULL DEFAULT 'learning',
      difficulty DOUBLE NOT NULL DEFAULT 5,
      stability_days DOUBLE NOT NULL DEFAULT 1,
      desired_retention DOUBLE NOT NULL DEFAULT 0.9,
      review_count INT UNSIGNED NOT NULL DEFAULT 0,
      lapse_count INT UNSIGNED NOT NULL DEFAULT 0,
      last_reviewed_at DATETIME NULL,
      due_at DATETIME NULL,
      algorithm_version VARCHAR(40) NOT NULL DEFAULT 'personal-dsr-v1',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_plan_card (card_id),
      KEY idx_memory_plans_history (history_id),
      CONSTRAINT fk_memory_plan_history
        FOREIGN KEY (history_id) REFERENCES generation_history(id) ON DELETE CASCADE,
      CONSTRAINT fk_memory_plan_card
        FOREIGN KEY (card_id) REFERENCES memory_cards(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    INSERT INTO memory_plans_atomic
      (id, history_id, card_id, enabled, note, state, difficulty, stability_days,
       desired_retention, review_count, lapse_count, last_reviewed_at, due_at,
       algorithm_version, created_at, updated_at)
    SELECT id, history_id, NULL, enabled, note, state, difficulty, stability_days,
      desired_retention, review_count, lapse_count, last_reviewed_at, due_at,
      algorithm_version, created_at, updated_at
    FROM memory_plans
  `)
  await conn.query(`
    CREATE TABLE memory_reviews_atomic (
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
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_memory_review_stage (plan_id, stage),
      KEY idx_memory_reviews_due (status, due_at),
      KEY idx_memory_reviews_history (history_id),
      CONSTRAINT fk_memory_review_plan
        FOREIGN KEY (plan_id) REFERENCES memory_plans_atomic(id) ON DELETE CASCADE,
      CONSTRAINT fk_memory_review_history
        FOREIGN KEY (history_id) REFERENCES generation_history(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    INSERT INTO memory_reviews_atomic
      (id, plan_id, history_id, stage, interval_minutes, interval_label, due_at,
       status, reviewed_at, postponed_until, created_at, updated_at)
    SELECT id, plan_id, history_id, stage, interval_minutes, interval_label, due_at,
      status, reviewed_at, postponed_until, created_at, updated_at
    FROM memory_reviews
  `)
  await conn.query(`
    CREATE TABLE memory_review_logs_atomic (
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
      KEY idx_memory_logs_undone_reviewed (undone, reviewed_at, history_id),
      CONSTRAINT fk_memory_log_plan
        FOREIGN KEY (plan_id) REFERENCES memory_plans_atomic(id) ON DELETE CASCADE,
      CONSTRAINT fk_memory_log_history
        FOREIGN KEY (history_id) REFERENCES generation_history(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    INSERT INTO memory_review_logs_atomic
      (id, request_id, plan_id, review_id, next_review_id, history_id, rating,
       elapsed_days, previous_state, previous_difficulty, previous_stability_days,
       previous_review_count, previous_lapse_count, previous_due_at, next_state,
       next_difficulty, next_stability_days, next_due_at, undone, reviewed_at)
    SELECT id, request_id, plan_id, review_id, next_review_id, history_id, rating,
      elapsed_days, previous_state, previous_difficulty, previous_stability_days,
      previous_review_count, previous_lapse_count, previous_due_at, next_state,
      next_difficulty, next_stability_days, next_due_at, undone, reviewed_at
    FROM memory_review_logs
  `)
  await conn.query('DROP TABLE memory_review_logs')
  await conn.query('DROP TABLE memory_reviews')
  await conn.query('DROP TABLE memory_plans')
  await conn.query('ALTER TABLE memory_plans_atomic RENAME TO memory_plans')
  await conn.query('ALTER TABLE memory_reviews_atomic RENAME TO memory_reviews')
  await conn.query('ALTER TABLE memory_review_logs_atomic RENAME TO memory_review_logs')
  await conn.query('ALTER TABLE memory_plans ADD KEY idx_memory_plans_history (history_id)')
  await conn.query('ALTER TABLE memory_reviews ADD KEY idx_memory_reviews_due (status, due_at)')
  await conn.query('ALTER TABLE memory_reviews ADD KEY idx_memory_reviews_history (history_id)')
  await conn.query('ALTER TABLE memory_review_logs ADD KEY idx_memory_logs_plan (plan_id, reviewed_at)')
  await conn.query('ALTER TABLE memory_review_logs ADD KEY idx_memory_logs_undone_reviewed (undone, reviewed_at, history_id)')
}
