import { ImagePlus, RefreshCw } from 'lucide-react'
import type { MouseEvent } from 'react'
import '../styles/apple-effects.css'
import { NativeButton, NativeCheckbox } from '../ui/native'
import { backgroundAssetImageSrc, type BackgroundAsset, type BackgroundAssetSummary } from './backgrounds'
import { WorkspaceMetricStrip } from './workspaceIdentity'

export type BackgroundsWorkspacePageProps = {
  assets: BackgroundAsset[]
  busy: boolean
  current: BackgroundAsset | null
  enabledCount: number
  loading: boolean
  loadError?: string | null
  motionEnabled: boolean
  selectionMode: 'fixed' | 'random'
  onMotionChange: (enabled: boolean) => void
  onRandom: () => void
  onLoad: () => void
  onManage: (event: MouseEvent<HTMLButtonElement>) => void
  onSelectDetail: (asset: BackgroundAsset) => void
  statusOk: boolean
  summary: BackgroundAssetSummary
  totalCount: number
  weightTotal: number
}

/**
 * 中文注释：背景库内容面板。原为独立工作区页面，IA 减法后由系统设置「个性化」页签承载：
 * 背景是环境偏好而非工作对象。骨架从 WorkspacePageOverview 降为卡片头 + 指标条，
 * 内容区（当前背景 / 随机池 / 最近背景）结构与类名保持不变。
 */
