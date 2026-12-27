import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib'
import { loadEnv } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { transformSync } from 'esbuild'
import { createFrontendBuildIdentity } from './server/runtime/build-identity.mjs'
import { injectServiceWorkerShell, serviceWorkerShellAssets } from './scripts/serviceWorkerShell'

const PDFJS_ASSET_DIRS = ['cmaps', 'iccs', 'standard_fonts', 'wasm']
const UNUSED_PDFJS_WASM_ASSETS = ['quickjs-eval.js', 'quickjs-eval.wasm']

function copyPdfJsAssets(): Plugin {
  let outDir = ''
  return {
    name: 'copy-pdfjs-assets',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const sourceRoot = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url))
      const targetRoot = join(outDir, 'pdfjs')
      mkdirSync(targetRoot, { recursive: true })
      for (const dir of PDFJS_ASSET_DIRS) {
        const target = join(targetRoot, dir)
        rmSync(target, { force: true, recursive: true })
        cpSync(join(sourceRoot, dir), target, { recursive: true })
      }
      // 中文注释：应用只做分页解析与画布渲染，没有启用 PDFScriptingManager；不发布不会被请求的脚本沙箱。
      for (const asset of UNUSED_PDFJS_WASM_ASSETS) rmSync(join(targetRoot, 'wasm', asset), { force: true })
    },
  }
}

const projectRoot = fileURLToPath(new URL('.', import.meta.url))
const buildIdentity = await createFrontendBuildIdentity(projectRoot)

function emitBuildIdentity(): Plugin {
  return {
    name: 'emit-build-identity',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'build-info.json',
        source: `${JSON.stringify(buildIdentity)}\n`,
      })
    },
  }
}

function precompressStaticAssets(): Plugin {
  let outDir = ''
  const compressible = /\.(?:css|html|js|json|mjs|svg|wasm)$/i
  return {
    name: 'precompress-static-assets',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const pending = [outDir]
      while (pending.length) {
        const directory = pending.pop()
        if (!directory) continue
        for (const entry of readdirSync(directory)) {
          const filePath = join(directory, entry)
          if (statSync(filePath).isDirectory()) {
            pending.push(filePath)
            continue
          }
          if (!compressible.test(filePath) || /\.(?:br|gz)$/i.test(filePath)) continue
          const content = readFileSync(filePath)
          if (content.byteLength < 1024) continue
          // Quality 9 keeps the published sidecar close to quality 11 while avoiding
          // multi-second synchronous compression stalls for every asset on each build.
          writeFileSync(`${filePath}.br`, brotliCompressSync(content, {
            params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 9 },
          }))
          writeFileSync(`${filePath}.gz`, gzipSync(content, { level: 9 }))
        }
      }
    },
  }
}

function normalizeFontLoading(): Plugin {
  return {
    name: 'normalize-font-loading',
    apply: 'build',
    generateBundle(_options, bundle) {
      // KaTeX is pulled through a nested CSS @import, which bypasses normal module transform hooks.
      // Normalize final CSS assets and retain only WOFF2 when that modern source is available.
      for (const output of Object.values(bundle)) {
        if (output.type !== 'asset' || !output.fileName.endsWith('.css')) continue
        const source = typeof output.source === 'string' ? output.source : Buffer.from(output.source).toString('utf8')
        output.source = source
          .replace(/font-display\s*:\s*block/gi, 'font-display:swap')
          .replace(
            /src:(url\((?:[^)]*\.woff2|data:font\/woff2[^)]*)\)format\(["']woff2["']\))(?:,url\([^)]+\.woff\)format\(["']woff["']\))?(?:,url\([^)]+\.ttf\)format\(["']truetype["']\))?/gi,
            'src:$1',
          )
      }
      const cssSources = Object.values(bundle).flatMap((output) => {
        if (output.type !== 'asset' || !output.fileName.endsWith('.css')) return []
        return [typeof output.source === 'string' ? output.source : Buffer.from(output.source).toString('utf8')]
      })
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== 'asset' || !/\/KaTeX_[^/]+\.(?:woff|ttf)$/i.test(output.fileName)) continue
        const baseName = output.fileName.slice(output.fileName.lastIndexOf('/') + 1)
        if (!cssSources.some((source) => source.includes(baseName))) delete bundle[fileName]
      }
    },
  }
}

