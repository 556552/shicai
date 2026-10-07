import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'library-restore-budget-'))
process.env.APP_DATA_DIR = directory
process.env.LIBRARY_FILE_MAX_BYTES = '1024'
process.env.LIBRARY_FILE_QUOTA_BYTES = '1024'
process.env.LIBRARY_FILE_MAX_RESOURCES = '1'
process.env.LIBRARY_FILE_DISK_WATERMARK_BYTES = '0'
const { prepareLibraryFileRestore } = await import('./library-file-backup.mjs')
after(() => rm(directory, { recursive: true, force: true }))
const binary = (content) => ({ fileSize: content.length, contentHash: createHash('sha256').update(content).digest('hex'), dataBase64: content.toString('base64') })
function backup(content = Buffer.from('small'), resources = []) {
  return { libraryFiles: { version: 1, groups: [{ backupId: 'group-1', name: '预算测试库' }], files: [{
    groupBackupId: 'group-1', file_name: 'original.bin', relative_path: 'original.bin', mime_type: 'application/octet-stream',
    preview_kind: 'download', preview_status: 'unsupported', binary: binary(content), resources,
  }] } }
}
const resource = (name, content = Buffer.from(name)) => ({ role: 'resource', file_name: name, relative_path: name,
  mime_type: 'application/octet-stream', binary: binary(content) })

test('restore rejects target quota, original-file and per-file resource limits before publication', async () => {
  await assert.rejects(prepareLibraryFileRestore(backup(Buffer.alloc(1025))), /单文件容量/)
  await assert.rejects(prepareLibraryFileRestore(backup(Buffer.alloc(1024), [resource('different.bin')])), /容量配额/)
  await assert.rejects(prepareLibraryFileRestore(backup(Buffer.from('small'), [resource('a.bin'), resource('b.bin')])), /资源数量/)
  const files = await readdir(path.join(directory, 'uploads/library-files'), { recursive: true }).catch(() => [])
  assert.equal(files.some((name) => name.endsWith('.bin')), false)
})

test('restore rejects incomplete directory budgets and malformed directory metadata before publication', async () => {
  const large = backup(); large.libraryFiles.files[0].metadata_json = JSON.stringify({ directories: ['a/b'] })
  await assert.rejects(prepareLibraryFileRestore(large), /目录数量/)
  const malformed = backup(); malformed.libraryFiles.files[0].metadata_json = JSON.stringify({ directories: ['../escape'] })
  await assert.rejects(prepareLibraryFileRestore(malformed), /路径/)
  const { libraryDirectories } = await import('./library-file-directories.mjs')
  assert.deepEqual(libraryDirectories(['a/b'], [], Infinity), ['a', 'a/b'], '已有目录读取不受后来降低的写入限额截断')
})

test('restore retains disk safety margin even when backup limits allow its binary content', async () => {
  const execute = promisify(execFile)
  const childRoot = await mkdtemp(path.join(os.tmpdir(), 'library-restore-disk-'))
  try {
    const { stdout } = await execute(process.execPath, ['--input-type=module', '-e', `
      const { prepareLibraryFileRestore } = await import(${JSON.stringify(new URL('./library-file-backup.mjs', import.meta.url).href)})
      const backup = ${JSON.stringify(backup())}
      try { await prepareLibraryFileRestore(backup); process.exitCode = 2 }
      catch (error) { console.log(error.message) }
    `], { env: { ...process.env, APP_DATA_DIR: childRoot, LIBRARY_FILE_DISK_WATERMARK_BYTES: String(Number.MAX_SAFE_INTEGER) } })
    assert.match(stdout, /磁盘空间不足/)
    assert.equal((await readdir(path.join(childRoot, 'uploads/library-files'), { recursive: true })).some((name) => name.endsWith('.bin')), false)
  } finally { await rm(childRoot, { recursive: true, force: true }) }
})