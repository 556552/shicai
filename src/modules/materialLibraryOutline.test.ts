import { describe, expect, it } from 'vitest'
import type { MaterialGroup } from './appSupport'
import { materialLibraryOutlineIndex, materialLibraryOutlineNodes } from './materialLibraryOutline'
import { visibleCategoryOutlineNodes } from '../ui/categoryOutlineModel'
import { writableMaterialLibraryTargets } from './materialLibraryModes'

const group = (id: number, parentGroupId: number | null, contentMode: MaterialGroup['contentMode'] = 'mixed'): MaterialGroup => ({
  id, parentGroupId, contentMode, name: `库${id}`, categoryId: 1, itemCount: 1, enabledCount: 1, displayConfig: {}, createdAt: '', updatedAt: '',
})
const categories = [{ key: 'category:1', parentKey: null, depth: 0, hasChildren: false, expanded: true, label: '工作', path: '工作' }]

describe('material library outline', () => {
  it('renders every nested level with its real parent, path and collapsible subtree', () => {
    const groups = [group(1, null, 'modules'), group(2, 1), group(3, 2, 'modules'), group(4, 3, 'direct'), group(5, null, 'direct')]
    const index = materialLibraryOutlineIndex(groups, [], [])
    const nodes = materialLibraryOutlineNodes(categories, index.children, (key) => key !== 'library:2')
    expect(nodes.map((node) => [node.key, node.depth])).toEqual([['category:1', 0], ['library:1', 1], ['library:2', 2], ['library:3', 3], ['library:4', 4], ['library:5', 1]])
    expect(nodes.find((node) => node.key === 'library:4')).toMatchObject({ parentKey: 'library:3', path: '工作 › 库1 › 库2 › 库3 › 库4', hasChildren: false })
    expect(visibleCategoryOutlineNodes(nodes).map((node) => node.key)).toEqual(['category:1', 'library:1', 'library:2', 'library:5'])
  })

  it('excludes unavailable ancestor branches and cycles from save destinations', () => {
    const groups = [group(1, null), { ...group(2, 1), archived: true }, group(3, 2), group(4, 5), group(5, 4)]
    const index = materialLibraryOutlineIndex(groups, [], [])
    expect(materialLibraryOutlineNodes(categories, index.children, () => true).map((node) => node.key)).toEqual(['category:1', 'library:1'])
  })

  it('includes mixed own-content targets and resolves deep paths without exposing container-only libraries', () => {
    const groups = [group(1, null, 'modules'), group(2, 1), group(3, 2, 'direct'), { ...group(4, null), archived: true }, group(5, 4)]
    expect(writableMaterialLibraryTargets(groups).map(({ id, path }) => ({ id, path }))).toEqual([
      { id: 2, path: '库1 › 库2' }, { id: 3, path: '库1 › 库2 › 库3' },
    ])
  })
})