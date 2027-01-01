import { downloadBlob } from '../downloadBlob'
import { useEffect, useRef, useState } from 'react'
import type { DocumentSplitOptions, SmartSeparatorResult } from '../documentImport'
import type { DocumentImportPreset } from '../documentImportPresets'

export type DocumentTargetGroup = {
  id: number
  name: string
  path?: string
  parentGroupId?: number | null
  contentMode?: 'direct' | 'modules' | 'mixed'
  archived?: boolean
}

export type PreviewItemKind = 'text' | 'image' | 'gallery'

export type DocumentPreviewItem = {
  id: string
  order: number
  kind: PreviewItemKind
  title: string
  text: string
  images: File[]
  selected: boolean
  sourceLabel: string
  pageNumber?: number
  targetGroupId?: number
  previewUrl?: string
  previewUrls?: string[]
  sourceMeta?: Record<string, unknown>
}

export type ImportReport = {
  id: string
  fileName: string
  fileSize: number
  targetGroup: string
  totalCount: number
  savedCount: number
  queuedCount?: number
  failedCount: number
  cancelled: boolean
  failedMessage?: string
  createdAt: string
}

export type PreviewFilter = 'all' | 'selected' | 'unselected' | 'text' | 'image' | 'duplicate' | 'warning'

const IMPORT_REPORTS_KEY = 'random-token-studio-import-reports'
// 预览行含目标库菜单，比导入报告行更重；阈值单独配置，不与报告行高合并。
const VIRTUAL_PREVIEW_THRESHOLD = Math.min(
  2000,
  Math.max(40, Number(import.meta.env.VITE_DOCUMENT_PREVIEW_VIRTUAL_THRESHOLD) || 220),
)
const VIRTUAL_PREVIEW_ROW_HEIGHT = 74
const VIRTUAL_PREVIEW_OVERSCAN = 8
// 预览行菜单打开后再搜/分页，避免一次挂上全部素材库 option。
export const PREVIEW_TARGET_GROUP_PAGE_SIZE = Math.min(
  500,
  Math.max(20, Number(import.meta.env.VITE_DOCUMENT_PREVIEW_TARGET_PAGE_SIZE) || 80),
)

export function visiblePreviewTargetGroups(
  groups: DocumentTargetGroup[],
  selectedId: number | '',
  query = '',
  limit = PREVIEW_TARGET_GROUP_PAGE_SIZE,
  pageIndex = 0,
) {
  const keyword = query.trim().toLowerCase()
  const matched = keyword
    ? groups.filter((group) => (group.path ?? group.name).toLowerCase().includes(keyword) || String(group.id) === keyword)
    : groups
  const pageSize = Math.max(1, Math.floor(limit))
  const pageCount = Math.max(1, Math.ceil(matched.length / pageSize))
  const index = Math.max(0, Math.min(pageCount - 1, pageIndex))
  const page = matched.slice(index * pageSize, (index + 1) * pageSize)
  if (typeof selectedId === 'number') {
    const selected = groups.find((group) => group.id === selectedId)
    if (selected && !page.some((group) => group.id === selected.id)) page.unshift(selected)
  }
  return { groups: page, truncated: pageCount > 1, total: matched.length, index, pageCount }
}

export function yieldToBrowser() {
  return new Promise<void>((resolve) => window.setTimeout(resolve, 0))
}

export function clampPage(value: number, pageCount: number) {
  return Math.min(pageCount, Math.max(1, Math.round(value || 1)))
}

export function normalizePageRange(start: number, end: number, pageCount: number) {
  const from = clampPage(Math.min(start, end), pageCount)
  const to = clampPage(Math.max(start, end), pageCount)
  return { from, to }
}

export function pageNumberRange(fromPage: number, toPage: number) {
  const from = Math.min(fromPage, toPage)
  const to = Math.max(fromPage, toPage)
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)
}

