import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { downloadTextFileFromBrowser } from '../backend'
import type { ExtendedOutputFormat } from '../random'
import type {
  RandomExcludeScope,
  RandomFairnessMode,
  RandomWeightMode,
} from '../randomEngine'
import {
  dateStamp,
  errorMessage,
  HISTORY_FAVORITES_KEY,
  historyFavorite,
  historySourceName,
  normalizedWeight,
  writeStoredNumberSet,
  type AppData,
  type AppSettings,
  type ConfirmAction,
  type GenerationHistory,
  type HistoryQueryPayload,
  type HistoryResultDetail,
  type MaterialGroup,
  type MaterialItem,
  type ResultSource,
} from './appSupport'
import type { useFileBackend, useHistoryBackend } from './backendHooks'
import type { FeedbackLoop } from './feedbackSystem'
import { formatDisplayDateTime } from './displayDateTime'
import type { GenerationSourceScope } from './generationSource'
import { resolveHistoryRuleRestore, type SavedGenerationRule } from './historyRuleRestore'
import type { useOfflineEditQueue } from './useOfflineEditQueue'
import type { AdvancedRandomState } from './appStateHelpers'

type MutableValue<T> = { current: T }
type HistoryBackend = Pick<ReturnType<typeof useHistoryBackend>,
  | 'clearHistory'
  | 'deleteHistory'
  | 'loadHistoryDetail'
  | 'loadHistoryPage'
  | 'loadHistoryResult'
  | 'toggleHistoryFavorite'
>
type HistoryOfflineEdits = Pick<ReturnType<typeof useOfflineEditQueue>, 'runMutation'>

type HistoryActionSetters = {
  setGroupQuotas: Dispatch<SetStateAction<AdvancedRandomState['groupQuotas']>>
  setRandomTagFilter: Dispatch<SetStateAction<AdvancedRandomState['randomTagFilter']>>
  setRandomTypeFilter: Dispatch<SetStateAction<AdvancedRandomState['randomTypeFilter']>>
  setRandomTagQuotaText: Dispatch<SetStateAction<AdvancedRandomState['randomTagQuotaText']>>
  setRandomTypeQuotaText: Dispatch<SetStateAction<AdvancedRandomState['randomTypeQuotaText']>>
  setRandomCustomFieldFilterText: Dispatch<SetStateAction<AdvancedRandomState['randomCustomFieldFilterText']>>
  setRandomCustomFieldQuotaText: Dispatch<SetStateAction<AdvancedRandomState['randomCustomFieldQuotaText']>>
  setRecentHistoryExcludeCount: Dispatch<SetStateAction<AdvancedRandomState['recentHistoryExcludeCount']>>
  setActiveGenerationFeedbackLoopId: Dispatch<SetStateAction<string | null>>
  setAllowRepeat: Dispatch<SetStateAction<boolean>>
  setExcludePreviousResult: Dispatch<SetStateAction<boolean>>
  setFavoriteHistoryIds: Dispatch<SetStateAction<Set<number>>>
  setFeedbackCenterOpen: Dispatch<SetStateAction<boolean>>
  setGenerationCount: Dispatch<SetStateAction<number>>
  setGenerationSourceScope: Dispatch<SetStateAction<GenerationSourceScope | null>>
  setGroupRatios: Dispatch<SetStateAction<Record<number, number>>>
  setIncludeIndex: Dispatch<SetStateAction<boolean>>
  setOutputFormat: Dispatch<SetStateAction<ExtendedOutputFormat>>
  setOutputTemplate: Dispatch<SetStateAction<string>>
  setRandomCooldownRounds: Dispatch<SetStateAction<number>>
  setRandomExcludeScope: Dispatch<SetStateAction<RandomExcludeScope>>
  setRandomFairnessMode: Dispatch<SetStateAction<RandomFairnessMode>>
  setRandomLongMissedBoost: Dispatch<SetStateAction<number>>
  setRandomMaxBoost: Dispatch<SetStateAction<number>>
  setRandomPityAfterMisses: Dispatch<SetStateAction<number>>
  setRandomRecentPenalty: Dispatch<SetStateAction<number>>
  setRandomSeed: Dispatch<SetStateAction<string>>
  setRandomWeightMode: Dispatch<SetStateAction<RandomWeightMode>>
  setResultSource: (value: ResultSource | null) => void
  setSelectedMixedGroupIds: Dispatch<SetStateAction<Set<number>>>
}

