import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createBackupZipFile, inspectBackupZipFile, restoreBackupZipFile } from './backup-zip.mjs'

const hash = (buffer) => createHash('sha256').update(buffer).digest('hex')

test('arbitrary ZIP files stream out and restore with exact size and SHA validation', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-library-zip-'))
  const content = Buffer.alloc(2 * 1024 * 1024, 0xb3)
  const source = path.join(directory, 'source.unknown')
  const zip = path.join(directory, 'backup.zip')
  const output = path.join(directory, 'restored.unknown')
  const binary = { fileSize: content.length, contentHash: hash(content), assetPath: 'library-files/original.bin' }
  try {
    await writeFile(source, content)
    await createBackupZipFile({}, zip, { createBackupData: async (_conn, { zipFiles }) => {
      await zipFiles.addFile(binary.assetPath, source, { sizeBytes: binary.fileSize, sha256: binary.contentHash })
      return { groups: [], libraryFiles: { version: 1, files: [{ binary }] } }
    } })
    const inspected = await inspectBackupZipFile(zip)
    assert.equal(inspected.entryCount, 2)
    await restoreBackupZipFile({}, zip, { restoreBackupData: async (_conn, backup, options) => {
      assert.equal(backup.libraryFiles.files[0].binary.contentHash, binary.contentHash)
      await options.readAssetToFile(binary, output, { sizeBytes: binary.fileSize, sha256: binary.contentHash })
      return 9
    } })
    assert.equal(hash(await readFile(output)), binary.contentHash)
    await rm(output)
    await assert.rejects(restoreBackupZipFile({}, zip, { restoreBackupData: async (_conn, _backup, options) => {
      await options.readAssetToFile(binary, output, { sha256: '0'.repeat(64) })
    } }), /校验失败/)
    await assert.rejects(readFile(output), { code: 'ENOENT' })
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('streaming ZIP export rejects changed source metadata and corrupt content', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-library-corrupt-'))
  const source = path.join(directory, 'source.bin')
  const zip = path.join(directory, 'backup.zip')
  try {
    await writeFile(source, Buffer.from('original arbitrary binary'))
    await assert.rejects(createBackupZipFile({}, zip, { createBackupData: async (_conn, { zipFiles }) => {
      await zipFiles.addFile('library-files/x.bin', source, { sha256: '0'.repeat(64) })
      return { groups: [] }
    } }), /校验失败/)
    await assert.rejects(readFile(zip), { code: 'ENOENT' })
    await createBackupZipFile({}, zip, { createBackupData: async (_conn, { zipFiles }) => {
      await zipFiles.addFile('library-files/x.bin', source)
      return { groups: [] }
    } })
    const content = await readFile(zip)
    const dataOffset = 30 + content.readUInt16LE(26) + content.readUInt16LE(28)
    content[dataOffset] ^= 1
    await writeFile(zip, content)
    await assert.rejects(inspectBackupZipFile(zip), /校验失败/)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('default file ZIP budget preserves originals larger than the unchanged legacy media budget', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-library-large-backup-'))
  // 单独进程导入配置，避免沿用其他测试已初始化的 APP_DATA_DIR。
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const source = path.join(directory, 'uploads/library-files/11111111-1111-4111-8111-111111111111/large-original.bin')
  const size = 129 * 1024 * 1024
  try {
    await mkdir(path.dirname(source), { recursive: true })
    await writeFile(source, Buffer.alloc(0)); await truncate(source, size)
    const digest = createHash('sha256')
    for await (const chunk of createReadStream(source)) digest.update(chunk)
    const hash = digest.digest('hex')
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      const { createBackupZipFile, inspectBackupZipFile } = await import(${JSON.stringify(new URL('./backup-zip.mjs', import.meta.url).href)})
      const { populateBackupLibraryFiles } = await import(${JSON.stringify(new URL('./library-file-backup.mjs', import.meta.url).href)})
      const { MAX_BACKUP_ASSET_BYTES } = await import(${JSON.stringify(new URL('./config.mjs', import.meta.url).href)})
      const file = { id: 1, group_id: 1, file_name: 'large-original.bin', relative_path: 'large-original.bin',
        file_size: ${size}, content_hash: ${JSON.stringify(hash)}, file_path: 'uploads/library-files/11111111-1111-4111-8111-111111111111/large-original.bin' }
      const saved = await createBackupZipFile({}, process.env.TEST_BACKUP_PATH, { createBackupData: async (_conn, { zipFiles }) => ({ groups: [],
        libraryFiles: await populateBackupLibraryFiles({ files: [file], resources: [], groups: [{ id: 1, name: '大文件库' }] }, { assetMode: 'path', zipFiles }) }) })
      await inspectBackupZipFile(saved.filePath)
      console.log(JSON.stringify({ mediaBudget: MAX_BACKUP_ASSET_BYTES, fileBytes: saved.backup.libraryFiles.assetBytes }))
    `], { env: { ...process.env, APP_DATA_DIR: directory, TEST_BACKUP_PATH: path.join(directory, 'large.zip'),
      MAX_BACKUP_ASSET_BYTES: String(128 * 1024 * 1024), LIBRARY_FILE_BACKUP_MAX_BYTES: String(1024 * 1024 * 1024),
      MAX_ZIP_ENTRY_BYTES: String(1024 * 1024 * 1024), MAX_ZIP_RESTORE_BYTES: String(1184 * 1024 * 1024) } })
    assert.deepEqual(JSON.parse(stdout), { mediaBudget: 128 * 1024 * 1024, fileBytes: size })
  } finally { await rm(directory, { recursive: true, force: true }) }
})