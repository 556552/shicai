import { mkdir } from 'node:fs/promises'
import { SEARCH_CONFIG, searchModelKey } from './config.mjs'

const embeddingPipelines = new Map()
const rerankPipelines = new Map()

function sigmoid(value) {
  return 1 / (1 + Math.exp(-Number(value)))
}

async function transformersModule(config) {
  const module = await import('@huggingface/transformers')
  await mkdir(config.modelCacheDir, { recursive: true })
  module.env.cacheDir = config.modelCacheDir
  module.env.allowLocalModels = true
  module.env.allowRemoteModels = Boolean(config.allowModelDownload)
  const remoteHost = `${config.modelRemoteHost ?? ''}`.trim()
  if (remoteHost) {
    module.env.remoteHost = remoteHost.endsWith('/') ? remoteHost : `${remoteHost}/`
  }
  return module
}

async function localEmbeddingPipeline(config) {
  const key = `${config.embeddingModel}:${config.modelDtype}:${config.modelCacheDir}`
  if (!embeddingPipelines.has(key)) {
    const pending = transformersModule(config).then(({ pipeline }) =>
      pipeline('feature-extraction', config.embeddingModel, { dtype: config.modelDtype }))
    embeddingPipelines.set(key, pending)
    pending.catch(() => {
      if (embeddingPipelines.get(key) === pending) embeddingPipelines.delete(key)
    })
  }
  return embeddingPipelines.get(key)
}

async function localRerankPipeline(config) {
  const key = `${config.rerankModel}:${config.modelDtype}:${config.modelCacheDir}`
  if (!rerankPipelines.has(key)) {
    const pending = transformersModule(config).then(({ pipeline }) =>
      pipeline('text-classification', config.rerankModel, { dtype: config.modelDtype }))
    rerankPipelines.set(key, pending)
    pending.catch(() => {
      if (rerankPipelines.get(key) === pending) rerankPipelines.delete(key)
    })
  }
  return rerankPipelines.get(key)
}

async function fetchJson(url, init, timeoutMs, responseMaxBytes = SEARCH_CONFIG.modelMaxResponseBytes) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  try {
    const signal = init.signal ? AbortSignal.any([controller.signal, init.signal]) : controller.signal
    signal.throwIfAborted()
    const response = await fetch(url, { ...init, signal })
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
    clearTimeout(timer)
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
      async embed(texts, { inputType = 'passage' } = {}) {
        const prefix = inputType === 'query' ? config.embeddingQueryPrefix : config.embeddingDocumentPrefix
        const payload = await fetchJson(config.embeddingEndpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(config.embeddingApiKey ? { authorization: `Bearer ${config.embeddingApiKey}` } : {}),
          },
          body: JSON.stringify({ model: config.embeddingModel, input: texts.map((text) => `${prefix}${text}`) }),
        }, config.modelRequestTimeoutMs, config.modelMaxResponseBytes)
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
    async embed(texts, { inputType = 'passage' } = {}) {
      if (!texts.length) return []
      const prefix = inputType === 'query' ? config.embeddingQueryPrefix : config.embeddingDocumentPrefix
      const extractor = await localEmbeddingPipeline(config)
      const tensor = await extractor(texts.map((text) => `${prefix}${text}`), { pooling: 'mean', normalize: true })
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
          signal,
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(config.rerankApiKey ? { authorization: `Bearer ${config.rerankApiKey}` } : {}),
          },
          body: JSON.stringify({ model: config.rerankModel, query, documents, top_n: documents.length }),
        }, config.modelRequestTimeoutMs, config.modelMaxResponseBytes)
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
      signal?.throwIfAborted()
      const classifier = await localRerankPipeline(config)
      signal?.throwIfAborted()
      // 中文注释：Cross-Encoder 必须把查询和候选作为句对编码，不能分别生成向量后再算余弦。
      const inputs = classifier.tokenizer(new Array(documents.length).fill(query), {
        text_pair: documents,
        padding: true,
        truncation: true,
      })
      const outputs = await classifier.model(inputs)
      signal?.throwIfAborted()
      return Array.from(outputs.logits.data, sigmoid)
    },
  }
}

export async function closeSearchModels() {
  const pipelines = [...embeddingPipelines.values(), ...rerankPipelines.values()]
  embeddingPipelines.clear()
  rerankPipelines.clear()
  for (const pending of pipelines) {
    const pipeline = await pending.catch(() => null)
    await pipeline?.dispose?.()
  }
}