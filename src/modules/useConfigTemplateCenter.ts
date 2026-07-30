import { useCallback, useEffect, useState } from 'react'
import type { ExtendedOutputFormat } from '../random'
import type { RandomExcludeScope, RandomFairnessMode, RandomWeightMode } from '../randomEngine'
import type { MaterialGroupDisplayConfig } from '../displayEngine'
import {
  DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG,
  upsertDocumentImportPreset,
} from '../documentImportPresets'
import {
  DEFAULT_TEMPLATE,
  MAX_GENERATION_COUNT,
  editableDisplayConfig,
  errorMessage,
  normalizedWeight,
  type AppData,
  type MaterialItem,
  type MaterialGroup,
  type MobileView,
  type MutationResult,
} from './appSupport'
import type { ConfigTemplate, ConfigTemplateMutationResult, ConfigTemplateType } from './configTemplateTypes'
import { subscribeServerChanges } from '../serverEvents'

type ConfigTemplateBackend = {
  applyConfigTemplate: (id: number, targetGroupId: number | null, groupId: number | null) => Promise<MutationResult>
  copyConfigTemplate: (id: number) => Promise<ConfigTemplateMutationResult>
  deleteConfigTemplate: (id: number) => Promise<ConfigTemplateMutationResult>
  loadConfigTemplates: () => Promise<ConfigTemplate[]>
  saveConfigTemplate: (
    templateType: ConfigTemplateType,
    name: string,
    description: string | null,
    config: Record<string, unknown>,
    sourceGroupId: number | null,
  ) => Promise<ConfigTemplateMutationResult>
}

type RandomTemplateContext = {
  allowRepeat: boolean
  generationCount: number
  includeIndex: boolean
  outputFormat: ExtendedOutputFormat
  outputTemplate: string
  randomCooldownRounds: number
  randomExcludeScope: RandomExcludeScope
  randomFairnessMode: RandomFairnessMode
  randomLongMissedBoost: number
  randomMaxBoost: number
  randomPityAfterMisses: number
  randomRecentPenalty: number
  randomWeightMode: RandomWeightMode
  useMixedGroups: boolean
  setAllowRepeat: (value: boolean) => void
  setExcludePreviousResult: (value: boolean) => void
  setGenerationCount: (value: number) => void
  setGroupQuotas: (value: Record<number, number>) => void
  setGroupRatios: (value: Record<number, number>) => void
  setIncludeIndex: (value: boolean) => void
  setOutputFormat: (value: ExtendedOutputFormat) => void
  setOutputTemplate: (value: string) => void
  setRandomCooldownRounds: (value: number) => void
  setRandomExcludeScope: (value: RandomExcludeScope) => void
  setRandomFairnessMode: (value: RandomFairnessMode) => void
  setRandomLongMissedBoost: (value: number) => void
  setRandomMaxBoost: (value: number) => void
  setRandomPityAfterMisses: (value: number) => void
  setRandomRecentPenalty: (value: number) => void
  setRandomSeed: (value: string) => void
  setRandomTagFilter: (value: string) => void
  setRandomTagQuotaText: (value: string) => void
  setRandomTypeFilter: (value: MaterialItem['itemType'] | '') => void
  setRandomTypeQuotaText: (value: string) => void
  setRandomWeightMode: (value: RandomWeightMode) => void
  setRecentHistoryExcludeCount: (value: number) => void
  setSelectedMixedGroupIds: (value: Set<number>) => void
  setUseMixedGroups: (value: boolean) => void
}

type UseConfigTemplateCenterParams = {
  activeGroupDisplayConfig: MaterialGroupDisplayConfig | null
  backend: ConfigTemplateBackend
  currentRandomConfig: () => Record<string, unknown>
  groups: MaterialGroup[]
  openDocumentImport: () => void
  random: RandomTemplateContext
  runAction: (action: () => Promise<void>) => Promise<boolean>
  selectedGroup: MaterialGroup | null
  selectedGroupId: number | null
  selectGroup: (groupId: number) => Promise<boolean>
  setMobileView: (view: MobileView) => void
  setNotice: (message: string) => void
  statusOk: boolean
  updateActiveWorkspaceModule: (module: 'generator') => void
  applyData: (data: AppData) => void
}

