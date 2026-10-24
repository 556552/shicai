export async function createCompetitionSchema(conn) {
  // 中文注释：一行保存一份不可变模拟快照；大榜只持久化有界代表样本，不创建虚拟学生表。
  await conn.query(`
    CREATE TABLE IF NOT EXISTS competition_runs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      request_id VARCHAR(120) NOT NULL,
      request_hash CHAR(64) NOT NULL,
      title VARCHAR(240) NOT NULL,
      population_size INT UNSIGNED NOT NULL,
      user_total DOUBLE NOT NULL,
      max_total DOUBLE NOT NULL,
      user_rank BIGINT UNSIGNED NOT NULL,
      is_exact TINYINT(1) NOT NULL,
      report_json MEDIUMTEXT NOT NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      deleted_at_ms BIGINT UNSIGNED NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_competition_request (request_id),
      KEY idx_competition_history (deleted_at_ms, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}