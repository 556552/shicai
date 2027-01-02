import { hasCompleteLoadedRandomPool } from './generationCandidatePool'
import type { Dispatch, SetStateAction } from 'react'
import { assertBackendRequestActive, BackendResponseError } from '../backend'
import type { ExtendedOutputFormat } from '../random'
import {
  generateRandomSelection,
  type RandomCandidateFilters,
  type RandomExcludeScope,
  type RandomFairnessMode,
  type RandomFairnessRule,
  type RandomPreviousState,
  type RandomSelection,
  type RandomSelectionResult,
  type RandomSelectionRule,
  type RandomWeightMode,
} from '../randomEngine'
import type { ResultPayloadMeta } from '../resultTypes'
import {
  errorMessage,
  materialRandomCandidates,
  MAX_GENERATION_COUNT,
  MEDIA_RESULT_PAGE_SIZE,
  type AppData,
  type ConfirmAction,
  type GenerationRuleSnapshot,
  type MaterialItem,
} from './appSupport'
import type {
  useGenerationBackend,
  useHistoryBackend,
  useMaterialBackend,
  useRandomSelectionBackend,
} from './backendHooks'
import {
  generatedResultName,
  formatResultDraftRows,
  hydrateResultDraftMedia,
  resultDraftRowsFromSelections,
  type RandomQuotaRule,
  type ResultDraftRow,
  type useResultDraftState,
} from './appStateHelpers'
import type { PoolRiskState } from './appRuntimeConstants'
import { generationHistoryGroupId, isMixedGenerationSource, type GenerationSourceScope } from './generationSource'
import { performSensoryFeedback } from './sensoryFeedback'
import { preloadResultPresentation } from './appLazyLoaders'
import type { SmartView } from './smartViews'
import type { useFeedbackSystem } from './useFeedbackSystem'

type MutableValue<T> = { current: T }
type GenerationProgress = {
  cancelRequested?: boolean
  current: number
  detail: string
  label: string
  total: number
}

type PendingHistorySave = {
  autoName: string
  currentFeedbackLoopId: string
  resultMeta: ResultPayloadMeta
  media: Awaited<ReturnType<typeof hydrateResultDraftMedia>>
  source: { historyId: null; label: string }
  resultItemIds: number[]
  rows: ResultDraftRow[]
  ruleSnapshot: GenerationRuleSnapshot
  text: string
}

type GenerationExecutionBackend = {
  generateServerRandomSelection: ReturnType<typeof useRandomSelectionBackend>['generateServerRandomSelection']
  getMaterialDetail: ReturnType<typeof useMaterialBackend>['getMaterialDetail']
  loadHistoryDetail: ReturnType<typeof useHistoryBackend>['loadHistoryDetail']
  saveGenerationHistory: ReturnType<typeof useGenerationBackend>['saveGenerationHistory']
}

type GenerationExecutionFeedback = Pick<ReturnType<typeof useFeedbackSystem>,
  | 'beginGeneration'
  | 'linkGenerationHistory'
  | 'recordGenerationOutcome'
>

type GenerationExecutionResultSetters = Pick<ReturnType<typeof useResultDraftState>,
  | 'applySavedResultMedia'
  | 'setResultCount'
  | 'setResultDisplayFormat'
  | 'setResultDisplayIncludeIndex'
  | 'setResultEditMode'
  | 'setResultMediaAssets'
  | 'setResultMediaPayload'
  | 'setResultMediaVisibleLimit'
  | 'setResultRows'
  | 'setResultRuleSnapshot'
  | 'setResultSetName'
  | 'setResultSource'
  | 'setResultText'
>