function shareRetryChunks(): Plugin {
  return {
    name: 'share-retry-chunks',
    apply: 'build',
    // 重试仍用不同的模块 URL，绕开浏览器缓存的首次加载失败；仅复用完全相同的产物。
    augmentChunkHash(chunk) {
      if (chunk.dynamicImports.length) return 'share-retry-chunks-v1'
    },
    generateBundle: {
      order: 'post',
      handler(options, bundle) {
        if (options.sourcemap) return
        const chunks = Object.values(bundle).filter((output) => output.type === 'chunk')
        const byId = new Map(chunks.map((chunk) => [chunk.facadeModuleId, chunk]))
        for (const retry of chunks) {
          if (!retry.facadeModuleId?.endsWith('?retry')) continue
          const original = byId.get(retry.facadeModuleId.slice(0, -'?retry'.length))
          if (!original || original.code !== retry.code || original.fileName === retry.fileName) continue
          const file = retry.fileName.split('/').pop()!
          const target = original.fileName.split('/').pop()!
          if (retry.fileName.slice(0, -file.length) !== original.fileName.slice(0, -target.length)) continue
          // 同步替换动态导入和 Vite 预载映射。路径或引用方式不符合预期时保留独立文件。
          const owners = chunks.filter((chunk) => chunk.code.includes(file))
          if (!owners.length || owners.some((chunk) => !chunk.dynamicImports.includes(retry.fileName) || chunk.imports.includes(retry.fileName))) continue
          for (const owner of owners) {
            owner.code = owner.code.replaceAll(file, target + '?retry')
            owner.dynamicImports = owner.dynamicImports.map((id) => id === retry.fileName ? original.fileName : id)
          }
          delete bundle[retry.fileName]
        }
      },
    },
  }
}

