import { materialFileGroupSql } from './material-hierarchy.mjs'
import { randomUUID } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import { assertLibraryQuota, resolveLibraryFilePath } from '../media/library-files.mjs'
import { withNamedLock } from '../utils/named-lock.mjs'
import { buildLibraryFilePreview } from './library-file-preview.mjs'
import { removeUnreferencedLibraryFilePaths } from './library-file-backup.mjs'
import {
  LIBRARY_FILE_CONVERSION_TIMEOUT_MS, LIBRARY_FILE_MAX_RESOURCES, LIBRARY_FILE_PREVIEW_CONCURRENCY,
  LIBRARY_FILE_PREVIEW_POLL_MS, LIBRARY_FILE_PREVIEW_QUEUE_LIMIT,
} from './library-file-config.mjs'

let previewChangeListener = () => undefined
export function setLibraryFilePreviewChangeListener(listener) { previewChangeListener = listener }

export async function upsertLibraryResources(conn, fileId, resources) {
  for (let offset = 0; offset < resources.length; offset += 200) {
    const batch = resources.slice(offset, offset + 200)
    await conn.query(`INSERT INTO library_file_resources
      (file_id, role, relative_path, path_hash, file_name, mime_type, file_size, content_hash, file_path)
      VALUES ? ON DUPLICATE KEY UPDATE file_name = VALUES(file_name), mime_type = VALUES(mime_type),
        file_size = VALUES(file_size), content_hash = VALUES(content_hash), file_path = VALUES(file_path)`,
    [batch.map((resource) => [fileId, resource.role, resource.relative_path, resource.path_hash, resource.file_name,
      resource.mime_type, resource.file_size, resource.content_hash, resource.file_path])])
  }
}

async function removeGenerated(paths) {
  await Promise.allSettled(paths.map((storedPath) => unlink(resolveLibraryFilePath(storedPath))))
}

