import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { createBackupData } from './backup-create.mjs'
import { backupAssetArchivePath } from './backup-zip.mjs'

const currentSource = await readFile(new URL('./backup-create-materials.mjs', import.meta.url), 'utf8')

// 原样载入改造前的 writer 作差分参照，只替换磁盘边界以精确统计读取次数。
function writerHarness(source) {
  let reads = 0
  const code = source?.slice(source.indexOf('export function createBackupAssetWriter'), source.indexOf('export async function populateBackupMaterials'))
  const factory = code ? new Function('createBackupFileReader', 'sha256', 'backupAssetArchivePath', 'addBackupZipEntry',
    `${code.replace('export function', 'function')}; return createBackupAssetWriter`) : referenceWriter
  const createWriter = factory(
    ({ warnings }) => async (filePath, label) => {
      reads++
      if (filePath === 'missing') { warnings.push(`图片文件缺失：${label}`); return null }
      return Buffer.from(`binary:${filePath}`)
    },
    (buffer) => createHash('sha256').update(buffer).digest('hex'), backupAssetArchivePath,
    async (zip, name, content) => zip.set(name, content),
  )
  return { createWriter, reads: () => reads }
}

test('ZIP shared media keeps all metadata and warnings while reading each archive source once', async (t) => {
  const current = writerHarness(process.env.PERF_TEST_BASELINE ? null : currentSource)
  const baseline = writerHarness(null)
  const run = async ({ createWriter }) => {
    const zipFiles = new Map(), warnings = []
    const writer = createWriter({ assetMode: 'path', zipFiles, warnings })
    const results = []
    for (let index = 0; index < 100; index++) {
      results.push(await writer.backupAsset({ file_name: `别名-${index}.png`, file_path: 'shared', mime_type: 'image/png',
        file_size: 123, sort_order: index, thumbnail_path: 'thumbnail', thumbnail_mime_type: 'image/png', thumbnail_size: 45 }))
    }
    // 相同路径不同 MIME/已存哈希必须保留原有归档名；缺失警告仍逐引用保留。
    for (const asset of [
      { file_path: 'shared', mime_type: 'image/jpeg' },
      { file_path: 'shared', mime_type: 'image/png', content_hash: 'a'.repeat(64) },
      { file_path: 'same', mime_type: 'image/png', thumbnail_path: 'same', thumbnail_mime_type: 'image/png' },
      { file_path: 'missing' }, { file_path: 'missing' },
    ]) results.push(await writer.backupAsset({ file_name: '边界.png', file_size: 2, sort_order: 0, ...asset }))
    return { results, warnings, files: [...zipFiles].map(([name, content]) => [name, content.toString('hex')]) }
  }
  assert.deepEqual(await run(current), await run(baseline))
  assert.equal(current.reads(), 7)
  assert.equal(baseline.reads(), 206)
  t.diagnostic(`106 个媒体引用的模拟文件读取：${baseline.reads()} → ${current.reads()}；输出逐项相同`)
})

test('omit backup does not load or estimate excluded library file rows', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const query = conn.query.bind(conn)
  conn.query = (sql, ...args) => {
    assert.doesNotMatch(sql, /(?:FROM|JOIN)\s+library_file(?:s|_resources)\b/i)
    return query(sql, ...args)
  }
  const backup = await createBackupData(conn, { assetMode: 'omit' })
  assert.ok(backup.groups.length > 0)
})

// 7edf8e2d 中的原实现原样保留作差分参照；只注入外部 I/O 边界。
function referenceWriter(createBackupFileReader, sha256, backupAssetArchivePath, addBackupZipEntry) {
  function createBackupAssetWriter({ assetMode, zipFiles, warnings }) {
    let assetBytes = 0
    const readBackupFile = createBackupFileReader({
      assetMode,
      warnings,
      onBytes: (bytes) => { assetBytes += bytes },
    })
    const backupAsset = async (asset) => {
      if (assetMode === 'omit') return null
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
      if (assetMode === 'path') {
        const assetPath = backupAssetArchivePath({ ...asset, content_hash: contentHash }, content)
        await addBackupZipEntry(zipFiles, assetPath, content)
        if (!thumbnailContent) return { ...baseAsset, assetPath }
        const thumbnailContentHash = sha256(thumbnailContent)
        const thumbnailAssetPath = backupAssetArchivePath({
          content_hash: thumbnailContentHash,
          mime_type: asset.thumbnail_mime_type,
        }, thumbnailContent)
        await addBackupZipEntry(zipFiles, thumbnailAssetPath, thumbnailContent)
        return { ...baseAsset, assetPath, thumbnailAssetPath }
      }
      return {
        ...baseAsset,
        dataBase64: content.toString('base64'),
        ...(thumbnailContent ? { thumbnailDataBase64: thumbnailContent.toString('base64') } : {}),
      }
    }
    return { backupAsset, getAssetBytes: () => assetBytes }
  }
  return createBackupAssetWriter
}