function minifyPublicServiceWorker(): Plugin {
  let outDir = ''
  let shellAssets: string[] = []
  return {
    name: 'minify-public-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      shellAssets = serviceWorkerShellAssets(bundle)
    },
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const filePath = join(outDir, 'sw.js')
      const indexSha256 = createHash('sha256').update(readFileSync(join(outDir, 'index.html'))).digest('hex')
      const source = injectServiceWorkerShell(readFileSync(filePath, 'utf8'), shellAssets, indexSha256)
      // public 目录会原样复制，单独压缩 Service Worker 以保持源码可维护性。
      const result = transformSync(source, { legalComments: 'none', minify: true, target: 'es2020' })
      writeFileSync(filePath, result.code)
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode, isPreview }) => ({
  base: './',
  test: {
    // 保留 Vitest 默认排除规则，避免工具工作树中的旧副本参与当前仓库验收。
    exclude: [...configDefaults.exclude, '**/{.claude,.codex,.worktrees,worktrees}/**'],
  },
  server: {
    proxy: isPreview ? undefined : {
      // 中文注释：开发接口保持同源，兼容 localhost 与回环地址的登录、媒体和事件流；后端地址可按环境覆盖。
      '/api/': {
        target: loadEnv(mode, projectRoot, 'RTS_DEV_API_TARGET').RTS_DEV_API_TARGET || 'http://127.0.0.1:4174',
        changeOrigin: false,
      },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        // 中文注释：首屏分层 chunk（性能审计 B3）——react 一年不变、命令 schema 低频变动，
        // 与业务代码拆开后发版增量下载只剩业务 chunk，vendor/schemas 跨版本命中缓存；
        // HTTP/2 下并行请求无额外 RTT，首屏请求数预算同步 3→5（performance-budget.json）。
        codeSplitting: {
          groups: [
            // 密码框也被业务表单复用；保持在登录壳运行时，避免反向加载整个业务共享包。
            { name: 'react-vendor', test: /(?:node_modules\/(?:react|react-dom|scheduler)\/|vite\/preload-helper|src\/(?:accessTokenStorage\.ts|ui\/NativeBoundaryControls\.tsx)$)/, tags: ['$initial'] },
            // 正常入口和重试入口共享同一份按需样式，避免分包名随其他共享依赖变化。
            { name: 'DocumentImportDialog', test: /src\/styles\/apple-document-import\.css$/ },
            { name: 'feedbackCenter', test: /src\/styles\/apple-feedback\.css$/ },
            // 中文注释：跨首屏和懒加载模块统一聚合 Lucide，避免共享图标被拆成数十个微型请求。
            { name: 'icon-vendor', test: /node_modules\/lucide-react\// },
            // 中文注释：Markdown 与语法高亮仅在结果渲染时加载，独立缓存可避免编辑器升级扩大通用业务 chunk。
            { name: 'markdown-vendor', test: /node_modules\/(?:react-markdown|remark-[^/]+|rehype-[^/]+|unified|micromark)\// },
            // 中文注释：语言与主题保留 CodeBlock 中的按需边界，不再被手工分组合并成 2MB 全量包。
            { name: 'syntax-engine', test: /node_modules\/(?:shiki\/(?:dist\/)?(?:core|engine)|@shikijs\/(?:core|engine-javascript|primitive|types|vscode-textmate)|@volar\/[^/]+|vscode-textmate|vscode-oniguruma)\// },
            // 中文注释：这些模块均属于解锁后首屏依赖闭包，合并可减少 HTTP/2 调度与模块解析开销；
            // 大型功能模块仍保持独立懒加载，不把 PDF、Markdown、设置中心等代码带回首屏。
            {
              name: 'app-shared',
              // 中文注释：已在首屏加载的后端调用、反馈及导入工具复用共享包；实际写入、序列组件和背景引擎仍按需加载。
              // 首屏已有的轻量弹窗、层级类型和朗读事件共用本包，不预载实际语音或阅读工作区。
              test: /src\/(?:ui\/(?:DeferredComponent|scrollableKeyboard)|modules\/(?:a11yStatus|appStateHelpers|displayDateTime|useAppResourceRefresh|useResourceActionPending|useUnsavedChangesGuard|AmbientSurface|deferredDialogLoading|MaterialLibraryCreateDialog|materialLibraryModes|readingPlaybackEvents|appRuntimeConstants|appearanceRuntime|backendHooks|clipboardReadRequest|backgroundColorPipeline|backgrounds|codeBlockUtils|customFieldImport|desktopNotifications|feedbackDecisionPolicy|feedbackSystem|feedbackTraining|fullscreenBackgroundDefaults|generationSource|iconPreferences|materialGroupOrdering|materialRichPaste|materialSaveResult|materialSectionRandomPreferences|materialTextWriterLoader|moduleInspectors|offlineEditQueue|quoteSpotlightPreferences|sceneTemplatePackages|sensoryFeedback|siteCompliance|textHighlightSupport|useDisplayAreaTools|useDocumentImportFocus|userExperience|useServerChangeRefresh|VirtualFixedList|workspaceIdentity|workspaceRegistry)|(?:VirtualFixedList|colorScheme|clipboardMarkdownImages|clipboardTextNormalize|customFieldImport|customFields|documentImportPresets|imageViewerNavigation|pdfRuntimeCompat|resultTypes|serverEvents|sourceArtifact|userExperience))\.(?:ts|tsx)$/,
            },
            { name: 'schemas', test: /shared\/commandSchemas/, tags: ['$initial'] },
            { name: 'initial-deps', tags: ['$initial'] },
          ],
        },
      },
    },
  },
  define: {
    'import.meta.env.VITE_APP_BUILD_ID': JSON.stringify(buildIdentity.buildId),
  },
  worker: {
    // 中文注释：Worker 产物必须是 ES 格式，否则 Worker 内部的动态 import 会被整体内联——代码高亮 Worker
    // 会因此把全部 Shiki 语言包打成一个 2MB 的包，按需加载的边界在 Worker 里就失效了。
    // 三个 Worker 本来就以 { type: 'module' } 创建，产物换成 ES 不改变调用方式。
    format: 'es',
  },
  plugins: [react(), normalizeFontLoading(), copyPdfJsAssets(), emitBuildIdentity(), shareRetryChunks(), minifyPublicServiceWorker(), precompressStaticAssets()],
}))
