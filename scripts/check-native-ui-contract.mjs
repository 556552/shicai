import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import ts from 'typescript'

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
]
const ALLOWED_NON_APPLE_CSS = new Set([
  'src/index.css',
])
const ALLOWED_CSS_IMPORTS = new Map([
  ['src/main.tsx', new Set(["./index.css"])],
  ['src/AccessGate.tsx', new Set(["./styles/apple-access-gate.css"])],
  ['src/AuthenticatedApp.tsx', new Set(["./index.css"])],
  ['src/App.tsx', new Set(["./styles/apple-system.css"])],
  // Registered lazy workspaces may load only their matching design-system stylesheet.
  ['src/modules/baziWorkspace.tsx', new Set(["../styles/apple-bazi.css"])],
  ['src/modules/examWorkspace.tsx', new Set(["../styles/apple-exam.css"])],
  ['src/modules/feedbackCenter.tsx', new Set(["../styles/apple-feedback.css"])],
  ['src/modules/generatorInspector.tsx', new Set(["../styles/apple-category-outline.css", "../styles/apple-generator-source.css"])],
  ['src/modules/knowledgeWorkspace.tsx', new Set(["../styles/apple-knowledge.css"])],
  ['src/modules/learningWorkspace.tsx', new Set(["../styles/apple-learning-source.css", "../styles/apple-learning-workspace.css"])],
  ['src/modules/materialLibraryWorkspace.tsx', new Set(["../styles/apple-category-outline.css", "../styles/apple-material-category-tree.css"])],
  ['src/modules/readingWorkspace.tsx', new Set(["../styles/apple-reading-workspace.css"])],
  ['src/modules/releaseCenterPanel.tsx', new Set(["../styles/apple-release-center.css"])],
  ['src/modules/syncConflictCenter.tsx', new Set(["../styles/apple-sync-conflicts.css"])],
  ['src/modules/TimerWidget.tsx', new Set(["../styles/apple-timer.css"])],
  ['src/modules/backgroundsWorkspacePage.tsx', new Set(["../styles/apple-effects.css"])],
  ['src/modules/FullscreenDynamicBackground.tsx', new Set(["../styles/apple-effects.css"])],
  ['src/modules/QuoteSpotlightDetail.tsx', new Set(["../styles/apple-quote-spotlight-detail.css"])],
  ['src/modules/quoteManagerDialog.tsx', new Set(["../styles/apple-quote-manager-enhancements.css"])],
  ['src/modules/spiderVerseStyleLoader.ts', new Set(["../styles/apple-spider-verse.css", "../styles/apple-spider-verse-scenes.css", "../styles/apple-spider-verse-showcase.css", "../styles/apple-spider-verse-showcase-enhanced.css", "../styles/apple-spider-verse-kiss.css", "../styles/apple-spider-verse-finale.css", "../styles/apple-spider-verse-cinematic.css"])],
  // 打印样式只在打印时有用，做成独立 chunk 由展示区域空闲预热，不常驻首屏样式表。
  ['src/modules/printStyleLoader.ts', new Set(["../styles/apple-print.css"])],
  ['src/DocumentImportDialog.tsx', new Set(["./styles/apple-document-import.css"])],
  ['src/MarkdownDisplay.tsx', new Set(["./styles/apple-markdown.css"])],
  ['src/modules/MobileWorkspaceNavigation.tsx', new Set(["../styles/apple-mobile.css"])],
])
const VISUAL_ALGORITHM_FILES = new Set([
  'src/modules/visualIdentity.ts',
  'src/modules/backgroundColorPipeline.ts',
  'src/modules/FullscreenDynamicBackground.tsx',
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
  ['display-body-clamp'],
  ['display-body-clamp-content'],
  ['display-body-clamp-toggle'],
  ['display-find-bar'],
  ['display-find-count'],
  ['display-markdown-image'],
  ['display-markdown-pending'],
  ['display-code-tools'],
  ['display-code-expand'],
  ['display-code-diff-line'],
  ['markdown-image-viewer'],
  ['markdown-image-viewer-toolbar'],
  ['result-body-host'],
  ['skip-link'],
  ['zen-focus-mode'],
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
  'apple-access-gate.css': 3,
  'apple-accessibility.css': 4,
  'apple-action-counter.css': 9,
  'apple-bazi.css': 38,
  'apple-behavior-mechanisms.css': 15,
  'apple-controls.css': 4,
  'apple-custom-fields.css': 9,
  'apple-dialogs.css': 25,
  'apple-document-import.css': 36,
  'apple-effects.css': 26,
  'apple-exam.css': 51,
  'apple-feedback-base.css': 10,
  'apple-feedback.css': 60,
  'apple-generator-source.css': 5,
  'apple-identity.css': 3,
  'apple-knowledge.css': 1,
  'apple-markdown.css': 1,
  'apple-mobile.css': 12,
  'apple-panels.css': 47,
  'apple-primitives.css': 14,
  'apple-quote-spotlight-detail.css': 5,
  'apple-reading-workspace.css': 2,
  'apple-release-center.css': 6,
  'apple-shell.css': 97,
  'apple-spider-verse-showcase.css': 6,
  'apple-sync-conflicts.css': 14,
  'apple-timer.css': 14,
  'apple-workflow-launcher.css': 12,
}

const STYLE_SYSTEM_BUDGET = {
  // 中文注释：预算按声明数与字节计量，两者都不受压缩格式影响。早先按物理行计量会把压缩成单行的
  // 样式表算作一行，等于奖励不可读的压缩、惩罚格式化良好的样式，无法反映设计系统的真实成本。
  maxDeclarations: 19_000,
  maxBytes: 840_000,
  maxRawColorsOutsideTokensAndEffects: 65,
}
/** 声明即一条 `属性: 值`，压缩与展开写法计数一致，因此可以作为设计系统体量的稳定口径。 */
const CSS_DECLARATION_PATTERN = /[-\w]+\s*:\s*[^;{}]+[;}]/g

