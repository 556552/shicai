import { createMysqlConnection } from './connection.mjs'
import { withSchemaMigrationLock } from './migrations.mjs'

// 只允许回退可重算的附加投影。保留触发器与数据，下次升级由 92 在迁移锁内重建。
const target = JSON.parse(process.argv[2])
if (target.at(-1)?.version !== 91) throw new Error('仅支持汇总投影回退到 91')
const env = process.env
const db = await createMysqlConnection({
  driver: 'mysql', host: env.DB_HOST, port: Number(env.DB_PORT), database: env.DB_NAME,
  user: 'root', password: env.MYSQL_ROOT_PASSWORD,
})
try {
  await withSchemaMigrationLock(db, async () => {
    const [rows] = await db.query('SELECT version, name, fingerprint FROM schema_migrations ORDER BY version')
    if (rows.at(-1)?.version <= 91) return
    const extra = rows.pop()
    if (extra?.version !== 92 || extra.name !== 'transactional_material_catalog_totals'
      || extra.fingerprint !== 'schema-v92-20270101-r1' || JSON.stringify(rows) !== JSON.stringify(target)) {
      throw new Error('回滚点迁移清单不匹配，已停止切换')
    }
    const [result] = await db.execute('DELETE FROM schema_migrations WHERE version = ? AND name = ? AND fingerprint = ?',
      [extra.version, extra.name, extra.fingerprint])
    if (result.affectedRows !== 1) throw new Error('迁移版本已变化，停止回滚')
  })
} finally {
  await db.end()
}