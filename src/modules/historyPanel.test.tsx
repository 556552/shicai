import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownDisplay } from '../MarkdownDisplay'
import { historyListFormattedPreview, type GenerationHistory } from './appSupport'
import { HistoryPanel } from './historyPanel'

const noop = vi.fn()

const historyEntry: GenerationHistory = {
  id: 12,
  revision: 1,
  groupId: 1,
  groupName: '默认素材库',
  sourceLabel: '默认素材库',
  resultName: '728-1条-20260823223331',
  countRequested: 1,
  allowRepeat: true,
  outputFormat: 'lines',
  includeIndex: false,
  hasMedia: false,
  resultPreview: [
    '## 二、以前没有的规则',
    '',
    '以前消防重点部位页面只有：',
    '- 基本信息',
    '- 关联信息',
    '',
    '```sql',
    "SHOW COLUMNS FROM sys_post LIKE 'is_standard';",
    '```',
  ].join('\n'),
  resultLength: 700,
  createdAt: '2026-08-23 22:33:31',
}

const historyPanelProps = {
  groups: [],
  histories: [historyEntry],
  favoriteHistoryIds: new Set<number>(),
  searchTerm: '',
  groupFilter: 'current',
  dateFilter: '',
  sortMode: 'newest' as const,
  favoriteOnly: false,
  hasMore: false,
  loadingMore: false,
  nextPageSize: 0,
  onSearchTermChange: noop,
  onGroupFilterChange: noop,
  onDateFilterChange: noop,
  onSortModeChange: noop,
  onFavoriteOnlyChange: noop,
  onExportFiltered: noop,
  onClearHistory: noop,
  onToggleFavorite: noop,
  onApplyRule: noop,
  onOpenHistory: noop,
  onCopyHistory: noop,
  onExportHistory: noop,
  onDeleteHistory: noop,
  onLoadMore: noop,
  onOpenGenerator: noop,
}

describe('history panel markdown preview', () => {
  it('renders history cards as clickable markdown previews instead of raw pre text', () => {
    const html = renderToStaticMarkup(createElement(HistoryPanel, historyPanelProps))

    expect(html).toContain('history-formatted-preview')
    expect(html).toContain('查看历史详情：728-1条-20260823223331')
    expect(html).toContain('点击查看详情')
    expect(html).toContain('title="查看详情"')
    expect(html).not.toContain(`<pre>${historyEntry.resultPreview}`)
    expect(html).not.toContain('```sql')
  })

  it('renders the formatted history preview as headings, lists and code blocks', () => {
    const source = historyListFormattedPreview(historyEntry.resultPreview, historyEntry.resultLength)
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, {
      source,
      config: { highlightCode: false, showCodeHeader: false, showLineNumbers: false, renderMermaid: false },
    }))

    expect(html).toContain('<h2>')
    expect(html).toContain('以前没有的规则')
    expect(html).toContain('<li>')
    expect(html).toContain('基本信息')
    expect(html).toContain('display-code-block')
    expect(html).toContain('SHOW COLUMNS FROM sys_post')
    expect(html).not.toContain('## 二')
  })
})
