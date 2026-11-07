import type { RandomCandidateFilters } from './randomEngine'

export type MaterialItemType = 'text' | 'image' | 'gallery' | 'mixed'

export type MaterialAsset = {
  id: number
  itemId: number
  fileName: string
  mimeType: string
  fileSize: number
  sortOrder: number
  sourceMeta?: Record<string, unknown> | null
  dataUrl: string | null
  url?: string | null
  thumbnailUrl?: string | null
}

export type ResultPoolSnapshotMeta = {
  sampleSize: number
  truncatedCount: number
  totalEffectiveWeight: number
  items: Array<{
    id: number | string
    groupId: number | null
    uniqueKey: string
    baseWeight: number
    effectiveWeight: number
    fairnessMultiplier: number
  }>
}

export type ResultPayloadMeta = {
  algorithm?: string
  generatedAt?: string
  allowRepeat?: boolean
  mixedMode?: boolean
  candidateCount?: number
  uniqueCandidateCount?: number
  sourceGroupCount?: number
  seed?: string
  excludePreviousResult?: boolean
  engine?: 'client' | 'server'
  rng?: 'crypto' | 'seeded'
  weightMode?: string
  fairnessMode?: string
  excludeScope?: string
  filters?: RandomCandidateFilters
  quotas?: Array<{ count: number; filters?: RandomCandidateFilters }>
  poolHash?: string
  poolSnapshot?: ResultPoolSnapshotMeta
  selectionPoolSnapshot?: ResultPoolSnapshotMeta
  diagnostics?: Record<string, number>
}

export type MediaHistoryItem = {
  /** 新快照携带标签；旧历史未保存时仍可从原文显示内嵌标签。 */
  tags?: string[]
  itemId: number
  groupId?: number
  itemType: MaterialItemType
  title: string | null
  text: string
  assetIds: number[]
}

export type MediaHistoryPayload = {
  version: number
  sequence: number[]
  items: Record<string, MediaHistoryItem>
  meta?: ResultPayloadMeta
}

export type ResultDensity = 'comfortable' | 'standard' | 'compact' | 'presentation'

export const RESULT_DENSITY_OPTIONS: Array<{ value: ResultDensity; label: string }> = [
  { value: 'comfortable', label: '舒适' },
  { value: 'standard', label: '标准' },
  { value: 'compact', label: '紧凑' },
  { value: 'presentation', label: '演示' },
]

export function resultDensityLabel(density: ResultDensity) {
  return RESULT_DENSITY_OPTIONS.find((option) => option.value === density)?.label ?? '标准'
}

export type PreviewImage = {
  src: string
  thumbnailSrc?: string
  fileName: string
  fileSize?: number
  caption?: string
  resultIndex?: number
  imageIndex?: number
  imageCount?: number
}

export type ImageViewerState = {
  images: PreviewImage[]
  index: number
}