type GenerationExecutionState = {
  activeMixedGroupIds: number[]
  allowRepeat: boolean
  data: AppData | null
  enabledItems: MaterialItem[]
  excludePreviousResult: boolean
  generationCount: number
  generationGoal: string
  generationIntent: string
  generationSourceLabel: string
  generationSourceScope: GenerationSourceScope | null
  generationWeightMode: RandomWeightMode
  groupQuotas: Record<number, number>
  groupRatios: Record<number, number>
  includeIndex: boolean
  lastGeneratedItemIds: Set<number>
  lastGeneratedUniqueKeys: Set<string>
  outputFormat: ExtendedOutputFormat
  outputTemplate: string
  randomBaseFilters: RandomCandidateFilters
  randomCustomFieldFilterText: string
  randomCustomFieldQuotaText: string
  randomExcludeScope: RandomExcludeScope
  randomFairnessMode: RandomFairnessMode
  randomFairnessRule: RandomFairnessRule
  randomPoolRisk: PoolRiskState
  randomQuotaRules: RandomQuotaRule[]
  randomSeed: string
  randomTagFilter: string
  randomTagQuotaText: string
  randomTypeFilter: string
  randomTypeQuotaText: string
  randomWeightMode: RandomWeightMode
  recentHistoryExcludeCount: number
  resultDisplayFormat: ExtendedOutputFormat
  resultDisplayIncludeIndex: boolean
  resultRuleSnapshot: GenerationRuleSnapshot | null
  selectedGroupId: number | null
  smartViews: SmartView[]
}

type UseRandomGenerationExecutionOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: GenerationExecutionBackend
  feedback: GenerationExecutionFeedback
  refs: {
    abortController: MutableValue<AbortController | null>
    cancelRequested: MutableValue<boolean>
  }
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setters: GenerationExecutionResultSetters & {
    setActiveFeedbackLoopId: Dispatch<SetStateAction<string | null>>
    setExpandedResultKeys: Dispatch<SetStateAction<Set<string>>>
    setGenerationError: Dispatch<SetStateAction<string | null>>
    setGenerationProgress: Dispatch<SetStateAction<GenerationProgress | null>>
    setLastGeneratedItemIds: Dispatch<SetStateAction<Set<number>>>
    setLastGeneratedUniqueKeys: Dispatch<SetStateAction<Set<string>>>
    setNotice: (message: string) => void
  }
  state: GenerationExecutionState
  updateActiveWorkspaceModule: (module: 'generator') => void
}

