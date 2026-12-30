import type { CSSProperties, ChangeEvent, DragEvent, KeyboardEvent, MouseEvent as ReactMouseEvent, RefObject } from 'react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Eye } from 'lucide-react'
import backgroundCloseGlyph from '../assets/background/close.svg'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import { DesignStateIcon } from '../ui/DesignStateIcon'
import { backendResourceUrl } from '../backend'
import type { AmbientPalette } from './visualIdentity'
import { DEFAULT_AMBIENT_VISUAL } from './visualIdentity'
import { dateStamp, formatFileSize, imageFileExtension, normalizedWeight } from './appSupport'
import {
  DialogPortal,
  NativeButton,
  NativeDialog,
  NativeMenu,
  NativeCheckbox,
  NativeTextField
} from '../ui/native'
import { NativeContextMenu } from '../ui/NativeContextMenu'
import { SPIDER_VERSE_MAX_BEAT } from '../../shared/spiderVerseEffectBinding.mjs'
import { SPIDER_VERSE_BUILTIN_SEQUENCE } from './spiderVerseSequence'

const FALLBACK_EFFECT_SCENE_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'sense', label: '头像' },
  { id: 'swing', label: '全身喷网' },
  { id: 'threat', label: '毒液警报' },
  { id: 'clash', label: '毒液搏斗' },
  { id: 'kiss', label: '倒悬之吻' },
  { id: 'boss', label: '终极对冲' },
  { id: 'rest', label: '蛛网停泊' },
  { id: 'girlfriend', label: '并肩尾声' },
]

const FALLBACK_SHOT_PACKS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'spider-verse', label: 'Spider-Verse' },
  { id: 'noir', label: 'Noir' },
]

let catalogSceneOptions = FALLBACK_EFFECT_SCENE_OPTIONS
let catalogPacks = FALLBACK_SHOT_PACKS
let catalogDefaultSequence: readonly string[] = SPIDER_VERSE_BUILTIN_SEQUENCE

/** 目录只在打开绑定面板时加载，避免把 24 条 HUD 文案打进认证壳。 */
function useShotEffectCatalog(enabled: boolean, pack: string) {
  const [options, setOptions] = useState(catalogSceneOptions)
  const [packs, setPacks] = useState(catalogPacks)
  const [defaultSequence, setDefaultSequence] = useState(catalogDefaultSequence)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    import('../../shared/shotArchetypeCatalog.mjs').then((mod) => {
      if (cancelled) return
      catalogPacks = mod.listedShotPacks()
      // 空筛选合并目录中的镜头包，新增包会自动参与，不把界面绑定到某个内置主题。
      catalogSceneOptions = pack ? mod.shotEffectSceneOptions(pack) : [...new Map(catalogPacks
        .flatMap((item) => mod.shotEffectSceneOptions(item.id)).map((item) => [item.id, item])).values()]
      catalogDefaultSequence = mod.shotPackDefaultSequence(pack)
      setPacks(catalogPacks)
      setOptions(catalogSceneOptions)
      setDefaultSequence(catalogDefaultSequence)
    }).catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [enabled, pack])
  return { options, packs, defaultSequence }
}

const EFFECT_BEAT_OPTIONS = Array.from({ length: SPIDER_VERSE_MAX_BEAT }, (_, index) => index + 1)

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
  /** 点击特效第几拍显示这张图；null 表示不参与。 */
  effectBeat: number | null
  /** 该拍附带的分镜；空字符串表示沿用该拍原本的分镜。 */
  effectScene: string
  url: string
  thumbnailUrl: string
  createdAt: string | null
  updatedAt: string | null
}

export type BackgroundAssetPatch = Partial<Pick<
  BackgroundAsset,
  'title' | 'enabled' | 'weight' | 'motionPreset' | 'palette' | 'tags' | 'effectBeat' | 'effectScene'
>>

