import { execFileSync } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appleRoot = path.join(projectRoot, 'apple-client')
const requireXcode = process.argv.includes('--require-xcode')

execFileSync(process.execPath, [path.join(projectRoot, 'scripts/generate-apple-command-contract.mjs'), '--check'], { stdio: 'inherit' })
execFileSync(process.execPath, [path.join(projectRoot, 'scripts/generate-apple-calendar-facts.mjs'), '--check'], { stdio: 'inherit' })

const swiftFiles = await sourceFiles(path.join(appleRoot, 'Sources'), '.swift')
const verificationSwiftFiles = [
  ...swiftFiles,
  ...await sourceFiles(path.join(appleRoot, 'Tests'), '.swift'),
  ...await sourceFiles(path.join(appleRoot, 'UITests'), '.swift'),
]
if (!swiftFiles.length) throw new Error('Apple 原生客户端缺少 Swift 源码')
const swiftSource = (await Promise.all(swiftFiles.map((file) => readFile(file, 'utf8')))).join('\n')
for (const forbidden of ['WKWebView', 'WebView(', 'SFSafariViewController']) {
  if (swiftSource.includes(forbidden)) throw new Error(`Apple 原生客户端不得以内嵌网页替代原生界面：${forbidden}`)
}
for (const required of ['NavigationSplitView', 'fileImporter', 'BackendClient', 'DesktopServiceController']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 原生客户端缺少核心能力：${required}`)
}

const projectSpec = await readFile(path.join(appleRoot, 'project.yml'), 'utf8')
for (const required of ['ShicaiMac:', 'ShicaiMobile:', 'TARGETED_DEVICE_FAMILY: 1,2']) {
  if (!projectSpec.includes(required)) throw new Error(`Apple 工程配置缺少：${required}`)
}
const simulatorRunner = await readFile(path.join(projectRoot, 'scripts', 'run-apple-simulator-tests.mjs'), 'utf8')
for (const family of ['iPhone', 'iPad']) {
  if (!simulatorRunner.includes(family)) throw new Error(`Apple 模拟器测试缺少 ${family}`)
}

const hasFullXcode = (() => {
  try {
    return !execFileSync('xcode-select', ['-p'], { encoding: 'utf8' }).includes('CommandLineTools')
  } catch {
    return false
  }
})()

if (!hasFullXcode) {
  if (requireXcode) throw new Error('Apple 发布检查需要安装并选择完整 Xcode')
  for (const file of verificationSwiftFiles) {
    execFileSync('swiftc', ['-frontend', '-parse', '-parse-stdlib', file], { stdio: 'inherit' })
  }
  console.warn('Apple 原生源码语法检查通过；完整类型编译需在匹配 SDK 的 Xcode 环境执行。')
  process.exit(0)
}

execFileSync('swift', ['test'], { cwd: appleRoot, stdio: 'inherit' })
console.log('Apple 原生客户端契约与 Swift 测试通过。')

async function sourceFiles(directory, extension) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const child = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await sourceFiles(child, extension))
    else if (entry.isFile() && entry.name.endsWith(extension)) files.push(child)
  }
  return files.sort()
}
