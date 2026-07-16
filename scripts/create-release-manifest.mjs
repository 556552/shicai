import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = path.resolve(process.argv[2] ?? 'release-artifacts')
const output = path.resolve(process.argv[3] ?? path.join(root, 'release-manifest.json'))
const gitSha = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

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
await writeFile(output, `${JSON.stringify({ schemaVersion: 1, gitSha, artifacts }, null, 2)}\n`)
console.log(`发布清单已生成：${output}（${artifacts.length} 个文件，${gitSha}）`)
