import { useMemo } from 'react'
import { parseCustomFieldFilterText, parseCustomFieldQuotaText } from '../customFields'
import {
  inspectRandomSelectionPool,
  type RandomCandidateFilters,
  type RandomExcludeScope,
  type RandomFairnessMode,
  type RandomFairnessRule,
  type RandomSelectionRule,
  type RandomWeightMode,
} from '../randomEngine'
import {
  errorMessage,
  materialRandomCandidates,
  MAX_GENERATION_COUNT,
  type AppData,
  type MaterialItem,
} from './appSupport'
import { type PoolRiskState } from './appRuntimeConstants'
import {
  normalizedFilterText,
  parseQuotaText,
  positiveQuotaEntries,
  type RandomQuotaRule,
} from './appStateHelpers'
import { generationSourceGroupIds, isMixedGenerationSource, type GenerationSourceScope } from './generationSource'
import type { SmartView } from './smartViews'

type UseRandomGenerationRulesOptions = {
  allowRepeat: boolean
  data: AppData | null
  enabledItems: MaterialItem[]
  excludePreviousResult: boolean
  generationCount: number
  generationSourceScope: GenerationSourceScope | null
  groupQuotas: Record<number, number>
  groupRatios: Record<number, number>
  lastGeneratedItemIds: Set<number>
  lastGeneratedUniqueKeys: Set<string>
  randomCooldownRounds: number
  randomCustomFieldFilterText: string
  randomCustomFieldQuotaText: string
  randomExcludeScope: RandomExcludeScope
  randomFairnessMode: RandomFairnessMode
  randomLongMissedBoost: number
  randomMaxBoost: number
  randomPityAfterMisses: number
  randomRecentPenalty: number
  randomTagFilter: string
  randomTagQuotaText: string
  randomTypeFilter: '' | MaterialItem['itemType']
  randomTypeQuotaText: string
  randomWeightMode: RandomWeightMode
  recentHistoryExcludeCount: number
  selectedGroupFieldSchema: AppData['groups'][number]['fieldSchema']
  selectedMixedGroupIds: Set<number>
  smartViews: SmartView[]
}