export function clampNumber(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function formatTextStats(text: string) {
  const normalized = text.replace(/\r\n|\r/g, '\n').trim()
  const lineCount = normalized ? normalized.split('\n').length : 0
  return `${lineCount} 行 / ${normalized.length} 字符`
}

export function smartConfidenceLabel(confidence: 'high' | 'medium' | 'low') {
  if (confidence === 'high') return '高'
  if (confidence === 'medium') return '中'
  return '低'
}

export function smartImportStatus(blockCount: number, result: SmartSeparatorResult) {
  return `已智能分隔为 ${blockCount} 块，置信度 ${smartConfidenceLabel(result.confidence)}${result.warning ? `；${result.warning}` : ''}`
}

export function smartSplitSignature(text: string, options: DocumentSplitOptions) {
  if (options.mode !== 'smart') return ''
  return JSON.stringify([
    text.length,
    text.slice(0, 80),
    text.slice(-80),
    options.separator,
    options.minChars,
    options.maxChars,
    options.smartMode ?? '',
    options.sourceType ?? '',
  ])
}

export function estimateImportItems(items: DocumentPreviewItem[]) {
  const imageBytes = items.reduce(
    (sum, item) => sum + item.images.reduce((total, file) => total + file.size, 0),
    0,
  )
  const imageCount = items.reduce((sum, item) => sum + item.images.length, 0)
  const imageItemCount = items.filter((item) => item.images.length).length
  const textCount = items.length - imageItemCount
  const encoder = new TextEncoder()
  // 分项编码避免先构造一份与全部正文等大的拼接字符串。
  const textBytes = items.reduce((sum, item) => sum + encoder.encode(`${item.title}\n${item.text}\n${item.sourceLabel}\n`).byteLength, 0)
  // 图片会以 multipart/base64 等形式传输，文本则按 UTF-8 加上每条记录的少量结构开销估算。
  const estimatedRequestBytes = Math.round(imageBytes * 1.35) + textBytes + items.length * 256
  const estimatedBatches = Math.max(1, Math.ceil(estimatedRequestBytes / (48 * 1024 * 1024)))
  return { imageBytes, imageCount, imageItemCount, textBytes, textCount, estimatedRequestBytes, estimatedBatches }
}

export function duplicatePreviewKeys(items: DocumentPreviewItem[]) {
  const counts = new Map<string, number>()
  for (const item of items) {
    const key = previewDuplicateKey(item)
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key))
}

export function previewDuplicateKey(item: DocumentPreviewItem) {
  if (item.text.trim()) return compactNormalizedTextKey(item.text)
  if (item.images.length) return `image:${item.images.map(
    (file) => `${file.type}:${file.size}`).join('|')}`
  return ''
}

function compactNormalizedTextKey(value: string) {
  let firstHash = 0x811c9dc5
  let secondHash = 0x9e3779b9
  let normalizedLength = 0
  let pendingSpace = false
  for (const character of value.trim().toLowerCase()) {
    if (/\s/u.test(character)) {
      pendingSpace = normalizedLength > 0
      continue
    }
    if (pendingSpace) {
      firstHash = Math.imul(firstHash ^ 32, 0x01000193)
      secondHash = Math.imul(secondHash ^ 32, 0x85ebca6b)
      normalizedLength += 1
      pendingSpace = false
    }
    const point = character.codePointAt(0) ?? 0
    firstHash = Math.imul(firstHash ^ point, 0x01000193)
    secondHash = Math.imul(secondHash ^ point, 0x85ebca6b)
    normalizedLength += 1
  }
  return `text:${normalizedLength}:${(firstHash >>> 0).toString(36)}:${(secondHash >>> 0).toString(36)}`
}

type PreviewMetrics = {
  title: string
  text: string
  sourceLabel: string
  images: File[]
  duplicateKey: string
  textStats?: string
  imageBytes: number
  imageCount: number
  textBytes: number
}

/** 正文不变时复用哈希与 UTF-8 成本；只保留当前预览，删除/切换文件后释放引用。 */
export class DocumentPreviewMetricsCache {
  private records = new Map<string, PreviewMetrics>()

