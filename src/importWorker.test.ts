import { describe, expect, it } from 'vitest'

type WorkerMessageListener = (event: MessageEvent<unknown>) => void

describe('import worker runtime guards', () => {
  it('turns malformed requests into stable worker responses', async () => {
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
})

async function waitForMessages(messages: unknown[], count: number) {
  for (let attempt = 0; attempt < 100 && messages.length < count; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}
