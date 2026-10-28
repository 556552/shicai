import { describe, expect, it } from 'vitest'

// 中文注释：滚动契约需要覆盖全部样式文件，新增 contain 规则必须经过顶层滚动主体审查。
const nodeFsSpecifier = 'node:fs'
const { readFileSync, readdirSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
  readdirSync: (path: URL) => string[]
}
const styleDirectory = new URL('./styles/', import.meta.url)
const styleSources: Record<string, string> = Object.fromEntries(
  readdirSync(styleDirectory)
    .filter((name) => name.endsWith('.css'))
    .map((name) => [name, readFileSync(new URL(name, styleDirectory), 'utf8')]),
)

function normalizedSelectorsWithContainedOverscroll(fileName: string, source: string) {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...withoutComments.matchAll(/([^{}]+)\{[^{}]*overscroll-behavior:\s*contain\s*;?[^{}]*\}/g)]
    .map((match) => `${fileName}: ${match[1]?.trim().replace(/\s+/g, ' ')}`)
}

function selectorBlocks(source: string, selector: string) {
  const blocks: string[] = []
  let cursor = 0
  while (cursor < source.length) {
    const start = source.indexOf(`${selector} {`, cursor)
    if (start < 0) break
    const bodyStart = source.indexOf('{', start) + 1
    const end = source.indexOf('\n}', bodyStart)
    if (end < 0) break
    blocks.push(source.slice(bodyStart, end))
    cursor = end + 2
  }
  return blocks
}

describe('scroll behavior contract', () => {
  it('limits contained overscroll to reviewed top-level scroll owners', () => {
    const containedOwners = Object.entries(styleSources)
      .flatMap(([fileName, source]) => normalizedSelectorsWithContainedOverscroll(fileName, source))
      .sort()

    expect(containedOwners).toEqual([
      // 计数设置固定页头后的唯一滚动主体；短视口下不把触控滚动传给后方工作区。
      'apple-action-counter.css: .action-counter-panel-body',
      'apple-dialogs.css: .image-viewer-stage',
      'apple-document-import.css: .document-pdf-workbench',
      'apple-effects.css: .background-library-grid',
      'apple-exam.css: .exam-article, .exam-evidence-rail',
      'apple-mobile.css: .ambient-workbench .workspace',
      'apple-motion.css: .workspace, .native-panel, .document-import-body, .quote-manager-body, .material-detail-body, .memory-study-body, .native-dialog-body, .native-sheet-body',
      'apple-primitives.css: .native-context-menu',
      'apple-primitives.css: .native-popover-anchor .native-popover[popover]',
      'apple-results.css: .result-ambient-panel > .ambient-content',
    ])
  })

  it('keeps display surfaces out of the nested vertical scroll business', () => {
    /*
     * 展示内容里不允许再出现纵向滚动窗口。
     *
     * 卡片正文曾经是 max-height + overflow: auto 的小窗：鼠标滚到卡片上，滚轮被内层吃掉，用户必须先把这张
     * 卡滚到底才能继续滚列表；一页里正文、代码块、图表还会叠成三层。改成截断 + 渐隐 + 展开按钮之后滚轮
     * 始终属于页面，这条断言负责让它别再长回来。
     *
     * 有意保留的例外只有 Mermaid 画布——图表是二维平移的对象，它必须自己有视口；它已在上一条断言里
     * 被要求留在纵向滚动链上。
     */
    const scrollingDisplaySurfaces = ['.display-markdown', '.display-code-body', '.media-result-content > pre', '.text-result-card pre']
    const source = [styleSources['apple-results.css'] ?? '', styleSources['apple-markdown.css'] ?? ''].join('\n')

    for (const selector of scrollingDisplaySurfaces) {
      for (const block of selectorBlocks(source, selector)) {
        const scrollsVertically = /overflow(?:-y)?:\s*(?:auto|scroll)/.test(block)
        const limitsHeight = /max-height:/.test(block)
        expect(scrollsVertically && limitsHeight, `${selector} 又变回了内滚动窗口`).toBe(false)
      }
    }
  })

  it('keeps nested reading and list surfaces in the vertical scroll chain', () => {
    const dialogBlocks = selectorBlocks(styleSources['apple-dialogs.css'] ?? '', '.material-detail-preview-stack')
    const documentBlocks = selectorBlocks(styleSources['apple-document-import.css'] ?? '', '.document-pdf-workbench')
    const historyBlocks = selectorBlocks(styleSources['apple-shell.css'] ?? '', '.workspace-module-history .history-list.virtualized')
    const mermaidBlocks = selectorBlocks(styleSources['apple-markdown.css'] ?? '', '.display-mermaid-viewport')
    const examListBlocks = selectorBlocks(styleSources['apple-exam.css'] ?? '', '.exam-strategy-list')

    expect(dialogBlocks.some((block) => block.includes('overflow: visible'))).toBe(true)
    expect(documentBlocks.some((block) => block.includes('overscroll-behavior-y: auto'))).toBe(true)
    expect(historyBlocks.some((block) => block.includes('overscroll-behavior-y: auto'))).toBe(true)
    expect(mermaidBlocks.some((block) => block.includes('overscroll-behavior-y: auto'))).toBe(true)
    expect(examListBlocks.some((block) => block.includes('overscroll-behavior-y: auto'))).toBe(true)
  })
})
