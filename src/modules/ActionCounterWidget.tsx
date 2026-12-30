import { ConfirmDialog } from './appLazyComponents'
import { randomId } from './appSupport'
import { MousePointerClick, RotateCcw, Sparkles } from 'lucide-react'
import { lazy, Suspense, type MouseEvent as ReactMouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DialogPortal,
  NativeButton,
  NativeCheckbox,
  NativeIconButton,
  NativePopover,
  NativeSheet,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import plusAsset from '../assets/common/plus.svg'
import settingsAsset from '../assets/generator/settings.svg'
import { NativeAssetIcon, NativeCloseIcon } from '../ui/NativeAssetIcon'
import { subscribeServerChanges } from '../serverEvents'
import { BackendResponseError } from '../backend'
import { useActionCounterBackend, useBackgroundBackend } from './backendHooks'
import { DEFAULT_ACTION_WORDS, normalizeActionWords, useActionClickEffect } from './ActionClickEffect'
import type { ActionCounterState } from './actionCounterTypes'
import type { BackgroundAsset } from './backgrounds'
import { mergeActionCounterState } from './actionCounterUtils'
import { performSensoryFeedback } from './sensoryFeedback'
import {
  actionCounterEffectPreferencesKey,
  actionCounterEffectRenderConfig,
  readActionCounterEffectPreferences,
  writeActionCounterEffectPreferences,
  type ActionCounterEffectPreferences,
} from './actionCounterEffectPreferences'
import {
  spiderVerseConfigFromBackgroundBindings,
  type SpiderVerseRenderConfigInput,
} from './spiderVerseRenderConfig'
import './actionCounterStyleLoader'

const SpiderVerseShowcase = lazy(() => import('./SpiderVerseShowcase').then(({ SpiderVerseShowcase: Showcase }) => ({ default: Showcase })))

const MOBILE_QUERY = '(max-width: 1023px)'
const ACTION_COUNTER_FLUSH_MAX_WAIT_MS = 1_000
const ACTION_COUNTER_RETRY_MAX_MS = 60_000
// 连点时把待提交增量的落盘合并到这个节流窗口内。localStorage.setItem 是同步写，
// 逐次落盘会挤占「点击 → 视觉反馈」的关键路径；持久化关键点仍立即写，见 persistPendingNow。
const ACTION_COUNTER_PERSIST_THROTTLE_MS = 200
const countFormatter = new Intl.NumberFormat('zh-CN')

type PendingBatch = {
  counterEpoch: number
  delta: number
  requestId: string
}

type StoredPendingState = {
  pendingDelta: number
  retryBatch: PendingBatch | null
}

type ActionCounterWidgetProps = {
  enabled: boolean
  scopeKey: string
  scopeType: string
  /** Spider-Verse 特效的渲染方式与素材源；留空使用经典台词短片，调用方可切换主题或覆盖素材。 */
  spiderVerse?: SpiderVerseRenderConfigInput
}

function requestId(prefix: string) {
  return `${prefix}:${randomId()}`
}

function pendingStorageKey(scopeType: string, scopeKey: string) {
  return `random-token-studio:action-counter-pending:${encodeURIComponent(scopeType)}:${encodeURIComponent(scopeKey)}`
}

function readStoredPending(scopeType: string, scopeKey: string): StoredPendingState {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(pendingStorageKey(scopeType, scopeKey)) ?? '{}')
    const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
    const pendingDelta = Math.max(0, Math.min(1_000_000, Math.trunc(Number(source.pendingDelta) || 0)))
    const batch = source.retryBatch && typeof source.retryBatch === 'object' && !Array.isArray(source.retryBatch)
      ? source.retryBatch as Record<string, unknown>
      : null
    const retryBatch = batch && Number.isSafeInteger(Number(batch.counterEpoch)) && Number(batch.delta) > 0 && typeof batch.requestId === 'string'
      ? {
          counterEpoch: Number(batch.counterEpoch),
          delta: Math.min(1_000, Math.trunc(Number(batch.delta))),
          requestId: batch.requestId.slice(0, 200),
        }
      : null
    return { pendingDelta, retryBatch }
  } catch {
    return { pendingDelta: 0, retryBatch: null }
  }
}

