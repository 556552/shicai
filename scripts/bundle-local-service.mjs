import { access, cp, mkdir, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'esbuild'

const MODEL_RUNTIME_PACKAGES = ['onnxruntime-node', 'onnxruntime-common']

export async function bundleLocalService({ projectRoot, outputDirectory, nativeTargets }) {
  await mkdir(outputDirectory, { recursive: true })
  const common = {
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    banner: {
      js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
    sourcemap: false,
    legalComments: 'none',
  }
  await Promise.all([
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'server/lan-server.mjs')],
      outfile: path.join(outputDirectory, 'local-service.mjs'),
      // Sidecar 只执行文本模型，不携带浏览器 ONNX 和图像解码原生依赖。
      alias: {
        'onnxruntime-web': path.join(projectRoot, 'scripts/sidecar-stubs/onnxruntime-web.mjs'),
        sharp: path.join(projectRoot, 'scripts/sidecar-stubs/sharp.mjs'),
      },
      // 原生扩展不能内联进 ESM，按目标平台复制到资源目录供 Node 正常解析。
      external: ['onnxruntime-node'],
    }),
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'server/db/sqlite-worker.mjs')],
      outfile: path.join(outputDirectory, 'sqlite-worker.mjs'),
    }),
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'server/runtime/competition-worker.mjs')],
      outfile: path.join(outputDirectory, 'competition-worker.mjs'),
    }),
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'server/runtime/library-reading-worker.mjs')],
      outfile: path.join(outputDirectory, 'library-reading-worker.mjs'),
    }),
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'server/runtime/random-worker.mjs')],
      outfile: path.join(outputDirectory, 'random-worker.mjs'),
    }),
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'server/runtime/code-repository-worker.mjs')],
      outfile: path.join(outputDirectory, 'code-repository-worker.mjs'),
    }),
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'server/runtime/json-parse-worker.mjs')],
      outfile: path.join(outputDirectory, 'json-parse-worker.mjs'),
    }),
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'server/runtime/document-task-worker.mjs')],
      outfile: path.join(outputDirectory, 'document-task-worker.mjs'),
    }),
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'server/search/model-worker.mjs')],
      outfile: path.join(outputDirectory, 'model-worker.mjs'),
      alias: { 'onnxruntime-web': path.join(projectRoot, 'scripts/sidecar-stubs/onnxruntime-web.mjs'), sharp: path.join(projectRoot, 'scripts/sidecar-stubs/sharp.mjs') },
      external: ['onnxruntime-node'],
    }),
  ])
  await prepareModelRuntime(projectRoot, outputDirectory, nativeTargets)
}

async function prepareModelRuntime(projectRoot, outputDirectory, nativeTargets) {
  const runtimeModuleDirectory = path.join(outputDirectory, 'node_modules')
  const targets = new Set(nativeTargets.map(({ platform, arch }) => `${platform}/${arch}`))
  await rm(runtimeModuleDirectory, { recursive: true, force: true })

  for (const packageName of MODEL_RUNTIME_PACKAGES) {
    const source = path.join(projectRoot, 'node_modules', packageName)
    const destination = path.join(runtimeModuleDirectory, packageName)
    await access(source)
    await mkdir(path.dirname(destination), { recursive: true })
    await cp(source, destination, { recursive: true })
  }

  const nativeRoot = path.join(runtimeModuleDirectory, 'onnxruntime-node', 'bin', 'napi-v3')
  for (const target of targets) await access(path.join(nativeRoot, target))
  for (const platformEntry of await readdir(nativeRoot, { withFileTypes: true })) {
    if (!platformEntry.isDirectory()) continue
    const platformRoot = path.join(nativeRoot, platformEntry.name)
    const architectures = await readdir(platformRoot, { withFileTypes: true })
    for (const archEntry of architectures) {
      if (!archEntry.isDirectory() || targets.has(`${platformEntry.name}/${archEntry.name}`)) continue
      await rm(path.join(platformRoot, archEntry.name), { recursive: true, force: true })
    }
    if (!(await readdir(platformRoot)).length) await rm(platformRoot, { recursive: true, force: true })
  }
}

export function nativeTargetFromTriple(triple) {
  const platform = triple.includes('windows')
    ? 'win32'
    : triple.includes('apple') || triple.includes('darwin')
      ? 'darwin'
      : triple.includes('linux')
        ? 'linux'
        : ''
  const arch = triple.includes('aarch64') || triple.includes('arm64')
    ? 'arm64'
    : triple.includes('x86_64') || triple.includes('x64')
      ? 'x64'
      : ''
  if (!platform || !arch) throw new Error(`本地模型暂不支持目标平台：${triple}`)
  return { platform, arch }
}
