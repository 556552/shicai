export async function createCompetitionCohortSchema(conn) {
  // 中文注释：群体只保存推进指针；每轮成绩和事件保留在不可变报告中。
  await conn.query(`
    CREATE TABLE IF NOT EXISTS competition_cohorts (
      cohort_uid VARCHAR(80) NOT NULL,
      root_run_id BIGINT UNSIGNED NULL,
      latest_run_id BIGINT UNSIGNED NULL,
      revision BIGINT UNSIGNED NOT NULL,
      config_json TEXT NOT NULL,
      created_at_ms BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (cohort_uid),
      UNIQUE KEY uniq_competition_cohort_root (root_run_id),
      KEY idx_competition_cohort_latest (latest_run_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}