export type DocumentOcrStatus = 'pending' | 'recognized' | 'failed' | 'unsupported' | 'reviewed'
export type DocumentOcrConfidenceSource = 'engine' | 'estimated' | 'unknown'
export type DocumentOcrProviderType = 'browser' | 'runtime' | 'lan-http' | 'local-command' | 'manual'
export type DocumentOcrTaskStatus = DocumentOcrStatus | 'queued' | 'running' | 'low_confidence' | 'skipped'

export type DocumentOcrProviderConfig = {
  id: string
  name: string
  type: DocumentOcrProviderType
  enabled: boolean
  priority: number
  languages: string[]
  minConfidence: number
  timeoutMs: number
  maxRetries: number
  endpoint?: string
}

export type DocumentOcrProviderConfigDraft = Partial<Omit<DocumentOcrProviderConfig, 'type'>> & {
  type?: DocumentOcrProviderType | 'external' | 'http' | 'local' | (string & Record<never, never>)
}

export type DocumentOcrItemLike = {
  id?: string | number
  clientItemId?: string
  text?: string
  images?: unknown[]
  pageNumber?: number
  ocrStatus?: string
  ocrConfidence?: number
  ocrConfidenceSource?: DocumentOcrConfidenceSource
  ocrEngine?: string
  ocrMessage?: string
  sourceMeta?: Record<string, unknown> | null
}

export type DocumentOcrQualitySummary = {
  totalItems: number
  ocrItems: number
  pending: number
  recognized: number
  lowConfidence: number
  failed: number
  unsupported: number
  reviewed: number
  needsReview: number
  averageConfidence: number | null
  providerCounts: Record<string, number>
  recommendation: 'ready' | 'review' | 'retry' | 'configure-provider'
}

export type PdfTextLayerAssessment = {
  classification: 'text-layer' | 'mixed' | 'scanned'
  shouldAutoOcr: boolean
  textCoverage: number
  reason: string
}

export type DocumentOcrJobTask = {
  taskId: string
  clientItemId: string
  pageNumber: number | null
  status: DocumentOcrTaskStatus
  confidence: number | null
  needsReview: boolean
  retryable: boolean
  providerId: string
  providerType: DocumentOcrProviderType
  engine: string
  retryCount: number
  maxRetries: number
  message: string
}

export type DocumentOcrJobPlan = {
  jobId: string
  localOnly: true
  providerId: string
  providerType: DocumentOcrProviderType
  languages: string[]
  minConfidence: number
  timeoutMs: number
  maxRetries: number
  totalTasks: number
  queuedTasks: number
  reviewTasks: number
  retryableTasks: number
  tasks: DocumentOcrJobTask[]
  createdAt: string
}

export const DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE = 0.72
export const DEFAULT_DOCUMENT_OCR_TIMEOUT_MS = 45_000
export const DEFAULT_DOCUMENT_OCR_MAX_RETRIES = 2

export const DEFAULT_DOCUMENT_OCR_PROVIDERS: DocumentOcrProviderConfig[] = [
  {
    id: 'local-runtime',
    name: '本地运行时 OCR Provider',
    type: 'runtime',
    enabled: true,
    priority: 100,
    languages: ['zh-Hans', 'en'],
    minConfidence: DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE,
    timeoutMs: DEFAULT_DOCUMENT_OCR_TIMEOUT_MS,
    maxRetries: DEFAULT_DOCUMENT_OCR_MAX_RETRIES,
  },
  {
    id: 'browser-text-detector',
    name: '浏览器 TextDetector',
    type: 'browser',
    enabled: true,
    priority: 40,
    languages: ['zh-Hans', 'en'],
    minConfidence: DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE,
    timeoutMs: DEFAULT_DOCUMENT_OCR_TIMEOUT_MS,
    maxRetries: 1,
  },
]

