import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { zipSync } from 'fflate'
import { stageClipboardHelperRelease } from './stage-clipboard-helper-release.mjs'

const infoPath = 'ShicaiClipboardHelper.app/Contents/Info.plist'
const escapeXML = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const bundlePlist = (release) => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>ShicaiClipboardServerURL</key><string>${escapeXML(release.serverURL)}</string><key>CFBundleShortVersionString</key><string>${escapeXML(release.version)}</string><key>LSMinimumSystemVersion</key><string>${escapeXML(release.minimumMacOS)}</string></dict></plist>`)
const packageArchive = (release) => zipSync({ [infoPath]: bundlePlist(release) })
async function writePackage(root, release, archive) {
  release.byteLength = archive.byteLength
  release.sha256 = createHash('sha256').update(archive).digest('hex')
  await writeFile(path.join(root, release.fileName), archive)
  await writeFile(path.join(root, 'release-metadata.json'), JSON.stringify(release))
}

async function fixture(action) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'shicai-helper-stage-'))
  try {
    const release = { protocolVersion: 1, version: '0.1.0', fileName: 'helper.zip', byteLength: 1,
      sha256: '0'.repeat(64), serverURL: 'https://example.com/workspace', minimumMacOS: '13.0',
      architectures: ['arm64', 'x86_64'], distribution: 'development' }
    const archive = packageArchive(release)
    const manifest = path.join(root, 'release-metadata.json')
    await writePackage(root, release, archive)
    await action({ root, archive, release, manifest })
  } finally { await rm(root, { recursive: true, force: true }) }
}

test('release staging preserves package bytes, strips nonpublic metadata and fingerprints public configuration', async () => fixture(async ({ root, archive, release, manifest }) => {
  await writeFile(manifest, JSON.stringify({ ...release, pairingCode: 'not-for-public-package' }))
  const options = { allowDevelopment: true, serverURL: 'https://example.com/workspace/' }
  const first = await stageClipboardHelperRelease(root, path.join(root, 'first'), options)
  assert.match(first, /^[a-f0-9]{64}$/)
  assert.deepEqual(await readFile(path.join(root, 'first', release.fileName)), Buffer.from(archive))
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'first', 'release-metadata.json'), 'utf8')), release)
  assert.equal(await stageClipboardHelperRelease(root, path.join(root, 'second'), options), first)
  const different = { ...release, serverURL: 'https://other.example/workspace' }
  await writePackage(root, different, packageArchive(different))
  assert.notEqual(await stageClipboardHelperRelease(root, path.join(root, 'other'), { allowDevelopment: true }), first)
}))

test('staging rejects wrong sites, unapproved development builds, missing/corrupt packages and single-architecture releases', async () => fixture(async ({ root, release, manifest }) => {
  const destination = path.join(root, 'rejected')
  await assert.rejects(stageClipboardHelperRelease(root, destination), /已公证包/)
  await assert.rejects(stageClipboardHelperRelease(root, destination, { allowDevelopment: true, serverURL: 'https://other.example' }), /地址.*不一致/)
  await writeFile(manifest, JSON.stringify({ ...release, architectures: ['arm64'] }))
  await assert.rejects(stageClipboardHelperRelease(root, destination, { allowDevelopment: true }), /通用助手包/)
  await writeFile(manifest, JSON.stringify({ ...release, sha256: '0'.repeat(64) }))
  await assert.rejects(stageClipboardHelperRelease(root, destination, { allowDevelopment: true }), /校验/)
  await rm(path.join(root, release.fileName))
  await assert.rejects(stageClipboardHelperRelease(root, destination, { allowDevelopment: true }), /发布/)
}))

test('deployment CLI validates the runtime site as well as the maintenance site before emitting an image fingerprint', async () => fixture(async ({ root, release }) => {
  const script = new URL('./stage-clipboard-helper-release.mjs', import.meta.url)
  const result = spawnSync(process.execPath, [(await import('node:url')).fileURLToPath(script), root, path.join(root, 'runtime-check'), release.serverURL, 'https://wrong-runtime.example'], {
    env: { ...process.env, CLIPBOARD_HELPER_ALLOW_DEVELOPMENT: '1' }, encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /地址.*不一致/)
}))

test('staging rejects metadata that disagrees with the actual bundle address, version or minimum system', async () => fixture(async ({ root, release, manifest }) => {
  for (const patch of [{ serverURL: 'https://other.example/workspace' }, { version: '0.2.0' }, { minimumMacOS: '14.0' }]) {
    await writeFile(manifest, JSON.stringify({ ...release, ...patch }))
    await assert.rejects(stageClipboardHelperRelease(root, path.join(root, 'mismatch'), { allowDevelopment: true }), /内置.*不一致/)
  }
}))

test('staging reads only a bounded, valid and uniquely named bundle plist', async () => fixture(async ({ root, release }) => {
  for (const entries of [
    { 'Other.app/Contents/Info.plist': bundlePlist(release) },
    { [infoPath]: Buffer.from('not a plist') },
    { [infoPath]: Buffer.alloc(65537, 32) },
    { [infoPath]: Buffer.from('<plist version="1.0"><array><string>invalid root</string></array></plist>') },
  ]) {
    await writePackage(root, release, zipSync(entries))
    await assert.rejects(stageClipboardHelperRelease(root, path.join(root, 'invalid-plist'), { allowDevelopment: true }), /内置配置校验失败/)
  }
  // ZIP permits duplicate members even though ordinary object-based zip builders cannot create them.
  const archivePath = path.join(root, release.fileName)
  const duplicate = spawnSync('python3', ['-c', 'import sys, zipfile; data=sys.stdin.buffer.read(); archive=zipfile.ZipFile(sys.argv[1], "w"); archive.writestr(sys.argv[2], data); archive.writestr(sys.argv[2], data); archive.close()', archivePath, infoPath], { input: bundlePlist(release) })
  assert.equal(duplicate.status, 0)
  await writePackage(root, release, await readFile(archivePath))
  await assert.rejects(stageClipboardHelperRelease(root, path.join(root, 'duplicate-plist'), { allowDevelopment: true }), /内置配置校验失败/)
}))