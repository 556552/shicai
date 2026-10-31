import { execFileSync } from 'node:child_process'
import { chmod, copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { bundleLocalService, nativeTargetFromTriple } from './bundle-local-service.mjs'

const projectRoot = path.resolve(import.meta.dirname, '..')
const tauriRoot = path.join(projectRoot, 'src-tauri')
const resourceDir = path.join(tauriRoot, 'resources')
const binaryDir = path.join(tauriRoot, 'binaries')
const targetTriple = `${process.env.TAURI_TARGET_TRIPLE || process.argv[2] || hostTriple()}`.trim()
const executableSuffix = targetTriple.includes('windows') ? '.exe' : ''
const binaryPath = path.join(binaryDir, `node-runtime-${targetTriple}${executableSuffix}`)
const bundlePath = path.join(resourceDir, 'local-service.mjs')
const runtimeModuleDir = path.join(resourceDir, 'node_modules')
const nodeMajor = Number(process.versions.node.split('.')[0])

if (nodeMajor < 22) throw new Error(`桌面 SQLite sidecar 需要 Node.js 22+，当前为 ${process.version}`)
if (!targetTriple) throw new Error('无法确定 Rust target triple')
const nativeTarget = nativeTargetFromTriple(targetTriple)
// 复制的是当前 Node 可执行文件，跨平台/架构时必须拒绝，不能只修改文件名伪装目标运行时。
if (nativeTarget.platform !== process.platform || nativeTarget.arch !== process.arch) {
  throw new Error(`Node 运行时 ${process.platform}/${process.arch} 与目标 ${targetTriple} 不一致，请在目标平台使用对应架构的 Node 构建`)
}

await Promise.all([mkdir(resourceDir, { recursive: true }), mkdir(binaryDir, { recursive: true })])
await bundleLocalService({
  projectRoot,
  outputDirectory: resourceDir,
  nativeTargets: [nativeTarget],
})
await copyFile(process.execPath, binaryPath)
if (!executableSuffix) await chmod(binaryPath, 0o755)

console.log(`桌面 sidecar 已准备：${path.relative(projectRoot, bundlePath)}`)
console.log(`模型运行时已准备：${path.relative(projectRoot, runtimeModuleDir)} (${targetTriple})`)
console.log(`Node 运行时已准备：${path.relative(projectRoot, binaryPath)}`)

function hostTriple() {
  return execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim()
}
