import { readdirSync, readFileSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { transform } from 'lightningcss'
import { dirname, extname, join, relative } from 'node:path'
import ts from 'typescript'
import { extractInlineScriptHashes } from '../server/runtime/inline-script-csp.mjs'

const ROOT = process.cwd()
const SRC_ROOT = join(ROOT, 'src')
const SCANNED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx'])
const CSS_EXTENSIONS = new Set(['.css'])
const LEGACY_CLASS_TOKENS = new Set([
  'panel',
  'button',
  'text-button',
  'icon-button',
  'toggle',
  'switch',
  'inline-input',
  'empty-state',
])
const REQUIRED_PRIMITIVES = [
  'NativeButton',
  'NativeIconButton',
  'NativeTextField',
  'NativeSelectField',
  'NativeDialog',
  'NativeSheet',
  'NativeContextMenu',
  'NativeList',
  'NativeTable',
  'NativeInspectorSection',
  'NativeToast',
  'NativeTooltip',
  'NativeSlider',
  'NativeCheckbox',
]
const ALLOWED_NON_APPLE_CSS = new Set([
  'src/index.css',
])
const ALLOWED_CSS_IMPORTS = new Map([
  ['src/main.tsx', new Set(["./index.css", "./styles/apple-fonts.css"])],
  ['src/AccessGate.tsx', new Set(["./styles/apple-access-gate.css"])],
  ['src/AuthenticatedApp.tsx', new Set(["./index.css"])],
  ['src/App.tsx', new Set(["./styles/apple-system.css"])],
  ['src/ui/useReorderableList.ts', new Set(["../styles/apple-reorderable-list.css"])],
  // Registered lazy workspaces may load only their matching design-system stylesheet.
  ['src/modules/historyPanel.tsx', new Set(["../styles/apple-generator-actions.css"])],
  ['src/modules/resultActions.tsx', new Set(["../styles/apple-generator-actions.css"])],
  ['src/modules/importTasksSheet.tsx', new Set(["../styles/apple-import-tasks.css"])],
  ['src/modules/importReportDialog.tsx', new Set(["../styles/apple-import-tasks.css"])],
  ['src/modules/baziWorkspace.tsx', new Set(["../styles/apple-bazi.css"])],
  ['src/modules/competitionWorkspace.tsx', new Set(["../styles/apple-competition.css"])],
  ['src/modules/competitionEvolutionPanel.tsx', new Set(["../styles/apple-competition-evolution.css"])],
  ['src/modules/competitionTrendPanel.tsx', new Set(["../styles/apple-competition-trend.css"])],
  ['src/modules/examWorkspace.tsx', new Set(["../styles/apple-exam.css"])],
  ['src/modules/feedbackCenter.tsx', new Set(["../styles/apple-feedback.css"])],
  ['src/modules/actionCounterStyleLoader.ts', new Set(["../styles/apple-action-counter.css"])],
  ['src/modules/workflowLauncherStyles.tsx', new Set(["../styles/apple-workflow-launcher.css"])],
  ['src/modules/behaviorMechanismExplorer.tsx', new Set(["../styles/apple-behavior-mechanisms.css"])],
  ['src/modules/feedbackPanelStyleLoader.ts', new Set(["../styles/apple-feedback-base.css"])],
  ['src/modules/customFieldsDialog.tsx', new Set(["../styles/apple-custom-fields.css"])],
  ['src/modules/customFieldValuesEditor.tsx', new Set(["../styles/apple-custom-fields.css"])],
  ['src/modules/materialDetailDialog.tsx', new Set(["../styles/apple-material-detail.css"])],
  ['src/modules/iconSettingsPanel.tsx', new Set(["../styles/apple-icon-settings.css"])],
  ['src/modules/memoryPanels.tsx', new Set(["../styles/apple-memory-dialogs.css"])],
  ['src/modules/memoryDialogs.tsx', new Set(["../styles/apple-memory-dialogs.css"])],
  ['src/modules/generatorInspector.tsx', new Set(["../styles/apple-category-outline.css", "../styles/apple-generator-source.css", "../styles/apple-generator-home.css", "../styles/apple-material-category-tree.css", "../styles/apple-material-library-view.css"])],
  ['src/modules/SimpleGenerationPanel.tsx', new Set(["../styles/apple-simple-generation.css"])],
  ['src/modules/knowledgeWorkspace.tsx', new Set(["../styles/apple-knowledge.css"])],
  ['src/modules/LocalKnowledgeTransfer.tsx', new Set(["../styles/apple-local-knowledge.css"])],
  ['src/modules/learningWorkspace.tsx', new Set(["../styles/apple-learning-source.css", "../styles/apple-learning-workspace.css"])],
  ['src/modules/GenerationHierarchyWorkspace.tsx', new Set(["../styles/apple-material-library-view.css"])],
  ['src/modules/MaterialLibraryChildren.tsx', new Set(["../styles/apple-material-library-view.css"])],
  ['src/modules/materialLibraryWorkspace.tsx', new Set(["../styles/apple-category-outline.css", "../styles/apple-material-category-tree.css", "../styles/apple-material-library-view.css"])],
  ['src/modules/libraryFilesPanel.tsx', new Set(["../styles/apple-library-files.css"])],
  ['src/modules/MaterialArchiveDialog.tsx', new Set(["../styles/apple-material-archive.css"])],
  ['src/modules/ClipboardSaveDialog.tsx', new Set(["../styles/apple-clipboard-save.css"])],
  ['src/modules/ClipboardCollectorPanel.tsx', new Set(["../styles/apple-clipboard-helper.css"])],
  ['src/modules/SourceArtifactDownloads.tsx', new Set(["../styles/apple-clipboard-helper.css"])],
  ['src/modules/BrowserExtensionDownload.tsx', new Set(["../styles/apple-browser-extension-install.css"])],
  ['src/modules/PreviewExtensionControl.tsx', new Set(["../styles/apple-preview-extension.css"])],
  ['src/modules/libraryFileViewer.tsx', new Set(["../styles/apple-library-files.css", "../styles/apple-category-outline.css"])],
  ['src/modules/readingWorkspace.tsx', new Set(["../styles/apple-reading-workspace.css"])],
  ['src/modules/ReadingPlaybackBar.tsx', new Set(["../styles/apple-reading-playback.css"])],
  ['src/modules/releaseCenterPanel.tsx', new Set(["../styles/apple-release-center.css"])],
  ['src/modules/syncConflictCenter.tsx', new Set(["../styles/apple-sync-conflicts.css"])],
  ['src/modules/TimerWidget.tsx', new Set(["../styles/apple-timer.css"])],
  ['src/modules/backgroundsWorkspacePage.tsx', new Set(["../styles/apple-effects.css"])],
  ['src/modules/FullscreenDynamicBackground.tsx', new Set(["../styles/apple-effects.css"])],
  ['src/modules/resultFullscreenDialog.tsx', new Set(["../styles/apple-effects.css"])],
  ['src/modules/QuoteSpotlightDetail.tsx', new Set(["../styles/apple-quote-spotlight-detail.css"])],
  ['src/modules/quoteManagerDialog.tsx', new Set(["../styles/apple-quote-manager-enhancements.css"])],
  ['src/modules/spiderVerseStyleLoader.ts', new Set(["../styles/apple-spider-verse.css", "../styles/apple-spider-verse-scenes.css", "../styles/apple-spider-verse-showcase.css", "../styles/apple-spider-verse-showcase-enhanced.css", "../styles/apple-spider-verse-kiss.css", "../styles/apple-spider-verse-finale.css", "../styles/apple-spider-verse-cinematic.css", "../styles/apple-spider-verse-quotes.css", "../styles/apple-cinematic-shot.css"])],
  // 打印样式只在打印时有用，做成独立 chunk 由展示区域空闲预热，不常驻首屏样式表。
  ['src/modules/printStyleLoader.ts', new Set(["../styles/apple-print.css"])],
  // 素材关系被详情弹层、图谱工作台和关联字段共用，统一走这一处入口，避免四个组件各自 import。
  ['src/modules/materialRelationsStyleLoader.ts', new Set(["../styles/apple-material-relations.css"])],
  ['src/modules/materialRelationSuggestions.tsx', new Set(["../styles/apple-material-relation-suggestions.css"])],
  ['src/modules/resizableOverlayStyleLoader.ts', new Set(["../styles/apple-resizable-overlay.css"])],
  ['src/DocumentImportDialog.tsx', new Set(["./styles/apple-document-import.css"])],
  ['src/MarkdownDisplay.tsx', new Set(["./styles/apple-markdown.css"])],
  ['src/DisplayLinkifiedText.tsx', new Set(["./styles/apple-autolink.css"])],
  ['src/modules/MobileWorkspaceNavigation.tsx', new Set(["../styles/apple-mobile.css"])],
  ['src/resultView.tsx', new Set(["./styles/apple-media-result-images.css"])],
])
const VISUAL_ALGORITHM_FILES = new Set([
  // 用户自选配色的明度运算和首帧镜像使用有限色值，不是组件里散落的产品颜色。
  'src/modules/appearancePalette.ts',
  'src/modules/appearanceRuntime.ts',
  'src/appearancePalette.test.ts',
  'src/modules/visualIdentity.ts',
  'src/modules/backgroundColorPipeline.ts',
  // 色域/灰阶回归需要固定颜色输入，不是产品界面配色。
  'src/modules/backgroundColorPipeline.test.ts',
  // 用户提供的任意高亮色需要颜色运算；这里没有固定产品界面色。
  'src/modules/highlightContrast.ts',
  'src/modules/highlightContrast.test.ts',
  // 自选图片的色彩分析与着色器由全屏组件抽出，色值仍只服务于图像算法。
  'src/modules/backgroundScene.ts',
  'src/modules/backgroundScene.test.ts',
  'src/modules/backgroundShaders.ts',
])
const CORE_PRODUCT_COPY_FILES = new Set([
  'src/modules/materialLibraryWorkspace.tsx',
  'src/modules/generatorInspector.tsx',
  'src/modules/historyPanel.tsx',
  'src/modules/backgrounds.tsx',
  'src/modules/importTasksSheet.tsx',
  'src/resultView.tsx',
])
/*
 * 中文注释：展示功能的「双向契约类」。
 *
 * 这些类名是功能开关：组件负责挂上它，样式表负责解释它。缺任何一侧，功能都会静默失效——不报错、不白屏，
 * 只是用户改了设置没有反应。两个方向都真实发生过：
 *   · 阅读字号与行距的档位类（reader-font-* / reader-line-*）被组件挂在 DOM 上，样式表里却一条规则都没有，
 *     素材库里的「阅读字号」调了整整一版都没人发现它不生效；
 *   · .zen-focus-mode 的样式写得很完整（含 820px 阅读宽度），却没有任何组件引用它，是一段用户永远走不到
 *     的死代码。
 *
 * 因此每个条目都要求类名同时出现在样式表和组件代码里。第二个元素是组件侧要匹配的字面量——档位类在代码里
 * 是拼接出来的（`reader-font-${scale}`），只能按前缀核对。
 */
const DISPLAY_CONTRACT_CLASSES = [
  ['reader-font-small', 'reader-font-'],
  ['reader-font-standard', 'reader-font-'],
  ['reader-font-large', 'reader-font-'],
  ['reader-line-compact', 'reader-line-'],
  ['reader-line-standard', 'reader-line-'],
  ['reader-line-relaxed', 'reader-line-'],
  ['display-find-bar'],
  ['display-find-count'],
  ['display-markdown-image'],
  ['display-markdown-pending'],
  ['display-autolink'],
  ['display-code-tools'],
  ['display-code-expand'],
  ['display-code-diff-line'],
  ['markdown-image-viewer'],
  ['markdown-image-viewer-toolbar'],
  ['result-body-host'],
  ['skip-link'],
  ['zen-focus-mode'],
  ['resizable-overlay'],
  ['resizable-overlay-maximized'],
  ['resizable-overlay-handle'],
]

/*
 * 中文注释：生效配色只能有一个判定入口（src/colorScheme.ts）。
 *
 * 代码高亮曾经只看 prefers-color-scheme：用户在系统深色下把应用手动切成浅色时，白底正文里会嵌进一块
 * github-dark 的深色代码块。首帧主题脚本和 data-theme 覆盖做的所有努力，在这些自带配色的渲染器上全部失效。
 * useExperiencePreferences 是例外——它就是「跟随系统」这个选项本身的实现，必须直接读系统偏好。
 */
const COLOR_SCHEME_SOURCE_ALLOWLIST = new Set([
  'src/colorScheme.ts',
  'src/modules/useExperiencePreferences.ts',
  // 漫画特效层是独立的插画时间轴，不参与应用 data-theme 单源。
  'src/styles/apple-spider-verse-showcase.css',
])

/*
 * 中文注释：硬编码字号的棘轮上限。
 *
 * 设计系统已经有一套 --apple-type-* 阶梯，但历史样式里还有五百多处写死的 px 字号，它们不随视口缩放、也
 * 不受阅读字号档影响。一次性全量替换不可行：token 是 clamp 区间而字面量是定值，替换等于同时改动几百处
 * 界面的视觉尺寸，无法逐一验收。
 *
 * 所以这里用棘轮而不是一刀切：现有数量被钉住，新增会立即失败；某个文件迁移到 token 之后同步下调它的数字，
 * 数值只能降不能升。展示链路（results / markdown / typography）已经收敛完毕，markdown 剩下的那一处是
 * mermaid 时序图的 SVG 字号——它必须与 JS 侧算框宽用的 15 逐字一致，换成 clamp 会让文字溢出自己的框。
 */
const HARDCODED_TYPE_SCALE_RATCHET = {
  'apple-access-gate.css': 0,
  'apple-accessibility.css': 0,
  'apple-action-counter.css': 0,
  'apple-bazi.css': 0,
  'apple-behavior-mechanisms.css': 0,
  'apple-controls.css': 0,
  'apple-custom-fields.css': 0,
  'apple-dialogs.css': 0,
  'apple-document-import.css': 0,
  'apple-effects.css': 0,
  'apple-exam.css': 0,
  'apple-feedback-base.css': 0,
  'apple-feedback.css': 0,
  'apple-generator-source.css': 0,
  'apple-identity.css': 0,
  'apple-knowledge.css': 0,
  'apple-markdown.css': 0,
  'apple-mobile.css': 0,
  'apple-panels.css': 0,
  'apple-primitives.css': 0,
  'apple-quote-spotlight-detail.css': 0,
  'apple-reading-workspace.css': 0,
  'apple-release-center.css': 0,
  'apple-shell.css': 0,
  'apple-spider-verse-showcase.css': 0,
  'apple-sync-conflicts.css': 0,
  'apple-timer.css': 0,
  'apple-workflow-launcher.css': 0,
}

// 独立功能域单独计量；本轮仅按维护者批准更新设计实现的样式基线，其他门禁不变。
// 原文件查看器331条声明均按需载入，依据及验证见 docs/library-files.md。
const LAZY_DOMAIN_DECLARATION_BUDGETS = new Map([
  // 模拟竞争仅随工作区加载；433状态对稿后的独立样式实测见性能治理文档。
  ['src/styles/apple-competition.css', 221],
  ['src/styles/apple-competition-evolution.css', 52],
  ['src/styles/apple-competition-trend.css', 51],
  ['src/styles/apple-library-files.css', 331],
  ['src/styles/apple-generator-home.css', 170],
  ['src/styles/apple-material-category-tree.css', 65],
  ['src/styles/apple-clipboard-save.css', 303],
  ['src/styles/apple-clipboard-helper.css', 60],
  // 扩展安装仅随安装弹窗/全屏模块加载；控制面板与标记共用全屏样式，不属于首屏域。
  ['src/styles/apple-browser-extension-install.css', 11],
  ['src/styles/apple-preview-extension.css', 65],
])
// 剪贴板是独立按需窗口，体积单独锁定；旧设计系统与首屏预算保持原值，依据见 docs/clipboard-save.md。
const LAZY_DOMAIN_GZIP_BUDGETS = new Map([
  ['src/styles/apple-competition.css', 2156],
  ['src/styles/apple-competition-evolution.css', 677],
  ['src/styles/apple-competition-trend.css', 745],
  ['src/styles/apple-clipboard-save.css', 2000],
  // 生成首页及逐层生成弹层样式仅随生成工作区按需加载，单独约束体积。
  ['src/styles/apple-generator-home.css', 1600],
  // 分类栏样式仅由素材库和生成工作区按需引入，单独约束 gzip 体积。
  ['src/styles/apple-material-category-tree.css', 1000],
  // 可选设备管理与原文下载共用独立懒加载域，当前压缩约 0.5 KiB，详见助手文档。
  ['src/styles/apple-clipboard-helper.css', 800],
  // 按既有按需导入拓扑登记并锁定实测值，不提高全局预算；依据见浏览器扩展文档。
  ['src/styles/apple-browser-extension-install.css', 210],
  ['src/styles/apple-preview-extension.css', 892],
])

const STYLE_SYSTEM_BUDGET = {
  // 中文注释：预算按声明数与字节计量，两者都不受压缩格式影响。早先按物理行计量会把压缩成单行的
  // 样式表算作一行，等于奖励不可读的压缩、惩罚格式化良好的样式，无法反映设计系统的真实成本。
  // 中文注释：2026-10-28 经维护者确认按433状态整合后的样式实测校准，依据见性能治理文档；后续不自动放宽。
  maxDeclarations: 24_185,
  // 体量按产物的 gzip 字节计，不按源码字节：源码口径会惩罚令牌化——把 10px 写成
  // var(--apple-space-2-5) 是更好的代码，字节却多了三倍，而重复出现的变量名压缩后几乎不占体积。
  // 2026-11-16 经维护者确认，按本次样式实测 148,676 字节校准；其余样式预算不变。
  maxGzipBytes: 148_800,
  // 收编完成后 tokens 之外只剩两类：照片合成用的渐变色标（effects.css，每个色标都是一次配方里的
  // 一个位置，做不成档位），以及蜘蛛侠插画的墨色（那是画，不是界面）。alpha 由运行时变量给出的
  // 颜色不计数——全屏材质不透明度是用户可调项，只能现算，见 scanCssFileGovernance。
  maxRawColorsOutsideTokens: 40,
}
/** 声明即一条 `属性: 值`，压缩与展开写法计数一致，因此可以作为设计系统体量的稳定口径。 */
const CSS_DECLARATION_PATTERN = /[-\w]+\s*:\s*[^;{}]+[;}]/g

