import { describe, expect, it } from 'vitest'
import findBarSource from './modules/FindInPageBar.tsx?raw'
import materialDetailSource from './modules/materialDetailDialog.tsx?raw'
import feedbackSystemSource from './modules/useFeedbackSystem.ts?raw'
import previewSupportSource from './modules/documentImportPreviewSupport.ts?raw'
import dialogA11ySource from './modules/dialogA11y.ts?raw'
import readingWorkspaceSource from './modules/readingWorkspace.tsx?raw'
import quoteManagerSource from './modules/quoteManagerDialog.tsx?raw'
import memoryPanelsSource from './modules/memoryPanels.tsx?raw'
import displayWorkerClientSource from './displayWorkerClient.ts?raw'
import workflowLauncherSource from './modules/workflowLauncher.tsx?raw'

// CSS 用 ?raw 导入在本仓库的 vitest 配置下会拿到空串，与既有 visualSystemContract.test.ts 一致，
// 改为在测试期直接读文件；同时把 node:fs 的引用挡在应用构建的类型面之外。
const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const readingWorkspaceStyles = readFileSync(
  new URL('./styles/apple-reading-workspace.css', import.meta.url),
  'utf8',
)
const panelStyles = readFileSync(
  new URL('./styles/apple-panels.css', import.meta.url),
  'utf8',
)
const quoteStyles = readFileSync(
  new URL('./styles/apple-quote-manager-enhancements.css', import.meta.url),
  'utf8',
)

