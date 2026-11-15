import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const file = (path) => readFileSync(join(ROOT, path), 'utf8')
const optionalFile = (path) => {
  try {
    return file(path)
  } catch {
    return ''
  }
}

const sources = {
  app: file('src/App.tsx'),
  appWorkspaceView: file('src/modules/AppWorkspaceView.tsx'),
  appWorkspaceViewPresenter: file('src/modules/appWorkspaceViewPresenter.ts'),
  appGeneratorRoute: file('src/modules/appGeneratorRoute.tsx'),
  generatorViewModels: file('src/modules/generatorViewModels.ts'),
  appMaterialsRoute: file('src/modules/appMaterialsRoute.tsx'),
  appMaterialsRoutePresenter: file('src/modules/appMaterialsRoutePresenter.tsx'),
  appLibraryDialogs: file('src/modules/appLibraryDialogs.tsx'),
  libraryDialogsPresenter: file('src/modules/libraryDialogsPresenter.ts'),
  appSystemDialogs: file('src/modules/appSystemDialogs.tsx'),
  systemDialogsPresenter: file('src/modules/systemDialogsPresenter.ts'),
  appWorkspaceInspector: file('src/modules/appWorkspaceInspector.tsx'),
  appDialogController: file('src/modules/useAppDialogController.ts'),
  governance: file('docs/apple-native-ui-governance.md'),
  prTemplate: optionalFile('.github/pull_request_template.md'),
  nativeWorkflow: file('.github/workflows/native-ui-governance.yml'),
  displayWorkflow: file('.github/workflows/display-regression.yml'),
  packageJson: file('package.json'),
  nativeVisualTest: file('tests/e2e/native-visual-acceptance.spec.ts'),
  playwrightConfig: file('playwright.config.ts'),
  dialogA11y: file('src/modules/dialogA11y.ts'),
  ambientSurface: file('src/modules/AmbientSurface.tsx'),
  documentImport: file('src/DocumentImportDialog.tsx'),
  historyPanel: file('src/modules/historyPanel.tsx'),
  generatorInspector: file('src/modules/generatorInspector.tsx'),
  moduleInspectors: file('src/modules/moduleInspectors.tsx'),
  generatorEmptyGuide: file('src/modules/generatorEmptyGuide.tsx'),
  materialLibraryWorkspace: file('src/modules/materialLibraryWorkspace.tsx'),
  memoryWorkspace: file('src/modules/memoryWorkspace.tsx'),
  backgroundsWorkspacePage: file('src/modules/backgroundsWorkspacePage.tsx'),
  importTasksSheet: file('src/modules/importTasksSheet.tsx'),
  importReportDialog: file('src/modules/importReportDialog.tsx'),
  materialPanels: file('src/modules/materialPanels.tsx'),
  workspaceShell: file('src/modules/workspaceShell.tsx'),
  workspaceRegistry: file('src/modules/workspaceRegistry.ts'),
  systemSettingsDialog: optionalFile('src/modules/systemSettingsDialog.tsx'),
  nativeDialog: file('src/ui/NativeDialog.tsx'),
  nativeSheet: file('src/ui/NativeSheet.tsx'),
  tokens: file('src/styles/apple-tokens.css'),
  shell: file('src/styles/apple-shell.css'),
  controls: file('src/styles/apple-controls.css'),
  primitives: file('src/styles/apple-primitives.css'),
  panels: file('src/styles/apple-panels.css'),
  results: file('src/styles/apple-results.css'),
  effects: file('src/styles/apple-effects.css'),
  dialogs: file('src/styles/apple-dialogs.css'),
  quoteManager: file('src/styles/apple-quote-manager-enhancements.css'),
  mobile: file('src/styles/apple-mobile.css'),
  typography: file('src/styles/apple-typography.css'),
  motion: file('src/styles/apple-motion.css'),
  accessibility: file('src/styles/apple-accessibility.css'),
  actionCounter: file('src/styles/apple-action-counter.css'),
  bazi: file('src/styles/apple-bazi.css'),
  documentImportStyles: file('src/styles/apple-document-import.css'),
  identity: file('src/styles/apple-identity.css'),
  experiencePreferences: file('src/modules/useExperiencePreferences.ts'),
}

