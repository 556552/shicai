import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  activeFeedbackEvents,
  appendFeedbackEvent,
  createFeedbackEvent,
  FEEDBACK_CONNECTIVITY_OUTAGE_THRESHOLD_MS,
  FEEDBACK_EVENT_LIMIT,
  feedbackConnectivityNoticeState,
  feedbackId,
  feedbackInsights,
  feedbackLoops,
  feedbackSummaryFromLoops,
  generationFollowUpAt,
  mergeFeedbackStates,
  normalizeFeedbackState,
  pendingFeedbackLoopsFromLoops,
  privacySafeSystemNotice,
  readFeedbackState,
  syncedFeedbackEventIds,
  writeFeedbackState,
  type FeedbackContext,
  type FeedbackActionRequest,
  type FeedbackEvidenceReference,
  type FeedbackEvent,
  type FeedbackSettings,
  type LearningConfidence,
} from './feedbackSystem'
import type {
  BeginFeedbackTrainingInput,
  FeedbackTrainingContext,
  FeedbackTrainingCriterionResult,
  FeedbackTrainingEvidenceSource,
  FeedbackTrainingOutcome,
  FeedbackTrainingOptionalStage,
  FeedbackTrainingRevisionStage,
  FeedbackTrainingStrategyStatus,
  FeedbackTrainingVerification,
} from './feedbackTraining'
import { feedbackTrainingRecords, isFeedbackTrainingDue, randomFeedbackExperimentCondition } from './feedbackTraining'
import { DEFAULT_FEEDBACK_DECISION_POLICY_CONFIG, feedbackDecisionAudit, feedbackDecisionMeta, feedbackInterventionDecision } from './feedbackDecisionPolicy'
import {
  requestSystemNotificationPermission,
  showSystemNotification,
  subscribeBrowserWebPush,
  syncFeedbackTrainingNotification,
} from './desktopNotifications'
import { isTauriRuntime } from '../backend'
import { useFeedbackBackend, type FeedbackArchive } from './backendHooks'
import { FEEDBACK_PERSIST_THROTTLE_MS } from './appRuntimeConstants'
import { readLocalStorageItem, writeLocalStorageItem } from './appRuntime'

function feedbackEventSyncEligible(event: FeedbackEvent) {
  return !event.envelope || (event.envelope.storageScope === 'account' && event.envelope.retentionPolicy === 'account-setting')
}

export type BeginGenerationFeedbackInput = {
  goal?: string
  intent: string
  sourceLabel: string
}

