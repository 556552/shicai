export async function createPersonalKnowledgeSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS personal_knowledge_collections (
      kind VARCHAR(16) NOT NULL,
      revision VARCHAR(36) NOT NULL,
      entries_json LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (kind)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}