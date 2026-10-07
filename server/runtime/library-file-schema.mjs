export async function createLibraryFilesSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS library_files (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      group_id BIGINT UNSIGNED NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      relative_path VARCHAR(1024) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      request_id VARCHAR(80) NULL,
      preview_kind VARCHAR(20) NOT NULL DEFAULT 'download',
      preview_status VARCHAR(20) NOT NULL DEFAULT 'pending',
      preview_error TEXT NULL,
      preview_path VARCHAR(512) NULL,
      preview_lease_token VARCHAR(80) NULL,
      preview_lease_until TIMESTAMP(3) NULL,
      outline_json LONGTEXT NULL,
      metadata_json LONGTEXT NULL,
      revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      deleted_at TIMESTAMP NULL,
      deleted_by VARCHAR(120) NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_library_files_request (request_id),
      KEY idx_library_files_group_page (group_id, deleted_at, id),
      KEY idx_library_files_file_path (file_path(191)),
      KEY idx_library_files_preview_path (preview_path(191)),
      KEY idx_library_files_preview_queue (preview_status, preview_lease_until, id),
      CONSTRAINT fk_library_files_group FOREIGN KEY (group_id) REFERENCES material_groups(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
  await conn.query(`
    CREATE TABLE IF NOT EXISTS library_file_resources (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      file_id BIGINT UNSIGNED NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'resource',
      relative_path VARCHAR(1024) NOT NULL,
      path_hash CHAR(64) NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      content_hash CHAR(64) NOT NULL,
      file_path VARCHAR(512) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_library_file_resource_path (file_id, role, path_hash),
      KEY idx_library_file_resources_path (file_path(191)),
      CONSTRAINT fk_library_file_resources_file FOREIGN KEY (file_id) REFERENCES library_files(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}