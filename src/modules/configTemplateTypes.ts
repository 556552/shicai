export type ConfigTemplateType = 'scene' | 'random' | 'display' | 'import' | 'learning'

export type ConfigTemplate = {
  id: number
  templateType: ConfigTemplateType
  name: string
  description: string | null
  config: Record<string, unknown>
  sourceGroupId: number | null
  createdAt: string | null
  updatedAt: string | null
}

// 场景新建由调用方确认名称，并记录已经创建的库供失败重试继续使用。
export type SceneTemplateCreation = {
  name: string
  onCreated: (groupId: number) => void
}

export type ConfigTemplateMutationResult = {
  message: string
  templates: ConfigTemplate[]
}
