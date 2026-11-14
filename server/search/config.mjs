import path from 'node:path'
import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { dataDir } from '../runtime/config.mjs'
import { normalizedSearchChunkConfig } from './chunking.mjs'

function booleanEnv(name, fallback) {
  const value = `${process.env[name] ?? ''}`.trim().toLowerCase()
  if (!value) return fallback
  return !['0', 'false', 'no', 'off'].includes(value)
}

function integerEnv(name, fallback, minimum, maximum) {
  const value = Math.floor(Number(process.env[name]))
  return Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : fallback
}

function numberEnv(name, fallback, minimum, maximum) {
  const value = Number(process.env[name])
  return Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : fallback
}

function enumEnv(name, values, fallback) {
  const value = `${process.env[name] ?? ''}`.trim().toLowerCase()
  return values.includes(value) ? value : fallback
}

function hostIsPrivateAddress(hostname) {
  const host = `${hostname ?? ''}`.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return true
  const version = isIP(host)
  if (version === 4) {
    const [a, b] = host.split('.').map(Number)
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
  }
  if (version === 6) {
    return host === '::' || host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')
  }
  return false
}

function publicModelMirror(value) {
  const text = `${value ?? ''}`.trim()
  if (!text) return ''
  let url
  try {
    url = new URL(text.includes('://') ? text : `https://${text}`)
  } catch {
    console.warn('[search] 模型镜像地址无效，已忽略')
    return ''
  }
  if (url.protocol !== 'https:' || url.username || url.password || hostIsPrivateAddress(url.hostname)) {
    console.warn('[search] 模型镜像必须是公网 HTTPS 地址，已忽略')
    return ''
  }
  return `${url.origin}/`
}

// 分块偏移与 token 上限修正后，通过现有有界后台队列逐批替换旧投影。
export const SEARCH_DOCUMENT_VERSION = 'search-document-v2'

