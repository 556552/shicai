import { describe, expect, it } from 'vitest'
import {
  assessPdfTextLayer,
  createDocumentOcrJobPlan,
  documentOcrQualitySummaryText,
  documentOcrSourceMeta,
  isDocumentOcrReviewNeeded,
  normalizeLocalOcrEndpoint,
  normalizeOcrProviderConfigs,
  selectOcrProvider,
  summarizeDocumentOcrQuality,
} from './documentOcr'

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('document OCR helpers', () => {
  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('normalizes and prioritizes OCR providers', () => {
    const providers = normalizeOcrProviderConfigs([
      { id: 'browser', name: 'Browser', type: 'browser', priority: 10 },
      { id: 'paddle', name: 'PaddleOCR', type: 'local-command', priority: 100 },
      { id: 'legacy-http', name: 'LAN HTTP', type: 'http', priority: 80, endpoint: 'http://127.0.0.1:8866/ocr' },
    ])

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(providers.map((provider) => provider.id)).toEqual(['paddle', 'legacy-http', 'browser'])
    expect(providers[1]).toMatchObject({ type: 'lan-http', endpoint: 'http://127.0.0.1:8866/ocr' })
    expect(selectOcrProvider(providers)?.id).toBe('paddle')
    expect(normalizeOcrProviderConfigs(null as never)[0].id).toBe('local-runtime')
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(normalizeOcrProviderConfigs([null, 'bad'] as never).map((provider) => provider.id)).toEqual([
      'ocr-provider-1',
      'ocr-provider-2',
    ])
    const dirty = normalizeOcrProviderConfigs([{
      id: 'dirty',
      type: 'http',
      endpoint: 'http://127.0.0.1:8866/ocr',
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      priority: { valueOf: () => { throw new Error('bad priority') } },
      minConfidence: '0.82',
      timeoutMs: Number.POSITIVE_INFINITY,
      maxRetries: '4',
    } as never])[0]

    expect(dirty).toMatchObject({
      id: 'dirty',
      priority: 0,
      minConfidence: 0.82,
      timeoutMs: 45_000,
      maxRetries: 4,
    })
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('only accepts localhost or LAN OCR endpoints', () => {
    expect(normalizeLocalOcrEndpoint('http://localhost:8866/ocr')).toBe('http://localhost:8866/ocr')
    expect(normalizeLocalOcrEndpoint('http://192.168.1.8:8866/ocr')).toBe('http://192.168.1.8:8866/ocr')
    expect(normalizeLocalOcrEndpoint('https://203.0.113.10/ocr')).toBe('')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('classifies scanned and mixed PDFs from text layer coverage', () => {
    expect(assessPdfTextLayer({ pageCount: 10, extractedTextPages: 0, textLength: 0 })).toMatchObject({
      classification: 'scanned',
      shouldAutoOcr: true,
    })
    expect(assessPdfTextLayer({ pageCount: 10, extractedTextPages: 3, textLength: 260 })).toMatchObject({
      classification: 'mixed',
      shouldAutoOcr: true,
    })
    expect(assessPdfTextLayer({ pageCount: 3, extractedTextPages: 3, textLength: 1200 })).toMatchObject({
      classification: 'text-layer',
      shouldAutoOcr: false,
    })
    expect(assessPdfTextLayer({
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      pageCount: { valueOf: () => { throw new Error('bad page count') } },
      extractedTextPages: '1',
      textLength: '120',
      minTextCharsPerPage: Number.NaN,
    } as never)).toMatchObject({
      classification: 'text-layer',
      shouldAutoOcr: false,
    })
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('requires review for failed and low-confidence OCR but not manual review', () => {
    expect(isDocumentOcrReviewNeeded({ ocrStatus: 'failed' })).toBe(true)
    expect(isDocumentOcrReviewNeeded({ ocrStatus: 'recognized', ocrConfidence: 0.4 })).toBe(true)
    expect(isDocumentOcrReviewNeeded({
      ocrStatus: 'recognized',
      ocrConfidence: 0.4,
      ocrEngine: 'manual-review',
      ocrMessage: '已人工确认',
    })).toBe(false)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('summarizes OCR quality and source metadata', () => {
    const items = [
      { ocrStatus: 'recognized', ocrConfidence: 0.91, ocrEngine: 'local-http-ocr' },
      { ocrStatus: 'recognized', ocrConfidence: 0.5, ocrEngine: 'local-http-ocr' },
      { ocrStatus: 'unsupported', ocrEngine: 'unavailable' },
      { ocrStatus: 'recognized', ocrEngine: 'manual-review', ocrMessage: '已人工确认' },
    ]
    const summary = summarizeDocumentOcrQuality(items)

    expect(summary).toMatchObject({
      ocrItems: 4,
      recognized: 3,
      lowConfidence: 1,
      unsupported: 1,
      reviewed: 1,
      needsReview: 2,
      recommendation: 'configure-provider',
    })
    expect(documentOcrQualitySummaryText(summary)).toContain('待校对 2')
    expect(documentOcrSourceMeta({ ...items[1], text: '识别文本', images: [{}], pageNumber: 2 })).toMatchObject({
      ocr: {
        status: 'recognized',
        confidence: 0.5,
        needsReview: true,
        localOnly: true,
        providerType: 'lan-http',
        textLength: 4,
        imageCount: 1,
        pageNumber: 2,
      },
    })
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('builds a serializable local OCR job plan for the import queue', () => {
    const plan = createDocumentOcrJobPlan(
      [
        { clientItemId: 'item-1', images: [{}], pageNumber: 1 },
        {
          clientItemId: 'item-2',
          images: [{}],
          sourceMeta: {
            ocr: {
              status: 'recognized',
              confidence: 0.42,
              engine: 'local-http-ocr',
              message: '低置信度',
              pageNumber: 2,
            },
          },
        },
        { clientItemId: 'item-3', text: '纯文本' },
      ],
      [{ id: 'lan-http', type: 'lan-http', endpoint: 'http://127.0.0.1:8866/ocr', priority: 10, maxRetries: 3 }],
      { jobId: 'ocr-job', createdAt: '2026-06-25T00:00:00.000Z' },
    )

    expect(plan).toMatchObject({
      jobId: 'ocr-job',
      localOnly: true,
      providerId: 'lan-http',
      providerType: 'lan-http',
      totalTasks: 2,
      reviewTasks: 1,
      retryableTasks: 1,
    })
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(plan.tasks.map((task) => task.status)).toEqual(['pending', 'low_confidence'])
    expect(JSON.parse(JSON.stringify(plan))).toMatchObject({ totalTasks: 2 })
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps unsafe runtime OCR inputs from crashing public helpers', () => {
    const throwingValue = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('bad ocr text')
      },
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      valueOf() {
        throw new Error('bad ocr number')
      },
    }
    const providers = normalizeOcrProviderConfigs([{
      id: throwingValue,
      name: throwingValue,
      type: 'http',
      endpoint: 'http://127.0.0.1:8866/ocr',
      languages: [throwingValue, 'en'],
      priority: Symbol('bad-priority'),
    } as never])
    const summary = summarizeDocumentOcrQuality([
      null,
      {
        ocrStatus: 'recognized',
        ocrConfidence: 0.4,
        ocrEngine: throwingValue,
        ocrMessage: throwingValue,
      },
    ] as never, throwingValue as never)
    const plan = createDocumentOcrJobPlan([
      null,
      { sourceMeta: Symbol('bad-source-meta') },
      { sourceMeta: { ocr: { imageCount: Symbol('bad-image-count') } } },
      { clientItemId: throwingValue, sourceMeta: { ocr: { imageCount: '1', pageNumber: throwingValue } } },
    ] as never, providers, { jobId: throwingValue, createdAt: throwingValue } as never)

    expect(providers[0]).toMatchObject({
      id: 'ocr-provider-1',
      name: 'OCR Provider 1',
      languages: ['en'],
      priority: 0,
    })
    expect(assessPdfTextLayer(null as never)).toMatchObject({ classification: 'scanned' })
    expect(summary).toMatchObject({ totalItems: 2, ocrItems: 1, needsReview: 1 })
    expect(documentOcrSourceMeta({ ocrStatus: 'recognized', text: throwingValue } as never)).toMatchObject({
      ocr: { textLength: 0 },
    })
    expect(plan.jobId).toMatch(/^ocr-/)
    expect(plan.totalTasks).toBe(1)
    expect(plan.tasks[0]).toMatchObject({ clientItemId: '', pageNumber: null })
  })
})
