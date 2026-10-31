import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { after } from 'node:test'

// 独立测试进程使用临时媒体目录和小预算，避免访问产品数据或制造大额内存压力。
const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-json-backup-budget-'))
process.env.APP_DATA_DIR = directory
process.env.MAX_JSON_BODY_BYTES = String(1024 * 1024)
after(() => rm(directory, { recursive: true, force: true }))
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { runSchemaMigrations } = await import('../db/migrations.mjs')
const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
const { createBackupData } = await import('./backup-create.mjs')
const { createBackupAssetWriter } = await import('./backup-create-materials.mjs')
const { createBackupHistoryQuoteMemory } = await import('./backup-create-history.mjs')
const { populateBackupLibraryFiles } = await import('./library-file-backup.mjs')
const { addBackupZipEntry, createBackupFileReader, createBackupJsonAssetBudget } = await import('./backup-stream.mjs')
const { backupAssetArchivePath } = await import('./backup-zip.mjs')
const { sha256 } = await import('../media/assets.mjs')
const budgetError = { code: 'BACKUP_JSON_ASSET_BUDGET_EXCEEDED' }

await mkdir(path.join(directory, 'uploads/materials'), { recursive: true })
for (const [name, size] of [['small', 31], ['thumbnail', 7], ['large', 192 * 1024], ['half', 96 * 1024]]) {
  await writeFile(path.join(directory, `uploads/materials/${name}.png`), Buffer.alloc(size, 0x63))
}
const asset = (name = 'small', extra = {}) => ({ file_name: `${name}.png`, file_path: `uploads/materials/${name}.png`,
  mime_type: 'image/png', file_size: 1, sort_order: 0, ...extra })
const emptyMemory = () => ({ quoteGroupRows: [], quoteItemRows: [], memoryPlanRows: [], memoryCardRows: [], memoryReviewRows: [], memoryLogRows: [] })

// 原实现逐字保留在文件末尾，合法输入在全部模式下比较完整媒体元数据、警告与归档内容。
test('bounded JSON media writer preserves previous output for valid shared, missing and thumbnail assets', async () => {
  for (const assetMode of ['base64', 'path', 'omit']) {
    const run = async (factory) => {
      const warnings = [], zipFiles = new Map()
      const writer = factory({ assetMode, zipFiles, warnings })
      const results = []
      for (let index = 0; index < 400; index++) {
        results.push(await writer.backupAsset(asset(index % 17 === 0 ? 'missing' : 'small', {
          file_name: `共享别名 ${index}`, sort_order: index, content_hash: index % 3 ? '' : 'a'.repeat(64),
          ...(index % 4 ? {} : { thumbnail_path: 'uploads/materials/thumbnail.png', thumbnail_mime_type: 'image/png' }),
        })))
      }
      return { results, warnings, files: [...zipFiles], bytes: writer.getAssetBytes() }
    }
    assert.deepEqual(await run(createBackupAssetWriter), await run(referenceCreateBackupAssetWriter))
  }
})

test('JSON media budget counts actual original and thumbnail bytes per logical copy before encoding', async () => {
  for (const input of [asset('large'), asset('half', {
    thumbnail_path: 'uploads/materials/half.png', thumbnail_mime_type: 'image/png', thumbnail_size: 1,
  })]) {
    const writer = createBackupAssetWriter({ assetMode: 'base64', warnings: [] })
    await writer.backupAsset(input)
    await writer.backupAsset(input) // 恰好 512 KiB 编码内容仍可导出。
    await assert.rejects(writer.backupAsset(input), budgetError)
    assert.ok(writer.getAssetBytes() < 512 * 1024)
  }
})

test('history capacity failures abort the backup instead of silently dropping media', async () => {
  const writer = createBackupAssetWriter({ assetMode: 'base64', warnings: [] })
  const warnings = []
  await assert.rejects(createBackupHistoryQuoteMemory({
    historyRows: [{ id: 1, result_payload: JSON.stringify({ sequence: [1], items: { 1: { assetIds: [1, 1, 1] } } }) }],
    historyAssetRows: [{ id: 1, ...asset('large') }],
  }, emptyMemory(), { assetMode: 'base64', backupAsset: writer.backupAsset, itemIdToBackupId: new Map(), warnings }), budgetError)
  assert.deepEqual(warnings, [])
})

test('memory snapshots share the same media budget as their history', async () => {
  const writer = createBackupAssetWriter({ assetMode: 'base64', warnings: [] })
  await assert.rejects(createBackupHistoryQuoteMemory({
    historyRows: [{ id: 1, result_payload: JSON.stringify({ sequence: [1], items: { 1: { assetIds: [1, 1] } } }) }],
    historyAssetRows: [{ id: 1, ...asset('large') }],
  }, { ...emptyMemory(), memoryCardRows: [{ id: 1, history_id: 1, snapshot_json: JSON.stringify({ item: { assetIds: [1] } }) }] },
  { assetMode: 'base64', backupAsset: writer.backupAsset, itemIdToBackupId: new Map(), warnings: [] }), budgetError)
})

