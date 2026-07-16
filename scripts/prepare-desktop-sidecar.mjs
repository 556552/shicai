import { execFileSync } from 'node:child_process'
import { chmod, copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'esbuild'

const projectRoot = path.resolve(import.meta.dirname, '..')
const tauriRoot = path.join(projectRoot, 'src-tauri')
const resourceDir = path.join(tauriRoot, 'resources')
const binaryDir = path.join(tauriRoot, 'binaries')
const targetTriple = `${process.env.TAURI_TARGET_TRIPLE || process.argv[2] || hostTriple()}`.trim()
const executableSuffix = targetTriple.includes('windows') ? '.exe' : ''
const binaryPath = path.join(binaryDir, `node-runtime-${targetTriple}${executableSuffix}`)
const bundlePath = path.join(resourceDir, 'local-service.mjs')
const nodeMajor = Number(process.versions.node.split('.')[0])

if (nodeMajor < 22) throw new Error(`桌面 SQLite sidecar 需要 Node.js 22+，当前为 ${process.version}`)
if (!targetTriple) throw new Error('无法确定 Rust target triple')

await Promise.all([mkdir(resourceDir, { recursive: true }), mkdir(binaryDir, { recursive: true })])
await build({
  entryPoints: [path.join(projectRoot, 'server/lan-server.mjs')],
  outfile: bundlePath,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  sourcemap: false,
  legalComments: 'none',
})
await copyFile(process.execPath, binaryPath)
if (!executableSuffix) await chmod(binaryPath, 0o755)

console.log(`桌面 sidecar 已准备：${path.relative(projectRoot, bundlePath)}`)
console.log(`Node 运行时已准备：${path.relative(projectRoot, binaryPath)}`)

function hostTriple() {
  return execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim()
}
