import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const file = (path) => readFileSync(join(ROOT, path), 'utf8')

const sources = {
  app: file('src/App.tsx'),
  governance: file('docs/apple-native-ui-governance.md'),
  packageJson: file('package.json'),
  dialogA11y: file('src/modules/dialogA11y.ts'),
  documentImport: file('src/DocumentImportDialog.tsx'),
  historyPanel: file('src/modules/historyPanel.tsx'),
  materialPanels: file('src/modules/materialPanels.tsx'),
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
  mobile: file('src/styles/apple-mobile.css'),
  accessibility: file('src/styles/apple-accessibility.css'),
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
  sources.mobile,
  sources.accessibility,
].join('\n')

const failures = []

function check(name, condition, detail = '') {
  if (!condition) failures.push(detail ? `${name}: ${detail}` : name)
}

function includesAll(source, tokens) {
  return tokens.every((token) => source.includes(token))
}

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

function hasBlurSaturate(selector) {
  return blocksFor(selector).some((block) => /backdrop-filter:\s*blur\([^)]*\)\s+saturate\([^)]*\)/.test(block))
}

const workspacePages = [
  ['generator', 'generator-workspace-page', '生成摘要'],
  ['materials', 'material-library-page', '素材库摘要'],
  ['backgrounds', 'background-workspace-page', '背景库摘要'],
  ['imports', 'import-workspace-page', '导入任务摘要'],
  ['history', 'HistoryPanel', '历史摘要'],
  ['memory', 'memory-page workspace-module-page', '记忆摘要'],
]

for (const [module, pageClass, summaryLabel] of workspacePages) {
  check(`页面覆盖 ${module}`, sources.app.includes(`activeWorkspaceModule === '${module}'`), '缺少工作区模块分支')
  check(`页面内容 ${module}`, sources.app.includes(pageClass) || sources.app.includes(`<${pageClass}`), `缺少 ${pageClass}`)
  check(`页面摘要 ${module}`, (sources.app + sources.historyPanel).includes(summaryLabel), `缺少 ${summaryLabel}`)
}

check('系统设置页面覆盖', includesAll(sources.app, ['system-settings-overlay', 'system-settings-summary', 'OpsGovernancePanel']))
check('Inspector 覆盖所有模块', sources.app.includes('module-inspector-${activeWorkspaceModule}'))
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
  ]),
)

check(
  '系统字体 token',
  includesAll(sources.tokens, ['--apple-font:', '-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'PingFang SC', 'sans-serif']),
)
check('全局字体使用 token', sources.shell.includes('font-family: var(--apple-font);'))
check('控件字体使用 token', sources.controls.includes('font-family: var(--apple-font);'))

check('标准控件高度 token', sources.tokens.includes('--apple-control-height: 34px;'))
check('标准触控高度 token', sources.tokens.includes('--apple-touch-height: 44px;'))
check('普通输入高度使用 34px token', sources.controls.includes('height: var(--apple-control-height);'))
check('普通按钮高度使用 34px token', sources.controls.includes('min-height: var(--apple-control-height);'))
check('主操作高度使用 44px token', sources.controls.includes('.generate-button') && sources.controls.includes('min-height: var(--apple-touch-height);'))

for (const sourceName of ['controls', 'primitives', 'dialogs', 'shell', 'effects']) {
  const source = sources[sourceName]
  const disallowedControlSize = /\b(?:height|min-height|width|flex-basis):\s*(?:30|36|38|50)px\b/
  check(`控件尺寸无旧值 ${sourceName}`, !disallowedControlSize.test(source), '发现 30/36/38/50px 控件旧尺寸')
}

check('圆角 token 8px', includesAll(sources.tokens, ['--apple-radius-control: 8px;', '--apple-radius-panel: 8px;']))
const disallowedRadius = /border-radius:\s*(?:4|6|7|10|12|14|16|18)px\b/g
check('圆角无非标准硬编码', !disallowedRadius.test(css), '发现非 8px 的硬编码圆角')

for (const selector of [
  '.topbar',
  '.quote-widget',
  '.system-settings-overlay',
  '.material-library-dialog-overlay',
  '.document-import-overlay',
  '.document-import-toolbar',
  '.result-header',
  '.result-fullscreen',
  '.background-library-backdrop',
  '.native-dialog-overlay',
  '.native-sheet-overlay',
  '.import-task-panel-head',
]) {
  check(`材质 blur/saturate ${selector}`, hasBlurSaturate(selector), '缺少 blur+saturate backdrop-filter')
}

check('hover 状态', css.includes(':hover'))
check('active 状态', css.includes(':active') && css.includes('.active'))
check('selected 状态', css.includes('.selected'))
check('focus 状态', css.includes(':focus-visible') && css.includes(':focus-within'))

check('深色模式 token', sources.tokens.includes('@media (prefers-color-scheme: dark)'))
check('深色模式组件补偿', sources.shell.includes('@media (prefers-color-scheme: dark)') || sources.effects.includes('@media (prefers-color-scheme: dark)'))

for (const edge of ['top', 'right', 'bottom', 'left']) {
  check(`移动端 safe-area ${edge}`, sources.mobile.includes(`env(safe-area-inset-${edge})`))
}

const modalRoots = [
  '.confirm-overlay',
  '.document-import-overlay',
  '.import-report-overlay',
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

for (const selector of modalRoots) {
  check(`弹层 focus trap 注册 ${selector}`, sources.dialogA11y.includes(selector))
}

for (const sourceName of ['app', 'documentImport', 'nativeDialog', 'nativeSheet']) {
  const source = sources[sourceName]
  const dialogs = [...source.matchAll(/<[^>]*role="dialog"[^>]*>/g)]
  dialogs.forEach((match) => {
    if (match[0].includes('native-popover')) return
    check(`弹层 aria-modal ${sourceName}`, match[0].includes('aria-modal="true"'), match[0].slice(0, 120))
  })
}

check('系统设置 Escape 覆盖', includesAll(sources.app, ['mysqlSettingsOpen', "root.classList.contains('system-settings-overlay')"]))
check('busy 弹层不关闭', sources.dialogA11y.includes("root.dataset.dialogBusy === 'true'"))
check('关闭后焦点恢复', sources.dialogA11y.includes('previousActive.focus'))
check('背景 inert 隔离', includesAll(sources.dialogA11y, ["setAttribute('inert'", "setAttribute('aria-hidden'"]))

check('构建接入视觉验收', sources.packageJson.includes('check:visual-acceptance'))

if (failures.length) {
  console.error('Visual acceptance contract failed.')
  for (const failure of failures) console.error(`- ${failure}`)
  process.exit(1)
}

console.log('Visual acceptance contract passed.')
