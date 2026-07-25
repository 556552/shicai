import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CategoryOutline } from './CategoryOutline'
import { visibleCategoryOutlineNodes, type CategoryOutlineNode } from './categoryOutlineModel'

const nodes: CategoryOutlineNode[] = [
  { key: '1', parentKey: null, depth: 0, expanded: false, hasChildren: true, label: '判断推理' },
  { key: '2', parentKey: '1', depth: 1, expanded: true, hasChildren: true, label: '图形推理' },
  { key: '3', parentKey: '2', depth: 2, expanded: true, hasChildren: false, label: '位置规律' },
  { key: '4', parentKey: null, depth: 0, expanded: true, hasChildren: false, label: '资料分析' },
]

describe('CategoryOutline', () => {
  it('hides every descendant of a collapsed branch without limiting data depth', () => {
    expect(visibleCategoryOutlineNodes(nodes).map((node) => node.key)).toEqual(['1', '4'])
  })

  it('renders semantic tree items and no disabled leaf disclosure buttons', () => {
    const html = renderToStaticMarkup(
      <CategoryOutline
        ariaLabel="分类"
        nodes={nodes.map((node) => node.key === '1' ? { ...node, expanded: true } : node)}
        selectedKey="3"
        onSelect={() => undefined}
        onToggle={() => undefined}
      />,
    )
    expect(html).toContain('role="tree"')
    expect(html).toContain('role="treeitem"')
    expect(html).toContain('aria-level="3"')
    expect(html).toContain('aria-selected="true"')
    expect(html).toContain('category-outline-disclosure-placeholder')
    expect(html).not.toContain('没有子分类')
  })
})
