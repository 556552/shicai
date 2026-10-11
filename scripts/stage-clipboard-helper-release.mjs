import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadClipboardHelperRelease } from '../server/runtime/clipboard-helper-release.mjs'

const runFile = promisify(execFile)
const readBundleConfiguration = String.raw`
import json, plistlib, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    entries = [entry for entry in archive.infolist() if entry.filename == 'ShicaiClipboardHelper.app/Contents/Info.plist']
    if len(entries) != 1 or entries[0].is_dir() or entries[0].file_size > 65536:
        raise ValueError('Expected one bounded helper Info.plist')
    with archive.open(entries[0]) as entry:
        data = entry.read(65537)
    if len(data) != entries[0].file_size or len(data) > 65536:
        raise ValueError('Helper Info.plist exceeds its declared size')
    configuration = plistlib.loads(data)
    fields = {'serverURL': 'ShicaiClipboardServerURL', 'version': 'CFBundleShortVersionString', 'minimumMacOS': 'LSMinimumSystemVersion'}
    if not isinstance(configuration, dict) or any(not isinstance(configuration.get(key), str) or not configuration[key].strip() for key in fields.values()):
        raise ValueError('Helper Info.plist public configuration is incomplete')
    print(json.dumps({field: configuration[key] for field, key in fields.items()}))
`

async function validateBundleConfiguration(archivePath, release) {
  let configuration
  try {
    // Read only this bounded plist, including binary plists; no archive extraction or execution.
    const { stdout } = await runFile('python3', ['-c', readBundleConfiguration, archivePath], { timeout: 10000, maxBuffer: 256 * 1024 })
    configuration = JSON.parse(stdout)
  } catch { throw new Error('助手安装包内置配置校验失败，请重新构建发布') }
  if (configuration.version !== release.version || configuration.minimumMacOS !== release.minimumMacOS) throw new Error('助手安装包内置版本或最低系统版本与发布信息不一致')
  // Reuse the server release validator's URL normalization instead of another address policy.
  const matched = await loadClipboardHelperRelease(path.dirname(archivePath), { serverURL: configuration.serverURL })
  if (!matched.available || JSON.stringify(matched.release) !== JSON.stringify(release)) throw new Error('助手安装包内置服务地址与发布信息不一致')
}

/** Stage only a verified native release; never rewrite an already signed app or include pairing secrets. */
export async function stageClipboardHelperRelease(sourceDirectory, destinationDirectory, { serverURL, allowDevelopment = false } = {}) {
  const source = path.resolve(sourceDirectory), destination = path.resolve(destinationDirectory)
  if (source === destination) throw new Error('助手发布源目录和暂存目录必须不同')
  const result = await loadClipboardHelperRelease(source, { serverURL })
  if (!result.available) throw new Error(result.reason || '助手安装包未发布或校验失败')
  const { release } = result
  if (!release.architectures.includes('arm64') || !release.architectures.includes('x86_64')) throw new Error('网页发布需要 Intel 与 Apple Silicon 通用助手包')
  if (release.distribution !== 'notarized' && !allowDevelopment) throw new Error('公开助手发布需要已公证包；开发验收可显式设置 CLIPBOARD_HELPER_ALLOW_DEVELOPMENT=1')
  await validateBundleConfiguration(path.join(source, release.fileName), release)
  await mkdir(destination, { recursive: true })
  await copyFile(path.join(source, release.fileName), path.join(destination, release.fileName))
  // Only public whitelisted fields enter the image; arbitrary input metadata is not copied.
  await writeFile(path.join(destination, 'release-metadata.json'), JSON.stringify(release))
  const staged = await loadClipboardHelperRelease(destination, { serverURL })
  if (!staged.available || JSON.stringify(staged.release) !== JSON.stringify(release)) throw new Error('助手暂存安装包校验失败，发布已停止')
  // The image identity includes both signed package bytes and its public configuration manifest.
  const manifest = await readFile(path.join(destination, 'release-metadata.json'))
  return createHash('sha256').update(manifest).update(release.sha256).digest('hex')
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (!process.argv[2] || !process.argv[3]) throw new Error('Usage: node scripts/stage-clipboard-helper-release.mjs SOURCE DESTINATION [EXPECTED_SERVER_URL...]')
  const fingerprint = await stageClipboardHelperRelease(process.argv[2], process.argv[3], {
    serverURL: process.argv[4], allowDevelopment: process.env.CLIPBOARD_HELPER_ALLOW_DEVELOPMENT === '1',
  })
  for (const serverURL of process.argv.slice(5).filter(Boolean)) {
    const checked = await loadClipboardHelperRelease(process.argv[3], { serverURL })
    if (!checked.available) throw new Error(checked.reason || '助手与运行服务地址不一致')
  }
  process.stdout.write(fingerprint)
}