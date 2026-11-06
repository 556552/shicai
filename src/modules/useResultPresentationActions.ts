import type { Dispatch, SetStateAction } from 'react'
import type { DisplayItem } from '../displayEngine'
import type { MediaHistoryPayload, ResultDensity } from '../resultTypes'
import { loadFullscreenPresentation } from './appLazyLoaders'
import {
  generatedResultName,
  type useResultDraftState,
} from './appStateHelpers'
import {
  COMPACT_RESULT_PAGE_SIZE,
  MEDIA_RESULT_PAGE_SIZE,
  errorMessage,
  historySourceName,
  type GenerationHistory,
  type HistoryResultDetail,
} from './appSupport'

type ResultPresentationSetters = Pick<ReturnType<typeof useResultDraftState>,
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

export type ResultPresentationActionsOptions = {
  actions: {
    recordDisplayObservation: (
      eventType: 'copy' | 'feedback' | 'expand' | 'low_quality',
      display: DisplayItem,
    ) => Promise<void>
  }
  state: {
    persistObservations?: boolean
    expandedResultKeys: Set<string>
    fallbackResultCount: number
    resultDensity: ResultDensity
    resultMediaPayload: MediaHistoryPayload | null
    resultMediaVisibleLimit: number
  }
  setters: {
    result: ResultPresentationSetters
    setActiveGenerationFeedbackLoopId: Dispatch<SetStateAction<string | null>>
    setExpandedResultKeys: Dispatch<SetStateAction<Set<string>>>
    setGenerationError: Dispatch<SetStateAction<string | null>>
    setIsResultFullscreen: Dispatch<SetStateAction<boolean>>
    setLastGeneratedItemIds: Dispatch<SetStateAction<Set<number>>>
    setLastGeneratedUniqueKeys: Dispatch<SetStateAction<Set<string>>>
    setMaterialDetailExpandedKeys: Dispatch<SetStateAction<Set<string>>>
    setNotice: Dispatch<SetStateAction<string>>
  }
}

/** 中文注释：结果展示、全屏切换与历史回放共用同一组视图状态边界。 */
export function useResultPresentationActions({ actions, state, setters }: ResultPresentationActionsOptions) {
  const {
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
  } = setters.result

  const hasStructuredResult = Boolean(state.resultMediaPayload)
  const resultDisplayTotal = state.resultMediaPayload?.sequence.length ?? state.fallbackResultCount
  const visibleResultCount = Math.min(state.resultMediaVisibleLimit, resultDisplayTotal)
  const resultPageSize = state.resultDensity === 'compact'
    ? COMPACT_RESULT_PAGE_SIZE
    : state.resultDensity === 'presentation'
      ? Math.floor(MEDIA_RESULT_PAGE_SIZE / 2)
      : MEDIA_RESULT_PAGE_SIZE
  const hiddenResultCount = Math.max(0, resultDisplayTotal - visibleResultCount)

  function loadMoreResults() {
    setResultMediaVisibleLimit((current) =>
      Math.min(resultDisplayTotal, current + resultPageSize),
    )
  }

  async function openResultFullscreen() {
    // 先挂载 Suspense：慢网络下可显示并关闭加载窗，模块完成后不重新打开已关闭的窗口。
    setters.setIsResultFullscreen(true)
    try {
      await loadFullscreenPresentation()
    } catch (error) {
      setters.setIsResultFullscreen(false)
      setters.setNotice(`全屏预览载入失败：${errorMessage(error)}`)
    }
  }

  function clearResultMedia() {
    setResultMediaPayload(null)
    setResultMediaAssets([])
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
  }

  function toggleResultExpanded(key: string, display?: DisplayItem) {
    const expanding = !state.expandedResultKeys.has(key)
    if (expanding && display && state.persistObservations !== false) void actions.recordDisplayObservation('expand', display)
    setters.setExpandedResultKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleMaterialDetailExpanded(key: string) {
    setters.setMaterialDetailExpandedKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function applyHistoryDetail(entry: GenerationHistory, detail: HistoryResultDetail, fullscreen = false) {
    setters.setGenerationError(null)
    setters.setActiveGenerationFeedbackLoopId(null)
    const historyUniqueKeys = detail.payload?.sequence
      .map((id) => {
        const item = detail.payload?.items[String(id)]
        const text = item?.text.trim()
        return item && text ? `${item.itemType}:${text}` : ''
      })
      .filter(Boolean) ?? []
    setters.setExpandedResultKeys(new Set())
    setResultText(detail.text)
    setResultRows([])
    setResultEditMode(false)
    setResultSetName(entry.resultName || generatedResultName(historySourceName(entry), entry.countRequested))
    setResultCount(detail.payload?.sequence.length ?? entry.countRequested)
    setResultDisplayFormat(entry.outputFormat)
    setResultDisplayIncludeIndex(entry.includeIndex)
    setResultMediaPayload(detail.payload)
    setResultMediaAssets(detail.payload ? detail.assets : [])
    setResultRuleSnapshot(entry.ruleSnapshot ?? null)
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
    setters.setLastGeneratedItemIds(new Set(detail.payload?.sequence ?? []))
    setters.setLastGeneratedUniqueKeys(new Set(historyUniqueKeys))
    setResultSource({
      historyId: entry.id,
      label: `${entry.resultSet ? '结果集' : '历史记录'}：${entry.resultName || historySourceName(entry)} · ${entry.createdAt}`,
    })
    if (fullscreen) void openResultFullscreen()
  }

  return {
    applyHistoryDetail,
    clearResultMedia,
    loadMoreResults,
    openResultFullscreen,
    toggleMaterialDetailExpanded,
    toggleResultExpanded,
    view: {
      hasStructuredResult,
      hiddenResultCount,
      resultDisplayTotal,
      resultPageSize,
      visibleResultCount,
    },
  }
}

export type ResultPresentationActions = ReturnType<typeof useResultPresentationActions>