const violations = []
let appleStyleDeclarations = 0
const appleStyleMinified = []
let rawAppleStyleColors = 0

function listFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    const stat = statSync(path)
    if (stat.isDirectory()) return listFiles(path)
    return [path]
  })
}

function lineNumberAt(source, index) {
  let line = 1
  for (let offset = 0; offset < index; offset += 1) {
    if (source.charCodeAt(offset) === 10) line += 1
  }
  return line
}

function addViolation(kind, file, line, detail) {
  violations.push({ kind, file, line, detail })
}

function relativePath(file) {
  return relative(ROOT, file).replaceAll('\\', '/')
}

function isPrimitiveFile(file) {
  return relative(SRC_ROOT, file).split('/')[0] === 'ui'
}

function extractStringLiterals(source) {
  const literals = []
  const pattern = /(['"`])((?:\\.|(?!\1)[\s\S])*)\1/g
  let match
  while ((match = pattern.exec(source))) {
    literals.push({ index: match.index, value: match[2] })
  }
  return literals
}

function scanLegacyClassTokens(file, source) {
  const classNamePattern = /className\s*=\s*(?:"([^"]*)"|'([^']*)'|{([^}]+)})/gs
  let classNameMatch

  while ((classNameMatch = classNamePattern.exec(source))) {
    const directValue = classNameMatch[1] ?? classNameMatch[2]
    const candidates = directValue !== undefined
      ? [{ index: classNameMatch.index, value: directValue }]
      : extractStringLiterals(classNameMatch[3] ?? '').map((literal) => ({
          index: classNameMatch.index + literal.index,
          value: literal.value,
        }))

    for (const literal of candidates) {
      const tokens = literal.value.split(/\s+/).filter(Boolean)
      const forbidden = tokens.filter((token) => LEGACY_CLASS_TOKENS.has(token))
      if (forbidden.length) {
        addViolation('legacy-class', file, lineNumberAt(source, literal.index), `uses ${forbidden.join(', ')}`)
      }
    }
  }
}

function scanRawControls(file, source) {
  if (isPrimitiveFile(join(ROOT, file)) || !/<(?:button|input|select|textarea)\b/.test(source)) return
  // JSX 节点才是界面控件；测试里的 HTML 字符串、正则与注释不能被当成裸控件。
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sourceFile)
      if (/^(button|input|select|textarea)$/.test(tag)) {
        addViolation('raw-control', file, lineNumberAt(source, node.getStart(sourceFile)), `uses <${tag}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
}

function scanBusinessVisualHardcoding(file, source) {
  if (isPrimitiveFile(join(ROOT, file)) || VISUAL_ALGORITHM_FILES.has(file)) return
  const rules = [
    ['hardcoded-color', /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g],
    ['hardcoded-radius', /\bborderRadius\s*:\s*(?:['"]?\d|`?\d)/g],
    ['hardcoded-control-size', /\b(?:height|minHeight)\s*:\s*['"]?(?:3[0-9]|4[0-9]|5[0-9])px?\b/g],
    ['hardcoded-shadow', /\bboxShadow\s*:\s*['"`]/g],
  ]

  for (const [kind, pattern] of rules) {
    let match
    while ((match = pattern.exec(source))) {
      addViolation(kind, file, lineNumberAt(source, match.index), match[0])
    }
  }
}

function scanCoreProductCopy(file, source) {
  if (!CORE_PRODUCT_COPY_FILES.has(file)) return
  for (const pattern of ['暂无', '未知来源']) {
    const index = source.indexOf(pattern)
    if (index >= 0) {
      addViolation('product-copy', file, lineNumberAt(source, index), `replace mechanical copy "${pattern}" with a contextual state and next step`)
    }
  }
}

function scanMaterialLadder(file, source) {
  // A literal blur() in backdrop-filter is how the ladder rotted last time: every new glass surface
  // picked its own radius, so 48 surfaces ended up with 8 blur radii and 15 saturations that no one
  // could tune together. Blur driven by a runtime custom property stays allowed — the fullscreen
  // material is user-configurable by design — and so does the @supports feature test.
  if (!file.startsWith('src/styles/')) return
  const lines = source.split('\n')
  lines.forEach((line, index) => {
    if (line.includes('@supports')) return
    for (const match of line.matchAll(/backdrop-filter:\s*([^;}!]+)/g)) {
      if (!/blur\(\s*[\d.]/.test(match[1])) continue
      addViolation('material-ladder', file, index + 1, `backdrop-filter must use var(--apple-material-*) instead of the literal ${match[1].trim()}`)
    }
  })
}

function scanColorSchemeSingleSource(file, source) {
  if (COLOR_SCHEME_SOURCE_ALLOWLIST.has(file)) return
  const match = /prefers-color-scheme/.exec(source)
  if (!match) return
  addViolation(
    'color-scheme-source',
    file,
    lineNumberAt(source, match.index),
    '生效配色只能通过 src/colorScheme.ts 判定：直接读 prefers-color-scheme 会漏掉 data-theme 的手动覆盖，' +
    '用户在系统深色下把应用切成浅色时，这里会和界面其余部分对不上。',
  )
}

/**
 * 中文注释：沉浸色板不进 light-dark()，浅色照片上的全屏浮层也必须是深的。
 * 把它写进只看系统偏好的 @media (prefers-color-scheme: dark)，用户在系统深色下把应用切成浅色时，
 * 浅色字会压在永远深色的面上——素材详情预览曾经整卡发黑，就是这条路径。
 * 普通卡片用 --apple-surface-solid；沉浸色只留给 .result-fullscreen、看图等真正的沉浸层。
 */
function scanImmersiveTokensInSystemDarkQuery(file, source) {
  if (!file.startsWith('src/styles/')) return
  const header = '@media (prefers-color-scheme: dark)'
  let searchFrom = 0
  while (true) {
    const start = source.indexOf(header, searchFrom)
    if (start < 0) return
    const bodyStart = source.indexOf('{', start)
    if (bodyStart < 0) return
    let depth = 0
    let end = -1
    for (let cursor = bodyStart; cursor < source.length; cursor += 1) {
      if (source[cursor] === '{') depth += 1
      else if (source[cursor] === '}' && --depth === 0) {
        end = cursor
        break
      }
    }
    if (end < 0) return
    const match = /--(?:apple|semantic)-immersive-[\w-]*/.exec(source.slice(bodyStart, end + 1))
    if (match) {
      addViolation(
        'immersive-system-dark',
        file,
        lineNumberAt(source, start),
        `${match[0]} 不能写进只看系统偏好的 @media (prefers-color-scheme: dark)。` +
        '沉浸色板不随 color-scheme 变浅，系统深色 + 应用浅色时会黑底深字。',
      )
    }
    searchFrom = end + 1
  }
}

/**
 * 中文注释：正文字号与行距只能有一个来源。
 *
 * `.display-markdown` 结尾的选择器不得自己设 font-size / line-height——正文排版由 apple-typography 的
 * 阅读变量统一给出。曾经卡片档、连续阅读档、素材预览各写一套，其中卡片那份还因为样式表加载顺序而从未生效：
 * 改一处得到两种结果，删一处什么都不变。需要更小或更紧的场景请覆盖 --apple-reader-font-scale 与
 * --apple-reader-leading，这样用户选的阅读档位仍然叠加有效。
 */
function scanReadingTypographySingleSource(file, source) {
  if (file === 'src/styles/apple-typography.css') return
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const match of withoutComments.matchAll(/([^{}]*\.display-markdown)\s*\{([^{}]*)\}/g)) {
    const declarations = match[2] ?? ''
    const offending = /(?:^|;)\s*(font-size|line-height)\s*:/.exec(declarations)
    if (!offending) continue
    addViolation(
      'reading-typography-source',
      file,
      lineNumberAt(source, source.indexOf(match[0])),
      `${match[1].trim().split('\n').pop()} 自己设了 ${offending[1]}；正文排版的唯一来源是 apple-typography 的` +
      '阅读变量。需要更小或更紧时覆盖 --apple-reader-font-scale / --apple-reader-leading。',
    )
  }
}

/** 中文注释：正文链接必须用 --apple-link。accent 兼作按钮底色，深色档压在卡片面上只有 4.14:1，达不到 AA。 */
function scanBodyLinkColor(file, source) {
  // 打印样式例外：纸上没有深浅色，链接本就该是黑的。
  if (file === 'src/styles/apple-print.css') return
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const match of withoutComments.matchAll(/([^{}]*\.display-markdown a(?:\[[^\]]*\])?)\s*\{([^{}]*)\}/g)) {
    const color = /(?:^|;)\s*color\s*:\s*([^;]+)/.exec(match[2] ?? '')
    if (!color || color[1].includes('var(--apple-link)')) continue
    addViolation(
      'body-link-contrast',
      file,
      lineNumberAt(source, source.indexOf(match[0])),
      `正文链接的 color 是 ${color[1].trim()}；必须用 var(--apple-link)。accent 还要兼作按钮底色，` +
      '它的深色档压在卡片面上只有 4.14:1，达不到 WCAG AA 的 4.5:1。',
    )
  }
}

