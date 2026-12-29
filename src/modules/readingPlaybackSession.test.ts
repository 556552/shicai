import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

const runtime = vi.hoisted(() => ({ scope: 'dataset-a', callBackend: vi.fn<(command: string, payload: Record<string, unknown>, options: { signal: AbortSignal; offlineQueueScope: string }) => Promise<unknown>>() }))
vi.mock('../backend', () => ({ callBackend: runtime.callBackend }))
vi.mock('./offlineQueueScope', () => ({ offlineQueueScope: () => runtime.scope, OFFLINE_QUEUE_SCOPE_CHANGED_EVENT: 'scope-changed' }))

class Utterance {
  text: string
  onboundary?: (event: { charIndex: number }) => void
  onend?: () => void
  constructor(text: string) { this.text = text }
}
let spoken: Utterance[] = []
let speech: { speak: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn>; resume: ReturnType<typeof vi.fn>; getVoices: () => never[] }
beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  runtime.scope = 'dataset-a'
  runtime.callBackend.mockReset().mockResolvedValue({ state: {} })
  spoken = []
  speech = { speak: vi.fn((utterance: Utterance) => spoken.push(utterance)), cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), getVoices: () => [] }
  vi.stubGlobal('window', Object.assign(new EventTarget(), { speechSynthesis: speech, setTimeout, clearTimeout }))
  vi.stubGlobal('document', { documentElement: { lang: 'zh-CN' } })
  vi.stubGlobal('navigator', { language: 'zh-CN' })
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('reading playback session', () => {
  it('saves progress independently of a reading panel and flushes the final position on stop', async () => {
    const tts = await import('./readingTts')
    tts.playReadingText({ itemId: 7, text: '阅读正文。'.repeat(300), title: '测试文档' })
    spoken[0].onboundary?.({ charIndex: 240 })
    await vi.advanceTimersByTimeAsync(5000)
    expect(runtime.callBackend).toHaveBeenLastCalledWith('save_reading_progress', expect.objectContaining({ itemId: 7, positionOffset: 240 }), expect.objectContaining({ offlineQueueScope: 'dataset-a' }))
    spoken[0].onboundary?.({ charIndex: 280 })
    tts.stopReadingText()
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.callBackend).toHaveBeenLastCalledWith('save_reading_progress', expect.objectContaining({ positionOffset: 280 }), expect.anything())
    expect(tts.readingTtsSnapshot().status).toBe('idle')
  })

  it('aborts pending writes and stops speech when the login or dataset changes', async () => {
    const tts = await import('./readingTts')
    tts.playReadingText({ itemId: 7, text: '阅读正文。'.repeat(300) })
    spoken[0].onboundary?.({ charIndex: 120 })
    runtime.scope = 'dataset-b'
    window.dispatchEvent(new Event('scope-changed'))
    await vi.advanceTimersByTimeAsync(6000)
    expect(tts.readingTtsSnapshot()).toMatchObject({ status: 'idle', itemId: null, title: '' })
    expect(runtime.callBackend).not.toHaveBeenCalled()
    spoken[0].onend?.()
    expect(spoken).toHaveLength(1)
  })

  it('cancels an in-flight save on identity change and never sends its pending successor', async () => {
    runtime.callBackend.mockImplementation(() => new Promise(() => undefined))
    const tts = await import('./readingTts')
    tts.playReadingText({ itemId: 8, text: '阅读正文。'.repeat(300) })
    spoken[0].onboundary?.({ charIndex: 120 })
    await vi.advanceTimersByTimeAsync(5000)
    const request = runtime.callBackend.mock.calls[0][2]
    spoken[0].onboundary?.({ charIndex: 180 })
    runtime.scope = 'dataset-b'
    window.dispatchEvent(new Event('scope-changed'))
    expect(request.signal.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(6000)
    expect(runtime.callBackend).toHaveBeenCalledTimes(1)
  })

  it('serializes restarted sessions for the same item and discards the old pending position', async () => {
    let resolveFirst!: (value: unknown) => void
    runtime.callBackend.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
    const tts = await import('./readingTts')
    tts.playReadingText({ itemId: 9, text: '阅读正文。'.repeat(300) })
    spoken[0].onboundary?.({ charIndex: 100 })
    await vi.advanceTimersByTimeAsync(5000)
    spoken[0].onboundary?.({ charIndex: 160 })
    tts.playReadingText({ itemId: 9, text: '阅读正文。'.repeat(300), startOffset: 600 })
    await vi.advanceTimersByTimeAsync(5000)
    expect(runtime.callBackend).toHaveBeenCalledTimes(1)
    resolveFirst({ state: {} })
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.callBackend.mock.calls.map((call) => call[1].positionOffset)).toEqual([100, 600])
    expect(tts.readingTtsSnapshot()).toMatchObject({ status: 'playing', currentOffset: 600 })
  })

  it('does not overwrite a stopped item with zero when another item starts', async () => {
    let resolveFirst!: (value: unknown) => void
    runtime.callBackend.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
    const tts = await import('./readingTts')
    tts.playReadingText({ itemId: 11, text: '阅读正文。'.repeat(300) })
    spoken[0].onboundary?.({ charIndex: 240 })
    tts.stopReadingText()
    await vi.advanceTimersByTimeAsync(0)
    tts.playReadingText({ itemId: 12, text: '另一篇正文。'.repeat(300) })
    resolveFirst({ state: {} })
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.callBackend.mock.calls.filter((call) => call[1].itemId === 11).map((call) => call[1].positionOffset)).toEqual([240])
  })

  it('retains the natural ending position until a new reader or identity takes over', async () => {
    const tts = await import('./readingTts')
    tts.playReadingText({ itemId: 7, text: '短文正文', startOffset: 2 })
    spoken[0].onend?.()
    expect(tts.readingTtsSnapshot().status).toBe('idle')
    expect(tts.readingPlaybackPosition(7)).toBe(4)
    tts.releaseStoppedReadingProgress(7)
    expect(tts.readingPlaybackPosition(7)).toBeNull()
    tts.playReadingText({ itemId: 7, text: '另一短文', startOffset: 2 })
    runtime.scope = 'dataset-b'
    window.dispatchEvent(new Event('scope-changed'))
    expect(tts.readingPlaybackPosition(7)).toBeNull()
  })

  it('retries the exact stopped position and discards obsolete retries after manual reading takes over', async () => {
    runtime.callBackend.mockRejectedValueOnce(new Error('offline'))
    const tts = await import('./readingTts')
    tts.playReadingText({ itemId: 7, text: '阅读正文。'.repeat(300) })
    spoken[0].onboundary?.({ charIndex: 240 })
    tts.stopReadingText()
    await vi.advanceTimersByTimeAsync(0)
    expect(tts.readingTtsSnapshot().progressError).toBe('offline')
    tts.retryReadingProgress()
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.callBackend.mock.calls.map((call) => call[1].positionOffset)).toEqual([240, 240])
    expect(tts.readingTtsSnapshot().progressError).toBe('')
    tts.releaseStoppedReadingProgress(7)
    tts.retryReadingProgress()
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.callBackend).toHaveBeenCalledTimes(2)
  })

  it('still flushes the previous final position when playback moves to a different item', async () => {
    let resolveFirst!: (value: unknown) => void
    runtime.callBackend.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
    const tts = await import('./readingTts')
    tts.playReadingText({ itemId: 7, text: '阅读正文。'.repeat(300) })
    spoken[0].onboundary?.({ charIndex: 100 })
    await vi.advanceTimersByTimeAsync(5000)
    spoken[0].onboundary?.({ charIndex: 140 })
    tts.playReadingText({ itemId: 8, text: '另一篇正文。'.repeat(300) })
    resolveFirst({ state: {} })
    await vi.advanceTimersByTimeAsync(0)
    expect(runtime.callBackend.mock.calls.map((call) => [call[1].itemId, call[1].positionOffset])).toEqual([[7, 100], [7, 140]])
  })

  it('drops unsent speech positions when manual reading takes over an in-flight save', async () => {
    let resolveFirst!: (value: unknown) => void
    runtime.callBackend.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
    const tts = await import('./readingTts')
    const { saveReadingProgress } = await import('./readingProgressWrites')
    tts.playReadingText({ itemId: 7, text: '阅读正文。'.repeat(300) })
    spoken[0].onboundary?.({ charIndex: 100 })
    await vi.advanceTimersByTimeAsync(5000)
    spoken[0].onboundary?.({ charIndex: 140 })
    tts.stopReadingText()
    tts.releaseStoppedReadingProgress(7)
    const manual = saveReadingProgress(7, { progress: 0.2, positionOffset: 300, positionLabel: '正文 20%' }, { scope: 'dataset-a' })
    resolveFirst({ state: {} })
    await vi.advanceTimersByTimeAsync(0)
    await manual
    expect(runtime.callBackend.mock.calls.map((call) => call[1].positionOffset)).toEqual([100, 300])
  })

  it('keeps the active session when the reading view is switched or dismissed', () => {
    const source = readFileSync(new URL('./readingWorkspace.tsx', import.meta.url), 'utf8')
    const cleanup = source.slice(source.indexOf('  useEffect(() => () => {'), source.indexOf('  const activeWorkspace ='))
    expect(cleanup).not.toContain('stopReadingText()')
    const itemEffect = source.slice(source.indexOf('  const loadWorkspace ='), source.indexOf('    const synth = window.speechSynthesis'))
    expect(itemEffect).toContain('backend.getWorkspace(item.id)')
    expect(itemEffect).toContain('void loadWorkspace()')
    expect(itemEffect).not.toContain('stopReadingText()')
  })
})