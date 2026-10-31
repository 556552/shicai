import { createHash } from 'node:crypto'
import { MAX_SOURCE_ARTIFACT_JSON_LENGTH } from '../../shared/commandSchemaUtils.mjs'
import { MAX_JSON_BODY_BYTES } from './config.mjs'
import { chunk, SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'

const SOURCE_ARTIFACT_SCHEMA_VERSION = 1
const MAX_SOURCE_PARTS = 512
const MAX_CANONICAL_TEXT_CODE_UNITS = 8 * 1024 * 1024

export async function insertMaterialSourceArtifact(conn, itemId, source, canonicalText, assets = []) {
  const artifact = normalizeSourceArtifact(source, canonicalText, assets)
  const artifactJson = JSON.stringify(artifact)
  const manifestSha256 = sha256(artifactJson)
  const byteLength = artifact.parts.reduce((total, part) => total + part.byteLength, 0)
    + artifact.files.reduce((total, file) => total + file.byteLength, 0)
  const [revisionRows] = await conn.execute(
    'SELECT COALESCE(MAX(revision), 0) + 1 AS next_revision FROM material_source_artifacts WHERE item_id = ?',
    [itemId],
  )
  const revision = Math.max(1, Number(revisionRows[0]?.next_revision) || 1)
  await conn.execute(
    `INSERT INTO material_source_artifacts
      (item_id, revision, schema_version, source_kind, primary_mime_type, manifest_sha256,
       byte_length, captured_at, artifact_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      itemId,
      revision,
      artifact.schemaVersion,
      artifact.sourceKind,
      artifact.primaryMimeType,
      manifestSha256,
      byteLength,
      sqlDateText(artifact.capturedAt),
      artifactJson,
    ],
  )
  return { ...artifact, revision, manifestSha256, byteLength }
}

async function bulkInsertMaterialSourceArtifacts(conn, entries, revisionFor) {
  let values = []
  let batchBytes = 0
  const flush = async () => {
    if (!values.length) return
    await conn.query(
      `INSERT INTO material_source_artifacts
        (item_id, revision, schema_version, source_kind, primary_mime_type, manifest_sha256,
         byte_length, captured_at, artifact_json)
       VALUES ?`,
      [values],
    )
    values = []
    batchBytes = 0
  }
  for (const entry of entries) {
    const prepared = entry.prepared ?? prepareMaterialSourceArtifact(entry.source, entry.canonicalText, entry.assets)
    const artifactBytes = Buffer.byteLength(prepared.artifactJson)
    if (values.length && (values.length >= 100 || batchBytes + artifactBytes > 4 * 1024 * 1024)) {
      await flush()
    }
    values.push([
      entry.itemId, revisionFor(entry), prepared.artifact.schemaVersion, prepared.artifact.sourceKind,
      prepared.artifact.primaryMimeType, prepared.manifestSha256, prepared.byteLength,
      sqlDateText(prepared.artifact.capturedAt), prepared.artifactJson,
    ])
    batchBytes += artifactBytes
  }
  await flush()
}

export async function insertInitialMaterialSourceArtifacts(conn, entries) {
  await bulkInsertMaterialSourceArtifacts(conn, entries, () => 1)
}

// 中文注释：为已存在的素材批量追加来源工件。revision 必须在各自 item 内递增，因此先用一次聚合查询取回全部
// 当前最大值，再走与首次写入相同的批量 INSERT，替代「循环里先查 MAX 再单条插入」的双倍往返。
export async function insertMaterialSourceArtifacts(conn, entries) {
  const itemIds = [...new Set(entries.map((entry) => Number(entry.itemId)).filter(Number.isFinite))]
  if (!itemIds.length) return
  const nextRevisions = new Map()
  for (let start = 0; start < itemIds.length; start += 500) {
    const batch = itemIds.slice(start, start + 500)
    const [rows] = await conn.query(
      `SELECT item_id, COALESCE(MAX(revision), 0) + 1 AS next_revision
       FROM material_source_artifacts
       WHERE item_id IN (${batch.map(() => '?').join(',')})
       GROUP BY item_id`,
      batch,
    )
    for (const row of rows) {
      nextRevisions.set(Number(row.item_id), Math.max(1, Number(row.next_revision) || 1))
    }
  }
  // 同一 item 在一批里出现多次时继续递增，保持与逐条写入一致的修订序列。
  await bulkInsertMaterialSourceArtifacts(conn, entries, (entry) => {
    const itemId = Number(entry.itemId)
    const revision = nextRevisions.get(itemId) ?? 1
    nextRevisions.set(itemId, revision + 1)
    return revision
  })
}

/** 去重只合并素材正文；新复制的原始表示仍追加为可下载、可备份的来源修订。 */
export async function appendMaterialOriginalSources(conn, entries, { maxBytes = MAX_JSON_BODY_BYTES } = {}) {
  const sources = entries.filter((entry) => entry.source?.files?.length || entry.source?.parts?.some((part) => part.role !== 'canonical'))
  if (!sources.length) return
  const current = new Map()
  const ids = [...new Set(sources.map((entry) => entry.itemId))]
  for (const batch of chunk(ids, 500)) {
    const [rows] = await conn.query(
      `SELECT a.item_id, a.artifact_json, a.manifest_sha256 FROM material_source_artifacts a
       INNER JOIN (SELECT item_id, MAX(revision) AS revision FROM material_source_artifacts
         WHERE item_id IN (${batch.map(() => '?').join(',')}) GROUP BY item_id) latest
         ON a.item_id = latest.item_id AND a.revision = latest.revision`, batch,
    )
    for (const row of rows) {
      const json = typeof row.artifact_json === 'string' ? row.artifact_json : JSON.stringify(row.artifact_json)
      if (sha256(json) !== row.manifest_sha256) throw new Error('已有素材来源校验失败，复制原文仍保留，请检查后重试')
      const artifact = parseSourceArtifactJson(json)
      if (!artifact) throw new Error('已有素材来源无法解析，复制原文仍保留')
      current.set(Number(row.item_id), artifact)
    }
  }
  const pending = new Map()
  for (const entry of sources) {
    const incoming = normalizeSourceArtifact(entry.source, entry.canonicalText, entry.assets)
    const previous = current.get(entry.itemId)
    const parts = previous?.parts?.filter((part) => part.role !== 'canonical') ?? []
    const partKeys = new Set(parts.map((part) => JSON.stringify(part)))
    const files = [...(previous?.files ?? [])]
    const fileKey = (file) => JSON.stringify(file)
    const fileKeys = new Set(files.map(fileKey))
    let added = false
    for (const part of incoming.parts.filter((part) => part.role !== 'canonical')) {
      const key = JSON.stringify(part)
      if (!partKeys.has(key)) { partKeys.add(key); parts.push(part); added = true }
    }
    for (const file of incoming.files) {
      const key = fileKey(file)
      if (!fileKeys.has(key)) { fileKeys.add(key); files.push(file); added = true }
    }
    if (!added) continue
    if (parts.length + 1 > MAX_SOURCE_PARTS || files.length > 2000) throw new Error('素材原始来源表示已达上限，请保存到其他素材库；剪贴板原文仍保留')
    const canonical = previous?.parts?.find((part) => part.role === 'canonical') ?? incoming.parts[0]
    const source = { ...incoming, schemaVersion: Math.max(previous?.schemaVersion ?? 1, incoming.schemaVersion), parts: [canonical, ...parts], files }
    // 沿用可配置请求预算，避免同正文的不同原始表示不断累积为不可读取的大快照。
    if (Buffer.byteLength(JSON.stringify(source)) > Math.min(maxBytes, MAX_SOURCE_ARTIFACT_JSON_LENGTH)) throw new Error('素材原始来源容量已达上限，请保存到其他素材库；剪贴板原文仍保留')
    current.set(entry.itemId, source)
    pending.set(entry.itemId, { itemId: entry.itemId, source, canonicalText: entry.canonicalText })
  }
  await insertMaterialSourceArtifacts(conn, [...pending.values()])
}

export function prepareMaterialSourceArtifact(source, canonicalText, assets = []) {
  const artifact = normalizeSourceArtifact(source, canonicalText, assets)
  const artifactJson = JSON.stringify(artifact)
  const manifestSha256 = sha256(artifactJson)
  const byteLength = artifact.parts.reduce((total, part) => total + part.byteLength, 0)
    + artifact.files.reduce((total, file) => total + file.byteLength, 0)
  return { artifact, artifactJson, manifestSha256, byteLength }
}

export async function loadLatestMaterialSourceArtifact(conn, itemId) {
  const [rows] = await conn.execute(
    `SELECT revision, schema_version, source_kind, primary_mime_type, manifest_sha256,
       byte_length, captured_at, artifact_json, created_at
     FROM material_source_artifacts
     WHERE item_id = ?
     ORDER BY revision DESC, id DESC
     LIMIT 1`,
    [itemId],
  )
  if (!rows.length) return null
  const row = rows[0]
  const artifactJson = typeof row.artifact_json === 'string' ? row.artifact_json : JSON.stringify(row.artifact_json)
  const artifact = parseSourceArtifactJson(artifactJson)
  if (!artifact) return null
  return {
    ...artifact,
    revision: Number(row.revision),
    manifestSha256: row.manifest_sha256,
    byteLength: Number(row.byte_length ?? 0),
    integrityVerified: sha256(artifactJson) === row.manifest_sha256,
    createdAt: row.created_at,
  }
}

export async function loadMaterialSourceArtifactBackup(conn, options = {}) {
  const artifactsByItemId = new Map()
  const latestArtifactByItemId = new Map()
  let lastId = 0
  while (true) {
    // 中文注释：小批游标读取同时限制峰值内存和数据库往返次数。
    const [rows] = await conn.execute(
      `SELECT a.id, a.item_id, a.revision, a.manifest_sha256, a.byte_length, a.artifact_json, a.created_at
       FROM material_source_artifacts a
       INNER JOIN material_items i ON i.id = a.item_id
       INNER JOIN material_groups g ON g.id = i.group_id
       WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL AND a.id > ?
       ORDER BY a.id ASC
       LIMIT 500`,
      [lastId],
    )
    if (!rows.length) break
    for (const row of rows) {
      lastId = Number(row.id)
      const artifactJson = typeof row.artifact_json === 'string' ? row.artifact_json : JSON.stringify(row.artifact_json)
      if (row.manifest_sha256 && sha256(artifactJson) !== row.manifest_sha256) {
        throw new Error(`素材 ${row.item_id} 的原始来源快照完整性校验失败`)
      }
      const artifact = parseSourceArtifactJson(artifactJson)
      if (!artifact) throw new Error(`素材 ${row.item_id} 的原始来源快照无法解析`)
      const itemId = Number(row.item_id)
      const materialArtifact = {
        ...artifact,
        revision: Number(row.revision),
        manifestSha256: row.manifest_sha256,
        byteLength: Number(row.byte_length ?? 0),
        createdAt: row.created_at,
      }
      const current = artifactsByItemId.get(itemId) ?? []
      if (typeof options.addArtifact === 'function') {
        const artifactPath = `source-artifacts/${itemId}/${materialArtifact.revision}-${materialArtifact.manifestSha256}.json`
        await options.addArtifact(artifactPath, Buffer.from(artifactJson))
        current.push({
          artifactPath,
          revision: materialArtifact.revision,
          manifestSha256: materialArtifact.manifestSha256,
          byteLength: materialArtifact.byteLength,
          createdAt: materialArtifact.createdAt,
        })
      } else {
        current.push(materialArtifact)
      }
      artifactsByItemId.set(itemId, current)
      const latest = latestArtifactByItemId.get(itemId)
      if (!latest || materialArtifact.revision >= latest.revision) {
        // ZIP 只需保留最新正文，完整修订已写入独立 entry，避免再在内存驻留一份。
        latestArtifactByItemId.set(itemId, typeof options.addArtifact === 'function'
          ? { revision: materialArtifact.revision, canonicalText: sourceArtifactCanonicalText(materialArtifact) }
          : materialArtifact)
      }
    }
  }
  for (const artifacts of artifactsByItemId.values()) artifacts.sort((left, right) => left.revision - right.revision)
  return { artifactsByItemId, latestArtifactByItemId }
}

export async function loadMaterialSourceArtifactsForBackup(conn) {
  return (await loadMaterialSourceArtifactBackup(conn)).artifactsByItemId
}

export function losslessBackupMaterialValue(value, assets = [], sourceArtifacts = []) {
  // 备份主正文也优先采用已校验工件，避免只依赖数据库字符列才能恢复原始码元。
  const latestArtifact = Array.isArray(sourceArtifacts) ? sourceArtifacts.at(-1) : sourceArtifacts
  const hasCanonicalText = typeof latestArtifact?.canonicalText === 'string'
  const hasCanonicalPart = latestArtifact?.parts?.some((part) => part?.role === 'canonical') === true
  const source = hasCanonicalText ? latestArtifact.canonicalText
    : hasCanonicalPart ? sourceArtifactCanonicalText(latestArtifact) : `${value ?? ''}`
  if (source.length) return source
  return assets.map((asset) => `${asset?.fileName ?? ''}`.trim()).filter(Boolean).join('\n')
}

export async function restoreMaterialSourceArtifactBackup(conn, itemId, sourceArtifacts, canonicalText, options = {}) {
  await restoreMaterialSourceArtifactBackups(conn, [{ itemId, sourceArtifacts, canonicalText }], options)
}

// 恢复已有 ID 的素材时批量读取附件并追加工件；每批限制大小，保留每个素材的修订顺序和完整性校验。
export async function restoreMaterialSourceArtifactBackups(conn, entries, options = {}) {
  for (const batch of chunk(entries, SQL_BATCH_SIZE)) {
    const itemIds = [...new Set(batch.map((entry) => entry.itemId))]
    const [assets] = await conn.query(
      `SELECT item_id, file_name, mime_type, file_size, content_hash, sort_order
       FROM material_assets WHERE item_id IN (${itemIds.map(() => '?').join(',')})
       ORDER BY item_id ASC, sort_order ASC, id ASC`,
      itemIds,
    )
    const assetsByItemId = new Map()
    for (const asset of assets) {
      const current = assetsByItemId.get(Number(asset.item_id)) ?? []
      current.push(asset)
      assetsByItemId.set(Number(asset.item_id), current)
    }
    let pending = []
    let pendingReadBytes = 0
    const flush = async () => {
      await insertMaterialSourceArtifacts(conn, pending)
      pending = []
      pendingReadBytes = 0
    }
    for (const entry of batch) {
      const hasArtifacts = Array.isArray(entry.sourceArtifacts) && entry.sourceArtifacts.length > 0
      const artifacts = hasArtifacts ? entry.sourceArtifacts : [null]
      for (const sourceArtifact of artifacts) {
        let artifact = sourceArtifact
        if (sourceArtifact?.artifactPath) {
          if (typeof options.readArtifactJson !== 'function') throw new Error('备份缺少原始来源快照读取器')
          const artifactJson = await options.readArtifactJson(sourceArtifact)
          pendingReadBytes += Buffer.byteLength(artifactJson)
          if (sourceArtifact.manifestSha256 && sha256(artifactJson) !== sourceArtifact.manifestSha256) {
            throw new Error(`素材 ${entry.itemId} 的原始来源备份完整性校验失败`)
          }
          artifact = parseSourceArtifactJson(artifactJson)
          if (!artifact) throw new Error(`素材 ${entry.itemId} 的原始来源备份无法解析`)
        }
        pending.push({
          itemId: entry.itemId,
          source: artifact,
          canonicalText: hasArtifacts ? sourceArtifactCanonicalText(artifact) : entry.canonicalText,
          assets: assetsByItemId.get(Number(entry.itemId)) ?? [],
        })
        if (pending.length >= 100 || pendingReadBytes >= 4 * 1024 * 1024) await flush()
      }
    }
    await flush()
  }
}

export function parseSourceArtifactJson(value) {
  if (!value) return null
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    // 旧版 map 回调曾把片段索引存成 role；只适配读取，保留数据库中的原始快照与校验摘要。
    if (Array.isArray(parsed.parts) && parsed.parts.some((part) => Number.isInteger(part?.role) && part.role >= 0)) {
      return { ...parsed, parts: parsed.parts.map((part) => Number.isInteger(part?.role) && part.role >= 0 ? { ...part, role: 'original' } : part) }
    }
    return parsed
  } catch {
    return null
  }
}

export function sourceArtifactCanonicalText(artifact) {
  const part = artifact?.parts?.find((entry) => entry?.role === 'canonical')
  if (!part?.dataBase64 || part.encoding === 'binary') return ''
  const bytes = Buffer.from(`${part.dataBase64}`, 'base64')
  return bytes.byteLength % 2 ? '' : bytes.toString('utf16le')
}

export function sourceArtifactPreferredCanonicalText(source, fallback = '') {
  const canonical = Array.isArray(source?.parts)
    ? source.parts.find((part) => part?.role === 'canonical')
    : null
  if (!canonical) return `${fallback ?? ''}`
  const part = normalizeTextPart(canonical, 'canonical')
  const text = Buffer.from(part.dataBase64, 'base64').toString('utf16le')
  if (text.length > MAX_CANONICAL_TEXT_CODE_UNITS) throw new Error('素材原始正文过大')
  return text
}

export function normalizeSourceArtifact(source, canonicalText, assets = []) {
  const input = source && typeof source === 'object' && !Array.isArray(source) ? source : {}
  const schemaVersion = input.schemaVersion ?? SOURCE_ARTIFACT_SCHEMA_VERSION
  if (schemaVersion !== 1 && schemaVersion !== 2) throw new Error('原始来源版本不支持')
  const sourceParts = Array.isArray(input.parts) ? input.parts : []
  if (sourceParts.length > MAX_SOURCE_PARTS) throw new Error(`原始来源片段不能超过 ${MAX_SOURCE_PARTS} 个`)
  const originalParts = sourceParts
    .filter((part) => part?.role !== 'canonical')
    .map((part) => {
      if (schemaVersion === 1 && (part?.encoding === 'binary' || part?.role === 'derived')) throw new Error('二进制原始来源需要版本 2')
      return normalizeTextPart(part, part?.role === 'derived' ? 'derived' : 'original')
    })
  const sourceCanonical = sourceParts.find((part) => part?.role === 'canonical')
  const canonicalPart = sourceCanonical
    ? normalizeTextPart(sourceCanonical, 'canonical')
    : textPart('text/markdown', `${canonicalText ?? ''}`, 'canonical')
  const assetByOrder = new Map(assets.map((asset, index) => [
    Number.isFinite(Number(asset.sortOrder ?? asset.sort_order)) ? Number(asset.sortOrder ?? asset.sort_order) : index,
    asset,
  ]))
  const sourceFiles = Array.isArray(input.files) && input.files.length
    ? input.files
    : assets.map((asset, index) => ({ sortOrder: asset.sortOrder ?? asset.sort_order ?? index }))
  if (sourceFiles.length > 2000) throw new Error('原始来源文件不能超过 2000 个')
  const files = sourceFiles.map((file, index) => {
    const sortOrder = Number.isFinite(Number(file?.sortOrder)) ? Number(file.sortOrder) : index
    const asset = assetByOrder.get(sortOrder)
    const sourceHash = normalizedHash(file?.sha256)
    const storedHash = normalizedHash(asset?.contentHash ?? asset?.content_hash)
    const sourceByteLength = Math.max(0, Number(file?.byteLength) || 0)
    const storedByteLength = Math.max(0, Number(asset?.fileSize ?? asset?.file_size) || 0)
    if (sourceHash && storedHash && sourceHash !== storedHash) {
      throw new Error(`原始来源文件完整性校验失败：${limitedText(file?.fileName, 255) || sortOrder + 1}`)
    }
    if (asset && sourceByteLength && storedByteLength !== sourceByteLength) {
      throw new Error(`原始来源文件长度校验失败：${limitedText(file?.fileName, 255) || sortOrder + 1}`)
    }
    return {
      sortOrder,
      // 文件字节用落盘资产校验，但来源名称仍保留剪贴板提供的原始码元。
      fileName: limitedRawText(file?.fileName ?? asset?.fileName ?? asset?.file_name, 255),
      mimeType: limitedText(file?.mimeType ?? asset?.mimeType ?? asset?.mime_type, 120) || 'application/octet-stream',
      byteLength: storedByteLength || sourceByteLength,
      lastModified: Math.max(0, Number(file?.lastModified) || 0),
      sha256: storedHash || sourceHash,
    }
  })
  return {
    schemaVersion,
    sourceKind: ['clipboard', 'manual-edit', 'import'].includes(input.sourceKind) ? input.sourceKind : 'manual-edit',
    captureMode: ['paste-event', 'browser-read', ...(schemaVersion === 2 ? ['native-clipboard'] : []), 'manual-edit', 'import'].includes(input.captureMode) ? input.captureMode : 'manual-edit',
    capturedAt: validDateText(input.capturedAt) ?? new Date().toISOString(),
    primaryMimeType: 'text/markdown',
    parts: [canonicalPart, ...originalParts],
    files,
  }
}

function normalizeTextPart(part, role = 'original') {
  if (!part || typeof part !== 'object' || Array.isArray(part)) throw new Error('原始来源片段格式不正确')
  const mimeType = limitedText(part.mimeType, 200)
  if (!mimeType) throw new Error('原始来源片段缺少 MIME 类型')
  const dataBase64 = `${part.dataBase64 ?? ''}`
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(dataBase64)) {
    throw new Error(`原始来源片段编码不正确：${mimeType}`)
  }
  const bytes = Buffer.from(dataBase64, 'base64')
  const encoding = part.encoding ?? 'utf-16le-code-units'
  if (!['utf-16le-code-units', 'binary'].includes(encoding) || role === 'canonical' && encoding === 'binary') throw new Error(`原始来源片段编码不支持：${mimeType}`)
  if (encoding !== 'binary' && bytes.byteLength % 2) throw new Error(`原始来源片段长度不正确：${mimeType}`)
  const digest = sha256(bytes)
  if (part.sha256 && normalizedHash(part.sha256) !== digest) throw new Error(`原始来源片段完整性校验失败：${mimeType}`)
  if (part.byteLength !== undefined && Number(part.byteLength) !== bytes.byteLength) {
    throw new Error(`原始来源片段长度校验失败：${mimeType}`)
  }
  return {
    mimeType,
    role,
    encoding,
    dataBase64: bytes.toString('base64'),
    byteLength: bytes.byteLength,
    sha256: digest,
    ...(part.itemIndex === undefined ? {} : { itemIndex: sourcePartItemIndex(part.itemIndex) }),
    ...(part.nativeType === undefined ? {} : { nativeType: limitedText(part.nativeType, 200) }),
  }
}

function sourcePartItemIndex(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 2000) throw new Error('原始来源条目顺序不正确')
  return value
}

function textPart(mimeType, value, role) {
  const bytes = Buffer.from(value, 'utf16le')
  return {
    mimeType,
    role,
    encoding: 'utf-16le-code-units',
    dataBase64: bytes.toString('base64'),
    byteLength: bytes.byteLength,
    sha256: sha256(bytes),
  }
}

function limitedText(value, length) {
  return `${value ?? ''}`.trim().slice(0, length)
}

function limitedRawText(value, length) {
  return `${value ?? ''}`.slice(0, length)
}

function normalizedHash(value) {
  const hash = `${value ?? ''}`.trim().toLowerCase()
  return /^[a-f0-9]{64}$/.test(hash) ? hash : ''
}

function validDateText(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

function sqlDateText(value) {
  const iso = validDateText(value)
  return iso ? iso.slice(0, 23).replace('T', ' ') : null
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}
