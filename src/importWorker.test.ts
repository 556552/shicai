import { describe, expect, it } from 'vitest'

type WorkerMessageListener = (event: MessageEvent<unknown>) => void

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('import worker runtime guards', () => {
  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('turns malformed requests into stable worker responses', async () => {
    const globalScope = globalThis as unknown as { self?: unknown }
    const previousSelf = globalScope.self
    const messages: unknown[] = []
    // 中文注释：是什么：listener 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 listener 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    let listener: WorkerMessageListener = () => undefined
    globalScope.self = {
      // 中文注释：是什么：addEventListener 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addEventListener 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      addEventListener(type: string, nextListener: WorkerMessageListener) {
        if (type === 'message') listener = nextListener
      },
      // 中文注释：是什么：postMessage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 postMessage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      postMessage(message: unknown) {
        messages.push(message)
      },
    }

    try {
      await import('./importWorker')
      // 中文注释：是什么：emit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 emit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：waitForMessages 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 waitForMessages 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function waitForMessages(messages: unknown[], count: number) {
  for (let attempt = 0; attempt < 100 && messages.length < count; attempt += 1) {
    // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}