export function normalizeOcrProviderConfigs(
  configs: DocumentOcrProviderConfigDraft[] = DEFAULT_DOCUMENT_OCR_PROVIDERS,
) {
  const values = Array.isArray(configs) ? configs : DEFAULT_DOCUMENT_OCR_PROVIDERS
  return values
    .map((config, index): DocumentOcrProviderConfig => {
      const safeConfig: DocumentOcrProviderConfigDraft = isOcrProviderConfigDraft(config) ? config : {}
      const type = normalizeProviderType(safeConfig.type)
      return {
        id: normalizeProviderId(safeConfig.id, index),
        name: (safeText(safeConfig.name) || safeText(safeConfig.id) || `OCR Provider ${index + 1}`).slice(0, 80),
        type,
        enabled: safeConfig.enabled !== false,
        priority: clampInteger(safeNumber(safeConfig.priority) ?? 0, 0, 1000, 0),
        languages: normalizeLanguages(safeConfig.languages),
        minConfidence: clampNumber(safeNumber(safeConfig.minConfidence) ?? DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE, 0, 1),
        timeoutMs: clampInteger(safeNumber(safeConfig.timeoutMs) ?? DEFAULT_DOCUMENT_OCR_TIMEOUT_MS, 1000, 10 * 60_000, DEFAULT_DOCUMENT_OCR_TIMEOUT_MS),
        maxRetries: clampInteger(safeNumber(safeConfig.maxRetries) ?? DEFAULT_DOCUMENT_OCR_MAX_RETRIES, 0, 10, DEFAULT_DOCUMENT_OCR_MAX_RETRIES),
        endpoint: normalizeProviderEndpoint(safeConfig.endpoint, type),
      }
    })
    .sort((left, right) => right.priority - left.priority || left.name.localeCompare(right.name, 'zh-Hans-CN'))
}

export function selectOcrProvider(configs: DocumentOcrProviderConfigDraft[] = DEFAULT_DOCUMENT_OCR_PROVIDERS) {
  return normalizeOcrProviderConfigs(configs).find((provider) => provider.enabled) ?? null
}

export function createDocumentOcrJobPlan(
  items: DocumentOcrItemLike[],
  configs: DocumentOcrProviderConfigDraft[] = DEFAULT_DOCUMENT_OCR_PROVIDERS,
  options: { jobId?: string; createdAt?: string } = {},
): DocumentOcrJobPlan {
  const provider = selectOcrProvider(configs) ?? normalizeOcrProviderConfigs([{ enabled: false, type: 'manual' }])[0]
  const safeItems = Array.isArray(items) ? items : []
  const safeOptions = options && typeof options === 'object' ? options : {}
  const tasks = safeItems
    .map((item, index) => documentOcrTaskForItem(item, index, provider))
    .filter((task): task is DocumentOcrJobTask => Boolean(task))
  return {
    jobId: safeText(safeOptions.jobId) || `ocr-${Math.random().toString(36).slice(2, 10)}`,
    localOnly: true,
    providerId: provider.id,
    providerType: provider.type,
    languages: provider.languages,
    minConfidence: provider.minConfidence,
    timeoutMs: provider.timeoutMs,
    maxRetries: provider.maxRetries,
    totalTasks: tasks.length,
    queuedTasks: tasks.filter((task) => task.status === 'queued' || task.status === 'pending').length,
    reviewTasks: tasks.filter((task) => task.needsReview).length,
    retryableTasks: tasks.filter((task) => task.retryable).length,
    tasks,
    createdAt: safeText(safeOptions.createdAt) || new Date().toISOString(),
  }
}

export function normalizeLocalOcrEndpoint(value: unknown) {
  const endpoint = typeof value === 'string' ? value.trim() : ''
  if (!endpoint) return ''
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (!isLocalOcrHost(url.hostname)) return ''
    return url.toString()
  } catch {
    return ''
  }
}

export function isDocumentOcrReviewNeeded(
  item: DocumentOcrItemLike,
  minConfidence = DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE,
) {
  const safeItem = safeOcrItem(item)
  const threshold = clampNumber(safeNumber(minConfidence) ?? DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE, 0, 1)
  if (!safeItem.ocrStatus) return false
  if (isManualReviewed(safeItem)) return false
  if (safeItem.ocrStatus === 'failed' || safeItem.ocrStatus === 'unsupported') return true
  const confidence = normalizeOcrConfidence(safeItem.ocrConfidence)
  return confidence !== null && confidence < threshold
}

