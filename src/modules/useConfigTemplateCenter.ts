import { useCallback, useEffect, useEffectEvent, useState } from 'react'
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
  type ComplexMaterialPayload,
  type InvalidationMutationResult,
  type MaterialItem,
  type MaterialGroup,
  type MobileView,
  type MutationResult,
} from './appSupport'
import type { ConfigTemplate, ConfigTemplateMutationResult, ConfigTemplateType, SceneTemplateCreation } from './configTemplateTypes'
import { subscribeServerChanges } from '../serverEvents'
import type { AutomationTaskKind, AutomationTaskPatch } from './automationTypes'
import { trackProductEvent } from './backendHooks'
import {
  nextSceneGroupName,
  normalizeSceneTemplatePackage,
  type BuiltInSceneTemplatePackage,
} from './sceneTemplatePackages'
import { ACTIVATE_WORKFLOW_EVENT } from './workflowEvents'
import type { WorkflowActivationDetail } from './workflowTypes'

type ConfigTemplateBackend = {
  applyConfigTemplate: (id: number, targetGroupId: number | null, groupId: number | null) => Promise<InvalidationMutationResult>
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
  setGenerationSource: (mixed: boolean, groupIds: number[], targetGroupId?: number, persist?: boolean) => void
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
}

type SceneTemplateBackend = {
  addComplexItems: (groupId: number, entries: ComplexMaterialPayload[], autoDeduplicate?: boolean) => Promise<MutationResult>
  createGroup: (name: string) => Promise<MutationResult>
  saveGroupDisplayConfig: (id: number, displayConfig: MaterialGroupDisplayConfig) => Promise<InvalidationMutationResult>
  updateAutomationTask: (kind: AutomationTaskKind, patch: AutomationTaskPatch) => Promise<unknown>
}

