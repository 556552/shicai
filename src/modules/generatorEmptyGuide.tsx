import { FileText, Layers, RefreshCw, Sparkles } from 'lucide-react'
import { NativeButton, NativeEmptyState } from '../ui/native'
import { openWorkflowLauncher } from './workflowEvents'

export type GeneratorEmptyGuideProps = {
  busy: boolean
  /** 素材库整体为空：首次启动路径，优先给出一键可见结果的入口。 */
  libraryEmpty: boolean
  selectedGroupId: number | null
  statusOk: boolean
  onImportDocument: () => void
  onLoadSampleMaterials: () => void | Promise<unknown>
  onOpenMaterialLibrary: (groupId: number) => void | Promise<unknown>
  onOpenMaterialsWorkspace: () => void
}

// eslint-disable-next-line react-refresh/only-export-components -- 空状态文案与空状态组件同域维护，供生成页与素材列表共用。
export function generatorEmptyGuideText(libraryEmpty: boolean, currentGroupEmpty: boolean) {
  if (libraryEmpty) return '还没有素材。可以先载入一组示例素材立即试用，或自己添加内容。'
  if (currentGroupEmpty) return '当前素材库没有可用内容。可以添加素材，或在工作台切换到其他素材库。'
  return <><span>选择生成范围，点击右上方“生成”。</span><small>切换模块会保留本次结果；重新打开应用会显示上次历史。</small></>
}

/**
 * 中文注释：生成页空状态的行动区。
 * 首启（素材库整体为空）只给一个主操作——载入示例素材，让首次点击就能看到产品在做什么；
 * 其余情况维持“去素材库添加 / 导入文档”的既有路径。
 */
export function GeneratorEmptyGuide({
  busy,
  libraryEmpty,
  selectedGroupId,
  statusOk,
  onImportDocument,
  onLoadSampleMaterials,
  onOpenMaterialLibrary,
  onOpenMaterialsWorkspace,
}: GeneratorEmptyGuideProps) {
  const disabled = !statusOk || busy
  return (
    <div className="empty-guide-actions">
      {libraryEmpty ? (
        <NativeButton
          className="native-action-button primary"
          type="button"
          onClick={() => openWorkflowLauncher()}
          disabled={disabled}
        >
          <Sparkles size={16} />
          <span>选择使用场景</span>
        </NativeButton>
      ) : null}
      {libraryEmpty ? (
        <NativeButton
          className="native-action-button quiet"
          type="button"
          onClick={() => void onLoadSampleMaterials()}
          disabled={disabled}
        >
          <Sparkles size={16} />
          <span>快速体验示例</span>
        </NativeButton>
      ) : null}
      <NativeButton
        className={libraryEmpty ? 'native-action-button quiet' : 'native-action-button primary'}
        type="button"
        onClick={() => {
          if (selectedGroupId) void onOpenMaterialLibrary(selectedGroupId)
          else onOpenMaterialsWorkspace()
        }}
        disabled={disabled}
      >
        <Layers size={16} />
        <span>{libraryEmpty ? '自己添加素材' : selectedGroupId ? '添加第一批素材' : '前往素材库'}</span>
      </NativeButton>
      {libraryEmpty ? null : (
        <NativeButton className="native-action-button quiet" type="button" onClick={onImportDocument} disabled={disabled}>
          <FileText size={16} />
          <span>导入文档</span>
        </NativeButton>
      )}
    </div>
  )
}

export type MaterialListEmptyStateProps = {
  /** 当前素材库本身有内容，只是被搜索/筛选挡住了。 */
  filtered: boolean
  loading: boolean
  onImportDocument: () => void
  onLoadSampleMaterials: () => void | Promise<unknown>
  onResetFilters: () => void
}

/**
 * 中文注释：素材列表空状态。
 * 被筛选挡住时提供重置；素材库真的为空时，主操作同样是一键载入示例素材，
 * 与生成页首启路径保持同一条叙事，而不是先要求用户去导入一份文档。
 */
export function MaterialListEmptyState({
  filtered,
  loading,
  onImportDocument,
  onLoadSampleMaterials,
  onResetFilters,
}: MaterialListEmptyStateProps) {
  return (
    <NativeEmptyState
      className="native-empty-state"
      icon={<Layers size={22} />}
      title={loading ? '正在加载素材' : filtered ? '当前列表没有素材' : '这个素材库还是空的'}
      description={loading
        ? '正在读取当前素材库内容，请稍候。'
        : filtered
        ? '可以清空搜索或筛选条件查看当前素材库的全部内容。'
        : '可以先载入一组示例素材立即试用，也可以粘贴文本、拖拽图片，或导入 Markdown / PDF 批量拆分。'}
      action={loading ? null : filtered ? (
        <NativeButton className="native-action-button" type="button" onClick={onResetFilters}>
          <RefreshCw size={16} />
          <span>重置筛选</span>
        </NativeButton>
      ) : (
        <div className="empty-guide-actions">
          <NativeButton
            className="native-action-button primary"
            type="button"
            onClick={() => void onLoadSampleMaterials()}
          >
            <Sparkles size={16} />
            <span>载入示例素材</span>
          </NativeButton>
          <NativeButton className="native-action-button quiet" type="button" onClick={onImportDocument}>
            <FileText size={16} />
            <span>导入文档</span>
          </NativeButton>
        </div>
      )}
    />
  )
}