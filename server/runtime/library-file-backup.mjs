import { acquireBackupGcLease } from './backup-gc-lease.mjs'
import { removeUnreferencedMaterialFiles } from '../media/assets.mjs'
import { createBackupLeaseConnection, reserveBackupCapacity } from './backup-lease.mjs'
import { libraryDirectories } from './library-file-directories.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rm, rmdir, stat, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { resolveLibraryFilePath } from '../media/library-files.mjs'
import { LIBRARY_FILE_BACKUP_MAX_BYTES, MAX_JSON_BODY_BYTES, MAX_ZIP_ENTRY_BYTES, MAX_ZIP_RESTORE_ENTRIES } from './config.mjs'
import { LIBRARY_FILE_ROOT, LIBRARY_FILE_MAX_BYTES, LIBRARY_FILE_BUNDLE_MAX_BYTES, LIBRARY_FILE_MAX_RESOURCES,
  LIBRARY_FILE_QUOTA_BYTES, LIBRARY_FILE_DISK_WATERMARK_BYTES } from './library-file-config.mjs'
import { normalizedBackupDateTime } from '../utils/validation.mjs'
import { uniqueGroupName } from '../utils/names.mjs'
import { deferLibraryFileGc, drainLibraryFileGc, startLibraryFileGcRetry } from './library-file-gc.mjs'
import { normalizeMaterialGroupDescription } from '../../shared/materialGroupDescription.mjs'
import { validateMaterialGroupBackupHierarchy } from './material-hierarchy-backup.mjs'

const FILE_COLUMNS = ['group_id', 'file_name', 'relative_path', 'mime_type', 'file_size', 'content_hash', 'file_path',
  'preview_kind', 'preview_status', 'preview_error', 'preview_path', 'outline_json', 'metadata_json', 'revision',
  'created_at', 'updated_at', 'deleted_at', 'deleted_by']
const RESOURCE_COLUMNS = ['file_id', 'role', 'relative_path', 'path_hash', 'file_name', 'mime_type', 'file_size', 'content_hash', 'file_path', 'created_at']
const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const dateTime = (value) => normalizedBackupDateTime(value instanceof Date ? value.toISOString() : value)
/** 一致性快照开始到所有原件读取结束之间保护旧路径，转换和数据库写入仍可并行。 */
export async function withLibraryFileBackupLease(connection, handler, options = {}) {
  const releaseCapacity = reserveBackupCapacity()
  const independent = typeof connection === 'function'
  let conn
  let release
  try {
    options.signal?.throwIfAborted()
    // MySQL GET_LOCK 必须随独立连接持有；它不占业务池，SQLite 仍使用进程文件保护锁。
    conn = independent ? await (options.createLeaseConnection ?? createBackupLeaseConnection)() : connection
    release = await acquireBackupGcLease(conn, 5)
    if (!release) throw new Error('完整文件备份正在运行，请稍后重试')
    options.signal?.throwIfAborted()
    return await handler()
  } finally {
    try {
      await release?.()
      if (independent) await conn?.end?.()
      if (release) await drainLibraryFileGc((paths) => independent
        ? connection((current) => removeUnreferencedBackupMedia(current, paths))
        : removeUnreferencedBackupMedia(conn, paths))
        .catch((error) => console.warn(`[library-files] 备份后的延迟回收将在后续重试：${error.message}`))
    } finally { releaseCapacity() }
  }
}

export function startLibraryFileGc(withConnection) {
  startLibraryFileGcRetry((paths) => withConnection((conn) => removeUnreferencedBackupMedia(conn, paths)))
}

// 持久队列复用同一重试周期，图片和文件原件各自核对引用，不跨域删除。
async function removeUnreferencedBackupMedia(conn, paths) {
  const library = paths.filter((value) => value.startsWith('uploads/library-files/'))
  const material = paths.filter((value) => !value.startsWith('uploads/library-files/'))
  return await removeUnreferencedLibraryFilePaths(conn, library, { defer: false })
    && await removeUnreferencedMaterialFiles(conn, material, { defer: false })
}

