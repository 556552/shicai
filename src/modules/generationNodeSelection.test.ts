import { describe, expect, it } from 'vitest'
import { MAX_ARRAY_LENGTH } from '../../shared/commandSchemaUtils.mjs'
import { toggleGenerationNodeSelection, type GenerationNodeSelection } from './generationNodeSelection'

describe('direct generation node selection', () => {
  it('accumulates same-level clicks and toggles one node off without changing the original source', () => {
    const source: GenerationNodeSelection = { kind: 'categories', categoryIds: [1] }
    const selected = toggleGenerationNodeSelection(source, 'category', 2)
    expect(selected).toEqual({ kind: 'categories', categoryIds: [1, 2] })
    expect(toggleGenerationNodeSelection(selected, 'category', 1)).toEqual({ kind: 'categories', categoryIds: [2] })
    expect(source.categoryIds).toEqual([1])
  })

  it('infers the clicked level and never carries a category or parent ID into another pool', () => {
    const category: GenerationNodeSelection = { kind: 'categories', categoryIds: [1, 2] }
    const parent = toggleGenerationNodeSelection(category, 'library', 1)
    expect(parent).toEqual({ kind: 'selection', target: 'library', groupIds: [1] })
    const module = toggleGenerationNodeSelection(parent, 'module', 11)
    expect(toggleGenerationNodeSelection(module, 'module', 21)).toEqual({ kind: 'selection', target: 'module', groupIds: [11, 21] })
    expect(toggleGenerationNodeSelection(module, 'category', 2)).toEqual({ kind: 'categories', categoryIds: [2] })
  })

  it('retains the shared selection cap while allowing a selected node to be removed', () => {
    const source: GenerationNodeSelection = { kind: 'selection', target: 'library', groupIds: Array.from({ length: MAX_ARRAY_LENGTH }, (_, index) => index + 1) }
    expect(toggleGenerationNodeSelection(source, 'library', MAX_ARRAY_LENGTH + 1)).toEqual(source)
    expect(toggleGenerationNodeSelection(source, 'library', 1)).toMatchObject({ groupIds: source.groupIds.slice(1) })
  })
})