  // 只为进入虚拟窗口的正文统计行数，正文变化时随指标记录一起失效。
  textStats(item: DocumentPreviewItem) {
    const metrics = this.records.get(item.id)
    if (!metrics || metrics.text !== item.text) return formatTextStats(item.text)
    return metrics.textStats ??= formatTextStats(item.text)
  }

  summarize(items: DocumentPreviewItem[]) {
    const currentIds = new Set<string>()
    const keysById = new Map<string, string>()
    const counts = new Map<string, number>()
    let imageBytes = 0
    let totalImageBytes = 0
    let imageCount = 0
    let imageItemCount = 0
    let textBytes = 0
    let selectedCount = 0
    for (const item of items) {
      currentIds.add(item.id)
      let metrics = this.records.get(item.id)
      if (!metrics || metrics.title !== item.title || metrics.text !== item.text
        || metrics.sourceLabel !== item.sourceLabel || metrics.images !== item.images) {
        const estimate = estimateImportItems([item])
        metrics = {
          title: item.title, text: item.text, sourceLabel: item.sourceLabel, images: item.images,
          duplicateKey: previewDuplicateKey(item), imageBytes: estimate.imageBytes,
          imageCount: estimate.imageCount, textBytes: estimate.textBytes,
        }
        this.records.set(item.id, metrics)
      }
      keysById.set(item.id, metrics.duplicateKey)
      totalImageBytes += metrics.imageBytes
      if (metrics.duplicateKey) counts.set(metrics.duplicateKey, (counts.get(metrics.duplicateKey) ?? 0) + 1)
      if (!item.selected) continue
      selectedCount += 1
      imageBytes += metrics.imageBytes
      imageCount += metrics.imageCount
      imageItemCount += metrics.imageCount > 0 ? 1 : 0
      textBytes += metrics.textBytes
    }
    for (const id of this.records.keys()) if (!currentIds.has(id)) this.records.delete(id)
    const estimatedRequestBytes = Math.round(imageBytes * 1.35) + textBytes + selectedCount * 256
    return {
      keysById, totalImageBytes,
      duplicateKeys: new Set([...counts].filter(([, count]) => count > 1).map(([key]) => key)),
      estimate: {
        imageBytes, imageCount, imageItemCount, textBytes, textCount: selectedCount - imageItemCount,
        estimatedRequestBytes, estimatedBatches: Math.max(1, Math.ceil(estimatedRequestBytes / (48 * 1024 * 1024))),
      },
    }
  }
}

export function matchesPreviewFilter(
  item: DocumentPreviewItem,
  filter: PreviewFilter,
  keyword: string,
  duplicateKeys: Set<string>,
  duplicateKey?: string,
) {
  const normalizedKeyword = keyword.trim().toLowerCase()
  if (normalizedKeyword) {
    const haystack = `${item.title}\n${item.text}\n${item.sourceLabel}`.toLowerCase()
    if (!haystack.includes(normalizedKeyword)) return false
  }
  if (filter === 'selected') return item.selected
  if (filter === 'unselected') return !item.selected
  if (filter === 'text') return item.kind === 'text'
  if (filter === 'image') return item.images.length > 0
  if (filter === 'duplicate') return duplicateKeys.has(duplicateKey ?? previewDuplicateKey(item))
  if (filter === 'warning') {
    return item.images.some((file) => file.size > 2 * 1024 * 1024) || item.text.length > 4000
  }
  return true
}

