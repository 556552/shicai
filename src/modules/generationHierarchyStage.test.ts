import { describe, expect, it } from 'vitest'
import { MAX_ARRAY_LENGTH } from '../../shared/commandSchemaUtils.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { generateRandomSelection } from '../randomEngine'
import type { MaterialGroup } from './appSupport'
import { completeGenerationHierarchyDraw, createGenerationHierarchyStage, generationHierarchyRequest, generationHierarchyReadiness, generationHierarchyOccurrences, generationHierarchyNodeTrace } from './generationHierarchyStage'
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
    // 分类允许指定空顶层库。模块阶段仍要求有可生成的素材。
    expect(generationHierarchyRequest(source, 'library', { ...options, selectedIds: [3] }, candidates).candidateIds).toEqual([3])
    expect(generationHierarchyReadiness('module', options, [{ ...candidates[2], parentGroupId: 10 }]).canDraw).toBe(false)
  })

  it('rejects partly stale selections instead of silently drawing a smaller pool', () => {
    const { options } = createGenerationHierarchyStage()
    const archived = [...candidates, { ...group(4), archived: true }]
    expect(() => generationHierarchyRequest(source, 'library', { ...options, selectedIds: [1, 4] }, archived)).toThrow('1 个已选素材库已失效')
    expect(() => generationHierarchyRequest(source, 'library', { ...options, selectedIds: [1, 99] }, candidates)).toThrow('已失效')
    expect(() => generationHierarchyRequest(source, 'library', { ...options, count: '4', allowRepeat: false }, candidates)).toThrow('最多抽取 3 个')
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
  expect(ready.selection.nodes).toHaveLength(3)
  for (const configuration of [{ ...options, selectedIds: [] }, { ...options, selectedIds: [99] }, { ...options, count: '4', allowRepeat: false }, { ...options, count: '' }]) {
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

it.each([MAX_ARRAY_LENGTH, MAX_ARRAY_LENGTH + 1])('matches the actual node and trace schemas for %i explicit candidates', (count) => {
  const pool = Array.from({ length: count }, (_, index) => group(index + 1))
  const selectedIds = pool.map((entry) => entry.id)
  const originalIds = [...selectedIds]
  const { options } = createGenerationHierarchyStage()
  const configuration = { ...options, selectedIds }
  const ready = generationHierarchyReadiness('library', configuration, pool)
  const request = { source, target: 'library', count: 1, allowRepeat: false, candidateIds: selectedIds }
  if (count <= MAX_ARRAY_LENGTH) {
    expect(ready.canDraw).toBe(true)
    expect(validateCommandPayload('generate_material_node_selection', generationHierarchyRequest(source, 'library', configuration, pool)).candidateIds).toHaveLength(count)
  } else {
    expect(ready.canDraw).toBe(false)
    expect(ready.message).toContain(String(MAX_ARRAY_LENGTH))
    expect(() => generationHierarchyRequest(source, 'library', configuration, pool)).toThrow(ready.message!)
    expect(() => validateCommandPayload('generate_material_node_selection', request)).toThrow('数量过多')
  }
  for (const field of ['libraryCandidateIds', 'moduleCandidateIds']) {
    const payload = { source: { kind: 'group', groupId: 1, selectionPath: { categoryId: 1, libraryId: 1, [field]: selectedIds } }, rule: { count: 1 } }
    if (count <= MAX_ARRAY_LENGTH) expect(() => validateCommandPayload('generate_random_selection', payload)).not.toThrow()
    else expect(() => validateCommandPayload('generate_random_selection', payload)).toThrow('数量过多')
  }
  expect(configuration.selectedIds).toEqual(originalIds)
})

it('keeps a large dynamic pool and repeated draw evidence distinct from explicit candidate limits', () => {
  const pool = Array.from({ length: MAX_ARRAY_LENGTH + 1 }, (_, index) => group(index + 1))
  const { options } = createGenerationHierarchyStage()
  const request = generationHierarchyRequest(source, 'library', options, pool)
  expect(validateCommandPayload('generate_material_node_selection', request)).not.toHaveProperty('candidateIds')
  const libraryDrawnIds = Array.from({ length: MAX_ARRAY_LENGTH + 1 }, () => 1)
  const payload = { source: { kind: 'group', groupId: 1, selectionPath: { categoryId: 1, libraryId: 1, libraryDrawnIds } }, rule: { count: 1 } }
  expect(validateCommandPayload('generate_random_selection', payload).source.selectionPath.libraryDrawnIds).toEqual(libraryDrawnIds)
})

it('snapshots explicit node sources and builds real parent traces across libraries', () => {
  const parent = { ...group(10), contentMode: 'modules' as const }
  const child = { ...group(11), parentGroupId: 10 }
  const source = { kind: 'selection' as const, target: 'module' as const, groupIds: [11] }
  const { options } = createGenerationHierarchyStage()
  const request = generationHierarchyRequest(source, 'module', options, [child])
  const completed = completeGenerationHierarchyDraw(request, drawn([child]))
  source.groupIds.push(12)
  expect(completed.request.source).toEqual({ kind: 'selection', target: 'module', groupIds: [11] })
  const trace = generationHierarchyNodeTrace(completed.request.source, child, completed.stage, new Map<number, MaterialGroup>([[10, parent], [11, child]]))
  expect(trace).toMatchObject({ libraryId: 10, moduleId: 11, categoryId: 1, moduleSelection: 'random', moduleCandidateIds: [11] })
  expect(trace).not.toHaveProperty('libraryCategoryId')
  const categories = { kind: 'categories' as const, categoryIds: [1, 2] }
  const categoryNodes = [1, 2].map((id) => ({ nodeKind: 'category' as const, id, name: String(id) }))
  const snapshot = completeGenerationHierarchyDraw(generationHierarchyRequest(categories, 'category', options, categoryNodes), { ...drawn([]), nodes: categoryNodes, meta: { ...drawn([]).meta, target: 'category' } })
  categories.categoryIds.push(3)
  expect(snapshot.request.source).toEqual({ kind: 'categories', categoryIds: [1, 2] })
})