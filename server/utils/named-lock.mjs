// 中文注释：MySQL GET_LOCK 按连接持有；SQLite 兼容层永远返回 acquired=1，不能当作并发证据。
export async function withNamedLock(conn, name, timeoutSec, handler) {
  const lockName = `${name}`.slice(0, 64)
  let lockAcquired = conn.driver !== 'mysql'
  if (!lockAcquired) {
    const [rows] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [lockName, timeoutSec])
    lockAcquired = Number(rows[0]?.acquired ?? 0) === 1
    if (!lockAcquired) throw new Error('资源正在被其他操作占用，请稍后重试')
  }
  try {
    return await handler()
  } finally {
    if (conn.driver === 'mysql' && lockAcquired) {
      try {
        await conn.query('SELECT RELEASE_LOCK(?) AS released', [lockName])
      } catch (error) {
        // 释放失败时锁仍绑在这条连接上；销毁后池不会再把它发给别的请求。
        console.error(`[named-lock] 释放 ${lockName} 失败，已销毁连接：${error?.message ?? error}`)
        try { conn.destroy?.() } catch { /* 销毁失败不能掩盖原来的业务结果。 */ }
      }
    }
  }
}
