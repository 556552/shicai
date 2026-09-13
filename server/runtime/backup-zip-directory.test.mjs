import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { createBackupZip, inspectBackupZip, inspectBackupZipFile } from './backup-zip.mjs'

const backup = { version: 13, groups: [{ name: 'directory test', items: [] }] }
const fixture = (await createBackupZip({}, { createBackupData: async () => backup })).buffer

test('export and restore enforce the same configurable ZIP directory budget', async () => {
  const script = `
    import assert from 'node:assert/strict';
    import { mkdtemp, rm } from 'node:fs/promises';
    import os from 'node:os';
    import path from 'node:path';
    import { createBackupZip, createBackupZipFile } from ${JSON.stringify(new URL('./backup-zip.mjs', import.meta.url).href)};
    const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-zip-export-limit-'));
    const options = { createBackupData: async (_conn, { zipFiles }) => {
      for (let i = 0; i < 1000; i++) {
        const name = 'assets/' + String(i).padStart(64, '0') + '.png';
        if (zipFiles.add) await zipFiles.add(name, Buffer.alloc(0));
        else zipFiles.set(name, Buffer.alloc(0));
      }
      return { groups: [] };
    }};
    try {
      await assert.rejects(createBackupZip({}, options), /目录/);
      await assert.rejects(createBackupZipFile({}, path.join(directory, 'backup.zip'), options), /目录/);
    } finally { await rm(directory, { recursive: true, force: true }); }
  `
  await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, MAX_ZIP_DIRECTORY_BYTES: '65536' }, timeout: 10_000,
  })
})

test('ZIP readers accept a bounded central-directory digital signature', async () => {
  const signature = Buffer.alloc(10)
  signature.writeUInt32LE(0x05054b50)
  signature.writeUInt16LE(4, 4)
  const end = Buffer.from(fixture.subarray(-22))
  end.writeUInt32LE(end.readUInt32LE(12) + signature.length, 12)
  const buffer = Buffer.concat([fixture.subarray(0, -22), signature, end])
  await inspectBoth(buffer, async (inspect) => assert.deepEqual((await inspect()).backup, backup))
  buffer.writeUInt16LE(5, fixture.length - 22 + 4)
  await inspectBoth(buffer, async (inspect) => assert.rejects(inspect(), /目录/))
})

async function inspectBoth(buffer, verify) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-zip-directory-'))
  const filePath = path.join(directory, 'backup.zip')
  try {
    await writeFile(filePath, buffer)
    await verify(() => inspectBackupZip(buffer))
    await verify(() => inspectBackupZipFile(filePath))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('ZIP comments containing an end signature do not hide the actual directory', async () => {
  const comment = Buffer.alloc(32)
  comment.writeUInt32LE(0x06054b50)
  const buffer = Buffer.concat([fixture, comment])
  buffer.writeUInt16LE(comment.length, fixture.length - 2)
  await inspectBoth(buffer, async (inspect) => assert.deepEqual((await inspect()).backup, backup))
})

test('ZIP readers reject multi-disk archives and mismatched directory boundaries', async () => {
  for (const corrupt of [
    (buffer) => buffer.writeUInt16LE(1, buffer.length - 18),
    (buffer) => buffer.writeUInt32LE(0, buffer.length - 10),
    (buffer) => buffer.writeUInt16LE(2, buffer.length - 12),
  ]) {
    const buffer = Buffer.from(fixture)
    corrupt(buffer)
    await inspectBoth(buffer, async (inspect) => assert.rejects(inspect(), /目录|分卷/))
  }
})

test('oversized ZIP directories are rejected before allocating their declared size', async (t) => {
  const padding = Buffer.alloc(20 * 1024 * 1024)
  const end = Buffer.from(fixture.subarray(-22))
  end.writeUInt32LE(end.readUInt32LE(12) + padding.length, 12)
  const buffer = Buffer.concat([fixture.subarray(0, -22), padding, end])
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-zip-budget-'))
  const filePath = path.join(directory, 'backup.zip')
  try {
    await writeFile(filePath, buffer)
    const allocate = Buffer.allocUnsafe
    let largestAllocation = 0
    t.mock.method(Buffer, 'allocUnsafe', (size, ...args) => {
      largestAllocation = Math.max(largestAllocation, size)
      return allocate(size, ...args)
    })
    const result = await inspectBackupZipFile(filePath).then(() => null, (error) => error)
    assert.ok(largestAllocation <= 16 * 1024 * 1024, `directory allocation was ${largestAllocation} bytes`)
    assert.match(result?.message ?? '', /目录/)
    await assert.rejects(inspectBackupZip(buffer), /目录/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})