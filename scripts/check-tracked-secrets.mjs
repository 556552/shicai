import { execFileSync } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

const projectRoot = path.resolve(import.meta.dirname, '..')
const excludedDirectories = new Set([
  '.build', '.claude', '.git', '.idea', 'coverage', 'dist', 'node_modules', 'playwright-report', 'server-data', 'target', 'test-results',
])

function excludedFile(name) {
  return name === '.DS_Store' || name.endsWith('.log') || (name.startsWith('.env') && name !== '.env.example')
}

async function sourceFiles(directory, prefix = '') {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && excludedDirectories.has(entry.name)) continue
    if (entry.isFile() && excludedFile(entry.name)) continue
    const relativePath = path.join(prefix, entry.name)
    if (entry.isDirectory()) files.push(...await sourceFiles(path.join(directory, entry.name), relativePath))
    else if (entry.isFile()) files.push(relativePath)
  }
  return files
}

function gitTrackedFiles() {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: projectRoot, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .split('\0')
      .filter(Boolean)
  } catch {
    // 中文注释：Docker 发布上下文不包含 Git 元数据，回退扫描源码并跳过依赖与构建产物。
    return null
  }
}

const trackedFiles = gitTrackedFiles() ?? await sourceFiles(projectRoot)
const patterns = [
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:ghp|github_pat)_[A-Za-z0-9_]{20,}\b/g,
  /\bAKIA[A-Z0-9]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g,
  /-----BEGIN (?:EC |RSA |OPENSSH )?PRIVATE KEY-----/g,
  /\bmysql:\/\/[^:\s/'"]+:[^@\s'"]+@/g,
  /\b(?:WEB_PUSH_VAPID_PRIVATE_KEY|FEEDBACK_WATCH_TOKEN_SECRET)\s*[:=]\s*['"]?[A-Za-z0-9+/=_-]{40,}/g,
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
