import type { CSSProperties, ChangeEvent } from 'react'
import { ImagePlus, RefreshCw, Trash2, X } from 'lucide-react'
import { backendResourceUrl } from '../backend'
import type { AmbientPalette } from './visualIdentity'
import { DEFAULT_AMBIENT_VISUAL } from './visualIdentity'
import { formatFileSize } from './appSupport'

export type BackgroundMotionPreset = 'still' | 'slow' | 'soft'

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
  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length) onUpload(files)
  }

  return (
    <div className="background-library-backdrop" role="dialog" aria-modal="true" aria-label="图片背景库">
      <section className="background-library-panel">
        <header className="background-library-header">
          <div>
            <span className="eyebrow">背景库</span>
            <strong>{assets.length} 张</strong>
          </div>
          <div className="button-row">
            <label className="text-button primary">
              <ImagePlus size={17} />
              <span>{uploading ? '导入中' : '导入图片'}</span>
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

        <div className="background-library-grid">
          {assets.length ? assets.map((asset) => (
            <article
              className={asset.id === selectedId ? 'background-library-card selected' : 'background-library-card'}
              key={asset.id}
            >
              <button className="background-library-preview" type="button" onClick={() => onSelect(asset)}>
                <img src={backgroundAssetImageSrc(asset, 'thumbnail')} alt={asset.title || asset.fileName} draggable={false} />
              </button>
              <div className="background-library-meta">
                <strong>{asset.title || asset.fileName}</strong>
                <span>{formatFileSize(asset.fileSize)}</span>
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
                <button className="icon-button danger" type="button" title="删除" onClick={() => onDelete(asset)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          )) : (
            <div className="background-library-empty">
              <ImagePlus size={24} />
              <strong>{loading ? '正在加载' : '暂无背景图'}</strong>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
