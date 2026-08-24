import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()

// 这些路径一旦出现 `export *` 聚合，就会把懒加载模块图绑进引用方的 chunk。
const barrelForbiddenPaths = ['src/modules/index.ts', 'src/modules/index.tsx']

const commandSchemaFiles = [
  'shared/appResourceCommandSchemas.mjs',
  'shared/automationCommandSchemas.mjs',
  'shared/backgroundCommandSchemas.mjs',
  'shared/backupCommandSchemas.mjs',
  'shared/customFieldCommandSchemas.mjs',
  'shared/displaySearchCommandSchemas.mjs',
  'shared/feedbackCommandSchemas.mjs',
  'shared/generationCommandSchemas.mjs',
  'shared/importCommandSchemas.mjs',
  'shared/learningCommandSchemas.mjs',
  'shared/materialCategoryCommandSchemas.mjs',
  'shared/materialCommandSchemas.mjs',
  'shared/materialImportCommandSchemas.mjs',
  'shared/materialRelationCommandSchemas.mjs',
  'shared/memoryCommandSchemas.mjs',
  'shared/notificationCommandSchemas.mjs',
  'shared/productAnalyticsCommandSchemas.mjs',
  'shared/quoteCommandSchemas.mjs',
  'shared/randomCommandSchemas.mjs',
  'shared/readingCommandSchemas.mjs',
  'shared/releaseCommandSchemas.mjs',
  'shared/smartViewCommandSchemas.mjs',
  'shared/sourceCommandSchemas.mjs',
  'shared/syncConflictCommandSchemas.mjs',
  'shared/systemCommandSchemas.mjs',
  'shared/tagCommandSchemas.mjs',
  'shared/versionOperationCommandSchemas.mjs',
  'shared/webhookCommandSchemas.mjs',
  'shared/workflowCommandSchemas.mjs',
]

const commandSchemaPhysicalBudgets = commandSchemaFiles.map((file) => ({
  file,
  maxLines: 320,
  guidance: '领域命令 schema 应保持单一责任；超过预算时按子领域继续拆分，不得回填统一入口。',
}))

const serverRuntimePhysicalBudgets = [
  ['backup-create.mjs', 125],
  ['backup-create-materials.mjs', 300],
  ['backup-create-settings.mjs', 110],
  ['backup-create-history.mjs', 340],
  ['backup-create-learning-feedback.mjs', 140],
  ['backup-restore.mjs', 180],
  ['backup-restore-materials.mjs', 240],
  ['backup-restore-settings.mjs', 150],
  ['backup-restore-history.mjs', 360],
  ['backup-restore-learning-feedback.mjs', 185],
  ['operation-history.mjs', 170],
  ['recycle-bin.mjs', 165],
  ['random-command-runtime.mjs', 115],
  ['request-audit-context.mjs', 40],
].map(([file, maxLines]) => ({
  file: `server/runtime/${file}`,
  maxLines,
  guidance: '运行时领域模块应保持单一职责；超过预算时继续按业务阶段拆分，不得回填 core 入口。',
}))

const frontendDomainPhysicalBudgets = [
  ['useImportSessionController.ts', 350],
  ['useImportTaskCreation.ts', 300],
  ['useRandomGenerationRules.ts', 350],
  ['useRandomGenerationExecution.ts', 680],
  ['useQuoteWorkspaceActions.ts', 430],
  ['useHistoryActions.ts', 480],
  ['useGenerationPresetActions.ts', 180],
  ['useMemoryActions.ts', 440],
  ['useBackupActions.ts', 190],
  ['useRandomSimulation.ts', 280],
  ['useMaterialItemActions.ts', 480],
  ['useMaterialLibraryActions.ts', 390],
  ['materialComposerPanel.tsx', 440],
].map(([file, maxLines]) => ({
  file: `src/modules/${file}`,
  maxLines,
  guidance: '前端领域模块只承接对应流程；超过预算时按状态、动作或展示继续拆分，不得回填 App 壳层。',
}))

