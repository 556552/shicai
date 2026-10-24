import { rebuildCompetitionTrends } from './competition-trend-storage.mjs'

export async function createCompetitionTrendSchema(conn) {
  await conn.query(`CREATE TABLE IF NOT EXISTS competition_trend_runs (
    run_id BIGINT UNSIGNED NOT NULL,
    cohort_uid VARCHAR(80) NULL,
    round_number BIGINT UNSIGNED NOT NULL,
    summary_json TEXT NOT NULL,
    opponent_indexes_json MEDIUMTEXT NOT NULL,
    PRIMARY KEY (run_id),
    KEY idx_competition_trend_cohort (cohort_uid, round_number, run_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
  await rebuildCompetitionTrends(conn)
}