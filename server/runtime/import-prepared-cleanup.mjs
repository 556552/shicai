import { lstat, opendir, rmdir, unlink, utimes } from 'node:fs/promises'
import path from 'node:path'
import { dataDir, IMPORT_STAGING_TTL_MS } from './config.mjs'
import { withLibraryFileBackupLease } from './library-file-backup.mjs'

const inactiveStatuses = new Set(['pending', 'preparing', 'queued', 'paused', 'completed', 'failed', 'cancelled', 'rolled_back'])
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const assetName = '[a-f0-9]{24}-[a-f0-9]{8}(?:-thumb)?\\.(?:jpg|png|webp|gif)'
const assetPattern = new RegExp(`^(?:${assetName}|\\.${assetName}\\.\\d+\\.[a-f0-9]{12}\\.tmp)$`, 'i')
const cleanupBatchSize = 32

async function directoryKind(directory) {
  const info = await lstat(directory).catch((error) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  return !info ? 'missing' : info.isDirectory() ? 'directory' : 'other'
}

async function safeUnlink(filePath) {
  await unlink(filePath).catch((error) => { if (error.code !== 'ENOENT') throw error })
}

// 枚举与逐文件 stat 在写租约外；异常目录和未知内容只保留，不跟随链接。
async function inspectJob(rootDir, sessionId, jobId) {
  const parent = path.join(rootDir, 'uploads', 'materials', 'import-prepared')
  const sessionDir = path.join(parent, `${sessionId}`)
  const jobDir = path.join(sessionDir, jobId)
  for (const directory of [parent, sessionDir, jobDir]) {
    const kind = await directoryKind(directory)
    if (kind !== 'directory') return { jobDir, paths: [], unknown: kind === 'other', missing: kind === 'missing' }
  }
  const entries = await opendir(jobDir)
  const paths = []
  let unknown = false
  for await (const entry of entries) {
    if (!entry.isFile() || !assetPattern.test(entry.name)) { unknown = true; continue }
    const fullPath = path.join(jobDir, entry.name)
    const info = await lstat(fullPath).catch((error) => { if (error.code !== 'ENOENT') throw error })
    if (!info?.isFile()) { unknown = true; continue }
    paths.push({ fullPath, relative: path.posix.join('uploads', 'materials', 'import-prepared', `${sessionId}`, jobId, entry.name) })
  }
  return { jobDir, paths, unknown, missing: false }
}

// 每批重新锁定会话与凭证；引用检查及最多 32 次删除须留在锁内，避免与接管/提交交错。
async function cleanupBatch(conn, sessionId, jobId, paths) {
  return withLibraryFileBackupLease(conn, async () => {
    await conn.beginTransaction()
    try {
      const [sessions] = await conn.execute('SELECT status FROM import_sessions WHERE id = ? FOR UPDATE', [sessionId])
      if (!sessions.length || !inactiveStatuses.has(sessions[0].status)) { await conn.rollback(); return null }
      const [records] = await conn.execute(
        'SELECT action, payload_json FROM import_audit_logs WHERE session_id = ? AND action IN (?, ?) FOR UPDATE',
        [sessionId, `is:${jobId}`, `ic:${jobId}`],
      )
      const actions = new Set(records.map((record) => record.action))
      if (!actions.has(`is:${jobId}`)) { await conn.rollback(); return null }
      const committed = actions.has(`ic:${jobId}`)
      let retained = new Set()
      if (committed) {
        try {
          const rawPayload = records.find((record) => record.action === `ic:${jobId}`)?.payload_json
          if (typeof rawPayload !== 'string' || Buffer.byteLength(rawPayload) > 4 * 1024 * 1024) throw new Error('invalid retained paths')
          const payload = JSON.parse(rawPayload)
          const prefix = `uploads/materials/import-prepared/${sessionId}/${jobId}/`
          if (!Array.isArray(payload?.retainedPaths) || payload.retainedPaths.some((value) =>
            typeof value !== 'string' || !value.startsWith(prefix) || !assetPattern.test(value.slice(prefix.length)))) throw new Error('invalid retained paths')
          retained = new Set(payload.retainedPaths)
        } catch {
          // 无法区分已发布路径；保留文件与标记以便核查。
          await conn.rollback()
          return null
        }
      }
      const referenced = new Set()
      if (paths.length) {
        const batch = paths.map((entry) => entry.relative)
        const placeholders = batch.map(() => '?').join(',')
        for (const table of ['material_assets', 'generation_history_assets', 'background_assets']) {
          const [rows] = await conn.execute(
            `SELECT file_path, thumbnail_path FROM ${table} WHERE file_path IN (${placeholders}) OR thumbnail_path IN (${placeholders}) FOR UPDATE`,
            [...batch, ...batch],
          )
          for (const row of rows) { if (row.file_path) referenced.add(row.file_path); if (row.thumbnail_path) referenced.add(row.thumbnail_path) }
        }
      }
      for (const entry of paths) {
        // 已提交路径可能正被旧快照或其他事务复制，不能仅凭当前引用数删除。
        if (!retained.has(entry.relative) && !referenced.has(entry.relative)) await safeUnlink(entry.fullPath)
      }
      const unexpectedReference = [...referenced].some((value) => !retained.has(value))
      await conn.commit()
      return { committed, unexpectedReference }
    } catch (error) {
      await conn.rollback().catch(() => undefined)
      throw error
    }
  })
}

/** 只回收明确登记且过期的批次；无法确认会话或登记状态时保留文件。 */
export async function cleanupPreparedImports({ withConnection, rootDir = dataDir, ttlMs = IMPORT_STAGING_TTL_MS, now = Date.now() }) {
  const journalRoot = path.join(rootDir, 'uploads', 'import-prepared-journal')
  if (await directoryKind(journalRoot) !== 'directory') return
  const sessions = await opendir(journalRoot)
  for await (const session of sessions) {
    if (!session.isDirectory() || !/^[1-9]\d*$/.test(session.name) || !Number.isSafeInteger(Number(session.name))) continue
    const sessionDir = path.join(journalRoot, session.name)
    if (await directoryKind(sessionDir) !== 'directory') continue
    const markers = await opendir(sessionDir)
    for await (const marker of markers) {
      if (!marker.isFile() || !uuidPattern.test(marker.name)) continue
      const markerPath = path.join(sessionDir, marker.name)
      const info = await lstat(markerPath).catch((error) => { if (error.code !== 'ENOENT') throw error })
      if (!info?.isFile() || now - info.mtimeMs < ttlMs) continue
      try {
        const inspected = await inspectJob(rootDir, Number(session.name), marker.name)
        if (inspected.unknown) continue
        let completed = true
        let committed = false
        let unexpectedReference = false
        // 空目录也要核对凭证，不能仅凭文件不存在移除标记。
        for (let offset = 0; offset < Math.max(1, inspected.paths.length); offset += cleanupBatchSize) {
          const paths = inspected.paths.slice(offset, offset + cleanupBatchSize)
          const result = await withConnection((conn) => cleanupBatch(conn, Number(session.name), marker.name, paths))
          if (!result) { completed = false; break }
          committed = result.committed
          unexpectedReference ||= result.unexpectedReference
        }
        if (!completed) continue
        if (!inspected.missing) await rmdir(inspected.jobDir).catch((error) => {
          if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error
        })
        if (committed && !unexpectedReference) await safeUnlink(markerPath)
        else if (!committed) {
          // 延迟复扫，旧 worker 晚到写入仍能被回收，避免每小时重复扫描空目录。
          await utimes(markerPath, new Date(now), new Date(now)).catch((error) => { if (error.code !== 'ENOENT') throw error })
        }
      } catch (error) {
        // 单个无法回收的批次保留标记，不阻断其他批次；下轮继续重试。
        console.warn(`[import-prepared] 回收失败：${error.message}`)
      }
    }
  }
}