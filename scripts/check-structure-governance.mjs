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

const physicalFileBudgets = [
  {
    file: 'src/App.tsx',
    maxLines: 9200,
    guidance: 'App 物理体积已接近上限，新增工作区流程应拆到领域 hook 或 modules 组件。',
  },
  {
    file: 'src/DocumentImportDialog.tsx',
    maxLines: 4100,
    guidance: '导入弹层物理体积已接近上限，新增 OCR、图库或队列 UI 应拆子组件。',
  },
  {
    file: 'src/modules/appSupport.ts',
    maxLines: 2700,
    guidance: '通用支持模块物理体积已接近上限，新增类型和规整逻辑应按领域拆分。',
  },
  {
    file: 'shared/commandSchemas.mjs',
    maxLines: 1200,
    guidance: '命令 schema 继续增长时应拆成领域 schema 并由入口统一导出。',
  },
  {
    file: 'server/runtime/core.mjs',
    maxLines: 2000,
    guidance: '运行时核心接近上限，新增 HTTP、资源或命令分发逻辑应放到 runtime 子模块。',
  },
  {
    file: 'src-tauri/src/lib.rs',
    maxLines: 9500,
    guidance: 'lib.rs 只保留共享类型、迁移和底层 helper，桌面命令必须放到领域 command 模块。',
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

const tauriCommandBudgets = [
  {
    file: 'src-tauri/src/lib.rs',
    max: 0,
    guidance: '新增 Tauri command 应放到 src-tauri/src/*_commands.rs，并在 bootstrap.rs 注册。',
  },
]

// 中文注释：是什么：readSource 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readSource 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function readSource(file) {
  return readFileSync(join(ROOT, file), 'utf8')
}

function physicalLineCount(source) {
  const lines = source.split(/\r\n|\r|\n/)
  return lines[lines.length - 1] === '' ? lines.length - 1 : lines.length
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

for (const budget of physicalFileBudgets) {
  const source = cachedSources.get(budget.file) ?? readSource(budget.file)
  cachedSources.set(budget.file, source)
  const actual = physicalLineCount(source)
  if (actual > budget.maxLines) {
    failures.push(`${budget.file}: 物理行数 ${actual}，超过结构预算 ${budget.maxLines} 行。${budget.guidance}`)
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

for (const budget of tauriCommandBudgets) {
  const source = cachedSources.get(budget.file) ?? readSource(budget.file)
  const actual = [...source.matchAll(/#\[tauri::command\]/g)].length
  if (actual > budget.max) {
    failures.push(`${budget.file}: Tauri command 为 ${actual}，超过结构预算 ${budget.max}。${budget.guidance}`)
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
