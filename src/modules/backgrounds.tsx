import type { CSSProperties, ChangeEvent, DragEvent, KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { ImagePlus, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { backendResourceUrl } from '../backend'
import type { AmbientPalette } from './visualIdentity'
import { DEFAULT_AMBIENT_VISUAL } from './visualIdentity'
import { formatFileSize } from './appSupport'

export type BackgroundMotionPreset = 'still' | 'slow' | 'soft'

type BackgroundAssetStatusFilter = 'all' | 'enabled' | 'disabled'
type BackgroundAssetMotionFilter = 'all' | BackgroundMotionPreset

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

export function backgroundAssetImageSrc(asset: BackgroundAsset | null | undefined, size: 'full' | 'thumbnail' = 'full') {
  if (!asset) return ''
  return backendResourceUrl(size === 'thumbnail' ? asset.thumbnailUrl || asset.url : asset.url || asset.thumbnailUrl)
}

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

function normalizeBackgroundSearch(value: string) {
  return value.trim().toLowerCase()
}

function backgroundAssetSearchText(asset: BackgroundAsset) {
  return [
    asset.id,
    asset.title,
    asset.fileName,
    asset.mimeType,
    asset.tags.join(' '),
    backgroundMotionLabel(asset.motionPreset),
  ].join(' ').toLowerCase()
}

function backgroundAssetUpdatedText(asset: BackgroundAsset) {
  return asset.updatedAt || asset.createdAt || '未记录时间'
}

function BackgroundPaletteSwatches({ palette }: { palette: AmbientPalette | null }) {
  const colors = palette
    ? [palette.primary, palette.secondary, palette.accent, palette.surface]
    : [DEFAULT_AMBIENT_VISUAL.palette.primary, DEFAULT_AMBIENT_VISUAL.palette.secondary, DEFAULT_AMBIENT_VISUAL.palette.accent, DEFAULT_AMBIENT_VISUAL.palette.surface]

  return (
    <div className="background-library-palette" aria-label="图片取色">
      {colors.map((color, index) => (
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

export function BackgroundLibraryPanel({
  assets,
  selectedId,
  loading,
  uploading,
  onClose,
  onRefresh,
  onUpload,
  onSelect,
  onUpdate,
  onDelete,
}: {
  assets: BackgroundAsset[]
  selectedId: number | null
  loading: boolean
  uploading: boolean
  onClose: () => void
  onRefresh: () => void
  onUpload: (files: File[]) => void
  onSelect: (asset: BackgroundAsset) => void
  onUpdate: (asset: BackgroundAsset, patch: BackgroundAssetPatch) => void
  onDelete: (asset: BackgroundAsset) => void
}) {
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<BackgroundAssetStatusFilter>('all')
  const [motionFilter, setMotionFilter] = useState<BackgroundAssetMotionFilter>('all')
  const [isDragging, setIsDragging] = useState(false)
  const [draftTitles, setDraftTitles] = useState<Record<number, string>>({})

  useEffect(() => {
    setDraftTitles((current) => {
      let changed = false
      const next: Record<number, string> = {}
      assets.forEach((asset) => {
        next[asset.id] = current[asset.id] ?? backgroundAssetDisplayTitle(asset)
        if (!(asset.id in current)) changed = true
      })
      if (Object.keys(current).length !== assets.length) changed = true
      return changed ? next : current
    })
  }, [assets])

  const normalizedQuery = normalizeBackgroundSearch(query)
  const enabledCount = useMemo(() => assets.filter((asset) => asset.enabled && asset.weight > 0).length, [assets])
  const disabledCount = Math.max(0, assets.length - enabledCount)
  const selectedAsset = useMemo(() => assets.find((asset) => asset.id === selectedId) ?? null, [assets, selectedId])
  const totalWeight = useMemo(
    () => assets.reduce((sum, asset) => sum + (asset.enabled ? Math.max(0, Number(asset.weight) || 0) : 0), 0),
    [assets],
  )
  const filteredAssets = useMemo(() => assets.filter((asset) => {
    if (statusFilter === 'enabled' && (!asset.enabled || asset.weight <= 0)) return false
    if (statusFilter === 'disabled' && asset.enabled && asset.weight > 0) return false
    if (motionFilter !== 'all' && asset.motionPreset !== motionFilter) return false
    if (normalizedQuery && !backgroundAssetSearchText(asset).includes(normalizedQuery)) return false
    return true
  }), [assets, motionFilter, normalizedQuery, statusFilter])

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

  const commitTitle = (asset: BackgroundAsset) => {
    const nextTitle = (draftTitles[asset.id] ?? '').trim()
    const currentTitle = backgroundAssetDisplayTitle(asset)
    if (!nextTitle) {
      setDraftTitles((current) => ({ ...current, [asset.id]: currentTitle }))
      return
    }
    if (nextTitle !== currentTitle) onUpdate(asset, { title: nextTitle })
  }

  const handleTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>, asset: BackgroundAsset) => {
    if (event.key === 'Enter') {
      event.currentTarget.blur()
      return
    }
    if (event.key === 'Escape') {
      setDraftTitles((current) => ({ ...current, [asset.id]: backgroundAssetDisplayTitle(asset) }))
      event.currentTarget.blur()
    }
  }

  return (
    <div
      className="background-library-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="background-library-title"
      aria-describedby="background-library-description"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section className="background-library-panel">
        <header className="background-library-header">
          <div>
            <span className="eyebrow">全屏结果页</span>
            <strong id="background-library-title">图片背景库 · {assets.length} 张</strong>
            <p id="background-library-description">
              {selectedAsset
                ? `当前背景：${backgroundAssetDisplayTitle(selectedAsset)}。仅影响全屏结果页背景，不影响素材库图片。`
                : '用于全屏结果页背景随机取色，不影响素材库图片。'}
            </p>
          </div>
          <div className="button-row">
            <label className="text-button primary">
              <ImagePlus size={17} />
              <span>{uploading ? '导入中' : '导入背景图片'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                onChange={handleUpload}
                disabled={uploading}
              />
            </label>
            <button className="icon-button" type="button" title="刷新" onClick={onRefresh} disabled={loading}>
              <RefreshCw size={17} />
            </button>
            <button className="icon-button" type="button" title="关闭" aria-label="关闭背景库" onClick={onClose}>
              <X size={18} />
            </button>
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
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索名称、文件、标签"
            />
          </label>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as BackgroundAssetStatusFilter)} title="背景状态">
            <option value="all">全部状态</option>
            <option value="enabled">仅可随机</option>
            <option value="disabled">仅停用</option>
          </select>
          <select value={motionFilter} onChange={(event) => setMotionFilter(event.target.value as BackgroundAssetMotionFilter)} title="动态方式">
            <option value="all">全部动态</option>
            <option value="soft">柔和</option>
            <option value="slow">缓慢</option>
            <option value="still">静态</option>
          </select>
          <span>{filteredAssets.length} / {assets.length}</span>
        </div>

        <div className={isDragging ? 'background-library-dropzone dragging' : 'background-library-dropzone'}>
          <ImagePlus size={18} />
          <span>{uploading ? '正在导入并取色' : '拖拽全屏背景图片到这里，或使用右上角导入'}</span>
        </div>

        <div className="background-library-grid">
          {filteredAssets.length ? filteredAssets.map((asset) => (
            <article
              className={asset.id === selectedId ? 'background-library-card selected' : 'background-library-card'}
              key={asset.id}
              style={backgroundPaletteStyle(asset.palette)}
            >
              <button className="background-library-preview" type="button" onClick={() => onSelect(asset)}>
                <img src={backgroundAssetImageSrc(asset, 'thumbnail')} alt={asset.title || asset.fileName} draggable={false} />
                {asset.id === selectedId ? <span className="background-library-selected-badge">当前</span> : null}
                <span className={asset.enabled && asset.weight > 0 ? 'background-library-status enabled' : 'background-library-status disabled'}>
                  {asset.enabled && asset.weight > 0 ? '参与随机' : '停用'}
                </span>
              </button>
              <div className="background-library-meta">
                <label className="background-library-title-field">
                  <span>名称</span>
                  <input
                    value={draftTitles[asset.id] ?? backgroundAssetDisplayTitle(asset)}
                    onChange={(event) => setDraftTitles((current) => ({ ...current, [asset.id]: event.target.value }))}
                    onBlur={() => commitTitle(asset)}
                    onKeyDown={(event) => handleTitleKeyDown(event, asset)}
                    maxLength={200}
                  />
                </label>
                <p>{formatFileSize(asset.fileSize)} · {backgroundMotionLabel(asset.motionPreset)} · {backgroundAssetUpdatedText(asset)}</p>
                <BackgroundPaletteSwatches palette={asset.palette} />
              </div>
              <div className="background-library-controls">
                <label>
                  <span>启用</span>
                  <input
                    type="checkbox"
                    checked={asset.enabled}
                    onChange={(event) => onUpdate(asset, { enabled: event.target.checked })}
                  />
                </label>
                <label>
                  <span>权重</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={asset.weight}
                    onChange={(event) => onUpdate(asset, { weight: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>动态</span>
                  <select
                    value={asset.motionPreset}
                    onChange={(event) => onUpdate(asset, { motionPreset: event.target.value as BackgroundMotionPreset })}
                  >
                    <option value="soft">柔和</option>
                    <option value="slow">缓慢</option>
                    <option value="still">静态</option>
                  </select>
                </label>
                <button
                  className={asset.id === selectedId ? 'text-button primary' : 'text-button'}
                  type="button"
                  onClick={() => onSelect(asset)}
                >
                  {asset.id === selectedId ? '使用中' : '设为当前'}
                </button>
                <button className="icon-button danger" type="button" title="删除" onClick={() => onDelete(asset)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          )) : (
            <div className="background-library-empty">
              <ImagePlus size={24} />
              <strong>{loading ? '正在加载' : assets.length ? '没有匹配背景' : '暂无全屏背景图'}</strong>
              <span>{assets.length ? '可以调整搜索或筛选条件' : '导入背景图片后会自动取色并参与全屏背景随机'}</span>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