test('library originals reserve the shared JSON budget before attempting file I/O', async () => {
  const reserveJsonAssetBytes = createBackupJsonAssetBudget('base64')
  const writer = createBackupAssetWriter({ assetMode: 'base64', warnings: [], reserveJsonAssetBytes })
  await writer.backupAsset(asset('large'))
  await writer.backupAsset(asset('large'))
  await assert.rejects(populateBackupLibraryFiles({ files: [{ id: 1, file_path: 'unreadable', file_size: 1,
    content_hash: 'a'.repeat(64) }], resources: [], groups: [] }, { assetMode: 'base64', reserveJsonAssetBytes }), budgetError)
})

test('library JSON-only limits expose the format fallback code before file I/O', async () => {
  for (const bytes of [400 * 1024, 600 * 1024]) {
    await assert.rejects(populateBackupLibraryFiles({ files: [{ id: 1, file_path: 'unreadable', file_size: bytes,
      content_hash: 'a'.repeat(64) }], resources: [], groups: [] }, { assetMode: 'base64' }), budgetError)
  }
})

test('real backup collection rejects shared-image amplification while ZIP still deduplicates it', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['媒体预算'])
  for (let index = 0; index < 3; index++) {
    const [item] = await conn.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [group.insertId, `正文 ${index}`])
    await conn.execute(`INSERT INTO material_assets (item_id, file_name, file_path, mime_type, file_size, content_hash, sort_order)
      VALUES (?, ?, ?, 'image/png', ?, ?, 0)`, [item.insertId, `副本 ${index}.png`, 'uploads/materials/large.png', 192 * 1024, 'a'.repeat(64)])
  }
  await assert.rejects(createBackupData(conn), budgetError)
  const zipFiles = new Map()
  const backup = await createBackupData(conn, { assetMode: 'path', zipFiles })
  assert.equal(backup.assetBytes, 192 * 1024)
  assert.equal([...zipFiles.keys()].filter((name) => name.startsWith('assets/')).length, 1)
  assert.deepEqual(backup.warnings, [])
})

// a8cedc2e 中的 writer 原实现；不改编码、缺失警告、哈希、顺序或 ZIP 去重逻辑。
function referenceCreateBackupAssetWriter({ assetMode, zipFiles, warnings }) {
  let assetBytes = 0
  const readBackupFile = createBackupFileReader({
    assetMode,
    warnings,
    onBytes: (bytes) => { assetBytes += bytes },
  })
  // ZIP 已归档的文件只保留路径/哈希，不缓存 Buffer；共享图片不会反复读盘。
  const archivedFiles = new Map()
  async function archiveFile(filePath, label, mimeType, storedHash = '') {
    const key = JSON.stringify([filePath, mimeType, storedHash])
    if (archivedFiles.has(key)) return archivedFiles.get(key)
    const content = await readBackupFile(filePath, label)
    if (!content) return null
    const hash = storedHash || sha256(content)
    const archivePath = backupAssetArchivePath({ content_hash: hash, mime_type: mimeType }, content)
    await addBackupZipEntry(zipFiles, archivePath, content)
    const saved = { archivePath, hash, size: content.length }
    archivedFiles.set(key, saved)
    return saved
  }
  const backupAsset = async (asset) => {
    if (assetMode === 'omit') return null
    if (assetMode === 'path') {
      const original = await archiveFile(asset.file_path, asset.file_name, asset.mime_type, `${asset.content_hash ?? ''}`.trim())
      if (!original) return null
      const thumbnail = asset.thumbnail_path
        ? await archiveFile(asset.thumbnail_path, `${asset.file_name} 缩略图`, asset.thumbnail_mime_type)
        : null
      return {
        fileName: asset.file_name, mimeType: asset.mime_type, fileSize: Number(asset.file_size),
        contentHash: original.hash, sortOrder: Number(asset.sort_order), assetPath: original.archivePath,
        ...(thumbnail ? { thumbnailMimeType: asset.thumbnail_mime_type,
          thumbnailSize: Number(asset.thumbnail_size ?? thumbnail.size), thumbnailAssetPath: thumbnail.archivePath } : {}),
      }
    }
    const content = await readBackupFile(asset.file_path, asset.file_name)
    if (!content) return null
    const thumbnailContent = asset.thumbnail_path
      ? await readBackupFile(asset.thumbnail_path, `${asset.file_name} 缩略图`)
      : null
    const contentHash = `${asset.content_hash ?? ''}`.trim() || sha256(content)
    const baseAsset = {
      fileName: asset.file_name,
      mimeType: asset.mime_type,
      fileSize: Number(asset.file_size),
      contentHash,
      sortOrder: Number(asset.sort_order),
    }
    if (thumbnailContent) {
      baseAsset.thumbnailMimeType = asset.thumbnail_mime_type
      baseAsset.thumbnailSize = Number(asset.thumbnail_size ?? thumbnailContent.length)
    }
    return {
      ...baseAsset,
      dataBase64: content.toString('base64'),
      ...(thumbnailContent ? { thumbnailDataBase64: thumbnailContent.toString('base64') } : {}),
    }
  }
  return { backupAsset, getAssetBytes: () => assetBytes }
}