export function summarizeDocumentOcrQuality(
  items: DocumentOcrItemLike[],
  minConfidence = DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE,
): DocumentOcrQualitySummary {
  const safeItems = Array.isArray(items) ? items : []
  const threshold = clampNumber(safeNumber(minConfidence) ?? DEFAULT_DOCUMENT_OCR_MIN_CONFIDENCE, 0, 1)
  const summary: DocumentOcrQualitySummary = {
    totalItems: safeItems.length,
    ocrItems: 0,
    pending: 0,
    recognized: 0,
    lowConfidence: 0,
    failed: 0,
    unsupported: 0,
    reviewed: 0,
    needsReview: 0,
    averageConfidence: null,
    providerCounts: {},
    recommendation: 'ready',
  }
  const confidences: number[] = []
  for (const sourceItem of safeItems) {
    const item = safeOcrItem(sourceItem)
    if (!item.ocrStatus) continue
    summary.ocrItems += 1
    const status = normalizeOcrStatus(item.ocrStatus)
    if (status === 'pending') summary.pending += 1
    if (status === 'recognized' || status === 'reviewed') summary.recognized += 1
    if (status === 'failed') summary.failed += 1
    if (status === 'unsupported') summary.unsupported += 1
    if (isManualReviewed(item)) summary.reviewed += 1
    const confidence = normalizeOcrConfidence(item.ocrConfidence)
    if (confidence !== null) {
      confidences.push(confidence)
      if (confidence < threshold && !isManualReviewed(item)) summary.lowConfidence += 1
    }
    if (isDocumentOcrReviewNeeded(item, threshold)) summary.needsReview += 1
    const engine = safeText(item.ocrEngine).trim() || status
    summary.providerCounts[engine] = (summary.providerCounts[engine] ?? 0) + 1
  }
  summary.averageConfidence = confidences.length
    ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length
    : null
  summary.recommendation = documentOcrRecommendation(summary)
  return summary
}

export function documentOcrQualitySummaryText(summary: DocumentOcrQualitySummary) {
  if (!summary.ocrItems) return '未进入 OCR'
  const parts = [
    `OCR ${summary.recognized}/${summary.ocrItems}`,
    summary.averageConfidence === null ? '' : `平均 ${Math.round(summary.averageConfidence * 100)}%`,
    summary.needsReview ? `待校对 ${summary.needsReview}` : '',
    summary.failed ? `失败 ${summary.failed}` : '',
    summary.unsupported ? `不可用 ${summary.unsupported}` : '',
    summary.reviewed ? `人工确认 ${summary.reviewed}` : '',
  ].filter(Boolean)
  return parts.join(' · ')
}

export function documentOcrSourceMeta(item: DocumentOcrItemLike) {
  const safeItem = safeOcrItem(item)
  if (!safeItem.ocrStatus) return {}
  const confidence = normalizeOcrConfidence(safeItem.ocrConfidence)
  const status = normalizeOcrStatus(safeItem.ocrStatus)
  return {
    ocr: {
      status,
      confidence,
      confidenceSource: safeItem.ocrConfidenceSource ?? 'unknown',
      engine: safeText(safeItem.ocrEngine) || 'unknown',
      message: safeText(safeItem.ocrMessage),
      reviewed: isManualReviewed(safeItem),
      needsReview: isDocumentOcrReviewNeeded(safeItem),
      retryable: status === 'pending' || status === 'failed' || status === 'unsupported',
      localOnly: true,
      providerType: providerTypeFromEngine(safeItem.ocrEngine),
      textLength: safeText(safeItem.text).trim().length,
      imageCount: Array.isArray(safeItem.images) ? safeItem.images.length : 0,
      pageNumber: safeNumber(safeItem.pageNumber) ?? null,
    },
  }
}

