/** 追加可选模块形式，存量素材库保持 direct，不迁移素材 ID 或原有归属。 */
export async function addMaterialGroupHierarchy(conn) {
  for (const sql of [
    'ALTER TABLE material_groups ADD COLUMN parent_group_id BIGINT UNSIGNED NULL',
    "ALTER TABLE material_groups ADD COLUMN content_mode VARCHAR(20) NOT NULL DEFAULT 'direct'",
    'ALTER TABLE material_groups ADD COLUMN deleted_with_parent_id BIGINT UNSIGNED NULL',
    'ALTER TABLE material_groups ADD COLUMN name_scope BIGINT UNSIGNED GENERATED ALWAYS AS (COALESCE(parent_group_id, 0)) STORED',
  ]) {
    await conn.query(sql).catch((error) => {
      if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column/i.test(`${error?.message ?? ''}`)) throw error
    })
  }
  await conn.query('ALTER TABLE material_groups ADD KEY idx_material_groups_parent (parent_group_id, archived, deleted_at, sort_order, id)').catch((error) => {
    if (error?.code !== 'ER_DUP_KEYNAME') throw error
  })
  // 同父库内模块名唯一；根库以作用域 0 延续旧有全局重名约束。先建立新索引再移除旧索引。
  await conn.query('ALTER TABLE material_groups ADD UNIQUE KEY uniq_material_group_scope_name (name_scope, active_name)').catch((error) => {
    if (error?.code !== 'ER_DUP_KEYNAME') throw error
  })
  if (conn.driver === 'sqlite') await repairSqliteMaterialGroupNames(conn)
  await conn.query('ALTER TABLE material_groups DROP INDEX uniq_material_group_active_name').catch((error) => {
    if (error?.code !== 'ER_CANT_DROP_FIELD_OR_KEY') throw error
  })
}

/** 根库按直属分类隔离名称，子库仍只按父库隔离；生成列让移动、改名与恢复共用约束。 */
export async function addMaterialGroupCategoryNameScope(conn) {
  // 分类外键保留 ON DELETE SET NULL；MySQL 不允许该外键列作为 STORED 生成列的依赖。
  await conn.query('ALTER TABLE material_groups ADD COLUMN name_category_scope BIGINT UNSIGNED GENERATED ALWAYS AS (CASE WHEN parent_group_id IS NULL THEN COALESCE(category_id, 0) ELSE 0 END) VIRTUAL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column/i.test(`${error?.message ?? ''}`)) throw error
  })
  // 先建立包含分类的新约束，再移除旧的根库全局约束；中断重试也不会出现无约束窗口。
  await conn.query('ALTER TABLE material_groups ADD UNIQUE KEY uniq_material_group_location_name (name_scope, name_category_scope, active_name)').catch((error) => {
    if (error?.code !== 'ER_DUP_KEYNAME') throw error
  })
  await conn.query('ALTER TABLE material_groups DROP INDEX uniq_material_group_scope_name').catch((error) => {
    if (error?.code !== 'ER_CANT_DROP_FIELD_OR_KEY') throw error
  })
}

/** 沿用既有 SQLite 兼容策略：表内 UNIQUE 自动索引不能 DROP，事务重建并保留外键目标。 */
export async function repairSqliteMaterialGroupNames(conn) {
  const [schema] = await conn.query("SELECT type, name, sql FROM sqlite_master WHERE tbl_name = 'material_groups' AND sql IS NOT NULL")
  const table = schema.find((row) => row.type === 'table')
  if (!table || !/UNIQUE\s*\(\s*name\s*\)/i.test(table.sql)) return
  const [columns] = await conn.query('PRAGMA table_xinfo(material_groups)')
  const names = columns.filter((column) => Number(column.hidden ?? 0) === 0).map((column) => `"${column.name}"`).join(', ')
  const [sequences] = await conn.query("SELECT seq FROM sqlite_sequence WHERE name = 'material_groups'")
  // SQLite 迁移锁已开启事务；沿用分类表迁移的延迟外键与重建流程，不嵌套 BEGIN。
  await conn.query('PRAGMA defer_foreign_keys = ON')
  await conn.query('PRAGMA legacy_alter_table = ON')
  try {
    await conn.query('ALTER TABLE material_groups RENAME TO material_groups_v87')
    await conn.query(table.sql.replace(/UNIQUE\s*\(\s*name\s*\)\s*,?/i, ''))
    await conn.query(`INSERT INTO material_groups (${names}) SELECT ${names} FROM material_groups_v87`)
    const [versions] = await conn.query('PRAGMA schema_version')
    await conn.query('PRAGMA writable_schema = ON')
    await conn.query("UPDATE sqlite_schema SET sql = REPLACE(sql, 'material_groups_v87', 'material_groups') WHERE type = 'table' AND name <> 'material_groups_v87' AND sql LIKE '%material_groups_v87%'")
    await conn.query('PRAGMA writable_schema = OFF')
    await conn.query(`PRAGMA schema_version = ${Number(versions[0].schema_version) + 1}`)
    await conn.query('DROP TABLE material_groups_v87')
    for (const entry of schema) {
      if (entry.type !== 'table') await conn.query(entry.sql)
    }
    if (sequences.length) await conn.execute("UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = 'material_groups'", [Number(sequences[0].seq)])
    const [violations] = await conn.query('PRAGMA foreign_key_check')
    if (violations.length) throw new Error('素材库层级迁移后的外键校验失败')
  } finally {
    await conn.query('PRAGMA writable_schema = OFF')
    await conn.query('PRAGMA legacy_alter_table = OFF')
  }
}