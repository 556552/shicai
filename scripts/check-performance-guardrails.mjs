import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/*
 * 性能护栏。
 *
 * 与 check-performance-budget.mjs 的分工：那个脚本量的是构建产物的体积与请求数（结果指标），
 * 只能在 vite build 之后跑，而且只能告诉你「超了」，不会告诉你超在哪种写法上。这个脚本查的是
 * 源码里那些已经踩过、且能静态识别的具体写法（原因指标），在构建之前就能拦下。
 *
 * 每条规则都对应一次真实的性能事故，规则注释里写了当时的实测数据。新增规则前请确认它在当前
 * 代码库上零误报——会误报的规则最终会被人关掉，那比没有规则更糟。
 *
 * 确实需要例外时，用 `perf-allow <规则名>: <理由>` 标注，并把理由写清楚。目的不是把门禁绕过去，
 * 而是把一个静默的性能决定变成有据可查的决定。
 */

const ROOT = process.cwd()
const failures = []

function read(relativePath) {
  return readFileSync(join(ROOT, relativePath), 'utf8')
}

function listFiles(dir, filter, results = []) {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const relativePath = `${dir}/${entry.name}`
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      listFiles(relativePath, filter, results)
    } else if (filter(entry.name)) {
      results.push(relativePath)
    }
  }
  return results
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length
}

