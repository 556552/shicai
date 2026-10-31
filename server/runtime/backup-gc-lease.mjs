// 文件库和图片域共用备份租约；媒体回收只在快照已不再读取旧路径时执行。
const BACKUP_GC_LOCK = 'library-file-backup-gc'
let localLeaseHeld = false
const localLeaseWaiters = []

export async function acquireBackupGcLease(conn, waitSeconds) {
  if (conn.driver === 'mysql') {
    const [[row]] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [BACKUP_GC_LOCK, waitSeconds])
    if (Number(row?.acquired) !== 1) return null
    return () => conn.query('SELECT RELEASE_LOCK(?) AS released', [BACKUP_GC_LOCK]).catch(() => undefined)
  }
  // 桌面 SQLite 的多个连接共享同一进程锁；GC 不排队，备份按次序领取。
  if (localLeaseHeld) {
    if (!waitSeconds) return null
    await new Promise((resolve) => localLeaseWaiters.push(resolve))
  } else localLeaseHeld = true
  return () => { const next = localLeaseWaiters.shift(); if (next) next(); else localLeaseHeld = false }
}