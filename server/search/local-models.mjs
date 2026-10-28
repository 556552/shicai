import { mkdir } from 'node:fs/promises'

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

export async function runLocalModel({ operation, texts, query, config, inputType = 'passage', warmup = false }) {
  if (operation === 'embed') {
    const prefix = inputType === 'query' ? config.embeddingQueryPrefix : config.embeddingDocumentPrefix
    const extractor = await localEmbeddingPipeline(config)
    if (warmup) return null
    const tensor = await extractor(texts.map((text) => `${prefix}${text}`), { pooling: 'mean', normalize: true })
    return { dims: tensor.dims, data: tensor.data }
  }
  const classifier = await localRerankPipeline(config)
  if (warmup) return null
  const inputs = classifier.tokenizer(new Array(texts.length).fill(query), {
    text_pair: texts, padding: true, truncation: true,
  })
  const outputs = await classifier.model(inputs)
  return Array.from(outputs.logits.data, sigmoid)
}