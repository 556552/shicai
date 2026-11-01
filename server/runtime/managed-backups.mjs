import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { automationBackupDir } from './config.mjs'
import { inspectBackupZipFile } from './backup-zip.mjs'
import { loadBackupPersonalKnowledge } from './backup-personal-knowledge.mjs'

const MANAGED_BACKUP_NAME = /^random-token-automation-[A-Za-z0-9._-]+\.zip$/
const verificationUnavailable = (error) => error?.statusCode === 503 || error?.name === 'AbortError'
const COUNT_FIELDS = [
  ['materialGroups', '素材库'],
  ['materialItems', '素材'],
  ['materialAssets', '素材图片'],
  ['quoteGroups', '语录库'],
  ['quoteItems', '语录'],
  ['history', '历史'],
  ['backgroundAssets', '背景图片'],
  ['memoryPlans', '记忆计划'],
  ['personalKnowledge', '个人知识'],
]

async function checksumFile(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

function managedBackupPath(backupId) {
  const safeId = `${backupId ?? ''}`.trim()
  if (!MANAGED_BACKUP_NAME.test(safeId) || path.basename(safeId) !== safeId) {
    throw new Error('备份恢复点标识不正确')
  }
  return path.join(automationBackupDir, safeId)
}

function metadataPath(backupId) {
  return `${managedBackupPath(backupId)}.meta.json`
}

async function readMetadata(backupId) {
  try {
    const parsed = JSON.parse(await readFile(metadataPath(backupId), 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

async function writeMetadata(backupId, metadata) {
  await mkdir(automationBackupDir, { recursive: true })
  const target = metadataPath(backupId)
  const temporary = `${target}.${process.pid}-${Date.now()}.tmp`
  await writeFile(temporary, JSON.stringify(metadata, null, 2), { mode: 0o600 })
  await rename(temporary, target)
}

export function backupManifestCounts(backup) {
  const groups = Array.isArray(backup?.groups) ? backup.groups : []
  const quoteGroups = Array.isArray(backup?.quoteGroups) ? backup.quoteGroups : []
  return {
    materialGroups: groups.length,
    materialItems: groups.reduce((total, group) => total + (Array.isArray(group?.items) ? group.items.length : 0), 0),
    materialAssets: groups.reduce((total, group) => total + (Array.isArray(group?.items)
      ? group.items.reduce((itemTotal, item) => itemTotal + (Array.isArray(item?.assets) ? item.assets.length : 0), 0)
      : 0), 0),
    quoteGroups: quoteGroups.length,
    quoteItems: quoteGroups.reduce((total, group) => total + (Array.isArray(group?.items) ? group.items.length : 0), 0),
    history: Array.isArray(backup?.history) ? backup.history.length : 0,
    backgroundAssets: Array.isArray(backup?.backgroundAssets) ? backup.backgroundAssets.length : 0,
    memoryPlans: Array.isArray(backup?.memoryPlans) ? backup.memoryPlans.length : 0,
    personalKnowledge: Array.isArray(backup?.personalKnowledge) ? backup.personalKnowledge.reduce((total, collection) => total + (Array.isArray(collection?.entries) ? collection.entries.length : 0), 0) : 0,
  }
}

function recordFromMetadata(backupId, fileStat, metadata) {
  const verification = metadata.verification && typeof metadata.verification === 'object'
    ? metadata.verification
    : { status: 'unchecked', checkedAt: null, message: '尚未执行完整校验', checksum: null }
  return {
    id: backupId,
    fileName: backupId,
    createdAt: metadata.createdAt ?? fileStat.mtime.toISOString(),
    sizeBytes: Number(fileStat.size),
    includesMedia: metadata.includesMedia !== false,
    assetBytes: Number(metadata.assetBytes ?? 0),
    warningCount: Number(metadata.warningCount ?? 0),
    summary: metadata.summary ?? null,
    verification: {
      status: ['valid', 'invalid'].includes(verification.status) ? verification.status : 'unchecked',
      checkedAt: verification.checkedAt ?? null,
      message: `${verification.message ?? '尚未执行完整校验'}`,
      checksum: verification.checksum ?? null,
    },
    lastRestoredAt: metadata.lastRestoredAt ?? null,
  }
}

export async function listManagedBackups() {
  await mkdir(automationBackupDir, { recursive: true })
  const entries = await readdir(automationBackupDir, { withFileTypes: true })
  const records = await Promise.all(entries
    .filter((entry) => entry.isFile() && MANAGED_BACKUP_NAME.test(entry.name))
    .map(async (entry) => {
      const [fileStat, metadata] = await Promise.all([
        stat(managedBackupPath(entry.name)),
        readMetadata(entry.name),
      ])
      return recordFromMetadata(entry.name, fileStat, metadata)
    }))
  return records
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
}

async function verifyManagedBackupInternal(backupId, expectedChecksum = '') {
  const filePath = managedBackupPath(backupId)
  const checkedAt = new Date().toISOString()
  // 中文注释：新建备份在写入时已累计哈希，手动校验才需再读取一次文件。
  const fileChecksum = expectedChecksum || await checksumFile(filePath)
  try {
    const inspected = await inspectBackupZipFile(filePath)
    const currentMetadata = await readMetadata(backupId)
    const metadata = {
      ...currentMetadata,
      id: backupId,
      createdAt: currentMetadata.createdAt ?? inspected.backup.exportedAt ?? checkedAt,
      includesMedia: inspected.backup.includesMedia !== false,
      assetBytes: Number(inspected.backup.assetBytes ?? 0),
      warningCount: Array.isArray(inspected.backup.warnings) ? inspected.backup.warnings.length : 0,
      summary: backupManifestCounts(inspected.backup),
      verification: {
        status: 'valid',
        checkedAt,
        checksum: fileChecksum,
        message: `SHA-256、ZIP 目录和 ${inspected.entryCount} 个文件校验通过`,
      },
    }
    await writeMetadata(backupId, metadata)
    return { filePath, backup: inspected.backup, checksum: fileChecksum, metadata }
  } catch (error) {
    // 队列繁忙/取消不代表归档损坏，保留既有校验结果并让调用方稍后重试。
    if (verificationUnavailable(error)) throw error
    const currentMetadata = await readMetadata(backupId)
    await writeMetadata(backupId, {
      ...currentMetadata,
      id: backupId,
      verification: {
        status: 'invalid',
        checkedAt,
        checksum: fileChecksum,
        message: error instanceof Error ? error.message : '备份校验失败',
      },
    })
    throw error
  }
}

export async function verifyManagedBackup(backupId) {
  try {
    await verifyManagedBackupInternal(backupId)
  } catch (error) {
    if (verificationUnavailable(error)) throw error
    // 校验失败已写入元数据，列表会返回明确的 invalid 状态。
  }
  const fileStat = await stat(managedBackupPath(backupId))
  return recordFromMetadata(backupId, fileStat, await readMetadata(backupId))
}

export async function pruneManagedBackups(keepCount) {
  const backups = await listManagedBackups()
  const removed = backups.slice(Math.max(1, Number(keepCount) || 1))
  for (const backup of removed) {
    await unlink(managedBackupPath(backup.id)).catch((error) => {
      if (error?.code !== 'ENOENT') throw error
    })
    await unlink(metadataPath(backup.id)).catch((error) => {
      if (error?.code !== 'ENOENT') throw error
    })
  }
  return removed.length
}

export async function createManagedBackup(services, policy) {
  await mkdir(automationBackupDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const fileName = `random-token-automation-${stamp}.zip`
  const target = managedBackupPath(fileName)
  const temporary = `${target}.${process.pid}.tmp`
  let promoted = false
  let verified = false
  let keepUnverified = false
  try {
    const created = await services.createBackupZipFile(services.withConfiguredConn, temporary, {
      includeMedia: policy.backupIncludeMedia !== false,
    })
    await rename(temporary, target)
    promoted = true
    await verifyManagedBackupInternal(fileName, created.checksum)
    verified = true
    await pruneManagedBackups(policy.backupRetentionCount)
    await services.writeBackupStatus({
      kind: 'automation-zip',
      successfulAt: new Date().toISOString(),
      assetBytes: created.assetBytes,
      warningCount: created.warningCount,
    })
    return {
      message: `服务端自动备份已保存并校验：${fileName}`,
      details: {
        fileName,
        sizeBytes: created.sizeBytes,
        includesMedia: policy.backupIncludeMedia !== false,
      },
    }
  } catch (error) {
    // 已完成的文件在临时容量故障后留作未校验恢复点，不标成功、不提前清理旧备份。
    keepUnverified = verificationUnavailable(error)
    throw error
  } finally {
    if (!promoted) await unlink(temporary).catch((error) => {
      if (error?.code !== 'ENOENT') console.warn(`[backup] 无法清理临时备份：${error.message}`)
    })
    if (promoted && !verified && !keepUnverified) await unlink(target).catch((error) => {
      if (error?.code !== 'ENOENT') console.warn(`[backup] 无法清理校验失败的备份：${error.message}`)
    })
    if (promoted && !verified && !keepUnverified) await unlink(metadataPath(fileName)).catch((error) => {
      if (error?.code !== 'ENOENT') console.warn(`[backup] 无法清理校验失败的备份元数据：${error.message}`)
    })
  }
}

async function currentBackupCounts(conn) {
  const [rows] = await conn.query(`
    SELECT
      (SELECT COUNT(*) FROM material_groups WHERE deleted_at IS NULL) AS material_groups,
      (SELECT COUNT(*) FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
        WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL) AS material_items,
      (SELECT COUNT(*) FROM material_assets a INNER JOIN material_items i ON i.id = a.item_id
        INNER JOIN material_groups g ON g.id = i.group_id
        WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL) AS material_assets,
      (SELECT COUNT(*) FROM quote_groups WHERE deleted_at IS NULL) AS quote_groups,
      (SELECT COUNT(*) FROM quote_items q INNER JOIN quote_groups g ON g.id = q.group_id
        WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL) AS quote_items,
      (SELECT COUNT(*) FROM generation_history WHERE deleted_at IS NULL) AS history,
      (SELECT COUNT(*) FROM background_assets WHERE deleted_at IS NULL) AS background_assets,
      (SELECT COUNT(*) FROM memory_plans p INNER JOIN generation_history h ON h.id = p.history_id
        WHERE h.deleted_at IS NULL) AS memory_plans
  `)
  const row = rows[0] ?? {}
  const personalKnowledge = await loadBackupPersonalKnowledge(conn)
  return {
    materialGroups: Number(row.material_groups ?? 0),
    materialItems: Number(row.material_items ?? 0),
    materialAssets: Number(row.material_assets ?? 0),
    quoteGroups: Number(row.quote_groups ?? 0),
    quoteItems: Number(row.quote_items ?? 0),
    history: Number(row.history ?? 0),
    backgroundAssets: Number(row.background_assets ?? 0),
    memoryPlans: Number(row.memory_plans ?? 0),
    personalKnowledge: personalKnowledge.reduce((total, collection) => total + collection.entries.length, 0),
  }
}

export function backupCountDifferences(current, incoming) {
  return COUNT_FIELDS.map(([key, label]) => ({
    key,
    label,
    current: Number(current?.[key] ?? 0),
    incoming: Number(incoming?.[key] ?? 0),
    delta: Number(incoming?.[key] ?? 0) - Number(current?.[key] ?? 0),
  }))
}

export async function previewManagedBackup(backupId, services) {
  const verified = await verifyManagedBackupInternal(backupId)
  const current = await services.withConfiguredConn(currentBackupCounts)
  const incoming = backupManifestCounts(verified.backup)
  const preservesKnowledge = verified.backup.personalKnowledge === undefined
  if (preservesKnowledge) incoming.personalKnowledge = current.personalKnowledge
  const fileStat = await stat(managedBackupPath(backupId))
  return {
    backup: recordFromMetadata(backupId, fileStat, verified.metadata),
    checksum: verified.checksum,
    current,
    incoming,
    differences: backupCountDifferences(current, incoming),
    warnings: [...(Array.isArray(verified.backup.warnings) ? verified.backup.warnings.slice(0, 19) : []),
      ...(preservesKnowledge ? ['旧备份未包含个人知识，当前服务端个人知识将保留。'] : [])],
  }
}

export async function restoreManagedBackup(backupId, expectedChecksum, services) {
  const verified = await verifyManagedBackupInternal(backupId)
  if (expectedChecksum && expectedChecksum !== verified.checksum) {
    throw new Error('备份文件在预览后发生变化，请重新预览再恢复')
  }
  if (services.previewRequired && expectedChecksum !== verified.checksum) {
    throw new Error('当前策略要求恢复前差异预览，请先预览此恢复点')
  }
  const restored = await services.withConfiguredConn(async (conn) => {
    const result = await services.restoreBackupZipFile(conn, verified.filePath, {
      afterRestore: ({ backup }) => services.writeRestoreOperationJournal(conn, {
        actorLabel: services.actorLabel,
        backup,
        source: 'zip',
      }),
    })
    return {
      message: `已恢复到 ${backupId}`,
      data: await services.appData(result.defaultGroupId),
    }
  })
  await writeMetadata(backupId, {
    ...verified.metadata,
    lastRestoredAt: new Date().toISOString(),
  }).catch((error) => {
    // 数据恢复已经原子提交，元数据标记失败不能把成功恢复误报为失败并诱导重复执行。
    console.warn(`[backup] 无法记录恢复时间：${error.message}`)
  })
  return restored
}