export function useVirtualPreviewWindow(total: number) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [range, setRange] = useState({ start: 0, end: total, before: 0, after: 0 })
  const enabled = total > VIRTUAL_PREVIEW_THRESHOLD

  useEffect(() => {
    const container = containerRef.current
    if (!container || !enabled) {
      setRange({ start: 0, end: total, before: 0, after: 0 })
      return
    }
    let frame = 0
    const update = () => {
      frame = 0
      const visible = Math.ceil(container.clientHeight / VIRTUAL_PREVIEW_ROW_HEIGHT) + VIRTUAL_PREVIEW_OVERSCAN * 2
      const start = Math.min(
        Math.max(0, Math.floor(container.scrollTop / VIRTUAL_PREVIEW_ROW_HEIGHT) - VIRTUAL_PREVIEW_OVERSCAN),
        Math.max(0, total - visible),
      )
      const end = Math.min(total, start + visible)
      const nextRange = {
        start,
        end,
        before: start * VIRTUAL_PREVIEW_ROW_HEIGHT,
        after: Math.max(0, (total - end) * VIRTUAL_PREVIEW_ROW_HEIGHT),
      }
      setRange((current) =>
        current.start === nextRange.start &&
        current.end === nextRange.end &&
        current.before === nextRange.before &&
        current.after === nextRange.after
          ? current
          : nextRange,
      )
    }
    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    scheduleUpdate()
    container.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      container.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [enabled, total])

  return { enabled, containerRef, ...range }
}

export function renderImportTitle(template: string, sourceFileName: string, pageNumber: number, type: string, index: number) {
  const baseName = sourceFileName.replace(/\.[^.]+$/, '') || '导入文档'
  const value = (template.trim() || '{文件名}-第{页码}页-{类型}{序号}')
    .replaceAll('{文件名}', baseName)
    .replaceAll('{页码}', String(pageNumber))
    .replaceAll('{类型}', type)
    .replaceAll('{序号}', String(index))
    .replaceAll('{index}', String(index))
  return value.slice(0, 180)
}

export function nextOrderPreviewNumber(currentLength: number) {
  return currentLength + 1
}

export function isSmallScreen() {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 780px)').matches
}

export function imageItemStats(item: DocumentPreviewItem) {
  const textStats = item.text.trim() ? ` · ${formatTextStats(item.text)}` : ''
  return `${item.images.length} 张图片${textStats}`
}

export function isSupportedImageImport(fileName: string, mimeType: string) {
  return isImageMimeType(mimeType) || /\.(?:png|jpe?g|webp)$/i.test(fileName)
}

export function isPdfImportFile(file: Pick<File, 'name' | 'type'>) {
  return /\.pdf$/i.test(file.name) || file.type === 'application/pdf'
}

export function normalizedImageMimeType(fileName: string, mimeType: string) {
  if (isImageMimeType(mimeType)) return mimeType
  if (/\.png$/i.test(fileName)) return 'image/png'
  if (/\.webp$/i.test(fileName)) return 'image/webp'
  return 'image/jpeg'
}

function isImageMimeType(value: string) {
  return value === 'image/png' || value === 'image/jpeg' || value === 'image/webp'
}

export function resolveTargetGroupId(
  value: number | '',
  selectedGroupId: number | null,
  groups: DocumentTargetGroup[],
) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return selectedGroupId ?? groups[0]?.id ?? null
}

export function selectNumberValue(value: string): number | '' {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : ''
}

