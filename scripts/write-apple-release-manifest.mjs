import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const outputDirectory = path.resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('请提供 Apple 发布产物目录')
const notaryResultPath = path.resolve(process.env.APPLE_NOTARY_RESULT_PATH ?? '')
if (!process.env.APPLE_NOTARY_RESULT_PATH) throw new Error('请提供 APPLE_NOTARY_RESULT_PATH')
const notaryResult = JSON.parse(await readFile(notaryResultPath, 'utf8'))
if (notaryResult.status !== 'Accepted' || !notaryResult.id) throw new Error('Apple 公证结果不是 Accepted 或缺少提交 ID')
const packageJson = JSON.parse(await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'))
const buildNumber = `${process.env.APPLE_BUILD_NUMBER ?? ''}`
if (!/^[1-9][0-9]*$/.test(buildNumber)) throw new Error('Apple 发布清单缺少有效 APPLE_BUILD_NUMBER')

const files = await collectFiles(outputDirectory)
const artifacts = []
for (const file of files.filter((candidate) => /\.(ipa|zip)$/i.test(candidate))) {
  const content = await readFile(file)
  artifacts.push({
    file: path.relative(outputDirectory, file),
    platform: file.endsWith('.ipa') ? 'ios' : 'macos',
    bytes: content.length,
    sha256: createHash('sha256').update(content).digest('hex'),
  })
}
if (!artifacts.some((artifact) => artifact.file.endsWith('.zip'))) throw new Error('Apple 发布缺少 macOS ZIP')
if (!artifacts.some((artifact) => artifact.file.endsWith('.ipa'))) throw new Error('Apple 发布缺少 iOS/iPadOS IPA')

const manifest = {
  schemaVersion: 'shicai-apple-release-v2',
  commit: process.env.GITHUB_SHA ?? runEnvironment('GIT_COMMIT') ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  generatedAt: new Date().toISOString(),
  notarization: {
    accepted: true,
    id: notaryResult.id,
    status: notaryResult.status,
  },
  products: {
    macos: {
      bundleIdentifier: process.env.APPLE_MAC_BUNDLE_IDENTIFIER ?? 'com.lishihe.random-token-studio',
      marketingVersion: packageJson.version,
      buildNumber,
      minimumSystemVersion: '13.0',
    },
    ios: {
      bundleIdentifier: process.env.APPLE_IOS_BUNDLE_IDENTIFIER ?? 'com.lishihe.random-token-studio.mobile',
      marketingVersion: packageJson.version,
      buildNumber,
      minimumSystemVersion: '16.0',
      deviceFamilies: ['iPhone', 'iPad'],
    },
  },
  artifacts,
}
await writeFile(path.join(outputDirectory, 'release-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const child = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await collectFiles(child))
    else if (entry.isFile()) files.push(child)
  }
  return files
}

function runEnvironment(name) {
  return `${process.env[name] ?? ''}`.trim() || null
}
