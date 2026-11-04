import { describe, expect, it } from 'vitest'
import { generateRandomSelection } from '../randomEngine'
import type { MaterialGroup } from './appSupport'
import { completeGenerationHierarchyDraw, createGenerationHierarchyStage, generationHierarchyRequest, generationHierarchyReadiness, generationHierarchyOccurrences } from './generationHierarchyStage'
import { materialHierarchyTrace } from './materialHierarchy'
import type { MaterialNodeDrawResult } from './materialHierarchyTypes'

const group = (id: number, enabledCount = 1): MaterialGroup => ({ id, name: `素材库 ${id}`, categoryId: 1, contentMode: 'direct', parentGroupId: null, enabledCount, itemCount: enabledCount, createdAt: '', updatedAt: '', displayConfig: {} })
const source = { kind: 'category' as const, categoryId: 1, contentMode: 'all' as const, includeDescendants: true }
const candidates = [group(1), group(2), group(3, 0)]

function drawn(nodes: MaterialGroup[]): MaterialNodeDrawResult {
  const result = generateRandomSelection({ count: 1, allowRepeat: false, seed: 'drawn-seed' }, [{ id: 1, value: '素材库', enabled: true, weight: 1, uniqueKey: 'library:1', item: candidates[0] }])
  return { nodes, meta: { ...result.meta, target: 'library' } }
}

describe('generation hierarchy stage requests and completed results', () => {
  it('keeps dynamic all distinct from an explicit empty selection', () => {
    const { options } = createGenerationHierarchyStage()
    expect(generationHierarchyRequest(source, 'library', options, candidates)).not.toHaveProperty('candidateIds')
    expect(() => generationHierarchyRequest(source, 'library', { ...options, selectedIds: [] }, candidates)).toThrow('请至少选择一个')
    expect(generationHierarchyRequest(source, 'library', { ...options, selectedIds: [2] }, candidates).candidateIds).toEqual([2])
  })

  it('rejects partly stale selections instead of silently drawing a smaller pool', () => {
    const { options } = createGenerationHierarchyStage()
    expect(() => generationHierarchyRequest(source, 'library', { ...options, selectedIds: [1, 3] }, candidates)).toThrow('1 个已选素材库已失效')
    expect(() => generationHierarchyRequest(source, 'library', { ...options, selectedIds: [1, 99] }, candidates)).toThrow('已失效')
    expect(() => generationHierarchyRequest(source, 'library', { ...options, count: '3' }, candidates)).toThrow('最多抽取 2 个')
    expect(() => generationHierarchyRequest(source, 'library', { ...options, count: '1.5' }, candidates)).toThrow('整数')
  })

  it('uses a completed draw snapshot after the editable configuration changes', () => {
    const { options } = createGenerationHierarchyStage()
    const request = generationHierarchyRequest(source, 'library', { ...options, count: '2', allowRepeat: true, seed: 'library-seed', selectedIds: [1] }, candidates)
    const completed = completeGenerationHierarchyDraw(request, drawn([candidates[0], candidates[0]]))
    request.candidateIds?.push(2)
    request.source = { kind: 'category', categoryId: 2, contentMode: 'modules' }
    const stage = { options: { ...options, count: '8', seed: 'edited-seed' }, draw: completed }
    const trace = materialHierarchyTrace(1, 1, stage.draw.stage)
    expect(stage.draw.request.source).toEqual(source)
    expect(stage.draw.stage.selectedIds).toEqual([1])
    expect(trace).toMatchObject({ libraryCount: 2, libraryAllowRepeat: true, libraryCandidateIds: [1], libraryDrawnIds: [1, 1] })
    expect(stage.draw.stage.seed).toBe('library-seed')
    expect(stage.options.seed).toBe('edited-seed')
  })

  it('retains a separate module draw and its original parent path', () => {
    const { options } = createGenerationHierarchyStage()
    const request = generationHierarchyRequest({ kind: 'library', groupId: 10 }, 'module', { ...options, selectedIds: [1] }, candidates)
    const trace = { categoryId: 1, libraryId: 10, librarySeed: 'parent-stage', libraryDrawnIds: [10, 20] }
    const completed = completeGenerationHierarchyDraw(request, drawn([candidates[0]]), trace)
    expect(completed.libraryTrace).toEqual(trace)
    expect(completed.request).toMatchObject({ source: { kind: 'library', groupId: 10 }, target: 'module', candidateIds: [1] })
  })
})

it('exposes the same preflight readiness used by buttons and actual requests', () => {
  const { options } = createGenerationHierarchyStage()
  const ready = generationHierarchyReadiness('library', options, candidates)
  expect(ready.canDraw).toBe(true)
  expect(ready.selection.nodes).toHaveLength(2)
  for (const configuration of [{ ...options, selectedIds: [] }, { ...options, selectedIds: [99] }, { ...options, count: '3' }, { ...options, count: '' }]) {
    const readiness = generationHierarchyReadiness('library', configuration, candidates)
    expect(readiness.canDraw).toBe(false)
    expect(() => generationHierarchyRequest(source, 'library', configuration, candidates)).toThrow(readiness.message!)
  }
  expect(generationHierarchyReadiness('module', options, []).message).toContain('模块素材库')
})

it('distinguishes repeated cards by draw order without modifying their IDs or result order', () => {
  const nodes = [group(2), group(1), group(2), group(2), group(1)]
  expect(generationHierarchyOccurrences(nodes)).toEqual([
    { order: 1, occurrence: 1, total: 3 }, { order: 2, occurrence: 1, total: 2 },
    { order: 3, occurrence: 2, total: 3 }, { order: 4, occurrence: 3, total: 3 }, { order: 5, occurrence: 2, total: 2 },
  ])
  expect(nodes.map((node) => node.id)).toEqual([2, 1, 2, 2, 1])
})