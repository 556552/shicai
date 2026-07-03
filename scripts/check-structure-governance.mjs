import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()

const fileBudgets = [
  {
    file: 'src/App.tsx',
    maxLines: 9000,
    guidance: '新增工作区、弹层或 Inspector UI 应优先放到 src/modules 或 src/ui。',
  },
  {
    file: 'server/lan-server.mjs',
    maxLines: 10100,
    guidance: '新增浏览器服务逻辑应优先抽到 server/domain 模块，再由 commands 注册。',
  },
  {
    file: 'src-tauri/src/lib.rs',
    maxLines: 12000,
    guidance: '新增桌面端命令应优先按领域拆分辅助函数，并保持与 Browser 后端契约一致。',
  },
  {
    file: 'src/modules/appSupport.ts',
    maxLines: 2400,
    guidance: '新增通用工具应优先拆到更具体的 modules 文件，避免继续扩大万能工具箱。',
  },
  {
    file: 'src/DocumentImportDialog.tsx',
    maxLines: 3600,
    guidance: '新增导入弹层 UI 应优先拆子组件或复用 src/modules/imports.ts。',
  },
]

const patternBudgets = [
  {
    file: 'src/App.tsx',
    label: 'App.tsx useState',
    max: 161,
    pattern: /\buseState(?:<[^>]+>)?\s*\(/g,
    guidance: '新增页面状态应优先进入领域 hook 或独立组件。',
  },
  {
    file: 'src/App.tsx',
    label: 'App.tsx useEffect',
    max: 29,
    pattern: /\buseEffect\s*\(/g,
    guidance: '新增副作用应优先进入领域 hook，避免 App 继续承担编排细节。',
  },
  {
    file: 'src/App.tsx',
    label: 'App 直接 callBackend',
    max: 96,
    pattern: /\bcallBackend(?:<[^>]+>)?\s*\(/g,
    guidance: '新增后端调用应优先进入领域 service 或 hook。',
  },
]

function readSource(file) {
  return readFileSync(join(ROOT, file), 'utf8')
}

function lineCount(source) {
  return source.split(/\r\n|\r|\n/).length - (source.endsWith('\n') ? 1 : 0)
}

function countMatches(source, pattern) {
  return [...source.matchAll(pattern)].length
}

const failures = []
const cachedSources = new Map()

for (const budget of fileBudgets) {
  const source = readSource(budget.file)
  cachedSources.set(budget.file, source)
  const actual = lineCount(source)
  if (actual > budget.maxLines) {
    failures.push(`${budget.file}: ${actual} 行，超过结构预算 ${budget.maxLines} 行。${budget.guidance}`)
  }
}

for (const budget of patternBudgets) {
  const source = cachedSources.get(budget.file) ?? readSource(budget.file)
  const actual = countMatches(source, budget.pattern)
  if (actual > budget.max) {
    failures.push(`${budget.file}: ${budget.label} 为 ${actual}，超过结构预算 ${budget.max}。${budget.guidance}`)
  }
}

if (failures.length) {
  console.error('Structure governance failed.')
  for (const failure of failures) {
    console.error(`- ${failure}`)
  }
  process.exit(1)
}

console.log('Structure governance passed.')