const css = [
  sources.tokens,
  sources.shell,
  sources.controls,
  sources.primitives,
  sources.panels,
  sources.results,
  sources.effects,
  sources.dialogs,
  sources.quoteManager,
  sources.mobile,
  sources.typography,
  sources.motion,
  sources.accessibility,
  sources.actionCounter,
].join('\n')

const failures = []

function check(name, condition, detail = '') {
  if (!condition) failures.push(detail ? `${name}: ${detail}` : name)
}

function includesAll(source, tokens) {
  return tokens.every((token) => source.includes(token))
}

function occurrenceCount(source, pattern) {
  return source.match(pattern)?.length ?? 0
}

// Ratchet existing cascade debt: new work must use semantic tokens and cannot grow these ceilings.
const componentCss = [css.replace(sources.tokens, ''), sources.bazi, sources.documentImportStyles, sources.identity].join('\n')
check('CSS !important 债务不增长', occurrenceCount(componentCss, /!important/g) <= 39)
check('CSS 毛玻璃债务不增长', occurrenceCount(componentCss, /(?:^|\s)(?:-webkit-)?backdrop-filter\s*:/gm) <= 96)
check('CSS 直接颜色债务不增长', occurrenceCount(componentCss, /#[0-9a-fA-F]{3,8}\b|rgba?\(/g) <= 208)

function blocksFor(selector) {
  const blocks = []
  let index = css.indexOf(selector)
  while (index >= 0) {
    const open = css.indexOf('{', index)
    if (open < 0) break
    let depth = 0
    for (let offset = open; offset < css.length; offset += 1) {
      const char = css[offset]
      if (char === '{') depth += 1
      if (char === '}') {
        depth -= 1
        if (depth === 0) {
          blocks.push(css.slice(open + 1, offset))
          index = css.indexOf(selector, offset)
          break
        }
      }
    }
    if (depth !== 0) break
  }
  return blocks
}

function hasMaterialToken(selector) {
  // 材质档位只能来自 --apple-material-* 阶梯。写死 blur+saturate 会让厚度在 12/18/20/22/24/26/32px
  // 之间漂移——审查时实测过 48 个玻璃面用了 15 种饱和度，肉眼看不出规律，也无法整体调整。
  return blocksFor(selector).some((block) => /backdrop-filter:\s*var\(--apple-material-[a-z-]+\)/.test(block))
}

function cssRuleOwnerAt(source, index) {
  let nestedBlocks = 0
  for (let offset = index; offset >= 0; offset -= 1) {
    if (source[offset] === '}') nestedBlocks += 1
    if (source[offset] !== '{') continue
    if (nestedBlocks > 0) {
      nestedBlocks -= 1
      continue
    }
    const previousClose = source.lastIndexOf('}', offset)
    return source.slice(previousClose + 1, offset).trim()
  }
  return ''
}

// 中文注释：页面激活已分散到入口、route presenter 与纯视图，按真实装配链检查，避免重新把 App 当成唯一 JSX 宿主。
const workspacePages = [
  {
    module: 'generator',
    pageClass: 'generator-workspace-page',
    activationSource: [sources.app, sources.generatorViewModels, sources.appWorkspaceView, sources.appGeneratorRoute].join('\n'),
    activationTokens: ["active: activeWorkspaceModule === 'generator'", 'active: route.active', '<AppGeneratorRoute {...routes.generator}', 'if (!active && !visited) return null', "<Activity mode={active ? 'visible' : 'hidden'}>"],
  },
  {
    module: 'materials',
    pageClass: 'material-library-page',
    activationSource: [sources.appMaterialsRoutePresenter, sources.appWorkspaceView, sources.appMaterialsRoute].join('\n'),
    activationTokens: ["active: runtime.activeWorkspaceModule === 'materials'", '<AppMaterialsRoute {...routes.materials}', "{visited || active ? <Activity mode={active ? 'visible' : 'hidden'}>", '{active && libraryDialog ?'],
  },
  {
    module: 'history',
    pageClass: 'HistoryPanel',
    activationSource: sources.appWorkspaceView,
    activationTokens: ["activeModule === 'history'", '<HistoryPanel'],
  },
  {
    module: 'memory',
    pageClass: 'memory-page workspace-module-page',
    activationSource: sources.appWorkspaceView,
    activationTokens: ["activeModule === 'memory'", '<MemoryWorkspace'],
  },
]
const workspacePageSources = [
  sources.appWorkspaceView,
  sources.appWorkspaceViewPresenter,
  sources.appGeneratorRoute,
  sources.generatorViewModels,
  sources.appMaterialsRoute,
  sources.appMaterialsRoutePresenter,
  sources.generatorInspector,
  sources.historyPanel,
  sources.materialLibraryWorkspace,
  sources.backgroundsWorkspacePage,
  sources.importTasksSheet,
  sources.memoryWorkspace,
].join('\n')

for (const { activationSource, activationTokens, module, pageClass } of workspacePages) {
  check(`页面覆盖 ${module}`, includesAll(activationSource, activationTokens), '缺少工作区模块装配链')
  check(`页面内容 ${module}`, workspacePageSources.includes(pageClass) || workspacePageSources.includes(`<${pageClass}`), `缺少 ${pageClass}`)
}

// 中文注释：chrome 减负——核心页首屏只留内容，诊断指标由 Inspector 的 stats 网格承载，页面级统计条不得回涨。
check('核心页无页面统计条', !workspacePageSources.includes('summary={{'), '核心工作区页面不应再传 summary 统计条')
check('Inspector 承载诊断指标', includesAll(sources.moduleInspectors, ['module-inspector-stats', '记忆率', 'materialCategoryCount']), '缺少 Inspector 统计承载')

// 中文注释：IA 减法后，背景库住进系统设置「个性化」页签、导入任务住进素材库工具栏 Sheet——按新宿主锁定内容与入口。
check('个性化页签承载背景库', workspacePageSources.includes('background-workspace-page') && workspacePageSources.includes('背景库摘要'), '缺少背景库个性化面板')
check('设置对话框个性化分段', (sources.systemSettingsDialog ?? '').includes("value: 'personalization'"), '缺少个性化分段')
check('素材库工具栏导入任务入口', sources.materialLibraryWorkspace.includes('data-import-tasks-trigger'), '缺少导入任务 pill')
check(
  '导入任务 Sheet 面板',
  sources.importTasksSheet.includes('ImportTaskPanel')
    && sources.appLibraryDialogs.includes('<ImportTasksSheet')
    && sources.libraryDialogsPresenter.includes('importTasks: imports.tasksSheetOpen ?'),
  '缺少导入任务 Sheet 装配链',
)

// 中文注释：更深一步 IA——记忆/历法收进「更多」折叠分组：注册表统一归属、桌面侧栏折叠开关、e2e 走展开路径，防回涨。
check('注册表驱动更多分组', includesAll(sources.workspaceRegistry, ["sidebarPlacement: 'more'", 'workspaceSidebarPlacement']), '缺少更多分组归属')
check('侧栏更多折叠开关', includesAll(sources.workspaceShell, ['module-nav-more-toggle', 'aria-expanded', 'module-nav-more-list']), '缺少侧栏更多分组')
check('Playwright 更多分组验收', sources.nativeVisualTest.includes('module-nav-more-toggle'), 'e2e 未覆盖更多分组展开路径')

check(
  '系统设置页面覆盖',
  includesAll(sources.systemSettingsDialog, ['system-settings-overlay', 'system-settings-summary', 'OpsGovernancePanel'])
    && sources.appSystemDialogs.includes('<SystemSettingsDialog')
    && sources.systemDialogsPresenter.includes('systemSettings: systemOverlay.settingsOpen ?'),
)
check(
  'Inspector 覆盖所有模块',
  sources.appWorkspaceView.includes('<AppWorkspaceInspector')
    && sources.appWorkspaceInspector.includes('module-inspector-${activeModule}'),
)
check('左侧素材库重复列表清除', !sources.materialPanels.includes('group-list') && !sources.materialPanels.includes('group-create'))
check('唯一样式入口', !sources.app.includes("import './App.css'") && sources.app.includes("import './styles/apple-system.css'"))
check(
  '原生治理文档',
  includesAll(sources.governance, [
    'src/App.css',
    'src/styles/apple-*.css',
    'Native primitives',
    'LibrarySidebar + ContentPane + InspectorPane',
    'focus trap',
    'check:visual-acceptance',
    'CI / GitHub Actions',
    'PR / Commit',
    '视觉预算',
  ]),
)

check(
  'PR 模板约束',
  includesAll(sources.prTemplate, [
    '影响页面',
    'Native primitives',
    '视觉验收',
    '移动端',
    '深色模式',
    '弹层 a11y',
  ]),
  '缺少 .github/pull_request_template.md 或关键字段',
)

check(
  '系统字体 token',
  includesAll(sources.tokens, ['--apple-font:', '-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'PingFang SC', 'sans-serif']),
)
check('全局字体使用 token', sources.shell.includes('font-family: var(--apple-font);'))
check('控件字体使用 token', sources.controls.includes('font-family: var(--apple-font);'))
check(
  '语义排版系统',
  includesAll(sources.tokens, [
    '--apple-type-large-title:',
    '--apple-type-body:',
    '--apple-type-caption:',
    '--apple-leading-reading:',
    '--apple-type-adjustment:',
  ]) && includesAll(sources.typography, [
    'font-optical-sizing: auto;',
    'font-variant-numeric: tabular-nums;',
  ]),
)

// 默认根字号 16px 时仍为 28px；随用户文字缩放增长，避免表单文字被固定高度裁切。
check('桌面控件默认高度与文字缩放 token', sources.tokens.includes('--apple-control-height: 1.75rem;'))
check('标准触控下限与文字缩放 token', sources.tokens.includes('--apple-touch-height: max(44px, 2.75rem);'))
check('普通输入高度使用桌面控件 token', sources.controls.includes('height: var(--apple-control-height);'))
check('普通按钮高度使用桌面控件 token', sources.controls.includes('min-height: var(--apple-control-height);'))
check('主操作高度使用 44px token', sources.controls.includes('.generate-button') && sources.controls.includes('min-height: var(--apple-touch-height);'))

for (const sourceName of ['controls', 'primitives', 'dialogs', 'shell', 'effects']) {
  const source = sources[sourceName]
  const disallowedControlSize = /\b(?:height|min-height|width|flex-basis):\s*(?:30|38|50)px\b/
  check(`控件尺寸无旧值 ${sourceName}`, !disallowedControlSize.test(source), '发现 30/38/50px 控件旧尺寸')
}

check(
  '旧 panel 精确类已移除',
  !/(^|[\s,{])\.panel(?:[\s,{:]|$)/m.test(css)
    && !workspacePageSources.includes('className="panel '),
)

check('分层圆角 token', includesAll(sources.tokens, ['--apple-radius-control: 6px;', '--apple-radius-panel: 10px;', '--apple-radius-overlay: 18px;']))
const disallowedRadius = /border-radius:\s*(?:4|6|7|10|12|14|16|18)px\b/g
check('圆角只使用语义 token', !disallowedRadius.test(css), '发现绕过 control / panel / overlay token 的硬编码圆角')

for (const selector of [
  '.quote-widget',
  '.system-settings-overlay',
  '.material-library-dialog-overlay',
  '.document-import-overlay',
  '.document-import-toolbar',
  '.result-header',
  '.result-fullscreen',
  '.native-dialog-overlay',
  '.native-sheet-overlay',
  '.import-task-panel-head',
]) {
  check(`材质档位 token ${selector}`, hasMaterialToken(selector), '玻璃层必须用 var(--apple-material-*) 声明厚度')
}

// Figma 顶栏操作区使用透明工具栏；移动导航仍独立保留功能材质。
const topbarActionBlocks = blocksFor('.topbar-actions')
const hasTransparentTopbarActions = topbarActionBlocks.some(
  (block) => /background:\s*transparent\s*;/.test(block) && /box-shadow:\s*none\s*;/.test(block),
) && topbarActionBlocks.every((block) => (
  [...block.matchAll(/(?:-webkit-)?backdrop-filter:\s*([^;]+)/g)].every(([, value]) => value.trim() === 'none')
))
check('顶栏操作透明且无额外模糊成本', hasTransparentTopbarActions)
check('背景库遮罩无需额外模糊', blocksFor('.background-library-backdrop').some((block) => /background:\s*var\(--apple-dialog-backdrop/.test(block) && /backdrop-filter:\s*none/.test(block)))

check('hover 状态', css.includes(':hover'))
check('active 状态', css.includes(':active') && css.includes('.active'))
check('selected 状态', css.includes('.selected'))
check('focus 状态', css.includes(':focus-visible') && css.includes(':focus-within'))
check(
  '记忆待处理内容完整展开',
  blocksFor('.memory-review-row').some(
    (block) => /flex:\s*0\s+0\s+auto/.test(block) && /overflow:\s*visible/.test(block),
  ) && blocksFor('.memory-review-preview').some(
    (block) => /max-height:\s*none/.test(block) && /overflow:\s*visible/.test(block) && /white-space:\s*pre-wrap/.test(block),
  ),
  '待处理行必须保持自然高度，长素材内容交给外层列表滚动',
)
check(
  '素材库高级工具按需显现',
  blocksFor('.material-library-dialog-body > .list-tools').some(
    (block) => /grid-template-columns:\s*minmax\(180px,\s*1fr\)\s+auto/.test(block) && /overflow:\s*visible/.test(block),
  ) && includesAll(sources.materialPanels, [
    'const toolsPanel = (', 'activeFilterCount', '筛选与库操作', 'aria-expanded={toolsOpen}',
  ]) && /<NativeDialog\s+className="(?:workspace-form-dialog history-filter-dialog|history-filter-dialog workspace-form-dialog)"[\s\S]*?onClose=\{\(\) => setToolsOpen\(false\)\}[\s\S]*?\{toolsPanel\}<\/NativeDialog>/.test(sources.materialPanels)
    && /<NativeSheet\s+className="material-tools-sheet"[\s\S]*?onClose=\{\(\) => setToolsOpen\(false\)\}[\s\S]*?\{toolsPanel\}/.test(sources.materialPanels)
    && includesAll(sources.nativeVisualTest, ["locator('.material-filter-field').first()).toBeHidden()", '400 percent equivalent reflow']),
  '默认仅显示搜索和筛选入口，高级筛选必须在可访问弹层中完整呈现',
)
check(
  '语录管理左右布局',
  blocksFor('.quote-manager-body').some(
    (block) => /grid-template-columns:\s*296px\s+minmax\(0,\s*1fr\)/.test(block) && /overflow:\s*hidden/.test(block),
  ),
  '语录库列表必须固定在左侧，编辑区必须占据主区域',
)
check(
  '语录条目三列稳定布局',
  blocksFor('.quote-item-row').some(
    (block) => /grid-template-columns:\s*auto\s+minmax\(0,\s*1fr\)\s+auto/.test(block),
  ) && blocksFor('.quote-item-content strong').some(
    (block) => /max-height:\s*74px/.test(block) && /overflow:\s*auto/.test(block) && /white-space:\s*pre-wrap/.test(block),
  ),
  '语录条目必须按开关、内容、操作三列展示，长文本在内容区内部滚动',
)

check('深色模式 token', sources.tokens.includes('@media (prefers-color-scheme: dark)'))
check(
  '深色模式组件补偿',
  sources.shell.includes(':root:not([data-theme="light"])') || sources.effects.includes(':root:not([data-theme="light"])'),
  '组件补偿必须跟 data-theme，不能只看系统 prefers-color-scheme',
)
check(
  '系统辅助偏好完整',
  includesAll(sources.accessibility, [
    '@media (prefers-reduced-motion: reduce)',
    '@media (prefers-reduced-transparency: reduce)',
    '@media (prefers-contrast: more)',
    '@media (forced-colors: active)',
  ]),
  '必须同时响应减少动态、减少透明度、增强对比度和系统强制色彩',
)
check(
  '高倍缩放自动验收',
  includesAll(sources.nativeVisualTest, [
    '200 percent effective zoom',
    '400 percent equivalent reflow',
    'horizontalOverflow',
    'undersizedTargets',
  ]),
)
const flatSurfaceSources = ['shell', 'controls', 'primitives', 'panels', 'results', 'dialogs', 'mobile', 'motion', 'accessibility', 'actionCounter']
// mask 里的渐变不是「亮面」：它不上色，只决定哪一段像素被裁掉，被截断的正文靠它淡出而不是硬切。
// 这条规则要拦的是把渐变当高光打在面上，所以先把蒙版声明摘掉再看。
const withoutMaskGradients = (source) => source.replace(/(?:-webkit-)?mask(?:-image)?\s*:[^;}]*/g, '')
check(
  '常规界面无亮面渐变',
  flatSurfaceSources.every((sourceName) => !/(?:linear|radial|conic)-gradient\(/.test(withoutMaskGradients(sources[sourceName]))),
  '常规 UI 只能使用单色或半透明平面；渐变仅允许用于用户配置的全屏背景',
)
const effectGradientOwners = [...sources.effects.matchAll(/(?:linear|radial|conic)-gradient\(/g)]
  .map((match) => cssRuleOwnerAt(sources.effects, match.index ?? 0))
check(
  '渐变仅属于全屏背景',
  effectGradientOwners.every((owner) => owner.includes('.fullscreen-background')),
  `发现非全屏背景渐变：${effectGradientOwners.filter((owner) => !owner.includes('.fullscreen-background')).join('；')}`,
)
// 这条规则曾经写成「普通面板必须 box-shadow: none」。它防住了廉价投影，也顺手取消了层次本身——
// 画布、纸面、浮层被压在同一个平面上，界面只剩「白底加灰字」一种表达。现在改为：层次必须来自
// 四档阶梯（raised 贴合 / card 抬起 / overlay 浮起 / floating 悬停），厚度由 token 单源决定，
// 业务样式只能引用、不能自己配方。禁止的是「随手写一个投影」，不是「有层次」。
check(
  '层次阶梯 token',
  includesAll(sources.tokens, [
    '--semantic-shadow-raised:',
    '--semantic-shadow-card:',
    '--semantic-shadow-overlay:',
    '--semantic-shadow-floating:',
    '--apple-shadow: var(--semantic-shadow-raised);',
    '--apple-bg: var(--semantic-canvas);',
    '--apple-surface: var(--semantic-surface);',
  ])
    // 画布与纸面只要求成对声明浅深两侧；锁死具体色值等于把色板焊死，换不了主题。
    && /--semantic-canvas:\s*(?:var\(--user-appearance-canvas,\s*)?light-dark\(#[\da-f]{6},\s*#[\da-f]{6}\)\)?;/i.test(sources.tokens)
    && /--semantic-surface:\s*(?:var\(--user-appearance-surface,\s*)?light-dark\(#[\da-f]{6},\s*#[\da-f]{6}\)\)?;/i.test(sources.tokens),
  '层次必须来自四档阴影阶梯，画布与纸面必须成对声明 light-dark()',
)
// 阶梯之外的字面量阴影是存量债务，按现状封顶，只许还不许借。
check(
  'CSS 字面量阴影债务不增长',
  occurrenceCount(componentCss, /box-shadow:(?!\s*(?:none|var\())[^;}]+/g) <= 38,
  '新增阴影必须引用 --apple-shadow-* 阶梯，不得就地配方',
)
check(
  '色板单一真相源',
  /:root\s*\{[^}]*color-scheme:\s*light dark;/.test(sources.tokens)
    && (sources.tokens.match(/light-dark\(/g) ?? []).length > 50
    // 深色分叉块只允许留下 light-dark() 装不下的复合值（阴影是几何 + 颜色，两侧连模糊半径都不同）。
    && [...sources.tokens.matchAll(/\[data-theme="dark"\]\)?\s*\{([\s\S]*?)\n\s*\}/g)]
      .every(([, body]) => [...body.matchAll(/(--[a-z0-9-]+):/g)].every(([, name]) => name.includes('shadow'))),
  '浅深两套色值必须写在同一行 light-dark() 里；分成两个块维护会静默漂移，只有阴影这类复合值可以例外',
)
check(
  '材质阶梯齐备',
  includesAll(sources.tokens, [
    '--apple-material-ultra-thin:',
    '--apple-material-thin:',
    '--apple-material-regular:',
    '--apple-material-thick:',
    '--apple-material-chrome:',
    '--apple-material-immersive:',
  ]),
  '材质阶梯必须覆盖从贴合内容到浮于一切之上的全部档位，沉浸式档单列以免染色用户照片',
)
check(
  '功能层材质 token',
  includesAll(sources.tokens, [
    '--apple-functional-glass:',
    '--apple-functional-glass-border:',
    '--apple-functional-glass-shadow:',
  ]) && hasTransparentTopbarActions && includesAll(sources.mobile, [
    '.mobile-nav',
    'background: var(--apple-functional-glass);',
    'border-radius: var(--apple-radius-overlay);',
    'overflow: hidden;',
  ]),
  '顶栏操作保持透明，功能材质用于移动导航并保持固定可见',
)
check(
  '禁用主操作语义',
  blocksFor('.generate-button:disabled').some(
    (block) => /opacity:\s*1/.test(block) && /background:\s*var\(--apple-control\)/.test(block),
  ) && includesAll(sources.generatorEmptyGuide, ['载入示例素材']),
  '不可执行的生成按钮必须回归中性，空库空状态必须给出一键恢复动作',
)
check(
  '环境光关闭',
  blocksFor('.ambient-surface > .ambient-field').some((block) => /display:\s*none/.test(block))
    // 旧 shader 节点已移出渲染入口，不再要求保留失联样式来关闭它。
    && !sources.ambientSurface.includes('ambient-shader-backdrop'),
)
// press 与 ambient 是 fast/standard/slow 三档之外必需的两端：按下要即时（50ms），全屏氛围层要慢到
// 不抢注意力（520ms）。少了它们，这两类动作只能就近借档，于是又开始按面写字面量时长。
check('动效 token 唯一来源', includesAll(sources.tokens, ['--apple-motion-press:', '--apple-motion-fast:', '--apple-motion-standard:', '--apple-motion-slow:', '--apple-motion-ambient:', '--apple-spring:']) && !sources.motion.includes('--apple-motion-fast:'))
check('动效使用 token', includesAll(sources.motion, ['var(--apple-motion-fast)', 'var(--apple-motion-standard)', 'prefers-reduced-motion']))
check(
  '弹层入场用真实弹簧',
  includesAll(sources.motion, [
    'apple-sheet-enter var(--apple-motion-standard) var(--apple-spring-real)',
    'apple-pop-enter var(--apple-motion-standard) var(--apple-spring-real)',
  ]),
  'cubic-bezier 只能减速到位、不会回弹；弹层入场要用 linear() 弹簧，否则 --apple-spring-real 定义了也等于没启用',
)
check(
  '主题切换走整页交叉淡入',
  sources.motion.includes('::view-transition-old(root)')
    && sources.motion.includes('::view-transition-new(root)')
    && sources.experiencePreferences.includes('startViewTransition'),
  '主题切换改的是整页配色，逐个属性写 transition 盖不全伪元素与 canvas；必须走 View Transition 的整页快照',
)
const backdropKeyframeBodies = [...sources.motion.matchAll(/@keyframes apple-backdrop-(?:enter|exit)\s*\{([\s\S]*?)\n\}/g)]
  .map((match) => match[1])
check(
  '遮罩进出场走合成层',
  backdropKeyframeBodies.length === 2
    && backdropKeyframeBodies.every((body) => !body.includes('background:') && body.includes('opacity:')),
  '遮罩铺满视口，动 background 每帧都要整块重绘；只能动 opacity 交给合成器',
)
check('动效标准覆盖 hover transform', sources.motion.includes('transform: translateY(-1px);'))
check('触控密度标准', includesAll(sources.mobile + sources.motion + sources.controls, ['var(--apple-touch-height)', 'var(--apple-control-height)', 'gap:']))

for (const edge of ['top', 'right', 'bottom', 'left']) {
  check(`移动端 safe-area ${edge}`, sources.mobile.includes(`env(safe-area-inset-${edge})`))
}

const modalRoots = [
  '.confirm-overlay',
  '.document-import-overlay',
  '.material-detail-overlay',
  '.material-library-dialog-overlay',
  '.material-editor-overlay',
  '.quote-manager-overlay',
  '.memory-study-overlay',
  '.image-viewer-overlay',
  '.result-fullscreen',
  '.background-library-backdrop',
  '.system-settings-overlay',
  '.native-dialog-overlay',
  '.native-sheet-overlay',
]

// 导入报告改为共享 NativeDialog；验证实际装配链，避免要求重复注册同一焦点根。
check('导入报告共享 focus trap', includesAll(sources.importReportDialog, ['<NativeDialog', 'overlayClassName="import-report-overlay"'])
  && includesAll(sources.nativeDialog, ['useDialogA11y', 'data-dialog-root']))

for (const selector of modalRoots) {
  check(`弹层 focus trap 注册 ${selector}`, sources.dialogA11y.includes(selector))
}

for (const sourceName of ['app', 'documentImport', 'nativeDialog', 'nativeSheet']) {
  const source = sources[sourceName]
  const dialogs = [...source.matchAll(/<[^>]*role="dialog"[^>]*>/g)]
  dialogs.forEach((match) => {
    if (match[0].includes('native-popover')) return
    check(`弹层 aria-modal ${sourceName}`, match[0].includes('aria-modal="true"') || /aria-modal=\{!/.test(match[0]), match[0].slice(0, 120))
  })
}

check(
  '系统设置 Escape 覆盖',
  includesAll(sources.appDialogController, [
    "root.classList.contains('system-settings-overlay')",
    'closers.settings.close()',
    'onEscape: closeTopDialog',
  ]),
)
check('busy 弹层不关闭', sources.dialogA11y.includes("root.dataset.dialogBusy === 'true'"))
check('关闭后焦点恢复', includesAll(sources.dialogA11y, ['previousActive', 'canRestoreFocus(target)', 'target.focus({ preventScroll: true })']))
check('背景 inert 隔离', includesAll(sources.dialogA11y, ["setAttribute('inert'", "setAttribute('aria-hidden'"]))

// 退场动画曾经只有 CSS 关键帧、没有切换 .closing 的一侧，弹层全部瞬间消失。两侧都要守住，
// 否则任何一边被删掉都会静默退回没有退场过渡的状态。
check('退场关键帧存在', includesAll(sources.motion, ['apple-pop-exit', 'apple-sheet-exit', 'apple-backdrop-exit']))
check('退场关键帧接线 .closing', sources.motion.includes('.closing'))
for (const sourceName of ['nativeDialog', 'nativeSheet']) {
  check(`弹层退场过渡接线 ${sourceName}`, includesAll(sources[sourceName], [
    'useDismissTransition',
    "closing && 'closing'",
    'onClick={requestClose}',
  ]))
}

check('构建接入视觉验收', sources.packageJson.includes('check:visual-acceptance'))

check(
  'CI 强制 native UI 检查',
  includesAll(sources.nativeWorkflow, [
    'workflow_dispatch:',
    'npm run check:ui-system',
    'npm run check:visual-acceptance',
    'npm run test:native-visual',
    'npx playwright install --with-deps chromium',
  ]) && !sources.nativeWorkflow.includes('pull_request:') && !sources.nativeWorkflow.includes('push:'),
)
check(
  'CI 强制展示视觉检查',
  includesAll(sources.displayWorkflow, [
    'workflow_dispatch:',
    'npm run check:visual-acceptance',
  ]) && !sources.displayWorkflow.includes('pull_request:') && !sources.displayWorkflow.includes('push:') && (
    sources.displayWorkflow.includes('npm run test:visual')
    || includesAll(sources.displayWorkflow, ['npx playwright test', 'display-visual-quality.spec.ts'])
  ) && (
    sources.displayWorkflow.includes('npx playwright install --with-deps chromium')
    || sources.displayWorkflow.includes('npx playwright install chromium webkit')
  ) && !sources.displayWorkflow.includes("if: github.event_name == 'workflow_dispatch'"),
)

const requiredVisualPages = [
  '.generator-workspace-page',
  '.material-library-page',
  '.history-page',
  '.memory-page',
  '.import-tasks-sheet',
  '.background-workspace-page',
  '.module-inspector-generator',
  '.module-inspector-materials',
  '.module-inspector-history',
  '.module-inspector-memory',
]

for (const selector of requiredVisualPages) {
  check(`Playwright 页面级验收 ${selector}`, sources.nativeVisualTest.includes(selector))
}

for (const selector of [
  '.document-import-overlay',
  '.background-library-backdrop',
  '.system-settings-overlay',
  '.native-dialog-overlay',
]) {
  check(`Playwright 弹层验收 ${selector}`, sources.nativeVisualTest.includes(selector))
}

check('Playwright 移动端验收', includesAll(sources.nativeVisualTest, ['.mobile-nav', 'safe-area', 'horizontal overflow on mobile']))
check('Playwright 深色模式验收', includesAll(sources.nativeVisualTest, ["colorScheme: 'dark'", 'dark mode']))
check('Playwright 弹层 focus trap 验收', includesAll(sources.nativeVisualTest, ['Tab', 'Escape', 'toBeFocused', 'data-dialog-busy']))
check('Playwright 视觉预算验收', includesAll(sources.nativeVisualTest, ['domNodeCount', 'backdropFilterCount', 'scrollWidth']))

if (failures.length) {
  console.error('Visual acceptance contract failed.')
  for (const failure of failures) console.error(`- ${failure}`)
  process.exit(1)
}

console.log('Visual acceptance contract passed.')
