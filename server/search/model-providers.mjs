import { SEARCH_CONFIG, searchModelKey } from './config.mjs'
import { createWorkerTaskRunner } from '../utils/worker-task-runner.mjs'
import { createPreparedWorkerQueue } from '../utils/prepared-worker-queue.mjs'

// 查询和后台索引共用有界队列；取消时终止真实推理，避免超时结果背后继续堆积。
const localWorkers = new Map()
let localModelsClosed = false
function localModel(payload, signal) {
  if (localModelsClosed) return Promise.reject(new Error('搜索模型已关闭'))
  const operation = payload.operation
  let run = localWorkers.get(operation)
  if (!run) {
    const options = { label: '搜索模型', maxPending: payload.config.modelMaxPending }
    const worker = createWorkerTaskRunner(new URL('./model-worker.mjs', import.meta.url), {
      ...options, timeoutMs: payload.config.modelRequestTimeoutMs,
    })
    run = createPreparedWorkerQueue(worker, {
      ...options, prepare: ({ operation, config }) => ({ operation, config, warmup: true }),
    })
    localWorkers.set(operation, run)
  }
  return run(payload, { signal })
}

let activeHttpModels = 0
async function fetchJson(url, init, timeoutMs, responseMaxBytes = SEARCH_CONFIG.modelMaxResponseBytes, signal, maxPending = SEARCH_CONFIG.modelMaxPending) {
  signal?.throwIfAborted()
  let parsedEndpoint
  try { parsedEndpoint = new URL(url) } catch { throw new Error('模型服务地址无效') }
  const endpointHost = parsedEndpoint.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (endpointHost === '169.254.169.254' || endpointHost === 'metadata.google.internal' || endpointHost === 'metadata.internal') {
    throw new Error('模型服务地址不能指向云元数据')
  }
  if (activeHttpModels >= maxPending) throw new Error('搜索模型队列已满，请稍后重试')
  activeHttpModels += 1
  const controller = new AbortController()
  const cancel = () => controller.abort(signal.reason)
  if (signal?.aborted) cancel()
  else signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    if (!response.ok) {
      await response.body?.cancel?.().catch(() => undefined)
      throw new Error(`模型服务返回 HTTP ${response.status}`)
    }
    const maxBytes = Number(responseMaxBytes) || 2 * 1024 * 1024
    const reader = response.body?.getReader?.()
    if (!reader) {
      const text = await response.text()
      if (Buffer.byteLength(text) > maxBytes) throw new Error('模型响应超过字节预算')
      return JSON.parse(text)
    }
    const chunks = []
    let received = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
      if (received > maxBytes) {
        await reader.cancel()
        throw new Error('模型响应超过字节预算')
      }
      chunks.push(value)
    }
    const bytes = new Uint8Array(received)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    return JSON.parse(new TextDecoder().decode(bytes))
  } finally {
    activeHttpModels -= 1
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

function normalizedVectors(tensor, expectedCount, expectedDimensions) {
  const dimensions = Number(tensor?.dims?.at(-1) ?? 0)
  const data = tensor?.data
  if (dimensions !== expectedDimensions || !data || data.length !== expectedCount * dimensions) {
    throw new Error('Embedding 模型返回的向量维度无效')
  }
  return Array.from({ length: expectedCount }, (_, index) =>
    validatedVector(data.slice(index * dimensions, (index + 1) * dimensions), dimensions))
}

function validatedVector(value, dimensions) {
  if ((!Array.isArray(value) && !ArrayBuffer.isView(value)) || !dimensions || value.length !== dimensions) {
    throw new Error('Embedding 模型返回的向量维度无效')
  }
  // 中文注释：转换前后都验证，避免 null/字符串被隐式转换，或有限 double 溢出 Float32 后污染索引。
  if (!value.every(Number.isFinite)) throw new Error('Embedding 模型返回的向量数值无效')
  const vector = Float32Array.from(value)
  if (!vector.every(Number.isFinite) || !vector.some((number) => number !== 0)) {
    throw new Error('Embedding 模型返回的向量数值无效')
  }
  return vector
}

export function createEmbeddingProvider(config = SEARCH_CONFIG) {
  const modelKey = searchModelKey(config)
  if (config.embeddingProvider === 'disabled') return null
  if (config.embeddingProvider === 'openai-compatible') {
    if (!config.embeddingEndpoint || !config.embeddingModel) return null
    return {
      modelKey,
      async embed(texts, { inputType = 'passage', signal } = {}) {
        const prefix = inputType === 'query' ? config.embeddingQueryPrefix : config.embeddingDocumentPrefix
        const payload = await fetchJson(config.embeddingEndpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(config.embeddingApiKey ? { authorization: `Bearer ${config.embeddingApiKey}` } : {}),
          },
          body: JSON.stringify({ model: config.embeddingModel, input: texts.map((text) => `${prefix}${text}`) }),
        }, config.modelRequestTimeoutMs, config.modelMaxResponseBytes, signal, config.modelMaxPending)
        const rows = Array.isArray(payload?.data) ? payload.data : []
        if (rows.length !== texts.length) throw new Error('Embedding 服务返回数量不匹配')
        const vectors = new Array(texts.length)
        for (const row of rows) {
          const index = row?.index
          if (!Number.isInteger(index) || index < 0 || index >= vectors.length || vectors[index]) {
            throw new Error('Embedding 服务返回的文档索引无效')
          }
          vectors[index] = validatedVector(row.embedding, config.embeddingDimensions)
        }
        return vectors
      },
    }
  }
  return {
    modelKey,
    async embed(texts, { inputType = 'passage', signal } = {}) {
      if (!texts.length) return []
      const tensor = await localModel({ operation: 'embed', texts, config, inputType }, signal)
      return normalizedVectors(tensor, texts.length, config.embeddingDimensions)
    },
  }
}

export function createRerankProvider(config = SEARCH_CONFIG) {
  if (config.rerankProvider === 'disabled') return null
  if (config.rerankProvider === 'http-json') {
    if (!config.rerankEndpoint) return null
    return {
      async rerank(query, documents, { signal } = {}) {
        const payload = await fetchJson(config.rerankEndpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(config.rerankApiKey ? { authorization: `Bearer ${config.rerankApiKey}` } : {}),
          },
          body: JSON.stringify({ model: config.rerankModel, query, documents, top_n: documents.length }),
        }, config.modelRequestTimeoutMs, config.modelMaxResponseBytes, signal, config.modelMaxPending)
        if (!Array.isArray(payload?.results) || payload.results.length !== documents.length) {
          throw new Error('模型重排返回数量不匹配')
        }
        const scores = new Array(documents.length)
        for (const row of payload.results) {
          const index = row?.index
          const score = row?.relevance_score ?? row?.score
          if (!Number.isInteger(index) || index < 0 || index >= scores.length || scores[index] !== undefined
            || !Number.isFinite(score)) {
            throw new Error('模型重排返回的索引或分值无效')
          }
          scores[index] = score
        }
        return scores
      },
    }
  }
  return {
    async rerank(query, documents, { signal } = {}) {
      if (!documents.length) return []
      return localModel({ operation: 'rerank', texts: documents, query, config }, signal)
    },
  }
}

export async function closeSearchModels() {
  localModelsClosed = true
  for (const run of localWorkers.values()) run.close()
  localWorkers.clear()
}