// 中文注释：一致性读取结束后可提前释放事务，媒体 I/O 仍在调用方继续；释放后失败不回滚已提交快照。
export async function withConsistentBackupSnapshot(conn, collect) {
  await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
  await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT')
  let snapshotActive = true
  const releaseSnapshot = async () => {
    if (!snapshotActive) return
    await conn.commit()
    snapshotActive = false
  }
  try {
    const result = await collect(releaseSnapshot)
    await releaseSnapshot()
    return result
  } catch (error) {
    if (snapshotActive) await conn.rollback().catch(() => undefined)
    throw error
  }
}