const TEMPLATE_OUTPUT_FORMATS = new Set<ExtendedOutputFormat>(['lines', 'comma', 'space', 'tab', 'table', 'template'])
const TEMPLATE_RANDOM_WEIGHT_MODES = new Set<RandomWeightMode>(['item', 'groupRatio', 'equal'])
const TEMPLATE_RANDOM_FAIRNESS_MODES = new Set<RandomFairnessMode>(['off', 'cooldown', 'decay', 'pity', 'balanced'])
const TEMPLATE_RANDOM_EXCLUDE_SCOPES = new Set<RandomExcludeScope>(['itemId', 'uniqueKey', 'both'])
const TEMPLATE_MATERIAL_ITEM_TYPES = new Set<MaterialItem['itemType']>(['text', 'image', 'gallery', 'mixed'])

function templateRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function templateString(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback
}

function templateBoolean(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback
}

function templateNumber(value: unknown, fallback: number, min?: number, max?: number) {
  const next = Number(value)
  if (!Number.isFinite(next)) return fallback
  return Math.min(max ?? next, Math.max(min ?? next, next))
}

function templateNumberRecord(value: unknown) {
  const source = templateRecord(value)
  return Object.fromEntries(
    Object.entries(source)
      .map(([key, entry]) => [Number(key), normalizedWeight(Number(entry))] as const)
      .filter(([key, entry]) => Number.isFinite(key) && entry > 0),
  )
}

function templateNumberList(value: unknown) {
  return Array.isArray(value)
    ? value.map((entry) => Number(entry)).filter((entry) => Number.isFinite(entry) && entry > 0)
    : []
}

