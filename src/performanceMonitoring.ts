import { displayTaskFromMeasureName, type DisplayTaskName } from './displayTelemetry'

export type PerformanceMetricName =
  | 'CLS'
  | 'CODE_HIGHLIGHT'
  | 'FCP'
  | 'FRAME_DROP'
  | 'INP'
  | 'LCP'
  | 'LOAF'
  | 'LONG_TASK'
  | 'MARKDOWN_RENDER'
  | 'MERMAID_RENDER'
  | 'TTFB'
export type PerformanceMetricRating = 'good' | 'needs-improvement' | 'poor'

export type PerformanceMetric = {
  name: PerformanceMetricName
  rating: PerformanceMetricRating
  unit: 'millisecond' | 'score'
  value: number
}

export type PerformanceMonitoringOptions = {
  endpoint?: string
  random?: () => number
  release?: string
  sampleRate?: unknown
}

type LayoutShiftEntry = PerformanceEntry & {
  hadRecentInput?: boolean
  value?: number
}

type InteractionEntry = PerformanceEntry & {
  duration: number
  interactionId?: number
}

const THRESHOLDS: Record<PerformanceMetricName, readonly [number, number]> = {
  CLS: [0.1, 0.25],
  // 展示链路三档按「用户是否察觉」定：正文一屏之内要跟手，代码高亮是渐进增强可以慢一点，
  // 图表本来就重，超过一秒才算失控。
  CODE_HIGHLIGHT: [80, 300],
  FCP: [1800, 3000],
  FRAME_DROP: [0.05, 0.15],
  INP: [200, 500],
  LCP: [2500, 4000],
  LOAF: [50, 200],
  LONG_TASK: [200, 600],
  MARKDOWN_RENDER: [100, 400],
  MERMAID_RENDER: [300, 1000],
  TTFB: [800, 1800],
}
const MAX_INTERACTION_SAMPLES = 5000
const DISPLAY_TASK_METRICS: Record<DisplayTaskName, PerformanceMetricName> = {
  'code-highlight': 'CODE_HIGHLIGHT',
  'markdown-render': 'MARKDOWN_RENDER',
  'mermaid-render': 'MERMAID_RENDER',
}

let monitoringStarted = false

export function normalizePerformanceSampleRate(value: unknown, fallback = 0.1) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(1, Math.max(0, parsed))
}

export function ratePerformanceMetric(name: PerformanceMetricName, value: number): PerformanceMetricRating {
  const [good, poor] = THRESHOLDS[name]
  if (value <= good) return 'good'
  if (value <= poor) return 'needs-improvement'
  return 'poor'
}

export function shouldSamplePerformance(sampleRate: number, random = Math.random) {
  return sampleRate > 0 && (sampleRate >= 1 || random() < sampleRate)
}

export function frameDropRatio(intervals: readonly number[]) {
  const valid = intervals.filter((interval) => Number.isFinite(interval) && interval > 2)
  if (!valid.length) return 0
  const sorted = [...valid].sort((left, right) => left - right)
  const cadence = sorted[Math.floor(sorted.length / 2)] ?? 16.67
  // 按缺失的刷新次数计分；500ms 前台停顿必须比50ms更差，不能被当作异常值丢弃。
  const missed = valid.reduce((total, interval) => total + Math.max(0, Math.round(interval / cadence) - 1), 0)
  return missed / (valid.length + missed)
}