/** Keeps the generator's derived rules and pool diagnostics outside the application shell. */
export function useRandomGenerationRules({
  allowRepeat,
  data,
  enabledItems,
  excludePreviousResult,
  generationCount,
  generationSourceScope,
  groupQuotas,
  groupRatios,
  lastGeneratedItemIds,
  lastGeneratedUniqueKeys,
  randomCooldownRounds,
  randomCustomFieldFilterText,
  randomCustomFieldQuotaText,
  randomExcludeScope,
  randomFairnessMode,
  randomLongMissedBoost,
  randomMaxBoost,
  randomPityAfterMisses,
  randomRecentPenalty,
  randomTagFilter,
  randomTagQuotaText,
  randomTypeFilter,
  randomTypeQuotaText,
  randomWeightMode,
  recentHistoryExcludeCount,
  selectedGroupFieldSchema,
  selectedMixedGroupIds,
  smartViews,
}: UseRandomGenerationRulesOptions) {
  const isSmartViewSource = generationSourceScope?.kind === 'smartView'
  const smartViewSourceId = isSmartViewSource ? generationSourceScope.smartViewId : null
  const useMixedGroups = isMixedGenerationSource(generationSourceScope)
  const randomFairnessRule = useMemo<RandomFairnessRule>(() => (
    randomFairnessMode === 'off'
      ? { enabled: false, mode: 'off' }
      : {
          enabled: true,
          mode: randomFairnessMode,
          cooldownRounds: randomCooldownRounds,
          recentPenalty: randomRecentPenalty,
          pityAfterMisses: randomPityAfterMisses,
          longMissedBoost: randomLongMissedBoost,
          maxBoost: randomMaxBoost,
        }
  ), [
    randomCooldownRounds,
    randomFairnessMode,
    randomLongMissedBoost,
    randomMaxBoost,
    randomPityAfterMisses,
    randomRecentPenalty,
  ])
  const randomBaseFilters = useMemo<RandomCandidateFilters>(() => {
    const tags = randomTagFilter ? [normalizedFilterText(randomTagFilter)] : []
    const itemTypes = randomTypeFilter ? [randomTypeFilter] : []
    const customFields = parseCustomFieldFilterText(randomCustomFieldFilterText, selectedGroupFieldSchema)
    return {
      ...(generationSourceScope?.itemSelection?.mode === 'selected' ? { itemIds: generationSourceScope.itemSelection.itemIds } : {}),
      ...(tags.length ? { tags } : {}),
      ...(itemTypes.length ? { itemTypes } : {}),
      ...(customFields.length ? { customFields } : {}),
    }
  }, [generationSourceScope, randomCustomFieldFilterText, randomTagFilter, randomTypeFilter, selectedGroupFieldSchema])
  const effectiveSelectedMixedGroupIds = useMemo(
    () => generationSourceScope?.kind === 'custom' ? new Set(generationSourceScope.groupIds) : selectedMixedGroupIds,
    [generationSourceScope, selectedMixedGroupIds],
  )
  const activeMixedGroupIds = useMemo(() => {
    if (generationSourceScope?.kind === 'smartView') {
      const scopedIds = smartViews.find((view) => view.id === generationSourceScope.smartViewId)?.rule.groupIds ?? []
      const allowedIds = scopedIds.length ? new Set(scopedIds) : null
      return (data?.groups ?? [])
        .filter((group) => (!allowedIds || allowedIds.has(group.id)) && (group.enabledCount ?? 0) > 0)
        .map((group) => group.id)
    }
    return generationSourceGroupIds(generationSourceScope, data?.groups ?? [], data?.categories ?? [], groupRatios, effectiveSelectedMixedGroupIds)
  }, [data, effectiveSelectedMixedGroupIds, generationSourceScope, groupRatios, smartViews])
  const generationWeightMode: RandomWeightMode = generationSourceScope?.kind === 'custom'
    ? 'groupRatio'
    : randomWeightMode
  const randomQuotaRules = useMemo<RandomQuotaRule[]>(() => {
    const activeGroupIds = new Set(activeMixedGroupIds)
    const groupNames = new Map((data?.groups ?? []).map((group) => [group.id, group.name]))
    const groupRules = useMixedGroups
      ? positiveQuotaEntries(groupQuotas)
          .filter(([groupId]) => activeGroupIds.has(groupId))
          .map(([groupId, count]) => ({
            scope: 'group' as const,
            value: groupId,
            count,
            label: groupNames.get(groupId) ?? `素材库 ${groupId}`,
          }))
      : []
    return [
      ...groupRules,
      ...parseQuotaText(randomTagQuotaText, 'tag'),
      ...parseQuotaText(randomTypeQuotaText, 'type'),
      ...parseCustomFieldQuotaText(randomCustomFieldQuotaText, selectedGroupFieldSchema).map((quota) => ({
        scope: 'custom' as const,
        value: quota.filter,
        count: quota.count,
        label: quota.label,
      })),
    ]
  }, [activeMixedGroupIds, data?.groups, groupQuotas, randomCustomFieldQuotaText, randomTagQuotaText, randomTypeQuotaText, selectedGroupFieldSchema, useMixedGroups])
  const randomQuotaTotal = randomQuotaRules.reduce((sum, rule) => sum + rule.count, 0)
  const randomQuotaSummary = randomQuotaRules.length
    ? `配额 ${randomQuotaRules.map((rule) => `${rule.label} ${rule.count}`).join('、')}`
    : ''
  const randomRuleForInspection = useMemo<RandomSelectionRule>(() => ({
    count: Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1)),
    allowRepeat,
    weightMode: generationWeightMode,
    groupRatios: generationSourceScope?.kind === 'custom' ? groupRatios : undefined,
    filters: randomBaseFilters,
    excludePrevious: excludePreviousResult || recentHistoryExcludeCount > 0,
    excludeScope: randomExcludeScope,
    fairness: randomFairnessRule,
  }), [
    allowRepeat,
    excludePreviousResult,
    generationCount,
    groupRatios,
    randomBaseFilters,
    randomExcludeScope,
    randomFairnessRule,
    recentHistoryExcludeCount,
    generationSourceScope?.kind,
    generationWeightMode,
  ])
  const randomPoolRisk = useMemo<PoolRiskState>(() => {
    const warnings: string[] = []
    const errors: string[] = []
    const requestedCount = Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1))
    const serverReady = data?.status.ok ?? false
    if (requestedCount > MAX_GENERATION_COUNT) errors.push(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
    if (randomQuotaTotal > requestedCount) errors.push(`配额合计 ${randomQuotaTotal} 条，超过生成数量 ${requestedCount} 条`)
    if (recentHistoryExcludeCount > 0 && !serverReady) warnings.push('最近 N 次排除需要服务端历史，离线时只会排除本次会话结果')

    const path = generationSourceScope?.selectionPath
    if (path && (!(data?.groups.some((group) => group.id === path.libraryId)) || path.moduleId != null && !data?.groups.some((group) => group.id === path.moduleId && group.parentGroupId === path.libraryId))) errors.push('生成路径已变化，请重新选择素材库和模块')
    if (generationSourceScope?.kind === 'group' && !data?.groups.some((group) => group.id === generationSourceScope.groupId)) errors.push('生成来源素材库已失效，请重新选择范围')

    if (generationSourceScope?.itemSelection?.mode === 'selected') {
      const selectedCount = generationSourceScope.itemSelection.itemIds.length
      if (!selectedCount) errors.push('请先选择参与随机的素材，或切换为全部素材')
      if (!allowRepeat && requestedCount > selectedCount) errors.push(`不重复模式最多从已选素材中生成 ${selectedCount} 条`)
      warnings.push('指定素材的归属、状态和去重数量将在服务端重新校验')
      return { availableCount: selectedCount, uniqueCount: selectedCount, warnings, errors }
    }

    if (isSmartViewSource) {
      const view = smartViews.find((entry) => entry.id === smartViewSourceId)
      const availableCount = view?.itemCount ?? 0
      if (!view) errors.push('智能集合不存在或已被删除')
      else if (!availableCount) errors.push('当前智能集合没有可用素材')
      if (randomQuotaRules.some((rule) => rule.scope !== 'group')) warnings.push('标签/类型配额会在智能集合结果中继续校验')
      if (!allowRepeat && requestedCount > availableCount && !randomQuotaRules.length) warnings.push('不重复数量可能超过智能集合可用池')
      return { availableCount, uniqueCount: availableCount, warnings, errors }
    }

    if (useMixedGroups) {
      const activeGroupIds = new Set(activeMixedGroupIds)
      const activeGroups = (data?.groups ?? []).filter((group) => activeGroupIds.has(group.id))
      const availableCount = activeGroups.reduce((sum, group) => sum + (group.enabledCount ?? 0), 0)
      if (!activeGroups.length) errors.push(
        generationSourceScope?.kind === 'category'
          ? '当前大类没有可用素材库'
          : '请至少选择一个自定义素材库',
      )
      if (randomQuotaRules.some((rule) => rule.scope !== 'group')) warnings.push('标签/类型配额会在服务端素材池中校验')
      if (!allowRepeat && requestedCount > availableCount && !randomQuotaRules.length) warnings.push('不重复数量可能超过混合素材库可用池')
      return { availableCount, uniqueCount: availableCount, warnings, errors }
    }

    // 逐层来源切换后管理分页可能尚未载入；完整池与去重仍由服务端校验。
    if (generationSourceScope?.kind === 'group' && generationSourceScope.selectionPath) {
      const availableCount = data?.groups.find((group) => group.id === generationSourceScope.groupId)?.enabledCount ?? 0
      if (!availableCount) errors.push('当前素材库没有可用素材')
      warnings.push('逐层生成使用完整素材池，过滤和去重数量将在服务端校验')
      return { availableCount, uniqueCount: availableCount, warnings, errors }
    }

    const previousState = {
      selectedItemIds: [...lastGeneratedItemIds],
      selectedUniqueKeys: [...lastGeneratedUniqueKeys],
    }
    try {
      const inspected = inspectRandomSelectionPool(
        randomRuleForInspection,
        materialRandomCandidates(enabledItems, data?.groups),
        previousState,
      )
      const hasPartialMaterialPage = Boolean(data?.materialPage?.hasMore)
      if (hasPartialMaterialPage) warnings.push('当前只载入部分素材，服务端生成会使用完整素材池')
      if (!allowRepeat && requestedCount > inspected.uniqueCandidateCount) {
        if (hasPartialMaterialPage) warnings.push(`已载入素材去重后只有 ${inspected.uniqueCandidateCount} 条，完整素材池会在服务端校验`)
        else errors.push(`不重复模式最多生成 ${inspected.uniqueCandidateCount} 条`)
      }
      if (inspected.diagnostics.filterExcludedCount > 0) warnings.push(`过滤条件排除了 ${inspected.diagnostics.filterExcludedCount} 条素材`)
      if (inspected.diagnostics.previousExcludedCount > 0) warnings.push(`排除规则已移除 ${inspected.diagnostics.previousExcludedCount} 条近期素材`)
      return {
        availableCount: inspected.candidateCount,
        uniqueCount: inspected.uniqueCandidateCount,
        warnings,
        errors,
      }
    } catch (error) {
      errors.push(errorMessage(error))
      return { availableCount: 0, uniqueCount: 0, warnings, errors }
    }
  }, [
    activeMixedGroupIds,
    allowRepeat,
    data,
    enabledItems,
    generationCount,
    lastGeneratedItemIds,
    lastGeneratedUniqueKeys,
    randomQuotaRules,
    randomQuotaTotal,
    randomRuleForInspection,
    recentHistoryExcludeCount,
    generationSourceScope,
    isSmartViewSource,
    smartViewSourceId,
    smartViews,
    useMixedGroups,
  ])

  const availableUniqueValueCount = useMemo(
    () =>
      inspectRandomSelectionPool(
        {
          count: 1,
          allowRepeat: false,
          weightMode: generationWeightMode,
          groupRatios: generationSourceScope?.kind === 'custom' ? groupRatios : undefined,
          filters: randomBaseFilters,
          excludePrevious: excludePreviousResult || recentHistoryExcludeCount > 0,
          excludeScope: randomExcludeScope,
          fairness: randomFairnessRule,
        },
        materialRandomCandidates(enabledItems, data?.groups),
        {
          selectedItemIds: [...lastGeneratedItemIds],
          selectedUniqueKeys: [...lastGeneratedUniqueKeys],
        },
      ).uniqueCandidateCount,
    [
      enabledItems,
      data?.groups,
      excludePreviousResult,
      groupRatios,
      lastGeneratedItemIds,
      lastGeneratedUniqueKeys,
      randomBaseFilters,
      randomExcludeScope,
      randomFairnessRule,
      recentHistoryExcludeCount,
      generationSourceScope?.kind,
      generationWeightMode,
    ],
  )

  return {
    activeMixedGroupIds,
    availableUniqueValueCount,
    effectiveSelectedMixedGroupIds,
    generationWeightMode,
    randomBaseFilters,
    randomFairnessRule,
    randomPoolRisk,
    randomQuotaRules,
    randomQuotaSummary,
  }
}
