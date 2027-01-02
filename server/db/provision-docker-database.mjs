import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createMysqlConnection } from './connection.mjs'
import { runSchemaMigrations } from './migrations.mjs'
import { SCHEMA_MIGRATIONS } from '../runtime/schema.mjs'
import { ensurePrivateFileMode, writePrivateTextFile } from '../utils/private-files.mjs'

const host = process.env.DB_HOST?.trim() || 'db'
const port = Number(process.env.DB_PORT || 3306)
const database = process.env.DB_NAME?.trim() || 'random_token_studio'
const user = process.env.DB_USER?.trim() || 'random_token_studio_app'
const rootPassword = process.env.MYSQL_ROOT_PASSWORD || ''
const passwordFile = process.env.DB_PASSWORD_FILE?.trim() || '/app/server-data/mysql-app-password'
const dbConfigFile = process.env.DB_CONFIG_FILE?.trim() || '/app/server-data/mysql-config.json'

if (!rootPassword) throw new Error('MYSQL_ROOT_PASSWORD 不能为空')
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('DB_PORT 不正确')
if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME 只能包含英文字母、数字和下划线')
if (!/^[A-Za-z0-9_]+$/.test(user)) throw new Error('DB_USER 只能包含英文字母、数字和下划线')

async function applicationPassword() {
  if (process.env.DB_PASSWORD) return process.env.DB_PASSWORD
  if (user.toLowerCase() === 'root') return rootPassword
  try {
    const password = (await readFile(passwordFile, 'utf8')).trim()
    if (password) {
      await ensurePrivateFileMode(passwordFile)
      return password
    }
  } catch {
    // 首次部署还没有应用账号密码，下面生成并持久化。
  }
  const password = randomBytes(32).toString('base64url')
  await writePrivateTextFile(passwordFile, `${password}\n`)
  return password
}

const password = await applicationPassword()
const conn = await createMysqlConnection({ driver: 'mysql', host, port, user: 'root', password: rootPassword, database }, false)
try {
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  // 仅在短生命周期初始化容器中执行 DDL，业务账号无需全局权限，也不修改 binlog 策略。
  await conn.query(`USE \`${database}\``)
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS, { verifyCatalog: true })
  if (user.toLowerCase() !== 'root') {
    const account = [user, '%']
    // 中文注释：此脚本只在短生命周期初始化容器中运行，业务容器不会获得 root 凭据。
    await conn.query('CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?', [...account, password])
    await conn.query('ALTER USER ?@? IDENTIFIED BY ?', [...account, password])
    await conn.query(`GRANT ALL PRIVILEGES ON \`${database}\`.* TO ?@?`, account)
  }
  // 中文注释：覆盖旧版可能保存的 root 配置，避免升级后仍在共享目录残留最高权限凭据。
  await writePrivateTextFile(dbConfigFile, `${JSON.stringify({ host, port, user, password, database }, null, 2)}\n`)
} finally {
  await conn.end()
}
