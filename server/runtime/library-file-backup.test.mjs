import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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