function scanHardcodedTypeScale(file, source) {
  const name = file.replace('src/styles/', '')
  const actual = (source.match(/font-size:\s*[0-9.]+px/g) ?? []).length
  const allowed = HARDCODED_TYPE_SCALE_RATCHET[name] ?? 0
  if (actual <= allowed) return
  addViolation(
    'type-scale-ratchet',
    file,
    1,
    `写死的 px 字号有 ${actual} 处，棘轮上限是 ${allowed}。新样式请使用 --apple-type-* 阶梯；` +
    '确有必须固定像素的理由（例如需与 JS 侧的布局测量逐字一致）时，在该行注明原因并上调棘轮。',
  )
}

function scanPressFeedbackScale(file, source) {
  // 按压反馈的手感必须全站一致：审查时实测 :active 用了 0.96/0.975/0.98/0.985/0.99/0.995
  // 六种缩放，同一次点击在不同控件上的力度不同，而这种差异只有并排对比才看得出来，
  // 所以没人会主动发现。缩放幅度只能由 --apple-active-scale 决定。
  if (!file.startsWith('src/styles/')) return
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!match[1].includes(':active')) continue
    const scale = /transform:[^;]*?\bscale\(\s*[\d.]/.exec(match[2])
    if (!scale) continue
    addViolation('press-feedback', file, lineNumberAt(source, match.index + match[1].length + scale.index), 'press feedback must scale via var(--apple-active-scale)')
  }
}

