import type { Dispatch, SetStateAction } from 'react'
import { downloadTextFileFromBrowser } from '../backend'
import {
  enableMemoryNotifications,
  unsubscribeBrowserWebPush,
} from './desktopNotifications'
import {
  errorMessage,
  memorySourceName,
  nextMemoryNotifyDateTime,
  randomId,
  type AppData,
  type AppSettings,
  type MemoryCardCandidate,
  type MemoryCardDetail,
  type MemoryCardDraft,
  type MemoryRating,
  type MemoryReview,
  type ResultSource,
} from './appSupport'
import { trackProductEvent, type useFileBackend, type useMemoryBackend } from './backendHooks'
import type { useFeedbackSystem } from './useFeedbackSystem'

type MemoryBackend = Pick<ReturnType<typeof useMemoryBackend>,
  | 'adjustMemoryWeights'
  | 'backfillMemoryPlans'
  | 'batchHandleMemoryLeeches'
  | 'exportMemoryReviews'
  | 'getWebPushConfig'
  | 'loadMemoryCardCandidates'
  | 'loadMemoryCardDetail'
  | 'loadMemoryTimeline'
  | 'rateMemoryReview'
  | 'registerWebPushSubscription'
  | 'resolveMemoryCardSnapshot'
  | 'snoozeMemoryReminders'
  | 'syncMemoryCards'
  | 'undoLastMemoryReview'
  | 'unregisterWebPushSubscription'
  | 'updateMemoryPlanNote'
  | 'updateMemoryReviewStatus'
>

type MemoryCardManager = {
  historyId: number
  candidates: MemoryCardCandidate[]
}

type MemoryActionState = {
  activeLearningFeedbackLoopId: string | null
  activeMemoryReview: MemoryReview | null
  browserMode: boolean
  busy: boolean
  data: AppData | null
  memoryAnswerVisible: boolean
  memoryCardManager: MemoryCardManager | null
  memoryNoteDraft: string
  resultSource: ResultSource | null
  selectedGroupId: number | null
}

type MemoryActionSetters = {
  setActiveLearningFeedbackLoopId: Dispatch<SetStateAction<string | null>>
  setActiveMemoryReview: Dispatch<SetStateAction<MemoryReview | null>>
  setBusy: Dispatch<SetStateAction<boolean>>
  setMemoryActionNotice: Dispatch<SetStateAction<string>>
  setMemoryAnswerVisible: Dispatch<SetStateAction<boolean>>
  setMemoryCardManager: Dispatch<SetStateAction<MemoryCardManager | null>>
  setMemoryConfidence: Dispatch<SetStateAction<'' | 'low' | 'medium' | 'high'>>
  setMemoryNoteDraft: Dispatch<SetStateAction<string>>
  setMemoryReviewDetail: Dispatch<SetStateAction<MemoryCardDetail | null>>
  setMemoryStudyError: Dispatch<SetStateAction<string>>
  setMemoryTimeline: Dispatch<SetStateAction<MemoryReview[]>>
  setMemoryTimelineTitle: Dispatch<SetStateAction<string>>
}

type UseMemoryActionsOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: MemoryBackend
  exportTextFile: ReturnType<typeof useFileBackend>['exportTextFile']
  feedback: Pick<ReturnType<typeof useFeedbackSystem>, 'completeLearningReview'>
  persistSettings: (settings: Partial<AppSettings>) => Promise<void>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: (message: string) => void
  setters: MemoryActionSetters
  state: MemoryActionState
}