export type BackgroundQueryPayload = {
  searchTerm: string
  statusFilter: BackgroundAssetStatusFilter
  motionFilter: BackgroundAssetMotionFilter
  effectFilter?: 'all' | 'bound' | 'unbound'
  sortMode: BackgroundAssetSortMode
  limit: number
  offset: number
  cursor?: string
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
  nextCursor?: string | null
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

// eslint-disable-next-line react-refresh/only-export-components
export function backgroundAssetImageSrc(asset: BackgroundAsset | null | undefined, size: 'full' | 'thumbnail' = 'full') {
  if (!asset) return ''
  return backendResourceUrl(size === 'thumbnail' ? asset.thumbnailUrl || asset.url : asset.url || asset.thumbnailUrl)
}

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

function backgroundAssetDisplayTitle(asset: BackgroundAsset) {
  return asset.title || asset.fileName || `背景 ${asset.id}`
}

function backgroundMotionLabel(preset: BackgroundMotionPreset) {
  if (preset === 'slow') return '缓慢'
  if (preset === 'still') return '静态'
  return '柔和'
}

function backgroundEffectSceneLabel(scene: string, options: ReadonlyArray<{ id: string; label: string }> = catalogSceneOptions) {
  return options.find((item) => item.id === scene)?.label || scene
}

function backgroundEffectBindingLabel(asset: BackgroundAsset) {
  if (!asset.effectBeat) return ''
  const scene = asset.effectScene ? ` · ${backgroundEffectSceneLabel(asset.effectScene)}` : ''
  return `第 ${asset.effectBeat} 下${scene}`
}

function BackgroundEffectBinding({
  asset,
  onUpdate,
  expanded = false,
  onOpen,
}: {
  asset: BackgroundAsset
  onUpdate: (asset: BackgroundAsset, patch: BackgroundAssetPatch) => void
  expanded?: boolean
  onOpen?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [pack, setPack] = useState('')
  const { options, packs, defaultSequence } = useShotEffectCatalog(open || expanded, pack)
  const bound = Boolean(asset.effectBeat)
  return (
    <div className={open || bound ? 'background-library-effect is-open' : 'background-library-effect'}>
      {!expanded ? <NativeButton
        className={bound ? 'native-action-button background-library-effect-toggle is-bound' : 'native-action-button background-library-effect-toggle'}
        type="button"
        aria-expanded={onOpen ? undefined : open}
        data-background-binding-trigger={onOpen ? '' : undefined}
        title={bound ? `已绑定点击特效：${backgroundEffectBindingLabel(asset)}` : '绑定为点击特效素材'}
        onClick={() => onOpen ? onOpen() : setOpen((current) => !current)}
      >
        {bound ? backgroundEffectBindingLabel(asset) : '特效绑定'}
      </NativeButton> : null}
      {open || expanded ? (
        <div className="background-library-effect-fields">
          <label>
            <span>镜头包</span>
            <NativeMenu
              value={pack}
              aria-label="按镜头包过滤分镜"
              onChange={(event) => setPack(event.target.value)}
            >
              <option value="">全部镜头包</option>
              {packs.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </NativeMenu>
          </label>
          <label>
            <span>第几下显示</span>
            <NativeMenu
              value={asset.effectBeat ?? ''}
              aria-label="第几下显示这张图"
              onChange={(event) => {
                const nextBeat = event.target.value === '' ? null : Number(event.target.value)
                onUpdate(asset, { effectBeat: nextBeat, effectScene: nextBeat ? asset.effectScene : '' })
                if (!nextBeat) setOpen(false)
              }}
            >
              <option value="">不绑定</option>
              {EFFECT_BEAT_OPTIONS.map((beat) => (
                <option key={beat} value={beat} title={backgroundEffectSceneLabel(defaultSequence[(beat - 1) % defaultSequence.length] ?? '')}>第 {beat} 下</option>
              ))}
            </NativeMenu>
          </label>
          <label>
            <span>附带特效</span>
            <NativeMenu
              value={asset.effectScene}
              disabled={!asset.effectBeat}
              aria-label="该拍附带的分镜"
              onChange={(event) => onUpdate(asset, { effectBeat: asset.effectBeat, effectScene: event.target.value })}
            >
              <option value="">沿用该拍分镜</option>
              {options.map((scene) => (
                <option key={scene.id} value={scene.id}>{scene.label}</option>
              ))}
            </NativeMenu>
          </label>
        </div>
      ) : null}
    </div>
  )
}

// Clipboard implementations may expose the same image through both files and
// items with different metadata. Prefer files and only fall back to items.
// eslint-disable-next-line react-refresh/only-export-components
export function clipboardBackgroundImageFiles(event: Pick<ClipboardEvent, 'clipboardData'>) {
  const clipboardData = event.clipboardData
  const files: File[] = []
  const seen = new Set<string>()

  const appendFile = (file: File | null) => {
    if (!file || !file.type.startsWith('image/')) return
    const key = `${file.name}:${file.type}:${file.size}:${file.lastModified}`
    if (seen.has(key)) return
    seen.add(key)
    const fileName = file.name || `pasted-background-${dateStamp()}-${files.length + 1}${imageFileExtension(file.type)}`
    files.push(new File([file], fileName, { type: file.type, lastModified: Date.now() }))
  }

  const clipboardFiles = Array.from(clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'))
  if (clipboardFiles.length) {
    clipboardFiles.forEach(appendFile)
  } else {
    Array.from(clipboardData?.items ?? []).forEach((item) => {
      if (item.kind === 'file' && item.type.startsWith('image/')) appendFile(item.getAsFile())
    })
  }

  return files
}

function shouldHandleBackgroundPaste(root: HTMLElement | null, event: ClipboardEvent) {
  if (!root) return false
  if (event.target instanceof Node && root.contains(event.target)) return true
  const activeElement = document.activeElement
  if (activeElement instanceof Node && root.contains(activeElement)) return true
  return activeElement === document.body || activeElement === document.documentElement
}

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

  useEffect(() => {
    const grid = gridRef.current
    if (!grid || !enabled) {
      const timer = window.setTimeout(() => {
        setRange({ start: 0, end: total, before: 0, after: 0 })
      }, 0)
      return () => window.clearTimeout(timer)
    }
    let frame = 0
    const panel = grid.closest<HTMLElement>('.background-library-panel')
    const update = () => {
      frame = 0
      // 绑定视图临时替换卡片；保留原虚拟窗口，返回后才能恢复到原图片操作入口。
      if (grid.querySelector('.background-library-binding')) return
      // 与实际响应式网格共用几何，避免卡片改为纵向字段后虚拟窗口仍按旧行高裁切。
      const style = window.getComputedStyle(grid)
      const gap = Number.parseFloat(style.rowGap) || 0
      const columns = Math.max(1, style.gridTemplateColumns.split(' ').filter(Boolean).length)
      const rowHeight = (grid.querySelector<HTMLElement>('.background-library-card')?.offsetHeight || 516) + gap
      const viewport = style.overflowY === 'visible' && panel ? panel : grid
      const scrollTop = Math.max(0, viewport.scrollTop - (viewport === grid ? 0 : grid.offsetTop - viewport.offsetTop))
      const totalRows = Math.ceil(total / columns)
      const startRow = Math.max(0, Math.floor(scrollTop / rowHeight) - 2)
      const visibleRows = Math.ceil(viewport.clientHeight / rowHeight) + 4
      const endRow = Math.min(totalRows, startRow + visibleRows)
      const next = {
        start: startRow * columns,
        end: Math.min(total, endRow * columns),
        before: startRow * rowHeight,
        after: Math.max(0, (totalRows - endRow) * rowHeight),
      }
      setRange((current) =>
        current.start === next.start &&
        current.end === next.end &&
        current.before === next.before &&
        current.after === next.after
          ? current
          : next,
      )
    }
    const scheduleUpdate = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }
    scheduleUpdate()
    grid.addEventListener('scroll', scheduleUpdate, { passive: true })
    panel?.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      grid.removeEventListener('scroll', scheduleUpdate)
      panel?.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [enabled, total])

  return { gridRef, ...range, enabled }
}

function BackgroundPaletteSwatches({ palette }: { palette: AmbientPalette | null }) {
  const colors = palette
    ? [palette.primary, palette.secondary, palette.accent, palette.surface]
    : [DEFAULT_AMBIENT_VISUAL.palette.primary, DEFAULT_AMBIENT_VISUAL.palette.secondary, DEFAULT_AMBIENT_VISUAL.palette.accent, DEFAULT_AMBIENT_VISUAL.palette.surface]

  return (
    // 色块共同呈现一个只读色板，用整体图像语义描述其用途。
    <div className="background-library-palette" role="img" aria-label="图片取色">
      {colors.map(
        (color, index) => (
        <span key={`${color}-${index}`} style={{ backgroundColor: color }} />
      ))}
    </div>
  )
}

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
    ['状态', asset.enabled && asset.weight > 0 ? '参与随机' : '不参与随机'],
    ['权重', asset.weight.toFixed(1)],
    ['动态', backgroundMotionLabel(asset.motionPreset)],
    ['创建时间', asset.createdAt || '未记录'],
    ['更新时间', asset.updatedAt || '未记录'],
    ['内容哈希', asset.contentHash || '未记录'],
  ]

  return (
    <DialogPortal>
    <section
      className="native-dialog-overlay background-detail-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="background-detail-title"
      aria-describedby="background-detail-description"
      onMouseDown={
        (event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="native-dialog background-detail-dialog" style={backgroundPaletteStyle(asset.palette)}>
        <header className="native-dialog-header background-detail-header">
          <div>
            <span className="eyebrow">背景详情</span>
            <strong id="background-detail-title">{title}</strong>
            <p id="background-detail-description" className="visually-hidden">查看背景原图、取色和随机配置。</p>
          </div>
          <NativeButton className="native-icon-action" type="button" title="关闭" aria-label="关闭背景详情" onClick={onClose}>
            <NativeAssetIcon asset={backgroundCloseGlyph} size={18} className="background-dialog-close-glyph" />
          </NativeButton>
        </header>

        <div className="native-dialog-body background-detail-body" role="region" aria-label="背景详情内容" tabIndex={0}>
          <figure className="background-detail-preview">
            <img src={imageSrc} alt={title} draggable={false} />
            <figcaption>{title}</figcaption>
          </figure>

          <section className="background-detail-section">
            <div>
              <strong>环境色板</strong>
              <p>从背景内容取色</p>
            </div>
            <BackgroundPaletteSwatches palette={asset.palette} />
          </section>

          <dl className="background-detail-meta">
            <div className="background-detail-meta-head" aria-hidden="true"><dt>属性</dt><dd>内容</dd></div>
            {metadata.map(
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
            className={selected ? 'native-action-button' : 'native-action-button primary'}
            disabled={selected}
            type="button"
            onClick={
              () => onSelect(asset)}
          >
            <span>{selected ? '当前背景' : '设为当前'}</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onClose}>
            <span>完成</span>
          </NativeButton>
        </footer>
      </div>
    </section>
    </DialogPortal>
  )
}

/** 删除使用背景域自己的确认视图；失败时保留原图与确认入口，便于重试。 */
function BackgroundDeleteDialog({ asset, onDelete, onClose }: {
  asset: BackgroundAsset
  onDelete: (asset: BackgroundAsset) => Promise<boolean>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const confirmDelete = async () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      if (await onDelete(asset)) onClose()
      else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return <DialogPortal><NativeDialog className="background-delete-dialog" overlayClassName="background-delete-overlay" label="删除背景图" title="删除背景图"
    aria-busy={busy} data-dialog-busy={busy ? 'true' : undefined} onClose={busy ? undefined : onClose}
    closeIcon={<NativeAssetIcon asset={backgroundCloseGlyph} size={18} className="background-dialog-close-glyph" />}
    footer={<>
      <NativeButton className="native-action-button" disabled={busy} onClick={onClose}>取消</NativeButton>
      <NativeButton className="native-action-button primary" disabled={busy} onClick={confirmDelete}>删除</NativeButton>
    </>}>
    <p className="background-delete-warning">确认删除这张背景图？如果它正在作为当前背景使用，会同时取消当前背景选择。</p>
    {failed ? <p className="background-delete-error" role="alert">删除未完成，请重试。</p> : null}
  </NativeDialog></DialogPortal>
}

export function BackgroundLibraryPanel({
  assets,
  page,
  summary,
  query,
  selectedId,
  loading,
  loadError = null,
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
  loadError?: string | null
  uploading: boolean
  onClose: () => void
  onRefresh: () => void
  onQueryChange: (patch: Partial<BackgroundQueryPayload>) => void
  onLoadMore: () => void
  onUpload: (files: File[]) => void
  onSelect: (asset: BackgroundAsset) => void
  onViewDetail: (asset: BackgroundAsset) => void
  onUpdate: (asset: BackgroundAsset, patch: BackgroundAssetPatch) => void
  onDelete: (asset: BackgroundAsset) => Promise<boolean>
}) {
  const uploadRef = useRef<HTMLInputElement | null>(null)
  const backdropRef = useRef<HTMLDivElement | null>(null)
  const [draftQuery, setDraftQuery] = useState(query.searchTerm)
  const [isDragging, setIsDragging] = useState(false)
  const [draftTitles, setDraftTitles] = useState<Record<number, string>>({})
  const [draftWeights, setDraftWeights] = useState<Record<number, string>>({})
  const [contextMenu, setContextMenu] = useState<{ asset: BackgroundAsset; x: number; y: number } | null>(null)
  const contextTriggerRef = useRef<HTMLElement | null>(null)
  const [bindingAssetId, setBindingAssetId] = useState<number | null>(null)
  const [pendingDelete, setPendingDelete] = useState<BackgroundAsset | null>(null)
  const bindingReturnRef = useRef<{ id: number; gridTop: number; panelTop: number } | null>(null)
  const bindingAsset = assets.find((asset) => asset.id === bindingAssetId)
  const {
    gridRef,
    enabled: gridWindowEnabled,
    start: gridStart,
    end: gridEnd,
    before: gridBefore,
    after: gridAfter,
  } = useBackgroundGridWindow(assets.length)
  const visibleAssets = gridWindowEnabled ? assets.slice(gridStart, gridEnd) : assets

  useLayoutEffect(() => {
    const grid = gridRef.current
    if (bindingAssetId !== null) {
      grid?.querySelector<HTMLSelectElement>('select')?.focus({ preventScroll: true })
    } else if (grid && bindingReturnRef.current) {
      const { id, gridTop, panelTop } = bindingReturnRef.current
      grid.scrollTop = gridTop
      const panel = grid.closest('.background-library-panel')
      if (panel) panel.scrollTop = panelTop
      grid.querySelector<HTMLButtonElement>(`[data-background-asset-id="${id}"] [data-background-binding-trigger]`)?.focus({ preventScroll: true })
      bindingReturnRef.current = null
    }
  }, [bindingAssetId, gridRef])
  const hasActiveFilter =
    Boolean(query.searchTerm.trim()) ||
    query.statusFilter !== 'all' ||
    query.motionFilter !== 'all'

  useEffect(() => {
    const timer = window.setTimeout(() => setDraftQuery(query.searchTerm), 0)
    return () => window.clearTimeout(timer)
  }, [query.searchTerm])

  useEffect(() => {
    // 筛选或排序表示返回列表，不能在清除筛选后复活旧图片的绑定页。
    const timer = window.setTimeout(() => {
      bindingReturnRef.current = null
      setBindingAssetId(null)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (draftQuery !== query.searchTerm) onQueryChange({ searchTerm: draftQuery, offset: 0 })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [draftQuery, onQueryChange, query.searchTerm])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDraftTitles((current) => {
        // 仅缓存用户实际修改的名称，后台刷新不能把未编辑的旧名称再次写回。
        const next: Record<number, string> = {}
        assets.forEach((asset) => {
          const draft = current[asset.id]
          if (draft !== undefined && draft.trim() !== backgroundAssetDisplayTitle(asset)) next[asset.id] = draft
        })
        return Object.keys(current).length !== Object.keys(next).length ? next : current
      })
      setDraftWeights((current) => {
        const next = Object.fromEntries(assets.filter((asset) => current[asset.id] !== undefined
          && (!current[asset.id].trim() || normalizedWeight(current[asset.id]) !== asset.weight))
          .map((asset) => [asset.id, current[asset.id]]))
        return Object.keys(current).length !== Object.keys(next).length ? next : current
      })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [assets])

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (uploading || !shouldHandleBackgroundPaste(backdropRef.current, event)) return
      const files = clipboardBackgroundImageFiles(event)
      if (!files.length) return
      event.preventDefault()
      event.stopPropagation()
      onUpload(files)
    }

    document.addEventListener('paste', handlePaste, true)
    return () => document.removeEventListener('paste', handlePaste, true)
  }, [onUpload, uploading])

  const enabledCount = summary.enabledCount
  const disabledCount = summary.disabledCount
  const selectedAsset = useMemo(() => assets.find((asset) => asset.id === selectedId) ?? null, [assets, selectedId])
  const totalWeight = summary.totalWeight
  // 标题反映实际子状态；统计始终来自接口，空库和失败不套用设计演示数字。
  const stateLabel = uploading ? '导入中' : loadError ? '读取失败' : bindingAsset ? '点击特效绑定'
    : !loading && !assets.length ? hasActiveFilter || summary.total ? '无匹配' : '还没有背景图片' : `${summary.total} 张`

  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length) onUpload(files)
  }

  const uploadImageFiles = (files: File[]) => {
    const imageFiles = files.filter((file) => file.type.startsWith('image/'))
    if (imageFiles.length) onUpload(imageFiles)
  }

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    setIsDragging(false)
    uploadImageFiles(Array.from(event.dataTransfer.files ?? []))
  }

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    if (!isDragging) setIsDragging(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    if (event.currentTarget === event.target) setIsDragging(false)
  }

  const resetTitleDraft = (id: number) => setDraftTitles((current) => {
    if (!(id in current)) return current
    const next = { ...current }
    delete next[id]
    return next
  })

  const resetWeightDraft = (id: number) => setDraftWeights((current) => {
    const next = { ...current }
    delete next[id]
    return next
  })

  const commitWeight = (asset: BackgroundAsset) => {
    const draft = draftWeights[asset.id]
    if (draft === undefined) return
    const value = Number(draft)
    if (!draft.trim() || !Number.isFinite(value) || value < 0 || normalizedWeight(value) === asset.weight) {
      resetWeightDraft(asset.id)
      return
    }
    // 清空与小数中间态留在输入框内，失焦后只提交一个有效、规范化的权重。
    onUpdate(asset, { weight: normalizedWeight(value) })
  }

  const commitTitle = (asset: BackgroundAsset) => {
    if (draftTitles[asset.id] === undefined) return
    const nextTitle = (draftTitles[asset.id] ?? '').trim()
    const currentTitle = backgroundAssetDisplayTitle(asset)
    if (!nextTitle) {
      resetTitleDraft(asset.id)
      return
    }
    if (nextTitle !== currentTitle) onUpdate(asset, { title: nextTitle })
  }

  const handleDraftKeyDown = (event: KeyboardEvent<HTMLInputElement>, asset: BackgroundAsset, field: 'title' | 'weight') => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'Enter') {
      event.currentTarget.blur()
      return
    }
    if (event.key === 'Escape' && (field === 'title' ? draftTitles : draftWeights)[asset.id] !== undefined) {
      // 取消编辑时不触发失焦保存，也不把 Escape 传给外层对话框。
      event.preventDefault()
      event.stopPropagation()
      if (field === 'title') resetTitleDraft(asset.id)
      else resetWeightDraft(asset.id)
    }
  }

  const openContextMenu = (asset: BackgroundAsset, x: number, y: number, trigger: HTMLElement) => {
    trigger.focus({ preventScroll: true })
    contextTriggerRef.current = trigger
    setContextMenu({ asset, x, y })
  }

  const closeContextMenu = () => {
    setContextMenu(null)
    if (contextTriggerRef.current?.isConnected) contextTriggerRef.current.focus({ preventScroll: true })
  }

  const openContextMenuFromPointer = (event: ReactMouseEvent<HTMLElement>, asset: BackgroundAsset) => {
    event.preventDefault()
    openContextMenu(asset, event.clientX, event.clientY, event.currentTarget)
  }

  const runContextAction = (action: (asset: BackgroundAsset) => void) => {
    if (!contextMenu) return
    const asset = contextMenu.asset
    closeContextMenu()
    action(asset)
  }

  return (
    <DialogPortal>
    <div
      ref={backdropRef}
      className="background-library-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`图片背景库 · ${stateLabel}`}
      aria-describedby="background-library-description"
      aria-busy={uploading || undefined}
      data-dialog-busy={uploading ? 'true' : undefined}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onMouseDown={
        (event) => {
        if (!uploading && event.target === event.currentTarget) onClose()
      }}
    >
      <section className="background-library-panel">
        <header className="background-library-header">
          <div>
            {!bindingAsset ? <span className="eyebrow">全屏结果页</span> : null}
            <strong id="background-library-title">{bindingAsset ? <NativeButton className="background-library-back-title" aria-label="返回背景库" title="返回背景库" onClick={() => setBindingAssetId(null)}>图片背景库 · {stateLabel}</NativeButton> : <>图片背景库 · {stateLabel}</>}</strong>
            <p id="background-library-description" className="visually-hidden">
              {selectedAsset
                ? `当前背景：${backgroundAssetDisplayTitle(selectedAsset)}。仅影响全屏结果页背景，不影响素材库图片。`
                : '用于全屏结果页背景随机取色，不影响素材库图片。'}
            </p>
          </div>
          <NativeButton className="native-icon-action" type="button" title="关闭" aria-label="关闭背景库" disabled={uploading} onClick={onClose}>
            <NativeAssetIcon asset={backgroundCloseGlyph} size={18} className="background-dialog-close-glyph" />
          </NativeButton>
        </header>

        <div className="button-row background-library-actions">
          <NativeButton className="native-action-button primary" type="button" onClick={() => uploadRef.current?.click()} disabled={uploading} aria-busy={uploading || undefined}>
            <span>导入背景图片</span>
          </NativeButton>
          <NativeTextField
            ref={uploadRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            tabIndex={-1}
            aria-label="背景图片文件"
            onChange={handleUpload}
            disabled={uploading}
          />
          <NativeButton className="native-action-button" type="button" onClick={onRefresh} disabled={loading}>
            <span>{loading ? '刷新中' : '刷新'}</span>
          </NativeButton>
        </div>

        <div className="background-library-summary" aria-label="背景库统计">
          <span><small>可随机</small><strong>{enabledCount}</strong></span>
          <span><small>停用</small><strong>{disabledCount}</strong></span>
          <span><small>总权重</small><strong>{totalWeight.toFixed(1)}</strong></span>
        </div>

        <div className="background-library-toolbar">
          <label className="background-library-filter">
            <span>搜索名称、文件、标签</span>
            <NativeTextField
            type="search"
            className="background-library-search"
            value={draftQuery}
            onChange={
              (event) => setDraftQuery(event.target.value)}
          />
          </label>
          <label className="background-library-filter"><span>背景状态</span><NativeMenu
            value={query.statusFilter}
            onChange={
              (event) => onQueryChange({ statusFilter: event.target.value as BackgroundAssetStatusFilter, offset: 0 })}
            title="背景状态"
          >
            <option value="all">全部状态</option>
            <option value="enabled">仅可随机</option>
            <option value="disabled">不参与随机</option>
          </NativeMenu></label>
          <label className="background-library-filter"><span>动态方式</span><NativeMenu
            value={query.motionFilter}
            onChange={
              (event) => onQueryChange({ motionFilter: event.target.value as BackgroundAssetMotionFilter, offset: 0 })}
            title="动态方式"
          >
            <option value="all">全部动态</option>
            <option value="soft">柔和</option>
            <option value="slow">缓慢</option>
            <option value="still">静态</option>
          </NativeMenu></label>
          <label className="background-library-filter"><span>排序</span><NativeMenu
            value={query.sortMode}
            onChange={
              (event) => onQueryChange({ sortMode: event.target.value as BackgroundAssetSortMode, offset: 0 })}
            title="排序"
          >
            <option value="updated_desc">最近更新</option>
            <option value="created_desc">最近导入</option>
            <option value="weight_desc">权重高到低</option>
            <option value="weight_asc">权重低到高</option>
            <option value="title_asc">名称 A-Z</option>
          </NativeMenu></label>
          <span className="visually-hidden" role="status">已加载 {assets.length} / {page?.total ?? summary.total} 张背景</span>
        </div>

        <div className={isDragging ? 'background-library-dropzone dragging' : 'background-library-dropzone'}>
          <span>拖拽或粘贴全屏背景图片到这里，或使用上方导入</span>
        </div>

        {uploading ? <div className="background-library-dropzone" role="status">正在导入并取色…</div> : null}
        {assets.length && (loadError || loading) ? <div className="background-library-dropzone" role={loadError ? 'alert' : 'status'}><span>{loadError || '正在读取背景…'}</span>{loadError ? <NativeButton onClick={onRefresh} disabled={loading}>重试</NativeButton> : null}</div> : null}
        {!uploading ? <div className="background-library-grid" ref={gridRef}>
          {bindingAsset ? <section className="background-library-binding">
            <strong>{backgroundAssetDisplayTitle(bindingAsset)}</strong>
            <figure className="background-detail-preview background-library-binding-preview">
              <img src={backgroundAssetImageSrc(bindingAsset, 'thumbnail')} alt={backgroundAssetDisplayTitle(bindingAsset)} draggable={false} />
              <figcaption>{backgroundAssetDisplayTitle(bindingAsset)}</figcaption>
            </figure>
            <BackgroundEffectBinding asset={bindingAsset} onUpdate={onUpdate} expanded />
            <div className="button-row">
              <NativeButton className="native-action-button" onClick={() => onViewDetail(bindingAsset)}>查看详情</NativeButton>
              <NativeButton className="native-action-button" onClick={() => setPendingDelete(bindingAsset)}>删除</NativeButton>
            </div>
          </section> : <>
          {gridBefore ? <div className="background-library-virtual-spacer" style={{ height: gridBefore }} /> : null}
          {assets.length ? visibleAssets.map(
            (asset) => (
            <article
              className={asset.id === selectedId ? 'background-library-card selected' : 'background-library-card'}
              key={asset.id}
              data-background-asset-id={asset.id}
              style={backgroundPaletteStyle(asset.palette)}
              tabIndex={0}
              onContextMenu={(event) => openContextMenuFromPointer(event, asset)}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
                event.preventDefault()
                const bounds = event.currentTarget.getBoundingClientRect()
                openContextMenu(asset, bounds.left + Math.min(bounds.width, 240), bounds.top + 44, event.currentTarget)
              }}
            >
              <NativeButton
                className="background-library-preview"
                type="button"
                aria-label={`查看背景详情：${backgroundAssetDisplayTitle(asset)}`}
                title="查看详情"
                onClick={
                  () => onViewDetail(asset)}
              >
                <img
                  src={backgroundAssetImageSrc(asset, 'thumbnail')}
                  alt={asset.title || asset.fileName}
                  draggable={false}
                  loading="lazy"
                  decoding="async"
                />
                {asset.effectBeat ? <span className="background-library-effect-badge">{backgroundEffectBindingLabel(asset)}</span> : null}
                <span className="background-library-detail-hint">
                  <Eye size={14} />
                  <span>查看详情</span>
                </span>
              </NativeButton>
              <div className="background-library-meta">
                <strong>{backgroundAssetDisplayTitle(asset)}</strong>
                {asset.id === selectedId ? <span className="background-library-current">当前</span> : null}
                <label className="background-library-title-field">
                  <span>名称</span>
                  <NativeTextField
                    value={draftTitles[asset.id] ?? backgroundAssetDisplayTitle(asset)}
                    data-dialog-escape={draftTitles[asset.id] !== undefined ? 'local' : undefined}
                    onChange={
                      (event) => setDraftTitles(
                      (current) => ({ ...current, [asset.id]: event.target.value }))}
                    onBlur={
                      () => commitTitle(asset)}
                    onKeyDown={
                      (event) => handleDraftKeyDown(event, asset, 'title')}
                    maxLength={200}
                  />
                </label>
              </div>
              <div className="background-library-controls">
                <label className="background-library-random-toggle">
                  <NativeCheckbox
                    bare
                    checked={asset.enabled}
                    onChange={(event) => onUpdate(asset, { enabled: event.target.checked })}
                  />
                  <span>参与随机</span>
                </label>
                <label>
                  <span>权重</span>
                  <NativeTextField
                    type="number"
                    min={0}
                    step={0.1}
                    value={draftWeights[asset.id] ?? asset.weight.toFixed(1)}
                    data-dialog-escape={draftWeights[asset.id] !== undefined ? 'local' : undefined}
                    onChange={(event) => setDraftWeights((current) => ({ ...current, [asset.id]: event.target.value }))}
                    onBlur={() => commitWeight(asset)}
                    onKeyDown={(event) => handleDraftKeyDown(event, asset, 'weight')}
                  />
                </label>
                <label>
                  <span>动态</span>
                  <NativeMenu
                    value={asset.motionPreset}
                    onChange={
                      (event) => onUpdate(asset, { motionPreset: event.target.value as BackgroundMotionPreset })}
                  >
                    <option value="soft">柔和</option>
                    <option value="slow">缓慢</option>
                    <option value="still">静态</option>
                  </NativeMenu>
                </label>
              </div>
              <div className="background-library-card-actions">
                <NativeButton className="native-action-button" type="button" onClick={() => onViewDetail(asset)}>查看详情</NativeButton>
                <BackgroundEffectBinding asset={asset} onUpdate={onUpdate} onOpen={() => {
                  const grid = gridRef.current
                  bindingReturnRef.current = { id: asset.id, gridTop: grid?.scrollTop ?? 0, panelTop: grid?.closest('.background-library-panel')?.scrollTop ?? 0 }
                  setBindingAssetId(asset.id)
                }} />
                <NativeButton className="native-action-button" type="button" title="更多背景操作" onClick={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect()
                  openContextMenu(asset, bounds.right - 8, bounds.bottom + 4, event.currentTarget)
                }}>
                  更多
                </NativeButton>
              </div>
            </article>
          )) : loadError ? (
            <div className="background-library-error" role="alert" title={loadError}>
              {/* 错误提示本身可重试，保持紧凑反馈，并保留键盘与辅助功能入口。 */}
              <NativeButton aria-label="重试" onClick={onRefresh} disabled={loading}>背景读取失败，请检查连接后重试。</NativeButton>
            </div>
          ) : (
            <div className="background-library-empty" role={loading ? 'status' : undefined}>
              {loading ? <span className="native-button-spinner" aria-hidden="true" /> : <DesignStateIcon name="file" />}
              <strong>{loading ? '正在读取背景…' : hasActiveFilter || summary.total ? '没有符合条件的背景' : '还没有背景图片'}</strong>
              <span>{loading ? '读取完成后将显示背景图片。' : hasActiveFilter || summary.total ? '调整搜索词或筛选条件后重试。' : '导入图片后即可用于全屏结果页背景。'}</span>
              {loading ? null : hasActiveFilter ? <NativeButton onClick={() => { setDraftQuery(''); onQueryChange({ searchTerm: '', statusFilter: 'all', motionFilter: 'all', offset: 0 }) }}>清除筛选</NativeButton> : <NativeButton variant="primary" onClick={() => uploadRef.current?.click()} disabled={uploading} aria-busy={uploading || undefined}>导入背景图片</NativeButton>}
            </div>
          )}
          {gridAfter ? <div className="background-library-virtual-spacer" style={{ height: gridAfter }} /> : null}
          {page?.hasMore ? (
            <NativeButton className="load-more-button background-library-load-more" type="button" onClick={onLoadMore} disabled={loading}>
              {loading ? '加载中' : `继续加载 ${Math.min(query.limit, Math.max(0, page.total - assets.length))} 张`}
            </NativeButton>
          ) : null}
          </>}
        </div> : null}
        <NativeContextMenu
          label={`${contextMenu ? backgroundAssetDisplayTitle(contextMenu.asset) : '背景'} 操作`}
          open={Boolean(contextMenu)}
          x={contextMenu?.x ?? 0}
          y={contextMenu?.y ?? 0}
          onClose={closeContextMenu}
        >
          <div className="background-library-menu">
            <header><strong>背景操作</strong><NativeButton className="native-icon-action" aria-label="关闭背景操作" onClick={closeContextMenu}><NativeAssetIcon asset={backgroundCloseGlyph} size={18} className="background-dialog-close-glyph" /></NativeButton></header>
            <div className="background-library-menu-items">
              <NativeButton role="menuitem" onClick={() => runContextAction(onViewDetail)}>查看详情</NativeButton>
              <NativeButton role="menuitem" onClick={() => runContextAction(onSelect)}>设为当前</NativeButton>
              <NativeButton role="menuitem" onClick={() => runContextAction((asset) => onUpdate(asset, { enabled: !asset.enabled }))}>{contextMenu?.asset.enabled ? '取消随机' : '启用随机'}</NativeButton>
              <NativeButton className="native-button danger" role="menuitem" onClick={() => runContextAction(setPendingDelete)}>删除背景</NativeButton>
            </div>
          </div>
        </NativeContextMenu>
        {pendingDelete ? <BackgroundDeleteDialog asset={pendingDelete} onDelete={onDelete} onClose={() => setPendingDelete(null)} /> : null}
      </section>
    </div>
    </DialogPortal>
  )
}