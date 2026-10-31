import { describe, expect, it, vi } from 'vitest'

type WorkerMessageListener = (event: MessageEvent<unknown>) => void

describe('import worker runtime guards', () => {
  it('turns malformed requests into stable worker responses', async () => {
    vi.resetModules()
    const globalScope = globalThis as unknown as { self?: unknown }
    const previousSelf = globalScope.self
    const messages: unknown[] = []
    let listener: WorkerMessageListener = () => undefined
    globalScope.self = {
      addEventListener(type: string, nextListener: WorkerMessageListener) {
        if (type === 'message') listener = nextListener
      },
      postMessage(message: unknown) {
        messages.push(message)
      },
    }

    try {
      await import('./importWorker')
      const emit = (data: unknown) => {
        if (!listener) throw new Error('worker listener was not registered')
        listener({ data } as MessageEvent<unknown>)
      }
      emit(null)
      emit({ type: 'unknown' })
      emit({ type: 'analyzeDrafts', drafts: [null, { text: Symbol('bad-text'), images: ['bad-file'] }] })
      await waitForMessages(messages, 3)
    } finally {
      if (previousSelf === undefined) {
        delete globalScope.self
      } else {
        globalScope.self = previousSelf
      }
    }

    expect(messages).toEqual([
      { type: 'error', message: '导入 Worker 请求无效' },
      { type: 'error', message: '导入 Worker 请求类型无效' },
      {
        type: 'analyzedDrafts',
        items: [
          expect.objectContaining({ originalSize: 0, imageTypes: [] }),
          expect.objectContaining({ originalSize: 0, imageTypes: [] }),
        ],
      },
    ])
  })

  it('analyzes unlimited smart-slice bands with one image decode', async () => {
    vi.resetModules()
    const globalScope = globalThis as unknown as { self?: unknown }
    const previousSelf = globalScope.self
    const messages: unknown[] = []
    let listener: WorkerMessageListener = () => undefined
    const close = vi.fn()
    const createImageBitmap = vi.fn().mockResolvedValue({ width: 120, height: 240, close })
    class TestOffscreenCanvas {
      width: number
      height: number

      constructor(width: number, height: number) {
        this.width = width
        this.height = height
      }

      getContext() {
        return {
          drawImage: vi.fn(),
          getImageData: () => ({ data: Uint8ClampedArray.from({ length: this.width * this.height * 4 }, (_, index) => index % 4 === 3 ? 255 : 0) }),
        }
      }
    }
    vi.stubGlobal('createImageBitmap', createImageBitmap)
    vi.stubGlobal('OffscreenCanvas', TestOffscreenCanvas)
    globalScope.self = {
      addEventListener(type: string, nextListener: WorkerMessageListener) {
        if (type === 'message') listener = nextListener
      },
      postMessage(message: unknown) {
        messages.push(message)
      },
    }

    try {
      await import('./importWorker')
      const rects = Array.from({ length: 250 }, (_, index) => ({ x: 0, y: index, width: 120, height: 1 }))
      listener({ data: {
        type: 'batchAnalyzeImageRects',
        file: new File(['page'], 'page.webp', { type: 'image/webp' }),
        rects,
        trim: false,
      } } as MessageEvent<unknown>)
      await waitForMessages(messages, 1)
    } finally {
      if (previousSelf === undefined) {
        delete globalScope.self
      } else {
        globalScope.self = previousSelf
      }
      vi.unstubAllGlobals()
    }

    expect(createImageBitmap).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
    expect(messages).toHaveLength(1)
    const message = messages[0] as { analyses: unknown[]; type: string }
    expect(message.type).toBe('batchImageRectAnalysis')
    expect(message.analyses).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceIndex: 0, darkRatio: 1 }),
      expect.objectContaining({ sourceIndex: 249, darkRatio: 1 }),
    ]))
    expect(message.analyses).toHaveLength(250)
  })
})

async function waitForMessages(messages: unknown[], count: number) {
  for (let attempt = 0; attempt < 100 && messages.length < count; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}
