import type { Dispatch, SetStateAction } from 'react'
import type { AppData, AppSettings, MobileView } from './appSupport'
import type { useMaterialBackend, useQuoteBackend } from './backendHooks'
import type { GenerationSourceScope } from './generationSource'
import {
  STARTER_MATERIAL_EXAMPLES,
  STARTER_MATERIAL_GROUP_NAME,
  STARTER_QUOTE_GROUP_NAME,
  STARTER_QUOTE_LINES,
} from './userExperience'
import type { WorkspaceModule } from './workspaceRegistry'

type StarterMaterialBackend = Pick<ReturnType<typeof useMaterialBackend>, 'addComplexItems' | 'createGroup'>
type StarterQuoteBackend = Pick<ReturnType<typeof useQuoteBackend>, 'addQuotes' | 'createQuoteGroup'>

type LoadMaterialLibraryStarterExampleOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: StarterMaterialBackend
  data: AppData | null
  persistSettings: (partial: Partial<AppSettings>) => Promise<void>
  quoteBackend: StarterQuoteBackend
  selectQuoteGroup: (groupId: number | null) => void
  setGenerationSourceScope: Dispatch<SetStateAction<GenerationSourceScope | null>>
  setMaterialLibraryDialogOpen: Dispatch<SetStateAction<boolean>>
  setMobileView: Dispatch<SetStateAction<MobileView>>
  setNotice: (message: string) => void
  updateActiveWorkspaceModule: (module: WorkspaceModule) => void
}

/** 写入新手示例素材/语录，并把当前工作区切到新库。 */
export async function loadMaterialLibraryStarterExample({
  applyData,
  backend,
  data,
  persistSettings,
  quoteBackend,
  selectQuoteGroup,
  setGenerationSourceScope,
  setMaterialLibraryDialogOpen,
  setMobileView,
  setNotice,
  updateActiveWorkspaceModule,
}: LoadMaterialLibraryStarterExampleOptions) {
  let nextData = data
  if (!nextData) throw new Error('数据尚未加载完成')
  let materialGroup = nextData.groups.find((group) => group.name === STARTER_MATERIAL_GROUP_NAME)
  if (!materialGroup) {
    const created = await backend.createGroup(STARTER_MATERIAL_GROUP_NAME)
    materialGroup = created.data.groups.find((group) => group.name === STARTER_MATERIAL_GROUP_NAME)
      ?? created.data.groups.find((group) => group.id === created.data.activeGroupId)
  }
  if (!materialGroup) throw new Error('示例素材库创建失败')

  const savedMaterials = await backend.addComplexItems(materialGroup.id, STARTER_MATERIAL_EXAMPLES, true)
  nextData = savedMaterials.data

  let quoteGroup = nextData.quoteGroups.find((group) => group.name === STARTER_QUOTE_GROUP_NAME)
  if (!quoteGroup) {
    const createdQuoteGroup = await quoteBackend.createQuoteGroup(STARTER_QUOTE_GROUP_NAME, materialGroup.id)
    nextData = createdQuoteGroup.data
    quoteGroup = createdQuoteGroup.data.quoteGroups.find((group) => group.name === STARTER_QUOTE_GROUP_NAME)
  }
  if (quoteGroup) {
    const savedQuotes = await quoteBackend.addQuotes(
      quoteGroup.id,
      STARTER_QUOTE_LINES.join('\n'),
      true,
      materialGroup.id,
    )
    nextData = savedQuotes.data
  }

  // 中文注释：示例写进新库后，当前素材库/生成范围/语录库仍会停在空的默认库；这里一次切过去。
  const starterScope: GenerationSourceScope = {
    kind: 'group',
    categoryId: materialGroup.categoryId ?? null,
    groupId: materialGroup.id,
  }
  applyData({
    ...nextData,
    activeGroupId: materialGroup.id,
    settings: {
      ...nextData.settings,
      defaultGroupId: materialGroup.id,
      generationSourceScope: starterScope,
    },
  })
  setGenerationSourceScope(starterScope)
  if (quoteGroup) selectQuoteGroup(quoteGroup.id)
  await persistSettings({
    defaultGroupId: materialGroup.id,
    generationSourceScope: starterScope,
  })
  updateActiveWorkspaceModule('materials')
  setMobileView('materials')
  setMaterialLibraryDialogOpen(false)
  setNotice(`已载入新手示例数据：${STARTER_MATERIAL_GROUP_NAME} / ${STARTER_QUOTE_GROUP_NAME}`)
}
