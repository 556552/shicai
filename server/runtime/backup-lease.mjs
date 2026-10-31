import { AsyncLocalStorage } from 'node:async_hooks'
import { createMysqlConnection } from '../db/connection.mjs'
import { readDbConfig } from '../db/config.mjs'
import { httpError } from '../utils/errors.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

const maxConcurrent = readNumberEnv('BACKUP_MAX_CONCURRENT', 1, { integer: true, min: 1, max: 8 })
let active = 0
const backupScope = new AsyncLocalStorage()

/** 在领取数据库/GC锁之前入场；不让重复下载形成持有大快照的无界队列。 */
export function reserveBackupCapacity() {
  if (backupScope.getStore()?.active) return () => undefined
  if (active >= maxConcurrent) throw httpError('备份任务繁忙，请稍后重试', 429)
  active += 1
  let released = false
  return () => { if (!released) { released = true; active -= 1 } }
}

export async function createBackupLeaseConnection() {
  const config = await readDbConfig()
  return config.driver === 'mysql' ? createMysqlConnection(config) : { driver: 'sqlite' }
}

/** 嵌套采集共用许可，完整ZIP的manifest/压缩/落盘结束后才允许下一个备份进入。 */
export async function withBackupCapacity(handler) {
  if (backupScope.getStore()?.active) return handler()
  const release = reserveBackupCapacity()
  const scope = { active: true }
  try { return await backupScope.run(scope, handler) }
  finally { scope.active = false; release() }
}