// prefers-reduced-motion 的总闸：那 1ms 不是一档时长，而是「几乎立即结束」的关闭手段，
// 给它建 token 反而会让人以为可以拿来做动效。
const MOTION_LITERAL_EXEMPT_FILES = new Set(['src/styles/apple-accessibility.css'])

function scanMotionLiterals(file, source) {
  // 时长与曲线一旦按面写，全站节奏就散了：审查时实测 transition 里出现过 50/150/160/180/200/
  // 240/420/520ms 八种时长，同一个 hover 在相邻两块面板上快慢不同。档位只能来自
  // --apple-motion-* 与 --apple-ease / --apple-spring-*，改一处才能改全站。
  // 只管 transition：keyframes 的 animation 时长常与关键帧节奏绑定，不该被拉平成 UI 档位。
  if (!file.startsWith('src/styles/') || MOTION_LITERAL_EXEMPT_FILES.has(file)) return
  for (const match of source.matchAll(/transition(?:-duration|-timing-function)?\s*:\s*([^;}!]+)/g)) {
    // 先摘掉 var(...)，否则 var(--apple-ease) 里的 ease、var(--apple-motion-fast) 里的数字都会误报。
    const literal = match[1].replace(/var\([^)]*\)/g, '')
    const offender = /[\d.]+m?s|cubic-bezier|linear\(|\b(?:ease|ease-in|ease-out|ease-in-out|steps)\b/.exec(literal)
    if (!offender) continue
    addViolation('motion-literal', file, lineNumberAt(source, match.index), `transition must read a motion token instead of the literal ${offender[0]}`)
  }
}

// 这些属性的过渡每帧都要重排：进度条动 width，父级就得重新布局所有子节点；动 top/left 还会
// 绕开合成层。尺寸与位移统一走 transform（配 transform-origin），显隐走 opacity。
const LAYOUT_TRANSITION_PROPERTIES = new Set([
  'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'margin-inline', 'margin-block',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'padding-inline', 'padding-block',
  'top', 'right', 'bottom', 'left', 'inset', 'gap', 'flex-basis', 'font-size', 'line-height', 'border-width',
])

function scanLayoutTransitions(file, source) {
  if (!file.startsWith('src/styles/')) return
  for (const match of source.matchAll(/transition(?:-property)?\s*:\s*([^;}!]+)/g)) {
    for (const part of match[1].replace(/var\([^)]*\)/g, ' ').split(',')) {
      const property = part.trim().split(/\s+/)[0]
      if (!LAYOUT_TRANSITION_PROPERTIES.has(property)) continue
      addViolation('layout-transition', file, lineNumberAt(source, match.index), `animate transform/opacity instead of ${property}, which relayouts every frame`)
    }
  }
}

const SPACING_PROPERTY = /^(?:margin|padding)(?:-(?:top|right|bottom|left|inline|block|inline-start|inline-end|block-start|block-end))?$|^(?:gap|row-gap|column-gap|top|right|bottom|left|inset)$/

function scanSpacingScale(file, source) {
  // 间距是全站最大的一笔双轨债：审查时实测 2,431 处裸 px，只有 104 处读了 token。后果是没有节奏——
  // 同一类卡片在两个模块里内边距差 2px，谁都不会为此提 issue，但堆在一屏里就是「不够精致」的来源。
  // 允许的例外只有两类：一是 env() / vw / vh / % / em 这些不属于阶梯的相对量；二是提到具名局部变量
  // 上的一次性版面尺寸（给系统窗口按钮、绝对定位标签让位），那类值由外物决定，不该硬塞进阶梯。
  if (!file.startsWith('src/styles/')) return
  for (const match of source.matchAll(/([-a-z]+)\s*:\s*([^;{}!]+)/g)) {
    if (!SPACING_PROPERTY.test(match[1])) continue
    // env() 的兜底值写成 0px 是规范要求（不带单位的 0 在部分实现里被拒），不算债务；
    // var(--token, 12px) 的兜底同理——令牌仍是真相源，字面量只在令牌尚未加载时兜住首屏。
    const value = match[2]
      .replace(/env\([^)]*\)/g, 'env()')
      .replace(/var\(\s*--[\w-]+\s*,[^()]*(?:\([^()]*\)[^()]*)*\)/g, 'var()')
    const offender = /(?<![\w.-])(\d*\.?\d+)px/.exec(value)
    if (!offender || Number(offender[1]) === 0) continue
    addViolation('spacing-scale', file, lineNumberAt(source, match.index), `${match[1]} must read a var(--apple-space-*) step instead of ${offender[0]}`)
  }
}

// 首屏关键样式表随门禁组件一起进初始包，完整令牌要等 AuthenticatedApp 懒加载才到位。
// 这类文件里的 var() 一律要写兜底，否则首屏会在令牌到位前塌成裸样式——审查时就踩过这一脚。
const BOOT_CRITICAL_STYLES = new Set(['src/styles/apple-access-gate.css'])

