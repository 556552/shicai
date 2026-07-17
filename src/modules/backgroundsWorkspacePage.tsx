import { ImagePlus, Layers, RefreshCw } from 'lucide-react'
import type { MouseEvent } from 'react'
import '../styles/apple-effects.css'
import { NativeButton } from '../ui/native'
import { backgroundAssetImageSrc, type BackgroundAsset, type BackgroundAssetSummary } from './backgrounds'
import { WorkspacePageOverview } from './workspaceIdentity'

export type BackgroundsWorkspacePageProps = {
  assets: BackgroundAsset[]
  busy: boolean
  current: BackgroundAsset | null
  enabledCount: number
  loading: boolean
  onLoad: () => void
  onManage: (event: MouseEvent<HTMLButtonElement>) => void
  onOpenMaterials: () => void
  onSelectDetail: (asset: BackgroundAsset) => void
  statusOk: boolean
  summary: BackgroundAssetSummary
  totalCount: number
  weightTotal: number
}

export function BackgroundsWorkspacePage({
  assets,
  busy,
  current,
  enabledCount,
  loading,
  onLoad,
  onManage,
  onOpenMaterials,
  onSelectDetail,
  statusOk,
  summary,
  totalCount,
  weightTotal,
}: BackgroundsWorkspacePageProps) {
  const currentName = current?.title || current?.fileName || '未选择'
  return (
    <section className="workspace-module-page background-workspace-page">
      <WorkspacePageOverview
        module="backgrounds"
        eyebrow="内容资产"
        title="图片背景库"
        description={`${totalCount} 张背景 · ${enabledCount} 张参与随机`}
        actions={(
          <div className="button-row background-workspace-actions">
            <NativeButton className="native-action-button" type="button" onClick={onOpenMaterials}>
              <Layers size={16} /><span>返回素材库</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={onLoad} disabled={!statusOk || loading}>
              <RefreshCw size={16} /><span>{loading ? '刷新中' : '刷新'}</span>
            </NativeButton>
            <NativeButton className="native-action-button primary" type="button" onClick={onManage} disabled={!statusOk || busy}>
              <ImagePlus size={16} /><span>管理背景库</span>
            </NativeButton>
          </div>
        )}
        summary={{ ariaLabel: '背景库摘要', items: [
          { label: '背景总数', value: totalCount },
          { label: '参与随机', value: enabledCount, tone: enabledCount ? 'success' : 'warning' },
          { label: '总权重', value: weightTotal.toFixed(1) },
          { label: '当前背景', value: currentName, tone: current ? 'info' : 'neutral' },
        ] }}
      />
      <div className="background-workspace-grid">
        <section className="background-workspace-card featured">
          <div className="background-workspace-preview">
            {current ? (
              <NativeButton
                className="background-workspace-preview-button"
                type="button"
                aria-label={`查看背景详情：${currentName}`}
                title="查看详情"
                onClick={() => onSelectDetail(current)}
              >
                <img src={backgroundAssetImageSrc(current, 'thumbnail')} alt={currentName} draggable={false} loading="lazy" decoding="async" />
                <span>查看详情</span>
              </NativeButton>
            ) : <ImagePlus size={32} />}
          </div>
          <div>
            <span className="eyebrow">当前全屏背景</span>
            <strong>{currentName}</strong>
            <small>{current ? '进入全屏结果页时会作为当前背景候选。' : '打开背景库后可选择一张图片作为当前背景。'}</small>
          </div>
        </section>
        <section className="background-workspace-card">
          <span className="eyebrow">随机池</span>
          <strong>{enabledCount} / {totalCount} 张</strong>
          <small>启用且权重大于 0 的图片会参与全屏结果页随机取色与背景展示。</small>
          <div className="background-workspace-stats">
            <span>总权重 {weightTotal.toFixed(1)}</span><span>停用 {summary.disabledCount} 张</span>
          </div>
        </section>
        <section className="background-workspace-card">
          <span className="eyebrow">最近背景</span>
          {assets.length ? (
            <div className="background-workspace-strip" aria-label="最近背景图片">
              {assets.slice(0, 4).map((asset) => {
                const name = asset.title || asset.fileName
                return (
                  <NativeButton className="background-workspace-thumb-button" type="button" aria-label={`查看背景详情：${name}`} title="查看详情" key={asset.id} onClick={() => onSelectDetail(asset)}>
                    <img src={backgroundAssetImageSrc(asset, 'thumbnail')} alt={name} draggable={false} loading="lazy" decoding="async" />
                    <span>查看详情</span>
                  </NativeButton>
                )
              })}
            </div>
          ) : <small>还没有背景图片，点击管理背景库导入。</small>}
        </section>
      </div>
    </section>
  )
}
