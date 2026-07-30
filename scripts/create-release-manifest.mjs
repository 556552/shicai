import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = path.resolve(process.argv[2] ?? 'release-artifacts')
const output = path.resolve(process.argv[3] ?? path.join(root, 'release-manifest.json'))
const gitSha = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

async function filesIn(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(entries.map((entry) => {
    const target = path.join(directory, entry.name)
    return entry.isDirectory() ? filesIn(target) : [target]
  }))
  return nested.flat()
}

const files = (await filesIn(root)).filter((file) => path.resolve(file) !== output).sort()
const artifacts = await Promise.all(files.map(async (file) => {
  const content = await readFile(file)
  return {
    path: path.relative(root, file),
    bytes: content.byteLength,
    sha256: createHash('sha256').update(content).digest('hex'),
  }
}))
if (!artifacts.length) throw new Error(`发布目录为空：${root}`)
const channel = process.env.RELEASE_CHANNEL === 'beta' || `${packageJson.version}`.includes('-') ? 'beta' : 'stable'
const tagName = `${process.env.GITHUB_REF_TYPE ?? ''}` === 'tag' ? `${process.env.GITHUB_REF_NAME ?? ''}` : ''
const repository = `${process.env.GITHUB_REPOSITORY ?? ''}`.trim()
const appArtifact = artifacts.find((artifact) => artifact.path.endsWith('.zip')) ?? artifacts[0]
const release = {
  version: `${packageJson.version}`,
  channel,
  publishedAt: new Date().toISOString(),
  notes: `${process.env.RELEASE_NOTES ?? ''}`.split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
  notesUrl: repository && tagName ? `https://github.com/${repository}/releases/tag/${tagName}` : null,
  downloadUrl: repository && tagName
    ? `https://github.com/${repository}/releases/download/${tagName}/${encodeURIComponent(appArtifact.path)}`
    : null,
  sizeBytes: appArtifact.bytes,
  sha256: appArtifact.sha256,
  minimumClientVersion: process.env.RELEASE_MINIMUM_CLIENT_VERSION || null,
  maximumClientVersion: process.env.RELEASE_MAXIMUM_CLIENT_VERSION || null,
  minimumCloudVersion: process.env.RELEASE_MINIMUM_CLOUD_VERSION || null,
  maximumCloudVersion: process.env.RELEASE_MAXIMUM_CLOUD_VERSION || null,
  minimumSchemaVersion: Number(process.env.RELEASE_MINIMUM_SCHEMA_VERSION || 0),
  targetSchemaVersion: Number(process.env.RELEASE_TARGET_SCHEMA_VERSION || 0),
  rollbackCompatible: process.env.RELEASE_ROLLBACK_COMPATIBLE !== '0',
}
await writeFile(output, `${JSON.stringify({
  schemaVersion: 1,
  generatedAt: release.publishedAt,
  gitSha,
  artifacts,
  channels: {
    stable: channel === 'stable' ? release : null,
    beta: channel === 'beta' ? release : null,
  },
}, null, 2)}\n`)
console.log(`发布清单已生成：${output}（${artifacts.length} 个文件，${gitSha}）`)