function scanBootCriticalFallbacks(file, source) {
  if (!BOOT_CRITICAL_STYLES.has(file)) return
  for (const match of source.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g)) {
    if (match[2] === ',') continue
    addViolation('boot-fallback', file, lineNumberAt(source, match.index), `${match[1]} must carry a literal fallback: boot styles load before the token sheet`)
  }
}

function scanRadiusScale(file, source) {
  // 圆角同理：审查时实测 73 处字面量，2 / 3 / 5 / 6 / 8 / 9 / 10 / 11 / 12px 九种值混用，相邻两块
  // 卡片的转角差 1px。允许 50%（正圆）与 calc(...var(...)) —— 后者是同心圆角的正确写法：
  // 内圆角 = 外圆角 − 内边距，外层一改内层跟着走，不该拆成固定档位。
  if (!file.startsWith('src/styles/') || file === 'src/styles/apple-tokens.css') return
  for (const match of source.matchAll(/((?:border-[a-z-]*)?radius)\s*:\s*([^;{}!]+)/g)) {
    if (match[1].startsWith('--')) continue
    const value = match[2]
    if (/var\(/.test(value)) continue
    const offender = /(?<![\w.-])(\d*\.?\d+)px/.exec(value)
    if (!offender) continue
    addViolation('radius-scale', file, lineNumberAt(source, match.index), `${match[1]} must read a var(--apple-radius-*) step instead of ${offender[0]}`)
  }
}

function scanLeadingScale(file, source) {
  if (!file.startsWith('src/styles/') || file === 'src/styles/apple-tokens.css') return
  for (const match of source.matchAll(/line-height\s*:\s*([^;}!]+)/g)) {
    const value = match[1].trim()
    if (/var\(/.test(value)) continue
    if (/^(?:0|1|normal|inherit|unset|revert)$/.test(value)) continue
    if (/calc\(\s*var\(/.test(value)) continue
    addViolation('leading-scale', file, lineNumberAt(source, match.index), `line-height must read a var(--apple-leading-*) step instead of ${value}`)
  }
}

function scanWeightScale(file, source) {
  if (!file.startsWith('src/styles/') || file === 'src/styles/apple-tokens.css') return
  // @font-face 的 weight 描述字体文件覆盖的字重范围，不是界面字重；描述符不能读取 CSS 变量。
  const fontFaces = [...source.matchAll(/@font-face\s*\{[^}]*\}/gi)]
  for (const match of source.matchAll(/font-weight\s*:\s*([^;}!]+)/g)) {
    if (fontFaces.some((face) => match.index >= face.index && match.index < face.index + face[0].length)) continue
    const value = match[1].trim()
    if (/var\(--apple-weight-/.test(value)) continue
    if (/^(?:inherit|unset|revert|normal|bolder|lighter)$/.test(value)) continue
    addViolation('weight-scale', file, lineNumberAt(source, match.index), `font-weight must read a var(--apple-weight-*) step instead of ${value}`)
  }
}

function scanTypeScale(file, source) {
  // 字号双轨是最难自查的一类不一致：审查时实测 44 种字面量字号共 565 处，其中 12px 与 11px 各占
  // 200 上下，同一层级的说明文字在相邻两块面板上差 1px——单看每块面都对，并排才看得出来。
  // 而且写死 px 会绕过 --apple-type-adjustment，用户在设置里放大文字对这些地方完全无效。
  // em / % / inherit 不算违规：markdown 正文刻意按自身字号成比例缩放，跟着阅读档位一起变。
  if (!file.startsWith('src/styles/')) return
  for (const match of source.matchAll(/font-size\s*:\s*([^;}!]+)/g)) {
    const value = match[1].trim()
    if (/var\(--apple-type-/.test(value)) continue
    // PDF.js 按页坐标定位透明文字，产品字号阶梯会使可选文字和页面画布错位。只允许该精确公式。
    if (file === 'src/styles/apple-library-files.css' && value === 'calc(var(--text-scale-factor) * var(--font-height))') continue
    if (/^(?:inherit|unset|revert|[\d.]+(?:em|%))$/.test(value)) continue
    addViolation('type-scale', file, lineNumberAt(source, match.index), `font-size must read a var(--apple-type-*) level instead of ${value}`)
  }
}

function scanCssFileGovernance(file, source) {
  if (!file.startsWith('src/styles/') && CSS_EXTENSIONS.has(extname(file)) && !ALLOWED_NON_APPLE_CSS.has(file)) {
    addViolation('css-location', file, 1, 'new UI CSS must live in src/styles/apple-*.css')
  }
  if (file.startsWith('src/styles/') && !/^src\/styles\/apple-[a-z0-9-]+\.css$/.test(file)) {
    addViolation('css-location', file, 1, 'style system files must be named apple-*.css')
  }
  if (file !== 'src/styles/apple-tokens.css') {
    const localTokenPattern = /(--apple-[\w-]+)\s*:/g
    let match
    while ((match = localTokenPattern.exec(source))) {
      // --apple-reader-* 是设计上就要被场景覆盖的阅读档位（字号缩放、行距、行宽）：小预览调紧一档、
      // 阅读器调松一档，都是覆盖取值而不是新定义 token。默认值仍然只在 apple-tokens.css 里给。
      if (match[1].startsWith('--apple-reader-')) continue
      addViolation('token-source', file, lineNumberAt(source, match.index), 'apple tokens may only be defined in apple-tokens.css')
    }
  }
  scanMaterialLadder(file, source)
  scanPressFeedbackScale(file, source)
  scanSpacingScale(file, source)
  scanRadiusScale(file, source)
  scanTypeScale(file, source)
  scanLeadingScale(file, source)
  scanWeightScale(file, source)
  scanBootCriticalFallbacks(file, source)
  scanMotionLiterals(file, source)
  scanLayoutTransitions(file, source)
  scanHardcodedTypeScale(file, source)
  scanReadingTypographySingleSource(file, source)
  scanBodyLinkColor(file, source)
  scanImmersiveTokensInSystemDarkQuery(file, source)
  // 门禁样式在认证前独立加载，不进入 apple-system.css；它由首屏兜底规则单独约束，不能挤占主设计系统预算。
  if (file.startsWith('src/styles/apple-') && !BOOT_CRITICAL_STYLES.has(file)) {
    const declarations = (source.match(CSS_DECLARATION_PATTERN) ?? []).length
    const domainBudget = LAZY_DOMAIN_DECLARATION_BUDGETS.get(file)
    if (domainBudget === undefined) appleStyleDeclarations += declarations
    else if (declarations > domainBudget) addViolation('style-budget', file, 1, `lazy domain declares ${declarations} properties; maximum is ${domainBudget}`)
    // 逐文件压缩、拼起来再 gzip，与 vite 产出的单张样式表口径一致。
    const minified = transform({ filename: file, code: Buffer.from(source), minify: true }).code
    const gzipBudget = LAZY_DOMAIN_GZIP_BUDGETS.get(file)
    if (gzipBudget === undefined) appleStyleMinified.push(minified)
    else if (gzipSync(minified).length > gzipBudget) addViolation('style-budget', file, 1, `lazy domain gzip exceeds ${gzipBudget} bytes`)
    if (file !== 'src/styles/apple-tokens.css') {
      // alpha 由运行时变量给出的颜色不算债务：全屏材质的不透明度是用户可调项，只能在用到的地方
      // 现算，做不成静态 token。其余字面量都要收进色板。
      const withoutRuntimeAlpha = source.replace(/rgba?\([^)]*var\([^)]*\)[^)]*\)/g, '')
      rawAppleStyleColors += (withoutRuntimeAlpha.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).length
    }
  }
}

function scanCssImports(file, source) {
  const pattern = /import\s+['"]([^'"]+\.css)['"]/g
  let match
  while ((match = pattern.exec(source))) {
    const importPath = match[1]
    const allowedForFile = ALLOWED_CSS_IMPORTS.get(file)
    if (!allowedForFile?.has(importPath)) {
      addViolation('css-import', file, lineNumberAt(source, match.index), `unexpected CSS import ${importPath}`)
    }
  }
}

function scanAppleSystemImports() {
  const source = readFileSync(join(ROOT, 'src/styles/apple-system.css'), 'utf8')
  const imports = [...source.matchAll(/@import\s+['"]([^'"]+)['"]/g)].map((match) => match[1])
  for (const importPath of imports) {
    if (!/^\.\/apple-[a-z0-9-]+\.css$/.test(importPath)) {
      addViolation('css-import', 'src/styles/apple-system.css', 1, `apple-system may only import apple-*.css, found ${importPath}`)
    }
  }
  if (!imports.includes('./apple-tokens.css')) {
    addViolation('css-import', 'src/styles/apple-system.css', 1, 'apple-tokens.css must be the first design-system import')
  }
  if (imports[0] !== './apple-tokens.css') {
    addViolation('css-import', 'src/styles/apple-system.css', 1, 'apple-tokens.css must be imported first')
  }
}

