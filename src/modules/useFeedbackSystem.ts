import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  appendFeedbackEvent,
  createFeedbackEvent,
  feedbackId,
  feedbackInsights,
  feedbackLoops,
  feedbackSummary,
  generationFollowUpAt,
  mergeFeedbackStates,
  normalizeFeedbackState,
  pendingFeedbackLoops,
  privacySafeSystemNotice,
  readFeedbackState,
  writeFeedbackState,
  type FeedbackContext,
  type FeedbackActionRequest,
  type FeedbackEvent,
  type FeedbackSettings,
  type LearningConfidence,
} from './feedbackSystem'
import { useFeedbackBackend } from './backendHooks'

export type BeginGenerationFeedbackInput = {
  goal?: string
  intent: string
  sourceLabel: string
}

/** 中文注释：统一反馈层仅持久化结构化信号，不保存生成正文、素材正文或访问凭据。 */
export function useFeedbackSystem() {
  const backend = useFeedbackBackend()
  const [state, setState] = useState(() =>
    readFeedbackState(typeof window === 'undefined' ? undefined : window.localStorage),
  )
  const [summaryNow, setSummaryNow] = useState(() => new Date())
  const [remoteReady, setRemoteReady] = useState(false)
  const lastSystemNoticeRef = useRef({ message: '', recordedAt: 0 })
  const syncedEventIdsRef = useRef(new Set<string>())

  useEffect(() => {
    writeFeedbackState(state, typeof window === 'undefined' ? undefined : window.localStorage)
  }, [state])

  useEffect(() => {
    let active = true
    const hydrate = async () => {
      try {
        const remote = await backend.loadState()
        if (!active) return
        syncedEventIdsRef.current = new Set(remote.events.map((event) => event.id))
        setState((current) => mergeFeedbackStates(current, remote, remote.settingsConfigured))
      } catch {
        // 中文注释：服务暂时不可用时继续使用本地反馈；后续写入或重新打开应用会再次同步。
      } finally {
        if (active) setRemoteReady(true)
      }
    }
    void hydrate()
    const refreshOnVisible = () => {
      if (document.visibilityState !== 'visible') return
      void hydrate()
    }
    document.addEventListener('visibilitychange', refreshOnVisible)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', refreshOnVisible)
    }
  }, [backend])

  useEffect(() => {
    if (!remoteReady) return
    let active = true
    const unsynced = state.events.filter((event) => !syncedEventIdsRef.current.has(event.id))
    const flush = async () => {
      try {
        for (let index = 0; index < unsynced.length; index += 200) {
          const chunk = unsynced.slice(index, index + 200)
          await backend.appendEvents(chunk)
          if (!active) return
          chunk.forEach((event) => syncedEventIdsRef.current.add(event.id))
        }
        await backend.saveSettings(state.settings)
      } catch {
        // 中文注释：本地状态仍是事实来源；网络或服务恢复后，下次状态变化会重试未同步事件。
      }
    }
    void flush()
    return () => { active = false }
  }, [backend, remoteReady, state.events, state.settings])

  useEffect(() => {
    const current = new Date()
    const nextMidnight = new Date(current)
    nextMidnight.setHours(24, 0, 0, 50)
    const nextFollowUp = pendingFeedbackLoops(state.events)
      .map((loop) => Date.parse(loop.followUpAt ?? ''))
      .filter((time) => Number.isFinite(time) && time > current.getTime())
      .sort((left, right) => left - right)[0]
    const refreshAt = Math.min(nextMidnight.getTime(), nextFollowUp ?? Number.POSITIVE_INFINITY)
    // 中文注释：仅在复盘到期或跨日时刷新摘要，不用持续轮询制造后台开销。
    const timer = window.setTimeout(
      () => setSummaryNow(new Date()),
      Math.max(50, refreshAt - current.getTime()),
    )
    return () => window.clearTimeout(timer)
  }, [state.events, summaryNow])

  const record = useCallback((event: Omit<FeedbackEvent, 'createdAt' | 'id'>) => {
    setState((current) => appendFeedbackEvent(current, createFeedbackEvent(event)))
  }, [])

  const beginGeneration = useCallback((input: BeginGenerationFeedbackInput) => {
    const loopId = feedbackId('loop')
    record({
      context: 'generation',
      label: '开始一次生成',
      loopId,
      meta: {
        goal: input.goal?.trim().slice(0, 160) || null,
        sourceLabel: input.sourceLabel.slice(0, 120),
      },
      phase: 'intent',
      source: 'explicit',
      value: input.intent,
    })
    return loopId
  }, [record])

  const recordGenerationOutcome = useCallback((
    loopId: string,
    value: 'cancelled' | 'generated',
    meta: Record<string, boolean | number | string | null> = {},
  ) => {
    record({
      context: 'generation',
      label: value === 'generated' ? '生成完成' : '生成已取消',
      loopId,
      meta,
      phase: 'outcome',
      source: 'system',
      value,
    })
  }, [record])

  const beginLearningReview = useCallback((reviewId: number, confidence: LearningConfidence) => {
    const loopId = feedbackId('learning')
    record({
      context: 'learning',
      label: '记录显示答案前的确定程度',
      loopId,
      meta: { reviewId },
      phase: 'intent',
      source: 'explicit',
      value: confidence,
    })
    return loopId
  }, [record])

  const completeLearningReview = useCallback((loopId: string, rating: string) => {
    record({
      context: 'learning',
      label: '对照真实回忆结果',
      loopId,
      phase: 'reflection',
      source: 'explicit',
      value: rating,
    })
  }, [record])

  const assessGeneration = useCallback((loopId: string, value: string, reason?: string) => {
    const followUpAt = generationFollowUpAt(value)
    record({
      context: 'generation',
      label: '评价生成结果',
      loopId,
      meta: followUpAt ? { followUpAt } : undefined,
      phase: 'assessment',
      reason,
      source: 'explicit',
      value,
    })
  }, [record])

  const linkGenerationHistory = useCallback((loopId: string, historyId: number, historyCreatedAt?: string) => {
    if (!Number.isInteger(historyId) || historyId <= 0) return
    record({
      context: 'generation',
      label: '关联生成历史',
      loopId,
      meta: {
        historyCreatedAt: historyCreatedAt?.trim() || null,
        historyId,
      },
      phase: 'action',
      source: 'system',
      value: 'history-linked',
    })
  }, [record])

  const reflectOnLoop = useCallback((loopId: string, value: string, note?: string) => {
    record({
      context: 'generation',
      label: '记录后续结果',
      loopId,
      note: note?.trim().slice(0, 500) || undefined,
      phase: 'reflection',
      source: 'explicit',
      value,
    })
  }, [record])

  const recordCheckIn = useCallback((context: Exclude<FeedbackContext, 'generation' | 'system'>, value: string) => {
    const loopId = feedbackId('check-in')
    record({
      context,
      label: `${context}状态记录`,
      loopId,
      meta: { checkIn: true },
      phase: 'reflection',
      source: 'explicit',
      value,
    })
  }, [record])

  const recordFeedbackAction = useCallback((request: FeedbackActionRequest) => {
    record({
      context: request.context,
      label: '执行反馈建议',
      loopId: request.loopId,
      meta: {
        sourceId: request.sourceId.slice(0, 120),
        target: request.action.target,
      },
      phase: 'action',
      source: 'explicit',
      value: request.action.id,
    })
  }, [record])

  const recordSystemNotice = useCallback((message: string) => {
    const normalized = message.trim()
    if (!normalized || !state.settings.enabled || !state.settings.captureSystemNotices) return
    const now = Date.now()
    if (
      lastSystemNoticeRef.current.message === normalized
      && now - lastSystemNoticeRef.current.recordedAt < 1500
    ) return
    lastSystemNoticeRef.current = { message: normalized, recordedAt: now }
    const safeMessage = privacySafeSystemNotice(normalized)
    if (!safeMessage) return
    const value = /失败|错误|无法|不可用|冲突|拒绝/.test(normalized)
      ? 'error'
      : /取消|停止|忽略|警告|不足|超过/.test(normalized)
        ? 'warning'
        : 'info'
    record({
      context: 'system',
      label: safeMessage,
      phase: 'outcome',
      source: 'system',
      value,
    })
  }, [record, state.settings.captureSystemNotices, state.settings.enabled])

  const updateSettings = useCallback((patch: Partial<FeedbackSettings>) => {
    setState((current) => normalizeFeedbackState({
      ...current,
      settings: { ...current.settings, ...patch },
    }))
  }, [])

  const clear = useCallback(() => {
    syncedEventIdsRef.current.clear()
    setState((current) => ({ ...current, events: [] }))
    void backend.clearEvents().catch(() => undefined)
  }, [backend])

  const loops = useMemo(() => feedbackLoops(state.events), [state.events])
  const pending = useMemo(() => pendingFeedbackLoops(state.events), [state.events])
  const summary = useMemo(() => feedbackSummary(state.events, summaryNow), [state.events, summaryNow])
  const insights = useMemo(() => feedbackInsights(state.events), [state.events])

  return {
    assessGeneration,
    beginLearningReview,
    beginGeneration,
    clear,
    completeLearningReview,
    events: state.events,
    exportPayload: () => JSON.stringify({ exportedAt: new Date().toISOString(), ...state }, null, 2),
    insights,
    linkGenerationHistory,
    loops,
    pending,
    recordCheckIn,
    recordFeedbackAction,
    recordGenerationOutcome,
    recordSystemNotice,
    reflectOnLoop,
    settings: state.settings,
    summary,
    updateSettings,
  }
}
