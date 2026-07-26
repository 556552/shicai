import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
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
  plugins: [react(), copyPdfJsAssets(), emitBuildIdentity()],
})