export function startPerformanceMonitoring(options: PerformanceMonitoringOptions = {}) {
  if (monitoringStarted) return () => undefined
  const sampleRate = normalizePerformanceSampleRate(options.sampleRate)
  if (!shouldSamplePerformance(sampleRate, options.random)) return () => undefined
  monitoringStarted = true

  const latest = new Map<PerformanceMetricName, PerformanceMetric>()
  const observers: PerformanceObserver[] = []
  const worst = new Map<PerformanceMetricName, number>()
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  const sessionId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`

  const report = (name: PerformanceMetricName, value: number) => {
    // 会话最差值独立保存，避免周期上报清空 latest 后被较短的展示耗时覆盖。
    if (name === 'LONG_TASK' || name === 'LOAF' || name === 'FRAME_DROP'
      || name === 'CODE_HIGHLIGHT' || name === 'MARKDOWN_RENDER' || name === 'MERMAID_RENDER') {
      value = Math.max(value, worst.get(name) ?? 0)
      worst.set(name, value)
    }
    const scoreMetric = name === 'CLS' || name === 'FRAME_DROP'
    const rounded = scoreMetric ? Math.round(value * 1000) / 1000 : Math.round(value)
    const metric: PerformanceMetric = {
      name,
      rating: ratePerformanceMetric(name, rounded),
      unit: scoreMetric ? 'score' : 'millisecond',
      value: rounded,
    }
    latest.set(name, metric)
    window.dispatchEvent(new CustomEvent<PerformanceMetric>('shicai:performance', { detail: metric }))
  }

  const observe = (type: string, onEntries: (entries: PerformanceEntry[]) => void) => {
    if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes.includes(type)) return
    try {
      const observer = new PerformanceObserver((list) => onEntries(list.getEntries()))
      observer.observe(type === 'event'
        ? { buffered: true, durationThreshold: 40, type } as PerformanceObserverInit
        : { buffered: true, type })
      observers.push(observer)
    } catch {
      // Unsupported metric observers must not affect application startup.
    }
  }

  if (navigation) report('TTFB', Math.max(0, navigation.responseStart))
  observe('paint', (entries) => {
    const entry = entries.find((item) => item.name === 'first-contentful-paint')
    if (entry) report('FCP', entry.startTime)
  })
  observe('largest-contentful-paint', (entries) => {
    const entry = entries.at(-1)
    if (entry) report('LCP', entry.startTime)
  })

  let clsValue = 0
  let clsSessionValue = 0
  let clsSessionStart = 0
  let clsLastEntry = 0
  observe('layout-shift', (entries) => {
    for (const entry of entries as LayoutShiftEntry[]) {
      if (entry.hadRecentInput || !entry.value) continue
      const continuesSession = entry.startTime - clsLastEntry < 1000 && entry.startTime - clsSessionStart < 5000
      if (continuesSession) clsSessionValue += entry.value
      else {
        clsSessionValue = entry.value
        clsSessionStart = entry.startTime
      }
      clsLastEntry = entry.startTime
      clsValue = Math.max(clsValue, clsSessionValue)
    }
    report('CLS', clsValue)
  })

  const interactionDurations = new Map<number, number>()
  let interactionTimer = 0
  const reportInteractionMetric = () => {
    interactionTimer = 0
    const values = [...interactionDurations.values()].sort((left, right) => right - left)
    if (values.length) report('INP', values[Math.min(values.length - 1, Math.floor(values.length / 50))] ?? 0)
  }
  observe('event', (entries) => {
    for (const entry of entries as InteractionEntry[]) {
      if (!entry.interactionId) continue
      interactionDurations.set(entry.interactionId, Math.max(entry.duration, interactionDurations.get(entry.interactionId) ?? 0))
    }
    if (interactionDurations.size > MAX_INTERACTION_SAMPLES) {
      const retained = [...interactionDurations.entries()]
        .sort((left, right) => right[1] - left[1])
        .slice(0, MAX_INTERACTION_SAMPLES)
      interactionDurations.clear()
      retained.forEach(([id, duration]) => interactionDurations.set(id, duration))
    }
    // 交互批次可能一帧内连续到达；最多每秒排序一次，避免监控本身放大 INP。
    if (!interactionTimer) interactionTimer = window.setTimeout(reportInteractionMetric, 1000)
  })

  observe('longtask', (entries) => {
    const longest = Math.max(0, ...entries.map((entry) => entry.duration))
    if (longest) report('LONG_TASK', longest)
  })

  // 展示链路的自定义计时。一次会话里同一环节会跑很多次，留最差的那次——那才是用户抱怨卡的时刻。
  observe('measure', (entries) => {
    for (const entry of entries) {
      const task = displayTaskFromMeasureName(entry.name)
      if (!task) continue
      const name = DISPLAY_TASK_METRICS[task]
      if ((latest.get(name)?.value ?? 0) >= entry.duration) continue
      report(name, entry.duration)
    }
  })
  observe('long-animation-frame', (entries) => {
    const longest = Math.max(0, ...entries.map((entry) => entry.duration))
    if (longest) report('LOAF', longest)
  })

  // Measure jank against the device's own refresh cadence, so 60Hz and 120Hz screens share one stable score.
  const frameIntervals: number[] = []
  let previousFrame = 0
  let frameHandle = 0
  const measureFrame = (timestamp: number) => {
    if (document.visibilityState !== 'visible') {
      previousFrame = 0
      frameHandle = window.requestAnimationFrame(measureFrame)
      return
    }
    if (previousFrame) {
      const interval = timestamp - previousFrame
      if (interval > 2) frameIntervals.push(interval)
    }
    previousFrame = timestamp
    if (frameIntervals.length >= 120) {
      report('FRAME_DROP', frameDropRatio(frameIntervals))
      frameIntervals.splice(0, 60)
    }
    frameHandle = window.requestAnimationFrame(measureFrame)
  }
  frameHandle = window.requestAnimationFrame(measureFrame)

  const flush = (reason: 'hidden' | 'pagehide' | 'settled') => {
    // 仅刷新尚未结算的新交互，空闲/后台定时器不重发已上报的 INP。
    if (interactionTimer) {
      window.clearTimeout(interactionTimer)
      reportInteractionMetric()
    }
    const metrics = [...latest.values()]
    if (!options.endpoint || !metrics.length) return
    latest.clear()
    const connection = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection
    const body = JSON.stringify({
      context: {
        devicePixelRatio: window.devicePixelRatio,
        effectiveConnectionType: connection?.effectiveType ?? null,
        height: window.innerHeight,
        navigationType: navigation?.type ?? 'navigate',
        release: options.release?.trim() || null,
        workspace: document.querySelector<HTMLElement>('[data-active-workspace]')?.dataset.activeWorkspace ?? null,
        width: window.innerWidth,
      },
      capturedAt: new Date().toISOString(),
      metrics,
      reason,
      sessionId,
      version: 1,
    })
    let sent: boolean
    try {
      sent = navigator.sendBeacon?.(options.endpoint, new Blob([body], { type: 'application/json' })) ?? false
    } catch {
      sent = false
    }
    if (!sent) void fetch(options.endpoint, {
      body,
      headers: { 'content-type': 'application/json' },
      keepalive: true,
      method: 'POST',
    }).catch(() => undefined)
  }

  const handleVisibilityChange = () => {
    // 浏览器隐藏时可能完全暂停 rAF；在事件处切断跨后台间隔，恢复后继续覆盖真实交互。
    previousFrame = 0
    if (document.visibilityState === 'hidden') {
      if (frameIntervals.length) report('FRAME_DROP', frameDropRatio(frameIntervals))
      frameIntervals.length = 0
      flush('hidden')
    }
  }
  const handlePageHide = () => {
    if (frameIntervals.length) report('FRAME_DROP', frameDropRatio(frameIntervals))
    flush('pagehide')
  }
  const settledTimer = window.setTimeout(() => flush('settled'), 10_000)
  const periodicTimer = window.setInterval(() => flush('settled'), 30_000)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('pagehide', handlePageHide)

  return () => {
    observers.forEach((observer) => observer.disconnect())
    if (frameHandle) window.cancelAnimationFrame(frameHandle)
    if (interactionTimer) window.clearTimeout(interactionTimer)
    window.clearTimeout(settledTimer)
    window.clearInterval(periodicTimer)
    document.removeEventListener('visibilitychange', handleVisibilityChange)
    window.removeEventListener('pagehide', handlePageHide)
    monitoringStarted = false
  }
}