// 无文件的父库仍属于原件归属清单。备份读取与文本预算共用同一范围。
export const libraryFileOwnerGroupIdsSql = `WITH RECURSIVE material_hierarchy_file_owners (id) AS (
  SELECT group_id FROM library_files
  UNION SELECT g.parent_group_id FROM material_groups g
  INNER JOIN material_hierarchy_file_owners owner ON owner.id = g.id WHERE g.parent_group_id IS NOT NULL
) SELECT id FROM material_hierarchy_file_owners`

/** 原件和资源包不属于图片域；数据库快照只采集元数据，二进制随后按独立路径处理。 */
export async function loadBackupLibraryFileRows(conn) {
  const [files] = await conn.query('SELECT * FROM library_files ORDER BY id ASC')
  const [resources] = await conn.query('SELECT * FROM library_file_resources ORDER BY file_id ASC, id ASC')
  const [groups] = await conn.query(`SELECT g.id, g.name, g.description, g.sort_order, g.display_config_json,
    g.field_schema_json, g.archived, g.archived_at, g.created_at, g.updated_at, g.deleted_at, g.deleted_by,
    g.category_id, g.parent_group_id, g.content_mode, g.deleted_with_parent_id
    FROM material_groups g WHERE g.id IN (${libraryFileOwnerGroupIdsSql}) ORDER BY g.id ASC`)
  const categoryPaths = groups.length ? await loadLibraryCategoryPaths(conn) : new Map()
  return { files, resources, groups: groups.map(({ category_id: categoryId, ...group }) => ({ ...group, categoryPath: categoryPaths.get(categoryId == null ? null : Number(categoryId)) ?? [] })) }
}

/** 分类 ID 会在恢复后重建；完整名称路径用于匹配保留原件，不把跨目录同名库混为一库。 */
async function loadLibraryCategoryPaths(conn) {
  const [categories] = await conn.query('SELECT id, name, parent_id FROM material_categories')
  const byId = new Map(categories.map((category) => [Number(category.id), category]))
  const paths = new Map([[null, []]])
  for (const category of categories) {
    const names = [], seen = new Set()
    let current = category
    while (current) {
      if (seen.has(Number(current.id))) throw new Error('素材分类父链存在循环，无法恢复文件归属')
      seen.add(Number(current.id)); names.push(current.name)
      current = current.parent_id == null ? null : byId.get(Number(current.parent_id))
    }
    paths.set(Number(category.id), names.reverse())
  }
  return paths
}

function libraryFileGroupManifest(group) {
  const { id, parent_group_id: parentId, deleted_with_parent_id: deletedWithParentId, ...metadata } = group
  return { ...metadata, backupId: `group-${id}`, parentGroupBackupId: parentId == null ? null : `group-${parentId}`,
    deletedWithParentBackupId: deletedWithParentId == null ? null : `group-${deletedWithParentId}` }
}

async function inspectStoredFile(filePath, size, hash, signal) {
  const absolute = resolveLibraryFilePath(filePath)
  const info = await stat(absolute)
  if (!info.isFile() || info.size !== Number(size)) throw new Error('文件备份大小校验失败')
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(absolute, { signal })) digest.update(chunk)
  if (digest.digest('hex') !== hash) throw new Error('文件备份内容校验失败')
  return absolute
}

