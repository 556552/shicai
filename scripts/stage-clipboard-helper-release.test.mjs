import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { stageClipboardHelperRelease } from './stage-clipboard-helper-release.mjs'

const infoPath = 'ShicaiClipboardHelper.app/Contents/Info.plist'
const escapeXML = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const bundlePlist = (release) => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleName</key><string>ShicaiClipboardHelper</string><key>CFBundleIdentifier</key><string>com.lishihe.random-token-studio.clipboard-helper</string><key>CFBundleExecutable</key><string>ShicaiClipboardAgent</string><key>CFBundlePackageType</key><string>APPL</string><key>ShicaiClipboardServerURL</key><string>${escapeXML(release.serverURL)}</string><key>CFBundleShortVersionString</key><string>${escapeXML(release.version)}</string><key>LSMinimumSystemVersion</key><string>${escapeXML(release.minimumMacOS)}</string></dict></plist>`)
const binaryPath = 'ShicaiClipboardHelper.app/Contents/MacOS/ShicaiClipboardAgent'
function executableFixture() {
  const bytes = Buffer.alloc(112)
  bytes.writeUInt32BE(0xcafebabe, 0); bytes.writeUInt32BE(2, 4)
  for (const [index, cpu] of [0x01000007, 0x0100000c].entries()) {
    const offset = 48 + index * 32
    const entry = 8 + index * 20
    bytes.writeUInt32BE(cpu, entry); bytes.writeUInt32BE(offset, entry + 8)
    bytes.writeUInt32BE(32, entry + 12); bytes.writeUInt32BE(4, entry + 16)
    bytes.writeUInt32LE(0xfeedfacf, offset); bytes.writeUInt32LE(cpu, offset + 4)
    bytes.writeUInt32LE(2, offset + 12)
  }
  return bytes
}
const packageArchive = (release) => zipSync({ [infoPath]: bundlePlist(release), [binaryPath]: executableFixture() })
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
  const result = spawnSync(process.execPath, [fileURLToPath(script), root, path.join(root, 'runtime-check'), release.serverURL, 'https://wrong-runtime.example'], {
    env: { ...process.env, CLIPBOARD_HELPER_ALLOW_DEVELOPMENT: '1' }, encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /地址.*不一致/)
  await assert.rejects(readFile(path.join(root, 'runtime-check', 'release-metadata.json')), { code: 'ENOENT' })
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
    await assert.rejects(stageClipboardHelperRelease(root, path.join(root, 'invalid-plist'), { allowDevelopment: true }), /内置配置.*校验失败/)
  }
  // ZIP permits duplicate members even though ordinary object-based zip builders cannot create them.
  const archivePath = path.join(root, release.fileName)
  const duplicate = spawnSync('python3', ['-c', 'import sys, zipfile; data=sys.stdin.buffer.read(); archive=zipfile.ZipFile(sys.argv[1], "w"); archive.writestr(sys.argv[2], data); archive.writestr(sys.argv[2], data); archive.close()', archivePath, infoPath], { input: bundlePlist(release) })
  assert.equal(duplicate.status, 0)
  await writePackage(root, release, await readFile(archivePath))
  await assert.rejects(stageClipboardHelperRelease(root, path.join(root, 'duplicate-plist'), { allowDevelopment: true }), /内置配置.*校验失败/)
}))

test('staging refuses to overwrite a nonempty destination and keeps the previously verified package', async () => fixture(async ({ root, release }) => {
  const destination = path.join(root, 'published')
  const options = { allowDevelopment: true }
  await stageClipboardHelperRelease(root, destination, options)
  const previous = await readFile(path.join(destination, release.fileName))
  const next = { ...release, serverURL: 'https://next.example/workspace' }
  await writePackage(root, next, packageArchive(next))
  await assert.rejects(stageClipboardHelperRelease(root, destination, options), /非空|已有/)
  assert.deepEqual(await readFile(path.join(destination, release.fileName)), previous)
}))

test('all failed staging checks clean temporary output while an existing empty destination remains usable', async () => fixture(async ({ root, release }) => {
  const destination = path.join(root, 'empty')
  await mkdir(destination)
  const before = await readdir(root)
  await assert.rejects(stageClipboardHelperRelease(root, destination, { allowDevelopment: true, serverURLs: ['https://wrong.example'] }), /地址.*不一致/)
  assert.deepEqual(await readdir(root), before)
  assert.deepEqual(await readdir(destination), [])
  await stageClipboardHelperRelease(root, destination, { allowDevelopment: true })
  assert.deepEqual(JSON.parse(await readFile(path.join(destination, 'release-metadata.json'), 'utf8')), release)
}))

test('staging rejects directory aliases, missing executables, false architectures, unsafe ZIP paths and forged public status', async () => fixture(async ({ root, release, manifest }) => {
  const destination = path.join(root, 'checked')
  const alias = path.join(root, 'alias')
  await symlink(root, alias, 'dir')
  await assert.rejects(stageClipboardHelperRelease(root, alias, { allowDevelopment: true }), /已有/)
  const valid = { [infoPath]: bundlePlist(release), [binaryPath]: executableFixture() }
  const wrongCPU = executableFixture(); wrongCPU.writeUInt32LE(0x01000007, 84)
  for (const entries of [{ [infoPath]: valid[infoPath] }, { ...valid, [binaryPath]: wrongCPU }, { ...valid, '../outside.txt': Buffer.from('escape') }, { ...valid, [binaryPath]: Buffer.from('not executable') }]) {
    await writePackage(root, release, zipSync(entries))
    await assert.rejects(stageClipboardHelperRelease(root, destination, { allowDevelopment: true }), /内置配置.*校验失败/)
    await assert.rejects(readFile(path.join(destination, 'release-metadata.json')), { code: 'ENOENT' })
  }
  await writePackage(root, release, packageArchive(release))
  await writeFile(manifest, JSON.stringify({ ...release, distribution: 'notarized' }))
  await assert.rejects(stageClipboardHelperRelease(root, destination), /签名校验失败/)
  assert.equal((await readdir(root)).some((name) => name.startsWith('.shicai-helper-stage-')), false)
}))

test('a normal web deployment cannot silently remove an already published helper when its local package is missing', async () => fixture(async ({ root }) => {
  const deploy = await readFile(new URL('./cloud-deploy.sh', import.meta.url), 'utf8')
  const functionBody = deploy.slice(deploy.indexOf('assert_helper_download_preserved() {'), deploy.indexOf('\nbuild_local_image() {'))
  const script = `set -euo pipefail
