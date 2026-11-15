import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CategoryOutline } from './CategoryOutline'
import { categoryOutlineSiblingMetadata, expandCategoryOutlinePath, visibleCategoryOutlineNodes, type CategoryOutlineNode } from './categoryOutlineModel'

const nodes: CategoryOutlineNode[] = [
  { key: '1', parentKey: null, depth: 0, expanded: false, hasChildren: true, label: '判断推理' },
  { key: '2', parentKey: '1', depth: 1, expanded: true, hasChildren: true, label: '图形推理' },
  { key: '3', parentKey: '2', depth: 2, expanded: true, hasChildren: false, label: '位置规律' },
  { key: '4', parentKey: null, depth: 0, expanded: true, hasChildren: false, label: '资料分析' },
]

describe('CategoryOutline', () => {
  it('bounds large initial trees while retaining an offscreen selection and complete sibling metadata', () => {
    const large = Array.from({ length: 12000 }, (_, index) => ({
      key: `large-${index}`, parentKey: null, depth: 0, expanded: false, hasChildren: false, label: `分类 ${index}`,
    }))
    const html = renderToStaticMarkup(<CategoryOutline ariaLabel="大目录" nodes={large} selectedKey="large-11999"
      onSelect={() => undefined} onToggle={() => undefined} />)
    expect((html.match(/role="treeitem"/g) ?? []).length).toBeLessThanOrEqual(120)
    expect(html).toContain('分类 0')
    expect(html).toContain('分类 11999')
    expect(html).toContain('aria-setsize="12000"')
    expect(html).toContain('aria-posinset="12000"')
    expect(html).toContain('aria-selected="true"')
  })

  it('mounts an offscreen reveal target without selecting it or expanding the entire tree', () => {
    const large = Array.from({ length: 260 }, (_, index) => ({
      key: `large-${index}`, parentKey: null, depth: 0, expanded: false, hasChildren: false, label: `分类 ${index}`,
    }))
    const props = { ariaLabel: '保存位置', treeOnly: true, nodes: large, selectedKey: null, onSelect: () => undefined, onToggle: () => undefined }
    expect(renderToStaticMarkup(<CategoryOutline {...props} />)).not.toContain('分类 259')
    const html = renderToStaticMarkup(<CategoryOutline {...props} revealKey="large-259" />)
    expect(html).toContain('分类 259')
    expect(html).not.toContain('aria-selected="true"')
    expect(html).toContain('tabindex="-1" title="分类 259"')
    expect((html.match(/role="treeitem"/g) ?? []).length).toBeLessThanOrEqual(120)
  })

  it('hides every descendant of a collapsed branch without limiting data depth', () => {
    expect(visibleCategoryOutlineNodes(nodes).map((node) => node.key)).toEqual(['1', '4'])
  })

  it('reveals a nested destination through collapsed ancestors without opening unrelated branches', () => {
    const collapsed = new Map([['1', false], ['2', false], ['4', false]])
    const expanded = expandCategoryOutlinePath(nodes, collapsed, '3')
    expect(visibleCategoryOutlineNodes(nodes.map((node) => ({ ...node, expanded: expanded.get(node.key) ?? node.expanded }))).map((node) => node.key)).toEqual(['1', '2', '3', '4'])
    expect(expanded.get('4')).toBe(false)
    expect(collapsed.get('1')).toBe(false)
    const cycle = [{ key: 'a', parentKey: 'b' }, { key: 'b', parentKey: 'a' }]
    expect([...expandCategoryOutlinePath(cycle, collapsed, 'a').keys()]).toEqual(['1', '2', '4', 'a', 'b'])
  })

  it('indexes sibling positions once for wide outlines', () => {
    const metadata = categoryOutlineSiblingMetadata(nodes)
    expect(metadata.get('1')).toEqual({ position: 1, size: 2 })
    expect(metadata.get('4')).toEqual({ position: 2, size: 2 })
    expect(metadata.get('2')).toEqual({ position: 1, size: 1 })
  })

  it('keeps an empty category named without advertising missing tree items', () => {
    const html = renderToStaticMarkup(<CategoryOutline ariaLabel="空分类" nodes={[]} selectedKey={null} onSelect={() => undefined} onToggle={() => undefined} />)
    expect(html).toContain('role="group" aria-label="空分类"')
    expect(html).not.toContain('role="tree"')
  })

  it('omits empty toolbars while preserving actions on non-draggable nodes', () => {
    const props = { ariaLabel: '目录', nodes: [{ ...nodes[3], draggable: false }], selectedKey: null, onSelect: () => undefined, onToggle: () => undefined, onReorder: () => undefined }
    expect(renderToStaticMarkup(<CategoryOutline {...props} />)).not.toContain('category-outline-actions')
    const editing = renderToStaticMarkup(<CategoryOutline {...props} nodes={[{ ...props.nodes[0], actions: <button>保存</button> }]} />)
    expect(editing).toContain('category-outline-actions')
    expect(editing).toContain('保存')
    expect(editing).not.toContain('category-outline-drag-handle')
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

  it('renders only the server desktop tree and preserves single and multiple selections', () => {
    const props = { ariaLabel: '范围', nodes, selectedKey: null, onSelect: () => undefined, onToggle: () => undefined }
    const html = renderToStaticMarkup(<CategoryOutline {...props} selectedKeys={new Set(['1', '4'])} />)
    expect(html).toContain('aria-multiselectable="true"')
    expect(html.match(/role="treeitem"[^>]*aria-selected="true"/g)).toHaveLength(2)
    expect(html).not.toContain('class="category-outline-mobile"')
    const single = renderToStaticMarkup(<CategoryOutline {...props} selectedKey="4" />)
    expect(single).not.toContain('aria-multiselectable')
    expect(single).not.toContain('aria-pressed')
    expect(single.match(/role="treeitem"[^>]*aria-selected="true"/g)).toHaveLength(1)
    expect(single).not.toContain('class="category-outline-mobile"')
  })
})