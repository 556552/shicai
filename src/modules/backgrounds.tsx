import type { CSSProperties, ChangeEvent, DragEvent, KeyboardEvent, RefObject } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Eye, ImagePlus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { backendResourceUrl } from '../backend'
import type { AmbientPalette } from './visualIdentity'
import { DEFAULT_AMBIENT_VISUAL } from './visualIdentity'
import { dateStamp, formatFileSize, imageFileExtension } from './appSupport'
import {
  NativeButton,
  NativeMenu,
  NativeTextField
} from '../ui/native'

export type BackgroundMotionPreset = 'still' | 'slow' | 'soft'

type BackgroundAssetStatusFilter = 'all' | 'enabled' | 'disabled'
type BackgroundAssetMotionFilter = 'all' | BackgroundMotionPreset
export type BackgroundAssetSortMode = 'updated_desc' | 'created_desc' | 'weight_desc' | 'weight_asc' | 'title_asc'

export type BackgroundAsset = {
  id: number
  title: string
  fileName: string
  mimeType: string
  fileSize: number
  contentHash: string
  palette: AmbientPalette | null
  tags: string[]
  weight: number
  enabled: boolean
  motionPreset: BackgroundMotionPreset
  url: string
  thumbnailUrl: string
  createdAt: string | null
  updatedAt: string | null
}

export type BackgroundAssetPatch = Partial<Pick<
  BackgroundAsset,
  'title' | 'enabled' | 'weight' | 'motionPreset' | 'palette' | 'tags'
>>

export type BackgroundQueryPayload = {
  searchTerm: string
  statusFilter: BackgroundAssetStatusFilter
  motionFilter: BackgroundAssetMotionFilter
  sortMode: BackgroundAssetSortMode
  limit: number
  offset: number
}

export type BackgroundAssetSummary = {
  total: number
  enabledCount: number
  disabledCount: number
  totalWeight: number
}

export type BackgroundAssetPage = {
  items: BackgroundAsset[]
  total: number
  limit: number
  offset: number
  hasMore: boolean
  summary: BackgroundAssetSummary
}

// Shared background helpers live with the panel to keep the feature surface small.
// eslint-disable-next-line react-refresh/only-export-components
export const DEFAULT_BACKGROUND_ASSET_SUMMARY: BackgroundAssetSummary = {
  total: 0,
  enabledCount: 0,
  disabledCount: 0,
  totalWeight: 0,
}

// 中文注释：是什么：backgroundAssetImageSrc 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundAssetImageSrc 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
// eslint-disable-next-line react-refresh/only-export-components
export function backgroundAssetImageSrc(asset: BackgroundAsset | null | undefined, size: 'full' | 'thumbnail' = 'full') {
  if (!asset) return ''
  return backendResourceUrl(size === 'thumbnail' ? asset.thumbnailUrl || asset.url : asset.url || asset.thumbnailUrl)
}

// 中文注释：是什么：backgroundPaletteStyle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundPaletteStyle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
// eslint-disable-next-line react-refresh/only-export-components
export function backgroundPaletteStyle(palette: AmbientPalette | null | undefined): CSSProperties {
  const resolved = palette ?? DEFAULT_AMBIENT_VISUAL.palette
  return {
    '--background-primary': resolved.primary,
    '--background-secondary': resolved.secondary,
    '--background-accent': resolved.accent,
    '--background-primary-soft': resolved.primarySoft,
    '--background-secondary-soft': resolved.secondarySoft,
    '--background-accent-soft': resolved.accentSoft,
    '--background-surface': resolved.surface,
    '--background-ink': resolved.ink,
  } as CSSProperties
}

// 中文注释：是什么：backgroundAssetDisplayTitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundAssetDisplayTitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backgroundAssetDisplayTitle(asset: BackgroundAsset) {
  return asset.title || asset.fileName || `背景 ${asset.id}`
}

// 中文注释：是什么：backgroundMotionLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundMotionLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backgroundMotionLabel(preset: BackgroundMotionPreset) {
  if (preset === 'slow') return '缓慢'
  if (preset === 'still') return '静态'
  return '柔和'
}

// 中文注释：是什么：backgroundAssetUpdatedText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundAssetUpdatedText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backgroundAssetUpdatedText(asset: BackgroundAsset) {
  return asset.updatedAt || asset.createdAt || '未记录时间'
}

