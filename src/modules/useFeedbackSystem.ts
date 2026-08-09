import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  activeFeedbackEvents,
  appendFeedbackEvent,
  createFeedbackEvent,
  FEEDBACK_EVENT_LIMIT,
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
import type {
  BeginFeedbackTrainingInput,
  FeedbackTrainingContext,
  FeedbackTrainingOutcome,
  FeedbackTrainingRevisionStage,
  FeedbackTrainingStrategyStatus,
  FeedbackTrainingVerification,
} from './feedbackTraining'
import { feedbackTrainingRecords, isFeedbackTrainingDue } from './feedbackTraining'
import {
  requestSystemNotificationPermission,
  showSystemNotification,
  subscribeBrowserWebPush,
  syncFeedbackTrainingNotification,
} from './desktopNotifications'
import { isTauriRuntime } from '../backend'
import { useFeedbackBackend, type FeedbackArchive } from './backendHooks'
import { decryptFeedbackArchive, encryptFeedbackArchive, feedbackArchiveChecksum } from './feedbackArchiveCrypto'

export type BeginGenerationFeedbackInput = {
  goal?: string
  intent: string
  sourceLabel: string
}

const FEEDBACK_SYNC_STORAGE_KEY = 'random-token-studio:feedback-sync:v1'

type FeedbackSyncMetadata = {
  cursor: number
  initialized: boolean
  pendingIds: string[]
}

function readFeedbackSyncMetadata(): FeedbackSyncMetadata {
  if (typeof window === 'undefined') return { cursor: 0, initialized: false, pendingIds: [] }
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(FEEDBACK_SYNC_STORAGE_KEY) ?? '{}')
    const value = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
    return {
      cursor: Math.max(0, Number(value.cursor) || 0),
      initialized: value.initialized === true,
      pendingIds: Array.isArray(value.pendingIds)
        ? value.pendingIds.map((entry) => String(entry)).slice(-FEEDBACK_EVENT_LIMIT)
        : [],
    }
  } catch {
    return { cursor: 0, initialized: false, pendingIds: [] }
  }
}