function writeStoredPending(scopeType: string, scopeKey: string, state: StoredPendingState) {
  try {
    const key = pendingStorageKey(scopeType, scopeKey)
    if (!state.pendingDelta && !state.retryBatch) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify(state))
  } catch {
    // 本地存储不可用时仍保留当前页面生命周期内的增量重试。
  }
}

function useMobileLayout() {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches)
  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY)
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return mobile
}

export function ActionCounterWidget({ enabled, scopeKey, scopeType, spiderVerse }: ActionCounterWidgetProps) {
  const backend = useActionCounterBackend()
  const backgroundBackend = useBackgroundBackend()
  const mobile = useMobileLayout()
  const [backgroundBindings, setBackgroundBindings] = useState<BackgroundAsset[]>([])
  const effectPreferenceKey = actionCounterEffectPreferencesKey(scopeType, scopeKey)
  const [effectPreference, setEffectPreference] = useState(() => ({ key: effectPreferenceKey, value: readActionCounterEffectPreferences(effectPreferenceKey) }))
  // 作用域切换时同步重置快照，避免返回旧作用域后命中过期的浏览器偏好。
  if (effectPreference.key !== effectPreferenceKey) setEffectPreference({ key: effectPreferenceKey, value: readActionCounterEffectPreferences(effectPreferenceKey) })
  const savedEffectPreference = effectPreference.value
  const [restoredPending] = useState(() => readStoredPending(scopeType, scopeKey))
  const [initialFlushDeadline] = useState(() => restoredPending.pendingDelta ? Date.now() + 180 : 0)
  const rootRef = useRef<HTMLSpanElement | null>(null)
  // 设置面板按应用视口边界对齐，计数按钮的位置仍由公共顶栏布局决定。
  const popoverAlignmentRef = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : document.documentElement)
  const stateRef = useRef<ActionCounterState | null>(null)
  const displayCountRef = useRef(0)
  const optimisticDeltaRef = useRef(restoredPending.pendingDelta + (restoredPending.retryBatch?.delta ?? 0))
  const pendingDeltaRef = useRef(restoredPending.pendingDelta)
  const pendingFlushDeadlineRef = useRef(initialFlushDeadline)
  const retryBatchRef = useRef<PendingBatch | null>(restoredPending.retryBatch)
  const retryAttemptRef = useRef(0)
  const retryAtMsRef = useRef(0)
  const inFlightRef = useRef(false)
  const loadInFlightRef = useRef(false)
  const deferredRemoteRef = useRef<ActionCounterState | null>(null)
  const flushTimerRef = useRef<number | null>(null)
  const announceTimerRef = useRef<number | null>(null)
  const persistTimerRef = useRef(0)
  const mountedRef = useRef(true)
  const [state, setState] = useState<ActionCounterState | null>(null)
  const [displayCount, setDisplayCount] = useState(0)
  const [confirmReset, setConfirmReset] = useState(false)
  const [open, setOpen] = useState(false)
  const [showcaseOpen, setShowcaseOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState('')
  const [writeError, setWriteError] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [nameDraft, setNameDraft] = useState('')
  const [noteDraft, setNoteDraft] = useState('')
  const [wordsDraft, setWordsDraft] = useState(DEFAULT_ACTION_WORDS.join('\n'))
  const [animationDraft, setAnimationDraft] = useState(true)
  const [hapticDraft, setHapticDraft] = useState(false)
  const [, setFlushVersion] = useState(0)
  const openShowcase = useCallback(() => {
    void Promise.all([
      import('./SpiderVerseShowcase'),
      import('./spiderVerseStyleLoader'),
    ]).then(() => {
      if (mountedRef.current) {
        setOpen(false)
        setShowcaseOpen(true)
      }
    })
  }, [])
  const bindingConfig = useMemo(
    () => spiderVerseConfigFromBackgroundBindings(backgroundBindings),
    [backgroundBindings],
  )
  const spiderVerseConfig = useMemo((): SpiderVerseRenderConfigInput => {
    // 本地偏好只管理未绑定素材的默认主题；已有主题与背景绑定仍由调用方决定。
    if (!spiderVerse && !bindingConfig) return actionCounterEffectRenderConfig(savedEffectPreference)
    const override = spiderVerse && typeof spiderVerse === 'object' ? spiderVerse : {}
    return {
      ...bindingConfig,
      ...override,
      media: {
        ...(bindingConfig?.media ?? {}),
        ...(override.media && typeof override.media === 'object' && !Array.isArray(override.media) ? override.media : {}),
      },
      sequence: Array.isArray(override.sequence) && override.sequence.length ? override.sequence : bindingConfig?.sequence,
    }
  }, [bindingConfig, savedEffectPreference, spiderVerse])
  const applyEffectPreferences = useCallback((preference: ActionCounterEffectPreferences) => {
    if (!writeActionCounterEffectPreferences(effectPreferenceKey, preference)) return false
    setEffectPreference({ key: effectPreferenceKey, value: preference })
    setShowcaseOpen(false)
    setOpen(false)
    setAnnouncement('点击动画设置已应用并保存在此浏览器')
    return true
  }, [effectPreferenceKey])
  useEffect(() => {
    const syncPreference = (event: StorageEvent) => {
      if (event.key === effectPreferenceKey || event.key === null) setEffectPreference({ key: effectPreferenceKey, value: readActionCounterEffectPreferences(effectPreferenceKey) })
    }
    window.addEventListener('storage', syncPreference)
    return () => window.removeEventListener('storage', syncPreference)
  }, [effectPreferenceKey])
  const { actionEffectLayer, triggerActionEffect } = useActionClickEffect(
    state?.actionWords ?? DEFAULT_ACTION_WORDS,
    state?.animationEnabled ?? true,
    spiderVerseConfig,
  )

  const applyState = useCallback((incoming: ActionCounterState, preserveDisplay = false) => {
    if (!mountedRef.current) return
    // 首次读取可能在错误面板内重试成功，草稿也要接上真实配置；后续同步不覆盖正在编辑的内容。
    if (!stateRef.current) {
      setNameDraft(incoming.name ?? '')
      setNoteDraft(incoming.note)
      setWordsDraft(incoming.actionWords.join('\n'))
      setAnimationDraft(incoming.animationEnabled)
      setHapticDraft(incoming.hapticEnabled)
    }
    const merged = mergeActionCounterState(stateRef.current, incoming)
    stateRef.current = merged
    setState(merged)
    if (!preserveDisplay) {
      displayCountRef.current = merged.clickCount + optimisticDeltaRef.current
      setDisplayCount(displayCountRef.current)
      setError('')
    }
  }, [])

  const persistPending = useCallback(() => {
    if (persistTimerRef.current) {
      window.clearTimeout(persistTimerRef.current)
      persistTimerRef.current = 0
    }
    writeStoredPending(scopeType, scopeKey, {
      pendingDelta: pendingDeltaRef.current,
      retryBatch: retryBatchRef.current,
    })
  }, [scopeKey, scopeType])

  // 中文注释：连点路径改为节流落盘——首次点击后最多等一个窗口就写一次，窗口内的后续点击不再各写一次。
  // 采用节流而非防抖：持续连点时也能周期性落盘，崩溃丢失窗口恒定不超过 ACTION_COUNTER_PERSIST_THROTTLE_MS。
  // 页面隐藏 / pagehide / 卸载 / 网络回执这些持久化关键点仍调 persistPending 立即写。
  const schedulePersistPending = useCallback(() => {
    if (persistTimerRef.current) return
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = 0
      writeStoredPending(scopeType, scopeKey, {
        pendingDelta: pendingDeltaRef.current,
        retryBatch: retryBatchRef.current,
      })
    }, ACTION_COUNTER_PERSIST_THROTTLE_MS)
  }, [scopeKey, scopeType])

  const load = useCallback(async () => {
    if (!enabled || loadInFlightRef.current) return
    loadInFlightRef.current = true
    setLoading(true)
    try {
      applyState(await backend.load(scopeType, scopeKey))
    } catch (reason) {
      if (mountedRef.current) setError(reason instanceof Error ? reason.message : '动作计数器读取失败')
    } finally {
      loadInFlightRef.current = false
      if (mountedRef.current) setLoading(false)
    }
  }, [applyState, backend, enabled, scopeKey, scopeType])

  useEffect(() => {
    mountedRef.current = true
    void Promise.resolve().then(load)
    return () => {
      mountedRef.current = false
      persistPending()
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current)
      if (announceTimerRef.current) window.clearTimeout(announceTimerRef.current)
    }
  }, [load, persistPending])

  useEffect(() => {
    if (!enabled) return
    let refreshTimer = 0
    const loadBindings = () => {
      void backgroundBackend.listBackgroundAssets({
        searchTerm: '',
        statusFilter: 'all',
        motionFilter: 'all',
        effectFilter: 'bound',
        sortMode: 'weight_desc',
        limit: 32,
        offset: 0,
      }).then((page) => {
        if (mountedRef.current) setBackgroundBindings(page.items)
      }).catch(() => {
        // 背景列表失败不应关掉点击特效，只是没有用户上传的分镜素材。
      })
    }
    loadBindings()
    const unsubscribe = subscribeServerChanges(['backgrounds'], () => {
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(loadBindings, 100)
    })
    return () => {
      window.clearTimeout(refreshTimer)
      unsubscribe()
    }
  }, [backgroundBackend, enabled])

  useEffect(() => subscribeServerChanges(['action-counter'], (event) => {
    const incoming = event.resources
      .find((resource) => resource.name === 'action-counter')?.patch?.actionCounter
    if (!incoming || incoming.scopeType !== scopeType || incoming.scopeKey !== scopeKey) {
      void load()
      return
    }
    if (inFlightRef.current) {
      deferredRemoteRef.current = mergeActionCounterState(deferredRemoteRef.current, incoming)
      return
    }
    applyState(incoming)
  }), [applyState, load, scopeKey, scopeType])

  useEffect(() => {
    if (!open || mobile || confirmReset || showcaseOpen) return
    const handlePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // 只关闭计数弹层，避免把 Esc 透传给下层弹窗。
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointer)
    document.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointer)
      document.removeEventListener('keydown', handleKey, true)
    }
  }, [confirmReset, mobile, open, showcaseOpen])

  const flush = useCallback(async (keepalive = false) => {
    const current = stateRef.current
    if (!enabled || !current || inFlightRef.current) return
    let batch = retryBatchRef.current
    if (!batch) {
      const delta = Math.min(1_000, pendingDeltaRef.current)
      if (!delta) return
      pendingDeltaRef.current -= delta
      pendingFlushDeadlineRef.current = pendingDeltaRef.current ? Date.now() + ACTION_COUNTER_FLUSH_MAX_WAIT_MS : 0
      batch = { counterEpoch: current.counterEpoch, delta, requestId: requestId('action-counter-increment') }
      retryBatchRef.current = batch
      persistPending()
    }
    inFlightRef.current = true
    setSyncing(true)
    try {
      const result = await backend.increment(
        stateRef.current ?? current,
        batch.delta,
        batch.requestId,
        batch.counterEpoch,
        keepalive ? { keepalive: true } : undefined,
      )
      retryBatchRef.current = null
      retryAttemptRef.current = 0
      retryAtMsRef.current = 0
      optimisticDeltaRef.current = Math.max(0, optimisticDeltaRef.current - batch.delta)
      persistPending()
      const reconciled = deferredRemoteRef.current
        ? mergeActionCounterState(result, deferredRemoteRef.current)
        : result
      deferredRemoteRef.current = null
      applyState(reconciled)
    } catch (reason) {
      retryAttemptRef.current += 1
      const retryDelay = Math.min(ACTION_COUNTER_RETRY_MAX_MS, 2_000 * 2 ** (retryAttemptRef.current - 1))
      retryAtMsRef.current = Date.now() + (document.visibilityState === 'visible' ? retryDelay : Math.max(15_000, retryDelay))
      persistPending()
      if (mountedRef.current) setError(reason instanceof Error ? reason.message : '点击计数同步失败，正在重试')
      if (reason instanceof BackendResponseError && reason.code === 'REVISION_CONFLICT') {
        try {
          const refreshed = await backend.load(scopeType, scopeKey)
          applyState(refreshed, true)
          if (retryBatchRef.current) retryBatchRef.current.counterEpoch = refreshed.counterEpoch
        } catch { /* 保留本地待提交增量，联网后继续重试。 */ }
      }
    } finally {
      inFlightRef.current = false
      if (mountedRef.current) setSyncing(false)
      if (mountedRef.current && (retryBatchRef.current || pendingDeltaRef.current)) {
        setFlushVersion((version) => version + 1)
      }
    }
  }, [applyState, backend, enabled, persistPending, scopeKey, scopeType])

  useEffect(() => {
    const handlePageHide = () => {
      persistPending()
      void flush(true)
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') void flush()
    }
    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [flush, persistPending])

  useEffect(() => {
    if (!enabled || inFlightRef.current || (!retryBatchRef.current && !pendingDeltaRef.current)) return
    if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current)
    const delay = retryBatchRef.current
      ? Math.max(0, retryAtMsRef.current - Date.now())
      : Math.max(0, Math.min(180, pendingFlushDeadlineRef.current - Date.now()))
    flushTimerRef.current = window.setTimeout(() => { void flush() }, delay)
    return () => {
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }
  })

  function openSettings() {
    const current = stateRef.current
    if (current) {
      setNameDraft(current.name ?? '')
      setNoteDraft(current.note)
      setWordsDraft(current.actionWords.join('\n'))
      setAnimationDraft(current.animationEnabled)
      setHapticDraft(current.hapticEnabled)
    }
    setOpen((value) => !value)
  }

  async function saveSettings() {
    const current = stateRef.current
    const actionWords = normalizeActionWords(wordsDraft)
    if (!current || !actionWords.length) {
      setWriteError('请至少保留一个动作词')
      return
    }
    if (actionWords.length > 20) {
      setWriteError('动作词不能超过 20 个')
      return
    }
    if (actionWords.some((word) => word.length > 20)) {
      setWriteError('单个动作词不能超过 20 个字')
      return
    }
    setBusy(true)
    try {
      applyState(await backend.saveConfig(current, {
        actionWords,
        animationEnabled: animationDraft,
        hapticEnabled: hapticDraft,
        name: nameDraft.trim(),
        note: noteDraft.trim(),
        requestId: requestId('action-counter-config'),
      }))
      setWriteError('')
      setOpen(false)
    } catch (reason) {
      setWriteError(reason instanceof Error ? reason.message : '动作计数器设置保存失败')
      void load()
    } finally {
      setBusy(false)
    }
  }

  async function resetCounter() {
    const current = stateRef.current
    if (!current || inFlightRef.current) return
    if (displayCountRef.current <= 0) return
    if (flushTimerRef.current) {
      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }
    // 丢掉未落库增量，再按当前服务端状态清零。
    optimisticDeltaRef.current = 0
    pendingDeltaRef.current = 0
    retryBatchRef.current = null
    persistPending()
    setBusy(true)
    try {
      applyState(await backend.reset(current, requestId('action-counter-reset')))
      setWriteError('')
      setOpen(false)
    } catch (reason) {
      setWriteError(reason instanceof Error ? reason.message : '动作计数器重置失败')
      void load()
    } finally {
      setBusy(false)
    }
  }

  function announceCount(count: number) {
    if (announceTimerRef.current) window.clearTimeout(announceTimerRef.current)
    announceTimerRef.current = window.setTimeout(() => setAnnouncement(`当前点击计数 ${count} 次`), 450)
  }

  function incrementCounter(event: ReactMouseEvent<HTMLButtonElement>) {
    if (!stateRef.current) return
    triggerActionEffect(event)
    if (stateRef.current.hapticEnabled) performSensoryFeedback('selection')
    if (!pendingDeltaRef.current) pendingFlushDeadlineRef.current = Date.now() + ACTION_COUNTER_FLUSH_MAX_WAIT_MS
    optimisticDeltaRef.current += 1
    pendingDeltaRef.current += 1
    schedulePersistPending()
    const nextCount = displayCountRef.current + 1
    displayCountRef.current = nextCount
    setDisplayCount(nextCount)
    announceCount(nextCount)
    setFlushVersion((version) => version + 1)
  }

  const trigger = (
    <NativeButton
      className="action-counter-trigger"
      disabled={!enabled || (!state && !(mobile && error))}
      aria-label={`${mobile ? '打开动作计数器' : '增加点击计数'}，当前 ${displayCount} 次${syncing ? '，正在同步' : ''}`}
      title={state?.name?.trim() || state?.note || '点击计数'}
      onClick={(event) => {
        if (mobile) openSettings()
        else incrementCounter(event)
      }}
    >
      {mobile ? <MousePointerClick size={18} /> : <NativeAssetIcon asset={plusAsset} size={18} />}
      <span className="action-counter-trigger-copy">
        <small>{state?.name?.trim() || state?.note || '点击计数'}</small>
        <strong>{state ? `${countFormatter.format(displayCount)} 次` : error ? '读取失败' : '读取中'}</strong>
      </span>
    </NativeButton>
  )

  const settingsTrigger = (
    <NativeButton
      className="native-icon-action action-counter-settings-trigger"
      title="动作计数器设置"
      aria-label="动作计数器设置"
      aria-expanded={open}
      onClick={openSettings}
    >
      <NativeAssetIcon asset={settingsAsset} size={18} />
    </NativeButton>
  )

  // 读取快照成功不代表写入成功；保存、清零及校验错误只随真实写入成功清除。
  const wordsHint = '最多 20 个，每个不超过 20 个字；动画会尽量避免连续重复。'
  const visibleError = writeError || error
  const unavailable = !state && Boolean(visibleError)
  const panelTitle = unavailable ? '动作计数器 · 同步失败' : '动作计数器设置'
  const scopeLabel = scopeType === 'global' ? '全局工作区' : `${scopeType} · ${scopeKey}`
  const content = (
    <div className={`action-counter-panel${unavailable ? ' is-unavailable' : ''}`} aria-busy={loading}>
      {!mobile ? <header className="action-counter-panel-head">
        <strong>{panelTitle}</strong>
        <NativeIconButton icon={<NativeCloseIcon />} label="关闭设置" onClick={() => setOpen(false)} />
      </header> : null}
      <div className="action-counter-panel-body">
        {/* 初次读取失败单独呈现恢复状态；已有设置的错误保留表单草稿。 */}
        {!state ? <>
          {visibleError ? <>
            <strong className="action-counter-status-title">动作计数器</strong>
            <p className="action-counter-error" role="alert">{visibleError}</p>
            <NativeButton variant="primary" busy={loading} disabled={!enabled} onClick={() => void load()}>重试</NativeButton>
          </> : <p role="status">正在读取动作计数器…</p>}
        </> : <>
          {mobile ? (
            <NativeButton className="native-button native-button-plain action-counter-sheet-click" disabled={!enabled} onClick={incrementCounter}>
              <MousePointerClick size={20} />
              <span><small>{state.name?.trim() || state.note || '点击计数'}</small><strong>{countFormatter.format(displayCount)} 次</strong></span>
            </NativeButton>
          ) : null}
          <label className="action-counter-field">
            <span>范围</span>
            <NativeTextField value={scopeLabel} readOnly />
          </label>
          <label className="action-counter-field">
            <span>计数名称</span>
            <NativeTextField maxLength={120} value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} placeholder="点击计数" />
          </label>
          <label className="action-counter-field">
            <span>备注</span>
            <NativeTextArea className="native-text-area action-counter-note" maxLength={2000} rows={1} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} placeholder="例如：今天整理完重点素材" />
          </label>
          <div className="action-counter-options">
            <NativeCheckbox checked={animationDraft} label="启用动画" onChange={(event) => setAnimationDraft(event.target.checked)} />
            <NativeCheckbox checked={hapticDraft} label="触感反馈" onChange={(event) => setHapticDraft(event.target.checked)} />
          </div>
          <label className="action-counter-field">
            <span>动作文字</span>
            <NativeTextArea className="native-text-area action-counter-words" title={wordsHint} maxLength={420} rows={3} value={wordsDraft} onChange={(event) => setWordsDraft(event.target.value)} placeholder="每行一个，例如：点击、踩、踩踏" />
            <small className="visually-hidden">{wordsHint}</small>
          </label>
          {visibleError ? <>
            <p className="action-counter-error" role="alert">{visibleError}</p>
            <NativeButton busy={loading} disabled={!enabled || busy || syncing} onClick={() => void load()}>重新加载</NativeButton>
          </> : null}
          <footer className="action-counter-panel-actions">
            <NativeButton variant="secondary" title="预览并设置点击动画" onClick={openShowcase}>动画主题与展台</NativeButton>
            <NativeButton variant="primary" busy={busy} disabled={loading} onClick={() => void saveSettings()}>保存</NativeButton>
            {/* 零次时没有可清除内容；已有计数仍保留原来的清零和并发保护。 */}
            {displayCount > 0 ? <NativeButton className="native-button native-button-danger action-counter-reset" disabled={busy || syncing || loading} onClick={() => setConfirmReset(true)}><RotateCcw size={15} />清零</NativeButton> : null}
          </footer>
        </>}
      </div>
    </div>
  )

  return (
    <span className="action-counter-widget" ref={rootRef}>
      {trigger}
      {confirmReset ? <Suspense fallback={null}>
        <ConfirmDialog eyebrow="确认操作" title="清零动作计数器" description="将当前计数清零并开始新一轮。" confirmText="确认清零" danger
          busy={busy || syncing || loading} onCancel={() => setConfirmReset(false)} onConfirm={() => { setConfirmReset(false); void resetCounter() }} />
      </Suspense> : null}
      <NativeButton
        className="native-icon-action action-counter-showcase-launch"
        title="打开 Spider-Verse 展台"
        aria-label="打开 Spider-Verse 展台"
        onClick={openShowcase}
        disabled={!enabled}
      >
        <Sparkles size={16} />
      </NativeButton>
      {!mobile ? (
        <NativePopover open={open} placement="bottom-end" offset={9} aria-label="动作计数器设置" anchor={settingsTrigger} alignmentRef={popoverAlignmentRef} viewportPadding={10}>{content}</NativePopover>
      ) : null}
      {actionEffectLayer}
      {mobile && open ? (
        <DialogPortal><NativeSheet className="action-counter-sheet" label="动作计数器设置" title={panelTitle} onClose={() => setOpen(false)}>{content}</NativeSheet></DialogPortal>
      ) : null}
      <Suspense fallback={null}>
        {showcaseOpen ? <SpiderVerseShowcase key={effectPreferenceKey} open onClose={() => setShowcaseOpen(false)} onApplyPreferences={!spiderVerse && !bindingConfig ? applyEffectPreferences : undefined} renderConfig={spiderVerseConfig} /> : null}
      </Suspense>
      <span className="visually-hidden" aria-live="polite">{announcement}</span>
    </span>
  )
}