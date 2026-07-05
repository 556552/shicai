import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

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

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), copyPdfJsAssets()],
  build: {
    rollupOptions: {
      output: {
        // 中文注释：是什么：按重量级依赖拆分前端构建产物，降低首屏包体积；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
        manualChunks(id) {
          if (id.includes('node_modules/pdfjs-dist')) return 'pdf'
          if (id.includes('node_modules/mermaid')) return 'mermaid'
          if (id.includes('node_modules/shiki') || id.includes('node_modules/@shikijs')) return 'shiki'
          if (id.includes('node_modules/react-markdown') || id.includes('node_modules/remark-gfm')) return 'markdown'
        },
      },
    },
  },
})