// Clipboard implementations may expose the same image through both files and
// items with different metadata. Prefer files and only fall back to items.
// 中文注释：是什么：clipboardBackgroundImageFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clipboardBackgroundImageFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
// eslint-disable-next-line react-refresh/only-export-components
export function clipboardBackgroundImageFiles(event: Pick<ClipboardEvent, 'clipboardData'>) {
  const clipboardData = event.clipboardData
  const files: File[] = []
  const seen = new Set<string>()

  // 中文注释：是什么：appendFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 appendFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const appendFile = (file: File | null) => {
    if (!file || !file.type.startsWith('image/')) return
    const key = `${file.name}:${file.type}:${file.size}:${file.lastModified}`
    if (seen.has(key)) return
    seen.add(key)
    const fileName = file.name || `pasted-background-${dateStamp()}-${files.length + 1}${imageFileExtension(file.type)}`
    files.push(new File([file], fileName, { type: file.type, lastModified: Date.now() }))
  }

  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const clipboardFiles = Array.from(clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'))
  if (clipboardFiles.length) {
    clipboardFiles.forEach(appendFile)
  } else {
    // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    Array.from(clipboardData?.items ?? []).forEach((item) => {
      if (item.kind === 'file' && item.type.startsWith('image/')) appendFile(item.getAsFile())
    })
  }

  return files
}

// 中文注释：是什么：shouldHandleBackgroundPaste 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 shouldHandleBackgroundPaste 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function shouldHandleBackgroundPaste(root: HTMLElement | null, event: ClipboardEvent) {
  if (!root) return false
  if (event.target instanceof Node && root.contains(event.target)) return true
  const activeElement = document.activeElement
  if (activeElement instanceof Node && root.contains(activeElement)) return true
  return activeElement === document.body || activeElement === document.documentElement
}

// 中文注释：是什么：useBackgroundGridWindow 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useBackgroundGridWindow 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
function useBackgroundGridWindow(
  total: number,
): {
  gridRef: RefObject<HTMLDivElement | null>
  start: number
  end: number
  before: number
  after: number
  enabled: boolean
} {
  const gridRef = useRef<HTMLDivElement | null>(null)
  const [range, setRange] = useState({ start: 0, end: total, before: 0, after: 0 })
  const enabled = total > 60

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    const grid = gridRef.current
    if (!grid || !enabled) {
      // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const timer = window.setTimeout(() => {
        setRange({ start: 0, end: total, before: 0, after: 0 })
      }, 0)
      // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
      return () => window.clearTimeout(timer)
    }
    let frame = 0
    // 中文注释：是什么：update 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const update = () => {
      frame = 0
      const columnWidth = 420
      const gap = 14
      const rowHeight = 438
      const columns = Math.max(1, Math.floor((grid.clientWidth + gap) / (columnWidth + gap)))
      const totalRows = Math.ceil(total / columns)
      const startRow = Math.max(0, Math.floor(grid.scrollTop / rowHeight) - 2)
      const visibleRows = Math.ceil(grid.clientHeight / rowHeight) + 4
      const endRow = Math.min(totalRows, startRow + visibleRows)
      const next = {
        start: startRow * columns,
        end: Math.min(total, endRow * columns),
        before: startRow * rowHeight,
        after: Math.max(0, (totalRows - endRow) * rowHeight),
      }
      // 中文注释：是什么：setRange 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setRange 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setRange((current) =>
        current.start === next.start &&
        current.end === next.end &&
        current.before === next.before &&
        current.after === next.after
          ? current
          : next,
      )
    }
    // 中文注释：是什么：scheduleUpdate 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scheduleUpdate 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const scheduleUpdate = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }
    scheduleUpdate()
    grid.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      grid.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [enabled, total])

  return { gridRef, ...range, enabled }
}

// 中文注释：是什么：BackgroundPaletteSwatches 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
function BackgroundPaletteSwatches({ palette }: { palette: AmbientPalette | null }) {
  const colors = palette
    ? [palette.primary, palette.secondary, palette.accent, palette.surface]
    : [DEFAULT_AMBIENT_VISUAL.palette.primary, DEFAULT_AMBIENT_VISUAL.palette.secondary, DEFAULT_AMBIENT_VISUAL.palette.accent, DEFAULT_AMBIENT_VISUAL.palette.surface]

  return (
    <div className="background-library-palette" aria-label="图片取色">
      {colors.map(
        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (color, index) => (
        <span key={`${color}-${index}`} style={{ backgroundColor: color }} />
      ))}
    </div>
  )
}

