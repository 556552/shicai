import type { Dispatch, SetStateAction } from 'react'
import type { ExtendedOutputFormat } from '../random'
import {
  DEFAULT_TEMPLATE,
  type AppData,
  type AppSettings,
  type ConfirmAction,
  type GenerationRuleSnapshot,
} from './appSupport'
import type { useGenerationBackend } from './backendHooks'
import { restoreGenerationSourceScope, type GenerationPreset, type GenerationSourceScope } from './generationSource'
import type { SavedGenerationRule } from './historyRuleRestore'

type PresetBackend = Pick<ReturnType<typeof useGenerationBackend>, 'deletePreset' | 'savePreset'>

type UseGenerationPresetActionsOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: PresetBackend
  applySavedGenerationRule: (entry: SavedGenerationRule) => Promise<boolean>
  createRuleSnapshot: () => GenerationRuleSnapshot
  changeGenerationSource: (scope: GenerationSourceScope) => Promise<unknown>
  persistSettings: (settings: Partial<AppSettings>) => Promise<void>
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setters: {
    setAllowRepeat: Dispatch<SetStateAction<boolean>>
    setGenerationCount: Dispatch<SetStateAction<number>>
    setIncludeIndex: Dispatch<SetStateAction<boolean>>
    setOutputFormat: Dispatch<SetStateAction<ExtendedOutputFormat>>
    setOutputTemplate: Dispatch<SetStateAction<string>>
    setPresetName: Dispatch<SetStateAction<string>>
    setSelectedPresetId: Dispatch<SetStateAction<number | null>>
  }
  setNotice: (message: string) => void
  state: {
    allowRepeat: boolean
    data: AppData | null
    generationCount: number
    generationSourceScope: GenerationSourceScope | null
    includeIndex: boolean
    materialLibraryGroups: AppData['groups']
    outputFormat: ExtendedOutputFormat
    outputTemplate: string
    presetName: string
    selectedGroupId: number | null
    selectedPreset: GenerationPreset | null
  }
}

/** 应用和持久化生成规则预设。 */
export function useGenerationPresetActions({
  applyData,
  backend,
  applySavedGenerationRule,
  createRuleSnapshot,
  changeGenerationSource,
  persistSettings,
  requestConfirm,
  runAction,
  setters,
  setNotice,
  state,
}: UseGenerationPresetActionsOptions) {
  const {
    setAllowRepeat,
    setGenerationCount,
    setIncludeIndex,
    setOutputFormat,
    setOutputTemplate,
    setPresetName,
    setSelectedPresetId,
  } = setters
  const {
    allowRepeat,
    data,
    generationCount,
    generationSourceScope,
    includeIndex,
    materialLibraryGroups,
    outputFormat,
    outputTemplate,
    presetName,
    selectedGroupId,
    selectedPreset,
  } = state

  async function applyPreset(preset: GenerationPreset) {
    const presetScope = restoreGenerationSourceScope(
      preset.sourceScope,
      materialLibraryGroups,
      data?.categories ?? [],
    )
    if (preset.sourceScope && !presetScope) {
      setNotice('预设的来源素材库已失效，请重新选择来源后保存预设')
      return
    }
    if (preset.ruleSnapshot) {
      // 历史和预设共用完整恢复链路，新增随机参数只需维护一处。
      if (!(await applySavedGenerationRule({ ...preset, groupId: preset.ruleSnapshot.groupId }))) return
    } else {
      if (presetScope && await changeGenerationSource(presetScope) === false) return
      setGenerationCount(preset.countRequested)
      setAllowRepeat(preset.allowRepeat)
      setOutputFormat(preset.outputFormat)
      setOutputTemplate(preset.outputTemplate || DEFAULT_TEMPLATE)
      setIncludeIndex(preset.includeIndex)
      void persistSettings({
        defaultAllowRepeat: preset.allowRepeat,
        defaultOutputFormat: preset.outputFormat,
        includeIndex: preset.includeIndex,
        generationSourceScope: presetScope ?? generationSourceScope,
      })
    }
    setSelectedPresetId(preset.id)
    setPresetName(preset.name)
    setNotice(`已应用规则预设：${preset.name}`)
  }

  async function savePreset() {
    const name = presetName.trim()
    if (!name) {
      setNotice('请输入预设名称')
      return
    }
    const ruleSnapshot = createRuleSnapshot()
    const sourceScope = restoreGenerationSourceScope(ruleSnapshot.sourceScope ?? generationSourceScope,
      materialLibraryGroups, data?.categories ?? [])
    if (!sourceScope) {
      setNotice('当前生成来源已失效，请重新选择范围后保存预设')
      return
    }
    await runAction(async () => {
      const result = await backend.savePreset({
        name,
        countRequested: generationCount,
        allowRepeat,
        outputFormat,
        outputTemplate,
        includeIndex,
        groupId: selectedGroupId,
        sourceScope,
        ruleSnapshot: { ...ruleSnapshot, sourceScope },
      })
      applyData(result.data)
      setSelectedPresetId(result.presetId ?? result.data?.presets.find((preset) => preset.name === name)?.id ?? null)
      setNotice(result.message)
    })
  }

  async function deletePreset() {
    if (!selectedPreset) {
      setNotice('请先选择规则预设')
      return
    }
    await runAction(async () => {
      const result = await backend.deletePreset(selectedPreset.id, selectedGroupId)
      setSelectedPresetId(null)
      setPresetName('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestDeletePreset() {
    if (!selectedPreset) {
      setNotice('请先选择规则预设')
      return
    }
    void requestConfirm({
      eyebrow: '删除规则预设',
      title: selectedPreset.name,
      description: '确认删除这个规则预设？不会影响素材、历史或当前生成结果。',
      confirmText: '确认删除',
      danger: true,
      onConfirm: deletePreset,
    })
  }

  return { applyPreset, requestDeletePreset, savePreset }
}