// ---------------------------------------------------------------------------
// 规则 1：服务端请求路径不得使用同步压缩 / 同步密钥派生
//
// 实测依据：backup-zip.mjs 曾用 deflateRawSync 压缩备份，6000 条素材的备份期间事件循环
// tick 数为 0——整个进程停摆，连健康检查与 SSE 心跳都无法响应。改 deflateRawAsync 后恢复正常。
// 同步 pbkdf2/scrypt 同理：它们的耗时是按设计参数刻意拉长的，放在请求路径上等于自我拒绝服务。
// ---------------------------------------------------------------------------
const BLOCKING_SYNC_CALL = /\b(?:deflate|deflateRaw|gzip|inflate|inflateRaw|gunzip|brotliCompress|brotliDecompress)Sync\s*\(|\b(?:pbkdf2|scrypt)Sync\s*\(/g

function checkBlockingSyncCalls() {
  for (const file of listFiles('server', (name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs'))) {
    const source = read(file)
    for (const match of source.matchAll(BLOCKING_SYNC_CALL)) {
      if (allowedAt(source, match.index, 'blocking-sync')) continue
      failures.push(
        `[blocking-sync] ${file}:${lineOf(source, match.index)} ${match[0].replace(/\s*\($/, '')}`
        + ' 会阻塞事件循环，请改用同名的异步版本（zlib 的 promisify 形式已在 backup-zip.mjs 中就绪）。',
      )
    }
  }
}

// ---------------------------------------------------------------------------
// 规则 2：@keyframes 不得插值非合成属性
//
// 实测依据：apple-effects.css 的 fullscreen-background-flow 曾逐帧插值 filter: blur(40→46px)，
// 作用面积接近全屏且 13 秒 infinite 循环，每帧都要重新绘制并栅格化。改为只插值 transform/opacity、
// 模糊固定在基础样式后，观感基本无差异而逐帧重绘消失。
//
// transform 与 opacity 由合成线程处理，其余属性会掉回 Paint 甚至 Layout。
//
// 本规则只扫 @keyframes，不扫 transition。现有 hover 上的 background / border-color
// 过渡是一次性、单元素的短动画，代价远低于逐帧无限循环；把它们改成只过渡 transform
// 会改变控件质感。若以后出现无限循环或全屏面积的非合成 transition，再单独加规则。
// ---------------------------------------------------------------------------
const NON_COMPOSITED_PROPERTY = /(?:^|[;{\s])(filter|width|height|top|left|right|bottom|margin[a-z-]*|padding[a-z-]*|box-shadow|background|background-color|background-position|clip-path|stroke-dashoffset)\s*:/g

function checkKeyframeProperties() {
  for (const file of listFiles('src/styles', (name) => name.endsWith('.css'))) {
    const source = read(file)
    const pattern = /@keyframes\s+([\w-]+)\s*\{/g
    for (const match of source.matchAll(pattern)) {
      let cursor = match.index + match[0].length
      let depth = 1
      while (cursor < source.length && depth > 0) {
        if (source[cursor] === '{') depth += 1
        else if (source[cursor] === '}') depth -= 1
        cursor += 1
      }
      const body = stripCssComments(source.slice(match.index + match[0].length, cursor - 1))
      const properties = [...new Set(
        [...body.matchAll(NON_COMPOSITED_PROPERTY)].map((property) => property[1]),
      )]
      if (!properties.length) continue
      if (allowedAt(source, match.index, 'non-composited')) continue
      failures.push(
        `[non-composited] ${file}:${lineOf(source, match.index)} @keyframes ${match[1]}`
        + ` 插值了 ${properties.join(' / ')}，每帧都会重绘。请改为只插值 transform / opacity，`
        + '把静态外观留在基础样式里；确有必要时用 perf-allow non-composited 注明原因。',
      )
    }
  }
}

// ---------------------------------------------------------------------------
// 规则 3：不透明背景之上不得叠 backdrop-filter
//
// 实测依据：.zen-focus-mode、.system-settings-drawer、.access-card 都曾在完全不透明的 surface
// 之上叠 blur(26~32px)。模糊背后内容在视觉上不产生任何效果，但浏览器仍要建一层 backdrop 合成层
// 并采样模糊背后整屏。删除后观感零变化。
//
// 需要模糊质感时应改用半透明 surface，而不是在实色上白付一次全屏合成。
// ---------------------------------------------------------------------------
const OPAQUE_SURFACE = /background:\s*var\(--apple-surface(?:-solid)?\)\s*;/
const ACTIVE_BACKDROP = /backdrop-filter:\s*(?!none)/

function checkOpaqueBackdropFilters() {
  for (const file of listFiles('src/styles', (name) => name.endsWith('.css'))) {
    const source = read(file)
    const stripped = stripCssComments(source)
    for (const match of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const body = match[2]
      if (!OPAQUE_SURFACE.test(body) || !ACTIVE_BACKDROP.test(body)) continue
      const selector = match[1].trim().replace(/\s+/g, ' ').slice(0, 80)
      if (allowedAt(source, source.indexOf(match[1].trim()), 'opaque-backdrop')) continue
      failures.push(
        `[opaque-backdrop] ${file} ${selector}`
        + ' 在不透明 surface 上叠了 backdrop-filter，模糊不可见但仍付全屏合成成本。'
        + '请删除该声明，或把背景改为半透明后再保留模糊。',
      )
    }
  }
}

// ---------------------------------------------------------------------------
// 规则 4：effect 依赖数组不得直接依赖 children
//
// 实测依据：displayBodyClamp 曾把 children 放进依赖，而它每次父渲染都是新引用，于是每渲染一次
// 就 disconnect/observe 一遍 ResizeObserver 并读一次 offsetHeight（强制同步布局）；结果列表里
// 每张卡片都包了一层，可见卡片数会把这份开销成倍放大。
//
// 需要「内容变了重新测量」时，请让调用方传一个短的 contentKey。
// ---------------------------------------------------------------------------
// 不要求依赖数组前必须有 `}`：简写箭头体（`() => doThing(), [children]`）同样要拦。
const CHILDREN_DEPENDENCY = /,\s*\[[^\]]*\bchildren\b[^\]]*\]\s*\)/g

function checkChildrenDependencies() {
  const isSource = (name) => (name.endsWith('.tsx') || name.endsWith('.ts')) && !name.includes('.test.')
  for (const file of listFiles('src', isSource)) {
    const source = read(file)
    for (const match of source.matchAll(CHILDREN_DEPENDENCY)) {
      if (allowedAt(source, match.index, 'children-dependency')) continue
      failures.push(
        `[children-dependency] ${file}:${lineOf(source, match.index)}`
        + ' effect 依赖里出现 children，它每次父渲染都是新引用，会让副作用（Observer、DOM 测量）'
        + '每渲染重建一次。请改用调用方传入的稳定 contentKey。',
      )
    }
  }
}

// ---------------------------------------------------------------------------
// 规则 5：首屏样式聚合入口的白名单
//
// 实测依据：apple-system.css 被 App.tsx 静态引入，凡是写进这里的 @import 都会进业务首屏 CSS。
// 而首屏 CSS gzip 预算长期在 99% 以上（实测 45,729 / 46,000，仅剩数百字节）。曾出现懒加载组件
// 的样式被聚合进首屏的情况——组件按需加载，样式却先到了。
//
// 新增 @import 必须同步更新这份白名单，迫使这个决定被显式做出，而不是顺手加一行。
// 组件级样式应由组件自己 import（apple-markdown.css 与 apple-reading-workspace.css 就是这么做的），
// 构建后会成为独立 chunk。
// ---------------------------------------------------------------------------
const FIRST_SCREEN_STYLE_ALLOWLIST = [
  'apple-tokens.css',
  'apple-shell.css',
  'apple-controls.css',
  'apple-primitives.css',
  'apple-panels.css',
  'apple-results.css',
  'apple-dialogs.css',
  'apple-identity.css',
  'apple-typography.css',
  'apple-motion.css',
  'apple-accessibility.css',
  'apple-workflow-launcher.css',
  // apple-print.css / apple-action-counter.css / apple-feedback-base.css /
  // apple-behavior-mechanisms.css / apple-custom-fields.css 已刻意移出首屏：
  // 对应组件都是 lazy()，由 styleLoader 或组件自己 import。顶栏轨道、角标、
  // 素材行字段标签已拆进 apple-shell.css / apple-panels.css，不要把整文件加回这里。
]

function checkFirstScreenStyleAllowlist() {
  const source = read('src/styles/apple-system.css')
  const imported = [...source.matchAll(/@import\s+['"]\.\/([\w-]+\.css)['"]/g)].map((match) => match[1])
  const allowed = new Set(FIRST_SCREEN_STYLE_ALLOWLIST)
  for (const name of imported) {
    if (allowed.has(name)) continue
    failures.push(
      `[first-screen-style] src/styles/apple-system.css 新增了 @import '${name}'，但它不在白名单里。`
      + '写进这个入口意味着进业务首屏 CSS，而首屏 CSS gzip 预算余量常年不足 1KB。'
      + '若该样式只服务某个懒加载组件，请改由那个组件自己 import；确认要进首屏则把它加入'
      + ' scripts/check-performance-guardrails.mjs 的 FIRST_SCREEN_STYLE_ALLOWLIST。',
    )
  }
  for (const name of FIRST_SCREEN_STYLE_ALLOWLIST) {
    if (imported.includes(name)) continue
    failures.push(
      `[first-screen-style] 白名单里的 ${name} 已不在 apple-system.css 中。`
      + '如果是有意移出首屏，请同步从 FIRST_SCREEN_STYLE_ALLOWLIST 删除，让白名单继续反映真实情况。',
    )
  }
}

/** 在命中位置之前的一小段窗口里寻找 perf-allow 标注。 */
function allowedAt(source, index, rule) {
  if (typeof index !== 'number' || index < 0) return false
  const marker = new RegExp(`perf-allow\\s+${rule}\\s*:`)
  const window = source.slice(Math.max(0, index - 600), index)
  return marker.test(window) || marker.test(source.slice(0, 400))
}

// ---------------------------------------------------------------------------
// 规则 6：登录壳不得静态引用 src/modules
//
// 实测依据：AccessGate 静态 import SiteComplianceFooter 后，Rolldown 把它并进 app-shared。
// 登录壳因此预加载 390KB 共享包和 icon-vendor，JS 从约 200KB 涨到 627KB，请求数 4→6。
// 认证与崩溃边界已经用 NativeBoundaryControls 隔离；备案栏同样必须走 ui/ 下的独立副本。
// ---------------------------------------------------------------------------
function checkAccessGateModuleIsolation() {
  const source = read('src/AccessGate.tsx')
  const staticModuleImport = /(?:^|\n)import\s+[^'"\n]+from\s+['"]\.\/modules\//g
  for (const match of source.matchAll(staticModuleImport)) {
    if (allowedAt(source, match.index, 'access-gate-modules')) continue
    failures.push(
      `[access-gate-modules] src/AccessGate.tsx:${lineOf(source, match.index ?? 0)} 静态引用了 src/modules。`
      + '登录壳与已登录壳共用模块时，Rolldown 会把它并进 app-shared，整包变成登录壳依赖。'
      + '备案、按钮等请放在 src/ui/ 且只给 AccessGate 用的文件里；backend 继续动态 import。',
    )
  }
}

checkBlockingSyncCalls()
checkKeyframeProperties()
checkOpaqueBackdropFilters()
checkChildrenDependencies()
checkFirstScreenStyleAllowlist()
checkAccessGateModuleIsolation()

if (failures.length) {
  console.error('Performance guardrails failed.')
  for (const failure of failures) console.error(`- ${failure}`)
  console.error('')
  console.error('每条规则的实测依据写在 scripts/check-performance-guardrails.mjs 的注释里；')
  console.error('背景与完整清单见 docs/performance-governance.md。')
  process.exit(1)
}

console.log('Performance guardrails passed.')