function scanPrimitiveInventory() {
  for (const name of REQUIRED_PRIMITIVES) {
    const file = join(ROOT, `src/ui/${name}.tsx`)
    try {
      statSync(file)
    } catch {
      addViolation('primitive-missing', `src/ui/${name}.tsx`, 1, `${name} is required by governance`)
    }
  }
}

for (const absolute of listFiles(SRC_ROOT)) {
  const file = relativePath(absolute)
  const extension = extname(file)
  const source = readFileSync(absolute, 'utf8')

  if (SCANNED_EXTENSIONS.has(extension)) {
    scanLegacyClassTokens(file, source)
    scanRawControls(file, source)
    scanBusinessVisualHardcoding(file, source)
    scanCoreProductCopy(file, source)
    scanCssImports(file, source)
    scanColorSchemeSingleSource(file, source)
  }

  if (CSS_EXTENSIONS.has(extension)) {
    scanCssFileGovernance(file, source)
    if (file !== 'src/styles/apple-tokens.css') scanColorSchemeSingleSource(file, source)
  }
}

if (appleStyleDeclarations > STYLE_SYSTEM_BUDGET.maxDeclarations) {
  addViolation('style-budget', 'src/styles/apple-system.css', 1, `apple styles declare ${appleStyleDeclarations} properties; maximum is ${STYLE_SYSTEM_BUDGET.maxDeclarations}`)
}
const appleStyleGzipBytes = gzipSync(Buffer.concat(appleStyleMinified)).length
if (appleStyleGzipBytes > STYLE_SYSTEM_BUDGET.maxGzipBytes) {
  addViolation('style-budget', 'src/styles/apple-system.css', 1, `apple styles gzip to ${appleStyleGzipBytes} bytes; maximum is ${STYLE_SYSTEM_BUDGET.maxGzipBytes}`)
}
if (rawAppleStyleColors > STYLE_SYSTEM_BUDGET.maxRawColorsOutsideTokens) {
  addViolation('style-budget', 'src/styles/apple-tokens.css', 1, `raw colors outside tokens total ${rawAppleStyleColors}; maximum is ${STYLE_SYSTEM_BUDGET.maxRawColorsOutsideTokens}`)
}

