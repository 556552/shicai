import { useEffect, useRef, useState } from 'react'
import { isMaterialGroupUsable } from '../../shared/materialHierarchy.mjs'
import type { MaterialGroup } from './appSupport'
import type { GenerationSourceScope } from './generationSource'
import type { MaterialHierarchyTrace } from './materialHierarchyTypes'

type GroupScope = Extract<GenerationSourceScope, { kind: 'group' }>
type PendingGeneration = { scope: GroupScope; resolve: (generated: boolean) => void }
type Options = {
  groups: MaterialGroup[]
  scope: GenerationSourceScope | null
  changeSource: (scope: GenerationSourceScope) => Promise<boolean>
  generate: () => Promise<boolean>
  openFullscreen: () => Promise<void>
}

/** 保存来源后等待 React 应用新规则，再复用生成执行器，避免沿用上一层的闭包。 */
export function useGenerationHierarchyActions({ groups, scope, changeSource, generate, openFullscreen }: Options) {
  const [pending, setPending] = useState<PendingGeneration | null>(null)
  const active = useRef<PendingGeneration | null>(null)
  const locked = useRef(false)

  useEffect(() => {
    if (!pending || active.current === pending) return
    active.current = pending
    void (async () => {
      try {
        // 来源提交是原子操作；只有当前已生效的来源才能执行本轮内容生成。
        const applied = scope?.kind === 'group' && scope.groupId === pending.scope.groupId
          && scope.categoryId === pending.scope.categoryId && scope.includeModules === pending.scope.includeModules
          && JSON.stringify(scope.itemSelection) === JSON.stringify(pending.scope.itemSelection)
          && JSON.stringify(scope.selectionPath) === JSON.stringify(pending.scope.selectionPath)
        const generated = applied && await generate()
        if (generated) await openFullscreen()
        pending.resolve(generated)
      } catch {
        pending.resolve(false)
      } finally {
        locked.current = false
        setPending(null)
      }
    })()
  }, [pending, scope, generate, openFullscreen])

  async function generateFromGroup(id: number, itemIds?: number[], trace?: MaterialHierarchyTrace) {
    if (locked.current) return false
    const group = groups.find((entry) => entry.id === id)
    if (!group || group.contentMode === 'modules' || !isMaterialGroupUsable(group, new Map(groups.map((entry) => [entry.id, entry])))) return false
    locked.current = true
    const nextScope: GroupScope = {
      kind: 'group', categoryId: group.categoryId ?? null, groupId: id,
      itemSelection: itemIds === undefined ? { mode: 'all' } : { mode: 'selected', itemIds },
      ...(trace ? { selectionPath: trace } : {}),
    }
    try {
      if (!await changeSource(nextScope)) { locked.current = false; return false }
      return await new Promise<boolean>((resolve) => setPending({ scope: nextScope, resolve }))
    } catch {
      locked.current = false
      return false
    }
  }

  return { generateFromGroup }
}