type HistoryActionState = {
  browserMode: boolean
  currentItems: MaterialItem[]
  data: AppData | null
  favoriteHistoryIds: Set<number>
  historyDateFilter: string
  historyFavoriteOnly: boolean
  historyGroupFilter: string
  historyQueryPayload: HistoryQueryPayload
  historySearchTerm: string
  outputTemplate: string
  resultSource: ResultSource | null
  selectedGroup: MaterialGroup | null
  selectedGroupId: number | null
  selectedHistory: GenerationHistory[]
}

type UseHistoryActionsOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  applyHistoryDetail: (entry: GenerationHistory, detail: HistoryResultDetail, fullscreen?: boolean) => void
  autoLoadedHistoryGroupRef: MutableValue<number | null>
  backend: HistoryBackend
  clearResultMedia: () => void
  copyGeneratedResult: (text: string, historyId: number) => Promise<unknown>
  exportResult: (text: string) => Promise<unknown>
  exportTextFile: ReturnType<typeof useFileBackend>['exportTextFile']
  offlineEdits: HistoryOfflineEdits
  openHistoryWorkspace: () => void
  patchOfflineHistoryEntry: (id: number, favorite: boolean) => void
  persistSettings: (settings: Partial<AppSettings>) => Promise<void>
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  restoreMaterialSectionHistoryRule: (entry: GenerationHistory, items: MaterialItem[]) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  selectGroup: (groupId: number) => Promise<boolean>
  setNotice: (message: string) => void
  setters: HistoryActionSetters
  state: HistoryActionState
  updateActiveWorkspaceModule: (module: 'generator') => void
}

