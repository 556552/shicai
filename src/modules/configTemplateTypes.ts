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

export type ConfigTemplateMutationResult = {
  message: string
  templates: ConfigTemplate[]
}