const FEEDBACK_SYNC_STORAGE_KEY = 'random-token-studio:feedback-sync:v1'
const FEEDBACK_DECISION_STORAGE_KEY = 'random-token-studio:feedback-decision:last'
export const FEEDBACK_CLEAR_STORAGE_KEY = 'random-token-studio:feedback-cleared:v1'
// localStorage 属性访问本身也可能抛出 SecurityError，统一经过安全入口。
const feedbackStorage = { getItem: readLocalStorageItem, setItem: writeLocalStorageItem }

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
    readFeedbackState(feedbackStorage),
  )
  const [summaryNow, setSummaryNow] = useState(() => new Date())
  const [remoteReady, setRemoteReady] = useState(false)
  const lastSystemNoticeRef = useRef({ message: '', recordedAt: 0 })
  const connectivityNoticeRef = useRef({
    offlineRecorded: false,
    offlineTimer: null as number | null,
  })
  const lastFeedbackDecisionRef = useRef('')
  const lastFeedbackNoticeRef = useRef('')
  const [initialSync] = useState(() => {
    const metadata = readFeedbackSyncMetadata()
    return {
      metadata,
      syncedEventIds: syncedFeedbackEventIds(state.events, metadata.pendingIds, metadata.initialized),
    }
  })
  const syncMetadataRef = useRef(initialSync.metadata)
  const syncedEventIdsRef = useRef(initialSync.syncedEventIds)
  const syncedSettingsRef = useRef('')
  const remoteStateEpochRef = useRef(0)
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve())
  const syncRetryTimerRef = useRef<number | null>(null)
  const [syncRetryToken, setSyncRetryToken] = useState(0)
  const loops = useMemo(() => feedbackLoops(state.events), [state.events])
  const pending = useMemo(() => pendingFeedbackLoopsFromLoops(loops), [loops])
  const trainingRecords = useMemo(() => feedbackTrainingRecords(state.events), [state.events])
  const persistStateRef = useRef(state)
  const persistTimerRef = useRef(0)
  const remoteReadyRef = useRef(remoteReady)

  // pagehide 可能紧跟在提交之后触发；布局阶段同步快照，保证刷新时不会写回上一帧数据。
  useLayoutEffect(() => {
    persistStateRef.current = state
    remoteReadyRef.current = remoteReady
  }, [remoteReady, state])

  const persistFeedbackNow = useCallback(() => {
    if (persistTimerRef.current) {
      window.clearTimeout(persistTimerRef.current)
      persistTimerRef.current = 0
    }
    if (typeof window === 'undefined') return
    const next = persistStateRef.current
    writeFeedbackState(next, feedbackStorage)
    if (!remoteReadyRef.current) return
    syncMetadataRef.current.pendingIds = next.events
      .filter(feedbackEventSyncEligible)
      .map((event) => event.id)
      .filter((id) => !syncedEventIdsRef.current.has(id))
    writeFeedbackSyncMetadata(syncMetadataRef.current)
  }, [])

  const schedulePersistFeedback = useCallback(() => {
    if (typeof window === 'undefined' || persistTimerRef.current) return
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = 0
      persistFeedbackNow()
    }, FEEDBACK_PERSIST_THROTTLE_MS)
  }, [persistFeedbackNow])

  useEffect(() => {
    schedulePersistFeedback()
  }, [schedulePersistFeedback, state])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const flush = () => persistFeedbackNow()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      flush()
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [persistFeedbackNow])

  useEffect(() => {
    if (state.settings.enabled && state.settings.captureSystemNotices) return
    if (connectivityNoticeRef.current.offlineTimer !== null) {
      window.clearTimeout(connectivityNoticeRef.current.offlineTimer)
      connectivityNoticeRef.current.offlineTimer = null
    }
    connectivityNoticeRef.current.offlineRecorded = false
  }, [state.settings.captureSystemNotices, state.settings.enabled])

  useEffect(() => () => {
    if (connectivityNoticeRef.current.offlineTimer !== null) {
      window.clearTimeout(connectivityNoticeRef.current.offlineTimer)
    }
  }, [])

  useEffect(() => {
    const handleClearFromAnotherTab = (event: StorageEvent) => {
      if (event.key !== FEEDBACK_CLEAR_STORAGE_KEY || !event.newValue) return
      const clearedAt = Date.parse(event.newValue)
      if (!Number.isFinite(clearedAt)) return
      remoteStateEpochRef.current += 1
      syncedEventIdsRef.current.clear()
      syncMetadataRef.current = { cursor: 0, initialized: false, pendingIds: [] }
      writeFeedbackSyncMetadata(syncMetadataRef.current)
      // 中文注释：清空标记跨标签广播，避免旧标签页稍后把已清除记录重新写回本地缓存。
      setState((current) => ({
        ...current,
        events: current.events.filter((item) => Date.parse(item.createdAt) > clearedAt),
      }))
    }
    window.addEventListener('storage', handleClearFromAnotherTab)
    return () => window.removeEventListener('storage', handleClearFromAnotherTab)
  }, [])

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
    const unsynced = state.events.filter((event) => feedbackEventSyncEligible(event) && !syncedEventIdsRef.current.has(event.id))
    const flush = async () => {
      if (!active) return
      try {
        for (let index = 0; index < unsynced.length; index += 200) {
          const chunk = unsynced.slice(index, index + 200)
          await backend.appendEvents(chunk)
          if (!active) return
          chunk.forEach((event) => syncedEventIdsRef.current.add(event.id))
          syncMetadataRef.current.pendingIds = state.events
            .filter(feedbackEventSyncEligible)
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
      ...pending.map((loop) => loop.followUpAt),
      ...trainingRecords
        .filter((record) => record.status === 'pending')
        .map((record) => record.followUpAt),
    ]
      .map((value) => Date.parse(value ?? ''))
      .filter((time) => Number.isFinite(time) && time > current.getTime())
      .sort((left, right) => left - right)[0]
    const researchDecisionsActive = state.settings.researchDesign === 'shadow'
      || (state.settings.allowExperimentalInterventions
        && (state.settings.researchDesign !== 'off' || state.settings.researchModeEnabled))
    const opportunityWindowMs = DEFAULT_FEEDBACK_DECISION_POLICY_CONFIG.opportunityWindowMinutes * 60 * 1_000
    const nextDecisionOpportunity = researchDecisionsActive
      ? (Math.floor(current.getTime() / opportunityWindowMs) + 1) * opportunityWindowMs + 50
      : Number.POSITIVE_INFINITY
    const refreshAt = Math.min(nextMidnight.getTime(), nextFollowUp ?? Number.POSITIVE_INFINITY, nextDecisionOpportunity)
    // 中文注释：普通模式只在复盘到期或跨日刷新；研究模式额外按决策时刻刷新概率账本。
    const timer = window.setTimeout(
      () => setSummaryNow(new Date()),
      Math.max(50, refreshAt - current.getTime()),
    )
    return () => window.clearTimeout(timer)
  }, [pending, state.settings.allowExperimentalInterventions, state.settings.researchDesign, state.settings.researchModeEnabled, summaryNow, trainingRecords])

  useEffect(() => {
    const records = trainingRecords.filter((record) => record.status === 'pending')
    const dueAt = records
      .map((record) => record.followUpAt)
      .filter((value): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)))
      .sort((left, right) => Date.parse(left) - Date.parse(right))[0]
    const decisionAt = dueAt ? new Date(Math.max(Date.now(), Date.parse(dueAt))) : new Date()
    const decision = feedbackInterventionDecision(state.events, state.settings, decisionAt, {
      availability: navigator.onLine ? document.visibilityState === 'visible' ? 'available' : 'busy' : 'offline',
      device: 'web',
    })
    void syncFeedbackTrainingNotification({
      count: records.length,
      dueAt,
      enabled: state.settings.enabled && state.settings.trainingReminders && decision.chosenAction !== 'none',
      quietHoursEnd: state.settings.quietHoursEnd,
      quietHoursStart: state.settings.quietHoursStart,
    })
  }, [state.events, state.settings, summaryNow, trainingRecords])

  useEffect(() => {
    if (isTauriRuntime() || !state.settings.enabled || !state.settings.trainingReminders) return
    const now = new Date()
    const decision = feedbackInterventionDecision(state.events, state.settings, now, {
      availability: navigator.onLine ? document.visibilityState === 'visible' ? 'available' : 'busy' : 'offline',
      device: 'web',
    })
    const next = decision.next
    const localDay = `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, '0')}-${`${now.getDate()}`.padStart(2, '0')}`
    const decisionKey = `random-token-studio:feedback-decision:${decision.opportunityId ?? `${localDay}:${next?.id ?? decision.reason}`}`
    const logDecision = () => {
      if (lastFeedbackDecisionRef.current === decisionKey) return
      lastFeedbackDecisionRef.current = decisionKey
      setState((current) => appendFeedbackEvent(current, createFeedbackEvent({
        context: next?.context ?? 'system',
        envelope: {
          actor: 'system',
          consentScope: decision.researchArm ? 'research-opt-in' : 'sync',
          decision: feedbackDecisionAudit(decision),
          evidenceReferences: next ? [{ id: next.loopId, kind: 'event', verificationStatus: 'user-confirmed' }] : [],
          occurredAt: now.toISOString(),
          provenance: { source: 'system', uncertainty: 1 - decision.confidence, verificationStatus: 'unverified' },
          recordedAt: now.toISOString(),
          retentionPolicy: 'account-setting',
          schemaVersion: 2,
          sensitivity: next?.context === 'life' ? 'sensitive' : 'personal',
          storageScope: 'account',
        },
        label: '反馈策略 · 最小必要干预',
        loopId: next?.loopId,
        meta: {
          ...feedbackDecisionMeta(decision),
          schemaVersion: 2,
          training: true,
          trainingStage: 'decision',
        },
        phase: 'action',
        source: 'system',
        value: decision.chosenAction,
      })))
    }
    if (readLocalStorageItem(FEEDBACK_DECISION_STORAGE_KEY) !== decisionKey) {
      writeLocalStorageItem(FEEDBACK_DECISION_STORAGE_KEY, decisionKey)
      // 中文注释：安静、留出和证据不足同样进入账本，才能审计每个决策时刻的全部候选。
      logDecision()
    }
    if (decision.chosenAction === 'none') return
    if (!next) return
    const noticeKey = `random-token-studio:feedback-reminder:${localDay}:${next.loopId}`
    if (lastFeedbackNoticeRef.current === noticeKey || readLocalStorageItem(noticeKey)) return
    lastFeedbackNoticeRef.current = noticeKey
    writeLocalStorageItem(noticeKey, 'shown')
    void showSystemNotification(
      '蓍蔡反馈训练',
      next.stage === 'verification' ? '一个调整已经可以验证' : '一条反馈闭环等待补充真实结果',
    )
  }, [state.events, state.settings, summaryNow])

  const record = useCallback((event: Omit<FeedbackEvent, 'createdAt' | 'id'>) => {
    const contentWithheld = state.settings.sensitiveMode && event.meta?.training === true
    setState((current) => appendFeedbackEvent(current, createFeedbackEvent(contentWithheld ? {
      ...event,
      meta: { ...event.meta, contentWithheld: true },
    } : event)))
  }, [state.settings.sensitiveMode])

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

  const captureFeedbackTrainingSignal = useCallback((
    context: FeedbackTrainingContext,
    signalType: 'blocked' | 'deviation' | 'external-feedback' | 'opportunity' | 'surprise' | 'uncertain',
    note?: string,
  ) => {
    const loopId = feedbackId('training')
    const labels = {
      blocked: '卡住',
      deviation: '出现偏差',
      'external-feedback': '得到外部反馈',
      opportunity: '发现机会',
      surprise: '意外结果',
      uncertain: '不确定',
    }
    record({
      context,
      label: `反馈训练 · ${labels[signalType]}`,
      loopId,
      meta: { goal: labels[signalType], schemaVersion: 2, signalType, training: true, trainingStage: 'signal' },
      note: state.settings.sensitiveMode ? undefined : note?.trim().slice(0, 500),
      phase: 'intent',
      source: 'explicit',
      value: 'captured',
    })
    return loopId
  }, [record, state.settings.sensitiveMode])

  const beginFeedbackTraining = useCallback((input: BeginFeedbackTrainingInput) => {
    const loopId = input.loopId?.trim().slice(0, 120) || feedbackId('training')
    const privateMode = state.settings.sensitiveMode
    if (!input.loopId && input.signal?.trim()) record({
      context: input.context,
      label: '反馈训练 · 捕捉信号',
      loopId,
      meta: { schemaVersion: 2, training: true, trainingStage: 'signal' },
      note: privateMode ? undefined : input.signal.trim().slice(0, 500),
      phase: 'intent',
      source: 'explicit',
      value: 'captured',
    })
    const assignment = input.experimentId && input.experimentRandomized && state.settings.researchModeEnabled
      ? randomFeedbackExperimentCondition(trainingRecords
          .filter((record) => record.experimentId === input.experimentId?.trim())
          .map((record) => record.experimentCondition)
          .filter((condition): condition is NonNullable<typeof condition> => Boolean(condition)))
      : undefined
    record({
      context: input.context,
      label: '反馈训练 · 行动前预测',
      loopId,
      meta: {
        confidence: Math.max(0, Math.min(100, Math.round(input.confidence))),
        autocorrelation: input.experimentId ? Math.max(-0.5, Math.min(0.8, Number(input.autocorrelation) || 0)) : null,
        desiredPower: input.experimentId ? Math.max(0.7, Math.min(0.95, Number(input.desiredPower) || 0.8)) : null,
        experimentAssignmentProbability: privateMode ? null : assignment?.probability ?? null,
        experimentCondition: privateMode ? null : assignment?.condition ?? input.experimentCondition ?? null,
        experimentId: privateMode ? null : input.experimentId?.trim().slice(0, 120) || null,
        experimentRandomized: Boolean(assignment),
        experimentTargetPerCondition: input.experimentId
          ? Math.max(3, Math.min(200, Math.round(input.experimentTargetPerCondition ?? 3)))
          : null,
        expectedMissingRate: input.experimentId ? Math.max(0, Math.min(0.5, Number(input.expectedMissingRate) || 0)) : null,
        expectedStandardDeviation: input.experimentId ? Math.max(0.0001, Number(input.expectedStandardDeviation) || 1) : null,
        goal: privateMode ? '私密训练' : input.title.trim().slice(0, 160),
        mechanismId: input.mechanismId?.trim().slice(0, 120) || null,
        mechanismVersion: input.mechanismVersion?.trim().slice(0, 40) || null,
        metricName: privateMode ? null : input.metricName?.trim().slice(0, 80) || null,
        metricDirection: input.experimentId ? input.metricDirection ?? 'lower' : null,
        minimumMeaningfulDifference: input.experimentId ? Math.max(0.0001, Number(input.minimumMeaningfulDifference) || 1) : null,
        observationWindowHours: input.experimentId ? Math.max(1, Math.min(8_760, Number(input.observationWindowHours) || 24)) : null,
        parentLoopId: input.parentLoopId?.slice(0, 120) || null,
        schemaVersion: 2,
        skippedStages: [...new Set(input.skippedStages ?? [])].join(','),
        successCriterion: privateMode ? null : input.successCriterion?.trim().slice(0, 300) || null,
        successCriterionPresent: Boolean(input.successCriterion?.trim()),
        stopCondition: privateMode ? null : input.stopCondition?.trim().slice(0, 300) || null,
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
  }, [record, state.settings.researchModeEnabled, state.settings.sensitiveMode, trainingRecords])

  const recordFeedbackTrainingStageDisposition = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    stage: FeedbackTrainingOptionalStage,
    disposition: 'not-applicable' | 'skipped',
  ) => {
    record({
      context,
      label: disposition === 'not-applicable' ? '反馈训练 · 步骤不适用' : '反馈训练 · 跳过步骤',
      loopId,
      meta: { controlledStage: stage, schemaVersion: 2, training: true, trainingStage: 'stage_control' },
      phase: 'reflection',
      source: 'explicit',
      value: disposition,
    })
  }, [record])

  const recordFeedbackTrainingOutcome = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    value: FeedbackTrainingOutcome,
    note: string,
    criterionResult?: FeedbackTrainingCriterionResult,
    completionDegree?: number,
    evidenceSource?: FeedbackTrainingEvidenceSource,
    durationMinutes?: number,
    metricValue?: number,
    experimentAdhered?: boolean,
    experimentConfounders?: string,
    experimentMissingReason?: string,
    experimentViewedEarly?: boolean,
    experimentStoppedReason?: string,
    evidenceReference?: FeedbackEvidenceReference,
  ) => {
    const recordedAt = new Date().toISOString()
    record({
      context,
      envelope: {
        actor: 'user',
        consentScope: 'sync',
        evidenceReferences: evidenceReference ? [evidenceReference] : [],
        occurredAt: recordedAt,
        provenance: {
          detail: evidenceReference ? '浏览器本机文件摘要校验' : undefined,
          source: 'user',
          verificationStatus: evidenceReference?.verificationStatus ?? 'user-confirmed',
        },
        recordedAt,
        retentionPolicy: 'account-setting',
        schemaVersion: 2,
        sensitivity: context === 'life' ? 'sensitive' : 'personal',
        storageScope: 'account',
      },
      label: '反馈训练 · 真实结果',
      loopId,
      meta: {
        completionDegree: Number.isFinite(completionDegree) ? Math.max(0, Math.min(100, Number(completionDegree))) : null,
        criterionResult: criterionResult ?? null,
        durationMinutes: Number.isFinite(durationMinutes) ? Math.max(0, Number(durationMinutes)) : null,
        evidenceSource: evidenceSource ?? null,
        metricValue: Number.isFinite(metricValue) ? Number(metricValue) : null,
        experimentAdhered: typeof experimentAdhered === 'boolean' ? experimentAdhered : null,
        experimentConfounders: state.settings.sensitiveMode
          ? null
          : experimentConfounders?.trim().slice(0, 300) || null,
        experimentMissingReason: state.settings.sensitiveMode
          ? null
          : experimentMissingReason?.trim().slice(0, 240) || null,
        experimentViewedEarly: experimentViewedEarly === true,
        experimentStoppedReason: state.settings.sensitiveMode
          ? null
          : experimentStoppedReason?.trim().slice(0, 240) || null,
        schemaVersion: 2,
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
      meta: { schemaVersion: 2, training: true, trainingStage: 'calibration' },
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
        followUpDays: normalizedDelay,
        followUpAt: new Date(Date.now() + normalizedDelay * 24 * 60 * 60 * 1000).toISOString(),
        schemaVersion: 2,
        singleVariable: true,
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
    prompted = true,
  ) => {
    const current = trainingRecords.find((record) => record.id === loopId)
    // 中文注释：未到观察窗口的主观感受不能写成延迟验证，否则会把即时效果污染为长期保持证据。
    if (!current || !isFeedbackTrainingDue(current)) return
    const initialHorizon = current?.adjustmentEvent && current.followUpAt
      ? Math.max(1, Math.round((Date.parse(current.followUpAt) - Date.parse(current.adjustmentEvent.createdAt)) / (24 * 60 * 60 * 1_000)))
      : 1
    const scheduledHorizon = Number(current?.verificationEvent?.meta?.nextVerificationHorizonDays)
    // 中文注释：再次验证时使用“本次到期周期”，不能重复写入上一次已完成的周期。
    const currentHorizon = Number.isFinite(scheduledHorizon) && scheduledHorizon > 0
      ? scheduledHorizon
      : current?.verificationHorizonDays ?? initialHorizon
    const nextHorizon = value === 'effective' || value === 'partial'
      ? [7, 30, 90, 180].find((days) => days > currentHorizon)
      : undefined
    const nextFollowUpAt = nextHorizon && current?.adjustmentEvent
      ? new Date(Math.max(Date.now() + 24 * 60 * 60 * 1_000, Date.parse(current.adjustmentEvent.createdAt) + nextHorizon * 24 * 60 * 60 * 1_000)).toISOString()
      : undefined
    record({
      context,
      label: '反馈训练 · 延迟验证',
      loopId,
      meta: {
        countsTowardRetention: value !== 'unresolved',
        nextFollowUpAt: nextFollowUpAt ?? null,
        nextVerificationHorizonDays: nextHorizon ?? null,
        prompted,
        schemaVersion: 2,
        scheduledFor: current.followUpAt ?? null,
        training: true,
        trainingStage: 'verification',
        verificationHorizonDays: currentHorizon,
      },
      note: state.settings.sensitiveMode ? undefined : note?.trim().slice(0, 500) || undefined,
      phase: 'reflection',
      source: 'explicit',
      value,
    })
    setSummaryNow(new Date())
  }, [record, state.settings.sensitiveMode, trainingRecords])

  const reviseFeedbackTraining = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    stage: FeedbackTrainingRevisionStage,
    note: string,
  ) => {
    const current = trainingRecords.find((item) => item.id === loopId)
    const previousEvent = current?.revisions[stage]?.at(-1)
      ?? (stage === 'adjustment' ? current?.adjustmentEvent
        : stage === 'calibration' ? current?.calibrationEvent
          : stage === 'prediction' ? current?.predictionEvent : current?.resultEvent)
    const now = new Date().toISOString()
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
      envelope: {
        actor: 'user',
        consentScope: 'sync',
        correctionReason: '用户主动修订',
        evidenceReferences: previousEvent ? [{ id: previousEvent.id, kind: 'event', verificationStatus: 'user-confirmed' }] : [],
        occurredAt: now,
        previousEventId: previousEvent?.id,
        provenance: { source: 'user', verificationStatus: 'user-confirmed' },
        recordedAt: now,
        retentionPolicy: 'account-setting',
        schemaVersion: 2,
        sensitivity: context === 'life' ? 'sensitive' : 'personal',
        storageScope: 'account',
      },
      label: `反馈训练 · 修订${labels[stage]}`,
      loopId,
      meta: { revision: true, schemaVersion: 2, training: true, trainingStage: stage },
      note: state.settings.sensitiveMode ? undefined : note.trim().slice(0, 500),
      phase: phases[stage],
      source: 'explicit',
      value: 'revised',
    })
  }, [record, state.settings.sensitiveMode, trainingRecords])

  const setFeedbackTrainingStrategy = useCallback((
    loopId: string,
    context: FeedbackTrainingContext,
    status: FeedbackTrainingStrategyStatus,
  ) => {
    record({
      context,
      label: status === 'active' ? '保存到个人策略库' : '归档个人策略',
      loopId,
      meta: { schemaVersion: 2, strategyStatus: status, training: true, trainingStage: 'strategy' },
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

  const persistSystemNotice = useCallback((normalized: string, noticeState?: 'offline' | 'online') => {
    const now = Date.now()
    if (
      lastSystemNoticeRef.current.message === normalized
      && now - lastSystemNoticeRef.current.recordedAt < 1500
    ) return
    lastSystemNoticeRef.current = { message: normalized, recordedAt: now }
    const safeMessage = privacySafeSystemNotice(normalized)
    if (!safeMessage) return
    const value = noticeState === 'offline'
      ? 'warning'
      : /失败|错误|无法|不可用|冲突|拒绝/.test(normalized)
      ? 'error'
      : /取消|停止|忽略|警告|不足|超过/.test(normalized)
        ? 'warning'
        : 'info'
    record({
      context: 'system',
      label: safeMessage,
      meta: noticeState ? { noticeCategory: 'connectivity', noticeState } : undefined,
      phase: 'outcome',
      source: 'system',
      value,
    })
  }, [record])

  const recordSystemNotice = useCallback((message: string) => {
    const normalized = message.trim()
    if (!normalized || !state.settings.enabled || !state.settings.captureSystemNotices) return
    const noticeState = feedbackConnectivityNoticeState(normalized)
    if (!noticeState) {
      persistSystemNotice(normalized)
      return
    }

    const connectivity = connectivityNoticeRef.current
    if (noticeState === 'offline') {
      if (connectivity.offlineRecorded || connectivity.offlineTimer !== null) return
      // 中文注释：短暂切网属于传输噪声；仅持续断网才成为值得回顾的反馈证据。
      connectivity.offlineTimer = window.setTimeout(() => {
        connectivity.offlineTimer = null
        connectivity.offlineRecorded = true
        persistSystemNotice(normalized, 'offline')
      }, FEEDBACK_CONNECTIVITY_OUTAGE_THRESHOLD_MS)
      return
    }

    if (connectivity.offlineTimer !== null) {
      window.clearTimeout(connectivity.offlineTimer)
      connectivity.offlineTimer = null
    }
    if (!connectivity.offlineRecorded) return
    connectivity.offlineRecorded = false
    persistSystemNotice(normalized, 'online')
  }, [persistSystemNotice, state.settings.captureSystemNotices, state.settings.enabled])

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
      const result = await backend.clearEvents()
      remoteStateEpochRef.current += 1
      syncedEventIdsRef.current.clear()
      syncMetadataRef.current = { cursor: 0, initialized: false, pendingIds: [] }
      writeFeedbackSyncMetadata(syncMetadataRef.current)
      setState((current) => ({ ...current, events: [] }))
      writeLocalStorageItem(FEEDBACK_CLEAR_STORAGE_KEY, result.clearedAt)
    })
    syncQueueRef.current = operation.catch(() => undefined)
    await operation
  }, [backend])

  const importPayload = useCallback(async (
    text: string,
    mode: 'merge' | 'replace' = 'merge',
    password?: string,
  ) => {
    const { decryptFeedbackArchive, feedbackArchiveChecksum } = await import('./feedbackArchiveCrypto')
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
    return {
      availableCount: activeFeedbackEvents(next.events).length,
      importedCount: result.importedCount,
      skippedCount: result.skippedCount,
    }
  }, [backend])

  const summary = useMemo(() => {
    const base = feedbackSummaryFromLoops(loops, summaryNow)
    const trainingPending = trainingRecords.filter((record) => record.status === 'pending')
    const trainingDue = trainingPending.filter((record) => isFeedbackTrainingDue(record, summaryNow)).length
    return {
      ...base,
      dueCount: base.dueCount + trainingDue,
      pendingCount: base.pendingCount + trainingPending.length,
      scheduledCount: base.scheduledCount + trainingPending.length - trainingDue,
    }
  }, [loops, summaryNow, trainingRecords])
  const insights = useMemo(() => feedbackInsights(state.events), [state.events])

  return {
    assessGeneration,
    beginFeedbackTraining,
    beginLearningReview,
    beginGeneration,
    clear,
    captureFeedbackTrainingSignal,
    completeLearningReview,
    deleteFeedbackTraining,
    enableFeedbackTrainingReminders,
    events: state.events,
    exportPayload: async (password?: string) => {
      const {
        assertFeedbackArchiveTextSize,
        DEFAULT_FEEDBACK_ARCHIVE_MAX_BYTES,
        DEFAULT_FEEDBACK_ARCHIVE_PLAINTEXT_MAX_BYTES,
        encryptFeedbackArchive,
        feedbackArchiveChecksum,
        feedbackArchiveTextByteLength,
      } = await import('./feedbackArchiveCrypto')
      const events: FeedbackEvent[] = []
      const maxArchiveBytes = password
        ? DEFAULT_FEEDBACK_ARCHIVE_PLAINTEXT_MAX_BYTES
        : DEFAULT_FEEDBACK_ARCHIVE_MAX_BYTES
      let accumulatedBytes = 64 * 1024
      let cursor = 0
      let hasMore: boolean
      let snapshotMaxId: number | undefined
      let snapshotTotalEventCount: number | undefined
      let settings = state.settings
      let exportedAt = new Date().toISOString()
      do {
        const previousCursor = cursor
        const page = await backend.exportArchive(cursor, 2_000, snapshotMaxId, snapshotTotalEventCount)
        for (const event of page.archive.events) {
          accumulatedBytes += feedbackArchiveTextByteLength(JSON.stringify(event)) + 2
          if (accumulatedBytes > maxArchiveBytes) {
            throw new Error(`反馈归档内容超过 ${maxArchiveBytes} 字节，请先清理旧反馈再导出`)
          }
          events.push(event)
        }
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
      assertFeedbackArchiveTextSize(plaintext, maxArchiveBytes)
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
    recordFeedbackTrainingStageDisposition,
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