const violations = []
let appleStyleDeclarations = 0
let appleStyleBytes = 0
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
  if (isPrimitiveFile(join(ROOT, file))) return
  const pattern = /<\/?(button|input|select|textarea)\b/g
  let match
  while ((match = pattern.exec(source))) {
    addViolation('raw-control', file, lineNumberAt(source, match.index), `uses ${match[0]}`)
  }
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
  scanMotionLiterals(file, source)
  scanLayoutTransitions(file, source)
  scanHardcodedTypeScale(file, source)
  scanReadingTypographySingleSource(file, source)
  scanBodyLinkColor(file, source)
  if (file.startsWith('src/styles/apple-')) {
    appleStyleDeclarations += (source.match(CSS_DECLARATION_PATTERN) ?? []).length
    appleStyleBytes += Buffer.byteLength(source)
    if (file !== 'src/styles/apple-tokens.css' && file !== 'src/styles/apple-effects.css') {
      rawAppleStyleColors += (source.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).length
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
  }
}

if (appleStyleDeclarations > STYLE_SYSTEM_BUDGET.maxDeclarations) {
  addViolation('style-budget', 'src/styles/apple-system.css', 1, `apple styles declare ${appleStyleDeclarations} properties; maximum is ${STYLE_SYSTEM_BUDGET.maxDeclarations}`)
}
if (appleStyleBytes > STYLE_SYSTEM_BUDGET.maxBytes) {
  addViolation('style-budget', 'src/styles/apple-system.css', 1, `apple styles total ${appleStyleBytes} bytes; maximum is ${STYLE_SYSTEM_BUDGET.maxBytes}`)
}
if (rawAppleStyleColors > STYLE_SYSTEM_BUDGET.maxRawColorsOutsideTokensAndEffects) {
  addViolation('style-budget', 'src/styles/apple-tokens.css', 1, `raw colors outside tokens/effects total ${rawAppleStyleColors}; maximum is ${STYLE_SYSTEM_BUDGET.maxRawColorsOutsideTokensAndEffects}`)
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
  if (ts.isJsxExpression(init) && init.expression) return init.expression.kind === ts.SyntaxKind.TrueKeyword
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
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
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
}

function scanDismissContract() {
  // 退场动画只在 JS 把 .closing 挂上去时才播放，两侧分居 CSS 与 TSX，谁都不会因为对侧缺失而报错——
  // 上一轮就是 20 个选择器全都写好了关键帧、却没有任何组件切换这个类，弹层一律瞬间消失。
  // 这里要求每个注册了退场动画的类，都能在某个 TSX 里与 useDismissTransition / dismissOverlayElement 同时出现。
  const motionFile = 'src/styles/apple-motion.css'
  const motionSource = readFileSync(join(ROOT, motionFile), 'utf8')
  const animated = new Set(
    [...motionSource.matchAll(/\.([a-z][a-z0-9-]*)\.closing\b/g)].map((match) => match[1]),
  )
  if (!animated.size) return
  const wired = new Set()
  for (const absolute of listFiles(SRC_ROOT)) {
    if (extname(absolute) !== '.tsx') continue
    const source = readFileSync(absolute, 'utf8')
    if (!/useDismissTransition|dismissOverlayElement/.test(source)) continue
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
    addViolation('dismiss-contract', motionFile, lineNumberAt(motionSource, motionSource.indexOf(`.${className}.closing`)), `.${className}.closing has an exit animation but no component drives it; wire useDismissTransition or drop the keyframes`)
  }
}

scanAppleSystemImports()
scanStylesheetWiring()
scanDialogA11yCoverage()
scanDanglingCssVars()
scanDismissContract()
scanDisplayContractClasses()
scanFirstPaintTheme()
scanDarkPaletteParity()
scanPrimitiveInventory()

if (violations.length) {
  console.error('Native UI contract failed.')
  for (const violation of violations) {
    console.error(`- [${violation.kind}] ${violation.file}:${violation.line} ${violation.detail}`)
  }
  process.exit(1)
}

console.log('Native UI contract passed.')