// 中文注释：模型、候选规模和切分参数统一配置，公共产品不把单一部署或模型写进业务逻辑。
export const SEARCH_CONFIG = Object.freeze({
  enabled: booleanEnv('SEARCH_HYBRID_ENABLED', true),
  embeddingProvider: enumEnv('SEARCH_EMBEDDING_PROVIDER', ['disabled', 'local', 'openai-compatible'], 'local'),
  embeddingModel: `${process.env.SEARCH_EMBEDDING_MODEL ?? 'Xenova/multilingual-e5-small'}`.trim(),
  embeddingDimensions: integerEnv('SEARCH_EMBEDDING_DIMENSIONS', 384, 8, 8192),
  embeddingEndpoint: `${process.env.SEARCH_EMBEDDING_ENDPOINT ?? ''}`.trim(),
  embeddingApiKey: `${process.env.SEARCH_EMBEDDING_API_KEY ?? ''}`.trim(),
  embeddingQueryPrefix: `${process.env.SEARCH_EMBEDDING_QUERY_PREFIX ?? 'query: '}`,
  embeddingDocumentPrefix: `${process.env.SEARCH_EMBEDDING_DOCUMENT_PREFIX ?? 'passage: '}`,
  rerankProvider: enumEnv('SEARCH_RERANK_PROVIDER', ['disabled', 'local', 'http-json'], 'local'),
  rerankModel: `${process.env.SEARCH_RERANK_MODEL ?? 'Xenova/bge-reranker-base'}`.trim(),
  rerankEndpoint: `${process.env.SEARCH_RERANK_ENDPOINT ?? ''}`.trim(),
  rerankApiKey: `${process.env.SEARCH_RERANK_API_KEY ?? ''}`.trim(),
  modelDtype: enumEnv('SEARCH_MODEL_DTYPE', ['fp32', 'fp16', 'q8', 'q4'], 'q8'),
  modelCacheDir: path.resolve(`${process.env.SEARCH_MODEL_CACHE_DIR ?? path.join(dataDir, 'search-models')}`),
  allowModelDownload: booleanEnv('SEARCH_ALLOW_MODEL_DOWNLOAD', process.env.NODE_ENV !== 'production'),
  modelRemoteHost: publicModelMirror(`${process.env.SEARCH_MODEL_REMOTE_HOST || process.env.HF_ENDPOINT || ''}`),
  indexHistory: booleanEnv('SEARCH_INDEX_HISTORY', false),
  indexBatchSize: integerEnv('SEARCH_INDEX_BATCH_SIZE', 8, 1, 100),
  indexWriteBatchMaxBytes: integerEnv('SEARCH_INDEX_WRITE_BATCH_MAX_BYTES', 4 * 1024 * 1024, 64 * 1024, 16 * 1024 * 1024),
  embeddingBatchSize: integerEnv('SEARCH_EMBEDDING_BATCH_SIZE', 12, 1, 64),
  pollMs: integerEnv('SEARCH_INDEX_POLL_MS', 2_000, 500, 60_000),
  reconcileMs: integerEnv('SEARCH_INDEX_RECONCILE_MS', 300_000, 1_000, 3_600_000),
  idleMaxPollMs: integerEnv('SEARCH_INDEX_IDLE_MAX_POLL_MS', 30_000, 500, 300_000),
  targetChunkTokens: integerEnv('SEARCH_CHUNK_TOKENS', 480, 80, 2_048),
  overlapTokens: integerEnv('SEARCH_CHUNK_OVERLAP_TOKENS', 80, 0, 512),
  maximumChunkTokens: integerEnv('SEARCH_CHUNK_MAX_TOKENS', 720, 100, 4_096),
  lexicalCandidates: integerEnv('SEARCH_LEXICAL_CANDIDATES', 48, 8, 200),
  vectorCandidates: integerEnv('SEARCH_VECTOR_CANDIDATES', 48, 8, 200),
  rerankCandidates: integerEnv('SEARCH_RERANK_CANDIDATES', 24, 0, 100),
  maximumExactVectors: integerEnv('SEARCH_MAX_EXACT_VECTORS', 100_000, 1_000, 2_000_000),
  vectorCacheMaxBytes: integerEnv('SEARCH_VECTOR_CACHE_MAX_BYTES', 64 * 1024 * 1024, 8 * 1024 * 1024, 2 * 1024 * 1024 * 1024),
  rrfConstant: numberEnv('SEARCH_RRF_CONSTANT', 60, 1, 1_000),
  lexicalWeight: numberEnv('SEARCH_LEXICAL_WEIGHT', 1, 0, 10),
  vectorWeight: numberEnv('SEARCH_VECTOR_WEIGHT', 1, 0, 10),
  rerankTimeoutMs: integerEnv('SEARCH_RERANK_TIMEOUT_MS', 2_500, 100, 30_000),
  modelMaxPending: integerEnv('SEARCH_MODEL_MAX_PENDING', 8, 1, 100),
  modelRequestTimeoutMs: integerEnv('SEARCH_MODEL_REQUEST_TIMEOUT_MS', 30_000, 1_000, 180_000),
  modelMaxResponseBytes: integerEnv('SEARCH_MODEL_MAX_RESPONSE_BYTES', 2 * 1024 * 1024, 4 * 1024, 16 * 1024 * 1024),
})

export function effectiveExactVectorLimit(config = SEARCH_CONFIG) {
  // 中文注释：除了 Float32 本体，还为 DB Buffer、元数据和行对象预留空间。
  const bytesPerVector = Math.ceil(Math.max(1, Number(config.embeddingDimensions) || 1) * 4 * 2.5 + 512)
  return Math.max(1, Math.min(
    Number(config.maximumExactVectors) || 1_000,
    Math.floor((Number(config.vectorCacheMaxBytes) || 64 * 1024 * 1024) / bytesPerVector),
  ))
}

function searchConfigFingerprint(value) {
  // 固定长度摘要保留完整配置的差异，不截断模型名，也不把端点或凭据暴露到状态接口。
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32)
}

export function searchDocumentVersion(config = SEARCH_CONFIG) {
  return `${SEARCH_DOCUMENT_VERSION}:${searchConfigFingerprint(normalizedSearchChunkConfig(config))}`
}

export function searchModelKey(config = SEARCH_CONFIG) {
  // 仅包含影响文档向量的配置；密钥轮换、查询前缀调整不需要重算已存文档。
  return `search-model-v2:${searchConfigFingerprint([
    config.embeddingProvider, config.embeddingModel, config.embeddingDimensions, config.embeddingDocumentPrefix,
    config.embeddingProvider === 'openai-compatible' ? config.embeddingEndpoint : [config.modelDtype, config.modelRemoteHost],
  ])}`
}

export function normalizedSearchMode(value, config = SEARCH_CONFIG) {
  const mode = `${value ?? 'auto'}`.trim().toLowerCase()
  if (!config.enabled) return 'lexical'
  return ['auto', 'lexical', 'semantic', 'hybrid'].includes(mode) ? mode : 'auto'
}