PROJECT_DIR="$1"
APP_DIR='/fixture/app'
remote() { printf '%s' "\${FIXTURE_REMOTE_HAS_HELPER:-absent}"; }
${functionBody}
prepare_helper_release`
  const env = { ...process.env, CLIPBOARD_HELPER_PACKAGE_DIR: undefined, CLIPBOARD_HELPER_REMOVE_DOWNLOAD: undefined, FIXTURE_REMOTE_HAS_HELPER: 'present' }
  const rejected = spawnSync('/bin/bash', ['-c', script, 'helper-deploy-fixture', root], { env, encoding: 'utf8' })
  assert.notEqual(rejected.status, 0)
  assert.match(rejected.stderr, /已有.*助手|助手.*保留/)
  for (const overrides of [{ FIXTURE_REMOTE_HAS_HELPER: 'absent' }, { CLIPBOARD_HELPER_REMOVE_DOWNLOAD: '1' }]) {
    const allowed = spawnSync('/bin/bash', ['-c', script, 'helper-deploy-fixture', root], { env: { ...env, ...overrides }, encoding: 'utf8' })
    assert.equal(allowed.status, 0, allowed.stderr)
  }
}))

test('staging rejects corruption in resource entries even when plist, executable and published archive digest agree', async () => fixture(async ({ root, release }) => {
  const resource = Buffer.from('unique-resource-payload-for-crc-check')
  const archive = zipSync({ [infoPath]: bundlePlist(release), [binaryPath]: executableFixture(), 'ShicaiClipboardHelper.app/Contents/Resources/check.txt': [resource, { level: 0 }] })
  const offset = Buffer.from(archive).indexOf(resource)
  assert.ok(offset >= 0)
  archive[offset] ^= 1
  await writePackage(root, release, archive)
  await assert.rejects(stageClipboardHelperRelease(root, path.join(root, 'bad-resource'), { allowDevelopment: true }), /内置配置.*校验失败/)
}))

test('the helper retention check runs again under the deployment lock after another release publishes a helper', async () => fixture(async ({ root }) => {
  const deploy = await readFile(new URL('./cloud-deploy.sh', import.meta.url), 'utf8')
  const start = deploy.includes('assert_helper_download_preserved() {') ? 'assert_helper_download_preserved() {' : 'prepare_helper_release() {'
  const functionBody = deploy.slice(deploy.indexOf(start), deploy.indexOf('\nbuild_local_image() {'))
  const lockedCheck = deploy.slice(deploy.indexOf('\nacquire_remote_ops_lock\n'), deploy.indexOf('\necho "保存代码回滚点：'))
  const script = `set -euo pipefail
PROJECT_DIR="$1"
APP_DIR='/fixture/app'
LOCAL_HELPER_DIR=''
FIXTURE_REMOTE_HAS_HELPER=absent
remote() { printf '%s' "$FIXTURE_REMOTE_HAS_HELPER"; }
acquire_remote_ops_lock() { FIXTURE_REMOTE_HAS_HELPER=present; }
${functionBody}
prepare_helper_release
${lockedCheck}`
  const result = spawnSync('/bin/bash', ['-c', script, 'helper-lock-fixture', root], { env: { ...process.env, CLIPBOARD_HELPER_PACKAGE_DIR: undefined, CLIPBOARD_HELPER_REMOVE_DOWNLOAD: undefined }, encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /已有.*助手|助手.*保留/)
}))