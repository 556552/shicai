import { describe, expect, it, vi } from 'vitest'
import {
  frameDropRatio,
  normalizePerformanceSampleRate,
  ratePerformanceMetric,
  shouldSamplePerformance,
  startPerformanceMonitoring,
} from './performanceMonitoring'

describe('performance monitoring', () => {
  it('normalizes configurable sampling without allowing invalid rates', () => {
    expect(normalizePerformanceSampleRate('0.25')).toBe(0.25)
    expect(normalizePerformanceSampleRate(-1)).toBe(0)
    expect(normalizePerformanceSampleRate(2)).toBe(1)
    expect(normalizePerformanceSampleRate('invalid', 0.2)).toBe(0.2)
  })

  it('uses stable Web Vitals quality thresholds', () => {
    expect(ratePerformanceMetric('LCP', 2500)).toBe('good')
    expect(ratePerformanceMetric('LCP', 2501)).toBe('needs-improvement')
    expect(ratePerformanceMetric('CLS', 0.3)).toBe('poor')
    expect(ratePerformanceMetric('INP', 200)).toBe('good')
    expect(ratePerformanceMetric('FRAME_DROP', 0.05)).toBe('good')
    expect(ratePerformanceMetric('FRAME_DROP', 0.16)).toBe('poor')
  })

  it('samples deterministically at the configured boundary', () => {
    expect(shouldSamplePerformance(0)).toBe(false)
    expect(shouldSamplePerformance(1)).toBe(true)
    expect(shouldSamplePerformance(0.25, () => 0.24)).toBe(true)
    expect(shouldSamplePerformance(0.25, () => 0.25)).toBe(false)
  })

  it('does not improve its score when a visible frame stalls longer', () => {
    const regular = Array.from({ length: 99 }, () => 16.67)
    const scores = [50, 100, 500, 1000].map((duration) => frameDropRatio([...regular, duration]))
    expect(scores[0]).toBeGreaterThan(0)
    for (let index = 1; index < scores.length; index++) expect(scores[index]).toBeGreaterThan(scores[index - 1])
  })

  it('rates frame drops against the current display cadence', () => {
    expect(frameDropRatio([8.3, 8.4, 8.3, 20])).toBe(0.2)
    expect(frameDropRatio([16.6, 16.7, 16.6, 16.8])).toBe(0)
  })
})