export async function populateBackupLibraryFiles(rows, { assetMode, zipFiles, reserveJsonAssetBytes, signal }) {
  // 不包含二进制的备份显式标注，恢复时保留目标库文件，避免元数据备份清空原件。
  if (assetMode === 'omit') return { version: 1, includesFiles: false, files: [], groups: [] }
  const allRows = [...rows.files, ...rows.resources]
  const unique = new Map()
  for (const row of allRows) {
    const existing = unique.get(row.file_path)
    if (existing && (existing.content_hash !== row.content_hash || Number(existing.file_size) !== Number(row.file_size))) throw new Error('文件备份共享引用内容不一致')
    unique.set(row.file_path, row)
  }
  const previewReferences = new Set(rows.resources.map((resource) => `${resource.file_id}:${resource.file_path}`))
  if (rows.files.some((file) => file.preview_path && !previewReferences.has(`${file.id}:${file.preview_path}`))) throw new Error('文件备份预览缺少资源记录')
  const bytes = [...unique.values()].reduce((total, row) => total + Number(row.file_size), 0)
  if (!Number.isSafeInteger(bytes) || bytes > LIBRARY_FILE_BACKUP_MAX_BYTES) throw new Error('文件备份超过二进制容量限制，请调整备份容量')
  if (assetMode === 'base64') {
    // JSON 会在每个逻辑副本和预览引用重复序列化正文，预算不能只按物理去重后的字节计算。
    const serializedBytes = allRows.reduce((total, row) => total + Math.ceil(Number(row.file_size) / 3) * 4, 0)
      + rows.files.reduce((total, file) => total + (file.preview_path ? Math.ceil(Number(unique.get(file.preview_path)?.file_size || 0) / 3) * 4 : 0), 0)
    if (!Number.isSafeInteger(serializedBytes) || serializedBytes > Math.floor(MAX_JSON_BODY_BYTES / 2)) throw Object.assign(new Error('文件副本超过 JSON 备份容量，请使用 ZIP 备份'), { code: 'BACKUP_JSON_ASSET_BUDGET_EXCEEDED' })
    reserveJsonAssetBytes?.(serializedBytes)
  }
  const byStoredPath = new Map()
  for (const row of unique.values()) {
    signal?.throwIfAborted()
    const absolute = resolveLibraryFilePath(row.file_path)
    const asset = { fileSize: Number(row.file_size), contentHash: row.content_hash }
    if (assetMode === 'path') {
      asset.assetPath = `library-files/${row.content_hash}.bin`
      if (zipFiles?.addFile) await zipFiles.addFile(asset.assetPath, absolute, { sizeBytes: asset.fileSize, sha256: asset.contentHash })
      else {
        await inspectStoredFile(row.file_path, row.file_size, row.content_hash, signal)
        const content = await readFile(absolute, { signal })
        if (zipFiles?.add) await zipFiles.add(asset.assetPath, content)
        else zipFiles?.set(asset.assetPath, content)
      }
    } else {
      await inspectStoredFile(row.file_path, row.file_size, row.content_hash, signal)
      asset.dataBase64 = (await readFile(absolute, { signal })).toString('base64')
    }
    byStoredPath.set(row.file_path, asset)
  }
  const resourcesByFile = new Map()
  for (const row of rows.resources) {
    const list = resourcesByFile.get(Number(row.file_id)) ?? []
    list.push({ ...row, id: undefined, file_id: undefined, file_path: undefined, binary: byStoredPath.get(row.file_path) })
    resourcesByFile.set(Number(row.file_id), list)
  }
  return {
    version: 1, includesFiles: true, assetBytes: bytes,
    groups: rows.groups.map(libraryFileGroupManifest),
    files: rows.files.map((file) => ({ ...file, id: undefined, request_id: undefined, group_id: undefined,
      groupBackupId: `group-${file.group_id}`, file_path: undefined, preview_path: undefined,
      binary: byStoredPath.get(file.file_path),
      previewBinary: file.preview_path ? byStoredPath.get(file.preview_path) : null,
      resources: resourcesByFile.get(Number(file.id)) ?? [],
    })),
  }
}

