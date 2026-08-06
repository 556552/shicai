import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const projectRoot = path.resolve(import.meta.dirname, '..')
const trackedFiles = execFileSync('git', ['ls-files', '-z'], { cwd: projectRoot })
  .toString('utf8')
  .split('\0')
  .filter(Boolean)
const patterns = [
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:ghp|github_pat)_[A-Za-z0-9_]{20,}\b/g,
  /\bAKIA[A-Z0-9]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g,
  /-----BEGIN (?:EC |RSA |OPENSSH )?PRIVATE KEY-----/g,
]
const findings = []

for (const relativePath of trackedFiles) {
  const content = await readFile(path.join(projectRoot, relativePath)).catch(() => null)
  if (!content || content.includes(0)) continue
  const text = content.toString('utf8')
  for (const pattern of patterns) {
    pattern.lastIndex = 0
    if (pattern.test(text)) findings.push(relativePath)
  }
}

if (findings.length) {
  throw new Error(`版本库包含疑似明文凭据：${[...new Set(findings)].join('、')}`)
}
console.log(`Tracked secret check passed (${trackedFiles.length} files).`)