const appCompositionPhysicalBudgets = [
  'AppWorkspaceView.tsx',
  'appGeneratorRoute.tsx',
  'appImportDialogs.tsx',
  'appLibraryDialogs.tsx',
  'appMaterialsRoute.tsx',
  'appMaterialsRoutePresenter.tsx',
  'appMemoryDialogs.tsx',
  'appSystemDialogs.tsx',
  'appWorkspaceInspector.tsx',
  'appWorkspaceViewPresenter.ts',
  'automationTaskRunner.ts',
  'createComplexMaterialEditorActions.ts',
  'createImportPreviewActions.ts',
  'createMaterialLibraryStarterExample.ts',
  'generatorViewModels.ts',
  'importMemoryDialogsPresenter.ts',
  'libraryDialogsPresenter.ts',
  'systemDialogsPresenter.ts',
  'useAppCommandCenter.ts',
  'useAppDataController.ts',
  'useAppDialogController.ts',
  'useAppGenerationCoreController.ts',
  'useAppGenerationDomainController.ts',
  'useAppMaterialDomainController.ts',
  'useAppOverlayState.ts',
  'useAppShellFoundation.ts',
  'useAppSystemFacade.ts',
  'useAppWorkspaceState.ts',
  'useConfirmDialogKeyboard.ts',
  'useDisplayFeedbackActions.ts',
  'useDocumentImportFocus.ts',
  'useGenerationResultState.ts',
  'useGenerationSourceActions.ts',
  'useImportMemoryState.ts',
  'useLatestHistoryResultSync.ts',
  'useMaterialComposerActions.ts',
  'useMaterialDetailActions.ts',
  'useMemoryLifecycle.ts',
  'useOpenCapabilityActions.ts',
  'useOpsSettingsLifecycle.ts',
  'useQuoteDomainController.ts',
  'useResultPresentationActions.ts',
  'useResultWorkflowActions.ts',
  'useSystemGovernanceActions.ts',
  'useTagCenterActions.ts',
  'useWorkspaceDerivedView.ts',
  'useWorkspaceInspectorController.ts',
  'useWorkspaceNavigationActions.ts',
  'useWorkspaceQueries.ts',
  'useWorkspaceResourceController.ts',
  'workspaceInspectorPresenter.ts',
].map((file) => ({
  file: `src/modules/${file}`,
  maxLines: 699,
  guidance: 'App 编排模块应保持单一责任；达到上限前按领域、动作或展示继续拆分。',
}))

const fileBudgets = [
  {
    file: 'src/App.tsx',
    maxLines: 999,
    guidance: 'App 只保留跨模块状态与页面编排；新增领域流程、弹层或 Inspector UI 应放到 src/modules 或 src/ui。',
  },
  {
    file: 'server/lan-server.mjs',
    maxLines: 2000,
    guidance: '浏览器服务入口只保留启动、HTTP 路由和 commands 汇总，运行时逻辑应放到 server/runtime 或 server/domain。',
  },
  {
    file: 'src-tauri/src/lib.rs',
    maxLines: 80,
    guidance: 'lib.rs 只保留桌面壳共享类型和启动入口，业务逻辑必须留在 Node。',
  },
  {
    file: 'src-tauri/src/desktop_service.rs',
    maxLines: 173,
    guidance: 'sidecar supervisor 只负责生命周期、安全握手和诊断，不得加入业务或数据库逻辑。',
  },
  {
    file: 'src/modules/appSupport.ts',
    maxLines: 2400,
    guidance: '新增通用工具应优先拆到更具体的 modules 文件，避免继续扩大万能工具箱。',
  },
  {
    file: 'src/DocumentImportDialog.tsx',
    maxLines: 3620,
    guidance: '新增导入弹层 UI 应优先拆子组件或复用 src/modules/imports.ts。',
  },
]