function checkedRelativePath(value) {
  const name = `${value ?? ''}`.replace(/\\/g, '/')
  if (!name || name.length > 1024 || name.startsWith('/') || /^[A-Za-z]:/.test(name)
    || name.split('/').some((part) => !part || part === '.' || part === '..')
    || [...name].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    throw new Error('文件备份中的相对路径无效')
  }
  return name
}

function checkedBinary(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || !Number.isSafeInteger(value.fileSize) || value.fileSize < 0 || value.fileSize > MAX_ZIP_ENTRY_BYTES
    || !/^[a-f0-9]{64}$/.test(value.contentHash)) throw new Error('文件备份中的内容清单无效')
  return value
}

/** 完整校验并暂存所有任意原件后才允许开始替换事务，失败不会破坏现有文件。 */
export async function prepareLibraryFileRestore(backup, options = {}) {
  if (backup.libraryFiles === undefined || backup.libraryFiles?.includesFiles === false) return null
  const source = backup.libraryFiles
  if (!source || source.version !== 1 || !Array.isArray(source.files) || !Array.isArray(source.groups)
    || source.files.length > MAX_ZIP_RESTORE_ENTRIES) throw new Error('文件备份结构无效')
  const directory = `uploads/library-files/${randomUUID()}`
  const prepared = { files: [], groups: source.groups, writtenPaths: [] }
  const saved = new Map()
  let totalBytes = 0
  let entries = 0
  const restoreBinary = async (value) => {
    const binary = checkedBinary(value)
    if (saved.has(binary.contentHash)) {
      const current = saved.get(binary.contentHash)
      if (current.fileSize !== binary.fileSize) throw new Error('文件备份中的重复内容大小不一致')
      return current.filePath
    }
    entries += 1
    totalBytes += binary.fileSize
    if (entries > MAX_ZIP_RESTORE_ENTRIES || totalBytes > LIBRARY_FILE_BACKUP_MAX_BYTES) throw new Error('文件备份超过恢复容量')
    if (LIBRARY_FILE_QUOTA_BYTES && totalBytes > LIBRARY_FILE_QUOTA_BYTES) throw new Error('文件备份超过目标文件库容量配额')
    const filePath = `${directory}/${binary.contentHash}.bin`
    const absolute = resolveLibraryFilePath(filePath)
    await mkdir(path.dirname(absolute), { recursive: true, mode: 0o700 })
    const disk = await statfs(LIBRARY_FILE_ROOT)
    if (Number(disk.bavail) * Number(disk.bsize) - binary.fileSize < LIBRARY_FILE_DISK_WATERMARK_BYTES) throw new Error('文件恢复磁盘空间不足，请释放空间后重试')
    prepared.writtenPaths.push(filePath)
    if (binary.assetPath && options.readAssetToFile) {
      await options.readAssetToFile(binary, absolute, { maxBytes: MAX_ZIP_ENTRY_BYTES, sizeBytes: binary.fileSize, sha256: binary.contentHash })
    } else {
      const buffer = binary.dataBase64 !== undefined ? Buffer.from(binary.dataBase64, 'base64') : await options.readAssetBuffer?.(binary)
      if (!Buffer.isBuffer(buffer) || buffer.length !== binary.fileSize || sha256(buffer) !== binary.contentHash) throw new Error('文件备份内容校验失败')
      await writeFile(absolute, buffer, { flag: 'wx', mode: 0o600 })
    }
    saved.set(binary.contentHash, { filePath, fileSize: binary.fileSize })
    return filePath
  }
  try {
    const groupKeys = new Set()
    for (const group of source.groups) {
      const key = `${group?.backupId ?? ''}`
      if (!key || groupKeys.has(key) || typeof group?.name !== 'string' || !group.name.trim() || group.name.length > 120) throw new Error('文件备份素材库清单无效')
      groupKeys.add(key)
    }
    validateMaterialGroupBackupHierarchy(source.groups.map((group) => ({ ...group, contentMode: group.content_mode })))
    const groupByKey = new Map(source.groups.map((group) => [group.backupId, group]))
    for (const group of source.groups) {
      if (group.deletedWithParentBackupId == null) continue
      let parent = groupByKey.get(group.parentGroupBackupId)
      while (parent && parent.backupId !== group.deletedWithParentBackupId) parent = groupByKey.get(parent.parentGroupBackupId)
      if (!parent || !group.deleted_at || !parent.deleted_at) throw new Error('文件备份素材库回收归属无效')
    }
    for (const file of source.files) {
      if (!file || typeof file !== 'object' || !Array.isArray(file.resources) || !groupKeys.has(file.groupBackupId)
        || typeof file.file_name !== 'string' || !file.file_name || file.file_name.length > 255
        || typeof file.mime_type !== 'string' || !file.mime_type || file.mime_type.length > 120) throw new Error('文件备份归属或元数据无效')
      if (groupByKey.get(file.groupBackupId)?.content_mode === 'modules') throw new Error('模块式素材库不能直接保存原文件')
      if (file.resources.length > LIBRARY_FILE_MAX_RESOURCES) throw new Error('文件备份超过目标资源数量限制')
      // 读取既有目录不截断；恢复/写入仍须符合目标部署的完整目录及资源预算。
      let metadata
      try { metadata = JSON.parse(file.metadata_json || '{}') } catch { throw new Error('文件备份目录元数据无效') }
      if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new Error('文件备份目录元数据无效')
      metadata.directories = libraryDirectories(metadata.directories || [], [file.relative_path, ...file.resources.map((resource) => resource?.relative_path)])
      const original = checkedBinary(file.binary)
      if (original.fileSize > LIBRARY_FILE_MAX_BYTES) throw new Error('文件备份原件超过目标单文件容量限制')
      const preview = file.previewBinary ? checkedBinary(file.previewBinary) : null
      const previewMime = { pdf: 'application/pdf', html: 'text/html', markdown: 'text/markdown', text: 'text/plain' }[file.preview_kind]
      if (preview && !file.resources.some((resource) => resource?.binary?.contentHash === preview.contentHash
        && resource.binary.fileSize === preview.fileSize && resource.mime_type === previewMime)) throw new Error('文件备份预览缺少对应资源或类型不符')
      const resources = []
      let resourceBytes = 0
      const seenPaths = new Set()
      for (const resource of file.resources) {
        if (!resource || typeof resource.file_name !== 'string' || !resource.file_name || resource.file_name.length > 255
          || typeof resource.mime_type !== 'string' || !resource.mime_type || resource.mime_type.length > 120) throw new Error('文件备份资源元数据无效')
        resourceBytes += checkedBinary(resource.binary).fileSize
        if (resourceBytes > LIBRARY_FILE_BUNDLE_MAX_BYTES) throw new Error('文件备份资源超过目标容量限制')
        if (resource.role === 'snapshot' && !['application/pdf', 'text/html'].includes(resource.mime_type)) throw new Error('文件备份快照类型无效')
        const relativePath = checkedRelativePath(resource.relative_path)
        const key = `${resource.role}:${relativePath}`
        if (seenPaths.has(key) || !['resource', 'snapshot', 'preview'].includes(resource.role)) throw new Error('文件备份资源路径重复或类型无效')
        seenPaths.add(key)
        resources.push({ ...resource, relative_path: relativePath, path_hash: sha256(relativePath), file_path: await restoreBinary(resource.binary), file_size: resource.binary.fileSize, content_hash: resource.binary.contentHash })
      }
      prepared.files.push({ ...file, metadata_json: JSON.stringify(metadata), relative_path: checkedRelativePath(file.relative_path),
        file_size: file.binary.fileSize, content_hash: file.binary.contentHash, file_path: await restoreBinary(file.binary), preview_path: file.previewBinary ? await restoreBinary(file.previewBinary) : null, resources,
      })
    }
    return prepared
  } catch (error) {
    await removeLibraryFilePaths(prepared.writtenPaths)
    throw error
  }
}

