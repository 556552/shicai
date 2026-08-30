import { describe, expect, it, vi } from 'vitest'
import { fetchBoundedDynamicImageBlob, readBoundedDynamicImageResponse } from './dynamicImageFetch'

describe('bounded dynamic image fetch', () => {
  it('cancels a response whose declared size exceeds the budget', async () => {
    const cancel = vi.fn()
    const response = new Response(new ReadableStream<Uint8Array>({ cancel }), {
      headers: { 'content-length': '1025', 'content-type': 'image/png' },
    })

    await expect(readBoundedDynamicImageResponse(response, 1024)).rejects.toThrow('不能超过 1024 字节')
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('stops streaming as soon as accumulated bytes exceed the budget', async () => {
    const cancel = vi.fn()
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(700))
        controller.enqueue(new Uint8Array(700))
      },
      cancel,
    }), { headers: { 'content-type': 'image/webp' } })

    await expect(readBoundedDynamicImageResponse(response, 1024)).rejects.toThrow('不能超过 1024 字节')
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('aborts a stalled fetch at the shared request deadline', async () => {
    const fetchImpl = vi.fn((_source: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(init.signal?.reason instanceof Error ? init.signal.reason : new Error('aborted'))
      }, { once: true })
    })) as unknown as typeof fetch

    await expect(fetchBoundedDynamicImageBlob(
      'https://media.example/background.png',
      {},
      fetchImpl,
      { timeoutMs: 5 },
    )).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(fetchImpl).toHaveBeenCalledOnce()
  })
})