export function numberOrEmpty(value: number | '') {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function safeBaseName(fileName: string) {
  return safeFileName((fileName || 'document').replace(/\.[^.]+$/, ''))
}

export function safeFileName(value: string) {
  return value
    .trim()
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || 'slice'
}

export function withImageExtension(fileName: string, mimeType: string) {
  const extension = mimeType === 'image/png' ? '.png' : mimeType === 'image/jpeg' ? '.jpg' : '.webp'
  return `${fileName.replace(/\.[^.]+$/, '')}${extension}`
}

export function sourceTags(item: DocumentPreviewItem) {
  const tags = item.kind === 'text' ? ['来源_文档'] : item.pageNumber ? ['来源_pdf'] : ['来源_图片']
  const sourceType = typeof item.sourceMeta?.sourceType === 'string' ? item.sourceMeta.sourceType : ''
  if (sourceType === 'url' || sourceType === 'html') tags.push('来源_网页')
  if (sourceType === 'code-repository') tags.push('来源_代码仓库')
  if (sourceType === 'docx') tags.push('来源_docx')
  if (sourceType === 'epub') tags.push('来源_epub')
  if (sourceType === 'pdf-text' || sourceType === 'pdf-ocr') tags.push('来源_pdf')
  if (item.images.length > 1) tags.push('多图素材')
  if (item.pageNumber) tags.push(`第${item.pageNumber}页`)
  return [...new Set(tags)]
}

export function itemImageSources(item: DocumentPreviewItem): Record<string, unknown>[] {
  const sourceMeta = item.sourceMeta ?? {}
  const sources = Array.isArray(sourceMeta.sources)
    ? sourceMeta.sources.filter((source): source is Record<string, unknown> => Boolean(source) && typeof source === 'object')
    : []
  if (sources.length) {
    return item.images.map((_, index) => ({
      ...sources[Math.min(index, sources.length - 1)],
      imageIndex: index,
    }))
  }
  return item.images.map((_, index) => ({
    ...sourceMeta,
    sourceLabel: item.sourceLabel,
    pageNumber: item.pageNumber ?? null,
    imageIndex: index,
  }))
}

export function itemPreviewUrls(item: DocumentPreviewItem) {
  if (item.previewUrls?.length) return item.previewUrls
  return item.previewUrl ? [item.previewUrl] : []
}

export function gallerySourceMeta(sources: Record<string, unknown>[], sourceLabel: string) {
  const normalizedSources: Record<string, unknown>[] = sources.map((source, index) => ({
    ...source,
    imageIndex: index,
  }))
  const fileNames = uniqueSourceLabels(normalizedSources.map((source) => sourceMetadataText(source['fileName'])).filter(Boolean))
  return {
    sourceType: 'pdf-gallery',
    sourceLabel,
    fileNames,
    imageCount: normalizedSources.length,
    sources: normalizedSources,
  }
}

export function uniqueSourceLabels(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

export function sourceMetadataText(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : ''
}

export function summarizeSelectedTargets(
  items: DocumentPreviewItem[],
  groupNames: Map<number, string>,
  fallbackGroupId: number | null,
) {
  const counts = new Map<string, number>()
  items.forEach((item) => {
    const targetGroupId = item.targetGroupId ?? fallbackGroupId
    const targetName = targetGroupId ? groupNames.get(targetGroupId) ?? `素材库 ${targetGroupId}` : '未指定素材库'
    counts.set(targetName, (counts.get(targetName) ?? 0) + 1)
  })
  const parts = [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 2)
    .map(([name, count]) => `${name} ${count} 块`)
  return counts.size > 2 ? `${parts.join('，')}，另 ${counts.size - 2} 个素材库` : parts.join('，')
}

export function withSourceTags(title: string, tags: string[]) {
  const suffix = tags.map((tag) => `#${tag}`).join(' ')
  return suffix ? `${title} ${suffix}`.trim() : title
}

export function selectedPresetName(presets: DocumentImportPreset[], presetId: string) {
  return presets.find((preset) => preset.id === presetId)?.name ?? ''
}

function writeLocalStorageItem(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch { // 辅助偏好存储失败不应阻断当前导入流程。
  }
}

export function writeImportReport(report: ImportReport) {
  try {
    const current: unknown = JSON.parse(window.localStorage.getItem(IMPORT_REPORTS_KEY) ?? '[]')
    const reports = Array.isArray(current) ? current as unknown[] : []
    writeLocalStorageItem(IMPORT_REPORTS_KEY, JSON.stringify([report, ...reports].slice(0, 80)))
  } catch {
    writeLocalStorageItem(IMPORT_REPORTS_KEY, JSON.stringify([report]))
  }
}

export function downloadJson(value: unknown, fileName: string) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' })
  downloadBlob(blob, fileName.replace(/(?:\.[^.]+)?$/, '.json'))
}

export function padNumber(value: number) {
  return String(value).padStart(3, '0')
}

export function randomId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
