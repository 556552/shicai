import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useFeedbackSystem } from './modules/useFeedbackSystem'

const backend = vi.hoisted(() => ({ clearEvents: vi.fn(() => Promise.resolve({ clearedAt: '2026-09-13T00:00:00.000Z' })) }))
vi.mock('./modules/backendHooks', () => ({ useFeedbackBackend: () => backend }))

describe('feedback storage resilience', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('initializes when the browser denies access to the localStorage property', () => {
    vi.stubGlobal('window', Object.defineProperty({}, 'localStorage', {
      get() { throw new DOMException('Storage disabled', 'SecurityError') },
    }))
    function Probe() {
      const feedback = useFeedbackSystem()
      return createElement('span', null, feedback.events.length)
    }
    expect(() => renderToStaticMarkup(createElement(Probe))).not.toThrow()
  })

  it('reports successful server clearing even when local persistence is full', async () => {
    vi.stubGlobal('window', { localStorage: {
      getItem: () => null,
      setItem() { throw new DOMException('Storage full', 'QuotaExceededError') },
    } })
    let clear: (() => Promise<void>) | undefined
    function Probe() {
      clear = useFeedbackSystem().clear
      return null
    }
    renderToStaticMarkup(createElement(Probe))
    await expect(clear?.()).resolves.toBeUndefined()
    expect(backend.clearEvents).toHaveBeenCalledOnce()
  })
})