describe('performance monitor lifecycle', () => {
  it('does not resend an unchanged INP while a session is idle', () => {
    const observers = new Map<string, (list: { getEntries: () => PerformanceEntry[] }) => void>()
    const timers = new Map<number, () => void>()
    const beacons = vi.fn(() => true)
    const visibility = Object.assign(new EventTarget(), { visibilityState: 'visible', querySelector: () => null })
    vi.stubGlobal('window', Object.assign(new EventTarget(), {
      requestAnimationFrame: () => 1, cancelAnimationFrame: vi.fn(),
      setTimeout: (callback: () => void, delay: number) => { timers.set(delay, callback); return delay },
      setInterval: (callback: () => void, delay: number) => { timers.set(delay, callback); return delay },
      clearTimeout: vi.fn(), clearInterval: vi.fn(), innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    }))
    vi.stubGlobal('document', visibility)
    vi.stubGlobal('navigator', { sendBeacon: beacons })
    vi.stubGlobal('PerformanceObserver', class {
      static supportedEntryTypes = ['event']
      callback: (list: { getEntries: () => PerformanceEntry[] }) => void
      constructor(callback: (list: { getEntries: () => PerformanceEntry[] }) => void) { this.callback = callback }
      observe({ type }: { type: string }) { observers.set(type, this.callback) }
      disconnect() {}
    })
    const stop = startPerformanceMonitoring({ sampleRate: 1, endpoint: '/metrics' })
    try {
      observers.get('event')!({ getEntries: () => [{ duration: 72, interactionId: 1 } as unknown as PerformanceEntry] })
      timers.get(1000)!()
      timers.get(30000)!()
      expect(beacons).toHaveBeenCalledTimes(1)
      timers.get(30000)!()
      timers.get(30000)!()
      expect(beacons).toHaveBeenCalledTimes(1)
      observers.get('event')!({ getEntries: () => [{ duration: 90, interactionId: 2 } as unknown as PerformanceEntry] })
      timers.get(30000)!()
      expect(beacons).toHaveBeenCalledTimes(2)
    } finally { stop(); vi.unstubAllGlobals() }
  })

  it('retains worst stalls and display timings after flush and excludes time in hidden tabs', () => {
    const callbacks = new Map<string, (list: { getEntries: () => PerformanceEntry[] }) => void>()
    const events: { name: string; value: number }[] = []
    const visibility = new EventTarget() as EventTarget & { visibilityState: string; querySelector: () => null }
    visibility.visibilityState = 'visible'
    visibility.querySelector = () => null
    let frame: FrameRequestCallback = () => undefined
    const windowStub = Object.assign(new EventTarget(), {
      requestAnimationFrame: (callback: FrameRequestCallback) => { frame = callback; return 1 },
      cancelAnimationFrame: vi.fn(), setTimeout: () => 1, clearTimeout: vi.fn(),
      setInterval: () => 2, clearInterval: vi.fn(), innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    })
    windowStub.addEventListener('shicai:performance', (event) => events.push((event as CustomEvent<{ name: string; value: number }>).detail))
    vi.stubGlobal('window', windowStub)
    vi.stubGlobal('document', visibility)
    vi.stubGlobal('navigator', { sendBeacon: () => true })
    vi.stubGlobal('PerformanceObserver', class {
      static supportedEntryTypes = ['longtask', 'long-animation-frame', 'measure']
      callback: (list: { getEntries: () => PerformanceEntry[] }) => void
      constructor(callback: (list: { getEntries: () => PerformanceEntry[] }) => void) { this.callback = callback }
      observe({ type }: { type: string }) { callbacks.set(type, this.callback) }
      disconnect() {}
    })
    const stop = startPerformanceMonitoring({ sampleRate: 1, endpoint: '/metrics' })
    try {
      const emit = (type: string, duration: number, name = '') => callbacks.get(type)!({ getEntries: () => [{ name, duration } as PerformanceEntry] })
      const displayTasks = ['markdown-render', 'code-highlight', 'mermaid-render']
      for (const task of displayTasks) emit('measure', 1500, `shicai:display:${task}`)
      emit('longtask', 900)
      emit('long-animation-frame', 500)
      let timestamp = 1
      for (let index = 0; index < 61; index++) frame(timestamp += 16.67)
      visibility.visibilityState = 'hidden'
      visibility.dispatchEvent(new Event('visibilitychange'))
      timestamp += 60_000
      visibility.visibilityState = 'visible'
      visibility.dispatchEvent(new Event('visibilitychange'))
      for (let index = 0; index < 121; index++) frame(timestamp += 16.67)
      expect(events.filter((event) => event.name === 'FRAME_DROP').at(-1)?.value).toBe(0)
      // 已超过旧版10秒窗口，真实前台长帧仍计入；随后短任务不能覆盖会话最坏值。
      frame(timestamp += 500)
      for (let index = 0; index < 60; index++) frame(timestamp += 16.67)
      expect(events.filter((event) => event.name === 'FRAME_DROP').at(-1)?.value).toBeGreaterThan(0)
      emit('longtask', 60)
      emit('long-animation-frame', 60)
      for (const task of displayTasks) emit('measure', 60, `shicai:display:${task}`)
      expect(['MARKDOWN_RENDER', 'CODE_HIGHLIGHT', 'MERMAID_RENDER']
        .map((name) => events.filter((event) => event.name === name).at(-1)?.value)).toEqual([1500, 1500, 1500])
      expect(events.filter((event) => event.name === 'LONG_TASK').at(-1)?.value).toBe(900)
      expect(events.filter((event) => event.name === 'LOAF').at(-1)?.value).toBe(500)
    } finally { stop(); vi.unstubAllGlobals() }
  })
})