// 中文注释：模板中心编排从 App 拆出，避免 App 继续增加状态和副作用预算。
export function useConfigTemplateCenter({
  activeGroupDisplayConfig,
  backend,
  currentRandomConfig,
  groups,
  openDocumentImport,
  random,
  runAction,
  selectedGroup,
  selectedGroupId,
  selectGroup,
  setMobileView,
  setNotice,
  statusOk,
  updateActiveWorkspaceModule,
  applyData,
}: UseConfigTemplateCenterParams) {
  const [templates, setTemplates] = useState<ConfigTemplate[]>([])
  const [activeType, setActiveType] = useState<ConfigTemplateType>('random')
  const refresh = useCallback(async () => {
    if (!statusOk) {
      setTemplates([])
      return false
    }
    try {
      setTemplates(await backend.loadConfigTemplates())
      return true
    } catch (error) {
      setNotice(errorMessage(error))
      return false
    }
  }, [backend, setNotice, statusOk])

  useEffect(() => {
    const refreshTimer = window.setTimeout(() => {
      void refresh()
    })
    return () => window.clearTimeout(refreshTimer)
  }, [refresh])

  useEffect(() => {
    if (!statusOk) return
    return subscribeServerChanges(['config-templates'], () => {
      void refresh()
    })
  }, [refresh, statusOk])

  function applyRandomConfig(config: Record<string, unknown>) {
    const knownGroupIds = new Set(groups.map((group) => group.id))
    const nextOutputFormat = templateString(config.outputFormat, random.outputFormat) as ExtendedOutputFormat
    const nextWeightMode = templateString(config.randomWeightMode, random.randomWeightMode) as RandomWeightMode
    const nextFairnessMode = templateString(
      config.randomFairnessMode,
      templateString(templateRecord(config.randomFairnessConfig).mode, random.randomFairnessMode),
    ) as RandomFairnessMode
    const nextExcludeScope = templateString(config.randomExcludeScope, random.randomExcludeScope) as RandomExcludeScope
    const nextTypeFilter = templateString(config.randomTypeFilter, '') as MaterialItem['itemType'] | ''
    const fairnessConfig = templateRecord(config.randomFairnessConfig)
    const nextGroupRatios = templateNumberRecord(config.groupRatios)
    const nextActiveGroupIds = templateNumberList(config.activeMixedGroupIds).filter((id) => knownGroupIds.has(id))
    random.setGenerationCount(Math.floor(templateNumber(config.countRequested, random.generationCount, 1, MAX_GENERATION_COUNT)))
    random.setAllowRepeat(templateBoolean(config.allowRepeat, random.allowRepeat))
    random.setIncludeIndex(templateBoolean(config.includeIndex, random.includeIndex))
    random.setOutputFormat(TEMPLATE_OUTPUT_FORMATS.has(nextOutputFormat) ? nextOutputFormat : random.outputFormat)
    random.setOutputTemplate(templateString(config.outputTemplate, random.outputTemplate) || DEFAULT_TEMPLATE)
    random.setUseMixedGroups(templateBoolean(config.useMixedGroups, random.useMixedGroups))
    random.setGroupRatios(nextGroupRatios)
    random.setRandomSeed(templateString(config.randomSeed, ''))
    random.setRandomWeightMode(TEMPLATE_RANDOM_WEIGHT_MODES.has(nextWeightMode) ? nextWeightMode : random.randomWeightMode)
    random.setRandomFairnessMode(TEMPLATE_RANDOM_FAIRNESS_MODES.has(nextFairnessMode) ? nextFairnessMode : random.randomFairnessMode)
    random.setRandomCooldownRounds(Math.floor(templateNumber(fairnessConfig.cooldownRounds, random.randomCooldownRounds, 0, 200)))
    random.setRandomRecentPenalty(templateNumber(fairnessConfig.recentPenalty, random.randomRecentPenalty, 0, 1))
    random.setRandomPityAfterMisses(Math.floor(templateNumber(fairnessConfig.pityAfterMisses, random.randomPityAfterMisses, 1, 10000)))
    random.setRandomLongMissedBoost(templateNumber(fairnessConfig.longMissedBoost, random.randomLongMissedBoost, 0, 10))
    random.setRandomMaxBoost(templateNumber(fairnessConfig.maxBoost, random.randomMaxBoost, 1, 100))
    random.setRandomTagFilter(templateString(config.randomTagFilter, ''))
    random.setRandomTypeFilter(nextTypeFilter && TEMPLATE_MATERIAL_ITEM_TYPES.has(nextTypeFilter) ? nextTypeFilter : '')
    random.setRandomTagQuotaText(templateString(config.randomTagQuotaText, ''))
    random.setRandomTypeQuotaText(templateString(config.randomTypeQuotaText, ''))
    random.setGroupQuotas(templateNumberRecord(config.randomGroupQuotas))
    random.setRecentHistoryExcludeCount(Math.floor(templateNumber(config.recentHistoryExcludeCount, 0, 0, 200)))
    random.setExcludePreviousResult(templateBoolean(config.excludePreviousResult, false))
    random.setRandomExcludeScope(TEMPLATE_RANDOM_EXCLUDE_SCOPES.has(nextExcludeScope) ? nextExcludeScope : random.randomExcludeScope)
    random.setSelectedMixedGroupIds(new Set(
      nextActiveGroupIds.length
        ? nextActiveGroupIds
        : Object.keys(nextGroupRatios).map(Number).filter((id) => knownGroupIds.has(id)),
    ))
  }

  async function saveCurrent(templateType: ConfigTemplateType, name: string) {
    return runAction(async () => {
      let config: Record<string, unknown>
      let sourceGroupId: number | null = selectedGroupId
      if (templateType === 'random') {
        config = currentRandomConfig()
      } else if (templateType === 'display') {
        if (!selectedGroup || !activeGroupDisplayConfig) throw new Error('请先选择素材库')
        sourceGroupId = selectedGroup.id
        config = editableDisplayConfig(activeGroupDisplayConfig) as Record<string, unknown>
      } else {
        config = {
          ...DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG,
          selectedTargetGroupId: selectedGroupId,
          version: 1,
        }
      }
      const result = await backend.saveConfigTemplate(templateType, name, null, config, sourceGroupId)
      setTemplates(result.templates)
      setNotice(result.message)
    })
  }

  async function copy(template: ConfigTemplate) {
    return runAction(async () => {
      const result = await backend.copyConfigTemplate(template.id)
      setTemplates(result.templates)
      setNotice(result.message)
    })
  }

  async function remove(template: ConfigTemplate) {
    return runAction(async () => {
      const result = await backend.deleteConfigTemplate(template.id)
      setTemplates(result.templates)
      setNotice(result.message)
    })
  }

  async function apply(template: ConfigTemplate, targetGroupId: number | null) {
    if (template.templateType === 'display') {
      return runAction(async () => {
        const result = await backend.applyConfigTemplate(template.id, targetGroupId, selectedGroupId)
        applyData(result.data)
        setNotice(result.message)
      })
    }
    if (template.templateType === 'random') {
      if (targetGroupId && targetGroupId !== selectedGroupId && !(await selectGroup(targetGroupId))) return false
      applyRandomConfig(template.config)
      updateActiveWorkspaceModule('generator')
      setMobileView('generator')
      setNotice('随机模板已应用')
      return true
    }
    const installed = upsertDocumentImportPreset(template.name, template.config)
    if (!installed) {
      setNotice('导入模板格式无效')
      return false
    }
    openDocumentImport()
    setNotice(`导入模板已安装：${installed.name}`)
    return true
  }

  return {
    activeType,
    apply,
    copy,
    remove,
    refresh,
    saveCurrent,
    setActiveType,
    templates,
  }
}