function writeFeedbackSyncMetadata(metadata: FeedbackSyncMetadata) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(FEEDBACK_SYNC_STORAGE_KEY, JSON.stringify(metadata))
  } catch {
    // 中文注释：同步元数据只是性能游标，写入失败时下次退回完整校对，不影响反馈事件本身。
  }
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
  const [initialSync] = useState(() => {
    const metadata = readFeedbackSyncMetadata()
    return { metadata, syncedEventIds: new Set(
      metadata.initialized
      ? state.events
        .map((event) => event.id)
        .filter((id) => !metadata.pendingIds.includes(id))
      : [],
    ) }
  })
  const syncMetadataRef = useRef(initialSync.metadata)
  const syncedEventIdsRef = useRef(initialSync.syncedEventIds)
  const syncedSettingsRef = useRef('')
  const remoteStateEpochRef = useRef(0)
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve())
  const syncRetryTimerRef = useRef<number | null>(null)
  const [syncRetryToken, setSyncRetryToken] = useState(0)

  useEffect(() => {
    writeFeedbackState(state, typeof window === 'undefined' ? undefined : window.localStorage)
    if (!remoteReady) return
    syncMetadataRef.current.pendingIds = state.events
      .map((event) => event.id)
      .filter((id) => !syncedEventIdsRef.current.has(id))
    writeFeedbackSyncMetadata(syncMetadataRef.current)
  }, [remoteReady, state])

  useEffect(() => {
    let active = true
    const hydrate = async () => {
      const epoch = remoteStateEpochRef.current
      try {
        let cursor = syncMetadataRef.current.initialized ? syncMetadataRef.current.cursor : 0
        let hasMore = false
        do {
          const remote = await backend.loadState(cursor)
          if (!active || epoch !== remoteStateEpochRef.current) return
          if (remote.reset) {
            syncedEventIdsRef.current.clear()
            cursor = 0
          }
          remote.events.forEach((event) => syncedEventIdsRef.current.add(event.id))
          syncedSettingsRef.current = remote.settingsConfigured ? JSON.stringify(remote.settings) : ''
          setState((current) => mergeFeedbackStates(current, remote, remote.settingsConfigured))
          cursor = remote.cursor
          hasMore = remote.hasMore
        } while (hasMore)
        syncMetadataRef.current.cursor = cursor
        syncMetadataRef.current.initialized = true
        writeFeedbackSyncMetadata(syncMetadataRef.current)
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
      if (!active) return
      try {
        for (let index = 0; index < unsynced.length; index += 200) {
          const chunk = unsynced.slice(index, index + 200)
          await backend.appendEvents(chunk)
          if (!active) return
          chunk.forEach((event) => syncedEventIdsRef.current.add(event.id))
          syncMetadataRef.current.pendingIds = state.events
            .map((event) => event.id)
            .filter((id) => !syncedEventIdsRef.current.has(id))
          writeFeedbackSyncMetadata(syncMetadataRef.current)
        }
        const serializedSettings = JSON.stringify(state.settings)
        if (serializedSettings !== syncedSettingsRef.current) {
          await backend.saveSettings(state.settings)
          if (active) syncedSettingsRef.current = serializedSettings
        }
        if (active && syncRetryTimerRef.current !== null) {
          window.clearTimeout(syncRetryTimerRef.current)
          syncRetryTimerRef.current = null
        }
      } catch {
        // 中文注释：同步队列保证设置按发生顺序提交；失败时主动重试，不依赖用户再次修改状态。
        if (active && syncRetryTimerRef.current === null) {
          syncRetryTimerRef.current = window.setTimeout(() => {
            syncRetryTimerRef.current = null
            setSyncRetryToken((current) => current + 1)
          }, 5_000)
        }
      }
    }
    const queued = syncQueueRef.current.catch(() => undefined).then(flush)
    syncQueueRef.current = queued
    return () => {
      active = false
      if (syncRetryTimerRef.current !== null) {
        window.clearTimeout(syncRetryTimerRef.current)
        syncRetryTimerRef.current = null
      }
    }
  }, [backend, remoteReady, state.events, state.settings, syncRetryToken])

  useEffect(() => {
    const current = new Date()
    const nextMidnight = new Date(current)
    nextMidnight.setHours(24, 0, 0, 50)
    const nextFollowUp = [
      ...pendingFeedbackLoops(state.events).map((loop) => loop.followUpAt),
      ...feedbackTrainingRecords(state.events)
        .filter((record) => record.status === 'pending')
        .map((record) => record.followUpAt),
    ]
      .map((value) => Date.parse(value ?? ''))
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

  useEffect(() => {
    const records = feedbackTrainingRecords(state.events).filter((record) => record.status === 'pending')
    const dueAt = records
      .map((record) => record.followUpAt)
      .filter((value): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)))
      .sort((left, right) => Date.parse(left) - Date.parse(right))[0]
    void syncFeedbackTrainingNotification({
      count: records.length,
      dueAt,
      enabled: state.settings.enabled && state.settings.trainingReminders,
      quietHoursEnd: state.settings.quietHoursEnd,
      quietHoursStart: state.settings.quietHoursStart,
    })
  }, [state.events, state.settings.enabled, state.settings.quietHoursEnd, state.settings.quietHoursStart, state.settings.trainingReminders])

  useEffect(() => {
    if (isTauriRuntime() || !state.settings.enabled || !state.settings.trainingReminders) return
    const now = new Date()
    const insideQuiet = state.settings.quietHoursStart > state.settings.quietHoursEnd
      ? now.getHours() >= state.settings.quietHoursStart || now.getHours() < state.settings.quietHoursEnd
      : now.getHours() >= state.settings.quietHoursStart && now.getHours() < state.settings.quietHoursEnd
    if (insideQuiet) return
    const due = feedbackTrainingRecords(state.events).filter((record) => isFeedbackTrainingDue(record, now))
    if (!due.length) return
    const noticeKey = `random-token-studio:feedback-reminder:${now.toISOString().slice(0, 10)}:${due.map((record) => record.id).join(',')}`
    if (window.localStorage.getItem(noticeKey)) return
    window.localStorage.setItem(noticeKey, 'shown')
    void showSystemNotification(
      '蓍蔡反馈训练',
      due.length > 1 ? `${due.length} 个调整等待回到真实行动中验证` : '一个调整已经可以验证',
    )
  }, [state.events, state.settings.enabled, state.settings.quietHoursEnd, state.settings.quietHoursStart, state.settings.trainingReminders, summaryNow])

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

  const beginFeedbackTraining = useCallback((input: BeginFeedbackTrainingInput) => {
    const loopId = input.loopId?.trim().slice(0, 120) || feedbackId('training')
    const privateMode = state.settings.sensitiveMode
    if (!input.loopId && input.signal?.trim()) record({
      context: input.context,
      label: '反馈训练 · 捕捉信号',
      loopId,
      meta: { training: true, trainingStage: 'signal' },
      note: privateMode ? undefined : input.signal.trim().slice(0, 500),
      phase: 'intent',
      source: 'explicit',
      value: 'captured',
    })
    record({
      context: input.context,
      label: '反馈训练 · 行动前预测',
      loopId,
      meta: {
        confidence: Math.max(0, Math.min(100, Math.round(input.confidence))),
        experimentCondition: privateMode ? null : input.experimentCondition ?? null,
        experimentId: privateMode ? null : input.experimentId?.trim().slice(0, 120) || null,
        experimentTargetPerCondition: input.experimentId
          ? Math.max(3, Math.min(50, Math.round(input.experimentTargetPerCondition ?? 3)))
          : null,
        goal: privateMode ? '私密训练' : input.title.trim().slice(0, 160),
        metricName: privateMode ? null : input.metricName?.trim().slice(0, 80) || null,
        metricDirection: input.experimentId ? input.metricDirection ?? 'lower' : null,
        parentLoopId: input.parentLoopId?.slice(0, 120) || null,
        training: true,
        trainingStage: 'prediction',
        washoutHours: input.experimentId
          ? Math.max(0, Math.min(720, Number(input.washoutHours) || 0))
          : null,
      },
      note: privateMode ? undefined : input.prediction.trim().slice(0, 500),
      phase: 'intent',
      source: 'explicit',
      value: 'predicted',
    })
    return loopId
  }, [record, state.settings.sensitiveMode])

  const recordFeedbackTrainingOutcome = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    value: FeedbackTrainingOutcome,
    note: string,
    durationMinutes?: number,
    metricValue?: number,
    experimentAdhered?: boolean,
    experimentConfounders?: string,
  ) => {
    record({
      context,
      label: '反馈训练 · 真实结果',
      loopId,
      meta: {
        durationMinutes: Number.isFinite(durationMinutes) ? Math.max(0, Number(durationMinutes)) : null,
        metricValue: Number.isFinite(metricValue) ? Number(metricValue) : null,
        experimentAdhered: typeof experimentAdhered === 'boolean' ? experimentAdhered : null,
        experimentConfounders: state.settings.sensitiveMode
          ? null
          : experimentConfounders?.trim().slice(0, 300) || null,
        training: true,
        trainingStage: 'result',
      },
      note: state.settings.sensitiveMode ? undefined : note.trim().slice(0, 500),
      phase: 'outcome',
      source: 'explicit',
      value,
    })
  }, [record, state.settings.sensitiveMode])

  const recordFeedbackTrainingCalibration = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    note: string,
  ) => {
    record({
      context,
      label: '反馈训练 · 校准发现',
      loopId,
      meta: { training: true, trainingStage: 'calibration' },
      note: state.settings.sensitiveMode ? undefined : note.trim().slice(0, 500),
      phase: 'assessment',
      source: 'explicit',
      value: 'calibrated',
    })
  }, [record, state.settings.sensitiveMode])

  const recordFeedbackTrainingAdjustment = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    note: string,
    delayDays: number,
  ) => {
    const normalizedDelay = [1, 3, 7, 14].includes(delayDays) ? delayDays : 1
    record({
      context,
      label: '反馈训练 · 下一次调整',
      loopId,
      meta: {
        followUpAt: new Date(Date.now() + normalizedDelay * 24 * 60 * 60 * 1000).toISOString(),
        training: true,
        trainingStage: 'adjustment',
      },
      note: state.settings.sensitiveMode ? undefined : note.trim().slice(0, 500),
      phase: 'action',
      source: 'explicit',
      value: 'adjusted',
    })
    setSummaryNow(new Date())
  }, [record, state.settings.sensitiveMode])

  const verifyFeedbackTraining = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    value: FeedbackTrainingVerification,
    note?: string,
  ) => {
    record({
      context,
      label: '反馈训练 · 延迟验证',
      loopId,
      meta: { training: true, trainingStage: 'verification' },
      note: state.settings.sensitiveMode ? undefined : note?.trim().slice(0, 500) || undefined,
      phase: 'reflection',
      source: 'explicit',
      value,
    })
    setSummaryNow(new Date())
  }, [record, state.settings.sensitiveMode])

  const reviseFeedbackTraining = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    stage: FeedbackTrainingRevisionStage,
    note: string,
  ) => {
    const labels: Record<FeedbackTrainingRevisionStage, string> = {
      adjustment: '下一次调整',
      calibration: '校准发现',
      prediction: '行动前预测',
      result: '真实结果',
    }
    const phases: Record<FeedbackTrainingRevisionStage, FeedbackEvent['phase']> = {
      adjustment: 'action',
      calibration: 'assessment',
      prediction: 'intent',
      result: 'outcome',
    }
    record({
      context,
      label: `反馈训练 · 修订${labels[stage]}`,
      loopId,
      meta: { revision: true, training: true, trainingStage: stage },
      note: state.settings.sensitiveMode ? undefined : note.trim().slice(0, 500),
      phase: phases[stage],
      source: 'explicit',
      value: 'revised',
    })
  }, [record, state.settings.sensitiveMode])

  const setFeedbackTrainingStrategy = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    status: FeedbackTrainingStrategyStatus,
  ) => {
    record({
      context,
      label: status === 'active' ? '保存到个人策略库' : '归档个人策略',
      loopId,
      meta: { strategyStatus: status, training: true, trainingStage: 'strategy' },
      phase: 'action',
      source: 'explicit',
      value: status === 'active' ? 'strategy-saved' : 'strategy-archived',
    })
  }, [record])

  const rateFeedbackTrainingExperience = useCallback((
    target: 'coach' | 'reminder',
    value: 'helpful' | 'partial' | 'unhelpful',
    reason?: string,
  ) => {
    record({
      context: 'system',
      label: target === 'reminder' ? '评价反馈提醒' : '评价证据型教练',
      meta: {
        experienceTarget: target,
        reason: reason?.slice(0, 120) || null,
        trainingExperience: true,
      },
      phase: 'assessment',
      source: 'explicit',
      value,
    })
  }, [record])

  const deleteFeedbackTraining = useCallback((loopId: string) => {
    const deletion = createFeedbackEvent({
      context: 'system',
      label: '删除反馈训练记录',
      loopId,
      meta: { deleted: true, training: true },
      phase: 'action',
      source: 'explicit',
      value: 'training-deleted',
    })
    setState((current) => ({
      ...current,
      events: [...current.events.filter((event) => event.loopId !== loopId), deletion].slice(-FEEDBACK_EVENT_LIMIT),
    }))
  }, [])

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

  const enableFeedbackTrainingReminders = useCallback(async () => {
    const granted = await requestSystemNotificationPermission()
    if (granted && !isTauriRuntime() && window.isSecureContext && 'serviceWorker' in navigator) {
      const config = await backend.getWebPushConfig()
      const subscription = await subscribeBrowserWebPush(config.publicKey)
      await backend.registerWebPushSubscription(
        subscription,
        Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      )
    }
    if (granted) updateSettings({ trainingReminders: true })
    return granted
  }, [backend, updateSettings])

  const clear = useCallback(async () => {
    const operation = syncQueueRef.current.catch(() => undefined).then(async () => {
      await backend.clearEvents()
      remoteStateEpochRef.current += 1
      syncedEventIdsRef.current.clear()
      syncMetadataRef.current = { cursor: 0, initialized: false, pendingIds: [] }
      writeFeedbackSyncMetadata(syncMetadataRef.current)
      setState((current) => ({ ...current, events: [] }))
    })
    syncQueueRef.current = operation.catch(() => undefined)
    await operation
  }, [backend])

  const importPayload = useCallback(async (
    text: string,
    mode: 'merge' | 'replace' = 'merge',
    password?: string,
  ) => {
    const plaintext = await decryptFeedbackArchive(text, password)
    const parsed: unknown = JSON.parse(plaintext)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('反馈归档格式不正确')
    const source = parsed as Record<string, unknown>
    if (!Array.isArray(source.events)) throw new Error('反馈归档缺少事件记录')
    if (source.integrity && typeof source.integrity === 'object' && !Array.isArray(source.integrity)) {
      const integrity = source.integrity as Record<string, unknown>
      const checksum = await feedbackArchiveChecksum({
        events: source.events,
        settings: source.settings,
        version: source.version,
      })
      if (integrity.algorithm !== 'SHA-256' || integrity.checksum !== checksum) {
        throw new Error('反馈归档完整性校验失败，文件可能不完整或已被修改')
      }
    }
    const normalized = normalizeFeedbackState(source, new Date(), Number.POSITIVE_INFINITY)
    const archive: FeedbackArchive = {
      exportedAt: typeof source.exportedAt === 'string' ? source.exportedAt : undefined,
      events: activeFeedbackEvents(normalized.events),
      settings: source.settings && typeof source.settings === 'object' && !Array.isArray(source.settings)
        ? normalized.settings
        : undefined,
      version: source.version === 2 ? 2 : 1,
    }
    let result: Awaited<ReturnType<typeof backend.importArchive>> | undefined
    const chunkCount = Math.max(1, Math.ceil(archive.events.length / 5_000))
    const transferId = chunkCount > 1 ? feedbackId('archive-import') : undefined
    for (let index = 0; index < archive.events.length || (index === 0 && archive.events.length === 0); index += 5_000) {
      const chunkIndex = Math.floor(index / 5_000)
      result = await backend.importArchive({
        ...archive,
        events: archive.events.slice(index, index + 5_000),
        settings: index === 0 ? archive.settings : undefined,
      }, mode, transferId ? { chunkIndex, finalChunk: chunkIndex === chunkCount - 1, transferId } : undefined)
      if (!archive.events.length) break
    }
    if (!result?.state) throw new Error('反馈归档没有完整导入')
    const next = normalizeFeedbackState(result.state)
    remoteStateEpochRef.current += 1
    syncedEventIdsRef.current = new Set(next.events.map((event) => event.id))
    syncMetadataRef.current = {
      cursor: Math.max(0, Number(result.state.cursor) || 0),
      initialized: true,
      pendingIds: [],
    }
    writeFeedbackSyncMetadata(syncMetadataRef.current)
    setState(next)
    return { importedCount: result.importedCount, skippedCount: result.skippedCount }
  }, [backend])

  const loops = useMemo(() => feedbackLoops(state.events), [state.events])
  const pending = useMemo(() => pendingFeedbackLoops(state.events), [state.events])
  const summary = useMemo(() => {
    const base = feedbackSummary(state.events, summaryNow)
    const training = feedbackTrainingRecords(state.events)
    const trainingPending = training.filter((record) => record.status === 'pending')
    const trainingDue = trainingPending.filter((record) => isFeedbackTrainingDue(record, summaryNow)).length
    return {
      ...base,
      dueCount: base.dueCount + trainingDue,
      pendingCount: base.pendingCount + trainingPending.length,
      scheduledCount: base.scheduledCount + trainingPending.length - trainingDue,
    }
  }, [state.events, summaryNow])
  const insights = useMemo(() => feedbackInsights(state.events), [state.events])

  return {
    assessGeneration,
    beginFeedbackTraining,
    beginLearningReview,
    beginGeneration,
    clear,
    completeLearningReview,
    deleteFeedbackTraining,
    enableFeedbackTrainingReminders,
    events: state.events,
    exportPayload: async (password?: string) => {
      const events: FeedbackEvent[] = []
      let cursor = 0
      let hasMore: boolean
      let snapshotMaxId: number | undefined
      let snapshotTotalEventCount: number | undefined
      let settings = state.settings
      let exportedAt = new Date().toISOString()
      do {
        const previousCursor = cursor
        const page = await backend.exportArchive(cursor, 2_000, snapshotMaxId, snapshotTotalEventCount)
        events.push(...page.archive.events)
        if (snapshotMaxId === undefined) {
          settings = page.archive.settings ?? settings
          exportedAt = page.archive.exportedAt ?? exportedAt
        }
        snapshotMaxId = page.snapshotMaxId
        snapshotTotalEventCount = page.totalEventCount
        cursor = page.cursor
        hasMore = page.hasMore
        if (hasMore && cursor <= previousCursor) throw new Error('反馈归档分页游标未推进')
      } while (hasMore)
      const content = {
        exportedAt,
        events: activeFeedbackEvents(events),
        settings,
        version: 2,
      } as const
      const plaintext = JSON.stringify({
        ...content,
        integrity: {
          algorithm: 'SHA-256',
          checksum: await feedbackArchiveChecksum({
            events: content.events,
            settings: content.settings,
            version: content.version,
          }),
        },
      }, null, 2)
      return password ? encryptFeedbackArchive(plaintext, password) : plaintext
    },
    insights,
    importPayload,
    linkGenerationHistory,
    loops,
    pending,
    recordCheckIn,
    recordFeedbackAction,
    recordFeedbackTrainingAdjustment,
    recordFeedbackTrainingCalibration,
    recordFeedbackTrainingOutcome,
    rateFeedbackTrainingExperience,
    reviseFeedbackTraining,
    recordGenerationOutcome,
    recordSystemNotice,
    reflectOnLoop,
    settings: state.settings,
    setFeedbackTrainingStrategy,
    summary,
    updateSettings,
    verifyFeedbackTraining,
  }
}