export function BackgroundsWorkspacePage({
  assets,
  busy,
  current,
  enabledCount,
  loading,
  loadError = null,
  motionEnabled,
  selectionMode,
  onMotionChange,
  onRandom,
  onLoad,
  onManage,
  onSelectDetail,
  statusOk,
  summary,
  totalCount,
  weightTotal,
}: BackgroundsWorkspacePageProps) {
  const currentName = current?.title || current?.fileName || '未选择'
  const errorNotice = loadError ? (
    <div className="native-empty-state" role="alert">
      <strong>背景读取失败</strong>
      <span>{loadError}</span>
      <NativeButton className="native-action-button" type="button" onClick={onLoad} disabled={!statusOk || loading}>
        <RefreshCw size={16} /><span>{loading ? '重试中' : '重试'}</span>
      </NativeButton>
    </div>
  ) : null
  const motionToggle = <label className="background-workspace-motion"><NativeCheckbox bare checked={motionEnabled} onChange={(event) => onMotionChange(event.target.checked)} /> 动态流动</label>

  // 已抽到背景时，以完整预览呈现随机模式；尚未有图片仍保留空库管理入口。
  if (selectionMode === 'random' && current) {
    return (
      <section className="background-workspace-page background-workspace-random-page" aria-label="随机背景">
        <div className="system-settings-card-head background-workspace-head">
          <strong>当前全屏背景</strong>
          <small>随机背景模式，可从背景库固定选择一张图片。</small>
        </div>
        {errorNotice}
        <div className="background-workspace-preview background-workspace-media background-workspace-random-media">
          <NativeButton className="background-workspace-preview-button" type="button" aria-label={`查看背景详情：${currentName}`} title="查看详情" onClick={() => onSelectDetail(current)}>
            <img src={backgroundAssetImageSrc(current, 'thumbnail')} alt={currentName} draggable={false} loading="lazy" decoding="async" />
            <span>查看详情</span>
          </NativeButton>
          <small className="background-workspace-caption">{currentName}</small>
        </div>
        <div className="button-row background-workspace-actions">
          <NativeButton className="native-action-button" type="button" onClick={onRandom} disabled={!statusOk || loading || busy}>随机换一张</NativeButton>
          <NativeButton className="native-action-button primary" type="button" onClick={onManage} disabled={!statusOk || busy}>管理背景库</NativeButton>
        </div>
        {motionToggle}
        <small className="background-workspace-random-note">随机换图将取消固定选图；使用现有权重和启用状态。</small>
      </section>
    )
  }
  return (
    <section className="background-workspace-page" aria-label="图片背景库">
      <div className="system-settings-card-head background-workspace-head">
        <strong>图片背景库</strong>
        <small>{loadError && !assets.length ? '背景库暂时无法读取，请重试。' : `${totalCount} 张背景 · ${enabledCount} 张参与随机，用于全屏结果页的环境背景。`}</small>
      </div>
      <div className="button-row background-workspace-actions">
        <NativeButton className="native-action-button" type="button" onClick={onLoad} disabled={!statusOk || loading}>
          <span>{loading ? '刷新中' : '刷新'}</span>
        </NativeButton>
        <NativeButton className="native-action-button primary" type="button" onClick={onManage} disabled={!statusOk || busy}>
          <span>管理背景库</span>
        </NativeButton>
      </div>
      {errorNotice}
      {/* 已有内容在刷新失败时继续可读；首次失败不展示空库统计和空库引导。 */}
      {!loadError || assets.length ? <>
      <WorkspaceMetricStrip
        ariaLabel="背景库摘要"
        className="background-workspace-summary"
        items={[
          { label: '背景总数', value: totalCount },
          { label: '参与随机', value: enabledCount },
          { label: '总权重', value: weightTotal.toFixed(1) },
          { label: '当前背景', value: currentName },
        ]}
      />
      <div className="background-workspace-grid">
        <section className="background-workspace-card featured">
          <div className="background-workspace-preview background-workspace-media">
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
            <small className="background-workspace-caption">{currentName}</small>
          </div>
          <div className="system-settings-card-head background-workspace-current-copy">
            <strong>当前全屏背景</strong>
            <small>{selectionMode === 'fixed' ? '固定使用这张图片，刷新页面与再次进入全屏后仍会保留。' : '随机背景模式，可从背景库固定选择一张图片。'}</small>
            <div className="button-row">
              <NativeButton className="native-action-button" type="button" onClick={onRandom} disabled={!statusOk || loading || busy}>
                <span>{selectionMode === 'fixed' ? '改为随机背景' : '随机换一张'}</span>
              </NativeButton>
              {current ? <NativeButton className="native-action-button" type="button" onClick={() => onSelectDetail(current)}>查看详情</NativeButton> : null}
            </div>
          </div>
        </section>
        <section className="background-workspace-card background-workspace-random">
          <div className="system-settings-card-head">
            <strong>随机池</strong>
            <small title={`停用 ${summary.disabledCount} 张`}>{enabledCount} / {totalCount} 张</small>
          </div>
          <small className="background-workspace-random-note">启用且权重大于 0 的图片参与随机；设为当前会固定使用，不受随机资格影响。</small>
        </section>
        <section className="background-workspace-card">
          <strong>最近背景</strong>
          {assets.length ? (
            <div className="background-workspace-strip" aria-label="最近背景图片">
              {/* 设置页只预览最近一张，完整列表由管理入口承载，避免挤出动态开关。 */}
              {assets.slice(0, 1).map((asset) => {
                const name = asset.title || asset.fileName
                return (
                  <div className="background-workspace-recent-item" key={asset.id}>
                    <div className="background-workspace-media">
                      <NativeButton className="background-workspace-thumb-button" type="button" aria-label={`查看背景详情：${name}`} title="查看详情" onClick={() => onSelectDetail(asset)}>
                        <img src={backgroundAssetImageSrc(asset, 'thumbnail')} alt={name} draggable={false} loading="lazy" decoding="async" />
                        <span>查看详情</span>
                      </NativeButton>
                      <small className="background-workspace-caption">{name}</small>
                    </div>
                    <NativeButton className="native-action-button" type="button" onClick={() => onSelectDetail(asset)}>查看详情</NativeButton>
                  </div>
                )
              })}
            </div>
          ) : <small>{loading ? '正在读取背景…' : '还没有背景图片，点击管理背景库导入。'}</small>}
        </section>
      </div>
      {/* 流动开关作用于全部背景，独立于当前图片和随机池的配置。 */}
      {motionToggle}
      </> : null}
    </section>
  )
}