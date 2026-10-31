import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-backup-consistency-'))
process.env.APP_DATA_DIR = directory
process.env.MAX_JSON_BODY_BYTES = String(1024 * 1024)
after(() => rm(directory, { recursive: true, force: true }))
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { runSchemaMigrations } = await import('../db/migrations.mjs')
const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
const { createBackupData } = await import('./backup-create.mjs')
const { removeUnreferencedMaterialFiles } = await import('../media/assets.mjs')
const { readJsonBody } = await import('./http.mjs')
const { withLibraryFileBackupLease } = await import('./library-file-backup.mjs')

async function fixture(text, bytes = 32) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['备份验证'])
  const [item] = await conn.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [group.insertId, text])
  const file = `uploads/materials/${Date.now()}-${Math.random()}.png`
  const content = Buffer.alloc(bytes, 0x63)
  Buffer.from('89504e470d0a1a0a', 'hex').copy(content)
  await mkdir(path.dirname(path.join(directory, file)), { recursive: true })
  await writeFile(path.join(directory, file), content)
  await conn.execute(`INSERT INTO material_assets (item_id, file_name, file_path, mime_type, file_size, content_hash, sort_order)
    VALUES (?, 'old.png', ?, 'image/png', ?, '', 0)`, [item.insertId, file, bytes])
  return { conn, file, content, itemId: item.insertId }
}

test('JSON and ZIP snapshots retain replaced images until all backup readers finish', async () => {
  for (const assetMode of ['base64', 'path']) {
    const { conn, file, content, itemId } = await fixture('正文')
    try {
      const originalCommit = conn.commit.bind(conn)
      let replaced = false
      conn.commit = async () => {
        await originalCommit()
        if (replaced) return
        replaced = true
        // 在快照释放和图片读取之间模拟另一写入者换图，回收必须延后而非使快照缺图。
        await conn.execute('DELETE FROM material_assets WHERE item_id = ?', [itemId])
        await removeUnreferencedMaterialFiles(conn, [file])
      }
      const zipFiles = new Map()
      const backup = await createBackupData(conn, { assetMode, zipFiles })
      const saved = backup.groups.find((group) => group.name === '备份验证').items[0].assets
      assert.equal(saved.length, 1)
      assert.deepEqual(backup.warnings, [])
      assert.deepEqual(assetMode === 'path' ? zipFiles.get(saved[0].assetPath) : Buffer.from(saved[0].dataBase64, 'base64'), content)
      await assert.rejects(stat(path.join(directory, file)), { code: 'ENOENT' })
    } finally { await conn.end() }
  }
})

test('JSON rejects combined text/media or escaped text beyond its restore body budget', async () => {
  for (const [text, bytes] of [['x'.repeat(800 * 1024), 350 * 1024], ['"'.repeat(600 * 1024), 32]]) {
    const { conn } = await fixture(text, bytes)
    try {
      await assert.rejects(createBackupData(conn), { code: 'BACKUP_JSON_BODY_BUDGET_EXCEEDED' })
      const zip = await createBackupData(conn, { assetMode: 'path', zipFiles: new Map() })
      assert.equal(zip.groups.find((group) => group.name === '备份验证').items[0].value, text)
    } finally { await conn.end() }
  }
})

test('a valid JSON backup with its label fits the actual restore reader unchanged', async () => {
  const { conn } = await fixture('x'.repeat(200 * 1024), 100 * 1024)
  try {
    const backup = await createBackupData(conn, { label: '完整备份' })
    const body = Buffer.from(JSON.stringify({ backup }))
    const req = Readable.from([body])
    req.headers = { 'content-length': String(body.length) }
    assert.deepEqual(await readJsonBody(req), { backup })
    assert.equal(backup.label, '完整备份')
  } finally { await conn.end() }
})

test('failed physical image deletion stays queued and succeeds on a later drain', async () => {
  const { conn } = await fixture('保留其他已引用图片')
  const relative = 'uploads/materials/retry.png'
  const target = path.join(directory, relative)
  try {
    // 用目录模拟无法 unlink 的旧路径；失败不能丢弃已经持久化的回收任务。
    await mkdir(target)
    await assert.rejects(removeUnreferencedMaterialFiles(conn, [relative]))
    await rm(target, { recursive: true })
    await writeFile(target, 'retry')
    await withLibraryFileBackupLease(conn, async () => undefined)
    await assert.rejects(stat(target), { code: 'ENOENT' })
  } finally { await conn.end() }
})