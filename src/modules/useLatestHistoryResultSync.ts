import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import {
  MEDIA_RESULT_PAGE_SIZE,
  historySourceName,
  type GenerationHistory,
  type HistoryResultDetail,
} from './appSupport'
import type { useHistoryBackend } from './backendHooks'
import type { useResultDraftState } from './appStateHelpers'
import { useStableEvent } from './useAppEnvironment'

type LatestHistoryResultSetters = Pick<ReturnType<typeof useResultDraftState>,
  | 'setResultCount'
  | 'setResultMediaAssets'
  | 'setResultMediaPayload'
  | 'setResultMediaVisibleLimit'
  | 'setResultSource'
  | 'setResultText'
>

export type LatestHistoryResultSyncOptions = {
  actions: {
    applyHistoryDetail: (
      entry: GenerationHistory,
      detail: HistoryResultDetail,
      fullscreen?: boolean,
    ) => void
  }
  backend: Pick<ReturnType<typeof useHistoryBackend>, 'loadHistoryDetail'>
  source: {
    activeGroupId: number | null | undefined
    history: GenerationHistory[] | undefined
    selectedGroupId: number | null
    statusOk: boolean
  }
  setters: {
    result: LatestHistoryResultSetters
    setActiveGenerationFeedbackLoopId: Dispatch<SetStateAction<string | null>>
  }
}

/** 中文注释：素材库首次就绪时延迟恢复最近历史，避免冷启请求与切库互相覆盖。 */
export function useLatestHistoryResultSync({
  actions,
  backend,
  source,
  setters,
}: LatestHistoryResultSyncOptions) {
  const autoLoadedHistoryGroupRef = useRef<number | null>(null)
  const applyHistoryDetail = useStableEvent(actions.applyHistoryDetail)
  const loadHistoryDetail = backend.loadHistoryDetail
  const { activeGroupId, history, selectedGroupId, statusOk } = source
  const setActiveGenerationFeedbackLoopId = setters.setActiveGenerationFeedbackLoopId
  const {
    setResultCount,
    setResultMediaAssets,
    setResultMediaPayload,
    setResultMediaVisibleLimit,
    setResultSource,
    setResultText,
  } = setters.result

  useEffect(() => {
    if (!statusOk || selectedGroupId === null || activeGroupId !== selectedGroupId) return
    if (autoLoadedHistoryGroupRef.current === selectedGroupId) return
    const latestHistory = history?.find((entry) => entry.groupId === selectedGroupId)
    autoLoadedHistoryGroupRef.current = selectedGroupId
    if (!latestHistory) {
      let cancelled = false
      const timer = window.setTimeout(() => {
        if (cancelled) return
        setResultText('')
        setResultCount(0)
        setResultMediaPayload(null)
        setResultMediaAssets([])
        setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
        setResultSource(null)
        setActiveGenerationFeedbackLoopId(null)
      }, 0)
      return () => {
        cancelled = true
        window.clearTimeout(timer)
      }
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled || document.visibilityState === 'hidden') return
      loadHistoryDetail(latestHistory.id)
        .then((detail) => {
          if (cancelled) return
          applyHistoryDetail(latestHistory, detail)
          setResultSource({
            historyId: latestHistory.id,
            label: `当前素材库上次历史：${historySourceName(latestHistory)} · ${latestHistory.createdAt}`,
          })
        })
        .catch(() => {
          if (!cancelled) autoLoadedHistoryGroupRef.current = null
        })
    }, 1000)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    activeGroupId,
    applyHistoryDetail,
    history,
    loadHistoryDetail,
    selectedGroupId,
    setActiveGenerationFeedbackLoopId,
    setResultCount,
    setResultMediaAssets,
    setResultMediaPayload,
    setResultMediaVisibleLimit,
    setResultSource,
    setResultText,
    statusOk,
  ])

  return { autoLoadedHistoryGroupRef }
}