export async function removeLibraryFilePaths(paths, options = {}) {
  for (const filePath of new Set(paths)) {
    // 保持独立的删除边界，不把任意文件路径交给既有图片清理器。
    const absolute = resolveLibraryFilePath(filePath)
    const removing = rm(absolute, { force: true })
    if (options.strict) await removing
    else await removing.catch(() => undefined)
    // 对象目录已为空时一并归还 inode；共享恢复目录仍有文件会自然保留。
    await rmdir(path.dirname(absolute)).catch((error) => {
      if (options.strict && !['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error
    })
  }
}

export async function removeUnreferencedLibraryFilePaths(conn, paths, options = {}) {
  const values = [...new Set(paths.filter(Boolean))]
  if (!values.length) return true
  const release = await acquireBackupGcLease(conn, 0)
  // 备份可能仍读取已被替换的旧资源；不等待也不删除，原件安全优先于立即释放空间。
  if (!release) {
    if (options.defer !== false) await deferLibraryFileGc(values).catch((error) => console.warn(`[library-files] 无法记录延迟回收，保留原件：${error.message}`))
    return false
  }
  try {
    for (let offset = 0; offset < values.length; offset += 200) {
      const batch = values.slice(offset, offset + 200)
      const placeholders = batch.map(() => '?').join(',')
      const [references] = await conn.query(`SELECT file_path FROM library_files WHERE file_path IN (${placeholders})
        UNION SELECT preview_path AS file_path FROM library_files WHERE preview_path IN (${placeholders})
        UNION SELECT file_path FROM library_file_resources WHERE file_path IN (${placeholders})`, [...batch, ...batch, ...batch])
      const referenced = new Set(references.map((row) => row.file_path))
      await removeLibraryFilePaths(batch.filter((value) => !referenced.has(value)), { strict: true })
    }
    return true
  } catch (error) {
    if (options.defer !== false) await deferLibraryFileGc(values).catch((failure) => console.warn(`[library-files] 无法记录失败回收，保留原件：${failure.message}`))
    throw error
  } finally { await release() }
}

export async function restoreLibraryFileRows(conn, prepared, groupKeyToId) {
  const fallback = new Date().toISOString().slice(0, 19).replace('T', ' ')
  const [restoredGroups] = await conn.query('SELECT id, name, category_id, parent_group_id, content_mode, deleted_at, archived FROM material_groups ORDER BY id')
  const categoryPaths = await loadLibraryCategoryPaths(conn)
  const categoryIdsByPath = new Map([...categoryPaths].map(([id, names]) => [JSON.stringify(names), id]))
  for (const group of restoredGroups) group.categoryPath = categoryPaths.get(group.category_id == null ? null : Number(group.category_id)) ?? []
  const groupsById = new Map(restoredGroups.map((group) => [Number(group.id), group]))
  const ownerKey = (group, parentId) => JSON.stringify([parentId, parentId == null ? group.categoryPath ?? [] : null, group.name, group.content_mode ?? 'direct', Boolean(group.deleted_at), Boolean(group.archived)])
  const groupsByPath = new Map(restoredGroups.map((group) => [ownerKey(group, group.parent_group_id == null ? null : Number(group.parent_group_id)), group]))
  const nameScope = (parentId, categoryId) => JSON.stringify([parentId, parentId == null ? categoryId : null])
  const namesByScope = new Map()
  for (const group of restoredGroups) {
    const parentId = group.parent_group_id == null ? null : Number(group.parent_group_id)
    const scope = nameScope(parentId, group.category_id == null ? null : Number(group.category_id))
    const names = namesByScope.get(scope) ?? new Set()
    names.add(group.name)
    namesByScope.set(scope, names)
  }
  // 保留原件时旧 ID 属于目标数据集。根库匹配分类路径，子库匹配父库，再核对名称与状态。
  const libraryGroupIds = new Map()
  for (const group of validateMaterialGroupBackupHierarchy(prepared.groups.map((group) => ({ ...group, contentMode: group.content_mode })))) {
    const key = group.backupId ?? `group-${group.id}`
    const parentId = group.parentGroupBackupId == null ? null : libraryGroupIds.get(group.parentGroupBackupId)
    if (parentId === undefined) throw new Error('文件备份素材库父级不存在')
    const categoryId = parentId == null ? categoryIdsByPath.get(JSON.stringify(group.categoryPath ?? [])) ?? null : null
    const path = ownerKey(group, parentId)
    const candidate = prepared.preserveExisting ? groupsByPath.get(path)
      : groupsById.get(Number(groupKeyToId.get(key))) ?? (group.parentGroupBackupId === undefined ? groupsByPath.get(path) : undefined)
    if (candidate && candidate.name === group.name && Boolean(candidate.deleted_at) === Boolean(group.deleted_at)
      && Boolean(candidate.archived) === Boolean(group.archived)
      && (group.content_mode === undefined || candidate.content_mode === group.content_mode)
      && (parentId != null || group.categoryPath === undefined || JSON.stringify(candidate.categoryPath) === JSON.stringify(group.categoryPath))
      && (group.parentGroupBackupId === undefined || (candidate.parent_group_id == null ? null : Number(candidate.parent_group_id)) === parentId)) {
      libraryGroupIds.set(key, Number(candidate.id))
      if (prepared.preserveExisting) groupsByPath.delete(path)
      continue
    }
    if (!prepared.preserveExisting && groupKeyToId.has(key)) throw new Error('文件备份素材库归属与素材清单不一致')
    const scope = nameScope(parentId, categoryId)
    const usedNames = namesByScope.get(scope) ?? new Set()
    namesByScope.set(scope, usedNames)
    const name = usedNames.has(group.name) ? uniqueGroupName(group.name.slice(0, 110), usedNames) : uniqueGroupName(group.name, usedNames)
    const [result] = await conn.execute(`INSERT INTO material_groups
      (name, description, sort_order, display_config_json, field_schema_json, archived, archived_at, created_at, updated_at, deleted_at, deleted_by,
       parent_group_id, content_mode, deleted_with_parent_id, category_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [name, normalizeMaterialGroupDescription(group.description) || null, group.sort_order ?? 0, group.display_config_json ?? null,
      group.field_schema_json ?? null, group.archived ? 1 : 0, dateTime(group.archived_at),
      dateTime(group.created_at) ?? fallback, dateTime(group.updated_at) ?? fallback,
      dateTime(group.deleted_at), group.deleted_by ?? null, parentId, group.content_mode ?? 'direct', group.deletedWithParentBackupId == null ? null : libraryGroupIds.get(group.deletedWithParentBackupId), categoryId])
    libraryGroupIds.set(key, Number(result.insertId))
  }
  for (const file of prepared.files) {
    const groupId = libraryGroupIds.get(file.groupBackupId ?? `group-${file.group_id}`)
    if (!groupId) throw new Error('文件备份素材库归属不存在')
    const values = { ...file, group_id: groupId, revision: Math.max(1, Number(file.revision) || 1),
      created_at: dateTime(file.created_at) ?? fallback, updated_at: dateTime(file.updated_at) ?? fallback,
      deleted_at: dateTime(file.deleted_at), preview_status: file.preview_status === 'processing' ? 'pending' : file.preview_status,
    }
    const [result] = await conn.execute(`INSERT INTO library_files (${FILE_COLUMNS.join(', ')}) VALUES (${FILE_COLUMNS.map(() => '?').join(', ')})`,
      FILE_COLUMNS.map((column) => values[column] ?? null))
    for (let offset = 0; offset < file.resources.length; offset += 200) {
      await conn.query(`INSERT INTO library_file_resources (${RESOURCE_COLUMNS.join(', ')}) VALUES ?`, [file.resources.slice(offset, offset + 200)
        .map((resource) => RESOURCE_COLUMNS.map((column) => column === 'file_id' ? Number(result.insertId) : column === 'created_at' ? dateTime(resource.created_at) ?? fallback : resource[column] ?? null))])
    }
  }
}

export function preservedLibraryFileRows(rows) {
  const resourcesByFile = new Map()
  for (const resource of rows.resources) {
    const list = resourcesByFile.get(Number(resource.file_id)) ?? []
    list.push(resource)
    resourcesByFile.set(Number(resource.file_id), list)
  }
  return { preserveExisting: true, groups: rows.groups.map(libraryFileGroupManifest),
    files: rows.files.map((file) => ({ ...file, groupBackupId: `group-${file.group_id}`, resources: resourcesByFile.get(Number(file.id)) ?? [] })), writtenPaths: [] }
}

/** 复制逻辑条目与资源引用，共享只读物理文件；目标库文件以后可独立移动/删除。 */
export async function copyLibraryFilesForGroup(conn, sourceGroupId, targetGroupId) {
  const targets = sourceGroupId instanceof Map ? sourceGroupId : new Map([[Number(sourceGroupId), targetGroupId]])
  const sourceIds = [...targets.keys()]
  if (!sourceIds.length) return 0
  const groupMarks = sourceIds.map(() => '?').join(',')
  let lastId = 0
  let count = 0
  const step = conn.driver === 'mysql' ? Number((await conn.query('SELECT @@auto_increment_increment AS value'))[0][0]?.value ?? 1) || 1 : 1
  // 源当前读与预览/资源替换的父文件锁对齐，复制提交后 GC 才能看到新增共享引用。
  const lock = conn.driver === 'mysql' ? ' FOR UPDATE' : ''
  while (true) {
    const [files] = await conn.execute(`SELECT * FROM library_files WHERE group_id IN (${groupMarks}) AND deleted_at IS NULL AND id > ? ORDER BY id ASC LIMIT 200${lock}`, [...sourceIds, lastId])
    if (!files.length) break
    const ids = files.map((file) => Number(file.id))
    const [resources] = await conn.query(`SELECT * FROM library_file_resources WHERE file_id IN (${ids.map(() => '?').join(',')}) ORDER BY id ASC${lock}`, ids)
    const [inserted] = await conn.query(`INSERT INTO library_files (${FILE_COLUMNS.join(', ')}) VALUES ?`,
      [files.map((file) => FILE_COLUMNS.map((column) => column === 'group_id' ? targets.get(Number(file.group_id)) : file[column] ?? null))])
    const mapping = new Map(ids.map((id, index) => [id, Number(inserted.insertId) + index * step]))
    for (let offset = 0; offset < resources.length; offset += 200) {
      await conn.query(`INSERT INTO library_file_resources (${RESOURCE_COLUMNS.join(', ')}) VALUES ?`, [resources.slice(offset, offset + 200)
        .map((resource) => RESOURCE_COLUMNS.map((column) => column === 'file_id' ? mapping.get(Number(resource.file_id)) : resource[column] ?? null))])
    }
    count += files.length
    lastId = ids.at(-1)
  }
  return count
}

export async function moveLibraryFilesForGroups(conn, sourceGroupIds, targetGroupId) {
  if (!sourceGroupIds.length) return 0
  const [result] = await conn.query(`UPDATE library_files SET group_id = ?, revision = revision + 1,
    preview_status = CASE WHEN preview_status = 'processing' THEN 'pending' ELSE preview_status END,
    preview_lease_token = NULL, preview_lease_until = NULL
    WHERE group_id IN (${sourceGroupIds.map(() => '?').join(',')}) AND deleted_at IS NULL`, [targetGroupId, ...sourceGroupIds])
  return Number(result.affectedRows ?? 0)
}