import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class WorkerDouble {
  static instances: WorkerDouble[] = []
  onmessage: ((event: MessageEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  onerror: (() => void) | null = null
  posts: Array<{ jobId: number; tex: string }> = []
  terminated = false
  constructor() { WorkerDouble.instances.push(this) }
  postMessage(message: { jobId: number; tex: string }) { this.posts.push(message) }
  terminate() { this.terminated = true }
  complete(html = '<span>formula</span>') { this.onmessage?.({ data: { jobId: this.posts.at(-1)!.jobId, html } } as MessageEvent) }
}
const longFormula = 'x+'.repeat(200)

describe('recoverable KaTeX worker', () => {
  beforeEach(() => {
    vi.resetModules(); vi.useFakeTimers(); WorkerDouble.instances = []
    vi.stubGlobal('window', globalThis); vi.stubGlobal('Worker', WorkerDouble)
  })
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals() })

  it('serializes jobs and starts timeout accounting only when a job is dispatched', async () => {
    const { renderKatexSource } = await import('./katexRenderClient')
    const first = renderKatexSource(longFormula, false)
    const second = renderKatexSource(longFormula + 'y', false)
    const worker = WorkerDouble.instances[0]
    expect(worker.posts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(7000)
    worker.complete('first')
    await expect(first).resolves.toBe('first')
    expect(worker.posts).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(2000)
    expect(worker.terminated).toBe(false)
    worker.complete('second')
    await expect(second).resolves.toBe('second')
  })

  it('rejects an unreadable worker response without waiting for timeout', async () => {
    const { renderKatexSource } = await import('./katexRenderClient')
    const result = renderKatexSource(longFormula, false)
    WorkerDouble.instances[0].onmessageerror?.()
    await expect(result).rejects.toThrow('公式渲染失败')
    expect(WorkerDouble.instances[0].terminated).toBe(true)
  })

  it('fails only the timed-out long formula, recreates a worker and keeps queued/later jobs usable', async () => {
    const { renderKatexSource, canUseKatexWorker } = await import('./katexRenderClient')
    const first = renderKatexSource(longFormula, false).catch((error: unknown) => error)
    const second = renderKatexSource(longFormula + 'y', false)
    await vi.advanceTimersByTimeAsync(8000)
    expect(await first).toBeInstanceOf(Error)
    expect(WorkerDouble.instances[0].terminated).toBe(true)
    expect(canUseKatexWorker()).toBe(true)
    const replacement = WorkerDouble.instances[1]
    replacement.complete('second')
    await expect(second).resolves.toBe('second')
    const third = renderKatexSource(longFormula + 'z', false)
    replacement.complete('third')
    await expect(third).resolves.toBe('third')
  })

  it('bounds queued work without synchronously rendering rejected long formulas', async () => {
    const { renderKatexSource } = await import('./katexRenderClient')
    const jobs = Array.from({ length: 129 }, (_, index) => renderKatexSource(longFormula + index, false).catch((error: unknown) => error))
    expect(await jobs.at(-1)).toBeInstanceOf(Error)
    expect(WorkerDouble.instances[0].posts).toHaveLength(1)
    for (let index = 0; index < 128; index += 1) WorkerDouble.instances[0].complete('ok')
    expect((await Promise.all(jobs)).filter((result) => result === 'ok')).toHaveLength(128)
  })

  it('releases cancelled queued and running work without disturbing other formulas', async () => {
    const { renderKatexSource } = await import('./katexRenderClient')
    const active = new AbortController()
    const queued = new AbortController()
    const first = renderKatexSource(longFormula, false, active.signal).catch((error: unknown) => error)
    const second = renderKatexSource(longFormula + 'y', false, queued.signal).catch((error: unknown) => error)
    const third = renderKatexSource(longFormula + 'z', false)
    queued.abort()
    expect(await second).toBeInstanceOf(Error)
    active.abort()
    expect(await first).toBeInstanceOf(Error)
    const replacement = WorkerDouble.instances[1]
    expect(replacement.posts).toHaveLength(1)
    expect(replacement.posts[0].tex).toBe(longFormula + 'z')
    replacement.complete('third')
    await expect(third).resolves.toBe('third')
  })

  it('recovers after a worker error without failing queued formulas', async () => {
    const { renderKatexSource } = await import('./katexRenderClient')
    const first = renderKatexSource(longFormula, false).catch((error: unknown) => error)
    const second = renderKatexSource(longFormula + 'y', false)
    WorkerDouble.instances[0].onerror?.()
    expect(await first).toBeInstanceOf(Error)
    const replacement = WorkerDouble.instances[1]
    expect(WorkerDouble.instances[0].terminated).toBe(true)
    expect(replacement.posts).toHaveLength(1)
    replacement.complete('second')
    await expect(second).resolves.toBe('second')
  })

  it('does not recreate workers during a batched unmount and releases the character budget', async () => {
    const { renderKatexSource } = await import('./katexRenderClient')
    const controllers = Array.from({ length: 3 }, () => new AbortController())
    const jobs = controllers.map((controller, index) => renderKatexSource(longFormula + index, false, controller.signal).catch((error: unknown) => error))
    controllers.forEach((controller) => controller.abort())
    expect((await Promise.all(jobs)).every((result) => result instanceof Error)).toBe(true)
    expect(WorkerDouble.instances).toHaveLength(1)
    // 旧任务的字符额度必须归还，否则下一份刚好达到上限的请求会被错误拒绝。
    const next = renderKatexSource('x'.repeat(1_000_000), false)
    const replacement = WorkerDouble.instances[1]
    expect(replacement).toBeDefined()
    replacement.complete('recovered')
    await expect(next).resolves.toBe('recovered')
  })

  it('retains short-formula fallback without running long formulas on browsers without Worker', async () => {
    vi.stubGlobal('Worker', undefined)
    const { renderKatexSource } = await import('./katexRenderClient')
    await expect(renderKatexSource('x^2', false)).resolves.toContain('katex')
    await expect(renderKatexSource(longFormula, false)).rejects.toThrow()
  })
})