import { useEffect, useRef, useState } from 'react'
import { canStoreMaterialItems, isMaterialGroupUsable } from '../../shared/materialHierarchy.mjs'
import type { MaterialGroup } from './appSupport'
import type { GenerationSourceScope } from './generationSource'
import type { MaterialHierarchyTrace } from './materialHierarchyTypes'

type GroupScope = Extract<GenerationSourceScope, { kind: 'group' }>
type FailureHandler = (message: string) => void
type PendingGeneration = { scope: GroupScope; fullscreen: boolean; resolve: (generated: boolean) => void; reject: (reason: unknown) => void }
type Options = {
  groups: MaterialGroup[]
  scope: GenerationSourceScope | null
  changeSource: (scope: GenerationSourceScope, onFailure?: FailureHandler) => Promise<boolean>
  generate: (onFailure?: FailureHandler) => Promise<boolean>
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
          && scope.categoryId === pending.scope.categoryId && scope.version === pending.scope.version && scope.contentScope === pending.scope.contentScope && scope.includeModules === pending.scope.includeModules
          && JSON.stringify(scope.itemSelection) === JSON.stringify(pending.scope.itemSelection)
          && JSON.stringify(scope.selectionPath) === JSON.stringify(pending.scope.selectionPath)
        if (!applied) throw new Error('生成范围已变化，请重新选择当前素材库')
        let failure = ''
        const generated = await generate((message) => { failure = message })
        if (!generated && failure) throw new Error(failure)
        if (generated && pending.fullscreen) await openFullscreen()
        pending.resolve(generated)
      } catch (reason) {
        pending.reject(reason)
      } finally {
        locked.current = false
        setPending(null)
      }
    })()
  }, [pending, scope, generate, openFullscreen])

  async function generateFromGroup(id: number, itemIds?: number[], trace?: MaterialHierarchyTrace, options?: { fullscreen?: boolean; contentScope?: 'self' | 'subtree' }) {
    if (locked.current) return false
    // 当前步骤可先预览结果；未指定时保留原有自动全屏行为。
    const fullscreen = options?.fullscreen !== false
    const group = groups.find((entry) => entry.id === id)
    if (!group || options?.contentScope !== 'subtree' && !canStoreMaterialItems(group) || !isMaterialGroupUsable(group, new Map(groups.map((entry) => [entry.id, entry])))) throw new Error('素材库已移出或不可用，请重新抽取')
    locked.current = true
    const nextScope: GroupScope = {
      kind: 'group', categoryId: group.categoryId ?? null, groupId: id, version: 2, contentScope: options?.contentScope ?? 'self',
      itemSelection: itemIds === undefined ? { mode: 'all' } : { mode: 'selected', itemIds },
      ...(trace ? { selectionPath: trace } : {}),
    }
    try {
      let failure = ''
      if (!await changeSource(nextScope, (message) => { failure = message })) throw new Error(failure || '素材范围未保存，请重试')
      return await new Promise<boolean>((resolve, reject) => setPending({ scope: nextScope, fullscreen, resolve, reject }))
    } catch (reason) {
      locked.current = false
      throw reason
    }
  }

  return { generateFromGroup }
}