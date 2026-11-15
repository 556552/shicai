import { offlineQueueScope } from './offlineQueueScope'
import type { MaterialLibraryMode } from './materialLibraryModes'
import type { AppData } from './appSupport'
import type { useMaterialBackend } from './backendHooks'

type Options = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: Pick<ReturnType<typeof useMaterialBackend>, 'moveMaterialGroup' | 'setGroupContentMode'>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: (message: string) => void
}

/** 结构管理动作只更新素材库归属，不切换生成范围或生成页。 */
export function createMaterialHierarchyActions(options: Options) {
  return {
    changeMaterialGroupMode: async (id: number, mode: MaterialLibraryMode, expectedMode: MaterialLibraryMode, requestId: string) => {
      const scope = offlineQueueScope()
      const result = await options.backend.setGroupContentMode(id, mode, requestId, expectedMode)
      if (scope !== offlineQueueScope()) return false
      options.applyData(result.data)
      options.setNotice(result.message)
      return true
    },
    moveMaterialGroup: (id: number, parentGroupId: number | null, categoryId?: number | null) => options.runAction(async () => {
      const result = await options.backend.moveMaterialGroup(id, parentGroupId, categoryId)
      options.applyData(result.data)
      options.setNotice(result.message)
    }),
  }
}