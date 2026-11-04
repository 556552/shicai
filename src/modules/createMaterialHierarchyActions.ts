import type { Dispatch, SetStateAction } from 'react'
import type { AppData, AppSettings, MobileView } from './appSupport'
import { drawMaterialNodesBackend, type useMaterialBackend } from './backendHooks'
import type { GenerationSourceScope } from './generationSource'
import type { MaterialHierarchyTrace } from './materialHierarchyTypes'
import type { WorkspaceModule } from './workspaceRegistry'

type Options = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: Pick<ReturnType<typeof useMaterialBackend>, 'moveMaterialGroup'>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  saveSettingsInOrder: (partial: Partial<AppSettings>) => Promise<unknown>
  setGenerationSourceScope: Dispatch<SetStateAction<GenerationSourceScope | null>>
  setMaterialLibraryDialogOpen: Dispatch<SetStateAction<boolean>>
  setMobileView: Dispatch<SetStateAction<MobileView>>
  updateActiveWorkspaceModule: (module: WorkspaceModule) => void
  setNotice: (message: string) => void
  data: AppData | null
  previousScope?: GenerationSourceScope | null
  hierarchyTrace: MaterialHierarchyTrace | null
}

/** 层级浏览与可写素材库分开：父库合池只改变生成范围，不接管默认导入目标。 */
export function createMaterialHierarchyActions(options: Options) {
  const { data, previousScope } = options
  return {
    drawMaterialNodes: drawMaterialNodesBackend,
    moveMaterialGroup: (id: number, parentGroupId: number | null, categoryId?: number | null) => options.runAction(async () => {
      const result = await options.backend.moveMaterialGroup(id, parentGroupId, categoryId)
      options.applyData(result.data)
      options.setNotice(result.message)
    }),
    generateFromMaterialGroup: async (groupId: number, itemIds?: number[], trace?: MaterialHierarchyTrace) => {
      const group = data?.groups.find((entry) => entry.id === groupId)
      if (!group) { options.setNotice('素材库已失效，请重新选择'); return false }
      return options.runAction(async () => {
        const remembered = options.hierarchyTrace
        const path = trace ?? (remembered && (remembered.moduleId ?? remembered.libraryId) === groupId ? remembered : undefined) ?? (previousScope?.kind === 'group' && previousScope.groupId === groupId ? previousScope.selectionPath : undefined)
        const scope: GenerationSourceScope = {
          kind: 'group', categoryId: group.categoryId ?? null, groupId,
          ...(group.contentMode === 'modules' ? { includeModules: true } : {}),
          itemSelection: itemIds === undefined ? { mode: 'all' } : { mode: 'selected', itemIds },
          ...(path ? { selectionPath: path } : {}),
        }
        // 范围持久化成功后再切页，取消和错误不会留下半应用的素材限制。
        await options.saveSettingsInOrder({ generationSourceScope: scope, ...(group.contentMode === 'modules' ? {} : { defaultGroupId: groupId }) })
        options.setGenerationSourceScope(scope)
        options.setMaterialLibraryDialogOpen(false)
        options.updateActiveWorkspaceModule('generator')
        options.setMobileView('generator')
        options.setNotice(itemIds === undefined ? `已选择“${group.name}”的全部可用素材` : `仅从已选 ${itemIds.length} 条素材生成`)
      })
    },
  }
}