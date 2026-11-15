import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { GenerationNodeSourceBrowser } from './GenerationNodeSourceBrowser'
import { describe, expect, it } from 'vitest'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { isMaterialGenerationPathUsable } from '../../shared/materialGenerationPath.mjs'
import { projectMaterialGroupHierarchy } from '../../shared/materialHierarchy.mjs'
import type { MaterialGroup } from './appSupport'
import { generationSourceGroupIds, isMixedGenerationSource, restoreGenerationSourceScope } from './generationSource'
import { generationHierarchyNodeTrace } from './generationHierarchyStage'
import { createMaterialHierarchyPathValidator } from './materialHierarchy'

const group = (id: number, parentGroupId: number | null, contentMode: MaterialGroup['contentMode'], enabledCount = 1): MaterialGroup => ({ id, name: `库 ${id}`, parentGroupId, contentMode, categoryId: null, itemCount: enabledCount, enabledCount, displayConfig: {}, createdAt: '', updatedAt: '' })
const groups = projectMaterialGroupHierarchy([group(1, null, 'mixed'), group(2, 1, 'modules', 0), group(3, 2, 'mixed'), group(4, 3, 'direct'), group(5, 1, 'direct')])
const scope = { kind: 'group' as const, categoryId: null, groupId: 1 }
const resolve = (source: Parameters<typeof generationSourceGroupIds>[0], catalog = groups) => generationSourceGroupIds(source, catalog, [], {}, new Set())

describe('mixed and recursive generation scopes', () => {
  it('keeps self, explicit subtree and legacy direct children distinct', () => {
    expect(resolve({ ...scope, version: 2 })).toEqual([1])
    expect(resolve({ ...scope, version: 2, contentScope: 'subtree' })).toEqual([1, 3, 4, 5])
    expect(resolve({ ...scope, includeModules: true })).toEqual([1, 5])
    expect(resolve({ ...scope, includeModules: true, version: 2, contentScope: 'self' })).toEqual([1])
    expect(isMixedGenerationSource({ ...scope, version: 2, contentScope: 'self' })).toBe(false)
    expect(isMixedGenerationSource({ ...scope, version: 2, contentScope: 'subtree' })).toBe(true)
  })
  it('deduplicates overlapping subtree roots and excludes an archived ancestor branch', () => {
    expect(resolve({ kind: 'custom', groupIds: [1, 3, 4], version: 2, contentScope: 'subtree' })).toEqual([1, 3, 4, 5])
    expect(resolve({ ...scope, version: 2, contentScope: 'subtree' }, groups.map((node) => node.id === 2 ? { ...node, archived: true } : node))).toEqual([1, 5])
  })
  it('keeps the whole path and previous random evidence when continuing beyond two levels', () => {
    const previous = { categoryId: null, libraryId: 1, libraryCategoryId: null, libraryIncludeDescendants: false, libraryContentMode: 'mixed' as const, moduleId: 2, librarySelection: 'random' as const, librarySeed: 'root-seed', libraryDrawnIds: [1, 1], moduleSelection: 'random' as const, moduleSeed: 'child-seed' }
    const trace = generationHierarchyNodeTrace({ kind: 'library', groupId: 2 }, groups[2], undefined, new Map(groups.map((node) => [node.id, node])), previous)
    expect(trace).toMatchObject({ version: 2, libraryId: 1, libraryCategoryId: null, libraryIncludeDescendants: false, libraryContentMode: 'mixed', moduleId: 3, steps: [
      { groupId: 1, parentGroupId: null, selection: 'random', seed: 'root-seed', drawnIds: [1, 1] },
      { groupId: 2, parentGroupId: 1, selection: 'random', seed: 'child-seed' },
      { groupId: 3, parentGroupId: 2, selection: 'manual' },
    ] })
    expect(createMaterialHierarchyPathValidator(groups, [])(trace, 3)).toBe(true)
    expect(isMaterialGenerationPathUsable({ ...trace, moduleId: 2 }, groups, 3)).toBe(false)
    const next = generationHierarchyNodeTrace({ kind: 'library', groupId: 3 }, groups[3], undefined, new Map(groups.map((node) => [node.id, node])), trace)
    expect(next).toMatchObject({ libraryCategoryId: null, libraryIncludeDescendants: false, libraryContentMode: 'mixed', steps: [...trace.steps!, { groupId: 4 }] })
    expect(isMaterialGenerationPathUsable(trace, groups.map((node) => node.id === 3 ? { ...node, parentGroupId: 1 } : node), 3)).toBe(false)
    expect(restoreGenerationSourceScope({ ...scope, groupId: 3, version: 2, contentScope: 'self', selectionPath: trace }, groups, [])).not.toBeNull()
    expect(restoreGenerationSourceScope({ ...scope, groupId: 4, version: 2, contentScope: 'self', selectionPath: trace }, groups, [])).toBeNull()
  })
  it('renders explicit mixed content actions and complete descendant paths', () => {
    const html = renderToStaticMarkup(createElement(GenerationNodeSourceBrowser, {
      groups, categories: [], pinnedCategoryIds: new Set<number>(), pinnedGroupIds: new Set<number>(),
      source: { kind: 'selection', target: 'library', groupIds: [1] }, onChange: () => {}, onAdvanced: () => {}, onContentSource: () => {},
    }))
    expect(html).toContain('本库素材')
    expect(html).toContain('本库及全部子库')
    expect(html).toContain('库 1 › 库 2 › 库 3 › 库 4')
  })
  it('validates V2 step structure while keeping old scope fields unchanged', () => {
    const trace = generationHierarchyNodeTrace({ kind: 'library', groupId: 3 }, groups[3], undefined, new Map(groups.map((node) => [node.id, node])))
    const payload = { source: { ...scope, version: 2, contentScope: 'subtree', selectionPath: trace }, rule: { count: 1 } }
    const normalized = validateCommandPayload('generate_random_selection', payload)
    expect(normalized.source).toMatchObject({ version: 2, contentScope: 'subtree', selectionPath: { version: 2, steps: trace.steps } })
    expect(() => validateCommandPayload('generate_random_selection', { ...payload, source: { ...payload.source, selectionPath: { ...trace, steps: [...trace.steps!, trace.steps![0]] } } })).toThrow('父子链')
    expect(validateCommandPayload('generate_random_selection', { source: { ...scope, includeModules: true } }).source).not.toHaveProperty('version')
  })
})