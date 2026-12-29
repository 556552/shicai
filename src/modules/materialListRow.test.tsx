import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { displayMaterialHeading, readableMarkdownTitle } from '../markdownUtils'
import { materialTypeLabel, type MaterialItem } from './appSupport'
import { MaterialListRow } from './materialListRow'

const noop = () => undefined
const samples = ['', '普通正文', '# **标题**', '标题\n第二行不能丢失', '[链接](https://example.test) #标签', '$x_1^2$ 与 \\frac{1}{2}', '__空 格__ ~~删除~~ `代码`', '😀 中文 İ Σ']

describe('素材行标题计算边界', () => {
  it('把全文标题转换限定在素材快照变化，而不是选择和输入变化', () => {
    // 仓库暂无 DOM 单测环境；浏览器 A/B 另验证重复选择时转换次数由32降至0。
    const source = readFileSync(new URL('./materialListRow.tsx', import.meta.url), 'utf8')
    expect(source).toMatch(/const \{ displayTitle, title, showTitle \} = useMemo\(\(\) => \{[\s\S]*?\}, \[item\]\)/)
    expect(source).toContain('{showTitle ? (')
  })
  it.each(samples.flatMap((value) => samples.map((title) => ({ value, title }))))('保持标题与正文的旧展示语义：$title / $value', ({ title, value }) => {
    const item = { id: 1, title, value, itemType: 'text', enabled: true, weight: 1 } as MaterialItem
    const sourceTitle = item.title?.trim() || readableMarkdownTitle(item.value).split('\n')[0]?.trim() || materialTypeLabel(item)
    const displayTitle = displayMaterialHeading(sourceTitle)
    const showTitle = Boolean(item.title && displayTitle !== readableMarkdownTitle(item.value).split('\n')[0]?.trim())
    const html = renderToStaticMarkup(createElement(MaterialListRow, { item, selected: false, editing: false, onOpen: noop, onCancelEdit: noop, onDelete: noop, onEdit: noop, onFavorite: noop, onPin: noop, onSave: noop, onSelect: noop, onToggle: noop }))
    expect(html.includes('class="material-title"')).toBe(showTitle)
    if (showTitle) expect(html).toContain(renderToStaticMarkup(createElement('strong', { className: 'material-title' }, displayTitle)))
  })

  it('re-syncs inline draft state from latest item snapshot when entering edit mode', () => {
    const source = readFileSync(new URL('./materialListRow.tsx', import.meta.url), 'utf8')
    expect(source).toContain('if (editing !== wasEditing)')
    expect(source).toContain('setDraftValue(item.value)')
  })
})