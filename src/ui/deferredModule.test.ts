import { afterEach, expect, it, vi } from 'vitest'
import { loadDeferredModule } from './deferredModule'

afterEach(() => vi.unstubAllGlobals())

function windowEvents() {
  const target = new EventTarget()
  const remove = vi.spyOn(target, 'removeEventListener')
  vi.stubGlobal('window', target)
  return { target, remove }
}

function preloadError(payload: unknown) {
  return Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload })
}

it('handles every preload event for the rejected import while leaving unrelated errors recoverable', async () => {
  const { target, remove } = windowEvents()
  const error = new Error('module unavailable')
  let rejectLoad: (error: Error) => void = () => undefined
  const loading = loadDeferredModule(() => new Promise<never>((_, reject) => { rejectLoad = reject }))
  const events = [preloadError(error), preloadError(error), preloadError(new Error('other module'))]
  events.forEach((event) => target.dispatchEvent(event))
  rejectLoad(error)
  await expect(loading).rejects.toBe(error)
  expect(events.map((event) => event.defaultPrevented)).toEqual([true, true, false])
  expect(remove).toHaveBeenCalledOnce()
})

it('returns a successful module and releases its listener without suppressing unrelated preload failures', async () => {
  const { target, remove } = windowEvents()
  const event = preloadError(new Error('other import'))
  const module = { ready: true }
  const loading = loadDeferredModule(() => { target.dispatchEvent(event); return Promise.resolve(module) })
  await expect(loading).resolves.toBe(module)
  expect(event.defaultPrevented).toBe(false)
  expect(remove).toHaveBeenCalledOnce()
})

it('also releases the listener when the loader throws synchronously', async () => {
  const { target, remove } = windowEvents()
  const error = new Error('synchronous loader failure')
  const event = preloadError(error)
  await expect(loadDeferredModule(() => { target.dispatchEvent(event); throw error })).rejects.toBe(error)
  expect(event.defaultPrevented).toBe(true)
  expect(remove).toHaveBeenCalledOnce()
})