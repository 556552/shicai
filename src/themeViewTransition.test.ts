import { afterEach, expect, it, vi } from 'vitest'
import { startThemeViewTransition } from './modules/useExperiencePreferences'

afterEach(() => vi.unstubAllGlobals())

it('handles a skipped transition while still applying the latest theme', async () => {
  let applied = 0
  let handled = false
  const ready = Promise.reject(new DOMException('Transition skipped', 'AbortError'))
  const catchReady = ready.catch.bind(ready)
  ready.catch = ((handler: Parameters<typeof ready.catch>[0]) => {
    handled = true
    return catchReady(handler)
  }) as typeof ready.catch
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
  vi.stubGlobal('document', { startViewTransition: (update: () => void) => {
    update()
    return { ready, finished: Promise.resolve() }
  } })
  startThemeViewTransition(() => { applied += 1 })
  await Promise.resolve()
  expect(applied).toBe(1)
  expect(handled).toBe(true)
})