import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { validateSourceArtifact } from '../../shared/materialImportCommandSchemas.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { insertMaterialSourceArtifact, loadLatestMaterialSourceArtifact, loadMaterialSourceArtifactBackup, normalizeSourceArtifact, restoreMaterialSourceArtifactBackup, sourceArtifactCanonicalText } from './source-artifacts.mjs'

function nativeSource() {
  const bytes = Buffer.from([0, 255, 254, 65, 0])
  return {
    schemaVersion: 2, sourceKind: 'clipboard', captureMode: 'native-clipboard', capturedAt: '2026-10-11T00:00:00.000Z', primaryMimeType: 'text/rtf', files: [],
    parts: [{ mimeType: 'text/rtf', role: 'original', encoding: 'binary', dataBase64: bytes.toString('base64'), byteLength: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), itemIndex: 0, nativeType: 'public.rtf' }],
  }
}

test('native binary parts preserve exact odd-length bytes, hashes and UTI metadata', () => {
  const source = nativeSource()
  const validated = validateSourceArtifact(source, '原文')
  const normalized = normalizeSourceArtifact(validated, '整理正文')
  assert.equal(normalized.schemaVersion, 2)
  assert.equal(normalized.captureMode, 'native-clipboard')
  assert.deepEqual(normalized.parts[1], source.parts[0])
  assert.equal(sourceArtifactCanonicalText(normalized), '整理正文')
  assert.equal(sourceArtifactCanonicalText({ parts: [{ ...source.parts[0], role: 'canonical' }] }), '')
})

test('binary canonical content and binary data mislabeled as legacy source are rejected', () => {
  const source = nativeSource()
  assert.throws(() => validateSourceArtifact({ ...source, schemaVersion: 1 }, '原文'))
  assert.throws(() => normalizeSourceArtifact({ ...source, schemaVersion: 1 }, '正文'), /版本 2/)
  const canonical = { ...source, parts: [{ ...source.parts[0], role: 'canonical' }] }
  assert.throws(() => validateSourceArtifact(canonical, '原文'))
  assert.throws(() => normalizeSourceArtifact(canonical, '正文'), /编码不支持/)
})

test('native source corruption cannot pass the material normalization boundary', () => {
  const source = nativeSource()
  assert.throws(() => normalizeSourceArtifact({ ...source, parts: [{ ...source.parts[0], sha256: 'a'.repeat(64) }] }, ''), /完整性/)
  assert.throws(() => normalizeSourceArtifact({ ...source, parts: [{ ...source.parts[0], byteLength: 4 }] }, ''), /长度/)
  assert.throws(() => normalizeSourceArtifact({ ...source, parts: [{ ...source.parts[0], itemIndex: -1 }] }, ''), /顺序/)
})

test('derived HTML retains its role without changing raw RTF bytes', () => {
  const source = nativeSource()
  const html = Buffer.from('<p>正文</p>', 'utf16le')
  source.parts.push({ mimeType: 'text/html', role: 'derived', encoding: 'utf-16le-code-units', dataBase64: html.toString('base64'), byteLength: html.length, sha256: '' })
  const normalized = normalizeSourceArtifact(validateSourceArtifact(source, '原文'), '正文')
  assert.equal(normalized.parts[2].role, 'derived')
  assert.deepEqual(normalized.parts[1], source.parts[0])
})

test('native raw bytes survive material storage and externalized backup restoration', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['原生来源'])
    const [item] = await connection.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [Number(group.insertId), '正文'])
    const source = nativeSource()
    await insertMaterialSourceArtifact(connection, Number(item.insertId), source, '正文')
    const stored = await loadLatestMaterialSourceArtifact(connection, Number(item.insertId))
    assert.equal(stored.integrityVerified, true)
    assert.deepEqual(stored.parts[1], source.parts[0])
    const files = new Map()
    const backup = await loadMaterialSourceArtifactBackup(connection, { addArtifact: async (name, data) => files.set(name, data) })
    const [copy] = await connection.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [Number(group.insertId), '正文'])
    await restoreMaterialSourceArtifactBackup(connection, Number(copy.insertId), backup.artifactsByItemId.get(Number(item.insertId)), '正文', { readArtifactJson: async (reference) => files.get(reference.artifactPath).toString('utf8') })
    const restored = await loadLatestMaterialSourceArtifact(connection, Number(copy.insertId))
    assert.equal(restored.schemaVersion, 2)
    assert.equal(restored.integrityVerified, true)
    assert.deepEqual(restored.parts[1], source.parts[0])
  } finally { await connection.end() }
})