export function assessPdfTextLayer(input: {
  pageCount: number
  extractedTextPages: number
  textLength: number
  minTextCharsPerPage?: number
}): PdfTextLayerAssessment {
  const safeInput = input && typeof input === 'object'
    ? input as Partial<Record<'pageCount' | 'extractedTextPages' | 'textLength' | 'minTextCharsPerPage', unknown>>
    : {}
  const pageCount = Math.max(1, Math.round(safeNumber(safeInput.pageCount) ?? 1))
  const extractedTextPages = Math.max(0, Math.min(pageCount, Math.round(safeNumber(safeInput.extractedTextPages) ?? 0)))
  const textLength = Math.max(0, Math.round(safeNumber(safeInput.textLength) ?? 0))
  const minTextCharsPerPage = Math.max(20, Math.round(safeNumber(safeInput.minTextCharsPerPage) ?? 60))
  const textCoverage = extractedTextPages / pageCount
  const expectedTextLength = Math.max(1, pageCount * minTextCharsPerPage)
  if (!extractedTextPages || textLength < Math.min(expectedTextLength, minTextCharsPerPage)) {
    return {
      classification: 'scanned',
      shouldAutoOcr: true,
      textCoverage,
      reason: 'PDF 文本层不足，按扫描件处理',
    }
  }
  if (textCoverage < 0.6 || textLength < expectedTextLength * 0.45) {
    return {
      classification: 'mixed',
      shouldAutoOcr: true,
      textCoverage,
      reason: 'PDF 文本层覆盖不完整，建议对渲染页补充 OCR',
    }
  }
  return {
    classification: 'text-layer',
    shouldAutoOcr: false,
    textCoverage,
    reason: 'PDF 文本层可用，优先使用文本导入',
  }
}

function documentOcrRecommendation(summary: DocumentOcrQualitySummary): DocumentOcrQualitySummary['recommendation'] {
  if (!summary.ocrItems) return 'ready'
  if (summary.unsupported) return 'configure-provider'
  if (summary.failed) return 'retry'
  if (summary.needsReview || summary.pending) return 'review'
  return 'ready'
}

function documentOcrTaskForItem(
  item: DocumentOcrItemLike,
  index: number,
  provider: DocumentOcrProviderConfig,
): DocumentOcrJobTask | null {
  const sourceItem = safeOcrItem(item)
  const itemLike = documentOcrItemLike(sourceItem)
  const sourceOcr = sourceMetaOcr(sourceItem.sourceMeta)
  const sourceImageCount = sourceOcr && typeof sourceOcr === 'object'
    ? safeNumber((sourceOcr as Record<string, unknown>).imageCount) ?? 0
    : 0
  const hasImage = (Array.isArray(sourceItem.images) ? sourceItem.images.length : 0) > 0 || sourceImageCount > 0
  if (!hasImage && !itemLike.ocrStatus) return null
  const status = itemLike.ocrStatus ? normalizeOcrStatus(itemLike.ocrStatus) : 'pending'
  const confidence = normalizeOcrConfidence(itemLike.ocrConfidence)
  const needsReview = isDocumentOcrReviewNeeded(itemLike, provider.minConfidence)
  return {
    taskId: `ocr-task-${normalizeProviderId(sourceItem.clientItemId ?? sourceItem.id ?? index + 1, index)}`,
    clientItemId: safeText(sourceItem.clientItemId ?? sourceItem.id ?? index + 1),
    pageNumber: safeNumber(itemLike.pageNumber) ?? null,
    status: confidence !== null && confidence < provider.minConfidence && status === 'recognized' ? 'low_confidence' : status,
    confidence,
    needsReview,
    retryable: status === 'pending' || status === 'failed' || status === 'unsupported',
    providerId: provider.id,
    providerType: provider.type,
    engine: safeText(itemLike.ocrEngine) || provider.id,
    retryCount: 0,
    maxRetries: provider.maxRetries,
    message: safeText(itemLike.ocrMessage),
  }
}

