import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createFrontendBuildIdentity } from './server/runtime/build-identity.mjs'

const PDFJS_ASSET_DIRS = ['cmaps', 'iccs', 'standard_fonts', 'wasm']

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
          writeFileSync(`${filePath}.br`, brotliCompressSync(content, {
            params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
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
      // Normalize final CSS assets so formulas never hide text while large font files are loading.
      for (const output of Object.values(bundle)) {
        if (output.type !== 'asset' || !output.fileName.endsWith('.css')) continue
        const source = typeof output.source === 'string' ? output.source : Buffer.from(output.source).toString('utf8')
        output.source = source.replace(/font-display\s*:\s*block/gi, 'font-display:swap')
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  build: {
    rolldownOptions: {
      output: {
        // 中文注释：首屏分层 chunk（性能审计 B3）——react 一年不变、命令 schema 低频变动，
        // 与业务代码拆开后发版增量下载只剩业务 chunk，vendor/schemas 跨版本命中缓存；
        // HTTP/2 下并行请求无额外 RTT，首屏请求数预算同步 3→5（performance-budget.json）。
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules\/(react|react-dom|scheduler)\//, tags: ['$initial'] },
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
  plugins: [react(), normalizeFontLoading(), copyPdfJsAssets(), emitBuildIdentity(), precompressStaticAssets()],
})
