import { chmod, copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputDirectory = path.resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('请提供 Apple App 资源输出目录')

await mkdir(outputDirectory, { recursive: true })
const servicePath = path.join(outputDirectory, 'local-service.mjs')
const runtimePath = path.join(outputDirectory, 'node-runtime')

await build({
  entryPoints: [path.join(projectRoot, 'server', 'lan-server.mjs')],
  outfile: servicePath,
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
await copyFile(process.execPath, runtimePath)
await chmod(runtimePath, 0o755)

console.log(`Apple 本地服务资源已生成：${outputDirectory}`)
