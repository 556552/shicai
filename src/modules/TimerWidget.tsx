import clockAsset from '../assets/common/clock.svg'
import { NativeAssetIcon, NativeCloseIcon } from '../ui/NativeAssetIcon'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  DialogPortal,
  NativeButton,
  NativeCheckbox,
  NativeDialog,
  NativeIconButton,
  NativeMenu,
  NativePopover,
  NativeSegmentedControl,
  NativeSheet,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import { requestSystemNotificationPermission, showSystemNotification } from './desktopNotifications'
import { useTimerBackend } from './backendHooks'
import { createLatestSingleFlight } from './latestSingleFlight'
import { subscribeServerChanges } from '../serverEvents'
import type { TimerCompletionPolicy, TimerMode, TimerModeFilter, TimerRecordPage, TimerSession, TimerState } from './timerTypes'
import { performTimerAlertHaptics, playTimerAlertSound, prepareTimerAlertSound } from './timerFeedback'
import { formatTimerDuration, timerClockText, timerElapsedMs, timerMode, timerModeLabel, TIMER_LOAD_RETRY_LIMIT, timerLoadRetryDelayMs } from './timerUtils'
import '../styles/apple-timer.css'

const TIMER_CACHE_KEY = 'shicai.timer.state.v1'
const MOBILE_QUERY = '(max-width: 1023px)'
const TIMER_PRESET_MINUTES = [5, 15, 25, 45, 60]
const TIMER_MAX_MINUTES = 365 * 24 * 60

function requestId(prefix: string) {
  const suffix = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `${prefix}:${suffix}`
}

function readCachedState() {
  if (typeof localStorage === 'undefined') return null
  try {
    const parsed = JSON.parse(localStorage.getItem(TIMER_CACHE_KEY) ?? 'null') as TimerState | null
    return parsed && typeof parsed.serverNowMs === 'number' ? parsed : null
  } catch {
    return null
  }
}

function cacheState(state: TimerState) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(TIMER_CACHE_KEY, JSON.stringify(state)) } catch { /* 缓存失败不影响服务端记录。 */ }
}

function formatRecordDate(value: number) {
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(value)
}