const physicalFileBudgets = [
  {
    file: 'src/App.tsx',
    maxLines: 999,
    guidance: 'App 只保留跨模块状态与页面编排。棘轮预算：每次抽离后同步下调，不允许回涨。',
  },
  {
    file: 'src/resultView.tsx',
    maxLines: 1301,
    guidance: '结果视图只保留共享编排，新增格式渲染器应拆到独立按需模块。',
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
    maxLines: 90,
    guidance: '统一命令 schema 入口只负责聚合领域 map 和公开校验 API。',
  },
  {
    file: 'server/runtime/core.mjs',
    maxLines: 460,
    guidance: '运行时核心只保留命令上下文组合与少量依赖注入包装，新增逻辑应放到对应 runtime 子模块。',
  },
  {
    file: 'src-tauri/src/lib.rs',
    maxLines: 100,
    guidance: 'lib.rs 只保留桌面壳共享类型和启动入口。',
  },
  {
    file: 'src-tauri/src/desktop_service.rs',
    maxLines: 173,
    guidance: 'sidecar supervisor 超过预算时应拆纯生命周期 helper，不得扩展成第二业务后端。',
  },
  {
    file: 'src-tauri/src/desktop_service/launcher.rs',
    maxLines: 120,
    guidance: 'sidecar launcher 只保留运行时配置和进程启动，新增监督或业务逻辑应放到对应模块。',
  },
  {
    file: 'src-tauri/src/desktop_service/supervisor.rs',
    maxLines: 240,
    guidance: 'sidecar supervisor 只保留生命周期、重启和状态广播，不得加入业务或数据库逻辑。',
  },
  ...serverRuntimePhysicalBudgets,
  ...frontendDomainPhysicalBudgets,
  ...appCompositionPhysicalBudgets,
  ...commandSchemaPhysicalBudgets,
]

const callExpressionBudgets = [
  {
    file: 'src/App.tsx',
    label: 'App.tsx useState',
    max: 2,
    callExpression: 'useState',
    guidance: 'App 只保留通知与全局忙碌态；新增页面状态应进入领域 hook 或独立组件。',
  },
  {
    file: 'src/App.tsx',
    label: 'App.tsx useEffect',
    max: 0,
    callExpression: 'useEffect',
    guidance: 'App 不直接承载副作用；新增副作用应进入对应领域 hook。',
  },
  {
    file: 'src/App.tsx',
    label: 'App 直接 callBackend',
    max: 0,
    callExpression: 'callBackend',
    guidance: '新增后端调用应优先进入领域 repository 或 hook。',
  },
]

const tauriCommandBudgets = [
  {
    file: 'src-tauri/src/lib.rs',
    max: 0,
    guidance: '新增 Tauri command 应放到 src-tauri/src/*_commands.rs，并在 bootstrap.rs 注册。',
  },
]

function readSource(file) {
  return readFileSync(join(ROOT, file), 'utf8')
}

function physicalLineCount(source) {
  const lines = source.split(/\r\n|\r|\n/)
  return lines[lines.length - 1] === '' ? lines.length - 1 : lines.length
}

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

function countCallExpressions(source, file, callExpression) {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  let count = 0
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

// 中文注释：src/modules 下不允许出现聚合 barrel。`export *` 会把整个模块图绑成一体，
// 任何一处 `import from './modules'` 都会让懒加载模块被拽进引用方所在的 chunk，
// 直接击穿首屏预算，且这种回退在构建产物里很难定位。业务代码一律用具体子路径导入。
for (const barrel of barrelForbiddenPaths) {
  if (!existsSync(join(ROOT, barrel))) continue
  const source = readSource(barrel)
  if (/^\s*export\s+\*\s+from/m.test(source)) {
    failures.push(`${barrel}: 禁止聚合 barrel（export * from ...）。请让调用方直接从具体模块路径导入，避免懒加载模块被拉入首屏 chunk。`)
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