it('loads workflow dialog styles only when opened and before showing the dialog', () => {
  const systemStyles = readFileSync(new URL('./styles/apple-system.css', import.meta.url), 'utf8')
  expect(systemStyles).not.toContain('apple-workflow-launcher.css')
  expect(workflowLauncherSource).toContain("lazy(() => import('./workflowLauncherStyles'))")
  expect(workflowLauncherSource).toMatch(/\{open \? \(\s*<Suspense fallback=\{null\}>\s*<WorkflowLauncherStyles\s*\/>\s*<DialogPortal>/)
})

// 中文注释：这几处优化都发生在渲染/交互热路径上，行为本身需要客户端渲染与计时器推进才能断言，
// 而仓库目前没有 jsdom / testing-library（现有 .test.tsx 用的是 renderToStaticMarkup）。
// 因此沿用项目既有的源码契约测试范式（见 documentImportDialogContract.test.ts），
// 锁住「不能退回去」的关键结构，避免后人无意间把开销改回逐键 / 逐渲染。

describe('find-in-page keeps scanning off the keystroke path', () => {
  it('debounces the query before scanning instead of searching on every keystroke', () => {
    // 输入框绑 query 保持跟手，检索只认防抖后的 searchTerm。
    expect(findBarSource).toContain('const [searchTerm, setSearchTerm] = useState(')
    expect(findBarSource).toContain('setSearchTerm(query), FIND_IN_PAGE_DEBOUNCE_MS')
    expect(findBarSource).toContain('findTextRanges(container, searchTerm)')
    // 检索 effect 不得再直接依赖 query，否则防抖形同虚设。
    expect(findBarSource).toContain('}, [containerRef, contentKey, searchTerm])')
    expect(findBarSource).not.toContain('}, [containerRef, contentKey, query])')
    expect(findBarSource).not.toContain('findTextRanges(container, query)')
  })

  it('flushes the pending term on Enter so the key never feels dead', () => {
    expect(findBarSource).toContain('if (query !== searchTerm) {')
    expect(findBarSource).toContain('setSearchTerm(query)')
  })

  it('reports the count for the term that is actually highlighted', () => {
    // 用 query 判断会在防抖窗口内先闪一下「没有匹配」。
    expect(findBarSource).toContain('const countLabel = searchTerm.trim()')
    expect(findBarSource).not.toContain('const countLabel = query.trim()')
  })

  it('keeps content changes immediate because ranges point at unmounted nodes', () => {
    // contentKey 不参与防抖：正文一换，旧 Range 必须立刻失效。
    expect(findBarSource).toContain('contentKey, searchTerm]')
  })
})

describe('material outline sorting reads layout once per heading', () => {
  it('prereads every top before sorting instead of measuring inside the comparator', () => {
    // 比较器里调 rect 会让布局读取变成 O(n log n) 次；上限条目数下是上千次强制同步布局。
    expect(materialDetailSource).toContain('top: materialOutlineTargetRect(candidate.target).top')
    expect(materialDetailSource).toContain('measured.sort((left, right) => left.top - right.top)')
    expect(materialDetailSource).not.toContain(
      'candidates.sort((left, right) => materialOutlineTargetRect(left.target).top',
    )
  })

  it('reads scroll padding only while measuring, not on every scroll frame', () => {
    const effectStart = materialDetailSource.indexOf('let scrollPadding = 0')
    const measureStart = materialDetailSource.indexOf('const measureOutlinePositions = () => {', effectStart)
    const updateStart = materialDetailSource.indexOf('const updateActiveHeading = () => {', measureStart)
    const scheduleStart = materialDetailSource.indexOf('const scheduleUpdate = () => {', updateStart)

    expect(effectStart).toBeGreaterThan(-1)
    expect(materialDetailSource.slice(measureStart, updateStart)).toContain('window.getComputedStyle(body).scrollPaddingTop')
    expect(materialDetailSource.slice(updateStart, scheduleStart)).not.toContain('window.getComputedStyle')
  })
})

describe('material outline follows the body without scrolling ancestor panes', () => {
  it('syncs the outline list to the active row after highlight changes', () => {
    expect(materialDetailSource).toContain("import { syncOutlineListToActive } from './materialOutlineScroll'")
    expect(materialDetailSource).toContain('syncOutlineListToActive(list, list.querySelector<HTMLElement>(\'[aria-current="location"]\'))')
    expect(materialDetailSource).not.toContain('scrollIntoView')
  })
})

describe('zen focus mode does not blur behind an opaque surface', () => {
  it('keeps the opaque background without paying for a backdrop compositing layer', () => {
    // 先剥掉注释再断言：块内的说明文字本身会提到该属性名，按声明而非文本判断才准确。
    const declarations = readingWorkspaceStyles.replace(/\/\*[\s\S]*?\*\//g, '')
    const zenBlock = declarations.slice(
      declarations.indexOf('.zen-focus-mode {'),
      declarations.indexOf('.zen-focus-mode .reading-toolbar'),
    )
    expect(zenBlock).toContain('background: var(--apple-surface)')
    // --apple-surface 解析到 light-dark() 的两个实色，完全不透明，模糊背后内容看不到任何效果。
    expect(zenBlock).not.toContain('backdrop-filter')
  })
})

describe('virtualized material rows skip offscreen layout', () => {
  it('applies content-visibility only to already virtualized material rows', () => {
    const virtualizedRow = panelStyles.slice(
      panelStyles.indexOf('.material-list.virtualized .material-row {'),
      panelStyles.indexOf('.list-virtual-spacer'),
    )
    expect(virtualizedRow).toContain('content-visibility: auto')
    expect(virtualizedRow).toContain('contain-intrinsic-size: 210px')
    const materialRow = panelStyles.slice(
      panelStyles.indexOf('\n.material-row {'),
      panelStyles.indexOf('.material-display {'),
    )
    expect(materialRow).not.toContain('content-visibility')
  })

  it('skips offscreen layout for quote and memory review rows', () => {
    const quoteRow = quoteStyles.slice(
      quoteStyles.indexOf('.quote-item-list.virtualized .quote-item-row {'),
      quoteStyles.indexOf('.quote-item-list.virtualized .quote-item-content strong'),
    )
    expect(quoteRow).toContain('content-visibility: auto')
    expect(quoteRow).toContain('contain-intrinsic-size: 72px')
    const memoryRow = panelStyles.slice(
      panelStyles.indexOf('\n.memory-review-row {'),
      panelStyles.indexOf('.memory-review-row::before'),
    )
    expect(memoryRow).toContain('content-visibility: auto')
    expect(memoryRow).toContain('contain-intrinsic-size: auto 108px')
  })

  it('keeps virtualized quote and memory lists positioned without grid gap', () => {
    expect(panelStyles).toContain('.quote-item-list.virtualized')
    expect(panelStyles).toContain('.memory-upcoming-list.virtualized')
    expect(panelStyles).toContain('.quote-item-list.virtualized,\n.memory-upcoming-list.virtualized {\n  gap: 0;')
    expect(quoteManagerSource).toContain('VirtualFixedList')
    expect(quoteManagerSource).not.toContain('virtualizationEnabled={!editingQuoteId}')
    expect(memoryPanelsSource).toContain('className="memory-review-list"')
    expect(memoryPanelsSource).toContain('MEMORY_UPCOMING_VIRTUAL_THRESHOLD')
    expect(memoryPanelsSource).toContain('<VirtualFixedList')
  })
})

describe('scroll and dialog measurement stay off the every-event path', () => {
  it('coalesces import preview window updates onto animation frames', () => {
    expect(previewSupportSource).toContain('requestAnimationFrame(update)')
    expect(previewSupportSource).toContain('current.start === nextRange.start')
    expect(previewSupportSource).not.toContain('container.addEventListener(\'scroll\', update, { passive: true })')
  })

  it('coalesces reading progress updates and skips identical offsets', () => {
    expect(readingWorkspaceSource).toContain('requestAnimationFrame')
    expect(readingWorkspaceSource).toContain('latest.positionOffset === positionOffset')
    expect(readingWorkspaceSource).toContain('current.state.positionOffset === positionOffset')
  })

  it('prereads dialog z-index before sorting instead of measuring in the comparator', () => {
    expect(dialogA11ySource).toContain('zIndex: Number(window.getComputedStyle(element).zIndex) || 0')
    expect(dialogA11ySource).not.toContain('roots.sort((left, right) => {')
  })
})

describe('feedback local persistence stays off the every-state-change path', () => {
  it('throttles localStorage writes and flushes on hide or unmount', () => {
    expect(feedbackSystemSource).toContain('FEEDBACK_PERSIST_THROTTLE_MS')
    expect(feedbackSystemSource).toContain('schedulePersistFeedback()')
    expect(feedbackSystemSource).toContain("window.addEventListener('pagehide', flush)")
    expect(feedbackSystemSource).not.toMatch(
      /useEffect\(\(\) => \{\s*writeFeedbackState\(state,/,
    )
  })
})

describe('display worker replay is bounded by the active job lifetime', () => {
  it('clears replay messages on both completion and last-subscriber cancellation', () => {
    // Worker 错误也是终态；三条释放路径都不能让订阅闭包继续持有已回放批次。
    expect(displayWorkerClientSource.match(/job\.messages\.length = 0/g)).toHaveLength(3)
  })
})