function timerFailureMessage(reason: unknown, fallback: string) {
  const message = reason instanceof Error ? reason.message : fallback
  if (!/mysqld_stmt_execute|no such table|doesn't exist|unknown column/i.test(message)) return message
  const requestId = message.match(/（请求 ID：[^）]+）/)?.[0] ?? ''
  return `计时服务数据库暂不可用，请完成升级后重试${requestId}`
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

type TimerWidgetProps = {
  contextLabel: string
  contextModule: string
  enabled: boolean
}

export function TimerWidget({ contextLabel, contextModule, enabled }: TimerWidgetProps) {
  const backend = useTimerBackend()
  const deleteDescriptionId = useId()
  const mobile = useMobileLayout()
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const finishSessionIdRef = useRef<number | null>(null)
  const deleteOpenerRef = useRef<HTMLButtonElement | null>(null)
  const feedbackSessionRef = useRef<number | null>(null)
  const autoFinishSessionRef = useRef<number | null>(null)
  const retryCountRef = useRef(0)
  const retryTimerRef = useRef(0)
  const loadRef = useRef<() => Promise<boolean>>(() => Promise.resolve(false))
  const [open, setOpen] = useState(false)
  const closePopover = useCallback(() => {
    setOpen(false)
    // 显式关闭或 Escape 回到计时入口；点击外部仍保留用户的新焦点。
    anchorRef.current?.querySelector<HTMLButtonElement>('.timer-trigger')?.focus({ preventScroll: true })
  }, [])
  const [tab, setTab] = useState<'timer' | 'history'>('timer')
  const [state, setState] = useState<TimerState | null>(() => readCachedState())
  const [loadFlight] = useState(() => createLatestSingleFlight<TimerState>())
  const [receivedAtMs, setReceivedAtMs] = useState(0)
  const [nowMs, setNowMs] = useState(0)
  const [offline, setOffline] = useState(false)
  const [serviceReady, setServiceReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [writeError, setWriteError] = useState('')
  const [notificationDenied, setNotificationDenied] = useState(false)
  const [name, setName] = useState('专注')
  const [startMode, setStartMode] = useState<TimerMode>('countup')
  const [targetMinutes, setTargetMinutes] = useState('25')
  const [completionPolicy, setCompletionPolicy] = useState<TimerCompletionPolicy>('manual')
  const [finishName, setFinishName] = useState('')
  const [finishNote, setFinishNote] = useState('')
  const [historySearch, setHistorySearch] = useState('')
  const [historyStatus, setHistoryStatus] = useState<'all' | 'completed' | 'cancelled'>('all')
  const [historyMode, setHistoryMode] = useState<TimerModeFilter>('all')
  const [historyOffset, setHistoryOffset] = useState(0)
  const [historyPage, setHistoryPage] = useState<TimerRecordPage | null>(null)
  const [historyError, setHistoryError] = useState('')
  const [historyLoading, setHistoryLoading] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingName, setEditingName] = useState('')
  const [editingNote, setEditingNote] = useState('')
  const [pendingDelete, setPendingDelete] = useState<TimerSession | null>(null)
  const [deleteError, setDeleteError] = useState('')

  useEffect(() => {
    if (pendingDelete || !deleteOpenerRef.current) return
    // 等模态隔离解除并恢复 popover 布局后回焦，避免浏览器把隐藏浮层的焦点清回 body。
    const opener = deleteOpenerRef.current
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => { if (opener.isConnected) opener.focus({ preventScroll: true }) })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [pendingDelete])

  const applyState = useCallback((next: TimerState) => {
    const received = Date.now()
    setState(next)
    setReceivedAtMs(received)
    setNowMs(received)
    if (next.activeSession && finishSessionIdRef.current !== next.activeSession.id) {
      finishSessionIdRef.current = next.activeSession.id
      setFinishName(next.activeSession.name)
      setFinishNote(next.activeSession.note)
    }
    if (!next.activeSession) {
      finishSessionIdRef.current = null
      autoFinishSessionRef.current = null
    }
    setServiceReady(true)
    setOffline(false)
    setError('')
    cacheState(next)
  }, [])

  const load = useCallback(async () => {
    if (!enabled) {
      loadFlight.cancel()
      window.clearTimeout(retryTimerRef.current)
      setServiceReady(false)
      setOffline(true)
      setError('计时服务当前不可用，请等待素材库连接恢复')
      return false
    }
    try {
      window.clearTimeout(retryTimerRef.current)
      if (retryCountRef.current === 0) {
        setError('')
        setOffline(false)
      }
      const ok = await loadFlight.run(
        (signal) => backend.load({ signal }),
        applyState,
      )
      if (ok) retryCountRef.current = 0
      return ok
    } catch (reason) {
      retryCountRef.current += 1
      if (retryCountRef.current < TIMER_LOAD_RETRY_LIMIT) {
        // 中文注释：冷启动会占满连接。一次读取超时不等于服务不可用，先保持连接中并退避重试。
        setOffline(false)
        setError('')
        retryTimerRef.current = window.setTimeout(() => { void loadRef.current() }, timerLoadRetryDelayMs(retryCountRef.current))
        return false
      }
      setServiceReady(false)
      setOffline(true)
      setError(`计时服务暂不可用：${timerFailureMessage(reason, '请稍后重试')}`)
      return false
    }
  }, [applyState, backend, enabled, loadFlight])
  useEffect(() => {
    loadRef.current = load
  }, [load])

  const reconnect = useCallback(() => {
    retryCountRef.current = 0
    setError('')
    setNotificationDenied(false)
    setOffline(false)
    void load()
  }, [load])

  const loadHistory = useCallback(async () => {
    if (!enabled) return
    setHistoryLoading(true)
    try {
      setHistoryPage(await backend.list({ limit: 50, mode: historyMode, offset: historyOffset, search: historySearch, status: historyStatus }))
      setHistoryError('')
    } catch (reason) {
      // 列表失败与主计时状态分开，主状态校准成功不能把尚未恢复的记录误报为已载入。
      setHistoryError(timerFailureMessage(reason, '计时记录读取失败'))
    } finally {
      setHistoryLoading(false)
    }
  }, [backend, enabled, historyMode, historyOffset, historySearch, historyStatus])

  useEffect(() => {
    let disposed = false
    const start = () => { if (!disposed) void load() }
    let idle = 0
    let timer = 0
    if (typeof window.requestIdleCallback === 'function') {
      idle = window.requestIdleCallback(start, { timeout: 1_200 })
    } else {
      timer = window.setTimeout(start, 400)
    }
    return () => {
      disposed = true
      if (idle && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle)
      window.clearTimeout(timer)
      window.clearTimeout(retryTimerRef.current)
      loadFlight.cancel()
    }
  }, [load, loadFlight])
  useEffect(() => subscribeServerChanges(['timer'], () => {
    retryCountRef.current = 0
    void load()
    if (tab === 'history') void loadHistory()
  }), [load, loadHistory, tab])
  useEffect(() => {
    if (!open || tab !== 'history') return
    const timer = window.setTimeout(() => { void loadHistory() }, 180)
    return () => window.clearTimeout(timer)
  }, [loadHistory, open, tab])
  useEffect(() => {
    const update = () => {
      if (!navigator.onLine) return
      retryCountRef.current = 0
      void load()
    }
    window.addEventListener('online', update)
    window.addEventListener('focus', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('focus', update) }
  }, [load])
  useEffect(() => {
    if (state?.activeSession?.status !== 'running') return
    let timer = 0
    const schedule = () => {
      window.clearInterval(timer)
      timer = window.setInterval(
        () => setNowMs(Date.now()),
        document.visibilityState === 'visible' ? 1_000 : 15_000,
      )
    }
    const handleVisibilityChange = () => {
      setNowMs(Date.now())
      schedule()
    }
    schedule()
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [state?.activeSession?.status])
  useEffect(() => {
    // 确认框挂在 Portal，打开时暂停父浮层的点击外部与 Escape 关闭。
    if (!open || mobile || pendingDelete) return
    const handlePointer = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const handleKey = (event: KeyboardEvent) => {
      // 输入法取消候选或子控件已消费 Escape 时，保留计时草稿和当前浮层。
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') closePopover()
    }
    document.addEventListener('pointerdown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => { document.removeEventListener('pointerdown', handlePointer); document.removeEventListener('keydown', handleKey) }
  }, [closePopover, mobile, open, pendingDelete])

  const active = state?.activeSession ?? null
  const canonicalNow = receivedAtMs > 0
    ? (state?.serverNowMs ?? receivedAtMs) + (nowMs - receivedAtMs)
    : nowMs || state?.serverNowMs || 0
  const elapsedMs = timerElapsedMs(active, canonicalNow)
  const activeMode = active ? timerMode(active) : null
  const targetReached = Boolean(active?.targetDurationMs && elapsedMs >= active.targetDurationMs)
  const clockText = timerClockText(active, elapsedMs)
  const clockAria = activeMode === 'countdown'
    ? targetReached
      ? `已超时 ${formatTimerDuration(elapsedMs - (active?.targetDurationMs ?? elapsedMs))}`
      : `剩余 ${clockText}`
    : `已计时 ${formatTimerDuration(elapsedMs)}`

  const run = useCallback(async (action: () => Promise<TimerState>) => {
    // 中文注释：写操作前后都作废旧读取，防止迟到快照把新计时状态覆盖回去。
    loadFlight.cancel()
    setBusy(true)
    setError('')
    try {
      const next = await action()
      loadFlight.cancel()
      applyState(next)
      setWriteError('')
      if (tab === 'history') void loadHistory()
      return true
    } catch (reason) {
      setWriteError(timerFailureMessage(reason, '计时操作失败'))
      void load()
      return false
    } finally {
      setBusy(false)
    }
  }, [applyState, load, loadFlight, loadHistory, tab])

  useEffect(() => {
    if (!active?.targetDurationMs || !targetReached || feedbackSessionRef.current === active.id) return
    feedbackSessionRef.current = active.id
    if (state?.preferences.notificationsEnabled) {
      void showSystemNotification(
        activeMode === 'countdown' ? '倒计时已结束' : '计时目标已达成',
        activeMode === 'countdown'
          ? `${active.name}${active.completionPolicy === 'auto_finish' ? '已自动完成' : '已进入超时计时'}`
          : `${active.name}已达到 ${formatTimerDuration(active.targetDurationMs)}`,
      )
    }
    if (state?.preferences.soundEnabled) void playTimerAlertSound()
    if (state?.preferences.hapticsEnabled) performTimerAlertHaptics()
  }, [active, activeMode, state?.preferences, targetReached])

  useEffect(() => {
    if (!active || active.status !== 'running' || activeMode !== 'countdown' || !targetReached) return
    if (active.completionPolicy !== 'auto_finish' || autoFinishSessionRef.current === active.id) return
    autoFinishSessionRef.current = active.id
    void run(() => backend.finish(active.id, active.revision, active.name, active.note, requestId('timer-auto-finish')))
  }, [active, activeMode, backend, run, targetReached])

  // 快照校准成功不代表写入成功；保留操作失败及草稿，直到真实写入完成。
  const visibleError = writeError || error
  const timerUnavailable = offline && !serviceReady
  const timerConnecting = !serviceReady && !offline
  const timerControlsDisabled = busy || !serviceReady || offline
  const invalidTargetMinutes = startMode !== 'open_ended' && (!Number.isFinite(Number(targetMinutes)) || Number(targetMinutes) < 1 || Number(targetMinutes) > TIMER_MAX_MINUTES)
  const statusKind = notificationDenied ? 'notification' : timerUnavailable ? 'offline' : timerConnecting ? 'connecting' : null
  // 离线的活动快照仍显示原计时信息，避免恢复提示遮住正在使用的计时。
  const statusOnly = Boolean(statusKind && !active)
  const statusText = notificationDenied ? '系统通知未授权。可继续在页面内查看计时状态。' : timerUnavailable
    ? state ? '计时服务暂不可用；显示离线快照，联网后自动校准。' : '计时服务暂不可用，请重新连接后继续。'
    : '正在校准计时状态…'
  const triggerLabel = active
    ? `${active.name}${timerUnavailable ? '，离线快照' : ''}，${clockAria}`
    : timerUnavailable ? '计时服务暂不可用' : timerConnecting ? '正在连接计时服务' : '开始计时'
  const trigger = (
    <NativeButton
      className={`timer-trigger${active ? ` is-${active.status}` : ''}${targetReached ? ' target-reached' : ''}`}
      aria-expanded={open}
      aria-label={triggerLabel}
      onClick={() => {
        if (active) {
          setFinishName(active.name)
          setFinishNote(active.note)
        }
        setOpen((value) => !value)
      }}
      title={triggerLabel}
    >
      <NativeAssetIcon asset={clockAsset} size={18} />
      <span className="timer-trigger-copy">
        <small>{active ? `${active.name}${timerUnavailable ? ' · 离线' : ''}` : timerUnavailable ? '计时器不可用' : '计时器'}</small>
        <strong role="timer" aria-label={triggerLabel}>{active ? clockText : timerUnavailable ? '不可用' : timerConnecting ? '连接中' : '开始'}</strong>
      </span>
      {active?.status === 'running' ? <span className="timer-running-dot" aria-hidden="true" /> : null}
    </NativeButton>
  )

  const panelTitle = statusOnly ? `计时器 · ${notificationDenied ? '通知未授权' : timerUnavailable ? '服务不可用' : '校准中'}` : tab === 'timer' && !active ? timerModeLabel(startMode) : '计时器'
  const panelNote = timerUnavailable ? state ? '离线快照，联网后自动校准' : '计时服务暂不可用' : timerConnecting ? '正在校准计时状态' : '记录每一次专注用时'
  const content = (
    <div className={`timer-panel${!statusOnly && (active || tab === 'history') ? ' has-session' : ''}`}>
      {!mobile ? <header className="timer-panel-head">
        <strong>{panelTitle}</strong>
        <NativeIconButton icon={<NativeCloseIcon />} label="关闭计时器" onClick={closePopover} />
      </header> : null}
      <div className="timer-panel-body">
      {statusOnly ? <>
        <strong className="timer-status-title">计时器</strong>
        <p className={`timer-status-notice${statusKind === 'connecting' ? '' : ' is-warning'}`} role="status">{statusText}</p>
        {timerUnavailable && error ? <p className="timer-panel-note">{error}</p> : null}
        <div className="timer-status-actions">
          <NativeButton variant="secondary" disabled={!enabled} onClick={reconnect}>重新连接</NativeButton>
          <NativeButton variant="secondary" onClick={() => setOpen(false)}>关闭</NativeButton>
        </div>
      </> : <>
      {active || tab === 'history' || timerUnavailable || timerConnecting ? <p className="timer-panel-note">{panelNote}</p> : null}
      <NativeSegmentedControl
        label="计时器视图"
        value={tab}
        onChange={setTab}
        options={[{ value: 'timer', label: '计时' }, { value: 'history', label: '记录' }]}
      />
      {visibleError ? <p className="timer-error" role="alert">{visibleError}</p> : null}
      {visibleError && enabled ? (
        <NativeButton variant="secondary" onClick={reconnect}>
          重新连接
        </NativeButton>
      ) : null}
      {tab === 'timer' ? (
        active ? (
          <div className="timer-current">
            <div className="timer-session-summary">
            <div className="timer-clock" role="timer" aria-label={clockAria}>{clockText}</div>
            <div className="timer-current-meta">
              <strong>{active.name}</strong>
              <span>
                {timerModeLabel(activeMode ?? 'open_ended')} · {active.status === 'paused'
                  ? '已暂停'
                  : activeMode === 'countdown' && targetReached
                    ? `已超时 ${formatTimerDuration(elapsedMs - (active.targetDurationMs ?? elapsedMs))}`
                    : targetReached ? '目标已达成' : '计时中'}
                {active.targetDurationMs ? ` · 目标 ${formatTimerDuration(active.targetDurationMs)}` : ''}
              </span>
            </div>
            </div>
            <div className="timer-actions">
              {active.status === 'running' ? (
                <NativeButton disabled={timerControlsDisabled} onClick={() => run(() => backend.pause(active.id, active.revision, requestId('timer-pause')))}>暂停</NativeButton>
              ) : (
                <NativeButton disabled={timerControlsDisabled} onClick={() => run(() => backend.resume(active.id, active.revision, requestId('timer-resume')))}>继续</NativeButton>
              )}
              <NativeButton variant="primary" disabled={timerControlsDisabled} onClick={() => run(() => backend.finish(active.id, active.revision, finishName, finishNote, requestId('timer-finish')))}>完成</NativeButton>
            </div>
            <label className="timer-field"><span>计时名称</span><NativeTextField maxLength={80} value={finishName} onChange={(event) => setFinishName(event.target.value)} /></label>
            <label className="timer-field"><span>备注</span><NativeTextArea maxLength={2000} rows={3} value={finishNote} onChange={(event) => setFinishNote(event.target.value)} placeholder="可选：记录完成内容或下一步" /></label>
            <NativeButton className="timer-discard native-button native-button-secondary" disabled={timerControlsDisabled} onClick={() => run(() => backend.discard(active.id, active.revision, requestId('timer-discard')))}>取消并保留记录</NativeButton>
          </div>
        ) : (
          <div className="timer-start">
            <NativeSegmentedControl
              className="timer-mode-control"
              label="计时模式"
              value={startMode}
              onChange={setStartMode}
              options={[
                { value: 'countdown', label: '倒计时' },
                { value: 'countup', label: '正向计时' },
                { value: 'open_ended', label: '无限计时' },
              ]}
            />
            <label className="timer-field"><span>计时名称</span><NativeTextField autoFocus data-dialog-autofocus maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：整理 813 素材库" /></label>
            {startMode !== 'open_ended' ? <label className="timer-field"><span>{startMode === 'countdown' ? '倒计时分钟' : '目标分钟'}</span><NativeTextField min={1} max={TIMER_MAX_MINUTES} inputMode="numeric" type="number" value={targetMinutes} onChange={(event) => setTargetMinutes(event.target.value)} placeholder="25" /></label> : null}
            {startMode !== 'open_ended' ? <div className="timer-presets" aria-label="快捷时长">{TIMER_PRESET_MINUTES.map((minutes) => <NativeButton className={`native-button native-button-secondary${targetMinutes === `${minutes}` ? ' is-selected' : ''}`} key={minutes} onClick={() => setTargetMinutes(`${minutes}`)}>{minutes} 分</NativeButton>)}</div> : null}
            {startMode === 'countdown' ? <NativeCheckbox rootClassName="timer-notification-setting" checked={completionPolicy === 'auto_finish'} onChange={(event) => setCompletionPolicy(event.target.checked ? 'auto_finish' : 'manual')} label="归零后自动完成" /> : null}
            <p className="timer-mode-note">{startMode === 'countdown' ? completionPolicy === 'auto_finish' ? '归零后自动完成，实际用时按目标时长记录。' : '归零后继续记录超时时间，直到手动完成。' : startMode === 'countup' ? '从零开始正向累计，达到目标后提醒并继续计时。' : '从零开始持续累计，不设目标时间。'}</p>
            <p className="timer-context-note">当前上下文：{contextLabel || '全局工作区'}</p>
            <NativeButton className="timer-start-action native-button native-button-primary" variant="primary" busy={busy} disabled={!enabled || timerControlsDisabled || !name.trim() || invalidTargetMinutes} onClick={() => run(async () => {
              const next = await backend.start({
                clientSessionId: requestId('timer-session'),
                completionPolicy: startMode === 'countdown' ? completionPolicy : 'manual',
                contextLabel,
                contextModule,
                mode: startMode,
                name: name.trim(),
                requestId: requestId('timer-start'),
                startedAtMs: Date.now(),
                targetDurationMs: startMode === 'open_ended' ? null : Number(targetMinutes) * 60_000,
              })
              setName('专注')
              return next
            })}>开始计时</NativeButton>
            {!name.trim() ? <p className="timer-mode-note" role="status">请先填写计时名称</p> : null}
            {invalidTargetMinutes ? <p className="timer-mode-note" role="status">请填写 1–{TIMER_MAX_MINUTES} 之间的分钟数</p> : null}
            {startMode !== 'open_ended' ? <div className="timer-feedback-settings"><NativeCheckbox rootClassName="timer-notification-setting" checked={state?.preferences.notificationsEnabled ?? false} disabled={!enabled || timerControlsDisabled} onChange={(event) => { void (async () => {
                const checked = event.target.checked
                if (checked && !await requestSystemNotificationPermission()) {
                  setNotificationDenied(true)
                  return
                }
                void run(() => backend.savePreferences({ notificationsEnabled: checked }, requestId('timer-preferences')))
              })() }} label="系统通知" />
              <NativeCheckbox rootClassName="timer-notification-setting" checked={state?.preferences.soundEnabled ?? false} disabled={!enabled || timerControlsDisabled} onChange={(event) => { const checked = event.target.checked; if (checked) void prepareTimerAlertSound(); void run(() => backend.savePreferences({ soundEnabled: checked }, requestId('timer-preferences'))) }} label="声音" />
              <NativeCheckbox rootClassName="timer-notification-setting" checked={state?.preferences.hapticsEnabled ?? false} disabled={!enabled || timerControlsDisabled} onChange={(event) => { void run(() => backend.savePreferences({ hapticsEnabled: event.target.checked }, requestId('timer-preferences'))) }} label="振动" /></div> : null}
          </div>
        )
      ) : (
        <div className="timer-history">
          {historyError ? <>
            <p className="timer-error" role="alert">{historyError}</p>
            <NativeButton variant="secondary" busy={historyLoading} onClick={loadHistory}>重试读取记录</NativeButton>
          </> : null}
          <div className="timer-history-filters">
            <NativeTextField aria-label="搜索计时记录" value={historySearch} onChange={(event) => { setHistorySearch(event.target.value); setHistoryOffset(0) }} placeholder="搜索名称或备注" />
            <NativeSegmentedControl
              label="计时记录状态"
              value={historyStatus}
              onChange={(value) => { setHistoryStatus(value); setHistoryOffset(0) }}
              options={[{ value: 'all', label: '全部' }, { value: 'completed', label: '完成' }, { value: 'cancelled', label: '取消' }]}
            />
            <label className="timer-field timer-history-mode"><span>计时模式</span>
              <NativeMenu value={historyMode} onChange={(event) => { setHistoryMode(event.target.value as TimerModeFilter); setHistoryOffset(0) }}>
                <option value="all">全部模式</option>
                <option value="countdown">倒计时</option>
                <option value="countup">正向计时</option>
                <option value="open_ended">无限计时</option>
              </NativeMenu>
            </label>
          </div>
          {historyPage ? <div className="timer-history-summary" aria-label="计时记录统计"><span><strong>{historyPage.total}</strong> 次</span><span><strong>{formatTimerDuration(historyPage.summary.totalDurationMs)}</strong> 总用时</span><span><strong>{historyPage.summary.completedCount}</strong> 完成</span></div> : null}
          {historyPage?.items.length ? historyPage.items.map((record) => (
            <article className="timer-record" key={record.id}>
              <div className="timer-record-main">
                {editingId === record.id ? (
                  <>
                    <NativeTextField aria-label="计时记录名称" maxLength={80} value={editingName} onChange={(event) => setEditingName(event.target.value)} />
                    <NativeTextArea aria-label="计时记录备注" maxLength={2000} rows={2} value={editingNote} onChange={(event) => setEditingNote(event.target.value)} />
                  </>
                ) : <strong>{record.name}</strong>}
                <span>{formatRecordDate(record.startedAtMs)} · {timerModeLabel(timerMode(record))} · 实际 {formatTimerDuration(record.accumulatedMs)} · {record.status === 'completed' ? '已完成' : '已取消'}</span>
                {editingId !== record.id && record.note ? <p>{record.note}</p> : null}
              </div>
              <div className="timer-record-actions">
                {editingId === record.id ? (
                  <>
                    <NativeButton title="保存修改" disabled={busy || !editingName.trim()} onClick={() => { void run(() => backend.update(record.id, record.revision, editingName, editingNote, requestId('timer-update'))).then((saved) => { if (saved) setEditingId(null) }) }}>保存</NativeButton>
                    <NativeButton title="取消修改" onClick={() => setEditingId(null)}>取消</NativeButton>
                  </>
                ) : (
                  <>
                    <NativeButton title="使用同一设置重新计时" disabled={Boolean(active) || busy} onClick={() => { setTab('timer'); setName(record.name); setStartMode(timerMode(record)); setCompletionPolicy(record.completionPolicy ?? 'manual'); if (record.targetDurationMs) setTargetMinutes(`${Math.max(1, Math.round(record.targetDurationMs / 60_000))}`) }}>再来一次</NativeButton>
                    <NativeButton title="编辑记录" disabled={busy} onClick={() => { setEditingId(record.id); setEditingName(record.name); setEditingNote(record.note) }}>编辑</NativeButton>
                    <NativeButton variant="danger" title="删除记录" disabled={busy} onClick={(event) => { deleteOpenerRef.current = event.currentTarget; setDeleteError(''); setPendingDelete(record) }}>删除</NativeButton>
                  </>
                )}
              </div>
            </article>
          )) : <div className="timer-empty"><span>{historyError ? '计时记录未能载入，请重试' : historyPage ? '暂无匹配的计时记录' : '正在读取记录'}</span></div>}
          {historyPage && historyPage.total > historyPage.limit ? (
            <div className="timer-pagination">
              <NativeButton disabled={historyOffset === 0} onClick={() => setHistoryOffset(Math.max(0, historyOffset - 50))}>上一页</NativeButton>
              <span>{Math.floor(historyOffset / 50) + 1} / {Math.ceil(historyPage.total / 50)}</span>
              <NativeButton disabled={!historyPage.hasMore} onClick={() => setHistoryOffset(historyOffset + 50)}>下一页</NativeButton>
            </div>
          ) : null}
        </div>
      )}
      </>}
      </div>
      <span className="visually-hidden" aria-live="polite">{active?.status === 'paused' ? '计时已暂停' : active?.status === 'running' ? '计时进行中' : '当前没有正在进行的计时'}</span>
    </div>
  )

  return (
    <span className={`timer-widget${statusOnly ? ' has-status-notice' : tab === 'history' && editingId !== null ? ' has-history-editor' : tab === 'history' && historyPage?.items.length === 0 ? ' has-empty-history' : ''}${targetReached ? ' has-target-reached' : ''}`} ref={anchorRef}>
      {mobile ? trigger : <NativePopover open={open} placement="bottom-start" alignmentOffset={-22} offset={3} aria-label="计时器" anchor={trigger}>{content}</NativePopover>}
      {mobile && open ? <DialogPortal><NativeSheet className="timer-sheet" label="计时器" title={panelTitle} onClose={() => setOpen(false)}>{content}</NativeSheet></DialogPortal> : null}
      {pendingDelete ? <DialogPortal><NativeDialog
        className="timer-delete-dialog"
        label="删除计时记录"
        title="删除计时记录"
        aria-describedby={deleteDescriptionId}
        aria-busy={busy}
        onClose={busy ? undefined : () => setPendingDelete(null)}
        footer={<>
          <NativeButton data-dialog-autofocus disabled={busy} onClick={() => setPendingDelete(null)}>取消</NativeButton>
          <NativeButton variant="primary" busy={busy} onClick={async () => {
            setDeleteError('')
            if (await run(() => backend.remove(pendingDelete.id, pendingDelete.revision, requestId('timer-delete')))) setPendingDelete(null)
            else setDeleteError('计时记录删除失败，请重试。')
          }}>删除</NativeButton>
        </>}
      >
        <p className="timer-delete-notice" id={deleteDescriptionId}>确定删除这条计时记录吗？</p>
        <p className="visually-hidden">{pendingDelete.name}</p>
        {deleteError ? <p className="timer-error" role="alert">{deleteError}</p> : null}
      </NativeDialog></DialogPortal> : null}
    </span>
  )
}