function documentOcrItemLike(item: DocumentOcrItemLike): DocumentOcrItemLike {
  const safeItem = safeOcrItem(item)
  const ocr = sourceMetaOcr(safeItem.sourceMeta)
  if (!ocr || typeof ocr !== 'object') return safeItem
  const value = ocr as Record<string, unknown>
  return {
    ...safeItem,
    pageNumber: safeNumber(value.pageNumber) ?? safeItem.pageNumber,
    ocrStatus: typeof value.status === 'string' ? value.status : safeItem.ocrStatus,
    ocrConfidence: typeof value.confidence === 'number' ? value.confidence : safeItem.ocrConfidence,
    ocrConfidenceSource: value.confidenceSource === 'engine' || value.confidenceSource === 'estimated' || value.confidenceSource === 'unknown'
      ? value.confidenceSource
      : safeItem.ocrConfidenceSource,
    ocrEngine: typeof value.engine === 'string' ? value.engine : safeItem.ocrEngine,
    ocrMessage: typeof value.message === 'string' ? value.message : safeItem.ocrMessage,
  }
}

function isManualReviewed(item: DocumentOcrItemLike) {
  const engine = safeText(item.ocrEngine)
  const message = safeText(item.ocrMessage)
  return item.ocrStatus === 'reviewed' || engine === 'manual-review' || engine === 'manual-correction' || /人工/.test(message)
}

function normalizeOcrStatus(status: string): DocumentOcrStatus {
  if (status === 'pending' || status === 'recognized' || status === 'failed' || status === 'unsupported' || status === 'reviewed') {
    return status
  }
  return 'pending'
}

function normalizeOcrConfidence(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return clampNumber(value > 1 ? value / 100 : value, 0, 1)
}

function isOcrProviderConfigDraft(value: unknown): value is DocumentOcrProviderConfigDraft {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeProviderId(id: unknown, index: number) {
  return (safeText(id) || `ocr-provider-${index + 1}`).trim().replace(/[^\w-]+/g, '-').slice(0, 80) || `ocr-provider-${index + 1}`
}

function normalizeProviderType(type: unknown): DocumentOcrProviderType {
  if (type === 'external') return 'runtime'
  if (type === 'http') return 'lan-http'
  if (type === 'local') return 'local-command'
  return type === 'browser' || type === 'runtime' || type === 'lan-http' || type === 'local-command' || type === 'manual'
    ? type
    : 'runtime'
}

function normalizeProviderEndpoint(endpoint: unknown, type: DocumentOcrProviderType) {
  if (type !== 'lan-http') return undefined
  const normalized = normalizeLocalOcrEndpoint(endpoint)
  return normalized || undefined
}

function providerTypeFromEngine(engine: string | undefined): DocumentOcrProviderType {
  const value = safeText(engine).toLowerCase()
  if (value.includes('text-detector') || value.includes('browser')) return 'browser'
  if (value.includes('http') || value.includes('lan')) return 'lan-http'
  if (value.includes('manual')) return 'manual'
  return 'runtime'
}

function isLocalOcrHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host === '::1') return true
  if (host.endsWith('.local')) return true
  if (/^127(?:\.\d{1,3}){3}$/.test(host)) return true
  const parts = host.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [first, second] = parts
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168)
}

function normalizeLanguages(languages: unknown) {
  const values = Array.isArray(languages) ? languages : ['zh-Hans', 'en']
  const normalized = values.map((value) => safeText(value).trim()).filter(Boolean)
  return normalized.length ? [...new Set(normalized)] : ['zh-Hans', 'en']
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

function safeOcrItem(item: unknown): DocumentOcrItemLike {
  return item && typeof item === 'object' && !Array.isArray(item) ? item : {}
}

function sourceMetaOcr(sourceMeta: unknown) {
  return sourceMeta && typeof sourceMeta === 'object' && !Array.isArray(sourceMeta)
    ? (sourceMeta as Record<string, unknown>).ocr
    : undefined
}

function clampInteger(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}
