import { lockMaterialContentGroups, materialFileGroupSql } from '../runtime/material-hierarchy.mjs'
import { createHash } from 'node:crypto'
import { unlink } from 'node:fs/promises'
import {
  assertLibraryQuota, libraryFileRowToDto, libraryMimeForName,
  libraryResourceRowToDto, resolveLibraryFilePath, storeLibraryFileFromPath,
} from '../media/library-files.mjs'
import {
  LIBRARY_FILE_ARCHIVE_EXTERNAL, LIBRARY_FILE_BUNDLE_MAX_BYTES, LIBRARY_FILE_MAX_BYTES,
  LIBRARY_FILE_MAX_RESOURCES, LIBRARY_FILE_TEXT_MAX_BYTES, LIBRARY_FILE_MAX_DIRECTORIES, LIBRARY_FILE_TEXT_ENCODING, LIBRARY_FILE_READ_SESSION_TTL_MS,
} from '../runtime/library-file-config.mjs'
import { libraryDirectories } from '../runtime/library-file-directories.mjs'
import { renewLibraryReadSession } from '../runtime/library-file-read-sessions.mjs'
import { readLibraryText } from '../runtime/library-file-text.mjs'
import { MAX_ZIP_RESTORE_BYTES, LIBRARY_FILE_BACKUP_MAX_BYTES, MAX_JSON_BODY_BYTES } from '../runtime/config.mjs'
import { safeLibraryRelativePath } from '../runtime/library-file-archive.mjs'
import { libraryOfficeCapability } from '../runtime/library-file-conversion.mjs'
import { createLibraryFilePreviewQueue, upsertLibraryResources } from '../runtime/library-file-jobs.mjs'
import { libraryPreviewKind } from '../runtime/library-file-preview.mjs'
import { withNamedLock } from '../utils/named-lock.mjs'
import { httpError } from '../utils/errors.mjs'
import { removeUnreferencedLibraryFilePaths, startLibraryFileGc } from '../runtime/library-file-backup.mjs'

// Symbol 不可经 JSON 伪造，只有已鉴权、受限流式上传路由能够传入临时文件。
export const BINARY_LIBRARY_UPLOAD = Symbol('library-file-upload')
const digest = (value) => createHash('sha256').update(value).digest('hex')
const json = (value, fallback) => { try { return JSON.parse(value || 'null') ?? fallback } catch { return fallback } }