type UseConfigTemplateCenterParams = {
  active: boolean
  activeGroupDisplayConfig: MaterialGroupDisplayConfig | null
  backend: ConfigTemplateBackend
  currentRandomConfig: () => Record<string, unknown>
  groups: MaterialGroup[]
  loadGroupData: (groupId: number) => Promise<boolean>
  openDocumentImport: () => void
  random: RandomTemplateContext
  runAction: (action: () => Promise<void>) => Promise<boolean>
  sceneBackend: SceneTemplateBackend
  selectedGroup: MaterialGroup | null
  selectedGroupId: number | null
  selectGroup: (groupId: number) => Promise<boolean>
  setMobileView: (view: MobileView) => void
  setNotice: (message: string) => void
  statusOk: boolean
  updateActiveWorkspaceModule: (module: 'generator' | 'materials' | 'memory') => void
  applyData: (data: AppData | null | undefined) => void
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
  active,
  activeGroupDisplayConfig,
  backend,
  currentRandomConfig,
  groups,
  loadGroupData,
  openDocumentImport,
  random,
  runAction,
  sceneBackend,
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
  const [activeType, setActiveType] = useState<ConfigTemplateType>('scene')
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
    if (!active) return
    const refreshTimer = window.setTimeout(() => {
      void refresh()
    })
    return () => window.clearTimeout(refreshTimer)
  }, [active, refresh])

  useEffect(() => {
    if (!active || !statusOk) return
    return subscribeServerChanges(['config-templates'], () => {
      void refresh()
    })
  }, [active, refresh, statusOk])

  function applyRandomConfig(config: Record<string, unknown>, additionalGroupId?: number, persistSource = true) {
    const knownGroupIds = new Set(groups.map((group) => group.id))
    if (additionalGroupId) knownGroupIds.add(additionalGroupId)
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
    const selectedGroupIds = nextActiveGroupIds.length
      ? nextActiveGroupIds
      : Object.keys(nextGroupRatios).map(Number).filter((id) => knownGroupIds.has(id))
    const mixed = templateBoolean(config.useMixedGroups, random.useMixedGroups)
    random.setSelectedMixedGroupIds(new Set(
      selectedGroupIds,
    ))
    random.setGenerationSource(mixed, selectedGroupIds, additionalGroupId, persistSource)
  }

  const activateWorkflowInstance = useEffectEvent(async (detail: WorkflowActivationDetail) => {
    const instance = detail?.instance
    if (!instance?.groupId) return
    // 工作流安装会新建素材库；先完成主数据交接，再切换视图，避免短暂引用尚未载入的 ID。
    if (!(await loadGroupData(instance.groupId))) {
      setNotice(`工作流“${instance.name}”已创建，但素材库暂时无法载入`)
      return
    }
    const randomConfig = templateRecord(instance.config.random)
    // 安装事务已经持久化设置；这里只切换本地视图，避免用安装前状态覆盖场景默认值。
    if (Object.keys(randomConfig).length) applyRandomConfig(randomConfig, instance.groupId, false)
    const importConfig = templateRecord(instance.config.import)
    if (Object.keys(importConfig).length) upsertDocumentImportPreset(`${instance.name} · 导入`, importConfig)
    const workspace = detail.action === 'memory' ? 'memory' : detail.action === 'generator' ? 'generator' : 'materials'
    updateActiveWorkspaceModule(workspace)
    setMobileView(workspace)
    setNotice(`已打开工作流“${instance.name}”`)
    if (detail.action === 'import') window.setTimeout(openDocumentImport)
  })

  useEffect(() => {
    const activate = (event: Event) => void activateWorkflowInstance(
      (event as CustomEvent<WorkflowActivationDetail>).detail,
    )
    window.addEventListener(ACTIVATE_WORKFLOW_EVENT, activate)
    return () => window.removeEventListener(ACTIVATE_WORKFLOW_EVENT, activate)
  }, [])

  async function saveCurrent(templateType: ConfigTemplateType, name: string) {
    return runAction(async () => {
      let config: Record<string, unknown>
      let sourceGroupId: number | null = selectedGroupId
      if (templateType === 'scene') {
        throw new Error('场景模板包请从场景目录保存或复制后修改')
      } else if (templateType === 'random') {
        config = currentRandomConfig()
      } else if (templateType === 'display') {
        if (!selectedGroup || !activeGroupDisplayConfig) throw new Error('请先选择素材库')
        sourceGroupId = selectedGroup.id
        config = editableDisplayConfig(activeGroupDisplayConfig)
      } else if (templateType === 'import') {
        config = {
          ...DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG,
          selectedTargetGroupId: selectedGroupId,
          version: 1,
        }
      } else {
        throw new Error('学习方法请在学习中心管理')
      }
      const result = await backend.saveConfigTemplate(templateType, name, null, config, sourceGroupId)
      setTemplates(result.templates)
      setNotice(result.message)
    })
  }

  async function saveScenePackage(
    name: string,
    description: string | null,
    config: Record<string, unknown>,
  ) {
    return runAction(async () => {
      const normalized = normalizeSceneTemplatePackage(config)
      if (!normalized) throw new Error('场景模板包缺少有效的素材库名称')
      const result = await backend.saveConfigTemplate('scene', name, description, normalized, null)
      setTemplates(result.templates)
      setNotice(result.message)
    })
  }

  async function applyScenePackage(
    scene: Pick<BuiltInSceneTemplatePackage, 'name' | 'description' | 'config'>,
    targetGroupId: number | null,
    creation?: SceneTemplateCreation,
  ) {
    return runAction(async () => {
      const config = normalizeSceneTemplatePackage(scene.config)
      if (!config) throw new Error('场景模板包格式无效')
      let groupId = targetGroupId
      if (groupId === null) {
        const groupName = creation ? creation.name.trim() : nextSceneGroupName(config.material.groupName, groups)
        if (!groupName) throw new Error('请填写素材库名称')
        const created = await sceneBackend.createGroup(groupName)
        groupId = created.data.activeGroupId
        // 建库与应用配置分开记录；后续失败时保留库 ID，重试不会再建一个同名库。
        if (groupId) {
          creation?.onCreated(groupId)
          applyData(created.data)
        }
      }
      if (!groupId) throw new Error('场景素材库创建失败')

      if (config.material.seedItems.length) {
        const entries: ComplexMaterialPayload[] = config.material.seedItems.map((item, index) => ({
          title: item.title,
          text: item.text,
          tags: item.tags,
          sourceMeta: {
            source: 'scene_template',
            sceneId: config.sceneId,
            sceneName: scene.name,
            seedIndex: index + 1,
          },
          images: [],
        }))
        await sceneBackend.addComplexItems(groupId, entries, true)
      }

      const displayed = await sceneBackend.saveGroupDisplayConfig(groupId, config.display)

      const componentName = scene.name.trim().slice(0, 96) || config.material.groupName
      const portableRandomConfig = {
        ...config.random,
        groupId: null,
        groupRatios: {},
        activeMixedGroupIds: [],
        useMixedGroups: false,
      }
      await backend.saveConfigTemplate('random', `${componentName} · 随机`, scene.description, portableRandomConfig, groupId)
      await backend.saveConfigTemplate('display', `${componentName} · 展示`, scene.description, config.display, groupId)
      const templateResult = await backend.saveConfigTemplate('import', `${componentName} · 导入`, scene.description, config.import, groupId)
      setTemplates(templateResult.templates)

      upsertDocumentImportPreset(`${componentName} · 导入`, config.import)
      for (const automation of config.automation) {
        const targetPatch: AutomationTaskPatch = {
          ...automation.patch,
          ...(automation.kind === 'generate' ? { generationTargetGroupId: groupId } : {}),
          ...(automation.kind === 'directory_import' ? { directoryTargetGroupId: groupId } : {}),
        }
        await sceneBackend.updateAutomationTask(automation.kind, targetPatch)
      }

      applyRandomConfig({
        ...config.random,
        groupId,
        groupRatios: { [groupId]: 1 },
        activeMixedGroupIds: [groupId],
        useMixedGroups: false,
      }, groupId)
      applyData(displayed.data)
      updateActiveWorkspaceModule('generator')
      setMobileView('generator')
      trackProductEvent('scene_template_applied', { featureKey: config.sceneId })
      setNotice(`场景模板包“${scene.name}”已应用；自动化参数已预设，任务保持原启用状态`)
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

  async function apply(template: ConfigTemplate, targetGroupId: number | null, creation?: SceneTemplateCreation) {
    if (template.templateType === 'scene') {
      const config = normalizeSceneTemplatePackage(template.config)
      if (!config) {
        setNotice('场景模板包格式无效')
        return false
      }
      return applyScenePackage({
        name: template.name,
        description: template.description ?? '',
        config,
      }, targetGroupId, creation)
    }
    if (template.templateType === 'display') {
      return runAction(async () => {
        const result = await backend.applyConfigTemplate(template.id, targetGroupId, selectedGroupId)
        applyData(result.data)
        setNotice(result.message)
      })
    }
    if (template.templateType === 'random') {
      if (targetGroupId && targetGroupId !== selectedGroupId && !(await selectGroup(targetGroupId))) return false
      const nextGroupId = targetGroupId ?? selectedGroupId
      applyRandomConfig(template.config, nextGroupId ?? undefined)
      updateActiveWorkspaceModule('generator')
      setMobileView('generator')
      setNotice('随机模板已应用')
      return true
    }
    if (template.templateType === 'learning') {
      setNotice('学习方法已保存，请前往学习中心使用')
      updateActiveWorkspaceModule('memory')
      setMobileView('memory')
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
    applyRandomConfig,
    apply,
    copy,
    remove,
    refresh,
    applyScenePackage,
    saveCurrent,
    saveScenePackage,
    setActiveType,
    templates,
  }
}
