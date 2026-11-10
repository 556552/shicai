import restoreNoteAsset from '../assets/settings/restore-note.svg'
import type { SmartSeparatorMode } from '../documentImport'
import {
  importAcceptedCount,
  importPreviewCounts,
  type ImportConflictStrategy,
  type ImportPreviewState,
} from '../importPreview'
import {
  importRowStatusLabel,
  smartSeparatorConfidenceLabel,
  smartSeparatorModeLabel,
  type SmartSeparatorPreviewState,
  type ConfirmAction,
  type SmartSeparatorSettings,
} from './appSupport'
import {
  DialogPortal,
  NativeButton,
  NativeDialog,
  NativeMenu,
  NativeTextField
} from '../ui/native'

export function SmartSeparatorPreviewDialog({
  preview,
  onApply,
  onCancel,
  onChange,
  onSaveSettings,
}: {
  preview: SmartSeparatorPreviewState
  onApply: () => void
  onCancel: () => void
  onChange: (partial: Partial<SmartSeparatorSettings>) => void
  onSaveSettings: (settings: SmartSeparatorSettings) => void
}) {
  const { result, settings } = preview
  const previewBlocks = result.blockDetails.slice(0, 80)

  return (
    <DialogPortal>
      <NativeDialog
        className="smart-separator-dialog"
        label="智能分隔预览"
        title="智能分隔预览"
        onClose={onCancel}
        footer={(requestClose) => (
          <>
            <NativeButton variant="secondary" onClick={requestClose}>取消</NativeButton>
            <NativeButton variant="secondary" onClick={() => onSaveSettings(settings)}>保存配置</NativeButton>
            <NativeButton variant="primary" disabled={!result.blockCount} onClick={onApply}>应用分隔</NativeButton>
          </>
        )}
      >
        <div className="smart-separator-info">
          <strong>{result.blockCount} 条文本块</strong>
          <p>新增 {result.insertedCount} 个分隔符 · 置信度 {smartSeparatorConfidenceLabel(result.confidence)}</p>
        </div>
        <div className="smart-separator-controls">
          <label>
            <span>拆分模式</span>
            <NativeMenu
              value={settings.smartMode}
              onChange={(event) => onChange({ smartMode: event.target.value as SmartSeparatorMode })}
            >
              <option value="conservative">{smartSeparatorModeLabel('conservative')}</option>
              <option value="balanced">{smartSeparatorModeLabel('balanced')}</option>
              <option value="aggressive">{smartSeparatorModeLabel('aggressive')}</option>
            </NativeMenu>
          </label>
          <label>
            <span>分隔符</span>
            <NativeTextField value={settings.separator} onChange={(event) => onChange({ separator: event.target.value })} />
          </label>
          <label>
            <span>最小字数</span>
            <NativeTextField type="number" min={0} value={settings.minChars} onChange={(event) => onChange({ minChars: Number(event.target.value) })} />
          </label>
          <label>
            <span>最大字数</span>
            <NativeTextField type="number" min={80} value={settings.maxChars} onChange={(event) => onChange({ maxChars: Number(event.target.value) })} />
          </label>
        </div>

        {/* 置信度、原因和分数均保留分析结果，预览只调整呈现层级。 */}
        {result.warning ? <div className={`smart-separator-warning ${result.confidence}`} role="status">{result.warning}</div> : null}
        <div className="smart-separator-list">
          {previewBlocks.map((block, index) => (
            <article key={`${index}-${block.text.slice(0, 24)}`}>
              <strong>{index + 1} · {block.reasonLabel} · {smartSeparatorConfidenceLabel(block.confidence)}置信度 · {block.score} 分</strong>
              <p>{block.text}</p>
            </article>
          ))}
          {result.blockDetails.length > previewBlocks.length ? (
            <div className="import-preview-more">仅预览前 {previewBlocks.length} 条，其余会按同一规则处理。</div>
          ) : null}
        </div>
      </NativeDialog>
    </DialogPortal>
  )
}

