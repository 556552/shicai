import { createMysqlConnection } from './connection.mjs'
import { withSchemaMigrationLock } from './migrations.mjs'
import { SCHEMA_MIGRATIONS } from '../runtime/schema.mjs'

// 只回退可重算的投影登记，保留向后兼容的触发器、索引和数据。
const target = JSON.parse(process.argv[2])
const version = target.at(-1)?.version
const manifest = (last) => SCHEMA_MIGRATIONS.filter((entry) => entry.version <= last)
  .map(({ version, name, fingerprint }) => ({ version, name, fingerprint }))
if (![91, 92].includes(version) || JSON.stringify(target) !== JSON.stringify(manifest(version))) {
  throw new Error('回滚点迁移清单不匹配，已停止切换')
}
const env = process.env
const db = await createMysqlConnection({
  driver: 'mysql', host: env.DB_HOST, port: Number(env.DB_PORT), database: env.DB_NAME,
  user: 'root', password: env.MYSQL_ROOT_PASSWORD,
})
try {
  await withSchemaMigrationLock(db, async () => {
    const [rows] = await db.query('SELECT version, name, fingerprint FROM schema_migrations ORDER BY version')
    const current = rows.at(-1)?.version
    if (![91, 92, 93].includes(current) || JSON.stringify(rows) !== JSON.stringify(manifest(current))) {
      throw new Error('数据库迁移清单不匹配，已停止切换')
    }
    if (current <= version) return
    const [result] = await db.execute('DELETE FROM schema_migrations WHERE version > ? AND version <= ?', [version, current])
    if (result.affectedRows !== current - version) throw new Error('迁移版本已变化，停止回滚')
  })
} finally {
  await db.end()
}