function scanStylesheetWiring() {
  // Enforce the documented contract by construction: every apple-*.css is EITHER aggregated by
  // apple-system.css OR imported by an approved lazy module — never both (double load), never orphaned.
  const lazySplitStylesheets = new Set()
  for (const [file, importSet] of ALLOWED_CSS_IMPORTS) {
    const source = readFileSync(join(ROOT, file), 'utf8')
    const importedStylesheets = new Set(
      [...source.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((match) => match[1]),
    )
    for (const importPath of importSet) {
      if (!importedStylesheets.has(importPath)) continue
      const base = importPath.split('/').pop() ?? ''
      if (/^apple-[a-z0-9-]+\.css$/.test(base) && base !== 'apple-system.css') {
        lazySplitStylesheets.add(base)
      }
    }
  }

  const aggregatorSource = readFileSync(join(ROOT, 'src/styles/apple-system.css'), 'utf8')
  const aggregated = new Set(
    [...aggregatorSource.matchAll(/@import\s+['"]\.\/(apple-[a-z0-9-]+\.css)['"]/g)].map((match) => match[1]),
  )

  const onDisk = readdirSync(join(ROOT, 'src/styles'))
    .filter((name) => /^apple-[a-z0-9-]+\.css$/.test(name) && name !== 'apple-system.css')

  for (const name of onDisk) {
    const inAggregator = aggregated.has(name)
    const isLazySplit = lazySplitStylesheets.has(name)
    if (inAggregator && isLazySplit) {
      addViolation('stylesheet-wiring', `src/styles/${name}`, 1, 'lazy-split stylesheet must not also be aggregated by apple-system.css (double load)')
    }
    if (!inAggregator && !isLazySplit) {
      addViolation('stylesheet-wiring', `src/styles/${name}`, 1, 'orphan stylesheet: not aggregated by apple-system.css and not a whitelisted lazy split')
    }
  }

  for (const name of lazySplitStylesheets) {
    if (!onDisk.includes(name)) {
      addViolation('stylesheet-wiring', `src/styles/${name}`, 1, 'whitelisted lazy split missing on disk (stale ALLOWED_CSS_IMPORTS)')
    }
  }
}

function readRegisteredDialogSelectors() {
  const source = readFileSync(join(ROOT, 'src/modules/dialogA11y.ts'), 'utf8')
  const sourceFile = ts.createSourceFile('src/modules/dialogA11y.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const selectors = []
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(sourceFile) === 'DEFAULT_DIALOG_ROOT_SELECTORS' && ts.isArrayLiteralExpression(node.initializer)) {
      for (const element of node.initializer.elements) {
        if (ts.isStringLiteral(element) && element.text.startsWith('.')) selectors.push(element.text.slice(1))
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return new Set(selectors)
}

// Modals whose root class is supplied by the caller (not a literal in the modal's own file).
// The mapped class must itself be registered; verified at the call site before adding an entry.
const EXTERNALIZED_DIALOG_ROOTS = new Map([
  // ResultFullscreenDialog receives the result-fullscreen class from useBackgroundLibrary via systemDialogsPresenter.
  ['src/modules/resultFullscreenDialog.tsx', 'result-fullscreen'],
])

function isAriaModalTrue(attribute, sourceFile) {
  if (!ts.isJsxAttribute(attribute) || attribute.name.getText(sourceFile) !== 'aria-modal') return false
  const init = attribute.initializer
  if (!init) return false
  if (ts.isStringLiteral(init)) return init.text === 'true'
  if (ts.isJsxExpression(init) && init.expression) {
    if (init.expression.kind === ts.SyntaxKind.TrueKeyword) return true
    if (init.expression.kind === ts.SyntaxKind.FalseKeyword) return false
    // 窄屏让出底栏时写成 aria-modal={!leaveWorkspaceChrome}，桌面仍是 modal，选择器不能当过期清掉。
    if (ts.isPrefixUnaryExpression(init.expression) && init.expression.operator === ts.SyntaxKind.ExclamationToken) {
      return true
    }
  }
  return false
}

function collectJsxTagClassTokens(openingElement) {
  const tokens = new Set()
  const visit = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      for (const token of node.text.split(/\s+/)) if (token) tokens.add(token)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(openingElement, visit)
  return tokens
}

function scanDialogA11yCoverage() {
  // useDialogA11y() locates a modal root ONLY via DEFAULT_DIALOG_ROOT_SELECTORS. A modal (aria-modal="true")
  // whose overlay carries no registered class silently loses focus trap / inert / Escape. Enforce coverage by
  // construction so it can never regress unnoticed; the registered set is read straight from dialogA11y.ts.
  const registered = readRegisteredDialogSelectors()
  const dialogA11ySource = readFileSync(join(ROOT, 'src/modules/dialogA11y.ts'), 'utf8')
  const dataDialogRootRegistered = dialogA11ySource.includes("'[data-dialog-root]'")
  const seen = new Set(EXTERNALIZED_DIALOG_ROOTS.values())
  for (const externalClass of EXTERNALIZED_DIALOG_ROOTS.values()) {
    if (!registered.has(externalClass)) {
      addViolation('dialog-a11y-coverage', 'src/modules/dialogA11y.ts', 1, `externalized dialog root .${externalClass} is not registered in DEFAULT_DIALOG_ROOT_SELECTORS`)
    }
  }
  for (const absolute of listFiles(SRC_ROOT)) {
    const file = relativePath(absolute)
    if (extname(file) !== '.tsx') continue
    const source = readFileSync(absolute, 'utf8')
    if (!source.includes('aria-modal')) continue
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    const externalized = EXTERNALIZED_DIALOG_ROOTS.has(file)
    const visit = (node) => {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          node.attributes.properties.some((attribute) => isAriaModalTrue(attribute, sourceFile))) {
        if (!externalized) {
          const hasDataDialogRoot = node.attributes.properties.some((attribute) =>
            ts.isJsxAttribute(attribute) && attribute.name.getText(sourceFile) === 'data-dialog-root')
          const matched = [...collectJsxTagClassTokens(node)].filter((token) => registered.has(token))
          if ((!hasDataDialogRoot || !dataDialogRootRegistered) && matched.length === 0) {
            addViolation('dialog-a11y-coverage', file, lineNumberAt(source, node.getStart(sourceFile)), 'modal (aria-modal="true") has no overlay class registered in DEFAULT_DIALOG_ROOT_SELECTORS; focus trap will not apply')
          }
          for (const token of matched) seen.add(token)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
  for (const selector of registered) {
    if (!seen.has(selector)) {
      addViolation('dialog-a11y-coverage', 'src/modules/dialogA11y.ts', 1, `registered dialog selector .${selector} matches no modal; remove the stale entry or restore its dialog`)
    }
  }
}

function scanDisplayContractClasses() {
  // 注释里出现的类名不算定义——否则「这段样式已废弃」的说明反而会让检查以为规则还在。
  const styleSource = listFiles(join(SRC_ROOT, 'styles'))
    .filter((absolute) => extname(absolute) === '.css')
    .map((absolute) => readFileSync(absolute, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''))
    .join('\n')
  // 测试文件不算功能引用：断言里提到类名，不代表有哪个组件真的会把它挂到 DOM 上。
  const componentSource = listFiles(SRC_ROOT)
    .filter((absolute) => SCANNED_EXTENSIONS.has(extname(absolute)) && !/\.test\.[jt]sx?$/.test(absolute))
    .map((absolute) => readFileSync(absolute, 'utf8'))
    .join('\n')

  for (const [className, componentToken = className] of DISPLAY_CONTRACT_CLASSES) {
    // 类名可能出现在选择器的任意位置，但后面必须是选择器边界，避免 .foo 命中 .foo-bar。
    const styled = new RegExp(`\\.${className}(?![\\w-])`).test(styleSource)
    const wired = componentSource.includes(componentToken)
    if (!styled) {
      addViolation('display-contract-class', 'src/styles', 1, `组件会挂上 .${className}，但没有任何样式表解释它；这个功能会静默失效。`)
    }
    if (!wired) {
      addViolation('display-contract-class', 'src/styles', 1, `样式表定义了 .${className}，但没有组件引用「${componentToken}」；这是用户走不到的死代码。`)
    }
  }
}

function scanDanglingCssVars() {
  // Every var(--x) in the design system must resolve to either a definition in some apple-*.css OR a
  // custom property injected at runtime from TS/TSX (React style-object keys / setProperty — e.g. the
  // --fullscreen-*, --background-*, --ambient-* families the background pipeline writes onto elements).
  // Anything else is a typo like var(--apple-text-primary) (should be --apple-text) that would ship as
  // a silently-broken color/spacing fallback. The runtime allowlist is DERIVED from the injection
  // sites so it stays correct without a hand-maintained list.
  const styleSources = listFiles(join(SRC_ROOT, 'styles'))
    .filter((absolute) => extname(absolute) === '.css' && /\/apple-[a-z0-9-]+\.css$/.test(relativePath(absolute)))
    .map((absolute) => ({ file: relativePath(absolute), source: readFileSync(absolute, 'utf8') }))
  const defined = new Set()
  for (const { source } of styleSources) {
    for (const match of source.matchAll(/(--[a-z0-9-]+)\s*:/g)) defined.add(match[1])
  }
  const injected = new Set()
  // 配色变量由经过校验的角色表生成，沿实际注入模块推导白名单，不能放行任意 user 前缀。
  const appearanceRuntime = readFileSync(join(SRC_ROOT, 'modules/appearanceRuntime.ts'), 'utf8')
  const appearanceRoles = appearanceRuntime.match(/export const APPEARANCE_ROLES = \[([\s\S]+?)\]/)?.[1] ?? ''
  for (const role of appearanceRoles.matchAll(/'([a-z-]+)'/g)) injected.add(`--user-appearance-${role[1]}`)
  for (const absolute of listFiles(SRC_ROOT)) {
    if (!SCANNED_EXTENSIONS.has(extname(absolute))) continue
    const source = readFileSync(absolute, 'utf8')
    for (const match of source.matchAll(/['"`](--[a-z0-9-]+)['"`]\s*:/g)) injected.add(match[1])
    for (const match of source.matchAll(/setProperty\(\s*['"`](--[a-z0-9-]+)/g)) injected.add(match[1])
  }
  for (const { file, source } of styleSources) {
    for (const match of source.matchAll(/var\(\s*(--[a-z0-9-]+)/g)) {
      const name = match[1]
      if (defined.has(name) || injected.has(name)) continue
      addViolation('css-var-dangling', file, lineNumberAt(source, match.index), `var(${name}) references an undefined custom property; define it in apple-tokens.css, inject it at runtime, or fix the typo`)
    }
  }
}

function scanDarkPaletteParity() {
  // 色板已经合并进 light-dark()，只剩阴影这类「几何 + 颜色」的复合值仍要分叉：
  // @media (prefers-color-scheme: dark) 服务跟随系统，[data-theme="dark"] 服务显式选择。
  // 两块必须逐字节一致——改了一处漏了另一处，只有在特定主题路径下才看得出来。
  const file = 'src/styles/apple-tokens.css'
  const source = readFileSync(join(ROOT, file), 'utf8')
  const bodyOf = (header) => {
    const start = source.indexOf(header)
    if (start < 0) return null
    const bodyStart = source.indexOf('{', start)
    let depth = 0
    for (let cursor = bodyStart; cursor < source.length; cursor += 1) {
      if (source[cursor] === '{') depth += 1
      else if (source[cursor] === '}' && --depth === 0) {
        // 两块缩进层级不同（一块在 @media 里），按行去掉缩进再比。
        return source.slice(bodyStart + 1, cursor).replace(/^[ \t]+|[ \t]+$/gm, '').trim()
      }
    }
    return null
  }
  const followsSystem = bodyOf(':root:not([data-theme="light"]) {')
  const explicitDark = bodyOf(':root[data-theme="dark"] {')
  if (followsSystem === null || explicitDark === null) return
  if (followsSystem !== explicitDark) {
    addViolation('dark-palette-parity', file, lineNumberAt(source, source.indexOf(':root[data-theme="dark"] {')), 'the system-dark and explicit-dark blocks have drifted apart; they must declare exactly the same overrides')
  }
}

function scanFirstPaintTheme() {
  // 首帧脚本必须内联在 index.html：任何外链脚本都要等一次网络往返，那一帧已经画完了。
  // 它读的键名无法被打包器检查，写错了不会报错、只会静默退回浅色首帧，所以在这里比对。
  const htmlFile = 'index.html'
  const html = readFileSync(join(ROOT, htmlFile), 'utf8')
  const preferencesSource = readFileSync(join(ROOT, 'src/modules/userExperience.ts'), 'utf8')
  const key = /THEME_MODE_KEY\s*=\s*'([^']+)'/.exec(preferencesSource)?.[1]
  if (!key) {
    addViolation('first-paint-theme', 'src/modules/userExperience.ts', 1, 'THEME_MODE_KEY is gone; the first-paint script has nothing to agree with')
    return
  }
  if (!html.includes(key)) {
    addViolation('first-paint-theme', htmlFile, 1, `first-paint theme script must read ${key} (the key exported as THEME_MODE_KEY)`)
  }
  if (!html.includes("setAttribute('data-theme'")) {
    addViolation('first-paint-theme', htmlFile, 1, 'first-paint theme script must set data-theme before the app boots, or dark-mode users get a light first frame')
  }
  const hashes = extractInlineScriptHashes(html)
  const defaultCsp = "script-src 'self'"
  if (/\bscript-src\b/.test(defaultCsp) && !/'unsafe-inline'/.test(defaultCsp) && !hashes.length) {
    addViolation('first-paint-theme', htmlFile, 1, 'inline first-paint script needs a sha256 token because production CSP is script-src self without unsafe-inline')
  }
}

function scanGlassFallback() {
  // 半透明底色要靠 backdrop-filter 把身后内容揉成色块才能读；模糊不生效时（旧 Firefox、关掉
  // 硬件加速、部分嵌入式 WebView），工具栏与浮层上的文字就直接压在下层文字上。上一轮 61 个玻璃面
  // 只有 1 个写了降级，而缺降级在支持模糊的机器上永远看不出来，所以必须由门禁盯。
  // 收口方式是在 apple-tokens.css 的 @supports not 块里把底色 token 换成不透明色：一处生效、
  // 不必每加一块玻璃就补一条 @supports。因此这里只要求「玻璃面读的底色 token 要么本身不透明、
  // 要么在降级块里被覆盖」。
  const tokensFile = 'src/styles/apple-tokens.css'
  const tokensSource = readFileSync(join(ROOT, tokensFile), 'utf8')
  const fallbackStart = tokensSource.search(/@supports\s+not\s*\([^{]*backdrop-filter/)
  const fallbackBlock = fallbackStart < 0 ? '' : tokensSource.slice(fallbackStart, tokensSource.indexOf('\n}\n', fallbackStart) + 1)
  const definitions = new Map()
  for (const match of tokensSource.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+)/g)) {
    if (!definitions.has(match[1])) definitions.set(match[1], match[2].trim())
  }
  // token 常是别名链（--apple-toolbar → --semantic-surface-toolbar → light-dark(rgba(...))）：
  // 要顺着链走到底才知道最终值带不带 alpha，而降级覆盖挂在链上任意一环都算生效。
  const chainOf = (name) => {
    const chain = []
    let current = name
    while (definitions.has(current) && !chain.includes(current)) {
      chain.push(current)
      const alias = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(definitions.get(current))
      if (!alias) break
      current = alias[1]
    }
    return chain
  }
  const resolve = (name) => {
    const chain = chainOf(name)
    return definitions.get(chain[chain.length - 1]) ?? ''
  }
  const isTranslucent = (value) => /rgba\(|hsla\(|transparent|color-mix|#[0-9a-fA-F]{4}\b|#[0-9a-fA-F]{8}\b/.test(value)
  for (const absolute of listFiles(join(SRC_ROOT, 'styles'))) {
    const file = relativePath(absolute)
    if (!/\/apple-[a-z0-9-]+\.css$/.test(file)) continue
    const source = readFileSync(absolute, 'utf8')
    for (const rule of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const body = rule[2]
      if (!/(?:-webkit-)?backdrop-filter\s*:\s*(?!none\b)\S/.test(body)) continue
      const background = /(?:^|[;\s])background(?:-color)?\s*:\s*var\(\s*(--[a-z0-9-]+)\s*\)\s*(?:;|$)/.exec(body)
      if (!background) continue
      const token = background[1]
      if (!definitions.has(token)) continue
      if (!isTranslucent(resolve(token))) continue
      if (chainOf(token).some((link) => fallbackBlock.includes(`${link}:`))) continue
      addViolation('glass-fallback', file, lineNumberAt(source, rule.index), `${token} is translucent and only readable behind a blur; give it an opaque value in the @supports not backdrop-filter block of apple-tokens.css`)
    }
  }
}

function scanDismissContract() {
  const dismissFile = 'src/ui/useDismissTransition.ts'
  const dismissSource = readFileSync(join(ROOT, dismissFile), 'utf8')
  if (!dismissSource.includes('animationName')) {
    addViolation(
      'dismiss-contract',
      dismissFile,
      1,
      'dismissOverlayElement must read animationName so overlays without exit keyframes close immediately instead of waiting 240ms',
    )
  }

  // 退场动画只在 JS 把 .closing 挂上去时才播放，两侧分居 CSS 与 TSX，谁都不会因为对侧缺失而报错——
  // 上一轮就是 20 个选择器全都写好了关键帧、却没有任何组件切换这个类，弹层一律瞬间消失。
  // 这里要求每个注册了退场动画的类，都能在某个 TSX 里与统一退场驱动同时出现。
  const motionFile = 'src/styles/apple-motion.css'
  const motionSource = readFileSync(join(ROOT, motionFile), 'utf8')
  const animated = new Set(
    [...motionSource.matchAll(/\.([a-z][a-z0-9-]*)\.closing\b/g)].map((match) => match[1]),
  )
  if (!animated.size) return
  const wired = new Set()
  const nativeDialogSource = readFileSync(join(SRC_ROOT, 'ui/NativeDialog.tsx'), 'utf8')
  const nativeDialogWired = /\buseDismissTransition\s*\(/.test(nativeDialogSource)
    && ['className', 'overlayClassName'].every((prop) =>
      new RegExp(`nativeClassNames\\([^)]*\\b${prop}\\b[^)]*\\bclosing\\s*&&\\s*['"]closing['"]`).test(nativeDialogSource))
  for (const absolute of listFiles(SRC_ROOT)) {
    if (extname(absolute) !== '.tsx') continue
    const source = readFileSync(absolute, 'utf8')
    // 公共组件负责退场；只接受真实导入及可关闭的调用，普通节点和同名组件不能冒充驱动。
    if (nativeDialogWired && source.includes('NativeDialog')) {
      const sourceFile = ts.createSourceFile(absolute, source, ts.ScriptTarget.Latest, true)
      const dialogBindings = new Set()
      for (const statement of sourceFile.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.importClause?.isTypeOnly) continue
        const target = join(dirname(absolute), statement.moduleSpecifier.text).replace(/\.[jt]sx?$/, '')
        if (![join(SRC_ROOT, 'ui/native'), join(SRC_ROOT, 'ui/NativeDialog')].includes(target)) continue
        const bindings = statement.importClause?.namedBindings
        if (!bindings || !ts.isNamedImports(bindings)) continue
        for (const binding of bindings.elements) {
          if (!binding.isTypeOnly && (binding.propertyName ?? binding.name).text === 'NativeDialog') dialogBindings.add(binding.name.text)
        }
      }
      const visit = (node) => {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && dialogBindings.has(node.tagName.getText(sourceFile))) {
          const attributes = node.attributes.properties.filter(ts.isJsxAttribute)
          const valueOf = (name) => {
            const init = attributes.find((attribute) => attribute.name.getText(sourceFile) === name)?.initializer
            return init && ts.isJsxExpression(init) ? init.expression : init
          }
          const onClose = valueOf('onClose')
          const behavior = valueOf('closeBehavior')
          if (onClose && !['undefined', 'null', 'false'].includes(onClose.getText(sourceFile))
            && !(behavior && ts.isStringLiteral(behavior) && behavior.text === 'navigate')) {
            for (const attribute of attributes) {
              if (!['className', 'overlayClassName'].includes(attribute.name.getText(sourceFile))) continue
              for (const token of collectJsxTagClassTokens(attribute)) if (animated.has(token)) wired.add(token)
            }
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(sourceFile)
    }
    if (!/useDismissTransition|useOverlayPresence|dismissOverlayElement/.test(source)) continue
    // 类名常由模板串拼出（`quote-manager${closing ? ' closing' : ''}`），按类名允许的字符切词才能取到。
    for (const literal of extractStringLiterals(source)) {
      for (const token of literal.value.split(/[^a-z0-9-]+/)) {
        if (animated.has(token)) wired.add(token)
      }
    }
  }
  // Escape 收口是命令式地给根节点加类，拿不到组件里的字面量，按它自己的分派表补上。
  const controllerSource = readFileSync(join(ROOT, 'src/modules/useAppDialogController.ts'), 'utf8')
  if (controllerSource.includes('dismissOverlayElement')) {
    for (const match of controllerSource.matchAll(/contains\('([a-z][a-z0-9-]*)'\)/g)) {
      if (animated.has(match[1])) wired.add(match[1])
    }
  }
  for (const className of animated) {
    if (wired.has(className)) continue
    addViolation('dismiss-contract', motionFile, lineNumberAt(motionSource, motionSource.indexOf(`.${className}.closing`)), `.${className}.closing has an exit animation but no component drives it; wire a shared dismiss driver or drop the keyframes`)
  }
}

function scanCheckboxDualTrack() {
  const field = /<NativeTextField\b[\s\S]*?\/>/g
  for (const absolute of listFiles(SRC_ROOT)) {
    if (extname(absolute) !== '.tsx') continue
    const file = relativePath(absolute)
    if (file === 'src/ui/NativeCheckbox.tsx' || file === 'src/ui/NativeSwitch.tsx') continue
    const source = readFileSync(absolute, 'utf8')
    for (const match of source.matchAll(field)) {
      if (!/type=["']checkbox["']/.test(match[0])) continue
      addViolation(
        'checkbox-dual-track',
        file,
        lineNumberAt(source, match.index ?? 0),
        'NativeTextField type="checkbox" must use NativeCheckbox (or NativeSwitch for on/off tracks)',
      )
    }
  }
}

scanAppleSystemImports()
scanStylesheetWiring()
scanDialogA11yCoverage()
scanDanglingCssVars()
scanDismissContract()
scanGlassFallback()
scanDisplayContractClasses()
scanFirstPaintTheme()
scanDarkPaletteParity()
scanPrimitiveInventory()
scanCheckboxDualTrack()

if (violations.length) {
  console.error('Native UI contract failed.')
  for (const violation of violations) {
    console.error(`- [${violation.kind}] ${violation.file}:${violation.line} ${violation.detail}`)
  }
  process.exit(1)
}

console.log('Native UI contract passed.')