/** 管理历史记录、离线收藏、历史规则恢复及反馈历史跳转。 */
export function useHistoryActions({
  applyData,
  applyHistoryDetail,
  autoLoadedHistoryGroupRef,
  backend,
  clearResultMedia,
  copyGeneratedResult,
  exportResult,
  exportTextFile,
  offlineEdits,
  openHistoryWorkspace,
  patchOfflineHistoryEntry,
  persistSettings,
  requestConfirm,
  restoreMaterialSectionHistoryRule,
  runAction,
  selectGroup,
  setNotice,
  setters,
  state,
  updateActiveWorkspaceModule,
}: UseHistoryActionsOptions) {
  const historyExport = useRef<AbortController | null>(null)
  useEffect(() => () => { historyExport.current?.abort() }, [])
  const {
    setGroupQuotas,
    setRandomTagFilter,
    setRandomTypeFilter,
    setRandomTagQuotaText,
    setRandomTypeQuotaText,
    setRandomCustomFieldFilterText,
    setRandomCustomFieldQuotaText,
    setRecentHistoryExcludeCount,
    setActiveGenerationFeedbackLoopId,
    setAllowRepeat,
    setExcludePreviousResult,
    setFavoriteHistoryIds,
    setFeedbackCenterOpen,
    setGenerationCount,
    setGenerationSourceScope,
    setGroupRatios,
    setIncludeIndex,
    setOutputFormat,
    setOutputTemplate,
    setRandomCooldownRounds,
    setRandomExcludeScope,
    setRandomFairnessMode,
    setRandomLongMissedBoost,
    setRandomMaxBoost,
    setRandomPityAfterMisses,
    setRandomRecentPenalty,
    setRandomSeed,
    setRandomWeightMode,
    setResultSource,
    setSelectedMixedGroupIds,
  } = setters
  const {
    browserMode,
    currentItems,
    data,
    favoriteHistoryIds,
    historyDateFilter,
    historyFavoriteOnly,
    historyGroupFilter,
    historyQueryPayload,
    historySearchTerm,
    outputTemplate,
    resultSource,
    selectedGroup,
    selectedGroupId,
    selectedHistory,
  } = state

  async function deleteHistory(id: number) {
    await runAction(async () => {
      const result = await backend.deleteHistory(id, selectedGroupId)
      if (resultSource?.historyId === id) {
        autoLoadedHistoryGroupRef.current = null
      }
      applyData(result.data)
      if (resultSource?.historyId === id) {
        clearResultMedia()
        setResultSource(null)
      }
      setNotice('历史记录已删除')
    })
  }

  function requestDeleteHistory(entry: GenerationHistory) {
    void requestConfirm({
      eyebrow: '删除历史记录',
      title: `${historySourceName(entry)} · ${formatDisplayDateTime(entry.createdAt, data?.dbConfig.driver)}`,
      description: `确认删除这条生成历史？本次历史共 ${entry.countRequested} 条，删除后不会影响素材库。`,
      confirmText: '确认删除',
      danger: true,
      onConfirm: () => deleteHistory(entry.id),
    })
  }

  async function clearHistory() {
    await runAction(async () => {
      const result = await backend.clearHistory(historyQueryPayload)
      applyData(result.data)
      clearResultMedia()
      setResultSource(null)
      setNotice('历史记录已清空')
    })
  }

  function historyClearScopeLabel() {
    if (historyGroupFilter === 'all') return '全部来源'
    if (historyGroupFilter === 'mixed') return '混合素材库'
    if (historyGroupFilter.startsWith('group:')) {
      const groupId = Number(historyGroupFilter.slice(6))
      return data?.groups.find((group) => group.id === groupId)?.name ?? '指定素材库'
    }
    return selectedGroup?.name ?? '当前素材库'
  }

  function requestClearHistory() {
    const extraFilters = [
      historyDateFilter ? historyDateFilter : '',
      historySearchTerm.trim() ? `搜索“${historySearchTerm.trim()}”` : '',
      historyFavoriteOnly ? '仅收藏' : '',
    ].filter(Boolean)
    void requestConfirm({
      eyebrow: '清空历史记录',
      title: `${historyClearScopeLabel()} · ${selectedHistory.length} 条`,
      description: `确认清空当前筛选历史？${extraFilters.length ? `筛选：${extraFilters.join(' / ')}。` : ''}素材库和语录不会删除，但匹配的历史结果和历史图片快照会被移除。`,
      confirmText: '确认清空',
      danger: true,
      onConfirm: clearHistory,
    })
  }

  async function loadHistoryResult(entry: GenerationHistory) {
    return backend.loadHistoryResult(entry.id)
  }

  async function loadHistoryDetail(entry: GenerationHistory) {
    return backend.loadHistoryDetail(entry.id)
  }

  async function copyHistory(entry: GenerationHistory) {
    await runAction(async () => {
      try {
        const text = await loadHistoryResult(entry)
        await copyGeneratedResult(text, entry.id)
      } catch (error) {
        if (errorMessage(error).includes('历史记录不存在')) {
          setNotice('该历史记录已被删除或清空')
          return
        }
        throw error
      }
    })
  }

  async function exportHistory(entry: GenerationHistory) {
    await runAction(async () => {
      try {
        const text = await loadHistoryResult(entry)
        await exportResult(text)
      } catch (error) {
        if (errorMessage(error).includes('历史记录不存在')) {
          setNotice('该历史记录已被删除或清空')
          return
        }
        throw error
      }
    })
  }

  async function toggleHistoryFavorite(entry: GenerationHistory) {
    const nextFavorite = !historyFavorite(entry, favoriteHistoryIds)
    const applyFavoriteState = () => {
      setFavoriteHistoryIds((current) => {
        const next = new Set(current)
        if (nextFavorite) next.add(entry.id)
        else next.delete(entry.id)
        writeStoredNumberSet(HISTORY_FAVORITES_KEY, next)
        return next
      })
    }
    await offlineEdits.runMutation({
      target: 'history',
      command: 'toggle_history_favorite',
      payload: { id: entry.id, favorite: nextFavorite, groupId: selectedGroupId },
      description: nextFavorite ? '收藏历史' : '取消历史收藏',
      entityKey: `history:${entry.id}`,
      expectedRevision: entry.revision,
      ancestor: { ...entry },
    }, async (requestId) => {
      const result = await backend.toggleHistoryFavorite(
        entry.id,
        nextFavorite,
        selectedGroupId,
        entry.revision,
        requestId,
      )
      applyFavoriteState()
      applyData(result.data)
      setNotice(result.message)
    }, () => {
      applyFavoriteState()
      patchOfflineHistoryEntry(entry.id, nextFavorite)
    })
  }

  async function applyHistoryRule(entry: GenerationHistory) {
    if (await restoreMaterialSectionHistoryRule(
      entry,
      [...currentItems, ...(data?.items ?? [])],
    )) return
    if (await applySavedGenerationRule(entry)) setNotice('已应用历史规则，可直接重新生成')
  }

  async function applySavedGenerationRule(entry: SavedGenerationRule) {
    const snapshot = entry.ruleSnapshot
    const restored = resolveHistoryRuleRestore(entry, data)
    if (!restored) {
      setNotice('来源已失效或包含不支持的筛选，未应用规则，请重新选择生成范围')
      return false
    }
    const { groupId, knownGroupIds, sourceScope: restoredSourceScope, typeFilter, defaults: restoredDefaults } = restored
    if (groupId && data?.groups.some((group) => group.id === groupId)) {
      if (groupId !== selectedGroupId && !(await selectGroup(groupId))) return false
    }
    setGenerationCount(snapshot?.countRequested ?? entry.countRequested)
    setAllowRepeat(restoredDefaults.defaultAllowRepeat)
    setOutputFormat(restoredDefaults.defaultOutputFormat)
    setIncludeIndex(restoredDefaults.includeIndex)
    setOutputTemplate(snapshot?.outputTemplate ?? outputTemplate)
    setGenerationSourceScope(restoredSourceScope)
    // 恢复完整筛选与配额；旧历史缺少这些字段时清空当前约束，不能混入另一套规则。
    setRandomTagFilter(snapshot?.randomTagFilter ?? '')
    setRandomTypeFilter(typeFilter)
    setRandomTagQuotaText(snapshot?.randomTagQuotaText ?? '')
    setRandomTypeQuotaText(snapshot?.randomTypeQuotaText ?? '')
    setRandomCustomFieldFilterText(snapshot?.randomCustomFieldFilterText ?? '')
    setRandomCustomFieldQuotaText(snapshot?.randomCustomFieldQuotaText ?? '')
    setGroupQuotas(snapshot?.randomGroupQuotas ?? {})
    setRecentHistoryExcludeCount(snapshot?.recentHistoryExcludeCount ?? 0)
    setRandomSeed(snapshot?.randomSeed ?? '')
    setRandomWeightMode(snapshot?.randomWeightMode ?? 'item')
    setRandomFairnessMode(snapshot?.randomFairnessMode ?? snapshot?.randomFairnessConfig?.mode ?? 'off')
    setRandomCooldownRounds(snapshot?.randomFairnessConfig?.cooldownRounds ?? 1)
    setRandomRecentPenalty(snapshot?.randomFairnessConfig?.recentPenalty ?? 0.5)
    setRandomPityAfterMisses(snapshot?.randomFairnessConfig?.pityAfterMisses ?? 8)
    setRandomLongMissedBoost(snapshot?.randomFairnessConfig?.longMissedBoost ?? 0.2)
    setRandomMaxBoost(snapshot?.randomFairnessConfig?.maxBoost ?? 3)
    setExcludePreviousResult(snapshot?.excludePreviousResult ?? false)
    setRandomExcludeScope(snapshot?.randomExcludeScope ?? 'itemId')
    setGroupRatios(snapshot?.groupRatios ?? {})
    if (restoredSourceScope?.kind === 'custom') {
      setSelectedMixedGroupIds(new Set(restoredSourceScope.groupIds))
    } else if (snapshot?.activeMixedGroupIds?.length) {
      setSelectedMixedGroupIds(
        new Set(snapshot.activeMixedGroupIds.filter((id) => knownGroupIds.has(id))),
      )
    } else if (snapshot?.groupRatios) {
      setSelectedMixedGroupIds(
        new Set(
          Object.entries(snapshot.groupRatios)
            .filter(([, ratio]) => normalizedWeight(ratio) > 0)
            .map(([id]) => Number(id))
            .filter((id) => knownGroupIds.has(id)),
        ),
      )
    } else setSelectedMixedGroupIds(new Set())
    // 与恢复后的控件一起提交，避免设置响应把重复/输出/序号重新覆盖成服务器旧值。
    void persistSettings({
      ...restoredDefaults,
      ...(groupId && knownGroupIds.has(groupId) ? { defaultGroupId: groupId } : {}),
      ...(restoredSourceScope ? { generationSourceScope: restoredSourceScope } : {}),
    })
    updateActiveWorkspaceModule('generator')
    return true
  }

  async function exportFilteredHistory() {
    // 相同入口再次点击即可取消，不让快速连点叠加多个导出任务。
    if (historyExport.current) { historyExport.current.abort(); return }
    if (!selectedHistory.length) { setNotice('没有可导出的历史'); return }
    const controller = new AbortController()
    historyExport.current = controller
    try {
      await runAction(async () => {
        setNotice('正在读取历史，读取期间再次点击导出可取消')
        try {
          const { collectHistoryExport } = await import('./historyExport')
          const content = await collectHistoryExport(selectedHistory, backend.loadHistoryResult, { signal: controller.signal })
          controller.signal.throwIfAborted()
          const fileName = `history-${dateStamp()}.txt`
          if (browserMode) {
            setNotice(`已下载历史：${downloadTextFileFromBrowser(fileName, content)}`)
          } else {
            const exportedPath = await exportTextFile(fileName, content)
            if (exportedPath) setNotice(`已导出历史：${exportedPath}`)
          }
        } catch (reason) {
          if (!controller.signal.aborted) throw reason
          setNotice('已取消历史导出')
        }
      })
    } finally { if (historyExport.current === controller) historyExport.current = null }
  }

  async function openHistory(entry: GenerationHistory) {
    await runAction(async () => {
      const detail = await loadHistoryDetail(entry)
      applyHistoryDetail(entry, detail, true)
      setNotice('已加载历史详情')
    })
  }

  async function openFeedbackHistory(loop: FeedbackLoop) {
    if (!loop.historyId) return
    await runAction(async () => {
      let entry = data?.history.find((item) => item.id === loop.historyId)
      if (!entry) {
        const page = await backend.loadHistoryPage({
          groupId: null,
          selectedGroupId: null,
          groupFilter: 'all',
          searchTerm: '',
          date: loop.historyCreatedAt?.slice(0, 10) ?? '',
          favoriteOnly: false,
          sortMode: 'newest',
          limit: 300,
          offset: 0,
        })
        entry = page.items.find((item) => item.id === loop.historyId)
      }
      setFeedbackCenterOpen(false)
      if (!entry) {
        openHistoryWorkspace()
        setNotice('原生成历史已删除或不在当前数据中，反馈记录仍会保留')
        return
      }
      const detail = await loadHistoryDetail(entry)
      applyHistoryDetail(entry, detail, true)
      setActiveGenerationFeedbackLoopId(loop.id)
      setNotice('已返回反馈对应的原生成结果')
    })
  }

  return {
    applyHistoryRule,
    applySavedGenerationRule,
    copyHistory,
    exportFilteredHistory,
    exportHistory,
    openFeedbackHistory,
    openHistory,
    requestClearHistory,
    requestDeleteHistory,
    toggleHistoryFavorite,
  }
}