// 中文注释：是什么：FullscreenBackground 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function FullscreenBackground({
  asset,
  motionEnabled,
}: {
  asset: BackgroundAsset | null
  motionEnabled: boolean
}) {
  const src = backgroundAssetImageSrc(asset, 'full')
  const classes = [
    'fullscreen-background',
    asset && src ? 'has-image' : 'fallback',
    motionEnabled && asset?.motionPreset !== 'still' ? `motion-${asset?.motionPreset ?? 'soft'}` : 'motion-still',
  ].join(' ')

  return (
    <div className={classes} style={backgroundPaletteStyle(asset?.palette)} aria-hidden="true">
      {src ? <img src={src} alt="" draggable={false} /> : null}
      <span className="fullscreen-background-color" />
      <span className="fullscreen-background-vignette" />
    </div>
  )
}

// 中文注释：是什么：BackgroundAssetDetailDialog 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function BackgroundAssetDetailDialog({
  asset,
  selected,
  onClose,
  onSelect,
}: {
  asset: BackgroundAsset
  selected: boolean
  onClose: () => void
  onSelect: (asset: BackgroundAsset) => void
}) {
  const title = backgroundAssetDisplayTitle(asset)
  const imageSrc = backgroundAssetImageSrc(asset, 'full') || backgroundAssetImageSrc(asset, 'thumbnail')
  const metadata = [
    ['文件名', asset.fileName],
    ['格式', asset.mimeType || '未知'],
    ['大小', formatFileSize(asset.fileSize)],
    ['状态', asset.enabled && asset.weight > 0 ? '参与随机' : '停用'],
    ['权重', asset.weight.toFixed(1)],
    ['动态', backgroundMotionLabel(asset.motionPreset)],
    ['创建时间', asset.createdAt || '未记录'],
    ['更新时间', asset.updatedAt || '未记录'],
    ['内容哈希', asset.contentHash || '未记录'],
  ]

  return (
    <section
      className="native-dialog-overlay background-detail-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="background-detail-title"
      aria-describedby="background-detail-description"
      onMouseDown={
        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="native-dialog background-detail-dialog" style={backgroundPaletteStyle(asset.palette)}>
        <header className="native-dialog-header background-detail-header">
          <div>
            <span className="eyebrow">背景详情</span>
            <strong id="background-detail-title">{title}</strong>
            <p id="background-detail-description">查看背景原图、取色和随机配置。</p>
          </div>
          <NativeButton className="native-icon-action" type="button" title="关闭" aria-label="关闭背景详情" onClick={onClose}>
            <X size={18} />
          </NativeButton>
        </header>

        <div className="native-dialog-body background-detail-body">
          <div className="background-detail-preview">
            <img src={imageSrc} alt={title} draggable={false} />
            {selected ? <span className="background-library-selected-badge">当前</span> : null}
          </div>

          <section className="background-detail-section">
            <div>
              <span className="eyebrow">取色</span>
              <strong>环境色板</strong>
            </div>
            <BackgroundPaletteSwatches palette={asset.palette} />
          </section>

          <dl className="background-detail-meta">
            {metadata.map(
              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              ([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <footer className="native-dialog-footer background-detail-footer">
          <NativeButton
            className={selected ? 'native-action-button primary' : 'native-action-button'}
            type="button"
            onClick={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => onSelect(asset)}
          >
            <CheckCircle2 size={16} />
            <span>{selected ? '当前使用中' : '设为当前'}</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onClose}>
            <span>完成</span>
          </NativeButton>
        </footer>
      </div>
    </section>
  )
}

// 中文注释：是什么：BackgroundLibraryPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function BackgroundLibraryPanel({
  assets,
  page,
  summary,
  query,
  selectedId,
  loading,
  uploading,
  onClose,
  onRefresh,
  onQueryChange,
  onLoadMore,
  onUpload,
  onSelect,
  onViewDetail,
  onUpdate,
  onDelete,
}: {
  assets: BackgroundAsset[]
  page: Pick<BackgroundAssetPage, 'total' | 'limit' | 'offset' | 'hasMore'> | null
  summary: BackgroundAssetSummary
  query: BackgroundQueryPayload
  selectedId: number | null
  loading: boolean
  uploading: boolean
  onClose: () => void
  onRefresh: () => void
  onQueryChange: (patch: Partial<BackgroundQueryPayload>) => void
  onLoadMore: () => void
  onUpload: (files: File[]) => void
  onSelect: (asset: BackgroundAsset) => void
  onViewDetail: (asset: BackgroundAsset) => void
  onUpdate: (asset: BackgroundAsset, patch: BackgroundAssetPatch) => void
  onDelete: (asset: BackgroundAsset) => void
}) {
  const backdropRef = useRef<HTMLDivElement | null>(null)
  const [draftQuery, setDraftQuery] = useState(query.searchTerm)
  const [isDragging, setIsDragging] = useState(false)
  const [draftTitles, setDraftTitles] = useState<Record<number, string>>({})
  const {
    gridRef,
    enabled: gridWindowEnabled,
    start: gridStart,
    end: gridEnd,
    before: gridBefore,
    after: gridAfter,
  } = useBackgroundGridWindow(assets.length)
  const visibleAssets = gridWindowEnabled ? assets.slice(gridStart, gridEnd) : assets
  const hasActiveFilter =
    Boolean(query.searchTerm.trim()) ||
    query.statusFilter !== 'all' ||
    query.motionFilter !== 'all'

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => setDraftQuery(query.searchTerm), 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [query.searchTerm])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => {
      if (draftQuery !== query.searchTerm) onQueryChange({ searchTerm: draftQuery, offset: 0 })
    }, 250)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [draftQuery, onQueryChange, query.searchTerm])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timer = window.setTimeout(() => {
      // 中文注释：是什么：setDraftTitles 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setDraftTitles 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setDraftTitles((current) => {
        let changed = false
        const next: Record<number, string> = {}
        // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        assets.forEach((asset) => {
          next[asset.id] = current[asset.id] ?? backgroundAssetDisplayTitle(asset)
          if (!(asset.id in current)) changed = true
        })
        if (Object.keys(current).length !== assets.length) changed = true
        return changed ? next : current
      })
    }, 0)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timer)
  }, [assets])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    // 中文注释：是什么：handlePaste 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handlePaste 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    const handlePaste = (event: ClipboardEvent) => {
      if (uploading || !shouldHandleBackgroundPaste(backdropRef.current, event)) return
      const files = clipboardBackgroundImageFiles(event)
      if (!files.length) return
      event.preventDefault()
      event.stopPropagation()
      onUpload(files)
    }

    document.addEventListener('paste', handlePaste, true)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => document.removeEventListener('paste', handlePaste, true)
  }, [onUpload, uploading])

  const enabledCount = summary.enabledCount
  const disabledCount = summary.disabledCount
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const selectedAsset = useMemo(() => assets.find((asset) => asset.id === selectedId) ?? null, [assets, selectedId])
  const totalWeight = summary.totalWeight

  // 中文注释：是什么：handleUpload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleUpload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length) onUpload(files)
  }

  // 中文注释：是什么：uploadImageFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 uploadImageFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const uploadImageFiles = (files: File[]) => {
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const imageFiles = files.filter((file) => file.type.startsWith('image/'))
    if (imageFiles.length) onUpload(imageFiles)
  }

  // 中文注释：是什么：handleDrop 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleDrop 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    setIsDragging(false)
    uploadImageFiles(Array.from(event.dataTransfer.files ?? []))
  }

  // 中文注释：是什么：handleDragOver 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleDragOver 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    if (!isDragging) setIsDragging(true)
  }

  // 中文注释：是什么：handleDragLeave 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleDragLeave 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    if (event.currentTarget === event.target) setIsDragging(false)
  }

  // 中文注释：是什么：commitTitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 commitTitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const commitTitle = (asset: BackgroundAsset) => {
    const nextTitle = (draftTitles[asset.id] ?? '').trim()
    const currentTitle = backgroundAssetDisplayTitle(asset)
    if (!nextTitle) {
      // 中文注释：是什么：setDraftTitles 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setDraftTitles 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setDraftTitles((current) => ({ ...current, [asset.id]: currentTitle }))
      return
    }
    if (nextTitle !== currentTitle) onUpdate(asset, { title: nextTitle })
  }

  // 中文注释：是什么：handleTitleKeyDown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 handleTitleKeyDown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const handleTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>, asset: BackgroundAsset) => {
    if (event.key === 'Enter') {
      event.currentTarget.blur()
      return
    }
    if (event.key === 'Escape') {
      // 中文注释：是什么：setDraftTitles 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setDraftTitles 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      setDraftTitles((current) => ({ ...current, [asset.id]: backgroundAssetDisplayTitle(asset) }))
      event.currentTarget.blur()
    }
  }

  return (
    <div
      ref={backdropRef}
      className="background-library-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="background-library-title"
      aria-describedby="background-library-description"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onMouseDown={
        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section className="background-library-panel">
        <header className="background-library-header">
          <div>
            <span className="eyebrow">全屏结果页</span>
            <strong id="background-library-title">图片背景库 · {summary.total} 张</strong>
            <p id="background-library-description">
              {selectedAsset
                ? `当前背景：${backgroundAssetDisplayTitle(selectedAsset)}。仅影响全屏结果页背景，不影响素材库图片。`
                : '用于全屏结果页背景随机取色，不影响素材库图片。'}
            </p>
          </div>
          <div className="button-row">
            <label className="native-action-button primary">
              <ImagePlus size={17} />
              <span>{uploading ? '导入中' : '导入背景图片'}</span>
              <NativeTextField
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                onChange={handleUpload}
                disabled={uploading}
              />
            </label>
            <NativeButton className="native-icon-action" type="button" title="刷新" onClick={onRefresh} disabled={loading}>
              <RefreshCw size={17} />
            </NativeButton>
            <NativeButton className="native-icon-action" type="button" title="关闭" aria-label="关闭背景库" onClick={onClose}>
              <X size={18} />
            </NativeButton>
          </div>
        </header>

        <div className="background-library-summary" aria-label="背景库统计">
          <span>可随机 {enabledCount}</span>
          <span>停用 {disabledCount}</span>
          <span>权重 {totalWeight.toFixed(1)}</span>
          <span>当前 {selectedAsset ? backgroundMotionLabel(selectedAsset.motionPreset) : '未选择'}</span>
        </div>

        <div className="background-library-toolbar">
          <label className="search-box background-library-search">
            <Search size={17} />
            <NativeTextField
              value={draftQuery}
              onChange={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (event) => setDraftQuery(event.target.value)}
              placeholder="搜索名称、文件、标签"
            />
          </label>
          <NativeMenu
            value={query.statusFilter}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => onQueryChange({ statusFilter: event.target.value as BackgroundAssetStatusFilter, offset: 0 })}
            title="背景状态"
          >
            <option value="all">全部状态</option>
            <option value="enabled">仅可随机</option>
            <option value="disabled">仅停用</option>
          </NativeMenu>
          <NativeMenu
            value={query.motionFilter}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => onQueryChange({ motionFilter: event.target.value as BackgroundAssetMotionFilter, offset: 0 })}
            title="动态方式"
          >
            <option value="all">全部动态</option>
            <option value="soft">柔和</option>
            <option value="slow">缓慢</option>
            <option value="still">静态</option>
          </NativeMenu>
          <NativeMenu
            value={query.sortMode}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => onQueryChange({ sortMode: event.target.value as BackgroundAssetSortMode, offset: 0 })}
            title="排序"
          >
            <option value="updated_desc">最近更新</option>
            <option value="created_desc">最近导入</option>
            <option value="weight_desc">权重高到低</option>
            <option value="weight_asc">权重低到高</option>
            <option value="title_asc">名称 A-Z</option>
          </NativeMenu>
          <span>{assets.length} / {page?.total ?? summary.total}</span>
        </div>

        <div className={isDragging ? 'background-library-dropzone dragging' : 'background-library-dropzone'}>
          <ImagePlus size={18} />
          <span>{uploading ? '正在导入并取色' : '拖拽或粘贴全屏背景图片到这里，或使用右上角导入'}</span>
        </div>

        <div className="background-library-grid" ref={gridRef}>
          {gridBefore ? <div className="background-library-virtual-spacer" style={{ height: gridBefore }} /> : null}
          {assets.length ? visibleAssets.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (asset) => (
            <article
              className={asset.id === selectedId ? 'background-library-card selected' : 'background-library-card'}
              key={asset.id}
              style={backgroundPaletteStyle(asset.palette)}
            >
              <NativeButton
                className="background-library-preview"
                type="button"
                aria-label={`查看背景详情：${backgroundAssetDisplayTitle(asset)}`}
                title="查看详情"
                onClick={
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onViewDetail(asset)}
              >
                <img
                  src={backgroundAssetImageSrc(asset, 'thumbnail')}
                  alt={asset.title || asset.fileName}
                  draggable={false}
                  loading="lazy"
                  decoding="async"
                />
                {asset.id === selectedId ? <span className="background-library-selected-badge">当前</span> : null}
                <span className={asset.enabled && asset.weight > 0 ? 'background-library-status enabled' : 'background-library-status disabled'}>
                  {asset.enabled && asset.weight > 0 ? '参与随机' : '停用'}
                </span>
                <span className="background-library-detail-hint">
                  <Eye size={14} />
                  <span>查看详情</span>
                </span>
              </NativeButton>
              <div className="background-library-meta">
                <label className="background-library-title-field">
                  <span>名称</span>
                  <NativeTextField
                    value={draftTitles[asset.id] ?? backgroundAssetDisplayTitle(asset)}
                    onChange={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => setDraftTitles(
                      /* 中文注释：是什么：setDraftTitles 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setDraftTitles 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (current) => ({ ...current, [asset.id]: event.target.value }))}
                    onBlur={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => commitTitle(asset)}
                    onKeyDown={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => handleTitleKeyDown(event, asset)}
                    maxLength={200}
                  />
                </label>
                <p>{formatFileSize(asset.fileSize)} · {backgroundMotionLabel(asset.motionPreset)} · {backgroundAssetUpdatedText(asset)}</p>
                <BackgroundPaletteSwatches palette={asset.palette} />
              </div>
              <div className="background-library-controls">
                <label>
                  <span>启用</span>
                  <NativeTextField
                    type="checkbox"
                    checked={asset.enabled}
                    onChange={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => onUpdate(asset, { enabled: event.target.checked })}
                  />
                </label>
                <label>
                  <span>权重</span>
                  <NativeTextField
                    type="number"
                    min={0}
                    step={0.1}
                    value={asset.weight}
                    onChange={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => onUpdate(asset, { weight: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>动态</span>
                  <NativeMenu
                    value={asset.motionPreset}
                    onChange={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => onUpdate(asset, { motionPreset: event.target.value as BackgroundMotionPreset })}
                  >
                    <option value="soft">柔和</option>
                    <option value="slow">缓慢</option>
                    <option value="still">静态</option>
                  </NativeMenu>
                </label>
                <NativeButton
                  className={asset.id === selectedId ? 'native-action-button primary' : 'native-action-button'}
                  type="button"
                  onClick={
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => onSelect(asset)}
                >
                  {asset.id === selectedId ? '使用中' : '设为当前'}
                </NativeButton>
                <NativeButton className="native-icon-action danger" type="button" title="删除" onClick={
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onDelete(asset)}>
                  <Trash2 size={15} />
                </NativeButton>
              </div>
            </article>
          )) : (
            <div className="background-library-empty">
              <ImagePlus size={24} />
              <strong>{loading ? '正在加载' : hasActiveFilter || summary.total ? '没有匹配背景' : '暂无全屏背景图'}</strong>
              <span>{hasActiveFilter || summary.total ? '可以调整搜索或筛选条件' : '导入背景图片后会自动取色并参与全屏背景随机'}</span>
            </div>
          )}
          {gridAfter ? <div className="background-library-virtual-spacer" style={{ height: gridAfter }} /> : null}
          {page?.hasMore ? (
            <NativeButton className="load-more-button background-library-load-more" type="button" onClick={onLoadMore} disabled={loading}>
              {loading ? '加载中' : `继续加载 ${Math.min(query.limit, Math.max(0, page.total - assets.length))} 张`}
            </NativeButton>
          ) : null}
        </div>
      </section>
    </div>
  )
}