/** 编排记忆通知、复习评分、错题重练、卡片同步和导出。 */
export function useMemoryActions({
  applyData,
  backend,
  exportTextFile,
  feedback,
  persistSettings,
  runAction,
  setNotice,
  setters,
  state,
}: UseMemoryActionsOptions) {
  const {
    setActiveLearningFeedbackLoopId,
    setActiveMemoryReview,
    setBusy,
    setMemoryActionNotice,
    setMemoryAnswerVisible,
    setMemoryCardManager,
    setMemoryConfidence,
    setMemoryNoteDraft,
    setMemoryReviewDetail,
    setMemoryStudyError,
    setMemoryTimeline,
    setMemoryTimelineTitle,
  } = setters
  const {
    activeLearningFeedbackLoopId,
    activeMemoryReview,
    browserMode,
    busy,
    data,
    memoryAnswerVisible,
    memoryCardManager,
    memoryNoteDraft,
    resultSource,
    selectedGroupId,
  } = state

  async function requestMemoryNotificationPermission() {
    try {
      setNotice(await enableMemoryNotifications({
        browserMode,
        getWebPushConfig: backend.getWebPushConfig,
        memory: data?.memory,
        persistSettings,
        registerWebPushSubscription: backend.registerWebPushSubscription,
        settings: data?.settings,
      }))
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  async function setMemoryNotificationEnabled(enabled: boolean) {
    if (enabled) {
      await requestMemoryNotificationPermission()
      return
    }
    try {
      if (browserMode) {
        const endpoint = await unsubscribeBrowserWebPush()
        if (!endpoint) {
          setNotice('当前浏览器没有已登记的 Web Push')
          return
        }
        const result = await backend.unregisterWebPushSubscription(endpoint)
        await persistSettings({ memoryWebPushEnabled: result.enabled })
        setNotice(result.enabled ? '已关闭当前浏览器的 Web Push，其他设备保持开启' : '已关闭 Web Push')
        return
      }
      await persistSettings({ memoryDesktopNotificationsEnabled: false })
      setNotice('已关闭桌面本地通知')
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  async function snoozeMemoryReminders(minutes: number) {
    await runAction(async () => {
      const result = await backend.snoozeMemoryReminders(minutes, selectedGroupId)
      applyData(result.data)
      setNotice(`${result.message}（至 ${result.snoozedUntil.slice(0, 16).replace('T', ' ')}）`)
    })
  }

  async function beginMemoryReview(review: MemoryReview) {
    await runAction(async () => {
      const detail = await backend.loadMemoryCardDetail(review.id)
      setActiveMemoryReview(review)
      setMemoryReviewDetail(detail)
      setMemoryAnswerVisible(false)
      setMemoryConfidence('')
      setActiveLearningFeedbackLoopId(null)
      setMemoryStudyError('')
      setMemoryNoteDraft(review.note ?? '')
      setNotice('请先主动回忆，再显示内容')
    })
  }

  function closeMemoryReview(recordAbandonment = true) {
    if (recordAbandonment && activeLearningFeedbackLoopId) {
      feedback.completeLearningReview(activeLearningFeedbackLoopId, 'abandoned')
    }
    setActiveMemoryReview(null)
    setMemoryReviewDetail(null)
    setMemoryAnswerVisible(false)
    setMemoryConfidence('')
    setActiveLearningFeedbackLoopId(null)
    setMemoryStudyError('')
    setMemoryNoteDraft('')
  }

  async function rateMemoryReview(rating: MemoryRating) {
    if (!activeMemoryReview || !memoryAnswerVisible || busy) return
    setBusy(true)
    setMemoryStudyError('')
    try {
      const result = await backend.rateMemoryReview(activeMemoryReview.id, rating, randomId(), selectedGroupId)
      applyData(result.data)
      if (activeLearningFeedbackLoopId) {
        feedback.completeLearningReview(activeLearningFeedbackLoopId, rating)
        setActiveLearningFeedbackLoopId(null)
      }
      trackProductEvent('generation_reviewed', { correlationId: activeMemoryReview.historyId })
      if (rating === 'again' && result.nextReviewId) {
        const memory = result.data?.memory ?? data?.memory
        const retry = [...(memory?.dueReviews ?? []), ...(memory?.upcomingReviews ?? [])]
          .find((review) => review.id === result.nextReviewId)
          ?? { ...activeMemoryReview, id: result.nextReviewId, stage: activeMemoryReview.stage + 1 }
        if (retry) {
          const detail = await backend.loadMemoryCardDetail(retry.id)
          setActiveMemoryReview(retry)
          setMemoryReviewDetail(detail)
          setMemoryAnswerVisible(false)
          setMemoryConfidence('')
          setMemoryNoteDraft(retry.note ?? '')
          setMemoryActionNotice('已加入本轮错题重练')
          setNotice('回答错误，请再回忆一次这张卡片')
          return
        }
      }
      closeMemoryReview(false)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    } catch (error) {
      const message = errorMessage(error)
      setMemoryStudyError(message)
      setNotice(message)
    } finally {
      setBusy(false)
    }
  }

  async function undoLastMemoryReview() {
    await runAction(async () => {
      const result = await backend.undoLastMemoryReview(selectedGroupId)
      applyData(result.data)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function updateMemoryReview(review: MemoryReview, status: MemoryReview['status']) {
    const postponedUntil = status === 'postponed'
      ? nextMemoryNotifyDateTime(data?.settings.memoryNotifyTime)
      : null
    await runAction(async () => {
      const result = await backend.updateMemoryReviewStatus(review.id, status, postponedUntil, selectedGroupId)
      applyData(result.data)
      const message = status === 'postponed' && postponedUntil
        ? `已推迟到 ${postponedUntil.slice(0, 16)} 复习`
        : result.message
      setMemoryActionNotice(message)
      setNotice(message)
    })
  }

  async function masterActiveMemoryReview() {
    if (!activeMemoryReview) return
    const review = activeMemoryReview
    if (activeLearningFeedbackLoopId) feedback.completeLearningReview(activeLearningFeedbackLoopId, 'mastered')
    closeMemoryReview(false)
    await updateMemoryReview(review, 'skipped')
  }

  async function resolveActiveMemorySnapshot(strategy: 'keep' | 'update') {
    if (!activeMemoryReview) return
    setBusy(true)
    setMemoryStudyError('')
    try {
      const result = await backend.resolveMemoryCardSnapshot(activeMemoryReview.id, strategy, selectedGroupId)
      applyData(result.data)
      setMemoryReviewDetail(result.detail)
      setActiveMemoryReview((current) => current ? { ...current, snapshotOutdated: false } : current)
      setNotice(result.message)
    } catch (error) {
      const message = errorMessage(error)
      setMemoryStudyError(message)
      setNotice(message)
    } finally {
      setBusy(false)
    }
  }

  async function openMemoryCardManager() {
    const historyId = resultSource?.historyId
    if (!historyId) {
      setNotice('请先保存当前结果，再选择要加入复习的条目')
      return
    }
    await runAction(async () => {
      const candidates = await backend.loadMemoryCardCandidates(historyId)
      setMemoryCardManager({ historyId, candidates })
    })
  }

  async function saveMemoryCardSelection(cards: MemoryCardDraft[]) {
    if (!memoryCardManager) return
    await runAction(async () => {
      const result = await backend.syncMemoryCards(memoryCardManager.historyId, cards, selectedGroupId)
      applyData(result.data)
      setMemoryCardManager(null)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function backfillMemory() {
    await runAction(async () => {
      const result = await backend.backfillMemoryPlans(selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function saveMemoryReviewNote() {
    if (!activeMemoryReview) return
    await runAction(async () => {
      const result = await backend.updateMemoryPlanNote(activeMemoryReview.planId, memoryNoteDraft, selectedGroupId)
      applyData(result.data)
      setActiveMemoryReview((current) =>
        current && current.planId === activeMemoryReview.planId
          ? { ...current, note: memoryNoteDraft.trim() }
          : current,
      )
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function batchHandleMemoryLeeches(action: 'postpone' | 'reset') {
    const postponedUntil = action === 'postpone'
      ? nextMemoryNotifyDateTime(data?.settings.memoryNotifyTime)
      : null
    await runAction(async () => {
      const result = await backend.batchHandleMemoryLeeches(action, postponedUntil, selectedGroupId)
      applyData(result.data)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function adjustMemoryWeights() {
    await runAction(async () => {
      const result = await backend.adjustMemoryWeights(selectedGroupId)
      applyData(result.data)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function exportMemoryReviews() {
    await runAction(async () => {
      const exported = await backend.exportMemoryReviews()
      if (browserMode) {
        const exportedName = downloadTextFileFromBrowser(exported.fileName, exported.content)
        setNotice(`已下载复习结果：${exportedName}`)
        return
      }
      const exportedPath = await exportTextFile(exported.fileName, exported.content)
      if (exportedPath) setNotice(`已导出复习结果：${exportedPath}`)
    })
  }

  async function loadMemoryTimeline(review: MemoryReview) {
    await runAction(async () => {
      const timeline = await backend.loadMemoryTimeline(review.planId)
      setMemoryTimeline(timeline)
      setMemoryTimelineTitle(`${memorySourceName(review)} · ${review.historyCreatedAt}`)
    })
  }

  return {
    adjustMemoryWeights,
    backfillMemory,
    batchHandleMemoryLeeches,
    beginMemoryReview,
    closeMemoryReview,
    exportMemoryReviews,
    loadMemoryTimeline,
    masterActiveMemoryReview,
    openMemoryCardManager,
    rateMemoryReview,
    requestMemoryNotificationPermission,
    resolveActiveMemorySnapshot,
    saveMemoryCardSelection,
    saveMemoryReviewNote,
    setMemoryNotificationEnabled,
    snoozeMemoryReminders,
    undoLastMemoryReview,
    updateMemoryReview,
  }
}