export function ConfirmDialog({
  dialogClassName = '',
  cancelText = '取消',
  contentHeading,
  metrics,
  details,
  notice,
  eyebrow,
  title,
  description,
  confirmText,
  danger = false,
  busy = false,
  onCancel,
  onConfirm,
}: Pick<ConfirmAction, 'dialogClassName' | 'metrics' | 'details' | 'notice' | 'eyebrow' | 'title' | 'description' | 'confirmText' | 'danger'> & {
  busy?: boolean
  /** 内嵌确认区可复用二级标题，其他确认流程继续沿用固定操作栏。 */
  contentHeading?: string
  cancelText?: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const inlineActions = Boolean(metrics || contentHeading)
  const actions = (
    <div className="button-row confirmation-actions">
      <NativeButton data-dialog-autofocus disabled={busy} onClick={onCancel}>{cancelText}</NativeButton>
      <NativeButton variant={danger ? 'danger-filled' : 'primary'} disabled={busy} onClick={onConfirm}>{confirmText}</NativeButton>
    </div>
  )
  return (
    <DialogPortal>
      <NativeDialog
        className={`workspace-form-dialog confirmation-dialog ${metrics ? 'confirmation-with-metrics' : ''} ${dialogClassName}`}
        overlayClassName="workspace-form-dialog-overlay"
        label={eyebrow || title}
        title={eyebrow || title}
        aria-label={eyebrow || title}
        aria-labelledby={undefined}
        data-confirm-dialog
        tabIndex={-1}
        aria-busy={busy}
        data-dialog-busy={busy ? 'true' : undefined}
        onClose={busy ? undefined : onCancel}
        footer={inlineActions ? undefined : actions}
      >
        {contentHeading ? <div className="confirmation-content-heading"><strong>{contentHeading}</strong><NativeButton disabled={busy} onClick={onCancel}>关闭</NativeButton></div> : null}
        {notice ? <p className="workspace-dialog-note"><img src={restoreNoteAsset} alt="" />{notice}</p> : null}
        {title !== eyebrow && !details?.length ? <strong className="confirmation-subject">{title}</strong> : null}
        {details?.length ? <dl className="confirmation-details">{details.map((detail) => <div key={detail.label}><dt>{detail.label}</dt><dd>{detail.value}</dd></div>)}</dl> : null}
        {metrics ? <div className="confirm-metrics">{metrics.map((metric) => <div key={metric.label}><small>{metric.label}</small><strong>{metric.value}</strong>{metric.detail ? <small>{metric.detail}</small> : null}</div>)}</div> : null}
        {description || !contentHeading ? <p className="confirmation-description">{description}</p> : null}
        {inlineActions ? actions : null}
      </NativeDialog>
    </DialogPortal>
  )
}

export function ImportPreviewDialog({
  preview,
  busy,
  onCancel,
  onStrategyChange,
  onConfirm,
}: {
  preview: ImportPreviewState
  busy: boolean
  onCancel: () => void
  onStrategyChange: (strategy: ImportConflictStrategy) => void
  onConfirm: () => void | Promise<unknown>
}) {
  const counts = importPreviewCounts(preview.rows)
  const acceptedCount = importAcceptedCount(preview, counts)
  const title = preview.target === 'materials' ? '素材导入预览' : '语录导入预览'
  const hasConflicts = counts.existingCount > 0 || counts.duplicateCount > 0
  return (
    <DialogPortal>
      <NativeDialog
        aria-busy={busy}
        className="import-preview-dialog"
        data-dialog-busy={busy ? 'true' : undefined}
        label={title}
        onClose={() => { if (!busy) onCancel() }}
        title={preview.fileName}
        footer={(requestClose) => (
          <>
            <NativeButton disabled={busy} onClick={requestClose} variant="secondary">取消</NativeButton>
            <NativeButton disabled={busy || acceptedCount === 0} onClick={() => void onConfirm()} variant="primary">
              确认导入
            </NativeButton>
          </>
        )}
      >
        <div className="import-preview-info">
          <strong>{title}</strong>
          <p>已解析 {preview.rows.length} 条 · 尚未保存</p>
        </div>
        {/* 无冲突时沿用默认策略；实际重复项出现后再展示可配置的处理方式。 */}
        {hasConflicts ? (
          <label className="template-box">
            <span>冲突处理 · 已存在 {counts.existingCount} 条，文件内重复 {counts.duplicateCount} 条</span>
            <NativeMenu value={preview.strategy} onChange={(event) => onStrategyChange(event.target.value as ImportConflictStrategy)}>
              <option value="skip">跳过已存在和文件内重复</option>
              <option value="keep">保留重复并直接导入</option>
              <option value="merge">合并已有项标签</option>
              <option value="replace">覆盖已有项文本</option>
            </NativeMenu>
          </label>
        ) : null}
        <div className="import-preview-list">
          {preview.rows.slice(0, 80).map((row, index) => {
            const selected = row.status === 'new' || preview.strategy === 'keep' || (row.status === 'existing' && preview.strategy !== 'skip')
            return (
              <div className={`import-preview-row ${row.status}${selected ? ' selected' : ''}`} key={`${row.value}:${index}`}>
                <strong>{row.value}</strong>
                <span>{selected ? '已选择' : `${importRowStatusLabel(row.status)} · 将跳过`}</span>
              </div>
            )
          })}
          {preview.rows.length > 80 ? (
            <div className="import-preview-more">仅预览前 80 条，其余会按同一规则处理。</div>
          ) : null}
        </div>
      </NativeDialog>
    </DialogPortal>
  )
}