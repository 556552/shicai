import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()

const fileBudgets = [
  {
    file: 'src/App.tsx',
    maxLines: 9000,
    guidance: '新增工作区、弹层或 Inspector UI 应优先放到 src/modules 或 src/ui。',
  },
  {
    file: 'server/lan-server.mjs',
    maxLines: 2000,
    guidance: '浏览器服务入口只保留启动、HTTP 路由和 commands 汇总，运行时逻辑应放到 server/runtime 或 server/domain。',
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

const callExpressionBudgets = [
  {
    file: 'src/App.tsx',
    label: 'App.tsx useState',
    max: 161,
    callExpression: 'useState',
    guidance: '新增页面状态应优先进入领域 hook 或独立组件。',
  },
  {
    file: 'src/App.tsx',
    label: 'App.tsx useEffect',
    max: 29,
    callExpression: 'useEffect',
    guidance: '新增副作用应优先进入领域 hook，避免 App 继续承担编排细节。',
  },
  {
    file: 'src/App.tsx',
    label: 'App 直接 callBackend',
    max: 96,
    callExpression: 'callBackend',
    guidance: '新增后端调用应优先进入领域 service 或 hook。',
  },
]

// 中文注释：是什么：readSource 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readSource 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function readSource(file) {
  return readFileSync(join(ROOT, file), 'utf8')
}

// 中文注释：是什么：lineCount 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 lineCount 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function lineCount(source) {
  const lines = source.split(/\r\n|\r|\n/)
  return lines
    .filter((line, index, lines) => {
      if (index === lines.length - 1 && line === '') return false
      const trimmed = line.trim()
      if (!trimmed) return false
      if (trimmed.startsWith('// 中文注释：')) return false
      if (trimmed.startsWith('/* 中文注释：') && trimmed.endsWith('*/')) return false
      const nextTrimmed = lines[index + 1]?.trim() ?? ''
      const nextIsGeneratedBlockComment = nextTrimmed.startsWith('/* 中文注释：') && nextTrimmed.endsWith('*/')
      if (nextIsGeneratedBlockComment && /(?:\(|\{|\[|=|,)$/.test(trimmed)) return false
      return true
    })
    .length
}

// 中文注释：是什么：countCallExpressions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 countCallExpressions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function countCallExpressions(source, file, callExpression) {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  let count = 0
  // 中文注释：是什么：visit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 visit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === callExpression) {
      count += 1
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return count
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

for (const budget of callExpressionBudgets) {
  const source = cachedSources.get(budget.file) ?? readSource(budget.file)
  // TypeScript AST counting handles nested generics like callBackend<PagedResult<Item>>().
  const actual = countCallExpressions(source, budget.file, budget.callExpression)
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