/** 执行随机抽取、结果构建、历史保存与取消，依赖均由应用壳显式注入。 */
export function useRandomGenerationExecution({
  applyData,
  backend,
  feedback,
  refs,
  requestConfirm,
  runAction,
  setters,
  state,
  updateActiveWorkspaceModule,
}: UseRandomGenerationExecutionOptions) {
  const {
    activeMixedGroupIds,
    allowRepeat,
    data,
    enabledItems,
    excludePreviousResult,
    generationCount,
    generationGoal,
    generationIntent,
    generationSourceLabel,
    generationSourceScope,
    generationWeightMode,
    groupQuotas,
    groupRatios,
    includeIndex,
    lastGeneratedItemIds,
    lastGeneratedUniqueKeys,
    outputFormat,
    outputTemplate,
    randomBaseFilters,
    randomCustomFieldFilterText,
    randomCustomFieldQuotaText,
    randomExcludeScope,
    randomFairnessMode,
    randomFairnessRule,
    randomPoolRisk,
    randomQuotaRules,
    randomSeed,
    randomTagFilter,
    randomTagQuotaText,
    randomTypeFilter,
    randomTypeQuotaText,
    randomWeightMode,
    recentHistoryExcludeCount,
    resultDisplayFormat,
    resultDisplayIncludeIndex,
    resultRuleSnapshot,
    selectedGroupId,
    smartViews,
  } = state
  const {
    applySavedResultMedia,
    setActiveFeedbackLoopId,
    setExpandedResultKeys,
    setGenerationError,
    setGenerationProgress,
    setLastGeneratedItemIds,
    setLastGeneratedUniqueKeys,
    setNotice,
    setResultCount,
    setResultDisplayFormat,
    setResultDisplayIncludeIndex,
    setResultEditMode,
    setResultMediaAssets,
    setResultMediaPayload,
    setResultMediaVisibleLimit,
    setResultRows,
    setResultRuleSnapshot,
    setResultSetName,
    setResultSource,
    setResultText,
  } = setters
  const isSmartViewSource = generationSourceScope?.kind === 'smartView'
  const useMixedGroups = isMixedGenerationSource(generationSourceScope)
  const historyGroupId = generationHistoryGroupId(generationSourceScope, selectedGroupId, useMixedGroups)
  const statusOk = data?.status.ok ?? false

  function randomRuleSnapshot(count: number, historyGroupId: number | null, seed: string): GenerationRuleSnapshot {
    return {
      countRequested: count,
      allowRepeat,
      includeIndex,
      outputFormat,
      outputTemplate,
      useMixedGroups,
      groupRatios,
      randomSeed: seed,
      randomWeightMode,
      randomFairnessMode,
      randomFairnessConfig: randomFairnessRule,
      randomTagFilter,
      randomTypeFilter,
      randomTagQuotaText,
      randomTypeQuotaText,
      randomCustomFieldFilterText,
      randomCustomFieldQuotaText,
      randomGroupQuotas: groupQuotas,
      recentHistoryExcludeCount,
      excludePreviousResult,
      randomExcludeScope,
      activeMixedGroupIds: isSmartViewSource ? [] : activeMixedGroupIds,
      groupId: historyGroupId,
      sourceLabel: useMixedGroups || data?.groups.some((group) => group.id === historyGroupId && group.parentGroupId != null) ? generationSourceLabel : null,
      sourceScope: generationSourceScope,
    }
  }

  function quotaFilters(rule: RandomQuotaRule): RandomCandidateFilters {
    if (rule.scope === 'group') return { groupIds: [rule.value] }
    if (rule.scope === 'type') return { itemTypes: [rule.value] }
    if (rule.scope === 'custom') return { customFields: [rule.value] }
    return { tags: [rule.value] }
  }

  async function drawRandomBatch({
    count,
    filters = randomBaseFilters,
    quotas = [],
    seed,
    previous,
    signal,
  }: {
    count: number
    filters?: RandomCandidateFilters
    quotas?: RandomSelectionRule['quotas']
    seed?: string
    previous: RandomPreviousState
    signal?: AbortSignal
  }): Promise<RandomSelectionResult<MaterialItem>> {
    if (signal?.aborted) throw new DOMException('已取消本次生成', 'AbortError')
    const previousSize = Array.from(previous.selectedItemIds ?? []).length + Array.from(previous.selectedUniqueKeys ?? []).length
    const randomRule: RandomSelectionRule = {
      count,
      allowRepeat,
      seed: seed || undefined,
      weightMode: generationWeightMode,
      groupRatios: generationSourceScope?.kind === 'custom' ? groupRatios : undefined,
      filters,
      quotas,
      excludePrevious: excludePreviousResult || recentHistoryExcludeCount > 0 || (!allowRepeat && previousSize > 0),
      excludeScope: randomExcludeScope,
      fairness: randomFairnessRule,
    }

    let randomResult: Awaited<ReturnType<typeof backend.generateServerRandomSelection>> | null = null
    let randomError: unknown = null
    if (statusOk) {
      randomResult = await backend.generateServerRandomSelection({
        groupId: historyGroupId,
        groupIds: useMixedGroups ? activeMixedGroupIds : undefined,
        source: generationSourceScope?.kind === 'custom'
          ? { ...generationSourceScope, groupIds: activeMixedGroupIds }
          : generationSourceScope,
        rule: { ...randomRule, engine: 'server' },
        previous,
        recentHistoryLimit: recentHistoryExcludeCount > 0 ? recentHistoryExcludeCount : undefined,
      }, { signal }).catch((error: unknown) => {
        // 明确的服务端拒绝必须传递给用户，尤其不能用变更前的候选覆盖 409。
        if (error instanceof BackendResponseError || (error as { code?: string } | null)?.code === 'RANDOM_SOURCE_CHANGED') throw error
        randomError = error
        return null
      })
    }

    if (signal?.aborted) throw new DOMException('已取消本次生成', 'AbortError')

    if (randomResult) {
      // 旧服务可能忽略新增配额字段；不能把未执行约束的结果当作成功。
      if (randomRule.quotas?.length && randomResult.meta.quotas?.length !== randomRule.quotas.length) {
        throw new Error('服务端尚未应用当前配额规则，请更新服务后重试')
      }
      const { assetsByItem } = randomResult
      if (!assetsByItem) return randomResult
      return { ...randomResult, selections: randomResult.selections.map((selection) => ({
        ...selection, resultAssets: assetsByItem[selection.item.id],
      })) }
    }

    // 公平统计、历史和层级/显式候选有效性由服务端校验，拒绝来源后不能用旧本地快照继续抽取。
    const canUseLoadedClientCandidates = !useMixedGroups && !randomFairnessRule.enabled && recentHistoryExcludeCount === 0
      && !generationSourceScope?.selectionPath && generationSourceScope?.itemSelection?.mode !== 'selected'
      && hasCompleteLoadedRandomPool(data, historyGroupId, enabledItems)
    if (!canUseLoadedClientCandidates) {
      throw randomError instanceof Error ? randomError : new Error(typeof randomError === 'string' && randomError ? randomError : '无法确认完整候选池及抽取约束，请恢复服务后重新生成')
    }
    const fields = [...(filters.customFields ?? []), ...quotas.flatMap((quota) => quota.filters?.customFields ?? [])]
    return generateRandomSelection(
      { ...randomRule, engine: 'client' },
      materialRandomCandidates(enabledItems, fields.length ? data?.groups : undefined, fields),
      previous,
    )
  }

  async function drawRandomSelections(
    count: number,
    seed: string,
    previous: RandomPreviousState,
    signal?: AbortSignal,
  ): Promise<{ selections: RandomSelection<MaterialItem>[]; meta: ResultPayloadMeta }> {
    // 配额在同一候选快照中统一匹配，避免早期抽取占用后续配额唯一可用的素材。
    // 局部补抽沿用待补数量分配名额；整批生成已由规则预检禁止配额合计超量。
    let remaining = count
    const quotas = randomQuotaRules.flatMap(quota => {
      const quantity = Math.min(quota.count, remaining)
      remaining -= quantity
      return quantity > 0 ? [{ count: quantity, filters: quotaFilters(quota) }] : []
    })
    const batch = await drawRandomBatch({ count, quotas, seed, previous, signal })
    return { selections: batch.selections, meta: batch.meta }
  }

  async function applyDraftRows(
    rows: ResultDraftRow[],
    meta: ResultPayloadMeta,
    label: string,
    displayFormat = resultDisplayFormat,
    displayIncludeIndex = resultDisplayIncludeIndex,
    displayTemplate = resultRuleSnapshot?.outputTemplate ?? outputTemplate,
    signal?: AbortSignal, sourceOptions?: { temporary?: boolean; maxTextLength?: number; maxTemplateOperations?: number },
  ) {
    const text = formatGeneratedRows(rows, displayFormat, displayIncludeIndex, displayTemplate, sourceOptions?.maxTextLength, sourceOptions?.maxTemplateOperations)
    const resultItemIds = rows.map((row) => Number(row.selection.item.id)).filter(Boolean)
    const resultUniqueKeys = rows.map((row) => row.selection.uniqueKey)
    const media = await hydrateResultDraftMedia({
      loadMaterialDetail: backend.getMaterialDetail,
      meta,
      rows,
      signal,
      statusOk: statusOk || sourceOptions?.temporary === true,
    })
    assertBackendRequestActive(signal)
    setExpandedResultKeys(new Set())
    setResultRows(rows)
    setResultEditMode(false)
    setResultText(text)
    setResultCount(rows.length)
    setResultDisplayFormat(displayFormat)
    setResultDisplayIncludeIndex(displayIncludeIndex)
    setResultMediaPayload(media.payload)
    setResultMediaAssets(media.assets)
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
    setLastGeneratedItemIds(new Set(resultItemIds))
    setLastGeneratedUniqueKeys(new Set(resultUniqueKeys))
    const source = { historyId: null, label, ...(sourceOptions?.temporary ? { temporary: true } : {}) }
    setResultSource(source)
    updateActiveWorkspaceModule('generator')
    return { text, resultItemIds, media, source }
  }

  function formatGeneratedRows(rows: ResultDraftRow[], format: ExtendedOutputFormat, includeRowIndex: boolean, template: string, maxLength?: number, maxTemplateOperations?: number) {
    return formatResultDraftRows(rows, { format, includeIndex: includeRowIndex, template, maxLength, maxTemplateOperations }, data?.groups)
  }

  async function generateWithOutcome(onFailure?: (message: string) => void) {
    setGenerationError(null)
    const count = Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1))
    const fail = (message: string) => {
      setGenerationError(message)
      setNotice(message)
      onFailure?.(message)
      return false
    }
    if (count > MAX_GENERATION_COUNT) return fail(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
    if (randomPoolRisk.errors.length) return fail(randomPoolRisk.errors[0])
    const dailyReviewLimit = data?.settings.memoryMaxDailyReviews ?? 50
    if (data?.settings.memoryEnabled && data.settings.memoryAutoAddHistory && count >= dailyReviewLimit) {
      const confirmed = await requestConfirm({
        eyebrow: '批量加入学习计划',
        title: `本次将生成 ${count} 条结果`,
        description: `当前已启用“生成后自动加入”，保存历史时最多会创建 ${count} 张学习卡；每日复习上限为 ${dailyReviewLimit} 张。是否继续？`,
        confirmText: '继续生成并加入',
        onConfirm: () => true,
      })
      if (!confirmed) return false
    }
    refs.cancelRequested.current = false
    const generationController = new AbortController()
    refs.abortController.current = generationController
    let generated = false
    let feedbackLoopId: string | null = null
    let feedbackOutcomeRecorded = false
    // 中文注释：回调内写入容器，避免异步边界后的控制流把待保存结果错误收窄成 null。
    const pendingHistorySave: MutableValue<PendingHistorySave | null> = { current: null }
    setGenerationProgress({
      current: 1,
      detail: `候选 ${randomPoolRisk.availableCount} 条 · 目标 ${count} 条`,
      label: '正在检查素材池',
      total: 4,
    })
    try {
      const actionCompleted = await runAction(async () => {
      try {
      const seed = randomSeed.trim()
      if (useMixedGroups) {
        if (isSmartViewSource && (smartViews.find((view) => view.id === generationSourceScope.smartViewId)?.itemCount ?? 0) === 0) {
          setNotice('当前智能集合没有可用素材')
          return
        }
        if (!isSmartViewSource && activeMixedGroupIds.length === 0) {
          setNotice(generationSourceScope?.kind === 'category' ? '当前大类没有可用素材' : '请至少选择一个素材库')
          return
        }
      }

      // 模块失败仍交给原展示入口处理；预取不能延迟抽取、阻止取消或改变结果。
      void preloadResultPresentation().catch(() => undefined)
      const currentFeedbackLoopId = feedback.beginGeneration({
        goal: generationGoal,
        intent: generationIntent,
        sourceLabel: generationSourceLabel,
      })
      feedbackLoopId = currentFeedbackLoopId
      const previousRandomState: RandomPreviousState = excludePreviousResult || recentHistoryExcludeCount > 0
        ? {
            selectedItemIds: [...lastGeneratedItemIds],
            selectedUniqueKeys: [...lastGeneratedUniqueKeys],
          }
        : {}
      setGenerationProgress({ current: 2, detail: `目标 ${count} 条`, label: '正在执行随机规则', total: 4 })
      const drawn = await drawRandomSelections(count, seed, previousRandomState, generationController.signal)
      if (refs.cancelRequested.current) {
        feedback.recordGenerationOutcome(currentFeedbackLoopId, 'cancelled')
        feedbackOutcomeRecorded = true
        setNotice('已取消本次生成，未写入结果')
        return
      }
      const rows = resultDraftRowsFromSelections(drawn.selections)
      const sourceName = generationSourceLabel
      const autoName = generatedResultName(sourceName, rows.length)
      const ruleSnapshot = randomRuleSnapshot(count, historyGroupId, seed)
      setGenerationProgress({ current: 3, detail: `正在排版 ${rows.length} 条结果`, label: '正在构建结果', total: 4 })
      const draft = await applyDraftRows(rows, drawn.meta, `本次生成：${sourceName}`, outputFormat, includeIndex, outputTemplate, generationController.signal)
      generated = true
      feedback.recordGenerationOutcome(currentFeedbackLoopId, 'generated', {
        count: rows.length,
        sourceLabel: sourceName,
      })
      feedbackOutcomeRecorded = true
      setActiveFeedbackLoopId(currentFeedbackLoopId)
      if (refs.cancelRequested.current) {
        setNotice('已停止后续保存，结果保留在当前页面')
        return
      }
      setResultSetName(autoName)
      setResultRuleSnapshot(ruleSnapshot)
      setNotice(`已生成 ${rows.length} 条`)
      performSensoryFeedback('success')
      pendingHistorySave.current = {
        ...draft,
        autoName,
        currentFeedbackLoopId,
        resultMeta: drawn.meta,
        rows,
        ruleSnapshot,
      }
      } catch (error) {
        // 取消不当作失败；原错误仍交给 runAction 回显并维护忙态。
        if (!generationController.signal.aborted) {
          setGenerationError(errorMessage(error))
          onFailure?.(errorMessage(error))
        }
        throw error
      }
      })
      if (!actionCompleted && feedbackLoopId && !feedbackOutcomeRecorded) {
        feedback.recordGenerationOutcome(feedbackLoopId, 'cancelled', { failed: true })
      }
      // 中文注释：结果已经上屏后，历史保存不再占用整页 busy，取消按钮也保持可点。
      if (actionCompleted && pendingHistorySave.current && statusOk && !refs.cancelRequested.current) {
        const pending = pendingHistorySave.current
        setGenerationProgress({ current: 4, detail: `${pending.rows.length} 条结果`, label: '正在保存历史记录', total: 4 })
        try {
          const saved = await backend.saveGenerationHistory({
            groupId: historyGroupId,
            sourceLabel: useMixedGroups ? generationSourceLabel : null,
            resultName: pending.autoName,
            countRequested: count,
            allowRepeat,
            outputFormat,
            includeIndex,
            result: pending.text,
            resultItemIds: pending.resultItemIds,
            resultMeta: pending.resultMeta,
            ruleSnapshot: pending.ruleSnapshot,
          }, { signal: generationController.signal })
          const savedHistory = saved.data?.history?.find((entry) => entry.id === saved.historyId)
          feedback.linkGenerationHistory(pending.currentFeedbackLoopId, saved.historyId, savedHistory?.createdAt)
          if (saved.data) applyData(saved.data)
          setResultSource((current) => current === pending.source ? { ...current, historyId: saved.historyId } : current)
          // 图片在历史中拥有独立 ID。等待快照时继续显示已有图片，只替换仍在看的这次结果。
          if (pending.rows.some((row) => row.selection.item.assetCount)) {
            void backend.loadHistoryDetail(saved.historyId, { signal: generationController.signal }).then((detail) => {
              if (generationController.signal.aborted || !detail.payload) return
              applySavedResultMedia({
                resultRows: pending.rows, resultMediaPayload: pending.media.payload, resultMediaAssets: pending.media.assets,
              }, { resultMediaPayload: detail.payload, resultMediaAssets: detail.assets })
            }).catch(() => undefined)
          }
        } catch (error) {
          setNotice(generationController.signal.aborted
            ? '已停止后续请求，当前结果保留在页面中'
            : `已生成，历史保存失败：${errorMessage(error)}`)
        }
      }
    } finally {
      if (refs.abortController.current === generationController) refs.abortController.current = null
      setGenerationProgress(null)
    }
    return generated && !refs.cancelRequested.current
  }

  async function generate() {
    await generateWithOutcome()
  }

  function cancelGeneration() {
    refs.cancelRequested.current = true
    refs.abortController.current?.abort()
    setGenerationProgress((current) => current ? {
      ...current,
      cancelRequested: true,
      detail: '正在停止当前请求',
      label: '正在取消',
    } : null)
  }

  return {
    applyDraftRows,
    cancelGeneration,
    drawRandomBatch,
    drawRandomSelections,
    formatGeneratedRows,
    generate,
    generateWithOutcome,
    randomRuleSnapshot,
  }
}