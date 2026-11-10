/** 严格抽取与普通生成历史分开保存；会话行是跨实例的事务互斥边界。 */
export async function createReliableRandomSchema(conn) {
  await conn.query(`CREATE TABLE IF NOT EXISTS reliable_random_sessions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    request_id VARCHAR(120) NOT NULL,
    request_hash CHAR(64) NOT NULL,
    name VARCHAR(240) NOT NULL,
    config_json MEDIUMTEXT NOT NULL,
    config_hash CHAR(64) NOT NULL,
    state_json MEDIUMTEXT NOT NULL,
    round_number BIGINT UNSIGNED NOT NULL DEFAULT 0,
    closed TINYINT(1) NOT NULL DEFAULT 0,
    created_at_ms BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_reliable_session_request (request_id),
    KEY idx_reliable_sessions (id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
  await conn.query(`CREATE TABLE IF NOT EXISTS reliable_random_draws (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    session_id BIGINT UNSIGNED NOT NULL,
    request_id VARCHAR(120) NOT NULL,
    round_number BIGINT UNSIGNED NOT NULL,
    algorithm VARCHAR(64) NOT NULL,
    snapshot_json MEDIUMTEXT NOT NULL,
    snapshot_hash CHAR(64) NOT NULL,
    result_json MEDIUMTEXT NOT NULL,
    guaranteed TINYINT(1) NOT NULL,
    created_at_ms BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_reliable_draw_request (request_id),
    UNIQUE KEY uniq_reliable_session_round (session_id, round_number),
    KEY idx_reliable_session_history (session_id, id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
}