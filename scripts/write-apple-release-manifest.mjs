import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const outputDirectory = path.resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('请提供 Apple 发布产物目录')

const files = await collectFiles(outputDirectory)
const artifacts = []
for (const file of files.filter((candidate) => /\.(ipa|zip)$/i.test(candidate))) {
  const content = await readFile(file)
  artifacts.push({
    file: path.relative(outputDirectory, file),
    bytes: content.length,
    sha256: createHash('sha256').update(content).digest('hex'),
  })
}
if (!artifacts.some((artifact) => artifact.file.endsWith('.zip'))) throw new Error('Apple 发布缺少 macOS ZIP')
if (!artifacts.some((artifact) => artifact.file.endsWith('.ipa'))) throw new Error('Apple 发布缺少 iOS/iPadOS IPA')

const manifest = {
  schemaVersion: 'shicai-apple-release-v1',
  commit: process.env.GITHUB_SHA ?? runEnvironment('GIT_COMMIT') ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  generatedAt: new Date().toISOString(),
  notarized: true,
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
