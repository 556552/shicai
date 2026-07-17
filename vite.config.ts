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
        // 合并首屏依赖，避免按需功能降低体积后反而增加首屏请求。
        codeSplitting: {
          groups: [{ name: 'initial-deps', tags: ['$initial'] }],
        },
      },
    },
  },
  define: {
    'import.meta.env.VITE_APP_BUILD_ID': JSON.stringify(buildIdentity.buildId),
  },
  plugins: [react(), copyPdfJsAssets(), emitBuildIdentity()],
})