export function createLibraryFilePreviewQueue(withConnection) {
  const queued = new Set()
  const queue = []
  let active = 0
  let polling = false
  const enqueue = (id) => {
    if (queued.has(id) || queue.length >= LIBRARY_FILE_PREVIEW_QUEUE_LIMIT) return
    queued.add(id); queue.push(id); drain()
  }
  const poll = async () => {
    if (polling || queue.length >= LIBRARY_FILE_PREVIEW_QUEUE_LIMIT) return
    polling = true
    try {
      // 状态在数据库中持久化：进程中断留下的 processing 租约到期后也会重新领取。
      const rows = await withConnection(async (conn) => (await conn.query(`SELECT f.id FROM library_files f
        INNER JOIN material_groups g ON g.id = f.group_id
        WHERE f.deleted_at IS NULL AND ${materialFileGroupSql()} AND (f.preview_status = 'pending'
          OR (f.preview_status = 'processing' AND (f.preview_lease_until IS NULL OR f.preview_lease_until < CURRENT_TIMESTAMP)))
        ORDER BY f.id ASC LIMIT ?`, [LIBRARY_FILE_PREVIEW_QUEUE_LIMIT]))[0])
      for (const row of rows) enqueue(Number(row.id))
    } catch (error) {
      // 尚未完成数据库配置时不阻塞启动；后续有界轮询会自行恢复。
      if (!/数据库|configuration|not configured|no such table|doesn't exist/i.test(error.message)) console.warn(`[library-files] ${error.message}`)
    } finally { polling = false }
  }
  async function drain() {
    while (active < LIBRARY_FILE_PREVIEW_CONCURRENCY && queue.length) {
      const id = queue.shift()
      active += 1
      void run(id).catch((error) => console.warn(`[library-files] ${error.message}`)).finally(() => {
        active -= 1; queued.delete(id); void drain()
      })
    }
  }
  async function run(id) {
    const lease = randomUUID()
    const expires = new Date(Date.now() + LIBRARY_FILE_CONVERSION_TIMEOUT_MS + 30_000).toISOString().slice(0, 23).replace('T', ' ')
    const snapshot = await withConnection(async (conn) => {
      const [claimed] = await conn.execute(`UPDATE library_files SET preview_status = 'processing', preview_lease_token = ?, preview_lease_until = ?
        WHERE id = ? AND deleted_at IS NULL AND (preview_status = 'pending' OR (preview_status = 'processing'
          AND (preview_lease_until IS NULL OR preview_lease_until < CURRENT_TIMESTAMP)))`, [lease, expires, id])
      if (!claimed.affectedRows) return null
      const [[file]] = await conn.execute(`SELECT f.* FROM library_files f INNER JOIN material_groups g ON g.id = f.group_id
        WHERE f.id = ? AND ${materialFileGroupSql()} AND f.deleted_at IS NULL LIMIT 1`, [id])
      if (!file) return null
      const [resources] = await conn.query('SELECT * FROM library_file_resources WHERE file_id = ? ORDER BY id ASC LIMIT ?', [id, LIBRARY_FILE_MAX_RESOURCES])
      return { file, resources }
    })
    if (!snapshot) return
    let result
    let writtenPaths = []
    let published = false
    try {
      // 文件 I/O、解包、公网归档和独立 Office 进程均在数据库连接租约之外。
      result = await buildLibraryFilePreview(snapshot.file, snapshot.resources)
      writtenPaths = result.resources.map((resource) => resource.file_path)
      const committed = await withConnection((conn) => withNamedLock(conn, 'library-file-quota', 5, async () => {
        await conn.beginTransaction()
        try {
          const [[current]] = await conn.execute(`SELECT f.id, f.metadata_json FROM library_files f INNER JOIN material_groups g ON g.id = f.group_id
            WHERE f.id = ? AND f.revision = ? AND f.preview_lease_token = ? AND f.deleted_at IS NULL AND ${materialFileGroupSql()} FOR UPDATE`,
          [id, snapshot.file.revision, lease])
          if (!current) { await conn.rollback(); return false }
          const resourceKeys = new Set(snapshot.resources.map((resource) => `${resource.role}:${resource.path_hash}`))
          for (const resource of result.resources) resourceKeys.add(`${resource.role}:${resource.path_hash}`)
          if (resourceKeys.size > LIBRARY_FILE_MAX_RESOURCES) throw new Error('派生预览和资源包超过资源数量限制')
          await upsertLibraryResources(conn, id, result.resources)
          const currentMetadata = JSON.parse(current.metadata_json || '{}')
          const metadata = { ...result.metadata, resourceRequestIds: currentMetadata.resourceRequestIds || result.metadata.resourceRequestIds }
          await conn.execute(`UPDATE library_files SET preview_kind = ?, preview_status = ?, preview_error = ?, preview_path = ?,
            outline_json = ?, metadata_json = ?, preview_lease_token = NULL, preview_lease_until = NULL,
            revision = revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [result.kind, result.status, result.error || null, result.previewPath, JSON.stringify(result.outline), JSON.stringify(metadata), id])
          await assertLibraryQuota(conn, 0)
          await conn.commit()
          published = true
          return true
        } catch (error) { await conn.rollback(); throw error }
      }))
      if (!committed) await removeGenerated(writtenPaths)
      else {
        const replacedPaths = snapshot.resources.filter((old) => result.resources.some((resource) => resource.role === old.role && resource.path_hash === old.path_hash && resource.file_path !== old.file_path)).map((resource) => resource.file_path)
        if (snapshot.file.preview_path && snapshot.file.preview_path !== result.previewPath) replacedPaths.push(snapshot.file.preview_path)
        if (replacedPaths.length) await withConnection((conn) => removeUnreferencedLibraryFilePaths(conn, replacedPaths)).catch((error) => console.warn(`[library-files] ${error.message}`))
        previewChangeListener(id)
      }
    } catch (error) {
      // 发布后的文件已被数据库引用；回收/通知失败只能保留并记录，不能按未发布产物删除。
      if (published) { console.warn(`[library-files] ${error.message}`); return }
      await removeGenerated([...writtenPaths, ...(error.libraryWrittenPaths || [])])
      await withConnection((conn) => conn.execute(`UPDATE library_files SET preview_status = 'failed', preview_error = ?,
        preview_lease_token = NULL, preview_lease_until = NULL, revision = revision + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND revision = ? AND preview_lease_token = ? AND deleted_at IS NULL`,
      [`${error.message}。原文件已保留，可下载或重试。`.slice(0, 10_000), id, snapshot.file.revision, lease]))
      previewChangeListener(id)
    }
  }
  const timer = setInterval(() => { void poll() }, LIBRARY_FILE_PREVIEW_POLL_MS)
  timer.unref?.()
  return { enqueue, poll, stop: () => clearInterval(timer) }
}