export function createLibraryFilesRepository(ctx) {
  const { withConfiguredConn, actorLabel, writeOperationJournal } = ctx
  const queue = createLibraryFilePreviewQueue(withConfiguredConn)
  startLibraryFileGc(withConfiguredConn)
  const ensureGroup = async (conn, groupId, forUpdate = false) => {
    if (forUpdate) await lockMaterialContentGroups(conn, [groupId], { allowArchivedRoot: true })
    const [[group]] = await conn.execute(`SELECT g.id FROM material_groups g WHERE g.id = ? AND ${materialFileGroupSql()} LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`, [groupId])
    if (!group) throw httpError('素材库不存在或已删除', 404)
  }
  const activeFile = async (conn, id, includeDeleted = false, forUpdate = false) => {
    const [[file]] = await conn.execute(`SELECT f.* FROM library_files f INNER JOIN material_groups g ON g.id = f.group_id
      WHERE f.id = ? AND ${materialFileGroupSql()}${includeDeleted ? '' : ' AND f.deleted_at IS NULL'} LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`, [id])
    if (!file) throw httpError('文件不存在或已删除', 404)
    return file
  }
  const detail = async (id, previousSession) => {
    const { file, resources, readSession } = await withConfiguredConn(async (conn) => {
      const file = await activeFile(conn, id)
      const [resources] = await conn.query('SELECT * FROM library_file_resources WHERE file_id = ? ORDER BY id ASC', [id])
      const readSession = await renewLibraryReadSession(conn, id, previousSession)
      return { file, resources, readSession }
    })
    if (file.preview_status === 'pending') queue.enqueue(id)
    const metadata = json(file.metadata_json, {})
    metadata.directories = libraryDirectories(metadata.directories || [], resources.map((resource) => resource.relative_path), Infinity)
    const ticket = `session.${readSession}`
    const originalUrl = `/api/library-files/${id}/original?ticket=${encodeURIComponent(ticket)}`
    const previewResource = file.preview_path ? resources.find((resource) => resource.file_path === file.preview_path) : null
    const previewUrl = !previewResource && file.preview_kind === 'html' ? `/api/library-files/${id}/reading?format=html&ticket=${encodeURIComponent(ticket)}` : previewResource ? `/api/library-files/${id}/preview?ticket=${encodeURIComponent(ticket)}` : originalUrl
    const previewMimeType = previewResource?.mime_type || file.mime_type
    const response = { readSession, readSessionTtlMs: LIBRARY_FILE_READ_SESSION_TTL_MS, file: libraryFileRowToDto(file), resources: resources.map((row) => libraryResourceRowToDto(row, ticket)),
      outline: json(file.outline_json, []), originalUrl, previewUrl, metadata,
      preview: { kind: file.preview_kind, status: file.preview_status, url: previewUrl, error: file.preview_error || '',
        textReadable: Number(previewResource?.file_size ?? file.file_size) <= LIBRARY_FILE_TEXT_MAX_BYTES && file.preview_status === 'ready',
        textMaxBytes: LIBRARY_FILE_TEXT_MAX_BYTES, mimeType: previewMimeType, resourcePath: metadata.primaryRelativePath || file.relative_path } }
    if (['markdown', 'text'].includes(file.preview_kind)) {
      const storedPath = file.preview_path || file.file_path
      const contentSize = previewResource?.file_size ?? file.file_size
      if (Number(contentSize) <= LIBRARY_FILE_TEXT_MAX_BYTES && file.preview_status === 'ready') {
        try { response.content = await readLibraryText(resolveLibraryFilePath(storedPath)) } catch { response.content = undefined }
      }
    }
    return response
  }
  const journal = (conn, action, file, req, extra = {}) => writeOperationJournal(conn, {
    action, targetType: 'library_file', actorLabel: actorLabel(req), reversible: false,
    summary: `${action}：${file.file_name}`, payload: { fileId: Number(file.id), groupId: Number(file.group_id), ...extra },
  })

  return {
    async list_library_files(payload) {
      const groupId = Number(payload.groupId)
      const limit = Math.max(1, Math.min(200, Number(payload.limit) || 50))
      const offset = Math.max(0, Math.min(100_000, Number(payload.offset) || 0))
      const status = payload.status || 'active'
      const query = `${payload.query || ''}`
      const result = await withConfiguredConn(async (conn) => {
        await ensureGroup(conn, groupId)
        const where = `group_id = ?${status === 'all' ? '' : status === 'deleted' ? ' AND deleted_at IS NOT NULL' : ' AND deleted_at IS NULL'}${query ? ' AND (file_name LIKE ? OR relative_path LIKE ?)' : ''}`
        const parameters = [groupId, ...(query ? [`%${query}%`, `%${query}%`] : [])]
        const [[count]] = await conn.query(`SELECT COUNT(*) AS total_count FROM library_files WHERE ${where}`, parameters)
        const [rows] = await conn.query(`SELECT id, group_id, file_name, relative_path, mime_type, file_size, content_hash, preview_kind, preview_status, preview_error, created_at, updated_at, deleted_at, revision FROM library_files WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, [...parameters, limit, offset])
        return { items: rows.map(libraryFileRowToDto), total: Number(count.total_count), hasMore: offset + rows.length < Number(count.total_count), limit, offset }
      })
      void queue.poll()
      return result
    },

    async get_library_file(payload) { return detail(Number(payload.id), payload.readSession) },

    async update_library_file_directories(payload, req) {
      let changed = false
      await withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const file = await activeFile(conn, payload.id, false, true)
          const metadata = json(file.metadata_json, {})
          const directories = libraryDirectories([...(metadata.directories || []), ...(payload.directories || [])])
          changed = JSON.stringify(directories) !== JSON.stringify(metadata.directories || [])
          if (changed) {
            await conn.execute(`UPDATE library_files SET metadata_json = ?, revision = revision + 1,
              preview_status = CASE WHEN preview_status = 'processing' THEN 'pending' ELSE preview_status END,
              preview_lease_token = NULL, preview_lease_until = NULL WHERE id = ?`, [JSON.stringify({ ...metadata, directories }), file.id])
            await journal(conn, 'update_library_file_directories', file, req)
          }
          await conn.commit()
        } catch (error) { await conn.rollback(); throw error }
      })
      if (changed) queue.enqueue(Number(payload.id))
      return { message: '文件目录已保存' }
    },

    async load_library_file_capabilities() {
      return { maxJsonRestoreBytes: MAX_JSON_BODY_BYTES, maxZipRestoreBytes: MAX_ZIP_RESTORE_BYTES, maxBackupFileBytes: LIBRARY_FILE_BACKUP_MAX_BYTES, readSessionTtlMs: LIBRARY_FILE_READ_SESSION_TTL_MS, maxTextBytes: LIBRARY_FILE_TEXT_MAX_BYTES, textEncoding: LIBRARY_FILE_TEXT_ENCODING, maxDirectories: LIBRARY_FILE_MAX_DIRECTORIES, maxFileBytes: LIBRARY_FILE_MAX_BYTES, maxBundleBytes: LIBRARY_FILE_BUNDLE_MAX_BYTES, maxResources: LIBRARY_FILE_MAX_RESOURCES,
        archiveExternalResources: LIBRARY_FILE_ARCHIVE_EXTERNAL, office: await libraryOfficeCapability(),
        supportedPreviewKinds: ['markdown', 'pdf', 'image', 'audio', 'video', 'text', 'archive', 'html'],
        originalFilesPreserved: true, officeLayoutNote: 'Office PDF 保留分页版式；DOCX 阅读副本不保证复杂版式完全一致。' }
    },

    async upload_library_file(payload, req) {
      const sourcePath = payload[BINARY_LIBRARY_UPLOAD]
      if (!sourcePath) throw httpError('请使用文件流式上传入口', 400)
      const relativePath = safeLibraryRelativePath(payload.relativePath, payload.name)
      const directories = libraryDirectories(payload.directories || [], [relativePath])
      const mimeType = libraryMimeForName(payload.name)
      if (payload.parentFileId && payload.role === 'snapshot' && !['application/pdf', 'text/html'].includes(mimeType)) throw httpError('版式快照支持 PDF 或 HTML 文件', 415)
      const stored = await storeLibraryFileFromPath(sourcePath, { name: payload.name })
      let committed = false
      let storedReferenced = false
      let shouldQueue = true
      const replacedPaths = []
      let saved
      try {
        saved = await withConfiguredConn((conn) => withNamedLock(conn, 'library-file-quota', 5, async () => {
          await conn.beginTransaction()
          try {
            await ensureGroup(conn, payload.groupId, true)
            let id
            if (payload.parentFileId) {
              const parent = await activeFile(conn, payload.parentFileId, false, true)
              if (Number(parent.group_id) !== Number(payload.groupId)) throw httpError('关联文件不属于目标素材库', 400)
              const parentMetadata = json(parent.metadata_json, {})
              const mergedDirectories = libraryDirectories([...(parentMetadata.directories || []), ...directories])
              const directoriesChanged = JSON.stringify(mergedDirectories) !== JSON.stringify(parentMetadata.directories || [])
              parentMetadata.directories = mergedDirectories
              const resourceRequestIds = Object.assign(Object.create(null), parentMetadata.resourceRequestIds || {})
              const recorded = payload.requestId && resourceRequestIds[payload.requestId]
              if (recorded && (recorded.sha256 !== stored.sha256 || recorded.path !== relativePath || recorded.role !== payload.role || recorded.name !== payload.name)) {
                throw httpError('资源上传请求编号已用于不同内容或路径', 409)
              }
              if (recorded) {
                // 已确认的请求重放不覆盖后续资源版本；当前父文件即为持久化确认结果。
                if (directoriesChanged) await conn.execute(`UPDATE library_files SET metadata_json = ?, revision = revision + 1,
                  preview_status = CASE WHEN preview_status = 'processing' THEN 'pending' ELSE preview_status END,
                  preview_lease_token = NULL, preview_lease_until = NULL WHERE id = ?`, [JSON.stringify(parentMetadata), parent.id])
                await conn.commit(); committed = true; shouldQueue = directoriesChanged
                return directoriesChanged ? activeFile(conn, parent.id) : parent
              }
              if (payload.requestId && !recorded) {
                if (Object.keys(resourceRequestIds).length >= LIBRARY_FILE_MAX_RESOURCES * 2) throw httpError('资源请求记录达到容量限制，请保存到新文件', 413)
                resourceRequestIds[payload.requestId] = { sha256: stored.sha256, path: relativePath, role: payload.role, name: payload.name }
              }
              const [[count]] = await conn.query('SELECT COUNT(*) AS total_count FROM library_file_resources WHERE file_id = ?', [payload.parentFileId])
              const [[same]] = await conn.execute('SELECT * FROM library_file_resources WHERE file_id = ? AND role = ? AND path_hash = ? LIMIT 1', [payload.parentFileId, payload.role, digest(relativePath)])
              if (same && same.content_hash === stored.sha256 && Number(same.file_size) === stored.size) {
                if (directoriesChanged || payload.requestId && !recorded) await conn.execute(`UPDATE library_files SET metadata_json = ?,
                  revision = revision + ?, preview_status = CASE WHEN ? = 1 AND preview_status = 'processing' THEN 'pending' ELSE preview_status END,
                  updated_at = updated_at WHERE id = ?`, [JSON.stringify({ ...parentMetadata, resourceRequestIds }), directoriesChanged ? 1 : 0, directoriesChanged ? 1 : 0, parent.id])
                await conn.commit(); committed = true; shouldQueue = directoriesChanged
                return directoriesChanged ? activeFile(conn, parent.id) : parent
              }
              if (Number(count.total_count) >= LIBRARY_FILE_MAX_RESOURCES && !same) throw httpError('资源数量超过限制', 413)
              if (same?.file_path) replacedPaths.push(same.file_path)
              const resource = { role: payload.role, relative_path: relativePath, path_hash: digest(relativePath), file_name: payload.name,
                mime_type: mimeType, file_size: stored.size, content_hash: stored.sha256, file_path: stored.filePath }
              await upsertLibraryResources(conn, payload.parentFileId, [resource])
              await conn.execute(`UPDATE library_files SET preview_status = 'pending', preview_lease_token = NULL, preview_lease_until = NULL,
                revision = revision + 1, metadata_json = ?,
                preview_path = CASE WHEN preview_path = ? THEN NULL ELSE preview_path END, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
              [JSON.stringify({ ...parentMetadata, resourceRequestIds }), same?.file_path || null, payload.parentFileId])
              // 覆盖后的真实引用集合决定配额；复制库仍持有旧路径时不会错误减掉共享字节。
              await assertLibraryQuota(conn, 0)
              id = Number(payload.parentFileId)
            } else {
              // 同一请求的并发重试可能在锁外同时查不到；最终身份校验必须在上传配额锁内完成。
              if (payload.requestId) {
                const [[sameRequest]] = await conn.execute('SELECT * FROM library_files WHERE request_id = ? LIMIT 1', [payload.requestId])
                if (sameRequest) {
                  if (sameRequest.content_hash !== stored.sha256 || Number(sameRequest.file_size) !== stored.size
                    || Number(sameRequest.group_id) !== Number(payload.groupId) || sameRequest.file_name !== payload.name
                    || sameRequest.relative_path !== relativePath || sameRequest.deleted_at) throw httpError('上传请求编号已用于另一个文件', 409)
                  const metadata = json(sameRequest.metadata_json, {})
                  const mergedDirectories = libraryDirectories([...(metadata.directories || []), ...directories])
                  const changed = JSON.stringify(mergedDirectories) !== JSON.stringify(metadata.directories || [])
                  if (changed) await conn.execute(`UPDATE library_files SET metadata_json = ?, revision = revision + 1,
                    preview_status = CASE WHEN preview_status = 'processing' THEN 'pending' ELSE preview_status END,
                    preview_lease_token = NULL, preview_lease_until = NULL WHERE id = ?`, [JSON.stringify({ ...metadata, directories: mergedDirectories }), sameRequest.id])
                  await conn.commit(); committed = true; shouldQueue = changed
                  return changed ? activeFile(conn, sameRequest.id) : sameRequest
                }
              }
              await assertLibraryQuota(conn, stored.size)
              const [insert] = await conn.execute(`INSERT INTO library_files
                (group_id, file_name, relative_path, mime_type, file_size, content_hash, file_path, request_id, preview_kind, metadata_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [payload.groupId, payload.name, relativePath, mimeType, stored.size, stored.sha256, stored.filePath, payload.requestId || null,
                libraryPreviewKind(payload.name, mimeType), JSON.stringify({ archiveExternal: payload.archiveExternal ?? LIBRARY_FILE_ARCHIVE_EXTERNAL, directories })])
              id = Number(insert.insertId)
            }
            const file = await activeFile(conn, id)
            await journal(conn, 'upload_library_file', file, req, { role: payload.parentFileId ? payload.role : 'original' })
            await conn.commit(); committed = true; storedReferenced = true
            return file
          } catch (error) { await conn.rollback(); throw error }
        }))
      } finally { if (!committed || !storedReferenced) await unlink(resolveLibraryFilePath(stored.filePath)).catch(() => undefined) }
      if (replacedPaths.length) await withConfiguredConn((conn) => removeUnreferencedLibraryFilePaths(conn, replacedPaths)).catch((error) => console.warn(`[library-files] ${error.message}`))
      if (shouldQueue) queue.enqueue(Number(saved.id))
      return { file: libraryFileRowToDto(saved), message: payload.parentFileId ? '文件资源已保存，预览将更新' : '原文件已保存，预览正在准备' }
    },

    async delete_library_file(payload, req) {
      await withConfiguredConn(async (conn) => {
        const file = await activeFile(conn, payload.id)
        await conn.execute('UPDATE library_files SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?, revision = revision + 1 WHERE id = ?', [actorLabel(req), payload.id])
        await journal(conn, 'delete_library_file', file, req)
      })
      return { message: '文件已移入回收站' }
    },

    async restore_library_file(payload, req) {
      await withConfiguredConn(async (conn) => {
        const file = await activeFile(conn, payload.id, true)
        await conn.execute(`UPDATE library_files SET deleted_at = NULL, deleted_by = NULL, revision = revision + 1,
          preview_status = CASE WHEN preview_status = 'processing' THEN 'pending' ELSE preview_status END,
          preview_lease_token = NULL, preview_lease_until = NULL WHERE id = ?`, [payload.id])
        await journal(conn, 'restore_library_file', file, req)
      })
      return { message: '文件已恢复', file: (await detail(payload.id)).file }
    },

    async move_library_file(payload, req) {
      await withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
        const file = await activeFile(conn, payload.id)
        await ensureGroup(conn, payload.groupId, true)
        await conn.execute(`UPDATE library_files SET group_id = ?, revision = revision + 1,
          preview_status = CASE WHEN preview_status = 'processing' THEN 'pending' ELSE preview_status END WHERE id = ?`, [payload.groupId, payload.id])
        await journal(conn, 'move_library_file', file, req, { targetGroupId: payload.groupId })
        await conn.commit()
        } catch (error) { await conn.rollback(); throw error }
      })
      return { message: '文件已移动', file: (await detail(payload.id)).file }
    },

    async clear_library_files(payload, req) {
      const count = await withConfiguredConn(async (conn) => {
        await ensureGroup(conn, payload.groupId)
        const [result] = await conn.execute(`UPDATE library_files SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?, revision = revision + 1
          WHERE group_id = ? AND deleted_at IS NULL`, [actorLabel(req), payload.groupId])
        await writeOperationJournal(conn, { action: 'clear_library_files', targetType: 'material_group', actorLabel: actorLabel(req), reversible: false,
          summary: `清空 ${result.affectedRows} 个库文件`, payload: { groupId: payload.groupId } })
        return Number(result.affectedRows)
      })
      return { message: `${count} 个文件已移入回收站` }
    },

    async retry_library_file_preview(payload, req) {
      await withConfiguredConn(async (conn) => {
        const file = await activeFile(conn, payload.id)
        await conn.execute(`UPDATE library_files SET preview_status = 'pending', preview_error = NULL,
          preview_lease_token = NULL, preview_lease_until = NULL, revision = revision + 1 WHERE id = ?`, [payload.id])
        await journal(conn, 'retry_library_file_preview', file, req)
      })
      queue.enqueue(Number(payload.id))
      return { message: '预览重新处理中', file: (await detail(payload.id)).file }
    },

    async archive_library_file_resources(payload, req) {
      await withConfiguredConn(async (conn) => {
        const file = await activeFile(conn, payload.id)
        const metadata = { ...json(file.metadata_json, {}), archiveExternal: payload.enabled !== false }
        await conn.execute(`UPDATE library_files SET metadata_json = ?, preview_status = 'pending',
          preview_lease_token = NULL, preview_lease_until = NULL, revision = revision + 1 WHERE id = ?`, [JSON.stringify(metadata), payload.id])
        await journal(conn, 'archive_library_file_resources', file, req)
      })
      queue.enqueue(Number(payload.id))
      return { message: '资源归档处理中' }
    },
  }
}